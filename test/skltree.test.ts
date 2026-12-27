import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// The decision-tree kernel's datasets (src/runtime/skltree.ts, the builtin `_skltree` behind sagebrush.skltree;
// the the decision-tree design note r3 §3 and §6), in process: the module is made only at the first dataset; X, y
// and the mask are copied in and checked there; a release, a second release and a released token's use; the
// admission against B (explained, with nothing made and the live datasets as they were, and only where a new
// process has no room for them either); a memory far above a new need replaced by a fresh instance; and Stop, both between the copy's
// chunks and inside the module's own scan (a trap): the instance retired, its datasets stale, its memory charged
// as debt until collected, and the next dataset made in a fresh instance.
const DIST = __dirname + "/..";
const c = require(DIST + "/src/compile.js");
const O = require(DIST + "/src/runtime/ops.js");
const { requestCtrlC } = require(DIST + "/src/runtime/interrupt.js");
c.R.importModule("sys").path.push(c.libDir());

const SETUP = [
  "import numpy as np",
  "import _skltree",
  "from sagebrush import skltree",
  "def st():",
  "    g, mem, n, live, debt, retired, b = _skltree._state()",
  "    return dict(gen=g, mem=mem, n=n, live=live, debt=debt, retired=retired, b=b)",
  "def raises(cls, f):",
  "    try:",
  "        f()",
  "    except cls as e:",
  "        return str(e)",
  "    raise AssertionError('no ' + cls.__name__)",
].join("\n");

function run(code: string) {
  try {
    c.execModule(SETUP + "\n" + code, "<skltree>", "__main__");
  } catch (e) {
    throw new Error(c.R.formatException(e));
  }
}

test("importing sagebrush.skltree makes nothing; a dataset is copied, checked, released once, and stale after", () => {
  run(`
s0 = st()
# (this file's first test: the import made no instance and compiled nothing)
assert s0["gen"] == 0 and s0["mem"] == 0, s0
X = np.arange(12, dtype=np.float32).reshape(4, 3)
y = np.array([[0.0], [1.0], [0.0], [1.0]])
ds = skltree.dataset(X, y)
s1 = st()
assert (ds.n_samples, ds.n_features, ds.n_outputs) == (4, 3, 1) and ds.usable
assert s1["n"] == s0["n"] + 1 and s1["live"] >= 4 * 12 + 8 * 4
ds.release()
ds.release()
assert not ds.usable and st()["n"] == s0["n"]
# (a released token, or anything that isn't a token, releases silently)
_skltree.release(object())
_skltree.release(None)
# the checks: types, shapes, NaN and infinity, the mask
assert "float32" in raises(TypeError, lambda: skltree.dataset(X.astype(np.float64), y))
assert "C-contiguous" in raises(TypeError, lambda: skltree.dataset(np.asfortranarray(X), y))
# an empty view is contiguous whatever its strides (NumPy's flags): refused for having no samples
Xe = np.zeros((1, 1), dtype=np.float32)[::2][:0]
assert Xe.flags.c_contiguous
assert "at least one sample" in raises(ValueError, lambda: skltree.dataset(Xe, np.zeros((0, 1))))
assert "rows" in raises(ValueError, lambda: skltree.dataset(X, y[:3]))
Xn = X.copy(); Xn[2, 1] = np.nan
assert "row 2, column 1" in raises(ValueError, lambda: skltree.dataset(Xn, y))
assert "row 2, column 1" in raises(ValueError, lambda: skltree.dataset(Xn, y, np.array([True, False, True])))
ok = skltree.dataset(Xn, y, np.array([False, True, False]))
assert ok.usable
Xi = X.copy(); Xi[3, 0] = -np.inf
assert "infinity in row 3, column 0" in raises(ValueError, lambda: skltree.dataset(Xi, y, np.ones(3, dtype=bool)))
yn = y.copy(); yn[1, 0] = np.nan
assert "row 1, output 0" in raises(ValueError, lambda: skltree.dataset(X, yn))
assert "only 0 and 1" in raises(ValueError, lambda: skltree.dataset(X, y, np.array([0, 2, 0], dtype=np.uint8)))
# (a refused dataset leaves nothing behind)
assert st()["n"] == s0["n"] + 1
ok.release()
`);
});

