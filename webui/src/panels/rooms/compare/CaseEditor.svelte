<script lang="ts">
  import { tick } from "svelte";
  import { IconButton, Segmented } from "@stdlogits/logprob";
  import type { CalibrationCase } from "../../../lib/types";

  let { cases = $bindable(), disabled }: { cases: CalibrationCase[]; disabled: boolean } = $props();
  const uid = $props.id();
  let split = $state<CalibrationCase["split"]>("tune");
  const tuning = $derived(cases.filter(c => c.split === "tune").length);
  const options = $derived<{ value: CalibrationCase["split"]; label: string }[]>([
    { value: "tune", label: `Tuning · ${tuning}` }, { value: "holdout", label: `Held out · ${cases.length - tuning}` },
  ]);
  const sections = [
    { kind: "target", title: "Targets", hint: "Increase the chance of the preferred opening." },
    { kind: "preserve", title: "Controls", hint: "Keep the model’s preference on other tasks." },
  ] as const;

  async function add(kind: CalibrationCase["kind"]): Promise<void> {
    const i = cases.length;
    cases.push({ kind, split, prompt: "", preferred: "", other: "" });
    await tick();
    document.getElementById(`${uid}-prompt-${i}`)?.focus();
  }
</script>

<div class="cases">
  <div class="dw-row headrow">
    <h3>Examples</h3>
    <Segmented {options} label="Example set" value={split} onchange={v => split = v} />
  </div>
  <p class="meta">{split === "tune"
    ? "Every setting sees these prompts. Only the chosen recipe reaches the held-out set."
    : "Test the chosen recipe once on new prompts. A failure ends the search."}</p>

  {#each sections as section (section.kind)}
    <section aria-label={section.title}>
      <h4>{section.title}</h4>
      <p class="meta">{section.hint}</p>
      <div class="labels head" aria-hidden="true"><span>Prompt</span><span>Preferred</span><span>Alternative</span></div>
      {#each cases as row, i (row)}
        {#if row.kind === section.kind && row.split === split}
          <div class="example">
            <label>
              <span class="head">Prompt</span>
              <textarea rows="2" maxlength="4096" bind:value={row.prompt} id="{uid}-prompt-{i}" dir="auto"
                aria-label="Example {i + 1} prompt" placeholder="Enter a prompt" {disabled}></textarea>
            </label>
            <label>
              <span class="head">Preferred</span>
              <input type="text" maxlength="256" bind:value={row.preferred} dir="auto"
                aria-label="Example {i + 1} preferred" placeholder="Prefer" {disabled} />
            </label>
            <label>
              <span class="head">Alternative</span>
              <input type="text" maxlength="256" bind:value={row.other} dir="auto"
                aria-label="Example {i + 1} alternative" placeholder="Or" {disabled} />
            </label>
            <IconButton icon="close" label={`Remove example ${i + 1}`} {disabled} onclick={() => cases.splice(i, 1)} />
          </div>
        {/if}
      {/each}
      <button type="button" class="dw-add" disabled={disabled || cases.length >= 64}
        onclick={() => add(section.kind)}>+ {section.kind === "target" ? "Target" : "Control"}</button>
    </section>
  {/each}
  <p class="meta">Scores compare the joint probabilities of these two exact openings. Longer phrases often start at a disadvantage. Spaces and case count.</p>
</div>

<style>
  .cases { display: grid; gap: var(--s3); min-width: 0; }
  .headrow { justify-content: space-between; }
  section { display: grid; gap: var(--s2); min-width: 0; margin-top: var(--s2); }
  h4 { font: var(--type-label); color: var(--ink); margin: 0; }
  .labels, .example {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(86px, 1fr) minmax(86px, 1fr) 36px;
    gap: var(--s2); align-items: center;
  }
  .labels { margin-top: var(--s2); }
  label { min-width: 0; }
  label span { display: none; }
  textarea { display: block; }
  .dw-add { justify-self: start; }
  @media (max-width: 630px) {
    .labels { display: none; }
    .example { grid-template-columns: repeat(2, minmax(0,1fr)) 36px; margin-top: var(--s3); }
    label:first-child { grid-column: 1 / 3; }
    .example :global(.icon) { grid-row: 1; grid-column: 3; }
    label span { display: block; margin-bottom: var(--s1); }
  }
</style>
