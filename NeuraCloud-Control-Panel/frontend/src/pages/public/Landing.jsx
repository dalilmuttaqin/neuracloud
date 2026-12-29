import 'aos/dist/aos.css';
import AOS from 'aos';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { Archive, ChevronDown, FolderTree, Menu, RefreshCcw, TerminalSquare, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import islandPoster from '../../assets/brand/island.webp';
import logo from '../../assets/brand/neuracloud-logo.webp';
import { Brand } from '../../components/Brand.jsx';
import { PlanBlock, planSpecs } from '../../components/Plan.jsx';
import { Button, ErrorState, Skeleton } from '../../components/ui.jsx';
import { useGet } from '../../hooks/useApi.js';
import { PANEL_URL } from '../../services/api.js';
import { cx, rupiah } from '../../utils/format.js';

gsap.registerPlugin(ScrollTrigger);
const Island = lazy(() => import('../../features/landing/Island.jsx'));
const panel = (p) => `${PANEL_URL}${p}`;
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Atribut animasi scroll; kosong bila pengguna meminta gerakan dikurangi, agar konten tidak pernah tersembunyi. */
const reveal = (i) => (reduced() ? {} : { 'data-aos': 'fade-up', 'data-aos-delay': i * 80 });
const LINKS = [['#fitur', 'Fitur'], ['#harga', 'Harga'], ['#cara-kerja', 'Cara kerja'], ['#faq', 'FAQ']];

function Nav() {
  const [open, setOpen] = useState(false);
  return (
    <header className="fixed inset-x-0 top-3 z-40 px-3 sm:top-5">
      <nav aria-label="Navigasi utama" className="glass mx-auto max-w-5xl rounded-[24px] p-2 pl-3">
        <div className="flex items-center justify-between gap-4"><a href="#top"><Brand markClass="size-9" /></a><div className="hidden items-center gap-1 md:flex">{LINKS.map(([h, l]) => <a key={h} href={h} className="rounded-xl px-3.5 py-2 font-semibold text-ink-2 hover:bg-white/70 hover:text-ink">{l}</a>)}</div><div className="flex items-center gap-1"><Button variant="ghost" href={panel('/login')} className="max-sm:hidden">Masuk</Button><Button href={panel('/order')} className="rounded-2xl">Buat server</Button><button type="button" aria-label={open ? 'Tutup menu' : 'Buka menu'} aria-expanded={open} onClick={() => setOpen(!open)} className="grid size-10 place-items-center rounded-xl hover:bg-white/70 md:hidden">{open ? <X className="size-5" /> : <Menu className="size-5" />}</button></div></div>
        {open && <div className="grid gap-1 border-t border-line/70 px-1 pt-2 pb-1 md:hidden">{[...LINKS, [panel('/login'), 'Masuk']].map(([h, l]) => <a key={h} href={h} onClick={() => setOpen(false)} className="rounded-xl px-3 py-2.5 font-semibold hover:bg-white/70">{l}</a>)}</div>}
      </nav>
    </header>
  );
}

function Hero() {
  const [three, setThree] = useState(false), [ready, setReady] = useState(false);
  // Gambar diam tampil seketika; adegan 3D baru dimuat setelah halaman selesai dan hanya bila perangkat mendukung.
  useEffect(() => {
    if (reduced() || navigator.connection?.saveData || (navigator.hardwareConcurrency ?? 4) < 4 || !window.WebGL2RenderingContext) return undefined;
    const start = () => setThree(true);
    const id = window.requestIdleCallback ? requestIdleCallback(start, { timeout: 2500 }) : setTimeout(start, 1200);
    return () => (window.cancelIdleCallback ? cancelIdleCallback(id) : clearTimeout(id));
  }, []);
  return (
    <section id="top" className="hero-sky relative overflow-hidden text-white">
      <div className="mx-auto grid max-w-7xl items-center gap-4 px-5 pt-28 pb-14 sm:px-8 lg:min-h-[min(100dvh,860px)] lg:grid-cols-[1.02fr_1fr] lg:pt-24">
        <div className="relative z-10 max-w-2xl"><h1 className="hero-line text-[clamp(2.5rem,4.6vw,4.1rem)] leading-[1.02] font-extrabold tracking-[-0.035em]">Rumah untuk dunia Minecraft Anda</h1><p className="hero-line mt-6 max-w-md text-lg leading-relaxed text-white">Pilih paket dan software. Server dipasang otomatis, lalu Anda kelola console, file, dan backup dari satu panel.</p><div className="hero-line mt-8 flex flex-wrap gap-3"><Button variant="chrome" href="#harga" className="min-h-12 px-6 text-base">Lihat paket</Button><Button href="#fitur" className="min-h-12 bg-white/15 bg-none px-6 text-base text-white shadow-none hover:bg-white/25">Isi panelnya</Button></div></div>
        <div className="relative mx-auto aspect-square w-full max-w-[640px] lg:-mr-10 lg:max-w-none"><img src={islandPoster} alt="Pulau voxel: penambang di gua, petani di ladang gandum, dan pekerja yang sedang membangun rak server" width="1200" height="1200" fetchPriority="high" className={cx('absolute inset-0 size-full object-contain transition-opacity duration-500', ready && 'opacity-0')} />{three && <Suspense fallback={null}><div className={cx('absolute inset-0 transition-opacity duration-500', !ready && 'opacity-0')}><Island onReady={() => setReady(true)} /></div></Suspense>}</div>
      </div>
      <svg viewBox="0 0 1440 48" preserveAspectRatio="none" className="absolute inset-x-0 -bottom-px h-8 w-full text-snow sm:h-12" aria-hidden shapeRendering="crispEdges"><path fill="currentColor" d="M0 48V32h90V16h110v16h140V8h80v16h170v12h120V20h150v12h90V12h110v20h160V20h100v12h120v16Z" /></svg>
    </section>
  );
}

const SOFTWARE = ['Paper', 'Purpur', 'Spigot', 'Fabric', 'Forge', 'Vanilla'];
function Intro() {
  return <section className="mx-auto max-w-7xl px-5 pt-20 sm:px-8"><div className="grid gap-10 lg:grid-cols-[1.1fr_1fr] lg:items-end"><h2 className="text-3xl font-extrabold sm:text-[44px]">Satu server, satu container, resource milik Anda sendiri</h2><p className="max-w-lg text-lg leading-relaxed text-ink-2">Setiap server berjalan di container terpisah dengan batas RAM, CPU, dan storage sesuai paket. Anda bebas memilih software dan menggantinya kapan saja tanpa kehilangan world.</p></div><ul className="mt-10 flex flex-wrap gap-2.5" aria-label="Software yang didukung">{SOFTWARE.map((s) => <li key={s} className="surface rounded-2xl px-5 py-3 text-lg font-bold">{s}</li>)}</ul></section>;
}

/** Contoh tampilan panel yang jelas ditandai sebagai contoh. */
function ConsoleDemo() {
  const ref = useRef(null);
  const LINES = [['#8fabd0', 'Memasang Paper'], ['#dce8f6', 'Starting minecraft server on *:25565'], ['#dce8f6', 'Preparing level "world"'], ['#7ee8b8', 'Done! For help, type "help"'], ['#79e7f7', '> whitelist add Raka'], ['#dce8f6', 'Added Raka to the whitelist']];
  useLayoutEffect(() => {
    if (reduced()) return undefined;
    const ctx = gsap.context(() => gsap.from('.cl', { autoAlpha: 0, duration: 0.01, stagger: 0.42, scrollTrigger: { trigger: ref.current, start: 'top 75%', once: true } }), ref);
    return () => ctx.revert();
  }, []);
  return <figure ref={ref} className="overflow-hidden rounded-3xl bg-night shadow-float"><div className="min-h-64 p-6 font-mono text-[13px] leading-7 sm:text-sm sm:leading-8">{LINES.map(([c, t]) => <p key={t} className="cl" style={{ color: c }}>{t}</p>)}</div><figcaption className="border-t border-white/10 px-6 py-3 text-sm text-[#a9c4e6]">Contoh output console</figcaption></figure>;
}
function Features() {
  const small = [[FolderTree, 'File manager', 'Edit konfigurasi, unggah plugin, kompres, dan ekstrak langsung di browser. SFTP tersedia untuk file besar.'], [Archive, 'Backup terjadwal', 'Atur jadwal harian atau mingguan, kunci backup penting, dan pulihkan saat dibutuhkan.'], [RefreshCcw, 'Ganti software', 'Pindah dari Paper ke Fabric atau naik versi lewat satu halaman. Versi Java dipilih otomatis.']];
  return (
    <section id="fitur" className="mx-auto max-w-7xl scroll-mt-24 px-5 pt-28 sm:px-8">
      <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.15fr]"><div><TerminalSquare className="mb-5 size-9 text-sky" aria-hidden /><h2 className="text-3xl font-extrabold sm:text-[40px]">Console yang hidup, bukan log yang dimuat ulang</h2><p className="mt-5 max-w-md text-lg leading-relaxed text-ink-2">Output server mengalir langsung ke browser. Kirim perintah, lihat pemakaian CPU dan RAM, atau nyalakan ulang server dari ponsel.</p></div><ConsoleDemo /></div>
      <ul className="mt-14 grid gap-x-10 gap-y-9 border-t-2 border-line pt-10 md:grid-cols-3">{small.map(([I, t, d]) => <li key={t}><I className="mb-3 size-7 text-sky" aria-hidden /><h3 className="text-xl font-bold">{t}</h3><p className="mt-2 leading-relaxed text-ink-2">{d}</p></li>)}</ul>
    </section>
  );
}

