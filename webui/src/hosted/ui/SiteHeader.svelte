<script lang="ts">
  import { withBase } from "../basePath";
  import { ThemeButton } from "@stdlogits/logprob";
  import { theme } from "../../lib/theme";
  import HeaderMenu, { type MenuGroup } from "../../lib/ui/HeaderMenu.svelte";
  import { homeward } from "./name";
  import SettingsOver from "./SettingsOver.svelte";

  // The public pages' header, laid out as the app's is: the name set in type is the mark, then the pages as quiet links
  // (on a phone, in the menu), the theme, the one way in, and a menu.
  type Current = "home" | "models" | "compare" | "credits" | "contact" | "privacy" | "about" | "contribute";

  let { current, siteNavigation = true }: { current?: Current; siteNavigation?: boolean } = $props();

  let w = $state(1280), settings = $state(false);
  const phone = $derived(w <= 720), go = (href: string) => () => location.assign(href);
  const PAGES: { label: string; href: string; at: Current }[] = [
    { label: "Models", href: withBase("/app?choose=1"), at: "models" },
    { label: "Compare", href: withBase("/compare/"), at: "compare" },
    { label: "Credits", href: withBase("/credits"), at: "credits" },
    { label: "Contribute", href: withBase("/contribute"), at: "contribute" },
  ];
  const groups = $derived<MenuGroup[]>([
    ...(siteNavigation && phone ? [{ items: PAGES.map(({ label, href, at }) => ({ label, disabled: current === at, run: go(href) })) }] : []),
    { items: [{ label: "Settings", run: () => { settings = true; } }] },
  ]);
</script>

{#snippet extra()}<span>Theme</span><ThemeButton {theme} />{/snippet}

<header bind:clientWidth={w} class="page-header" class:home={current === "home"}>
  <!-- (The homepage says the name and offers the way in itself, large.) -->
  {#if current !== "home"}<div class="page-leading"><a class="page-brand" href={withBase("/")} aria-label="Drowse home" translate="no" onclick={homeward}>drowse</a></div>{/if}
  {#if siteNavigation}
    <nav aria-label="Primary navigation">
      {#each PAGES as { label, href, at } (at)}<a {href} aria-current={current === at ? "page" : undefined}>{label}</a>{/each}
    </nav>
  {/if}
  <div class="header-end">
    <!-- (By the width of the window and not by script: on a phone it would be seen until the script is there.) -->
    <span class="wide"><ThemeButton {theme} /></span>
    {#if siteNavigation && current !== "home"}<a class="open-action" href={withBase("/app")}>Open drowse</a>{/if}
    <HeaderMenu {groups} extra={phone ? extra : undefined} />
  </div>
</header>
{#if settings}<SettingsOver onclose={() => { settings = false; }} />{/if}

<style>
  .page-header {
    position: relative;
    z-index: 2;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas: "leading nav end";
    align-items: center;
    gap: var(--s2) var(--s6);
    width: 100%;
    max-width: var(--page);
    margin: 0 auto;
    padding: var(--s4) var(--gutter);
  }
  .wide { display: contents; }
  @media (max-width: 720px) { .wide { display: none; } }
  .page-leading { grid-area: leading; display: flex; align-items: center; gap: var(--s2); min-width: 0; }
  .page-header.home { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "nav end"; }
  .page-brand { color: var(--ink); font: var(--type-mark); letter-spacing: -0.02em; white-space: nowrap; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
  nav { grid-area: nav; display: flex; align-items: center; gap: var(--s5); min-width: 0; overflow-x: auto; scrollbar-width: none; }
  nav::-webkit-scrollbar { display: none; }
  @media (min-width: 721px) and (max-width: 880px) {
    .page-header { column-gap: var(--s4); }
    nav { gap: var(--s3); }
  }
  nav a { flex: none; color: var(--ink3); font: var(--type-small); white-space: nowrap; transition: color var(--fast) var(--ease); }
  nav a[aria-current="page"] { color: var(--ink); }
  .header-end { grid-area: end; display: flex; align-items: center; gap: var(--s2); }
  .open-action { display: inline-flex; align-items: center; height: 36px; padding: 0 var(--s4); border-radius: var(--r-pill); background: var(--ink); color: var(--paper); font: var(--type-control); white-space: nowrap; transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  /* (A finger needs more room than their letters take.) */
  @media (pointer: coarse) { .page-brand, nav a { padding-block: 12px; } }
  .open-action:active { scale: 0.97; }
  @media (hover: hover) {
    nav a:hover { color: var(--ink); }
    .open-action:hover { background: color-mix(in oklab, var(--ink) 86%, var(--paper)); }
  }
  /* A phone: the mark, the way in, and the pages in the menu. (They are at the foot of every page too.) */
  @media (max-width: 720px) {
    .page-header { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "leading end"; gap: var(--s4); min-height: 64px; padding: 10px var(--gutter); box-sizing: border-box; }
    nav { display: none; }
    .open-action { height: 44px; padding: 0 20px; }
  }
  @media (forced-colors: active) { .open-action { border: 1px solid ButtonText; } }
</style>
