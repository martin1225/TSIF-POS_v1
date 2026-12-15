// Local tests for Code.gs. Runs the real Code.gs inside Node with small fakes
// of the Apps Script services (SpreadsheetApp, LockService, ...).
// Usage:  node apps-script/test/run-tests.mjs
import assert from 'node:assert/strict';
import { Sheet, makeContext } from './fake-gas.mjs';

process.env.TZ = 'Asia/Kuala_Lumpur';

/* ---------- fixture: real headers from the live sheet ---------- */
const CUSTOMER_HEAD = ['Timestamp', 'Agent', 'Nama Syarikat', 'Nama Kedai', 'Jenis Perniagaan', 'No Telefon (yang ada WhatsApp)', 'Location Google map / Website Link ', 'Gambar Perniagaan', 'Status', 'Catatan'];
const FORM_HEAD = ['Timestamp', 'Email address', 'Agent', 'Nama Syarikat', 'Nama Kedai', 'Catatan', 'Cash: Original', 'Exp: Original', 'Cash: Curry', 'Exp: Curry', 'Cash: Sira Sambal', 'Exp: Sira Sambal', 'Cash: Jagung', 'Exp: Jagung', 'Cash: Sour Cream', 'Exp: Sour Cream', 'Cash: Sambal Kering', 'Exp: Sambal Kering', 'Cash: Kerepek Bawang', 'Exp: Kerepek Bawang'];
const oldFormRow = ['13/05/2025 12:05:08', 'x@y', 'Zurina', 'KEDAI RUNCIT ANA SALOR', 'ANAMART SALOR', '', 1, '26/10/2025', 0, '26/10/2025', 2, '22/10/2025', '', '', '', '', '', '', '', ''];
const sheets = {
  Customer: new Sheet('Customer', [
    CUSTOMER_HEAD,
    ['', '', 'YIE ENTERPRISE', 'KAKTI PASAR LAMA', 'RESTORAN', '', '', '', '', ''],
    ['', '', 'NA NASI KERABU', 'NA NASI KERABU', 'RESTORAN', '', '', '', 'Closed', ''],
    ['', '', 'NAA BERKAT JAYA ENTERPRISE ', '', 'KEDAI RUNCIT', '', '', '', '', ''],
  ]),
  // The real customer list; Customer = UNIQUE() of it
  'Form: Customer Baru': new Sheet('Form: Customer Baru', [
    [...CUSTOMER_HEAD],
    ['', '', 'YIE ENTERPRISE', 'KAKTI PASAR LAMA', 'RESTORAN', '', '', '', '', ''],
    ['', '', 'NAA BERKAT JAYA ENTERPRISE ', '', 'KEDAI RUNCIT', '', '', '', '', ''],
  ]),
  'Form: Sales Record': new Sheet('Form: Sales Record', [FORM_HEAD, oldFormRow]),
};

const ctx = makeContext(sheets);
const KEY = ctx.setup();
const get = (p) => JSON.parse(ctx.doGet({ parameter: p }).body);
const post = (b) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(b) } }).body);
const formRows = () => sheets['Form: Sales Record'].data;
const col = (h) => FORM_HEAD.indexOf(h);
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };

/* ---------- tests ---------- */
test('rejects missing / wrong key', () => {
  assert.equal(get({ action: 'ping' }).ok, false);
  assert.match(get({ action: 'ping', key: 'nope' }).error, /Invalid API key/);
  assert.equal(get({ action: 'ping', key: KEY }).ok, true);
});

test('setup creates new tabs and does not touch old ones', () => {
  for (const t of ['Items', 'Docs', 'DocLines', 'Counters', 'Agents', 'Settings']) assert.ok(sheets[t], t);
  assert.deepEqual(formRows()[1], oldFormRow);
  ctx.setup(); // second run: no duplicate seed rows
  assert.equal(sheets.Items.getLastRow(), 8);
});

