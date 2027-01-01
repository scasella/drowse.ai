<script lang="ts">
  import { tick } from "svelte";
  import { layerRunsText, layerTint } from "../../../lib/steering/layers";
  import { percent, points, tokenLabel, traceRows } from "../../../lib/compare/study";
  import type { ComparisonReport } from "../../../lib/types";

  let { report, selected, select }: {
    report: ComparisonReport;
    selected: number | null;
    select: (token: number) => void;
  } = $props();

  // Rows are changes to the steered answer, even when the user switches the
  // main inspector to the baseline. Never transfer an index across paths.
  const tokens = $derived(report.replies[1].tokens);
  const rows = $derived(traceRows(report));
  const strongest = $derived(rows.reduce((best, row) =>
    Math.abs(row.deltas[row.peak]) > Math.abs(best.deltas[best.peak]) ? row : best));
  const token = $derived(selected ?? strongest.peak);
  const observed = $derived(tokens[token].observed);
  const full = $derived(Math.exp(observed.logprobs[1]));
  const label = $derived(tokenLabel(observed.text, observed.token_id));
  const largest = $derived(Math.abs(strongest.deltas[strongest.peak]));
  const peakRow = $derived(rows.reduce((best, row) =>
    Math.abs(row.deltas[token]) > Math.abs(best.deltas[token]) ? row : best));
  let chosen = $state<{ index: number; token: number } | null>(null);
  let tracks: HTMLElement;
  const active = $derived(chosen && chosen.token === selected ? rows[chosen.index] : peakRow);
  const without = $derived(Math.exp(active.effect.without_logprobs[token]));
  const caption = $derived(`L${layerRunsText(active.effect.layers)}`);
  const nextId = $derived(active.effect.without_top_ids[token]);
  const top = $derived([observed, ...tokens[token].alternatives].find(t => t.token_id === tokens[token].top_ids[1]));

  function inspect(index: number, column: number): void {
    const position = Math.max(0, Math.min(tokens.length - 1, column));
    chosen = { index, token: position };
    select(position);
  }

  async function biggest(): Promise<void> {
    chosen = null;
    select(strongest.peak);
    await tick();
    const focus = tracks?.querySelector<HTMLElement>(".active");
    if (focus && tracks.scrollHeight > tracks.clientHeight) {
      tracks.scrollTop += focus.getBoundingClientRect().top - tracks.getBoundingClientRect().top
        - (tracks.clientHeight - focus.offsetHeight) / 2;
    }
  }

  function jump(event: KeyboardEvent, index: number): void {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const next = Math.max(0, Math.min(rows.length - 1, index + (event.key === "ArrowUp" ? -1 : 1)));
      inspect(next, token);
      tracks.querySelectorAll<HTMLElement>(".track")[next]?.focus();
      return;
    }
    const keys: Record<string, number> = { ArrowRight: token + 1, ArrowLeft: token - 1, Home: 0, End: tokens.length - 1 };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    inspect(index, keys[event.key]);
  }

  function locate(event: PointerEvent, index: number): void {
    const track = event.currentTarget as HTMLElement;
    const { width, left } = track.getBoundingClientRect();
    if (!width) return;
    const i = Math.floor((event.clientX - left) / width * tokens.length);
    inspect(index, i);
  }

  function heat(value: number, color: string): string {
    // A common square-root scale for the entire map. Zero is exactly paper.
    const fill = largest ? 92 * Math.sqrt(Math.abs(value) / largest) : 0;
    return `color-mix(in oklch, ${value > 0 ? color : "var(--ink2)"} ${fill}%, var(--wash))`;
  }
</script>

