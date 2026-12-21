import { calculate } from '../shared/billing'
import type { Pool, PoolClient } from 'pg'
import { z } from 'zod'
import { kinds, recommend, type Stay, type AvailabilityRow } from '../shared/parking'
import { audit, Problem, transaction } from './db'
import { type Actor, requireAdmin } from './auth'

const normalize = (value: string) => value.toUpperCase().replace(/[ -]/g, '')
const plate = z
  .string()
  .trim()
  .max(24)
  .transform(normalize)
  .pipe(z.string().regex(/^(?:[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}|\d{2}BH\d{4}[A-Z]{1,2})$/))
const entry = z.strictObject({ plate, kind: z.enum(kinds), key: z.uuid() })
const exit = z.strictObject({
  id: z.uuid(),
  key: z.uuid(),
  amount: z.int().nonnegative(),
  lost: z.boolean(),
})
const duplicate = () => new Problem(409, 'Request key already used for another operation.')
const tariffFields = `json_build_object('policy',t.policy,'first',t.first_paise,'next',t.next_paise,'lost',t.lost_paise,
 'graceMinutes',t.grace_minutes,'dailyCap',t.daily_cap_paise,'weeklyCap',t.weekly_cap_paise)`
export async function availability(db: Pool | PoolClient) {
  const result =
    await db.query<AvailabilityRow>(`WITH capacity AS (SELECT lot,kind,count(*) FILTER (WHERE NOT closed)::int total,
 count(*) FILTER (WHERE NOT closed AND s.id IS NULL)::int free
 FROM parkify.bays b LEFT JOIN parkify.stays s ON s.bay=b.code AND s.exited IS NULL
 GROUP BY lot,kind)
 SELECT c.*,${tariffFields} AS rate
 FROM capacity c JOIN LATERAL (SELECT * FROM parkify.tariffs WHERE kind=c.kind AND starts_at<=now() ORDER BY starts_at DESC LIMIT 1) t ON true ORDER BY c.lot,c.kind`)
  return result.rows
}
const selectStay = `SELECT s.id,plate,bay,lot,t.kind,entered,exited,received,penalty,demo,
 EXISTS(SELECT FROM parkify.upi WHERE stay=s.id AND payment IS NOT NULL) AS upi,
 ${tariffFields} AS rate,
 coalesce(exited,statement_timestamp())::text AS "pricedAt",
 extract(epoch FROM (coalesce(exited,statement_timestamp())-entered))*1000000 AS micros
 FROM parkify.stays s JOIN parkify.bays b ON b.code=s.bay JOIN parkify.tariffs t ON t.id=s.tariff_id`
