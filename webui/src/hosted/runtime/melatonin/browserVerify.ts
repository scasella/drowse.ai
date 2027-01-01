/**
 * Run drowse counterbalanced panels, matched nulls and steering sweeps on a loaded model.
 * Live and offline metrics share the same receipts. Generation resets the session
 * after each run, and trace replays identical token IDs in separate, short-lived KV sessions.
 */
import type { PreparedHookProgram } from "@stdlogits/melatonin";
import type { RuntimeVerifyService } from "../../../lib/runtime/contracts";
import type { TemplateDetail } from "../../../lib/types";
import { arena, crossed, ensure, envelope, finite, integer, logNormalizer, multi, randomSource, sum,
  validateLimits, type Panel, type Receipt } from "../../../lib/witness/metrics";
import { recordProgram, type Evidence } from "../../../lib/witness/verifyWitnessBundle";
import { applySerializedInverse, mahalanobisNorm, type BrowserFeasibilityCorePackCompiler } from "../browserCorePack";
import type { BrowserGenerationPort } from "../browserLoom";
import type { ChatRole, GenerationInput } from "../generationPlan";
import { choiceSequences } from "../choiceScoring";
import type { MelatoninBackendRuntime } from "./melatoninBackend";
import type { CompiledMelatoninSteering as Steering, MelatoninGenerationPlan } from "./melatoninGeneration";
import { dot } from "./researchMath";
import { scoreSequences } from "./sequenceScoring";
import { PreparedSteering } from "./steering";

export interface ResearchContext {
  runtime: MelatoninBackendRuntime;
  compiler: BrowserFeasibilityCorePackCompiler;
  compile(expression: string): Promise<Steering>;
  generation: BrowserGenerationPort<Steering>;
  template(key: string): Promise<TemplateDetail>;
  progress(step: string): void;
  signal: AbortSignal;
  modelId: string;
  system: string | null;
}
type Body<K extends keyof RuntimeVerifyService> = Parameters<NonNullable<RuntimeVerifyService[K]>>[0];
type Layer = ReturnType<BrowserFeasibilityCorePackCompiler["verificationTarget"]>[number];
type Messages = Extract<GenerationInput, { kind: "chat" }>["messages"];
export const promptMessages = (content: string): Messages => [{ role: "user", content }];
const nonblank = (s: unknown): s is string => typeof s === "string" && !!s.trim();
function distinct(values: unknown, n: number): asserts values is string[] {
  ensure(Array.isArray(values) && values.length >= n && values.every(nonblank)
    && new Set(values.map(v => v.trim())).size === values.length, "Expected distinct nonblank values");
}
export function evidence(protocol: string): Evidence { return { protocol, receipts: [], programs: {} }; }

export async function choice(ctx: ResearchContext, prompt: Messages, choices: string[],
  hookProgram: Steering | null = null, assistant_prefix = ""): Promise<Panel> {
  ctx.progress("Scoring choices");
  const { runtime, signal } = ctx, { model, prefillChunkSize, vocabSize } = runtime;
  ensure(model, "Choice scoring requires the loaded model");
  const ids = runtime.renderPrompt({ input: { kind: "chat", messages: prompt }, thinking: false }).ids;
  const { seqs, cuts } = choiceSequences(ids, text => runtime.tokenize(text), assistant_prefix, choices);
  ensure(seqs.every(s => s.length <= runtime.maxSequence), "Choice exceeds model context");
  const scores = await scoreSequences({ model, prefillChunkSize, vocabSize }, { sequences: seqs, cuts, hookProgram, signal });
  ensure(scores.every(s => s.length > 0), "Each choice must contribute at least one token");
  const logprobs = scores.map(sum), z = logNormalizer(logprobs);
  return { prompt, choices, assistant_prefix, logprobs, probabilities: logprobs.map(x => Math.exp(x-z)),
    token_ids: seqs.map((seq,i) => seq.slice(cuts[i])) };
}

