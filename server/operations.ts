import { z } from 'zod'
import { kinds } from '../shared/parking'
import type { Pool } from 'pg'
import { Problem, transaction, audit } from './db'
import type { Actor } from './auth'
export async function records(pool: Pool, body: unknown) {
  const { term, state, offset, day, sort, lot, kind, pageSize } = z
    .strictObject({
      lot: z.string().max(120).default(''),
      kind: z.union([z.literal(''), z.enum(kinds)]).default(''),
      pageSize: z.union([z.literal(10), z.literal(25), z.literal(50)]).default(25),
      sort: z.enum(['recent', 'oldest', 'plate', 'amount']).default('recent'),
      term: z.string().trim().max(40),
      state: z.enum(['all', 'active', 'paid']),
      offset: z.int().min(0).max(100000),
      day: z.union([z.literal(''), z.iso.date()]),
    })
    .parse(body)
  const { rows } = await pool.query(
    `SELECT s.id,legacy_id,plate,bay,entered,exited,received,demo,b.lot,t.kind,EXISTS(SELECT FROM parkify.upi u WHERE u.stay=s.id AND u.payment IS NOT NULL) AS upi FROM parkify.stays s JOIN parkify.bays b ON b.code=s.bay JOIN parkify.tariffs t ON t.id=s.tariff_id
 WHERE ($1='' OR position($1 in plate)>0 OR s.id::text=$2 OR legacy_id::text=$2 OR bay=$1)
 AND ($3='all' OR (exited IS NULL)=($3='active'))
 AND ($4='' OR (entered AT TIME ZONE 'Asia/Kolkata')::date=nullif($4,'')::date)
 AND ($6='' OR b.lot=$6) AND ($7='' OR t.kind=$7)
 ORDER BY ${{ recent: 'entered DESC', oldest: 'entered ASC', plate: 'plate ASC', amount: 'received DESC NULLS LAST' }[sort]},s.id LIMIT $8 OFFSET $5`,
    [
      term.toUpperCase().replace(/[ -]/g, ''),
      term.toLowerCase(),
      state,
      day,
      offset,
      lot,
      kind,
      pageSize + 1,
    ],
  )
  return { items: rows.slice(0, pageSize), more: rows.length > pageSize }
}
export async function activity(pool: Pool) {
  return (
    await pool.query(`SELECT a.action,a.created_at,s.bay FROM parkify.audit a
 LEFT JOIN parkify.stays s ON s.id::text=a.subject
 WHERE a.action IN ('enter','express','demo-exit','demo-card-exit','exit','lost-ticket','release-request')
 ORDER BY a.created_at DESC LIMIT 10`)
  ).rows
}
// A controller must independently verify physical safety and consumption.
// No hardware is connected. Recording this request never actuates a barrier.
export async function releaseRequest(pool: Pool, user: Actor, body: unknown) {
  const { id } = z.strictObject({ id: z.uuid() }).parse(body)
  return transaction(pool, async (db) => {
    const result = await db.query(
      "SELECT id FROM parkify.stays WHERE id=$1 AND exited>=now()-interval '5 minutes' FOR UPDATE",
      [id],
    )
    if (!result.rowCount)
      throw new Problem(409, 'Only a receipt settled in the last five minutes is eligible.')
    const prior = await db.query(
      "SELECT 1 FROM parkify.audit WHERE action='release-request' AND subject=$1",
      [id],
    )
    if (!prior.rowCount) await audit(db, user.id, 'release-request', id)
    return { simulated: true }
  })
}
