"""MATLAB's symbolic values with units and complex numbers.  A function of such an array gives what it gives of the bare
numbers, times the unit; so every built-in that takes one is run on both and compared (a unit is real and positive, so
A' conjugates the numbers and leaves the units).  Then random expressions through conj, real, imag, abs, simplify and
subs, against complex arithmetic.  Run by test/matlab-fn-units.test.ts in Sagebrush."""
import cmath
import random
import sys

import numpy as np

import _matlab as m
from _matlab_plot import _FUNCS

call = lambda name, *args: m._B[name].call(1, list(args))
u = call("symunit")
METER = call("symunit", m.Char("m"))
import _matlab_fn.symbolic_core as C  # noqa: E402
import _matlab_fn.symbolic_units as S  # noqa: E402

failed = []

# ------------------------------------------------------------------ every built-in: f(A*m) is f(A) in some power of m

# (what answers by the value's class, and what is no function of values)
BY_CLASS = {"class", "isfloat", "isnumeric", "isobject", "findUnits", "str2double"}
SKIP = {"input", "keyboard", "pause", "exit", "quit", "rethrow", "error", "clc", "uiwait", "timeit", "tic", "toc", "disp", "display",
        "rand", "randn", "randi", "sagebrush_figures"} | set(_FUNCS) | BY_CLASS
A = np.array([[1 + 2j, -3, 4j], [2 - 5j, 1j, 7 + 1j]])
B = np.array([[3 - 1j, 2j, 5], [4, 1 + 1j, -2 - 3j]])
Q = np.array([[1 + 2j, 3], [4j, 5 - 1j]])
box = lambda X: m._box(np.ascontiguousarray(X.T))


def numbers(v):
    """the numbers of a result, or None"""
    try:
        if type(v) is C.Sym:
            v = call("double", call("separateUnits", v))
        return np.array(m._farr(v), dtype=complex)
    except (m.MatlabError, TypeError, ValueError, AttributeError):
        return None


compared = set()
for name in sorted(set(m._B) - SKIP):
    for args in ((A,), (Q,), (A, B), (Q, Q)):
        try:
            got = call(name, *[m.mtimes(box(X), METER) for X in args])
        except Exception:
            continue            # (refused)
        try:
            want = numbers(call(name, *[box(X) for X in args]))
        except Exception:
            continue
        got = numbers(got)
        if got is None or want is None:
            continue
        compared.add(name)
        if got.shape != want.shape or not np.allclose(got, want, rtol=1e-12, atol=1e-12, equal_nan=True):
            failed.append("%s of %d complex arrays with a unit: %s, not %s" % (name, len(args), got.T.tolist(), want.T.tolist()))
need = {"ctranspose", "transpose", "pagectranspose", "pagetranspose", "conj", "real", "imag", "abs", "plus", "minus", "times", "mtimes", "rdivide",
        "ldivide", "uminus", "sum", "prod", "sqrt", "simplify", "expand", "separateUnits", "horzcat", "vertcat", "isequal"}
if need - compared:
    failed.append("not compared: %s" % ", ".join(sorted(need - compared)))

# ------------------------------------------------------------------ random expressions

rnd = random.Random(20261229)
AT = {"x": 1.25 - 0.75j, "y": -2 + 0.5j, "r": -1.5, "[m]": 3.0, "[s]": 0.5}
call("sym", m.Char("r"), m.Char("real"))
x = C.symbol("x")
PARTS = {"conj": (lambda z: z.conjugate()), "real": (lambda z: z.real), "imag": (lambda z: z.imag), "abs": abs}


def tree(d):
    """(a symbolic expression, its value at x)"""
    k = rnd.randrange(9) if d else rnd.randrange(2)
    if k == 0:
        a, b = rnd.randint(-4, 4), rnd.randint(1, 4)
        return C.number(a) + C.number(b) * C._x.I, lambda at: complex(a, b)
    if k < 3 or not d:
        n = rnd.choice(sorted(AT))
        return C.symbol(n), lambda at: complex(at[n])
    (e, f), (g, h) = tree(d - 1), tree(d - 1)
    if k == 3:
        return e + g, lambda at: f(at) + h(at)
    if k < 6:
        return e * g, lambda at: f(at) * h(at)
    if k == 6:
        return e ** C.HALF, lambda at: cmath.sqrt(f(at))
    p = rnd.choice(sorted(PARTS))
    return call(p, C.Sym([e])).a[0], lambda at: complex(PARTS[p](f(at)))


def value(e, at):
    return complex(C.to_float(C.replace(e, [C.symbol(n) for n in at], [C.number(int(4 * complex(v).real)) / 4 + C.number(int(4 * complex(v).imag)) / 4 * C._x.I for v in at.values()])))


count = 0
for _ in range(250):
    e, f = tree(3)
    new = (C.number(rnd.randint(-3, 3)) + C.number(rnd.randint(1, 3)) * C._x.I) * C.symbol("[m]")
    moved = dict(AT, x=value(new, AT))
    try:
        forms = [("", e, f(AT)), ("simplify", S.simplified(e), f(AT)), ("subs", C.replace(e, [x], [new]), f(moved))]
        forms += [(p, call(p, C.Sym([e])).a[0], complex(g(f(AT)))) for p, g in PARTS.items()]
    except m.MatlabError as err:
        if "ivision by zero" in str(err):
            continue
        failed.append("%s: %s" % (C.text(e), err))
        continue
    for what, g, want in forms:
        got = value(g, AT)
        count += 1
        if abs(got - want) > 1e-9 * max(1, abs(want)):
            failed.append("%s of %s: %s is %s, not %s" % (what or "the value", C.text(e), C.text(g), got, want))

if failed:
    print("\n".join(failed[:30]))
    sys.exit("%d failed" % len(failed))
print("ok: %d built-ins, %d values of expressions" % (len(compared), count))
