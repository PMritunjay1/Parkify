import { localDatabase } from './local.js'
import { startAPI } from './service.js'
import assert from 'node:assert/strict'
const db = await localDatabase(56435)
const stop = await startAPI(db, 8766)
try {
  const post = (route, body, cookie2 = '') =>
    fetch('http://127.0.0.1:8766/api/' + route, {
      method: 'POST',
      headers: {
        origin: 'http://127.0.0.1:5173',
        'x-parkify': '1',
        'content-type': 'application/json',
        cookie: cookie2,
      },
      body: JSON.stringify(body),
    })
  const login = await post('login', { username: 'operator', password: db.pass })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const latency = []
  let i = 0
  const start = performance.now()
  async function lane() {
    while (i < 90) {
      const plate = 'KA01AB' + String(++i).padStart(4, '0')
      const before = performance.now()
      assert.equal(
        (await post('entry', { plate, kind: 'Compact', key: crypto.randomUUID() }, cookie)).status,
        201,
      )
      latency.push(performance.now() - before)
    }
  }
  await Promise.all(Array.from({ length: 6 }, lane))
  const elapsed = performance.now() - start
  const {
    rows: [result],
  } = await db.pool.query(
    'SELECT count(*)::int admissions,count(distinct bay)::int bays,count(distinct plate)::int vehicles FROM parkify.stays',
  )
  assert.deepEqual(result, { admissions: 90, bays: 90, vehicles: 90 })
  latency.sort((a, b) => a - b)
  console.log({
    ...result,
    lanes: 6,
    p95Ms: latency[Math.ceil(0.95 * latency.length) - 1],
    elapsedMs: elapsed,
  })
} finally {
  stop()
  await db.stop()
}
