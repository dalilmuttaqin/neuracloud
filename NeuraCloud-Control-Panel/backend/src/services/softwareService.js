import { first, query } from '../config/database.js';
import { versionSortKey } from '../utils/format.js';

const UA = 'NeuraCloud-Panel/1.0 (https://neuracloud.web.id)';
async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${new URL(url).host} membalas HTTP ${res.status}`);
  return res.json();
}
const RELEASE = /^\d+\.\d+(\.\d+)?$/;
export const isRelease = (v) => RELEASE.test(v) && versionSortKey(v) >= versionSortKey('1.8');

/** Perkiraan Java bila metadata Mojang belum tersedia. */
export function guessJava(v) {
  const k = versionSortKey(v);
  if (k >= versionSortKey('26.1')) return 25;
  if (k >= versionSortKey('1.20.5')) return 21;
  if (k >= versionSortKey('1.18')) return 17;
  if (k >= versionSortKey('1.17')) return 16;
  return 8;
}

let mojang;
const mojangIndex = () => (mojang ??= getJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json').then((m) => new Map(m.versions.filter((v) => v.type === 'release').map((v) => [v.id, v.url]))));

/** Satu fungsi per software → daftar versi rilis yang tersedia di sumber resminya. */
const sources = {
  vanilla: async () => [...(await mojangIndex()).keys()],
  paper: async () => Object.values((await getJson('https://fill.papermc.io/v3/projects/paper')).versions).flat(),
  purpur: async () => (await getJson('https://api.purpurmc.org/v2/purpur')).versions,
  fabric: async () => (await getJson('https://meta.fabricmc.net/v2/versions/game')).filter((v) => v.stable).map((v) => v.version),
  forge: async () => [...new Set(Object.keys((await getJson('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json')).promos).map((k) => k.split('-')[0]))].filter((v) => versionSortKey(v) >= versionSortKey('1.12.2')),
  spigot: async () => {
    const res = await fetch('https://hub.spigotmc.org/versions/', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`hub.spigotmc.org membalas HTTP ${res.status}`);
    return [...(await res.text()).matchAll(/href="(\d+\.\d+(?:\.\d+)?)\.json"/g)].map((m) => m[1]);
  },
};

async function javaFor(version) {
  const known = await first('SELECT java_version FROM software_versions v JOIN software s ON s.id = v.software_id WHERE v.version = ? ORDER BY s.slug = "vanilla" DESC LIMIT 1', [version]);
  if (known) return known.java_version;
  try {
    const url = (await mojangIndex()).get(version);
    return (url && (await getJson(url)).javaVersion?.majorVersion) || guessJava(version);
  } catch { return guessJava(version); }
}

export async function upsertVersions(softwareId, versions, resolveJava) {
  for (const v of versions) {
    await query('INSERT INTO software_versions (software_id, version, java_version, sort_key) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE java_version = VALUES(java_version)', [softwareId, v, await resolveJava(v), versionSortKey(v)]);
  }
}

export async function syncSoftware(log, only) {
  mojang = undefined;
  let failed = 0;
  for (const sw of await query('SELECT * FROM software ORDER BY slug = "vanilla" DESC')) {
    if (only && sw.slug !== only) continue;
    try {
      const available = [...new Set((await sources[sw.slug]()).filter(isRelease))];
      if (!available.length) throw new Error('Sumber tidak mengembalikan versi apa pun');
      const known = new Set((await query('SELECT version FROM software_versions WHERE software_id = ?', [sw.id])).map((r) => r.version));
      const fresh = available.filter((v) => !known.has(v));
      await upsertVersions(sw.id, fresh, javaFor);
      await query('UPDATE software_versions SET is_active = (version IN (?)) WHERE software_id = ?', [available, sw.id]);
      await query('UPDATE software SET synced_at = UTC_TIMESTAMP(), sync_error = NULL WHERE id = ?', [sw.id]);
      await log(`${sw.name}: ${available.length} versi, ${fresh.length} baru.`);
    } catch (err) {
      failed++;
      const reason = err.cause?.code ? `${err.message} (${err.cause.code})` : err.message;
      await query('UPDATE software SET sync_error = ? WHERE id = ?', [reason.slice(0, 255), sw.id]);
      await log(`${sw.name}: gagal, ${reason}. Daftar lama tetap dipakai.`);
    }
  }
  return { failed };
}
