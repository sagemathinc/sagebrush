import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The documented deviations from CPython (design/python-deviations.md), pinned: a change to any of these lines is a
// change to that list.
const run = (src: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }).trim();

test("parsed NaNs have distinct identities, unboxed arithmetic NaNs still share one", () => {
  // (as CPython's: one NaN object)
  assert.equal(run("import math\nx = float('nan')\nprint([x] == [x], math.nan in [math.nan], x in {x}, sorted([(x, 1), (x, 0)]))"), "True True True [(nan, 0), (nan, 1)]");
  // (separate conversions, still with a zero hash)
  assert.equal(run("x, y = float('nan'), float('nan')\nprint(x is y, [x] == [y], len({x, y}), hash(x))"), "False False 2 0");
  assert.equal(run("d = {float('nan'): 1, float('nan'): 2}\nprint(len(d), d.get(float('nan')))"), "2 None");
  assert.equal(run("x, y = float(b'nan'), float('-nan')\nprint(len({x, x, y}), y in {x})"), "2 False");
  assert.equal(run("x = float('inf')\nprint((x-x) is (x-x))"), "True");
});

test("NaN keys preserve identity through copies, set operations and equal-hash probes (CPython 3.14)", () => {
  assert.equal(run(`
x, y = float('nan'), float('nan')
print(len({x, x}), len({x, y}), x in {x}, y in {x})
print(len({x: 1, x: 2}), len({x: 1, y: 2}), {x: 1, x: 2}[x], y in {x: 1})
d = {x: 1, y: 2}.copy()
print(d.popitem()[0] is y, next(iter(d)) is x, d.pop(x), len(d))
print(({x, y} - {x}) == {y}, ({x, y} & {y}) == {y}, len({x} | {y}))
class Alias:
    def __hash__(self):
        return hash(x)
    def __eq__(self, other):
        return other is x
print(Alias() in {x}, x in {Alias()}, {x: 1}.get(Alias()), Alias() in {x}.copy())
class F(float): pass
a, b = F(x), F(x)
print(a is b, a in {x}, b in {a}, len({x, a, b}))
`), `1 2 True False
1 2 2 False
True True 1 0
True True 2
True True 1 True
False False False 3`);
});

test("100,000 parsed NaNs as set and dict keys", () => {
  const src = `
xs = [float("nan") for _ in range(100000)]
s = set(xs)
d = dict.fromkeys(xs)
print(len(s), len(d), xs[-1] in s, xs[-1] in d, float("nan") in s, float("nan") in d)
`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src],
    { encoding: "utf8", timeout: 2000, killSignal: "SIGKILL" });
  assert.equal(out.trim(), "100000 100000 True True False False");
});

