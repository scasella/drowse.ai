<script lang="ts">
  import { runtimeClient } from "../lib/runtime/client";
  import { describeError } from "../lib/runtime/errors";
  import type { ModelXRayJSON, WitnessReplayJSON } from "../lib/types";
  import OfflineVerifier from "../lib/witness/OfflineVerifier.svelte";

  let { ready }: { ready: boolean } = $props();
  let report = $state.raw<ModelXRayJSON | null>(null);
  let job = $state("");
  let busy = $derived(!!job);
  let message = $state("");
  let sealedDigest = $state("");
  let replayReport = $state.raw<WitnessReplayJSON | null>(null);
  let uploadedBundle = $state.raw<unknown>(null);
  let uploadedReplay = $state.raw<WitnessReplayJSON | null>(null);
  let uploadedError = $state("");
  const titles: Record<string,string> = {
    unembedding_glitches: "Output head outliers", bos_eos_bleed: "Document boundary",
    favorite_collapse: "Favorite choices", split_brain_probe: "Recall and rule tracking",
    epistemic_divergence: "Confidence and probe margin", steering_cliff: "Steering stability",
    numeric_canaries: "Cached decode parity",
  };
  function summary(data: Record<string,unknown>) {
    if (data.status !== "ok") return String(data.status).replaceAll("_"," ");
    if (data.lists) return Object.values(data.lists as Record<string,{favorite:string}>).map(v => v.favorite).join(" · ");
    return Object.entries(data).filter(([,v]) => typeof v === "number" || v === true)
      .map(([k,v]) => k.replaceAll("_"," ") + " " + (typeof v === "number" ? Number(v.toPrecision(5)) : "yes")).join(" · ");
  }

  async function run() {
    if (!ready || busy || !runtimeClient.witness) return;
    job = "run";
    message = sealedDigest = "";
    replayReport = null;
    report = null;
    try { report = await runtimeClient.witness.xray({}); }
    catch (error) { message = describeError(error); }
    finally { job = ""; }
  }

  async function download() {
    if (busy || !report || !runtimeClient.witness) return;
    job = "download";
    message = "";
    try {
      const seal = await runtimeClient.witness.seal({ result_id: report.result_id, include_bundle: true });
      if (!seal.bundle) throw new Error("The bundle is unavailable");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([JSON.stringify(seal.bundle)], { type: "application/json" }));
      link.download = seal.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
      sealedDigest = seal.bundle_sha256;
    } catch (error) { message = describeError(error); }
    finally { job = ""; }
  }

  async function replay(source: "xray" | "upload") {
    const witness = runtimeClient.witness;
    if (!ready || busy || !witness) return;
    const upload = source === "upload";
    const bundle = uploadedBundle;
    job = source;
    try {
      if (upload) {
        uploadedError = "";
        uploadedReplay = null;
      } else {
        message = "";
        replayReport = null;
        if (!sealedDigest && report) sealedDigest = (await witness.seal({ result_id: report.result_id })).bundle_sha256;
      }
      const { audit_id } = await witness.openAudit(upload ? { bundle } : { bundle_sha256: sealedDigest });
      const result = await witness.replay({ audit_id });
      if (!upload) replayReport = result;
      else if (bundle === uploadedBundle) uploadedReplay = result;
    } catch (error) {
      if (!upload) message = describeError(error);
      else if (bundle === uploadedBundle) uploadedError = describeError(error);
    } finally { job = ""; }
  }
</script>

{#snippet rerun(source: "xray" | "upload", r: WitnessReplayJSON | null)}
  <button class="dw-quiet" type="button" disabled={!ready || busy} onclick={() => replay(source)}>
    {job === source ? "Replaying…" : "Re-run on my GPU"}
  </button>
  {#if r}
    <p role="status">Exact matches {r.exact_matches}/{r.total} ({(100*r.exact_match_rate).toFixed(1)}%) · max logprob drift {r.max_logprob_drift.toPrecision(3)} · max metric drift {r.max_metric_drift.toPrecision(3)}</p>
  {/if}
{/snippet}

<section class="witness" aria-label="Model X-Ray & Witness">
  <h3>Model X-Ray &amp; Witness</h3>
  <p>Check the loaded model’s output weights, preferences, recall and steering. The scan can take several minutes.</p>
  <button type="button" class="dw-button" disabled={!ready || busy || !runtimeClient.witness} onclick={run}>
    {job === "run" ? "Running checks…" : "Run 7-Point Model X-Ray"}
  </button>
  {#if message}<p role="alert">{message}</p>{/if}
  {#if report}
    <div class="cards" role="status">
      {#each Object.entries(report.checks) as [key, data], i}
        <article>
          <h4>{i+1} · {titles[key]}</h4>
          <p>{summary(data as Record<string,unknown>)}</p>
          <details><summary>Measurements</summary><pre>{JSON.stringify(data, null, 2)}</pre></details>
        </article>
      {/each}
    </div>
    <p>The bundle includes prompts, model outputs and steering programs. Review it before sharing.</p>
    <button class="dw-quiet" type="button" disabled={busy} onclick={download}>{job === "download" ? "Sealing…" : "Download Witness Bundle JSON"}</button>
    {@render rerun("xray", replayReport)}
    {#if sealedDigest}<p>SHA-256 · {sealedDigest}</p>{/if}
  {/if}
  <OfflineVerifier onverified={bundle => { uploadedBundle = bundle; uploadedReplay = null; uploadedError = ""; }} />
  {#if uploadedBundle}
    {@render rerun("upload", uploadedReplay)}
    {#if uploadedError}<p role="alert">{uploadedError}</p>{/if}
  {/if}
</section>

<style>
  .witness { display: grid; gap: var(--s3); font: var(--type-small); color: var(--ink2); overflow-wrap: anywhere; }
  h3, h4 { font: var(--type-label); color: var(--ink); }
  button { justify-self: start; max-width: 100%; white-space: normal; }
  .cards { display: grid; gap: var(--s2); grid-template-columns: repeat(auto-fit,minmax(min(100%,240px),1fr)); }
  article { min-width: 0; padding: var(--s3); background: var(--wash); border-radius: var(--r-box); }
  article p { margin: var(--s2) 0; font-variant-numeric: tabular-nums; }
  summary { cursor: pointer; font: var(--type-meta); }
  pre { max-height: 16rem; overflow: auto; white-space: pre-wrap; font-size: inherit; }
</style>
