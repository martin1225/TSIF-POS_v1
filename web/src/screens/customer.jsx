// Customers tab: find a customer, then their card:
//   - what is on their shelf now (stock, expiry, value) and the POSM lent to them,
//   - contact, map, last visit,
//   - buttons to start a Consignment Statement or a Cash Sale,
//   - every document for them (from the sheet, plus this phone's not-yet-sent ones), with reprint.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { DebtorPicker } from '../components/debtor-picker.jsx';
import { RecordCard } from '../components/record-card.jsx';
import { apiGet } from '../api.js';
import { db } from '../db.js';
import { fmtDate, rm, round2 } from '../docs.js';
import { agoText, daysSince, mapUrl } from '../routes.js';
import { startDraftFor } from './newdoc.jsx';
import { CloseRequest } from './account.jsx';

const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const SOON_DAYS = 30; // expiry within this many days is shown in orange

/** code: the customer shown ('' = search). onOpen(code), onVisit() after a draft is started. */
export function Customers({ cfg, master, code, onOpen, onVisit, onCheckIn, onNew, onClosing, onChanged, onExpiring }) {
  const debtor = master.debtors.find((d) => d.code === code);
  if (!debtor) {
    return (
      <section class="card">
        <h3>Customers</h3>
        <p class="hint">Search a customer to see what is on their shelf and all their documents.</p>
        <DebtorPicker debtors={master.debtors} value={null} onChange={(d) => d && onOpen(d.code)} />
        <div class="row" style="margin-top:12px">
          <button class="btn" onClick={onNew}>➕ New customer</button>
          <button class="btn" onClick={onExpiring}>⏰ Expiring soon</button>
        </div>
      </section>
    );
  }
  return <Card key={code} cfg={cfg} master={master} d={debtor} onVisit={onVisit} onCheckIn={onCheckIn}
    onClosing={onClosing} onChanged={onChanged} />;
}

