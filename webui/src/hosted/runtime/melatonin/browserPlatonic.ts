/**
 * Compare portable drowse anchors and circuit signatures against the loaded model.
 * Fit on training prompts and score held-out prompts with seeded controls.
 * Captures stay local to the request and each temporary ablation is freed after scoring.
 */
import type { CircuitSignature, CircuitTransferReport, ContrastItem, UnitSignature } from "../../../lib/types";
import type { BrowserUnitsService } from "../units/unitsService";
import { layerSpec, headMeanLayerOffset } from "../units/blockSpec";
import { anatomyTapLayout, f32Tensor } from "../modelBackend";
import { driveReplay } from "../units/nodeReplay";
import type { RuntimePlatonicService } from "../../../lib/runtime/contracts";
import type { PlatonicTransferResponse } from "../../../lib/types";
import { ensure, finite, mean, randomSource } from "../../../lib/witness/metrics";
import type { SerializedMahalanobisWhitener as Metric } from "../../fitting/workerContracts";
import { buildDrowseArchive } from "../../artifacts/builder";
import { readVerifiedDrowseArchiveFile, validateDrowseArchive } from "../../artifacts/drowseArchive";
import type { PortableAnchors } from "../../artifacts/types";
import { choice, promptMessages, gaussian, type ResearchContext } from "./browserVerify";
import { captureText, lastContent } from "./researchCapture";
import { centered, cholesky, correlation, cross, dot, mul, permutation, range, ranks, roundEven, solve, svd,
  transpose, type Matrix } from "./researchMath";
import defaults from "./anchorPrompts.json";

type Body<K extends keyof RuntimePlatonicService> = Parameters<RuntimePlatonicService[K]>[0];
const depth = (i: number,n: number) => i/Math.max(1,n-1);
const draws = 24;

function whiten(metric: Metric, row: number[]) {
  const { basis, columns, ridge, eigenvalues } = metric;
  const scale = 1/Math.sqrt(ridge);
  const output = row.map(x => x*scale);
  eigenvalues.forEach((value,i) => {
    const axis = basis.subarray(i*columns,(i+1)*columns);
    const correction = dot(row,axis)*(1/Math.sqrt(value+ridge)-scale);
    for (let j = 0; j < columns; j++) output[j] += correction*axis[j];
  });
  return output;
}

async function capture(ctx: ResearchContext, prompts: string[], layers: number[]) {
  const metrics = ctx.compiler.fittingWhiteners();
  const data = new Map(layers.map(layer => [layer,[] as Matrix]));
  for (const [i,prompt] of prompts.entries()) {
    ctx.progress(`Capturing anchor ${i+1} of ${prompts.length}`);
    const row = await captureText(ctx,prompt,layers);
    for (const layer of layers) {
      const metric = metrics.get(layer);
      ensure(metric && metric.columns === row[layer].length, "Every anchor layer needs a matching neutral whitener");
      data.get(layer)!.push(Array.from(row[layer],(x,j) => finite(x-metric.mean[j])));
    }
  }
  return (layer: number) => ({ metric:metrics.get(layer)!, rows:data.get(layer)! });
}

// Modified Gram-Schmidt on the small set of directions, with reorthogonalization.
function orthogonal(rows: Matrix) {
  const basis: Matrix = [];
  for (const row of rows) {
    const v = row.slice();
    for (let pass = 0; pass < 2; pass++) for (const axis of basis) {
      const factor = dot(axis,v);
      for (let j = 0; j < v.length; j++) v[j] -= factor*axis[j];
    }
    const norm = Math.sqrt(dot(v,v));
    if (!(norm > 1e-12)) return null;
    basis.push(v.map(x => x/norm));
  }
  return basis;
}

