import { BASE_URL } from "../basePath";
// The site's name on its way between the two places it has: large on the homepage, and small in the corner of every other page.
// It is one drawing of its letters all the way, so that there is never a second one, and nothing about it is set anew as it
// grows or shrinks: a browser sets text to a step of its own at every size, and the letters would tremble. The page's own
// name takes over where it arrives.
import { reducedMotion } from "@stdlogits/logprob";
import { drop } from "../../lib/ink/field";

/** The outlines of its letters (Wix Madefor Display, semibold, 1000 to the em) and where each begins in the word. */
const LETTERS: readonly [x: number, outline: string][] = [
  [0, "M582.6 0L471.6 0L471.6 -124L470.6 -129L470.6 -242.2Q470.6 -296.4 450.8 -336.3Q431 -376.2 395.5 -398.6Q360 -421 314 -421Q267.8 -421 232.6 -398.9Q197.4 -376.8 178 -338.1Q158.6 -299.4 158.6 -249.6Q158.6 -200.2 178.9 -161.3Q199.2 -122.4 235.3 -100.3Q271.4 -78.2 318.6 -78.2Q360.8 -78.2 395.3 -95Q429.8 -111.8 452 -142.1Q474.2 -172.4 478.6 -211L502.2 -192.6Q507 -134.4 482.2 -86.9Q457.4 -39.4 409.3 -11.7Q361.2 16 295 16Q223.8 16 166.3 -18Q108.8 -52 75.5 -111.8Q42.2 -171.6 42.2 -249.6Q42.2 -327.4 75.5 -387Q108.8 -446.6 165.7 -480.9Q222.6 -515.2 293 -515.2Q349.4 -515.2 392.7 -493.7Q436 -472.2 463.6 -434Q491.2 -395.8 498 -345.4L470.6 -345.4L470.6 -720L582.6 -720Z"],
  [645, "M358.4 -507.6L358.4 -404.4L333.6 -404.4Q288 -404.4 252 -384.4Q216 -364.4 195.2 -322Q174.4 -279.6 174.4 -211.6L174.4 0L62.4 0L62.4 -499.2L173.4 -499.2L173.4 -338.4L158 -338.4Q168 -403.2 197.2 -440Q226.4 -476.8 265.1 -492.2Q303.8 -507.6 342.6 -507.6Z"],
  [1011, "M314.2 16Q234.8 16 173.2 -18.2Q111.6 -52.4 76.9 -112.4Q42.2 -172.3 42.2 -249.6Q42.2 -327.2 76.9 -387Q111.6 -446.8 173.2 -481Q234.8 -515.2 314.2 -515.2Q394.2 -515.2 455.5 -481Q516.8 -446.8 551.5 -387Q586.2 -327.2 586.2 -249.8Q586.2 -172.4 551.5 -112.4Q516.8 -52.4 455.5 -18.2Q394.2 16 314.2 16ZM314.4 -78.2Q360.6 -78.2 395.6 -99.9Q430.6 -121.7 450.2 -160.4Q469.8 -199.1 469.8 -249.5Q469.8 -300 450.2 -338.7Q430.6 -377.5 395.6 -399.2Q360.6 -421 314.4 -421Q268.2 -421 233.1 -399.3Q198 -377.5 178.3 -338.8Q158.6 -300.1 158.6 -249.6Q158.6 -199.1 178.3 -160.4Q198 -121.7 233.1 -100Q268.2 -78.2 314.4 -78.2Z"],
  [1631.4, "M632 0L516.4 0L388.8 -400L417.6 -400L290.8 0L175.2 0L18 -499.2L129.8 -499.2L252.6 -63.6L220.8 -63.6L356.2 -499.2L455 -499.2L589.8 -63.6L557.6 -63.6L680.4 -499.2L789.2 -499.2Z"],
  [2430.6, "M24.8 -75.6L90 -146.4Q124.2 -111 170.6 -90.8Q217 -70.6 268.4 -70.6Q319.6 -70.6 350.9 -90.5Q382.2 -110.4 382.2 -140.8Q382.2 -169.4 354.7 -184.5Q327.2 -199.6 257.4 -209.4Q147 -225 97.7 -259.5Q48.4 -294 48.4 -354.6Q48.4 -402.8 76 -438.9Q103.6 -475 152 -495.1Q200.4 -515.2 262.2 -515.2Q333.8 -515.2 389.6 -491.2Q445.4 -467.2 485.8 -426.4L420.6 -355.2Q390.2 -389 350.2 -408.8Q310.2 -428.6 262.6 -428.6Q216 -428.6 186.8 -410.2Q157.6 -391.8 157.6 -363Q157.6 -339.4 184.5 -326.7Q211.4 -314 277.6 -304.8Q388.4 -288.8 440.1 -252.3Q491.8 -215.8 491.8 -148.4Q491.8 -99.2 462.9 -61.9Q434 -24.6 382.8 -4.3Q331.6 16 264.4 16Q190.8 16 129.9 -8.7Q69 -33.4 24.8 -75.6Z"],
  [2954.2, "M490 -151.2L554 -81.4Q515.4 -35.8 457.4 -9.9Q399.4 16 328 16Q244 16 179.5 -18Q115 -52 78.6 -111.8Q42.2 -171.6 42.2 -249.2Q42.2 -327.2 77.1 -387.2Q112 -447.2 172.8 -481.2Q233.6 -515.2 309.8 -515.2Q383.8 -515.2 441.1 -481.7Q498.4 -448.2 531.2 -389.6Q564 -331 564 -253.8L564 -247.8L452.8 -247.8L452.8 -258.6Q452.8 -309 434.5 -346.3Q416.2 -383.6 384.1 -404.5Q352 -425.4 309.4 -425.4Q264.2 -425.4 229.8 -403.8Q195.4 -382.2 176 -343.4Q156.6 -304.6 156.6 -251.4Q156.6 -197 179.2 -157Q201.8 -117 241.5 -95.6Q281.2 -74.2 333 -74.2Q427.8 -74.2 490 -151.2ZM564 -214.4L119.8 -214.4L119.8 -290.2L547.6 -290.2L564 -253.4Z"],
];
/** Where it stands: the left end of the word, the foot of its letters, their size in px, and their spacing in em. */
export interface Place { x: number; base: number; size: number; spacing: number }