function Card({ cfg, master, d, onVisit, onCheckIn, onClosing, onChanged }) {
  const today = todayIso();
  const [recs, setRecs] = useState(null);   // from the sheet; null = loading / not loaded
  const [local, setLocal] = useState([]);   // this phone's documents for this customer
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(null);

  useEffect(() => {
    db.docs.filter((x) => x.debtor_code === d.code).toArray().then(setLocal).catch(() => setLocal([]));
    if (!navigator.onLine) { setMsg('No internet: showing this phone\'s documents only.'); return; }
    apiGet(cfg, 'records', 60000, { customer: d.code, from: '2000-01-01', to: today })
      // Filtered here too: a server with an older Code.gs ignores `customer`.
      .then((r) => setRecs(r.records.filter((x) => x.debtor_code === d.code)))
      .catch((e) => setMsg('Could not load the documents: ' + e.message));
  }, [d.code]);

  // Shelf: products and POSM with something there, in the Items order.
  const stock = d.stock || {};
  const shelf = master.items.filter((i) => i.kind !== 'posm' && stock[i.code] > 0);
  const posm = master.items.filter((i) => i.kind === 'posm' && stock[i.code] > 0);
  const qty = shelf.reduce((n, i) => n + stock[i.code], 0);
  const value = round2(shelf.reduce((n, i) => n + stock[i.code] * i.price_consign, 0));
  const posmValue = round2(posm.reduce((n, i) => n + stock[i.code] * i.price_consign, 0));

  // Sheet records + this phone's documents the sheet doesn't have yet, newest first.
  const docs = useMemo(() => {
    const have = new Set((recs || []).map((r) => r.id));
    const mine = local.filter((x) => !have.has(x.uuid)).map((x) => ({
      ...x, id: x.uuid, source: 'app', pending: x.status !== 'synced',
    }));
    return [...mine, ...(recs || [])].sort((a, b) => (a.datetime < b.datetime ? 1 : -1));
  }, [recs, local]);

  const days = daysSince(d.last_visit, today);
  const phone = (d.phone || '').replace(/[^\d+]/g, '');
  const wa = phone.replace(/^\+/, '').replace(/^0/, '60');
  const start = (type) => { if (startDraftFor(d, type)) onVisit(); };

  return (
    <div class="custcard">
      <section class="card">
        <h3 style="margin-bottom:2px">{d.name}</h3>
        {d.shop && d.shop !== d.name && <div>{d.shop}</div>}
        <div class="hint">{[d.code, d.area].filter(Boolean).join(' · ')}</div>
        {d.isNew && <div class="hint">New customer: the office gives it a customer code once sent.</div>}
        <div class="hint">Last visit: {agoText(days)}{d.last_visit ? ` (${fmtDate(d.last_visit)})` : ''}</div>
        <div class="row">
          <a class="btn small" href={mapUrl(d)} target="_blank" rel="noopener">📍 Map</a>
          {phone && <a class="btn small" href={`tel:${phone}`}>📞 Call</a>}
          {phone && <a class="btn small" href={`https://wa.me/${wa}`} target="_blank" rel="noopener">💬 WhatsApp</a>}
        </div>
        <div class="row">
          <button class="btn small primary" onClick={() => start('CON')}>📦 Statement</button>
          <button class="btn small primary cs" onClick={() => start('CS')}>💵 Cash Sale</button>
          <button class="btn small" onClick={() => onCheckIn(d.code)}>✅ Check in</button>
        </div>
      </section>

      {d.status === 'Close requested' && (
        <section class="card banner warn">🔒 Closing requested: waiting for HQ approval.</section>
      )}
      {d.status === 'Close approved' && (
        <section class="card banner err">
          <b>🔒 HQ approved closing this account.</b>
          <p class="hint">Collect the stock and display material and print the closing slip.</p>
          <button class="btn primary" onClick={() => onClosing(d.code)}>Collect stock &amp; close account</button>
        </section>
      )}

      <section class="card">
        <h3>On the shelf now</h3>
        {shelf.length ? (
          <>
            {shelf.map((i) => {
              const e = (d.exp || {})[i.code] || '';
              const left = e ? daysSince(today, e) : null; // days until expiry
              return (
                <div class="row between shelfrow" key={i.code}>
                  <span>{i.name}
                    {e && <small class={left < 0 ? 'err' : left <= SOON_DAYS ? 'warn' : 'hint'}> · exp {fmtDate(e)}{left < 0 ? ' (expired)' : ''}</small>}
                  </span>
                  <b>{stock[i.code]}</b>
                </div>
              );
            })}
            <div class="row between total"><span>{qty} packs · stock value</span><b>RM {rm(value)}</b></div>
          </>
        ) : <p class="hint">Nothing on the shelf recorded.</p>}
        {posm.length > 0 && (
          <>
            <h4>Display material (on loan)</h4>
            {posm.map((i) => (
              <div class="row between shelfrow" key={i.code}><span>{i.name}</span><b>{stock[i.code]}</b></div>
            ))}
            <div class="row between total"><span>POSM value</span><b>RM {rm(posmValue)}</b></div>
          </>
        )}
        <p class="hint">From the last Consignment Statement (as of the last data download).</p>
      </section>

      <h3 class="section">Documents{recs ? ` (${docs.length})` : ''}</h3>
      {msg && <p class="err">{msg}</p>}
      {!recs && !msg && <p class="center">Loading…</p>}
      {docs.map((r) => (
        <div key={r.id}>
          {r.pending && <small class="warn">Not sent yet (on this phone)</small>}
          <RecordCard r={r} open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)}
            cfg={cfg} settings={master.settings} onMsg={setMsg} showCustomer={false} />
        </div>
      ))}
      {recs && !docs.length && <p class="center">No documents yet.</p>}
      {!d.status && !d.isNew && <div class="center" style="margin:16px 0"><CloseRequest cfg={cfg} d={d} onSent={onChanged} /></div>}
    </div>
  );
}
