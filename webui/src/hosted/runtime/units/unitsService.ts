// The worker side of drowse 6.0's units members (`instruments.tokenAnatomy`, `tokenAttention`, `unitActivity`,
// `unitRead`, `unitTop`, `unitFind`, `unitCatalog`, `unitLabels`, `unitCatalogEntry`, `lensGrid`, `headPattern`): request parsing as native's
// routes do it, the host ports over the loaded model's block-sites backend, B6's packs, and
// the loom's node replays. A model without unit sites answers native's 422 refusal.
import type { SerializedMahalanobisWhitener } from "../../fitting/workerContracts";
import type { ScalarReadingJSON } from "../../../lib/types";
import type { RuntimeProgressEvent } from "../../../lib/runtime/contracts";
import {
  f32Tensor,
  u32Tensor,
  UnsupportedBlockError,
  type BlockSitesLensLayer,
  type BlockSitesResident,
  type BrowserBlockSitesBackend,
  type LensInput,
  type LensSite,
} from "../modelBackend";
import { layerSpec, type BlockSpec } from "./blockSpec";
import type { ReplayProgram } from "./replayProgram";
import { checkAnatomyOptions, tokenAnatomy, warmAnatomy, type AnatomyForward } from "./anatomy";
import { checkAttentionOptions, tokenAttention, type AttentionFits, type HeldKeys } from "./attention";
import { checkCircuitKnobs, circuit, type CircuitKnobs, type CommonWords } from "./circuit";
import { attentionActivity, checkAttentionKind } from "./attentionActivity";
import { askedWith, requireFitted, siteTraces, tracedBy, writeOf, type FittedUnit, type SiteUnit } from "./fittedUnits";
import { DEFAULT_LENS_BAND, LENS_CHUNK, round6, type LensBand, type LensFamilyName, type UnitsEmbeddings, type UnitsLens, type UnitsReadContext } from "./lensReads";
import { readActivations } from "./activations";
import { checkGridKnobs, headPattern, lensGrid, type LensGridKnobs } from "./lensGrid";
import { checkActivityOptions, readOn, unitActivity, type HeldActivity, type NodeReplayForward } from "./nodeReplay";
import { noLensText } from "./referenceContext";
import { readingScales, type UnitScales, type UnitStatistics } from "./scales";
import { parseLayerSelector, resolveModelLayers, type LayerSelector } from "../steeringExpression";
import { slensAtomDirections } from "./slens";
import { centreDigest } from "./probeDigest";
import { lensProbeReadings, slensReadings, UNIT_MEAN_FOOTPRINT_Z, type LensProbe } from "./replayProbes";
import { unitTapScale, type BrowserUnitProgramSource } from "./unitProgram";
import {
  layerRequest,
  namesFittableUnit,
  namesPushableUnit,
  parseUnit,
  unitCatalogStatus,
  unitName,
  UnitReader,
  UnitRequestError,
  type MatchUnitRef,
  type OwnUnitRef,
  type UnitLayerArtifacts,
} from "./unitReader";
import { fetchNeuronLensLabels } from "./neuronLensLabels";
import { fetchUnitCatalogEntry } from "./neuronLensEntry";

export const UNITS_SERVICE_METHODS = Object.freeze([
  "tokenAnatomy",
  "tokenAttention",
  "unitActivity",
  "unitRead",
  "unitTop",
  "unitFind",
  "unitCatalog",
  "unitLabels",
  "unitCatalogEntry",
  "lensGrid",
  "circuit",
  "headPattern",
  "activations",
] as const);
export type UnitsServiceMethod = (typeof UNITS_SERVICE_METHODS)[number];

export function isUnitsServiceMethod(method: string): method is UnitsServiceMethod {
  return (UNITS_SERVICE_METHODS as readonly string[]).includes(method);
}

/** Members that read the catalog alone, so they never wait for the model. */
export function readsCatalogOnly(method: UnitsServiceMethod): boolean {
  return method === "unitCatalog" || method === "unitLabels" || method === "unitCatalogEntry";
}

/** A unit as the catalog names it. */
function catalogRef(name: string, spec: BlockSpec, layers: number) {
  const ref = parseUnit(name, spec, layers);
  return { unit: unitName(ref), ...ref };
}

/** Units one `unitLabels` request may name (native `MAX_LABEL_UNITS`). */
export const MAX_LABEL_UNITS = 128;

/** One family's lens as a pack holds it: its sites and layers, each matrix fetched (and made
 *  resident) on first read (PLAN: full-depth packs sharded per layer). */
export interface UnitsPackLens {
  /** The source label the anatomy's binding names (`local:r`, a pack id). */
  readonly source: string;
  /** Native `lens_identity(sidecar)` (the pack registry's `lensIdentity(manifest)`): what an
   *  `slens/` probe's digest binds. */
  readonly identity: string;
  readonly sites: readonly LensSite[];
  layers(site: LensSite): readonly number[];
  /** Whether the pack holds a matrix per input (v8); otherwise one serves both. */
  readonly split: boolean;
  /** `[d, d]` fp32 (`J_L` or `K_L`) for `input`. `keep` false: the reader keeps its own copy. */
  fetch(site: LensSite, layer: number, input: LensInput, keep?: boolean): Promise<Float32Array>;
}

/** What B6's packs give the units members (core pack: statistics, means, whitener; lens
 *  packs; the units-reads pack: per-layer artifacts keyed as native `population_artifacts`). */
