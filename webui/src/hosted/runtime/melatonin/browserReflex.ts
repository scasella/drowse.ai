/**
 * Apply drowse reflex rules to generated tokens and calibrated probe readings.
 * Streaks and events belong to one generation. Backfill aligns readings by raw
 * token index and publishes them together only if the Loom revision still matches.
 */
import type { RuntimeCompilerService } from "../../../lib/runtime/contracts";
import type { BackfillReport, DivergenceReport, LoomNodeJSON, MeasurementsEnvelopeJSON, ProbeReadingJSON,
  ReflexEvent, ReflexSpec, TokenAltJSON } from "../../../lib/types";
import { wholeEnvelope } from "../../../lib/tokenRows";
import { ensure, mean } from "../../../lib/witness/metrics";
import type { BrowserLoomRuntime } from "../browserLoom";
import { aggregateMeasurements, rowMeasurements } from "../measurementRows";
import { topKIndices } from "./drowseSampler";
import { probeReadingJson } from "./geometryReads";
import { buildMeasurements } from "./instrumentReads";
import type { CompiledMelatoninSteering } from "./melatoninGeneration";
import type { ResearchContext } from "./browserVerify";
import { capturePositions, lastContent } from "./researchCapture";

const gap = (p: number,z: number,mu: number,sigma: number) => p - .5 - .5*Math.tanh((z-mu)/sigma/2);
type Loom = BrowserLoomRuntime<CompiledMelatoninSteering>;
type Calibration = Partial<Parameters<RuntimeCompilerService["divergence"]>[0]>;

export function computeDivergence(probabilities: (number|null)[], scores: (number|null)[],
  { mu = 0, sigma = 1, conf_floor = .8, doubt_ceiling = 0 }: Calibration = {}): DivergenceReport {
  ensure(probabilities.length === scores.length && [mu,sigma,conf_floor,doubt_ceiling].every(Number.isFinite) &&
    sigma > 0 && conf_floor >= 0 && conf_floor <= 1, "Invalid calibration or unequal trace lengths");
  const spans: DivergenceReport["spans"] = [], valid: number[] = [];
  let flagged_tokens = 0;
  const divergence = scores.map((z,i) => {
    const p = probabilities[i];
    ensure((p === null || (Number.isFinite(p) && p>=0 && p<=1)) && (z === null || Number.isFinite(z)), "Invalid trace");
    if (p === null || z === null) return null;
    const value = gap(p,z,mu,sigma);
    valid.push(value);
    if (p >= conf_floor && z <= doubt_ceiling) {
      flagged_tokens++;
      const prev = spans.at(-1);
      if (prev?.end === i) {
        prev.end++;
        prev.peak_divergence = Math.max(prev.peak_divergence,value);
      } else spans.push({ start:i, end:i+1, peak_divergence:value });
    }
    return value;
  });
  return { spans, divergence, flagged_tokens, scored_tokens: valid.length,
    mean_divergence: valid.length ? mean(valid) : null, peak_divergence: valid.length ? valid.reduce((a,b) => Math.max(a,b)) : null };
}

export function divergence(loom: Loom, input: Calibration | string, probe?: string) {
  const body = typeof input === "string" ? { node_id:input, probe_name:probe } : input;
  const name = body.probe_name;
  ensure(name && body.node_id, "Specify a node and a geometry probe");
  const rows = loom.probePath(body.node_id).nodes.at(-1)?.tokens ?? [];
  return computeDivergence(body.p_token ?? rows.map(row => row.logprob == null ? null : Math.exp(Math.min(0, row.logprob))),
    rows.map(row => row.measurements?.instruments.geometry?.readings[name]?.coords[0] ?? row.measurements?.scores?.[name] ?? null),body);
}

