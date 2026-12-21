import { Pool, type PoolClient } from 'pg'
export function connect(url = process.env.DATABASE_URL) {
  if (!url) throw new Error('Database is not configured')
  const uri = new URL(url)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(uri.hostname)
  if (uri.search) throw new Error('Use a plain PostgreSQL URL without connection options')
  const pool = new Pool({
    connectionString: url,
    ssl: local
      ? false
      : { rejectUnauthorized: true, ca: process.env.DB_CA?.trim().replaceAll('\\n', '\n') },
    max: 3,
    connectionTimeoutMillis: 4000,
    idleTimeoutMillis: 10000,
    allowExitOnIdle: true,
    query_timeout: 8000,
  })
  pool.on('error', () => console.error('Database connection interrupted'))
  return pool
}
export async function transaction<T>(pool: Pool, work: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect()
  let broken = false
  try {
    await db.query("BEGIN; SET LOCAL statement_timeout = '5s'; SET LOCAL lock_timeout = '3s'")
    const result = await work(db)
    await db.query('COMMIT')
    return result
  } catch (error) {
    try {
      await db.query('ROLLBACK')
    } catch {
      broken = true
    }
    throw error
  } finally {
    db.release(broken)
  }
}
export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export async function audit(db: PoolClient, id: string, action: string, subject: string) {
  await db.query('INSERT INTO parkify.audit(actor,action,subject) VALUES ($1,$2,$3)', [
    id,
    action,
    subject,
  ])
}
