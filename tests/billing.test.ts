import test from 'node:test'
import assert from 'node:assert/strict'
import { calculate, minute, type Tariff } from '../shared/billing'
const hour = 60 * minute
const day = 24 * hour
test('weekly cap skips daily reset and bills overstay without a new grace period', () => {
  const rate = {
    policy: 'weekly',
    graceMinutes: 10,
    weeklyCap: 70000,
    first: 2500,
    next: 1200,
    lost: 25000,
  } as const
  assert.equal(calculate(rate, day + 1).parking, 31300)
  assert.equal(calculate(rate, 7 * day).parking, 70000)
  assert.equal(calculate(rate, 7 * day + 1).parking, 71200)
  assert.equal(calculate(rate, 14 * day).parking, 140000)
})
const car = {
  policy: 'hourly_v2',
  first: 2500,
  next: 1200,
  lost: 25000,
  graceMinutes: 10,
  dailyCap: 10000,
} as const

test('waive through ten minutes, then bill started hours measured from entry', () => {
  for (const [ms, expected] of [
    [0, 0],
    [10 * minute, 0],
    [10 * minute + 1, 2500],
    [hour, 2500],
    [hour + 1, 3700],
    [2 * hour, 3700],
    [2 * hour + 1, 4900],
    [7 * hour, 9700],
    [7 * hour + 1, 10000],
  ]) {
    assert.equal(calculate(car, ms).parking, expected, String(ms))
  }
  for (const invalid of [-1, NaN, Infinity, 1.5])
    assert.throws(() => calculate(car, invalid), RangeError)
})
test('cap independent entry-based windows, never restart the base rate or grace', () => {
  assert.equal(calculate(car, 8 * hour).discount, 900)
  assert.equal(calculate(car, day).parking, 10000)
  assert.equal(calculate(car, day + 1).parking, 11200)
  assert.equal(calculate(car, day + 9 * hour).parking, 20000)
  assert.equal(calculate(car, 2 * day).parking, 20000)
  assert.equal(calculate(car, 2 * day + 1).parking, 21200)
  assert.equal(calculate(car, 365 * day).parking, 3650000)
  assert.equal(calculate({ ...car, policy: 'hourly_v1' }, day).parking, 30100)
})
test('constant-time formula matches explicit hourly charging over several days', () => {
  const rates: Tariff[] = [
    car,
    { ...car, first: 1000, next: 500, dailyCap: 4000 },
    { ...car, first: 5000, next: 2500, dailyCap: 20000 },
    { ...car, dailyCap: 50000 },
  ]
  for (const rate of rates) {
    if (rate.policy !== 'hourly_v2') throw new Error('Invalid fixture')
    let total = 0,
      window = 0
    for (let i = 0; i < 240; i++) {
      if (i % 24 === 0) window = 0
      const amount = Math.min(i === 0 ? rate.first : rate.next, rate.dailyCap - window)
      total += amount
      window += amount
      const bill = calculate(rate, (i + 1) * hour)
      assert.equal(bill.parking, total)
      assert.equal(bill.base + bill.extraHours * rate.next - bill.discount, total)
    }
  }
})
