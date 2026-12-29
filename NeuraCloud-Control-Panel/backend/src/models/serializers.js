import { parseJson } from '../config/database.js';

export const DEFAULT_PREFS = { emailServer: true, emailBilling: true, emailExpiry: true };

export const serializeUser = (u) => ({
  uuid: u.uuid,
  name: u.name,
  email: u.email,
  phone: u.phone,
  role: u.role,
  status: u.status,
  balance: u.balance,
  emailVerified: Boolean(u.email_verified_at),
  notificationPrefs: { ...DEFAULT_PREFS, ...parseJson(u.notification_prefs, {}) },
  lastLoginAt: u.last_login_at,
  createdAt: u.created_at,
});

export const serializeProduct = (p) => ({
  id: p.id,
  slug: p.slug,
  name: p.name,
  description: p.description,
  price: p.price,
  durationDays: p.duration_days,
  memoryMb: p.memory_mb,
  cpuPercent: p.cpu_percent,
  diskMb: p.disk_mb,
  backupLimit: p.backup_limit,
  databaseLimit: p.database_limit,
  isFeatured: Boolean(p.is_featured),
  isActive: Boolean(p.is_active),
  stock: p.stock,
  sold: p.sold === undefined ? undefined : Number(p.sold),
  available: p.stock == null || Number(p.sold ?? 0) < p.stock,
  sortOrder: p.sort_order,
  nodeIds: p.node_ids ? String(p.node_ids).split(',').map(Number) : [],
});

export function serializeOrder(o, { admin = false } = {}) {
  return {
    number: o.number,
    type: o.type,
    status: o.status,
    provisioningStatus: o.provisioning_status,
    provisioningError: o.provisioning_error,
    provisioningAttempts: o.provisioning_attempts,
    subtotal: o.subtotal,
    discount: o.discount,
    total: o.total,
    voucherCode: o.voucher_code ?? null,
    description: o.item_description ?? null,
    serverId: o.server_short_id ?? null,
    expiresAt: o.expires_at,
    paidAt: o.paid_at,
    completedAt: o.completed_at,
    createdAt: o.created_at,
    ...(admin && { user: { uuid: o.user_uuid, name: o.user_name, email: o.user_email } }),
  };
}

export function serializePayment(p, { admin = false } = {}) {
  const proof = parseJson(p.proof);
  return {
    reference: p.reference,
    purpose: p.purpose,
    orderNumber: p.order_number ?? null,
    provider: p.provider,
    method: p.method,
    amount: p.amount,
    refundedAmount: p.refunded_amount,
    status: p.status,
    checkoutUrl: p.status === 'pending' ? p.checkout_url : null,
    instructions: parseJson(p.instructions),
    proof: proof ? { senderName: proof.senderName, note: proof.note, submittedAt: proof.submittedAt, hasFile: Boolean(proof.file) } : null,
    note: p.note,
    expiresAt: p.expires_at,
    paidAt: p.paid_at,
    createdAt: p.created_at,
    ...(admin && { user: { uuid: p.user_uuid, name: p.user_name, email: p.user_email }, providerReference: p.provider_reference }),
  };
}

export const serializeBackup = (b) => ({
  id: b.uuid,
  name: b.name,
  source: b.source,
  status: b.status,
  isLocked: Boolean(b.is_locked),
  sizeBytes: b.size_bytes,
  error: b.error,
  createdAt: b.created_at,
  completedAt: b.completed_at,
  ...(b.server_short_id && { server: { id: b.server_short_id, name: b.server_name, owner: b.user_email }, node: b.node_name }),
});

export function serializeNode(n) {
  const mem = n.memory_mb * (1 + n.memory_overallocate / 100);
  const disk = n.disk_mb * (1 + n.disk_overallocate / 100);
  const cpu = n.cpu_percent * (1 + n.cpu_overallocate / 100);
  // Token sengaja tidak pernah disertakan.
  return {
    id: n.id,
    uuid: n.uuid,
    name: n.name,
    location: n.location,
    fqdn: n.fqdn,
    scheme: n.scheme,
    daemonPort: n.daemon_port,
    sftpPort: n.sftp_port,
    memoryMb: n.memory_mb,
    diskMb: n.disk_mb,
    cpuPercent: n.cpu_percent,
    memoryOverallocate: n.memory_overallocate,
    diskOverallocate: n.disk_overallocate,
    cpuOverallocate: n.cpu_overallocate,
    capacity: { memoryMb: Math.floor(mem), diskMb: Math.floor(disk), cpuPercent: Math.floor(cpu) },
    used: { memoryMb: Number(n.used_memory ?? 0), diskMb: Number(n.used_disk ?? 0), cpuPercent: Number(n.used_cpu ?? 0) },
    servers: Number(n.server_count ?? 0),
    allocations: { total: Number(n.alloc_total ?? 0), free: Number(n.alloc_free ?? 0) },
    isActive: Boolean(n.is_active),
    isMaintenance: Boolean(n.is_maintenance),
    health: n.health,
    healthError: n.health_error,
    lastSeenAt: n.last_seen_at,
    system: parseJson(n.system_info),
    enrollPending: Boolean(n.enroll_token_hash && new Date(n.enroll_expires_at) > new Date()),
  };
}

export const serializeNotification = (n) => ({
  id: n.id, category: n.category, level: n.level, title: n.title, body: n.body, link: n.link, readAt: n.read_at, createdAt: n.created_at,
});
