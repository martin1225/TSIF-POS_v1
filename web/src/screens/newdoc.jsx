// New document: type → customer → items → notes → save.
//   CON  Consignment Statement: the rep counts the shelf and enters the TOTAL now on it
//        (filled in from last time), plus the POSM (racks, baskets, strips) there.
//        Expired / damaged packs taken off the shelf are recorded apart (not in the total).
//   CS   Cash Sale: what the shop paid for.
//   CRN  Credit Note (numbered CN-…): money credited back to the shop for paid goods returned
//        or an overcharge. It never changes the shelf count.
// The half-filled form is kept in localStorage, so nothing is lost if Android
// closes the app in the middle of a visit.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { DebtorPicker } from '../components/debtor-picker.jsx';
import { Stepper } from '../components/stepper.jsx';
import { CREDIT_REASONS, DOC_LABELS, docNumber, rm, round2, saveDoc, tempNo, totals, uuid } from '../docs.js';
import { db } from '../db.js';
import { printDoc } from '../print/index.js';
import { connect as connectPrinter } from '../print/ble.js';
import { useBack } from '../back.js';
import { DateField } from '../components/date-field.jsx';

export const DRAFT_KEY = 'tsi.draft';
// ret: expired / damaged taken back (statement). reason, ref: credit note reason and original sale no.
export const emptyDraft = () => ({ type: null, debtorId: null, tier: 'cash', shop: '', qty: {}, exp: {}, others: [], remarks: '', ret: {}, reason: '', ref: '' });
const loadDraft = () => {
  try {
    const d = { ...emptyDraft(), ...JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}') };
    // A half-made Consignment Note from before the update: its quantities meant "added",
    // so start the statement again (the customer stays picked).
    return d.type === 'CN' ? { ...d, type: null, qty: {} } : d;
  } catch { return emptyDraft(); }
};
const isPosm = (item) => item.kind === 'posm';

/**
 * Starts a new document for this customer (from Route or the customer card), keeping
 * the customer's expiry dates and, for a statement, the shelf totals. type: 'CON', 'CS'
 * or null (choose on the New screen). Returns false if the rep keeps the current draft.
 */
export function startDraftFor(d, type = null) {
  let draft = {};
  try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}'); } catch { /* ignore */ }
  if (draft.dirty && draft.debtorId !== d.id &&
    !confirm('You have an unsaved document for another customer. Replace it?')) return false;
  localStorage.setItem(DRAFT_KEY, JSON.stringify({
    ...emptyDraft(), type, debtorId: d.id, tier: d.tier || 'cash', shop: d.shop || '', exp: { ...(d.exp || {}) },
    qty: type === 'CON' ? shelfQty(d) : {},
  }));
  return true;
}

