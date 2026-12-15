// Calls to the Apps Script web app.
// POST bodies are sent as a plain string → Content-Type text/plain, which the browser
// treats as a "simple" request: no CORS preflight (Apps Script can't answer OPTIONS).

async function call(url, options, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data.ok) throw Object.assign(new Error(data.error || 'Server error'), { server: true });
    return data;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('No response (timeout)');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function apiGet(cfg, action, timeoutMs = 30000, params = {}) {
  const u = new URL(cfg.url);
  u.searchParams.set('action', action);
  u.searchParams.set('key', cfg.key);
  for (const [k, v] of Object.entries(params)) if (v !== '' && v != null) u.searchParams.set(k, v);
  return call(u.toString(), { method: 'GET' }, timeoutMs);
}

export function apiPost(cfg, body, timeoutMs = 30000) {
  return call(cfg.url, { method: 'POST', body: JSON.stringify({ ...body, key: cfg.key }) }, timeoutMs);
}
