<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import { Icon, Segmented } from "@stdlogits/logprob";
  import { layerRunsText, layerTint } from "../../../lib/steering/layers";
  import { percent, points } from "../../../lib/compare/study";
  import StudyRequest from "./StudyRequest.svelte";
  import type { CalibrationCandidate, CalibrationReport, CalibrationMetrics } from "../../../lib/types";

  let { report, actions, use }: {
    report: CalibrationReport;
    actions?: Snippet;
    use?: Snippet<[string]>;
  } = $props();
  const bandNames: Record<CalibrationCandidate["band"], string> = { selected: "All selected", early: "Early", middle: "Middle", late: "Late" };
  const bands = $derived([...new Set(report.candidates.map(c => c.band))]);
  const alphas = $derived([...new Set(report.candidates.map(c => c.alpha))]);
  const depth = $derived(report.model.n_layers);
  const winner = $derived(report.selected === null ? null : report.candidates[report.selected]);
  const gain = $derived(report.spec.min_gain ?? 0.05);
  const drop = $derived(report.spec.max_drop ?? 0.03);
  const margin = $derived(report.spec.min_advantage);
  const tabs = [{ value: "tune", label: "Tuning" }, { value: "holdout", label: "Held out" }] as const;
  let split = $state<"tune" | "holdout">(untrack(() => report.holdout ? "holdout" : "tune"));
  let index = $state(untrack(() => report.selected ?? 0));
  const candidate = $derived(report.candidates[index]);
  const data = $derived(split === "holdout" && report.holdout ? report.holdout : candidate.tune);
  const prompt = $derived(split === "holdout" ? report.prompted_holdout : report.prompted_tune);
  let copied = $state("");

  async function copyInstruction(): Promise<void> {
    if (!report.spec.instruction) return;
    try {
      await navigator.clipboard.writeText(report.spec.instruction);
      copied = "Copied";
    } catch {
      copied = "Select the instruction to copy it";
    }
  }

  function choose(i: number): void {
    index = i;
    split = "tune";
  }

  function switchSplit(value: "tune" | "holdout"): void {
    if (value === "holdout" && report.selected !== null) index = report.selected;
    split = value;
  }

  function tint(c: CalibrationCandidate): string {
    const where = c.layers.reduce((sum, l) => sum + l, 0) / c.layers.length;
    const amount = Math.min(28, 5 + Math.abs(c.tune.gain) * 65);
    const color = c.tune.gain > 0 ? layerTint(where, depth) : "var(--ink)";
    return `color-mix(in oklch, ${color} ${amount}%, var(--wash))`;
  }

  function judgment(m: CalibrationMetrics): string {
    const issues: string[] = [];
    if (m.gain < gain) issues.push("gain below target");
    if (margin != null && m.advantage != null && m.advantage < margin) issues.push("below the required margin over prompting");
    if (m.worst_drop > drop) issues.push("control loss above limit");
    if (m.regressions) issues.push(`${m.regressions} lost control${m.regressions > 1 ? "s" : ""}`);
    return m.passed ? "Passed" : issues.join(" · ");
  }
</script>

