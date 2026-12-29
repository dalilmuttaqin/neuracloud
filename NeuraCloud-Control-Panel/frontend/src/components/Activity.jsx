import { ago, date } from '../utils/format.js';
import { actionLabel } from '../utils/labels.js';
import { Empty } from './ui.jsx';
import { History } from 'lucide-react';

const detail = (a) => { const m = a.metadata ?? {}; return m.command ?? m.file ?? m.name ?? (Array.isArray(m.files) ? m.files.map((f) => f.from ?? f).join(', ') : null) ?? (m.to && typeof m.to === 'string' ? m.to : null) ?? m.reason ?? null; };
export function ActivityList({ items, showActor }) {
  if (!items.length) return <Empty icon={History} title="Belum ada aktivitas">Aksi seperti menyalakan server atau mengedit file akan tercatat di sini.</Empty>;
  return <ul className="divide-y divide-line">{items.map((a) => <li key={a.id} className="flex items-start justify-between gap-4 py-3 text-sm first:pt-0 last:pb-0"><div className="min-w-0"><p className="font-semibold">{actionLabel(a.action)}{a.targetLabel && a.targetType === 'server' && <span className="font-normal text-ink-3"> di {a.targetLabel}</span>}</p>{(detail(a) || showActor) && <p className="truncate text-ink-3">{showActor && <>{a.actor === 'system' ? 'Sistem' : a.actor}{detail(a) && ': '}</>}{detail(a)}</p>}</div><time dateTime={a.createdAt} title={date(a.createdAt)} className="shrink-0 text-ink-3">{ago(a.createdAt)}</time></li>)}</ul>;
}
