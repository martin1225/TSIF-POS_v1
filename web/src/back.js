// Android Back button: go to the previous screen instead of closing the app.
//
// Each open "layer" (a tab other than New, a step of the form, a date picker, …)
// says what Back should do with useBack(). The app keeps one browser history
// entry per open layer; Back pops one and the top layer (highest level, then the
// newest) is closed. With no layer open, Back leaves the app as normal.
//
// Chrome skips history entries that a page adds without a tap ("history
// manipulation intervention"), so entries are only ever added right after a tap
// or key press. A layer that appears without one waits for the next tap.
import { useLayoutEffect, useRef } from 'preact/hooks';

const layers = []; // { level, weight, ref, seq }
let depth = 0;     // how many of our entries are on top of the app's own one
let seq = 0;

const open = () => layers.reduce((n, l) => n + l.weight, 0);
const canPush = () => { const ua = navigator.userActivation; return !ua || ua.isActive; };

function reconcile() {
  while (depth < open() && canPush()) {
    depth++;
    history.pushState({ tsiDepth: depth }, '');
  }
}

if (typeof window !== 'undefined') {
  depth = (history.state && history.state.tsiDepth) || 0; // after a reload: entries from before
  window.addEventListener('click', reconcile, true);
  window.addEventListener('keydown', reconcile, true);
  window.addEventListener('popstate', (e) => {
    depth = (e.state && e.state.tsiDepth) || 0;
    // Nothing on screen belongs to the entry just left (a layer the app closed
    // itself): go back once more, so each press changes something.
    if (depth >= open()) { history.back(); return; }
    let top = null;
    for (const l of layers) {
      if (l.weight > 0 && (!top || l.level > top.level || (l.level === top.level && l.seq > top.seq))) top = l;
    }
    top.weight--; // until the layer re-registers (or goes) after the re-render
    top.ref.current();
  });
}

/**
 * While `active` is true, Back calls `onBack`.
 * level: 0 = tabs, 1 = screens inside a tab, 3 = pop-ups.
 * weight: how many Back presses this layer takes (the tab history uses one per step).
 */
export function useBack(active, onBack, level = 1, weight = 1) {
  const ref = useRef(onBack);
  ref.current = onBack;
  // Layout effect: registered at once, so a quick Back right after opening finds it.
  useLayoutEffect(() => {
    if (!active || weight < 1) return undefined;
    const layer = { level, weight, ref, seq: ++seq };
    layers.push(layer);
    reconcile();
    return () => { layers.splice(layers.indexOf(layer), 1); };
  }, [active, level, weight]);
}
