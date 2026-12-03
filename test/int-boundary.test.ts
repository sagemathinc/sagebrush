import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Sage mode's int/Integer boundary (lib/_int_boundary.py): a result's ints become Integers where Sage gives
// Integers, and the converted copy of a long list is admitted before it is built (a MemoryError in words, not
// V8's out of memory).
const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("a converted list is admitted before it is built; within the allowance its ints are Integers", () => {
  const out = cli("--sage", "-c", `
import _sage_ffmat as fm
P = prime_range(10^5)
print(len(P), type(P[0]).__name__, type(prime_range.__wrapped__(10^5)[0]).__name__)
real = fm._heap_limit
fm._heap_limit = lambda: 4 * 100000
try:
    prime_range(10^5)
    print("built")
except MemoryError as e:
    print("MemoryError", str(e).replace(chr(10), " "))
print(len(prime_range(100)))
fm._heap_limit = real
print(len(prime_range(10^5)))
`);
  const [first, refused, small, again] = out.trim().split("\n");
  assert.equal(first, "9592 Integer int");
  assert.match(refused, /^MemoryError .*Integers of a list of 9592 entries/);
  // (under 4096 entries the copy is not checked)
  assert.equal(small, "25");
  assert.equal(again, "9592");
});

test("a result with no ints is returned as it is, list or dict", () => {
  const out = cli("--sage", "-c", `
import _int_boundary as B
l = [QQ(1)/2, 'a']; d = {'a': QQ(1)/2}
print(B._convert(l, frozenset()) is l, B._convert(d, frozenset()) is d, B._convert({'a': int(1)}, frozenset()))
`);
  assert.equal(out.trim(), "True True {'a': 1}");
});
