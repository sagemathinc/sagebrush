# Functions without a marker, with the switch of design/jit-auto.md off and on: the same results, and is any slower?
# node dist/src/cli.js bench/njit/auto_speed.py [--check] [name ...]
# The functions are those of coverage.py, with no decorator, on their helpers neither, and some of ordinary Python that
# never compile. Each exists twice in one process, one made and called with the switch off and one with it on, in turn,
# so that a busy machine slows both. The result of every call is compared, the timed ones too, and `compared` counts
# those that compiled code gave. A function counts as compiled only if there are some; one that should have been
# compiled and has none, or a different result, ends the program with an error.
# With --check: short timings, one plain line each; with --results as well: only the results (test/njit-coverage.test.ts).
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
    source = source[:source.index("\ndef same(")].replace("\n@njit\n", "\n") + ORDINARY
    assert "\n@njit" not in source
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


class Pair:
    """A function made with the switch off and with it on."""
    def __init__(self, name, off, on, make):
        self.name, self.sides, self.make, self.same, self.compared = name, (off, on), make, True, 0
        args = make()
        self.expected = off(*args), args

    def compiled_calls(self):
        try: return _njit.stats(self.sides[1])[0]
        except TypeError: return 0  # (the filter leaves it out)

    def once(self, on, repeat):
        """The time of a call. The switch stands as a person has it, and each result is looked at afterwards."""
        f, calls = self.sides[on], [self.make() for i in range(repeat)]
        before, had = _njit.auto(on), self.compiled_calls()
        t0 = time.perf_counter()
        results = [f(*args) for args in calls]
        t = time.perf_counter() - t0
        _njit.auto(before)
        self.compared += self.compiled_calls() - had
        self.same = self.same and all(same((r, a), self.expected) for r, a in zip(results, calls))
        return t / repeat

    def best(self, budget, repeat):
        """The shortest time of each, the two in turn: at least 2 of each, and about budget seconds"""
        off = on = 1e9
        used, k = 0.0, 0
        while k < 2 or used < budget and k < 400:
            a, b = self.once(False, repeat), self.once(True, repeat)
            off, on, used, k = min(off, a), min(on, b), used + (a + b) * repeat, k + 1
        return off, on

    def verdict(self):
        # (a call the compiler's own check looked at gives Python's result: what it found is in the report)
        if not self.same or "compiled form of %s(" % self.name in _njit.report(): return "DIFFERENT"
        try: takes = any(s[1] for s in _njit.signatures(self.sides[1]))
        except TypeError: takes = False
        return "UNCOMPARED" if takes and not self.compared else "same"


def slower(off, on):
    # (more than 15%, and more than two microseconds a call: the look in front of a function and the start of a compiled
    #  call cost just under one, three times the whole time of a loop of three rounds)
    return on > 1.15 * off and on - off > 2e-6


def main(names, check, results):
    with_off, with_on = load(False), load(True)
    faster, compiled, bad = [], 0, 0
    for name, group, make in with_off["CASES"]:
        if names and name not in names: continue
        p = Pair(name, with_off[name], with_on[name], make)
        # (the first calls are the interpreter's, the later ones compiled)
        times = [(p.once(False, 1), p.once(True, 1)) for k in range(3)]
        off, on = min(t[0] for t in times), min(t[1] for t in times)
        repeat = max(1, min(1000, int(2e-4 / max(times[-1][0], 1e-7))))
        # (a short one: past the calls that find out whether it is worth compiling)
        if repeat > 1 and not results: p.best(0.02, repeat)
        # (a long function that is clearly faster is not run again to check it)
        if not results and (not check or repeat > 1 or on > off / 1.5): off, on = p.best(0.04 if check else 0.4, repeat)
        for budget in (0.1, 0.3, 1.0):
            if results or not slower(off, on): break
            off, on = p.best(budget, repeat)
        # (one that gains little is compiled now and then only)
        t0 = time.perf_counter()
        while p.compared < 3 and time.perf_counter() - t0 < 0.2: p.once(True, repeat)
        what, verdict = "compiled" if p.compared else "python", p.verdict()
        faster.append(off / on)
        compiled += p.compared > 0
        bad += verdict != "same"
        if check:
            print(name, what, verdict, "slower" if slower(off, on) else "fine", p.compared, "%.2f" % (off / on), flush=True)
        else:
            print("| %s | `%s` | %s | %d | %.3g | %.3g | %.2f |%s" % (group, name, what, p.compared, off * 1e6, on * 1e6, off / on, "" if verdict == "same" else " " + verdict), flush=True)
    if not check:
        print("\n%d functions, %d compiled; of all, %d at least twice as fast, %d at least ten times, the slowest %.2f times its time with the switch off."
              % (len(faster), compiled, sum(r >= 2 for r in faster), sum(r >= 10 for r in faster), 1 / min(faster)))
    return bad


options = sys.argv[1:]
if "--check" not in options:
    print("| group | function | runs | compared | switch off, µs | switch on, µs | times faster |\n| --- | --- | --- | ---: | ---: | ---: | ---: |")
bad = main([a for a in options if not a.startswith("-")], "--check" in options, "--results" in options)
if bad: sys.exit("%d functions with a different result, or none from compiled code" % bad)