test("admission: refused with nothing made, explained; the growth no more pages than the dataset needs", () => {
  run(`
X = np.zeros((1000, 50), dtype=np.float32)
y = np.zeros((1000, 1))
a = skltree.dataset(X, y)
s = st()
# B lowered to just above what is committed: a dataset needing more is a MemoryError naming it, nothing made
_skltree._test_bound(s["mem"] + s["debt"] + 2 * 65536)
msg = raises(MemoryError, lambda: skltree.dataset(X, y))
assert "1000 samples by 50 features" in msg, msg
assert st()["n"] == s["n"] and st()["mem"] == s["mem"]
_skltree._test_bound(None)
# the growth of one dataset is at most the pages it and its table entry (24 bytes) need
need = 4 * 1000 * 50 + 8 * 1000 + 24
before = st()["mem"]
b = skltree.dataset(X, y)
assert st()["mem"] - before <= -(-need // 65536) * 65536
a.release(); b.release()
`);
});

test("a memory far above a new dataset's need, with nothing live, is replaced by a fresh instance (its old memory charged as debt)", () => {
  run(`
big = skltree.dataset(np.zeros((40000, 50), dtype=np.float32), np.zeros((40000, 1)))
g, mem = st()["gen"], st()["mem"]
big.release()
small = skltree.dataset(np.zeros((4, 2), dtype=np.float32), np.zeros((4, 1)))
s = st()
assert s["gen"] == g + 1 and s["mem"] < mem, s
# (finalizers run only between tasks: within this run the old memory is still charged)
assert s["debt"] >= mem and s["retired"] >= 1, s
small.release()
# (a small memory with nothing live is kept: no churn)
again = skltree.dataset(np.zeros((4, 2), dtype=np.float32), np.zeros((4, 1)))
assert st()["gen"] == s["gen"]
again.release()
`);
});

test("near the bound: the same dataset again, a slightly smaller and a larger one use the memory the module has", () => {
  // (a process of its own; the bound is what the first dataset needs with the new instance's memory, over 0.9)
  const got = execFileSync(process.execPath, [join(DIST, "src/cli.js"), "-c", `
${SETUP}
n = 20000
def data(n): return skltree.dataset(np.ones((n, 50), dtype=np.float32), np.ones((n, 1)))
data(1).release()
start = st()["mem"]
_skltree._test_bound(int((start + 8 * 65536 + 208 * n) / 0.9))
# (one after another; n // 10: an instance much too large for it is kept, for then n fits again)
for m in n, n, n * 99 // 100, n * 101 // 100, n // 10, n:
    data(m).release()
s = st()
assert (s["gen"], s["retired"], s["n"], s["live"]) == (1, 0, 0, 0), s
# (with another dataset live beside it)
a = data(n // 2)
for m in n // 3, n // 3, n // 3 + 50:
    data(m).release()
assert "20000 samples" in raises(MemoryError, lambda: data(n))
data(n // 3).release()
a.release()
data(n).release()
print(st()["gen"], st()["n"])
`], { encoding: "utf8" });
  assert.equal(got, "1 0\n");
});

/** What a program prints in a process of its own. */
const alone = (code: string): string =>
  execFileSync(process.execPath, [join(DIST, "src/cli.js"), "-c", SETUP + `
def d(n, f=50): return skltree.dataset(np.ones((n, f), dtype=np.float32), np.ones((n, 1)))
` + code], { encoding: "utf8" });

