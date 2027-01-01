<script lang="ts">
  import { downloadBlob } from "../../../lib/download";
  import { downloadStudy, reportDocument } from "../../../lib/compare/files";
  import type { CalibrationReport, ComparisonReport } from "../../../lib/types";

  let { report }: { report: CalibrationReport | ComparisonReport } = $props();
  let saving = $state(false);
  let error = $state("");
  async function save(blind = false): Promise<void> {
    saving = true;
    error = "";
    try {
      // Load the hashed viewer module alone. No report data enters the URL.
      const { default: template } = await import("virtual:compareViewer");
      const blob = new Blob([reportDocument(template, report, blind)], { type: "text/html;charset=utf-8" });
      const kind = blind ? "blind-review" : "replies" in report ? "comparison" : "calibration";
      downloadBlob(blob, `drowse-${kind}.html`);
    }
    catch { error = "Couldn’t load the offline viewer. You can still save JSON."; }
    finally { saving = false; }
  }
</script>

<div class="dw-row downloads">
  <button class="dw-text" type="button" data-tip="Inputs, measurements and model identity" onclick={() => downloadStudy(report)}>Save JSON</button>
  <button class="dw-text" type="button" data-tip="Interactive offline report. Includes the prompts and results." disabled={saving} onclick={() => save()}>
    {saving ? "Saving…" : "Save HTML"}
  </button>
  {#if "replies" in report}
    <button class="dw-text" type="button" disabled={saving} onclick={() => save(true)}
      data-tip="Save a separate HTML file that shuffles replies and hides labels until a reader chooses. The full report is embedded.">Save blind review</button>
  {/if}
  {#if error}<span role="alert" class="meta">{error}</span>{/if}
</div>
