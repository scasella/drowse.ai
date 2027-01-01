<script lang="ts">
  // Before anything has been said: who is here, and a field to ask in. The model lies at rest under it, a light for every
  // neuron it has. Held anywhere, it opens under the finger and says which neuron is there; let go of, or
  // only pressed, that neuron is opened. What the model is made of is told to whoever asks.
  import { onDestroy } from "svelte";
  import { Icon, expand, fadeIn, fadeOut } from "@stdlogits/logprob";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { goto } from "../../lib/stores/rooms.svelte";
  import { openNeuron } from "../../lib/stores/mode.svelte";
  import { unitsAvailable } from "../../lib/stores/units.svelte";
  import { attentionCount, modelName } from "../../lib/simple/modelName";
  import type { Place } from "../../lib/simple/place";
  import About from "../../lib/ui/About.svelte";
  import River from "../../lib/river/River.svelte";
  import { clamp } from "../../lib/river/courses";
  import type { Scene } from "../../lib/river/stage.svelte";
  import { unlit } from "../../lib/river/panes";
  import { look } from "../../lib/look.svelte";
  import { bed } from "../../lib/simple/explore";
  import { Holding } from "../../lib/simple/holding.svelte";
  import { runtimeClient } from "../../lib/runtime/client";
  import ReadingData from "../../lib/ui/ReadingData.svelte";
  import Held from "./Held.svelte";

  let { place, x, beside, foot, slot = $bindable(null) }: { place: Place; /** The chat's column. */ x: number; /** Something stands beside it. */ beside: boolean; /** How tall the field is. */ foot: number; /** Where the field is to stand, from the top; null: at the foot of the page. */ slot?: number | null } = $props();

  const shape = $derived(sessionState.info?.architecture ?? null), layers = $derived(shape?.layers ?? 24), each = $derived(shape?.neurons_per_layer ?? 4096);
  const here = runtimeClient.mode === "http" ? "It runs on your own machine." : "It runs in this browser. What you write stays on this device.";
  const attention = $derived(shape ? attentionCount(shape) : 0);
  const facts = $derived(shape?.neurons_per_layer ? [{ n: shape.layers * shape.neurons_per_layer, what: "neurons" }, ...(attention ? [{ n: attention, what: "attention neurons" }] : []), { n: shape.layers, what: "layers" }] : []);
  let more = $state(false);
  /** Beside a panel its light goes out over this many px, and is gone where the panel's words begin. */
  const OUT = 180;

  let host: HTMLElement | null = $state(null), room: HTMLElement | null = $state(null), gap: HTMLElement | null = $state(null);
  let w = $state(0), h = $state(0), band = $state({ top: 0, high: 0 }), high = $state(0);
  /** The field stands under the name where the page is tall and wide enough for the river to have the rest. */
  const middle = $derived(!place.narrow && place.h - place.top >= 540);
  $effect(() => {
    void w; void h; void foot; void beside; void high;
    if (!host || !room) return;
    band = { top: room.offsetTop, high: room.offsetHeight };
    slot = middle && gap ? gap.offsetTop : null;
  });
  onDestroy(() => { slot = null; });

  // ---- the model at rest, and what is under a finger ----------------------------------------------------------

  let scene = $state<Scene | null>(null);
  /** The river comes up to the field, which lies in the edge of its light. */
  const crest = $derived(middle && slot !== null ? slot + foot - 14 : band.top);
  // (In light it runs out of the page at both sides, and beside a panel on past where its light has gone out. In plain lines every layer stands on it.)
  const out = $derived(look.plain ? 0 : 70), at = $derived(bed({ left: -out, right: w + out + (beside && out ? OUT : 0), top: crest + (band.top + band.high - crest) * 0.14, bottom: band.top + band.high * 0.86 + (middle ? 0 : foot * 0.62) }, clamp(band.high * 0.13, 11, 62)));
  $effect(() => { if (scene && (band.high > 30 || more)) { scene.ceiling = middle ? crest - foot * 0.45 : band.top + 40; scene.lay([{ key: "river", units: true, lights: 0, sway: clamp(band.high * 0.02, 2, 9), gather: 1, come: 1, at }]); } });
  const hold = new Holding(unitsAvailable());
  const r = $derived(clamp(band.high * 0.27, 44, 98));
  $effect(() => { hold.lies(at, layers, each, r); });
  $effect(() => { scene?.glass(hold.glass); });
  $effect(() => { scene?.mark(hold.marks); });
  onDestroy(() => hold.stop());
  const event = (one: PointerEvent) => { const box = host!.getBoundingClientRect(); return { x: one.clientX - box.left, y: one.clientY - box.top }; };
</script>

