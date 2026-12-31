// History has two views:
//   This phone   – documents made on this phone (kept 60 days), sync status, reprint.
//   All records  – every transaction in the Google Sheet (all agents), read live from
//                  the server: app documents (Docs + DocLines) and the older visits
//                  recorded with the Google Form. Needs internet.
import { useEffect, useState } from 'preact/hooks';
import { useBack } from '../back.js';
import { DateField } from '../components/date-field.jsx';
import { db } from '../db.js';
import { apiGet } from '../api.js';
import { onSyncChange, syncNow } from '../sync.js';
import { DOC_LABELS, PRINTABLE, VISIT_RESULTS, docNumber, fmtDateTime, rm } from '../docs.js';
import { printDoc } from '../print/index.js';
import { RecordCard } from '../components/record-card.jsx';

const STATUS = { pending: ['Not sent', 'warn'], synced: ['Sent', 'ok'], error: ['Error', 'err'] };

function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
/** Local date as YYYY-MM-DD, `back` days before today. */
function isoDay(back = 0) {
  const d = new Date(Date.now() - back * 864e5);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function History({ cfg, master }) {
  const [view, setView] = useState('phone');
  useBack(view === 'all', () => setView('phone'));
  return (
    <div>
      <div class="seg" style="margin-bottom:12px">
        <button class={view === 'phone' ? 'on' : ''} onClick={() => setView('phone')}>📱 This phone</button>
        <button class={view === 'all' ? 'on' : ''} onClick={() => setView('all')}>🗂️ All records</button>
      </div>
      {view === 'phone' ? <PhoneDocs cfg={cfg} master={master} /> : <AllRecords cfg={cfg} master={master} />}
    </div>
  );
}

/* ---------------- This phone ---------------- */

function PhoneDocs({ cfg, master }) {
  const [days, setDays] = useState(1);
  const [docs, setDocs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = () => {
    const from = startOfToday() - (days - 1) * 864e5;
    db.docs.where('created_at').aboveOrEqual(from).reverse().sortBy('created_at').then(setDocs);
  };
  useEffect(() => { load(); return onSyncChange(load); }, [days]);

  async function sendNow() {
    setBusy(true); setMsg('');
    try { await syncNow(cfg); setMsg(navigator.onLine ? '' : 'No internet.'); }
    catch (e) { setMsg('Send failed: ' + e.message); }
    finally { setBusy(false); load(); }
  }

  async function retry(doc) {
    await db.docs.update(doc.uuid, { status: 'pending', error: '' });
    sendNow();
  }

  const pending = docs.filter((d) => d.status !== 'synced').length;
  const sum = (type) => docs.filter((d) => d.doc_type === type).reduce((s, d) => s + d.total_amount, 0);

  return (
    <div>
      <section class="card">
        <div class="row">
          <button class={`btn small ${days === 1 ? 'primary' : ''}`} onClick={() => setDays(1)}>Today</button>
          <button class={`btn small ${days === 7 ? 'primary' : ''}`} onClick={() => setDays(7)}>7 days</button>
          <button class={`btn small ${days === 60 ? 'primary' : ''}`} onClick={() => setDays(60)}>All (60 days)</button>
          <button class="btn small" disabled={busy} onClick={sendNow}>{busy ? 'Sending…' : `⟳ Send (${pending})`}</button>
        </div>
        <p class="hint">{docs.length} documents · Cash RM {rm(sum('CS'))} · {docs.filter((d) => d.doc_type !== 'CS').length} consignment</p>
        {msg && <p class="err">{msg}</p>}
      </section>

      {docs.map((d) => {
        const [label, cls] = STATUS[d.status] || ['?', ''];
        return (
          <section class="card doc" key={d.uuid}>
            <div class="row between">
              <b>{docNumber(d)}</b>
              <span class={`chip ${cls}`}>{label}</span>
            </div>
            <div>{DOC_LABELS[d.doc_type]}{d.doc_type === 'CS' && d.price_tier === 'consign' ? ' (consignment price)' : ''} · {fmtDateTime(d.datetime)}</div>
            <div><b>{d.debtor_name}</b></div>
            <div class="row between">
              <span>{d.doc_type === 'VISIT' ? VISIT_RESULTS[d.visit_result] : PRINTABLE[d.doc_type] ? `${d.total_qty} unit · RM ${rm(d.total_amount)}` : d.remarks}</span>
              {d.doc_no && d.temp_no && <small>temp: {d.temp_no}</small>}
            </div>
            {d.error && <p class="err">{d.error}</p>}
            <div class="row">
              {PRINTABLE[d.doc_type] && <button class="btn small" onClick={() => printDoc(cfg, d, master.settings).catch((e) => setMsg('Print failed: ' + e.message))}>🖨️ Reprint</button>}
              {d.status === 'error' && <button class="btn small" onClick={() => retry(d)}>Retry sending</button>}
            </div>
          </section>
        );
      })}
      {!docs.length && <p class="center">No documents.</p>}
    </div>
  );
}

/* ---------------- All records (from the sheet) ---------------- */

const PAST_YEARS = [2, 1, 0].map((i) => new Date().getFullYear() - i);
const RANGES = [['Today', 0], ['7 days', 6], ['30 days', 29]];

function AllRecords({ cfg, master }) {
  const [from, setFrom] = useState(isoDay(6));
  const [to, setTo] = useState(isoDay(0));
  const [agent, setAgent] = useState('');
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null); // { records, truncated }
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(null);

  async function load(over = {}) {
    const p = { from, to, agent, type, q, ...over };
    if (!cfg.url || !cfg.key) { setMsg('Set the connection in Settings first.'); return; }
    if (!navigator.onLine) { setMsg('No internet. All records are read from the Google Sheet, so they need a connection.'); return; }
    setBusy(true); setMsg('');
    try {
      const data = await apiGet(cfg, 'records', 60000, p);
      setRes(data); setOpen(null);
    } catch (e) {
      setMsg(/unknown action/i.test(e.message)
        ? 'The server at this URL runs an older Code.gs. In Apps Script: Deploy → Manage deployments → ✏️ → Version: New version → Deploy. Also check that the URL in Settings is the TSI Sales DB web app.'
        : 'Could not load: ' + e.message);
    } finally { setBusy(false); }
  }
  useEffect(() => { load(); }, []);

  function quick(back) { const f = isoDay(back), t = isoDay(0); setFrom(f); setTo(t); load({ from: f, to: t }); }

  const recs = res ? res.records : [];
  const sum = (t) => recs.filter((r) => r.doc_type === t).reduce((s, r) => s + (r.total_amount || 0), 0);

  return (
    <div>
      <section class="card">
        <div class="row">
          {RANGES.map(([label, back]) => (
            <button key={label} class={`btn small ${from === isoDay(back) && to === isoDay(0) ? 'primary' : ''}`} onClick={() => quick(back)}>{label}</button>
          ))}
        </div>
        <div class="row">
          <div class="grow"><label>From</label><DateField value={from} onChange={setFrom} years={PAST_YEARS} title="From" /></div>
          <div class="grow"><label>To</label><DateField value={to} onChange={setTo} years={PAST_YEARS} title="To" /></div>
        </div>
        <div class="row">
          <select aria-label="Agent" value={agent} onChange={(e) => setAgent(e.currentTarget.value)}>
            <option value="">All agents</option>
            {master.agents.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
          </select>
          <select aria-label="Type" value={type} onChange={(e) => setType(e.currentTarget.value)}>
            <option value="">All types</option>
            <option value="CS">Cash Sale</option>
            <option value="CON">Consignment Statement</option>
            <option value="CRN">Credit Note</option>
            <option value="VISIT">Check-in</option>
            <option value="NEW">New account</option>
            <option value="CLQ">Close request</option>
            <option value="CLS">Account closing</option>
            <option value="CN">Consignment Note (old)</option>
            <option value="FORM">Google Form visit</option>
          </select>
        </div>
        <input type="search" placeholder="Customer, shop or document no." value={q}
          onInput={(e) => setQ(e.currentTarget.value)} onKeyDown={(e) => e.key === 'Enter' && load()} />
        <button class="btn primary" style="margin-top:8px;width:100%" disabled={busy} onClick={() => load()}>{busy ? 'Loading…' : '🔍 Show records'}</button>
        {res && (
          <p class="hint" data-testid="records-summary">
            {recs.length} records · Cash RM {rm(sum('CS'))} · {recs.filter((r) => r.doc_type === 'CON' || r.doc_type === 'CN').length} consignment
            {res.truncated && ' · showing the newest 500 only, narrow the dates'}
          </p>
        )}
        {msg && <p class="err">{msg}</p>}
      </section>

      {recs.map((r) => (
        <RecordCard key={r.id} r={r} open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)}
          cfg={cfg} settings={master.settings} onMsg={setMsg} />
      ))}
      {res && !recs.length && <p class="center">No records.</p>}
    </div>
  );
}
