<script lang="ts">
  import { withBase } from "../basePath";
  import { onMount, tick, untrack } from "svelte";
  import { fade } from "svelte/transition";
  import { theme } from "../../lib/theme";
  import { ThemeButton, hideTip, showTip, tips } from "@stdlogits/logprob";
  import { WITHIN, counts, go } from "../ui/passage";
  import About from "./About.svelte";
  import Exchange from "./Exchange.svelte";
  import Loom from "./Loom.svelte";
  import Reading from "./Reading.svelte";
  import { FIRED, bloom, fired } from "./bloom.svelte";
  import { chosen } from "./chosen.svelte";
  import { holds, selected } from "./copy";
  import { director, still, yields } from "./director.svelte";
  import { fifths, tabIcon } from "./favicon";
  import { Glide } from "./glide";
  import { blowing, breeze, palesUnder, regroup, reread, rewrite, sentOff, tops, turned } from "./gust";
  import { grind } from "./ink";
  import { dyed } from "./kinds";
  import { beside, compact, lying, pair, upright } from "./layout";
  import { moonNow } from "./moon";
  import { BLOSSOMS, curled, gloss, named, neuron, neurons, word } from "./neurons";
  import Ribbons from "./Ribbons.svelte";
  import Settings from "./Settings.svelte";
  import Share from "./Share.svelte";
  import { isChinese, own } from "./script";
  import { forget, spin } from "./silk";
  import { numbered, spelled } from "./mind/letters";
  import { sentences, talk, type Start, type Turn } from "./talk.svelte";
  import { tint } from "./tint";
  import { daughter } from "./mind/client.svelte";
  import { tongue } from "./tongue.svelte";
  import type { Seat } from "./tree";
  import { view } from "./view.svelte";
  import { wish } from "./wish.svelte";
  import "./daughter.css";

  const OPENINGS = [["夢裏有我嗎？", "Am I in your dream?"], ["今夜的月是誰的？", "Whose moon is it tonight?"], ["你還記得我嗎？", "Do you still remember me?"]] as const;
  /** (With nothing put to it, it begins a poem of its own.) */
  const ITSELF = ["你先說吧", "You go first"] as const;

  let root: HTMLElement, words: HTMLElement, mark: HTMLElement, tools: HTMLElement, corner: HTMLElement, spot: HTMLElement, composer: HTMLElement, gauge: HTMLElement;
  let roll = $state<HTMLElement>()!;
  let field: HTMLTextAreaElement;
  let hearing = $state<HTMLElement>(), copied: HTMLElement;
  let text = $state("");
  /** How many lines of the field what is written in it takes, up to the four that are shown at once. */
  let lines = $state(1);
  const LINE = 28, FIELD = 56, PAD = 14;
  /** The loom is up, or still coming down; and it has only just been put away. */
  let woven = $state(false), landed = $state(false);
  /** The browser has a strip of its own beside the page. */
  let edged = $state(false);
  /** From which exchange on the wind has taken everything. */
  const gone = $derived(!view.gone ? -1 : view.gone.turn === null ? 0 : talk.turns.findIndex(({ you }) => you.id === view.gone!.turn) + 1);
  /** Something has been said; and the first words are off the page, for that or for the loom. */
  const turns = $derived(talk.turns), talking = $derived(turns.length > 0), away = $derived(talking || woven);

  // --- the field ----------------------------------------------------------------------------------------------------
  /** Where the characters of the line that has just been sent were, for the sheet to bring them from. */
  let from_ = $state.raw<Start | null>(null);
  /** It reads Chinese: English is put into its characters for it, while it is being written. */
  const wrote = $derived(text.trim()), mine = $derived(own(text)), foreign = $derived(wrote !== "" && !isChinese(wrote));
  let sending = $state(false);
  let put = $state.raw<{ of: string; line: string; reads: string | null }>({ of: "", line: "", reads: null });
  const line = $derived(foreign ? put.line : mine.line), settled = $derived(!foreign || put.of === wrote);
  const translate = async (of: string) => { const { text: said, reads } = await tongue.chinese(of); if (text.trim() === of) put = { of, line: own(said).line, reads }; };
  /** While one is being translated the next waits, and what has been written over by then is left out. */
  let under: Promise<void> | null = null;
  const hear = async (of: string) => { while (under) await under; if (text.trim() !== of) return; under = translate(of).catch(() => {}); await under; under = null; };
  $effect(() => {
    const of = wrote;
    void tongue.ears;
    if (!foreign) { untrack(() => { if (put.of) put = { of: "", line: "", reads: null }; }); return; }
    // (At the end of a word, or when the hand rests.)
    const wait = setTimeout(() => void hear(of), /[\s,.?!]$/.test(text) ? 40 : 240);
    return () => clearTimeout(wait);
  });
  /** What stands over the field: the line as it will read it, wherever that isn't what was typed. */
  const heard = $derived(foreign ? line : wrote && mine.line !== wrote ? mine.line : "");
  /** What that comes to in English again, once the hand has rested. While more is being written it stays there, pale. */
  let told = $state(""), rests = $state(false);
  $effect(() => {
    if (!foreign) told = "";
    if (!foreign || !settled) return;
    const { reads } = put, wait = setTimeout(() => { told = reads ?? ""; rests = true; }, 480);
    return () => { clearTimeout(wait); rests = false; };
  });
  let sent = false;
  $effect.pre(() => {
    void heard; void told;
    const card = untrack(() => hearing);
    if (card && !sent) void tick().then(reread(card, untrack(() => away)));
  });
  /** How much higher than a field of one line it stands with what is over it. The verse written last moves up for that. */
  let stack = $state(0), deep = $state(0);
  $effect(() => {
    const card = hearing, watch = new ResizeObserver(() => { deep = card!.offsetHeight + 4; });
    if (card) watch.observe(card); else deep = 0;
    return () => watch.disconnect();
  });
  // (In the frame after, for the sheets are watched too.)
  $effect(() => { const all = (lines - 1) * LINE + deep, wait = requestAnimationFrame(() => { stack = all; }); return () => cancelAnimationFrame(wait); });
  $effect(() => { void stack; void tick().then(() => { if (talking && atHome && !view.loom) follow(); }); });
  /** Its characters, each with the marks that follow it. */
  const held = (line: string) => [...line.matchAll(/.[。，？！]*/gu)].map(({ 0: letters, index }) => ({ at: index, letters: [...letters] }));

  // As it is written the tree listens: the flowers stir that fire for what is new in it.
  $effect(() => { const of = settled && director.resting && !view.loom ? line : ""; untrack(() => void bloom.hear(numbered(of)).then((act) => { if (act) director.hear(act); })); });

  /** Where the line stands that is being said another way. */
  const undone = $derived(view.redo === null ? -1 : turns.findIndex(({ you }) => you.id === view.redo));
  function change({ you }: Turn) {
    hideTip();
    chosen.close();
    wish.close();
    view.more = null;
    director.finish();
    view.redo = you.id;
    text = you.said ?? spelled(you.ids);
    void tick().then(() => { field.focus(); field.setSelectionRange(text.length, text.length); });
  }
  const keep = () => { view.redo = null; text = ""; };
  $effect(() => { if (view.redo !== null && (undone < 0 || view.loom)) untrack(keep); });

  let high = $state(0);
  /** (`by`: what was pressed for it, which it sets out from.) */
  async function send(spoken: string, said?: string, reads?: string | null, by?: HTMLElement) {
    director.finish();
    const at = by?.getBoundingClientRect(), field_ = field.getBoundingClientRect(), box = at ? { left: at.left + 15, top: at.top + at.height / 2 - 14 } : field_, up = hearing ? [...hearing.querySelectorAll(".zi")].map((letter) => ({ at: letter.getBoundingClientRect(), size: parseFloat(getComputedStyle(letter).fontSize) })) : [];
    from_ = { letters: up.length ? up.map(({ at: { left, top, width, height }, size }) => ({ x: left + width / 2, y: top + height / 2, size })) : [...spoken].map((_, i) => ({ x: box.left + 10 + i * 19, y: box.top + 14, size: 19 })), line: said ? { x: box.left, y: box.top + 14, size: 19 } : null };
    if (hearing) sentOff(hearing);
    const instead = view.redo, were = tops(), old = undone < 0 ? [] : ([...roll.children].slice(undone) as HTMLElement[]);
    breeze(old.flatMap((one, n) => { const sheet = one.querySelector<HTMLElement>(".sheet"); return sheet ? [{ sheet, from: -1, turn: turns[undone + n].you.id }] : []; }), 0, true);
    for (const one of old) palesUnder(one);
    // (What comes in the place of one has its height until it is known how high it is itself.)
    high = old.length && !upright() ? old[0].offsetHeight : 0;
    view.redo = null;
    sent = true;
    text = "";
    hideTip();
    chosen.close();
    view.more = null;
    director.gust();
    const { place } = view;
    view.place = null;
    void talk.say(spoken, said, reads, instead !== null ? { instead } : view.loom && place ? { knot: place.knot, at: place.at ?? Infinity } : null);
    await tick();
    sent = false;
    // (What is above makes room for it; or comes down, once the wind has passed.)
    regroup(were, old.length ? 620 : 0);
    follow();
  }
  /** Whether a keyboard is on the screen, and whether what is seen over it is all of the page. (Where that is the first page, or the loom, or
   * hardly anything, the browser is left to scroll.) It goes before anything is written, for that is written where it was. */
  let board = $state(false), keyed = $state(false), lowered = () => {};
  const lower = () => { (document.activeElement as HTMLElement | null)?.blur(); return board ? new Promise<void>((done) => { lowered = done; setTimeout(done, 700); }) : Promise.resolve(); };
  async function submit(event?: Event) {
    event?.preventDefault();
    if (!wrote) { if (director.playing) director.hurry(); return; }
    const said = wrote, { ears } = tongue;
    if (board) await lower();
    if (foreign) { sending = true; await tongue.attend(); sending = false; }
    if (!settled || tongue.ears !== ears) try { await translate(said); } catch { return; }
    if (line && wrote === said) void send(line, foreign ? said : undefined, foreign ? put.reads : null);
  }
  function typed(event: KeyboardEvent) {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) submit(event);
    // (As in a terminal, or a chat: up, to the line that was sent last.)
    else if (event.key === "ArrowUp" && !text && talking && !view.loom) { event.preventDefault(); change(turns.at(-1)!); }
  }

  /** Where the conversation is seen from: its foot, unless the newest answer begins above what can be seen from there. (It is read
   * before what stands under it.) The line it answers may go up out of sight for the answer to be seen whole; where it couldn't be,
   * that line is seen too. Where only the end of the answer is new, that end is what is seen whole. */
  function home_() {
    const { parentElement, lastElementChild: newest } = roll, seen = parentElement!, most = seen.scrollHeight - seen.clientHeight;
    if (!newest || keyed) return most;
    // (Its foot is where it is with nothing over the field.)
    const style = getComputedStyle(roll), foot = most - parseFloat(style.paddingBottom) + parseFloat(style.getPropertyValue("--rest"));
    const its = turns.at(-1)?.its ?? [], { fresh: written } = talk, since = written && !written.quick && its.at(-1)?.id === written.knot ? its.slice(0, -1).reduce((sum, { ids }) => sum + ids.length, 0) : 0;
    const under = parseFloat(style.paddingTop), answer = newest.querySelector<HTMLElement>(".across > .its"), whole = (newest as HTMLElement).offsetTop - under, own = answer ? within(answer, seen) - under : whole, top = foot > own ? whole : own, one = since ? newest.querySelector<HTMLElement>(`.its [data-i="${since}"]`) : null;
    // (On a sheet in Chinese it is the columns that go on, and all of them are in view.)
    const down = one?.closest(".across") ? within(one.closest<HTMLElement>(".line")!, seen) - under : 0;
    const at = Math.min(foot, Math.max(top, down)), last = newest.querySelector<HTMLElement>(".foot"), ends = last ? within(last, seen) + last.offsetHeight : 0, floor = seen.clientHeight - FIELD - (compact() ? 12 : 28);
    // (For a few px more what one could say back is clear of the field too.)
    const row = newest.querySelector<HTMLElement>(".replies"), clear = row ? Math.min(most, within(row, seen) + row.offsetHeight + 12 - floor) : 0;
    if (!stack && clear > at && clear - at < 20) return clear;
    // (Nor is what can be done with it left under the field, if all of the answer can still be seen, or all but its first line.)
    const shows = Math.min(most, ends + 14 - floor);
    if (!stack && !since && shows > at && shows <= own + 64) return shows;
    // (Where all of it was in view, all of it stays in view over what is being written.)
    return stack && ends - at <= floor ? Math.max(at, Math.min(most, ends + 14 - (floor - stack))) : at;
  }
  /** How far down something lies in what it is in, wherever it may be on its way from. */
  function within(at: HTMLElement, all: Element) { let down = 0; for (let one: HTMLElement | null = at; one && one !== all; one = one.offsetParent as HTMLElement | null) down += one.offsetTop; return down; }
  /** The newest sheet comes up into view. The page is drawn up as a scroll is: it begins gently and comes to rest, and may be sent
   * elsewhere on its way. */
  function follow() {
    const seen = roll.parentElement!, to = home_(), wind = still() ? 0 : blowing();
    atHome = true;
    // (Not while the wind still holds up what is on it.)
    clearTimeout(later);
    if (wind) { goes = performance.now() + wind + 40; later = window.setTimeout(follow, wind); return; }
    // (Where the window has got another size, it is there at once.)
    if (still() || "resized" in document.documentElement.dataset) { halt(); seen.scrollTop = to; return; }
    ends = to;
    if (rolls) return;
    if (Math.abs(to - seen.scrollTop) < 1) return;
    let at = seen.scrollTop, speed = 0, before = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - before) / 1000), off = at - ends, pull = speed + 6.4 * off, less = Math.exp(-6.4 * dt);
      before = now;
      at = ends + (off + pull * dt) * less;
      speed = (speed - 6.4 * pull * dt) * less;
      const there = Math.abs(at - ends) < 0.4 && Math.abs(speed) < 6;
      seen.scrollTop = there ? ends : at;
      rolls = there ? 0 : requestAnimationFrame(step);
    };
    rolls = requestAnimationFrame(step);
  }
  /** Where it is on its way to; and it stops at a hand. */
  let rolls = 0, ends = 0, later = 0;
  function halt() { cancelAnimationFrame(rolls); rolls = 0; }
  /** It is seen from there, and stays so as more is written, until the visitor scrolls away. (`goes`: until when that is by itself.) */
  let atHome = true, goes = 0;
  function scrolled(event: Event) { if (rolls || performance.now() < goes) return; const away = Math.abs(home_() - (event.currentTarget as HTMLElement).scrollTop); if (away < 24) atHome = true; else if (away > 60) atHome = false; }

  /** Set the field where it belongs: among the first words, or at the foot of the conversation. (`along`: with the page's words, which
   * move over for what is opened beside them, or back.) */
  let placed = false;
  /** The field is too narrow for all it would say. */
  let brief = $state(false);
  function place(glide: boolean, along = false) {
    if (!composer) return;
    const page = root.getBoundingClientRect(), old = composer.getBoundingClientRect(), shift = aside && !compact() ? moved : 0;
    let to: { x: number; y: number; w: number };
    if (view.loom) { const left = page.width - (aside ? beside(page.width) : 0), w = Math.min(left - (compact() && !upright() ? 124 : 32), 560); to = { x: (left - w) / 2, y: page.height - FIELD - (compact() ? 12 : 28), w }; }
    else if (talking) { const { w } = room(); to = { x: (page.width - w) / 2 - shift, y: page.height - FIELD - (compact() ? 12 : 28), w }; }
    else to = { x: words.offsetLeft + spot.offsetLeft - shift, y: words.offsetTop + spot.offsetTop, w: spot.offsetWidth };
    composer.style.setProperty("--x", `${to.x}px`);
    composer.style.setProperty("--y", `${to.y}px`);
    composer.style.setProperty("--w", `${to.w}px`);
    brief = to.w < 350;
    if (glide && placed && !still()) composer.animate({ translate: [`${old.left - page.left}px ${old.top - page.top}px`, `${to.x}px ${to.y}px`], width: [`${old.width}px`, `${to.w}px`] }, along ? { duration: 700, easing: "cubic-bezier(.4, 0, .15, 1)" } : { duration: 1150, easing: "cubic-bezier(.5, 0, .15, 1)" });
    placed = true;
  }
  let was_ = "";
  $effect(() => { const now = `${talking} ${view.loom}`; void aside; untrack(() => { place(true, now === was_); was_ = now; }); });
  /** How much of the page is there for what is written; and how far that moves over for what is opened beside it. */
  let moved = 0;
  const room = () => { const { paddingLeft, paddingRight } = getComputedStyle(roll); return { w: Math.min(640, roll.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)) }; };

  // --- the sheets ---------------------------------------------------------------------------------------------------
  /** How wide a column is and how far down it each character stands, how many characters to one, how many columns there is room for,
   * and whether a sheet is only as long as what is written on it. */
  let setting = $state.raw<{ cell: readonly [number, number]; rows: number; most: number; snug: boolean; room: readonly [wide: number, high: number, tight: number]; small: boolean }>({ cell: [52, 43], rows: 8, most: 9, snug: false, room: [640, 520, 0], small: false });
  function measure() {
    if (!roll) return;
    const side = parseFloat(getComputedStyle(root.querySelector("header")!).paddingRight), { own, other, apart, over: by } = pair(root.clientWidth, side), full = lying() ? Math.min(640, root.clientWidth - 2 * Math.max(20, side)) : own;
    moved = by;
    for (const [name, px] of Object.entries({ column: full, other, apart, over: by })) root.style.setProperty(`--${name}`, `${px}px`);
    const held = upright(), small = compact() && !(roll.clientWidth >= 600 && root.clientHeight >= 760), { w: wide } = room(), tall = root.clientHeight, { eave } = director;
    // (A sheet of columns leaves room under it for what can be done with it and a row of what one could say back, clear of the field; or on a phone
    // that lies on its side, for the first of those.)
    const left = tall - parseFloat(getComputedStyle(roll).paddingTop) - 2 * PAD - 42 - (small ? 8 : 47 + 14) - FIELD - (compact() ? 12 : 28), least = small ? (left < 120 ? 4 : 5) : 6, step = Math.max(least < 5 ? 22 : 24, Math.min(small ? 28 : 43, Math.floor(left / least)));
    const cell: readonly [number, number] = held ? (small ? [34, tall < 600 ? 28 : tall < 760 ? 30 : 33] : [52, 43]) : [Math.round(step * 1.21), step], rows = held ? Math.max(6, Math.min(tall < 760 ? 7 : 8, Math.floor((tall - 178) / cell[1]))) : Math.max(least, Math.min(9, Math.floor(left / step))), most = Math.max(5, Math.min(11, Math.floor((held ? wide : wide - (small ? 160 : 190)) / cell[0])));
    // (The question, the verse, what can be done with it and what one could say back are all to be seen at once, where the window is that high.)
    const high = tall - (held ? 238 : tall < 521 ? 190 : eave + (tall <= 860 ? 210 : 265)), tight = parseFloat(getComputedStyle(root).getPropertyValue("--tight")) || 0;
    if (rows !== setting.rows || most !== setting.most || held !== setting.snug || small !== setting.small || wide !== setting.room[0] || high !== setting.room[1] || tight !== setting.room[2] || cell.some((one, i) => one !== setting.cell[i])) setting = { cell, rows, most, snug: held, room: [wide, high, tight], small };
  }

  // --- the loom ------------------------------------------------------------------------------------------------------
  /** Up it goes, or down; and gathered into a lantern (`whole`) it is the immersive view, which can be gone to from anywhere. (Poems from
   * before are on it too, and can be gone back to from the first page.) */
  function weave(on: boolean, whole = false) {
    if (!on && !view.loom || on && !whole && !talk.knots.size) return;
    // (What was open goes from where it is, not from where it would be over the loom.)
    const look = view.loom !== on && root.querySelector<HTMLElement>(".look");
    if (look) { const { left, top, width, height } = look.getBoundingClientRect(), page = root.getBoundingClientRect(), { padding, background, boxShadow, borderRadius, zIndex } = getComputedStyle(look); Object.assign(look.style, { inset: `${top - page.top}px auto auto ${left - page.left}px`, width: `${width}px`, height: `${height}px`, boxSizing: "border-box", padding, background, boxShadow, borderRadius, zIndex, animation: "none", transition: "none" }); }
    chosen.close();
    wish.close();
    view.more = null;
    hideTip();
    // (From the one into the other it goes by itself: Loom.svelte.)
    if (on && view.loom) { view.through = whole; view.whole = whole; return; }
    director.finish();
    if (on) { woven = true; view.whole = whole; view.through = false; }
    view.loom = on;
    director.weave(on && whole ? "high" : on);
    // (There is nothing on it before something has been said: then it begins a poem by itself.)
    if (on && !talk.knots.size) void talk.say("");
  }
  const immersed = $derived(view.loom && view.whole);
  /** There, and back to where that was come to from. */
  function immerse() { if (!immersed) weave(true, true); else if (view.through) view.whole = false; else weave(false); }
  // What is round the lantern steps back when nothing has been touched for a while, and is there again at a touch.
  $effect(() => {
    if (!immersed || aside) { view.idle = false; return; }
    let soon = 0, last = "";
    const wake = () => { view.idle = false; clearTimeout(soon); soon = window.setTimeout(rest, 6000); };
    const rest = () => { const on = root.querySelector(":focus-visible"); if (text || director.playing || talk.thinking || view.place || on && on !== field && !on.matches(".loom")) wake(); else view.idle = true; };
    // (A browser may say that the pointer has moved when only what is under it has.)
    const stirred = (event: Event) => { if (event instanceof PointerEvent && event.type === "pointermove") { const at = `${event.clientX} ${event.clientY}`; if (at === last) return; last = at; } wake(); }, kinds = ["pointermove", "keydown", "wheel", "focusin", "click"];
    for (const kind of kinds) root.addEventListener(kind, stirred, { capture: true, passive: true });
    // (The press that wakes it does nothing else, so the lantern hears of it first.)
    root.addEventListener("pointerdown", stirred);
    untrack(wake);
    return () => { clearTimeout(soon); view.idle = false; for (const kind of kinds) root.removeEventListener(kind, stirred, { capture: true }); root.removeEventListener("pointerdown", stirred); };
  });
  // The lantern's silk is made a little at a time while nothing else goes on, for that to be there as soon as it is asked for.
  $effect(() => {
    if (!director.resting || woven) return;
    const chinese = getComputedStyle(root).getPropertyValue("--chinese") || "serif";
    let soon = setTimeout(function more() { if (director.playing || talk.thinking) soon = setTimeout(more, 800); else if (spin(chinese)) soon = setTimeout(more, 180); else director.brim(); }, 2400);
    return () => clearTimeout(soon);
  });

  // --- the character that is read ----------------------------------------------------------------------------------
  const reading = $derived(chosen.spot !== null && chosen.found !== null), aside = $derived(reading || wish.open || view.more !== null);
  $effect(() => { const [on, beside] = [away, aside]; void tick().then(() => director.converse(on, beside)); });
  // --- what is tied, and how hard the wind blows ---
  $effect(() => { const tied = new Map(talk.tied.map(({ n, want }) => [n, want])); untrack(() => director.tie(tied)); });
  $effect(() => { director.wind = talk.wind; });
  $effect(() => { const n = wish.open && !view.more ? wish.n : null; untrack(() => director.bring(n)); });
  // The dyes of its verses are made up while nothing is written yet.
  $effect(() => { if (director.resting) void grind(theme.mode === "dark" ? "night" : "day"); });
  // The translators come after Daughter itself.
  $effect(() => { if (daughter.ready && tongue.english) void tongue.prepare(); });
  // --- the flowers ----------------------------------------------------------------------------------------------------
  // All of them are open until something has been said; then those whose neurons fired for the newest verse or, while a word is
  // pointed at or read, for that. (While a verse is being written they open one after another, and the director sees to it.)
  $effect(() => { const one = turns.at(-1); if (one?.its.length && !bloom.all) void bloom.look(one); });
  $effect(() => { const at = bloom.pointed && turns.find(({ you }) => you.id === bloom.pointed!.turn); if (at && !bloom.all) void bloom.look(at); });
  const wakes = $derived.by(() => {
    if (bloom.all || !talking) return null;
    const newest = turns.at(-1)!, at = bloom.pointed ?? (chosen.spot ? { turn: chosen.spot.turn, letters: [chosen.spot.at] } : null), of = at ? turns.find(({ you }) => you.id === at.turn) ?? newest : newest;
    if (view.gone || !newest.its.length) return new Float32Array(BLOSSOMS);
    if (view.heard < 1) return undefined;
    const acts = bloom.acts(of);
    return acts && bloom.most(acts, at?.letters);
  });
  $effect(() => { const levels = wakes; if (levels !== undefined) untrack(() => director.waken(levels)); });
  /** What stands at the foot of a verse to say why some are open. */
  const why = $derived.by(() => {
    if (!wakes || director.playing || view.gone || !turns.at(-1)?.its.length || talk.thinking) return null;
    const many = fired(wakes), { pointed } = bloom;
    return { many, of: pointed ? "word" as const : "verse" as const };
  });
  /** Have the last line answered again, under what is tied now. */
  function answer() {
    const its = talk.turns.at(-1)?.its;
    if (!its?.length) return;
    if (upright()) wish.close();
    chosen.close();
    from_ = null;
    director.finish();
    void rewrite(talk.turns.at(-1)!.you.id, 0, () => talk.again(its[0]));
    follow();
  }
  $effect(() => {
    const of = reading ? chosen.found!.of : null;
    untrack(() => {
      if (!of) { director.mean(null); director.colour(0); return; }
      // (The first may be a leaf, which has a colour too, though it isn't on the tree.)
      const lost = (without: number) => of.p - without, top = of.neurons[0] ? lost(of.neurons[0].without) : 1, lead = neuron(of.neurons[0]?.n ?? 0)!.kind;
      director.mean(new Map(of.neurons.filter(({ n }) => n < BLOSSOMS).map(({ n, without }) => [n, lost(without) / top])));
      director.colour(lead);
    });
  });
  /** The tab's icon goes with the page. */
  const latest = $derived.by(() => { const its = turns.at(-1)?.its.flatMap(({ by }) => by ?? []) ?? []; return its.length ? fifths(its.map((n) => neurons[n]?.kind ?? 5)) : null; });
  $effect(() => {
    if (!director.resting) return;
    const night = theme.mode === "dark", read = reading ? neuron(chosen.found!.of.neurons[0]?.n ?? 0)!.kind : null, waits = talking && (talk.thinking || !latest), whole = view.loom && view.whole;
    const kinds = read !== null ? Array<number>(5).fill(read) : latest ?? Array<number>(5).fill(0), open = kinds.map((_, k) => (waits ? 0 : !latest || view.heard >= (k + 1) / 5 - 0.01 ? 1 : 0));
    tabIcon({ lantern: whole, night, kinds, open });
  });
  /** Go another way from a character of a verse. What is to stand there goes to its place from where it was pressed. */
  function branch(turn: number, at: number, id: number, note: HTMLElement) {
    const line = talk.turns.find(({ you }) => you.id === turn);
    let from = at;
    for (const knot of line?.its ?? []) {
      if (from < knot.ids.length) {
        // (Beside the verse it stays open, and is then of what has been put there.)
        const glide = still() ? null : new Glide(root, note), stays = !upright() && !lying(), here = from;
        if (!stays) chosen.close();
        from_ = null;
        director.finish();
        void rewrite(turn, at, async () => { await talk.branch(knot.id, here, [id]); if (stays && chosen.spot?.turn === turn && chosen.spot.at === at) void chosen.read(turn, at); }, glide);
        return;
      }
      from -= knot.ids.length;
    }
  }
  function keys(event: KeyboardEvent) {
    // (Whatever is typed is meant for the field.)
    if (event.key.length === 1 && event.key !== " " && !event.metaKey && !event.ctrlKey && !event.altKey && director.resting && !aside && !(view.loom && /[-+=0]/.test(event.key)) && !(event.target as Element).closest("input, textarea")) { field.focus(); return; }
    if (event.key !== "Escape" || !aside && !view.loom && view.redo === null) return;
    event.preventDefault();
    if (view.redo !== null) keep(); else if (view.more) view.more = null; else if (wish.open) wish.close(); else if (view.loom) weave(false); else chosen.close();
  }

  // --- the tree under the pointer -----------------------------------------------------------------------------------
  let over = $state.raw<Seat | null>(null), moonlit = false;
  $effect(() => { const up = over ? [over.f] : []; untrack(() => director.raiseUp(up)); });
  function hover(event: PointerEvent) {
    if (event.pointerType === "touch") return;
    director.stir(event.clientX, event.clientY);
    const on = event.target as Element, free = !on.closest("button, a, textarea, form, .sheet, .look, .loom"), next = free ? director.under(event.clientX, event.clientY) : null, moon = free && !next ? director.onMoon(event.clientX, event.clientY) : null;
    if (on.closest("[data-tip]")) tint(null);
    if (next === over && moonlit === !!moon) return;
    over = next;
    moonlit = !!moon;
    if (next) tell(next); else if (moon) tellMoon(...moon); else hideTip();
  }
  function off() { over = null; moonlit = false; hideTip(); }
  /** It is tonight's, and says so. */
  function tellMoon(x: number, y: number, r: number) {
    const { name, english, lit } = moonNow(new Date()), half = r * 0.5;
    tint(null);
    showTip(new DOMRect(x - half, y - half, half * 2, half * 2), { title: name, lang: "zh-Hant", body: english, sub: `Tonight, ${Math.round(lit * 100)}% lit` }, { wait: true });
  }
  /** A flower on the tree is taken in hand. (A finger is broader than the flowers are, once the tree has drawn back.) */
  let touched = false;
  function press(event: MouseEvent) {
    // (What was said of a button isn't wanted once it is pressed: and it may have gone from under the mouse, which then never leaves it.)
    if ((event.target as Element).closest("button")) hideTip();
    if ((event.target as Element).closest("button, a, input, textarea, form, .its, .look, .loom")) return;
    const seat = director.under(event.clientX, event.clientY, touched ? 2.4 : 0.9);
    if (seat) { off(); view.more = null; wish.look(seat.f); } else if (aside && upright()) { if (view.more) view.more = null; else if (wish.open) wish.close(); else chosen.close(); }
  }
  function tell({ f }: Seat) {
    const { token, kind, fires } = neurons[f], entry = gloss(token), character = token === "\n" ? "⏎" : token, [x, y, r] = director.seat(f)!, much = wakes?.[f] ?? 0;
    tint(kind);
    showTip(new DOMRect(x - r, y - r, r * 2, r * 2), {
      ...(tongue.english && entry ? { title: word(token), roman: `${character}${entry[0] ? ` ${entry[0]}` : ""}` } : { title: character, lang: "zh-Hant", roman: entry ? [entry[0], entry[1]].filter(Boolean).join(", ") : undefined }),
      body: curled(tongue.label(fires)), sub: `${named(f)}, an MLP neuron${why && much >= FIRED ? `. It reached ${Math.round(much * 100)}% of its highest for this ${why.of}.` : ""}`,
    }, { wait: true });
  }

  /** What is copied off the sheets, put together as it is read. */
  function copy(event: ClipboardEvent) { const text = selected(); if (!text || !event.clipboardData) return; event.clipboardData.setData("text/plain", text); event.preventDefault(); }
  /** What is selected on them is pressed there as one strip along each line or column, where a browser would mark every character and
   * word by itself. (A phone marks what is selected its own way.) */
  function pick() {
    const at = getSelection(), range = at?.rangeCount && !at.isCollapsed && matchMedia("(any-pointer: fine)").matches ? at.getRangeAt(0) : null;
    const all = [...roll.querySelectorAll<HTMLElement>(".sheet:not(.across) [data-i], .across .zi, .its .word")], on = range ? all.filter(({ firstChild }) => firstChild instanceof Text && !!firstChild.data.trim() && holds(range, firstChild)) : [], joined = (one: HTMLElement, next?: HTMLElement) => next?.parentElement === one.parentElement && next!.style.left === one.style.left && (!one.closest(".across") || next!.offsetTop === one.offsetTop);
    roll.toggleAttribute("data-picks", on.length > 0);
    for (const one of all) if (one.dataset.picked !== undefined && !on.includes(one)) delete one.dataset.picked;
    on.forEach((one, n) => { one.dataset.picked = `${joined(one, on[n - 1]) ? "" : "head"} ${joined(one, on[n + 1]) ? "" : "foot"}`; });
  }

  /** Begin again with a clean sheet. What is tied stays tied. */
  function again() {
    const { loom } = view;
    weave(false);
    chosen.close();
    wish.close();
    director.finish();
    from_ = null;
    if (loom) { director.gust(); talk.clear(); } else void rewrite(null, 0, async () => { if (!still()) await new Promise((on) => setTimeout(on, 260)); talk.clear(); });
  }
  /** The page turned to English, or back. The sheet that is being read stays where it is. */
  function turnPage() {
    const change = () => { const were = [...tools.children].map((one) => one.getBoundingClientRect().left); tongue.show(!tongue.english); void tick().then(() => moveOver(were)); }, scroller = roll.parentElement!;
    if (view.loom || !talking) { change(); return; }
    director.finish();
    const top = scroller.getBoundingClientRect().top, one = [...roll.children].find((sheet) => sheet.getBoundingClientRect().bottom > top + scroller.clientHeight * 0.4), was = one?.getBoundingClientRect().top ?? 0;
    void turned(roll, change, () => { halt(); if (atHome) { goes = performance.now() + 200; scroller.scrollTo({ top: home_(), behavior: "instant" }); } else if (one) scroller.scrollBy({ top: one.getBoundingClientRect().top - was, behavior: "instant" }); });
  }

  /** The language's name is shorter in the one than in the other, and the buttons before it move over for that. */
  function moveOver(were: number[]) {
    if (still()) return;
    [...tools.children].forEach((one, n) => { const by = were[n] - one.getBoundingClientRect().left; if (Math.abs(by) > 0.5) one.animate([{ translate: `${by}px 0` }, { translate: "0 0" }], { duration: 420, easing: "cubic-bezier(.4, 0, .15, 1)" }); });
  }
  /** What stands over the field pales with it, unless the line has been sent: then it is on its way. */
  const passes = () => (sent ? { duration: 0 } : yields());
  /** What a button said pales where it stood, as what it says now comes up. */
  function paled(says: HTMLElement) { says.style.position = "absolute"; return { duration: still() ? 0 : 260, css: (t: number, u: number) => `opacity: ${t.toFixed(3)}; filter: blur(${(u * 4).toFixed(2)}px)` }; }

  /** What was opened goes back the way it came. */
  function leaves(_: HTMLElement) {
    const low = upright() && !view.loom;
    return { duration: still() ? 0 : low ? 440 : 240, easing: (t: number) => (low ? 1 - (1 - t) ** 3 : t), css: (t: number, u: number) => (low ? `translate: 0 ${(u * 100).toFixed(2)}%` : `opacity: ${t.toFixed(3)}; filter: blur(${(u * 5).toFixed(2)}px)`) };
  }

  // --- the site's name ----------------------------------------------------------------------------------------------
  /** It leads back to the conversation, from whatever was opened over it. Pressed eight times in a row it leads to the site's home page, as it
   * does here from there, and as there the first three show nothing. */
  const HOME = 8, SHOWS = 4, LEFT = ["", "One", "Two", "Three", "Four"];
  let presses = $state(0), lapse = 0, lingers = 0;
  function home(event: MouseEvent) {
    if (!counts(event)) return;
    clearTimeout(lapse);
    const n = (presses += 1);
    if (n < HOME) { converse(); lapse = window.setTimeout(() => { presses = 0; director.calm(); }, WITHIN); }
    if (n >= SHOWS) director.splash(n - SHOWS + 1, n === HOME); else if (n > 1) director.hush();
    if (n < HOME) return;
    presses = 0;
    go(withBase("/"));
  }
  function converse() {
    hideTip();
    if (board) void lower();
    view.more = null;
    wish.close();
    chosen.close();
    if (view.loom) weave(false);
    if (talking) follow();
  }

  onMount(() => {
    director.hold({ root, words, mark, tools, corner, lamp: () => root.querySelector(".theme") });
    // (A verse is set in English from the first, and not again as that comes.)
    talk.before = async (verse) => { if (tongue.english) await tongue.ready(sentences(verse).map(({ ids }) => ids), view.loom ? 400 : 900); };
    const port = window.visualViewport, { documentElement: sheet } = document;
    // (Where a phone is unfolded while its page still loads, Safari keeps the folded screen's size in all units but the dynamic ones.)
    const sized = () => {
      root.style.setProperty("--svh", gauge.offsetWidth === gauge.offsetHeight ? "" : "1dvh");
      // (Folded, it has its buttons beside the page, on a strip in the page's colour.)
      edged = matchMedia("(hover: none)").matches && outerWidth - sheet.clientWidth > 40;
    };
    sized();
    measure();
    place(false);
    // (In Safari the window's own height goes down as a keyboard comes up. The document's doesn't.)
    let wide = sheet.clientWidth, tall = sheet.clientHeight;
    const refit = () => {
      if (sheet.clientWidth === wide && sheet.clientHeight === tall) return;
      [wide, tall] = [sheet.clientWidth, sheet.clientHeight];
      off();
      sized();
      measure();
      place(false);
      director.resized();
    };
    // (And as it unfolds, it is the second of these that has the last size.)
    addEventListener("resize", refit);
    port?.addEventListener("resize", refit);
    const grows = new ResizeObserver(() => { if (atHome && talking) follow(); }), hands = ["wheel", "touchstart", "keydown"] as const, talk_ = roll.parentElement!;
    for (const one of hands) talk_.addEventListener(one, halt, { passive: true });
    grows.observe(roll);
    const fills = new ResizeObserver(() => { lines = Math.max(1, Math.min(innerHeight <= 740 ? 3 : 4, Math.round(copied.offsetHeight / LINE))); });
    fills.observe(copied);
    /** The field that is written in stays in view as its sheet becomes lower. */
    const keep = () => {
      const field = document.activeElement, text = field?.closest<HTMLElement>(".look .text, .look .all");
      if (!text) return;
      const has = text.getBoundingClientRect(), is = field!.getBoundingClientRect();
      if (is.top < has.top + 14 || is.bottom > has.bottom - 34) text.scrollTop += (is.top + is.bottom - has.top - has.bottom) / 2;
    };
    const squeezed = () => {
      // (Only a keyboard takes this much of the window.)
      const were = keyed;
      board = !!port && port.scale < 1.05 && sheet.clientHeight - port.height > 120;
      keyed = board && port!.height > 180 && !view.loom && (talking || aside);
      if (!board) lowered();
      if (!keyed && !were) return;
      root.style.setProperty("--tall", keyed ? `${port!.height}px` : "");
      root.style.setProperty("--above", keyed ? `${port!.pageTop}px` : "");
      void tick().then(() => { place(false); if (aside) keep(); else if (talking && !view.loom) follow(); });
    };
    port?.addEventListener("resize", squeezed);
    port?.addEventListener("scroll", squeezed);
    return () => {
      // (Whoever comes back finds the conversation as it was, on its sheets.)
      view.loom = view.whole = view.through = view.idle = false;
      view.more = view.place = view.gone = view.brings = view.redo = null;
      wish.close();
      chosen.close();
      talk.before = null; clearTimeout(lingers); clearTimeout(lapse); clearTimeout(later); halt(); grows.disconnect(); fills.disconnect(); for (const one of hands) talk_.removeEventListener(one, halt); director.hold(null); removeEventListener("resize", refit); port?.removeEventListener("resize", refit); port?.removeEventListener("resize", squeezed); port?.removeEventListener("scroll", squeezed); hideTip(); tint(null); tabIcon(null); forget(); };
  });

  $effect(() => {
    if (!director.resting) return;
    const before = document.title, mine = (document.title = "Daughter · Drowse");
    return () => { if (document.title === mine) document.title = before; tabIcon(null); };
  });
  /** A browser that colours its own bar as the page asks has it on the same paper. (The site sets it as the light changes, before this.) */
  $effect(() => {
    if (!director.resting) return;
    void theme.mode;
    const bar = (of: Element) => { const paper = getComputedStyle(of).getPropertyValue("--paper").trim(); for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = paper; };
    void tick().then(() => { if (director.resting) bar(root); });
    return () => bar(document.documentElement);
  });
