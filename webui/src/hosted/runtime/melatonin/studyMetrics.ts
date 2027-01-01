// Reductions for Compare. Work on one predictor at a time, before any sampling,
// and keep only the observed token, likely alternatives and largest movers.
import type { CalibrationCandidate, TokenComparison, TokenOdds } from "../../../lib/types";
import { ensure, finite, logNormalizer } from "../../../lib/witness/metrics";

/** Only deliberate input refusals travel with their text to the workbench.
 * Tensor and device errors retain the normal melatonin failure mapping. */
export function requireStudy(ok: unknown, message: string): asserts ok {
  if (!ok) throw Object.assign(new Error(message), { code: "STUDY_INPUT", status: 422, recoverable: true });
}

export type Band = CalibrationCandidate["band"];

export function depthBands(layers: readonly number[], depth: number): Map<Band, number[]> {
  const groups = new Map<Band, number[]>();
  for (const layer of layers) {
    ensure(Number.isInteger(layer) && layer >= 0 && layer < depth, "Invalid layer in steering program.");
    const key = (["early", "middle", "late"] as const)[Math.floor(3 * layer / depth)];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(layer);
  }
  return groups;
}

// Scan in ascending token order. A tie keeps the lower ID.
class Leaders {
  readonly scores = [-Infinity, -Infinity, -Infinity];
  readonly ids = [-1, -1, -1];

  offer(id: number, score: number): void {
    if (score <= this.scores[2]) return;
    let index = 2;
    while (index && score > this.scores[index - 1]) {
      this.scores[index] = this.scores[index - 1];
      this.ids[index] = this.ids[index - 1];
      index--;
    }
    this.scores[index] = score;
    this.ids[index] = id;
  }
}

/** Compare the same token after exactly the same answer prefix in all arms.
 * Padded, masked vocabulary slots can be -Infinity. They have zero mass. */
export function tokenComparison(
  rows: readonly Float32Array[], token: number, text: (id: number) => string,
): { row: TokenComparison; entropy: number[] } {
  const base = rows[0];
  const normalizers = rows.map(row => {
    ensure(row.length === base.length && Number.isFinite(row[token]), "Missing prediction for a generated token.");
    return finite(logNormalizer(row));
  });
  const choices = new Set<number>();
  const ranks: number[] = [], kl: number[] = [], entropy: number[] = [], top_ids: number[] = [];
  for (const [arm, logits] of rows.entries()) {
    const z = normalizers[arm], score = logits[token];
    const likely = new Leaders(), movers = new Leaders();
    let rank = 1, divergence = 0, h = 0;
    for (let j = 0; j < logits.length; j++) {
      if ((logits[j] === -Infinity) !== (base[j] === -Infinity)) throw new Error("Vocabulary masks differ across replies.");
      if (logits[j] === -Infinity) continue;
      if (logits[j] > score) rank++;
      const lp = logits[j] - z, p = Math.exp(lp);
      h -= p * lp;
      likely.offer(j, lp);
      if (arm) {
        const original = base[j] - normalizers[0];
        if (p > 0) divergence += p * (lp - original);
        movers.offer(j, Math.abs(p - Math.exp(original)));
      }
    }
    for (const id of [...likely.ids, ...movers.ids]) if (id >= 0 && id !== token) choices.add(id);
    top_ids.push(likely.ids[0]);
    ranks.push(rank);
    kl.push(Math.max(0, finite(divergence)));
    entropy.push(finite(h));
  }
  const odds = (id: number): TokenOdds => ({
    token_id: id, text: text(id), logprobs: rows.map((r, i) => finite(r[id] - normalizers[i])),
  });
  const alternatives = Array.from(choices, odds).sort((a, b) =>
    Math.max(...b.logprobs) - Math.max(...a.logprobs) || a.token_id - b.token_id);
  return { row: { observed: odds(token), ranks, top_ids, kl, alternatives }, entropy };
}

export function omittedPrediction(logits: Float32Array, token: number) {
  const z = finite(logNormalizer(logits));
  let best = 0;
  for (let j = 1; j < logits.length; j++) if (logits[j] > logits[best]) best = j;
  return { id: best, observed: finite(logits[token] - z), top: finite(logits[best] - z) };
}
