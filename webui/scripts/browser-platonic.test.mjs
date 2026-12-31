import { test, after } from "node:test";
import assert from "node:assert/strict";
import { unzipSync, zipSync } from "fflate";
import { fixture } from "./research-fixture.mjs";

const { ctx, load, layer, stats, close } = await fixture();
after(close);
const { buildDrowseArchive, jsonBytes } = await load("hosted/artifacts/builder");
const { validateDrowseArchive } = await load("hosted/artifacts/drowseArchive");
const { exportAnchors, transfer, align, exportCircuit, transferCircuit } = await load("hosted/runtime/melatonin/browserPlatonic");
const { anatomyTapLayout } = await load("hosted/runtime/modelBackend");
const { svd,cross } = await load("hosted/runtime/melatonin/researchMath");
const primary = "manifolds/local/demo";
const input = { primary, producerVersion:"test",template:null,source:{uri:"local",repository:null,revision:null},files:{
  [primary+"/manifold.json"]:jsonBytes({format_version:10,name:"demo",description:"fixture",fit_mode:"authored",
    domain:{type:"box",axes:[{name:"x",periodic:false,lo:0,hi:1,period:1}]},
    nodes:[{label:"middle",coords:[0.5],role:null,kind:"abstract"},{label:"calm",coords:[0],role:null,kind:"abstract"},{label:"alert",coords:[1],role:null,kind:"abstract"}],
    files:{},source:"local",tags:[],template_ref:null}),
  [primary+"/nodes/00_middle.json"]:jsonBytes(["middle"]), [primary+"/nodes/01_calm.json"]:jsonBytes(["calm"]), [primary+"/nodes/02_alert.json"]:jsonBytes(["alert"]),
}};
const archive = await validateDrowseArchive(await buildDrowseArchive(input));
const prompts = Array.from({length:64},(_,i)=>String(i+1));
const metric = { ...layer.metric, mean:Float64Array.of(3,4,5) };
function model(target=false) {
  return { ...ctx,modelId:target?"target":"source",
    compiler:{ ...ctx.compiler,layerCount:()=>target?5:3,
      fittingWhiteners:()=>new Map([[target?2:1,metric]]),
      portableManifold:()=>({archive,name:"demo",nodesDigest:"",fingerprint:"",
        layers:[{layer:1,rank:1,share:1,read:[[1,0,0]]}]}) },
    runtime:{ ...ctx.runtime, tokenize:t => [+t], async capturePreparedPositions({inputIds:[i]},positions,layers) {
      assert.deepEqual(layers,[target?2:1]);
      return { layerCount:1,positionCount:1,hiddenSize:3,
        values:Float32Array.of(3+Math.sin(i),4+Math.cos(i*(target?7:3)),5+Math.sin(i*(target?8:4))) };
    }} };
}
const pack = await exportAnchors(model(),{name:"demo",anchor_prompts:prompts});
const bytes = Buffer.from(pack.archive_base64,"base64");
const verified = await validateDrowseArchive(bytes);

