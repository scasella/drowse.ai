// What the way in knows and can do: which model is chosen, what has come of it, what was written to it meanwhile, and how
// the app is to look. The shell (HostedShellController) does the work; this says where it stands.
import { userFacingError } from "../../lib/runtime/userFacingError";
import type { HostedModelOption, HostedShellController, HostedShellSnapshot } from "../../lib/shell";
import type { BrowserRuntimeClass } from "../../lib/runtime/contracts";
import { APP_MODES, keepMode, keptMode, type AppMode } from "../../lib/appMode";
import { storageShortfallBytes } from "../../lib/runtime/recommendation";
import { formatBytes } from "../../lib/format/bytes";
import { firstOffer } from "./modelSelection";

/** The sample uses a named experiment, never a prompt or executable recipe in a URL. */
export function compareIntent(query: URLSearchParams) {
  const trial = query.get("compare");
  return trial === "humor" || trial === "calibrate" ? trial : null;
}

const DRAFT = "drowse.pendingPrompt.v1";
const read = (key: string): string => { try { return sessionStorage.getItem(key) ?? ""; } catch { return ""; } };
/** A first message for the app to send as soon as it is open; none, to have nothing sent. */
/** A model whose download was broken off, by a closed page or a lost connection: one goes on with that before another is offered. */
const begunHere = (models: readonly HostedModelOption[]): string | null => models.find((one) => !one.setupComplete && one.fit !== "blocked" && one.catalogAvailable !== false && (one.installed || (one.partialBytes ?? 0) > 0))?.id ?? null;
/** How much of what was to come of a model is here from an earlier time, from 0 to 1. */
/** Every model that is here goes on with a text: what is kept are texts then, and no chats. */
export const onlyTexts = (models: readonly HostedModelOption[]): boolean => { const here = models.filter(({ setupComplete }) => setupComplete); return here.length > 0 && here.every(({ modelType }) => modelType === "base"); };
export const cameBefore = (model: HostedModelOption): number => model.partialBytes ? Math.min(1, model.partialBytes / Math.max(1, model.remainingDownloadBytes)) : 0;
export function keepMessage(text: string | null): void { try { if (text) sessionStorage.setItem(DRAFT, text); else sessionStorage.removeItem(DRAFT); } catch { /* (It is only not kept over a reload.) */ } }
export { APP_MODES };
/** What has been written to a model that isn't here yet and wasn't sent: the app goes on with it. */
export const begun = { text: "" };

/** The app's view, chosen at the door: it opens in it. */
class View { mode = $state<AppMode>(keptMode() ?? "simple"); set = (next: AppMode): void => { this.mode = next; keepMode(next); }; }
export const view = new View();

/** Where the chosen model stands. */
export type Step = "checking" | "unable" | "none" | "blocked" | "get" | "kept" | "asking" | "coming" | "stopping" | "paused" | "failed" | "here" | "opening" | "stuck";
const MOVING: readonly Step[] = ["asking", "coming", "stopping", "opening"];

export class Door {
  snapshot = $state.raw<HostedShellSnapshot>({ phase: "idle", headline: "", detail: "", checks: [], models: [], download: { available: false, phase: "locked", reason: "" }, runtime: { available: false, phase: "locked", reason: "" } });
  /** The model that is looked at. */
  chosen = $state<string | null>(null);
  /** The first message, written before there is anyone to read it. */
  message = $state(read(DRAFT));
  /** It has been sent, and waits. */
  queued = $state(read(DRAFT).trim() !== "");
  /** Someone is asked whether they are sure: to load a model this device may not hold, or to remove something. */
  asking = $state<{ what: "risk" | "remove" | "discard"; id: string } | null>(null);
  error = $state<string | null>(null);
  told = $state<string | null>(null);
  busy = $state(false);
  /** It is on its way open: from the word go, and as soon as the last of its files is here. */
  private entering = $state(false);
  runtimeClass = $state<BrowserRuntimeClass | null>(null);
  apple = $state(false);
  /** Whether asking the browser to protect the storage has been refused. */
  refused = $state(false);