<section class="dw-sec trace" aria-label="Layer effects">
  <div class="dw-row headrow">
    <h3>Which layers changed the odds?</h3>
    <button type="button" class="dw-quiet" onclick={biggest}>Largest effect</button>
  </div>
  <div class="finding" aria-live="polite">
    <span class="meta">Steered reply · token {token + 1} of {tokens.length} · {caption}</span>
    <p>
      {#if Math.abs(active.deltas[token]) < 0.00005}
        Removing steering from <strong>{caption}</strong> changed the probability of <strong dir="auto">{label}</strong> by less than 0.005 pp.
      {:else}
        <strong dir="auto">{label}</strong> had a <strong>{percent(full)}</strong> chance with all steering,
        and <strong>{percent(without)}</strong> with steering removed from <strong>{caption}</strong>.
      {/if}
    </p>
    {#if top}
      {@const nextChance = percent(Math.exp(active.effect.without_top_logprobs[token]))}
      {#if nextId !== top.token_id}
        <p>Top prediction changed from <strong dir="auto">{tokenLabel(top.text, top.token_id)}</strong>
          ({percent(Math.exp(top.logprobs[1]))}) to <strong dir="auto">{tokenLabel(active.effect.without_top_text[token], nextId)}</strong> ({nextChance}).
          {#if nextId !== observed.token_id && active.effect.without_top_logprobs[token] === active.effect.without_logprobs[token]}
            The observed token tied for first without {caption}.
          {/if}
        </p>
      {:else}
        <p class="meta">Top prediction stayed <strong dir="auto">{tokenLabel(top.text, top.token_id)}</strong> ({percent(Math.exp(top.logprobs[1]))} → {nextChance}).</p>
      {/if}
    {/if}
    <div class="dw-row">
      {#if selected === null}
        <button type="button" class="dw-text" onclick={() => select(token)}>Inspect this steered token</button>
      {/if}
      {#if active.flips.length}
        <button type="button" class="dw-text" onclick={() => inspect(rows.indexOf(active), active.flips.find(i => i > token) ?? active.flips[0])}>
          Next flip for {caption} · {active.flips.length}
        </button>
      {:else}
        <span class="meta">No top predictions changed without {caption}.</span>
      {/if}
    </div>
  </div>
  <div class="rows" class:dense={rows.length > 8} bind:this={tracks}>
    {#each rows as row, index (row.effect.layers[0])}
      {@const name = `L${layerRunsText(row.effect.layers)}`}
      {@const center = row.effect.layers.reduce((s, n) => s + n, 0) / row.effect.layers.length}
      {@const color = layerTint(center, report.model.n_layers)}
      {@const p = Math.exp(row.effect.without_logprobs[token])}
      {@const flipped = row.effect.without_top_ids[token] !== tokens[token].top_ids[1]}
      <div class="map-row" class:active={row === active}>
        <span class="label" data-tip={name}>{name}</span>
        <div class="track" role="slider" tabindex={row === active ? 0 : -1} aria-valuemin="1" aria-valuemax={tokens.length} aria-valuenow={token + 1}
          aria-label={`Steered token, omit ${name}`}
          aria-valuetext={`${label}, ${points(row.deltas[token])} percentage points, ${percent(p)} without ${name}${flipped ? ", top prediction changed" : ""}`}
          onpointerdown={event => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            locate(event, index);
          }}
          onpointermove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) locate(event, index); }}
          onkeydown={event => jump(event, index)}>
          {#each row.deltas as value, i (i)}
            <i class:on={i === token} style:background={heat(value, color)}></i>
          {/each}
        </div>
        <span class="value" data-tip={`${percent(p)} without ${name}${flipped ? " · top prediction changed" : ""}`}>
          {points(row.deltas[token])} pp
        </span>
      </div>
    {/each}
  </div>
  <div class="dw-row key">
    <span><i></i>More likely</span><span><i class="negative"></i>Less likely</span>
    <span>{rows.length} {rows.length === 1 ? "row" : "rows"} · one column per steered token · drag or use the arrow keys</span>
  </div>
  <p class="meta">Each row removes steering from just those layers. The number shows the full recipe minus that run, in percentage points (pp). Layers interact, so the rows don’t add up.</p>
</section>

<style>
  .trace { min-width: 0; }
  .headrow { justify-content: space-between; }
  .finding { display: grid; justify-items: start; gap: var(--s1); color: var(--ink2); font: var(--type-body); overflow-wrap: anywhere; }
  strong { color: var(--ink); }
  .rows { display: grid; gap: var(--s1); min-width: 0; }
  .dense { max-height: min(440px, 65dvh); overflow-y: auto; padding-inline-end: var(--s3); scrollbar-width: thin; }
  .map-row { display: grid; grid-template-columns: 72px minmax(0, 1fr) 84px; gap: var(--s2); align-items: center; font: var(--type-small); color: var(--ink2); }
  .label { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
  .value { text-align: right; }
  .active { color: var(--ink); font-weight: 600; }
  .active .track { outline: 1px solid var(--ink3); outline-offset: 1px; }
  .track { display: flex; gap: 1px; height: 34px; cursor: crosshair; touch-action: pan-y; min-width: 0; border-radius: var(--r-chip); overflow: hidden; }
  .dense .track { height: 24px; }
  .track:focus-visible { outline-offset: -2px; }
  .track i { flex: 1; min-width: 0; pointer-events: none; }
  .track i.on { border-block: 3px solid var(--ink); }
  .key { gap: var(--s2) var(--s4); color: var(--ink3); font: var(--type-meta); }
  .key span { display: flex; gap: var(--s1); align-items: center; }
  .key i { width: 14px; height: 10px; border-radius: 3px; background: var(--deep); }
  .key .negative { background: var(--ink2); }
  @media (max-width: 560px) {
    .map-row { grid-template-columns: 56px minmax(0,1fr) 68px; gap: var(--s1); font-size: 12px; }
    .track { gap: 0; }
    .track i.on { background: var(--ink) !important; }
  }
  @media print { .dense { overflow: visible; max-height: none; } }
</style>