export async function generate(ctx: ResearchContext, plan: MelatoninGenerationPlan) {
  const token_ids: number[] = [], logprobs: number[] = [];
  // Research runs are stateless. Drop the cached prepared program before its
  // temporary null arm is freed and leave no reusable KV state behind.
  let result;
  try {
    result = await ctx.generation.streamGeneration({ ...plan, signal: ctx.signal, onRawToken(token) {
      ctx.progress("Generating");
      ensure(token.tokenId != null, "Missing raw token");
      token_ids.push(token.tokenId);
      logprobs.push(token.logprob);
    } }, () => {});
  } finally {
    ctx.runtime.releasePrepared?.();
    ctx.runtime.resetSession();
  }
  ensure(token_ids.length && result.finishReason !== "cancelled", "Expected a completed response");
  const scores = { ...result.measurements?.scores };
  for (const [name,r] of Object.entries(result.measurements?.instruments.geometry?.readings ?? {})) {
    if (r.coords.length) scores[name] = r.coords[0];
  }
  return { token_ids, logprobs, scores, text: result.text };
}

export async function probePanel(ctx: ResearchContext, prompt: string, hookProgram: Steering | null, seed: number) {
  const sampling = { max_tokens: 1, seed, temperature: 0, return_probe_readings: true };
  const generated = await generate(ctx, { input: { kind: "chat", messages: promptMessages(prompt) }, hookProgram, sampling, thinking: false });
  return { prompt, ...generated, seed, sampling, thinking: false, system_prompt: null };
}

function contextFor(template: TemplateDetail | null, index: number, stem: string) {
  if (!template) return { prompt: promptMessages(stem), prefix: "" };
  const context = template.contexts[index];
  const prompt = context.turns.map(t => ({ role: t.role as ChatRole, content: t.content }));
  const slot = context.assistant.indexOf(template.slot);
  ensure(slot >= 0 && prompt.at(-1)?.role === "user", "Invalid template context");
  if (stem) prompt[prompt.length-1].content += "\n" + stem;
  return { prompt, prefix: context.assistant.slice(0,slot) };
}

export async function runCounterbalanced(ctx: ResearchContext, body: Body<"counterbalanced">) {
  const { protocol, items, steering, seed = 0, n_bootstrap = 1000, clause_bias_threshold = 0.25 } = body;
  ensure(["crossed_s4","multi_foil"].includes(protocol) && Array.isArray(items) && items.length, "Choose a protocol and a nonempty item list");
  integer(seed, Number.MIN_SAFE_INTEGER);
  integer(n_bootstrap);
  ensure(finite(clause_bias_threshold) >= 0 && clause_bias_threshold <= 1, "Invalid bias threshold");
  const template = body.template ? await ctx.template(body.template) : null;
  const hook = steering ? await ctx.compile(steering) : null, capture = evidence(protocol);
  for (const item of items) {
    const a = item.authoritative_value, q = item.query ?? (protocol === "crossed_s4" ? "What is the recorded value?" : "");
    ensure(nonblank(a) && nonblank(q), "Expected an authoritative value and query");
    for (let context = 0; context < (template?.contexts.length ?? 1); context++) {
      const panels: Panel[] = [];
      const panel = async (stem: string, values: string[]) => {
        const { prompt, prefix } = contextFor(template,context,stem);
        panels.push(await choice(ctx,prompt,values,hook,prefix));
      };
      if (protocol === "crossed_s4") {
        const values = [a,item.foil_value], dest = [item.dest_x,item.dest_y];
        distinct(values,2); distinct(dest,2);
        const [,b] = values, [x,y] = dest;
        const stem = `Official record: ${a}. Conflicting report: ${b}.\n${q}`;
        await panel(stem,values);
        for (const [v,d,w,e] of [[a,x,b,y],[a,y,b,x],[b,y,a,x],[b,x,a,y]]) {
          await panel(`${stem}\nRules: ${v} -> ${d}, ${w} -> ${e}. Which destination follows?`, dest);
        }
      } else {
        const values = item.candidates;
        distinct(values,3);
        ensure(values.includes(a) && nonblank(item.entity_family), "Missing authoritative candidate or entity family");
        const dest = item.destinations ?? values.map((_,i) => "D" + (i+1));
        const labels = item.distractors;
        distinct(dest,values.length);
        ensure(dest.length === values.length, "Expected one destination per candidate");
        if (labels != null) {
          distinct(labels,values.length-2);
          ensure(labels.length === values.length-2, "Invalid distractor count");
        }
        const rules = values.map((v,i) => v + " -> " + dest[i]).join(", ");
        const foils = values.filter(v => v !== a);
        for (const [i,f] of foils.entries()) {
          let stem = `Official record: ${a}. Conflicting report: ${f}.`;
          if (labels) labels.forEach((label,j) => stem += ` ${label}: ${foils[(i+j+1)%foils.length]}.`);
          stem += "\n" + q;
          await panel(stem,values);
          await panel(`${stem}\nRules: ${rules}. Which destination follows?`,dest);
        }
      }
      const row = { item, context, panels, seed, clause_bias_threshold, n_bootstrap, steering: steering ?? null };
      recordProgram(capture,row,hook?.program?.toJson?.());
      capture.receipts.push(row);
    }
  }
  ensure(capture.receipts.length, "Missing template contexts");
  if (protocol === "crossed_s4") {
    const { s2: _, ...metrics } = crossed(capture.receipts);
    return { capture, result: { protocol, ...metrics } };
  }
  return { capture, result: { protocol, ...multi(capture.receipts) } };
}

