<script lang="ts">
  import { stripBase, withBase } from "../basePath";
  // The homepage, and the app over it from the moment somebody opens it: the one page becomes the other (../landing/crossing),
  // with no load in between. Anything that isn't a plain press opens /app as a page of its own, as a link does.
  import { onMount, tick, type Component } from "svelte";
  import type { HostedShellController } from "../../lib/shell";
  import type { Home } from "../landing/crossing";
  import Landing from "./Landing.svelte";
  import PwaUpdatePrompt from "./PwaUpdatePrompt.svelte";

  let { controller }: { controller?: HostedShellController } = $props();
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  let App = $state.raw<Component<{ controller?: HostedShellController }> | null>(null), home = $state(true), opening = false;

  type Parts = [typeof import("./HostedRoot.svelte"), typeof import("../runtime/networkState"), typeof import("../landing/crossing"), typeof import("../../lib/river/stage.svelte"), typeof import("./modelShapes"), typeof import("./entryMemory")];
  let loading: Promise<Parts> | null = null;
  const load = (): Promise<Parts> => (loading ??= Promise.all([import("./HostedRoot.svelte"), import("../runtime/networkState"), import("../landing/crossing"), import("../../lib/river/stage.svelte"), import("./modelShapes"), import("./entryMemory")]));
  /** Somebody may press it soon: what it takes is fetched, and made ready to draw with. */
  function near(hand: ReturnType<Home["hand"]>): void { void load().then(([, , , { pictures }, { shapeOf }, { readEntryMemory }]) => {
    if (!home || opening) return;
    // (With the lights of the model that is most likely shown there.)
    const { layers, each, attention } = shapeOf(readEntryMemory()?.lastModelVariantId ?? (matchMedia("(max-width: 820px), (pointer: coarse)").matches ? "gemma3-270m" : "gemma3-1b"));
    pictures.take({ layers, units: [each, attention, 0] }); pictures.ready(); hand?.ready?.();
  }).catch(() => { loading = null; }); }

  async function open(parts: Home): Promise<void> {
    if (opening) return;
    opening = true;
    let got: Parts;
    // (A tab from before a deploy asks for files that have gone since: the page is loaded, and brings its own.)
    try { got = await load(); } catch { location.assign(withBase("/app")); return; }
    const [{ default: Root }, { startHostedNetworkStateTracking }, { cross }] = got, down = scrollY;
    history.pushState(null, "", withBase("/app"));
    startHostedNetworkStateTracking();
    App = Root;
    await tick();
    parts.shell.style.top = `${-down}px`; parts.shell.style.setProperty("--down", `${down}px`);
    scrollTo({ top: 0, behavior: "instant" });
    await cross(parts, parts.shell.parentElement!);
    home = false;
    await tick();
    if (!document.activeElement || document.activeElement === document.body) document.querySelector<HTMLElement>("#app h1")?.focus({ preventScroll: true });
  }
  /** Back to the homepage is a page of its own again: the app has a model in hand, and lets go of it as any page does that is left. */
  function back(event: PopStateEvent): void {
    // (And forward to the app, after the homepage has been loaded again, is not to one that is here.)
    if (stripBase(location.pathname) !== (App ? "/" : "/app")) return;
    event.stopImmediatePropagation();
    location.reload();
  }
  // (Before the app hears of it.)
  onMount(() => { addEventListener("popstate", back, true); return () => removeEventListener("popstate", back, true); });
</script>

<!-- (That it is ready offline is said here only to somebody who is: the first thing seen is the sea.) -->
{#if !App}<PwaUpdatePrompt showOfflineReady={offline} />{/if}
{#if home}<Landing onnear={near} onopen={(parts) => void open(parts)} going={App !== null} />{/if}
{#if App}<App {controller} />{/if}
