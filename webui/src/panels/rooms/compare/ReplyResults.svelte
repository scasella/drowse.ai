<script lang="ts">
  import { tick, untrack, type Snippet } from "svelte";
  import { IconButton } from "@stdlogits/logprob";
  import {
    CONDITION, firstDifference, modelLabel, peakShift, percent, points, tokenLabel, topChanges, replyWords,
  } from "../../../lib/compare/study";
  import type { ComparisonReport, TokenComparison } from "../../../lib/types";
  import DepthTrace from "./DepthTrace.svelte";
  import StudyRequest from "./StudyRequest.svelte";

  let { report, actions }: { report: ComparisonReport; actions?: Snippet } = $props();

  const uid = $props.id();
  // Start at the first different answer token. Identical answers can have
  // very different odds, so then show the most changed prediction.
  let path = $state(1);
  let index = $state(untrack(() => start(1)));
  let showAll = $state(false);
  const reply = $derived(report.replies[path]);
  const row = $derived(reply.tokens[index]);
  const effect = $derived(path || 1);
  const flips = $derived(topChanges(reply.tokens, effect));
  const alternatives = $derived([row.observed, ...row.alternatives]);
  const prefix = $derived(reply.tokens.slice(Math.max(index - 8, 0), index).map(t => t.observed.text).join(""));
  const observed = $derived(tokenLabel(row.observed.text, row.observed.token_id));
  const starts = $derived(report.replies.map((_, i) => start(i)));

  function start(which: number): number {
    const tokens = report.replies[which].tokens;
    const split = firstDifference(report, which);
    return split === null || split >= tokens.length ? peakShift(tokens, which || 1) : split;
  }

  function choose(which: number, token: number, focus = false): void {
    path = which;
    index = Math.min(report.replies[which].tokens.length - 1, Math.max(0, token));
    if (focus) void tick().then(() => document.getElementById(`${uid}-${path}-${index}`)?.focus());
  }

  function move(event: KeyboardEvent, which: number, token: number): void {
    const destination: Record<string, number> = {
      ArrowLeft: token - 1, ArrowRight: token + 1, Home: 0, End: report.replies[which].tokens.length - 1,
    };
    if (!Object.hasOwn(destination, event.key)) return;
    event.preventDefault();
    choose(which, destination[event.key], true);
  }

  function fill(step: TokenComparison, which: number): string {
    if (!which) return "transparent";
    const delta = step.observed.logprobs[which] - step.observed.logprobs[0];
    const share = Math.min(26, Math.abs(delta) * 19);
    return `color-mix(in oklch, ${delta < 0 ? "var(--ink)" : "var(--tint)"} ${share}%, transparent)`;
  }

  function delta(logprobs: number[], i: number): number {
    return Math.exp(logprobs[i]) - Math.exp(logprobs[0]);
  }

  function changedText(which: number): string {
    const split = firstDifference(report, which);
    if (split === null) return "Same tokens";
    if (split === report.replies[which].tokens.length) return `Ends after token ${split}`;
    return `First change at ${split + 1}`;
  }
</script>

