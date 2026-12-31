// A quick date picker: tap the year, the month, then the day (3 taps).
// Replaces the phone's own calendar, where reaching a date months ahead needs
// many taps on "next month" (and fast taps zoom the page instead).
// The value is 'YYYY-MM-DD' (or '') like a normal <input type="date">.
import { useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { useBack } from '../back.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');
const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

/** '2027-06-18' → '18/06/2027' */
export const showDate = (v) => (v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : '');

/**
 * years: the year buttons (default: last year to 3 years ahead, for expiry dates).
 */
export function DateField({ value, onChange, years, title = 'Expiry date', class: cls = '' }) {
  const [open, setOpen] = useState(false);
  useBack(open, () => setOpen(false), 3);
  const pick = (v) => { setOpen(false); if (v !== value) onChange(v); };
  return (
    <>
      <button type="button" class={`datefield ${value ? '' : 'empty'} ${cls}`} onClick={() => setOpen(true)}>
        {value ? showDate(value) : 'dd/mm/yyyy'}
      </button>
      {open && createPortal(
        <Picker value={value} years={years} title={title} onPick={pick} onClose={() => setOpen(false)} />,
        document.body,
      )}
    </>
  );
}

function Picker({ value, years, title, onPick, onClose }) {
  const now = new Date();
  const ys = years || [0, 1, 2, 3, 4].map((i) => now.getFullYear() - 1 + i);
  const [y, setY] = useState(value ? +value.slice(0, 4) : now.getFullYear());
  const [m, setM] = useState(value ? +value.slice(5, 7) - 1 : now.getMonth());
  const [d, setD] = useState(value ? +value.slice(8, 10) : 0); // 0 = no day picked yet
  const dim = daysIn(y, m);
  const day = Math.min(d, dim);
  const yearList = ys.includes(y) ? ys : [...ys, y].sort();

  return (
    <div class="dp-back" onClick={onClose}>
      <div class="dp" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div class="dp-head">
          <span>{title}</span>
          <b>{day ? `${day} ${MONTHS[m]} ${y}` : `${MONTHS[m]} ${y}`}</b>
        </div>
        <div class="dp-row">
          {yearList.map((v) => (
            <button type="button" key={v} class={v === y ? 'on' : ''} onClick={() => setY(v)}>{v}</button>
          ))}
        </div>
        <div class="dp-months">
          {MONTHS.map((name, i) => (
            <button type="button" key={name} class={i === m ? 'on' : ''} onClick={() => setM(i)}>{name}</button>
          ))}
        </div>
        <div class="dp-days">
          {Array.from({ length: dim }, (_, i) => i + 1).map((n) => (
            <button type="button" key={n} class={n === day ? 'on' : ''} onClick={() => { setD(n); onPick(iso(y, m, n)); }}>{n}</button>
          ))}
        </div>
        <div class="dp-foot">
          <button type="button" class="link danger" onClick={() => onPick('')}>Clear</button>
          <button type="button" class="link" onClick={onClose}>Cancel</button>
          <button type="button" class="btn small primary" disabled={!day} onClick={() => onPick(iso(y, m, day))}>OK</button>
        </div>
      </div>
    </div>
  );
}
