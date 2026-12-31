export const BASE_URL = import.meta.env.BASE_URL || "/";
export const BASE_PREFIX = BASE_URL.slice(0, -1);

export function withBase(path: string): string {
  return BASE_URL + path.replace(/^\/+/, "");
}

export function stripBase(pathname: string): string {
  if (pathname === BASE_PREFIX) return "/";
  return pathname.startsWith(BASE_URL) ? pathname.slice(BASE_PREFIX.length) : pathname;
}

export const repositoryUrl = typeof __DROWSE_SOURCE_REPO__ === "string" ? __DROWSE_SOURCE_REPO__ : "https://github.com/stdlogits/drowse.ai";
