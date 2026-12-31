<script lang="ts">
  import { runtimeClient } from "../../lib/runtime/client";
  import { userFacingError } from "../../lib/runtime/userFacingError";
  import { loomTree, refreshLoomTree } from "../../lib/stores/loom.svelte";
  import { genStatus } from "../../lib/stores.svelte";
  import type { DivergenceReport } from "../../lib/types";

  let { name }: { name: string } = $props();
  const service = runtimeClient.compiler;
  const leaf = $derived(loomTree.active_node_id);
  let busy = $state(false);
  let message = $state("");
  let result = $state<{ node: string; name: string; data: DivergenceReport }>();
  const meter = $derived(result?.node === leaf && result?.name === name ? result?.data : undefined);

  async function run(fill: boolean) {
    const node = leaf;
    const probe = name;
    if (!service || !node || busy) return;
    message = "";
    busy = true;
    try {
      if (fill) {
        const reply = await service.backfill(probe, { leaf_node_id: node });
        await refreshLoomTree(true);
        message = `${reply.tokens_updated} tokens updated`;
        if (reply.skipped.length) message += ` · ${reply.skipped.length} skipped`;
        const mismatches = Object.values(reply.skip_reasons).filter(reason => reason === "adapter_mismatch").length;
        if (mismatches) message += ` (${mismatches} with missing or changed adapters)`;
      }
      const data = await service.divergence({ node_id: node, probe_name: probe });
      result = { node, name: probe, data };
    } catch (err) { message = userFacingError(err); }
    finally { busy = false; }
  }
</script>

{#if service}
  <div class="history">
    <div class="dw-row">
      <button class="dw-text" disabled={!leaf || genStatus.active || busy} onclick={() => run(true)}>Backfill thread</button>
      <button class="dw-quiet" disabled={!leaf || genStatus.active || busy} onclick={() => run(false)}
        title="Selected reply. Assumes positive probe scores mean greater confidence. This does not verify factual accuracy.">
        Confabulation Divergence
        {#if meter?.scored_tokens} · {meter.flagged_tokens}/{meter.scored_tokens}{/if}
      </button>
    </div>
    {#if busy || message}<span class="meta" role="status">{busy ? "Reading thread…" : message}</span>{/if}
    {#if meter}
      {#if meter.scored_tokens}
        <span class="meta">Peak gap {meter.peak_divergence?.toFixed(3)} · {meter.spans.length} spans with p ≥ 0.8 and score ≤ 0</span>
      {:else}
        <span class="meta">Select a reply with saved token probabilities and probe scores.</span>
      {/if}
    {/if}
  </div>
{/if}

<style>
  .history { display: grid; gap: var(--s1); margin: var(--s1) 0 var(--s2); }
  button { font: var(--type-meta); }
</style>
