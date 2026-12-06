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
