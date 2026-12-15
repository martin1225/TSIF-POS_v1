/**
 * TSI Sales PWA — Google Apps Script backend
 * ------------------------------------------
 * Bound to the "Sales Record" Google Sheet. Deployed as a Web App
 * (Execute as: Me, Who has access: Anyone).
 *
 * Endpoints (all need the shared API key):
 *   GET  ?action=ping&key=KEY        → { ok, time }
 *   GET  ?action=bootstrap&key=KEY   → { ok, debtors, items, agents, settings }
 *   POST body (text/plain JSON):
 *        { key, action:"submit", docs:[ doc, ... ] }
 *        → { ok, results:[ { uuid, ok, doc_no, duplicate, error } ] }
 *
 * The client sends POST bodies as text/plain so the browser does not send a
 * CORS preflight (Apps Script cannot answer OPTIONS requests).
 *
 * Safety rules for the existing sheet:
 *   - Old tabs are never edited, only read — except "Form: Sales Record",
 *     where one row per document is APPENDED at the bottom, using the column
 *     names in its header row (so column order does not matter).
 *   - New tabs (Items, Docs, DocLines, Counters, Agents, Settings) are created
 *     only if missing. Existing ones are never overwritten.
 *
 * First-time setup: run setup() once from the Apps Script editor.
 */

var TZ = 'Asia/Kuala_Lumpur';

var TAB = {
  CUSTOMER: 'Customer',              // =UNIQUE('Form: Customer Baru'!A:V)
  CUSTOMER_FORM: 'Form: Customer Baru', // the real customer list (Google Form responses)
  FORM: 'Form: Sales Record',
  ITEMS: 'Items',
  DOCS: 'Docs',
  LINES: 'DocLines',
  COUNTERS: 'Counters',
  AGENTS: 'Agents',
  SETTINGS: 'Settings'
};

// Header rows of the tabs this script owns.
var HEAD = {
  ITEMS: ['code', 'name', 'price_consign', 'price_cash', 'active', 'form_name'],
  DOCS: ['uuid', 'doc_no', 'doc_type', 'datetime', 'agent', 'debtor_code', 'debtor_name',
    'shop_name', 'total_qty', 'total_amount', 'remarks', 'gps_lat', 'gps_lng', 'printed',
    'temp_no', 'received_at', 'price_tier'],
  LINES: ['doc_no', 'item_code', 'item_name', 'qty', 'unit_price', 'amount', 'expiry_date',
    'line_type'],
  COUNTERS: ['doc_type', 'prefix', 'next_no', 'period'],
  AGENTS: ['name', 'initial', 'active'],
  SETTINGS: ['key', 'value']
};

// Seed data, written only when a tab is first created. Edit in the sheet afterwards.
// form_name = the product name used in "Form: Sales Record" column headers
// ("Cash: <form_name>" / "Exp: <form_name>"). Leave blank for items with no column;
// those are written into Catatan instead.
var SEED = {
  ITEMS: [
    ['ORI', 'Original', 4.80, 4.50, true, 'Original'],
    ['CUR', 'Curry', 4.80, 4.50, true, 'Curry'],
    ['SSB', 'Sira Sambal', 4.80, 4.50, true, 'Sira Sambal'],
    ['SKR', 'Sambal Kering 300g', 7.00, 6.60, true, 'Sambal Kering'],
    ['JAG', 'Jagung', 4.80, 4.50, true, 'Jagung'],
    ['SCR', 'Sour Cream', 4.80, 4.50, true, 'Sour Cream'],
    ['BWG', 'Kerepek Bawang', 4.80, 4.50, true, 'Kerepek Bawang']
  ],
  COUNTERS: [
    ['CN', 'CN', 1, ''],
    ['CS', 'CS', 1, '']
  ],
  AGENTS: [
    ['Martin', 'M', true],
    ['Zurina', 'Z', true],
    ['Aliff', 'A', true]
  ],
  SETTINGS: [
    ['company_name', 'TSI Food Industries Sdn Bhd'],
    ['company_reg', '200401001627 (640130-M)'],
    ['company_address', 'PT 4260, Jalan 9/44, Kaw. Perindustrian Pengkalan Chepa II, 16100 Kota Bharu, Kelantan.'],
    ['company_phone', '+60 17-725 4898'],
    ['company_email', 'hq@tsifood.co'],
    ['receipt_footer', 'Thank you!']
  ]
};

