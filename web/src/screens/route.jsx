// Route tab: choose a route (the most due one is recommended), then work through
// its shops in visit order. Each shop has its map link and a button that starts
// a new document for it.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { db } from '../db.js';
import { rankRoutes, agoText, mapUrl, routeStock } from '../routes.js';
import { rm } from '../docs.js';
import { startDraftFor } from './newdoc.jsx';

const ROUTE_KEY = 'tsi.route';
const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

/** The route last opened, so the Route tab reopens it. */
export const savedRoute = () => { try { return localStorage.getItem(ROUTE_KEY) || ''; } catch { return ''; } };
export const saveRoute = (n) => { try { n ? localStorage.setItem(ROUTE_KEY, n) : localStorage.removeItem(ROUTE_KEY); } catch { /* private mode */ } };

/** name: the open route ('' = the list); onOpen(name) / onAll() change it (the app keeps it in its Back history). */
export function RoutePlan({ master, name, onOpen, onAll, onVisit, onCard, onCheckIn }) {
  // Back to the list (by Back or "All routes"): don't reopen that route next time.
  useEffect(() => { if (!name) saveRoute(''); }, [name]);
  const [doneToday, setDoneToday] = useState(new Set()); // customer codes with a document today on this phone

  useEffect(() => {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    db.docs.where('created_at').aboveOrEqual(start.getTime()).toArray()
      .then((docs) => setDoneToday(new Set(docs.map((d) => d.debtor_code))));
  }, []);

  const today = todayIso();
  const everyDays = Number(master.settings.visit_every_days) || 14;
  const ranked = useMemo(() => {
    const byCode = Object.fromEntries(master.debtors.map((d) => [d.code, d]));
    return rankRoutes(master.routes, byCode, everyDays, today);
  }, [master, everyDays, today]);

  if (!ranked.length) {
    return (
      <section class="card">
        <h3>No routes yet</h3>
        <p class="hint">
          Routes come from the <b>Routes</b> tab of the TSI Sales DB. In Apps Script, run <b>importRoutes</b>
          (and update Code.gs to the latest if you can't find it). Then press <b>Download / refresh data</b> in Settings.
        </p>
      </section>
    );
  }

  const route = ranked.find((r) => r.name === name);
  if (!route) {
    return (
      <div>
        <p class="hint">Recommended: the route with the most shops not visited for {everyDays}+ days.</p>
        {ranked.map((r, i) => (
          <section class={`card route ${i === 0 && r.due ? 'best' : ''}`} key={r.name} onClick={() => onOpen(r.name)}>
            <div class="row between">
              <b>{r.name}</b>
              {i === 0 && r.due > 0 && <span class="chip ok">⭐ Recommended</span>}
            </div>
            <div class="hint">
              {r.stops.length} shops · <b class={r.due ? 'duetext' : ''}>{r.due} due</b>
              {r.oldest != null && ` · longest wait ${r.oldest} days`}
            </div>
            {(() => { const st = routeStock(r.stops, master.items); return st.qty > 0 && (
              <div class="hint">📦 {st.qty} packs on the shelves · RM {rm(st.value)}</div>); })()}
          </section>
        ))}
      </div>
    );
  }

  const visited = route.stops.filter((s) => doneToday.has(s.debtor.code) || s.days === 0).length;

  function startVisit(d) {
    if (startDraftFor(d)) onVisit();
  }

  return (
    <div>
      <section class="card">
        <button class="link" onClick={onAll}>← All routes</button>
        <h3 style="margin:6px 0 2px">{route.name}</h3>
        <p class="hint">{visited} of {route.stops.length} visited today · {route.due} due</p>
      </section>
      <StockToBring stock={routeStock(route.stops, master.items)} />
      {route.stops.map((s, i) => {
        const d = s.debtor;
        const doneNow = doneToday.has(d.code) || s.days === 0;
        return (
          <section class={`card stop ${doneNow ? 'done' : ''}`} key={d.code}>
            <div class="row between nowrap">
              <div class="stopname">
                <span class="seq">{i + 1}</span>
                <div>
                  <b>{d.name}</b>
                  {d.shop && d.shop !== d.name && <small>{d.shop}</small>}
                </div>
              </div>
              {doneNow ? <span class="chip ok">✓ Today</span> : s.due && <span class="chip err">Due</span>}
            </div>
            <div class="hint">Last visit: {agoText(doneNow ? 0 : s.days)}</div>
            <div class="row">
              <a class="btn small" href={mapUrl(d)} target="_blank" rel="noopener">📍 Map</a>
              <button class="btn small" onClick={() => onCard(d.code)}>👤 Card</button>
              <button class="btn small" onClick={() => onCheckIn(d.code)}>✅ Check in</button>
              <button class="btn small primary" onClick={() => startVisit(d)}>➕ Visit</button>
            </div>
          </section>
        );
      })}
    </div>
  );
}

/**
 * Stock to bring for a route: what is on its shops' shelves now (their last statements),
 * per item, with the due shops' part. Collapsed to one line until tapped.
 */
function StockToBring({ stock }) {
  const [open, setOpen] = useState(false);
  if (!stock.qty && !stock.posm.length) return null;
  return (
    <section class="card tobring" onClick={() => setOpen(!open)}>
      <div class="row between nowrap">
        <b>📦 Stock to bring</b>
        <span>{stock.qty} packs · RM {rm(stock.value)} <small>{open ? '▲' : '▼'}</small></span>
      </div>
      {open && (
        <div class="tb">
          <p class="hint">On the shelves of this route's shops now (from their last statements). "Due" = shops due for a visit.</p>
          <div class="row between tbrow head"><span>Item</span><span><span class="n">All</span><span class="n">Due</span></span></div>
          {stock.rows.map((r) => (
            <div class="row between tbrow" key={r.item.code}>
              <span>{r.item.name} <small class="hint">· {r.shops} shop{r.shops === 1 ? '' : 's'}</small></span>
              <span><b class="n">{r.all}</b><span class="n">{r.due}</span></span>
            </div>
          ))}
          <div class="row between tbrow total"><span>Total packs</span><span><b class="n">{stock.qty}</b><b class="n">{stock.dueQty}</b></span></div>
          {stock.posm.length > 0 && (
            <>
              <h4>Display material on loan</h4>
              {stock.posm.map((r) => (
                <div class="row between tbrow" key={r.item.code}>
                  <span>{r.item.name} <small class="hint">· {r.shops} shop{r.shops === 1 ? '' : 's'}</small></span>
                  <span><b class="n">{r.all}</b><span class="n">{r.due}</span></span>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </section>
  );
}
