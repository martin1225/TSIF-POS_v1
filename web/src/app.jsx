import { useEffect, useState } from 'preact/hooks';
import { getConfig, isConfigured } from './config.js';
import { loadMaster } from './master.js';
import { startAutoSync, onSyncChange, pendingCount } from './sync.js';
import { pruneOld } from './docs.js';
import { onUpdateReady } from './pwa.js';
import { Setup } from './screens/setup.jsx';
import { NewDoc } from './screens/newdoc.jsx';
import { History } from './screens/history.jsx';
import { RoutePlan } from './screens/route.jsx';

export function App() {
  const [cfg, setCfg] = useState(getConfig);
  const [master, setMaster] = useState(null);
  const [tab, setTab] = useState('new');
  const [newKey, setNewKey] = useState(0); // remounts New when a visit is started from Route
  const [pending, setPending] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    onUpdateReady(() => setUpdateReady(true));
    loadMaster().then(setMaster);
    pruneOld();
    startAutoSync(getConfig);
    const refresh = () => pendingCount().then(setPending);
    refresh();
    const off = onSyncChange(refresh);
    const net = () => setOnline(navigator.onLine);
    window.addEventListener('online', net);
    window.addEventListener('offline', net);
    return () => { off(); window.removeEventListener('online', net); window.removeEventListener('offline', net); };
  }, []);

  if (!master) return <div class="center">Loading…</div>;

  const ready = isConfigured(cfg) && master.items.length > 0;
  const current = ready ? tab : 'setup';
  const props = { cfg, setCfg, master, setMaster };

  return (
    <div class="app">
      <header class="top">
        <div>
          <b>TSI Sales</b>
          <small>{cfg.agent || 'Not set up'}</small>
        </div>
        <div class={`net ${online ? 'on' : 'off'}`} onClick={() => setTab('history')}>
          {online ? 'Online' : 'Offline'}
          {pending > 0 && <span class="badge">{pending} not sent</span>}
        </div>
      </header>
      {updateReady && (
        <button class="updatebar" onClick={() => window.location.reload()}>
          🔄 New version ready. Tap here to update.
        </button>
      )}

      <main>
        {current === 'new' && <NewDoc key={newKey} {...props} />}
        {current === 'route' && <RoutePlan {...props} onVisit={() => { setNewKey((k) => k + 1); setTab('new'); }} />}
        {current === 'history' && <History {...props} />}
        {current === 'setup' && <Setup {...props} onDone={() => setTab('new')} />}
      </main>

      {ready && (
        <nav class="tabs">
          <button class={current === 'new' ? 'on' : ''} onClick={() => setTab('new')}>➕ New</button>
          <button class={current === 'route' ? 'on' : ''} onClick={() => { loadMaster().then(setMaster); setTab('route'); }}>🗺️ Route</button>
          <button class={current === 'history' ? 'on' : ''} onClick={() => setTab('history')}>📄 History</button>
          <button class={current === 'setup' ? 'on' : ''} onClick={() => setTab('setup')}>⚙️ Settings</button>
        </nav>
      )}
    </div>
  );
}
