"""Recorded cases, page examples, own choices, the readers' findings, odd values, accuracy (run by
test/rill-part-decomp.test.ts); arguments: names of parts, --few for shorter loops.  Expected text comes from
cases.md, other numbers from the help pages and from what R 4.5.3 printed."""
import math
import random
import re
import sys
from pathlib import Path

from rill_stub import *
from _rill.parts.decomp import core
from _rill.parts.linear.symmetric import looks_symmetric
from show import show

FEW = 8 if "--few" in sys.argv else 1
S = Session()
run = S.run
good, bad, notes = 0, [], []


def check(name, ok, more=""):
    global good
    if ok:
        good += 1
    else:
        bad.append(name)
        print("FAIL", name, str(more)[:400])


def stops(f, kind=RError):
    try:
        f()
    except kind as e:
        return type(e) is kind
    return False


def mat(d, m=None, n=None, rows=None, cols=None, type="double"):
    if m is None:
        m = len(d) // n
    n = len(d) // m if n is None else n
    a = {"dim": int_([m, n])}
    if rows or cols:
        a["dimnames"] = RList([chr_(x) if x else NULL for x in (rows, cols)])
    return RVector(type, d, a)


def diag(d):
    n = len(d)
    return mat([d[i] if i == j else 0.0 for j in range(n) for i in range(n)], n, n)


def part(v, k):
    return v.data[v.attrs["names"].data.index(k)]


def near(a, b, tol=1e-6):
    a = a.data if isinstance(a, RVector) else a
    return len(a) == len(b) and all(x == y or x is not None and y is not None and
                                    abs(x - y) <= tol * max(1.0, abs(y)) for x, y in zip(a, b))


factor = lambda codes, lev: RVector("integer", codes, {"levels": chr_(lev), "class": chr_(["factor"])})
T, F, NA = lgl([True]), lgl([False]), lgl([None])
eigen = lambda *a, **k: run("eigen", *a, **k)
two = mat([2.0, 1.0, 1.0, 2.0], 2)
ONLY = {"only.values": T}


# ---------------------------------------------------------------- CASES.md

def text_case(*vals, digits=7):
    return lambda: "".join(show(v() if callable(v) else v, digits) for v in vals)


def product(v):
    return dbl([math.prod(part(v, "d").data)])


def strip(v):
    return RVector(v.type, v.data, {k: x for k, x in v.attrs.items() if k in ("dim",)})


CASES = {
    1: text_case(lambda: product(run("svd", mat([4.0, 0.0, 0.0, 3.0], 2)))),
    2: lambda: eigen(int_([1, 2, 3, 4])),
    3: text_case(lambda: strip(run("chol", diag([1.0, 1.0]), pivot=dbl([0.0])))),
    5: text_case(*[lambda k=k: eigen(two, **k) for k in (
        {"only.values": chr_(["TRUE"])}, {"only.values": dbl([0.0])}, {"symmetric": chr_(["TRUE"])},
        {"sym": T, "only": dbl([1.0])}, {"symmetric": T, "only.values": T}, {"EISPACK": T},
        {"symmetric": chr_(["T"]), "only.values": chr_(["F"])})]),
    6: text_case(lambda: strip(run("chol", diag([1.0, 1.0]), pivot=dbl([-0.5]))),
                 lambda: strip(run("chol", diag([1.0, 1.0]), pivot=chr_(["0.9"])))),
    7: text_case(lambda: eigen(two), lambda: part(eigen(two), "values"), lambda: eigen(two),
                 lambda: part(eigen(two, **ONLY), "values"), lambda: eigen(two, **ONLY)),
    8: text_case(lambda: run("chol", mat([4.0, 2.0, 2.0, 3.0], 2))),
    9: lambda: eigen(factor([1], ["1"])),
    10: text_case(*[lambda a=a: run("chol", a) for a in (
        mat([4.0, None, 2.0, 3.0], 2), mat([4.0, math.nan, 2.0, 3.0], 2),
        mat([4, None, 2, 3], 2, type="integer"),
        mat([4.0, -math.inf, 2.0, 3.0], 2, 2, ["a", "b"], ["c", "d"]),
        mat([True, None, False, True], 2, type="logical"))]),
    11: lambda: eigen(mat([1, 2, 3, 4, 5, 6], 2, type="integer")),
    13: text_case(lambda: eigen(dbl([4.0])), lambda: eigen(RVector("double", [3.0], {"names": chr_(["a"])})),
                  lambda: eigen(mat([-2.5], 1, 1, ["a"], ["b"]))),
    14: text_case(lambda: eigen(diag([7.0, 7.0])), lambda: part(eigen(diag([1e-3, 1e-3])), "vectors")),
    15: text_case(*[lambda a=a: eigen(a) for a in (
        diag([1.0, 1.0]), diag([0.0, 0.0]), diag([5.0, 3.0]), diag([3.0, 5.0]), diag([-3.0, 5.0]),
        mat([True, False, False, True], 2, type="logical"))]),
    16: lambda: eigen(factor([1, 2], ["a", "b"])),
    17: lambda: eigen(mat([], 0, 0)),
    19: lambda: eigen(mat([None, 1.0, 1.0, 2.0], 2)),
    21: lambda: eigen(two, foo=dbl([1.0])),
    22: lambda: eigen(mat(["1", "2", "2", "1"], 2, type="character")),
    23: text_case(lambda: eigen(mat([2.0, 1.0, 1.5, 2.0], 2))),
    24: text_case(lambda: eigen(mat([3.0, 1e-300, 1e-300, 3.0], 2))),
    25: text_case(lambda: eigen(mat([4.0, 1.0, 2.0, 1.0, 5.0, 3.0, 2.0, 3.0, 6.0], 3), **ONLY)),
    26: lambda: eigen(two, **{"only.values": NA}),
    27: lambda: eigen(mat([math.inf, 1.0, 1.0, 2.0], 2), **{"only.values": NA}),
    28: lambda: eigen(two, **{"only.values": chr_(["yes"])}),
    34: text_case(lambda: eigen(mat([2, 1, 1, 2], 2, type="integer")),
                  lambda: eigen(mat(two.data, 2, 2, ["a", "b"], ["c", "d"])),
                  lambda: eigen(mat([4.0, 1.0, 2.0, 3.0], 2), symmetric=T),
                  lambda: eigen(mat([2.0, 1.0, 5.0, 2.0], 2), symmetric=dbl([1.0]))),
    36: text_case(*[lambda a=a: eigen(mat([a[0], a[1], a[1], a[2]], 2)) for a in (
        (-2.0, 1.0, -2.0), (1.0, 2.0, 1.0), (0.0, 1.0, 0.0), (0.0, -2.0, 0.0), (-0.51, -1.568, 0.416),
        (-1.846, -0.636, 0.0), (0.444, 1.117, -1.318))]),
    41: text_case(*[lambda s=s: eigen(mat([0.5 * s, -0.1 * s, -0.1 * s, 0.3 * s], 2))
                    for s in (1e-119, 1e-60, 1e60, 9e74)], digits=17),
}
CASES[4] = CASES[1]
CASES[30] = CASES[33] = text_case(lambda: eigen(two))
CASES[31] = text_case(lambda: part(eigen(two), "values"))
CASES[32] = text_case(lambda: part(eigen(two, **ONLY), "values"))


def case_42():
    out = ""
    for a in ((0.5, -1.0, 3.0), (1e5, 0.5, -1e5)):
        e = eigen(mat([a[0], a[1], a[1], a[2]], 2))
        out += show(part(e, "values"), 17) + show(part(e, "vectors"), 17)
    for a in ((1.0, 1e-17, 2.0), (-0.748, 0.0, -0.789)):
        out += show(part(eigen(mat([a[0], a[1], a[1], a[2]], 2), **ONLY), "values"), 17)
    return out + show(eigen(two), 3) + show(eigen(mat([1e70] * 4, 2)))


CASES[42] = case_42
LAST_DIGIT = {41, 42}      # printed with 17 digits: the numbers agree to 1e-15, not to the last bit


def same_numbers(a, b):
    a, b = re.sub(r"\s+", " ", a).split(), re.sub(r"\s+", " ", b).split()
    for x, y in zip(a, b):
        try:
            if abs(float(x) - float(y)) > 1e-15 * abs(float(y)) and x != y:
                return False
        except ValueError:
            if x != y:
                return False
    return len(a) == len(b)
NOT_HERE = {12: "chol2inv() isn't in this part", 18: "needs the evaluator (missing object)",
            20: "needs the evaluator (missing object)", 29: "needs lazy arguments",
            35: "needs lazy arguments", 37: "needs lazy arguments", 38: "needs the evaluator (recursion)",
            39: "needs lazy arguments (warning inside an argument)", 40: "needs the apply family"}


def mirrored(cols):
    return looks_symmetric([x for c in cols for x in c], len(cols))


def cases():
    text = (Path(__file__).parent / "cases.md").read_text()
    blocks = re.findall(r"^### (\d+)\n```r\n.*?\n```\n```\n(.*?)\n?```$", text, re.S | re.M)
    seen = set()
    for k, want in blocks:
        k = int(k)
        seen.add(k)
        if k in NOT_HERE:
            continue
        if want.startswith("Error"):
            check("case %d" % k, stops(CASES[k]), "no error raised")
            continue
        got = CASES[k]()
        if k in LAST_DIGIT and got.rstrip() != want.rstrip():
            lines = [x != y for x, y in zip(got.split("\n"), want.split("\n"))]
            notes.append("case %d: %d of %d lines differ in digits 16 and 17" % (k, sum(lines), len(lines)))
            check("case %d but for the last digits" % k, same_numbers(got, want), "\n" + got + "\nR:\n" + want)
            continue
        check("case %d" % k, got.rstrip() == want.rstrip(), "\n" + got + "\nR:\n" + want)
    check("every case is run or listed", seen == set(CASES) | set(NOT_HERE), seen ^ (set(CASES) | set(NOT_HERE)))
    notes.append("cases run %d, not here %d" % (len(CASES), len(NOT_HERE)))


# ---------------------------------------------------------------- help pages

def hilbert(n):
    return mat([1.0 / (i + j + 1) for j in range(n) for i in range(n)], n)


def times(a, b):
    m, k = a.attrs["dim"].data
    n = len(b.data) // k
    return [math.fsum(a.data[i + q * m] * b.data[q + j * k] for q in range(k)) for j in range(n) for i in range(m)]


