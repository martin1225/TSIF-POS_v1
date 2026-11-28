// Master data (debtors, items, agents, receipt settings): downloaded on
// "Download / refresh data" and kept in IndexedDB so the app works offline.
import { db, getMeta, setMeta } from './db.js';
import { apiGet } from './api.js';

export async function refreshMaster(cfg) {
  const data = await apiGet(cfg, 'bootstrap', 60000);
  await db.transaction('rw', db.debtors, db.items, db.meta, async () => {
    await db.debtors.clear();
    await db.debtors.bulkAdd(data.debtors);
    await db.items.clear();
    await db.items.bulkAdd(data.items);
    await setMeta('agents', data.agents);
    await setMeta('settings', data.settings);
    await setMeta('itemOrder', data.items.map((i) => i.code)); // keep the sheet's order
    await setMeta('masterAt', Date.now());
  });
  return loadMaster();
}

export async function loadMaster() {
  const [debtors, itemsArr, agents, settings, order, at] = await Promise.all([
    db.debtors.toArray(), db.items.toArray(), getMeta('agents', []), getMeta('settings', {}),
    getMeta('itemOrder', []), getMeta('masterAt', 0),
  ]);
  const items = [...itemsArr].sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code));
  return { debtors, items, agents, settings, at };
}

/** After saving a document, remember the expiry dates entered so the next visit pre-fills them. */
export async function rememberExpiry(debtorId, lines) {
  const d = await db.debtors.get(debtorId);
  if (!d) return;
  const exp = { ...(d.exp || {}) };
  for (const l of lines) {
    if (l.line_type !== 'RETURN_EXPIRED' && l.item_code !== 'OTHER' && l.expiry_date) exp[l.item_code] = l.expiry_date;
  }
  await db.debtors.update(debtorId, { exp });
}
