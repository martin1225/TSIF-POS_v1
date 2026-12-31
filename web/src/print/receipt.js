// Builds the 58 mm receipt (32 characters per line) as a list of lines.
// The same list is turned into ESC/POS bytes (escpos.js) or HTML (html.js),
// so every print method shows exactly the same receipt.
//   line = { t: text, a: 'L'|'C'|'R', b: bold, big: double height }

export const WIDTH = 32;
const SEP = '-'.repeat(WIDTH);
const TITLES = { CON: 'CONSIGNMENT STATEMENT', CN: 'CONSIGNMENT NOTE', CS: 'CASH SALE', CLS: 'ACCOUNT CLOSING', CRN: 'CREDIT NOTE' };

const p2 = (n) => String(n).padStart(2, '0');
const money = (n) => (Number(n) || 0).toFixed(2);
const r2 = (n) => Math.round(n * 100) / 100;
function dateTime(iso) {
  const d = new Date(iso);
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
const dmy = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

/** Thermal printers only know plain ASCII: drop accents, replace anything else. */
export function ascii(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7e]/g, '?');
}

/** Word-wrap to `width` columns; very long words are cut. */
export function wrap(text, width = WIDTH) {
  const out = [];
  for (const para of ascii(text).split(/\r?\n/)) {
    let line = '';
    for (let word of para.split(/\s+/).filter(Boolean)) {
      while (word.length > width) {
        if (line) { out.push(line); line = ''; }
        out.push(word.slice(0, width));
        word = word.slice(width);
      }
      if (!word) continue;
      if (!line) line = word;
      else if (line.length + 1 + word.length <= width) line += ' ' + word;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

/** Left text and right text on one line (left is cut if needed). */
const lr = (left, right) => {
  left = ascii(left); right = ascii(right);
  const room = WIDTH - right.length - 1;
  return (left.length > room ? left.slice(0, room) : left).padEnd(WIDTH - right.length) + right;
};

/**
 * @param doc       saved document (see docs.js)
 * @param s         settings from the sheet (company_name, company_reg, ...)
 * @param copyLabel e.g. "SALINAN PELANGGAN" (optional)
 */
export function receiptLines(doc, s = {}, copyLabel = '') {
  const L = [];
  const add = (t, o = {}) => L.push({ t: ascii(t), a: 'L', ...o });
  const addWrapped = (t, o = {}) => wrap(t).forEach((x) => add(x, o));

  // Header
  addWrapped(s.company_name || 'TSI Food Industries Sdn Bhd', { a: 'C', b: true });
  if (s.company_reg) addWrapped(s.company_reg, { a: 'C' });
  if (s.company_address) addWrapped(s.company_address, { a: 'C' });
  if (s.company_phone) addWrapped('Tel: ' + s.company_phone, { a: 'C' });
  if (s.company_email) addWrapped(s.company_email, { a: 'C' });
  add(SEP);
  add(TITLES[doc.doc_type] || doc.doc_type, { a: 'C', b: true, big: true });
  if (copyLabel) add(copyLabel, { a: 'C' });
  add(SEP);

  // Document details
  add(lr('No:', doc.doc_no || doc.temp_no), { b: true });
  if (!doc.doc_no) add('(Temporary no.)', { a: 'R' });
  add(lr('Date:', dateTime(doc.datetime)));
  add(lr('Agent:', doc.agent));
  add('Customer:');
  addWrapped(doc.debtor_name, { b: true });
  if (doc.shop_name && doc.shop_name.trim() !== doc.debtor_name.trim()) addWrapped(doc.shop_name);
  add(SEP);

  // Lines (qty 0 lines only carry a shelf expiry date for the sheet; not printed)
  const main = doc.lines.filter((l) => !['RETURN_EXPIRED', 'POSM', 'POSM_RETURN'].includes(l.line_type) && l.qty > 0);
  const ret = doc.lines.filter((l) => l.line_type === 'RETURN_EXPIRED' && l.qty > 0);
  const posm = doc.lines.filter((l) => (l.line_type === 'POSM' || l.line_type === 'POSM_RETURN') && l.qty > 0);
  const statement = doc.doc_type === 'CON';
  const closing = doc.doc_type === 'CLS';
  if (statement) add('STOCK ON YOUR SHELF NOW', { b: true });
  if (closing) add('STOCK COLLECTED FROM THE SHOP', { b: true });
  const credit = doc.doc_type === 'CRN';
  if (credit) {
    if (doc.ref_doc) add(lr('Original sale:', doc.ref_doc));
    if (doc.reason) addWrapped('Reason: ' + doc.reason);
    add('CREDITED TO THE SHOP', { b: true });
  }
  if (doc.doc_type === 'CN') add('STOCK CONSIGNED', { b: true });
  // Detail line: " Exp 18/06/27" (13) + qty x price (9) + amount (9) = 31 columns.
  add(lr('Item', 'Qty x RM' + 'Amount'.padStart(10)));
  for (const l of main) {
    addWrapped(l.item_name);
    const right = `${l.qty} x ${money(l.unit_price)}`.padStart(9) + money(r2(l.qty * l.unit_price)).padStart(9);
    add(lr(l.expiry_date ? ' Exp ' + dmy(l.expiry_date).replace(/\/(\d\d)(\d\d)$/, '/$2') : '', right));
  }
  if (!main.length) add('(none)');
  add(SEP);
  const qty = main.reduce((n, l) => n + l.qty, 0);
  const total = r2(main.reduce((n, l) => n + r2(l.qty * l.unit_price), 0));
  add(lr('Total qty:', String(qty)));
  add(lr(statement || closing ? 'STOCK VALUE RM:' : credit ? 'CREDIT RM:' : 'TOTAL RM:', money(total)), { b: true, big: true });

  if (posm.length) {
    add(SEP);
    add(closing ? 'DISPLAY MATERIAL RETURNED' : 'DISPLAY MATERIAL (ON LOAN)', { b: true });
    for (const l of posm) {
      addWrapped(l.item_name);
      add(lr('', `${l.qty} x ${money(l.unit_price)}`.padStart(9) + money(r2(l.qty * l.unit_price)).padStart(9)));
    }
    add(lr('Value RM:', money(r2(posm.reduce((n, l) => n + r2(l.qty * l.unit_price), 0)))));
    if (!closing) addWrapped('To be returned when the account closes.');
  }

  if (ret.length) {
    add(SEP);
    add(statement ? 'EXPIRED / DAMAGED TAKEN BACK' : 'EXPIRED STOCK RETURNED', { b: true });
    for (const l of ret) add(lr(l.item_name, (l.expiry_date ? dmy(l.expiry_date) + ' ' : '') + String(l.qty).padStart(4)));
    add(lr('Total returned:', String(ret.reduce((n, l) => n + l.qty, 0))));
    if (statement) addWrapped('Not in the shelf total above; not charged.');
  }

  if (doc.remarks) {
    add(SEP);
    addWrapped('Remarks: ' + doc.remarks);
  }

  if (closing) {
    add(SEP);
    addWrapped('All consigned stock and display material above has been collected. The account is closed.');
  }

  // Signatures
  add(SEP);
  add(closing ? 'Handed over by (shop):' : 'Received by:');
  add(''); add('');
  add('_'.repeat(24));
  add('Name/Stamp:');
  add('');
  add(closing ? 'Collected by:' : 'Issued by:');
  add(''); add('');
  add('_'.repeat(24));
  add(doc.agent);
  add('');
  if (s.receipt_footer) addWrapped(s.receipt_footer, { a: 'C' });
  return L;
}

export const receiptText = (lines) => lines.map((l) => (l.a === 'C' ? l.t.padStart(Math.floor((WIDTH + l.t.length) / 2)) : l.a === 'R' ? l.t.padStart(WIDTH) : l.t)).join('\n');

/** Labels when printing 2 copies. */
export const copyLabels = (copies) => (copies === 2 ? ['CUSTOMER COPY', 'OFFICE COPY'] : ['']);
