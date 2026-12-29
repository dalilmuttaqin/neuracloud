import { Database, HardDrive, Pencil, Plug, Plus, Terminal, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Async, Badge, Button, Card, CardHead, Confirm, CopyValue, DataTable, Empty, IconButton, Meter, Modal, Notice, PageHead, SelectField, Status, TextField, Toggle } from '../../components/ui.jsx';
import { fieldErrors, useAction, useGet } from '../../hooks/useApi.js';
import { api } from '../../services/api.js';
import { useCan } from '../../stores/auth.js';
import { ago, cores, mb, number } from '../../utils/format.js';
import { HEALTH } from '../../utils/labels.js';

const BLANK = { name: '', location: '', fqdn: '', scheme: 'https', daemonPort: 8080, sftpPort: 2022, memoryMb: 16384, diskMb: 204800, cpuPercent: 800, memoryOverallocate: 0, diskOverallocate: 0, cpuOverallocate: 100, isActive: true, isMaintenance: false };
function NodeForm({ node, onClose }) {
  const nav = useNavigate();
  const [f, setF] = useState(() => Object.fromEntries(Object.keys(BLANK).map((k) => [k, node?.[k] ?? BLANK[k]])));
  const m = useAction(() => (node ? api.put(`/admin/nodes/${node.id}`, f) : api.post('/admin/nodes', f)), { success: node ? 'Node disimpan' : 'Node ditambahkan', invalidate: [['admin', 'nodes'], ['admin', 'node']], onSuccess: (n) => { onClose(); if (!node) nav(`/admin/nodes/${n.id}`); } });
  const e = fieldErrors(m.error);
  const t = (k, label, p = {}) => <TextField label={label} value={f[k]} error={e[k]} onChange={(x) => setF({ ...f, [k]: x.target.value })} {...p} />;
  const n = { inputMode: 'numeric' };
  return <Modal title={node ? `Edit ${node.name}` : 'Tambah node'} onClose={onClose} wide><form className="grid gap-4 sm:grid-cols-2" onSubmit={(x) => { x.preventDefault(); m.mutate(); }}>{t('name', 'Nama')}{t('location', 'Lokasi', { hint: 'Terlihat oleh customer, misalnya Jakarta.' })}{t('fqdn', 'Domain atau IP', { hint: 'Contoh: jkt1.neuracloud.web.id' })}<SelectField label="Protokol daemon" value={f.scheme} onChange={(x) => setF({ ...f, scheme: x.target.value })} options={[['https', 'HTTPS (butuh domain dan sertifikat)'], ['http', 'HTTP (hanya jaringan privat)']]} />{t('daemonPort', 'Port daemon', n)}{t('sftpPort', 'Port SFTP', n)}{t('memoryMb', 'RAM untuk server (MB)', { ...n, hint: 'Sisakan 1-2 GB untuk sistem operasi.' })}{t('memoryOverallocate', 'Overalokasi RAM (%)', n)}{t('diskMb', 'Storage (MB)', n)}{t('diskOverallocate', 'Overalokasi storage (%)', n)}{t('cpuPercent', 'CPU (%)', { ...n, hint: '100% sama dengan satu core.' })}{t('cpuOverallocate', 'Overalokasi CPU (%)', n)}<div className="space-y-4 sm:col-span-2"><Toggle label="Aktif" hint="Node nonaktif tidak dipantau dan tidak menerima server." checked={f.isActive} onChange={(v) => setF({ ...f, isActive: v })} /><Toggle label="Mode pemeliharaan" hint="Server lama tetap berjalan, server baru dialihkan ke node lain." checked={f.isMaintenance} onChange={(v) => setF({ ...f, isMaintenance: v })} /></div><div className="flex justify-end sm:col-span-2"><Button type="submit" loading={m.isPending}>{node ? 'Simpan node' : 'Tambah node'}</Button></div></form></Modal>;
}
const Cap = ({ n }) => <div className="grid gap-5 sm:grid-cols-3"><Meter label="RAM dialokasikan" value={n.used.memoryMb} max={n.capacity.memoryMb} format={mb} /><Meter label="Storage dialokasikan" value={n.used.diskMb} max={n.capacity.diskMb} format={mb} /><Meter label="CPU dialokasikan" value={n.used.cpuPercent} max={n.capacity.cpuPercent} format={cores} /></div>;

