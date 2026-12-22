import { migrate } from '../scripts/migrate.js'
import { readFile } from 'node:fs/promises'
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startAPI } from '../scripts/service.js'
let stopAPI,
  live = false
import { localDatabase } from '../scripts/local.js'
import { calculate } from '../frontend/shared/billing.js'
import { recommend } from '../frontend/shared/parking.js'
let db
const origin = 'https://example.test'
const uuid = () => crypto.randomUUID()
function call(path, body, cookie = '', from = origin) {
  return fetch('http://127.0.0.1:8767/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      origin: from,
      cookie,
      'X-Parkify': '1',
      'Content-Type': 'application/json',
      ...(live ? { 'x-test-razor': '1' } : {}),
    },
    body: JSON.stringify(body),
  })
}
async function signIn(username) {
  const r = await call('login', { username, password: db.pass })
  assert.equal(r.status, 200)
  const header = r.headers.get('set-cookie')
  assert.match(header, /^__Host-parkify=/)
  for (const flag of ['HttpOnly', 'SameSite=strict', 'Secure']) assert.ok(header.includes(flag))
  return header.split(';')[0]
}
let admin, operator
before(async () => {
  db = await localDatabase(56432)
  stopAPI = await startAPI(db, 8767, true)
  admin = await signIn('admin')
  operator = await signIn('operator')
})
after(async () => {
  stopAPI?.()
  await db?.stop()
})
test('migration rejects drift and preserves old ticket identity and UTC time', async () => {
  const sql = await readFile('db/import-open.sql', 'utf8')
  const client = await db.pool.connect()
  try {
    await client.query(`BEGIN;
 DELETE FROM parkify.bays;
 CREATE TABLE public."ParkingLot"(lot_id int,name text);
 CREATE TABLE public."ParkingSpot"(lot_id int,spot_id int,spot_number text,spot_size text,status text);
 CREATE TABLE public."Vehicle"(vehicle_id int,vehicle_number text,vehicle_type text);
 CREATE TABLE public."Ticket"(ticket_id int,vehicle_id int,spot_id int,entry_time timestamp,exit_time timestamp,status text);
 CREATE TABLE public."Payment"(ticket_id int);
 INSERT INTO public."ParkingLot" VALUES (1,'Main');
 INSERT INTO public."ParkingSpot" VALUES(1,42,'A42','Compact','available');
 INSERT INTO public."Vehicle" VALUES(9,'dl 01-ab0000','Compact');
 INSERT INTO public."Ticket" VALUES(815,9,42,'2025-01-01',null,'active');
 SAVEPOINT before_import`)
    await assert.rejects(client.query(sql), /Reconcile source inventory/)
    await client.query(
      `ROLLBACK TO before_import; UPDATE public."ParkingSpot" SET status='occupied'`,
    )
    await client.query(sql)
    const {
      rows: [row],
    } = await client.query('SELECT * FROM parkify.stays WHERE legacy_id=815')
    assert.equal(row.plate, 'DL01AB0000')
    assert.equal(row.entered.toISOString(), '2025-01-01T00:00:00.000Z')
    assert.equal(row.bay, 'A42')
    const {
      rows: [pinned],
    } = await client.query('SELECT policy FROM parkify.tariffs WHERE id=$1', [row.tariff_id])
    assert.equal(pinned.policy, 'hourly_v1')
    await assert.rejects(client.query(sql), /Target must have empty/)
  } finally {
    await client.query('ROLLBACK')
    client.release()
  }
})
test('fee boundaries and projected utilization', () => {
  assert.deepEqual(
    [0, 59999, 60000, 3600000, 3600001, 7200000].map(
      (ms) => calculate({ policy: 'hourly_v1', first: 2500, next: 1200, lost: 25000 }, ms).parking,
    ),
    [0, 0, 2500, 2500, 3700, 3700],
  )
  assert.equal(
    recommend(
      [
        { lot: 'A', kind: 'Compact', total: 2, free: 1 },
        { lot: 'B', kind: 'Compact', total: 10, free: 4 },
      ],
      'Compact',
    )?.lot,
    'B',
  )
  assert.equal(recommend([], 'Compact'), undefined)
})
test('deny cross-origin requests, malformed payloads, role and session bypasses', async () => {
  assert.equal((await call('entry', {}, admin, 'https://foreign.test')).status, 403)
  assert.equal((await call('entry', {})).status, 401)
  assert.equal(
    (await call('entry', { plate: '?', kind: 'Large', key: uuid() }, operator)).status,
    400,
  )
  assert.equal((await call('entry', { junk: 'a'.repeat(8193) }, operator)).status, 413)
  for (const path of ['report', 'messages', 'bays'])
    assert.equal((await call(path, undefined, operator)).status, 403)
  assert.equal((await call('bays', {}, operator)).status, 403)
  const lots = await (await call('lots')).json()
  assert.equal(
    lots.reduce((n, l) => n + l.free, 0),
    300,
  )
  assert.deepEqual(Object.keys(lots[0]).sort(), ['free', 'kind', 'lot', 'rate', 'total'])
})
test('six parallel entries balance lots, identical retry returns original ticket', async () => {
  const requests = Array.from({ length: 6 }, (_, i) => ({
    kind: 'Compact',
    plate: 'dl-01-ab-000' + (i || 6),
    key: uuid(),
  }))
  const results = await Promise.all(
    requests.map(async (data) => (await call('entry', data, operator)).json()),
  )
  assert.equal(new Set(results.map((r) => r.bay)).size, 6)
  assert.deepEqual(results.map((r) => r.bay[0]).sort(), ['A', 'A', 'B', 'B', 'C', 'C'])
  const first = results[0]
  const replay = await (await call('entry', requests[0], operator)).json()
  assert.equal(replay.id, first.id)
  assert.equal(replay.replayed, true)
  assert.equal(
    (await call('entry', { ...requests[1], key: requests[0].key }, operator)).status,
    409,
  )
  assert.equal(
    (await call('entry', { ...requests[0], plate: 'DL01AB0006', key: uuid() }, operator)).status,
    409,
  )
  assert.equal((await call('bays', { code: first.bay, closed: true }, admin)).status, 409)
})
test('two vehicle classes racing for one plate have one winner', async () => {
  const res = await Promise.all(
    ['Compact', 'Large'].map((kind) =>
      call('entry', { kind, plate: '24BH1234AA', key: uuid() }, operator),
    ),
  )
  assert.deepEqual(res.map((r) => r.status).sort(), [201, 409])
})
test('only one gate wins the last bay, maintenance excludes closed bays', async () => {
  await db.pool.query("UPDATE parkify.bays SET closed=true WHERE kind='Motorcycle' AND code!='A1'")
  const res = await Promise.all(
    [1, 2].map((i) =>
      call('entry', { kind: 'Motorcycle', plate: 'UP32AB123' + i, key: uuid() }, operator),
    ),
  )
  assert.deepEqual(res.map((r) => r.status).sort(), [201, 409])
  assert.equal((await call('bays', { code: 'B1', closed: false }, admin)).status, 200)
})
test('exact server price, one receipt under contention, lost ticket requires admin', async () => {
  const query = 'DL01AB0006'
  await db.pool.query(
    "UPDATE parkify.stays SET entered=now()-interval '89 minutes' WHERE plate=$1",
    [query],
  )
  const [stay] = await (await call('lookup', { query }, operator)).json()
  assert.equal(stay.due, 3700)
  assert.equal(stay.rate.policy, 'weekly')
  assert.equal(stay.breakdown.extraHours, 1)
  const pay = { id: stay.id, amount: 3700, key: uuid(), lost: false }
  assert.equal((await call('exit', { ...pay, amount: 0 }, operator)).status, 409)
  assert.equal((await call('exit', { ...pay, lost: true }, operator)).status, 403)
  const second = { ...pay, key: uuid() }
  const results = await Promise.all([pay, second].map((body) => call('exit', body, operator)))
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  const winner = results[0].ok ? pay : second
  const receipt = await (await call('exit', winner, operator)).json()
  assert.equal(receipt.received, 3700)
  assert.equal(receipt.breakdown.parking, receipt.received)
  const [again] = await (await call('lookup', { query }, operator)).json()
  assert.deepEqual(again.breakdown, receipt.breakdown)
  assert.equal(new Date(receipt.pricedAt).getTime(), new Date(receipt.exited).getTime())
  assert.equal((await (await call('report', undefined, admin)).json())[0].cash, 3700)
  assert.equal((await call('bays', { code: stay.bay, closed: true }, admin)).status, 200)
  const [other] = await (await call('lookup', { query: 'DL01AB0001' }, admin)).json()
  const lost = await call(
    'exit',
    { id: other.id, amount: other.due + 25000, lost: true, key: uuid() },
    admin,
  )
  assert.equal((await lost.json()).penalty, 25000)
})
test('capped stay plus a single admin penalty is stable across retries', async () => {
  const query = 'DL01AB0003'
  await db.pool.query(
    "UPDATE parkify.stays SET entered=now()-interval '120 hours' WHERE plate=$1",
    [query],
  )
  const [stay] = await (await call('lookup', { query }, admin)).json()
  assert.equal(stay.due, 70000)
  assert.ok(stay.breakdown.discount > 0)
  const pay = { id: stay.id, key: uuid(), lost: true, amount: 95000 }
  const receipt = await (await call('exit', pay, admin)).json()
  assert.equal(receipt.received, 95000)
  assert.equal(receipt.penalty, 25000)
  assert.equal(receipt.breakdown.parking, 70000)
  assert.deepEqual(await (await call('exit', pay, admin)).json(), receipt)
})
test('three-wheeler ticket, simulated UPI and one settled receipt with no revenue', async () => {
  const car = await (
    await call('entry', { plate: 'DL01AB7623', kind: 'Auto', key: uuid() }, operator)
  ).json()
  assert.equal(car.rate.first, 1500)
  await db.pool.query("UPDATE parkify.stays SET entered=now()-interval '45 minutes' WHERE id=$1", [
    car.id,
  ])
  const body = { id: car.id, amount: 1500, check: false }
  assert.equal((await (await call('upi', body, operator)).json()).demo, true)
  const simulate = { ...body, simulate: true }
  assert.equal(
    (await (await call('upi', { ...body, channel: 'card' }, operator)).json()).channel,
    'card',
  )
  assert.equal((await call('upi', simulate, await signIn('kiosk'))).status, 403)
  const receipt = (await (await call('upi', simulate, operator)).json()).receipt
  assert.equal(receipt.demo, true)
  assert.equal(receipt.received, 0)
  assert.equal((await call('upi', simulate, operator)).status, 409)
})
test('Razorpay requires capture on the bound QR and prevents double collection', async () => {
  live = true
  try {
    const stay = await (
      await call('entry', { plate: 'DL01AB7689', kind: 'Auto', key: uuid() }, operator)
    ).json()
    await db.pool.query(
      "UPDATE parkify.stays SET entered=now()-interval '45 minutes' WHERE id=$1",
      [stay.id],
    )
    const body = { id: stay.id, amount: 1500, check: false }
    assert.equal((await call('upi', { ...body, simulate: true }, operator)).status, 403)
    assert.ok((await (await call('upi', body, operator)).json()).image)
    assert.equal(
      (await call('exit', { id: stay.id, key: uuid(), amount: 1500, lost: false }, operator))
        .status,
      409,
    )
    body.check = true
    assert.equal((await (await call('upi', body, operator)).json()).receipt, undefined)
    const paid = (await (await call('upi', body, operator)).json()).receipt
    assert.equal(paid.upi, true)
    assert.equal(paid.received, 1500)
    assert.equal((await call('upi', body, operator)).status, 409)
  } finally {
    live = false
  }
})
test('reapplying migrations preserves data and new tariffs only affect future entries', async () => {
  await migrate(db.pool)
  const query = 'DL01AB0002'
  const [original] = await (await call('lookup', { query }, operator)).json()
  assert.equal(original.lostFee, 25000)
  await db.pool.query(
    "INSERT INTO parkify.tariffs(kind,starts_at,first_paise,next_paise,lost_paise) VALUES ('Compact',now(),4000,2000,30000)",
  )
  const [same] = await (await call('lookup', { query }, operator)).json()
  assert.equal(same.lostFee, 25000)
  const next = await (
    await call('entry', { plate: 'DL01AB9876', kind: 'Compact', key: uuid() }, operator)
  ).json()
  assert.equal(next.lostFee, 30000)
  const lots = await (await call('lots')).json()
  assert.equal(lots.find((l) => l.kind === 'Compact').rate.first, 4000)
  await assert.rejects(db.pool.query('UPDATE parkify.tariffs SET next_paise=0'), { code: '23514' })
  await assert.rejects(
    db.apiPool.query('UPDATE parkify.stays SET received=received+1 WHERE exited IS NOT NULL'),
    { code: '23514' },
  )
  await assert.rejects(
    db.pool.query("INSERT INTO parkify.bays(code,lot,kind) VALUES ('Q1','Unknown','Compact')"),
    { code: '23503' },
  )
})
test('messages are rate limited across requests and resolved by admin', async () => {
  const data = { email: 'test@example.org', body: 'Gate not working' }
  for (let i = 0; i < 4; i++) assert.equal((await call('contact', data)).status, 201)
  assert.equal((await call('contact', data)).status, 429)
  const [message] = await (await call('messages', undefined, admin)).json()
  assert.equal((await call('resolve', { id: message.id }, admin)).status, 200)
  assert.equal((await (await call('messages', undefined, admin)).json()).length, 3)
})
test('kiosk assistance is visible to attendants and supervisors, and can only be resolved once', async () => {
  const kiosk = await signIn('kiosk')
  const records = await signIn('records')
  assert.equal(
    (await call('assistance', { gate: 'exit', reason: 'Lost ticket' }, kiosk)).status,
    201,
  )
  assert.equal((await call('assistance', undefined, kiosk)).status, 403)
  assert.equal((await call('assistance', undefined, records)).status, 403)
  const items = await (await call('assistance', undefined, operator)).json()
  const id = items[0].id
  const inbox = await (await call('messages', undefined, admin)).json()
  assert.equal(
    inbox.some((message) => message.id === id),
    false,
  )
  assert.equal((await call('resolve', { id }, admin)).status, 404)
  assert.equal((await call('assistance/resolve', { id }, records)).status, 403)
  assert.equal((await call('assistance/resolve', { id }, operator)).status, 200)
  assert.equal((await call('assistance/resolve', { id }, operator)).status, 409)
})
test('session polling does not write a new row version', async () => {
  const version = async () =>
    (
      await db.pool.query(
        "SELECT s.xmin FROM parkify.sessions s JOIN parkify.staff u ON u.id=s.staff_id WHERE u.username='operator'",
      )
    ).rows[0].xmin
  const prior = await version()
  assert.equal((await (await call('session', undefined, operator)).json()).username, 'operator')
  assert.equal(await version(), prior)
})
test('express scanning is idempotent and isolated by role', async () => {
  assert.equal((await call('activity', undefined, admin)).status, 200)
  const kiosk = await signIn('kiosk'),
    manager = await signIn('manager'),
    records = await signIn('records')
  const plate = 'KA01AB4444'
  const before2 = await (await call('lots')).json()
  const { id: pass } = await (await call('prepare', { plate, kind: 'Compact' })).json()
  assert.deepEqual(await (await call('lots')).json(), before2)
  assert.equal((await call('entry', { pass }, manager)).status, 403)
  const [a, b] = await Promise.all(
    [1, 2].map(async () => (await call('entry', { pass }, kiosk)).json()),
  )
  assert.ok(a.id)
  assert.equal(a.id, b.id)
  const query = String(a.ticketNumber)
  assert.match(query, /^[1-9][0-9]{7}$/)
  assert.equal(a.ticketNumber, b.ticketNumber)
  assert.equal((await (await call('lookup', { query }, operator)).json())[0].id, a.id)
  assert.equal((await call('lookup', { query }, kiosk)).status, 400)
  assert.equal((await call('lookup', { query: plate }, kiosk)).status, 400)
  assert.equal(
    (await call('exit', { id: a.id, amount: 100, lost: false, key: uuid() }, kiosk)).status,
    400,
  )
  assert.equal(
    (await call('exit', { id: a.id, amount: 0, lost: false, key: uuid() }, kiosk)).status,
    200,
  )
  assert.equal((await call('entry', { pass }, kiosk)).status, 409)
  assert.equal((await call('report', undefined, manager)).status, 200)
  const filter = { term: plate, day: '', state: 'paid', offset: 0 }
  assert.equal((await call('records', filter, manager)).status, 200)
  assert.equal(
    (await (await call('records', { ...filter, term: query }, manager)).json()).items[0].id,
    a.id,
  )
  assert.equal((await (await call('records', filter, records)).json()).items[0].id, a.id)
  assert.equal((await call('release', { id: a.id }, records)).status, 403)
  assert.equal((await (await call('release', { id: a.id }, admin)).json()).simulated, true)
  await db.pool.query("UPDATE parkify.passes SET expires=now()-interval '1 minute'")
  assert.equal((await call('entry', { pass }, operator)).status, 410)
})
test('map redaction, email verification, approval scope, manager seats and suspension', async () => {
  const manager = await signIn('manager')
  const bays = await (await call('map')).json()
  assert.equal(bays.length, 300)
  const overview = await (await call('overview')).json()
  assert.equal(overview.bays.length, 300)
  for (const l of overview.lots) {
    const matching = overview.bays.filter((b) => b.lot === l.lot && b.kind === l.kind && !b.closed)
    assert.equal(l.total, matching.length)
    assert.equal(l.free, matching.filter((b) => !b.busy).length)
  }
  assert.ok(!bays.some((b) => 'plate' in b || 'entered' in b))
  assert.ok((await (await call('bays', undefined, manager)).json()).some((b) => b.plate))
  const email = 'supervisor@example.org'
  const data = { email, role: 'manager', password: db.pass }
  const { proof } = await (await call('signup', data)).json()
  assert.ok(proof)
  assert.equal((await call('verify', { token: 'invalid-link' })).status, 400)
  const verified = await call('verify', { token: 'verified' })
  assert.equal(verified.status, 200)
  const continuation = verified.headers.get('set-cookie').split(';')[0]
  assert.match(continuation, /^__Host-parkify-registration=/)
  assert.equal(
    (await (await call('registration', undefined, continuation)).json()).state,
    'pending',
  )
  assert.equal(
    (await (await call('registration', { remember: true }, continuation)).json()).state,
    'pending',
  )
  const members = await (await call('team', undefined, admin)).json()
  const id = members.find((m) => m.email === email).id
  assert.equal((await call('team', { id, decision: 'approve' }, manager)).status, 403)
  assert.equal((await call('login', { username: email, password: db.pass })).status, 401)
  assert.equal((await call('team', { id, decision: 'approve' }, admin)).status, 200)
  assert.equal(
    (await (await call('registration', undefined, continuation)).json()).state,
    'approved',
  )
  const activation = await call('registration', { remember: true }, continuation)
  assert.equal((await activation.json()).state, 'signed-in')
  assert.match(activation.headers.getSetCookie()[0], /^__Host-parkify=.*Max-Age=604800/)
  assert.equal(await (await call('registration', { remember: true }, continuation)).json(), null)
  const result = await call('login', { username: email, password: db.pass, remember: true })
  assert.equal(result.status, 200)
  assert.match(result.headers.get('set-cookie'), /Max-Age=604800/)
  assert.equal((await call('signup', { ...data, email: 'third@example.org' })).status, 409)
  await assert.rejects(
    db.pool.query(
      "INSERT INTO parkify.staff(username,password_hash,role) VALUES('third','hash','manager')",
    ),
  )
  const team = await (await call('team', undefined, admin)).json()
  const account = team.find((m) => m.email === email)
  assert.equal((await call('team', { id: account.id, decision: 'suspend' }, admin)).status, 200)
  assert.equal(
    await (await call('session', undefined, result.headers.get('set-cookie').split(';')[0])).json(),
    null,
  )
})
test('plate rules, concurrent pass creation, active tickets and re-entry after checkout', async () => {
  const staff = operator
  const post = (plate) => call('entry', { plate, kind: 'Compact', key: uuid() }, staff)
  for (const value of [
    'XX01AB1234',
    'UP00AB1234',
    'UP52BF0000',
    'UP52BF123',
    'UP52BF12345',
    'UP52ABCD1234',
    'DL$1AB9876',
    '20BH1234AA',
    '24BH0000A',
    '24BH1234IO',
    '99BH1234AA',
  ]) {
    assert.equal((await post(value)).status, 400, value)
  }
  const data = { plate: 'dl-1-ab 4876', kind: 'Compact' }
  const passes = await Promise.all([
    call('prepare', data),
    call('prepare', { ...data, plate: 'DL01AB4876' }),
  ])
  assert.deepEqual(
    passes.map((r) => r.status),
    [201, 201],
  )
  const pass = (await passes[0].json()).id
  const second = (await passes[1].json()).id
  const stay = await (await call('entry', { pass }, staff)).json()
  assert.equal(stay.plate, 'DL01AB4876')
  assert.equal((await post('dl 1 ab 4876')).status, 409)
  assert.equal((await call('entry', { pass: second }, staff)).status, 409)
  assert.equal((await call('prepare', data)).status, 409)
  assert.equal((await call('entry/check', { plate: data.plate })).status, 401)
  assert.deepEqual(await (await call('entry/check', { plate: data.plate }, staff)).json(), {
    parked: true,
  })
  assert.equal(
    (await call('exit', { id: stay.id, amount: 0, lost: false, key: uuid() }, staff)).status,
    200,
  )
  assert.equal((await post(data.plate)).status, 201)
})

test('logout, role changes, idle timeout and absolute timeout take effect server-side', async () => {
  const extra = await signIn('admin')
  await call('logout', {}, extra)
  assert.equal((await call('report', undefined, extra)).status, 401)
  await db.pool.query("UPDATE parkify.staff SET role='operator' WHERE username='admin'")
  assert.equal((await call('report', undefined, admin)).status, 403)
  await db.pool.query("UPDATE parkify.sessions SET touched_at=now()-interval '31 minutes'")
  assert.equal(await (await call('session', undefined, operator)).json(), null)
  await db.pool.query(
    "UPDATE parkify.sessions SET touched_at=now(),created_at=now()-interval '9 hours'",
  )
  assert.equal((await call('lookup', { query: 'DL01AB0001' }, operator)).status, 401)
})
test('runtime role cannot change staff roles or erase receipts and audit events', async () => {
  for (const sql of [
    "UPDATE parkify.staff SET role='admin'",
    'DELETE FROM parkify.stays',
    'DELETE FROM parkify.audit',
    "INSERT INTO parkify.bays VALUES ('X','X','Compact')",
  ]) {
    await assert.rejects(db.apiPool.query(sql), { code: '42501' })
  }
})
