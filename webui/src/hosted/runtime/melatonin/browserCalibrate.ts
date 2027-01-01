// Choose one unconditional push on tuning examples, then evaluate it once
// on held-out cases. Tokenize both sets up front, but never run the holdout
// through the model unless a tuning candidate actually qualifies.
import type {
  CalibrationCandidate, CalibrationMetrics, CalibrationReport, CalibrationScore, CalibrationSpec, StudyModel,
} from "../../../lib/types";
import { finite, logNormalizer, mean, sum } from "../../../lib/witness/metrics";
import { choiceSequences, sharedTokenPrefix } from "../choiceScoring";
import { loadDrowseCore } from "../drowseCore";
import { formatLayerClause, formatSteering, parseSteeringExpression } from "../steeringExpression";
import { promptMessages, type ResearchContext } from "./browserVerify";
import type { CompiledMelatoninSteering } from "./melatoninGeneration";
import { scoreSequences } from "./sequenceScoring";
import { depthBands, requireStudy, type Band } from "./studyMetrics";

type Spec = Required<CalibrationSpec>;
type Pair = ReturnType<typeof choiceSequences>;
interface Example {
  index: number;
  plain: Pair;
  instructed: Pair | null;
}
interface Score { probability: number; logOdds: number }

function prepareExamples(ctx: ResearchContext, spec: Spec): Example[] {
  const { runtime } = ctx;
  const seen = new Map<string, number>();
  return spec.cases.map(({ prompt, preferred, other }, index) => {
    const pair = (content: string) => {
      const { ids } = runtime.renderPrompt({ input: { kind: "chat", messages: promptMessages(content) }, thinking: false });
      const key = ids.join(",");
      requireStudy(ids.length, `Empty prompt in example ${index + 1}.`);
      requireStudy(!seen.has(key), `Examples ${seen.get(key)} and ${index + 1} have identical prompt tokens.`);
      seen.set(key, index + 1);
      const { seqs, cuts } = choiceSequences(ids, s => runtime.tokenize(s), "", [preferred, other]);
      requireStudy(seqs.every(s => s.length <= runtime.maxSequence), `Example ${index + 1} exceeds the model context.`);
      const [a, b] = seqs.map((s, j) => s.slice(cuts[j]));
      requireStudy(sharedTokenPrefix(a, b) < Math.min(a.length, b.length),
        `Example ${index + 1} needs distinct openings. One cannot be a token prefix of the other.`);
      return { seqs, cuts };
    };
    const plain = pair(prompt);
    const instructed = spec.instruction ? pair(`${spec.instruction}\n\n${prompt}`) : null;
    return { index, plain, instructed };
  });
}

/** Change the resolved term, then ask core for its canonical expression, including
 * any existing layer clause. Score that exact expression and return it verbatim. */
async function recipes(ctx: ResearchContext, spec: Spec, depth: number) {
  const expr = "1 " + spec.selector;
  const { ir, terms } = parseSteeringExpression(expr, { manifolds: ctx.compiler.steeringManifolds() });
  requireStudy(ir.terms.length, "Choose a fitted direction.");
  const [{ key, term }] = ir.terms;
  requireStudy(terms.length === 1 && !terms[0].trigger && (term.kind === "vector" || term.kind === "manifold") &&
    terms[0].coefficients[0] === 1 && !terms[0].coefficients[1], "Choose one unconditional push without a coefficient.");
  const target = await ctx.compile(expr);
  requireStudy(!target.activeRole, "Choose a direction without a role override.");
  requireStudy(target.program && !target.program.isEmpty, "The selected direction has no writes.");
  if (target.program.stateLens?.length) {
    requireStudy(spec.alphas.every(a => a > 0 && a <= 1), "Curved positions need strengths above 0 and at most 1.");
  }
  const layers = ctx.compiler.verificationTarget(spec.selector).map(row => row.layer).sort((a,b) => a - b);
  requireStudy(layers.length, "The selected direction has no fitted layers.");
  const groups = new Map<Band, number[]>([["selected", layers]]);
  if (spec.scan_bands) {
    const parts = depthBands(layers, depth);
    if (parts.size > 1) for (const [band, group] of parts) groups.set(band, group);
  }
  const core = await loadDrowseCore();
  const base = core.splitLayerClause(key)[0];
  const grid = spec.alphas.flatMap(alpha => Array.from(groups, ([band, active]) => {
    const whole = band === "selected";
    const steering = formatSteering({
      control: ir.control,
      terms: [{
        key: whole ? key : base + formatLayerClause(active),
        term: term.kind === "vector" ? { ...term, coeff: alpha } :
          { ...term, along: alpha, layers: whole ? term.layers : active },
      }],
    });
    return { steering, alpha, band, layers: active };
  }));
  requireStudy(new Set(grid.map(c => c.steering)).size === grid.length, "Two settings have the same recipe.");
  return grid;
}

