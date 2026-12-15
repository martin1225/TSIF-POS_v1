// Local stand-in for the Apps Script web app, for developing the PWA without
// touching the real sheet. It runs the REAL apps-script/Code.gs on in-memory sheets.
//   node web/dev/mock-server.mjs        → http://localhost:8787/exec  key: dev-key
// Sheet contents can be inspected at  GET /dump
import http from 'node:http';
import { Sheet, makeContext } from '../../apps-script/test/fake-gas.mjs';

process.env.TZ = 'Asia/Kuala_Lumpur';
const PORT = Number(process.env.PORT || 8787);
const DELAY = Number(process.env.DELAY || 300); // ms, to feel like the real thing

const FORM_HEAD = ['Timestamp', 'Email address', 'Agent', 'Nama Syarikat', 'Nama Kedai', 'Catatan',
  ...['Original', 'Curry', 'Sira Sambal', 'Jagung', 'Sour Cream', 'Sambal Kering', 'Kerepek Bawang'].flatMap((n) => [`Cash: ${n}`, `Exp: ${n}`])];
const CUSTOMER_HEAD = ['Timestamp', 'Agent', 'Nama Syarikat', 'Nama Kedai', 'Jenis Perniagaan', 'No Telefon (yang ada WhatsApp)', 'Location Google map / Website Link ', 'Gambar Perniagaan', 'Status', 'Catatan', 'Consignment price'];

// Made-up customers (600, to check the picker stays fast).
const words = ['MAJU', 'BERKAT', 'JAYA', 'ENTERPRISE', 'KEDAI RUNCIT', 'RESTORAN', 'NASI KERABU', 'MINI MARKET', 'TRADING', 'SUP'];
const customers = [['', '', 'CONTOH KEDAI SATU', 'KEDAI SATU PASIR MAS', 'Kedai Runcit', '', '', '', '', '', true]]; // ticked: consignment price
for (let i = 0; i < 600; i++) {
  const n = `${words[i % 10]} ${['AMAN', 'SERI', 'BUDI', 'NUR', 'MAWAR', 'CAHAYA'][i % 6]} ${i}`;
  customers.push(['', '', n, `${n} CAWANGAN`, 'Kedai Runcit', '', '', '', i % 50 === 0 ? 'Closed' : '', '', false]);
}
// An old Google Form visit from yesterday, to show up in History → All records.
const y = new Date(Date.now() - 864e5);
const yText = `${String(y.getDate()).padStart(2, '0')}/${String(y.getMonth() + 1).padStart(2, '0')}/${y.getFullYear()} 15:20:00`;
const sheets = {
  // Customer is a UNIQUE() copy of Form: Customer Baru (no tick-box column);
  // the "Consignment price" tick lives in Form: Customer Baru.
  Customer: new Sheet('Customer', [CUSTOMER_HEAD.slice(0, -1), ...customers.map((r) => r.slice(0, -1))]),
  'Form: Customer Baru': new Sheet('Form: Customer Baru', [CUSTOMER_HEAD, ...customers]),
  'Form: Sales Record': new Sheet('Form: Sales Record', [FORM_HEAD,
    ['01/11/2026 10:00:00', '', 'Martin', 'CONTOH KEDAI SATU', '', '', 2, '18/06/2027', 1, '30/07/2027', 0, '10/06/2027', 0, '', 0, '', 0, '', 0, ''],
    [yText, '', 'Zurina', 'KEDAI LAMA FORM', 'KEDAI LAMA', 'old form visit', 4, '01/09/2027', 0, '', 1, '02/09/2027', 0, '', 0, '', 0, '', 0, '']]),
};
const ctx = makeContext(sheets);
ctx.setup();
ctx.PropertiesService.getScriptProperties().setProperty('API_KEY', 'dev-key');

const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/dump') {
    res.writeHead(200, cors);
    return res.end(JSON.stringify(Object.fromEntries(['Docs', 'DocLines', 'Counters'].map((k) => [k, sheets[k].data]).concat([['Form', sheets['Form: Sales Record'].data.slice(-5)]])), null, 1));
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
