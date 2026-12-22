import { migrate } from './migrate.js'
import EmbeddedPostgres from 'embedded-postgres'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { connect } from './db.js'
import { hashPassword } from './password.js'
export async function localDatabase(port) {
  const password = randomBytes(24).toString('hex')
  const pg = new EmbeddedPostgres({
    databaseDir: await mkdtemp(join(tmpdir(), 'parkify-')),
    user: 'postgres',
    password,
    port,
    persistent: false,
    onLog: () => {},
    onError: console.error,
    postgresFlags: ['-h', '127.0.0.1'],
    autoRehydrateSymlinks: true,
  })
  await pg.initialise()
  await pg.start()
  const pool = connect('postgres://postgres:' + password + '@127.0.0.1:' + port + '/postgres')
  const apiPool = connect('postgres://parkify_api:' + password + '@127.0.0.1:' + port + '/postgres')
  async function stop() {
    await apiPool.end()
    await pool.end()
    await pg.stop()
  }
  try {
    await migrate(pool)
    await pool.query(await readFile('db/sample-inventory.sql', 'utf8'))
    const pass = randomBytes(15).toString('hex')
    await pool.query(
      "INSERT INTO parkify.staff(username,role,password_hash) VALUES ('admin','admin',$1),('operator','operator',$1),('manager','manager',$1),('records','records',$1),('kiosk','kiosk',$1)",
      [await hashPassword(pass)],
    )
    await pool.query("CREATE ROLE parkify_api LOGIN PASSWORD '" + password + "'")
    await pool.query(await readFile('db/runtime.sql', 'utf8'))
    return { pool, apiPool, pass, stop, apiUrl: apiPool.options.connectionString }
  } catch (e) {
    await stop()
    throw e
  }
}