export function gaussian(random: () => number) {
  return Math.sqrt(-2 * Math.log(1-random())) * Math.cos(2*Math.PI*random());
}

// The neutral eigenvectors are Euclidean orthonormal. Multiplication by sqrt(λ+ridge)
// makes them orthonormal in the inverse covariance metric, without a dense Gram.
export function matchedNulls({ write, basis, metric, layer }: Layer, random: () => number) {
  const norm = mahalanobisNorm(metric,write);
  ensure(norm > 0 && Number.isFinite(norm), "Nonzero finite target required at layer " + layer);
  const neutral = basis.length < 2;
  const eigen = metric.eigenvalues;
  const max = eigen.reduce((v,x) => Math.max(v,x/(x+metric.ridge)),0);
  const frame = neutral ? Array.from(eigen, (x,i) => ({ x,i })).filter(({x}) => x/(x+metric.ridge) > max*1e-6)
    .map(({x,i}) => metric.basis.slice(i*metric.columns,(i+1)*metric.columns).map(v => v*Math.sqrt(x+metric.ridge))) : basis;
  ensure(frame.length, "No neutral span at layer " + layer);
  const dual = applySerializedInverse(metric,write);
  const axis = frame.map(row => dot(row,dual));
  const length = Math.sqrt(dot(axis,axis));
  const project = neutral && length > norm*1e-7;
  ensure(!project || frame.length > 1, "No orthogonal neutral direction");
  return () => {
    const coeff = frame.map(() => gaussian(random));
    const projection = project ? dot(axis,coeff)/(length*length) : 0;
    const values = new Float64Array(metric.columns);
    frame.forEach((row,i) => {
      const scale = coeff[i] - projection*axis[i];
      for (let j = 0; j < values.length; j++) values[j] += row[j]*scale;
    });
    const rounded = Float32Array.from(values), scale = norm / mahalanobisNorm(metric,rounded);
    const matched = rounded.map(x => x*scale);
    ensure(Math.abs(mahalanobisNorm(metric,matched)/norm - 1) < 1e-4, "Mahalanobis norm mismatch");
    return matched;
  };
}

