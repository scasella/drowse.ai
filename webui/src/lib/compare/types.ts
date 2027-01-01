// Portable, version 1 comparison and calibration documents shared with Drowse's Python tools.
export interface CalibrationCandidate {
  steering: string;
  alpha: number;
  band: "selected" | "early" | "middle" | "late";
  layers: number[];
  tune: CalibrationMetrics;
}

export interface CalibrationCase {
  split: "tune" | "holdout";
  kind: "target" | "preserve";
  prompt: string;
  preferred: string;
  other: string;
}

export interface CalibrationMetrics {
  gain: number;
  advantage: number | null;
  improved: number;
  targets: number;
  worst_drop: number;
  controls: number;
  baseline_misses: number;
  regressions: number;
  passed: boolean;
  scores: CalibrationScore[];
}

export interface CalibrationReport {
  format_version: 1;
  model: StudyModel;
  spec: CalibrationSpec;
  candidates: CalibrationCandidate[];
  selected: number | null;
  holdout: CalibrationMetrics | null;
  prompted_tune: CalibrationMetrics | null;
  prompted_holdout: CalibrationMetrics | null;
  outcome: "no_match" | "failed" | "passed";
}

export interface CalibrationScore {
  case_index: number;
  base: number;
  after: number;
  base_log_odds: number;
  log_odds: number;
  preferred_tokens: number;
  other_tokens: number;
}

export interface CalibrationSpec {
  selector: string;
  cases: CalibrationCase[];
  alphas?: number[];
  scan_bands?: boolean;
  min_gain?: number;
  max_drop?: number;
  instruction?: string | null;
  min_advantage?: number | null;
}

export interface CompareSpec {
  prompt: string;
  steering?: string | null;
  instruction?: string | null;
  max_tokens?: number;
  temperature?: number;
  seed?: number;
  raw?: boolean;
  trace?: "off" | "bands" | "layers";
}

export interface ComparedReply {
  condition: "base" | "steered" | "prompted";
  text: string;
  finish_reason: "stop" | "length" | "stop_sequence" | "cancelled" | "reflex_stop";
  prompt_tokens: number;
  shared_prefix: number;
  mean_kl: number;
  mean_entropy: number;
  repetition_rate: number;
  zone: "safe" | "caution" | "collapse";
  tokens: TokenComparison[];
}

export interface ComparisonReport {
  format_version: 1;
  model: StudyModel;
  spec: CompareSpec;
  conditions: ("base" | "steered" | "prompted")[];
  replies: ComparedReply[];
  effects: LayerEffect[];
}

export interface LayerEffect {
  layers: number[];
  without_logprobs: number[];
  without_top_ids: number[];
  without_top_text: string[];
  without_top_logprobs: number[];
}

export interface StudyModel {
  model_id: string;
  n_layers: number;
  backend: string;
  kv_policy_digest: string;
  fingerprint: string;
  dtype: string;
  quantization: string;
  grammar_digest: string;
  drowse_version: string;
}

export interface TokenComparison {
  observed: TokenOdds;
  ranks: number[];
  top_ids: number[];
  kl: number[];
  alternatives: TokenOdds[];
}

export interface TokenOdds {
  token_id: number;
  text: string;
  logprobs: number[];
}