export async function exportAnchors(ctx: ResearchContext, { name, anchor_prompts: prompts = defaults }: Body<"exportAnchors">,
  installed?: (name:string, signal:AbortSignal) => Promise<Blob>) {
  const source = ctx.compiler.portableManifold(name);
  ensure(Array.isArray(prompts) && prompts.length>=8 && prompts.length<=1024 && new Set(prompts).size===prompts.length &&
    prompts.every(p => typeof p==="string" && p.trim() && [...p].length<=4096), "Supply 8–1024 distinct nonblank anchor prompts");
  const n = prompts.length, rng = randomSource(0);
  let budget = 249000;
  const selected = [...source.layers].sort((a,b) => b.share-a.share).filter(({ rank }) => {
    const bytes = 256 + (1+draws)*4*n*rank;
    if (bytes > budget || rank >= n-Math.max(4,Math.floor(n/4))) return false;
    budget -= bytes;
    return true;
  });
  ensure(selected.length,"Adjust the number of prompts to fit the source rank and 24 controls within 250 KB");
  const readRows = await capture(ctx,prompts,selected.map(l => l.layer));
  const anchors: PortableAnchors = { source_model_id:ctx.modelId, source_model_fingerprint:source.fingerprint,
    nodes_sha256:source.nodesDigest, n_layers:ctx.compiler.layerCount(), prompts, projections:{},
    cross_covariance_spectra:{}, direction_null_projections:{} };
  for (const { layer,rank,read } of selected) {
    ctx.progress("Projecting layer " + layer);
    const { metric,rows } = readRows(layer);
    const y = rows.map(row => read.map(axis => finite(dot(row,axis))));
    anchors.projections[layer] = y;
    const x = rows.map(row => whiten(metric,row));
    const cov = mul(transpose(y).map(centered),x).map(row => row.map(v => v/n));
    anchors.cross_covariance_spectra[layer] = svd(cov).map(s => s.value);
    // In the serialized eigenbasis the neutral Gram is diagonal, with
    // eigenvalues e/(e+ridge). Condition it in Float64 before drawing frames.
    const { columns, basis, eigenvalues, ridge } = metric;
    const gram = Array.from(eigenvalues,e => e/(e+ridge));
    const threshold = Math.max(...gram)*1e-6;
    const frame = range(gram.length).filter(i => gram[i]>threshold)
      .map(i => basis.subarray(i*columns,(i+1)*columns));
    ensure(frame.length>=rank,"Neutral span too small for matched source controls");
    const neutral = x.map(row => frame.map(axis => dot(row,axis)));
    anchors.direction_null_projections[layer] = range(draws).map(() => {
      const directions = orthogonal(range(rank).map(() => frame.map(() => gaussian(rng.draw))));
      ensure(directions,"Degenerate random frame");
      return cross(neutral,directions);
    });
  }
  // Installed packs were opened on temporary OPFS exports at model load.
  // Reacquire the bytes and bind the export to the exact fitted closure.
  let archive = source.archive;
  if (source.installed) {
    ensure(installed,"Installed archive repository unavailable");
    const file = await installed(source.namespace+"/"+source.name,ctx.signal);
    archive = await validateDrowseArchive(file,{ signal:ctx.signal });
    ensure(JSON.stringify(archive.files) === JSON.stringify(source.archive.files),"The installed pack changed during capture");
  }
  const { primary,template,producer } = archive.manifest;
  const files: Record<string,Uint8Array> = {};
  for (const path of Object.keys(archive.files)) {
    if (!path.startsWith("anchors/")) files[path] = await readVerifiedDrowseArchiveFile(archive,path,ctx.signal);
  }
  const blob = await buildDrowseArchive({ primary,template,source:archive.manifest.source,producerVersion:producer.version,files,anchors });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i=0; i<bytes.length; i+=16384) binary += String.fromCharCode(...bytes.subarray(i,i+16384));
  return { filename:source.name+".drowse", archive_base64:btoa(binary) };
}

