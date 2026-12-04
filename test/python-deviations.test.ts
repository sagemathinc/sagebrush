import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The documented deviations from CPython (design/python-deviations.md), pinned: a change to any of these lines is a
// change to that list.
const run = (src: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }).trim();

// (once a deviation, "Every NaN is one object", reversed by the ruling of Dec 1, 2026: each NaN has its own
// identity, as CPython 3.14.10's; these lines are CPython's output, pinned so the deviation can't return)
test("NaNs as CPython's: a shared NaN is itself, NaNs computed apart are distinct objects", () => {
  assert.equal(run("import math\nx = float('nan')\nprint([x] == [x], math.nan in [math.nan], x in {x}, sorted([(x, 1), (x, 0)]), float.from_number(x) is x, round(x, 1) is x)"), "True True True [(nan, 0), (nan, 1)] True False");
  assert.equal(run("x, y = float('nan'), float('nan')\nprint(x is y, [x] == [y], len({x, y}), hash(x) == hash(x), hash(x) != 0)"), "False False 2 True True");
  // (audit B1032 item 6: a namespace's and a dict's NaN values computed apart)
  assert.equal(run("import types\nN = types.SimpleNamespace\nprint(N(x=float('nan')) == N(x=float('nan')), {'x': float('nan')} == {'x': float('nan')})"), "False False");
});

test("a lone surrogate is never joined into a pair: NotImplementedError; lone surrogates alone are CPython's", () => {
  assert.equal(run("try:\n    chr(0xd800) + chr(0xdc00)\nexcept NotImplementedError:\n    print('refused')"), "refused");
  assert.equal(run("try:\n    print((chr(0xd800) + chr(0xdc00)) == chr(0x10000))\nexcept NotImplementedError:\n    print('refused')"), "refused");
  assert.equal(run("print(len(chr(0xd800)), repr(chr(0xdc00)), ''.join([chr(0xd800), 'a']) == chr(0xd800) + 'a')"), "1 '\\udc00' True");
});

test("a list changed and changed back while it sorts: no error (CPython's is a ValueError); a change left is CPython's", () => {
  assert.equal(run("a = [2, 1]\na.sort(key=lambda x: (a.append(0), a.pop(), x)[2])\nprint(a)"), "[1, 2]");
  assert.equal(run("a = [2, 1]\ntry:\n    a.sort(key=lambda x: (a.append(0), x)[1])\nexcept ValueError:\n    print('ValueError', a)"), "ValueError [1, 2]");
});

test("a class lives as long as its bases: a deleted subclass stays in its base's __subclasses__ after a collection", () => {
  assert.equal(run("import gc, weakref\nclass T: pass\nclass S(T): pass\nr = weakref.ref(S)\ndel S\ngc.collect()\nprint(len(T.__subclasses__()), r() is None)"), "1 False");
});

test("no default limit on int and str conversions: 0, and 4301 digits convert both ways; a set limit is CPython's", () => {
  assert.equal(run("import sys\nprint(sys.get_int_max_str_digits(), sys.flags.int_max_str_digits, sys.int_info.default_max_str_digits, len(str(10**4300)), int('1' * 4301) % 7)"), `0 0 0 4301 ${(BigInt("1".repeat(4301)) % 7n).toString()}`);
});
