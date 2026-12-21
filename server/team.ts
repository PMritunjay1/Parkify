import { randomBytes, createHash } from 'node:crypto'
import { z } from 'zod'
import type { Pool } from 'pg'
import { Problem, transaction } from './db'
import { hashPassword, throttle, type Actor } from './auth'
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const limit =
  'Two managers are already active. A super admin must suspend one before another can join.'
const proofSchema = z.string().regex(/^[a-f0-9]{64}$/)
async function identity(path: string, body?: object, token?: string) {
  const origin = process.env.APP_ORIGIN
  if (!origin?.startsWith('https://'))
    throw new Problem(503, 'Identity requires the hosted Parkify site.')
  const response = await fetch(origin + '/.netlify/identity/' + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(9000),
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok)
    throw new Problem(
      400,
      path === 'signup'
        ? 'Unable to register. Check for an existing account or wait before retrying.'
        : 'Confirmation link is invalid or expired.',
    )
  return response.json()
}
export async function signup(pool: Pool, body: unknown, ip: string) {
  const { email, role, password } = z
    .strictObject({
      email: z.email().max(254).toLowerCase(),
      role: z.enum(['manager', 'operator']),
      password: z.string().min(12).max(128),
    })
    .parse(body)
  await throttle(pool, 'signup:' + ip, 5)
  await throttle(pool, 'signup:' + email, 1)
  if (
    role === 'manager' &&
    (await pool.query('SELECT FROM parkify.staff WHERE manager_seat IS NOT NULL')).rowCount === 2
  )
    throw new Problem(409, limit)
  const proof = randomBytes(32).toString('hex')
  const binding = randomBytes(32).toString('hex')
  const result = await pool.query(
    `INSERT INTO parkify.applications(email,role,password_hash,proof,binding)
 SELECT $1,$2,$3,$4,$5 WHERE NOT EXISTS(SELECT FROM parkify.staff WHERE email=$1)
 ON CONFLICT(email) DO NOTHING RETURNING id`,
    [email, role, await hashPassword(password), hash(proof), hash(binding)],
  )
  if (!result.rowCount)
    throw new Problem(
      409,
      'Account exists or awaits confirmation. Check your inbox or contact your supervisor.',
    )
  try {
    // Identity proves mailbox ownership only. No Identity token grants Parkify roles.
    await identity('signup', {
      email,
      password: randomBytes(32).toString('hex'),
      data: { binding },
    })
  } catch (e) {
    await pool.query('DELETE FROM parkify.applications WHERE proof=$1', [hash(proof)])
    throw e
  }
  return { proof }
}
export async function verify(pool: Pool, body: unknown, ip: string) {
  const { token } = z.strictObject({ token: z.string().min(8).max(2048) }).parse(body)
  await throttle(pool, 'verify:' + ip, 12)
  const auth = await identity('verify', { type: 'signup', token })
  if (!auth.access_token) throw new Problem(400, 'Confirmation failed.')
  const profile = await identity('user', undefined, auth.access_token)
  if (!profile.confirmed_at || !profile.user_metadata?.binding)
    throw new Problem(403, 'Email not confirmed.')
  const result = await pool.query(
    `UPDATE parkify.applications SET verified=true,binding=NULL
 WHERE email=$1 AND binding=$2 AND NOT verified`,
    [profile.email.toLowerCase(), hash(profile.user_metadata.binding)],
  )
  if (!result.rowCount) throw new Problem(409, 'No matching application.')
  return { verified: true }
}
export async function status(pool: Pool, body: unknown) {
  const { proof } = z.strictObject({ proof: proofSchema }).parse(body)
  const r = await pool.query('SELECT verified FROM parkify.applications WHERE proof=$1', [
    hash(proof),
  ])
  return { pending: !!r.rowCount, verified: r.rows[0]?.verified ?? false }
}
export async function team(pool: Pool, user: Actor, body?: unknown) {
  const scope = user.role === 'admin' ? 'manager' : user.role === 'manager' ? 'operator' : null
  if (!scope) throw new Problem(403, 'Supervisors only.')
  if (body) {
    const { id, decision } = z
      .strictObject({ id: z.uuid(), decision: z.enum(['approve', 'reject', 'suspend', 'restore']) })
      .parse(body)
    await transaction(pool, async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(4182,-7)')
      try {
        await db.query('SELECT parkify.team_action($1,$2,$3)', [user.id, id, decision])
      } catch (e) {
        const code = (e as { code: string }).code
        if (code === 'P0001') throw new Problem(409, limit)
        if (code === 'P0002' || code === '42501')
          throw new Problem(403, 'Request unavailable or outside your team.')
        throw e
      }
    })
  }
  return (
    await pool.query(
      `SELECT id,email,username,enabled FROM parkify.staff WHERE role=$1 AND username<>'legacy-import'
 UNION ALL SELECT id,email,NULL,NULL FROM parkify.applications WHERE role=$1 AND verified ORDER BY enabled NULLS FIRST,email`,
      [scope],
    )
  ).rows
}
