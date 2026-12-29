import { ArrowRightLeft, CirclePlay, ExternalLink, FileText, Pause, Play, RotateCw, Square, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Expiry } from '../../components/ServerBits.jsx';
import { Async, Button, Card, Confirm, CopyValue, DataTable, Empty, Meter, Modal, PageHead, Pager, SearchBox, SelectField, Status, TextField } from '../../components/ui.jsx';
import { useAction, useFilters, useGet, usePage } from '../../hooks/useApi.js';
import { api } from '../../services/api.js';
import { useCan } from '../../stores/auth.js';
import { bytes, cores, mb, number } from '../../utils/format.js';
import { SERVER_STATUS } from '../../utils/labels.js';
import { Filters, FilterSelect } from './Users.jsx';

function Manage({ s, onClose }) {
  const [view, setView] = useState('main'), [reason, setReason] = useState(''), [node, setNode] = useState('');
  const [manage, del] = [useCan('servers.manage'), useCan('servers.delete')];
  const inv = [['admin', 'servers'], ['admin', 'server', s.id], ['server', s.id]];
  const url = `/admin/servers/${s.id}`;
  const live = useGet(['admin', 'server', s.id, 'res'], `${url}/resources`, undefined, { refetchInterval: 8000, retry: false });
  const logs = useGet(['admin', 'server', s.id, 'logs'], `${url}/logs`, undefined, { enabled: view === 'logs', retry: false });
  const nodes = useGet(['admin', 'nodes'], '/admin/nodes', undefined, { enabled: view === 'transfer' });
  const power = useAction((action) => api.post(`${url}/power`, { action }), { success: 'Perintah dikirim ke node', invalidate: inv });
  const act = useAction((a) => api.post(`${url}/${a}`), { success: 'Status server diperbarui', invalidate: inv, onSuccess: onClose });
  const move = useAction(() => api.post(`${url}/transfer`, { nodeId: Number(node) }), { success: 'Pemindahan dimulai', invalidate: inv, onSuccess: onClose });
  const remove = useAction(() => api.del(url, { confirm: s.id, reason }), { success: 'Server dijadwalkan untuk dihapus', invalidate: inv, onSuccess: onClose });
  if (view === 'delete') return <Confirm title={`Hapus ${s.name}?`} danger confirmLabel="Hapus permanen" requireText={s.id} loading={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setView('main')}><p>File, backup, dan database milik {s.owner.email} dihapus permanen dari node.</p><TextField label="Alasan" value={reason} onChange={(e) => setReason(e.target.value)} hint="Minimal 3 karakter, tersimpan di audit log." /></Confirm>;
  if (view === 'transfer') { const list = (nodes.data ?? []).filter((n) => n.id !== s.nodeId && n.health === 'online'); return <Modal title="Pindahkan ke node lain" onClose={() => setView('main')}><Async q={nodes}>{() => (list.length ? <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); move.mutate(); }}><SelectField label="Node tujuan" value={node} onChange={(e) => setNode(e.target.value)} options={[['', 'Pilih node'], ...list.map((n) => [n.id, `${n.name} (${mb(n.capacity.memoryMb - n.used.memoryMb)} RAM bebas)`])]} /><p className="text-sm text-ink-3">Server harus mati. Alamat IP dan port berubah, dan backup lama di node asal tidak ikut dipindahkan.</p><div className="flex justify-end"><Button type="submit" loading={move.isPending} disabled={!node}>Pindahkan server</Button></div></form> : <Empty icon={ArrowRightLeft} title="Tidak ada node lain yang online" />)}</Async></Modal>; }
  const u = live.data;
  return (
    <Modal title={s.name} onClose={onClose} wide>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm"><Status map={SERVER_STATUS} value={s.status} />{s.address && <CopyValue value={s.address} />}<Link className="link" to={`/admin/users/${s.owner.uuid}`}>{s.owner.email}</Link><span>{s.node.name}</span></div>
        {view === 'logs' ? <Async q={logs}>{(l) => <pre className="scroll-thin h-80 overflow-auto rounded-xl bg-night p-4 font-mono text-xs leading-relaxed text-[#dce8f6]">{l.length ? l.join('\n') : 'Belum ada log.'}</pre>}</Async> : u ? <div className="grid gap-5 sm:grid-cols-3"><Meter label="CPU" value={u.cpuPercent} max={u.limits.cpuPercent} format={(v) => `${number(v)}%`} /><Meter label="RAM" value={u.memoryBytes} max={u.limits.memoryBytes} format={bytes} /><Meter label="Storage" value={u.diskBytes} max={u.limits.diskBytes} format={bytes} /></div> : live.isError && <p className="text-sm text-bad">{live.error.message}</p>}
        <div className="flex flex-wrap gap-2">
          {manage && <><Button size="sm" icon={Play} disabled={s.status !== 'offline'} loading={power.isPending && power.variables === 'start'} onClick={() => power.mutate('start')}>Nyalakan</Button><Button size="sm" variant="soft" icon={RotateCw} disabled={s.status !== 'running'} onClick={() => power.mutate('restart')}>Restart</Button><Button size="sm" variant="soft" icon={Square} disabled={!['running', 'starting'].includes(s.status)} onClick={() => power.mutate('stop')}>Matikan</Button></>}
          <Button size="sm" variant="soft" icon={FileText} onClick={() => setView(view === 'logs' ? 'main' : 'logs')}>{view === 'logs' ? 'Tutup log' : 'Lihat log'}</Button>
          {manage && <><Button size="sm" variant="soft" icon={ExternalLink} to={`/servers/${s.id}`}>Buka panel server</Button><Button size="sm" variant="soft" icon={ArrowRightLeft} disabled={s.lifecycle !== 'active'} onClick={() => setView('transfer')}>Pindahkan</Button>{s.lifecycle === 'suspended' ? <Button size="sm" icon={CirclePlay} loading={act.isPending} onClick={() => act.mutate('unsuspend')}>Aktifkan kembali</Button> : <Button size="sm" variant="danger-soft" icon={Pause} loading={act.isPending} disabled={!['active', 'install_failed'].includes(s.lifecycle)} onClick={() => act.mutate('suspend')}>Bekukan</Button>}</>}
          {del && <Button size="sm" variant="danger-soft" icon={Trash2} disabled={s.lifecycle === 'deleting'} onClick={() => setView('delete')}>Hapus</Button>}
        </div>
      </div>
    </Modal>
  );
}
export default function AdminServers() {
  const f = useFilters({ search: '', status: '', nodeId: '' });
  const nodes = useGet(['admin', 'nodes'], '/admin/nodes');
  const q = usePage(['admin', 'servers'], '/admin/servers', { page: f.page, perPage: 20, search: f.search, status: f.status, nodeId: f.nodeId }, { refetchInterval: 20_000 });
  const [open, setOpen] = useState(null);
  const cur = open && q.data?.rows.find((s) => s.id === open);
  return <><PageHead title="Server" /><Card><Filters><SearchBox key={f.search ? 'x' : 'y'} value={f.search} onChange={(search) => f.set({ search })} placeholder="Cari nama, ID, atau email" /><FilterSelect label="Status" all="Semua status" value={f.status} onChange={(e) => f.set({ status: e.target.value })} options={['running', 'offline', 'installing', 'error', 'suspended', 'restoring', 'transferring', 'deleting'].map((s) => [s, SERVER_STATUS[s][0]])} /><FilterSelect label="Node" all="Semua node" value={f.nodeId} onChange={(e) => f.set({ nodeId: e.target.value })} options={(nodes.data ?? []).map((n) => [n.id, n.name])} /></Filters>
    <Async q={q}>{({ rows, meta }) => <><DataTable rows={rows} rowKey={(s) => s.id} onRow={(s) => setOpen(s.id)} empty={<Empty title="Tidak ada server yang cocok" />} columns={[{ label: 'Server', primary: true, cell: (s) => <span><b className="block">{s.name}</b><span className="font-mono text-xs text-ink-3">{s.id}</span></span> }, { label: 'Pemilik', cell: (s) => <Link className="link" to={`/admin/users/${s.owner.uuid}`}>{s.owner.email}</Link> }, { label: 'Status', cell: (s) => <Status map={SERVER_STATUS} value={s.status} /> }, { label: 'Node', cell: (s) => <span>{s.node.name}<span className="block text-xs text-ink-3">{s.ip}:{s.port}</span></span> }, { label: 'Resource', cell: (s) => <span className="whitespace-nowrap">{mb(s.limits.memoryMb)}, {cores(s.limits.cpuPercent)}</span> }, { label: 'Software', cell: (s) => `${s.software.name} ${s.software.version}` }, { label: 'Berakhir', cell: (s) => <Expiry at={s.expiresAt} compact /> }]} /><Pager meta={meta} onPage={(page) => f.set({ page })} /></>}</Async></Card>{cur && <Manage key={cur.id} s={cur} onClose={() => setOpen(null)} />}</>;
}