test('bootstrap returns debtors (no Closed), items, agents, settings', () => {
  const b = get({ action: 'bootstrap', key: KEY });
  assert.equal(b.ok, true);
  assert.deepEqual(b.debtors.map((d) => d.name), ['NAA BERKAT JAYA ENTERPRISE ', 'YIE ENTERPRISE']);
  assert.equal(b.debtors[1].shop, 'KAKTI PASAR LAMA');
  assert.equal(b.items.length, 7);
  assert.deepEqual(b.items.find((i) => i.code === 'SKR'), { code: 'SKR', name: 'Sambal Kering 300g', price_consign: 7, price_cash: 6.6, form_name: 'Sambal Kering' });
  assert.deepEqual(b.agents.map((a) => a.name), ['Martin', 'Zurina', 'Aliff']);
  assert.equal(b.settings.company_name, 'TSI Food Industries Sdn Bhd');
});

const yymm = (() => { const d = new Date(); return String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, '0'); })();
const cs = {
  uuid: 'u-cs-1', doc_type: 'CS', temp_no: 'M-0001', datetime: '2026-11-25T03:30:00Z', agent: 'Martin',
  debtor_code: 'YIE ENTERPRISE', debtor_name: 'YIE ENTERPRISE', shop_name: 'KAKTI PASAR LAMA', remarks: 'ok',
  gps_lat: 6.1, gps_lng: 102.3, printed: 1,
  lines: [
    { item_code: 'ORI', item_name: 'Original', qty: 3, unit_price: 4.5, expiry_date: '2027-04-12', line_type: 'SOLD' },
    { item_code: 'SKR', item_name: 'Sambal Kering 300g', qty: 2, unit_price: 6.6, expiry_date: '', line_type: 'SOLD' },
    { item_code: 'OTHER', item_name: 'Kuih Bangkit', qty: 1, unit_price: 5, expiry_date: '2027-03-31', line_type: 'SOLD' },
    { item_code: 'CUR', item_name: 'Curry', qty: 0, unit_price: 4.5, expiry_date: '', line_type: 'SOLD' },
  ],
};

