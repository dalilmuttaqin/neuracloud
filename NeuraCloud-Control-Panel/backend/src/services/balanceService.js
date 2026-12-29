import { first, insert, transaction, update } from '../config/database.js';
import { AppError } from '../utils/errors.js';
import { documentNumber, rupiah } from '../utils/format.js';

/**
 * Satu-satunya jalan untuk mengubah saldo. Baris user dikunci (FOR UPDATE), saldo tidak
 * pernah negatif, dan setiap perubahan tercatat di ledger. dedupeKey yang sama tidak
 * akan diproses dua kali.
 */
export const applyBalance = ({ userId, delta, reason, dedupeKey, transactionId = null, actorId = null }) => transaction(async () => {
  if (!Number.isSafeInteger(delta) || delta === 0) throw new Error('delta saldo harus bilangan bulat bukan nol');
  const user = await first('SELECT id, balance FROM users WHERE id = ? FOR UPDATE', [userId]);
  const existing = await first('SELECT id, balance_after FROM balance_ledger WHERE dedupe_key = ?', [dedupeKey]);
  if (existing) return { duplicate: true, balance: user.balance };
  const after = user.balance + delta;
  if (after < 0) throw new AppError(422, 'INSUFFICIENT_BALANCE', `Saldo tidak cukup. Saldo Anda ${rupiah(user.balance)}, dibutuhkan ${rupiah(-delta)}.`);
  await update('users', { id: userId }, { balance: after });
  await insert('balance_ledger', { user_id: userId, delta, balance_before: user.balance, balance_after: after, reason, dedupe_key: dedupeKey, transaction_id: transactionId, actor_id: actorId });
  return { duplicate: false, balance: after };
});

export const recordTransaction = (data) => insert('transactions', { number: documentNumber('TRX'), ...data });
