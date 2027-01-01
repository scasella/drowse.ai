import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture } from "./research-fixture.mjs";

const { ctx, stats, close, load } = await fixture();
const engine = name => load("hosted/runtime/melatonin/" + name);
const same = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} differs from ${b}`);
const identity = { n_layers: 1, backend: "webgpu", model_id: "fixture", dtype: "f16" };
const { model } = ctx.runtime;
const history = [];
// Real WASM programs, masks, generation loop, sampling and teacher forcing.
// The only fixture outputs are two known, finite, nontrivial distributions.
function setup() {
  Object.assign(ctx.runtime, {
    prefillChunkSize: 3, baseModel: false, maxSequence: 128,
    resetSession: () => assert.fail("The chat session must not be reset"),
    stopStrings: () => [], specialTokenIds: new Set(),
    tokenize: s => Array.from(s, c => c === "Y" ? 1 : c === "N" ? 0 : 7),
    decode: ids => Array.from(ids, id => id === 1 ? "Y" : id === 0 ? "N" : ".").join(""),
    renderPrompt: ({ input }) => {
      if (input.kind === "chat") {
        assert.equal(input.messages.length, 1);
        assert.equal(input.messages[0].role, "user");
      }
      const text = input.kind === "chat" ? input.messages[0].content : input.prompt;
      return { ids: [3, 4, 5, 6, 7, text.startsWith("I\n\n") ? 8 : 9, text.at(-1).charCodeAt(0) % 32] };
    },
  });
  const makeSession = model.newSession;
  model.newSession = () => {
    const session = makeSession();
    session.ids = [];
    session.reset = () => { session.ids = []; };
    history.push(session);
    return session;
  };
  const hook = model.prepareHooksFromWire;
  model.prepareHooksFromWire = json => {
    const h = hook(json);
    const writes = JSON.parse(json).actions.map(action => action.op !== "read");
    h.setActive = mask => { h.active = writes.some((write,i) => write && mask[i] !== 0); };
    return h;
  };
  model.forward = async (ids, { session, hooks, logits }) => {
    stats.forwards.push([...ids]);
    session.ids.push(...ids);
    const count = typeof logits === "object" ? logits.positions.length : logits === "last" ? 1 : logits === "all" ? ids.length : 0;
    const rows = new Float32Array(count * ctx.runtime.vocabSize).fill(-40);
    for (let r = 0; r < count; r++) rows.set(hooks?.active ? [0, 2] : [2, 0], r * ctx.runtime.vocabSize);
    return { logits: rows, reads: {} };
  };
  ctx.system = "This must never reach an arm.";
}
function clean() {
  assert.equal(stats.hooks, 0, "hooks released");
  assert.equal(stats.sessions, 0, "private KV sessions released");
}
try {
  const { depthBands, tokenComparison, omittedPrediction } = await engine("studyMetrics");
  const { runComparison } = await engine("browserCompare");
  const { runCalibration, selectCandidate } = await engine("browserCalibrate");
  const { readSetup, reportDocument } = await load("lib/compare/files");
  const { modelLabel, strengths } = await load("lib/compare/study");
  const { validateStudy } = await load("lib/compare/compareSpec");
  assert.equal(modelLabel(identity), "WebGPU · f16 · 1 layer");
  assert.deepEqual([...depthBands([0, 4, 8, 9], 10)], [["early", [0]], ["middle", [4]], ["late", [8,9]]]);
  assert.throws(() => depthBands([10], 10));
  const original = Float32Array.of(0, 0, -Infinity), changed = Float32Array.of(0, 2, -Infinity);
  const { row, entropy } = tokenComparison([original, changed], 0, String);
  const p = 1 / (1 + Math.exp(2));
  same(entropy[0], Math.log(2));
  same(entropy[1], -p * Math.log(p) - (1 - p) * Math.log(1 - p));
  same(row.kl[1], Math.log(2) - entropy[1]);
  same(row.observed.logprobs[1], Math.log(p));
  assert.deepEqual(row.top_ids, [0, 1]);
  assert.deepEqual(row.ranks, [1, 2]);
  assert.deepEqual(row.alternatives.map(t => t.token_id), [1]);
  assert.equal(omittedPrediction(original, 1).id, 0);
  for (const invalid of [[0, NaN], [Infinity, 1], [-Infinity, -Infinity]]) {
    assert.throws(() => tokenComparison([Float32Array.from(invalid)], 0, String));
  }
  assert.throws(() => tokenComparison([changed, Float32Array.of(1, 1, 0)], 0, String));

  setup();
  const selector = "local/demo%bright";
  const spec = { prompt: "One", steering: "0.1 " + selector, instruction: "I", max_tokens: 6, trace: "layers" };
  const result = await runComparison(ctx, spec, identity);
  clean();
  assert.deepEqual(result.conditions, ["base", "steered", "prompted"]);
  assert.deepEqual(result.replies.map(x => x.text), ["NNNNNN", "YYYYYY", "NNNNNN"]);
  assert.deepEqual(result.replies.map(x => x.shared_prefix), [6, 0, 6]);
  assert.deepEqual(result.effects[0].layers, [0]);
  assert.equal(history.length, 3 + 2 * 3 + 1, "identical paths are replayed only once");
  for (const i of [3, 6]) {
    const arms = history.slice(i, i + 3).map(s => s.ids);
    assert.deepEqual(arms[0], arms[1]);
    assert.notDeepEqual(arms[0].slice(0,7), arms[2].slice(0,7));
    for (const ids of arms) assert.deepEqual(ids.slice(7), Array(5).fill(i === 3 ? 0 : 1));
  }
  result.replies[1].tokens.forEach((t, i) => {
    assert.deepEqual(t.ranks, [2,1,2]);
    same(t.observed.logprobs[0], Math.log(p));
    same(result.effects[0].without_logprobs[i], t.observed.logprobs[0]);
    assert.equal(result.effects[0].without_top_ids[i], 0, "omitting the only write restores the unsteered prediction");
  });
  const early = stats.forwards.length;
  await assert.rejects(runComparison(ctx, { ...spec, max_tokens: 122 }, identity), /Shorten/);
  assert.equal(stats.forwards.length, early);
  ctx.runtime.baseModel = true;
  await assert.rejects(runComparison(ctx, spec, identity), /raw/);
  const raw = await runComparison(ctx, { prompt: "One", raw: true, max_tokens: 2, instruction: "I" }, identity);
  assert.deepEqual(raw.conditions, ["base", "prompted"]);
  assert.equal(raw.effects.length, 0);
  ctx.runtime.baseModel = false;
  clean();
  const cancellation = new AbortController();
  await assert.rejects(runComparison({ ...ctx, signal: cancellation.signal, progress(message) {
    if (message.startsWith("Replaying")) cancellation.abort();
  } }, spec, identity), { name: "AbortError" });
  clean();

  const cases = ["tune", "holdout"].flatMap((split, i) => ["target", "preserve"].map((kind, j) =>
    ({ prompt: "Prompt " + (2 * i + j), preferred: "Y", other: "N", split, kind })));
  const grid = { selector, cases, instruction: "I", alphas: [0.2, 0.1] };
  const pass = await runCalibration(ctx, grid, identity);
  assert.equal(pass.outcome, "passed");
  assert.equal(pass.selected, 1);
  assert.equal(pass.holdout.scores.length, 2);
  same(pass.holdout.gain, 1 - 2 * p);
  same(pass.holdout.advantage, 1 - 2 * p);
  assert.deepEqual(pass.holdout.scores.map(s => s.case_index), [2,3]);
  assert.equal(stats.progress.filter(s => s === "Held out · selected recipe").length, 1);
  assert.equal(selectCandidate(pass.candidates.map(x => ({ ...x, alpha: 1 }))), 0);
  clean();
  stats.progress.length = 0;
  history.length = 0;
  const none = await runCalibration(ctx, { ...grid, min_advantage: 0.99 }, identity);
  assert.equal(none.outcome, "no_match");
  assert.equal(none.holdout, null);
  assert.ok(history.every(s => s.ids[6] < "2".charCodeAt(0) % 32), "no held-out forward when no candidate qualifies");
  assert.ok(!stats.progress.some(s => s.startsWith("Held out")));
  const fail = await runCalibration(ctx, { ...grid, cases: cases.map((row, i) => i === 3 ? { ...row, preferred: "N", other: "Y" } : row) }, identity);
  assert.equal(fail.outcome, "failed");
  assert.equal(fail.holdout.regressions, 1);
  clean();
  const count = stats.forwards.length;
  await assert.rejects(runCalibration(ctx, { ...grid, cases: cases.map((r,i) => i === 2 ? { ...r, prompt: "Another 0" } : r) }, identity), /identical prompt tokens/);
  await assert.rejects(runCalibration(ctx, { ...grid, cases: cases.map(r => ({ ...r, preferred: "NY" })) }, identity), /prefix/);
  assert.equal(stats.forwards.length, count);
  const stop = new AbortController();
  await assert.rejects(runCalibration({ ...ctx, signal: stop.signal, progress(s) {
    if (s.startsWith("Testing 1")) stop.abort();
  } }, grid, identity), { name: "AbortError" });
  clean();

  // Only input settings cross the file boundary. A malicious value cannot
  // close the inert script element, add markup or become replacement text.
  const template = '<div id="viewer"><script type="application/json">__DROWSE_STUDY_DATA__</script>';
  const hostile = { ...result, spec: { ...spec, prompt: "</script><img src=x>$&" } };
  const html = reportDocument(template, hostile, true);
  assert.match(html, /data-blind/);
  assert.ok(!html.includes("<img") && html.includes("$&"));
  assert.deepEqual(readSetup(JSON.stringify(hostile)), { mode: "replies", spec: hostile.spec });
  assert.throws(() => reportDocument(template, pass, true));
  assert.throws(() => readSetup('{"format_version":2,"spec":{}}'));
  assert.deepEqual(strengths("0.01, 0.03, -0.11"), [0.01, 0.03, -0.11]);
  for (const invalid of [
    { prompt: "Only one arm" }, { prompt: "A", instruction: "B", trace: "bands" },
    { ...spec, max_tokens: 129 }, { ...spec, temperature: NaN }, { ...spec, run: true },
    { ...grid, cases: cases.map((r,i) => i < 2 ? { ...r, prompt: i ? "STRASSE" : "Straße" } : r) },
    { ...grid, cases: cases.slice(0,-1) }, { ...grid, alphas: Array(17).fill(0.1) },
    { ...grid, cases: cases.map((r,i) => i === 3 ? { ...r, prompt: " Prompt  ０ " } : r) },
  ]) assert.throws(() => validateStudy(invalid));
  const recorded = JSON.parse(await readFile(new URL("../src/report/gemma3-270m.json", import.meta.url)));
  const { readReport } = await load("report/readReport");
  for (const report of [recorded.comparison, recorded.calibration]) {
    assert.deepEqual(readReport(JSON.stringify(report)), report);
    assert.equal(report.model.backend, "webgpu");
    assert.deepEqual(readSetup(JSON.stringify(report)).spec, report.spec);
  }
  for (const mutate of [
    r => { r.comparison.replies[0].tokens[0].observed.logprobs.pop(); },
    r => { r.comparison.effects[0].without_top_text.length = 0; },
    r => { r.comparison.conditions.reverse(); },
    r => { r.calibration.candidates.splice(1, 1); },
    r => { r.calibration.holdout.scores[0].case_index = 0; },
    r => { r.calibration.selected = 500; },
  ]) {
    const broken = structuredClone(recorded);
    mutate(broken);
    const changed = ["comparison", "calibration"].find(k => JSON.stringify(broken[k]) !== JSON.stringify(recorded[k]));
    assert.throws(() => readReport(JSON.stringify(broken[changed])), /complete Drowse/);
  }
  console.log("Compare: exact distributions, aligned replay, omission, calibration isolation, cancellation and portable inputs passed");
} finally { await close(); }