function DbHosts() {
  const manage = useCan('nodes.manage');
  const q = useGet(['admin', 'dbhosts'], '/admin/database-hosts');
  const [open, setOpen] = useState(false), [del, setDel] = useState(null);
  const inv = [['admin', 'dbhosts']];
  const add = useAction((b) => api.post('/admin/database-hosts', b), { success: 'Host database ditambahkan', invalidate: inv, onSuccess: () => setOpen(false) });
  const rm = useAction((id) => api.del(`/admin/database-hosts/${id}`), { success: 'Host database dihapus', invalidate: inv, onSuccess: () => setDel(null) });
  const e = fieldErrors(add.error);
  return <Card className="mt-5"><CardHead title="Host database" hint="Server MySQL tempat database milik customer dibuat." action={manage && <Button variant="soft" icon={Plus} onClick={() => setOpen(true)}>Tambah host</Button>} /><Async q={q}>{(rows) => <DataTable rows={rows} rowKey={(h) => h.id} empty={<Empty icon={Database} title="Belum ada host database">Fitur database customer aktif setelah satu host ditambahkan.</Empty>} columns={[{ label: 'Nama', primary: true, cell: (h) => <b>{h.name}</b> }, { label: 'Alamat backend', cell: (h) => `${h.host}:${h.port}` }, { label: 'Alamat customer', cell: (h) => h.publicHost }, { label: 'Database', align: 'right', cell: (h) => h.databases }, { label: 'Aksi', align: 'right', cell: (h) => manage && <IconButton label="Hapus host" icon={Trash2} disabled={h.databases > 0} onClick={() => setDel(h)} /> }]} />}</Async>
    {open && <Modal title="Tambah host database" onClose={() => setOpen(false)}><form className="grid gap-4 sm:grid-cols-2" onSubmit={(x) => { x.preventDefault(); add.mutate(Object.fromEntries(new FormData(x.target))); }}><TextField label="Nama" name="name" error={e.name} /><TextField label="Port" name="port" defaultValue="3306" error={e.port} /><TextField label="Host untuk backend" name="host" placeholder="127.0.0.1" error={e.host} /><TextField label="Host untuk customer" name="publicHost" placeholder="db.neuracloud.web.id" error={e.publicHost} /><TextField label="Username" name="username" autoComplete="off" error={e.username} /><TextField label="Password" name="password" type="password" autoComplete="new-password" error={e.password} /><p className="text-sm text-ink-3 sm:col-span-2">Akun ini memerlukan hak CREATE USER dan GRANT OPTION. Jangan memakai akun root.</p><div className="flex justify-end sm:col-span-2"><Button type="submit" loading={add.isPending}>Uji dan tambahkan</Button></div></form></Modal>}
    {del && <Confirm title={`Hapus ${del.name}?`} danger confirmLabel="Hapus host" loading={rm.isPending} onConfirm={() => rm.mutate(del.id)} onClose={() => setDel(null)}>Panel berhenti memakai host ini. Server MySQL-nya tidak diubah.</Confirm>}</Card>;
}
export function Nodes() {
  const manage = useCan('nodes.manage');
  const q = useGet(['admin', 'nodes'], '/admin/nodes', undefined, { refetchInterval: 20_000 });
  const [open, setOpen] = useState(false);
  return <><PageHead title="Node" hint="Mesin yang menjalankan server customer lewat Wings.">{manage && <Button icon={Plus} onClick={() => setOpen(true)}>Tambah node</Button>}</PageHead><Async q={q}>{(rows) => (rows.length ? <div className="space-y-5">{rows.map((n) => <Card key={n.id}><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><Link to={`/admin/nodes/${n.id}`} className="text-xl font-extrabold hover:text-sky">{n.name}</Link><p className="text-sm text-ink-3">{n.fqdn}{n.location && `, ${n.location}`}</p></div><span className="flex flex-wrap gap-2">{n.isMaintenance && <Badge tone="warn">Pemeliharaan</Badge>}{!n.isActive && <Badge>Nonaktif</Badge>}<Status map={HEALTH} value={n.health} /></span></div><Cap n={n} /><p className="mt-4 text-sm text-ink-3">{n.servers} server, {n.allocations.free} dari {n.allocations.total} port bebas{n.system && `, Wings ${n.system.version}`}</p></Card>)}</div> : <Card><Empty icon={HardDrive} title="Belum ada node" action={manage && <Button icon={Plus} onClick={() => setOpen(true)}>Tambah node</Button>}>Tambahkan VPS yang akan menjalankan server Minecraft, lalu pasang Wings dengan satu perintah.</Empty></Card>)}</Async><DbHosts />{open && <NodeForm onClose={() => setOpen(false)} />}</>;
}

