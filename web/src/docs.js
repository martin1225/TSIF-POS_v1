// Creating and saving documents locally (always saved on the phone first, then synced).
import { db } from './db.js';
import { syncNow } from './sync.js';
import { rememberExpiry } from './master.js';

// CON: what is on the shop's shelf now (replaces the older CN, kept for credit notes later).
export const DOC_LABELS = { CON: 'Consignment Statement', CS: 'Cash Sale', VISIT: 'Check-in', CN: 'Consignment Note (old)',
  NEW: 'New account', CLQ: 'Close request', CLS: 'Account closing', CRN: 'Credit Note' };
// Why a credit note is given (CRN documents).
export const CREDIT_REASONS = ['Expired', 'Damaged', 'Wrong item', 'Overcharged / wrong price', 'Other'];
// Lines not counted in a document's totals (the server has the same list).
// Documents with a printed receipt (the others are records only).
export const PRINTABLE = { CON: 1, CS: 1, CN: 1, CLS: 1, CRN: 1 };
export const UNCOUNTED = { RETURN_EXPIRED: 1, POSM: 1, POSM_RETURN: 1 };
// Check-in results (VISIT documents).
export const VISIT_RESULTS = { sold: '🛒 Sold', closed: '🔒 Shop closed', no_sales: '➖ No sales' };

export const uuid = () =>
  crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 3) | 8).toString(16);
    });

const p2 = (n) => String(n).padStart(2, '0');

/**
 * Temporary number printed when offline: agent initial + yyMMddHHmmss, e.g. M-261128143205.
 * Never repeats on this phone: two documents in the same second get -2, -3, …
 */
export function tempNo(initial, d = new Date()) {
  const base = `${(initial || 'X').toUpperCase()}-${String(d.getFullYear()).slice(2)}${p2(d.getMonth() + 1)}${p2(d.getDate())}` +
    `${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  let last = {};
  try { last = JSON.parse(localStorage.getItem('tsi.lastTemp') || '{}'); } catch { /* ignore */ }
  const n = last.base === base ? last.n + 1 : 1;
  localStorage.setItem('tsi.lastTemp', JSON.stringify({ base, n }));
  return n === 1 ? base : `${base}-${n}`;
}

export const docNumber = (doc) => doc.doc_no || doc.temp_no;
export const round2 = (n) => Math.round(n * 100) / 100;
export const rm = (n) => (Number(n) || 0).toFixed(2);

/** Totals as the server calculates them (expired pull-back and POSM are not counted). */
export function totals(lines) {
  const main = lines.filter((l) => !UNCOUNTED[l.line_type]);
  return {
    qty: main.reduce((s, l) => s + l.qty, 0),
    amount: round2(main.reduce((s, l) => s + round2(l.qty * l.unit_price), 0)),
    returnQty: lines.filter((l) => l.line_type === 'RETURN_EXPIRED').reduce((s, l) => s + l.qty, 0),
  };
}

/**
 * Saves a document on the phone, then tries to sync it straight away (max ~12 s)
 * so it usually prints with the real number. Returns the saved document.
 */
export async function saveDoc(cfg, doc, debtorId) {
  await db.docs.put({ ...doc, status: 'pending', created_at: Date.now() });
  await rememberExpiry(debtorId, doc.lines);
  await Promise.race([syncNow(cfg).catch(() => {}), new Promise((r) => setTimeout(r, 12000))]);
  return db.docs.get(doc.uuid);
}

/** Drops synced documents older than 60 days so the phone doesn't fill up. */
export async function pruneOld() {
  const cutoff = Date.now() - 60 * 864e5;
  await db.docs.where('created_at').below(cutoff).and((d) => d.status === 'synced').delete();
}

export function fmtDateTime(iso) {
  const d = new Date(iso);
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
export function fmtDate(isoDay) {
  if (!isoDay) return '';
  const [y, m, d] = isoDay.split('-');
  return `${d}/${m}/${y}`;
}