function price({
  micros,
  ...row
}: Omit<Stay, 'due' | 'lostFee' | 'breakdown'> & { micros: string }): Stay {
  // Preserve the v1 millisecond floor. V2 counts a partial millisecond as started.
  const elapsed = (row.rate.policy === 'hourly_v1' ? Math.floor : Math.ceil)(Number(micros) / 1000)
  const breakdown = calculate(row.rate, elapsed)
  return { ...row, breakdown, lostFee: row.rate.lost, due: row.received ?? breakdown.parking }
}
export async function ticket(db: PoolClient, id: string) {
  const {
    rows: [row],
  } = await db.query(selectStay + ' WHERE s.id=$1', [id])
  if (!row) throw new Problem(404, 'Ticket not found.')
  return price(row)
}
export async function prepare(pool: Pool, body: unknown) {
  const data = entry.omit({ key: true }).parse(body)
  await pool.query('DELETE FROM parkify.passes WHERE expires<=now()')
  return (
    await pool.query('INSERT INTO parkify.passes(plate,kind) VALUES($1,$2) RETURNING id,expires', [
      data.plate,
      data.kind,
    ])
  ).rows[0]
}
export async function admit(pool: Pool, user: Actor, body: unknown) {
  return transaction(pool, async (db) => {
    const scan = z.strictObject({ pass: z.uuid() }).safeParse(body)
    let data: z.infer<typeof entry>
    if (scan.success) {
      const pass = await db.query(
        'SELECT plate,kind,id AS key FROM parkify.passes WHERE id=$1 AND expires>clock_timestamp()',
        [scan.data.pass],
      )
      if (!pass.rowCount)
        throw new Problem(
          410,
          'Pass expired or invalid. Prepare a new one or type the registration.',
        )
      data = entry.parse(pass.rows[0])
    } else data = entry.parse(body)
    // Serialize decisions within one vehicle class. A separate SQL statement
    // after the lock sees the previous commit under READ COMMITTED.
    await db.query('SELECT pg_advisory_xact_lock(4182,$1::integer)', [kinds.indexOf(data.kind)])
    const {
      rows: [prior],
    } = await db.query('SELECT id,plate,admitted_by FROM parkify.stays WHERE entry_key=$1', [
      data.key,
    ])
    if (prior) {
      const existing = await ticket(db, prior.id)
      if (
        prior.plate !== data.plate ||
        prior.admitted_by !== user.id ||
        existing.kind !== data.kind
      )
        throw duplicate()
      if (scan.success && existing.exited)
        throw new Problem(409, 'Pass already used. Prepare a new pass.')
      return existing
    }
    const active = await db.query('SELECT 1 FROM parkify.stays WHERE plate=$1 AND exited IS NULL', [
      data.plate,
    ])
    if (active.rowCount) throw new Problem(409, 'This vehicle is already parked.')
    const lot = recommend(await availability(db), data.kind)
    if (!lot) throw new Problem(409, 'No compatible bays available.')
    const {
      rows: [bay],
    } = await db.query(
      `SELECT code FROM parkify.bays b WHERE lot=$1 AND kind=$2 AND NOT closed
 AND NOT EXISTS(SELECT 1 FROM parkify.stays WHERE bay=b.code AND exited IS NULL)
 ORDER BY length(code),code LIMIT 1 FOR UPDATE`,
      [lot.lot, data.kind],
    )
    if (!bay) throw new Problem(409, 'Capacity changed. Please retry.')
    const result = await db.query(
      'INSERT INTO parkify.stays(plate,bay,admitted_by,entry_key) VALUES($1,$2,$3,$4) RETURNING id',
      [data.plate, bay.code, user.id, data.key],
    )
    const id = result.rows[0].id
    await audit(db, user.id, scan.success ? 'express' : 'enter', id)
    return ticket(db, id)
  })
}
export async function settle(pool: Pool, user: Actor, body: unknown) {
  const data = exit.parse(body)
  if (data.lost) requireAdmin(user)
  return transaction(pool, async (db) => {
    const {
      rows: [row],
    } = await db.query(
      'SELECT exited,exit_key,received,penalty,collected_by FROM parkify.stays WHERE id=$1 FOR UPDATE',
      [data.id],
    )
    if (!row) throw new Problem(404, 'Ticket not found.')
    if (row.exited) {
      if (row.exit_key !== data.key) throw new Problem(409, 'Already settled. Check the receipt.')
      if (
        row.received !== data.amount ||
        !!row.penalty !== data.lost ||
        row.collected_by !== user.id
      )
        throw duplicate()
      return ticket(db, data.id)
    }
    const pending = await db.query('SELECT 1 FROM parkify.upi WHERE stay=$1 AND NOT cancelled', [
      data.id,
    ])
    if (pending.rowCount)
      throw new Problem(409, 'UPI already requested. Check UPI status before taking cash.')
    const stay = await ticket(db, data.id)
    const penalty = data.lost ? stay.lostFee : 0
    if (stay.due + penalty !== data.amount)
      throw new Problem(409, 'Price changed. Look up this ticket again.')
    await db.query(
      'UPDATE parkify.stays SET exited=$6::timestamptz,received=$1,penalty=$2,collected_by=$3,exit_key=$4 WHERE id=$5',
      [data.amount, penalty, user.id, data.key, data.id, stay.pricedAt],
    )
    await audit(db, user.id, data.lost ? 'lost-ticket' : 'exit', data.id)
    return ticket(db, data.id)
  })
}
export async function lookup(pool: Pool, body: unknown) {
  const { query } = z.strictObject({ query: z.string().trim().max(40) }).parse(body)
  const id = z.uuid().safeParse(query)
  const legacy = /^[0-9]{1,10}$/.test(query) && Number(query) <= 2147483647
  const filter = id.success
    ? ' WHERE s.id=$1'
    : legacy
      ? ' WHERE legacy_id=$1'
      : ' WHERE plate=$1 ORDER BY entered DESC LIMIT 10'
  const { rows } = await pool.query(selectStay + filter, [
    id.success || legacy ? query : plate.parse(query),
  ])
  if (!rows.length) throw new Problem(404, 'No tickets found.')
  return rows.map(price)
}
export async function changeBay(pool: Pool, user: Actor, body: unknown) {
  requireAdmin(user)
  const { code, closed } = z
    .strictObject({ code: z.string().min(1).max(40), closed: z.boolean() })
    .parse(body)
  return transaction(pool, async (db) => {
    const found = await db.query('SELECT 1 FROM parkify.bays WHERE code=$1 FOR UPDATE', [code])
    if (!found.rowCount) throw new Problem(404, 'Bay not found.')
    const active = await db.query('SELECT 1 FROM parkify.stays WHERE bay=$1 AND exited IS NULL', [
      code,
    ])
    if (active.rowCount) throw new Problem(409, 'Cannot close an occupied bay.')
    await db.query('UPDATE parkify.bays SET closed=$1 WHERE code=$2', [closed, code])
    await audit(db, user.id, closed ? 'close-bay' : 'open-bay', code)
    return { ok: true }
  })
}
