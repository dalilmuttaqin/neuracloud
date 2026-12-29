import { manual } from './manual.js';
import { midtrans } from './midtrans.js';
import { unprocessable } from '../../utils/errors.js';

/** Tambah provider baru di sini. Service billing tidak perlu diubah. */
export const providers = { midtrans, manual };

export const availableMethods = (settings) => Object.values(providers)
  .filter((p) => p.enabled(settings))
  .flatMap((p) => p.methods.map((m) => ({ ...m, provider: p.name })));

export function providerForMethod(method, settings) {
  const p = Object.values(providers).find((x) => x.enabled(settings) && x.methods.some((m) => m.id === method));
  if (!p) throw unprocessable('Metode pembayaran ini sedang tidak tersedia.', 'METHOD_UNAVAILABLE');
  return p;
}
