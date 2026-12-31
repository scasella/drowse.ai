/**
 * Small dense matrices and seeded splits for drowse research runs. Callers supply
 * aligned rows and own the RNG state. Products accumulate in Float64, including
 * the neutral Gram, and shuffling follows Python's Random for split parity.
 */
import { ensure, mean, randomSource } from "../../../lib/witness/metrics";

export type Matrix = number[][];
export const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** Round ties to even as in Python.
 * @remarks Non-negative inputs only.
 */
export function roundEven(x: number) {
  return x % 2 === 0.5 ? Math.floor(x) : Math.round(x);
}
export function permutation(n: number, rng: ReturnType<typeof randomSource>) {
  const order = range(n);
  // Python Random.shuffle draws getrandbits(bit_length(i + 1)) with rejection.
  for (let i = n - 1; i > 0; i--) {
    let j;
    do { j = rng.uint32() >>> Math.clz32(i + 1); } while (j > i);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
export function dot(a: ArrayLike<number>, b: ArrayLike<number>, offset = 0) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]*b[i+offset];
  return s;
}
export const transpose = (x: Matrix) => x[0].map((_, j) => x.map(row => row[j]));
export const cross = (a: Matrix, b: Matrix) => a.map(row => b.map(col => dot(row, col)));
export const mul = (a: Matrix, b: Matrix) => cross(a, transpose(b));
export function centered(a: number[]) {
  const m = mean(a);
  return a.map(x => x - m);
}
export function ranks(xs: number[]) {
  const order = range(xs.length).sort((a,b) => xs[a] - xs[b]), out = xs.slice();
  for (let i = 0; i < xs.length;) {
    let j = i+1;
    while (j < xs.length && xs[order[j]] === xs[order[i]]) j++;
    const rank = (i+1+j)/2;
    while (i < j) out[order[i++]] = rank;
  }
  return out;
}
export function correlation(x: number[], y: number[]) {
  const a = centered(x), b = centered(y);
  const d = Math.sqrt(dot(a,a)*dot(b,b));
  return d ? Math.max(-1, Math.min(1, dot(a,b)/d)) : null;
}
export function cholesky(a: Matrix, penalty = 0) {
  const l = a.map(row => row.map(() => 0));
  for (let i = 0; i < l.length; i++) {
    for (let j = 0; j <= i; j++) {
      let v = (a[i][j] + a[j][i])/2;
      for (let k = 0; k < j; k++) v -= l[i][k]*l[j][k];
      if (i === j) ensure(v + penalty > 0, "Training directions collapsed");
      l[i][j] = i === j ? Math.sqrt(v + penalty) : v/l[j][j];
    }
  }
  return l;
}
export function solve(l: Matrix, b: number[], lowerOnly = false) {
  const x = b.slice();
  for (let i = 0; i < l.length; i++) {
    for (let j = 0; j < i; j++) x[i] -= l[i][j]*x[j];
    x[i] /= l[i][i];
  }
  if (!lowerOnly) for (let i = l.length-1; i >= 0; i--) {
    for (let j = i+1; j < l.length; j++) x[i] -= l[j][i]*x[j];
    x[i] /= l[i][i];
  }
  return x;
}

// One-sided Jacobi SVD. Rotate columns in pairs until mutually orthogonal.
// The columns are supplied as rows so that dot products stay contiguous.
export function svd(columns: Matrix) {
  const a = columns.map(c => c.slice());
  const v = a.map((_, i) => a.map((_, j): number => Number(i === j)));
  for (let sweep = 0; sweep < 64; sweep++) {
    let changed = false;
    for (let i = 0; i < a.length; i++) for (let j = i+1; j < a.length; j++) {
      const x = dot(a[i],a[i]), y = dot(a[j],a[j]), z = dot(a[i],a[j]);
      if (Math.abs(z) <= 1e-13*Math.sqrt(x*y)) continue;
      changed = true;
      const t = (y-x)/(2*z), tan = (t < 0 ? -1 : 1)/(Math.abs(t) + Math.hypot(1,t));
      const c = 1/Math.hypot(1,tan), s = c*tan;
      for (const m of [a,v]) for (let k = 0; k < m[i].length; k++) {
        const u = m[i][k], w = m[j][k];
        m[i][k] = c*u - s*w;
        m[j][k] = s*u + c*w;
      }
    }
    if (!changed) break;
  }
  return a.map((col,i) => {
    const value = Math.sqrt(dot(col,col));
    return { value, u: col.map(x => value ? x/value : 0), v: v[i] };
  }).sort((a,b) => b.value-a.value);
}
