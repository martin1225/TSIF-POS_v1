/**
 * TSI Sales PWA — Google Apps Script backend (v2: its own database)
 * -----------------------------------------------------------------
 * Bound to the "TSI Sales DB" Google Sheet (owned by hq@tsifood.co).
 * Deployed as a Web App (Execute as: Me, Who has access: Anyone).
 *
 * Tabs (all owned by this script; created by setup()):
 *   Customers  one row per customer, key = customer_id (C0001…). HQ edits here.
 *   Items      products and prices, and POSM (kind = posm: racks, baskets, strips;
 *              price_consign = value). HQ edits here.
 *   Stock      consignment stock (and POSM) on each shop's shelf: qty + expiry per
 *              customer per item. Opening balance from the migration, then SET by each
 *              Consignment Statement (CON) to the total the rep counted. Cash sales
 *              don't change it. (Older CN notes added to it.)
 *   Docs       one row per transaction. doc_type CON / CS / VISIT (check-in: result, note,
 *              photo saved in Drive) made in the app, CN (older
 *              consignment notes; CN is kept for credit notes later) or
 *              FORM (older Google Form visits, imported). source = app / import-app / import-form.
 *   DocLines   item lines of every transaction.
 *   Counters   running numbers CON-YYMM-0001 / CS-YYMM-0001 (restart monthly).
 *   Routes     visit routes: route name, visit order (seq), customer_id. From the area
 *              tabs of LISTING OUTLET & QTY (importRoutes); HQ edits here afterwards.
 *   Agents     reps; the initial is used for offline temporary numbers.
 *   Settings   receipt header and footer.
 *
 * Endpoints (all need the shared API key):
 *   GET  ?action=ping&key=KEY        → { ok, time }
 *   GET  ?action=bootstrap&key=KEY   → { ok, debtors, items, agents, settings }
 *   GET  ?action=records&key=KEY&from=&to=&agent=&type=&q=&customer=  → { ok, records, truncated }
 *   POST body (text/plain JSON):
 *        { key, action:"submit", docs:[ doc, ... ] }
 *        → { ok, results:[ { uuid, ok, doc_no, duplicate, error } ] }
 *
 * The client sends POST bodies as text/plain so the browser does not send a
 * CORS preflight (Apps Script cannot answer OPTIONS requests).
 *
 * First-time setup: run setup(), then migrateFromOld() once (see README).
 */

var TZ = 'Asia/Kuala_Lumpur';

// Where migrateFromOld() copies from (IDs from the sheets' URLs).
var OLD_DB_ID = '1B_5UnbIUqTX2fJFUEfSrQk77OkcYbptr_yPUaxvRlMY';     // TSI Food DB (old)
var MASTER_ID = '1csrevoq037rDM6w04nMQXgskeGR2ReLoWWJd33Pu64w';     // LISTING OUTLET & QTY
var MASTER_TAB = 'Customer Master';

var TAB = {
  CUSTOMERS: 'Customers',
  ITEMS: 'Items',
  STOCK: 'Stock',
  DOCS: 'Docs',
  LINES: 'DocLines',
  COUNTERS: 'Counters',
  ROUTES: 'Routes',
  AGENTS: 'Agents',
  SETTINGS: 'Settings'
};

var HEAD = {
  CUSTOMERS: ['customer_id', 'name', 'shop', 'outlet_name', 'business_type', 'phone', 'agent',
    'area', 'status', 'consign_price', 'payment_terms', 'display', 'maps_link', 'maps_link_2',
    'registered_on', 'notes', 'app_ref'],
  // form_name = product name in the old Google Form ("Cash: <form_name>"); used by the migration.
  // kind: product (sold) or posm (display material lent to the shop; price_consign = its value).
  ITEMS: ['code', 'name', 'price_consign', 'price_cash', 'active', 'form_name', 'kind'],
  STOCK: ['customer_id', 'customer_name', 'item_code', 'item_name', 'qty', 'expiry_date',
    'updated_at', 'last_doc_no'],
  DOCS: ['uuid', 'doc_no', 'doc_type', 'datetime', 'agent', 'debtor_code', 'debtor_name',
    'shop_name', 'total_qty', 'total_amount', 'remarks', 'gps_lat', 'gps_lng', 'printed',
    'temp_no', 'received_at', 'price_tier', 'source', 'visit_result', 'photo', 'ref_doc', 'reason'],
  LINES: ['doc_no', 'item_code', 'item_name', 'qty', 'unit_price', 'amount', 'expiry_date',
    'line_type'],
  COUNTERS: ['doc_type', 'prefix', 'next_no', 'period'],
  ROUTES: ['route', 'seq', 'customer_id', 'customer_name', 'active'],
  AGENTS: ['name', 'initial', 'active'],
  SETTINGS: ['key', 'value']
};

// Seed data, written only when a tab is first created (the migration replaces it).
var SEED = {
  ITEMS: [
    ['ORI', 'Kerepek Ubi Masin 150g', 4.80, 4.50, true, 'Original', 'product'],
    ['CUR', 'Kerepek Ubi Kari Ayam 150g', 4.80, 4.50, true, 'Curry', 'product'],
    ['SSB', 'Kerepek Ubi Sambal 300g', 7.00, 6.60, true, 'Sira Sambal', 'product'],
    ['SKR', 'Kerepek Ubi Sambal Kering 150g', 4.80, 4.50, true, 'Sambal Kering', 'product'],
    ['JAG', 'Kerepek Ubi Jagung 150g', 4.80, 4.50, true, 'Jagung', 'product']
  ],
  // Added once to Items (when its "kind" column is new). Values from HQ.
  POSM: [
    ['RACK', 'Rack', 100, 100, true, '', 'posm'],
    ['BASKET', 'Table-top display basket', 20, 20, true, '', 'posm'],
    ['STRIP', 'Hanging strip', 10, 10, true, '', 'posm']
  ],
  COUNTERS: [['CON', 'CON', 1, ''], ['CS', 'CS', 1, '']],
  AGENTS: [['Martin', 'M', true], ['Zurina', 'Z', true], ['Aliff', 'A', true]],
  SETTINGS: [
    ['company_name', 'TSI Food Industries Sdn Bhd'],
    ['company_reg', '200401001627 (640130-M)'],
    ['company_address', 'PT 4260, Jalan 9/44, Kaw. Perindustrian Pengkalan Chepa II, 16100 Kota Bharu, Kelantan.'],
    ['company_phone', '+60 17-725 4898'],
    ['company_email', 'hq@tsifood.co'],
    ['receipt_footer', 'Thank you!'],
    ['visit_every_days', 14] // a shop not visited for this many days is "due" on the Route tab
  ]
};

