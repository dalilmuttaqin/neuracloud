import { ArrowDownLeft, ArrowUpRight, Banknote, CircleCheck, CreditCard, ExternalLink, FileText, Landmark, Printer, QrCode, Receipt, RefreshCw, Smartphone, Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Brand } from '../../components/Brand.jsx';
import { Async, Button, Card, CardHead, Confirm, CopyValue, DataTable, Empty, Field, Modal, Notice, PageHead, Pager, Segmented, Skeleton, Spinner, Status, TextField } from '../../components/ui.jsx';
import { useAction, useFilters, useGet, usePage } from '../../hooks/useApi.js';
import { api } from '../../services/api.js';
import { useAuth } from '../../stores/auth.js';
import { cx, date, newKey, rupiah } from '../../utils/format.js';
import { METHODS, ORDER_STATUS, PAYMENT_STATUS, PROVISION_STATUS, TX_TYPE } from '../../utils/labels.js';

const ICON = { balance: Wallet, qris: QrCode, ewallet: Smartphone, bank_transfer: Landmark, manual: Banknote };
function MethodPicker({ methods, value, onChange, balance, total }) {
  return <fieldset><legend className="mb-2 text-sm font-semibold">Metode pembayaran</legend><div className="space-y-2">{methods.map((m) => { const I = ICON[m.id] ?? CreditCard, short = m.id === 'balance' && balance < total; return <label key={m.id} className={cx('flex cursor-pointer items-center gap-3.5 rounded-2xl border-2 px-4 py-3 has-focus-visible:outline-3 has-focus-visible:outline-azure/60', short && 'pointer-events-none opacity-60', value === m.id ? 'border-sky bg-[#eef6ff]' : 'border-transparent bg-snow hover:bg-frost')}><input type="radio" name="method" className="sr-only" disabled={short} checked={value === m.id} onChange={() => onChange(m.id)} /><I className="size-5 shrink-0 text-sky" aria-hidden /><span className="min-w-0 flex-1"><b className="block">{m.label}</b><span className="block text-[13px] text-ink-3">{m.id === 'balance' ? `Saldo Anda ${rupiah(balance)}${short ? ', belum cukup' : ''}` : m.description}</span></span></label>; })}</div></fieldset>;
}
/** Gateway membuka halaman bayar sendiri; transfer manual memakai halaman detail pembayaran. */
const openPayment = (p, nav) => (p.checkoutUrl ? window.location.assign(p.checkoutUrl) : nav(`/billing/payments/${p.reference}`));

function TopUp({ onClose }) {
  const nav = useNavigate();
  const info = useGet(['public-info'], '/public-info', undefined, { staleTime: 300_000 });
  const methods = useGet(['billing', 'methods', 'topup'], '/billing/methods', { purpose: 'topup' });
  const [amount, setAmount] = useState(50_000);
  const [method, setMethod] = useState(null);
  const key = useRef(newKey());
  const pick = method ?? methods.data?.[0]?.id;
  const m = useAction(() => api.post('/billing/topup', { amount, method: pick, idempotencyKey: key.current }), { invalidate: [['billing']], onSuccess: (p) => openPayment(p, nav), onError: () => { key.current = newKey(); } });
  const { min = 0, max = Infinity } = info.data?.topup ?? {};
  const bad = amount < min || amount > max;
  return (
    <Modal title="Top up saldo" onClose={onClose}>
      <Async q={methods}>{(list) => (!list.length ? <Empty icon={Wallet} title="Top up belum tersedia">Metode pembayaran sedang disiapkan. Hubungi dukungan untuk menambah saldo.</Empty> : (
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <div className="flex flex-wrap gap-2">{[25_000, 50_000, 100_000, 200_000].map((n) => <button key={n} type="button" aria-pressed={amount === n} onClick={() => setAmount(n)} className={cx('rounded-xl px-3.5 py-2 text-sm font-bold tabular-nums', amount === n ? 'bg-sky text-white' : 'bg-frost text-sky-deep hover:bg-[#d6e8fa]')}>{rupiah(n)}</button>)}</div>
          <TextField label="Nominal" inputMode="numeric" value={amount ? amount.toLocaleString('id-ID') : ''} onChange={(e) => setAmount(Number(e.target.value.replace(/\D/g, '').slice(0, 10)))} hint={info.data && `Minimal ${rupiah(min)}, maksimal ${rupiah(max)}`} error={amount && bad ? `Nominal harus antara ${rupiah(min)} dan ${rupiah(max)}` : undefined} />
          <MethodPicker methods={list} value={pick} onChange={setMethod} balance={0} total={0} />
          <Button type="submit" className="w-full" loading={m.isPending} disabled={!amount || bad}>Bayar {rupiah(amount)}</Button>
        </form>))}</Async>
    </Modal>
  );
}

