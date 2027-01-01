import { execFileSync } from "node:child_process";
import { basePath, basePrefix, sourceRepositoryUrl, withBase } from "./scripts/base-path.mjs";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { siteTitle, siteDescription, siteAccent, themeColors, socialTitle, socialDescription, socialImagePath, socialImageType, socialImageAlt, publicOrigin, discoveryMetadata, pageDiscoveryMetadata } from "./scripts/site-metadata.mjs";
import { sitePublication, discoveryTags, themeInitScript, shellAssets } from "./scripts/site-publication.mjs";
import { guidePages, htmlGuidePaths, sitePages } from "./scripts/site-content.mjs";
import { prerenderPages } from "./scripts/prerender-hosted.mjs";
import { thirdPartyLicenseText } from "./scripts/third-party-licenses.mjs";
import { drowseVersion } from "./scripts/repository.mjs";
import { runtimeSeams } from "./runtime-seams";
import { compareViewer } from "./scripts/compare-viewer.mjs";
import { firstPaper, firstPetals } from "./src/hosted/daughter/first";

const fromRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const ownTranslator = fromRoot("./src/hosted/daughter/mind/closer.worker.ts");
const releaseBuild = process.env.npm_lifecycle_event === "build:hosted:release";
const artifactSourceRevision = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: fromRoot("../"),
  encoding: "utf8",
}).trim();
if (!/^[0-9a-f]{40}$/.test(artifactSourceRevision)) {
  throw new Error("Hosted browser artifacts require an exact Drowse source revision");
}
const releaseRevision = releaseBuild ? artifactSourceRevision : "preview";
// Sitemap lastmod follows the source commit, so rebuilding unchanged content does not churn it.
const sourceDate = execFileSync("git", ["log", "-1", "--format=%cs", artifactSourceRevision], {
  cwd: fromRoot("../"),
  encoding: "utf8",
}).trim();
if (!drowseVersion) throw new Error("Hosted build could not resolve the Drowse version");
const runtimeLock = JSON.parse(
  await readFile(fromRoot("../browser-runtime/runtime-lock.json"), "utf8"),
) as { engine?: { melatoninVersion?: unknown; drowseCoreVersion?: unknown }; wireFormat?: unknown };
if (
  typeof runtimeLock.engine?.melatoninVersion !== "string" ||
  typeof runtimeLock.engine?.drowseCoreVersion !== "string" ||
  typeof runtimeLock.wireFormat !== "string"
) {
  throw new Error("Hosted build could not resolve the browser engine and hook wire format");
}
// The engine build the lock pins, as the build's provenance and page metadata name it.
const runtimeEngine = `melatonin@${runtimeLock.engine.melatoninVersion}+drowse-core@${runtimeLock.engine.drowseCoreVersion}`;
const runtimeWireFormat = runtimeLock.wireFormat;
const base = basePath();
const escapedPrefix = basePrefix().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const repositoryUrl = sourceRepositoryUrl();
const sourceUrl = releaseBuild
  ? `${repositoryUrl}/tree/${artifactSourceRevision}`
  : repositoryUrl;
