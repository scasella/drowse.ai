import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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
  } finally {
    await server.close();
  }
}
console.log("Pages paths, shell assets and isolation policy passed");
