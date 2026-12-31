import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fixture } from "./research-fixture.mjs";

const { ctx,load,close } = await fixture();
after(close);
const { features,domainFor,selectLayers,distill } = await load("hosted/runtime/melatonin/browserCompiler");
const { computeDivergence,divergence,ReflexRun,branchTokens } = await load("hosted/runtime/melatonin/browserReflex");
const { streamMelatoninGeneration } = await load("hosted/runtime/melatonin/melatoninGeneration");
const { SessionPrefix } = await load("hosted/runtime/melatonin/sessionPrefix");
const { MelatoninBackend } = await load("hosted/runtime/melatonin/melatoninBackend");
const { DrowseSampler } = await load("hosted/runtime/melatonin/drowseSampler");
const { permutation } = await load("hosted/runtime/melatonin/researchMath");
const { randomSource } = await load("lib/witness/metrics");

test("layer centers, sparse fallbacks, explicit overrides, Python split", () => {
  const all = Array.from({length:12},(_,i) => i);
  assert.deepEqual(selectLayers(all,12),all);
  assert.deepEqual(selectLayers(all,12,"middle"),[3,4,5,6,7,8]);
  assert.deepEqual(selectLayers(all,12,"late"),[8,9,10,11]);
  assert.deepEqual(selectLayers([0,11],12,"middle"),[0]);
  assert.deepEqual(selectLayers([0,1],12,"late"),[1]);
  assert.deepEqual(selectLayers(all,12,"middle",[11,1]),[1,11]);
  assert.throws(() => selectLayers(all,12,"all",[1,1]));
  assert.deepEqual(permutation(10,randomSource(0)),[7,8,1,5,3,4,2,0,9,6]);
});
test("masked code, lexical counts, auto domain", () => {
  const text = "def f():\n    if x:\n        return f() # return\n    '''if'''";
  const row = features(text,"code");
  assert.equal(row.depth,2);
  assert.equal(row.nested_returns,1);
  assert.equal(row.comment_density,.25);
  assert.equal(row.docstring_density,.25);
  assert.equal(features("if (x) { f({}); }","code").depth,2);
  assert.equal(features("Maybe, perhaps? 🪐","prose").hedges,2);
  assert.equal(features("user failed\nuser failed","trace").repeated_lines,1);
  assert.deepEqual([text,"user assistant tool_call","perhaps"].map(t => domainFor([t])),["code","trace","prose"]);
});