const pageDescription = siteDescription;
const manifestDescription = siteDescription;
const pageTitle = siteTitle;
const siteOrigin = publicOrigin(process.env.DROWSE_PUBLIC_ORIGIN);
const projectLicense = await readFile(fromRoot("../LICENSE"), "utf8");
const appDefine = {
  __DROWSE_SOURCE_REPO__: JSON.stringify(repositoryUrl),
  __DROWSE_HOSTED_RELEASE__: JSON.stringify(releaseBuild),
  __DROWSE_SOURCE_REVISION__: JSON.stringify(releaseRevision),
  __DROWSE_SOURCE_URL__: JSON.stringify(sourceUrl),
  __DROWSE_VERSION__: JSON.stringify(drowseVersion),
  __DROWSE_ARTIFACT_SOURCE_REVISION__: JSON.stringify(artifactSourceRevision),
  __DROWSE_RUNTIME_ENGINE__: JSON.stringify(runtimeEngine),
  __DROWSE_WIRE_FORMAT__: JSON.stringify(runtimeWireFormat),
  __DROWSE_HOSTED_CHANNEL__: JSON.stringify(releaseBuild ? "release" : "preview"),
};
// Logprob's pre-paint theme step for the hosted pages (public-hosted/theme-init.js): served as a file
// in dev, inlined at build with its digest in the CSP. It names the key lib/theme.ts's createTheme uses.
const themeScript = await themeInitScript();
const themeScriptTag = `<script src="${base}theme-init.js" data-logprob-theme-key="drowse.theme" data-logprob-theme-home="dark"></script>`;
// Each prerendered route: output file, the `data-prerendered` key main.ts checks, and its metadata.
const guideByPath = new Map(guidePages.map((page) => [page.path, page]));
const pageMetadata = new Map([...guidePages, ...sitePages].map((page) => [page.path, page]));
const prerenderedRoutes = [
  { path: "/credits", key: "credits", component: "credits" },
  { path: "/contact", key: "contact", component: "contact" },
  { path: "/contribute", key: "contribute", component: "contribute" },
  { path: "/third-party-licenses", key: "third-party-licenses", component: "third-party-licenses" },
  ...htmlGuidePaths.map((path) => ({ path, key: path.slice(1), component: path.slice(1) })),
].map((route) => {
  const metadata = pageMetadata.get(route.path);
  if (!metadata) throw new Error(`Hosted page ${route.path} has no metadata`);
  return { ...route, title: metadata.title, description: metadata.description, heading: guideByPath.get(route.path)?.heading };
});
const escapeAttribute = (text: string) => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const escapeText = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const isolationHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const httpsCertificatePath = process.env.DROWSE_HTTPS_CERT;
const httpsPrivateKeyPath = process.env.DROWSE_HTTPS_KEY;
if (Boolean(httpsCertificatePath) !== Boolean(httpsPrivateKeyPath)) {
  throw new Error(
    "Hosted HTTPS requires both DROWSE_HTTPS_CERT and DROWSE_HTTPS_KEY",
  );
}
const https =
  httpsCertificatePath && httpsPrivateKeyPath
    ? {
        cert: await readFile(httpsCertificatePath),
        key: await readFile(httpsPrivateKeyPath),
      }
    : undefined;

