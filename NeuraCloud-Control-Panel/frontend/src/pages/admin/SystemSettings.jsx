import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Async, Button, Card, CardHead, IconButton, Notice, PageHead, TextField, Toggle } from '../../components/ui.jsx';
import { useAction, useGet } from '../../hooks/useApi.js';
import { api } from '../../services/api.js';
import { rupiah } from '../../utils/format.js';

function Section({ name, title, hint, value, children, clean = (x) => x }) {
  const [f, setF] = useState(value);
  const m = useAction(() => api.put('/admin/settings', { [name]: clean(f) }), { success: 'Pengaturan disimpan', invalidate: [['admin', 'settings'], ['public-info']] });
  const text = (k, label, p = {}) => <TextField label={label} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...p} />;
  const toggle = (k, label, h) => <Toggle label={label} hint={h} checked={f[k]} onChange={(v) => setF({ ...f, [k]: v })} />;
  return <Card><CardHead title={title} hint={hint} /><form className="space-y-5" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>{children({ f, setF, text, toggle })}{m.isError && <Notice tone="bad">{m.error.message}</Notice>}<Button type="submit" variant="soft" loading={m.isPending}>Simpan</Button></form></Card>;
}
const n = { inputMode: 'numeric' };
export default function SystemSettings() {
  const q = useGet(['admin', 'settings'], '/admin/settings');
  return <><PageHead title="Pengaturan" /><Async q={q}>{(s) => <div className="max-w-3xl space-y-5">
    <Section name="expiration" title="Masa aktif server" hint="Server tidak pernah dihapus langsung saat masa aktif berakhir." value={{ ...s.expiration, warnDays: s.expiration.warnDays.join(', ') }} clean={(f) => ({ ...f, warnDays: String(f.warnDays).split(',').map((x) => Number(x.trim())).filter(Boolean) })}>{({ f, text, toggle }) => <><div className="grid gap-4 sm:grid-cols-3">{text('warnDays', 'Pengingat (hari sebelum)', { hint: 'Pisahkan dengan koma' })}{text('graceDays', 'Masa tenggang (hari)', { ...n, hint: 'Sebelum dibekukan' })}{text('retentionDays', 'Retensi (hari)', { ...n, hint: 'Setelah dibekukan' })}</div>{toggle('autoSuspend', 'Bekukan otomatis', 'Server dimatikan setelah masa tenggang habis.')}{toggle('autoDelete', 'Hapus otomatis setelah retensi', 'Customer diberi peringatan 3 hari sebelumnya. File dan backup hilang permanen.')}{f.autoDelete && <Notice tone="warn">Hanya server yang dibekukan setelah opsi ini aktif yang mendapat jadwal penghapusan.</Notice>}</>}</Section>
    <Section name="manualPayment" title="Transfer manual" hint="Customer mengunggah bukti, staf memverifikasi di halaman Pembayaran." value={s.manualPayment}>{({ f, setF, text, toggle }) => <>{toggle('enabled', 'Terima transfer manual')}<ul className="space-y-3">{f.accounts.map((a, i) => <li key={i} className="grid items-end gap-3 rounded-2xl bg-snow p-4 sm:grid-cols-[1fr_1.4fr_1.4fr_auto]">{[['bank', 'Bank'], ['number', 'Nomor rekening'], ['holder', 'Atas nama']].map(([k, l]) => <TextField key={k} label={l} value={a[k]} onChange={(e) => setF({ ...f, accounts: f.accounts.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)) })} />)}<IconButton label="Hapus rekening" icon={Trash2} onClick={() => setF({ ...f, accounts: f.accounts.filter((_, j) => j !== i) })} /></li>)}</ul><Button variant="ghost" icon={Plus} onClick={() => setF({ ...f, accounts: [...f.accounts, { bank: '', number: '', holder: '' }] })}>Tambah rekening</Button>{text('note', 'Catatan untuk customer')}</>}</Section>
    <Section name="billing" title="Tagihan" value={s.billing}>{({ f, text }) => <div className="grid gap-4 sm:grid-cols-3">{text('orderExpiryHours', 'Batas bayar (jam)', n)}{text('topupMin', 'Top up minimal', { ...n, hint: rupiah(f.topupMin) })}{text('topupMax', 'Top up maksimal', { ...n, hint: rupiah(f.topupMax) })}</div>}</Section>
    <Section name="support" title="Kontak dukungan" hint="Ditampilkan di landing page." value={s.support}>{({ text }) => <div className="grid gap-4 sm:grid-cols-3">{text('email', 'Email')}{text('whatsapp', 'WhatsApp', { placeholder: '62812...' })}{text('discord', 'Tautan Discord', { placeholder: 'https://discord.gg/...' })}</div>}</Section>
    <Section name="backups" title="Backup" value={s.backups}>{({ text }) => <div className="grid gap-4 sm:grid-cols-2">{text('maxRetention', 'Retensi terjadwal maksimal', n)}{text('stuckMinutes', 'Anggap gagal setelah (menit)', n)}</div>}</Section>
    <Section name="provisioning" title="Provisioning" value={s.provisioning}>{({ text }) => <div className="grid gap-4 sm:grid-cols-2">{text('installTimeoutMinutes', 'Batas waktu instalasi (menit)', { ...n, hint: 'Spigot dapat memakan waktu hingga 15 menit.' })}</div>}</Section>
    <Section name="registration" title="Pendaftaran" value={s.registration}>{({ toggle }) => toggle('enabled', 'Izinkan akun baru', 'Akun lama tetap dapat masuk.')}</Section>
  </div>}</Async></>;
}
