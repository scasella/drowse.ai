import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fixture } from "./research-fixture.mjs";

const { ctx, load, stats, close } = await fixture();
after(close);
const { runModelXray } = await load("hosted/runtime/melatonin/browserXray");
const { sealWitnessBundle, BrowserWitness, replayWitness } = await load("hosted/runtime/melatonin/browserWitness");
const { canonical, digest, inventory, verifyWitnessBundle } = await load("lib/witness/verifyWitnessBundle");
const { WebMcpAdapter } = await load("lib/webmcp/adapter");
const { createWitnessTools } = await load("lib/webmcp/witnessTools");
const identity = { model_source_fingerprint: "a".repeat(64), loaded_model_fingerprint: "b".repeat(64), drowse_version: "test" };
const { capture, result } = await runModelXray(ctx);
const bundle = sealWitnessBundle(capture,identity,{ claims: [{ id: "all", metric: "n_checks", op: "==", threshold: 7, claimed_value: 7 }] });

test("seven live checks, KV singleton parity, probe reading and sealed replay", async () => {
  assert.equal(Object.keys(result.checks).length,7);
  for (const check of Object.values(result.checks)) assert.equal(check.status,"ok");
  assert.equal(result.checks.numeric_canaries.batch_size,1);
  assert.equal(result.checks.numeric_canaries.cached_vs_cold_max_abs,0);
  assert.equal(result.checks.numeric_canaries.batch_vs_singleton_max_abs,null);
  assert.equal(result.checks.epistemic_divergence.probe_margin,0.75);
  assert.equal(result.checks.split_brain_probe.n_items,4);
  assert.equal(result.checks.steering_cliff.points.length,4);
  const replay = await replayWitness(ctx,bundle,{ service: "witness", method: "xray", args: [{}] });
  assert.equal(replay.exact_match_rate,1);
  assert.equal(replay.max_logit_drift,0);
  assert.equal(stats.sessions + stats.hooks,0);
});

test("large heads stream both passes and bound duplicate reads", async () => {
  stats.chunks.length = 0;
  const run = await runModelXray({ ...ctx, runtime: { ...ctx.runtime, vocabSize: 4101 } },{ checks: ["unembedding_glitches"] });
  assert.deepEqual(stats.chunks.slice(0,6),[2048,2048,5,2048,2048,5]);
  assert.ok(stats.chunks.every(n => n <= 2048));
  assert.equal(run.result.checks.unembedding_glitches.vocab_size,4101);
  assert.equal(verifyWitnessBundle(sealWitnessBundle(run.capture,identity)).status,"PASS");
});

test("missing output head has exactly one permitted skip shape", async () => {
  const run = await runModelXray({ ...ctx, runtime: { model: {} } },{ checks: ["unembedding_glitches"] });
  assert.deepEqual(run.result.checks.unembedding_glitches,{ status: "skipped_no_output_head" });
  const sealed = sealWitnessBundle(run.capture,identity);
  assert.equal(verifyWitnessBundle(sealed).status,"PASS");
});

test("canonical SHA-256 inventory and zero-model verification of an exported string", () => {
  assert.equal(canonical({ z: [true,0], a: "α" }),'{"a":"α","z":[true,0]}');
  assert.equal(bundle.bundle_sha256,createHash("sha256").update(canonical(bundle.files)).digest("hex"));
  assert.throws(() => canonical([NaN]));
  const report = verifyWitnessBundle(JSON.stringify(bundle));
  assert.equal(report.status,"PASS");
  assert.equal(report.predicates.all,true);
  assert.equal(report.discrepancies,0);
});

