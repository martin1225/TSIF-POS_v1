// Receipt lines → ESC/POS bytes for 58 mm thermal printers.
const ESC = 0x1b, GS = 0x1d, LF = 0x0a;
const ALIGN = { L: 0, C: 1, R: 2 };

export function escpos(receipts) {
  const out = [ESC, 0x40]; // initialise printer
  receipts.forEach((lines) => {
    for (const l of lines) {
      out.push(ESC, 0x61, ALIGN[l.a] ?? 0);   // align
      out.push(ESC, 0x45, l.b ? 1 : 0);        // bold on/off
      out.push(GS, 0x21, l.big ? 0x01 : 0x00); // double height (width unchanged, still 32 cols)
      for (let i = 0; i < l.t.length; i++) out.push(l.t.charCodeAt(i) & 0x7f);
      out.push(LF);
    }
    out.push(ESC, 0x61, 0, ESC, 0x45, 0, GS, 0x21, 0);
    out.push(ESC, 0x64, 4);        // feed 4 lines so the paper clears the cutter / tear bar
    out.push(GS, 0x56, 0x42, 0x00); // partial cut (ignored by printers without a cutter)
  });
  return new Uint8Array(out);
}

export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