let isBuild = false;
let landingBody = "";
let landingStyle = "";
const prerenderedPages = new Map<string, { body: string; style: string }>();
const releaseMetadata: Plugin = {
  name: "drowse-hosted-release-metadata",
  configResolved(config) { isBuild = config.command === "build"; },
  async buildStart() {
    if (!isBuild) return;
    const prerendered = await prerenderPages({
      landing: { component: "landing" },
      ...Object.fromEntries(prerenderedRoutes.map((route) => [route.key, { component: route.component, props: route.props }])),
    }, {
      define: appDefine,
      assetUrl: (filename: string, source: Buffer) => `${base}${this.getFileName(this.emitFile({ type: "asset", name: basename(filename), source }))}`,
    });
    landingBody = prerendered.landing.body;
    landingStyle = this.getFileName(this.emitFile({ type: "asset", name: "landing-prerender.css", source: prerendered.landing.css }));
    for (const route of prerenderedRoutes) {
      const page = prerendered[route.key];
      const name = `prerender-${route.key.replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")}.css`;
      // Pages with identical CSS (About and Privacy) would share one deduplicated asset under the first
      // page's name, leaving the second page's link pointing at a file that was never written.
      const source = `/* ${route.key} */\n${page.css}`;
      prerenderedPages.set(route.key, { body: page.body, style: this.getFileName(this.emitFile({ type: "asset", name, source })) });
    }
  },
  transformIndexHtml(html) {
    const replacements: Record<string, string> = {
      __DROWSE_HOSTED_CHANNEL__: releaseBuild ? "release" : "preview",
      __DROWSE_HOSTED_DESCRIPTION__: pageDescription,
      __DROWSE_HOSTED_TITLE__: pageTitle,
      __DROWSE_SOCIAL_TITLE__: socialTitle,
      __DROWSE_SOCIAL_DESCRIPTION__: socialDescription,
      __DROWSE_SOCIAL_IMAGE__: `${siteOrigin}${socialImagePath}`,
      __DROWSE_SOCIAL_IMAGE_TYPE__: socialImageType,
      __DROWSE_THEME_COLOR__: themeColors.dark,
      __DROWSE_SOCIAL_ALT__: socialImageAlt,
      __DROWSE_DISCOVERY_METADATA__: `${discoveryMetadata(siteOrigin, { version: drowseVersion })}\n${discoveryTags("/", siteOrigin)}`,
      __DROWSE_SOURCE_REVISION__: releaseRevision,
      __DROWSE_SOURCE_URL__: sourceUrl,
      __DROWSE_VERSION__: drowseVersion,
      __DROWSE_ARTIFACT_SOURCE_REVISION__: artifactSourceRevision,
      __DROWSE_RUNTIME_ENGINE__: runtimeEngine,
      __DROWSE_WIRE_FORMAT__: runtimeWireFormat,
      __DROWSE_ARTIFACT_VERIFICATION__: releaseBuild ? "verified" : "unverified",
    };
    let transformed = html;
    for (const [placeholder, value] of Object.entries(replacements)) {
      transformed = transformed.replaceAll(placeholder, value);
    }
    if (isBuild) {
      // Inline the pre-paint theme script; its digest is added to the CSP script-src.
      transformed = transformed.replace(themeScriptTag, `<script data-logprob-theme-key="drowse.theme" data-logprob-theme-home="dark">${themeScript.source}</script>`);
      if (!transformed.includes(themeScript.source)) throw new Error("Hosted index is missing the theme-init script tag");
    }
    if (landingBody) {
      transformed = transformed.replace('<div id="app"></div>', `<div id="app" data-prerendered="landing">${landingBody}</div>`)
        .replace("</head>", `<link rel="stylesheet" href="${base}${landingStyle}" data-prerender-style />\n</head>`);
    }
    if (transformed.includes("__DROWSE_")) {
      throw new Error("Hosted index contains an unresolved Drowse metadata placeholder");
    }
    return transformed;
  },
};

const projectLicenseAsset: Plugin = {
  name: "drowse-hosted-project-license",
  apply: "build",
  buildStart() {
    this.emitFile({ type: "asset", fileName: "LICENSE", source: projectLicense });
  },
};

const fontPreloads = [/^assets\/WixMadeforText-normal-latin-[A-Za-z0-9_-]{8}\.woff2$/, /^assets\/WixMadeforDisplay-latin-[A-Za-z0-9_-]{8}\.woff2$/];

function replaceOnce(html: string, pattern: RegExp, replacement: string, label: string) {
  if (!pattern.test(html)) throw new Error(`Hosted page template is missing ${label}`);
  return html.replace(pattern, replacement);
}