function research(texts, scores) {
  const captured = [], ids = new Map(texts.map((t,i) => [t,i]));
  let freed = false;
  const teacher = { layers:[0,1,2,3], read(hidden, options) {
    assert.equal(options.subspace,true);
    assert.deepEqual(Object.keys(hidden),["1","2"]);
    return { coords:[hidden[1][0]],subspace_coords_per_layer:{1:[hidden[1][0]],2:[0]} };
  }};
  return { ...ctx, captured, freed:() => freed, compiler:{ layerCount:()=>4,teacher:() => ({ probe:teacher,free(){freed=true;} }) },
    runtime:{ ...ctx.runtime,tokenize:t => [ids.get(t),999], contentSkipIds:new Set([999]),
      capturePreparedPositions({inputIds},positions,layers) {
        assert.deepEqual(positions,[0]);
        captured.push(layers);
        return { layerCount:2,positionCount:1,hiddenSize:1,values:Float32Array.of(scores[inputIds[0]],0) };
      } } };
}
test("compiling with null layers uses the same fitted band as omitted layers",async () => {
  const texts = ["a","bb","ccc","dddd"], scores = [1,2,3,4];
  const body = {probe:"p",texts,layer_band:"middle"};
  const omitted = await distill(research(texts,scores),body);
  const explicit = await distill(research(texts,scores),{...body,layers:null});
  assert.deepEqual(explicit.layers,omitted.layers);
  assert.deepEqual(explicit.layers,[1,2]);
});
test("NaN GCV leaves the intercept fit intact",async t => {
  const texts = ["a","bb","ccc","dddd"];
  // Each standardized column on two training rows has squared norm 2.
  // Inject a failed singular value while keeping the teacher and inputs finite.
  const sqrt = Math.sqrt;
  let failures = 0;
  t.mock.method(Math,"sqrt",x => {
    if (x !== 2) return sqrt(x);
    failures++;
    return NaN;
  });
  const report = await distill(research(texts,[10,20,30,40]),{ probe:"p",texts,layer_band:"middle" });
  assert.ok(failures);
  assert.deepEqual(report.tier1.weights,{});
  assert.deepEqual(report.tier2.weights,{});
});
test("Ridge OMP recovers a lexical teacher and both standalone scanners execute",async () => {
  const texts = Array.from({length:40},(_,i) => "hello"+"!".repeat(i)), scores = texts.map(t => 2*t.length-3);
  const context = research(texts,scores);
  const report = await distill(context,{ probe:"p",texts,layer_band:"middle" });
  assert.equal(report.tier1_saturated,false);
  assert.ok(report.tier2.heldout_r2>.99 && context.freed());
  assert.deepEqual(context.captured,Array(40).fill([1,2]));
  const module = await import("data:text/javascript;base64,"+Buffer.from(report.sources["scanner.mjs"]).toString("base64"));
  const doc = "a test!🪐", row = features(doc,"prose");
  const expected = report.tier1.bias+Object.entries(report.tier1.weights).reduce((s,[k,v]) => s+v*row[k],0);
  assert.equal(module.score(doc),expected);
  assert.equal(Number(execFileSync("python3",["-c",report.sources["scanner.py"]],{input:doc})),expected);
  assert.deepEqual(JSON.parse(JSON.stringify(report)),report);
});
test("perfect length-confounded label AUROC cannot override poor teacher agreement",async () => {
  const texts = Array.from({length:100},(_,i) => "x".repeat(i+1)), labels = texts.map((_,i) => Number(i>=50));
  const scores = labels.map((v,i) => 100*v + (i*59)%97);
  const report = await distill(research(texts,scores),{ selector:"p",texts,labels,layer_band:"middle" });
  assert.equal(report.teacher_auroc,1);
  assert.equal(report.tier1.heldout_auroc,1);
  assert.equal(report.excess_auroc_retention,1);
  assert.ok(report.tier1.heldout_r2<.88);
  assert.equal(report.tier1_saturated,true);
});
test("degenerate teacher saturates and non-finite readings release teacher",async () => {
  const texts = ["a","b","c","d"];
  const body = {probe:"p",texts,layer_band:"middle"};
  assert.equal((await distill(research(texts,[1,1,1,1]),body)).tier1_saturated,true);
  const bad = research(texts,[NaN]);
  await assert.rejects(distill(bad,body),/finite/);
  assert.ok(bad.freed());
});
test("default entropy floor never flags confident unique prose, repetition trips patience",() => {
  const run = new ReflexRun([{kind:"anti_collapse"}]), tokens = [];
  for (let i=0;i<100;i++) { tokens.push(i); assert.equal(run.observe(tokens,0,1,{}),null); }
  for (let i=0;i<32;i++) { tokens.push(7); if(run.observe(tokens,0,1,{})===0) break; }
  assert.equal(run.events[0].action,"stop");
  const pulse = new ReflexRun([{kind:"anti_collapse",entropy_floor:.1,patience:1,action:"pulse"}]);
  assert.equal(pulse.observe([1],0,1,{}),1.5);
  const sampler = new DrowseSampler({temperature:0,topP:1,topK:0,seed:7,presencePenalty:0,frequencyPenalty:0},3);
  const logits = Float32Array.of(3,2,1);
  assert.ok(sampler.sample(logits,[],0,0,null,1.5).entropyNats>0);
  assert.equal(sampler.sample(logits).entropyNats,0);
});
test("divergence uses calibrated half-open spans and preserves gaps",() => {
  const report = computeDivergence([1,.9,.8,1],[0,-1,null,-2]);
  assert.equal(report.flagged_tokens,3);
  assert.equal(report.divergence[0],.5);
  assert.deepEqual(report.spans.map(s => [s.start,s.end]),[[0,2],[3,4]]);
  assert.throws(() => computeDivergence([],[],{sigma:0}));
});
test("divergence spans stay local to the selected reply when earlier turns shift",() => {
  const token = (logprob,z) => ({logprob,measurements:{instruments:{},scores:{p:z}}});
  const first = {id:"first",tokens:[token(0,-2)]};
  const second = {id:"second",tokens:[token(1e-7,0),token(Math.log(.5),1)]};
  const loom = {probePath(id) {
    assert.equal(id,second.id);
    return {nodes:[first,{id:"question"},second]};
  }};
  const expected = computeDivergence([1,.5],[0,1]);
  assert.deepEqual(divergence(loom,second.id,"p"),expected);
  first.tokens.unshift(token(0,-3),token(0,-4));
  assert.deepEqual(divergence(loom,second.id,"p"),expected);
  assert.deepEqual(divergence(loom,{node_id:second.id,probe_name:"p",p_token:[.5,1]}),
    computeDivergence([.5,1],[0,1]));
});
test("null divergence threshold pauses only below the probe threshold",() => {
  const rule = {kind:"verify_pause",probe:"p",threshold:1,divergence_threshold:null};
  const run = new ReflexRun([rule]);
  assert.equal(run.observe([0],0,1,{p:1}),null);
  assert.equal(run.observe([0,1],0,.1,{p:.9}),0);
  assert.equal(run.events[0].action,"reflex_pause");
  assert.throws(() => new ReflexRun([{...rule,divergence_threshold:Infinity}]),/Invalid reflex/);
});
test("branch alternatives deduplicate and exclude EOS and the doubted token",async () => {
  const event = {k:2,token_id:0};
  const alts = [0,1,1,3,2].map((id,i) => ({ id,logprob:-i }));
  assert.deepEqual(await branchTokens(event,alts,new Set([3]),() => assert.fail()),[1,2]);
  assert.deepEqual(await branchTokens(event,[],new Set([3]),async () => Float32Array.of(9,4,5,7)),[2,1]);
});

