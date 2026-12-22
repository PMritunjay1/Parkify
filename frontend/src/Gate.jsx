import { Rules, BreakdownView } from './Pricing.jsx'
import { useEffect, useState, useRef } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import './ticket.css'
import { Printer } from 'lucide-react'
import { VehiclePicker, labels } from './Availability.jsx'
import { cash, api, message, time } from './client.js'
import { Camera, CapturedPlate } from './Camera.jsx'
import { RequestHelp } from './Help.jsx'
import { Checkout } from './Checkout.jsx'
import { registration } from '../shared/plate.js'
function Ticket({ stay, entry }) {
  const valid = new Date(Date.parse(stay.entered) + 7 * 86400000).toISOString()
  const weekly = stay.rate.policy === 'weekly'
  return (
    <article className="ticket stub">
      <div className="ticketBrand">
        <strong>
          <img src="/mark.svg" alt="" width="32" height="32" />
          Parkify
        </strong>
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
      </div>
      <div className="ticketVehicle">
        <h2>{stay.plate}</h2>
        <span>{labels[stay.kind]}</span>
      </div>
      <div className="ticketBay">
        <strong>Bay {stay.bay}</strong>
        <span>{stay.lot}</span>
      </div>
      <div className="ticketDates">
        <div>
          Generated at<time dateTime={stay.entered}>{time(stay.entered)}</time>
        </div>
        {weekly && (
          <div>
            Valid till<time dateTime={valid}>{time(valid)}</time>
          </div>
        )}
      </div>
      <div className="ticketScan">
        <QRCodeSVG
          value={stay.id}
          size={184}
          marginSize={4}
          level="M"
          title={stay.exited ? 'Receipt reference' : 'Scan at exit'}
        />
        <strong>{stay.exited ? 'Receipt reference' : 'Scan at the exit gate'}</strong>
      </div>
      <button
        className="printTicket"
        onClick={(event) => {
          const ticket = event.currentTarget.closest('article')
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
      <details>
        <summary>Ticket ID for manual lookup</summary>
        <code>{stay.id}</code>
      </details>
      <span className="printedId">{stay.id}</span>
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
    </article>
  )
}
export function Gate({ admin, kiosk, mode, autoCamera = false }) {
  const entry = mode === 'entry'
  const [kind, choose] = useState('Compact')
  const [autoScan, setAutoScan] = useState(autoCamera)
  const alertRef = useRef(null)
  const scanner = useRef(null)
  const submitButton = useRef(null)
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
  const [rows, setRows] = useState([])
  const referenceReady = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(input.trim())
  useEffect(() => {
    if (!rows.length && (!entry || !autoScan || referenceReady))
      (referenceReady ? submitButton : scanner).current?.focus()
  }, [referenceReady, rows])
  const [key, rekey] = useState(() => crypto.randomUUID())
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [opening, open] = useState(false)
  const [held, hold] = useState(false)
  const [rates, load] = useState([])
  const [review, confirmPlate] = useState(false)
  const [capture, setCapture] = useState(null)
  const [suggestion, setSuggestion] = useState()
  const [parked, setParked] = useState(false)
  useEffect(() => {
    if (error || parked) alertRef.current?.scrollIntoView({ block: 'nearest' })
  }, [error, parked])
  const normalized =
    entry && !referenceReady && !rows.length ? registration(input).number : undefined
  useEffect(() => {
    setParked(false)
    if (!normalized) return
    let current = true
    const timer = setTimeout(async () => {
      try {
        const result = await api('entry/check', { plate: normalized })
        if (current) setParked(result.parked)
      } catch {
        // The admission transaction always checks again, even if the preview is offline.
      }
    }, 450)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [normalized])
  const [rateError, setRateError] = useState('')
  const refreshRates = () => {
    setRateError('')
    void api('lots')
      .then(load)
      .catch((e) => {
        load([])
        setRateError(message(e))
      })
  }
  const actions = useRef(null)
  useEffect(() => {
    if (entry && rows.length) actions.current?.scrollIntoView({ block: 'nearest' })
  }, [entry, rows])
  const [seconds, count] = useState(30)
  const rate = rates.find((r) => r.kind === kind)?.rate
  function next() {
    setRows([])
    setInput('')
    try {
      sessionStorage.removeItem('parkify-express-pass')
    } catch {}
    fail('')
    open(false)
    hold(false)
    confirmPlate(false)
    setCapture(null)
    setSuggestion(undefined)
    rekey(crypto.randomUUID())
    count(30)
    choose('Compact')
  }
  useEffect(() => {
    if (!rows.length && !busy && !autoScan) scanner.current?.focus()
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
  async function submit(value) {
    if (busy) return
    if (entry && !referenceReady) {
      const parsed = registration(value)
      if (parsed.error) return fail(parsed.error)
      if (!kind) return fail('Select the vehicle type before generating the ticket.')
      value = parsed.number
    }
    wait(true)
    fail('')
    try {
      if (entry) {
        const stay = await api(
          'entry',
          referenceReady ? { pass: value.trim() } : { plate: value, kind, key },
        )
        setRows([stay])
        try {
          sessionStorage.removeItem('parkify-express-pass')
        } catch {}
      } else setRows(await api('lookup', { query: value }))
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
          {(!entry || (!input && !busy)) && (
            <Camera
              plate={entry}
              autoOpen={autoScan}
              onClose={() => setAutoScan(false)}
              onStart={() => {
                if (entry) setAutoScan(true)
              }}
              onRead={(value, result, snapshot) => {
                setInput(value)
                fail('')
                rekey(crypto.randomUUID())
                if (entry) {
                  setCapture(snapshot)
                  confirmPlate(true)
                  setSuggestion(result)
                  choose(result?.kind ?? '')
                } else void submit(value)
              }}
            />
          )}
          {capture && <CapturedPlate capture={capture} />}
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
                  aria-invalid={!!error || parked}
                  aria-describedby={error || parked ? 'gate-error' : undefined}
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
                    setCapture(null)
                    if (entry && !e.target.value) {
                      setSuggestion(undefined)
                      confirmPlate(false)
                      choose('Compact')
                    }
                    fail('')
                    rekey(crypto.randomUUID())
                  }}
                />
              </label>
            )}
            {(error || parked) && (
              <p role="alert" id="gate-error" ref={alertRef}>
                {error ||
                  'This vehicle already has an active ticket. Complete checkout before creating another.'}
              </p>
            )}
            {entry && !referenceReady && (
              <>
                {review && (
                  <div className="between">
                    <strong>
                      {kind
                        ? 'Check the registration and vehicle type.'
                        : 'Vehicle type unclear. Select it below to continue.'}
                    </strong>
                    <button type="button" className="quiet" disabled={busy} onClick={next}>
                      Scan again
                    </button>
                  </div>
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
                    if (busy) return
                    setSuggestion(undefined)
                    choose(k)
                    rekey(crypto.randomUUID())
                  }}
                />
                {kind && (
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
                )}
              </>
            )}
            <button
              ref={submitButton}
              disabled={busy || (entry && !referenceReady && (!rate || !kind))}
            >
              {busy ? 'Checking…' : entry ? 'Generate ticket' : 'Find tickets'}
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
            <div ref={actions} className="between ticketActions">
              <button onClick={next}>New entry</button>
              <small>Auto reset in {seconds}s</small>
            </div>
          )}
          {entry && rows[0].replayed && (
            <p role="status">
              This request was already processed. Showing the original ticket. No additional bay was
              assigned.
            </p>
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
