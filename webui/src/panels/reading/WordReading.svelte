<script lang="ts">
  // One word, read four ways: what else could have stood there, when the model settled on it, what inside pushed for it,
  // and which earlier words it looked at. It stands beside the chat, or comes up as a sheet on a phone. The four pictures
  // are made of the same lights, which go from one to the next. ← and → step along the reply.
  import { onDestroy, onMount } from "svelte";
  import { IconButton, Segmented, fadeIn } from "@stdlogits/logprob";
  import type { ChatTurn, TokenScore } from "../../lib/types";
  import { replayIndex } from "../../lib/tokenRows";
  import { chatLog, effectiveRawMode, genStatus } from "../../lib/stores/chat.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { closeWordReading, openCircuit, openNeuron, openWordReading, setAppMode, simpleUi, type ReadingTab } from "../../lib/stores/mode.svelte";
  import { goto } from "../../lib/stores/rooms.svelte";
  import { runtimeClient } from "../../lib/runtime/client";
  import { replayCapabilities } from "../../lib/runtime/contracts";
  import { formatTokenDisplay } from "../../lib/simple/wordReplace";
  import { WordData } from "../../lib/simple/reading.svelte";
  import { options, percent, stretches, type Look, type Option } from "../../lib/simple/word";
  import { spoken } from "../../lib/simple/looks";
  import type { Place } from "../../lib/simple/place";
  import { sheet } from "../../lib/ink/change";
  import { checkReadingData, readingData, readingDataMissing } from "../../lib/stores/readingData.svelte";
  import ReadingData from "../../lib/ui/ReadingData.svelte";
  import About from "../../lib/ui/About.svelte";
  import River from "../../lib/river/River.svelte";
  import type { Scene } from "../../lib/river/stage.svelte";
  import Beside from "../simple/Beside.svelte";
  import Instead from "./Instead.svelte";
  import Layers from "./Layers.svelte";
  import { Named, type Unnamed } from "../../lib/simple/named.svelte";
  import Neurons from "./Neurons.svelte";
  import Attention from "./Attention.svelte";
  import AttentionHeads from "./AttentionHeads.svelte";

  let { turn, turnIdx, tokenIdx, channel = "response", place, stands, onpick, onwrite, onover, onlook, ontry }: {
    turn: ChatTurn;
    turnIdx: number;
    tokenIdx: number;
    channel?: "response" | "thinking";
    place: Place;
    /** Whether a word of the reply is on the page, to step to. */
    stands: (turnIdx: number, channel: "response" | "thinking", token: number) => boolean;
    onpick: (option: Option) => void;
    onwrite: (text: string) => void;
    /** Another word is being looked at, or no longer. */
    onover?: (option: Option | null) => void;
    /** The earlier words that are being looked at, rows of the model's context, and how many rows came before the reply. */
    onlook?: (looks: { list: readonly Look[]; depth: number; context: readonly string[]; before: number } | null) => void;
    ontry: () => void;
  } = $props();

  const TABS: { value: ReadingTab; label: string }[] = [{ value: "instead", label: "Instead" }, { value: "layers", label: "Layers" }, { value: "neurons", label: "Neurons" }, { value: "attention", label: "Attention" }];
  const data = new WordData();
  /** What the neurons of every layer are called is asked for at once: nobody waits for a name while the line moves. */
  const calledBy = (seen: () => readonly Unnamed[], all: () => readonly Unnamed[]): Named => {
    $effect(() => { const list = all(); if (list.length) data.labels.want(list); });
    return new Named(() => data.labels, seen);
  };

  // (While another way is being written up to this place, what was read here stays.)
  let last: { tokens: readonly TokenScore[]; at: number; node: string | null } | null = null;
  const here = $derived.by(() => {
    const list = (channel === "thinking" ? turn.thinkingTokens : turn.tokens) ?? [];
    return last && genStatus.active && tokenIdx >= list.length ? last : (last = { tokens: list, at: Math.max(0, Math.min(list.length - 1, tokenIdx)), node: turn.nodeId ?? null });
  });
  const tokens = $derived(here.tokens), at = $derived(here.at), node = $derived(here.node);
  const token = $derived<TokenScore | null>(tokens[at] ?? null);
  const raw = $derived(token ? replayIndex(token) : null);
  const key = $derived(node && raw !== null ? `${node}:${raw}` : null);
  const tab = $derived(simpleUi.readingTab);
  /** The files a look inside goes through are still to fetch: the offer stands where the picture would. */
  const needs = $derived(readingDataMissing());
  onMount(() => void checkReadingData());
  /** The reading that is up is this word's, not the last one's still standing in for it. */
  const own = $derived(data.of === key ? data.anatomy : null);
  /** The view that has shown a reading. From word to word in it the last one's stands until the next is here; in a view that was only just opened nothing of another word does. */
  let shown = $state<ReadingTab | null>(null);
  const stood = $derived(shown === tab);
  $effect(() => { if (tab === "attention" && heeds ? attended : own) shown = tab; });
  const rungs = $derived(data.of === key || stood ? data.rungs : []), anatomy = $derived(own ?? (stood ? data.anatomy : null));
  const word = $derived(formatTokenDisplay(token?.text ?? ""));
  const odds = $derived(token ? options(token, own, place.narrow ? 6 : 7) : null);
  // More alternatives can arrive while a reader types a replacement. Keep the
  // input mounted until the reader actually moves to a different token.
  const choice = $derived(key ?? `${turnIdx}:${channel}:${at}`);
  const chosen = $derived(odds?.list.find((option) => option.chosen) ?? null);
  /** No lens was fitted for this model, or this part of it has no statistics: there is nothing to draw. */
  const lensless = $derived(data.rungs.length > 0 && !data.rungs.some(({ top, read }) => top.length > 0 || read.length > 0));
  /** The reading goes through a lens, and this model has none here: neither its layers nor what pushed for the word can be shown. */
  const unfitted = $derived(own !== null && own.binding.sources.R === null && own.binding.sources.S === null);
  /** Attention told neuron by neuron needs no lens. Where it is told head by head, a lens that reads only the ends of the layers says nothing about it. */
  const heeds = $derived(data.attends), shallow = $derived(!heeds && own !== null && own.patterns === null);
  const attended = $derived(data.attentionOf === key ? data.attention : null), heard = $derived(attended ?? (stood ? data.attention : null));
  const uttered = $derived(heard ? spoken(heard.context, heard.token.prompt_length ?? 0, chatLog.turns.slice(0, turnIdx).map(({ text }) => text)) : []);
  /** Without a lens, this tab has nothing to show. */
  const blind = $derived(tab !== "instead" && !(tab === "attention" && heeds) && unfitted);
  const settled = $derived(rungs.length && !lensless ? stretches(rungs, token?.text ?? "").settled : null);

  /** What was written up to this word. */
  const before = $derived.by(() => {
    const own = tokens.slice(Math.max(0, at - 24), at).map(({ text }) => text).join("");
    // (In a text that is gone on with, what stands before the model's first word is of the same text.)
    return effectiveRawMode() && at < 24 ? chatLog.turns.slice(0, turnIdx).map(({ text }) => text).join("").slice(-160) + own : own;
  });
  // (What is written in a view stands where the lights of the one before still are: it waits until they have left.)
  let was: ReadingTab = simpleUi.readingTab, turned = -1e4;
  $effect.pre(() => { if (tab !== was) { was = tab; turned = performance.now(); } });
  const wait = (): number => performance.now() - turned < 200 ? 340 : 0;
  let scene = $state<Scene | null>(null), guess = $state<string | null>(null);
  const edge = $derived(place.narrow ? { left: 18, top: 14, right: 18, bottom: 14 } : { left: 30, top: 24, right: 26, bottom: 20 });

  /** Which picture there is. Without one (its files are still to come, or no lens reaches there) nothing is left standing of the last. */
  const drawn = $derived(tab === "instead" ? (odds ? tab : null) : needs || blind || (tab === "attention" && (shallow || (heeds && !heard))) ? null : tab);
  $effect(() => { if (scene && drawn === null) scene.clear(); });
  $effect(() => {
    if (!turn.nodeId || raw === null || genStatus.active || readingData.state === "unknown" || needs) return;
    if (tab === "attention" && heeds) { void data.attend(turn.nodeId, raw, effectiveRawMode()); return; }
    // (Only the odds that were kept with the word are needed for "Instead"; the rest is read when it is asked for, or while someone looks.)
    if (tab !== "instead" || !token?.odds?.length) data.want(turn.nodeId, raw, effectiveRawMode(), token?.tokenId ?? null);
  });
  onDestroy(() => data.stop());

  /** What led to this word can be followed back through the words before it, and so can what a layer would have said here. */
  const follows = $derived(Boolean(turn.generated && node && token?.rawIndex != null && replayCapabilities(runtimeClient.instruments).circuit));
  function follow(layer: number | null = null, of: { id: number | null; text: string } = { id: null, text: token?.text ?? "" }): void {
    if (token?.rawIndex != null) openCircuit(node, { thinking: channel === "thinking", pressed: { index: token.rawIndex, layer, id: of.id, text: of.text } });
  }

  function step(by: number): void {
    for (let to = at + by; to >= 0 && to < tokens.length; to += by) if (tokens[to].text.trim() && stands(turnIdx, channel, to)) { openWordReading(turnIdx, to, { channel, tab, step: true }); return; }
  }
  function keys(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || (/^(INPUT|TEXTAREA|SELECT)$/.test((event.target as Element).tagName ?? "") && !(event.target as Element).hasAttribute("data-steps"))) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") { event.preventDefault(); step(event.key === "ArrowRight" ? 1 : -1); }
  }

  const ABOUT = { instead: { topic: "logits", text: "About logits" }, layers: { topic: "layer", text: "About layers" }, neurons: { topic: "neuron", text: "About neurons" }, attention: { topic: "attention", text: "About attention" } } as const;
  /** One line on the smallest phone, too: nothing under it moves from one view to the next. */
  const said = $derived.by(() => {
    if (tab === "attention" && shallow && !unfitted) return "The lens in use doesn't reach the attention.";
    if (blind) return "There is no lens for this model here yet.";
    if (tab === "layers" && lensless) return "There is no lens to read this model's layers with yet.";
    if (tab === "neurons" && own && !own.units.length) return "Neurons can't be read in this model yet.";
    if (tab === "layers") return data.of === key && settled !== null ? `It settled on this at layer ${settled}.` : data.of === key && rungs.length ? "Undecided up to the last layer." : "Where it settled on this word.";
    if (tab === "neurons") return "What pushed for it and against it.";
    if (tab === "attention") return heeds ? "The earlier words it drew on." : "Which earlier words it looked at.";
    if (!chosen) return "What else could have stood here.";
    return "Press another word to go that way.";
  });
