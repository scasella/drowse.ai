<script lang="ts">
  import { withBase } from "../basePath";
  // What there is to know of Daughter, and where to learn more.
  import { fade } from "svelte/transition";
  import { go } from "../ui/passage";
  import { yields } from "./director.svelte";
  import { SAMPLER } from "./neurons";
  import { view } from "./view.svelte";

  const REPORT = "https://openai.com/index/surprising-agent-behavior-in-eim1/", WEIGHTS = "https://huggingface.co/Sauers/daughter-eim1", LENS = "https://neuron-lens.com/daughter";
  /** The site's home page, by a link that says so. */
  function home(event: MouseEvent) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    view.more = null;
    go(withBase("/"));
  }
  const JLENS = "https://transformer-circuits.pub/2026/workspace/", RLENS = "https://www.lesswrong.com/posts/nv8oedrnLXKRzNEL9/r-lens-making-j-lens-more-faithful-on-early-layers", TAPESTRY = "https://github.com/transkatgirl/Tapestry-Loom";
</script>

<aside class="about" aria-label="About Daughter" out:fade={yields()}>
  <header>
    <h2>About Daughter</h2>
    <button type="button" class="close" aria-label="Close" onclick={() => { view.more = null; }}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6.500 6.200C10 10 13.500 13.700 17.600 17.700M17.700 6.300C14 9.800 10 13.900 6.300 17.800" /></svg></button>
  </header>
  <div class="text">
    <p>Seventeen of OpenAI’s EIM-1 agents, a lead and sixteen it called on, wrote Chinese poetry and trained Daughter on it. It has 491,520 trained parameters and knows 382 characters, so its verses are short and don’t always make sense.</p>
    <p>It runs on your device, and your conversation stays in this browser. For each line it drafts many verses, and the page shows the ones that fit your line best. If you set a seed, you get that seed’s verse instead, the one <a href={SAMPLER} target="_blank" rel="noopener">OpenAI’s own page</a> gives for the same text and temperature.</p>
    <p>Each flower on the tree is one of its 256 MLP neurons, and opens wide when that neuron fires. Press a word of a verse to see its logits, a lens reading at each layer, the neurons that did most for it, and what its attention heads looked back at.</p>
    <p>The layers are read with the <a href={RLENS} target="_blank" rel="noopener" class="term">R-lens</a>, a refined <a href={JLENS} target="_blank" rel="noopener" class="term">J-lens</a>. The loom is modeled on transkatgirl’s <a href={TAPESTRY} target="_blank" rel="noopener">Tapestry Loom</a>.</p>
    <p>The English is a machine translation and is sometimes wrong. <button type="button" class="link" onclick={() => { view.more = "settings"; }}>How it is translated</button></p>
    <ul>
      <li><a href={LENS} target="_blank" rel="noopener">Its neurons on Neuron Lens</a></li>
      <li><a href={REPORT} target="_blank" rel="noopener">OpenAI’s report on the agents</a></li>
      <li><a href={WEIGHTS} target="_blank" rel="noopener">Its weights</a></li>
      <li><a href={withBase("/")} onclick={home}>Drowse, which runs larger models in your browser</a></li>
      <li><a href={withBase("/third-party-licenses")} target="_blank" rel="noopener">Licenses</a></li>
    </ul>
  </div>
</aside>

<style>
  .about { display: grid; grid-template-rows: auto minmax(0, 1fr); height: 100%; min-height: 0; }
  header { display: flex; align-items: center; justify-content: space-between; min-height: 48px; }
  h2 { margin: 0; font: var(--type-title); letter-spacing: -.01em; }
  .close { display: grid; place-items: center; width: 40px; height: 44px; padding: 0; border: 0; border-radius: 13px 16px 12px 17px / 16px 13px 17px 12px; background: none; color: var(--ink3); cursor: pointer; transition: background-color .2s, color .2s, opacity .2s; }
  .text { overflow: hidden auto; padding: 10px 0 26px; overscroll-behavior: contain; scrollbar-width: none; mask-image: linear-gradient(transparent, #000 14px, #000 calc(100% - 30px), transparent); }
  .text::-webkit-scrollbar { display: none; }
  p a { display: inline; padding: 0; font: inherit; }
  .term { white-space: nowrap; }
  p { margin: 0 0 14px; max-width: 58ch; color: var(--ink2); font: 400 17px/27px var(--serif); text-wrap: pretty; }
  ul { display: grid; justify-items: start; gap: 2px; margin: 4px 0 0; padding: 0; list-style: none; }
  a { display: inline-block; padding: 7px 0; color: var(--red); font: 400 17px/26px var(--serif); text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--red) 35%, transparent); text-underline-offset: 4px; }
  .link { padding: 0; border: 0; background: none; color: var(--red); font: inherit; text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--red) 35%, transparent); text-underline-offset: 4px; cursor: pointer; }
  @media (max-width: 599px), (max-width: 859px) and (min-height: 521px), (max-height: 520px) { h2 { font: 400 25px/32px var(--serif); } header { min-height: 44px; } }
  @media (hover: hover) { .close:hover { background: var(--wash); color: var(--ink); } a:hover { text-decoration-color: var(--red); } }
</style>
