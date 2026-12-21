import { Estimator } from './Pricing'
import { CarFront, Bike, Truck, RefreshCw, Navigation, MapPin } from 'lucide-react'
import { kinds, projected, recommend, type Kind, type AvailabilityRow } from '../shared/parking'
import { Scene } from './Scene'
export const labels = {
  Auto: 'Three-wheeler',
  Compact: 'Car',
  Motorcycle: 'Motorcycle',
  Large: 'SUV / Van',
}
const icons = { Auto: CarFront, Compact: CarFront, Motorcycle: Bike, Large: Truck }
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
            <MapPin size={15} /> LIVE PARKING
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
          <div className="gateActions">
            <a className="fast" href="/entry?camera=1">
              Entry gate · Generate ticket
            </a>
            <a className="fast secondary" href="/exit?camera=1">
              Exit gate · Scan ticket
            </a>
            <a className="heroLink" href="/express">
              Prepare an express pass
            </a>
          </div>
        </div>
        <Scene />
      </section>
      <div className="between toolbar">
        <a className="mapLink" href="#parking-map">
          Live map ↓
        </a>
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
            <h2>Parking lots · {labels[kind]}</h2>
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
                    <b>{l.free}</b> / {l.total} {labels[kind].toLowerCase()} bays free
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
      {ready && rate && <Estimator rate={rate} />}
    </>
  )
}
