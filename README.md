# TSIF POS v1 — field sales app

Phone app (PWA) for TSI Food Industries' field reps.

- Issue **Consignment Statements** (what is on the shop's shelf now) and **Cash Sales**.
- Print them on a 58 mm Bluetooth thermal printer (tested target: POSDECK MPT-58).
- Record them in the **TSI Sales DB** Google Sheet (owned by hq@tsifood.co), which replaces the old Google Form
  and sheet. It tracks each shop's consignment stock and expiry dates. The old history is migrated into it.

**Live app:** https://martin1225.github.io/TSIF-POS_v1/

| Folder | What |
|---|---|
| [`apps-script/`](apps-script) | Google Apps Script backend bound to the sheet. See its README for deploy steps. |
| [`web/`](web) | The PWA: Vite + Preact + Dexie, offline-first. See its README for use and development. |
| `.github/workflows/pages.yml` | Tests, builds and publishes the app to GitHub Pages on every push to `main`. |

## How it fits together

```
Phone (PWA, works offline)  ──text/plain JSON──▶  Apps Script web app  ──▶  Google Sheet
  IndexedDB queue, auto-sync                       API key, lock, idempotent      Customers, Items, Stock,
  ESC/POS → BLE printer / RawBT                    running numbers, stock         Docs, DocLines, Counters,
                                                                                  Agents, Settings
```

## Updating

- **App:** push to `main`. GitHub Actions tests and publishes it in about a minute, and the phones pick up the new version the next time the app is opened.
- **Apps Script:** paste `apps-script/Code.gs` into the script editor, then go to Deploy → Manage deployments → edit → **New version**. The URL stays the same.
