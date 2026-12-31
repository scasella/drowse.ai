/**
 * Seal experiment receipts or a Loom path in drowse's witness format. Verify the
 * bundle before replay and require a saved plan for each custom generation.
 * Bounded snapshots, audit tickets and the signing key live for one model load.
 */
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { RuntimeServiceRequest, RuntimeWitnessService } from "../../../lib/runtime/contracts";
import type { AuditTicketJSON, TemplateDetail, WitnessReplayJSON } from "../../../lib/types";
import { ensure, recompute, same, type Receipt } from "../../../lib/witness/metrics";
import { canonical, checkedEvidence, digest, evaluationHashes, inventory, maxBytes, recordProgram, verifyWitnessBundle,
  type Evidence, type SealOptions, type WitnessBundle } from "../../../lib/witness/verifyWitnessBundle";
import { backendError } from "../browserBackendSession";
import type { BrowserLoomRuntime } from "../browserLoom";
import type { CompiledMelatoninSteering, MelatoninGenerationPlan } from "./melatoninGeneration";
import { evidence, generate, runCounterbalanced, runEnvelope, runNullTest, type ResearchContext } from "./browserVerify";
import { runModelXray } from "./browserXray";

type Identity = { model_source_fingerprint: string; loaded_model_fingerprint: string; drowse_version: string };
type Loom = BrowserLoomRuntime<CompiledMelatoninSteering>;
type ReplayInputs = { request?: RuntimeServiceRequest; template?: TemplateDetail; system?: string | null };
type Run = ReplayInputs & { capture: Evidence };

export function sealWitnessBundle(capture: Evidence, identity: Identity, options: SealOptions = {}): WitnessBundle {
  const { protocol, receipts, programs } = capture;
  const split = options.split_lockbox;
  const lock = { dev_hashes: [...new Set(split?.dev_hashes)], excluded_hashes: [...new Set(split?.excluded_hashes)],
    eval_hashes: [...new Set([...(split?.eval_hashes ?? []), ...evaluationHashes(receipts)])] };
  const files: Record<string,string> = {
    "program.json": "null",
    "receipts.jsonl": receipts.map(canonical).join("\n") + "\n",
    "claims.json": canonical({ summary: recompute(protocol,receipts), claims: options.claims ?? [] }),
    "split_lockbox.json": canonical(lock),
  };
  Object.entries(programs).forEach(([hash,text], i) => {
    ensure(hash === digest(text), "Program digest mismatch");
    files[i ? "program-" + hash + ".json" : "program.json"] = text;
  });
  files["manifest.json"] = canonical({ ...identity, protocol, format_version: 1, created_at_utc: new Date().toISOString(),
    capture_sha256: null, git_revision: null, sha256_inventory: inventory(files) });
  return { files, bundle_sha256: digest(canonical(files)) };
}

function captureLoom(loom: Loom) {
  const capture = evidence("custom");
  for (const { node, plan, program } of loom.witnessPath()) {
    const steering = plan.steeringExpression ?? null;
    const row: Receipt = { item_id: node.id, prompt: plan.input.kind === "chat" ? plan.input.messages : plan.input.prompt,
      raw: plan.input.kind === "raw", text: node.text, token_ids: node.raw_token_ids!,
      logprobs: [...(node.thinking_tokens ?? []),...(node.tokens ?? [])].map(t => t.logprob),
      scores: node.aggregate_readings, gen_seat: node.role, seed: node.recipe!.seed, sampling: plan.sampling,
      system_prompt: node.recipe!.system_prompt ?? null, thinking: plan.thinking ?? false, steering,
      plan: JSON.parse(JSON.stringify(plan)) };
    ensure(!steering || program,"Missing live steering program");
    recordProgram(capture,row,program);
    capture.receipts.push(row);
  }
  return capture;
}

async function experiment(ctx: ResearchContext, request: RuntimeServiceRequest) {
  const [body] = request.args;
  switch (request.method) {
    case "envelope": return runEnvelope(ctx,body as Parameters<typeof runEnvelope>[1]);
    case "nullTest": return runNullTest(ctx,body as Parameters<typeof runNullTest>[1]);
    case "counterbalanced": return runCounterbalanced(ctx,body as Parameters<typeof runCounterbalanced>[1]);
    case "xray": return runModelXray(ctx,body as Parameters<typeof runModelXray>[1]);
    default: throw new Error("Unknown experiment");
  }
}

