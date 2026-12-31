import { parseExactJson } from "../../hosted/artifacts/json";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { RuntimeWitnessService } from "../runtime/contracts";
import type { WitnessVerificationJSON } from "../types";
import { ensure, finite, recompute, same, type Receipt } from "./metrics";

export type SealOptions = Parameters<RuntimeWitnessService["seal"]>[0];
export interface WitnessBundle { bundle_sha256: string; files: Record<string, string> }
export interface Evidence {
  protocol: string;
  receipts: Receipt[];
  programs: Record<string, string>;
}
export const maxBytes = 128 * 1024 ** 2;
const encoder = new TextEncoder();
export const digest = (text: string) => bytesToHex(sha256(encoder.encode(text)));
export function canonical(value: unknown): string {
  if (typeof value === "number") finite(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    ensure(Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null, "Expected plain JSON");
    const row = value as Record<string, unknown>;
    return "{" + Object.keys(row).sort().map(k => JSON.stringify(k) + ":" + canonical(row[k])).join(",") + "}";
  }
  ensure(value === null || ["number","string","boolean"].includes(typeof value), "Expected JSON data");
  return JSON.stringify(value);
}

export function recordProgram(evidence: Evidence, row: Receipt, text?: string) {
  if (!text) return;
  const hash = digest(text);
  evidence.programs[hash] = text;
  row.program_sha256 = hash;
}

function* allRows(rows: Receipt[]): Generator<Receipt> {
  for (const row of rows) {
    yield row;
    if (row.trials) yield* allRows(row.trials);
  }
}
export function evaluationHashes(rows: Receipt[]) {
  const hashes = new Set<string>();
  for (const row of allRows(rows)) {
    const item = row.item ?? row.prompt ?? row.item_id;
    ensure(item != null, "Missing receipt identity");
    hashes.add(digest(canonical(item)));
    for (const panel of row.panels ?? []) hashes.add(digest(canonical(panel.prompt)));
  }
  return hashes;
}
export function inventory(files: Record<string,string>) {
  return Object.fromEntries(Object.entries(files).filter(([k]) => k !== "manifest.json").map(([k,v]) => [k, digest(v)]));
}

const required = ["manifest.json", "program.json", "receipts.jsonl", "split_lockbox.json", "claims.json"];
const hex = /^[a-f0-9]{64}$/;
function read(bundle: WitnessBundle) {
  const { files, bundle_sha256 } = bundle;
  ensure(Object.keys(bundle).length === 2 && typeof bundle_sha256 === "string" && hex.test(bundle_sha256), "Invalid witness wrapper");
  ensure(files && Object.keys(files).length <= 4096 && required.every(k => typeof files[k] === "string"), "Missing or excessive members");
  let size = 0;
  for (const [name, raw] of Object.entries(files)) {
    ensure(typeof raw === "string" && (required.includes(name) || /^program-[a-f0-9]{64}\.json$/.test(name)), "Invalid member");
    size += encoder.encode(raw).length;
    ensure(size <= maxBytes && files["manifest.json"].length <= 1024**2, "Witness exceeds size limit");
  }
  ensure(digest(canonical(files)) === bundle_sha256, "Bundle digest mismatch");
  // Require canonical member text, including JSONL line endings. Duplicate keys cannot round-trip.
  const decode = (text: string) => {
    const value = JSON.parse(text);
    ensure(canonical(value) === text, "Noncanonical JSON member");
    return value;
  };
  const manifest = decode(files["manifest.json"]);
  ensure(manifest.format_version === 1 && manifest.created_at_utc && manifest.drowse_version &&
    "model_source_fingerprint" in manifest && "loaded_model_fingerprint" in manifest &&
    same(inventory(files), manifest.sha256_inventory), "Invalid manifest or file inventory");
  const programs: Record<string,string> = {};
  for (const [name, raw] of Object.entries(files)) {
    if (!name.startsWith("program") || (name === "program.json" && raw === "null")) continue;
    const hash = digest(raw), program = parseExactJson(encoder.encode(raw),name);
    ensure((name === "program.json" || name === `program-${hash}.json`) && program && typeof program === "object"
      && !Array.isArray(program) && !Object.hasOwn(programs, hash), "Invalid program");
    programs[hash] = raw;
  }
  const lines = files["receipts.jsonl"].split("\n");
  ensure(lines.pop() === "" && lines.length, "Expected nonempty JSONL");
  const receipts: Receipt[] = lines.map(decode);
  const refs = new Set<string>();
  for (const row of allRows(receipts)) if (row.steering || "program_sha256" in row) {
    ensure(row.program_sha256 && Object.hasOwn(programs,row.program_sha256), "Missing steering program");
    refs.add(row.program_sha256);
  }
  ensure(refs.size === Object.keys(programs).length, "Unreferenced steering program");
  const lock = decode(files["split_lockbox.json"]) as Required<NonNullable<SealOptions["split_lockbox"]>>;
  ensure(Object.keys(lock).length === 3 && [lock.dev_hashes, lock.eval_hashes, lock.excluded_hashes].every(
    list => Array.isArray(list) && list.every(v => typeof v === "string" && hex.test(v))), "Invalid split lockbox");
  const claims = decode(files["claims.json"]) as { summary: Record<string,unknown>; claims: Required<SealOptions>["claims"] };
  return { manifest, receipts, programs, lock, claims };
}

