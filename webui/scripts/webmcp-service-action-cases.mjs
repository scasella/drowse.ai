import assert from "node:assert/strict";

export async function runServiceActionCases({ server, tools, validateInput, JobRegistry, installRuntimeClient, sessionState, instrument, context }) {
  const address = { namespace: "local", name: "example" };
  const node = { label: "pirate", statements: ["Ahoy"] };
  const template = { ...address, slot: "SLOT", values: ["Mon", "Tue"], contexts: [{ turns: [{ role: "user", content: "Day?" }], assistant: "It is SLOT" }], description: "Days", tags: ["calendar"] };
  const { addTransferredFile, getTransferredFile } = await server.ssrLoadModule("/src/lib/webmcp/files.ts");
  const transfer = await addTransferredFile(new Blob(["archive bytes"]), "example.drowse");
  const scan = { selector: "warm", prompts: ["Hello"] };
  const arena = { ...scan, positive: "yes", negative: "no", alpha: 0.25 };
  const ticket = { audit_id: "ticket" };
  const studyCases = ["tune", "holdout"].flatMap(split => ["target", "preserve"].map(kind =>
    ({ split, kind, prompt: `${kind} ${split}`, preferred: "Yes", other: "No" })));
  const cases = {
    drowse_compare_replies: [{ prompt: "Ready?", steering: "0.1 warm", trace: "bands" }, "verify.compare", undefined, "browser"],
    drowse_calibrate_steering: [{ selector: "warm", cases: studyCases, alphas: [0.1] }, "verify.calibrate", undefined, "browser"],
    drowse_compile_probe: [{ selector:"warm", texts:["a","b","c","d"], layer_band:"middle" }, "compiler.distill", undefined, "browser"],
    drowse_backfill_probe: [{ name:"warm", leaf_node_id:"a" }, "compiler.backfill", ["warm",{ leaf_node_id:"a" }], "browser"],
    drowse_probe_divergence: [{ node_id:"a", probe_name:"warm" }, "compiler.divergence", undefined, "browser"],
    drowse_export_anchors: [{ name:"local/example" }, "platonic.exportAnchors", undefined, "browser"],
    drowse_platonic_transfer: [{ name:"local/example" }, "platonic.transfer", undefined, "browser"],
    drowse_export_circuit: [{ units:["L0/Q0"], probe_prompts:["Ready?"] }, "platonic.exportCircuit", undefined, "browser"],
    drowse_transfer_circuit: [{ signature:{ source_model_id:"test", n_layers:1, probe_prompts:[{ prompt:"Ready?" }],
      units:[{ unit:"L0/Q0",kind:"head",relative_depth:0,profile:[1],effect_sign:1 }],effect_sign:1 },
      contrast_items:[{ prompt:"Now?" }] }, "platonic.transferCircuit", undefined, "browser"],
    drowse_run_envelope: [scan, "verify.envelope", [{ ...scan, capture: true }], "browser"],
    drowse_run_null_test: [arena, "verify.nullTest", [{ ...arena, capture: true }], "browser"],
    drowse_run_xray: [{ seed: 3 }, "witness.xray", undefined, "browser"],
    drowse_witness_seal: [{ result_id: "run" }, "witness.seal", undefined, "browser"],
    drowse_witness_open_audit: [{ workspace_revision: 1 }, "witness.openAudit", undefined, "browser"],
    drowse_witness_verify: [ticket, "witness.verify", undefined, "browser"],
    drowse_witness_replay: [ticket, "witness.replay", undefined, "browser"],
    drowse_witness_sign: [{ ...ticket, auditor_id: "local", model: "fixture", verdict: "APPROVED", findings: [] }, "witness.sign", undefined, "browser"],
    drowse_list_sessions: [{}, "sessions.list", []],
    drowse_list_profiles: [{}, "profiles.list", []],
    drowse_get_profile: [{ name: "example" }, "profiles.get", ["example"]],
    drowse_correlate_profiles: [{ names: ["example", "other"] }, "profiles.correlation", [["example", "other"]]],
    drowse_compare_profiles: [{ a: "example", b: "other" }, "profiles.pairwise", ["example", "other"]],
    drowse_extract_profile: [{ concept: "pirate", baseline: null }, "profiles.extract", [{ concept: "pirate", baseline: null }, undefined]],
    drowse_list_manifolds: [{ query: "pirate" }, "manifolds.list", []],
    drowse_get_manifold: [address, "manifolds.get", ["local", "example"]],
    drowse_search_manifolds: [{ query: "pirate", limit: 5 }, "manifolds.search", ["pirate", 5]],
    drowse_install_manifold: [{ target: "owner/repo", force: false }, "manifolds.install", [{ target: "owner/repo", force: false }]],
    drowse_create_manifold: [{ ...address, description: "Persona", domain: { type: "sphere", dim: 1 }, nodes: [{ ...node, coords: [0] }] }, "manifolds.create"],
    drowse_discover_manifold: [{ ...address, fit_mode: "pca", nodes: [node] }, "manifolds.createDiscover"],
    drowse_generate_manifold: [{ ...address, concepts: ["pirate"], samples_per_prompt: 2 }, "manifolds.generate"],
    drowse_fit_manifold: [{ ...address, layers: "workspace", force: false }, "manifolds.fit", ["local", "example", { layers: "workspace", force: false }]],
    drowse_merge_manifolds: [{ ...address, sources: [address, { namespace: "default", name: "other" }] }, "manifolds.merge"],
    drowse_delete_manifold: [address, "manifolds.delete", ["local", "example"]],
    drowse_list_manifold_packs: [{}, "manifolds.drowseArchiveList", [], "browser"],
    drowse_delete_manifold_pack: [{ primary: "local/example" }, "manifolds.drowseArchiveDelete", ["local/example"], "browser"],
    drowse_import_manifold_pack: [{ file_id: transfer.file_id, force: true }, "manifolds.drowseArchiveInstall", [getTransferredFile(transfer.file_id), { force: true }], "browser"],
    drowse_export_manifold_pack: [{ primary: "local/example" }, "manifolds.drowseArchiveExport", ["local/example"], "browser"],
    drowse_list_templates: [{}, "templates.list", []],
    drowse_get_template: [address, "templates.get", ["local", "example"]],
    drowse_create_template: [template, "templates.create"],
    drowse_update_template: [{ ...address, description: "New purpose" }, "templates.create", [{ ...template, description: "New purpose", force: true }]],
    drowse_delete_template: [address, "templates.delete", ["local", "example"]],
    drowse_score_template: [{ ...address, steering: "" }, "templates.score", ["local", "example", ""]],
    drowse_template_manifold: [{ ...address, template_ref: "local/days", fit_mode: "auto" }, "manifolds.createFromTemplate"],
    drowse_read_tree: [{ node_id: "a", include_tokens: true }, "tree.get", []],
    drowse_navigate_tree: [{ node_id: "a" }, "tree.navigate", ["a"]],
    drowse_edit_node: [{ node_id: "a", text: "Edited" }, "tree.edit", ["a", "Edited"]],
    drowse_branch_node: [{ node_id: "a", text: "Sibling", role: "user" }, "tree.branch", ["a", "Sibling", undefined, "user"]],
    drowse_delete_node: [{ node_id: "a" }, "tree.delete", ["a"]],
    drowse_star_node: [{ node_id: "a", starred: true }, "tree.star", ["a", true]],
    drowse_annotate_node: [{ node_id: "a", text: "Research note" }, "tree.note", ["a", "Research note"]],
    drowse_filter_tree: [{ expression: "starred" }, "tree.filter", ["starred"]],
    drowse_compare_nodes: [{ a_id: "a", b_id: "b" }, "tree.diff", ["a", "b"]],
    drowse_joint_logprobs: [{ a_id: "a", b_id: "b" }, "tree.jointLogprobs", ["a", "b"]],
    drowse_export_transcript: [{ node_id: "a" }, "tree.transcriptExport", ["a"]],
    drowse_load_transcript: [{ yaml: "turns: []", mode: "here", strict: false }, "tree.transcriptLoad", ["turns: []", "here", false]],
    drowse_edge_label: [{ parent_id: "root", child_id: "a" }, "tree.edgeLabel", ["root", "a"]],
    drowse_probe_geometry: [{ name: "example" }, "probes.geometry", ["example"]],
    drowse_instrument_sources: [{ family: "lens" }, "instruments.sources", ["lens"]],
    drowse_set_instrument_live: [{ family: "lens", enabled: true, layers: null }, "instruments.setLive", ["lens", { enabled: true, layers: null }]],
    drowse_use_lens_source: [{ source: "local:relp" }, "instruments.setLensSource", ["local:relp"]],
    drowse_activate_instrument: [{ family: "sae", source: "resident", layer: 0 }, "instruments.activateInstalledPack", ["sae", { source: "resident", layer: 0 }], "browser"],
    drowse_prepare_instrument: [{ family: "lens", operation: "fit", seq_len: null, prompts: 5 }, "instruments.startPreparation", ["lens", { seq_len: null, prompts: 5, operation: "fit" }]],
    drowse_preparation_status: [{ family: "lens" }, "instruments.preparationStatus", ["lens"]],
    drowse_cancel_preparation: [{ family: "lens", operation: "fit", started_at: 100 }, "instruments.cancelPreparation", ["lens"]],
    drowse_token_readout: [{ family: "lens", node_id: "a", raw_index: 0, steered: false }, "instruments.tokenReadout", ["lens", "a", 0, { steered: false }, undefined]],
    drowse_token_anatomy: [{ node_id: "a", raw_index: 0, steered: false }, "instruments.tokenAnatomy", ["a", 0, { steered: false }]],
    drowse_token_attention: [{ node_id: "a", raw_index: 0, words: 4, steered: false }, "instruments.tokenAttention", ["a", 0, { words: 4, steered: false }, undefined]],
    drowse_unit_activity: [{ node_id: "a", top: 8 }, "instruments.unitActivity", ["a", { top: 8 }]],
    drowse_circuit: [{ node_id: "a", position: 9, layer: 4, units: 16 }, "instruments.circuit", ["a", { position: 9, layer: 4, units: 16 }, undefined]],
    drowse_lens_grid: [{ node_id: "a", family: "S", start: 0, stop: 32, watch: [5] }, "instruments.lensGrid", ["a", { family: "S", start: 0, stop: 32, watch: [5] }, undefined]],
    drowse_head_pattern: [{ node_id: "a", unit: "L20/Q17" }, "instruments.headPattern", ["a", "L20/Q17", {}]],
    drowse_read_activations: [{ node_id: "a", layers: [3], start: 1, values: true }, "instruments.activations", [{ nodeId: "a" }, { layers: [3], start: 1 }]],
    drowse_define_vector: [{ name: "sea", directions: [{ layer: 3, values: [1, 0] }] }, "instruments.defineVector", ["sea", { 3: [1, 0] }]],
    drowse_list_vectors: [{}, "instruments.listVectors", []],
    drowse_read_unit: [{ unit: "L8/n344", k: 4 }, "instruments.unitRead", ["L8/n344", { k: 4 }, undefined]],
    drowse_top_units: [{ token: " sea", by: "fires" }, "instruments.unitTop", [" sea", { by: "fires" }]],
    drowse_split_direction: [{ selector: "warm", k: 4 }, "instruments.unitFind", [{ selector: "warm", k: 4 }]],
    drowse_unit_labels: [{ units: ["L8/n344"] }, "instruments.unitLabels", [["L8/n344"]]],
    drowse_validate_lens_token: [{ word: "sail" }, "instruments.validateLensToken", ["sail"]],
    drowse_validate_sae_feature: [{ feature_id: 3 }, "instruments.validateSaeFeature", [3]],
    drowse_sae_feature_metadata: [{ ids: [0, 3] }, "instruments.saeFeaturesMetadata", [[0, 3]]],
  };
  assert.deepEqual(Object.keys(cases).sort(), tools.map(tool => tool.name).sort(), "every callable service action requires dispatch/completion and rejection coverage");
  const info = { ...sessionState.info, instruments: [instrument("geometry", "geometry"), instrument("lens", "local:relp"), instrument("sae", "resident")] };
  const tree = { rev: 1, model_id: "test-model", root_id: "root", active_node_id: "a", children_of: { root: ["a"], a: [] }, nodes: [{ id: "root", parent_id: null, role: "root", text: "" }, { id: "a", parent_id: "root", role: "assistant", text: "Hello", tokens: [{ measurements: { provenance: "captured", instruments: {} } }], recipe: { steering: "" } }] };
  const done = { state: "done", operation: "fit", started_at: 100, finished_at: 101, message: "complete", progress: { current: 5, total: 5 }, error: null, cancellable: true };
  const resultFor = (method) => ({
    "sessions.get": info, "sessions.list": { sessions: [] },
    "profiles.list": { profiles: [] }, "manifolds.list": { manifolds: [{ ...address, node_labels: ["pirate"] }] },
    "templates.list": { templates: [template] }, "templates.get": template, "tree.get": tree,
    "tree.replayCapabilities": { jointLogprobs: { available: true } },
    "instruments.sources": { sources: [] }, "instruments.startPreparation": done, "instruments.cancelPreparation": { ...done, message: "cancelled" },
    "probes.list": { probes: [] }, "manifolds.drowseArchiveList": { packs: [{ primary: "local/example" }] },
    "instruments.activations": { layers: [3], start: 1, stop: 3, width: 2, site: "out", steering: null, total: 3, prompt_length: 2, tokens: [], data: Float32Array.of(3, 4, 0, 1) },
    "manifolds.drowseArchiveExport": new Blob(["exported archive"]),
  })[method] ?? { dispatched: method, provenance: "fixture-evidence" };
  const calls = [];
  const originalRuntime = Object.fromEntries(Object.entries(context.runtime).map(([key, value]) => [key, typeof value === "object" ? { ...value } : value]));
  const runtime = context.runtime;
  runtime.mode = "http";
  for (const tool of tools) for (const method of tool.services) {
    const [service, member] = method.split(".");
    runtime[service] ??= {};
    runtime[service][member] = async (...args) => { calls.push({ method, args: args.filter(value => typeof value !== "function") }); return resultFor(method); };
  }
  runtime.sessions.get = async () => info;
  runtime.probes.list = async () => ({ probes: [] });
  runtime.instruments.preparationStatus = async (...args) => { calls.push({ method: "instruments.preparationStatus", args }); return { ...done, state: "running", finished_at: null }; };
  installRuntimeClient(runtime);
  sessionState.info = info;
  try {
    for (const tool of tools) {
      const [input, method, expected = [input], mode = "http"] = cases[tool.name];
      runtime.mode = mode;
      const ctx = { ...context, session: info, runtime, jobs: new JobRegistry(), hosted: null };
      assert.equal(tool.available(ctx), null, `${tool.name} must be available with its prerequisites`);
      assert.ok(tool.available({ ...ctx, runtime: null, session: null }), `${tool.name} must be absent without a workspace`);
      calls.length = 0;
      assert.throws(() => validateInput(tool.inputSchema, { ...input, unsupported_parameter: true }), undefined, `${tool.name} rejects unknown parameters`);
      assert.equal(calls.length, 0, "rejected inputs must cause no service calls");
      validateInput(tool.inputSchema, input);
      let result = await tool.execute(input, ctx);
      if (result?.id && ctx.jobs.list().some(job => job.id === result.id)) {
        for (let attempt = 0; attempt < 30 && ["queued", "running"].includes(ctx.jobs.get(result.id).state); attempt++) await new Promise(resolve => setTimeout(resolve, 2));
        const job = ctx.jobs.get(result.id);
        assert.equal(job.state, "completed", `${tool.name} completion: ${JSON.stringify(job.error)}`);
        result = job.result;
      }
      assert.ok(result !== undefined, `${tool.name} returns a reviewable result`);
      const dispatched = calls.find(call => call.method === method);
      assert.ok(dispatched, `${tool.name} must dispatch ${method}`);
      const correlated = ["profiles.extract", "manifolds.install", "manifolds.generate", "manifolds.fit", "templates.score"].includes(method) && mode === "http";
      if (correlated) assert.ok(ctx.jobs.list().some(job => job.id === dispatched.args.at(-1)), `${tool.name} uses its own retained receipt identifier`);
      const study = ["verify.compare", "verify.calibrate"].includes(method);
      if (study) assert.ok(dispatched.args.at(-1) instanceof AbortSignal, "each study carries its own stop signal");
      assert.deepEqual(correlated || study ? dispatched.args.slice(0, -1) : dispatched.args, expected, `${tool.name} preserves exact service arguments`);
      if (tool.name === "drowse_delete_node") assert.ok(calls.findIndex(call => call.method === "tree.navigate") < calls.findIndex(call => call.method === "tree.delete"), "active subtree moves before deletion");
      if (tool.name === "drowse_read_tree") assert.equal(result.node.tokens[0].measurements.provenance, "captured");
      if (tool.name === "drowse_export_manifold_pack") assert.equal(await getTransferredFile(result.file.file_id).text(), "exported archive");
      if (tool.name === "drowse_read_activations") assert.deepEqual([result.lengths, result.values, result.data], [[[5, 1]], [[[3, 4], [0, 1]]], undefined], "lengths and numbers by layer and position");
      if (tool.name === "drowse_prepare_instrument") assert.equal(result.status.progress.current, 5, "job completion contains the authoritative backend status");

      const [service, member] = method.split(".");
      const original = runtime[service][member];
      const failure = Object.assign(new Error("Backend rejected this action"), { code: "BACKEND_REJECTED", status: 409, body: { reason: "fixture prerequisite" } });
      runtime[service][member] = async () => { throw failure; };
      try {
        const failingContext = { ...ctx, jobs: new JobRegistry() };
        try {
          const failed = await tool.execute(input, failingContext);
          assert.ok(failed?.id, `${tool.name} must reject a backend failure or return its failed job`);
          for (let attempt = 0; attempt < 30 && ["queued", "running"].includes(failingContext.jobs.get(failed.id).state); attempt++) await new Promise(resolve => setTimeout(resolve, 2));
          assert.equal(failingContext.jobs.get(failed.id).state, "failed", `${tool.name} never claims success after backend rejection`);
          assert.equal(failingContext.jobs.get(failed.id).error.code, "BACKEND_REJECTED");
        } catch (error) { assert.equal(error, failure, `${tool.name} preserves the original backend error and details`); }
      } finally { runtime[service][member] = original; }
      if (tool.name === "drowse_cancel_preparation") {
        const { lensFit } = await server.ssrLoadModule("/src/lib/stores/instrumentAuthoring.svelte.ts");
        await lensFit.watchTracked(done);
      }
    }

    runtime.mode = "browser";
    let rejectFit;
    let fitProgress;
    let cancelCalls = 0;
    runtime.manifolds.fit = async (_namespace, _name, _options, progress) => {
      fitProgress = progress;
      return new Promise((_resolve, reject) => { rejectFit = reject; });
    };
    const hosted = { snapshot: { modelVariantId: "fixture", lifecycle: "ready", fitting: { phase: "idle" }, generation: { phase: "idle" }, download: { phase: "idle" } }, cancelFitting: async () => { cancelCalls++; rejectFit(Object.assign(new Error("Cancelled fitting"), { code: "FITTING_CANCELLED" })); } };
    const jobs = new JobRegistry();
    const fit = await tools.find(tool => tool.name === "drowse_fit_manifold").execute(address, { ...context, runtime, hosted, session: info, jobs });
    await new Promise(resolve => setTimeout(resolve, 0));
    fitProgress({ event: "progress", data: { stage: "fit", current: 1, total: 3 } });
    const { manifoldJobs, cancelManifoldJob } = await server.ssrLoadModule("/src/lib/stores/manifoldJobs.svelte.ts");
    assert.equal(manifoldJobs.current.status, "running");
    assert.equal(manifoldJobs.current.cancellable, true);
    assert.equal(jobs.get(fit.id).cancellable, true);
    await cancelManifoldJob();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(cancelCalls, 1, "visible cancel uses exactly this application's fitting job");
    assert.equal(jobs.get(fit.id).state, "cancelled");
    assert.equal(manifoldJobs.current.status, "cancelled");

    runtime.mode = "http";
    const { createPreparationSlice } = await server.ssrLoadModule("/src/lib/stores/preparations.svelte.ts");
    let backend = { ...done, state: "running", finished_at: null, progress: { current: 0, total: 2 } };
    let settles = 0;
    let reads = 0;
    runtime.instruments.startPreparation = async () => backend;
    runtime.instruments.preparationStatus = async () => { reads++; backend = { ...backend, progress: { current: reads, total: 2 }, ...(reads === 2 ? { state: "done", finished_at: 102 } : {}) }; return backend; };
    const slice = createPreparationSlice("lens", "fit", { label: "Test fit", intervalMs: 1, successMessage: "Done", onSettled: async () => { settles++; } });
    const observed = [];
    const tracked = slice.startTracked({}, { onProgress: status => observed.push(status.progress.current) });
    await assert.rejects(() => slice.startTracked({}), { code: "BUSY" });
    const completed = await tracked;
    assert.equal(completed.state, "done");
    assert.deepEqual(observed, [0, 1, 2]);
    assert.equal(settles, 1, "the shared UI reconciles once before tracked completion returns");
    assert.equal(slice.state.running, false);
    assert.equal(slice.state.polling, false);
    runtime.instruments.preparationStatus = async () => ({ ...backend, state: "running", started_at: 999 });
    await assert.rejects(() => slice.cancelOwned(100), { code: "PREPARATION_REPLACED" });
    const failedSlice = createPreparationSlice("lens", "fit", { label: "Test fit", intervalMs: 1, successMessage: "Done" });
    runtime.instruments.startPreparation = async () => { throw Object.assign(new Error("Preparation rejected"), { code: "PREPARATION_REJECTED" }); };
    await assert.rejects(() => failedSlice.startTracked({}), { code: "PREPARATION_REJECTED" });
    assert.equal(failedSlice.state.running, false);

    const { reconcileServiceJob } = await server.ssrLoadModule("/src/lib/webmcp/serviceTools.ts");
    const recoveryJobs = new JobRegistry();
    const abandoned = recoveryJobs.start("fit-manifold", async () => new Promise(() => {}), { cancellable: false });
    recoveryJobs.setRecovery(abandoned.id, { type: "http_operation", operation_id: abandoned.id, kind: "fit-manifold", model_id: "test-model" });
    recoveryJobs.interrupt("Page reloaded");
    let receiptReads = 0;
    runtime.sessions.operationStatus = async operationId => { receiptReads++; return { request_id: operationId, path: "/drowse/v1/manifolds/local/example/fit", model_id: "test-model", state: "completed", progress: ["done"], result: { fitted: true }, result_truncated: false }; };
    const callsBeforeRecovery = calls.length;
    const reconciled = await reconcileServiceJob(abandoned.id, { ...context, runtime, session: info, jobs: recoveryJobs });
    assert.equal(reconciled.state, "completed");
    assert.equal(reconciled.result.fitted, true);
    assert.equal(receiptReads, 1);
    assert.ok(calls.slice(callsBeforeRecovery).every(call => ["manifolds.list", "profiles.list"].includes(call.method)), "receipt recovery only refreshes authoritative reads, never restarts fitting");
    const missing = recoveryJobs.start("fit-manifold", async () => new Promise(() => {}), { cancellable: false });
    recoveryJobs.setRecovery(missing.id, { type: "http_operation", operation_id: missing.id, kind: "fit-manifold", model_id: "test-model" });
    recoveryJobs.interrupt("Server disconnected");
    runtime.sessions.operationStatus = async () => { throw Object.assign(new Error("Receipt unavailable after server restart"), { status: 404 }); };
    await assert.rejects(() => reconcileServiceJob(missing.id, { ...context, runtime, jobs: recoveryJobs }), { status: 404 });
    assert.equal(recoveryJobs.get(missing.id).state, "interrupted", "missing receipts never imply successful completion or permit automatic replay");
  } finally { for (const [key, value] of Object.entries(originalRuntime)) { if (typeof value === "object") Object.assign(runtime[key], value); else runtime[key] = value; } }
}
