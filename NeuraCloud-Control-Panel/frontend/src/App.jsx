import { Component, lazy, Suspense, useEffect } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { LoadingScreen } from './components/Brand.jsx';
import { Button, ErrorState } from './components/ui.jsx';
import { PANEL_URL } from './services/api.js';
import { isStaff, useAuth } from './stores/auth.js';

const named = (load, name) => lazy(() => load().then((m) => ({ default: m[name] })));
const Landing = lazy(() => import('./pages/public/Landing.jsx'));
const authPages = () => import('./pages/public/AuthPages.jsx');
const [Login, Register, Forgot, Reset, Verify, NotFound] = ['Login', 'Register', 'Forgot', 'Reset', 'Verify', 'NotFound'].map((n) => named(authPages, n));
const CustomerLayout = lazy(() => import('./layouts/CustomerLayout.jsx'));
const Dashboard = lazy(() => import('./pages/customer/Dashboard.jsx'));
const Servers = lazy(() => import('./pages/customer/Servers.jsx'));
const ServerDetail = lazy(() => import('./pages/customer/ServerDetail.jsx'));
const Order = lazy(() => import('./pages/customer/Order.jsx'));
const billing = () => import('./pages/customer/Billing.jsx');
const [Billing, OrderPage, PaymentPage] = ['Billing', 'OrderPage', 'PaymentPage'].map((n) => named(billing, n));
const account = () => import('./pages/customer/Account.jsx');
const [Settings, Notifications, Activity] = ['Settings', 'Notifications', 'Activity'].map((n) => named(account, n));

const AdminLayout = lazy(() => import('./layouts/AdminLayout.jsx'));
const Overview = lazy(() => import('./pages/admin/Overview.jsx'));
const people = () => import('./pages/admin/Users.jsx');
const [Users, UserDetail] = ['Users', 'UserDetail'].map((n) => named(people, n));
const AdminServers = lazy(() => import('./pages/admin/Servers.jsx'));
const nodes = () => import('./pages/admin/Nodes.jsx');
const [Nodes, NodeDetail] = ['Nodes', 'NodeDetail'].map((n) => named(nodes, n));
const Products = lazy(() => import('./pages/admin/Products.jsx'));
const sales = () => import('./pages/admin/Sales.jsx');
const [Orders, OrderDetail, Payments, Vouchers] = ['Orders', 'OrderDetail', 'Payments', 'Vouchers'].map((n) => named(sales, n));
const ops = () => import('./pages/admin/Operations.jsx');
const [Backups, Automation, Monitoring, AuditLogs] = ['Backups', 'Automation', 'Monitoring', 'AuditLogs'].map((n) => named(ops, n));
const SystemSettings = lazy(() => import('./pages/admin/SystemSettings.jsx'));

class Boundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    // Terjadi saat versi baru dirilis selagi tab lama masih terbuka.
    return <div className="grid min-h-dvh place-items-center"><ErrorState error={{ message: 'Halaman gagal ditampilkan. Muat ulang untuk mengambil versi terbaru.' }} retry={() => window.location.reload()} /></div>;
  }
}

/** Sesi hanya dipulihkan ketika halaman panel dibuka; landing page tidak memanggil endpoint auth. */
function Session() {
  const { status, restore } = useAuth();
  useEffect(() => { if (useAuth.getState().status === 'loading') restore(); }, [restore]);
  if (status === 'loading') return <LoadingScreen />;
  if (status === 'offline') return <div className="grid min-h-dvh place-items-center"><ErrorState error={{ message: 'Tidak dapat terhubung ke NeuraCloud. Periksa koneksi internet Anda.' }} retry={restore} /></div>;
  return <Outlet />;
}
function Private({ staff }) {
  const user = useAuth((s) => s.user);
  const loc = useLocation();
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (staff && !isStaff(user)) return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}
function Guest() {
  const user = useAuth((s) => s.user);
  const loc = useLocation();
  return user ? <Navigate to={loc.state?.from ?? new URLSearchParams(loc.search).get('next')?.replace(/^(?!\/(?!\/)).*/, '') ?? (isStaff(user) ? '/admin' : '/dashboard')} replace /> : <Outlet />;
}
export const Guarded = ({ need, children }) => (useAuth((s) => s.user?.permissions?.includes(need)) ? children : <div className="py-16"><ErrorState error={{ message: 'Akun Anda tidak memiliki akses ke halaman ini.' }} /><div className="text-center"><Button to="/admin" variant="soft">Kembali ke ringkasan</Button></div></div>);

const onPanelHost = PANEL_URL && window.location.origin === PANEL_URL;
function ScrollTop() { const { pathname } = useLocation(); useEffect(() => { window.scrollTo(0, 0); }, [pathname]); return null; }

export default function App() {
  const g = (need, el) => <Guarded need={need}>{el}</Guarded>;
  return (
    <Boundary>
      <ScrollTop />
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
          <Route path="/" element={onPanelHost ? <Navigate to="/dashboard" replace /> : <Landing />} />
          <Route element={<Session />}>
            <Route element={<Guest />}>
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/forgot-password" element={<Forgot />} />
            </Route>
            <Route path="/reset-password" element={<Reset />} />
            <Route path="/verify-email" element={<Verify />} />
            <Route element={<Private />}>
              <Route element={<CustomerLayout />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/servers" element={<Servers />} />
                <Route path="/servers/:id/:tab?" element={<ServerDetail />} />
                <Route path="/order" element={<Order />} />
                <Route path="/billing" element={<Billing />} />
                <Route path="/billing/orders/:number" element={<OrderPage />} />
                <Route path="/billing/payments/:reference" element={<PaymentPage />} />
                <Route path="/notifications" element={<Notifications />} />
                <Route path="/activity" element={<Activity />} />
                <Route path="/settings" element={<Settings />} />
              </Route>
            </Route>
            <Route element={<Private staff />}>
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={g('monitoring.view', <Overview />)} />
                <Route path="users" element={g('users.view', <Users />)} />
                <Route path="users/:id" element={g('users.view', <UserDetail />)} />
                <Route path="servers" element={g('servers.view', <AdminServers />)} />
                <Route path="nodes" element={g('nodes.view', <Nodes />)} />
                <Route path="nodes/:id" element={g('nodes.view', <NodeDetail />)} />
                <Route path="products" element={g('products.manage', <Products />)} />
                <Route path="orders" element={g('orders.view', <Orders />)} />
                <Route path="orders/:number" element={g('orders.view', <OrderDetail />)} />
                <Route path="payments" element={g('payments.view', <Payments />)} />
                <Route path="vouchers" element={g('vouchers.manage', <Vouchers />)} />
                <Route path="backups" element={g('backups.view', <Backups />)} />
                <Route path="automation" element={g('automation.view', <Automation />)} />
                <Route path="monitoring" element={g('monitoring.view', <Monitoring />)} />
                <Route path="audit" element={g('audit.view', <AuditLogs />)} />
                <Route path="settings" element={g('settings.manage', <SystemSettings />)} />
              </Route>
            </Route>
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </Boundary>
  );
}
