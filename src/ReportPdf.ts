import { jsPDF } from 'jspdf'
import type { Report } from '../shared/parking'
export function download(rows: Report, end: string) {
  const doc = new jsPDF()
  doc.setFillColor(6, 65, 58)
  doc.rect(0, 0, 210, 42, 'F')
  doc.setTextColor(255)
  doc.setFontSize(22)
  doc.text('Parkify   /   Weekly operations', 15, 20)
  doc.setFontSize(11)
  doc.text('Seven days ending ' + end + '   |   IST   |   ' + rows.length + ' rows shown', 15, 32)
  doc.setTextColor(24, 60, 51)
  const table = [
    ['Date', 'In', 'Out', 'Occupied', 'Revenue (INR)'],
    ...rows.map((r) => [
      r.day,
      String(r.entries),
      String(r.exits),
      String(r.occupied),
      (r.cash / 100).toFixed(2),
    ]),
  ]
  table.forEach((cells, i) =>
    cells.forEach((v, j) => doc.text(v, [15, 60, 85, 110, 156][j], 58 + i * 10)),
  )
  doc.text(
    'Total collected (INR)   ' + (rows.reduce((t, r) => t + r.cash, 0) / 100).toFixed(2),
    15,
    148,
  )
  doc.text('Daily collections (INR)', 15, 170)
  const max = Math.max(1, ...rows.map((r) => r.cash))
  rows.forEach((r, i) => {
    doc.text(r.day, 15, 185 + i * 11)
    doc.rect(50, 182 + i * 11, (110 * r.cash) / max, 4, 'F')
    doc.text(String(r.cash / 100), 170, 185 + i * 11)
  })
  doc.setFontSize(9)
  doc.text(
    'Occupancy at day end, or at report time for today. Demo exits contribute zero revenue.',
    15,
    278,
  )
  doc.save('parkify-' + end + '.pdf')
}
