import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Printer, Search, ArrowRight } from 'lucide-react'
import { type Stay, type Kind, rates } from '../shared/parking'
import { VehiclePicker } from './Availability'
import { cash, api, message, time } from './client'
function Ticket({ stay }: { stay: Stay }) {
  return (
    <article className="ticket">
      <div className="between">
        <div>
          <small>{stay.exited ? 'CASH RECEIPT' : 'PARKING TICKET'}</small>
          <h2>{stay.plate}</h2>
          {stay.lot} · Bay <b>{stay.bay}</b> · {stay.kind}
        </div>
        <QRCodeSVG value={stay.id} size={90} title="Ticket reference" />
      </div>
      <p>Entry · {time(stay.entered)}</p>
      {stay.exited && <p>Exit · {time(stay.exited)}</p>}
      <p>
        {stay.exited ? 'Received' : 'Current fee'} · <b>{cash(stay.due)}</b>
        {stay.penalty > 0 ? ' (includes ' + cash(stay.penalty) + ' penalty)' : ''}
      </p>
      <code>{stay.id}</code>
      <button
        className="quiet"
        onClick={(event) => {
          const ticket = event.currentTarget.closest('article')!
          ticket.classList.add('printing')
          window.print()
          ticket.classList.remove('printing')
        }}
      >
        <Printer size={17} />
        Print
      </button>
    </article>
  )
}
export function Gate({ admin, refresh }: { admin: boolean; refresh: () => void }) {
  const [mode, setMode] = useState<'entry' | 'lookup'>('entry')
  const [kind, choose] = useState<Kind>('Compact')
  const [input, setInput] = useState('')
  const [rows, setRows] = useState<Stay[]>([])
  const [lost, setLost] = useState(false)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  function reset() {
    setRows([])
    setLost(false)
    setError('')
    setKey(crypto.randomUUID())
  }
  async function submit(stay?: Stay) {
    setBusy(true)
    setError('')
    try {
      if (stay) {
        const amount = stay.due + (lost ? rates[stay.kind].lost : 0)
        const receipt = await api<Stay>('exit', { key, id: stay.id, lost, amount })
        setRows([receipt])
        refresh()
      } else if (mode === 'entry') {
        const ticket = await api<Stay>('entry', { plate: input, kind, key })
        setRows([ticket])
        refresh()
      } else {
        setRows(await api<Stay[]>('lookup', { query: input }))
      }
      setLost(false)
      setKey(crypto.randomUUID())
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel">
      <h1>Gate console</h1>
      <div className="picker">
        {(['entry', 'lookup'] as const).map((x) => (
          <button
            key={x}
            disabled={busy}
            aria-pressed={mode === x}
            onClick={() => {
              setMode(x)
              setInput('')
              reset()
            }}
          >
            {x === 'entry' ? 'New entry' : 'Search & exit'}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <label>
          {mode === 'entry' ? 'Vehicle registration' : 'Registration or ticket ID'}
          <input
            required
            maxLength={mode === 'entry' ? 24 : 40}
            placeholder="DL01AB1234"
            value={input}
            disabled={busy}
            onChange={(e) => {
              reset()
              setInput(e.target.value)
            }}
          />
        </label>
        {mode === 'entry' && (
          <VehiclePicker
            kind={kind}
            choose={(k) => {
              if (!busy) {
                choose(k)
                reset()
              }
            }}
          />
        )}
        <button disabled={busy || (mode === 'entry' && !!rows.length)}>
          {mode === 'entry' ? (
            <>
              Assign bay <ArrowRight size={18} />
            </>
          ) : (
            <>
              <Search size={18} />
              Find tickets
            </>
          )}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {rows.map((stay) => (
        <div key={stay.id}>
          <Ticket stay={stay} />
          {mode === 'lookup' && !stay.exited && (
            <div className="pay">
              {admin && (
                <label>
                  <input
                    type="checkbox"
                    checked={lost}
                    disabled={busy}
                    onChange={(e) => {
                      setLost(e.target.checked)
                      setKey(crypto.randomUUID())
                    }}
                  />{' '}
                  Lost ticket · add {cash(rates[stay.kind].lost)}
                </label>
              )}
              <button disabled={busy} onClick={() => void submit(stay)}>
                Confirm {cash(stay.due + (lost ? rates[stay.kind].lost : 0))} received &amp; release
                bay
              </button>
            </div>
          )}
        </div>
      ))}
      {rows.length > 0 && (
        <button
          className="quiet"
          onClick={() => {
            reset()
            setInput('')
          }}
          disabled={busy}
        >
          Clear record
        </button>
      )}
    </section>
  )
}
