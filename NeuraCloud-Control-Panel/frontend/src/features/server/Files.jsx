import '@fontsource-variable/jetbrains-mono';
import { Archive, ChevronRight, Copy, Download, File, FileArchive, FileCode, FilePlus, Folder, FolderInput, FolderPlus, Home, Pencil, Save, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Async, Button, Card, Confirm, Empty, IconButton, Modal, Skeleton, SkeletonRows, TextField } from '../../components/ui.jsx';
import { useAction, useGet } from '../../hooks/useApi.js';
import { api } from '../../services/api.js';
import { toast } from '../../stores/toast.js';
import { ago, bytes, cx, date } from '../../utils/format.js';

const join = (d, n) => `${d === '/' ? '' : d}/${n}`;
const isArchive = (n) => /\.(zip|tar|tar\.gz|tgz|rar|7z|gz|bz2|xz)$/i.test(n);
const isText = (f) => f.size < 4 * 1024 * 1024 && (/^(text\/|application\/(json|xml|javascript|x-))|inode\/x-empty/.test(f.mime ?? '') || /\.(txt|log|ya?ml|json5?|properties|conf|cfg|toml|ini|md|sh|sk|js|mcmeta|csv|xml|html|css)$/i.test(f.name));
function kind(f) {
  if (f.isDirectory) return 'Folder';
  const ext = f.name.includes('.') ? f.name.split('.').pop().toUpperCase() : '';
  return isArchive(f.name) ? 'Arsip' : ext && ext.length <= 10 ? `File ${ext}` : 'File';
}
const IconFor = ({ f }) => { const I = f.isDirectory ? Folder : isArchive(f.name) ? FileArchive : isText(f) ? FileCode : File; return <I className={cx('size-5 shrink-0', f.isDirectory ? 'fill-[#bfe0ff] text-sky' : 'text-ink-3')} aria-hidden />; };

function Prompt({ title, label, initial = '', submit, action, hint, onClose }) {
  const [v, setV] = useState(initial);
  return <Modal title={title} onClose={onClose} locked={action.isPending}><form onSubmit={(e) => { e.preventDefault(); if (v.trim()) action.mutate(v.trim(), { onSuccess: onClose }); }} className="space-y-5"><TextField label={label} hint={hint} value={v} onChange={(e) => setV(e.target.value)} autoFocus /><div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Batal</Button><Button type="submit" loading={action.isPending} disabled={!v.trim()}>{submit}</Button></div></form></Modal>;
}

function Editor({ id, file, onClose }) {
  const q = useGet(['file', id, file], `/servers/${id}/files/contents`, { file }, { gcTime: 0, staleTime: Infinity, retry: false });
  const [text, setText] = useState(null);
  const [ask, setAsk] = useState(false);
  const dirty = text !== null && text !== q.data?.content;
  const save = useAction(() => api.put(`/servers/${id}/files`, { file, content: text }), { success: 'File disimpan', invalidate: [['files', id]], onSuccess: () => q.refetch() });
  useEffect(() => { if (!dirty) return undefined; const h = (e) => e.preventDefault(); window.addEventListener('beforeunload', h); return () => window.removeEventListener('beforeunload', h); }, [dirty]);
  const key = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); if (dirty) save.mutate(); }
    if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); const t = e.target, { selectionStart: s, selectionEnd: n } = t; t.setRangeText('  ', s, n, 'end'); setText(t.value); }
  };
  return (
    <Card pad={false} className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"><p className="min-w-0 truncate font-mono text-sm">{file}{dirty && <span className="ml-2 font-sans font-semibold text-warn">Belum disimpan</span>}</p><span className="flex gap-2"><Button size="sm" icon={Save} loading={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>Simpan</Button><Button size="sm" variant="ghost" icon={X} onClick={() => (dirty ? setAsk(true) : onClose())}>Tutup</Button></span></div>
      <Async q={q} skeleton={<Skeleton className="m-5 h-80" />}>{(d) => <textarea aria-label={`Isi ${file}`} spellCheck={false} value={text ?? d.content} onChange={(e) => setText(e.target.value)} onKeyDown={key} wrap="off" className="scroll-thin block h-[62dvh] w-full resize-none border-t border-line bg-snow p-5 font-mono text-[13px] leading-relaxed outline-none focus:bg-white" />}</Async>
      {ask && <Confirm title="Buang perubahan?" danger confirmLabel="Buang perubahan" onConfirm={onClose} onClose={() => setAsk(false)}>Perubahan pada {file} belum disimpan.</Confirm>}
    </Card>
  );
}

