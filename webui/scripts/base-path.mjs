export function normalizeBasePath(value = "/") {
  const parts = value.trim().split("/").filter(Boolean);
  if (parts.some(part => !/^[\w.~_-]+$/.test(part) || part === "." || part === "..")) {
    throw new Error("DROWSE_BASE_PATH must be a site path");
  }
  return parts.length ? `/${parts.join("/")}/` : "/";
}

// The landing page also imports site-metadata.mjs in Vite's dev server.
export const basePath = () => normalizeBasePath(
  typeof process === "undefined" ? import.meta.env?.BASE_URL : process.env.DROWSE_BASE_PATH,
);
export const basePrefix = () => basePath().slice(0, -1);
export const withBase = (path, base = basePath()) => normalizeBasePath(base) + path.replace(/^\/+/, "");

export function sourceRepositoryUrl() {
  const configured = typeof process === "undefined" ? undefined : process.env.DROWSE_SOURCE_REPO;
  const repo = (configured || "https://github.com/stdlogits/drowse.ai").replace(/\/+$/, "");
  if (!/^https:\/\/[\w.-]+(?:\/[\w.-]+)+$/.test(repo)) throw new Error("Expected an HTTPS DROWSE_SOURCE_REPO URL");
  return repo;
}
