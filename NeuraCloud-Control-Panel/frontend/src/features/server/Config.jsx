import { Boxes } from 'lucide-react';
import { useState } from 'react';
import { SoftwarePicker } from '../../components/SoftwarePicker.jsx';
import { Async, Button, Card, CardHead, Confirm, CopyValue, Notice, SelectField, TextField, Toggle } from '../../components/ui.jsx';
import { useAction, useGet } from '../../hooks/useApi.js';
import { api } from '../../services/api.js';

export function Software({ server }) {
  const q = useGet(['software'], '/software', undefined, { staleTime: 300_000 });
  const [pick, setPick] = useState({ software: server.software.slug, version: server.software.version });
  const [ask, setAsk] = useState(false);
  const same = pick.software === server.software.slug && pick.version === server.software.version;
  const m = useAction(() => api.post(`/servers/${server.id}/reinstall`, pick), { success: 'Pemasangan dimulai', invalidate: [['server', server.id], ['servers']], onSuccess: () => setAsk(false) });
  const ready = server.lifecycle === 'install_failed' || server.status === 'offline';
  return (
    <Card><CardHead title="Software server" hint={`Terpasang: ${server.software.name} ${server.software.version}`} />
      <Async q={q}>{(list) => <div className="space-y-5"><SoftwarePicker list={list} value={pick} onChange={setPick} />{!ready && <Notice tone="warn">Matikan server sebelum memasang software.</Notice>}<Button icon={Boxes} disabled={!ready} onClick={() => setAsk(true)}>{same ? 'Pasang ulang' : `Pasang ${list.find((s) => s.slug === pick.software)?.name} ${pick.version}`}</Button></div>}</Async>
      {ask && <Confirm title={same ? 'Pasang ulang software?' : 'Ganti software?'} confirmLabel={same ? 'Pasang ulang' : 'Ganti software'} loading={m.isPending} onConfirm={() => m.mutate()} onClose={() => setAsk(false)}><p>World, plugin, dan konfigurasi tetap ada. File inti server diganti.</p>{!same && <Notice tone="warn">Menurunkan versi Minecraft dapat merusak world. Buat backup lebih dulu.</Notice>}</Confirm>}
    </Card>
  );
}
export function Startup({ server }) {
  const q = useGet(['server', server.id, 'startup'], `/servers/${server.id}/startup`);
  const save = useAction((b) => api.put(`/servers/${server.id}/startup`, b), { success: 'Startup disimpan', invalidate: [['server', server.id]] });
  return (
    <Async q={q}>{(d) => (
      <Card><CardHead title="Startup" hint="Berlaku saat server dinyalakan berikutnya." />
        <div className="space-y-5"><div className="grid gap-4 sm:grid-cols-2"><SelectField label="Pengaturan JVM" hint="Aikar's flags mengurangi lag dari garbage collector pada server dengan RAM 4 GB ke atas." value={d.settings.jvmPreset} disabled={save.isPending} onChange={(e) => save.mutate({ jvmPreset: e.target.value })} options={[['standard', 'Standar'], ['aikar', "Aikar's flags"]]} /><SelectField label="Versi Java" hint="Ubah hanya bila plugin atau mod memintanya." value={d.settings.javaVersion ?? ''} disabled={save.isPending} onChange={(e) => save.mutate({ javaVersion: e.target.value ? Number(e.target.value) : null })} options={[['', `Otomatis (Java ${d.recommendedJava})`], ...d.javaOptions.map((j) => [j, `Java ${j}`])]} /></div>
          <Toggle label="Nyalakan ulang saat crash" hint="Server dinyalakan lagi otomatis bila prosesnya berhenti tidak wajar." checked={d.settings.crashDetection} disabled={save.isPending} onChange={(crashDetection) => save.mutate({ crashDetection })} />
          <div><p className="mb-1.5 text-sm font-semibold">Perintah yang dijalankan</p><pre className="scroll-thin overflow-x-auto rounded-xl bg-night p-4 font-mono text-[13px] leading-relaxed whitespace-pre-wrap text-[#dce8f6]">{d.command}</pre></div></div></Card>)}</Async>
  );
}
export function ServerSettings({ server }) {
  const [name, setName] = useState(server.name);
  const m = useAction(() => api.patch(`/servers/${server.id}`, { name }), { success: 'Nama server disimpan', invalidate: [['server', server.id], ['servers']] });
  return (
    <div className="space-y-5">
      <Card><CardHead title="Nama server" /><form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}><TextField label="Nama" className="w-full max-w-sm" value={name} onChange={(e) => setName(e.target.value)} maxLength={64} /><Button type="submit" loading={m.isPending} disabled={name.trim().length < 3 || name === server.name}>Simpan nama</Button></form></Card>
      <Card><CardHead title="Akses SFTP" hint="Untuk memindahkan file besar dengan FileZilla atau WinSCP." /><dl className="space-y-3 text-sm">{[['Host', `sftp://${server.sftp.host}`], ['Port', String(server.sftp.port)], ['Username', server.sftp.username]].map(([k, v]) => <div key={k} className="grid grid-cols-[96px_minmax(0,1fr)] gap-3"><dt className="text-ink-3">{k}</dt><dd className="min-w-0"><CopyValue value={v} /></dd></div>)}<div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3"><dt className="text-ink-3">Password</dt><dd>Sama dengan password akun NeuraCloud Anda</dd></div></dl></Card>
    </div>
  );
}
