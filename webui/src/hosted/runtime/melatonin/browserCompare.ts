/** Stateless, same-prefix experiments on the loaded WebGPU model.
 *
 * Use the normal sampler and drowse-core program. Sessions and masks belong
 * only to this run. The chat's KV prefix, conversation, cast, instruments
 * and next random draw never participate. Only reduced rows cross the worker.
 */
import type { MelatoninModel, MelatoninSession, PreparedHookProgram } from "@stdlogits/melatonin";
import type { ComparedReply, CompareSpec, ComparisonReport, LayerEffect, StudyModel, TokenComparison } from "../../../lib/types";
import { ensure, mean, repeated, stabilityZone } from "../../../lib/witness/metrics";
import { sharedTokenPrefix } from "../choiceScoring";
import type { GenerationInput } from "../generationPlan";
import { promptMessages, stabilityLimits, type ResearchContext } from "./browserVerify";
import { streamMelatoninGeneration, type CompiledMelatoninSteering, type MelatoninGenerationEngine } from "./melatoninGeneration";
import { PreparedSteering } from "./steering";
import { depthBands, omittedPrediction, requireStudy, tokenComparison } from "./studyMetrics";

type Condition = ComparedReply["condition"];
type Settings = Required<CompareSpec>;

interface Arm {
  name: Condition;
  input: GenerationInput;
  prefix: number[];
  steering: CompiledMelatoninSteering | null;
  prepared: PreparedSteering | null;
}

function armsFor(ctx: ResearchContext, spec: Settings, steering: CompiledMelatoninSteering | null): Arm[] {
  function arm(name: Condition, prompt: string, hook: CompiledMelatoninSteering | null = null): Arm {
    const input: GenerationInput = spec.raw ? { kind: "raw", prompt } : { kind: "chat", messages: promptMessages(prompt) };
    const { ids } = ctx.runtime.renderPrompt({ input, thinking: false });
    requireStudy(ids.length, "The prompt produced no tokens.");
    requireStudy(ids.length + spec.max_tokens <= ctx.runtime.maxSequence,
      `The ${name} prompt and reply need ${ids.length + spec.max_tokens} tokens. Shorten them to fit ${ctx.runtime.maxSequence}.`);
    return { name, input, prefix: ids, steering: hook, prepared: null };
  }
  const arms = [arm("base", spec.prompt)];
  if (steering) arms.push(arm("steered", spec.prompt, steering));
  if (spec.instruction) arms.push(arm("prompted", `${spec.instruction}\n\n${spec.prompt}`));
  return arms;
}

function checkSteering(steering: CompiledMelatoninSteering, raw: boolean) {
  requireStudy(raw || !steering.activeRole, "Choose steering without a role override to keep the chat header fixed.");
  const { program, gates } = steering;
  requireStudy(program && !program.isEmpty, "Choose a nonempty steering recipe.");
  const reads = program.reads();
  for (const source of program.gateSources()) {
    const probe = reads[source.read].probe;
    requireStudy(gates.residual?.has(probe) || gates.units?.has(probe), `Attach the gate's probe first: ${probe}`);
  }
  return program;
}

