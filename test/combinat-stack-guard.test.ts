import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Compositions(n) and Partitions(n, max_part=1) are n levels deep before
// their first element: the enumeration stack is admitted every 1024 levels
// against a quarter of the memory figure.  With the figure patched down,
// deep ones are refused with a typed memory error, a moderate depth is
// admitted, and Partitions(n)'s shallow first elements are still given.

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

test("the enumeration stack of compositions and partitions is admitted as it grows", () => {
  const r = run(
    "import _capacity, _sage_combinat as c\n" +
    "H = 4 * 3000 * c._STACK_LEVEL_BYTES * 2\n" +
    "old = _capacity.heap_figure\n" +
    "_capacity.heap_figure = lambda: H\n" +
    "for f in [lambda: next(iter(Compositions(20000))), lambda: Partitions(20000, max_part=1).first()]:\n" +
    "    try:\n" +
    "        f()\n" +
    "        print('admitted')\n" +
    "    except MemoryError as e:\n" +
    "        print(type(e).__name__, e.allowance_for, e.limit_bytes == H // 4)\n" +
    "print(len(next(iter(Compositions(3000)))), len(Partitions(3000, max_part=1).first()))\n" +
    "it = iter(Partitions(20000))\n" +
    "print([len(next(it)) for _ in range(3)], Partitions(20000).first() == [20000])\n" +
    "_capacity.heap_figure = old\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "SagebrushMemoryError one enumeration True\nSagebrushMemoryError one enumeration True\n3000 3000\n[1, 2, 2] True");
});

// binomial's exact reflection for a negative integral real n, binomial(k -
// n - 1, -n - 1), is admitted before the integer is made (about m log2(k / m)
// bits for m = -n - 1): refused at a small figure, answered at a large one
test("binomial's reflection is admitted against the memory figure", () => {
  const r = run(
    "import _capacity\n" +
    "old = _capacity.heap_figure\n" +
    "_capacity.heap_figure = lambda: 4 * 4000\n" +
    "try:\n" +
    "    binomial(RR(-2**12 - 1), 2**25)\n" +
    "    print('admitted')\n" +
    "except MemoryError as e:\n" +
    "    print(type(e).__name__, e.allowance_for, e.limit_bytes)\n" +
    "_capacity.heap_figure = lambda: 4 * 10**6\n" +
    "print(binomial(RR(-2**12 - 1), 2**25))\n" +
    "_capacity.heap_figure = old\n" +
    "for a in [(RR(-65537), 2**24), (RR(-65537), 2**32), (QQ(2)**30 + QQ(1)/2, RR(0.5))]:\n" +
    "    try:\n" +
    "        print(binomial(*a))\n" +
    "    except NotImplementedError as e:\n" +
    "        print(type(e).__name__, 'not available' in str(e))\n");
  assert.equal(r.status, 0, r.stderr);
  // (and by work: the exact value past about 2^20 bits is refused as not
  // available; just under the bound it is computed, Sage's value; an exact
  // product past 2^24 factors from a complement is refused, never looped)
  assert.equal(r.stdout.trim(), "SagebrushMemoryError one number 4000\n1.04405639050952e17806\n1.11815272761397e186341\nNotImplementedError True\nNotImplementedError True");
});

test("large families allow a prefix and guard list allocation", () => {
  const r = run(
    "import _capacity\n" +
    "_capacity.heap_figure = lambda: 4 * 10**7\n" +
    "for P in [BinaryTrees(20), IntegerVectors(80, 20), SetPartitions(20), StandardTableaux(20)]:\n" +
    "    print(P.first() == P.unrank(0))\n" +
    "    try:\n" +
    "        P.list()\n" +
    "    except MemoryError as e:\n" +
    "        print(type(e).__name__, e.allowance_for)\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "True\nSagebrushMemoryError one list\n".repeat(4));
});

test("external sequence lookup and LaTeX viewing refuse explicitly", () => {
  const r = run(
    "for f in [lambda: oeis([1, 2, 6]), lambda: view(BinaryTree([]))]:\n" +
    "    try:\n" +
    "        f()\n" +
    "    except NotImplementedError as e:\n" +
    "        print(e)\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "OEIS lookup requires network access\nview requires an external LaTeX installation and viewer\n");
});

test("refinement and coarsening lists check the budget before iteration", () => {
  const r = run(
    "import _capacity\n" +
    "_capacity.heap_figure = lambda: 84 * 1024**2\n" +
    "for P in (Composition([17]).finer(), Composition([1]*17).fatter()):\n" +
    "    print(P.cardinality(), P.first() == [1]*17)\n" +
    "    try:\n" +
    "        P.list()\n" +
    "    except MemoryError as e:\n" +
    "        print(type(e).__name__, e.allowance_for, e.limit_bytes)\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "65536 True\nSagebrushMemoryError one list 22020096\n".repeat(2));
});

test("families made in a loop are freed, and one made again soon is the same object", () => {
  const r = run(`
import _sage_enumerated as e
P = Partitions(5)
for i in range(3000):
    Permutations(i)
for i in range(300):
    Permutations([i, i + 1, i + 2, i + 3, i + 4, i + 5]).list()
c = e._families
print(c._total <= e._LIVE_SIZE, c._total == sum(c._sizes.values()), len(c._kept) == len(c._sizes) < 2000)
print(P == Partitions(5), Permutations(4) is Permutations(4), Partitions(6)([3, 3]).parent() is Partitions(6))
`);
  assert.equal(r.stdout.trim(), "True True True\nTrue True True", r.stderr);
});