function trainingKernel(x: Matrix, train: number[], test: number[]) {
  const centeredX = transpose(transpose(train.map(i => x[i])).map(centered));
  const kernel = cross(centeredX,centeredX);
  const ridge = 1e-4*Math.max(1e-12,mean(kernel.map((row,i) => row[i])));
  const l = cholesky(kernel,ridge);
  const held = test.map(i => x[i]);
  return (y: Matrix) => {
    const targets = transpose(train.map(i => y[i])).map(centered);
    ensure(targets.length<train.length && targets.length<=x[0].length,"Insufficient target width or training rows");
    const basis = orthogonal(mul(targets.map(col => solve(l,col)),centeredX));
    if (!basis) return null;
    // Rotate the ridge frame by U Vᵀ, fitted exclusively on the training anchors.
    const fitted = cross(centeredX,basis);
    const covariance = mul(targets,fitted).map(col => col.map(v => v/train.length));
    const axes = svd(covariance);
    const aligned = mul(transpose(axes.map(a => a.v)),mul(axes.map(a => a.u),basis));
    return { expected:transpose(test.map(i => y[i])), observed:transpose(cross(held,aligned)), singular:axes.map(a => a.value) };
  };
}
const pValue = (scores: number[], observed: number) => (1+scores.filter(v => v>=observed).length)/(1+scores.length);

export async function align(ctx: ResearchContext, bundle: PortableAnchors, n_nulls=99, seed=0): Promise<PlatonicTransferResponse> {
  ensure(Number.isSafeInteger(n_nulls) && n_nulls>=1 && n_nulls<=9999,"Invalid permutation count");
  const rng = randomSource(seed), order = permutation(bundle.prompts.length,rng);
  const split = Math.max(4,Math.floor(order.length/4)), test = order.slice(0,split), train = order.slice(split);
  const count = ctx.compiler.layerCount(), mapping = new Map<number,number>();
  const target = (src: number) => depth(src,bundle.n_layers)*(count-1);
  const offset = (src: number) => Math.abs(target(src)-roundEven(target(src)));
  const sources = Object.keys(bundle.projections).map(Number).sort((a,b) => offset(a)-offset(b) || a-b);
  for (const src of sources) if (!mapping.has(roundEven(target(src)))) mapping.set(roundEven(target(src)),src);
  const read = await capture(ctx,bundle.prompts,[...mapping.keys()]);
  const layers: PlatonicTransferResponse["layers"] = [], expected: Matrix = [], observed: Matrix = [];
  const controls = new Map(range(bundle.direction_null_projections[sources[0]]?.length ?? 0).map(i => [i,[] as number[]]));
  const legacy = !controls.size;
  for (const [layer,src] of mapping) {
    ctx.progress("Aligning layer " + layer);
    const { rows,metric } = read(layer), fit = trainingKernel(rows.map(row => whiten(metric,row)),train,test);
    const frame = fit(bundle.projections[src]);
    ensure(frame,"Training anchors collapse at layer " + layer);
    expected.push(...frame.expected);
    observed.push(...frame.observed);
    layers.push({ source_layer:src,target_layer:layer,cross_covariance_singular_values:frame.singular });
    for (const [k,values] of controls) {
      const control = fit(bundle.direction_null_projections[src][k]);
      if (!control) controls.delete(k);
      else values.push(...control.expected.map((col,i) => correlation(col,control.observed[i]) ?? 0));
    }
  }
  ensure(legacy || controls.size,"All matched controls collapsed");
  const score = (cols: Matrix) => mean(cols.map((col,i) => correlation(col,observed[i]) ?? 0));
  const pearson = score(expected);
  const spearman = mean(expected.map((col,i) => correlation(ranks(col),ranks(observed[i])) ?? 0));
  const sign_agreement = mean(expected.map((col,i) => mean(col.map((v,j) => Number(Math.sign(v)===Math.sign(observed[i][j]))))));
  const null_scores = range(n_nulls).map(() => {
    const p = permutation(split,rng);
    return score(expected.map(col => p.map(i => col[i])));
  });
  const p_value = pValue(null_scores,pearson), direction_null_scores = [...controls.values()].map(mean);
  const direction_p_value = legacy ? null : pValue(direction_null_scores,pearson);
  const excess = legacy ? null : pearson-mean(direction_null_scores);
  const pass = legacy || (direction_p_value!<=.05 && excess!>0);
  return { source_model_id:bundle.source_model_id,target_model_id:ctx.modelId,layers,pearson,reality_score:pearson,
    spearman,sign_agreement,p_value,null_scores,direction_null_scores,direction_p_value,excess_reality_score:excess,
    excess_over_random_directions:excess, legacy_prompt_permutation_only:legacy, train_indices:train,held_out_indices:test,
    verdict: pass && p_value<=.01 && pearson>=.5 ? "UNIVERSAL_CONCEPT" :
      pass && p_value<=.05 && pearson>0 ? "PARTIAL_TRANSFER" : "MODEL_SPECIFIC_QUIRK" };
}