async function writeReply(ctx: ResearchContext, model: MelatoninModel, arm: Arm, spec: Settings, label: string) {
  const { runtime, signal } = ctx;
  const ids: number[] = [];
  const session = model.newSession(arm.prefix.length + spec.max_tokens);
  try {
    // A generation owns a small separate KV session, never the workbench's
    // prepared hooks or reusable prefix. The regular loop drives every frame.
    const engine: MelatoninGenerationEngine = {
      vocabSize: runtime.vocabSize, maxSequence: runtime.maxSequence, prefillChunkSize: runtime.prefillChunkSize,
      stopTokenIds: runtime.stopTokenIds, specialTokenIds: runtime.specialTokenIds, wordlessTokenIds: runtime.wordlessTokenIds,
      renderPrompt: () => ({ ids: arm.prefix, thinking: false }),
      stopStrings: (plan, stop) => runtime.stopStrings(plan, stop),
      decode: tokens => runtime.decode(tokens),
      resetSession: () => session.reset(),
      prepareSteering: async () => arm.prepared,
      forward: async (tokens, hooks, logits) => {
        signal.throwIfAborted();
        const out = await model.forward(Uint32Array.from(tokens), {
          session, hooks: hooks ? hooks as PreparedHookProgram : undefined, logits,
        });
        return { logits: logits === "none" ? null : out.logits, reads: out.reads };
      },
    };
    const result = await streamMelatoninGeneration(engine, {
      input: arm.input, thinking: false, hookProgram: arm.steering, signal,
      sampling: { max_tokens: spec.max_tokens, temperature: spec.temperature, seed: spec.seed, top_p: 1, top_k: 0,
        return_probe_readings: false },
      onRawToken(row) {
        ensure(row.tokenId !== null, "Missing generated token ID.");
        ids.push(row.tokenId);
        ctx.progress(`${label} · token ${ids.length}`);
      },
    }, () => {});
    signal.throwIfAborted();
    ensure(result.finishReason !== "cancelled", "Experiment stopped.");
    requireStudy(ids.length, `The ${arm.name} reply ended before the first token. Try a different prompt or strength.`);
    return { ids, text: result.text, finish_reason: result.finishReason };
  } finally {
    session.free();
  }
}

/** Walk the selected path with a separate KV cache per arm. Each forward
 * consumes the observed IDs, never its own preferred alternative. Prefill
 * ends on the row predicting token zero. Decode frame t predicts token t.
 * Up to four rows share melatonin's vector kernel on static programs.
 * Time controls, curved state and gates keep one forward per position. */
async function replay(
  ctx: ResearchContext, model: MelatoninModel, arms: Arm[], ids: number[], label: string,
  visit: (rows: Float32Array[], token: number) => void,
) {
  const { signal, runtime } = ctx, width = runtime.vocabSize, chunk = runtime.prefillChunkSize;
  const sessions: MelatoninSession[] = [];
  const stepped = arms.some(({ steering }) => {
    const program = steering?.program;
    return program && (program.controls.length > 1 || program.stateLens?.length || program.gateSources().length);
  });
  try {
    for (const arm of arms) {
      arm.prepared?.reset();
      sessions.push(model.newSession(arm.prefix.length + ids.length));
    }
    for (let t = 0; t < ids.length;) {
      signal.throwIfAborted();
      ctx.progress(`${label} · ${t + 1}/${ids.length} tokens`);
      const count = t === 0 || stepped ? 1 : Math.min(4, chunk, ids.length - t);
      const block: Float32Array[] = [];
      for (const [i, { prepared, prefix }] of arms.entries()) {
        const input = t === 0 ? prefix : ids.slice(t - 1, t - 1 + count);
        for (let offset = 0; offset < input.length; offset += chunk) {
          signal.throwIfAborted();
          const end = Math.min(offset + chunk, input.length), last = end === input.length;
          prepared?.begin({ prefill: t === 0, endsPrompt: t === 0 && last, rows: end - offset, genStep: t, thinking: false });
          const out = await model.forward(Uint32Array.from(input.slice(offset, end)), {
            session: sessions[i], hooks: prepared?.hooks as PreparedHookProgram | undefined,
            logits: !last ? "none" : count === 1 ? "last" : "all",
          });
          if (!last) continue;
          if (prepared?.hasGates) await prepared.score(out.reads);
          ensure(out.logits.length === count * width, "Incomplete WebGPU replay.");
          block.push(out.logits);
        }
      }
      signal.throwIfAborted();
      for (let row = 0; row < count; row++) {
        visit(block.map(logits => logits.subarray(row * width, (row + 1) * width)), ids[t + row]);
      }
      t += count;
    }
  } finally {
    for (const session of sessions) session.free();
  }
}

