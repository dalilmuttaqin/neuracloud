import { Bell, CheckCheck, Monitor } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ActivityList } from '../../components/Activity.jsx';
import { Async, Badge, Button, Card, CardHead, Empty, PageHead, Pager, PasswordField, TextField, Toggle } from '../../components/ui.jsx';
import { fieldErrors, useAction, useFilters, useGet, usePage } from '../../hooks/useApi.js';
import { api } from '../../services/api.js';
import { useAuth } from '../../stores/auth.js';
import { ago, cx, date } from '../../utils/format.js';
import { VerifyBanner } from './Dashboard.jsx';

const DOT = { success: 'bg-good', error: 'bg-bad', warning: 'bg-sun', info: 'bg-azure' };
export function Notifications() {
  const f = useFilters();
  const nav = useNavigate();
  const q = usePage(['notifications'], '/notifications', { page: f.page, perPage: 20 });
  const read = useAction((ids) => api.post('/notifications/read', { ids }), { invalidate: [['notifications'], ['dashboard']] });
  const open = (n) => { if (!n.readAt) read.mutate([n.id]); if (n.link) nav(n.link); };
  return <><PageHead title="Notifikasi">{q.data?.meta.unread > 0 && <Button variant="soft" icon={CheckCheck} loading={read.isPending} onClick={() => read.mutate(undefined)}>Tandai semua dibaca</Button>}</PageHead><Card><Async q={q}>{({ rows, meta }) => (rows.length ? <><ul className="divide-y divide-line">{rows.map((n) => <li key={n.id}><button type="button" onClick={() => open(n)} className="flex w-full items-start gap-4 rounded-xl px-2 py-4 text-left hover:bg-snow"><span aria-hidden className={cx('mt-1.5 size-3 shrink-0 rounded-[4px]', n.readAt ? 'bg-line' : DOT[n.level])} /><span className="min-w-0 flex-1"><span className={cx('block', n.readAt ? 'font-semibold' : 'font-extrabold')}>{n.title}{!n.readAt && <span className="sr-only"> (belum dibaca)</span>}</span><span className="block text-sm text-ink-2">{n.body}</span></span><time dateTime={n.createdAt} title={date(n.createdAt)} className="shrink-0 text-sm text-ink-3">{ago(n.createdAt)}</time></button></li>)}</ul><Pager meta={meta} onPage={(page) => f.set({ page })} /></> : <Empty icon={Bell} title="Belum ada notifikasi">Kabar tentang server dan pembayaran akan muncul di sini.</Empty>)}</Async></Card></>;
}
export function Activity() {
  const f = useFilters();
  const q = usePage(['activity'], '/activity', { page: f.page, perPage: 25 });
  return <><PageHead title="Riwayat aktivitas" hint="Semua aksi yang dilakukan dari akun Anda." /><Card><Async q={q}>{({ rows, meta }) => <><ActivityList items={rows} /><Pager meta={meta} onPage={(page) => f.set({ page })} /></>}</Async></Card></>;
}

