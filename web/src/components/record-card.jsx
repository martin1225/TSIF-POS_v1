// One transaction from the sheet (All records, customer card): tap to see its lines;
// app documents can be reprinted.
import { DOC_LABELS, PRINTABLE, VISIT_RESULTS, fmtDate, fmtDateTime, rm } from '../docs.js';
import { printDoc } from '../print/index.js';

const LINE_LABEL = { RETURN_EXPIRED: 'expired returned', POSM: 'POSM', SHELF: 'on shelf', RETURN: 'collected', POSM_RETURN: 'POSM returned' };

export function RecordCard({ r, open, onToggle, cfg, settings, onMsg, showCustomer = true }) {
  const statement = r.doc_type === 'CON';
  const visit = r.doc_type === 'VISIT';
  const account = r.doc_type === 'NEW' || r.doc_type === 'CLQ'; // no lines: just the note
  return (
    <section class="card doc record" onClick={onToggle}>
      <div class="row between">
        <b>{r.source === 'app' ? r.doc_no || r.temp_no : 'Google Form'}</b>
        <span class={`chip ${r.doc_type === 'CS' ? 'ok' : r.doc_type === 'CRN' ? 'err' : r.doc_type === 'CN' || statement ? 'warn' : visit ? 'info' : ''}`}>
          {r.doc_type === 'FORM' ? 'Form visit' : DOC_LABELS[r.doc_type]}
        </span>
      </div>
      <div>{fmtDateTime(r.datetime)} · {r.agent}</div>
      {showCustomer && <div><b>{r.debtor_name}</b>{r.shop_name && r.shop_name !== r.debtor_name ? ` · ${r.shop_name}` : ''}</div>}
      <div class="row between">
        {account ? <span>{r.remarks || ''}</span> : visit ? <span>{VISIT_RESULTS[r.visit_result] || r.visit_result}{r.photo || r.photo_data ? ' · 📷' : ''}{r.remarks ? ` · ${r.remarks}` : ''}</span> : (
          <span>{r.total_qty} {statement ? 'on shelf' : `unit${r.total_qty === 1 ? '' : 's'}`}
            {r.total_amount != null ? ` · RM ${rm(r.total_amount)}` : ''}
            {r.doc_type === 'CS' && r.price_tier === 'consign' ? ' (consignment price)' : ''}</span>
        )}
        <small>{open ? '▲' : '▼'}</small>
      </div>
      {open && (
        <div class="lines" onClick={(e) => e.stopPropagation()}>
          {r.lines.map((l, i) => (
            <div class="row between" key={i}>
              <span>{l.item_name}{LINE_LABEL[l.line_type] && !(statement && l.line_type === 'SHELF') ? ` (${LINE_LABEL[l.line_type]})` : ''}
                {l.expiry_date ? <small> · exp {fmtDate(l.expiry_date)}</small> : ''}</span>
              <span>{l.qty}{l.line_type !== 'FORM' ? ` × ${rm(l.unit_price)} = ${rm(l.amount ?? l.qty * l.unit_price)}` : ''}</span>
            </div>
          ))}
          {!r.lines.length && !visit && !account && <small>No item lines.</small>}
          {r.reason && <p class="hint">Reason: {r.reason}{r.ref_doc ? ` · original sale ${r.ref_doc}` : ''}</p>}
          {r.remarks && <p class="hint">{visit ? 'Note' : 'Remarks'}: {r.remarks}</p>}
          {visit && r.photo_data && <img class="recphoto" src={r.photo_data} alt="Check-in photo" />}
          {visit && r.photo && <a class="btn small" href={r.photo} target="_blank" rel="noopener">📷 Open photo (Drive)</a>}
          {visit && r.gps_lat != null && r.gps_lat !== '' && (
            <a class="btn small" href={`https://www.google.com/maps/search/?api=1&query=${r.gps_lat},${r.gps_lng}`} target="_blank" rel="noopener">📍 Where</a>
          )}
          {r.source === 'app' && PRINTABLE[r.doc_type] && (
            <button class="btn small" onClick={() => printDoc(cfg, r, settings).catch((e) => onMsg('Print failed: ' + e.message))}>🖨️ Reprint</button>
          )}
        </div>
      )}
    </section>
  );
}