export class ReflexRun {
  readonly events: ReflexEvent[] = [];
  private readonly streaks: number[];
  constructor(private readonly rules: ReflexSpec[]) {
    ensure(Array.isArray(rules) && rules.length <= 16, "Expected at most 16 reflex rules");
    this.streaks = rules.map(({ kind, probe, action="stop", k=2, window=32, patience=3, threshold=0,
      mu=0, sigma=1, divergence_threshold, repetition_threshold=.5, entropy_floor=0, pulse_temperature=1.5 }) => {
      ensure(["anti_collapse","verify_pause","branch_on_doubt"].includes(kind) &&
        (kind === "anti_collapse" || probe?.trim()) && (action === "stop" || (action === "pulse" && kind === "anti_collapse")) &&
        [k,window,patience].every(Number.isSafeInteger) && k>=1 && k<=64 && window>=4 && patience>=1 &&
        (divergence_threshold == null || Number.isFinite(divergence_threshold)) &&
        [threshold,mu,sigma,repetition_threshold,entropy_floor,pulse_temperature].every(Number.isFinite) &&
        sigma>0 && entropy_floor>=0 && repetition_threshold>=0 && repetition_threshold<=1 && pulse_temperature>0,
        "Invalid reflex rule, probe or calibration");
      return 0;
    });
  }

  observe(tokens: number[], entropy: number, p_token: number, scores: Record<string,number>) {
    let pulse: ReflexEvent | undefined;
    for (const [i,rule] of this.rules.entries()) {
      const { kind, probe, action="stop", window=32, patience=3 } = rule;
      const event: ReflexEvent = { kind, action, entropy, p_token, position:tokens.length-1, token_id:tokens.at(-1)! };
      if (kind === "anti_collapse") {
        const tail = tokens.slice(-window), grams = new Set<string>();
        for (let j = 2; j < tail.length; j++) grams.add(tail.slice(j-2,j+1).join(","));
        const rate = tail.length < 3 ? 0 : 1-grams.size/(tail.length-2);
        const hit = rate > (rule.repetition_threshold ?? .5) || entropy < (rule.entropy_floor ?? 0);
        this.streaks[i] = hit ? this.streaks[i]+1 : 0;
        if (this.streaks[i] < patience) continue;
        this.streaks[i] = 0;
        event.repetition_rate = rate;
        if (action === "pulse") {
          pulse = { ...event, temperature:rule.pulse_temperature ?? 1.5 };
          continue;
        }
      } else {
        const z = scores[probe!];
        ensure(Number.isFinite(z), "Missing geometry reading for " + probe);
        const d = gap(p_token,z,rule.mu ?? 0,rule.sigma ?? 1);
        if (!(rule.divergence_threshold == null ? z < (rule.threshold ?? 0) : d > rule.divergence_threshold)) continue;
        event.probe = probe;
        event.probe_value = z;
        event.epistemic_divergence = d;
        event.action = kind === "verify_pause" ? "reflex_pause" : "branch";
        if (event.action === "branch") event.k = rule.k ?? 2;
      }
      this.events.push(event);
      return 0;
    }
    if (pulse) this.events.push(pulse);
    return pulse?.temperature ?? null;
  }
}

export async function branchTokens(event: ReflexEvent, alts: TokenAltJSON[], eos: ReadonlySet<number>,
  replay: () => Promise<Float32Array>) {
  const chosen = new Set<number>(), k = event.k ?? 2;
  const add = (id: number) => { if (id !== event.token_id && !eos.has(id)) chosen.add(id); };
  for (const { id } of [...alts].sort((a,b) => b.logprob-a.logprob)) add(id);
  if (chosen.size < k) {
    const logits = await replay();
    for (const id of topKIndices(logits,Math.min(logits.length,k+eos.size+1))) add(id);
  }
  ensure(chosen.size >= k,"Vocabulary too small for distinct alternatives");
  return [...chosen].slice(0,k);
}

function mergeReadings(node: LoomNodeJSON, values: Map<number,Record<string,ProbeReadingJSON>>, endpoint: number) {
  let count = 0;
  function envelope(index: number, scope: "token" | "aggregate") {
    const geometry = values.get(index);
    return geometry && buildMeasurements({ geometry },{ steering:node.applied_steering },scope,"replayed");
  }
  for (const row of [...node.thinking_tokens ?? [], ...node.tokens ?? []]) {
    if (row.raw_index == null) continue;
    const patch = envelope(row.raw_index,"token");
    if (!patch) continue;
    const old = row.measurements;
    const next = rowMeasurements(patch,!!wholeEnvelope(old));
    if (old) {
      next.scores = { ...old.scores, ...next.scores };
      next.instruments.geometry!.readings = { ...old.instruments.geometry?.readings, ...next.instruments.geometry!.readings };
      next.instruments = { ...old.instruments, ...next.instruments };
    }
    row.measurements = next;
    count++;
  }
  const patch = envelope(endpoint,"aggregate");
  if (patch) {
    const old = node.aggregate_measurements?.instruments;
    node.aggregate_readings = { ...node.aggregate_readings, ...patch.scores };
    const next = aggregateMeasurements(patch);
    next.instruments.geometry!.readings = { ...old?.geometry?.readings, ...next.instruments.geometry!.readings };
    next.instruments = { ...old, ...next.instruments };
    node.aggregate_measurements = next;
  }
  return count;
}

