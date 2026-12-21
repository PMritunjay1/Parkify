import { localDatabase } from './local'
import { admit } from '../server/gate'
import assert from 'node:assert/strict'
// Hardwired to a new loopback cluster. No deployed service is contacted.
const db = await localDatabase(56435)
try {
  const {
    rows: [actor],
  } = await db.pool.query("SELECT id,username,role FROM parkify.staff WHERE username='operator'")
  const latency: number[] = []
  let i = 0
  const start = performance.now()
  async function lane() {
    while (i < 90) {
      const plate = 'KA01AB' + String(++i).padStart(4, '0')
      const before = performance.now()
      await admit(db.apiPool, actor, { plate, kind: 'Compact', key: crypto.randomUUID() })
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
  await db.stop()
}
