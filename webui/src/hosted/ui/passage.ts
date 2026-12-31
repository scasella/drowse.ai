import { withBase } from "../basePath";
// The way to Daughter's page (src/hosted/daughter) and back. Eight clicks on the site's name in the header, on the home page,
// each within three seconds of the last, open it: eight because it is the lucky number in Chinese, the language the model
// was raised on. The third click starts to turn the name red, and each after it beats harder. Both pages are on screen
// while one gives way to the other, and this holds the site's side of that. What draws it all loads at the second click, or
// with /daughter's own address, and stays out of every other visit.
import { mount } from "svelte";

const CLICKS = 8, PATH = withBase("/daughter");
/** How soon after one press the next has to come, ms. */
export const WITHIN = 3000;
export const isDaughter = (path = location.pathname) => path === PATH || path.startsWith(`${PATH}/`);

/** The site's page, as Daughter's leaves it and comes back to it. */
export const site = {
  root: () => document.getElementById("app")!,
  mark: () => document.querySelector<HTMLElement>("#app .page-brand"),
  /** What the home page has at its top, where Daughter's has the name. */
  header: () => document.querySelector<HTMLElement>("#app .page-header"),
  /** Something that changes when what is on it does. */
  size: () => site.root().textContent?.length ?? 0,
  /** Behind Daughter's page it is laid out and not seen, so that leaving waits for nothing. */
  hide() { site.root().toggleAttribute("data-under", true); },
  show() { site.root().removeAttribute("data-under"); },
  still(on: boolean) { site.root().inert = on; },
  /** Put the home page in, for a visitor who came straight to Daughter's. */
  async lay() {
    if (site.mark()) return;
    const { default: LandingRoot } = await import("./LandingRoot.svelte");
    if (site.mark()) return;
    site.hide();
    mount(LandingRoot, { target: site.root() });
    await document.fonts.ready;
  },
  /** The page's parts that a beat pushes: headings, controls, columns, and no more of them than can move at once. */
  blocks() {
    const found: Element[] = [];
    const walk = (parent: Element, depth: number) => {
      for (const child of parent.children) {
        if (found.length >= 46) return;
        const box = child.getBoundingClientRect();
        if (!box.width || !box.height || box.top > innerHeight || box.bottom < 0 || child.matches(".page-brand, h1:has(.page-brand)")) continue;
        if (depth < 8 && child.childElementCount && (box.height > 170 || child.childElementCount === 1 && box.height > 60 || child.matches("header, .page-leading"))) walk(child, depth + 1);
        else found.push(child);
      }
    };
    walk(site.root(), 0);
    return found;
  },
};

let loading: Promise<typeof import("../daughter")> | null = null;
const load = () => (loading ??= import("../daughter").catch((error) => { loading = null; throw error; }));

let clicks = 0;
let lapse = 0;
let opened = -Infinity;
let lifted = -Infinity;
/** The click that the last tap still makes lands on whatever is under the finger by then, and that may be the name on
 * Daughter's page, which leads back. */
function swallow() {
  const no = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
  addEventListener("click", no, true);
  setTimeout(() => removeEventListener("click", no, true), 700);
}
/** Whether a press on the site's name counts as one of several: a click; or a finger lifted from it, since of quick taps an iPhone makes
 * one click for two, or none. (It leads nowhere by itself then, and a modified one opens the link as the browser would.) */
export function counts(event: MouseEvent) {
  const now = performance.now(), finger = event.type === "pointerup";
  if (finger && (event as PointerEvent).pointerType !== "touch" || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  if (!finger) event.preventDefault();
  // (One click too many isn't a wish to go back; and the click of a tap that has been counted.)
  if (now - opened < 1500 || !finger && now - lifted < 800) return false;
  if (finger) lifted = now;
  return true;
}
/** One on the name in the home page's header, which has nowhere to lead there but up the page. */
export function knock(event: MouseEvent) {
  if (!counts(event)) return;
  const now = performance.now(), finger = event.type === "pointerup";
  clicks += 1;
  clearTimeout(lapse);
  const n = clicks, mark = event.currentTarget as HTMLElement;
  if (n >= CLICKS) { clicks = 0; opened = now; if (finger) swallow(); }
  else lapse = window.setTimeout(() => { clicks = 0; void loading?.then(({ director }) => director.lapse()).catch(() => {}); }, WITHIN);
  if (n === 1) { scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }); return; }
  if (n === 2) { void load().then(({ director }) => director.ready()).catch(() => {}); return; }
  // (A tab opened before a deploy asks for a chunk that has since gone: the name is then only a name.)
  void load().then(({ director }) => {
    director.knock(n, mark, event);
    if (n === CLICKS) go(PATH);
  }).catch(() => {});
}

/** Open one of the two pages, as the address says. */
let from = "";
let watching = false;
function follow() {
  const there = isDaughter();
  if (there === isDaughter(from)) return;
  from = location.pathname;
  void load().then(({ director }) => { if (isDaughter() === there) director.cross(there, "film"); }).catch(() => location.reload());
}
export function go(path: string) {
  if (path === location.pathname) return;
  watch();
  history.pushState(null, "", path);
  follow();
}
/** Follow the browser's back and forward between the two. */
function watch() {
  if (watching) return;
  watching = true;
  from = location.pathname;
  addEventListener("popstate", follow);
}
/** At Daughter's own address: nothing to come from. */
export async function open() {
  watch();
  const { director } = await load();
  director.cross(true, "address");
}
