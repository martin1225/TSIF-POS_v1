import test from 'node:test';
import assert from 'node:assert/strict';
import { daysSince, rankRoutes, agoText, routeStock } from '../src/routes.js';

const today = '2026-12-20';
const byCode = {
  A: { code: 'A', last_visit: '2026-12-19' },
  B: { code: 'B', last_visit: '2026-11-01' },
  C: { code: 'C', last_visit: '' },
  D: { code: 'D', last_visit: '2026-12-10' },
};

test('daysSince and agoText', () => {
  assert.equal(daysSince('2026-12-19', today), 1);
  assert.equal(daysSince('', today), null);
  assert.equal(agoText(0), 'today');
  assert.equal(agoText(1), 'yesterday');
  assert.equal(agoText(49), '49 days ago');
  assert.equal(agoText(null), 'never visited');
});

test('rankRoutes: most due first, closed customers dropped, empty routes hidden', () => {
  const routes = [
    { name: 'FRESH', stops: ['A', 'D'] },          // 0 due
    { name: 'OLD', stops: ['B', 'C', 'X'] },       // 2 due (X closed → dropped)
    { name: 'GONE', stops: ['X'] },
  ];
  const r = rankRoutes(routes, byCode, 14, today);
  assert.deepEqual(r.map((x) => [x.name, x.due, x.stops.length]), [['OLD', 2, 2], ['FRESH', 0, 2]]);
  assert.equal(r[0].oldest, 49);
  assert.equal(r[1].stops[1].days, 10);
  // same number due → longer average time since a visit wins
  const tie = rankRoutes([{ name: 'P', stops: ['D'] }, { name: 'Q', stops: ['B'] }], byCode, 5, today);
  assert.deepEqual(tie.map((x) => x.name), ['Q', 'P']);
});

test('routeStock: shelf totals per item over the route, due shops apart, POSM apart', () => {
  const items = [
    { code: 'ORI', name: 'Ori', price_consign: 4.8, kind: 'product' },
    { code: 'CUR', name: 'Curry', price_consign: 4.8, kind: 'product' },
    { code: 'JAG', name: 'Jagung', price_consign: 3, kind: 'product' },
    { code: 'RACK', name: 'Rack', price_consign: 100, kind: 'posm' },
  ];
  const stops = [
    { debtor: { stock: { ORI: 10, CUR: 4, RACK: 1 } }, due: true },
    { debtor: { stock: { ORI: 6, CUR: 0 } }, due: false },
    { debtor: {}, due: true },
  ];
  const s = routeStock(stops, items);
  assert.deepEqual(s.rows.map((r) => [r.item.code, r.all, r.due, r.shops]), [['ORI', 16, 10, 2], ['CUR', 4, 4, 1]]);
  assert.deepEqual(s.posm.map((r) => [r.item.code, r.all]), [['RACK', 1]]);
  assert.equal(s.qty, 20);
  assert.equal(s.dueQty, 14);
  assert.equal(s.value, 96);
});
