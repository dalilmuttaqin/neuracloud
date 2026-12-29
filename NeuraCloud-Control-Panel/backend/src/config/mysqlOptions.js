import { isIP } from 'node:net';
import { env } from './env.js';

const isLocal = (host) => host === 'localhost' || (isIP(host) && /^(127\.|::1$)/.test(host));

/**
 * Keamanan koneksi MySQL 8 (caching_sha2_password). Di loopback tidak ada jaringan yang dapat
 * disadap, sehingga pertukaran kunci tanpa TLS aman. Host lain wajib memakai TLS.
 */
export const secureOptions = (host) => (isLocal(host)
  ? { allowPublicKeyRetrieval: true }
  : { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: env.DB_TLS_VERIFY } });
