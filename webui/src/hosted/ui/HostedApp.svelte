<script lang="ts">
  import { withBase } from "../basePath";
  import OfflineVerifier from "../../lib/witness/OfflineVerifier.svelte";
  // The models: the first page of a first visit, and where another model is fetched later. Whoever has none sees one that
  // suits the device, by itself on one screen; while it comes in they can write to it, and ask for a recorded reply to read
  // or for how the app is to look. All the models there are stand on a page of their own, where whoever has some begins.
  import { onMount, tick } from "svelte";
  import { Expander, Icon, expand, fadeIn, fadeOut, reducedMotion, tips } from "@stdlogits/logprob";
  import { registerModelPicker } from "../../lib/webmcp/lifecycle";
  import { clearConversationOpen, peekConversationOpen } from "../../lib/conversationOpen";
  import { conversationLibrary } from "../../lib/stores/savedConversations.svelte";
  import type { HostedCheckState, HostedShellController } from "../../lib/shell";
  import { appRefreshSafetyMessage, reloadInstructions } from "../runtime/chunkRecovery";
  import { formatBytes } from "../../lib/format/bytes";
  import Sample from "../sample/Sample.svelte";
  import Arrival from "./Arrival.svelte";
  import { APP_FILES_MISSING } from "../../lib/runtime/userFacingError";
  import { checkAgain } from "./checkAgain";
  import DoorHeader from "./DoorHeader.svelte";
  import ModelRows from "./ModelRows.svelte";
  import OnItsWay from "./OnItsWay.svelte";
  import Over from "./Over.svelte";
  import { Door, compareIntent, onlyTexts, view } from "./door.svelte";
  import { FOLDS, calm, fold, pictureOf } from "./fold";
  import { lookOfButton, type Look } from "./become";
  import { recoveryGuidance } from "./guidance";

  let { controller, firstRun = true, onBack, onChats, workbenchError = null, workbenchNeedsReload = false, workbenchReloading = false, onRetryWorkbench }: {
    controller: HostedShellController;
    firstRun?: boolean;
    onBack?: () => void;
    onChats?: () => void;
    workbenchError?: string | null;
    workbenchNeedsReload?: boolean;
    workbenchReloading?: boolean;
    onRetryWorkbench?: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally (a page is one visit's, to its last frame: the app it lets in calls it no longer the first)
  const first = firstRun;
  const query = new URL(window.location.href).searchParams;
  const compare = compareIntent(query);
  /** The model is open: the page's address says so, for when it is loaded again. */
  function opened(): void {
    const url = new URL(window.location.href);
    url.searchParams.delete("choose");
    url.searchParams.delete("model");
    url.searchParams.set("reopen", "1");
    if (url.hash === "#all") url.hash = "";
    window.history.replaceState(window.history.state, "", url);
  }
  // svelte-ignore state_referenced_locally (and one shell's)
  const door = new Door(controller, { first, compare: !!compare, wanted: query.get("model"), reopen: query.get("reopen") === "1", onopen: opened });
  onMount(() => { const stop = door.start(), off = registerModelPicker((id) => door.choose(id)); return () => { stop(); off(); }; });
  $effect(() => { document.title = "Models · Drowse"; });
  /** A chat that is to be opened with the model, once it is here. */
  let chat = $state<string | null>(null);
  onMount(() => { const id = peekConversationOpen()?.id; if (id) void conversationLibrary.get(id).then(({ name }) => { chat = name; }).catch(() => {}); });
  const forget = (id: string) => { if (id !== query.get("model")) { clearConversationOpen(); chat = null; } };

  const { step, model } = $derived(door);
  /** One model has the page to itself: it is the first, or it is on its way. */
  const one = $derived(step === "checking" || step === "unable" || (model !== null && (first || compare || !model.setupComplete || door.moving || step === "stuck")));
  const failed = $derived(door.snapshot.phase === "unsupported" || door.snapshot.phase === "failed");
  // (A first visit has to fetch what runs the models. What failed says nothing of that.)
  const guidance = $derived(step === "unable" && !navigator.onLine ? "Drowse needs the internet for its first visit. After that it opens without it." : door.snapshot.catalogError ?? (failed && door.snapshot.detail !== APP_FILES_MISSING ? `${door.snapshot.detail} ${recoveryGuidance(door.runtimeClass, door.apple)}` : door.snapshot.detail));

  /** All of them are being looked through. The address says so, so that the browser's own way back leads out of it. */
  const ALL = "#all";
  let listed = $state(location.hash === ALL);
  const alone = $derived(one && !(listed && door.models.length > 0));
  function all(): void { if (!listed) { history.pushState(history.state, "", ALL); void turn(true); } }
  function back(): void { if (location.hash === ALL) history.replaceState(history.state, "", location.pathname + location.search); void turn(false); }
  /** One of the two pages becomes the other: the model's row is what the model's page folds up into and opens out of. (./fold) */
  let main: HTMLElement, arrival: Arrival | null = $state(null), turning = false, turns = 0;
  let folded = $state.raw<{ picture: DOMRect | null; button: Look | null } | null>(null);
  const rowOf = () => main.querySelector<HTMLElement>(`.models > li[data-model="${CSS.escape(door.chosen ?? "")}"]`);
  async function turn(to: boolean, pressed: HTMLElement | null = null): Promise<void> {
    const was = alone, first = main.querySelector<HTMLElement>(":scope > .page:not([data-left])"), own = ++turns;
    if (reducedMotion() || !first) { listed = to; scrollTo({ top: 0 }); return; }
    calm();
    const box = first.getBoundingClientRect(), down = scrollY, row = was ? null : rowOf(), leaves = arrival;
    folded = to ? null : { picture: pictureOf(row), button: pressed && lookOfButton(pressed) };
    turning = true; listed = to; await tick(); turning = false;
    const next = main.querySelector<HTMLElement>(":scope > .page:not([inert])");
    if (alone === was || !next || next === first) { scrollTo({ top: 0 }); return; }
    // (What is left stays where it was seen, and takes no room.)
    if ("left" in next.dataset) arrival?.spread();
    first.dataset.left = ""; first.ariaHidden = "true"; delete next.dataset.left; next.ariaHidden = null;
    first.querySelector("h1")?.removeAttribute("id"); next.querySelector("h1")!.id = "models-title";
    next.style.cssText = "";
    Object.assign(first.style, { position: "fixed", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px` });
    // (The bar over it comes back as the page is at its top again: what goes makes room for it.)
    if (down > 0) first.style.maskImage = `linear-gradient(transparent ${52 - box.top}px, #000 ${84 - box.top}px)`;
    scrollTo({ top: 0 });
    const its = row ?? rowOf();
    fold(first, next, { row: its, opens: !to, holder: first.closest<HTMLElement>(".route-stage") ?? document.body, button: !pressed });
    if (to) leaves?.gather(pictureOf(its));
    if (document.activeElement === document.body || first.contains(document.activeElement)) next.querySelector<HTMLElement>("#models-title")?.focus({ preventScroll: true });
    setTimeout(() => { if (own === turns) { folded = null; calm(); } }, 1000);
  }
  /** (The page that is left is there until the other stands. Otherwise one simply gives way to the other.) */
  const stays = (_node: Element) => ({ duration: turning ? FOLDS : 0 }), arrives = (el: Element) => (turning ? { duration: 0 } : fadeIn(el, { duration: 240 }));
  /** The row of the model that is on its way is on the screen, and says it all. */
  let listing = $state<boolean | null>(null);
  const percent = $derived(`${Math.floor(door.share * 100)}%`);
  /** The recorded reply is read, over the page. */
  let over = $state(false);
  $effect(() => { if (step === "opening") over = false; });
  async function get(id: string, pressed: HTMLElement | null = null): Promise<void> {
    forget(id); door.choose(id);
    if (location.hash === ALL) history.replaceState(history.state, "", location.pathname + location.search);
    void turn(false, pressed); await tick(); void door.get();
  }
  function open(id: string, fresh: boolean): void { forget(id); void door.open({ id, fresh }); }

  const CHECKED: Record<HostedCheckState, string> = { pending: "Waiting", running: "Checking", pass: "Ready", warn: "Not sure", fail: "Missing" };
  const passed = $derived(door.snapshot.checks.filter(({ state }) => state === "pass").length);
  const asks = typeof navigator.storage?.persist === "function";
  const heard = $derived(
    step === "coming" ? `${model?.name} is downloading.` : step === "stopping" ? "Pausing the download." : step === "paused" ? "The download is paused." : step === "opening" ? `Opening ${model?.name}.`
    : step === "checking" ? "Checking this device." : door.snapshot.phase === "supported" ? "This device is ready." : "",
  );
  const alarm = $derived(failed ? door.snapshot.detail : step === "failed" ? `The download stopped. ${door.snapshot.download.reason}` : step === "stuck" ? door.snapshot.runtime.reason : "");
</script>

{#snippet checks(again: boolean)}
  <Expander label={step === "checking" || !door.snapshot.checks.length ? "Checking this device" : `${passed} of ${door.snapshot.checks.length} checks passed`} open={failed && again}>
    <ul class="checks">{#each door.snapshot.checks as check (check.id)}<li class:bad={check.state === "fail"}><span><b>{check.label}</b><small>{check.detail}</small></span><em>{CHECKED[check.state]}</em></li>{/each}</ul>
    {#if again}<button type="button" class="dw-quiet" disabled={door.loading} onclick={() => void checkAgain(controller)}>Check again</button>{/if}
  </Expander>
{/snippet}

<!-- (A browser that has shown the way back itself, under a finger, has shown it.) -->
<svelte:window onpopstate={(event) => { const to = location.hash === ALL; if (to === listed) return; if (event.hasUAVisualTransition) listed = to; else void turn(to); }} />
<a class="skip-link" href="#models">Skip to the models</a>
<div class="app-shell" inert={over} use:tips>
  <DoorHeader {controller} current="models" places={!first} texts={onlyTexts(door.snapshot.models)} onChats={onChats ?? onBack} onModels={all} />
  <main id="models" bind:this={main}>
    <div class="sr-only" role="status" aria-live="polite">{heard}</div>
    <div class="sr-only" role="alert">{alarm}</div>

    {#if workbenchError}
      <section class="broke" data-catch role="alert" in:fadeIn out:fadeOut>
        <div><strong>The app could not open.</strong><p>{workbenchError}</p>{#if workbenchNeedsReload}<p>{appRefreshSafetyMessage} {reloadInstructions()}</p>{/if}</div>
        <button type="button" class="dw-button" disabled={workbenchReloading} onclick={onRetryWorkbench}>{workbenchReloading ? "Loading again" : workbenchNeedsReload ? "Load the page again" : "Try again"}</button>
      </section>
    {/if}

    {#if alone}
      <div class="page" in:arrives out:stays>
        <Arrival bind:this={arrival} {door} {chat} {compare} {folded} live={!over} {guidance} onothers={all} onread={() => { over = true; }}>
          {#snippet missing()}
            <div class="missing">
              {@render checks(false)}
              <a class="dw-quiet" href={withBase("/compare/")}>Try a recorded comparison without WebGPU</a>
              <Expander label="Verify a witness bundle"><OfflineVerifier /></Expander>
            </div>
          {/snippet}
        </Arrival>
      </div>
    {:else}
      <div class="page all" in:arrives out:stays>
        <section aria-labelledby="models-title">
          {#if one}<button type="button" class="to" onclick={back}><Icon name="left" size={16} />{model?.name ?? "Back"}</button>{/if}
          <h1 id="models-title" tabindex="-1">Models</h1>
          <p class="lead">Smaller ones come sooner and need less memory. Larger ones usually answer better.</p>
          {#if door.told}<p class="told" data-catch role="status" transition:expand>{door.told}</p>{/if}
          {#if door.error}<p class="told" data-catch role="alert" transition:expand>{door.error}</p>{/if}
          <ModelRows {door} bind:seen={listing} under={2} onget={(id, pressed) => void get(id, pressed)} onopen={open} />
        </section>
        <section class="device" aria-label="This device">
          <Expander label="Verify a witness bundle"><OfflineVerifier /></Expander>
          <Expander label={door.snapshot.storage?.availableBytes == null ? "This device" : `This device has ${formatBytes(door.snapshot.storage.availableBytes)} free`} openLabel="This device">
            <div class="facts">
              {#if door.snapshot.storage}
                <div class="fact"><span><b>Room</b><small>{door.snapshot.storage.availableBytes == null ? "This browser doesn't say how much there is." : `${formatBytes(door.snapshot.storage.availableBytes)} free for models and chats`}</small></span></div>
                <div class="fact"><span><b>Storage</b><small>{door.loose ? door.refused ? "The browser said no for now. It may clear models and chats when it runs low on room. Keep a backup of your chats." : asks ? "The browser may clear models and chats when it runs low on room." : "The browser may clear models and chats when it runs low on room, so keep a backup of your chats." : "Protected. The browser won't clear it by itself."}{door.apple && door.loose ? " Adding Drowse to the Home Screen of an iPhone or iPad helps. Chats and models don't move there, so back up first." : ""}</small></span>
                  {#if door.loose && asks && !door.refused}<button type="button" class="dw-quiet" disabled={door.busy} onclick={() => void door.protect()}>Protect it</button>{/if}</div>
              {/if}
              {@render checks(true)}
            </div>
          </Expander>
        </section>
      </div>
    {/if}
  </main>
</div>

{#if over}
  <Over title="A recorded reply" lead="Qwen3 1.7B wrote it. Press any word to see what else it could have said there and how it came to that word." onclose={() => { over = false; }}><Sample technical={view.mode === "technical"} /></Over>
{/if}

{#if !alone && listing === false && (door.moving || step === "paused" || step === "failed")}
  <OnItsWay what="{step === "opening" ? "Opening " : step === "coming" || step === "asking" ? "Downloading " : ""}{model?.name}" much={step === "opening" ? "" : step === "paused" ? `Paused at ${percent}` : step === "failed" ? "The download stopped" : door.wait ? `${percent} · ${door.wait} left` : door.left === "Downloading" ? percent : door.left} share={step === "opening" ? null : door.share} onpress={back} />
{/if}

<style>
  .skip-link { position: fixed; left: 16px; top: 12px; z-index: 60; padding: 10px 18px; border-radius: 20px; background: var(--ink); color: var(--paper); font: var(--type-control); translate: 0 -80px; }
  .skip-link:focus { translate: 0; }
  .app-shell { min-height: 100dvh; }
  main { display: grid; grid-template-columns: minmax(0, 1fr); }
  /* (The same column as the chats, and the same heading in the same place: going from one to the other, only what is listed changes.) */
  .all { box-sizing: border-box; width: min(100%, calc(880px + 2 * var(--gutter))); margin: 0 auto; padding: clamp(20px, 6vh, 60px) var(--gutter) 112px; }
  .to { display: inline-flex; align-items: center; gap: 6px; height: 40px; margin: 0 0 20px -12px; padding: 0 16px 0 10px; border: 0; border-radius: 20px; background: none; color: var(--ink2); font: var(--type-control); cursor: pointer; }
  @media (hover: hover) { .to:hover { background: var(--wash); color: var(--ink); } }
  h1 { margin: 0; color: var(--ink); font: 600 clamp(32px, 3.6vw, 46px)/1.12 var(--display); letter-spacing: -0.018em; outline: 0; }
  .lead { max-width: 40em; margin: 12px 0 36px; color: var(--ink2); font: 400 17px/28px var(--text); text-wrap: pretty; }
  .told { margin: 0 0 16px; padding: 12px 18px; border-radius: 18px; background: color-mix(in oklab, var(--tint) 10%, var(--paper)); color: var(--ink); font: 500 15px/22px var(--text); }
  .broke { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; box-sizing: border-box; width: calc(min(100%, var(--page)) - 2 * var(--gutter)); margin: 12px auto 0; padding: 18px 22px; border-radius: 22px; background: var(--wash); color: var(--ink2); font: 500 15px/22px var(--text); }
  .broke strong { color: var(--ink); }
  .broke p { margin: 4px 0 0; }
  .device { max-width: 720px; margin-top: 56px; }
  .facts { display: grid; gap: 12px; padding: 8px 0 4px; }
  .missing { width: min(100%, 560px); margin-top: 20px; }
  .missing :global(.toggle) { justify-self: center; }
  .fact { display: flex; align-items: center; justify-content: space-between; gap: 20px; min-height: 56px; }
  b { display: block; color: var(--ink); font: 600 16px/23px var(--text); }
  small { display: block; color: var(--ink2); font: 500 15px/22px var(--text); text-wrap: pretty; }
  .checks { display: grid; gap: 14px; margin: 8px 0 18px; padding: 0; list-style: none; }
  .checks li { display: flex; justify-content: space-between; gap: 20px; }
  .checks em { flex: none; color: var(--ink3); font: 500 14.5px/23px var(--text); }
  .checks .bad em { color: var(--ink); font-weight: 600; }
  @media (max-width: 720px), (max-height: 520px) { .to { margin-bottom: 12px; } .lead { font-size: 16px; line-height: 26px; margin-bottom: 24px; } .device { margin-top: 44px; } }
</style>