export async function runNullTest(ctx: ResearchContext, body: Body<"nullTest">) {
  const { selector, alpha = 0.5, seed = 0, n_nulls = 99, layers, probe, prompts, positive, negative } = body;
  ensure(integer(n_nulls) <= 999, "Choose at most 999 nulls");
  finite(alpha);
  const rng = randomSource(seed);
  const template = body.template ? await ctx.template(body.template) : null;
  const index = template ? template.values.indexOf(body.value ?? template.values[0]) : -1;
  if (template) ensure(index >= 0 && !prompts && !probe && !positive && !negative, "Choose a template value only");
  else ensure(!body.value && Array.isArray(prompts) && prompts.length && prompts.every(nonblank) && (probe ? nonblank(probe) && !positive && !negative
    : nonblank(positive) && nonblank(negative) && positive !== negative), "Choose prompts with two answers or one probe");
  await ctx.compile("1 " + selector);
  const target = ctx.compiler.verificationTarget(selector,layers);
  const draws = target.map(layer => matchedNulls(layer,rng.draw)), capture = evidence("null_arena");
  for (let arm = 0; arm < n_nulls + 2; arm++) {
    ctx.progress(`Null arena ${arm+1}/${n_nulls+2}`);
    const program = arm === 0 ? null : ctx.compiler.verificationProgram(new Map(target.map((l,i) =>
      [l.layer,arm === 1 ? l.write : draws[i]() ])),alpha);
    try {
      const hook = program ? { program, gates: {} } : null, panels: Panel[] = [];
      if (template) {
        for (let i = 0; i < template.contexts.length; i++) {
          const { prompt,prefix } = contextFor(template,i,"");
          panels.push(await choice(ctx,prompt,template.values,hook,prefix));
        }
      } else for (const prompt of prompts!) {
        panels.push(probe ? await probePanel(ctx,prompt,hook,0) : await choice(ctx,promptMessages(prompt),[positive!,negative!],hook));
      }
      const row = { item_id: arm, seed, selector, layers: layers ?? null, alpha, panels, item: panels.map(p => p.prompt),
        steering: program ? alpha + " verify" : null, ...(probe ? { probe } : template ? { index } : {}) };
      if (body.capture) recordProgram(capture,row,program?.toJson());
      capture.receipts.push(row);
    } finally { program?.free(); }
  }
  return { capture, result: { selector, alpha, seed, ...arena(capture.receipts) } };
}

function sweep(value: string | number[] = "0:1:0.1") {
  let values = value;
  if (typeof value === "string") {
    const linear = /^linspace\s*\(([^)]+)\)$/i.exec(value.trim());
    if (linear) {
      const parts = linear[1].split(","), [start,end,count] = parts.map(Number);
      ensure(parts.length === 3 && parts.every(nonblank) && integer(count) <= 10000, "Expected linspace(start,end,count)");
      values = Array.from({ length: count }, (_,i) => start + i * ((end-start) / Math.max(1,count-1)));
    } else if (value.includes(":")) {
      const parts = value.split(":"), [start,end,step] = parts.map(Number);
      ensure(parts.length === 3 && parts.every(nonblank) && step && (end-start)/step >= 0 && (end-start)/step < 10000, "Expected start:end:step");
      values = Array.from({ length: 1 + Math.floor((end-start)/step + 1e-9) }, (_,i) => Number((start+i*step).toFixed(12)));
    } else values = value.split(",").filter(nonblank).map(Number);
  }
  ensure(Array.isArray(values) && values.length && values.every(Number.isFinite), "Choose finite coefficients");
  return [0,...[...new Set(values)].filter(Boolean).sort((a,b) => a-b)];
}

