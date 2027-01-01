<script lang="ts">
  import { untrack } from "svelte";
  import { blindOrder, type BlindChoice } from "../../../lib/compare/study";
  import type { ComparisonReport } from "../../../lib/types";

  let { report, reveal }: {
    report: ComparisonReport;
    reveal: (choice: BlindChoice | null) => void;
  } = $props();
  const order = untrack(() => blindOrder(report.replies.length));
</script>

<section class="dw-sec" aria-label="Blind review">
  <h3>Which answer would you keep?</h3>
  <p class="meta">The order is shuffled. Choose a reply before seeing the labels, or reveal them together. Your choice stays in this tab.</p>
  <div class="answers">
    {#each order as i, j}
      {@const option = String.fromCharCode(65 + j)}
      <article>
        <h4>Answer {option}</h4>
        <p dir="auto">{report.replies[i].text || "No visible reply"}</p>
        {#if report.replies[i].finish_reason === "length"}<span class="meta">Reached the {report.spec.max_tokens}-token limit</span>{/if}
        <button type="button" class="dw-quiet" onclick={() => reveal({ order, pick: i })}>Choose {option}</button>
      </article>
    {/each}
  </div>
  <div class="dw-row">
    <button class="dw-quiet" type="button" onclick={() => reveal({ order, pick: "tie" })}>No preference</button>
    <button class="dw-text" type="button" onclick={() => reveal(null)}>Reveal without choosing</button>
  </div>
</section>

<style>
  section { container-type: inline-size; }
  .answers { display: grid; gap: var(--s3); }
  @container (min-width: 810px) {
    .answers { grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }
  }
  article { min-width: 0; grid-template-rows: auto 1fr auto; padding: var(--s4) var(--s5); background: var(--wash); border-radius: var(--r-box); display: grid; gap: var(--s3); }
  h4 { font: var(--type-control); color: var(--ink2); }
  p:not(.meta) { font: var(--type-body); line-height: 1.6; color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere; }
  article .dw-quiet { align-self: end; }
  .dw-quiet { justify-self: start; background: var(--paper); }
</style>
