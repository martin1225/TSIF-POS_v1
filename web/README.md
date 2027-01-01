# TSI Jualan — sales PWA

Phone app for field reps: **Nota Konsainan** and **Jualan Tunai**, printed on a 58 mm
Bluetooth printer, saved to the Google Sheet through the Apps Script API in [`/apps-script`](../apps-script).

- Vite + Preact + Dexie (IndexedDB). About 45 KB gzipped.
- Installable, and works offline. Documents are always saved on the phone first, then sent.

## Using it (reps)

1. Open the app link in **Chrome on Android** → menu ⋮ → **Add to Home screen / Install app**.
2. **Settings** (first run):
   - Paste the Apps Script URL and the API key → **Download / refresh data**.
   - Choose your name and the printer method → **Save settings**.
3. **New**:
   - Choose **Consignment Statement** (count the shelf: enter the total there now, filled in from
     last time, plus the racks / baskets / strips) or **Cash Sale** (what the shop paid for).
   - Search the customer. Expiry dates are filled in from the last visit.
     Tap a date to change it: tap the year, the month, then the day.
   - **Customers** tab: search a shop to open its card: what is on its shelf now (packs, expiry
     dates, stock value, display material on loan), map / call / WhatsApp, the last visit, buttons
     to start a Statement or Cash Sale, and every document for the shop (tap one for its lines and
     **Reprint**). Route stops have a **👤 Card** button too. Documents need internet; the shelf works offline.
   - **⏰ Expiring soon** (Customers tab): every shop with products on its shelf that have expired
     or expire within 30 / 60 / 90 days, soonest first, for all routes or one route; shows the
     items, dates, packs and value. Tap a shop for its card. Uses the last shelf counts on the phone.
   - **↩️ Credit Note** (New): money credited back to the shop: paid goods returned (expired,
     damaged, wrong item) or an overcharge (an "other item" with the amount). Reason required;
     the original Cash Sale number is optional (suggested from this phone). Numbered CN-yymm-nnnn,
     printed with signatures. It never changes the shelf count.
   - **Expired / damaged taken back** (Consignment Statement): packs removed from the shelf,
     recorded apart; the shelf total stays what was counted and the shop is not charged.
   - **📦 Stock to bring** (Route tab, in a route): the stock on that route's shelves now, per
     item, from each shop's last Consignment Statement, with the part in shops due for a visit,
     plus display material on loan. The route list shows each route's total packs and value.
   - **✅ Check in** (route stop or customer card): result of the visit (Sold / Shop closed / No
     sales), an optional photo (shrunk to about 100–200 KB on the phone), GPS and a note. Saved like a
     document (works offline, sent automatically) and counts as a visit on the Route tab. After
     "Sold" it offers to start a Statement or Cash Sale. The phone's copy of the photo is dropped once
     it is in Drive.
   - **➕ New customer** (Customers tab): name, shop, business type, phone, area, route, price
     and the shop's GPS. Usable straight away, even offline; the office gives it a customer code
     when it is sent.
   - **Closing an account**: *Request to close this account* on the card → HQ sets the status to
     `Close approved` in the sheet → after a data download the card shows *Collect stock & close
     account*: count the stock and display material taken back, print the closing slip; the
     shelf goes to zero and the shop leaves the list.
   - The phone's **Back** button goes to the previous screen (form → document type → the tab before);
     it only leaves the app from the first screen.
   - Use + / − for quantities, add *Other items* if needed, then **Save & Print**.
4. **History**:
   - **This phone**: documents made on this phone (Today / 7 days / 60 days), sync status, reprint.
   - **All records**: every transaction in the Google Sheet, from all agents: app documents
     and the older Google Form visits (migrated). Filter by dates, agent, type and customer; tap a record
     to see its items, and reprint app documents. Needs internet.
   - The red bar at the top shows Online/Offline and how many documents haven't been sent yet.
5. **Route**: the routes from the sheet, the most overdue one marked **⭐ Recommended**.
   Open a route to see its shops in visit order, with their last visit and a **Due** mark.
   **📍 Map** opens the shop's location in Google Maps, and **➕ Visit** starts a document with that shop already picked.
   Shops with a document today are marked **✓ Today**.
6. Press **Download / refresh data** in Settings after you add customers or change prices in the sheet.
   The customer list comes from the `Customers` tab of the TSI Sales DB (Closed customers are hidden).
   When a customer is picked, each item shows how many packs are **on the shelf** (from the `Stock` tab).

### Updates

New versions are published automatically.
- **When the app checks:** on start, every time it comes back on screen, and every 30 minutes.
- **In the background:** it reloads itself once the new version has downloaded.
- **While open:** a yellow bar shows **"New version ready. Tap here to update."**
- **Which version:** shown at the bottom of **Settings** ("App version: date time").

Updating never loses data. Unsent documents and the half-filled form stay on the phone.
**Never use "Clear storage / Clear data" for the app in Chrome:** that deletes unsent documents.

### Printing (58 mm, 32 characters per line)

Choose the method in **Tetapan → Pencetak**, then press **Cetak resit ujian**.
**Pratonton** shows the receipt on screen.

| Method | When to use |
|---|---|
| **Bluetooth terus** (default) | Printer supports **BLE**. Chrome prints to it directly; no other app needed. The first time (and after the app is reopened) Chrome shows a list: pick the printer. |
| **RawBT** | Printer is Bluetooth **Classic only** (Chrome can't reach it). Install *RawBT* from the Play Store, pair the printer inside RawBT. The app sends the receipt to RawBT. |
| **Cetak pelayar** | No Bluetooth printer: Android's print dialog (another printer app, or Save as PDF). |

- **2 copies:** tick the box to print two receipts, *SALINAN PELANGGAN* and *SALINAN PEJABAT*.
- **Reprint:** any document can be printed again from **Sejarah**.
- **Printing never blocks saving.** If printing fails, the document is still saved; use *Cetak semula*.

### Document numbers when offline

With internet, the document is sent at once and prints with the real number (`CS-2611-0001`).
Without internet, it prints a **temporary number** made of the agent initial and time
(`M-261128143205`). It is sent automatically when the phone is back online, and **Sejarah**
then shows the real number with the temporary one underneath, so both can be matched.

Why not reserve a block of numbers per phone? Blocks are lost when a phone is reset or
replaced, leave gaps, and come out of date order. Temporary numbers need no extra state.

## Developing

```bash
cd web
npm install
node dev/mock-server.mjs      # fake Apps Script on :8787 (key: dev-key), runs the real Code.gs
npm run dev                   # app on :5173 → in Tetapan use http://localhost:8787/exec + dev-key
npm run build                 # → dist/
npm test                      # receipt layout / ESC/POS tests
node dev/e2e.cjs              # end-to-end test of dist/ (phone-sized browser, fake BLE printer)
node dev/update-test.cjs      # an installed app picks up a newly published version
```

## Deploying to GitHub Pages

1. Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Push to `main` (or **Actions → Deploy PWA to GitHub Pages → Run workflow**).
3. The app is then at `https://<user>.github.io/<repo>/`.

Note: GitHub Pages for a **private** repo needs a paid GitHub plan (Pro/Team). The app
contains no secrets (each phone enters the URL and key), so a public repo is also fine.