var LINE_TYPES = { CONSIGN: 1, SOLD: 1, RETURN_EXPIRED: 1 };

// Tick-box column at the end of the "Form: Customer Baru" tab. Ticked = this
// customer's Cash Sales are billed at the consignment price (price_consign)
// instead of the cash price. Add it once with addPriceTierColumn().
// (It is not in "Customer": that tab is a UNIQUE() formula, and a tick next
// to formula output can end up beside the wrong row.)
var PRICE_TIER_HEADER = 'Consignment price';

var RECORDS_LIMIT = 500; // max records returned by action=records

/* ======================================================================
 * Setup (run once from the editor)
 * ==================================================================== */

/** Creates the new tabs if missing and an API key if none exists. Logs the key. */
function setup() {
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
 * Run once: adds the "Consignment price" tick-box column after the last column
 * of "Form: Customer Baru" (all boxes unticked). Does nothing if it exists.
 * The tick sits in the same row as the customer's name, so sorting is safe.
 */
function addPriceTierColumn() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TAB.CUSTOMER_FORM);
  var lastCol = sh.getLastColumn();
  var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  if (headers.indexOf(PRICE_TIER_HEADER) >= 0) return 'Column already exists';
  var col = lastCol + 1;
  sh.getRange(1, col).setValue(PRICE_TIER_HEADER).setFontWeight('bold');
  sh.getRange(2, col, sh.getMaxRows() - 1, 1).insertCheckboxes();
  return 'Added in column ' + col;
}

function ensureTabs_() {
  ensureSheet_(TAB.ITEMS, HEAD.ITEMS, SEED.ITEMS);
  ensureSheet_(TAB.DOCS, HEAD.DOCS, []);
  ensureSheet_(TAB.LINES, HEAD.LINES, []);
  ensureSheet_(TAB.COUNTERS, HEAD.COUNTERS, SEED.COUNTERS);
  ensureSheet_(TAB.AGENTS, HEAD.AGENTS, SEED.AGENTS);
  ensureSheet_(TAB.SETTINGS, HEAD.SETTINGS, SEED.SETTINGS);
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
  if (seedRows.length) {
    sh.getRange(2, 1, seedRows.length, headers.length).setValues(seedRows);
  }
  return sh;
}

/* ======================================================================
 * HTTP entry points
 * ==================================================================== */