const TABS = [['orders', 'Order & invoice'], ['payments', 'Pembayaran'], ['transactions', 'Transaksi'], ['ledger', 'Mutasi saldo']];
const URLS = { orders: '/orders', payments: '/payments', transactions: '/billing/transactions', ledger: '/billing/ledger' };
export function Billing() {
  const f = useFilters({ tab: 'orders' });
  const nav = useNavigate();
  const tab = URLS[f.tab] ? f.tab : 'orders';
  const bal = useGet(['billing', 'balance'], '/billing/balance');
  const patch = useAuth((s) => s.patchUser);
  useEffect(() => { if (bal.data) patch({ balance: bal.data.balance }); }, [bal.data, patch]);
  const q = usePage(['billing', tab], URLS[tab], { page: f.page, perPage: 15 });
  const cols = {
    orders: [{ label: 'Order', primary: true, cell: (o) => <span><b className="block">{o.description}</b><span className="font-mono text-xs text-ink-3">{o.number}</span></span> }, { label: 'Status', cell: (o) => (o.status === 'paid' && o.provisioningStatus !== 'none' ? <Status map={PROVISION_STATUS} value={o.provisioningStatus} /> : <Status map={ORDER_STATUS} value={o.status} />) }, { label: 'Tanggal', cell: (o) => date(o.createdAt) }, { label: 'Total', align: 'right', cell: (o) => <b>{rupiah(o.total)}</b> }],
    payments: [{ label: 'Pembayaran', primary: true, cell: (p) => <span><b className="block">{p.purpose === 'topup' ? 'Top up saldo' : `Order ${p.orderNumber}`}</b><span className="font-mono text-xs text-ink-3">{p.reference}</span></span> }, { label: 'Metode', cell: (p) => METHODS[p.method] ?? p.method }, { label: 'Status', cell: (p) => <Status map={PAYMENT_STATUS} value={p.status} /> }, { label: 'Tanggal', cell: (p) => date(p.createdAt) }, { label: 'Nominal', align: 'right', cell: (p) => <b>{rupiah(p.amount)}</b> }],
    transactions: [{ label: 'Transaksi', primary: true, cell: (t) => <span className="flex items-center gap-3">{t.direction === 'in' ? <ArrowDownLeft className="size-4.5 shrink-0 text-good" aria-hidden /> : <ArrowUpRight className="size-4.5 shrink-0 text-ink-3" aria-hidden />}<span><b className="block">{t.description}</b><span className="font-mono text-xs text-ink-3">{t.number}</span></span></span> }, { label: 'Jenis', cell: (t) => TX_TYPE[t.type] }, { label: 'Metode', cell: (t) => METHODS[t.method] ?? '-' }, { label: 'Tanggal', cell: (t) => date(t.createdAt) }, { label: 'Nominal', align: 'right', cell: (t) => <b className={t.direction === 'in' ? 'text-good' : ''}>{t.direction === 'in' ? '+' : '-'}{rupiah(t.amount)}</b> }],
    ledger: [{ label: 'Keterangan', primary: true, cell: (l) => <b>{l.reason}</b> }, { label: 'Tanggal', cell: (l) => date(l.createdAt) }, { label: 'Perubahan', align: 'right', cell: (l) => <b className={l.delta > 0 ? 'text-good' : ''}>{l.delta > 0 ? '+' : '-'}{rupiah(Math.abs(l.delta))}</b> }, { label: 'Saldo akhir', align: 'right', cell: (l) => rupiah(l.balanceAfter) }],
  }[tab];
  const open = { orders: (o) => nav(`/billing/orders/${o.number}`), payments: (p) => nav(p.orderNumber ? `/billing/orders/${p.orderNumber}` : `/billing/payments/${p.reference}`) }[tab];
  return (
    <>
      <PageHead title="Tagihan" />
      <section className="hero-sky mb-5 flex flex-wrap items-end justify-between gap-5 rounded-[24px] p-6 text-white shadow-float sm:p-8"><div><p className="font-semibold">Saldo NeuraCloud</p><p className="mt-1 text-4xl font-extrabold tabular-nums sm:text-5xl">{bal.isPending ? <span className="opacity-60">Rp...</span> : rupiah(bal.data?.balance)}</p></div><Button variant="chrome" icon={Wallet} onClick={() => f.set({ topup: '1' })}>Top up saldo</Button></section>
      <Card><div className="mb-5"><Segmented label="Jenis riwayat" value={tab} onChange={(t) => f.set({ tab: t })} options={TABS} /></div>
        <Async q={q}>{({ rows, meta }) => <><DataTable columns={cols} rows={rows} rowKey={(r) => r.number ?? r.reference ?? r.id} onRow={open} empty={<Empty icon={Receipt} title="Belum ada riwayat">{tab === 'orders' ? 'Order server dan perpanjangan akan tampil di sini.' : 'Riwayat akan muncul setelah pembayaran pertama.'}</Empty>} /><Pager meta={meta} onPage={(page) => f.set({ page })} /></>}</Async></Card>
      {f.topup && <TopUp onClose={() => f.set({ topup: null })} />}
    </>
  );
}

