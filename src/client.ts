export const cash = (value: number) => '₹' + (value / 100).toLocaleString('en-IN')
export const time = (value: string) =>
  new Date(value).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }) + ' IST'
export function message(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong.'
}
export async function api<T>(path: string, data?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api/' + path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Parkify': '1' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15000),
      cache: 'no-store',
    })
  } catch {
    throw new Error('Connection interrupted. Check the record before retrying.')
  }
  if (res.status === 401 && path !== 'login') window.dispatchEvent(new Event('expired'))
  const reply = await res.json().catch(() => {
    throw new Error(
      res.status === 429 ? 'Too many requests. Wait a minute.' : 'Unexpected server response.',
    )
  })
  if (!res.ok)
    throw new Error(
      typeof reply?.error === 'string'
        ? reply.error
        : 'Unable to complete the request. Please try again.',
    )
  return reply
}
