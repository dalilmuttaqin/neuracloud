export const rupiah = (n) => `Rp${Number(n ?? 0).toLocaleString('id-ID')}`;
export const number = (n, d = 0) => Number(n ?? 0).toLocaleString('id-ID', { maximumFractionDigits: d });
export function bytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log2(Math.abs(n)) / 10));
  return `${number(n / 1024 ** i, i > 1 ? 1 : 0)} ${u[i]}`;
}
export const mb = (n) => bytes(n * 1048576);
export const cores = (percent) => (percent % 100 === 0 ? `${percent / 100} vCPU` : `${number(percent / 100, 1)} vCPU`);
const D = { date: { dateStyle: 'medium' }, full: { dateStyle: 'medium', timeStyle: 'short' }, time: { hour: '2-digit', minute: '2-digit' } };
export const date = (v, kind = 'full') => (v ? new Date(v).toLocaleString('id-ID', D[kind]) : '-');
const rtf = new Intl.RelativeTimeFormat('id', { numeric: 'auto' });
export function ago(v) {
  if (!v) return '-';
  const s = (new Date(v) - Date.now()) / 1000, a = Math.abs(s);
  if (a < 45) return 'baru saja';
  if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  if (a < 86400 * 30) return rtf.format(Math.round(s / 86400), 'day');
  return date(v, 'date');
}
export const daysLeft = (v) => Math.ceil((new Date(v) - Date.now()) / 86400_000);
export function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return `${Math.floor(ms / 1000)} dtk`;
  if (m < 60) return `${m} mnt`;
  if (m < 1440) return `${Math.floor(m / 60)} jam ${m % 60} mnt`;
  return `${Math.floor(m / 1440)} hari ${Math.floor((m % 1440) / 60)} jam`;
}
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);
export const cx = (...a) => a.filter(Boolean).join(' ');
