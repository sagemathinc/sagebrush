import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const CLI = join(__dirname, "../src/cli.js"), HERE = join(__dirname, "../../test");
const run = (...args: string[]) => execFileSync(process.execPath, [CLI, ...args], { encoding: "utf8", cwd: HERE });

test("patterns, ranges, slices and the iterators of lists and tuples pickle and copy as in CPython", () => {
  assert.equal(run("pickle_objects.py"), readFileSync(join(HERE, "pickle_objects.out"), "utf8"));
});

// (before, pickle.dumps wrote the name of the class and nothing else, which no pickle.loads could read)
test("what can't be made again is refused when it is pickled, not when it is read", () => {
  assert.deepEqual(run("-c", [
    "import copy, pickle, re, numpy as np",
    "for make in (lambda: re.match('a', 'a'), lambda: np.arange(3).flat):",
    "    for p in range(6):",
    "        try: print('written', pickle.dumps(make(), p))",
    "        except TypeError as e: p > 1 and print(e)",
    "try: copy.copy(np.arange(3).flat)",
    "except TypeError as e: print(e)",
  ].join("\n")).trim().split("\n"), [...Array(4).fill("cannot pickle 're.Match' object"), ...Array(5).fill("cannot pickle 'numpy.flatiter' object")]);
});

test("a distribution of scipy.stats with its parameters fixed comes back", () => {
  assert.equal(run("-c", [
    "import copy, pickle",
    "from scipy import stats",
    "for d in (stats.norm(1, 2), stats.gamma(2.5, scale=3), stats.binom(10, 0.25), stats.expon(loc=1)):",
    "    for e in [copy.copy(d), copy.deepcopy(d)] + [pickle.loads(pickle.dumps(d, p)) for p in range(6)]:",
    "        assert (e.mean(), e.std(), e.cdf(3), e.ppf(0.75), e.args, e.kwds, e.support()) == (d.mean(), d.std(), d.cdf(3), d.ppf(0.75), d.args, d.kwds, d.support())",
    "    print(type(e).__name__, e.args, e.kwds)",
  ].join("\n")), "rv_frozen (1, 2) {}\nrv_frozen (2.5,) {'scale': 3}\nrv_frozen (10, 0.25) {}\nrv_frozen () {'loc': 1}\n");
});
