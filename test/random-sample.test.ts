import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// random.sample draws the numbers CPython 3.14's does, for a population on either side of the size where it changes
// from a shrinking copy to positions. test/random_sample_cases.py's .out is CPython 3.14.10's (python3 -I).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/random_sample_cases.py");
const OUT = join(ROOT, "test/random_sample_cases.out");

test("random.sample gives CPython 3.14.10's samples and leaves its generator state, small and large populations", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 200, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `random_sample_cases.py line ${i + 1}`);
});

// (NumPy 2.5.1's scalars on CPython 3.14.10: float64 is a float, the others neither int nor float, so _random.Random
// seeds by their hash and random.Random refuses them)
test("a NumPy scalar seeds _random.Random by its hash, and random.Random refuses all but float64", () => {
  const code = `import _random, random, numpy as np
for v in (np.int64(-5), np.int64(5), np.uint64(2**63+5), np.int8(-1), np.bool_(True), np.bool_(False), np.float32(1.5), np.float64(-2.5)):
    try: public = random.Random(v).random()
    except TypeError as e: public = str(e)[:29]
    r = _random.Random(0)
    r.seed(v)
    print(type(v).__name__, _random.Random(v).random(), r.random(), public)`;
  const no = "The only supported seed types";
  assert.equal(execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8" }), `int64 0.02309888160478102 0.02309888160478102 ${no}
int64 0.6229016948897019 0.6229016948897019 ${no}
uint64 0.46300735781502145 0.46300735781502145 ${no}
int8 0.13119521545503066 0.13119521545503066 ${no}
bool 0.13436424411240122 0.13436424411240122 ${no}
bool 0.8444218515250481 0.8444218515250481 ${no}
float32 0.551763726942059 0.551763726942059 ${no}
float64 0.4779490710306722 0.4779490710306722 0.4779490710306722
`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("random_sample_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});
