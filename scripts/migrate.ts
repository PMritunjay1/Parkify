import type { Pool } from 'pg'
import { readFile } from 'node:fs/promises'
import { transaction } from '../server/db'
const versions = [
  '001_core',
  '002_inventory_pricing',
  '003_billing',
  '004_campus_rates',
  '005_express',
  '006_lanes',
  '007_team',
  '008_assistance',
  '009_registration',
]
export async function migrate(pool: Pool) {
  await transaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(4182,-1)')
    const prior = await db.query("SELECT to_regclass('parkify.stays') existing")
    if (!prior.rows[0].existing) await db.query(await readFile('db/001_core.sql', 'utf8'))
    await db.query(`CREATE TABLE IF NOT EXISTS parkify.schema_versions (
 name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
 )`)
    await db.query('INSERT INTO parkify.schema_versions(name) VALUES($1) ON CONFLICT DO NOTHING', [
      versions[0],
    ])
    for (const version of versions.slice(1)) {
      const applied = await db.query('SELECT 1 FROM parkify.schema_versions WHERE name=$1', [
        version,
      ])
      if (applied.rowCount) continue
      await db.query(await readFile('db/' + version + '.sql', 'utf8'))
      await db.query('INSERT INTO parkify.schema_versions(name) VALUES($1)', [version])
    }
  })
}