</script>

<svelte:window onkeydown={keys} />

<Beside {place} label="Reading of “{word.trim()}”" onclose={closeWordReading}>
  {#snippet head()}
    <div class="top">
      <h2 aria-live="polite" aria-label={word.trim() || "This word"}><span use:sheet.says={(guess !== null ? formatTokenDisplay(guess).trim() || formatTokenDisplay(guess) : word.trim()) || word}></span></h2>
      <div class="ends"><IconButton icon="left" label="The word before (←)" disabled={at === 0} onclick={() => step(-1)} /><IconButton icon="right" label="The word after (→)" disabled={at >= tokens.length - 1} onclick={() => step(1)} /><IconButton icon="close" label="Close (Esc)" onclick={closeWordReading} /></div>
    </div>
    <p>{said} <About {...ABOUT[tab]} small={place.narrow} /></p>
    <div class="tabs" class:full={place.narrow}><Segmented label="Ways to read this word" options={TABS} value={tab} onchange={(value) => { simpleUi.readingTab = value; }} /></div>
  {/snippet}
  {#snippet picture(w, h)}
    <River bind:scene {edge} />
    {#if tab === "instead" && odds}
      <!-- (Another place in the text is another picture; taking one of these words isn't.) -->
      {#key choice}<div class="view" in:fadeIn={{ duration: 160 }}><Instead {w} {h} narrow={place.narrow} {scene} {before} list={odds.list} rest={odds.rest} whole={odds.whole} still={!turn.nodeId || token?.rawIndex == null} {wait} {onpick} {onwrite} {onover} /></div>{/key}
    {:else if tab !== "instead" && needs}
      <div class="view need" in:fadeIn={{ duration: 160 }}><ReadingData /></div>
    {:else if blind || (tab === "attention" && shallow)}
      <div class="view need" in:fadeIn={{ duration: 160 }}><div class="get"><p>{unfitted ? "A lens turns what a layer holds into words. Looking inside a word goes through one." : "It reads what each layer ends with. Attention is read halfway through a layer and only some lenses reach that."}</p>{#if runtimeClient.mode === "http"}<button type="button" class="dw-button" onclick={() => { closeWordReading(); setAppMode("technical"); goto("artifacts", "lenses"); }}>{unfitted ? "Get a lens" : "Choose a lens"}</button>{/if}</div></div>
    {:else if tab === "layers"}
      <div class="view" in:fadeIn={{ duration: 160 }}><Layers {w} {h} narrow={place.narrow} {scene} rungs={lensless ? [] : rungs} word={token?.text ?? ""} {settled} waiting={data.loading} anatomy={own} called={calledBy} onlayer={(text) => { guess = text; }} onfollow={follows ? follow : undefined} onunit={(unit, pole) => openNeuron(unit, pole)} />{#if data.error && !rungs.length}<p class="error">{data.error}</p>{/if}</div>
    {:else if tab === "neurons"}
      <div class="view" in:fadeIn={{ duration: 160 }}><Neurons {w} {h} narrow={place.narrow} {scene} {data} {anatomy} layers={sessionState.info?.architecture?.layers ?? 24} word={word.trim()} onlit={() => { if (turn.nodeId && raw !== null) void data.light(turn.nodeId, raw); }} {ontry} onfollow={follows ? () => follow() : undefined} /></div>
    {:else if tab === "attention" && heeds}
      <div class="view" in:fadeIn={{ duration: 160 }}><Attention {w} {h} narrow={place.narrow} {scene} read={heard} said={uttered} loading={data.attending || !heard} error={data.attentionError} word={word.trim() || word} labels={data.labels} onlook={(list, depth) => onlook?.(list && heard ? { list, depth, context: heard.context, before: heard.token.prompt_length ?? 0 } : null)} /></div>
    {:else if tab === "attention"}
      <div class="view" in:fadeIn={{ duration: 160 }}><AttentionHeads {w} {h} narrow={place.narrow} {scene} {data} {anatomy} word={word.trim() || word} onlook={(list, depth) => { const from = anatomy; onlook?.(list && from ? { list, depth, context: from.context ?? [], before: from.token.prompt_length ?? 0 } : null); }} /></div>
    {/if}
  {/snippet}
</Beside>

<style>
  .tabs { margin-top: 16px; }
  .full { margin-top: 12px; }
  .full :global(.seg) { display: flex; }
  .full :global(.seg button) { flex: 1; padding: 0 4px; }
  .view { position: absolute; inset: 0; }
  .need { display: grid; align-content: start; padding: clamp(20px, 9%, 72px) 4px 0 0; }
  .get { display: grid; justify-items: start; gap: 24px; max-width: 440px; }
  .get p { margin: 0; color: var(--ink2); font: 400 17px/28px var(--text); text-wrap: pretty; }
  .error { margin: 0; color: var(--ink2); font: var(--type-body); }
</style>
