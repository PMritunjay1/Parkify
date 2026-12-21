import type { Tariff, Breakdown } from './billing'
export const kinds = ['Compact', 'Motorcycle', 'Auto', 'Large'] as const
export type Kind = (typeof kinds)[number]
export type User = {
  username: string
  role: 'admin' | 'operator' | 'manager' | 'records' | 'kiosk'
}
export type Lot = { lot: string; kind: Kind; free: number; total: number }
export type Bay = {
  code: string
  lot: string
  kind: Kind
  closed: boolean
  busy: boolean
  plate?: string
  entered?: string
}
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
  lostFee: number
  rate: Tariff
  breakdown: Breakdown
  demo: boolean
  upi: boolean
  pricedAt: string
}
export type Message = { id: string; email: string; body: string; resolved: boolean }
export type Report = {
  day: string
  entries: number
  exits: number
  cash: number
  occupied: number
}[]
export type AvailabilityRow = Lot & { rate: Tariff }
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
