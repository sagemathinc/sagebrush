import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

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

test("os.urandom of a size past memory is a MemoryError naming it; a large one is made in parts, each random", () => {
  assert.match(run(`import os
try: os.urandom(2**62)
except MemoryError as e: print(e)
n = 2**26 + 40
b = os.urandom(n)
print(len(b) == n, len(set(b[-40:])) > 5, len(set(b[:40])) > 5, len(set(b[2**26 - 40:2**26])) > 5)`), /^urandom\(4611686018427387904\) needs about \d+ MiB, more than this session's \d+ MiB\nTrue True True True\n$/);
});

test("the browser's randomBytes fills more than the 65536 bytes one getRandomValues call may", () => {
  // (a copy named .mts, which node reads as a TypeScript module; the last 40 bytes are drawn, not left 0)
  const dir = mkdtempSync(join(tmpdir(), "sb-random-"));
  try {
    copyFileSync(join(ROOT, "web/shims/crypto.ts"), join(dir, "crypto.mts"));
    const code = `const { randomBytes } = await import(${JSON.stringify(pathToFileURL(join(dir, "crypto.mts")).href)});
for (const n of [0, 5, 65536, 65600, 200000]) { const b = randomBytes(n); console.log(b.length, n < 9 || new Set(b.subarray(-40)).size > 5); }`;
    assert.equal(execFileSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8" }), "0 true\n5 true\n65536 true\n65600 true\n200000 true\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("import random loads neither _collections_abc, itertools, operator nor os; what it takes from them is there when asked", () => {
  assert.equal(run(`import sys
import random
print([m for m in ("_collections_abc", "itertools", "operator", "os", "abc", "warnings", "hashlib") if m in sys.modules])
r = random.Random(5)
print(r.sample(range(22), 4), r.choices("abc", k=2), r.randrange(9), "_collections_abc" in sys.modules)
try: r.sample({1, 2}, 1)
except TypeError as e: print(e)
from random import _urandom
import os, itertools, collections.abc
print(_urandom is os.urandom, random._Sequence is collections.abc.Sequence, random._accumulate is itertools.accumulate, random._repeat is itertools.repeat)
try: random.nothing
except AttributeError as e: print(e)`), `[]
[19, 8, 11, 20] ['c', 'a'] 7 False
Population must be a sequence.  For dicts or sets, use sorted(d).
True True True True
module 'random' has no attribute 'nothing'
`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("random_parity_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});
