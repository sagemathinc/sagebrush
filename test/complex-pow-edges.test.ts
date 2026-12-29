import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Complex powers whose factors |z| ** re(w) and exp(-im(w) arg z), or their product, overflow, underflow or are
// subnormal (cpowEdge in src/runtime/complex.ts), against mpmath's values: complex_pow_edges.txt, made by
// bench/cpow/edges.py, which describes the kinds. CPython 3.14.10 gives OverflowError, 0, nan or wrong digits for most of them.
//
// The bound, u = 2^-53, L = log|z|, t = arg z (both rounded once: an error of u times each):
// - the phase re(w) t + im(w) L errs by at most 3u (|re(w) t| + |im(w) L|): t or L, the product, the sum;
// - the magnitude's logarithm re(w) L - im(w) t by u |im(w) t| (t; L and the products have about 15 more bits);
// - exp, its correction, cos or sin and the last product by 5u;
// so the result by at most u (5 + 3 |re(w) t| + 3 |im(w) L| + |im(w) t|) of its magnitude, and by 2^-1074 where it is
// subnormal. (The largest share of that seen on 100,000 rows that are not subnormal: 0.8.)
const CLI = join(__dirname, "../src/cli.js");
const ROWS = readFileSync(join(__dirname, "../../test/complex_pow_edges.txt"), "utf8").trimEnd().split("\n").slice(1).map((l) => l.split(" "));
// (the two powers this was found with; CPython 3.14.10 gives the first one right, its |z| being an ulp smaller, and
// twice the right value for the second, 4.305036924032472e-18+1.3524781820191207e-18j: a subnormal factor)
ROWS.push(["found", "5.040026802398595", "0.59", "437", "6100", "0.33755922476791636374", "-0.06910649833130821083"],
  ["found", "0.1730284975804547", "0.18", "537", "-875", "2.1525184620161953481e-18", "6.7623909100943254166e-19"],
  // (CPython 3.14.10: -84 * 2^-1074 for the imaginary part, exact -84.799)
  ["found", "0", "1e-320", "1", "2", "-1.0587608667666740574e-322", "-4.1896344647740129041e-322"]);

const F = new Float64Array(1), B = new BigUint64Array(F.buffer);
/** the double of a decimal or of C's hexadecimal form */
function num(s: string): number {
  const m = /^(-?)0x([01])\.([0-9a-f]+)p([+-]\d+)$/.exec(s);
  if (m === null) return s.endsWith("inf") ? (s[0] === "-" ? -Infinity : Infinity) : Number(s);
  B[0] = (BigInt(m[2] === "1" ? +m[4] + 1023 : 0) << 52n) | BigInt("0x" + m[3].padEnd(13, "0"));
  return m[1] ? -F[0] : F[0];
}

test("complex ** complex where |z| ** re(w) or exp(-im(w) arg z) leaves the normal numbers", () => {
  const file = join(mkdtempSync(join(tmpdir(), "cpow-")), "edges.py");
  const lit = (s: string) => (s.includes("x") ? `float.fromhex("${s}")` : s);
  writeFileSync(file, `rows = [${ROWS.map((r) => `(${r.slice(1, 5).map(lit).join(", ")})`).join(",\n")}]
for a, b, c, d in rows:
    try:
        r = complex(a, b) ** complex(c, d)
        print(r.real.hex(), r.imag.hex())
    except OverflowError as e:
        print("OverflowError:", e)
`);
  const got = execFileSync(process.execPath, [CLI, file], { encoding: "utf8", maxBuffer: 1 << 24 }).trimEnd().split("\n");
  assert.equal(got.length, ROWS.length);
  ROWS.forEach((row, i) => {
    const kind = row[0], [a, b, c, d, x, y] = row.slice(1).map(num), name = `${kind}: (${a}, ${b}) ** (${c}, ${d}) = ${got[i]}`;
    if (kind === "inf") return assert.equal(got[i], "OverflowError: complex exponentiation", name);
    const [re, im] = got[i].split(" ").map(num);
    if (kind === "zero") return assert.ok(Object.is(re, x) && Object.is(im, y), name);
    assert.ok(Number.isFinite(re) && Number.isFinite(im), name);
    const big = Math.max(Math.abs(a), Math.abs(b)), s = big > 1e300 ? 2 ** -600 : big < 1e-300 ? 2 ** 600 : 1;
    const L = Math.log(Math.hypot(a * s, b * s)) - Math.log(s), t = Math.atan2(b, a);
    // (relative to the larger part, so that nothing overflows; one u more for the value recorded as a double)
    const m = Math.max(Math.abs(x), Math.abs(y)), size = Math.hypot(x / m, y / m);
    const far = Math.hypot((re - x) / m, (im - y) / m);
    const bound = 2 ** -53 * (6 + 3 * Math.abs(c * t) + 3 * Math.abs(d * L) + Math.abs(d * t)) * size + 2 ** -1074 / m;
    assert.ok(far <= bound, `${name}, right ${x} ${y}: ${far} past ${bound}`);
  });
});