function branchRun({session=true,stateful=false,branchAt=0,fail}={}) {
  const ids = Array.from({length:13},(_,i) => i%3);
  const calls = [], rewinds = [];
  const kv = {
    length:0,
    reset() { this.length = 0; },
    truncate(n) {
      rewinds.push(n);
      if (fail === "truncate") throw new Error("cannot rewind");
      this.length = n;
    },
  };
  const prefix = new SessionPrefix(kv);
  const engine = {
    vocabSize:4,maxSequence:64,prefillChunkSize:7,stopTokenIds:new Set([3]),specialTokenIds:[3],
    session:session ? kv : undefined,sessionPrefix:session ? prefix : undefined,
    resetSession:() => prefix.reset(),
    renderPrompt:() => ({ids,thinking:false}),decode:tokens => tokens.join(""),
    prepareSteering:async () => ({hooks:{},reset(){},begin(){}}),
    async forward(tokens,hooks,mode) {
      assert.ok(tokens.length <= this.prefillChunkSize);
      calls.push([tokens,mode]);
      kv.length += tokens.length;
      if (fail === "forward" && rewinds.length) throw new Error("branch forward failed");
      return {logits:mode === "last" ? Float32Array.of(8,2,4,1) : null,reads:{}};
    },
  };
  const plan = {
    input:{kind:"raw",prompt:"long prompt"},sampling:{temperature:0,max_tokens:2,return_top_k:0},
    reflexes:[{kind:"branch_on_doubt",probe:"p"}],
    hookProgram:stateful ? {program:{stateLens:[1]},gates:{}} : null,
  };
  const measurements = {
    actions:[{op:"read"}],observe(){},finish(){},
    token:async (_,step) => ({measurements:{instruments:{geometry:{readings:{p:{coords:[step < branchAt ? 1 : -1]}}}}}}),
  };
  const run = () => streamMelatoninGeneration(engine,plan,()=>{},()=>false,measurements);
  return {run,calls,rewinds,kv,prefix};
}
test("branch replay clears the KV session and reusable prefix even if its forward fails",async () => {
  for (const fail of ["forward","truncate",undefined]) {
    const {run,rewinds,kv,prefix} = branchRun({fail});
    if (fail === "forward") await assert.rejects(run(),/branch forward failed/);
    else assert.deepEqual((await run()).reflex_events[0].branch_token_ids,[2,1]);
    assert.deepEqual(rewinds,[7]);
    assert.equal(prefix.held,0);
    assert.equal(kv.length,0);
  }
});
test("a decode branch replays just the previous token",async () => {
  const {run,calls,rewinds} = branchRun({branchAt:1});
  assert.deepEqual((await run()).reflex_events[0].branch_token_ids,[2,1]);
  assert.deepEqual(rewinds,[13]);
  assert.deepEqual(calls.slice(2),[[[0],"last"],[[0],"last"]]);
});
test("branching without a session or with curved state uses the original chunked prefill once",async () => {
  for (const options of [{session:false},{stateful:true}]) {
    const {run,calls,rewinds} = branchRun(options);
    assert.deepEqual((await run()).reflex_events[0].branch_token_ids,[2,1]);
    assert.deepEqual(calls.map(([tokens,mode]) => [tokens.length,mode]),[[7,"none"],[6,"last"]]);
    assert.deepEqual(rewinds,[]);
  }
});

