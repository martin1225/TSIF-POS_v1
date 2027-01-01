import { useEffect, useState } from 'preact/hooks';
import { getConfig, isConfigured } from './config.js';
import { loadMaster } from './master.js';
import { startAutoSync, onSyncChange, pendingCount } from './sync.js';
import { pruneOld } from './docs.js';
import { onUpdateReady } from './pwa.js';
import { Setup } from './screens/setup.jsx';
import { NewDoc } from './screens/newdoc.jsx';
import { History } from './screens/history.jsx';
import { RoutePlan, savedRoute, saveRoute } from './screens/route.jsx';
import { Customers } from './screens/customer.jsx';
import { CheckIn } from './screens/checkin.jsx';
import { NewAccount, Closing } from './screens/account.jsx';
import { Expiring } from './screens/expiring.jsx';
import { useBack } from './back.js';

export function App() {
  const [cfg, setCfg] = useState(getConfig);
  const [master, setMaster] = useState(null);
  // Screens visited, so Back returns to the previous one: ['new'], ['new', 'route', 'route:KB 2', 'new'], …
  // ('route:NAME' = that route's shop list, 'customers:C0001' = that customer's card.)
  const [tabs, setTabs] = useState(['new']);
  const top = tabs[tabs.length - 1];
  const tab = top.split(':')[0];
  const routeName = top.startsWith('route:') ? top.slice(6) : '';
  const custCode = top.startsWith('customers:') ? top.slice(10) : '';
  const checkCode = top.startsWith('checkin:') ? top.slice(8) : '';
  const visitFromHere = () => { setNewKey((k) => k + 1); openTab('new'); };
  const checkIn = (c) => openTab(`checkin:${c}`);
  const closeCode = top.startsWith('closing:') ? top.slice(8) : '';
  const reload = () => loadMaster().then(setMaster);
  const setTab = (t) => setTabs(t === 'new' ? ['new']
    : t === 'route' && savedRoute() ? ['new', 'route', `route:${savedRoute()}`] : ['new', t]);
  const openTab = (t) => setTabs((old) => (old[old.length - 1] === t ? old : [...old, t]));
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

  useBack(tabs.length > 1, () => setTabs((old) => old.slice(0, -1)), 0, tabs.length - 1);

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
        {current === 'route' && <RoutePlan {...props} name={routeName}
          onOpen={(n) => { saveRoute(n); openTab(`route:${n}`); }}
          onAll={() => { saveRoute(''); setTabs((old) => (old.at(-2) === 'route' ? old.slice(0, -1) : ['new', 'route'])); }}
          onVisit={() => { setNewKey((k) => k + 1); openTab('new'); }}
          onCard={(c) => openTab(`customers:${c}`)} onCheckIn={checkIn} />}
        {current === 'customers' && <Customers {...props} code={custCode}
          onOpen={(c) => openTab(`customers:${c}`)} onCheckIn={checkIn}
          onVisit={() => { setNewKey((k) => k + 1); openTab('new'); }}
          onNew={() => openTab('newacc')} onExpiring={() => openTab('expiring')} onClosing={(c) => openTab(`closing:${c}`)} onChanged={reload} />}
        {current === 'expiring' && <Expiring {...props} onCard={(c) => openTab(`customers:${c}`)} />}
        {current === 'newacc' && <NewAccount {...props}
          onDone={(c) => reload().then(() => setTabs((old) => [...old.slice(0, -1), `customers:${c}`]))} />}
        {current === 'closing' && <Closing key={top} {...props} code={closeCode}
          onBack={() => reload().then(() => setTabs((old) => old.slice(0, -1)))} />}
        {current === 'checkin' && <CheckIn key={top} {...props} code={checkCode}
          onBack={() => setTabs((old) => old.slice(0, -1))} onVisit={visitFromHere} />}
        {current === 'history' && <History {...props} />}
        {current === 'setup' && <Setup {...props} onDone={() => setTab('new')} />}
      </main>

      {ready && (
        <nav class="tabs">
          <button class={current === 'new' ? 'on' : ''} onClick={() => setTab('new')}><span>➕</span>New</button>
          <button class={current === 'route' ? 'on' : ''} onClick={() => { loadMaster().then(setMaster); setTab('route'); }}><span>🗺️</span>Route</button>
          <button class={current === 'customers' ? 'on' : ''} onClick={() => { loadMaster().then(setMaster); setTab('customers'); }}><span>👤</span>Customers</button>
          <button class={current === 'history' ? 'on' : ''} onClick={() => setTab('history')}><span>📄</span>History</button>
          <button class={current === 'setup' ? 'on' : ''} onClick={() => setTab('setup')}><span>⚙️</span>Settings</button>
        </nav>
      )}
    </div>
  );
}
