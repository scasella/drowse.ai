# Architecture

How the site is put together, how concepts are fitted, how a steering expression reaches a
forward pass, and how hidden states become readings. [README.md](README.md) describes what
Drowse does, [browser-runtime/README.md](browser-runtime/README.md) the model and pack files
and their release, and `crates/drowse-core/DESIGN.md` how the core came to be shaped as it is.

"Native", here and in the code's comments, is the retired Python edition (6.2.1), whose
behaviour the browser runtime follows. `tests/fixtures/` holds what it computed.

## 1. System in one page

One worker owns one loaded model. The dashboard, the pages' tools for browser agents and the
fitting code all reach it through the `RuntimeClient` contract
(`webui/src/lib/runtime/contracts.ts`), and it drives two planes over one forward:

- the **steering plane** resolves an expression's atoms (`browserCorePack.ts`), composes them
  in drowse-core into one `Program`, and hands melatonin that program as hooks;
- the **read plane** (`browserInstrumentRuntime.ts`) plans what each forward has to read back,
  reads it through four families (geometry, lens, SAE, units), and writes one measurement
  record per token.

They meet at **gates**: a term may depend on a reading, so the reads planned for one forward
are exactly the ones the next steered forward needs.

| Part | Where | Owns |
|---|---|---|
| Dashboard | `webui/src/{App.svelte,lib,panels,drawers}` | The Simple and Technical views, chips, stores, the light; no model code |
| Hosted shell | `webui/hosted`, `webui/src/hosted/ui` | Landing, model picker, storage, downloads, pages |
| Runtime | `webui/src/hosted/runtime` | The worker, sessions, loom, packs, instruments |
| Engine host | `webui/src/hosted/runtime/melatonin` | Loading, decode, sampling, steering and reads on melatonin |
| Browser research | `webui/src/hosted/runtime/melatonin/` | Verification, X-Ray, witness capture and replay, the probe compiler, reflexes and cross-model transfer (§10) |
| Witness checks | `webui/src/lib/witness/` | Shared metric reductions and the Zero-DL Offline Witness Verifier |
| Units | `webui/src/hosted/runtime/units` | Unit reads, anatomy and activity |
| Fitting | `webui/src/hosted/fitting` | Capture spool, the fitting worker, archives |
| drowse-core | `crates/drowse-core` | Grammar, composition, programs, reads, prompts, fit math |
| Engine | `@stdlogits/melatonin` | WebGPU kernels, hooks, tokenizer |

## 2. Hosted build

The app is one Vite build of `webui/` into `webui/dist-hosted`. The dashboard reaches the
runtime only through `webui/src/lib/runtime/client.ts`, so tests and the fixture backend can
stand in for a loaded model; the few panels that belong to the hosted shell come in through the
`@runtime-*` aliases (`webui/runtime-seams.ts`). `HostedController` owns compatibility, catalog,
download, storage and the model's life cycle. The runtime runs in a dedicated worker, and
fitting in another with drowse-core's WebAssembly, so large tensors never cross the UI thread.

`DROWSE_BASE_PATH` defaults to `/`. `webui/scripts/base-path.mjs` normalizes it for Vite
and the generated pages. `webui/src/hosted/basePath.ts` uses Vite's `BASE_URL` to add
the prefix to links and assets (`withBase`) and remove it for routing (`stripBase`).
The [GitHub Pages workflow](.github/workflows/pages.yml) builds under `/drowse.ai/`.
It serves `app.html` at the app route and ships an empty `.nojekyll`. Cloudflare's
`_redirects` rewrites `/app` and `/app/` to `/app-shell`. Both HTML files contain the
same shell, precached once under `app` relative to the worker scope.

One service worker handles offline use and cross-origin isolation. Under `webui/`,
`vite.hosted.config.ts` configures the worker to import `public-hosted/coi-sw-hook.js`
before Workbox registers its routes. The hook wraps
`respondWith` for in-scope navigations, documents and workers outside `social/`, setting
COOP `same-origin` and COEP `require-corp` on cached and network responses. A final
`NetworkOnly` route covers matching requests that missed the other routes.

On a secure, non-isolated page, `enableIsolation()` in `webui/src/hosted/runtime/serviceWorker.ts`
registers `sw.js` at the base path. It waits up to 30 seconds for control during a cold
precache, skipping the wait if Shift-Reload bypassed an already active worker. Once
controlled, a still non-isolated tab reloads at most once (`drowse:coi-reloaded` in
`sessionStorage`). The Pages build sets `VITE_DROWSE_ALLOW_NON_ISOLATED=1` to make
missing isolation advisory. The secure context and WebGPU checks still apply.

