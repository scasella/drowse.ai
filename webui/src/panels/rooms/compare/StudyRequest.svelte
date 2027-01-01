<script lang="ts">
  import type { CalibrationReport, ComparisonReport } from "../../../lib/types";

  let { report }: { report: ComparisonReport | CalibrationReport } = $props();
  const tool = $derived("replies" in report ? "drowse_compare_replies" : "drowse_calibrate_steering");
  const setup = $derived(JSON.stringify(report.spec, null, 2));
  let open = $state(false);
  let message = $state("");
  let snippet = $state<HTMLElement>();

  async function copy(): Promise<void> {
    const text = setup;
    try {
      await navigator.clipboard.writeText(text);
      if (text === setup) message = "Setup copied";
    } catch {
      if (text !== setup || !snippet) return;
      const range = document.createRange();
      range.selectNodeContents(snippet);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      message = "Use Copy on the selected text.";
    }
  }
</script>

<details bind:open>
  <summary>Reuse this setup</summary>
  {#if open}
    <div class="dw-sec">
      <p>Save the setup and open it in Compare with the same model and fitted directions. You can edit it before running. Results may differ across devices.</p>
      <p class="meta">For a browser agent with WebMCP, use <code>{tool}</code> with these inputs. They include the prompts. Only share them if you want to.</p>
      <pre dir="ltr"><code bind:this={snippet}>{setup}</code></pre>
      <div class="dw-row">
        <button type="button" class="dw-quiet" onclick={copy}>Copy setup JSON</button>
        <span role="status" class="meta">{message}</span>
      </div>
    </div>
  {/if}
</details>

<style>
  details { min-width: 0; }
  summary { cursor: pointer; font: var(--type-control); color: var(--ink); }
  .dw-sec { margin-top: var(--s4); min-width: 0; }
  p:not(.meta) { font: var(--type-small); color: var(--ink2); max-width: 80ch; }
  pre { margin: 0; min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; overflow-y: auto;
        max-height: min(380px, 55dvh); padding: var(--s4); background: var(--wash); border-radius: var(--r-box); }
  code { font: 13px/1.6 ui-monospace, monospace; color: var(--ink); }
  @media print { details { display: none; } }
</style>
