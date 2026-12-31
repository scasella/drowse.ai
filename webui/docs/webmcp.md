# Driving Drowse from code or an agent

[drowse.ai/app](https://drowse.ai/app) can be run by a script and by an AI agent, on the visitor's own device and without a local copy. Both run the same actions as the page's buttons, and what they do shows on the page. Model weights, inference kernels and token processing do not depend on this layer.

## From a script

`window.drowse` is on the app's page in every browser. Open the console there, or have a browser extension, a userscript, Playwright or Puppeteer run code in the page:

```js
await drowse.models();                                  // ids, and which are downloaded
await drowse.open("gemma3-270m-instruct-f16", { download: true });

const plain = await drowse.generate("Tell me about your day.", { temperature: 0, max_tokens: 60 });
const a = await drowse.activations("The sea is calm tonight.", { layers: [8, 12] });
a.at(12, 3);                                            // Float32Array: the residual after layer 12 at position 3

const sea = await drowse.vector("sea", {                // the mean over some texts less the mean over others
  toward: ["The waves roll over the beach.", "The tide covers the sand."],
  away: ["The office opens at nine.", "She parked the car by the bank."],
  layers: [8, 9, 10, 11],
});
const steered = await drowse.generate("Tell me about your day.", { steering: `0.3 ${sea}`, temperature: 0, max_tokens: 60 });
```

- `generate(text, options)` answers `{text, node_id, tokens, finish, steering}`. It takes `steering`, `system`, `thinking`, `n`, `signal` and the sampling settings; what is left out is as set on the page. Each run starts afresh unless `after` names a node to go on from. A base model continues the text.
- `activations(target, options)` takes a text, run by itself, or `{node_id}`, read as it was written. Options are `layers` (indices, `"all"`, `"workspace"`, `"3-8"`), `start`, `stop`, `site` (`"out"`, after the layer; `"mid"`, between its attention and its MLP) and `steered: false`, for a node without its steering. `data` is `[layers, positions, width]`, at most 67 MB a call. The first token, usually the start token, stands far from all others.
- `vector(name, value)` names a direction for steering, by numbers for each layer (`{12: Float32Array}`) or by texts as above. It answers with a selector such as `vec/sea_2bf6a6c9`, which works wherever steering expressions do. The strength sets how hard it pushes, as with any other term, and the direction's own length only shares the push out between its layers. The name ends in a hash of the numbers. Vectors last until the page is closed; the same numbers have the same name again, so a saved chat that used one can be read once it is defined again. A direction between texts carries everything that tells them apart, so compare it with an unsteered run.
- `call(name, input)` runs any action in `tools()`, and `describe(name)` gives its schema. It waits for long operations, answers with the whole result and throws what goes wrong. `call(name, input, {wait: false})` answers with the job.

For changes to the engine itself, such as new kernels or hooks inside a layer, run a [local copy](../../CONTRIBUTING.md) or use [melatonin](https://github.com/stdlogits/melatonin).

## From an agent

An agent that can run JavaScript in a page can use `window.drowse` as above. One that speaks [WebMCP](https://developer.chrome.com/docs/ai/webmcp) finds Drowse's typed tools by itself. Chrome has WebMCP behind `chrome://flags/#enable-webmcp-testing`. Claude Code and other MCP clients reach both through [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp), which starts a Chrome of its own:

```sh
claude mcp add drowse -- npx -y chrome-devtools-mcp@latest --categoryExperimentalWebmcp --chrome-arg=--enable-features=WebMCP
```

Then ask it to open `https://drowse.ai/app` and list the page's WebMCP tools. The [skill](https://drowse.ai/skills/drowse/SKILL.md) tells an agent how to use them.

The adapter uses the experimental `document.modelContext.registerTool(tool, {signal})` API. Registration lifetime and invocation cancellation use different signals. Unsupported browsers start the normal UI. This follows the [September 10 specification](https://webmachinelearning.github.io/webmcp/) and [Chrome imperative API](https://developer.chrome.com/docs/ai/webmcp/imperative-api), checked September 12, 2026. Browser enablement/origin-trial availability is separate from an application's implementation; see [Chrome availability](https://developer.chrome.com/docs/ai/webmcp).

## Discovery and execution

Start with `drowse_get_state`, `drowse_list_actions`, and `drowse_explain_control`. `drowse_run_action` runs any available action by its name and waits for it, whatever group is selected; actions that delete data or send a message have to be called as their own tool. For typed tools, select a task group with `drowse_select_tool_group` and discover the tools again. Until one is chosen the group is `models` before a model is open, then `chat`, or `raw` for a base model. State, navigation and the complete action catalogue remain available regardless of the open drawer. `drowse_list_actions({action: "drowse_set_steering"})` returns the input schema, applicability, shared interface/runtime mapping and result contract. `catalogue: true` returns the executable coverage inventory.

Publishing the entire catalogue simultaneously caused the current Codex browser to disable WebMCP because the configuration exceeded its supported limits. Bounded task groups resolved this in a real Codex browser smoke test. This is a consumer constraint observed during integration, not a limit asserted by the WebMCP specification. The native regression lane keeps each group at no more than 32 tools. Selecting a group does not navigate or change model settings.

Tools return plain JSON snapshots: `{ok, data, revision}` or `{ok:false, error:{code,message,details}}`. Large results return a `result_id` for `drowse_read_result`; reconstruct JSON from successive text chunks. Result handles expire with the page. Export tools offer normal downloadable files; an offered download is not proof that the browser saved it to disk. API-key entry uses the existing UI without returning credentials.

Mutation tools accept `expected_revision` to reject stale workspace edits and `request_id` to reconcile an uncertain invocation without repeating it. Revisions include human composer, raw-buffer, form and metadata edits. Saved-chat mutations also accept `expected_metadata_version`, checked inside the shared storage transaction. Reuse a request ID only with identical inputs. An uncertain mutation is never silently replayed.

For long work, retain the job ID and call `drowse_get_job` until a terminal state; `wait_seconds` (up to 50) has it answer when the job ends. A queued receipt or partially generated sibling is not completion. Cancelling an invocation or a status read does not cancel its admitted job; use `drowse_cancel_job`. Authoring, fitting and scoring share UI progress/cancellation where supported. Preparation jobs track their backend family, operation and start identity; cancellation rejects a replacement operation.

Compact job records and mutation receipts survive reloads in the same tab using `sessionStorage`. They expire when the tab closes and have bounded retention; storage-policy/quota failures are exposed in state. Large token/readout payloads are omitted from persisted previews with explicit omission paths. Use affected conversation/artifact IDs to retrieve full details. `drowse_reconcile_job` checks the runtime's own receipts for interrupted generations and long operations without repeating computation. Receipts are bounded; an expired one leaves an unknown outcome rather than inferred success. Partial comparison results remain available. New comparisons carry a separate system prompt per request and never temporarily change the global prompt; recovery also handles cleanup of earlier interrupted comparisons when that cleanup is still owned.

The `files` group supports chunked binary transfer: begin with a declared size and optional SHA-256, write base64 chunks at exact byte offsets, and finish to validate the file. Pass its `file_id` to a supported chat-backup, background-image or hosted `.drowse` import. Uploading alone changes none of those resources. File handles remain page-local, with a 1 GiB aggregate budget; each import retains its existing format and size restrictions. Identical chunk retries are accepted and conflicting bytes are rejected. Exported archive handles support chunk reads or normal downloads.

The adapter enforces a **2 MiB serialized input cap** on each action, including
the action dispatched by `drowse_run_action`. It checks the canonical JSON string's
JavaScript `.length` (at most 2,097,152 UTF-16 code units). Base64 counts toward
that limit. Use chunked uploads where the action accepts a `file_id`.

### Research tools

| Group | Workflow |
|---|---|
| `witness` | Run `drowse_run_envelope`, `drowse_run_null_test` or `drowse_run_xray`. Pass the returned `result_id` to `drowse_witness_seal`, or omit it to seal the active Loom path. Keep the returned `bundle_sha256`. |
| `artifacts` | `drowse_compile_probe` fits a scanner and coordinate rule from `texts` and a `probe` or `selector`. `drowse_export_anchors` returns a base64 v2 `.drowse` archive. `drowse_platonic_transfer` scores held-out anchors from an installed pack (`name`) or `archive_base64`. |
| `analysis` | Call `drowse_backfill_probe` directly to update saved readings on recent turns. `drowse_probe_divergence` finds spans where token confidence and probe readings disagree. |
| `instruments` | `drowse_export_circuit` captures a unit signature on `probe_prompts`. `drowse_transfer_circuit` matches it on the loaded model and tests joint ablation against random circuits on distinct `contrast_items`. |

In `chat`, `drowse_start_generation` accepts up to 16 `reflexes` for a single
generated reply (`n: 1`). Each rule needs a `kind`. `anti_collapse` can stop on
repetition or low entropy, or apply a temperature pulse (`action: "pulse"`).
`verify_pause` and `branch_on_doubt` require a geometry `probe` and trigger
on a low reading or excessive divergence. The latter can fork alternatives.

### Read-only witness audits

Call `drowse_witness_open_audit` with either a sealed `bundle_sha256` or the current
`workspace_revision`. Success locks this tab's agent tools to that audit until reload
and clears earlier result handles. `adapter.ts` permits only these six tools.

- `drowse_witness_verify` checks the recorded evidence, `drowse_witness_replay`
  compares live results on the matching model, and `drowse_witness_sign` returns
  a detached verdict. Pass the same bearer `audit_id` to each.
- `drowse_list_actions`, `drowse_read_result` and `drowse_select_tool_group` remain
  available. Select `witness` and call the audit tools directly. The lock blocks
  `drowse_run_action` and `drowse_get_state` too.

Keep the ticket in memory. The adapter excludes the entire `witness` group from
durable mutation receipts, keeping `audit_id` out of `sessionStorage`.

## Choosing controls

For “speak like a pirate,” read the current chat instructions, preserve their content, append a concise style instruction using `drowse_set_system_prompt`, and request a sample with `drowse_start_generation`. Inspect the result. This saves a configuration, not a trained model.

For explicit activation steering, search installed controls and node labels first. Inspect the selected artifact's fitted model, variant and geometry before constructing an expression. If the user needs a new generated contrast, use pirate versus assistant with concrete framing and `role_per_node:false`, then fit the artifact. `drowse_compare_generations` accepts labeled conditions with steering, system-prompt and sampling/role overrides. It freezes the parent, model and resolved inputs at admission, generates matched branches, and retains each completed branch if a later condition fails. Change one intervention per branch for attribution. Values 0.25 and 0.5 are exploratory starting points, not calibrated recommendations; reduce them when output repeats or loses meaning.

`drowse_set_role_labels` changes supported template headers. `drowse_update_chat` changes saved-chat metadata. Cast notes are metadata; cast steering takes an expression. The current composer supplies explicit rack steering and thinking, overriding those standing cast defaults. Empty steering explicitly unsteers. A custom expression overrides the visual rack. Role-bearing artifacts may override the requested assistant header. Generation jobs preserve requested settings separately from finalized node recipes, applied steering and role labels.

Base models require the raw workflow: use a textual continuation scaffold, `drowse_set_raw_buffer`, and `drowse_raw_continue`. Raw completion bypasses system instructions and chat-role headers. Raw editing, committing without generation, selections, recompletion and reverting use the mounted editor controller.

The control reference and UI help share `parameterHelp.ts`; `controls.ts` adds applicability, current values, model/session defaults, ranges, units, persistence and interactions. Sampling temperature/top-p/top-k change token selection. They are not persona or factual-quality controls. Sampling top-k and captured-alternative `return_top_k` are distinct. Seeds support comparisons within a fixed environment rather than cross-device guarantees. Probe coordinates, distances, fractions, membership, assignment probabilities, lens probabilities and SAE strengths retain separate units. Probe gates use preceding available readings.

## Integration boundaries

- `lib/webmcp/loader.ts`, `script.ts`, `vectors.ts`: `window.drowse`, and starting the tools when a script or the browser first asks for them.
- `lib/webmcp/adapter.ts`: native registration, schema validation, revision checks, idempotency and bounded output.
- `lib/webmcp/index.ts` manages page and workspace lifetimes and 17 selectable tool groups. Public tools are available across groups subject to the audit lock.
- `workspaceTools.ts`, `workspaceController.ts`, `homeTools.ts`, `uiTools.ts`: shared UI actions, actual drafts/selections, navigation, saved libraries, appearance, role/cast configuration and diagnostics. The interface group controls visible Loom search/filter/sort/pin/camera, token cursor and replay recipe, and analysis displays. The authoring group reads/edits mounted form drafts through validated shared controllers.
- `serviceTools.ts` assembles 80 typed service tools, including probe compilation, analysis and cross-model transfer.
- `witnessTools.ts` supplies the eight `witness` group tools across the `verify` and `witness` services. Counterbalanced protocols run through the template lab.
- `catalogue.ts` classifies all 98 methods across 11 runtime service families, all 24 drawers in `src/drawers/index.ts` and 33 interface families. These include internal operations and UI interactions alongside callable tools.
- `generation.ts`, `generationReceipt.ts`, `jobs.ts`, `requests.ts`: frozen queue admission, sibling/comparison completion, durable tab-local receipts, cancellation and interruption. A request carries an optional `request_id` and `system_prompt`, and ends with a `request_complete` message. Finalized recipes retain prompt provenance for replay.
- `files.ts`: validated chunk transfers and downloadable artifacts.
- `publicTools.ts`, `hostedTools.ts`, `lifecycle.ts`: contact drafts/delivery, route/update handoffs, model and pack downloads, storage and tab ownership.

Browser lens fitting and SAE training remain unavailable. Compatible packs use verified download, reload where required and activation. Surface geometry and authoring parameters follow runtime limits, and an argument a tool does not take is rejected rather than silently ignored.

The layer retains same-origin browser exposure. Tool definitions contain static application descriptions, never prompt/artifact prose. User/model/artifact results are annotated as untrusted. Credential values are omitted. Existing destructive-action confirmations and explicit contact sending remain in place; contact retry identity is owned by the existing contact store. No prompt/transcript telemetry is added. See [Chrome security guidance](https://developer.chrome.com/docs/ai/webmcp/secure-tools) and [reliability guidance](https://developer.chrome.com/docs/ai/webmcp/best-practices).

## Verification

`npm run test:webmcp` runs adapter, schema, queue, lifecycle, capability, service, workspace, home, hosted/public, file-transfer and visible-interface contracts. Catalogue tests reject unclassified drawers/runtime methods and unknown callable names. Service action cases exercise valid dispatch, invalid inputs, unavailable capabilities and completion for every typed service action. Tests cover stale human edits, unsaved forms, metadata concurrency, role/cast distinctions, empty steering, missing prerequisites, frozen inputs, unrelated errors, sibling finalization, scoped cancellation, interrupted work and reload persistence. Binary tests include a real 65 MiB transfer.

`npm run test:webmcp:native` uses the pinned Puppeteer and its Chrome with `--enable-features=WebMCP`. It starts an isolated fixture site and exercises the native `page.webmcp` API, all task groups, schema registration, actual visible controls, generation receipts, model onboarding and route cleanup. A second launch disables WebMCP and verifies ordinary startup. The lane is configured in CI and has passed locally; it is not mock registration. [Puppeteer WebMCP documentation](https://pptr.dev/guides/webmcp).

The real Codex in-app browser separately discovered and invoked guidance, instruction, visible-interface and binary-transfer tools. This caught an uncloneable reactive-result bug, now fixed by JSON snapshot conversion and covered in both adapter and native tests. Fixture generation is deterministic interface evidence, not a behavioral evaluation of a language model.