async function trace(
  ctx: ResearchContext, model: MelatoninModel, arm: Arm, ids: number[], mode: Settings["trace"],
  text: (id: number) => string,
): Promise<LayerEffect[]> {
  const writes = Array.from(arm.steering?.program?.layers?.() ?? []);
  requireStudy(writes.length && arm.prepared, "The current recipe has no active layers to trace.");
  const groups = mode === "layers" ? writes.map(layer => [layer]) : [...depthBands(writes, model.info.num_layers).values()];
  const effects: LayerEffect[] = [];
  for (const [index, layers] of groups.entries()) {
    ctx.signal.throwIfAborted();
    arm.prepared.omitWrites(layers);
    const effect: LayerEffect = { layers, without_logprobs: [], without_top_ids: [], without_top_text: [], without_top_logprobs: [] };
    const label = `Tracing the steered reply · group ${index + 1}/${groups.length}`;
    await replay(ctx, model, [arm], ids, label, ([logits], token) => {
      const row = omittedPrediction(logits, token);
      effect.without_logprobs.push(row.observed);
      effect.without_top_ids.push(row.id);
      effect.without_top_text.push(text(row.id));
      effect.without_top_logprobs.push(row.top);
    });
    effects.push(effect);
  }
  return effects;
}

export async function runComparison(ctx: ResearchContext, input: CompareSpec, identity: StudyModel): Promise<ComparisonReport> {
  const spec: Settings = {
    prompt: input.prompt, steering: input.steering ?? null, instruction: input.instruction ?? null,
    raw: input.raw ?? false, temperature: input.temperature ?? 0, seed: input.seed ?? 0,
    max_tokens: input.max_tokens ?? 96, trace: input.trace ?? "off",
  };
  ctx.signal.throwIfAborted();
  const model = ctx.runtime.model;
  requireStudy(model, "Open a WebGPU model to compare replies.");
  requireStudy(!ctx.runtime.baseModel || spec.raw, "Choose raw completions for a base model.");
  const steering = spec.steering ? await ctx.compile(spec.steering) : null;
  const program = steering ? checkSteering(steering, spec.raw) : null;
  const arms = armsFor(ctx, spec, steering);
  const replies: ComparedReply[] = [];
  const labels = new Map<number, string>();
  const text = (id: number) => {
    if (!labels.has(id)) labels.set(id, ctx.runtime.decode([id]));
    return labels.get(id)!;
  };
  const prepared = program ? await PreparedSteering.prepare(model, program, steering!.gates) : null;
  try {
    if (prepared) arms[1].prepared = prepared;
    const answers = [];
    for (const [i, arm] of arms.entries()) {
      ctx.signal.throwIfAborted();
      const label = `Writing reply ${i + 1}/${arms.length}`;
      ctx.progress(label);
      answers.push(await writeReply(ctx, model, arm, spec, label));
    }
    const paths = new Map<string, { tokens: TokenComparison[]; entropy: number[] }>();
    for (const [i, { ids, text: response, finish_reason }] of answers.entries()) {
      const key = ids.join(",");
      if (!paths.has(key)) {
        const tokens: TokenComparison[] = [], entropy = arms.map(() => 0);
        await replay(ctx, model, arms, ids, `Replaying answer ${i + 1}/${arms.length}`, (rows, token) => {
          const reading = tokenComparison(rows, token, text);
          tokens.push(reading.row);
          reading.entropy.forEach((h, k) => { entropy[k] += h; });
        });
        paths.set(key, { tokens, entropy });
      }
      const { tokens, entropy } = paths.get(key)!;
      const mean_kl = mean(tokens.map(t => t.kl[i])), mean_entropy = entropy[i] / ids.length;
      const repetition_rate = repeated(ids) / ids.length;
      const limits = stabilityLimits;
      const floor = Math.min(limits.entropy_floor, (replies[0]?.mean_entropy ?? mean_entropy) * limits.entropy_floor_ratio);
      replies.push({
        text: response, finish_reason, condition: arms[i].name, tokens, mean_kl, mean_entropy, repetition_rate,
        zone: stabilityZone(limits, floor, mean_kl, mean_entropy, repetition_rate),
        shared_prefix: sharedTokenPrefix(answers[0].ids, ids), prompt_tokens: arms[i].prefix.length,
      });
    }
    const effects = spec.trace === "off" ? [] : await trace(ctx, model, arms[1], answers[1].ids, spec.trace, text);
    ctx.signal.throwIfAborted();
    return { format_version: 1, model: identity, spec, conditions: arms.map(a => a.name), replies, effects };
  } finally {
    prepared?.free();
  }
}