export async function transfer(ctx: ResearchContext, body: Body<"transfer">, installed?: (name:string) => Promise<Blob>) {
  ensure(!body.save,"Browser transfer reports do not install model variants");
  ensure(!!body.archive_base64 !== !!body.name,"Choose one archive or installed pack");
  const source = body.archive_base64 ? Uint8Array.from(atob(body.archive_base64),c => c.charCodeAt(0)) : await installed?.(body.name!);
  ensure(source,"Missing installed archive");
  const { anchors } = await validateDrowseArchive(source,{ signal:ctx.signal });
  ensure(anchors,"Export a v2 .drowse archive with anchors first");
  return align(ctx,anchors,body.n_nulls,body.seed);
}

type Sites = Awaited<ReturnType<BrowserUnitsService["circuitSites"]>>;
function contrasts(values: (string|ContrastItem)[]) {
  ensure(Array.isArray(values) && values.length && values.length<=128,"Provide 1–128 contrasts");
  return values.map(value => {
    const { prompt, positive="yes", negative="no", direction } = typeof value==="string" ? { prompt:value } : value;
    ensure(prompt?.trim() && prompt.length<=4096 && positive && negative && positive!==negative &&
      (direction == null || Math.abs(direction)===1), "Provide nonblank prompts and different completions");
    return { prompt,positive,negative,...(direction == null ? {} : { direction }) };
  });
}
function unitRef(unit: string) {
  const match = /^L(0|[1-9]\d*)\/(Q|ov)(0|[1-9]\d*)$/.exec(unit);
  ensure(match,"Choose an attention Q head or OV neuron");
  const kind: UnitSignature["kind"] = match[2]==="Q" ? "head" : "ov";
  return { unit, kind, layer:Number(match[1]), index:Number(match[3]) };
}
function countAt(sites: Sites,layer: number,kind: UnitSignature["kind"]) {
  const ls = layerSpec(sites.spec,layer);
  return kind==="head" ? (ls.deltanet ? 0 : ls.nHeads) : (ls.mixerGated ? ls.nHeads*ls.headDim : 0);
}

function normalize(xs: number[]) {
  const scale = Math.max(...xs.map(Math.abs)) || 1;
  const v = xs.map(x => finite(x)/scale), norm = Math.sqrt(dot(v,v)) || 1;
  return v.map(x => x/norm);
}

