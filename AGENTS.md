# AGENTS.md

## What this is

The source of [drowse.ai](https://drowse.ai): an interpretability workbench that runs
inference, steering, probes, SAE features, the R and S lenses and unit reads on the
device through WebGPU, plus the landing and content pages and the `/api/contact`
Worker. Upstream publishes to Cloudflare Pages. This fork (`scasella/drowse.ai`) also
deploys to [GitHub Pages](https://scasella.github.io/drowse.ai/).
(The Neuron Lens explorer that lived at `/neuron-lens` is now its own site,
`stdlogits/neuron-lens.com`; the `_redirects` lines for `/neuron-lens*` and `/neurons*` keep its
old links working, query strings included.)

Everything it needs is here: the dashboard, the browser runtime, drowse-core and the pack
tools. It takes three packages from other Standard Logits repositories, each pinned: the engine
`@stdlogits/melatonin` and the design system `@stdlogits/logprob` (in `webui/package.json`, by
release tag or, between releases, by commit) and core's `rslens` and `relp-lm` for the Python pack tools
(`browser-runtime/requirements.txt`).

Drowse began as a Python package with a server and a CLI. That edition is retired (last
release 6.2.1), and its repository is not a dependency of anything here. The dashboard and
drowse-core came over with their history, so `git log` and `git blame` reach back through it;
commits brought from there cite its pull requests as `drowse#N`. In code and docs, "native"
means that edition's behaviour, which the browser runtime was written to match.
The active companion fork [scasella/drowse](https://github.com/scasella/drowse) runs
a separate local Python server (`drowse serve`) with PyTorch or MLX. The hosted app runs
independently. Keep server-only features in that fork (see `ARCHITECTURE.md` §10).

`ARCHITECTURE.md` explains the design, the runtime seam first of all. `README.md` says what
Drowse does, and the site's guides link to its headings (`webui/scripts/site-content.mjs`), so
renaming one breaks a link; `npm run test:metadata` catches it.

## Layout

- `package.json` — npm workspace root (`webui` and `crates/drowse-core-wasm`). `npm ci`
  installs everything here. Scripts live in `webui/package.json` and run from
  `webui/` (or as `npm run <script> -w webui`). Its version is the app's.
- `webui/` — the app:
  - `src/App.svelte`, `src/lib/`, `src/panels/`, `src/drawers/` — the dashboard. It reaches
    the runtime only through `src/lib/runtime/client.ts`; `src/drawers/LocalRuntimeDrawer.svelte`
    and the `@runtime-*` aliases (`runtime-seams.ts`) are where the hosted shell's own panels
    come in. New state goes in the smallest matching file under `src/lib/stores/`, shared
    primitives under `src/lib/ui/`, and a new drawer needs its rows in `src/drawers/index.ts`,
    `src/lib/runtime/ui-capabilities.ts` and `src/lib/webmcp/catalogue.ts`.
  - `hosted/` — Vite root (`index.html`, `main.ts`, shell controller).
  - `src/hosted/` — the shell's UI, the browser runtime (`runtime/`, on melatonin in
    `runtime/melatonin/`), the artifact store (`artifacts/`) and fitting (`fitting/`).
  - `src/hosted/runtime/melatonin/` — Compare in `browserCompare.ts` and
    `browserCalibrate.ts`, with private KV sessions and request-scoped cancellation.
    The recording and offline HTML share the result panels in `src/report/` and
    `src/panels/rooms/compare/`. Other research experiments in `browserVerify.ts`,
    `browserWitness.ts` and `browserXray.ts`, probe compilation and reflexes in
    `browserCompiler.ts`, `scanner.py` and `browserReflex.ts`, cross-model transfer in
    `browserPlatonic.ts` with `anchorPrompts.json`. `researchCapture.ts` and
    `researchMath.ts` supply residual captures and numerical routines.
  - `src/lib/witness/` — shared reductions (`metrics.ts`), offline bundle checks
    (`verifyWitnessBundle.ts`) and the file picker (`OfflineVerifier.svelte`).
  - `scripts/base-path.mjs` and `src/hosted/basePath.ts` — build and browser paths.
    `public-hosted/coi-sw-hook.js` adds isolation headers in the Workbox service worker.
  - `src/hosted/daughter/` — the page at `/daughter`: Daughter's own engine, its translators,
    the loom and the rest of its UI. It shares the theme with the site and otherwise stands
    alone (see `ARCHITECTURE.md`). `scripts/daughter/README.md` says how its data files are
    made; `npm run test:daughter` holds the engine to the model's own code and to OpenAI's page.
  - `vite.hosted.config.ts` — the build; `vite.config.ts` — what ad-hoc Vite servers in
    `scripts/` load when they pass no config.
  - `scripts/` — unit tests, release and catalog tooling.
  - `e2e/` — Playwright specs against the hosted dev and preview servers.
  - `contact-worker/` — separate Cloudflare Worker with its own package.
- `.github/workflows/pages.yml` — this fork's GitHub Pages build and deployment.
- `crates/` — drowse-core in Rust and its WebAssembly build (below).
- `browser-runtime/` — the runtime lock and the catalog the app ships, the f16
  artifact converter, the q4 oracle (`mlc_q4_torch.py`), the lens fit and the pack
  builders, the reference a model is checked against, release inputs.
  `browser-runtime/README.md` is the reference for artifacts and release.
- `tests/` — Python tests for the browser-runtime tools (`pytest`, with
  `pip install -r browser-runtime/requirements.txt`), and `tests/fixtures/`, what
  native computed, which drowse-core's and the browser's tests replay.

## drowse-core

The steering grammar, composition, reads, prompt rendering and fit math are
drowse-core (`crates/drowse-core`), and `@stdlogits/drowse-core`
(`crates/drowse-core-wasm`) is its wasm build (wasm-bindgen, `--target web`),
committed in `dist/`. A change to the Rust reaches the app through
`scripts/build_core_wasm.sh`, `dist/` committed with it, and the new wasm digest in
`browser-runtime/runtime-lock.json`; `scripts/check_core_wasm_dist.sh` fails while
`dist/` is older than the sources beside it.

`src/hosted/runtime/drowseCore.ts` loads it once per context: the workers fetch the
`.wasm` from beside the module (Vite emits it as an asset that loads on demand, and
offline setup caches it with the runtime's app code), and Vite's SSR runner, which the
script tests use, reads the bytes instead. The page itself never loads it.
`steeringExpression.ts` awaits the load at the top level, so a runtime worker entry
imports `src/hosted/runtime/workerInbox.ts` first: with that await in its graph the
worker receives messages before the runtime listens, and the inbox holds them until it
does. The fitting worker loads the core on its first job.

A browser fit is the browser's capture and the core's geometry: the coordinator
(`src/hosted/fitting/coordinator.ts`) captures into the activation spool, pools
each node's centroid, and hands the worker one `geometry` job
(`src/hosted/fitting/geometry.ts`), which runs the core's `fitGeometry`: the
whitener from the core pack's low-rank factors, and for a curved raw fit the σ-field
from the retained capture, streamed through the core's covariance accumulator. One
builder, `browserFittedPack`, writes the pack from the core's `Manifold` and its
provenance. The core's errors carry an error class as `name` and `kind`, and the
fitting worker reports them as `DROWSE_CORE_<KIND>`.

A fit's capture identity is the core's too
(`src/hosted/runtime/activationCapture.ts`, capture version 4): the render of its rows
(each row's ids and pool position, in the fit's node partition) bound to the model identity
the sidecar records as `model_fingerprint`, with the context binding recorded beside it. An
extraction reuses a cached fit only when its recorded capture is the one a fit would make now;
a version-3 fit, the browser's own form before, is checked in that form and stays current. The
core is the reference: where the browser disagrees with it, the browser changes.

## Checking numbers

- `tests/fixtures/` holds what native computed: prompt renders, programs, wires, capture
  digests, token rows. Nothing regenerates them. A changed fixture is a change in behaviour for
  the fits and chats people already have, so its commit says what moves.
- melatonin's own tests hold the engine to Transformers. The tests here run on fixtures and tiny
  models, so a change that moves numerics (the runtime, a pack, the engine pin) is only checked
  on a real model by hand: "Checking a model" in `browser-runtime/README.md`.
- The pack builder's numbers are core's. `tests/test_hosted_packs.py` builds packs for tiny
  models of every hosted architecture and checks them against `rslens` directly.
- Small input data a test needs lives in `browser-runtime/fixtures/` or beside the code
  that imports it. Weights, activations and logits stay out of the repository: they are large,
  and the tools make them again.

## Hosted bundle & precache budgets (`webui/scripts/check-hosted-build.mjs`)

Check the byte counts printed by both release builds. The service worker (SW) precache
must stay **< 2.235 MiB**, with only about 3.8–5.3 KiB to spare. The entry chunk must
stay **< 10 KiB**, `LandingRoot` **< 50 KiB** and `browser.worker` **< 560 KiB**
after subtracting the serialized catalog.

- Never add heavy dependencies or large blocks of prose to precached UI, especially
  `LocalRuntimeDrawer`, `TemplateLabDrawer`, `ManifoldPacksDrawer` and `HostedRoot`.
- Keep `OfflineVerifier.svelte` and `verifyWitnessBundle.ts` precached and JSON-only.
  Importing `fflate` for server ZIP bundles would spend the remaining headroom.
- Keep `melatoninBackend`, `drowse-melatonin` and the melatonin and drowse-core Wasm
  assets out of the precache. Offline setup caches them via `runtime-assets.json`.

## Release

Release builds record HEAD in `drowse-source-url` under the configured repository
(default `stdlogits/drowse.ai/tree/<sha>`).

**GitHub Pages.** On pushes to `main` or manual dispatch, `.github/workflows/pages.yml`
runs `npm run build:hosted:release` in `webui/` and deploys `webui/dist-hosted` with
the following build settings.

```sh
DROWSE_BASE_PATH=/drowse.ai/
DROWSE_PUBLIC_ORIGIN=https://scasella.github.io
DROWSE_SOURCE_REPO=https://github.com/scasella/drowse.ai
VITE_DROWSE_ALLOW_NON_ISOLATED=1
```

**Upstream Cloudflare Pages.** `./deploy.sh`
checks for a clean HEAD pushed to `main`, reinstalls exactly the pinned packages with `npm ci` (its clean-tree check cannot see
`node_modules`), and builds the release (`build:hosted:release`: the lock and catalog check,
the build and its output checks), uploads `webui/dist-hosted` to the `drowse-web` Pages project
with Wrangler and verifies the live site; `--dry-run` stops before the upload. The Cloudflare
account is a9's; `wrangler login` reaches it. Publishing models, packs and a
catalog is `browser-runtime/README.md#release`.

## Commands

In `webui/`, `npm run test:entry` includes `scripts/base-path-pages.test.mjs` and
`npm run test:runtime` includes `scripts/browser-{verify,compare,witness,compiler-reflex,platonic}.test.mjs`.

```bash
npm ci
cd webui
npm run dev:hosted
npm run check && npm run check:hosted && npm run test:hosted
npm run test:e2e
npm run build:hosted:release   # release gate; needs verified locks
../deploy.sh                   # deploy; see Release
cd ..
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
node --test crates/drowse-core-wasm/tests/*.mjs
ruff check . && pytest -q
```
