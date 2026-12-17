import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// match(), duplicated() and unique() with incomparables (lib/_rill/vecops.py _incomparable_keys).
// One NA or NaN value among the incomparables is exact (rill-tests/fuzz/test_2.R#fuzz-14678-match-complex-na-one-incomparable).
// With two of them R 4.5.3's exclusion depends on their order and on the table: match(NaN, c(NA, NaN),
// incomparables = c(NA, NaN)) is 2 but with c(NaN, NA) is NA, and complex(real = NA, imaginary = 1) against
// c(NaN, NA) is 2 one way and NA the other. Rill refuses those rather than give either answer.

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

test("incomparables holding more than one NA or NaN value are refused, in either order", { timeout: 300000 }, () => {
  const forms = [
    "match(NA_complex_, c(NaN, NA_complex_), incomparables = c(NaN, NA))",
    "match(NA_complex_, c(NaN, NA_complex_), incomparables = c(NA, NaN))",
    "match(NA_complex_, c(NaN, NA_complex_), incomparables = c(NaN, NA_complex_))",
    "match(complex(real = NA, imaginary = 1), c(NaN, complex(real = NA, imaginary = 1)), incomparables = c(NaN, NA))",
    "match(complex(real = NA, imaginary = 1), c(NaN, complex(real = NA, imaginary = 1)), incomparables = c(NA, NaN))",
    "match(NaN, c(NA, NaN), incomparables = c(NA, NaN))",
    "match(NaN, c(NA, NaN), incomparables = c(NaN, NA))",
    "match(1i, 1i, incomparables = c(complex(real = NaN, imaginary = 0), complex(real = 0, imaginary = NaN)))",
    "duplicated(c(NA, NaN, NA, NaN), incomparables = c(NA, NaN))",
    "unique(c(NA_complex_, NaN), incomparables = c(NaN, NA))",
  ];
  for (const [i, [out, err, status]] of run(forms.map((f) => "print(" + f + ")\n")).entries()) {
    assert.equal(out, "", forms[i]);
    assert.equal(status, 1, forms[i]);
    assert.match(err, /incomparables with more than one NA or NaN value/, forms[i]);
  }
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
