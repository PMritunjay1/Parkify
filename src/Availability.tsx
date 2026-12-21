import { useState } from 'react'
import { CarFront, Bike, Truck, RefreshCw, Navigation, MapPin } from 'lucide-react'
import {
  fee,
  kinds,
  projected,
  recommend,
  type Kind,
  type AvailabilityRow,
} from '../shared/parking'
import { Scene } from './Scene'
import { cash } from './client'
const labels = { Compact: 'Car', Motorcycle: 'Motorcycle', Large: 'SUV / Van' }
const icons = { Compact: CarFront, Motorcycle: Bike, Large: Truck }
export function VehiclePicker({ kind, choose }: { kind: Kind; choose: (k: Kind) => void }) {
  return (
    <div className="picker" aria-label="Vehicle type">
      {kinds.map((k) => {
        const Icon = icons[k]
        return (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => choose(k)}>
            <Icon size={19} />
            {labels[k]}
          </button>
        )
      })}
    </div>
  )
}
export function Availability({
  lots,
  kind,
  choose,
  refresh,
  updated,
  error,
}: {
  lots: AvailabilityRow[]
  kind: Kind
  choose: (k: Kind) => void
  refresh: () => void
  updated: Date | null
  error: string
}) {
  const [hours, setHours] = useState(2)
  const visible = lots.filter((l) => l.kind === kind)
  const rate = visible[0]?.rate
  const total = visible.reduce((sum, l) => sum + l.total, 0)
  const free = visible.reduce((sum, l) => sum + l.free, 0)
  const pick = recommend(lots, kind)
  const ready = !!updated && !error
  return (
    <>
      <section className="hero">
        <div>
          <div className="tag">
            <MapPin size={15} /> IIIT CAMPUS
          </div>
          <h1>
            Find a place <br />
            to <em>park.</em>
          </h1>
          <p>
            {ready ? (
              <>
                <strong>{free}</strong> of {total} {labels[kind].toLowerCase()} spaces available
              </>
            ) : error ? (
              'Live counts unavailable'
            ) : (
              'Checking campus capacity…'
            )}
          </p>
        </div>
        <Scene />
      </section>
      <div className="between toolbar">
        <VehiclePicker kind={kind} choose={choose} />
        <button className="quiet" title="Refresh availability" onClick={refresh}>
          <RefreshCw size={15} />
          {ready
            ? 'Updated ' +
              updated.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
            : 'Refresh'}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {ready && (
        <>
          <div className="between">
            <h2>Parking lots</h2>
            <span className="sub">{visible.length} locations</span>
          </div>
          <div className="cards">
            {visible.map((l) => {
              const best = l === pick
              return (
                <article key={l.lot} className={best ? 'best' : ''}>
                  <div className="between">
                    <span className="letter">{l.lot.split(' ').at(-1)}</span>
                    {best && (
                      <span className="badge">
                        <Navigation size={13} /> Recommended
                      </span>
                    )}
                  </div>
                  <h3>{l.lot}</h3>
                  <p className="count">
                    <b>{l.free}</b> / {l.total} free
                  </p>
                  <meter aria-label="Spaces free" min="0" max={l.total || 1} value={l.free} />
                  <small>
                    {!l.total
                      ? 'Closed'
                      : !l.free
                        ? 'Full'
                        : Math.round(100 * (1 - l.free / l.total)) + '% occupied'}
                  </small>
                </article>
              )
            })}
          </div>
          <p className="note">
            {pick ? (
              <>
                <b>Why {pick.lot}?</b> At {Math.round(projected(pick) * 100)}% occupied after your
                arrival, it has the lowest projected occupancy for this vehicle type. Your bay is
                assigned at the gate.
              </>
            ) : (
              'No spaces available for this vehicle type. Check again before you travel.'
            )}
          </p>
        </>
      )}
      {ready && rate && (
        <section className="rates">
          <div className="estimate">
            <div>
              <h2>Parking rates</h2>
              <p>
                {cash(rate.first)} for the first hour · {cash(rate.next)} per additional started
                hour · {cash(rate.lost)} lost ticket fee
              </p>
              <small>Under one minute is free. Pay cash at the exit gate.</small>
            </div>
            <div className="calculator">
              <label>
                Estimated stay
                <select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                  {Array.from({ length: 24 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1} {i ? 'hours' : 'hour'}
                    </option>
                  ))}
                </select>
              </label>
              <output aria-label="Estimated parking fee">{cash(fee(rate, hours * 3600000))}</output>
            </div>
          </div>
          <details>
            <summary>First visit? How parking works</summary>
            <p>
              Choose your vehicle type to check available spaces. The gate operator assigns your bay
              when you arrive. Keep the QR ticket and show it at the exit. If you lose it, ask the
              operator for help with your registration number.
            </p>
          </details>
        </section>
      )}
    </>
  )
}
