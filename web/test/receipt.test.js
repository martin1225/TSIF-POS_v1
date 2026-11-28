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

test('consignment note content', () => {
  const text = receiptText(receiptLines(sampleDoc('Zurina'), settings, 'OFFICE COPY'));
  console.log('\n' + text + '\n');
  for (const s of ['TSI Food Industries Sdn Bhd', '200401001627 (640130-M)', 'CONSIGNMENT NOTE', 'OFFICE COPY',
    'CN-0000-0000', 'STOCK CONSIGNED', 'Exp 18/06/27', 'EXPIRED STOCK RETURNED', 'Received by:', 'Issued by:', 'Zurina', 'Thank you!',
    'Kaw.']) {
    assert.ok(text.includes(s), s);
  }
  assert.match(text, /5 x 4\.80\s+24\.00/);
  assert.match(text, /TOTAL RM:\s+56\.00/); // 24.00 + 21.00 + 11.00; expired pull-back not charged
  assert.match(text, /Total qty:\s+10/);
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
