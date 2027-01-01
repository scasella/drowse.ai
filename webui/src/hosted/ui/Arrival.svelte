<script lang="ts">
  // A model on its way in, on what is going to be its own first screen: its name, one thing to do, and the model itself as
  // a river with a light for every neuron, lit as far as its files have come. It can be written to meanwhile: what is said
  // waits, and is the first thing it reads. When it opens, its name and its river are where they were.
  import { onMount, tick, untrack, type Snippet } from "svelte";
  import { Icon, Pane, Soft, expand, fadeIn, fadeOut, reducedMotion, rise } from "@stdlogits/logprob";
  import River from "../../lib/river/River.svelte";
  import { pictures, type Scene } from "../../lib/river/stage.svelte";
  import { clamp, smooth } from "../../lib/river/courses";
  import { along, bed } from "../../lib/simple/explore";
  import { sheet } from "../../lib/ink/change";
  import { glazed, stir } from "../../lib/river/panes";
  import { look } from "../../lib/look.svelte";
  import { night, onNight } from "../../lib/night";
  import { caretAt } from "../../lib/simple/caret";
  import { place } from "../../lib/simple/place";
  import Text from "../../panels/writing/Text.svelte";
  import Bar from "../../panels/writing/Bar.svelte";
  import { keyboard } from "../../lib/writing/keyboard.svelte";
  import type { Span } from "../../lib/writing/spans";
  import { formatBytes } from "../../lib/format/bytes";
  import { topicPage } from "../../lib/standardLogits";
  import { shapeOf } from "./modelShapes";
  import { checkAgain } from "./checkAgain";
  import { neuronsToCome, sizeOf, type Door } from "./door.svelte";
  import type { TransitionConfig } from "svelte/transition";
  import { become, leaves, lookOfButton, lookOfField, lookOfWords, type Look } from "./become";

  let { door, chat = null, compare = null, live, guidance, missing, onothers, onread, folded = null }: {
    door: Door;
    compare?: "humor" | "calibrate" | null;
    /** The name of a chat that waits for it. */
    chat?: string | null;
    /** The page's river stands here now. */
    live: boolean;
    /** What to do where this device can't run it. */
    guidance: string;
    /** What this device lacks, said where it can't run it. */
    missing: Snippet;
    onothers: () => void;
    /** To pass the time while it comes in: read a recorded reply. */
    onread: () => void;
    /** It opens out of its row among all the models: where that had its picture, and the button that was pressed there. (./fold) */
    folded?: { picture: DOMRect | null; button: Look | null } | null;
  } = $props();

  let w = $state(0);
  const { step, model } = $derived(door), base = $derived(model?.modelType === "base"), name = $derived(model?.name ?? "");
  /** Files are coming, or have come: it can be written to. */
  const writes = $derived(["asking", "coming", "stopping", "paused", "failed", "opening"].includes(step));
  const title = $derived(step === "checking" ? "One moment" : step === "unable" ? (!navigator.onLine ? "You're offline" : door.snapshot.catalogError ? "The models can't be reached" : door.snapshot.phase === "failed" ? "Drowse could not check this device" : "Drowse can't run here") : name || "Choose a model");
  const line = $derived(
    chat && !["checking", "unable", "blocked", "stuck"].includes(step) ? `“${chat}” ${step === "here" || step === "opening" ? "opens with it." : "opens as soon as it's here."}`
    : step === "checking" ? "Checking what this device can run."
    : step === "unable" ? guidance
    : step === "blocked" ? model!.reason
    : step === "stuck" ? door.snapshot.runtime.reason
    : compare && model ? (step === "opening" ? "Opening Compare." :
      (compare === "calibrate" && !base ? "Find a steering strength in Compare." : base ? "Compare text completions." : "Compare three replies to one prompt.") +
      " Your prompts stay on this device.")
    : step === "here" ? "It's already on this device."
    : step === "opening" ? (door.queued ? (base ? "Opening it. It will continue your text right away." : "Opening it. Your message is the first thing it reads.") : "Opening it.")
    : step === "kept" ? "Part of it is already on this device."
    : writes ? (base ? (door.queued ? "It will continue your text once it has downloaded. What you write stays on this device." : "Start writing now. The model will continue your text once it has downloaded. What you write stays on this device.") : door.queued ? "It answers as soon as it's here." : "Ask it something now. It answers as soon as it's here.")
    : "A language model that runs in this browser. What you write stays on this device.",
  );
  const short = $derived(model ? door.short(model) : 0), asked = $derived(model && door.asking?.id === model.id ? door.asking.what : null);
  const status = $derived(step === "asking" ? "Starting" : step === "stopping" ? "Pausing" : step === "paused" ? "Paused. Nothing is lost." : step === "failed" ? "It stopped." : step === "opening" ? "" : door.queued && door.wait ? (base ? `It continues in about ${door.wait}` : `It answers in about ${door.wait}`) : door.left);

  // ---- a page to write on ---------------------------------------------------------------------------------------
  // A model that goes on with a text is written to where the text will stand in the app, in the same letters.

  const paper = $derived(writes && base && !chat && !compare), spans = $derived<Span[]>(door.message ? [{ by: "you", text: door.message, tokens: null, turn: null, node: null }] : []);
  let page: Text | null = $state(null), touch = $state(matchMedia("(pointer: coarse)").matches), tall = $state(innerHeight), shore = $state(0);
  onMount(() => { const sized = () => { tall = innerHeight; }; addEventListener("resize", sized); const off = keyboard.watch(); return () => { removeEventListener("resize", sized); off(); }; });
  /** (As wide as its column in the app: lib/simple/place.) */
  const at_ = $derived(place(w || innerWidth, tall, 72, shore)), column = $derived(at_.own), letters = $derived(at_.narrow ? { font: 18, line: 30 } : { font: 20, line: 34 });
  const typed = (now: string) => { door.text(now); };
  /** The line that is written on stays in sight over the bar, which stands on a phone's keyboard. */
  let bar: HTMLElement | null = $state(null), desk = $state(0), caret = $state.raw<{ from: number; to: number } | null>(null);
  function sight(): void {
    const line = caret && page?.holds() ? page.line(caret.to) : null;
    if (!line || !bar) return;
    // (Measured against the bar: with its keyboard up Safari counts from what is seen, others from the page under it.)
    const { top, bottom } = bar.getBoundingClientRect(), low = line.bottom + 14 - top, up = bottom + 22 - (visualViewport?.height ?? innerHeight) - line.top;
    if (low > 0) scrollBy({ top: low, behavior: "instant" }); else if (up > 0) scrollBy({ top: -up, behavior: "instant" });
  }
  $effect(() => { void caret; void door.message; void keyboard.covers; void tick().then(sight); });
  const keys = [/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘↵" : "Ctrl ↵", "Esc"] as const;

  // ---- the field ----------------------------------------------------------------------------------------------

  let field: HTMLTextAreaElement | null = $state(null);
  function fit(): void { if (!field) return; field.style.height = "auto"; field.style.height = `${Math.min(140, field.scrollHeight)}px`; }
  $effect(() => { void door.message; void field; void tick().then(fit); });
  const send = (event?: Event) => { event?.preventDefault(); if (door.message.trim() && field) goes(lookOfField(field.closest("form")!, true)); door.send(); };
  const key = (event: KeyboardEvent) => { if (event.key === "Enter" && !event.shiftKey && !event.isComposing) send(event); };
  async function change(): Promise<void> { door.take(); await tick(); field?.focus(); }

  /** What stands under the name comes together with the sentence there. */
  const COMES = { duration: 300, delay: 90 };
  /** Until when the model's name is still on its way here from its row: what it goes by comes after that. */
  // svelte-ignore state_referenced_locally (it opens out as it comes)
  const until = folded && !reducedMotion() ? performance.now() + 430 : 0, held = (delay = 0) => Math.max(delay, until - performance.now());
  const comes = (el: Element, { duration, delay }: { duration?: number; delay?: number } = {}): TransitionConfig => fadeIn(el, { duration, delay: held(delay) });

  // ---- one thing becomes the next ------------------------------------------------------------------------------
  // The button that was pressed opens out into the field, and the field closes about what was sent.

  let slot: HTMLElement | null = $state(null), words: HTMLElement | null = $state(null), was: Look | null = null, when = 0;
  const stage = () => slot!.closest<HTMLElement>(".route-stage") ?? document.body;
  const goes = (look: Look) => { was = look; when = performance.now(); };
  function get(event: MouseEvent): void {
    goes(lookOfButton(event.currentTarget as HTMLElement));
    leaves(slot!.querySelectorAll(".row > :not(.go), .note"), stage());
    void door.get();
  }
  let there = false;
  onMount(() => { there = true; });
  /** It goes on from what was there a moment ago, or else comes up by itself; what is there with the page comes with the page. */
  function follows(el: HTMLElement): TransitionConfig {
    const from = performance.now() - when < 1000 ? was : null, form = el.querySelector("form"), words = el.querySelector("p");
    was = null;
    if (from && form) { const writes = matchMedia("(pointer: fine)").matches; become(from, form, lookOfField(form), { holder: stage(), asleep: true, writes, then: () => { if (writes && (document.activeElement === document.body || !document.activeElement)) field?.focus({ preventScroll: true }); } }); } else if (from && words) become(from, words, lookOfWords(words), { holder: stage() });
    return from || !there ? { duration: 0 } : rise(el, { duration: 260 });
  }
  /** (What is there with the page comes with the page.) */
  const arrives = (el: Element): TransitionConfig => (there ? rise(el, { duration: 260, delay: held(60) }) : { duration: 0 });
  // (What is said under the name changes with it.)
  // (Only what has been on the screen goes out: a slow machine may change it before it has drawn it.)
  let said = "", since = 0, drawn = false;
  const draws = () => { drawn = false; requestAnimationFrame(() => requestAnimationFrame(() => { drawn = true; })); };
  $effect.pre(() => { const next = line; if (said && said !== next) untrack(() => { if (words && drawn && performance.now() - since > 120) leaves([words], stage()); }); });
  $effect(() => { if (said && said !== line && !reducedMotion()) words?.animate([{ opacity: 0 }, { opacity: 1 }], { ...COMES, delay: held(COMES.delay), easing: "ease-out", fill: "backwards" }); if (said !== line) { since = performance.now(); draws(); } said = line; });

  // ---- the river ----------------------------------------------------------------------------------------------

  let room: HTMLElement | null = $state(null), high = $state(0), top = $state(0), scene = $state<Scene | null>(null);
  const measure = () => { if (room) top = room.offsetTop; };
  $effect(() => { void high; void w; void step; void door.queued; measure(); });
  onMount(() => { const watch = new ResizeObserver(measure); watch.observe(room!.parentElement!); for (const own of room!.parentElement!.children) if (own !== room) watch.observe(own); return () => watch.disconnect(); });
  const shape = $derived(shapeOf(model?.modelId ?? "qwen3-1.7b"));
  // (Until it is known which model that is, the lights stay as they were made ready.)
  $effect(() => { if (live && model) pictures.take({ layers: shape.layers, units: [shape.each, shape.attention, 0] }); });

  /** How far it is lit, on its way to how far the files are. */
  const front = new Soft([untrack(() => door.share)], 0.7);
  let lit = $state(untrack(() => door.share)), frame = 0, last = 0;
  const light = (now: number) => { const on = front.step(Math.min(0.05, (now - last) / 1000)); last = now; lit = front.at[0]; frame = on ? requestAnimationFrame(light) : 0; };
  $effect(() => {
    if (reducedMotion()) { front.snap([door.share]); lit = door.share; return; }
    front.aim([door.share]);
    if (!frame) { last = performance.now(); frame = requestAnimationFrame(light); }
  });
  onMount(() => () => cancelAnimationFrame(frame));
  // While it opens, light goes through it, as it will at each word.
  $effect(() => { if (step !== "opening" || !live) return; pictures.beat(); const beats = setInterval(() => pictures.beat(), 1500); return () => clearInterval(beats); });
  // (In light it runs out of the page at both sides. In plain lines every layer stands on it.)
  const out = $derived(look.plain ? 0 : 70), reached = $derived((out + lit * w) / (w + 2 * out));
  const course = $derived(bed({ left: -out, right: w + out, top: top + high * 0.16, bottom: top + high * 0.84 }, clamp(high * 0.13, 11, 62)));
  /** What has come is lit as it will be; the rest is only there to be seen where it goes. */
  const at = $derived.by(() => { const own = course.slice(), n = own.length / 4, edge = reached - 0.12 * clamp(1 - lit * 40, 0, 1) + 0.11 * lit ** 3; for (let i = 0; i < n; i += 1) own[4 * i + 3] = lit >= 0.999 ? 1 : 0.07 + 0.93 * smooth((edge - i / (n - 1)) * 11 + 0.5); return own; });
  // (In a small window as many lights stand in less room: in the dark each is dimmer, or together they would only be white.)
  let dark = $state(night());
  $effect(() => onNight(() => { dark = night(); }));
  const courses = $derived([{ key: "river", units: true, lights: 0, light: dark ? clamp(((w * high) / 860_000) ** 1.4, 0.26, 1) : 1, sway: clamp(high * 0.02, 2, 9), gather: 1, come: lit, at }]);
  /** The river as it is in a row's picture of the model: as wide and as high as that. */
  function small({ left, top, width, height }: DOMRect): typeof courses {
    const host = scene!.host.getBoundingClientRect();
    return courses.map((one) => { const own = one.at.slice(), n = own.length / 4; for (let i = 0; i < n; i += 1) { own[4 * i] = left - host.left + width * (i / (n - 1)); own[4 * i + 1] = top - host.top + height / 2; own[4 * i + 2] = height * 0.36; } return { ...one, at: own, sway: 0 }; });
  }
  /** Its row has the model from now on: the river draws together into the picture there, and goes out in it. */
  let gathers = $state(false), fades: Animation | null = null;
  export function gather(picture: DOMRect | null): void {
    gathers = true;
    const light = scene?.host;
    if (!light || reducedMotion()) return;
    if (picture) { scene!.ceiling = scene!.floor = null; scene!.lay(small(picture), { seconds: 0.62, swerve: 0 }); }
    fades = light.animate([{ opacity: 1, easing: "linear" }, { opacity: 1, offset: 0.25, easing: "ease-in" }, { opacity: 0 }], { duration: picture ? 520 : 260, fill: "forwards" });
  }
  /** It is come back to before it was gone: the river opens out again from where it is. */
  export function spread(): void {
    const light = scene?.host, much = light ? getComputedStyle(light).opacity : "1";
    fades?.cancel(); fades = null; size = ""; gathers = false;
    if (!reducedMotion()) light?.animate([{ opacity: much }, { opacity: 1 }], { duration: 300, easing: "ease-out" });
  }
  // svelte-ignore state_referenced_locally (it opens out as it comes)
  let opens = reducedMotion() ? null : folded?.picture ?? null;
  // svelte-ignore state_referenced_locally
  if (folded?.button) { was = folded.button; when = performance.now(); }
  let laid: Scene | null = null, size = "";
  $effect(() => {
    if (!scene || high < 30 || gathers) return;
    const own = `${w}:${Math.round(top)}:${Math.round(high)}`;
    scene.ceiling = top + 16;
    // (Where the field stands under it, the light ends behind the field: no word below it has a light in it.)
    scene.floor = slot && !paper && slot.offsetTop > top ? slot.offsetTop + 44 : null;
    if (opens) {
      // (First it is as small as in the row, and from there it comes to what it is.)
      const from = opens, now = scene; opens = null; laid = scene; size = own;
      now.ceiling = now.floor = null; now.lay(untrack(() => small(from))); now.settle();
      now.host.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: "ease-out", fill: "backwards" });
      requestAnimationFrame(() => requestAnimationFrame(() => { if (scene === now && !gathers) now.lay(courses, { seconds: 0.95, swerve: 0.25 }); }));
    } else if (laid !== scene || size !== own) { laid = scene; size = own; scene.lay(courses); } else scene.shift(courses);
  });
  const crest = $derived(along(course, reached, 1) - along(course, reached, 2));
  /** How much is here stands at the light's front, where there is room for it. */
  const partly = $derived(lit > 0.002 && lit < 0.999 && step !== "opening"), marked = $derived(!keyboard.high && partly && high > 60);