def pages():
    h9 = hilbert(9)
    q = run("qr", h9)
    check("qr page: rank of h9 is 7", part(q, "rank").data == [7])
    q = run("qr", h9, tol=dbl([1e-10]))
    check("qr page: rank of h9 is 9 at tol 1e-10", part(q, "rank").data == [9])
    y = dbl([i / 10.0 for i in range(1, 10)])
    x = run("qr.solve", h9, y, tol=dbl([1e-10]))
    check("qr page: h9 x = y", near(times(h9, x), y.data, 1e-6))
    x = run("qr.coef", q, y)
    check("qr page: qr.coef", near(times(h9, x), y.data, 1e-6))
    a = mat([1.0, 2.0, 3.0, 4.0, 5.0, 7.0], 3)
    q = run("qr", a)
    qq, r = run("qr.Q", q), run("qr.R", q)
    check("qraux page: Q R = x", near(times(qq, r), a.data, 1e-14))
    check("qraux page: qr.X = x", near(run("qr.X", q), a.data, 1e-14))
    check("qraux page: complete Q", run("qr.Q", q, complete=T).attrs["dim"].data == [3, 3])
    X = hilbert(9)
    X = mat(X.data[:54], 9)
    s = run("svd", X)
    d, u, v = part(s, "d"), part(s, "u"), part(s, "v")
    ud = mat([x * d.data[j] for j in range(6) for x in u.data[9 * j:9 * j + 9]], 9)
    vt = mat([v.data[i + 6 * j] for i in range(6) for j in range(6)], 6)
    check("svd page: X = U D V'", near(times(ud, vt), X.data, 1e-14))
    e = eigen(mat([1.0, -1.0, -1.0, 1.0], 2))
    check("eigen page: 2, 0", near(part(e, "values"), [2.0, 0.0], 1e-15))
    e = eigen(mat([1.0, -1.0, 1.0, 1.0], 2), symmetric=F)
    check("eigen page: 1 +- 1i", part(e, "values").type == "complex" and
          near(part(e, "values"), [1 + 1j, 1 - 1j], 1e-15))
    e = eigen(mat([1.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 1.0], 3))
    check("eigen page: defective, all 1", near(part(e, "values"), [1.0] * 3, 1e-7))
    e = eigen(mat([1.0, 0.0, 0.0, 0.0, 3.0, 2.0, 0.0, 2.0, 3.0], 3))
    check("eigen: 5 1 1", near(part(e, "values"), [5.0, 1.0, 1.0], 1e-14))
    m = mat([5.0, 1.0, 1.0, 3.0], 2)
    c = run("chol", m)
    check("chol page: R'R = m", near([c.data[0] ** 2, c.data[0] * c.data[2], c.data[2] ** 2 + c.data[3] ** 2],
                                    [5.0, 1.0, 3.0], 1e-15))
    x = mat([1.0, 2.0, 3.0, 4.0, 5.0] + [i ** 2.0 for i in range(1, 6)], 5)
    x = mat(x.data + [a + 3 * b for a, b in zip(x.data[:5], x.data[5:])], 5)
    g = [math.fsum(x.data[i * 5 + k] * x.data[j * 5 + k] for k in range(5)) for j in range(3) for i in range(3)]
    n = len(S.warnings)
    c = run("chol", mat(g, 3), pivot=T)
    check("chol page: rank 2, with a warning", c.attrs["rank"].data == [2] and len(S.warnings) == n + 1)
    r = mat([1.0, 0.0, 0.0, 2.0, 1.0, 0.0, 3.0, 1.0, 2.0], 3)
    x = dbl([8.0, 4.0, 2.0])
    check("backsolve page", near(run("backsolve", r, x), [-1.0, 3.0, 1.0], 1e-15))
    check("backsolve page: transpose", near(run("backsolve", r, x, transpose=T), [8.0, -12.0, -5.0], 1e-15))
    x1 = mat([1.0] * 10 + [float(i) for i in range(1, 11)], 10)
    check("kappa page: 15.71, 13.68", near(run("kappa", x1), [15.70590], 1e-6) and
          near(run("kappa", x1, exact=T), [13.67903], 1e-6))
    check("rcond page: hilbert(9)", 0 < run("rcond", h9).data[0] < 1e-11)
    a = mat([1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 10.0], 3)
    check("norm: O I F M 2", [round(run("norm", a, chr_([t])).data[0], 6) for t in "OIFM2"] ==
          [25.0, 19.0, 17.435596, 10.0, 17.412505], [run("norm", a, chr_([t])).data for t in "OIFM2"])


# ---------------------------------------------------------------- own choices

def choices():
    q = run("qr", mat([3.0, 4.0], 2))
    check("row 1, 2: R negative, v below", near(part(q, "qr"), [-5.0, 0.8]) and near(part(q, "qraux"), [1.6]))
    q = run("qr", mat([-3.0, 4.0], 2))
    check("row 1: x1 < 0 gives a positive R", part(q, "qr").data[0] == 5.0)
    q = run("qr", mat([3.0, 4.0], 2), LAPACK=T)
    check("row 2: LAPACK form", near(part(q, "qr"), [-5.0, 0.5]) and near(part(q, "qraux"), [1.6]))
    q = run("qr", mat([1.0, 2.0, 3.0, 4.0], 1))
    check("row 67: one row", part(q, "qraux").data == [1.0, 2.0, 3.0, 4.0])
    q = run("qr", mat([1.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 1.0, 1.0], 3))
    check("row 5: dependent column last", part(q, "pivot").data == [1, 3, 2] and part(q, "rank").data == [2])
    for eps, rank in ((0.9999e-7, 1), (1.0001e-7, 2)):
        q = run("qr", mat([1.0, 0.0, 1.0, eps], 2))
        check("row 5: tol from both sides", part(q, "rank").data == [rank])
    z = diag([0.0, 0.0])
    check("row 71: zeros", part(run("qr", z), "rank").data == [0] and
          part(run("qr", z, tol=dbl([0.0])), "rank").data == [2])
    a = mat([1.0, 2.0, 2.0], 3)
    check("row 73: infinite right-hand side", run("qr.coef", run("qr", a), dbl([1.0, -math.inf, 2.0])).data == [-math.inf]
          and run("qr.coef", run("qr", a), dbl([1.0, None, 2.0])).data == [None])
    c = run("qr.coef", run("qr", mat([1.0, 1.0, 2.0, 2.0], 2, 2, None, ["a", "b"])), dbl([1.0, 1.0]))
    check("row 10: dropped column gives NA", c.data[1] is None and c.attrs["names"].data == ["a", "b"])
    try:
        run("chol", mat([1.0, 2.0, 2.0, 1.0], 2))
    except RError as e:
        check("chol names the order 2", "order 2" in e.message, e.message)
    check("chol(pivot) with NA stops", all(stops(lambda x=x: run("chol", x, pivot=T)) for x in (
        mat([None, 1.0, 1.0, 4.0], 2), diag([4.0, math.nan, 9.0]))))
    c = run("chol", mat([4.0, 2.0, 2.0, 2.0, 1.0, 1.0, 2.0, 1.0, 1.0], 3), pivot=T)
    check("chol(pivot): 0 beyond the rank", c.data == [2.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0] and c.attrs["rank"].data == [1], c.data)
    check("norm: NA before NaN", all(run("norm", mat([1.0, math.nan, None, 2.0], 2), chr_([k])).data == [None] for k in "OIFM"))
    for z in (1e300, 1e-300, 1e200, 1.0):
        x = mat([z * t for t in (4.0, 1.0, 2.0, 1.0, 5.0, 3.0, 2.0, 3.0, 6.0)], 3)
        check("row 78: kappa at scale %g" % z, near(run("kappa", x), [3.999877]))
    for x, u0, v0 in (((3.0, 4.0), -1.0, -0.6), ((-3.0, 4.0), 1.0, -0.6), ((-5.0, 0.0), -1.0, 1.0)):
        w = run("svd", mat(x, 1))
        check("row 79: one row", near(part(w, "u"), [u0]) and near(part(w, "v").data[:1], [v0]))
    w = run("svd", mat([-3.0, 4.0], 2))
    check("row 79: one column", part(w, "v").data == [1.0] and near(part(w, "u"), [-0.6, 0.8]))
    s = mat([2.0, 1.0, 1.0 + 1e-14, 2.0], 2)
    check("row 29: nearly symmetric", near(part(eigen(s), "vectors").data[:2], [0.7071068] * 2))
    e = eigen(mat([0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0], 3))
    v = part(e, "values").data
    check("complex pairs, plus first", any(x.imag > 0 and v[i + 1] == x.conjugate() for i, x in enumerate(v[:-1])))
    check("row 70: LINPACK stops", all(stops(lambda f=f: run(f, two, LINPACK=F)) for f in ("chol", "svd")))
    check("refusals", all(stops(f, NotSupported) for f in (
        lambda: run("svd", RVector("complex", [1j], {"dim": int_([1, 1])})),
        lambda: run("qr", mat([None, 1.0], 2), LAPACK=T),
        lambda: run("qr.fitted", run("qr", two, LAPACK=T), dbl([1.0, 2.0])))))
    b = eigen(mat([1.0 if i == j else 0.0 for j in range(4) for i in range(4)], 4))
    check("equal eigenvalues", part(b, "values").data == [1.0] * 4)


# ---------------------------------------------------------------- the reader's findings, round 1

def pairs_off(A, w):
    """Largest |A v - z v| in units of n eps |A| (columns A, result of eigen())."""
    n = len(A)
    size = max(math.hypot(*map(abs, c)) for c in A)
    v, l, r = part(w, "vectors").data, part(w, "values").data, 0.0
    for j, z in enumerate(l):
        c = v[j * n:j * n + n]
        r = max(r, max(abs(sum(A[k][i] * c[k] for k in range(n)) - z * c[i]) for i in range(n)))
    return r / (n * core.EPS * size)