async function score(
  ctx: ResearchContext, examples: Example[], label: string,
  program: CompiledMelatoninSteering | null = null, instruction = false,
): Promise<Score[]> {
  const { model, prefillChunkSize, vocabSize } = ctx.runtime;
  requireStudy(model, "Open a WebGPU model to calibrate steering.");
  const sequences: number[][] = [], cuts: number[] = [];
  for (const example of examples) {
    const pair = instruction ? example.instructed! : example.plain;
    sequences.push(...pair.seqs);
    cuts.push(...pair.cuts);
  }
  ctx.progress(label);
  const values = await scoreSequences({ model, prefillChunkSize, vocabSize }, {
    sequences, cuts, hookProgram: program, signal: ctx.signal,
    onSequence: i => ctx.progress(`${label} · example ${Math.floor(i / 2) + 1}/${examples.length}`),
  });
  return examples.map((_, index) => {
    const a = finite(sum(values[index * 2])), b = finite(sum(values[index * 2 + 1]));
    return { probability: Math.exp(a - logNormalizer([a,b])), logOdds: a - b };
  });
}

function metrics(
  spec: Spec, examples: Example[], base: Score[], after: Score[], prompted?: CalibrationMetrics | null,
): CalibrationMetrics {
  const scores: CalibrationScore[] = [];
  const gains: number[] = [];
  let worst_drop = 0, regressions = 0, baseline_misses = 0;
  examples.forEach(({ index, plain }, i) => {
    const original = base[i], changed = after[i];
    const delta = changed.probability - original.probability;
    scores.push({
      case_index: index, base: original.probability, after: changed.probability,
      base_log_odds: original.logOdds, log_odds: changed.logOdds,
      preferred_tokens: plain.seqs[0].length - plain.cuts[0], other_tokens: plain.seqs[1].length - plain.cuts[1],
    });
    if (spec.cases[index].kind === "target") gains.push(delta);
    else {
      worst_drop = Math.max(worst_drop, -delta);
      if (original.logOdds <= 0) baseline_misses++;
      else if (changed.logOdds <= 0) regressions++;
    }
  });
  const gain = mean(gains), advantage = prompted ? gain - prompted.gain : null;
  const passed = gain >= spec.min_gain && worst_drop <= spec.max_drop && !regressions &&
    (advantage === null || spec.min_advantage === null || advantage >= spec.min_advantage);
  return {
    gain, advantage, improved: gains.filter(d => d > 0).length, targets: gains.length,
    worst_drop, controls: examples.length - gains.length, baseline_misses, regressions, passed, scores,
  };
}

export function selectCandidate(candidates: CalibrationCandidate[]): number | null {
  const order = candidates.map((_,i) => i).filter(i => candidates[i].tune.passed);
  order.sort((i, j) => {
    const a = candidates[i], b = candidates[j];
    return Math.abs(a.alpha) - Math.abs(b.alpha) || a.layers.length - b.layers.length || b.tune.gain - a.tune.gain || i - j;
  });
  return order[0] ?? null;
}

export async function runCalibration(ctx: ResearchContext, input: CalibrationSpec, identity: StudyModel): Promise<CalibrationReport> {
  ctx.signal.throwIfAborted();
  requireStudy(!ctx.runtime.baseModel, "Calibration needs a chat model.");
  const spec: Spec = {
    selector: input.selector, cases: input.cases, instruction: input.instruction ?? null,
    min_advantage: input.min_advantage ?? null, min_gain: input.min_gain ?? 0.05,
    max_drop: input.max_drop ?? 0.03, scan_bands: input.scan_bands ?? true,
    alphas: input.alphas ?? [0.04, 0.08, 0.12, 0.2],
  };
  const examples = prepareExamples(ctx, spec);
  const grid = await recipes(ctx, spec, identity.n_layers);
  async function split(which: "tune" | "holdout") {
    const cases = examples.filter(row => spec.cases[row.index].split === which);
    const prefix = which === "tune" ? "Tuning" : "Held out";
    const baseline = await score(ctx, cases, prefix + " · original");
    const prompted = spec.instruction
      ? metrics(spec, cases, baseline, await score(ctx, cases, prefix + " · instruction only", null, true)) : null;
    return {
      prompted,
      async measure(expression: string, label: string) {
        ctx.signal.throwIfAborted();
        const hook = await ctx.compile(expression);
        requireStudy(hook.program && !hook.program.isEmpty && !hook.activeRole, "Choose an active steering direction without a role.");
        return metrics(spec, cases, baseline, await score(ctx, cases, label, hook), prompted);
      },
    };
  }
  const tuning = await split("tune");
  const candidates: CalibrationCandidate[] = [];
  for (const [i, candidate] of grid.entries()) {
    const label = `Testing ${i + 1}/${grid.length} · ${candidate.band} layers · α ${candidate.alpha}`;
    candidates.push({ ...candidate, tune: await tuning.measure(candidate.steering, label) });
  }
  const selected = selectCandidate(candidates);
  let holdout = null, prompted_holdout = null;
  if (selected !== null) {
    const test = await split("holdout");
    prompted_holdout = test.prompted;
    holdout = await test.measure(candidates[selected].steering, "Held out · selected recipe");
  }
  ctx.signal.throwIfAborted();
  return {
    format_version: 1, model: identity, spec, candidates, selected, holdout,
    prompted_tune: tuning.prompted, prompted_holdout,
    outcome: !holdout ? "no_match" : holdout.passed ? "passed" : "failed",
  };
}
