// Shops with stock expiring soon (or already expired), from the last shelf counts and
// expiry dates this phone has (Stock tab, updated by each Consignment Statement).
import { daysSince } from './routes.js';

/**
 * debtors: master debtors; items: master items; today: YYYY-MM-DD; withinDays: how far ahead.
 * codes: optional Set of customer codes (one route) to look at.
 * Returns shops with at least one product on the shelf expiring within `withinDays` (expired
 * included), soonest first: [{ debtor, soonest, qty, value, lines: [{ item, qty, exp, left }] }],
 * left = days until expiry (negative = expired).
 */
export function expiringShops(debtors, items, today, withinDays, codes = null) {
  const products = items.filter((i) => i.kind !== 'posm');
  const out = [];
  for (const d of debtors) {
    if (codes && !codes.has(d.code)) continue;
    const lines = [];
    for (const item of products) {
      const qty = Number((d.stock || {})[item.code]) || 0;
      const exp = (d.exp || {})[item.code];
      if (qty <= 0 || !exp) continue;
      const left = daysSince(today, exp);
      if (left <= withinDays) lines.push({ item, qty, exp, left });
    }
    if (!lines.length) continue;
    lines.sort((a, b) => a.left - b.left);
    out.push({
      debtor: d, lines, soonest: lines[0].left,
      qty: lines.reduce((n, l) => n + l.qty, 0),
      value: Math.round(lines.reduce((n, l) => n + l.qty * (Number(l.item.price_consign) || 0), 0) * 100) / 100,
    });
  }
  return out.sort((a, b) => a.soonest - b.soonest || b.value - a.value);
}

/** "expired 3 days ago" / "expires today" / "in 12 days". */
export function leftText(left) {
  if (left < 0) return `expired ${-left} day${left === -1 ? '' : 's'} ago`;
  if (left === 0) return 'expires today';
  return `in ${left} day${left === 1 ? '' : 's'}`;
}
