import { useRef, useState, useCallback, useEffect, Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { LockKeyhole, LogOut } from 'lucide-react'
import '@fontsource-variable/manrope/index.css'
import './styles.css'
import './floor.css'
import { Availability } from './Availability'
import { Express, Records, Reports } from './Operations'
import { lazy, Suspense } from 'react'
import { Staff, Team, roleNames, ConfirmEmail } from './Staff'
import { ParkingMap } from './Map'
const Gate = lazy(() => import('./Gate').then((m) => ({ default: m.Gate })))
import { Admin } from './Admin'
import { api, message } from './client'
import type { User, Kind, AvailabilityRow } from '../shared/parking'
const routes = {
  lots: 'index',
  login: 'login',
  gate: 'entry_gate',
  exit: 'exit_gate',
  admin: 'admin_dashboard',
  records: 'records_search',
  reports: 'reports_page',
  express: 'express',
  contact: 'contact',
}
type Page = keyof typeof routes
const path = (page: Page) => (page === 'lots' ? '/' : '/' + routes[page] + '.html')
const page =
  (Object.keys(routes) as Page[]).find(
    (p) => routes[p] === location.pathname.slice(1).replace(/\.html$/, ''),
  ) ?? 'lots'
const go = (target: Page) => location.assign(path(target))
const home: Record<User['role'], Page> = {
  admin: 'admin',
  manager: 'reports',
  records: 'records',
  operator: 'gate',
  kiosk: 'gate',
}
function allowed(user: User, target: Page) {
  return (
    user.role === 'admin' ||
    target === home[user.role] ||
    (target === 'exit' && ['operator', 'kiosk'].includes(user.role))
  )
}
function Contact() {
  const [busy, setBusy] = useState(false),
    [sent, setSent] = useState(false),
    [error, setError] = useState('')
  return (
    <section className="panel">
      <h1>Contact the team</h1>
      {sent ? (
        <p role="status">Message received. The parking team can follow up by email.</p>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            try {
              await api('contact', Object.fromEntries(new FormData(e.currentTarget)))
              setSent(true)
            } catch (e) {
              setError(message(e))
            } finally {
              setBusy(false)
            }
          }}
        >
          <label>
            Email
            <input type="email" name="email" required maxLength={254} />
          </label>
          <label>
            Message
            <textarea name="body" minLength={5} maxLength={1000} rows={5} required />
          </label>
          <small>Do not include payment or identity documents.</small>
          {error && <p role="alert">{error}</p>}
          <button disabled={busy}>Send message</button>
        </form>
      )}
    </section>
  )
}
function App() {
  const [ready, setReady] = useState(false)
  const [kind, choose] = useState<Kind>('Compact')
  const [lots, setLots] = useState<AvailabilityRow[]>([])
  const [updated, setUpdated] = useState<Date | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [user, setUser] = useState<User | null>(null)
  const sequence = useRef(0)
  const refresh = useCallback(async () => {
    const attempt = ++sequence.current
    try {
      const next = await api<AvailabilityRow[]>('lots')
      if (attempt !== sequence.current) return
      setLots(next)
      setUpdated(new Date())
      setError('')
    } catch (e) {
      if (attempt === sequence.current) setError(message(e))
    }
  }, [])
  useEffect(() => {
    try {
      localStorage.removeItem('accessToken')
      localStorage.removeItem('userRole')
    } catch {
      /* Storage may be unavailable in private browsing. */
    }
    void api<User | null>('session')
      .then(setUser)
      .catch(() => setNotice('Unable to check your session.'))
      .finally(() => setReady(true))
  }, [])
  useEffect(() => {
    if (page !== 'lots') return
    void refresh()
    const timer = setInterval(() => {
      if (!document.hidden) void refresh()
    }, 30000)
    const visible = () => {
      if (!document.hidden) void refresh()
    }
    document.addEventListener('visibilitychange', visible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [refresh, page])
  useEffect(() => {
    const expired = () => {
      setUser(null)
      go('login')
      setNotice('Your session ended. Please sign in again.')
    }
    window.addEventListener('expired', expired)
    let mounted = true
    const verify = async () => {
      if (!user || document.hidden) return
      try {
        const current = await api<User | null>('session')
        if (
          mounted &&
          (!current || current.username !== user.username || current.role !== user.role)
        )
          expired()
      } catch {
        if (mounted) expired()
      }
    }
    const timer = user ? setInterval(verify, 60000) : undefined
    document.addEventListener('visibilitychange', verify)
    return () => {
      mounted = false
      document.removeEventListener('visibilitychange', verify)
      clearInterval(timer)
      window.removeEventListener('expired', expired)
    }
  }, [user])
  const nav = (target: Page, label: string) => (
    <button
      className="nav"
      aria-current={page === target ? 'page' : undefined}
      onClick={() => go(target)}
    >
      {label}
    </button>
  )
  return (
    <>
      <header>
        <div className="wrap between">
          <button className="logo" onClick={() => go('lots')}>
            <img src="/mark.svg" alt="" width="39" />
            Parkify
          </button>
          <nav>
            {nav('lots', 'Availability')}
            {!user && nav('express', 'Express pass')}
            {user && allowed(user, 'gate') && nav('gate', 'Entry')}
            {user && allowed(user, 'exit') && nav('exit', 'Search & exit')}
            {user && allowed(user, 'records') && nav('records', 'Records')}
            {user && allowed(user, 'reports') && nav('reports', 'Reports')}
            {user?.role === 'admin' && nav('admin', 'Admin')}
            {nav('contact', 'Contact')}
          </nav>
          {user ? (
            <button
              className="outline"
              onClick={async () => {
                try {
                  await api('logout', {})
                  setUser(null)
                  setNotice('')
                  go('lots')
                } catch (e) {
                  setNotice(message(e))
                }
              }}
            >
              <LogOut size={17} />
              Sign out
            </button>
          ) : (
            <button className="outline" onClick={() => go('login')}>
              <LockKeyhole size={16} />
              Staff login
            </button>
          )}
        </div>
      </header>
      <main className="wrap">
        <Suspense fallback={<p role="status">Loading…</p>}>
          {notice && <p role="alert">{notice}</p>}

          {page === 'lots' && <Availability {...{ lots, kind, choose, updated, refresh, error }} />}
          {page === 'lots' && <ParkingMap />}
          {page === 'express' && <Express />}
          {ready &&
            user &&
            !['login', 'lots', 'express', 'contact'].includes(page) &&
            !allowed(user, page) && <p role="alert">This account cannot access that page.</p>}
          {page === 'contact' && <Contact />}
          {(page === 'login' ||
            (ready && !user && !['lots', 'express', 'contact'].includes(page))) && (
            <Staff done={(u) => go(page !== 'login' && allowed(u, page) ? page : home[u.role])} />
          )}

          {(page === 'gate' || page === 'exit') && user && allowed(user, page) && (
            <Gate
              mode={page === 'gate' ? 'entry' : 'lookup'}
              kiosk={user.role === 'kiosk'}
              admin={user.role === 'admin'}
            />
          )}
          {page === 'records' && user && allowed(user, page) && (
            <Records admin={user.role === 'admin'} />
          )}
          {page === 'reports' && user && allowed(user, page) && (
            <>
              <Reports />
              {user.role === 'manager' && (
                <>
                  <Team admin={false} />
                  <ParkingMap staff />
                </>
              )}
            </>
          )}
          {page === 'admin' && user?.role === 'admin' && (
            <>
              <Team admin />
              <Admin refresh={refresh} />
            </>
          )}
        </Suspense>
      </main>
      <footer className="wrap between">
        <span>Parkify · Parking operations</span>
        {user ? (
          <span>
            {user.username} · {roleNames[user.role]}
          </span>
        ) : (
          <span>{import.meta.env.DEV ? 'Local simulation' : 'Gate-based availability'}</span>
        )}
      </footer>
    </>
  )
}
class Boundary extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <main className="wrap">
        <h2>Unable to display this page.</h2>
        <button onClick={() => location.reload()}>Reload</button>
      </main>
    ) : (
      this.props.children
    )
  }
}
const confirmation = new URLSearchParams(location.hash.slice(1)).get('confirmation_token')
createRoot(document.getElementById('root')!).render(
  <Boundary>{confirmation ? <ConfirmEmail token={confirmation} /> : <App />}</Boundary>,
)
