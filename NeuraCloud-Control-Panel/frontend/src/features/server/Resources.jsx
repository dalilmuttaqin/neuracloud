import { useState } from 'react';
import { AreaChart } from '../../components/Chart.jsx';
import { Async, Card, CardHead, Meter, Segmented, Skeleton } from '../../components/ui.jsx';
import { useGet } from '../../hooks/useApi.js';
import { bytes, number } from '../../utils/format.js';

const pct = (v) => `${number(v, 1)}%`;
export function LiveMeters({ server, stats }) {
  const q = useGet(['server', server.id, 'resources'], `/servers/${server.id}/resources`, undefined, { enabled: !stats && server.lifecycle === 'active', refetchInterval: 15_000 });
  const u = stats ? { cpu: stats.cpu_absolute, mem: stats.memory_bytes, disk: stats.disk_bytes, rx: stats.network?.rx_bytes, tx: stats.network?.tx_bytes } : { cpu: q.data?.cpuPercent, mem: q.data?.memoryBytes, disk: q.data?.diskBytes, rx: q.data?.rxBytes, tx: q.data?.txBytes };
  const L = server.limits;
  return <Card><CardHead title="Pemakaian saat ini" /><div className="space-y-5"><Meter label="CPU" value={u.cpu ?? 0} max={L.cpuPercent} format={pct} /><Meter label="RAM" value={u.mem ?? 0} max={L.memoryMb * 1048576} format={bytes} /><Meter label="Storage" value={u.disk ?? 0} max={L.diskMb * 1048576} format={bytes} /><dl className="flex justify-between text-sm"><div><dt className="text-ink-3">Data masuk</dt><dd className="font-bold tabular-nums">{bytes(u.rx)}</dd></div><div className="text-right"><dt className="text-ink-3">Data keluar</dt><dd className="font-bold tabular-nums">{bytes(u.tx)}</dd></div></dl></div></Card>;
}
export function History({ server }) {
  const [range, setRange] = useState('1h');
  const q = useGet(['server', server.id, 'history'], `/servers/${server.id}/resources/history`, { range }, { refetchInterval: 60_000 });
  const L = server.limits, s = (k) => (q.data ?? []).map((d) => ({ at: d.at, value: d[k] }));
  return <Card><CardHead title="Riwayat pemakaian" action={<Segmented label="Rentang waktu" value={range} onChange={setRange} options={[['1h', '1 jam'], ['6h', '6 jam'], ['24h', '24 jam'], ['7d', '7 hari']]} />} /><Async q={q} skeleton={<Skeleton className="h-72" />}>{() => <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">{[['CPU', 'cpu', pct, L.cpuPercent], ['RAM', 'memory', bytes, L.memoryMb * 1048576], ['Storage', 'disk', bytes, L.diskMb * 1048576], ['Data keluar sejak menyala', 'tx', bytes, 0]].map(([label, k, fmt, max]) => <div key={k}><p className="mb-2 flex justify-between text-sm"><b>{label}</b>{max > 0 && <span className="text-ink-3">batas {fmt(max)}</span>}</p><AreaChart data={s(k)} format={fmt} max={max} label={label} timeKind={range === '7d' ? 'date' : 'time'} /></div>)}</div>}</Async></Card>;
}
