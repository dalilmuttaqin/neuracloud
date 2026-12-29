import { parseJson } from '../config/database.js';

/** Status gabungan (siklus hidup + power) yang ditampilkan di UI. */
export function displayStatus(s) {
  if (s.status === 'install_failed') return 'error';
  if (s.status === 'active') {
    if (s.node_health === 'offline') return 'error';
    return s.power_state;
  }
  return s.status;
}

export const DEFAULT_STARTUP = { jvmPreset: 'standard', javaVersion: null, crashDetection: true };
export const JAVA_IMAGES = [8, 11, 16, 17, 21, 25];

export function serializeServer(s, { admin = false } = {}) {
  return {
    id: s.short_id,
    uuid: s.uuid,
    name: s.name,
    status: displayStatus(s),
    lifecycle: s.status,
    powerState: s.power_state,
    suspendReason: s.suspend_reason,
    ip: s.alloc_ip ?? null,
    port: s.alloc_port ?? null,
    address: s.alloc_port ? `${s.alloc_alias || s.alloc_ip}:${s.alloc_port}` : null,
    limits: { memoryMb: s.memory_mb, cpuPercent: s.cpu_percent, diskMb: s.disk_mb, backups: s.backup_limit, databases: s.database_limit },
    node: { name: s.node_name, location: s.node_location, online: s.node_health === 'online' },
    software: { slug: s.software_slug, name: s.software_name, version: s.mc_version, java: s.java_version },
    product: s.product_name ? { id: s.product_id, name: s.product_name } : null,
    startup: { ...DEFAULT_STARTUP, ...parseJson(s.startup, {}) },
    expiresAt: s.expires_at,
    deleteAfter: s.delete_after,
    installedAt: s.installed_at,
    createdAt: s.created_at,
    ...(admin && { owner: { uuid: s.user_uuid, name: s.user_name, email: s.user_email }, nodeId: s.node_id, internalId: s.id }),
  };
}
