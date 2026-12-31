import { test, after } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./research-fixture.mjs";

const { ctx, load, layer, stats, close } = await fixture();
after(close);
const { runEnvelope, runNullTest, runCounterbalanced, matchedNulls } = await load("hosted/runtime/melatonin/browserVerify");
const { arena, crossed, envelope, randomSource } = await load("lib/witness/metrics");
const { mahalanobisNorm, applySerializedInverse } = await load("hosted/runtime/browserCorePack");
const scan = { selector: "bright", prompts: ["Hello"], alphas: "0:0.5:0.25" };
const mock = forward => ({ ...ctx, runtime: { ...ctx.runtime, model: { ...ctx.runtime.model, forward } } });

test("relative entropy floor, absolute mode, identical generated prefix and post-write shift", async () => {
  const { result, capture } = await runEnvelope(ctx,scan);
  assert.deepEqual(result.points.map(p => p.zone),["safe","safe","safe"]);
  assert.equal(result.safe_max_alpha,0.5);
  assert.equal(capture.receipts[0].thresholds.entropy_floor_ratio,0.4);
  assert.equal(capture.receipts[0].thresholds.entropy_floor,0.5);
  assert.ok(result.points[1].target_shift > 0);
  assert.equal(result.points[1].mean_kl,0);
  assert.deepEqual(stats.forwards.slice(-2),[[3,4],[3,4]]);
  const absolute = await runEnvelope(ctx,{ ...scan, thresholds: { entropy_floor_ratio: null } });
  assert.equal(absolute.result.collapse_alpha,0);
  await assert.rejects(runEnvelope(ctx,{ ...scan, thresholds: { entropy_floor_ratio: 0.5 } }),/threshold/);
  assert.equal(stats.hooks + stats.sessions,0);
});

test("masked vocabulary slots contribute zero entropy and KL", async () => {
  const masked = mock(async (...args) => {
    const out = await ctx.runtime.model.forward(...args);
    out.logits.fill(-Infinity,2);
    return out;
  });
  const { capture, result } = await runEnvelope(masked,scan);
  for (const { scores } of capture.receipts) {
    assert.ok(Number.isFinite(scores.entropy) && scores.entropy > 0);
    assert.equal(scores.kl,0);
  }
  for (const point of result.points) {
    assert.ok(Number.isFinite(point.mean_entropy) && Number.isFinite(point.mean_kl));
  }
});

test("a NaN logit invalidates entropy and KL and signals collapse", async () => {
  const invalid = mock(async (...args) => {
    const out = await ctx.runtime.model.forward(...args);
    out.logits[2] = NaN;
    return out;
  });
  const { result } = await runEnvelope(invalid,scan);
  for (const point of result.points) {
    assert.deepEqual([point.mean_entropy,point.mean_kl,point.zone],[null,null,"collapse"]);
  }
});

test("reject non-array prompts and oversized null sweeps before compiling", async () => {
  const idle = { ...ctx, compile: () => assert.fail("unexpected compile") };
  const body = { ...scan, probe: "confidence" };
  await assert.rejects(runEnvelope(idle,{ ...scan, prompts: "Hi" }),/nonblank prompts/);
  await assert.rejects(runNullTest(idle,{ ...body, prompts: "Hi" }),/Choose prompts/);
  await assert.rejects(runNullTest(idle,{ ...body, n_nulls: 1000 }),/999/);
});

test("only omitted clause bias thresholds default to 0.25", () => {
  const row = { panels: Array(5).fill({ probabilities: [0.5,0.5] }) };
  const invalid = { ...row, clause_bias_threshold: null };
  assert.deepEqual(crossed([row]),crossed([{ ...row, clause_bias_threshold: 0.25 }]));
  assert.throws(() => crossed([invalid]),/finite|threshold/);
  assert.throws(() => crossed([row,invalid]),/finite|threshold/);
});

test("token weighting and overlapping trigrams count each token once", () => {
  const trial = (token_ids,kl) => ({ token_ids, alpha: 0, thresholds: { kl_ceiling: 2, entropy_floor: 0.5, repetition_ceiling: 0.5 },
    scores: { kl, nll: 2, entropy: 5, target_shift: null, naturalness_dist: null } });
  const point = envelope([trial([1],1),trial([2,2,2,2],2)]).points[0];
  assert.equal(point.mean_kl,0.6);
  assert.equal(point.repetition_rate,0.8);
  assert.equal(point.zone,"collapse");
});

test("99 rounded draws match the Mahalanobis norm and remove the neutral projection", () => {
  const draw = matchedNulls(layer,randomSource(17).draw);
  const dual = applySerializedInverse(layer.metric,layer.write);
  for (let i = 0; i < 99; i++) {
    const v = draw();
    assert.ok(Math.abs(mahalanobisNorm(layer.metric,v)/mahalanobisNorm(layer.metric,layer.write)-1) < 1e-4);
    assert.ok(Math.abs(v.reduce((s,x,j) => s+x*dual[j],0)) < 1e-5);
  }
  assert.throws(() => matchedNulls({ ...layer, write: new Float32Array(3) },Math.random),/Nonzero/);
});