export interface UnitsPackSource {
  readonly band: LensBand;
  statistics(): Promise<{ statistics: UnitStatistics | null; absent: string | null }>;
  means(): Promise<{ out: Float32Array | null; mid: Float32Array | null }>;
  lens(family: LensFamilyName): UnitsPackLens | null;
  /** The S embedding statistics (S pack): `mean_E`, `Σ_E`, the mask bitmap and its record. */
  embeddingStatistics(): Promise<{
    meanE: Float32Array;
    sigmaE: Float32Array;
    mask: Uint32Array;
    /** `s_E`, the factor the model applies to an embedding row on lookup. */
    embeddingScale?: number;
    source: string;
    detail: string;
    /** Native `LensInstrument._mask_digest()`: the first 16 hex of sha256 over the counts
     *  (int64 LE) and `|{min_count}`, or `"tokenizer"` without counts. */
    maskDigest: string;
  }>;
  /** One layer's `reads` or `contrast` artifacts (the contrast only `hide_hubs` reads). */
  layerArtifacts(layer: number, part: "reads" | "contrast"): Promise<UnitLayerArtifacts>;
  /** The neurons fitted to the model's attention (absent: a source without any). */
  readonly attention?: AttentionFits;
  /** `‖Nᵀ w‖²` over the null basis. */
  nullProjection(w: Float32Array): Promise<number>;
  headKeptIds(): Promise<Int32Array>;
  /** Whether the model's catalog entry offers a `kind` pack, installed or not (absent: a source
   *  with no catalog behind it, read as offered). */
  offersPack?(kind: "jlens" | "slens" | "units"): boolean;
  whitener(layer: number): Promise<SerializedMahalanobisWhitener | null>;
}

/** A loom node's producing forward, as the loom renders it (`TokenReplayer.forward`). */
export interface UnitsNodeReplay<P = ReplayProgram> {
  readonly forward: AnatomyForward;
  /** The program the node ran under (null: unsteered, or `steered: false`). */
  readonly program: P | null;
  readonly steering: string | null;
  readonly canThink: boolean;
}

export interface UnitsNodeReplayPort<P = ReplayProgram> {
  /** The forward producing `rawIndex` of `nodeId` (its last row when null: the whole node). */
  nodeForward(
    nodeId: string,
    rawIndex: number | null,
    options: { steered: boolean; raw: boolean; label: string; produced: boolean },
  ): Promise<UnitsNodeReplay<P>>;
}

export interface BrowserUnitsServiceOptions {
  readonly modelId: string;
  readonly blockSites: () => BrowserBlockSitesBackend;
  readonly packs: () => UnitsPackSource | null;
  /** Each id's own text (native `tokenizer.decode([id])`). */
  readonly tokenTexts: (tokenIds: readonly number[]) => Promise<string[]>;
  /** `slens/`-family token resolution (`resolve_token(word, family="S")`). */
  readonly resolveToken: (word: string) => Promise<number>;
  /** The ids the model reads for a text of its own, no chat around it (absent: only nodes are read). */
  readonly textIds?: (text: string) => Promise<readonly number[]>;
  /** A steerable selector to its per-layer directions (`find`'s selector). */
  readonly resolveSelector?: (selector: string) => Promise<ReadonlyMap<number, Float32Array>>;
  readonly replay: () => UnitsNodeReplayPort | null;
  /** The compiler's unit source on a model without unit sites (its unit atoms compile from the
   *  core pack and the weights alone); absent, such a model's unit atoms refuse. */
  readonly fallbackUnitSource?: () => Promise<BrowserUnitProgramSource>;
}

function badRequest(message: string): UnitRequestError {
  return new UnitRequestError("RequestError", message);
}

function optionalRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) throw badRequest(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function integer(value: unknown, fallback: number, label: string): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw badRequest(`${label} must be an integer`);
  return value;
}

function bool(value: unknown, fallback: boolean, label: string): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "boolean") throw badRequest(`${label} must be a boolean`);
  return value;
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim() === "") throw badRequest(`${label} must be a non-empty string`);
  return value;
}

/** The units routes' `layers` (native `_layers`/`_parse_layers`: `parse_layer_selector` with
 *  `sample` allowed, a malformed selector a 400). */
export function routeLayerSelector(value: unknown): LayerSelector {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw badRequest("layers must be a layer selector string");
  return layerRequest(() => parseLayerSelector(value, true));
}

/** What a device short of memory gives its lens matrices. Elsewhere every matrix a read has used stays: a word's
 *  reading goes through all of them, so one that was let go is fetched and uploaded again for the next word. */
const LENS_BUDGET_BYTES = 640 * 1024 * 1024;

/** How many of a lens's matrices may be resident at once. Never fewer than one site's layers and a transport chunk:
 *  a read over every layer (`sOutLayers`) holds them all together, and must not be handed one that was released. */
export function residentLensLimit(lens: Pick<UnitsPackLens, "sites" | "layers">, matrixBytes: number, scarce: boolean): number {
  if (!scarce) return Infinity;
  const together = Math.max(0, ...lens.sites.map((site) => lens.layers(site).length)) + 8;
  return Math.max(16, together, Math.floor(LENS_BUDGET_BYTES / matrixBytes));
}

let handheld = false;
/** What the page has found out about the device the model is on. (A worker on an iPad sees a Mac.) */
export function modelOn(runtimeClass: string | undefined): void { handheld = runtimeClass === "apple-mobile-webkit"; }
/** A phone, a tablet, or a computer with 4 GB or less. (Safari and Firefox don't say how much there is.) */
function scarceMemory(): boolean {
  if (typeof navigator === "undefined") return false;
  if (handheld) return true;
  const gigabytes = (navigator as { deviceMemory?: number }).deviceMemory;
  return gigabytes === undefined ? /iPhone|iPad|Android|Mobile/u.test(navigator.userAgent) : gigabytes <= 4;
}

/** GPU-resident lens matrices over a pack lens, uploaded on first read. */

