import { CalendarClock, CreditCard, Plus, Server, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ActivityList } from '../../components/Activity.jsx';
import { Expiry, ServerCard } from '../../components/ServerBits.jsx';
import { Async, Button, Card, CardHead, Empty, Meter, Notice, PageHead, Skeleton } from '../../components/ui.jsx';
import { useAction, useGet } from '../../hooks/useApi.js';
import { api } from '../../services/api.js';
import { useAuth } from '../../stores/auth.js';
import { ago, bytes, cx, date, number, rupiah } from '../../utils/format.js';

function Figure({ label, value, sub, to }) {
  return <Link to={to} className="block rounded-xl px-1 py-1 hover:text-sky-deep"><dt className="text-sm text-ink-3">{label}</dt><dd className="mt-0.5 text-[26px] leading-tight font-extrabold tabular-nums">{value}</dd>{sub && <dd className="text-sm text-ink-3">{sub}</dd>}</Link>;
}
export function VerifyBanner() {
  const user = useAuth((s) => s.user);
  const m = useAction(() => api.post('/auth/resend-verification'), { success: 'Email verifikasi dikirim' });
  if (user.emailVerified) return null;
  return <Notice tone="warn" title="Email Anda belum diverifikasi" action={<Button size="sm" variant="soft" loading={m.isPending} onClick={() => m.mutate()}>Kirim ulang tautan</Button>}>Verifikasi diperlukan agar Anda menerima pengingat masa aktif server.</Notice>;
}

export default function Dashboard() {
  const user = useAuth((s) => s.user);
  const q = useGet(['dashboard'], '/dashboard', undefined, { refetchInterval: 60_000 });
  return (
    <>
      <PageHead title={`Halo, ${user.name.split(' ')[0]}`}><Button to="/billing?topup=1" variant="soft" icon={Wallet}>Top up</Button><Button to="/order" icon={Plus} className="lg:hidden">Buat server</Button></PageHead>
      <Async q={q} skeleton={<div className="space-y-5"><Skeleton className="h-32" /><div className="grid gap-5 lg:grid-cols-2"><Skeleton className="h-64" /><Skeleton className="h-64" /></div></div>}>{(d) => (
        <div className="space-y-5">
          <VerifyBanner />
          {d.pendingOrders.map((o) => <Notice key={o.number} tone="warn" title={`Order ${o.number} menunggu pembayaran`} action={<Button size="sm" to={`/billing/orders/${o.number}`}>Bayar {rupiah(o.total)}</Button>}>Bayar sebelum {date(o.expiresAt)}.</Notice>)}
          <Card><dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-5">
            <Figure label="Total server" value={d.servers.total} to="/servers" /><Figure label="Server aktif" value={d.servers.active} sub={`${d.servers.running} sedang menyala`} to="/servers" /><Figure label="Dibekukan" value={d.servers.suspended} to="/servers?status=suspended" /><Figure label="Saldo" value={rupiah(d.balance)} to="/billing" /><Figure label="Transaksi" value={d.transactions} to="/billing?tab=transactions" />
          </dl></Card>
          {d.expiring.length > 0 && <Card><CardHead title="Segera berakhir" hint="Perpanjang agar server tidak dibekukan." /><ul className="divide-y divide-line">{d.expiring.map((s) => <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"><span className="flex min-w-0 items-center gap-3"><CalendarClock className="size-5 shrink-0 text-warn" aria-hidden /><Link to={`/servers/${s.id}`} className="truncate font-bold hover:text-sky">{s.name}</Link></span><span className="flex flex-wrap items-center gap-3 text-sm"><Expiry at={s.expiresAt} /><Button size="sm" to={`/servers/${s.id}?renew=1`}>Perpanjang</Button></span></li>)}</ul></Card>}
          <section><div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-bold">Server Anda</h2>{d.servers.total > 0 && <Link className="link text-sm" to="/servers">Lihat semua</Link>}</div>
            {d.recentServers.length ? <div className="grid gap-5 md:grid-cols-2">{d.recentServers.map((s) => <ServerCard key={s.id} s={s} />)}</div> : <Card><Empty icon={Server} title="Belum ada server" action={<Button to="/order" icon={Plus}>Buat server pertama</Button>}>Pilih paket dan software, lalu server dipasang otomatis setelah pembayaran.</Empty></Card>}</section>
          <div className="grid gap-5 lg:grid-cols-[2fr_3fr]">
            <Card><CardHead title="Pemakaian resource" hint="Gabungan semua server Anda" />{d.servers.total === 0 || !d.resources.hasData ? <Empty icon={CreditCard} title="Belum ada data pemakaian">Data muncul sekitar satu menit setelah server aktif.</Empty> : <div className="space-y-5"><Meter label="RAM" value={d.resources.memory.used} max={d.resources.memory.limit} format={bytes} /><Meter label="CPU" value={d.resources.cpu.used} max={d.resources.cpu.limit} format={(v) => `${number(v)}%`} /><Meter label="Storage" value={d.resources.disk.used} max={d.resources.disk.limit} format={bytes} /></div>}</Card>
            <Card><CardHead title="Notifikasi" action={<Link className="link text-sm" to="/notifications">Lihat semua</Link>} />{d.notifications.length ? <ul className="divide-y divide-line">{d.notifications.map((n) => <li key={n.id} className="py-3 text-sm first:pt-0 last:pb-0"><Link to={n.link ?? '/notifications'} className="flex items-start justify-between gap-4 hover:text-sky-deep"><span className="min-w-0"><span className={cx('block', n.readAt ? 'font-semibold text-ink-2' : 'font-bold')}>{n.title}</span><span className="line-clamp-1 text-ink-3">{n.body}</span></span><time className="shrink-0 text-ink-3" dateTime={n.createdAt}>{ago(n.createdAt)}</time></Link></li>)}</ul> : <Empty title="Belum ada notifikasi" />}</Card>
          </div>
          <Card><CardHead title="Aktivitas terakhir" action={<Link className="link text-sm" to="/activity">Lihat semua</Link>} /><ActivityList items={d.activity} /></Card>
        </div>
      )}</Async>
    </>
  );
}
