import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ActivityList } from '../../components/Activity.jsx';
import { Expiry, PowerButtons, ServerBlock, usePower } from '../../components/ServerBits.jsx';
import { Async, Button, Card, CardHead, Confirm, CopyValue, Modal, Notice, Pager, Skeleton, SkeletonRows, Status, TextField } from '../../components/ui.jsx';
import Backups from '../../features/server/Backups.jsx';
import { ServerSettings, Software, Startup } from '../../features/server/Config.jsx';
import Console from '../../features/server/Console.jsx';
import Databases from '../../features/server/Databases.jsx';
import Files from '../../features/server/Files.jsx';
import { History, LiveMeters } from '../../features/server/Resources.jsx';
import { useConsole } from '../../features/server/useConsole.js';
import { useAction, useGet, usePage } from '../../hooks/useApi.js';
import { api } from '../../services/api.js';
import { useAuth } from '../../stores/auth.js';
import { cores, cx, date, mb, rupiah } from '../../utils/format.js';
import { SERVER_STATUS } from '../../utils/labels.js';

const TABS = [['', 'Console'], ['files', 'File'], ['backups', 'Backup'], ['databases', 'Database'], ['resources', 'Resource'], ['software', 'Software'], ['startup', 'Startup'], ['activity', 'Aktivitas'], ['settings', 'Pengaturan']];

function Renew({ server, onClose }) {
  const nav = useNavigate();
  const plans = useGet(['plans'], '/plans');
  const [code, setCode] = useState('');
  const plan = plans.data?.find((p) => p.id === server.product?.id);
  const m = useAction(() => api.post('/billing/renew', { serverId: server.id, voucherCode: code }), { invalidate: [['billing']], onSuccess: (o) => nav(`/billing/orders/${o.number}`) });
  return <Modal title={`Perpanjang ${server.name}`} onClose={onClose}><form className="space-y-5" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>{plan ? <p className="flex items-baseline justify-between rounded-2xl bg-snow p-4"><span>{plan.name}, {plan.durationDays} hari</span><b className="text-xl tabular-nums">{rupiah(plan.price)}</b></p> : <p className="text-ink-2">Harga paket {server.product?.name} ditampilkan di halaman tagihan sebelum Anda membayar.</p>}<TextField label="Kode voucher (opsional)" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /><div className="flex justify-end"><Button type="submit" loading={m.isPending}>Lanjut ke pembayaran</Button></div></form></Modal>;
}
function ServerActivity({ id }) {
  const [page, setPage] = useState(1);
  const q = usePage(['server', id, 'activity'], `/servers/${id}/activity`, { page, perPage: 20 });
  return <Card><CardHead title="Aktivitas server" hint="Termasuk aksi dari console dan SFTP." /><Async q={q}>{({ rows, meta }) => <><ActivityList items={rows} showActor /><Pager meta={meta} onPage={setPage} /></>}</Async></Card>;
}
function StateNotice({ s, onRenew }) {
  if (s.lifecycle === 'suspended') return s.suspendReason === 'expired' ? <Notice tone="bad" title="Server dibekukan karena masa aktif berakhir" action={<Button size="sm" onClick={onRenew}>Perpanjang sekarang</Button>}>File Anda masih tersimpan{s.deleteAfter ? ` sampai ${date(s.deleteAfter)}` : ''}.</Notice> : <Notice tone="bad" title="Server dibekukan oleh admin">Hubungi dukungan NeuraCloud untuk informasi lebih lanjut.</Notice>;
  if (s.lifecycle === 'install_failed') return <Notice tone="bad" title="Software gagal dipasang" action={<Button size="sm" to={`/servers/${s.id}/software`}>Pasang ulang</Button>}>Pilih versi lain atau coba pasang ulang.</Notice>;
  const info = { installing: ['Software sedang dipasang', 'Output instalasi tampil di console. Spigot dapat memakan waktu hingga 15 menit.'], restoring: ['Backup sedang dipulihkan', 'Server dapat dipakai lagi setelah selesai.'], transferring: ['Server sedang dipindahkan ke node lain', 'Alamat server akan berubah. Kami kirim notifikasi setelah selesai.'], deleting: ['Server sedang dihapus', 'Halaman ini akan hilang setelah penghapusan selesai.'] }[s.lifecycle];
  if (info) return <Notice title={info[0]}>{info[1]}</Notice>;
  if (!s.node.online) return <Notice tone="bad" title={`Node ${s.node.name} sedang tidak dapat dihubungi`}>Tim kami sudah menerima peringatan. Data server Anda tidak berubah.</Notice>;
  return null;
}

