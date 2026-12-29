import { AlertTriangle, Check, CheckCircle2, ChevronLeft, ChevronRight, Copy, Eye, EyeOff, Info, Loader2, RotateCw, Search, X, XCircle } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { toast, useToasts } from '../stores/toast.js';
import { cx } from '../utils/format.js';

export const Spinner = ({ className = 'size-4' }) => <Loader2 className={cx('animate-spin', className)} aria-hidden />;

export function Button({ variant = 'primary', size, icon: Icon, loading, children, className, to, disabled, ...p }) {
  const cls = cx('btn', `btn-${variant}`, size && `btn-${size}`, className);
  const inner = <>{loading ? <Spinner /> : Icon && <Icon className="size-4 shrink-0" aria-hidden />}{children}</>;
  if (to) return <Link to={to} className={cls} {...p}>{inner}</Link>;
  if (p.href) return <a className={cls} {...p}>{inner}</a>;
  return <button type="button" className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...p}>{inner}</button>;
}
export const IconButton = ({ label, icon, variant = 'ghost', className, ...p }) => <Button variant={variant} icon={icon} aria-label={label} title={label} className={cx('btn-icon', className)} {...p} />;

export const Card = ({ className, as: As = 'section', pad = true, ...p }) => <As className={cx('surface', pad && 'p-5 sm:p-6', className)} {...p} />;
export function CardHead({ title, hint, action, className }) {
  return <div className={cx('mb-4 flex flex-wrap items-start justify-between gap-3', className)}><div><h2 className="text-lg font-bold">{title}</h2>{hint && <p className="mt-0.5 text-sm text-ink-3">{hint}</p>}</div>{action}</div>;
}
export function PageHead({ title, hint, children, back }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && <Link to={back.to} className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-ink-3 hover:text-sky"><ChevronLeft className="size-4" aria-hidden />{back.label}</Link>}
        <h1 className="text-[26px] font-extrabold sm:text-3xl">{title}</h1>
        {hint && <p className="mt-1.5 max-w-2xl text-ink-3">{hint}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

const TONE = { good: 'bg-good-bg text-good', warn: 'bg-warn-bg text-warn', bad: 'bg-bad-bg text-bad', info: 'bg-frost text-sky-deep', mute: 'bg-[#e9eef4] text-ink-2' };
export const Badge = ({ tone = 'mute', children, dot, pulse, className }) => (
  <span className={cx('inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[13px] font-semibold whitespace-nowrap', TONE[tone], className)}>{dot && <span className={cx('size-2 rounded-[3px] bg-current', pulse && 'animate-pulse')} aria-hidden />}{children}</span>
);
export function Status({ map, value }) {
  const [label, tone] = map[value] ?? [value, 'mute'];
  return <Badge tone={tone} dot pulse={tone === 'info'}>{label}</Badge>;
}

export function Field({ label, hint, error, children, className }) {
  const id = useId();
  const child = typeof children === 'function' ? children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error || hint ? `${id}-d` : undefined }) : children;
  return <div className={className}><label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label>{child}{(error || hint) && <p id={`${id}-d`} className={cx('mt-1.5 text-[13px]', error ? 'font-medium text-bad' : 'text-ink-3')}>{error || hint}</p>}</div>;
}
export const TextField = ({ label, hint, error, className, as: As = 'input', ...p }) => <Field {...{ label, hint, error, className }}>{(a) => <As className="input" {...a} {...p} />}</Field>;
export const SelectField = ({ options, ...p }) => <TextField as="select" {...p}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</TextField>;
export function PasswordField({ label, hint, error, ...p }) {
  const [show, setShow] = useState(false);
  return <Field {...{ label, hint, error }}>{(a) => <div className="relative"><input className="input pr-12" type={show ? 'text' : 'password'} {...a} {...p} /><button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Sembunyikan password' : 'Tampilkan password'} className="absolute inset-y-0 right-1 grid w-10 place-items-center text-ink-3 hover:text-ink">{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button></div>}</Field>;
}
export function Toggle({ checked, onChange, label, hint, disabled }) {
  return (
    <label className={cx('flex items-start justify-between gap-4', disabled ? 'opacity-60' : 'cursor-pointer')}>
      <span><span className="block font-semibold">{label}</span>{hint && <span className="block text-sm text-ink-3">{hint}</span>}</span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className="relative mt-0.5 h-7 w-12 shrink-0 rounded-full bg-[#c9d8e8] shadow-well transition-colors peer-checked:bg-sky peer-focus-visible:ring-3 peer-focus-visible:ring-azure/50 after:absolute after:top-1 after:left-1 after:size-5 after:rounded-full after:bg-white after:shadow-clay-sm after:transition-transform peer-checked:after:translate-x-5" />
    </label>
  );
}
export function Segmented({ value, onChange, options, label }) {
  return <div role="group" aria-label={label} className="inline-flex max-w-full gap-1 overflow-x-auto rounded-xl bg-frost p-1 shadow-well">{options.map(([v, l]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={cx('rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors', value === v ? 'bg-white text-sky-deep shadow-clay-sm' : 'text-ink-2 hover:text-ink')}>{l}</button>)}</div>;
}
export function SearchBox({ value, onChange, placeholder = 'Cari' }) {
  const [v, setV] = useState(value ?? '');
  const cb = useRef(onChange); cb.current = onChange;
  useEffect(() => { if (v === (value ?? '')) return; const t = setTimeout(() => cb.current(v), 350); return () => clearTimeout(t); }, [v, value]);
  return <div className="relative w-full sm:w-64"><Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden /><input type="search" className="input pl-10" aria-label={placeholder} placeholder={placeholder} value={v} onChange={(e) => setV(e.target.value)} /></div>;
}

export function Meter({ label, value, max, format, tone }) {
  const pct = max ? Math.min(100, (value / max) * 100) : 0;
  const color = tone ?? (pct > 90 ? 'bg-bad' : pct > 75 ? 'bg-sun' : 'bg-sky');
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm"><span className="font-semibold">{label}</span><span className="text-ink-3 tabular-nums">{format ? `${format(value)} dari ${format(max)}` : `${Math.round(pct)}%`}</span></div>
      <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} className="h-2.5 overflow-hidden rounded-full bg-frost shadow-well"><div className={cx('h-full rounded-full transition-[width] duration-500', color)} style={{ width: `${Math.max(pct, value > 0 ? 1.5 : 0)}%` }} /></div>
    </div>
  );
}