// SHELF / POSM: the total now on the shop's shelf (Consignment Statement).
// CONSIGN / RETURN_EXPIRED: older consignment notes (added / took away). SOLD: cash sale.
var LINE_TYPES = { SHELF: 1, POSM: 1, CONSIGN: 1, SOLD: 1, RETURN_EXPIRED: 1, RETURN: 1, POSM_RETURN: 1, CREDIT: 1 };
// NEW: new account (adds a Customers row; usable at once). CLQ: request to close the account.
// CLS: account closing after HQ approved it: stock (RETURN) and POSM (POSM_RETURN) collected.
// CRN: Credit Note: money credited back to the shop (paid goods returned, overcharge); numbered
// CN-yymm-nnnn on the same counter as the older consignment notes. It never changes the shelf.
var DOC_TYPES = { CON: 1, CS: 1, CN: 1, VISIT: 1, NEW: 1, CLQ: 1, CLS: 1, CRN: 1 };
var COUNTER_OF = { CRN: 'CN' };
// Customers.status values. HQ approves a request by changing "Close requested" to "Close approved".
var STATUS = { ACTIVE: 'Active', CLOSE_REQUESTED: 'Close requested', CLOSE_APPROVED: 'Close approved', CLOSED: 'Closed' };
// Lines that are not counted in a document's total qty / amount.
var UNCOUNTED = { RETURN_EXPIRED: 1, POSM: 1, POSM_RETURN: 1 };
// Check-in results (doc_type VISIT).
var VISIT_RESULTS = { sold: 'Sold', closed: 'Shop closed', no_sales: 'No sales' };
var PHOTO_FOLDER = 'TSI Sales photos'; // in the Drive of the account that deployed the web app (hq@)
var PHOTO_MAX = 2000000;               // characters of base64 (~1.5 MB); the app sends ~150 KB

var RECORDS_LIMIT = 500; // max records returned by action=records

// Shown in the app's Settings, so you can tell which database a phone talks to.
var SERVER_NAME = 'TSI Sales DB v2';

/* ======================================================================
 * Setup (run once from the editor)
 * ==================================================================== */

/** Creates the tabs if missing and an API key if none exists. Logs the key. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone(TZ);
  ss.setSpreadsheetLocale('en_GB'); // dd/mm/yyyy dates
  ensureTabs_();
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('API_KEY');
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, '');
    props.setProperty('API_KEY', key);
  }
  Logger.log('Setup done. API key: ' + key);
  return key;
}

/** Run this to issue a new API key (old one stops working immediately). */
function rotateApiKey() {
  PropertiesService.getScriptProperties().deleteProperty('API_KEY');
  return setup();
}

/**
 * Run once from the editor after updating to the check-in version: it asks for permission to
 * use Google Drive (for check-in photos) and creates the "TSI Sales photos" folder.
 * Then deploy a New version.
 */
function setupPhotos() {
  var folder = photoFolder_();
  var msg = 'Photos are saved in: ' + folder.getUrl();
  Logger.log(msg);
  return msg;
}

function photoFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('PHOTO_FOLDER_ID');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* deleted: make a new one */ }
  }
  var folder = DriveApp.createFolder(PHOTO_FOLDER);
  props.setProperty('PHOTO_FOLDER_ID', folder.getId());
  return folder;
}

/** Saves a check-in photo (data URL or base64 JPEG) in the photos folder; returns its link. */
function savePhoto_(data, docNo, d) {
  var b64 = String(data).replace(/^data:image\/\w+;base64,/, '');
  var name = docNo + ' ' + d.debtor_code + ' ' + d.debtor_name.replace(/[\\/:*?"<>|]/g, ' ') + '.jpg';
  var blob = Utilities.newBlob(Utilities.base64Decode(b64), 'image/jpeg', name);
  return photoFolder_().createFile(blob).getUrl();
}

function ensureTabs_() {
  ensureSheet_(TAB.CUSTOMERS, HEAD.CUSTOMERS, []);
  ensureSheet_(TAB.ITEMS, HEAD.ITEMS, SEED.ITEMS.concat(SEED.POSM));
  ensurePosm_();
  ensureSheet_(TAB.STOCK, HEAD.STOCK, []);
  ensureSheet_(TAB.DOCS, HEAD.DOCS, []);
  ensureSheet_(TAB.LINES, HEAD.LINES, []);
  ensureSheet_(TAB.COUNTERS, HEAD.COUNTERS, SEED.COUNTERS);
  ensureSheet_(TAB.ROUTES, HEAD.ROUTES, []);
  ensureSheet_(TAB.AGENTS, HEAD.AGENTS, SEED.AGENTS);
  ensureSheet_(TAB.SETTINGS, HEAD.SETTINGS, SEED.SETTINGS);
}

/**
 * Items from before POSM existed have an empty "kind" column: mark them as products
 * and add the POSM rows once. Later edits by HQ (even deleting a POSM row) are kept.
 */
function ensurePosm_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TAB.ITEMS);
  var n = sh.getLastRow() - 1, col = HEAD.ITEMS.indexOf('kind') + 1;
  if (n < 1) return;
  var kinds = sh.getRange(2, col, n, 1).getValues();
  var codes = sh.getRange(2, 1, n, 1).getValues();
  if (kinds.some(function (k) { return String(k[0]).trim() !== ''; })) return;
  sh.getRange(2, col, n, 1).setValues(codes.map(function (c) { return [c[0] === '' ? '' : 'product']; }));
  var have = {};
  codes.forEach(function (c) { have[String(c[0])] = true; });
  var add = SEED.POSM.filter(function (r) { return !have[r[0]]; });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, HEAD.ITEMS.length).setValues(add);
}

/** Creates a tab with a header row (+ seed rows) only if it does not exist. */
function ensureSheet_(name, headers, seedRows) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (sh) {
    // Tab exists: only add header cells for columns introduced by newer code.
    var have = sh.getRange(1, 1, 1, headers.length).getValues()[0];
    for (var i = 0; i < headers.length; i++) {
      if (have[i] === '') sh.getRange(1, i + 1).setValue(headers[i]).setFontWeight('bold');
    }
    return sh;
  }
  sh = ss.insertSheet(name);
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  sh.setFrozenRows(1);
  if (seedRows.length) sh.getRange(2, 1, seedRows.length, headers.length).setValues(seedRows);
  return sh;
}

/* ======================================================================
 * HTTP entry points
 * ==================================================================== */

