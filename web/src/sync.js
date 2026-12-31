// Sends pending documents to the server. Safe to call any time, as often as you
// like: only one sync runs at once, and the server ignores uuids it already has.
import { db } from './db.js';
import { apiPost } from './api.js';

const API_FIELDS = ['uuid', 'doc_type', 'temp_no', 'datetime', 'agent', 'debtor_code', 'debtor_name',
  'shop_name', 'remarks', 'gps_lat', 'gps_lng', 'printed', 'price_tier', 'lines', 'visit_result', 'photo_data', 'customer', 'ref_doc', 'reason'];
const BATCH = 10;

let running = null;
const listeners = new Set();
export const onSyncChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const notify = () => listeners.forEach((fn) => fn());

export const pendingCount = () => db.docs.where('status').equals('pending').count();

export function syncNow(cfg) {
  if (!running) running = doSync(cfg).finally(() => { running = null; notify(); });
  return running;
}

async function doSync(cfg) {
  if (!cfg.url || !navigator.onLine) return;
  const pending = await db.docs.where('status').equals('pending').sortBy('created_at');
  for (let i = 0; i < pending.length; i += BATCH) {
    const batch = pending.slice(i, i + BATCH);
    const docs = batch.map((d) => Object.fromEntries(API_FIELDS.map((k) => [k, d[k]])));
    // A network error or server-wide error (e.g. busy lock) throws here: the docs
    // stay "pending" and are retried on the next sync.
    const res = await apiPost(cfg, { action: 'submit', docs });
    for (const r of res.results) {
      if (r.ok) {
        // The photo is in Drive now: drop the phone's copy to save space.
        await db.docs.update(r.uuid, { status: 'synced', doc_no: r.doc_no, error: '', synced_at: Date.now(), photo_data: '' });
      } else if (r.retry) {
        // The server could not finish it this time (e.g. saving the photo): try again later.
        await db.docs.update(r.uuid, { error: r.error });
      } else {
        // The server rejected this document (bad data). Retrying won't help until it is fixed.
        await db.docs.update(r.uuid, { status: 'error', error: r.error });
      }
    }
    notify();
  }
}

/** Automatic sync: on start, when the phone comes back online, when the app is reopened, every minute. */
export function startAutoSync(getCfg) {
  const run = () => syncNow(getCfg()).catch(() => {});
  run();
  window.addEventListener('online', run);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && run());
  setInterval(run, 60000);
}