function Pay({ order }) {
  const user = useAuth((s) => s.user);
  const nav = useNavigate();
  const q = useGet(['billing', 'methods', 'order'], '/billing/methods', { purpose: 'order' });
  const [method, setMethod] = useState(null);
  const pick = method ?? (user.balance >= order.total ? 'balance' : q.data?.find((m) => m.id !== 'balance')?.id);
  const m = useAction(() => api.post('/payments/create', { orderNumber: order.number, method: pick }), { invalidate: [['billing'], ['dashboard'], ['servers']], onSuccess: (p) => p.method !== 'balance' && openPayment(p, nav) });
  const cancel = useAction(() => api.post(`/orders/${order.number}/cancel`), { success: 'Order dibatalkan', invalidate: [['billing'], ['dashboard']] });
  const [ask, setAsk] = useState(false);
  return <Card className="no-print"><CardHead title="Bayar order" hint={`Sebelum ${date(order.expiresAt)}`} /><Async q={q}>{(list) => <div className="space-y-4"><MethodPicker methods={list} value={pick} onChange={setMethod} balance={user.balance} total={order.total} />{!pick && <Notice tone="warn" action={<Button size="sm" to="/billing?topup=1">Top up</Button>}>Saldo belum cukup dan metode lain belum tersedia.</Notice>}<Button className="w-full" disabled={!pick} loading={m.isPending} onClick={() => m.mutate()}>Bayar {rupiah(order.total)}</Button><Button variant="ghost" className="w-full" onClick={() => setAsk(true)}>Batalkan order</Button></div>}</Async>{ask && <Confirm title="Batalkan order?" danger confirmLabel="Batalkan order" loading={cancel.isPending} onConfirm={() => cancel.mutate(undefined, { onSettled: () => setAsk(false) })} onClose={() => setAsk(false)}>Voucher yang dipakai akan dikembalikan ke kuotanya.</Confirm>}</Card>;
}
const STEPS = ['Pembayaran diterima', 'Node dipilih', 'Software dipasang', 'Server siap'];
function Progress({ order }) {
  const at = { queued: 1, provisioning: 1, installing: 2, completed: 4, failed: 2 }[order.provisioningStatus] ?? 0;
  return <Card className="no-print"><CardHead title="Penyiapan server" /><ol className="space-y-4">{STEPS.map((s, i) => <li key={s} className="flex items-center gap-3 font-semibold">{i < at ? <CircleCheck className="size-6 text-good" aria-label="Selesai" /> : i === at && order.provisioningStatus !== 'failed' ? <Spinner className="size-6 text-sky" /> : <span className="size-6 rounded-full border-2 border-line" />}<span className={i > at ? 'text-ink-3' : ''}>{s}</span></li>)}</ol>{order.provisioningStatus === 'failed' && <div className="mt-5"><Notice tone="warn" title="Penyiapan mengalami kendala">Pembayaran Anda aman. Tim kami sudah menerima laporan dan akan melanjutkannya atau mengembalikan dana Anda.</Notice></div>}{order.serverId && order.provisioningStatus !== 'failed' && <Button to={`/servers/${order.serverId}`} variant={order.provisioningStatus === 'completed' ? 'primary' : 'soft'} className="mt-6 w-full">{order.provisioningStatus === 'completed' ? 'Buka server' : 'Lihat proses di console'}</Button>}</Card>;
}
export function OrderPage() {
  const { number } = useParams();
  const q = useGet(['billing', 'order', number], `/orders/${number}`, undefined, { refetchInterval: (x) => (['pending', 'paid'].includes(x.state.data?.status) ? 5000 : false) });
  return (
    <><div className="no-print"><PageHead title="Detail order" back={{ to: '/billing', label: 'Tagihan' }}><Button variant="soft" icon={Printer} onClick={() => window.print()}>Cetak invoice</Button></PageHead></div>
      <Async q={q} skeleton={<Skeleton className="h-96" />}>{(o) => (
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_360px]">
          <Card className="sm:p-9"><div className="flex flex-wrap items-start justify-between gap-5"><Brand /><div className="text-right"><p className="text-xl font-extrabold">Invoice</p><p className="font-mono text-sm">{o.number}</p></div></div>
            <dl className="mt-8 grid gap-5 text-sm sm:grid-cols-3"><div><dt className="text-ink-3">Ditagihkan kepada</dt><dd className="font-bold">{o.billedTo.name}</dd><dd className="break-all">{o.billedTo.email}</dd></div><div><dt className="text-ink-3">Tanggal</dt><dd className="font-bold">{date(o.createdAt)}</dd></div><div><dt className="mb-1 text-ink-3">Status</dt><dd><Status map={ORDER_STATUS} value={o.status} /></dd></div></dl>
            <table className="mt-8 w-full text-sm"><thead><tr className="border-b-2 border-line text-left text-ink-3"><th scope="col" className="pb-2 font-semibold">Deskripsi</th><th scope="col" className="pb-2 text-right font-semibold">Harga</th></tr></thead><tbody><tr className="border-b border-line"><td className="py-4"><b>{o.description}</b>{o.config.serverName && <span className="block text-ink-3">Nama server: {o.config.serverName}</span>}</td><td className="py-4 text-right tabular-nums">{rupiah(o.subtotal)}</td></tr></tbody><tfoot>{o.discount > 0 && <tr><td className="pt-4 text-right">Diskon {o.voucherCode}</td><td className="pt-4 text-right tabular-nums">-{rupiah(o.discount)}</td></tr>}<tr><td className="pt-4 text-right font-bold">Total</td><td className="pt-4 text-right text-2xl font-extrabold tabular-nums">{rupiah(o.total)}</td></tr></tfoot></table>
            {o.payments.length > 0 && <div className="mt-9"><h2 className="mb-2 font-bold">Pembayaran</h2><ul className="divide-y divide-line text-sm">{o.payments.map((p) => <li key={p.reference} className="flex flex-wrap items-center justify-between gap-2 py-2.5"><Link className="link font-mono" to={`/billing/payments/${p.reference}`}>{p.reference}</Link><span>{METHODS[p.method]}</span><span>{date(p.paidAt ?? p.createdAt)}</span><Status map={PAYMENT_STATUS} value={p.status} /></li>)}</ul></div>}</Card>
          {o.status === 'pending' && o.payments.some((p) => p.status === 'review') ? <Card className="no-print"><Empty icon={Receipt} title="Bukti transfer sedang diperiksa" action={<Button variant="soft" to={`/billing/payments/${o.payments.find((p) => p.status === 'review').reference}`}>Lihat pembayaran</Button>}>Server disiapkan otomatis setelah admin menyetujui pembayaran Anda.</Empty></Card> : o.status === 'pending' ? <Pay order={o} /> : o.type === 'new' && ['paid', 'completed'].includes(o.status) ? <Progress order={o} /> : <Card className="no-print"><Empty icon={FileText} title={ORDER_STATUS[o.status]?.[0]} action={o.serverId && <Button to={`/servers/${o.serverId}`}>Buka server</Button>}>{o.status === 'completed' ? 'Masa aktif server sudah diperpanjang.' : o.status === 'refunded' ? 'Dana sudah dikembalikan.' : 'Order ini sudah ditutup. Buat order baru untuk melanjutkan.'}</Empty></Card>}
        </div>)}</Async></>
  );
}