function doGet(e) {
  try {
    var p = (e && e.parameter) || {};
    checkKey_(p.key);
    if (p.action === 'ping') return json_({ ok: true, server: SERVER_NAME, time: new Date().toISOString() });
    if (p.action === 'bootstrap') return json_(bootstrap_());
    if (p.action === 'records') return json_(listRecords_(p));
    return json_({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    checkKey_(body.key);
    if (body.action === 'submit') {
      var docs = body.docs || (body.doc ? [body.doc] : []);
      return json_({ ok: true, results: submitDocs_(docs) });
    }
    return json_({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function checkKey_(key) {
  var stored = PropertiesService.getScriptProperties().getProperty('API_KEY');
  if (!stored) throw new Error('Server not set up: run setup() in the Apps Script editor');
  if (!key || String(key) !== stored) throw new Error('Invalid API key');
}

/* ======================================================================
 * Bootstrap: master data for the app
 * ==================================================================== */

function bootstrap_() {
  ensureTabs_();
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  var items = readTable_(ss.getSheetByName(TAB.ITEMS))
    .filter(function (r) { return r.code && isTrue_(r.active); })
    .map(function (r) {
      return { code: String(r.code), name: String(r.name),
        price_consign: num_(r.price_consign), price_cash: num_(r.price_cash),
        kind: String(r.kind || '').trim().toLowerCase() === 'posm' ? 'posm' : 'product' };
    });

  // Shelf stock per customer: { C0001: { stock: {ORI: 5}, exp: {ORI: '2027-01-31'} } }
  var shelf = {};
  readTable_(ss.getSheetByName(TAB.STOCK)).forEach(function (r) {
    var id = String(r.customer_id || ''), code = String(r.item_code || '');
    if (!id || !code) return;
    var s = shelf[id] = shelf[id] || { stock: {}, exp: {} };
    s.stock[code] = num_(r.qty);
    var iso = toIsoDate_(r.expiry_date);
    if (iso) s.exp[code] = iso;
  });

  // Last visit per customer: the newest document of any type (old Form visits included).
  var lastVisit = {};
  var dsh = ss.getSheetByName(TAB.DOCS);
  if (dsh.getLastRow() > 1) {
    dsh.getRange(2, 4, dsh.getLastRow() - 1, 3).getValues().forEach(function (r) { // datetime, agent, debtor_code
      var id = String(r[2] || ''), dt = toDate_(r[0]);
      if (id && dt && (!lastVisit[id] || dt > lastVisit[id])) lastVisit[id] = dt;
    });
  }

  var debtors = [];
  readTable_(ss.getSheetByName(TAB.CUSTOMERS)).forEach(function (r) {
    var id = String(r.customer_id || '').trim(), name = String(r.name || '').trim();
    if (!id || !name) return;
    if (String(r.status || '').trim().toLowerCase() === 'closed') return;
    var s = shelf[id] || { stock: {}, exp: {} };
    debtors.push({ code: id, name: name, shop: String(r.shop || '').trim(),
      area: String(r.area || '').trim(), tier: isTrue_(r.consign_price) ? 'consign' : 'cash',
      phone: String(r.phone || '').trim(),
      status: String(r.status || '').trim().toLowerCase() === 'active' ? '' : String(r.status || '').trim(),
      stock: s.stock, exp: s.exp, maps: String(r.maps_link || r.maps_link_2 || '').trim(),
      last_visit: lastVisit[id] ? Utilities.formatDate(lastVisit[id], TZ, 'yyyy-MM-dd') : '' });
  });
  debtors.sort(function (a, b) { return a.name.localeCompare(b.name); });

  // Routes in sheet order, stops by seq. Inactive rows are skipped.
  var routes = [], byName = {};
  readTable_(ss.getSheetByName(TAB.ROUTES)).forEach(function (r) {
    var name = String(r.route || '').trim(), id = String(r.customer_id || '').trim();
    if (!name || !id || String(r.active) !== '' && !isTrue_(r.active)) return;
    if (!byName[name]) { byName[name] = { name: name, stops: [] }; routes.push(byName[name]); }
    byName[name].stops.push({ id: id, seq: num_(r.seq) });
  });
  routes.forEach(function (rt) {
    rt.stops.sort(function (a, b) { return a.seq - b.seq; });
    rt.stops = rt.stops.map(function (s) { return s.id; });
  });

  var agents = readTable_(ss.getSheetByName(TAB.AGENTS))
    .filter(function (r) { return r.name && isTrue_(r.active); })
    .map(function (r) { return { name: String(r.name), initial: String(r.initial || '') }; });

  var settings = {};
  readTable_(ss.getSheetByName(TAB.SETTINGS)).forEach(function (r) {
    if (r.key && r.key !== 'migrated_at') settings[String(r.key)] = String(r.value == null ? '' : r.value);
  });

  return { ok: true, server: SERVER_NAME, debtors: debtors, items: items, agents: agents, settings: settings, routes: routes,
    time: new Date().toISOString() };
}

/* ======================================================================
 * Submit documents
 * ==================================================================== */

/**
 * Writes documents. Idempotent: a document whose uuid is already in "Docs"
 * is not written again; its existing doc_no is returned instead.
 * Everything runs inside one script lock so running numbers never collide.
 */
function submitDocs_(docs) {
  if (!docs.length) return [];
  ensureTabs_();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000); // throws if it cannot get the lock in 30 s; the client retries later
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var docsSheet = ss.getSheetByName(TAB.DOCS);
    var existing = existingDocs_(docsSheet);          // uuid → doc_no
    var usedNos = {};
    Object.keys(existing).forEach(function (u) { usedNos[existing[u]] = true; });
    var stock = new StockBook_(ss);
    var results = [];

    docs.forEach(function (doc) {
      var uuid = doc && doc.uuid ? String(doc.uuid) : '';
      try {
        if (existing[uuid]) {
          results.push({ uuid: uuid, ok: true, doc_no: existing[uuid], duplicate: true });
          return;
        }
        var d = validateDoc_(doc);
        if (d.doc_type === 'NEW') {
          // The phone used a temporary code (app_ref) for this customer; later documents
          // that still carry it are matched to the new customer_id.
          d.debtor_code = addCustomer_(ss, d.customer, d.agent, d.debtor_code, d.datetime);
          d.remarks = d.remarks || d.customer.notes;
          stock.customers = null;                         // reload: the new customer is known now
        }
        d.debtor_code = stock.customerId(d.debtor_code, d.debtor_name);
        var status = d.doc_type === 'CLQ' || d.doc_type === 'CLS' ? customerStatus_(ss, d.debtor_code) : null;
        if (status && !status.row) throw new Error('Customer ' + d.debtor_code + ' not found');
        if (d.doc_type === 'CLS' && status.status !== STATUS.CLOSE_APPROVED) {
          throw new Error('HQ has not approved closing this account (status: ' + (status.status || STATUS.ACTIVE) + ')');
        }
        // A number already in Docs (e.g. a counter row deleted by hand) is skipped.
        var docNo = nextDocNo_(ss, COUNTER_OF[d.doc_type] || d.doc_type);
        while (usedNos[docNo]) docNo = nextDocNo_(ss, COUNTER_OF[d.doc_type] || d.doc_type);
        usedNos[docNo] = true;
        // The photo first: if Drive fails, nothing is written and the phone tries again later
        // (that number is then skipped).
        if (d.photo_data) {
          try { d.photo = savePhoto_(d.photo_data, docNo, d); } catch (pe) {
            results.push({ uuid: uuid, ok: false, retry: true, error: 'Photo not saved (will retry): ' + (pe.message || pe) });
            return;
          }
        }
        // Write order: lines, stock, then the Docs row last. The Docs row
        // is the "committed" marker used for duplicate checks.
        writeLines_(ss, docNo, d);
        stock.apply(docNo, d);
        if (d.doc_type === 'CLQ' && status.status !== STATUS.CLOSE_APPROVED && status.status !== STATUS.CLOSED) {
          setCustomerStatus_(ss, status, STATUS.CLOSE_REQUESTED, docNo + ' ' + d.agent + ': ' + d.remarks);
        }
        if (d.doc_type === 'CLS') setCustomerStatus_(ss, status, STATUS.CLOSED, docNo + ' stock and POSM collected');
        writeDoc_(docsSheet, docNo, d);
        SpreadsheetApp.flush();
        existing[uuid] = docNo;
        results.push({ uuid: uuid, ok: true, doc_no: docNo, duplicate: false });
      } catch (err) {
        results.push({ uuid: uuid, ok: false, error: String(err.message || err) });
      }
    });
    return results;
  } finally {
    lock.releaseLock();
  }
}

/** Checks and normalises one incoming document. Amounts are recalculated here. */
function validateDoc_(doc) {
  if (!doc || !doc.uuid) throw new Error('Missing uuid');
  if (!DOC_TYPES[doc.doc_type]) throw new Error('Unknown doc_type: ' + doc.doc_type);
  var cust = null;
  if (doc.doc_type === 'NEW') {
    var c = doc.customer || {};
    if (!String(c.name || '').trim()) throw new Error('A new account needs a name');
    cust = {};
    ['name', 'shop', 'business_type', 'phone', 'area', 'route', 'maps', 'notes'].forEach(function (k) {
      cust[k] = String(c[k] == null ? '' : c[k]).trim();
    });
    cust.tier = c.tier === 'consign' ? 'consign' : 'cash';
    doc.debtor_name = doc.debtor_name || cust.name;
  }
  if (!doc.agent) throw new Error('Missing agent');
  if (!doc.debtor_name) throw new Error('Missing debtor_name');

  var when = doc.datetime ? new Date(doc.datetime) : new Date();
  if (isNaN(when.getTime())) throw new Error('Bad datetime');

  var lines = (doc.lines || []).map(function (l) {
    if ({ VISIT: 1, NEW: 1, CLQ: 1 }[doc.doc_type]) throw new Error('This document has no item lines');
    var type = l.line_type || { CS: 'SOLD', CN: 'CONSIGN', CON: 'SHELF', CLS: 'RETURN', CRN: 'CREDIT' }[doc.doc_type];
    if (!LINE_TYPES[type]) throw new Error('Bad line_type: ' + type);
    if (doc.doc_type === 'CS' && type !== 'SOLD') throw new Error('Cash sale lines must be SOLD');
    if (doc.doc_type === 'CN' && type !== 'CONSIGN' && type !== 'RETURN_EXPIRED') throw new Error('Bad line on a consignment note: ' + type);
    if (doc.doc_type === 'CON' && type !== 'SHELF' && type !== 'POSM' && type !== 'RETURN_EXPIRED') throw new Error('Consignment statement lines must be SHELF, POSM or RETURN_EXPIRED');
    if ((doc.doc_type === 'CRN') !== (type === 'CREDIT')) throw new Error('CREDIT lines are only for a credit note, and a credit note has only CREDIT lines');
    if (doc.doc_type === 'CLS' && type !== 'RETURN' && type !== 'POSM_RETURN') throw new Error('Closing lines must be RETURN or POSM_RETURN');
    if (doc.doc_type !== 'CLS' && (type === 'RETURN' || type === 'POSM_RETURN')) throw new Error(type + ' lines are only for an account closing');
    var qty = Number(l.qty);
    if (!(qty >= 0) || Math.floor(qty) !== qty) throw new Error('Bad qty for ' + l.item_name);
    var price = round2_(num_(l.unit_price));
    // Expired stock pulled back is not charged.
    var amount = type === 'RETURN_EXPIRED' ? 0 : round2_(qty * price);
    return {
      item_code: String(l.item_code || 'OTHER'),
      item_name: String(l.item_name || ''),
      qty: qty, unit_price: price, amount: amount,
      expiry: parseDate_(l.expiry_date),
      line_type: type
    };
  // A statement line of 0 is kept: it empties that item on the shelf.
  }).filter(function (l) { return l.qty > 0 || l.expiry || l.line_type === 'SHELF' || l.line_type === 'POSM'; });

  // Totals: what was sold / consigned / is on the shelf (not expired returns, not POSM).
  var main = lines.filter(function (l) { return !UNCOUNTED[l.line_type]; });
  var visit = doc.doc_type === 'VISIT';
  if (doc.doc_type === 'CRN') {
    if (!String(doc.reason || '').trim()) throw new Error('A credit note needs a reason');
    if (!lines.some(function (l) { return l.amount > 0; })) throw new Error('A credit note needs an amount');
  }
  if (visit && !VISIT_RESULTS[doc.visit_result]) throw new Error('visit_result must be sold, closed or no_sales');
  var photo = visit && doc.photo_data ? String(doc.photo_data) : '';
  if (photo.length > PHOTO_MAX) throw new Error('Photo too large');
  return {
    uuid: String(doc.uuid),
    doc_type: doc.doc_type,
    datetime: when,
    agent: String(doc.agent),
    debtor_code: String(doc.debtor_code || ''),
    debtor_name: String(doc.debtor_name),
    shop_name: String(doc.shop_name || ''),
    remarks: String(doc.remarks || ''),
    gps_lat: doc.gps_lat == null ? '' : doc.gps_lat,
    gps_lng: doc.gps_lng == null ? '' : doc.gps_lng,
    printed: Number(doc.printed) || 0,
    temp_no: String(doc.temp_no || ''),
    price_tier: doc.price_tier === 'consign' || doc.price_tier === 'cash' ? doc.price_tier
      : (doc.doc_type === 'CS' || doc.doc_type === 'CRN' ? 'cash' : 'consign'),
    visit_result: visit ? String(doc.visit_result) : '',
    photo_data: photo,
    photo: '',
    customer: cust,
    ref_doc: String(doc.ref_doc || '').trim().toUpperCase(),
    reason: String(doc.reason || '').trim(),
    lines: lines,
    total_qty: main.reduce(function (s, l) { return s + l.qty; }, 0),
    total_amount: round2_(main.reduce(function (s, l) { return s + l.amount; }, 0))
  };
}

/**
 * Next running number, e.g. CN-2511-0001. The counter resets when the month
 * (Malaysia time, at the moment the server receives the document) changes.
 * Must be called while holding the script lock.
 */
function nextDocNo_(ss, docType) {
  var sh = ss.getSheetByName(TAB.COUNTERS);
  var values = sh.getDataRange().getValues();
  var period = Utilities.formatDate(new Date(), TZ, 'yyMM');
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) !== docType) continue;
    var prefix = String(values[i][1] || docType);
    var next = Number(values[i][2]) || 1;
    if (String(values[i][3]) !== period) next = 1; // new month → restart at 1
    sh.getRange(i + 1, 3, 1, 2).setValues([[next + 1, period]]);
    return prefix + '-' + period + '-' + ('000' + next).slice(-4);
  }
  // Counter row missing (someone deleted it): recreate it.
  sh.appendRow([docType, docType, 2, period]);
  return docType + '-' + period + '-0001';
}

function writeLines_(ss, docNo, d) {
  if (!d.lines.length) return;
  var sh = ss.getSheetByName(TAB.LINES);
  var rows = d.lines.map(function (l) {
    return [docNo, l.item_code, l.item_name, l.qty, l.unit_price, l.amount, l.expiry || '', l.line_type];
  });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, HEAD.LINES.length).setValues(rows);
}

