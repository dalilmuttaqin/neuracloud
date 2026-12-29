import { Bell, CreditCard, LayoutDashboard, LogOut, Plus, Server, Settings, ShieldCheck } from 'lucide-react';
import { Suspense } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Brand } from '../components/Brand.jsx';
import { Button, SkeletonRows } from '../components/ui.jsx';
import { usePage } from '../hooks/useApi.js';
import { useEvents } from '../hooks/useEvents.js';
import { isStaff, useAuth } from '../stores/auth.js';
import { cx, rupiah } from '../utils/format.js';

const NAV = [['/dashboard', 'Ringkasan', LayoutDashboard], ['/servers', 'Server Saya', Server], ['/billing', 'Tagihan', CreditCard], ['/settings', 'Pengaturan', Settings]];

export function BellLink({ dark }) {
  const { data } = usePage(['notifications'], '/notifications', { page: 1, perPage: 1 }, { refetchInterval: 120_000 });
  const n = data?.meta.unread ?? 0;
  return <Link to="/notifications" aria-label={n ? `${n} notifikasi belum dibaca` : 'Notifikasi'} className={cx('relative grid size-10 place-items-center rounded-xl', dark ? 'text-white hover:bg-white/10' : 'text-ink-2 hover:bg-frost')}><Bell className="size-5" aria-hidden />{n > 0 && <span className="absolute top-1 right-1 grid min-w-4.5 place-items-center rounded-md bg-sun px-1 text-[11px] leading-4.5 font-extrabold text-ink">{n > 9 ? '9+' : n}</span>}</Link>;
}

export default function CustomerLayout() {
  const { user, logout } = useAuth();
  useEvents(true);
  const { pathname } = useLocation();
  const initials = user.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[256px_1fr]">
      <a href="#konten" className="btn btn-primary sr-only z-50 focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Lewati ke konten</a>
      <aside className="no-print sticky top-0 hidden h-dvh flex-col p-5 lg:flex">
        <Link to="/dashboard" className="mb-8 px-1"><Brand /></Link>
        <Button to="/order" icon={Plus} className="mb-6">Buat server</Button>
        <nav aria-label="Menu utama" className="space-y-1">
          {NAV.map(([to, label, Icon]) => <NavLink key={to} to={to} className={({ isActive }) => cx('flex items-center gap-3 rounded-xl px-3.5 py-2.5 font-semibold transition-colors', isActive ? 'bg-white text-sky-deep shadow-clay' : 'text-ink-2 hover:bg-frost')}><Icon className="size-5" aria-hidden />{label}</NavLink>)}
          {isStaff(user) && <Link to="/admin" className="flex items-center gap-3 rounded-xl px-3.5 py-2.5 font-semibold text-ink-2 hover:bg-frost"><ShieldCheck className="size-5" aria-hidden />Panel admin</Link>}
        </nav>
        <div className="mt-auto space-y-3">
          <Link to="/billing" className="block rounded-2xl bg-night p-4 text-white shadow-float"><span className="text-sm text-[#a9c4e6]">Saldo</span><span className="block text-xl font-extrabold tabular-nums">{rupiah(user.balance)}</span></Link>
          <div className="flex items-center gap-3 px-1"><span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-frost text-sm font-extrabold text-sky-deep">{initials}</span><div className="min-w-0 flex-1 text-sm"><p className="truncate font-bold">{user.name}</p><p className="truncate text-ink-3">{user.email}</p></div><button type="button" onClick={logout} title="Keluar" aria-label="Keluar" className="text-ink-3 hover:text-bad"><LogOut className="size-5" /></button></div>
        </div>
      </aside>
      <div className="min-w-0">
        <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-3 bg-snow/85 px-4 py-2.5 backdrop-blur-md sm:px-8 lg:static lg:justify-end lg:bg-transparent lg:pt-5 lg:backdrop-blur-none">
          <Link to="/dashboard" className="lg:hidden"><Brand markClass="size-9" className="text-base" /></Link>
          <span className="flex items-center gap-1"><Link to="/billing" className="rounded-lg px-2.5 py-1.5 text-sm font-bold tabular-nums hover:bg-frost lg:hidden">{rupiah(user.balance)}</Link><BellLink /></span>
        </header>
        <main id="konten" className="mx-auto max-w-6xl px-4 pt-4 pb-28 sm:px-8 lg:pt-1 lg:pb-14"><Suspense fallback={<SkeletonRows rows={5} className="h-24" />}><Outlet /></Suspense></main>
      </div>
      <nav aria-label="Menu utama" className="glass no-print fixed inset-x-3 !bg-white/90 bottom-3 z-40 grid grid-cols-5 items-end rounded-[22px] px-1 pt-2 pb-[max(8px,env(safe-area-inset-bottom))] lg:hidden">
        {[NAV[0], NAV[1], ['/order', 'Buat', Plus], NAV[2], NAV[3]].map(([to, label, Icon]) => {
          const active = pathname.startsWith(to), mid = to === '/order';
          return <Link key={to} to={to} aria-current={active ? 'page' : undefined} className={cx('flex flex-col items-center gap-0.5 rounded-xl py-1 text-[11px] font-bold', active ? 'text-sky-deep' : 'text-ink-2')}><span className={cx('grid h-8 place-items-center rounded-xl', mid ? 'btn-primary w-11 text-white' : 'w-12', active && !mid && 'bg-frost')}><Icon className="size-5" aria-hidden /></span>{label.replace(' Saya', '')}</Link>;
        })}
      </nav>
    </div>
  );
}
