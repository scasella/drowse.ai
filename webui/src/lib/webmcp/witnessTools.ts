import { objectSchema, type AppTool, type InputSchema, type ToolContext } from "./types";
import type { RuntimeVerifyService, RuntimeWitnessService } from "../runtime/contracts";

const text: InputSchema = { type: "string", minLength: 1 };
const digest: InputSchema = { ...text, minLength: 64, maxLength: 64 };
const integer: InputSchema = { type: "integer" };
const positive = { ...integer, minimum: 1 };
const number = { type: "number" };
const array = (items: InputSchema, minItems = 0): InputSchema => ({ type: "array", items, minItems });
const ticket = objectSchema({ audit_id: text }, ["audit_id"]);
const claims = array(objectSchema({
  id: text, metric: text, op: { type: "string", enum: [">=", "<=", ">", "<", "=="] },
  threshold: number, claimed_value: number,
}, ["id", "metric", "op", "threshold", "claimed_value"]));
const split = objectSchema({ dev_hashes: array(digest), eval_hashes: array(digest), excluded_hashes: array(digest) });
const prompts = array(text, 1);
const nullOptions = {
  selector: text, alpha: number, n_nulls: positive, seed: integer, layers: { anyOf: [text, array(integer, 1)] },
};
const checks = ["unembedding_glitches", "bos_eos_bleed", "favorite_collapse", "split_brain_probe",
  "epistemic_divergence", "steering_cliff", "numeric_canaries"];

type Body<S, K extends keyof S> = S[K] extends (body: infer B) => unknown ? B : never;

export function createWitnessTools(revision?: () => string): AppTool[] {
  function make(name: string, title: string, description: string, service: string,
                  inputSchema: InputSchema, execute: AppTool["execute"], readOnlyHint = false): AppTool {
    return {
      name, title, description, inputSchema, execute, group: "witness", scope: "workspace", services: [service],
      annotations: { readOnlyHint, untrustedContentHint: true, consequentialHint: name === "drowse_witness_sign" },
      available: ({ runtime }) => {
        if (service.startsWith("witness.") && !runtime?.witness) return "Open a model to use the witness service.";
        if (service.startsWith("verify.") && !runtime?.verify) return "This runtime cannot run verification jobs.";
        return null;
      },
    };
  }

  function tool<K extends keyof RuntimeWitnessService>(name: string, title: string, description: string,
      method: K, schema: InputSchema, readOnly = false): AppTool {
    return make(name, title, description, "witness." + method, schema, (input, ctx) => {
      if (method === "seal" || method === "replay") ctx.assertWorkspaceIdle?.();
      const body = prepare(input, method === "seal");
      const service = ctx.runtime!.witness!;
      const call = service[method] as (request: Body<RuntimeWitnessService, K>) => Promise<unknown>;
      return call.call(service, body as Body<RuntimeWitnessService, K>);
    }, readOnly);
  }

  function prepare(input: Record<string, unknown>, pin = false) {
    const body = { ...input };
    delete body.request_id;
    const rev = revision?.().split(":")[0];
    if (pin && rev && /^\d+$/.test(rev)) body.expected_revision = Number(rev);
    return body;
  }

  function experiment(method: "envelope" | "nullTest" | "xray") {
    return (input: Record<string, unknown>, ctx: ToolContext) => {
      ctx.assertWorkspaceIdle?.();
      const body = prepare(input, method === "xray");
      if (method === "xray") return ctx.runtime!.witness!.xray(body);
      const service = ctx.runtime!.verify!;
      const request = { ...body, capture: true };
      return method === "envelope"
        ? service.envelope(request as Body<RuntimeVerifyService, "envelope">)
        : service.nullTest(request as Body<RuntimeVerifyService, "nullTest">);
    };
  }

  return [
    tool("drowse_witness_seal", "Seal evidence", "Seal the active Loom path or captured experiment result_id with claims and split hashes. Returns the immutable bundle digest.", "seal",
      objectSchema({ result_id: text, claims, split_lockbox: split })),
    tool("drowse_witness_open_audit", "Open read-only audit", "Bind this tab's agent tools to one sealed digest or current tree revision until reload. Only verification, replay and detached signing remain available for this audit.", "openAudit",
      { anyOf: [objectSchema({ bundle_sha256: digest }, ["bundle_sha256"]), objectSchema({ workspace_revision: { ...integer, minimum: 0 } }, ["workspace_revision"])] }),
    tool("drowse_witness_verify", "Verify witness", "Check inventory, split isolation, arithmetic and predicates offline.", "verify", ticket, true),
    tool("drowse_witness_replay", "Replay witness", "Compare stateless live outputs against sealed receipts without editing Loom.", "replay", ticket, true),
    tool("drowse_witness_sign", "Sign auditor verdict", "Return a detached verdict signed by this browser session. Findings are untrusted text.", "sign",
      objectSchema({ audit_id: text, auditor_id: text, model: text, verdict: { type: "string", enum: ["APPROVED", "VETOED"] }, findings: array(text) },
        ["audit_id", "auditor_id", "model", "verdict", "findings"])),
    make("drowse_run_envelope", "Run stability envelope", "Scan token-weighted stability by coefficient and retain receipts for sealing.", "verify.envelope",
      objectSchema({ selector: text, prompts, alphas: { anyOf: [text, array(number, 1)] }, max_tokens: positive,
        thresholds: objectSchema({
          kl_ceiling: number, repetition_ceiling: number, entropy_floor: number,
          entropy_floor_ratio: { type: ["number", "null"], description: "Fraction of baseline entropy, strictly between 0 and 0.5. Defaults to 0.4. Use null for the absolute floor only." },
        }) }, ["selector", "prompts"]), experiment("envelope")),
    make("drowse_run_null_test", "Run matched null test", "Compare target lift with matched random directions and retain raw panels for sealing.", "verify.nullTest",
      { anyOf: [
        objectSchema({ ...nullOptions, template: text, value: text }, ["selector", "template"]),
        objectSchema({ ...nullOptions, prompts, positive: text, negative: text }, ["selector", "prompts", "positive", "negative"]),
        objectSchema({ ...nullOptions, prompts, probe: text }, ["selector", "prompts", "probe"]),
      ] }, experiment("nullTest")),
    make("drowse_run_xray", "Run model X-Ray", "Run stateless model diagnostics and retain the report for sealing.", "witness.xray",
      objectSchema({ checks: array({ type: "string", enum: checks }, 1), seed: integer, max_tokens: positive, include_envelope: { type: "boolean" } }), experiment("xray")),
  ];
}