// A single unsteered replay per prompt supplies all the candidate activations.
// Use the first distinguishing token pair for matching, full sequences for testing.
async function profiles(ctx: ResearchContext, sites: Sites, names: string[], items: ReturnType<typeof contrasts>) {
  const { backend,spec,width:d,statistics } = sites;
  const refs = names.map(unitRef), layers = [...new Set(refs.map(ref => ref.layer))];
  const layout = anatomyTapLayout(d,spec);
  const out = new Map(names.map(name => [name,[] as number[]]));
  const n = layers.length, widest = Math.max(...layers.map(layer => {
    const ls = layerSpec(spec,layer);
    return ls.nHeads*ls.headDim;
  }));
  for (const { prompt,positive,negative } of items) {
    ctx.progress("Reading circuit activations");
    const a = ctx.runtime.tokenize(positive), b = ctx.runtime.tokenize(negative);
    const j = a.findIndex((token,i) => i<b.length && token!==b[i]);
    ensure(j>=0,"Choose completions that differ before either ends");
    const tokens = ctx.runtime.tokenize(prompt), position = lastContent(tokens,ctx.runtime.contentSkipIds);
    ensure(position>=0 && tokens.length<=ctx.runtime.maxSequence,"Invalid circuit prompt length");
    const ids = Int32Array.from(tokens.slice(0,position+1));
    const replay = await driveReplay(backend,{ program:null,anatomyPosition:position,activity:null,patternLayers:null },
      { ids,promptLength:ids.length,rawIds:new Int32Array(),spans:[] },{ signal:ctx.signal });
    try {
      const taps = replay.anatomyTaps!.data;
      // A common zero state keeps final-norm gain fixed across all probe prompts.
      const u = (await backend.unembedCotangent(f32Tensor(new Float32Array(2*d),[2,d]),Int32Array.of(a[j],b[j]))).data;
      const g = new Float32Array(n*d), z = new Float32Array(n*widest), written = new Float32Array(n*d);
      layers.forEach((layer,i) => {
        const at = layer*layout.stride, ls = layerSpec(spec,layer), start = headMeanLayerOffset(spec,layer);
        written.set(taps.subarray(at+layout.attnO,at+layout.attnO+d),i*d);
        for (let k=0; k<d; k++) g[i*d+k] = u[k]-u[d+k];
        for (let k=0; k<ls.nHeads*ls.headDim; k++) z[i*widest+k] = taps[at+layout.z+k]-statistics.headMean[start+k];
      });
      const effects = (await backend.ovContributions!(f32Tensor(g,[n,d]),f32Tensor(z,[n,widest]),
        f32Tensor(written,[n,d]),Int32Array.from(layers))).data;
      for (const { unit,kind,layer,index } of refs) {
        const width = kind==="head" ? layerSpec(spec,layer).headDim : 1;
        const start = layers.indexOf(layer)*widest+index*width;
        let value = 0;
        for (let k=0; k<width; k++) value += effects[start+k];
        out.get(unit)!.push(finite(value));
      }
    } finally { if (replay.patterns) await backend.release(replay.patterns); }
  }
  for (const [key,x] of out) out.set(key,normalize(x));
  return out;
}

async function margins(ctx: ResearchContext, items: ReturnType<typeof contrasts>, units: string[] = []) {
  const steering = units.length ? ctx.compiler.temporaryAblation(units) : null;
  try {
    const hook = steering ? { program:steering.program, gates:{ units:await ctx.runtime.unitGates(steering.unitGates),
      residual:steering.residualGates } } : null;
    const values = [];
    for (const { prompt,positive,negative } of items) {
      const { logprobs } = await choice(ctx,promptMessages(prompt),[positive,negative],hook);
      values.push(finite(logprobs![0]-logprobs![1]));
    }
    return values;
  } finally { steering?.program?.free(); }
}

export async function exportCircuit(ctx: ResearchContext, service: BrowserUnitsService,
  { units:names,probe_prompts }: Body<"exportCircuit">): Promise<CircuitSignature> {
  const probes = contrasts(probe_prompts), sites = await service.circuitSites(), n = ctx.compiler.layerCount();
  ensure(Array.isArray(names) && names.length>=1 && names.length<=128 && new Set(names).size===names.length,"Choose 1–128 distinct units");
  const refs = names.map(unitRef);
  for (const ref of refs) ensure(ref.layer<n && ref.index<countAt(sites,ref.layer,ref.kind),"Unavailable unit "+ref.unit);
  const readings = await profiles(ctx,sites,names,probes), base = await margins(ctx,probes);
  const sign = async (group: string[]) => Math.sign(mean((await margins(ctx,probes,group)).map((x,i) => x-base[i]))) as -1|0|1;
  const units: UnitSignature[] = [];
  for (const { unit,kind,layer } of refs) {
    const profile = readings.get(unit)!;
    units.push({ unit,kind,relative_depth:depth(layer,n),profile,effect_sign:await sign([unit]),
      top_probe_indices:range(profile.length).sort((a,b) => Math.abs(profile[b])-Math.abs(profile[a])).slice(0,8) });
  }
  return { source_model_id:ctx.modelId,n_layers:n,probe_prompts:probes,units,
    effect_sign:names.length===1 ? units[0].effect_sign : await sign(names) };
}

// Augment a previous match when overlapping depth bands leave a unit no free candidate.
function assign(bands: Map<string,string[]>) {
  const owner = new Map<string,string>();
  function place(src: string, seen: Set<string>): boolean {
    const choices = bands.get(src)!;
    for (const dst of choices) if (!owner.has(dst)) { owner.set(dst,src); return true; }
    for (const dst of choices) if (!seen.has(dst)) {
      seen.add(dst);
      if (place(owner.get(dst)!,seen)) { owner.set(dst,src); return true; }
    }
    return false;
  }
  for (const [src] of [...bands].sort((a,b) => a[1].length-b[1].length))
    ensure(place(src,new Set()),"No one-to-one circuit match for "+src);
  return Object.fromEntries([...owner].map(([dst,src]) => [src,dst]));
}