</script>

<svelte:window onkeydown={keys} />
<svelte:document oncopy={copy} onselectionchange={pick} />
<!-- (What a press on the tree does can be done from the composer's ribbon too.) -->
<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div class="daughter" class:edged class:resting={director.resting} class:talking={away} class:aside class:held={wish.open && wish.n !== null && !view.more} class:loomed={woven} class:landing={woven && !view.loom} class:landed class:whole={view.whole} class:idle={view.idle} class:tall={lines > 1} class:stacked={stack > 0} class:keyed style:--stack={`${stack}px`} style:--more={`${(lines - 1) * LINE}px`} inert={director.resting ? undefined : true} data-leaf bind:this={root} use:tips onpointerdown={(event) => { touched = event.pointerType === "touch"; }} onclick={press} onpointermove={hover} onpointerleave={off}>
  <i class="gauge" aria-hidden="true" bind:this={gauge}></i>
  <i class="hem" aria-hidden="true"></i>
  <header>
    <a class="mark" href={withBase("/")} translate="no" aria-label={talking ? "Back to the conversation. Press eight times for Drowse’s home page." : "Press eight times for Drowse’s home page."} bind:this={mark} onclick={home} onpointerup={home} onpointerdown={() => director.ready()} onpointerenter={() => { lingers = window.setTimeout(() => director.ready(), 140); }} onpointerleave={() => clearTimeout(lingers)} onfocus={() => director.ready()}>drowse</a>
    <div class="tools" data-in bind:this={tools}>
      {#if talking}<button type="button" class="tool fresh" onclick={again} out:fade={yields()}><span class="chop" lang="zh-Hant" aria-hidden="true">新</span><span class="name">New<span class="rest">{" chat"}</span></span></button>{/if}
      {#if talk.knots.size}<button type="button" class="tool fresh" out:fade={yields()} aria-pressed={view.loom && !view.whole} onclick={() => weave(!view.loom || view.whole)}><span class="chop" lang="zh-Hant" aria-hidden="true">織</span><span class="name">Loom</span></button>{/if}
      <button type="button" class="tool" aria-pressed={immersed} onclick={immerse}><span class="chop" lang="zh-Hant" aria-hidden="true">浸</span><span class="name">Immersive</span></button>
      <button type="button" class="tool" aria-label={tongue.english ? "English. Press to read in Chinese." : "中文. Press to read in English."} onclick={turnPage}><span class="chop" lang="zh-Hant" aria-hidden="true">譯</span><span class="name reads">{#key tongue.english}<span lang={tongue.english ? undefined : "zh-Hant"} out:paled>{tongue.english ? "English" : "中文"}</span>{/key}</span></button>
      <button type="button" class="tool" aria-label="Settings" aria-expanded={view.more === "settings"} onclick={() => { if (view.more === "settings") view.more = null; else { hideTip(); chosen.close(); wish.close(); view.more = "settings"; } }}><span class="chop" lang="zh-Hant" aria-hidden="true">設</span><span class="name">Settings</span></button>
      <ThemeButton theme={director.light} />
    </div>
  </header>

  {#if presses >= SHOWS}<p class="more-presses" role="status" transition:fade={{ duration: still() ? 0 : 260 }}>{LEFT[HOME - presses]} more for Drowse’s home page</p>{/if}

  <div class="words" bind:this={words} inert={away}>
    <h1 style:--n="0"><span data-in>Daughter</span> <span class="seal" lang="zh-Hant" data-in="0.5">瞌睡</span></h1>
    <p class="lead" data-in style:--n="1">A very small language model that seventeen AI agents trained on their own Chinese poetry.{" "}<span class="how">Write it a line, and it answers in verse.</span></p>
    <div class="spot" bind:this={spot}></div>
    <div class="openings" class:chinese={!tongue.english} data-in style:--n="2">
      {#each OPENINGS as [chinese, english] (chinese)}<button type="button" onclick={() => send(chinese, english)}><span class="en">{english}</span><span class="zh" lang="zh-Hant">{chinese}</span></button>{/each}
      <button type="button" onclick={() => send("")}><span class="en">{ITSELF[1]}</span><span class="zh" lang="zh-Hant">{ITSELF[0]}</span></button>
    </div>
    <p class="more" data-in style:--n="3"><button type="button" onclick={() => { wish.close(); view.more = "about"; }}>About Daughter</button><a href="https://neuron-lens.com/daughter" target="_blank" rel="noopener">Its neurons on Neuron Lens</a></p>
  </div>

  <div class="corner" bind:this={corner}></div>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="talk" role="log" aria-label="Conversation" tabindex={talking ? 0 : -1} onscroll={scrolled}>
    <div class="roll" bind:this={roll}>
      {#each turns as turn, n (turn.you.id)}<Exchange {turn} {setting} swept={gone >= 0 && n >= gone} from={n === turns.length - 1 ? from_ : null} last={n === turns.length - 1} high={n === turns.length - 1 ? high : 0} why={n === turns.length - 1 ? why : null} {stack} writes={wrote !== "" || view.redo !== null} pales={undone >= 0 && n >= undone} onsay={(chinese, english, by) => void send(chinese, tongue.english ? english : undefined, null, by)} onredo={() => change(turn)} onwrote={() => { from_ = null; }} onfollow={follow} />{/each}
    </div>
  </div>

  {#if woven}<Loom {roll} {aside} {stack} onclosed={() => { woven = false; landed = true; setTimeout(() => { landed = false; }, 90); }} onforked={() => field.focus()} />{/if}

  {#if aside}<div class="look" out:leaves>{#if view.more === "about"}<About />{:else if view.more === "share"}<Share />{:else if view.more}<Settings />{:else if wish.open}<Ribbons onagain={answer} />{:else}<Reading onbranch={branch} onflower={(n) => wish.look(n, true)} />{/if}</div>{/if}

  <!-- (All of it that isn't a button is the field's.) -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
  <form class="composer" data-in bind:this={composer} onsubmit={submit} onclick={(event) => { if (!(event.target as Element).closest("button, textarea, .heard")) field.focus(); }}>
    {#if view.redo !== null || wrote && (heard || foreign || mine.missing.length)}
      <p class="heard" class:waits={!settled || sending} role="status" bind:this={hearing} out:fade={passes()}>
        {#if undone >= 0}{@const { you } = turns[undone]}<span class="redoes">Replaces “{you.said ?? spelled(you.ids)}” <button type="button" onclick={keep}>Cancel</button></span>{/if}
        {#if heard}<span class="unseen">It will read</span><span class="line" lang="zh-Hant">{#each held(heard) as { at, letters } (`${at} ${letters}`)}<span class="held">{#each letters as letter, i (i)}<span class="zi">{letter}</span>{/each}</span>{/each}</span>{/if}
        {#if told}<span class="again" class:rests>{#key told}<span out:fade={yields()}>It will read “{told}”</span>{/key}</span>{/if}
        {#if foreign && tongue.lost}<span>English couldn’t be translated just now. <button type="button" onclick={() => void translate(wrote).catch(() => {})}>Try again</button></span>
        {:else if foreign && settled && !line}<span>Daughter has no characters for that.</span>
        {:else if mine.missing.length && !foreign}<span>Daughter doesn’t know <span lang="zh-Hant">{mine.missing.slice(0, 4).join("")}</span></span>{/if}
      </p>
    {/if}
    <button type="button" class="ways" class:tied={talk.tied.length > 0} aria-label="Steering" aria-expanded={wish.open} data-tip={wish.open ? undefined : "Steering"} onclick={() => { view.more = null; if (wish.open) wish.close(); else { chosen.close(); wish.look(); } }}>
      {#if talk.tied.length}
        {#each talk.tied.slice(0, 3) as { n } (n)}{@const one = neuron(n)!}<i lang="zh-Hant" style:--own={dyed(one.kind, theme.mode === "dark")}>{one.token === "\n" ? "⏎" : one.token}</i>{/each}
      {:else}<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8.600C9.300 4.300 4.800 4.200 4.600 7.300C4.500 10 8.500 10.400 12 8.600C14.700 4.300 19.200 4.200 19.400 7.300C19.500 10 15.500 10.400 12 8.600ZM11.600 9.200C10.900 12.700 9.300 15.900 7.200 19.600M12.400 9.200C13 12.300 14.500 15.500 16.800 18.300" /></svg>{/if}
    </button>
    <div class="writes"><textarea rows="1" bind:this={field} bind:value={text} onkeydown={typed} placeholder={view.place ? (brief ? "Go on from here" : "Write a line from here") : talking ? "Write back" : brief ? "English or Chinese" : "Write in English or Chinese"} aria-label="Write to Daughter" onfocus={() => void tongue.listen()} enterkeyhint="send" autocomplete="off" spellcheck="false"></textarea><div class="copied" aria-hidden="true" bind:this={copied}>{text}&#8203;</div></div>
    <button type="submit" class="send" disabled={wrote ? settled && !line : !director.playing} aria-label={!wrote && director.playing ? "Skip ahead" : "Send"}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.200 19.500C11.500 15 12.600 10 12 5M6.500 10.800C8.800 9.300 10.900 7.300 12 5C13.300 7.200 15.200 9 17.600 10.300" /></svg>
    </button>
  </form>
</div>