export const Skeleton = ({ className }) => <div className={cx('skeleton', className)} aria-hidden />;
export const SkeletonRows = ({ rows = 4, className = 'h-14' }) => <div role="status" aria-label="Memuat" className="space-y-3">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className={className} />)}</div>;
export function Empty({ icon: Icon, title, children, action }) {
  return <div className="flex flex-col items-center px-4 py-10 text-center">{Icon && <div className="mb-4 grid size-14 place-items-center rounded-2xl bg-frost text-sky shadow-clay-sm"><Icon className="size-6" aria-hidden /></div>}<p className="font-bold">{title}</p>{children && <p className="mt-1 max-w-md text-sm text-ink-3">{children}</p>}{action && <div className="mt-5">{action}</div>}</div>;
}
export function ErrorState({ error, retry }) {
  return <div role="alert" className="flex flex-col items-center px-4 py-10 text-center"><div className="mb-4 grid size-14 place-items-center rounded-2xl bg-bad-bg text-bad"><AlertTriangle className="size-6" aria-hidden /></div><p className="font-bold">Data tidak berhasil dimuat</p><p className="mt-1 max-w-md text-sm text-ink-3">{error?.message}</p>{retry && <Button variant="soft" icon={RotateCw} className="mt-5" onClick={() => retry()}>Muat ulang</Button>}</div>;
}
/** Membungkus state loading / error / data untuk hasil useQuery. */
export function Async({ q, skeleton, children }) {
  if (q.isPending) return skeleton ?? <SkeletonRows />;
  if (q.isError && q.data === undefined) return <ErrorState error={q.error} retry={q.refetch} />;
  return children(q.data);
}
export function Notice({ tone = 'info', title, children, action }) {
  const Icon = { info: Info, good: CheckCircle2, warn: AlertTriangle, bad: XCircle }[tone];
  return <div role={tone === 'bad' ? 'alert' : undefined} className={cx('flex flex-wrap items-start gap-3 rounded-2xl px-4 py-3.5', TONE[tone])}><Icon className="mt-0.5 size-5 shrink-0" aria-hidden /><div className="min-w-0 flex-1 basis-52 text-sm">{title && <p className="font-bold">{title}</p>}{children}</div>{action}</div>;
}

