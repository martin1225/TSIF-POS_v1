// Printing entry point: builds the receipt once, then sends it by the chosen method.
//   ble   → straight to a BLE printer (Web Bluetooth)
//   rawbt → hands the ESC/POS bytes to the RawBT app (Bluetooth Classic printers)
//   html  → phone's print dialog
import { db } from '../db.js';
import { receiptLines, copyLabels } from './receipt.js';
import { escpos, toBase64 } from './escpos.js';
import { connect, printBytes } from './ble.js';
import { printHtml } from './html.js';

export function buildReceipts(doc, settings, copies = 1) {
  return copyLabels(copies).map((label) => receiptLines(doc, settings, label));
}

/** Must be called directly from a button tap (Bluetooth needs it the first time). */
export async function printDoc(cfg, doc, settings) {
  const receipts = buildReceipts(doc, settings, cfg.copies);
  const method = cfg.printMethod || 'ble';
  if (method === 'ble') {
    await connect();
    await printBytes(escpos(receipts));
  } else if (method === 'rawbt') {
    // Intent link: opens RawBT, or the Play Store page if RawBT isn't installed.
    const b64 = toBase64(escpos(receipts));
    window.location.href = `intent:base64,${b64}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
  } else {
    printHtml(receipts);
  }
  if (doc.uuid && (await db.docs.get(doc.uuid))) {
    await db.docs.update(doc.uuid, { printed: (doc.printed || 0) + 1 });
  }
}
