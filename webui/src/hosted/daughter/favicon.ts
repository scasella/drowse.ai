import { withBase } from "../basePath";
// The tab's icon while Daughter's page is up, which goes with the page: a blossom whose five petals open as a verse is written, each
// in the colour of what wrote that fifth of it; all of one colour while a character is read; a lantern while the loom is looked at
// as one; and by night before the moon. It has no colour that isn't on the page, and nothing between two of them.
// The site's own icons are taken out and put back, since a browser picks whichever of several it likes best.
import { still } from "./director.svelte";
import { KINDS } from "./kinds";

/** What it shows: the kinds of its petals, or of the silk on its lantern, and how far each is open. */
export interface Shown { lantern: boolean; night: boolean; kinds: readonly number[]; open: readonly number[] }

const SIZE = 64, PETALS = 5, PETAL = "M0 -3.4C-15 -8.5 -12.5 -31.4 0 -31.4C12.5 -31.4 15 -8.5 0 -3.4Z";
/** How many pictures a petal opens in, and how long each stands, in ms. */
const STEPS = 4, EACH = 70;
const PAPER = "#fffaf0", RED = ["#a43b2c", "#d8604c"], MOON = ["#fbf3dc", "#e9dcb8"];

/** The five fifths of a verse, each by the kind that wrote most of it. (Grammar writes something everywhere, so it is passed over
 * where anything else did.) */
export function fifths(kinds: readonly number[]) {
  return Array.from({ length: PETALS }, (_, k) => {
    const part = kinds.slice(Math.floor((k * kinds.length) / PETALS), Math.max(Math.floor((k * kinds.length) / PETALS) + 1, Math.floor(((k + 1) * kinds.length) / PETALS))), counts = KINDS.map((_, kind) => part.filter((one) => one === kind).length * (kind === KINDS.length - 1 ? 0.01 : 1));
    return counts.indexOf(Math.max(...counts));
  });
}

function moon(ctx: CanvasRenderingContext2D) {
  const light = ctx.createRadialGradient(-7, -8, 4, 0, 0, 31);
  light.addColorStop(0, MOON[0]);
  light.addColorStop(1, MOON[1]);
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.arc(0, 0, 31.5, 0, Math.PI * 2);
  ctx.fill();
}
function flower(ctx: CanvasRenderingContext2D, { night, kinds, open }: Shown) {
  const petal = new Path2D(PETAL), round = (draw: (foot: string, middle: string, rim: string) => void) => {
    for (let i = 0; i < PETALS; i += 1) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / PETALS);
      // (One that is still folded is a bud: narrow, and half as long.)
      ctx.scale(0.34 + 0.66 * open[i], 0.52 + 0.48 * open[i]);
      draw(...KINDS[kinds[i]].pigment);
      ctx.restore();
    }
  };
  if (night) moon(ctx);
  ctx.translate(0, 1.5);
  if (night) ctx.scale(0.8, 0.8);
  ctx.lineJoin = "round";
  // (The deep edge keeps a pale flower clear of a white tab, and the pale rim keeps a deep one clear of a black one. The edges go
  // all the way round before the washes, so that no petal's lies over its neighbour.)
  round((foot) => { ctx.strokeStyle = foot; ctx.lineWidth = night ? 4 : 3; ctx.stroke(petal); });
  round((foot, middle, rim) => {
    const wash = ctx.createRadialGradient(0, 0, 4, 0, 0, 32);
    wash.addColorStop(0, foot);
    wash.addColorStop(0.5, middle);
    wash.addColorStop(1, rim);
    ctx.fillStyle = wash;
    ctx.fill(petal);
  });
  for (const [tone, r] of [["#fff3dc", 6.4], [KINDS[kinds[0]].pigment[0], 3.2]] as const) { ctx.fillStyle = tone; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); }
}
function lantern(ctx: CanvasRenderingContext2D, { night, kinds }: Shown) {
  const red = RED[night ? 1 : 0], body = new Path2D(), wide = 28, high = 20.5, mid = -3;
  body.ellipse(0, mid, wide, high, 0, 0, Math.PI * 2);
  ctx.save();
  ctx.clip(body);
  ctx.fillStyle = PAPER;
  ctx.fillRect(-32, -32, 64, 64);
  // Its silk, a rib's width each, narrower toward the sides as it goes round.
  const edge = (k: number) => Math.sin((k / PETALS - 0.5) * Math.PI) * wide;
  for (let k = 0; k < PETALS; k += 1) {
    const [foot, middle] = KINDS[kinds[k]].pigment, from = edge(k), to = edge(k + 1), piece = new Path2D(), wash = ctx.createLinearGradient(0, mid - high, 0, mid + high);
    piece.moveTo(from * 0.45, mid - high);
    piece.bezierCurveTo(from * 1.12, mid - high * 0.5, from * 1.12, mid + high * 0.5, from * 0.45, mid + high);
    piece.lineTo(to * 0.45, mid + high);
    piece.bezierCurveTo(to * 1.12, mid + high * 0.5, to * 1.12, mid - high * 0.5, to * 0.45, mid - high);
    wash.addColorStop(0, middle);
    wash.addColorStop(0.55, night ? KINDS[kinds[k]].pigment[2] : middle);
    wash.addColorStop(1, night ? middle : foot);
    ctx.fillStyle = wash;
    ctx.fill(piece);
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 1.6;
    ctx.stroke(piece);
  }
  ctx.restore();
  ctx.strokeStyle = red;
  ctx.lineWidth = 3;
  ctx.stroke(body);
  ctx.fillStyle = red;
  for (const [y, w] of [[mid - high - 3.5, 22], [mid + high - 2, 22]] as const) { ctx.beginPath(); ctx.roundRect(-w / 2, y, w, 6, 2.5); ctx.fill(); }
  ctx.lineCap = "round";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, mid + high + 4);
  ctx.lineTo(0, 30);
  ctx.moveTo(0, mid - high - 3);
  ctx.lineTo(0, -31);
  ctx.stroke();
}