def round2():
    # 1: triangular but for rounding
    e = eigen(mat([9, 3e-15, -5e-15, 0, 0, 0, 1e-15, 0, 4, -7, -4, -7e-15, -2, -8, 2, 3], 4, 4))
    v = part(e, "vectors").data[8:12]
    v = [x * math.copysign(1.0, v[0]) for x in v]
    check("finding 1: third vector", near(v, [0.040878, -0.953817, 0.081756, 0.286145], 1e-6), v)
    R = random.Random(11)
    worst, level, seen = 0.0, core.level, [0, 0]
    for t in range(600):
        n = R.choice([3, 4, 5, 6, 8, 10])
        x = 10.0 ** R.choice([-100, -30, -17, -16, -15, -14, -12, -10, -8, -6, -4, -2])
        num = R.choice([lambda: float(R.randint(-9, 9)), lambda: R.gauss(0, 1)])
        A = [[num() if i <= j else R.choice([0.0, num() * x]) for i in range(n)] for j in range(n)]
        worst = max(worst, pairs_off(A, eigen(mat(sum(A, []), n), symmetric=F)))
    check("finding 1: 600 nearly triangular matrices within the bound", worst <= 10.0, worst)
    notes.append("nearly triangular: largest residual %.2g n eps |A|" % worst)
    # row 80: scaling helps where it should: A = D^-1 M D has the values of M
    for t in range(60):
        n = R.randint(3, 7)
        M = [[R.gauss(0, 1) for _ in range(n)] for _ in range(n)]
        p = [2.0 ** R.randint(-20, 20) for _ in range(n)]
        A = [[M[j][i] * p[j] / p[i] for i in range(n)] for j in range(n)]
        a, b = [part(eigen(mat(sum(Z, []), n), symmetric=F, **ONLY), "values").data for Z in (A, M)]
        check("row 80: badly scaled", all(min(abs(x - y) for y in b) <= 1e-9 * abs(x) for x in a), (a, b))
        check("row 81: badly scaled, residual", pairs_off(A, eigen(mat(sum(A, []), n), symmetric=F)) <= 10.0)
    # row 82: matrices that a step with the usual shifts leaves as they are
    for n in (3, 4, 5, 6, 9, 16):
        A = [[float(i == (j + 1) % n) for i in range(n)] for j in range(n)]
        e = eigen(mat(sum(A, []), n))
        check("row 82: cycle of %d" % n, pairs_off(A, e) <= 10.0 and
              all(abs(abs(z) - 1.0) < 1e-13 for z in part(e, "values").data))
    # 3: many empty columns; every function that takes a matrix
    q0 = run("qr", mat([], 0, 2))
    check("finding 3: qr.X", stops(lambda: run("qr.X", q0, ncol=int_([2147483647]))))
    check("finding 3: a small ncol works", run("qr.X", q0, ncol=int_([5])).attrs["dim"].data == [0, 5])
    wide = mat([], 0, 2147483647)
    for f in BUILTINS:
        k = next(x for x in FORMALS[f].formals)
        try:
            run(f, **{k: wide}, **({"y": dbl([])} if "y" in FORMALS[f].formals else {}))
            ok = f == "is.qr" or f == "norm"
        except (RError, NotSupported):
            ok = True
        check("finding 3: 0 x 2147483647 in " + f, ok)
    check("finding 3: as y", stops(lambda: run("qr.coef", q0, wide)) and stops(lambda: run("qr.fitted", q0, wide)))
    q, y = run("qr", mat([1.0, 1.0, 1.0, 1.0, 2.0, 3.0, 4.0, 6.0], 4)), dbl([1.0, 3.0, 2.0, 5.0])
    check("k below 0 stops", all(stops(lambda k=k: run("qr.fitted", q, y, k=dbl([k]))) for k in (-1.0, -2.0)))
    for z in (1e155, 1e200, 1e300, 1e307):
        for x in ([z, 1.0], [1.0, z], [1.0, 1.0 / z]):
            check("row 92: kappa %g" % z, all(abs(run("kappa", diag(x), **o).data[0] / z - 1.0) < 1e-12 for o in
                                              ({}, {"exact": T}, {"LINPACK": F}, {"method": chr_(["direct"])})))
    # the examples of the qr page that were missing
    A = mat([2.0, 1.0, 1.0, 3.0, 1.0, 4.0, 2.0, 2.0, 7.0], 3)
    q, w = run("qr", A), [1.3636364, -1.1818182, 0.9090909]
    b = dbl([1.0, 2.0, 3.0])
    check("row 93: solve.qr", near(run("solve.qr", q, b), w) and near(run("solve.qr", run("qr", A, LAPACK=T), b), w)
          and near(times(A, run("solve.qr", q)), diag([1.0] * 3).data, 1e-14))
    check("row 93: solve.qr stops", stops(lambda: run("solve.qr", A, b)) and
          stops(lambda: run("solve.qr", run("qr", mat([1.0, 2.0, 3.0, 2.0, 4.0, 6.0], 3)), b)) and
          stops(lambda: run("solve.qr", run("qr", mat([1.0, 1.0, 1.0, 1.0, 2.0, 4.0], 3)))))
    check("row 93: is.qr", [run("is.qr", x).data[0] for x in (q, A, NULL, RList([], {"class": chr_(["qr"])}),
          RVector("double", [1.0], {"class": chr_(["qr"])}), RFunction())] == [True, False, False, True, False, False])
    check("row 93: as.qr", stops(lambda: run("as.qr", A)) and stops(lambda: run("as.qr", q)))
    df = lambda *c: RList(list(c), {"names": chr_(["u", "v"][:len(c)]), "class": chr_(["data.frame"]), "row.names": int_([1, 2, 3])})
    for f in ("qr.coef", "qr.solve", "solve.qr"):
        r = run(f, q, df(b, dbl([4.0, 5.0, 7.0])))
        check("row 94: " + f, near(r, w + [3.727273, -2.363636, 1.818182]) and list(r.attrs) == ["dim"])
        r = run(f, run("qr", b), df(b, dbl([2.0, 4.0, 6.0])))
        check("row 94: one column, " + f, near(r, [1.0, 2.0]) and not r.attrs)
    # Hermitian matrices
    e = eigen(mat([0j, 1j, -1j, 0j], 2, type="complex"))
    check("eigen page: Hermitian", near(part(e, "values"), [1.0, -1.0], 1e-15) and part(e, "values").type == "double")
    worst = [0.0, 0.0]
    for t in range(250):
        n, z = R.randint(1, 30 if t % 25 == 0 else 7), R.choice([1.0, 1.0, 1e200, 1e-200])
        num = R.choice([lambda: float(R.randint(-2, 2)) * z, lambda: R.gauss(0, 1) * z])
        A = [[complex(num(), num()) for _ in range(n)] for _ in range(n)]
        A = [[A[j][i] if i > j else A[i][j].conjugate() if i < j else complex(A[i][i].real) for i in range(n)] for j in range(n)]
        if not any(map(any, A)):
            continue
        e = eigen(mat(sum(A, []), n, type="complex"))
        v, l = part(e, "vectors").data, part(e, "values").data
        V = [v[j * n:j * n + n] for j in range(n)]
        worst[0] = max(worst[0], pairs_off(A, e))
        worst[1] = max(worst[1], max(abs(sum(x.conjugate() * y for x, y in zip(p, q)) - (i == j)) for i, p in enumerate(V)
                                     for j, q in enumerate(V)) / (n * core.EPS))
        check("Hermitian: descending", l == sorted(l, reverse=True))
        only = part(eigen(mat(sum(A, []), n, type="complex"), **ONLY), "values").data
        check("Hermitian: values alone", near([x / z for x in only], [x / z for x in l], 1e-12))
    check("bound of Hermitian eigen", max(worst) <= 10.0, worst)
    notes.append("Hermitian: residual %.2g, orthogonality %.2g n eps" % tuple(worst))
    check("a complex matrix that isn't Hermitian is refused", stops(lambda: eigen(mat([1j, 2.0 + 0j, 1.0 + 0j, 0j], 2, type="complex")), NotSupported))
    check("Hermitian: NA stops", stops(lambda: eigen(mat([1 + 0j, None, 1j, 0j], 2, type="complex"))))


# ---------------------------------------------------------------- odd arguments

def odd_values():
    nan, inf = math.nan, math.inf
    f = factor([1, 2], ["a", "b"])
    df = lambda *c: RList(list(c), {"names": chr_(["a", "b"][:len(c)]), "class": chr_(["data.frame"]),
                                    "row.names": int_([1, 2])})
    shapes = [mat([], 0, 0), mat([], 0, 2), mat([], 2, 0), mat([1.0, 2.0, 3.0, 4.0], 2), mat([nan, 1.0, 2.0, 3.0], 2),
              mat([None, 1.0, 2.0, 3.0], 2), mat([inf, 1.0, -inf, 3.0], 2), mat([1e308] * 4, 2), mat([1e308, -1e308, 1e308, 1e308], 2),
              mat([5e-324] * 4, 2), mat([1e-308, 1e308, 1e-300, 1e300], 2), mat([True, None, False, True], 2, type="logical"),
              mat([0.0] * 6, 2), mat([-0.0] * 4, 2), mat(["1", "x", None, "3"], 2, type="character"),
              mat([1j, None, 2j, 3j], 2, type="complex"), RVector("double", [1.0] * 8, {"dim": int_([2, 2, 2])}),
              RVector("double", [1.0] * 2, {"dim": int_([2])}), mat([1.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, -1.0, 1.0], 3)]
    scalars = [make(d) for make, ds in (
        (dbl, ([], [None], [nan], [inf], [-inf], [0.0], [1.0], [-1.0], [2.5], [1e300], [1e-320], [1.0, 2.0], [3e9])),
        (lgl, ([], [None], [True], [False], [True, False])), (int_, ([], [None], [0], [2], [2147483647])),
        (chr_, ([], [None], [""], ["a"], ["TRUE"], ["O"], ["2"], ["I"], ["1e999"], ["0x"], ["é"], ["O", "I"]))) for d in ds]
    scalars.append(RVector("complex", [1 + 1j]))
    fake = RList([dbl([1.0])], {"class": chr_(["qr"]), "names": chr_(["qr"])})
    good_qr = run("qr", mat([1.0, 2.0, 3.0, 5.0], 2))
    broken = []
    for i in range(4):
        for x in (NULL, dbl([]), dbl([nan]), chr_(["a"]), int_([9]), int_([-1]), RList([])):
            d = list(good_qr.data)
            d[i] = x
            broken.append(RList(d, good_qr.attrs))
    lists = [RList([]), RList([dbl([1.0]), dbl([2.0])]), RList([chr_(["a"]), NULL]), RList([RFunction()]),
             RList([dbl([1.0])] * 4, {"dim": int_([2, 2])}), df(), df(dbl([1.0, 2.0]), dbl([2.0, 5.0])), df(f, dbl([1.0, None])),
             df(chr_(["a", "b"]), dbl([1.0, 2.0])), RList([], {"class": chr_(["qr"])}), fake, good_qr]
    return [NULL, RFunction(), REnvironment(), f] + shapes + scalars + lists + broken


def odd():
    odds = odd_values()
    q, a, y = run("qr", mat([1.0, 2.0, 3.0, 5.0], 2)), mat([4.0, 1.0, 1.0, 3.0], 2), dbl([1.0, 2.0])
    tally = {"value": 0, "RError": 0, "NotSupported": 0}
    broke = {}
    for name in BUILTINS:
        formals = [f for f in FORMALS[name].formals if f != "..."]
        usual = {k: v for k, v in (("qr", q), ("a", q if name == "solve.qr" else a), ("b", y), ("x", a), ("y", y), ("r", a), ("l", a), ("z", a)) if k in formals}
        if name in ("backsolve", "forwardsolve"):
            usual["x"] = y
        tries = [{**usual, k: v} for k in formals for v in odds]
        firsts = [k for k in formals if k in usual]
        if len(firsts) > 1:
            tries += [{**usual, firsts[0]: v, firsts[1]: w} for v in odds for w in odds]
        for t in tries:
            try:
                run(name, **t)
                tally["value"] += 1
            except (RError, NotSupported) as e:
                tally[type(e).__name__] += 1
            except Exception as e:
                broke.setdefault((name, repr(e)[:80]), {k: getattr(v, "data", v) for k, v in t.items()})
    for k, v in broke.items():
        print("   ", k, str(v)[:200])
    check("no Python exception for odd arguments", not broke, len(broke))
    notes.append("odd arguments: %s" % tally)