function doGet(e) {
  try {
    var p = (e && e.parameter) || {};
    checkKey_(p.key);
    if (p.action === 'ping') return json_({ ok: true, time: new Date().toISOString() });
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

  // Debtors come from the existing "Customer" tab (read only).
  // There is no customer code column, so "Nama Syarikat" is the key — it is
  // what the Status / Last Visit formulas match on. The text is returned
  // exactly as stored (no trimming) so the Form row matches those formulas.
  // Customers ticked "Consignment price" in Form: Customer Baru.
  var consignNames = {};
  readTable_(ss.getSheetByName(TAB.CUSTOMER_FORM)).forEach(function (r) {
    if (isTrue_(r[PRICE_TIER_HEADER])) consignNames[String(r['Nama Syarikat'] || '').trim().toUpperCase()] = true;
  });

  var debtors = [];
  readTable_(ss.getSheetByName(TAB.CUSTOMER)).forEach(function (r) {
    var name = String(r['Nama Syarikat'] || '');
    if (!name.trim()) return;
    if (String(r['Status'] || '').trim().toLowerCase() === 'closed') return;
    debtors.push({ code: name, name: name, shop: String(r['Nama Kedai'] || ''),
      tier: consignNames[name.trim().toUpperCase()] ? 'consign' : 'cash' });
  });
  debtors.sort(function (a, b) { return a.name.trim().localeCompare(b.name.trim()); });

  var items = readTable_(ss.getSheetByName(TAB.ITEMS))
    .filter(function (r) { return r.code && isTrue_(r.active); })
    .map(function (r) {
      return {
        code: String(r.code), name: String(r.name),
        price_consign: num_(r.price_consign), price_cash: num_(r.price_cash),
        form_name: String(r.form_name || '')
      };
    });

  // Latest known shelf expiry per customer per item, from the Form rows.
  // The app pre-fills these so reps don't leave "Exp:" blank (a blank would
  // blank that item in the Last Visit tab).
  var lastExp = lastExpiries_(ss, items);
  debtors.forEach(function (d) { d.exp = lastExp[d.name] || {}; });

  var agents = readTable_(ss.getSheetByName(TAB.AGENTS))
    .filter(function (r) { return r.name && isTrue_(r.active); })
    .map(function (r) { return { name: String(r.name), initial: String(r.initial || '') }; });

  var settings = {};
  readTable_(ss.getSheetByName(TAB.SETTINGS)).forEach(function (r) {
    if (r.key) settings[String(r.key)] = String(r.value == null ? '' : r.value);
  });

  return { ok: true, debtors: debtors, items: items, agents: agents, settings: settings,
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
    var itemMap = itemMap_(ss);                       // item code → Items row
    var results = [];

    docs.forEach(function (doc) {
      var uuid = doc && doc.uuid ? String(doc.uuid) : '';
      try {
        if (existing[uuid]) {
          results.push({ uuid: uuid, ok: true, doc_no: existing[uuid], duplicate: true });
          return;
        }
        var d = validateDoc_(doc);
        var docNo = nextDocNo_(ss, d.doc_type);
        // Write order: lines, Form row, then the Docs row last. The Docs row
        // is the "committed" marker used for duplicate checks.
        writeLines_(ss, docNo, d);
        appendFormRow_(ss, docNo, d, itemMap);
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
  if (doc.doc_type !== 'CN' && doc.doc_type !== 'CS') throw new Error('doc_type must be CN or CS');
  if (!doc.agent) throw new Error('Missing agent');
  if (!doc.debtor_name) throw new Error('Missing debtor_name');

  var when = doc.datetime ? new Date(doc.datetime) : new Date();
  if (isNaN(when.getTime())) throw new Error('Bad datetime');

  var lines = (doc.lines || []).map(function (l) {
    var type = l.line_type || (doc.doc_type === 'CS' ? 'SOLD' : 'CONSIGN');
    if (!LINE_TYPES[type]) throw new Error('Bad line_type: ' + type);
    if (doc.doc_type === 'CS' && type !== 'SOLD') throw new Error('Cash sale lines must be SOLD');
    if (doc.doc_type === 'CN' && type === 'SOLD') throw new Error('Consignment lines cannot be SOLD');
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
  }).filter(function (l) { return l.qty > 0 || l.expiry; });

  var main = lines.filter(function (l) { return l.line_type !== 'RETURN_EXPIRED'; });
  return {
    uuid: String(doc.uuid),
    doc_type: doc.doc_type,
    datetime: when,
    agent: String(doc.agent),
    debtor_code: String(doc.debtor_code || doc.debtor_name),
    debtor_name: String(doc.debtor_name),
    shop_name: String(doc.shop_name || ''),
    remarks: String(doc.remarks || ''),
    gps_lat: doc.gps_lat == null ? '' : doc.gps_lat,
    gps_lng: doc.gps_lng == null ? '' : doc.gps_lng,
    printed: Number(doc.printed) || 0,
    temp_no: String(doc.temp_no || ''),
    price_tier: doc.price_tier === 'consign' || doc.price_tier === 'cash' ? doc.price_tier
      : (doc.doc_type === 'CN' ? 'consign' : 'cash'),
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
    // (Sheets may store the period as the number 2511; String() above still matches.)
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
    d.temp_no, new Date(), d.price_tier]);
}

/**
 * Appends one row to "Form: Sales Record" in the layout the Google Form used,
 * so the existing Status / Last Visit / Top Sales / Sales Customer formulas
 * keep working. Columns are found by header name.
 *   Cash Sale (CS):       "Cash: X" = qty sold,  "Exp: X" = expiry entered
 *   Consignment Note (CN): "Cash: X" = 0,         "Exp: X" = expiry of stock left
 * Items without a Form column (e.g. Kuih Bangkit) go into Catatan as text.
 */
function appendFormRow_(ss, docNo, d, itemMap) {
  var sh = ss.getSheetByName(TAB.FORM);
  if (!sh) throw new Error('Tab "' + TAB.FORM + '" not found');
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0]
    .map(function (h) { return String(h).trim(); });
  var row = headers.map(function () { return ''; });
  function set(header, value) {
    var i = headers.indexOf(header);
    if (i >= 0) row[i] = value;
    return i >= 0;
  }

  set('Timestamp', d.datetime);
  set('Email address', ''); // agents left this blank in the Form
  set('Agent', d.agent);
  set('Nama Syarikat', d.debtor_name);
  set('Nama Kedai', d.shop_name);
  // Every product column gets 0, like the Form did.
  headers.forEach(function (h, i) { if (h.indexOf('Cash: ') === 0) row[i] = 0; });

  var extras = [];
  var mainType = d.doc_type === 'CS' ? 'SOLD' : 'CONSIGN';
  d.lines.forEach(function (l) {
    if (l.line_type !== mainType) return;
    var item = itemMap[l.item_code];
    var formName = item && item.form_name ? String(item.form_name).trim() : '';
    var qty = d.doc_type === 'CS' ? l.qty : 0;
    if (formName && headers.indexOf('Cash: ' + formName) >= 0) {
      set('Cash: ' + formName, qty);
      if (l.expiry) set('Exp: ' + formName, l.expiry);
    } else {
      extras.push(l.item_name + ' - ' + l.qty +
        (l.expiry ? ' (' + Utilities.formatDate(l.expiry, TZ, 'dd/MM/yyyy') + ')' : ''));
    }
  });

  var note = '[' + docNo + ']';
  if (d.remarks) note += ' ' + d.remarks;
  if (extras.length) note += '\n' + extras.join('\n');
  set('Catatan', note);

  sh.appendRow(row);
}

/* ======================================================================
 * Records: every transaction, for the app's "All records" view
 * ==================================================================== */

/**
 * GET ?action=records&key=K&from=YYYY-MM-DD&to=YYYY-MM-DD&agent=&q=&type=
 *   type: '' (all) | CS | CN | FORM
 *   q: text to find in customer / shop name or document number
 * Returns app documents (Docs + DocLines) and the older Google Form visits
 * (Form: Sales Record rows not written by this app), newest first.
 * Default range: the last 7 days. At most RECORDS_LIMIT records.
 */
function listRecords_(p) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var start = p.from ? parseDate_(p.from) : new Date(today.getTime() - 6 * 864e5);
  var end = new Date((p.to ? parseDate_(p.to) : today).getTime() + 864e5); // exclusive
  var agent = String(p.agent || '').trim().toLowerCase();
  var q = String(p.q || '').trim().toUpperCase();
  var type = String(p.type || '').toUpperCase();
  var out = [];

  function wanted(dt, ag, words) {
    if (!dt || dt < start || dt >= end) return false;
    if (agent && String(ag).trim().toLowerCase() !== agent) return false;
    return !q || words.toUpperCase().indexOf(q) >= 0;
  }

  // 1) Documents made with the app
  if (type !== 'FORM') {
    var linesByDoc = {};
    readTable_(ss.getSheetByName(TAB.LINES)).forEach(function (l) {
      (linesByDoc[l.doc_no] = linesByDoc[l.doc_no] || []).push({
        item_code: String(l.item_code), item_name: String(l.item_name), qty: num_(l.qty),
        unit_price: num_(l.unit_price), amount: num_(l.amount),
        expiry_date: toIsoDate_(l.expiry_date), line_type: String(l.line_type)
      });
    });
    readTable_(ss.getSheetByName(TAB.DOCS)).forEach(function (r) {
      var dt = toDate_(r.datetime);
      if (type && String(r.doc_type) !== type) return;
      if (!wanted(dt, r.agent, [r.debtor_name, r.shop_name, r.doc_no, r.temp_no].join(' '))) return;
      out.push({
        id: String(r.uuid), source: 'app', doc_type: String(r.doc_type), doc_no: String(r.doc_no),
        temp_no: String(r.temp_no || ''), datetime: dt.toISOString(), agent: String(r.agent),
        debtor_name: String(r.debtor_name), shop_name: String(r.shop_name || ''),
        remarks: String(r.remarks || ''), total_qty: num_(r.total_qty), total_amount: num_(r.total_amount),
        price_tier: String(r.price_tier || ''), lines: linesByDoc[r.doc_no] || []
      });
    });
  }

  // 2) Older visits recorded with the Google Form
  if (!type || type === 'FORM') {
    var sh = ss.getSheetByName(TAB.FORM);
    var values = sh && sh.getLastRow() > 1 ? sh.getDataRange().getValues() : [[]];
    var h = values[0].map(function (x) { return String(x).trim(); });
    var col = function (name) { return h.indexOf(name); };
    var cTime = col('Timestamp'), cAgent = col('Agent'), cName = col('Nama Syarikat'),
      cShop = col('Nama Kedai'), cNote = col('Catatan');
    var products = []; // [ [name, qtyCol, expCol] ]
    h.forEach(function (x, i) { if (x.indexOf('Cash: ') === 0) products.push([x.slice(6), i, col('Exp: ' + x.slice(6))]); });
    for (var i = 1; i < values.length; i++) {
      var v = values[i];
      var note = String(v[cNote] || '');
      if (/^\[(CS|CN)-\d{4}-\d{4}\]/.test(note)) continue; // written by this app: already in Docs
      var dt2 = toDate_(v[cTime]);
      if (!wanted(dt2, v[cAgent], [v[cName], v[cShop]].join(' '))) continue;
      var lines = [];
      products.forEach(function (pr) {
        var qty = num_(v[pr[1]]);
        var exp = pr[2] >= 0 ? toIsoDate_(v[pr[2]]) : '';
        if (qty > 0 || exp) lines.push({ item_code: '', item_name: pr[0], qty: qty, unit_price: 0, amount: 0, expiry_date: exp, line_type: 'FORM' });
      });
      out.push({
        id: 'form-' + (i + 1), source: 'form', doc_type: 'FORM', doc_no: '', temp_no: '',
        datetime: dt2.toISOString(), agent: String(v[cAgent] || ''), debtor_name: String(v[cName] || ''),
        shop_name: String(v[cShop] || ''), remarks: note,
        total_qty: lines.reduce(function (s, l) { return s + l.qty; }, 0), total_amount: null,
        price_tier: '', lines: lines
      });
    }
  }

  out.sort(function (a, b) { return a.datetime < b.datetime ? 1 : a.datetime > b.datetime ? -1 : 0; });
  return {
    ok: true, records: out.slice(0, RECORDS_LIMIT), truncated: out.length > RECORDS_LIMIT,
    from: Utilities.formatDate(start, TZ, 'yyyy-MM-dd'),
    to: Utilities.formatDate(new Date(end.getTime() - 864e5), TZ, 'yyyy-MM-dd')
  };
}

/** Date cell, or "dd/mm/yyyy[ hh:mm[:ss]]" text → Date. Anything else → null. */
function toDate_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? null : v;
  var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(String(v || '').trim());
  if (!m) return null;
  return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
}

/* ======================================================================
 * Helpers
 * ==================================================================== */

/**
 * { "Nama Syarikat": { ORI: "2027-06-18", CUR: "2027-07-30", ... } }
 * Rows are in time order, so a later non-blank "Exp:" overwrites an earlier one.
 */
function lastExpiries_(ss, items) {
  var sh = ss.getSheetByName(TAB.FORM);
  if (!sh || sh.getLastRow() < 2) return {};
  var values = sh.getDataRange().getValues();
  var headers = values[0].map(function (h) { return String(h).trim(); });
  var nameCol = headers.indexOf('Nama Syarikat');
  var cols = []; // [ [columnIndex, itemCode], ... ]
  items.forEach(function (it) {
    var i = it.form_name ? headers.indexOf('Exp: ' + it.form_name) : -1;
    if (i >= 0) cols.push([i, it.code]);
  });
  var out = {};
  for (var r = 1; r < values.length; r++) {
    var name = String(values[r][nameCol] || '');
    if (!name) continue;
    cols.forEach(function (c) {
      var iso = toIsoDate_(values[r][c[0]]);
      if (iso) (out[name] = out[name] || {})[c[1]] = iso;
    });
  }
  return out;
}

/** Date cell or "dd/mm/yyyy" text → "yyyy-mm-dd"; anything else → "". */
function toIsoDate_(v) {
  if (v instanceof Date || Object.prototype.toString.call(v) === '[object Date]') {
    return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  }
  var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(v || '').trim());
  if (!m) return '';
  return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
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

function itemMap_(ss) {
  var map = {};
  readTable_(ss.getSheetByName(TAB.ITEMS)).forEach(function (r) {
    if (r.code) map[String(r.code)] = r;
  });
  return map;
}

/** "2027-04-12" → Date at local midnight (Malaysia). Blank → null. */
function parseDate_(s) {
  if (!s) return null;
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) throw new Error('Bad expiry date: ' + s + ' (use YYYY-MM-DD)');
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