export async function backfillProbe(ctx: ResearchContext, loom: Loom, nodeOrProbe: string,
  opts: string[] | { leaf_node_id?: string; max_nodes?: number } = {}): Promise<BackfillReport> {
  const names = Array.isArray(opts) ? opts : [nodeOrProbe];
  const limit = Array.isArray(opts) ? Infinity : opts.max_nodes ?? 8;
  ensure(names.length && (limit === Infinity || (Number.isSafeInteger(limit) && limit>0)), "Invalid backfill request");
  const ports = ctx.compiler.geometryReadPorts();
  const probes = names.map(name => {
    const probe = ports.get(name);
    ensure(probe, "Attach geometry probe " + name);
    return { name, probe };
  });
  const layers = [...new Set(probes.flatMap(p => Array.from(p.probe.layers)))].sort((a,b) => a-b);
  const { nodes, rev } = loom.probePath(Array.isArray(opts) ? nodeOrProbe : opts.leaf_node_id);
  const updates: LoomNodeJSON[] = [], skip_reasons: Record<string,string> = {};
  let tokens_updated = 0;
  for (const node of nodes.slice(-limit)) {
    const raw = node.raw_token_ids;
    if (!node.recipe || !raw?.length) { skip_reasons[node.id] = "missing_capture"; continue; }
    ctx.progress("Replaying " + node.id);
    if (!node.tokens?.length && !node.thinking_tokens?.length) {
      if (node.thinking_text || ctx.runtime.decode(raw) !== node.text) { skip_reasons[node.id] = "unknown_channels"; continue; }
      node.tokens = raw.map((token_id, raw_index) => ({ token_id, raw_index, text:ctx.runtime.decode([token_id]), logprob:null, perplexity:null }));
    }
    const values = new Map<number,Record<string,ProbeReadingJSON>>();
    if (node.recipe.steering) {
      // Re-run the recorded per-step gates, position spans and thinking phases.
      await loom.replayGeometry(node,ctx.signal,(index,reading) => {
        values.set(index,Object.fromEntries(names.map(name => {
          ensure(reading[name]?.coords.length, "Missing replay reading for " + name);
          return [name,reading[name]];
        })));
      });
    } else {
      const replay = loom.unitsNodeReplay();
      ensure(replay,"This session cannot replay tokens");
      const { forward } = await replay.nodeForward(node.id,null,{ steered:false, raw:false, label:"Backfill", produced:true });
      const positions = raw.map((_,i) => forward.promptLength-1+i);
      const rows = await capturePositions(ctx,Array.from(forward.ids),positions,layers);
      rows.forEach((hidden,index) => values.set(index,Object.fromEntries(probes.map(({ name,probe }) => {
        const r = probe.read(hidden,{ traces:true, subspace:true, nLayers:ctx.compiler.layerCount() });
        ensure(r.coords?.length,"Missing replay reading for " + name);
        return [name,probeReadingJson(r,true)];
      }))));
    }
    ensure(values.size === raw.length, "Incomplete token replay");
    const endpoint = node.finish_reason === "stop_sequence" ? node.tokens?.at(-1)?.raw_index : null;
    tokens_updated += mergeReadings(node,values,endpoint ?? lastContent(raw,ctx.runtime.contentSkipIds));
    updates.push(node);
  }
  ctx.signal.throwIfAborted();
  loom.publishBackfill(rev,updates);
  return { node_ids: updates.map(n => n.id), tokens_updated, skipped:Object.keys(skip_reasons), skip_reasons };
}
