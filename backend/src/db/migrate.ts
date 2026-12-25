import fs from 'node:fs/promises';
import path from 'node:path';
import { closePgPool, getPgPool } from './pool.js';

const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

export async function runMigrations(): Promise<string[]> {
  const pool = getPgPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = (await fs.readdir(MIGRATIONS_DIR))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const applied: string[] = [];
  for (const file of files) {
    const check = await pool.query('SELECT 1 FROM schema_migrations WHERE filename = $1', [file]);
    if (check.rowCount && check.rowCount > 0) continue;

    const sql = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
      await client.query('COMMIT');
      applied.push(file);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
  return applied;
}

if (require.main === module) {
  runMigrations()
    .then((applied) => {
      console.log('Migrations applied:', applied.length ? applied.join(', ') : 'none (up to date)');
      return closePgPool();
    })
    .catch(async (err) => {
      console.error('Migration failed:', err);
      await closePgPool();
      process.exit(1);
    });
}