function drift(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") {
    const delta = Math.abs(a-b);
    return Number.isFinite(delta) ? delta : 0;
  }
  let max = 0;
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const key of Object.keys(a)) max = Math.max(max,drift((a as Receipt)[key],(b as Receipt)[key]));
  }
  return max;
}

export async function replayWitness(ctx: ResearchContext, bundle: WitnessBundle, request?: RuntimeServiceRequest) {
  const old = checkedEvidence(bundle);
  if (!request && old.protocol === "xray") {
    const first = old.receipts[0];
    request = { service: "witness", method: "xray", args: [{
      checks: old.receipts.map(r => String(r.item_id)),
      seed: Number(first?.seed ?? 0), max_tokens: Number(first?.max_tokens ?? 24),
    }] };
  }
  if (!request && (old.protocol !== "custom" || !old.receipts.every(row =>
    row.plan && typeof row.plan === "object" && !Array.isArray(row.plan)))) {
    throw backendError("WITNESS_SESSION_REQUIRED", "This protocol can only be replayed in the session that captured it");
  }
  const report: WitnessReplayJSON = { total: 0, exact_matches: 0, exact_match_rate: 0,
    max_logprob_drift: 0, max_metric_drift: 0, max_logit_drift: null };
  function compare(a: Receipt, b: Receipt) {
    ensure(b,"Replay roster changed");
    for (const key of ["panels","trials"] as const) if (a[key]) {
      ensure(a[key].length === b[key]?.length,"Replay roster changed");
      a[key].forEach((p,i) => compare(p as Receipt,b[key]![i] as Receipt));
    }
    if (a.panels || a.trials) {
      if (a.result) compare(a.result,b.result!);
      return;
    }
    report.total++;
    if (same(a,b)) report.exact_matches++;
    for (const [key,value] of Object.entries(a)) {
      const delta = drift(value,b[key]);
      if (key === "logits") report.max_logit_drift = Math.max(report.max_logit_drift ?? 0,delta);
      else if (key === "logprobs") report.max_logprob_drift = Math.max(report.max_logprob_drift,delta);
      else if (!["text","token_ids"].includes(key)) report.max_metric_drift = Math.max(report.max_metric_drift,delta);
    }
  }
  ctx.progress("Replaying witness");
  if (request) {
    const { capture } = await experiment(ctx,request);
    ensure(same(old.programs,capture.programs) && old.receipts.length === capture.receipts.length, "Program or roster changed");
    old.receipts.forEach((row,i) => compare(row,capture.receipts[i]));
  } else for (const row of old.receipts) {
    const hookProgram = row.steering ? await ctx.compile(row.steering) : null;
    ensure(hookProgram ? digest(hookProgram.program!.toJson!()) === row.program_sha256 : !row.program_sha256, "Program changed");
    const fresh = await generate(ctx,{ ...row.plan as MelatoninGenerationPlan, hookProgram });
    const { token_ids, logprobs, text, scores } = row;
    compare({ token_ids, logprobs, text, scores },fresh);
  }
  report.exact_match_rate = report.exact_matches / report.total;
  return report;
}

// A bounded store per model load. Tickets bind an immutable snapshot. Signing has
// no write path to either the snapshot or Loom, and the session key never leaves the worker.
class Retained<T> {
  private entries = new Map<string,{ value: T; bytes: number }>();
  private size = 0;
  has(key: string) { return this.entries.has(key); }
  put(key: string, value: T) {
    const bytes = new TextEncoder().encode(JSON.stringify(value)).length;
    ensure(bytes <= maxBytes,"Experiment exceeds witness size limit");
    this.size += bytes - (this.entries.get(key)?.bytes ?? 0);
    this.entries.set(key,{ value,bytes });
    while (this.entries.size > 32 || this.size > maxBytes) {
      const first = this.entries.keys().next().value!;
      this.size -= this.entries.get(first)!.bytes;
      this.entries.delete(first);
    }
  }
  get(key: string) {
    const item = this.entries.get(key);
    ensure(item,"Unknown or expired witness");
    return item.value;
  }
}
export class BrowserWitness {
  private runs = new Retained<Run>();
  private bundles = new Retained<ReplayInputs & { bundle: WitnessBundle }>();
  private tickets = new Map<string,AuditTicketJSON>();
  private key = crypto.getRandomValues(new Uint8Array(32));

