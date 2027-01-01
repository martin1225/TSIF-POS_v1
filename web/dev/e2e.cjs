// End-to-end check of the built PWA against the mock server, in a phone-sized Chromium.
//   npm run build && node dev/e2e.cjs   (needs Playwright; starts its own servers)
// Screenshots go to dev/shots/.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const assert = require('assert/strict');

const root = path.join(__dirname, '..');
const shots = path.join(__dirname, 'shots');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Document numbers use the month in Malaysia (the server's time zone).
const yymm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuala_Lumpur', year: '2-digit', month: '2-digit' })
  .formatToParts(new Date()).filter((p) => p.type !== 'literal').reverse().map((p) => p.value).join('');

(async () => {
  const mock = spawn('node', ['dev/mock-server.mjs'], { cwd: root, env: { ...process.env, PORT: '8787', DELAY: '200' } });
  const web = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', '4173', '--strictPort'], { cwd: root });
  const browser = await chromium.launch();
  try {
    // Wait until both servers answer (fixed sleeps made the test flaky).
    for (const u of ['http://localhost:8787/dump', 'http://localhost:4173/']) {
      for (let i = 0; ; i++) {
        try { if ((await fetch(u)).ok) break; } catch { /* not up yet */ }
        if (i > 100) throw new Error('Server did not start: ' + u);
        await wait(200);
      }
    }
    const ctx = await browser.newContext({ timezoneId: 'Asia/Kuala_Lumpur', viewport: { width: 390, height: 844 }, permissions: ['geolocation'], geolocation: { latitude: 6.1254, longitude: 102.2381 } });
    // Fake BLE printer: records every byte the app writes.
    await ctx.addInitScript(() => {
      window.__printed = [];
      const ch = { properties: { writeWithoutResponse: true },
        writeValueWithoutResponse: async (b) => { window.__printed.push(...b); } };
      const dev = { name: 'FakePrinter', addEventListener() {}, gatt: { connected: false, async connect() {
        this.connected = true;
        return { getPrimaryService: async (u) => { if (u.startsWith('000018f0')) return { getCharacteristics: async () => [ch] }; throw new Error('no service'); } };
      } } };
      Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => dev } });
    });
    const printed = () => page.evaluate(() => String.fromCharCode(...window.__printed));
    const clearPrinted = () => page.evaluate(() => { window.__printed = []; });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { throw e; });
    page.on('dialog', (d) => d.accept());
    await page.goto('http://localhost:4173/');

    // --- Setup
    await page.getByPlaceholder('https://script.google.com').fill('http://localhost:8787/exec');
    await page.locator('input').nth(1).fill('dev-key');
    await page.getByText('Download / refresh data').click();
    await page.getByText(/customers, 13 items \(\+ 3 POSM\) downloaded from TSI Sales DB v2/).waitFor();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('tsi.config') || '{}'));
    assert.equal(saved.url, 'http://localhost:8787/exec', 'download saves the URL without pressing Save');
    assert.equal(saved.key, 'dev-key');
    await page.locator('select').selectOption('Martin');
    await page.getByText('Print 2 copies').click();
    await page.getByText('Preview').click();
    await page.getByText('Print test receipt').click();
    await page.getByText('Sent to printer').waitFor();
    const test = await printed();
    assert.ok(test.includes('CUSTOMER COPY') && test.includes('OFFICE COPY') && test.includes('TSI Food Industries'));
    await page.getByText('Print 2 copies').click(); // back to 1 copy
    await clearPrinted();
    await page.screenshot({ path: `${shots}/1-setup.png`, fullPage: true });
    await page.getByText('Save settings').click();

    // --- Online cash sale
    await page.getByText('Cash Sale').click();
    await page.getByPlaceholder(/Search customer/).fill('contoh satu');
    await page.locator('.matches li').first().click();
    const firstDate = page.locator('.line .datefield').first();
    assert.equal(await firstDate.innerText(), '18/06/2027', 'expiry pre-filled from last visit');
    // Quick picker: year → month → day. Back closes it without changing the date.
    await firstDate.click();
    await page.locator('.dp').waitFor();
    await page.screenshot({ path: `${shots}/2-datepicker.png` });
    await page.goBack();
    await page.locator('.dp').waitFor({ state: 'detached' });
    assert.equal(await firstDate.innerText(), '18/06/2027');
    await page.getByText('Cash Sale', { exact: true }).waitFor(); // still on the form
    const plus = page.locator('.line').nth(0).getByLabel('More');
    await plus.click(); await plus.click(); await plus.click();          // Original × 3
    await page.locator('.line').nth(2).getByLabel('More').click();      // Sambal 300g × 1
    assert.match(await page.locator('.line').nth(0).innerText(), /on shelf 10/); // shelf stock from the Stock tab
    await page.getByText('+ Add other item').click();
    await page.getByPlaceholder('Item name').fill('Kuih Bangkit');
    await page.getByPlaceholder('RM').fill('5');
    await page.locator('.line.other').getByLabel('More').click();
    await page.locator('textarea').fill('Ujian e2e');
    // This customer is ticked "Consignment price" in the sheet → bill starts at consignment prices
    assert.match(await page.locator('.seg button.on').innerText(), /Consignment price ★/);
    assert.match(await page.locator('.savebar b').innerText(), /RM 26\.40/); // 3×4.80 + 7.00 + 5.00
    await page.locator('.seg').getByText('Cash price').click();               // rep switches this bill
    assert.match(await page.locator('.savebar b').innerText(), /RM 25\.10/); // 3×4.50 + 6.60 + 5.00
    await page.screenshot({ path: `${shots}/2-form.png`, fullPage: true });
    await page.getByText('Save & Print').click();
    await page.getByText(`CS-${yymm}-0001`).waitFor();
    await page.getByText('Sent to office.').waitFor();
    await page.waitForFunction(() => window.__printed.slice(-4).join() === '29,86,66,0'); // ends with cut
    const r1 = await printed();
    assert.ok(r1.includes('CASH SALE') && r1.includes(`CS-${yymm}-0001`) && r1.includes('Kuih Bangkit'));
    assert.ok(!r1.includes('COPY'), 'one copy');
    await clearPrinted();
    await page.screenshot({ path: `${shots}/3-saved.png` });

    // --- Offline Consignment Statement: totals on the shelf, filled in from last time
    await ctx.setOffline(true);
    await page.getByText('New document').click();
    await page.getByText('Consignment Statement').click();
    await page.getByPlaceholder(/Search customer/).fill('contoh satu');
    await page.locator('.matches li').first().click();
    const qtyInput = (n) => page.locator('.line').nth(n).locator('.stepper input');
    assert.equal(await qtyInput(0).inputValue(), '10', 'ORI total from last time');   // the cash sale did not change the shelf
    assert.equal(await qtyInput(1).inputValue(), '5', 'CUR total from last time');
    assert.match(await page.locator('.line').nth(0).innerText(), /last time 10/);
    assert.equal(await page.locator('text=Other items').count(), 0, 'no typed-in items on a statement');
    for (let k = 0; k < 4; k++) await page.locator('.line').nth(0).getByLabel('Less').click(); // ORI now 6 on the shelf
    await page.locator('.line').nth(1).getByLabel('More').click();                              // CUR now 6
    await page.locator('.line').nth(1).locator('.datefield').click();
    const thisYear = new Date().getFullYear();
    await page.locator('.dp-row').getByRole('button', { name: String(thisYear + 1) }).click();
    await page.locator('.dp-months').getByRole('button', { name: 'May' }).click();
    await page.locator('.dp-days').getByRole('button', { name: '5', exact: true }).click();
    assert.equal(await page.locator('.line').nth(1).locator('.datefield').innerText(), `05/05/${thisYear + 1}`);
    const posm = page.locator('.card').filter({ hasText: 'Display material (POSM)' });
    await posm.locator('.line').filter({ hasText: 'Rack' }).getByLabel('More').click();       // 1 rack at the shop
    assert.match(await page.locator('.savebar').innerText(), /12 on the shelf[\s\S]*RM 57\.60/); // 12 × 4.80, POSM not included
    await page.screenshot({ path: `${shots}/4-statement.png`, fullPage: true });
    await page.getByText('Save & Print').click();
    await page.getByText(/Not sent yet/).waitFor();
    const temp = await page.locator('.docno').innerText();
    await page.waitForFunction(() => window.__printed.slice(-4).join() === '29,86,66,0'); // ends with cut
    const r2 = await printed();
    for (const t of ['CONSIGNMENT STATEMENT', temp, '(Temporary no.)', 'STOCK ON YOUR SHELF NOW', 'STOCK VALUE RM:', 'DISPLAY MATERIAL (ON LOAN)', 'Rack']) {
      assert.ok(r2.includes(t), t);
    }
    assert.match(temp, /^M-\d{12}(-\d+)?$/, 'temporary number');
    await page.getByText('1 not sent').waitFor();
    await page.screenshot({ path: `${shots}/4-offline.png` });

    // Draft survives a reload
    await page.getByText('New document').click();
    await page.getByText('Cash Sale').click();
    await page.reload();
    await page.locator('.doctype').getByText('Cash Sale').waitFor({ timeout: 5000 }).catch(async (e) => {
      await page.screenshot({ path: `${shots}/fail-reload.png` });
      console.log('PAGE TEXT:', (await page.locator('body').innerText()).slice(0, 300));
      console.log('DRAFT:', await page.evaluate(() => localStorage.getItem('tsi.draft')).catch(() => 'n/a'));
      throw e;
    });

    // --- Back online → auto sync replaces the number
    await ctx.setOffline(false);
    await page.getByRole('button', { name: /History/ }).click();
    await page.getByText(`CON-${yymm}-0001`).waitFor({ timeout: 15000 });
    await page.getByText(`temp: ${temp}`).waitFor();
    assert.equal(await page.locator('.badge').count(), 0);
    await page.screenshot({ path: `${shots}/5-history.png` });

    // --- Check what reached the "sheet"
    const dump = await (await fetch('http://localhost:8787/dump')).json();
    const docs = dump.Docs.slice(1).filter((d) => d[17] === 'app');
    assert.equal(docs.length, 2);
    assert.equal(docs[0][9], 25.1);
    assert.equal(docs[0][16], 'cash');     // price tier chosen on the bill
    assert.equal(docs[1][16], 'consign');  // consignment statement
    assert.equal(docs[1][2], 'CON');
    assert.equal(docs[1][8], 12);          // total on the shelf
    assert.equal(docs[0][11], 6.1254);
    assert.equal(docs[0][5], 'C0900');               // customer id
    const stock = (id, code) => dump.Stock.find((r) => r[0] === id && r[2] === code);
    assert.equal(stock('C0900', 'ORI')[4], 6);       // the statement's count (the cash sale didn't touch it)
    assert.equal(stock('C0900', 'CUR')[4], 6);
    assert.equal(stock('C0900', 'RACK')[4], 1);
    assert.equal(stock('C0900', 'SSB')[4], 0);       // opening 0; the cash sale of 1 did not take it below 0
    assert.equal(stock('C0900', 'SSB')[7], 'OPENING');
    assert.ok(dump.DocLines.some((l) => l[7] === 'POSM' && l[1] === 'RACK' && l[3] === 1));

    // --- History → All records: both app docs + yesterday's Google Form visit
    await page.getByRole('button', { name: /All records/ }).click();
    const summary = page.getByTestId('records-summary');
    await summary.waitFor({ timeout: 15000 });
    assert.match(await summary.innerText(), /^3 records · Cash RM 25\.10/);
    await page.getByText('KEDAI LAMA FORM').waitFor();
    await page.getByText('KEDAI LAMA FORM').click();           // expand: lines from Cash:/Exp: columns
    await page.getByText('exp 01/09/2027').waitFor();
    await page.getByText(`CS-${yymm}-0001`).click();             // app doc: lines + reprint
    await page.getByRole('button', { name: /Reprint/ }).waitFor();
    await page.screenshot({ path: `${shots}/6-all-records.png`, fullPage: true });
    await page.getByLabel('Type').selectOption('FORM');
    await page.getByRole('button', { name: /Show records/ }).click();
    await page.waitForFunction(() => /^1 records/.test(document.querySelector('[data-testid=records-summary]')?.innerText || ''));

    // --- Route tab: most-due route recommended, shops in order, Visit starts a document
    await page.getByRole('button', { name: /Route/ }).click();
    await page.getByText('⭐ Recommended').waitFor();
    const first = await page.locator('.card.route').first().innerText();
    assert.match(first, /^KB 2/, 'KB 2: every shop never visited → most due');
    assert.match(await page.locator('.card.route').filter({ hasText: 'TANAH MERAH-PASIR MAS' }).innerText(), /📦 12 packs on the shelves · RM 57\.60/);
    await page.locator('.card.route').filter({ hasText: 'TANAH MERAH-PASIR MAS' }).click();
    // Stock to bring: the shelves of this route (CONTOH KEDAI SATU: ORI 6, CUR 6, Rack 1; visited today → not due)
    await page.locator('.tobring').click();
    const tb = await page.locator('.tobring').innerText();
    assert.match(tb, /Kerepek Ubi Masin 150g · 1 shop\s+6\s*0/);
    assert.match(tb, /Total packs\s+12\s*0/);
    assert.match(tb, /Rack · 1 shop\s+1\s*0/);
    const stops = page.locator('.card.stop');
    assert.equal(await stops.count(), 10);                              // 11 on the route, 1 Closed
    assert.match(await stops.nth(0).innerText(), /CONTOH KEDAI SATU[\s\S]*✓ Today/); // seq 2 (seq 1 is Closed); sold to it earlier
    assert.match(await stops.nth(1).innerText(), /Due/);
    assert.equal(await stops.nth(0).locator('a').getAttribute('href'), 'https://maps.app.goo.gl/contoh');
    await page.screenshot({ path: `${shots}/7-route.png`, fullPage: true });
    const stopName = (await stops.nth(1).locator('b').first().innerText()).trim();
    await stops.nth(1).getByText('➕ Visit').click();
    await page.locator('.picked').getByText(stopName, { exact: true }).waitFor().catch(async (e) => { await page.screenshot({ path: `${shots}/fail-visit.png` }); console.log((await page.locator('main').innerText()).slice(0, 400)); throw e; }); // New screen, customer already picked
    await page.getByText('Consignment Statement').click();
    await page.locator('.form .picked').getByText(stopName, { exact: true }).waitFor();   // still picked in the form
    // --- Android Back: previous screen, not out of the app
    await page.goBack();                                   // form → type choice (customer kept)
    await page.locator('.choose .picked').getByText(stopName, { exact: true }).waitFor();
    await page.goBack();                                   // New → the Route it came from
    await page.locator('.card.stop').first().waitFor();
    await page.goBack();                                   // route → all routes
    await page.getByText('⭐ Recommended').waitFor();
    await page.goBack();                                   // Route tab → New
    await page.locator('.choose').waitFor();
    assert.ok(page.url().startsWith('http://localhost:4173/'), 'still in the app');

    // --- Customer card: shelf now, POSM, documents with reprint, start a statement
    await page.getByRole('button', { name: /Customers/ }).click();
    await page.getByPlaceholder(/Search customer/).fill('contoh satu');
    await page.locator('.matches li').first().click();
    const shelfCard = page.locator('.card').filter({ hasText: 'On the shelf now' });
    await shelfCard.waitFor();
    const shelfText = await shelfCard.innerText();
    assert.match(shelfText, /Kerepek Ubi Masin 150g[\s\S]*exp 18\/06\/2027[\s\S]*6/);
    assert.match(shelfText, /12 packs · stock value\s+RM 57\.60/);
    assert.match(shelfText, /Rack\s+1/);
    assert.match(shelfText, /POSM value\s+RM 100\.00/);
    assert.equal(await page.getByRole('link', { name: /WhatsApp/ }).getAttribute('href'), 'https://wa.me/60139876543');
    await page.getByText(`CON-${yymm}-0001`).waitFor({ timeout: 15000 });     // documents from the sheet
    await page.getByText(`CS-${yymm}-0001`).waitFor();
    await page.locator('h3.section', { hasText: 'Documents (2)' }).waitFor({ timeout: 15000 }); // sheet + phone, no duplicates
    await page.screenshot({ path: `${shots}/8-customer.png`, fullPage: true });
    await clearPrinted();
    await page.getByText(`CON-${yymm}-0001`).click();
    await page.getByRole('button', { name: /Reprint/ }).click();
    await page.waitForFunction(() => window.__printed.slice(-4).join() === '29,86,66,0');
    assert.ok((await printed()).includes('CONSIGNMENT STATEMENT'));
    await page.getByRole('button', { name: /Statement/ }).click();             // start one from the card
    await page.locator('.doctype').getByText('Consignment Statement').waitFor();
    assert.equal(await page.locator('.line').nth(0).locator('.stepper input').inputValue(), '6'); // totals from the card
    await page.goBack();                                                        // → type choice
    await page.goBack();                                                        // → the card
    await shelfCard.waitFor();
    console.log('Customer card OK');

    // --- Check-in from the card: result, photo (shrunk), GPS, note → Docs + Drive
    await page.getByRole('button', { name: /Check in/ }).click();
    await page.getByText('Result of the visit').waitFor();
    await page.getByTestId('gps').filter({ hasText: '6.12540, 102.23810' }).waitFor();
    await page.getByRole('button', { name: /Shop closed/ }).click();
    await page.locator('.checkin input[type=file]').setInputFiles(path.join(root, 'public/icon-512.png'));
    await page.locator('.checkin .photo img').waitFor();
    assert.match(await page.locator('.checkin .photo').innerText(), /\d+ KB/);
    await page.locator('.checkin textarea').fill('Tutup, cuti');
    await page.screenshot({ path: `${shots}/9-checkin.png`, fullPage: true });
    await page.getByRole('button', { name: /Save check-in/ }).click();
    await page.getByText('✅ Checked in').waitFor();
    await page.getByText('Sent to office (photo saved).').waitFor({ timeout: 15000 });
    assert.equal(await page.getByRole('button', { name: /Cash Sale/ }).count(), 0, 'no sale buttons after "Shop closed"');
    const dump2 = await (await fetch('http://localhost:8787/dump')).json();
    const head = dump2.Docs[0];
    const v = dump2.Docs.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))).find((x) => x.doc_type === 'VISIT');
    assert.equal(v.visit_result, 'closed');
    assert.equal(v.remarks, 'Tutup, cuti');
    assert.equal(v.debtor_code, 'C0900');
    assert.equal(v.gps_lat, 6.1254);
    assert.match(v.photo, /^https:\/\/drive\.google\.com\/file\/d\//);
    assert.equal(await page.evaluate(async () => (await new Promise((res) => {
      const rq = indexedDB.open('tsi-sales'); rq.onsuccess = () => {
        const all = rq.result.transaction('docs').objectStore('docs').getAll(); all.onsuccess = () => res(all.result);
      };
    })).find((x) => x.doc_type === 'VISIT').photo_data), '', 'phone copy of the photo dropped once sent');
    await page.getByRole('button', { name: 'Done' }).click();                  // back to the card
    await page.locator('.card.record').filter({ hasText: 'Check-in' }).waitFor({ timeout: 15000 });
    await page.locator('.card.record').filter({ hasText: 'Check-in' }).click();
    await page.getByRole('link', { name: /Open photo/ }).waitFor();
    console.log('Check-in OK');

    // --- New account: usable at once, then a statement for it, then close it (HQ approves)
    const table = async (tab) => {
      const d = (await (await fetch('http://localhost:8787/dump')).json())[tab];
      return d.slice(1).map((r) => Object.fromEntries(d[0].map((h, i) => [h, r[i]])));
    };
    const refresh = async () => {
      await page.getByRole('button', { name: /Settings/ }).click();
      await page.getByText('Download / refresh data').click();
      await page.getByText(/downloaded from/).waitFor();
    };
    await page.getByRole('button', { name: /Customers/ }).click();
    while (!(await page.getByRole('button', { name: /New customer/ }).isVisible())) await page.goBack(); // to the search
    await page.getByRole('button', { name: /New customer/ }).click();
    await page.getByTestId('newgps').filter({ hasText: '6.12540' }).waitFor();
    const acc = page.locator('.account');
    await acc.locator('input').nth(0).fill('Kedai Baru Ujian');
    await acc.locator('input').nth(1).fill('Baru Mart');
    await acc.locator('select').nth(0).selectOption('Kedai runcit');
    await acc.locator('input[type=tel]').fill('019-111 2222');
    await acc.locator('select').nth(1).selectOption('TANAH MERAH-PASIR MAS');
    await acc.locator('textarea').fill('Owner Pak Ali');
    await page.screenshot({ path: `${shots}/10-new-account.png`, fullPage: true });
    await page.getByRole('button', { name: /Add customer/ }).click();
    await page.locator('h3', { hasText: 'KEDAI BARU UJIAN' }).waitFor();          // its card, straight away
    const cust = (await table('Customers')).find((x) => x.name === 'KEDAI BARU UJIAN');
    assert.ok(cust, 'customer added to the sheet');
    assert.match(cust.customer_id, /^C\d{4}$/);
    assert.match(cust.app_ref, /^NEW-/);
    assert.equal(cust.consign_price, true);
    assert.match(cust.maps_link, /query=6\.1254,102\.2381/);
    assert.equal((await table('Routes')).at(-1).customer_id, cust.customer_id);
    // Statement with the temporary code (before any download)
    await page.getByRole('button', { name: /Statement/ }).click();
    await page.locator('.doctype').getByText('Consignment Statement').waitFor();
    await page.locator('.line').nth(0).getByLabel('More').click({ clickCount: 5 });
    await page.locator('.line').filter({ hasText: 'Rack' }).getByLabel('More').click();
    await page.getByRole('button', { name: /Save/ }).click();
    await page.getByText('✅ Saved').waitFor();
    await page.getByText('Sent to office.').waitFor({ timeout: 15000 });
    const newDocs = (await table('Docs')).filter((x) => x.debtor_code === cust.customer_id);
    assert.deepEqual(newDocs.map((x) => x.doc_type), ['NEW', 'CON'], 'temporary code matched to the new id');
    // Close request from the card (after a download it has its real code)
    await refresh();
    await page.getByRole('button', { name: /Customers/ }).click();
    while (!(await page.getByRole('button', { name: /New customer/ }).isVisible())) await page.goBack();
    await page.getByPlaceholder(/Search customer/).fill('baru ujian');
    await page.locator('.matches li').first().click();
    await page.getByText(cust.customer_id).first().waitFor();
    await page.getByRole('button', { name: /Request to close/ }).click();
    await page.locator('.closereq select').selectOption('Shop closed down');
    await page.getByRole('button', { name: /Send request to HQ/ }).click();
    await page.getByText('waiting for HQ approval').waitFor();
    await page.waitForFunction(async () => true);
    for (let i = 0; i < 30 && (await table('Customers')).find((x) => x.customer_id === cust.customer_id).status !== 'Close requested'; i++) await page.waitForTimeout(300);
    assert.equal((await table('Customers')).find((x) => x.customer_id === cust.customer_id).status, 'Close requested');
    // HQ approves in the sheet; the rep downloads, collects and closes
    await fetch(`http://localhost:8787/hq-status?id=${cust.customer_id}&status=Close%20approved`);
    await refresh();
    await page.getByRole('button', { name: /Customers/ }).click();
    await page.getByPlaceholder(/Search customer/).fill('baru ujian');
    await page.locator('.matches li').first().click();
    await page.getByRole('button', { name: /Collect stock/ }).click();
    await page.getByText('Close account: collect stock').waitFor();
    assert.match(await page.getByRole('button', { name: /Close account ·/ }).innerText(), /5 packs · RM 24\.00/);
    await page.screenshot({ path: `${shots}/11-closing.png`, fullPage: true });
    await clearPrinted();
    await page.getByRole('button', { name: /Close account ·/ }).click();
    await page.getByText('🔒 Account closed').waitFor();
    await page.waitForFunction(() => window.__printed.slice(-4).join() === '29,86,66,0');
    const slip = await printed();
    for (const t of ['ACCOUNT CLOSING', 'STOCK COLLECTED FROM THE SHOP', 'DISPLAY MATERIAL RETURNED', 'Handed over by (shop):', 'Collected by:']) assert.ok(slip.includes(t), t);
    await page.getByText('Sent to office.').waitFor({ timeout: 15000 });
    assert.equal((await table('Customers')).find((x) => x.customer_id === cust.customer_id).status, 'Closed');
    assert.ok((await table('Stock')).filter((x) => x.customer_id === cust.customer_id).every((x) => x.qty === 0));
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: /New customer/ }).waitFor();          // closed: not in the list any more
    await page.getByPlaceholder(/Search customer/).fill('baru ujian');
    assert.equal(await page.locator('.matches li').filter({ hasText: 'BARU UJIAN' }).count(), 0);
    console.log('Accounts OK');

    // --- Credit Note: reason, original sale, items at the customer's price; shelf unchanged
    await page.locator('nav.tabs button').first().click();
    if (await page.getByRole('button', { name: /New document/ }).isVisible()) await page.getByRole('button', { name: /New document/ }).click();
    while (!(await page.locator('.choose').isVisible())) await page.goBack();
    await page.locator('.big.crn').click();
    await page.locator('.doctype').getByText('Credit Note').waitFor();
    await page.getByPlaceholder(/Search customer/).fill('contoh satu');
    await page.locator('.matches li').first().click();
    await page.getByRole('button', { name: /Save & Print/ }).click();
    await page.getByText('Choose the reason for the credit note.').waitFor();
    await page.locator('.form select').first().selectOption('Expired');
    await page.getByPlaceholder('e.g. CS-2612-0004').fill(`cs-${yymm}-0001`);
    await page.locator('.line').nth(0).getByLabel('More').click({ clickCount: 2 });
    await page.getByRole('button', { name: /Add other item/ }).click();
    await page.locator('.line.other input').first().fill('Overcharge');
    await page.locator('.line.other input.price').fill('1.50');
    await page.locator('.line.other').getByLabel('More').click();
    assert.match(await page.locator('.savebar').innerText(), /Credit[\s\S]*RM 11\.10/);   // 2 × 4.80 + 1.50
    await page.screenshot({ path: `${shots}/12-credit-note.png`, fullPage: true });
    await clearPrinted();
    await page.getByRole('button', { name: /Save & Print/ }).click();
    await page.getByText('✅ Saved').waitFor();
    await page.waitForFunction(() => window.__printed.slice(-4).join() === '29,86,66,0');
    const cnText = await printed();
    for (const t of ['CREDIT NOTE', `CS-${yymm}-0001`, 'Reason: Expired', 'CREDITED TO THE SHOP', 'Overcharge']) assert.ok(cnText.includes(t), t);
    assert.match(cnText, /CREDIT RM:\s+11\.10/);
    await page.getByText('Sent to office.').waitFor({ timeout: 15000 });
    assert.match(await page.locator('.docno').innerText(), new RegExp(`^CN-${yymm}-\\d{4}$`));
    const crnRow = (await table('Docs')).find((x) => x.doc_type === 'CRN');
    assert.equal(crnRow.reason, 'Expired');
    assert.equal(crnRow.ref_doc, `CS-${yymm}-0001`);
    assert.equal(crnRow.total_amount, 11.1);
    const shelfNow = (await table('Stock')).find((x) => x.customer_id === 'C0900' && x.item_code === 'ORI').qty;
    assert.equal(shelfNow, 6, 'credit note does not change the shelf');

    // --- Statement with expired stock taken back: recorded apart, shelf = the count
    await page.getByRole('button', { name: /New document/ }).click();
    await page.getByText('Consignment Statement').click();
    await page.locator('.doctype').getByText('Consignment Statement').waitFor();
    if (!(await page.locator('.line.ret').count())) {
      await page.getByPlaceholder(/Search customer/).fill('contoh satu');
      await page.locator('.matches li').first().click();
    }
    await page.locator('.line.ret').nth(0).getByLabel('More').click({ clickCount: 2 });
    assert.match(await page.locator('.savebar').innerText(), /12 on the shelf · value · 2 taken back/);
    await clearPrinted();
    await page.getByRole('button', { name: /Save & Print/ }).click();
    await page.getByText('✅ Saved').waitFor();
    await page.waitForFunction(() => window.__printed.slice(-4).join() === '29,86,66,0');
    assert.ok((await printed()).includes('EXPIRED / DAMAGED TAKEN BACK'));
    await page.getByText('Sent to office.').waitFor({ timeout: 15000 });
    const lastCon = (await table('Docs')).filter((x) => x.doc_type === 'CON').at(-1);
    assert.equal(lastCon.total_qty, 12);
    assert.ok((await table('DocLines')).some((x) => x.doc_no === lastCon.doc_no && x.line_type === 'RETURN_EXPIRED' && x.qty === 2));
    assert.equal((await table('Stock')).find((x) => x.customer_id === 'C0900' && x.item_code === 'ORI').qty, 6);
    console.log('Credit note OK');

    // --- Expiring soon: shops whose shelf stock expires within the window, soonest first
    const soon = new Date(Date.now() + 10 * 864e5 + 8 * 36e5).toISOString().slice(0, 10);   // Malaysia date + 10
    await page.evaluate((day) => new Promise((res) => {
      const rq = indexedDB.open('tsi-sales');
      rq.onsuccess = () => {
        const st = rq.result.transaction('debtors', 'readwrite').objectStore('debtors');
        const all = st.getAll();
        all.onsuccess = () => {
          const d = all.result.find((x) => x.code === 'C0900');
          d.exp = { ...d.exp, ORI: day };
          st.put(d).onsuccess = () => res();
        };
      };
    }), soon);
    await page.getByRole('button', { name: /Customers/ }).click();
    await page.getByRole('button', { name: /Expiring soon/ }).click();
    await page.getByRole('button', { name: '30 days' }).click();
    const expCard = page.locator('.expshop').filter({ hasText: 'CONTOH KEDAI SATU' });
    await expCard.waitFor();
    assert.match(await expCard.innerText(), /Kerepek Ubi Masin 150g · \d\d\/\d\d\/\d{4}, in 10 days\s+6/);
    assert.match(await expCard.innerText(), /6 packs · RM 28\.80/);
    await page.screenshot({ path: `${shots}/13-expiring.png`, fullPage: true });
    await page.getByRole('button', { name: 'Expired' }).click();
    assert.equal(await page.locator('.expshop').filter({ hasText: 'CONTOH KEDAI SATU' }).count(), 0);
    await page.getByRole('button', { name: '30 days' }).click();
    await page.getByLabel('Route').selectOption('KB 2');
    assert.equal(await page.locator('.expshop').filter({ hasText: 'CONTOH KEDAI SATU' }).count(), 0, 'not on that route');
    await page.getByLabel('Route').selectOption('');
    await expCard.click();                                                      // → the card
    await page.locator('h3', { hasText: 'CONTOH KEDAI SATU' }).waitFor();
    await page.goBack();                                                        // → the list
    await expCard.waitFor();
    console.log('Expiring OK');
    console.log('E2E passed');
  } finally {
    await browser.close();
    mock.kill(); web.kill();
  }
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