<section class="dw-sec outcome" aria-label="Calibration outcome">
  <div class="dw-row run-actions">
    <h3>{report.outcome === "passed" ? "Passed the held-out check" : report.outcome === "failed" ? "Failed the held-out check" : "No setting passed all checks"}</h3>
    {@render actions?.()}
  </div>
  {#if winner && report.holdout}
    <div class="dw-row run-actions">
      <b class="expression">{winner.steering}</b>
      {@render use?.(winner.steering)}
    </div>
    {@const test = report.holdout}
    <p>Mean change <b>{points(test.gain)} pp</b> · {test.improved} of {test.targets} targets improved · largest control loss <b>{points(test.worst_drop).replace("+", "")} pp</b>.</p>
    {#if test.baseline_misses}
      <p>The original model missed or tied <b>{test.baseline_misses} of {test.controls} controls</b>. This check measures changes from that baseline.</p>
    {/if}
    {#if report.prompted_holdout && report.spec.instruction}
      {@const control = report.prompted_holdout}
      {@const difference = control.gain - test.gain}
      <div class="instruction">
        <p>
          Instruction only <b>{points(control.gain)} pp</b> · {judgment(control)}.
          {#if Math.abs(difference) >= 0.00005}
            The mean target score was {points(Math.abs(difference)).slice(1)} pp higher with <b>{difference > 0 ? "prompting" : "steering"}</b>.
          {/if}
        </p>
        <div class="dw-row run-actions">
          <span class="expression" dir="auto">{report.spec.instruction}</span>
          <button type="button" class="dw-text" onclick={copyInstruction}>{copied || "Copy instruction"}</button>
        </div>
      </div>
    {/if}
    {#if !report.holdout.passed}
      <p class="meta">{judgment(report.holdout)}. No other recipe was tried on these prompts.</p>
    {/if}
  {:else}
    <p>Held-out prompts were left unused. Inspect a setting below to see which check failed.</p>
    {#if report.prompted_tune}
      <p>On tuning examples the written instruction scored <b>{points(report.prompted_tune.gain)} pp</b> · {judgment(report.prompted_tune)}.</p>
    {/if}
  {/if}
</section>

<section class="dw-sec" aria-label="Strength by layer range">
  <div class="dw-row headrow">
    <h3>Tuning gain</h3>
    <span class="meta">Percentage points · a check means all requirements passed</span>
  </div>
  <div class="matrix" style:--bands={bands.length}>
    <span class="head">Strength</span>
    {#each bands as band}<span class="head">{bandNames[band]}</span>{/each}
    {#each alphas as alpha (alpha)}
      <span class="alpha">{alpha}</span>
      {#each bands as band}
        {@const i = report.candidates.findIndex(c => c.band === band && c.alpha === alpha)}
        {@const c = report.candidates[i]}
        <button type="button" class="cell" style:--cell={tint(c)} aria-pressed={i === index}
          aria-label="{bandNames[band]}, strength {alpha}, gain {points(c.tune.gain)} percentage points, {judgment(c.tune)}"
          data-tip={`L${layerRunsText(c.layers)} · ${judgment(c.tune)} · worst control change ${points(-c.tune.worst_drop)} pp`}
          onclick={() => choose(i)}>
          {points(c.tune.gain)}{#if c.tune.passed}<Icon name="check" />{/if}
        </button>
      {/each}
    {/each}
  </div>
  <p class="meta">Choose the smallest absolute strength that gains at least {+(gain * 100).toFixed(4)} pp and loses at most {+(drop * 100).toFixed(4)} pp on any control, with no lost leads.
    {#if margin != null}Steering must also beat prompting by {+(margin * 100).toFixed(4)} pp.{/if}
    Ties favor fewer layers, then higher gain.</p>
</section>

<section class="dw-sec" aria-label="Examples by setting">
  <div class="dw-row headrow">
    <h3>{bandNames[candidate.band]} · α {candidate.alpha}</h3>
    {#if report.holdout}<Segmented options={[...tabs]} label="Inspect scores" value={split} onchange={switchSplit} />{:else}<span class="head">Tuning only</span>{/if}
  </div>
  <p class="meta">L{layerRunsText(candidate.layers)} · {judgment(data)} · {points(data.gain)} pp mean target gain · {points(-data.worst_drop)} pp worst control change{#if data.advantage != null}{" · "}{points(data.advantage)} pp vs. instruction{/if}</p>
  <table>
    <thead>
      <tr>
        <th scope="col">Example</th>
        <th scope="col">Original</th><th scope="col">Steered</th>
        {#if prompt}<th scope="col">Instruction</th>{/if}
      </tr>
    </thead>
    <tbody>
      {#each data.scores as row, j (row.case_index)}
        {@const item = report.spec.cases[row.case_index]}
        {@const control = prompt?.scores[j]}
        <tr>
          <th scope="row">
            <span class="meta">{item.kind === "target" ? "Target" : "Control"} · {item.preferred} over {item.other}</span>
            {item.prompt}
            {#if item.kind === "preserve"}
              {#if row.base_log_odds <= 0}<span class="meta">Original {row.base_log_odds < 0 ? "missed" : "tied"}</span>
              {:else if row.log_odds <= 0}<span class="meta">Lost the original lead</span>{/if}
            {/if}
          </th>
          <td data-tip={`Log odds ${row.base_log_odds.toFixed(3)} · ${row.preferred_tokens} vs ${row.other_tokens} tokens`}>{percent(row.base)}</td>
          <td data-tip={`Log odds ${row.log_odds.toFixed(3)}`}>{percent(row.after)}
            <span class="change" class:up={row.after > row.base}>{points(row.after - row.base)}</span>
          </td>
          {#if control}
            <td>{percent(control.after)}<span class="change" class:up={control.after > row.base}>{points(control.after - row.base)}</span></td>
          {/if}
        </tr>
      {/each}
    </tbody>
  </table>
  {#if prompt}<p class="meta">Instruction only · {points(prompt.gain)} pp mean gain · {judgment(prompt)}</p>{/if}
  <p class="meta">The score is the probability of the preferred opening among these two choices. It measures a preference between strings. Use fresh held-out prompts if you adjust the test.</p>
</section>

<StudyRequest {report} />

<style>
  .headrow { justify-content: space-between; }
  .instruction { display: grid; gap: var(--s1); }
  .outcome { padding: var(--s5); border-radius: var(--r-row); background: var(--wash); font: var(--type-small); }
  .outcome b { font-weight: 600; color: var(--ink); }
  .expression { overflow-wrap: anywhere; margin-right: auto; }
  .outcome :global(.dw-quiet) { background: var(--paper); }
  .matrix { display: grid; grid-template-columns: minmax(62px, auto) repeat(var(--bands), minmax(0, 1fr)); align-items: center; gap: var(--s1); text-align: center; }
  .matrix .head { padding-bottom: var(--s1); }
  .alpha { font: var(--type-control); color: var(--ink2); }
  .cell { border: 0; min-width: 0; min-height: 44px; display: flex; align-items: center; justify-content: center; gap: var(--s1); padding: 0; border-radius: var(--r-col); background: var(--cell); color: var(--ink); font: var(--type-control); cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .cell :global(svg) { height: 15px; width: 15px; }
  .cell:hover { background: var(--wash2); }
  .cell[aria-pressed="true"] { color: var(--paper); background: var(--ink); }
  table { width: 100%; border-spacing: 0 var(--s2); text-align: right; font: var(--type-small); }
  td, th { padding: var(--s2); }
  th { font: var(--type-control); }
  th:first-child { text-align: left; overflow-wrap: anywhere; }
  tbody th { width: 58%; }
  tbody th .meta, .change { display: block; }
  tbody tr { background: var(--wash); }
  tbody th:first-child { border-radius: var(--r-col) 0 0 var(--r-col); }
  tbody td:last-child { border-radius: 0 var(--r-col) var(--r-col) 0; }
  .change { margin-top: var(--s1); font: var(--type-meta); color: var(--ink2); }
  .change.up { color: var(--ink); font-weight: 600; }
  @media (max-width: 560px) {
    .matrix { grid-template-columns: 52px repeat(var(--bands), minmax(0,1fr)); gap: 3px; }
    .cell { flex-direction: column; gap: 0; font-size: 13px; }
    .outcome { padding: var(--s4); }
    th, td { font-size: 12px; padding: var(--s2) 3px; overflow-wrap: anywhere; }
    tbody th { width: 42%; }
  }
</style>
