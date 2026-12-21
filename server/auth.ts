import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { Problem, transaction, audit } from './db'
import type { User } from '../shared/parking'

export type Actor = User & { id: string }
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  )
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await derive(password, salt)).toString('hex')
}

export async function throttle(pool: Pool, key: string, max: number) {
  const { rows } = await pool.query(
    `INSERT INTO parkify.limits(bucket,expires_at) VALUES ($1,now()+interval '1 minute')
 ON CONFLICT(bucket) DO UPDATE SET
 hits=CASE WHEN limits.expires_at<=now() THEN 1 ELSE limits.hits+1 END,
 expires_at=CASE WHEN limits.expires_at<=now() THEN excluded.expires_at ELSE limits.expires_at END RETURNING hits`,
    [digest(key)],
  )
  if (rows[0].hits > max) throw new Problem(429, 'Too many attempts. Try again in one minute.')
}
export async function login(
  pool: Pool,
  username: string,
  password: string,
  old: string,
  remember = false,
) {
  await throttle(pool, 'account:' + username, 8)
  const {
    rows: [row],
  } = await pool.query('SELECT * FROM parkify.staff WHERE username=$1 OR email=$1', [username])
  const [salt, stored] = (row?.enabled && /^[a-f0-9]{32}:[a-f0-9]{128}$/.test(row.password_hash)
    ? row.password_hash
    : undefined
  )?.split(':') ?? ['missing', '00'.repeat(64)]
  const key = await derive(password, salt)
  if (!timingSafeEqual(key, Buffer.from(stored, 'hex')) || !row?.enabled)
    throw new Problem(401, 'Incorrect username or password.')
  return transaction(pool, async (db) => {
    const check = await db.query(
      'SELECT id,role FROM parkify.staff WHERE id=$1 AND password_hash=$2 AND enabled FOR UPDATE',
      [row.id, row.password_hash],
    )
    if (!check.rowCount) throw new Problem(401, 'Sign in again.')
    return startSession(
      db,
      { id: row.id, username: row.username, role: check.rows[0].role },
      old,
      remember,
    )
  })
}
export async function startSession(db: PoolClient, user: Actor, old: string, remember: boolean) {
  const token = randomBytes(32).toString('hex')
  await db.query('DELETE FROM parkify.sessions WHERE digest=$1', [digest(old)])
  await db.query('INSERT INTO parkify.sessions(digest,staff_id,remembered) VALUES($1,$2,$3)', [
    digest(token),
    user.id,
    remember,
  ])
  await db.query(
    `DELETE FROM parkify.sessions WHERE staff_id=$1 AND digest NOT IN
      (SELECT digest FROM parkify.sessions WHERE staff_id=$1 ORDER BY created_at DESC,digest LIMIT 5)`,
    [user.id],
  )
  await audit(db, user.id, 'login', user.id)
  return { token, user: { username: user.username, role: user.role } }
}
export async function current(pool: Pool, token: string): Promise<Actor | null> {
  if (!/^[a-f0-9]{64}$/.test(token)) return null
  const filter = `s.staff_id=u.id AND u.enabled AND s.digest=$1
 AND s.touched_at>now()-(CASE WHEN remembered THEN interval '12 hours' ELSE interval '30 minutes' END) AND s.created_at>now()-(CASE WHEN remembered THEN interval '7 days' ELSE interval '8 hours' END)`
  const query = `SELECT u.id,u.username,u.role FROM parkify.sessions s, parkify.staff u WHERE ${filter}`
  const { rows } = await pool.query(query, [digest(token)])
  return rows[0] ?? null
}
export async function touchSession(pool: Pool, token: string) {
  await pool.query(
    "UPDATE parkify.sessions SET touched_at=now() WHERE digest=$1 AND touched_at<now()-interval '1 minute'",
    [digest(token)],
  )
}
export async function logout(pool: Pool, token: string) {
  await pool.query('DELETE FROM parkify.sessions WHERE digest=$1', [digest(token)])
}
export function requireAdmin(actor: Actor) {
  if (actor.role !== 'admin') throw new Problem(403, 'Administrator access required.')
}