  readonly models = $derived(this.snapshot.models);
  readonly model = $derived(this.models.find(({ id }) => id === this.chosen) ?? null);
  readonly own = $derived(this.snapshot.download.modelVariantId === this.chosen && this.chosen !== null);
  readonly progress = $derived(this.own ? this.snapshot.download.progress : undefined);
  readonly able = $derived(this.snapshot.phase === "supported" && this.models.some(({ fit }) => fit !== "blocked"));
  readonly step = $derived.by((): Step => {
    const { phase, download, runtime } = this.snapshot, model = this.model;
    if (phase === "idle" || phase === "checking") return "checking";
    if (phase !== "supported" || (this.snapshot.catalogError !== undefined && !this.models.some(({ installed }) => installed))) return "unable";
    if (!model) return "none";
    // (Once it is ready the app is put up behind this page, which stays as it is until the app stands there.)
    if ((this.entering || runtime.phase === "loading" || runtime.phase === "ready") && (runtime.modelVariantId ?? model.id) === model.id && (this.own ? download.phase !== "downloading" && download.phase !== "requesting_persistence" : true)) return "opening";
    if (runtime.phase === "failed" && (runtime.modelVariantId ?? model.id) === model.id) return "stuck";
    if (this.own && download.phase === "requesting_persistence") return "asking";
    if (this.own && download.phase === "downloading") return "coming";
    if (this.own && download.phase === "cancelling") return "stopping";
    if (this.own && download.phase === "failed") return "failed";
    if (this.own && download.phase === "paused") return "paused";
    if (model.setupComplete && model.remainingDownloadBytes === 0) return "here";
    if (model.fit === "blocked") return "blocked";
    return model.partialBytes || model.installed ? "kept" : "get";
  });
  readonly moving = $derived(MOVING.includes(this.step));
  /** Files come now, for whichever model: another can't be fetched or opened meanwhile. */
  readonly loading = $derived(["requesting_persistence", "downloading", "cancelling"].includes(this.snapshot.download.phase) || this.snapshot.runtime.phase === "loading" || this.busy);
  /** How much of what was to come is here, from 0 to 1. */
  readonly share = $derived.by(() => {
    if (this.step === "here" || this.step === "opening" || this.step === "stuck") return 1;
    if (this.progress && this.progress.bytesTotal > 0 && this.step !== "get") return Math.min(1, this.progress.bytesReceived / this.progress.bytesTotal);
    const { model } = this;
    return model ? cameBefore(model) : 0;
  });
  readonly left = $derived.by(() => {
    const { progress } = this;
    if (!progress) return "Starting";
    if (progress.bytesTotal > 0 && progress.bytesReceived >= progress.bytesTotal) return "Checking the files";
    if (progress.offline) return "Waiting for a connection";
    if (progress.stalled) return "Waiting for data";
    return this.wait ? `About ${this.wait} left` : "Downloading";
  });
  /** About how long it still takes, in words, once that can be told. */
  wait = $state<string | null>(null);
  /** What came when, over the last half minute; and the last word given, which is counted down until it is clearly wrong. */
  private came: { at: number; got: number }[] = [];
  private word: { at: number; left: number } | null = null;
  private time({ phase, progress }: HostedShellSnapshot["download"]): void {
    if (phase !== "downloading" || !progress || progress.offline || progress.stalled || progress.bytesReceived >= progress.bytesTotal) { this.came = []; this.word = null; this.wait = null; return; }
    const at = performance.now() / 1000, got = progress.bytesReceived;
    if (this.came.length && got < this.came.at(-1)!.got) this.came = [];
    this.came.push({ at, got });
    while (this.came.length > 2 && at - this.came[1].at > 30) this.came.shift();
    const first = this.came[0], took = at - first.at;
    if (took < 4 || got <= first.got) return;
    const left = ((progress.bytesTotal - got) * took) / (got - first.got), told = this.word && this.word.left - (at - this.word.at);
    if (told === null || (at - this.word!.at > 8 && Math.abs(left - told) > 0.3 * Math.max(told, 12))) this.word = { at, left };
    this.wait = spoken(this.word!.left - (at - this.word!.at));
  }
  readonly loose = $derived((this.snapshot.storage !== undefined && this.snapshot.storage.persisted !== true) || this.snapshot.download.persistenceDenied === true);

