import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// count_points(n) keeps n counts of about k bits(p) bits each, n^2/2 bits(p)
// in all: it admits that before the loop against a quarter of the memory
// figure.  With the figure patched down to four times the need at n = 100,
// n = 100 is admitted (the boundary) and n = 101 refused with the figures.

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

test("count_points admits its result size before the loop", () => {
  const r = run(
    "import _capacity\n" +
    "F = EllipticCurve(GF(5), [1, 1])\n" +
    "need = lambda n: (n * (n + 1) // 2 * 3 + 7) // 8 + 40 * n\n" +
    "H = 4 * need(100)\n" +
    "old = _capacity.heap_figure\n" +
    "_capacity.heap_figure = lambda: H\n" +
    "c = F.count_points(100)\n" +
    "print(len(c), c[:3])\n" +
    "try:\n" +
    "    F.count_points(101)\n" +
    "    print('admitted')\n" +
    "except MemoryError as e:\n" +
    "    print(type(e).__name__, e.need_bytes == need(101), e.limit_bytes == H // 4, e.allowance_for)\n" +
    "_capacity.heap_figure = old\n" +
    "for n in [float('inf'), float('nan')]:\n" +
    "    try:\n" +
    "        F.count_points(n)\n" +
    "    except Exception as e:\n" +
    "        print(type(e).__name__)\n");
  assert.equal(r.status, 0, r.stderr);
  // (an infinite or NaN float: int()'s errors, as in Sage 10.10)
  assert.equal(r.stdout.trim(), "100 [9, 27, 108]\nSagebrushMemoryError True True one list\nOverflowError\nValueError");
});

// Past p = 2^64 (j not 0 or 1728) the order is Mestre's baby-step giant-step
// too, as below it (#5441: it was refused there): its baby-step table, about
// sqrt(4 sqrt(p)) points, is admitted against a quarter of the memory figure.
// The order for p = 2^64 + 13 is Sage 10.10's (the issue's).
test("the order over GF(p) past 2^64 is counted; the baby-step table is admitted first", () => {
  const p = "18446744073709551629";
  const r = run(
    `E = EllipticCurve(GF(${p}), [1, 1])\n` +
    "N = E.order()\n" +
    "print(N, E.trace_of_frobenius(), all((N * E.random_point()).is_zero() for _ in range(3)))\n" +
    "import math\n" +
    "for q in [2^255 - 19, next_prime(2^90)]:\n" +
    "    try:\n" +
    "        EllipticCurve(GF(q), [1, 1]).order()\n" +
    "        print('admitted')\n" +
    "    except MemoryError as e:\n" +
    "        w = 2 * math.isqrt(4 * q)\n" +
    "        print(type(e).__name__, e.need_bytes == (math.isqrt(w) + 1) * (600 + 8 * ((int(q).bit_length() + 29) // 30)), e.allowance_for)\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(),
    "18446744066204416902 7505134728 True\nSagebrushMemoryError True one table\nSagebrushMemoryError True one table");
  const m = spawnSync(process.execPath, [CLI, "--magma", "-c", `E := ChangeRing(EllipticCurve([1,1]), GF(${p})); #E; Order(E);`],
    { encoding: "utf8", timeout: 120000 });
  assert.equal(m.status, 0, m.stderr);
  assert.equal(m.stdout.trim(), "18446744066204416902\n18446744066204416902");
});

// The guard never refuses a table no larger than for p < 2^64 (about 80 MB):
// those were always built before it, under any heap (PR #10006 review: a
// 256 MB heap counted p = 2^64 - 59 on master; Sage 10.10's order).  A
// larger table is still admitted against a quarter of the figure.
test("the table guard keeps the counts below 2^64 under a small heap", () => {
  const below = "18446744073709551557", N = "18446744072235270891";
  const env = { ...process.env, NODE_OPTIONS: "--max-old-space-size=256" };
  const s = spawnSync(process.execPath, [CLI, "--sage", "-c",
    `print(EllipticCurve(GF(${below}), [1, 1]).order())\n` +
    "import _capacity, _sage_ec_ff as m\n" +
    "_capacity.heap_figure = lambda: 2 ** 20\n" +
    `print(EllipticCurve(GF(${below}), [1, 1]).order())\n` +
    "try:\n" +
    "    EllipticCurve(GF(next_prime(2^66)), [1, 1]).order()\n" +
    "except MemoryError as e:\n" +
    "    print(type(e).__name__, e.limit_bytes == m._table_bytes(2^64 - 1))\n"],
    { encoding: "utf8", timeout: 120000, env });
  assert.equal(s.status, 0, s.stderr);
  assert.equal(s.stdout.trim(), `${N}\n${N}\nSagebrushMemoryError True`);
  const g = spawnSync(process.execPath, [CLI, "--magma", "-c", `#ChangeRing(EllipticCurve([1,1]), GF(${below}));`],
    { encoding: "utf8", timeout: 120000, env });
  assert.equal(g.status, 0, g.stderr);
  assert.equal(g.stdout.trim(), N);
});
