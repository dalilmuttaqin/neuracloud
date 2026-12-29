import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PlanBlock, planSpecs } from '../../components/Plan.jsx';
import { SoftwarePicker } from '../../components/SoftwarePicker.jsx';
import { Async, Button, Card, CardHead, Empty, Notice, PageHead, Skeleton, TextField } from '../../components/ui.jsx';
import { fieldErrors, useAction, useGet } from '../../hooks/useApi.js';
import { api } from '../../services/api.js';
import { cx, rupiah } from '../../utils/format.js';

function Form({ plans, software }) {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const usable = software.filter((s) => s.versions.length);
  const [planId, setPlan] = useState(() => Number(plans.find((p) => String(p.id) === sp.get('plan') && p.available)?.id ?? plans.find((p) => p.isFeatured && p.available)?.id ?? plans.find((p) => p.available)?.id));
  const [soft, setSoft] = useState(() => { const s = usable.find((x) => x.slug === sp.get('software')) ?? usable[0]; return { software: s?.slug, version: s?.versions[0].version }; });
  const [name, setName] = useState('');
  const [eula, setEula] = useState(false);
  const [code, setCode] = useState('');
  const [voucher, setVoucher] = useState(null);
  const [errors, setErrors] = useState({});
  const plan = plans.find((p) => p.id === planId);
  useEffect(() => setVoucher(null), [planId]);
  const check = useAction(() => api.post('/orders/check-voucher', { code, productId: planId }), { onSuccess: setVoucher, onError: (e) => { setErrors((x) => ({ ...x, voucherCode: e.message })); return true; } });
  const create = useAction(() => api.post('/orders', { productId: planId, ...soft, serverName: name, voucherCode: voucher?.code, acceptEula: eula }), {
    invalidate: [['billing'], ['dashboard']],
    onSuccess: (o) => nav(`/billing/orders/${o.number}`),
    onError: (e) => { const f = fieldErrors(e); setErrors(f); return Object.keys(f).length > 0; },
  });
  if (!plan || !usable.length) return <Card><Empty title="Belum ada paket yang tersedia">Paket atau software sedang kosong. Coba lagi nanti atau hubungi dukungan.</Empty></Card>;
  return (
    <form className="grid items-start gap-5 lg:grid-cols-[1fr_320px]" onSubmit={(e) => { e.preventDefault(); setErrors({}); create.mutate(); }}>
      <div className="space-y-5">
        <Card><CardHead title="Paket" /><fieldset><legend className="sr-only">Pilih paket</legend><div className="grid gap-3 sm:grid-cols-2">{plans.map((p, i) => <label key={p.id} className={cx('relative flex cursor-pointer gap-3.5 rounded-2xl border-2 p-4 has-focus-visible:outline-3 has-focus-visible:outline-azure/60', !p.available && 'pointer-events-none opacity-50', planId === p.id ? 'border-sky bg-[#eef6ff]' : 'border-transparent bg-snow hover:bg-frost')}><input type="radio" name="plan" className="sr-only" checked={planId === p.id} disabled={!p.available} onChange={() => setPlan(p.id)} /><PlanBlock index={i} className="size-11" /><span className="min-w-0 flex-1"><span className="flex flex-wrap items-baseline justify-between gap-x-3"><b className="text-base">{p.name}</b><b className="tabular-nums">{p.available ? rupiah(p.price) : 'Stok habis'}</b></span><span className="mt-1 block text-[13px] leading-snug text-ink-3">{planSpecs(p).slice(0, 3).join(', ')}</span></span></label>)}</div></fieldset></Card>
        <Card><SoftwarePicker list={software} value={soft} onChange={setSoft} />{errors.version && <p className="mt-2 text-sm font-medium text-bad">{errors.version}</p>}</Card>
        <Card><TextField label="Nama server" hint="Bisa diganti kapan saja." placeholder="Contoh: Survival Nusantara" value={name} onChange={(e) => setName(e.target.value)} error={errors.serverName} maxLength={64} /></Card>
      </div>
      <Card className="lg:sticky lg:top-6"><CardHead title="Ringkasan" />
        <ul className="mb-5 space-y-2 text-sm">{planSpecs(plan).map((s) => <li key={s} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-good" aria-hidden />{s}</li>)}</ul>
        <div className="flex items-end gap-2"><TextField label="Kode voucher" className="flex-1" value={code} error={errors.voucherCode} onChange={(e) => { setCode(e.target.value.toUpperCase()); setVoucher(null); setErrors({ ...errors, voucherCode: undefined }); }} /><Button variant="soft" className={errors.voucherCode && 'mb-7'} disabled={!code.trim()} loading={check.isPending} onClick={() => check.mutate()}>Pakai</Button></div>
        <dl className="my-5 space-y-2 border-t border-line pt-4 text-sm"><div className="flex justify-between"><dt>{plan.name}, {plan.durationDays} hari</dt><dd className="tabular-nums">{rupiah(plan.price)}</dd></div>{voucher && <div className="flex justify-between text-good"><dt>Voucher {voucher.code}</dt><dd className="tabular-nums">-{rupiah(voucher.discount)}</dd></div>}<div className="flex items-baseline justify-between pt-2 text-base font-extrabold"><dt>Total</dt><dd className="text-xl tabular-nums">{rupiah(voucher?.total ?? plan.price)}</dd></div></dl>
        <label className="mb-4 flex cursor-pointer gap-3 text-sm"><input type="checkbox" className="mt-0.5 size-4.5 shrink-0 accent-sky" checked={eula} onChange={(e) => setEula(e.target.checked)} /><span>Saya menyetujui <a className="link" href="https://aka.ms/MinecraftEULA" target="_blank" rel="noreferrer">EULA Minecraft</a>.</span></label>
        <Button type="submit" className="w-full" loading={create.isPending} disabled={!eula || name.trim().length < 3}>Lanjut ke pembayaran</Button>
        {(name.trim().length < 3 || !eula) && <p className="mt-2 text-center text-[13px] text-ink-3">{name.trim().length < 3 ? 'Isi nama server untuk melanjutkan.' : 'Setujui EULA untuk melanjutkan.'}</p>}
        {create.isError && !Object.keys(errors).length && <div className="mt-3"><Notice tone="bad">{create.error.message}</Notice></div>}
      </Card>
    </form>
  );
}
export default function Order() {
  const plans = useGet(['plans'], '/plans'), software = useGet(['software'], '/software', undefined, { staleTime: 300_000 });
  return <><PageHead title="Buat server" hint="Server dipasang otomatis setelah pembayaran diterima." /><Async q={plans} skeleton={<Skeleton className="h-96" />}>{(p) => <Async q={software} skeleton={<Skeleton className="h-96" />}>{(s) => <Form plans={p} software={s} />}</Async>}</Async></>;
}
