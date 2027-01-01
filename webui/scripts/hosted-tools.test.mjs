import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  installedEngine,
  parseArguments as parseCheckArguments,
  pendingRuntimeModels,
  validateInstalledEngine,
} from "./check-runtime-lock.mjs";
import { keepLiveEngine } from "./keep-live-engine.mjs";
import { retiredEngineAsset } from "./hosted-assets.mjs";
import { lockedModelIdentity, digestCanonical } from "./hosted-runtime-identity.mjs";
import { validateRuntimeLock } from "./runtime-lock-document.mjs";

// A Linux Pages build produced the first digest. The name is what matters.
for (const file of ["SaveConversationDrawer-ECmLcn1R.js", "App-BtVm1_X-.css", "worker-bWebLLM0.js"]) {
  assert.equal(retiredEngineAsset(file), false, file);
}
for (const file of ["web-llm-ECmLcn1R.js", "WebLLM.js", "vendor-mlc-ai-8JM6BS_T.js", "libtvmjs.wasm", "tvm-BtVm1_X-.wasm"]) {
  assert.equal(retiredEngineAsset(file), true, file);
}

const exec = promisify(execFile);
const script = (name) => new URL(`./${name}`, import.meta.url).pathname;
const dir = await mkdtemp(join(tmpdir(), "drowse-catalog-test-"));

// A release keeps the engine of the versions that are out: what it has itself it leaves alone, a file that isn't there stops it.
{
  const dist = await mkdtemp(join(tmpdir(), "drowse-keep-test-")), at = (name) => join(dist, "assets", name);
  await mkdir(join(dist, "assets"));
  await writeFile(join(dist, "runtime-assets.json"), JSON.stringify({ assets: ["/assets/App-New1.js"] }));
  await writeFile(at("App-New1.js"), "new");
  const answer = (body, type) => new Response(body, { headers: { "content-type": type } });
  const out = { "https://a.test": ["/assets/App-New1.js", "/assets/browser.worker-Old1.js"], "https://b.test": ["/assets/melatonin_wasm_bg-Old2.wasm"], "https://c.test": ["/assets/gone-Old3.js"], "https://d.test": ["/../index.html"], "https://e.test": ["/assets/App-Old6.js"] };
  const before = { "https://e.test": { "/assets/App-Old4.js": "2026-12-01T00:00:00.000Z", "/assets/App-Old5.js": "2026-01-01T00:00:00.000Z" } }, now = new Date("2026-12-29T00:00:00.000Z");
  const get = async (url) => { const { origin, pathname } = new URL(url); return pathname === "/kept-assets.json" ? (before[origin] ? answer(JSON.stringify({ kept: before[origin] }), "application/json") : answer("<!doctype html>", "text/html")) : pathname === "/runtime-assets.json" ? answer(JSON.stringify({ assets: out[origin] }), "application/json") : pathname.includes("gone") ? answer("<!doctype html>", "text/html") : answer(`${origin}${pathname}`, pathname.endsWith(".js") ? "text/javascript" : "application/wasm"); };
  assert.deepEqual(await keepLiveEngine(dist, ["https://a.test", "https://b.test"], get), ["/assets/browser.worker-Old1.js", "/assets/melatonin_wasm_bg-Old2.wasm"]);
  assert.equal(await readFile(at("App-New1.js"), "utf8"), "new");
  assert.equal(await readFile(at("browser.worker-Old1.js"), "utf8"), "https://a.test/assets/browser.worker-Old1.js");
  // What a version that is out was keeping is kept on, up to half a year.
  assert.deepEqual(await keepLiveEngine(dist, ["https://e.test"], get, now), ["/assets/App-Old6.js", "/assets/App-Old4.js"]);
  assert.deepEqual(JSON.parse(await readFile(join(dist, "kept-assets.json"), "utf8")).kept, { "/assets/App-Old6.js": now.toISOString(), "/assets/App-Old4.js": "2026-12-01T00:00:00.000Z" });
  await assert.rejects(keepLiveEngine(dist, ["https://c.test"], get), /is not there/u);
  await assert.rejects(keepLiveEngine(dist, ["https://d.test"], get), /isn't one of the app's/u);
}

