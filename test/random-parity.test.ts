import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The random module (lib/random.py, CPython's over src/runtime/modules.ts's _random.Random) against CPython 3.14.10:
// every public function's results, errors and the generator's state after each call, subclasses, pickles, and 6000
// drawn calls. test/random_parity_cases.py's .out is CPython 3.14.10's (python3 -I).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/random_parity_cases.py");
const OUT = join(ROOT, "test/random_parity_cases.out");
const run = (code: string): string => execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", timeout: 120_000 });

test("random gives CPython 3.14.10's results, errors and states", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", timeout: 120_000 }).split("\n");
  assert.ok(want.length > 800, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `random_parity_cases.py line ${i + 1} (after a digest differs, -v prints each call)`);
});

test("sample from range(10**12) lists no range, and choices of 10**5 is fast", () => {
  const [sample, choices] = run(`import random, time
r = random.Random(1)
t = time.perf_counter()
for _ in range(200): r.sample(range(10**12), 60)
u = time.perf_counter()
r.choices(range(1000), k=10**5)
print(u - t, time.perf_counter() - u)`).trim().split(" ").map(Number);
  assert.ok(sample < 5, `200 samples took ${sample} s`);
  assert.ok(choices < 2, `choices took ${choices} s`);
});

// (Sagebrush's own: src/notebook-session.ts sets builtins.__pyjs_seed__ for each cell of a reactive notebook)
test("in a cell with a seed, the module starts from it and unseeded generators draw from its stream; a seeded one doesn't", () => {
  assert.equal(run(`import builtins
S = 2**200 + 12345
builtins.__pyjs_seed__ = (S, [1, 2], [0])
import random
R = random.Random
class Own(R):
    pass
stream = lambda i: R((S << 32) + i).random()
print(random.random() == R(S).random(), builtins.__pyjs_seed__[2])
print(R().random() == stream(1), R(None).random() == stream(2), Own().random() == stream(3))
random.seed()
print(random.random() == stream(4), R(7).random() == 0.32383276483316237, builtins.__pyjs_seed__[2])
a, b = random.SystemRandom(), random.SystemRandom()
print(a.random() != b.random(), builtins.__pyjs_seed__[2])
builtins.__pyjs_seed__ = None
print(R().random() != R().random())`), "True [0]\nTrue True True\nTrue True [4]\nTrue [4]\nTrue\n");
});

test("os.urandom refuses a bad size in CPython's words, before anything is drawn", () => {
  assert.equal(run(`import os
for n in (0, True, -1, 1.5, "2", None, 2**70):
    try: print(len(os.urandom(n)))
    except Exception as e: print(type(e).__name__, e)`), `0
1
ValueError negative argument not allowed
TypeError 'float' object cannot be interpreted as an integer
TypeError 'str' object cannot be interpreted as an integer
TypeError 'NoneType' object cannot be interpreted as an integer
OverflowError Python int too large to convert to C ssize_t
`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("random_parity_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});
