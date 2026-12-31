// Check-in at a shop: the result of the visit (sold / shop closed / no sales), an
// optional photo (shrunk on the phone), the GPS location and a note (catatan).
// Saved like a document (works offline) and counts as a visit on the Route tab.
import { useEffect, useRef, useState } from 'preact/hooks';
import { VISIT_RESULTS, docNumber, saveDoc, tempNo, uuid } from '../docs.js';
import { compressPhoto, photoKb } from '../photo.js';
import { startDraftFor } from './newdoc.jsx';

const round6 = (n) => Math.round(n * 1e6) / 1e6;

/** code: the customer. onBack(): leave. onVisit(): a document was started (go to New). */
export function CheckIn({ cfg, master, code, onBack, onVisit }) {
  const d = master.debtors.find((x) => x.code === code);
  const [result, setResult] = useState('');
  const [photo, setPhoto] = useState('');
  const [note, setNote] = useState('');
  const [gps, setGps] = useState(null);       // { lat, lng, acc } | 'none'
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState(null);
  const gpsRef = useRef(null);

  useEffect(() => {
    if (!navigator.geolocation) { setGps('none'); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => { const g = { lat: round6(p.coords.latitude), lng: round6(p.coords.longitude), acc: Math.round(p.coords.accuracy) }; gpsRef.current = g; setGps(g); },
      () => setGps('none'), { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  }, []);

  if (!d) return <section class="card"><p>Customer not found. Refresh the data in Settings.</p></section>;

  async function takePhoto(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setBusy('photo'); setMsg('');
    try { setPhoto(await compressPhoto(file)); } catch (err) { setMsg(err.message); } finally { setBusy(''); }
  }

  async function save() {
    if (!result) return setMsg('Choose the result of the visit.');
    setBusy('save'); setMsg('');
    // Give the GPS a few more seconds if it has not answered yet.
    for (let i = 0; i < 10 && !gpsRef.current && gps !== 'none'; i++) await new Promise((r) => setTimeout(r, 500));
    try {
      const now = new Date(), g = gpsRef.current;
      const doc = {
        uuid: uuid(), doc_type: 'VISIT', temp_no: tempNo(cfg.initial, now), datetime: now.toISOString(),
        agent: cfg.agent, debtor_code: d.code, debtor_name: d.name, shop_name: d.shop || '',
        remarks: note.trim(), gps_lat: g ? g.lat : null, gps_lng: g ? g.lng : null, printed: 0,
        price_tier: '', lines: [], total_qty: 0, total_amount: 0, visit_result: result, photo_data: photo,
      };
      setDone(await saveDoc(cfg, doc, d.id));
    } catch (err) {
      setMsg('Save failed: ' + err.message);
    } finally { setBusy(''); }
  }

  const start = (type) => { if (startDraftFor(d, type)) onVisit(); };

  if (done) {
    return (
      <section class="card done">
        <h2>✅ Checked in</h2>
        <p class="docno">{docNumber(done)}</p>
        <p>{d.name} · {VISIT_RESULTS[done.visit_result]}</p>
        {done.status === 'synced'
          ? <p class="ok">Sent to office{photo ? ' (photo saved)' : ''}.</p>
          : <p class="warn">Not sent yet (no internet{photo ? ' or the photo is still uploading' : ''}). It will be sent automatically.</p>}
        <div class="row">
          {done.visit_result === 'sold' && <button class="btn primary" onClick={() => start('CON')}>📦 Statement</button>}
          {done.visit_result === 'sold' && <button class="btn primary cs" onClick={() => start('CS')}>💵 Cash Sale</button>}
          <button class="btn" onClick={onBack}>Done</button>
        </div>
      </section>
    );
  }

  return (
    <div class="checkin">
      <section class="card">
        <h3 style="margin-bottom:2px">Check in</h3>
        <b>{d.name}</b>
        {d.shop && d.shop !== d.name && <div>{d.shop}</div>}
        <div class="hint">{d.code}{d.area ? ` · ${d.area}` : ''}</div>
      </section>

      <section class="card">
        <label>Result of the visit</label>
        <div class="results">
          {Object.entries(VISIT_RESULTS).map(([k, label]) => (
            <button type="button" key={k} class={`btn ${result === k ? 'primary' : ''}`} onClick={() => setResult(k)}>{label}</button>
          ))}
        </div>

        <label>Photo (optional)</label>
        {photo ? (
          <div class="photo">
            <img src={photo} alt="Check-in photo" />
            <div class="row between">
              <small class="hint">{photoKb(photo)} KB</small>
              <button type="button" class="link danger" onClick={() => setPhoto('')}>Remove</button>
            </div>
          </div>
        ) : (
          <label class="btn small photobtn">
            {busy === 'photo' ? 'Preparing…' : '📷 Take photo'}
            <input type="file" accept="image/*" capture="environment" hidden onChange={takePhoto} />
          </label>
        )}

        <label>Location</label>
        <p class="hint" data-testid="gps">
          {gps === null ? '📍 Getting location…'
            : gps === 'none' ? '📍 Location not available (turn on GPS / allow location for this app)'
              : `📍 ${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)} (±${gps.acc} m)`}
        </p>

        <label>Note (catatan)</label>
        <textarea rows="3" value={note} placeholder="e.g. owner away, come back Thursday" onInput={(e) => setNote(e.target.value)} />
      </section>

      {msg && <p class="err">{msg}</p>}
      <button class="btn primary wide" disabled={busy !== ''} onClick={save}>
        {busy === 'save' ? 'Saving…' : '✅ Save check-in'}
      </button>
    </div>
  );
}
