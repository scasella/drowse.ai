<script lang="ts">
  // Keep this graph free of live session, API, WebMCP and workspace stores.
  import { tick, untrack } from "svelte";
  import ReplyResults from "../panels/rooms/compare/ReplyResults.svelte";
  import CalibrationResults from "../panels/rooms/compare/CalibrationResults.svelte";
  import BlindReview from "../panels/rooms/compare/BlindReview.svelte";
  import { downloadBlob } from "../lib/download";
  import { downloadStudy } from "../lib/compare/files";
  import { choiceLabel, modelLabel, reviewText, type BlindChoice } from "../lib/compare/study";
  import type { ComparisonReport, CalibrationReport } from "../lib/types";

  let { report, blind = false, demo = false, local = false, onreveal }: {
    report: ComparisonReport | CalibrationReport;
    blind?: boolean;
    demo?: boolean;
    local?: boolean;
    onreveal?: () => void;
  } = $props();
  let reviewing = $state(untrack(() => blind && "replies" in report));
  let decision = $state.raw<BlindChoice | null>(null);
  let prompt = $state<HTMLHeadingElement>();

  async function reveal(result: BlindChoice | null): Promise<void> {
    decision = result;
    reviewing = false;
    onreveal?.();
    await tick();
    prompt?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  function saveReview(): void {
    if (!decision || !("replies" in report)) return;
    downloadBlob(new Blob([reviewText(report, decision)], { type: "text/plain;charset=utf-8" }), "drowse-review.txt");
  }
</script>

<main class="dw-room" class:reviewing class:demo>
  <header>
    <div class="dw-row">
      {#if !demo && !local}<span class="dw-mark">drowse</span>{/if}
      <span class="meta">{demo ? "Recorded on WebGPU · Gemma 3 270M" : reviewing ? "Blind review" : `${local ? "Local report" : "Offline report"} · ${report.model.model_id}`}</span>
    </div>
    {#if !reviewing}
      <div class="dw-row">
        <button type="button" class="dw-text" onclick={() => downloadStudy(report)}>Save JSON</button>
        <button type="button" class="dw-quiet" onclick={() => downloadStudy(report.spec)}>Save setup</button>
      </div>
    {/if}
  </header>
  {#if "replies" in report}
    <section class="intro">
      <h1 class="dw-title" dir="auto" tabindex="-1" bind:this={prompt}>{report.spec.prompt}</h1>
      {#if !reviewing}
        {#if report.spec.steering}<p><strong>Recipe</strong> {report.spec.steering}</p>{/if}
        {#if report.spec.instruction}<p><strong>Written instruction</strong> {report.spec.instruction}</p>{/if}
      {/if}
    </section>
    <div class="study-results">
      {#if reviewing}
        <BlindReview {report} {reveal} />
      {:else}
        {#if decision}
          <div class="dw-row">
            <span role="status">Your blind pick · <strong>{choiceLabel(report, decision)}</strong></span>
            <button type="button" class="dw-quiet" onclick={saveReview}>Save review as text</button>
          </div>
        {/if}
        <ReplyResults {report} />
      {/if}
    </div>
  {:else}
    <section class="intro">
      <h1 class="dw-title">{demo ? "Will the model start with “Dear”?" : `Calibrating ${report.spec.selector}`}</h1>
      <p>{report.spec.cases.length} examples · {report.candidates.length} settings · joint probabilities of two answer openings</p>
    </section>
    <div class="study-results"><CalibrationResults {report} /></div>
  {/if}
  <footer class="meta">
    {#if reviewing}
      <p>Nothing is sent. Choosing an answer reveals the full report and lets you save your review with the prompt, replies and settings.</p>
    {:else}
      <p>Generated with Drowse {report.model.drowse_version} · {modelLabel(report.model)} · {report.model.fingerprint}</p>
      <p>These are saved measurements. This file runs locally and does not verify their origin. To reproduce them, save the setup and open it in Drowse → Compare with the same model and fitted directions.</p>
    {/if}
  </footer>
</main>

<style>
  main { max-width: 1152px; margin: auto; overflow-wrap: anywhere; }
  header { display: flex; gap: var(--s3); flex-wrap: wrap; justify-content: space-between; align-items: center; }
  header .dw-row { min-width: 0; }
  .intro, footer { display: grid; gap: var(--s2); min-width: 0; }
  .intro p { color: var(--ink2); font: var(--type-small); white-space: pre-wrap; }
  h1 { max-width: 48ch; white-space: pre-wrap; outline: none; }
  main.reviewing .intro { max-width: 760px; }
  main.demo { row-gap: var(--s4); padding-top: var(--s4); }
  strong { color: var(--ink); margin-right: var(--s2); }
  @media print {
    :global(*) { print-color-adjust: exact; }
    header button { display: none; }
    :global(table), :global(.answer), :global(.inspect) { break-inside: avoid; }
  }
</style>
