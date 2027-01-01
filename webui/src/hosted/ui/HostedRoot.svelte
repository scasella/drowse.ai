<script lang="ts">
  import { stripBase, withBase } from "../basePath";
  import { onDestroy, onMount, tick, type Component } from "svelte";
  import { IN, OUT, fadeIn, fadeOut, rise, startViewTransition } from "@stdlogits/logprob";
  import { keptMode } from "../../lib/appMode";
  import { createShellController } from "../../../hosted/shell-controller";
  import { attachTools } from "../../lib/webmcp/loader";
  import { registerPageActions } from "../../lib/webmcp/lifecycle";
  import {
    installHostedController,
    installRuntimeCapabilities,
    installRuntimeClient,
  } from "../../lib/runtime/registry";
  import HostedApp from "./HostedApp.svelte";
  import HostedHome from "./HostedHome.svelte";
  import DoorHeader from "./DoorHeader.svelte";
  import { begun, compareIntent, view } from "./door.svelte";
  import { carry, gather, passes, settled } from "./passover";
  import { leaveSteps, stepOf } from "../../lib/viewSteps";
  import { handover } from "../../lib/handover.svelte";
  import Sheet from "../../lib/ink/Sheet.svelte";
  import { pictures } from "../../lib/river/stage.svelte";
  import PwaUpdatePrompt from "./PwaUpdatePrompt.svelte";
  import { conversationLibrary, flushConversationAutosave } from "../../lib/stores/savedConversations.svelte";
  import type { SavedConversationSummary } from "../../lib/conversationLibrary";
  import type { HostedShellController, HostedShellSnapshot } from "../../lib/shell";
  import { APP_FILES_MISSING, userFacingError } from "../../lib/runtime/userFacingError";
  import {
    chunkLoadFailureMessage,
    completeChunkRecovery,
    isChunkLoadError,
    recoverFromChunkLoadError,
    reloadHostedApp,
  } from "../runtime/chunkRecovery";
  import {
    forgetEntryModel,
    readEntryMemory,
    rememberCompletedOnboarding,
  } from "./entryMemory";
  import {
    clearConversationOpen,
    peekConversationOpen,
    queueConversationOpen,
  } from "../../lib/conversationOpen";

  type EntryView = "resolving" | "home" | "models";
  type HistoryMode = "push" | "replace";
  interface EntryHistoryState {
    drowseConversation?: { id: string; modelId: string };
  }

  let { controller }: { controller?: HostedShellController } = $props();
  const appController = $derived(controller ?? createShellController());
  /** The app. It is put up behind the page that lets it in, and shown once it stands there. */
  let Workbench = $state<Component<{ onhome?: () => Promise<void>; onmodels?: () => Promise<void>; onready?: () => void }> | null>(null);
  let shown = $state(false);
  let page: HTMLElement | null = $state(null), app: HTMLElement | null = $state(null);
  let workbenchError = $state<string | null>(null);
  let workbenchNeedsReload = $state(false);
  let workbenchReloading = $state(false);
  let runtimeRecovery = $state<string | null>(null);
  let shellSnapshot = $state<HostedShellSnapshot | null>(null);
  let entryView: EntryView = $state("resolving");
  // (How much of the window a scrollbar takes: where a page has none, its header stands as wide as where there is one.)
  if (typeof document !== "undefined") document.documentElement.style.setProperty("--bar", `${Math.min(20, Math.max(0, innerWidth - document.documentElement.getBoundingClientRect().width))}px`);
  let loadingStatus = $state("One moment");
  let firstRun = $state(true);
  let runtimeDialog: HTMLElement | null = $state(null);
  let dialogInitialFocus: HTMLButtonElement | null = $state(null);
  let allowingTakeover = $state(false);
  let preparingPwaUpdate = $state(false);
  let returningHome = $state(false);
  let disposed = false;
  let reloading = false;
  let focusedDialogKey: string | null = null;
  let previousFocus: HTMLElement | null = null;
  let restoreFocusOnClose = true;
  let workbenchPromise: Promise<void> | null = null;
  let viewNonce = $state(0);
  let installedModelIds: Set<string> | null = null;
  let fetched = false;
  const initialUrl = new URL(window.location.href);
  let shownEntry = `${initialUrl.pathname}${initialUrl.search}`;
  const requestedModelPicker = initialUrl.searchParams.get("choose") === "1";
  const requestedWorkbenchReopen = initialUrl.searchParams.get("reopen") === "1";
  const takeoverPhase = $derived(shellSnapshot?.takeover?.phase ?? "idle");
  const takeoverReason = $derived(shellSnapshot?.takeover?.reason ?? null);
  const downloadActive = $derived(
    ["requesting_persistence", "downloading", "cancelling"].includes(shellSnapshot?.download.phase ?? "idle"),
  );
  const takeoverForDownload = $derived(
    downloadActive || /\bdownloading\b/u.test(takeoverReason ?? ""),
  );
  const dialogKey = $derived(
    runtimeRecovery !== null
      ? "recovery"
      : takeoverPhase === "idle"
        ? null
        : takeoverPhase,
  );
  const dialogOpen = $derived(dialogKey !== null);
  const route = $derived(shown ? "workbench" : shellSnapshot === null ? "resolving" : entryView);
  const routeKey = $derived(`${route}:${viewNonce}`);
  let routeMounted = $state(false);
  $effect(() => {
    // The shell's views name themselves; the workbench is the app, as the dashboard's own
    // index.html titles it (in the site's casing).
    if (route === "resolving") document.title = "Opening workspace · Drowse";
    else if (route === "workbench") document.title = "Drowse";
  });

  /** A page comes up a little, and goes at once; over the app it takes its time, for the app is what is seen through it. */
  const enter = (node: Element) => rise(node, { duration: routeMounted ? IN : 0 });
  const leave = (node: Element) => (shown ? passes(node) : fadeOut(node, { duration: routeMounted ? OUT : 0 }));

  /** The app stands behind this page: it is let through. */
  async function show(): Promise<void> {
    if (shown || !app || !page) return;
    await settled(app);
    if (disposed || shown || !Workbench || !app || !page) return;
    const typing = page.contains(document.activeElement) && document.activeElement?.matches("textarea");
    if (begun.text.trim() || typing) handover.give(begun.text);
    begun.text = "";
    carry(page, app);
    // (Scrolled down or not, it stays where it is while it goes. The app begins at the top.)
    if (scrollY > 0) { page.style.top = `${-scrollY}px`; page.classList.add("scrolled"); }
    pictures.present();
    gather(page, app, page.parentElement!);
    shown = true;
    routeMounted = true;
    await tick();
    window.scrollTo({ top: 0, behavior: "instant" });
    if (!typing && !app?.contains(document.activeElement)) app?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
  }
  /** The app is taken down. */
  function put(): void {
    Workbench = null;
    shown = false;
    void tick().then(() => pictures.present());
  }
  /** Its model is gone from under it, taken over by another tab or let go of in the app: the models are shown, where it was. */
  async function letGo(): Promise<void> {
    if (disposed || reloading || !Workbench) return;
    try { await flushConversationAutosave(); } catch { /* (It keeps what it had.) */ }
    await leaveSteps();
    put();
    showModels(undefined, undefined, "replace");
    await tick();
    document.querySelector<HTMLElement>(".app-shell h1")?.focus({ preventScroll: true });
  }

  const FOCUSABLE = [
    "button:not([disabled])",
    "[href]",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    '[tabindex]:not([tabindex="-1"])',
  ].join(",");

  $effect(() => {
    const nextKey = dialogKey;
    if (nextKey === focusedDialogKey) return;
    const wasOpen = focusedDialogKey !== null;
    focusedDialogKey = nextKey;
    if (nextKey !== null) {
      if (!wasOpen) {
        previousFocus = document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
        restoreFocusOnClose = nextKey === "requested";
      }
      void tick().then(() => {
        if (!disposed && focusedDialogKey === nextKey) {
          (dialogInitialFocus ?? runtimeDialog)?.focus();
        }
      });
      return;
    }
    const target = previousFocus;
    previousFocus = null;
    if (wasOpen && restoreFocusOnClose) {
      queueMicrotask(() => {
        if (!disposed && focusedDialogKey === null && target?.isConnected) {
          target.focus();
        }
      });
    }
  });

  function reloadToOnboarding(): void {
    if (disposed || reloading) return;
    reloading = true;
    const url = new URL(withBase("/app"), window.location.href);
    const currentUrl = new URL(window.location.href);
    if (currentUrl.searchParams.get("fixture") === "1") {
      url.searchParams.set("fixture", "1");
      for (const key of ["fixtureSae", "fixtureSlow"]) {
        const value = currentUrl.searchParams.get(key);
        if (value !== null) url.searchParams.set(key, value);
      }
    }
    if (currentUrl.searchParams.get("choose") === "1") {
      url.searchParams.set("choose", "1");
    } else if (currentUrl.searchParams.get("reopen-after-unload") === "1") {
      url.searchParams.set("reopen", "1");
    }
    window.location.replace(url.href);
  }

  function prepareWorkbenchUrl(): void {
    const url = new URL(window.location.href);
    url.searchParams.delete("choose");
    url.searchParams.delete("model");
    url.searchParams.delete("reopen-after-unload");
    url.searchParams.set("reopen", "1");
    const trial = compareIntent(url.searchParams);
    if (trial) {
      url.searchParams.delete("compare");
      url.hash = trial === "calibrate" ? "/compare/calibrate" : "/compare/replies";
    }
    window.history.replaceState(window.history.state, "", url);
    shownEntry = entryKey();
  }

  // The path and query of the history entry on screen. The workbench's rooms are hash routes
  // (drowse's rooms store pushes #/lens, #/artifacts/build, ...), so a history step that keeps
  // the path and query is a room move the dashboard's router follows, not a shell move.
  function entryKey(href: string = window.location.href): string {
    const url = new URL(href);
    return `${url.pathname}${url.search}`;
  }

  // User-initiated Chats/Models moves add a history entry so Back returns to
  // the previous view instead of leaving the app. Reaching the URL already
  // shown replaces the entry, so repeated clicks never stack duplicates.
  // The shell's views have no rooms: a room's hash left from the workbench
  // would otherwise reopen the next workbench in that room.
  function commitEntryUrl(url: URL, mode: HistoryMode, state: EntryHistoryState | null): void {
    url.hash = "";
    if (mode === "push" && url.href !== window.location.href) {
      window.history.pushState(state, "", url);
    } else {
      window.history.replaceState(state ?? window.history.state, "", url);
    }
    shownEntry = entryKey();
  }

  function showModels(
    modelVariantId?: string,
    conversation?: SavedConversationSummary,
    mode: HistoryMode = "push",
  ): void {
    if (conversation) queueConversationOpen(conversation.id, conversation.modelId);
    else clearConversationOpen();
    const url = new URL(window.location.href);
    url.searchParams.delete("reopen");
    url.searchParams.delete("reopen-after-unload");
    url.searchParams.set("choose", "1");
    if (modelVariantId) url.searchParams.set("model", modelVariantId);
    else url.searchParams.delete("model");
    commitEntryUrl(url, mode, conversation
      ? { drowseConversation: { id: conversation.id, modelId: conversation.modelId } }
      : {});
    startViewTransition(() => { entryView = "models"; });
  }

  function showHome(mode: HistoryMode = "push"): void {
    clearConversationOpen();
    const url = new URL(window.location.href);
    url.searchParams.delete("choose");
    url.searchParams.delete("model");
    url.searchParams.delete("reopen");
    url.searchParams.delete("reopen-after-unload");
    commitEntryUrl(url, mode, {});
    startViewTransition(() => { entryView = "home"; });
  }

  function focusPageHeading(): void {
    const heading = document.querySelector<HTMLElement>(".page-route h1");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }

  function onPopState(event: PopStateEvent): void {
    if (disposed || reloading) return;
    const url = new URL(window.location.href);
    // (After a reload the browser still takes the homepage before it for a step of this page, which doesn't have it: it is loaded.)
    if (stripBase(url.pathname).replace(/\/+$/, "") !== "/app") { window.location.reload(); return; }
    if (entryView === "resolving") return;
    // A view of the app from before it was closed: there is nothing to show of it.
    if (!Workbench && stepOf(event.state)) { window.history.back(); return; }
    const target: EntryView = url.searchParams.get("choose") === "1" ? "models" : "home";
    const sameEntry = entryKey(url.href) === shownEntry;
    shownEntry = entryKey(url.href);
    // (The models' own page of all of them is a step in the same place, which it follows by itself.)
    if (sameEntry && !Workbench) return;
    if (Workbench) {
      if (sameEntry) return;
      if (!returningHome) void returnToChats(target === "models" ? "models" : "chats");
      return;
    }
    const pending = (event.state as EntryHistoryState | null)?.drowseConversation;
    if (target === "models" && pending) queueConversationOpen(pending.id, pending.modelId);
    else clearConversationOpen();
    // The models view reads ?model= when it mounts; remount it when only the
    // query changed so Back/Forward between two deep links stays accurate.
    if (target === entryView) {
      viewNonce += 1;
      void tick().then(focusPageHeading);
    }
    entryView = target;
  }

  function onBeforeUnload(event: BeforeUnloadEvent): void {
    if (!downloadActive || reloading || preparingPwaUpdate) return;
    event.preventDefault();
    event.returnValue = "";
  }

  function trackRemovedModels(snapshot: HostedShellSnapshot): void {
    if (snapshot.phase !== "supported") return;
    const installed = new Set(snapshot.models.filter(model => model.installed).map(model => model.id));
    const previous = installedModelIds;
    installedModelIds = installed;
    if (!previous) return;
    const replacement = [...installed][0] ?? null;
    for (const id of previous) {
      if (!installed.has(id) && snapshot.models.some(model => model.id === id)) {
        forgetEntryModel(id, replacement);
      }
    }
  }

  function enterPage(event: Event): void {
    (event.currentTarget as HTMLElement).inert = false;
    if (!routeMounted) return;
    (event.currentTarget as HTMLElement).classList.add("page-entering");
    window.scrollTo({ top: 0, behavior: "instant" });
    const heading = (event.currentTarget as HTMLElement).querySelector("h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }

  async function returnToChats(destination: "chats" | "models" = "chats"): Promise<void> {
    if (returningHome) return;
    const modelVariantId = shellSnapshot?.runtime.modelVariantId ?? shellSnapshot?.selectedModelVariantId;
    returningHome = true;
    try {
      await appController.prepareForReload();
      await flushConversationAutosave();
      await leaveSteps();
      put();
      if (destination === "models") showModels(modelVariantId ?? undefined, undefined, "replace");
      else showHome("replace");
      await tick();
      document.querySelector<HTMLElement>(destination === "models" ? ".app-shell h1" : ".home-shell h1")?.focus({ preventScroll: true });
    } finally {
      returningHome = false;
    }
  }

  async function resolveEntryView(): Promise<void> {
    const memory = readEntryMemory();
    let hasSavedChats = false;
    try { hasSavedChats = await conversationLibrary.hasAny(); } catch { /* (Then nothing is known of them.) */ }
    // Whoever has chats and never chose a view opens in the one they know, as the app itself has it.
    if (hasSavedChats && keptMode() === null) view.mode = "technical";
    if (disposed || !appController) return;
    // Returning visitors see their chats right away. The device check keeps
    // running in the background; the chats page gates every open on it.
    const knownReturning = memory !== null || hasSavedChats;
    const checking = appController.check();
    if (knownReturning && !requestedModelPicker && !requestedWorkbenchReopen) {
      firstRun = false;
      entryView = "home";
      await checking;
      return;
    }
    await checking;
    if (disposed) return;
    const checked = appController.current();
    const installedModel = checked.models.find((model) => model.setupComplete);
    const returning = knownReturning || installedModel !== undefined;
    if (!memory && installedModel) rememberCompletedOnboarding(installedModel.id);
    firstRun = !returning;

    // On an active-chat reload (?reopen=1), reopen the installed model directly without flashing
    // the model picker; fall back to Models only if opening fails.
    if (requestedWorkbenchReopen && returning && !requestedModelPicker) {
      const targetModel =
        checked.models.find((m) => m.setupComplete && m.id === memory?.lastModelVariantId) ??
        installedModel ??
        null;
      if (targetModel && checked.runtime.available) {
        loadingStatus = targetModel.name;
        void appController.open(targetModel.id).catch(() => {
          if (!disposed && !Workbench) entryView = "models";
        });
        return;
      }
    }

    entryView = requestedModelPicker || requestedWorkbenchReopen || !returning
      ? "models"
      : "home";
  }

  function denyTakeover(): void {
    if (takeoverPhase !== "requested") return;
    appController?.denyBusyTakeover();
  }

  async function allowTakeover(): Promise<void> {
    if (!appController || takeoverPhase !== "requested") return;
    allowingTakeover = true;
    restoreFocusOnClose = false;
    await appController.allowBusyTakeover();
    allowingTakeover = false;
    if (Workbench) await letGo();
  }

  async function prepareForPwaUpdate(): Promise<void> {
    await appController?.prepareForReload();
  }

  function onPwaApplyingChange(applying: boolean): void {
    preparingPwaUpdate = applying;
    if (
      !applying &&
      Workbench &&
      appController?.current().runtime.phase === "unloaded"
    ) {
      void letGo();
    }
  }

  function onDialogKeydown(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      denyTakeover();
      return;
    }
    if (event.key !== "Tab" || !runtimeDialog) return;
    const focusable = [...runtimeDialog.querySelectorAll<HTMLElement>(FOCUSABLE)]
      .filter((element) => element.offsetParent !== null);
    if (focusable.length === 0) {
      event.preventDefault();
      runtimeDialog.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (
      event.shiftKey &&
      (active === first || active === runtimeDialog || !runtimeDialog.contains(active))
    ) {
      event.preventDefault();
      last.focus();
    } else if (
      !event.shiftKey &&
      (active === last || !runtimeDialog.contains(active))
    ) {
      event.preventDefault();
      first.focus();
    }
  }

  /** What the app runs on is told to it before any of it is loaded. */
  function install(): boolean {
    const capabilities = appController.capabilities();
    if (!capabilities) return false;
    installRuntimeClient(appController.runtimeClient());
    installRuntimeCapabilities(capabilities);
    installHostedController(appController.hostedController());
    return true;
  }

  async function mountWorkbench(): Promise<void> {
    if (!appController?.capabilities() || Workbench || workbenchPromise) return;
    workbenchPromise = (async () => {
      workbenchError = null;
      workbenchNeedsReload = false;
      try {
        install();
        const component = (await import("../../App.svelte")).default;
        if (!disposed) {
          if (appController.current().runtime.phase === "ready") {
            pictures.prepare();
            Workbench = component;
            completeChunkRecovery("workbench");
            // The models view clears its choice from the query as it opens the workbench, and a
            // recovery reload's marker leaves it just above: read the entry once both are gone.
            shownEntry = entryKey();
          } else entryView = "models";
        }
      } catch (error) {
        if (
          await recoverFromChunkLoadError(
            error,
            "workbench",
            () => appController.prepareForReload(),
          )
        ) return;
        workbenchNeedsReload = isChunkLoadError(error);
        workbenchError = workbenchNeedsReload
          ? chunkLoadFailureMessage
          : userFacingError(
              error,
              "The workbench could not open. Reopen the model and try again.",
            );
        // (On the way straight back into a chat nothing else is shown yet to say it on.)
        if (entryView === "resolving") entryView = "models";
      }
    })();
    try {
      await workbenchPromise;
    } finally {
      workbenchPromise = null;
    }
  }

  async function retryWorkbench(): Promise<void> {
    if (!workbenchNeedsReload) return mountWorkbench();
    if (workbenchReloading) return;
    workbenchReloading = true;
    try {
      await reloadHostedApp("workbench", async () => {
        await appController.prepareForReload();
        await flushConversationAutosave();
      });
    } catch (error) {
      workbenchError = userFacingError(error, "The app could not refresh. Please try again.");
      workbenchReloading = false;
    }
  }

  onMount(() => {
    if (!appController) return;
    const disposeTools = attachTools((tools) => tools.mountHostedWebMcp(appController));
    const disposeActions = registerPageActions({
      state: () => ({ route, recovery: runtimeRecovery ?? workbenchError }),
      home: () => Workbench ? returnToChats("chats") : showHome(),
      models: () => Workbench ? returnToChats("models") : showModels(),
      leave: async url => {
        returningHome = true;
        try {
          await appController.prepareForReload();
          await flushConversationAutosave();
          window.setTimeout(() => window.location.assign(url), 0);
        } catch (error) {
          returningHome = false;
          throw error;
        }
      },
      retry: retryWorkbench, allowTakeover, denyTakeover,
    });
    let mended = false;
    const unsubscribe = appController.subscribe((snapshot) => {
      shellSnapshot = snapshot;
      trackRemovedModels(snapshot);
      // The app's own files come with the model's, so that nothing has to be waited for once it is open.
      if (!fetched && (["requesting_persistence", "downloading"].includes(snapshot.download.phase) || snapshot.runtime.phase === "loading")) {
        // (What goes wrong here goes wrong again when the app is opened, and is told then.)
        try { if (install()) { fetched = true; void import("../../App.svelte").catch(() => {}); } } catch { fetched = true; }
      }
      if (snapshot.runtime.phase === "ready") {
        const modelVariantId = snapshot.runtime.modelVariantId ?? snapshot.selectedModelVariantId;
        if (modelVariantId) rememberCompletedOnboarding(modelVariantId);
        firstRun = false;
        prepareWorkbenchUrl();
        runtimeRecovery = null;
        void mountWorkbench();
      } else if (Workbench && snapshot.runtime.phase === "failed") {
        runtimeRecovery = snapshot.runtime.reason;
      } else if (!mended && ((snapshot.runtime.phase === "failed" && snapshot.runtime.reason === APP_FILES_MISSING) || (snapshot.phase === "failed" && snapshot.detail === APP_FILES_MISSING))) {
        // (A page that was open while a new version came out, or that the browser had kept from the one before, asks for an
        // engine that is gone, and would each time it is told to try again. Loaded anew it is the new version, with the
        // model that has been downloaded.)
        mended = true;
        void recoverFromChunkLoadError(new Error("load failed for module"), "workbench", () => appController.prepareForReload());
      } else if (
        Workbench &&
        snapshot.runtime.phase === "unloaded" &&
        !allowingTakeover &&
        !preparingPwaUpdate &&
        !returningHome
      ) {
        void letGo();
      }
    });
    void resolveEntryView();
    window.addEventListener("popstate", onPopState);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      unsubscribe(); disposeTools(); disposeActions();
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  });

  onDestroy(() => {
    disposed = true;
    appController?.dispose();
  });
</script>


<div class="hosted-background" inert={dialogOpen}>
  <PwaUpdatePrompt
    showOfflineReady={!Workbench}
    {downloadActive}
    onPauseDownload={() => appController.cancelDownload()}
    onPrepareReload={prepareForPwaUpdate}
    onApplyingChange={onPwaApplyingChange}
  />

  <div class="route-stage">
  <!-- (One for all the pages: words that are on their way when one gives way to another go on.) -->
  <Sheet />
  {#if Workbench}
    <div bind:this={app} class="app-route" class:under={!shown} inert={!shown || returningHome} out:fadeOut|global={{ duration: OUT }}>
      <Workbench onhome={() => returnToChats()} onmodels={() => returnToChats("models")} onready={() => void show()} />
    </div>
  {/if}
  {#if !shown}
  {#key routeKey}
  <div bind:this={page} class="page-route" class:over={Workbench !== null} data-route={route}
    in:enter|global
    out:leave|global
    onintrostart={enterPage}
    onintroend={(event) => {
      if (event.currentTarget.dataset.route !== "resolving") routeMounted = true;
      event.currentTarget.classList.remove("page-entering");
    }}
    onoutrostart={(event) => { event.currentTarget.inert = true; }}
  >
  {#if entryView === "resolving" || shellSnapshot === null}
    <div class="entry-loading">
      <DoorHeader controller={appController} places={false} />
      <main aria-busy="true" aria-live="polite"><h1>{loadingStatus}</h1></main>
    </div>
  {:else if entryView === "home"}
    <div class="home-route">
      <HostedHome
        controller={appController}
        snapshot={shellSnapshot}
        onChooseModels={showModels}
        onChats={focusPageHeading}
        {workbenchError}
        {workbenchNeedsReload}
        {workbenchReloading}
        onRetryWorkbench={() => void retryWorkbench()}
      />
    </div>
  {:else}
    <HostedApp
      controller={appController}
      {firstRun}
      onBack={() => showHome()}
      {workbenchError}
      {workbenchNeedsReload}
      {workbenchReloading}
      onRetryWorkbench={() => void retryWorkbench()}
    />
  {/if}
  </div>
  {/key}
  {/if}
  </div>
</div>

{#if dialogOpen}
  <div
    class="runtime-dialog-backdrop"
    in:fadeIn
    out:fadeOut
  >
    <div
      bind:this={runtimeDialog}
      class="runtime-dialog" data-catch
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="runtime-dialog-title"
      aria-describedby="runtime-dialog-description"
      aria-busy={takeoverPhase === "allowing"}
      tabindex="-1"
      onkeydown={onDialogKeydown}
      in:fadeIn
      out:fadeOut
      onintrostart={(event) => { event.currentTarget.inert = false; }}
      onoutrostart={(event) => { event.currentTarget.inert = true; }}
    >
      {#key dialogKey}
        <div
          class="runtime-dialog-content"
          in:fadeIn
          out:fadeOut
        >
          {#if runtimeRecovery}
            <h1 id="runtime-dialog-title">Reload Drowse to recover</h1>
            <div id="runtime-dialog-description">
              <p>{runtimeRecovery}</p>
              <p>Your model and your saved chat stay on this device.</p>
            </div>
            <div class="runtime-dialog-actions">
              <button
                bind:this={dialogInitialFocus}
                type="button"
                class="dw-button"
                onclick={() => reloadToOnboarding()}
              >Reload Drowse</button>
            </div>
          {:else if takeoverPhase === "requested"}
            <h1 id="runtime-dialog-title">{takeoverForDownload ? "Another tab wants to take over this download" : "Another tab wants to use the GPU"}</h1>
            <div id="runtime-dialog-description">
              <p>{takeoverReason}</p>
              <p>{takeoverForDownload
                ? "Pause the download here and let the other tab continue. Files already downloaded are kept."
                : "This stops the current task and moves the model to the other tab."}</p>
            </div>
            <div class="runtime-dialog-actions">
              <button
                bind:this={dialogInitialFocus}
                type="button"
                class="dw-quiet"
                onclick={denyTakeover}
              >Keep working here</button>
              <button
                type="button"
                class="dw-button"
                onclick={() => void allowTakeover()}
              >{takeoverForDownload ? "Let it go on there" : "Let it have the model"}</button>
            </div>
          {:else}
            <h1 id="runtime-dialog-title">Moving the model to the other tab</h1>
            <div id="runtime-dialog-description" role="status" aria-live="polite">
              <p>{takeoverReason}</p>
              <p>Drowse stops the current task and unloads the model here. Then it goes back to setup.</p>
            </div>
          {/if}
        </div>
      {/key}
    </div>
  </div>
{/if}

<style>
  .hosted-background { display: contents; }

  .route-stage { position: relative; display: grid; min-width: 0; }
  .route-stage > :global(*) { grid-area: 1 / 1; min-width: 0; }
  .page-route, .home-route { min-width: 0; }
  /* (The app is laid out behind the page that lets it in, as large as it is going to be, and seen through it as it goes.) */
  .under { position: fixed; inset: 0; overflow: hidden; }
  .over { position: relative; z-index: 40; background: var(--paper); pointer-events: none; }
  .over:global(.scrolled) { position: fixed; inset: 0; bottom: auto; }

  .entry-loading { min-height: 100dvh; }
  /* (Where the model's name is going to stand.) */
  .entry-loading main { padding: var(--name-top) var(--gutter) 0; }
  .entry-loading h1 { margin: 0; color: var(--ink); font: 600 var(--name-size)/1.06 var(--display); letter-spacing: -0.02em; text-align: center; outline: 0; }

  /* A dialog over the page: the dashboard's scrim and a paper sheet, no line or shadow. */
  .runtime-dialog-backdrop {
    position: fixed;
    inset: 0;
    z-index: 10000;
    display: grid;
    place-items: center;
    padding: max(var(--s5), env(safe-area-inset-top)) max(var(--s5), env(safe-area-inset-right)) max(var(--s5), env(safe-area-inset-bottom)) max(var(--s5), env(safe-area-inset-left));
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--veil);
    -webkit-backdrop-filter: blur(8px);
    backdrop-filter: blur(8px);
  }
  .runtime-dialog { width: min(100%, 520px); padding: var(--s6); border-radius: var(--r-row); background: var(--paper); color: var(--ink2); }
  .runtime-dialog:focus { outline: none; }
  .runtime-dialog-content { display: grid; gap: var(--s4); min-width: 0; }
  .runtime-dialog h1 { color: var(--ink); font: var(--type-heading); letter-spacing: -0.02em; }
  .runtime-dialog-content > div { display: grid; gap: var(--s3); }
  .runtime-dialog-actions { display: flex; flex-wrap: wrap; gap: var(--s2); margin-top: var(--s2); }
  @media (prefers-reduced-transparency: reduce) { .runtime-dialog-backdrop { background: var(--wash2); } }
  @media (max-width: 720px) {
    .runtime-dialog-backdrop { align-items: end; padding: var(--s4) 0 0; }
    .runtime-dialog { width: 100%; padding: var(--s5) var(--s4) max(var(--s5), env(safe-area-inset-bottom)); border-radius: var(--r-row) var(--r-row) 0 0; }
    .runtime-dialog-actions > :global(button) { flex: 1 1 auto; }
  }
</style>
