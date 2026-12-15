# Apps Script backend (Google Sheet API)

`Code.gs` turns your **Sales Record** Google Sheet into a small JSON API for the
sales PWA. It replaces the Google Form "Sales Record". Your existing tabs keep working.

## What it does to your sheet

| Tab | What happens |
|---|---|
| `Customer` | **Read only.** The app's customer list = `Nama Syarikat` + `Nama Kedai`; rows with Status `Closed` are hidden. (This tab is `=UNIQUE('Form: Customer Baru'!A:V)`, so new customers come from the "Customer Baru" Google Form.) |
| `Form: Customer Baru` | **One added column:** `Consignment price` (tick box, see below). Nothing else is written. |
| `Form: Sales Record` | **One row appended per document**, same layout as the Form. Cash Sale → `Cash: X` = qty sold. Consignment Note → `Cash: X` = 0. `Exp: X` = expiry date entered. `Catatan` = `[DOC-NO] remarks` + any "Lain-lain" items. `Email address` left blank. |
| `Items` *(new)* | `code, name, price_consign, price_cash, active, form_name`. **Edit prices here.** `form_name` must match the Form column name (e.g. `Sambal Kering` for `Cash: Sambal Kering`). Add new products here. If a product has no Form column, leave `form_name` blank and it goes into Catatan. |
| `Docs` *(new)* | One row per document (uuid, doc_no, type, date, agent, debtor, totals, GPS, temp_no, price_tier…). |
| `DocLines` *(new)* | One row per line: `CONSIGN`, `SOLD` or `RETURN_EXPIRED` (expired pulled back, RM0). |
| `Counters` *(new)* | Running numbers `CN-YYMM-0001`, `CS-YYMM-0001`, restart every month. Don't edit while reps are syncing. |
| `Agents` *(new)* | `name, initial, active`. Add/disable reps here. The initial is used for offline temporary numbers. |
| `Settings` *(new)* | Receipt header and footer (company name, SSM no., address, phone, email). |

Every other tab (Status, Route, Cash, Last Visit, Top Sales, Sales Customer) is not touched.

## Deploy (about 10 minutes, one time)

1. Open the Google Sheet → **Extensions → Apps Script**.
2. Delete what is in `Code.gs` and paste the contents of [`Code.gs`](Code.gs). Save (Ctrl+S).
3. Click **Project Settings** (gear icon) → tick **Show "appsscript.json" manifest file in editor**.
   Open `appsscript.json` and replace it with [`appsscript.json`](appsscript.json). Save.
   (This sets the time zone to Asia/Kuala_Lumpur.)
4. Back in the editor, choose the function **`setup`** in the toolbar dropdown → **Run**.
   - Google asks for permission → **Review permissions** → choose your account →
     "Google hasn't verified this app" → **Advanced → Go to (project) (unsafe)** → **Allow**.
     (It's your own script; this warning is normal.)
   - Open **Execution log**: it shows `API key: xxxxxxxx`. **Copy this key.**
   - The new tabs now exist. Check prices in `Items`.
5. **Deploy → New deployment** → gear icon → **Web app**.
   - Description: `v1`
   - Execute as: **Me**
   - Who has access: **Anyone**
   - **Deploy** → copy the **Web app URL** (ends in `/exec`).
6. Test from any computer with `curl` (Mac/Linux terminal, or Git Bash on Windows):
   ```bash
   bash apps-script/test-api.sh "https://script.google.com/macros/s/XXXX/exec" "YOUR_API_KEY"
   ```
   You should see `"ok":true` for ping and bootstrap, then `"duplicate":false` and
   `"duplicate":true` with the **same** `doc_no`. A test row for "0000 Tak Jumpa" appears in
   `Form: Sales Record`; delete it (and the rows in Docs/DocLines) if you want.

   Quick browser check: open `YOUR_URL?action=ping&key=YOUR_API_KEY`.

### Price tier per customer (Consignment price tick box)

Some shops pay the **consignment price** on Cash Sales instead of the cash price.

1. Run **`addPriceTierColumn`** once in the Apps Script editor (same way as `setup`).
   This adds a `Consignment price` tick-box column at the end of the `Form: Customer Baru` tab
   (after the last column), all unticked.
2. Tick the shops that should be billed at the consignment price.
3. Reps press **Download / refresh data** in the app's Settings.

In the app, a Cash Sale for a ticked shop starts on **Consignment price ★**. The rep can switch
to **Cash price** for that one bill (or the other way round). The receipt is the same CASH SALE
bill either way, only the prices differ. The tier used is saved in `Docs` → `price_tier`.
Consignment Notes always use the consignment price.

The tick sits on the same row as the customer's form answer, so sorting that tab is safe.
(`Customer` and `Status` are formula tabs, which is why the tick box is not there: a tick next to
formula output can end up beside the wrong customer.)

### Updating the code later

Paste the new `Code.gs`, then **Deploy → Manage deployments → ✏️ edit → Version: New version → Deploy**.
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
| `GET ?action=bootstrap&key=K` | `{ok, debtors:[{code,name,shop}], items:[{code,name,price_consign,price_cash}], agents:[{name,initial}], settings:{...}}` |
| `GET ?action=records&key=K&from=YYYY-MM-DD&to=YYYY-MM-DD&agent=&type=&q=` | `{ok, records:[…], truncated}` — every transaction, newest first, max 500. Default range: last 7 days. `type`: `CS`, `CN` or `FORM` (old Google Form visits). Used by History → All records. |
| `POST` (body `text/plain`) `{key, action:"submit", docs:[doc…]}` | `{ok, results:[{uuid, ok, doc_no, duplicate, error}]}` |

A doc looks like this:
```json
{ "uuid": "…", "doc_type": "CS", "temp_no": "M-2511251432", "datetime": "2026-11-25T03:30:00Z",
  "agent": "Martin", "debtor_code": "YIE ENTERPRISE", "debtor_name": "YIE ENTERPRISE",
  "shop_name": "…", "remarks": "", "gps_lat": 6.1, "gps_lng": 102.3, "printed": 1,
  "lines": [ { "item_code": "ORI", "item_name": "Original", "qty": 3, "unit_price": 4.5,
               "expiry_date": "2027-04-12", "line_type": "SOLD" } ] }
```
- `line_type`: CS → `SOLD`. CN → `CONSIGN` or `RETURN_EXPIRED`.
- `item_code: "OTHER"` = a "Lain-lain" item typed on the spot.
- The server recalculates the amounts.
- Sending the same `uuid` twice never writes twice.
- Each doc in a batch succeeds or fails on its own.

## Local tests (developers)

```bash
node apps-script/test/run-tests.mjs
```
This runs the real `Code.gs` against fake Sheets that use the live sheet's real header rows.
