import { Ban, CircleCheck, Pencil, Wallet } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Async, Badge, Button, Card, CardHead, Confirm, CopyValue, DataTable, Empty, Modal, PageHead, Pager, SearchBox, Segmented, SelectField, Status, TextField } from '../../components/ui.jsx';
import { fieldErrors, useAction, useFilters, useGet, usePage } from '../../hooks/useApi.js';
import { api } from '../../services/api.js';
import { useCan } from '../../stores/auth.js';
import { ago, date, newKey, rupiah } from '../../utils/format.js';
import { ROLE, SERVER_STATUS } from '../../utils/labels.js';

const UserStatus = ({ v }) => <Badge tone={v === 'active' ? 'good' : 'bad'} dot>{v === 'active' ? 'Aktif' : 'Ditangguhkan'}</Badge>;
export const Filters = ({ children }) => <div className="mb-5 flex flex-wrap items-end gap-3 [&_label]:sr-only">{children}</div>;
export const FilterSelect = ({ options, all, ...p }) => <div className="w-full sm:w-48"><SelectField options={[['', all], ...options]} {...p} /></div>;

export function Users() {
  const f = useFilters({ search: '', status: '', role: '' });
  const nav = useNavigate();
  const q = usePage(['admin', 'users'], '/admin/users', { page: f.page, perPage: 20, search: f.search, status: f.status, role: f.role });
  return <><PageHead title="Pengguna" /><Card><Filters><SearchBox value={f.search} onChange={(search) => f.set({ search })} placeholder="Cari nama atau email" /><FilterSelect label="Status" all="Semua status" value={f.status} onChange={(e) => f.set({ status: e.target.value })} options={[['active', 'Aktif'], ['suspended', 'Ditangguhkan']]} /><FilterSelect label="Role" all="Semua role" value={f.role} onChange={(e) => f.set({ role: e.target.value })} options={Object.entries(ROLE)} /></Filters>
    <Async q={q}>{({ rows, meta }) => <><DataTable rows={rows} rowKey={(u) => u.uuid} onRow={(u) => nav(`/admin/users/${u.uuid}`)} columns={[{ label: 'Pengguna', primary: true, cell: (u) => <span><b className="block">{u.name}</b><span className="text-ink-3">{u.email}</span></span> }, { label: 'Role', cell: (u) => ROLE[u.role] }, { label: 'Status', cell: (u) => <UserStatus v={u.status} /> }, { label: 'Server', align: 'right', cell: (u) => u.servers }, { label: 'Saldo', align: 'right', cell: (u) => rupiah(u.balance) }, { label: 'Terakhir masuk', cell: (u) => ago(u.lastLoginAt) }, { label: 'Terdaftar', cell: (u) => date(u.createdAt, 'date') }]} /><Pager meta={meta} onPage={(page) => f.set({ page })} /></>}</Async></Card></>;
}

