import { CalendarClock, Play, RotateCw, Skull, Square } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAction } from '../hooks/useApi.js';
import { api } from '../services/api.js';
import { cores, cx, date, daysLeft, mb } from '../utils/format.js';
import { SERVER_STATUS } from '../utils/labels.js';
import { Badge, Button, CopyValue, Status } from './ui.jsx';

export function Expiry({ at, compact }) {
  if (!at) return <span className="text-ink-3">Tanpa batas</span>;
  const d = daysLeft(at);
  const tone = d <= 0 ? 'bad' : d <= 7 ? 'warn' : null;
  const text = d <= 0 ? 'Masa aktif berakhir' : `${d} hari lagi`;
  return <span className="inline-flex flex-wrap items-center gap-2">{!compact && <span className="tabular-nums">{date(at, 'date')}</span>}{tone ? <Badge tone={tone}><CalendarClock className="size-3.5" aria-hidden />{text}</Badge> : <span className="text-ink-3">{text}</span>}</span>;
}

/** Ubin voxel kecil: warnanya mewakili status, bentuknya mengingatkan pada balok. */
export function ServerBlock({ status, className = 'size-11' }) {
  const c = { good: ['#8af0c9', '#18b483', '#0a7f58'], info: ['#a8dcff', '#2b9bff', '#0768db'], warn: ['#ffe28f', '#ffc933', '#d99a00'], bad: ['#ffb3bf', '#ea5a72', '#c02640'], mute: ['#eaf0f6', '#c4d2e0', '#9db0c4'] }[SERVER_STATUS[status]?.[1] ?? 'mute'];
  return <svg viewBox="0 0 44 48" className={cx('shrink-0', className)} aria-hidden><path d="M22 2 42 13 22 24 2 13Z" fill={c[0]} /><path d="M2 13v22l20 11V24Z" fill={c[1]} /><path d="M42 13v22L22 46V24Z" fill={c[2]} /><path d="m8 22 6 3.3v4.4L8 26.4Zm0 7.700 6 3.300v4.400l-6-3.300Z" fill="#fff" opacity=".55" /></svg>;
}

export function ServerCard({ s }) {
  return (
    <Link to={`/servers/${s.id}`} className="surface block p-5 transition-transform hover:-translate-y-0.5">
      <div className="flex items-start gap-4"><ServerBlock status={s.status} /><div className="min-w-0 flex-1"><h3 className="truncate text-lg font-bold">{s.name}</h3><p className="truncate text-sm text-ink-3">{s.software.name} {s.software.version}</p></div><Status map={SERVER_STATUS} value={s.status} /></div>
      <dl className="mt-5 grid grid-cols-3 gap-3 text-sm">{[['RAM', mb(s.limits.memoryMb)], ['CPU', cores(s.limits.cpuPercent)], ['Storage', mb(s.limits.diskMb)]].map(([k, v]) => <div key={k}><dt className="text-ink-3">{k}</dt><dd className="font-bold tabular-nums">{v}</dd></div>)}</dl>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-4 text-sm">{s.address ? <span onClick={(e) => e.preventDefault()} className="min-w-0"><CopyValue value={s.address} /></span> : <span className="text-ink-3">Alamat sedang disiapkan</span>}<Expiry at={s.expiresAt} compact /></div>
    </Link>
  );
}

export function usePower(id) {
  return useAction((action) => api.post(`/servers/${id}/${action}`), { invalidate: [['server', id], ['servers']], success: (_d, a) => ({ start: 'Server dinyalakan', stop: 'Server dimatikan', restart: 'Server dimulai ulang', kill: 'Proses server dihentikan paksa' }[a]) });
}
export function PowerButtons({ server, onKill }) {
  const m = usePower(server.id);
  const st = server.status, usable = server.lifecycle === 'active';
  const busy = (a) => m.isPending && m.variables === a;
  return (
    <div className="flex flex-wrap gap-2">
      <Button icon={Play} loading={busy('start')} disabled={!usable || st !== 'offline'} onClick={() => m.mutate('start')}>Nyalakan</Button>
      <Button variant="soft" icon={RotateCw} loading={busy('restart')} disabled={!usable || st !== 'running'} onClick={() => m.mutate('restart')}>Restart</Button>
      <Button variant="soft" icon={Square} loading={busy('stop')} disabled={!usable || !['running', 'starting'].includes(st)} onClick={() => m.mutate('stop')}>Matikan</Button>
      <Button variant="danger-soft" icon={Skull} disabled={!usable || st === 'offline'} onClick={onKill}>Kill</Button>
    </div>
  );
}