  private picked = false;
  constructor(readonly controller: HostedShellController, private readonly how: { compare?: boolean; first: boolean; wanted: string | null; reopen: boolean; onopen: () => void }) {}

  /** Follow the shell. */
  start(): () => void {
    return this.controller.subscribe((next) => {
      const signals = this.controller.capabilities()?.signals;
      this.apple = signals?.appleMobile === true;
      this.runtimeClass = signals?.runtimeClass ?? null;
      this.snapshot = next;
      this.time(next.download);
      if (this.chosen && next.models.some(({ id }) => id === this.chosen)) return void this.reopen(next);
      const wanted = this.how.wanted ?? (next.download.phase === "idle" || next.download.phase === "locked" ? undefined : next.download.modelVariantId);
      this.chosen = next.models.find(({ id }) => id === wanted)?.id ?? null;
      if (this.chosen === null && this.how.first && !this.picked && next.phase === "supported" && next.models.length) {
        this.picked = true;
        this.chosen = begunHere(next.models) ?? firstOffer(next.models);
      }
      void this.reopen(next);
    });
  }
  private reopened = false;
  private async reopen(next: HostedShellSnapshot): Promise<void> {
    if (!this.how.reopen || this.reopened || next.phase !== "supported" || !next.runtime.available || next.runtime.phase !== "unloaded") return;
    const model = next.models.find(({ id }) => id === next.selectedModelVariantId) ?? next.models.find(({ setupComplete }) => setupComplete);
    if (!model?.setupComplete || model.fit === "blocked" || model.requiresOomRetry) return;
    this.reopened = true;
    this.chosen = model.id;
    await this.open();
  }

  choose(id: string): void { if (this.loading && id !== this.chosen) return; this.chosen = id; this.asking = null; this.error = null; }

  // ---- what is written meanwhile

  write(text: string): void { this.message = begun.text = text; this.queued = false; keepMessage(null); }
  send(): void { const text = this.message.trim(); if (!text) return; this.message = text; begun.text = ""; this.queued = true; keepMessage(text); }
  take(): void { this.queued = false; begun.text = this.message; keepMessage(null); }
  /** A text for a model that goes on with it: it can still be written on while it waits, and isn't tidied up. */
  text(now: string): void { this.message = now; if (this.queued && !now.trim()) this.queued = false; if (this.queued) keepMessage(now); else begun.text = now; }
  waits(on: boolean): void { if (on && !this.message.trim()) return; this.queued = on; begun.text = on ? "" : this.message; keepMessage(on ? this.message : null); }

  // ---- what can be done

  /** What this device is given first: the smallest of those that may run here, where none is known to. */
  private readonly suggested = $derived(firstOffer(this.models));
  /** How large a model this device is trusted with: the largest that runs here, or the suggested one. */
  private readonly trusted = $derived(Math.max(0, ...this.models.filter((one) => one.id === this.suggested || (one.setupComplete && (one.fit === "recommended" || one.fit === "eligible"))).map((one) => one.modelDownloadBytes)));
  /** Whether this device may not hold it, and nobody has said to try. (Nobody is asked about the suggested one or a smaller one, unless it ran out of memory here before.) */
  risky(model: HostedModelOption): boolean { return model.requiresOomRetry === true || (model.fit === "uncertain" && model.id !== this.suggested && model.modelDownloadBytes >= this.trusted); }
  /** (The model itself has to fit. Its neurons come afterwards, as far as there is room.) */
  short(model: HostedModelOption): number { return model.setupComplete || model.catalogAvailable === false ? 0 : storageShortfallBytes(model.remainingDownloadBytes, this.snapshot.storage?.availableBytes); }