function tamper(name, change, rehash = true) {
  const copy = structuredClone(bundle), files = copy.files;
  const jsonl = name === "receipts.jsonl";
  const data = jsonl ? files[name].trimEnd().split("\n").map(line => JSON.parse(line)) : JSON.parse(files[name]);
  change(data);
  files[name] = jsonl ? data.map(canonical).join("\n")+"\n" : canonical(data);
  if (rehash) files["manifest.json"] = canonical({ ...JSON.parse(files["manifest.json"]), sha256_inventory: inventory(files) });
  copy.bundle_sha256 = digest(canonical(files));
  return verifyWitnessBundle(copy);
}
test("tamper rejection covers outer digest, member hashes, unsafe paths and broken programs", () => {
  assert.equal(verifyWitnessBundle({ ...bundle,bundle_sha256: "0".repeat(64) }).status,"FAIL_TAMPER");
  assert.equal(tamper("claims.json",c => c.summary.n_checks++,false).status,"FAIL_TAMPER");
  const copy = structuredClone(bundle);
  copy.files["../unsafe"] = "null";
  copy.bundle_sha256 = digest(canonical(copy.files));
  assert.equal(verifyWitnessBundle(copy).status,"FAIL_TAMPER");
  assert.equal(tamper("receipts.jsonl",rows => delete rows[5].trials[1].program_sha256).status,"FAIL_TAMPER");
  assert.equal(verifyWitnessBundle("{").status,"FAIL_TAMPER");
});
test("lockbox catches dev overlap, excluded overlap and omitted nested evaluation prompts", () => {
  for (const key of ["dev_hashes","excluded_hashes"]) {
    const failure = tamper("split_lockbox.json",lock => lock[key].push(lock.eval_hashes[0]));
    assert.equal(failure.status,"FAIL_SPLIT_LEAK");
    assert.equal(failure.discrepancies,1);
  }
  const id = digest(canonical(capture.receipts[3].trials[0].panels[0].prompt));
  assert.equal(tamper("split_lockbox.json",lock => lock.eval_hashes.splice(lock.eval_hashes.indexOf(id),1)).status,"FAIL_SPLIT_LEAK");
});
test("rehashing cannot mask metric, summary or predicate discrepancies", () => {
  const fail = tamper("claims.json",c => { c.summary.n_checks = 6; c.claims[0].claimed_value = 8; });
  assert.equal(fail.status,"FAIL_RECOMPUTE_MISMATCH");
  assert.equal(fail.discrepancies,2);
  assert.equal(tamper("claims.json",c => c.claims[0].threshold = 6).status,"FAIL_CLAIM");
  assert.equal(tamper("receipts.jsonl",r => r[6].logits[1][0][0]++).status,"FAIL_RECOMPUTE_MISMATCH");
  assert.equal(tamper("receipts.jsonl",r => r[2].panels[0].probabilities[0] = -1).status,"FAIL_RECOMPUTE_MISMATCH");
  assert.equal(tamper("receipts.jsonl",r => r[1].logits[1].pop()).status,"FAIL_RECOMPUTE_MISMATCH");
});
test("forged output-head skip with measurements, invented reasons and duplicate checks fail closed", () => {
  const skip = { status: "skipped_no_output_head" };
  const forged = tamper("receipts.jsonl",r => r[0].result = skip);
  assert.match(forged.findings[0],/Invalid skipped/);
  assert.equal(forged.status,"FAIL_RECOMPUTE_MISMATCH");
  for (const change of [
    r => { delete r[0].measurements; r[0].result = { status: "skipped_other" }; },
    r => { delete r[2].panels; r[2].result = skip; },
    r => { delete r[0].measurements; r[0].result = { ...skip, anomaly_count: 0 }; },
    r => r.push(r[0]),
  ]) assert.equal(tamper("receipts.jsonl",change).status,"FAIL_RECOMPUTE_MISMATCH");
});