/** The shop's shelf as last recorded: the starting point of a statement. */
function shelfQty(debtor) {
  const q = {};
  for (const [code, n] of Object.entries((debtor && debtor.stock) || {})) if (n > 0) q[code] = n;
  return q;
}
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
  const products = master.items.filter((i) => !isPosm(i));
  const posm = master.items.filter(isPosm);
  const con = f.type === 'CON';
  const crn = f.type === 'CRN';
  // This customer's cash sales on this phone: suggestions for a credit note's "original sale".
  const [sales, setSales] = useState([]);
  useEffect(() => {
    if (!crn || !debtor) return;
    db.docs.filter((x) => x.debtor_code === debtor.code && x.doc_type === 'CS').toArray()
      .then((l) => setSales(l.sort((a, b) => (a.datetime < b.datetime ? 1 : -1)).map((x) => x.doc_no || x.temp_no)));
  }, [crn, debtor && debtor.code]);
  // Consignment stock on this shop's shelf (from the Stock tab; blank with an older server).
  const shelf = (code) => (debtor && debtor.stock && debtor.stock[code] != null ? debtor.stock[code] : null);
  const upd = (patch) => setF((old) => ({ ...old, ...patch }));
  // dirty: the rep changed something (so starting another customer's visit asks first).
  const updMap = (key, code, v) => setF((old) => ({ ...old, dirty: true, [key]: { ...old[key], [code]: v } }));

  // Ask for GPS early so it is ready when the rep presses save (never blocks saving).
  useEffect(() => {
    navigator.geolocation?.getCurrentPosition(
      (p) => { gps.current = { lat: round6(p.coords.latitude), lng: round6(p.coords.longitude) }; },
      () => {}, { enableHighAccuracy: true, timeout: 15000, maximumAge: 120000 });
  }, [f.debtorId]);

  // Statements use the consignment price (= stock value). Cash sales use the
  // customer's price tier (from the sheet), which the rep can switch per bill.
  const tier = con ? 'consign' : f.tier;
  const price = (item) => (tier === 'consign' ? item.price_consign : item.price_cash);
  const lines = buildLines(f, master.items, price, shelf);
  const t = totals(lines);
  const today = todayIso();

  function pickDebtor(d) {
    // Pre-fill the latest known shelf expiry dates (and, for a statement, the shelf totals).
    upd(d ? { debtorId: d.id, tier: d.tier || 'cash', shop: d.shop || '', exp: { ...(d.exp || {}) },
      qty: f.type === 'CON' ? shelfQty(d) : f.qty }
      : { debtorId: null, tier: 'cash', shop: '', exp: {}, qty: {} });
  }

  // Quantities mean different things (shelf total vs sold), so they restart on a type change.
  const setType = (type) => upd({ type, qty: type === 'CON' ? shelfQty(debtor) : {}, others: type === 'CON' ? [] : f.others, ret: {} });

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
    if (crn && !f.reason) return setMsg('Choose the reason for the credit note.');
    if (crn && !(t.amount > 0)) return setMsg('Enter what is credited (items, or an "other item" with its amount).');
    if (con ? t.qty === 0 && !confirm('The shelf total is 0 for every item. Save this statement?')
      : !crn && t.qty === 0 && !confirm('No quantities entered. Save as a visit only?')) return;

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
        ref_doc: crn ? f.ref.trim().toUpperCase() : '',
        reason: crn ? f.reason : '',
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
        <button class="big con" onClick={() => setType('CON')}>📦<span>Consignment Statement</span></button>
        <button class="big cs" onClick={() => setType('CS')}>💵<span>Cash Sale</span></button>
        <button class="big crn" onClick={() => setType('CRN')}>↩️<span>Credit Note</span></button>
      </section>
    );
  }

  /* ---------- step 2+: the form ---------- */
  return (
    <div class="form">
      <div class={`doctype ${f.type.toLowerCase()}`}>
        <b>{DOC_LABELS[f.type]}</b>
        {!crn && (
          <button class="link" onClick={() => setType(con ? 'CS' : 'CON')}>
            Switch to {DOC_LABELS[con ? 'CS' : 'CON']}
          </button>
        )}
      </div>

      <section class="card">
        <label>Customer</label>
        <DebtorPicker debtors={master.debtors} value={debtor} onChange={pickDebtor} />
        {debtor && (
          <>
            <label>Shop name</label>
            <input value={f.shop} onInput={(e) => upd({ shop: e.target.value })} />
            {crn && (
              <>
                <label>Reason</label>
                <select value={f.reason} onChange={(e) => { setMsg(''); upd({ reason: e.target.value, dirty: true }); }}>
                  <option value="">—</option>
                  {CREDIT_REASONS.map((r) => <option key={r}>{r}</option>)}
                </select>
                <label>Original Cash Sale no. (if any)</label>
                <input list="sales" value={f.ref} placeholder="e.g. CS-2612-0004"
                  onInput={(e) => upd({ ref: e.target.value, dirty: true })} />
                <datalist id="sales">{sales.map((n) => <option key={n} value={n} />)}</datalist>
              </>
            )}
            {f.type !== 'CON' && (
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
            <h3>{con ? 'Stock on the shelf now' : crn ? 'Credited to the shop' : 'Sold (paid in cash)'}</h3>
            <p class="hint">
              {con ? 'Count the shelf and enter the TOTAL there now (after topping up). Filled in from last time. '
                : crn ? 'Paid goods the shop gives back, or an amount to refund (add an "other item", e.g. "Overcharge"). The shelf count is not changed. '
                  : 'Sold items are not taken off the shelf here: the next Consignment Statement counts the shelf. '}
              {!crn && 'Expiry date: the stock on the shelf, filled in from the last visit; change it if different.'}
            </p>
            {products.map((item) => {
              const q = f.qty[item.code] || 0;
              const e = f.exp[item.code] || '';
              return (
                <div class="line" key={item.code}>
                  <div class="lname">
                    <b>{item.name}{shelf(item.code) != null && !crn && <small class="shelf"> · {con ? 'last time' : 'on shelf'} {shelf(item.code)}</small>}</b>
                    <span>RM {rm(price(item))}</span>
                  </div>
                  <div class="lctl">
                    <Stepper value={q} onChange={(v) => updMap('qty', item.code, v)} />
                    {crn ? <span /> : <DateField class={e && e < today ? 'expired' : ''} value={e}
                      onChange={(v) => updMap('exp', item.code, v)} title={`Expiry · ${item.name}`} />}
                    <span class="amt">{q ? rm(round2(q * price(item))) : ''}</span>
                  </div>
                </div>
              );
            })}

            {!con && <h4>Other items (not in the list)</h4>}
            {!con && f.others.map((o, i) => {
              const set = (patch) => upd({ dirty: true, others: f.others.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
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
                    {crn ? <span /> : <DateField value={o.exp} onChange={(v) => set({ exp: v })} />}
                    <span class="amt">{o.qty ? rm(round2(o.qty * (o.price || 0))) : ''}</span>
                  </div>
                </div>
              );
            })}
            {!con && (
              <button class="btn small" onClick={() => upd({ others: [...f.others, { name: '', qty: 0, price: 0, exp: '' }] })}>
                + Add other item
              </button>
            )}
          </section>

          {con && (
            <section class="card">
              <h3>Expired / damaged taken back</h3>
              <p class="hint">Packs you take off the shelf. Not part of the shelf total above, and the shop is not charged.</p>
              {products.map((item) => (
                <div class="line ret" key={item.code}>
                  <div class="lname"><b>{item.name}</b></div>
                  <div class="lctl posm">
                    <Stepper value={(f.ret || {})[item.code] || 0} onChange={(v) => updMap('ret', item.code, v)} />
                    <span />
                  </div>
                </div>
              ))}
            </section>
          )}

          {con && posm.length > 0 && (
            <section class="card">
              <h3>Display material (POSM)</h3>
              <p class="hint">How many are at the shop now. On loan; returned when the account closes.</p>
              {posm.map((item) => {
                const q = f.qty[item.code] || 0;
                return (
                  <div class="line" key={item.code}>
                    <div class="lname">
                      <b>{item.name}{shelf(item.code) != null && <small class="shelf"> · last time {shelf(item.code)}</small>}</b>
                      <span>RM {rm(item.price_consign)}</span>
                    </div>
                    <div class="lctl posm">
                      <Stepper value={q} onChange={(v) => updMap('qty', item.code, v)} />
                      <span class="amt">{q ? rm(round2(q * item.price_consign)) : ''}</span>
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          <section class="card">
            <label>Remarks</label>
            <textarea rows="2" value={f.remarks} onInput={(e) => upd({ remarks: e.target.value, dirty: true })} />
          </section>

          <div class="spacer" />
          <footer class="savebar">
            <div>
              <small>{con ? `${t.qty} on the shelf · value${t.returnQty ? ` · ${t.returnQty} taken back` : ''}`
                : crn ? 'Credit' : `${t.qty} unit${t.qty === 1 ? '' : 's'}`}</small>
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

/**
 * Turns the form state into document lines (the format the server expects).
 * shelf(code): the shop's last recorded quantity (null = none), so a statement also
 * sends 0 for an item that was there and is now gone.
 */
export function buildLines(f, items, price, shelf = () => null) {
  const lines = [];
  if (f.type === 'CON') {
    for (const item of items) {
      const qty = f.qty[item.code] || 0;
      const exp = isPosm(item) || !qty ? '' : f.exp[item.code] || '';
      if (qty > 0 || (shelf(item.code) || 0) > 0) {
        lines.push({ item_code: item.code, item_name: item.name, qty, unit_price: item.price_consign,
          expiry_date: exp, line_type: isPosm(item) ? 'POSM' : 'SHELF' });
      }
    }
    for (const item of items) {
      const back = (f.ret || {})[item.code] || 0;
      if (back > 0 && !isPosm(item)) {
        lines.push({ item_code: item.code, item_name: item.name, qty: back, unit_price: item.price_consign,
          expiry_date: '', line_type: 'RETURN_EXPIRED' });
      }
    }
    return lines;
  }
  const type = f.type === 'CRN' ? 'CREDIT' : 'SOLD';
  for (const item of items) {
    if (isPosm(item)) continue;
    const qty = f.qty[item.code] || 0;
    if (qty > 0) {
      lines.push({ item_code: item.code, item_name: item.name, qty, unit_price: price(item),
        expiry_date: type === 'SOLD' ? f.exp[item.code] || '' : '', line_type: type });
    }
  }
  for (const o of f.others) {
    if (o.qty > 0 && o.name.trim()) {
      lines.push({ item_code: 'OTHER', item_name: o.name.trim(), qty: o.qty, unit_price: round2(o.price || 0), expiry_date: o.exp || '', line_type: type });
    }
  }
  return lines;
}

const round6 = (n) => Math.round(n * 1e6) / 1e6;
