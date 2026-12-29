import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { safeEqual } from '../../utils/crypto.js';

const CHANNELS = {
  qris: ['other_qris', 'gopay'],
  ewallet: ['gopay', 'shopeepay', 'dana'],
  bank_transfer: ['bca_va', 'bni_va', 'bri_va', 'permata_va', 'cimb_va', 'echannel', 'other_va'],
};
const snapBase = () => (env.MIDTRANS_IS_PRODUCTION ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com');
const apiBase = () => (env.MIDTRANS_IS_PRODUCTION ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com');

async function call(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      signal: AbortSignal.timeout(20_000),
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${env.MIDTRANS_SERVER_KEY}:`).toString('base64')}`,
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new AppError(503, 'PAYMENT_GATEWAY_UNAVAILABLE', 'Gateway pembayaran sedang tidak dapat dihubungi. Coba lagi sebentar lagi.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AppError(502, 'PAYMENT_GATEWAY_ERROR', `Gateway pembayaran menolak permintaan: ${data.error_messages?.join(', ') || data.status_message || res.status}`);
  return data;
}

export function mapStatus(t) {
  switch (t.transaction_status) {
    case 'settlement': return 'paid';
    case 'capture': return t.fraud_status === 'accept' || !t.fraud_status ? 'paid' : 'pending';
    case 'pending': case 'authorize': return 'pending';
    case 'expire': return 'expired';
    case 'cancel': case 'deny': case 'failure': return 'failed';
    case 'refund': case 'partial_refund': case 'chargeback': case 'partial_chargeback': return 'reversed';
    default: return 'unknown';
  }
}

/** Kontrak adapter: name, methods, create, parseWebhook, getStatus, cancel, refund. */
export const midtrans = {
  name: 'midtrans',
  enabled: () => env.PAYMENT_PROVIDER === 'midtrans',
  methods: [
    { id: 'qris', label: 'QRIS', description: 'Pindai dari aplikasi bank atau e-wallet mana pun' },
    { id: 'ewallet', label: 'E-wallet', description: 'GoPay, ShopeePay, atau DANA' },
    { id: 'bank_transfer', label: 'Virtual account', description: 'BCA, BNI, BRI, Mandiri, Permata, dan bank lain' },
  ],

  async create({ payment, user, description, expiryMinutes }) {
    const data = await call('POST', `${snapBase()}/snap/v1/transactions`, {
      transaction_details: { order_id: payment.reference, gross_amount: payment.amount },
      item_details: [{ id: payment.reference, price: payment.amount, quantity: 1, name: description.slice(0, 50) }],
      customer_details: { first_name: user.name, email: user.email, ...(user.phone && { phone: user.phone }) },
      enabled_payments: CHANNELS[payment.method],
      expiry: { unit: 'minutes', duration: expiryMinutes },
      callbacks: { finish: `${env.FRONTEND_URL}/billing/payments/${payment.reference}` },
    });
    return { providerReference: null, checkoutUrl: data.redirect_url };
  },

  parseWebhook(body) {
    const { order_id: ref, status_code: code, gross_amount: gross, signature_key: sig } = body ?? {};
    const expected = crypto.createHash('sha512').update(`${ref}${code}${gross}${env.MIDTRANS_SERVER_KEY}`).digest('hex');
    return {
      valid: Boolean(ref && sig && env.MIDTRANS_SERVER_KEY) && safeEqual(expected, sig),
      reference: String(ref ?? '').slice(0, 64),
      amount: Number(gross),
      status: mapStatus(body ?? {}),
    };
  },

  async getStatus(reference) {
    const t = await call('GET', `${apiBase()}/v2/${encodeURIComponent(reference)}/status`);
    // Midtrans membalas status_code 404 di body bila customer belum memilih metode.
    if (String(t.status_code) === '404') return { status: 'pending', amount: null, providerReference: null };
    return { status: mapStatus(t), amount: Number(t.gross_amount), providerReference: t.transaction_id };
  },

  async cancel(reference) {
    await call('POST', `${apiBase()}/v2/${encodeURIComponent(reference)}/cancel`).catch(() => {});
  },

  async refund({ reference, amount, reason, key }) {
    const r = await call('POST', `${apiBase()}/v2/${encodeURIComponent(reference)}/refund`, { refund_key: key, amount, reason });
    if (!['200', '201'].includes(String(r.status_code))) throw new AppError(422, 'REFUND_REJECTED', `Midtrans menolak refund: ${r.status_message}`);
    return { providerReference: r.refund_chargeback_id ?? null };
  },
};
