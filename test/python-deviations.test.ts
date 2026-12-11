import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The documented deviations from CPython (design/python-deviations.md), pinned: a change to any of these lines is a
// change to that list.
const run = (src: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }).trim();

test("every NaN is one object: the shared NaN as CPython's, NaNs computed apart equal inside containers", () => {
  // (as CPython's: one NaN object)
  assert.equal(run("import math\nx = float('nan')\nprint([x] == [x], math.nan in [math.nan], x in {x}, sorted([(x, 1), (x, 0)]))"), "True True True [(nan, 0), (nan, 1)]");
  // (the deviation: NaNs computed apart)
  assert.equal(run("x, y = float('nan'), float('nan')\nprint(x is y, [x] == [y], len({x, y}), hash(x))"), "True True 1 0");
});

test("a lone surrogate is never joined into a pair: NotImplementedError; lone surrogates alone are CPython's", () => {
  assert.equal(run("try:\n    chr(0xd800) + chr(0xdc00)\nexcept NotImplementedError:\n    print('refused')"), "refused");
  assert.equal(run("try:\n    print((chr(0xd800) + chr(0xdc00)) == chr(0x10000))\nexcept NotImplementedError:\n    print('refused')"), "refused");
  assert.equal(run("print(len(chr(0xd800)), repr(chr(0xdc00)), ''.join([chr(0xd800), 'a']) == chr(0xd800) + 'a')"), "1 '\\udc00' True");
  assert.equal(run("import re\ntry:\n    re.sub('.', '\\\\g<0>' + chr(0xdc00), chr(0xd800))\nexcept NotImplementedError:\n    print('refused')"), "refused");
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

// (with TZ=right/UTC, a leap-second zone: the UTC conversion stays POSIX, where CPython's counts the leap seconds; the
// aware conversion reads no local zone, so the row is the same on any host)
test("time is POSIX time, also under a leap-second zone: TZ=right/UTC leaves UTC conversions unshifted", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", "from datetime import datetime, timezone\nprint(datetime.fromtimestamp(1730615400.25, timezone.utc))"], { encoding: "utf8", env: { ...process.env, TZ: "right/UTC" } }).trim();
  assert.equal(out, "2024-11-03 06:30:00.250000+00:00");
});

test("a str subclass's re template with its own __getitem__ and a backslash: NotImplementedError; without a backslash, a literal", () => {
  assert.equal(run("import re\nclass T(str):\n    def __getitem__(self, i): return 'Y'\ntry:\n    re.sub('a', T(r'\\g<0>'), 'a')\nexcept NotImplementedError:\n    print('refused', re.sub('a', T('lit'), 'a'))"), "refused lit");
  assert.equal(run("import re\nclass F(str):\n    def __getitem__(self, i): return str.__getitem__(self, i)\ntry:\n    re.sub('a', F(r'<\\g<0>>'), 'a')\nexcept NotImplementedError:\n    print('refused')"), "refused");
});
