// Big − [qty] + control for gloved / one-handed use.
export function Stepper({ value, onChange }) {
  const v = Number(value) || 0;
  const set = (n) => onChange(Math.max(0, Math.min(9999, n)));
  return (
    <div class="stepper">
      <button type="button" onClick={() => set(v - 1)} aria-label="Less">−</button>
      <input
        type="number" inputMode="numeric" min="0" value={v || ''} placeholder="0"
        onFocus={(e) => e.target.select()}
        onInput={(e) => set(parseInt(e.target.value, 10) || 0)}
      />
      <button type="button" onClick={() => set(v + 1)} aria-label="More">+</button>
    </div>
  );
}
