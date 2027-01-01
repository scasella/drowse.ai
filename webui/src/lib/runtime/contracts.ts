import type { AttentionActivity, AttentionKind, FittedReadJSON, TokenAttention, TokenAttentionOptions, WholePeaks } from "../attention";
import type { Circuit, CircuitOptions } from "../circuit";
import type {
  AnchorExport, CircuitSignature, CircuitTransferReport, ContrastItem, PlatonicTransferResponse,
  CompileResponse, BackfillReport, DivergenceReport,
  AuditTicketJSON, WitnessSealJSON, WitnessVerificationJSON, WitnessReplayJSON, AttestationJSON, ModelXRayJSON,
  CalibrationReport, CalibrationSpec, CompareSpec, ComparisonReport,
  CrossedS4JSON, MultiFoilJSON, NullArenaJSON, StabilityEnvelopeJSON,
  CorrelationData,
  CreateDiscoverManifoldRequest,
  CreateManifoldFromTemplateRequest,
  CreateManifoldRequest,
  CreateTemplateRequest,
  FilterMatchesJSON,
  FitManifoldRequest,
  GenerateManifoldRequest,
  HeadPatternJSON,
  InstallManifoldRequest,
  InstrumentFamily,
  InstrumentLiveState,
  LensTokenValidationJSON,
  LensGridJSON,
  LensGridTrack,
  LoomNodeJSON,
  LoomTreeJSON,
  ManifoldInfo,
  ManifoldListResponse,
  MeasurementsEnvelopeJSON,
  MergeManifoldRequest,
  UnitReadJSON,
  NodeDiffJSON,
  PairwiseCompareResponse,
  PreparationOp,
  PreparationStatusJSON,
  ProbeGeometryResponse,
  ProbeInfo,
  ProbeListResponse,
  ProbeRequest,
  ProfileListResponse,
  RemoteManifoldInfo,
  SaeFeatureMetaResponse,
  ScoreTemplateResponse,
  SessionInfo,
  SourcesResponse,
  SteeringValidationResponse,
  TemplateDetail,
  TemplateSummary,
  TranscriptLoadResponseJSON,
  UnitActivityJSON,
  UnitCatalogJSON,
  UnitFindJSON,
  UnitLabelJSON,
  UnitLabelsJSON,
  UnitTopJSON,
  VectorInfo,
  WSClientMessage,
  WSGenerateRequest,
  WSServerMessage,
  WSSubmitRequest,
} from "../types";

export const RUNTIME_PROTOCOL_VERSION = 1 as const;
export const MEBIBYTE = 1024 * 1024;

export type RuntimeMode = "http" | "browser" | "fake";
export type RuntimeLifecycle =
  | "uninitialized"
  | "checking"
  | "unloaded"
  | "loading"
  | "ready"
  | "failed";
export type RuntimeOperationPhase =
  | "idle"
  | "running"
  | "paused"
  | "cancelling"
  | "failed"
  | "complete";
export type RuntimeOperation =
  | "download"
  | "generation"
  | "fitting";
export type RuntimeCapabilityOperation =
  | RuntimeOperation
  | "manifold_artifacts"
  | "probe_subspace_trails"
  | "jlens_fitting"
  | "sae_training"
  | "session_admin"
  | "server_endpoints";

export interface RuntimeFailure {
  code: string;
  message: string;
  recoverable: boolean;
  status: number;
  detail?: unknown;
}

export interface RuntimeOperationState {
  phase: RuntimeOperationPhase;
  startedAt: number | null;
  finishedAt: number | null;
  error: RuntimeFailure | null;
}

export interface RuntimeSnapshot {
  modelDefaults?: SessionInfo;
  lifecycle: RuntimeLifecycle;
  modelVariantId: string | null;
  contextTokens: number | null;
  selectedModelVariantId: string | null;
  installedModelVariantIds: string[];
  installedPackIds: string[];
  loadRecords: DeviceLoadRecord[];
  download: RuntimeOperationState;
  generation: RuntimeOperationState;
  fitting: RuntimeOperationState;
  error: RuntimeFailure | null;
}

export type CapabilitySeverity = "hard" | "advisory";

export interface CapabilityIssue {
  code: string;
  message: string;
  severity: CapabilitySeverity;
}

export interface OperationAvailability {
  available: boolean;
  reasons: CapabilityIssue[];
}

export type FallbackAdapterStatus = "hardware" | "fallback" | "unknown";
export type BrowserRuntimeClass =
  | "apple-mobile-webkit"
  | "desktop-webkit"
  | "desktop-gecko"
  | "android-chromium"
  | "desktop-chromium"
  | "other";

export interface WebGpuCapabilityFacts {
  available: boolean;
  fallback: FallbackAdapterStatus;
  features: string[];
  limits: Record<string, number>;
  adapterInfo: {
    vendor?: string;
    architecture?: string;
    device?: string;
    description?: string;
  } | null;
}

export interface RuntimeCapabilities {
  checkedAt: number;
  supported: boolean;
  secureContext: boolean;
  crossOriginIsolated: boolean;
  dedicatedWorker: boolean;
  indexedDb: boolean;
  opfs: boolean;
  webLocks: boolean;
  broadcastChannel: boolean;
  webAssembly: boolean;
  webGpu: WebGpuCapabilityFacts;
  storage: {
    quotaBytes: number | null;
    usageBytes: number | null;
    availableBytes: number | null;
    persisted: boolean | null;
  };
  signals: {
    deviceMemoryGiB: number | null;
    logicalCpuCount: number | null;
    mobile: boolean;
    runtimeClass?: BrowserRuntimeClass;
    appleMobile?: boolean;
    language: string;
    calibrationScore: number | null;
  };
  deviceSignature: string;
  runtimeVersion: string;
  issues: CapabilityIssue[];
  operations: Record<RuntimeCapabilityOperation, OperationAvailability>;
  limits: {
    manifoldFitMaxIntrinsicDim: number | null;
  };
}