function writeDoc_(sh, docNo, d) {
  sh.appendRow([d.uuid, docNo, d.doc_type, d.datetime, d.agent, d.debtor_code, d.debtor_name,
    d.shop_name, d.total_qty, d.total_amount, d.remarks, d.gps_lat, d.gps_lng, d.printed,
    d.temp_no, new Date(), d.visit_result ? '' : d.price_tier, 'app', d.visit_result, d.photo, d.ref_doc, d.reason]);
}

/**
 * Adds a customer from the app (new account) and returns its customer_id (C0001 style,
 * one more than the highest). Columns are found by header name. With a route, the shop is
 * added at the end of that route.
 */
function addCustomer_(ss, c, agent, appRef, when) {
  var sh = ss.getSheetByName(TAB.CUSTOMERS);
  var values = sh.getDataRange().getValues();
  var head = values[0].map(function (h) { return String(h).trim(); });
  var max = 0, again = '';
  values.slice(1).forEach(function (r) {
    var m = /^C(\d+)$/.exec(String(r[head.indexOf('customer_id')]).trim());
    if (m) max = Math.max(max, Number(m[1]));
    if (appRef && String(r[head.indexOf('app_ref')]).trim() === appRef) again = String(r[head.indexOf('customer_id')]).trim();
  });
  if (again) return again; // sent before but not finished: don't add the customer twice
  var id = 'C' + ('000' + (max + 1)).slice(-4);
  var o = { customer_id: id, name: c.name, shop: c.shop, business_type: c.business_type, phone: c.phone,
    agent: agent, area: c.area, status: STATUS.ACTIVE, consign_price: c.tier === 'consign',
    maps_link: c.maps, registered_on: when, notes: c.notes, app_ref: appRef || '' };
  sh.appendRow(head.map(function (h) { return o[h] === undefined ? '' : o[h]; }));
  if (c.route) {
    var rs = ss.getSheetByName(TAB.ROUTES), seq = 0;
    readTable_(rs).forEach(function (r) {
      if (String(r.route).trim() === c.route) seq = Math.max(seq, num_(r.seq));
    });
    rs.appendRow([c.route, seq + 1, id, c.name, true]);
  }
  return id;
}

