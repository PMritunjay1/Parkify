import { Rules, BreakdownView } from './Pricing'
import { useEffect, useState, useRef } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Printer } from 'lucide-react'
import { type Stay, type Kind, type AvailabilityRow } from '../shared/parking'
import { VehiclePicker, labels } from './Availability'
import { cash, api, message, time } from './client'
import type { VehicleSuggestion } from './VehicleVision'
import { Camera } from './Camera'
import { RequestHelp } from './Help'
import { Checkout } from './Checkout'

function Ticket({ stay, entry }: { stay: Stay; entry: boolean }) {
  const valid = new Date(Date.parse(stay.entered) + 7 * 86400000).toISOString()
  const weekly = stay.rate.policy === 'weekly'
  return (
    <article className="ticket stub">
      <h2>Parkify</h2>
      <small>
        {!stay.exited
          ? 'PARKING TICKET'
          : stay.demo
            ? 'DEMO RECEIPT'
            : stay.upi
              ? 'UPI RECEIPT'
              : stay.received
                ? 'CASH RECEIPT'
                : 'FREE EXIT'}
      </small>
      <h2>{stay.plate}</h2>
      <div>{labels[stay.kind]}</div>
      <p>Generated at · {time(stay.entered)}</p>
      {weekly && <p>Valid till · {time(valid)}</p>}
      <QRCodeSVG value={stay.id} size={176} marginSize={4} level="M" title="Scan at exit" />
      <strong>{stay.lot}</strong>
      <h2>Bay {stay.bay}</h2>
      <details>
        <summary>Ticket ID for manual lookup</summary>
        <code>{stay.id}</code>
      </details>
      {entry ? (
        <>
          <Rules rate={stay.rate} />
          <small>Keep this ticket for exit. Overstays continue at the hourly rate.</small>
        </>
      ) : (
        <>
          {stay.exited && <p>Exit · {time(stay.exited)}</p>}
          {!stay.exited && weekly && Date.parse(stay.pricedAt) > Date.parse(valid) && (
            <p>Overstay · Seven days exceeded. Additional hours included.</p>
          )}
          <BreakdownView
            rate={stay.rate}
            bill={stay.breakdown}
            penalty={stay.penalty}
            received={stay.demo ? null : stay.received}
          />
          <p className="ticketTotal">
            {stay.exited ? 'Received' : 'Current fee'} <b>{cash(stay.received ?? stay.due)}</b>
          </p>
        </>
      )}
      <button
        className="quiet"
        onClick={(event) => {
          const ticket = event.currentTarget.closest('article')!
          ticket.classList.add('printing')
          try {
            window.print()
          } finally {
            ticket.classList.remove('printing')
          }
        }}
      >
        <Printer size={17} />
        Print {stay.exited ? 'receipt' : 'ticket'}
      </button>
    </article>
  )
}