export type ModelTier = "fastest" | "balanced" | "quality";
export type ModelPreference = "speed" | "balanced" | "quality";
/** The engine a hosted model runs on. */
export type RuntimeEngine = "melatonin";
/** melatonin's hook-program wire as drowse-core emits it (`HOOK_WIRE_FORMAT` 1). */
export type HookWireFormat = "melatonin-hook-program-v1";
/** How a variant's weights are stored: f16 safetensors, or MLC's published q4f32_1 shards, which
 *  melatonin reads as they are (drowse-core DESIGN.md §8, decision 7). */
export type WeightFormat = "safetensors-f16" | "mlc-q4f32_1";

/** The build a variant runs on. A melatonin or drowse-core release changes it, and with it
 *  `runtimeIdentitySha256`, but not the model identity, so packs, context bindings, fitted
 *  artifacts and saved sessions outlive engine releases. */
export interface EngineIdentity {
  engine: RuntimeEngine;
  melatoninVersion: string;
  melatoninWasmSha256: string;
  drowseCoreVersion: string;
  drowseCoreWasmSha256: string;
}

/** What a variant is apart from the engine build: the bytes it loads and the wire its hook sites
 *  are read through. Packs, context profiles, fitted artifacts and saved sessions bind to its
 *  digest, `modelIdentitySha256`: a pack is bound to the weights, tokenizer and wire format its
 *  statistics were read through, not to an engine build. */
export interface ModelIdentity {
  sourceModel: string;
  sourceRevision: string;
  weightFormat: WeightFormat;
  /** The canonical digest of the `{path, sha256}` list, sorted by path, of the variant's
   *  `configuration`, `weight_manifest` and `weight` files. */
  weightsSha256: string;
  tokenizerSha256: string;
  tokenizerConfigSha256: string;
  /** The `chat_template` file's sha256; null when the variant has none (a base model, or a
   *  template kept inside `tokenizer_config.json`, which `tokenizerConfigSha256` covers). */
  chatTemplateSha256: string | null;
  wireFormat: HookWireFormat;
  hiddenSize: number;
  layerMap: number[];
}

/** A variant on its engine. `runtimeIdentitySha256` is the digest of the whole, for what an engine
 *  build can change (device load records); `modelIdentitySha256` the digest of `model`. */
export interface RuntimeIdentity {
  model: ModelIdentity;
  engine: EngineIdentity;
}

/** What each catalog file is to the runtime. A model variant ships `configuration`,
 *  `weight_manifest`, `weight` and the tokenizer side as `MODEL_FILE_LAYOUT` (modelFiles.ts) gives
 *  them for its weight format; `core_pack` and `instrument` files belong to packs. */
export type CatalogFileRole =
  | "configuration"
  | "weight_manifest"
  | "weight"
  | "tokenizer"
  | "tokenizer_config"
  | "chat_template"
  | "generation_config"
  | "core_pack"
  | "instrument";

export interface CatalogFile {
  path: string;
  role: CatalogFileRole;
  url: string;
  revision: string;
  bytes: number;
  sha256: string;
}

export interface ModelContextProfile {
  contextTokens: number;
  /** The variant's `modelIdentitySha256` bound to `contextTokens`; a pack lists the bindings it
   *  holds for in `compatibleContextBindingSha256`. */
  bindingSha256: string;
  minimumCalibrationScore: number | null;
  minimumDeviceMemoryGiB: number | null;
  expectedPrefillTokensPerSecond: [number, number] | null;
  expectedDecodeTokensPerSecond: [number, number] | null;
  measuredDevices: number;
}

export interface ModelVariantRequirements {
  features: string[];
  limits: Record<string, number>;
}

export interface ModelThinkingProfile {
  start: string;
  end: string;
  startsInThinking: boolean;
  startTokenIds: number[];
  endTokenIds: number[];
}

export interface CatalogInstrumentPack {
  id: string;
  kind: "core" | "jlens" | "slens" | "units" | "attention" | "sae";
  displayName: string;
  license: string;
  sourceRepository: string;
  sourceRevision: string;
  bytes: number;
  required: boolean;
  /** The variant's `modelIdentitySha256`: an engine release leaves a pack valid. */
  modelIdentitySha256: string;
  compatibleContextBindingSha256: string[];
  files: CatalogFile[];
}

export interface ModelVariant {
  id: string;
  tier: ModelTier;
  thinkingProfile: ModelThinkingProfile | null;
  contextProfiles: ModelContextProfile[];
  downloadBytes: number;
  requiredCorePackBytes: number;
  requirements: ModelVariantRequirements;
  /** `runtimeIdentity.engine` is the engine the deploy ships (its runtime lock's): the catalog
   *  names each variant's model identity, and the app pairs it with its own engine. */
  runtimeIdentity: RuntimeIdentity;
  runtimeIdentitySha256: string;
  /** The digest packs, context profiles (`bindingSha256` binds it to a context size), fitted
   *  artifacts and saved sessions bind to. */
  modelIdentitySha256: string;
  files: CatalogFile[];
  packs: CatalogInstrumentPack[];
}

/** A model's license: its name, a link to its license or terms text in the converted repository
 *  at the locked revision, and the notice the license asks to travel with the weights (Gemma's),
 *  which the app shows wherever the model is offered or downloaded. */
export interface ModelLicense {
  name: string;
  url: string;
  notice: string | null;
}

export interface CatalogModel {
  id: string;
  modelType?: "chat" | "base";
  displayName: string;
  description: string;
  sourceUrl: string;
  license: ModelLicense;
  languages: string[];
  variants: ModelVariant[];
}

/** The models a deploy offers. The catalog ships inside the app (drowse.ai builds it from its
 *  runtime lock and a release spec, and validates it at build time), so the deploy is its trust
 *  root, as it is for the code; every file it lists is pinned by revision and SHA-256. */
export interface CatalogDocument {
  models: CatalogModel[];
}

export interface DeviceLoadRecord {
  modelVariantId: string;
  /** The whole runtime identity: an engine release can change how a device loads a model. */
  runtimeIdentitySha256: string;
  deviceSignature: string;
  contextTokens: number;
  result: "success" | "oom" | "device_lost" | "failed";
  prefillTokensPerSecond: number | null;
  decodeTokensPerSecond: number | null;
  recordedAt: number;
}