function Profile() {
  const { user, patchUser } = useAuth();
  const [f, setF] = useState({ name: user.name, phone: user.phone ?? '' });
  const m = useAction(() => api.put('/profile', f), { success: 'Profil disimpan', onSuccess: (u) => patchUser(u) });
  const e = fieldErrors(m.error);
  return <Card><CardHead title="Profil" /><form className="grid gap-4 sm:grid-cols-2" onSubmit={(ev) => { ev.preventDefault(); m.mutate(); }}><TextField label="Nama" value={f.name} error={e.name} onChange={(x) => setF({ ...f, name: x.target.value })} autoComplete="name" /><TextField label="Nomor telepon (opsional)" value={f.phone} error={e.phone} onChange={(x) => setF({ ...f, phone: x.target.value })} autoComplete="tel" inputMode="tel" /><TextField label="Email" value={user.email} disabled hint="Hubungi dukungan untuk mengganti email." /><div className="sm:col-span-2"><Button type="submit" loading={m.isPending}>Simpan profil</Button></div></form></Card>;
}
function Password() {
  const m = useAction((b) => api.put('/profile/password', b), { success: 'Password diganti' });
  const e = fieldErrors(m.error);
  return <Card><CardHead title="Ganti password" hint="Perangkat lain akan dikeluarkan. Password SFTP ikut berubah." /><form className="grid gap-4 sm:grid-cols-2" onSubmit={(ev) => { ev.preventDefault(); const form = ev.target; m.mutate(Object.fromEntries(new FormData(form)), { onSuccess: () => form.reset() }); }}><PasswordField label="Password saat ini" name="currentPassword" autoComplete="current-password" required error={e.currentPassword ?? (m.error?.code === 'INVALID_PASSWORD' ? m.error.message : undefined)} /><PasswordField label="Password baru" name="newPassword" autoComplete="new-password" required error={e.newPassword} hint="Minimal 10 karakter, huruf dan angka." /><div className="sm:col-span-2"><Button type="submit" loading={m.isPending}>Ganti password</Button></div></form></Card>;
}
function Prefs() {
  const { user, patchUser } = useAuth();
  const p = user.notificationPrefs;
  const m = useAction((b) => api.put('/profile/preferences', b), { success: 'Preferensi disimpan', onSuccess: (b) => patchUser({ notificationPrefs: b }) });
  return <Card><CardHead title="Email yang Anda terima" hint="Notifikasi di panel selalu aktif." /><div className="space-y-5">{[['emailServer', 'Status server', 'Server siap, backup gagal, dan server dipindahkan.'], ['emailBilling', 'Pembayaran', 'Pembayaran diterima, ditolak, atau direfund.'], ['emailExpiry', 'Pengingat masa aktif', 'Sebelum server berakhir dan dibekukan.']].map(([k, l, h]) => <Toggle key={k} label={l} hint={h} checked={p[k]} disabled={m.isPending} onChange={(v) => m.mutate({ ...p, [k]: v })} />)}</div></Card>;
}
function device(ua = '') {
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Perangkat tidak dikenal';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : null;
  return br ? `${br} di ${os}` : os;
}
function Sessions() {
  const q = useGet(['sessions'], '/auth/sessions');
  const one = useAction((id) => api.del(`/auth/sessions/${id}`), { success: 'Sesi dikeluarkan', invalidate: [['sessions']] });
  const all = useAction(() => api.del('/auth/sessions'), { success: 'Semua perangkat lain dikeluarkan', invalidate: [['sessions']] });
  return <Card><CardHead title="Keamanan akun" hint="Perangkat yang sedang masuk." action={q.data?.length > 1 && <Button variant="danger-soft" size="sm" loading={all.isPending} onClick={() => all.mutate()}>Keluarkan perangkat lain</Button>} /><Async q={q}>{(rows) => <ul className="divide-y divide-line">{rows.map((s) => <li key={s.id} className="flex items-center gap-4 py-3.5 first:pt-0 last:pb-0"><Monitor className="size-5 shrink-0 text-ink-3" aria-hidden /><span className="min-w-0 flex-1 text-sm"><b className="block">{device(s.userAgent)}</b><span className="text-ink-3">{s.ip}, aktif {ago(s.lastUsedAt)}</span></span>{s.current ? <Badge tone="good">Perangkat ini</Badge> : <Button size="sm" variant="ghost" onClick={() => one.mutate(s.id)}>Keluarkan</Button>}</li>)}</ul>}</Async></Card>;
}
export function Settings() {
  const logout = useAuth((s) => s.logout);
  return <><PageHead title="Pengaturan"><Button variant="ghost" className="lg:hidden" onClick={logout}>Keluar</Button></PageHead><div className="max-w-3xl space-y-5"><VerifyBanner /><Profile /><Password /><Sessions /><Prefs /></div></>;
}
