// Route planning: which route is most due for a visit.
// A shop is "due" when its last visit (any document, old Form visits included)
// is `everyDays` or more days ago, or it was never visited.

const DAY = 864e5;

/** The shop's map link, or a Google Maps search for it when the sheet has none. */
export const mapUrl = (d) => d.maps || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${d.shop || d.name} Kelantan`)}`;
const dayNum = (iso) => Math.floor(Date.parse(iso + 'T00:00:00Z') / DAY);

/** Days from `iso` (YYYY-MM-DD) to `today`; null when never visited. */
export function daysSince(iso, today) {
  return iso ? dayNum(today) - dayNum(iso) : null;
}

/**
 * routes: [{ name, stops: [customer codes in visit order] }] from the server.
 * byCode: { code: debtor }. Stops whose customer is not in the list (Closed) are left out.
 * Returns routes with their stops resolved, ranked most-due first:
 *   most due shops, then the longest average time since a visit.
 */
export function rankRoutes(routes, byCode, everyDays, today) {
  const ranked = (routes || []).map((r) => {
    const stops = r.stops.map((code) => byCode[code]).filter(Boolean).map((d) => {
      const days = daysSince(d.last_visit, today);
      return { debtor: d, days, due: days == null || days >= everyDays };
    });
    const known = stops.filter((s) => s.days != null);
    return {
      name: r.name,
      stops,
      due: stops.filter((s) => s.due).length,
      avg: known.length ? known.reduce((s, x) => s + x.days, 0) / known.length : Infinity,
      oldest: known.length ? Math.max(...known.map((s) => s.days)) : null,
    };
  }).filter((r) => r.stops.length);
  return ranked.sort((a, b) => b.due - a.due || b.avg - a.avg);
}

/** "today", "yesterday", "12 days ago", "never". */
export function agoText(days) {
  if (days == null) return 'never visited';
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}
