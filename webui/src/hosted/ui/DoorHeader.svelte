<script lang="ts">
  import { repositoryUrl, withBase } from "../basePath";
  // The header of the way in, laid out as the app's own: the mark, the two places there are (chats and models), and at the
  // end the view, the theme and a menu. Going on into the app, nothing in it moves.
  import { Segmented, ThemeButton } from "@stdlogits/logprob";
  import { theme } from "../../lib/theme";
  import HeaderMenu, { type MenuGroup } from "../../lib/ui/HeaderMenu.svelte";
  import type { HostedShellController } from "../../lib/shell";
  import { homeward } from "./name";
  import SettingsOver from "./SettingsOver.svelte";
  import { APP_MODES, view } from "./door.svelte";

  let { controller = null, current = null, places = true, texts = false, onChats, onModels }: { /** Whose models Settings tells of. */ controller?: HostedShellController | null; current?: "chats" | "models" | null; /** There are chats and models to go between. */ places?: boolean; /** What is kept are texts, and no chats. */ texts?: boolean; onChats?: () => void; onModels?: () => void } = $props();
  let w = $state(1280), settings = $state(false);
  const phone = $derived(w < 720);
  // (These pages have no footer: what has to be said on every page of Drowse, whose it is and where its source is, stands here.)
  const source = typeof __DROWSE_SOURCE_URL__ === "string" ? __DROWSE_SOURCE_URL__ : repositoryUrl;
  const groups: MenuGroup[] = [{ items: [{ label: "Settings", run: () => { settings = true; } }] }, { items: [{ label: "About Drowse", run: () => homeward() }, { label: "Credits", run: () => location.assign(withBase("/credits")) }, { label: "Contact", run: () => location.assign(withBase("/contact")) }, { label: "Privacy", run: () => location.assign(withBase("/privacy")) }, { label: "Source code", run: () => location.assign(source) }] }];
  /** A plain click goes there in the page; any other opens the link as the browser would. */
  function go(event: MouseEvent, run?: () => void): void { if (!run || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); run(); }
</script>

{#snippet extra()}<span>View</span><Segmented label="View" options={APP_MODES} value={view.mode} onchange={view.set} /><span>Theme</span><ThemeButton {theme} />{/snippet}

<header bind:clientWidth={w} class="dw-top door-top">
  <a class="dw-mark" href={withBase("/")} aria-label="Drowse home" translate="no" onclick={homeward}>drowse</a>
  {#if places}
    <nav aria-label="Primary navigation">
      <a href={withBase("/app")} aria-current={current === "chats" ? "page" : undefined} onclick={(event) => go(event, onChats)}>{texts ? "Saved" : "Chats"}</a>
      <a href={withBase("/app?choose=1")} aria-current={current === "models" ? "page" : undefined} onclick={(event) => go(event, onModels)}>Models</a>
    </nav>
  {:else}<span></span>{/if}
  <div class="end">
    {#if !phone}<div class="mode"><Segmented label="View" options={APP_MODES} value={view.mode} onchange={view.set} /></div><ThemeButton {theme} />{/if}
    <HeaderMenu {groups} extra={phone ? extra : undefined} lead />
  </div>
</header>
{#if settings}<SettingsOver {controller} onclose={() => { settings = false; }} />{/if}

<style>
  .door-top { position: relative; z-index: 30; display: grid; grid-template-columns: minmax(min-content, 1fr) auto minmax(min-content, 1fr); gap: var(--s5); height: 72px; box-sizing: border-box; }
  .dw-mark { justify-self: start; }
  nav { display: flex; padding: 4px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--wash2) 72%, transparent); }
  nav a { display: grid; place-items: center; height: 32px; padding: 0 20px; border-radius: var(--r-pill); color: var(--ink2); font: var(--type-control); transition: color var(--fast) var(--ease), background-color var(--fast) var(--ease); }
  nav a[aria-current="page"] { background: var(--ink); color: var(--paper); }
  @media (hover: hover) { nav a:not([aria-current]):hover { color: var(--ink); } }
  .end { display: flex; align-items: center; justify-self: end; gap: var(--s2); }
  /* (The app's own, to the px.) */
  .mode :global(.seg) { padding: 3px; background: color-mix(in oklab, var(--wash2) 72%, transparent); }
  .mode :global(.seg button) { height: 28px; padding: 0 var(--s3); font: var(--type-meta); }
  @media (max-width: 720px), (max-height: 520px) { .door-top { height: 64px; padding: 10px max(clamp(12px, 4vw, 20px), var(--shore)); gap: 8px; } }
  @media (pointer: coarse) { nav a { position: relative; height: 38px; } nav a::after { content: ""; position: absolute; inset: -3px 0; } }
  @media (max-width: 360px) { nav a { padding: 0 14px; } }
</style>
