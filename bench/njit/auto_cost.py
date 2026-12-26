# What the switch of design/jit-auto.md can cost at worst: node dist/src/cli.js bench/njit/auto_cost.py
# Each program below is chosen to be bad for it. Every call is timed, with the switch off and with it on: the same
# sequence of calls, in turn, twelve times each with newly made functions; for each call the shortest time counts.
# `overrun` is the time a call took more than with the switch off: a checked call takes the interpreter's time, the
# compiled time and the undoing; the first compiled call the compiler's; a call undone near its end twice the time.
import re, time, warnings
import numpy as np
import _njit

_njit.auto(True)
exec("def _w(a):\n    s = 0.0\n    for x in a: s += x\n    return s")
_w(np.ones(2000)); _w(np.ones(2000))  # (the compiler is loaded: 20 ms, once in a process)
_njit.auto(False)

A = np.arange(4000.) * 0.1
BIG = np.arange(200000.) * 0.1
NUMBERS = list(range(30))
SMALL = np.arange(1100.) * 0.1

PROGRAMS = {
"a gain of 25 times, the same call again and again": ("""
def f(a, n):
    s = 0.0
    for x in a: s += x * x
    return float(s)
""", lambda k: (A, 0), 1000),
"no gain (integers past 2**53)": ("""
def f(a, n):
    h = 14695981039346656037
    for i in range(n): h = ((h ^ i) * 1099511628211) % 2**64
    return h
""", lambda k: (A, 1000), 400),
"small gain (1.0 to 1.5 times)": ("""
def f(a, n):
    s = 0
    for i in range(1, n):
        x, y = i, n
        while y: x, y = y, x % y
        s += x
    return s
""", lambda k: (A, 400), 600),
"a search: most calls end at once, one in 50 reads everything": ("""
def f(a, n):
    for i in range(len(a)):
        if a[i] > n: return i
    return -1
""", lambda k: (BIG, 1e9 if k % 50 == 49 else 20.0), 300),
"stores into a large array, short work for each": ("""
def f(a, n):
    for i in range(len(a)): a[i] = i
    return n
""", lambda k: (np.empty(50000), 0), 200),
"raises near the end, every time": ("""
def f(a, n):
    s = 0.0
    for i in range(len(a) + 1): s += a[i]
    return s
""", lambda k: (A, 0), 100),
"a warning near the end, every time": ("""
def f(a, n):
    s = np.float64(0.0)
    for x in a: s += x
    return s / np.float64(n)
""", lambda k: (A, 0), 100),
"many argument types, each compiled": ("""
def f(a, n):
    s = a[0] * n
    for x in a: s += x
    return s
""", lambda k: (SMALL.astype([np.float64, np.float32, np.int32, np.int64, bool][k % 5]), [2, 2.5, np.float64(2.5), np.int64(3), np.float32(1.5), np.int32(4)][k % 6]), 300),
"never compiled: lists": ("""
def f(a, n):
    s = 0
    for x in a: s += x
    return s
""", lambda k: (NUMBERS, 0), 3000),
}


made = 0


def make(source, on):
    global made
    made += 1
    name = f"f{made}"
    ns = {"np": np}
    _njit.auto(on)
    exec(compile(source.replace("def f(", f"def {name}("), "<program>", "exec"), ns)
    _njit.auto(False)
    return ns[name]


def timed(f, args, count):
    times = []
    for k in range(count):
        a = args(k)
        t0 = time.perf_counter()
        try: f(*a)
        except IndexError: pass
        times.append(time.perf_counter() - t0)
    return times


print("| program | calls | off, ms | on, ms | checks | largest overrun of a call, ms | that call with the switch off, ms | calls more than 1.5 times as slow |")
print("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
warnings.simplefilter("ignore")
for name, (source, args, count) in PROGRAMS.items():
    off = on = None
    checks = 0
    for r in range(12):
        a = timed(make(source, False), args, count)
        g = make(source, True)
        b = timed(g, args, count)
        off = a if off is None else [min(x, y) for x, y in zip(off, a)]
        on = b if on is None else [min(x, y) for x, y in zip(on, b)]
        found = re.search(r"^%s \(not marked\).*, (\d+) checks? against" % g.__name__, _njit.report(), re.M)
        checks = max(checks, int(found[1]) if found else 0)
    over = [y - x for x, y in zip(off, on)]
    k = over.index(max(over))
    slow = sum(y > 1.5 * x and y - x > 2e-6 for x, y in zip(off, on))
    print("| %s | %d | %.1f | %.1f | %d | %.3f | %.3f | %d |" % (name, count, sum(off) * 1e3, sum(on) * 1e3, checks, over[k] * 1e3, off[k] * 1e3, slow), flush=True)
