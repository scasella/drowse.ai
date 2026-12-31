import { repositoryUrl } from "../../hosted/basePath";
// What `window.drowse` does (loader.ts). It runs the same actions as an agent's tools and the page's buttons, and what it does shows on
// the page. Unlike the tools it answers with the result itself: whole, waited for, and with an error thrown.
import { getRuntimeClient } from "../runtime/registry";
import type { ActivationsOptions, ActivationsResult, OwnVectorInfo } from "../runtime/contracts";
import { runTool, toolDescription, toolList, workspaceReady } from "./index";
import { differenceOf, type Difference } from "./vectors";
import { ToolError } from "./types";

const HELP = `drowse runs this page from a script. Every call returns a promise.

  await drowse.models()                          the models, and which are on this device
  await drowse.open("gemma3-270m-instruct-f16")  opens one; { download: true } fetches it first
  await drowse.generate("Hello.", { steering: "0.5 warm", temperature: 0, max_tokens: 60 })
                                                 { text, node_id, ... }; starts afresh unless { after: node_id }
  const a = await drowse.activations("Any text", { layers: [8, 12] })
  a.at(12, 3)                                    the residual after layer 12 at position 3, a Float32Array
                                                 { node_id } instead of a text reads an answer as it was written
  const v = await drowse.vector("sea", { 12: direction })
  await drowse.vector("sea", { toward: ["..."], away: ["..."], layers: [12] })
                                                 a name for steering: drowse.generate("Hi.", { steering: \`0.5 \${v}\` })
  await drowse.tools()                           everything else the page can do
  await drowse.describe("drowse_token_anatomy")  what one of them takes
  await drowse.call("drowse_token_anatomy", { node_id, raw_index: 0 })

More: ${repositoryUrl}/blob/main/webui/docs/webmcp.md`;

export function help(): string { console.log(HELP); return HELP; }

export const tools = (group?: string) => toolList().filter((tool) => !group || tool.group === group);
export const describe = (name: string) => toolDescription(name);

/** Runs one of `tools()`. A job is waited for unless `wait` is false. */
export const call = (name: string, input: Record<string, unknown> = {}, { wait = true, signal }: { wait?: boolean; signal?: AbortSignal } = {}) =>
  runTool(name, input, wait, signal);

interface ModelRow { id: string; name: string; modelType: string; installed: boolean; setupComplete: boolean; fit: string; reason: string }

async function rows(): Promise<ModelRow[]> {
  for (let tries = 0; ; tries += 1) {
    const { models: own, phase } = await call("drowse_list_models", { limit: 50 }) as { models: ModelRow[]; phase: string };
    // (What the page lists before it has looked at the device is not the whole of it.)
    if (!["idle", "checking"].includes(phase) || tries >= 300) return own;
    await new Promise((done) => setTimeout(done, 100));
  }
}

export const models = async () => (await rows()).map(({ id, name, modelType, setupComplete, fit, reason }) =>
  ({ id, name, type: modelType, downloaded: setupComplete, ...(fit === "blocked" ? { unavailable: reason } : {}) }));

export async function open(model: string, { download = false }: { download?: boolean } = {}) {
  const all = await rows(), said = String(model).toLowerCase(), found = all.filter(({ id, name }) => id === model || name.toLowerCase() === said);
  if (found.length !== 1) throw new ToolError("NOT_FOUND", `${found.length ? "Several models have" : "No model has"} that name. Their ids: ${all.map(({ id }) => id).join(", ")}`);
  if (!found[0].setupComplete) {
    if (!download) throw new ToolError("NOT_DOWNLOADED", `${found[0].name} isn't on this device. drowse.open("${found[0].id}", { download: true }) downloads it first.`);
    await call("drowse_download_model", { model_id: found[0].id });
  }
  await call("drowse_load_model", { model_id: found[0].id });
  const { model_id: id } = await workspaceReady(true);
  return { id: found[0].id, name: found[0].name, model: id };
}

const SAMPLING = ["temperature", "top_p", "top_k", "max_tokens", "seed", "stop", "logit_bias", "presence_penalty", "frequency_penalty", "return_top_k"] as const;
export interface GenerateOptions extends Partial<Record<(typeof SAMPLING)[number], unknown>> {
  /** A steering expression; without one nothing is steered. */
  steering?: string;
  system?: string | null;
  thinking?: boolean;
  /** The node to go on from. Without one a text starts afresh, so that runs can be compared. */
  after?: string;
  n?: number;
  signal?: AbortSignal;
}

interface Generated { node_id: string | null; result?: { text: string; tokens: number; finish_reason: string; applied_steering: string | null } }

export async function generate(text: string, { steering = "", system, thinking, after, n, signal, ...more }: GenerateOptions = {}) {
  const { root_id: root, is_base_model: base } = await workspaceReady();
  const unknown = Object.keys(more).filter((key) => !(SAMPLING as readonly string[]).includes(key));
  if (unknown.length) throw new ToolError("INVALID_INPUT", `generate has no ${unknown.join(", ")}. It takes steering, system, thinking, after, n, signal, ${SAMPLING.join(", ")}`);
  const job = await call(base ? "drowse_raw_continue" : "drowse_start_generation", {
    text, steering, parent_node_id: after ?? root, sampling: more, ...(n === undefined ? {} : { n }),
    ...(base ? {} : { system_prompt: system ?? null, ...(thinking === undefined ? {} : { thinking }) }),
  }, { signal }) as { results: Generated[] };
  const all = job.results.map(({ node_id, result }) => ({ text: result?.text ?? "", node_id, tokens: result?.tokens ?? 0, finish: result?.finish_reason ?? null, steering: result?.applied_steering ?? null }));
  return n === undefined || n === 1 ? all[0] : all;
}

export async function activations(target: string | { node_id: string } | { text: string }, options: ActivationsOptions = {}): Promise<ActivationsResult & { at: (layer: number, position: number) => Float32Array }> {
  await workspaceReady();
  const read = getRuntimeClient().instruments.activations;
  if (!read) throw new ToolError("INSTRUMENT_UNAVAILABLE", "This model's activations can't be read.");
  const own = await read(typeof target === "string" ? { text: target } : "text" in target ? target : { nodeId: target.node_id }, options);
  return Object.assign(own, {
    at(layer: number, position: number) {
      const row = own.layers.indexOf(layer), column = position - own.start;
      if (row < 0 || !(column >= 0 && column < own.stop - own.start)) throw new RangeError(`Read here: layers ${own.layers.join(", ")}, positions ${own.start} to ${own.stop - 1}`);
      const from = (row * (own.stop - own.start) + column) * own.width;
      return own.data.subarray(from, from + own.width);
    },
  });
}

/** A direction for steering, by numbers for each layer or by what tells some texts from others. */
export async function vector(name: string, value: Record<number, Float32Array | number[]> | Difference): Promise<string> {
  await workspaceReady();
  const { instruments } = getRuntimeClient();
  if (!instruments.defineVector) throw new ToolError("INSTRUMENT_UNAVAILABLE", "This runtime does not take vectors.");
  return (await instruments.defineVector(name, "toward" in value ? await differenceOf(instruments, value as Difference) : value as Record<number, Float32Array | number[]>)).selector;
}

export async function vectors(): Promise<OwnVectorInfo[]> {
  await workspaceReady();
  return (await getRuntimeClient().instruments.listVectors?.())?.vectors ?? [];
}
