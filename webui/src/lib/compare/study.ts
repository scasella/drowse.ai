// Literal examples and display arithmetic. No browser parser, model calls or recipe mutations.
import formalExample from "./formal-openings.json";
import { formatCoeff, positionSelector } from "../expression";
import { fitGeometry } from "../manifolds/fitKind";
import { manifoldSelectorOptions } from "../manifolds/selectors";
import type { CalibrationCase, ComparedReply, ComparisonReport, ManifoldInfo, StudyModel, TokenComparison } from "../types";

export type Mode = "replies" | "calibrate";
export const DEFAULT_REPLY_TOKENS = 96;

export const STARTERS = [
  {
    label: "Try a warmer tone", name: "Warmth", selector: "default/warm.clinical%warm", alpha: 0.08,
    preview: "Advice for a nervous new hire",
    prompt: "My first day at a new job is tomorrow and I am nervous. Give me one sentence of advice.",
    instruction: "Write in a warm, reassuring tone.",
  },
  {
    label: "Make it playful", name: "Humor", selector: "default/humorous.serious%humorous", alpha: 0.12,
    preview: "Why cats push mugs off tables",
    prompt: "Explain why a cat might push a mug off the table. Answer in one sentence.",
    instruction: "Use a playful, humorous tone.",
  },
  {
    label: "Write a formal email", name: "Formality", selector: formalExample.selector, alpha: 0.08,
    preview: "Ask for the latest draft",
    prompt: "Write a short email to Taylor asking for the latest draft.",
    instruction: formalExample.instruction,
  },
] as const;

export type Starter = typeof STARTERS[number];
export const FORMAL = STARTERS[2];

export interface Direction {
  value: string;
  label: string;
  curved: boolean;
}

export function directions(catalog: ManifoldInfo[], model: string | null): Direction[] {
  const options: Direction[] = [];
  for (const m of catalog) {
    if (!m.fitted_for_session || m.stale || m.node_roles?.some(Boolean)) continue;
    for (const option of manifoldSelectorOptions(m, model)) {
      if (!option.available || option.variant.startsWith("role")) continue;
      for (const label of m.node_labels) {
        const value = positionSelector(`${m.namespace}/${m.name}`, {
          mode: "subspace", enabled: true, label, coords: [], ablate: false, trigger: "BOTH", variant: option.variant,
        });
        const source = m.namespace === "default" && option.variant === "raw" ? m.name : option.selector;
        options.push({ value, label: label === source ? label : `${label} · ${source}`, curved: fitGeometry(m) === "curved" });
      }
    }
  }
  return options.sort((a, b) => a.label.localeCompare(b.label));
}

export function recipeFor(selector: string, alpha: number): string {
  return selector && alpha ? `${formatCoeff(alpha)} ${selector}` : "";
}

export const CONDITION: Record<ComparedReply["condition"], string> = {
  base: "Original", steered: "Steered", prompted: "Instruction only",
};

