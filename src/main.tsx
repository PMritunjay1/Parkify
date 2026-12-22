import { useRef, useState, useCallback, useEffect, Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { LockKeyhole, LogOut } from 'lucide-react'
import '@fontsource-variable/manrope/index.css'
import './styles.css'
import './floor.css'
import { Availability } from './Availability'
import { Express, Records, Reports } from './Operations'
import { lazy, Suspense } from 'react'
import { Staff, Team, roleNames, ConfirmEmail, Registration } from './Staff'
import { HelpInbox } from './Help'
import { ParkingMap } from './Map'
const Gate = lazy(() => import('./Gate').then((m) => ({ default: m.Gate })))
import { Admin } from './Admin'
import { api, message } from './client'
import type { User, Kind, AvailabilityRow, Bay } from '../shared/parking'
import { routes, resolvePage, isPublic, type Page } from '../shared/routes'
const page = resolvePage(location.pathname)
const path = (target: Page) => routes[target]
const go = (target: Page) => location.assign(path(target))
const requestedPath = new URLSearchParams(location.search).get('next')
const requestedUrl =
  requestedPath && requestedPath.startsWith('/') && !requestedPath.startsWith('//')
    ? new URL(requestedPath, location.origin)
    : undefined
const requestedPage =
  requestedUrl?.origin === location.origin ? resolvePage(requestedUrl.pathname) : undefined
const cameraRequested = new URLSearchParams(location.search).get('camera') === '1'
const destination = (target: Page) =>
  path(target) +
  (requestedPage === target && requestedUrl?.searchParams.get('camera') === '1' ? '?camera=1' : '')
const returnPage = requestedPage && !isPublic(requestedPage) ? requestedPage : undefined
const signInPath = (target?: Page) =>
  routes.login +
  (target && !isPublic(target)
    ? '?next=' +
      encodeURIComponent(
        path(target) + (cameraRequested && ['gate', 'exit'].includes(target) ? '?camera=1' : ''),
      )
    : '')
if (page && location.pathname !== path(page))
  history.replaceState(null, '', path(page) + location.search + location.hash)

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
    (target === 'exit' && ['operator', 'kiosk'].includes(user.role)) ||
    (target === 'records' && user.role === 'manager')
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
function PageLoader() {
  return <div className="pageLoader" role="status" aria-label="Loading page" />
}
function App() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!page || isPublic(page)) return
    const hide = (event: PageTransitionEvent) => {
      if (event.persisted) document.body.hidden = true
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload()
    }
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', restore)
    return () => {
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', restore)
    }
  }, [])
  const [kind, choose] = useState<Kind>('Compact')
  const [lots, setLots] = useState<AvailabilityRow[]>([])
  const [bays, setBays] = useState<Bay[]>([])
  const [updated, setUpdated] = useState<Date | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [user, setUser] = useState<User | null>(null)
  const sequence = useRef(0)
  const leaving = useRef(false)
  const refresh = useCallback(async () => {
    const attempt = ++sequence.current
    try {
      const next = await api<{ lots: AvailabilityRow[]; bays: Bay[]; updated: string }>('overview')
      if (attempt !== sequence.current) return
      setLots(next.lots)
      setBays(next.bays)
      setUpdated(new Date(next.updated))
      setError('')
    } catch (e) {
      if (attempt === sequence.current) {
        setError(message(e))
        setBays([])
      }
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
      .catch(() => setNotice('Could not connect to Parkify. Check your connection and try again.'))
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
      if (leaving.current) return
      leaving.current = true
      location.replace(signInPath(page))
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
        else if (mounted) setNotice('')
      } catch {
        if (mounted) setNotice('Connection interrupted. We’ll retry automatically.')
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
  useEffect(() => {
    if (!ready || !page) return
    if (!user && !isPublic(page) && !notice) location.replace(signInPath(page))
    if (user && page === 'login')
      location.replace(
        destination(returnPage && allowed(user, returnPage) ? returnPage : home[user.role]),
      )
  }, [ready, user, notice])
  const nav = (target: Page, label: string) => (
    <a className="nav" aria-current={page === target ? 'page' : undefined} href={path(target)}>
      {label}
    </a>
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
            {ready && !user && nav('express', 'Express pass')}
            {user && allowed(user, 'gate') && nav('gate', 'Entry')}
            {user && allowed(user, 'exit') && nav('exit', 'Search & exit')}
            {user && allowed(user, 'records') && nav('records', 'Records')}
            {user && allowed(user, 'reports') && nav('reports', 'Reports')}
            {user?.role === 'admin' && nav('admin', 'Admin')}
            {nav('contact', 'Contact')}
          </nav>
          {!ready ? (
            <span className="navPlaceholder" aria-hidden="true" />
          ) : user ? (
            <button
              className="outline"
              onClick={async () => {
                if (leaving.current) return
                leaving.current = true
                try {
                  await api('logout', {})
                  location.replace('/')
                } catch (e) {
                  leaving.current = false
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
        <Suspense fallback={<PageLoader />}>
          {notice && <p role="alert">{notice}</p>}

          {page === 'lots' && <Availability {...{ lots, kind, choose, updated, refresh, error }} />}
          {page === 'lots' && !error && updated && (
            <ParkingMap source={bays} kind={kind} timestamp={updated} />
          )}
          {page === 'express' && <Express />}
          {!page && (
            <section className="panel">
              <h1>Page not found</h1>
              <a href="/">Return to availability</a>
            </section>
          )}
          {ready && user && page && !isPublic(page) && !allowed(user, page) && (
            <section className="panel">
              <h1>Access denied</h1>
              <p>Your account cannot access this page.</p>
              <a href={path(home[user.role])}>Open your dashboard</a>
            </section>
          )}
          {page &&
            !notice &&
            ((page === 'login' && (!ready || user)) || (!isPublic(page) && !user)) && (
              <PageLoader />
            )}
          {page && !isPublic(page) && ready && !user && notice && (
            <button onClick={() => location.reload()}>Try again</button>
          )}
          {page === 'contact' && <Contact />}
          {page === 'login' && ready && !user && (
            <Staff
              done={(u) =>
                location.replace(
                  destination(returnPage && allowed(u, returnPage) ? returnPage : home[u.role]),
                )
              }
            />
          )}

          {(page === 'gate' || page === 'exit') && user && allowed(user, page) && (
            <Gate
              autoCamera={cameraRequested}
              mode={page === 'gate' ? 'entry' : 'lookup'}
              kiosk={user.role === 'kiosk'}
              admin={user.role === 'admin'}
            />
          )}
          {(page === 'gate' || page === 'exit') &&
            user &&
            ['admin', 'operator'].includes(user.role) && <HelpInbox />}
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
                  <HelpInbox />
                </>
              )}
            </>
          )}
          {page === 'admin' && user?.role === 'admin' && (
            <>
              <Team admin />
              <HelpInbox />
              <Admin refresh={refresh} />
            </>
          )}
        </Suspense>
      </main>
      <footer className="wrap between">
        <span>Parkify · Parking operations</span>
        {user ? (
          <span>Signed in as {roleNames[user.role]}</span>
        ) : (
          ready && (
            <span>{import.meta.env.DEV ? 'Local simulation' : 'Gate-based availability'}</span>
          )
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
  <Boundary>
    {confirmation ? (
      <ConfirmEmail token={confirmation} />
    ) : location.pathname === '/login' &&
      new URLSearchParams(location.search).get('registration') === '1' ? (
      <Registration done={(u) => location.replace(path(home[u.role]))} />
    ) : (
      <App />
    )}
  </Boundary>,
)
