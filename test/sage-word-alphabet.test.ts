import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// The alphabet of finite words (#3859): Word(...).parent().alphabet() lists
// the alphabet's letters in their given order, as Sage 10.10 does
// (list(Word('ba', alphabet=['b', 'a']).parent().alphabet()) is ['b', 'a']).
// Words over any letters have the set of all Python objects as alphabet,
// which has no list: iterating it is refused, never an endless loop.

const CLI = __dirname + "/../src/cli.js";
// (each child's wall-clock bound, scaled by SAGEBRUSH_TIME_SCALE as in test/ffmat-heap.test.ts)
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);
const sage = (src: string) => {
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim().split("\n");
};

test("Word(...).parent().alphabet(): its letters in order, membership, cardinality", () => {
  const out = sage(`
W = Word('ba', alphabet=['b', 'a']).parent()
A = W.alphabet()
print(list(A), A, W, 'a' in A, 'c' in A, A.cardinality(), len(A))
print(Word('ba', alphabet='ba')[1:].parent().alphabet(), Word('aab', alphabet='aba').parent().alphabet().list())
B = Word([1], alphabet=3).parent().alphabet()
print(list(B), B, B.list()[0] / 2, 3 in B, 4 in B, 0 in B, B.cardinality())
C = Word([2], alphabet=10^18).parent().alphabet()
print(C.cardinality(), 10^18 in C, 10^18 + 1 in C)
print(list(Word([], alphabet=[]).parent().alphabet()), Word([], alphabet=0).parent().alphabet().cardinality())
print(A == Word('a', alphabet='ba').parent().alphabet(), A == Word('a', alphabet='ab').parent().alphabet())
D = Word('ab').parent().alphabet()
print(D, D.cardinality(), 'x' in D)
try:
    list(D)
except TypeError as e:
    print("TypeError", e)
`);
  assert.deepEqual(out, [
    "['b', 'a'] {'b', 'a'} Finite words over {'b', 'a'} True False 2 2",
    "{'b', 'a'} ['a', 'b']",
    "[1, 2, 3] {1, 2, 3} 1/2 True False False 3",
    "1000000000000000000 True False",
    "[] 0",
    "True False",
    "Set of Python objects of class 'object' +Infinity True",
    "TypeError the set of all Python objects is not iterable",
  ]);
});
