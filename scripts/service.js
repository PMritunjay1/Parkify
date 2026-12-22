import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

export async function startAPI(db, port, test = false) {
  const local = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python'
  const child = spawn(
    existsSync(local) ? local : 'python',
    [
      '-m',
      'uvicorn',
      test ? 'tests.fixtures:app' : 'backend.main:app',
      '--port',
      String(port),
      '--host',
      '127.0.0.1',
      '--no-access-log',
      '--no-proxy-headers',
    ],
    {
      stdio: ['ignore', 'inherit', 'inherit'],
      windowsHide: true,
      env: {
        ...process.env,
        DATABASE_URL: db.apiUrl,
        APP_ORIGIN: test ? 'https://example.test' : 'http://127.0.0.1:5173',
        RAZORPAY_KEY_ID: '',
        RAZORPAY_KEY_SECRET: '',
      },
    },
  )
  const stop = () => child.kill()
  process.once('exit', stop)
  for (let i = 0; i < 150 && child.exitCode === null; i++) {
    await delay(200)
    try {
      if ((await fetch('http://127.0.0.1:' + port + '/api/lots')).ok) return stop
    } catch {}
  }
  stop()
  await db.stop()
  throw new Error('FastAPI failed to start')
}
