// Fallback: print the receipt through the phone's normal print dialog
// (any printer app, or "Save as PDF"). Renders into a print-only area.
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function receiptHtml(receipts) {
  return receipts.map((lines) => `<div class="rcpt">${lines.map((l) =>
    `<div style="text-align:${{ L: 'left', C: 'center', R: 'right' }[l.a]};${l.b ? 'font-weight:700;' : ''}${l.big ? 'transform:scaleY(1.6);margin:5px 0;' : ''}">${esc(l.t) || '&nbsp;'}</div>`).join('')}</div>`).join('');
}

export function printHtml(receipts) {
  let area = document.getElementById('print-area');
  if (!area) {
    area = document.createElement('div');
    area.id = 'print-area';
    document.body.appendChild(area);
  }
  area.innerHTML = receiptHtml(receipts);
  window.print();
}
