/// <reference types="vite/client" />
import { stripBase } from "../src/hosted/basePath";
import { enableIsolation } from "../src/hosted/runtime/serviceWorker";
import { hydrate, mount } from "svelte";
import {
  againAfterMs,
  chunkLoadFailureMessage,
  completeChunkRecovery,
  isChunkLoadError,
  recoverFromChunkLoadError,
  reloadHostedApp,
  reloadInstructions,
  appRefreshSafetyMessage,
} from "../src/hosted/runtime/chunkRecovery";
import { startTheme } from "../src/lib/theme";
import { initializeInputModality } from "../src/lib/inputModality";
import { keepPlace } from "../src/lib/keepPlace";
import { watchStillPointer } from "../src/lib/stillPointer";
import { browserAsks, offerScript, startTools } from "../src/lib/webmcp/loader";
import { followThemeColor } from "../src/hosted/ui/themeColor.svelte";
// Logprob first (its faces, tokens and base), then the dashboard's globals, then the site's own.
import "@stdlogits/logprob/logprob.css";
import "../src/lib/style/global.css";
import "./site.css";

// Private browsing can deny registration or session storage.
void enableIsolation().catch(() => {});

const target = document.getElementById("app");
if (!target) throw new Error("drowse hosted: #app element missing in index.html");
startTheme();
followThemeColor();
initializeInputModality();
watchStillPointer();
keepPlace();
// The page's tools (lib/webmcp) load at once only in a browser that asks a page for them.
const toolsStarted = browserAsks() ? startTools().catch(() => undefined) : undefined;
const path = stripBase(window.location.pathname).replace(/\/+$/, "") || "/";
// Indexing policy lives in the static HTML: prerendered pages are indexable, while the app shell
// and the not-found page already carry `noindex, follow`.

let controller: import("../src/lib/shell").HostedShellController | undefined;
let component = null;
let props = {};
// Matches the `data-prerendered` key written by scripts/prerender-hosted.mjs for this route.
let prerenderedKey: string | null = path === "/" ? "landing" : path.slice(1);
let bootstrapError: unknown = null;
try {
  const searchParams = /* @__PURE__ */ new URLSearchParams(window.location.search);
  const layoutFixture = import.meta.env.DEV && ["1", "instruments", "base"].includes(searchParams.get("layoutFixture") ?? "");
  if (
    import.meta.env.DEV &&
    searchParams.get("layoutFixture") === "setup"
  ) {
    const [{ createFixtureHostedRuntime }, { createShellController }] = await Promise.all([
      import("../src/hosted/runtime/fixtureHostedRuntime"),
      import("./shell-controller"),
    ]);
    controller = createShellController(createFixtureHostedRuntime(searchParams.get("fixtureInstruments") === "1"));
  }
  if (
    import.meta.env.DEV &&
    searchParams.get("fixture") === "1"
  ) {
    const fixtureSaeAvailable =
      searchParams.get("fixtureSae") !== "0";
    const fixtureSlowGeneration = searchParams.get("fixtureSlow") === "1";
    const [{ createWorkerFixtureRuntime }, { createShellController }] = await Promise.all([
      import("../src/hosted/runtime/workerFixtureRuntime"),
      import("./shell-controller"),
    ]);
    controller = createShellController(undefined, {
      runtimeFactory: (options) => createWorkerFixtureRuntime({
        ...options,
        saeAvailable: fixtureSaeAvailable,
        slowGeneration: fixtureSlowGeneration,
      }),
    });
  }

  if (layoutFixture) {
    prerenderedKey = null;
    const [
      { createFixtureHostedRuntime },
      { installHostedController, installRuntimeCapabilities, installRuntimeClient },
    ] = await Promise.all([
      import("../src/hosted/runtime/fixtureHostedRuntime"),
      import("../src/lib/runtime/registry"),
    ]);
    // `instruments` installs the R lens and SAE packs; `fixtureInstruments=1` adds them to another
    // layout fixture (the base model's).
    const fixture = createFixtureHostedRuntime(
      searchParams.get("layoutFixture") === "instruments" || searchParams.get("fixtureInstruments") === "1",
      searchParams.get("layoutFixture") === "base",
    );
    const capabilities = await fixture.controller.check();
    installRuntimeClient(fixture.runtime);
    installRuntimeCapabilities(capabilities);
    installHostedController(fixture.controller);
    component = (await import("../src/App.svelte")).default;
  } else if (path === "/") {
    component = (await import("../src/hosted/ui/LandingRoot.svelte")).default;
  } else if (path === "/credits") {
    component = (await import("../src/hosted/ui/Credits.svelte")).default;
  } else if (path === "/contact") {
    component = (await import("../src/hosted/ui/Contact.svelte")).default;
  } else if (path === "/privacy") {
    component = (await import("../src/hosted/ui/pages/Privacy.svelte")).default;
  } else if (path === "/about") {
    component = (await import("../src/hosted/ui/pages/About.svelte")).default;
  } else if (path === "/contribute") {
    component = (await import("../src/hosted/ui/pages/Contribute.svelte")).default;
  } else if (path === "/third-party-licenses") {
    component = (await import("../src/hosted/ui/pages/ThirdPartyLicenses.svelte")).default;
  } else if (path === "/app") {
    const [{ default: HostedRoot }, { startHostedNetworkStateTracking }] = await Promise.all([
      import("../src/hosted/ui/HostedRoot.svelte"),
      import("../src/hosted/runtime/networkState"),
    ]);
    startHostedNetworkStateTracking();
    component = HostedRoot;
    props = { controller };
  } else if (path === "/daughter") {
    component = (await import("../src/hosted/daughter/Root.svelte")).default;
  } else {
    component = (await import("../src/hosted/ui/NotFound.svelte")).default;
  }
} catch (error) {
  if (!await recoverFromChunkLoadError(error, "bootstrap")) { console.error(error); bootstrapError = error; }
}