export interface ModelAssessment {
  model: CatalogModel;
  variant: ModelVariant;
  context: ModelContextProfile | null;
  installed: boolean;
  eligible: boolean;
  proven: boolean;
  hardFailures: CapabilityIssue[];
  advisories: CapabilityIssue[];
  requiredStorageBytes: number;
}

export interface ModelRecommendation extends ModelAssessment {
  recommended: boolean;
  reason: string;
}

export type DownloadVerificationState =
  | "pending"
  | "hashing"
  | "verified"
  | "failed";

export interface DownloadFileProgress {
  path: string;
  bytesReceived: number;
  bytesTotal: number;
  resumable: boolean;
  verification: DownloadVerificationState;
}

export interface DownloadProgress {
  modelVariantId: string;
  packId?: string;
  files: DownloadFileProgress[];
  bytesReceived: number;
  bytesTotal: number;
  throughputBytesPerSecond: number | null;
  etaSeconds: [number, number] | null;
  calculatingEta: boolean;
  stalled: boolean;
  offline: boolean;
  resumable: boolean;
}

export interface DownloadWorkerResult {
  modelVariantId: string;
  installed: boolean;
  cancelled: boolean;
}

export interface PackDownloadWorkerResult extends DownloadWorkerResult {
  packId: string;
}

export interface RuntimeProgressEvent {
  event: string;
  data: unknown;
}

export type RuntimeEventChannelState =
  | { state: "open" }
  | {
      state: "closed";
      expected: boolean;
      reason: string | null;
      /** Why it closed, as an error code. Omitted: ``RUNTIME_CHANNEL_CLOSED`` (the runtime went
       *  away). ``RUNTIME_CONNECTION_LOST``: the connection to a server dropped while the server
       *  may still hold the conversation, so the client re-reads it from there. */
      code?: "RUNTIME_CHANNEL_CLOSED" | "RUNTIME_CONNECTION_LOST";
    };

export interface RuntimeEventChannel {
  readonly isOpen: boolean;
  open(): Promise<void>;
  subscribe(listener: (message: WSServerMessage) => void): () => void;
  subscribeState(listener: (state: RuntimeEventChannelState) => void): () => void;
  send(message: WSClientMessage): void;
  requestStatus?(requestId: string): Promise<import("./requestJournal").RuntimeRequestStatus>;
  stop(): Promise<void>;
  acknowledgeSnapshot(): void;
  close(): void;
}

export interface RuntimeOperationReceipt {
  request_id: string;
  path: string;
  model_id: string | null;
  state: "queued" | "running" | "completed" | "failed" | "interrupted";
  progress: string[];
  result: unknown;
  error: { code?: string; message: string; status?: number } | null;
  result_truncated: boolean;
  result_sha256: string | null;
  result_bytes: number;
}

export interface RuntimeSessionsService {
  operationStatus?(operationId: string): Promise<RuntimeOperationReceipt>;
  list(): Promise<{ sessions: SessionInfo[] }>;
  get(id?: string): Promise<SessionInfo>;
  patch(
    body: Partial<{
      temperature: number;
      top_p: number;
      top_k: number | null;
      max_tokens: number;
      system_prompt: string | null;
      thinking: boolean;
    }>,
    id?: string,
  ): Promise<SessionInfo>;
  /** Parse, resolve and dry-install an expression. A valid one may also carry the model's depth
   *  and where each term acts (``n_layers``, ``terms``: the term editor's depth strip); a runtime
   *  without them leaves both out and the strip stays hidden. */
  validateSteering(
    expression: string,
    id?: string,
    options?: SteeringValidationOptions,
  ): Promise<SteeringValidationResponse>;
}

export interface SteeringValidationOptions {
  /** Prospective probe roster used by an import.  Browser validation stages
   * this roster only for compilation; the live attached set is unchanged. */
  probeRequests?: readonly ProbeRequest[];
  /** Prospective tree used by an import.  Browser validation runs the same
   * structural/session checks as restore without replacing the live tree. */
  tree?: LoomTreeJSON;
}

export interface RuntimeProfilesService {
  list(id?: string): Promise<ProfileListResponse>;
  get(name: string, id?: string): Promise<VectorInfo>;
  correlation(names?: string[] | null, id?: string): Promise<CorrelationData>;
  pairwise(a: string, b: string, id?: string): Promise<PairwiseCompareResponse>;
  extract(
    request: import("../types").ExtractRequest,
    onEvent: (event: RuntimeProgressEvent) => void,
    id?: string,
    operationId?: string,
  ): Promise<{ canonical: string; profile: VectorInfo }>;
}

export interface RuntimeProbesService {
  list(id?: string): Promise<ProbeListResponse>;
  attach(request: ProbeRequest, id?: string): Promise<ProbeInfo>;
  detach(name: string, id?: string): Promise<void>;
  geometry(name: string, id?: string): Promise<ProbeGeometryResponse>;
}

export interface RuntimeManifoldsService {
  list(): Promise<ManifoldListResponse>;
  get(namespace: string, name: string): Promise<ManifoldInfo>;
  create(request: CreateManifoldRequest): Promise<ManifoldInfo & { advisories: string[] }>;
  createDiscover(request: CreateDiscoverManifoldRequest): Promise<ManifoldInfo>;
  createFromTemplate(request: CreateManifoldFromTemplateRequest): Promise<ManifoldInfo>;
  delete(namespace: string, name: string): Promise<{ namespace: string; name: string; removed: boolean }>;
  search(query: string, limit?: number): Promise<{ results: RemoteManifoldInfo[] }>;
  install(
    request: InstallManifoldRequest,
    onEvent?: (event: RuntimeProgressEvent) => void,
    operationId?: string,
  ): Promise<ManifoldInfo>;
  merge(request: MergeManifoldRequest): Promise<ManifoldInfo>;
  fit(
    namespace: string,
    name: string,
    request: FitManifoldRequest,
    onEvent: (event: RuntimeProgressEvent) => void,
    operationId?: string,
  ): Promise<ManifoldInfo>;
  generate(
    request: GenerateManifoldRequest,
    onEvent: (event: RuntimeProgressEvent) => void,
    operationId?: string,
  ): Promise<ManifoldInfo>;
  drowseArchiveList(): Promise<{ packs: HostedManifoldPackInfo[] }>;
  drowseArchiveInstall(
    source: Blob,
    options: { force?: boolean },
    onEvent: (event: RuntimeProgressEvent) => void,
  ): Promise<HostedManifoldPackInfo>;
  drowseArchiveExport(primary: string): Promise<Blob>;
  drowseArchiveDelete(primary: string): Promise<{ id: string; removed: boolean }>;
}

