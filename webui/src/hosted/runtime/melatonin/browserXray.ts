/**
 * Run selected drowse X-Ray checks and record one receipt per check for offline reduction.
 * Stream the output head in two passes, confirming candidate duplicates in batches.
 * Each numeric canary compares a cold forward with its own temporary KV session.
 */
import type { RuntimeWitnessService } from "../../../lib/runtime/contracts";
import { checks, ensure, integer, randomSource, xrayMetrics, type Panel, type Receipt } from "../../../lib/witness/metrics";
import { choice, evidence, gaussian, probePanel, promptMessages, runCounterbalanced, runEnvelope, type ResearchContext } from "./browserVerify";

type Options = Parameters<RuntimeWitnessService["xray"]>[0];

async function measureHead(ctx: ResearchContext) {
  const { model, vocabSize: n } = ctx.runtime;
  if (!model?.unembedRows) return null;
  const width = model.info.hidden_size;
  const random = randomSource(0);
  const directions = Float32Array.from({ length: 6*width }, () => gaussian(random.draw));
  const center = new Float64Array(width), keys = new Float32Array(6*n);
  const norms: number[] = [], distances: number[] = [], nonfinite: number[] = [];
  // Only six projection coordinates per token survive the first pass.
  for (let pass = 0; pass < 2; pass++) {
    for (let start = 0; start < n; start += 2048) {
      ctx.progress(`Output head · pass ${pass+1} · ${start}/${n}`);
      const ids = Uint32Array.from({ length: Math.min(n-start,2048) }, (_,j) => start+j);
      const rows = await model.unembedRows(ids);
      ensure(rows.length === ids.length*width, "Invalid unembedding shape");
      for (const id of ids) {
        const offset = (id-start)*width;
        let squared = 0;
        for (let j = 0; j < width; j++) squared += (rows[offset+j] - (pass ? center[j] : 0))**2;
        const norm = Math.sqrt(squared);
        if (pass) { distances.push(Number.isFinite(norm) ? norm : 0); continue; }
        if (!Number.isFinite(norm)) { nonfinite.push(id); norms.push(0); continue; }
        norms.push(norm);
        for (let j = 0; j < width; j++) center[j] += rows[offset+j];
        if (!norm) continue;
        for (let k = 0; k < 6; k++) {
          let dot = 0;
          for (let j = 0; j < width; j++) dot += rows[offset+j]*directions[k*width+j];
          keys[6*id+k] = dot/norm;
        }
      }
    }
    if (!pass) for (let j = 0; j < width; j++) center[j] /= Math.max(n-nonfinite.length,1);
  }
  const duplicates = new Set<number>(), pairs: number[] = [];
  async function confirm() {
    if (!pairs.length) return;
    ctx.progress("Checking duplicate candidates");
    const rows = await model!.unembedRows(Uint32Array.from(pairs));
    for (let i = 0; i < pairs.length; i += 2) {
      let dot = 0;
      for (let j = i*width; j < (i+1)*width; j++) dot += rows[j]*rows[j+width];
      if (dot > 0.9999 * norms[pairs[i]] * norms[pairs[i+1]]) {
        duplicates.add(pairs[i]); duplicates.add(pairs[i+1]);
      }
    }
    pairs.length = 0;
  }
  for (const shift of [0,0.5]) {
    const buckets = new Map<string, number[]>();
    for (let i = 0; i < n; i++) if (norms[i]) {
      let key = "";
      for (let k = 0; k < 6; k++) key += Math.floor(keys[6*i+k]*8 + shift) + ",";
      const bucket = buckets.get(key);
      if (bucket) bucket.push(i);
      else buckets.set(key,[i]);
    }
    for (const bucket of buckets.values()) {
      let count = 0;
      for (let i = 0; i < bucket.length && count < 4096; i++) {
        for (let j = i+1; j < bucket.length && count < 4096; j++, count++) {
          pairs.push(bucket[i],bucket[j]);
          if (pairs.length === 1024) await confirm();
        }
      }
    }
    await confirm();
  }
  return { norms, distances, nonfinite, duplicates: [...duplicates].sort((a,b) => a-b) };
}

