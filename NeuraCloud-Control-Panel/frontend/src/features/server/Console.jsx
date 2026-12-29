import '@fontsource-variable/jetbrains-mono';
import { ArrowDown, Eraser, SendHorizontal } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { Badge, Button, IconButton } from '../../components/ui.jsx';
import { bytes, cx, duration, number } from '../../utils/format.js';
import { parseAnsi } from './ansi.js';

const KIND = { out: '', install: 'text-[#a8d3ff]', daemon: 'text-[#ffd76a]', error: 'text-[#ff9ca8]' };
const Line = memo(({ line }) => <div className={cx('min-h-[1.5em] break-words whitespace-pre-wrap', KIND[line.kind])}>{parseAnsi(line.text).map((p, i) => <span key={i} style={{ color: p.color ?? undefined, fontWeight: p.bold ? 700 : undefined }}>{p.text}</span>)}</div>);
const CONN = { connecting: ['Menghubungkan', 'info'], connected: ['Terhubung', 'good'], 'node-down': ['Node terputus, mencoba lagi', 'bad'], closed: ['Console ditutup', 'mute'] };

export default function Console({ con, server }) {
  const box = useRef(null), stick = useRef(true);
  const [away, setAway] = useState(false);
  const [value, setValue] = useState('');
  const storeKey = `nc-cmd-${server.id}`;
  const history = useRef(null);
  if (!history.current) { try { history.current = JSON.parse(sessionStorage.getItem(storeKey)) ?? []; } catch { history.current = []; } }
  const cursor = useRef(-1);
  const { lines, status, stats } = con;
  useEffect(() => { if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [lines]);
  const onScroll = () => { const e = box.current; stick.current = e.scrollHeight - e.scrollTop - e.clientHeight < 40; setAway(!stick.current); };
  const jump = () => { stick.current = true; box.current.scrollTop = box.current.scrollHeight; setAway(false); };
  const send = (e) => {
    e.preventDefault();
    const cmd = value.trim().replace(/^\//, '');
    if (!cmd || !con.command(cmd)) return;
    history.current = [cmd, ...history.current.filter((h) => h !== cmd)].slice(0, 50);
    try { sessionStorage.setItem(storeKey, JSON.stringify(history.current)); } catch { /* mode privat */ }
    cursor.current = -1; setValue(''); jump();
  };
  const onKey = (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    cursor.current = Math.max(-1, Math.min(history.current.length - 1, cursor.current + (e.key === 'ArrowUp' ? 1 : -1)));
    setValue(history.current[cursor.current] ?? '');
  };
  const canSend = status === 'connected' && ['running', 'starting', 'stopping'].includes(server.status);
  const L = server.limits;
  return (
    <section className="overflow-hidden rounded-[20px] bg-night text-[#dce8f6] shadow-float">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"><Badge tone={CONN[status][1]} dot pulse={status !== 'connected'}>{CONN[status][0]}</Badge>
        {stats && <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">{[['CPU', `${number(stats.cpu_absolute, 1)}% / ${L.cpuPercent}%`], ['RAM', `${bytes(stats.memory_bytes)} / ${bytes(L.memoryMb * 1048576)}`], ['Uptime', duration(stats.uptime)]].map(([k, v]) => <div key={k} className="flex gap-1.5"><dt className="text-[#8fabd0]">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>)}</dl>}
        <button type="button" onClick={con.clear} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-semibold text-[#a9c4e6] hover:bg-white/10"><Eraser className="size-4" aria-hidden />Bersihkan</button></div>
      <div className="relative">
        <div ref={box} onScroll={onScroll} tabIndex={0} role="log" aria-label="Output console" className="scroll-thin h-[min(56dvh,520px)] overflow-y-auto border-y border-white/10 bg-[#07111f] px-4 py-3 font-mono text-[13px] leading-normal">
          {lines.length ? lines.map((l) => <Line key={l.id} line={l} />) : <p className="text-[#8fabd0]">{server.status === 'offline' ? 'Server mati. Nyalakan server untuk melihat output console.' : status === 'connected' ? 'Menunggu output dari server.' : 'Menghubungkan ke console.'}</p>}
        </div>
        {away && <Button size="sm" icon={ArrowDown} onClick={jump} className="absolute right-4 bottom-3">Ke baris terbaru</Button>}
      </div>
      <form onSubmit={send} className="flex items-center gap-2 p-3"><label htmlFor="cmd" className="sr-only">Perintah console</label><span aria-hidden className="pl-1 font-mono text-[#79e7f7]">&gt;</span><input id="cmd" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={onKey} disabled={!canSend} autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder={canSend ? 'Tulis perintah, misalnya: say Halo semua' : 'Perintah aktif saat server menyala'} className="min-h-10 flex-1 bg-transparent font-mono text-sm text-white outline-none placeholder:text-[#8199b8]" /><IconButton type="submit" label="Kirim perintah" icon={SendHorizontal} variant="primary" disabled={!canSend || !value.trim()} /></form>
    </section>
  );
}