export function NodeDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const manage = useCan('nodes.manage');
  const q = useGet(['admin', 'node', id], `/admin/nodes/${id}`, undefined, { refetchInterval: 20_000 });
  const [modal, setModal] = useState(null), [enroll, setEnroll] = useState(null), [sel, setSel] = useState(new Set());
  const inv = [['admin', 'node', id], ['admin', 'nodes']];
  const test = useAction(() => api.post(`/admin/nodes/${id}/test`), { invalidate: inv, success: (n) => (n.health === 'online' ? 'Node terhubung' : 'Node belum dapat dihubungi') });
  const mk = useAction(() => api.post(`/admin/nodes/${id}/enroll`), { onSuccess: setEnroll });
  const add = useAction((b) => api.post(`/admin/nodes/${id}/allocations`, b), { invalidate: inv, success: (r) => `${r.added} port ditambahkan${r.skipped ? `, ${r.skipped} sudah ada` : ''}`, onSuccess: () => setModal(null) });
  const rmPorts = useAction(() => api.del(`/admin/nodes/${id}/allocations`, { ids: [...sel] }), { invalidate: inv, success: (r) => `${r.removed} port dihapus`, onSuccess: () => setSel(new Set()) });
  const remove = useAction(() => api.del(`/admin/nodes/${id}`), { success: 'Node dihapus', invalidate: [['admin', 'nodes']], onSuccess: () => nav('/admin/nodes') });
  return (
    <Async q={q}>{(n) => (
      <><PageHead title={n.name} hint={`${n.scheme}://${n.fqdn}:${n.daemonPort}`} back={{ to: '/admin/nodes', label: 'Node' }}><Button variant="soft" icon={Plug} loading={test.isPending} onClick={() => test.mutate()}>Uji koneksi</Button>{manage && <><Button variant="soft" icon={Pencil} onClick={() => setModal('edit')}>Edit</Button><Button variant="danger-soft" icon={Trash2} disabled={n.servers > 0} onClick={() => setModal('delete')}>Hapus</Button></>}</PageHead>
        <div className="space-y-5">
          <Card><div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm"><Status map={HEALTH} value={n.health} /><span className="text-ink-3">Terakhir terhubung {ago(n.lastSeenAt)}</span>{n.system && <span className="text-ink-3">Wings {n.system.version}, Docker {n.system.docker?.version}, {n.system.system?.os}, {n.system.system?.cpu_threads} core, {mb((n.system.system?.memory_bytes ?? 0) / 1048576)} RAM fisik</span>}</div>{n.healthError && <div className="mb-6"><Notice tone="bad">{n.healthError}</Notice></div>}<Cap n={n} /></Card>
          {manage && <Card><CardHead title="Pasang Wings" hint="Jalankan perintah ini di VPS node. Token hanya dapat dipakai sekali dan berlaku 60 menit." action={<Button variant={n.health === 'online' ? 'soft' : 'primary'} icon={Terminal} loading={mk.isPending} onClick={() => (n.health === 'online' ? setModal('enroll') : mk.mutate())}>Buat perintah instalasi</Button>} />{enroll && <div className="rounded-xl bg-night p-4 text-[#dce8f6]"><CopyValue value={enroll.command} className="w-full hover:text-white [&>span]:whitespace-pre-wrap [&>span]:break-all" /></div>}</Card>}
          <Card><CardHead title="Port server" hint={`${n.allocations.free} dari ${n.allocations.total} bebas. Setiap server memakai satu port.`} action={manage && <span className="flex flex-wrap gap-2">{sel.size > 0 && <Button variant="danger-soft" loading={rmPorts.isPending} onClick={() => rmPorts.mutate()}>Hapus {sel.size} port</Button>}<Button variant="soft" icon={Plus} onClick={() => setModal('ports')}>Tambah port</Button></span>} />{n.allocationList.length ? <ul className="scroll-thin grid max-h-96 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-4">{n.allocationList.map((a) => <li key={a.id} className="rounded-xl bg-snow px-3.5 py-2.5 text-sm"><label className="flex items-center gap-2.5">{manage && <input type="checkbox" className="size-4 accent-sky" disabled={Boolean(a.server_id)} checked={sel.has(a.id)} onChange={() => setSel((s) => { const x = new Set(s); if (!x.delete(a.id)) x.add(a.id); return x; })} aria-label={`Pilih port ${a.port}`} />}<span className="min-w-0"><b className="font-mono">{a.port}</b><span className="block truncate text-xs text-ink-3">{a.server_id ? <Link className="link" to={`/admin/servers?search=${a.server_id}`}>{a.server_name}</Link> : a.alias || a.ip}</span></span></label></li>)}</ul> : <Empty title="Belum ada port">Tambahkan rentang port, misalnya 25565-25600, agar node dapat menerima server.</Empty>}</Card>
        </div>
        {modal === 'edit' && <NodeForm node={n} onClose={() => setModal(null)} />}
        {modal === 'enroll' && <Confirm title="Pasang ulang konfigurasi node?" confirmLabel="Buat perintah" onConfirm={() => { mk.mutate(); setModal(null); }} onClose={() => setModal(null)}>Node ini sudah terhubung. Token lama baru berhenti berlaku setelah perintah dijalankan di node.</Confirm>}
        {modal === 'delete' && <Confirm title={`Hapus ${n.name}?`} danger confirmLabel="Hapus node" loading={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setModal(null)}>Node dan {number(n.allocations.total)} port dihapus dari panel. Wings di VPS tidak ikut dihapus.</Confirm>}
        {modal === 'ports' && <Modal title="Tambah port" onClose={() => setModal(null)}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); add.mutate(Object.fromEntries(new FormData(e.target))); }}><TextField label="Alamat IP" name="ip" defaultValue={n.allocationList[0]?.ip ?? ''} hint="IP publik node. Pakai 0.0.0.0 bila VPS berada di belakang NAT." /><TextField label="Alias (opsional)" name="alias" defaultValue={n.allocationList[0]?.alias ?? n.fqdn} hint="Alamat yang dilihat customer." /><TextField label="Port" name="ports" placeholder="25565-25600" hint="Pisahkan dengan koma untuk beberapa rentang." /><div className="flex justify-end"><Button type="submit" loading={add.isPending}>Tambah port</Button></div></form></Modal>}
      </>)}</Async>
  );
}
