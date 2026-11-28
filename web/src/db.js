// IndexedDB via Dexie.
//   debtors / items / meta : master data cached from the server (bootstrap)
//   docs                   : every document made on this phone; status = pending | synced | error
import Dexie from 'dexie';

export const db = new Dexie('tsi-sales');
db.version(1).stores({
  debtors: '++id, name',
  items: 'code',
  meta: 'k',
  docs: 'uuid, status, created_at',
});

export async function getMeta(k, fallback = null) {
  const row = await db.meta.get(k);
  return row ? row.v : fallback;
}
export const setMeta = (k, v) => db.meta.put({ k, v });
