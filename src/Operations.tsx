import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import type { Kind, Report, Stay, Bay } from '../shared/parking'
import { api, message, time, cash } from './client'
import { VehiclePicker } from './Availability'

export function Express() {
  const [kind, choose] = useState<Kind>('Compact')
  const [pass, setPass] = useState<{ id: string; expires: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [plate, setPlate] = useState('')
  useEffect(() => {
    if (!pass) return
    const timer = setTimeout(
      () => {
        setPass(null)
        setError('Pass expired. Generate a fresh code.')
      },
      Math.max(0, Date.parse(pass.expires) - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [pass])
  return (
    <section className="panel">
      <h1>Express entry</h1>
      {pass ? (
        <article className="ticket express">
          <h2>{plate.toUpperCase()}</h2>
          <p>
            {kind} · Valid until {time(pass.expires)}
          </p>
          <QRCodeSVG size={180} value={pass.id} title="Gate pass" />
          <code>{pass.id}</code>
          <p>
            Show this code at the entry scanner. Collect your bay number and exit ticket at the
            gate.
          </p>
          <button onClick={() => setPass(null)}>Start over</button>
        </article>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setError('')
            try {
              setPass(await api('prepare', { plate, kind }))
            } catch (e) {
              setError(message(e))
            } finally {
              setBusy(false)
            }
          }}
        >
          <p>
            Get your QR before reaching the gate. It lasts 30 minutes. Your clock starts and a bay
            is assigned only when the gate accepts your pass.
          </p>
          <label>
            Vehicle registration
            <input
              required
              maxLength={24}
              value={plate}
              placeholder="DL01AB1234"
              onChange={(e) => setPlate(e.target.value)}
              disabled={busy}
            />
          </label>
          <VehiclePicker
            kind={kind}
            choose={(k) => {
              if (!busy) choose(k)
            }}
          />
          <button disabled={busy}>Generate QR pass</button>
          <small>No reservation or payment required. Keep this code private.</small>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
type History = {
  items: (Pick<
    Stay,
    'id' | 'plate' | 'bay' | 'entered' | 'exited' | 'received' | 'demo' | 'upi'
  > & {
    legacy_id: number | null
  })[]
  more: boolean
}
export function Records({ admin }: { admin: boolean }) {
  const [data, set] = useState<History>()
  const [note, notify] = useState('')
  const [filters, change] = useState({ term: '', day: '', state: 'all' })
  const [offset, move] = useState(0)
  const [busy, wait] = useState(false)
  async function search(start: number) {
    wait(true)
    notify('')
    try {
      set(await api('records', { ...filters, offset: start }))
      move(start)
    } catch (e) {
      notify(message(e))
    } finally {
      wait(false)
    }
  }
  function update(field: string, value: string) {
    set(undefined)
    change({ ...filters, [field]: value })
  }
  return (
    <section className="panel wide">
      <h1>Ticket records</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void search(0)
        }}
      >
        <label>
          Plate, bay or ticket number
          <input maxLength={40} disabled={busy} onChange={(e) => update('term', e.target.value)} />
        </label>
        <div className="between">
          <label>
            Entry date · IST
            <input type="date" disabled={busy} onChange={(e) => update('day', e.target.value)} />
          </label>
          <label>
            Status
            <select disabled={busy} onChange={(e) => update('state', e.target.value)}>
              <option value="all">All tickets</option>
              <option value="active">Parked</option>
              <option value="paid">Settled</option>
            </select>
          </label>
        </div>
        <button disabled={busy}>Search records</button>
      </form>
      {note && <p role="status">{note}</p>}
      {data && !data.items.length && <p>No matching tickets.</p>}
      {data?.items.map((row) => (
        <article key={row.id}>
          <div className="between">
            <b>
              {row.plate} · {row.bay}
            </b>
            {row.received === null
              ? 'Parked'
              : row.demo
                ? 'Demo · ₹0'
                : row.received
                  ? (row.upi ? 'UPI · ' : 'Cash · ') + cash(row.received)
                  : 'Free exit'}
          </div>
          <p>
            {time(row.entered)} {row.exited && ' → ' + time(row.exited)}
          </p>
          <code>
            {row.id}
            {row.legacy_id && ' · Old ticket ' + row.legacy_id}
          </code>
          {admin && row.exited && Date.now() - Date.parse(row.exited) < 300000 && (
            <button
              onClick={async () => {
                try {
                  await api('release', { id: row.id })
                  notify('Simulated release logged. No barrier connected.')
                } catch (e) {
                  notify(message(e))
                }
              }}
            >
              Simulate barrier release
            </button>
          )}
        </article>
      ))}
      {data && (
        <div className="between">
          <button disabled={busy || offset === 0} onClick={() => void search(offset - 25)}>
            Previous
          </button>
          <button disabled={busy || !data.more} onClick={() => void search(offset + 25)}>
            Next
          </button>
        </div>
      )}
    </section>
  )
}
export function Reports() {
  const [rows, set] = useState<Report>([])
  const [error, fail] = useState('')
  useEffect(() => {
    api<Report>('report')
      .then(set)
      .catch((e) => fail(message(e)))
  }, [])
  function csv() {
    const text = [
      'IST date,Entries,Exits,Occupied at close or now,Revenue INR',
      ...rows.map((r) => [r.day, r.entries, r.exits, r.occupied, r.cash / 100].join(',')),
    ].join('\r\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
    link.download = 'parkify-week.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return (
    <section className="panel wide">
      <h1>Weekly reports</h1>
      <p>
        Seven calendar days in India. Occupancy counts parked vehicles at day end or now for today.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="between">
        <button disabled={!rows.length} onClick={csv}>
          Download CSV
        </button>
        <button onClick={() => window.print()}>Print / Save PDF</button>
      </div>
      {(['cash', 'occupied'] as const).map((key) => (
        <div key={key}>
          <h2>{key === 'cash' ? 'Revenue collected' : 'Occupied bays'}</h2>
          {[...rows].reverse().map((r) => (
            <div className="bar" key={r.day}>
              <span>{r.day.slice(5)}</span>
              <meter
                aria-label={r.day + ' ' + key}
                min={0}
                max={Math.max(1, ...rows.map((d) => d[key]))}
                value={r[key]}
              />
              <b>{key === 'cash' ? cash(r.cash) : r.occupied}</b>
            </div>
          ))}
        </div>
      ))}
      <h2>Gate traffic</h2>
      {rows.map((r) => (
        <div key={r.day} className="between">
          <span>{r.day}</span>
          <span>
            {r.entries} in · {r.exits} out
          </span>
        </div>
      ))}
    </section>
  )
}
export function Activity({ bays }: { bays: Bay[] }) {
  const [events, set] = useState<{ action: string; created_at: string; bay: string }[]>([])
  const [error, fail] = useState('')
  useEffect(() => {
    const poll = () => {
      if (!document.hidden)
        api<typeof events>('activity')
          .then((items) => {
            set(items)
            fail('')
          })
          .catch((e) => fail(message(e)))
    }
    poll()
    const timer = setInterval(poll, 15000)
    return () => clearInterval(timer)
  }, [])
  return (
    <>
      <div className="cards">
        {[
          ['Available', bays.filter((b) => !b.busy && !b.closed).length],
          ['Occupied', bays.filter((b) => b.busy).length],
          ['Closed', bays.filter((b) => b.closed).length],
        ].map(([label, n]) => (
          <article key={label}>
            <small>{label}</small>
            <h2>{n}</h2>
          </article>
        ))}
      </div>
      <details>
        <summary>Latest gate events · refreshes every 15 seconds</summary>
        {error && <p role="alert">{error}</p>}
        {!events.length && !error && <p>No recent gate activity.</p>}
        {events.map((e, i) => (
          <p key={i}>
            {time(e.created_at)} · {e.bay} · {e.action}
          </p>
        ))}
      </details>
    </>
  )
}
