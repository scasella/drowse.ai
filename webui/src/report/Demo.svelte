<script lang="ts">
  // A recorded run is useful on a phone without WebGPU too. This page
  // has no runtime client, application state, storage or model downloader.
  import { Segmented } from "@stdlogits/logprob";
  import type { ComparisonReport, CalibrationReport } from "../lib/types";
  import { readStudyFile } from "../lib/compare/files";
  import { readReport, type SavedReport } from "./readReport";
  import Report from "./Report.svelte";

  let { comparison, calibration, root }: {
    comparison: ComparisonReport;
    calibration: CalibrationReport;
    root: string;
  } = $props();
  const views = [
    { value: "blind", label: "Blind review" },
    { value: "replies", label: "Token trace" },
    { value: "calibrate", label: "Find strength" },
  ] as const;
  type View = typeof views[number]["value"];
  function selected(): View {
    return views.find(item => location.hash === "#" + item.value)?.value ?? "blind";
  }
  let view = $state<View>(selected());
  let revealed = $state(false);
  let saved = $state.raw<SavedReport | null>(null);
  let blind = $state(false);
  let error = $state("");
  let reading = $state(false);
  let file: HTMLInputElement;

  async function openFile() {
    const selected = file.files?.[0];
    file.value = "";
    if (!selected || reading) return;
    reading = true;
    error = "";
    try {
      saved = readReport(await readStudyFile(selected));
      blind = false;
      window.scrollTo(0, 0);
    } catch (e) {
      error = e instanceof Error ? e.message : "This file could not be read.";
    } finally { reading = false; }
  }
  function closeFile() {
    saved = null;
    error = "";
    revealed = false;
    window.scrollTo(0, 0);
  }
  const live = $derived(root + "app?choose=1&model=gemma3-270m-instruct-f16&compare=" +
    (view === "calibrate" ? "calibrate" : "humor"));
  function change(next: View): void {
    if (next !== view) revealed = false;
    view = next;
    history.replaceState(null, "", "#" + next);
    window.scrollTo(0, 0);
  }
</script>

<svelte:window onhashchange={() => { view = selected(); revealed = false; }} />
<div class="tour">
  <nav aria-label="Drowse Compare">
    <a href={root} class="dw-mark">drowse <span>Compare</span></a>
    <div class="actions">
      <input hidden type="file" bind:this={file} accept=".json,application/json" onchange={openFile} />
      <button class="dw-text" type="button" disabled={reading} onclick={() => file.click()}>Open report</button>
      {#if saved}
        <button class="dw-quiet" type="button" onclick={closeFile}>Back to example</button>
      {:else}
        <a class="dw-button" href={live}>Try on my GPU</a>
      {/if}
    </div>
  </nav>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if saved}
    <p class="meta">Opened on this device. No upload or model run. The file’s measurements have not been verified.</p>
    {#if "replies" in saved}
      <div class="options"><Segmented label="Report view" options={views.slice(0, 2)} value={blind ? "blind" : "replies"}
        onchange={v => blind = v === "blind"} /></div>
    {/if}
  {:else}
    <div class="options"><Segmented label="Explore an experiment" options={[...views]} value={view} onchange={change} /></div>
    <p class="note">
      {#if view === "blind" && !revealed}Three answers from one model. Which would you keep?
      {:else if view === "blind"}See how steering and a written instruction changed the answer.
      {:else if view === "replies"}Pick a token to see its odds and what changed when steering skipped a group of layers.
      {:else}Choose a strength on five examples, then test it on five the search never saw.
      {/if}
    </p>
    <p class="meta">Explore this recording without a download. To run your own prompt, choose a model in a WebGPU browser.</p>
  {/if}
</div>
{#if saved}
  {#key saved}{#key blind}<Report report={saved} local {blind} />{/key}{/key}
{:else if view === "calibrate"}
  <Report demo report={calibration} />
{:else}
  {#key view}<Report demo report={comparison} blind={view === "blind"} onreveal={() => revealed = true} />{/key}
{/if}

<style>
  .tour { max-width: 1152px; margin: auto; padding: var(--s5) var(--s6) 0; }
  nav { display: flex; align-items: center; justify-content: space-between; gap: var(--s2); }
  nav a { text-decoration: none; }
  .actions { display: flex; align-items: center; gap: var(--s3); }
  [role="alert"] { margin: var(--s3) auto; text-align: center; color: var(--ink); }
  @media (max-width: 480px) {
    .dw-mark span { display: none; }
    .actions { gap: var(--s2); }
    .actions button, .actions a { padding-inline: 8px; font: var(--type-small); }
    .actions .dw-text { padding: 0; }
  }
  .dw-mark span { color: var(--ink2); font-weight: 400; }
  .options { margin-block: var(--s4) var(--s3); display: flex; justify-content: center; }
  .note { color: var(--ink); font: var(--type-lead); max-width: 64ch; text-align: center; margin: auto; text-wrap: balance; }
  .meta { text-align: center; text-wrap: balance; margin: var(--s2) auto var(--s3); }
  @media (max-width: 720px) {
    .tour { padding-inline: var(--s4); }
    .options { margin-block: var(--s4); }
    .options :global(.seg button) { padding-inline: clamp(6px, 2.4vw, 14px); font-size: clamp(13px, 3.7vw, 16px); min-height: 40px; }
    .dw-button { padding: 0 var(--s3); font: var(--type-small); }
    .dw-mark { font-size: 18px; }
  }
  @media (max-width: 360px) { .dw-mark span { display: none; } }
</style>