`webui/scripts/check-hosted-build.mjs` enforces a precache **< 2.235 MiB**, entry
**< 10 KiB**, `LandingRoot` **< 50 KiB** and `browser.worker` **< 560 KiB** excluding
the serialized catalog. The engine chunk is capped at 8 MiB inclusive. The verifier
stays in the precache. Offline setup uses `runtime-assets.json` for on-demand assets
including `melatoninBackend`, `drowse-melatonin` and both runtime Wasm files.

Hosted authoring covers manifolds, templates and probe compilation (§10).
SAE training and lens fitting are
release work (`browser-runtime/README.md`): the app neither imports them nor has a message for
them. It downloads, checks and activates packs built ahead of time.

The runtime lock is `verified`, with pinned runtime artifacts. The model catalog ships inside
the app (`browser-runtime/catalog.json`, imported at build time), so the deploy is its trust
root. The deterministic fixture backend is for tests and local UI work. Release checks reject an
unverified lock, an empty catalog or one the lock does not describe, and incompatible artifact
closures. They do not certify numerical accuracy across every model, device or prompt;
model-specific checks are separate (`browser-runtime/README.md`, "Checking a model"). No
hosted path may substitute cloud or CPU inference when WebGPU, the pinned engine, verified
artifacts or a compatible device is missing.

