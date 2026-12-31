// New document: type → customer → items → notes → save.
// The half-filled form is kept in localStorage, so nothing is lost if Android
// closes the app in the middle of a visit.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { DebtorPicker } from '../components/debtor-picker.jsx';
import { Stepper } from '../components/stepper.jsx';
import { DOC_LABELS, docNumber, rm, round2, saveDoc, tempNo, totals, uuid } from '../docs.js';
import { printDoc } from '../print/index.js';
import { connect as connectPrinter } from '../print/ble.js';
import { useBack } from '../back.js';
import { DateField } from '../components/date-field.jsx';

export const DRAFT_KEY = 'tsi.draft';
export const emptyDraft = () => ({ type: null, debtorId: null, tier: 'cash', shop: '', qty: {}, exp: {}, ret: {}, retExp: {}, others: [], remarks: '', showRet: false });
const loadDraft = () => { try { return { ...emptyDraft(), ...JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}') }; } catch { return emptyDraft(); } };
const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

export function NewDoc({ cfg, master }) {
  const [f, setFState] = useState(loadDraft);
  // Every change is written to localStorage at once (not after render), so a tap
  // just before Android kills the app is not lost.
  const setF = (next) => setFState((old) => {
    const value = typeof next === 'function' ? next(old) : next;
    localStorage.setItem(DRAFT_KEY, JSON.stringify(value));
    return value;
  });
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null); // saved document
  const [msg, setMsg] = useState('');
  const gps = useRef(null);
  // Back: from the form to the type choice (the draft is kept), from "Saved" to a new document.
  useBack(Boolean(done || f.type), () => (done ? startNew() : upd({ type: null })));

  const debtor = useMemo(() => master.debtors.find((d) => d.id === f.debtorId) || null, [f.debtorId, master.debtors]);
  // Consignment stock on this shop's shelf (from the Stock tab; blank with an older server).
  const shelf = (code) => (debtor && debtor.stock && debtor.stock[code] != null ? debtor.stock[code] : null);
  const upd = (patch) => setF((old) => ({ ...old, ...patch }));
  const updMap = (key, code, v) => setF((old) => ({ ...old, [key]: { ...old[key], [code]: v } }));

  // Ask for GPS early so it is ready when the rep presses save (never blocks saving).
  useEffect(() => {
    navigator.geolocation?.getCurrentPosition(
      (p) => { gps.current = { lat: round6(p.coords.latitude), lng: round6(p.coords.longitude) }; },
      () => {}, { enableHighAccuracy: true, timeout: 15000, maximumAge: 120000 });
  }, [f.debtorId]);

  // Consignment notes always use the consignment price. Cash sales use the
  // customer's price tier (from the sheet), which the rep can switch per bill.
  const tier = f.type === 'CN' ? 'consign' : f.tier;
  const price = (item) => (tier === 'consign' ? item.price_consign : item.price_cash);
  const lines = buildLines(f, master.items, price);
  const t = totals(lines);
  const today = todayIso();

  function pickDebtor(d) {
    // Pre-fill the latest known shelf expiry dates for this customer.
    upd(d ? { debtorId: d.id, tier: d.tier || 'cash', shop: d.shop || '', exp: { ...(d.exp || {}) } }
      : { debtorId: null, tier: 'cash', shop: '', exp: {} });
  }

  async function save() {
    setMsg('');
    if (!debtor) return setMsg('Please choose a customer.');
    const badOther = f.others.find((o) => o.qty > 0 && !o.name.trim());
    if (badOther) return setMsg('Enter a name for each "Other item".');
    // Bluetooth: pick/connect the printer now, while we still have the user's tap.
    // If it fails (or is cancelled) the document is still saved; "Reprint" retries.
    if (cfg.printMethod === 'ble') {
      try { await connectPrinter(); } catch { /* reported when printing */ }
    }
    if (t.qty === 0 && t.returnQty === 0 &&
      !confirm('No quantities entered. Save as a visit only (expiry dates are recorded)?')) return;

    setSaving(true);
    try {
      const now = new Date();
      const doc = {
        uuid: uuid(),
        doc_type: f.type,
        temp_no: tempNo(cfg.initial, now),
        datetime: now.toISOString(),
        agent: cfg.agent,
        debtor_code: debtor.code,
        debtor_name: debtor.name,
        shop_name: f.shop,
        remarks: f.remarks.trim(),
        gps_lat: gps.current?.lat ?? null,
        gps_lng: gps.current?.lng ?? null,
        printed: 0,
        price_tier: tier,
        lines,
        total_qty: t.qty,
        total_amount: t.amount,
      };
      const saved = await saveDoc(cfg, doc, debtor.id);
      setF(emptyDraft());
      setDone(saved);
      printDoc(cfg, saved, master.settings).catch((e) => setMsg('Print failed: ' + e.message));
    } catch (e) {
      setMsg('Save failed: ' + e.message);
    } finally {
      setSaving(false);
    }
  }

  function startNew() {
    setDone(null);
    setMsg('');
  }

  /* ---------- after saving ---------- */
  if (done) {
    return (
      <section class="card done">
        <h2>✅ Saved</h2>
        <p class="docno">{docNumber(done)}</p>
        <p>{DOC_LABELS[done.doc_type]} · {done.debtor_name} · RM {rm(done.total_amount)}</p>
        {done.status === 'synced'
          ? <p class="ok">Sent to office.</p>
          : <p class="warn">Not sent yet (no internet). Temporary number; it will be sent automatically.</p>}
        {msg && <p class="err">{msg}</p>}
        <div class="row">
          <button class="btn" onClick={() => printDoc(cfg, done, master.settings).then(() => setMsg(''))
            .catch((e) => setMsg('Print failed: ' + e.message))}>🖨️ Reprint</button>
          <button class="btn primary" onClick={startNew}>➕ New document</button>
        </div>
      </section>
    );
  }

  /* ---------- step 1: type ---------- */
  if (!f.type) {
    return (
      <section class="choose">
        {debtor && (
          <div class="picked">
            <div><b>{debtor.name}</b>{debtor.shop && debtor.shop !== debtor.name && <small>{debtor.shop}</small>}</div>
            <button type="button" class="link" onClick={() => pickDebtor(null)}>Change</button>
          </div>
        )}
        <button class="big cn" onClick={() => upd({ type: 'CN' })}>📦<span>Consignment Note</span></button>
        <button class="big cs" onClick={() => upd({ type: 'CS' })}>💵<span>Cash Sale</span></button>
      </section>
    );
  }

  /* ---------- step 2+: the form ---------- */
  return (
    <div class="form">
      <div class={`doctype ${f.type.toLowerCase()}`}>
        <b>{DOC_LABELS[f.type]}</b>
        <button class="link" onClick={() => upd({ type: f.type === 'CN' ? 'CS' : 'CN' })}>
          Switch to {DOC_LABELS[f.type === 'CN' ? 'CS' : 'CN']}
        </button>
      </div>

      <section class="card">
        <label>Customer</label>
        <DebtorPicker debtors={master.debtors} value={debtor} onChange={pickDebtor} />
        {debtor && (
          <>
            <label>Shop name</label>
            <input value={f.shop} onInput={(e) => upd({ shop: e.target.value })} />
            {f.type === 'CS' && (
              <>
                <label>Price</label>
                <div class="seg">
                  {[['cash', 'Cash price'], ['consign', 'Consignment price']].map(([k, label]) => (
                    <button type="button" key={k} class={f.tier === k ? 'on' : ''} onClick={() => upd({ tier: k })}>
                      {label}{(debtor.tier || 'cash') === k ? ' ★' : ''}
                    </button>
                  ))}
                </div>
                <p class="hint">★ = this customer's usual price (consign_price tick in the sheet's Customers tab).</p>
              </>
            )}
          </>
        )}
      </section>

      {debtor && (
        <>
          <section class="card">
            <h3>{f.type === 'CS' ? 'Sold (paid in cash)' : 'Stock left on consignment'}</h3>
            <p class="hint">Expiry date: stock on the shop shelf. Filled in from the last visit; change it if different.</p>
            {master.items.map((item) => {
              const q = f.qty[item.code] || 0;
              const e = f.exp[item.code] || '';
              return (
                <div class="line" key={item.code}>
                  <div class="lname">
                    <b>{item.name}{shelf(item.code) != null && <small class="shelf"> · on shelf {shelf(item.code)}</small>}</b>
                    <span>RM {rm(price(item))}</span>
                  </div>
                  <div class="lctl">
                    <Stepper value={q} onChange={(v) => updMap('qty', item.code, v)} />
                    <DateField class={e && e < today ? 'expired' : ''} value={e}
                      onChange={(v) => updMap('exp', item.code, v)} title={`Expiry · ${item.name}`} />
                    <span class="amt">{q ? rm(round2(q * price(item))) : ''}</span>
                  </div>
                </div>
              );
            })}

            <h4>Other items (not in the list)</h4>
            {f.others.map((o, i) => {
              const set = (patch) => upd({ others: f.others.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              return (
                <div class="line other" key={i}>
                  <div class="lname">
                    <input placeholder="Item name" value={o.name} onInput={(e) => set({ name: e.target.value })} />
                    <input class="price" type="number" inputMode="decimal" step="0.01" placeholder="RM"
                      value={o.price || ''} onInput={(e) => set({ price: parseFloat(e.target.value) || 0 })} />
                    <button class="link danger" onClick={() => upd({ others: f.others.filter((_, j) => j !== i) })}>✕</button>
                  </div>
                  <div class="lctl">
                    <Stepper value={o.qty} onChange={(v) => set({ qty: v })} />
                    <DateField value={o.exp} onChange={(v) => set({ exp: v })} />
                    <span class="amt">{o.qty ? rm(round2(o.qty * (o.price || 0))) : ''}</span>
                  </div>
                </div>
              );
            })}
            <button class="btn small" onClick={() => upd({ others: [...f.others, { name: '', qty: 0, price: 0, exp: '' }] })}>
              + Add other item
            </button>
          </section>

          {f.type === 'CN' && (
            <section class="card">
              {!f.showRet
                ? <button class="btn small" onClick={() => upd({ showRet: true })}>+ Expired stock returned</button>
                : (
                  <>
                    <h3>Expired stock returned</h3>
                    {master.items.map((item) => (
                      <div class="line" key={item.code}>
                        <div class="lname"><b>{item.name}{shelf(item.code) != null && <small class="shelf"> · on shelf {shelf(item.code)}</small>}</b></div>
                        <div class="lctl">
                          <Stepper value={f.ret[item.code] || 0} onChange={(v) => updMap('ret', item.code, v)} />
                          <DateField value={f.retExp[item.code] || ''} title={`Expired · ${item.name}`}
                            onChange={(v) => updMap('retExp', item.code, v)} />
                          <span class="amt" />
                        </div>
                      </div>
                    ))}
                  </>
                )}
            </section>
          )}

          <section class="card">
            <label>Remarks</label>
            <textarea rows="2" value={f.remarks} onInput={(e) => upd({ remarks: e.target.value })} />
          </section>

          <div class="spacer" />
          <footer class="savebar">
            <div>
              <small>{t.qty} unit{t.returnQty ? ` · ${t.returnQty} expired` : ''}</small>
              <b>RM {rm(t.amount)}</b>
            </div>
            <button class="btn primary" disabled={saving} onClick={save}>
              {saving ? 'Saving…' : 'Save & Print'}
            </button>
          </footer>
        </>
      )}
      {msg && <p class="err floating">{msg}</p>}
    </div>
  );
}

/** Turns the form state into document lines (the format the server expects). */
export function buildLines(f, items, price) {
  const main = f.type === 'CS' ? 'SOLD' : 'CONSIGN';
  const lines = [];
  for (const item of items) {
    const qty = f.qty[item.code] || 0;
    const exp = f.exp[item.code] || '';
    // A line with qty 0 but an expiry date is still sent: it records the shelf
    // expiry in the Form row (Last Visit tab). It is not printed.
    if (qty > 0 || exp) {
      lines.push({ item_code: item.code, item_name: item.name, qty, unit_price: price(item), expiry_date: exp, line_type: main });
    }
  }
  for (const o of f.others) {
    if (o.qty > 0 && o.name.trim()) {
      lines.push({ item_code: 'OTHER', item_name: o.name.trim(), qty: o.qty, unit_price: round2(o.price || 0), expiry_date: o.exp || '', line_type: main });
    }
  }
  if (f.type === 'CN') {
    for (const item of items) {
      const qty = f.ret[item.code] || 0;
      if (qty > 0) {
        lines.push({ item_code: item.code, item_name: item.name, qty, unit_price: 0, expiry_date: f.retExp[item.code] || '', line_type: 'RETURN_EXPIRED' });
      }
    }
  }
  return lines;
}

const round6 = (n) => Math.round(n * 1e6) / 1e6;
