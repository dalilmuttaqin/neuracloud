import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../services/api.js';

const MAX_LINES = 1500;

/** Koneksi console dengan reconnect bertahap. status: connecting | connected | node-down | closed */
export function useConsole(serverId, enabled) {
  const [status, setStatus] = useState('connecting');
  const [lines, setLines] = useState([]);
  const [stats, setStats] = useState(null);
  const [power, setPower] = useState(null);
  const ws = useRef(null);
  const key = useRef(0);

  useEffect(() => {
    if (!enabled) return undefined;
    let stopped = false, timer, retry = 0, buffer = [], raf;
    // Output deras digabung per frame agar browser tetap lancar.
    const flush = () => { raf = null; const add = buffer; buffer = []; setLines((l) => [...l, ...add].slice(-MAX_LINES)); };
    const push = (text, kind = 'out') => { String(text).split('\n').forEach((t) => buffer.push({ id: ++key.current, text: t.replace(/\r/g, ''), kind })); raf ??= requestAnimationFrame(flush); };
    const again = () => { if (!stopped) { setStatus('connecting'); timer = setTimeout(connect, Math.min(20_000, 1000 * 2 ** retry++)); } };
    async function connect() {
      let url;
      try { ({ url } = await api.get(`/servers/${serverId}/console`)); } catch (e) { if (e.status === 404 || e.status === 403) setStatus('closed'); else again(); return; }
      if (stopped) return;
      const s = new WebSocket(url);
      ws.current = s;
      s.onmessage = (m) => {
        const { event, args = [] } = JSON.parse(m.data);
        if (event === 'connected') { retry = 0; setStatus('connected'); buffer = []; setLines([]); }
        else if (event === 'node disconnected') setStatus('node-down');
        else if (event === 'console output') push(args[0]);
        else if (event === 'install output') push(args[0], 'install');
        else if (event === 'daemon message') push(args[0], 'daemon');
        else if (event === 'daemon error') push(args[0], 'error');
        else if (event === 'install started') push('Instalasi dimulai', 'daemon');
        else if (event === 'install completed') push('Instalasi selesai', 'daemon');
        else if (event === 'transfer logs') push(args[0], 'daemon');
        else if (event === 'throttled') push('Terlalu banyak perintah sekaligus. Tunggu sebentar.', 'error');
        else if (event === 'status') { setPower(args[0]); if (args[0] === 'offline') setStats(null); }
        else if (event === 'stats') { try { setStats(JSON.parse(args[0])); } catch { /* abaikan */ } }
      };
      s.onclose = (e) => { ws.current = null; if (e.code === 4403 || e.code === 4409) setStatus('closed'); else again(); };
    }
    connect();
    return () => { stopped = true; clearTimeout(timer); if (raf) cancelAnimationFrame(raf); if (ws.current) { ws.current.onclose = null; ws.current.close(); ws.current = null; } };
  }, [serverId, enabled]);

  const command = useCallback((text) => {
    if (ws.current?.readyState !== WebSocket.OPEN) return false;
    ws.current.send(JSON.stringify({ event: 'send command', args: [text] }));
    return true;
  }, []);
  return { status, lines, stats, power, command, clear: useCallback(() => setLines([]), []) };
}
