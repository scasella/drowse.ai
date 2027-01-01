<script lang="ts">
  import { applyRecipe, currentSteeringExpression, steerRack } from "../../../lib/stores/steering.svelte";
  import { genStatus } from "../../../lib/stores/chat.svelte";
  import { goto } from "../../../lib/stores/rooms.svelte";
  import { closeTermEditor } from "../../../lib/stores/selection.svelte";
  import { viewMode, setSimpleSurface } from "../../../lib/stores/mode.svelte";
  import { showConversation } from "../../../lib/stores/workbench.svelte";
  import { studyJob } from "../../../lib/stores/compare.svelte";
  import { pushToast } from "../../../lib/stores/toasts.svelte";

  let { steering }: { steering: string } = $props();
  const same = $derived(steering === currentSteeringExpression());

  function apply(): void {
    if (!same) {
      if ((steerRack.entries.size || steerRack.readOnlyRecipe) &&
        !window.confirm(`Replace the current Workbench recipe with ${steering}? Your messages and draft will stay as they are.`)) return;
      applyRecipe(steering);
      pushToast("Recipe ready for the next reply.");
    }
    closeTermEditor();
    if (viewMode.mode === "simple") setSimpleSurface("chat");
    else showConversation();
    goto("workbench");
  }
</script>

<button type="button" class="dw-quiet" disabled={!!studyJob.mode || genStatus.active} onclick={apply}
  data-tip={same ? "This recipe is already in the Workbench" : "Use only the recipe. Keep the draft and conversation."}>
  {viewMode.mode === "simple" ? (same ? "Back to chat" : "Use in chat") : (same ? "Back to Workbench" : "Use in Workbench")}
</button>
