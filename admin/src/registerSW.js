/** Registers public/sw.js so the app is installable. Skipped in dev. */
export function registerSW() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

  // A worker taking over mid-session means new assets: reload once to match.
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
