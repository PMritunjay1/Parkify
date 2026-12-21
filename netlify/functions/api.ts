import type { Config, Context } from '@netlify/functions'
import { handle } from '../../server/api'
import { connect } from '../../server/db'
let pool: ReturnType<typeof connect> | undefined
export default async (req: Request, context: Context) => {
  const origin = process.env.APP_ORIGIN
  if (!origin?.startsWith('https://') || new URL(req.url).origin !== origin)
    return Response.json({ error: 'Site origin is not configured.' }, { status: 403 })
  try {
    pool ??= connect()
    return await handle(req, context.ip, pool, origin)
  } catch {
    return Response.json({ error: 'Service is not configured.' }, { status: 503 })
  }
}
export const config: Config = {
  path: '/api/*',
  rateLimit: { aggregateBy: ['ip'], windowSize: 60, windowLimit: 180, action: 'rate_limit' },
}
