# Hosted Drowse shell

This Vite root wraps the dashboard (`../src`) with the browser runtime.
Dependencies install once at the repository root, an npm workspace.

```bash
npm ci                        # from the repository root
cd webui
npm run check:hosted
npm run test:hosted
npm run preview:hosted
```

`main.ts` routes the public pages and `/app`. `/app` opens on the models page for a first
visit and on the chats page after that (`../src/hosted/ui`), and hands over to the dashboard
once a model is loaded.

Cloudflare Pages preview projects use the repository root as the project
root, `npm ci && npm run build:hosted -w webui` as the build
command, and `webui/dist-hosted` as the output directory. `webui/wrangler.jsonc`
carries the equivalent static Pages configuration.

`public-hosted/_headers` deliberately sends `X-Robots-Tag: noindex, nofollow`
while the hosted runtime remains an access-controlled feasibility preview.
The production project must use `npm ci && npm run build:hosted:release -w webui`. That
command fails unless the runtime lock is verified, the bundled catalog lists
models and parses against it, and the model backend is verified, then removes the preview-only noindex policy from the generated output. Source
preview files remain fail-closed.

The generated service worker precaches the shell only. Model weights and
instrument packs belong in verified OPFS storage and must never be added to
Workbox runtime caching.

Daughter's page (`/daughter`) ships its model and its translators with the site, as
hashed assets (`assets/*.mind`, about 41 MB in all and none over the 25 MiB that
Cloudflare Pages allows a file). They are fetched when the page is opened, the model
first and the translators after it, and are left to the browser's HTTP cache:
`globIgnores` keeps them, the page's scripts and its typeface out of the service
worker. The page isn't in the navigation or the sitemap; eight presses on the site's
name lead to it, and eight on the name in its own header lead back.

## GitHub Pages & subpath deployment

