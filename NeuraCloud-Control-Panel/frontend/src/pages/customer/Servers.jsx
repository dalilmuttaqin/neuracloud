import { LayoutGrid, List, Plus, Server } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Expiry, ServerCard } from '../../components/ServerBits.jsx';
import { Async, Button, Card, CopyValue, DataTable, Empty, IconButton, PageHead, Pager, SearchBox, SelectField, Skeleton, Status } from '../../components/ui.jsx';
import { useFilters, usePage } from '../../hooks/useApi.js';
import { cores, date, mb } from '../../utils/format.js';
import { SERVER_STATUS } from '../../utils/labels.js';

export default function Servers() {
  const f = useFilters({ search: '', status: '' });
  const nav = useNavigate();
  const [view, setView] = useState(() => { try { return localStorage.getItem('nc-view') ?? 'grid'; } catch { return 'grid'; } });
  const pick = (v) => { setView(v); try { localStorage.setItem('nc-view', v); } catch { /* mode privat */ } };
  const q = usePage(['servers'], '/servers', { page: f.page, perPage: 12, search: f.search, status: f.status }, { refetchInterval: 30_000 });
  const filtered = f.search || f.status;
  return (
    <>
      <PageHead title="Server Saya"><Button to="/order" icon={Plus} className="lg:hidden">Buat server</Button></PageHead>
      <div className="mb-5 flex flex-wrap items-end gap-3"><SearchBox value={f.search} onChange={(search) => f.set({ search })} placeholder="Cari nama atau ID server" /><div className="w-44 [&_label]:sr-only"><SelectField label="Status" value={f.status} onChange={(e) => f.set({ status: e.target.value })} options={[['', 'Semua status'], ...['running', 'offline', 'installing', 'suspended', 'error'].map((s) => [s, SERVER_STATUS[s][0]])]} /></div><span className="ml-auto hidden gap-1 md:flex"><IconButton label="Tampilan kartu" icon={LayoutGrid} variant={view === 'grid' ? 'soft' : 'ghost'} aria-pressed={view === 'grid'} onClick={() => pick('grid')} /><IconButton label="Tampilan tabel" icon={List} variant={view === 'table' ? 'soft' : 'ghost'} aria-pressed={view === 'table'} onClick={() => pick('table')} /></span></div>
      <Async q={q} skeleton={<div className="grid gap-5 md:grid-cols-2">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-52" />)}</div>}>{({ rows, meta }) => (
        !rows.length ? <Card>{filtered ? <Empty icon={Server} title="Tidak ada server yang cocok" action={<Button variant="soft" onClick={() => f.set({ search: '', status: '' })}>Hapus filter</Button>} /> : <Empty icon={Server} title="Belum ada server" action={<Button to="/order" icon={Plus}>Buat server pertama</Button>}>Server pertama Anda siap beberapa menit setelah pembayaran.</Empty>}</Card>
          : <>{view === 'table' ? <Card><DataTable rows={rows} rowKey={(s) => s.id} onRow={(s) => nav(`/servers/${s.id}`)} columns={[
            { label: 'Server', primary: true, cell: (s) => <span><b className="block">{s.name}</b><span className="font-mono text-xs text-ink-3">{s.id}</span></span> }, { label: 'Status', cell: (s) => <Status map={SERVER_STATUS} value={s.status} /> }, { label: 'Alamat', cell: (s) => (s.address ? <CopyValue value={s.address} /> : '-') },
            { label: 'RAM', cell: (s) => mb(s.limits.memoryMb) }, { label: 'CPU', cell: (s) => cores(s.limits.cpuPercent) }, { label: 'Storage', cell: (s) => mb(s.limits.diskMb) }, { label: 'Software', cell: (s) => `${s.software.name} ${s.software.version}` }, { label: 'Node', cell: (s) => s.node.name }, { label: 'Dibuat', cell: (s) => date(s.createdAt, 'date') }, { label: 'Berakhir', cell: (s) => <Expiry at={s.expiresAt} compact /> },
          ]} /></Card> : <div className="grid gap-5 md:grid-cols-2">{rows.map((s) => <ServerCard key={s.id} s={s} />)}</div>}<Pager meta={meta} onPage={(page) => f.set({ page })} /></>
      )}</Async>
    </>
  );
}