/** { row, col, status } of a customer in Customers (row 0 = not found). */
function customerStatus_(ss, id) {
  var sh = ss.getSheetByName(TAB.CUSTOMERS);
  var values = sh.getDataRange().getValues();
  var head = values[0].map(function (h) { return String(h).trim(); });
  var ci = head.indexOf('customer_id'), si = head.indexOf('status'), ni = head.indexOf('notes');
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][ci]).trim() === id) {
      return { sh: sh, row: i + 1, col: si + 1, notesCol: ni + 1, notes: String(values[i][ni] || ''), status: String(values[i][si] || '').trim() };
    }
  }
  return { row: 0 };
}

function setCustomerStatus_(ss, st, status, note) {
  st.sh.getRange(st.row, st.col).setValue(status);
  if (note && st.notesCol > 0) {
    var when = Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy');
    st.sh.getRange(st.row, st.notesCol).setValue((st.notes ? st.notes + '\n' : '') + when + ' ' + note);
  }
}

/**
 * The Stock tab, loaded once per submit batch.
 *   SHELF / POSM (Consignment Statement) set the shelf to the counted total and its expiry.
 *   CONSIGN (older notes) adds, RETURN_EXPIRED takes away. SOLD (cash sale) changes nothing.
 * "OTHER" items typed on the spot, and customers not in Customers, are not tracked.
 */
function StockBook_(ss) {
  this.ss = ss;
  this.sh = ss.getSheetByName(TAB.STOCK);
  var n = this.sh.getLastRow() - 1;
  this.rows = n > 0 ? this.sh.getRange(2, 1, n, HEAD.STOCK.length).getValues() : [];
  this.index = {};
  for (var i = 0; i < this.rows.length; i++) this.index[this.rows[i][0] + '|' + this.rows[i][2]] = i;
  this.customers = null;
}

/** The customer_id for a document: the code sent by the app if it is a known id, else a name match. */
StockBook_.prototype.customerId = function (code, name) {
  if (!this.customers) {
    var ids = {}, names = {}, refs = {};
    readTable_(this.ss.getSheetByName(TAB.CUSTOMERS)).forEach(function (r) {
      var id = String(r.customer_id || '').trim();
      if (!id) return;
      ids[id] = true;
      var ref = String(r.app_ref || '').trim();
      if (ref) refs[ref] = id;
      [r.name, r.shop, r.outlet_name].forEach(function (x) {
        var k = normName_(x);
        if (k && !names[k]) names[k] = id;
      });
    });
    this.customers = { ids: ids, names: names, refs: refs };
  }
  code = String(code || '').trim();
  if (this.customers.ids[code]) return code;
  if (this.customers.refs[code]) return this.customers.refs[code];
  return this.customers.names[normName_(name)] || this.customers.names[normName_(code)] || code;
};

StockBook_.prototype.apply = function (docNo, d) {
  if (!this.customers || !this.customers.ids[d.debtor_code]) return;
  var self = this, now = new Date();
  if (d.doc_type === 'CLS') {
    // Closing: everything goes back, whatever was counted, so the shop's shelf is empty.
    this.rows.forEach(function (row, i) {
      if (row[0] !== d.debtor_code || (!num_(row[4]) && !row[5])) return;
      row[4] = 0; row[5] = ''; row[6] = now; row[7] = docNo;
      self.sh.getRange(i + 2, 1, 1, HEAD.STOCK.length).setValues([row]);
    });
    return;
  }
  d.lines.forEach(function (l) {
    if (!l.item_code || l.item_code === 'OTHER') return;
    if (l.line_type === 'SOLD' || l.line_type === 'CREDIT') return; // the next statement's count covers the shelf
    if (l.line_type === 'RETURN_EXPIRED' && d.doc_type === 'CON') return; // already left out of the counted total
    var k = d.debtor_code + '|' + l.item_code;
    var i = self.index[k];
    if (i == null) {
      self.rows.push([d.debtor_code, d.debtor_name, l.item_code, l.item_name, 0, '', now, docNo]);
      i = self.index[k] = self.rows.length - 1;
    }
    var row = self.rows[i];
    if (l.line_type === 'SHELF' || l.line_type === 'POSM') {
      row[4] = l.qty;                                   // the counted total replaces the old one
      if (!l.qty) row[5] = '';                          // nothing left: no expiry
      else if (l.expiry) row[5] = l.expiry;
    } else if (l.line_type === 'CONSIGN') {
      row[4] = num_(row[4]) + l.qty;
      if (l.expiry) row[5] = l.expiry;
    } else {                                            // RETURN_EXPIRED
      row[4] = num_(row[4]) - l.qty;
    }
    row[6] = now;
    row[7] = docNo;
    self.sh.getRange(i + 2, 1, 1, HEAD.STOCK.length).setValues([row]);
  });
};

/* ======================================================================
 * Records: every transaction, for the app's "All records" view
 * ==================================================================== */

/**
 * GET ?action=records&key=K&from=YYYY-MM-DD&to=YYYY-MM-DD&agent=&q=&type=
 *   type: '' (all) | CON | CS | CRN | VISIT | NEW | CLQ | CLS | CN | FORM (older Google Form visits)
 *   customer: one customer_id only (the app's customer card)
 *   q: text to find in customer / shop name, customer id or document number
 * Newest first. Default range: the last 7 days. At most RECORDS_LIMIT records.
 */
