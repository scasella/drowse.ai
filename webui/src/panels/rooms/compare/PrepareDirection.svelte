<script lang="ts">
  // A session opened with -p none can try a bundled direction without first
  // fitting the full default probe roster. Only an explicit click writes a fit.
  import { type Starter } from "../../../lib/compare/study";
  import { apiManifoldFitStream } from "../../../lib/runtime/services";
  import { runtimeOperationAvailability } from "../../../lib/runtime/ui-capabilities";
  import { userFacingError } from "../../../lib/runtime/userFacingError";
  import { manifoldByName, refreshManifoldList, refreshVectorList } from "../../../lib/stores/steering.svelte";
  import { refreshProbeList } from "../../../lib/stores/probes.svelte";
  import { studyJob, creating } from "../../../lib/stores/compare.svelte";
  import { genStatus } from "../../../lib/stores/chat.svelte";

  let { starter, onready }: { starter: Starter; onready?: () => void } = $props();
  const source = $derived(manifoldByName(starter.selector.split("%")[0]));
  const available = $derived(runtimeOperationAvailability("fitting").available);
  let busy = $state(false);
  let error = $state("");
  async function prepare(): Promise<void> {
    if (!source || !available || busy || creating() || studyJob.mode || genStatus.active) return;
    busy = true;
    error = "";
    try {
      await apiManifoldFitStream(source.namespace, source.name, {}, () => {});
      await Promise.all([refreshManifoldList(), refreshProbeList(), refreshVectorList()]);
      onready?.();
    } catch (err) {
      error = userFacingError(err, "Could not fit this direction.");
    } finally {
      busy = false;
    }
  }
</script>

{#if source && (!source.fitted_for_session || source.stale) && available}
  <div class="field">
    <p class="meta">Fit just this direction on the current model. The fit is saved locally for future runs.</p>
    <button type="button" class="dw-quiet" disabled={busy || creating() || !!studyJob.mode || genStatus.active} onclick={prepare}>
      {busy ? "Preparing…" : `Prepare ${starter.name.toLowerCase()}`}
    </button>
    {#if error}<p role="alert" class="meta">{error}</p>{/if}
  </div>
{/if}