{#snippet about()}
  <div class="about" class:first={!middle}>
    <div class="links">
      {#if runtimeClient.verify?.compare}
        <button type="button" class="look compare-link" onclick={() => goto("compare", "replies")}>
          Compare replies <Icon name="right" size={15} />
        </button>
      {/if}
      <button type="button" class="more" aria-expanded={more} onclick={() => { more = !more; }}>{more ? "Hide details" : "Show details"}<i class:up={more}><Icon name="down" size={15} /></i></button>
    </div>
    {#if more}
      <div class="facts" transition:expand={{ duration: 260 }}>
        {#if facts.length}<dl style:--n={facts.length}>{#each facts as { n, what } (what)}<div><dt>{what}</dt><dd>{n.toLocaleString("en-US")}</dd></div>{/each}</dl>{/if}
        <p>{here}</p>
        {#if hold.able}<button type="button" class="look" onclick={() => openNeuron(null)}>Look at its neurons</button>{/if}
        <About topic="language-model" text="How a language model works" />
      </div>
    {/if}
  </div>
{/snippet}

<section bind:this={host} bind:clientWidth={w} bind:clientHeight={h} class="home" class:narrow={place.narrow} class:middle style:--x="{x}px" style:--own="{place.own}px" style:right={beside ? `${Math.max(0, place.w - place.read.left) + OUT}px` : undefined} style:padding-bottom="{middle ? 0 : foot}px" onoutrostart={unlit} in:fadeIn|global={{ delay: 90 }} out:fadeOut|global>
  <River bind:scene edge={{ left: 0, top: 0, right: beside ? OUT : 0, bottom: 0 }} />
  <div class="who" bind:clientHeight={high} in:fadeIn={{ duration: 420 }}>
    <h2>{modelName(sessionState.info?.model_id)}</h2>
    <p>Ask it anything. Press any word in the reply to see what else it could have said.</p>
    {#if !middle}{@render about()}{/if}
  </div>
  {#snippet river()}
    <!-- (Whoever can't hold it finds the same neurons under "Show details" and in the page's head.) -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div bind:this={room} class="room" class:able={hold.able} aria-hidden="true"
      onpointerdown={(one) => { const { x: px, y: py } = event(one); hold.down(px, py, one.pointerType !== "mouse", one.pointerId); if (hold.near) (one.currentTarget as Element).setPointerCapture(one.pointerId); }}
      onpointermove={(one) => { const { x: px, y: py } = event(one); hold.move(px, py, one.pointerId); }}
      onpointerup={(one) => { const found = hold.up(one.pointerId); if (found) openNeuron(found.unit, found.pole); }}
      onpointercancel={() => hold.cancel()} onpointerleave={() => hold.left()} oncontextmenu={(one) => { if (hold.on) one.preventDefault(); }}></div>
  {/snippet}
  {#if middle}<div bind:this={gap} class="gap" style:height="{foot}px"></div>{:else}{@render river()}{/if}
  <div class="coming"><ReadingData small /></div>
  {#if middle}{@render about()}{@render river()}{/if}
  <Held {hold} {w} top={band.top} bottom={band.top + band.high} />
</section>

<style>
  .home { position: absolute; inset: 0; display: flex; flex-direction: column; }
  .who, .coming, .about { position: relative; z-index: 1; width: var(--own); margin-left: var(--x); }
  .who { padding-top: clamp(14px, 5vh, 40px); text-align: center; }
  .middle .who { padding-top: clamp(16px, 9vh, 112px); }
  h2 { margin: 0; color: var(--ink); font: 600 clamp(38px, 4.6vw, 68px)/1.06 var(--display); letter-spacing: -0.02em; text-wrap: balance; }
  p { margin: 12px auto 0; color: var(--ink2); font: 500 17px/26px var(--text); text-wrap: balance; }
  .gap { flex: none; margin-top: clamp(16px, 3vh, 34px); }
  button { border: 0; font: 500 15px/22px var(--text); cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  button:active { scale: 0.98; }
  @media (hover: hover) { .more:hover, .look:hover { color: var(--ink); background: var(--wash); } }
  .room { flex: 1; min-height: 0; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
  .able { touch-action: none; cursor: zoom-in; }

  .about { display: grid; justify-items: center; margin-top: 10px; }
  .first { width: 100%; margin: 4px 0 0; }
  .more, .look { display: inline-flex; align-items: center; gap: 6px; height: 40px; padding: 0 12px 0 16px; border-radius: 20px; background: none; color: var(--ink2); }
  .links { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; }
  .compare-link { color: var(--ink); background: var(--wash); }
  @media (max-width: 380px) { .links button { padding-inline: 8px; font-size: 14px; } }
  .more i { display: grid; transition: rotate var(--glide) var(--ease); }
  .more .up { rotate: 180deg; }
  .facts { display: grid; justify-items: center; width: 100%; }
  /* (Under the field it lies over the model's light, and has the ground of what tells of a neuron there.) */
  .middle .facts { width: min(100%, 540px); margin-top: 6px; padding: 14px 24px 12px; border-radius: var(--r-pane); background: color-mix(in oklab, var(--paper) 92%, transparent); -webkit-backdrop-filter: blur(16px) saturate(1.3); backdrop-filter: blur(16px) saturate(1.3); box-shadow: 0 0 0 1px var(--pane-edge); }
  :global([data-look="plain"]) .middle .facts { background: var(--wash); }
  dl { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); width: min(100%, 460px); margin: 8px 0 4px; }
  dl div { display: flex; flex-direction: column-reverse; text-align: center; }
  dt { color: var(--ink2); font: 500 14px/20px var(--text); }
  dd { margin: 0; color: var(--ink); font: 600 24px/30px var(--display); font-variant-numeric: tabular-nums; }
  .facts p { margin-top: 6px; font-size: 15px; line-height: 22px; }
  .look { margin: 8px 0; padding: 0 18px; background: color-mix(in oklab, var(--tint) var(--much), var(--ground, var(--wash))); color: var(--ink); }

  .narrow .coming { padding-bottom: 12px; }
  @media (max-width: 420px) { p { font-size: 16px; line-height: 24px; } dd { font-size: 21px; } }
  @media (max-height: 560px) { .who { padding-top: 2px; } h2 { font-size: 32px; } p { margin-top: 4px; font-size: 15px; line-height: 22px; } .first { margin-top: 0; }
    .first .facts { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 0 12px; } .first dl { margin-block: 2px 0; } .facts p { flex: 0 0 100%; text-align: center; } .first .look { margin-block: 4px; } }
  @media (max-width: 559px) and (max-height: 700px) { h2 { font-size: 36px; } .who { padding-top: 6px; } }
  @media (max-height: 380px) { p { display: none; } }
</style>
