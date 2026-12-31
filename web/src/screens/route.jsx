// Route tab: choose a route (the most due one is recommended), then work through
// its shops in visit order. Each shop has its map link and a button that starts
// a new document for it.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { db } from '../db.js';
import { rankRoutes, agoText } from '../routes.js';
import { DRAFT_KEY, emptyDraft } from './newdoc.jsx';

const ROUTE_KEY = 'tsi.route';
const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const mapUrl = (d) => d.maps || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${d.shop || d.name} Kelantan`)}`;

/** The route last opened, so the Route tab reopens it. */
export const savedRoute = () => { try { return localStorage.getItem(ROUTE_KEY) || ''; } catch { return ''; } };
export const saveRoute = (n) => { try { n ? localStorage.setItem(ROUTE_KEY, n) : localStorage.removeItem(ROUTE_KEY); } catch { /* private mode */ } };

/** name: the open route ('' = the list); onOpen(name) / onAll() change it (the app keeps it in its Back history). */
export function RoutePlan({ master, name, onOpen, onAll, onVisit }) {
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
          </section>
        ))}
      </div>
    );
  }

  const visited = route.stops.filter((s) => doneToday.has(s.debtor.code) || s.days === 0).length;

  function startVisit(d) {
    let draft = {};
    try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}'); } catch { /* ignore */ }
    const busy = draft.debtorId && draft.debtorId !== d.id &&
      (Object.values(draft.qty || {}).some((q) => q > 0) || (draft.others || []).length);
    if (busy && !confirm('You have an unsaved document for another customer. Replace it?')) return;
    localStorage.setItem(DRAFT_KEY, JSON.stringify({
      ...emptyDraft(), debtorId: d.id, tier: d.tier || 'cash', shop: d.shop || '', exp: { ...(d.exp || {}) },
    }));
    onVisit();
  }

  return (
    <div>
      <section class="card">
        <button class="link" onClick={onAll}>← All routes</button>
        <h3 style="margin:6px 0 2px">{route.name}</h3>
        <p class="hint">{visited} of {route.stops.length} visited today · {route.due} due</p>
      </section>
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
              <button class="btn small primary" onClick={() => startVisit(d)}>➕ Visit</button>
            </div>
          </section>
        );
      })}
    </div>
  );
}