<div class="dw-sec">
  <div class="dw-row run-actions">
    <h3>Replies</h3>
    <span class="meta">{report.spec.temperature ? `Seed ${report.spec.seed}` : "Greedy"} · {report.spec.max_tokens} tokens max</span>
    {@render actions?.()}
  </div>
  <div class="answers" style:--columns={report.replies.length}>
    {#each report.replies as answer, i (answer.condition)}
      {@const label = CONDITION[answer.condition]}
      {@const faithful = answer.tokens.map(t => t.observed.text).join("") === answer.text}
      <section class="answer" aria-label={`${label} reply`}>
        <div class="answer-heading">
          <h4>{label}</h4>
          {#if answer.zone !== "safe"}
            <span class="warning" data-tip="The stability check flagged drift, repetition or low entropy. See Run details.">{answer.zone === "collapse" ? "Collapse risk" : "Caution"}</span>
          {/if}
        </div>
        {#if !faithful}<p class="plain" dir="auto">{answer.text || "No visible reply"}</p>{/if}
        {#if faithful}
          <p class="answer-text" dir="auto">{#each replyWords(answer.tokens) as group (group.parts[0].index)}{group.lead}<span class="word-group">{#each group.parts as { step, index: j, body, mark } (j)}<button
            type="button" class="word" id="{uid}-{i}-{j}" style:--heat={fill(step, i)}
            tabindex={j === (path === i ? index : starts[i]) ? 0 : -1}
            data-mark={mark || undefined}
            aria-label="{label} token {j + 1}, {tokenLabel(step.observed.text, step.observed.token_id)}"
            aria-pressed={path === i && index === j}
            data-tip={`Token ${j + 1} · ${percent(Math.exp(step.observed.logprobs[i]))} · #${step.observed.token_id}`}
            onclick={() => choose(i, j)} onkeydown={event => move(event, i, j)}>{body}</button>{/each}</span>{group.trail}{/each}</p>
        {:else}
          <!-- One Unicode character can span raw IDs. Keep the actual answer intact
               and offer an ID strip instead of painting a retokenization. -->
          <div class="raw">
            {#each answer.tokens as step, j (j)}
              <button class="raw-id" type="button" id="{uid}-{i}-{j}" tabindex={j === (path === i ? index : starts[i]) ? 0 : -1}
                aria-pressed={path === i && index === j} aria-label="{label} token {j + 1}, ID {step.observed.token_id}"
                data-tip={tokenLabel(step.observed.text, step.observed.token_id)} style:--heat={fill(step, i)}
                onclick={() => choose(i, j)} onkeydown={event => move(event, i, j)}>{j + 1}</button>
            {/each}
          </div>
        {/if}
        <div class="summary">
          {#if i}
            <button type="button" class="dw-text" onclick={() => choose(i, starts[i])}>{changedText(i)}</button>
          {:else}
            <span>Baseline · {answer.tokens.length} tokens</span>
          {/if}
          {#if i}<span>{answer.tokens.length} tokens{answer.finish_reason === "length" ? " · limit" : ""}</span>
          {:else if answer.finish_reason === "length"}<span>At limit</span>{/if}
        </div>
      </section>
    {/each}
  </div>
  <div class="dw-row key">
    <span class="meta">Select a token to inspect its odds</span>
    <span><i></i>More likely</span><span><i class="negative"></i>Less likely</span>
  </div>
</div>

<section class="dw-sec inspect" aria-label="Token probabilities">
  <div class="dw-row cursor">
    <IconButton label="Previous token" icon="left" disabled={index === 0} onclick={() => choose(path, index - 1)} />
    <IconButton label="Next token" icon="right" disabled={index === reply.tokens.length - 1} onclick={() => choose(path, index + 1)} />
    <span class="meta" aria-live="polite">{CONDITION[reply.condition]} · token {index + 1} of {reply.tokens.length} · #{row.observed.token_id}</span>
    <button type="button" class="dw-text" data-tip="Largest change in the full next-token distribution, measured by KL divergence"
      onclick={() => choose(path, peakShift(reply.tokens, effect))}>Biggest shift</button>
    {#if flips.length}
      <button type="button" class="dw-text" data-tip="Next position where the most likely token changed"
        onclick={() => choose(path, flips.find(i => i > index) ?? flips[0])}>Next flip · {flips.length}</button>
    {/if}
  </div>
  <div class="context" dir="auto">
    {#if index === 0}<span class="meta">First prediction</span>{:else}{index > 8 ? "…" : ""}{prefix}{/if}
    <strong>{observed}</strong>
  </div>
  <p class="meta">All columns use the same preceding answer tokens. The odds come from a fresh replay before sampling.{path === 0 ? ` Shifts and flips compare ${CONDITION[report.conditions[effect]].toLowerCase()} with the original.` : ""}</p>
  <table>
    <thead>
      <tr>
        <th scope="col">Token</th>
        {#each report.conditions as condition, i}
          <th scope="col">
            <span>{CONDITION[condition]}</span>
            <span class="rank">{row.ranks[i] === 1 && row.top_ids[i] !== row.observed.token_id ? "Tied for 1st" : `Rank ${row.ranks[i]}`}</span>
          </th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each alternatives.slice(0, showAll ? alternatives.length : 5) as item, j (item.token_id)}
        <tr class:observed={j === 0}>
          <th scope="row" data-tip={`Vocabulary ID ${item.token_id}`}>{tokenLabel(item.text, item.token_id)}</th>
          {#each item.logprobs as logp, i}
            {@const p = Math.exp(logp)}
            <td data-tip={`Log probability ${logp.toFixed(4)} · ${i ? points(delta(item.logprobs, i)) + " percentage points vs. original" : "original"}`}>
              <span class="probability" class:best={row.top_ids[i] === item.token_id}>
                <i aria-hidden="true" style:width="{p * 100}%" class:base={i === 0}></i>
                <span>{percent(p)}</span>
              </span>
            </td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
  <div class="dw-row">
    <span class="meta">{observed} vs. original</span>
    {#each report.conditions.slice(1) as condition, i}
      <span class="effect">{CONDITION[condition]} {points(delta(row.observed.logprobs, i + 1))} pp</span>
    {/each}
    {#if alternatives.length > 5}
      <button type="button" class="dw-text more" aria-expanded={showAll} onclick={() => showAll = !showAll}>{showAll ? "Show less" : `Show ${alternatives.length - 5} more`}</button>
    {/if}
  </div>
</section>

{#if report.effects.length}
  <DepthTrace {report} selected={path === 1 ? index : null} select={i => choose(1, i)} />
{/if}

<StudyRequest {report} />

<details class="details">
  <summary>Run details</summary>
  <div class="dw-sec">
    <p><b>Prompt</b> {report.spec.prompt}</p>
    {#if report.spec.steering}<p><b>Recipe</b> {report.spec.steering}</p>{/if}
    {#if report.spec.instruction}<p><b>Prepended only to the instruction run</b> {report.spec.instruction}</p>{/if}
    {#each report.replies as answer}
      <p><b>{CONDITION[answer.condition]}</b> {answer.tokens.length} tokens · {answer.zone} · KL {answer.mean_kl.toFixed(3)} · entropy {answer.mean_entropy.toFixed(3)} · {percent(answer.repetition_rate)} repeated</p>
    {/each}
    <p>KL compares each run to the original model on its own answer prefixes. Entropy and KL are in nats. Repetition counts tokens in repeated three-token sequences.</p>
    <p>Stability flags describe this sample only. The table includes leading predictions and the biggest probability changes. Its rows need not sum to 100%. One pp is one percentage point.</p>
    <p>Rank counts tokens with strictly higher probability, plus one. Flips compare the top token ID, breaking ties by lowest ID. Cached decoding and full replay can differ slightly at low precision.</p>
    <span class="meta">{report.model.model_id} · {modelLabel(report.model)} · Drowse {report.model.drowse_version} · {report.model.fingerprint}</span>
  </div>
</details>

<style>
  .answers { display: grid; grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); gap: var(--s4); }
  .answer { display: flex; flex-direction: column; gap: var(--s2); min-width: 0; }
  .answer-heading, .summary { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: var(--s1); }
  .answer-heading { min-height: 28px; }
  h4 { margin: 0; color: var(--ink); font: 600 16px/24px var(--display); }
  .warning { font: var(--type-meta); color: var(--ink); padding: var(--s1) var(--s2); background: var(--wash2); border-radius: var(--r-chip); }
  .summary, .summary button { color: var(--ink3); font: var(--type-meta); }
  .summary { min-height: 28px; margin-top: auto; }
  .summary button { min-height: 28px; }
  .answer-text, .plain { color: var(--ink); font: var(--type-body); line-height: 1.8; overflow-wrap: anywhere; white-space: pre-wrap; }
  .word-group { display: inline-block; max-width: 100%; }
  .word, .raw-id { padding: 0; border: 0; border-radius: 4px; background: var(--heat); cursor: pointer; color: inherit; font: inherit; transition: background-color var(--fast) var(--ease); }
  .word { display: inline; white-space: pre-wrap; line-height: 1.35; overflow-wrap: anywhere; max-width: 100%; vertical-align: baseline; }
  .word[data-mark]::before { content: attr(data-mark); padding-inline: 2px; font-size: 0.8em; opacity: 0.8; }
  .word:hover, .raw-id:hover { background: var(--wash2); }
  .word[aria-pressed="true"], .raw-id[aria-pressed="true"] { background: var(--ink); color: var(--paper); }
  .raw { display: flex; flex-wrap: wrap; gap: 2px; }
  .raw-id { width: 30px; height: 28px; font: var(--type-meta); }
  .key { font: var(--type-meta); color: var(--ink3); column-gap: var(--s4); }
  .key > span { display: flex; align-items: center; gap: var(--s1); }
  .key i { width: 14px; height: 10px; border-radius: 3px; background: color-mix(in oklch, var(--tint) 26%, transparent); }
  .key i.negative { background: color-mix(in oklch, var(--ink) 19%, transparent); }
  .inspect { min-width: 0; padding: var(--s4) var(--s5); border-radius: var(--r-row); background: var(--wash); }
  .cursor :global(.icon) { background: var(--paper); }
  .cursor .meta { margin-right: auto; }
  .cursor .dw-text, .more { min-height: 32px; font: var(--type-meta); }
  .context { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--ink2); font: var(--type-lead); }
  .context strong { display: inline; color: var(--ink); font-weight: 600; border-radius: var(--r-chip); padding: 2px var(--s1); background: color-mix(in oklch, var(--tint) 22%, transparent); }
  table { width: 100%; table-layout: fixed; border-spacing: var(--s1); font: var(--type-small); }
  th { text-align: left; overflow-wrap: anywhere; font: var(--type-control); color: var(--ink2); }
  thead th { vertical-align: bottom; }
  .rank { display: block; font: var(--type-meta); color: var(--ink3); }
  th, td { padding: 0; }
  td { min-width: 0; }
  .probability { display: grid; position: relative; padding: var(--s1) var(--s2); isolation: isolate; color: var(--ink2); }
  .probability i { background: color-mix(in oklch, var(--tint) 22%, transparent); position: absolute; z-index: -1; height: 100%; border-radius: var(--r-chip); }
  .probability .base { background: color-mix(in oklch, var(--ink) 12%, transparent); }
  .best, .observed th { color: var(--ink); font-weight: 600; }
  .observed .probability { border-radius: var(--r-chip); background: var(--paper); }
  .effect { font: var(--type-control); color: var(--ink); }
  .more { margin-left: auto; }
  .details .dw-sec { margin-top: var(--s3); font: var(--type-small); overflow-wrap: anywhere; }
  @media (min-width: 881px) and (max-width: 1050px), (max-width: 680px) {
    .answers { grid-template-columns: minmax(0,1fr); gap: var(--s3); }
    .answer { gap: var(--s1); }
    .inspect { padding: var(--s3); }
    .probability { padding-inline: var(--s1); }
    .cursor .meta { flex: 1; }
  }
  @media (max-width: 480px) {
    .inspect { margin-inline: calc(-1 * var(--s2)); gap: var(--s2); }
    table, th { font-size: 13px; }
    .rank { font-size: 11px; }
  }
</style>
