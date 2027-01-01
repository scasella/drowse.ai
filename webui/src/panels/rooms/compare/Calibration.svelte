<script lang="ts">
  import { tick } from "svelte";
  import { Switch } from "@stdlogits/logprob";
  import Select from "../../../lib/Select.svelte";
  import NumberInput from "../../../lib/NumberInput.svelte";
  import { runtimeClient } from "../../../lib/runtime/client";
  import { genStatus } from "../../../lib/stores/chat.svelte";
  import { creating, openComparison, runStudy, studyJob } from "../../../lib/stores/compare.svelte";
  import { route } from "../../../lib/stores/rooms.svelte";
  import { FORMAL, casesProblem, exampleCases, strengths, type Direction } from "../../../lib/compare/study";
  import { downloadStudy } from "../../../lib/compare/files";
  import type { CalibrationReport, CalibrationSpec } from "../../../lib/types";
  import CaseEditor from "./CaseEditor.svelte";
  import CalibrationResults from "./CalibrationResults.svelte";
  import ReportActions from "./ReportActions.svelte";
  import PrepareDirection from "./PrepareDirection.svelte";
  import UseRecipe from "./UseRecipe.svelte";

  let { choices }: { choices: Direction[] } = $props();
  let selector = $state<string>(FORMAL.selector);
  let alphas = $state("0.04, 0.08, 0.12, 0.2");
  let scan = $state(true);
  let gain = $state(5);
  let loss = $state(3);
  let requireAdvantage = $state(false);
  let advantage = $state(2);
  let instruction = $state<string>(FORMAL.instruction);
  let cases = $state(exampleCases());
  let report = $state.raw<CalibrationReport | null>(null);
  let submitted = $state("");
  let editing = $state(true);
  let results: HTMLElement;
  let imported = $state(false);

  const busy = $derived(!!studyJob.mode || creating());
  const grid = $derived(strengths(alphas));
  const option = $derived(choices.find(c => c.value === selector));
  const options = $derived(option ? choices : [
    { value: selector, label: imported ? selector : "Choose a fitted direction", curved: false }, ...choices,
  ]);
  const spec = $derived<CalibrationSpec>({
    selector, alphas: grid ?? [], scan_bands: scan, min_gain: gain / 100, max_drop: loss / 100,
    cases, instruction: instruction.trim() ? instruction : null,
    min_advantage: requireAdvantage ? advantage / 100 : null,
  });
  const changed = $derived(!!report && submitted !== JSON.stringify(spec));
  const problem = $derived.by(() => {
    if (!option && !imported) return "Choose a fitted direction. Use the probe builder if this model has none.";
    if (!grid) return "Enter up to 16 distinct nonzero strengths, separated by commas. Use at most six significant digits.";
    if (option?.curved && grid.some(a => a <= 0 || a > 1)) return "Curved positions need strengths above 0 and at most 1.";
    if (gain <= 0 || gain > 100 || loss < 0 || loss > 100) return "Choose a positive gain and a loss budget between 0 and 100.";
    if (requireAdvantage && !instruction.trim()) return "Enter the instruction to beat or disable the extra requirement.";
    if (requireAdvantage && (advantage <= 0 || advantage > 100)) return "Choose a margin above 0 and at most 100 percentage points.";
    return casesProblem(cases);
  });

  export function load(input: CalibrationSpec): void {
    selector = input.selector;
    imported = true;
    alphas = (input.alphas ?? [0.04, 0.08, 0.12, 0.2]).join(", ");
    scan = input.scan_bands ?? true;
    gain = (input.min_gain ?? 0.05) * 100;
    loss = (input.max_drop ?? 0.03) * 100;
    requireAdvantage = input.min_advantage != null;
    advantage = (input.min_advantage ?? 0.02) * 100;
    cases = $state.snapshot(input.cases);
    instruction = input.instruction ?? "";
    editing = true;
  }

  function reset(): void {
    if (!window.confirm("Replace the settings and examples with the email greeting exercise?")) return;
    load({ selector: FORMAL.selector, instruction: FORMAL.instruction, cases: exampleCases() });
    imported = false;
  }

  function restore(): void {
    if (!report) return;
    load(report.spec);
    // Imported cases may use a different key order from the server's copy.
    submitted = JSON.stringify(spec);
    editing = false;
  }

  async function run(): Promise<void> {
    if (!runtimeClient.verify?.calibrate || problem || busy || genStatus.active) return;
    const input = $state.snapshot(spec);
    const result = await runStudy("calibrate", (progress, signal) => runtimeClient.verify!.calibrate!(input, progress, signal));
    if (!result) return;
    report = result;
    submitted = JSON.stringify(input);
    editing = false;
    await tick();
    if (route.room === "compare") {
      results.focus({ preventScroll: true });
      if (window.innerWidth <= 880 || results.getBoundingClientRect().top < 0) results.scrollIntoView({ block: "start" });
    }
  }