// The repository's lock and catalog pass the checker.
{
  const { stdout } = await exec(process.execPath, [script("check-runtime-lock.mjs")]);
  assert.match(stdout, /Browser runtime lock: verified, melatonin /);
  assert.match(stdout, /Catalog: /);
  assert.deepEqual(parseCheckArguments([]), { release: false });
  assert.deepEqual(parseCheckArguments(["--release"]), { release: true });
  assert.throws(() => parseCheckArguments(["--force"]), /usage/);
}

// The lock (schema 3): its engine is the installed build; pending models are listed, not offered.
{
  const lock = JSON.parse(await readFile(new URL("../../browser-runtime/runtime-lock.json", import.meta.url), "utf8"));
  assert.doesNotThrow(() => validateRuntimeLock(lock));
  validateInstalledEngine(lock.engine, await installedEngine());
  assert.throws(
    () => validateInstalledEngine(lock.engine, { ...lock.engine, melatoninWasmSha256: "0".repeat(64) }),
    /melatoninWasmSha256 locks/,
  );
  const withModel = (id, edit) => {
    const candidate = structuredClone(lock);
    edit(candidate.models.find((model) => model.id === id));
    return candidate;
  };
  assert.throws(() => validateRuntimeLock({ ...lock, wireFormat: "block-sites-v6" }), /unsupported schema or wire format/);
  assert.throws(() => validateRuntimeLock({ ...lock, schemaVersion: 2 }), /unsupported schema/);
  assert.throws(
    () => validateRuntimeLock(withModel("qwen3-1.7b", (model) => { model.weightFormat = "q4f32_1"; })),
    /qwen3-1.7b is invalid/,
  );
  assert.throws(
    () => validateRuntimeLock(withModel("qwen3-1.7b", (model) => { model.weightsSha256 = null; })),
    /qwen3-1.7b is invalid/,
  );
  assert.throws(
    () => validateRuntimeLock(withModel("gpt2-base", (model) => { model.prefillChunkSize = 2048; })),
    /prefill chunk size is invalid/,
  );
  assert.throws(
    () => validateRuntimeLock(withModel("gpt2-base", (model) => { model.blockSpec = {}; })),
    /unknown or missing fields/,
  );
  const pending = pendingRuntimeModels(lock);
  assert.deepEqual(
    pending,
    lock.models.filter((model) => model.convertedRevision === null).map((model) => model.id),
  );
  assert.throws(() => lockedModelIdentity(lock, pending[0] ?? "none"), /pending|unknown/);
  assert.throws(
    () => validateRuntimeLock(withModel("qwen3-1.7b", (model) => { model.legacyRuntimeIdentitySha256 = "0".repeat(64); })),
    /unknown or missing fields/,
  );
  const offered = lock.models.find((model) => model.convertedRevision !== null);
  const identity = lockedModelIdentity(lock, offered.id);
  assert.equal(identity.wireFormat, "melatonin-hook-program-v1");
  assert.match(digestCanonical(identity), /^[0-9a-f]{64}$/);
}

// An artifact manifest lists every file, sorted, with its size and digest.
{
  const artifacts = join(dir, "artifacts");
  await mkdir(join(artifacts, "nested"), { recursive: true });
  await Promise.all([
    writeFile(join(artifacts, "b.bin"), Buffer.from([2, 3])),
    writeFile(join(artifacts, "nested", "a.bin"), Buffer.from([1])),
  ]);
  const { stdout } = await exec(process.execPath, [
    script("manifest-artifacts.mjs"),
    artifacts,
    "a9lim/drowse-web-fixture",
    "0123456789abcdef0123456789abcdef01234567",
  ]);
  const manifest = JSON.parse(stdout);
  assert.deepEqual(manifest.files.map((file) => file.path), ["b.bin", "nested/a.bin"]);
  assert.deepEqual(manifest.files.map((file) => file.bytes), [2, 1]);
  assert.match(manifest.files[0].sha256, /^[0-9a-f]{64}$/);
}

console.log("Hosted runtime lock tools passed");
