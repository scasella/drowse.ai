<script lang="ts">
  import { tick, untrack } from "svelte";
  import { Icon, Switch } from "@stdlogits/logprob";
  import Select from "../../../lib/Select.svelte";
  import NumberInput from "../../../lib/NumberInput.svelte";
  import Slider from "../../../lib/Slider.svelte";
  import { DEFAULT_REPLY_TOKENS, STARTERS, choiceLabel, recipeFor, type BlindChoice, type Direction, type Starter } from "../../../lib/compare/study";
  import { downloadStudy } from "../../../lib/compare/files";
  import { runtimeClient } from "../../../lib/runtime/client";
  import { creating, studyJob, runStudy, type ReplyLaunch } from "../../../lib/stores/compare.svelte";
  import { chatLog, genStatus } from "../../../lib/stores/chat.svelte";
  import { goto, route } from "../../../lib/stores/rooms.svelte";
  import { currentSteeringExpression } from "../../../lib/stores/steering.svelte";
  import { sessionState } from "../../../lib/stores/session.svelte";
  import { getComposerController } from "../../../lib/workspaceController";
  import { viewMode, simpleUi } from "../../../lib/stores/mode.svelte";
  import { showSteerPicker } from "../../../lib/commands";
  import type { CompareSpec, ComparisonReport } from "../../../lib/types";
  import ReplyResults from "./ReplyResults.svelte";
  import PrepareDirection from "./PrepareDirection.svelte";
  import ReportActions from "./ReportActions.svelte";
  import UseRecipe from "./UseRecipe.svelte";
  import BlindReview from "./BlindReview.svelte";

  let { choices }: { choices: Direction[] } = $props();

  const rack = $derived(currentSteeringExpression());
  const baseModel = $derived(!!sessionState.info?.is_base_model);
  const first = STARTERS[1];
  const rawPrompts = {
    Humor: "The cat looked at the mug, lifted a paw, and",
    Warmth: "When my best friend told me about her first day at work, I said",
    Formality: "To the members of the committee,",
  };
  const initialBase = untrack(() => baseModel);
  let prompt = $state<string>(initialBase ? rawPrompts[first.name] : first.prompt);
  let instruction = $state<string>(initialBase ? "" : first.instruction);
  let alpha = $state<number>(first.alpha);
  let choice = $state<string | null>(null);
  let fixed = $state("");
  let maxTokens = $state<number>(DEFAULT_REPLY_TOKENS);
  let seed = $state(0);
  let temperature = $state(0);
  let raw = $state(false);
  let trace = $state<NonNullable<CompareSpec["trace"]>>("bands");
  const traceOptions = [
    { value: "off", label: "Off" }, { value: "bands", label: "By thirds" }, { value: "layers", label: "Each layer" },
  ] as const;
  let blind = $state(false);
  let reviewing = $state(false);
  let decision = $state.raw<BlindChoice | null>(null);
  let suggestion = $state.raw<Starter | null>(first);
  let report = $state.raw<ComparisonReport | null>(null);
  let submitted = $state("");
  let lastControl: { value: string; strength: number; blind: boolean } | null = null;
  let results: HTMLElement;
  let promptBox: HTMLTextAreaElement;

  const latest = $derived(chatLog.turns.findLast(t => t.role === "user" && !t.generated && t.text.trim())?.text ?? "");
  const busy = $derived(!!studyJob.mode || creating());
  const options = $derived([
    ...(rack ? [{ value: "rack", label: "Workbench recipe" }] : []),
    ...(fixed ? [{ value: "fixed", label: "Saved recipe" }] : []),
    { value: "", label: "No steering" },
    ...choices,
  ]);
  const selected = $derived(choice ?? (choices.some(c => c.value === first.selector) ? first.selector : rack ? "rack" : ""));
  const direction = $derived(choices.find(c => c.value === selected));
  const steering = $derived(selected === "rack" ? rack : selected === "fixed" ? fixed : recipeFor(selected, alpha));
  const spec = $derived<CompareSpec>({
    prompt, steering: steering || null, instruction: instruction.trim() ? instruction : null,
    max_tokens: maxTokens, temperature, seed, raw: baseModel || raw, trace: steering ? trace : "off",
  });
  const problem = $derived.by(() => {
    if (!prompt.trim()) return "Write a prompt to compare.";
    if (instruction.length > 2048) return "Shorten the instruction to 2,048 characters.";
    if ((steering?.length ?? 0) > 4096) return "Choose a shorter recipe (4,096 characters or less).";
    if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) return "Choose a temperature between 0 and 2.";
    if (prompt.length > 8192) return "Shorten the prompt to 8,192 characters.";
    if (selected && !options.some(o => o.value === selected)) return "That recipe is no longer available. Choose another.";
    if (direction && !alpha) return "Choose a nonzero strength or turn off steering.";
    if (!steering && !instruction.trim()) return "Add an instruction or choose a steering recipe.";
    if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 128) return "Choose 1 to 128 tokens.";
    if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647) return "Choose a whole seed from 0 to 2147483647.";
    return "";
  });
  const changed = $derived(!!report && JSON.stringify(spec) !== submitted);

  function pick(v: string): void {
    choice = v;
    suggestion = null;
    if (choices.find(c => c.value === v)?.curved && alpha < 0) alpha = Math.abs(alpha);
  }

  function starter(item: Starter): void {
    prompt = baseModel ? rawPrompts[item.name] : item.prompt;
    instruction = baseModel ? "" : item.instruction;
    alpha = item.alpha;
    suggestion = item;
    choice = choices.some(c => c.value === item.selector) ? item.selector : "";
    raw = false;
    showSetup();
  }

  function showSetup(focusPrompt = true): void {
    studyJob.message = studyJob.error = "";
    void tick().then(() => {
      if (route.room !== "compare") return;
      window.scrollTo(0, 0);
      if (focusPrompt && window.matchMedia("(pointer: fine)").matches) promptBox?.focus({ preventScroll: true });
    });
  }

  export function load(input: CompareSpec): void {
    prompt = input.prompt;
    instruction = input.instruction ?? "";
    raw = input.raw ?? false;
    maxTokens = input.max_tokens ?? DEFAULT_REPLY_TOKENS;
    seed = input.seed ?? 0;
    temperature = input.temperature ?? 0;
    trace = input.trace ?? "off";
    suggestion = null;
    fixed = input.steering ?? "";
    choice = fixed ? "fixed" : "";
    showSetup(false);
  }

  function restore(previous: ComparisonReport): void {
    load(previous.spec);
    if (!lastControl) return;
    blind = lastControl.blind;
    const { value, strength } = lastControl;
    // A Workbench recipe may have changed since the last run. Fall back
    // to the saved expression unless the live control still reproduces it.
    if ((value === "rack" && rack === fixed) ||
        (choices.some(c => c.value === value) && recipeFor(value, strength) === fixed)) {
      choice = value;
      alpha = strength;
      fixed = "";
    }
  }

  function open(launch: ReplyLaunch): void {
    if (launch.kind === "starter") return starter(launch.example);
    suggestion = null;
    if (launch.kind === "rack") {
      choice = "rack";
      prompt = launch.prompt?.trim() ? launch.prompt : latest || prompt;
      instruction = "";
      raw = false;
    }
    if (launch.kind === "recipe") {
      fixed = launch.steering;
      choice = "fixed";
      prompt = launch.prompt || prompt;
      instruction = launch.instruction ?? "";
      raw = false;
    }
    showSetup();
  }
  let lastLaunch: unknown = null;
  $effect(() => {
    const request = route.room === "compare" && route.section === "replies" ? route.params : null;
    if (request && request !== lastLaunch) {
      lastLaunch = request;
      untrack(() => open(request as ReplyLaunch));
    }
  });

  async function run(): Promise<void> {
    if (!runtimeClient.verify?.compare || problem || genStatus.active || busy) return;
    const input = $state.snapshot(spec);
    const control = { value: selected, strength: alpha, blind };
    const answer = await runStudy("replies", (progress, signal) => runtimeClient.verify!.compare!(input, progress, signal));
    if (!answer) return;
    submitted = JSON.stringify(input);
    lastControl = control;
    report = answer;
    reviewing = blind;
    decision = null;
    await showResults();
  }

  async function showResults(): Promise<void> {
    await tick();
    if (route.room === "compare" && results) {
      results.focus({ preventScroll: true });
      if (window.innerWidth <= 880 || results.getBoundingClientRect().top < 0) results.scrollIntoView({ block: "start" });
    }
  }