export function residentLens(
  backend: BrowserBlockSitesBackend,
  family: LensFamilyName,
  lens: UnitsPackLens,
  d: number,
  track: (upload: Promise<BlockSitesResident>) => void = () => undefined,
  untrack: (upload: Promise<BlockSitesResident>) => void = () => undefined,
  scarce = scarceMemory(),
): UnitsLens {
  const maxResident = residentLensLimit(lens, Math.max(1, d * d * 4), scarce);
  const resident = new Map<string, Promise<BlockSitesLensLayer>>();
  const evictIfNeeded = () => {
    while (resident.size > maxResident) {
      const oldestKey = resident.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = resident.get(oldestKey)!;
      resident.delete(oldestKey);
      untrack(oldest);
      void oldest.then((handle) => backend.release(handle).catch(() => undefined), () => undefined);
    }
  };
  return {
    family,
    sites: lens.sites,
    layers: (site) => lens.layers(site),
    stays: !scarce,
    matrix(site, layer, input) {
      // One upload where one matrix serves both inputs.
      const key = `${site}:${lens.split ? input : "write"}:${layer}`;
      let found = resident.get(key);
      if (found) {
        // Refresh LRU order.
        resident.delete(key);
        resident.set(key, found);
        return found;
      }
      found = lens.fetch(site, layer, input, scarce).then((matrix) =>
        backend.uploadLensLayer(family === "R" ? "r" : "s", site, layer, f32Tensor(matrix, [d, d])));
      resident.set(key, found);
      track(found);
      found.catch(() => {
        if (resident.get(key) === found) resident.delete(key);
        untrack(found!);
      });
      evictIfNeeded();
      return found;
    },
  };
}

/** How far a token's anatomy is from being read, as a token readout says it: the lens files on
 *  their way to the device's disk (bytes), then their matrices on the way to its GPU. */
export function anatomyProgress(nodeId: unknown, rawIndex: unknown, phase: "fetching" | "loading", completed: number, total: number) {
  return {
    kind: "token_readout",
    family: "lens",
    nodeId,
    rawIndex,
    phase,
    completed,
    total,
    progress: total === 0 ? 1 : completed / total,
    message: phase === "fetching" ? "Downloading the lenses" : "Loading the lenses",
  };
}

/** How far a unit's layer files are on their way to the device (bytes). */
export function unitReadProgress(unit: string, completed: number, total: number) {
  return {
    kind: "unit_read",
    family: "lens",
    unit,
    phase: "fetching" as const,
    completed,
    total,
    progress: total === 0 ? 1 : completed / total,
    message: "Downloading the lenses",
  };
}

/** The units members over one loaded model. */
export class BrowserUnitsService {
  private session: {
    backend: BrowserBlockSitesBackend;
    packs: UnitsPackSource;
    context: UnitsReadContext;
    reader: UnitReader;
    spec: BlockSpec;
    scales: UnitScales | null;
    /** The neurons fitted to the model's attention. */
    fits: AttentionFits;
    sources: Record<LensFamilyName, string | null>;
    /** Every resident this session uploaded (lens matrices, embedding statistics). */
    residents: Set<Promise<BlockSitesResident>>;
    /** What a token's reading keeps on the device and is not there yet, and how much there is of it. */
    ahead: (() => Promise<unknown>)[];
    kept: number;
    activity: HeldActivity;
    /** The keys and values of the reply a word's attention was last read in. */
    keys: HeldKeys;
    common: CommonWords;
    /** The whole reply a word was last read in. */
    reading: (() => Promise<UnitsNodeReplay>) | null;
  } | null = null;
  private openPromise: Promise<NonNullable<BrowserUnitsService["session"]>> | null = null;

  constructor(private readonly options: BrowserUnitsServiceOptions) {}

  /** Live block sites and matching neutral statistics for portable circuit profiles. */
  async circuitSites() {
    const { backend, spec, packs, context } = await this.open();
    const { statistics } = await packs.statistics();
    if (!statistics || !backend.ovContributions) throw new UnsupportedBlockError("Circuit transfer needs neutral attention statistics and OV reads");
    return { backend, spec, statistics, width:context.hiddenSize };
  }

  /** Drop every cached read and release the session's residents (a model or pack change). */
  async reset(): Promise<void> {
    this.openPromise = null;
    const session = this.session;
    this.session = null;
    if (session === null) return;
    const settled = await Promise.allSettled(session.residents);
    for (const result of settled) {
      if (result.status !== "fulfilled") continue;
      // A release that fails (the model went with its residents) has nothing left to free.
      await session.backend.release(result.value).catch(() => undefined);
    }
  }

  /** Native's 422 for a model without unit sites, or the unavailable surface. */
  private requireUnits(): { backend: BrowserBlockSitesBackend; spec: BlockSpec } {
    const backend = this.options.blockSites();
    const capabilities = backend.capabilities();
    if (capabilities === null) {
      throw new UnsupportedBlockError("the loaded model's engine does not serve unit sites");
    }
    if (capabilities.blockSpec === null) throw new UnsupportedBlockError(capabilities.unitRefusal!);
    return { backend, spec: capabilities.blockSpec };
  }