/** Tabel di desktop, daftar kartu di ponsel. columns: { label, cell, primary?, align? } */
export function DataTable({ columns, rows, rowKey, onRow, empty }) {
  if (!rows.length) return empty ?? <Empty title="Belum ada data" />;
  const open = (r) => (onRow ? { onClick: (e) => { if (!e.target.closest('a,button,input,label')) onRow(r); }, className: 'cursor-pointer' } : {});
  return (
    <>
      <div className="hidden overflow-x-auto scroll-thin md:block">
        <table className="w-full text-left text-sm">
          <thead><tr className="text-ink-3">{columns.map((c) => <th key={c.label} scope="col" className={cx('px-3 pb-3 font-semibold whitespace-nowrap first:pl-0 last:pr-0', c.align === 'right' && 'text-right')}>{c.label}</th>)}</tr></thead>
          <tbody>{rows.map((r) => { const o = open(r); return <tr key={rowKey(r)} onClick={o.onClick} className={cx('border-t border-line align-middle', o.className, onRow && 'hover:bg-snow')}>{columns.map((c) => <td key={c.label} className={cx('px-3 py-3.5 first:pl-0 last:pr-0', c.align === 'right' && 'text-right tabular-nums')}>{c.cell(r)}</td>)}</tr>; })}</tbody>
        </table>
      </div>
      <ul className="divide-y divide-line md:hidden">
        {rows.map((r) => { const o = open(r); return (
          <li key={rowKey(r)} onClick={o.onClick} className={cx('py-4 first:pt-0 last:pb-0', o.className)}>
            {columns.filter((c) => c.primary).map((c) => <div key={c.label} className="mb-2">{c.cell(r)}</div>)}
            <dl className="space-y-1.5 text-sm">{columns.filter((c) => !c.primary).map((c) => <div key={c.label} className="flex items-center justify-between gap-4"><dt className="shrink-0 text-ink-3">{c.label}</dt><dd className="min-w-0 text-right break-words">{c.cell(r)}</dd></div>)}</dl>
          </li>); })}
      </ul>
    </>
  );
}
export function Pager({ meta, onPage }) {
  if (!meta || meta.totalPages <= 1) return null;
  return <nav aria-label="Halaman" className="mt-5 flex items-center justify-between gap-3 text-sm text-ink-3"><span>Halaman {meta.page} dari {meta.totalPages} <span className="hidden sm:inline">({meta.total} data)</span></span><span className="flex gap-1"><IconButton label="Halaman sebelumnya" icon={ChevronLeft} variant="soft" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} /><IconButton label="Halaman berikutnya" icon={ChevronRight} variant="soft" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)} /></span></nav>;
}

export function Modal({ title, children, onClose, footer, wide, locked }) {
  const ref = useRef(null);
  const close = useRef(onClose); close.current = locked ? () => {} : onClose;
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement;
    const el = ref.current;
    (el.querySelector('[autofocus], input, select, textarea') ?? el).focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); }
      if (e.key !== 'Tab') return;
      const f = [...el.querySelectorAll('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')];
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev?.focus?.(); };
  }, []);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-night/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && close.current()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={cx('flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-float outline-none sm:rounded-3xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between gap-4 px-6 pt-5 pb-3"><h2 id={titleId} className="text-xl font-extrabold">{title}</h2><IconButton label="Tutup" icon={X} onClick={() => close.current()} disabled={locked} /></div>
        <div className="scroll-thin overflow-y-auto px-6 pb-6">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-snow px-6 py-4">{footer}</div>}
      </div>
    </div>, document.body);
}
export function Confirm({ title, children, confirmLabel, danger, loading, onConfirm, onClose, requireText }) {
  const [text, setText] = useState('');
  return (
    <Modal title={title} onClose={onClose} locked={loading} footer={<><Button variant="ghost" onClick={onClose} disabled={loading}>Batal</Button><Button variant={danger ? 'danger' : 'primary'} loading={loading} disabled={Boolean(requireText) && text !== requireText} onClick={() => onConfirm()}>{confirmLabel}</Button></>}>
      <div className="space-y-4 text-ink-2">{children}</div>
      {requireText && <div className="mt-4"><TextField label={`Ketik ${requireText} untuk melanjutkan`} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" /></div>}
    </Modal>
  );
}

export async function copyText(value) {
  try { await navigator.clipboard.writeText(value); toast.success('Disalin'); }
  catch { toast.error('Browser menolak akses clipboard', 'Pilih teksnya lalu salin manual.'); }
}
export function CopyValue({ value, className, mono = true }) {
  const [done, setDone] = useState(false);
  return <button type="button" onClick={(e) => { e.stopPropagation(); copyText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }} title="Salin" className={cx('group inline-flex max-w-full items-center gap-1.5 text-left hover:text-sky', mono && 'font-mono text-[13px]', className)}><span className="truncate">{value}</span>{done ? <Check className="size-3.5 shrink-0 text-good" /> : <Copy className="size-3.5 shrink-0 text-ink-3 group-hover:text-sky" />}<span className="sr-only">Salin</span></button>;
}

export function Toaster() {
  const { items, dismiss } = useToasts();
  const icon = { success: <CheckCircle2 className="size-5 text-good" />, error: <XCircle className="size-5 text-bad" />, info: <Info className="size-5 text-sky" /> };
  return <div aria-live="polite" className="no-print pointer-events-none fixed inset-x-4 bottom-24 z-[60] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-6 lg:bottom-6">{items.map((t) => <div key={t.id} className="glass pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl px-4 py-3 text-sm">{icon[t.level]}<div className="min-w-0 flex-1"><p className="font-bold">{t.title}</p>{t.body && <p className="text-ink-2">{t.body}</p>}</div><button type="button" onClick={() => dismiss(t.id)} aria-label="Tutup pemberitahuan" className="text-ink-3 hover:text-ink"><X className="size-4" /></button></div>)}</div>;
}
