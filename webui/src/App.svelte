<script lang="ts">
  import { withBase } from "./hosted/basePath";
  // The dashboard shell, drawn in Logprob: the header (the drowse mark, the rooms as tabs, the model
  // pill, search and the theme), then the room you are in. The workbench is home (Thread | Page |
  // Inspector); Units, Lens and Probes read the conversation, Artifacts prepares what they read
  // with, and Model is the model's facts: rooms beside it, as routes (#/lens, #/artifacts/lenses).
  // On a narrow screen the rooms are a row of their own under the header, which scrolls sideways.
  // Tools that are neither a room nor a selection open as a dialog over the page.
  import { onMount, tick } from "svelte";
  import { Icon, IconButton, Segmented, ThemeButton, fadeIn, fadeOut, rise, tips } from "@stdlogits/logprob";
  import { theme } from "./lib/theme";
  import { ends } from "./lib/ends";
  import { checkReadingData } from "./lib/stores/readingData.svelte";
  import { APP_MODES } from "./lib/appMode";
  import { registerWorkspaceController } from "./lib/workspaceController";
  import { attachTools, refreshTools } from "./lib/webmcp/loader";
  import { sessionState } from "./lib/stores/session.svelte";
  import { attachPersistence } from "./lib/stores/persistence.svelte";
  import { manifoldJobs } from "./lib/stores/manifoldJobs.svelte";
  import { ROOMS, goto, route, shownRooms, startRouting, type Room } from "./lib/stores/rooms.svelte";
  import { clearSelection, closeTermEditor, selection, termOpen } from "./lib/stores/selection.svelte";
  import { escapeAction } from "./lib/escapeKey";
  import { workbenchUi } from "./lib/stores/workbench.svelte";
  import { paletteState, closePalette, openPalette } from "./lib/stores/palette.svelte";
  import { runtimeClient } from "./lib/runtime/client";
  import { replayCapabilities, unitReadsAvailable } from "./lib/runtime/contracts";
  import { userFacingError } from "./lib/runtime/userFacingError";
  import { restoreConversationSnapshot, restoreWorkspaceSettings } from "./lib/conversationWorkspace";
  import { resetSettings } from "./lib/stores/settingsReset.svelte";
  import { conversationLibrary, savedConversationState } from "./lib/stores/savedConversations.svelte";
  import ChatName from "./panels/ChatName.svelte";
  import { startNewChat } from "./lib/savedChatOpen";
  import {
    closeWordReading,
    dismissMigratedNote,
    initAppMode,
    openCircuit,
    recallAppMode,
    setAppMode,
    setSimpleSurface,
    simpleUi,
    viewMode,
    type AppMode,
    type SimpleSurface,
  } from "./lib/stores/mode.svelte";
  import { followViews } from "./lib/stores/viewHistory.svelte";
  import { clearConversationOpen, peekConversationOpen } from "./lib/conversationOpen";
  import { newerWorkspaceDraft, readWorkspaceDraft } from "./lib/workspaceDraft";
  import { containTab, focusOpener, returnFocus, tabStops } from "./lib/focusTrap";
  import {
    bootstrap,
    drawerState,
    closeDrawer,
    chatLog,
    chatOr,
    effectiveRawMode,
    genStatus,
    sendStop,
    sendSubmit,
    loomTree,
    currentLoomTreeSnapshot,
    loomUiState,
    loomRegenerateActive,
    requestLoomModal,
    openDrawer,
    pushToast,
  } from "./lib/stores.svelte";
  import { DRAWERS, drawerParams, loadDrawer, loadedDrawer } from "./drawers";
  import type { DrawerName } from "./lib/types";
  import { page } from "./lib/writing/page.svelte";
  import PageIcon from "./lib/ui/PageIcon.svelte";
  import DrawerOutlet from "./drawers/DrawerOutlet.svelte";
  import { stopStudy, studyJob } from "./lib/stores/compare.svelte";
  import Workbench from "./panels/workbench/Workbench.svelte";
  import SimpleWorkbench from "./panels/simple/SimpleWorkbench.svelte";
  import RoomSections from "./panels/rooms/RoomSections.svelte";
  import LensRoom from "./panels/rooms/LensRoom.svelte";
  import UnitsRoom from "./panels/rooms/UnitsRoom.svelte";
  import ProbesRoom from "./panels/rooms/ProbesRoom.svelte";
  import ArtifactsRoom from "./panels/rooms/ArtifactsRoom.svelte";
  import CommandPalette from "./panels/CommandPalette.svelte";
  import Toaster from "./lib/Toaster.svelte";
  import ConversationAutosave from "./lib/ui/ConversationAutosave.svelte";
  import ManifoldJobProgress from "./lib/ui/ManifoldJobProgress.svelte";
  import HeaderMenu, { type MenuGroup } from "./lib/ui/HeaderMenu.svelte";
  import Sheet from "./lib/ink/Sheet.svelte";

  let { onhome, onmodels, onready }: { onhome?: () => Promise<void>; onmodels?: () => Promise<void>; /** It can be shown: its chat stands there, or why it doesn't. */ onready?: () => void } = $props();

  type BootStatus = "loading" | "ready" | "failed";
  let bootStatus: BootStatus = $state("loading");
  let bootError: string | null = $state(null);
  let returningHome = $state(false);
  let phone = $state(false);
  /** Too narrow for the rooms to stand in the header beside the mark; and a phone on its side, where they scroll there, for a row of their own would take the reply's room. */
  let narrow = $state(false), lying = $state(false);
  let topHeight = $state(68);
  let dialogEl: HTMLElement | null = $state(null);
  let headerMenu: HeaderMenu | null = $state(null);
  let focusWhenReady: DrawerName | null = null;
  /** What had focus when the dialog opened: focus goes back there when it closes, else to Menu. */
  let dialogOpener: HTMLElement | null = null;


  /** The three places of a conversation in Simple: what is said, every way it went, and what says it. */
  const VIEWS: { value: "chat" | "loom" | "circuits" | "neurons"; label: string }[] = $derived([
    { value: "chat", label: chatOr("Chat", "Text") },
    { value: "loom", label: "Loom" },
    ...(replayCapabilities(runtimeClient.instruments).circuit ? [{ value: "circuits" as const, label: "Circuits" }] : []),
    ...(unitReadsAvailable(runtimeClient) ? [{ value: "neurons" as const, label: "Neurons" }] : []),
  ]);

  /** From a word that is being read, the circuits open at that word. */
  function view(to: SimpleSurface): void {
    const at = to === "circuits" ? simpleUi.reading : null, thinking = at?.channel === "thinking", turn = at ? chatLog.turns[at.turnIdx] : null;
    const token = at ? (thinking ? turn?.thinkingTokens : turn?.tokens)?.[at.tokenIdx] : null;
    if (turn?.generated && turn.nodeId && token?.rawIndex != null) openCircuit(turn.nodeId, { thinking, pressed: { index: token.rawIndex, layer: null, id: null, text: token.text } });
    else setSimpleSurface(to);
  }

  recallAppMode();
  const isSimple = $derived(viewMode.mode === "simple");
  const modelId = $derived(sessionState.info?.model_id ?? "");
  const modelName = $derived(modelId.split("/").at(-1) || "No model");
  const device = $derived((sessionState.info?.device ?? "").split(":")[0].toUpperCase());
  const dialogOpen = $derived(drawerState.open !== null);
  const hosted = $derived(runtimeClient.mode !== "http");
  const activeChatTitle = $derived(savedConversationState.activeName?.trim() || null);

  // Keep a loaded experiment across room switches. No conversation, credentials or
  // GPU resources live in the panel. An unloaded model drops its results and drafts.
  let comparePanel = $state.raw<Promise<typeof import("./panels/rooms/CompareRoom.svelte")>>();
  const comparing = $derived(route.room === "compare");
  $effect(() => {
    if (bootStatus === "ready" && comparing && !comparePanel && runtimeClient.verify?.compare) {
      comparePanel = import("./panels/rooms/CompareRoom.svelte");
    }
  });

  // ---- WebMCP and persistence, once the workbench is ready ----------------------------------

  const webMcpModelId = $derived(sessionState.info?.model_id);
  const webMcpInstruments = $derived(JSON.stringify(sessionState.info?.instruments));
  $effect(() => {
    if (bootStatus !== "ready" || !webMcpModelId) return;
    return attachTools((tools) => tools.mountWorkspaceWebMcp());
  });
  $effect(() => {
    void webMcpInstruments;
    refreshTools();
  });
  $effect(() => {
    if (bootStatus === "ready") return attachPersistence();
  });
  $effect(() => {
    if (bootStatus === "ready") return followViews();
  });
  // (Fetched once the app has come to rest, so that the menu's first Settings opens with everything in it.)
  $effect(() => { if (bootStatus !== "ready") return; const timer = setTimeout(() => void loadDrawer("settings").catch(() => {}), 2500); return () => clearTimeout(timer); });
  // The model's neurons go on coming beside the chat.
  $effect(() => { if (bootStatus === "ready" && webMcpModelId) void checkReadingData(); });

  onMount(() => {
    const stop = startRouting();
    // The phone: narrow, or short (a phone on its side), where the workbench is one column (Workbench lays a short one
    // out in two).
    const query = window.matchMedia("(max-width: 720px), (max-height: 520px)");
    const slim = window.matchMedia("(max-width: 1120px)"), low = window.matchMedia("(max-height: 620px) and (min-width: 480px) and (max-width: 1120px)");
    const update = () => { phone = query.matches; narrow = slim.matches; lying = low.matches; };
    update();
    query.addEventListener("change", update);
    slim.addEventListener("change", update);
    low.addEventListener("change", update);
    return () => { stop(); query.removeEventListener("change", update); slim.removeEventListener("change", update); low.removeEventListener("change", update); };
  });

  onMount(() => registerWorkspaceController({
    read: () => ({ room: route.room, section: route.section, page: workbenchUi.page }),
    navigate: async (change) => {
      if (isSimple && (change.room !== undefined || change.section !== undefined || change.page !== undefined)) {
        setAppMode("technical");
      }
      if (change.room !== undefined || change.section !== undefined) goto(change.room ?? route.room, change.section ?? null);
      if (change.page !== undefined) {
        if (route.room !== "workbench") goto("workbench");
        workbenchUi.page = change.page;
      }
      await tick();
    },
  }));

  $effect(() => {
    if (viewMode.initialized && isSimple && !comparing && route.room !== "workbench") {
      setAppMode("technical");
    }
  });

  // ---- boot ----------------------------------------------------------------------------------

  function creationActive(): boolean {
    return manifoldJobs.current !== null && ["running", "waiting", "cancelling"].includes(manifoldJobs.current.status);
  }

  function beforeLeave(event: BeforeUnloadEvent): void {
    if (!creationActive() && !studyJob.mode) return;
    event.preventDefault();
    event.returnValue = "";
  }

  async function runBootstrap(): Promise<void> {
    bootStatus = "loading";
    bootError = null;
    try {
      await bootstrap();
      clearSelection();
      closeTermEditor();
      savedConversationState.activeId = null;
      savedConversationState.activeName = null;
      savedConversationState.avatarSeed = null;
      savedConversationState.accent = "purple";
      savedConversationState.status = "idle";
      const pendingConversation = peekConversationOpen();
      if (pendingConversation) {
        const record = await conversationLibrary.get(pendingConversation.id);
        if (record.modelId !== pendingConversation.modelId) {
          throw new Error("The saved chat changed before it could be opened. Return to Chats and try again.");
        }
        await restoreConversationSnapshot(record.snapshot);
        savedConversationState.activeId = record.id;
        savedConversationState.activeName = record.name;
        savedConversationState.avatarSeed = record.avatarSeed;
        savedConversationState.accent = record.accent ?? "purple";
        clearConversationOpen();
        try { sessionStorage.removeItem("drowse.pendingPrompt.v1"); } catch { /* ignore */ }
      } else if (runtimeClient.mode === "browser" && sessionState.info) {
        const tree = currentLoomTreeSnapshot();
        const record = tree && await conversationLibrary.findForTree(sessionState.info.model_id, tree.root_id);
        if (record) {
          await restoreConversationSnapshot({ ...record.snapshot, tree });
          // A change the page hid before autosave wrote it.
          const pending = newerWorkspaceDraft(sessionState.info.model_id, record.snapshot.tree.root_id, record.snapshot.savedAt);
          if (pending) restoreWorkspaceSettings(pending);
          savedConversationState.activeId = record.id;
          savedConversationState.activeName = record.name;
          savedConversationState.avatarSeed = record.avatarSeed;
          savedConversationState.accent = record.accent ?? "purple";
        } else if (tree?.nodes.length === 1 && tree.active_node_id === tree.root_id) {
          await resetSettings(true);
        }
      } else if (sessionState.info) {
        // Server mode: the server kept the tree and the probes; the page's own workspace (the steer
        // rack above all) comes back from this tree's autosave record before autosave starts.
        // A record this build cannot read is left alone: the workbench opens without it.
        try {
          const tree = currentLoomTreeSnapshot();
          const record = tree && await conversationLibrary.findForTree(sessionState.info.model_id, tree.root_id);
          if (record) {
            restoreWorkspaceSettings(record.snapshot);
            // A change the page hid before autosave wrote it.
            const pending = newerWorkspaceDraft(sessionState.info.model_id, record.snapshot.tree.root_id, record.snapshot.savedAt);
            if (pending) restoreWorkspaceSettings(pending);
            savedConversationState.activeId = record.id;
            savedConversationState.activeName = record.name;
            savedConversationState.avatarSeed = record.avatarSeed;
            savedConversationState.accent = record.accent ?? "purple";
          } else if (tree && !tree.nodes.some(node => node.parent_id !== null)) {
            // No turns yet, so no record: the workspace built so far is the draft.
            const draft = readWorkspaceDraft(sessionState.info.model_id, tree.root_id);
            if (draft) restoreWorkspaceSettings(draft);
          }
        } catch (error) {
          console.warn("The saved workspace for this chat could not be restored", error);
        }
      }
      await initAppMode();
      // bootstrap() opened the channel (its rehydrate read the tree); the send paths reopen it on
      // demand if that failed.
      bootStatus = "ready";
      // If the user typed a first message while the hosted model was downloading, send it now.
      try {
        const queued = sessionStorage.getItem("drowse.pendingPrompt.v1") ?? "";
        if (queued.trim() && !comparing) {
          sessionStorage.removeItem("drowse.pendingPrompt.v1");
          const before = chatLog.turns.length;
          if (effectiveRawMode()) void page.begin(queued);
          else void sendSubmit(queued.trim(), "user", "assistant");
          for (const begins = performance.now(); onready && chatLog.turns.length === before && performance.now() - begins < 900;) await new Promise((next) => setTimeout(next, 30));
        }
      } catch {
        // Ignore unavailable sessionStorage.
      }
      await tick();
      onready?.();
    } catch (e) {
      bootError = userFacingError(e, "Unable to open the workbench. Reopen the model and try again.");
      bootStatus = "failed";
      onready?.();
    }
  }

  onMount(() => {
    void runBootstrap();
    const onModelsRequest = () => void returnHome("models");
    window.addEventListener("drowse:models", onModelsRequest);
    return () => window.removeEventListener("drowse:models", onModelsRequest);
  });

  async function beginChat(): Promise<void> {
    try { await startNewChat(); if (route.room !== "workbench") pickRoom("workbench"); }
    catch (error) { pushToast(userFacingError(error, chatOr("A new chat could not be started.", "A new text could not be started.")), { kind: "error" }); }
  }

  // drowse.ai's hosted shell passes these: its chats and models live outside this app.
  async function returnHome(destination: "chats" | "models" = "chats"): Promise<void> {
    if (returningHome) return;
    if (creationActive()) {
      pushToast("Finish or cancel creation before leaving this model. Your progress stays visible above the workspace.", { kind: "warning" });
      return;
    }
    if (!onhome) {
      openDrawer("load_conversation");
      return;
    }
    if (genStatus.active && !window.confirm(`Stop ${chatOr("the current reply", "writing")} and ${destination === "models" ? "open Models" : "return to Your chats"}? ${chatOr("Your conversation", "Your text")} will be saved on this device.`)) return;
    returningHome = true;
    try { await (destination === "models" && onmodels ? onmodels() : onhome()); }
    catch (error) {
      pushToast(userFacingError(error, `${destination === "models" ? "Models" : "Your chats"} could not open. Stay here and try again.`), { kind: "error" });
    } finally { returningHome = false; }
  }

  // ---- the dialog: tools that are neither a room nor a selection ------------------------------

  const DIALOG_LABELS: Partial<Record<DrawerName, string>> = $derived({
    advanced_sampling: "Sampling settings",
    compare: "Compare two concepts by layer",
    correlation: "Compare concepts",
    help: "Help and shortcuts",
    feedback: "Feedback",
    load_conversation: chatOr("Saved chats", "Saved texts"),
    manifolds: "Add a manifold",
    node_compare: "Compare branches",
    save_conversation: chatOr("Save chat", "Save text"),
    download_chat: chatOr("Download chat", "Download text"),
    subspace: "Add a concept",
    system_prompt: "System prompt",
    transcript: "Transcript",
    settings: "Settings",
  });

  let previousDialog: DrawerName | null = null;
  $effect(() => {
    const open = drawerState.open;
    if (open !== null && open !== previousDialog) {
      if (previousDialog === null) dialogOpener = focusOpener();
      if (!loadedDrawer(open)) focusWhenReady = open;
      void tick().then(focusDialog);
    } else if (open === null) {
      focusWhenReady = null;
      // Escape, Close or the scrim: focus would fall to the body with the leaving dialog. Once
      // the header is no longer inert it goes back to the opener, or to Menu, whose item is gone.
      if (previousDialog !== null) {
        const leaving = dialogEl;
        const opener = dialogOpener;
        dialogOpener = null;
        void tick().then(() => returnFocus(opener, () => headerMenu?.focus(), leaving));
      }
    }
    previousDialog = open;
  });

  function focusDialog(): void {
    if (!dialogEl) return;
    (tabStops(dialogEl)[0] ?? dialogEl).focus({ preventScroll: true });
  }

  function dialogReady(name: DrawerName): void {
    if (focusWhenReady !== name) return;
    focusWhenReady = null;
    if (document.activeElement === dialogEl) focusDialog();
  }

  // ---- keys: ⌘K searches, Escape closes the nearest thing, ⌘R/E/B/N/D act on the loom -------

  async function onWindowKey(ev: KeyboardEvent): Promise<void> {
    if (ev.defaultPrevented) return;
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === "k") {
      ev.preventDefault();
      if (paletteState.open) closePalette(); else openPalette();
      return;
    }
    if (ev.key === "Escape") {
      if (isSimple && !paletteState.open && drawerState.open === null && loomUiState.modalRequest.kind === null) {
        if (simpleUi.shareTurnIdx !== null) {
          simpleUi.shareTurnIdx = null;
          ev.preventDefault();
          return;
        }
        if (simpleUi.chatsOpen) {
          simpleUi.chatsOpen = false;
          ev.preventDefault();
          return;
        }
        if (simpleUi.steerOpen) {
          simpleUi.steerOpen = false;
          ev.preventDefault();
          return;
        }
        if (simpleUi.reading !== null) {
          closeWordReading();
          ev.preventDefault();
          return;
        }
        if (viewMode.surface === "circuits") {
          if (simpleUi.circuit.at || simpleUi.circuit.pressed) simpleUi.circuit = { ...simpleUi.circuit, at: null, pressed: null }; else setSimpleSurface("chat");
          ev.preventDefault();
          return;
        }
        if (viewMode.surface === "neurons") {
          if (simpleUi.unit) simpleUi.unit = null; else setSimpleSurface("chat");
          ev.preventDefault();
          return;
        }
      }
      const action = escapeAction({
        paletteOpen: paletteState.open,
        modalOpen: loomUiState.modalRequest.kind !== null,
        drawerOpen: drawerState.open !== null,
        selectionOpen: route.room === "workbench" && (selection.current.kind !== "none" || termOpen.name !== null),
        generating: genStatus.active,
      });
      if (action === "palette") closePalette();
      else if (action === "drawer") closeDrawer();
      else if (action === "selection") {
        // An open term's editor closes first, then the selection.
        if (termOpen.name !== null) closeTermEditor();
        else clearSelection();
      }
      else if (action === "stop") sendStop();
      if (action !== "modal" && action !== "none") ev.preventDefault();
      return;
    }
    // (In Simple they stay the browser's: there ⌘R loads the page again.)
    if (!mod || ev.shiftKey || isSimple || route.room !== "workbench") return;
    const k = ev.key.toLowerCase();
    const active = loomTree.active_node_id;
    const node = active ? loomTree.nodes.get(active) : undefined;
    if (k === "r") {
      ev.preventDefault();
      if (!active) return;
      // A node with a generation receipt regenerates; a committed one opens the modal to author a
      // fresh continuation instead.
      if (node?.recipe) await loomRegenerateActive(1);
      else requestLoomModal("regenerate", { nodeId: active, n: 1 });
    } else if (k === "e") {
      ev.preventDefault();
      if (active) requestLoomModal("edit", { nodeId: active, text: node?.text ?? "" });
    } else if (k === "b") {
      ev.preventDefault();
      if (active) requestLoomModal("branch", { nodeId: active, text: node?.text ?? "" });
    } else if (k === "n") {
      ev.preventDefault();
      requestLoomModal("navpicker", { nodeId: active });
    } else if (k === "d") {
      ev.preventDefault();
      if (active) requestLoomModal("delete", { nodeId: active });
    }
  }

  // ---- the menu ------------------------------------------------------------------------------

  const menuGroups = $derived<MenuGroup[]>([
    {
      label: chatOr("Conversation", "Text"),
      items: [
        { label: chatOr("New chat", "New text"), disabled: loomTree.nodes.size <= 1 || genStatus.active, run: () => void beginChat() },
        { label: chatOr("Save chat", "Save text"), run: () => openDrawer("save_conversation") },
        { label: chatOr("Saved chats", "Saved texts"), run: () => openDrawer("load_conversation") },
        { label: chatOr("Download chat", "Download text"), disabled: loomTree.nodes.size <= 1 || genStatus.active, run: () => openDrawer("download_chat") },
        { label: "Transcript", run: () => openDrawer("transcript") },
      ],
    },
    {
      label: "Settings",
      items: [
        { label: "Settings", run: () => openDrawer("settings") },
        ...(effectiveRawMode() ? [] : [{ label: "System prompt", run: () => openDrawer("system_prompt") }]),
        { label: "Sampling", run: () => openDrawer("advanced_sampling") },
        ...(hosted && onhome ? [{ label: "Your chats", disabled: returningHome, run: () => void returnHome() }] : []),
        ...(hosted && onmodels ? [{ label: "Models", disabled: returningHome, run: () => void returnHome("models") }] : []),
      ],
    },
    {
      items: [
        { label: "Search everything", run: openPalette },
        { label: "Help and shortcuts", run: () => openDrawer("help") },
        { label: "Feedback", run: () => openDrawer("feedback") },
      ],
    },
  ]);

  /** Simple's own menu: what a conversation needs, without the rooms. */
  const simpleGroups = $derived<MenuGroup[]>([
    {
      items: [
        ...(runtimeClient.verify?.compare && !comparing ? [{ label: "Compare replies", run: () => goto("compare", "replies") }] : []),
        ...(hosted && onmodels ? [{ label: "Change model", disabled: returningHome, run: () => void returnHome("models") }] : []),
        ...(hosted && onhome ? [{ label: "Home", disabled: returningHome, run: () => void returnHome() }] : []),
        { label: chatOr("Download chat", "Download text"), disabled: loomTree.nodes.size <= 1 || genStatus.active, run: () => openDrawer("download_chat") },
        { label: "Settings", run: () => openDrawer("settings") },
        { label: "Help and shortcuts", run: () => openDrawer("help") },
        { label: "Feedback", run: () => openDrawer("feedback") },
      ],
    },
  ]);

  function pickRoom(room: Room): void {
    if (isSimple) setAppMode("technical");
    goto(room);
  }

  function clickMark(): void {
    if (isSimple) {
      setSimpleSurface("chat");
      simpleUi.chatsOpen = false;
    } else {
      pickRoom("workbench");
    }
  }
