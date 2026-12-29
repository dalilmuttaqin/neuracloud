import { cx } from '../utils/format.js';
import { SelectField } from './ui.jsx';

/** value: { software, version } */
export function SoftwarePicker({ list, value, onChange, name = 'software' }) {
  const cur = list.find((s) => s.slug === value.software);
  return (
    <div className="space-y-5">
      <fieldset><legend className="mb-2 text-sm font-semibold">Software</legend><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.map((s) => <label key={s.slug} className={cx('relative block cursor-pointer rounded-2xl border-2 p-4 transition-colors has-focus-visible:outline-3 has-focus-visible:outline-azure/60', !s.versions.length && 'pointer-events-none opacity-50', value.software === s.slug ? 'border-sky bg-[#eef6ff]' : 'border-transparent bg-snow hover:bg-frost')}><input type="radio" name={name} className="sr-only" checked={value.software === s.slug} disabled={!s.versions.length} onChange={() => onChange({ software: s.slug, version: s.versions.some((v) => v.version === value.version) ? value.version : s.versions[0].version })} /><b>{s.name}</b><span className="mt-0.5 block text-[13px] leading-snug text-ink-3">{s.versions.length ? s.description : 'Belum ada versi tersedia'}</span></label>)}</div></fieldset>
      {cur && <SelectField label="Versi Minecraft" className="max-w-xs" hint={`Memakai Java ${cur.versions.find((v) => v.version === value.version)?.java ?? '-'}`} value={value.version} onChange={(e) => onChange({ ...value, version: e.target.value })} options={cur.versions.map((v) => [v.version, v.version])} />}
    </div>
  );
}
