export const kinds = ['Compact', 'Motorcycle', 'Auto', 'Large']
export function projected(lot) {
  return (lot.total - lot.free + 1) / lot.total
}
export function recommend(lots, kind) {
  return lots
    .filter((l) => l.kind === kind && l.free > 0)
    .sort((a, b) => projected(a) - projected(b) || (a.lot < b.lot ? -1 : a.lot > b.lot ? 1 : 0))[0]
}
