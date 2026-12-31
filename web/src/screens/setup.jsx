// Settings: server URL + API key, agent, printer. First run lands here.
import { useState } from 'preact/hooks';
import { PRINT_METHODS, saveConfig } from '../config.js';
import { refreshMaster } from '../master.js';
import { fmtDateTime } from '../docs.js';
import { buildReceipts, printDoc } from '../print/index.js';
import { receiptHtml } from '../print/html.js';
import { connect, bleConnected, bleName, bleSupported } from '../print/ble.js';
import { sampleDoc } from '../print/sample.js';
import { BUILD } from '../pwa.js';

export function Setup({ cfg, setCfg, master, setMaster, onDone }) {
  const [c, setC] = useState(cfg);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [pmsg, setPmsg] = useState('');
  const [preview, setPreview] = useState(false);
  const upd = (patch) => setC((old) => ({ ...old, ...patch }));

  async function download() {
    setBusy(true); setMsg('');
    try {
      const conn = { url: c.url.trim(), key: c.key.trim() };
      const m = await refreshMaster({ ...c, ...conn });
      setMaster(m);
      // The download worked, so this URL + key are right: save them (and the rest of the form)
      // now, so History / sending use them even if "Save settings" is not pressed.
      const agent = m.agents.find((a) => a.name === c.agent);
      const next = { ...c, ...conn, initial: agent?.initial || c.agent?.[0] || cfg.initial || 'X' };
      saveConfig(next);
      setCfg(next);
      const nPosm = m.items.filter((i) => i.kind === 'posm').length;
      setMsg(`✅ ${m.debtors.length} customers, ${m.items.length - nPosm} items${nPosm ? ` (+ ${nPosm} POSM)` : ''} downloaded from ${m.server}. Settings saved.`);
    } catch (e) {
      setMsg('❌ ' + e.message);
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const agent = master.agents.find((a) => a.name === c.agent);
    const next = { ...c, url: c.url.trim(), key: c.key.trim(), initial: agent?.initial || c.agent?.[0] || 'X' };
    if (!next.url || !next.key) return setMsg('Enter the URL and API key.');
    if (!master.items.length) return setMsg('Press "Download data" first.');
    if (!next.agent) return setMsg('Choose the agent name.');
    saveConfig(next);
    setCfg(next);
    onDone();
  }

  return (
    <div>
      <section class="card">
        <h3>Connection</h3>
        <label>Apps Script URL (…/exec)</label>
        <input value={c.url || ''} placeholder="https://script.google.com/macros/s/…/exec" onInput={(e) => upd({ url: e.target.value })} />
        <label>API key</label>
        <input value={c.key || ''} onInput={(e) => upd({ key: e.target.value })} autoComplete="off" />
        <button class="btn" disabled={busy || !c.url || !c.key} onClick={download}>
          {busy ? 'Downloading…' : '⟳ Download / refresh data'}
        </button>
        <p class="hint">
          {master.at ? `Last downloaded: ${fmtDateTime(master.at)} · ${master.debtors.length} customers` : 'No data yet.'}
        </p>
        {msg && <p>{msg}</p>}
      </section>

      <section class="card">
        <h3>Agent</h3>
        <select value={c.agent || ''} onChange={(e) => upd({ agent: e.target.value })}>
          <option value="">— Choose —</option>
          {master.agents.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
        </select>
      </section>

      <section class="card">
        <h3>Printer</h3>
        {Object.entries(PRINT_METHODS).map(([k, label]) => (
          <label class="radio" key={k}>
            <input type="radio" name="pm" checked={c.printMethod === k} onChange={() => upd({ printMethod: k })} /> {label}
          </label>
        ))}
        {c.printMethod === 'ble' && !bleSupported() && <p class="err">This browser has no Web Bluetooth. Use Chrome on Android.</p>}
        {c.printMethod === 'rawbt' && <p class="hint">Install the RawBT app from the Play Store and choose the printer inside it.</p>}
        <label class="radio">
          <input type="checkbox" checked={c.copies === 2} onChange={(e) => upd({ copies: e.target.checked ? 2 : 1 })} />
          Print 2 copies (customer + office)
        </label>
      </section>

      <section class="card">
        <h3>Printer test</h3>
        <div class="row">
          {c.printMethod === 'ble' && (
            <button class="btn small" onClick={() => connect().then(() => setPmsg('✅ Connected: ' + bleName())).catch((e) => setPmsg('❌ ' + e.message))}>
              🔗 {bleConnected() ? 'Connected' : 'Connect printer'}
            </button>
          )}
          <button class="btn small" onClick={() => printDoc(c, sampleDoc(c.agent), master.settings).then(() => setPmsg('✅ Sent to printer.')).catch((e) => setPmsg('❌ ' + e.message))}>
            🖨️ Print test receipt
          </button>
          <button class="btn small" onClick={() => setPreview(!preview)}>👁️ Preview</button>
        </div>
        {pmsg && <p>{pmsg}</p>}
        {preview && <div class="preview" dangerouslySetInnerHTML={{ __html: receiptHtml(buildReceipts(sampleDoc(c.agent), master.settings, c.copies)) }} />}
      </section>

      <button class="btn primary wide" onClick={save}>Save settings</button>
      <p class="hint center-text">App version: {BUILD}{master.server ? ` · Server: ${master.server}` : ''}</p>
    </div>
  );
}