export interface HostedManifoldPackInfo {
  portableAnchors?: boolean;
  id: string;
  namespace: string;
  name: string;
  template: string | null;
  installedAt: number;
  producerVersion: string;
  source: {
    uri: string;
    repository: string | null;
    revision: string | null;
  };
}

export interface RuntimeTemplatesService {
  list(): Promise<{ templates: TemplateSummary[] }>;
  get(namespace: string, name: string): Promise<TemplateDetail>;
  create(request: CreateTemplateRequest): Promise<TemplateDetail>;
  delete(namespace: string, name: string): Promise<{ namespace: string; name: string; removed: boolean }>;
  score(namespace: string, name: string, steering: string | null, operationId?: string): Promise<ScoreTemplateResponse>;
}

export interface RuntimeTreeService {
  replayCapabilities(): Promise<RuntimeTreeReplayCapabilities>;
  get(id?: string): Promise<LoomTreeJSON>;
  reset(id?: string): Promise<void>;
  restore(tree: LoomTreeJSON, id?: string): Promise<{ rev: number; root_id: string; active_node_id: string; nodes: number }>;
  active(id?: string): Promise<{ active_node_id: string; rev: number; messages: { role: string; content: string }[]; node_ids: string[] }>;
  navigate(nodeId: string, id?: string): Promise<{ active_node_id: string; rev: number; messages: { role: string; content: string }[]; node_ids: string[] }>;
  edit(nodeId: string, text: string, id?: string): Promise<LoomNodeJSON>;
  branch(nodeId: string, text: string, id?: string, role?: "user" | "assistant" | null): Promise<{ node_id: string; node: LoomNodeJSON; active_path: { active_node_id: string; rev: number; messages: { role: string; content: string }[]; node_ids: string[] } }>;
  /** The text goes on under `parentId` in other words: a node for each piece, one after the other, and the last is read. */
  graft(parentId: string, pieces: readonly GraftPiece[], id?: string): Promise<{ node_ids: string[] }>;
  delete(nodeId: string, id?: string): Promise<{ removed: number }>;
  star(nodeId: string, on: boolean, id?: string): Promise<LoomNodeJSON>;
  note(nodeId: string, text: string, id?: string): Promise<LoomNodeJSON>;
  edgeLabel(parentId: string, childId: string, id?: string): Promise<{ label: string }>;
  filter(expression: string, id?: string): Promise<FilterMatchesJSON>;
  diff(aId: string, bId: string, id?: string): Promise<NodeDiffJSON>;
  transcriptExport(nodeId: string | null, id?: string): Promise<{ yaml: string; node_id: string }>;
  transcriptLoad(yaml: string, mode: "default" | "here" | "merge", strict: boolean, id?: string): Promise<TranscriptLoadResponseJSON>;
  jointLogprobs(aId: string, bId: string, id?: string): Promise<import("../types").JointLogprobsJSON>;
  cast(id?: string): Promise<{ cast: Record<string, import("../types").CastMemberJSON> }>;
  castPut(label: string, body: { steering?: string | null; thinking?: boolean | null; seed?: number | null; notes?: string }, id?: string): Promise<{ label: string; member: import("../types").CastMemberJSON }>;
  castDelete(label: string, id?: string): Promise<void>;
}

/** What someone wrote (`role`), or, as the first of them, the first `tokens` tokens of what the model wrote there (`of`),
 *  with everything that was read of them. */
export type GraftPiece = { role: "user" | "assistant"; text: string } | { of: string; tokens: number };

export interface RuntimeTreeReplayCapabilities {
  jointLogprobs: {
    available: boolean;
    reason: string | null;
  };
}

