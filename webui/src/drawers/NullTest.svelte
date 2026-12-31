<script lang="ts">
  import { runtimeClient } from "../lib/runtime/client";
  import { describeError } from "../lib/runtime/errors";
  import Select from "../lib/Select.svelte";
  import type { GeometryProbeInfo, NullArenaJSON } from "../lib/types";

  let { probe, selector }: { probe: GeometryProbeInfo; selector: string } = $props();
  let node = $state("");
  let alpha = $state(0.25);
  let prompt = $state("");
  let positive = $state("");
  let negative = $state("");
  let busy = $state(false);
  let result = $state<NullArenaJSON | null>(null);
  let error = $state("");
  const chooseNode = $derived(probe.node_count > 1 && !selector.includes("%"));
  const target = $derived(chooseNode ? `${selector}%${node || probe.node_labels[0]}` : selector);
  const ready = $derived(prompt.trim() && positive.trim() && negative.trim() && positive !== negative && alpha >= 0.01 && alpha <= 2);
  const inputs = $derived(JSON.stringify([target, prompt, positive, negative, alpha]));
  let tested = $state("");

  async function test() {
    if (!runtimeClient.verify || busy || !ready) return;
    tested = inputs;
    busy = true;
    error = "";
    result = null;
    try {
      result = await runtimeClient.verify.nullTest({ selector: target, prompts: [prompt], positive, negative, alpha, n_nulls: 99 });
    } catch (e) {
      error = describeError(e);
    } finally {
      busy = false;
    }
  }
</script>

<section class="dw-sec" aria-label="Matched random directions">
  <div class="dw-sec-head"><span class="head" data-tip={target}>Behavioral test</span></div>
  {#if chooseNode}
    <Select ariaLabel="Target node" value={node || probe.node_labels[0]} disabled={busy}
      options={probe.node_labels.map(value => ({ value, label: value }))} onchange={v => node = v} />
  {/if}
  <p class="meta">Compare the change in preference for the first answer over the second.
    {#if !probe.is_affine} Tests the straight direction from the neutral point to this node.{/if}</p>
  <label class="scale">Steering scale (α)
    <input class="input" type="number" min="0.01" max="2" step="0.01" bind:value={alpha} disabled={busy} />
  </label>
  <p class="meta">Results depend on scale. Check the stability envelope first, especially on quantized models.</p>
  <input class="input" aria-label="Test prompt" placeholder="Prompt" bind:value={prompt} disabled={busy} />
  <div class="answers">
    <input class="input" aria-label="Preferred answer" placeholder="First answer" bind:value={positive} disabled={busy} />
    <input class="input" aria-label="Contrast answer" placeholder="Second answer" bind:value={negative} disabled={busy} />
  </div>
  <button type="button" class="dw-quiet" disabled={!ready || busy} onclick={test}>{busy ? "Testing…" : "Test vs. 99 randoms"}</button>
  {#if tested === inputs && result}
    <div role="status" class="verdict">
      <b>{result.verdict === "VERIFIED_CAUSAL" ? "Verified causal" : result.verdict === "BORDERLINE" ? "Borderline" : "Indistinguishable from null"}</b>
      <span class="meta">Δ {result.target_delta.toFixed(3)} · random mean {result.null_mean.toFixed(3)} · p {result.p_value.toFixed(2)}</span>
    </div>
  {:else if error && tested === inputs}<p class="meta" role="alert">{error}</p>{/if}
</section>

<style>
  .scale { display: grid; grid-template-columns: 1fr 6em; align-items: center; gap: var(--s2); }
  .answers { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s2); }
  input { width: 100%; min-width: 0; }
  .verdict { display: grid; gap: var(--s1); padding: var(--s3); border-radius: var(--r-box); background: var(--wash); font: var(--type-small); }
</style>