</script>

<div class="experiment">
  <form class="setup" onsubmit={event => { event.preventDefault(); void run(); }}>
    <div class="field full">
      <div class="dw-sec-head">
        <label class="field-label" for="compare-prompt">Prompt</label>
        <div class="dw-row">
          <button class="dw-text" type="button" disabled={busy} onclick={() => prompt = ""}>Clear</button>
          {#if latest}
            <button type="button" class="dw-text" disabled={busy}
              data-tip="Use only the last user message, without the thread" onclick={() => prompt = latest}>Latest</button>
          {/if}
          {#if getComposerController()?.read().text.trim()}
            <button type="button" class="dw-text" disabled={busy} onclick={() => prompt = getComposerController()?.read().text ?? ""}>Draft</button>
          {/if}
        </div>
      </div>
      <textarea id="compare-prompt" bind:this={promptBox} bind:value={prompt} dir="auto" rows="4" maxlength="8192"
        disabled={busy} placeholder="One prompt for every condition"></textarea>
    </div>
    <div class="field">
      <div class="dw-sec-head">
        <span class="field-label" id="compare-steering">Steering</span>
        <button class="dw-text" type="button" disabled={busy} onclick={() => {
          if (viewMode.mode === "simple") { goto("workbench"); simpleUi.steerOpen = true; }
          else showSteerPicker("concept");
        }}>Build recipe</button>
      </div>
      <Select value={selected} {options} onchange={pick} ariaLabelledby="compare-steering" disabled={busy} />
      {#if direction}
        <div class="dial">
          <Slider bind:value={alpha} min={direction.curved ? 0 : -1} max={1} step={0.01} disabled={busy} ariaLabel="Steering strength" />
          <NumberInput bind:value={alpha} min={direction.curved ? 0 : -1} max={1} step={0.01} disabled={busy} ariaLabel="Exact strength" />
        </div>
      {:else if steering}
        <span class="meta expression">{steering}</span>
      {:else if suggestion && !baseModel}
        {@const item = suggestion}
        <PrepareDirection starter={item} onready={() => { if (suggestion === item) pick(item.selector); }} />
      {:else if !choices.length && !rack}
        <p class="meta">You can compare instructions now. <button type="button" class="dw-text" onclick={() => goto("artifacts", "build")}>Build a probe</button> for steering.</p>
      {/if}
    </div>
    <label class="field">
      <span class="field-label">{baseModel || raw ? "Extra prefix" : "Written instruction"} <span class="meta">· optional</span></span>
      <textarea rows="2" dir="auto" maxlength="2048" disabled={busy} bind:value={instruction} placeholder={baseModel || raw ? "Placed before the prompt" : "Try prompting alone"}></textarea>
    </label>
    <div class="options full" inert={busy}>
      <Switch checked={blind} label="Blind review" hint="Shuffle replies and hide labels until you pick" onchange={() => blind = !blind} />
      {#if steering}
        <div class="tracing">
          <span class="field-label">Trace</span>
          <Select value={trace} options={[...traceOptions]} onchange={v => trace = v as typeof trace} ariaLabel="Trace layers" />
        </div>
      {/if}
    </div>
    {#if steering && trace === "layers"}
      <p class="meta full">One extra replay per active layer. This can take longer on large models.</p>
    {/if}
    <details class="full">
      <summary>{temperature === 0 ? "Greedy" : `Temperature ${temperature} · seed ${seed}`} · {maxTokens} tokens{spec.raw ? " · raw" : ""}</summary>
      <div class="sampling">
        <span>Max tokens</span><NumberInput min={1} max={128} bind:value={maxTokens} disabled={busy} ariaLabel="Max tokens per reply" />
        <span>Temperature</span><NumberInput min={0} max={2} step={0.1} bind:value={temperature} disabled={busy} ariaLabel="Comparison temperature" />
        <span>Seed</span><NumberInput min={0} max={2147483647} bind:value={seed} disabled={busy || temperature === 0} ariaLabel="Comparison seed" />
        {#if !baseModel}<div class="full" inert={busy}><Switch checked={raw} label="Raw completion" onchange={() => raw = !raw} /></div>{/if}
      </div>
    </details>
    <div class="dw-row actions full">
      <button type="submit" class="dw-button" disabled={busy || genStatus.active || !!problem}>
        {studyJob.mode === "replies" ? "Comparing…" : "Compare replies"}
      </button>
      <button class="dw-text" type="button" disabled={busy || !!problem} onclick={() => downloadStudy(spec)}>Save setup</button>
    </div>
    {#if problem}<p role="status" class="meta full">{problem}</p>{/if}
    <p class="meta full">Runs here on WebGPU. Each reply starts fresh, without your conversation or system prompt.</p>
  </form>

  <div class="study-results" bind:this={results} tabindex="-1">
    {#if report && !changed && studyJob.mode !== "replies"}
      {#key report}
        {#if reviewing}
          <BlindReview {report} reveal={choice => { decision = choice; reviewing = false; void showResults(); }} />
        {:else}
          {#if decision}
            <p role="status">Your blind pick · <strong>{choiceLabel(report, decision)}</strong></p>
          {/if}
          {@const result = report}
          <ReplyResults {report}>
            {#snippet actions()}
              <ReportActions report={result} />
              {#if result.spec.steering}<UseRecipe steering={result.spec.steering} />{/if}
            {/snippet}
          </ReplyResults>
        {/if}
      {/key}
    {:else}
      {#if report && changed && !busy}
        {@const previous = report}
        <div class="dw-row">
          <span class="meta">Settings changed.</span>
          <button type="button" class="dw-text" onclick={() => restore(previous)}>Restore last setup and replies</button>
        </div>
      {/if}
      <section class="intro">
        <h3>{!steering && !instruction.trim() ? "Choose what to compare" : steering && instruction.trim() ? "One prompt, three replies" : "One prompt, two replies"}</h3>
        <p>Choose a word in any reply to see how each change affected its probability, with the preceding words held fixed.</p>
        <div class="plan">
          <span class="head">Original</span><span>Unchanged model</span>
          {#if steering}<span class="head">Steered</span><span>{steering}</span>{/if}
          {#if instruction.trim()}<span class="head">Instruction only</span><span>{instruction}</span>{/if}
        </div>
      </section>
      <div class="dw-sec">
        <span class="head">Example prompts</span>
        {#each STARTERS as example (example.name)}
          <button type="button" class="example" disabled={busy} onclick={() => starter(example)}>
            <span>{example.name}</span><span>{baseModel ? rawPrompts[example.name] : example.prompt}</span><Icon name="right" />
          </button>
        {/each}
      </div>
    {/if}
  </div>
</div>

<style>
  .expression { overflow-wrap: anywhere; }
  .options { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--s2); }
  .tracing { display: grid; grid-template-columns: auto 112px; align-items: center; gap: var(--s2); }
  .dial { display: grid; grid-template-columns: minmax(0, 1fr) 86px; align-items: center; gap: var(--s3); }
  .sampling { display: grid; grid-template-columns: 1fr minmax(90px, 47%); align-items: center; gap: var(--s2); padding-top: var(--s3); font: var(--type-small); }
  .sampling .full { grid-column: 1 / -1; }
  .study-results { scroll-margin-top: var(--s4); }
  .study-results:focus { outline: none; }
  .intro { display: grid; gap: var(--s3); background: var(--wash); padding: var(--s6); border-radius: var(--r-row); }
  .intro p { max-width: 60ch; color: var(--ink2); font: var(--type-body); }
  .plan { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: baseline; gap: var(--s3) var(--s5); margin-top: var(--s3); font: var(--type-small); color: var(--ink); overflow-wrap: anywhere; }
  .example { display: grid; grid-template-columns: 100px minmax(0, 1fr) auto; align-items: center; gap: var(--s3); background: transparent; color: var(--ink2); padding: var(--s3); border-radius: var(--r-box); border: 0; cursor: pointer; text-align: left; font: var(--type-small); }
  .example:hover { background: var(--wash); }
  .example span:first-child { font: var(--type-control); color: var(--ink); }
  @media (max-width: 600px) {
    .intro { padding: var(--s4); }
    .example { grid-template-columns: minmax(0, 1fr) auto; gap: var(--s1); }
    .example span:first-child { grid-column: 1 / -1; }
    .plan { grid-template-columns: minmax(0,1fr); gap: var(--s1); }
  }
</style>
