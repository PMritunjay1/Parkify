import { createServer } from 'vite'
import { legacy, resolvePage, routes } from '../frontend/shared/routes.js'
import { startAPI } from './service.js'
import { localDatabase } from './local.js'
const origin = 'http://127.0.0.1:5173'
const db = await localDatabase(56434)
const password = process.env.PARKIFY_TEST_PASSWORD
if (password) {
  const { hashPassword } = await import('./password.js')
  await db.pool.query('UPDATE parkify.staff SET password_hash=$1', [await hashPassword(password)])
}
await db.pool.query(`INSERT INTO parkify.stays(plate,bay,admitted_by,entry_key,entered)
 SELECT 'DL01ZZ'||lpad(row_number() OVER (ORDER BY code)::text,4,'0'),code,
 (SELECT id FROM parkify.staff WHERE username='operator'),gen_random_uuid(),now()-interval '80 minutes'
 FROM parkify.bays WHERE kind<>'Auto' AND substring(code FROM 2)::int%10 < CASE left(code,1) WHEN 'A' THEN 5 WHEN 'B' THEN 2 ELSE 7 END`)
const stopAPI = await startAPI(db, 8765)
const server = await createServer({
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8765' },
    fs: {
      deny: [
        '.env',
        '**/.venv/**',
        '**/docs/**',
        '**/backend/**',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/*.db',
        '**/.local/**',
        '**/*.dpapi',
        '**/.netlify/**',
      ],
    },
  },
  plugins: [
    {
      name: 'local-api',
      configureServer(vite) {
        vite.middlewares.use(async (req, res, next) => {
          if (!req.url?.startsWith('/api/')) {
            const url = new URL(req.url || '/', origin)
            const page = resolvePage(url.pathname)
            if (page && url.pathname !== routes[page]) {
              res.writeHead(301, { Location: routes[page] + url.search })
              res.end()
              return
            }
            if (page) req.url = legacy[page] + url.search
            return next()
          }
          return next()
        })
      },
    },
  ],
})
await server.listen()
console.log(origin + ' | disposable PostgreSQL | users admin and operator')
if (!password) console.log('Local password: ' + db.pass)
async function stop() {
  stopAPI()
  await server.close()
  await db.stop()
  process.exit()
}
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
