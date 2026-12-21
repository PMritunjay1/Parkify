import { useRef, useState, useCallback, useEffect, Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { LockKeyhole, LogOut } from 'lucide-react'
import '@fontsource-variable/manrope/index.css'
import './styles.css'
import { Availability } from './Availability'
import { Express, Records, Reports } from './Operations'
import { Gate } from './Gate'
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
function Form({ login, onLogin }: { login: boolean; onLogin: (u: User) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [show, setShow] = useState(false)
  const [sent, setSent] = useState(false)
  return (
    <section className="panel">
      <h1>{login ? 'Staff sign in' : 'Contact the team'}</h1>
      {login && (
        <p>Parking staff can sign in here. Drivers can check availability without an account.</p>
      )}
      {sent ? (
        <p role="status">Message received. The parking team can follow up by email.</p>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setError('')
            const data = Object.fromEntries(new FormData(e.currentTarget))
            try {
              if (login) onLogin(await api<User>('login', data))
              else {
                await api('contact', data)
                setSent(true)
              }
            } catch (e) {
              setError(message(e))
            } finally {
              setBusy(false)
            }
          }}
        >
          {login ? (
            <>
              <label>
                Username
                <input required name="username" autoComplete="username" maxLength={48} />
              </label>
              <label>
                Password
                <input
                  required
                  name="password"
                  type={show ? 'text' : 'password'}
                  autoComplete="current-password"
                  maxLength={128}
                />
              </label>
              <label>
                <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />{' '}
                Show password
              </label>
            </>
          ) : (
            <>
              <label>
                Email
                <input required type="email" name="email" maxLength={254} />
              </label>
              <label>
                Message
                <textarea name="body" required minLength={5} maxLength={1000} rows={5} />
              </label>
              <small>
                Include only the details needed for follow-up. Do not include payment or identity
                documents.
              </small>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button disabled={busy}>
            {busy ? 'Please wait…' : login ? 'Sign in' : 'Send message'}
          </button>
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
        {notice && <p role="alert">{notice}</p>}
        {page === 'lots' && <Availability {...{ lots, kind, choose, updated, refresh, error }} />}
        {page === 'express' && <Express />}
        {ready &&
          user &&
          !['login', 'lots', 'express', 'contact'].includes(page) &&
          !allowed(user, page) && <p role="alert">This account cannot access that page.</p>}
        {(page === 'contact' ||
          page === 'login' ||
          (ready && !user && !['lots', 'express'].includes(page))) && (
          <Form
            key={page}
            login={page !== 'contact'}
            onLogin={(u) => {
              setNotice('')
              setUser(u)
              go(allowed(u, page) ? (page === 'login' ? home[u.role] : page) : home[u.role])
            }}
          />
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
        {page === 'reports' && user && allowed(user, page) && <Reports />}
        {page === 'admin' && user?.role === 'admin' && <Admin refresh={refresh} />}
      </main>
      <footer className="wrap between">
        <span>Parkify · Parking operations</span>
        {user ? (
          <span>
            {user.username} · {user.role}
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
createRoot(document.getElementById('root')!).render(
  <Boundary>
    <App />
  </Boundary>,
)
