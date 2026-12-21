import { migrate } from './migrate'
import { readFile } from 'node:fs/promises'
import { connect, transaction } from '../server/db'
import { hashPassword } from '../server/auth'
import { z } from 'zod'
const pool = connect()
const [action, name, role] = process.argv.slice(2)
try {
  if (action === 'migrate') {
    await migrate(pool)
  } else if (action === 'import-open') {
    await transaction(pool, async (db) => {
      await db.query(await readFile('db/import-open.sql', 'utf8'))
    })
  } else if (action === 'staff') {
    const username = z
      .string()
      .regex(/^[a-z0-9._-]{3,48}$/)
      .parse(name)
    if (username === 'legacy-import') throw new Error('Reserved migration identity')
    const permission = z.enum(['operator', 'admin', 'records', 'manager', 'kiosk']).parse(role)
    const password = process.env.STAFF_PASSWORD
    if (!password || password.length < 15 || password.length > 128)
      throw new Error('Set STAFF_PASSWORD to 15–128 characters')
    const hash = await hashPassword(password)
    await transaction(pool, async (db) => {
      const result = await db.query(
        `INSERT INTO parkify.staff(username,password_hash,role) VALUES($1,$2,$3)
 ON CONFLICT(username) DO UPDATE SET password_hash=excluded.password_hash,role=excluded.role,enabled=true RETURNING id`,
        [username, hash, permission],
      )
      await db.query('DELETE FROM parkify.sessions WHERE staff_id=$1', [result.rows[0].id])
    })
  } else if (action === 'cleanup') {
    await pool.query(
      "DELETE FROM parkify.limits WHERE expires_at<now(); DELETE FROM parkify.sessions WHERE touched_at<=now()-(CASE WHEN remembered THEN interval '12 hours' ELSE interval '30 minutes' END) OR created_at<=now()-(CASE WHEN remembered THEN interval '7 days' ELSE interval '8 hours' END)",
    )
  } else throw new Error('Use migrate, import-open, staff <username> <role> or cleanup')
} finally {
  await pool.end()
}