function listRecords_(p) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var start = p.from ? parseDate_(p.from) : new Date(today.getTime() - 6 * 864e5);
  var end = new Date((p.to ? parseDate_(p.to) : today).getTime() + 864e5); // exclusive
  var agent = String(p.agent || '').trim().toLowerCase();
  var q = String(p.q || '').trim().toUpperCase();
  var type = String(p.type || '').toUpperCase();
  var customer = String(p.customer || '').trim();

  var out = [];
  readTable_(ss.getSheetByName(TAB.DOCS)).forEach(function (r) {
    var dt = toDate_(r.datetime);
    if (!dt || dt < start || dt >= end) return;
    if (type && String(r.doc_type) !== type) return;
    if (customer && String(r.debtor_code || '').trim() !== customer) return;
    if (agent && String(r.agent).trim().toLowerCase() !== agent) return;
    if (q && [r.debtor_name, r.shop_name, r.debtor_code, r.doc_no, r.temp_no].join(' ').toUpperCase().indexOf(q) < 0) return;
    var isForm = String(r.doc_type) === 'FORM';
    out.push({
      id: String(r.uuid), source: isForm ? 'form' : 'app', doc_type: String(r.doc_type),
      doc_no: String(r.doc_no), temp_no: String(r.temp_no || ''),
      datetime: dt.toISOString(), agent: String(r.agent), debtor_code: String(r.debtor_code || ''),
      debtor_name: String(r.debtor_name), shop_name: String(r.shop_name || ''),
      remarks: String(r.remarks || ''), total_qty: num_(r.total_qty),
      total_amount: isForm || r.total_amount === '' ? null : num_(r.total_amount),
      price_tier: String(r.price_tier || ''), lines: [],
      ref_doc: String(r.ref_doc || ''), reason: String(r.reason || ''),
      visit_result: String(r.visit_result || ''), photo: String(r.photo || ''),
      gps_lat: r.gps_lat === '' ? null : num_(r.gps_lat), gps_lng: r.gps_lng === '' ? null : num_(r.gps_lng)
    });
  });

  out.sort(function (a, b) { return a.datetime < b.datetime ? 1 : a.datetime > b.datetime ? -1 : 0; });
  var truncated = out.length > RECORDS_LIMIT;
  out = out.slice(0, RECORDS_LIMIT);

  var byNo = {};
  out.forEach(function (r) { byNo[r.doc_no] = r; });
  var sh = ss.getSheetByName(TAB.LINES);
  if (out.length && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.LINES.length).getValues().forEach(function (l) {
      var rec = byNo[String(l[0])];
      if (!rec) return;
      rec.lines.push({ item_code: String(l[1]), item_name: String(l[2]), qty: num_(l[3]),
        unit_price: num_(l[4]), amount: num_(l[5]), expiry_date: toIsoDate_(l[6]),
        line_type: String(l[7]) });
    });
  }
  return {
    ok: true, records: out, truncated: truncated,
    from: Utilities.formatDate(start, TZ, 'yyyy-MM-dd'),
    to: Utilities.formatDate(new Date(end.getTime() - 864e5), TZ, 'yyyy-MM-dd')
  };
}

/* ======================================================================
 * Migration from the old sheets (run once, from the editor)
 * ==================================================================== */

/**
 * Fills this database from:
 *   - "Customer Master" (LISTING OUTLET & QTY): customers, opening shelf stock and expiry
 *   - the old TSI Food DB: Items, Agents, Settings, Counters, the app's Docs/DocLines,
 *     and every older Google Form visit in "Form: Sales Record" (as FORM documents).
 * Safe to run again (e.g. on switch-over day to pick up the latest visits) as long
 * as no phone has sent a document to this database yet; after that it refuses,
 * so live data is never wiped. Logs a summary.
 */