</script>

<svelte:window onkeydown={onWindowKey} onbeforeunload={beforeLeave} />

{#if bootStatus === "failed"}
  <main class="boot" role="alert">
    <span class="dw-mark">drowse</span>
    <h1 class="dw-title">{runtimeClient.mode === "http" ? "The server isn't answering" : "The runtime isn't available"}</h1>
    <p>{bootError}</p>
    <p class="meta">Retry the local model or return to device setup.</p>
    <div class="dw-row">
      <button type="button" class="dw-button" onclick={runBootstrap}>Try again</button>
      {#if runtimeClient.mode !== "http"}
        <button type="button" class="dw-quiet" onclick={() => window.location.assign(withBase("/app"))}>Model setup</button>
      {/if}
    </div>
  </main>
{:else}
  {#snippet viewExtra()}
    {#if phone}
      <span>View</span>
      <Segmented label="View" options={APP_MODES} value={viewMode.mode} onchange={setAppMode} />
    {/if}
    <span>Theme</span>
    <ThemeButton {theme} />
  {/snippet}
  <div class="shell" class:phone class:is-simple={isSimple} class:loomed={phone && !isSimple && route.room === "workbench" && workbenchUi.page === "loom"} use:tips style:--top-h={`${topHeight}px`}>
    <a class="skip" href="#main">Skip to the workbench</a>
    <div class="top" bind:clientHeight={topHeight}>
    <header class="dw-top" class:simple={isSimple} class:comparing-header={isSimple && comparing} inert={dialogOpen || paletteState.open || returningHome}>
      {#if isSimple && comparing}
        <div class="start">
          <button class="dw-quiet" type="button" onclick={() => goto("workbench")}>Back to {chatOr("chat", "text")}</button>
        </div>
        <span class="study-model" use:ends={modelName}>{modelName}</span>
        <div class="dw-top-end">
          {#if !phone}<ThemeButton {theme} />{/if}
          <HeaderMenu bind:this={headerMenu} groups={simpleGroups} extra={phone ? viewExtra : undefined} lead />
        </div>
      {:else if isSimple}
        <div class="start">
          <button type="button" class="dw-mark mark" aria-label={chatOr("drowse: the chat", "drowse: the text")} onclick={clickMark}>drowse</button>
          <button type="button" class="quiet" data-catch aria-label={chatOr("Chats", "Saved")} aria-expanded={simpleUi.chatsOpen} onclick={() => { simpleUi.chatsOpen = !simpleUi.chatsOpen; }}>{#if effectiveRawMode()}<PageIcon size={17} />{:else}<Icon name="chat" size={17} />{/if}<span>{chatOr("Chats", "Saved")}</span></button>
          {#if !phone && activeChatTitle}
            <div class="chat-name"><ChatName name={activeChatTitle} /></div>
          {/if}
        </div>
        <div class="views" class:four={VIEWS.length > 3}><Segmented label="View" options={VIEWS} value={viewMode.surface === "immersive" ? "loom" : viewMode.surface} onchange={view} /></div>
        <div class="dw-top-end">
          {#if !phone}<div class="mode-switch"><Segmented label="Interface" options={APP_MODES} value={viewMode.mode} onchange={setAppMode} /></div>{/if}
          {#if !phone}<ThemeButton {theme} />{/if}
          <HeaderMenu bind:this={headerMenu} groups={simpleGroups} extra={phone ? viewExtra : undefined} lead />
        </div>
      {:else}
        <button type="button" class="dw-mark mark" onclick={clickMark}>drowse</button>
        {#if lying}
          <nav class="rooms lying" aria-label="Rooms">
            <Segmented label="Rooms" options={shownRooms().map(room => ({ value: room.value, label: room.label }))} value={route.room} onchange={pickRoom} />
          </nav>
        {:else if !narrow}
          <nav class="rooms" aria-label="Rooms">
            <Segmented label="Rooms" options={shownRooms().map(room => ({ value: room.value, label: room.label }))} value={route.room} onchange={pickRoom} />
          </nav>
        {/if}
        <div class="dw-top-end">
          {#if !phone}<div class="mode-switch"><Segmented label="Interface" options={APP_MODES} value={viewMode.mode} onchange={setAppMode} /></div>{/if}
          <button type="button" class="dw-model" aria-current={route.room === "model" ? "page" : undefined}
            aria-label={`${modelName} on ${device || "this device"}: model room`} onclick={() => pickRoom("model")}>
            <span class="dw-model-name" use:ends={modelName}>{modelName}</span>{#if device && !phone}<span class="meta">{device}</span>{/if}
          </button>
          <IconButton icon="search" label="Search everything (⌘K)" onclick={openPalette} />
          {#if !phone}<ThemeButton {theme} />{/if}
          <HeaderMenu bind:this={headerMenu} groups={menuGroups} extra={phone ? viewExtra : undefined} lead />
        </div>
      {/if}
    </header>
    {#if narrow && !lying && !isSimple}
      <nav class="rooms strip" aria-label="Rooms" inert={dialogOpen || paletteState.open || returningHome}>
        <Segmented label="Rooms" options={shownRooms().map(room => ({ value: room.value, label: room.label }))} value={route.room} onchange={pickRoom} />
      </nav>
    {/if}

    <div class="notices" inert={dialogOpen || paletteState.open}>
      {#if !isSimple && viewMode.migratedNote && bootStatus === "ready"}
        <div class="mode-note" role="status" in:fadeIn out:fadeOut>
          <span>Simple is a calmer layout for reading words, steering and branching.</span>
          <div class="mode-note-actions">
            <button type="button" class="dw-quiet" onclick={() => setAppMode("simple")}>Try Simple</button>
            <button type="button" class="dw-text" onclick={dismissMigratedNote}>Dismiss</button>
          </div>
        </div>
      {/if}
      {#if bootStatus === "ready"}<ConversationAutosave />{/if}
      {#if !dialogOpen}<ManifoldJobProgress compact />{/if}
      {#if studyJob.mode && !comparing}
        <div class="dw-row comparing">
          <span class="meta" role="status">{studyJob.message}</span>
          <button class="dw-text" type="button" onclick={() => goto("compare", studyJob.mode)}>View experiment</button>
          <button class="dw-quiet" type="button" onclick={stopStudy}>Stop</button>
        </div>
      {/if}
    </div>
    </div>

    <main id="main" class="rooms-host" class:waiting={bootStatus !== "ready"} inert={dialogOpen || paletteState.open || bootStatus !== "ready"} aria-busy={bootStatus === "loading"}>
      {#if isSimple}
        <h1 class="sr-only">{comparing ? "Compare" : "Drowse Simple"}</h1>
        <div class="room" hidden={comparing}>
          <SimpleWorkbench {onhome} {onmodels} top={topHeight} />
        </div>
      {:else}
        <h1 class="sr-only">{ROOMS.find(room => room.value === route.room)?.label}</h1>
        <div class="room" hidden={route.room !== "workbench"} in:fadeIn={{ delay: 90 }}>
          <Workbench {phone} active={route.room === "workbench"} />
        </div>
        {#if route.room === "units"}
          <div class="room" in:fadeIn><UnitsRoom /></div>
        {:else if route.room === "lens"}
          <div class="room" in:fadeIn><LensRoom /></div>
        {:else if route.room === "probes"}
          <div class="room" in:fadeIn><ProbesRoom /></div>
        {:else if route.room === "artifacts"}
          <div class="room" in:fadeIn><ArtifactsRoom /></div>
        {:else if route.room === "model"}
          <div class="room" in:fadeIn><RoomSections room="model" /></div>
        {/if}
      {/if}
      {#if comparePanel}
        <div class="room study-room" hidden={!comparing}>
          {#await comparePanel}
            <div class="dw-room" role="status">Opening Compare…</div>
          {:then panel}
            {#key modelId}<panel.default />{/key}
          {:catch}
            <div class="dw-room" role="alert">Compare could not load. Reload this page to try again.</div>
          {/await}
        </div>
      {/if}
    </main>

    {#if bootStatus === "loading" && !onready}
      <!-- No outro: the skeleton leaves on the frame the room arrives, never over it. -->
      <div class="booting" role="status" aria-live="polite" in:fadeIn>
        <span class="sr-only">Opening the workbench</span>
        <div class="dw-blocks" aria-hidden="true"><i></i><i></i><i></i></div>
      </div>
    {/if}

    {#if drawerState.open !== null}
      {@const name = drawerState.open}
      <div class="scrim" aria-hidden="true" onclick={closeDrawer} in:fadeIn out:fadeOut></div>
      <div bind:this={dialogEl} class="dialog" class:narrow={DRAWERS[name].narrow} role="dialog" aria-modal="true"
        aria-label={DIALOG_LABELS[name] ?? name.replaceAll("_", " ")} tabindex="-1"
        onkeydown={event => { if (dialogEl) containTab(event, dialogEl); }} in:rise out:fadeOut>
        <ManifoldJobProgress compact />
        <DrawerOutlet {name} params={drawerParams(name, drawerState.params)} mobile={phone} onclose={closeDrawer} onready={dialogReady} />
      </div>
    {/if}

    <Sheet />
    <Toaster />
    <CommandPalette />
  </div>
{/if}

<style>
  .shell { position: relative; min-height: 100dvh; background: var(--paper); color: var(--ink2); font-variant-numeric: tabular-nums; }
  .skip { position: absolute; left: var(--s4); top: -64px; z-index: 60; padding: var(--s2) var(--s4); border-radius: var(--r-pill); background: var(--ink); color: var(--paper); font: var(--type-control); }
  .skip:focus { top: var(--s2); }
  .mark { padding: 0; border: 0; background: transparent; cursor: pointer; }
  .top { position: relative; z-index: 30; transition: background-color var(--fast) var(--ease), border-color var(--fast) var(--ease); }
  .dw-top.simple { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: var(--s4); }
  .start { display: flex; align-items: center; gap: var(--s1); min-width: 0; }
  .start .mark { margin-right: var(--s4); }
  .simple .dw-top-end { justify-self: end; margin: 0; gap: var(--s2); }
  .quiet { flex: none; display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 14px 0 12px; border: 0; border-radius: 20px; background: transparent; color: var(--ink2); font: var(--type-control); cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .quiet:active { scale: 0.97; }
  .quiet[aria-expanded="true"] { background: color-mix(in oklab, var(--wash2) 80%, transparent); color: var(--ink); }
  .chat-name { display: flex; min-width: 0; }
  @media (hover: hover) { .quiet:hover { background: color-mix(in oklab, var(--wash2) 80%, transparent); color: var(--ink); } }
  /* (With less room than this only its first letters would show. It is named in Chats, too. And what stands in the middle
     gives way to the ends, which are not alike.) */
  @media (max-width: 1099px) { .chat-name { display: none; } .dw-top.simple { grid-template-columns: minmax(min-content, 1fr) auto minmax(min-content, 1fr); column-gap: var(--s5); } }
  /* (A small tablet upright.) */
  @media (max-width: 879px) { .quiet { justify-content: center; width: 44px; padding: 0; } .quiet span { display: none; } }
  .views :global(.seg), .simple .mode-switch :global(.seg) { background: color-mix(in oklab, var(--wash2) 72%, transparent); }
  .views :global(.seg button) { padding: 0 20px; }
  @media (max-width: 799px) { .views :global(.seg button) { padding: 0 16px; } }
  /* (Four of them and the switch beside them have just room on the smallest tablet.) */
  @media (min-width: 721px) and (max-width: 799px) { .views.four :global(.seg button) { padding: 0 12px; } .dw-top.simple { column-gap: var(--s4); } }
  /* (A phone has room for four of them between its two buttons.) */
  @media (max-width: 479px) { .views.four :global(.seg button) { padding: 0 clamp(3px, 6.6vw - 16px, 14px); font-size: clamp(12.5px, 3.85vw, 15.5px); } .dw-top.simple { column-gap: clamp(2px, 6vw - 16px, 8px); } }
  .mode-switch { flex: none; }
  .mode-switch :global(.seg) { padding: 3px; }
  .mode-switch :global(.seg button) { height: 28px; padding: 0 var(--s3); font: var(--type-meta); }
  .dw-top { gap: var(--s2) var(--s4); }
  .mode-note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2) var(--s4);
    margin: 0 var(--s6) var(--s2);
    padding: var(--s2) var(--s4);
    border-radius: var(--r-row);
    background: var(--wash);
    color: var(--ink2);
    font: var(--type-small);
  }
  .mode-note-actions {
    display: flex;
    align-items: center;
    gap: var(--s3);
  }
  .rooms { min-width: 0; }
  .rooms :global(.seg) { max-width: 100%; box-sizing: border-box; overflow-x: auto; scrollbar-width: none; background: color-mix(in oklab, var(--wash2) 72%, transparent); }
  .rooms :global(.seg button) { flex: none; padding: 0 14px; }
  .lying :global(.seg button) { padding: 0 clamp(6px, 2.6vw - 10px, 14px); }
  .lying ~ .dw-top-end .dw-model-name { max-width: 15ch; }
  /* (With less room than that for its name: the rooms beside it have the model's too.) */
  @media (max-width: 760px) { .lying ~ .dw-top-end { flex: none; } .lying ~ .dw-top-end .dw-model { display: none; } }
  .strip { padding: 0 var(--s4) 6px; }
  @media (min-width: 721px) { .strip { padding: 0 var(--s6) var(--s2); } }
  /* (On a phone they have the whole width, all six of them.) */
  @media (max-width: 720px) { .strip :global(.seg) { display: flex; } .strip :global(.seg button) { flex: 1 0 auto; height: 36px; padding: 0 2px; font-size: clamp(11.5px, 3.4vw, 14px); } }
  @media (max-width: 1200px) { .dw-model .meta { display: none; } }
  /* On a phone the loom has the screen to itself, and its own way back: without the rooms, and on one that lies on its
     side without the header either. */
  .loomed .strip { display: none; }
  @media (max-height: 520px) { .loomed .dw-top { display: none; } }
  .comparing { justify-content: center; padding: var(--s1) var(--s4); }
  .study-model { color: var(--ink2); font: var(--type-control); min-width: 0; max-width: 30ch; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
  @media (max-width: 720px), (max-height: 520px) {
    .dw-top.simple.comparing-header { grid-template-columns: auto minmax(0, 1fr) auto; gap: var(--s3); }
    .study-model { justify-self: center; max-width: 100%; }
  }
  .is-simple .study-room { padding-inline: var(--shore); }
  .notices { max-height: 25dvh; overflow-y: auto; overscroll-behavior: contain; }
  /* (What goes and what comes stand in one place: one under the other, the page would scroll to what comes.) */
  .rooms-host { position: relative; z-index: 1; display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; }
  .rooms-host > .room { grid-area: 1 / 1; min-width: 0; }
  .is-simple .rooms-host { z-index: auto; }
  .shell:not(.is-simple) { box-sizing: border-box; padding-inline: var(--shore); }
  /* Inert and hidden while booting (it still lays out, so a gliding thumb measures, and Logprob places
     a thumb under an inert page): the boot skeleton is fixed over the room, and a room drawn under it
     showed its controls through the blocks (the Units room's tools at 375). Laid out all along, the
     room takes its place without a jump, and fades in as the skeleton leaves (it once faded out over
     the Model room's content). */
  .rooms-host > .room { transition: opacity var(--in) var(--ease); }
  .rooms-host.waiting > .room { visibility: hidden; opacity: 0; }
  .room[hidden] { display: none; }
  .booting { position: fixed; inset: 96px var(--s6) auto; z-index: 30; max-width: 720px; margin: 0 auto; pointer-events: none; }
  .scrim { position: fixed; inset: 0; z-index: 50; background: var(--veil); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
  .dialog {
    position: fixed;
    /* (By its top, so that it doesn't move while what is in it comes.) */
    inset: max(24px, 7dvh) auto auto max(24px, 50% - 480px);
    z-index: 51;
    display: flex;
    flex-direction: column;
    width: min(960px, calc(100vw - var(--s5) * 2));
    max-height: calc(100dvh - max(var(--s5), 7dvh) - var(--s5));
    overflow: hidden;
    border-radius: var(--r-pane);
    background: var(--paper);
    box-shadow: 0 0 0 1px var(--pane-edge), 0 40px 120px -40px rgb(0 0 0 / 0.5);
  }
  .dialog.narrow { inset: max(24px, 7dvh) auto auto max(24px, 50% - 280px); width: min(560px, calc(100vw - var(--s5) * 2)); }
  .dialog:focus { outline: none; }
  /* Whatever tool is in it, its name is set one way. */
  .dialog :global(:is(.dw-title, .dlg-head h2, .header > .title)) { color: var(--ink); font: 600 28px/36px var(--display); letter-spacing: -0.012em; }
  .boot { display: grid; gap: var(--s4); justify-items: start; max-width: 640px; margin: 0 auto; padding: var(--s9) var(--s6); }
  .boot p { color: var(--ink2); overflow-wrap: anywhere; }
  @media (prefers-reduced-transparency: reduce) { .scrim { background: var(--veiled); backdrop-filter: none; -webkit-backdrop-filter: none; } }
  @media (max-width: 720px), (max-height: 520px) {
    .dw-top { flex-wrap: nowrap; gap: var(--s2); }
    .dw-top.simple { grid-template-columns: 1fr auto 1fr; padding: 10px max(clamp(8px, 3vw, 16px), var(--shore)); }
    .start .mark { display: none; }
    .quiet { justify-content: center; width: 44px; height: 44px; padding: 0; border-radius: 22px; background: var(--wash); }
    .quiet span { display: none; }
    .views :global(.seg button) { height: 36px; padding: 0 clamp(8px, 3.8vw, 16px); }
    .mark { margin-right: auto; }
    .dw-top-end { margin-left: 0; min-width: 0; }
    .dw-model { min-width: 0; padding: 0 clamp(11px, 5.6vw - 6px, 16px); }
    .dialog, .dialog.narrow { inset: auto 0 0; box-sizing: border-box; width: 100%; max-height: calc(100dvh - var(--s4)); padding-inline: var(--shore); border-radius: var(--r-pane) var(--r-pane) 0 0; }
    .dialog :global(:is(.dw-title, .dlg-head h2, .header > .title)) { font-size: 24px; line-height: 32px; }
    .booting { inset: 80px var(--s4) auto; }
  }
</style>
