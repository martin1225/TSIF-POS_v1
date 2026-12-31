// Opening and closing customer accounts.
//   NewAccount:   a new shop, usable straight away (even offline). It gets a temporary code
//                 (NEW-xxxxxxxx) until the office gives it a C0001-style id; documents made
//                 with the temporary code are matched to the new id by the server.
//   CloseRequest: the rep asks HQ to close an account (Customers.status → "Close requested").
//   Closing:      after HQ set the status to "Close approved": the stock and display material
//                 collected from the shop, printed for both to sign; the account is then Closed.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Stepper } from '../components/stepper.jsx';
import { db } from '../db.js';
import { docNumber, rm, round2, saveDoc, tempNo, totals, uuid } from '../docs.js';
import { printDoc } from '../print/index.js';
import { connect as connectPrinter } from '../print/ble.js';

const BUSINESS_TYPES = ['Kedai runcit', 'Mini market', 'Kedai makan / Restoran', 'Kantin', 'Stesen minyak', 'Other'];
const CLOSE_REASONS = ['Shop closed down', 'Not selling well', 'Owner asked to stop', 'Moved / changed owner', 'Other'];
const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

/** The common fields of a document the rep makes for a customer. */
function baseDoc(cfg, d, type, now = new Date()) {
  return {
    uuid: uuid(), doc_type: type, temp_no: tempNo(cfg.initial, now), datetime: now.toISOString(),
    agent: cfg.agent, debtor_code: d.code, debtor_name: d.name, shop_name: d.shop || '',
    remarks: '', gps_lat: null, gps_lng: null, printed: 0, price_tier: d.tier || 'consign',
    lines: [], total_qty: 0, total_amount: 0,
  };
}

/** Asks the phone for its position once; resolves null if not available. */
function locate() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6 }),
      () => resolve(null), { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  });
}

