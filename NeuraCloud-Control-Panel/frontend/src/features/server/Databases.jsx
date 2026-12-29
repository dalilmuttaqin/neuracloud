import { Database, Eye, KeyRound, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Async, Button, Card, CardHead, Confirm, CopyValue, DataTable, Empty, IconButton, Modal, Notice, SkeletonRows, TextField } from '../../components/ui.jsx';
import { useAction, useGet } from '../../hooks/useApi.js';
import { api } from '../../services/api.js';
import { date } from '../../utils/format.js';

function Credentials({ id, db, onClose }) {
  const q = useGet(['server', id, 'db', db.id], `/servers/${id}/databases/${db.id}`, undefined, { gcTime: 0, staleTime: 0 });
  const rotate = useAction(() => api.post(`/servers/${id}/databases/${db.id}/rotate`), { success: 'Password diganti', onSuccess: () => q.refetch() });
  return <Modal title="Data koneksi" onClose={onClose}><Async q={q} skeleton={<SkeletonRows className="h-8" />}>{(d) => <div className="space-y-5"><dl className="space-y-3">{[['Host', `${d.host}:${d.port}`], ['Database', d.name], ['Username', d.username], ['Password', d.password], ['JDBC', d.jdbc]].map(([k, v]) => <div key={k} className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-3 text-sm"><dt className="text-ink-3">{k}</dt><dd className="min-w-0"><CopyValue value={v} /></dd></div>)}</dl><Notice tone="warn" action={<Button size="sm" variant="soft" icon={KeyRound} loading={rotate.isPending} onClick={() => rotate.mutate()}>Ganti password</Button>}>Setelah diganti, perbarui juga konfigurasi plugin yang memakainya.</Notice></div>}</Async></Modal>;
}
export default function Databases({ server }) {
  const id = server.id, inv = [['server', id, 'databases']];
  const q = useGet(['server', id, 'databases'], `/servers/${id}/databases`);
  const [modal, setModal] = useState(null);
  const [name, setName] = useState('');
  const create = useAction(() => api.post(`/servers/${id}/databases`, { name }), { success: 'Database dibuat', invalidate: inv, onSuccess: (d) => { setName(''); setModal({ t: 'show', db: d }); } });
  const remove = useAction((d) => api.del(`/servers/${id}/databases/${d.id}`), { success: 'Database dihapus', invalidate: inv, onSuccess: () => setModal(null) });
  if (!server.limits.databases) return <Card><Empty icon={Database} title="Paket ini tidak menyertakan database">Pilih paket yang lebih besar untuk plugin yang memerlukan MySQL.</Empty></Card>;
  return (
    <Async q={q}>{({ databases, quota }) => (
      <Card><CardHead title="Database MySQL" hint={`${quota.used} dari ${quota.limit} terpakai`} action={<Button icon={Plus} disabled={quota.used >= quota.limit || server.lifecycle !== 'active'} onClick={() => setModal({ t: 'create' })}>Buat database</Button>} />
        <DataTable rows={databases} rowKey={(d) => d.id} empty={<Empty icon={Database} title="Belum ada database">Dipakai plugin seperti LuckPerms atau CoreProtect untuk menyimpan data.</Empty>} columns={[
          { label: 'Nama', primary: true, cell: (d) => <b className="font-mono text-[13px]">{d.name}</b> }, { label: 'Host', cell: (d) => <CopyValue value={`${d.host}:${d.port}`} /> }, { label: 'Username', cell: (d) => <CopyValue value={d.username} /> }, { label: 'Dibuat', cell: (d) => date(d.createdAt, 'date') },
          { label: 'Aksi', align: 'right', cell: (d) => <span className="inline-flex"><IconButton label="Lihat password" icon={Eye} onClick={() => setModal({ t: 'show', db: d })} /><IconButton label="Hapus" icon={Trash2} className="hover:text-bad" onClick={() => setModal({ t: 'delete', db: d })} /></span> },
        ]} />
        {modal?.t === 'create' && <Modal title="Buat database" onClose={() => setModal(null)}><form className="space-y-5" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}><TextField label="Nama" hint="Huruf kecil, angka, dan garis bawah. Awalan ID server ditambahkan otomatis." value={name} onChange={(e) => setName(e.target.value.toLowerCase())} maxLength={32} /><div className="flex justify-end"><Button type="submit" loading={create.isPending} disabled={!/^[a-z0-9_]+$/.test(name)}>Buat database</Button></div></form></Modal>}
        {modal?.t === 'show' && <Credentials id={id} db={modal.db} onClose={() => setModal(null)} />}
        {modal?.t === 'delete' && <Confirm title="Hapus database?" danger confirmLabel="Hapus database" requireText={modal.db.name} loading={remove.isPending} onConfirm={() => remove.mutate(modal.db)} onClose={() => setModal(null)}>Semua tabel di dalamnya hilang permanen. Plugin yang memakainya akan berhenti bekerja.</Confirm>}
      </Card>)}</Async>
  );
}