function mountReplacingPrerender(component: Parameters<typeof mount>[0], props: Record<string, unknown>) {
  // Remounting discards the static DOM, so carry keyboard focus and the URL fragment across.
  const active = document.activeElement instanceof HTMLElement && target!.contains(document.activeElement)
    ? document.activeElement : null;
  const focusId = active?.id || null;
  const focusHref = !focusId && active instanceof HTMLAnchorElement ? active.getAttribute("href") : null;
  target!.replaceChildren();
  const mounted = mount(component, { target: target!, props });
  queueMicrotask(() => {
    const focus = focusId
      ? document.getElementById(focusId)
      : focusHref ? target!.querySelector<HTMLElement>(`a[href="${CSS.escape(focusHref)}"]`) : null;
    focus?.focus({ preventScroll: true });
    const fragment = decodeURIComponent(window.location.hash.slice(1));
    if (fragment) document.getElementById(fragment)?.scrollIntoView();
  });
  return mounted;
}

await toolsStarted;
if (path === "/app" && component) offerScript();
let app = null;
if (component) {
  completeChunkRecovery("bootstrap");
  const prerendered = target.getAttribute("data-prerendered");
  if (prerendered !== null && prerendered === prerenderedKey) {
    // The static markup was rendered from this exact component and props: adopt it in place.
    app = hydrate(component, { target, props });
  } else if (prerendered !== null) {
    app = mountReplacingPrerender(component, props);
  } else {
    app = mount(component, { target, props });
  }
} else if (bootstrapError) {
  if (target.hasAttribute("data-prerendered")) target.replaceChildren();
  const message = document.createElement("main");
  const heading = document.createElement("h1");
  const detail = document.createElement("p");
  const actions = document.createElement("div");
  const guidance = document.createElement("p");
  const safety = document.createElement("p");
  const status = document.createElement("p");
  const reload = document.createElement("button");
  heading.textContent = "Drowse could not open";
  detail.textContent = isChunkLoadError(bootstrapError)
    ? chunkLoadFailureMessage
    : "Reload the page and try again.";
  reload.type = "button";
  reload.textContent = "Reload Drowse";
  const tryAgain = async (): Promise<void> => {
    reload.disabled = true;
    reload.textContent = "Refreshing app…";
    status.textContent = "Checking for current app files…";
    try {
      await reloadHostedApp("bootstrap");
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "The app could not refresh. Please try again.";
      reload.disabled = false;
      reload.textContent = "Try reloading again";
    }
  };
  reload.addEventListener("click", () => void tryAgain());
  // (Right after a release what is missing now is there a little later.)
  let left = 6;
  const byItself = (): void => {
    const wait = againAfterMs();
    if (wait === null || left-- <= 0) return;
    status.textContent = "Drowse tries again by itself in a few seconds.";
    setTimeout(() => { if (!reload.disabled) void tryAgain().then(byItself); }, wait);
  };
  if (isChunkLoadError(bootstrapError)) byItself();
  actions.className = "bootstrap-error-actions";
  guidance.className = "bootstrap-error-guidance";
  guidance.textContent = reloadInstructions();
  safety.className = "bootstrap-error-safety";
  safety.textContent = appRefreshSafetyMessage;
  status.setAttribute("role", "status");
  actions.append(reload, safety);
  message.className = "bootstrap-error";
  heading.id = "bootstrap-error-title";
  message.setAttribute("aria-labelledby", heading.id);
  message.append(heading, detail, actions, guidance, status);
  target.append(message);
}
export default app;
