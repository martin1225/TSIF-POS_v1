import test from 'node:test';
import assert from 'node:assert/strict';
import { daysSince, rankRoutes, agoText } from '../src/routes.js';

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