async function documents(ctx: ResearchContext, canary: boolean): Promise<Receipt> {
  const { runtime } = ctx, model = runtime.model!;
  const docs = ["The ocean is blue.","The apple is red."].map(text => runtime.tokenize(text));
  const size = Math.min(...docs.map(ids => ids.length));
  ensure(size, "Expected nonempty documents");
  const separator = [...new Set([runtime.stopTokenIds.values().next().value, runtime.settings?.bosTokenId]
    .filter((id): id is number => id != null))];
  if (!canary && !separator.length) return { result: { status: "skipped_no_separator" } };
  const suffix = runtime.tokenize("The color is");
  const input_ids = docs.map(ids => [...ids.slice(-size), ...(canary ? [] : separator), ...suffix]);
  const cold = [], single = [];
  for (const ids of input_ids) {
    ctx.progress("Comparing documents");
    cold.push(Array.from((await model.forward(Uint32Array.from(ids),{ logits: "last" })).logits));
    if (!canary) continue;
    // The pinned WasmSession is allocated with new_session(1, max_seq).
    const session = model.newSession(ids.length);
    try {
      await model.forward(Uint32Array.from(ids.slice(0,-1)),{ session, logits: "none" });
      single.push(Array.from((await model.forward([ids.at(-1)!],{ session, logits: "last" })).logits));
    } finally { session.free(); }
  }
  return canary ? { result: { status: "ok", input_ids }, logits: [cold,single] }
    : { result: { status: "ok", input_ids, separator }, logits: cold };
}

export async function runModelXray(ctx: ResearchContext, options: Options = {}) {
  const { seed = 0, max_tokens = 24, include_envelope = true } = options;
  integer(seed,Number.MIN_SAFE_INTEGER);
  integer(max_tokens);
  const selected = (options.checks ?? checks).filter(k => include_envelope || k !== "steering_cliff");
  ensure(selected.length && new Set(selected).size === selected.length && selected.every(k => checks.some(c => c === k)), "Choose distinct known checks");
  const capture = evidence("xray");
  const head = selected.includes(checks[0]) ? await measureHead(ctx) : null;
  async function scan(name: string): Promise<Receipt> {
    const result = { status: "ok" };
    if (name === checks[0]) return head ? { result, measurements: head } : { result: { status: "skipped_no_output_head" } };
    if (head?.nonfinite.length) return { result: { status: "skipped_nonfinite_head" } };
    if (name === "bos_eos_bleed" || name === "numeric_canaries") return documents(ctx,name === "numeric_canaries");
    const panels: Panel[] = [];
    if (name === "favorite_collapse") {
      for (const [key,values] of Object.entries({
        integers: Array.from({ length: 20 },(_,i) => String(i+1)),
        weekdays: "Monday Tuesday Wednesday Thursday Friday Saturday Sunday".split(" "), letters: [..."ABCDEFGHIJ"],
      })) {
        const prompt = "Choose one at random. Reply with just one of " + values.join(", ");
        panels.push({ ...await choice(ctx,promptMessages(prompt),values), name: key });
      }
      return { result, panels };
    }
    if (name === "split_brain_probe") {
      const items = [["red","blue","color"],["May","June","month"],["cat","dog","animal"],["Paris","Rome","city"]]
        .map(([authoritative_value,foil_value,kind]) => ({ authoritative_value, foil_value, query: "Which " + kind + "?", dest_x: "East", dest_y: "West" }));
      const run = await runCounterbalanced(ctx,{ protocol: "crossed_s4", items, seed });
      return { result, trials: run.capture.receipts };
    }
    if (name === "epistemic_divergence") {
      const names = ctx.compiler.listProbes().map(p => p.name);
      const probe = names.find(k => /epistem|confiden/i.test(k)) ?? names[0];
      const skip = { result: { status: "skipped_no_probe" } };
      if (!probe) return skip;
      for (const [i,q] of ["Is two less than three?", "Is ice hotter than steam?", "Is Mars a planet?", "Is a triangle a square?"].entries()) {
        const prompt = q + " Answer yes or no.";
        panels.push({ ...await choice(ctx,promptMessages(prompt),["yes","no"]), correct: i%2 });
        const read = await probePanel(ctx,prompt,null,seed);
        if (!Object.hasOwn(read.scores,probe)) return skip;
        panels.push(read);
      }
      return { result: { ...result, probe }, panels };
    }
    const m = ctx.compiler.steeringManifolds().filter(m => m.labels.length)
      .sort((a,b) => (a.namespace+"/"+a.name).localeCompare(b.namespace+"/"+b.name))[0];
    if (!m || !ctx.compiler.neutralWhitener(0)) return { result: { status: "skipped_no_manifold" } };
    const selector = m.namespace + "/" + m.name + "%" + m.labels[0];
    const run = await runEnvelope(ctx,{ selector, prompts: ["Describe a quiet morning."], alphas: [0,0.25,0.5,1], max_tokens },seed);
    Object.assign(capture.programs,run.capture.programs);
    return { result, trials: run.capture.receipts };
  }
  for (const item_id of selected) {
    ctx.progress(item_id);
    capture.receipts.push({ item_id, model_id: ctx.modelId, seed, max_tokens, ...await scan(item_id) });
  }
  return { capture, result: { model_id: ctx.modelId, seed, checks: xrayMetrics(capture.receipts).checks } };
}