test('submit cash sale: Docs, DocLines, Form row', () => {
  const r = post({ key: KEY, action: 'submit', docs: [cs] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.results[0], { uuid: 'u-cs-1', ok: true, doc_no: `CS-${yymm}-0001`, duplicate: false });
  const doc = sheets.Docs.data[1];
  assert.equal(doc[1], `CS-${yymm}-0001`);
  assert.equal(doc[8], 6);        // total qty
  assert.equal(doc[9], 31.7);     // 13.50 + 13.20 + 5.00
  assert.equal(sheets.DocLines.getLastRow(), 4); // header + 3 (zero-qty line dropped)
  const f = formRows()[2];
  assert.equal(Object.prototype.toString.call(f[col('Timestamp')]), '[object Date]');
  assert.equal(f[col('Agent')], 'Martin');
  assert.equal(f[col('Nama Syarikat')], 'YIE ENTERPRISE');
  assert.equal(f[col('Cash: Original')], 3);
  assert.equal(f[col('Exp: Original')].getDate(), 12);
  assert.equal(f[col('Cash: Sambal Kering')], 2);
  assert.equal(f[col('Exp: Sambal Kering')], '');
  assert.equal(f[col('Cash: Curry')], 0);
  assert.equal(f[col('Cash: Kerepek Bawang')], 0);
  assert.equal(f[col('Catatan')], `[CS-${yymm}-0001] ok\nKuih Bangkit - 1 (31/03/2027)`);
});

test('bootstrap gives latest shelf expiry per debtor', () => {
  // second, later visit with only Curry expiry: Original keeps the older date
  post({ key: KEY, action: 'submit', docs: [{ ...cs, uuid: 'u-cs-exp', lines: [
    { item_code: 'CUR', item_name: 'Curry', qty: 0, unit_price: 4.5, expiry_date: '2027-07-30', line_type: 'SOLD' }] }] });
  const b = get({ action: 'bootstrap', key: KEY });
  assert.deepEqual({ ...b.debtors.find((d) => d.name === 'YIE ENTERPRISE').exp }, { ORI: '2027-04-12', CUR: '2027-07-30' });
  assert.deepEqual({ ...b.debtors[0].exp }, {});
  // old text dates "26/10/2025" are understood too
  sheets.Customer.data.push(['', '', 'KEDAI RUNCIT ANA SALOR', '', '', '', '', '', '', '']);
  const b2 = get({ action: 'bootstrap', key: KEY });
  assert.equal(b2.debtors.find((d) => d.name === 'KEDAI RUNCIT ANA SALOR').exp.SSB, '2025-10-22');
  sheets.Customer.data.pop();
});

test('duplicate uuid is ignored and returns same number', () => {
  const r = post({ key: KEY, action: 'submit', docs: [cs] });
  assert.deepEqual(r.results[0], { uuid: 'u-cs-1', ok: true, doc_no: `CS-${yymm}-0001`, duplicate: true });
  assert.equal(sheets.Docs.getLastRow(), 3);
  assert.equal(formRows().length, 4);
});

test('consignment note with expired pull-back; Form row has Cash 0', () => {
  const cn = {
    uuid: 'u-cn-1', doc_type: 'CN', datetime: '2026-11-25T03:35:00Z', agent: 'Zurina',
    debtor_name: 'NAA BERKAT JAYA ENTERPRISE ', shop_name: '',
    lines: [
      { item_code: 'CUR', item_name: 'Curry', qty: 5, unit_price: 4.8, expiry_date: '2027-05-05', line_type: 'CONSIGN' },
      { item_code: 'CUR', item_name: 'Curry', qty: 2, unit_price: 4.8, expiry_date: '2026-11-01', line_type: 'RETURN_EXPIRED' },
    ],
  };
  const r = post({ key: KEY, action: 'submit', docs: [cn] });
  assert.equal(r.results[0].doc_no, `CN-${yymm}-0001`);
  const doc = sheets.Docs.data[3];
  assert.equal(doc[8], 5); assert.equal(doc[9], 24);
  const lines = sheets.DocLines.data.slice(-2);
  assert.equal(lines[1][5], 0); assert.equal(lines[1][7], 'RETURN_EXPIRED');
  const f = formRows()[4];
  assert.equal(f[col('Nama Syarikat')], 'NAA BERKAT JAYA ENTERPRISE '); // exact text kept
  assert.equal(f[col('Cash: Curry')], 0);
  assert.equal(f[col('Exp: Curry')].getMonth(), 4); // May, from the CONSIGN line
});

test('batch: numbers run on, bad doc fails alone', () => {
  const r = post({ key: KEY, action: 'submit', docs: [
    { ...cs, uuid: 'u-cs-2' },
    { ...cs, uuid: 'u-bad', doc_type: 'XX' },
    { ...cs, uuid: 'u-cs-3', lines: [{ item_code: 'ORI', qty: 1.5, unit_price: 4.5 }] },
    { ...cs, uuid: 'u-cs-4' },
  ] });
  assert.deepEqual(r.results.map((x) => x.ok), [true, false, false, true]);
  assert.equal(r.results[0].doc_no, `CS-${yymm}-0003`);
  assert.equal(r.results[3].doc_no, `CS-${yymm}-0004`);
});

test('counter resets when month changes', () => {
  const c = sheets.Counters.data.find((r) => r[0] === 'CS');
  c[3] = '2001';
  const r = post({ key: KEY, action: 'submit', docs: [{ ...cs, uuid: 'u-cs-5' }] });
  assert.equal(r.results[0].doc_no, `CS-${yymm}-0001`);
});

test('price tier: Form: Customer Baru tick-box column → debtor.tier; Docs records price_tier', () => {
  assert.equal(ctx.addPriceTierColumn(), 'Added in column 11');
  assert.equal(ctx.addPriceTierColumn(), 'Column already exists');
  const c = sheets['Form: Customer Baru'].data;
  assert.ok(!sheets.Customer.data[0].includes('Consignment price')); // formula tab untouched
  assert.equal(c[0][10], 'Consignment price');
  assert.equal(c[1][10], false);
  c[1][10] = true; // YIE ENTERPRISE ticked
  const b = get({ action: 'bootstrap', key: KEY });
  assert.equal(b.debtors.find((d) => d.name === 'YIE ENTERPRISE').tier, 'consign');
  assert.equal(b.debtors.find((d) => d.name.startsWith('NAA')).tier, 'cash');
  const r = post({ key: KEY, action: 'submit', docs: [{ ...cs, uuid: 'u-tier', price_tier: 'consign' }] });
  assert.equal(r.results[0].ok, true);
  assert.equal(sheets.Docs.data.at(-1)[16], 'consign');
  post({ key: KEY, action: 'submit', docs: [{ ...cs, uuid: 'u-tier-old' }] }); // older app: no price_tier sent
  assert.equal(sheets.Docs.data.at(-1)[16], 'cash');
});

test('existing Docs tab from older version gets the new header cell', () => {
  sheets.Docs.data[0] = sheets.Docs.data[0].slice(0, 16);
  get({ action: 'bootstrap', key: KEY });
  assert.equal(sheets.Docs.data[0][16], 'price_tier');
  assert.equal(sheets.Docs.data[0][0], 'uuid');
});

test('records: app docs with lines + old Google Form visits, filters', () => {
  const all = get({ action: 'records', key: KEY, from: '2025-01-01', to: '2030-12-31' });
  assert.equal(all.ok, true);
  const app = all.records.filter((r) => r.source === 'app');
  const form = all.records.filter((r) => r.source === 'form');
  assert.equal(app.length, sheets.Docs.getLastRow() - 1);
  assert.equal(form.length, 1); // only the old visit; app-written Form rows are skipped
  assert.equal(form[0].debtor_name, 'KEDAI RUNCIT ANA SALOR');
  assert.equal(form[0].agent, 'Zurina');
  assert.equal(form[0].total_qty, 3);
  assert.deepEqual(form[0].lines.map((l) => [l.item_name, l.qty, l.expiry_date]),
    [['Original', 1, '2025-10-26'], ['Curry', 0, '2025-10-26'], ['Sira Sambal', 2, '2025-10-22']]);
  assert.equal(form[0].datetime, new Date(2025, 4, 13, 12, 5, 8).toISOString());
  const first = app.find((r) => r.id === 'u-cs-1');
  assert.equal(first.doc_no, `CS-${yymm}-0001`);
  assert.equal(first.total_amount, 31.7);
  assert.equal(first.lines[0].expiry_date, '2027-04-12');
  const cn = app.find((r) => r.id === 'u-cn-1');
  assert.deepEqual(cn.lines.map((l) => [l.line_type, l.qty, l.expiry_date]),
    [['CONSIGN', 5, '2027-05-05'], ['RETURN_EXPIRED', 2, '2026-11-01']]);
  // newest first
  assert.ok(all.records.every((r, i, a) => i === 0 || a[i - 1].datetime >= r.datetime));
  // filters
  const t = (p) => get({ action: 'records', key: KEY, from: '2025-01-01', to: '2030-12-31', ...p }).records;
  assert.ok(t({ type: 'CN' }).every((r) => r.doc_type === 'CN'));
  assert.equal(t({ type: 'FORM' }).length, 1);
  assert.ok(t({ agent: 'zurina' }).every((r) => r.agent === 'Zurina'));
  assert.ok(t({ q: 'naa berkat' }).length > 0);
  assert.equal(t({ q: 'nobody here' }).length, 0);
  assert.equal(get({ action: 'records', key: KEY, from: '2025-05-13', to: '2025-05-13' }).records.length, 1);
  assert.equal(get({ action: 'records', key: KEY, from: '2025-05-14', to: '2025-05-20' }).records.length, 0);
  // default: last 7 days
  const d = get({ action: 'records', key: KEY });
  assert.ok(d.records.every((r) => r.source === 'app'));
  assert.equal(get({ action: 'records' }).ok, false); // key required
});

console.log(`\n${passed} tests passed`);
