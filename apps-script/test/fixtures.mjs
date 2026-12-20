// Test data shaped like the real sheets (header rows copied from them).
// Shared by run-tests.mjs and the PWA's mock server.
import { Sheet } from './fake-gas.mjs';

export const OLD_DB_ID = '1B_5UnbIUqTX2fJFUEfSrQk77OkcYbptr_yPUaxvRlMY';
export const MASTER_ID = '1csrevoq037rDM6w04nMQXgskeGR2ReLoWWJd33Pu64w';

export const MASTER_HEAD = ['Customer ID', 'Match Status', 'Match Confidence', 'Name Match Score', 'Registered Name',
  'Business Name', 'Name in Outlet Listing', 'Business Type', 'Phone (WhatsApp)', 'Agent', 'Area', 'Outlet Status',
  'Payment Terms', 'Display', 'Google Maps Link', 'Other Maps Link', 'Registered On', 'Stock Source',
  'Qty: Original / Ubi Masin', 'Qty: Curry / Ubi Kari', 'Qty: Sira Sambal / Ubi Sira', 'Qty: Sambal Kering',
  'Qty: Jagung', 'Qty: Tomato', 'Qty: Cheese', 'Qty: Sweet Onion', 'Qty: KBO', 'Qty: KBC', 'Qty: Kuih Bangkit 60g',
  'Total Qty', 'Last Exp (Sheet 1): Original', 'Last Exp (Sheet 1): Curry', 'Last Exp (Sheet 1): Sira Sambal',
  'Last Exp (Sheet 1): Jagung', 'Last Exp (Sheet 1): Sweet Onion', 'Last Exp (Sheet 1): Kuih Bangkit 60g',
  'Cash Qty (Sheet 1)', 'Changed from Sheet 1', 'Review Notes', 'Sheet 1 Row', 'Sheet 2 Ref'];

/** A Customer Master row from an object of { header: value }. */
export const masterRow = (o) => MASTER_HEAD.map((h) => o[h] ?? '');

export const FORM_HEAD = ['Timestamp', 'Email address', 'Agent', 'Nama Syarikat', 'Nama Kedai', 'Catatan',
  ...['Original', 'Curry', 'Sira Sambal', 'Jagung', 'Sour Cream', 'Sambal Kering', 'Kerepek Bawang'].flatMap((n) => [`Cash: ${n}`, `Exp: ${n}`])];

export const OLD_DOCS_HEAD = ['uuid', 'doc_no', 'doc_type', 'datetime', 'agent', 'debtor_code', 'debtor_name',
  'shop_name', 'total_qty', 'total_amount', 'remarks', 'gps_lat', 'gps_lng', 'printed', 'temp_no', 'received_at'];