const readImage = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(file); });
function Proof({ p }) {
  const [name, setName] = useState(p.proof?.senderName ?? ''), [file, setFile] = useState(null), [err, setErr] = useState(null);
  const m = useAction(async () => api.post(`/payments/${p.reference}/proof`, { senderName: name, image: file ? await readImage(file) : undefined }), { success: 'Bukti terkirim', invalidate: [['billing']] });
  const pick = (f) => { if (!f) return; if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return setErr('Pilih gambar JPG, PNG, atau WebP.'); if (f.size > 3 * 1024 * 1024) return setErr('Ukuran gambar maksimal 3 MB.'); setErr(null); return setFile(f); };
  return <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}><TextField label="Nama pengirim" hint="Sesuai nama di rekening Anda." value={name} onChange={(e) => setName(e.target.value)} /><Field label="Bukti transfer" error={err} hint="JPG, PNG, atau WebP. Maksimal 3 MB.">{(a) => <input type="file" accept="image/jpeg,image/png,image/webp" className="input file:mr-3 file:rounded-lg file:border-0 file:bg-frost file:px-3 file:py-1 file:font-semibold file:text-sky-deep" {...a} onChange={(e) => pick(e.target.files[0])} />}</Field><Button type="submit" loading={m.isPending} disabled={name.trim().length < 2 || (!file && !p.proof?.hasFile)}>{p.status === 'review' ? 'Perbarui bukti' : 'Kirim bukti transfer'}</Button></form>;
}
export function PaymentPage() {
  const { reference } = useParams();
  const q = useGet(['billing', 'payment', reference], `/payments/${reference}`);
  const check = useAction(() => api.post(`/payments/${reference}/refresh`), { invalidate: [['billing'], ['dashboard'], ['servers']] });
  const pending = q.data?.status === 'pending' && q.data.checkoutUrl;
  const run = check.mutate;
  useEffect(() => { if (!pending) return undefined; const t = setInterval(() => run(), 12_000); return () => clearInterval(t); }, [pending, run]);
  return (
    <><PageHead title="Pembayaran" back={{ to: '/billing?tab=payments', label: 'Tagihan' }} />
      <Async q={q} skeleton={<Skeleton className="h-80" />}>{(p) => (
        <div className="grid items-start gap-5 lg:grid-cols-[360px_1fr]">
          <Card><p className="text-sm text-ink-3">{p.purpose === 'topup' ? 'Top up saldo' : `Order ${p.orderNumber}`}</p><p className="mt-1 text-4xl font-extrabold tabular-nums">{rupiah(p.amount)}</p><div className="mt-4"><Status map={PAYMENT_STATUS} value={p.status} /></div><dl className="mt-6 space-y-2.5 text-sm">{[['Referensi', <CopyValue key="r" value={p.reference} />], ['Metode', METHODS[p.method]], ['Dibuat', date(p.createdAt)], p.paidAt ? ['Dibayar', date(p.paidAt)] : ['Batas waktu', date(p.expiresAt)]].map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-ink-3">{k}</dt><dd className="text-right font-semibold">{v}</dd></div>)}</dl></Card>
          <Card>
            {pending && <><CardHead title="Selesaikan di halaman pembayaran" hint="Status diperbarui otomatis setelah pembayaran diterima." /><div className="flex flex-wrap gap-2"><Button href={p.checkoutUrl}><ExternalLink className="size-4" aria-hidden />Buka halaman pembayaran</Button><Button variant="soft" icon={RefreshCw} loading={check.isPending} onClick={() => check.mutate()}>Cek status</Button></div></>}
            {p.provider === 'manual' && ['pending', 'review'].includes(p.status) && <><CardHead title={p.status === 'review' ? 'Bukti sedang diperiksa' : 'Transfer ke salah satu rekening'} hint={p.status === 'review' ? 'Kami kirim notifikasi setelah admin memverifikasi.' : p.instructions?.note} />{p.status === 'pending' && <ul className="mb-6 grid gap-3 sm:grid-cols-2">{p.instructions?.accounts.map((a) => <li key={a.bank + a.number} className="rounded-2xl bg-snow p-4"><b>{a.bank}</b><span className="mt-1 block"><CopyValue value={a.number} className="text-lg font-bold" /></span><span className="text-sm text-ink-3">a.n. {a.holder}</span></li>)}</ul>}<Proof key={p.status} p={p} /></>}
            {p.status === 'paid' && <Empty icon={CircleCheck} title="Pembayaran diterima" action={<Button to={p.orderNumber ? `/billing/orders/${p.orderNumber}` : '/billing'}>{p.orderNumber ? 'Lihat order' : 'Lihat saldo'}</Button>} />}
            {['failed', 'expired', 'cancelled', 'refunded'].includes(p.status) && <Empty icon={Receipt} title={`Pembayaran ${PAYMENT_STATUS[p.status][0].toLowerCase()}`} action={<Button to={p.orderNumber ? `/billing/orders/${p.orderNumber}` : '/billing?topup=1'}>{p.orderNumber ? 'Kembali ke order' : 'Top up lagi'}</Button>}>{p.note}</Empty>}
          </Card>
        </div>)}</Async></>
  );
}
