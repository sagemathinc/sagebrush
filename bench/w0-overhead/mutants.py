"""Negative controls: every check must reject each of these wrong results.

The smallest case of each operation is run once per control. A control is a
label and a function that changes the true result, in place or by returning
another one.
"""
import json
import sys
import run


class Fake:
    """A result with some attributes or zero-argument methods replaced."""

    def __init__(self, true, methods=(), **attributes):
        self._true = true
        for name, value in dict(methods).items():
            setattr(self, name, lambda value=value: value)
        for name, value in attributes.items():
            setattr(self, name, value)

    def __getattr__(self, name):
        return getattr(self._true, name)

    def __getitem__(self, i):
        return self._true[i]


def bump(M):
    M[0, 0] += 1


def item(i, change):
    """change, applied to entry i of a tuple result."""
    def apply(result):
        out = list(result)
        out[i] = change(out[i])
        return tuple(out)
    return apply


def sage_controls(op):
    if run.JS:
        import sage_all as s
    else:
        import sagebrush.sage as s

    def lift(M):
        return s.matrix(s.ZZ, run.ints(M))

    def taller(M):
        return s.matrix(M.base_ring(), M.rows() + [[0]*M.ncols()])

    def wider(M):
        return s.matrix(M.base_ring(), [list(r) + [0] for r in M.rows()])

    def other(f):
        # The same coefficients over a larger prime field.
        return s.PolynomialRing(s.GF(1000003), "x")([int(c) for c in f.list()])

    if op in ("rankZZ", "rankK", "cusp"):
        return [("entry", lambda r: r - 1)]
    if op == "galois":
        return [("order", lambda g: Fake(g, {"order": 1}))]
    if op == "Tate":
        return [("symbol", lambda d: Fake(d, {"kodaira_symbol": "I0"})),
                ("conductor", lambda d: Fake(d, {"conductor_valuation": 2}))]
    if op in ("Delta", "E4"):
        return [("entry", lambda b: [b[0]+1]), ("extra form", lambda b: [b[0], b[0]])]
    if op in ("mul61", "mul89", "inv2"):
        return [("entry", bump), ("over ZZ", lift), ("extra row", taller), ("extra column", wider)]
    if op == "LLL":
        return [("entry", bump), ("over QQ", lambda M: M.change_ring(s.QQ)),
                ("extra row", taller), ("extra column", wider)]
    if op == "kernel":
        # The zero vector also satisfies A v = 0.
        return [("zero basis", lambda K: Fake(K, {"basis": [[0]*K.degree()]})),
                ("over ZZ", lambda K: Fake(K, {"base_ring": s.ZZ}))]
    if op in ("minpoly", "mul2", "compose"):
        return [("entry", lambda f: f + 1), ("other field", other)]
    if op == "mulQ":
        return [("entry", lambda f: f + 1), ("over RR", lambda f: s.PolynomialRing(s.RR, "x")([s.RR(c) for c in f.list()]))]
    if op == "resultant":
        return [("entry", lambda f: f + 1), ("other ring", lambda f: Fake(f, {"parent": s.QQ}))]
    if op in ("charK", "minK"):
        return [("entry", lambda f: f + 1), ("over QQ", lambda f: Fake(f, {"base_ring": s.QQ}))]
    if op == "multi":
        return [("entry", lambda v: [v[0] + 1] + v[1:]), ("over ZZ", lambda v: [s.ZZ(int(x)) for x in v]),
                ("short", lambda v: v[:-1])]
    if op == "quo":
        return [("remainder", item(1, lambda r: r + 1)), ("quotient", item(0, lambda q: q + 1)),
                ("other field", item(0, other))]
    if op == "sat":
        return [("index", item(1, lambda k: k - 1)), ("unit ideal", item(0, lambda J: J.ring().ideal(1))),
                ("other ring", item(0, lambda J: Fake(J, {"ring": s.QQ})))]
    if op in ("elim", "intersect", "quotient"):
        return [("unit ideal", lambda J: J.ring().ideal(1)), ("other ring", lambda J: Fake(J, {"ring": s.QQ}))]
    raise ValueError(op)


def numeric_controls(op):
    import numpy as np

    def entry(y):
        y[(0,)*y.ndim] += 1

    def row(y):
        return y[None]

    def short(y):
        return y[:-1]

    array = [("entry", entry), ("extra axis", row), ("short", short)]
    if op in ("fft", "fft2"):
        # The reversed transform of a real input is the conjugate.
        return array + [("reversed direction", np.conj), ("real part", np.real)] + (
            [("transposed", np.transpose)] if op == "fft2" else [])
    if op == "gemv":
        return array + [("column", lambda y: y[:, None]), ("complex", lambda y: y + 0j)]
    if op in ("gemm", "multiDot", "conv", "A*B", "chol", "solve"):
        return array + [("complex", lambda y: y + 0j)]
    if op == "lu":
        return [("entry", lambda r: entry(r[0]))] + [
            ("short " + name, item(i, short)) for i, name in enumerate("LUP")]
    if op == "minimize":
        return [("entry", lambda r: entry(r.x)), ("first coordinate", lambda r: Fake(r, x=r.x[:1])),
                ("extra axis", lambda r: Fake(r, x=r.x[None])), ("failure", lambda r: Fake(r, success=False))]
    if op == "ivp":
        return [("end", lambda r: Fake(r, y=r.y + (r.t == 1))), ("start", lambda r: Fake(r, y=r.y + (r.t == 0))),
                ("last point only", lambda r: Fake(r, t=r.t[-1:], y=r.y[:, -1:])),
                ("end points only", lambda r: Fake(r, t=r.t[[0, -1]], y=r.y[:, [0, -1]])),
                ("missing state", lambda r: Fake(r, y=r.y[:-1]))]
    if op == "quad":
        return [("entry", item(0, lambda v: v + 1)), ("error bound", item(1, lambda e: -1.0))]
    if op == "assign":
        return [("column", item(1, lambda c: c[::-1])), ("short", item(0, short))]
    raise ValueError(op)


def main():
    mode = sys.argv[1]
    if mode == "sage":
        run.install_codecs()
    make, controls = (run.sage_case, sage_controls) if mode == "sage" else (run.numeric, numeric_controls)
    with open("rows.json") as f:
        group = json.load(f)[mode]
    count = 0
    for op, sizes, _, _ in group:
        # The first size with more than one coordinate, to tell one from all.
        n = next((n for n in sizes if n > 1), sizes[0])
        fn, check = make(op, n)
        for label, change in controls(op):
            value = fn()
            if not check(value):
                raise AssertionError((op, "rejected the true result"))
            wrong = change(value)
            if check(value if wrong is None else wrong):
                raise AssertionError((op, "accepted", label))
            count += 1
        print("rejected", op, ", ".join(label for label, _ in controls(op)), flush=True)
    print(count, "wrong results rejected")


if __name__ == "__main__":
    main()
