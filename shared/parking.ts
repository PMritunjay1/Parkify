export const kinds = ['Compact', 'Motorcycle', 'Large'] as const
export type Kind = (typeof kinds)[number]
export type User = { username: string; role: 'admin' | 'operator' }
export type Lot = { lot: string; kind: Kind; free: number; total: number }
export type Bay = { code: string; lot: string; kind: Kind; closed: boolean; busy: boolean }
export type Stay = {
  id: string
  plate: string
  bay: string
  lot: string
  kind: Kind
  entered: string
  exited: string | null
  received: number | null
  penalty: number
  due: number
}
export type Message = { id: string; email: string; body: string; resolved: boolean }
export type Report = { day: string; entries: number; exits: number; cash: number }[]
// Store money in paise. Every started hour counts after the first free minute.
export const rates = {
  Motorcycle: { first: 1000, next: 500, lost: 10000 },
  Compact: { first: 2500, next: 1200, lost: 25000 },
  Large: { first: 5000, next: 2500, lost: 50000 },
}
export function fee(kind: Kind, ms: number) {
  if (!Number.isFinite(ms) || ms < 0) throw new Error('Invalid interval')
  const rate = rates[kind]
  return ms < 60000 ? 0 : rate.first + (Math.ceil(ms / 3600000) - 1) * rate.next
}
export function projected(lot: Lot) {
  return (lot.total - lot.free + 1) / lot.total
}
export function recommend(lots: Lot[], kind: Kind) {
  return lots
    .filter((l) => l.kind === kind && l.free > 0)
    .sort(
      (a, b) => projected(a) - projected(b) || (a.lot < b.lot ? -1 : a.lot > b.lot ? 1 : 0),
    )[0] as Lot | undefined
}
