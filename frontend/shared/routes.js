export const routes = {
  lots: '/',
  login: '/login',
  gate: '/entry',
  exit: '/exit',
  admin: '/admin',
  records: '/records',
  reports: '/reports',
  express: '/express',
  contact: '/contact',
}
export const legacy = {
  lots: '/index.html',
  login: '/login.html',
  gate: '/entry_gate.html',
  exit: '/exit_gate.html',
  admin: '/admin_dashboard.html',
  records: '/records_search.html',
  reports: '/reports_page.html',
  express: '/express.html',
  contact: '/contact.html',
}
export function resolvePage(pathname) {
  const normalized = pathname.replace(/\/+$/, '') || '/'
  return Object.keys(routes).find(
    (p) =>
      routes[p] === normalized ||
      legacy[p] === normalized ||
      legacy[p].replace(/\.html$/, '') === normalized,
  )
}
export function isPublic(page) {
  return ['lots', 'login', 'express', 'contact'].includes(page)
}