/** Derives a prerendered route's document from the built homepage. */
function routeDocument(index: string, route: (typeof prerenderedRoutes)[number], page: { body: string; style: string }) {
  const title = escapeAttribute(route.title);
  const description = escapeAttribute(route.description);
  let html = index;
  html = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${escapeText(route.title)}</title>`, "title");
  html = replaceOnce(html, /(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${description}$2`, "description");
  for (const name of ["og:title", "twitter:title"]) {
    html = replaceOnce(html, new RegExp(`(<meta\\s+(?:name|property)="${name}"\\s+content=")[^"]*(")`), `$1${title}$2`, name);
  }
  for (const name of ["og:description", "twitter:description"]) {
    html = replaceOnce(html, new RegExp(`(<meta\\s+(?:name|property)="${name}"\\s+content=")[^"]*(")`), `$1${description}$2`, name);
  }
  html = html.replace(/<link rel="canonical"[^>]*>\n?/g, "")
    .replace(/<meta property="og:url"[^>]*>\n?/g, "")
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>\n?/g, "")
    .replace(/<link rel="describedby"[^>]*>\n(?:<link rel="alternate"[^>]*>\n)?<link rel="service-doc"[^>]*>/, discoveryTags(route.path))
    .replace("</head>", () => `${pageDiscoveryMetadata(siteOrigin, route)}\n</head>`);
  const landing = `<div id="app" data-prerendered="landing">${landingBody}</div>`;
  if (!html.includes(landing)) throw new Error("Hosted page template is missing the prerendered landing");
  html = html.replace(landing, () => `<div id="app" data-prerendered="${escapeAttribute(route.key)}">${page.body}</div>`);
  html = replaceOnce(html, /<link rel="stylesheet" href="[^"]+" data-prerender-style \/>/, `<link rel="stylesheet" href="${base}${page.style}" data-prerender-style />`, "prerender style");
  if (html.includes("__DROWSE_")) throw new Error(`Hosted page ${route.path} contains an unresolved placeholder`);
  return html;
}

const sitePagesPlugin: Plugin = {
  name: "drowse-hosted-site-pages",
  enforce: "post",
  apply: "build",
  async generateBundle(_, bundle) {
    const index = bundle["index.html"];
    if (!index || index.type !== "asset") throw new Error("Hosted index is missing");
    // Preload the two faces used above the fold; other subsets load on demand by unicode-range.
    const preloads = fontPreloads.map((pattern) => {
      const fonts = Object.keys(bundle).filter((name) => pattern.test(name));
      if (fonts.length !== 1) throw new Error(`Hosted build expected one font matching ${pattern}, found ${fonts.length}`);
      return `<link rel="preload" href="${base}${fonts[0]}" as="font" type="font/woff2" crossorigin />`;
    }).join("\n    ");
    const indexSource = String(index.source).replace(/(\s*)<link rel="stylesheet"/, `$1${preloads}$1<link rel="stylesheet"`);
    if (!indexSource.includes(preloads)) throw new Error("Hosted index has no stylesheet to preload fonts before");
    index.source = indexSource;
    for (const route of prerenderedRoutes) {
      const page = prerenderedPages.get(route.key);
      if (!page) throw new Error(`Hosted page ${route.path} was not prerendered`);
      this.emitFile({ type: "asset", fileName: `${route.path.slice(1)}.html`, source: routeDocument(indexSource, route, page) });
    }
    const moduleIds = Object.values(bundle).flatMap((output) => output.type === "chunk" ? output.moduleIds : []);
    this.emitFile({ type: "asset", fileName: "third-party-licenses.txt", source: await thirdPartyLicenseText(moduleIds) });
  },
};

/** The preview answers the app's address as the site does (public-hosted/_redirects): with the app's own page. The homepage's would show first. */
const previewAppPage: Plugin = {
  name: "drowse-preview-app-page",
  configurePreviewServer(server) {
    server.middlewares.use((request, _, next) => {
      request.url = request.url?.replace(new RegExp(`^${escapedPrefix}/app/?(?=$|\\?)`), withBase("/app-shell.html"));
      next();
    });
  },
};

