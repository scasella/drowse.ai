<script lang="ts" module>
  /** Whether the atlas has every unit of a layer or its strongest: as it was left. */
  export const atlasOf = $state({ every: true });
</script>

<script lang="ts">
  import CircuitTransfer from "./CircuitTransfer.svelte";
  import { runtimeClient } from "../../lib/runtime/client";
  // The Units room (the Units canvas): the model's neurons, its attention's and its heads on this conversation, read at
  // the token cursor (TokenStrip: a token of any turn, prompt tokens included, or the whole reply).
  // The atlas draws every layer as a column of its units (UnitAtlas): the strongest of each layer at
  // the token (at their peak over the reply, whole), or every one of it, the attention's too, in the
  // order of their numbers; a layer opens by itself, each of its units large enough to press; the units
  // most active there, the clearest writers of a word, or the units the catalog labels; a bar (All:
  // a cell) chooses its unit. The search names a word (the units that write it) or a unit's ID.
  // Below, the units as rows (ID, label, a meter, the value) and the chosen one whole, as the
  // inspector shows it and arranged as its Neuron Lens page is (UnitView).
  // Without a bound catalog, one link leads to the Artifacts room's unit catalog.
  import { sessionState } from "../../lib/stores/session.svelte";
  import { hint } from "../../lib/ends";
  import { onMount, tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { Icon, IconButton, MorphText, Segmented, Token, tokenParts } from "@stdlogits/logprob";
  import UnitAtlas, { type AtlasField } from "./UnitAtlas.svelte";
  import TokenStrip from "./TokenStrip.svelte";
  import UnitView from "../inspector/UnitView.svelte";
  import UnitMark from "../../lib/ui/UnitMark.svelte";
  import type { AttentionActivity, AttentionKind, WholePeaks } from "../../lib/attention";
  import { hasAttention, kindsOf, peakKey, readPeaks, unitAt } from "../../lib/simple/field";
  import { ALIKE, known, telling } from "../../lib/simple/looks";
  import { UnitLabels } from "../../drawers/token/labels.svelte";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import { genStatus } from "../../lib/stores/chat.svelte";
  import { goto } from "../../lib/stores/rooms.svelte";
  import { checkReadingData, readingData, readingDataMissing } from "../../lib/stores/readingData.svelte";
  import ReadingData from "../../lib/ui/ReadingData.svelte";
  import { settled, tokenCursor } from "../../lib/stores/tokenCursor.svelte";
  import {
    fitsAttention,
    loadCatalog,
    nodeActivity,
    requestNodeActivity,
    requestUnitsForWord,
    retryUnits,
    unitActivityAvailable,
    labelsComing,
    unitLabelFor,
    unitsAvailable,
    unitsForWord,
    unitsState,
  } from "../../lib/stores/units.svelte";
  import {
    strongCuts,
    decodeFloat16,
    FIRES_AT,
    labelText,
    parseQuery,
    absentUnit,
    isFitted,
    parseUnit,
    scaleText,
    signedValue as signed,
    strongestColumns,
    unitRef,
    unitTitle,
    type AtlasBar,
    type UnitKind,
  } from "../../lib/units";
  import { isPoled } from "../../lib/unitTerms";
  import type { ActivityPeak, UnitActivityJSON, UnitLabelJSON } from "../../lib/types";

  type Kind = "mlp" | "attention" | "head";
  type Filter = "active" | "writes" | "labelled";

  let kind = $state<Kind>("mlp");
  /** Which side of attention is read. */
  let side = $state<AttentionKind>("ov");
  /** The layer that stands by itself in the atlas. */
  let open = $state<number | null>(null);
  let filter = $state<Filter>("active");
  let query = $state("");
  let committed = $state("");
  let sel = $state<string | null>(null);
  let layer = $state<number | null>(null);
  /** Rows at first: as many as stand beside the unit, fewer where it stands under them. */
  const FEW = () => (matchMedia("(max-width: 1080px)").matches ? 6 : 16);
  let shown = $state(16);
  let search: HTMLInputElement | null = $state(null);
  /** A narrow window takes the search's short placeholder. */
  const narrow = new MediaQuery("max-width: 520px");

  const available = $derived(unitsAvailable());
  $effect(() => {
    if (!unitsState.catalogRead) void loadCatalog();
  });
  const bound = $derived(unitsState.catalog?.bound === true);
  const credit = $derived(bound && !unitsState.unread ? unitsState.catalog?.credit ?? null : null);
  /** The catalog this model has and has not bound: its labels are fetched in the Artifacts room. */
  const catalogMissing = $derived(unitsState.catalog?.available === true && !bound);

  // ---------- the token the room reads: the cursor's, or the whole reply
  /** The cursor's token once it holds still (a held arrow key asks for no replay on the way). */
  const here = settled(() => tokenCursor.token);
  const cursorToken = $derived(here.current);
  const whole = $derived(cursorToken === null);
  /** The node and the token read: the cursor's token (where it replays), or, whole, the reply. */
  const target = $derived.by((): { nodeId: string; rawIndex: number | null; turnIdx: number } | null => {
    if (!unitActivityAvailable()) return null;
    if (cursorToken) {
      return cursorToken.nodeId !== null && cursorToken.index !== null
        ? { nodeId: cursorToken.nodeId, rawIndex: cursorToken.index, turnIdx: cursorToken.at.turnIdx }
        : null;
    }
    const reply = tokenCursor.reply;
    return reply?.nodeId ? { nodeId: reply.nodeId, rawIndex: null, turnIdx: reply.turnIdx } : null;
  });
  /** The cursor is on a token no replay reaches (a prompt token no generation has measured). */
  const unreachable = $derived(cursorToken !== null && target === null);
  const focusRaw = $derived(target?.rawIndex ?? null);

  const request = $derived(target ? (focusRaw !== null ? { top: 1024, rawIndex: focusRaw } : { top: 1024, whole: true }) : null);
  $effect(() => {
    if (target && request && !genStatus.active) requestNodeActivity(target.nodeId, request);
  });
  const loading = $derived(target && request ? nodeActivity(target.nodeId, request) : null);
  /** The last activity that arrived, held while the next token's loads. */
  let held = $state.raw<(UnitActivityJSON & { peaks?: WholePeaks }) | null>(null);
  $effect(() => {
    const value = loading?.value;
    if (value) held = value;
    else if (!target) held = null;
  });
  const data = $derived.by(() => {
    const value = loading?.value ?? held;
    if (!value || !target || value.node_id !== target.nodeId) return null;
    // Whole, a held token's population is not the reply's.
    return whole && value.population ? (loading?.value ?? null) : value;
  });

  // ---------- the attention's neurons there, of the side chosen
  const attends = $derived(fitsAttention() && kind === "attention");
  onMount(() => void checkReadingData());
  /** The attention's neurons are still on their way to this device. */
  const coming = $derived(attends && (readingData.state === "unknown" || readingDataMissing()));
  const heed = $derived(attends && target && !coming ? { top: 1, rawIndex: focusRaw, attention: side, whole: true } : null);
  $effect(() => { if (target && heed && !genStatus.active) requestNodeActivity(target.nodeId, heed); });
  const heeding = $derived(target && heed ? nodeActivity(target.nodeId, heed) : null);
  /** The last that arrived, held while the next token's loads. */
  let heard = $state.raw<{ value: AttentionActivity; whole: boolean } | null>(null);
  $effect(() => { const value = heeding?.value?.attention; if (value) heard = { value, whole }; else if (!target) heard = null; });
  const attended = $derived(heeding?.value?.attention ?? (heard?.whole === whole && heard.value.kind === side ? heard.value : null));

  /** The layers whose neurons were fitted. */
  const golden = $derived(new Set((attended?.top ?? []).filter(({ fitted }) => fitted).map(({ layer }) => layer)));

  const focusToken = $derived(whole ? null : data?.tokens.find(t => t.raw_index === (data.population?.raw_index ?? focusRaw)) ?? null);

  const pop = $derived.by(() => {
    const p = data?.population;
    if (!p) return null;
    const sorted = [...p.layers].sort((a, b) => a.layer - b.layer);
    const neurons = sorted.map(l => decodeFloat16(l.neurons));
    const heads = sorted.map(l => decodeFloat16(l.heads));
    return {
      neurons, heads, layers: sorted.map(l => l.layer),
      nNeurons: sorted[0]?.n_neurons ?? 0, nHeads: sorted[0]?.n_heads ?? 0,
    };
  });
  const shape = $derived(sessionState.info?.architecture ?? null);
  const nLayers = $derived(shape?.layers ?? pop?.neurons.length ?? Math.max(0, ...(data?.top ?? []).map(t => t.layer + 1)));

  /** The strongest ``perLayer`` units of each layer at the token, as peaks (each its value there). */
  function strongestAt(values: Float32Array[], layers: number[], unitKind: "mlp" | "head", perLayer: number): ActivityPeak[] {
    const out: ActivityPeak[] = [];
    values.forEach((row, i) => {
      const L = layers[i];
      const order = Array.from(row.keys()).sort((a, b) => Math.abs(row[b]) - Math.abs(row[a])).slice(0, perLayer);
      for (const index of order) {
        if (row[index] === 0) continue;
        // The replay refuses Gated DeltaNet layers, so its heads are Q heads.
        out.push({ unit: unitRef(unitKind, L, index), kind: unitKind, layer: L, index, peak: row[index], raw_index: focusRaw ?? 0, label: null });
      }
    });
    return out;
  }
  /** The units read: whole, each unit's peak over the reply; at a token, the strongest there. */
  const peaks = $derived.by((): ActivityPeak[] => {
    if (whole || !pop) return data?.top ?? [];
    return [...strongestAt(pop.neurons, pop.layers, "mlp", 40), ...strongestAt(pop.heads, pop.layers, "head", pop.nHeads)];
  });
  const topLabels = $derived(new Map((data?.top ?? []).map(t => [t.unit, t])));

  // ---------- what the search names, and the word the writers write
  let timer: ReturnType<typeof setTimeout> | null = null;
  function typed(value: string): void {
    query = value;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { committed = query; }, 500);
  }
  function commit(): void {
    if (timer) clearTimeout(timer);
    committed = query;
  }
  function clear(): void {
    query = "";
    commit();
    search?.focus();
  }
  const q = $derived(parseQuery(committed));
  /** The word whose writers show: the searched word, else (Writes a word) the token the atlas reads. */
  const word = $derived.by((): { ask: string; shown: string } | null => {
    if (kind === "attention") return null;
    if (q.mode === "word") return { ask: q.word, shown: q.word };
    if (q.mode === "active" && filter === "writes" && focusToken) return { ask: `#${focusToken.token_id}`, shown: focusToken.token };
    return null;
  });
  $effect(() => {
    if (word && available && !genStatus.active) requestUnitsForWord(word.ask, "writes", 48);
  });
  const writers = $derived(word ? unitsForWord(word.ask, "writes", 48) : null);

  // ---------- the rows
  /** A unit as a row; ``pole`` is the side the row is about (a peak's sign, a writer's pole). */
  interface Row { id: string; layer: number; kind: UnitKind; value: number | null; label: string | null; pole: "+" | "-"; /** It was fitted to its head; `loose`: the words it is told by have little in common; `alike`: how much. */ fitted?: boolean; loose?: boolean; alike?: number }
  const labelOf = (id: string, pole: "+" | "-", label?: UnitLabelJSON | null) => labelText(label) ?? unitLabelFor(id, pole);
  const activeRows = $derived<Row[]>([...peaks].sort((a, b) => Math.abs(b.peak) - Math.abs(a.peak)).map(t => {
    const pole = t.kind === "mlp" && t.peak < 0 ? "-" : "+";
    // A peak's catalog label is its peak pole's: it names this row only on the same side.
    const top = topLabels.get(t.unit);
    const label = t.label ?? (top && (top.peak < 0) === (t.peak < 0) ? top.label : null);
    return { id: t.unit, layer: t.layer, kind: t.kind, value: t.peak, label: labelOf(t.unit, pole, label), pole };
  }));
  const writerRows = $derived<Row[]>((writers?.value?.hits ?? []).map(h => {
    const pole = h.pole === "-" ? "-" : "+";
    return { id: h.unit, layer: h.layer, kind: "mlp", value: h.score, label: labelOf(h.unit, pole, h.label), pole };
  }));
  const attentionRows = $derived<Row[]>((attended?.top ?? []).map((one) => {
    const pole = one.peak < 0 ? "-" : "+", told = one.facts ? telling(one.kind, one.facts) : null;
    return { id: one.unit, layer: one.layer, kind: one.kind, value: one.peak, label: told ? known(told.tokens, 5).join(", ") || null : unitLabelFor(one.unit, pole), pole, fitted: one.fitted, loose: told !== null && told.alike < ALIKE, alike: told?.alike ?? 0 };
  }));
  const missing = $derived(q.mode === "id" && q.ref ? absentUnit(q.ref, sessionState.info?.architecture, fitsAttention()) : null);
  /** Two units this model has, as they are typed. */
  const like = $derived(kind === "attention" ? `L14${side}392` : `L14n392 or ${sessionState.info?.architecture?.attention_neurons ? "L3ov165" : "L3Q2"}`);
  const asked = $derived(narrow.current ? `A word, or L14${kind === "attention" ? side : "n"}392` : `Search a word, or an ID like ${like}`);
  const rows = $derived.by((): Row[] => {
    if (q.mode === "id") {
      if (!q.ref || missing) return [];
      const id = q.ref.id;
      const hit = attentionRows.find(r => r.id === id) ?? activeRows.find(r => r.id === id);
      return [hit ?? { id, layer: q.ref.layer, kind: q.ref.kind, value: null, label: unitLabelFor(id), pole: "+", fitted: isFitted(q.ref, sessionState.info?.architecture) }];
    }
    if (open !== null && q.mode !== "word") return opened;
    if (kind === "attention") {
      const said = q.mode === "word" ? q.word.trim().toLowerCase() : null;
      if (said) return attentionRows.filter((r) => r.label?.toLowerCase().includes(said));
      if (filter === "labelled") return attentionRows.filter((r) => r.label !== null).sort((a, b) => (b.alike ?? 0) - (a.alike ?? 0));
      return attentionRows;
    }
    if (word) return kind === "mlp" ? writerRows : [];
    const mine = activeRows.filter(r => r.kind === kind);
    return filter === "labelled" ? mine.filter(r => r.label) : mine;
  });
  const rowsLoading = $derived(target === null ? false : kind === "attention" ? !attended && heeding?.status !== "error" : word ? writers?.status === "loading" || writers === null : (loading === null || loading.status === "loading") && !data || filter === "labelled" && !rows.length && labelsComing());
  const rowsFrom = $derived(kind === "attention" ? heeding : word ? writers : loading);
  const rowsError = $derived(rowsFrom?.status === "error" ? rowsFrom.error : null);
  const top = $derived(Math.max(1e-9, ...rows.map(r => Math.abs(r.value ?? 0))));
  const visible = $derived(rows.slice(0, shown));
  const labels = new UnitLabels();
  $effect(() => { if (visible.length > 0) labels.want(visible.filter((r) => !r.fitted).map((r) => ({ unit: r.id }))); });
  $effect(() => {
    void committed; void filter; void open;
    untrack(() => { shown = FEW(); });
  });

  // The list's count is always its rows; the model's whole population at the token, and the scale
  // the values are over, ride the tip.
  const heading = $derived.by((): { pre: string; word: string | null; meta: string } => {
    const units = (n: number) => `${n.toLocaleString()} ${n === 1 ? "unit" : "units"}`;
    if (q.mode === "id") return { pre: "Matches", word: null, meta: units(rows.length) };
    if (kind === "attention" && q.mode === "word") return { pre: "Told by ", word: q.word, meta: units(rows.length) };
    if (open !== null && q.mode === "active") return { pre: `Layer ${open}`, word: null, meta: units(rows.length) };
    if (kind === "attention" && filter === "labelled") return { pre: "Clearest words first", word: null, meta: units(rows.length) };
    if (word) return { pre: "Writes ", word: word.shown, meta: writers?.value ? units(rows.length) : "" };
    if (filter === "labelled") return { pre: whole ? "Labelled in this reply" : "Labelled here", word: null, meta: units(rows.length) };
    return { pre: whole ? "Most active in this reply" : "Most active here", word: null, meta: units(rows.length) };
  });
  const SIDES = { ov: "output", q: "query", k: "key" } as const;
  const headingTip = $derived(kind === "attention" ? attended ? `of ${attended.total.toLocaleString()} ${attended.synthetic === attended.total ? "synthetic " : ""}${SIDES[side]} neurons${attended.synthetic && attended.synthetic < attended.total ? `, ${attended.synthetic.toLocaleString()} of them synthetic` : ""} · values over ${attended.over === "alike" ? "what every channel of its head would have if all were alike" : `each one's ${attended.over} firing on ordinary text`}` : "" : [
    !whole && pop && nLayers ? `of ${(nLayers * (kind === "mlp" ? pop.nNeurons : pop.nHeads)).toLocaleString()} ${kind === "mlp" ? "neurons" : "heads"}` : "",
    data?.scale && scaleText(data.scale.source) ? `values over each unit's ${scaleText(data.scale.source)}` : "",
    data?.scale?.detail ?? "",
  ].filter(Boolean).join(" · "));

  // The selected unit: the one chosen, else the first row; choosing a row picks its layer and kind.
  const selected = $derived(sel ?? rows[0]?.id ?? null);
  const selRef = $derived(selected ? parseUnit(selected) : null);
  // On a phone the detail sits under the list: a chosen row brings it into view.
  let detail: HTMLElement | null = $state(null);
  const phone = new MediaQuery("max-width: 720px");
  function pick(row: Row): void {
    sel = row.id;
    layer = row.layer;
    turnTo(row.kind);
    if (phone.current) {
      void tick().then(() => detail?.scrollIntoView({
        block: "start",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      }));
    }
  }
  /** The kind of unit the room shows, for one that was chosen. */
  function turnTo(own: UnitKind): void {
    if (own === "mlp" || own === "head") kind = own;
    else if (fitsAttention() && (own === "q" || own === "k" || own === "ov" || own === "qk")) { kind = "attention"; if (own !== "qk") side = own; else if (side === "ov") side = "q"; }
  }
  /** A unit chosen in the atlas: it and its layer, the list and the summary left where they are. */
  function pickInAtlas(id: string, L: number): void {
    sel = id;
    layer = L;
    if (open !== null) open = L;
  }
  // A search by ID chooses its unit, as choosing its row does.
  $effect(() => {
    const ref = q.mode === "id" ? q.ref : null;
    if (ref) untrack(() => { sel = ref.id; layer = ref.layer; turnTo(ref.kind); });
  });
  const atLayer = $derived(layer ?? selRef?.layer ?? 0);

  // ---------- the atlas
  /** Every unit of the kind in view, layer by layer: what each came to, or nothing yet. */
  const field = $derived.by<(AtlasField & { known: boolean }) | null>(() => {
    const each = shape?.neurons_per_layer ?? pop?.nNeurons ?? 0;
    if (!atlasOf.every || kind === "head" || !nLayers || (kind === "attention" ? !shape || !hasAttention(shape) : !each)) return null;
    const own = Array.from({ length: nLayers }, (_, L) => kind === "mlp" ? { kind: "mlp" as UnitKind, n: each } : kindsOf(shape!, "attention", L).find((one) => one.kind === side || (one.kind === "qk" && side !== "ov")) ?? { kind: side as UnitKind, n: 0 });
    const peaks = kind === "mlp" ? (whole ? readPeaks(data?.peaks) : new Map((pop?.neurons ?? []).map((values, i) => [peakKey(pop!.layers[i], "mlp"), values]))) : readPeaks(attended?.peaks);
    const layers = own.map(({ kind: made, n }, L) => peaks.get(peakKey(L, made)) ?? new Float32Array(n)), flat = new Float32Array(layers.reduce((n, a) => n + a.length, 0));
    let at = 0;
    for (const a of layers) { flat.set(a, at); at += a.length; }
    return { layers, cuts: peaks.size ? strongCuts(flat) : Array(9).fill(Infinity), name: (L, index) => unitAt(L, own[L].kind, index), known: peaks.size > 0 };
  });
  const showAll = $derived(field !== null);
  const columns = $derived.by((): AtlasBar[][] => {
    if (!nLayers) return [];
    if (showAll) return Array.from({ length: nLayers }, () => []);
    if (kind === "attention") return strongestColumns(attended?.top ?? [], nLayers, attended?.each ?? 40);
    if (kind === "head") {
      return strongestColumns(peaks.filter(t => t.kind === "head"), nLayers, pop?.nHeads ?? Math.max(1, ...peaks.filter(t => t.kind === "head").map(t => t.index + 1)));
    }
    const source = word && q.mode !== "id"
      ? writerRows.map(r => ({ unit: r.id, layer: r.layer, index: parseUnit(r.id)?.index ?? 0, peak: r.value ?? 0 }))
      : peaks.filter(t => t.kind === "mlp" && (filter !== "labelled" || activeRows.some(r => r.id === t.unit && r.label)));
    return strongestColumns(source, nLayers, 40);
  });
  /** What stands there until the atlas comes is as high as it: forty bars and the layers' numbers (UnitAtlas). */
  let atlasWidth = $state(0);
  const ghostHeight = $derived(atlasWidth > 0 && atlasWidth / (nLayers || sessionState.info?.architecture?.layers || 1) < 14 ? 194 : 234);
  const lit = $derived.by((): Set<string> | null => {
    if (q.mode === "id") return q.ref ? new Set([q.ref.id]) : new Set();
    if (q.mode === "word" && kind === "head") return new Set();
    if (q.mode === "word" && kind === "attention") return new Set(rows.map(({ id }) => id));
    return null;
  });
  const rowsPerColumn = $derived(kind === "head" ? Math.max(1, pop?.nHeads ?? Math.max(1, ...columns.map(col => col.length))) : showAll ? (phone.current ? 46 : 60) : Math.max(8, ...columns.map(col => col.length)));
  $effect(() => { if (!showAll) untrack(() => { open = null; }); });
  /** Every unit of the layer that stands by itself, the strongest first. */
  const opened = $derived.by((): Row[] => {
    if (open === null || !field) return [];
    const L = open, values = field.layers[L] ?? new Float32Array(0), fitted = kind === "attention" && golden.has(L), told = new Map(attentionRows.filter((r) => r.layer === L).map((r) => [r.id, r]));
    return Array.from(values.keys()).sort((a, b) => Math.abs(values[b]) - Math.abs(values[a]) || a - b).map((index) => {
      const id = field.name(L, index), pole = values[index] < 0 ? "-" as const : "+" as const;
      return told.get(id) ?? { id, layer: L, kind: parseUnit(id)!.kind, value: field.known ? values[index] : null, label: null, pole, fitted };
    });
  });
  const oneLayer = $derived(open !== null && field ? { layers: [field.layers[open]], cuts: field.cuts, name: (_: number, index: number) => field.name(open!, index) } : null);
  function step(by: number): void { if (open !== null) { open = Math.max(0, Math.min(nLayers - 1, open + by)); layer = open; } }
  const hits = $derived(showAll
    ? (q.mode === "id" ? (q.ref ? [q.ref] : []) : q.mode === "word" ? rows.flatMap((r) => parseUnit(r.id) ?? []) : [])
      .filter((one) => (open === null || one.layer === open) && field?.name(one.layer, one.index) === one.id).map(({ layer, index }) => ({ layer: layer - (open ?? 0), index }))
    : []);
  const pin = $derived(showAll && selRef && (open === null || selRef.layer === open) && field?.name(selRef.layer, selRef.index) === selRef.id ? { layer: selRef.layer - (open ?? 0), index: selRef.index } : null);

  const subset = $derived.by(() => {
    if (showAll) return open !== null ? `all ${field!.layers[open].length.toLocaleString()} in the order of their numbers` : `all ${Math.max(...field!.layers.map((values) => values.length)).toLocaleString()} a layer, in the order of their numbers`;
    if (!pop) return "";
    if (kind === "head") return `all ${pop.nHeads} heads a layer`;
    if (kind === "attention") return attended ? `the ${attended.each} most active of ${attended.channels.toLocaleString()} a layer` : "";
    const n = pop.nNeurons.toLocaleString();
    if (word && q.mode !== "id") return `the clearest writers of ${n} a layer`;
    if (filter === "labelled") return `the labelled of ${n} a layer`;
    return `the 40 most active of ${n} a layer`;
  });
  const layerFact = $derived.by(() => {
    const values = kind === "head" ? pop?.heads[atLayer] : field?.known ? field.layers[atLayer] : kind === "mlp" ? pop?.neurons[atLayer] : undefined;
    if (kind === "attention") return `L${atLayer}`;
    if (!values) return "";
    if (word && kind === "mlp" && q.mode !== "id") {
      // Until the search answers there is no count to state.
      if (!writers?.value) return "";
      const n = writerRows.filter(r => r.layer === atLayer).length;
      return `L${atLayer} · ${n} write ${tokenParts(word.shown).lead ? "·" : ""}${tokenParts(word.shown).text}`;
    }
    let n = 0;
    for (const v of values) if (Math.abs(v) >= FIRES_AT) n += 1;
    return `L${atLayer} · ${n.toLocaleString()} of ${values.length.toLocaleString()} active ${whole ? "in this reply" : "here"}`;
  });

  function onKey(event: KeyboardEvent): void {
    if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, [contenteditable='true']")) return;
    event.preventDefault();
    search?.focus();
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="dw-room units">
  {#if !available}
    <div class="dw-empty"><span class="head">Units</span><p>This runtime does not read neurons and heads.</p></div>
  {:else}
    <TokenStrip />
    <div class="tools">
      <Segmented label="Units" value={kind} onchange={(v) => { kind = v; if (v !== "mlp" && filter === "writes") filter = "active"; sel = null; }} options={[{ value: "mlp", label: "Neurons" }, ...(fitsAttention() ? [{ value: "attention" as const, label: "Attention" }] : []), { value: "head", label: "Heads" }]} />
      {#if kind === "attention"}
        <Segmented label="Which side of attention" value={side} onchange={(v) => { side = v; sel = null; }}
          options={[{ value: "ov", label: "Output", hint: "What was carried to it" }, { value: "q", label: "Query", hint: "What it looked for" }, { value: "k", label: "Key", hint: "What later tokens found it by" }]} />
      {/if}
      <div class="search" data-catch>
        <Icon name="search" size={18} />
        <label class="sr-only" for="unit-q">Search units</label>
        <input id="unit-q" type="search" autocomplete="off" spellcheck="false" bind:this={search} value={query}
          placeholder={asked} use:hint={asked}
          oninput={(e) => typed((e.currentTarget as HTMLInputElement).value)}
          onkeydown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape" && query) { e.preventDefault(); clear(); } }} />
        {#if query}
          <button type="button" class="clear" aria-label="Clear the search" onclick={clear}><Icon name="close" /></button>
        {:else}
          <kbd aria-hidden="true">/</kbd>
        {/if}
      </div>
    </div>

    {#if runtimeClient.platonic}<CircuitTransfer service={runtimeClient.platonic} {selected} />{/if}
    <section class="atlas-sec" aria-label="Atlas" bind:clientWidth={atlasWidth}>
      <div class="over">
        <span class="ah">
          {#if focusToken && (kind === "head" || atlasOf.every || !word)}<span class="head" data-tip={subset || undefined}>At <Token token={focusToken.token} /></span>{:else if word && !showAll}<span class="head" data-tip={subset || undefined}>Writes <Token token={word.shown} /></span>{:else if whole && data}<span class="head" data-tip={subset || undefined}>This reply, at each unit's peak</span>{:else if showAll}<span class="head" data-tip={subset || undefined}>{open !== null ? "Every unit of this layer" : "Every unit of the model"}</span>{/if}
          <span class="meta"><MorphText text={layerFact} /></span>
        </span>
        <span class="turn">
          {#if open !== null}
            <IconButton icon="left" label="The layer before" disabled={open === 0} onclick={() => step(-1)} /><IconButton icon="right" label="The layer after" disabled={open === nLayers - 1} onclick={() => step(1)} />
            <button type="button" class="dw-quiet" onclick={() => { open = null; }}>All layers</button>
          {:else}
            {#if kind !== "head" && (target || showAll)}
              <Segmented label="Which neurons" value={atlasOf.every ? "all" : "strongest"} onchange={(v) => (atlasOf.every = v === "all")}
                options={[{ value: "all", label: "All", hint: "Every one of every layer, in the order of their numbers" }, { value: "strongest", label: "Strongest", hint: "The 40 strongest of each layer" }]} />
            {/if}
            {#if showAll && nLayers > 1}<button type="button" class="dw-quiet" onclick={() => { open = atLayer; layer = atLayer; }}>Open layer {atLayer}</button>{/if}
          {/if}
        </span>
      </div>
      {#if coming}<ReadingData />{/if}
      {#if oneLayer && open !== null}
        <UnitAtlas from={atlasWidth} first={open} of={nLayers} columns={[[]]} rows={rowsPerColumn} {lit} selected={selected} layer={open} onlayer={() => {}} onunit={pickInAtlas}
          field={oneLayer} {hits} {pin} gold={kind === "attention" ? (L) => golden.has(L) : null} label="Layer {open}" />
      {:else if columns.length > 0 && (target || showAll)}
        <UnitAtlas from={atlasWidth} {columns} rows={rowsPerColumn} {lit} selected={selected} layer={atLayer} onlayer={(L) => (layer = L)} onunit={pickInAtlas}
          {field} {hits} {pin} gold={kind === "attention" ? (L) => golden.has(L) : null} label="Layers" />
      {:else if (kind === "attention" ? heeding : loading)?.status === "error"}
        <div class="dw-row"><span class="meta">{(kind === "attention" ? heeding : loading)?.error}</span>{#if !(kind === "attention" ? heeding : loading)?.never}<button type="button" class="dw-text" onclick={retryUnits}>Try again</button>{/if}</div>
      {:else if unreachable}
        <div class="ghost-atlas none"><span class="meta">This token has no replay record.</span></div>
      {:else if !target}
        <div class="ghost-atlas none">
          <span class="head">No reply yet</span>
          <p class="meta">Send a message to map active neurons across layers, or search a word or neuron ID (like {like}) above.</p>
          <button type="button" class="dw-quiet" onclick={() => goto("workbench")}>Workbench<Icon name="right" /></button>
        </div>
      {:else}
        <div class="ghost-atlas" aria-hidden="true" style:height="{ghostHeight}px"></div>
      {/if}
    </section>

    <div class="below">
      <section class="list" aria-label="Results">
        {#if target && open === null && q.mode === "active" && (kind !== "head" || bound)}
          <Segmented label="Units shown" value={filter} onchange={(v) => (filter = v)}
            options={[{ value: "active", label: kind === "attention" ? "Strongest first" : "Active here" }, ...(kind === "mlp" ? [{ value: "writes" as const, label: "Writes a word" }] : []), ...(kind === "attention" ? [{ value: "labelled" as const, label: "Clearest first", hint: "The ones whose words have the most in common" }] : bound ? [{ value: "labelled" as const, label: "Labelled", hint: "The ones Neuron Lens has a label for" }] : [])]} />
        {/if}
        <div class="dw-sec-head">
          <span class="head">{heading.pre}{#if heading.word !== null}<Token token={heading.word} />{/if}</span>
          <span class="meta" data-tip={headingTip || undefined}>{heading.meta}</span>
        </div>
        {#if visible.length > 0}
          <div class="rows">
            {#each visible as r (r.id)}
              {@const tint = (r.fitted ? depthTint2 : depthTint)(nLayers > 1 ? r.layer / (nLayers - 1) : null) ?? undefined}
              <button type="button" class="row" class:marked={kind === "attention"} aria-pressed={r.id === selected}
                style:--tint={tint} onclick={() => pick(r)}>
                <span class="uid">{#if kind === "attention"}<UnitMark kind={r.kind} tint={tint ?? "var(--tint)"} fitted={r.fitted} size={10} />{/if}{unitTitle(r.id)}</span>
                <span class="ulabel" class:loose={r.loose}>{r.label ?? labels.label(r.id, r.kind, isPoled(r.kind) ? r.pole : null)?.text ?? ""}</span>
                <span class="meter" class:neg={(r.value ?? 0) < 0}><i style:width="{Math.round((Math.abs(r.value ?? 0) / top) * 100)}%"></i></span>
                <span class="uval">{r.value === null ? "–" : signed(r.value)}</span>
              </button>
            {/each}
          </div>
        {:else if unitsState.unread || coming}
          <!-- (The atlas says why, and how far they are.) -->
        {:else if rowsError}
          <div class="dw-row"><span class="meta">{rowsError}</span>{#if !rowsFrom?.never}<button type="button" class="dw-text" onclick={retryUnits}>Try again</button>{/if}</div>
        {:else if !target && q.mode === "active"}<p class="meta none">Nothing has fired yet. Send a message to see which of them do, or press any of them.</p>
        {:else if rowsLoading}
          <div class="ghost-rows" aria-hidden="true">{#each [0, 1, 2, 3] as k (k)}<i></i>{/each}</div>
        {:else if q.mode === "id"}
          <p class="meta none">{missing ?? `No unit ${committed.trim()}`}</p>
        {:else if word}
          <p class="meta none">No unit writes <Token token={word.shown} /></p>
        {:else if kind === "attention"}
          <p class="meta none">{attended?.read === 0 ? "Nothing has looked back at this token yet" : q.mode === "word" ? "None of the strongest here is told by that word" : filter === "labelled" ? "None of these is told by words" : "No neuron fired here"}</p>
        {:else if data}
          <p class="meta none">{filter === "labelled" ? "No unit here has a label" : kind === "head" ? "No head wrote here" : "No neuron fired here"}</p>
        {/if}
        <div class="split">
          {#if rows.length > shown}<button type="button" class="dw-text" onclick={() => (shown += open !== null ? 100 : 16)}>{(rows.length - shown).toLocaleString()} more</button>{/if}
          {#if credit}<span class="meta credit">{credit}</span>{:else if catalogMissing}
            <button type="button" class="dw-text credit link" onclick={() => goto("artifacts", "units")}>Unit catalog<Icon name="right" /></button>
          {/if}
        </div>
      </section>

      {#if selected}
        <section class="one" aria-label="Selected unit" bind:this={detail}><UnitView id={selected} lean={rows.find((r) => r.id === selected)?.pole ?? null} /></section>
      {/if}
    </div>
  {/if}
</div>

<style>
  .units { gap: var(--s6); }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s3); }
  .search { flex: 1 1 320px; display: flex; align-items: center; gap: var(--s2); min-width: 0; height: 44px; padding: 0 var(--s2) 0 var(--s4); border-radius: var(--r-pill); background: var(--wash); color: var(--ink3); transition: background-color var(--fast) var(--ease); }
  .search:focus-within { background: var(--wash2); }
  .search input { flex: 1 1 auto; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0; background: transparent; color: var(--ink); font: var(--type-body); }
  .search input::placeholder { color: var(--ink3); }
  .search input::-webkit-search-cancel-button { display: none; }
  .search kbd { display: grid; place-items: center; min-width: 24px; height: 24px; margin-right: var(--s2); border-radius: var(--r-chip); background: var(--paper); color: var(--ink3); font: var(--type-meta); }
  .clear { display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: var(--r-pill); background: transparent; color: var(--ink3); cursor: pointer; transition: color var(--fast) var(--ease), background-color var(--fast) var(--ease); }
  .clear:hover { color: var(--ink); background: var(--paper); }

  .atlas-sec { display: grid; gap: var(--s3); min-width: 0; }
  .ah { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--s1) var(--s3); min-width: 0; }
  .over { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--s2) var(--s4); min-height: 40px; }
  .turn { display: flex; align-items: center; gap: var(--s2); }
  .ghost-atlas { display: grid; place-items: center; height: 214px; border-radius: var(--r-box); background: var(--wash); }
  .ghost-atlas.none { padding: var(--s4); }

  .below { display: grid; grid-template-columns: minmax(340px, 5fr) minmax(0, 8fr); align-items: start; gap: var(--s7); }
  /* The list stays beside the unit it opened, however long that is, so the next one is a press away. */
  .list > :global(.seg) { align-self: start; }
  .list { container-type: inline-size; position: sticky; top: var(--s4); min-width: 0; display: flex; flex-direction: column; gap: var(--s3); max-height: calc(100dvh - 2 * var(--s4)); }
  .rows { flex: 0 1 auto; display: grid; align-content: start; gap: 2px; min-height: 0; overflow-y: auto; scrollbar-width: thin; }
  .row { display: grid; grid-template-columns: 78px minmax(0, 1fr) 44px 40px; gap: var(--s3); align-items: center; min-height: 52px; padding: 6px var(--s3); border: 0; border-radius: var(--r-box); background: transparent; color: inherit; text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .row:hover { background: var(--wash); }
  .row[aria-pressed="true"] { background: var(--wash2); }
  .row:active { scale: 0.99; }
  .uid { color: var(--ink); font: 600 14px/20px var(--display); letter-spacing: -0.01em; white-space: nowrap; }
  .marked { grid-template-columns: 106px minmax(0, 1fr) 44px 40px; }
  .marked .uid { display: flex; align-items: center; gap: 8px; }
  .marked .uid > :global(.mark) { justify-self: center; margin: 0 1px; }
  .ulabel.loose { color: var(--ink3); }
  .ulabel { min-width: 0; color: var(--ink2); font: var(--type-small); overflow-wrap: anywhere; }
  .row[aria-pressed="true"] .ulabel { color: var(--ink); }
  .meter { position: relative; height: 4px; border-radius: 2px; background: var(--wash2); }
  .row[aria-pressed="true"] .meter { background: var(--paper); }
  .meter > i { position: absolute; top: 0; bottom: 0; left: 0; border-radius: 2px; background: var(--tint); transition: width var(--glide) var(--ease); }
  .meter.neg > i { background: var(--ink3); opacity: 0.6; }
  .uval { color: var(--ink2); font: var(--type-meta); font-variant-numeric: tabular-nums; text-align: right; }
  .split { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
  .split .credit { margin-left: auto; }
  .link { display: inline-flex; align-items: center; gap: var(--s1); min-height: 36px; }
  .link:hover { color: var(--ink); }
  .none { margin: 0; padding: var(--s2) var(--s3); }
  .ghost-rows { display: grid; gap: 2px; }
  .ghost-rows > i { display: block; height: 36px; border-radius: var(--r-box); background: var(--wash); }

  .one { min-width: 0; scroll-margin-top: var(--s4); }
  /* (A label is read whole: where there is no room beside the name it goes under it.) */
  @container (max-width: 480px) {
    .row { grid-template-columns: minmax(0, 1fr) 44px 40px; gap: 2px var(--s2); padding: 9px var(--s3); }
    .row .ulabel { grid-area: 2 / 1 / 3 / 4; }
    .row .ulabel:empty { display: none; }
  }
  @media (max-width: 1080px) { .below { grid-template-columns: minmax(0, 1fr); } .list { position: static; max-height: none; } }

  /* Phone sizes and touch: every target 44 px (a token's bar is a column of the strip, so the strip
   * grows instead), and no key hint where there is no keyboard. */
  @media (max-width: 720px), (pointer: coarse) {
    .row { min-height: 44px; }
    .clear { width: 44px; height: 44px; }
    .split .dw-text { min-height: 44px; }
  }
  @media (max-width: 520px) {
    .tools > :global(.seg) { width: 100%; }
    .tools > :global(.seg button) { flex: 1 1 auto; min-width: 0; padding: 0 var(--s2); }
  }
  @media (pointer: coarse) {
    .search kbd { display: none; }
  }
</style>