  /** Fetch the chosen model, and open it when it is here. */
  async get(sure = false): Promise<void> {
    const { model } = this;
    if (!model || this.loading) return;
    if (this.risky(model) && !sure) { this.asking = { what: "risk", id: model.id }; return; }
    this.asking = null; this.error = null; this.told = null;
    try {
      const come = this.controller.subscribe(({ download }) => { if (download.phase === "installed" && download.modelVariantId === model.id) this.entering = true; });
      try { await this.controller.download(model.id, { explicitUnsafeOverride: sure || model.fit === "uncertain" }); } finally { come(); }
      const next = this.controller.current(), now = next.models.find(({ id }) => id === model.id);
      if (now?.installed && next.download.phase === "installed" && next.runtime.available && next.runtime.phase !== "ready") await this.open({ sure });
    } catch { /* (The shell's own state says what went wrong.) */ } finally { this.entering = false; }
  }
  pause(): void { void this.controller.cancelDownload(); }
  /** Open the chosen model where it was left, or with a new chat. (Every chat is in the library, so a new one loses nothing.) */
  async open({ fresh = !this.how.compare && (this.queued || (this.model?.modelType === "base" && begun.text.trim() !== "")), sure = false, id = this.chosen }: { fresh?: boolean; sure?: boolean; id?: string | null } = {}): Promise<void> {
    if (!id || this.snapshot.runtime.phase === "loading") return;
    const model = this.models.find((one) => one.id === id);
    if (model && this.risky(model) && !sure) { this.chosen = id; this.asking = { what: "risk", id }; return; }
    this.chosen = id; this.asking = null; this.error = null;
    try { await this.controller.open(id, { resetSession: fresh }); this.how.onopen(); } catch { /* (As above.) */ }
  }
  async remove(id: string): Promise<void> {
    if (this.loading) return;
    const name = this.models.find((one) => one.id === id)?.name ?? "The model";
    await this.working(async () => { await this.controller.deleteModel(id); this.told = `${name} is off this device. Its chats are kept.`; }, "The model could not be removed. Close other Drowse tabs and try again.");
  }
  async discard(id: string): Promise<void> {
    if (this.loading || !this.controller.discardPartialDownload) return;
    await this.working(() => this.controller.discardPartialDownload!(id), "The kept files could not be removed. Close other Drowse tabs and try again.");
  }
  pack(id: string, pack: string, selected: boolean): void {
    try { this.controller.setOptionalPackSelected(id, pack, selected); this.error = null; } catch (error) { this.error = userFacingError(error, "That could not be changed. Try again."); }
  }
  async protect(): Promise<void> {
    if (this.busy) return;
    await this.working(async () => { const kept = await this.controller.retryPersistence(); this.refused = !kept; }, "The browser did not answer. Try again.");
  }
  private async working(run: () => Promise<void>, failed: string): Promise<void> {
    this.busy = true; this.error = null;
    try { await run(); this.asking = null; } catch (error) { this.error = userFacingError(error, failed); } finally { this.busy = false; }
  }
}

function spoken(seconds: number): string {
  if (seconds < 55) return `${Math.max(10, Math.round(seconds / 10) * 10)} seconds`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes === 1 ? "a minute" : `${minutes} minutes`;
  const hours = Math.round(seconds / 1800) / 2;
  return hours === 1 ? "an hour" : `${hours} hours`;
}

/** The neurons that come with it and aren't here yet. */
export const neuronsToCome = (model: HostedModelOption): number => model.reading?.wanted ? Math.max(0, model.reading.total - model.reading.held) : 0;
/** The size that is still to come, its neurons with it, or what it takes up once it is here. */
export const sizeOf = (model: HostedModelOption): string => formatBytes(model.setupComplete || model.remainingDownloadBytes === 0 ? model.firstRunBytes + (model.reading?.held ?? 0) : model.remainingDownloadBytes + neuronsToCome(model));