test("NaN identity through float conversion and rounding (CPython 3.14)", () => {
  assert.equal(run(`
import math
x = float('nan')
class F(float):
    pass
class A:
    def __float__(self):
        return x
for y in (float(x), float.from_number(x), float(A()), float.from_number(A()), round(x, 1), float(F(x)), float.from_number(F(x))):
    print(x is y, x in [y], len({x, y}), {x: 42}.get(y))
print(round(x, 1) is round(x, 1), float.from_number(math.nan) is math.nan)
`), `True True 1 42
True True 1 42
True True 1 42
False False 2 None
False False 2 None
False False 2 None
False False 2 None
False True`);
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

test("a dict changed in place while it is iterated: Sagebrush's order, a RuntimeError at most; a size change as CPython's", () => {
  assert.equal(run("d = dict.fromkeys(range(5))\nit = iter(d)\nnext(it)\ndel d[0]\nd[5] = 0\ntry:\n    print(list(it))\nexcept RuntimeError as e:\n    print('RuntimeError', e)"), "RuntimeError dictionary keys changed during iteration");
  assert.equal(run("d = {0: 0}\ni = reversed(d.items())\nd.popitem()\nd[1] = 1\nprint(list(i))"), "[]");
  assert.equal(run("d = {1: 1}\ntry:\n    for k in d:\n        d[k + 1] = 0\nexcept RuntimeError as e:\n    print(e)"), "dictionary changed size during iteration");
});

test("attribute names that look like integers come first in an instance dict", () => {
  assert.equal(run("class C: pass\nc = C()\nv = vars(c)\nv['2'] = 2\nv['1'] = 1\nv['b'] = 3\nprint(list(v), v.popitem())"), "['1', '2', 'b'] ('b', 3)");
});

test("assigning __dict__ shares the dict, or refuses one it cannot share; never a copy", () => {
  assert.equal(run("class C: pass\nc = C()\nd = {'x': 1}\nc.__dict__ = d\nd['y'] = 2\nc.z = 3\nprint(vars(c) is d, c.y, d['z'])"), "True 2 3");
  assert.equal(run("class C: pass\nclass D(dict): pass\nc = C()\nc.keep = 1\nout = []\nfor v in (D(x=1), {1: 2}):\n    try:\n        c.__dict__ = v\n    except NotImplementedError:\n        out.append('refused')\nprint(out, c.keep)"), "['refused', 'refused'] 1");
  assert.equal(run("class C: pass\nc = C()\nd = {}\nc.__dict__ = d\ntry:\n    d[1] = 'one'\nexcept TypeError:\n    print('TypeError')"), "TypeError");
});

test("a variable named __classdict__ inside an inlined comprehension in a class body: the user's binding", () => {
  assert.equal(run("__classdict__ = {'x': 2}\nclass C:\n    x = 1\n    print([(lambda: __classdict__['x'])() for i in (0,)])"), "[2]");
  assert.equal(run("__classdict__ = 1\ndef f():\n    __classdict__ = 2\n    class C:\n        print([__classdict__ for i in (0,)])\nf()"), "[2]");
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
  assert.equal(run("import re\nclass T(str):\n    def __getitem__(self, i): return 'Y'\ntry:\n    re.match('a', 'a').expand(T('lit'))\nexcept NotImplementedError:\n    print('refused')"), "refused");
});

test("struct.iter_unpack holds a bytearray as a memoryview does: a re-size meanwhile is accepted, and one that takes its items away refused at the next", () => {
  assert.equal(run("import struct\nb = bytearray(b'ab')\nit = struct.iter_unpack('B', b)\nb.append(33)\nprint(list(it), bytes(b))"), "[(97,), (98,)] b'ab!'");
  assert.equal(run("import struct\nb = bytearray(b'abcd')\nit = struct.iter_unpack('B', b)\nprint(next(it))\ndel b[1:]\ntry: print(next(it))\nexcept BufferError: print('BufferError')"), "(97,)\nBufferError");
});
test("a memoryview never pins a bytearray's size: held views and with blocks alike; an abandoned generator's block too; a view shrunk under is refused", () => {
  assert.equal(run("b = bytearray(b'ab')\nv = memoryview(b)\ndel b[::2]\nprint(bytes(b))"), "b'b'");
  assert.equal(run("b = bytearray(b'ab')\nwith memoryview(b) as m:\n    del b[::2]\nprint(bytes(b))"), "b'b'");
  assert.equal(run("b = bytearray(b'ab')\ndef values():\n    with memoryview(b):\n        yield 1\nnext(values())\nb.append(33)\nprint(bytes(b))"), "b'ab!'");
  // (a view its bytearray shrank under: every use refused, never read or written past the end; growth keeps it usable)
  assert.equal(run("b = bytearray(b'abcdef')\nm = memoryview(b)\ndel b[2:]\nout = []\nfor f in (lambda: len(m), lambda: m[5], lambda: m[0], lambda: m.__setitem__(3, 65), lambda: m[1:2], lambda: m.tobytes()):\n    try: out.append(f())\n    except BufferError: out.append('BufferError')\nprint(out, bytes(b))"), "['BufferError', 'BufferError', 'BufferError', 'BufferError', 'BufferError', 'BufferError'] b'ab'");
  assert.equal(run("b = bytearray(b'abcdef')\nwith memoryview(b) as m:\n    del b[2:]\n    try: m[5]\n    except BufferError: print('BufferError')\nb = bytearray(b'ab')\nm = memoryview(b)\nb.extend(b'cd')\nprint(len(m), m[1], bytes(m))"), "BufferError\n2 98 b'ab'");
});

test("bytes.partition gives back the separator itself, an object with its own __buffer__ too", () => {
  assert.equal(run("class S:\n    def __buffer__(self, flags): return memoryview(b'ab')\ns = S()\nfor r in (b'xaby'.partition(s), b'xaby'.rpartition(s)):\n    print(r[0], r[1] is s, r[2])"), "b'x' True b'y'\nb'x' True b'y'");
});

test("a NumPy array never pins its buffer's size: a finished operation leaves it free; an array it shrank under is refused", () => {
  const np = (body: string) => run("import array, numpy as np\n" + body);
  // (as NumPy: the temporary arrays are gone)
  assert.equal(np("b = bytearray(b'abc')\nr = []\nfor i in range(3):\n    r.append(int(np.frombuffer(b, 'u1').sum() + np.asarray(b).sum()))\n    b += b'x'\nprint(r, bytes(b))"), "[588, 828, 1068] b'abcxxx'");
  assert.equal(np("c = array.array('d', [1, 2])\nr = np.sum(c), np.mean(c), np.array(c).max()\nc.append(3)\ndel c[:1]\nprint([float(x) for x in r], list(c))"), "[3.0, 1.5, 2.0] [2.0, 3.0]");
  // (NumPy refuses each re-size: the array is alive)
  assert.equal(np("b = bytearray(b'ab')\na = np.frombuffer(b, 'u1')\nb.append(33)\nb[0] = 7\na[1] = 8\nprint(a.tolist(), b.hex())"), "[7, 8] 070821");
  const use = "out = []\nfor f in (lambda: a.sum(), lambda: a[0], lambda: a + 1, lambda: a.__setitem__(0, 5), lambda: a.tolist(), lambda: a[:1].sum(), lambda: a.tobytes()):\n    try: out.append(f())\n    except BufferError: out.append('BufferError')\nprint(set(out), ";
  assert.equal(np("b = bytearray(b'abcd')\na = np.frombuffer(b, 'u1')\ndel b[1:]\n" + use + "bytes(b))"), "{'BufferError'} b'a'");
  assert.equal(np("c = array.array('q', [1, 2, 3])\na = np.asarray(c)\nc.pop(0)\n" + use + "list(c))"), "{'BufferError'} [2, 3]");
});

test("NumPy: an assignment between overlapping 1-D arrays of different item sizes reads its source first", () => {
  const body = (copy: string) => `import numpy as np\nb = bytearray([5, 6, 7, 8] + [0] * 12)\nnp.ndarray(4, '<i4', b)[:] = np.ndarray(4, 'u1', b)${copy}\nprint(b.hex())`;
  for (const copy of ["", ".copy()"]) assert.equal(run(body(copy)), "05000000060000000700000008000000");
});

test("NumPy: byte-swapped complex lexsort keys are ordered as argsort and native keys are; a write at the cursor of an empty array is refused", () => {
  assert.equal(run("import numpy as np\nfor t in ('<c8', '>c8', '<c16', '>c16'):\n    a = np.array([0, 2j, 2, 1+1j], t)\n    print(np.lexsort((a,)).tolist(), np.argsort(a).tolist())"), Array(4).fill("[0, 1, 3, 2] [0, 1, 3, 2]").join("\n"));
  assert.equal(run("import numpy as np, warnings\nwarnings.simplefilter('ignore')\na = np.zeros(0)\ntry: a.flat[True] = 1\nexcept IndexError as e: print(e)"), "index 0 is out of bounds for size 0");
});

test("drawing an infinite hist bar adds no 'invalid value encountered in dot' warning (Matplotlib 3.11.1 adds one); as steps, Matplotlib's", () => {
  const prog = (kw: string) => `import warnings\nimport matplotlib.pyplot as plt\nwith warnings.catch_warnings(record=True) as w:\n    warnings.simplefilter('always')\n    plt.hist([0., 1.], bins=[0, 4e-309, 1], density=True${kw})\nprint([str(c.message) for c in w])`;
  // (the deviation: Matplotlib 3.11.1 prints ['overflow encountered in divide', 'invalid value encountered in dot'])
  assert.equal(run(prog("")), "['overflow encountered in divide']");
  // (Matplotlib 3.11.1 prints ['overflow encountered in divide', 'invalid value encountered in dot', 'invalid value encountered in dot'])
  assert.equal(run(prog(", cumulative=True")), "['overflow encountered in divide']");
  // (as Matplotlib's)
  assert.equal(run(prog(", histtype='step'")), "['overflow encountered in divide']");
});

test("autoscale(False) keeps the view last resolved, as Matplotlib 3.11.1 (#7354)", () => {
  const mpl = (body: string) => run("import matplotlib.pyplot as plt\nr = lambda t: tuple(round(float(v), 6) for v in t)\n" + body);
  // (the issue's rows: a shared x axis, its other Axes' limits set with emit=False in between)
  assert.equal(mpl("_, (a, b) = plt.subplots(2, sharex=True)\nb.plot([0, 5], [0, 5])\nb.get_xlim()\na.set_xlim(1, 2, emit=False)\nb.plot([1, 10], [1, 5])\nb.autoscale(False, axis='x')\nprint(r(b.get_xlim()), r(a.get_xlim()))"), "(-0.25, 5.25) (1.0, 2.0)");
  // (no read since the data came: Matplotlib keeps the view never resolved)
  assert.equal(mpl("a = plt.subplots()[1]\na.plot([0, 5], [0, 5])\na.autoscale(False)\na.plot([1, 10], [1, 20])\nprint(r(a.get_xlim()), r(a.get_ylim()))"), "(0.0, 1.0) (0.0, 1.0)");
  assert.equal(mpl("a = plt.subplots()[1]\na.plot([0, 5], [0, 5])\na.autoscale(False, axis='x')\na.plot([1, 10], [1, 20])\nprint(r(a.get_xlim()), r(a.get_ylim()))"), "(0.0, 1.0) (-1.0, 21.0)");
  // (a view set (auto=True) or expanded by ticks, then read)
  assert.equal(mpl("a = plt.subplots()[1]\na.set_xlim(2, 4, auto=True)\na.get_xlim()\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(2.0, 4.0)");
  assert.equal(mpl("a = plt.subplots()[1]\na.set_xticks([-2, 2])\na.get_xlim()\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(-2.0, 2.0)");
  // (tight margins pending when the view was read)
  assert.equal(mpl("a = plt.subplots()[1]\na.plot([0, 5], [0, 5])\na.get_xlim()\na.autoscale(tight=True)\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(-0.25, 5.25)");
  // (an image's view read)
  assert.equal(mpl("a = plt.subplots()[1]\na.plot([0, 5], [0, 5])\na.imshow([[1, 2], [3, 4]])\na.get_xlim()\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(-0.5, 1.5)");
  // (both Axes sharing x turned off, the second one's data pending)
  assert.equal(mpl("_, (a, b) = plt.subplots(2, sharex=True)\na.plot([0, 5], [0, 5])\na.get_xlim()\nb.plot([1, 10], [1, 10])\na.autoscale(False, 'x')\nb.autoscale(False, 'x')\nprint(r(a.get_xlim()), r(b.get_xlim()))"), "(-0.25, 5.25) (-0.25, 5.25)");
  // (an inverted axis made logarithmic, then read)
  assert.equal(mpl("a = plt.subplots()[1]\na.invert_xaxis()\na.set_xscale('log')\na.get_xlim()\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(1.0, 0.0)");
});

test("scipy.linalg.lu of an integer matrix in Fortran order: P L U is the matrix (SciPy 1.18.1's is not)", () => {
  // (SciPy 1.18.1 prints 56.0: its product is [[20, 3], [63, 32.95]])
  assert.equal(run("import numpy as np\nfrom scipy.linalg import lu\nA = np.asfortranarray([[20, 3], [7, 25]])\np, l, u = lu(A)\nprint(abs(p @ l @ u - A).max().round(9))"), "0.0");
});

test("np.log1p of a small complex number keeps its digits", () => {
  // (NumPy 2.5.1: 0.0, 1.5000001239980566e-10, 4.5099998051649104e-08; the power series gives the values here)
  const [a, b, c] = run("import numpy as np\nfor z in (1e-20+0j, 1e-10+1e-5j, 1e-10-3e-4j): print(np.log1p(z).real)").split("\n").map(Number);
  assert.equal(a, 1e-20);
  assert.ok(Math.abs(b / 1.499999999825e-10 - 1) < 1e-15 && Math.abs(c / 4.5099997965995114e-8 - 1) < 1e-15);
});

test("np.log1p, np.expm1 and np.exp2 of large complex numbers: the functions' values", () => {
  // (NumPy 2.5.1: inf, inf; inf+nanj twice; -0.378836-0.925464j. The values here: the definitions in 120 digits)
  const v = run("import numpy as np\nz = [np.log1p(np.array([1.3e308+1.3e308j])), np.log1p(np.complex64(3e38+3e38j)), np.exp2(np.complex64(2.0**69*1j)), np.exp2(np.array([2.0**69*1j, 2.0**100*1j]))]\nfor w in z:\n  for c in np.ravel(w).tolist(): print(c.real, c.imag)").split(/\s+/).map(Number);
  const want = [709.8051464969135, 0.7853981633974483, 88.9434194, 0.78539816, -0.37676269673098, -0.9263098133734736, -0.37676269673098, -0.9263098133734736, -0.5552362092376004, 0.8316927028364861];
  want.forEach((w, i) => assert.ok(Math.abs(v[i] / w - 1) < (i > 1 && i < 6 ? 1e-6 : 1e-14), `${i}: ${v[i]}`));
  assert.equal(run("import numpy as np\nprint(np.expm1(np.complex64(90)), np.expm1(np.array([800+0j])))"), "(inf+0j) [inf+0.j]");
});

test("np.einsum of a matrix in three dimensions, and in a dtype of the other byte order", () => {
  // (NumPy 2.5.1: [[1, 4], [9, 16]] and -939524096)
  assert.equal(run("import numpy as np\nm = np.matrix([[1, 2], [3, 4]])\nprint(np.einsum('ij,jk->ijk', m, m, optimize=True).tolist())\nprint(np.einsum('i->', np.array([100, 100], np.int8), dtype='>i4'))"), "[[[1, 2], [6, 8]], [[3, 6], [12, 16]]]\n200");
});

test("NumPy functions that give a wrong value for a numpy.matrix: the ndarray's value", () => {
  const of = (e: string) => run(`import numpy as np\nm = np.matrix([[1, 2], [3, 4]])\nprint(np.asarray(${e}).tolist())`);
  assert.equal(of("np.median(m)"), "2.5"); // (NumPy 2.5.1: [[1.0, 2.0, 3.0, 4.0]])
  for (const e of ["np.nanmedian(m)", "np.percentile(m, 50)", "np.quantile(m, 0.5)"]) assert.equal(of(e), "2.5"); // (NumPy 2.5.1: as median's)
  assert.equal(of("np.linalg.vector_norm(m).round(9)"), "5.477225575"); // (NumPy 2.5.1: [1.0, 2.0, 3.0, 4.0])
  assert.equal(of("np.vdot(m, m)"), "30"); // (NumPy 2.5.1: [[1]])
  assert.equal(of("np.roll(m, 1)"), "[[4, 1], [2, 3]]"); // (NumPy 2.5.1: [[1, 2], [3, 4]])
  assert.equal(of("np.ediff1d(m)"), "[[1, 1, 1]]"); // (NumPy 2.5.1: [])
  assert.equal(of("np.apply_along_axis(sum, 0, m)"), "[[4, 6]]"); // (NumPy 2.5.1: [[1, 2], [3, 4]])
  assert.equal(of("np.append(m, m)"), "[[1, 2, 3, 4, 1, 2, 3, 4]]"); // (NumPy 2.5.1: ValueError)
  assert.equal(of("np.concatenate([m, m], axis=None)"), "[[1, 2, 3, 4, 1, 2, 3, 4]]"); // (NumPy 2.5.1: ValueError)
});

test("scipy.linalg.ordqz and qz where SciPy 1.18.1 underflows or its iteration cycles", () => {
  const code = [
    "import warnings, numpy as np",
    "from scipy.linalg import ordqz, qz",
    "warnings.simplefilter('error')",
    "print(ordqz([[1e-200, 2e-200], [0, -3e-200]], 1e200*np.eye(2), sort='lhp')[2].real)",
    "print(ordqz(np.diag([1., 2.]), np.diag([1e-309, 2.]), sort='iuc', output='complex')[3].real.min() == 1e-309)",
    "print(ordqz(np.diag([1., -1e-309]), np.diag([1e160, 1e-309]))[3].tolist())",
    "alpha, beta = ordqz([[1e308, -1e308], [1e308, 1e308]], 1e308*np.eye(2))[2:4]",
    "print(np.round(alpha / beta, 14).tolist())",
    "a = np.array([[1, 1, 0], [0, 1, 1], [1, 0, 1]])",
    "s, t, q, z = qz(a, np.eye(3))",
    "print(abs(q @ s @ z.T - a).max() < 1e-14, abs(q @ t @ z.T - np.eye(3)).max() < 1e-14)",
  ].join("\n");
  assert.equal(run(code), "[-3.e-200  1.e-200]\nTrue\n[1e-309, 1e+160]\n[(1+1j), (1-1j)]\nTrue True");
});

test("ode's dop853 calls f once per stage (SciPy 1.18.1 reads an uninitialised flag and calls it again from the second run on)", () => {
  const prog = (name: string) => `from scipy.integrate import ode\nout = []\nfor k in range(3):\n    calls = [0]\n    def f(t, y):\n        calls[0] += 1\n        if t == .5: y[0] += 1\n        return [0.]\n    q = ode(f).set_integrator('${name}', first_step=.25, max_step=.25).set_initial_value([1.])\n    out.append((q.integrate(.5).tolist(), calls[0], q.integrate(1.).tolist()))\nprint(out[0], out[0] == out[1] == out[2])`;
  // (the deviation: SciPy 1.18.1 prints ([2.0], 25, [4.0]) False)
  assert.equal(run(prog("dop853")), "([2.0], 25, [3.0]) True");
  // (as SciPy's)
  assert.equal(run(prog("dopri5")), "([2.0], 13, [3.0]) True");
});

test("SciPy: the more accurate value, and input SciPy 1.18.1 refuses", () => {
  const out = run([
    "import numpy as np, scipy.special as s, scipy.spatial.distance as d",
    "from scipy.spatial import KDTree",
    "print(float(s.jv(.5, 22.)))",
    "print(float(s.jv(80.5, 0.01)))",
    "print(float(s.roots_gegenbauer(3, 175)[1][0]))",
    "print(float(s.roots_gegenbauer(20, -.5 + 2e-14)[1][1]))",
    "print(float(s.roots_legendre(1000)[1][0]))",
    "from math import exp, inf",
    "from scipy.integrate import quad",
    "print(quad(lambda x: exp(-x), 1, inf, weight='cos', wvar=0)[0])",
    "print(quad(exp, -inf, -1, weight='cos', wvar=0)[0])",
    "print(quad(lambda x: 1j, 1, 0, complex_func=True)[0], quad(lambda x: 1, 1, 0)[0])",
    "print(d.pdist([[0]*6, [1]*6], d.hamming).tolist())",
    "print(d.cdist([[0, 1]], [[1, 1]], d.hamming, w=[1, 1]).tolist())",
    "print(KDTree([[0], [1]]).query_ball_point([[0], [1]], [[0, 1]]).tolist())",
  ].join("\n")).split("\n");
  // [Sagebrush, SciPy 1.18.1, the exact value of the double arguments: gp, mpmath]
  const near: [number, number, number][] = [
    [-0.0015056923282148614, -0.0015056923282148668, -0.00150569232821486151],
    [9.094633182301688e-306, 0, 9.0946331823016881193e-306],
    [0.022441663715153954, 0.022441663715148524, 0.02244166371515393306],
    [0.8451917739472992, 0.4225958869737275, 0.8451917739472993],
    [7.413338416432072e-06, 7.413338282814252e-06, 7.413338416432072e-06],
    [0.3678794411714423, 1.0000000000000002, 0.36787944117144232160],
    [0.3678794411714423, 1.0000000000000002, 0.36787944117144232160],
  ];
  near.forEach(([ours, scipy, exact], i) => {
    assert.equal(Number(out[i]), ours);
    assert.ok(Math.abs(ours - exact) < Math.abs(scipy - exact));
  });
  assert.equal(out[7], "(-0-1j) -1.0"); // SciPy: 1j -1.0
  assert.equal(out[8], "[1.0]"); // SciPy: [0.9999999999999999]
  assert.equal(out[9], "[[0.5]]"); // SciPy: AttributeError
  assert.equal(out[10], "[[0], [0, 1]]"); // SciPy: ValueError
});

test("ast.unparse of a sum of 500 names (CPython 3.14 raises RecursionError at its default limit)", () => {
  assert.equal(run("import ast\nprint(len(ast.unparse(ast.parse('+'.join(['a']*500)))))"), "1997"); // 500 + 499*3
});

test("NumPy: the nearer complex product and power", () => {
  const out = run("import numpy as np\nprint(float((np.complex64(2)**np.complex64(3+4j)).imag))\na = np.array([0.1+0.1j])\nprint((a*a)[0].real)").split("\n");
  const [ours, numpy, exact] = [2.885492801666259765625, 2.88549256324768066, 2.8854927255134473]; // exact: gp, 2^(3+4*I)
  assert.equal(Number(out[0]), ours);
  assert.ok(Math.abs(ours - exact) < Math.abs(numpy - exact));
  assert.equal(out[1], "0.0"); // NumPy: -8.326672684688674e-19
  // (the same in the imaginary part, by any route; products that don't cancel exactly are NumPy's)
  assert.equal(run("import numpy as np\na = np.array([0.1+0.3j, 0.5+0.7j])\nb = a.conj()\nprint((a*b).imag.tolist(), np.multiply(b, a).imag.tolist(), (a.flat*b).imag.tolist())\nprint((a*np.array([1.1+0.2j, 0.3-0.9j])).tolist())"),
    "[0.0, 0.0] [0.0, 0.0] [0.0, 0.0]\n[(0.05000000000000002+0.35000000000000003j), (0.78-0.24000000000000002j)]");
});

// (pandas is an optional package: from the repository's own copy)
const PANDAS = `import sys\nsys.path.insert(0, ${JSON.stringify(__dirname + "/../../optional/pandas/py")})\nimport numpy as np, pandas as pd\n`;

test("NumPy and pandas: more values nearer to the exact one", () => {
  const out = run(PANDAS + [
    "z, w = np.complex64(3+4j)**1.5, np.complex64(1j)**100",
    "print(float(z.real)); print(float(z.imag)); print(float(w.imag)); print(float(w.real))",
    "print(float(np.prod(np.array([[1.2+1.5j, 1+0.8j], [1, 1]], np.complex64).T).real))",
    "d = pd.DataFrame(np.array([[.25, 1.3, .1], [.4, .5, .6], [.7, .8, 1.1]]).T, dtype='float32')",
    "print(float(d.sum(axis=None))); print(float(d.mean(axis=None)))",
    "r = [1e16, 1., 1e16, 0., 1., 1., -1., -1e16, -1e16]",
    "print(pd.DataFrame([r, r]).sum(axis=1).tolist()[0])",
    "print(pd.DataFrame([r, r]).sum(axis=1).tolist()[1])",
    "print(pd.DataFrame({'a': [3.5]}).astype('float32').pow(np.array(-2, dtype='int8'))['a'].tolist()[0])",
  ].join("\n")).split("\n").map(Number);
  // [Sagebrush, NumPy 2.5.1 or pandas 3.1.0, the exact value: rational arithmetic on the float entries]
  assert.equal(out.splice(3, 1)[0], 1); // (the real part of the power, 1 in both)
  const near: [number, number, number][] = [
    [2, 2.000000476837158, 2],
    [11, 11.00000095367431640625, 11],
    [-6.123233765014039e-15, 2.9406276e-6, 0],
    [2.9802322387695312e-8, 0, 2.9802322387695312e-8],
    [5.75, 5.749999523162842, 5.750000007450581],
    [0.6388888955116272, 0.6388888359069824, 0.6388888897167312],
    [2, 0, 2],
    [2, 0, 2],
    [0.08163265138864517, 0.08163265883922577, 4 / 49],
  ];
  assert.deepEqual(out.map(Math.fround), near.map((r) => Math.fround(r[0])));
  for (const [ours, reference, exact] of near) assert.ok(Math.abs(ours - exact) < Math.abs(reference - exact));
});

test("NumPy: a polynomial beside a NumPy integer, and scalars NumPy refuses; Boolean weights of a histogram", () => {
  const out = run([
    "import math, numpy as np",
    "print(repr(np.int64(3) - np.poly1d([1, 2])), repr(3 - np.poly1d([1, 2])))", // NumPy: array([2, 1]) first
    "print(math.trunc(np.float32(1.5)), round(np.bool_(True)))", // NumPy: TypeError each
    "try: np.sqrt(2**64)\nexcept TypeError as e: print(e)", // as NumPy: an array of objects
    "import matplotlib; matplotlib.use('agg'); import matplotlib.pyplot as plt",
    "print(plt.hist([0, 0], bins=1, weights=[True, True])[0].tolist())", // Matplotlib: [1.0]
  ].join("\n"));
  assert.equal(out, "poly1d([-1,  1]) poly1d([-1,  1])\n1 1\nloop of ufunc does not support argument 0 of type int which has no callable sqrt method\n[2.0]");
});

test("NumPy, pandas and Matplotlib: answers the definition decides, or that depend on the reference's CPU", () => {
  const out = run(PANDAS + [
    "print(np.fft.irfft(np.array([7+0j])[:0], n=4).tolist(), np.fft.irfft(np.array([9+0j])[:0], n=4).tolist())",
    "print(np.power(-0.0, 0.5), np.power([-0., -0.], [.5, .5]).tolist(), np.power([-0., -0.], .5).tolist())",
    "print(np.unique([1., 1., 0., -0.]).tolist(), np.intersect1d([1., 1., 0., -0.], ['-0.0']).tolist())",
    "print(np.unpackbits(np.zeros(0, 'uint8'), count=8).tolist())",
    "s = pd.Series([1, 2]); g = s.groupby([0, 1]); s.loc[2] = 3",
    "print(g.sum().tolist(), g.size().tolist(), [x.tolist() for _, x in g])",
    "import matplotlib; matplotlib.use('agg'); import matplotlib.pyplot as plt",
    "ax = plt.figure().add_subplot(projection='3d'); X, Y = np.meshgrid(range(3), range(3))",
    "c = np.zeros((3, 3, 4)); c[..., 0] = np.arange(9).reshape(3, 3)/8; c[..., 3] = 1",
    "p = ax.plot_surface(X, Y, np.zeros((3, 3)), facecolors=c, shade=False); ax.view_init(0, 90); plt.gcf().canvas.draw()",
    "print((p.get_facecolor()[:, 0]*8).tolist())",
  ].join("\n")).split("\n");
  assert.deepEqual(out, [
    "[0.0, 0.0, 0.0, 0.0] [0.0, 0.0, 0.0, 0.0]", // NumPy: 1.75 four times, 2.25 four times
    "0.0 [0.0, 0.0] [-0.0, -0.0]", // NumPy: -0.0 first, then the same
    "[0.0, 1.0] []", // NumPy: [-0.0, 1.0] ['-0.0'] with AVX2, the same as here without
    "[0, 0, 0, 0, 0, 0, 0, 0]", // NumPy: whatever was in the memory
    "[1, 2] [1, 1] [[1], [2]]", // pandas: [1, 5], then the same
    "[1.0, 0.0, 4.0, 3.0]", // Matplotlib: [0, 1, 3, 4] with AVX2 or AVX-512
  ]);
});

test("re: nothing matches when endpos is before pos, in match too", () => {
  const p = 'import re; p = re.compile(""); print(p.match("abc", 3, 1), p.search("abc", 3, 1), p.match("abc", 3, 3))';
  assert.equal(run(p), "None None <re.Match object; span=(3, 3), match=''>"); // CPython 3.14.10: a match at (3, 3), None, the same match
});

test("scipy.sparse: the dense answer where SciPy loses it", () => {
  const out = run([
    "import warnings; warnings.simplefilter('ignore')",
    "import numpy as np, scipy.sparse as s",
    "R, D = s.csr_array, s.dok_array",
    "print(R(np.full((1, 49), 7)).mean(), R(np.full((1, 49), 7)).mean(dtype='int64'))",
    "print([(c([[1, 2], [0, 3]])/2).toarray().tolist() == [[.5, 1], [0, 1.5]] for c in (s.lil_array, D, s.lil_matrix, s.dok_matrix)])",
    "print((R([[3., 4.]])/R([[1+1j, 2j]])).tolist())",
    "print((D([1, 0, 2]) + 1).toarray().tolist())",
    "a, b = R([[np.nan, 1]]), R([[1., 1]])",
    "print((a >= b).toarray().tolist(), (a <= b).toarray().tolist())",
    "x, y = s.dia_array(np.array([[1, 2], [0, 3]], dtype='int8')), s.dia_array(np.array([[.5, 0], [0, .5]]))",
    "print((x + y).toarray().tolist(), (s.dia_array((2, 2)) @ y).toarray().tolist())",
  ].join("\n")).split("\n");
  assert.deepEqual(out, [
    "7.0 7", // SciPy: 6.999999999999999 6
    "[True, True, True, True]", // SciPy: [[0, 1], [0, 1]] each
    "[[(1.5-1.5j), -2j]]", // SciPy: [[1.5, 0.0]]
    "[2, 1, 3]", // SciPy: [1, 1, 1]
    "[[False, True]] [[False, True]]", // SciPy: [[True, True]] twice
    "[[1.5, 2.0], [0.0, 3.5]] [[0.0, 0.0], [0.0, 0.0]]", // SciPy: UFuncTypeError and RuntimeError
  ]);
});

test("SciPy: moments of Booleans, and of narrow truncated normal distributions", () => {
  const out = run([
    "from scipy import stats; import numpy as np",
    "x = [True, False, True, True, False, False, True, False, True, True]; y = [float(v) for v in x]",
    "print(float(stats.skew(x))); print(float(stats.kurtosis(x)))",
    "print([bool(getattr(stats, f)(x) == getattr(stats, f)(y)) for f in ('skew', 'kurtosis', 'skewtest', 'kurtosistest', 'normaltest')])",
    "for a, b in ((-30, -20), (100, np.inf)):",
    "    for v in stats.truncnorm.stats(a, b, moments='sk'): print(float(v))",
    "m = stats.truncnorm.moment",
    "for v in (m(3, 0, 1e-4), m(4, 0, 1e-6), m(3, 1, 1 + 1e-9), m(4, 2, 2.00001), m(4, 1e5, np.inf), m(5, 100, 101, loc=-100), m(51, -20, 30), -m(51, -30, 20), m(151, -39, 45)): print(float(v))",
    "print(float(stats.truncnorm.stats(1, 1 + 1e-15, moments='k')))",
    "from scipy.special import lpmv; print(float(lpmv(0, 30, 1e200) == np.inf)); print(float(lpmv(0, 3, -np.inf) == -np.inf))",
  ].join("\n")).split("\n");
  assert.equal(out.splice(2, 1)[0], "[True, True, True, True, True]");
  // the exact values: (1 - 2p)/sqrt(pq) and (1 - 6pq)/(pq) with p = 0.6, and integrals to 40 digits
  const exact = [-0.2 / Math.sqrt(0.24), -0.44 / 0.24, -1.98541603870586363, 5.88423949707414076, 1.99940068898673495, 5.99520706756855766,
    2.4999999958333336e-13, 1.9999999999996187e-25, 1.0000000015000001, 16.000160000266664, 1.0000000004e20, 1.1976042522152277e-8,
    7.0983198582735555e-23, 7.0983198582735555e-23, 1.0584498964091390e-92, -1.2, 1, 1];
  out.map(Number).forEach((v, i) => assert.ok(Math.abs(v - exact[i]) < 1e-9 * Math.abs(exact[i]), `${i}: ${v}`));
});

test("sin and cos give the float nearest to the exact value, also where glibc and NumPy do not", () => {
  const out = run([
    "import math, numpy as np",
    "from fractions import Fraction",
    "def exact(x, sine):",
    "    X, s, n = Fraction(x), Fraction(0), int(sine)",
    "    t = X if sine else Fraction(1)",
    "    while abs(t) > Fraction(1, 2**140):",
    "        s += t",
    "        t = Fraction(round(-t * X * X / ((n + 1) * (n + 2)) * 2**200), 2**200)",
    "        n += 2",
    "    return float(s)",
    "for f, x in ((np.cos, 1.31), (math.cos, 1.31), (np.sin, -6.501), (math.sin, -6.501), (math.cos, -1.764)):",
    "    print(float(f(x)), float(f(x)) == exact(x, f in (np.sin, math.sin)))",
  ].join("\n")).split("\n");
  assert.deepEqual(out, [ // CPython and NumPy: 0.2578500325326696, -0.21609646799079418, -0.19200394107242125
    "0.25785003253266964 True", "0.25785003253266964 True",
    "-0.2160964679907942 True", "-0.2160964679907942 True", "-0.19200394107242127 True",
  ]);
});

test("NumPy: the last value in C order stays for a repeated index, in any memory order", () => {
  assert.equal(run(`
import numpy as np
i, v = np.array([[0, 1], [1, 2]]), np.array([[1., 2.], [3., 4.]])
for I, V in ((i, v), (np.asfortranarray(i), np.asfortranarray(v)), (i[::-1, ::-1][::-1, ::-1], v)):
    a = np.zeros(4)
    a[I] = V
    b = np.zeros((2, 4))
    b[:, I[:, 0]] = [[5, 6], [7, 8]]
    b[0, I[0]] = 9
    c = np.zeros(4, int)
    c[I.T] = V.T
    print(a.tolist(), b.tolist(), c.tolist())
`), Array(3).fill("[1.0, 3.0, 4.0, 0.0] [[9.0, 9.0, 0.0, 0.0], [7.0, 8.0, 0.0, 0.0]] [1, 2, 4, 0]").join("\n"));
});

test("Matplotlib: an axis shared after bars were drawn keeps their categories; lines alone are placed anew", () => {
  const out = run([
    "import matplotlib; matplotlib.use('agg'); import matplotlib.pyplot as plt",
    "at = lambda l: [float(v) for v in l.get_xdata(orig=False)] if hasattr(l, 'get_xdata') else [float(p.get_x() + p.get_width()/2) for p in l]",
    "def show(f, *ls):",
    "    f.canvas.draw(); print([at(l) for l in ls], *[''.join(t.get_text() for t in x.get_xticklabels()) for x in f.axes])",
    "f, (a, b) = plt.subplots(1, 2); r = a.bar(['A','B'], [1,2]); b.sharex(a); show(f, r, b.bar(['B','C'], [3,4]))",
    "f, (a, b) = plt.subplots(1, 2); r = a.bar(['A','B'], [1,2]); b.sharex(a); show(f, r, b.plot(['C','B'], [3,4])[0])",
    "f, (a, b) = plt.subplots(1, 2, sharex=True); r = b.bar(['A','B'], [1,2]); a.clear(); show(f, r, a.bar(['C','D'], [1,2]))",
    "f, (a, b) = plt.subplots(1, 2); r = a.plot(['A','B'], [1,2])[0]; s = b.plot(['B','C'], [1,2])[0]; b.sharex(a); show(f, r, s)",
    "f, (a, b) = plt.subplots(1, 2); r = a.plot(['A','B'], [1,2])[0]; s = b.bar(['B','C'], [1,2]); b.sharex(a); show(f, r, s)",
  ].join("\n"));
  // (Matplotlib: [0, 1] and [0, 1] each time, the ticks BC, CB, CD, AB, AB)
  assert.equal(out, [
    "[[0.0, 1.0], [1.0, 2.0]] ABC ABC",
    "[[0.0, 1.0], [2.0, 1.0]] ABC ABC",
    "[[0.0, 1.0], [2.0, 3.0]] ABCD ABCD",
    "[[0.0, 1.0], [1.0, 2.0]] ABC ABC",
    "[[2.0, 0.0], [0.0, 1.0]] BCA BCA",
  ].join("\n"));
});

test("Matplotlib: an axis shared after a layout or a draw: automatic limits hold the lines placed anew, limits set by hand stay", () => {
  const out = run([
    "import matplotlib; matplotlib.use('agg'); import matplotlib.pyplot as plt",
    "at = lambda l, c: [float(v) for v in getattr(l, 'get_%sdata' % c)(orig=False)]",
    "def show(tag, c, ls, *axs):",
    "    axs[0].figure.canvas.draw(); print(tag, [at(l, c) for l in ls], *sorted({tuple(round(float(v), 3) for v in getattr(x, 'get_%slim' % c)()) for x in axs}))",
    "for k, before in enumerate((lambda f: None, lambda f: f.tight_layout(), lambda f: f.canvas.draw())):",
    "    f, (a, b) = plt.subplots(1, 2); l, = a.plot(['A','B'], [1,2]); b.bar(['C','D'], [3,4]); before(f); b.sharex(a); show('bar', 'x', [l], a, b)",
    "    f, (a, b) = plt.subplots(1, 2); l, = a.plot(['A','B'], [1,2]); m, = b.plot(['C','D'], [3,4]); before(f); b.sharex(a); show('two', 'x', [l, m], a, b)",
    "    f, (a, b) = plt.subplots(1, 2); l, = a.plot([1,2], ['A','B']); b.barh(['C','D'], [3,4]); before(f); b.sharey(a); show('sharey', 'y', [l], a, b)",
    "    f, ax = plt.subplots(1, 3); ls = [x.plot(list(s), [1,2])[0] for x, s in zip(ax, ('AB', 'CD', 'EA'))]; before(f); ax[1].sharex(ax[0]); before(f); ax[2].sharex(ax[1]); show('three', 'x', ls, *ax)",
    "    f, (a, b) = plt.subplots(1, 2); t = a.twinx(); l, = a.plot(['A','B'], [1,2]); n, = t.plot(['Q','B'], [5,6]); m, = b.plot(['C','D'], [3,4]); before(f); b.sharex(a); show('twinx', 'x', [l, n, m], a, b, t)",
    "    f, (a, b) = plt.subplots(1, 2); l, = a.plot(['A','B'], [1,2]); a.set_xlim(-2, 7); m, = b.plot(['C','D'], [3,4]); before(f); b.sharex(a); show('set', 'x', [l, m], a, b)",
    "    plt.close('all')",
  ].join("\n"));
  const rows = [
    "bar [[2.0, 3.0]] (-0.57, 3.17)",
    "two [[0.0, 1.0], [2.0, 3.0]] (-0.15, 3.15)",
    "sharey [[2.0, 3.0]] (-0.57, 3.17)",
    "three [[0.0, 1.0], [2.0, 3.0], [4.0, 0.0]] (-0.2, 4.2)",
    "twinx [[0.0, 1.0], [2.0, 1.0], [3.0, 4.0]] (-0.2, 4.2)",
    "set [[0.0, 1.0], [2.0, 3.0]] (-2.0, 7.0)",
  ];
  assert.equal(out, [...rows, ...rows, ...rows].join("\n"));
});

test("NumPy: text that is no number, and the converter of a column", () => {
  assert.equal(run(`
import io, numpy as np
def r(f):
    try:
        return f().tolist()
    except ValueError:
        return "ValueError"
def file(b):
    with open("/tmp/deviation-%d.txt" % __import__("os").getpid(), "w+b") as f:
        f.write(b)
        f.seek(0)
        a = r(lambda: np.fromfile(f, sep=","))
    __import__("os").remove(f.name)
    return a
print(r(lambda: np.fromstring("1,2,\\n", sep=",")), file(b"1,2,\\n"), r(lambda: np.fromstring(" ", sep=" ")), r(lambda: np.fromstring("- 1", dtype=int, sep=" ")))
print(r(lambda: np.fromstring("1+2", dtype=complex, sep=" ")), file(b"1e,3"), file(b"infin"))
f = lambda s: 10*float(s)
print(r(lambda: np.loadtxt(["1 2"], usecols=[1, 1], converters={1: f})), r(lambda: np.loadtxt(["1 2"], usecols=-1, converters={1: f})))
print(r(lambda: np.loadtxt(["300"], dtype="u1", converters=np.float32)), r(lambda: np.loadtxt(["-1"], dtype="u1", converters=np.int16)))
b = io.BytesIO()
np.savetxt(b, [1, 2], fmt="%d", encoding="utf-8-sig")
print(b.getvalue())
`), `[1.0, 2.0] [1.0, 2.0] [] ValueError
ValueError ValueError ValueError
[20.0, 20.0] 20.0
ValueError ValueError
b'\\xef\\xbb\\xbf1\\n2\\n'`);
});

test("NumPy: the array of a part of an np.lib.Arrayterator", () => {
  assert.equal(run(`
import numpy as np
a = np.lib.Arrayterator(np.arange(4), 2)[1:3]
print(np.asarray(a), np.array(a), a.__array__(), a.shape, [int(x) for x in a.flat])
`), "[1 2] [1 2] [1 2] (2,) [1, 2]");
});
