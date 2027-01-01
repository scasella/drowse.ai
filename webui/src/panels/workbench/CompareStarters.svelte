<script lang="ts">
  import { Icon } from "@stdlogits/logprob";
  import { FORMAL, STARTERS } from "../../lib/compare/study";
  import { runtimeClient } from "../../lib/runtime/client";
  import { goto } from "../../lib/stores/rooms.svelte";
  import { manifoldByName } from "../../lib/stores/steering.svelte";
  import { openComparison, studyJob } from "../../lib/stores/compare.svelte";

  const examples = STARTERS.slice(0, 2);
</script>

<section aria-label="Try an experiment">
  <h2 class="dw-title">What changes a reply?</h2>
  <p class="hint">Write a message below or open a comparison.</p>
  {#each examples as example (example.name)}
    <button type="button" disabled={!!studyJob.mode} onclick={() => openComparison({ kind: "starter", example })}>
      <span class="label">{example.label}</span>
      <span class="sample">{example.preview}</span>
      <span class="arrow"><Icon name="right" /></span>
    </button>
  {/each}
  {#if runtimeClient.verify?.calibrate && manifoldByName(FORMAL.selector.split("%")[0])}
    <button type="button" disabled={!!studyJob.mode} onclick={() => goto("compare", "calibrate")}>
      <span class="label">Find a steering strength</span>
      <span class="sample">Test greetings and check other answers</span>
      <span class="arrow"><Icon name="right" /></span>
    </button>
  {/if}
</section>

<style>
  section { display: grid; gap: var(--s2); width: 100%; min-width: 0; }
  .hint { color: var(--ink2); font: var(--type-small); margin: 0 0 var(--s3); }
  button {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--s1) var(--s3);
    padding: var(--s3) var(--s4);
    border: 0;
    border-radius: var(--r-box);
    color: var(--ink2);
    background: var(--wash);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  button:disabled { opacity: 0.55; cursor: default; }
  button:hover:not(:disabled) { background: var(--wash2); }
  button:active:not(:disabled) { scale: 0.99; }
  .label { color: var(--ink); font: var(--type-label); }
  .sample { font: var(--type-small); }
  .arrow { grid-row: 1 / 3; grid-column: 2; display: grid; }
  @media (max-width: 720px) {
    h2 { font-size: 26px; line-height: 1.15; }
    .hint { margin-bottom: var(--s1); }
  }
</style>
