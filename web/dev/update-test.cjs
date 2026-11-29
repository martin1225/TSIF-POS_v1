// Checks that an installed app picks up a newly published version.
//   node dev/update-test.cjs   (builds twice into dev/upd-a, dev/upd-b)
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const http = require('http'), fs = require('fs'), path = require('path');
const assert = require('assert/strict');
const root = path.join(__dirname, '..');
const build = (label, out) => execSync(`npx vite build --outDir ${out} --emptyOutDir`, { cwd: root, env: { ...process.env, BUILD_LABEL: label }, stdio: 'ignore' });

(async () => {
  build('VERSION-A', 'dev/upd-a');
  build('VERSION-B', 'dev/upd-b');
  let dir = path.join(root, 'dev/upd-a');
  const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const server = http.createServer((req, res) => {
    let p = path.join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (p.endsWith('/')) p += 'index.html';
    if (!fs.existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' });
    res.end(fs.readFileSync(p));
  }).listen(4180);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto('http://localhost:4180/');
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.reload();                                   // now served from the offline cache
    await page.getByText('App version: VERSION-A').waitFor();
    dir = path.join(root, 'dev/upd-b');                    // "publish" version B
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
    await page.getByText('New version ready').waitFor({ timeout: 15000 });
    await page.getByText('New version ready').click();
    await page.getByText('App version: VERSION-B').waitFor();
    console.log('Update test passed');
  } finally {
    await browser.close(); server.close();
    fs.rmSync(path.join(root, 'dev/upd-a'), { recursive: true, force: true });
    fs.rmSync(path.join(root, 'dev/upd-b'), { recursive: true, force: true });
  }
})().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
