<script lang="ts">
  // The one field: a pane of glass at the foot of the page, with the conversation passing under it. What is steering the
  // next answer stands in it as chips (Chips). ↑ in an empty field edits the last message.
  import { tick, type Snippet } from "svelte";
  import { Icon, Pane, expand } from "@stdlogits/logprob";
  import { chips as chipsOf } from "../../lib/simple/recipe";
  import { studyJob } from "../../lib/stores/compare.svelte";
  import { genStatus } from "../../lib/stores/chat.svelte";
  import { patchSessionDefaults, samplingState, setSampling } from "../../lib/stores/sampling.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { steerRack } from "../../lib/stores/steering.svelte";
  import { simpleUi } from "../../lib/stores/mode.svelte";
  import { glazed, stir } from "../../lib/river/panes";
  import { caretAt } from "../../lib/simple/caret";
  import Chips from "./Chips.svelte";

  let { value = $bindable(""), over, ask = null, from = null, onfrom, onsend, onstop, oneditlast }: {
    value?: string;
    /** What stands over the field, in the same pane. */
    over?: Snippet;
    /** What the empty field says. */
    ask?: string | null;
    /** In the loom: the passage the next message goes on from. */
    from?: string | null;
    onfrom?: () => void;
    onsend: (text: string) => void;
    onstop: () => void;
    oneditlast?: () => void;
  } = $props();

  let field: HTMLTextAreaElement;
  const thinks = $derived(Boolean(sessionState.info?.supports_thinking && sessionState.info.thinking_is_optional));
  const thinking = $derived(Boolean(samplingState.thinking));
  const chips = $derived(chipsOf(steerRack.entries, steerRack.subspaceAlong, sessionState.info?.architecture ?? null));
  const steering = $derived(chips.length + (steerRack.readOnlyRecipe ? 1 : 0));
  const ready = $derived(!studyJob.mode && value.trim().length > 0);

  function fit(): void {
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${Math.min(176, field.scrollHeight)}px`;
  }
  $effect(() => { void value; void tick().then(fit); });
  /** What is typed goes out into the light the field stands in, from where it was typed. */
  function typed(event: Event): void {
    fit();
    const at = caretAt(field), much = (event as InputEvent).inputType?.startsWith("delete") ? 0.3 : 0.55;
    stir(field, at.x, at.y, much);
  }
  export function focus(): void { field?.focus({ preventScroll: true }); }

  function send(event?: Event): void {
    event?.preventDefault();
    if (genStatus.active) { onstop(); return; }
    if (studyJob.mode) return;
    const text = value.trim();
    if (!text) return;
    const box = field.getBoundingClientRect();
    stir(field, box.left + box.width / 2, box.bottom, 1.5);
    value = "";
    onsend(text);
    // (The keyboard goes down, so that the answer has the page.)
    if (window.matchMedia("(pointer: coarse)").matches) field.blur();
  }
  function key(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); if (ready && !genStatus.active) send(); }
    else if (event.key === "ArrowUp" && !value && oneditlast) { event.preventDefault(); oneditlast(); }
  }
  function think(): void {
    const next = !thinking;
    setSampling("thinking", next);
    void patchSessionDefaults({ thinking: next }).catch((error) => console.warn("[sampling] patch failed", error));
  }
  function steer(): void { simpleUi.steerOpen = !simpleUi.steerOpen; if (simpleUi.steerOpen) simpleUi.chatsOpen = false; }
</script>

<Pane as="form" field radius="28px" pad="8px" class="composer" onsubmit={send} {@attach glazed(28)}>
  <i class="rim" data-catch="of" aria-hidden="true"></i>
  {@render over?.()}
  {#if from}
    <div class="from" transition:expand={{ duration: 200 }}><span>Going on from “{from}”</span>{#if onfrom}<button type="button" aria-label="Go on from the end instead" onclick={onfrom}><Icon name="close" size={13} /></button>{/if}</div>
  {/if}
  <Chips onsteer={steer} />
  <textarea bind:this={field} bind:value rows="1" placeholder={ask ?? "Ask anything"} aria-label="Message" onkeydown={key} oninput={typed}></textarea>
  <div class="row">
    <button type="button" class="tool" class:on={steering > 0} aria-expanded={simpleUi.steerOpen} onclick={steer}><Icon name="sliders" size={16} /><span>Steer</span>{#if steering}<b>{steering}</b>{/if}</button>
    {#if thinks}<button type="button" class="tool" class:on={thinking} aria-pressed={thinking} data-tip={thinking ? undefined : "The model thinks before it answers"} onclick={think}><span>Think first</span></button>{/if}
    <button type="submit" class="send" class:stop={genStatus.active} disabled={!genStatus.active && !ready} aria-label={genStatus.active ? "Stop" : "Send"}>
      <span class:shown={!genStatus.active}><Icon name="arrowUp" size={18} /></span><span class:shown={genStatus.active}><Icon name="stop" size={16} /></span>
    </button>
  </div>
</Pane>

<style>
  :global(form.composer) { display: grid; grid-template-columns: minmax(0, 1fr); padding: 8px; }
  :global(form.composer.pane-field::before) { background: var(--pane-bg); -webkit-backdrop-filter: blur(26px); backdrop-filter: blur(26px); transition: background-color 0.24s var(--ease), box-shadow 0.4s var(--ease); }
  /* (The picture behind it draws the glass: lib/river/panes.) */
  :global(form.composer.pane-field[data-lit]::before) { background: transparent; -webkit-backdrop-filter: none; backdrop-filter: none; box-shadow: var(--lit-shadow), inset 0 0 0 1px var(--pane-edge); }
  /* (Light from a picture beside it. From one behind it, the glass has its own.) */
  .rim { position: absolute; z-index: -1; inset: 0; border-radius: inherit; pointer-events: none; transition: opacity 0.6s var(--ease); }
  :global(form.composer.pane-field[data-lit]) .rim { opacity: 0; }
  /* On a phone it stands on the window's edge, where a wide shadow would be cut. */
  @media (max-width: 720px), (max-height: 520px) { :global(form.composer.pane-field) { --float: 0 1px 9px rgb(20 22 60 / 0.13); } }
  /* The words the model is writing over it light its upper edge (lib/river/panes, shine). */
  :global(form.composer::after) { content: ""; position: absolute; z-index: -1; inset: 0; border-radius: inherit; background: radial-gradient(230px 1.6px at var(--shine-x) 0.8px, color-mix(in oklab, var(--shine-c, var(--tint)) 92%, var(--ink)), transparent), radial-gradient(280px 40% at var(--shine-x) 0, color-mix(in oklab, var(--shine-c, var(--tint)) 40%, transparent), transparent); opacity: var(--shine, 0); pointer-events: none; transition: opacity 0.7s var(--ease), --shine-x 0.3s ease-out; }
  textarea { display: block; width: 100%; max-height: 176px; padding: 9px 12px 5px 14px; border: 0; outline: 0; background: none; color: var(--ink); font: 400 17px/1.5 var(--text); resize: none; scrollbar-width: none; }
  textarea::placeholder { color: var(--ink3); opacity: 1; }
  .row { display: flex; align-items: center; gap: 4px; }
  .tool { display: inline-flex; align-items: center; gap: 7px; height: 40px; padding: 0 14px 0 12px; border: 0; border-radius: var(--r-in); background: none; color: var(--ink2); font: var(--type-control); cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .tool:active { scale: 0.97; }
  .tool[aria-expanded="true"] { background: color-mix(in oklab, var(--tint) 13%, transparent); color: var(--ink); }
  .tool.on { background: color-mix(in oklab, var(--tint) 18%, transparent); color: var(--ink); }
  .tool b { display: grid; place-items: center; min-width: 20px; height: 20px; margin-right: -4px; padding: 0 5px; border-radius: 10px; background: var(--tint); color: var(--paper); font: 600 12px/20px var(--text); }
  @media (hover: hover) { .tool:hover:not(.on) { background: color-mix(in oklab, var(--tint) 10%, transparent); color: var(--ink); } }
  .send { position: relative; display: grid; place-items: center; width: 40px; height: 40px; margin-left: auto; padding: 0; border: 0; border-radius: 50%; background: var(--ink); color: var(--paper); cursor: pointer; transition: background-color var(--glide) var(--ease), opacity var(--glide) var(--ease), scale var(--fast) var(--ease), filter var(--glide) var(--ease); }
  .send:active:not(:disabled) { scale: 0.93; }
  .send:disabled { background: color-mix(in oklab, var(--ink3) 20%, transparent); color: var(--ink3); cursor: default; }
  .send span { grid-area: 1 / 1; display: grid; opacity: 0; scale: 0.6; transition: opacity var(--glide) var(--ease), scale var(--glide) var(--ease); }
  .send .shown { opacity: 1; scale: 1; }
  .from { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 6px 0 14px; color: var(--ink2); font: var(--type-small); }
  .from span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .from button { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 50%; background: none; color: inherit; cursor: pointer; }
  @media (pointer: coarse) { .from button { width: 38px; height: 38px; } }
  @media (hover: hover) { .from button:hover { background: color-mix(in oklab, var(--tint) 13%, transparent); } }
  /* In a window that is wide and short (a phone on its side, a Duo unfolded) the field and what stands under it are one row. */
  @media (max-height: 620px) and (min-width: 480px) {
    :global(form.composer) { grid-template-columns: minmax(0, 1fr) auto; align-items: end; }
    :global(form.composer > *) { grid-column: 1 / -1; }
    :global(form.composer) > textarea { grid-column: 1; max-height: 76px; padding: 7px 8px 8px 14px; }
    :global(form.composer) > .row { grid-column: 2; }
  }
</style>