export interface RuntimeInstrumentsService {
  setLive(family: InstrumentFamily, body: { enabled: boolean; layers?: number[] | null }, id?: string): Promise<InstrumentLiveState>;
  sources(family: InstrumentFamily, id?: string): Promise<SourcesResponse>;
  setLensSource(source: string, id?: string): Promise<{ source: string; live_layers: number[] }>;
  /**
   * Activate an exact instrument pack that is already resident in the loaded
   * runtime. Hosted mode never downloads through this service: optional pack
   * installation belongs to HostedController, and a newly installed/deleted
   * pack takes effect on the next model load.
   */
  activateInstalledPack(
    family: Exclude<InstrumentFamily, "geometry" | "units">,
    body: InstalledInstrumentPackActivationRequest,
    id?: string,
  ): Promise<InstalledInstrumentPackActivationResult>;
  /** In the browser, `("lens", { operation: "fetch" })` without a `source` makes a word's reading
   *  quick ahead of time: the lens files the installed packs left for later, then their matrices on
   *  the GPU, out of a reply's way. */
  startPreparation(family: InstrumentFamily, body: { operation: PreparationOp } & Record<string, unknown>, id?: string): Promise<PreparationStatusJSON>;
  preparationStatus(family: InstrumentFamily, id?: string): Promise<PreparationStatusJSON>;
  cancelPreparation(family: InstrumentFamily, id?: string): Promise<PreparationStatusJSON>;
  /**
   * How much of what a word's reading fetches is still to download on this
   * device, of how much (the files `startPreparation("lens")` would bring).
   * `words`: whether a lens is among them, by which a word can be steered.
   * Optional: a runtime whose lenses are all local may leave it undefined.
   */
  readingFiles?(id?: string): Promise<{ missingBytes: number; totalBytes: number; words: boolean }>;
  tokenReadout(
    family: InstrumentFamily,
    nodeId: string,
    rawIndex: number,
    options?: { topK?: number; steered?: boolean; raw?: boolean; layers?: string },
    id?: string,
    onProgress?: (event: RuntimeProgressEvent) => void,
  ): Promise<{ measurements: MeasurementsEnvelopeJSON }>;
  validateLensToken(word: string, id?: string): Promise<LensTokenValidationJSON>;
  validateSaeFeature(featureId: number, id?: string): Promise<{ id: number; label?: string | null; layer: number; max_act?: number | null }>;
  saeFeaturesMetadata(ids: number[], id?: string): Promise<SaeFeatureMetaResponse>;
  /**
   * One loom token, every layer: the replay envelope's `anatomy` (what the
   * residual reads as, what attention and the MLP added, the units that
   * pushed the token, the top heads' attention). Optional: a runtime without
   * it leaves it undefined (`replayCapabilities` tells the UI). The first may
   * wait for the lenses; `onProgress` gets the token readout's events, with
   * `phase` `fetching` (bytes) or `loading` (matrices).
   */
  tokenAnatomy?(
    nodeId: string,
    rawIndex: number,
    options?: TokenAnatomyOptions,
    id?: string,
    onProgress?: (event: RuntimeProgressEvent) => void,
  ): Promise<{ measurements: MeasurementsEnvelopeJSON }>;
  /**
   * Which earlier words one loom token looked at, and through which neurons:
   * the replay envelope's `attention` (lib/attention.ts). Optional, as
   * `tokenAnatomy`; `onProgress` as there.
   */
  tokenAttention?(
    nodeId: string,
    rawIndex: number,
    options?: TokenAttentionOptions,
    id?: string,
    onProgress?: (event: RuntimeProgressEvent) => void,
  ): Promise<{ measurements: MeasurementsEnvelopeJSON & { attention: TokenAttention } }>;
  /**
   * Every neuron's and head's activity over a loom node's tokens: the top
   * units by peak, traces of the requested units and one token's packed
   * population. Optional, as `tokenAnatomy`.
   */
  unitActivity?(
    nodeId: string,
    options?: UnitActivityOptions,
    id?: string,
  ): Promise<UnitActivityJSON & { attention?: AttentionActivity; peaks?: WholePeaks }>;
  /**
   * The lens at every layer of a run of positions: the grid a J-space is read as.
   * Columns are positions of the node's own forward (its prompt, then its
   * tokens), rows the layers the family reads. The last layer of the R family
   * is what the model put out there. Optional, as `tokenAnatomy`; `onProgress`
   * as there.
   */
  lensGrid?(
    nodeId: string,
    options?: LensGridOptions,
    id?: string,
    onProgress?: (event: RuntimeProgressEvent) => void,
  ): Promise<LensGridJSON>;
  /**
   * What led up to one box of `lensGrid`: how far its word stands above an
   * average one, as what the neurons, the attention neurons and the words
   * before gave it, a few steps back
   * (lib/circuit.ts). Optional, as `tokenAnatomy`; `onProgress` as there.
   */
  circuit?(
    nodeId: string,
    options: CircuitOptions,
    id?: string,
    onProgress?: (event: RuntimeProgressEvent) => void,
  ): Promise<Circuit>;
  /** One attention head's whole pattern over a node's positions. Optional, as `tokenAnatomy`. */
  headPattern?(
    nodeId: string,
    unit: string,
    options?: { steered?: boolean; raw?: boolean },
    id?: string,
  ): Promise<HeadPatternJSON>;
  /**
   * Unit reads (optional: a runtime without them omits these members, and
   * `unitReadsAvailable` hides the unit views). `unitRead` is one unit from
   * its weights: per neuron pole its writes and what it fires on, per head
   * its copies, suppressions and inputs, per OV neuron pole its write
   * and value row (and its gate), per QK neuron pole its key and query
   * rows, each through the depth rule's S/R pair, with firing statistics and
   * the catalog label; an expert's firing and label. A first read may wait
   * for its layer's lens files; `onProgress` then gets `phase` `fetching`
   * events in bytes.
   */
  unitRead?(
    unit: string,
    options?: { k?: number; hideHubs?: boolean },
    id?: string,
    onProgress?: (event: RuntimeProgressEvent) => void,
  ): Promise<UnitReadJSON | FittedReadJSON>;
  /** Neuron poles that write (`by: "writes"`) or fire on (`"fires"`) a token. */
  unitTop?(token: string, options?: { by?: "writes" | "fires"; layers?: string; k?: number }, id?: string): Promise<UnitTopJSON>;
  /** A direction (a selector, or a vector at a layer) split over each layer's neuron writes. */
  unitFind?(body: UnitFindBody, id?: string): Promise<UnitFindJSON>;
  /** The model's neuron-lens catalog binding; fetch it with `startPreparation("units", { operation: "fetch" })`. */
  unitCatalog?(id?: string): Promise<UnitCatalogJSON>;
  /** The catalog's labels for some units (both poles of a neuron, a head once; disk only). Optional, as the reads. */
  unitLabels?(units: string[], id?: string): Promise<UnitLabelsJSON>;
  /** One unit's whole entry in the model's neuron-lens catalog: every label, how often and how hard it fires in real text,
   *  and its top firings there. Null without a catalog, or without an entry. Optional, as the reads. */
  unitCatalogEntry?(unit: string, id?: string): Promise<UnitCatalogEntryJSON | null>;
  /** The residual stream itself, of a node (its prompt and its answer, as it ran) or of a text run by itself. */
  activations?(target: { nodeId: string } | { text: string }, options?: ActivationsOptions, id?: string): Promise<ActivationsResult>;
  /** Names a direction of one's own for steering: `vec/<name>_<hash>`, kept while the page is open. */
  defineVector?(name: string, directions: Record<number, Float32Array | number[]>, id?: string): Promise<OwnVectorInfo>;
  listVectors?(id?: string): Promise<{ vectors: OwnVectorInfo[] }>;
}

export interface OwnVectorInfo { selector: string; name: string; layers: number[]; width: number }

