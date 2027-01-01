/** Vite's default output is [name]-[hash:8].[ext]. A digest is opaque:
 * it can spell an engine name by chance and varies across platforms.
 * Check the asset name here. The build also checks JS contents and notices. */
export function retiredEngineAsset(filename) {
  const name = filename.replace(/-[A-Za-z0-9_-]{8}(?=\.[^.]+$)/u, "");
  return /web-?llm|mlc|tvm/iu.test(name);
}