async function backendRun(kind) {
  const rewound = [], progress = [], events = [];
  const probe = { layers:[0],read:() => ({ empty:false,coords:[-1],fraction:.2,residual:0,membership:.8,
    nearest:[],assignment:[],fraction_per_layer:{0:.2},coords_per_layer:{0:[-1]},residual_per_layer:{0:0},depth_com:[0],depth_spread:[0] }) };
  const compiler = { layerCount:()=>1,geometryReadPorts:()=>new Map([["p",probe]]), geometryLiveEnabled:()=>false,instrumentRegistry:()=>({lensSource:()=>null}),
    listProbes:()=>[], steeringManifolds:()=>[],setProbeGates(){},unitProbeTaps:()=>new Map(),instrumentDescriptor:()=>({}),
    prepareUnitSelectors:async()=>{},prepareJlensSelectors:async()=>{},compileMelatonin:()=>({program:null,unitGates:new Map()}) };
  const runtime = { vocabSize:4,maxSequence:64,prefillChunkSize:8,baseModel:false,stopTokenIds:new Set([3]),specialTokenIds:[3],
    session:{truncate:n => rewound.push(n)},thinkingProfile:()=>null,resetSession(){},free(){},unitGates:async()=>new Map(),
    capabilities:()=>({forcedReplay:true,replayScoring:true,tokenizer:true,topK:true,baseModel:false}),
    renderPrompt:()=>({ids:[0,1],thinking:false}), decode:ids=>ids.map(i=>"abc"[i]).join(""),
    prepareSteering:async()=>null, forward:async()=>({logits:Float32Array.of(8,4,2,1),
      reads:{"instr.resid_post.0":{data:Float32Array.of(-1),shape:[1,1]}}}),
    capturePreparedPositions:async(_,positions)=>({layerCount:1,positionCount:positions.length,hiddenSize:1,values:Float32Array.from(positions)}) };
  const backend = new MelatoninBackend({drowseVersion:"test",compilerFor:async()=>compiler,loadRuntime:async()=>runtime});
  const signal = new AbortController().signal;
  const request = (service,method,...args) => backend.request({service,method,args},p=>progress.push(p),signal);
  await backend.load({model:{id:"fixture"},variant:{runtimeIdentity:{model:{weightFormat:"safetensors-f16"}}},
    contextTokens:64,signal,onProgress(){},onDeviceLost(){},optionalPacks:[],artifacts:[]});
  try {
    await backend.generate({type:"submit",text:"hello",authored_role:"user",generated_role:"assistant",
      sampling:{temperature:0,max_tokens:3,return_top_k:0},reflexes:[{kind,probe:"p",divergence_threshold:.3}]},msg=>events.push(msg));
    const done = events.at(-1);
    assert.equal(done.type,"done");
    assert.equal(done.result.finish_reason,"reflex_stop");
    const tree = await request("tree","get");
    const report = await request("compiler","backfill",done.node_id,["p"]);
    assert.equal(report.tokens_updated,1);
    assert.ok(progress.some(p=>p.event==="research"));
    assert.equal((await request("compiler","divergence",done.node_id,"p")).flagged_tokens,1);
    assert.equal((await request("tree","get")).rev,tree.rev+1);
    return { done,tree,rewound };
  } finally { await backend.unload(); }
}
test("live loop pauses, saves prefix and publishes replayed geometry",async () => {
  const { done } = await backendRun("verify_pause");
  assert.equal(done.result.reflex_events[0].action,"reflex_pause");
  assert.equal(done.result.prompt_prefix,"aba");
});
test("greedy live loop replays once and forks two distinct Loom siblings",async () => {
  const { done,tree,rewound } = await backendRun("branch_on_doubt");
  assert.deepEqual(rewound,[0]);
  assert.deepEqual(done.result.branch_token_ids,[1,2]);
  const nodes = tree.nodes.filter(n=>n.recipe);
  assert.equal(new Set(nodes.map(n=>n.parent_id)).size,1);
  assert.deepEqual(nodes.map(n=>n.raw_token_ids[0]),[0,1,2]);
});