export interface ActivationsOptions {
  /** Layer indices or a selector (`all`, `workspace`, `3-8`); every layer by default. */
  layers?: number[] | string;
  /** After a layer's block (`out`, the steering included), or between its attention and its MLP (`mid`). */
  site?: "out" | "mid";
  start?: number;
  stop?: number;
  /** False runs a node without the steering it was written with. */
  steered?: boolean;
  raw?: boolean;
}

export interface ActivationsResult {
  layers: number[];
  start: number;
  stop: number;
  width: number;
  site: "out" | "mid";
  steering: string | null;
  /** Positions the node or the text has in all. */
  total: number;
  /** How many of them are a node's prompt; null for a text. */
  prompt_length: number | null;
  tokens: { position: number; token_id: number; token: string }[];
  /** `[layers, stop - start, width]`. */
  data: Float32Array;
}

export interface UnitCatalogEntryJSON {
  unit: string;
  url: string;
  credit: string;
  /** A neuron's two poles, a head's one row (`pole` null). */
  poles: {
    pole: "+" | "-" | null;
    label: UnitLabelJSON | null;
    /** The share of tokens it fires on in real text, over all of it and by kind (`web`, `chinese`, `code`, `chat`). */
    rate: number | null;
    slices: Record<string, number>;
    /** Its typical and its largest firing there. */
    top: number | null;
    max: number | null;
    /** Its top firings: the text around, the token marked ⟦ ⟧, where a head looked ⟪ ⟫. */
    contexts: string[];
  }[];
}

export interface TokenAnatomyOptions {
  /** Tokens per lens read (1-256, default 8). */
  k?: number;
  /** Neurons and heads per layer and across layers (1-64, default 8). */
  units?: number;
  /** Top heads whose attention is returned (0-16, default 4; 0 skips eager attention). */
  patterns?: number;
  steered?: boolean;
  raw?: boolean;
}

export interface LensGridOptions {
  /** `R`: what the state is disposed to say (default). `S`: what it has read. */
  family?: "R" | "S";
  /** `out`: a block's output (default). `mid`: after its attention, before its MLP. */
  site?: "out" | "mid";
  /** The positions `[start, stop)` read, at most 64 a call (default: the last 32); a `stop` past the end is the end. */
  start?: number;
  stop?: number;
  /** Tokens a cell (1-16, default 4). */
  k?: number;
  /** Vocabulary ids whose value and rank every cell reads as well (at most 8). */
  watch?: number[];
  steered?: boolean;
  raw?: boolean;
}

export type { HeadPatternJSON, LensGridJSON, LensGridTrack };

export interface UnitActivityOptions {
  /** Units across the node by peak |value| (1-1024, default 32). */
  top?: number;
  /** Units to trace token by token (`L8/n344`, `L20/Q3`). */
  units?: string[];
  /** One token whose whole population to return (packed float16). */
  rawIndex?: number;
  /** The population's layers (a layer selector; default every layer). */
  layers?: string;
  /** The attention neurons at work as well, of one kind: at `rawIndex`, else each at its peak. Only where `tokenAttention` is. */
  attention?: AttentionKind;
  /** Every neuron's strongest value over the node as well (and with `attention` every channel's), layer by layer. */
  whole?: boolean;
  steered?: boolean;
  raw?: boolean;
}

/** Which node-replay reads a runtime's instruments service offers. */
export interface RuntimeReplayCapabilities {
  tokenAnatomy: boolean;
  tokenAttention: boolean;
  unitActivity: boolean;
  lensGrid: boolean;
  circuit: boolean;
  headPattern: boolean;
}

export function replayCapabilities(
  instruments: RuntimeInstrumentsService,
): RuntimeReplayCapabilities {
  return {
    tokenAnatomy: typeof instruments.tokenAnatomy === "function",
    tokenAttention: typeof instruments.tokenAttention === "function",
    unitActivity: typeof instruments.unitActivity === "function",
    lensGrid: typeof instruments.lensGrid === "function",
    circuit: typeof instruments.circuit === "function",
    headPattern: typeof instruments.headPattern === "function",
  };
}

/** `unitFind`'s target: one steerable selector, or a residual vector at a layer. */
export type UnitFindBody =
  | { selector: string; k?: number; layers?: string }
  | { vector: number[]; layer: number; k?: number; layers?: string };

/** Whether this runtime serves the unit reads (the unit view, top, find and the catalog). */
export function unitReadsAvailable(client: Pick<RuntimeClient, "instruments">): boolean {
  return typeof client.instruments.unitRead === "function";
}

export interface InstalledInstrumentPackActivationRequest {
  source: string;
  layer?: number | null;
  contextBindingSha256?: string | null;
}

export interface InstalledInstrumentPackActivationResult {
  state: "active";
  family: "lens" | "sae";
  source: string;
  live: InstrumentLiveState;
  contextBindingSha256: string | null;
  reloadRequired: false;
}


/** Optional local-model experiments. Hosted and fake runtimes can omit this service. */
export interface RuntimeVerifyService {
  compare?(body: CompareSpec, progress?: (step: string) => void, signal?: AbortSignal): Promise<ComparisonReport>;
  calibrate?(body: CalibrationSpec, progress?: (step: string) => void, signal?: AbortSignal): Promise<CalibrationReport>;
  envelope(body: {
    capture?: boolean;
    selector: string; prompts: string[]; alphas?: string | number[]; max_tokens?: number;
    thresholds?: { kl_ceiling?: number; repetition_ceiling?: number; entropy_floor?: number; entropy_floor_ratio?: number | null };
  }): Promise<StabilityEnvelopeJSON>;
  nullTest(body: {
    capture?: boolean;
    selector: string; alpha?: number; n_nulls?: number; seed?: number; layers?: number[] | string;
    template?: string; value?: string; prompts?: string[]; positive?: string; negative?: string; probe?: string;
  }): Promise<NullArenaJSON>;
  counterbalanced(body: {
    capture?: boolean;
    protocol: "crossed_s4" | "multi_foil"; items: Record<string, unknown>[]; steering?: string;
    template?: string; clause_bias_threshold?: number; n_bootstrap?: number; seed?: number;
  }): Promise<CrossedS4JSON | MultiFoilJSON>;
}