function migrateFromOld() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  setup();
  // Documents from the app, except the smoke test's (test-api.sh, uuid "test-…").
  var live = readTable_(ss.getSheetByName(TAB.DOCS)).filter(function (r) {
    return r.source === 'app' && String(r.uuid).indexOf('test-') !== 0;
  });
  if (live.length) {
    throw new Error('Not migrated: this database already has ' + live.length +
      ' document(s) sent by the app. Migrating again would overwrite live data.');
  }
  var old = SpreadsheetApp.openById(OLD_DB_ID);
  var master = SpreadsheetApp.openById(MASTER_ID).getSheetByName(MASTER_TAB);
  if (!master) throw new Error('Tab "' + MASTER_TAB + '" not found in the customer master sheet');
  var report = [];

  // 1) Items: the old Items tab as it is, plus products that only appear in Customer Master.
  var items = table_(old.getSheetByName('Items'), HEAD.ITEMS);
  if (!items.length) items = SEED.ITEMS.slice();
  var mv = master.getDataRange().getValues();
  var mh = mv[0].map(function (h) { return String(h).trim(); });
  var productCols = {}; // product name → { qty: col, exp: col }
  var productOrder = [];
  mh.forEach(function (h, i) {
    var m = /^Qty: (.+)$/.exec(h) || /^Last Exp \(Sheet 1\): (.+)$/.exec(h);
    if (!m) return;
    var name = m[1].split(' / ')[0].trim();
    if (!productCols[name]) { productCols[name] = {}; productOrder.push(name); }
    productCols[name][h.indexOf('Qty: ') === 0 ? 'qty' : 'exp'] = i;
  });
  var codeOf = {}; // product name (upper) → item code
  items.forEach(function (it) {
    if (it[5]) codeOf[String(it[5]).trim().toUpperCase()] = it[0];
    codeOf[String(it[1]).trim().toUpperCase()] = it[0];
  });
  var added = [];
  productOrder.forEach(function (name) {
    if (codeOf[name.toUpperCase()]) return;
    var code = newItemCode_(name, items);
    items.push([code, name, 4.80, 4.50, true, name, 'product']);
    codeOf[name.toUpperCase()] = code;
    added.push(code + ' = ' + name);
  });
  if (added.length) report.push('New items, CHECK THEIR NAMES AND PRICES in Items: ' + added.join(', '));
  items.forEach(function (it) { if (!it[6]) it[6] = 'product'; });
  SEED.POSM.forEach(function (r) {
    if (!items.some(function (it) { return it[0] === r[0]; })) items.push(r.slice());
  });
  var itemName = {};
  items.forEach(function (it) { itemName[it[0]] = it[1]; });

  // 2) Customers and opening stock from Customer Master.
  var get = function (r, h) { var i = mh.indexOf(h); return i < 0 ? '' : r[i]; };
  var customers = [], stock = [], firstId = {}, nameToId = {}, looseToId = {};
  mv.slice(1).forEach(function (r) {
    var id = String(get(r, 'Customer ID')).trim();
    var name = String(get(r, 'Registered Name') || get(r, 'Business Name') || get(r, 'Name in Outlet Listing')).trim();
    if (!id || !name) return;
    var notes = [];
    if (String(get(r, 'Match Status')).trim() === 'Sheet 1 only') notes.push('Review: not in the outlet listing');
    if (String(get(r, 'Match Confidence')).trim() === 'Review') notes.push('Review: check match');
    var key = name.toUpperCase();
    if (firstId[key]) notes.push('Review: same name as ' + firstId[key]);
    else firstId[key] = id;
    if (get(r, 'Review Notes')) notes.push(String(get(r, 'Review Notes')));
    if (get(r, 'Changed from Sheet 1')) notes.push(String(get(r, 'Changed from Sheet 1')));
    customers.push([id, name, String(get(r, 'Business Name')).trim(),
      String(get(r, 'Name in Outlet Listing')).trim(), String(get(r, 'Business Type')),
      String(get(r, 'Phone (WhatsApp)')), String(get(r, 'Agent')), String(get(r, 'Area')),
      String(get(r, 'Outlet Status') || 'Active'), false, String(get(r, 'Payment Terms')),
      String(get(r, 'Display')), String(get(r, 'Google Maps Link')), String(get(r, 'Other Maps Link')),
      toDate_(get(r, 'Registered On')) || '', notes.join('; '), '']);
    [name, get(r, 'Business Name'), get(r, 'Name in Outlet Listing')].forEach(function (n) {
      var k = normName_(n), lk = looseName_(n);
      if (k && !nameToId[k]) nameToId[k] = id;
      if (lk && !looseToId[lk]) looseToId[lk] = id;
    });
    productOrder.forEach(function (pname) {
      var pc = productCols[pname];
      var qty = pc.qty == null ? 0 : num_(r[pc.qty]);
      var exp = pc.exp == null ? '' : toIsoDate_(r[pc.exp]);
      if (!qty && !exp) return;
      var code = codeOf[pname.toUpperCase()];
      stock.push([id, name, code, itemName[code], qty, exp ? parseDate_(exp) : '', new Date(), 'OPENING']);
    });
  });
  report.push(customers.length + ' customers, ' + stock.length + ' opening stock rows');
  // Exact name match first, then a looser one ("NIBONG MAKMUR ENTERPRISE" = "NIBONG MAKMUR").
  var idOf = function (a, b) {
    return nameToId[normName_(a)] || nameToId[normName_(b)] || looseToId[looseName_(a)] || looseToId[looseName_(b)] || '';
  };

  // 3) The app's documents so far (old Docs / DocLines).
  var docs = [], lines = [], unmatched = {};
  table_(old.getSheetByName('Docs'), HEAD.DOCS).forEach(function (d) {
    var id = idOf(d[5], d[6]);
    if (!id) unmatched[String(d[6]).trim()] = true;
    d[5] = id;
    d[17] = 'import-app';
    docs.push(d);
  });
  var nApp = docs.length;
  table_(old.getSheetByName('DocLines'), HEAD.LINES).forEach(function (l) { lines.push(l); });

  // 4) Older Google Form visits → FORM documents. Rows written by the app ("[CS-…]") are already in Docs.
  var form = old.getSheetByName('Form: Sales Record');
  var fv = form && form.getLastRow() > 1 ? form.getDataRange().getValues() : [[]];
  var fh = fv[0].map(function (h) { return String(h).trim(); });
  var fc = function (h) { return fh.indexOf(h); };
  var formProducts = []; // [ code, name, cashCol, expCol ]
  fh.forEach(function (h, i) {
    if (h.indexOf('Cash: ') !== 0) return;
    var pname = h.slice(6);
    var code = codeOf[pname.toUpperCase()] || 'OTHER';
    formProducts.push([code, code === 'OTHER' ? pname : itemName[code], i, fc('Exp: ' + pname)]);
  });
  for (var i = 1; i < fv.length; i++) {
    var v = fv[i];
    var note = String(v[fc('Catatan')] || '');
    if (/^\[(CS|CN)-\d{4}-\d{4}\]/.test(note)) continue;
    var when = toDate_(v[fc('Timestamp')]);
    var cname = String(v[fc('Nama Syarikat')] || '').trim();
    if (!when || !cname) continue;
    var docNo = 'F-' + ('0000' + (i + 1)).slice(-5); // F- + row number in the old Form tab
    var qtyTotal = 0;
    formProducts.forEach(function (p) {
      var qty = num_(v[p[2]]);
      var exp = p[3] >= 0 ? toIsoDate_(v[p[3]]) : '';
      if (!qty && !exp) return;
      qtyTotal += qty;
      lines.push([docNo, p[0], p[1], qty, '', '', exp ? parseDate_(exp) : '', 'FORM']);
    });
    var cid = idOf(cname, v[fc('Nama Kedai')]);
    if (!cid) unmatched[cname] = true;
    docs.push(['form-' + (i + 1), docNo, 'FORM', when, String(v[fc('Agent')] || ''), cid, cname,
      String(v[fc('Nama Kedai')] || '').trim(), qtyTotal, '', note, '', '', 0, '', when, '', 'import-form', '', '', '', '']);
  }
  report.push((docs.length - nApp) + ' Google Form visits, ' + nApp + ' app documents, ' + lines.length + ' lines');
  var un = Object.keys(unmatched);
  if (un.length) report.push(un.length + ' customer names in old transactions are not in Customer Master (kept by name, no customer_id): ' + un.slice(0, 40).join(' | ') + (un.length > 40 ? ' …' : ''));

  // 5) Agents, Settings, Counters: copied from the old database when it has them.
  var agents = table_(old.getSheetByName('Agents'), HEAD.AGENTS);
  var settings = table_(old.getSheetByName('Settings'), HEAD.SETTINGS);
  var counters = table_(old.getSheetByName('Counters'), HEAD.COUNTERS);
  settings = (settings.length ? settings : SEED.SETTINGS.slice()).filter(function (s) { return s[0] !== 'migrated_at'; });
  if (!settings.some(function (s) { return s[0] === 'visit_every_days'; })) settings.push(['visit_every_days', 14]);
  settings.push(['migrated_at', new Date()]);

  // 6) Write everything (replaces the data rows of each tab).
  docs.sort(function (a, b) { return (toDate_(a[3]) || 0) - (toDate_(b[3]) || 0); });
  writeTable_(ss, TAB.ITEMS, HEAD.ITEMS, items);
  writeTable_(ss, TAB.CUSTOMERS, HEAD.CUSTOMERS, customers);
  writeTable_(ss, TAB.STOCK, HEAD.STOCK, stock);
  writeTable_(ss, TAB.DOCS, HEAD.DOCS, docs);
  writeTable_(ss, TAB.LINES, HEAD.LINES, lines);
  writeTable_(ss, TAB.AGENTS, HEAD.AGENTS, agents.length ? agents : SEED.AGENTS);
  writeTable_(ss, TAB.SETTINGS, HEAD.SETTINGS, settings);
  writeTable_(ss, TAB.COUNTERS, HEAD.COUNTERS, counters.length ? counters : SEED.COUNTERS);
  report.push(importRoutes());
  report.push(repairExpiry());
  // Tick boxes for consign_price (only on real rows: an unticked box counts as a filled row).
  if (customers.length) ss.getSheetByName(TAB.CUSTOMERS).getRange(2, 10, customers.length, 1).insertCheckboxes();

  var msg = 'Migration done.\n' + report.join('\n');
  Logger.log(msg);
  return msg;
}

/**
 * Sets every shelf expiry date in the Stock tab to the date on that shop's LATEST document
 * for that item (old Google Form visits and app documents), like the old "Last Visit" tab.
 * Needed because the opening dates from Customer Master ("Last Exp (Sheet 1)") are an older
 * snapshot. Only statements, older consignment notes and Form visits count (not cash sales
 * or expired returns); a later document without a date keeps the
 * earlier date. Safe to run again; migrateFromOld runs it too.
 */