  private async open() {
    const { backend, spec } = this.requireUnits();
    if (this.session !== null && this.session.backend === backend) return this.session;
    if (this.openPromise !== null) return this.openPromise;
    const opening = (async () => {
      const packs = this.options.packs();
      if (packs === null) {
        throw Object.assign(new Error("The units pack for this model is not installed"), {
          code: "UNITS_PACK_UNAVAILABLE",
          status: 503,
          recoverable: true,
        });
      }
      const capabilities = backend.capabilities()!;
      const d = capabilities.hiddenSize;
      const { statistics, absent } = await packs.statistics();
      const scales = statistics === null ? null : readingScales(statistics, spec, capabilities.layerCount);
      const means = await packs.means();
      const residents = new Set<Promise<BlockSitesResident>>();
      const track = (upload: Promise<BlockSitesResident>) => {
        residents.add(upload);
      };
      const untrack = (upload: Promise<BlockSitesResident>) => {
        residents.delete(upload);
      };
      const lensOf = (family: LensFamilyName) => {
        const lens = packs.lens(family);
        return lens === null ? null : residentLens(backend, family, lens, d, track, untrack);
      };
      const published = { R: packs.offersPack?.("jlens") ?? true, S: packs.offersPack?.("slens") ?? true };
      let embeddings: Promise<UnitsEmbeddings> | null = null;
      const context: UnitsReadContext = {
        backend,
        modelId: this.options.modelId,
        nLayers: capabilities.layerCount,
        hiddenSize: d,
        vocabSize: capabilities.vocabSize,
        band: packs.band ?? DEFAULT_LENS_BAND,
        r: lensOf("R"),
        s: lensOf("S"),
        noLens: { R: noLensText("R", this.options.modelId, published.R), S: noLensText("S", this.options.modelId, published.S) },
        lensPublished: published,
        means,
        tokenTexts: this.options.tokenTexts,
        embeddings() {
          embeddings ??= (async () => {
            const value = await packs.embeddingStatistics();
            const statistics = {
              meanE: f32Tensor(value.meanE, [d]),
              sigmaE: f32Tensor(value.sigmaE, [d, d]),
              mask: u32Tensor(value.mask, [value.mask.length]),
            };
            const keep = new Uint8Array(capabilities.vocabSize);
            for (let v = 0; v < keep.length; v += 1) keep[v] = (value.mask[v >>> 5] >>> (v & 31)) & 1;
            const kept = Int32Array.from([...keep.keys()].filter((v) => keep[v]));
            const upload = backend.uploadEmbeddingStatistics(statistics);
            track(upload);
            return {
              resident: await upload,
              statistics,
              kept,
              keep,
              mask: { source: value.source, detail: value.detail, kept: kept.length },
            };
          })();
          embeddings.catch(() => {
            embeddings = null;
          });
          return embeddings;
        },
      };
      const ahead = [context.r, context.s].flatMap((lens) => !lens?.stays ? [] : lens.sites.flatMap((site) =>
        lens.layers(site).map((layer) => (): Promise<unknown> => lens.matrix(site, layer, "write"))));
      if (context.s?.stays) ahead.push(() => context.embeddings());
      const fits: AttentionFits = packs.attention ?? { source: null, layers: () => [], layer: async () => null, matches: () => [], match: async () => null };
      const reader = new UnitReader({
        context,
        spec,
        fits,
        artifacts: {
          statistics,
          statisticsAbsent: absent,
          scales,
          layer: (layer, part) => packs.layerArtifacts(layer, part),
          nullProjection: (w) => packs.nullProjection(w),
          headKeptIds: () => packs.headKeptIds(),
          whitener: (layer) => packs.whitener(layer),
        },
        resolveToken: this.options.resolveToken,
        ...(this.options.resolveSelector ? { resolveSelector: this.options.resolveSelector } : {}),
      });
      this.session = {
        backend,
        packs,
        context,
        reader,
        spec,
        scales,
        fits,
        sources: { R: packs.lens("R")?.source ?? null, S: packs.lens("S")?.source ?? null },
        residents,
        ahead,
        kept: ahead.length,
        activity: { of: null },
        keys: { of: null },
        common: { of: null },
        reading: null,
      };
      return this.session;
    })();
    this.openPromise = opening;
    try {
      return await opening;
    } finally {
      if (this.openPromise === opening) this.openPromise = null;
    }
  }

  /** Put up to `count` more of what a token's reading goes through on the device. How much of it is
   *  there, of how much; nothing where a device is too short of memory to keep it. */
  async prepare(count: number, onProgress: (loaded: number, total: number) => void = () => undefined): Promise<{ loaded: number; total: number }> {
    const session = await this.open();
    let left = count;
    let loading = 0;
    const loaded = () => session.kept - session.ahead.length - loading;
    const next = async (): Promise<void> => {
      while (left > 0 && session.ahead.length > 0) {
        left -= 1;
        loading += 1;
        const load = session.ahead.shift()!;
        try {
          await load();
        } catch (error) {
          session.ahead.unshift(load);
          throw error;
        } finally {
          loading -= 1;
        }
        onProgress(loaded(), session.kept);
      }
    };
    await Promise.all(Array.from({ length: LENS_CHUNK }, next));
    return { loaded: loaded(), total: session.kept };
  }

  /** Do once what only a session's first reading waits on (`warmAnatomy`). */
  async warm(): Promise<void> {
    const session = await this.open();
    if (session.kept > 0) await warmAnatomy(session.context, session);
  }

  /** Read a little further into the reply a word was last read in, so that one later in it starts
   *  from there. False when there is nothing more to read. */
  async readOn(): Promise<boolean> {
    const { session } = this;
    if (session === null || session.reading === null || session.kept === 0) return false;
    const { forward, program } = await session.reading();
    return readOn(session.backend, forward, program);
  }

  /** A generation forward's `slens/` reads over its `[L, d]` capture (native
   *  `_InputBlock.readings`) and the S source label the lens binding names. */
  async slensReads(
    hidden: Float32Array,
    probes: readonly { readonly name: string; readonly tokenId: number }[],
  ): Promise<{ readings: Record<string, ScalarReadingJSON>; values: Record<string, number>; source: string | null }> {
    const session = await this.open();
    return { ...await slensReadings(session.context, hidden, probes), source: session.sources.S };
  }

