import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// primes_above's text is an expression of numbers: each power, decimal
// exponent and operation's result is admitted against a quarter of the
// memory figure before it is made, so factors that each fit can't build a
// product past it; and the refusal names a large number by its size (str()
// of one past 4300 digits is a ValueError in Python).  The figure patched
// down to 1 MiB: the limit is 262144 bytes.

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

test("number field text: each operation admitted, large numbers named by size", () => {
  const r = run(
    "import _capacity, _sage_nf_more as m\n" +
    "H = 1 << 20\n" +
    "old = _capacity.heap_figure\n" +
    "_capacity.heap_figure = lambda: H\n" +
    "K = NumberField(x^2 - 2, 'a')\n" +
    "def refusal(f):\n" +
    "    try:\n" +
    "        f()\n" +
    "        print('admitted')\n" +
    "    except MemoryError as e:\n" +
    "        print(type(e).__name__, e.allowance_for, e.limit_bytes == H // 4, str(e).replace(chr(10), ' ')[:200])\n" +
    "print(len(K.primes_above('2^1000*3^1000')))\n" +
    "refusal(lambda: K.primes_above('2^1000000*2^1000000*2^1000000*2^1000000'))\n" +
    "refusal(lambda: K.primes_above('1e600000*1e600000*1e600000'))\n" +
    "refusal(lambda: K.primes_above('(2^20000)^200'))\n" +
    "refusal(lambda: m.ideal_power_admit(10**5000, 10**6))\n" +
    "_capacity.heap_figure = old\n");
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines[0], "2");
  for (const l of lines.slice(1)) assert.match(l, /^SagebrushMemoryError one (number|ideal) True /, r.stdout);
  assert.match(lines[1], /The result of a 2000001-bit number \* a 1000001-bit number/);
  assert.match(lines[3], /The power a 20001-bit number\^200/);
  assert.match(lines[4], /The ideal \(a 16610-bit number\)\^1000000/);
});
