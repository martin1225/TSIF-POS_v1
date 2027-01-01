// Shops with stock expiring soon: every shop whose shelf has products expiring within the
// chosen number of days (or already expired), soonest first, optionally for one route.
// From the last shelf counts on this phone (as of the last data download + own statements).
import { useMemo, useState } from 'preact/hooks';
import { expiringShops, leftText } from '../expiry.js';
import { fmtDate, rm } from '../docs.js';

const WINDOWS = [[-1, 'Expired'], [30, '30 days'], [60, '60 days'], [90, '90 days']];
const KEY = 'tsi.expiring';
const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };

/** onCard(code): open that shop's card. */
export function Expiring({ master, onCard }) {
  const saved = load();
  const [within, setWithinState] = useState(saved.within ?? 30);
  const [route, setRouteState] = useState(saved.route || '');
  const remember = (patch) => localStorage.setItem(KEY, JSON.stringify({ within, route, ...patch }));
  const setWithin = (v) => { setWithinState(v); remember({ within: v }); };
  const setRoute = (v) => { setRouteState(v); remember({ route: v }); };

  const today = todayIso();
  const routes = master.routes || [];
  const shops = useMemo(() => {
    const r = routes.find((x) => x.name === route);
    return expiringShops(master.debtors, master.items, today, within, r ? new Set(r.stops) : null);
  }, [master, today, within, route]);
  const qty = shops.reduce((n, s) => n + s.qty, 0);
  const value = Math.round(shops.reduce((n, s) => n + s.value, 0) * 100) / 100;
  const expiredShops = shops.filter((s) => s.soonest < 0).length;

  return (
    <div class="expiring">
      <section class="card">
        <h3>⏰ Stock expiring soon</h3>
        <div class="seg">
          {WINDOWS.map(([v, label]) => (
            <button type="button" key={v} class={within === v ? 'on' : ''} onClick={() => setWithin(v)}>{label}</button>
          ))}
        </div>
        {routes.length > 0 && (
          <select value={route} onChange={(e) => setRoute(e.target.value)} aria-label="Route">
            <option value="">All routes</option>
            {routes.map((r) => <option key={r.name}>{r.name}</option>)}
          </select>
        )}
        <p class="hint" data-testid="exp-summary">
          {shops.length} shop{shops.length === 1 ? '' : 's'} · {qty} packs · RM {rm(value)}
          {expiredShops > 0 && within >= 0 && <span class="err"> · {expiredShops} with expired stock</span>}
        </p>
        <p class="hint">From the last Consignment Statement of each shop (as of the last data download).</p>
      </section>

      {shops.map((s) => (
        <section class="card expshop" key={s.debtor.code} onClick={() => onCard(s.debtor.code)}>
          <div class="row between nowrap">
            <div>
              <b>{s.debtor.name}</b>
              {s.debtor.shop && s.debtor.shop !== s.debtor.name && <small> · {s.debtor.shop}</small>}
              <div class="hint">{[s.debtor.code, s.debtor.area].filter(Boolean).join(' · ')}</div>
            </div>
            <span class={`chip ${s.soonest < 0 ? 'err' : 'warn'}`}>{s.soonest < 0 ? 'Expired' : s.soonest === 0 ? 'Today' : `${s.soonest} days`}</span>
          </div>
          {s.lines.map((l) => (
            <div class="row between tbrow" key={l.item.code}>
              <span>{l.item.name} <small class={l.left < 0 ? 'err' : 'hint'}>· {fmtDate(l.exp)}, {leftText(l.left)}</small></span>
              <b>{l.qty}</b>
            </div>
          ))}
          <div class="row between tbrow total"><span>{s.qty} packs · RM {rm(s.value)}</span><small>Open card ›</small></div>
        </section>
      ))}
      {!shops.length && <p class="center">No shop has stock {within < 0 ? 'already expired' : `expiring within ${within} days`}. 🎉</p>}
    </div>
  );
}
