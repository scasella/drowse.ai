import { svelte } from "@sveltejs/vite-plugin-svelte";
import { compareViewer } from "./scripts/compare-viewer.mjs";
import { defineConfig } from "vite";
import { runtimeSeams } from "./runtime-seams.ts";

// Ad-hoc Vite servers in scripts/ (createServer without a configFile) resolve this file, so the
// dashboard's modules load with its plugins and runtime seams. The site builds from
// vite.hosted.config.ts.
export default defineConfig({
  plugins: [svelte(), compareViewer()],
  // Logprob ships TypeScript and .svelte sources for the product to compile; the dependency
  // optimizer can't strip the types out of its .svelte.ts modules, so it goes through the plugins.
  optimizeDeps: { exclude: ["@stdlogits/logprob"] },
  resolve: { alias: runtimeSeams },
  build: { outDir: "dist-local", emptyOutDir: true },
});
