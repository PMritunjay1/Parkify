import { useEffect, useState } from 'react'
import type { Bay, Kind } from '../shared/parking'
import { api, time, message } from './client'
import { Activity } from './Operations'
import { labels } from './Availability'
export function ParkingMap({
  staff = false,
  source,
  kind,
  timestamp,
}: {
  staff?: boolean
  source?: Bay[]
  kind?: Kind
  timestamp?: Date
}) {
  const [fetched, set] = useState<Bay[]>([]),
    [error, fail] = useState('')
  const bays = source ?? fetched
  const [lot, change] = useState(''),
    [code, pick] = useState(''),
    [free, filter] = useState(false)
  const [updated, stamp] = useState('')
  useEffect(() => {
    if (source) return
    let done = false,
      busy = false
    async function refresh() {
      if (document.hidden || busy) return
      busy = true
      try {
        const result = await api<Bay[]>(staff ? 'bays' : 'map')
        if (!done) {
          set(result)
          fail('')
          stamp(new Date().toLocaleTimeString())
        }
      } catch (e) {
        if (!done) {
          fail(message(e))
          set([])
        }
      } finally {
        busy = false
      }
    }
    void refresh()
    const timer = setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      done = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [staff, source])
  const lots = [...new Set(bays.map((b) => b.lot))].sort()
  const selected = lot || lots.find((l) => l.includes('Main')) || lots[0]
  const allBays = bays.filter((b) => b.lot === selected)
  const level = allBays.filter((b) => !kind || b.kind === kind)
  const openCount = level.filter((b) => !b.closed).length
  const bay = level.find((b) => b.code === code)
  const state = (b: Bay) => (b.closed ? 'Closed' : b.busy ? 'Occupied' : 'Vacant')
  const vacant = level.filter((b) => !b.closed && !b.busy).length
  return (
    <section className="floor" id="parking-map">
      {staff && !source && <Activity bays={bays} />}
      <div className="between">
        <h2>Live parking map</h2>
        <small>
          {source
            ? timestamp
              ? 'Updated ' + timestamp.toLocaleTimeString('en-IN')
              : 'Admin inventory'
            : error
              ? 'Unavailable'
              : updated
                ? 'Updated ' + updated
                : 'Loading…'}
        </small>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <>
          <div className="levels">
            {lots.map((l) => (
              <button
                key={l}
                aria-pressed={l === selected}
                onClick={() => {
                  change(l)
                  pick('')
                }}
              >
                {l}
              </button>
            ))}
          </div>
          <div className="between">
            <strong>
              {vacant} / {openCount} {kind ? labels[kind].toLowerCase() + ' bays' : 'bays'} free
            </strong>
            <label>
              <input type="checkbox" checked={free} onChange={(e) => filter(e.target.checked)} />{' '}
              Highlight vacant bays
            </label>
          </div>
          {kind && (
            <p className="mapScope">
              {allBays.length} total spaces at this lot across all vehicle types ·{' '}
              {level.length - openCount} {labels[kind].toLowerCase()} bays closed
            </p>
          )}
          <div className="garage">
            <div className="drive">
              <span>↳ Entry</span>
              <span>↑ Mall lobby · Lifts</span>
              <span>Exit ↗</span>
            </div>
            {Array.from({ length: Math.ceil(level.length / 20) }, (_, i) => (
              <div key={i}>
                <div className="spaces">
                  {level.slice(i * 20, i * 20 + 20).map((b) => (
                    <button
                      type="button"
                      key={b.code}
                      className={state(b) + (free && state(b) !== 'Vacant' ? ' muted' : '')}
                      aria-pressed={code === b.code}
                      onMouseEnter={() => pick(b.code)}
                      onFocus={() => pick(b.code)}
                      onClick={() => pick(b.code)}
                      aria-label={b.code + ' ' + state(b) + ' ' + labels[b.kind]}
                    >
                      {b.code}
                    </button>
                  ))}
                </div>
                <div className="drive">
                  <span>
                    {i % 2 ? '←' : '→'} Aisle {i + 1}
                  </span>
                  <span>{i % 2 ? '← ← ←' : '→ → →'}</span>
                </div>
              </div>
            ))}
          </div>
          <div className="legend">
            <span className="Vacant">Vacant</span>
            <span className="Occupied">Occupied</span>
            <span className="Closed">Closed</span>
          </div>
          <div className="bayInfo" aria-live="polite">
            {bay ? (
              <>
                <b>
                  {bay.code} · {state(bay)}
                </b>{' '}
                · {labels[bay.kind]}{' '}
                {staff && bay.plate && bay.entered && (
                  <div>
                    {bay.plate} · Entered {time(bay.entered)}
                  </div>
                )}
              </>
            ) : (
              'Hover, tap or focus a bay for details.'
            )}
          </div>
          <small>
            Mall layout illustration · Live ticket availability, refreshed every 30 seconds.
          </small>
        </>
      )}
    </section>
  )
}
