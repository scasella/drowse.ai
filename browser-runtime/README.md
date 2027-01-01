# Drowse browser runtime

The hosted application runs every model on melatonin, Standard Logits' WebGPU engine
(`@stdlogits/melatonin`), with drowse-core's wasm (`@stdlogits/drowse-core`, built from
`crates/`) for the steering grammar and geometry. Production loading is enabled only when `runtime-lock.json` has
`status: "verified"`.

The runtime lock (`runtime-lock.json`, schema 3, `runtime-lock.schema.json`) binds two things.
The engine: the melatonin and drowse-core versions and the SHA-256 of each wasm binary, which
`check-runtime-lock.mjs` compares with the installed packages. And per model, its identity
(contracts.ts `ModelIdentity`): the source repository and revision, the weight format
(`safetensors-f16`, or `mlc-q4f32_1` for the published q4 conversions melatonin reads
directly), `weightsSha256` over the configuration and weight files, the tokenizer,
tokenizer-config and chat-template digests, the wire format (`melatonin-hook-program-v1`),
hidden size and layer map; and beside it the converted repository and revision, contexts,
prefill chunk and thinking profile. A model whose `convertedRevision` and `weightsSha256` are
null is pending: the lock lists it, the app does not offer it, and a catalog that lists it
neither builds nor parses.

A model's identity digest (`modelIdentitySha256`) binds what depends only on the model: packs,
context profiles and saved sessions, so they survive engine releases. Device load records bind
the whole runtime identity (model and engine). A pack bound to any other identity does not
load.