/** Where a page has it; `scale`: how much larger than it is set it is seen at the moment, under a press. */
export function placeOf(el: Element, scale = 1): Place | null {
  const range = document.createRange(); range.selectNodeContents(el);
  const box = range.getClientRects()[0], own = getComputedStyle(el), size = Number.parseFloat(own.fontSize), dpr = devicePixelRatio || 1;
  if (!box?.width) return null;
  const spacing = Number.parseFloat(own.letterSpacing) || 0;
  const base = box.top + drop({ font: `${own.fontWeight} ${own.fontSize} ${own.fontFamily}`, spacing, size }) * scale;
  // (Letters stand on whole pixels of the screen, where nothing moves them.)
  return { x: box.left, base: scale === 1 ? Math.round(base * dpr) / dpr : base, size: size * scale, spacing: spacing / size };
}
/** Points all over its letters where it stands, about `apart` px from one another. */
export function strewn({ x, base, size, spacing }: Place, apart: number, random: () => number): [x: number, y: number][] {
  const s = size / 1000, pen = document.createElement("canvas").getContext("2d")!, out: [number, number][] = [];
  LETTERS.forEach(([at, outline], i) => {
    const letter = new Path2D(outline), left = x + at * s + i * spacing * size;
    for (let u = 0; u < 700 * s; u += apart) for (let v = -760 * s; v < 20 * s; v += apart) {
      const [px, py] = [u + (random() - 0.5) * apart, v + (random() - 0.5) * apart];
      if (pen.isPointInPath(letter, px / s, py / s)) out.push([left + px, base + py]);
    }
  });
  return out;
}
/** So far from one to the other: it grows or shrinks by the same share all the time, straight toward where it is going. */
export function between(a: Place, b: Place, u: number): Place {
  const k = b.size / a.size, s = k ** u, v = Math.abs(1 - k) < 1e-4 ? u : (1 - s) / (1 - k), mix = (from: number, to: number) => from + (to - from) * v;
  return { x: mix(a.x, b.x), base: mix(a.base, b.base), size: a.size * s, spacing: mix(a.spacing, b.spacing) };
}
/** Soft at both ends, and longer about arriving than about leaving. */
export const soft = (u: number): number => { const x = Math.max(0, Math.min(1, u)) ** 0.8; return x * x * x * (x * (6 * x - 15) + 10); };

