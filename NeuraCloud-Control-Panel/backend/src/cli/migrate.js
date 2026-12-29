/** Pemakaian: node src/cli/migrate.js up | down [langkah] | status */
import fs from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { env } from '../config/env.js';
import { secureOptions } from '../config/mysqlOptions.js';

const dir = process.env.MIGRATIONS_DIR || path.resolve(env.root, '../database/migrations');

export async function migrate(command = 'up', steps = 1, log = console.log) {
  const db = await mysql.createConnection({ host: env.DB_HOST, port: env.DB_PORT, user: env.DB_USERNAME, password: env.DB_PASSWORD, database: env.DB_DATABASE, multipleStatements: true, charset: 'utf8mb4_unicode_ci', ...secureOptions(env.DB_HOST) });
  try {
    // Kunci agar dua proses deploy tidak menjalankan migration bersamaan.
    const [[lock]] = await db.query("SELECT GET_LOCK('neuracloud_migrate', 30) AS ok");
    if (!lock.ok) throw new Error('Migration lain sedang berjalan');
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(191) PRIMARY KEY, batch INT NOT NULL, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)');
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.up.sql')).map((f) => f.replace('.up.sql', '')).sort();
    const [done] = await db.query('SELECT name, batch FROM schema_migrations ORDER BY name');
    const applied = new Set(done.map((r) => r.name));
    if (command === 'status') { files.forEach((f) => log(`${applied.has(f) ? '[x]' : '[ ]'} ${f}`)); return files.filter((f) => !applied.has(f)); }
    if (command === 'up') {
      const batch = Math.max(0, ...done.map((r) => r.batch)) + 1;
      const todo = files.filter((f) => !applied.has(f));
      for (const name of todo) {
        await db.query(await fs.readFile(path.join(dir, `${name}.up.sql`), 'utf8'));
        await db.query('INSERT INTO schema_migrations (name, batch) VALUES (?, ?)', [name, batch]);
        log(`Diterapkan: ${name}`);
      }
      if (!todo.length) log('Database sudah versi terbaru.');
      return todo;
    }
    if (command === 'down') {
      const undo = files.filter((f) => applied.has(f)).reverse().slice(0, steps);
      for (const name of undo) {
        await db.query(await fs.readFile(path.join(dir, `${name}.down.sql`), 'utf8'));
        await db.query('DELETE FROM schema_migrations WHERE name = ?', [name]);
        log(`Dibatalkan: ${name}`);
      }
      return undo;
    }
    throw new Error(`Perintah tidak dikenal: ${command}`);
  } finally {
    await db.end();
  }
}

if (process.argv[1] === import.meta.filename) {
  const [cmd = 'up', arg] = process.argv.slice(2);
  if (cmd === 'down' && env.isProduction && !process.argv.includes('--force')) {
    console.error('Rollback menghapus tabel beserta isinya. Tambahkan --force untuk melanjutkan di production.');
    process.exit(1);
  }
  migrate(cmd, Number(arg) || 1).catch((err) => { console.error(`Migration gagal: ${err.message}`); process.exit(1); });
}
