// Local stand-in for the Apps Script web app, for developing the PWA without
// touching the real sheet. It runs the REAL apps-script/Code.gs on in-memory sheets.
//   node web/dev/mock-server.mjs        → http://localhost:8787/exec  key: dev-key
// Sheet contents can be inspected at  GET /dump
import http from 'node:http';
import { makeContext } from '../../apps-script/test/fake-gas.mjs';
import { oldDb, masterBook, masterRow, OLD_DB_ID, MASTER_ID } from '../../apps-script/test/fixtures.mjs';

process.env.TZ = 'Asia/Kuala_Lumpur';
const PORT = Number(process.env.PORT || 8787);
const DELAY = Number(process.env.DELAY || 300); // ms, to feel like the real thing

// Old sheets to migrate from: the test fixtures plus 600 made-up customers
// (to check the picker stays fast) and one customer with stock on the shelf.
const words = ['MAJU', 'BERKAT', 'JAYA', 'ENTERPRISE', 'KEDAI RUNCIT', 'RESTORAN', 'NASI KERABU', 'MINI MARKET', 'TRADING', 'SUP'];
const extra = [masterRow({ 'Customer ID': 'C0900', 'Match Status': 'Matched', 'Registered Name': 'CONTOH KEDAI SATU',
  'Business Name': 'KEDAI SATU PASIR MAS', Area: 'TANAH MERAH-PASIR MAS', 'Outlet Status': 'Active',
  'Qty: Original / Ubi Masin': 10, 'Qty: Curry / Ubi Kari': 5, 'Last Exp (Sheet 1): Original': '18/06/2027',
  'Last Exp (Sheet 1): Curry': '30/07/2027', 'Last Exp (Sheet 1): Sira Sambal': '10/06/2027',
  'Sheet 2 Ref': 'TANAH MERAH-PASIR MAS #2', 'Google Maps Link': 'https://maps.app.goo.gl/contoh', 'Phone (WhatsApp)': '013-987 6543' })];
for (let i = 0; i < 600; i++) {
  const n = `${words[i % 10]} ${['AMAN', 'SERI', 'BUDI', 'NUR', 'MAWAR', 'CAHAYA'][i % 6]} ${i}`;
  extra.push(masterRow({ 'Customer ID': `C${1000 + i}`, 'Match Status': 'Matched', 'Registered Name': n,
    'Business Name': `${n} CAWANGAN`, Area: 'KB 2', 'Outlet Status': i % 50 === 0 ? 'Closed' : 'Active',
    // the first 30 shops are on routes: 10 more on TANAH MERAH-PASIR MAS, 20 on KB 2
    'Sheet 2 Ref': i < 10 ? `TANAH MERAH-PASIR MAS #${i < 1 ? 1 : i + 2}` : i < 30 ? `KB 2 #${i - 8}` : '' }));
}
const old = oldDb();
// An old Google Form visit from yesterday, to show up in History → All records.
const y = new Date(Date.now() - 864e5);
const yText = `${String(y.getDate()).padStart(2, '0')}/${String(y.getMonth() + 1).padStart(2, '0')}/${y.getFullYear()} 15:20:00`;
old['Form: Sales Record'].data.push([yText, '', 'Zurina', 'KEDAI LAMA FORM', 'KEDAI LAMA', 'old form visit', 4, '01/09/2027', 0, '', 1, '02/09/2027', 0, '', 0, '', 0, '', 0, '']);

const sheets = {}; // the new database
const ctx = makeContext(sheets, { [OLD_DB_ID]: old, [MASTER_ID]: masterBook(extra) });
console.log(ctx.migrateFromOld());
ctx.PropertiesService.getScriptProperties().setProperty('API_KEY', 'dev-key');
sheets.Customers.data.find((r) => r[0] === 'C0900')[9] = true; // ticked: consignment price

const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/dump') {
    res.writeHead(200, cors);
    return res.end(JSON.stringify(Object.fromEntries(['Docs', 'DocLines', 'Counters', 'Stock', 'Customers', 'Routes'].map((k) => [k, sheets[k].data])), null, 1));
  }
  if (url.pathname === '/hq-status') { // HQ changing Customers.status by hand, e.g. ?id=C0900&status=Close approved
    const col = sheets.Customers.data[0].indexOf('status');
    const row = sheets.Customers.data.find((r) => r[0] === url.searchParams.get('id'));
    if (row) row[col] = url.searchParams.get('status');
    res.writeHead(row ? 200 : 404, cors);
    return res.end(JSON.stringify({ ok: !!row }));
  }
  if (req.method === 'OPTIONS') { res.writeHead(405); return res.end(); } // like Apps Script: no preflight support
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => setTimeout(() => {
    const out = req.method === 'POST'
      ? ctx.doPost({ postData: { contents: body } })
      : ctx.doGet({ parameter: Object.fromEntries(url.searchParams) });
    res.writeHead(200, cors);
    res.end(out.body);
  }, DELAY));
}).listen(PORT, () => console.log(`Mock Apps Script: http://localhost:${PORT}/exec  key: dev-key`));