[The Pages workflow](../../.github/workflows/pages.yml) publishes `webui/dist-hosted`
at [scasella.github.io/drowse.ai/](https://scasella.github.io/drowse.ai/). To check
the same static build locally, run this from `webui/` after installing dependencies.

```sh
DROWSE_BASE_PATH=/drowse.ai/ \
DROWSE_PUBLIC_ORIGIN=https://scasella.github.io \
DROWSE_SOURCE_REPO=https://github.com/scasella/drowse.ai \
VITE_DROWSE_ALLOW_NON_ISOLATED=1 npm run build:hosted:release
```

Keep the origin free of the deployment path. `scripts/base-path.mjs` normalizes
`DROWSE_BASE_PATH` (default `/`) for Vite and generated links. `src/hosted/basePath.ts`
applies the same prefix in the browser. `DROWSE_SOURCE_REPO` selects the repository
for revision links.

The build emits identical `app.html` and `app-shell.html` files plus an empty
`.nojekyll`. GitHub Pages resolves `/drowse.ai/app` to `app.html`. Cloudflare uses
`_redirects` to rewrite `/app` and `/app/` to `/app-shell` and runs `_worker.js`
for content negotiation. GitHub Pages serves static files without those rules.

### Isolation and the offline shell

A single `sw.js` handles offline caching and cross-origin isolation. It imports
`public-hosted/coi-sw-hook.js` before Workbox registers its routes. The hook adds
COOP `same-origin` and COEP `require-corp` to in-scope document and worker responses
outside `social/`, including cache hits. A final `NetworkOnly` route lets it wrap
uncached deep links and worker requests too.

On a secure page without isolation, `enableIsolation()` in
`src/hosted/runtime/serviceWorker.ts` registers the worker at the site base and
waits up to 30 seconds for control during a cold precache. Shift-Reload can bypass
an already activated worker, so that case skips the wait. A waiting update stays
with the app's update prompt. Once the worker controls the page, a still non-isolated
idle tab reloads once, guarded by `drowse:coi-reloaded` in `sessionStorage`.
With `VITE_DROWSE_ALLOW_NON_ISOLATED=1`, the device check treats missing isolation
as advisory. If the user has already interacted or a download or model launch has
started, the worker adds isolation on the next navigation and leaves the current
session running. Without the flag, missing isolation blocks model work.

To check a first visit after publishing, run the optional WebGPU smoke test from
`webui/` on a machine with Chrome and a hardware WebGPU adapter. It uses a fresh
profile, opens the public [recorded example](https://scasella.github.io/drowse.ai/compare/),
then selects the smaller Gemma 3 270M download (about 679 MB). It checks stopping
and restarting a run, token scores, layer effects, offline exports, setup import
and calibration. Omit `DROWSE_TEST_PAGES` for the local preview.

```sh
PLAYWRIGHT_CHANNEL=chrome DROWSE_TEST_WEBGPU=1 DROWSE_TEST_PAGES=1 \
  npm run test:e2e -- e2e/compare.spec.ts --workers=1 --grep "from the recorded example"
```

`scripts/check-hosted-build.mjs` requires the precache to stay **< 2.235 MiB**.
The shell caches the app route once, under `app`. Keep `OfflineVerifier.svelte`
and `verifyWitnessBundle.ts` in `src/lib/witness/` precached so a browser witness
can be checked offline without downloading a model. They accept JSON only.
Adding `fflate` for local-server ZIP bundles would exceed the few KiB left.
Offline setup caches the engine and runtime Wasm separately via `runtime-assets.json`.

## Search and agent discovery

The homepage and the other public pages (`/about`,
`/privacy`, `/credits`, `/contact`, `/contribute`, `/third-party-licenses`) are
prerendered at build time, so they are readable before JavaScript. All of them
are in the release sitemap.
`DROWSE_PUBLIC_ORIGIN=https://drowse.ai` supplies canonical URLs, structured
data, sitemap links, and agent-resource URLs. Preview builds retain their
blocking robots file and response headers, including on Markdown.

`scripts/site-content.mjs` supplies direct machine-readable Markdown
documentation. The output also includes `llms.txt`, `llms-full.txt`, and a
draft Agent Skills discovery index with a SHA-256 digest of the operating
skill generated by `scripts/agent-discovery.mjs`. These resources document
actual product capabilities and the existing WebMCP integration; no remote
MCP or public inference server is introduced. They are not linked from normal
homepage content or navigation and use `noindex, follow` in release output.
They remain public and readable by anyone requesting their URLs; noindex is
an indexing instruction, not access control.

Nonvisual discovery metadata and HTTP Link relations expose the machine
resources. Cloudflare Pages uses the generated `_worker.js` on the routes in
`_routes.json` to negotiate `Accept: text/markdown`, preserve response headers,
and set `Vary: Accept`. Representation selection does not depend on user-agent
identity. Do not introduce crawler-only keyword text or hide promotional copy
in the landing page. See [Google's hidden-text and cloaking policies](https://developers.google.com/search/docs/essentials/spam-policies).

Other Cloudflare requests use static Pages delivery. The contact worker remains separate.
The `/app` rewrite uses `app-shell.html`, and the service worker's navigation
fallback is restricted to `/app`. Machine resources
and missing URLs retain their own responses. Deploy both generated worker
files with the Cloudflare static output.

Run `npm run test:metadata` for landing, schema, machine-resource indexing,
skill-integrity, and negotiation contracts. After a release, run:

```bash
npm run verify:site-discovery -- https://drowse.ai
```

For local Pages verification, build with a public origin, serve the output with
`wrangler pages dev`, and append `--preview` to the verification command.
The dated findings and indexing follow-up are in `docs/GEO-AUDIT-REPORT.md`.

The hosted application consumes compatible precomputed SAE and lens packs (the
R and S lenses, fitted offline with core's `rslens`) on the GPU for steering, probes,
gates, live readout, and token replay. It does not train SAEs or fit lenses: that is
release work (`browser-runtime/README.md`), and the browser worker rejects either
request even if a client constructs one manually. Browser manifold and template fitting is a separate supported workflow and does
not modify an installed SAE or lens.
