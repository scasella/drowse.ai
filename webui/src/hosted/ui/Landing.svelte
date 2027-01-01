<script lang="ts">
  import { withBase } from "../basePath";
  import { onMount, tick } from "svelte";
  import type { Component } from "svelte";
  import { Icon, tips } from "@stdlogits/logprob";
  import { STANDARD_LOGITS } from "../../lib/standardLogits";
  import Sheet from "../../lib/ink/Sheet.svelte";
  import { sheet } from "../../lib/ink/change";
  import CapabilityDemo from "./CapabilityDemo.svelte";
  import Later from "../landing/Later.svelte";
  import { comes } from "../landing/comes";
  import type HeroLight from "../landing/HeroLight.svelte";
  import type NightTop from "../landing/Top.svelte";
  import SiteHeader from "./SiteHeader.svelte";
  import PageFooter from "./PageFooter.svelte";
  import { MOST, shapeOf } from "./modelShapes";
  import { view } from "./door.svelte";
  import { knock } from "./passage";
  import type { Home } from "../landing/crossing";
  import { siteTitle } from "../../../scripts/site-metadata.mjs";

  let { onnear, onopen, going = false }: { /** The way in is about to be pressed, or there is a moment to make it ready. */ onnear?: (hand: ReturnType<Home["hand"]>) => void; /** It has been, and the app is to come over this page. (Without it, it is a link.) */ onopen?: (parts: Home) => void; /** The app is there now, and this page is on its way out behind it. */ going?: boolean } = $props();
  let shell: HTMLElement, hand: ReturnType<Home["hand"]> = null;
  const near = () => onnear?.(hand);
  // (Whoever is here need not wait for the app once they press: it is fetched when there is time, unless they are saving data.)
  onMount(() => { if (!onnear || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return; const own = setTimeout(near, 2600); return () => clearTimeout(own); });
  function press(event: MouseEvent) {
    if (!onopen || !top || !name || !way || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onopen({ shell, name, button: way, header: shell.querySelector(".page-header"), hand: () => hand });
  }

  // The hero's reading: one real prediction from the recorded example below (src/hosted/data/
  // neighbor-example.json: Gemma 3 4B in the browser runtime, steered toward welcoming at 0.10,
  // token 22 of its reply). The five likeliest next tokens after "We'd love for you to feel", and
  // the one it wrote. The title's slot holds the written one, or whichever row is pointed at or
  // chosen. scripts/landing-models.test.mjs checks every number against the recording.
  type Next = { token: string; p: number; wrote?: true };
  const heroModel = "Gemma 3 4B";
  const heroSteering = "steered toward welcoming, 0.10";
  const heroContext = "We’d love for you to feel";
  const heroNext: Next[] = [
    { token: " more", p: 0.4544 },
    { token: " welcome", p: 0.2118 },
    { token: " at", p: 0.2046, wrote: true },
    { token: " settled", p: 0.0919 },
    { token: " like", p: 0.0357 },
  ];
  const percent = (p: number) => `${(p * 100).toFixed(1)}%`;
  const written = heroNext.find((next) => next.wrote)!;
  let chosen = $state.raw(written);
  let pointed = $state.raw<Next | null>(null);
  const shown = $derived(pointed ?? chosen);
  /** A row is pointed at by a pointer that moves, not by the page scrolled under one, and once it stands in its place. */
  function point(event: PointerEvent, next: Next): void {
    if ((event.movementX || event.movementY) && /^(?:none|0px)$/.test(getComputedStyle(event.currentTarget as HTMLElement).translate)) pointed = next;
  }
  function leave(event: FocusEvent) {
    const into = event.relatedTarget;
    if (!(into instanceof Node) || !(event.currentTarget as HTMLElement).contains(into)) pointed = null;
  }

  // The river of the first picture is laid along the words where they stand, once there is one.
  let Light = $state.raw<Component<Parameters<typeof HeroLight>[1]> | null>(null);
  let figure: HTMLElement, said: HTMLElement, across = $state(0), high = $state(0), typeset = $state(0), flows = $state(false);
  const WRITTEN = { written: true };
  const rows: HTMLElement[] = $state([]);
  const wide = $derived(across < 720 ? 62 : Math.min(124, 52 + across * 0.04));
  const laid = $derived.by(() => {
    void across; void high; void typeset;
    if (!across || !rows[0]) return null;
    const from = figure.getBoundingClientRect(), text = said.getBoundingClientRect(), narrow = across < 720;
    const level = text.bottom - from.top + (narrow ? 12 : 20) + wide / 2;
    return {
      from: [-90, level + (narrow ? 0 : 84)] as const, knot: [narrow ? 20 : text.right - from.left - 40, level] as const, wide, picked: shown.token, pointed: pointed !== null,
      words: rows.map((row, i) => { const box = row.getBoundingClientRect(); return { key: heroNext[i].token, p: heroNext[i].p, x: box.left - from.left - 12, y: box.top - from.top + box.height / 2 }; }),
    };
  });

  // The first picture: the name and the button over a sea of light, loaded after them. (../landing/Top.svelte)
  let Top = $state.raw<Component<Parameters<typeof NightTop>[1]> | null>(null), top = $state<HTMLElement | null>(null), name = $state<HTMLElement | null>(null), foot = $state<HTMLElement | null>(null), way = $state<HTMLElement | null>(null);

  // The prerendered page states the requirement; the probe only adds whether this browser meets it.
  let webGpu = $state<"unknown" | "available" | "unavailable">("unknown");

  async function probeWebGpu(): Promise<typeof webGpu> {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    if (typeof gpu?.requestAdapter !== "function") return "unavailable";
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Asks for an adapter only: no device, model, or runtime code is loaded here.
      const adapter = await Promise.race([
        gpu.requestAdapter(),
        new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), 3000); }),
      ]);
      return adapter === "timeout" ? "unknown" : adapter ? "available" : "unavailable";
    } catch {
      return "unavailable";
    } finally {
      clearTimeout(timer);
    }
  }

  // Mounting replaces the prerendered DOM, which drops the browser's jump to `#section`.
  let hashScrollY: number | null = null;
  function restoreHash() {
    let id = "";
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    const target = id ? document.getElementById(id) : null;
    if (!target) return;
    target.scrollIntoView({ block: "start", behavior: "instant" });
    if (target.hasAttribute("tabindex")) target.focus({ preventScroll: true });
    hashScrollY = window.scrollY;
  }

  async function demoReady() {
    // The recorded example changes the page height; jump again once it is in place,
    // unless the reader has already scrolled away from the target.
    if (hashScrollY === null) return;
    await tick();
    requestAnimationFrame(() => { if (hashScrollY !== null && Math.abs(window.scrollY - hashScrollY) < 4) restoreHash(); });
  }

  onMount(() => {
    document.title = siteTitle;
    let active = true;
    void probeWebGpu().then((result) => { if (active) webGpu = result; });
    requestAnimationFrame(restoreHash);
    void import("../landing/Top.svelte").then((module) => { if (active) Top = module.default; }).catch(() => { /* (As below.) */ });
    void import("../landing/HeroLight.svelte").then((module) => { if (active) Light = module.default; }).catch(() => { /* (The words stand without it.) */ });
    const set = () => { typeset += 1; };
    document.fonts?.addEventListener("loadingdone", set);
    return () => { active = false; document.fonts?.removeEventListener("loadingdone", set); };
  });

  const requirement = $derived(webGpu === "available" ? "This browser has it." : webGpu === "unavailable" ? "This browser doesn't have it yet." : "");

  const capabilities = [
    {
      title: "Read every token",
      body: "Press any word to see what else the model could have said there. Watch it settle on the word layer by layer and find the neurons and the earlier words that pushed for it.",
    },
    {
      title: "Steer what it writes",
      body: "Lean the model toward a trait or a word while it writes. You can also turn a single neuron up or silence it. The model's weights never change.",
    },
    {
      title: "Compare what changes",
      body: "Go another way from any word and compare the two replies. The Loom keeps every way a conversation has gone. Your work is saved in this browser.",
    },
  ];

  // Mirrors the verified runtime lock and the display names in browser-runtime/catalog.json.
  // `id` is the catalog variant the app's `?model=` parameter selects;
  // scripts/landing-models.test.mjs checks this list against browser-runtime/runtime-lock.json.
  // Download range (model plus required core pack) across browser-runtime/catalog.json's models.
  const storageRange = "0.1 to 2.6 GB";
  const modelGroups = [
    {
      id: "chat-models",
      title: "Chat models",
      description: "They answer questions and follow instructions.",
      models: [
        { name: "Gemma 3 270M", id: "gemma3-270m-instruct-f16", provider: "Google" },
        { name: "Gemma 3 1B", id: "gemma3-1b-instruct-q4f32_1", provider: "Google" },
        { name: "Gemma 3 4B", id: "gemma3-4b-instruct-q4f32_1", provider: "Google" },
        { name: "Qwen3 1.7B", id: "qwen3-1.7b-q4f32_1", provider: "Qwen" },
        { name: "Qwen3 4B", id: "qwen3-4b-q4f32_1", provider: "Qwen" },
      ],
    },
    {
      id: "base-models",
      title: "Base models",
      description: "They continue the text you write and aren't trained to chat.",
      models: [
        { name: "Sprout 1.1 Micro", id: "sprout-1.1-btga-bgdn-micro-q4f32_1", provider: "Standard Logits" },
        { name: "Sprout 1.1 Nano", id: "sprout-1.1-btga-bgdn-nano-q4f32_1", provider: "Standard Logits" },
        { name: "Sprout 1.1 Pico", id: "sprout-1.1-btga-bgdn-pico-q4f32_1", provider: "Standard Logits" },
        { name: "Gemma 3 1B Base", id: "gemma3-1b-pt-q4f32_1", provider: "Google" },
        { name: "Qwen3.5 2B Base", id: "qwen35-2b-base-q4f32_1", provider: "Qwen" },
        { name: "GPT-2 Base (124M)", id: "gpt2-base-f16", provider: "OpenAI" },
        { name: "Olmicro 275M Base", id: "olmicro-275m-base-f16", provider: "Ai2" },
        { name: "Olmicro 450M Base", id: "olmicro-450m-base-q4f32_1", provider: "Ai2" },
        { name: "Olmicro 810M Base", id: "olmicro-810m-base-q4f32_1", provider: "Ai2" },
        { name: "Olmicro 1.4B Base", id: "olmicro-1.4b-base-q4f32_1", provider: "Ai2" },
        { name: "Olmicro 2.7B Base", id: "olmicro-2.7b-base-q4f32_1", provider: "Ai2" },
        { name: "Pythia 70M Base", id: "pythia-70m-base-f16", provider: "EleutherAI" },
      ],
    },
  ];

  const requirements = [
    {
      title: "A browser with WebGPU",
      body: "Up-to-date Chrome, Edge, Brave or Arc. Safari from version 26. Firefox support is a preview.",
    },
    {
      title: "Storage",
      body: `A model takes ${storageRange}. Its neurons take up to 3.8 GB more and you can leave them out. Your browser keeps both, so they download once.`,
    },
    {
      title: "Memory",
      body: "About 4 GB for the smallest chat model. The 4B models can need 16 GB or more.",
    },
    {
      title: "Phones",
      body: "Phones run compact models as a preview. Use a computer for the larger models.",
    },
  ];

  const glossary = [
    { term: "Steering", definition: "A change to the model's internal activity while it writes. It pulls replies toward a trait or away from it." },
    { term: "Strength (α)", definition: "How hard steering pushes. 0 changes nothing. Negative values push the other way." },
    { term: "Neuron", definition: "One of the model's own units. It fires on some words and pushes for others. You can turn one up or silence it." },
    { term: "Attention neuron", definition: "Attention looks back at earlier words. Its neurons tell what a word looks for there and what it brings back. Where a model has none of its own, Drowse shows synthetic ones in gold." },
    { term: "R lens", definition: "It shows which words each layer is leaning toward before the model makes its final prediction." },
    { term: "S lens", definition: "It shows which words each layer looks like it has read. Trust it in the early layers and the R lens in the late ones." },
    { term: "Feature (SAE)", definition: "A pattern that a sparse autoencoder learned from the model's activity. Many match an idea a person would recognize." },
    { term: "Loom", definition: "Every way a conversation has gone. Branch from any word and compare the results." },
    { term: "Base model", definition: "A model trained only to continue text. It predicts what comes next and doesn't follow requests." },
  ];

  // Answers that hold a link are split around it.
  const faq: { question: string; answer: string[]; link?: { href: string; label: string } }[] = [
    { question: "Does anything leave my device?", answer: ["Your prompts, chats and saved work stay in this browser. Models and their neurons download from Hugging Face. Names for neurons come from Neuron Lens and some feature descriptions from Neuronpedia. Those requests never hold your text. The contact form sends only what you enter in it. ", "."], link: { href: "/privacy", label: "Read the privacy details" } },
    { question: "Why is the download large?", answer: [`A model is mostly its weights, which are hundreds of millions to billions of numbers. A model takes ${storageRange} and its neurons can take more than that again. Your browser keeps the files, so you only download them once.`] },
    { question: "Will it work on my phone?", answer: ["Phones with WebGPU can run the compact models as a preview, within the memory the browser allows. Use a computer for the larger ones."] },
    { question: "Is steering the same as fine-tuning?", answer: ["No. Fine-tuning trains the model further and changes its weights. Steering acts on the model's activity while it writes and leaves the weights alone. Set the strength to 0 and you have the unsteered model back."] },
    { question: "What's a base model?", answer: ["A model trained to continue text, before any chat or instruction tuning. Ask it something and it may continue your question instead of answering it. That makes it useful for studying raw next-token predictions."] },
    { question: "Can I use it in a class?", answer: ["Yes. Drowse is free and open source and needs only a browser. Each student downloads models to their own device, so check the storage and memory needs above first. Each model's license still applies."] },
    { question: "How do I cite it?", answer: ["Cite the Drowse version, the exact model checkpoint you used and the methods Drowse builds on. The ", " page lists them."], link: { href: "/credits", label: "Credits" } },
    { question: "How is this different from TransformerLens or Neuronpedia?", answer: ["TransformerLens is a Python library for writing interpretability code against a model's internals. Neuronpedia is a hosted platform for exploring and sharing published features. Drowse runs a model on your device and lets you read it, steer it and branch from any word without code or a server."] },
  ];
