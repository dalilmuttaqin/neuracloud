import { MailCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import logo from '../../assets/brand/neuracloud-logo.webp';
import { Brand } from '../../components/Brand.jsx';
import { Button, Notice, PasswordField, Spinner, TextField } from '../../components/ui.jsx';
import { fieldErrors } from '../../hooks/useApi.js';
import { api, SITE_URL } from '../../services/api.js';
import { useAuth } from '../../stores/auth.js';

function Shell({ title, hint, children, foot }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(420px,5fr)_6fr]">
      <div className="flex flex-col px-5 py-6 sm:px-12"><a href={SITE_URL || '/'} className="self-start"><Brand /></a><main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10"><h1 className="text-3xl font-extrabold">{title}</h1>{hint && <p className="mt-2 text-ink-3">{hint}</p>}<div className="mt-7">{children}</div>{foot && <p className="mt-7 text-sm text-ink-2">{foot}</p>}</main></div>
      <div className="hero-sky relative hidden overflow-hidden lg:block"><img src={logo} alt="NeuraCloud, Minecraft Server Hosting" width="1254" height="1254" className="absolute inset-0 size-full object-cover" /></div>
    </div>
  );
}
function useForm(submit) {
  const [state, setState] = useState({ busy: false, error: null, done: false });
  const onSubmit = async (e) => {
    e.preventDefault();
    if (state.busy) return;
    setState({ busy: true, error: null, done: false });
    try { await submit(Object.fromEntries(new FormData(e.target))); setState({ busy: false, error: null, done: true }); }
    catch (error) { setState({ busy: false, error, done: false }); }
  };
  return { ...state, fields: fieldErrors(state.error), onSubmit };
}
const FormError = ({ error, fields }) => error && !Object.keys(fields).length && <Notice tone="bad">{error.message}</Notice>;
const PW_HINT = 'Minimal 10 karakter, memuat huruf dan angka.';

export function Login() {
  const { login } = useAuth();
  const { state, search } = useLocation();
  const f = useForm(login);
  return (
    <Shell title="Masuk" hint="Kelola server Minecraft Anda." foot={<>Belum punya akun? <Link className="link" to={`/register${search}`} state={state}>Daftar</Link></>}>
      <form onSubmit={f.onSubmit} className="space-y-4" noValidate>
        <FormError {...f} />
        <TextField label="Email" name="email" type="email" autoComplete="email" required error={f.fields.email} />
        <PasswordField label="Password" name="password" autoComplete="current-password" required error={f.fields.password} />
        <div className="text-right text-sm"><Link className="link" to="/forgot-password">Lupa password?</Link></div>
        <Button type="submit" loading={f.busy} className="w-full">Masuk</Button>
      </form>
    </Shell>
  );
}
export function Register() {
  const { register } = useAuth();
  const { state, search } = useLocation();
  const f = useForm(register);
  return (
    <Shell title="Buat akun" hint="Satu akun untuk semua server Anda." foot={<>Sudah punya akun? <Link className="link" to={`/login${search}`} state={state}>Masuk</Link></>}>
      <form onSubmit={f.onSubmit} className="space-y-4" noValidate>
        <FormError {...f} />
        <TextField label="Nama" name="name" autoComplete="name" required error={f.fields.name} />
        <TextField label="Email" name="email" type="email" autoComplete="email" required error={f.fields.email} />
        <PasswordField label="Password" name="password" autoComplete="new-password" required hint={PW_HINT} error={f.fields.password} />
        <Button type="submit" loading={f.busy} className="w-full">Buat akun</Button>
      </form>
    </Shell>
  );
}
export function Forgot() {
  const f = useForm((b) => api.post('/auth/forgot-password', b));
  return (
    <Shell title="Reset password" hint="Kami kirim tautan untuk membuat password baru." foot={<Link className="link" to="/login">Kembali ke halaman masuk</Link>}>
      {f.done ? <Notice tone="good" title="Periksa email Anda">Bila email terdaftar, tautan reset sudah dikirim dan berlaku 1 jam.</Notice> : <form onSubmit={f.onSubmit} className="space-y-4" noValidate><FormError {...f} /><TextField label="Email" name="email" type="email" autoComplete="email" required error={f.fields.email} /><Button type="submit" loading={f.busy} className="w-full">Kirim tautan</Button></form>}
    </Shell>
  );
}
export function Reset() {
  const [sp] = useSearchParams();
  const f = useForm(({ password }) => api.post('/auth/reset-password', { token: sp.get('token') ?? '', password }));
  if (f.done) return <Shell title="Password diganti" hint="Semua perangkat lain sudah dikeluarkan dari akun Anda."><Button to="/login" className="w-full">Masuk</Button></Shell>;
  return <Shell title="Password baru" foot={<Link className="link" to="/forgot-password">Minta tautan baru</Link>}><form onSubmit={f.onSubmit} className="space-y-4" noValidate>{f.error && !f.fields.password && <Notice tone="bad">{f.fields.token ? 'Tautan reset tidak lengkap. Buka lagi dari email Anda.' : f.error.message}</Notice>}<PasswordField label="Password baru" name="password" autoComplete="new-password" required hint={PW_HINT} error={f.fields.password} /><Button type="submit" loading={f.busy} className="w-full">Simpan password</Button></form></Shell>;
}
export function Verify() {
  const [sp] = useSearchParams();
  const [state, setState] = useState('busy');
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return; ran.current = true; // token sekali pakai
    api.post('/auth/verify-email', { token: sp.get('token') ?? '' }).then(() => { setState('ok'); if (useAuth.getState().user) useAuth.getState().patchUser({ emailVerified: true }); }, () => setState('fail'));
  }, [sp]);
  return <Shell title="Verifikasi email">{state === 'busy' && <p className="flex items-center gap-2 text-ink-3"><Spinner />Memeriksa tautan</p>}{state === 'ok' && <div className="space-y-5"><Notice tone="good" title="Email terverifikasi">Akun Anda siap dipakai.</Notice><Button to="/dashboard" icon={MailCheck} className="w-full">Buka panel</Button></div>}{state === 'fail' && <div className="space-y-5"><Notice tone="bad" title="Tautan tidak berlaku">Tautan sudah dipakai atau lewat 48 jam. Kirim ulang dari halaman Pengaturan.</Notice><Button to="/settings" variant="soft" className="w-full">Buka pengaturan</Button></div>}</Shell>;
}
export const NotFound = () => <div className="hero-sky grid min-h-dvh place-items-center px-6 text-center text-white"><div><p className="text-7xl font-extrabold">404</p><h1 className="mt-3 text-2xl font-bold">Halaman ini tidak ada</h1><p className="mt-2 text-white/90">Alamatnya mungkin salah ketik atau sudah dipindahkan.</p><Button to="/" variant="chrome" className="mt-7">Ke halaman utama</Button></div></div>;
