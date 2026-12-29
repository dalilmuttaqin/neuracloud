/** Aman dijalankan berulang: data yang sudah diubah admin tidak ditimpa. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { first, insert, pool, query, scalar } from '../config/database.js';
import { env } from '../config/env.js';
import { redis } from '../config/redis.js';
import { closeQueues } from '../jobs/queues.js';
import { PERMISSIONS, ROLES } from '../models/permissions.js';
import { guessJava, upsertVersions } from '../services/softwareService.js';
import { uuid } from '../utils/crypto.js';
import * as nodes from '../services/nodeService.js';

const load = async (f) => JSON.parse(await fs.readFile(path.resolve(process.env.SEEDS_DIR || path.join(env.root, '../database/seeds'), f), 'utf8'));

export async function seed(log = console.log) {
  for (const [name, description] of Object.entries(PERMISSIONS)) await query('INSERT INTO permissions (name, description) VALUES (?, ?) ON DUPLICATE KEY UPDATE description = VALUES(description)', [name, description]);
  for (const [name, role] of Object.entries(ROLES)) {
    await query('INSERT INTO roles (name, label) VALUES (?, ?) ON DUPLICATE KEY UPDATE label = VALUES(label)', [name, role.label]);
    const { id } = await first('SELECT id FROM roles WHERE name = ?', [name]);
    if (role.permissions.length) await query('INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT ?, id FROM permissions WHERE name IN (?)', [id, role.permissions]);
  }
  for (const [i, s] of (await load('software.json')).entries()) {
    await query('INSERT INTO software (uuid, slug, name, description, install_image, sort_order) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE install_image = VALUES(install_image)', [uuid(), s.slug, s.name, s.description, s.installImage, i]);
    const row = await first('SELECT id, synced_at FROM software WHERE slug = ?', [s.slug]);
    if (!row.synced_at) await upsertVersions(row.id, s.versions, guessJava); // daftar awal sampai sinkronisasi pertama
  }
  if (!Number(await scalar('SELECT COUNT(*) FROM products'))) {
    for (const [i, p] of (await load('products.json')).entries()) {
      const id = await insert('products', { slug: p.slug, name: p.name, description: p.description, price: p.price, duration_days: p.durationDays, is_featured: p.featured ? 1 : 0, sort_order: i });
      await insert('product_limits', { product_id: id, memory_mb: p.memoryMb, cpu_percent: p.cpuPercent, disk_mb: p.diskMb, backup_limit: p.backups, database_limit: p.databases });
    }
    log('Paket awal dibuat. Sesuaikan harga di dashboard admin sebelum mulai berjualan.');
  }
  if (env.WINGS_API_URL && env.WINGS_API_TOKEN && !Number(await scalar('SELECT COUNT(*) FROM nodes'))) {
    const url = new URL(env.WINGS_API_URL);
    const [tokenId, token] = env.WINGS_API_TOKEN.split('.');
    if (!token) throw new Error('WINGS_API_TOKEN harus berformat <token_id>.<token>');
    await nodes.create({ name: 'node-1', fqdn: url.hostname, scheme: url.protocol.replace(':', ''), daemonPort: Number(url.port) || 8080, sftpPort: 2022, memoryMb: 8192, diskMb: 102400, cpuPercent: 400 }, { uuid: env.NODE_ID || undefined, tokenId, token });
    log('Node pertama didaftarkan dari .env. Periksa kapasitas dan tambahkan port di dashboard admin.');
  }
  log('Seed selesai.');
}

if (process.argv[1] === import.meta.filename) {
  try { await seed(); } catch (err) { console.error(`Seed gagal: ${err.message}`); process.exitCode = 1; }
  await closeQueues(); redis.disconnect(); await pool.end();
}
