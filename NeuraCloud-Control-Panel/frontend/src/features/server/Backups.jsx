import { Archive, CalendarClock, Download, Lock, LockOpen, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Async, Badge, Button, Card, CardHead, Confirm, DataTable, Empty, IconButton, Modal, Notice, SelectField, Status, TextField, Toggle } from '../../components/ui.jsx';
import { useAction, useGet } from '../../hooks/useApi.js';
import { api } from '../../services/api.js';
import { bytes, date } from '../../utils/format.js';
import { BACKUP_STATUS } from '../../utils/labels.js';

const FREQ = [['every_6h', 'Setiap 6 jam'], ['every_12h', 'Setiap 12 jam'], ['daily', 'Setiap hari'], ['weekly', 'Setiap minggu']];
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function Schedule({ server, schedule, inv }) {
  const [f, setF] = useState(schedule ?? { frequency: 'daily', hour: 3, weekday: 0, retention: Math.min(3, server.limits.backups), isActive: false });
  const save = useAction(() => api.put(`/servers/${server.id}/backups/schedule`, { frequency: f.frequency, hour: Number(f.hour), weekday: Number(f.weekday), retention: Number(f.retention), isActive: f.isActive }), { success: 'Jadwal disimpan', invalidate: inv });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Card><CardHead title="Backup otomatis" hint={schedule?.isActive ? `Berikutnya ${date(schedule.nextRunAt)}` : 'Tidak aktif'} />
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}><Toggle label="Aktifkan jadwal" hint="Backup terjadwal terlama dihapus saat melewati retensi." checked={f.isActive} onChange={(isActive) => setF({ ...f, isActive })} />
        <div className="grid gap-4 sm:grid-cols-2"><SelectField label="Frekuensi" value={f.frequency} onChange={set('frequency')} options={FREQ} />{f.frequency === 'weekly' && <SelectField label="Hari" value={f.weekday} onChange={set('weekday')} options={DAYS.map((d, i) => [i, d])} />}<SelectField label={f.frequency.startsWith('every') ? 'Mulai dari jam (WIB)' : 'Jam (WIB)'} value={f.hour} onChange={set('hour')} options={Array.from({ length: 24 }, (_, i) => [i, `${String(i).padStart(2, '0')}.00`])} /><SelectField label="Simpan" value={f.retention} onChange={set('retention')} options={Array.from({ length: server.limits.backups }, (_, i) => [i + 1, `${i + 1} backup terakhir`])} /></div>
        <Button type="submit" variant="soft" loading={save.isPending}>Simpan jadwal</Button></form></Card>
  );
}

export default function Backups({ server }) {
  const id = server.id, inv = [['server', id]];
  const q = useGet(['server', id, 'backups'], `/servers/${id}/backups`, undefined, { refetchInterval: (x) => (x.state.data?.backups.some((b) => ['pending', 'processing'].includes(b.status)) ? 4000 : false) });
  const [modal, setModal] = useState(null);
  const [name, setName] = useState('');
  const close = () => setModal(null);
  const create = useAction(() => api.post(`/servers/${id}/backups`, { name }), { success: 'Backup dimulai', invalidate: inv, onSuccess: close });
  const restore = useAction((b) => api.post(`/servers/${id}/backups/${b.id}/restore`), { success: 'Pemulihan dimulai', invalidate: [...inv, ['servers']], onSuccess: close });
  const remove = useAction((b) => api.del(`/servers/${id}/backups/${b.id}`), { success: 'Backup dihapus', invalidate: inv, onSuccess: close });
  const lock = useAction((b) => api.patch(`/servers/${id}/backups/${b.id}`, { locked: !b.isLocked }), { invalidate: inv });
  const dl = useAction((b) => api.post(`/servers/${id}/backups/${b.id}/download`), { onSuccess: ({ url }) => { window.location.assign(url); } });
  if (!server.limits.backups) return <Card><Empty icon={Archive} title="Paket ini tidak menyertakan backup">Pilih paket yang lebih besar untuk menyimpan salinan server Anda.</Empty></Card>;
  return (
    <Async q={q}>{({ backups, quota, schedule }) => (
      <div className="space-y-5">
        <Card><CardHead title="Daftar backup" hint={`${quota.used} dari ${quota.limit} terpakai`} action={<Button icon={Plus} disabled={quota.used >= quota.limit || server.lifecycle !== 'active'} onClick={() => { setName(`Backup ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long' })}`); setModal({ t: 'create' }); }}>Buat backup</Button>} />
          {quota.used >= quota.limit && <div className="mb-4"><Notice tone="warn">Kuota backup penuh. Hapus backup lama untuk membuat yang baru.</Notice></div>}
          <DataTable rows={backups} rowKey={(b) => b.id} empty={<Empty icon={Archive} title="Belum ada backup">Buat backup sebelum memasang plugin atau mengganti versi.</Empty>} columns={[
            { label: 'Nama', primary: true, cell: (b) => <span><b>{b.name}</b>{b.source === 'scheduled' && <Badge className="ml-2"><CalendarClock className="size-3.5" aria-hidden />Otomatis</Badge>}{b.error && <span className="block text-sm text-bad">{b.error}</span>}</span> },
            { label: 'Status', cell: (b) => <Status map={BACKUP_STATUS} value={b.status} /> }, { label: 'Ukuran', cell: (b) => (b.sizeBytes ? bytes(b.sizeBytes) : '-') }, { label: 'Dibuat', cell: (b) => date(b.createdAt) },
            { label: 'Aksi', align: 'right', cell: (b) => <span className="inline-flex">{b.status === 'completed' && <><IconButton label="Unduh" icon={Download} onClick={() => dl.mutate(b)} /><IconButton label="Pulihkan" icon={RotateCcw} onClick={() => setModal({ t: 'restore', b })} /><IconButton label={b.isLocked ? 'Buka kunci' : 'Kunci agar tidak terhapus'} icon={b.isLocked ? Lock : LockOpen} onClick={() => lock.mutate(b)} /></>}{['completed', 'failed'].includes(b.status) && <IconButton label="Hapus" icon={Trash2} disabled={b.isLocked} className="hover:text-bad" onClick={() => setModal({ t: 'delete', b })} />}</span> },
          ]} /></Card>
        <Schedule key={schedule?.nextRunAt ?? 'baru'} server={server} schedule={schedule} inv={inv} />
        {modal?.t === 'create' && <Modal title="Buat backup" onClose={close}><form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="space-y-5"><TextField label="Nama backup" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} /><p className="text-sm text-ink-3">Server boleh tetap menyala. Untuk world yang paling konsisten, matikan server lebih dulu.</p><div className="flex justify-end"><Button type="submit" loading={create.isPending} disabled={!name.trim()}>Buat backup</Button></div></form></Modal>}
        {modal?.t === 'restore' && <Confirm title={`Pulihkan "${modal.b.name}"?`} danger confirmLabel="Pulihkan backup" loading={restore.isPending} onConfirm={() => restore.mutate(modal.b)} onClose={close}><p>Semua file server saat ini diganti dengan isi backup dari {date(modal.b.createdAt)}. Perubahan setelah tanggal itu hilang.</p>{server.status !== 'offline' && <Notice tone="warn">Matikan server terlebih dahulu.</Notice>}</Confirm>}
        {modal?.t === 'delete' && <Confirm title={`Hapus "${modal.b.name}"?`} danger confirmLabel="Hapus backup" loading={remove.isPending} onConfirm={() => remove.mutate(modal.b)} onClose={close}>Arsip ini dihapus permanen dari node.</Confirm>}
      </div>
    )}</Async>
  );
}