function Detail({ s }) {
  const { tab = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const [kill, setKill] = useState(false);
  const user = useAuth((x) => x.user);
  const power = usePower(s.id);
  const renew = sp.get('renew') === '1';
  const setRenew = (v) => setSp((p) => { const n = new URLSearchParams(p); if (v) n.set('renew', '1'); else n.delete('renew'); return n; }, { replace: true });
  const live = !['suspended', 'deleting'].includes(s.lifecycle);
  const con = useConsole(s.id, live && (tab === '' || tab === 'resources'));
  // Status dari console lebih baru daripada hasil polling API.
  const server = s.lifecycle === 'active' && con.power && con.status === 'connected' ? { ...s, status: con.power } : s;
  useEffect(() => { document.title = `${s.name} | NeuraCloud`; return () => { document.title = 'NeuraCloud'; }; }, [s.name]);
  return (
    <>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-5">
        <div className="flex min-w-0 items-center gap-4"><ServerBlock status={server.status} className="size-14" /><div className="min-w-0"><h1 className="truncate text-2xl font-extrabold sm:text-3xl">{s.name}</h1><div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5"><Status map={SERVER_STATUS} value={server.status} />{s.address && <CopyValue value={s.address} />}</div></div></div>
        <PowerButtons server={server} onKill={() => setKill(true)} />
      </header>
      <nav aria-label="Bagian server" className="scroll-thin -mx-4 mb-5 flex gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">{TABS.map(([k, l]) => <Link key={k} to={`/servers/${s.id}${k && `/${k}`}`} aria-current={tab === k ? 'page' : undefined} className={cx('rounded-xl px-3.5 py-2 text-sm font-bold whitespace-nowrap', tab === k ? 'bg-white text-sky-deep shadow-clay' : 'text-ink-2 hover:bg-frost')}>{l}</Link>)}</nav>
      <div className="space-y-5">
        <StateNotice s={s} onRenew={() => setRenew(true)} />
        {tab === '' && <><Console con={con} server={server} /><div className="grid gap-5 lg:grid-cols-2"><LiveMeters server={s} stats={con.stats} /><Card><CardHead title="Informasi server" action={s.expiresAt && s.product && s.suspendReason !== 'admin' && <Button size="sm" variant="soft" onClick={() => setRenew(true)}>Perpanjang</Button>} /><dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm">{[['Paket', s.product?.name ?? '-'], ['Software', `${s.software.name} ${s.software.version} (Java ${s.software.java})`], ['Resource', `${mb(s.limits.memoryMb)} RAM, ${cores(s.limits.cpuPercent)}, ${mb(s.limits.diskMb)}`], ['Node', `${s.node.name}${s.node.location ? `, ${s.node.location}` : ''}`], ['IP dan port', s.ip ? `${s.ip}:${s.port}` : '-'], ['ID server', <CopyValue key="id" value={s.id} />], ['Dibuat', date(s.createdAt)], ['Berakhir', <Expiry key="exp" at={s.expiresAt} />]].map(([k, v]) => <div key={k} className="contents"><dt className="text-ink-3">{k}</dt><dd className="min-w-0 font-semibold">{v}</dd></div>)}</dl></Card></div></>}
        {tab === 'files' && <Files server={s} />}{tab === 'backups' && <Backups server={server} />}{tab === 'databases' && <Databases server={s} />}
        {tab === 'resources' && <><LiveMeters server={s} stats={con.stats} /><History server={s} /></>}
        {tab === 'software' && <Software server={server} />}{tab === 'startup' && <Startup server={s} />}{tab === 'activity' && <ServerActivity id={s.id} />}{tab === 'settings' && <ServerSettings key={s.name} server={s} />}
      </div>
      {kill && <Confirm title="Hentikan paksa server?" danger confirmLabel="Hentikan paksa" loading={power.isPending} onConfirm={() => power.mutate('kill', { onSettled: () => setKill(false) })} onClose={() => setKill(false)}>World yang belum tersimpan dapat hilang atau rusak. Pakai hanya bila tombol Matikan tidak merespons.</Confirm>}
      {renew && <Renew server={s} onClose={() => setRenew(false)} />}
      {user.role !== 'customer' && <p className="mt-6 text-sm"><Link className="link" to={`/admin/servers?search=${s.id}`}>Buka di panel admin</Link></p>}
    </>
  );
}
export default function ServerDetail() {
  const { id } = useParams();
  const q = useGet(['server', id, 'info'], `/servers/${id}`, undefined, { refetchInterval: 30_000 });
  return <Async q={q} skeleton={<div className="space-y-5"><Skeleton className="h-20" /><SkeletonRows rows={1} className="h-96" /></div>}>{(s) => <Detail key={s.id} s={s} />}</Async>;
}
