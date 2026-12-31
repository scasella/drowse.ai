<script lang="ts">
  import type { WitnessVerificationJSON } from "../types";

  let { onverified }: { onverified?: (bundle: unknown, report: WitnessVerificationJSON) => void } = $props();
  let report = $state.raw<WitnessVerificationJSON | null>(null);
  let name = $state("");
  let busy = $state(false);
  let error = $state("");
  async function verify(file?: File) {
    if (!file || busy) return;
    name = file.name;
    if (report) onverified?.(null, report);
    report = null;
    busy = true;
    error = "";
    try {
      const { maxBytes, verifyWitnessBundle } = await import("./verifyWitnessBundle");
      if (file.size > maxBytes) error = "The file exceeds 128 MiB.";
      else {
        const text = await file.text();
        report = verifyWitnessBundle(text);
        if (report.status === "PASS" || report.status === "FAIL_CLAIM") onverified?.(JSON.parse(text), report);
      }
    } catch {
      error = "Could not read this file. Choose a Drowse witness JSON file.";
    } finally {
      busy = false;
    }
  }
</script>

<section class="verifier" aria-label="Zero-DL Offline Witness Verifier">
  <h3>Zero-DL Offline Witness Verifier</h3>
  <p>Check file hashes, evaluation splits, measurements and claims on this device. No model download is needed.</p>
  <label ondragover={e => e.preventDefault()} ondrop={e => { e.preventDefault(); void verify(e.dataTransfer?.files[0]); }}>
    Drop a witness bundle here or choose a JSON file
    <input type="file" accept=".json,application/json" disabled={busy}
      onchange={e => { void verify(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }} />
  </label>
  <div role="status">
    {#if busy}Checking {name}…
    {:else if error}<strong>FAIL</strong> · {error}
    {:else if report}
      <strong>{report.status === "PASS" ? "PASS" : "FAIL"}</strong> · {report.discrepancies} {report.discrepancies === 1 ? "discrepancy" : "discrepancies"} · {name}
      {#each report.findings.slice(0,8) as finding}<p>{finding}</p>{/each}
      {#each Object.entries(report.predicates) as [id, passed]}<p>{id} · {passed ? "Passed" : "Claim failed"}</p>{/each}
      {#if report.bundle_sha256}<p>SHA-256 · {report.bundle_sha256}</p>{/if}
      {#if report.status === "PASS"}<p>Compare this digest with the one supplied separately by the author.</p>{/if}
    {/if}
  </div>
</section>

<style>
  .verifier { display: grid; gap: var(--s2); font: var(--type-small); color: var(--ink2); overflow-wrap: anywhere; }
  h3, strong { font: var(--type-label); color: var(--ink); }
  label { display: grid; gap: var(--s2); padding: var(--s4); background: var(--wash); border: 1px dashed var(--ink3); border-radius: var(--r-box); cursor: pointer; }
  input { min-width: 0; width: 100%; font: var(--type-meta); }
  input::file-selector-button { background: var(--paper); border: 0; border-radius: var(--r-pill); color: var(--ink); padding: var(--s2) var(--s3); cursor: pointer; }
</style>