var SHELF_DATE_LINES = { SHELF: 1, POSM: 1, CONSIGN: 1, FORM: 1 }; // lines that record the shelf's expiry
function repairExpiry() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var known = {};
  readTable_(ss.getSheetByName(TAB.CUSTOMERS)).forEach(function (r) {
    // Closed accounts are left alone: their stock was collected (CLS), so no dates.
    if (r.customer_id && String(r.status || '').trim().toLowerCase() !== 'closed') known[String(r.customer_id).trim()] = String(r.name || '');
  });
  var docs = {}; // doc_no → { id, t }
  readTable_(ss.getSheetByName(TAB.DOCS)).forEach(function (d) {
    var id = String(d.debtor_code || '').trim(), dt = toDate_(d.datetime);
    if (d.doc_no && known[id] != null && dt) docs[String(d.doc_no)] = { id: id, t: dt.getTime() };
  });
  var latest = {}; // customer_id|item_code → { t, exp, name }
  readTable_(ss.getSheetByName(TAB.LINES)).forEach(function (l) {
    var d = docs[String(l.doc_no)], code = String(l.item_code || ''), iso = toIsoDate_(l.expiry_date);
    var emptied = (l.line_type === 'SHELF' || l.line_type === 'POSM') && !num_(l.qty); // counted 0: no date
    if (!d || !code || code === 'OTHER' || !SHELF_DATE_LINES[l.line_type] || !(iso || emptied)) return;
    if (emptied) iso = '';
    var k = d.id + '|' + code;
    if (!latest[k] || d.t >= latest[k].t) latest[k] = { t: d.t, exp: iso, name: String(l.item_name || '') };
  });

  var sh = ss.getSheetByName(TAB.STOCK);
  var n = sh.getLastRow() - 1;
  var rows = n > 0 ? sh.getRange(2, 1, n, HEAD.STOCK.length).getValues() : [];
  var index = {};
  rows.forEach(function (r, i) { index[r[0] + '|' + r[2]] = i; });
  var changed = 0, added = 0;
  Object.keys(latest).forEach(function (k) {
    var L = latest[k], i = index[k];
    if (i == null) {
      if (!L.exp) return;
      var p = k.split('|');
      rows.push([p[0], known[p[0]], p[1], L.name, 0, parseDate_(L.exp), new Date(), 'REPAIR']);
      added++;
    } else if (toIsoDate_(rows[i][5]) !== L.exp) {
      rows[i][5] = L.exp ? parseDate_(L.exp) : '';
      changed++;
    }
  });
  if (rows.length) sh.getRange(2, 1, rows.length, HEAD.STOCK.length).setValues(rows);
  var msg = 'Expiry dates from the latest documents: ' + changed + ' changed, ' + added + ' added';
  Logger.log(msg);
  return msg;
}

/**
 * Builds the Routes tab from LISTING OUTLET & QTY. Each area tab there (KUBANG KERIAN, KB 2, …)
 * is a route, and its NO. column the visit order. Customer Master's "Sheet 2 Ref" column
 * holds both for every outlet, e.g. "KUBANG KERIAN #8" = row 8 of the KUBANG KERIAN tab.
 * Run it on its own to reload the routes. It REPLACES the Routes tab (any hand edits there are lost).
 * Visit days and order can then be changed in the Routes tab: route, seq, customer_id, active.
 */
function importRoutes() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureTabs_();
  var mv = SpreadsheetApp.openById(MASTER_ID).getSheetByName(MASTER_TAB).getDataRange().getValues();
  var h = mv[0].map(function (x) { return String(x).trim(); });
  var cId = h.indexOf('Customer ID'), cRef = h.indexOf('Sheet 2 Ref');
  var cName = h.indexOf('Registered Name'), cBiz = h.indexOf('Business Name');
  if (cId < 0 || cRef < 0) throw new Error('Customer Master needs the columns "Customer ID" and "Sheet 2 Ref"');
  var order = [], rows = [];
  mv.slice(1).forEach(function (r) {
    var m = /^(.+?)\s*#\s*(\d+)$/.exec(String(r[cRef] || '').trim());
    if (!m || !String(r[cId]).trim()) return;
    if (order.indexOf(m[1]) < 0) order.push(m[1]);
    rows.push([m[1], Number(m[2]), String(r[cId]).trim(), String(r[cName] || r[cBiz] || '').trim(), true]);
  });
  rows.sort(function (a, b) { return order.indexOf(a[0]) - order.indexOf(b[0]) || a[1] - b[1]; });
  writeTable_(ss, TAB.ROUTES, HEAD.ROUTES, rows);
  var msg = order.length + ' routes, ' + rows.length + ' stops in Routes';
  Logger.log(msg);
  return msg;
}

/** Data rows of an old tab, in the given header order (missing columns → ''). */
function table_(sh, headers) {
  if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getDataRange().getValues();
  var h = v[0].map(function (x) { return String(x).trim(); });
  return v.slice(1).filter(function (r) { return String(r[0]).trim() !== ''; }).map(function (r) {
    return headers.map(function (name) { var i = h.indexOf(name); return i < 0 ? '' : r[i]; });
  });
}

/** Replaces the data rows (row 2 down) of a tab. */
function writeTable_(ss, name, headers, rows) {
  var sh = ss.getSheetByName(name);
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  var n = sh.getLastRow() - 1;
  if (n > 0) sh.getRange(2, 1, n, Math.max(sh.getLastColumn(), headers.length)).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, headers.length).setValues(rows);
}

/** A short unused item code from a product name: "Sweet Onion" → "SWO", "KBO" → "KBO". */
function newItemCode_(name, items) {
  var used = {};
  items.forEach(function (it) { used[it[0]] = true; });
  var words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(/\s+/).filter(Boolean);
  var code = words.length === 1 ? words[0].slice(0, 3) : words[0].slice(0, 2) + words[1].charAt(0);
  var base = code, n = 2;
  while (used[code]) code = base + n++;
  return code;
}

/* ======================================================================
 * Helpers
 * ==================================================================== */

/** Name key for matching: upper case, letters and digits only. */
function normName_(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Looser name key: also ignores words like ENTERPRISE, SDN BHD, TRADING. */
function looseName_(s) {
  return normName_(String(s || '').toUpperCase().replace(/\b(ENTERPRISE|ENT|SDN|BHD|TRADING|RESOURCES|PLT)\b/g, ' '));
}

/** Date cell, "yyyy-mm-dd" or "dd/mm/yyyy" text → "yyyy-mm-dd"; anything else → "". */
function toIsoDate_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  }
  var s = String(v || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (!m) return '';
  return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
}

/** Date cell, or "dd/mm/yyyy[ hh:mm[:ss]]" text → Date. Anything else → null. */
function toDate_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? null : v;
  var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(String(v || '').trim());
  if (!m) return null;
  return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
}

/** Returns rows of a tab as objects keyed by the (trimmed) header text. */
function readTable_(sh) {
  if (!sh || sh.getLastRow() < 2) return [];
  var values = sh.getDataRange().getValues();
  var headers = values[0].map(function (h) { return String(h).trim(); });
  return values.slice(1).map(function (v) {
    var o = {};
    headers.forEach(function (h, i) { if (h) o[h] = v[i]; });
    return o;
  });
}

function existingDocs_(sh) {
  var map = {};
  var n = sh.getLastRow() - 1;
  if (n < 1) return map;
  sh.getRange(2, 1, n, 2).getValues().forEach(function (r) {
    if (r[0]) map[String(r[0])] = String(r[1]);
  });
  return map;
}

/** "2027-04-12" → Date at local midnight (Malaysia). Blank → null. */
function parseDate_(s) {
  if (!s) return null;
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) throw new Error('Bad date: ' + s + ' (use YYYY-MM-DD)');
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function isTrue_(v) {
  if (v === true) return true;
  var s = String(v).trim().toLowerCase();
  return s === 'true' || s === 'yes' || s === 'y' || s === '1';
}

function num_(v) {
  var n = Number(String(v == null ? '' : v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? 0 : n;
}

function round2_(n) { return Math.round(n * 100) / 100; }