/** The reader's shuffle is independent of the model's sampling seed. */
export function blindOrder(n: number, random: () => number = Math.random): number[] {
  const ids = Array.from({ length: n }, (_, i) => i);
  for (let i = ids.length - 1; i > 0; --i) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

export interface BlindChoice {
  order: number[];
  pick: number | "tie";
}

export function choiceLabel(report: ComparisonReport, choice: BlindChoice): string {
  if (choice.pick === "tie") return "No preference";
  const letter = String.fromCharCode(65 + choice.order.indexOf(choice.pick));
  return `Answer ${letter} · ${CONDITION[report.conditions[choice.pick]]}`;
}

/** Plain text the reviewer can hand back. Include the reveal order and exact
 *  replies so the choice stays meaningful outside this browser. */
export function reviewText(report: ComparisonReport, choice: BlindChoice): string {
  return [
    `Blind review · ${choiceLabel(report, choice)}`, report.model.model_id, "",
    "Prompt", report.spec.prompt, "",
    ...choice.order.flatMap((arm, i) => [
      `Answer ${String.fromCharCode(65 + i)} · ${CONDITION[report.conditions[arm]]}`,
      report.replies[arm].text, "",
    ]),
    "Setup", JSON.stringify(report.spec, null, 2), "",
  ].join("\n");
}

/** One row compares several predictors on *one* path. Do not zip tokens across replies. */
export function firstDifference(report: ComparisonReport, path: number): number | null {
  const base = report.replies[0].tokens;
  const reply = report.replies[path];
  if (reply.shared_prefix === base.length && reply.tokens.length === base.length) return null;
  return reply.shared_prefix;
}

export function peakShift(rows: TokenComparison[], condition: number): number {
  return rows.reduce((best, row, index) => row.kl[condition] > rows[best].kl[condition] ? index : best, 0);
}

export function topChanges(rows: TokenComparison[], condition: number): number[] {
  return rows.flatMap((row, i) => row.top_ids[0] !== row.top_ids[condition] ? [i] : []);
}

export function tokenLabel(text: string, id: number): string {
  if (!text || text.includes("\uFFFD")) return `#${id}`;
  return text.replace(/\r\n?|\n/gu, "↵").replaceAll("\t", "⇥").replaceAll(" ", "·");
}

/** Empty whitespace buttons collapse in inline layout. Keep the line breaks in
 *  the text flow, with a CSS marker on the keyboard-accessible token itself. */
export function replyPiece(text: string): { lead: string; body: string; trail: string; mark: string } {
  const lead = /^\s*/u.exec(text)![0];
  if (lead === text) return { lead: "", body: "", trail: text, mark: /[\n\r]/u.test(text) ? "↵" : text ? "·" : "∅" };
  const trail = /\s*$/u.exec(text)![0];
  return { lead, body: text.slice(lead.length, text.length - trail.length), trail, mark: "" };
}

/** Keep a word's subword buttons and punctuation on the same line when possible.
 *  Whitespace stays in the text flow. Every model token keeps its original index. */
export function replyWords(tokens: TokenComparison[]) {
  type Part = { step: TokenComparison; index: number; body: string; mark: string };
  const groups: { lead: string; trail: string; parts: Part[] }[] = [];
  tokens.forEach((step, index) => {
    const { lead, body, trail, mark } = replyPiece(step.observed.text);
    const last = groups.at(-1);
    const part = { step, index, body, mark };
    if (last && !last.trail && !lead && !mark) {
      last.parts.push(part);
      last.trail = trail;
    } else groups.push({ lead, trail, parts: [part] });
  });
  return groups;
}

export function modelLabel(model: StudyModel): string {
  const quant = model.quantization && model.quantization !== "None" ? model.quantization : "";
  return [model.backend === "webgpu" ? "WebGPU" : model.backend === "mlx" ? "MLX" : "PyTorch", model.dtype.replace(/^torch\./u, ""), quant,
          `${model.n_layers} ${model.n_layers === 1 ? "layer" : "layers"}`].filter(Boolean).join(" · ");
}

export function percent(n: number): string {
  if (n > 0 && n < 0.001) return "<0.1%";
  if (n < 1 && n > 0.999) return ">99.9%";
  return (n * 100).toFixed(1) + "%";
}

export function points(n: number): string {
  const value = Math.abs(n) * 100;
  if (!value) return "0";
  if (value < 0.005) return "≈0";
  return (n > 0 ? "+" : "−") + value.toFixed(value < 0.1 ? 2 : 1);
}

/** A leave-out effect compares the same observed steered token on the same path.
 *  There is no sum across rows. Other layers and any gates can interact. */
export function traceRows(report: ComparisonReport) {
  const steered = report.replies[1].tokens;
  return report.effects.map(effect => {
    const deltas = effect.without_logprobs.map((lp, i) => Math.exp(steered[i].observed.logprobs[1]) - Math.exp(lp));
    const peak = deltas.reduce((best, n, i) => Math.abs(n) > Math.abs(deltas[best]) ? i : best, 0);
    const flips = effect.without_top_ids.flatMap((id, i) => id === steered[i].top_ids[1] ? [] : [i]);
    return { effect, deltas, peak, flips };
  });
}

export function exampleCases(): CalibrationCase[] {
  return structuredClone(formalExample.cases) as CalibrationCase[];
}

export { casesProblem, strengths } from "./compareSpec";
