import { cores, cx, mb } from '../utils/format.js';

/** Balok material asli buatan NeuraCloud; urutannya mengikuti urutan paket. */
const MAT = [
  ['#dfe6ee', '#b3c0ce', '#8797a9', '#9fadbc'], ['#ffffff', '#d3dde8', '#a4b4c6', '#c98f63'], ['#d4fbff', '#5fe3f5', '#1ba9cf', '#ffffff'], ['#6d7490', '#3f4660', '#272c40', '#ffc933'],
];
export function PlanBlock({ index, className = 'size-16' }) {
  const [t, l, r, ore] = MAT[index % MAT.length];
  return <svg viewBox="0 0 44 48" className={cx('shrink-0', className)} aria-hidden><path d="M22 2 42 13 22 24 2 13Z" fill={t} /><path d="M2 13v22l20 11V24Z" fill={l} /><path d="M42 13v22L22 46V24Z" fill={r} /><g fill={ore}><path d="m6 21 4 2.200v4.400l-4-2.200Zm7 9.500 5 2.750v4.400l-5-2.750Z" /><path d="m27 27 4-2.200v4.400l-4 2.200Zm8 2 4-2.200v4.400l-4 2.200Z" opacity=".75" /><path d="m18 9 4-2.200 4 2.200-4 2.200Zm8 6 4-2.200 4 2.200-4 2.200Z" opacity=".9" /></g></svg>;
}
export const planSpecs = (p) => [`${mb(p.memoryMb)} RAM`, cores(p.cpuPercent), `${mb(p.diskMb)} storage`, p.backupLimit ? `${p.backupLimit} slot backup` : 'Tanpa backup', p.databaseLimit ? `${p.databaseLimit} database MySQL` : 'Tanpa database'];
