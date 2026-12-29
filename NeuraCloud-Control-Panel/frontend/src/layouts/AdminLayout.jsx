import { Activity, Archive, Boxes, ClipboardList, Cog, CreditCard, Gauge, HardDrive, LayoutDashboard, LogOut, Menu, Package, Server, Ticket, UserRound, Users, X } from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Brand } from '../components/Brand.jsx';
import { SkeletonRows } from '../components/ui.jsx';
import { useEvents } from '../hooks/useEvents.js';
import { useAuth } from '../stores/auth.js';
import { cx } from '../utils/format.js';
import { ROLE } from '../utils/labels.js';
import { BellLink } from './CustomerLayout.jsx';

const GROUPS = [
  [null, [['/admin', 'Ringkasan', LayoutDashboard, 'monitoring.view']]],
  ['Pelanggan', [['/admin/users', 'Pengguna', Users, 'users.view'], ['/admin/servers', 'Server', Server, 'servers.view'], ['/admin/backups', 'Backup', Archive, 'backups.view']]],
  ['Penjualan', [['/admin/orders', 'Order', ClipboardList, 'orders.view'], ['/admin/payments', 'Pembayaran', CreditCard, 'payments.view'], ['/admin/products', 'Paket & software', Package, 'products.manage'], ['/admin/vouchers', 'Voucher', Ticket, 'vouchers.manage']]],
  ['Infrastruktur', [['/admin/nodes', 'Node', HardDrive, 'nodes.view'], ['/admin/automation', 'Automation', Boxes, 'automation.view'], ['/admin/monitoring', 'Monitoring', Gauge, 'monitoring.view'], ['/admin/audit', 'Audit log', Activity, 'audit.view'], ['/admin/settings', 'Pengaturan', Cog, 'settings.manage']]],
];

function Nav() {
  const { user, logout } = useAuth();
  return (
    <>
      <nav aria-label="Menu admin" className="scroll-thin -mx-2 flex-1 space-y-5 overflow-y-auto px-2 pb-4">
        {GROUPS.map(([title, items]) => {
          const list = items.filter((i) => user.permissions.includes(i[3]));
          return list.length > 0 && <div key={title ?? 'top'}>{title && <p className="mb-1.5 px-3 text-[13px] font-semibold text-[#8fabd0]">{title}</p>}{list.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === '/admin'} className={({ isActive }) => cx('flex items-center gap-3 rounded-xl px-3 py-2 text-[14px] font-semibold transition-colors', isActive ? 'bg-gradient-to-b from-[#1b7ff0] to-sky-deep text-white shadow-[0_1px_0_rgb(255_255_255/.35)_inset]' : 'text-[#cfdff2] hover:bg-white/8')}><Icon className="size-4.5" aria-hidden />{label}</NavLink>)}</div>;
        })}
      </nav>
      <div className="border-t border-white/10 pt-4 text-sm"><Link to="/dashboard" className="mb-3 flex items-center gap-3 rounded-xl px-3 py-2 font-semibold text-[#cfdff2] hover:bg-white/8"><UserRound className="size-4.5" aria-hidden />Tampilan customer</Link><div className="flex items-center gap-3 px-3"><div className="min-w-0 flex-1"><p className="truncate font-bold text-white">{user.name}</p><p className="text-[#8fabd0]">{ROLE[user.role]}</p></div><button type="button" onClick={logout} aria-label="Keluar" title="Keluar" className="text-[#8fabd0] hover:text-white"><LogOut className="size-5" /></button></div></div>
    </>
  );
}

export default function AdminLayout() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEvents(true);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => { document.body.style.overflow = open ? 'hidden' : ''; return () => { document.body.style.overflow = ''; }; }, [open]);
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col bg-night px-4 py-5 lg:flex"><Link to="/admin" className="mb-6 px-1"><Brand light /></Link><Nav /></aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between bg-night px-4 py-2 lg:hidden"><button type="button" onClick={() => setOpen(true)} aria-label="Buka menu" aria-expanded={open} className="grid size-10 place-items-center rounded-xl text-white hover:bg-white/10"><Menu className="size-6" /></button><Brand light markClass="size-8" className="text-base" /><BellLink dark /></header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-8 lg:py-8"><Suspense fallback={<SkeletonRows rows={5} className="h-24" />}><Outlet /></Suspense></main>
      </div>
      {open && <div className="fixed inset-0 z-40 bg-night/60 lg:hidden" onClick={(e) => e.target === e.currentTarget && setOpen(false)}><aside className="flex h-dvh w-[280px] max-w-[85vw] flex-col bg-night px-4 py-4"><div className="mb-5 flex items-center justify-between"><Brand light /><button type="button" onClick={() => setOpen(false)} aria-label="Tutup menu" className="grid size-10 place-items-center rounded-xl text-white hover:bg-white/10"><X className="size-5" /></button></div><Nav /></aside></div>}
    </div>
  );
}