test("backfill refuses changed revisions without publishing staged rows",async()=>{
  const { BrowserLoomRuntime } = await load("hosted/runtime/browserLoom");
  const original = {id:"a",tokens:[]};
  const loom = { revision:4,tree:{nodes:[original]},generating:false,bumpRevision(){this.revision++;} };
  const patch = { id:"a",tokens:[{text:"test"}] };
  assert.throws(()=> BrowserLoomRuntime.prototype.publishBackfill.call(loom,3,[patch]),/changed/);
  assert.deepEqual(original.tokens,[]);
  BrowserLoomRuntime.prototype.publishBackfill.call(loom,4,[patch]);
  assert.equal(loom.revision,5);
  assert.equal(original.tokens.length,1);
});
test("trace and code standalone Python and JS scanners agree on multiline input",async()=>{
  for (const domain of ["code","trace"]) {
    const texts = Array.from({length:30},(_,i)=>domain==="code" ?
      "def f():\n    if ready:\n        return g() # if\n"+"# note\n".repeat(i) :
      "user\nassistant tool_call\n"+"error retry\n".repeat(i));
    const scores = texts.map(t=>features(t,domain)[domain==="code"?"comment_density":"errors"]);
    const report = await distill(research(texts,scores),{selector:"p",domain,texts,layer_band:"middle"});
    const mod = await import("data:text/javascript;base64,"+Buffer.from(report.sources["scanner.mjs"]).toString("base64"));
    const doc = texts[7]+"\n'''hi'''\nif (true) { g() } // comment";
    const python = Number(execFileSync("python3",["-c",report.sources["scanner.py"]],{input:doc}));
    assert.ok(Math.abs(python-mod.score(doc))<1e-10);
    assert.equal(JSON.parse(report.sources["guard.json"]).sha256,report.sha256);
  }
});