</script>

{#snippet glyph(id: string)}{@const { layers, each } = shapeOf(id)}{@const tall = 34 * Math.sqrt(each / MOST)}<svg class="glyph" viewBox="0 0 112 36" width="112" height="36" aria-hidden="true">{#each { length: layers } as _, i (i)}<rect x={1 + i * 3} y={18 - tall / 2} width="2" height={tall} rx="1" style:--i={i / (layers - 1)} />{/each}</svg>{/snippet}

<a class="skip-link" href="#main">Skip to content</a>
<div class="landing-shell" class:going bind:this={shell} use:tips>
  {#if !going}<Sheet />{/if}
  <SiteHeader current="home" />

  <main id="main" tabindex="-1">
    <section class="hero" bind:this={top} aria-labelledby="hero-title">
      {#if Top && top && name && foot && way}<Top host={top} {name} base={foot} button={way} onhand={(own) => { hand = own; }} />{/if}
      <h1 id="hero-title"><!-- svelte-ignore a11y_no_static_element_interactions --><!-- svelte-ignore a11y_click_events_have_key_events --><span class="page-brand" bind:this={name} translate="no" onclick={knock} onpointerup={knock}>drowse</span><i bind:this={foot} aria-hidden="true"></i></h1>
      <a class="primary-action" href={withBase("/app")} bind:this={way} onclick={press} onpointerenter={near} onpointerdown={near} onfocus={near}>Open drowse</a>
    </section>

    <section class="example" aria-labelledby="example-title">
      <div class="section-intro">
        <h2 id="example-title" use:comes={WRITTEN}>See inside your model.</h2>
        <p class="section-description" use:comes>Run a language model on your device. See what it expected at every word and how its replies change when you change what happens inside it. <a href={withBase("/compare/")}>Try a blind comparison <span aria-hidden="true">→</span></a></p>
      </div>
      <figure class="reading" aria-labelledby="reading-title" bind:this={figure} bind:clientWidth={across} bind:clientHeight={high}>
        {#if Light && laid}<Light {...laid} {flows} />{/if}
        <div class="sentence" use:comes={{ then: () => { flows = true; } }}>
          <p class="from" id="reading-title"><span>{heroModel}</span><span>{heroSteering}</span></p>
          <p class="said" bind:this={said}>{heroContext} <span class="slot" aria-live="polite" use:sheet.says={shown.token.trim()}>{written.token.trim()}</span></p>
        </div>
        <div class="next" role="group" aria-label={`What ${heroModel} expected after “${heroContext}”. Choose one to put it in the sentence.`} onpointerleave={() => (pointed = null)} onfocusout={leave}>
          {#each heroNext as next, i (next.token)}
            <button type="button" class="row" use:comes={{ after: 420 + 70 * i }} bind:this={rows[i]} aria-pressed={next === chosen} class:on={next === shown} style:--p={next.p} style:--size={Math.sqrt(next.p / heroNext[0].p)} onclick={() => (chosen = next)} onpointermove={(event) => point(event, next)} onfocus={() => (pointed = next)}>
              <span class="word">{next.token.trim()}</span>
              <span class="pct">{percent(next.p)}{next.wrote ? " · it wrote this" : ""}</span>
            </button>
          {/each}
        </div>
      </figure>
    </section>

    <div class="who">
      <p class="audience" use:comes>For research, for teaching and for anyone curious about how language models work.</p>
      <p class="trust-line" use:comes>Open source. The model runs on your device and your work stays there. <a href={withBase("/privacy")}>What leaves your device <span aria-hidden="true">→</span></a></p>
    </div>

    <section class="capabilities" id="what-you-can-do" aria-labelledby="capabilities-title">
      <div class="section-intro">
        <h2 id="capabilities-title" use:comes={WRITTEN}>Test what shapes a reply.</h2>
        <p class="section-description" use:comes>Ask a question. Change something inside the model and ask again. All of it happens in your browser, so there is no notebook or server to set up.</p>
      </div>
      <ol>
        {#each capabilities as capability, i (capability.title)}
          <li>
            <div class="told"><h3 use:comes={WRITTEN}>{capability.title}</h3><p use:comes>{capability.body}</p></div>
            {#if i === 0}<Later early={1500} load={() => import("../sample/Sample.svelte")} props={{ technical: view.mode === "technical" }} high="var(--{view.mode === 'technical' ? 'grid' : 'sample'})" />
            {:else if i === 1}<div class="demo-panel" use:comes><CapabilityDemo onready={demoReady} /></div>
            {:else}<Later early={3200} load={() => import("../landing/Ways.svelte")} props={{}} high="var(--ways)" />{/if}
          </li>
        {/each}
      </ol>
    </section>

    <section class="models" id="models" aria-labelledby="models-title">
      <div class="section-intro">
        <h2 id="models-title" use:comes={WRITTEN}>Choose a model.</h2>
        <p class="section-description" use:comes>Use a chat model for conversation or a base model for text completion. Drowse checks what your device can run when you open the app.</p>
      </div>
      <div class="model-groups">
        {#each modelGroups as group (group.id)}
          <section class="model-group" class:wide={group.models.length > 6} aria-labelledby={`${group.id}-title`}>
            <h3 id={`${group.id}-title`} use:comes>{group.title}</h3>
            <p use:comes>{group.description}</p>
            <ul class="model-list" style:--rows={Math.ceil(group.models.length / 2)}>
              {#each group.models as model (model.id)}
                <li use:comes>
                  <a class="model-row" href={withBase(`/app?choose=1&model=${encodeURIComponent(model.id)}`)} data-model={model.id}>
                    {@render glyph(model.id)}
                    <span class="model-copy"><strong>{model.name}</strong><span>{model.provider}</span></span>
                    <Icon name="right" />
                  </a>
                </li>
              {/each}
            </ul>
          </section>
        {/each}
      </div>
      <p class="model-note" use:comes>Gemma 3 270M and Olmicro 275M keep 16-bit weights where the larger models use 4-bit. Each download is nearly the size of Gemma 3 1B's.</p>
    </section>

    <section class="guide" id="requirements" aria-labelledby="requirements-title">
      <h2 id="requirements-title" use:comes={WRITTEN}>What you need.</h2>
      <ul class="facts">
        {#each requirements as item (item.title)}
          <li use:comes>
            <h3>{item.title}</h3>
            <p>{item.body}{#if item === requirements[0]}{" "}<span class="requirement" data-webgpu={webGpu}>{requirement}</span>{/if}</p>
          </li>
        {/each}
      </ul>
    </section>

    <section class="guide" id="glossary" aria-labelledby="glossary-title">
      <div class="section-intro">
        <h2 id="glossary-title" use:comes={WRITTEN}>Words you'll see.</h2>
        <p class="section-description" use:comes>Standard Logits shows in pictures what they stand for and how a model works. <a href={`${STANDARD_LOGITS}/topics`} target="_blank" rel="noopener">Learn more <span aria-hidden="true">↗</span></a></p>
      </div>
      <dl class="words">
        {#each glossary as entry (entry.term)}
          <div use:comes>
            <dt>{entry.term}</dt>
            <dd>{entry.definition}</dd>
          </div>
        {/each}
      </dl>
    </section>

    <section class="guide" id="faq" aria-labelledby="faq-title">
      <h2 id="faq-title" use:comes={WRITTEN}>Common questions.</h2>
      <!-- Native details, so the answers open without script and for find-in-page. -->
      <div class="faq">
        {#each faq as item (item.question)}
          <details use:comes>
            <summary>{item.question}<Icon name="down" /></summary>
            <p>{#if item.link}{item.answer[0]}<a href={withBase(item.link.href)}>{item.link.label}</a>{item.answer[1]}{:else}{item.answer[0]}{/if}</p>
          </details>
        {/each}
      </div>
    </section>

    <section class="closing" aria-label="Open the app">
      <Later early={4600} waits load={() => import("../landing/Rest.svelte")} props={{}} />
      <div class="closing-action" use:comes>
        <a class="primary-action" href={withBase("/app")}>Open drowse</a>
        <p>You choose a model inside.</p>
      </div>
    </section>
  </main>

  <PageFooter current="home" />
</div>

<style>
  /* The homepage: words on paper, and under them one river. It comes in under a sentence and parts among the words that
     could follow it; further down it is a reply's layers, a reply's ways, and at the end the model as it lies at rest. */
  .skip-link { position: fixed; z-index: 60; top: var(--s2); inset-inline-start: var(--s2); padding: var(--s2) var(--s4); border-radius: var(--r-pill); background: var(--ink); color: var(--paper); font: var(--type-control); translate: 0 calc(-100% - var(--s4)); transition: translate var(--fast) var(--ease); }
  .skip-link:focus { translate: 0 0; }
  .landing-shell { position: relative; display: flex; flex-direction: column; min-height: 100svh; overflow-x: clip; }
  @media screen { .landing-shell :global(.to-come) { opacity: 0; } }
  /* (The page is at its top then. A fixed layer would end at Safari's address bar, and the sea goes on under that.) */
  .going { position: absolute; inset: 0 0 auto; height: calc(100lvh + var(--down, 0px)); overflow: clip; pointer-events: none; }
  .going main > :not(.hero), .going > :global(footer) { visibility: hidden; }
  main { --in: max(var(--gutter), calc((100vw - var(--page)) / 2 + var(--gutter))); flex: 1; display: grid; grid-template-columns: minmax(0, 1fr); gap: clamp(88px, 13vh, 168px); }
  main:focus { outline: none; }
  main > :not(.hero, .example, .closing), .example .section-intro { padding-inline: var(--in); }
  .requirement { color: var(--ink); }
  a { transition: color var(--fast) var(--ease), background-color var(--fast) var(--ease), scale var(--fast) var(--ease), text-decoration-color var(--fast) var(--ease); }
  h1 { margin: 0; color: var(--ink); }
  h2 { color: var(--ink); font: 600 clamp(34px, 4.4vw, 68px)/1.04 var(--display); letter-spacing: -0.025em; text-wrap: balance; }
  h3, dt { color: var(--ink); font: 600 18px/26px var(--display); letter-spacing: -0.005em; }

  /* The name over the sea. (The picture goes up behind the header, and on under the fold until it has gone out.) */
  .hero { --under: 16svh; --over: 72px; position: relative; display: grid; justify-items: center; align-content: start; box-sizing: border-box; height: 100svh; margin-top: calc(-1 * var(--over)); padding-top: var(--over); }
  .hero h1 { position: relative; z-index: 1; margin-top: calc(var(--home-name-top) - var(--over)); font: 600 var(--home-name-size)/1 var(--display); letter-spacing: -0.03em; }
  /* (With the water's light on the foot of its letters.) */
  .hero h1 span { background: linear-gradient(var(--ink) 45%, color-mix(in oklab, var(--ink) 86%, var(--late))) text; -webkit-text-fill-color: transparent; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
  .hero h1 i { display: inline-block; width: 0; height: 0; }
  .hero .primary-action { position: relative; z-index: 1; margin-top: clamp(14px, 3.4svh, 40px); }
  .primary-action { display: inline-flex; align-items: center; height: 52px; padding: 0 28px; border-radius: 26px; background: var(--ink); color: var(--paper); font: 600 17px/24px var(--text); white-space: nowrap; transition: none; }

  .reading { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 0.44fr); align-items: stretch; justify-self: stretch; box-sizing: border-box; min-height: clamp(340px, 46vh, 560px); margin: 0; padding-inline: var(--in); text-align: start; }
  .sentence { position: relative; z-index: 1; align-self: center; justify-self: start; padding-bottom: 6vh; }
  .from { display: flex; flex-wrap: wrap; gap: 0 12px; margin-bottom: 6px; color: var(--ink3); font: var(--type-small); }
  .from span:first-child { color: var(--ink2); }
  .said { width: fit-content; margin: 0; color: var(--ink); font: 500 clamp(22px, 2.3vw, 36px)/1.3 var(--display); letter-spacing: -0.012em; white-space: nowrap; }
  /* The word it has now: whichever is looked at below. */
  .slot { display: inline-block; min-width: 4.4em; color: var(--tint); }
  .next { position: relative; z-index: 1; display: flex; flex-direction: column; min-width: 0; padding-top: 22px; }
  .row { display: flex; flex: calc(0.13 + var(--p)) 1 0; align-items: center; min-height: 44px; gap: 14px; padding: 0; border: 0; background: none; color: var(--ink2); text-align: start; cursor: pointer; transition: color var(--glide) var(--ease); }
  .word { font: 600 calc(clamp(19px, 1.5vw, 24px) + var(--size) * clamp(12px, 3.1vw, 50px))/1.04 var(--display); letter-spacing: -0.02em; transition: translate var(--glide) var(--ease); }
  .pct { padding-top: 0.5em; color: var(--ink3); font: 500 14.5px/20px var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .on { color: var(--ink); }

  main > .who { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px 48px; margin-top: clamp(-96px, -8vh, -40px); }
  .audience, .trust-line { max-width: 34em; color: var(--ink2); font: 500 17px/26px var(--text); text-wrap: balance; }
  .trust-line a, .faq a, .section-description a { white-space: nowrap; color: var(--ink); text-decoration: underline; text-decoration-color: var(--wash2); text-decoration-thickness: 2px; text-underline-offset: 4px; }

  .section-intro { display: grid; gap: 16px; max-width: 820px; }
  .example .section-intro { box-sizing: border-box; max-width: calc(820px + 2 * var(--in)); }
  .section-description { max-width: 38em; color: var(--ink2); font: 500 clamp(17px, 1.3vw, 20px)/1.5 var(--text); text-wrap: pretty; }
  .example { position: relative; z-index: 1; margin-top: clamp(16px, 5svh, 64px); }
  .example, .capabilities, .models, .guide { display: grid; grid-template-columns: minmax(0, 1fr); gap: clamp(28px, 4.4vh, 56px); }
  .capabilities ol { display: grid; grid-template-columns: minmax(0, 1fr); gap: clamp(72px, 11vh, 136px); }
  .capabilities li { display: grid; grid-template-columns: minmax(0, 1fr); gap: clamp(28px, 4vh, 48px); }
  .told { display: grid; grid-template-columns: minmax(0, 0.86fr) minmax(0, 1fr); gap: 8px clamp(32px, 6vw, 88px); align-items: baseline; }
  .told h3 { font: 600 clamp(24px, 2.3vw, 34px)/1.2 var(--display); letter-spacing: -0.015em; }
  .told p { max-width: 40em; color: var(--ink2); font: 500 17px/27px var(--text); text-wrap: pretty; }

  .model-groups { --between: clamp(28px, 3.4vw, 64px); display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 40px var(--between); }
  .model-group { display: grid; align-content: start; gap: 4px; }
  .model-group > p { color: var(--ink2); font: 500 16px/24px var(--text); }
  .model-group.wide { grid-column: span 2; }
  .model-list { display: grid; gap: 2px calc(var(--between) - 32px); margin: 12px -16px 0; }
  .wide .model-list { grid-template: repeat(var(--rows), auto) / repeat(2, minmax(0, 1fr)); grid-auto-flow: column; }
  .model-row { display: grid; grid-template-columns: 112px minmax(0, 1fr) auto; align-items: center; gap: 24px; min-height: 68px; padding: 6px 16px; border-radius: 18px; color: var(--ink); }
  .model-row > :global(svg:last-child) { color: var(--ink3); transition: translate var(--glide) var(--ease); }
  .glyph rect { fill: color-mix(in oklch, var(--deep), var(--late) calc(var(--i) * 100%)); }
  .model-copy { display: grid; min-width: 0; }
  .model-copy strong { font: 600 18px/25px var(--display); }
  .model-copy span { color: var(--ink2); font: 500 14.5px/20px var(--text); }
  .model-note { max-width: 44em; color: var(--ink3); font: var(--type-small); text-wrap: pretty; }

  .facts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 28px clamp(20px, 3vw, 44px); }
  .facts p, dd { margin: 4px 0 0; color: var(--ink2); font: 500 16px/25px var(--text); text-wrap: pretty; }
  .words { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 32px clamp(32px, 6vw, 88px); margin: 0; }

  .faq { display: grid; gap: 2px; max-width: 900px; margin-inline: -18px; }
  details { border-radius: 18px; interpolate-size: allow-keywords; transition: background-color var(--glide) var(--ease); }
  details[open] { background: var(--wash); }
  summary { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 60px; padding: 10px 18px; box-sizing: border-box; border-radius: 18px; color: var(--ink); font: 600 18px/26px var(--display); list-style: none; cursor: pointer; }
  summary::-webkit-details-marker { display: none; }
  summary > :global(svg) { flex: none; color: var(--ink3); transition: rotate var(--glide) var(--ease); }
  details[open] summary > :global(svg) { rotate: 180deg; }
  details::details-content { block-size: 0; overflow: hidden; opacity: 0; transition: block-size var(--glide) var(--ease), opacity var(--glide) var(--ease), content-visibility var(--glide) allow-discrete; }
  details[open]::details-content { block-size: auto; opacity: 1; }
  details p { max-width: 44em; padding: 0 18px 20px; color: var(--ink2); font: 500 16.5px/26px var(--text); text-wrap: pretty; }

  .closing { position: relative; display: grid; place-items: center; min-height: clamp(460px, 74vh, 760px); }
  .closing > :global(div:first-child:not(.closing-action)) { position: absolute; inset: 120px 0 0; }
  .closing-action { position: relative; z-index: 1; align-self: start; display: grid; justify-items: center; gap: 12px; }
  .closing-action p { color: var(--ink2); font: 500 16px/24px var(--text); }

  @media (hover: hover) {
    .trust-line a:hover, .faq a:hover, .section-description a:hover { text-decoration-color: var(--ink3); }
    .primary-action:hover { background: color-mix(in oklab, var(--ink) 86%, var(--paper)); }
    .model-row:hover, summary:hover { background: var(--wash); }
    .model-row:hover > :global(svg:last-child) { translate: 4px 0; }
    .row:hover .word { translate: 5px 0; }
  }
  @media (max-width: 1000px) { .facts { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  /* Too narrow for three: the chat models over the base ones, each in two. */
  @media (max-width: 1100px) {
    .model-groups { grid-template-columns: minmax(0, 1fr); }
    .model-group.wide { grid-column: auto; }
    .model-list { grid-template: repeat(var(--rows), auto) / repeat(2, minmax(0, 1fr)); grid-auto-flow: column; }
  }

  /* The room kept for the example (in Simple, in Technical) and for the ways: how tall each is at that width. */
  .capabilities { --sample: 916px; --grid: 1334px; --ways: 1047px; }
  @media (min-width: 358px) { .capabilities { --ways: 879px; } }
  @media (min-width: 376px) { .capabilities { --sample: 888px; --grid: 1288px; } }
  @media (min-width: 408px) { .capabilities { --ways: 831px; } }
  @media (min-width: 436px) { .capabilities { --sample: 863px; --grid: 1245px; } }
  @media (min-width: 560px) { .capabilities { --sample: 835px; --grid: 1217px; --ways: 687px; } }
  @media (min-width: 884px) { .capabilities { --sample: 657px; --grid: 1018px; --ways: 639px; } }
  @media (min-width: 936px) { .capabilities { --ways: 591px; } }
  @media (min-width: 964px) { .capabilities { --ways: 742px; } }
  @media (max-width: 900px) {
    .told, .words { grid-template-columns: minmax(0, 1fr); }
  }
  @media (max-width: 720px) {
    main { gap: 88px; }
    .hero { --over: 64px; }
    .reading { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); min-height: 380px; margin-top: 28px; }
    .sentence { padding-bottom: 0; }
    .next { margin: 34px 0 0 46%; }
    .row { min-height: 44px; }
    main > .who { margin-top: -40px; }
    .model-row { grid-template-columns: 92px minmax(0, 1fr) auto; gap: 16px; }
    .glyph { width: 92px; }
    .model-list, .wide .model-list { grid-template: none / minmax(0, 1fr); grid-auto-flow: row; }
  }
  @media (max-width: 480px) { .facts { grid-template-columns: minmax(0, 1fr); gap: 22px; } }
  /* A phone on its side: the name steps up, so there is a sea to look at. */
  @media (max-height: 520px) {
    .hero { --under: 34svh; }
    .hero .primary-action { margin-top: 6px; }
  }
  @media (forced-colors: active) { .primary-action { border: 1px solid ButtonText; } .row[aria-pressed="true"] { outline: 1px solid Highlight; } }
</style>
