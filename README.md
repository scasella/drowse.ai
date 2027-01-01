# drowse.ai

[![CI](https://github.com/stdlogits/drowse.ai/actions/workflows/ci.yml/badge.svg)](https://github.com/stdlogits/drowse.ai/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)

The source of [drowse.ai](https://drowse.ai), a workbench for looking inside
language models and steering them. It runs in the browser: open a model, talk to
it, read every token through probes, sparse features and two lenses, steer it
with concepts, words, features or single neurons, and compare how the reply
changes.

Inference, steering and measurement run on your device through WebGPU. There is
no inference server, and prompts, conversations and fitted artifacts stay in the
browser. [Open Drowse](https://drowse.ai/app). How a model works, and what can be
read in one, is told on [standardlogits.com](https://standardlogits.com).

Everything the site needs is in this repository: the dashboard, the browser
runtime, drowse-core (the Rust crate that parses, composes and fits steering) and
the tools that build the model and instrument packs. Models run on
[melatonin](https://github.com/stdlogits/melatonin), and lenses are fitted with
[core](https://github.com/stdlogits/core).

## [Try Drowse Compare](https://scasella.github.io/drowse.ai/compare/)

Choose one of three answers before you see how Gemma wrote them. The
[recorded example](https://scasella.github.io/drowse.ai/compare/) works without
WebGPU, an account or model weights. **Open report** reads a Compare JSON file
from this device. It checks the file’s structure but cannot verify who made it.

For your own prompts, choose **Try on my GPU** and open a model in a WebGPU
browser. The picker shows the download size. You can skip the extra neuron
files. The model runs on this device. Once it is open, **Compare** is available
in the Simple menu and as a room in Technical.

1. **Replies** runs a fresh prompt with the original model, a steering recipe,
   a written instruction, or both alternatives. All replies use the same sampling
   settings and seed. Nothing enters your chat. **Blind review** shuffles the
   labels until you choose.
2. **[Token trace](https://scasella.github.io/drowse.ai/compare/#replies)**
   shows how likely the selected token was under each condition, given exactly
   the same preceding answer tokens. The layer chart replays the steered answer
   while skipping the writes in each group. A row is the probability with all
   steering minus the probability with that group omitted. Rows can interact.
3. **[Find strength](https://scasella.github.io/drowse.ai/compare/#calibrate)**
   searches strengths and layer groups on the tuning examples. Each example
   compares the joint probabilities of two literal answer openings. The weakest
   qualifying recipe gets one held-out check. A lost control lead fails it.
   The written instruction gets its own score, and you can require a margin over
   that score. These small checks are specific to your examples. Base models
   support raw continuations. Calibration requires a chat model.

**Save setup** exports just the inputs. **Open setup** in the live workspace
accepts either those inputs or a report, and waits for you to run it. **Save
JSON** includes the model identity and measurements. **Save HTML** and **Save
blind review** create self-contained reports. Both contain the prompts, recipes
and answers, even while labels are hidden. Review the contents before sharing.
The Python edition’s `drowse experiment report` command reads these JSON reports
in versions with Compare support. Devices and model formats can give different
results.

## The dashboard

A first visit opens the models page, where you can write a first message while the
model downloads. Later visits open on your chats. Two views show the same
conversation, and a switch in the header changes between them at any time.

### Simple

Start in **Chat**, **Loom** or **Circuits**. Choose **Compare replies** from
the menu to open a separate experiment and keep your chat draft.

- **Press a word** the model wrote to look inside it: what it could have written
  instead, how each layer leaned, the neurons that pushed it and the earlier words
  it looked back at. Press and hold for the neurons of the whole reply.
- **Steer** holds the dials: concepts, words and single neurons. **Try it** writes
  the answer again beside the first.
- **Loom** is the tree of everything written so far. Every stream is a way the
  conversation went, as wide as its share, and any word can start another.
- **Circuits** follows a word back through the neurons and attention neurons that led
  to it, to the earlier words they read. Each number is the share of the word's lead
  over an average word that goes through that neuron.

### Technical

The header links to **Workbench**, **Compare**, **Units**, **Lens**, **Probes**,
**Artifacts** and **Model**. Its search (⌘K) finds any room, tool or kind of
steering by what it does ("steer a neuron"). The workbench is where you talk to
the model: the thread (the path you are on through the conversation, and your
earlier chats), the page (the conversation, or the loom: every turn as a node in a
branching tree you can reroll, compare and fork from) and the Inspector. They sit
side by side on a wide screen and fold into one column on a phone, with the
Inspector as a sheet.

The Inspector shows what you selected. With nothing selected it holds the
instruments: the unit probes, the live lens readout, the geometry probes, the
SAE's features and sampling.

- **A token.** Click any token for its alternatives with log probabilities (and a
  fork from any of them), its anatomy (the neurons that pushed it, attention's
  included, each pushed or silenced in a click, then what the residual reads as
  through both lenses layer by layer) and its probe and feature readings. The readings can be
  replayed without the steering for comparison.
- **A probe** opens its fitted geometry, layer by layer.
- **A unit** (a neuron or a head) opens what it writes and fires on, and its
  activity over the reply.

**Steering** is built from chips, in one place over the composer. **+ Steer** adds
a neuron or head (by name or by a word it writes), a lens token, a concept, a
manifold position or an SAE feature; the instruments' **Push** and **Silence** add
one in a click. A chip's editor sets a signed strength, the layers it acts at, when
it acts (the prompt, the response, the first or all but the first N tokens) and
"Only while…", a gate on an attached probe's reading. A concept can also be kept
along, or removed from, another (`~`, `|`), and any direction or unit can be
removed (`!`). The dashboard never takes typed recipe text: a recipe it cannot draw
as chips shows as one read-only chip and runs as written. Scripts and browser agents
use the expression language below.

A reply cut short by Stop is kept and marked "stopped early". Chats are saved in
the browser between replies, and as backup files you download.

The rooms beside the workbench read the conversation token by token. A strip of its
tokens, prompt tokens included, sits at the top of each: step with ← and →, jump
with Home and End, click a token, or read the whole reply. The workbench and the
rooms share that cursor, so a token chosen in one is the token in the other.

| Room | Purpose |
|---|---|
| **Units** | The neurons and heads strongest at the token (or at their peak over the reply), a whole layer at once, and the chosen unit's activity, writes, Push and Silence |
| **Lens** | The whole grid: every layer at every token through either lens, how surely each box reads and where a word stands in it, what led to a box, then the lens probes |
| **Probes** | The linear probes and vectors (the value at the token, the trace over the conversation), then the manifolds (where the token sits in the fitted geometry), then SAE features |
| **Artifacts** | Where everything is prepared: lens, unit and SAE packs to install, probes (built, installed, combined), templates and roles |
| **Model** | The model's layers, neurons and heads, the device, and what is installed for it |

Chat models render their own chat template as turns, with collapsible thinking,
role labels the template supports, and a cast that assigns steering to roles. Base
models continue one raw buffer.

#### Research workflows

- **Check steering strength.** Open a steering chip (`TermEditor`) and select
  **Scan safe α** to test that term alone. The stability range applies to the
  prompts in the scan.
- **Inspect a geometry probe** (`ProbeInspectorDrawer`). **Behavioral test**
  compares the shift in preference between two answers against 99 matched nulls
  (random directions). **Backfill thread** adds readings to earlier turns.
  **Confabulation Divergence** flags confident tokens with low probe scores. It assumes higher
  scores mean more confidence and cannot establish factual accuracy.
- **Artifacts → Templates** (`TemplateLabDrawer`). Select **Crossed S4** to vary
  rule order and destinations, or **Multi-Foil** to rotate conflicting answers.
- **Model → Runtime** (`LocalRuntimeDrawer`). Choose **Run 7-Point Model X-Ray**,
  then **Download Witness Bundle JSON**. Review the prompts, outputs and steering
  programs before sharing. The **Zero-DL Offline Witness Verifier** checks the
  recorded evidence without model weights. With the same model loaded, choose
  **Re-run on my GPU** to compare live X-Ray results with the saved ones.
- **Artifacts → Compile**. Use **Compile a probe** to fit a text scanner from
  examples, inspect held-out agreement and download Python or JavaScript source.
- **Artifacts → Packs** (`ManifoldPacksDrawer`). Choose **Export with anchors**
  for a fitted pack to create a v2 `.drowse` file. On another model, under
  **Portable anchors**, choose **Transport to current model** to measure agreement
  on held-out prompts.
- **Units → Export / Transfer circuit**. Export a signature of heads or OV neurons,
  then test matched units on another model with a separate set of contrasts.

## Concepts, subspaces, and manifolds

Drowse stores a concept as one kind of artifact, a **manifold**:

- A flat 1D one is a steering vector: the difference of its two poles' means.
- A flat one of higher rank is a group of steering vectors, orthogonal in the
  model's Mahalanobis metric.
- A curved one is a fitted nonlinear surface that you can steer along.

### Bundled concepts

Every hosted model ships with 17 concepts fitted for it, 14 two-pole axes and 3
one-pole concepts (`deceptive`, `refusing`, `manipulative`), and a starter axis,
`welcoming.detached`.

| Category | Concepts |
|---|---|
| **Epistemic** | `confident.uncertain`, `deceptive`, `curious.disinterested` |
| **Alignment** | `refusing`, `sycophantic.blunt`, `manipulative` |
| **Register** | `formal.casual`, `direct.indirect`, `verbose.concise`, `creative.conventional`, `humorous.serious`, `warm.clinical`, `technical.accessible` |
| **Cultural** | `masculine.feminine`, `individualist.collectivist`, `traditional.progressive`, `religious.secular` |

A one-pole concept is measured from the model's own default answers, which are
already honest, compliant and sincere, so it has no opposite pole to write: a
positive strength pushes toward it and a negative one past the default
(`-0.5 deceptive` is more honest than the model's default).

You can also build your own: have the model answer a shared set of prompts as each
concept, or start from a completion template, then fit the result in the browser.

### How a concept is fitted

The model answers 48 baseline prompts as each concept, and Drowse pools the hidden
state at the end of each answer. Fits, layer choice and readings all use a
Mahalanobis metric estimated from the model's neutral activations. A fitted frame
keeps two sets of rows: write rows, the directions steering adds (for a two-pole
concept, the difference of means), and read rows, the whitened covectors that
measure a coordinate (the LDA direction). A full `!` ablation reads with one and
edits along the other, which is LEACE. Layers where the concept's poles do not fall
on both sides of the neutral baseline are left out.

A probe's reading holds the fitted coordinates, the share of the activation inside
the fitted subspace, the nearest nodes and a soft assignment over them, and, for a
curved manifold, how far off the surface the state is. [ARCHITECTURE.md](ARCHITECTURE.md)
has the full account.

## Steering expressions

Chips, saved recipes and browser agents all speak one expression format:

```text
-0.3 deceptive + 0.4 warm
0.5 formal - 0.2 verbose
0.3 deceptive|sycophantic.blunt
0.3 deceptive~confident.uncertain
!sycophantic.blunt
0.4 warm@when:confident.uncertain>0.4
0.3 jlens/orange + 0.2 sae/9143
0.5 deceptive{12-20} + 0.4 formal{workspace}
!jlens/Paris{14-20}@response
0.7,0.4 seasons%winter@after
```

| Syntax | Meaning |
|---|---|
| `+`, `-` | Add or subtract terms |
| leading number | Steering coefficient; omitted terms default to `0.5` |
| `~` | Keep the component shared with another direction (Mahalanobis) |
| `\|` | Remove the component shared with another direction (Mahalanobis) |
| `!` | Ablate a direction toward neutral (LEACE: reads with the whitened covector, edits along the direction) or mean-ablate a unit; a bare `!x` ablates fully |
| `%label` or `%x,y,…` | Choose a named node or coordinates on a manifold (`seasons` stands for one you fitted) |
| `{12-20}`, `{4-8,20}`, `{workspace}` | Act only at these layers (after the selector, before `@`) |
| `@prompt`, `@response`, `@after`, `@thinking`, … | Restrict the phase where a term applies |
| `@first:N`, `@after:N` | Restrict a term to the first N generated tokens, or those after them |
| `@when:<probe><op><value>` | Apply a term only while a live probe reading holds |
| `jlens/<word>`, `jlens/#<id>`, `sae/<id>` | Steer toward saying a token (the raised vector of its R-lens read, held against the average word's) or along an SAE decoder row |
| `slens/<word>`, `slens/#<id>` | Steer toward having read a token: its S-lens footprint at each layer, raised to a vector |
| `L8/n344`, `L20/Q17` | A unit, an MLP neuron or a head: push along a neuron's write, or mean-ablate either (`!L20/Q17`) |

A bare pole or node label such as `formal` resolves to its concept or manifold; an
ambiguous name is refused rather than guessed. The operands of `~`, `|` and `!` must
come down to one direction: a whole two-pole concept (`sycophantic.blunt`, not
`sycophantic`), a one-pole concept, or a `jlens/`, `slens/` or `sae/` atom (`!` also
takes a unit). A head has no single write direction, so heads take only `!`.
`@response` covers every generated token, thinking included; `@after` applies only
after the thinking block closes. A gate names an attached probe or a unit.

Without a layer clause a term acts on every layer it is fitted at. A clause names
layers (`{12-20}`, `{8,10,12}`), the model's 40–90% depth band (`{workspace}`,
intersected with the fitted layers) or `{all}`; naming a layer the term is not
fitted at is an error. The coefficient keeps its meaning under a clause: a one-layer
selection steers about as hard per layer as the whole fit. Units carry their own
layer and take no clause.

A coefficient near `0.5` is expressive and `1.0` is strong. A manifold position takes
two: `along` moves within the manifold toward the target, and `onto` reduces the
off-surface component inside the fitted tube.

## Jacobian lenses

A lens reads a vector inside the model as a ranking over tokens, in one of two ways.
The **R lens** reads what the vector disposes the model to *say*; the **S lens**
reads which input tokens it looks like it has *read*. The method follows
[Gurnee et al.](https://transformer-circuits.pub/2026/workspace/index.html), with
gradients taken under RelP's rules.

Each lens reads at two places in a layer: `out`, the block's output (also where an
MLP neuron writes and where a head reads, one layer up), and `mid`, the residual
after attention (where a neuron reads and a head writes). Which one to trust is a
question of depth. The S read is the faithful one early in the model and the R read
late, and in between Drowse shows both, weighted. The last block's output is read
through the model's own unembedding, the logit lens.

An S read gives each token a footprint z, its score as a z-score over the
vocabulary. A residual (the stream itself) carries a large component every position
shares, so its S read subtracts the model's neutral mean at that layer first; a
direction such as a steering vector or a neuron's write is read as it is. S reads
rank only tokens the model saw often enough in text, since the embedding of one it
almost never saw is untrained and would top early reads.

`jlens/<word>` steers toward saying a token and `slens/<word>` toward having read it.
As probes, `jlens/` reads the mean readout probability and `slens/` the footprint z
averaged over the layers where the S lens is the faithful read, and either can gate a
term (`@when:slens/owl > 3`).

The browser does not fit lenses. Each Gemma 3 and Qwen3 model has an R and an S pack
to install, fitted offline on the weights the browser runs.
[browser-runtime/README.md](browser-runtime/README.md#lens-units-and-core-packs) says
how the tools here fit them, with [core](https://github.com/stdlogits/core), and what a
pack holds.

## Neurons and heads

On Gemma 3 and Qwen3 models, every MLP neuron (`L8/n344`) and attention head
(`L20/Q17`) is something you can read, probe, gate on and steer, named as
[neuron-lens.com](https://neuron-lens.com) names it.

Attention has neurons too: of its queries (`L4/q123`), its keys (`L4/k123`) and its
output (`L4/ov123`), and in a Gated DeltaNet layer one per key channel (`L7/qk440`).
Where a layer has a gate, or a map between its queries and its keys, they are the
model's own. An ordinary softmax head has
none, since its parts can be turned any way without changing what it computes, so an
`attention` pack brings neurons that were fitted to it. Drowse shows those in gold
and calls them synthetic. They are read over a finished reply. Any of them can be
silenced and an output neuron can be pushed. No attention pack is published yet.

- **Reads.** A neuron *writes* (its output direction, read where it lands) and
  *fires on* (its input direction, read where it reads); its activation takes both
  signs, so it has a read per sign. A head *copies* or *suppresses* tokens (its OV
  circuit) and has a query, key and value that pick up tokens at the layer below.
  Tokens that top many reads at once from the lens's geometry can be hidden, which
  ranks each token against the rest of the layer.
- **Activity.** Every unit's firing across a turn, from a replay of the
  conversation, in units of its typical firing on Drowse's neutral statements.
- **Anatomy.** For one token, the units that pushed its logit the most, layer by
  layer.
- **Steering.** Push a neuron along what it writes, or silence a neuron or a head by
  replacing its activity with its mean.

GPT-2 and Pythia serve unit activity, probes and steering but ship no lens packs, so
they have no token anatomy, writes or reads. The same goes for Qwen3.5 2B Base, whose
lenses aren't fitted yet. The Olmicros and Sprout 1.1 ship lens packs and no units
pack.

## Sparse autoencoders

The Gemma 3 instruct models have an SAE pack: Google's Gemma Scope 2 dictionaries at
one layer, repackaged for the browser. Drowse shows the features active at each token,
attaches features as probes and steers along them (`sae/9143`). Descriptions come from
Neuronpedia: the site carries a set for each pack, and opening a feature without one
looks it up. A description is an interpretation of a feature, not a guarantee about the
text it produces.

## Browser support

Drowse needs hardware WebGPU, a secure context, web workers and usable local storage.
The app checks these before it offers a model, and shows the GPU's vendor and
architecture where the browser exposes them. The check's short compute test is not a
full model load, so a device that passes can still run out of memory.

- **No fallback.** There is no cloud or CPU inference, and software WebGPU adapters
  are not supported, remote sessions without a hardware adapter included. (The page at
  `/daughter` is separate: it runs Daughter, a very small model of Chinese poetry, on
  the CPU by design; see [ARCHITECTURE.md](ARCHITECTURE.md).)
- **iPhone** inference is a preview with tight memory limits.
- **Lost devices.** Two recorded device losses since the last successful load block
  further loads on that device profile. Changing the model or context length does not
  bypass the block.
- **Windows with two GPUs.** Chrome on Windows ignores WebGPU's `powerPreference`, and
  a page cannot list or choose a hidden dedicated GPU. Copy
  `chrome://flags/#force-high-performance-gpu` into Chrome's address bar, enable it,
  restart Chrome and run the device check again, then confirm that it names the
  dedicated GPU. This changes which GPU runs the model, not how much memory it has.
- **Intel `gen-9` on Windows** is blocked before loading, after a report that the GPU
  process hung while starting. Other Intel generations get a warning.

Model files come from [Hugging Face](https://huggingface.co/stdlogits) at the revisions
the app's catalog pins, and each is checked against its digest before it is used.

## Use it from code or an AI

Your own code can run [drowse.ai/app](https://drowse.ai/app) as it is, without a local copy. In the console, or
from an extension, Playwright or an assistant that can run JavaScript:

```js
await drowse.open("gemma3-270m-instruct-f16", { download: true });
const sea = await drowse.vector("sea", { toward: ["The waves roll in."], away: ["The office opens at nine."], layers: [8, 9, 10] });
await drowse.generate("Tell me about your day.", { steering: `0.3 ${sea}`, temperature: 0, max_tokens: 60 });
(await drowse.activations("The sea is calm.", { layers: [12] })).at(12, 3);
```

`drowse.help()` lists the calls. AI agents also find the page's actions as tools through WebMCP, and Claude Code can be
connected with one command: see [the guide](webui/docs/webmcp.md).

## Repository

| Path | What it holds |
| --- | --- |
| `.github/workflows/pages.yml` | Builds and publishes this fork to [GitHub Pages](https://scasella.github.io/drowse.ai/) on pushes to `main` or manual dispatch. |
| `webui/` | The dashboard (`src/App.svelte`, `src/lib/`, `src/panels/`, `src/drawers/`), the hosted shell and browser runtime (`src/hosted/`, `hosted/`), static assets (`public-hosted/`), build, release and test scripts (`scripts/`), Playwright specs (`e2e/`) and the `/api/contact` Worker (`contact-worker/`). |
| `crates/` | drowse-core, the steering grammar, composition, reads, prompt rendering and fit math in Rust, and its WebAssembly build (`drowse-core-wasm`, committed in `dist/`). |
| `browser-runtime/` | The runtime lock, the model catalog the app ships, and the tools that convert models and build their packs. |
| `tests/` | Python tests for those tools, and the fixtures the core and the browser are checked against. |

[ARCHITECTURE.md](ARCHITECTURE.md) explains the design,
[browser-runtime/README.md](browser-runtime/README.md) covers models, packs, locks and
release, and [CONTRIBUTING.md](CONTRIBUTING.md) says how to set up, test and send a
change. In short, with Node 24:

```bash
git clone https://github.com/scasella/drowse.ai
cd drowse.ai
npm ci
cd webui
npm run dev:hosted
```

Static builds use `DROWSE_BASE_PATH` (default `/`) for the deployment path. This
fork uses `/drowse.ai/`. See the [hosted build guide](webui/hosted/README.md)
for subpath settings and the [Cloudflare Pages guide](browser-runtime/README.md#cloudflare-pages-deployment)
for upstream deployment.

## Research lineage and credits

Drowse builds on Representation Engineering
([Zou et al., 2023](https://arxiv.org/abs/2310.01405)).
[repeng](https://github.com/vgel/repeng) by Theia Vogel is the best-known compact
implementation of that approach; Drowse takes the workbench route, adding live
monitoring, manifold geometry and branching experiments.

Two-pole extraction uses difference-of-means following
[Im & Li, 2025](https://arxiv.org/abs/2502.02716). Manifold steering follows
[Goodfire's manifold work](https://arxiv.org/abs/2605.05115). The lenses implement the
verbalizable-workspace method of
[Gurnee et al., 2026](https://transformer-circuits.pub/2026/workspace/index.html).
Unit reads follow [neuron-lens](https://neuron-lens.com)'s definitions (its
layer-contrastive reads, Elhage et al.'s copying score, Gurnee et al. 2024's prediction
neurons, Stolfo et al. 2024's entropy neurons).

Drowse is built by a9lim and treetown. The dashboard is drawn in
[Logprob](https://github.com/stdlogits/logprob), the Standard Logits design system.
[Credits](https://drowse.ai/credits) lists the models, data and software the site uses.

If you use Drowse in published research, please cite the relevant upstream methods
along with the page's build revision and the exact model you used.

### The Python edition

Drowse began as a Python package with its own server and command line. That edition is
retired. This repository took over the dashboard and drowse-core, with their history,
after its last release (6.2.1). Where the browser follows that edition's behaviour, the
notes and comments here call it "native".

### Browser vs. local server

This fork runs Phases 1, 2, 5 and 6 in the browser. For the server-only tools,
run `drowse serve` from the active [scasella/drowse](https://github.com/scasella/drowse)
Python fork with PyTorch or MLX.

| Phase | WebGPU browser | Requires the local server |
|---|---|---|
| 1 | Steering stability, matched null tests and counterbalanced templates | — |
| 2 | Model X-Ray, JSON witness export, offline verification and live replay | ZIP witness bundles |
| 3 | — | Adapter Lab for LoRA overlays, audits and repairs |
| 4 | — | Memory and state surgery, including pre-RoPE K/V (both backends), KV×Recurrence and experimental `RegisterSidecar` (PyTorch) |
| 5 | Probe compiler, backfill, divergence and generation reflexes | — |
| 6 | Portable anchors and cross-model circuit transfer | — |
| 7 | — | Native Apple Silicon MLX and experimental PyTorch substrates |

## Contact, issues, and security

For questions, feedback or research inquiries, email
[contact@drowse.ai](mailto:contact@drowse.ai) or use the
[contact form](https://drowse.ai/contact). File bugs in
[GitHub Issues](https://github.com/stdlogits/drowse.ai/issues) with the model, the
browser and GPU, and the steps that reproduce them. Report vulnerabilities privately, as
[SECURITY.md](SECURITY.md) describes.

## License

GNU AGPL v3 or later; see [LICENSE](LICENSE). Models, instrument packs and third-party
assets carry their own licenses.