export function Gate({
  admin,
  kiosk,
  mode,
  autoCamera = false,
}: {
  admin: boolean
  kiosk: boolean
  mode: 'entry' | 'lookup'
  autoCamera?: boolean
}) {
  const entry = mode === 'entry'
  const [kind, choose] = useState<Kind>('Compact')
  const scanner = useRef<HTMLInputElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  const [input, setInput] = useState(() =>
    entry
      ? (() => {
          try {
            return sessionStorage.getItem('parkify-express-pass') || ''
          } catch {
            return ''
          }
        })()
      : new URLSearchParams(location.search).get('ticket') || '',
  )
  const [rows, setRows] = useState<Stay[]>([])
  const referenceReady = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(input.trim())
  useEffect(() => {
    if (!rows.length) (referenceReady ? submitButton : scanner).current?.focus()
  }, [referenceReady, rows])
  const [key, rekey] = useState(() => crypto.randomUUID())
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [opening, open] = useState(false)
  const [held, hold] = useState(false)
  const [rates, load] = useState<AvailabilityRow[]>([])
  const [review, confirmPlate] = useState(false)
  const [suggestion, setSuggestion] = useState<VehicleSuggestion>()
  const [rateError, setRateError] = useState('')
  const refreshRates = () => {
    setRateError('')
    void api<AvailabilityRow[]>('lots')
      .then(load)
      .catch((e) => {
        load([])
        setRateError(message(e))
      })
  }
  const [seconds, count] = useState(30)
  const rate = rates.find((r) => r.kind === kind)?.rate
  function next() {
    setRows([])
    setInput('')
    try {
      sessionStorage.removeItem('parkify-express-pass')
    } catch {
      /* storage unavailable */
    }
    fail('')
    open(false)
    hold(false)
    confirmPlate(false)
    setSuggestion(undefined)
    rekey(crypto.randomUUID())
    count(30)
    choose('Compact')
  }
  useEffect(() => {
    if (!rows.length && !busy) scanner.current?.focus()
    if (!entry || rows.length || busy) return
    refreshRates()
  }, [entry, rows, busy])
  useEffect(() => {
    if (busy || held) return
    if (entry && rows.length) {
      const end = Date.now() + 30000
      const tick = setInterval(() => count(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 500)
      const timer = setTimeout(next, 30000)
      return () => {
        clearTimeout(timer)
        clearInterval(tick)
      }
    }
    if (opening || (kiosk && (rows.length || input || error))) {
      const timer = setTimeout(next, opening ? 12000 : 45000)
      return () => clearTimeout(timer)
    }
  }, [rows, input, error, entry, busy, opening, held, kiosk])
  async function submit(value: string) {
    if (busy) return
    wait(true)
    fail('')
    try {
      if (entry) {
        const stay = await api<Stay>(
          'entry',
          value.trim().length === 36 ? { pass: value.trim() } : { plate: value, kind, key },
        )
        setRows([stay])
        try {
          sessionStorage.removeItem('parkify-express-pass')
        } catch {
          /* storage unavailable */
        }
      } else setRows(await api<Stay[]>('lookup', { query: value }))
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  const title = entry ? 'New entry' : 'Exit gate'
  return (
    <section className="panel lane">
      {!rows.length ? (
        <>
          <h1>{title}</h1>
          <Camera
            plate={entry}
            autoOpen={autoCamera}
            onVehicle={(result) => {
              setSuggestion(result)
              if (result) {
                choose(result.kind)
                rekey(crypto.randomUUID())
              }
            }}
            onRead={(value) => {
              setInput(value)
              fail('')
              rekey(crypto.randomUUID())
              if (entry) confirmPlate(true)
              else void submit(value)
            }}
          />
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submit(input)
            }}
          >
            {referenceReady ? (
              <div className="between">
                <strong>{entry ? 'Express pass ready' : 'Ticket ready'}</strong>
                <button className="quiet" type="button" disabled={busy} onClick={next}>
                  Clear
                </button>
              </div>
            ) : (
              <label>
                {entry
                  ? 'Vehicle registration or express pass'
                  : kiosk
                    ? 'Ticket ID'
                    : 'Registration or ticket ID'}
                <input
                  required
                  ref={scanner}
                  maxLength={40}
                  placeholder={
                    entry
                      ? 'Type DL01AB1234 or scan a pass'
                      : kiosk
                        ? 'Scan ticket'
                        : 'Scan ticket or enter plate'
                  }
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  value={input}
                  disabled={busy}
                  onChange={(e) => {
                    setInput(e.target.value)
                    fail('')
                    rekey(crypto.randomUUID())
                  }}
                />
              </label>
            )}
            {entry && !referenceReady && (
              <>
                {review && (
                  <strong>Check the plate and select the vehicle type before issuing.</strong>
                )}
                {suggestion && (
                  <p className="visionResult">
                    AI suggestion · {labels[suggestion.kind]} (
                    {Math.round(suggestion.confidence * 100)}% confidence). Confirm the category.
                  </p>
                )}
                <VehiclePicker
                  kind={kind}
                  choose={(k) => {
                    choose(k)
                    rekey(crypto.randomUUID())
                  }}
                />
                <div className="laneRate">
                  <b>{labels[kind]} · Parking rates</b>
                  {rate ? (
                    <Rules rate={rate} />
                  ) : rateError ? (
                    <>
                      <p role="alert">{rateError}</p>
                      <button type="button" className="outline" onClick={refreshRates}>
                        Retry parking rates
                      </button>
                    </>
                  ) : (
                    <p>Loading prices…</p>
                  )}
                </div>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <button ref={submitButton} disabled={busy || (entry && !rate && !referenceReady)}>
              {busy ? 'Checking…' : entry ? 'Assign bay & generate ticket' : 'Find tickets'}
            </button>
          </form>
        </>
      ) : (
        <>
          {opening && (
            <div className="opening" role="status">
              <strong>
                {rows[0].demo
                  ? 'Demo payment approved'
                  : rows[0].received
                    ? 'Payment confirmed'
                    : 'Free exit confirmed'}
              </strong>
              <div className="arm" />
              <b>Barrier opening · Simulation</b>
            </div>
          )}
          {entry && (
            <div className="between">
              <button onClick={next}>New entry</button>
              <small>Auto reset in {seconds}s</small>
            </div>
          )}
          {rows.map((stay) => (
            <div key={stay.id}>
              {!entry && !stay.exited && (
                <Checkout
                  stay={stay}
                  admin={admin}
                  kiosk={kiosk}
                  hold={hold}
                  paid={(receipt) => {
                    hold(false)
                    setRows([receipt])
                    open(true)
                  }}
                />
              )}
              {!entry && stay.exited && !opening && <p>Already settled. Barrier remains closed.</p>}
              <Ticket stay={stay} entry={entry} />
            </div>
          ))}
          {!entry && (
            <button className="quiet" disabled={held} onClick={next}>
              Next vehicle
            </button>
          )}
        </>
      )}
      <RequestHelp gate={entry ? 'entry' : 'exit'} />
    </section>
  )
}