export async function transferCircuit(ctx: ResearchContext, service: BrowserUnitsService,
  { signature,contrast_items,n_null_circuits=49,depth_tolerance=1,seed=0 }: Body<"transferCircuit">): Promise<CircuitTransferReport> {
  const probes = contrasts(signature.probe_prompts), items = contrasts(contrast_items);
  ensure(items.every(p => !probes.some(q => q.prompt===p.prompt)),"Reserve distinct held-out contrasts");
  const predicted = items.map(p => p.direction ?? signature.effect_sign);
  ensure(predicted.every(v => v===1 || v===-1),"Specify a nonzero predicted direction");
  ensure(Number.isSafeInteger(depth_tolerance) && depth_tolerance>=0 && Number.isInteger(n_null_circuits) &&
    n_null_circuits>=1 && n_null_circuits<=99 && signature.units.length>=1 && signature.units.length<=128 &&
    Number.isSafeInteger(signature.n_layers) && signature.n_layers>0,"Invalid circuit signature or null count");
  const rng = randomSource(seed), sites = await service.circuitSites(), n = ctx.compiler.layerCount();
  const bands = new Map<string,string[]>();
  for (const { unit,kind,relative_depth,profile } of signature.units) {
    const ref = unitRef(unit);
    ensure(ref.kind===kind && ref.layer<signature.n_layers && !bands.has(unit) && profile.length===probes.length &&
      Math.abs(depth(ref.layer,signature.n_layers)-relative_depth)<1e-6,"Inconsistent source unit "+unit);
    const center = roundEven(relative_depth*(n-1));
    bands.set(unit,range(n).filter(i => Math.abs(i-center)<=depth_tolerance).flatMap(i =>
      range(countAt(sites,i,kind)).map(j => "L"+i+"/"+(kind==="head" ? "Q" : "ov")+j)));
  }
  assign(bands);
  const candidates = [...new Set([...bands.values()].flat())];
  const readings = await profiles(ctx,sites,candidates,probes);
  const scores = new Map<string,Map<string,number>>();
  for (const { unit,profile } of signature.units) {
    const src = normalize(profile), values = new Map(bands.get(unit)!.map(dst => [dst,dot(src,readings.get(dst)!)]));
    scores.set(unit,values);
    bands.get(unit)!.sort((a,b) => values.get(b)!-values.get(a)!);
  }
  const best = ([unit,choices]: [string,string[]]) => scores.get(unit)!.get(choices[0])!;
  const matches = assign(new Map([...bands].sort((a,b) => best(b)-best(a))));
  const similarities = Object.fromEntries(Object.entries(matches).map(([name,dst]) => [name,scores.get(name)!.get(dst)!]));
  const base = await margins(ctx,items), cache = new Map<string,number[]>();
  async function evaluate(group: Record<string,string>) {
    const names = Object.values(group).sort(), key = names.join(",");
    if (!cache.has(key)) cache.set(key,(await margins(ctx,items,names)).map((x,i) => x-base[i]));
    const shifts = cache.get(key)!;
    return { shifts,rate:mean(shifts.map((x,i) => Number(x*predicted[i]>0))) };
  }
  const { shifts,rate } = await evaluate(matches), null_rates: number[] = [];
  for (let i=0; i<n_null_circuits; i++) {
    ctx.progress("Testing null circuit "+(i+1));
    const random = new Map([...bands].map(([key,v]) => [key,permutation(v.length,rng).map(j => v[j])]));
    null_rates.push((await evaluate(assign(random))).rate);
  }
  return { source_model_id:signature.source_model_id,target_model_id:ctx.modelId,matches,similarities,shifts,
    predicted_directions:predicted,fraction_predicted_direction:rate,null_rates,p_value:pValue(null_rates,rate) };
}
