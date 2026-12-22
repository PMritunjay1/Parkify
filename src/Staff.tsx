import { useState, useEffect } from 'react'
import type { User } from '../shared/parking'
import { api, message } from './client'
export const roleNames = {
  admin: 'Super admin',
  manager: 'Manager',
  operator: 'Attendant',
  records: 'Records',
  kiosk: 'Kiosk',
}
export function ConfirmEmail({ token }: { token: string }) {
  const [result, show] = useState('Confirming your email…')
  useEffect(() => {
    history.replaceState(null, '', location.pathname)
    void api('verify', { token })
      .then(() => location.replace('/login?registration=1'))
      .catch((e) => show(message(e)))
  }, [token])
  return (
    <main className="wrap">
      <section className="panel staff">
        <h1>Staff verification</h1>
        <p role="status">{result}</p>
        <a className="mapLink" href="/login">
          Staff sign in
        </a>
      </section>
    </main>
  )
}
type RegistrationState = {
  role: 'manager' | 'operator'
  email: string
  state: 'pending' | 'approved' | 'closed'
}
export function Registration({ done }: { done: (user: User) => void }) {
  const [data, setData] = useState<RegistrationState | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, fail] = useState('')
  const [remember, setRemember] = useState(false)
  const [waiting, setWaiting] = useState(false)
  useEffect(() => {
    let cancelled = false
    let timer: number
    async function check() {
      try {
        const current = await api<RegistrationState | null>('registration')
        if (cancelled) return
        setData(current)
        fail('')
        if (waiting && current?.state === 'approved') {
          const result = await api<{ state: string; user?: User }>('registration', { remember })
          if (cancelled) return
          if (result.user) {
            done(result.user)
            return
          }
          if (result.state === 'closed') {
            setWaiting(false)
            return
          }
        }
      } catch (e) {
        if (!cancelled) fail(message(e))
      } finally {
        if (!cancelled) setLoading(false)
      }
      if (!cancelled && waiting) timer = window.setTimeout(check, 10000)
    }
    void check()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [waiting, remember])
  const closed = !data || data.state === 'closed'
  return (
    <main className="wrap">
      <section className="panel staff registration">
        <a className="staffBrand" href="/">
          <img src="/mark.svg" alt="" width="36" /> Parkify
        </a>
        <h1>
          {loading
            ? 'Checking verification…'
            : closed
              ? 'Application unavailable'
              : waiting
                ? 'Awaiting approval'
                : 'Email verified'}
        </h1>
        {data && !closed && (
          <>
            <p className="verifiedAddress">
              {data.email} · {roleNames[data.role]}
            </p>
            {waiting ? (
              <p role="status">
                Your {data.role === 'manager' ? 'Super Admin' : 'Manager'} must approve access. This
                page will sign you in automatically after approval.
              </p>
            ) : (
              <>
                <p>
                  Your email has been confirmed. Choose how long this device should stay signed in.
                </p>
                <label className="checkLine">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                  />{' '}
                  Remember me on this private device for up to 7 days
                </label>
                <button onClick={() => setWaiting(true)}>Continue to approval</button>
              </>
            )}
          </>
        )}
        {!loading && closed && (
          <p>
            Sign in using your email and password after approval. If the request was declined,
            contact your supervisor.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <a className="mapLink" href="/login">
          Leave and sign in later
        </a>
      </section>
    </main>
  )
}

export function Staff({ done }: { done: (user: User) => void }) {
  const [stage, set] = useState<'login' | 'signup' | 'verify' | 'remember' | 'pending'>('login')
  const [username, name] = useState(''),
    [password, pass] = useState(''),
    [role, choose] = useState('operator')
  const [proof, save] = useState('')
  const [remember, keep] = useState(false),
    [show, reveal] = useState(false)
  const [error, fail] = useState(''),
    [busy, wait] = useState(false)
  const login = () => api<User>('login', { username: username.trim(), password, remember })
  useEffect(() => {
    if (stage !== 'pending' && stage !== 'verify') return
    let cancelled = false
    let timer: number
    const check = async () => {
      try {
        const response = await api<{ pending: boolean; verified: boolean }>('status', { proof })
        if (cancelled) return
        if (stage === 'verify' && (response.verified || !response.pending)) {
          set('remember')
          return
        }
        if (!response.pending) {
          try {
            const user = await login()
            if (!cancelled) done(user)
          } catch {
            if (!cancelled)
              fail('The application has closed. Check with your supervisor or sign in if approved.')
          }
          return
        }
        fail('')
      } catch {
        if (!cancelled) fail('Unable to check approval. Retrying…')
      }
      if (!cancelled) timer = window.setTimeout(check, 10000)
    }
    void check()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [stage, proof])
  const signing = stage === 'login'
  const first = signing || stage === 'signup'
  const send = async () => {
    wait(true)
    fail('')
    try {
      if (signing) done(await login())
      if (stage === 'signup') {
        const result = await api<{ proof: string }>('signup', {
          email: username.trim(),
          password,
          role,
        })
        save(result.proof)
        set('verify')
        reveal(false)
      }

      if (stage === 'remember') set('pending')
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  return (
    <section className="panel staff">
      <small>Parkify · Staff access</small>
      <h1>
        {
          {
            login: 'Staff sign in',
            signup: 'Create staff account',
            verify: 'Verify your email',
            remember: 'Email verified',
            pending: 'Awaiting approval',
          }[stage]
        }
      </h1>
      {first && (
        <div className="picker">
          {(['login', 'signup'] as const).map((s) => (
            <button
              disabled={busy}
              key={s}
              aria-pressed={stage === s}
              onClick={() => {
                set(s)
                fail('')
                pass('')
                reveal(false)
              }}
            >
              {s === 'login' ? 'Login' : 'Sign up'}
            </button>
          ))}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        {first && (
          <>
            <label>
              {signing ? 'Username or email' : 'Email'}
              <input
                required
                type={signing ? 'text' : 'email'}
                value={username}
                onChange={(e) => name(e.target.value)}
                autoComplete="username"
                maxLength={254}
              />
            </label>
            {!signing && (
              <>
                <label>
                  Role
                  <select value={role} onChange={(e) => choose(e.target.value)}>
                    <option value="operator">Attendant</option>
                    <option value="manager">Manager</option>
                  </select>
                </label>
                <small>
                  {role === 'manager'
                    ? 'Super admin approval required. Only two managers can be active.'
                    : 'A manager will review your application after email verification.'}
                </small>
              </>
            )}
            <label>
              Password
              <input
                required
                type={show ? 'text' : 'password'}
                value={password}
                onChange={(e) => pass(e.target.value)}
                minLength={signing ? 1 : 12}
                maxLength={128}
                autoComplete={signing ? 'current-password' : 'new-password'}
              />
            </label>
            {!signing && <small>Use at least 12 characters.</small>}
            <label>
              <input type="checkbox" checked={show} onChange={(e) => reveal(e.target.checked)} />{' '}
              Show password
            </label>
          </>
        )}
        {stage === 'verify' && (
          <>
            <p role="status">
              Open the confirmation link sent to {username}. Keep this tab open. It will continue
              automatically after verification.
            </p>
          </>
        )}
        {(signing || stage === 'remember') && (
          <label>
            <input type="checkbox" checked={remember} onChange={(e) => keep(e.target.checked)} />{' '}
            Remember me on this private device for up to 7 days
          </label>
        )}
        {stage === 'pending' && (
          <p role="status">
            Your {role === 'manager' ? 'super admin' : 'manager'} must approve access. Keep this tab
            open to sign in automatically. If you leave, sign in after approval.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {stage !== 'pending' && stage !== 'verify' && (
          <button disabled={busy}>
            {busy
              ? 'Please wait…'
              : {
                  login: 'Sign in',
                  signup: 'Send verification link',
                  remember: 'Continue to approval',
                }[stage]}
          </button>
        )}
        {!first && (
          <button
            type="button"
            disabled={busy}
            className="quiet"
            onClick={() => {
              set(stage === 'verify' ? 'signup' : 'login')
              fail('')
              pass('')
            }}
          >
            {stage === 'verify' ? 'Return to signup' : 'Leave and sign in later'}
          </button>
        )}
      </form>
    </section>
  )
}
type Member = { id: string; email: string | null; username: string | null; enabled: boolean | null }
function memberName(member: Member, admin: boolean) {
  if (member.email) return member.email
  if (member.username && !/^pf-[0-9a-f]{8}$/i.test(member.username)) return member.username
  return admin ? 'Manager' : 'Attendant'
}
export function Team({ admin }: { admin: boolean }) {
  const [rows, update] = useState<Member[]>([]),
    [busy, wait] = useState(true),
    [error, fail] = useState('')
  async function load(id?: string, decision?: string) {
    wait(true)
    fail('')
    try {
      update(await api<Member[]>('team', id ? { id, decision } : undefined))
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    void load()
  }, [])
  const full = admin && rows.filter((r) => r.enabled).length >= 2
  return (
    <section className="panel wide staff">
      <div className="between">
        <h2>
          {admin ? 'Managers' : 'Attendants'}
          {rows.length > 0 && ' · ' + rows.filter((r) => r.enabled).length + ' active'}
        </h2>
        <button className="quiet" disabled={busy} onClick={() => void load()}>
          Refresh team
        </button>
      </div>
      {full && (
        <p role="status">Two-manager limit reached. Suspend one before approving another.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {!busy && !error && !rows.length && <p>No staff or pending applications.</p>}
      {rows.map((m) => (
        <div className="member" key={m.id}>
          <div>
            <strong>{memberName(m, admin)}</strong>
            <span className="memberState">
              {m.username
                ? m.enabled
                  ? 'Active'
                  : 'Suspended'
                : 'Email verified · Pending approval'}
            </span>
          </div>
          {(m.username ? [m.enabled ? 'suspend' : 'restore'] : ['approve', 'reject']).map((d) => (
            <button
              key={d}
              className="outline"
              disabled={busy || (full && ['restore', 'approve'].includes(d))}
              onClick={() => {
                if (confirm(d + ' access for ' + memberName(m, admin) + '?')) void load(m.id, d)
              }}
            >
              {d}
            </button>
          ))}
        </div>
      ))}
    </section>
  )
}
