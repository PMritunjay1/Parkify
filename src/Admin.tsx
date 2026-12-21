import { ParkingMap } from './Map'
import { Activity } from './Operations'
import { useCallback, useState, useEffect } from 'react'
import type { Bay, Message, Report } from '../shared/parking'
import { api, cash, message } from './client'
export function Admin({ refresh }: { refresh: () => void }) {
  const [report, setReport] = useState<Report>([])
  const [bays, setBays] = useState<Bay[]>([])
  const [messages, setMessages] = useState<Message[]>([])
  const [lot, choose] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const load = useCallback(
    async (path?: string, body?: object) => {
      setBusy(true)
      setError('')
      try {
        if (path) {
          await api(path, body)
          refresh()
        }
        const [r, b, m] = await Promise.all([
          api<Report>('report'),
          api<Bay[]>('bays'),
          api<Message[]>('messages'),
        ])
        setReport(r)
        setBays(b)
        setMessages(m)
      } catch (e) {
        setError(message(e))
      } finally {
        setBusy(false)
      }
    },
    [refresh],
  )
  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    if (busy) return
    let cancelled = false
    const timer = setInterval(async () => {
      if (document.hidden) return
      try {
        const updated = await api<Bay[]>('bays')
        if (!cancelled) setBays(updated)
      } catch (e) {
        if (!cancelled) setError(message(e))
      }
    }, 30000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [busy])
  const selected = lot || bays[0]?.lot
  return (
    <section className="panel wide">
      <div className="between">
        <h1>Administration</h1>
        <button className="quiet" disabled={busy} onClick={() => void load()}>
          Refresh
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <p>
        Revenue today · <strong>{report[0] ? cash(report[0].cash) : '…'}</strong> ·{' '}
        {new Set(bays.map((b) => b.lot)).size} lots ·{' '}
        <a href="/records_search.html">View tickets</a>
      </p>
      <Activity bays={bays} />
      <ParkingMap staff source={bays} />

      <h2>Last seven days · IST</h2>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Entries</th>
            <th>Exits</th>
            <th>Revenue</th>
          </tr>
        </thead>
        <tbody>
          {report.map((r) => (
            <tr key={r.day}>
              <td>{r.day}</td>
              <td>{r.entries}</td>
              <td>{r.exits}</td>
              <td>{cash(r.cash)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Bay maintenance</h2>
      <select
        aria-label="Parking lot"
        value={selected ?? ''}
        onChange={(e) => choose(e.target.value)}
      >
        {[...new Set(bays.map((b) => b.lot))].map((l) => (
          <option key={l}>{l}</option>
        ))}
      </select>
      <p>Choose a free bay to close it or a closed bay to reopen it. Occupied bays are locked.</p>
      <div className="bays">
        {bays
          .filter((b) => b.lot === selected)
          .map((b) => (
            <button
              className={b.closed ? 'closed' : ''}
              title={b.kind}
              key={b.code}
              disabled={b.busy || busy}
              onClick={() => void load('bays', { code: b.code, closed: !b.closed })}
            >
              {b.code}
              <small>{b.busy ? 'In use' : b.closed ? 'Closed' : 'Free'}</small>
            </button>
          ))}
      </div>
      <h2>Support inbox</h2>
      {messages.map((m) => (
        <article key={m.id}>
          <b>{m.email}</b>
          <p>{m.body}</p>
          <button disabled={busy} onClick={() => void load('resolve', { id: m.id })}>
            Resolve
          </button>
        </article>
      ))}
      {!busy && !error && !messages.length && <p>No open messages.</p>}
    </section>
  )
}
