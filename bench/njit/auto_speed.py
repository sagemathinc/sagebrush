# Functions without a marker, with the switch of design/jit-auto.md off and on: the same results, and is any slower?
# node dist/src/cli.js bench/njit/auto_speed.py [--check] [name ...]
# The functions are those of coverage.py, without their decorator, and some of ordinary Python that never compile. Each
# exists twice in one process, compiled to JavaScript with the switch off and with it on, and the two are called in
# turn, so that a busy machine slows both. With --check: short timings, one plain line each (test/jit-auto.test.ts).
import math, os, re, sys, time
import _njit

# What the filter lets through (a loop, nothing always refused) and the compiler cannot take: the look costs, and gives nothing.
ORDINARY = '''
_numbers, _words = [float(i % 7) + 0.5 for i in range(20)], ["a", "bc", "def", ""] * 5
_table = {w: i for i, w in enumerate(_words)}
from types import SimpleNamespace
_points = [SimpleNamespace(x=1.5, y=2.5) for i in range(20)]

@case("ordinary", lambda: (_numbers,))
def list_total(a):
    s = 0.0
    for x in a: s += x
    return s

@case("ordinary", lambda: (_words, _table))
def lookups(words, table):
    s = 0
    for w in words: s += table[w]
    return s

@case("ordinary", lambda: (_points,))
def objects(points):
    s = 0.0
    for p in points: s += p.x * p.y
    return s

@case("ordinary", lambda: (_words,))
def longest(words):
    best = ""
    for w in words:
        if len(w) > len(best): best = w
    return best

@case("ordinary", lambda: (3,))
def few_rounds(n):
    s = 0
    for i in range(n): s += i
    return s

@case("ordinary", lambda: (12,))
def text(n):
    s = ""
    for i in range(n): s += str(i)
    return s
'''


def program():
    source = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "coverage.py")).read()
    source = source[:source.index("\ndef same(")] + ORDINARY
    return re.sub(r"^@case\((.*)\)\n(def (\w+))", r'CASES.append(("\3", \1))\n\2', source, flags=re.M)


def load(on):
    ns = {"__name__": "functions"}
    before = _njit.auto(on)
    try: exec(compile(program(), "<functions>", "exec"), ns)
    finally: _njit.auto(before)
    return ns


def same(x, y):
    import numpy as np
    if type(x) is not type(y): return False
    if isinstance(x, (tuple, list)): return len(x) == len(y) and all(same(a, b) for a, b in zip(x, y))
    if isinstance(x, np.ndarray): return x.dtype == y.dtype and x.shape == y.shape and x.tobytes() == y.tobytes()
    return repr(x) == repr(y)


def once(f, make, repeat):
    args = [make() for i in range(repeat)]
    t0 = time.perf_counter()
    for a in args: f(*a)
    return (time.perf_counter() - t0) / repeat


def best(f, g, make, budget, repeat):
    """The shortest time of each, the two in turn: at least 2 of each, and about budget seconds"""
    tf = tg = 1e9
    used, k = 0.0, 0
    while k < 2 or used < budget and k < 400:
        a, b = once(f, make, repeat), once(g, make, repeat)
        tf, tg, used, k = min(tf, a), min(tg, b), used + (a + b) * repeat, k + 1
    return tf, tg


def main(names, check):
    with_off, with_on = load(False), load(True)
    faster, rows = [], 0
    for (name, group, make), (_, _, make_on) in zip(with_off["CASES"], with_on["CASES"]):
        if names and name not in names: continue
        f, g = with_off[name], with_on[name]
        ok, off, on = True, 1e9, 1e9
        # (the first calls are the interpreter's, the later ones compiled)
        for k in range(3):
            a, b = make(), make_on()
            t0 = time.perf_counter()
            r = f(*a)
            t = time.perf_counter() - t0
            t0 = time.perf_counter()
            r_on = g(*b)
            off, on = min(off, t), min(on, time.perf_counter() - t0)
            ok = ok and same(r, r_on) and all(same(x, y) for x, y in zip(a, b))
        repeat = max(1, min(1000, int(2e-4 / max(t, 1e-7))))
        # (a short one: past the calls that find out whether it is worth compiling)
        if repeat > 1: best(f, g, make, 0.02, repeat)
        # (a long function that is clearly faster is not run again to check it)
        if not check or repeat > 1 or on > off / 1.5: off, on = best(f, g, make, 0.04 if check else 0.4, repeat)
        for budget in (0.1, 0.3, 1.0):
            if on <= 1.15 * off: break
            off, on = best(f, g, make, budget, repeat)
        try: compiled = _njit.stats(g)[0] > 0
        except TypeError: compiled = False
        rows += 1
        faster.append(off / on)
        what = "compiled" if compiled else "python"
        if check:
            print(name, what, "same" if ok else "DIFFERENT", "slower" if on > 1.15 * off else "fine", "%.2f" % (off / on), flush=True)
        else:
            print("| %s | `%s` | %s | %.3g | %.3g | %.2f |%s" % (group, name, what, off * 1e6, on * 1e6, off / on, "" if ok else " DIFFERENT RESULT"), flush=True)
    if not check:
        print("\n%d functions, %d of them at least twice as fast, the slowest %.2f times its time with the switch off."
              % (rows, sum(r >= 2 for r in faster), 1 / min(faster)))


options = sys.argv[1:]
if "--check" not in options:
    print("| group | function | runs | switch off, µs | switch on, µs | times faster |\n| --- | --- | --- | ---: | ---: | ---: |")
main([a for a in options if not a.startswith("-")], "--check" in options)
