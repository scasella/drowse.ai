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
  await workers.register(script, { scope: BASE_URL });
  const controlled = () => workers.controller?.scriptURL === new URL(script, location.href).href;
  if (!controlled()) {
    await new Promise<void>(resolve => {
      const finish = () => {
        clearTimeout(timer);
        workers.removeEventListener("controllerchange", finish);
        resolve();
      };
      const timer = setTimeout(finish, 5000);
      workers.addEventListener("controllerchange", finish);
    });
  }
  if (controlled() && !window.crossOriginIsolated) {
    sessionStorage.setItem(key, "1");
    window.location.reload();
  }
}
