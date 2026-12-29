import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { API_URL, api } from '../services/api.js';
import { toast } from '../stores/toast.js';

const wsBase = API_URL.replace(/^http/, 'ws').replace(/\/api\/?$/, '');

/** Kanal event akun: notifikasi baru dan sinyal untuk memuat ulang data tertentu. */
export function useEvents(enabled) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return undefined;
    let ws, timer, retry = 0, stopped = false;
    const again = () => { if (!stopped) timer = setTimeout(connect, Math.min(30_000, 1500 * 2 ** retry++)); };
    async function connect() {
      try {
        const { ticket } = await api.post('/events/ticket');
        if (stopped) return;
        ws = new WebSocket(`${wsBase}/ws/events?ticket=${ticket}`);
        ws.onopen = () => { if (retry) qc.invalidateQueries(); retry = 0; };
        ws.onclose = again;
        ws.onmessage = (m) => {
          const e = JSON.parse(m.data);
          if (e.type === 'notification') { toast[{ success: 'success', error: 'error' }[e.data.level] ?? 'info'](e.data.title, e.data.body); qc.invalidateQueries({ queryKey: ['notifications'] }); }
          if (e.type === 'refresh') e.topics.forEach((t) => qc.invalidateQueries({ queryKey: t.startsWith('server:') ? ['server', t.slice(7)] : [t] }));
        };
      } catch { again(); }
    }
    connect();
    return () => { stopped = true; clearTimeout(timer); if (ws) { ws.onclose = null; ws.close(); } };
  }, [enabled, qc]);
}
