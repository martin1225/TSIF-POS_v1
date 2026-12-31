// Local tests for Code.gs. Runs the real Code.gs inside Node with small fakes
// of the Apps Script services (SpreadsheetApp, LockService, ...).
// Usage:  node apps-script/test/run-tests.mjs
import assert from 'node:assert/strict';
import { makeContext } from './fake-gas.mjs';
import { oldDb, masterBook, OLD_DB_ID, MASTER_ID } from './fixtures.mjs';

process.env.TZ = 'Asia/Kuala_Lumpur';

const sheets = {};               // the new, empty database
const old = oldDb();
const ctx = makeContext(sheets, { [OLD_DB_ID]: old, [MASTER_ID]: masterBook() });
const KEY = ctx.setup();
const get = (p) => JSON.parse(ctx.doGet({ parameter: p }).body);
const post = (b) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(b) } }).body);
const rows = (tab) => sheets[tab].data.slice(1).filter((r) => r.some((x) => x !== '' && x != null));
const obj = (tab) => { const [h] = sheets[tab].data; return rows(tab).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };
const stockOf = (id, code) => obj('Stock').find((s) => s.customer_id === id && s.item_code === code);
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };

const yymm = (() => { const d = new Date(); return String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0'); })();

/* ---------- tests ---------- */

test('rejects missing / wrong key', () => {
  assert.equal(get({ action: 'ping' }).ok, false);
  assert.equal(get({ action: 'ping', key: 'nope' }).error, 'Invalid API key');
  assert.equal(get({ action: 'ping', key: KEY }).ok, true);
});

test('setup creates all tabs with headers', () => {
  for (const t of ['Customers', 'Items', 'Stock', 'Docs', 'DocLines', 'Counters', 'Routes', 'Agents', 'Settings']) assert.ok(sheets[t], t);
  assert.equal(sheets.Docs.data[0].at(-1), 'reason');
});

test('migrateFromOld: items, customers, opening stock, history, counters', () => {
  const msg = ctx.migrateFromOld();
  assert.match(msg, /Migration done/);
  // Items: old tab as is + products only in Customer Master
  const items = obj('Items');
  assert.equal(items.find((i) => i.code === 'SSB').name, 'Kerepek Ubi Sambal 300g');
  for (const [code, name] of [['TOM', 'Tomato'], ['CHE', 'Cheese'], ['SWO', 'Sweet Onion'], ['KBO', 'KBO'], ['KBC', 'KBC'], ['KUB', 'Kuih Bangkit 60g']]) {
    assert.equal(items.find((i) => i.code === code)?.name, name, code);
  }
  assert.match(msg, /CHECK THEIR NAMES AND PRICES/);
  // Customers
  const cs = obj('Customers');
  assert.equal(cs.length, 6);
  assert.deepEqual(cs.map((c) => c.customer_id), ['C0001', 'C0002', 'C0003', 'C0118', 'C0175', 'C0176']);
  assert.equal(cs[0].shop, 'KAKTI PASAR LAMA');
  assert.equal(cs[0].area, 'PANJI');
  assert.equal(cs[0].registered_on.getMonth(), 7); // 06/08/2025 → August
  assert.equal(cs[0].consign_price, false);
  assert.match(cs[4].notes, /not in the outlet listing/);
  assert.match(cs[5].notes, /same name as C0175/);
  // Opening stock
  assert.equal(stockOf('C0001', 'ORI').qty, 5);
  assert.equal(stockOf('C0001', 'ORI').expiry_date.getDate(), 16);
  assert.equal(stockOf('C0001', 'KBO').qty, 40);
  assert.equal(stockOf('C0002', 'SSB').qty, 10);
  assert.equal(stockOf('C0001', 'ORI').last_doc_no, 'OPENING');
  // History: 1 app doc + 2 Form visits; the app-written Form row is skipped
  const docs = obj('Docs');
  assert.equal(docs.length, 4);
  assert.deepEqual(docs.map((d) => d.source), ['import-form', 'import-form', 'import-form', 'import-app']); // oldest first
  assert.equal(docs.find((d) => d.debtor_name === 'YIE ENTERPRISE ENTERPRISE').debtor_code, 'C0001'); // loose match
  const app = docs.find((d) => d.doc_no === 'CS-2611-0002');
  assert.equal(app.debtor_code, 'C0002'); // name matched despite "MOHD." / "NO.2"
  const f = docs.find((d) => d.debtor_name === 'KEDAI RUNCIT ANA SALOR');
  assert.equal(f.doc_type, 'FORM');
  assert.equal(f.debtor_code, 'C0118');
  assert.equal(f.total_qty, 3);
  assert.equal(f.datetime.getMonth(), 4);
  assert.equal(docs.find((d) => d.debtor_name === 'KEDAI HILANG').debtor_code, '');
  assert.match(msg, /not in Customer Master.*KEDAI HILANG/);
  const fl = obj('DocLines').filter((l) => l.doc_no === f.doc_no);
  assert.deepEqual(fl.map((l) => [l.item_code, l.qty, l.line_type]), [['ORI', 1, 'FORM'], ['CUR', 0, 'FORM'], ['SSB', 2, 'FORM']]);
  assert.equal(obj('DocLines').find((l) => l.doc_no.startsWith('F-') && l.item_code === 'SCR').qty, 3);
  // Counters / agents / settings copied
  assert.equal(obj('Counters').find((c) => c.doc_type === 'CS').next_no, 4);
  assert.deepEqual(obj('Agents').map((a) => a.name), ['Martin', 'Zurina', 'Alif']);
  assert.ok(obj('Settings').some((s) => s.key === 'migrated_at'));
  assert.ok(obj('Settings').some((s) => s.key === 'visit_every_days'));
  // Routes from "Sheet 2 Ref" (area tab + NO.), in tab order then seq
  assert.deepEqual(obj('Routes').map((r) => [r.route, r.seq, r.customer_id]),
    [['PANJI', 1, 'C0002'], ['PANJI', 2, 'C0001'], ['PANJI', 3, 'C0003'], ['KB 2', 1, 'C0118']]);
  assert.match(msg, /2 routes, 4 stops/);
});

test('importRoutes alone reloads the Routes tab', () => {
  sheets.Routes.data.push(['X', 9, 'C9999', 'junk', true]);
  assert.equal(ctx.importRoutes(), '2 routes, 4 stops in Routes');
  assert.equal(obj('Routes').length, 4);
});

test('migrateFromOld can run again before go-live (no duplicates; smoke-test doc removed)', () => {
  post({ key: KEY, action: 'submit', docs: [{ uuid: 'test-123', doc_type: 'CS', agent: 'Martin', debtor_name: '0000 Tak Jumpa', lines: [] }] });
  assert.equal(obj('Docs').length, 5);
  ctx.migrateFromOld();
  assert.equal(obj('Docs').length, 4);
  assert.equal(obj('Customers').length, 6);
});

test('bootstrap: customers by id (no Closed), stock, expiry, tier', () => {
  const b = get({ action: 'bootstrap', key: KEY });
  assert.deepEqual(b.debtors.map((d) => d.code), ['C0175', 'C0176', 'C0118', 'C0002', 'C0001']);
  const yie = b.debtors.find((d) => d.code === 'C0001');
  assert.equal(yie.name, 'YIE ENTERPRISE');
  assert.equal(yie.area, 'PANJI');
  assert.deepEqual({ ...yie.stock }, { ORI: 5, CUR: 5, KBO: 40 });
  assert.deepEqual({ ...yie.exp }, { ORI: '2026-01-16' });
  assert.equal(yie.tier, 'cash');
  assert.equal(yie.phone, '');
  assert.ok(b.items.find((i) => i.code === 'KBO'));
  assert.equal(b.settings.migrated_at, undefined);
  assert.equal(yie.maps, 'https://maps.app.goo.gl/yie');
  assert.equal(b.debtors.find((d) => d.code === 'C0002').maps, 'https://maps.app.goo.gl/radzial'); // 2nd link as fallback
  assert.equal(b.debtors.find((d) => d.code === 'C0118').last_visit, '2025-05-13'); // old Form visit
  assert.equal(b.debtors.find((d) => d.code === 'C0175').last_visit, '');
  assert.deepEqual(b.routes.map((r) => [r.name, [...r.stops]]), [['PANJI', ['C0002', 'C0001', 'C0003']], ['KB 2', ['C0118']]]);
});

const cs = {
  uuid: 'u-cs-1', doc_type: 'CS', temp_no: 'M-0001', datetime: new Date().toISOString(), agent: 'Martin',
  debtor_code: 'C0001', debtor_name: 'YIE ENTERPRISE', shop_name: 'KAKTI PASAR LAMA', remarks: 'ok',
  gps_lat: 6.1, gps_lng: 102.3, printed: 1, price_tier: 'cash',
  lines: [
    { item_code: 'ORI', item_name: 'Original', qty: 3, unit_price: 4.5, expiry_date: '2027-04-12', line_type: 'SOLD' },
    { item_code: 'OTHER', item_name: 'Kuih Bangkit', qty: 1, unit_price: 5, expiry_date: '', line_type: 'SOLD' },
    { item_code: 'CUR', item_name: 'Curry', qty: 0, unit_price: 4.5, expiry_date: '', line_type: 'SOLD' },
  ],
};

test('cash sale: Docs + DocLines; shelf stock and expiry NOT changed', () => {
  const r = post({ key: KEY, action: 'submit', docs: [cs] });
  assert.deepEqual(r.results[0], { uuid: 'u-cs-1', ok: true, doc_no: `CS-${yymm}-0001`, duplicate: false });
  const d = obj('Docs').at(-1);
  assert.equal(d.source, 'app');
  assert.equal(d.total_amount, 18.5);
  assert.equal(d.debtor_code, 'C0001');
  assert.equal(stockOf('C0001', 'ORI').qty, 5);                      // the next statement's count covers it
  assert.equal(stockOf('C0001', 'ORI').expiry_date.getFullYear(), 2026); // still the shelf's date
  assert.equal(stockOf('C0001', 'ORI').last_doc_no, 'OPENING');
  assert.equal(obj('DocLines').filter((l) => l.doc_no === `CS-${yymm}-0001`).length, 2); // zero line dropped
  assert.equal(stockOf('C0001', 'OTHER'), undefined); // typed-in items not tracked
  const b = get({ action: 'bootstrap', key: KEY });
  assert.equal(b.debtors.find((d) => d.code === 'C0001').last_visit.length, 10); // visited today
});

test('duplicate uuid is ignored and stock is not touched twice', () => {
  const r = post({ key: KEY, action: 'submit', docs: [cs] });
  assert.equal(r.results[0].duplicate, true);
  assert.equal(obj('Docs').filter((d) => d.uuid === 'u-cs-1').length, 1);
});

test('older consignment note (CN from a phone not yet updated) still adds stock, expired return takes it away', () => {
  const cn = {
    uuid: 'u-cn-1', doc_type: 'CN', datetime: new Date().toISOString(), agent: 'Zurina',
    debtor_code: 'C0001', debtor_name: 'YIE ENTERPRISE',
    lines: [
      { item_code: 'CUR', item_name: 'Curry', qty: 10, unit_price: 4.8, expiry_date: '2027-05-05', line_type: 'CONSIGN' },
      { item_code: 'CUR', item_name: 'Curry', qty: 2, unit_price: 4.8, expiry_date: '2026-11-01', line_type: 'RETURN_EXPIRED' },
      { item_code: 'TOM', item_name: 'Tomato', qty: 6, unit_price: 4.8, expiry_date: '2027-05-05', line_type: 'CONSIGN' },
    ],
  };
  const r = post({ key: KEY, action: 'submit', docs: [cn] });
  assert.equal(r.results[0].doc_no, `CN-${yymm}-0001`);
  assert.equal(stockOf('C0001', 'CUR').qty, 13);                 // 5 + 10 − 2
  assert.equal(stockOf('C0001', 'CUR').expiry_date.getMonth(), 4); // from the CONSIGN line, not the return
  assert.equal(stockOf('C0001', 'TOM').qty, 6);                  // new stock row
  const b = get({ action: 'bootstrap', key: KEY });
  assert.equal(b.debtors.find((d) => d.code === 'C0001').stock.TOM, 6);
});

test('doc from a phone with old data (name as code) is matched to the customer id', () => {
  post({ key: KEY, action: 'submit', docs: [{ ...cs, uuid: 'u-old', debtor_code: 'RADZIAL HAYATY BINTI MOHD. NOOR GERAI NO.2',
    debtor_name: 'RADZIAL HAYATY BINTI MOHD. NOOR GERAI NO.2', lines: [{ item_code: 'SSB', item_name: 'x', qty: 4, unit_price: 6.6, line_type: 'SOLD' }] }] });
  assert.equal(obj('Docs').at(-1).debtor_code, 'C0002');
  assert.equal(stockOf('C0002', 'SSB').qty, 10); // cash sale: shelf unchanged
});

test('consignment statement (CON): sets the shelf to the counted totals, POSM too', () => {
  const con = {
    uuid: 'u-con-1', doc_type: 'CON', datetime: new Date().toISOString(), agent: 'Zurina',
    debtor_code: 'C0001', debtor_name: 'YIE ENTERPRISE', shop_name: 'KAKTI PASAR LAMA',
    lines: [
      { item_code: 'ORI', item_name: 'Original', qty: 12, unit_price: 4.8, expiry_date: '2027-08-01', line_type: 'SHELF' },
      { item_code: 'CUR', item_name: 'Curry', qty: 0, unit_price: 4.8, expiry_date: '', line_type: 'SHELF' },   // all gone
      { item_code: 'KBO', item_name: 'KBO', qty: 40, unit_price: 4.8, expiry_date: '', line_type: 'SHELF' },    // same, no date given
      { item_code: 'RACK', item_name: 'Rack', qty: 1, unit_price: 100, expiry_date: '', line_type: 'POSM' },
      { item_code: 'STRIP', item_name: 'Hanging strip', qty: 0, unit_price: 10, expiry_date: '', line_type: 'POSM' },
    ],
  };
  const r = post({ key: KEY, action: 'submit', docs: [con] });
  assert.equal(r.results[0].doc_no, `CON-${yymm}-0001`);   // counter row made on first use
  assert.equal(stockOf('C0001', 'ORI').qty, 12);           // replaced, not added (was 5)
  assert.equal(stockOf('C0001', 'ORI').expiry_date.getMonth(), 7);
  assert.equal(stockOf('C0001', 'CUR').qty, 0);
  assert.equal(stockOf('C0001', 'CUR').expiry_date, '');   // empty shelf: no expiry
  assert.equal(stockOf('C0001', 'KBO').qty, 40);
  assert.equal(stockOf('C0001', 'RACK').qty, 1);
  assert.equal(stockOf('C0001', 'STRIP').qty, 0);
  const d = obj('Docs').at(-1);
  assert.equal(d.doc_type, 'CON');
  assert.equal(d.total_qty, 52);                            // products only, not POSM
  assert.equal(d.total_amount, 249.6);                      // shelf value: 52 × 4.80
  assert.equal(d.price_tier, 'consign');
  assert.equal(obj('DocLines').filter((l) => l.doc_no === `CON-${yymm}-0001`).length, 5); // zero lines kept
  assert.equal(post({ key: KEY, action: 'submit', docs: [{ ...con, uuid: 'u-con-bad', lines: [{ ...con.lines[0], line_type: 'CONSIGN' }] }] }).results[0].ok, false);
  const b = get({ action: 'bootstrap', key: KEY });
  assert.equal(b.debtors.find((x) => x.code === 'C0001').stock.RACK, 1);
});

test('Items: POSM rows and kind are added once to an Items tab from before POSM', () => {
  const items = sheets.Items.data;
  assert.equal(items[0][6], 'kind');
  const kind = Object.fromEntries(obj('Items').map((i) => [i.code, i.kind]));
  assert.equal(kind.ORI, 'product');
  assert.deepEqual([kind.RACK, kind.BASKET, kind.STRIP], ['posm', 'posm', 'posm']);
  assert.equal(obj('Items').find((i) => i.code === 'RACK').price_consign, 100);
  // An older Items tab (no kind column): marked as products, POSM added, only once.
  for (const r of items) r.length = 6;
  sheets.Items.data = items.filter((r) => !['RACK', 'BASKET', 'STRIP'].includes(r[0]));
  const b = get({ action: 'bootstrap', key: KEY });
  assert.equal(b.items.filter((i) => i.kind === 'posm').length, 3);
  assert.equal(b.items.find((i) => i.code === 'ORI').kind, 'product');
  sheets.Items.data = sheets.Items.data.filter((r) => r[0] !== 'BASKET'); // HQ deletes one
  assert.equal(get({ action: 'bootstrap', key: KEY }).items.filter((i) => i.kind === 'posm').length, 2);
});

test('unknown customer: document saved, stock not tracked', () => {
  const r = post({ key: KEY, action: 'submit', docs: [{ ...cs, uuid: 'u-unknown', debtor_code: 'X', debtor_name: 'NOBODY' }] });
  assert.equal(r.results[0].ok, true);
  assert.ok(!obj('Stock').some((s) => s.customer_id === 'X'));
});

test('batch: bad doc fails alone; counter resets when month changes', () => {
  const r = post({ key: KEY, action: 'submit', docs: [{ ...cs, uuid: 'u-bad', doc_type: 'XX' }, { ...cs, uuid: 'u-ok' }] });
  assert.equal(r.results[0].ok, false);
  assert.equal(r.results[1].ok, true);
  sheets.Counters.data.find((x) => x[0] === 'CS')[3] = '2001';
  // Restarts at 0001, but skips numbers already in Docs (earlier tests may have used this month's)
  const used = new Set(obj('Docs').map((x) => x.doc_no));
  let want = 1;
  while (used.has(`CS-${yymm}-${String(want).padStart(4, '0')}`)) want++;
  assert.equal(post({ key: KEY, action: 'submit', docs: [{ ...cs, uuid: 'u-month' }] }).results[0].doc_no, `CS-${yymm}-${String(want).padStart(4, '0')}`);
});

test('price tier: consign_price tick → debtor.tier; Docs records price_tier', () => {
  const c = sheets.Customers.data.find((x) => x[0] === 'C0002');
  c[9] = true;
  const b = get({ action: 'bootstrap', key: KEY });
  assert.equal(b.debtors.find((d) => d.code === 'C0002').tier, 'consign');
  post({ key: KEY, action: 'submit', docs: [{ ...cs, uuid: 'u-tier', price_tier: 'consign' }] });
  assert.equal(obj('Docs').at(-1).price_tier, 'consign');
});

test('check-in (VISIT): result, note, GPS, photo saved in Drive; counts as a visit', () => {
  const jpeg = 'data:image/jpeg;base64,' + Buffer.from('fake jpeg bytes').toString('base64');
  const visit = { uuid: 'u-visit-1', doc_type: 'VISIT', datetime: new Date().toISOString(), agent: 'Zurina',
    debtor_code: 'C0118', debtor_name: 'KEDAI RUNCIT ANA SALOR', shop_name: 'ANAMART SALOR',
    remarks: 'Tutup, cuti', gps_lat: 6.05, gps_lng: 102.2, visit_result: 'closed', photo_data: jpeg, lines: [] };
  ctx.__drive.fail = true;                                          // Drive down: not written, phone retries
  let r = post({ key: KEY, action: 'submit', docs: [visit] }).results[0];
  assert.equal(r.ok, false);
  assert.equal(r.retry, true);
  assert.ok(!obj('Docs').some((d) => d.uuid === 'u-visit-1'));
  ctx.__drive.fail = false;
  r = post({ key: KEY, action: 'submit', docs: [visit] }).results[0];
  assert.equal(r.ok, true);
  assert.match(r.doc_no, new RegExp(`^VISIT-${yymm}-000\\d$`));
  const d = obj('Docs').find((x) => x.uuid === 'u-visit-1');
  assert.equal(d.visit_result, 'closed');
  assert.equal(d.remarks, 'Tutup, cuti');
  assert.equal(d.gps_lat, 6.05);
  assert.match(d.photo, /^https:\/\/drive\.google\.com\/file\/d\//);
  const folder = Object.values(ctx.__drive.folders)[0];
  assert.equal(folder.name, 'TSI Sales photos');
  assert.equal(Buffer.from(folder.files.at(-1).bytes).toString(), 'fake jpeg bytes');
  assert.match(folder.files.at(-1).name, /C0118 KEDAI RUNCIT ANA SALOR\.jpg$/);
  assert.equal(post({ key: KEY, action: 'submit', docs: [visit] }).results[0].duplicate, true);   // no second photo
  assert.equal(folder.files.length, 1);
  // Without a photo; bad result; lines not allowed
  assert.equal(post({ key: KEY, action: 'submit', docs: [{ ...visit, uuid: 'u-visit-2', photo_data: '', visit_result: 'no_sales' }] }).results[0].ok, true);
  assert.equal(post({ key: KEY, action: 'submit', docs: [{ ...visit, uuid: 'u-visit-3', visit_result: 'x' }] }).results[0].ok, false);
  assert.equal(post({ key: KEY, action: 'submit', docs: [{ ...visit, uuid: 'u-visit-4', lines: [{ item_code: 'ORI', qty: 1 }] }] }).results[0].ok, false);
  // Last visit today, and in the records with its result + photo
  const b = get({ action: 'bootstrap', key: KEY });
  assert.equal(b.debtors.find((x) => x.code === 'C0118').last_visit.length, 10);
  const rec = get({ action: 'records', key: KEY, customer: 'C0118', type: 'VISIT' }).records;
  assert.equal(rec.length, 2);
  assert.ok(rec.some((x) => x.visit_result === 'closed' && x.photo.startsWith('https://')));
  assert.match(ctx.setupPhotos(), /Photos are saved in: https:\/\/drive\.google\.com\/drive\/folders\/folder1/); // same folder
});

test('new account: usable at once (temporary code), id, route; close request → HQ approval → closing', () => {
  const now = () => new Date().toISOString();
  const base = { agent: 'Zurina', datetime: now(), lines: [] };
  const nw = { ...base, uuid: 'u-new-1', doc_type: 'NEW', debtor_code: 'NEW-AB12CD34', debtor_name: 'KEDAI BARU',
    customer: { name: 'KEDAI BARU', shop: 'KEDAI BARU WAKAF', business_type: 'Kedai runcit', phone: '019-1112222',
      area: 'PASIR MAS', route: 'TANAH MERAH-PASIR MAS', tier: 'consign', maps: 'https://maps.google.com/?q=6.1,102.2', notes: 'Owner Pak Ali' } };
  // A statement made on the phone right after (still the temporary code), sent in the same batch
  const con = { ...base, uuid: 'u-new-con', doc_type: 'CON', debtor_code: 'NEW-AB12CD34', debtor_name: 'KEDAI BARU',
    lines: [{ item_code: 'ORI', item_name: 'Ori', qty: 10, unit_price: 4.8, line_type: 'SHELF', expiry_date: '2027-08-01' },
      { item_code: 'RACK', item_name: 'Rack', qty: 1, unit_price: 100, line_type: 'POSM' }] };
  const res = post({ key: KEY, action: 'submit', docs: [nw, con] }).results;
  assert.ok(res.every((r) => r.ok), JSON.stringify(res));
  assert.match(res[0].doc_no, new RegExp(`^NEW-${yymm}-0001$`));
  const c = obj('Customers').find((x) => x.app_ref === 'NEW-AB12CD34');
  assert.match(c.customer_id, /^C\d{4}$/);
  const maxBefore = Math.max(...obj('Customers').filter((x) => x.app_ref !== 'NEW-AB12CD34').map((x) => Number(String(x.customer_id).slice(1)) || 0));
  assert.equal(Number(c.customer_id.slice(1)), maxBefore + 1);
  assert.equal(c.status, 'Active');
  assert.equal(c.consign_price, true);
  assert.equal(c.phone, '019-1112222');
  assert.equal(c.agent, 'Zurina');
  const id = c.customer_id;
  assert.equal(obj('Docs').find((x) => x.uuid === 'u-new-con').debtor_code, id);   // temporary code matched
  assert.equal(obj('Stock').find((x) => x.customer_id === id && x.item_code === 'ORI').qty, 10);
  const rt = obj('Routes').filter((x) => x.route === 'TANAH MERAH-PASIR MAS');
  assert.equal(rt.at(-1).customer_id, id);
  // Sent again: not added twice
  assert.equal(post({ key: KEY, action: 'submit', docs: [nw] }).results[0].duplicate, true);
  assert.equal(obj('Customers').filter((x) => x.app_ref === 'NEW-AB12CD34').length, 1);
  assert.equal(post({ key: KEY, action: 'submit', docs: [{ ...nw, uuid: 'u-new-2', customer: { name: ' ' } }] }).results[0].ok, false);
  let b = get({ action: 'bootstrap', key: KEY }).debtors.find((x) => x.code === id);
  assert.equal(b.status, '');
  assert.equal(b.tier, 'consign');

  // Closing before approval is refused
  const cls = { ...base, uuid: 'u-cls-1', doc_type: 'CLS', debtor_code: id, debtor_name: 'KEDAI BARU',
    lines: [{ item_code: 'ORI', item_name: 'Ori', qty: 8, unit_price: 4.8, line_type: 'RETURN' },
      { item_code: 'RACK', item_name: 'Rack', qty: 1, unit_price: 100, line_type: 'POSM_RETURN' }] };
  assert.match(post({ key: KEY, action: 'submit', docs: [cls] }).results[0].error, /not approved/);
  // Request
  const clq = { ...base, uuid: 'u-clq-1', doc_type: 'CLQ', debtor_code: id, debtor_name: 'KEDAI BARU', remarks: 'Shop closed down' };
  assert.equal(post({ key: KEY, action: 'submit', docs: [clq] }).results[0].ok, true);
  let cust = obj('Customers').find((x) => x.customer_id === id);
  assert.equal(cust.status, 'Close requested');
  assert.match(cust.notes, /CLQ-\d{4}-0001 Zurina: Shop closed down/);
  assert.equal(get({ action: 'bootstrap', key: KEY }).debtors.find((x) => x.code === id).status, 'Close requested');
  assert.match(post({ key: KEY, action: 'submit', docs: [cls] }).results[0].error, /not approved/);
  // HQ approves in the sheet
  const sh = sheets.Customers, col = sh.data[0].indexOf('status');
  sh.data.find((r) => r[0] === id)[col] = 'Close approved';
  assert.equal(get({ action: 'bootstrap', key: KEY }).debtors.find((x) => x.code === id).status, 'Close approved');
  const r = post({ key: KEY, action: 'submit', docs: [cls] }).results[0];
  assert.equal(r.ok, true, r.error);
  assert.match(r.doc_no, new RegExp(`^CLS-${yymm}-0001$`));
  const d = obj('Docs').find((x) => x.uuid === 'u-cls-1');
  assert.equal(d.total_qty, 8);                                   // the rack is not counted
  assert.equal(d.total_amount, 38.4);
  assert.ok(obj('Stock').filter((x) => x.customer_id === id).every((x) => x.qty === 0 && x.expiry_date === ''));
  assert.equal(obj('Customers').find((x) => x.customer_id === id).status, 'Closed');
  assert.ok(!get({ action: 'bootstrap', key: KEY }).debtors.some((x) => x.code === id)); // gone from the app
  // Line types are checked
  assert.equal(post({ key: KEY, action: 'submit', docs: [{ ...con, uuid: 'u-bad', lines: [{ ...cls.lines[0] }] }] }).results[0].ok, false);
});

test('credit note: CN- number after older notes, reason, no stock change; statement expired lines', () => {
  const stockOf = (code) => obj('Stock').find((x) => x.customer_id === 'C0001' && x.item_code === code);
  const before = stockOf('ORI').qty;
  // An older consignment note this month already took CN-yymm-0001 … and its counter row is gone
  const cnRow = sheets.Counters.data.findIndex((r) => r[0] === 'CN');
  if (cnRow > 0) sheets.Counters.data.splice(cnRow, 1);
  sheets.Docs.data.push(sheets.Docs.data[0].map((h) => ({ uuid: 'old-cn', doc_no: `CN-${yymm}-0001`, doc_type: 'CN', datetime: new Date() }[h] ?? '')));
  const crn = { uuid: 'u-crn-1', doc_type: 'CRN', datetime: new Date().toISOString(), agent: 'Martin',
    debtor_code: 'C0001', debtor_name: 'yie', reason: 'Expired', ref_doc: 'cs-2612-0001', price_tier: 'cash',
    lines: [{ item_code: 'ORI', item_name: 'Ori', qty: 2, unit_price: 5.5 },
      { item_code: 'OTHER', item_name: 'Overcharge', qty: 1, unit_price: 1.5 }] };
  const r = post({ key: KEY, action: 'submit', docs: [crn] }).results[0];
  assert.equal(r.ok, true, r.error);
  assert.equal(r.doc_no, `CN-${yymm}-0002`, 'skips the number already used');
  const d = obj('Docs').find((x) => x.uuid === 'u-crn-1');
  assert.equal(d.doc_type, 'CRN');
  assert.equal(d.total_amount, 12.5);
  assert.equal(d.reason, 'Expired');
  assert.equal(d.ref_doc, 'CS-2612-0001');
  assert.equal(stockOf('ORI').qty, before, 'shelf unchanged');
  assert.deepEqual(obj('DocLines').filter((x) => x.doc_no === r.doc_no).map((x) => x.line_type), ['CREDIT', 'CREDIT']);
  const bad = (patch) => post({ key: KEY, action: 'submit', docs: [{ ...crn, uuid: 'u-crn-x' + Math.random(), ...patch }] }).results[0].ok;
  assert.equal(bad({ reason: '' }), false);
  assert.equal(bad({ lines: [{ item_code: 'ORI', item_name: 'Ori', qty: 0, unit_price: 5.5 }] }), false);
  assert.equal(bad({ lines: [{ item_code: 'ORI', item_name: 'Ori', qty: 1, unit_price: 5.5, line_type: 'SOLD' }] }), false);
  assert.equal(post({ key: KEY, action: 'submit', docs: [{ uuid: 'u-cs-credit', doc_type: 'CS', agent: 'M', debtor_name: 'yie',
    lines: [{ item_code: 'ORI', qty: 1, unit_price: 1, line_type: 'CREDIT' }] }] }).results[0].ok, false);
  const rec = get({ action: 'records', key: KEY, type: 'CRN' }).records.find((x) => x.id === 'u-crn-1');
  assert.equal(rec.reason, 'Expired');
  assert.equal(rec.ref_doc, 'CS-2612-0001');

  // Statement with expired stock taken back: the counted total stays, the return is recorded
  const con = { uuid: 'u-con-exp', doc_type: 'CON', datetime: new Date().toISOString(), agent: 'Martin',
    debtor_code: 'C0001', debtor_name: 'yie',
    lines: [{ item_code: 'ORI', item_name: 'Ori', qty: 7, unit_price: 4.8, line_type: 'SHELF', expiry_date: '2027-09-01' },
      { item_code: 'ORI', item_name: 'Ori', qty: 3, unit_price: 4.8, line_type: 'RETURN_EXPIRED' }] };
  const c = post({ key: KEY, action: 'submit', docs: [con] }).results[0];
  assert.equal(c.ok, true, c.error);
  assert.equal(stockOf('ORI').qty, 7);
  const cd = obj('Docs').find((x) => x.uuid === 'u-con-exp');
  assert.equal(cd.total_qty, 7);
  assert.ok(obj('DocLines').some((x) => x.doc_no === c.doc_no && x.line_type === 'RETURN_EXPIRED' && x.qty === 3 && x.amount === 0));
});

test('records: imported Form visits + app docs with lines, filters', () => {
  const t = (p) => get({ action: 'records', key: KEY, from: '2025-01-01', to: '2030-12-31', ...p });
  const all = t({});
  assert.equal(all.ok, true);
  assert.equal(all.records.length, obj('Docs').length);
  assert.ok(all.records.every((r, i, a) => i === 0 || a[i - 1].datetime >= r.datetime)); // newest first
  const form = all.records.find((r) => r.debtor_name === 'KEDAI RUNCIT ANA SALOR' && r.doc_type === 'FORM');
  assert.equal(form.source, 'form');
  assert.equal(form.total_amount, null);
  assert.deepEqual(form.lines.map((l) => [l.item_code, l.qty, l.expiry_date]),
    [['ORI', 1, '2025-10-26'], ['CUR', 0, '2025-10-26'], ['SSB', 2, '2025-10-22']]);
  const cn = all.records.find((r) => r.id === 'u-cn-1');
  assert.deepEqual(cn.lines.map((l) => l.line_type), ['CONSIGN', 'RETURN_EXPIRED', 'CONSIGN']);
  assert.equal(t({ type: 'FORM' }).records.length, 3);
  assert.ok(t({ type: 'CN' }).records.every((r) => r.doc_type === 'CN'));
  assert.ok(t({ agent: 'zurina' }).records.every((r) => r.agent === 'Zurina'));
  assert.ok(t({ q: 'c0118', type: 'FORM' }).records.length === 1);
  const yie = t({ customer: 'C0001' }).records;                 // customer card: one shop, exact id
  assert.ok(yie.length >= 3 && yie.every((r) => r.debtor_code === 'C0001'));
  assert.ok(yie.some((r) => r.doc_type === 'CON') && yie.some((r) => r.doc_type === 'FORM'));
  assert.equal(t({ customer: 'C000' }).records.length, 0);
  assert.equal(get({ action: 'records', key: KEY, from: '2025-05-13', to: '2025-05-13' }).records.length, 1);
  assert.ok(get({ action: 'records', key: KEY }).records.every((r) => r.source === 'app')); // default: last 7 days
});

test('migrateFromOld refuses once the app has sent documents', () => {
  assert.throws(() => ctx.migrateFromOld(), /already has \d+ document/);
  assert.ok(obj('Docs').some((d) => d.source === 'app'));
});

test('repairExpiry: shelf expiry = date on the latest document (not the Customer Master snapshot)', () => {
  // The migration already ran it: C0118 had no opening date, its Form visit had one.
  const ana = stockOf('C0118', 'ORI');
  assert.equal(ana.expiry_date.getFullYear(), 2025);
  assert.equal(ana.expiry_date.getMonth(), 9);   // 26/10/2025
  assert.equal(ana.qty, 0);
  assert.equal(ana.last_doc_no, 'REPAIR');
  // An OLDER document with a later date must not win; a wrong date on the shelf is put right.
  const row = (tab, o) => sheets[tab].data.push(sheets[tab].data[0].map((h) => o[h] ?? ''));
  row('Docs', { uuid: 'old-1', doc_no: 'F-OLD', doc_type: 'FORM', datetime: new Date(2025, 0, 1), debtor_code: 'C0001', debtor_name: 'YIE ENTERPRISE' });
  row('DocLines', { doc_no: 'F-OLD', item_code: 'ORI', item_name: 'Original', qty: 1, expiry_date: new Date(2030, 0, 1), line_type: 'FORM' });
  row('DocLines', { doc_no: 'F-OLD', item_code: 'JAG', item_name: 'Jagung', qty: 1, expiry_date: new Date(2026, 5, 1), line_type: 'FORM' });
  const st = sheets.Stock.data.find((r) => r[0] === 'C0001' && r[2] === 'ORI');
  st[5] = new Date(2020, 0, 1);
  const qtyBefore = st[4];
  assert.match(ctx.repairExpiry(), /1 changed, 1 added/);   // ORI back to the latest statement's date; JAG only on F-OLD
  assert.equal(stockOf('C0001', 'ORI').expiry_date.getFullYear(), 2027);   // today's statement, not 2030
  assert.equal(stockOf('C0001', 'ORI').qty, qtyBefore);                    // quantities untouched
  assert.match(ctx.repairExpiry(), /0 changed, 0 added/);
});

console.log(`\n${passed} tests passed`);
