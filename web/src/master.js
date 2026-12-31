// Master data (debtors, items, agents, receipt settings): downloaded on
// "Download / refresh data" and kept in IndexedDB so the app works offline.
import { db, getMeta, setMeta } from './db.js';
import { apiGet } from './api.js';

export async function refreshMaster(cfg) {
  const data = await apiGet(cfg, 'bootstrap', 60000);
  // New customers added on this phone whose "New account" is not sent yet: keep them.
  const unsent = new Set((await db.docs.filter((x) => x.doc_type === 'NEW' && x.status !== 'synced').toArray()).map((x) => x.debtor_code));
  const keep = (await db.debtors.toArray()).filter((d) => d.isNew && unsent.has(d.code)).map(({ id, ...d }) => d);
  await db.transaction('rw', db.debtors, db.items, db.meta, async () => {
    await db.debtors.clear();
    await db.debtors.bulkAdd([...data.debtors, ...keep]);
    await db.items.clear();
    await db.items.bulkAdd(data.items);
    await setMeta('agents', data.agents);
    await setMeta('settings', data.settings);
    await setMeta('itemOrder', data.items.map((i) => i.code)); // keep the sheet's order
    await setMeta('routes', data.routes || []);
    await setMeta('masterAt', Date.now());
    // Older scripts send no name: the new database's customers carry stock, the old sheet's don't.
    const isNewDb = data.debtors.some((d) => d.stock);
    await setMeta('server', data.server || (isNewDb ? 'TSI Sales DB (update Code.gs to the latest)' : 'old Google Sheet (TSI Food DB)'));
  });
  return loadMaster();
}

export async function loadMaster() {
  const [debtors, itemsArr, agents, settings, order, at, server, routes] = await Promise.all([
    db.debtors.filter((d) => d.status !== 'Closed').toArray(), db.items.toArray(), getMeta('agents', []), getMeta('settings', {}),
    getMeta('itemOrder', []), getMeta('masterAt', 0), getMeta('server', ''), getMeta('routes', []),
  ]);
  const items = [...itemsArr].sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code));
  return { debtors, items, agents, settings, at, server, routes };
}

// How each line type moves the shop's shelf stock (same rule as the server).

/**
 * After saving a document, update this phone's copy of the shop's expiry dates
 * and shelf stock, so the next visit pre-fills them even before the next refresh.
 */
export async function rememberExpiry(debtorId, lines) {
  const d = await db.debtors.get(debtorId);
  if (!d) return;
  const exp = { ...(d.exp || {}) };
  const stock = d.stock ? { ...d.stock } : null; // null: older server, no stock tracking
  for (const l of lines) {
    if (l.item_code === 'OTHER') continue;
    // Same rules as the server: a statement sets the shelf; a cash sale changes nothing.
    if (l.line_type !== 'SHELF' && l.line_type !== 'POSM') continue;
    if (stock) stock[l.item_code] = l.qty;
    if (!l.qty) delete exp[l.item_code];
    else if (l.expiry_date) exp[l.item_code] = l.expiry_date;
  }
  const d0 = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  await db.debtors.update(debtorId, { exp, last_visit: d0, ...(stock ? { stock } : {}) });
}