export interface RuntimeWitnessService {
  seal(body: {
    result_id?: string; expected_revision?: number; include_bundle?: boolean;
    claims?: { id: string; metric: string; op: ">=" | "<=" | ">" | "<" | "=="; threshold: number; claimed_value: number }[];
    split_lockbox?: { dev_hashes?: string[]; eval_hashes?: string[]; excluded_hashes?: string[] };
  }): Promise<WitnessSealJSON>;
  openAudit(body: { bundle_sha256: string } | { workspace_revision: number } | { bundle: unknown }): Promise<AuditTicketJSON>;
  verify(body: { audit_id: string }): Promise<WitnessVerificationJSON>;
  replay(body: { audit_id: string }): Promise<WitnessReplayJSON>;
  sign(body: { audit_id: string; auditor_id: string; model: string; verdict: "APPROVED" | "VETOED"; findings: string[] }): Promise<AttestationJSON>;
  xray(body: { checks?: string[]; seed?: number; include_envelope?: boolean; max_tokens?: number; expected_revision?: number }): Promise<ModelXRayJSON>;
}
export interface RuntimePlatonicService {
  exportAnchors(body: { name: string; anchor_prompts?: string[] }): Promise<AnchorExport>;
  transfer(body: { name?: string; archive_base64?: string; n_nulls?: number; seed?: number; save?: boolean }): Promise<PlatonicTransferResponse>;
  exportCircuit(body: { units: string[]; probe_prompts: (string | ContrastItem)[] }): Promise<CircuitSignature>;
  transferCircuit(body: { signature: CircuitSignature; contrast_items: ContrastItem[]; n_null_circuits?: number;
    depth_tolerance?: number; seed?: number }): Promise<CircuitTransferReport>;
}

export interface RuntimeCompilerService {
  distill(body: { selector?: string; probe?: string; holdout_fraction?: number; texts: string[]; labels?: number[]; domain?: "auto" | "code" | "trace" | "prose";
    layer_band?: "all" | "middle" | "late"; layers?: number[];
    seed?: number; holdout_frac?: number; max_weights?: number; fidelity_threshold?: number }): Promise<CompileResponse>;
  backfill(node_id: string, probes: string[]): Promise<BackfillReport>;
  backfill(name: string, body: { leaf_node_id?: string; max_nodes?: number }): Promise<BackfillReport>;
  divergence(node_id: string, probe: string): Promise<DivergenceReport>;
  divergence(body: { node_id: string; probe_name: string; mu?: number; sigma?: number;
    conf_floor?: number; doubt_ceiling?: number; p_token?: (number | null)[] }): Promise<DivergenceReport>;
}

export interface RuntimeClient {
  readonly adapters?: never;
  readonly memory?: never;
  readonly substrates?: never;
  readonly compiler?: RuntimeCompilerService;
  readonly platonic?: RuntimePlatonicService;
  readonly verify?: RuntimeVerifyService;
  readonly witness?: RuntimeWitnessService;
  readonly mode: RuntimeMode;
  readonly sessions: RuntimeSessionsService;
  readonly profiles: RuntimeProfilesService;
  readonly probes: RuntimeProbesService;
  readonly manifolds: RuntimeManifoldsService;
  readonly templates: RuntimeTemplatesService;
  readonly tree: RuntimeTreeService;
  readonly instruments: RuntimeInstrumentsService;
  readonly events: RuntimeEventChannel;
  dispose(): Promise<void>;
}

export interface RuntimeServiceMap {
  platonic: RuntimePlatonicService;
  compiler: RuntimeCompilerService;
  witness: RuntimeWitnessService;
  verify: RuntimeVerifyService;
  sessions: RuntimeSessionsService;
  profiles: RuntimeProfilesService;
  probes: RuntimeProbesService;
  manifolds: RuntimeManifoldsService;
  templates: RuntimeTemplatesService;
  tree: RuntimeTreeService;
  instruments: RuntimeInstrumentsService;
}

export type RuntimeServiceName = keyof RuntimeServiceMap;

export const RUNTIME_SERVICE_METHODS = Object.freeze({
  platonic: Object.freeze({ exportAnchors: true, transfer: true, exportCircuit: true, transferCircuit: true }),
  compiler: Object.freeze({ distill: true, backfill: true, divergence: true }),
  witness: Object.freeze({ seal: true, openAudit: true, verify: true, replay: true, sign: true, xray: true }),
  verify: Object.freeze({ compare: true, calibrate: true, envelope: true, nullTest: true, counterbalanced: true }),
  sessions: Object.freeze({
    operationStatus: true,
    list: true,
    get: true,
    patch: true,
    validateSteering: true,
  }),
  profiles: Object.freeze({
    list: true,
    get: true,
    correlation: true,
    pairwise: true,
    extract: true,
  }),
  probes: Object.freeze({
    list: true,
    attach: true,
    detach: true,
    geometry: true,
  }),
  manifolds: Object.freeze({
    list: true,
    get: true,
    create: true,
    createDiscover: true,
    createFromTemplate: true,
    delete: true,
    search: true,
    install: true,
    merge: true,
    fit: true,
    generate: true,
    drowseArchiveList: true,
    drowseArchiveInstall: true,
    drowseArchiveExport: true,
    drowseArchiveDelete: true,
  }),
  templates: Object.freeze({
    list: true,
    get: true,
    create: true,
    delete: true,
    score: true,
  }),
  tree: Object.freeze({
    replayCapabilities: true,
    get: true,
    reset: true,
    restore: true,
    active: true,
    navigate: true,
    edit: true,
    branch: true,
    graft: true,
    delete: true,
    star: true,
    note: true,
    edgeLabel: true,
    filter: true,
    diff: true,
    transcriptExport: true,
    transcriptLoad: true,
    jointLogprobs: true,
    cast: true,
    castPut: true,
    castDelete: true,
  }),
  instruments: Object.freeze({
    setLive: true,
    sources: true,
    setLensSource: true,
    activateInstalledPack: true,
    startPreparation: true,
    preparationStatus: true,
    cancelPreparation: true,
    readingFiles: true,
    tokenReadout: true,
    validateLensToken: true,
    validateSaeFeature: true,
    saeFeaturesMetadata: true,
    tokenAnatomy: true,
    tokenAttention: true,
    unitActivity: true,
    lensGrid: true,
    circuit: true,
    headPattern: true,
    unitRead: true,
    unitTop: true,
    unitFind: true,
    unitCatalog: true,
    unitLabels: true,
    unitCatalogEntry: true,
    activations: true,
    defineVector: true,
    listVectors: true,
  }),
}) satisfies {
  [Service in RuntimeServiceName]: Readonly<
    Record<Extract<keyof RuntimeServiceMap[Service], string>, true>
  >;
};