  /** A steering compiler's unit source (`BrowserFeasibilityCorePackCompiler.setUnitSource`)
   *  over the loaded model: its block spec or refusal, the unit statistics, and the
   *  directions `prepare(expression)` reads off the device before a compile (each neuron push's
   *  write, each `slens/` atom's footprints over the S:out layers). */
  async programSource(): Promise<BrowserUnitProgramSource> {
    const backend = this.options.blockSites();
    const capabilities = backend.capabilities();
    if (capabilities === null || capabilities.blockSpec === null) {
      if (this.options.fallbackUnitSource) return this.options.fallbackUnitSource();
      return {
        spec: null,
        refusal: capabilities?.unitRefusal ?? "the loaded model's engine does not serve unit sites",
        layerCount: capabilities?.layerCount ?? 0,
        statistics: null,
        scales: null,
        neuronWrite: () => null,
        slensAtom: () => null,
        slensIdentity: () => null,
        prepare: async () => undefined,
        prepareProbe: async () => undefined,
      };
    }
    const session = await this.open();
    const writes = new Map<string, Float32Array>();
    const ovWrites = new Map<string, Float32Array>();
    const fitted = new Map<string, FittedUnit>();
    const atoms = new Map<string, { tokenId: number; directions: ReadonlyMap<number, Float32Array> }>();
    let identity: { lens: string; mask: string; means: Float32Array } | null = null;
    const { statistics } = await session.packs.statistics();
    const d = session.context.hiddenSize;
    const prepareSlens = async (word: string) => {
      if (!atoms.has(word)) {
        const tokenId = await this.options.resolveToken(word);
        atoms.set(word, { tokenId, directions: await slensAtomDirections(session.context, word, tokenId) });
      }
      if (identity === null) {
        const lens = session.packs.lens("S");
        const means = session.context.means.out;
        if (lens === null || means === null) return;
        const { maskDigest } = await session.packs.embeddingStatistics();
        identity = { lens: lens.identity, mask: maskDigest, means };
      }
    };
    return {
      spec: session.spec,
      refusal: null,
      layerCount: session.context.nLayers,
      statistics,
      scales: session.scales,
      neuronWrite: (layer, index) => writes.get(`${layer}:${index}`) ?? null,
      ovWrite: (layer, index) => ovWrites.get(`${layer}:${index}`) ?? null,
      fittedUnit: (ref) => fitted.get(unitName(ref)) ?? null,
      slensAtom: (word) => atoms.get(word) ?? null,
      slensIdentity: (layers) => identity === null
        ? null
        : { lens: identity.lens, centre: centreDigest(identity.means, d, layers), mask: identity.mask },
      prepare: async (parsed) => {
        for (const term of parsed.terms) {
          for (const atom of [term.selector.base, term.selector.onto]) {
            if (atom === null) continue;
            if (namesFittableUnit(atom) || (namesPushableUnit(atom) && !term.ablation)) {
              const ref = parseUnit(`${atom.namespace}/${atom.concept}`, session.spec, session.context.nLayers);
              const key = `${ref.layer}:${ref.index}`;
              if (ref.fitted) {
                const name = unitName(ref), unit = fitted.get(name) ?? await requireFitted(session.fits, ref, name);
                fitted.set(name, unit);
                if (ref.kind === "ov" && !term.ablation && !ovWrites.has(key)) ovWrites.set(key, await writeOf(session.backend, unit));
              } else if (term.ablation || ref.kind === "q" || ref.kind === "k") {
                continue;
              } else if (ref.kind === "ov") {
                if (!ovWrites.has(key)) {
                  const rows = await session.backend.unitWeightRows("ov_write", [{ kind: "ov", layer: ref.layer, index: ref.index }]);
                  ovWrites.set(key, Float32Array.from(rows.data));
                }
              } else if (!writes.has(key)) {
                const rows = await session.backend.unitWeightRows("neuron_write", [{ kind: "mlp", layer: ref.layer, index: ref.index }]);
                writes.set(key, Float32Array.from(rows.data));
              }
            }
            if (atom.namespace === "slens") await prepareSlens(atom.concept);
          }
        }
      },
      prepareProbe: async (selector) => {
        const trimmed = selector.trim();
        if (trimmed.startsWith("slens/")) await prepareSlens(trimmed.slice("slens/".length));
      },
    };
  }

  private replay(): UnitsNodeReplayPort {
    const port = this.options.replay();
    if (port === null) {
      throw Object.assign(new Error("The loaded browser model cannot replay a loom node"), {
        code: "TOKEN_REPLAY_UNAVAILABLE",
        status: 409,
        recoverable: true,
      });
    }
    return port;
  }

  /** `context.lensProbes`: the session's attached lens probes, which the anatomy envelope scores
   *  over the replay (the instrument runtime passes its compiler's). */
  async request(
    method: UnitsServiceMethod,
    args: readonly unknown[],
    context: { readonly lensProbes?: readonly LensProbe[]; readonly onProgress?: (event: RuntimeProgressEvent) => void } = {},
  ): Promise<unknown> {
    switch (method) {
      case "unitCatalog":
        return this.catalog();
      case "unitLabels":
        return this.labels(args[0]);
      case "unitCatalogEntry":
        return this.catalogEntry(args[0]);
      case "unitRead": {
        const options = optionalRecord(args[1], "unit read options");
        const session = await this.open();
        return session.reader.read(text(args[0], "unit"), integer(options.k, 8, "k"), bool(options.hideHubs, false, "hideHubs"));
      }
      case "unitTop": {
        const options = optionalRecord(args[1], "unit top options");
        const layers = routeLayerSelector(options.layers);
        const session = await this.open();
        const by = options.by ?? "writes";
        return session.reader.top(text(args[0], "token"), by as "writes" | "fires", layers, integer(options.k, 20, "k"));
      }
      case "unitFind":
        return this.find(args[0]);
      case "tokenAnatomy":
        return this.anatomy(args[0], args[1], args[2], context.lensProbes ?? [], context.onProgress);
      case "tokenAttention":
        return this.attention(args[0], args[1], args[2], context.onProgress);
      case "unitActivity":
        return this.activity(args[0], args[1]);
      case "lensGrid":
        return this.grid(args[0], args[1], context.onProgress);
      case "circuit":
        return this.circuit(args[0], args[1], context.onProgress);
      case "headPattern":
        return this.pattern(args[0], args[1], args[2]);
      case "activations":
        return this.activations(args[0], args[1]);
    }
  }

