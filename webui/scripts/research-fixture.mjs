import { createServer } from "vite";
import { fileURLToPath } from "node:url";

export async function fixture() {
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });
  const load = path => server.ssrLoadModule("/src/" + path + ".ts");
  const { loadDrowseCore } = await load("hosted/runtime/drowseCore");
  const core = await loadDrowseCore();
  const basis = Float64Array.from([1,0,0,0,1,0,0,0,1]);
  const metric = { columns: 3, rank: 3, ridge: 0.5, basis, eigenvalues: Float64Array.of(1,2,3) };
  const factors = new core.WhitenerFactors(), means = { 0: new Float32Array(3) };
  factors.addLayer(0,means[0],basis,metric.eigenvalues,metric.ridge);
  const whitener = factors.finish(), programs = [];
  const layer = { layer: 0, write: Float32Array.of(1,2,0), metric, basis: [] };
  const compiler = {
    listProbes: () => [{ name: "confidence" }], neutralWhitener: () => metric,
    steeringManifolds: () => [{ namespace: "local", name: "demo", labels: ["bright"] }],
    verificationTarget: () => [layer],
    verificationProgram(writes,alpha) {
      const composer = new core.Composer(1,means,whitener);
      composer.addVector("verify",writes,alpha);
      return composer.finish();
    },
  };
  const stats = { sessions: 0, hooks: 0, progress: [], chunks: [], forwards: [] };
  const model = {
    info: { hidden_size: 3, num_layers: 1 },
    sites: () => [],
    newSession() { stats.sessions++; return { free() { stats.sessions--; } }; },
    prepareHooksFromWire(json) {
      stats.hooks++;
      const steered = JSON.parse(json).actions.some(a => a.op !== "read");
      return { steered, setActive() {}, free() { stats.hooks--; } };
    },
    async unembedRows(ids) {
      stats.chunks.push(ids.length);
      return Float32Array.from(Array.from(ids).flatMap(i => [Math.sin(i),Math.cos(i),i%7]));
    },
    async forward(ids, options) {
      stats.forwards.push([...ids]);
      const logits = new Float32Array(runtime.vocabSize).fill(-40);
      logits.set([2,0]);
      return { logits, reads: { "blocks.0.resid_post": { data: Float32Array.of(options.hooks?.steered ? 1 : 0,0,0) } } };
    },
  };
  const runtime = { model, resetSession() {}, vocabSize: 32, maxSequence: 1024, prefillChunkSize: 128, stopTokenIds: new Set([2]),
    settings: { bosTokenId: 3 }, tokenize: text => [text.charCodeAt(0)%32], renderPrompt: () => ({ ids: [3,4] }) };
  const ctx = {
    compiler, runtime, system: null, modelId: "fixture", signal: new AbortController().signal,
    progress: step => stats.progress.push(step),
    async compile(expression) {
      const program = compiler.verificationProgram(new Map([[0,layer.write]]),parseFloat(expression));
      programs.push(program);
      return { program, gates: {} };
    },
    generation: {
      async streamGeneration(plan) {
        await plan.onRawToken({ tokenId: 1, logprob: -2 });
        return { finishReason: "length", text: "one", measurements: { instruments: { geometry: {
          readings: { confidence: { coords: [0.75] } },
        } } } };
      },
    },
  };
  return { ctx, load, layer, stats, async close() {
    programs.forEach(p => p.free()); whitener.free(); await server.close();
  } };
}
