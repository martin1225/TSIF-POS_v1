// node --test test/   (npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { receiptLines, receiptText, wrap, ascii, WIDTH } from '../src/print/receipt.js';
import { escpos, toBase64 } from '../src/print/escpos.js';
import { sampleDoc } from '../src/print/sample.js';

const settings = {
  company_name: 'TSI Food Industries Sdn Bhd', company_reg: '200401001627 (640130-M)',
  company_address: 'PT 4260, Jalan 9/44, Kaw. Perindustrian Pengkalan Chepa II, 16100 Kota Bharu, Kelantan.',
  company_phone: '+60 17-725 4898', company_email: 'hq@tsifood.co', receipt_footer: 'Thank you!',
};

test('every line fits 32 columns and is plain ASCII', () => {
  for (const lines of [receiptLines(sampleDoc(), settings, 'CUSTOMER COPY'), receiptLines({ ...sampleDoc(), doc_type: 'CS', doc_no: '', temp_no: 'M-261128143205-2' }, settings)]) {
    for (const l of lines) {
      assert.ok(l.t.length <= WIDTH, `too long: "${l.t}"`);
      assert.match(l.t, /^[\x20-\x7e]*$/);
    }
  }
});

test('consignment statement content: shelf totals, stock value, POSM on loan', () => {
  const text = receiptText(receiptLines(sampleDoc('Zurina'), settings, 'OFFICE COPY'));
  console.log('\n' + text + '\n');
  for (const s of ['TSI Food Industries Sdn Bhd', '200401001627 (640130-M)', 'CONSIGNMENT STATEMENT', 'OFFICE COPY',
    'CON-0000-0000', 'STOCK ON YOUR SHELF NOW', 'Exp 18/06/27', 'DISPLAY MATERIAL (ON LOAN)', 'Rack', 'Hanging strip',
    'Received by:', 'Issued by:', 'Zurina', 'Thank you!', 'Kaw.']) {
    assert.ok(text.includes(s), s);
  }
  assert.match(text, /5 x 4\.80\s+24\.00/);
  assert.match(text, /STOCK VALUE RM:\s+45\.00/); // 24.00 + 21.00; POSM not in the stock value
  assert.match(text, /Total qty:\s+8/);
  assert.match(text, /2 x 10\.00\s+20\.00/);
  assert.match(text, /Value RM:\s+120\.00/);
  assert.ok(!text.includes('TOTAL RM:'));
});

test('older consignment note (reprint) still prints with expired returns', () => {
  const doc = { ...sampleDoc(), doc_type: 'CN', doc_no: 'CN-2611-0001', lines: [
    { item_code: 'ORI', item_name: 'Original', qty: 5, unit_price: 4.8, expiry_date: '', line_type: 'CONSIGN' },
    { item_code: 'CUR', item_name: 'Curry', qty: 2, unit_price: 0, expiry_date: '2026-11-01', line_type: 'RETURN_EXPIRED' }] };
  const text = receiptText(receiptLines(doc, settings));
  for (const s of ['CONSIGNMENT NOTE', 'STOCK CONSIGNED', 'EXPIRED STOCK RETURNED']) assert.ok(text.includes(s), s);
  assert.match(text, /TOTAL RM:\s+24\.00/);
});

test('cash sale offline shows temporary number, skips qty-0 lines', () => {
  const doc = { ...sampleDoc(), doc_type: 'CS', doc_no: '', temp_no: 'M-261128143205',
    lines: [{ item_code: 'ORI', item_name: 'Original', qty: 2, unit_price: 4.5, expiry_date: '', line_type: 'SOLD' },
      { item_code: 'CUR', item_name: 'Curry', qty: 0, unit_price: 4.5, expiry_date: '2027-01-01', line_type: 'SOLD' }] };
  const text = receiptText(receiptLines(doc, settings));
  assert.ok(text.includes('CASH SALE') && text.includes('M-261128143205') && text.includes('(Temporary no.)'));
  assert.ok(!text.includes('Curry'));
  assert.ok(!text.includes('STOCK CONSIGNED'));
});

test('wrap and ascii', () => {
  assert.deepEqual(wrap('a'.repeat(40)), ['a'.repeat(32), 'a'.repeat(8)]);
  assert.equal(ascii('Café “x” – ✓'), 'Cafe "x" - ?');
});

test('ESC/POS bytes: init, text, cut; base64 for RawBT', () => {
  const bytes = escpos([receiptLines(sampleDoc(), settings)]);
  assert.deepEqual([...bytes.slice(0, 2)], [0x1b, 0x40]);
  assert.deepEqual([...bytes.slice(-4)], [0x1d, 0x56, 0x42, 0x00]);
  assert.ok(bytes.every((b) => b < 0x80));
  assert.ok(Buffer.from(toBase64(bytes), 'base64').equals(Buffer.from(bytes)));
});

test('account closing slip: stock collected, POSM returned, both sign', () => {
  const doc = { ...sampleDoc(), doc_type: 'CLS', remarks: '', lines: [
    { item_code: 'ORI', item_name: 'Kerepek Ubi Masin 150g', qty: 5, unit_price: 4.8, line_type: 'RETURN', expiry_date: '2027-06-18' },
    { item_code: 'RACK', item_name: 'Rack', qty: 1, unit_price: 100, line_type: 'POSM_RETURN' },
  ] };
  const lines = receiptLines(doc, {});
  const text = receiptText(lines);
  assert.ok(lines.every((l) => l.t.length <= WIDTH));
  for (const t of ['ACCOUNT CLOSING', 'STOCK COLLECTED FROM THE SHOP', 'DISPLAY MATERIAL RETURNED', 'Handed over by (shop):', 'Collected by:']) assert.ok(text.includes(t), t);
  assert.match(text, /STOCK VALUE RM:\s+24\.00/);
  assert.match(text, /Total qty:\s+5/);
  assert.ok(!text.includes('To be returned when the account closes.'));
});
