import { useState } from 'react'
import { calculate, minute, type Tariff, type Breakdown } from '../shared/billing'
import { cash } from './client'

function duration(ms: number) {
  const seconds = Math.ceil(ms / 1000)
  const parts = [Math.floor(seconds / 3600) + ' h', (Math.floor(seconds / 60) % 60) + ' min']
  if (seconds % 60) parts.push((seconds % 60) + ' s')
  return parts.join(' ')
}
export function Rules({ rate }: { rate: Tariff }) {
  return (
    <p className="rules">
      {rate.policy !== 'hourly_v1' ? (
        <>
          Up to <b>{rate.graceMinutes} minutes free</b>. For longer stays,{' '}
        </>
      ) : (
        <>Under one minute is free. For longer stays, </>
      )}
      {cash(rate.first)} covers the first hour from entry, then {cash(rate.next)} per additional
      started hour.{' '}
      {rate.policy === 'weekly' && <b>Maximum {cash(rate.weeklyCap)} per seven days from entry.</b>}
      {rate.policy === 'hourly_v2' && (
        <>
          {' '}
          Maximum <b>{cash(rate.dailyCap)} per 24 hours</b> from entry.
        </>
      )}
    </p>
  )
}

export function BreakdownView({
  bill,
  rate,
  penalty = 0,
  received = null,
}: {
  bill: Breakdown
  rate: Tariff
  penalty?: number
  received?: number | null
}) {
  const actual = received === null ? bill.parking : received - penalty
  return (
    <dl className="charges">
      <div>
        <dt>Duration</dt>
        <dd>{duration(bill.elapsed)}</dd>
      </div>
      {actual !== bill.parking ? (
        <div>
          <dt>Recorded parking fee</dt>
          <dd>{cash(actual)}</dd>
        </div>
      ) : bill.free ? (
        <div>
          <dt>Within grace period</dt>
          <dd>{cash(0)}</dd>
        </div>
      ) : (
        <>
          <div>
            <dt>First hour</dt>
            <dd>{cash(bill.base)}</dd>
          </div>
          {bill.extraHours > 0 && (
            <div>
              <dt>
                Extra hours · {bill.extraHours} × {cash(rate.next)}
              </dt>
              <dd>{cash(bill.extraHours * rate.next)}</dd>
            </div>
          )}
          {bill.discount > 0 && (
            <div className="saving">
              <dt>{rate.policy === 'weekly' ? 'Weekly' : 'Daily'} cap savings</dt>
              <dd>−{cash(bill.discount)}</dd>
            </div>
          )}
        </>
      )}
      {penalty > 0 && (
        <div>
          <dt>Lost ticket</dt>
          <dd>{cash(penalty)}</dd>
        </div>
      )}
    </dl>
  )
}

export function Estimator({ rate }: { rate: Tariff }) {
  const [hours, setHours] = useState(2)
  const [minutes, setMinutes] = useState(0)
  const bill = calculate(rate, (hours * 60 + minutes) * minute)
  return (
    <section className="rates">
      <div className="estimate">
        <div>
          <h2>Parking rates</h2>
          <Rules rate={rate} />
          <small>
            Pay at the exit gate. A lost ticket adds {cash(rate.lost)} once, outside the parking
            cap.
          </small>
        </div>
        <div className="calculator">
          <label>
            Hours
            <select
              aria-label="Estimated stay hours"
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
            >
              {Array.from({ length: 169 }, (_, i) => (
                <option key={i} value={i}>
                  {i} h
                </option>
              ))}
            </select>
          </label>
          <label>
            Minutes
            <select
              aria-label="Estimated stay minutes"
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
            >
              {Array.from({ length: 60 }, (_, i) => (
                <option key={i} value={i}>
                  {i} min
                </option>
              ))}
            </select>
          </label>
          <div>
            <small>Estimate</small>
            <output aria-label="Estimated parking fee">{cash(bill.parking)}</output>
          </div>
        </div>
      </div>
      <details>
        <summary>How is my fee calculated?</summary>
        <BreakdownView bill={bill} rate={rate} />
        {rate.policy === 'hourly_v2' && (
          <p>
            The free window applies once. Crossing midnight changes nothing. After each 24 hours the
            cap starts again, and extra hours continue at {cash(rate.next)} each. The first-hour fee
            applies only once.
          </p>
        )}
      </details>
      <details>
        <summary>First visit? How parking works</summary>
        <p>
          Choose your vehicle type to check available spaces. The gate operator assigns your bay
          when you arrive. Keep the QR ticket and show it at the exit. If you lose it, ask the
          operator for help with your registration number.
        </p>
      </details>
    </section>
  )
}