test("v1 closure unchanged and v2 contains prompts, real projections and 24 matched nulls",()=>{
  assert.equal(archive.manifest.format_version,1);
  assert.equal(archive.anchors,undefined);
  assert.equal(verified.manifest.format_version,2);
  for (const name of ["manifest.json","prompts.json","projections.safetensors","direction_nulls.safetensors"])
    assert.ok(verified.files["anchors/"+name]);
  for (const path of Object.keys(archive.files)) assert.deepEqual(archive.files[path],verified.files[path]);
  assert.deepEqual(verified.anchors.prompts,prompts);
  assert.equal(verified.anchors.direction_null_projections[1].length,24);
  assert.ok(Math.abs(verified.anchors.projections[1][0][0]-Math.sin(1))<1e-6);
});
test("Python two-member layout loads, corrupt prompt identity and mismatched controls fail",async()=>{
  const files = unzipSync(bytes);
  const controls = files["anchors/direction_nulls.safetensors"];
  delete files["anchors/prompts.json"];
  delete files["anchors/direction_nulls.safetensors"];
  const zip = () => zipSync(files,{level:0});
  assert.deepEqual((await validateDrowseArchive(zip())).anchors,verified.anchors);
  controls[controls.length-1] ^= 1;
  files["anchors/direction_nulls.safetensors"] = controls;
  await assert.rejects(validateDrowseArchive(zip()),/control|finite/);
  delete files["anchors/direction_nulls.safetensors"];
  const manifest = JSON.parse(new TextDecoder().decode(files["anchors/manifest.json"]));
  manifest.prompts[0]="edited";
  files["anchors/manifest.json"]=jsonBytes(manifest);
  await assert.rejects(validateDrowseArchive(zip()),/prompt/);
});
test("backend transfer without an installed archive provider reports a missing archive",async()=>{
  const { MelatoninBackend } = await load("hosted/runtime/melatonin/melatoninBackend");
  const backend = new MelatoninBackend({ drowseVersion:"test",
    compilerFor:async()=>({ setProbeGates() {} }),
    loadRuntime:async()=>({ capabilities:()=>({}), thinkingProfile:()=>null, free() {} }),
  });
  const { signal } = ctx;
  await backend.load({ model:{ id:"fixture" }, variant:{ runtimeIdentity:{ model:{ weightFormat:"safetensors-f16" } } },
    contextTokens:64,signal,onProgress(){},onDeviceLost(){},optionalPacks:[],artifacts:[] });
  try {
    await assert.rejects(backend.request({ service:"platonic",method:"transfer",args:[{ name:"demo" }] },
      () => {},signal),/Missing installed archive/);
  } finally { await backend.unload(); }
});
test("relative-depth held-out alignment beats both nulls, random direction fails",async()=>{
  const report = await transfer(model(true),{archive_base64:pack.archive_base64});
  assert.equal(report.layers[0].target_layer,2);
  assert.equal(report.held_out_indices.length,16);
  assert.equal(report.pearson>0.999,true);
  assert.equal(report.spearman,1);
  assert.equal(report.direction_p_value,1/25);
  assert.ok(report.excess_over_random_directions>0);
  assert.equal(report.verdict,"UNIVERSAL_CONCEPT");
  const random = structuredClone(verified.anchors);
  random.projections[1] = random.direction_null_projections[1][0];
  const control = await align(model(true),random);
  assert.ok(control.direction_p_value>.05);
  assert.equal(control.verdict,"MODEL_SPECIFIC_QUIRK");
  const tied = structuredClone(verified.anchors);
  tied.direction_null_projections[1] = Array(24).fill(tied.projections[1]);
  const identity = await align(model(true),tied);
  assert.ok(identity.pearson>.99 && identity.direction_p_value>.05);
  assert.equal(identity.verdict,"MODEL_SPECIFIC_QUIRK");
});
test("legacy v2 pack discloses permutation-only test",async()=>{
  const legacy = await buildDrowseArchive({...input, anchors:{ ...verified.anchors,direction_null_projections:{} }});
  const report = await transfer(model(true),{name:"local/demo"},async()=>legacy);
  assert.equal(report.legacy_prompt_permutation_only,true);
  assert.equal(report.direction_p_value,null);
  assert.equal(report.excess_over_random_directions,null);
  await assert.rejects(transfer(model(),{name:"demo"},()=>buildDrowseArchive(input)),/v2/);
});
test("Jacobi rotation reconstructs full-rank columns and keeps axes orthonormal",()=>{
  const a = [[1,2,3],[4,5,6]], axes = svd(a);
  const reconstructed = cross(axes.map(e=>e.u.map(u=>u*e.value)),axes.map(e=>e.u));
  assert.ok(Math.abs(reconstructed[0][1])<1e-10);
  a.forEach((col,j) => col.forEach((v,i) =>
    assert.ok(Math.abs(v-axes.reduce((s,e)=>s+e.value*e.u[i]*e.v[j],0))<1e-10)));
});

const spec = { dFF:1,nHeads:2,headDim:1,nKvHeads:2 };
const layout = anatomyTapLayout(3,spec);
const sites = { spec, width:3,statistics:{headMean:Float32Array.of(.1,.2)},backend:{
  async openReplay() {
    let token;
    return { async forward({tokenIds}) {token=tokenIds.at(-1);},async finish(){
      const data = new Float32Array(layout.stride);
      data.set([token,1-token],layout.z);
      return {anatomyTaps:{data},patterns:null};
    }};
  },
  async unembedCotangent(){return {data:Float32Array.of(1,1,1,0,0,0)};},
  async ovContributions(_,z){return z;},
}};
const service = { async circuitSites(){return sites;} };
let programs = 0;
const circuit = { ...ctx,compiler:{...ctx.compiler,layerCount:()=>1,temporaryAblation(group) {
  const program = ctx.compiler.verificationProgram(new Map([[0,layer.write]]),group.includes("L0/Q0")?1:-1);
  programs++;
  const free = program.free.bind(program);
  program.free = () => { programs--;free(); };
  return {program,unitGates:new Map(),residualGates:new Map()};
}},runtime:{...ctx.runtime,unitGates:async()=>new Map(),tokenize:t=>[t==="yes"?0:t==="no"?1:Number(t)],
  model:{...ctx.runtime.model,async forward(_,opts){
    const logits = new Float32Array(32);
    logits[0] = opts.hooks?.steered ? 4 : 0;
    return { logits };
  }}}};
test("unit activations, sequence ablation and joint random circuits release programs, sessions and hooks",async()=>{
  const signature = await exportCircuit(circuit,service,{units:["L0/Q0"],probe_prompts:["1","2","3"]});
  assert.equal(signature.effect_sign,1);
  assert.equal(signature.units[0].profile.length,3);
  const report = await transferCircuit(circuit,service,{signature,contrast_items:[{prompt:"4"}],n_null_circuits:7});
  assert.equal(report.matches["L0/Q0"],"L0/Q0");
  assert.equal(report.null_rates.length,7);
  assert.equal(report.fraction_predicted_direction,1);
  assert.equal(programs+stats.hooks+stats.sessions,0);
  await assert.rejects(transferCircuit(circuit,service,{signature,contrast_items:[{prompt:"1"}]}),/distinct/);
});
test("failed scoring releases the temporary ablation and its session", async()=>{
  const failing = {...circuit,runtime:{...circuit.runtime,model:{...circuit.runtime.model,forward(ids,opts){
    if (opts.hooks) throw new Error("simulated scoring failure");
    return circuit.runtime.model.forward(ids,opts);
  }}}};
  await assert.rejects(exportCircuit(failing,service,{units:["L0/Q1"],probe_prompts:["1"]}));
  assert.equal(programs+stats.hooks+stats.sessions,0);
});