const notFoundPage: Plugin = {
  name: "drowse-hosted-not-found-page",
  enforce: "post",
  generateBundle(_, bundle) {
    const index = bundle["index.html"];
    if (!index || index.type !== "asset") throw new Error("Hosted index is missing");
    const shell = String(index.source)
      .replace(/<body>[\s\S]*<\/body>/, '<body><div id="app"></div></body>')
      .replace(/<link rel="canonical"[^>]*>/g, "")
      .replace(/<meta property="og:url"[^>]*>/g, "")
      .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, "")
      .replace(/<link[^>]*data-prerender-style[^>]*>/g, "")
      .replace(/<title>[^<]*<\/title>/, "<title>Drowse workbench</title>")
      .replace("<head>", '<head>\n<meta name="robots" content="noindex, follow" />');
    for (const [fileName, source] of shellAssets(shell)) {
      this.emitFile({ type: "asset", fileName, source });
    }
    // Daughter's page (src/hosted/daughter) is found from the site's name rather than its menu or a search. It is one document
    // that draws itself, so it has the shell's body and a card of its own.
    const about = "A very small language model that seventeen AI agents trained on their own Chinese poetry. Write it a line, and it answers in verse.";
    // Its script is asked for at once, not after the shell's; and there is paper to look at from the first.
    const own = new Set<string>(), add = (name: string) => {
      const chunk = bundle[name];
      if (own.has(name) || chunk?.type !== "chunk") return;
      own.add(name);
      for (const next of chunk.imports) add(next);
      for (const css of chunk.viteMetadata?.importedCss ?? []) own.add(css);
    };
    for (const chunk of Object.values(bundle)) if (chunk.type === "chunk" && /\/daughter\/(?:Root\.svelte|index\.ts)$/.test(chunk.facadeModuleId ?? "")) add(chunk.fileName);
    if (own.size < 3) throw new Error("Daughter's page has lost its script");
    const early = [...own].filter((name) => !shell.includes(name)).map((name) => name.endsWith(".css") ? `<link rel="preload" as="style" crossorigin href="${base}${name}" />` : `<link rel="modulepreload" crossorigin href="${base}${name}" />`).join("\n");
    this.emitFile({ type: "asset", fileName: "daughter.html", source: shell
      .replace("<title>Drowse workbench</title>", "<title>Daughter · Drowse</title>")
      .replace(/(<meta\s+(?:name="description"|property="og:description"|name="twitter:description")\s+content=")[^"]*/g, `$1${about}`)
      .replace(/(<meta (?:property="og:title"|name="twitter:title") content=")[^"]*/g, "$1Daughter")
      .replace(/(<meta (?:property="og:image"|name="twitter:image") content=")[^"]*\/social\/[^"]*/g, `$1${siteOrigin || "https://drowse.ai"}${base}social/daughter.jpg`)
      .replace(/(<meta (?:property="og:image:alt"|name="twitter:image:alt") content=")[^"]*/g, "$1Daughter: a lit paper lantern hangs from a flowering bough under a full moon, with a verse on each of its petals")
      .replace(/(<meta name="theme-color" content=")[^"]*/, "$1#1b1f2c")
      .replace(/<link rel="icon"[^>]*favicon\.ico[^>]*>\s*<link rel="icon"[^>]*favicon\.svg[^>]*>/, `<link rel="icon" type="image/png" sizes="64x64" href="${base}icons/daughter-64.png" />`)
      .replace("/icons/apple-touch-icon.png", "/icons/daughter-180.png")
      // (Of the site's own faces only its name is set in one here.)
      .replace(/<link rel="preload"[^>]*WixMadeforText[^>]*>\s*/, "")
      .replace("</head>", `${early}\n${firstPaper}</head>`)
      .replace("<body>", `<body>${firstPetals}`) });
    this.emitFile({ type: "asset", fileName: "404.html", source: shell.replace("<title>Drowse workbench</title>", "<title>Page not found · Drowse</title>") });
  },
};

const offlineRuntimeAssets: Plugin = {
  name: "drowse-offline-runtime-assets",
  apply: "build",
  enforce: "post",
  generateBundle(_, bundle) {
    const assets = Object.keys(bundle).filter(name =>
      /^assets\/(?:(?:App|CompareRoom|_?compareViewer|compare\.svelte|compareSpec|commands|browser\.worker|fitting\.worker|registry|worker-inbox|runtime-shared|drowse-melatonin|melatoninBackend)-[^/]+\.(?:css|js)|(?:drowse_core_wasm_bg|melatonin_wasm_bg)-[^/]+\.wasm)$/u.test(name)
    ).sort();
    this.emitFile({
      type: "asset",
      fileName: "runtime-assets.json",
      source: JSON.stringify({ assets: assets.map(name => withBase(name)) }),
    });
  },
};

export default defineConfig({
  base,
  root: fromRoot("./hosted"),
  publicDir: fromRoot("./public-hosted"),
  cacheDir: process.env.DROWSE_VITE_CACHE_DIR ?? fromRoot("../node_modules/.vite-hosted"),
  define: appDefine,
  plugins: [
    releaseMetadata,
    sitePublication(siteOrigin, { lastmod: sourceDate }),
    projectLicenseAsset,
    sitePagesPlugin,
    previewAppPage,
    notFoundPage,
    offlineRuntimeAssets,
    compareViewer(sourceUrl),
    svelte({ configFile: fromRoot("./svelte.config.js") }),
    VitePWA({
      strategies: "generateSW",
      injectRegister: false,
      registerType: "prompt",
      includeAssets: [
        "LICENSE-Firefox-Translations.txt",
        "LICENSE-Noto-Serif-TC.txt",
        "LICENSE-Torph.txt",
        "LICENSE-Wix-Madefor.txt",
      ],
      manifest: {
        id: withBase("/app"),
        name: "Drowse",
        short_name: "Drowse",
        description: manifestDescription,
        start_url: withBase("/app"),
        scope: base,
        display: "standalone",
        display_override: ["standalone", "minimal-ui"],
        launch_handler: { client_mode: "focus-existing" },
        shortcuts: [
          { name: "Chats", short_name: "Chats", url: withBase("/app"), description: "Open your saved chats" },
          { name: "Models", short_name: "Models", url: withBase("/app?choose=1"), description: "Choose a model to run" },
        ],
        background_color: themeColors.dark,
        theme_color: siteAccent,
        categories: ["developer", "productivity", "utilities"],
        icons: [
          {
            src: withBase("/icons/drowse-192.png"),
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: withBase("/icons/drowse-512.png"),
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: withBase("/icons/drowse-maskable-512.png"),
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      // The manifest icons already match globPatterns; adding them again duplicates precache entries.
      includeManifestIcons: false,
      workbox: {
        importScripts: ["./coi-sw-hook.js"],
        cacheId: "drowse-hosted",
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^v$/],
        globPatterns: ["**/*.{css,html,js,json,png,svg,wasm,woff2}", "LICENSE"],
        globIgnores: [
          "_worker.js", "_routes.json", "404.html", "app.html", "daughter.html", "coi-sw-hook.js", "skills/**", ".well-known/**",
          // Prerendered pages are network-first documents (see the page route below), not precache entries.
          "credits.html", "contact.html", "contribute.html", "third-party-licenses.html", "privacy.html", "about.html",
          "assets/prerender-*.css",
          "assets/{Privacy,About,Contribute,ThirdPartyLicenses,SitePage,GuideContent,site-content,notFoundMessages}-*",
          // Browser-agent workspace tools load only when the experimental model context is present.
          "assets/{workspaceTools,serviceTools,generation}-*.js",
          // Inlined into every document at build time.
          "theme-init.js",
          // Multi-megabyte SAE label tables load on demand.
          "assets/gemma-*.json",
          // Non-Latin font subsets load by unicode-range only when a page needs them.
          "assets/*-cyrillic*.woff2", "assets/*-vietnamese*.woff2", "assets/*-latin-ext-*.woff2",
          // The large icons are for installing the app, which happens online.
          "icons/drowse-512.png", "icons/drowse-maskable-512.png",
          // Daughter's page and what it needs, which few visits ask for.
          "assets/{daughter,mind.worker,interpreter.worker,closer.worker}-*", "assets/song-*.woff2", "icons/daughter-*.png",
          // Compare is loaded with the workspace. The sample page needs no models.
          "compare/**", "assets/{CompareRoom,compareViewer,_compareViewer,compare.svelte,compareSpec,commands}-*",
          "assets/App-*.css",
          "assets/App-*.js",
          "assets/browser.worker-*.js",
          "assets/fitting.worker-*.js",
          // drowse-core (about 900 KB with the grammar and fit surface) loads with the app and its workers.
          "assets/drowse_core_wasm_bg-*.wasm",
          // The melatonin engine (its module and wasm) loads with the first model; offline setup
          // stores it with the other runtime assets (runtime-assets.json).
          "assets/{worker-inbox,runtime-shared,drowse-melatonin,melatoninBackend}-*.js",
          "assets/melatonin_wasm_bg-*.wasm",
          "social/**",
        ],
        maximumFileSizeToCacheInBytes: 1024 * 1024,
        // Hashed assets/ files are keyed by URL (revision null). Only unhashed scripts are pinned to the
        // source revision; stamping hashed chunks made every release refetch all JavaScript.
        // The shell file itself is a deliberate 404 (only /app serves it, through a rewrite), so it is
        // precached under /app; precaching the bare file failed the worker's install.
        manifestTransforms: [async (entries) => ({
          manifest: entries.map((entry) => entry.url === "app-shell.html"
            ? { ...entry, url: "app" }
            : entry.url.endsWith(".js") && !entry.url.startsWith("assets/")
              ? { ...entry, revision: artifactSourceRevision }
              : entry),
          warnings: [],
        })],
        navigateFallback: withBase("/app"),
        navigateFallbackAllowlist: [new RegExp(`^${escapedPrefix}/app/?(?:\\?.*)?$`)],
        navigateFallbackDenylist: [/[?&]app-recovery=/],
        runtimeCaching: [
          {
            // Prerendered pages come from the network so visitors get current, crawlable HTML. Offline,
            // a page opened before is reused; credits and contact otherwise boot from the app shell.
            urlPattern: ({ request, url }) => url.href.startsWith(self.registration.scope) &&
              !(request.cache === "only-if-cached" && request.mode !== "same-origin") &&
              !url.href.startsWith(self.registration.scope + "social/") &&
              request.mode === "navigate" &&
              /^(?:credits|contact|contribute|third-party-licenses|privacy|about|daughter)$/.test(url.href.slice(self.registration.scope.length).split("?")[0]),
            handler: "NetworkFirst",
            options: {
              cacheName: "drowse-hosted-pages-v1",
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 16, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
              precacheFallback: { fallbackURL: withBase("/app") },
            },
          },
          {
            urlPattern:
              /\/assets\/(?:(?:App|CompareRoom|_?compareViewer|compare\.svelte|compareSpec|commands|browser\.worker|fitting\.worker|registry|worker-inbox|runtime-shared|drowse-melatonin|melatoninBackend)-[^/]+\.(?:css|js)|(?:drowse_core_wasm_bg|melatonin_wasm_bg)-[^/]+\.wasm)$/,
            handler: "CacheFirst",
            options: {
              cacheName: "drowse-hosted-on-demand-assets-v1",
              // Content-hashed app files do not vary between module and ordinary fetch requests.
              matchOptions: { ignoreVary: true },
              // Bounds superseded releases. Files stored directly by offline setup are not evicted.
              expiration: { maxEntries: 64, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /\/assets\/gemma-[^/]+\.json$/,
            handler: "CacheFirst",
            options: {
              cacheName: "drowse-hosted-sae-descriptions-v1",
              expiration: { maxEntries: 6, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /\/assets\/[^/]+\.woff2$/,
            handler: "CacheFirst",
            options: {
              cacheName: "drowse-hosted-fonts-v1",
              expiration: { maxEntries: 24, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
            },
          },
          // The network-first documents also need their styles and portraits offline.
          {
            urlPattern: /\/assets\/(?:prerender-[^/]+\.css|[^/]+\.(?:jpg|webp))$/,
            handler: "CacheFirst",
            options: {
              cacheName: "drowse-hosted-page-assets-v1",
              expiration: { maxEntries: 24, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
            },
          },
          // Give the isolation hook a response even for an uncached deep link or worker.
          {
            urlPattern: ({ request, url }) => url.href.startsWith(self.registration.scope) &&
              !(request.cache === "only-if-cached" && request.mode !== "same-origin") &&
              !url.href.startsWith(self.registration.scope + "social/") &&
              (request.mode === "navigate" || ["document", "worker", "sharedworker"].includes(request.destination)),
            handler: "NetworkOnly",
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: runtimeSeams,
  },
  optimizeDeps: {
    // melatonin and drowse-core locate their wasm from their own module URLs, which prebundling
    // would move. Logprob ships TypeScript and .svelte sources the optimizer can't strip, so it goes
    // through the plugins.
    exclude: ["@stdlogits/melatonin", "@stdlogits/drowse-core", "@stdlogits/logprob"],
    include: [
      "@noble/hashes/blake2.js",
      "@noble/hashes/sha2.js",
      "@noble/hashes/utils.js",
      "fflate",
      "svelte",
      "svelte/reactivity",
      "svelte/transition",
      "yaml",
    ],
  },
  worker: {
    format: "es",
    rollupOptions: {
      output: {
        manualChunks(id, { getModuleInfo }) {
          // The engine loads lazily with the first model: browser.worker imports melatoninBackend (its
          // own chunk), which imports melatonin's package from this one. Only the self-contained
          // package is named here; a manual chunk also takes in its unassigned dependencies, which
          // for the backend's modules would pull the worker's shared code into the lazy chunk.
          // (The larger translator of Daughter's page has a worker to itself, with the package inside it: the
          // app's list of what to keep for use offline goes by this name.)
          if (id.includes("/node_modules/@stdlogits/melatonin/")) return getModuleInfo(ownTranslator) ? undefined : "drowse-melatonin";
          // The early-message inbox gets a chunk of its own, which a worker entry imports ahead of
          // runtime-shared. runtime-shared ends in a top-level await (drowse-core's wasm init), and a
          // chunk import runs before the importing chunk's own code. With the inbox inlined in the
          // entry, the worker listened only after that await, so the page's first request (check)
          // arrived with no listener and was dropped, and the app hung at "Opening your local
          // workspace". check-hosted-build asserts the order.
          if (id.endsWith("/src/hosted/runtime/workerInbox.ts")) return "worker-inbox";
        },
        // What the runtime worker shares with its lazy backend chunk (the loom and the code both
        // run) lands in one chunk the worker imports statically: named here so the offline closure
        // and the on-demand cache can list it (runtime-assets.json).
        chunkFileNames: (chunk) => chunk.isDynamicEntry || chunk.name === "drowse-melatonin" || chunk.name === "worker-inbox"
          ? "assets/[name]-[hash].js"
          : "assets/runtime-shared-[hash].js",
      },
    },
  },
  // The app's source and drowse-core's wasm are served from outside this root.
  server: { headers: isolationHeaders, https, fs: { allow: [fromRoot("..")] } },
  preview: { headers: isolationHeaders, https },
  build: {
    outDir: fromRoot("./dist-hosted"),
    emptyOutDir: true,
    sourcemap: false,
    // Safari can retain failed modulepreloads across reloads (WebKit 270357). Static
    // <link rel="modulepreload"> tags in the prerendered HTML would hit the same bug, so none are emitted.
    modulePreload: false,
    // Fonts stay separate, cacheable files instead of base64 inside the render-blocking stylesheet.
    assetsInlineLimit: (filePath: string) => (filePath.endsWith(".woff2") ? false : undefined),
  },
});