function Pricing() {
  const q = useGet(['plans'], '/plans');
  return (
    <section id="harga" className="mx-auto max-w-7xl scroll-mt-24 px-5 pt-28 sm:px-8">
      <h2 className="text-3xl font-extrabold sm:text-[44px]">Harga</h2><p className="mt-3 max-w-xl text-lg text-ink-2">Bayar di muka, tanpa tagihan otomatis. Perpanjang hanya bila Anda masih memakainya.</p>
      <div className="mt-10">{q.isPending ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-96" />)}</div> : q.isError ? <ErrorState error={q.error} retry={q.refetch} /> : !q.data.length ? <p className="surface p-8 text-center text-ink-2">Paket sedang disiapkan. Silakan kembali lagi nanti.</p> : (
        <ul className="grid items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-4">{q.data.map((p, i) => (
          <li key={p.id} {...reveal(i)} className={cx('flex flex-col rounded-3xl p-6', p.isFeatured ? 'bg-night text-white shadow-float' : 'surface')}><PlanBlock index={i} /><h3 className="mt-5 text-2xl font-extrabold">{p.name}</h3><p className={cx('mt-1.5 min-h-12 leading-snug', p.isFeatured ? 'text-[#b9cfe9]' : 'text-ink-3')}>{p.description}</p><p className="mt-5 flex flex-wrap items-baseline gap-x-2"><span className="text-[32px] leading-none font-extrabold">{rupiah(p.price)}</span><span className={p.isFeatured ? 'text-[#b9cfe9]' : 'text-ink-3'}>per {p.durationDays} hari</span></p><ul className={cx('mt-6 mb-7 space-y-2.5 border-t pt-5', p.isFeatured ? 'border-white/15' : 'border-line')}>{planSpecs(p).map((s, k) => <li key={s} className={k < 3 ? 'font-bold' : p.isFeatured ? 'text-[#b9cfe9]' : 'text-ink-2'}>{s}</li>)}</ul>{p.available ? <Button variant={p.isFeatured ? 'chrome' : 'soft'} href={panel(`/order?plan=${p.id}`)} className="mt-auto w-full">Pilih {p.name}</Button> : <Button variant="soft" disabled className="mt-auto w-full">Stok habis</Button>}</li>))}</ul>)}</div>
    </section>
  );
}
function Performance() {
  const rows = [['CPU dan RAM tidak dibagi diam‑diam', 'Batas resource diterapkan di tingkat container, jadi server tetangga tidak memakan jatah Anda.'], ["Aikar's flags sekali klik", 'Pengaturan JVM yang banyak dipakai komunitas untuk mengurangi lag dari garbage collector.'], ['Heap dihitung otomatis', 'Sebagian RAM disisakan untuk kebutuhan di luar heap agar server tidak dihentikan karena kehabisan memori.'], ['Grafik sampai 7 hari', 'Lihat kapan CPU atau RAM mulai penuh sebelum pemain merasakannya.']];
  return <section className="mt-28 bg-night text-white"><div className="mx-auto grid max-w-7xl gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[1fr_1.4fr]"><h2 className="text-3xl font-extrabold sm:text-[40px]">Dibuat untuk TPS yang stabil</h2><dl className="grid gap-x-10 gap-y-9 sm:grid-cols-2">{rows.map(([t, d]) => <div key={t}><dt className="text-xl font-bold">{t}</dt><dd className="mt-2 leading-relaxed text-[#b9cfe9]">{d}</dd></div>)}</dl></div></section>;
}
function Steps() {
  const steps = [['Pilih paket dan software', 'Tentukan RAM, software, dan versi Minecraft. Beri nama servernya.'], ['Bayar', 'Pakai saldo atau metode pembayaran yang tersedia. Pembayaran diverifikasi sistem.'], ['Server dipasang', 'Node dengan ruang paling longgar dipilih, lalu software diunduh dan dipasang.'], ['Bagikan alamatnya', 'Salin alamat server dari panel dan ajak teman Anda masuk.']];
  return <section id="cara-kerja" className="mx-auto max-w-7xl scroll-mt-24 px-5 pt-24 sm:px-8"><h2 className="text-3xl font-extrabold sm:text-[44px]">Dari pilih paket sampai bisa dimainkan</h2><ol className="mt-12 grid gap-8 md:grid-cols-4">{steps.map(([t, d], i) => <li key={t} className="relative" {...reveal(i)}><span aria-hidden className="mb-5 flex items-center gap-3"><span className="grid size-12 place-items-center rounded-[14px] bg-gradient-to-b from-[#1b86f5] to-sky-deep text-xl font-extrabold text-white shadow-clay-sm">{i + 1}</span>{i < 3 && <span className="hidden h-1.5 flex-1 bg-[repeating-linear-gradient(90deg,var(--color-line)_0_12px,transparent_12px_20px)] md:block" />}</span><h3 className="text-xl font-bold">{t}</h3><p className="mt-2 leading-relaxed text-ink-2">{d}</p></li>)}</ol></section>;
}
function Faq() {
  const { data } = useGet(['public-info'], '/public-info');
  const x = data?.expiration;
  const items = [
    ['Apakah saya bisa memakai plugin dan mod sendiri?', 'Bisa. Pakai Paper, Purpur, atau Spigot untuk plugin, dan Fabric atau Forge untuk mod. Unggah filenya lewat file manager atau SFTP.'],
    ['Apa yang terjadi saat masa aktif berakhir?', x ? `Kami mengirim pengingat lebih dulu. Setelah ${x.graceDays} hari melewati masa aktif, server dibekukan tetapi file Anda tetap tersimpan${x.autoDelete ? ` selama ${x.retentionDays} hari` : ''}. Perpanjang untuk menyalakannya lagi.` : 'Kami mengirim pengingat lebih dulu. Server kemudian dibekukan, dan file Anda tetap tersimpan sesuai masa retensi.'],
    ['Metode pembayaran apa yang tersedia?', data?.paymentMethods.length ? `${data.paymentMethods.join(', ')}, dan saldo NeuraCloud.` : 'Saldo NeuraCloud. Metode lain ditampilkan saat Anda melakukan pembayaran.'],
    ['Bisakah saya mengganti versi Minecraft nanti?', 'Bisa, dari halaman Software. World dan plugin tidak dihapus. Buat backup lebih dulu, terutama bila Anda menurunkan versi.'],
    ['Di mana lokasi servernya?', data?.locations.length ? `Saat ini tersedia di ${data.locations.join(', ')}.` : 'Lokasi node ditampilkan di halaman server setelah server Anda dibuat.'],
  ];
  return <section id="faq" className="mx-auto grid max-w-7xl scroll-mt-24 gap-10 px-5 pt-28 sm:px-8 lg:grid-cols-[1fr_1.7fr]"><h2 className="text-3xl font-extrabold sm:text-[44px]">Pertanyaan yang sering muncul</h2><div className="divide-y-2 divide-line border-y-2 border-line">{items.map(([q, a]) => <details key={q} className="group"><summary className="flex cursor-pointer list-none items-center justify-between gap-5 py-5 text-lg font-bold [&::-webkit-details-marker]:hidden">{q}<ChevronDown className="size-5 shrink-0 text-sky transition-transform group-open:rotate-180" aria-hidden /></summary><p className="max-w-2xl pb-6 leading-relaxed text-ink-2">{a}</p></details>)}</div></section>;
}
function Closing() {
  const { data } = useGet(['public-info'], '/public-info');
  const s = data?.support ?? {};
  return (
    <>
      <section className="mx-auto max-w-7xl px-3 pt-28 sm:px-8"><div className="hero-sky grid items-center gap-8 overflow-hidden rounded-[32px] text-white shadow-float lg:grid-cols-[1.4fr_1fr]"><div className="px-7 py-12 sm:px-14 sm:py-16"><h2 className="text-3xl font-extrabold sm:text-5xl">Dunia Anda tinggal dinyalakan</h2><p className="mt-4 max-w-md text-lg">Buat akun, pilih paket, dan server pertama Anda dipasang otomatis.</p><Button variant="chrome" href={panel('/order')} className="mt-8 min-h-12 px-6 text-base">Buat server</Button></div><img src={logo} alt="Logo NeuraCloud" loading="lazy" width="1254" height="1254" className="hidden aspect-square size-full object-cover lg:block" /></div></section>
      <footer className="mx-auto max-w-7xl px-5 pt-20 pb-10 sm:px-8"><div className="flex flex-wrap justify-between gap-10"><div><Brand /><p className="mt-3 max-w-xs text-ink-3">Hosting server Minecraft.</p></div><div className="flex flex-wrap gap-14"><div><p className="mb-3 font-bold">Panel</p><ul className="space-y-2 text-ink-2"><li><a className="hover:text-sky" href={panel('/login')}>Masuk</a></li><li><a className="hover:text-sky" href={panel('/register')}>Daftar</a></li><li><a className="hover:text-sky" href="#harga">Harga</a></li></ul></div>{(s.email || s.whatsapp || s.discord) && <div><p className="mb-3 font-bold">Dukungan</p><ul className="space-y-2 text-ink-2">{s.email && <li><a className="hover:text-sky" href={`mailto:${s.email}`}>{s.email}</a></li>}{s.whatsapp && <li><a className="hover:text-sky" href={`https://wa.me/${s.whatsapp.replace(/\D/g, '')}`}>WhatsApp</a></li>}{/^https:\/\//.test(s.discord) && <li><a className="hover:text-sky" href={s.discord}>Discord</a></li>}</ul></div>}</div></div><p className="mt-14 border-t border-line pt-6 text-sm text-ink-3">© {new Date().getFullYear()} NeuraCloud. Tidak berafiliasi dengan Mojang atau Microsoft. Minecraft adalah merek dagang Mojang Synergies AB.</p></footer>
    </>
  );
}

export default function Landing() {
  const root = useRef(null);
  useLayoutEffect(() => {
    if (reduced()) return undefined;
    const ctx = gsap.context(() => gsap.from('.hero-line', { y: 26, autoAlpha: 0, duration: 0.8, ease: 'power3.out', stagger: 0.09 }), root);
    return () => ctx.revert();
  }, []);
  useEffect(() => {
    if (reduced()) return undefined;
    AOS.init({ once: true, duration: 550, offset: 60 });
    if ( window.matchMedia('(pointer: coarse)').matches) return undefined;
    const lenis = new Lenis({ anchors: { offset: -80 } });
    lenis.on('scroll', ScrollTrigger.update);
    const tick = (t) => lenis.raf(t * 1000);
    gsap.ticker.add(tick);
    return () => { gsap.ticker.remove(tick); lenis.destroy(); };
  }, []);
  // Paket datang belakangan dari API, jadi posisi elemen dihitung ulang.
  const plans = useGet(['plans'], '/plans');
  useEffect(() => { if (reduced()) return; AOS.refreshHard(); ScrollTrigger.refresh(); }, [plans.data]);
  return <div ref={root} className="overflow-x-clip"><Nav /><main><Hero /><Intro /><Features /><Pricing /><Performance /><Steps /><Faq /><Closing /></main></div>;
}
