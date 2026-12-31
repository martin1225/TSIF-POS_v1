# Apps Script backend: the TSI Sales database

`Code.gs` turns a Google Sheet, the **TSI Sales DB** owned by hq@tsifood.co, into a small
JSON API for the sales PWA. The sheet *is* the database: every tab is owned by this script.

## Tabs

| Tab | What it holds | Who edits |
|---|---|---|
| `Customers` | One row per customer. `customer_id` (C0001…) is the key. Also: name, shop, outlet name, type, phone, agent, area, `status` (Active / **Closed** = hidden in the app), `consign_price` tick box, payment terms, display, maps links, `notes` (migration "Review:" flags). | **HQ.** To add a customer, add a row with the next free id. |
| `Items` | `code, name, price_consign, price_cash, active, form_name, kind`. **Edit prices here.** `active` FALSE hides an item. `kind` = `product`, or `posm` for display material lent to shops (RACK RM100, BASKET RM20, STRIP RM10 are added once; `price_consign` = its value). | HQ |
| `Stock` | Consignment stock (and POSM) on each shop's shelf: `qty` and `expiry_date` per customer per item. | **The app** keeps it up to date. HQ can correct a number by hand. |
| `Docs` | One row per transaction. `doc_type` **CON** (Consignment Statement) / CS (app), CN (older Consignment Notes) or **FORM** (old Google Form visits, imported). `source` = `app`, `import-app` or `import-form`. | The app (don't edit) |
| `DocLines` | Item lines: `SHELF` / `POSM` (statement: total now at the shop), `SOLD`, older `CONSIGN` / `RETURN_EXPIRED`, or `FORM` (imported). | The app |
| `Counters` | Running numbers `CON-YYMM-0001`, `CS-YYMM-0001`, restart monthly (the CON row is added on first use; the CN row is kept for credit notes later). | Don't edit while reps are syncing |
| `Routes` | Visit routes: `route, seq, customer_id, customer_name, active`. Loaded from the area tabs of LISTING OUTLET & QTY (KUBANG KERIAN, KB 2, …: tab = route, NO. = seq) by `importRoutes`. Change the order with `seq`, untick `active` to drop a stop, add rows for new shops. | HQ |
| `Agents` | `name, initial, active`. The initial is used for offline temporary numbers. | HQ |
| `Settings` | Receipt header and footer. `visit_every_days` (default 14): a shop not visited for this long is "due" on the Route tab. | HQ |

**How stock moves.** At each visit the rep counts the shelf and issues a **Consignment Statement
(CON)** with the **total now on the shelf** per item (after topping up) and the POSM there. The
`Stock` row is **set** to that total, and to its expiry date (blank when the total is 0). A **Cash
Sale** (what the shop paid for) does **not** change `Stock`: the next statement's count covers it.
The app pre-fills the statement with the last totals and dates. Items typed under "Other items" are
not tracked. (Older Consignment Notes added to the shelf; any still queued on a phone still do.)

**Price tier.** Tick `consign_price` for shops that pay the consignment price on Cash Sales. The
rep can still switch per bill. Consignment Notes always use the consignment price.

## Set up the new database (one time, about 15 minutes)

Do all of this **signed in as hq@tsifood.co**, so hq@ owns the sheet and the script.

1. **Create the sheet.** Go to sheets.google.com → **Blank spreadsheet**. Name it `TSI Sales DB`.
2. **Give hq@ access to the two old sheets** (if it doesn't have it yet): the old **TSI Food DB**,
   and **LISTING OUTLET & QTY** (Customer Master). Viewer access is enough. The migration reads both.
3. In the new sheet: **Extensions → Apps Script**.
   - Delete what is in `Code.gs` and paste [`Code.gs`](Code.gs). Save (Ctrl+S).
   - **Project Settings** (gear icon) → tick **Show "appsscript.json" manifest file in editor**.
     Open `appsscript.json`, replace it with [`appsscript.json`](appsscript.json), and save.
4. Choose **`migrateFromOld`** in the toolbar dropdown → **Run**.
   - Google asks for permission → **Review permissions** → hq@tsifood.co → "Google hasn't verified
     this app" → **Advanced → Go to (project) (unsafe)** → **Allow**. (It's your own script; this warning is normal.)
   - It creates all tabs and copies customers, opening stock, items, agents, settings, counters, the
     app's documents, and **every Google Form visit**. It takes about a minute.
   - The **Execution log** shows a summary. Check two lines in it:
     - **New items:** products found only in Customer Master (Tomato, Cheese, Sweet Onion, KBO, KBC,
       Kuih Bangkit 60g). They get **RM4.80 / RM4.50**. **Fix their names and prices in `Items`.**
     - **Names not in Customer Master:** old visits to shops that aren't in the master. They stay in
       the history under the old name, with no customer id.
5. Choose **`setup`** → **Run**. The Execution log shows `API key: xxxxxxxx`. **Copy this key.**
6. **Deploy → New deployment** → gear icon → **Web app**: Execute as **Me**, Who has access **Anyone**
   → **Deploy** → copy the **Web app URL** (ends in `/exec`).
7. Optional test: `bash apps-script/test-api.sh "URL" "KEY"`. Its test document doesn't block the
   step below, and the next migration removes it.
8. **Switch-over day.** Tell reps to send everything (History shows "0 not sent"). Run
   **`migrateFromOld` once more** to pick up visits made since step 4. Then on each phone, go to
   **Settings**: paste the new URL and key → **Download / refresh data** → **Save settings**.

Once a phone has sent a real document to the new database, `migrateFromOld` refuses to run, so live
data can't be overwritten. The old sheets are not changed by any of this. Keep them as an archive.

### Expiry dates (repairExpiry)

The shelf expiry in `Stock` is the date on the shop's **latest document** for that item (old Google Form
visits included), like the old "Last Visit" tab. The opening dates first copied from Customer Master's
"Last Exp (Sheet 1)" were an older snapshot, so run **`repairExpiry`** once (after pasting the latest
`Code.gs`). It only changes dates, never quantities, and is safe to run again. `migrateFromOld` runs it too.

### Routes (Route tab in the app)

`migrateFromOld` loads them too. If you migrated before routes existed, paste the latest `Code.gs`, deploy a
**New version**, then run **`importRoutes`** once. It reads Customer Master's `Sheet 2 Ref` column
(e.g. `KUBANG KERIAN #8` = row 8 of the KUBANG KERIAN tab). Running it again **replaces** the Routes tab,
so make later changes in `Routes` directly. Reps then press **Download / refresh data**.

In the app, the route with the most **due** shops (not visited for `visit_every_days`, or never) is
recommended. A shop's last visit is its newest document, old Google Form visits included. Each stop has
**📍 Map** (the customer's `maps_link`, else `maps_link_2`) and **➕ Visit**, which opens New with that
customer picked.

### Credit notes and expired stock

- **Credit Note** (`doc_type` `CRN`, numbered `CN-yymm-nnnn` on the CN counter, after any older
  consignment notes): lines `CREDIT`, columns **reason** and **ref_doc** (the original Cash Sale, if
  given). It records money owed back to the shop and never changes Stock.
- **Expired / damaged taken back** on a Consignment Statement: `RETURN_EXPIRED` lines (amount 0).
  They do not change Stock: the statement's SHELF lines are the counted total.
- A document number already in Docs is never given out again (e.g. after a Counters row is deleted).

### New accounts and closing accounts

- **New account** (app: Customers → ➕ New customer): the app sends a `NEW` document; the server adds a
  Customers row with the next id (C0001 style), status Active, the agent, the shop's GPS as
  `maps_link`, and `app_ref` = the temporary code the phone used (NEW-xxxxxxxx). Documents the
  phone made with that code are matched to the new id. With a route chosen, the shop is added at
  the end of that route in **Routes**.
- **Closing** needs HQ approval:
  1. The rep taps *Request to close this account* on the customer card (`CLQ` document): the
     Customers **status** becomes `Close requested` and the reason is added to **notes**.
  2. HQ approves by changing that status to **`Close approved`** (or back to `Active` to refuse).
  3. After *Download / refresh data*, the card shows *Collect stock & close account*: the rep
     counts the stock and display material taken back and prints the closing slip for the shop to
     sign (`CLS` document, lines `RETURN` / `POSM_RETURN`). The server sets that shop's Stock to 0
     and its status to `Closed`; it then disappears from the app. A closing is refused unless the
     status is `Close approved`.

### Check-in photos (setupPhotos)

Check-ins (result of the visit, optional photo, GPS, note) are saved in **Docs** as `doc_type`
`VISIT`, with `visit_result` (sold / closed / no_sales) and `photo` (a Drive link). Photos go to a
folder **TSI Sales photos** in the Drive of the account that deployed the web app (hq@). After
pasting the check-in version of Code.gs, run **`setupPhotos`** once from the editor: Google asks
for permission to use Drive and the folder is created (the log shows its link). Then deploy a New
version. If Drive fails, the check-in is not written and the phone retries it automatically.

### Review after migrating

- In `Customers`, filter `notes` for **Review:**
  - "not in the outlet listing": set `status` to Closed if the shop is gone.
  - "same name as …": duplicates. Close the extra one.
- Tick `consign_price` for shops that pay the consignment price.

### Updating the code later

Paste the new `Code.gs` into the TSI Sales DB's Apps Script, then **Deploy → Manage deployments → ✏️ edit → Version: New version → Deploy**.
This keeps the **same URL**. ("New deployment" would create a new URL, and every phone would need it.)

### Security notes

- The API key is stored in **Project Settings → Script Properties → `API_KEY`**. To change it,
  run `rotateApiKey` and give the new key to the reps. The old key stops working at once.
- The web app runs as you, so the sheet itself can be set back to **Restricted** sharing.
  The app no longer needs "anyone with the link".

## API

| Request | Response |
|---|---|
| `GET ?action=ping&key=K` | `{ok, time}` |
| `GET ?action=bootstrap&key=K` | `{ok, debtors:[{code (customer_id),name,shop,area,tier,stock:{ORI:5},exp:{ORI:"2027-01-31"}}], items:[{code,name,price_consign,price_cash}], agents:[{name,initial}], settings:{...}}` |
| `GET ?action=records&key=K&from=YYYY-MM-DD&to=YYYY-MM-DD&agent=&type=&q=` | `{ok, records:[…], truncated}` — every transaction, newest first, max 500. Default range: last 7 days. `type`: `CON`, `CS`, `CN` or `FORM` (old Google Form visits); `customer`: one customer_id (the customer card). Used by History → All records and the customer card. |
| `POST` (body `text/plain`) `{key, action:"submit", docs:[doc…]}` | `{ok, results:[{uuid, ok, doc_no, duplicate, error}]}` |

A doc looks like this:
```json
{ "uuid": "…", "doc_type": "CS", "temp_no": "M-2511251432", "datetime": "2026-11-25T03:30:00Z",
  "agent": "Martin", "debtor_code": "C0043", "debtor_name": "YIE ENTERPRISE",
  "shop_name": "…", "remarks": "", "gps_lat": 6.1, "gps_lng": 102.3, "printed": 1,
  "lines": [ { "item_code": "ORI", "item_name": "Original", "qty": 3, "unit_price": 4.5,
               "expiry_date": "2027-04-12", "line_type": "SOLD" } ] }
```
- `line_type`: CS → `SOLD`. CON → `SHELF` (products) or `POSM`; a line of 0 empties that item. Older CN → `CONSIGN` or `RETURN_EXPIRED`.
- `item_code: "OTHER"` = an item typed on the spot (not stock-tracked).
- `debtor_code` should be the `customer_id`; a customer name is matched to its id.
- The server recalculates the amounts.
- Sending the same `uuid` twice never writes twice.
- Each doc in a batch succeeds or fails on its own.

## Local tests (developers)

```bash
node apps-script/test/run-tests.mjs
```
This runs the real `Code.gs`, including `migrateFromOld`, against fake Sheets that use the real sheets' header rows (`test/fixtures.mjs`).
