import { z } from 'zod';

const text = (min, max, label) => z.string({ error: `${label} wajib diisi.` }).trim().min(min, `${label} minimal ${min} karakter.`).max(max, `${label} maksimal ${max} karakter.`);
export const password = z.string({ error: 'Password wajib diisi.' }).min(10, 'Password minimal 10 karakter.').max(128, 'Password maksimal 128 karakter.')
  .refine((v) => /[a-zA-Z]/.test(v) && /\d/.test(v), 'Password harus memuat huruf dan angka.');
const email = z.string({ error: 'Email wajib diisi.' }).trim().toLowerCase().max(191).pipe(z.email('Format email tidak valid.'));
const int = (min, max, label = 'Nilai') => z.coerce.number({ error: `${label} harus berupa angka.` }).int(`${label} harus bilangan bulat.`).min(min, `${label} minimal ${min}.`).max(max, `${label} maksimal ${max}.`);
const flag = z.enum(['true', 'false']).transform((v) => v === 'true').optional();
const page = { page: int(1, 100_000).default(1), perPage: int(1, 100).default(20) };
const search = z.string().trim().max(100).optional().transform((v) => v || undefined);
const token = z.string().min(20).max(200);
const voucherCode = z.string().trim().max(32).optional().transform((v) => v || undefined);
const serverName = text(3, 64, 'Nama server').regex(/^[\p{L}\p{N} ._'()&+#-]+$/u, 'Nama server memuat karakter yang tidak diizinkan.');
const method = z.string().regex(/^[a-z_]{2,32}$/);
const idem = z.string().regex(/^[\w-]{8,80}$/).optional();
const opt = (v) => z.preprocess((x) => (x === '' || x === undefined ? undefined : x), v.optional());

export const v = {
  page: z.object(page),
  id: z.object({ id: int(1, 2 ** 31) }),
  serverId: z.object({ id: z.string().regex(/^([0-9a-f]{8}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/, 'ID server tidak valid.') }).loose(),
  uuid: z.object({ id: z.uuid('ID tidak valid.') }),
  number: z.object({ id: z.string().regex(/^[A-Z]{3}-\d{6}-[A-Z0-9]{6}$/, 'Nomor tidak valid.') }),

  register: z.object({ name: text(2, 100, 'Nama'), email, password }),
  login: z.object({ email, password: z.string().min(1, 'Password wajib diisi.').max(128) }),
  forgot: z.object({ email }),
  reset: z.object({ token, password }),
  token: z.object({ token }),
  profile: z.object({ name: text(2, 100, 'Nama'), phone: z.string().trim().regex(/^(\+?[0-9 -]{8,20})?$/, 'Nomor telepon tidak valid.').optional().transform((x) => x || null) }),
  prefs: z.object({ emailServer: z.boolean(), emailBilling: z.boolean(), emailExpiry: z.boolean() }),
  changePassword: z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }),
  notifications: z.object({ ...page, unread: flag }),
  markRead: z.object({ ids: z.array(z.number().int()).max(200).optional() }),

  command: z.object({ command: z.string().trim().min(1, 'Perintah kosong.').max(2000).regex(/^[^\r\n]*$/, 'Perintah harus satu baris.') }),
  rename: z.object({ name: serverName }),
  startup: z.object({ jvmPreset: z.enum(['standard', 'aikar']).optional(), javaVersion: z.number().int().nullable().optional(), crashDetection: z.boolean().optional() }).strict(),
  reinstall: z.object({ software: z.string().max(32).optional(), version: z.string().max(32).optional() }).refine((b) => Boolean(b.software) === Boolean(b.version), 'Pilih software beserta versinya.'),
  range: z.object({ range: z.enum(['1h', '6h', '24h', '7d']).default('1h') }),

  directory: z.object({ directory: z.string().default('/') }),
  file: z.object({ file: z.string().min(1) }),
  upload: z.object({ directory: z.string().default('/'), name: z.string().min(1) }),
  fileAction: z.discriminatedUnion('action', [
    z.object({ action: z.literal('mkdir'), root: z.string().default('/'), name: z.string() }),
    z.object({ action: z.literal('copy'), file: z.string() }),
    z.object({ action: z.literal('compress'), root: z.string().default('/'), files: z.array(z.string()).min(1).max(200) }),
    z.object({ action: z.literal('extract'), root: z.string().default('/'), file: z.string() }),
    z.object({ action: z.literal('move'), root: z.string().default('/'), files: z.array(z.object({ from: z.string(), to: z.string() })).min(1).max(200) }),
  ], { error: 'Aksi file tidak dikenal.' }),
  fileWrite: z.object({ file: z.string().min(1), content: z.string().max(4 * 1024 * 1024, 'Editor mendukung file hingga 4 MB.') }),
  fileDelete: z.object({ root: z.string().default('/'), files: z.array(z.string()).min(1).max(200) }),

  backup: z.object({ name: text(1, 100, 'Nama backup') }),
  backupLock: z.object({ locked: z.boolean() }),
  schedule: z.object({ frequency: z.enum(['every_6h', 'every_12h', 'daily', 'weekly']), hour: int(0, 23, 'Jam'), weekday: int(0, 6, 'Hari').default(0), retention: int(1, 50, 'Retensi'), isActive: z.boolean() }),
  database: z.object({ name: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{1,32}$/, 'Nama database hanya boleh huruf kecil, angka, dan garis bawah (maks. 32).') }),

  order: z.object({
    productId: int(1, 2 ** 31), software: z.string().regex(/^[a-z0-9-]{1,32}$/), version: z.string().max(32), serverName, voucherCode,
    acceptEula: z.literal(true, { error: 'Anda perlu menyetujui EULA Minecraft untuk menjalankan server.' }),
  }),
  voucherCheck: z.object({ code: text(1, 32, 'Kode voucher'), productId: int(1, 2 ** 31) }),
  renew: z.object({ serverId: z.string().min(8).max(36), voucherCode }),
  payOrder: z.object({ orderNumber: z.string().max(24), method, idempotencyKey: idem }),
  topup: z.object({ amount: int(1, 1_000_000_000, 'Nominal'), method, idempotencyKey: idem }),
  proof: z.object({ senderName: text(2, 100, 'Nama pengirim'), note: z.string().trim().max(300).default(''), image: z.string().max(4_200_000, 'Ukuran bukti maksimal 3 MB.').optional() }),
  billingList: z.object({ ...page, type: z.enum(['purchase', 'renewal', 'topup', 'refund', 'adjustment']).optional().or(z.literal('').transform(() => undefined)) }),
  methods: z.object({ purpose: z.enum(['order', 'topup']).default('order') }),

  admin: {
    users: z.object({ ...page, search, status: opt(z.enum(['active', 'suspended'])), role: opt(z.enum(['customer', 'admin', 'super_admin'])) }),
    editUser: z.object({ name: text(2, 100, 'Nama').optional(), email: email.optional(), phone: z.string().trim().max(32).nullable().optional(), role: z.enum(['customer', 'admin', 'super_admin']).optional() }).strict(),
    userStatus: z.object({ status: z.enum(['active', 'suspended']), reason: z.string().trim().max(300).default('') }),
    balance: z.object({ delta: z.coerce.number().int('Nominal harus bilangan bulat.').refine((n) => n !== 0 && Math.abs(n) <= 1_000_000_000, 'Nominal penyesuaian tidak valid.'), reason: text(5, 200, 'Alasan'), idempotencyKey: z.string().regex(/^[\w-]{8,80}$/) }),
    servers: z.object({ ...page, search, status: opt(z.string().max(20)), nodeId: opt(int(1, 2 ** 31)) }),
    power: z.object({ action: z.enum(['start', 'stop', 'restart', 'kill']) }),
    confirmDelete: z.object({ confirm: z.string(), reason: text(3, 200, 'Alasan') }),
    transfer: z.object({ nodeId: int(1, 2 ** 31) }),
    node: z.object({
      name: text(2, 64, 'Nama node'), location: z.string().trim().max(64).default(''),
      fqdn: z.string().trim().toLowerCase().max(191).regex(/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]*[a-z0-9])?$/, 'Isi domain atau IP tanpa http:// dan tanpa port.'),
      scheme: z.enum(['http', 'https']).default('https'), daemonPort: int(1, 65535, 'Port daemon').default(8080), sftpPort: int(1, 65535, 'Port SFTP').default(2022),
      memoryMb: int(512, 10_000_000, 'RAM'), diskMb: int(1024, 1_000_000_000, 'Storage'), cpuPercent: int(100, 100_000, 'CPU'),
      memoryOverallocate: int(0, 1000).default(0), diskOverallocate: int(0, 1000).default(0), cpuOverallocate: int(0, 2000).default(100),
      isActive: z.boolean().default(true), isMaintenance: z.boolean().default(false),
    }),
    allocations: z.object({ ip: z.string().trim(), alias: z.string().trim().max(191).optional(), ports: z.string().trim().min(1, 'Isi port.').max(500) }),
    allocationIds: z.object({ ids: z.array(z.number().int()).min(1).max(1000) }),
    dbHost: z.object({ name: text(2, 64, 'Nama'), host: text(1, 191, 'Host'), publicHost: text(1, 191, 'Host publik'), port: int(1, 65535, 'Port').default(3306), username: text(1, 64, 'Username'), password: z.string().min(1, 'Password wajib diisi.').max(191), nodeId: int(1, 2 ** 31).nullable().optional() }),
    product: z.object({
      name: text(2, 100, 'Nama paket'), description: z.string().trim().max(500).default(''), price: int(0, 1_000_000_000, 'Harga'), durationDays: int(1, 3650, 'Durasi'),
      memoryMb: int(512, 1_000_000, 'RAM'), cpuPercent: int(10, 10_000, 'CPU'), diskMb: int(1024, 10_000_000, 'Storage'), backupLimit: int(0, 100, 'Batas backup'), databaseLimit: int(0, 100, 'Batas database'),
      stock: int(0, 1_000_000, 'Stok').nullable().default(null), isActive: z.boolean().default(true), isFeatured: z.boolean().default(false), sortOrder: int(-1000, 1000).default(0), nodeIds: z.array(int(1, 2 ** 31)).max(200).default([]),
    }),
    orders: z.object({ ...page, search, status: opt(z.string().max(20)), provisioning: opt(z.string().max(20)) }),
    payments: z.object({ ...page, search, status: opt(z.string().max(20)), provider: opt(z.string().max(32)), purpose: opt(z.enum(['order', 'topup'])) }),
    verify: z.object({ approve: z.boolean(), note: z.string().trim().max(300).default('') }).refine((b) => b.approve || b.note.length >= 5, 'Tulis alasan penolakan agar customer tahu apa yang harus diperbaiki.'),
    refund: z.object({ destination: z.enum(['balance', 'provider']), reason: text(5, 200, 'Alasan') }),
    voucher: z.object({
      code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,32}$/, 'Kode 3-32 karakter: huruf, angka, - atau _.'), discountType: z.enum(['percent', 'fixed']), discountValue: int(1, 1_000_000_000, 'Nilai diskon'),
      minPurchase: int(0, 1_000_000_000).default(0), maxDiscount: int(1, 1_000_000_000).nullable().default(null), usageLimit: int(1, 10_000_000).nullable().default(null), perUserLimit: int(1, 10_000).nullable().default(1),
      expiresAt: z.coerce.date().nullable().default(null), isActive: z.boolean().default(true),
    }).refine((b) => b.discountType !== 'percent' || b.discountValue <= 100, { message: 'Diskon persen maksimal 100.', path: ['discountValue'] }),
    backups: z.object({ ...page, search, status: opt(z.enum(['pending', 'processing', 'completed', 'failed'])) }),
    jobs: z.object({ ...page, queue: opt(z.string().max(32)), status: opt(z.enum(['queued', 'processing', 'completed', 'retrying', 'failed'])) }),
    queue: z.object({ paused: z.boolean() }),
    audit: z.object({ ...page, search, action: opt(z.string().max(64)), scope: z.enum(['admin', 'all']).default('admin') }),
    settings: z.object({
      expiration: z.object({ warnDays: z.array(int(1, 60)).min(1).max(5), graceDays: int(0, 60), autoSuspend: z.boolean(), retentionDays: int(3, 365, 'Retensi'), autoDelete: z.boolean() }),
      billing: z.object({ orderExpiryHours: int(1, 168), topupMin: int(1000, 1_000_000_000), topupMax: int(1000, 1_000_000_000) }).refine((b) => b.topupMin < b.topupMax, 'Minimal top up harus lebih kecil dari maksimal.'),
      manualPayment: z.object({ enabled: z.boolean(), note: z.string().trim().max(500), accounts: z.array(z.object({ bank: text(2, 40, 'Bank'), number: text(3, 40, 'Nomor rekening'), holder: text(2, 80, 'Atas nama') })).max(10) }),
      backups: z.object({ maxRetention: int(1, 50), stuckMinutes: int(10, 1440) }),
      provisioning: z.object({ installTimeoutMinutes: int(10, 240) }),
      support: z.object({ email: z.string().trim().max(191), whatsapp: z.string().trim().max(32), discord: z.string().trim().max(191) }),
      registration: z.object({ enabled: z.boolean() }),
    }).partial().strict(),
  },
};
