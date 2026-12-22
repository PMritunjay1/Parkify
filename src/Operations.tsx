import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import type { Kind, Report, Stay, Bay } from '../shared/parking'
import { api, message, time, cash } from './client'
import { VehiclePicker, labels } from './Availability'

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
      <h1>Prepare an express pass</h1>
      {pass ? (
        <article className="ticket express">
          <small>ADVANCE ENTRY PASS</small>
          <h2>{plate.toUpperCase()}</h2>
          <p>
            {labels[kind]} · Valid until {time(pass.expires)}
          </p>
          <QRCodeSVG size={180} value={pass.id} title="Gate pass" />
          <details>
            <summary>Pass ID for manual entry</summary>
            <code>{pass.id}</code>
          </details>
          <p>
            Show this code at the entry scanner. Collect your bay number and exit ticket at the
            gate.
          </p>
          <button
            onClick={() => {
              try {
                sessionStorage.setItem('parkify-express-pass', pass.id)
                location.assign('/entry')
              } catch {
                setError('Copy the pass ID and open the entry gate.')
              }
            }}
          >
            Continue at entry gate
          </button>
          <button className="quiet" onClick={() => setPass(null)}>
            Start over
          </button>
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
    'id' | 'plate' | 'bay' | 'entered' | 'exited' | 'received' | 'demo' | 'upi' | 'lot' | 'kind'
  > & {
    legacy_id: number | null
  })[]
  more: boolean
}
export function Records({ admin }: { admin: boolean }) {
  const [data, set] = useState<History>()
  const [note, notify] = useState('')
  const [filters, change] = useState({
    term: '',
    day: '',
    state: 'all',
    sort: 'recent',
    lot: '',
    kind: '',
  })
  const [offset, move] = useState(0)
  const [pageSize, resize] = useState(25)
  const [lots, setLots] = useState<string[]>([])
  useEffect(() => {
    api<{ lot: string }[]>('lots')
      .then((rows) => setLots([...new Set(rows.map((r) => r.lot))]))
      .catch((e) => notify(message(e)))
  }, [])
  const [busy, wait] = useState(false)
  async function search(start: number) {
    wait(true)
    notify('')
    try {
      set(await api('records', { ...filters, offset: start, pageSize }))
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
        <div className="reportControls">
          <label>
            Parking lot
            <select value={filters.lot} onChange={(e) => update('lot', e.target.value)}>
              <option value="">All lots</option>
              {lots.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
          <label>
            Vehicle type
            <select value={filters.kind} onChange={(e) => update('kind', e.target.value)}>
              <option value="">All types</option>
              {Object.entries(labels).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Results per page
            <select
              value={pageSize}
              onChange={(e) => {
                resize(Number(e.target.value))
                set(undefined)
              }}
            >
              {[10, 25, 50].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Order records
          <select disabled={busy} onChange={(e) => update('sort', e.target.value)}>
            <option value="recent">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="plate">Registration A–Z</option>
            <option value="amount">Highest amount</option>
          </select>
        </label>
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
            {row.lot} · {labels[row.kind]}
          </p>
          <p>
            {time(row.entered)} {row.exited && ' → ' + time(row.exited)}
          </p>
          <details>
            <summary>Ticket reference</summary>
            <code>{row.id}</code>
            {row.legacy_id && <p>Old ticket {row.legacy_id}</p>}
          </details>
          {admin && !row.exited && (
            <a href={'/exit?ticket=' + encodeURIComponent(row.id)}>Inspect / assisted checkout</a>
          )}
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
          <button disabled={busy || offset === 0} onClick={() => void search(offset - pageSize)}>
            Previous
          </button>
          <button disabled={busy || !data.more} onClick={() => void search(offset + pageSize)}>
            Next
          </button>
        </div>
      )}
    </section>
  )
}
export function Reports() {
  const [data, set] = useState<Report>([])
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
  const [end, choose] = useState(today)
  const [filter, search] = useState('')
  const [sort, order] = useState<'day' | 'cash' | 'entries' | 'exits' | 'occupied'>('day')
  const [desc, reverse] = useState(true)
  const rows = data
    .filter((r) => r.day.includes(filter.trim()))
    .sort((a, b) => (desc ? -1 : 1) * (a[sort] < b[sort] ? -1 : a[sort] > b[sort] ? 1 : 0))
  const [error, fail] = useState('')
  useEffect(() => {
    let active = true
    fail('')
    set([])
    if (end && end <= today)
      api<Report>('report?end=' + end)
        .then((value) => {
          if (active) set(value)
        })
        .catch((e) => {
          if (active) fail(message(e))
        })
    else fail('Select a week ending today or earlier.')
    return () => {
      active = false
    }
  }, [end, today])
  async function pdf() {
    try {
      const { download } = await import('./ReportPdf')
      await download(rows, end)
    } catch (e) {
      fail(message(e))
    }
  }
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
      <div className="reportControls">
        <label>
          Week ending
          <input type="date" value={end} max={today} onChange={(e) => choose(e.target.value)} />
        </label>
        <label>
          Filter by date
          <input
            type="search"
            placeholder="YYYY-MM-DD"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <label>
          Sort by
          <select value={sort} onChange={(e) => order(e.target.value as typeof sort)}>
            <option value="day">Date</option>
            <option value="cash">Revenue</option>
            <option value="entries">Entries</option>
            <option value="exits">Exits</option>
            <option value="occupied">Occupancy</option>
          </select>
        </label>
        <button className="outline" onClick={() => reverse(!desc)}>
          {desc ? 'Descending ↓' : 'Ascending ↑'}
        </button>
      </div>
      <p>
        <b>{cash(rows.reduce((sum, r) => sum + r.cash, 0))}</b> collected ·{' '}
        {rows.reduce((sum, r) => sum + r.entries, 0)} entries ·{' '}
        {rows.reduce((sum, r) => sum + r.exits, 0)} exits
      </p>
      {!!data.length && !rows.length && <p>No matching report dates.</p>}
      <p>
        Seven calendar days in India. Occupancy counts parked vehicles at day end or now for today.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="between">
        <button disabled={!rows.length} onClick={csv}>
          Download CSV
        </button>
        <button disabled={!rows.length} onClick={() => void pdf()}>
          Download PDF
        </button>
        <button className="quiet" onClick={() => window.print()}>
          Print
        </button>
      </div>
      {(['cash', 'occupied'] as const).map((key) => (
        <div key={key}>
          <h2>{key === 'cash' ? 'Revenue collected' : 'Occupied bays'}</h2>
          {rows.map((r) => (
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
const eventLabels: Record<string, string> = {
  enter: 'Vehicle entered',
  express: 'Express entry',
  'demo-exit': 'Demo UPI payment and exit',
  'demo-card-exit': 'Demo card payment and exit',
  exit: 'Vehicle exited',
  'lost-ticket': 'Exit with lost ticket',
  'release-request': 'Barrier reopening requested',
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
            {time(e.created_at)} · {e.bay} · {eventLabels[e.action] ?? 'Gate update'}
          </p>
        ))}
      </details>
    </>
  )
}