export default function Files({ server }) {
  const id = server.id;
  const [sp, setSp] = useSearchParams();
  const dir = sp.get('dir') ?? '/', editing = sp.get('edit');
  const go = (patch) => setSp((p) => { const n = new URLSearchParams(p); Object.entries(patch).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k))); return n; });
  const q = useGet(['files', id, dir], `/servers/${id}/files`, { directory: dir }, { enabled: !editing });
  const [sel, setSel] = useState(new Set());
  const [modal, setModal] = useState(null);
  const [uploads, setUploads] = useState([]);
  const [drag, setDrag] = useState(false);
  const picker = useRef(null);
  useEffect(() => setSel(new Set()), [dir, q.dataUpdatedAt]);
  const inv = { invalidate: [['files', id]] };
  const act = (body) => api.post(`/servers/${id}/files`, body);
  const mkdir = useAction((name) => act({ action: 'mkdir', root: dir, name }), { ...inv, success: 'Folder dibuat' });
  const create = useAction((name) => api.put(`/servers/${id}/files`, { file: join(dir, name), content: '' }), { ...inv, onSuccess: (_d, name) => go({ edit: join(dir, name) }) });
  const rename = useAction((to) => act({ action: 'move', root: dir, files: [{ from: modal.f.name, to }] }), { ...inv, success: 'Nama diganti' });
  const move = useAction((to) => act({ action: 'move', root: dir, files: [...sel].map((n) => ({ from: n, to: join(to.startsWith('/') ? to : join(dir, to), n) })) }), { ...inv, success: 'File dipindahkan' });
  const copy = useAction((f) => act({ action: 'copy', file: join(dir, f.name) }), { ...inv, success: 'Salinan dibuat' });
  const compress = useAction((files) => act({ action: 'compress', root: dir, files }), { ...inv, success: 'Arsip dibuat' });
  const extract = useAction((f) => act({ action: 'extract', root: dir, file: f.name }), { ...inv, success: 'Arsip diekstrak' });
  const remove = useAction((files) => api.del(`/servers/${id}/files`, { root: dir, files }), { ...inv, success: 'File dihapus', onSuccess: () => setModal(null) });
  const download = useAction((f) => api.post(`/servers/${id}/files/download`, { file: join(dir, f.name) }), { onSuccess: ({ url }) => { window.location.assign(url); } });

  async function upload(files) {
    for (const file of files) {
      const key = `${file.name}-${Date.now()}`;
      setUploads((u) => [...u, { key, name: file.name, pct: 0 }]);
      const patch = (p) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, ...p } : x)));
      try {
        await api.post(`/servers/${id}/files/upload`, file, { params: { directory: dir, name: file.name }, headers: { 'Content-Type': 'application/octet-stream' }, timeout: 0, onUploadProgress: (e) => patch({ pct: Math.round((e.loaded / (e.total || 1)) * 100) }) });
        setUploads((u) => u.filter((x) => x.key !== key));
      } catch (e) { patch({ error: e.message }); toast.error(`${file.name} gagal diunggah`, e.message); }
    }
    q.refetch();
  }
  if (editing) return <Editor key={editing} id={id} file={editing} onClose={() => go({ edit: null })} />;
  const crumbs = dir.split('/').filter(Boolean);
  const open = (f) => (f.isDirectory ? go({ dir: join(dir, f.name) }) : isText(f) ? go({ edit: join(dir, f.name) }) : download.mutate(f));
  return (
    <Card onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }} onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); upload([...e.dataTransfer.files].filter((f) => f.size || f.type)); }} className={cx('relative', drag && 'outline-3 outline-dashed outline-azure')}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Lokasi folder" className="flex min-w-0 flex-wrap items-center gap-1 text-sm font-semibold"><button type="button" onClick={() => go({ dir: null })} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 hover:bg-frost"><Home className="size-4" aria-hidden />server</button>{crumbs.map((c, i) => <span key={i} className="inline-flex items-center gap-1"><ChevronRight className="size-4 text-ink-3" aria-hidden /><button type="button" onClick={() => go({ dir: `/${crumbs.slice(0, i + 1).join('/')}` })} className="max-w-40 truncate rounded-lg px-2 py-1 hover:bg-frost">{c}</button></span>)}</nav>
        <div className="flex flex-wrap gap-2"><Button size="sm" variant="soft" icon={FolderPlus} onClick={() => setModal({ t: 'mkdir' })}>Folder baru</Button><Button size="sm" variant="soft" icon={FilePlus} onClick={() => setModal({ t: 'create' })}>File baru</Button><Button size="sm" icon={Upload} onClick={() => picker.current.click()}>Unggah</Button><input ref={picker} type="file" multiple hidden onChange={(e) => { upload([...e.target.files]); e.target.value = ''; }} /></div>
      </div>
      {uploads.length > 0 && <ul className="mb-4 space-y-2">{uploads.map((u) => <li key={u.key} className="rounded-xl bg-snow px-4 py-2.5 text-sm"><div className="flex justify-between gap-3"><span className="truncate font-semibold">{u.name}</span>{u.error ? <button type="button" className="link" onClick={() => setUploads((x) => x.filter((y) => y.key !== u.key))}>Tutup</button> : <span className="tabular-nums">{u.pct}%</span>}</div>{u.error ? <p className="text-bad">{u.error}</p> : <div role="progressbar" aria-valuenow={u.pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Mengunggah ${u.name}`} className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-frost"><div className="h-full bg-sky transition-[width]" style={{ width: `${u.pct}%` }} /></div>}</li>)}</ul>}
      {sel.size > 0 && <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-frost px-4 py-2 text-sm"><b className="mr-auto">{sel.size} dipilih</b><Button size="sm" variant="ghost" icon={FolderInput} onClick={() => setModal({ t: 'move' })}>Pindahkan</Button><Button size="sm" variant="ghost" icon={Archive} loading={compress.isPending} onClick={() => compress.mutate([...sel])}>Kompres</Button><Button size="sm" variant="danger-soft" icon={Trash2} onClick={() => setModal({ t: 'delete', files: [...sel] })}>Hapus</Button></div>}
      <Async q={q} skeleton={<SkeletonRows rows={6} className="h-10" />}>{({ entries }) => (!entries.length ? <Empty icon={Folder} title="Folder ini kosong">Seret file ke sini untuk mengunggah.</Empty> : (
        <ul className="text-sm">
          <li className="hidden grid-cols-[28px_1fr_110px_100px_130px_150px] items-center gap-3 border-b border-line pb-2 font-semibold text-ink-3 md:grid"><input type="checkbox" aria-label="Pilih semua" className="size-4 accent-sky" checked={sel.size === entries.length} onChange={(e) => setSel(e.target.checked ? new Set(entries.map((f) => f.name)) : new Set())} /><span>Nama</span><span>Jenis</span><span>Ukuran</span><span>Diubah</span><span /></li>
          {entries.map((f) => (
            <li key={f.name} className="grid grid-cols-[24px_1fr_auto] items-center gap-3 border-b border-line py-1.5 last:border-0 hover:bg-snow md:grid-cols-[28px_1fr_110px_100px_130px_150px]">
              <input type="checkbox" aria-label={`Pilih ${f.name}`} className="size-4 accent-sky" checked={sel.has(f.name)} onChange={() => setSel((s) => { const n = new Set(s); if (!n.delete(f.name)) n.add(f.name); return n; })} />
              <button type="button" onClick={() => open(f)} className="flex min-w-0 items-center gap-2.5 py-1.5 text-left font-semibold hover:text-sky"><IconFor f={f} /><span className="min-w-0"><span className="block truncate">{f.name}</span><span className="block text-xs font-normal text-ink-3 md:hidden">{f.isDirectory ? 'Folder' : bytes(f.size)}, {ago(f.modifiedAt)}</span></span></button>
              <span className="hidden text-ink-3 md:block">{kind(f)}</span><span className="hidden text-ink-3 tabular-nums md:block">{f.isDirectory ? '-' : bytes(f.size)}</span><time title={date(f.modifiedAt)} className="hidden text-ink-3 md:block">{ago(f.modifiedAt)}</time>
              <span className="flex justify-end">{!f.isDirectory && <IconButton className="max-sm:hidden" label={`Unduh ${f.name}`} icon={Download} onClick={() => download.mutate(f)} />}{isArchive(f.name) && !f.isDirectory && <IconButton label={`Ekstrak ${f.name}`} icon={FileArchive} disabled={extract.isPending} onClick={() => extract.mutate(f)} />}{!f.isDirectory && <IconButton className="max-sm:hidden" label={`Salin ${f.name}`} icon={Copy} disabled={copy.isPending} onClick={() => copy.mutate(f)} />}<IconButton label={`Ganti nama ${f.name}`} icon={Pencil} onClick={() => setModal({ t: 'rename', f })} /><IconButton label={`Hapus ${f.name}`} icon={Trash2} className="hover:text-bad" onClick={() => setModal({ t: 'delete', files: [f.name] })} /></span>
            </li>))}
        </ul>))}</Async>
      {modal?.t === 'mkdir' && <Prompt title="Folder baru" label="Nama folder" submit="Buat folder" action={mkdir} onClose={() => setModal(null)} />}
      {modal?.t === 'create' && <Prompt title="File baru" label="Nama file" hint="Contoh: config.yml" submit="Buat file" action={create} onClose={() => setModal(null)} />}
      {modal?.t === 'rename' && <Prompt title="Ganti nama" label="Nama baru" initial={modal.f.name} submit="Simpan nama" action={rename} onClose={() => setModal(null)} />}
      {modal?.t === 'move' && <Prompt title={`Pindahkan ${sel.size} item`} label="Folder tujuan" initial={dir} hint="Awali dengan / untuk path dari folder utama server, misalnya /plugins" submit="Pindahkan" action={move} onClose={() => setModal(null)} />}
      {modal?.t === 'delete' && <Confirm title={modal.files.length > 1 ? `Hapus ${modal.files.length} item?` : `Hapus ${modal.files[0]}?`} danger confirmLabel="Hapus" loading={remove.isPending} onConfirm={() => remove.mutate(modal.files)} onClose={() => setModal(null)}>File yang dihapus tidak dapat dikembalikan kecuali dari backup.</Confirm>}
    </Card>
  );
}
