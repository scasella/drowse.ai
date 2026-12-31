/**
 * Distill a fitted probe into lexical and subspace rules using drowse's seeded split.
 * Only training documents select the domain and weights. Release the teacher after
 * capture and retain just scores and coordinates for fitting and held-out evaluation.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { RuntimeCompilerService } from "../../../lib/runtime/contracts";
import type { CompileResponse, CompiledRule } from "../../../lib/types";
import { ensure, finite, mean, randomSource, sum } from "../../../lib/witness/metrics";
import type { ResearchContext } from "./browserVerify";
import { captureText } from "./researchCapture";
import { centered, correlation, dot, permutation, ranks, roundEven, svd } from "./researchMath";
import python from "./scanner.py?raw";

type Request = Parameters<RuntimeCompilerService["distill"]>[0];
type Row = Record<string, number>;

// Keep this free of module bindings. Standalone scanner.mjs embeds features.toString() without its closure.
export function features(text: string, domain: string): Record<string,number> {
  const words = text.match(/[a-zA-Z_][a-zA-Z_0-9]*/g) ?? [], n = words.length;
  const lines = text.split("\n"), counts = new Map<string, number>();
  for (const word of words) {
    const key = word.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const count = (group: string) => group.split(" ").reduce((s,w) => s + (counts.get(w) ?? 0),0);
  const freq = (c: string) => text.split(c).length - 1;
  const base = { chars: [...text].length, words: n, unique: counts.size, lines: lines.length };
  if (domain === "prose") return { ...base,
    hedges: count("may might could probably possibly maybe perhaps apparently likely uncertain seems"),
    certainty: count("always never certainly clearly definitely absolutely must"),
    negation: count("no not neither nor without"),
    questions: freq("?"), exclamations: freq("!"), commas: freq(","), periods: freq("."),
    diversity: counts.size / Math.max(1,n),
    entropy: -[...counts.values()].reduce((s,v) => s + v/n * Math.log2(v/n),0),
  };
  if (domain === "trace") return { ...base,
    turns: count("user assistant system observation"), errors: count("error failed failure traceback exception timeout"),
    retries: count("retry retries again retrying attempt"), tools: count("tool tool_call tool_calls function_call action command"),
    successes: count("ok passed success done"), repeated_lines: lines.length-new Set(lines).size,
  };
  let quote = "", braces = 0, depth = 0, comments = 0, docstrings = 0, calls = 0;
  let statements = 0, empty_handlers = 0, branches = 0, loops = 0, exceptions = 0, returns = 0, functions = 0, nested_returns = 0;
  const names = new Set<string>(), suites: { indent: number; kind: string }[] = [];
  for (const line of lines) {
    let clean = "";
    for (let i = 0; i < line.length;) {
      const c = line[i];
      if (quote) {
        if (c === "\\") { i += 2; continue; }
        if (line.startsWith(quote,i)) { i += quote.length; quote = ""; continue; }
      } else if (c === "#" || line.startsWith("//",i)) {
        comments++;
        break;
      } else if (c === "'" || c === '"') {
        quote = line.startsWith(c.repeat(3),i) ? c.repeat(3) : c;
        if (quote.length === 3) docstrings++;
        clean += " ";
        i += quote.length;
        continue;
      } else clean += c;
      i++;
    }
    if (quote.length === 1) quote = "";
    clean = clean.replace(/\t/g,"    ");
    for (const c of clean) {
      if (c === "{") depth = Math.max(depth,++braces);
      if (c === "}") braces = Math.max(0,braces-1);
    }
    const tokens = clean.match(/[a-zA-Z_][a-zA-Z_0-9]*/g);
    if (!tokens) continue;
    statements++;
    for (const t of tokens) names.add(t);
    calls += (clean.match(/[a-zA-Z_][a-zA-Z_0-9]*\s*\(/g) ?? []).length;
    const indent = clean.match(/^ */)![0].length;
    while (suites.length && suites.at(-1)!.indent >= indent) suites.pop();
    const kind = tokens[0] === "async" && tokens.length > 1 ? tokens[1] : tokens[0];
    branches += Number(["if","elif","case"].includes(kind));
    loops += Number(["while","for"].includes(kind));
    exceptions += Number(["try","except","finally","raise"].includes(kind));
    functions += Number(kind === "def");
    empty_handlers += Number(kind === "pass" && suites.at(-1)?.kind === "except");
    returns += Number(kind === "return");
    nested_returns += Number(kind === "return" && suites.some(s => ["if","elif","else"].includes(s.kind)));
    if (clean.trimEnd().endsWith(":")) {
      suites.push({ indent, kind });
      depth = Math.max(depth,suites.length);
    }
  }
  const l = lines.length;
  return { ...base, statements, empty_handlers, branches, loops, exceptions, returns, functions, nested_returns,
    depth, identifiers: names.size, underscores: freq("_"), tokens_per_line: n/l, branch_density: branches/l,
    loop_density: loops/l, return_density: returns/l, call_density: calls/l, comment_density: comments/l,
    docstring_density: docstrings/l };
}

export function domainFor(train: string[]) {
  let trace = 0, code = 0;
  for (const text of train) {
    const row = features(text,"trace");
    if (row.tools || row.turns >= 2) trace++;
    if (/^\s*(?:(?:async\s+)?(?:def|class|function|raise)\s+\w+|(?:if|for|while|try)\b.*[:{]|(?:(?:let|const|var)\s+)?[\w.]+\s*=(?!=))/m.test(text)) code++;
  }
  return code*2 >= train.length ? "code" : trace*2 >= train.length ? "trace" : "prose";
}

export function selectLayers(fitted: number[], n: number, band = "all", layers?: number[] | null) {
  ensure(fitted.length && ["all","middle","late"].includes(band), "Select a fitted probe and a valid layer band");
  if (layers != null) {
    ensure(Array.isArray(layers) && layers.length && new Set(layers).size === layers.length &&
      layers.every(i => Number.isInteger(i) && fitted.includes(i)), "Select unique fitted layers");
    return [...layers].sort((a,b) => a-b);
  }
  const all = [...fitted].sort((a,b) => a-b);
  if (band === "all") return all;
  const selected = all.filter(i => band === "middle" ? n/4 <= i+.5 && i+.5 <= 3*n/4 : i+.5 >= 2*n/3);
  if (selected.length) return selected;
  const distance = (i: number) => Math.abs(i+.5-n/2);
  return [band === "late" ? all.at(-1)! : all.sort((a,b) => distance(a)-distance(b))[0]];
}

function median(x: number[]) {
  const a = [...x].sort((a,b) => a-b);
  return (a[Math.floor((a.length-1)/2)] + a[Math.floor(a.length/2)])/2;
}

// Ridge-refit OMP. GCV charges one degree of freedom for the unpenalized intercept.
function fit(rows: Row[], y: number[], cap: number) {
  const n = rows.length, target = centered(y), norm = dot(target,target);
  let bias = mean(y), best = norm/(n-1)**2, residual = target, weights: Row = {};
  const columns = Object.keys(rows[0]).flatMap(key => {
    const x = rows.map(row => finite(row[key])), mu = mean(x), med = median(x), z = centered(x);
    const sigma = Math.sqrt(dot(z,z)/n), tol = 1e-12*Math.max(1,Math.abs(mu));
    if (sigma <= tol || (n >= 10 && x.filter(v => Math.abs(v-med)>tol).length < 2)) return [];
    return [{ key, mu, sigma, z: z.map(v => v/sigma) }];
  });
  const chosen: typeof columns = [];
  while (columns.length && chosen.length < Math.min(n-1,cap-1)) {
    const corr = columns.map(c => Math.abs(dot(c.z,residual)));
    const top = Math.max(...corr);
    if (top <= 1e-10*Math.sqrt(norm)) break;
    chosen.push(...columns.splice(corr.indexOf(top),1));
    const axes = svd(chosen.map(c => c.z));
    let local = Infinity;
    for (const lambda of [1e-4,.01,.1,1,10]) {
      const errors = target.slice(), w = chosen.map(() => 0);
      let df = 0;
      for (const { u, v, value } of axes) {
        const scale = value/(value*value + lambda), coef = scale*dot(u,target);
        df += value*scale;
        u.forEach((x,i) => errors[i] -= x*value*coef);
        v.forEach((x,i) => w[i] += x*coef/chosen[i].sigma);
      }
      const gcv = dot(errors,errors)/(n-1-df)**2;
      if (gcv < local) { local = gcv; residual = errors; }
      if (!Number.isFinite(gcv) || gcv >= best) continue;
      best = gcv;
      bias = finite(mean(y)-dot(w,chosen.map(c => c.mu)));
      weights = Object.fromEntries(chosen.map((c,i) => [c.key,finite(w[i])]));
    }
  }
  return { bias, weights };
}

function auc(x: number[], labels: boolean[]) {
  const n = labels.filter(Boolean).length;
  return !n || n === x.length ? null :
    (sum(ranks(x).filter((_,i) => labels[i]))-n*(n+1)/2)/(n*(x.length-n));
}

function sources(domain: string, { bias, weights }: CompiledRule) {
  const rule = JSON.stringify({ domain,bias,weights });
  return {
    "scanner.py": python + '\nRULE = ' + rule + '\n\ndef score(text):\n    return linear(features(text, RULE["domain"]), RULE["bias"], RULE["weights"])\n\nif __name__ == "__main__":\n    import sys\n    print(score(sys.stdin.read()))\n',
    "scanner.mjs": `const rule = ${rule};
const extract = ${features.toString()};
export function score(text) {
  const row = extract(text, rule.domain);
  return rule.bias + Object.entries(rule.weights).reduce((s,[k,v]) => s + row[k]*v,0);
}
export default score;
`,
  };
}

export async function distill(ctx: ResearchContext, body: Request): Promise<CompileResponse> {
  const { texts, labels, seed = 0, max_weights: cap = 12, fidelity_threshold: threshold = .88 } = body;
  const selector = (body.probe ?? body.selector)?.trim(), frac = body.holdout_fraction ?? body.holdout_frac ?? .3;
  ensure(selector && ["auto","prose","trace","code"].includes(body.domain ?? "auto"), "Select a geometry teacher and valid domain");
  ensure(Array.isArray(texts) && texts.length >= 4 && texts.length <= 2048 && texts.every(t => typeof t === "string" && t.trim()),
    "Supply 4–2048 nonempty documents");
  ensure(!labels || (Array.isArray(labels) && labels.length === texts.length && labels.every(v => v === 0 || v === 1)),
    "Supply one binary label per document");
  ensure(finite(frac)>0 && frac<1 && finite(threshold)>=0 && threshold<=1 && Number.isInteger(cap) && cap>=1 && cap<=256,
    "Invalid holdout fraction, threshold or weight budget");
  const order = permutation(texts.length, randomSource(seed));
  const cut = Math.max(2,Math.min(texts.length-2,roundEven(texts.length*frac)));
  const train = order.slice(cut), test = order.slice(0,cut);
  const domain = !body.domain || body.domain === "auto" ? domainFor(train.map(i => texts[i])) : body.domain;
  const teacher = ctx.compiler.teacher(selector);
  const y: number[] = [], coords: Row[] = [];
  let layers: number[];
  const start = performance.now();
  try {
    layers = selectLayers(Array.from(teacher.probe.layers),ctx.compiler.layerCount(),body.layer_band,body.layers);
    for (const text of texts) {
      ctx.progress(`Reading document ${y.length+1} of ${texts.length}`);
      const reading = teacher.probe.read(await captureText(ctx,text,layers), { subspace: true });
      y.push(finite(reading.coords?.[0]));
      const values = reading.subspace_coords_per_layer;
      const row: Row = {};
      for (const layer of layers) {
        const vector: number[] = values instanceof Map ? values.get(layer) : values?.[layer];
        ensure(vector?.length, "Teacher returned no subspace coordinates");
        vector.forEach((v,j) => row[`L${layer}.${j}`] = finite(v));
      }
      coords.push(row);
    }
  } finally { teacher.free(); }
  const teacherUs = (performance.now()-start)*1000/texts.length;
  const target = train.map(i => y[i]), actual = test.map(i => y[i]), split = median(target);
  const binary = actual.map(x => x>split), truth = labels ? test.map(i => !!labels[i]) : binary;
  const teacher_auc = auc(actual,truth);
  function evaluate(row: (i: number) => Row): CompiledRule {
    const { bias, weights } = fit(train.map(row),target,cap);
    const predict = (i: number) => {
      const x = row(i);
      return finite(bias + Object.entries(weights).reduce((s,[k,v]) => s+x[k]*v,0));
    };
    // Browser timers are quantized. Time batches rather than claiming sub-tick speedups.
    const t = performance.now();
    const pred = test.map(predict);
    let repetitions = 1;
    while (performance.now()-t < 1 && repetitions < 128) {
      test.forEach(predict);
      repetitions++;
    }
    const elapsed = Math.max(.001,performance.now()-t)*1000/(test.length*repetitions);
    const d = centered(actual), variance = dot(d,d), med = median(actual);
    // Only agreement may fall back to a within-holdout split. Labels stay sealed.
    const agreement = auc(pred,binary) ?? auc(pred,actual.map(x => x>med)) ?? auc(pred,actual.map(x => x>=med));
    const r2 = variance ? 1-sum(actual.map((x,i) => (x-pred[i])**2))/variance : NaN;
    return { bias, weights, heldout_r2: Number.isFinite(r2) ? r2 : null,
      heldout_spearman: correlation(ranks(actual),ranks(pred)), heldout_teacher_auroc: agreement,
      heldout_auroc: auc(pred,truth), microseconds_per_doc: elapsed, speedup_vs_teacher: teacherUs/elapsed };
  }
  const tier1 = evaluate(i => features(texts[i],domain)), tier2 = evaluate(i => coords[i]);
  const retention = labels && teacher_auc !== null && teacher_auc>.5 && tier1.heldout_auroc !== null
    ? (tier1.heldout_auroc-.5)/(teacher_auc-.5) : null;
  const required = [tier1.heldout_r2,tier1.heldout_spearman,tier1.heldout_teacher_auroc];
  const external = labels && teacher_auc !== null;
  if (external) required.push(retention);
  const fidelity = required.every(v => v !== null) ? Math.min(...required) : null;
  const saturated = fidelity === null || fidelity < threshold;
  const receipt = { format_version: 1, model: ctx.modelId, selector, domain, seed, train_count: train.length,
    heldout_indices: test, layers, label_source: labels ? "binary" : "training median", teacher_auroc: teacher_auc,
    teacher_microseconds_per_doc: teacherUs, tier1, tier2, tier2_input: "Whitened L{layer}.{axis} coordinates. Timing excludes encoder.",
    fidelity_threshold: threshold, fidelity, excess_auroc_retention: retention, tier1_saturated: saturated,
    fidelity_metric: external ? "Min(excess AUROC retention, teacher agreement)" : "Teacher agreement",
    boundary: saturated ? "R², Spearman, teacher AUROC and any required retention must each meet the threshold. Keep the encoder and inspect Tier 2."
      : "Threshold met on this holdout only. Validate on new sources before deployment." };
  const digest = bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(receipt))));
  return { ...receipt, tier2_metrics:tier2, sha256:digest, sources:{
    ...sources(domain,tier1), "guard.json":JSON.stringify({ ...receipt, sha256:digest },null,2),
  } };
}