The browser core-pack compiler loads each release model's required neutral whitener and seed
manifold pack. Steering expressions parse with drowse-core's grammar and compose on
drowse-core over the browser's resolved atoms into one melatonin hook program: affine pushes and
mean-replacement ablations with Mahalanobis normalization, a mean-normalized per-layer share and
gain; `~`/`|` projections; response, prompt, count and thinking phases; prior-step gates on
residual (geometry) probes, lens and SAE probes, and neuron and head taps; and curved manifold
steering over bounded, unbounded, periodic or spherical domains of up to four intrinsic
dimensions. `jlens/`, `sae/` and `slens/` atoms steer with directions read from their packs on
the CPU (a `jlens/` word's direction is its unembedding row, read from melatonin, through each
fitted layer's R lens).
The browser reads and steers MLP neurons (`L8/n344`), OV attention neurons (`L3/ov165`) and
heads (`L20/Q17`, `L21/V19`), and probes them live. A QK neuron (`L7/qk440`, one key channel of
a Gated DeltaNet layer) can be read over a finished reply and silenced, and so can the query and
key neurons of a model with a map between the two (Sprout's `L3/q123` and `L3/k123`). An ordinary
softmax head has no neurons, so an `attention` pack brings ones that were fitted to its queries,
keys and output (`L4/q123`, `L4/k123`, `L4/ov123`): they are read over a finished reply and
silenced, and an output neuron can be pushed. Probes and gates refuse all of these, and experts
(`L24/N17`) parse and are refused everywhere (`UnitsUnavailableError`). Every published pack
passes the semantic validator (`validate-hosted-core-pack.mjs`,
`validate-hosted-instrument-pack.mjs`) before catalog inclusion.

Optional instrument packs are checked against the catalog closure, schema, tensor keys, fp32
shapes, layer map and digests when they load. An SAE v1 fp32 pack provides `W_dec[id]`
steering directions and resident GPU feature readouts, and may include `packs/sae/features.json`,
an exact v1 sidecar with `{format_version, model_id, release, features}` and sparse
`{label, max_act}` rows; the loader rejects the whole pack when any row is malformed or outside
the SAE width.
"Lens, units and core packs" below describes the lens packs. Neutral statistics come in two
formats: `drowse-neutral-statistics-v1` holds them stacked over layers, and `v2` per layer, for a
hybrid model whose layers have heads of different numbers and sizes. Neuron Lens labels load by
layer from `https://data.neuron-lens.com` and are kept in Cache Storage (`drowse-neuron-lens-v1`).

Qwen chat models carry tokenizer-derived `<think>` delimiter IDs in the runtime lock. Loading
retokenizes the delimiters with the installed tokenizer and attests the result before the
generation state machine enables thinking, which permits exact `@thinking` and `@after`
control changes at streamed token boundaries. Models without an attested thinking profile
reject thinking-specific programs before generation.

## melatonin backend contract

drowse.ai runs on melatonin through `webui/src/hosted/runtime/melatonin/` (`MelatoninRuntime`,
`MelatoninBackend`); the worker imports it lazily with the first model load. The lock pins the
engine as `engine.melatoninVersion` and `engine.melatoninWasmSha256` (with drowse-core's
version and wasm digest beside them), and the hook program wire format as `wireFormat`
(`melatonin-hook-program-v1`, drowse-core's `HOOK_WIRE_FORMAT`); `check-runtime-lock.mjs`
compares both engines with the installed packages. What drowse.ai asks of melatonin:

- **Loading.** One context per page (`initMelatonin`, replaced after a lost device);
  `MelatoninModel.load` over a `WeightSource` (`BlobWeightSource` over the verified OPFS
  files, by catalog path), reading an f16 safetensors checkpoint as published on Hugging Face
  (GPT-2 and Pythia unmodified) or a q4f32_1 MLC-format repository; `Tokenizer.fromJson` over
  `tokenizer.json` and `tokenizer_config.json`.
- **Forward with hook programs.** `model.forward` with the program drowse-core lowers steering
  to (`Program.toMelatoninWire` → `MelatoninWire`: its JSON and buffers, prepared once per
  program with `prepareHooks`, and each forward's mask from `Program.frame(prefill, thinking,
  genStep, scores)`), and `read` actions for residual capture and probes. The host loop reads
  the last row's logits back and samples with drowse's decode.
- **Weight reads & block sites.** `headWeights` / `headWriteDots` (SoftmaxAttn Q heads and
  GatedDeltaNet V heads with folded conv1d taps), `ovWeights` / `ovWriteDots` (gated OV
  attention neurons on Qwen3.5), `normWeights`, `unembedRows`, and direct 4D
  `blocks.{l}.attn.pattern` query-position slicing.
- **Errors.** `MelatoninGpuError` (`DEVICE_LOST`, `OUT_OF_MEMORY`, `GPU_ERROR`), and the
  context's `onDeviceLost` and `onOutOfMemory`, which reach the worker through the load
  request's `onDeviceLost` (a lost device reloads on a fresh one; an out-of-memory error is
  recorded as the device's memory refusal).
- **Readouts.** `createLensMatrix` and `lensReadLayers` (the live R readout, its layer aggregate
  and `jlens/` probes, exact on the device), `createSae` (feature readouts and probes), and
  `runCustomWgsl` and custom WGSL hooks for the unit products and drowse-core's replay reducers.
- **Warmup & cleanup.** `MelatoninRuntime` runs a short 5-token prefill + 1-token decode GPU
  pipeline warmup during load and resets the session afterwards so the first user reply runs at
  full speed. Explicit WebGPU buffer teardown frees per-session and per-program GPU buffers when
  models unload or switch.

The units are read from the blocks core's `BlockSpec` describes and from the hybrid ones melatonin
runs itself (Qwen3.5, Olmicro, Sprout), whose layers `blockSpec.ts` describes from the engine's own
sites. Their firing is measured against the neutral statistics in the model's core pack, and a
model whose core pack has none refuses them (422 `UnsupportedBlockError`). Fitting lenses and training SAEs is offline
work (below).

## Hosted repository provisioning

The runtime lock targets the `stdlogits` Hugging Face namespace.
Changing this configuration does not transfer repositories or publish artifacts.
The pinned revisions must exist there, and the catalog must be rebuilt for the new
artifact URLs before downloads can work. Check repositories without mutation, or
create any missing public repositories with the authenticated owner account:

```bash
cd webui
npm run provision:hosted:check
npm run provision:hosted:create
```

A model's files are Hugging Face's layout for its weight format (`MODEL_FILE_LAYOUT` in
`webui/src/lib/runtime/modelFiles.ts`). An f16 model is `config.json`, one `model.safetensors`
whose every tensor is F16 (or index-named shards with `model.safetensors.index.json`),
`tokenizer.json`, `tokenizer_config.json` and, when present, `chat_template.jinja` and
`generation_config.json`. A q4 model is MLC's `mlc-chat-config.json`, `tensor-cache.json` and
its `params_shard_*.bin`, with the same tokenizer files. melatonin stores weights as f16 or q4
and computes in f32, so no variant needs `shader-f16`.

`convert_f16_artifacts.py` writes an f16 model from its source checkpoint: `config.json` and
`generation_config.json` from the lock's source repository at `sourceRevision`, byte for byte;
every floating tensor cast to F16 under its Hugging Face name (mask buffers and rotary caches
dropped; a value that does not fit F16 refuses the model); and the tokenizer files the
converted repository already publishes, checked against the lock's digests. Beside them it
writes `lock-entry.json` (the files, `weightsSha256`, the model identity and its digest, and
the conversion report); `--logit-check` compares the source at fp32 against the F16 weights in
transformers. Read downloaded checkpoints with `python3 -I`:

```bash
hf download SOURCE_REPO config.json model.safetensors [generation_config.json] --revision SOURCE_REVISION
hf download CONVERTED_REPO tokenizer.json tokenizer_config.json --revision PUBLISHED_REVISION
python3 -I browser-runtime/convert_f16_artifacts.py MODEL_ID --source SOURCE_SNAPSHOT \
  --tokenizer CONVERTED_SNAPSHOT --output PUBLISH_DIR --logit-check
```

The q4 models (Gemma 3 1B and 4B, Qwen3 1.7B and 4B, Gemma 3 1B Base, Qwen3.5 2B base) keep the
MLC conversions already published at their locked revisions; melatonin reads `params_shard_*`
through `tensor-cache.json`, so they need no new upload.

MLC-LLM knows neither Olmicro nor Sprout. `convert_q4_artifacts.py` writes the same layout for
them: every matrix in 4 bits, groups of 32 with an f16 scale each, under its Hugging Face name.
Rounding is GPTQ's, one layer after another, over the second moments of what each matrix reads
on `--calibration` text (token ids in an `.npz`), so the errors of one column are made up for by the
next. The DeltaNet's `a_proj` and `b_proj` and Sprout's bilinear maps stay in f16, since they set how
long a state is kept and what meets what. Sprout's branch gains are folded into its output
projections (`folded_branch_scales`). `lock-entry.json` reports what the rounding costs on
`--held-out` text: the KL divergence from the source at fp32, how often the likeliest word is the
same, and both losses. A model of the source's own code needs `--model-code MODULE[:FUNCTION]`, the
package that registers it with transformers:

```bash
python3 -B browser-runtime/convert_q4_artifacts.py MODEL_ID --source SOURCE_SNAPSHOT \
  --tokenizer SOURCE_SNAPSHOT --calibration TEXT.npz --held-out OTHER.npz --output PUBLISH_DIR \
  [--model-code neuron_lens] [--device cuda]
```

Olmicro 275M is published in f16: it is small, and rounding costs it the most.

Sprout 1.1 comes as training checkpoints in three sizes. `sprout_checkpoint.py` writes one of them as
the source snapshot the converter reads (`pip install "sprout-lm[hf]"`, 1.0.4 or later), and
`--model-code sprout.hf:register_auto` lets transformers open it:

```bash
hf download stdlogits/sprout-1.1 sprout-1.1-btga-bgdn/runs/nano-DBC-s1.pt.13352 --revision SOURCE_REVISION
python3 -B browser-runtime/sprout_checkpoint.py stdlogits/sprout-1.1-btga-bgdn-nano CHECKPOINT.pt SOURCE_SNAPSHOT
```

`publish:hosted:model` checks a publish directory against the lock (strictly: only the layout's
files and `lock-entry.json`; tokenizer digests, config shape, F16 tensors whose data fills the
file, and the weights digest unless the entry is pending) and, with `--upload`, uploads it to
the converted repository without `lock-entry.json` and writes the new `convertedRevision` and
`weightsSha256` into `runtime-lock.json` (or the lock `--runtime-lock` names). For a model
uploaded some other way, `--record REVISION` writes the same two fields from SNAPSHOT, the
converted repository at that commit (read as a snapshot: licenses and packs beside the model
files are fine, and the weights may be new), after checking that the repository serves every
model file at that commit:

```bash
npm run publish:hosted:model -- MODEL_ID PUBLISH_DIR [--runtime-lock LOCK.json]
npm run publish:hosted:model -- MODEL_ID PUBLISH_DIR --upload
npm run publish:hosted:model -- MODEL_ID SNAPSHOT --record REVISION
```

The packs (core, R and S lenses, units, SAE) are built and published with their own tools:

```bash
../browser-runtime/build-hosted-packs.sh MODEL_ID MODEL_DIR PACKS_DIR LENS_DIR   # R, S, units, core statistics
python3 ../browser-runtime/engine_neutral_pass.py MODEL_DIR INPUTS.json STATISTICS_DIR   # core statistics of a hybrid model
npm run build:hosted:whitener -- MODEL_ID MODEL_DIR CORE_DIR \
  --manifold-source ../browser-runtime/release-inputs/core-manifolds/NAME ... \
  [--neutral-statistics PACKS_DIR/core]   # required for every model of `hosted-native-models.mjs`
npm run validate:hosted:core-pack -- MODEL_ID CORE_DIR
npm run assemble:hosted:pack -- PACK_DIR
npm run validate:hosted:instrument-pack -- MODEL_ID sae|jlens|slens PACK_DIR
npm run validate:hosted:instrument-pack -- MODEL_ID units UNITS_DIR --with JLENS_DIR --with SLENS_DIR
ATTENTION_HOME=FITS_HOME ../browser-runtime/attention/fit.sh MODEL_ID    # attention neurons
npm run validate:hosted:instrument-pack -- MODEL_ID attention FITS_HOME/web/MODEL_ID
npm run publish:hosted:pack -- MODEL_ID core|sae|jlens|slens|units|attention PACK_DIR
npm run add:hosted:pack -- MODEL_ID KIND PACK_DIR REVISION               # list a published pack
```

Instrument builders can optionally record a corpus closure produced by
`prepare_hosted_release_corpus.py` for research bookkeeping:

```bash
npm run build:hosted:sae -- MODEL_ID MODEL_DIR \
  RELEASE_DIR/sae-corpus.json SAE_DIR \
  --release-corpus RELEASE_DIR/release-corpus.json \
  --release-corpus-source APPROVED-SOURCE.json \
  --release-license-evidence LICENSE-EVIDENCE
npm run validate:hosted:instrument-pack -- MODEL_ID sae|jlens|slens PACK_DIR --release
```

When supplied, the builders verify and copy those bookkeeping files. They are
not required for catalog generation or upload. Production admission instead
uses the ordinary instrument validator: exact runtime/context compatibility,
safe tensor shapes and dtypes, finite values, readable manifests, and successful
loading by the browser instrument registry.

The offline SAE pack builder takes the layer at 65% of the model's depth, rounded with ties
to even, and resolves that slot through the runtime lock's `layerMap`. The current locks select layer 18 for Qwen3-1.7B and
layer 23 for Qwen3-4B. An explicit `--layer` overrides the default and must name
a layer in that map.

The pack publisher is check-only unless `--upload` is supplied. Uploading creates a
Hugging Face commit, so it must be an explicit release action. Model publication alone is
insufficient: the matching required core pack must be published too, and a catalog that lists
both built and deployed, before production loading is enabled. Precomputed R-lens, S-lens, units and SAE
packs are optional model-specific capabilities and are listed only when a compatible release
already exists.

The pack builders that run the model (whitener, SAE capture, residual capture) take
`MODEL_DIR`, the converted model's files: a publish directory or a snapshot of the
published repository (`hf download stdlogits/drowse-web-MODEL --revision REV`); files the
weight format's layout does not name are ignored. The directory is checked against the
runtime lock (tokenizer digests, configuration shape, weights digest) and served to a
headless Chromium page over HTTP Range requests, where a worker loads it on melatonin
through `MelatoninRuntime`, as the app does (`scripts/melatonin-builder.mjs`,
`scripts/melatonin-builder-runtime.ts`). A model still pending in the lock (its
conversion not yet uploaded) builds from its directory's own weights digest; its
packs bind the same model identity the uploaded model will have, since the identity
does not name the converted revision. The validators take that digest as
`--weights-sha256` (`convert_f16_artifacts.py`'s `lock-entry.json`). Builders write
`modelIdentitySha256` and its context bindings, the only binding the validators and the app
accept.

The whitener builder is a physical WebGPU release tool. It fits the reduced
Mahalanobis representation with the shipped Rust/WASM kernel
(`src/hosted/fitting/neutralWhitener.ts`) and writes separately bound 2K and 4K
`neutral-whitener` pairs. `--neutral-statistics` is
required: it names `build_hosted_packs.py`'s `core/`, or `engine_neutral_pass.py`'s output for a
hybrid model (Qwen3.5, Olmicro, Sprout) (unit
statistics and the `out` and `mid` means of the neutral pass, and the pass's activation rows,
`neutral-rows.safetensors`), and the whitener is fitted from those rows, the ones the units
pack's write norms are whitened by. The shipped `neutral-statistics.json` then names the rows
and each context's whitener digest (`whitener`), and the units pack binds the rows' digest, so
the browser refuses units over any other whitener (GPT-2 and Pythia ship no lens or units pack,
so their units stop at activity, probes and steering). `--browser-neutral-rows` fits from the
bundled 96-row neutral corpus captured on melatonin instead, as an engine comparison: its output
carries no neutral statistics, so it is not a releasable core pack. The model loads once, in the largest context (residuals do not depend on the session's
length); every context shares the whitener and each concept's fit and differs only in the
context binding its sidecars and archives carry.
The builder refuses an existing output directory and checks the model files, model
identity, layer map, transfer digest, and context bindings. Each `--manifold-source`
(repeat it, one per concept) names a v10 PCA discover folder; the builder captures its
nodes through the same runtime and fits
them as the in-app fit does, through drowse-core's geometry (a one-node concept folds
against the neutral mean), producing one browser-fitted
`.drowse` per concept and context, the core concepts first-run steering and the probe
rack start from. The independent validator (`validate:hosted:core-pack`) checks every
context closure, that each context carries exactly the core roster
(`release-inputs/core-manifolds/`), that a model with neutral statistics carries them
bound to every context's whitener, and every browser archive before the pack
manifest is assembled; `--neutral-rows PACKS_DIR/core/neutral-rows.safetensors`
also refits the whitener from the rows and requires the pack's.

The core concepts are the default roster: every bundled concept tagged with a default probe
category (epistemic, alignment, register, cultural), seventeen in all, among them the one-node
`deceptive`, `refusing` and `manipulative`, which fold against the neutral mean. Their sources
are `release-inputs/core-manifolds/`. Beside them sits the hosted starter `welcoming.detached`
(original text, CC0-1.0), which the recorded landing demo steers. Every source's
responses are aligned to the canonical baseline prompts, carry machine-readable
authorship and license provenance, and contain no fitted model tensors. Each build
fits them on melatonin itself, so every archive is bound to the model identity and
context and to the whitener the same build writes. Each fit records drowse-core's capture
identity (capture version 4, bound to the model identity), which a refit in the app
reproduces; a pack built before version 4 records the browser's own earlier digests until a
build refits it.

The SAE builder is offline developer release tooling and is never shipped as a
hosted user feature. It renders a release
corpus on melatonin (the app's capture render), captures explicit token
positions at the selected layer's `resid_post`, streams the fp32 activations to a
bounded local file, trains only the ReLU SAE parameters outside the hosted
application, emits the existing local-v1 schema, assembles its immutable file
closure, and reopens the first and last features through the production browser
registry. `--feature-metadata FEATURES.json` adds the validated optional
sidecar to that closure. Raw activation rows remain local and are removed after
the validated pack is produced.

The residual capture (`npm run capture:hosted:residuals -- MODEL_ID MODEL_DIR INPUT.json
OUTPUT_DIR`, capture schema 6) is the browser half of a cross-engine check of a converted
model: every layer's residual at the requested positions of a fixed input, the greedy
continuation of a raw prompt, and optionally how a capture row with named roles renders.
The other half is any reference over the same weights: `browser_model.py` loads a converted
model into Transformers in fp32, a q4f32_1 one through `mlc_q4_torch.py`'s dequantized weights.
"Checking a model" does this end to end.

The Gemma 3 instruct models' SAE packs are not trained here: they are Google's Gemma Scope 2
JumpReLU SAEs (`resid_post`, 16k, `l0_medium`, the layer at 65% depth), packaged unchanged as
fp32 tensors and bound to the runtime identity by `import-provider-sae.py` (`--runtime-fingerprint`
from `hosted-runtime-identity.mjs`). A new runtime identity takes the same provider files to the
same tensor bytes; only the manifest's `model_fingerprint` changes.

## Lens, units and core packs

Hosted lenses are fitted offline with [core](https://github.com/stdlogits/core)'s `rslens` and
read by core's **canonical readout law**. For each model with units (the four Gemma 3 and two
Qwen3 models), one run goes from the converted model to checked packs. It needs
`requirements.txt`; the fit needs a GPU, and the rest runs on a CPU:

```bash
cd webui
node scripts/hosted-pack-inputs.mjs MODEL_ID MODEL_DIR INPUTS.json
python3 ../browser-runtime/fit_lens.py MODEL_DIR --inputs INPUTS.json --output LENS_DIR --device cuda
../browser-runtime/build-hosted-packs.sh MODEL_ID MODEL_DIR PACKS_DIR LENS_DIR
```

1. `hosted-pack-inputs.mjs` checks MODEL_DIR against the runtime lock and writes the model's
   identity and the 96 neutral rows, rendered and tokenized by the app's own code.
2. `fit_lens.py` fits R and S at `out` and `mid` of every layer under RelP's rules
   (`fit_rs_lenses`) over the pinned FineWeb-Edu corpus (`release-corpus/native-lens-corpus.json`:
   64 documents of 128 tokens), in fp32 on the weights the browser runs: a q4 model's dequantized
   (`browser_model.py`), an f16 model's as they are. LENS_DIR holds the raw bundle,
   `lens.safetensors` (`stdlogits.lens.v1`: the plain lenses with the Hessians and covariances
   the law needs, 13 GB for a 4B model), and how often the corpus holds each token.
3. `build_hosted_packs.py`, through the script, runs the neutral pass (`neutral_pass.py`), applies
   the law, takes the unit statistics (`unit_statistics.py`) and writes PACKS_DIR; the script
   assembles each pack, reads it back through the browser registry and records sizes
   (`hosted-pack-sizes.mjs`). Nothing is published. `KINDS=core` needs no lens and is all GPT-2
   and Pythia take. A model whose lenses alone are fitted again keeps its core pack:
   `CORE_PACK=DIR` names the published one, and the units bind its neutral pass. The rows it was
   measured from are not published, so the pass runs again, must reproduce that pack's whitener
   (each layer's mean and covariance to 5e-5; fp32 on two machines agrees to about 7e-6), and
   `units.json` says so (`neutral_rows`).

Olmicro and Sprout have lens packs and no units pack. Their code comes from a package, so the fit
and the builder are told where: `--model-code neuron_lens` and `MODEL_CODE=neuron_lens` for
Olmicro, `sprout.hf:register_auto` for Sprout, both with `KINDS=jlens,slens`. Their core statistics
come from `engine_neutral_pass.py` (below), and the whitener builder makes the core pack of them.
The lenses published for Olmicro (`stdlogits/rs-lenses-olmicro`) hold matrices alone, which is not
enough for a version 8 pack.

**The readout law.** A bundle stores a lens as fitted. How it must be conditioned before it is
multiplied depends on what goes in: a vector (a residual, or what a neuron or head writes) or a
covector (what one reads with). That takes f64 eigendecompositions of matrices up to 2560 square
per layer, too much for a browser, so the packs hold the finished matrices, one per input. `x` is
a row vector:

| Matrix | Input `x` | Read | Built as (`rslens.RSLenses`) |
|---|---|---|---|
| R `write` | a vector | `x @ M.T`, then the final norm and unembedding | `r_conditioned(point, l)` |
| R `read` | a covector | `x @ M.T`, then the final norm and unembedding | raw `R @ read_metric(point, l)` |
| S `read` | a covector | `u = x @ M`, then z over the centred embeddings | `s_conditioned(point, l)` |
| S `write` | a vector (a residual less the neutral mean at its site, or a write) | `u = x @ M`, then z over the centred embeddings | `polar(point, l).T @ raw S` |

R has no matrix at the last block's `out`, whose read is the logit lens. Everything else covers
every layer.

| What the app reads | Matrices |
|---|---|
| The live readout, `jlens/` probes, any residual or added direction through R | R `write` |
| `slens/` probes and gates, any residual or added direction through S | S `write` |
| What a neuron fires on | R and S `mid` `read` |
| What a head's query, key and value read | R and S `out` `read`, the block below |
| A head's OV map: its write, and a token's footprint through its value | R and S `mid` `write`; S `out` `read`, the block below |
| `jlens/` steering atoms (`W_U[v] @ M`), and anatomy's cotangents pulled back through R | R `write` |
| `slens/` steering atoms, the footprint a token leaves (`M @ e_v`) | S `out` `read` |

- **`jlens`** and **`slens`** (format version 8): one shard per site, input and layer
  (`<site>.<write|read>.layer-<L>.safetensors`, key `layer_<L>`, fp16, each column over the
  power of two in `column_scale`, fp32 `[d]`), each a `stdlogits.lens.v1` file that
  `rslens.load_bundle` opens and that names the bundle it came from. `manifest.json` carries the
  model binding (`model_fingerprint`, the model identity's digest; `model_source_fingerprint`, its source revision; `model_layer_count`), the bundle's digest and
  metadata, `readout` (`{"law": "canonical", "rslens": VERSION}`), and per site the layers, each
  shard's digest and the fit's split-half difference. The R pack brings the curated browser
  vocabulary. The S pack brings the statistics of the embeddings it scores against: their mean
  and covariance (`embedding-statistics.safetensors`), the mask of tokens an S read ranks, as
  little-endian u32 words, bit `v & 31` of word `v >> 5` set when token `v` is kept
  (`embedding-statistics.mask.u32`), and `embedding-statistics.json` with the mask's source, the
  counting tokenizer's digest (the browser refuses the statistics under another tokenizer) and the
  embedding scale.
- **Version 7**, the format before the law, holds one matrix per site and layer, a plain lens, and
  the app still reads both inputs through it. Nothing converts a v7 pack to v8: a plain lens does
  not carry the statistics the law needs, so a model moves by being fitted again.
- **`units`** (`drowse-units-pack-v2`): per layer `reads.layer-<L>` (population scalars per lens
  and population, head-norm derivatives, whitened write norms) and `contrast.layer-<L>` (the
  per-token statistics that only hiding hub tokens reads), taken through the matrices the two lens
  packs ship; the null basis model-wide; and `units.json`, which binds the model, the R and S
  packs, the S statistics and the neutral rows. Rank-3 tensors are stored
  `[prod(shape[:-1]), shape[-1]]` with their logical shapes recorded.
- **`attention`**: the neurons fitted to softmax attention (`browser-runtime/attention/`,
  `drowse-attention-v1`). A head compares a query with a key and passes a value on, and all three
  can be turned any way without changing what it computes, so none of their directions is a unit
  by itself. `fit.py` runs independent component analysis on each head's keys, queries and output
  over 1,200 passages of 256 tokens (`release-corpus/attention-corpus.json`), as Neuron Lens does.
  With filters `W` and their inverse `A`, `x = mu + A W (x - mu)` for every `x`, so a head's
  neurons add up to exactly what it computes whatever the fit is worth. Per layer,
  `layer-<L>.safetensors` holds the filters in units of each coordinate's spread (fp16), the
  output's inverse, and per neuron and pole the tokens it fires hardest on, the tokens at the
  other end, how alike the words of each list are (`alike.py`), how surely a fit on the other
  half of the text finds it again, and how strongly and how often it fires. A gated output has
  neurons of its own, so Qwen3.5's softmax layers ship keys and queries only, and for its Gated
  DeltaNet layers `match-<L>.safetensors` says which tokens their own QK neurons fired on
  (`match.py`). For a layer with a map the same file holds both sides' neurons, each with the
  tokens at its other end (`ends`, `aim`, `ends_alike`). The validator reads every layer back through the browser registry and checks that
  each head's neurons add up to it. Publication waits for `attributionApproval` in the corpus
  record, as the lenses' does.
- **core statistics**: `core/neutral-statistics.*` (unit statistics, `out` and `mid` means, stacked
  over layers) and `core/neutral-rows.safetensors` (the neutral pass's rows, a build input that does
  not ship), added to the core pack by the whitener builder above, which fits the core whitener
  from the rows.
  A hybrid model's come from `engine_neutral_pass.py`: the same pass on melatonin's native build,
  over the files the browser downloads. On Gemma 3 1B Base it gives the published pack's rows, and
  every statistic within 2.5e-6 of the largest value.

**Full depth.** Every layer of R and S at both sites ships, so unit reads and the anatomy reach
every layer. A lens or units pack installs its manifests, model-wide statistics and the live
readout's R `out` layers (up to eight, evenly spaced over the blocks before the last, within
448 MiB: `lensReadoutLayers`), so the readout runs offline after an install. Every other layer file
is fetched the first time a read needs it, verified against the catalog closure and added to the
pack's install (`packFileResidency`, `VerifiedArtifactDownloader.downloadPackFile`, the worker's
`fetchFile`); the registry keeps recently read layers decoded (`BrowserInstrumentRegistry`'s
`lensMatrix`, `embeddingStatistics`, `unitsLayer`). A token's anatomy goes through every
lens layer, so a client may have them fetched and put on the GPU ahead, between replies:
`startPreparation("lens", { operation: "fetch" })` (`LensPreparation`).

The published packs (version 8):

| model | R pack (installs) | S pack (installs) | units (installs) | core statistics |
|---|---|---|---|---|
| gemma3-270m-instruct | 55.2 MiB (6.6) | 58.1 MiB (1.6) | 230 MiB (0.1) | 0.6 MiB |
| gemma3-1b-instruct, gemma3-1b-pt | 259 MiB (20.9) | 269 MiB (5.1) | 339 MiB (0.1) | 2.4 MiB |
| gemma3-4b-instruct | 1678 MiB (101) | 1726 MiB (25.1) | 510 MiB (0.3) | 4.9 MiB |
| qwen3-1.7b | 882 MiB (65.1) | 913 MiB (16.1) | 240 MiB (0.2) | 2.6 MiB |
| qwen3-4b | 1778 MiB (101) | 1827 MiB (25.1) | 351 MiB (0.3) | 5.3 MiB |
| sprout-1.1-btga-bgdn-pico, -nano, -micro | 70, 158, 280 MiB | 75, 167, 297 MiB | none | in the core pack |
| olmicro-275m, -450m, -810m, -1.4b, -2.7b (base) | 30, 66, 117, 245, 533 MiB | 33, 70, 124, 257, 550 MiB | none | in the core pack |

One lens matrix is `d² · 2` bytes and `4d` of column scale (0.8, 2.5, 8.0 and 12.5 MiB for d = 640,
1152, 2048, 2560), two to a site and layer. A units layer is about 11.4 MiB of contrast statistics
on Gemma's 262k vocabulary (6 MiB on Qwen's 152k) plus its reads.

## Checking a model

These run by hand, on a machine with the model and a GPU, when a model, a pack, the engine or the
code that reads them changes. Tests cover the same paths on tiny models and fixtures.

```bash
# the engine, the prompt and the readouts, against Transformers and core on the same weights
python3 ../browser-runtime/browser_reference.py MODEL_DIR REFERENCE_DIR --inputs INPUTS.json \
  [--packs PACKS_DIR --lens LENS_DIR] [--sae SAE_PACK_DIR]
node scripts/melatonin-model-check.mjs --reference MODEL_ID=REFERENCE_DIR
node scripts/melatonin-model-check.mjs --perf MODEL_ID=MODEL_DIR --reuse MODEL_ID=MODEL_DIR
# the app's backend, end to end: load, steer, fork, probe, read units, fit
node scripts/melatonin-app-check.mjs --spec RELEASE_SPEC.json --model MODEL_ID
# a paired study, layer omission and held-out calibration with a local model and core pack
node scripts/melatonin-app-check.mjs --spec RELEASE_SPEC.json --model gemma3-270m-instruct \
  --channel chrome --compare --max-tokens 96 --out /tmp/drowse-check.json \
  --prompt "Explain why a cat might push a mug off the table. Answer in one sentence."
# a chat family's prompts against its own template
python3 ../browser-runtime/prompt_goldens.py TOKENIZER_DIR GRAMMAR GOLDENS.json
node scripts/prompt-goldens-check.mjs TOKENIZER_DIR GOLDENS.json
```

`--compare` reads the same release spec. The model and its core pack suffice.
It verifies that removing the only active layer reproduces the original logits
for the observed tokens and that the conversation is unchanged. Chat models
also run the ten examples from `src/lib/compare/formal-openings.json`.
The recorded page in `webui/src/report/gemma3-270m.json` contains only the
`comparison` and `calibration` objects from the first Gemma result in `models`.
It is an example, so no test demands identical text on different devices.

To exercise the full download and worker path, run the following from `webui/`
in an isolated browser on a WebGPU machine. It downloads Gemma from the public
catalog, stops and restarts a comparison, opens both HTML downloads, imports a
setup and runs calibration offline. Set `DROWSE_TEST_PAGES=1` as well to check
this fork’s public deployment. Ordinary tests use small fixtures and the recorded
report, with no model downloads.

```bash
DROWSE_TEST_WEBGPU=1 PLAYWRIGHT_CHANNEL=chrome npm run test:e2e -- e2e/compare.spec.ts --workers=1
```

`--reference` replays a greedy reply that Transformers wrote: the prompt's ids, every token and
logit, forced and teacher-forced scores, captured residuals, and with the packs the live R lens,
`slens/` probe and SAE readouts and the S atoms, each within a stated tolerance of core's own
reads of the same states. Steered programs are not in it: melatonin's own tests check every engine
operation against Transformers, and `tests/fixtures` holds what native composed for drowse-core.

The app check's page holds every file it fetches as a blob, where the app keeps them in browser
storage. Chrome bounds blobs by the size of the disk its temporary folder is on, so a 4B with its
lens and units packs (about 6.6 GB) needs `TMPDIR` on a real disk: on a 31 GB tmpfs its unit reads
end in "Failed to fetch".

## The catalog

The app's model list is `browser-runtime/catalog.json`, which the build imports
(`src/hosted/runtime/bundledCatalog.ts`): the deploy is its trust root, and the app never
fetches a catalog. Every file the app downloads is still checked against the catalog's size
and SHA-256 before it is installed.

`build:hosted:catalog` writes it from a release spec, `{"schemaVersion": 1, "models": [...]}`,
whose models name each model's snapshot of its converted repository at the locked revision and
each pack's directory and published revision. It lists each variant's files from
`MODEL_FILE_LAYOUT` (other files in the snapshot are ignored), rehashes every file, closes every
runtime-lock context profile, validates every pack, derives each variant's `maxBufferSize` and
`maxStorageBufferBindingSize` from its largest weight binding (the largest F16 tensor, or the
largest q4 tensor record; the spec's `requirements` name only features and the other limits),
and parses the result with the app's own parser (`parseCatalog`) before it replaces the
committed file. A model the lock still has pending fails the build.

```bash
npm run build:hosted:catalog -- RELEASE_SPEC.json
```

`add:hosted:pack` lists one published pack for a model that is already in the catalog, without the
other models' files: it digests and validates the pack as the builder does, puts it in the place
of the pack with its id, and replaces the file once `parseCatalog` has read the whole document.

The document is `{"models": [...]}`. Each model has its `id`, `modelType` (base models
only), `displayName`, `description`, `sourceUrl`, `license`, `languages` and `variants`; each
variant its `id`, `tier`, `thinkingProfile`, `contextProfiles`, `downloadBytes`,
`requiredCorePackBytes`, `requirements`, `modelIdentity`, `modelIdentitySha256`, `files` and
`packs`. A variant names only its model identity: the app pairs it with the engine the lock
pins for the runtime identity load records bind, so repinning the engine needs no new catalog.

`license` is `{name, url, notice}`. The name is the spec's; the URL is the license text in the
converted repository at the locked revision (`GEMMA-TERMS.html` for Gemma, `LICENSE.model`
otherwise), which the snapshot must hold; `notice` is null except for Gemma, whose terms ask
that a notice travel with the weights: the line its `NOTICE.txt` carries, "Gemma is provided
under and subject to the Gemma Terms of Use found at ai.google.dev/gemma/terms". The app shows
the notice and the link wherever a Gemma model is offered or downloaded.

`modelIdentitySha256` is SHA-256 over canonical, recursively key-sorted JSON of the model
identity, and the app's `runtimeIdentitySha256` the same over `{model, engine}`. A context
binding is the same digest over `{"contextTokens":N,"modelIdentitySha256":"..."}`. The parser
recomputes every value, checks the variant's files against the layout, the tokenizer side
against the identity and `weightsSha256` against the configuration and weight files, and
checks each variant against the runtime lock (a published model with the lock's identity,
contexts, thinking profile and converted revision; the license link at that revision).
`check-runtime-lock.mjs` parses the committed catalog on every check; with `--release` an
empty catalog fails too.

## Release

1. Publish each model and its packs. `publish:hosted:model -- MODEL_ID DIR --upload` uploads a
   converted model and writes its revision and weights digest into `runtime-lock.json`;
   `--record REVISION` does the same for a model uploaded another way. `publish:hosted:pack`
   prints each pack's revision for the release spec.
2. `npm run build:hosted:catalog -- RELEASE_SPEC.json` writes `browser-runtime/catalog.json`
   (`npm run check:hosted` parses it against the lock again).
3. Commit, merge to `main`, run `./deploy.sh`.

Packs bind the model identity, so a model's packs are rebuilt whenever its identity changes
(new weights, tokenizer or shape). Packs fitted from PyTorch captures reproduce on
melatonin: gemma3-1b's whitener rebuilt from melatonin captures matches the torch-fitted one to
1.9e-6. Packs fitted from MLC browser captures did not: gpt2's differed by 5–24% in its means
while melatonin's captures match torch to 1.1e-6, so qwen35-2b-base's published whitener was refit
with `build:hosted:whitener` on melatonin, and gpt2-base's and pythia-70m-base's from
`neutral_pass.py`'s rows.

## Cloudflare Pages deployment

Cloudflare credentials, Pages project creation, Access policy, DNS, deployment,
and production publication are external release gates. The repository builds and
verifies static output but does not perform any of those actions automatically.
`webui/wrangler.jsonc` names `webui/dist-hosted` as the upload directory and
contains no credentials.

### Access-controlled preview

1. From the repository root, run `npm ci`, then `npm run build:hosted` from `webui`. This always emits the
   feasibility-preview copy, `X-Robots-Tag: noindex, nofollow`, and a blocking
   `robots.txt`.
2. Upload `webui/dist-hosted` to a Cloudflare Pages preview deployment and put
   the preview hostname behind a Cloudflare Access policy. Do not promote this
   build to the public production hostname.
3. Verify the deployed hostname, including Pages-applied headers, protection of
   `/`, `/app`, the manifest, and service worker from unauthenticated requests,
   and offline navigation:

   ```bash
   npx playwright install chromium
   export CF_ACCESS_CLIENT_ID=...
   export CF_ACCESS_CLIENT_SECRET=...
   npm run verify:hosted:deployment -- https://PREVIEW_HOST --channel preview
   ```

   For non-interactive verification behind Access, provision a scoped service
   token outside the repository and expose both `CF_ACCESS_CLIENT_ID` and
   `CF_ACCESS_CLIENT_SECRET` only to this command. The verifier sends the pair
   to same-origin requests, browser navigation, and service-worker requests;
   cross-origin browser requests are blocked so the token cannot leave the
   preview origin, and the verifier never prints it.

### Public release

`./deploy.sh` from a clean `main` that is pushed: it runs `build:hosted:release` (the lock and
catalog check, the build and its output checks), uploads
`webui/dist-hosted` to the `drowse-web` Pages project with Wrangler, and verifies the live site
anonymously with `verify:hosted:deployment --channel release --revision HEAD`. `--dry-run` stops
before the upload.

The post-deploy verifier accepts only an HTTPS origin. Preview and candidate
checks require Access service credentials and prove that the shell's entry
routes and bootstrap assets deny unauthenticated requests. Candidates must have
release metadata, an independently supplied source revision, and noindex.
Public release checks forbid Access credentials and noindex. `--revision` is an
optional spot check, not a release prerequisite. Every mode checks `/`, `/app`,
the complete deployed COOP/COEP/CORP/CSP/Permissions-Policy set,
indexing policy, the exact required PWA icon set, asset MIME and cache headers,
route rendering, `crossOriginIsolated`, service-worker readiness, and a
never-before-fetched offline `/app` URL. A successful local build does not
substitute for this check.