/** onDone(code): the new customer's card. */
export function NewAccount({ cfg, master, onDone }) {
  const [f, setF] = useState({ name: '', shop: '', business_type: '', phone: '', area: '', route: '', tier: 'consign', notes: '' });
  const [gps, setGps] = useState(null);   // { lat, lng } | 'busy' | 'none'
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const upd = (patch) => setF((o) => ({ ...o, ...patch }));
  const areas = [...new Set(master.debtors.map((d) => d.area).filter(Boolean))].sort();
  const routes = (master.routes || []).map((r) => r.name);

  // The shop's location: the rep is normally standing in it.
  const getGps = () => { setGps('busy'); locate().then((g) => setGps(g || 'none')); };
  useEffect(getGps, []);

  async function save() {
    setMsg('');
    const name = f.name.trim().toUpperCase();
    if (!name) return setMsg('Enter the customer name.');
    const same = master.debtors.find((d) => d.name.toUpperCase() === name);
    if (same && !confirm(`${same.name} (${same.code}) is already a customer. Add another one?`)) return;
    setSaving(true);
    try {
      const maps = gps && gps.lat ? `https://www.google.com/maps/search/?api=1&query=${gps.lat},${gps.lng}` : '';
      const code = 'NEW-' + uuid().slice(0, 8).toUpperCase();
      const debtor = {
        code, name, shop: f.shop.trim().toUpperCase(), area: f.area.trim().toUpperCase(), tier: f.tier,
        phone: f.phone.trim(), maps, status: '', stock: {}, exp: {}, last_visit: todayIso(), isNew: true,
      };
      const id = await db.debtors.add(debtor);
      const doc = {
        ...baseDoc(cfg, debtor, 'NEW'), remarks: f.notes.trim(),
        gps_lat: gps && gps.lat ? gps.lat : null, gps_lng: gps && gps.lat ? gps.lng : null,
        customer: { ...f, name, shop: debtor.shop, area: debtor.area, maps, route: f.route },
      };
      await saveDoc(cfg, doc, id);
      onDone(code);
    } catch (e) {
      setMsg('Save failed: ' + e.message);
      setSaving(false);
    }
  }

  return (
    <div class="account">
      <section class="card">
        <h3>New customer</h3>
        <p class="hint">Usable straight away. The office gives it a customer code when it is sent.</p>
        <label>Customer name *</label>
        <input value={f.name} onInput={(e) => upd({ name: e.target.value })} placeholder="e.g. KEDAI RUNCIT ALI" />
        <label>Shop / signboard name</label>
        <input value={f.shop} onInput={(e) => upd({ shop: e.target.value })} />
        <label>Business type</label>
        <select value={f.business_type} onChange={(e) => upd({ business_type: e.target.value })}>
          <option value="">—</option>
          {BUSINESS_TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
        <label>Phone (WhatsApp)</label>
        <input type="tel" value={f.phone} onInput={(e) => upd({ phone: e.target.value })} placeholder="01x-xxx xxxx" />
        <label>Area</label>
        <input list="areas" value={f.area} onInput={(e) => upd({ area: e.target.value })} />
        <datalist id="areas">{areas.map((a) => <option key={a} value={a} />)}</datalist>
        <label>Route (optional)</label>
        <select value={f.route} onChange={(e) => upd({ route: e.target.value })}>
          <option value="">— not on a route —</option>
          {routes.map((r) => <option key={r}>{r}</option>)}
        </select>
        <label>Price</label>
        <div class="row">
          <button type="button" class={`btn small ${f.tier === 'consign' ? 'primary' : ''}`} onClick={() => upd({ tier: 'consign' })}>Consignment price</button>
          <button type="button" class={`btn small ${f.tier === 'cash' ? 'primary' : ''}`} onClick={() => upd({ tier: 'cash' })}>Cash price</button>
        </div>
        <label>Location</label>
        <p class="hint" data-testid="newgps">
          {gps === 'busy' || gps === null ? '📍 Getting location…'
            : gps === 'none' ? '📍 Location not available'
              : `📍 ${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)} (saved as the shop's map link)`}
          {' '}{gps !== 'busy' && <button type="button" class="link" onClick={getGps}>Try again</button>}
        </p>
        <label>Notes (owner / contact person, opening hours…)</label>
        <textarea rows="2" value={f.notes} onInput={(e) => upd({ notes: e.target.value })} />
      </section>
      {msg && <p class="err">{msg}</p>}
      <button class="btn primary wide" disabled={saving} onClick={save}>{saving ? 'Saving…' : '✅ Add customer'}</button>
    </div>
  );
}

/** Inside the customer card: ask HQ to close the account. onSent(): refresh the card. */
export function CloseRequest({ cfg, d, onSent }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (!open) return <button class="link danger" onClick={() => setOpen(true)}>🔒 Request to close this account</button>;

  async function send() {
    if (!reason) return setMsg('Choose a reason.');
    setBusy(true); setMsg('');
    try {
      const doc = { ...baseDoc(cfg, d, 'CLQ'), remarks: [reason, note.trim()].filter(Boolean).join(': ') };
      await saveDoc(cfg, doc, d.id);
      await db.debtors.update(d.id, { status: 'Close requested' });
      onSent();
    } catch (e) { setMsg('Save failed: ' + e.message); setBusy(false); }
  }
  return (
    <section class="card closereq">
      <h3>Close this account?</h3>
      <p class="hint">HQ approves it first. After approval, collect the stock and display material here.</p>
      <label>Reason</label>
      <select value={reason} onChange={(e) => setReason(e.target.value)}>
        <option value="">—</option>
        {CLOSE_REASONS.map((r) => <option key={r}>{r}</option>)}
      </select>
      <label>Note</label>
      <textarea rows="2" value={note} onInput={(e) => setNote(e.target.value)} />
      {msg && <p class="err">{msg}</p>}
      <div class="row">
        <button class="btn primary" disabled={busy} onClick={send}>Send request to HQ</button>
        <button class="btn" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </section>
  );
}

/** Collect everything from a shop whose closing HQ approved. onBack(): leave. */
export function Closing({ cfg, master, code, onBack }) {
  const d = master.debtors.find((x) => x.code === code);
  const stock = (d && d.stock) || {};
  const shelfItems = master.items.filter((i) => stock[i.code] > 0);
  const [qty, setQty] = useState(() => Object.fromEntries(shelfItems.map((i) => [i.code, stock[i.code]])));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState(null);
  const gps = useRef(null);
  useEffect(() => { locate().then((g) => { gps.current = g; }); }, []);

  if (!d) return <section class="card"><p>Customer not found.</p></section>;
  if (d.status !== 'Close approved' && !done) {
    return <section class="card"><p>HQ has not approved closing {d.name} yet. Download the data again after HQ approves.</p></section>;
  }

  const posm = (i) => i.kind === 'posm';
  const lines = shelfItems.filter((i) => qty[i.code] > 0).map((i) => ({
    item_code: i.code, item_name: i.name, qty: qty[i.code], unit_price: i.price_consign,
    amount: round2(qty[i.code] * i.price_consign), expiry_date: (d.exp || {})[i.code] || '',
    line_type: posm(i) ? 'POSM_RETURN' : 'RETURN',
  }));
  const t = totals(lines);

  async function save() {
    if (!confirm(`Close ${d.name}? Everything on the shelf goes back to zero and the account is closed.`)) return;
    if (cfg.printMethod === 'ble') { try { await connectPrinter(); } catch { /* reported when printing */ } }
    setBusy(true); setMsg('');
    try {
      const g = gps.current;
      const doc = { ...baseDoc(cfg, d, 'CLS'), remarks: note.trim(), lines, total_qty: t.qty, total_amount: t.amount,
        gps_lat: g ? g.lat : null, gps_lng: g ? g.lng : null, price_tier: 'consign' };
      const saved = await saveDoc(cfg, doc, d.id);
      await db.debtors.update(d.id, { status: 'Closed', stock: {}, exp: {} });
      setDone(saved);
      printDoc(cfg, saved, master.settings).catch((e) => setMsg('Print failed: ' + e.message));
    } catch (e) { setMsg('Save failed: ' + e.message); } finally { setBusy(false); }
  }

  if (done) {
    return (
      <section class="card done">
        <h2>🔒 Account closed</h2>
        <p class="docno">{docNumber(done)}</p>
        <p>{d.name} · {t.qty} packs collected · RM {rm(t.amount)}</p>
        {done.status === 'synced' ? <p class="ok">Sent to office.</p>
          : <p class="warn">Not sent yet (no internet). It will be sent automatically.</p>}
        {msg && <p class="err">{msg}</p>}
        <div class="row">
          <button class="btn" onClick={() => printDoc(cfg, done, master.settings).catch((e) => setMsg('Print failed: ' + e.message))}>🖨️ Reprint</button>
          <button class="btn primary" onClick={onBack}>Done</button>
        </div>
      </section>
    );
  }

  return (
    <div class="account">
      <section class="card">
        <h3>Close account: collect stock</h3>
        <b>{d.name}</b>
        <p class="hint">HQ approved closing. Count what you take back. Anything the shop sold since the last
          statement must be paid: make a Cash Sale for it first.</p>
        {shelfItems.filter((i) => !posm(i)).map((i) => (
          <div class="line" key={i.code}>
            <div class="lname"><b>{i.name}<small class="shelf"> · on shelf {stock[i.code]}</small></b><span>RM {rm(i.price_consign)}</span></div>
            <div class="lctl posm"><Stepper value={qty[i.code] || 0} onChange={(v) => setQty((o) => ({ ...o, [i.code]: v }))} />
              <span class="amt">{qty[i.code] ? rm(round2(qty[i.code] * i.price_consign)) : ''}</span></div>
          </div>
        ))}
        {!shelfItems.some((i) => !posm(i)) && <p class="hint">No stock recorded on the shelf.</p>}
      </section>
      {shelfItems.some(posm) && (
        <section class="card">
          <h3>Display material returned</h3>
          {shelfItems.filter(posm).map((i) => (
            <div class="line" key={i.code}>
              <div class="lname"><b>{i.name}<small class="shelf"> · lent {stock[i.code]}</small></b><span>RM {rm(i.price_consign)}</span></div>
              <div class="lctl posm"><Stepper value={qty[i.code] || 0} onChange={(v) => setQty((o) => ({ ...o, [i.code]: v }))} /></div>
            </div>
          ))}
        </section>
      )}
      <section class="card">
        <label>Note</label>
        <textarea rows="2" value={note} onInput={(e) => setNote(e.target.value)} placeholder="e.g. 2 packs damaged, rack missing" />
      </section>
      {msg && <p class="err">{msg}</p>}
      <button class="btn primary wide" disabled={busy} onClick={save}>
        {busy ? 'Saving…' : `🔒 Close account · ${t.qty} packs · RM ${rm(t.amount)}`}
      </button>
    </div>
  );
}
