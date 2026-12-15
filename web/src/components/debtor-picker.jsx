// Type-ahead customer search. Every word typed must appear in the company or
// shop name, area or customer id (any order), so "ana salor" finds "KEDAI RUNCIT ANA SALOR".
import { useMemo, useState } from 'preact/hooks';

const MAX = 40;
const norm = (s) => String(s || '').toUpperCase().replace(/\s+/g, ' ').trim();

export function DebtorPicker({ debtors, value, onChange }) {
  const [q, setQ] = useState('');
  const index = useMemo(() => debtors.map((d) => ({ d, text: norm([d.name, d.shop, d.area, d.code].join(' ')) })), [debtors]);

  const matches = useMemo(() => {
    const words = norm(q).split(' ').filter(Boolean);
    if (!words.length) return [];
    const first = words[0];
    return index
      .filter((x) => words.every((w) => x.text.includes(w)))
      .sort((a, b) => (b.text.startsWith(first) - a.text.startsWith(first)) || a.text.localeCompare(b.text))
      .slice(0, MAX)
      .map((x) => x.d);
  }, [q, index]);

  if (value) {
    return (
      <div class="picked">
        <div>
          <b>{value.name}</b>
          {value.shop && value.shop.trim() !== value.name.trim() && <small>{value.shop}</small>}
          {value.area && <small class="area">{value.area}</small>}
        </div>
        <button type="button" class="link" onClick={() => { setQ(''); onChange(null); }}>Change</button>
      </div>
    );
  }

  return (
    <div class="picker">
      <input
        type="search" placeholder={`Search customer (${debtors.length})…`} value={q}
        autoComplete="off" onInput={(e) => setQ(e.target.value)}
      />
      {q && (
        <ul class="matches">
          {matches.map((d) => (
            <li key={d.id} onClick={() => onChange(d)}>
              <b>{d.name}</b>
              {d.shop && d.shop.trim() !== d.name.trim() && <small>{d.shop}</small>}
              {d.area && <small class="area">{d.area}</small>}
            </li>
          ))}
          {!matches.length && <li class="none">No match. Check the spelling or refresh the data.</li>}
        </ul>
      )}
    </div>
  );
}
