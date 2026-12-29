import { useId, useRef, useState } from 'react';
import { date } from '../utils/format.js';

/** Grafik garis SVG ringan. data: [{ at, value }]. Celah data > 3× jarak normal tidak disambung. */
export function AreaChart({ data, format, max, height = 150, label, timeKind = 'time' }) {
  const [hover, setHover] = useState(null);
  const box = useRef(null);
  const gid = useId();
  if (data.length < 2) return <div className="grid place-items-center rounded-xl bg-snow text-sm text-ink-3" style={{ height }}>Data belum cukup untuk digambar</div>;
  const W = 600, H = height, P = 6;
  const t = data.map((d) => new Date(d.at).getTime());
  const top = Math.max(max ?? 0, ...data.map((d) => d.value)) || 1;
  const x = (v) => ((v - t[0]) / (t.at(-1) - t[0] || 1)) * W;
  const y = (v) => H - P - (v / top) * (H - P * 2);
  const gaps = t.slice(1).map((v, i) => v - t[i]).sort((a, b) => a - b);
  const maxGap = gaps[Math.floor(gaps.length / 2)] * 3;
  const runs = [[]];
  data.forEach((d, i) => { if (i && t[i] - t[i - 1] > maxGap) runs.push([]); runs.at(-1).push([x(t[i]), y(d.value)]); });
  const line = runs.map((r) => r.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('')).join('');
  const area = runs.filter((r) => r.length > 1).map((r) => `${r.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('')}L${r.at(-1)[0].toFixed(1)} ${H}L${r[0][0].toFixed(1)} ${H}Z`).join('');
  const move = (e) => {
    const b = box.current.getBoundingClientRect();
    const at = t[0] + ((e.clientX - b.left) / b.width) * (t.at(-1) - t[0]);
    let i = 0; t.forEach((v, k) => { if (Math.abs(v - at) < Math.abs(t[i] - at)) i = k; });
    setHover(i);
  };
  const h = hover != null && data[hover];
  return (
    <figure>
      <div ref={box} className="relative" onPointerMove={move} onPointerLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block w-full" style={{ height }} role="img" aria-label={`${label}. Terakhir ${format(data.at(-1).value)}, tertinggi ${format(Math.max(...data.map((d) => d.value)))}.`}>
          <defs><linearGradient id={gid} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#0a8bff" stopOpacity=".28" /><stop offset="1" stopColor="#0a8bff" stopOpacity="0" /></linearGradient></defs>
          {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2={W} y1={H * g} y2={H * g} stroke="#e1ecf7" vectorEffect="non-scaling-stroke" />)}
          <path d={area} fill={`url(#${gid})`} />
          <path d={line} fill="none" stroke="#0768db" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          {h && <line x1={x(t[hover])} x2={x(t[hover])} y1="0" y2={H} stroke="#5a6e89" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
        </svg>
        {h && <div className="pointer-events-none absolute top-0 rounded-lg bg-night px-2.5 py-1.5 text-xs whitespace-nowrap text-white" style={{ left: `${(x(t[hover]) / W) * 100}%`, transform: `translateX(${x(t[hover]) > W / 2 ? 'calc(-100% - 8px)' : '8px'})` }}><b className="tabular-nums">{format(h.value)}</b><br />{date(h.at, timeKind === 'time' ? 'full' : 'date')}</div>}
      </div>
      <figcaption className="mt-1.5 flex justify-between text-xs text-ink-3 tabular-nums"><span>{date(data[0].at, timeKind)}</span><span>{date(data.at(-1).at, timeKind)}</span></figcaption>
    </figure>
  );
}
