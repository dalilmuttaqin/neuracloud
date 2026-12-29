import { describe, expect, it } from 'vitest';
import { installScript } from '../src/integrations/wings/installScripts.js';
import { heapMb } from '../src/integrations/wings/serverConfig.js';
import { mapStatus } from '../src/integrations/payments/midtrans.js';
import { nextRun } from '../src/services/backupService.js';
import { parsePorts } from '../src/services/nodeService.js';
import { guessJava, isRelease } from '../src/services/softwareService.js';
import { computeDiscount } from '../src/services/voucherService.js';
import { decrypt, encrypt } from '../src/utils/crypto.js';
import { versionSortKey } from '../src/utils/format.js';
import { safeName, safePath } from '../src/utils/paths.js';

describe('path file manager', () => {
  it.each([['/', '/'], ['', '/'], ['plugins//a/', '/plugins/a'], ['/world/./x', '/world/x'], ['a..b', '/a..b']])('%s → %s', (a, b) => expect(safePath(a)).toBe(b));
  it.each(['../x', '/a/../../x', 'a\\..\\b', 'a\0b', '..', 'x\ny'])('menolak %j', (p) => expect(() => safePath(p)).toThrow());
  it.each(['a/b', '..', '.', '', '/'])('nama tunggal menolak %j', (p) => expect(() => safeName(p)).toThrow());
});
describe('jadwal backup (WIB, disimpan UTC)', () => {
  const from = new Date('2026-03-10T05:00:00Z'); // Selasa 12:00 WIB
  it.each([
    [{ frequency: 'daily', hour: 3 }, '2026-03-10T20:00:00.000Z'], [{ frequency: 'daily', hour: 13 }, '2026-03-10T06:00:00.000Z'],
    [{ frequency: 'every_6h', hour: 1 }, '2026-03-10T06:00:00.000Z'], [{ frequency: 'every_12h', hour: 23 }, '2026-03-10T16:00:00.000Z'],
    [{ frequency: 'weekly', hour: 4, weekday: 0 }, '2026-03-14T21:00:00.000Z'], [{ frequency: 'weekly', hour: 4, weekday: 2 }, '2026-03-16T21:00:00.000Z'],
  ])('%j', (s, out) => expect(nextRun(s, from).toISOString()).toBe(out));
});
describe('versi Minecraft', () => {
  it('urut secara numerik', () => expect(['1.9', '1.21.10', '26.1', '1.21.9'].sort((a, b) => (versionSortKey(a) < versionSortKey(b) ? 1 : -1))).toEqual(['26.1', '1.21.10', '1.21.9', '1.9']));
  it('memilih Java yang sesuai', () => expect(['1.12.2', '1.17.1', '1.20.4', '1.20.6', '26.1'].map(guessJava)).toEqual([8, 16, 17, 21, 25]));
  it('hanya versi rilis', () => expect(['1.21.8', '26.1', '1.21-pre1', '25w14a', '1.7.10'].filter(isRelease)).toEqual(['1.21.8', '26.1']));
});
describe('lain-lain', () => {
  it('versi berbahaya tidak masuk ke skrip shell', () => expect(() => installScript({ software_slug: 'paper', mc_version: "1.21';rm -rf /;'", install_image: 'x', java_version: 21 })).toThrow());
  it('heap menyisakan ruang di luar JVM', () => { expect(heapMb(2048)).toBe(1792); expect(heapMb(8192)).toBeLessThan(8192 * 0.9); });
  it('enkripsi mendeteksi perubahan', () => { const c = encrypt('rahasia'); expect(decrypt(c)).toBe('rahasia'); const p = c.split('.'); p[3] = Buffer.from('xxxxxxx').toString('base64url'); expect(() => decrypt(p.join('.'))).toThrow(); });
  it('diskon tidak melebihi harga', () => { expect(computeDiscount({ discount_type: 'fixed', discount_value: 99_999, max_discount: null }, 50_000)).toBe(50_000); expect(computeDiscount({ discount_type: 'percent', discount_value: 10, max_discount: 3000 }, 50_000)).toBe(3000); });
  it('rentang port', () => { expect(parsePorts('25565-25567, 25570')).toEqual([25565, 25566, 25567, 25570]); for (const bad of ['80', '25570-25560', '1024-9999', 'abc', '']) expect(() => parsePorts(bad)).toThrow(); });
  it('status Midtrans', () => { expect(mapStatus({ transaction_status: 'capture', fraud_status: 'challenge' })).toBe('pending'); expect(mapStatus({ transaction_status: 'settlement' })).toBe('paid'); expect(mapStatus({ transaction_status: 'aneh' })).toBe('unknown'); });
});