</script>

<div class="experiment">
  <form class="setup" onsubmit={event => { event.preventDefault(); void run(); }}>
    <div class="field">
      <span class="field-label" id="target-choice">Direction</span>
      <Select value={selector} {options} ariaLabelledby="target-choice" disabled={busy}
        onchange={v => { selector = v; imported = false; }} />
      {#if !option && selector === FORMAL.selector}<PrepareDirection starter={FORMAL} />{/if}
    </div>
    <label class="field">
      <span class="field-label">Strengths</span>
      <input type="text" bind:value={alphas} disabled={busy} aria-invalid={!grid} />
    </label>
    <div class="field full" inert={busy}>
      <Switch label="Also test layer ranges" checked={scan} onchange={() => scan = !scan} />
      {#if scan}<p class="meta">Compare the selected layers with the early, middle and late thirds of the model.</p>{/if}
    </div>
    <div class="limits full">
      <span class="field-label">Minimum mean gain</span>
      <NumberInput ariaLabel="Minimum mean gain in percentage points" min={0} max={100} step={0.5} bind:value={gain} disabled={busy} />
      <span class="field-label">Maximum control loss</span>
      <NumberInput ariaLabel="Maximum loss per control in percentage points" min={0} max={100} step={0.5} bind:value={loss} disabled={busy} />
      <p class="meta">In percentage points. A control that loses its lead fails the check, even within budget.</p>
    </div>
    <label class="field full">
      <span class="field-label">Written instruction <span class="meta">· optional</span></span>
      <textarea rows="2" maxlength="2048" dir="auto" bind:value={instruction} disabled={busy} placeholder="Compare to prompting alone"></textarea>
    </label>
    {#if instruction.trim() || requireAdvantage}
      <div class="field full" inert={busy}>
        <Switch checked={requireAdvantage} label="Require a win over prompting" onchange={() => requireAdvantage = !requireAdvantage} />
        {#if requireAdvantage}
          <div class="limits">
            <span class="field-label">Extra gain in points</span>
            <NumberInput ariaLabel="Required advantage over prompting in percentage points" min={0} max={100} step={0.5} bind:value={advantage} disabled={busy} />
          </div>
          <p class="meta">Steering must beat the instruction by this margin on both sets.</p>
        {/if}
      </div>
    {/if}
    <div class="dw-row actions full">
      <button class="dw-button" type="submit" disabled={busy || genStatus.active || !!problem}>
        {studyJob.mode === "calibrate" ? "Testing…" : "Run calibration"}
      </button>
      <button class="dw-text" type="button" disabled={busy || !!problem} onclick={() => downloadStudy(spec)}>Save setup</button>
    </div>
    {#if problem}<p class="meta full" role="status">{problem}</p>{/if}
    <div class="dw-row full">
      {#if report && !changed}
        <button class="dw-quiet" type="button" disabled={busy} onclick={() => editing = !editing}>{editing ? "View results" : "Edit examples"}</button>
      {/if}
      <button class="dw-text" type="button" disabled={busy} onclick={reset}>Reset exercise</button>
    </div>
  </form>
  <div class="study-results" bind:this={results} tabindex="-1">
    {#if editing || !report || changed || studyJob.mode === "calibrate"}
      {#if report && changed && !busy}
        <div class="dw-row">
          <span class="meta">Settings changed.</span>
          <button type="button" class="dw-text" onclick={restore}>Restore last setup and results</button>
        </div>
      {/if}
      <CaseEditor bind:cases disabled={busy} />
    {:else}
      {#key report}
        {@const result = report}
        <CalibrationResults {report}>
          {#snippet actions()}<ReportActions report={result} />{/snippet}
          {#snippet use(steering)}
            <button type="button" class="dw-quiet" disabled={genStatus.active || busy}
              onclick={() => openComparison({ kind: "recipe", steering, instruction: result.spec.instruction,
                prompt: result.spec.cases.find(c => c.kind === "target")?.prompt })}>Try in Replies</button>
            {#if result.outcome === "passed"}<UseRecipe {steering} />{/if}
          {/snippet}
        </CalibrationResults>
      {/key}
    {/if}
  </div>
</div>

<style>
  .limits { display: grid; grid-template-columns: minmax(0, 1fr) 78px; align-items: center; gap: var(--s2); }
  .limits .meta { grid-column: 1 / -1; }
  .study-results { scroll-margin-top: var(--s4); }
  .study-results:focus { outline: none; }
</style>