</script>

<section class="arrival" class:base class:paper class:halted={step === "paused" || step === "failed"} class:failed={step === "failed"} bind:clientWidth={w} aria-labelledby="models-title" style:--over={paper && keyboard.high ? `${keyboard.high}px` : undefined} style:--column={base ? `${column}px` : undefined} style:--gap={paper ? `${at_.h < 620 ? 14 : at_.narrow ? 24 : 36}px` : undefined} style:--nudge={base ? `${at_.alone - (at_.w - column) / 2}px` : undefined}>
  {#if live}<River bind:scene />{/if}
  <i class="shore" bind:clientWidth={shore} aria-hidden="true"></i>
  <div class="who">
    <h1 id="models-title" tabindex="-1" aria-label={title}><span use:sheet.says={title}></span></h1>
    <p class="line" bind:this={words}>{#each line.split(/(?<=[.?!”]) (?=[A-Z“])/) as part, i (i)}{#if i}{" "}{/if}<span>{part}</span>{/each}{#if paper && step !== "opening"}{" "}{#if step === "paused" || step === "failed"}<button type="button" onclick={onothers}>Other models</button>{:else}<a href={topicPage("language-model")} target="_blank" rel="noopener" aria-label="How language models work, on Standard Logits">How models work<Icon name="external" size={13} /></a>{/if}{/if}</p>
  </div>

  <div class="slot" bind:this={slot}>
    {#if paper}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (the text in it takes the keys) -->
      <div class="sheet" onclick={(event) => { if (event.target === event.currentTarget) page?.write(); }} in:arrives|global style:--size="{letters.font}px" style:--line="{letters.line}px" style:min-height="{letters.line * (tall < 632 ? 1.6 : 3)}px">
        <Text bind:this={page} {spans} {touch} turned={false} ontype={typed} oncaret={(at) => { caret = at; }} onkey={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); door.waits(true); } else if (event.key === "Escape" && door.queued) { event.preventDefault(); door.waits(false); } }} />
      </div>
    {:else if writes && !chat && !compare}
      {#if door.queued}
        <div class="said" in:follows|global><p data-catch>{door.message}</p></div>
      {:else}
        <div class="write" in:follows|global>
          <Pane as="form" field radius="28px" pad="8px" class="door-field" onsubmit={send} {@attach glazed(28)}>
            <textarea bind:this={field} value={door.message} rows="1" placeholder="Ask anything" aria-label="First message" oninput={(event) => { door.write(event.currentTarget.value); const at = caretAt(event.currentTarget); stir(event.currentTarget, at.x, at.y, 0.55); }} onkeydown={key}></textarea>
            <button type="submit" class="send" disabled={!door.message.trim()} aria-label="Send it as soon as the model is here"><Icon name="arrowUp" size={18} /></button>
          </Pane>
        </div>
      {/if}
    {:else if writes}<span></span>
    {:else if asked === "risk"}
      <div class="ask" role="alert" in:comes={COMES}><p>{model!.requiresOomRetry ? "It ran out of memory here before. That may happen again and reload the page." : `${model!.reason.replace(/[^.]$/, "$&.")} If it needs more memory than there is, the page reloads.`}</p><div class="row"><button type="button" class="dw-button" onclick={() => { door.asking = null; onothers(); }}>Other models</button><button type="button" class="dw-quiet" onclick={() => void (step === "here" ? door.open({ sure: true }) : door.get(true))}>Try it anyway</button></div></div>
    {:else if step === "get" || step === "kept"}
      <div class="row" in:comes={COMES}>
        <button type="button" class="dw-button go" disabled={short > 0 || door.loading || !door.snapshot.download.available} onclick={get}>{step === "kept" ? "Go on with the download" : "Download"}<span>{step === "kept" ? `${formatBytes(Math.max(0, model!.remainingDownloadBytes - (model!.partialBytes ?? 0)))} to go` : sizeOf(model!)}</span></button>
        <button type="button" class="dw-quiet" onclick={onothers}>Other models</button>
      </div>
      <p class="note" in:comes={COMES}>
        {#if short > 0}This device needs {formatBytes(short)} more room for it.
        {:else if !door.snapshot.download.available}{door.snapshot.download.reason}
        {:else if compare && model?.reading && model.reading.held < model.reading.total}
          {@const extra = model.reading.total - model.reading.held}
          Compare needs {formatBytes(model.remainingDownloadBytes)}. Neuron data is optional.
          <button class="dw-text" type="button" disabled={door.loading} onclick={() => door.controller.setReadingWanted(model!.id, !model!.reading!.wanted)}>
            {model.reading.wanted ? "Skip" : "Include"} extra {formatBytes(extra)}
          </button>
        {:else if neuronsToCome(model!) > 0 && step === "get"}
          {base ? "It can write" : "You can chat"} after the first {formatBytes(model!.remainingDownloadBytes)}. The rest is its neurons.
        {:else}Once. After that it works without a connection.{/if}
      </p>
    {:else if step === "here" || step === "stuck"}
      <div class="row" in:comes={COMES}>
        <button type="button" class="dw-button go" disabled={door.loading} onclick={() => void door.open()}>{step === "stuck" ? "Try again" : "Open"}</button>
        {#if step === "stuck"}{#if door.snapshot.runtime.resetSessionAvailable}<button type="button" class="dw-quiet" disabled={door.loading} onclick={() => void door.open({ fresh: true })}>{base ? "Start a new text" : "Start a new chat"}</button>{/if}<button type="button" class="dw-quiet" onclick={onothers}>Other models</button>{:else}<button type="button" class="dw-quiet" disabled={door.loading} onclick={() => void door.open({ fresh: true })}>{base ? "New text" : "New chat"}</button>{/if}
      </div>
    {:else if step === "blocked" || step === "none"}
      <div class="row" in:comes={COMES}><button type="button" class="dw-button go" onclick={onothers}>See the models</button></div>
    {:else if step === "unable"}
      <div class="row" in:comes={COMES}><button type="button" class="dw-button go" onclick={() => void checkAgain(door.controller)}>Check again</button></div>
      {@render missing()}
    {/if}
    {#if writes && !paper}
      <div class="state" in:comes>
        <span class="left">{#if partly && !marked}<b aria-hidden="true">{Math.floor(lit * 100)}%</b> {/if}{status}</span>
        {#if !compare && door.queued && step !== "opening"}<button type="button" class="dw-text" onclick={() => void change()}>Change it</button>{/if}
        {#if step === "coming" || step === "asking" || step === "stopping"}<button type="button" class="dw-quiet" disabled={step !== "coming"} onclick={() => door.pause()}>Pause</button>
        {:else if step === "paused" || step === "failed"}<button type="button" class="dw-button" onclick={() => void door.get(true)}>Go on</button>{/if}
      </div>
      {#if step === "failed"}<p class="note" role="alert">{door.snapshot.download.reason}</p>{/if}
    {/if}
    {#if door.error}<p class="note" role="alert" transition:expand>{door.error}</p>{/if}
  </div>

  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions, a11y_no_static_element_interactions (as on the app's own page, a press on empty room writes) -->
  <div bind:this={room} bind:clientHeight={high} class="room" onclick={() => { if (paper) page?.write(); }} role={writes ? "progressbar" : undefined} aria-label={writes ? `How much of ${name} has come` : undefined} aria-hidden={writes ? undefined : "true"} aria-valuemin={writes ? 0 : undefined} aria-valuemax={writes ? 100 : undefined} aria-valuenow={writes ? Math.round(door.share * 100) : undefined} aria-valuetext={writes ? `${Math.floor(door.share * 100)}%${status ? `. ${status}` : ""}` : undefined}></div>
  {#if marked}<b class="front" data-catch style:left="{clamp(lit * w, 34, w - 40)}px" style:top="{Math.max(crest - 12, top + 36)}px" aria-hidden="true" in:comes out:fadeOut>{Math.floor(lit * 100)}%</b>{/if}
  {#if paper}
    <!-- (On a phone's keyboard it stands by itself: under a page that has one over it Safari makes room of its own, and it would go up with that.) -->
    <div class="desk" style:height={keyboard.high ? `${desk}px` : undefined} in:arrives|global><div bind:this={bar} class="on" class:up={keyboard.high > 0} style:bottom={keyboard.high ? `${keyboard.covers + 8}px` : undefined} bind:offsetHeight={desk}>
      <Bar able={door.message.trim() !== ""} going={door.queued} waits {keys} onsubmit={() => { door.waits(!door.queued); if (touch && door.queued) page?.leave(); }}>
        {#snippet over()}{#if step === "failed"}<p class="why" role="alert" transition:expand>{door.snapshot.download.reason}</p>{/if}{/snippet}
        <span class="how">{#if partly && !marked}<b aria-hidden="true">{Math.floor(lit * 100)}%</b> {/if}{status || "Opening it"}</span>
        {#snippet end()}
          {#if step === "coming" || step === "asking" || step === "stopping"}<button type="button" class="dw-quiet" disabled={step !== "coming"} onclick={() => door.pause()}>Pause</button>
          {:else if step === "paused" || step === "failed"}<button type="button" class="dw-quiet" onclick={() => void door.get(true)}>Resume</button>{/if}
        {/snippet}
      </Bar>
    </div></div>
  {/if}
  {#if writes && !paper && step !== "opening"}<div class="down" in:comes out:fadeOut>{#if step === "paused" || step === "failed"}<button type="button" onclick={onothers}>Other models</button>{/if}<button type="button" onclick={onread}>Read a recorded reply</button><a href={topicPage("language-model")} target="_blank" rel="noopener" aria-label="How language models work, on Standard Logits">How models work<Icon name="external" size={13} /></a></div>{/if}
</section>

<style>
  /* (Safari tells the first page of a new tab that its small height is the whole screen: what is lowest here would stand behind the address bar.) */
  .arrival { --own: min(696px, calc(100% - 2 * var(--gutter))); position: relative; display: flex; flex-direction: column; align-items: center; min-height: calc(min(100svh, 100dvh) - 72px + var(--over, 0px)); padding-bottom: var(--over, 0px); }
  /* (As wide as the app's own field, in one column and in two: lib/simple/place.) */
  @media (max-width: 859px), (max-width: 939px) and (orientation: portrait) { .arrival { --own: min(680px, calc(100% - 2 * var(--gutter))); } }
  .who, .slot { position: relative; z-index: 2; width: var(--own); }
  .who { padding-top: var(--name-top); text-align: center; }
  h1 { margin: 0; color: var(--ink); font: 600 var(--name-size)/1.06 var(--display); letter-spacing: -0.02em; text-wrap: balance; outline: 0; }
  p { margin: 0; text-wrap: balance; }
  .line { max-width: 34em; margin: 16px auto 0; color: var(--ink2); font: 500 17px/28px var(--text); }
  .line span { display: inline-block; text-wrap: balance; }
  .slot { display: grid; justify-items: center; margin-top: clamp(20px, 4vh, 44px); }
  .row { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
  .row button { height: 48px; padding: 0 24px; font: 600 16px/24px var(--text); }
  .row button { justify-content: center; }
  .go { display: inline-flex; align-items: center; gap: 10px; }
  .go span { opacity: 0.72; font-weight: 500; font-variant-numeric: tabular-nums; }
  .go:disabled span { opacity: 1; }
  .note { margin-top: 18px; color: var(--ink3); font: var(--type-small); text-align: center; }
  .ask { display: grid; justify-items: center; gap: 16px; }
  .ask p { max-width: 32em; color: var(--ink2); font: 500 16px/24px var(--text); text-align: center; }
  .write { width: 100%; }
  .slot :global(form.door-field) { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; padding: 8px; }
  .slot :global(form.door-field.pane-field::before) { background: var(--pane-bg); -webkit-backdrop-filter: blur(26px); backdrop-filter: blur(26px); transition: background-color 0.24s var(--ease), box-shadow 0.4s var(--ease); }
  .slot :global(form.door-field.pane-field[data-lit]::before) { background: transparent; -webkit-backdrop-filter: none; backdrop-filter: none; box-shadow: var(--lit-shadow), inset 0 0 0 1px var(--pane-edge); }
  textarea { display: block; align-self: start; width: 100%; max-height: 140px; padding: 7px 8px 7px 14px; border: 0; outline: 0; background: none; color: var(--ink); font: 400 17px/26px var(--text); resize: none; scrollbar-width: none; }
  textarea::placeholder { color: var(--ink3); opacity: 1; }
  .send { display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 50%; background: var(--ink); color: var(--paper); cursor: pointer; transition: background-color var(--glide) var(--ease), scale var(--fast) var(--ease); }
  .send:active:not(:disabled) { scale: 0.93; }
  .send:disabled { background: color-mix(in oklab, var(--ink3) 20%, transparent); color: var(--ink3); cursor: default; }
  .said { display: grid; justify-items: end; align-content: end; width: 100%; min-height: 58px; }
  /* (The chat's own bubble: panels/simple/SimpleChat.) */
  .said p { max-width: min(86%, 34em); padding: 11px 18px; border-radius: 22px; border-bottom-right-radius: 7px; background: color-mix(in oklab, var(--tint) 13%, var(--wash)); color: var(--ink); font: 400 16.5px/25px var(--text); white-space: pre-wrap; overflow-wrap: anywhere; text-wrap: wrap; }
  .state { display: flex; align-items: center; gap: 14px; width: 100%; min-height: 40px; margin-top: 16px; color: var(--ink2); font: 500 15px/22px var(--text); font-variant-numeric: tabular-nums; }
  .left { flex: 1; min-width: 0; padding-left: 22px; }
  .left b { margin-right: 6px; color: var(--ink); font-weight: 600; }
  /* A page to write on: all of it begins at the edge where the text does, as in the app (panels/writing/Page). */
  .shore { position: absolute; visibility: hidden; width: var(--shore); }
  .base .who, .base .slot { width: var(--column); }
  .base .who { text-align: start; }
  .base .who p { max-width: none; margin: 14px 0 0; line-height: 26px; text-wrap: pretty; }
  .base .line span { display: inline; }
  .base .slot { justify-items: start; }
  .base .slot .row { justify-content: flex-start; }
  .base .slot .note { text-align: start; }
  .base .ask { justify-items: start; }
  .base .ask p { text-align: start; }
  /* (As high as what the app says there, so that the text under it stays where it is: panels/writing/Head.) */
  .paper .who p { min-height: 52px; }
  .paper .slot { justify-items: stretch; margin-top: var(--gap); }
  .base .who, .base .slot { left: var(--nudge); }
  .line a, .line button { position: relative; display: inline-flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none; color: var(--ink3); font: inherit; text-decoration: none; white-space: nowrap; cursor: pointer; transition: color var(--fast) var(--ease); }
  .line :is(a, button)::after { content: ""; position: absolute; inset: -10px 0; }
  @media (hover: hover) { .line :is(a, button):hover { color: var(--ink); } }
  .desk { position: sticky; z-index: 3; bottom: max(18px, env(safe-area-inset-bottom)); width: calc(var(--column) + 24px); margin: 0 0 max(18px, env(safe-area-inset-bottom)) calc(2 * var(--nudge)); }
  .on { width: inherit; }
  .on.up { position: fixed; }
  .how { min-width: 0; padding-left: 12px; color: var(--ink2); font: 500 15px/20px var(--text); font-variant-numeric: tabular-nums; }
  .how b { margin-right: 4px; color: var(--ink); font-weight: 600; }
  .why { margin: 0; padding: 6px 12px 10px; color: var(--ink2); font: var(--type-small); }
  .desk .dw-quiet { height: 40px; min-height: 40px; }
  @media (max-width: 859px), (max-width: 939px) and (orientation: portrait), (max-height: 419px) { .desk { width: var(--column); bottom: max(16px, env(safe-area-inset-bottom)); margin-bottom: max(16px, env(safe-area-inset-bottom)); } }
  @media (max-width: 559px) { .base .who p { margin-top: 10px; font-size: 16px; line-height: 24px; } .paper .who p { min-height: 72px; } .how { font-size: 14px; line-height: 18px; } }
  @media (max-width: 339px) { .paper .who p { min-height: 96px; } }
  @media (max-height: 560px) { .base .who p { margin-top: 4px; font-size: 15px; line-height: 22px; } .paper .who p { min-height: 44px; } }
  @media (max-height: 560px) and (max-width: 559px) { .paper .who p { min-height: 66px; } }
  .room { flex: 1; align-self: stretch; min-height: clamp(150px, 26vh, 300px); }
  .front { position: absolute; z-index: 1; translate: -50% -100%; padding: 3px 12px; border-radius: 17px; background: color-mix(in oklab, var(--paper) 78%, transparent); color: var(--ink); font: 600 20px/28px var(--display); font-variant-numeric: tabular-nums; pointer-events: none; }
  .down { position: relative; z-index: 2; display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; padding-bottom: max(20px, env(safe-area-inset-bottom)); }
  /* (The light steps back behind the words, without an edge of its own.) */
  .down > * { position: relative; isolation: isolate; display: inline-flex; align-items: center; gap: 6px; height: 44px; padding: 0 20px; border: 0; background: none; color: var(--ink2); font: 500 15px/22px var(--text); text-decoration: none; cursor: pointer; }
  .down > *::before { content: ""; position: absolute; z-index: -1; inset: -10px -18px -8px; background: radial-gradient(closest-side, color-mix(in oklab, var(--paper) 86%, transparent), color-mix(in oklab, var(--paper) 58%, transparent) 50%, transparent); }
  @media (hover: hover) { .down > *:hover { color: var(--ink); } }
  @media (max-width: 720px), (max-height: 520px) { .arrival { min-height: calc(min(100svh, 100dvh) - 64px + var(--over, 0px)); } .line { font-size: 16px; line-height: 24px; } }
  /* (Where the app has its field at the foot of the page, so has this one: lib/simple/place and panels/simple/Home.) */
  @media (max-width: 859px), (max-width: 939px) and (orientation: portrait), (max-height: 611px) {
    .room { order: 1; }
    .slot { order: 2; margin-top: 0; padding-bottom: max(20px, env(safe-area-inset-bottom)); }
    .paper .slot { order: 0; padding-bottom: 0; }
    .desk { order: 4; }
    .down { order: 3; padding-bottom: max(8px, env(safe-area-inset-bottom)); }
  }
  @media (max-width: 480px) { .down { gap: 0; } .down > * { padding: 0 10px; } .down > *::before { inset-inline: 0; } .row { display: grid; grid-template-columns: minmax(0, 1fr); width: 100%; } .go { justify-content: center; } }
  @media (max-width: 345px) { .go { gap: 8px; padding-inline: 16px; font-size: 14.5px; white-space: nowrap; } }
  @media (max-width: 720px) and (max-height: 760px) { .down > * { height: 40px; } .state { margin-top: 10px; } .room { min-height: 120px; } }
  @media (max-width: 720px) and (max-height: 620px) { .slot { padding-bottom: 6px; } }
  /* (Wide but low, as a phone unfolded or a small laptop: all of it still stands on one screen.) */
  @media (min-width: 860px) and (min-height: 612px) and (max-height: 730px) { .line { margin-top: 12px; } .slot { margin-top: 18px; } .state { margin-top: 10px; } .room { min-height: 96px; } .down { padding-bottom: 12px; } }
  @media (max-height: 520px) { .line { margin-top: 8px; } .state { margin-top: 6px; } .down > * { height: 40px; } .room { min-height: 60px; } .failed .note { margin-top: 4px; } }
  @media (max-height: 400px) { .failed:not(.paper) .line, .base:not(.paper) .line { display: none; } }
  @media (max-height: 380px) { .paper .line { display: none; } }
  /* (A phone on its side: its name and what is said under it share a line.) */
  @media (max-height: 360px) { .who { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 0 18px; } .line { margin: 0; } .room { min-height: 48px; } .failed .room { min-height: 30px; } }
  /* (Standing still it says where else to go, and no more than fits in one line.) */
  .halted .down a { display: none; }
</style>
