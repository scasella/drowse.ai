// Imported before Workbox registers its router. Wrap this event's response once,
// so precache hits, runtime caches and network responses share the same headers.
self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.mode !== "navigate" && !["document", "worker", "sharedworker"].includes(request.destination)) return;
  if (request.method !== "GET" || (request.cache === "only-if-cached" && request.mode !== "same-origin")) return;
  const scope = self.registration.scope;
  if (!request.url.startsWith(scope) || request.url.startsWith(scope + "social/")) return;

  const respond = event.respondWith.bind(event);
  event.respondWith = response => respond(isolate(response));

  async function isolate(response) {
    let result;
    try {
      result = await response;
    } catch (error) {
      if (request.mode !== "navigate") throw error;
      // Workbox stores app-shell.html under /app with a revision query.
      result = await caches.match(scope + "app", { ignoreSearch: true });
      if (!result) throw error;
    }
    if (!result.status || result.status === 204 || result.status === 205 || result.status === 304) return result;
    const headers = new Headers(result.headers);
    headers.set("Cross-Origin-Opener-Policy", "same-origin");
    headers.set("Cross-Origin-Embedder-Policy", "require-corp");
    headers.set("Cross-Origin-Resource-Policy", "same-origin");
    return new Response(result.body, { status: result.status, statusText: result.statusText, headers });
  }
});