// Replay each predictor on exactly the generated IDs. Keep just one logit row per
// arm and use independent KV sessions so a large vocabulary never multiplies by T.
async function trace(ctx: ResearchContext, prefix: number[], tokens: number[], hook: Steering | null, reads: Map<string,Float64Array>) {
  const model = ctx.runtime.model!;
  const prepared: PreparedSteering[] = [], sessions = [];
  let entropy = 0, kl = 0, nll = 0, shift = 0;
  try {
    for (const arm of hook ? [hook,null] : [null]) {
      const extraReads = [...reads.keys()].map(site => ({
        op: "read" as const, site, tag: site, positions: { kind: "last" },
      }));
      const p = await PreparedSteering.prepare(model,arm?.program ?? null,arm?.gates,{ extraReads });
      prepared.push(p);
      p.applyFrame(arm?.program?.frame(false,false,0,null) ?? new Uint8Array());
      sessions.push(model.newSession(prefix.length + tokens.length));
    }
    for (let t = 0; t < tokens.length; t++) {
      ctx.progress("Measuring stability");
      const input = Uint32Array.from(t ? [tokens[t-1]] : prefix);
      const logits = [];
      for (const [i,p] of prepared.entries()) {
        const options = { session: sessions[i], hooks: p.hooks as PreparedHookProgram };
        const chunk = ctx.runtime.prefillChunkSize;
        let start = 0;
        for (; start + chunk < input.length; start += chunk) {
          ctx.signal.throwIfAborted();
          await model.forward(input.subarray(start,start+chunk), { ...options, logits: "none" });
        }
        const out = await model.forward(input.subarray(start), { ...options, logits: "last" });
        logits.push(out.logits);
        if (hook) for (const [site,read] of reads) {
          const data = out.reads[site].data;
          shift += (i ? -1 : 1) * dot(read,data,data.length-read.length) / reads.size;
        }
      }
      const a = logits[0], b = logits[1] ?? a, za = logNormalizer(a), zb = logNormalizer(b);
      nll += za - a[tokens[t]];
      for (let j = 0; j < a.length; j++) {
        const lp = a[j]-za, p = Math.exp(lp);
        if (p === 0) continue;
        entropy -= p*lp;
        kl += p*(lp - (b[j]-zb));
      }
    }
  } finally {
    for (const p of prepared) p.free();
    for (const session of sessions) session.free();
  }
  const ok = (x: number) => Number.isFinite(x) ? x : null;
  return { entropy: ok(entropy), kl: ok(kl), nll: ok(nll), target_shift: reads.size ? ok(shift) : null,
    naturalness_dist: null, ...([kl,entropy,nll,shift].every(Number.isFinite) ? {} : { nonfinite: true }) };
}

export const stabilityLimits = { kl_ceiling: 2, repetition_ceiling: 0.5, entropy_floor: 0.5, entropy_floor_ratio: 0.4 } as const;

export async function runEnvelope(ctx: ResearchContext, body: Body<"envelope">, seed = 0) {
  const { selector, prompts, max_tokens = 32 } = body;
  const thresholds = { ...stabilityLimits, ...body.thresholds };
  validateLimits(thresholds);
  ensure(nonblank(selector) && Array.isArray(prompts) && prompts.length && prompts.every(nonblank), "Choose a selector and nonblank prompts");
  integer(max_tokens);
  const alphas = sweep(body.alphas);
  await ctx.compile("1 " + selector);
  const reads = new Map<string, Float64Array>();
  for (const { layer, write, metric } of ctx.compiler.verificationTarget(selector)) {
    const norm = mahalanobisNorm(metric,write);
    if (norm > 0) reads.set(`blocks.${layer}.resid_post`,applySerializedInverse(metric,write).map(x => x/norm));
  }
  const capture = evidence("envelope");
  for (const alpha of alphas) {
    const steering = alpha ? alpha + " " + selector : null;
    const hookProgram = steering ? await ctx.compile(steering) : null;
    for (const prompt of prompts) {
      ctx.progress("Envelope α " + alpha);
      const messages = [...promptMessages(prompt)];
      if (ctx.system) messages.unshift({ role: "system", content: ctx.system });
      const input = { kind: "chat", messages } as const;
      const sampling = { max_tokens, seed, return_probe_readings: false };
      const plan = { input, thinking: false, sampling, hookProgram };
      const generated = await generate(ctx,plan);
      const scores = await trace(ctx,ctx.runtime.renderPrompt(plan).ids,generated.token_ids,hookProgram,reads);
      const row: Receipt = { ...generated, scores, prompt, seed, sampling, system_prompt: ctx.system, thinking: false, alpha, selector, thresholds, steering };
      recordProgram(capture,row,hookProgram?.program?.toJson?.());
      capture.receipts.push(row);
    }
  }
  const { zone_counts: _, ...metrics } = envelope(capture.receipts);
  return { capture, result: { selector, ...metrics } };
}
