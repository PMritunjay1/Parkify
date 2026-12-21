// Monetary fields are integer paise. The immutable tariff is selected at entry.
type Prices = { first: number; next: number; lost: number }
export type Tariff = Prices &
  (
    | { policy: 'hourly_v1' }
    | { policy: 'hourly_v2'; graceMinutes: number; dailyCap: number }
    | { policy: 'weekly'; graceMinutes: number; weeklyCap: number }
  )
export const minute = 60_000
const hour = 60 * minute

export function calculate(rate: Tariff, elapsed: number) {
  if (!Number.isSafeInteger(elapsed) || elapsed < 0)
    throw new RangeError('Invalid parking duration')
  const free =
    rate.policy === 'hourly_v1' ? elapsed < minute : elapsed <= rate.graceMinutes * minute
  // The grace period waives short stays. Longer stays are timed from entry.
  const hours = free ? 0 : Math.ceil(elapsed / hour)
  const base = free ? 0 : rate.first
  const extraHours = Math.max(0, hours - 1)
  const subtotal = base + extraHours * rate.next
  let parking = subtotal
  if (rate.policy !== 'hourly_v1' && hours > 0) {
    const windowHours = rate.policy === 'weekly' ? 168 : 24
    const cap = rate.policy === 'weekly' ? rate.weeklyCap : rate.dailyCap
    // Split at anniversaries of entry, never at midnight. Only the first
    // window has a base charge. Later windows contain just additional hours.
    const firstWindow = base + Math.min(extraHours, windowHours - 1) * rate.next
    const laterHours = Math.max(0, hours - windowHours)
    const fullDays = Math.floor(laterHours / windowHours)
    const remainder = laterHours % windowHours
    parking =
      Math.min(firstWindow, cap) +
      fullDays * Math.min(windowHours * rate.next, cap) +
      Math.min(remainder * rate.next, cap)
  }
  if (!Number.isSafeInteger(subtotal) || !Number.isSafeInteger(parking))
    throw new RangeError('Invalid parking price')
  return { elapsed, free, base, extraHours, discount: subtotal - parking, parking }
}
export type Breakdown = ReturnType<typeof calculate>
