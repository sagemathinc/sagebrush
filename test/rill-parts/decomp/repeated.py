"""General matrices with repeated values, eleven families: does eigen() end, how large
is the residual (units of n eps |A|, |A| the longest column)?"""
import random, time

from rill_stub import adapt  # noqa: F401  (makes Rill known)
from _rill.parts.decomp import core
from fractions import Fraction


def inverse(P):
    n = len(P)
    a = [[Fraction(x) for x in r] + [Fraction(i == j) for j in range(n)] for i, r in enumerate(P)]
    for k in range(n):
        m = next((i for i in range(k, n) if a[i][k]), None)
        if m is None: return None
        a[k], a[m] = a[m], a[k]
        a[k] = [x / a[k][k] for x in a[k]]
        for i in range(n):
            if i != k and a[i][k]: a[i] = [x - a[i][k] * y for x, y in zip(a[i], a[k])]
    return [r[n:] for r in a]


def similar(P, D):
    Q = inverse(P)
    if Q is None: return None
    n = len(P)
    PD = [[sum(P[i][k] * D[k][j] for k in range(n) if D[k][j]) for j in range(n)] for i in range(n)]
    return [[float(sum(PD[i][k] * Q[k][j] for k in range(n))) for j in range(n)] for i in range(n)]


def diag(d): return [[x if i == j else 0 for j in range(len(d))] for i, x in enumerate(d)]


def triples(R, n):
    mul = lambda A, B: [[sum(x * y for x, y in zip(r, c)) for c in zip(*B)] for r in A]
    L = [[1 if i == j else R.randint(-2, 2) if i > j else 0 for j in range(n)] for i in range(n)]
    U = [[1 if i == j else R.randint(-2, 2) if i < j else 0 for j in range(n)] for i in range(n)]
    return mul(L, U)


def jordan(R, n):
    d = diag([R.randint(1, 2) for _ in range(n)])
    for i in range(n - 1): d[i][i + 1] = int(d[i][i] == d[i + 1][i + 1] and R.random() < .5)
    return d


some = lambda R, n: [[R.randint(-3, 3) for _ in range(n)] for _ in range(n)]
def rank1(R, n):
    u, v = ([R.randint(-3, 3) for _ in range(n)] for _ in "ab")
    return [[float((i == j) + u[i] * v[j]) for j in range(n)] for i in range(n)]
def scales(A, R, k):
    p = [10.0 ** R.randint(-k, k) for _ in A]
    return A and [[x * p[j] / p[i] for j, x in enumerate(r)] for i, r in enumerate(A)]
def centring(R, n):
    w = [R.randint(1, 6) for _ in range(n)]
    return [[(i == j) - w[j] / sum(w) for j in range(n)] for i in range(n)]
def markov(R, n):
    g, a = R.randint(1, 3), [R.random() for _ in range(3)]
    return [[a[i % g] * (i == j) + (1 - a[i % g]) / n for j in range(n)] for i in range(n)]
def pairs(R, n):
    d = diag([1] * n)
    for i in range(0, n - 1, 2): d[i][i + 1], d[i + 1][i] = 2, -2
    return similar(triples(R, n), d)
FAMILY = {
    "whole, values 1 2 3": lambda R, n: similar(triples(R, n), diag([R.randint(1, 3) for _ in range(n)])),
    "whole, values 1 2": lambda R, n: similar(triples(R, n), diag([R.randint(1, 2) for _ in range(n)])),
    "whole, one value but one": lambda R, n: similar(triples(R, n), diag([5] + [1] * (n - 1))),
    "P D P^-1": lambda R, n: similar(some(R, n), diag([R.randint(1, 2) for _ in range(n)])),
    "unit + rank 1": rank1,
    "projection": lambda R, n: similar(some(R, n), diag([R.randint(0, 1) for _ in range(n)])),
    "Jordan blocks": lambda R, n: similar(triples(R, n), jordan(R, n)),
    "repeated pairs": pairs,
    "scaled 1e-4..1e4": lambda R, n: scales(similar(triples(R, n), diag([R.randint(1, 2) for _ in range(n)])), R, 4),
    "weighted centring": centring,
    "lumped chain": markov,
}


def residual(A, values, vectors):
    n, worst = len(A), 0.0
    for (re, im), (x, y) in zip(values, vectors):
        for i, r in enumerate(A):
            worst = max(worst, abs(core.dot(r, x) - re * x[i] + im * y[i]), abs(core.dot(r, y) - re * y[i] - im * x[i]))
    return worst / (n * core.EPS * (max(core.length(*c) for c in zip(*A)) or 1.0))


def study(count, seed, sizes=(3, 9)):
    R, out = random.Random(seed), {}
    for name, make in FAMILY.items():
        stopped, worst, t = 0, 0.0, time.time()
        for _ in range(count):
            A = None
            while A is None: A = make(R, R.randint(*sizes))
            try: v, w = core.real_eigen([list(c) for c in zip(*A)])
            except core.NoConvergence: stopped += 1; continue
            worst = max(worst, residual(A, v, w))
        out[name] = stopped, worst, time.time() - t
    return out
