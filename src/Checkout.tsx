import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import type { Stay } from '../shared/parking'
import { api, cash, message, time } from './client'
type Payment = {
  image?: string
  amount: number
  expires?: string
  receipt?: Stay
  expired?: boolean
  demo?: boolean
  channel?: 'upi' | 'card'
}

export function Checkout({
  stay,
  kiosk,
  admin,
  paid,
  hold,
}: {
  stay: Stay
  kiosk: boolean
  admin: boolean
  paid: (r: Stay) => void
  hold: (active: boolean) => void
}) {
  const [lost, mark] = useState(false)
  const [pending, set] = useState<Payment>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [key, rekey] = useState(() => crypto.randomUUID())
  const amount = stay.due + (lost ? stay.lostFee : 0)
  async function request(method: 'cash' | 'upi' | 'verify' | 'demo' | 'card') {
    wait(true)
    hold(true)
    fail('')
    try {
      if (method === 'cash') {
        paid(await api<Stay>('exit', { id: stay.id, key, lost, amount }))
        return
      }
      const response = await api<Payment>('upi', {
        id: stay.id,
        amount,
        check: method === 'verify',
        simulate: method === 'demo',
        channel: method === 'card' || pending?.channel === 'card' ? 'card' : 'upi',
      })
      if (response.receipt) {
        paid(response.receipt)
        return
      }
      if (response.expired) {
        set(undefined)
        hold(false)
        fail('QR expired without payment. Scan the ticket again.')
        return
      }
      set(response)
      if (response.demo) hold(false)
    } catch (e) {
      fail(message(e))
      if (!pending) hold(false)
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    if (!pending?.image || busy || error) return
    const timer = setTimeout(() => void request('verify'), 5000)
    return () => clearTimeout(timer)
  }, [pending, busy, error])
  return (
    <div className="settlement">
      <strong>
        {stay.plate} · Bay {stay.bay}
      </strong>
      <h2>Total due · {cash(pending?.amount ?? amount)}</h2>
      {!pending && (
        <>
          {admin && (
            <label>
              <input
                type="checkbox"
                disabled={busy}
                checked={lost}
                onChange={(e) => {
                  mark(e.target.checked)
                  rekey(crypto.randomUUID())
                }}
              />{' '}
              Lost ticket · add {cash(stay.lostFee)}
            </label>
          )}
          {amount > 0 && !lost && (
            <button disabled={busy} onClick={() => void request('upi')}>
              Pay by UPI QR
            </button>
          )}
          {!kiosk && amount > 0 && !lost && (
            <button className="outline" disabled={busy} onClick={() => void request('card')}>
              Card payment demo
            </button>
          )}
          {kiosk && amount > 0 ? (
            <p>For cash, please use the staffed lane.</p>
          ) : (
            <button
              className={amount ? 'outline' : ''}
              disabled={busy}
              onClick={() => void request('cash')}
            >
              {amount ? 'Confirm cash received · ' + cash(amount) : 'Free exit · release bay'}
            </button>
          )}
        </>
      )}
      {pending?.demo && (
        <>
          <strong>{pending.channel === 'card' ? 'Demo card' : 'Demo UPI'} · No real payment</strong>
          {pending.channel !== 'card' && (
            <QRCodeSVG
              size={180}
              marginSize={4}
              value={'PARKIFY-DEMO-ONLY|' + stay.id + '|INR ' + amount / 100}
              title="Simulation only"
            />
          )}
          <small>
            {pending.channel === 'card'
              ? 'No card details are collected.'
              : 'This code cannot transfer money.'}{' '}
            The simulated exit records ₹0 revenue.
          </small>
          {kiosk ? (
            <p>Ask an operator to complete the simulation.</p>
          ) : (
            <button disabled={busy} onClick={() => void request('demo')}>
              Simulate successful payment
            </button>
          )}
          <button
            className="quiet"
            disabled={busy}
            onClick={() => {
              set(undefined)
              hold(false)
              fail('')
            }}
          >
            Back to payment methods
          </button>
        </>
      )}
      {pending?.image && (
        <>
          {Date.parse(pending.expires!) > Date.now() && (
            <img width="220" src={pending.image} alt="Razorpay UPI QR" />
          )}
          <p>
            UPI · Valid until {time(pending.expires!)}. Waiting for Razorpay confirmation. Do not
            pay twice.
          </p>
          <button disabled={busy} onClick={() => void request('verify')}>
            Check payment status
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