function EditUser({ u, onClose }) {
  const canRole = useCan('settings.manage');
  const [f, setF] = useState({ name: u.name, email: u.email, phone: u.phone ?? '', role: u.role });
  const m = useAction(() => api.patch(`/admin/users/${u.uuid}`, { name: f.name, email: f.email, phone: f.phone || null, ...(canRole && { role: f.role }) }), { success: 'Pengguna disimpan', invalidate: [['admin', 'user', u.uuid], ['admin', 'users']], onSuccess: onClose });
  const e = fieldErrors(m.error), set = (k) => (x) => setF({ ...f, [k]: x.target.value });
  return <Modal title="Edit pengguna" onClose={onClose}><form className="space-y-4" onSubmit={(x) => { x.preventDefault(); m.mutate(); }}><TextField label="Nama" value={f.name} onChange={set('name')} error={e.name} /><TextField label="Email" type="email" value={f.email} onChange={set('email')} error={e.email} hint="Mengganti email membatalkan status verifikasi." /><TextField label="Telepon" value={f.phone} onChange={set('phone')} error={e.phone} />{canRole && <SelectField label="Role" value={f.role} onChange={set('role')} options={Object.entries(ROLE)} hint="Mengganti role mengeluarkan pengguna dari semua perangkat." />}<div className="flex justify-end"><Button type="submit" loading={m.isPending}>Simpan pengguna</Button></div></form></Modal>;
}
function AdjustBalance({ u, onClose }) {
  const [dir, setDir] = useState('in'), [amount, setAmount] = useState(''), [reason, setReason] = useState('');
  const key = useRef(newKey());
  const n = Number(amount.replace(/\D/g, '')), after = u.balance + (dir === 'in' ? n : -n);
  const m = useAction(() => api.post(`/admin/users/${u.uuid}/balance`, { delta: dir === 'in' ? n : -n, reason, idempotencyKey: key.current }), { success: 'Saldo disesuaikan', invalidate: [['admin', 'user', u.uuid], ['admin', 'users']], onSuccess: onClose });
  return <Modal title="Sesuaikan saldo" onClose={onClose} locked={m.isPending}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}><Segmented label="Arah" value={dir} onChange={setDir} options={[['in', 'Tambah saldo'], ['out', 'Kurangi saldo']]} /><TextField label="Nominal" inputMode="numeric" value={n ? n.toLocaleString('id-ID') : ''} onChange={(e) => setAmount(e.target.value)} error={after < 0 ? 'Saldo tidak boleh kurang dari nol.' : undefined} hint={`Saldo setelahnya ${rupiah(after)}`} /><TextField label="Alasan" value={reason} onChange={(e) => setReason(e.target.value)} hint="Tersimpan di audit log dan terlihat oleh customer." maxLength={200} /><div className="flex justify-end"><Button type="submit" loading={m.isPending} disabled={!n || after < 0 || reason.trim().length < 5}>{dir === 'in' ? 'Tambah' : 'Kurangi'} {rupiah(n)}</Button></div></form></Modal>;
}
export function UserDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const q = useGet(['admin', 'user', id], `/admin/users/${id}`);
  const [modal, setModal] = useState(null), [reason, setReason] = useState('');
  const [manage, balance] = [useCan('users.manage'), useCan('users.balance')];
  const status = useAction((s) => api.post(`/admin/users/${id}/status`, { status: s, reason }), { success: 'Status akun diperbarui', invalidate: [['admin', 'user', id], ['admin', 'users']], onSuccess: () => setModal(null) });
  return (
    <Async q={q}>{(u) => (
      <><PageHead title={u.name} hint={u.email} back={{ to: '/admin/users', label: 'Pengguna' }}>{manage && <Button variant="soft" icon={Pencil} onClick={() => setModal('edit')}>Edit</Button>}{balance && <Button variant="soft" icon={Wallet} onClick={() => setModal('balance')}>Sesuaikan saldo</Button>}{manage && (u.status === 'active' ? <Button variant="danger-soft" icon={Ban} onClick={() => setModal('suspend')}>Tangguhkan</Button> : <Button icon={CircleCheck} loading={status.isPending} onClick={() => status.mutate('active')}>Aktifkan</Button>)}</PageHead>
        <div className="space-y-5">
          <Card><dl className="grid grid-cols-2 gap-5 text-sm md:grid-cols-4">{[['Status', <UserStatus key="s" v={u.status} />], ['Role', ROLE[u.role]], ['Saldo', rupiah(u.balance)], ['Email', u.emailVerified ? 'Terverifikasi' : 'Belum diverifikasi'], ['Telepon', u.phone ?? '-'], ['Terdaftar', date(u.createdAt)], ['Terakhir masuk', date(u.lastLoginAt)], ['ID', <CopyValue key="i" value={u.uuid} />]].map(([k, v]) => <div key={k} className="min-w-0"><dt className="mb-1 text-ink-3">{k}</dt><dd className="font-bold">{v}</dd></div>)}</dl></Card>
          <Card><CardHead title="Server" /><DataTable rows={u.servers} rowKey={(s) => s.id} onRow={(s) => nav(`/admin/servers?search=${s.id}`)} empty={<Empty title="Pengguna ini belum memiliki server" />} columns={[{ label: 'Nama', primary: true, cell: (s) => <b>{s.name}</b> }, { label: 'Status', cell: (s) => <Status map={SERVER_STATUS} value={s.status} /> }, { label: 'Paket', cell: (s) => s.product?.name ?? '-' }, { label: 'Berakhir', cell: (s) => date(s.expiresAt, 'date') }]} /></Card>
          <div className="grid items-start gap-5 xl:grid-cols-2"><Card><CardHead title="Transaksi terakhir" /><DataTable rows={u.transactions} rowKey={(t) => t.number} empty={<Empty title="Belum ada transaksi" />} columns={[{ label: 'Keterangan', primary: true, cell: (t) => <span><b className="block">{t.description}</b>{t.orderNumber && <Link className="link font-mono text-xs" to={`/admin/orders/${t.orderNumber}`}>{t.orderNumber}</Link>}</span> }, { label: 'Tanggal', cell: (t) => date(t.createdAt) }, { label: 'Nominal', align: 'right', cell: (t) => `${t.direction === 'in' ? '+' : '-'}${rupiah(t.amount)}` }]} /></Card><Card><CardHead title="Mutasi saldo" /><DataTable rows={u.ledger} rowKey={(l) => l.id} empty={<Empty title="Belum ada mutasi" />} columns={[{ label: 'Alasan', primary: true, cell: (l) => <span><b className="block">{l.reason}</b>{l.actor && <span className="text-xs text-ink-3">oleh {l.actor}</span>}</span> }, { label: 'Tanggal', cell: (l) => date(l.createdAt) }, { label: 'Perubahan', align: 'right', cell: (l) => `${l.delta > 0 ? '+' : '-'}${rupiah(Math.abs(l.delta))}` }, { label: 'Saldo', align: 'right', cell: (l) => rupiah(l.balanceAfter) }]} /></Card></div>
        </div>
        {modal === 'edit' && <EditUser u={u} onClose={() => setModal(null)} />}{modal === 'balance' && <AdjustBalance u={u} onClose={() => setModal(null)} />}
        {modal === 'suspend' && <Confirm title={`Tangguhkan ${u.name}?`} danger confirmLabel="Tangguhkan akun" loading={status.isPending} onConfirm={() => status.mutate('suspended')} onClose={() => setModal(null)}><p>Pengguna langsung keluar dari semua perangkat dan tidak dapat masuk. Servernya tetap berjalan.</p><TextField label="Alasan (opsional)" value={reason} onChange={(e) => setReason(e.target.value)} /></Confirm>}
      </>)}</Async>
  );
}
