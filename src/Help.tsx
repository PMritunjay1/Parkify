import { useEffect, useState } from 'react'
import { api, message } from './client'
type Request = { id: string; gate: 'entry' | 'exit'; body: string; created_at: string }
export function RequestHelp({ gate }: { gate: 'entry' | 'exit' }) {
  const [reason, setReason] = useState('Ticket or scanner problem')
  const [result, setResult] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <details>
      <summary>Need an attendant?</summary>
      <label>
        Reason
        <select value={reason} onChange={(e) => setReason(e.target.value)}>
          {[
            'Ticket or scanner problem',
            'Lost ticket',
            'Payment problem',
            'Other gate problem',
          ].map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </label>
      <button
        className="outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          try {
            await api('assistance', { gate, reason })
            setResult('Assistance requested. Please wait for staff.')
          } catch (e) {
            setResult(message(e))
          } finally {
            setBusy(false)
          }
        }}
      >
        Call attendant
      </button>
      {result && <p role="status">{result}</p>}
    </details>
  )
}
export function HelpInbox() {
  const [requests, setRequests] = useState<Request[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function load() {
    try {
      setRequests(await api<Request[]>('assistance'))
      setError('')
    } catch (e) {
      setError(message(e))
    }
  }
  useEffect(() => {
    void load()
    const timer = setInterval(() => {
      if (!document.hidden) void load()
    }, 20000)
    return () => clearInterval(timer)
  }, [])
  return (
    <section className="panel wide">
      <h2>Gate assistance · {requests.length} waiting</h2>
      {error && <p role="alert">{error}</p>}
      {!requests.length && !error && <p>No open gate assistance requests.</p>}
      {requests.map((request) => (
        <article key={request.id} className="member">
          <div>
            <strong>{request.gate === 'entry' ? 'Entry gate' : 'Exit gate'}</strong>
            <p>{request.body}</p>
          </div>
          <button
            disabled={busy}
            className="outline"
            onClick={async () => {
              setBusy(true)
              try {
                await api('assistance/resolve', { id: request.id })
                await load()
              } catch (e) {
                setError(message(e))
              } finally {
                setBusy(false)
              }
            }}
          >
            Resolve request
          </button>
        </article>
      ))}
    </section>
  )
}
