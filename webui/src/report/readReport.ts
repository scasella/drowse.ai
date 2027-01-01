// Local files can be edited or made by another person. Check the data the
// viewer consumes before mounting any panel. This is a structural check only.
// It never runs the prompts, compiles a recipe or attests to a measurement.
import { MAX_REPORT_BYTES } from "../lib/compare/files";
import { validateStudy } from "../lib/compare/compareSpec";
import type { CalibrationMetrics, CalibrationReport, ComparisonReport, TokenOdds } from "../lib/compare/types";

export type SavedReport = ComparisonReport | CalibrationReport;


function check(condition: unknown): asserts condition {
  if (!condition) throw new Error("Incomplete or inconsistent report.");
}
const integer = (value: number, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= 0 && value <= max;
const finite = Number.isFinite;
const probability = (x: number) => finite(x) && x >= 0 && x <= 1;
const logprob = (x: number) => finite(x) && x <= 1e-5;
const text = (v: unknown) => typeof v === "string";
const vector = <T>(data: T[], count: number, valid: (v: T) => boolean) =>
  Array.isArray(data) && data.length === count && data.every(x => valid(x));

function checkComparison(report: ComparisonReport) {
  const { spec, replies, effects, model } = report;
  const conditions = ["base", ...(spec.steering ? ["steered"] : []), ...(spec.instruction ? ["prompted"] : [])];
  const n = conditions.length;
  check(Array.isArray(replies) && replies.length === n && Array.isArray(report.conditions) &&
    report.conditions.length === n && report.conditions.every((c, i) => c === conditions[i]));
  function odds(entry: TokenOdds) {
    check(integer(entry.token_id) && text(entry.text) && vector(entry.logprobs, n, logprob));
  }
  replies.forEach((r, i) => {
    check(r.condition === conditions[i] && text(r.text) && ["safe", "caution", "collapse"].includes(r.zone) &&
      ["stop", "length", "stop_sequence", "cancelled", "reflex_stop"].includes(r.finish_reason) &&
      finite(r.mean_kl) && finite(r.mean_entropy) && probability(r.repetition_rate) && integer(r.prompt_tokens) &&
      Array.isArray(r.tokens) && r.tokens.length > 0 && r.tokens.length <= (spec.max_tokens ?? 96) &&
      integer(r.shared_prefix, Math.min(r.tokens.length, replies[0].tokens.length)));
    for (const token of r.tokens) {
      odds(token.observed);
      check(vector(token.kl, n, finite) && vector(token.top_ids, n, integer) &&
        vector(token.ranks, n, x => integer(x) && x >= 1));
      check(Array.isArray(token.alternatives) && token.alternatives.length <= 32);
      token.alternatives.forEach(odds);
      const ids = new Set([token.observed.token_id, ...token.alternatives.map(t => t.token_id)]);
      check(ids.size === token.alternatives.length + 1 && token.top_ids.every(id => ids.has(id)));
    }
  });
  check(Array.isArray(effects) && effects.length <= model.n_layers &&
    (!!effects.length === (!!spec.trace && spec.trace !== "off")));
  const seen = new Set<number>(), count = replies[1].tokens.length;
  for (const e of effects) {
    check(Array.isArray(e.layers) && e.layers.length > 0 && vector(e.without_logprobs, count, logprob) &&
      vector(e.without_top_ids, count, integer) && vector(e.without_top_logprobs, count, logprob) &&
      vector(e.without_top_text, count, text));
    for (const layer of e.layers) {
      check(integer(layer, model.n_layers - 1) && !seen.has(layer));
      seen.add(layer);
    }
  }
}

function checkCalibration({ spec, model, candidates, selected, holdout, prompted_tune, prompted_holdout, outcome }: CalibrationReport) {
  function metrics(m: CalibrationMetrics, split: "tune" | "holdout") {
    const ids = spec.cases.flatMap((c, i) => c.split === split ? [i] : []);
    const targets = ids.filter(i => spec.cases[i].kind === "target").length;
    check(m.targets === targets && m.controls === ids.length - targets && finite(m.gain) &&
      (m.advantage === null || finite(m.advantage)) && probability(m.worst_drop) &&
      integer(m.improved, targets) && integer(m.baseline_misses, m.controls) && integer(m.regressions, m.controls) &&
      typeof m.passed === "boolean" && Array.isArray(m.scores) && m.scores.length === ids.length);
    m.scores.forEach((row, j) => check(row.case_index === ids[j] && probability(row.base) && probability(row.after) &&
      finite(row.base_log_odds) && finite(row.log_odds) && integer(row.preferred_tokens) && integer(row.other_tokens)));
  }
  check(Array.isArray(candidates) && candidates.length > 0 && candidates.length <= 64);
  const bands = new Set<string>(), strengths = new Set<number>(), cells = new Set<string>();
  for (const c of candidates) {
    check(text(c.steering) && finite(c.alpha) && c.alpha !== 0 &&
      ["selected", "early", "middle", "late"].includes(c.band) &&
      Array.isArray(c.layers) && c.layers.length > 0 && c.layers.length <= model.n_layers &&
      c.layers.every(layer => integer(layer, model.n_layers - 1)));
    metrics(c.tune, "tune");
    bands.add(c.band);
    strengths.add(c.alpha);
    cells.add(`${c.alpha}/${c.band}`);
  }
  check(cells.size === candidates.length && cells.size === strengths.size * bands.size && strengths.size <= 16);
  check(selected === null || (integer(selected, candidates.length - 1) && candidates[selected].tune.passed));
  check((selected === null) === (holdout === null));
  check(outcome === (holdout === null ? "no_match" : holdout.passed ? "passed" : "failed"));
  check(!!prompted_tune === !!spec.instruction && !!prompted_holdout === (!!holdout && !!spec.instruction));
  if (holdout) metrics(holdout, "holdout");
  if (prompted_holdout) metrics(prompted_holdout, "holdout");
  if (prompted_tune) metrics(prompted_tune, "tune");
}

export function readReport(source: string): SavedReport {
  try {
    check(source.length <= MAX_REPORT_BYTES);
    const doc: SavedReport = JSON.parse(source);
    check(doc.format_version === 1 && integer(doc.model.n_layers, 4096) && doc.model.n_layers > 0);
    const m = doc.model;
    check([m.model_id, m.backend, m.fingerprint, m.dtype, m.quantization, m.grammar_digest, m.kv_policy_digest, m.drowse_version].every(text));
    const input = validateStudy(doc.spec);
    if ("replies" in doc) {
      check(input.mode === "replies");
      checkComparison(doc);
    } else {
      check(input.mode === "calibrate");
      checkCalibration(doc);
    }
    return doc;
  } catch {
    throw new Error("Choose a complete Drowse comparison or calibration JSON report (version 1). A setup alone has no results.");
  }
}