test("near the bound: a refused dataset leaves the live ones usable", () => {
  assert.equal(alone(`
keep = [d(315) for i in range(11)]
_skltree._test_bound(1900544)
# (there is room for one more, not for the next)
keep.append(d(311))
before = st()
assert "700 samples" in raises(MemoryError, lambda: d(700))
assert st() == before
print(sum(x.usable for x in keep), st()["gen"])
`), "12 1\n");
});

test("near the bound: a released dataset's memory is there for a slightly larger one, or for one after a small one", () => {
  // (the largest of each fits a new process under the same bound)
  for (const [bound, f, ns] of [[23000000, 1000, "(1, 5000, 5050)"], [6500000, 500, "(2000, 2020)"], [12000000, 50, "(40000, 1, 40000)"]] as const)
    assert.equal(alone(`
_skltree._test_bound(${bound})
for n in ${ns}: d(n, ${f}).release()
print(st()["gen"])
`), "1\n", `${bound}`);
});

test("random datasets made and released near a bound: the live ones stay, and what fits a new process fits", () => {
  // (some of what was refused or just fitted is tried again in a new process, which makes the live ones and then it)
  const got = JSON.parse(alone(`
import json, random
def make(n, f, o, m):
    return skltree.dataset(np.ones((n, f), dtype=np.float32), np.ones((n, o)), np.zeros(f, dtype=bool) if m else None)
def size(n, f, o, m): return 8 * ((n * f + 1) // 2 + n * o + ((f + 7) // 8 if m else 0))
d(1).release()
start = st()["mem"] - 65536
again, counts = [], [0, 0]
for seed in range(6):
    g = random.Random(seed)
    # (never below what the instance has already; those given up before are charged)
    bound = start + (9 * seed + g.randrange(6, 15)) * 65536
    _skltree._test_bound(bound + st()["debt"])
    live = []
    for step in range(400):
        if live and g.random() < 0.4:
            live.pop(g.randrange(len(live)))[1].release()
        elif g.random() < 0.01:
            while live: live.pop()[1].release()
        else:
            new = (g.randrange(1, g.choice((50, 800, 6000))), g.randrange(1, 60), g.randrange(1, 4), g.random() < 0.5)
            these = [a for a, _ in live] + [new]
            pages = -(-sum(size(*a) + 24 for a in these) // 65536)
            fits = start + pages * 65536 <= bound
            before = st()
            try:
                live.append((new, make(*new)))
                got = True
            except MemoryError:
                got = False
                after = st()
                assert after == before, (before, after)
            assert got == fits, (seed, step, bound, these)
            counts[got] += 1
            if abs(start + pages * 65536 - bound - 32768) < 65536 and len(again) < 2 * seed + 2:
                again.append((bound, these, got))
        s = st()
        assert all(x.usable for _, x in live)
        assert (s["n"], s["live"]) == (len(live), sum(size(*a) for a, _ in live)), (seed, step, s)
        assert s["mem"] <= bound, (seed, step, s)
    while live: live.pop()[1].release()
assert min(counts) > 100, counts
print(json.dumps(again))
`));
  assert.ok(got.length >= 8, `${got.length}`);
  for (const [bound, all, fits] of got)
    assert.equal(alone(`
_skltree._test_bound(${bound})
ok = True
try:
    keep = [skltree.dataset(np.ones((n, f), dtype=np.float32), np.ones((n, o)), np.zeros(f, dtype=bool) if m else None) for n, f, o, m in ${JSON.stringify(all).replace(/true/g, "True").replace(/false/g, "False")}]
except MemoryError:
    ok = False
print(ok)
`), fits ? "True\n" : "False\n");
});

