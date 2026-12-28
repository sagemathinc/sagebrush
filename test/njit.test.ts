import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// @njit (src/jit/dispatch.ts, behind optional/numba's decorators): the compiled code against the same functions run as plain Python, and the
// cases it hands back to Python (deopts): their results, errors and np.random's state are the plain run's.
// numpy-tests/test_njit.py compares the values with NumPy's own as well.
const CLI = join(__dirname, "..", "src", "cli.js");
const py = (code: string, env: NodeJS.ProcessEnv = {}) => execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", env: { ...process.env, ...env } });

const BOOT = `
import numpy as np, _njit; _njit.always(True)
def njit(*args, **kwargs):
    # (numba's njit as the numba package makes it: the CLI here runs without a package set)
    return _njit.dispatcher(args[0]) if len(args) == 1 and callable(args[0]) and not kwargs else _njit.dispatcher

@njit
def median_sort(x):
    y = x.copy()
    n = len(y)
    for i in range(1, n):
        v = y[i]
        j = i - 1
        while j >= 0 and y[j] > v:
            y[j + 1] = y[j]
            j -= 1
        y[j + 1] = v
    h = n // 2
    if n % 2 == 1:
        return y[h]
    return (y[h - 1] + y[h]) / 2

@njit
def median_np(x):
    return np.median(x)

@njit
def boot(pooled, n1, n2, reps):
    out = np.empty(reps)
    m = len(pooled)
    for i in range(reps):
        a = pooled[np.random.randint(0, m, n1)]
        b = pooled[np.random.randint(0, m, n2)]
        out[i] = np.median(a) - np.median(b)
    return out

@njit
def boot_sort(pooled, n1, n2, reps):
    out = np.empty(reps)
    m = len(pooled)
    for i in range(reps):
        idx = np.random.randint(0, m, n1)
        out[i] = median_sort(pooled[idx]) - median_sort(pooled[np.random.randint(0, m, n2)])
    return out

def boot_py(pooled, n1, n2, reps, med):
    out = np.empty(reps)
    m = len(pooled)
    for i in range(reps):
        a = pooled[np.random.randint(0, m, n1)]
        b = pooled[np.random.randint(0, m, n2)]
        out[i] = med(a) - med(b)
    return out

def run(f, *args):
    np.random.seed(2026)
    r = f(*args)
    st = np.random.get_state()
    return r.tolist(), st[1].tolist(), st[2]

np.random.seed(12345)
pooled = np.concatenate([np.random.normal(10.0, 2.0, 40), np.random.normal(11.0, 2.5, 60)])
print(run(boot, pooled, 40, 60, 500) == run(boot.py_func, pooled, 40, 60, 500))
print(run(boot_sort, pooled, 40, 60, 200) == run(boot_sort.py_func, pooled, 40, 60, 200))
print(run(boot_py, pooled, 40, 60, 200, median_np) == run(boot_py, pooled, 40, 60, 200, median_np.py_func))
print(run(boot_py, pooled, 40, 60, 200, median_sort) == run(boot_py, pooled, 40, 60, 200, median_sort.py_func))
print(run(boot, pooled, 40, 60, 500) == run(boot_py, pooled, 40, 60, 500, median_sort.py_func))
for f in (boot, boot_sort, median_np, median_sort):
    print(f.__name__, _njit.signatures(f), _njit.stats(f)[2])
`;

test("the resampling loop's functions, compiled, give the plain run's values and leave np.random's state the same", () => {
  const out = py(BOOT).trim().split("\n");
  assert.deepEqual(out.slice(0, 5), ["True", "True", "True", "True", "True"]);
  // (each compiled for its signature, and never handed back)
  assert.deepEqual(out.slice(5), [
    "boot [('array(float64, 1d), int, int, int', True, 'array(float64, 1d)')] 0",
    "boot_sort [('array(float64, 1d), int, int, int', True, 'array(float64, 1d)')] 0",
    "median_np [('array(float64, 1d)', True, 'np.float64')] 0",
    "median_sort [('array(float64, 1d)', True, 'np.float64')] 0",
  ]);
});

test("SAGEBRUSH_NJIT=0 runs every call as plain Python, with the same values", () => {
  const code = BOOT + "\nprint(_njit.stats(boot))\n";
  const on = py(code).trim().split("\n"), off = py(code, { SAGEBRUSH_NJIT: "0" }).trim().split("\n");
  assert.deepEqual(off.slice(0, 5), on.slice(0, 5));
  assert.equal(off[off.length - 1], "(0, 2, 0)");
});

const DEOPT = `
import numpy as np, _njit; _njit.always(True)
def njit(*args, **kwargs):
    # (numba's njit as the numba package makes it: the CLI here runs without a package set)
    return _njit.dispatcher(args[0]) if len(args) == 1 and callable(args[0]) and not kwargs else _njit.dispatcher

def show(label, f, *args):
    try:
        r = repr(f(*args))
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    print(label, r, _njit.stats(f))

@njit
def power3(n):
    x = 1
    for i in range(n):
        x = x * 3
    return x
show("small", power3, 20)
show("big", power3, 40)

@njit
def store_draw_fail(a, k):
    a[0] = 99.0
    r = np.random.randint(0, 10)
    return a[k] + r
a = np.zeros(3)
np.random.seed(1)
show("fail", store_draw_fail, a, 5)
print("after", a.tolist(), np.random.randint(0, 1000))
b = np.zeros(3)
np.random.seed(1)
try:
    store_draw_fail.py_func(b, 5)
except IndexError:
    pass
print("plain", b.tolist(), np.random.randint(0, 1000))

@njit
def overflow_late(a, n):
    s = 1
    for i in range(len(a)):
        a[i] = np.random.randint(0, 100)
        s = s * n
    return s
a = np.zeros(4)
np.random.seed(5)
show("late", overflow_late, a, 2**20)
print("after", a.tolist(), np.random.randint(0, 1000))
a = np.zeros(4)
np.random.seed(5)
overflow_late.py_func(a, 2**20)
print("plain", a.tolist(), np.random.randint(0, 1000))

@njit
def bump_then_overflow(a, n):
    for i in range(len(a)):
        a[i] = a[i] + 1.0
    s = 1
    for i in range(n):
        s = s * 3
    return s
for size in (10, 100000):
    a = np.zeros(size)
    show("bump", bump_then_overflow, a, 40)
    print("bumped once", a.min(), a.max())

@njit
def div(a, b):
    return a / b
show("div", div, 1.0, 0.0)
show("idiv", div, 3, 0)

@njit
def boom(x):
    if x > 0:
        raise ValueError("positive")
    return x
show("raise", boom, 1)
show("noraise", boom, -1)

@njit
def first(x):
    return x[0]
show("list", first, [1.5, 2.5])
show("array", first, np.array([1.5, 2.5]))
show("f32", first, np.array([1.5, 2.5], dtype=np.float32))
show("oob", first, np.array([], dtype=float))
print("kw", repr(first(x=np.array([1.5]))), _njit.stats(first))

@njit
def uses_dict(n):
    d = {}
    for i in range(n):
        d[i] = i * i
    return len(d)
show("dict", uses_dict, 4)
print(_njit.signatures(uses_dict))

SCALE = 2.0
@njit
def scaled(x):
    return x * SCALE
show("scale2", scaled, 3.0)
SCALE = 10.0
show("scale10", scaled, 3.0)
SCALE = 7
show("scale-int", scaled, 3.0)

@njit
def med(x):
    return np.median(x)
show("median", med, np.array([1.0, 5.0, 2.0]))
show("median-nan", med, np.array([1.0, np.nan, 2.0]))
np.median = lambda x: "patched"
show("patched", med, np.array([1.0, 5.0, 2.0]))
`;

