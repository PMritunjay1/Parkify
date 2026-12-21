import { recommend, type Lot } from '../shared/parking'
import assert from 'node:assert/strict'

// A trace contains arrival times and lengths of stay, independent of the policy.
function trace(seed: number) {
  let state = seed
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
  return Array.from({ length: 360 }, (_, minute) =>
    Array.from(
      { length: Math.floor(random() * (minute % 120 < 35 ? 8 : 3)) },
      () => minute + 10 + Math.floor(random() * 80),
    ),
  )
}
function simulate(events: number[][], balanced: boolean) {
  const lots: Lot[] = [30, 20, 40].map((total, i) => ({
    lot: String(i),
    kind: 'Compact',
    free: total,
    total,
  }))
  const exits = new Map<number, Lot[]>()
  let peak = 0,
    rejected = 0,
    arrivals = 0,
    sum = 0
  events.forEach((departures, t) => {
    for (const lot of exits.get(t) ?? []) lot.free++
    for (const end of departures) {
      arrivals++
      const lot = balanced ? recommend(lots, 'Compact') : lots.find((l) => l.free)
      if (!lot) {
        rejected++
        continue
      }
      lot.free--
      const queue = exits.get(end) ?? []
      queue.push(lot)
      exits.set(end, queue)
    }
    const occupancy = lots.map((l) => 1 - l.free / l.total)
    assert(occupancy.every((n) => n >= 0 && n <= 1))
    const spread = 100 * (Math.max(...occupancy) - Math.min(...occupancy))
    peak = Math.max(peak, spread)
    sum += spread
  })
  return { arrivals, rejected, peakSpread: peak, meanSpread: sum / events.length }
}
for (const seed of [1, 42, 2026]) {
  const events = trace(seed)
  const first = simulate(events, false)
  const balanced = simulate(events, true)
  assert.equal(first.rejected, balanced.rejected)
  console.log(JSON.stringify({ seed, first, balanced }))
}