  /** Disk only natively (no block description), so it answers on every model. */
  private catalog(): Record<string, unknown> {
    return unitCatalogStatus(this.options.modelId, this.options.blockSites().capabilities()?.layerCount);
  }

  private async labels(value: unknown): Promise<Record<string, unknown>> {
    if (!Array.isArray(value) || value.some((name) => typeof name !== "string")) {
      throw badRequest("units must be a list of unit names");
    }
    const names = value.map((name: string) => name.trim()).filter((name) => name !== "");
    if (names.length === 0) throw badRequest("units names at least one unit (L8/n344, L20/Q17, L3/ov165, L7/qk440, L24/N17)");
    if (names.length > MAX_LABEL_UNITS) throw badRequest(`units names at most ${MAX_LABEL_UNITS} units`);
    const { spec } = this.requireUnits();
    const layers = this.options.blockSites().capabilities()!.layerCount;
    const refs = names.map((name) => catalogRef(name, spec, layers));
    return fetchNeuronLensLabels(this.options.modelId, refs, undefined, layers);
  }

  private async catalogEntry(value: unknown): Promise<unknown> {
    const { spec } = this.requireUnits(), layers = this.options.blockSites().capabilities()!.layerCount;
    return fetchUnitCatalogEntry(this.options.modelId, catalogRef(text(value, "unit"), spec, layers), undefined, layers);
  }

  private async find(value: unknown): Promise<Record<string, unknown>> {
    const body = optionalRecord(value, "unit find body");
    const hasSelector = body.selector !== undefined && body.selector !== null;
    const hasVector = body.vector !== undefined && body.vector !== null;
    if (hasSelector === hasVector) throw badRequest("find takes exactly one of selector or vector");
    if (hasVector && (body.layer === undefined || body.layer === null)) throw badRequest("a vector needs the layer it lives at");
    const k = integer(body.k, 16, "k");
    if (!(k >= 1 && k <= 256)) throw badRequest("k must be in [1, 256]");
    const layers = routeLayerSelector(body.layers);
    const session = await this.open();
    if (hasSelector) return session.reader.find({ selector: text(body.selector, "selector") }, k, layers);
    if (!Array.isArray(body.vector) || body.vector.length === 0 || body.vector.some((x) => typeof x !== "number" || !Number.isFinite(x))) {
      throw badRequest("vector must be a non-empty list of finite numbers");
    }
    const layer = integer(body.layer, 0, "layer");
    if (layer < 0) throw badRequest("layer must be at least 0");
    return session.reader.find({ vector: Float32Array.from(body.vector as number[]), layer }, k, layers);
  }

  private async anatomy(
    nodeId: unknown,
    rawIndex: unknown,
    value: unknown,
    lensProbes: readonly LensProbe[],
    onProgress: (event: RuntimeProgressEvent) => void = () => undefined,
  ): Promise<unknown> {
    const options = optionalRecord(value, "token anatomy options");
    const knobs = {
      k: integer(options.k, 8, "k"),
      units: integer(options.units, 8, "units"),
      patterns: integer(options.patterns, 4, "patterns"),
    };
    checkAnatomyOptions(knobs);
    const index = integer(rawIndex, -1, "rawIndex");
    if (index < 0) throw badRequest("raw_index must be a non-negative integer");
    const session = await this.open();
    const replayOptions = {
      steered: bool(options.steered, true, "steered"),
      raw: bool(options.raw, false, "raw"),
      label: "session.token_anatomy",
      produced: true,
    };
    const node = await this.replay().nodeForward(text(nodeId, "node id"), index, replayOptions);
    await this.prepare(Infinity, (completed, total) => onProgress({
      event: "progress",
      data: anatomyProgress(nodeId, index, "loading", completed, total),
    }));
    const { anatomy, out } = await tokenAnatomy(session.context, { spec: session.spec, scales: session.scales, backend: session.backend, fits: session.fits }, node.forward, node.program, knobs, {
      sources: session.sources,
      steering: node.steering,
    }, { canThink: node.canThink });
    session.reading = () => this.replay().nodeForward(text(nodeId, "node id"), null, { ...replayOptions, produced: false });
    // The attached lens probes read the residual each block wrote, after the steering, as the
    // live capture does (native `build_measurements(lens_readings=...)`).
    const readings = await lensProbeReadings(session.context, out, lensProbes);
    const families = [...new Set(Object.values(readings).map((reading) => reading.unit === UNIT_MEAN_FOOTPRINT_Z ? "S" : "R"))].sort();
    const instruments = Object.keys(readings).length === 0 ? {} : {
      lens: {
        readings,
        binding: { sources: Object.fromEntries(families.map((family) => [family, session.sources[family as "R" | "S"]])), steering: node.steering },
      },
    };
    return {
      measurements: {
        version: 2,
        scope: "replay",
        provenance: "replayed",
        instruments,
        ...(Object.keys(readings).length === 0 ? {} : { scores: Object.fromEntries(Object.entries(readings).map(([name, reading]) => [name, reading.value])) }),
        anatomy,
      },
    };
  }

