import { BASE_URL, withBase } from "../basePath";

export const appRegistration = () => navigator.serviceWorker.getRegistration(BASE_URL);

// Static hosts cannot set COOP/COEP. Let the same worker that manages offline
// updates claim this tab before reloading, at most once per session.
export async function enableIsolation() {
  if (!window.isSecureContext || window.crossOriginIsolated || !("serviceWorker" in navigator)) return;
  const key = "drowse:coi-reloaded";
  const workers = navigator.serviceWorker;
  if (sessionStorage.getItem(key)) return;
  const script = withBase("/sw.js");
  const registration = await workers.register(script, { scope: BASE_URL });
  // Leave a pending update to the app's update prompt.
  if (!workers.controller && registration.waiting) return;
  const controlled = () => workers.controller?.scriptURL === new URL(script, location.href).href;
  const worker = registration.installing ?? registration.active;
  // A hard refresh can bypass an already activated worker. A fresh install
  // can still deliver controllerchange after activation.
  if (!controlled() && worker && worker.state !== "activated") {
    await new Promise<void>(resolve => {
      const listeners = new AbortController();
      const { signal } = listeners;
      const finish = () => {
        clearTimeout(timer);
        listeners.abort();
        resolve();
      };
      // A cold Workbox precache on Pages can take well over five seconds.
      const timer = setTimeout(finish, 30_000);
      const check = () => {
        if (controlled() || worker.state === "redundant") finish();
      };
      workers.addEventListener("controllerchange", check, { signal });
      worker.addEventListener("statechange", check, { signal });
      check();
    });
  }
  if (controlled() && !window.crossOriginIsolated) {
    sessionStorage.setItem(key, "1");
    window.location.reload();
  }
}
