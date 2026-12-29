import { AlertTriangle, Cpu } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AreaChart } from '../../components/Chart.jsx';
import { Async, Button, Card, CardHead, Empty, Notice, PageHead, Skeleton, Status } from '../../components/ui.jsx';
import { useGet } from '../../hooks/useApi.js';
import { mb, number, rupiah } from '../../utils/format.js';
import { HEALTH } from '../../utils/labels.js';

const Stat = ({ label, value, sub, to }) => <Link to={to} className="block border-l-2 border-line pl-4 hover:border-azure"><dt className="text-sm text-ink-3">{label}</dt><dd className="text-2xl font-extrabold tabular-nums">{value}</dd>{sub && <dd className="text-sm text-ink-3">{sub}</dd>}</Link>;
/** Mengisi hari tanpa pemasukan dengan nol agar grafik jujur. */
function fill(series) {
  const m = new Map(series.map((s) => [s.day, s.amount]));
  return Array.from({ length: 30 }, (_, i) => { const d = new Date(Date.now() - (29 - i) * 86400_000).toISOString().slice(0, 10); return { at: d, value: m.get(d) ?? 0 }; });
}
export default function Overview() {
  const q = useGet(['admin', 'overview'], '/admin/overview', undefined, { refetchInterval: 30_000 });
  return (
    <><PageHead title="Ringkasan" />
      <Async q={q} skeleton={<div className="space-y-5"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>}>{(d) => (
        <div className="space-y-5">
          {!d.system.worker && <Notice tone="bad" title="Worker tidak berjalan">Provisioning, backup, dan email berhenti. Periksa service neuracloud-worker.</Notice>}
          {d.paymentsInReview > 0 && <Notice tone="warn" title={`${d.paymentsInReview} bukti transfer menunggu diperiksa`} action={<Button size="sm" to="/admin/payments?status=review">Periksa</Button>} />}
          <Card><dl className="grid grid-cols-2 gap-x-5 gap-y-7 md:grid-cols-4"><Stat label="Pengguna" value={number(d.users.total)} sub={`${d.users.active} aktif, ${d.users.fresh} baru minggu ini`} to="/admin/users" /><Stat label="Server" value={number(d.servers.total)} sub={`${d.servers.active} aktif, ${d.servers.running} menyala`} to="/admin/servers" /><Stat label="Server dibekukan" value={d.servers.suspended} to="/admin/servers?status=suspended" /><Stat label="Order belum dibayar" value={d.orders.pending} to="/admin/orders?status=pending" /><Stat label="Total pendapatan" value={rupiah(d.revenue.total)} sub="Di luar pemakaian saldo" to="/admin/payments?status=paid" /><Stat label="Transaksi" value={number(d.transactions)} to="/admin/payments" /><Stat label="Provisioning gagal" value={d.orders.failed} to="/admin/orders?provisioning=failed" /><Stat label="Node online" value={`${d.system.nodesOnline}/${d.system.nodesTotal}`} to="/admin/nodes" /></dl></Card>
          <Card><CardHead title="Pendapatan 30 hari" hint={`Total ${rupiah(d.revenue.month)}`} /><AreaChart data={fill(d.revenueSeries)} format={rupiah} label="Pendapatan harian" timeKind="date" height={190} /></Card>
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <Card><CardHead title="Kondisi node" />{d.nodes.length ? <ul className="divide-y divide-line">{d.nodes.map((n) => <li key={n.id} className="py-3.5 first:pt-0 last:pb-0"><div className="flex items-center justify-between gap-3"><Link className="font-bold hover:text-sky" to={`/admin/nodes/${n.id}`}>{n.name}</Link><Status map={HEALTH} value={n.health} /></div><p className="mt-1 text-sm text-ink-3">{n.servers} server, RAM {mb(n.used.memoryMb)} dari {mb(n.capacity.memoryMb)}, {n.allocations.free} port bebas</p></li>)}</ul> : <Empty icon={Cpu} title="Belum ada node" action={<Button to="/admin/nodes">Tambah node</Button>}>Server customer baru dapat dibuat setelah satu node terhubung.</Empty>}</Card>
            <Card><CardHead title="Perlu ditangani" />{d.failedProvisioning.length ? <ul className="divide-y divide-line">{d.failedProvisioning.map((o) => <li key={o.number} className="flex items-start gap-3 py-3.5 first:pt-0 last:pb-0"><AlertTriangle className="mt-0.5 size-5 shrink-0 text-bad" aria-hidden /><div className="min-w-0 text-sm"><Link className="font-bold hover:text-sky" to={`/admin/orders/${o.number}`}>{o.number}</Link><p className="text-ink-3">{o.user.email}</p><p className="text-bad">{o.provisioningError}</p></div></li>)}</ul> : <Empty title="Tidak ada provisioning yang gagal" />}</Card>
          </div>
        </div>)}</Async></>
  );
}