test("live null arms share a baseline, preserve programs, count ties and free resources", async () => {
  const run = await runNullTest(ctx,{ ...scan, alpha: 0.25, positive: "y", negative: "n", capture: true });
  assert.equal(run.capture.receipts.length,101);
  assert.equal(run.result.null_deltas.length,99);
  assert.equal(run.result.p_value,1);
  assert.equal(run.result.percentile,0);
  assert.ok(Object.keys(run.capture.programs).length >= 99);
  assert.equal(stats.sessions + stats.hooks,0);
  assert.ok(stats.progress.length >= 101);
});

test("exact upper-tail counts and both significance cutoffs require positive lift", () => {
  const arm = p => ({ panels: [{ probabilities: [p,1-p] }] });
  for (const [ties,verdict] of [[0,"VERIFIED_CAUSAL"],[1,"BORDERLINE"],[4,"BORDERLINE"],[5,"INDISTINGUISHABLE_FROM_NULL"]]) {
    const result = arena([arm(0.5),arm(0.8),...Array.from({ length: 99 },(_,i) => arm(i < ties ? 0.8 : 0.6))]);
    assert.equal(result.p_value,(ties+1)/100);
    assert.equal(result.verdict,verdict);
  }
  assert.equal(arena([arm(0.8),arm(0.6),...Array(99).fill(arm(0.5))]).verdict,"INDISTINGUISHABLE_FROM_NULL");
});

function scoring(winners,width) {
  let call = 0;
  return mock(async () => {
    const logits = new Float32Array(32);
    const choices = width === 2 ? (call < 2 ? ["a","b"] : ["x","y"]) : (Math.floor(call/3)%2 ? ["X","Y","Z"] : ["a","b","c"]);
    const winner = winners[Math.floor(call++/width)];
    logits[choices[winner].charCodeAt(0)%32] = Math.log(8);
    return { logits };
  });
}
test("crossed S4 detects one-order bias and requires all four mappings", async () => {
  const { result } = await runCounterbalanced(scoring([0,1,0,0,1],2),{ protocol: "crossed_s4",
    items: [{ authoritative_value: "a", foil_value: "b", dest_x: "x", dest_y: "y" }] });
  assert.deepEqual([result.recall,result.s2_dir0,result.s2_dir1,result.s4,result.clause_bias_warning],[1,1,0,0,true]);
});

test("multi-foil resamples intact families, uses a strict item gate and exact sign flips", async () => {
  const items = ["one","two"].map(entity_family => ({ entity_family, authoritative_value: "a", query: "Which?",
    candidates: ["a","b","c"], destinations: ["X","Y","Z"] }));
  const { result } = await runCounterbalanced(scoring([0,1,0,2,0,1,0,2],3),{ protocol: "multi_foil", items });
  assert.ok(Math.abs(result.delta_specific-0.7)<1e-6);
  assert.deepEqual(result.ci95,[result.delta_specific,result.delta_specific]);
  assert.equal(result.p_value,0.25);
  const gated = await runCounterbalanced(scoring([1,1,0,2,0,1,0,2],3),{ protocol: "multi_foil", items });
  assert.equal(gated.result.recall,0.5);
  assert.equal(gated.result.delta_specific,result.delta_specific/2);
  assert.deepEqual(gated.result.ci95,[0,result.delta_specific]);
  assert.equal(gated.result.p_value,0.5);
  assert.equal(randomSource(0).draw(),0.8444218515250481);
});

test("failed envelope and scoring forwards release hooks and KV sessions", async () => {
  const bad = mock(async () => { throw new Error("failed forward"); });
  await assert.rejects(runEnvelope(bad,scan));
  await assert.rejects(runNullTest(bad,{ ...scan, positive: "a", negative: "b", n_nulls: 1 }));
  assert.equal(stats.hooks + stats.sessions,0);
});

test("grid syntax keeps negative observations and measures the zero baseline first", async () => {
  for (const alphas of ["linspace(-1,1,3)", "1,0,-1,1", "1:-1:-1"]) {
    const run = await runEnvelope(ctx,{ ...scan, alphas });
    assert.deepEqual(run.result.points.map(p => p.alpha),[-1,0,1]);
    assert.equal(run.capture.receipts[0].alpha,0);
  }
});

test("template panels preserve history and assistant prefix, and null probes read axis zero", async () => {
  const template = async () => ({ slot: "[X]", values: ["a","b"], contexts: [
    { turns: [{ role: "user", content: "Earlier" }, { role: "assistant", content: "OK" }, { role: "user", content: "Now" }], assistant: "Answer [X]" },
  ] });
  const run = await runCounterbalanced({ ...ctx, template, runtime: { ...ctx.runtime, tokenize: text => Array.from(text,c => c.charCodeAt(0)%32) } },{ protocol: "crossed_s4", template: "local/demo",
    items: [{ authoritative_value: "a", foil_value: "b", dest_x: "x", dest_y: "y" }] });
  const [panel] = run.capture.receipts[0].panels;
  assert.equal(panel.assistant_prefix,"Answer ");
  assert.equal(panel.prompt[0].content,"Earlier");
  assert.match(panel.prompt[2].content,/^Now\nOfficial/);
  const probe = await runNullTest(ctx,{ selector: "bright", probe: "confidence", prompts: ["Test"], n_nulls: 2 });
  assert.equal(probe.capture.receipts[1].panels[0].scores.confidence,0.75);
  assert.equal(probe.result.p_value,1);
});