# ---------------------------------------------------------------- accuracy

def accuracy():
    """Residuals in units of n eps |A|, |A| the largest column length; bound 10 (DESIGN)."""
    R = random.Random(5)
    worst = {}

    def see(k, x):
        worst[k] = max(worst.get(k, 0.0), x)
    mul = lambda A, B: [[math.sumprod(r, c) for r in zip(*A)] for c in B]
    turned = lambda A: [list(r) for r in zip(*A)]
    off = lambda A, B: max(abs(x - y) for a, b in zip(A, B) for x, y in zip(a, b))
    size = lambda A: max(math.hypot(*c) for c in A) or 1.0
    unit = lambda n: [[float(i == j) for i in range(n)] for j in range(n)]
    for t in range(400):
        m, n = R.randint(1, 14), R.randint(1, 14)
        g = R.choice([lambda: R.gauss(0, 1), lambda: float(R.randint(-3, 3)), lambda: R.gauss(0, 1) * 1e200,
                      lambda: R.gauss(0, 1) * 1e-300])
        A = [[g() for _ in range(m)] for _ in range(n)]
        if n > 2 and R.random() < .3:
            A[2] = [x + y for x, y in zip(A[0], A[1])]
        e = core.EPS * max(m, n)
        v = mat([x for c in A for x in c], m)
        for o in ({}, {"LAPACK": T}):
            f = run("qr", v, **o)
            piv = part(f, "pivot").data
            Q = [run("qr.Q", f).data[j * m:j * m + m] for j in range(min(m, n))]
            r = run("qr.R", f).data
            k = min(m, n)
            B = mul(Q, [r[j * k:j * k + k] for j in range(n)])
            see("qr residual", off(B, [A[j - 1] for j in piv]) / e / size(A))
            see("qr orthogonality", off(mul(turned(Q), Q), unit(k)) / e)
        s = run("svd", v)
        d, k = part(s, "d").data, min(m, n)
        U = [part(s, "u").data[j * m:j * m + m] for j in range(k)]
        V = [part(s, "v").data[j * n:j * n + n] for j in range(k)]
        B = mul([[x * w for x in c] for c, w in zip(U, d)], turned(V))
        see("svd residual", off(B, A) / e / size(A))
        see("svd orthogonality", max(off(mul(turned(U), U), unit(k)), off(mul(turned(V), V), unit(k))) / e)
        A = [[g() for _ in range(n)] for _ in range(n)]
        Y = [[A[max(i, j)][min(i, j)] for i in range(n)] for j in range(n)]
        w = eigen(mat([x for c in Y for x in c], n), symmetric=T)
        l = part(w, "values").data
        V = [part(w, "vectors").data[j * n:j * n + n] for j in range(n)]
        see("symmetric residual", off(mul(Y, V), [[x * z for x in c] for c, z in zip(V, l)]) / e / size(Y))
        see("symmetric orthogonality", off(mul(turned(V), V), unit(n)) / e)
        check("descending", l == sorted(l, reverse=True))
        w = eigen(mat([x for c in A for x in c], n), symmetric=F)
        l = part(w, "values").data
        V = [part(w, "vectors").data[j * n:j * n + n] for j in range(n)]
        r = 0.0
        for c, z in zip(V, l):
            for i in range(n):
                r = max(r, abs(sum(A[j][i] * c[j] for j in range(n)) - z * c[i]))
        see("general residual", r / e / size(A))
        see("general length", max(abs(math.hypot(*map(abs, c)) - 1.0) for c in V) / e)
    for k, x in worst.items():
        check("bound of " + k, x <= 10.0, x)
    notes.append("largest, in units of n eps |A|: " + ", ".join("%s %.2g" % t for t in worst.items()))


