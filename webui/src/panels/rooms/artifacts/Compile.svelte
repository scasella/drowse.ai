<script lang="ts">
  import Select from "../../../lib/Select.svelte";
  import { runtimeClient } from "../../../lib/runtime/client";
  import { userFacingError } from "../../../lib/runtime/userFacingError";
  import type { CompileResponse } from "../../../lib/types";
  import { probeRack } from "../../../lib/stores/probes.svelte";

  const service = runtimeClient.compiler;
  const options = (["auto", "code", "trace", "prose"] as const).map(value => ({ value, label: value }));
  let domain = $state<(typeof options)[number]["value"]>("auto");
  const bands = (["all", "middle", "late"] as const).map(value => ({ value, label: value }));
  let layerBand = $state<(typeof bands)[number]["value"]>("all");
  let selector = $state("");
  let corpus = $state("");
  let labelInput = $state("");
  let report = $state<CompileResponse>();
  let busy = $state(false);
  let error = $state("");
  let copied = $state("");
  const fmt = (v: number | null) => v === null ? "n/a" : v.toFixed(3);

  async function compile() {
    if (!service || busy) return;
    error = copied = "";
    report = undefined;
    busy = true;
    try {
      const texts = corpus.trimStart().startsWith("[") ? JSON.parse(corpus) : corpus.split(/\r?\n/).filter(x => x.trim());
      if (!Array.isArray(texts) || texts.length < 4 || texts.some(t => typeof t !== "string" || !t.trim()))
        throw new Error("Enter at least four nonempty documents.");
      const labels = labelInput.trim() ? labelInput.trim().split(/[\s,]+/).map(Number) : undefined;
      report = await service.distill({ labels, selector: selector.trim(), texts, domain, layer_band: layerBand });
    } catch (err) { error = userFacingError(err); }
    finally { busy = false; }
  }

  async function copy(name: string, source: string) {
    try {
      await navigator.clipboard.writeText(source);
      copied = name;
    } catch { error = "Clipboard unavailable. Download the file to save it."; }
  }

  function download(name: string, source: string) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([source], { type: "text/plain;charset=utf-8" }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
</script>

{#if service}
  <div class="compiler">
    <section class="dw-sec">
      <div class="dw-sec-head"><span class="head">Compile a probe</span></div>
      <p class="meta">Train a text scanner and a compact rule on the probe’s whitened coordinates. Scores measure agreement on this holdout only. Test again on out-of-distribution data before deployment.</p>
      <form onsubmit={event => { event.preventDefault(); void compile(); }}>
        <div class="inputs">
          <label>Geometry probe
            <input required list="teachers" placeholder="Attached name or fitted selector" bind:value={selector} disabled={busy} />
          </label>
          <datalist id="teachers">
            {#each Array.from(probeRack.entries.values()) as entry}
              {#if entry.info.family === "geometry"}<option value={entry.info.name}></option>{/if}
            {/each}
          </datalist>
          <div>Domain<Select bind:value={domain} {options} ariaLabel="Domain" disabled={busy} /></div>
          <div>Layer band<Select bind:value={layerBand} options={bands} ariaLabel="Layer band" disabled={busy} /></div>
        </div>
        <label>Corpus
          <textarea rows="8" required disabled={busy} bind:value={corpus} placeholder="One document per line, or a JSON array of strings for multiline examples. Supply at least four."></textarea>
        </label>
        <label>Binary labels (optional)
          <input disabled={busy} bind:value={labelInput} placeholder="One 0 or 1 per document, separated by commas" />
        </label>
        <div class="dw-row">
          <button class="dw-button" disabled={busy || !selector.trim() || !corpus.trim()}>{busy ? "Scoring corpus…" : "Compile"}</button>
          <span class="meta">30% holdout · up to 12 weights</span>
        </div>
      </form>
      {#if error}<p role="alert">{error}</p>{/if}
    </section>
    {#if report}
      <section class="dw-sec">
        <div class="dw-sec-head"><span class="head">{report.selector} · {report.domain}</span>
          <span class="meta">{report.train_count} train · {report.heldout_indices.length} held out</span>
        </div>
        <div class="banner" class:saturated={report.tier1_saturated} role="status">
          <strong>{report.tier1_saturated ? "Tier 1 saturated" : "Tier 1 met threshold"}</strong>
          <span>{report.fidelity_metric} {fmt(report.fidelity)} / {fmt(report.fidelity_threshold)}</span>
          <div>{report.boundary}</div>
        </div>
        <div class="metrics">
          <table>
            <thead><tr><th>Method</th><th>AUROC</th><th>Teacher AUROC</th><th>R²</th><th>Spearman</th><th>µs/doc</th><th>Speedup</th></tr></thead>
            <tbody>
              <tr><th>Teacher</th><td>{fmt(report.teacher_auroc)}</td><td>n/a</td><td>n/a</td><td>n/a</td><td>{fmt(report.teacher_microseconds_per_doc)}</td><td>1×</td></tr>
              {#each [report.tier1, report.tier2] as rule, i}
                <tr><th>{i ? "Tier 2 · rule only" : "Tier 1 · text"}</th>
                  <td>{fmt(rule.heldout_auroc)}</td><td>{fmt(rule.heldout_teacher_auroc)}</td><td>{fmt(rule.heldout_r2)}</td><td>{fmt(rule.heldout_spearman)}</td>
                  <td>{fmt(rule.microseconds_per_doc)}</td><td>{rule.speedup_vs_teacher.toFixed(1)}×</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        {#if report.label_source === "binary"}
          <p class="meta">Excess AUROC retention {fmt(report.excess_auroc_retention)}</p>
        {/if}
        <p class="meta">AUROC uses {report.label_source === "binary" ? "your binary labels" : "the training median"}. Unavailable scores show as n/a. Tier 2 requires encoder coordinates and excludes encoder time.</p>
        {#each Object.entries(report.sources) as [name, source]}
          <div class="dw-row">
            <strong>{name}</strong>
            <button class="dw-text" onclick={() => copy(name,source)}>{copied === name ? "Copied" : "Copy"}</button>
            <button class="dw-quiet" onclick={() => download(name,source)}>Download</button>
          </div>
        {/each}
        <details><summary>Weights and fidelity receipt</summary>
          <pre>{report.sources["guard.json"]}</pre>
        </details>
      </section>
    {/if}
  </div>
{/if}

<style>
  .compiler, form, label, .inputs > div { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s3); }
  .compiler { container-type: inline-size; max-width: 840px; min-width: 0; gap: var(--s5); font: var(--type-small); }
  .inputs { display: grid; grid-template-columns: minmax(0, 1fr) repeat(2, minmax(110px, 22%)); gap: var(--s3); }
  @container (max-width: 520px) { .inputs { grid-template-columns: repeat(2, minmax(0, 1fr)); } .inputs label { grid-column: 1 / -1; } }
  label, .inputs > div { gap: var(--s1); }
  input, textarea { border: 0; min-width: 0; padding: var(--s3); background: var(--field); color: var(--ink); border-radius: var(--r-row); font: inherit; }
  textarea { resize: vertical; }
  .metrics, pre { overflow: auto; }
  .banner { padding: var(--s3); background: var(--wash); border-radius: var(--r-row); }
  .banner span { margin-left: var(--s2); }
  .saturated { background: var(--ink); color: var(--paper); }
  table { width: 100%; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  th, td { padding: var(--s2); }
  th:first-child { text-align: left; }
</style>
