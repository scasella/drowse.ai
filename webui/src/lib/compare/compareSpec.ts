// The file picker, agent tools and worker use the same input limits. This
// module must stay independent of browser state and device resources.
import { formatCoeff } from "../expression";
import type { CalibrationCase, CalibrationSpec, CompareSpec } from "./types";

export type StudyInput =
  | { mode: "replies"; spec: CompareSpec }
  | { mode: "calibrate"; spec: CalibrationSpec };

/** Small, editable list. Zero is always included as the baseline by the engine. */
export function strengths(text: string): number[] | null {
  const parts = text.split(",").map(x => x.trim());
  if (parts.length > 16 || parts.some(x => !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu.test(x))) return null;
  const result = parts.map(Number);
  if (result.some(x => !Number.isFinite(x) || x === 0 || Math.abs(x - Number(formatCoeff(x))) > Math.abs(x) * 1e-12) ||
      new Set(result.map(formatCoeff)).size !== result.length) return null;
  return result;
}

export function casesProblem(cases: CalibrationCase[]): string | null {
  if (cases.length > 64) return "Keep at most 64 examples.";
  const keys = new Set<string>();
  for (const [i, row] of cases.entries()) {
    const key = row.prompt.normalize("NFKC").trim().toLowerCase().replaceAll("ß", "ss").replaceAll("ς", "σ").replace(/\s+/gu, " ");
    if (!key || !row.preferred.trim() || !row.other.trim()) return `Complete example ${i + 1}.`;
    if (row.preferred.trim() === row.other.trim()) return `Give example ${i + 1} two different openings.`;
    if (keys.has(key)) return `Example ${i + 1} repeats a prompt. Keep the two sets separate.`;
    keys.add(key);
  }
  for (const split of ["tune", "holdout"]) {
    for (const kind of ["target", "preserve"]) {
      if (!cases.some(row => row.split === split && row.kind === kind)) {
        return `Add a ${kind === "preserve" ? "control" : "target"} to the ${split === "tune" ? "tuning" : "held-out"} set.`;
      }
    }
  }
  return null;
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, limit: number): v is string => typeof v === "string" && v.length <= limit && !!v.trim();
const optionalText = (v: unknown, limit: number) => v == null || text(v, limit);
const numeric = (v: unknown, low: number, high: number, whole = false) =>
  v === undefined || (typeof v === "number" && Number.isFinite(v) && v >= low && v <= high && (!whole || Number.isInteger(v)));

function fields(value: Record<string, unknown>, names: string[]): void {
  if (Object.keys(value).some(key => !names.includes(key))) throw new Error("This setup contains an unknown field.");
}

export function validateStudy(value: unknown): StudyInput {
  if (!object(value) || !optionalText(value.instruction, 2048)) throw new Error("Invalid comparison setup.");
  if ("cases" in value) {
    fields(value, ["selector", "cases", "instruction", "alphas", "scan_bands", "min_gain", "max_drop", "min_advantage"]);
    if (!text(value.selector, 1024) || !Array.isArray(value.cases) || value.cases.length > 64 ||
        !numeric(value.min_gain, Number.MIN_VALUE, 1) || !numeric(value.max_drop, 0, 1) ||
        (value.min_advantage != null && (!value.instruction || !numeric(value.min_advantage, Number.MIN_VALUE, 1))) ||
        !(value.scan_bands === undefined || typeof value.scan_bands === "boolean") ||
        !(value.alphas === undefined || (Array.isArray(value.alphas) && value.alphas.length <= 16 && value.alphas.every(Number.isFinite) && strengths(value.alphas.join(","))))) {
      throw new Error("Check the calibration selector, strength list and limits.");
    }
    for (const row of value.cases) {
      if (!object(row) || !(row.split === "tune" || row.split === "holdout") ||
          !(row.kind === "preserve" || row.kind === "target") || !text(row.prompt, 4096) ||
          !text(row.preferred, 256) || !text(row.other, 256)) throw new Error("Invalid calibration example.");
      fields(row, ["split", "kind", "prompt", "preferred", "other"]);
    }
    const spec = value as unknown as CalibrationSpec;
    const problem = casesProblem(spec.cases);
    if (problem) throw new Error(problem);
    return { mode: "calibrate", spec };
  }
  fields(value, ["prompt", "steering", "instruction", "max_tokens", "temperature", "seed", "raw", "trace"]);
  if (!text(value.prompt, 8192) || !optionalText(value.steering, 4096) || !(value.steering || value.instruction) ||
      !(value.trace === undefined || value.trace === "off" || (value.steering && (value.trace === "bands" || value.trace === "layers"))) ||
      !numeric(value.max_tokens, 1, 128, true) || !numeric(value.temperature, 0, 2) ||
      !numeric(value.seed, 0, 2147483647, true) || !(value.raw === undefined || typeof value.raw === "boolean")) {
    throw new Error("Check the prompt, recipe and sampling settings.");
  }
  return { mode: "replies", spec: value as unknown as CompareSpec };
}