// (the copy's polls, counted from the module's copyIn: a Stop requested at a chosen one; `pending` leaves it
// unconsumed, so that the next poll of Stop, the module's own scan, sees it instead)
function armCopyPoll(at: number, pending: boolean): () => void {
  const poll = O.pollInterrupt;
  let n = 0;
  O.pollInterrupt = () => {
    const caller = String(new Error().stack).split("\n")[2] ?? "";
    const mine = caller.includes("skltree.js") && caller.includes("copyIn");
    if (mine) n++;
    if (mine && !pending && n === at) requestCtrlC();
    const r = poll();
    if (mine && pending && n === at) requestCtrlC();
    return r;
  };
  return () => (O.pollInterrupt = poll);
}

test("Stop between the copy's chunks: a KeyboardInterrupt, the open dataset gone, the instance kept", () => {
  // (X: 80000 elements, 20 chunks; Stop at the 5th)
  const restore = armCopyPoll(5, false);
  try {
    run(`
X = np.zeros((20000, 4), dtype=np.float32)
y = np.zeros((20000, 1))
s = st()
raises(KeyboardInterrupt, lambda: skltree.dataset(X, y))
t = st()
assert t["gen"] == s["gen"] and t["n"] == s["n"], (s, t)
`);
  } finally {
    restore();
  }
  run(`
d = skltree.dataset(np.zeros((20000, 4), dtype=np.float32), np.zeros((20000, 1)))
assert d.usable
d.release()
`);
});

test("Stop inside the module's own scan: the instance retired (its datasets stale, its memory charged), the next dataset fresh", () => {
  // (keep: X and y one chunk each, 2 polls; then X: 400000 elements, 98 chunks, and y: 50000, 13 chunks: Stop
  // requested after the copy's last poll, the 113th, and left for the seal scan)
  const restore = armCopyPoll(2 + 98 + 13, true);
  try {
    run(`
keep = skltree.dataset(np.ones((10, 2), dtype=np.float32), np.ones((10, 1)))
s = st()
raises(KeyboardInterrupt, lambda: skltree.dataset(np.zeros((50000, 8), dtype=np.float32), np.zeros((50000, 1))))
t = st()
assert t["mem"] == 0 and t["n"] == 0, t
assert t["debt"] >= s["mem"] and t["retired"] >= 1, (s, t)
# the earlier dataset is stale: not usable, and releasing it is silently nothing
assert not keep.usable
keep.release()
fresh = skltree.dataset(np.ones((10, 2), dtype=np.float32), np.ones((10, 1)))
assert fresh.usable and st()["gen"] > s["gen"]
fresh.release()
`);
  } finally {
    restore();
  }
});

test("addresses at or above 2 GiB: the module's signed i32 results are read unsigned (views and the refusal)", () => {
  const S = require(DIST + "/src/runtime/skltree.js");
  // (2**31 + 64 as wasm32 returns it to JS: an i32, so negative)
  const ADDR = 2 ** 31 + 64, SIGNED = ADDR | 0;
  assert.equal(SIGNED, -2147483584);
  assert.equal(S.at(SIGNED), 2147483712);
  // (a memory just past 2 GiB: an ArrayBuffer the system commits only where it is written)
  const buffer = new ArrayBuffer(2 ** 31 + 4096);
  new Uint32Array(buffer, ADDR, 1)[0] = 7;
  const stub = {
    memory: { buffer },
    skt_dataset_x: () => SIGNED,
    skt_dataset_y: () => SIGNED + 64,
    skt_dataset_mask: () => SIGNED + 256,
    skt_last_refusal: () => SIGNED,
  };
  const v = S.datasetViews(stub, 1, 2, 3, 1, true);
  assert.equal(v.x.byteOffset, 2147483712);
  assert.equal(v.y.byteOffset, 2147483712 + 64);
  assert.equal(v.mask.byteOffset, 2147483712 + 256);
  assert.deepEqual([v.x.length, v.y.length, v.mask.length], [6, 2, 3]);
  // the refused pages are read where the module put them, not lost to a RangeError
  assert.equal(S.refusedPages(stub), 7);
  // (the signed offset itself is what threw before the fix)
  assert.throws(() => new Float32Array(buffer, SIGNED, 6), RangeError);
});
