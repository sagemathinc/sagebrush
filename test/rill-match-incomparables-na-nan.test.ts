import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// match(), duplicated() and unique() with incomparables (lib/_rill/vecops.py _incomparable_keys).
// One incomparable is exact (rill-tests/fuzz/test_2.R#fuzz-14678-match-complex-na-one-incomparable). With two or more,
// match()'s exclusion of an x value that is one of them depends on their order and on the hash table in R 4.5.3:
// match(2, c(3, 2), incomparables = c(3, 2)) is 2, and match(NaN, c(NA, NaN), incomparables = c(NA, NaN)) is 2 but
// with c(NaN, NA) is NA. Rill refuses those rather than give either answer (rill-tests/KNOWN.json, r-inexact).

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

test("match() of a value among two or more incomparables is refused, in either order", { timeout: 300000 }, () => {
  const forms = [
    "match(NA_complex_, c(NaN, NA_complex_), incomparables = c(NaN, NA))",
    "match(NA_complex_, c(NaN, NA_complex_), incomparables = c(NA, NaN))",
    "match(NA_complex_, c(NaN, NA_complex_), incomparables = c(NaN, NA_complex_))",
    "match(complex(real = NA, imaginary = 1), c(NaN, complex(real = NA, imaginary = 1)), incomparables = c(NaN, NA))",
    "match(complex(real = NA, imaginary = 1), c(NaN, complex(real = NA, imaginary = 1)), incomparables = c(NA, NaN))",
    "match(NaN, c(NA, NaN), incomparables = c(NA, NaN))",
    "match(NaN, c(NA, NaN), incomparables = c(NaN, NA))",
    "match(c(1, NA), c(NA, 1), incomparables = c(NaN, NA))",
    "match(2, c(NA, NaN, 2), incomparables = c(NA, NaN, 2))",
    "match(2, c(NA, NaN, 2), incomparables = c(2, NA, NaN))",
    "match(c(2, 1), c(NA, NaN, 2, 1), nomatch = 0L, incomparables = c(NA, NaN, 2))",
    "match(0i, c(NA_complex_, NaN, 0i), incomparables = c(NA, NaN, 0))",
    "match(2, c(3, 2), incomparables = c(3, 2))",
    "match(c(1, 2, 3), c(3, 2, 1), incomparables = c(2, 3))",
  ];
  for (const [i, [out, err, status]] of run(forms.map((f) => "print(" + f + ")\n")).entries()) {
    assert.equal(out, "", forms[i]);
    assert.equal(status, 1, forms[i]);
    assert.match(err, /match\(\) of a value among two or more incomparables/, forms[i]);
  }
});

// (match() of values that aren't among the incomparables, a single incomparable, and duplicated() and unique()
// whatever their values, run: there R excludes every incomparable, in any order (a sweep of 8,000 cases); the recorded rows are rill-tests/vec/test_4.R#incomparables-na-and-nan)
test("several NA or NaN incomparables run elsewhere: duplicated(), unique(), match() of other values", { timeout: 300000 }, () => {
  const res = run([
    "print(duplicated(c(1, 1, NA, NA, NaN, NaN), incomparables = c(NA, NaN)))\n",
    "print(match(c(1, 2), c(2, 1), incomparables = c(NA, NaN)))\n",
    "print(match(1i, 1i, incomparables = c(complex(real = NaN, imaginary = 0), complex(real = 0, imaginary = NaN))))\n",
    "print(match(c(1, 3, 4), c(3, NaN, NA, 1, 2), incomparables = c(NaN, NA, 2)))\n",
    "print(match(1, 1:2, incomparables = 1))\n",
  ]);
  // (R 4.5.3)
  assert.deepEqual(res.map((r) => r[0]), ["[1] FALSE  TRUE FALSE FALSE FALSE FALSE\n", "[1] 2 1\n", "[1] 1\n", "[1]  4  1 NA\n", "[1] NA\n"]);
  for (const r of res) assert.equal(r[2], 0);
});

test("one NA or NaN incomparable, or none, still runs", { timeout: 300000 }, () => {
  const res = run([
    "print(match(NA_complex_, c(NaN, NA_complex_), incomparables = NA))\n",
    "print(match(NA_complex_, c(NaN, NA_complex_), incomparables = NaN))\n",
    "print(match(c(NA, NaN, 1), c(1, NaN, NA), incomparables = NaN))\n",
    "print(match(NaN, c(NA, NaN), incomparables = c(NA, 1)))\n",
  ]);
  // (R 4.5.3)
  assert.deepEqual(res.map((r) => r[0]), ["[1] NA\n", "[1] 2\n", "[1]  3 NA  1\n", "[1] 2\n"]);
  for (const r of res) assert.equal(r[2], 0);
});
