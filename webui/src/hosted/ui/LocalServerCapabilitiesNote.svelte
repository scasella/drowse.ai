<script lang="ts">
  let { compact = false }: { compact?: boolean } = $props();
</script>

<details class:compact>
  <summary>Available with a local server</summary>
  <p>Run <code>drowse serve</code> from <a href="https://github.com/scasella/drowse" target="_blank" rel="noreferrer">Drowse for Python</a> with PyTorch or MLX to use these tools.</p>
  <dl>
    <dt>Adapter Lab · Phase 3</dt>
    <dd>Apply PEFT LoRA .safetensors overlays without reloading, audit ΔW with exact QR-SVD, measure nullspace leakage, repair collisions and shade Lens tokens.</dd>
    <dt>Memory &amp; State Surgery · Phase 4</dt>
    <dd>Transplant pre-RoPE K/V (PyTorch and MLX) and KV×Recurrence state (PyTorch), or attach the experimental PyTorch RegisterSidecar prototype.</dd>
    <dt>Native Apple Silicon MLX &amp; Experimental Substrates · Phase 7</dt>
    <dd>Run the local Metal MLXBackend (default bf16 KV recommended at ≥4K; experimental gt-kv-4bit storage policy) and experimental PyTorch substrates.</dd>
  </dl>
</details>

<style>
  details { padding: var(--s4); font: var(--type-small); color: var(--ink); }
  .compact { padding-block: var(--s2); font: var(--type-meta); }
  summary { cursor: pointer; }
  p, dl { margin: var(--s3) 0 0; }
  dt { margin-top: var(--s2); font-weight: 600; }
  dd { margin: var(--s1) 0; }
  a { color: inherit; }
</style>
