// Compile the same result panels as the dashboard into one offline document.
// No session, network requests, credentials, runtime imports or remote assets.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

import { sourceRepositoryUrl, withBase } from "./base-path.mjs";

const root = resolve(import.meta.dirname, "..");
async function buildViewer(sourceUrl) {
  const result = await build({
    root, configFile: false, publicDir: false, logLevel: "warn", plugins: [svelte()],
    build: {
      write: false,
      sourcemap: false,
      lib: { entry: resolve(root, "src/report/main.ts"), name: "Report", formats: ["iife"] },
    },
  });
  const output = [result].flat().flatMap(r => r.output);
  const assets = output.filter(o => o.type === "asset");
  const chunks = output.filter(o => o.type === "chunk");
  if (assets.length !== 1 || !assets[0].fileName.endsWith(".css") || chunks.length !== 1 ||
      chunks[0].imports.length || chunks[0].dynamicImports.length) {
    throw new Error("The report must have exactly one script and one style sheet.");
  }
  const css = assets[0].source;
  const js = chunks[0].code;
  if (Object.keys(chunks[0].modules).some(path => /\/src\/lib\/(stores|runtime|webmcp)\//u.test(path)) ||
      /<\/script|fetch\(|WebSocket|XMLHttpRequest/iu.test(js) ||
      /<\/style|url\((?!["']?data:)/iu.test(css)) {
    throw new Error("Offline report contains a runtime dependency or unexpected tag.");
  }
  const licenses = await Promise.all([
    "../LICENSE", "../node_modules/svelte/LICENSE.md", "../node_modules/@stdlogits/logprob/src/fonts/LICENSE-Wix-Madefor.txt",
  ].map(file => readFile(resolve(root, file), "utf8")));
  const digest = createHash("sha256").update(js).digest("base64");
  const template = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Drowse experiment</title>
<style>${css}</style></head>
<body><div id="viewer">Open a saved Drowse report with JavaScript enabled to inspect the results.</div>
<footer style="text-align:center;padding:16px" class="meta"><a href="${sourceUrl}" target="_blank" rel="noreferrer">Drowse source code</a> · AGPL v3 or later</footer>
<script type="application/json" id="report-data">__DROWSE_STUDY_DATA__</script>
<script>${js}</script>
<template id="licenses"><pre>Drowse and Logprob (AGPL-3.0), Svelte (MIT), Wix Madefor (OFL).
${licenses.join("\n").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/[ \t]+$/gmu, "")}
</pre></template>
</body></html>
`;
  return { template, js };
}

// The full offline template is an on-demand module. The small recorded tour
// uses the same compiled code in an external file to honor the site's CSP.
export function compareViewer(sourceUrl = sourceRepositoryUrl()) {
  const id = "\0compareViewer.js";
  let built;
  const viewer = () => built ??= buildViewer(sourceUrl);
  async function example() {
    const { template, js } = await viewer();
    const sha = createHash("sha256").update(js).digest("hex").slice(0,16);
    const name = `compare/viewer-${sha}.js`;
    const data = JSON.parse(await readFile(resolve(root, "src/report/gemma3-270m.json"), "utf8"));
    const html = template
      .replace(/script-src 'sha256-[^']+'/, "script-src 'self'")
      .replace("<title>Drowse experiment</title>", `<title>Drowse Compare · Blind review and token traces</title><meta name="description" content="Pick an answer before you see the recipe. Inspect token probabilities, trace steering through layers and check held-out prompts on your device.">`)
      .replace('<div id="viewer">', `<div id="viewer" data-demo data-root="${withBase("/")}">`)
      .replace("__DROWSE_STUDY_DATA__", () => JSON.stringify(data).replaceAll("<", "\\u003c"))
      .replace(`<script>${js}</script>`, `<script src="${withBase(name)}"></script>`);
    return { html, js, name };
  }
  return {
    name: "drowse-compare-viewer",
    resolveId(source) { if (source === "virtual:compareViewer") return id; },
    async load(source) {
      if (source === id) return `export default ${JSON.stringify((await viewer()).template)};`;
    },
    async generateBundle() {
      const { html, js, name } = await example();
      this.emitFile({ type: "asset", fileName: name, source: js });
      this.emitFile({ type: "asset", fileName: "compare/index.html", source: html });
    },
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const path = request.url?.split("?")[0];
        if (!path?.startsWith(withBase("compare/"))) return next();
        try {
          const { html, js, name } = await example();
          if (path === withBase("compare/")) response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
          else if (path === withBase(name)) response.writeHead(200, { "Content-Type": "text/javascript" }).end(js);
          else next();
        } catch (error) { next(error); }
      });
    },
  };
}
