/** Sumber tunggal permission. `seed` menyinkronkannya ke tabel permissions & role_permissions. */
export const PERMISSIONS = {
  'users.view': 'Melihat data pengguna',
  'users.manage': 'Mengubah, menangguhkan, dan mengaktifkan pengguna',
  'users.balance': 'Menyesuaikan saldo pengguna',
  'servers.view': 'Melihat semua server',
  'servers.manage': 'Mengontrol, suspend, dan memindahkan server',
  'servers.delete': 'Menghapus server',
  'nodes.view': 'Melihat node',
  'nodes.manage': 'Mengelola node, alokasi, dan host database',
  'products.manage': 'Mengelola produk dan software',
  'orders.view': 'Melihat order',
  'orders.manage': 'Mencoba ulang, membatalkan, dan refund order',
  'payments.view': 'Melihat pembayaran',
  'payments.verify': 'Memverifikasi pembayaran manual',
  'vouchers.manage': 'Mengelola voucher',
  'backups.view': 'Melihat semua backup',
  'backups.manage': 'Menghapus dan memulihkan backup',
  'monitoring.view': 'Melihat kondisi sistem',
  'automation.view': 'Melihat job dan scheduler',
  'automation.manage': 'Pause, resume, dan retry job',
  'audit.view': 'Melihat audit log',
  'settings.manage': 'Mengubah pengaturan sistem dan role pengguna',
};

export const ROLES = {
  customer: { label: 'Customer', permissions: [] },
  admin: {
    label: 'Admin',
    permissions: Object.keys(PERMISSIONS).filter((p) => !['settings.manage', 'nodes.manage', 'users.balance', 'servers.delete'].includes(p)),
  },
  super_admin: { label: 'Super Admin', permissions: Object.keys(PERMISSIONS) },
};