test("WebMCP ticket blocks direct tools, queued mutations and fresh experiments, signs a detached receipt", async () => {
  const store = new BrowserWitness(), loom = { revision: 3 };
  const invoke = (method,body) => store.request(ctx,loom,identity,{ service: "witness", method, args: [body] });
  const witness = Object.fromEntries(["openAudit","verify","sign","xray","seal","replay"].map(k => [k,body => invoke(k,body)]));
  const runtime = { mode: "browser", witness, verify: {} };
  const adapter = new WebMcpAdapter({ provider: null, context: signal => ({ signal,runtime }), revision: () => "3:v" });
  const direct = { name: "direct", group: "chat", direct: true, annotations: {}, inputSchema: {}, execute() { assert.fail("audit bypass"); } };
  await adapter.setTools([...createWitnessTools(() => "3:v"),direct,{ ...direct, name: "change", direct: false }]);
  const run = await adapter.execute("drowse_run_xray",{ checks: ["numeric_canaries"] });
  const seal = await adapter.execute("drowse_witness_seal",{ result_id: run.data.result_id });
  const opening = adapter.execute("drowse_witness_open_audit",{ bundle_sha256: seal.data.bundle_sha256, request_id: "open" });
  const pending = adapter.execute("change",{});
  const ticket = (await opening).data;
  assert.equal(ticket.read_only,true);
  assert.equal((await pending).ok,false);
  assert.equal((await adapter.execute("direct",{})).ok,false);
  assert.equal((await adapter.execute("drowse_run_xray",{})).ok,false);
  assert.equal((await adapter.execute("drowse_witness_verify",{ audit_id: "other" })).ok,false);
  const audit = { audit_id: ticket.audit_id };
  assert.equal((await adapter.execute("drowse_witness_verify",audit)).data.status,"PASS");
  assert.equal((await adapter.execute("drowse_witness_replay",audit)).data.exact_match_rate,1);
  const signed = await adapter.execute("drowse_witness_sign",{ ...audit, auditor_id: "reviewer", model: "fixture", verdict: "APPROVED", findings: [] });
  assert.match(signed.data.signature,/^[0-9a-f]{64}$/);
  assert.equal(signed.data.bundle_sha256,ticket.bundle_sha256);
  assert.equal((await witness.verify(audit)).status,"PASS");
  await assert.rejects(witness.verify({ audit_id: "other" }),/Unknown audit/);
  adapter.dispose();
});

test("browser RPC gives research calls a long, progress-refreshable timeout", async () => {
  const { BrowserRuntimeClient } = await load("hosted/runtime/browserRuntimeClient");
  const calls = [];
  const client = new BrowserRuntimeClient({ subscribe: () => () => {}, subscribeFailure: () => () => {},
    call: (command,payload,options) => calls.push({ command,payload,options }) },{ ownsTransport: false });
  await client.witness.replay({ audit_id: "id" });
  await client.verify.nullTest({ selector: "x" });
  assert.deepEqual(calls.map(c => c.payload.service),["witness","verify"]);
  assert.ok(calls.every(c => c.options.timeoutMs > 60_000));
  await client.dispose();
});

test("registered browser schemas preserve union branches and remove mutation tools after open", async () => {
  const registered = new Map();
  const provider = { registerTool(tool, { signal }) {
    registered.set(tool.name,tool);
    signal.addEventListener("abort",() => registered.delete(tool.name));
  } };
  const runtime = { mode: "browser", witness: { openAudit: () => ({ audit_id: "ticket" }) }, verify: {} };
  const adapter = new WebMcpAdapter({ provider, context: signal => ({ signal, runtime }) });
  await adapter.setTools(createWitnessTools());
  assert.equal(registered.size,8);
  for (const name of ["drowse_witness_open_audit","drowse_run_null_test"]) {
    const schema = registered.get(name).inputSchema;
    assert.equal("properties" in schema,false);
    for (const branch of schema.anyOf) assert.equal(branch.properties.request_id.type,"string");
  }
  await adapter.execute("drowse_witness_open_audit",{ workspace_revision: 1 });
  assert.deepEqual([...registered.keys()].sort(),["drowse_witness_replay","drowse_witness_sign","drowse_witness_verify"]);
  adapter.dispose();
});

test("unexpected fields and duplicate keys cannot be smuggled into the outer JSON", () => {
  assert.equal(verifyWitnessBundle({ ...bundle, extra: true }).status,"FAIL_TAMPER");
  const duplicate = '{"files":{},' + JSON.stringify(bundle).slice(1);
  assert.equal(verifyWitnessBundle(duplicate).status,"FAIL_TAMPER");
});
