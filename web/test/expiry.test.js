import test from 'node:test';
import assert from 'node:assert/strict';
import { expiringShops, leftText } from '../src/expiry.js';

const items = [
  { code: 'ORI', name: 'Ori', price_consign: 4.8, kind: 'product' },
  { code: 'CUR', name: 'Curry', price_consign: 5, kind: 'product' },
  { code: 'RACK', name: 'Rack', price_consign: 100, kind: 'posm' },
];
const debtors = [
  { code: 'A', stock: { ORI: 10, CUR: 2 }, exp: { ORI: '2027-01-20', CUR: '2027-06-01' } },   // ORI in 19 days
  { code: 'B', stock: { ORI: 3 }, exp: { ORI: '2026-12-25' } },                                 // expired 7 days ago
  { code: 'C', stock: { ORI: 0, CUR: 5 }, exp: { ORI: '2026-12-01', CUR: '2027-01-05' } },     // ORI empty: ignored
  { code: 'D', stock: { CUR: 5 }, exp: {} },                                                     // no date
  { code: 'E', stock: { RACK: 1 }, exp: { RACK: '2026-01-01' } },                               // POSM: ignored
];

test('expiringShops: soonest first, only stock on the shelf within the window', () => {
  const r = expiringShops(debtors, items, '2027-01-01', 30);
  assert.deepEqual(r.map((s) => [s.debtor.code, s.soonest, s.qty, s.value]), [['B', -7, 3, 14.4], ['C', 4, 5, 25], ['A', 19, 10, 48]]);
  assert.deepEqual(expiringShops(debtors, items, '2027-01-01', -1).map((s) => s.debtor.code), ['B']); // expired only
  assert.deepEqual(expiringShops(debtors, items, '2027-01-01', 200)[2].lines.map((l) => l.item.code), ['ORI', 'CUR']);
  assert.deepEqual(expiringShops(debtors, items, '2027-01-01', 30, new Set(['A'])).map((s) => s.debtor.code), ['A']);
});

test('leftText', () => {
  assert.equal(leftText(-1), 'expired 1 day ago');
  assert.equal(leftText(0), 'expires today');
  assert.equal(leftText(12), 'in 12 days');
});
