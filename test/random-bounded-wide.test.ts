import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// numpy.random's bounded integers (RandomState.randint, Generator.integers; src/runtime/numpy_random.ts "bounded")
// with bounds past 2**53: the range and the offset exact, so the draws and the stream after them are NumPy's. Each
// expected line is NumPy 2.5.1's for the same program (a black-box run), except the refusal below: an int64 array
// here is doubles, so an array whose range holds a value a double doesn't is refused before any draw (#6426): the draws
// after it are a fresh generator's (NumPy's for that seed).
const CLI = join(__dirname, "..", "src", "cli.js");
const run = (code: string): string => execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8" });

test("randint and integers past 2**53: NumPy's values and the stream after them (#6426)", () => {
  const out = run(`
import numpy as np
g = np.random.RandomState(3)
print([g.randint(2**53, 2**53 + 2) - 2**53 for _ in range(6)], g.randint(0, 50, 4).tolist())
g = np.random.RandomState(3)
print(g.randint(2**53 - 2, 2**53 + 1, 6).tolist(), g.randint(0, 50, 4).tolist())
print(np.random.RandomState(3).randint(2**53, 2**53 + 1, 3).tolist(), np.random.RandomState(3).randint(2**60, 2**60 + 1, 3).tolist())
print(np.random.RandomState(3).randint(2**53, 2**53 + 5, 0).tolist(), np.random.RandomState(3).randint(-2**53 - 1, -2**53 + 1))
r = np.random.RandomState(5)
print(r.randint(0, 2**62), r.randint(-2**63, 2**63 - 1), r.randint(0, 10))
q = np.random.default_rng(7)
print(q.integers(2**62, 2**62 + 3), q.integers(0, 2**62), q.integers(-2**63, 2**63 - 1, endpoint=True), q.integers(0, 10))
q = np.random.default_rng(7)
print([int(q.integers(2**53, 2**53 + 2)) - 2**53 for _ in range(6)], q.integers(0, 50, 4).tolist())
r = np.random.RandomState(11); a = r.randint(2**53 - 9, 2**53 + 1, 300)
print(int(a.min()) - 2**53, int(a.max()) - 2**53, [int(x) - 2**53 for x in a[:8]], r.randint(0, 50, 3).tolist())
q = np.random.default_rng(11); a = q.integers(-2**53, -2**53 + 3, 300, endpoint=True)
print(int(a.min()) + 2**53, int(a.max()) + 2**53, [int(x) + 2**53 for x in a[:8]], q.integers(0, 50, 3).tolist())
`);
  assert.equal(out, [
    "[0, 0, 1, 1, 0, 0] [0, 21, 19, 10]",
    "[9007199254740992, 9007199254740990, 9007199254740991, 9007199254740990, 9007199254740990, 9007199254740990] [21, 19, 10, 43]",
    "[9007199254740992, 9007199254740992, 9007199254740992] [1152921504606846976, 1152921504606846976, 1152921504606846976]",
    "[] -9007199254740993",
    "4095051218741643470 6838803925648402109 6",
    "4611686018427387906 4137668341471484581 5085503372737050978 6",
    "[1, 1, 1, 1, 1, 1] [41, 11, 2, 15]",
    "-9 0 [0, -9, -8, -2, -8, -2, -7, -1] [49, 44, 26]",
    "0 3 [0, 0, 3, 1, 2, 2, 2, 0] [0, 6, 1]",
    "",
  ].join("\n"));
});

test("an array draw whose range holds an int64 a double doesn't: refused before a draw, never rounded (#6426)", () => {
  const out = run(`
import numpy as np
for f in (lambda g: g.randint(2**53, 2**53 + 2, 6), lambda g: g.randint(-2**53 - 2, 0, 2), lambda g: g.randint(2**53 + 1, 2**53 + 2, 2)):
    g = np.random.RandomState(3)
    try:
        f(g)
    except NotImplementedError as e:
        print("refused:", e, g.randint(0, 50, 4).tolist())
q = np.random.default_rng(7)
try:
    q.integers(0, 2**62, 3)
except NotImplementedError as e:
    print("refused:", e, q.integers(0, 50, 4).tolist())
`);
  const r = "refused: int64 values beyond 2**53 are not supported yet";
  assert.equal(out, `${r} [42, 24, 3, 8]\n${r} [42, 24, 3, 8]\n${r} [42, 24, 3, 8]\n${r} [47, 31, 34, 44]\n`);
});
