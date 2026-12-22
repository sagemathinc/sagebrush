import assert from "node:assert/strict";

// Goldens recorded on x86-64 (the numeric review's decision, Dec 4 2026, from the fresh-machine runs: on aarch64 glibc
// and CPython legitimately differ in a float's last bit, e.g. lgamma 863.2319871924054 vs ...055). On x86-64 such a
// test stays bit-exact. On any other architecture it compares within 1 ulp, so the architecture is still covered,
// and no per-architecture goldens until there is a CI job for one.

export const X86_64 = process.arch === "x64";

const F = new Float64Array(1);
const B = new BigInt64Array(F.buffer);
/** A double's position on the number line as an integer: adjacent doubles are 1 apart, and -0 and +0 are both 0. */
function order(x: number): bigint {
  F[0] = x;
  const b = B[0];
  return b < 0n ? -(b & 0x7fffffffffffffffn) : b;
}

/** Whether two doubles are the same or adjacent (NaN only matches NaN; an infinity only itself). */
export function withinUlp(a: number, b: number): boolean {
  if (Number.isNaN(a) || Number.isNaN(b)) return Number.isNaN(a) && Number.isNaN(b);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return a === b;
  const d = order(a) - order(b);
  return d >= -1n && d <= 1n;
}

/** The same check on two doubles given as their int64 bits in decimal (as test/fdlibm.test.ts records them). */
export function bitsWithinUlp(a: string, b: string): boolean {
  B[0] = BigInt(a);
  const x = F[0];
  B[0] = BigInt(b);
  return withinUlp(x, F[0]);
}

// A float as printed: decimal with a point or an exponent (repr), or C99 hex (float.hex). Integers aren't matched,
// so they must be equal as text.
const FLOAT = /[-+]?(?:0x[0-9a-f]+(?:\.[0-9a-f]*)?p[-+]?\d+|(?:\d+\.\d*|\.\d+)(?:e[-+]?\d+)?|\d+e[-+]?\d+)/gi;

function parseFloatText(s: string): number {
  const m = /^([-+]?)0x([0-9a-f]+)(?:\.([0-9a-f]*))?p([-+]?\d+)$/i.exec(s);
  if (!m) return Number(s);
  const frac = m[3] ?? "";
  // (exact: at most 53 significant bits, then a power of two)
  const v = Number(BigInt("0x" + m[2] + frac)) * 2 ** (Number(m[4]) - 4 * frac.length);
  return m[1] === "-" ? -v : v;
}

/** Whether two lines are the same text, except that each float in them may be 1 ulp apart. */
function lineWithinUlp(got: string, want: string): boolean {
  if (got === want) return true;
  const gs = got.split(FLOAT), ws = want.split(FLOAT);
  if (gs.length !== ws.length || gs.some((part, i) => part !== ws[i])) return false;
  const gn = got.match(FLOAT) ?? [], wn = want.match(FLOAT) ?? [];
  return gn.length === wn.length && gn.every((g, i) => withinUlp(parseFloatText(g), parseFloatText(wn[i])));
}

/** Whether two outputs are the same text, line by line, except that each float may be 1 ulp apart. */
export function textWithinUlp(got: string, want: string): boolean {
  const g = got.split("\n"), w = want.split("\n");
  return g.length === w.length && g.every((line, i) => lineWithinUlp(line, w[i]));
}

/** got equals an x86-64 golden: exactly on x86-64; elsewhere line by line, each float within 1 ulp. */
export function assertGolden(got: string, want: string, message?: string): void {
  if (!X86_64 && textWithinUlp(got, want)) return;
  if (message === undefined) assert.equal(got, want);
  else assert.equal(got, want, message);
}
