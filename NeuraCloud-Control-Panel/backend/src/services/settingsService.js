import { parseJson, query } from '../config/database.js';

export const DEFAULT_SETTINGS = {
  expiration: { warnDays: [7, 3, 1], graceDays: 2, autoSuspend: true, retentionDays: 14, autoDelete: false },
  billing: { orderExpiryHours: 24, topupMin: 10_000, topupMax: 10_000_000 },
  manualPayment: { enabled: false, accounts: [], note: 'Pastikan nominal transfer sama persis dengan tagihan.' },
  backups: { maxRetention: 14, stuckMinutes: 180 },
  provisioning: { installTimeoutMinutes: 45 },
  support: { email: 'support@neuracloud.web.id', whatsapp: '', discord: '' },
  registration: { enabled: true },
};

let cache = null;
let cachedAt = 0;

export async function getSettings() {
  if (cache && Date.now() - cachedAt < 10_000) return cache;
  const rows = await query('SELECT name, value FROM system_settings');
  const stored = Object.fromEntries(rows.map((r) => [r.name, parseJson(r.value, {})]));
  cache = Object.fromEntries(Object.entries(DEFAULT_SETTINGS).map(([k, d]) => [k, { ...d, ...stored[k] }]));
  cachedAt = Date.now();
  return cache;
}

export async function saveSetting(name, value, userId) {
  await query('INSERT INTO system_settings (name, value, updated_by) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)', [name, JSON.stringify(value), userId]);
  cache = null;
}
