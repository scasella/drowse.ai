<script lang="ts">
  import "../../lib/compare/results.css";
  // One set of ephemeral drafts and results per model, independent of the chat's
  // autosave. The workbench can send a starter, a draft or a recipe here.
  import { onDestroy, tick } from "svelte";
  import { Segmented } from "@stdlogits/logprob";
  import { runtimeClient } from "../../lib/runtime/client";
  import { directions, type Mode } from "../../lib/compare/study";
  import { readSetup, readStudyFile } from "../../lib/compare/files";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { steerRack } from "../../lib/stores/steering.svelte";
  import { route, goto } from "../../lib/stores/rooms.svelte";
  import { creating, studyJob, stopStudy } from "../../lib/stores/compare.svelte";
  import { genStatus } from "../../lib/stores/chat.svelte";
  import ReplyStudy from "./compare/ReplyStudy.svelte";
  import Calibration from "./compare/Calibration.svelte";

  const choices = $derived(directions(steerRack.catalog, sessionState.info?.model_id ?? null));
  const canTune = $derived(!!runtimeClient.verify?.calibrate && !sessionState.info?.is_base_model);
  const modes: { value: Mode; label: string }[] = [
    { value: "replies", label: "Replies" },
    { value: "calibrate", label: "Find strength" },
  ];
  let recent = $state<Mode>("replies");
  const mode = $derived<Mode>(studyJob.mode ?? ((route.section ?? recent) === "calibrate" && canTune ? "calibrate" : "replies"));
  let replies: ReplyStudy;
  let tuning = $state<Calibration>();
  let file: HTMLInputElement;
  let fileNotice = $state("");
  let reading = $state(false);
  let heading: HTMLHeadingElement;

  $effect(() => {
    if (studyJob.mode || route.params || route.room !== "compare") fileNotice = "";
    if (route.room === "compare" && (route.section === "replies" || route.section === "calibrate")) recent = route.section;
  });
  $effect(() => {
    if (route.room !== "compare") return;
    void route.section;
    void route.params;
    void tick().then(() => {
      if (route.room === "compare" && heading?.getBoundingClientRect().top < 0) window.scrollTo(0, 0);
    });
  });

  function switchTo(next: Mode): void {
    if (studyJob.mode) return;
    studyJob.message = studyJob.error = fileNotice = "";
    goto("compare", next);
  }

  async function loadFile(): Promise<void> {
    const selected = file.files?.[0];
    file.value = "";
    if (!selected || studyJob.mode || creating()) return;
    reading = true;
    fileNotice = "";
    try {
      const input = readSetup(await readStudyFile(selected));
      if (input.mode === "calibrate" && !canTune) throw new Error("This setup needs a chat model with calibration.");
      if (studyJob.mode || creating() || route.room !== "compare") return;
      switchTo(input.mode);
      if (input.mode === "replies") replies.load(input.spec);
      else tuning?.load(input.spec);
      fileNotice = "Setup loaded. Review it before running on this model.";
      // The file picker can leave the old prompt focused. On resize Chromium
      // may then scroll the next control out from under the pointer on blur.
      await tick();
      if (route.room === "compare") {
        heading?.focus({ preventScroll: true });
        window.scrollTo(0, 0);
      }
    } catch (error) {
      studyJob.error = error instanceof Error ? error.message : "Could not open this file.";
    } finally { reading = false; }
  }

  onDestroy(stopStudy);
</script>

<div class="dw-room compare">
  <div class="dw-room-head">
    <h2 class="dw-title" tabindex="-1" bind:this={heading}>Compare</h2>
    {#if canTune}
      <div inert={!!studyJob.mode}><Segmented label="Experiment" value={mode} options={modes} onchange={switchTo} /></div>
    {/if}
    <input hidden type="file" bind:this={file} accept=".json,application/json" onchange={loadFile} />
    <button type="button" class="dw-quiet load" disabled={reading || !!studyJob.mode || creating()}
      data-tip="Open a JSON setup or reuse the inputs from a downloaded report" onclick={() => file.click()}>Open setup</button>
  </div>

  {#if studyJob.error}
    <div class="dw-row notice" role="alert">
      <span>{studyJob.error}</span>
      <button type="button" class="dw-text" onclick={() => studyJob.error = ""}>Dismiss</button>
    </div>
  {:else if studyJob.message || fileNotice || genStatus.active}
    <div class="dw-row notice">
      <span role="status">{studyJob.message || (genStatus.active ? "Wait for the current reply to finish." : fileNotice)}</span>
      {#if studyJob.mode}
        <button type="button" class="dw-quiet" onclick={stopStudy}>Stop</button>
      {/if}
    </div>
  {/if}
  <div hidden={mode !== "replies"}><ReplyStudy bind:this={replies} {choices} /></div>
  {#if canTune}
    <div hidden={mode !== "calibrate"}><Calibration bind:this={tuning} {choices} /></div>
  {/if}
</div>

<style>
  .compare { width: 100%; max-width: 1512px; margin: 0 auto; gap: var(--s5); }
  .compare > div { min-width: 0; }
  .load { margin-left: auto; }
  .notice { position: sticky; top: var(--s2); z-index: 4; background: var(--wash); border-radius: var(--r-box); padding: var(--s3) var(--s4); color: var(--ink); font: var(--type-small); overflow-wrap: anywhere; }
  .notice span { flex: 1 1 140px; min-width: 0; }
  .notice > button { margin-left: auto; }
  .notice .dw-quiet { background: var(--wash2); }
  .compare :global(.experiment) { display: grid; grid-template-columns: minmax(260px, 300px) minmax(0, 1fr); align-items: start; gap: var(--s7); }
  .compare :global(.setup) { display: grid; gap: var(--s4); min-width: 0; }
  .compare :global(.field) { display: grid; gap: var(--s2); min-width: 0; }
  .compare :global(.field-label) { color: var(--ink2); font: var(--type-control); }
  .compare :global(.setup .dw-text) { font: var(--type-meta); }
  .compare :global(.setup textarea), .compare :global(.setup input[type=text]), .compare :global(.cases textarea), .compare :global(.cases input[type=text]) {
    width: 100%; min-width: 0; padding: var(--s3); border: 0; border-radius: var(--r-box);
    background: var(--wash); color: var(--ink); font: var(--type-small); line-height: 1.5; resize: vertical;
  }
  .compare :global(.setup textarea) { min-height: 58px; font: var(--type-body); }
  .compare :global(.setup summary) { cursor: pointer; font: var(--type-small); color: var(--ink2); }
  .compare :global(.setup summary:hover) { color: var(--ink); }
  .compare :global(.setup .actions) { justify-content: space-between; }
  .compare :global(.setup .meta) { margin: 0; line-height: 1.55; }
  @media (max-width: 1100px) {
    .compare :global(.experiment) { gap: var(--s5); grid-template-columns: 246px minmax(0, 1fr); }
  }
  @media (max-width: 880px) {
    .compare :global(.experiment) { grid-template-columns: minmax(0, 1fr); gap: var(--s6); }
    .compare :global(.setup) { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .compare :global(.setup .full) { grid-column: 1 / -1; }
  }
  @media (max-width: 580px) {
    .dw-room-head { gap: var(--s3); }
    .compare :global(.setup) { grid-template-columns: minmax(0, 1fr); gap: var(--s3); }
    .compare :global(.setup .dw-text) { min-height: 36px; }
    .compare :global(.setup textarea), .compare :global(.setup input[type=text]), .compare :global(.cases textarea), .compare :global(.cases input[type=text]) { font-size: 16px; }
    .dw-room-head > div { order: 3; width: 100%; }
  }
</style>
