"""Matrices over GF(p^n), n > 1, by the engine (lib/_sage_ffmat_ext.py);
test/ffmat-ext.test.ts runs each case in pyjs --sage, and it runs alike in
CPython.  Each case prints "ok CASE ..." and raises on a failure.

    route    products, echelon forms, determinants, inverses, kernels,
             solutions and characteristic polynomials of 24 x 24 matrices
             multiply few elements of the field one by one
    loops    against the loops, exactly: 14 fields (a modulus that isn't
             primitive, p near 2^63), random, low rank, sparse, zero,
             nilpotent, scalar, permutation and repeated block matrices,
             errors included; a fixed seed
    small    where the budget or the frame doesn't admit the route, the
             loops' answers; the table of n^3 words counted in the frame
"""
import random
import sys

try:
    GF
except NameError:
    from sage_all import *

import _sage_ff
import _sage_ffmat_bin
import _sage_ffmat_ext as X


def rows(rng, K, r, c, kind="random"):
    n, p = int(K.degree()), int(K.characteristic())

    def el():
        k = rng.random()
        return K(0) if k < .2 else K(1) if k < .3 else K([rng.randrange(p) for _ in range(n)])

    A = [[el() for _ in range(c)] for _ in range(r)]
    if kind == "low":
        k = max(1, min(r, c) // 3)
        T = [[el() for _ in range(k)] for _ in range(r)]
        return [[sum((t[j] * A[j][q] for j in range(k)), K(0)) for q in range(c)] for t in T]
    if kind == "sparse":
        return [[x if rng.random() < .12 else K(0) for x in row] for row in A]
    if kind == "zero":
        return [[K(0)] * c for _ in range(r)]
    if kind == "nilpotent":
        return [[x if j > i else K(0) for j, x in enumerate(row)] for i, row in enumerate(A)]
    if kind == "scalar":
        s = el()
        return [[s if i == j else K(0) for j in range(c)] for i in range(r)]
    if kind == "permutation":
        q = list(range(c))
        rng.shuffle(q)
        return [[K(1) if i < c and q[i] == j else K(0) for j in range(c)] for i in range(r)]
    if kind == "blocks":
        return [[A[i % 3][j % 3] if i // 3 == j // 3 else K(0) for j in range(c)] for i in range(r)]
    return A


def cases(K, A, B, C):
    """(name, a function) for r x k, k x c and r x c rows."""
    m = lambda R: matrix(K, R)
    v = [row[0] for row in C]
    out = [("product", lambda: m(A) * m(B)), ("echelon", lambda: m(A).echelon_form()), ("rank", lambda: m(A).rank()),
           ("pivots", lambda: m(A).pivots()), ("right kernel", lambda: m(A).right_kernel().basis_matrix()),
           ("left kernel", lambda: m(A).left_kernel().basis_matrix()), ("solve", lambda: m(A).solve_right(m(A) * m(B))),
           ("solve any", lambda: m(A).solve_right(m(C))), ("solve vector", lambda: m(A).solve_right(vector(K, v)))]
    if len(A) == len(A[0]):
        out += [("det", lambda: m(A).det()), ("inverse", lambda: m(A).inverse()), ("charpoly", lambda: m(A).charpoly())]
    return out


def result(f):
    try:
        x = f()
    except (ZeroDivisionError, ValueError, ArithmeticError) as e:
        return type(e).__name__, str(e)
    return type(x).__name__, repr(x)


def route():
    count = [0]
    E = _sage_ff.FiniteFieldElement
    mul = E.__mul__

    def counted(a, b):
        count[0] += 1
        return mul(a, b)

    rng = random.Random(1)
    K = GF(3 ** 5, "a")
    A, B, C = (rows(rng, K, 24, 24) for _ in range(3))
    E.__mul__ = counted
    try:
        for name, f in cases(K, A, B, C):
            count[0] = 0
            f()
            # (the loops take 24^3 = 13824 at least)
            if count[0] > 2000:
                raise AssertionError("%s: %d products of elements" % (name, count[0]))
    finally:
        E.__mul__ = mul
    print("ok route")


def loops():
    rng = random.Random(28)
    fields = [GF(p ** n, "a") for p, n in ((2, 2), (2, 3), (2, 8), (3, 2), (3, 5), (5, 3), (7, 2), (65537, 2), (2 ** 61 - 1, 2),
                                          (9223372036854775783, 2), (2, 17), (101, 4))]
    x = polygen(GF(2))
    fields.append(GF(2 ** 8, "b", modulus=x ** 8 + x ** 4 + x ** 3 + x + 1))
    x = polygen(GF(3))
    fields.append(GF(9, "i", modulus=x ** 2 + 1))
    kinds = ("random", "low", "sparse", "zero", "nilpotent", "scalar", "permutation", "blocks")
    n = 0
    for i, K in enumerate(fields):
        for square in (True, False):
            r, k, c = [rng.randrange(8, 11)] * 3 if square else [rng.randrange(6, 12) for _ in range(3)]
            kind = kinds[(i + 3 * square) % len(kinds)]
            for name, f in cases(K, rows(rng, K, r, k, kind), rows(rng, K, k, c), rows(rng, K, r, c)):
                got = result(f)
                X.ENABLED = False
                try:
                    want = result(f)
                finally:
                    X.ENABLED = True
                if got != want:
                    raise AssertionError("%s, %s, %r, %d x %d x %d: %r, the loop %r" % (name, kind, K, r, k, c, got, want))
                n += 1
    print("ok loops", n)


def small():
    K = GF(9, "a")
    rng = random.Random(2)
    A, B, C = (rows(rng, K, 8, 8) for _ in range(3))
    want = [result(f) for _, f in cases(K, A, B, C)]
    if not X.admits(K, 8, 8, 8):
        raise AssertionError("not admitted")
    _sage_ffmat_bin._SBW1_FRAME_CAP = 1000
    try:
        if X.admits(K, 8, 8, 8):
            raise AssertionError("past the frame, and admitted")
        if [result(f) for _, f in cases(K, A, B, C)] != want:
            raise AssertionError("the loops differ")
    finally:
        _sage_ffmat_bin._SBW1_FRAME_CAP = None
    # (the request of _blocks holds a table of n^3 words: 8 x 8 over GF(2^100)
    # asks for 8 MB there, past a frame of 6 MB that the rest fits)
    x = polygen(GF(2))
    K = GF(2 ** 100, "c", modulus=x ** 100 + x ** 15 + 1)
    _sage_ffmat_bin._SBW1_FRAME_CAP = 6000000
    try:
        if X.admits(K, 8, 8, 8):
            raise AssertionError("the table past the frame, and admitted")
    finally:
        _sage_ffmat_bin._SBW1_FRAME_CAP = None
    # (6 x 6 over GF(2^333): a table of 295 MB, past the engine's own frame)
    K = GF(2 ** 333, "c", modulus=x ** 333 + x ** 2 + 1)
    A, B = (matrix(K, rows(rng, K, 6, 6)) for _ in range(2))
    X.ENABLED = False
    try:
        want = A * B
    finally:
        X.ENABLED = True
    if A * B != want:
        raise AssertionError("6 x 6 over GF(2^333)")
    # (and where the degree is large against the size, the loops)
    if X.admits(GF(2 ** 100, "c", modulus=x ** 100 + x ** 15 + 1), 6, 6, 6) or not X.admits(GF(2 ** 20, "e"), 6, 6, 6):
        raise AssertionError("the bound on the degree")
    print("ok small")


for name in sys.argv[1:] or ("route", "loops", "small"):
    {"route": route, "loops": loops, "small": small}[name]()