export function isRuntimeServiceMethod(
  service: RuntimeServiceName,
  method: string,
): method is Extract<keyof RuntimeServiceMap[typeof service], string> {
  return Object.hasOwn(RUNTIME_SERVICE_METHODS[service], method);
}

/** What one installed model keeps on this device. */
export interface ModelHoldings {
  modelVariantId: string;
  /** The model and what installs with it. */
  bytes: number;
  /** The files that looking inside a word goes through, a layer at a time: what is here of them, of how much. */
  reading: { held: number; total: number };
}

export interface HostedController {
  readonly snapshot: RuntimeSnapshot;
  subscribe(listener: (snapshot: RuntimeSnapshot) => void): () => void;
  check(): Promise<RuntimeCapabilities>;
  catalog(): Promise<CatalogDocument>;
  recommend(
    catalog: CatalogDocument,
    preference: ModelPreference,
    contextTokens?: number,
    language?: string,
    options?: { explicitOomRetry?: boolean },
  ): ModelRecommendation[];
  download(
    modelVariantId: string,
    onProgress?: (progress: DownloadProgress) => void,
    options?: { contextTokens?: number; explicitUnsafeOverride?: boolean },
  ): Promise<DownloadWorkerResult>;
  downloadPack(
    modelVariantId: string,
    packId: string,
    onProgress?: (progress: DownloadProgress) => void,
  ): Promise<PackDownloadWorkerResult>;
  cancelDownload(): Promise<void>;
  cancelFitting(): Promise<void>;
  deleteModel(modelVariantId: string): Promise<void>;
  deletePack(packId: string): Promise<void>;
  /** What each installed model keeps here. */
  holdings(): Promise<ModelHoldings[]>;
  /** Delete the files looking inside a word goes through; the model stays, open or not. */
  deleteReading(modelVariantId: string): Promise<void>;
  clearAll(): Promise<void>;
  requestPersistence(onLateGranted?: () => void): Promise<boolean>;
  refreshStorage(): Promise<RuntimeCapabilities["storage"]>;
  load(
    modelVariantId: string,
    contextTokens: number,
    options?: { explicitUnsafeOverride?: boolean; resetSession?: boolean },
  ): Promise<void>;
  unload(): Promise<void>;
  dispose(): Promise<void>;
}

export type WorkerCommandName =
  | "check"
  | "catalog"
  | "download"
  | "download_pack"
  | "cancel"
  | "cancel_fitting"
  | "cancel_study"
  | "delete"
  | "clear"
  | "persist"
  | "storage"
  | "holdings"
  | "load"
  | "unload"
  | "takeover"
  | "request"
  | "submit"
  | "generate"
  | "stop";

export interface RuntimeServiceRequest {
  service: RuntimeServiceName;
  method: string;
  args: unknown[];
}

type WorkerCommandPayloads = {
  check: undefined;
  catalog: undefined;
  download: {
    modelVariantId: string;
    contextTokens: number;
    explicitUnsafeOverride?: boolean;
  };
  download_pack: {
    modelVariantId: string;
    packId: string;
  };
  cancel: undefined;
  cancel_fitting: undefined;
  cancel_study: { requestId: string };
  /** "reading": the files that looking inside a word of this model variant goes through. */
  delete: { kind: "model" | "pack" | "reading"; id: string };
  clear: undefined;
  persist: undefined;
  storage: undefined;
  holdings: undefined;
  load: {
    modelVariantId: string;
    contextTokens: number;
    explicitUnsafeOverride?: boolean;
    resetSession?: boolean;
  };
  unload: undefined;
  takeover: undefined;
  request: RuntimeServiceRequest;
  submit: WSSubmitRequest;
  generate: WSGenerateRequest;
  stop: { requestId?: string } | undefined;
};

export type WorkerRequest = {
  [K in WorkerCommandName]: {
    protocolVersion: typeof RUNTIME_PROTOCOL_VERSION;
    requestId: string;
    command: K;
    payload: WorkerCommandPayloads[K];
  };
}[WorkerCommandName];

export interface WorkerSuccessResponse {
  protocolVersion: typeof RUNTIME_PROTOCOL_VERSION;
  kind: "response";
  requestId: string;
  ok: true;
  result: unknown;
}

export interface WorkerErrorResponse {
  protocolVersion: typeof RUNTIME_PROTOCOL_VERSION;
  kind: "response";
  requestId: string;
  ok: false;
  error: RuntimeFailure;
}

export type WorkerEventName =
  | "status"
  | "progress"
  | "started"
  | "generation_progress"
  | "token"
  | "done"
  | "tree_mutated"
  | "device_lost"
  | "error";

export type WorkerFailureScope =
  | "lifecycle"
  | "download"
  | "generation"
  | "fitting"
  | "transport";

export interface WorkerScopedFailure {
  scope: WorkerFailureScope;
  failure: RuntimeFailure;
}

export interface WorkerEventEnvelope {
  protocolVersion: typeof RUNTIME_PROTOCOL_VERSION;
  kind: "event";
  requestId: string | null;
  sequence: number;
  generationId: string | null;
  event: WorkerEventName;
  payload:
    | RuntimeSnapshot
    | DownloadProgress
    | WSServerMessage
    | RuntimeFailure
    | WorkerScopedFailure;
}

export type WorkerMessage =
  | WorkerSuccessResponse
  | WorkerErrorResponse
  | WorkerEventEnvelope;