The model runs on melatonin, which the worker imports lazily with the first model load. Drowse
checks each model's files against the bundled catalog and the runtime lock (the layout
`webui/src/lib/runtime/modelFiles.ts` names: an f16 safetensors checkpoint or a q4f32_1
MLC-format repository, its tokenizer and configuration, their digests and sizes) before
melatonin reads those verified OPFS `File` objects; it cannot fill a second persistent cache or
request an unknown URL. A lost device or an uncaptured out-of-memory error reaches the worker
through melatonin's `onDeviceLost`/`onOutOfMemory`, which reloads on a fresh device or records
the memory refusal. Release builds require the exact engine the lock pins (melatonin's version
and wasm digest, drowse-core's) and immutable production artifacts: files come only from
Hugging Face (and the CDN it redirects to) at the catalog's revisions, and each is checked
against its catalog digest. A download gets over a line that drops and a host that is busy by
itself: it waits as long as the host asks, otherwise 1 to 16 seconds, and goes on at the byte it
had reached. It stops and says so after five setbacks in a row without a byte in between.

A page can be older or newer than the files behind its address: for some seconds after a deploy the
edge serves both releases mixed, and a tab can stay open over one. `theme-init.js` and
`hosted/runtime/chunkRecovery.ts` then ask again, a few times and with longer pauses, and load the
page anew when the release has settled.

`/daughter` is the one page outside that rule. Daughter is a character-level model of
639 thousand numbers, small enough that the CPU writes a character in under a tenth of
a millisecond, and melatonin has no kernels for its architecture (heads with a learned
decay, neurons without gates, a head that copies). So the page
(`webui/src/hosted/daughter`) has its own engine, in WebAssembly and in a worker. It is
not a fallback: it never loads a Drowse model or stands in for one, and it shares
neither the runtime, the worker protocol nor the artifact store. Its weights and the
small translators between its Chinese and English are hashed assets of the build, fetched
when the page is opened; the translators run on the CPU as well. A larger translator is
optional and does need WebGPU: Hy-MT2-1.8B, which a visitor can ask for in the page's
settings. It runs on melatonin in a worker of its own, from one pinned file whose size
and SHA-256 are checked, kept in an OPFS folder of its own (`daughter/`).
`webui/scripts/daughter/README.md` says where each file comes from.

## 3. Artifacts

**The manifold is the one steering artifact.** It is labelled nodes, a domain or discovered
layout, and a fit at selected residual layers for one model. Each fitted layer is **flat** (a
neutral-anchored affine frame with per-layer node coordinates) or **curved** (the same frame
plus an `r³` polyharmonic RBF surface through the node centroids and, for raw fits, a tube
thickness σ(z)). A 2-node flat fit is the two-pole steering vector and a 1-node flat fit a ray
from the neutral mean. The fit mode is `authored` (curved, exact at nodes), a discover mode
(`pca` flat, `spectral` curved, `auto` choosing flat, curved or periodic per model) or `baked`
(a precomputed direction).

**Templates.** Some categories are referred to rather than embodied (weekdays, months), so
having the model answer in character does not apply. A template is a slot token, candidate
values and contexts whose final assistant turn carries the slot. Scoring one reads the
restricted-choice distribution over the values from the raw model distribution, optionally
under steering: did steering shift the distribution, not just the argmax? A template can also
supply one node corpus per value.

**Packs.** What a model reads with comes as packs bound to its identity: `core` (required: the
neutral whitener, unit statistics and the bundled concepts' fits), `jlens` (the R lens),
`slens` (the S lens), `units` and `sae`. The R lens holds output Jacobians
`J_l = E[∂h_final/∂h_l]`, read through the unembedding: what a vector will make the model say.
The S lens holds input Jacobians `K_l = E[∂h_l/∂e]`, read against the input embedding: what the
stream has read. Each has an `out` and a `mid` (post-attention) site.

A model's packs lie in its own Hugging Face repository beside its weights. The model opens as soon
as its weights and core pack are there. The packs its neurons need, for the MLP and for attention,
come down by themselves after that, and every view that needs them says what percent has arrived
(`ReadingData.svelte`).

**The loom** (`browserLoom.ts`) is the conversation graph: per node the recipe, raw token ids,
token rows with their measurements, the reply's settled aggregate and the annotations.
Provenance is whether a node has a recipe: one with a recipe was generated (in either seat,
since the model can speak the user's), and one without was written by hand. Rendering,
transcripts and prompt capture key on that, not on the role.

## 4. Identity and persistence

Everything model-bound names `modelIdentitySha256`, the digest of the runtime lock's model
identity (weights, tokenizer, template, wire format, shape). It does not cover the engine, so
packs, context profiles and saved sessions outlive an engine release; device load records bind
both. A fitted manifold is reused only when what was authored (labels, corpora, roles,
coordinates, hyperparameters, the resolved template), its capture identity, its model and the
fit policy all match.

The capture identity is drowse-core's (`capture.rs`, version 4): a digest of the rendered rows'
token ids and pool positions in the fit's node partition, bound to the model identity.
Rendering must therefore stay deterministic. A version-3 fit, the browser's own form before
that, is checked in that form and stays current.

Readers require the fields they use and ignore the rest, so dropping a field never strands a
file. The content store (`contentStore.ts`) keeps downloaded files by digest, each partial until
it is complete and verified, and counts who uses it, so a download can resume and a shared file
goes with its last user.

## 5. Extraction and fitting

**Corpora.** The model answers 48 shared baseline prompts in character, the concept riding a
system prompt and a swapped assistant label. Capture pools those answers with the ordinary
assistant label back in place, so the persona exists only while generating and its signal rides
the text (an explicit `:role-<name>` is kept at capture and again when steering, so the two
baselines match). The neutral corpus answers the same prompts with no persona. One length
directive leads the system prompt at all four sites: prompt topic and directive are common to
both and cancel in `node − neutral`.

**Capture.** Rows pool at the last content token before the chat template's trailer, where a
reply's aggregate reads pool too. `activationCapture.ts` renders them through drowse-core's
prompt renderer, the one generation uses, and spools the residuals to local storage.

**The metric.** In real models a few massive-activation channels dominate the Euclidean norm, so
every activation-space quantity uses the neutral covariance Σ. The whitener keeps the centred
neutral rows `Z (N, D)` and a ridge λ, and applies `Σ⁻¹v = (v − Zᵀ(NλI + ZZᵀ)⁻¹Zv)/λ` in O(ND),
never forming a D×D matrix; a core pack stores its low-rank factors.

**Vectors and covectors.** A write is a vector `w` added to the residual; a read is a covector
`u` that scores a residual by `u·(h − mean)`. In the Mahalanobis metric they differ: the
unit-cost write (`wᵀΣ⁻¹w = 1`) that most raises a reading `u` is `w ∝ Σu`. For two poles with
mean displacement δ the best linear read is the LDA covector `Σ⁻¹δ`, and its raised write is
`Σ·Σ⁻¹δ = δ`, the difference of means.

**The fit.** Let `X` be the `(K, D)` node centroids centred on their own mean (centring on
neutral would add the neutral offset as a spurious axis). Eigenvectors `a_r` of the whitened
Gram `G = XΣ⁻¹Xᵀ` (eigenvalues `μ_r`) rank axes by whitened between-node variance, the Fisher
objective, so rogue channels do not choose them. Then

- `basis_r = Xᵀa_r/√μ_r` are the write rows: combinations of node displacements,
  Mahalanobis-orthonormal (`basis Σ⁻¹ basisᵀ = I`);
- `read_r = Σ⁻¹basis_r` are their dual covectors (`read·basisᵀ = I`);
- `mean = (ν·readᵀ)·basis`, the neutral mean ν projected into the span, so coordinate 0 is
  neutral.

`P = basisᵀ·read` is the Mahalanobis-orthogonal projector onto the span, and:

- **a 2-node push is difference-of-means**: the frame writes along δ;
- **a full `!` ablation is LEACE**: `h − P(h − mean)`, at rank 1
  `h − ((h − ν)·Σ⁻¹d / dᵀΣ⁻¹d)·d`;
- **a probe reads the LDA score**: a coordinate is `(h − mean)·readᵀ`;
- reduced coordinates are whitened, so every reduced norm (the foot solve, the σ tube, the
  share) is a Mahalanobis norm.

Objects that arrive as reads stay reads. A lens token atom `u` (`W_U[v]·J_l`, or an S
footprint) steers along its raised vector `Σu`, whose fold reads with `Σ⁻¹Σu = u`, so
`!jlens/x` zeroes exactly that token's reading. Hence the rule: never write along a read row or
read with a write row.

A push toward a `jlens/` word is held against the average word `c`, the mean of 1,024 unembedding rows spread
over the vocabulary, taken through the same Jacobian. The write is `Σu − (c·Σu / c·Σc) Σc`, which
leaves the average word's reading where it was. Without this a push toward any word also pushes
toward whatever all words share, and that raises to the greetings the neutral replies have in
common. `!jlens/x`, a word that is projected away and an S footprint are taken as they are.

**Discovering geometry.** Discover modes average every fit layer's whitened, node-centred
`(K, K)` Gram into a consensus. Whitening puts layers in common units, so the average is
signal-weighted, and a layer where the nodes do not separate drops out on its own. PCA
coordinates are its leading eigenvectors, spectral ones Laplacian eigenmaps; `auto` decides flat
or curved by GCV and proposes periodic axes from H1 persistence. Discovered curved surfaces are
smoothed against centroid noise; authored ones interpolate exactly, so a node is an exact
steering target.

Each fit stores a per-layer `share`, the node spread in the Mahalanobis metric, which steering
uses as its budget across layers. Discriminative layer selection (Dang & Ngo 2026) keeps a flat
axis at a layer only when the nodes' readings relative to neutral fall on both sides of zero:
same-side layers encode intensity, not polarity.

All of this runs in drowse-core (`crates/drowse-core/src/fit`, `fit_geometry`), in f64 with
results stored as f32, and comes out the same to the bit natively and in WebAssembly. The
browser does the capture, pools each node's centroid, hands the worker one geometry job, and
streams a curved raw fit's rows through the core's covariance accumulator for σ(z).

## 6. The steering language

Every surface parses through drowse-core's `grammar::parse_expr`, whose module documentation
is the grammar, and `format_expr` round-trips it, so a saved recipe replays. The dashboard holds
steering as chips over the parsed terms and never reads expression text itself.

| Form | What it does |
|---|---|
| `α x` | Push along a concept, an extracted vector or an atom |
| `α a~b`, `α a\|b` | Keep, or remove, the component of `a` along `b` (Mahalanobis), then push |
| `α !x` | LEACE toward neutral, `h' = h − α((h − μ)·Σ⁻¹d / d·Σ⁻¹d)·d`; bare `!x` is α = 1 |
| `α L8/n344` | Push along the neuron's write at its layer; a negative α along its other sign's |
| `α !L8/n344`, `α !L20/Q17` | Blend the unit's activation toward its neutral mean, `(1 − α)·x + α·mean` |
| `along[,onto] m%pos` | Move on a manifold toward a node or coordinates |

- An omitted coefficient is 0.5, or 1 after `!`. A sign applies to every value of a comma run.
- `a-b` is one name (stored as `a_b`); write `a - b` to subtract. Names are ASCII letters, digits
  and `_`. An error carries the failing column.
- A layer clause follows the whole selector and precedes `@`. It is part of the term's identity:
  one selector under two clauses is two terms, and equal clauses merge.
- Repeated terms with equal triggers add up; the same term under two triggers is an error.
- `!` takes no `~`, `|` or `%`; `%` takes no `~` or `|`; a unit takes none of them and no layer
  clause. The grammar also names `MLP` experts, which no hosted model has; the browser refuses
  them (422), and a unit of a kind the model's layer has none of.
- A bare name resolves through one ladder (`selectors.rs`): a node label, then a two-node
  concept, then a plain key. A tie is an error, never a guess.

## 7. Composition and injection

An expression resolves completely before anything runs, so an unknown name fails before any
state changes. drowse-core's `Composer` then groups terms by trigger. Within a group, vectors
and `~`/`|` results fold to rank-1 frames, ablations contribute collapse axes and affine `%`
terms their basis and target, and all of them become one affine subspace per layer
(`compose::synth`), so terms on one layer superpose rather than collide. Orthonormalization runs
on (write, read) pairs in the Mahalanobis metric, pushes first, and the leftover ablation
operator is diagonalized, so partial, repeated, negative and non-orthogonal ablations get exact
coefficients per axis. Each curved `%` term stays its own term; two curved spans may share a
layer only when Mahalanobis-orthogonal, and the affine span is orthogonalized against them.

The result is one backend-neutral `Program`: controls, per-layer residual writes (curved, then
affine), unit writes, and one foot slot per curved write. `Program.toMelatoninWire` turns it into
melatonin's hook program (`melatonin-hook-program-v1`), and the core's f64 `reference` runs it
too, to check executors.

**The kernel.** It splits `h = mean + H_m + H_n + H_o` (the surface foot, the off-surface
in-subspace residual, the off-subspace residual), reading with `read` and writing with `basis`:

- **along** translates the foot by a fixed `along·(target − origin)`. A fixed offset keeps each
  token's spread within the subspace; moving each foot onto the target would erase it and
  collapse into loops at strong push. On a curved surface `H_n` is carried to the new tangent
  frame by a norm-preserving rotation.
- **onto** shrinks `H_n` toward the surface, or toward the tube σ(z), so `onto = 1` lands on the
  typical set rather than the zero-thickness wire. It does nothing on flat terms.
- **`H_o = (I − P)(h − mean)` is kept as it is.** It holds every Mahalanobis-orthogonal
  neighbour's span, which is why a vector and several orthogonal manifolds compose without
  cross-talk.

A flat frame is an analytic slide. Only curved terms solve for a foot per token, with a warm
start and a `3·‖h‖` cap against extrapolation off the domain.

**Gains.** Two decisions make one coefficient scale mean the same across very different fits.
Each push target is a whitened unit direction, with the share holding the whitened displacement,
since a tight pole and a far persona centroid sit orders of magnitude apart in distance from
neutral. And per-layer shares are normalized to sum to the number of layers the group acts on, so
a 1-layer or 30-layer fit lands in one range. The constants are in `compose/lower.rs`: affine
`eff_along_L = share_L · SUBSPACE_GAIN` (8), with α ≈ 0.5 expressive and 1.0 strong; curved
`eff_along_L = along · share_L · MANIFOLD_ALONG_GAIN` (2), where `eff_along = 1` lands on the
node. An ablation's coefficient is divided by `eff_along`, so its strength is exactly the user's.

**Triggers and gates.** The host tells the program what every forward is (phase, whether it ends
the prompt, thinking state, generation step, the latest gate readings), and the controls are
evaluated once into a frame saying where each write fires. Generated position 0 is the prompt's
last position, which samples the first token, so `@first:N` steers exactly N generated tokens. A
gate names a probe and a channel. Gates lag one forward: readings after forward `t` steer forward
`t + 1`, and the prefill sees none. `@response` includes thinking tokens; only a bare `@after` is
response-only.

## 8. The read plane

**Four families.** Geometry reads every probe, a fitted manifold, in the whitened metric; lens,
SAE and unit probes are one strength each, in their own unit. Live reads, aggregates and replays
use one scorer, so they compare directly. The algebra is drowse-core's `reads`: gate keys and
which family produces which channel, the geometry probe's host read, the unit taps' scales, the
lens family's depth weights.

**The lenses.** The R readout is `softmax(W_U · norm(J_l h))` per layer; the S read pulls a
residual back, `K_lᵀ(h − μ_l)`, and scores it against the input embedding. An S read of a
**residual** centres on the neutral mean at its site, since the stream's common component would
swamp the position's own tokens, while a **direction** (a steering vector, a unit's write) is
read as given. Whether what is read is a vector or a covector also decides which matrix a layer
is read through: a pack carries one per input, ready to multiply, under core's readout law
(`browser-runtime/README.md`, "Lens, units and core packs"). `units/lensReads.ts` weighs the two
lenses by depth: S alone up to 15% of the way through the model, R alone from 35%, and both in
between.

**Planning.** A generation's consumers fold into one demand (layers, tail depth, gate keys). One
step id per forward reaches the capture, the gates and the token record, so no forward is scored
twice. The live lens and SAE read rows melatonin already holds (`residentReadouts.ts` keeps the
active lens's `out` matrices and the SAE's encoder on the device), and a unit probe is a tap on
the last position.

**One record.** `measurementRows.ts` builds one versioned record for token frames, final
aggregates, saved rows and replays: per-family readings, a discovery readout, a binding that
keeps an old row interpretable after the active source changes, and derived `scores` for
consumers across families. Saved chats keep projections; the rest is replayed on demand.

**Replay.** A token's full view is recomputed, not stored: the runtime rebuilds the node's render
and runs the forward as generation ran it, under the recorded steering or without it, so one
token reads the same in every family. Token **anatomy** (one token at every layer through both
lenses, with the units that pushed its logit most) and unit **activity** (every neuron and head
across a turn) add taps where the model's parts meet the residual; drowse-core's replay reducers
(`replay.rs`, WGSL) reduce activity on the device.

**Attention's neurons.** A head's queries, keys and output can each be turned any way without
changing what it computes, so a softmax head has no neurons of its own. A layer with a gate on its
output has output neurons (`ov`), and a Gated DeltaNet layer also has one per key channel (`qk`).
Sprout puts a learned map between the queries and the keys of every layer (`LayerSpec.mapped`), and
then each channel of either is a neuron by itself (`q`, `k`); `ModelArchitectureJSON` counts them.
Everywhere else an `attention` pack brings neurons that were fitted (`browser-runtime/attention`),
and the interface shows those in gold and calls them synthetic. They are read over a finished reply
(`units/attention.ts`); a probe or a gate on one is refused.

**Circuits.** `units/circuit.ts` takes a box of the lens apart: the word a layer's state would say
at one position. The box reads the word's logit as `u · J h`, and `u` is its unembedding less the
mean over the vocabulary. What a layer holds is the token's embedding and everything the layers up
to it added, so the word's lead over an average one is exactly the sum of what each gave along
`g = Jᵀ u`: a neuron what it wrote, attention what it brought, word by word and channel by channel.
What a neuron fired with is split the same way over what stood before it. Norms, open gates, where
a head looked and how a router mixed the earlier layers are held as they were. A node's flow is the
part of the logit that goes through it. The box is taken apart first, then the nodes with the most
flow, up to six steps back. `Circuits.svelte` in the Simple view shows a whole answer this way, and
a box of the Technical view's lens grid opens its own (`rooms/lens/Traces.svelte`). A word's menu,
the reading of a word and an answer's menu lead there through `openCircuit` (`stores/mode.svelte.ts`).

## 9. The picture

The dashboard draws the model and its readings with one light engine (`webui/src/lib/river`).

**Courses.** What is drawn is a list of courses, and a course is a line with a width and a number of
lights (`Course` in `engine.ts`). The lights of the model's own course are its units, laid out from the
first layer to the last; one light stands for several where there are more than a device can draw. Every other
course is a share of something (a word's probability, what a neuron gave) and is as wide as that share
from one end to the other. The graphics card works out each light's place from the courses once a frame,
so a change of the picture is a new list of courses and the lights go over to it from where they are.

**Scenes.** A page has one canvas for the model's river (`Stage` in `stage.svelte.ts`). A view opens a
scene in an element of its own and lays its courses there, in that element's pixels; the canvas moves
into the scene that was opened last, and the one before keeps a still picture while it fades. A canvas
that is moved or grown has to have its courses laid again (`shift`), since their places are told from
its corner. `given.ts` takes over lights that something else has drawn, such as the homepage's sea.

**What stands in the light.** A field one writes in is a pane of glass that the picture behind it draws
(`panes.ts`). Its style sheet gives up its own background while `data-lit` is on it, and its light starts
from nothing at that moment. An element with `data-catch` is lit along its rim from the side the light is
on, in its color and strength: the engine reads a small copy of the picture back a few times a second and
`shed.ts` adds up what reaches each part of the rim. How much that is depends on the light's strength, its
distance and the angle at which it meets the rim. A light that comes, goes or changes its color crosses
over by time, and a window that changes its size moves edge and light in the same frame. `drowse.css`
draws the result (`data-shed`). Its custom property must be inherited: WebKit never updates a `::after`
that takes a registered property which isn't.

**Units.** A unit has one shape everywhere: a dot for an MLP neuron, a rounded square for an output
neuron, a square on its corner for a QK neuron, whose upper half is the key and lower half the query. Its
color is its layer's place in the ramp, or gold where it was fitted (`isFitted` in `units.ts`). Gold
stands for whatever was trained or fitted to describe the model from outside: fitted attention neurons and
the features of sparse autoencoders, with their streams, dials and bars. The
river draws it with `MARK` in `shaders.ts`; `UnitMark.svelte` draws it in text from the pictures in
`lib/ui/marks`, which `webui/scripts/make-marks.mjs` cuts by the same law. A change to one is a change to
both.

**The field.** The Neurons room is a chart (`simple/field.ts`, `NeuronField.svelte`): a column for each
layer and in it a light for every neuron in the order of its number, as bright as the neuron fired in the
last answer. A layer that is pressed spreads over the whole field, down to one light for one neuron.
Attention neurons have fields of their own. `simple/steps.ts` lays the Layers view of a word: a lane for
each word the model leaned toward, in the order they came up.

**Brightness.** Settings has one number for all light, 20 to 100 percent. The engine and `shed.ts` both
multiply by it, so a picture and the edges it lights stay in proportion.

**Plain lines.** Settings offers Immersive and Minimal (`look.svelte.ts`). In Minimal, and where there is
no WebGL 2, `plain.ts` draws the same courses as solid bands. A view lays its courses the same way for
both and asks `look.plain` only about what stands around them.

**Rest.** The engine draws up to 60 pictures a second while something is on its way, fewer otherwise, and
stops 75 seconds after the last touch, on a hidden page and for someone who asked for less motion. A
device that can't keep up gets fewer lights and fewer pixels (`GRADES`).

**The loom and the circuits** have a ground of their own that is larger than the window. `loom/delta.ts`
and `simple/circuitMap.ts` place everything on it without a component or a store, so that both are tested
by themselves; `loom/camera.ts` turns one position and zoom into the CSS transform for the text and the
matrix for the streams.

## 10. Browser research suite & local-server boundary

The dashboard calls the `verify`, `witness`, `compiler` and `platonic` services through
`RuntimeClient`. Their model work runs in `webui/src/hosted/runtime/melatonin/`.
`researchCapture.ts` reads residuals at selected positions and layers, and
`researchMath.ts` supplies the matrix, ranking and sampling routines.

- **Phase 1 · Verification.** `browserVerify.ts` sweeps steering strength, comparing
  predictions on the same token IDs in separate KV sessions. It tests a direction
  against matched random directions and scores counterbalanced template panels
  (Crossed S4 and Multi-Foil). The panels and steering programs feed the witness.
- **Phase 2 · Model X-Ray and Witness.** `browserXray.ts` records a receipt per
  diagnostic in the seven-point scan. `browserWitness.ts` seals a captured experiment
  or the active Loom path, binds an audit ticket to the snapshot and can sign a detached
  verdict. Live GPU replay requires the same loaded-model fingerprint and compares
  new receipts with the originals. X-Ray can replay from an uploaded bundle. Custom
  generations need saved plans, and other protocols need the original session's request.
- **Phase 5 · Probe compiler and reflexes.** `browserCompiler.ts` distills a geometry
  probe into a text scanner and a rule over whitened coordinates. It reports held-out
  agreement and emits JavaScript and Python scanners (`scanner.py` supplies the Python
  source). `browserReflex.ts` backfills Loom readings, measures divergence between
  token confidence and probe scores, and evaluates per-reply rules. `melatoninGeneration.ts`
  applies them during decode to stop, pulse the temperature or branch on doubt.
- **Phase 6 · Platonic and circuit transfer.** `browserPlatonic.ts` exports projections
  on shared prompts (defaults in `anchorPrompts.json`). In `webui/src/hosted/artifacts/`,
  `builder.ts` writes `.drowse` v2 when anchors are present and `drowseArchive.ts` validates
  and decodes them. Transfer aligns layers by relative depth, fits on training prompts
  and scores held-out correlation against controls. It returns a report without installing
  a variant. Circuit transfer matches heads and OV neurons by depth and response profile,
  then tests joint ablation against random circuits on separate contrasts.

### Compare in the browser

Three tools informed the workflow. [Arena](https://arena.ai/how-it-works)
reveals identities after a blind vote.
[Neuronpedia](https://docs.neuronpedia.org/circuit-tracing/steer-graphs)
lets a reader adjust a feature and see how the output changes.
[Promptfoo](https://www.promptfoo.dev/docs/configuration/outputs/) supports
side-by-side comparisons and export. Compare connects these steps for one
model. A private choice leads to the exact token probabilities, a layer
intervention and a reusable setup.

`verify.compare` and `verify.calibrate` are model requests. Admission reserves the
GPU before a request enters the worker queue. `cancel_study` addresses the
specific request ID, including a request that has not started yet. The client
waits for completion or cleanup. No study appends to the Loom, changes its
system prompt or reuses its KV prefix. The room keeps results in memory until
the model closes or another run replaces them. The user can explicitly apply a
recipe to the workbench.

`browserCompare.ts` uses normal melatonin sampling and a private session per
generation. Each distinct answer is replayed under every condition with the same
answer prefix. The full next-token distributions give the rank, probability,
entropy and KL relative to the original model. Only reduced rows cross the worker
boundary. A depth trace replays just the steered answer, masking the specified
writes in `PreparedSteering` while retaining reads and the other controls.
Stateful programs step one token at a time.

`browserCalibrate.ts` preflights both sets for duplicate rendered prompts and
ambiguous answer prefixes. `scoreSequences` adds the log probabilities of each
opening. The probability reported for the preferred opening is normalized over
that pair. Only tuning scores enter selection. The tie breakers are absolute
strength, number of layers, mean gain and input order. Only the chosen recipe
reaches the held-out check, alongside the original and any written instruction.

`scripts/compare-viewer.mjs` builds the same result panels into a standalone
HTML export and the public `/compare/` example. The model, browser stores and
runtime client stay outside that bundle. The example opens saved JSON on the
device. `readReport.ts` checks the columns, indices and dimensions that the
viewer consumes. These documents record results without a witness attestation.
The live room’s **Open setup** ignores measurements and only loads validated
inputs. Neither action launches inference.

### Witness files and offline verification

The browser exports `<digest>.drowse-witness.json`, a JSON object with `bundle_sha256`
and a `files` map of names to strings. It contains `manifest.json`, `program.json`,
`receipts.jsonl`, `split_lockbox.json`, `claims.json` and any additional programs.
The local server's ZIP bundles require its own tooling. In `webui/src/lib/witness/`,
`OfflineVerifier.svelte` accepts JSON files up to 128 MiB. `verifyWitnessBundle.ts`
checks the digest, inventory, split isolation and claims using the same `metrics.ts`
reductions as the live runs. This checks the recorded evidence without downloading
weights. Only live replay runs the model again.

### WebGPU browser vs. local Python server

`webui/src/hosted/ui/LocalServerCapabilitiesNote.svelte` directs users to run
`drowse serve` from [scasella/drowse](https://github.com/scasella/drowse) for the
server-only phases. That companion fork is separate from the retired 6.2.1 reference.

| Research area | WebGPU browser | Requires the local Python server |
|---|---|---|
| Verification and evidence | Phases 1–2 · verification, X-Ray, JSON witnesses and GPU replay | ZIP witness tooling |
| Adapters | — | Phase 3 · Adapter Lab, PEFT LoRA overlays, exact QR-SVD audits of ΔW, nullspace leakage checks, collision repair and Lens token shading |
| Memory and state surgery | — | Phase 4 · pre-RoPE K/V transplant (PyTorch and MLX), KV×Recurrence and experimental `RegisterSidecar` (PyTorch) |
| Probes and transfer | Phases 5–6 · compiler, reflexes, portable anchors and circuit transfer | — |
| Native backends | — | Phase 7 · Apple Silicon MLX on Metal and experimental PyTorch substrates |

## 11. Known boundaries

- Token anatomy needs a lens pack and the core pack's neutral statistics; unit activity, probes and
  steering need only the core pack. A core pack without those statistics refuses every unit call
  (`UnsupportedBlockError`, 422).
- Experts parse and are refused everywhere. Neurons of the queries and keys and fitted ones are read
  over a finished reply and can be silenced; only an output neuron can be pushed.
- Unit readings are relative to typical firing on Drowse's neutral statements, a small sample.
- Off its surface (relative residual near 1) a curved probe's coordinates name the nearest
  surface point of a state that is not near any, and that point turns on small differences in the
  state. The reading's `residual` says when, and the dashboard fades such coordinates.
- `auto` can resolve flat on one model and curved on another, where a negative `%` coefficient
  is refused.
- The neutral corpus is the model's default answers, which is one pole of some axes. Layer
  selection keeps few layers there, and a push toward that pole can point the wrong way. Three
  such axes became one-node concepts (`deceptive`, `refusing`, `manipulative`);
  `religious.secular` is open.
- Equal strength is not equal coherence: whitened-unit targets unify how hard a push is, not how
  far a concept can be pushed before the text breaks. `webui/src/lib/simple/strengths.ts` therefore
  holds what each model was measured to stand, trait by trait and for words. A model without a
  measurement takes the lowest values of the others.

## 12. Change map

Change the narrowest owner first:

- **Verification and Witness** — `browserVerify.ts`, `browserXray.ts` and `browserWitness.ts`
  in §10. Change shared reductions in `webui/src/lib/witness/metrics.ts` and check live and offline results together.
- **Probe compiler and reflexes** — `browserCompiler.ts` and `scanner.py` for scanner output,
  `browserReflex.ts` and `melatoninGeneration.ts` for token decisions.
- **Platonic and circuit transfer** — `browserPlatonic.ts` and `anchorPrompts.json`, then
  `webui/src/hosted/artifacts/{builder,drowseArchive}.ts` for the archive format.
- **Base path and Pages isolation (COI)** — under `webui/`, start with `scripts/base-path.mjs`,
  `src/hosted/basePath.ts` and `scripts/site-publication.mjs` for routing, `vite.hosted.config.ts`,
  `public-hosted/coi-sw-hook.js` and `src/hosted/runtime/serviceWorker.ts` for isolation.
  Check `.github/workflows/pages.yml` and both release builds.
- **Steering syntax**: `crates/drowse-core/src/grammar` and its tests, then the composer, then
  the chips and the docs. Rebuild the core's `dist/`.
- **Fit math**: `crates/drowse-core/src/fit` and its hash fixtures. A change to fitted results
  bumps the fit policy version.
- **What a program does**: `compose`/`program.rs`, the f64 `reference`, the melatonin emitter,
  then `webui/src/hosted/runtime/melatonin/steering.ts`.
- **A read channel or family**: drowse-core's `reads`, the family in the runtime, the
  measurement record, the contract's types, the dashboard.
- **A model**: melatonin's architecture first, then the lock, its packs and the catalog
  (`browser-runtime/README.md`).
- **How something is drawn**: the courses its view lays, then the engine. Look at it in light and in
  plain lines, on a phone, and while it changes.
- **What Back undoes**: `webui/src/lib/viewSteps.ts` says which changes of the view are steps,
  `lib/stores/viewHistory.svelte.ts` puts a step's view up again. A new panel or view of the
  Simple view needs its part of `Stand`, or Back passes it by.
- **A sampling field**: recipes save every field, so a new one changes saved chats and the
  runtime contract.
