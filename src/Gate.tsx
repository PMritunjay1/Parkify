import { Rules, BreakdownView } from './Pricing'
import { useEffect, useState, useRef } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Printer, Search, ArrowRight } from 'lucide-react'
import { type Stay, type Kind } from '../shared/parking'
import { VehiclePicker } from './Availability'
import { cash, api, message, time } from './client'
function Ticket({ stay, lost }: { stay: Stay; lost: boolean }) {
  const penalty = stay.exited ? stay.penalty : lost ? stay.lostFee : 0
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
      <Rules rate={stay.rate} />
      <BreakdownView
        rate={stay.rate}
        bill={stay.breakdown}
        penalty={penalty}
        received={stay.received}
      />
      <p className="ticketTotal">
        {stay.exited ? 'Received' : 'Current fee'}{' '}
        <b>{cash(stay.received ?? stay.due + penalty)}</b>
      </p>
      {!stay.exited && (
        <small>Checked at {time(stay.pricedAt)}. The fee is verified again at exit.</small>
      )}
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
export function Gate({
  admin,
  kiosk,
  mode,
}: {
  admin: boolean
  kiosk: boolean
  mode: 'entry' | 'lookup'
}) {
  const [kind, choose] = useState<Kind>('Compact')
  const scanner = useRef<HTMLInputElement>(null)
  const [input, setInput] = useState('')
  const [rows, setRows] = useState<Stay[]>([])
  const [lost, setLost] = useState(false)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!busy && !rows.length) scanner.current?.focus()
    if (!kiosk || busy || (!rows.length && !input && !error)) return
    const timer = setTimeout(() => {
      reset()
      setInput('')
    }, 45000)
    return () => clearTimeout(timer)
  }, [kiosk, rows, busy, input, error])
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
        const amount = stay.due + (lost ? stay.lostFee : 0)
        const receipt = await api<Stay>('exit', { key, id: stay.id, lost, amount })
        setRows([receipt])
      } else if (mode === 'entry') {
        const ticket = await api<Stay>(
          'entry',
          input.trim().length === 36 ? { pass: input.trim() } : { plate: input, kind, key },
        )
        setRows([ticket])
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
      <h1>{mode === 'entry' ? 'New entry' : 'Exit gate'}</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy) void submit()
        }}
      >
        <small>
          {mode === 'entry'
            ? 'Scan an express pass with a USB QR reader or enter a plate and select the vehicle type. Press Enter to issue the ticket.'
            : kiosk
              ? 'Scan the ticket QR or type the ticket ID.'
              : 'Enter a plate or scan the ticket ID with a QR reader to find the current fee.'}
        </small>
        <label>
          {mode === 'entry'
            ? 'Vehicle registration or express pass'
            : kiosk
              ? 'Ticket ID'
              : 'Registration or ticket ID'}
          <input
            required
            ref={scanner}
            maxLength={40}
            placeholder={
              mode === 'entry'
                ? 'Scan pass or type DL01AB1234'
                : kiosk
                  ? 'Scan ticket'
                  : 'Plate number or ticket ID'
            }
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            value={input}
            disabled={busy}
            onChange={(e) => {
              reset()
              setInput(e.target.value)
            }}
          />
        </label>
        {mode === 'entry' && input.length !== 36 && (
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
      {busy && <p role="status">Checking the parking record…</p>}
      {rows.length > 0 && (
        <p role="status">
          {mode === 'entry'
            ? 'Bay assigned. Print the ticket for the driver.'
            : rows[0].exited
              ? 'This ticket has been settled.'
              : kiosk
                ? 'Review the fee below.'
                : 'Check the fee and collect payment before releasing the bay.'}
        </p>
      )}
      {rows.map((stay) => (
        <div key={stay.id}>
          <Ticket stay={stay} lost={!stay.exited && lost} />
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
                  Lost ticket · add {cash(stay.lostFee)}
                </label>
              )}
              {kiosk && stay.due > 0 ? (
                <p>Take this ticket to the payment desk. Only staff can confirm cash payments.</p>
              ) : (
                <button disabled={busy} onClick={() => void submit(stay)}>
                  {stay.due === 0 && !lost
                    ? 'Free exit · release bay'
                    : 'Confirm ' +
                      cash(stay.due + (lost ? stay.lostFee : 0)) +
                      ' received & release bay'}
                </button>
              )}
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
          {mode === 'entry' ? 'Next vehicle' : 'Clear record'}
        </button>
      )}
    </section>
  )
}