test("deopts: an int past 2**53, exceptions, stores and draws undone, other types, unsupported code, changed globals", () => {
  const out = py(DEOPT).trim().split("\n");
  assert.deepEqual(out, [
    "small 3486784401 (1, 0, 0)",
    // (3**40 > 2**53: compiled to the Python run's exact int)
    "big 12157665459056928801 (2, 0, 0)",
    // (the store and the draw undone, then the Python run's: its store, its one draw, its IndexError)
    "fail IndexError: index 5 is out of bounds for axis 0 with size 3 (0, 1, 1)",
    "after [99.0, 0.0, 0.0] 235",
    "plain [99.0, 0.0, 0.0] 235",
    // (stores and draws made in a loop before the overflow: each performed once)
    "late 1208925819614629174706176 (1, 0, 0)",
    "after [99.0, 78.0, 61.0, 16.0] 73",
    "plain [99.0, 78.0, 61.0, 16.0] 73",
    // (each element bumped once: log entries retained, logged (10) or copied past the log's bound (100000))
    "bump 12157665459056928801 (1, 0, 0)",
    "bumped once 1.0 1.0",
    "bump 12157665459056928801 (2, 0, 0)",
    "bumped once 1.0 1.0",
    "div ZeroDivisionError: division by zero (0, 1, 1)",
    "idiv ZeroDivisionError: division by zero (0, 2, 2)",
    "raise ValueError: positive (0, 1, 1)",
    "noraise -1 (1, 1, 1)",
    "list 1.5 (0, 1, 0)",
    "array np.float64(1.5) (1, 1, 0)",
    "f32 np.float32(1.5) (2, 1, 0)",
    "oob IndexError: index 0 is out of bounds for axis 0 with size 0 (2, 2, 1)",
    "kw np.float64(1.5) (3, 2, 1)",
    "dict 4 (0, 1, 0)",
    "[('int', False, 'Line 94: dictionaries are not supported\\n    d = {}')]",
    "scale2 6.0 (1, 0, 0)",
    "scale10 30.0 (2, 0, 0)",
    "scale-int 21.0 (3, 0, 0)",
    "median np.float64(2.0) (1, 0, 0)",
    "median-nan np.float64(nan) (1, 1, 1)",
    "patched 'patched' (1, 2, 1)",
  ]);
});

