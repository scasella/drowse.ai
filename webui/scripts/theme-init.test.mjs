// The hosted pages' pre-paint script (public-hosted/theme-init.js) is Logprob's theme preflight with
// the same key, look to open in and semantics, plus the browser theme colour and quiet view transitions. It runs on
// the same inputs as Logprob's own preflight and must leave the page in the same state.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { themeInitScript } from "./site-publication.mjs";
import { themeColors } from "./site-metadata.mjs";
import { repositoryPath } from "./repository.mjs";

const [hosted, logprob, index, theme, tokens] = await Promise.all([
  readFile("public-hosted/theme-init.js", "utf8"),
  readFile("../node_modules/@stdlogits/logprob/src/theme-preflight.js", "utf8"),
  readFile("hosted/index.html", "utf8"),
  readFile(repositoryPath("webui/src/lib/theme.ts"), "utf8"),
  readFile("../node_modules/@stdlogits/logprob/src/styles/tokens.css", "utf8"),
]);

const KEY = "drowse.theme";
assert.ok(index.includes(`<script src="%BASE_URL%theme-init.js" data-logprob-theme-key="${KEY}" data-logprob-theme-home="dark"></script>`), "index.html names the theme key and the look it opens in");
assert.match(theme, new RegExp(`THEME_STORAGE_KEY = "${KEY.replace(".", "\\.")}"`), "createTheme keeps the theme under the same key");
assert.match(theme, /home: "dark"/, "and opens in the same look");

/** Runs a pre-paint script against a fake document; returns what it left behind. */
function run(source, stored, { blocked = false } = {}) {
  const root = { dataset: {} };
  const meta = { content: themeColors.dark };
  const listeners = {};
  let quieted = 0;
  runInNewContext(source, {
    localStorage: { getItem: key => { if (blocked) throw new Error("blocked"); return key === KEY ? stored : null; } },
    window: { addEventListener: (name, handler) => { listeners[name] = handler; } },
    document: {
      currentScript: { getAttribute: name => name === "data-logprob-theme-key" ? KEY : name === "data-logprob-theme-home" ? "dark" : null },
      documentElement: root,
      activeViewTransition: { ready: { catch() { quieted += 1; } } },
      querySelector: selector => selector.includes("theme-color") ? meta : null,
    },
  });
  return { theme: root.dataset.theme, color: meta.content, listeners, quieted };
}

for (const [stored, blocked] of [["light"], ["dark"], [null], ["auto"], ["invalid"], ["dark", true]]) {
  const page = run(hosted, stored, { blocked });
  const reference = run(logprob, stored, { blocked });
  assert.equal(page.theme, reference.theme, `stored ${stored}${blocked ? " (storage blocked)" : ""}: same data-theme as Logprob's preflight`);
  const wanted = stored === "light" && !blocked ? "light" : "dark";
  assert.equal(page.theme, wanted, `stored ${stored}: the page opens ${wanted}, whatever the system has`);
  assert.equal(page.color, themeColors[wanted], "and the browser's own bar with it");
  assert.equal(typeof page.listeners.pageswap, "function", "skipped page transitions are handled before the app mounts");
  assert.equal(typeof page.listeners.pagereveal, "function");
  assert.equal(page.quieted, 1, "a view transition already running is quieted");
}

// The theme colours are Logprob's paper in each theme.
const paper = selector => tokens.slice(tokens.indexOf(selector)).match(/--paper:\s*(#[0-9a-f]{6})/i)[1].toLowerCase();
assert.deepEqual(themeColors, { light: paper(":root {"), dark: paper(':root[data-theme="dark"]') });
assert.ok(hosted.includes(themeColors.light), "theme-init.js paints Logprob's light paper");
assert.ok(!hosted.includes(themeColors.dark), "each page names its own dark paper");

// Inlined at build with its digest in the CSP.
const { source, cspSource } = await themeInitScript();
assert.equal(source, hosted.trim());
assert.match(cspSource, /^'sha256-[A-Za-z0-9+/]+=*'$/);
console.log("Theme: Logprob's preflight semantics, shared key, paper theme colours, quiet view transitions and the CSP digest passed");
