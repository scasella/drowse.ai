import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { readFile } from "node:fs/promises";
import { mock } from "node:test";
import { createServer } from "vite";
import { basePath, basePrefix, normalizeBasePath, sourceRepositoryUrl, withBase } from "./base-path.mjs";
import { shellAssets } from "./site-publication.mjs";

delete process.env.DROWSE_BASE_PATH;
delete process.env.DROWSE_SOURCE_REPO;
assert.equal(basePath(), "/");
assert.equal(basePrefix(), "");
assert.equal(withBase("/app"), "/app");
assert.equal(sourceRepositoryUrl(), "https://github.com/stdlogits/drowse.ai");
assert.equal(normalizeBasePath("///"), "/");
assert.equal(normalizeBasePath(" /one//two/ "), "/one/two/");
assert.throws(() => normalizeBasePath("/../"));
process.env.DROWSE_BASE_PATH = "drowse.ai";
assert.equal(basePath(), "/drowse.ai/");
assert.equal(basePrefix(), "/drowse.ai");
assert.equal(withBase("app?choose=1"), "/drowse.ai/app?choose=1");
assert.equal(withBase("/app", "/"), "/app");

const files = shellAssets("<body>shell</body>");
assert.equal(files.get("app.html"), "<body>shell</body>");
assert.equal(files.get(".nojekyll"), "");
assert.match(await readFile("public-hosted/coi-sw-hook.js", "utf8"), /Cross-Origin-Embedder-Policy/);

const config = await readFile("vite.hosted.config.ts", "utf8");
const patterns = new Map(Array.from(config.matchAll(/urlPattern:\s*(.*?),\s*handler:\s*"(\w+)"/gs),
  ([, pattern, handler]) => [handler, pattern]));
for (const handler of ["NetworkFirst", "NetworkOnly"]) {
  const pattern = patterns.get(handler);
  assert.ok(pattern, `Missing ${handler} URL predicate`);
  assert.ok(pattern.includes('!(request.cache === "only-if-cached" && request.mode !== "same-origin")'), `${handler} cache guard`);
  assert.ok(pattern.includes('!url.href.startsWith(self.registration.scope + "social/")'), `${handler} social exclusion`);
}

for (const [flag, severity] of [[undefined, "hard"], ["1", "advisory"]]) {
  if (flag) process.env.VITE_DROWSE_ALLOW_NON_ISOLATED = flag;
  else delete process.env.VITE_DROWSE_ALLOW_NON_ISOLATED;
  const server = await createServer({
    configFile: false, envFile: false, base: basePath(), logLevel: "error",
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, watch: null, ws: false },
  });
  try {
    const paths = await server.ssrLoadModule("/src/hosted/basePath.ts");
    assert.equal(paths.withBase("/app"), "/drowse.ai/app");
    assert.equal(paths.stripBase(paths.withBase("/app")), "/app");
    assert.equal(paths.stripBase("/drowse.ai"), "/");
    assert.equal(paths.stripBase("/drowse.ai-extra/app"), "/drowse.ai-extra/app");
    const { BrowserCapabilityChecker } = await server.ssrLoadModule("/src/hosted/runtime/capabilities.ts");
    const { issues } = await new BrowserCapabilityChecker().check();
    assert.equal(issues.find(issue => issue.code === "CROSS_ORIGIN_ISOLATION_REQUIRED")?.severity, severity);
    assert.equal(issues.find(issue => issue.code === "INSECURE_CONTEXT")?.severity, "hard");
    await checkIsolation(await server.ssrLoadModule("/src/hosted/runtime/serviceWorker.ts"), !!flag);
  } finally {
    await server.close();
  }
}
console.log("Pages paths, shell assets and isolation policy passed");

async function checkIsolation({ enableIsolation, deferIsolationReload }, optional) {
  const worker = Object.assign(new EventTarget(), { state: "installing" });
  const registration = { installing: worker, waiting: null };
  const workers = Object.assign(new EventTarget(), { controller: null, register: async () => registration });
  let reloads = 0;
  const location = { href: "https://scasella.github.io/drowse.ai/app", reload: () => reloads++ };
  const userActivation = { hasBeenActive: false };
  let markers = 0;
  const globals = {
    location, window: { location, isSecureContext: true }, navigator: { serviceWorker: workers, userActivation },
    sessionStorage: { getItem: () => null, setItem() { markers++; } },
  };
  const original = Object.getOwnPropertyDescriptors(globalThis);
  const listening = () => getEventListeners(workers, "controllerchange").length;
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true });
    const cold = enableIsolation();
    await Promise.resolve(); // register() resolves before the precache finishes.
    mock.timers.tick(29_999);
    assert.equal(listening(), 1, "allow at least 30 seconds for a cold install");
    worker.state = "activated";
    worker.dispatchEvent(new Event("statechange"));
    assert.equal(listening(), 1, "activation can precede controllerchange on a cold install");
    workers.controller = { scriptURL: "https://scasella.github.io/drowse.ai/sw.js" };
    workers.dispatchEvent(new Event("controllerchange"));
    await cold;
    assert.equal(reloads, 1);
    assert.equal(getEventListeners(worker, "statechange").length, 0);

    workers.controller = null;
    worker.state = "installing";
    const failed = enableIsolation();
    await Promise.resolve();
    assert.equal(listening(), 1);
    worker.state = "redundant";
    worker.dispatchEvent(new Event("statechange"));
    assert.equal(listening(), 0, "a failed install stops waiting immediately");
    await failed;

    registration.installing = null;
    registration.active = Object.assign(new EventTarget(), { state: "activated" });
    const bypassed = enableIsolation();
    await Promise.resolve();
    assert.equal(listening(), 0, "hard refresh bypasses an already activated worker");
    await bypassed;

    registration.waiting = new EventTarget();
    await enableIsolation();
    assert.equal(listening(), 0);
    assert.equal(reloads, 1, "never reload without control");

    // Pages may spend seconds precaching while someone starts a download.
    // Exercise both a direct click and a programmatic launch without one.
    registration.waiting = null;
    registration.installing = worker;
    for (const start of [() => { userActivation.hasBeenActive = true; }, () => deferIsolationReload()]) {
      workers.controller = null;
      userActivation.hasBeenActive = false;
      worker.state = "installing";
      const before = reloads;
      const pending = enableIsolation();
      await Promise.resolve();
      assert.equal(listening(), 1);
      start();
      workers.controller = { scriptURL: "https://scasella.github.io/drowse.ai/sw.js" };
      workers.dispatchEvent(new Event("controllerchange"));
      await pending;
      assert.equal(listening(), 0);
      assert.equal(reloads, before + (optional ? 0 : 1), "only a required isolation reload may interrupt startup");
      assert.equal(markers, reloads, "do not mark a skipped reload as done");
    }
  } finally {
    mock.timers.reset();
    for (const key of Object.keys(globals)) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key]);
      else delete globalThis[key];
    }
  }
}