export function oldDb() {
  return {
    'Form: Sales Record': new Sheet('Form: Sales Record', [FORM_HEAD,
      // old Google Form visit, text dates like the real sheet
      ['13/05/2025 12:05:08', 'x@y', 'Zurina', 'KEDAI RUNCIT ANA SALOR', 'ANAMART SALOR', '', 1, '26/10/2025', 0, '26/10/2025', 2, '22/10/2025', '', '', '', '', '', '', '', ''],
      // visit to a customer not in Customer Master
      ['14/05/2025 08:42:07', '', 'Zurina', 'KEDAI HILANG', '', 'tutup', 0, '', 0, '', 0, '', 0, '', 3, '01/01/2026', 0, '', 0, ''],
      // name differs by "ENTERPRISE" → loose match to C0001
      ['15/05/2025 09:00:00', '', 'Alif', 'YIE ENTERPRISE ENTERPRISE', '', '', 1, '', 0, '', 0, '', 0, '', 0, '', 0, '', 0, ''],
      // row written by the app (already in Docs) → skipped
      [new Date(2026, 10, 29, 10, 9), '', 'Martin', 'RADZIAL HAYATY BINTI MOHD. NOOR GERAI NO.2', '', '[CS-2611-0002] ', 5, '', 0, '', 0, '', 0, '', 0, '', 0, '', 0, ''],
    ]),
    Items: new Sheet('Items', [['code', 'name', 'price_consign', 'price_cash', 'active', 'form_name'],
      ['ORI', 'Kerepek Ubi Masin 150g', 4.8, 4.5, true, 'Original'],
      ['CUR', 'Kerepek Ubi Kari Ayam 150g', 4.8, 4.5, true, 'Curry'],
      ['SSB', 'Kerepek Ubi Sambal 300g', 7, 6.6, true, 'Sira Sambal'],
      ['SKR', 'Kerepek Ubi Sambal Kering 150g', 4.8, 4.5, true, 'Sambal Kering'],
      ['JAG', 'Kerepek Ubi Jagung 150g', 4.8, 4.5, true, 'Jagung'],
      ['SCR', 'Sour Cream', 4.8, 4.5, true, 'Sour Cream'],
      ['BWG', 'Kerepek Bawang', 4.8, 4.5, true, 'Kerepek Bawang']]),
    Docs: new Sheet('Docs', [OLD_DOCS_HEAD,
      ['46cbb217', 'CS-2611-0002', 'CS', new Date(2026, 10, 29, 10, 9, 25), 'Martin', 'RADZIAL HAYATY BINTI MOHD. NOOR GERAI NO.2',
        'RADZIAL HAYATY BINTI MOHD. NOOR GERAI NO.2', 'KEDAI RUNCIT NO.2', 5, 22.5, '', 6.1, 102.2, 0, 'M-261129100924', new Date(2026, 10, 29, 10, 9, 29)]]),
    DocLines: new Sheet('DocLines', [['doc_no', 'item_code', 'item_name', 'qty', 'unit_price', 'amount', 'expiry_date', 'line_type'],
      ['CS-2611-0002', 'ORI', 'Kerepek Ubi Masin 150g', 5, 4.5, 22.5, '', 'SOLD']]),
    Counters: new Sheet('Counters', [['doc_type', 'prefix', 'next_no', 'period'], ['CN', 'CN', 2, '2611'], ['CS', 'CS', 4, '2611']]),
    Agents: new Sheet('Agents', [['name', 'initial', 'active'], ['Martin', 'M', true], ['Zurina', 'Z', true], ['Alif', 'A', true]]),
    Settings: new Sheet('Settings', [['key', 'value'], ['company_name', 'TSI Food Industries Sdn Bhd'], ['receipt_footer', 'Thank you!']]),
  };
}

export function masterBook(extraRows = []) {
  return {
    'Customer Master': new Sheet('Customer Master', [MASTER_HEAD,
      masterRow({ 'Customer ID': 'C0001', 'Match Status': 'Matched', 'Registered Name': 'YIE ENTERPRISE', 'Business Name': 'KAKTI PASAR LAMA',
        'Name in Outlet Listing': 'YIE ENTERPRISE', Area: 'PANJI', 'Outlet Status': 'Active', Agent: 'Alif', 'Sheet 2 Ref': 'PANJI #2',
        'Google Maps Link': 'https://maps.app.goo.gl/yie',
        'Qty: Original / Ubi Masin': 5, 'Qty: Curry / Ubi Kari': 5, 'Qty: KBO': 40, 'Last Exp (Sheet 1): Original': '16/01/2026', 'Registered On': '06/08/2025 13:06' }),
      masterRow({ 'Customer ID': 'C0002', 'Match Status': 'Matched', 'Registered Name': 'RADZIAL HAYATY BINTI MOHD NOOR GERAI NO 2',
        'Business Name': 'KEDAI RUNCIT NO.2', 'Outlet Status': 'Active', 'Qty: Sira Sambal / Ubi Sira': 10, 'Sheet 2 Ref': 'PANJI #1',
        'Other Maps Link': 'https://maps.app.goo.gl/radzial' }),
      masterRow({ 'Customer ID': 'C0003', 'Match Status': 'Matched', 'Registered Name': 'NA NASI KERABU', 'Outlet Status': 'Closed', 'Sheet 2 Ref': 'PANJI #3' }),
      masterRow({ 'Customer ID': 'C0118', 'Match Status': 'Matched', 'Registered Name': 'KEDAI RUNCIT ANA SALOR', 'Business Name': 'ANAMART SALOR', 'Outlet Status': 'Active', 'Sheet 2 Ref': 'KB 2 #1' }),
      masterRow({ 'Customer ID': 'C0175', 'Match Status': 'Sheet 1 only', 'Registered Name': 'AAM MINI MARKET', 'Outlet Status': 'Active' }),
      masterRow({ 'Customer ID': 'C0176', 'Match Status': 'Sheet 1 only', 'Registered Name': 'AAM MINI MARKET', 'Outlet Status': 'Active' }),
      ...extraRows,
    ]),
  };
}