const drawn = new Map<string, string>(), named = ({ lantern, night, kinds, open }: Shown) => [lantern, night, kinds, lantern ? "" : open].join("|");
export function painted(shown: Shown, size = SIZE) {
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  canvas.width = canvas.height = size;
  ctx.scale(size / SIZE, size / SIZE);
  ctx.translate(SIZE / 2, SIZE / 2);
  (shown.lantern ? lantern : flower)(ctx, shown);
  return canvas;
}
function picture(shown: Shown) {
  const name = named(shown), had = drawn.get(name);
  if (had) return had;
  const url = painted(shown).toDataURL("image/png");
  drawn.set(name, url);
  return url;
}

/** The site's own. (A visitor who came straight to this page has a document with this page's.) */
const SITE = [{ href: withBase("/favicon.ico"), sizes: "32x32" }, { href: withBase("/favicon.svg"), type: "image/svg+xml" }];
let theirs: HTMLLinkElement[] | null = null, mine: HTMLLinkElement | null = null;
let now: Shown | null = null, going = 0;
function put(shown: Shown) {
  now = shown;
  if (!theirs) {
    theirs = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')];
    for (const link of theirs) link.remove();
    if (theirs.some(({ href }) => href.includes("/daughter-"))) theirs = SITE.map((one) => { const link = document.createElement("link"); link.rel = "icon"; for (const [name, value] of Object.entries(one)) link.setAttribute(name, value); return link; });
  }
  const href = picture(shown);
  if (mine?.href === href) return;
  // (A new link each time: some browsers don't look again at one whose address has changed. And the last one goes first: Chrome
  // chooses as a link comes in, and between two alike it keeps the one it has.)
  mine?.remove();
  mine = Object.assign(document.createElement("link"), { rel: "icon", type: "image/png", href });
  document.head.append(mine);
}

/** Show this in the tab; or, with null, give it its own icon back. Petals open and fold a step at a time. */
export function tabIcon(shown: Shown | null) {
  clearTimeout(going);
  // (And what an iPhone would keep on its home screen.)
  document.head.querySelector('link[rel="apple-touch-icon"]')?.setAttribute("href", withBase(`/icons/${shown ? "daughter-180" : "apple-touch-icon"}.png`));
  if (!shown) {
    mine?.remove();
    if (theirs) document.head.append(...theirs);
    mine = theirs = now = null;
    return;
  }
  const was = now;
  // (A petal takes a new colour only when it is the page's too, so it changes at once; and only its opening is drawn out.)
  if (!was || was.lantern || shown.lantern || still() || document.hidden) { put(shown); return; }
  const step = () => {
    let left = false;
    const open = shown.open.map((to, i) => { const from = now!.open[i], by = 1 / STEPS; if (Math.abs(to - from) <= by + 1e-6) return to; left = true; return Math.round((from + Math.sign(to - from) * by) * 100) / 100; });
    put({ ...shown, open });
    if (left) going = window.setTimeout(step, EACH);
  };
  step();
}
