import type { Pool } from 'pg'
import { z } from 'zod'
import type { Actor } from './auth'
import { Problem, transaction, audit } from './db'
import { ticket } from './gate'

async function razor(path: string, body?: object) {
  const key = process.env.RAZORPAY_KEY_ID
  const secret = process.env.RAZORPAY_KEY_SECRET
  if (!key?.startsWith('rzp_live_') || !secret)
    throw new Problem(503, 'UPI is not activated here. Please pay cash at the staffed lane.')
  const res = await fetch('https://api.razorpay.com/v1/payments/qr_codes' + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: {
      Authorization: 'Basic ' + Buffer.from(key + ':' + secret).toString('base64'),
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok)
    throw new Problem(502, 'Razorpay unavailable. Verify payment status before collecting cash.')
  return res.json()
}
export async function upi(pool: Pool, user: Actor, body: unknown) {
  const { id, amount, check, simulate, channel } = z
    .strictObject({
      id: z.uuid(),
      amount: z.int().positive(),
      check: z.boolean(),
      simulate: z.boolean().default(false),
      channel: z.enum(['upi', 'card']).default('upi'),
    })
    .parse(body)
  const demo = !process.env.RAZORPAY_KEY_ID && !process.env.RAZORPAY_KEY_SECRET
  if (channel === 'card' && (!demo || user.role === 'kiosk'))
    throw new Problem(403, 'Card demo is available only at staffed demo lanes.')
  if (simulate && (!demo || user.role === 'kiosk'))
    throw new Problem(403, 'Staff confirmation is required for demo exits.')
  // Lock the same stay as the cash route. One payable QR per stay.
  return transaction(pool, async (db) => {
    const locked = await db.query('SELECT exited FROM parkify.stays WHERE id=$1 FOR UPDATE', [id])
    if (!locked.rowCount || locked.rows[0].exited)
      throw new Problem(409, 'Ticket closed or missing. Check the receipt.')
    const {
      rows: [prior],
    } = await db.query(
      'SELECT qr,image,amount,expires FROM parkify.upi WHERE stay=$1 AND NOT cancelled',
      [id],
    )
    if (channel === 'card' && prior)
      throw new Problem(409, 'A UPI payment already exists. Check its status first.')
    if (demo && !prior) {
      const stay = await ticket(db, id)
      if (stay.due !== amount) throw new Problem(409, 'Price changed. Scan the ticket again.')
      if (!simulate) return { demo: true, amount, channel }
      await db.query(
        'UPDATE parkify.stays SET received=0,exited=clock_timestamp(),exit_key=gen_random_uuid(),collected_by=$2,demo=true WHERE id=$1',
        [id, user.id],
      )
      await audit(db, user.id, channel === 'card' ? 'demo-card-exit' : 'demo-exit', id)
      return { receipt: await ticket(db, id) }
    }
    if (!prior) {
      if (check) throw new Problem(409, 'No pending UPI request. Scan the ticket again.')
      const stay = await ticket(db, id)
      if (stay.due !== amount) throw new Problem(409, 'Price changed. Scan the ticket again.')
      const ends = Math.floor(Date.now() / 1000) + 300
      const qr = await razor('', {
        type: 'upi_qr',
        name: 'Parkify',
        usage: 'single_use',
        fixed_amount: true,
        payment_amount: amount,
        close_by: ends,
        notes: { ticket: id },
      })
      if (
        !/^qr_[a-zA-Z0-9]+$/.test(qr.id) ||
        !/^https:\/\/rzp\.io\//.test(qr.image_url) ||
        qr.payment_amount !== amount ||
        qr.status !== 'active'
      )
        throw new Problem(502, 'Invalid provider response. No payment requested.')
      await db.query(
        'INSERT INTO parkify.upi(qr,stay,amount,image,expires) VALUES($1,$2,$3,$4,to_timestamp($5))',
        [qr.id, id, amount, qr.image_url, ends],
      )
      return { image: qr.image_url, amount, expires: new Date(ends * 1000) }
    }
    const result = await razor('/' + prior.qr + '/payments?count=100')
    const payment = result.items.find(
      (p: Record<string, unknown>) =>
        p.status === 'captured' &&
        p.captured === true &&
        p.method === 'upi' &&
        p.currency === 'INR' &&
        p.amount === prior.amount &&
        p.amount_refunded === 0 &&
        typeof p.id === 'string',
    )
    if (payment) {
      await db.query('UPDATE parkify.upi SET payment=$1 WHERE qr=$2', [payment.id, prior.qr])
      await db.query(
        'UPDATE parkify.stays SET received=$1,exited=clock_timestamp(),exit_key=gen_random_uuid(),collected_by=$2 WHERE id=$3',
        [prior.amount, user.id, id],
      )
      await audit(db, user.id, 'exit', id)
      return { receipt: await ticket(db, id) }
    }
    if (Date.now() >= prior.expires.getTime()) {
      const status = await razor('/' + prior.qr)
      if (
        status.id === prior.qr &&
        status.status === 'closed' &&
        status.payments_amount_received === 0 &&
        result.items.every((p: { status: string }) => p.status === 'failed')
      ) {
        await db.query('UPDATE parkify.upi SET cancelled=true WHERE qr=$1', [prior.qr])
        return { expired: true }
      }
      throw new Problem(409, 'Payment pending reconciliation. Do not collect again.')
    }
    return { image: prior.image, amount: prior.amount, expires: prior.expires }
  })
}