  /** Which earlier words the token looked at, through which neurons. */
  private async attention(
    nodeId: unknown,
    rawIndex: unknown,
    value: unknown,
    onProgress: (event: RuntimeProgressEvent) => void = () => undefined,
  ): Promise<unknown> {
    const options = optionalRecord(value, "token attention options");
    const knobs = { words: integer(options.words, 8, "words"), looks: integer(options.looks, 3, "looks") };
    checkAttentionOptions(knobs);
    const index = integer(rawIndex, -1, "rawIndex");
    if (index < 0) throw badRequest("raw_index must be a non-negative integer");
    const session = await this.open();
    const replayOptions = { steered: bool(options.steered, true, "steered"), raw: bool(options.raw, false, "raw"), label: "session.token_attention" };
    const id = text(nodeId, "node id");
    const node = await this.replay().nodeForward(id, index, { ...replayOptions, produced: true });
    if (session.context.r !== null) await this.prepare(Infinity, (completed, total) => onProgress({ event: "progress", data: anatomyProgress(nodeId, index, "loading", completed, total) }));
    const whole = () => this.replay().nodeForward(id, null, { ...replayOptions, produced: false });
    const attention = await tokenAttention(session.context, { spec: session.spec, backend: session.backend, fits: session.fits, held: session.keys, scarce: scarceMemory() }, node.forward, node.program, node.steering, whole, knobs, { canThink: node.canThink });
    session.reading = whole;
    return { measurements: { version: 2, scope: "replay", provenance: "replayed", instruments: {}, attention: { ...attention, steering: node.steering } } };
  }

  private async grid(
    nodeId: unknown,
    value: unknown,
    onProgress: (event: RuntimeProgressEvent) => void = () => undefined,
  ): Promise<unknown> {
    const options = optionalRecord(value, "lens grid options");
    const watch = options.watch ?? [];
    if (!Array.isArray(watch)) throw badRequest("watch must be a list of token ids");
    const knobs: LensGridKnobs = {
      family: (options.family ?? "R") as LensFamilyName,
      site: (options.site ?? "out") as LensSite,
      start: options.start === undefined || options.start === null ? null : integer(options.start, 0, "start"),
      stop: options.stop === undefined || options.stop === null ? null : integer(options.stop, 0, "stop"),
      k: integer(options.k, 4, "k"),
      watch,
    };
    const session = await this.open();
    checkGridKnobs(knobs, session.context.vocabSize);
    const node = await this.replay().nodeForward(text(nodeId, "node id"), null, {
      steered: bool(options.steered, true, "steered"),
      raw: bool(options.raw, false, "raw"),
      label: "session.lens_grid",
      produced: true,
    });
    await this.prepare(Infinity, (completed, total) => onProgress({
      event: "progress",
      data: anatomyProgress(nodeId, null, "loading", completed, total),
    }));
    const grid = await lensGrid(session.context, session.backend, node.forward, node.program, knobs, {
      source: session.sources[knobs.family],
      canThink: node.canThink,
    });
    return { node_id: nodeId, steering: node.steering, ...grid };
  }

  /** The residual stream at some layers and positions, of a node as it ran or of a text run by itself. */
  private async activations(value: unknown, more: unknown): Promise<unknown> {
    const target = optionalRecord(value, "activations target"), options = optionalRecord(more, "activations options");
    const { backend } = this.requireUnits();
    if ((target.nodeId === undefined) === (target.text === undefined)) throw badRequest("activations reads one node or one text");
    const layers = Array.isArray(options.layers)
      ? options.layers.map((layer) => integer(layer, -1, "layers"))
      : routeLayerSelector(options.layers);
    const knobs = {
      layers, site: (options.site ?? "out") as LensSite,
      start: options.start === undefined || options.start === null ? null : integer(options.start, 0, "start"),
      stop: options.stop === undefined || options.stop === null ? null : integer(options.stop, 0, "stop"),
    };
    let node: { forward: NodeReplayForward; program: ReplayProgram | null; steering: string | null; canThink: boolean };
    if (target.text === undefined) {
      const id = text(target.nodeId, "node id");
      node = await this.replay().nodeForward(id, null, { steered: bool(options.steered, true, "steered"), raw: bool(options.raw, false, "raw"), label: "session.activations", produced: false });
    } else {
      if (typeof target.text !== "string" || target.text === "") throw badRequest("text must be a non-empty string");
      if (this.options.textIds === undefined) throw badRequest("this runtime reads nodes only");
      const ids = Int32Array.from(await this.options.textIds(target.text));
      node = { forward: { ids, promptLength: ids.length, rawIds: new Int32Array(0), spans: [] }, program: null, steering: null, canThink: false };
    }
    const { data, ...read } = await readActivations(backend, node.forward, node.program, knobs, node.canThink);
    const ids = [...node.forward.ids.subarray(read.start, read.stop)], texts = await this.options.tokenTexts(ids);
    return {
      ...read, site: knobs.site, steering: node.steering, total: node.forward.ids.length, prompt_length: target.text === undefined ? node.forward.promptLength : null,
      tokens: ids.map((id, i) => ({ position: read.start + i, token_id: id, token: texts[i] })), data,
    };
  }