test("Stop: a compiled loop polls the interrupt flag, and the KeyboardInterrupt is not handed back to Python", () => {
  // (the dispatcher made directly, as the numba package's njit makes it)
  const code = [
    "import _njit",
    "def spin(n):",
    "    s = 0",
    "    for i in range(n):",
    "        s = (s + i) % 1000003",
    "    return s",
    "spin = _njit.dispatcher(spin)",
    "spin(10)",
    "try:",
    "    spin(10**15)",
    "except KeyboardInterrupt:",
    "    print('KeyboardInterrupt', _njit.stats(spin))",
  ].join("\n");
  const worker = [
    "const { parentPort, workerData } = require('node:worker_threads');",
    "const c = require(workerData.dist + '/src/compile.js');",
    "parentPort.postMessage({ intr: c.R.INTR.buffer });",
    "let out = '';",
    "const w = process.stdout.write.bind(process.stdout);",
    "c.R.builtins.__pyjs_record_output__ = undefined;",
    "try { c.execModule(workerData.code, '<njit-stop>', '__main__'); } catch (e) { out = 'uncaught ' + c.R.formatException(e).trim().split('\\n').pop(); }",
    "parentPort.postMessage({ done: out || 'finished' });",
  ].join("\n");
  const js = [
    "const { Worker } = require('node:worker_threads');",
    `const w = new Worker(${JSON.stringify(worker)}, { eval: true, workerData: { dist: ${JSON.stringify(join(__dirname, ".."))}, code: ${JSON.stringify(code)} } });`,
    "const timer = setTimeout(() => (console.log('not interrupted'), process.exit(0)), 30000);",
    "w.on('message', (m) => {",
    "  if (m.intr) setTimeout(() => Atomics.store(new Int32Array(m.intr), 0, 1), 1000);",
    "  if (m.done) (clearTimeout(timer), console.log(m.done), process.exit(0));",
    "});",
  ].join("\n");
  const r = spawnSync(process.execPath, ["-e", js], { encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, r.stderr.slice(-500));
  // (the program's own print, then the worker's report)
  assert.match(r.stdout, /KeyboardInterrupt \(1, 0, 0\)\nfinished\n/);
});

test("array iteration, nested control flow, negative strides and tuple inputs compile", () => {
  assert.equal(py(`
import _njit, numpy as np; _njit.always(True)
@_njit.dispatcher
def scan(a, bounds, missing):
    lo, hi = bounds
    for row in a:
        for i in range(len(row) - 1, -1, -1):
            if row[i] < lo:
                continue
            elif row[i] > hi:
                break
            row[i] += 2
    return a[::-1, 1:], missing
a = np.arange(6).reshape(2, 3)
v, x = scan(a, (1, 4), None)
v[-1, 0] = 42
print(a.tolist(), x, _njit.stats(scan))
`).trim(), "[[0, 42, 4], [3, 4, 5]] None (1, 0, 0)");
});

test("overflow resumes at the original operands, preserves stores and reboxes small results", () => {
  assert.deepEqual(py(`
import numpy as np, _njit; _njit.always(True)
@_njit.dispatcher
def f(a, x, n):
    for i in range(n):
        a[0] += 1
        x = x * 3 + 1
    return x, x // -7, x % -7, x - x, x ** 2
a = np.zeros(1)
for x in (1, 2**53 - 1, -2**53):
    r = f(a, x, 4)
    print(r == f.py_func(np.zeros(1), x, 4), type(r[3]).__name__, a[0], _njit.stats(f), _njit.bigints(f) > 0)
@_njit.dispatcher
def power(x, y):
    return x ** y
print(power(2, -1), power(3, 40), _njit.stats(power))
`).trim().split("\n"), [
    "True int 4.0 (1, 0, 0) False",
    "True int 8.0 (2, 0, 0) True",
    "True int 12.0 (3, 0, 0) True",
    "0.5 12157665459056928801 (2, 0, 0)",
  ]);
});

test("draw fusion preserves the stream, repeated values, retained results and negative indices", () => {
  assert.equal(py(`
import _njit, numpy as np; _njit.always(True)
@_njit.dispatcher
def draw(a, lo, hi, n):
    p = a[np.random.randint(lo, hi, n)]
    return np.median(p), p, np.median(a[np.random.randint(lo, hi, n)])
a = np.arange(1., 8.)[::-1]
for lo, hi in ((0, 7), (2, 3), (-7, 6)):
    for n in (1, 2, 7, 17, 20, 101):
        np.random.seed(n)
        x, p, y = draw(a, lo, hi, n)
        tail = np.random.randint(100)
        np.random.seed(n)
        u, q, v = draw.py_func(a, lo, hi, n)
        assert (x, p.tolist(), y, tail) == (u, q.tolist(), v, np.random.randint(100))
print(_njit.stats(draw))
`).trim(), "(18, 0, 0)");
});

test("array expressions, negative shape indices, bool stores and None tests", () => {
  assert.equal(py(`
import numpy as np, _njit; _njit.always(True)
@_njit.dispatcher
def f(a, b, mask, extra):
    x = np.sqrt(a + b * b)
    for i in range(a.shape[-1]):
        mask[i] = a[0,i]
    if extra is None:
        return x, x > 2
    return -x, x < 2
a = np.arange(6.).reshape(2,3)
b = np.arange(3.)
mask = np.zeros(3, dtype=bool)
for v in (None, 3):
    r = f(a, b, mask, v)
    p = f.py_func(a, b, mask.copy(), v)
    assert r[0].tolist() == p[0].tolist() and r[1].tolist() == p[1].tolist()
print(mask.tolist(), _njit.stats(f))
`).trim(), "[False, True, True] (2, 0, 0)");
});

test("a module patched before compilation and a rebound callee both use Python", () => {
  assert.equal(py(`
import _njit, numpy as np; _njit.always(True)
@_njit.dispatcher
def inner(x):
    return x + 2
@_njit.dispatcher
def outer(x):
    return inner(x)
@_njit.dispatcher
def med(x):
    return np.median(x)
np.median = lambda a: 91
print(med(np.arange(3.)), outer(1))
inner = lambda x: x - 2
print(outer(1), _njit.stats(outer))
`).trim(), "91 3\n-1 (1, 1, 0)");
});

test("unreachable bindings and yield still affect the whole function", () => {
  assert.equal(py(`
import _njit; _njit.always(True)
x = 9
@_njit.dispatcher
def bad():
    return x
    import math as x
@_njit.dispatcher
def gen():
    return 1
    yield 0
try:
    print(bad())
except UnboundLocalError:
    print("unbound")
print(type(gen()).__name__)
`).trim(), "unbound\ngenerator");
});

test("an observable copy survives direct and nested calls on fresh or retained gathers", () => {
  assert.equal(py(`
import numpy as np, _njit; _njit.always(True)
@_njit.dispatcher
def head(x):
    y = x.copy()
    y[0] = 42
    return y[0]
@_njit.dispatcher
def both(x):
    y = x.copy()
    y[0] = 42
    return y[0] + x[0]
@_njit.dispatcher
def caller(a):
    t = a[np.random.randint(0,1,2)]
    r = head(t)
    s = both(a[np.random.randint(0,1,2)])
    return r, s, t[0], head(a[np.random.randint(0,1,2)])
a = np.ones(3)
print(head(a), repr(caller(a)), a.tolist(), _njit.stats(caller))
`).trim(), "42.0 (np.float64(42.0), np.float64(43.0), np.float64(1.0), np.float64(42.0)) [1.0, 1.0, 1.0] (1, 0, 0)");
});

const regression = (src: string) => py(`
import math, numpy as np, _njit
from _njit import dispatcher as njit; _njit.always(True)
def show(f, *args):
    try:
        print(repr(f(*args)))
    except Exception as e:
        print(type(e).__name__, str(e))
${src}
`).trim().split("\n");

test("joined integers divide before rounding, NumPy comparisons promote before comparing", () => {
  assert.deepEqual(regression(`
@njit
def divide(x, b):
    return (x if b else 1.0) / 3
@njit
def equal(x, y):
    return x == y
show(divide, 2**53+1, True)
show(equal, 2**53+1, np.float64(2**53))
show(equal, np.float64(2**53), 2**53+1)
fallbacks = _njit.stats(equal)[1]
equal(10**400, float('inf'))
print(_njit.stats(equal)[1] > fallbacks)
`), ["3002399751580331.0", "np.True_", "np.True_", "True"]);
});

test("a dynamic exponent changes type on the back edge", () => {
  assert.deepEqual(regression(`
@njit
def power(x, y):
    for i in range(2):
        z = x ** y
        if i: return z
        y = 0.5
    return 0
show(power, -1, 2)
show(power, 4, 2)
`), ["(6.123233995736766e-17+1j)", "2.0"]);
});

test("integer means use float64 pairwise accumulation and boolean sums respect truth", () => {
  assert.deepEqual(regression(`
@njit
def average(a):
    return np.mean(a)
@njit
def count(a):
    return a.sum()
x = 2**53-1
show(average, np.array([x,-x]+[0]*6+[2]+[0]*7))
a = np.frombuffer(bytearray([2,4]), dtype=bool)
print(count(a) == count.py_func(a), _njit.stats(count)[1])
show(count, np.array([True, False, True]))
`), ["np.float64(0.0625)", "True 1", "np.int64(2)"]);
});

test("nested arguments respect the array guards and tuple widening", () => {
  assert.deepEqual(regression(`
@njit
def med(t):
    return np.median(t[0])
@njit
def answer(x):
    return 42
show(med, (np.arange(1.,9.).reshape(2,2,2),))
print(_njit.stats(med))
x = 0
for i in range(5000):
    x = (x,)
show(answer, x)
print(_njit.stats(answer))
`), ["np.float64(4.5)", "(0, 1, 0)", "42", "(0, 1, 0)"]);
});

test("local module names, tuple indices and nested shapes preserve Python exceptions", () => {
  assert.deepEqual(regression(`
@njit
def pi(math):
    return math.pi
@njit
def first(t):
    return t[0,]
@njit
def make(t):
    return np.zeros((t,))
show(pi, 0)
show(first, (1,2))
show(make, (2,3))
print(make(2).shape)
`), ["AttributeError 'int' object has no attribute 'pi'",
    "TypeError tuple indices must be integers or slices, not tuple",
    "TypeError 'tuple' object cannot be interpreted as an integer", "(2,)"]);
});

test("numbers a call returns are equal, not promised to be one object; an array is the array itself", () => {
  assert.deepEqual(regression(`
@njit
def twice(t):
    return t, t
@njit
def choose(t, b):
    a, c = twice(t[0] if b else t[1])
    return a, c
x, y = np.float64(3.), np.float64(3.)
for flag in (True, False):
    a, b = choose((x, y), flag)
    print(a == (x if flag else y), a == b, type(a).__name__)
for t in ((0, 1), np.float64(1.), np.int64(4), 1.0):
    a, b = twice(t)
    print(a == t, a == b, type(a) is type(t))
m = np.arange(3.)
a, b = twice(m)
print(a is m, b is m)
a, b = twice((m, 2.))
print(a[0] is m, b[0] is m, a == b)
@njit
def pair(i):
    y = i*1.
    return y, y
@njit
def half(i): return i*2.
@njit
def total(n):
    s = 0.
    for i in range(n):
        a, b = pair(i)
        s += a + b
    return s
@njit
def bounds(n):
    lo = hi = 0.
    for i in range(n):
        v = half(i)
        if i < 4: lo, hi = v, v
        else: hi = v
    return lo, hi
@njit
def last(a):
    x = y = 0
    for i in range(len(a)):
        v = +a[i]
        x, y = v, v
    return int(x), int(y)
for i in range(2): print(total(4), bounds(5), last(np.array([1, 2, 3])))
`), [...Array(2).fill("True True float64"), ...Array(4).fill("True True True"), "True True", "True True True", ...Array(2).fill("12.0 (6.0, 8.0) (3, 3)")]);
});

// (a result that may hold one object twice, or an argument, is undone; one that holds a global's number is never compiled)
test("a function compiled without a marker: an np.float64 NaN is the object the interpreter gives", () => {
  assert.deepEqual(regression(`
nan, plain = np.float64("nan"), float("nan")
@njit
def made(a, x): return a[0]
@njit
def twin(a, x):
    y = a[0]
    return y, y
@njit
def kept(a, x): return a[1], x
@njit
def glob(a, x): return a[1], nan
@njit
def inner(a, x): return (twin(a, x)[0], 1.0)
@njit
def python(a, x): return a[1], plain, plain
bad, good = np.array([nan, 1.]), np.array([2., 1.])
for f in (made, twin, kept, glob, inner, python):
    for on in (False, True):
        _njit.exact(f, on)
        was = _njit.stats(f)
        r, s = f(bad, np.float64(1.)), f(good, nan)
        now = _njit.stats(f)
        found = r[0] in r[1:] if f is twin else s[1] in [nan] if f in (kept, glob) else s[1] in [plain] if f is python else True
        print(f.__name__, on, now[0] - was[0], now[2] - was[2], found if on or f is python else "-")
`), ["made False 2 0 -", "made True 2 0 True", "twin False 2 0 -", "twin True 0 2 True", "kept False 2 0 -", "kept True 0 2 True",
    "glob False 2 0 -", "glob True 0 0 True", "inner False 2 0 -", "inner True 1 1 True", // (with a marker a number is a new one, as numba's: not the NaN object `plain`)
    "python False 2 0 False", "python True 0 0 True"]);
});

test("a helper's tuple, a repeated element and a NumPy cast: nothing of one call or round stays for the next", () => {
  assert.deepEqual(regression(`
@njit
def bounds(a):
    lo = hi = a[0]
    for v in a:
        if v < lo: lo = v
        if v > hi: hi = v
    return lo, hi
@njit
def center(a):
    lo, hi = bounds(a)
    return a - (lo + hi) / 2
@njit
def last_diag(a):
    pos = (np.int64(-1), np.int64(-1))
    for i in range(len(a)):
        if a[i,i] > 0:
            j = np.int64(i)
            pos = (j, j)
    return pos
@njit
def track(start, n):
    first = np.float64(start if start > 0 else 0)
    last = first
    for i in range(n): last = last + 1.
    return first, last
for k in range(2):
    a = center(np.array([3., 1., 6.]))
    print(a.tolist(), last_diag(np.eye(3)), type(track(2.675, 3)[0]).__name__, round(track(2.675, 3)[0], 2))
`), Array(2).fill("[-0.5, -2.5, 2.5] (np.int64(2), np.int64(2)) float64 2.68"));
});

test("discarded decorated closures release their captured lists", () => {
  const src = `
import _njit; _njit.always(True)
def make(x):
    @_njit.dispatcher
    def f():
        return x
    return f
`;
  const probe = `
const C = require(${JSON.stringify(join(__dirname, "../src/compile"))});
(async () => {
  await C.initParser();
  const m = C.execModule(${JSON.stringify(src)}, "<captures>", "__main__");
  const refs = Array.from({length: 100}, () => {
    const x = Array(1000).fill(0);
    m.make(x);
    return new WeakRef(x);
  });
  for (let i = 0; i < 5; i++) {
    await new Promise(resolve => setImmediate(resolve));
    global.gc();
  }
  console.log(refs.filter(r => r.deref()).length);
})();
`;
  assert.equal(execFileSync(process.execPath, ["--expose-gc", "-e", probe], { encoding: "utf8" }).trim(), "0");
});

test("disable switch is read at decoration including after import", () => {
  assert.deepEqual(regression(`
import sys, os
sys.path.insert(0, "optional/numba/py")
import numba
def f(x): return x + 1
os.environ["NUMBA_DISABLE_JIT"] = "1"
print(numba.njit(f) is f, numba.jit()(f) is f)
numba.jit_module()
print(hasattr(f, 'py_func'))
os.environ["NUMBA_DISABLE_JIT"] = "0"
print(numba.njit(f) is f)
`), ["True True", "False", "False"]);
});

test("only the shim can designate prange and changed bindings invalidate refusals", () => {
  assert.deepEqual(regression(`
def small(n):
    return range(1)
try:
    _njit.register_range(small)
except TypeError:
    pass
@njit
def count(n):
    s = 0
    for i in small(n):
        s += 1
    return s
print(count(3), count.py_func(3))
scale = "a"
@njit
def product(x):
    return x * scale
print(product(2), _njit.stats(product))
scale = 3
print(product(2), _njit.stats(product))
`), ["1 1", "aa (0, 1, 0)", "6 (1, 1, 0)"]);
});

test("wide bit operations are compiled", () => {
  assert.deepEqual(regression(`
@njit
def shift(x):
    return x >> 64
@njit
def mask(x):
    return x & 7
@njit
def invert(x):
    return ~x
for f in (shift, mask, invert):
    show(f, 2**70+3)
print([_njit.stats(f) for f in (shift, mask, invert)])
`), ["64", "3", "-1180591620717411303428", "[(1, 0, 0), (1, 0, 0), (1, 0, 0)]"]);
});

test("default and keyword arguments, global arrays, and calls of marked functions with either", () => {
  assert.deepEqual(regression(`
table = np.array([1.0, 2.0, 4.0])
@njit
def f(x, k=2, scale=1.5):
    return x * scale + table[k]
print(f(1.0), f(1.0, 0), f(1.0, scale=2.0), f(scale=1, x=3), f(x=1, k=1), _njit.stats(f))
for call in (lambda: f(), lambda: f(1, 2, 3, 4), lambda: f(1, x=2), lambda: f(1, y=2)):
    try: call()
    except TypeError as e: print(e)
@njit
def g(n):
    s = table.sum()
    for i in range(n):
        s += f(float(i)) + f(1.0, scale=0.5, k=i % 3)
    return s
print(g(4) == g.py_func(4), _njit.stats(g))
table[2] = 40.0
print(g(4) == g.py_func(4), _njit.stats(g))
table = np.array([1, 2, 3])
print(g(4) == g.py_func(4), _njit.stats(g))
print(g(4) == g.py_func(4), _njit.stats(g))
@njit
def f(x, k=2, scale=1.5):
    return x * scale
print(g(4) == g.py_func(4), _njit.stats(g))
@njit
def h(x, more=None, tag="a"):
    return x if more is None else x + more
print(h(2), h(2, 3), _njit.stats(h))
def later(x, k=3): return x + k
m = njit(later)
@njit
def through(x): return m(x)
print(through(1), m(1), _njit.stats(through))
later.__defaults__ = (10,)
print(through(1), m(1))
`), [
    "5.5 2.5 6.0 7.0 3.5 (5, 0, 0)",
    "f() missing 1 required positional argument: 'x'",
    "f() takes from 1 to 3 positional arguments but 4 were given",
    "f() got multiple values for argument 'x'",
    "f() got an unexpected keyword argument 'y'",
    "True (1, 0, 0)", "True (2, 0, 0)", "True (3, 0, 0)", "True (4, 0, 0)", "True (5, 0, 0)",
    "2 5 (0, 2, 0)", "4 4 (1, 0, 0)", "11 11",
  ]);
});

test("the report says in plain words which line was refused and why", () => {
  assert.deepEqual(regression(`
def helper(x): return x + 1
@njit
def one(x):
    y = x + 1
    return helper(y)
@njit
def two(a):
    a[1:] = 0.0
@njit
def three(x):
    r = 1
    if x > 2:
        r = (1, 2)
    return r
@njit
def four(a):
    return a[0]
@njit
def five(n):
    with open("x") as f: pass
@njit
def six(x):
    return x.real + 1
@njit
def seven(x):
    if x > 0: z = 1
    return z
@njit
def eight(a, x):
    return a @ x
one(1); three(1); four(np.zeros(2, np.uint8)); four([1]); four(np.zeros((1, 1, 1)))
try: five(1)
except OSError: pass
six(1); seven(1)
_njit.always(False)
two(np.zeros(3)); seven(1); eight(np.eye(2), np.ones(2))
print(_njit.report())
`).join("\n"), `one: 0 compiled calls, 1 call as ordinary Python, 0 undone
  (int): runs as ordinary Python. Line 14: it calls helper, which is not marked with @njit
    return helper(y)
two: 0 compiled calls, 1 call as ordinary Python, 0 undone
  (array(float64, 1d)) -> None, only with more than 1000 elements in a row, as it would not be faster with fewer: compiled
three: 0 compiled calls, 1 call as ordinary Python, 0 undone
  (int): runs as ordinary Python. Line 22: the variable r is an int in one place and a tuple in another
    r = (1, 2)
four: 0 compiled calls, 3 calls as ordinary Python, 0 undone
  runs as ordinary Python where a is a 1-D array of uint8, which is not supported
  runs as ordinary Python where a is of type list, which is not supported
  runs as ordinary Python where a is a 3-D array of float64, which is not supported
five: 0 compiled calls, 1 call as ordinary Python, 0 undone
  (int): runs as ordinary Python. Line 29: with is not supported
    with open("x") as f: pass
six: 0 compiled calls, 1 call as ordinary Python, 0 undone
  (int): runs as ordinary Python. Line 32: x.real is not supported
    return x.real + 1
seven: 1 compiled call, 1 call as ordinary Python, 0 undone
  (int): runs as ordinary Python. It has no loop, so it would not be faster compiled
eight: 0 compiled calls, 1 call as ordinary Python, 0 undone
  (array(float64, 2d), array(float64, 1d)): runs as ordinary Python. It would not be faster compiled: it only does array operations, one at a time`);
});

test("stores into columns, steps and whole 2-D arrays: undone in a rollback, and left to the interpreter where compiling them gains nothing", () => {
  assert.deepEqual(py(`
import numpy as np, _njit
STORES = ["A[:, j] = 0.5", "A[:, j] = b", "A[:, -1 - j] = A[:, j]", "A[j::3, ::2] = 1.5", "A[::-2, j] = 2.5", "A[:, j:j + 2] = 3.5", "A[::-1, :3] = A[:, :3]", "A[:] = B", "A[:] = j", "A[1:3] = B[2:4]", "A[j] = B[j]",
    # (these give something else when a store that was not undone is repeated)
    "A[1:, j] = A[:-1, j]", "A[:, j] = A[:, j + 1] + A[:, j]", "A[1:] = A[:-1]", "A[1:, 0:3] = A[:-1, 0:3]", "A[2::2, j] = A[:-2:2, j]"]
def values(n, m, order):
    A = np.array(np.arange(float(n * m)).reshape(n, m), order=order)
    return A, np.array(A[::-1] + 0.25, order=order), np.arange(float(n)) + 0.125
bad = []
for k, store in enumerate(STORES):
    # (the loop over elements makes it worth compiling; the last line may fail, and undoes all)
    space = {"np": np}
    exec(f"""def f(A, B, b, at):
    t = 0.0
    for j in range(4):
        {store}
        for i in range(A.shape[0]): t += A[i, 1] * b[i]
    A[at, 0] = 9.0
    return t""", space)
    f = space["f"]
    g = _njit.dispatcher(f)
    for n, m, order in (2000, 6, "C"), (2000, 6, "F"), (6, 2000, "C"), (7, 5, "C"):
        for at in 0, n:
            out = []
            for h in f, g:
                args = values(n, m, order)
                try: r = h(*args, at)
                except IndexError as e: r = str(e)
                out.append((r, [x.tobytes() for x in args]))
            if out[0] != out[1]: bad.append((store, n, m, order, at))
    compiled, _, undone = _njit.stats(g)
    if compiled < 4 or undone < 4: bad.append((store, _njit.stats(g), _njit.signatures(g)))
print(bad)
def alone(A, b):
    for j in range(A.shape[1]): A[:, j] = b
def number(A, b):
    for j in range(A.shape[1]):
        t = 0.0
        for k in range(50): t = t * 0.5 + k
        A[:, j] = t
for f in alone, number:
    g = _njit.dispatcher(f)
    for n in 20, 5000: g(np.zeros((n, 4)), np.ones(n))
    print(_njit.stats(g)[0], _njit.signatures(g)[0][1:])
`), `[]
0 (False, 'It would not be faster compiled: it only does array operations, one at a time')
1 (True, 'None, except with arrays of more than 500 rows or 1000 columns, where it would not be faster')
`);
});

test("a function that always rolls back stops being tried, and is tried again now and then", () => {
  assert.deepEqual(regression(`
@njit
def reciprocal(x):
    return 1 / x
for _ in range(1000):
    try: reciprocal(0)
    except ZeroDivisionError: pass
jit, python, deopts = _njit.stats(reciprocal)
print(jit, python, deopts)
while not _njit.stats(reciprocal)[0]: reciprocal(2)
n = _njit.stats(reciprocal)[0]
for _ in range(10): reciprocal(4)
print(_njit.stats(reciprocal)[0] - n)
`), ["0 1000 16", "10"]);
});

test("a recursive function is compiled, and refused where its types cannot be known", () => {
  assert.deepEqual(regression(`
@njit
def rec(n):
    if n: return rec(n-1) + 1
    return 0
print(rec(3), _njit.stats(rec), _njit.signatures(rec))
@njit
def halves(x, y):
    if x < 1.0: return y
    return halves(x / 2, y + 1) + 0.5
print(halves(9.0, 2), type(halves(0.5, 2)).__name__, _njit.stats(halves), _njit.signatures(halves)[0][2])
@njit
def quick(a, lo, hi):
    if lo >= hi: return
    p, i = a[hi], lo
    for j in range(lo, hi):
        if a[j] < p:
            a[i], a[j] = a[j], a[i]
            i += 1
    a[i], a[hi] = a[hi], a[i]
    quick(a, lo, i - 1)
    quick(a, i + 1, hi)
v = np.array([3., 1., 2., 5., 4., 0.])
print(quick(v, 0, 5), v.tolist(), _njit.stats(quick))
# a rollback inside undoes the stores of every level
@njit
def countdown(a, n):
    a[n] += 1.0
    if n == 0: return a[7]
    return countdown(a, n - 1)
v = np.zeros(4)
try: countdown(v, 3)
except IndexError as e: print(e, v.tolist(), _njit.stats(countdown))
@njit
def forever(n):
    return forever(n + 1)
@njit
def endless(n):
    if n < 0: return n
    return endless(n + 1)
for f in (forever, endless):
    try: f(0)
    except RecursionError as e: print(e)
    print(_njit.signatures(f)[0][1:], _njit.stats(f)[2] > 0)
@njit
def even(n):
    if n == 0: return True
    return odd(n - 1)
@njit
def odd(n):
    if n == 0: return False
    return even(n - 1)
print(even(10), _njit.stats(even)[0], _njit.signatures(even))
@njit
def widen(n):
    if n == 0: return 0
    return widen(n / 2 if n > 1 else 0)
print(widen(8), _njit.signatures(widen))
`), ["3 (1, 0, 0) [('int', True, 'int')]",
    "8.0 int (2, 0, 0) float | int",
    "None [0.0, 1.0, 2.0, 3.0, 4.0, 5.0] (1, 0, 0)",
    "index 7 is out of bounds for axis 0 with size 4 [1.0, 1.0, 1.0, 1.0] (0, 4, 1)",
    "maximum recursion depth exceeded", `(False, "Line 44: the type of a value can't be worked out\\n    return forever(n + 1)") False`,
    "maximum recursion depth exceeded", "(True, 'int') True",
     "True 0 [('int', False, 'Line 56: it calls odd, which is not compiled itself\\n    return odd(n - 1)')]",
    "0 [('int', False, 'Line 65: it calls itself with a float or an int for n, which was an int\\n    return widen(n / 2 if n > 1 else 0)'), " +
    "('float', False, 'Line 65: it calls itself with a float or an int for n, which was a float\\n    return widen(n / 2 if n > 1 else 0)')]"]);
});

test("recursive specialization at a global read falls back only for the inner call", async () => {
  const C = await import("../src/compile");
  await C.initParser();
  const m = C.execModule(`
import _njit; _njit.always(True)
scale = 3
@_njit.dispatcher
def product(x):
    return x * scale
`, "<reentry>", "reentry");
  let entered = false, inner: unknown;
  // Simulate a global lookup re-entering the dispatcher during inference.
  Object.defineProperty(m, "scale", { get() {
    if (!entered) {
      entered = true;
      inner = m.product(7);
    }
    return 3;
  } });
  assert.equal(m.product(2), 6);
  assert.equal(inner, 21);
  assert.deepEqual([...m._njit.stats(m.product)], [1, 1, 0]);
});

test("a kernel is used only for the number and kinds of arguments it takes", () => {
  assert.deepEqual(regression(`
import math
@njit
def three(x, y, z): return math.hypot(x, y, z)
@njit
def one_more(x, y): return math.sin(x, y)
@njit
def floats(x, y): return math.gcd(x, y)
@njit
def itself(x): return float(x)
print(three(3.0, 4.0, 12.0), three(3.0, 4.0, 12.0))
for f in one_more, floats:
    try: print(f(3.0, 4.0))
    except TypeError as e: print(e)
v = 2.5
print(itself(v))
`), ["13.0 13.0", "sin() takes exactly one argument (2 given)", "'float' object cannot be interpreted as an integer", "2.5"]);
});

test("what Codex's review of a marked function found: the interpreter's answer in every case", () => {
  assert.deepEqual(regression(`
import math; _njit.always(True)
def both(f, *args):
    out = []
    for g in (f, njit(f)):
        try: r = g(*args)
        except Exception as e: r = type(e).__name__
        out.append(repr(r))
    print(f.__name__, out[0] if out[0] == out[1] else out)
def low_and(x): return (x*3 + 9007199254740993) & 255
def low_mod(x): return (x*3 + 9007199254740993) % 256
def one_argument(x): return math.copysign(x)
def no_sqrt(x): return x.sqrt()
def no_isfinite(x): return x.isfinite()
both(low_and, 5); both(low_mod, 5); both(one_argument, 3.0); both(no_sqrt, 4.0); both(no_isfinite, 4.0)
a = np.array([[1e20, 1.], [-1e20, 1.]]).T
def np_copy(a): return np.copy(a).sum()
def copy_method(a): return a.copy().sum()
both(np_copy, a); both(copy_method, a)
def strides(a): return np.copy(a)
print(njit(strides)(a).strides, njit(strides)(a.T.copy()).strides)
def total(a): return a.sum()
def average(a): return np.mean(a)
nan, inf = float("nan"), float("inf")
with np.errstate(all="raise"):
    for v in ([1e308, 1e308], [inf, -inf], [inf, 1.], [nan, 1.]): both(total, np.array(v)); both(average, np.array(v))
def twice(x):
    y = x + 2.
    return y, y, (y, x)
def swapped(x, n):
    a, b = x + 1., x + 2.
    for i in range(n): a, b = b, a
    c = a if n else b
    return a, b, c
def plus(x): return +x
for x in (1.0, 1.5):
    for f in (twice, njit(twice)): print(f(x))
    for f in (swapped, njit(swapped)):
        for n in (0, 1, 2): print(f(x, n), end="; ")
    print(plus(x), njit(plus)(x))
`), ["low_and 16", "low_mod 16", "one_argument 'TypeError'", "no_sqrt 'AttributeError'", "no_isfinite 'AttributeError'",
    "np_copy np.float64(1.0)", "copy_method np.float64(2.0)", "(8, 16) (16, 8)",
    "total 'FloatingPointError'", "average 'FloatingPointError'", "total 'FloatingPointError'", "average 'FloatingPointError'",
    "total np.float64(inf)", "average np.float64(inf)", "total np.float64(nan)", "average np.float64(nan)",
    "(3.0, 3.0, (3.0, 1.0))",
    "(3.0, 3.0, (3.0, 1.0))",
    "(2.0, 3.0, 3.0); (3.0, 2.0, 3.0); (2.0, 3.0, 2.0); (2.0, 3.0, 3.0); (3.0, 2.0, 3.0); (2.0, 3.0, 2.0); 1.0 1.0",
    "(3.5, 3.5, (3.5, 1.5))",
    "(3.5, 3.5, (3.5, 1.5))",
    "(2.5, 3.5, 3.5); (3.5, 2.5, 3.5); (2.5, 3.5, 2.5); (2.5, 3.5, 3.5); (3.5, 2.5, 3.5); (2.5, 3.5, 2.5); 1.5 1.5"]);
});

test("a global array that became read-only, or of another shape, is not used as it was", () => {
  assert.deepEqual(regression(`
a = np.arange(4)
@njit
def put(x): a[0] = x
@njit
def first(): return a[0]
put(5); first()
a.flags.writeable = False
try: put(7)
except ValueError as e: print(e)
print(a[0], first())
a.flags.writeable = True
put(8); print(first())
a.shape = (2, 2)
print(first())
`), ["assignment destination is read-only", "5 5", "8", "[8 1]"]);
});

test("a call of another marked function uses the defaults it has now", () => {
  assert.deepEqual(regression(`
@njit
def inner(x=3): return x * 2.0
@njit
def outer(n):
    s = 0.0
    for i in range(n): s += inner()
    return s
print(outer(1))
inner.__defaults__ = (5,)
print(outer(1), _njit.stats(outer))
`), ["6.0", "10.0 (2, 0, 0)"]);
});

test("random generators replaced in one call are not kept", () => {
  // (each is 5 kB with its snapshot: 200,000 of them would be 1 GB)
  assert.deepEqual(regression(`
@njit
def reseed(n):
    s = 0.0
    for i in range(n):
        np.random.seed(i)
        s += np.random.rand()
    return s
print(round(reseed(200000) / 200000, 1), _njit.stats(reseed))
`), ["0.5 (1, 0, 0)"]);
});

test("a marked function keeps its attributes, and its defaults are the function's", () => {
  assert.deepEqual(regression(`
def scale(x): return x * scale.factor
scale.factor = 3.0
scale = njit(scale)
print(scale.factor, scale(2.0))
@njit
def inc(x, step=1): return x + step
inc.__defaults__ = (5,)
print(inc(1), inc.__defaults__, inc.py_func.__defaults__)
inc.py_func.__defaults__ = (7,)
print(inc(1), inc.__defaults__)
`), ["3.0 6.0", "6 (5,) (5,)", "8 (7,)"]);
});

test("a function without a loop runs as ordinary Python, unless compiled code calls it", () => {
  assert.deepEqual(regression(`
_njit.always(False)
@njit
def square(x): return x * x
@njit
def total(n):
    s = 0
    for i in range(n): s += square(i)
    return s
print(square(3), square(1.5), square(np.float64(2.0)), _njit.stats(square), total(10), _njit.stats(total))
print(_njit.signatures(square))
`), ["9 2.25 4.0 (0, 3, 0) 285 (1, 0, 0)", "[('np.float64', False, 'It has no loop, so it would not be faster compiled'), ('int', False, 'It has no loop, so it would not be faster compiled')]"]);
});

test("the web worker's compiler gets every function of the runtime it uses (web/jit-host.ts)", () => {
  // A name missing there is no build error where it is read from a namespace: it is undefined in the browser only.
  // (The files left out are the runtime's own side, not the compiler's.)
  const host = new Set([...readFileSync("web/jit-host.ts", "utf8").matchAll(/export \{([^}]*)\}/g)].flatMap(m => m[1].split(",").map(x => x.trim())));
  const missing: string[] = [];
  for (const file of readdirSync("src/jit").filter(f => !["auto.ts", "dispatch.ts", "matlab-dispatch.ts", "load.ts", "state.ts"].includes(f))) {
    const text = readFileSync("src/jit/" + file, "utf8").replace(/^\s*\/\/.*$/gm, "");
    for (const [, what] of text.matchAll(/^import (?!type )([^;]*?) from "(?:\.\.\/[^"]*|\.\/state)";/gm)) {
      const space = /^\* as (\w+)$/.exec(what)?.[1];
      const used = space ? [...text.matchAll(new RegExp(`\\b${space}\\.(\\w+)`, "g"))].map(m => m[1])
        : what.replace(/[{}]/g, "").split(",").map(x => x.trim()).filter(x => x && !x.startsWith("type ")).map(x => x.split(" as ")[0]);
      for (const x of new Set(used)) if (!host.has(x)) missing.push(`${file}: ${x}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("whole arrays: a long chain on an empty array ends at once; an array that warns on write is known also after an ordinary one", () => {
  const out = execFileSync(process.execPath, [CLI, "-c", `
import numpy as np, warnings, _njit
ns = {}
exec("def chain(a):\\n" + "    a = a * a\\n" * 40 + "    return a\\n", ns)
d = _njit.dispatcher(ns["chain"])
print(d(np.empty(0)).shape, d(np.ones(3)).tolist(), d(np.empty((3, 0))).shape)
def f(a):
    a[:] = 7.
    return a[0] + 1.
g = _njit.dispatcher(f)
print(g(np.ones(3)), g(np.ones(3)))
b = np.broadcast_arrays(np.array([1.]), np.arange(3.))[0]
with warnings.catch_warnings():
    warnings.simplefilter("error", DeprecationWarning)
    try: print(g(b))
    except DeprecationWarning: print("warned", b.tolist())
`], { encoding: "utf8", timeout: 60000 });
  assert.equal(out, "(0,) [1.0, 1.0, 1.0] (3, 0)\n8.0 8.0\nwarned [1.0, 1.0, 1.0]\n");
});

test("fastmath=True: off by default; close to Python's results, with its errors and warnings; the report says so", () => {
  const out = execFileSync(process.execPath, [CLI, "-c", `
import math, numpy as np, warnings, _njit
ns = {"math": math, "np": np}
M = "exp log sin cos tan asin acos atan sinh cosh tanh log2 log10 log1p expm1 cbrt".split()
N = "exp log sin cos tan arcsin arccos arctan sinh cosh tanh log2 log10 log1p expm1 cbrt".split()
two = ["math.atan2(x, 0.7)", "math.pow(x, 1.3)", "x ** 1.7", "np.float64(x) ** -2.3"]
points = [k / 997 for k in range(1, 997)]
_njit.always(True)
def made(expr, fast=None):
    exec("def f(x): return " + expr, ns)
    d = _njit.dispatcher(ns["f"])
    if fast is not None: _njit.fastmath(d, fast)
    return ns["f"], d
bad, changed = [], 0
for expr in ["math.%s(x)" % n for n in M] + ["np.%s(x)" % n for n in N] + two:
    f, plain = made(expr)
    _, fast = made(expr, True)
    for x in points:
        r, p, q = f(x), plain(x), fast(x)
        if p != r or type(p) is not type(r) or type(q) is not type(r) or abs(q - r) > 4 * math.ulp(r): bad.append((expr, x, r, p, q))
        changed += q != r
    if _njit.stats(fast) != (len(points), 0, 0): bad.append((expr, _njit.stats(fast)))
print(bad[:3], changed > 100)
def said(g, x):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try: r = repr(g(x))
        except Exception as e: r = repr(e)
    return r, [str(m.message) for m in w]
off = []
for expr, xs in {"math.log(x)": [0.0, -1.5], "math.exp(x)": [1000.5], "math.asin(x)": [1.5], "math.sin(x)": [math.inf], "math.pow(x, 0.5)": [-2.5],
                 "np.log(x)": [0.0, -1.5], "np.exp(x)": [1000.5, -1000.5], "np.arcsin(x)": [1.5], "x ** 0.5": [-2.5, 0.0], "x ** -1.5": [0.0], "np.float64(x) ** 0.5": [-2.5]}.items():
    f, _ = made(expr)
    for x in xs:
        if said(f, x) != said(made(expr, True)[1], x): off.append((expr, x, said(f, x), said(made(expr, True)[1], x)))
print(off)
print("can differ from Python's" in _njit.report(), "can differ" in _njit.report().split("f:")[1])
`], { encoding: "utf8", timeout: 60000 });
  assert.equal(out, "[] True\n[]\nTrue False\n");
});

test("fastmath turned on or off for a function also changes the compiled ones that call it", () => {
  const out = execFileSync(process.execPath, [CLI, "-c", `
import math, _njit
@_njit.dispatcher
def inner(x):
    a = 0.0
    for i in range(2): a = math.cos(x)
    return a
@_njit.dispatcher
def outer(x):
    a = 0.0
    for i in range(2): a = inner(x)
    return a
xs = [k / 997 for k in range(1, 997)]
exact = [math.cos(x) for x in xs]
for on in (False, True, False):
    _njit.fastmath(inner, on)
    print([outer(x) for x in xs] == exact, [outer(x) for x in xs] == [inner(x) for x in xs])
print(_njit.stats(outer)[0] > 5000)
`], { encoding: "utf8", timeout: 60000 });
  assert.equal(out, "True True\nFalse True\nTrue True\nTrue\n");
});

test("the example of the page on @njit is compiled, in Python and as the page says for Sage", () => {
  const page = readFileSync(join(__dirname, "..", "..", "web", "docs", "njit.md"), "utf8");
  const code = /```python\n(from numba[^]*?)```/.exec(page)![1].replace("from numba import njit\n", "import _njit; njit = _njit.dispatcher\n") + "print(_njit.stats(energy))\n";
  assert.match(page, /write `s = float\(0\)` for `s = 0\.0`/);
  const run = (code: string, ...mode: string[]) => execFileSync(process.execPath, [CLI, ...mode, "-c", code], { encoding: "utf8", timeout: 60000 });
  assert.equal(run(code), "(1, 0, 0)\n");
  assert.equal(run(code.replace("s = 0.0", "s = float(0)"), "--sage"), "(1, 0, 0)\n");
});

test("an np.int64 beside a Python int that is no int64: // and % raise as unmarked", () => {
  const out = execFileSync(process.execPath, [CLI, "-c", `
import numpy as np, _njit
def fdiv(x, y): return x // y
def mod(x, y): return x % y
def show(f, x, y):
    try: r = f(x, y); return type(r).__name__, int(r)
    except OverflowError: return "OverflowError"
_njit.always(True)
for f in (fdiv, mod):
    d = _njit.dispatcher(f)
    pairs = [(x, y) for x in (np.int64(7), np.int64(-3)) for y in (2**70, -2**70, 2**63, 2**53 + 2, 5)]
    print([show(f, x, y) for x, y in pairs] == [show(d, x, y) for x, y in pairs], show(d, np.int64(7), 2**70), show(d, 2**70, 7), _njit.stats(d)[0] > 0)
`], { encoding: "utf8", timeout: 60000 });
  assert.equal(out, `True OverflowError ('int', ${2n ** 70n / 7n}) True\nTrue OverflowError ('int', ${2n ** 70n % 7n}) True\n`);
});

test("a call on integers past 2**53 that is run both ways stores once, also into a whole array at its very end", () => {
  // (every store is checked. How many calls run compiled is measured, and a busy machine decides that: only that some do,
  // since each function is tried both ways at first)
  const out = execFileSync(process.execPath, [CLI, "-c", `
import numpy as np, _njit
def inplace(a, o, n):
    s = 0
    for i in range(n): s += int(a[i])**3
    o += 1
    return s
def filled(a, o, n):
    s = 0
    for i in range(n): s = (s * 31 + int(a[i])) % 2**61
    o[:] = o + 1
def element(a, o, n):
    s = 0
    for i in range(n): s += int(a[i])**3
    o[0] += 1
a = np.arange(900000, 903000)
for f in (inplace, filled, element):
    d, bad = _njit.dispatcher(f), 0
    for size in (1, 4):
        for n, calls in ((20, 1500), (300, 300), (3000, 100)):
            o = np.zeros(size)
            for k in range(calls):
                d(a, o, n)
                bad += o[0] != k + 1
    print(bad, _njit.stats(d)[0] > 0)
`], { encoding: "utf8", timeout: 60000 });
  assert.equal(out, "0 True\n".repeat(3));
});

test("a loop on integers past 2**53 goes back to the interpreter, and one that meets few of them stays compiled", () => {
  // The results have to be right each time. Which way the calls go is measured, and a busy machine can mislead that: so it
  // is asked of loops where one way is about twice as fast, and up to five times.
  const out = py(`
import _njit
import numpy as np
def fib(n):
    a, b = 0, 1
    for i in range(n): a, b = b, a + b
    return a
def few(n):
    s = 0
    for i in range(n): s = (s * 3 + i) % 1000003
    return s * 2**60 + 1
def cubes(a, out):
    s = 0
    for i in range(len(a)):
        s += int(a[i])**3
        out[0] += 1
    return s
def scaled(a, k):
    t = 0.0
    for i in range(len(a)): t += a[i] * k
    return t, k * k
a, long, short = np.arange(900000, 903000), np.arange(5000.), np.arange(3.)
o, p = np.zeros(1, np.int64), np.zeros(1, np.int64)
right = []
def often(f, calls, enough, g=None):
    want = [(g or f)(*x) for x in calls]
    for k in range(5):
        d = _njit.dispatcher(f)
        right.append([d(*x) for x in calls] == want)
        if enough(d): return True
    return _njit.stats(d)
print(often(fib, [(2000,)] * 300, lambda d: _njit.stats(d)[0] < 100 and "past 2**53" in _njit.report().split("few:")[0]))
print(often(few, [(100000,)] * 100, lambda d: _njit.stats(d)[0] > 80))
# (it also reads and stores, which gains by being compiled; the calls run both ways store once)
def once(d):
    ok = o[0] == p[0]
    o[:] = 0
    right.append(bool(ok))
    return _njit.stats(d)[0] > 200
def plain(a, out): return cubes(a, p)
print(often(cubes, [(a, o)] * 300, once, plain))
# (a short wide call among long others takes no more than some milliseconds from them)
print(often(scaled, [(short, 2**40 + 1) if k % 50 == 0 else (long, 3) for k in range(500)], lambda d: _njit.stats(d)[0] > 450))
print(all(right))
`).trim().split("\n");
  assert.deepEqual(out, ["True", "True", "True", "True", "True"]);
});

test("whole arrays: no elements, means of integers, arrays that warn when written, arrays as slice bounds: NumPy's results", () => {
  const got = execFileSync(process.execPath, [CLI, "test/njit_array_edges.py"], { encoding: "utf8", timeout: 60000 });
  assert.equal(got, readFileSync("test/njit_array_edges.out", "utf8"));
});

test("a NaN keeps its sign through tuples and arguments, however often the function has run", () => {
  assert.equal(regression(`
def swap(a, x):
    for i in range(1, 2): a[i], a[i + 1] = a[i + 1], a[i]
    return a
def pair(a, x):
    for i in range(1, 2): r = (a[i], x)
    return r
def deep(a, x):
    for i in range(1, 2): r = ((x, a[i]), a[2])
    return r
def given(a, x):
    for i in range(1): a[i] = x
    return a
def packed(a, x):
    p, q = x
    for i in range(1): a[i] = q
    return a
flat = lambda r: [y for x in r for y in flat(x)] if isinstance(r, tuple) else [r]
inf = np.float64(np.inf)
nan = inf - inf
bad = []
for f in (swap, pair, deep, given, packed):
    g, seen = _njit.dispatcher(f), []
    for h in (f, g):
        for k in range(60):
            a = np.array([0., 1., 5.]); a[1] = nan
            seen.append([np.signbit(v).tolist() for v in flat(h(a, (1.0, nan) if f is packed else nan))])
    if any(s != seen[0] for s in seen): bad.append((f.__name__, [k for k, s in enumerate(seen) if s != seen[0]][:3]))
    if _njit.stats(g)[0] != 60: bad.append((f.__name__, _njit.stats(g), _njit.signatures(g)))
print(np.signbit(nan), bad)
`).join("\n"), "True []");
});

test("a function whose globals have builtins of their own stays Python", () => {
  assert.deepEqual(regression(`
import builtins
for given in ({**vars(builtins), "len": lambda x: 2}, {"range": range}):
    ns = {"__builtins__": given}
    exec("def f(a):\\n    s = a[0]\\n    for i in range(len(a)): s += a[i]\\n    return s", ns)
    for f in (ns["f"], _njit.dispatcher(ns["f"])):
        try: print(f(np.ones(5)))
        except NameError as e: print(e)
`), ["3.0", "3.0", "name 'len' is not defined", "name 'len' is not defined"]);
});

// (test/redefined.py: under `if`, `else`, `try`, `for`, `while`, `with`, `match`, in a function and a class, under a second
// decorator, in one cell, in a module loaded again, each after another function of that name on that line was compiled)
test("a function defined again on the line of an earlier one runs its own code, called directly and from compiled code", async () => {
  const file = join(__dirname, "..", "..", "test", "redefined.py");
  const run = (args: string[]) => new Promise<string[][]>((done, fail) => execFile(process.execPath, [CLI, ...args], { encoding: "utf8" },
    (e, out, err) => e ? fail(new Error(err || e.message)) : done(out.trim().split("\n").map(l => l.split("|")))));
  const modes = ["off", "marked", "unmarked"];
  const runs = await Promise.all([[], ["--sage"]].flatMap(sage => modes.map(m => run([...sage, file, m]))));
  const answers = (r: string[][]) => r.map(l => l.slice(0, -1).join("|"));
  const want = answers(runs[0]);
  assert.equal(want.length, 43);
  // (the numbers go up from case to case, and every call of a case gives the one number)
  assert.ok(want.includes("if|2.0") && want.includes("else|3.0") && want.includes("three in one cell|27.0") && want.includes("exec with its own locals|28.0|1.0") && want.includes("globals of a dict subclass|n|7.0|1.0") &&
    want.includes("a caller with an earlier one in its locals|30.0|1.0") && want.includes("compile's optimize|0|31.0|4.0") && want.includes("compile's optimize|2|31.0|1.0"), want.join("\n"));
  for (const r of runs) assert.deepEqual(answers(r), want);
  const plain = (r: string[][]) => r.filter(l => l.at(-1) !== "True").map(l => l[0]);
  assert.equal(plain(runs[0]).length, want.length);
  // what is left to the interpreter: functions that are not a script's own, and one whose source is not under its name
  const left = ["in a function", "global in a function", "in a class", "a second decorator inside", "functools.wraps", "renamed", "globals of a dict subclass", "globals of a dict subclass"];
  for (const r of [runs[1], runs[4]]) assert.deepEqual(plain(r), left);
  for (const r of [runs[2], runs[5]]) assert.ok(!plain(r).some(n => ["if", "else", "try", "for", "a module loaded again"].includes(n)), plain(r).join(", "));
});

test("the source shown in a report is the whole definition, whatever its strings hold", async () => {
  const C = await import("../src/compile"), { sourceOf } = await import("../src/jit/compiler"), { jitOf } = await import("../src/jit/state"), { R } = await import("../src/runtime/index");
  await C.initParser();
  const def = `    def total(a):
        """Add up.
    Example input: an array of ones.
at the left
        """
        s = 0
        for x in a: s += x  # (a comment)
        return (s +
0)`;
  for (const sage of [false, true]) {
    const m = C.execModule("import _njit", `<source${sage}>`, `source${sage}`);
    R.loader.exec(`if True:\n    @_njit.dispatcher\n${def}\n    # not part of it\n    y = 1\n`, m, "exec", "<cell>", { sage });
    assert.equal(sourceOf(jitOf(m.total)!), def);
    R.loader.exec("@_njit.dispatcher\ndef total(a):\n    x = 1\r    return x\ny = 2\n", m, "exec", "<cell>", { sage });
    assert.equal(sourceOf(jitOf(m.total)!), "def total(a):\n    x = 1\n    return x");
  }
});