def round3():
    import repeated
    flat = lambda A: mat([float(A[i][j]) for j in range(len(A)) for i in range(len(A))], len(A))
    cols = lambda A: [list(map(float, c)) for c in zip(*A)]
    # finding 1: the reader's matrices with R's values
    for d, want in (([-2, 3, 6, 6, 0, 1, 0, 0, 0, 0, 1, 0, -3, 3, 6, 7], [4, 1, 1, 1]),
                    ([-2, 2, 1, 3, -9, 7, 3, 9, 9, -6, -2, -9, 6, -4, -2, -5], [-5, 1, 1, 1]),
                    ([2, -1, -4, -3, -5, 6, 20, 15, -1, 1, 5, 3, 3, -3, -12, -8], [2, 1, 1, 1])):
        A = [list(map(float, d[j * 4:j * 4 + 4])) for j in range(4)]
        e = eigen(mat(sum(A, []), 4))
        check("finding 1: %s" % d, max(abs(x - y) for x, y in zip(part(e, "values").data, want)) < 1e-6 and
              pairs_off(A, e) <= 10.0, part(e, "values").data)
    # rows 98-100, 107: families of repeated values
    top = 0.0
    for name, (stopped, worst, _) in repeated.study(250 // FEW, 3).items():
        check("row 98: %s ends" % name, stopped == 0, stopped)
        check("row 99: %s, residual" % name, worst <= 10.0, worst)
        top = max(top, worst)
    notes.append("repeated values: largest residual %.2g n eps |A|" % top)
    # row 99: vectors that were wrong without a word before round 3
    for A in ([[55, -16, -8, 20], [110, -29, -12, 40], [-80, 22, 11, -30], [-90, 28, 16, -33]],
              [[7, 6, -6], [-2, -1, 2], [4, 4, -3]], [[-2, -4, 2], [2, 4, -1], [-4, -4, 4]]):
        check("row 99: %s" % A, pairs_off(cols(A), eigen(flat(A))) <= 10.0)
    R = random.Random(3)
    num = lambda: complex(R.gauss(0, 1), R.gauss(0, 1))
    for _ in range(300):                        # both unknowns, regular and singular
        a, b, u, v = num(), num(), num(), num()
        c, d = (num(), num()) if R.random() < .5 else (2 * a, 2 * b)
        x, y = core.two_unknowns(a, b, c, d, a * u + b * v, c * u + d * v, 1e-16)
        check("row 99: two unknowns", abs(a * x + b * y - a * u - b * v) + abs(c * x + d * y - c * u - d * v) < 1e-13)
    # row 100: work that is wrong doesn't leave
    keep = core.schur_vector
    core.schur_vector = lambda h, v, k, floor: ([1.0] * (k + 1), [0.0] * (k + 1))
    try:
        check("row 100", stops(lambda: eigen(mat([1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 10.0], 3))))
    finally:
        core.schur_vector = keep
    # row 106: values alone are the values
    for _ in range(80):
        n = R.randint(3, 9)
        A = [[R.gauss(0, 1) for _ in range(n)] for _ in range(n)]
        a, b = core.real_eigen(A)[0], core.real_eigen(A, False)[0]
        check("row 106", all(min(math.dist(x, y) for y in b) < 1e-9 for x in a))
    # row 45: R's numbers (check/report-2.md, observed3/)
    for f, x, o, want in (
            ("kappa", mat([1.0, 0.0, 100.0, 4.0], 2), {"triangular": T}, 2529.92380952),):
        check("%s %s" % (f, x.data), near(run(f, x, **o), [want], 1e-7), run(f, x, **o).data)


def round4():
    """The seven points of ANSWERS.md, after round 3."""
    R = random.Random(41)
    nan, inf = math.nan, math.inf
    flat = lambda C: mat(sum(C, []), len(C[0]), len(C))

    def leads(v):                               # the rule in words, written apart from core.py
        top = max(abs(x) for x in v)
        x = [x for x in v if abs(x) >= top * (1 - 1e-8)][0]
        return x.imag == 0 and x.real > 0 if isinstance(x, complex) else x > 0
    split_up = lambda v: [v.data[i:i + v.attrs["dim"].data[0]] for i in range(0, len(v.data), v.attrs["dim"].data[0])]
    num = lambda: R.choice([float(R.randint(-3, 3)), R.gauss(0, 1)])
    # point 1
    for t in range(400):
        n = R.randint(3, 9)
        A = [[num() for _ in range(n)] for _ in range(n)]
        Y = [[A[max(i, j)][min(i, j)] for i in range(n)] for j in range(n)]
        H = [[complex(Y[j][i], 0.0 if i == j else A[i][j] if i < j else -A[j][i]) for i in range(n)] for j in range(n)]
        for name, M, C in (("symmetric", flat(Y), Y), ("general", flat(A), A),
                           ("Hermitian", mat(sum(H, []), n, type="complex"), H)):
            e = eigen(M)
            check("point 1: " + name, all(map(leads, split_up(part(e, "vectors")))), M.data)
            check("point 1: pairs stay pairs, " + name, pairs_off(C, e) <= 10.0)
        m = R.randint(2, 9)
        B = [[num() for _ in range(m)] for _ in range(n)]
        s, l = run("svd", flat(B)), run("La.svd", flat(B))
        U, V, d = split_up(part(s, "u")), split_up(part(s, "v")), part(s, "d").data
        check("point 1: svd", all(map(leads, U)), B)
        size = max(math.hypot(*c) for c in B) or 1.0
        check("point 1: v follows u", all(abs(math.fsum(d[k] * U[k][i] * V[k][j] for k in range(len(d))) - B[j][i])
                                          <= 10 * max(m, n) * core.EPS * size for i in range(m) for j in range(n)))
        only = run("svd", flat(B), nu=int_([0]))
        check("point 1: v without u", part(only, "v").data == part(s, "v").data and "u" not in only.attrs["names"].data)
        vt = split_up(part(l, "vt"))
        check("point 1: La.svd", [list(c) for c in zip(*vt)] == V and part(l, "u").data == part(s, "u").data)
    check("point 1: entries equal but for rounding", core.leader([0.5, 1.0 - 1e-9, 1.0]) == 1 and core.leader([0.5, 1.0 - 1e-7, 1.0]) == 2)
    v = part(eigen(mat([0.0, 1.0, 1.0, 1.0, 0.0, 1.0, 1.0, 1.0, 0.0], 3)), "vectors").data
    check("point 1: a vector of equal entries", near(v[:3], [3 ** -0.5] * 3, 1e-15))
    e = eigen(mat([0.0, 1.0, -1.0, 0.0], 2))   # complex, size 2: row 110
    check("row 110: size 2", near(part(e, "vectors"), [0.5 ** 0.5, -0.5 ** 0.5 * 1j, 0.5 ** 0.5, 0.5 ** 0.5 * 1j], 1e-15), part(e, "vectors").data)
    e = eigen(mat([2.0, 1.0, 1.5, 2.0], 2))
    check("row 34: size 2 as in case 23", near(part(e, "vectors"), [0.7745967, 0.6324555, -0.7745967, 0.6324555]))
    check("row 111: no -0", all(str(x) != "-0.0" for x in core.opposite([0.0, -0.0, 1.0])))
    # point 2
    check("point 2: diag(3)", part(eigen(diag([1.0] * 3)), "vectors").data == [0, 0, 1, 0, 1, 0, 1, 0, 0])
    e = eigen(diag([3.0, 5.0, 3.0, -1.0]))
    check("point 2: ties", part(e, "values").data == [5, 3, 3, -1] and
          [c.index(1.0) for c in split_up(part(e, "vectors"))] == [1, 2, 0, 3])
    e = eigen(mat([complex(x) for x in diag([3.0, 5.0, 3.0]).data], 3, type="complex"))
    check("point 2: Hermitian", [c.index(1.0) for c in split_up(part(e, "vectors"))] == [1, 2, 0])
    # point 3: exactly 0 counts as positive.  A = its own inverse's inverse: A^-1 (1,1,1)/3 holds a 0
    seen = []
    solve = lambda x: [x[0] - x[1], x[1], x[2]]
    back_ = lambda s: (seen.append(s[:]), [s[0], s[1] - s[0], s[2]])[1]
    core.inverse_norm(3, solve, back_)
    check("point 3: sign of 0", seen[0] == [1.0, 1.0, 1.0], seen)
    for t in range(300):                        # an estimate from below, never far off
        n = R.randint(1, 6)
        A = [[num() for _ in range(n)] for _ in range(n)]
        s = core.LuSolver(A)
        if s.singular:
            continue
        inv = [s.solve(c) for c in core.unit(n)]
        for o, k in (("O", core.norm_one(A) * core.norm_one(inv)),
                     ("I", core.norm_one(core.turned(A, n)) * core.norm_one(core.turned(inv, n)))):
            q = run("rcond", flat(A), chr_([o])).data[0] * k
            check("point 3: rcond " + o, 1 - 1e-6 <= q <= 10 or k > 1e12, (A, q))
    # point 4
    def true_inf(rows):                         # rows of a triangle or full matrix
        n = len(rows)
        inv = core.turned([core.LuSolver([list(c) for c in zip(*rows)]).solve(c) for c in core.unit(n)], n)
        return max(math.fsum(map(abs, r)) for r in rows) * max(math.fsum(map(abs, r)) for r in inv)
    for t in range(300):
        n = R.randint(1, 6)
        A = [[num() + (4.0 if i == j else 0.0) for i in range(n)] for j in range(n)]
        for w in "UL":
            tri = [[A[j][i] if (i <= j if w == "U" else i >= j) else 0.0 for j in range(n)] for i in range(n)]
            if any(tri[i][i] == 0 for i in range(n)):
                continue
            o = dict(norm=chr_(["I"]), method=chr_(["direct"]), triangular=T, uplo=chr_([w]))
            k, x = run("kappa", flat(A), **o).data[0], true_inf(tri)
            check("point 4: triangle " + w, x / 10 <= k <= x * (1 + 1e-9), (A, k, x))
            turned_ = run("kappa", mat(sum(tri, []), n), **{**o, "norm": chr_(["O"]), "uplo": chr_(["L" if w == "U" else "U"])})
            check("point 4: is the 1-norm of the turned one", near([k], turned_.data, 1e-12))
            check("point 4: the other side isn't read", run("kappa", flat([list(c) for c in zip(*tri)]), **o).data == [k])
        m = n + R.randint(0, 3)
        B = flat([[num() for _ in range(m)] for _ in range(n)])
        q = run("qr", B)
        if part(q, "rank").data[0] < n:
            continue
        r = run("qr.R", q).data
        x = true_inf([[r[j * n + i] for j in range(n)] for i in range(n)])
        k = run("kappa", B, norm=chr_(["I"])).data[0]
        check("point 4: kappa I", x / 10 <= k <= x * (1 + 1e-6), (B.data, k, x))
        check("point 4: of the qr", run("kappa", q, norm=chr_(["I"])).data == [k])
    x1 = mat([1.0] * 10 + [float(i) for i in range(1, 11)], 10)
    r = run("qr.R", run("qr", x1)).data         # by hand: |R| |R^-1| for R = (a b; 0 c)
    a, b, c = r[0], r[2], r[3]
    want = (abs(a) + abs(b)) * max(1 / abs(a) + abs(b / (a * c)), 1 / abs(c))
    k = run("kappa", x1, norm=chr_(["I"])).data[0]
    check("point 4: cbind(1, 1:10), an estimate from below", want / 3 <= k <= want * (1 + 1e-12), (k, want))
    for t in range(200):                        # wide
        m = R.randint(1, 4)
        n = m + R.randint(1, 3)
        C = [[num() for _ in range(m)] for _ in range(n)]
        B = flat(C)
        q = run("qr", B)
        a, b = run("kappa", B, exact=T).data[0], run("kappa", q, exact=T).data[0]
        check("point 4: wide, exact", a > 1e7 and b > 1e7 or abs(a - b) <= 1e-8 * a, (C, a, b))
        if a < 1e6:
            for o in ({}, {"norm": chr_(["I"])}, {"LINPACK": F}, {"norm": chr_(["I"]), "LINPACK": F}):
                k = run("kappa", q, **o).data[0]
                check("point 4: wide", a / (20 * m) <= k <= a * 20 * m, (C, a, k))
    # point 5
    for k in "OIFM2":
        for d, w in (([1.0, nan, None, 2.0], None), ([1.0, nan, 3.0, 2.0], nan), ([1.0, None, 3.0, 2.0], None)):
            check("point 5: norm %s %s" % (k, d), repr(run("norm", mat(d, 2), chr_([k])).data) == repr([w]))
    for x in (nan, None, inf, -inf):
        check("point 5: chol, upper", stops(lambda: run("chol", mat([4.0, 1.0, x, 3.0], 2), pivot=T)) and
              stops(lambda: run("chol", mat([x, 1.0, 1.0, 3.0], 2), pivot=T)))
        check("point 5: chol, lower isn't read", run("chol", mat([4.0, x, 2.0, 3.0], 2), pivot=T).attrs["rank"].data == [2])
    # point 6
    for t in range(150):
        n, k = R.randint(2, 7), R.randint(1, 3)
        if k >= n:
            continue
        B = [[float(R.randint(-4, 4)) for _ in range(k)] for _ in range(n)]
        G = [[math.fsum(x * y for x, y in zip(p, q)) for p in B] for q in B]
        if not any(map(any, G)):
            continue
        c = run("chol", flat(G), pivot=T)
        rank, p, C = c.attrs["rank"].data[0], c.attrs["pivot"].data, split_up(c)
        check("point 6: rows beyond the rank", rank <= k and not any(x for col in C for x in col[rank:]))
        check("point 6: R'R = A[p, p]", all(abs(math.fsum(x * y for x, y in zip(C[i], C[j])) - G[p[i] - 1][p[j] - 1]) <
                                            1e-12 * max(map(max, G)) for i in range(n) for j in range(n)))
    c = run("chol", diag([0.0] * 3), pivot=T)
    check("point 6: rank 0", c.data == [0.0] * 9 and c.attrs["rank"].data == [0])
    # point 7
    q, y = run("qr", mat([1.0, 1.0, 1.0, 1.0, 2.0, 4.0], 3)), dbl([1.0, 2.0, 5.0])
    for k in (-1e-9, -0.5, -1.0, -7.0, -1e300, -inf):
        check("point 7: k = %g" % k, stops(lambda: run("qr.fitted", q, y, k=dbl([k]))))
    check("point 7: k = 0", run("qr.fitted", q, y, k=dbl([0.0])).data == y.data)

    # row 112, and the same elsewhere: rows and columns of very different size
    e = run("svd", mat([1.0, 7.5e-201, 2.5e-201, -6.25e-201, -1.0, 2.25e-200, -2e-200, -2.25e-200,
                        1.0, -2.5e-201, -7.5e-201, -1.5e-200, 1.0, 5e-201, -8.75e-201, 2.5e-201], 4))
    check("row 112: the matrix that didn't end", near(part(e, "d").data[:1], [2.0], 1e-15))
    check("row 112: a small value stays", part(run("svd", diag([1.0, 1e-300, 1.0])), "d").data == [1.0, 1.0, 1e-300])
    small = [1.0, 1.0, 1e-100, 1e-150, 1e-160, 1e-200, 1e-290, 1e-300, 1e-310, 1e-320, 0.0]
    for t in range(1500):
        n, m = R.randint(2, 6), R.randint(2, 6)
        p, q = [R.choice(small) for _ in range(9)], [R.choice(small) for _ in range(9)]
        both = R.random() < .5
        g = R.choice([lambda: float(R.randint(-4, 4)), lambda: R.gauss(0, 1)])
        B = [[g() * p[i] * (q[j] if both else 1.0) for i in range(m)] for j in range(n)]
        try:
            s = run("svd", flat(B))
        except RError as x:
            check("row 112: svd ends", False, (x.message, B))
            continue
        U, V, d = split_up(part(s, "u")), split_up(part(s, "v")), part(s, "d").data
        z = max(max(map(abs, c)) for c in B)
        if z > 1e-280:
            check("row 112: residual", all(abs(math.fsum(d[k] * U[k][i] * V[k][j] for k in range(len(d))) - B[j][i])
                                           <= 10 * max(m, n) * core.EPS * z * m for i in range(m) for j in range(n)), B)
        check("row 112: orthogonal", all(abs(math.fsum(x * y for x, y in zip(W[i], W[j])) - (i == j)) < 1e-13
                                         for W in (U, V) for i in range(len(W)) for j in range(len(W))), B)
        A = [[g() * p[i] * (q[j] if both else 1.0) for i in range(n)] for j in range(n)]
        Y = [[A[max(i, j)][min(i, j)] for i in range(n)] for j in range(n)]
        for name, C, o in (("symmetric", Y, T), ("general", A, F))[:1 if n == 2 else 2]:
            try:
                e = eigen(flat(C), symmetric=o)
                if max(max(map(abs, c)) for c in C) > 1e-280:
                    check("row 112: eigen, " + name, pairs_off(C, e) <= 10.0, C)
            except RError as x:
                check("row 112: eigen ends, " + name, False, (x.message, C))
            for f, o2 in (("kappa", {}), ("kappa", {"exact": T}), ("kappa", {"norm": chr_(["I"])}), ("rcond", {})):
                try:
                    run(f, flat(C), **o2)
                except RError as x:
                    check("row 112: " + f, False, (x.message, C))


def round5():
    """Rows 115-126 and the findings of the reader's fourth report."""
    R = random.Random(55)
    flat = lambda A: mat([float(A[i][j]) for j in range(len(A)) for i in range(len(A))], len(A))
    flat = lambda C: mat(sum(C, []), len(C[0]), len(C))
    split_up = lambda v: [v.data[i:i + v.attrs["dim"].data[0]] for i in range(0, len(v.data), v.attrs["dim"].data[0])]
    # rows 115-117: tridiagonal matrices alone, against the definition and against their Sturm count
    def below(d, e, x):                         # number of values below x
        q, k = 1.0, 0
        for i, a in enumerate(d):
            q = a - x - (e[i - 1] ** 2 / q if i else 0.0)
            q = q or -1e-300
            k += q < 0
        return k
    kinds = {"plain": lambda n: ([R.gauss(0, 1) for _ in range(n)], [R.gauss(0, 1) for _ in range(n - 1)]),
             "whole": lambda n: ([float(R.randint(-2, 2)) for _ in range(n)], [float(R.randint(-1, 1)) for _ in range(n - 1)]),
             "second differences": lambda n: ([2.0] * n, [-1.0] * (n - 1)),
             "equal, weak ties": lambda n: ([1.0] * n, [R.choice([0.0, 1e-17, 1e-9, 1e-3]) for _ in range(n - 1)]),
             "graded": lambda n: ([10.0 ** -i for i in range(n)], [10.0 ** -i / 3 for i in range(n - 1)]),
             "near pairs": lambda n: ([abs(i - n // 2) + 0.0 for i in range(n)], [1.0] * (n - 1)),
             "zero": lambda n: ([0.0] * n, [0.0] * (n - 1))}
    worst = {}
    for t in range(420):
        k = list(kinds)[t % len(kinds)]
        n = R.choice([1, 2, 3, 4, 5, 7, 8, 13, 24, 25, 40])
        d, e = kinds[k](n)
        x, z = core.tri_eigen(d, e)
        y, ends = core.tri_eigen(d, e, False)
        size = max(map(abs, d + e)) or 1.0
        u = n * core.EPS
        check("row 116: values alone, " + k, all(abs(a - b) <= 10 * u * size for a, b in zip(x, y)))
        check("row 115: ascending, " + k, x == sorted(x) and y == sorted(y) and len(x) == len(y) == n)
        off = max(abs(d[i] * v[i] + (e[i - 1] * v[i - 1] if i else 0.0) + (e[i] * v[i + 1] if i < n - 1 else 0.0) - a * v[i])
                  for a, v in zip(x, z) for i in range(n)) / size / u
        cross = max(abs(math.sumprod(z[i], z[j]) - (i == j)) for i in range(n) for j in range(i + 1)) / u
        worst["residual"], worst["orthogonality"] = max(worst.get("residual", 0), off), max(worst.get("orthogonality", 0), cross)
        check("row 115: residual, " + k, off <= 10, off)
        check("row 115: orthogonal, " + k, cross <= 10, cross)
        for i, a in enumerate(x):               # the count from outside puts value i in its place
            w = 20 * u * size
            check("row 115: count, " + k, below(d, e, a - w) <= i < below(d, e, a + w), (i, a))
    notes.append("tridiagonal, torn to size 1: residual %.2g, orthogonality %.2g n eps" % (worst["residual"], worst["orthogonality"]))
    n = 12
    x = part(eigen(mat([{0: 2.0, 1: -1.0}.get(abs(i - j), 0.0) for i in range(n) for j in range(n)], n)), "values").data
    check("row 115: 2 - 2 cos(k pi / 13)", near(x, [2 - 2 * math.cos(k * math.pi / 13) for k in range(n, 0, -1)], 1e-14))
    # rows 118, 119: no column used
    none, one = run("qr", mat([0.0, 0.0], 2)), run("qr", mat([1.0, 2.0], 2))
    empty = run("qr", mat([], 2, 0))
    odd_ = [dbl([1.0, None]), dbl([1.0, math.nan]), dbl([math.nan, None]), dbl([1.0, math.inf]), int_([1, None]), lgl([True, None]),
            RVector("double", [1.0, None], {"names": chr_(["u", "v"])}), mat([1.0, None, math.nan, 2.0], 2, 2, None, ["a", "b"])]
    for y in odd_:
        for q in (none, empty):
            v = run("qr.resid", q, y)
            check("row 118: as given", v.type == y.type and str(v.data) == str(y.data) and v.attrs == y.attrs)
        check("row 118: rank 1 stops", stops(lambda: run("qr.resid", one, y)))
        for q in (none, empty, one):
            check("row 119: fitted stops", stops(lambda: run("qr.fitted", q, y)) and stops(lambda: run("qr.fitted", q, y, k=int_([0]))))
    check("row 118: length", run("qr.resid", none, dbl([1.0])).data == [1.0] and stops(lambda: run("qr.resid", one, dbl([1.0]))))
    v = run("qr.fitted", one, int_([1, 2]), k=int_([0]))
    check("row 119: numbers", v.type == "double" and v.data == [1.0, 2.0])
    # row 120: attributes
    q = run("qr", mat([1.0] * 4 + [1.0, 2.0, 3.0, 4.0], 4))
    data = [3.0, 1.0, 4.0, 1.0]
    for a in ({"tsp": dbl([1.0, 4.0, 1.0]), "class": chr_(["ts"])}, {"class": chr_(["own"]), "u": chr_(["v"])}, {"dim": int_([4])},
              {"dim": int_([4]), "dimnames": RList([chr_(list("abcd"))]), "class": chr_(["table"])}, {"dim": int_([4, 1]), "foo": chr_(["a"])}):
        y = RVector("double", data, a)
        for f in ("qr.resid", "qr.fitted", "qr.qy", "qr.qty"):
            check("row 120: " + f, run(f, q, y).attrs == a and y.data == data)
        for f in ("qr.coef", "qr.solve"):
            check("row 120: not " + f, not set(run(f, q, y).attrs) - {"dim"})
    check("row 120: values", near(run("qr.resid", q, RVector("double", data, {"dim": int_([4])})), [0.3, -1.4, 1.9, -0.8], 1e-12))
    # rows 121-124
    fit = RList([run("qr", mat([1.0] * 4 + [1.0, 2.0, 3.0, 4.0], 4))], {"names": chr_(["qr"]), "class": chr_(["lm"])})
    check("row 121", near(run("kappa", fit), [9.460068]) and near(run("kappa", fit, exact=T), [7.46874]))
    for g, ok in ((2.2e-14, True), (2.25e-14, False)):
        x = mat([1.0 + 0j, 1.0 - 1j, (1 + 1j) * (1 + g), 1.0 + 0j], 2, type="complex")
        check("row 122: %g" % g, stops(lambda: eigen(x), NotSupported) is not ok)
    check("row 123", stops(lambda: run("qr", one)))
    check("row 124", run("norm", NULL, chr_(["2"])).data == [0.0] and stops(lambda: run("norm", NULL)))
    # row 125: both sides of 40
    for n in range(38, 43):
        A = [[R.gauss(0, 1) for _ in range(n + 3)] for _ in range(n)]
        s = run("svd", flat(A))
        U, V, d = split_up(part(s, "u")), split_up(part(s, "v")), part(s, "d").data
        rows = [[a * t for a, t in zip(r, d)] for r in zip(*U)]
        size = max(math.hypot(*c) for c in A)
        check("row 125: residual", max(abs(math.sumprod(r, c) - A[j][i]) for i, r in enumerate(rows)
                                       for j, c in enumerate(zip(*V))) <= 10 * n * core.EPS * size)
    # row 126
    for t in range(300):
        h = [[R.choice([R.gauss(0, 1), float(R.randint(-2, 2)), 1e-9]) for _ in range(2)] for _ in range(2)]
        (a, b), (c, d) = h
        if not c:
            continue
        k, z = [r[:] for r in h], [[1.0, 0.0], [0.0, 1.0]]
        core.split_pair(k, z, 0)
        real = (a - d) ** 2 / 4 + b * c >= 0
        check("row 126: split", (k[1][0] == 0.0) == real, h)
        got = sum(x[0] + 1j * x[1] for x in core.schur_values(k))
        check("row 126: sum", abs(got - a - d) < 1e-14 * 10, h)
        check("row 126: product", abs(math.prod([complex(x[0], x[1]) for x in core.schur_values(k)]) - (a * d - b * c)) < 1e-13, h)
    # finding 6: no text of R's own
    for f, k, more in (("norm", "type", {}), ("rcond", "norm", {}), ("kappa", "norm", {"exact": T})):
        try:
            run(f, two, **{k: dbl([1.0])}, **more)
            check("own words: " + f, f == "kappa")
        except RError as e:
            check("own words: " + f, "must be a character string" not in e.message, e.message)



# R 4.5.3's isSymmetric() of an n by n matrix with one uneven pair, at row i, column j > i: one word for each i
PAIRS = {
    4: "FFF FF F",
    5: "FFFF FFF FF F",
    6: "FFFFF FFFF TFF FF F",
    7: "FFFFFF FFFFF TTFF TFF FF F",
    8: "FFFFFFF FFFFFF TTTFF TTFF TFF FF F",
    9: "FFFFFFFF FFFFFFF TTTTFF TTTFF TTFF TFF FF F",
    10: "FFFFFFFFF FFFFFFFF TTTTTFF TTTTFF TTTFF TTFF TFF FF F",
    11: "FFFFFFFFFF FFFFFFFFF TTTTTTFF TTTTTFF TTTTFF TTTFF TTFF TFF FF F",
    12: "FFFFFFFFFFF FFFFFFFFFF TTTTTTTFF TTTTTTFF TTTTTFF TTTTFF TTTFF TTFF TFF FF F",
    13: "FFFFFFFFFFFF FFFFFFFFFFF TTTTTTTTFF TTTTTTTFF TTTTTTFF TTTTTFF TTTTFF TTTFF TTFF TFF FF F",
    16: "FFFFFFFFFFFFFFF FFFFFFFFFFFFFF TTTTTTTTTTTFF TTTTTTTTTTFF TTTTTTTTTFF TTTTTTTTFF TTTTTTTFF TTTTTTFF "
        "TTTTTFF TTTTFF TTTFF TTFF TFF FF F",
    20: "FFFFFFFFFFFFFFFFFFF FFFFFFFFFFFFFFFFFF TTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTFF TTTTTTTTTTTTTFF "
        "TTTTTTTTTTTTFF TTTTTTTTTTTFF TTTTTTTTTTFF TTTTTTTTTFF TTTTTTTTFF TTTTTTTFF TTTTTTFF TTTTTFF TTTTFF "
        "TTTFF TTFF TFF FF F",
    21: "FFFFFFFFFFFFFFFFFFFF FFFFFFFFFFFFFFFFFFF TTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTFF "
        "TTTTTTTTTTTTTFF TTTTTTTTTTTTFF TTTTTTTTTTTFF TTTTTTTTTTFF TTTTTTTTTFF TTTTTTTTFF TTTTTTTFF TTTTTTFF "
        "TTTTTFF TTTTFF TTTFF TTFF TFF FF F",
    25: "FFFFFFFFFFFFFFFFFFFFFFFF FFFFFFFFFFFFFFFFFFFFFFF TTTTTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTTTTFF "
        "TTTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTFF "
        "TTTTTTTTTTTTTFF TTTTTTTTTTTTFF TTTTTTTTTTTFF TTTTTTTTTTFF TTTTTTTTTFF TTTTTTTTFF TTTTTTTFF TTTTTTFF "
        "TTTTTFF TTTTFF TTTFF TTFF TFF FF F",
    40: "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF "
        "TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTFF "
        "TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTFF "
        "TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTTTTTTTTTTTTTTFF "
        "TTTTTTTTTTTTTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTTTTTTTTTTTFF "
        "TTTTTTTTTTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTTTTTTTTFF "
        "TTTTTTTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTTTTFF "
        "TTTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTTFF TTTTTTTTTTTTTTFF "
        "TTTTTTTTTTTTTFF TTTTTTTTTTTTFF TTTTTTTTTTTFF TTTTTTTTTTFF TTTTTTTTTFF TTTTTTTTFF TTTTTTTFF TTTTTTFF "
        "TTTTTFF TTTTFF TTTFF TTFF TFF FF F",
}


def round6():
    """Rows 23, 24, 127-135 and the findings of the reader's fifth report."""
    R = random.Random(66)
    eps = core.EPS
    # row 128: what is dropped together stays within the loss, and one more would not
    for t in range(400):
        g = [R.gauss(0, 1) * 10.0 ** R.choice([0, -3, -8, -12, -16, -20]) for _ in range(R.randint(1, 12))]
        if R.random() < .2:
            g = [0.0] * len(g)
        loss = eps * R.choice([1.0, 1e-3, 30.0])
        kept = core.without_smallest(g, loss)
        gone = [abs(x) for i, x in enumerate(g) if i not in kept]
        whole = math.hypot(*g)
        check("row 128: within", 2 * whole * math.hypot(*gone) <= loss * (1 + 1e-12))
        check("row 128: no more fits", not kept or 2 * whole * math.hypot(*gone, min(abs(g[i]) for i in kept)) > loss * (1 - 1e-12))
        check("row 128: smallest first", not kept or not gone or max(gone) <= min(abs(g[i]) for i in kept))
        h = [x if i in kept else 0.0 for i, x in enumerate(g)]      # Frobenius bound of gg' - hh'
        check("row 128: change", math.hypot(*(a * b - c * d for a, c in zip(g, h) for b, d in zip(g, h))) <= 1.5 * loss)
    # row 129: groups
    d = [0.0, 1.0, 1.5, 2.0, 2.1, 5.0]
    check("row 129: groups", core.groups_of(d, [0, 1, 2, 3, 4, 5], 1.0) == [[0, 1], [2, 3, 4], [5]] and
          core.groups_of(d, [1, 5], 9.0) == [[1, 5]] and core.groups_of(d, [], 1.0) == [])
    # rows 127-130: one join against its own definition
    worst = 0.0
    for t in range(500):
        n1, n2 = R.randint(1, 5), R.randint(1, 5)
        n = n1 + n2
        pick = R.choice([lambda: R.gauss(0, 1), lambda: float(R.randint(-2, 2)), lambda: 1.0 + R.choice([0, 1, 2, 5]) * eps,
                         lambda: 10.0 ** -R.randint(0, 18), lambda: 0.0])
        d1, d2 = sorted(pick() for _ in range(n1)), sorted(pick() for _ in range(n2))
        b = R.choice([1.0, -1.0]) * R.choice([1.0, R.random(), 1e-8, 1e-16, 1e-200, 0.0, 1e3])
        turn = lambda m: core.sym_eigen([[R.gauss(0, 1) for _ in range(m)] for _ in range(m)])[1]
        z1, z2 = turn(n1) if n1 > 1 else [[1.0]], turn(n2) if n2 > 1 else [[1.0]]
        x, z = core.join(d1[:], z1, d2[:], z2, b, False)
        y, _ = core.join(d1[:], [[v[0], v[-1]] for v in z1], d2[:], [[v[0], v[-1]] for v in z2], b, True)
        A = [[0.0] * n for _ in range(n)]
        for i in range(n1):
            for j in range(n1): A[i][j] = math.fsum(v[i] * v[j] * a for v, a in zip(z1, d1))
        for i in range(n2):
            for j in range(n2): A[n1 + i][n1 + j] = math.fsum(v[i] * v[j] * a for v, a in zip(z2, d2))
        w = [0.0] * n
        w[n1 - 1], w[n1] = 1.0, math.copysign(1.0, b)
        A = [[a + abs(b) * w[i] * w[j] for j, a in enumerate(r)] for i, r in enumerate(A)]
        size = max(map(abs, d1 + d2)) + 2 * abs(b)
        if size:
            u = n * eps * size
            off = max(abs(math.sumprod(r, v) - a * v[i]) for a, v in zip(x, z) for i, r in enumerate(A)) / u
            cross = max(abs(math.sumprod(z[i], z[j]) - (i == j)) for i in range(n) for j in range(i + 1)) / n / eps
            worst = max(worst, off, cross)
            check("row 127: join", off <= 10 and cross <= 10, (off, cross))
            check("row 127: values alone", all(abs(p - q) <= 10 * u for p, q in zip(x, y)))
    notes.append("one join: at most %.2g n eps" % worst)
    # row 130: roots against their function, exactly
    from fractions import Fraction as Q
    for t in range(300):
        n = R.randint(1, 6)
        d = sorted({R.gauss(0, 1) for _ in range(n)})
        w = [R.random() * 10.0 ** -R.choice([0, 0, 6, 20]) for _ in d]
        for k in range(len(d)):
            gap, x = core.secular_root(d, w, k)
            check("row 130: place", gap[k] < 0 and (k == len(d) - 1 or gap[k + 1] > 0) and
                  (k == len(d) - 1 or d[k] <= x <= d[k + 1]))
            s = [Q(a) / Q(g) for a, g in zip(w, gap)]       # gap itself is rounded: 2 eps for each term
            check("row 130: value", abs(1 + sum(s)) <= 12 * Q(eps) * (1 + sum(map(abs, s))), (d, w, k))
    v = core.tri_eigen([1e-300, 2e-300, 1.0, 3e-300], [1e-300, 1e-310, 1e-300])[0]
    check("row 128: floor", v == sorted(v) and abs(v[-1] - 1) < 1e-15)
    # rows 29, 122, 131: the answers of R
    for n, text in PAIRS.items():
        if FEW > 1 and n > 13:
            continue
        for i, line in enumerate(text.split()):
            for j, c in enumerate(line.strip(), i + 1):
                a = [[1.0] * n for _ in range(n)]
                a[j][i], a[i][j] = 1e-6, 1e-6 * (1 + 1e-11)
                o = [k for k in range(n) if k not in (i, j)][:2]
                a[o[1]][o[0]] = 1 + 3e-16
                check("row 131: pair", core and mirrored(a) == (c == "T"), (n, i, j))
                if n < 10:
                    check("row 131: Hermitian", mirrored([[complex(0, t * (1 if p > q else -1 if p < q else 0)) for p, t in enumerate(col)]
                                                                 for q, col in enumerate(a)]) == (c == "T"))
    for n in (3, 5, 10):
        for r in (0, 1, n - 2, n - 1):
            for g, want in ((798, True), (802, False)):
                a = [[1e-6 if r in (i, j) else 1.0 for i in range(n)] for j in range(n)]
                for j in range(n):
                    a[j][r] *= 1 + g * eps
                a[r][r] = 1e-6
                o = [k for k in range(n) if k != r]
                a[o[1]][o[0]] = 1 + 4e-16
                check("row 131: limit", mirrored(a) == want, (n, r, g))
    for g, first in ((2.000000000002e-3, -5.140055), (2.0000000000002e-3, 2.140060)):
        x = mat([1e-3, g, 3e-3, 2e-3, -5.0, 1.0000000000000004, 3e-3, 1.0, 2.0], 3)
        check("row 131: the reader's matrix", abs(part(eigen(x), "values").data[0] - first) < 1e-6)
    for a in ([[1.0]], [[1.0, 2.0], [2.0, 1.0]]):
        check("row 131: small", mirrored(a))
    check("row 131: size 2", not mirrored([[1.0, 2.0], [2.0 * (1 + 1e-13), 1.0]]))
    # row 135: missing values
    same = lambda a, b: len(a) == len(b) and all(
        (p is None) == (q is None) and (p is None or (p != p) == (q != q) and (p != p or p == q or abs(p - q) < 1e-9 * max(1, abs(q))))
        for p, q in zip(a, b))
    N = math.nan
    check("row 135: backsolve", same(run("backsolve", diag([1.0, 2.0]), mat([1.0, N, None, 4.0], 2)).data, [N, N, None, 2.0]))
    check("row 13: without LAPACK", stops(lambda: run("qr.qty", run("qr", mat([1.0, 2.0], 2)), dbl([1.0, None]))))
    # rows 133, 134
    none = run("qr", mat([0.0] * 4, 2))
    ys = [dbl([1.0, 2.0, 3.0]), dbl([]), chr_(["a", "2"]), NULL, RList([dbl([1.0]), chr_(["b"])]), factor([1, 2], ["a", "b"]),
          RList([int_([1, 2]), int_([3, 4])], {"names": chr_(["a", "b"]), "row.names": int_([1, 2]), "class": chr_(["data.frame"])}),
          RVector("complex", [1 + 2j, 3 + 0j])]
    for y in ys:
        check("row 133", run("qr.resid", none, y) is y)
    for y, shape in ((ys[2], None), (ys[4], None), (ys[5], None), (ys[6], [2, 2]), (ys[7], None)):
        k = len(S.warnings)
        v = run("qr.coef", none, y)
        check("row 134", v.data == [None] * (4 if shape else 2) and len(S.warnings) == k and
              (v.attrs["dim"].data if shape else None) == shape and not (not shape and v.attrs), (v.data, v.attrs))
    for y in (ys[0], ys[1], ys[3]):
        check("row 134: rows", stops(lambda: run("qr.coef", none, y)))
    for y in (S, REnvironment(), RFunction()):
        check("row 133: odd", stops(lambda: run("qr.resid", none, y)) and stops(lambda: run("qr.coef", none, y)))


def round7():
    """Rows 137, 138: ANSWERS.md, after round 6, point 1."""
    R = random.Random(71)
    N, I = math.nan, math.inf
    kind = lambda v: ["NA" if x is None else "NaN" if x != x else "number" for x in v.data]
    four = ("qr.qty", "qr.qy", "qr.coef", "qr.solve", "solve.qr")
    A = mat([4.0, 1.0, 2.0, 1.0, 5.0, 3.0, 2.0, 3.0, 6.0], 3)
    q, plain = run("qr", A, LAPACK=T), run("qr", A)
    for f in four:
        for y, want in (([1.0, None, 3.0], "NA"), ([1.0, N, 3.0], "NaN"), ([None, N, 1.0], "NA"), ([N, None, 1.0], "NA"),
                        ([I, None, 1.0], "NA"), ([-I, N, I], "NaN"), ([None] * 3, "NA"), ([N] * 3, "NaN")):
            check("row 137: %s %s" % (f, y), kind(run(f, q, dbl(y))) == [want] * 3, run(f, q, dbl(y)).data)
        for y in ([I, 1.0, 2.0], [1.0, -I, 2.0], [I, -I, I]):
            check("row 137: %s %s refused" % (f, y), stops(lambda: run(f, q, dbl(y)), NotSupported))
        for y, want in ((int_([1, None, 3]), "NA"), (lgl([True, None, False]), "NA"), (chr_(["1", "x", "2"]), "NA"),
                        (chr_(["1", "NaN", "2"]), "NaN")):
            check("row 137: %s %s" % (f, y.type), kind(run(f, q, y)) == [want] * 3)
        # columns: the others are what they are without the bad ones
        good_ = [[1.0, 2.0, 4.0], [0.5, -1.0, 3.0]]
        v = run(f, q, mat(good_[0] + [1.0, N, 2.0] + [None, 1.0, N] + good_[1], 3))
        check("row 137: %s columns" % f, kind(v)[3:9] == ["NaN"] * 3 + ["NA"] * 3 and v.attrs["dim"].data == [3, 4] and
              v.data[:3] == run(f, q, mat(good_[0], 3)).data and v.data[9:] == run(f, q, mat(good_[1], 3)).data, v.data)
        check("row 137: %s one infinite column" % f, stops(lambda: run(f, q, mat(good_[0] + [I, 1.0, 2.0], 3)), NotSupported))
        check("row 137: %s names" % f, "dimnames" in run(f, q, RVector("double", [1.0, None, 3.0, 1.0, 2.0, 3.0], {
            "dim": int_([3, 2]), "dimnames": RList([NULL, chr_(["u", "v"])])})).attrs)
    # a data frame as y
    d = RList([dbl([1.0, 2.0, 4.0]), dbl([1.0, None, 2.0]), dbl([N, 1.0, 2.0])],
              {"names": chr_(["a", "b", "c"]), "row.names": int_([1, 2, 3]), "class": chr_(["data.frame"])})
    for f in ("qr.coef", "qr.solve", "solve.qr"):
        check("row 137: data frame, " + f, kind(run(f, q, d)) == ["number"] * 3 + ["NA"] * 3 + ["NaN"] * 3)
    # more rows than columns; more columns than rows: free coefficients
    tall = run("qr", mat([1.0, 1.0, 1.0, 1.0, 1.0, 2.0, 3.0, 5.0], 4), LAPACK=T)
    wide = run("qr", mat([1.0, 2.0, 3.0, 5.0, 1.0, 7.0], 2), LAPACK=T)
    for f, n in (("qr.qty", 4), ("qr.qy", 4), ("qr.coef", 2), ("qr.solve", 2)):
        for bad_, want in ((None, "NA"), (N, "NaN")):
            check("row 137: tall " + f, kind(run(f, tall, dbl([1.0, 2.0, bad_, 4.0]))) == [want] * n)
    for y, coef, solved in (([1.0, 2.0], ("NA", "number"), "number"), ([1.0, N], ("NA", "NaN"), "NaN"), ([1.0, None], ("NA", "NA"), "NA")):
        k = kind(run("qr.coef", wide, dbl(y)))
        check("row 137: wide qr.coef %s" % y, k.count(coef[1]) == (3 if y[1] is None else 2) and k.count("NA") == (3 if y[1] is None else 1), k)
        check("row 138: wide qr.solve %s" % y, kind(run("qr.solve", wide, dbl(y))) == [solved] * 3)
    free = [i for i, x in enumerate(run("qr.coef", wide, dbl([1.0, 2.0])).data) if x is None]
    check("row 137: the same coefficient is free", [i for i, x in enumerate(run("qr.coef", wide, dbl([1.0, N])).data) if x is None] == free)
    # nothing changes without LAPACK (rows 13, 73) and for finite y
    for f in ("qr.qty", "qr.qy"):
        for x in (None, N, I):
            check("row 13: %s without LAPACK" % f, stops(lambda: run(f, plain, dbl([1.0, x, 2.0]))))
    check("row 73: qr.coef without LAPACK", kind(run("qr.coef", plain, dbl([1.0, None, 2.0]))) == ["NA"] * 3 and
          isinstance(run("qr.coef", plain, dbl([1.0, I, 2.0])), RVector))
    check("row 14: qr.solve of a wide matrix", run("qr.solve", wide, dbl([1.0, 2.0])).data[free[0]] == 0.0)
    check("row 14: the inverse", kind(run("qr.solve", q)) == ["number"] * 9)
    # at random: the rule said a second time, from y alone
    for t in range(1500):
        m, n, c = R.randint(1, 6), R.randint(1, 6), R.randint(1, 4)
        a = mat([R.gauss(0, 1) for _ in range(m * n)], m)
        cols = [[R.gauss(0, 1) for _ in range(m)] for _ in range(c)]
        for col in cols:
            for _ in range(R.choice([0, 0, 1, 2])):
                col[R.randrange(m)] = R.choice([None, None, N, N, I, -I])
        said = ["NA" if None in col else "NaN" if any(x != x for x in col) else "stop" if I in col or -I in col else "number" for col in cols]
        f, o = R.choice(four), run("qr", a, LAPACK=T)
        go = lambda: run(f, o, mat(sum(cols, []), m))
        if "stop" in said:
            check("row 137: random, refused", stops(go, NotSupported))
            continue
        v = go()
        k = len(v.data) // c
        for j, w in enumerate(said):
            got = kind(RVector("double", v.data[j * k:j * k + k]))
            loose = max(n - m, 0) if f == "qr.coef" else 0
            check("row 137: random", got.count("NA") == (k if w == "NA" else loose) and (w == "NA" or got.count(w) == k - loose), (f, m, n, cols[j], got))


def attributes():
    """Rows 139 to 143, observed at the join: what else than extents and names of x stays, a factor as y, warnings."""
    foo = {"foo": chr_(["a"])}
    x = {name: mat(d, m) for name, d, m in (("tall", [1.0, 1.0, 1.0, 1.0, 1.0, 2.0, 3.0, 5.0], 4), ("square", [4.0, 1.0, 1.0, 3.0], 2),
                                            ("moved", [1.0, 1.0, 1.0, 2.0, 2.0, 2.0, 1.0, 5.0, 4.0], 3))}
    x["whole"] = mat(list(range(1, 9)), 4, type="integer")
    for name, a in x.items():
        a.attrs.update(foo)
        n = a.attrs["dim"].data[1]
        for o in ({}, {"LAPACK": T}):
            q = run("qr", a, **o)
            kept = not o or name == "whole"
            has = lambda v: "foo" in v.attrs
            check("row 143: qr " + name, has(part(q, "qr")) == kept)
            check("row 143: qr.X " + name, has(run("qr.X", q)) == kept and has(run("qr.X", q, complete=T)) == (kept and name in ("square", "moved")))
            check("row 143: qr.R " + name, not has(run("qr.R", q)) and has(run("qr.R", q, complete=T)) == kept)
            check("row 143: qr.Q " + name, not has(run("qr.Q", q)))
    s = x["square"]
    for o in ({}, {"pivot": T}):
        check("row 143: chol", list(run("chol", s, **o).attrs) == ["dim", "foo"] + ["pivot", "rank"] * bool(o))
    for v in (part(run("svd", s), "u"), run("qr.solve", s), run("solve.qr", run("qr", s)), run("backsolve", s, s), run("qr.coef", run("qr", s), s)):
        check("row 143: not kept", list(v.attrs) == ["dim"], v.attrs)
    # row 141: a factor as y, or as z of kappa()
    q, lap = run("qr", x["tall"]), run("qr", mat(x["tall"].data, 4), LAPACK=T)
    f = factor([1, 2, 1, 2], ["3", "5"])
    check("row 141", all(stops(lambda: run(g, q, f)) for g in ("qr.fitted", "qr.resid", "qr.qy", "qr.qty")) and stops(lambda: run("kappa", f)))
    check("row 141: coefficients", near(run("qr.coef", q, f), run("qr.coef", q, dbl([3.0, 5.0, 3.0, 5.0])).data) and
          near(run("qr.qty", lap, f), run("qr.qty", lap, dbl([3.0, 5.0, 3.0, 5.0])).data))
    # row 140: a conversion's warning comes when the length fits, and not before the error of kappa(exact = TRUE)
    for call_, n in ((lambda: run("qr.fitted", q, chr_(["a"])), 0), (lambda: run("qr.fitted", q, chr_(["1", "b", "3", "4"])), 1),
                     (lambda: run("qr.coef", q, chr_(["1", "b", "3", "4"])), 1), (lambda: run("kappa", chr_(["a"]), exact=T), 0),
                     (lambda: run("kappa", chr_(["a"])), 1), (lambda: eigen(chr_(["a"])), 0), (lambda: run("qr", chr_(["a"])), 1)):
        k = len(S.warnings)
        try:
            call_()
        except RError:
            pass
        check("row 140: warnings", len(S.warnings) - k == n, S.warnings[k:])
    d = run("eigen", mat([4.0, 1.0, 2.0, 1.0, 5.0, 3.0, 2.0, 3.0, 6.0], 3))
    got = adapt.svd_values(mat([4.0, 1.0, 2.0, 1.0, 5.0, 3.0, 2.0, 3.0, 6.0], 3))
    check("svd_values", near(got[0], part(d, "values").data, 1e-12) and len(got[1]) == len(got[2]) == 3)


PARTS = {f.__name__: f for f in (cases, pages, choices, round2, round3, round4, round5, round6, round7, attributes, odd, accuracy)}
if __name__ == "__main__":
    for p in [a for a in sys.argv[1:] if a in PARTS] or PARTS:
        PARTS[p]()
    print("%d checks passed, %d failed" % (good, len(bad)))
    print("\n".join(notes))
    sys.exit(bool(bad))
