import type { Pool } from 'pg'
import { readFile } from 'node:fs/promises'
import { transaction } from '../server/db'
const versions = ['001_core', '002_inventory_pricing']
export async function migrate(pool: Pool) {
  await transaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(4182,-1)')
    const [core, pricing] = await Promise.all(
      versions.map((v) => readFile('db/' + v + '.sql', 'utf8')),
    )
    const prior = await db.query("SELECT to_regclass('parkify.stays') existing")
    if (!prior.rows[0].existing) await db.query(core)
    await db.query(`CREATE TABLE IF NOT EXISTS parkify.schema_versions (
 name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
 )`)
    await db.query('INSERT INTO parkify.schema_versions(name) VALUES($1) ON CONFLICT DO NOTHING', [
      versions[0],
    ])
    const applied = await db.query('SELECT name FROM parkify.schema_versions WHERE name=$1', [
      versions[1],
    ])
    if (!applied.rowCount) {
      await db.query(pricing)
      await db.query('INSERT INTO parkify.schema_versions(name) VALUES($1)', [versions[1]])
    }
  })
}
