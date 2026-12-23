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
  assert.equal(run("d = {float('nan'): 1, float('nan'): 2}\nprint(len(d), d.get(float('nan')))"), "1 2");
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
});

test("a memoryview never pins a bytearray's size: held views and with blocks alike; an abandoned generator's block too; a view shrunk under is refused", () => {
  assert.equal(run("b = bytearray(b'ab')\nv = memoryview(b)\ndel b[::2]\nprint(bytes(b))"), "b'b'");
  assert.equal(run("b = bytearray(b'ab')\nwith memoryview(b) as m:\n    del b[::2]\nprint(bytes(b))"), "b'b'");
  assert.equal(run("b = bytearray(b'ab')\ndef values():\n    with memoryview(b):\n        yield 1\nnext(values())\nb.append(33)\nprint(bytes(b))"), "b'ab!'");
  // (a view its bytearray shrank under: every use refused, never read or written past the end; growth keeps it usable)
  assert.equal(run("b = bytearray(b'abcdef')\nm = memoryview(b)\ndel b[2:]\nout = []\nfor f in (lambda: len(m), lambda: m[5], lambda: m[0], lambda: m.__setitem__(3, 65), lambda: m[1:2], lambda: m.tobytes()):\n    try: out.append(f())\n    except BufferError: out.append('BufferError')\nprint(out, bytes(b))"), "['BufferError', 'BufferError', 'BufferError', 'BufferError', 'BufferError', 'BufferError'] b'ab'");
  assert.equal(run("b = bytearray(b'abcdef')\nwith memoryview(b) as m:\n    del b[2:]\n    try: m[5]\n    except BufferError: print('BufferError')\nb = bytearray(b'ab')\nm = memoryview(b)\nb.extend(b'cd')\nprint(len(m), m[1], bytes(m))"), "BufferError\n2 98 b'ab'");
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

test("autoscale(False) keeps the view the data give at that moment (Matplotlib 3.11.1 keeps the view last resolved, #7354)", () => {
  const mpl = (body: string) => run("import matplotlib.pyplot as plt\nr = lambda t: tuple(round(float(v), 6) for v in t)\n" + body);
  // (the issue's rows: a shared x axis, its other Axes' limits set with emit=False in between)
  // (Matplotlib 3.11.1 prints (-0.25, 5.25) (1.0, 2.0))
  assert.equal(mpl("_, (a, b) = plt.subplots(2, sharex=True)\nb.plot([0, 5], [0, 5])\nb.get_xlim()\na.set_xlim(1, 2, emit=False)\nb.plot([1, 10], [1, 5])\nb.autoscale(False, axis='x')\nprint(r(b.get_xlim()), r(a.get_xlim()))"), "(-0.5, 10.5) (1.0, 2.0)");
  // (no read since the data came: Matplotlib keeps the view never resolved)
  // (Matplotlib 3.11.1 prints (0.0, 1.0) (0.0, 1.0))
  assert.equal(mpl("a = plt.subplots()[1]\na.plot([0, 5], [0, 5])\na.autoscale(False)\na.plot([1, 10], [1, 20])\nprint(r(a.get_xlim()), r(a.get_ylim()))"), "(-0.25, 5.25) (-0.25, 5.25)");
  // (Matplotlib 3.11.1 prints (0.0, 1.0) (-1.0, 21.0))
  assert.equal(mpl("a = plt.subplots()[1]\na.plot([0, 5], [0, 5])\na.autoscale(False, axis='x')\na.plot([1, 10], [1, 20])\nprint(r(a.get_xlim()), r(a.get_ylim()))"), "(-0.25, 5.25) (-1.0, 21.0)");
  // (a view set (auto=True) or expanded by ticks, then read)
  // (Matplotlib 3.11.1 prints (2.0, 4.0))
  assert.equal(mpl("a = plt.subplots()[1]\na.set_xlim(2, 4, auto=True)\na.get_xlim()\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(0.55, 10.45)");
  // (Matplotlib 3.11.1 prints (-2.0, 2.0))
  assert.equal(mpl("a = plt.subplots()[1]\na.set_xticks([-2, 2])\na.get_xlim()\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(0.55, 10.45)");
  // (tight margins pending when the view was read)
  // (Matplotlib 3.11.1 prints (-0.25, 5.25))
  assert.equal(mpl("a = plt.subplots()[1]\na.plot([0, 5], [0, 5])\na.get_xlim()\na.autoscale(tight=True)\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(0.0, 10.0)");
  // (an image's view read)
  // (Matplotlib 3.11.1 prints (-0.5, 1.5))
  assert.equal(mpl("a = plt.subplots()[1]\na.plot([0, 5], [0, 5])\na.imshow([[1, 2], [3, 4]])\na.get_xlim()\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(-0.5, 10.525)");
  // (both Axes sharing x turned off, the second one's data pending)
  // (Matplotlib 3.11.1 prints (-0.25, 5.25) (-0.25, 5.25))
  assert.equal(mpl("_, (a, b) = plt.subplots(2, sharex=True)\na.plot([0, 5], [0, 5])\na.get_xlim()\nb.plot([1, 10], [1, 10])\na.autoscale(False, 'x')\nb.autoscale(False, 'x')\nprint(r(a.get_xlim()), r(b.get_xlim()))"), "(-0.5, 10.5) (-0.5, 10.5)");
  // (an inverted axis made logarithmic, then read)
  // (Matplotlib 3.11.1 prints (1.0, 0.0))
  assert.equal(mpl("a = plt.subplots()[1]\na.invert_xaxis()\na.set_xscale('log')\na.get_xlim()\na.plot([1, 10], [1, 10])\na.autoscale(False)\nprint(r(a.get_xlim()))"), "(11.220185, 0.891251)");
});

test("ode's dop853 calls f once per stage (SciPy 1.18.1 reads an uninitialised flag and calls it again from the second run on)", () => {
  const prog = (name: string) => `from scipy.integrate import ode\nout = []\nfor k in range(3):\n    calls = [0]\n    def f(t, y):\n        calls[0] += 1\n        if t == .5: y[0] += 1\n        return [0.]\n    q = ode(f).set_integrator('${name}', first_step=.25, max_step=.25).set_initial_value([1.])\n    out.append((q.integrate(.5).tolist(), calls[0], q.integrate(1.).tolist()))\nprint(out[0], out[0] == out[1] == out[2])`;
  // (the deviation: SciPy 1.18.1 prints ([2.0], 25, [4.0]) False)
  assert.equal(run(prog("dop853")), "([2.0], 25, [3.0]) True");
  // (as SciPy's)
  assert.equal(run(prog("dopri5")), "([2.0], 13, [3.0]) True");
});