  async request(ctx: ResearchContext, loom: Loom, identity: Identity, req: RuntimeServiceRequest) {
    const body = req.args[0] as SealOptions & { capture?: boolean; audit_id?: string };
    const revision = loom.revision;
    ensure(body.expected_revision === undefined || body.expected_revision === revision, "Workspace revision changed");
    if (req.service === "verify" || req.method === "xray") {
      // A template can be edited or deleted after capture. Replay the original
      // context and prefix even if its name now resolves to a different draft.
      let template: TemplateDetail | undefined;
      const { capture,result } = await experiment({ ...ctx, template: async key =>
        template = structuredClone(await ctx.template(key)) }, req);
      if (!body.capture && req.method !== "xray") return result;
      const result_id = crypto.randomUUID();
      this.runs.put(result_id,{ capture, request: structuredClone(req), template, system: ctx.system });
      return { ...result, result_id, ...(req.method === "xray" ? {
        loaded_model_fingerprint: identity.loaded_model_fingerprint, model_source_fingerprint: identity.model_source_fingerprint,
      } : {}) };
    }
    const seal = (options: SealOptions) => {
      const { capture, ...inputs }: Run = options.result_id ? this.runs.get(options.result_id) : { capture: captureLoom(loom) };
      ensure(revision === loom.revision,"Workspace revision changed");
      const bundle = sealWitnessBundle(capture,identity,options);
      this.bundles.put(bundle.bundle_sha256,{ bundle, ...inputs });
      return { bundle_sha256: bundle.bundle_sha256, filename: bundle.bundle_sha256 + ".drowse-witness.json",
        protocol: capture.protocol, ...(options.include_bundle ? { bundle: structuredClone(bundle) } : {}) };
    };
    if (req.method === "seal") return seal(body);
    if (req.method === "openAudit") {
      const input = req.args[0] as Parameters<RuntimeWitnessService["openAudit"]>[0];
      let workspace_revision: number | null = null;
      let bundle_sha256: string;
      if ("bundle" in input) {
        const bundle = input.bundle as WitnessBundle;
        checkedEvidence(bundle);
        bundle_sha256 = bundle.bundle_sha256;
        // Reopening a local export must preserve its original request and template.
        if (!this.bundles.has(bundle_sha256)) this.bundles.put(bundle_sha256, { bundle: structuredClone(bundle) });
      } else {
        workspace_revision = "workspace_revision" in input ? input.workspace_revision : null;
        ensure(workspace_revision === null || revision === workspace_revision,"Workspace revision changed");
        bundle_sha256 = "bundle_sha256" in input ? input.bundle_sha256 : seal({}).bundle_sha256;
        this.bundles.get(bundle_sha256);
      }
      const ticket = { audit_id: "drowse_audit_v1" + crypto.randomUUID(), workspace_revision, bundle_sha256, read_only: true };
      this.tickets.set(ticket.audit_id,ticket);
      if (this.tickets.size > 1024) this.tickets.delete(this.tickets.keys().next().value!);
      return { ...ticket };
    }
    const ticket = this.tickets.get(body.audit_id!);
    ensure(ticket,"Unknown audit ticket");
    ensure(ticket.workspace_revision === null || ticket.workspace_revision === revision,"Workspace revision changed");
    const { bundle, request, system, template } = this.bundles.get(ticket.bundle_sha256);
    if (req.method === "verify") return verifyWitnessBundle(bundle);
    if (req.method === "replay") {
      const manifest = JSON.parse(bundle.files["manifest.json"]);
      if (manifest.loaded_model_fingerprint !== identity.loaded_model_fingerprint) {
        throw backendError("WITNESS_MODEL_MISMATCH", "Loaded model differs from the witness");
      }
      return replayWitness({ ...ctx, system: system ?? null, template: template ? async () => template : ctx.template },bundle,request);
    }
    ensure(req.method === "sign","Read-only audit");
    const { auditor_id, model, verdict, findings } = req.args[0] as Parameters<RuntimeWitnessService["sign"]>[0];
    ensure(auditor_id.trim() && model.trim() && ["APPROVED","VETOED"].includes(verdict) && Array.isArray(findings)
      && findings.every(v => typeof v === "string"),"Invalid auditor verdict");
    const record = { auditor_id, model, verdict, findings, bundle_sha256: ticket.bundle_sha256,
      timestamp_utc: new Date().toISOString(), algorithm: "HMAC-SHA256" };
    return { ...record, signature: bytesToHex(hmac(sha256,this.key,new TextEncoder().encode(canonical(record)))) };
  }
}
