// Service worker registration + updates.
// A new version is published to GitHub Pages on every push. The app checks for it
// when it starts, every time it is brought back to the screen, and every 30 minutes.
// When the new version has been downloaded, the app reloads itself if it is in the
// background; otherwise it shows a "New version" bar to tap. (Reloading is safe:
// the half-filled form is kept in localStorage, documents in IndexedDB.)
export const BUILD = __BUILD__;

let onReady = () => {};
export const onUpdateReady = (fn) => { onReady = fn; };

export function registerPwa() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
    setInterval(check, 30 * 60 * 1000);
  }).catch(() => {});

  // The new service worker takes over (skipWaiting + clientsClaim) → new files are ready.
  // On the very first install there was no old version, so nothing to reload.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    if (document.visibilityState === 'hidden') window.location.reload();
    else onReady();
  });
}