export class Name {
  readonly el = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  private readonly paths = LETTERS.map(([, outline]) => { const path = document.createElementNS("http://www.w3.org/2000/svg", "path"); path.setAttribute("d", outline); this.el.append(path); return path; });
  constructor() { this.el.classList.add("name-on-its-way"); this.el.setAttribute("aria-hidden", "true"); document.body.append(this.el); }
  stand({ x, base, size, spacing }: Place): void {
    const s = size / 1000;
    this.paths.forEach((path, i) => path.setAttribute("transform", `translate(${x + LETTERS[i][0] * s + i * spacing * size} ${base}) scale(${s})`));
  }
  gone(): void { this.el.remove(); }
}

const TAKES = 820;
/** Where the homepage has it, asked of its own rule for it (lib/style/drowse.css). */
function home(): Place | null {
  const line = document.createElement("div"), word = document.createElement("span"), bar = document.createElement("div");
  bar.style.cssText = "position:absolute;visibility:hidden;width:60px;height:60px;overflow:scroll";
  document.body.append(bar);
  // (The homepage scrolls. Where the bar for that takes room, the page is so much narrower.)
  const taken = bar.offsetWidth - bar.clientWidth - (innerWidth - document.documentElement.clientWidth);
  bar.remove();
  line.className = "name-at-home"; word.textContent = "drowse"; line.append(word);
  line.style.cssText = `position:fixed;inset:var(--home-name-top) ${taken}px auto 0;visibility:hidden;text-align:center;white-space:nowrap`;
  document.body.append(line);
  const place = placeOf(word);
  line.remove();
  return place;
}
let leaving = false;
/** Home from any page: what is on it goes, its name goes to the place it has there, and the homepage opens under it. */
export function homeward(event?: MouseEvent, mark: Element | null = (event?.currentTarget as Element | null) ?? document.querySelector(".dw-top .dw-mark, .page-brand")): void {
  if (event && (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
  event?.preventDefault();
  if (leaving) return;
  const from = mark && placeOf(mark), to = home(), page = document.getElementById("app");
  if (reducedMotion() || !from || !to || !page) { location.assign(BASE_URL); return; }
  leaving = true;
  const name = new Name(), goes = page.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: "ease-out", fill: "forwards" });
  name.stand(from);
  document.documentElement.dataset.nameGoes = "";
  let done = false, last = performance.now(), gone = 0;
  const step = (now: number) => {
    // (By the time that has been drawn: a frame that took long doesn't make it jump.)
    gone += Math.min(40, Math.max(0, now - last)); last = now;
    const u = Math.min(1, gone / TAKES);
    name.stand(between(from, to, soft(u)));
    if (u < 1) requestAnimationFrame(step); else if (!done) { done = true; location.assign(BASE_URL); }
  };
  requestAnimationFrame(step);
  // (The browser keeps the page as it was left, and may come back to it.)
  addEventListener("pageshow", (event) => { if (!event.persisted) return; leaving = false; done = true; name.gone(); goes.cancel(); delete document.documentElement.dataset.nameGoes; }, { once: true });
}