  /** What led up to a box of the grid. */
  private async circuit(nodeId: unknown, value: unknown, onProgress: (event: RuntimeProgressEvent) => void = () => undefined): Promise<unknown> {
    const options = optionalRecord(value, "circuit options");
    const knobs: CircuitKnobs = {
      position: integer(options.position, -1, "position"),
      layer: options.layer === undefined || options.layer === null ? null : integer(options.layer, 0, "layer"),
      site: (options.site ?? "out") as LensSite,
      tokenId: options.tokenId === undefined || options.tokenId === null ? null : integer(options.tokenId, 0, "tokenId"),
      steps: integer(options.steps, 3, "steps"), units: integer(options.units, 24, "units"), words: integer(options.words, 4, "words"),
      matches: bool(options.matches, true, "matches"),
    };
    checkCircuitKnobs(knobs);
    if (knobs.site !== "out" && knobs.site !== "mid") throw badRequest(`site must be one of out, mid, got '${String(knobs.site)}'`);
    const session = await this.open();
    if (knobs.tokenId !== null && !(knobs.tokenId >= 0 && knobs.tokenId < session.context.vocabSize)) throw badRequest(`tokenId must be in [0, ${session.context.vocabSize})`);
    const replayOptions = { steered: bool(options.steered, true, "steered"), raw: bool(options.raw, false, "raw"), label: "session.circuit" }, id = text(nodeId, "node id");
    const node = await this.replay().nodeForward(id, null, { ...replayOptions, produced: true });
    if (session.context.r !== null) await this.prepare(Infinity, (completed, total) => onProgress({ event: "progress", data: anatomyProgress(nodeId, null, "loading", completed, total) }));
    const whole = () => this.replay().nodeForward(id, null, { ...replayOptions, produced: false });
    const read = await circuit(session.context, { spec: session.spec, backend: session.backend, fits: session.fits, held: session.keys, common: session.common, scales: session.scales, scarce: scarceMemory() }, node.forward, node.program, node.steering, whole, knobs, { canThink: node.canThink });
    session.reading = whole;
    return { ...read, steering: node.steering };
  }

  private async pattern(nodeId: unknown, unit: unknown, value: unknown): Promise<unknown> {
    const options = optionalRecord(value, "head pattern options");
    const replayOptions = {
      steered: bool(options.steered, true, "steered"),
      raw: bool(options.raw, false, "raw"),
      label: "session.head_pattern",
      produced: true,
    };
    const session = await this.open();
    let steering: string | null = null;
    const pattern = await headPattern(session.context, session.backend, session.spec, text(unit, "unit"), async () => {
      const node = await this.replay().nodeForward(text(nodeId, "node id"), null, replayOptions);
      steering = node.steering;
      return node;
    });
    return { node_id: nodeId, steering, ...pattern };
  }

  private async activity(nodeId: unknown, value: unknown): Promise<unknown> {
    const options = optionalRecord(value, "unit activity options");
    const selector = routeLayerSelector(options.layers);
    const session = await this.open();
    if (session.scales === null) {
      const { absent } = await session.packs.statistics();
      throw Object.assign(new Error(absent ?? "the model has no unit statistics"), { code: "UnitsUnavailableError", status: 422, recoverable: false });
    }
    const top = integer(options.top, 32, "top");
    const rawIndex = options.rawIndex === undefined || options.rawIndex === null ? null : integer(options.rawIndex, 0, "rawIndex");
    if (options.units !== undefined && options.units !== null && (!Array.isArray(options.units) || options.units.some((u) => typeof u !== "string"))) {
      throw badRequest("units must be a list of unit names");
    }
    const units = ((options.units as string[] | undefined) ?? []).map((name) => parseUnit(name.trim(), session.spec, session.context.nLayers));
    checkActivityOptions({ top, units, rawIndex, layers: selector });
    const attention = checkAttentionKind(options.attention), whole = bool(options.whole, false, "whole");
    const layers = rawIndex === null ? null : layerRequest(() => resolveModelLayers(selector, session.context.nLayers));
    // The forward anchors at the node's last row, whose producing forward covers every row
    // (native `_last_row`); `rawIndex` only names the population's row.
    const node = await this.replay().nodeForward(text(nodeId, "node id"), null, {
      steered: bool(options.steered, true, "steered"),
      raw: bool(options.raw, false, "raw"),
      label: "session.unit_activity",
      produced: rawIndex !== null,
    });
    if (rawIndex !== null && !(rawIndex >= 0 && rawIndex < node.forward.rawIds.length)) {
      throw badRequest(`raw_index ${rawIndex} is outside node ${String(nodeId)}'s ${node.forward.rawIds.length} tokens`);
    }
    const { scales, spec } = session, reduced = units.filter((unit): unit is OwnUnitRef => !unit.fitted && (unit.kind === "mlp" || unit.kind === "head")), read = units.filter((unit) => unit.kind !== "mlp" && unit.kind !== "head");
    const result = await unitActivity(session.backend, { nLayers: session.context.nLayers, spec }, scales, node.forward, node.program, {
      top, units: reduced, rawIndex, layers, whole,
    }, this.options.tokenTexts, { canThink: node.canThink }, session.activity);
    if (read.length > 0) {
      const sites = await Promise.all(read.map(async (ref): Promise<SiteUnit> => {
        if (ref.fitted) return tracedBy(await requireFitted(session.fits, ref, unitName(ref)));
        if (ref.kind !== "ov") return askedWith(session.fits, ref as MatchUnitRef, layerSpec(spec, ref.layer));
        const [plus, minus] = unitTapScale(scales, spec, ref).value as [number, number];
        return { layer: ref.layer, name: "z", value: (data, at) => { const value = data[at + ref.index]; return value / (value >= 0 ? plus : minus); } };
      }));
      const traces = await siteTraces(session.backend, sites, node.forward, node.program, { canThink: node.canThink });
      read.forEach((ref, i) => { (result.traces as Record<string, number[]>)[unitName(ref)] = Array.from(traces[i], round6); });
    }
    session.reading = async () => node;
    const heads = attention && await attentionActivity(session.context, { spec, scales, backend: session.backend, fits: session.fits, scarce: scarceMemory() }, node.forward, node.program, attention, rawIndex, { canThink: node.canThink, whole });
    return { ...result, node_id: nodeId, steering: node.steering, ...(heads ? { attention: heads } : {}) };
  }
}

export type { NodeReplayForward };
