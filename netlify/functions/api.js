// Netlify invokes JavaScript. Forward each request to the same FastAPI app used by Uvicorn.
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { extract } from 'tar'

let environment
async function unpack() {
  const dir = await mkdtemp(join(tmpdir(), 'parkify-'))
  const vendor = join(dir, 'vendor')
  await mkdir(vendor)
  await Promise.all([
    extract({ file: '.python-runtime/cpython.tar.gz', cwd: dir }),
    extract({ file: '.python-runtime/vendor.tar.gz', cwd: vendor }),
  ])
  const env = {
    APP_ORIGIN: 'https://preview.invalid',
    PYTHONPATH: vendor,
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONUTF8: '1',
    PGSSLROOTCERT: join(vendor, 'certifi/cacert.pem'),
  }
  for (const key of ['APP_ORIGIN', 'DATABASE_URL', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  if (process.env.DB_CA) {
    env.PGSSLROOTCERT = join(dir, 'database.pem')
    await writeFile(env.PGSSLROOTCERT, process.env.DB_CA.trim().replaceAll('\\n', '\n'), {
      mode: 0o600,
    })
  }
  return { python: join(dir, 'python/bin/python3.12'), env }
}

let worker
async function start() {
  environment ??= unpack()
  const { python, env } = await environment
  const child = spawn(python, ['-m', 'backend.worker'], { env, stdio: ['pipe', 'pipe', 'inherit'] })
  const lines = createInterface({ input: child.stdout })
  const pending = []
  function fail() {
    worker = undefined
    for (const item of pending.splice(0)) item.reject(new Error('Worker interrupted'))
  }
  child.on('error', fail)
  child.on('exit', fail)
  child.stdin.on('error', () => child.kill())
  lines.on('line', (line) => {
    const item = pending.shift()
    if (!item) return
    try {
      item.resolve(JSON.parse(line))
    } catch (e) {
      item.reject(e)
    }
  })
  return (event) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => child.kill('SIGKILL'), 23000)
      pending.push({
        resolve: (r) => {
          clearTimeout(timer)
          resolve(r)
        },
        reject: (e) => {
          clearTimeout(timer)
          reject(e)
        },
      })
      child.stdin.write(JSON.stringify(event) + '\n')
    })
}

export default async function api(req, context) {
  const url = new URL(req.url)
  const origin = process.env.APP_ORIGIN
  const error = (status, message) =>
    Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } })
  const health = req.method === 'GET' && url.pathname === '/api/health'
  if (!health && (!origin?.startsWith('https://') || url.origin !== origin))
    return error(403, 'Invalid site origin.')
  if (Number(req.headers.get('content-length')) > 8192) return error(413, 'Request too large.')
  const body = await req.text()
  if (Buffer.byteLength(body) > 8192) return error(413, 'Request too large.')
  const headers = {}
  for (const key of ['origin', 'content-type', 'x-parkify', 'cookie']) {
    const value = req.headers.get(key)
    if (value) headers[key] = value
  }
  try {
    worker ??= start()
    const send = await worker
    const reply = await send({
      method: req.method,
      path: url.pathname + url.search,
      headers,
      body,
      ip: context.ip,
    })
    return new Response(reply.body, { status: reply.status, headers: reply.headers })
  } catch (e) {
    console.error('FastAPI adapter failure', e.code || e.name)
    return error(503, 'Service unavailable. Check the record before retrying.')
  }
}
export const config = {
  path: '/api/*',
  rateLimit: { aggregateBy: ['ip'], windowSize: 60, windowLimit: 180, action: 'rate_limit' },
}
