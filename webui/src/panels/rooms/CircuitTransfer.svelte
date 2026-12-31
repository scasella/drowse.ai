<script lang="ts">
  import type { RuntimePlatonicService } from "../../lib/runtime/contracts";
  import type { CircuitSignature, CircuitTransferReport } from "../../lib/types";
  import { userFacingError } from "../../lib/runtime/userFacingError";

  let { service, selected }: { service: RuntimePlatonicService; selected: string | null } = $props();
  let units = $state("");
  let probes = $state("");
  let contrasts = $state("");
  let signature = $state<File | null>(null);
  let busy = $state(false);
  let error = $state("");
  let report = $state<CircuitTransferReport | null>(null);
  const canAdd = $derived(selected && /^L\d+\/(Q|ov)\d+$/.test(selected) && !units.split(/[\s,]+/).includes(selected));

  async function run(mode: "export" | "transfer") {
    busy = true;
    error = "";
    report = null;
    try {
      if (mode === "export") {
        const result = await service.exportCircuit({
          units: units.split(/[\s,]+/).filter(Boolean),
          probe_prompts: probes.split("\n").map(s => s.trim()).filter(Boolean),
        });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }));
        link.download = "circuit.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      } else if (signature) {
        const source: CircuitSignature = JSON.parse(await signature.text());
        const items = JSON.parse(contrasts);
        if (!Array.isArray(items)) throw new Error("Enter contrasts as a JSON array.");
        report = await service.transferCircuit({ signature: source, contrast_items: items });
      }
    } catch (e) {
      error = userFacingError(e, "Check the signature and contrasts and try again.");
    } finally {
      busy = false;
    }
  }
</script>

<details class="dw-sec">
  <summary class="head">Export / Transfer circuit</summary>
  <div class="circuit">
    <section>
      <div class="dw-sec-head">
        <label for="circuit-units">Source units</label>
        {#if canAdd}<button class="dw-text" disabled={busy} onclick={() => units = [units, selected].filter(Boolean).join(", ")}>Add {selected}</button>{/if}
      </div>
      <input id="circuit-units" bind:value={units} placeholder="L2/Q0, L3/Q1" disabled={busy} />
      <label for="circuit-probes">Yes/no probes · one per line</label>
      <textarea id="circuit-probes" bind:value={probes} rows="4" disabled={busy}></textarea>
      <button class="dw-quiet" disabled={busy || !units.trim() || !probes.trim()} onclick={() => run("export")}>Export signature</button>
    </section>
    <section>
      <label for="circuit-file">Source signature</label>
      <input id="circuit-file" type="file" accept=".json" disabled={busy}
        onchange={e => { signature = e.currentTarget.files?.[0] ?? null; report = null; }} />
      <label for="circuit-test">Held-out contrasts · JSON array</label>
      <textarea id="circuit-test" rows="4" disabled={busy} bind:value={contrasts} oninput={() => report = null}
        placeholder={'[{"prompt":"Can penguins fly?", "positive":"yes", "negative":"no", "direction":-1}]'}></textarea>
      <button class="dw-quiet" disabled={busy || !signature || !contrasts.trim()} onclick={() => run("transfer")}>Transfer circuit</button>
    </section>
  </div>
  <p class="meta">Direction +1 predicts higher positive log odds after mean ablation, −1 lower. Omit it to use the source circuit’s sign.</p>
  {#if busy}<p role="status">Measuring circuit effects…</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
  {#if report}
    <div role="status">
      <strong>{(100 * report.fraction_predicted_direction).toFixed(1)}% in the predicted direction</strong>
      · p = {report.p_value.toPrecision(3)} · {report.null_rates.length} random circuits
      {#each Object.entries(report.matches) as [src, dst]}
        <p class="meta">{src} → {dst} · similarity {report.similarities[src].toFixed(3)}</p>
      {/each}
    </div>
  {/if}
</details>

<style>
  summary { cursor: pointer; }
  .circuit { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: var(--s5); margin-block: var(--s4); }
  section { display: grid; gap: var(--s2); min-width: 0; }
  input, textarea { min-width: 0; width: 100%; color: var(--ink); background: var(--field); border: 0; border-radius: var(--r-row); padding: var(--s3); font: inherit; }
  textarea { resize: vertical; }
  button { justify-self: start; }
</style>
