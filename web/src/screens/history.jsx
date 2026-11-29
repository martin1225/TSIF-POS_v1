// Documents made on this phone: today (or the last 7 days), sync status, reprint.
import { useEffect, useState } from 'preact/hooks';
import { db } from '../db.js';
import { onSyncChange, syncNow } from '../sync.js';
import { DOC_LABELS, docNumber, fmtDateTime, rm } from '../docs.js';
import { printDoc } from '../print/index.js';

const STATUS = { pending: ['Not sent', 'warn'], synced: ['Sent', 'ok'], error: ['Error', 'err'] };

function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }

export function History({ cfg, master }) {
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
          <button class="btn small" disabled={busy} onClick={sendNow}>{busy ? 'Sending…' : `⟳ Send (${pending})`}</button>
        </div>
        <p class="hint">{docs.length} documents · Cash RM {rm(sum('CS'))} · Consignment RM {rm(sum('CN'))}</p>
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
              <span>{d.total_qty} unit · RM {rm(d.total_amount)}</span>
              {d.doc_no && d.temp_no && <small>temp: {d.temp_no}</small>}
            </div>
            {d.error && <p class="err">{d.error}</p>}
            <div class="row">
              <button class="btn small" onClick={() => printDoc(cfg, d, master.settings).catch((e) => setMsg('Print failed: ' + e.message))}>🖨️ Reprint</button>
              {d.status === 'error' && <button class="btn small" onClick={() => retry(d)}>Retry sending</button>}
            </div>
          </section>
        );
      })}
      {!docs.length && <p class="center">No documents.</p>}
    </div>
  );
}