const aliases = new Map([["S_4","s4"],["S_2","s2"],["Δ_specific","delta_specific"]]);
function metric(summary: Record<string,unknown>, path: string) {
  let value: unknown = summary;
  for (const key of (aliases.get(path) ?? path).split(".")) {
    ensure(value && typeof value === "object" && !Array.isArray(value) && Object.hasOwn(value,key), "Unknown metric " + path);
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

function verifyParsed(input: unknown) {
  const report: WitnessVerificationJSON = { status: "PASS", tamper_detected: false, discrepancies: 0,
    findings: [], summary: {}, predicates: Object.create(null) };
  let parsed: ReturnType<typeof read> | undefined;
  let stage = "FAIL_TAMPER";
  try {
    const bundle = (typeof input === "string" ? parseExactJson(encoder.encode(input),"Witness") : input) as WitnessBundle;
    parsed = read(bundle);
    const { manifest, receipts, lock, claims } = parsed;
    report.bundle_sha256 = bundle.bundle_sha256;
    const evaluated = new Set(lock.eval_hashes);
    for (const key of new Set([...lock.dev_hashes, ...lock.excluded_hashes])) {
      if (evaluated.has(key)) report.findings.push("Evaluation overlap " + key);
    }
    for (const key of evaluationHashes(receipts)) if (!evaluated.has(key)) report.findings.push("Unregistered evaluation item " + key);
    if (report.findings.length) report.status = "FAIL_SPLIT_LEAK";
    else {
      stage = "FAIL_RECOMPUTE_MISMATCH";
      const summary = report.summary = recompute(manifest.protocol, receipts);
      canonical(summary);
      ensure(Array.isArray(claims.claims) && Object.keys(claims.summary).length, "Missing claims or summary");
      const keys = new Set(Object.keys(claims.summary).map(k => aliases.get(k) ?? k));
      for (const key of Object.keys(summary)) if (!keys.has(key)) report.findings.push("Missing metric " + key);
      for (const [key,value] of Object.entries(claims.summary)) {
        if (!same(metric(summary,key),value)) report.findings.push("Summary mismatch at " + key);
      }
      for (const claim of claims.claims) {
        const { id, op } = claim;
        ensure(typeof id === "string" && id && !Object.hasOwn(report.predicates,id), "Invalid or duplicate claim ID");
        const x = finite(metric(summary,claim.metric)), t = finite(claim.threshold);
        if (x !== finite(claim.claimed_value)) report.findings.push("Claimed value mismatch at " + id);
        const ops = { ">": x>t, ">=": x>=t, "<": x<t, "<=": x<=t, "==": x===t };
        ensure(typeof op === "string" && Object.hasOwn(ops,op), "Invalid claim predicate");
        report.predicates[id] = ops[op];
      }
      if (report.findings.length) report.status = stage;
      else if (Object.values(report.predicates).includes(false)) report.status = "FAIL_CLAIM";
    }
  } catch (error) {
    report.status = stage;
    report.tamper_detected = stage === "FAIL_TAMPER";
    report.findings.push(error instanceof Error ? error.message : "Invalid bundle");
  }
  report.discrepancies = report.findings.length;
  return { report, parsed };
}

export function verifyWitnessBundle(input: unknown): WitnessVerificationJSON {
  return verifyParsed(input).report;
}

export function checkedEvidence(bundle: WitnessBundle): Evidence {
  const { report, parsed } = verifyParsed(bundle);
  ensure(parsed && (report.status === "PASS" || report.status === "FAIL_CLAIM"), report.findings.join(", "));
  const { manifest, receipts, programs } = parsed;
  return { protocol: manifest.protocol, receipts, programs };
}
