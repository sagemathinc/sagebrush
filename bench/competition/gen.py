#!/usr/bin/env python3
"""Make the benchmark's inputs, the same on every machine.

    python3 gen.py [OUTDIR]          (default: inputs/ beside this file)

Every problem is one JSON file, OUTDIR/<id>.json. Integers are decimal
strings. A univariate polynomial is its list of coefficients, constant term
first. A multivariate polynomial is {"vars": [...], "terms": [[exponents,
coefficient], ...]}. A matrix is a list of rows.

The inputs come from Python's own random.Random (Mersenne Twister, the same in
every Python 3 version), seeded from SEED and the problem's name, and from
exact integer arithmetic. sympy is used only to test primality and
irreducibility; the inputs don't depend on its version beyond those answers.
"""
import json
import os
import sys

import sympy

SEED = 20261206
P31 = 2147483629  # 2^31 - 19, prime; Hex and Symplex need p < 2^31


def rng(name):
    import random
    # random.Random(str) hashes the string with SHA-512: stable across runs and versions.
    return random.Random("%d/%s" % (SEED, name))


def s(n):
    return str(int(n))


# ---- univariate helpers (lists of ints, constant first) ----

def pmul(a, b):
    out = [0] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        if x:
            for j, y in enumerate(b):
                out[i + j] += x * y
    return out


def rand_poly(r, deg, bits, monic=False):
    """Degree deg, coefficients with |c| < 2^bits, nonzero leading and constant terms."""
    m = (1 << bits) - 1
    c = [r.randint(-m, m) for _ in range(deg + 1)]
    while c[0] == 0:
        c[0] = r.randint(-m, m)
    while c[-1] == 0:
        c[-1] = r.randint(-m, m)
    if monic:
        c[-1] = 1
    return c


def sympy_poly(c):
    x = sympy.Symbol("x")
    return sympy.Poly(list(reversed(c)), x, domain="ZZ")


def swinnerton_dyer(primes):
    """prod over all signs of (x + e1 sqrt(p1) + ... + ek sqrt(pk)), exactly.

    Start from p(x) = x and, for each prime q, replace p(x) by
    p(x + sqrt q) * p(x - sqrt q). Writing p(x + y) = E(x, y^2) + y O(x, y^2),
    that product is E(x, q)^2 - q O(x, q)^2, a polynomial over Z.
    """
    from math import comb
    p = [0, 1]
    for q in primes:
        n = len(p) - 1
        E = [0] * (n + 1)
        O = [0] * (n + 1)
        for k, ck in enumerate(p):
            if ck == 0:
                continue
            # (x + y)^k = sum_j C(k, j) x^(k-j) y^j
            for j in range(k + 1):
                t = ck * comb(k, j)
                if j % 2 == 0:
                    E[k - j] += t * q ** (j // 2)
                else:
                    O[k - j] += t * q ** (j // 2)
        EE = pmul(E, E)
        OO = pmul(O, O)
        p = [a - q * b for a, b in zip(EE, OO + [0] * (len(EE) - len(OO)))]
        while p and p[-1] == 0:
            p.pop()
    return p


# ---- multivariate helpers ({exponent tuple: int}) ----

def mrand(r, nvars, deg, nterms, cbound):
    """nterms distinct monomials of total degree <= deg (one of degree exactly deg,
    and a constant term), coefficients in [-cbound, cbound] \\ {0}."""
    terms = {}

    def mono(d):
        e = [0] * nvars
        for _ in range(d):
            e[r.randrange(nvars)] += 1
        return tuple(e)

    def coef():
        c = 0
        while c == 0:
            c = r.randint(-cbound, cbound)
        return c

    terms[mono(deg)] = coef()
    terms[(0,) * nvars] = coef()
    while len(terms) < nterms:
        terms.setdefault(mono(r.randint(1, deg)), coef())
    return terms


def mmul(a, b):
    out = {}
    for ea, ca in a.items():
        for eb, cb in b.items():
            e = tuple(x + y for x, y in zip(ea, eb))
            out[e] = out.get(e, 0) + ca * cb
    return {e: c for e, c in out.items() if c}


def mjson(p, names):
    return {"vars": names, "terms": [[list(e), s(c)] for e, c in sorted(p.items(), reverse=True)]}


# ---- the problems ----

def problems():
    P = {}

    r = rng("zmul")
    P["zmul"] = {"a": [s(c) for c in rand_poly(r, 1000, 100)], "b": [s(c) for c in rand_poly(r, 1000, 100)]}

    r = rng("zgcd")
    A, B, G = rand_poly(r, 300, 30), rand_poly(r, 200, 30), rand_poly(r, 200, 30)
    P["zgcd"] = {"f": [s(c) for c in pmul(A, G)], "g": [s(c) for c in pmul(B, G)]}

    r = rng("zfactor.a")
    fs = []
    while len(fs) < 4:
        c = rand_poly(r, 25, 10)
        if sympy_poly(c).is_irreducible:
            fs.append(c)
    f = fs[0]
    for g in fs[1:]:
        f = pmul(f, g)
    P["zfactor.a"] = {"f": [s(c) for c in f]}
    P["zfactor.b"] = {"f": [s(c) for c in [-1] + [0] * 119 + [1]]}
    sd = swinnerton_dyer([2, 3, 5, 7, 11])
    assert len(sd) == 33 and sd[-1] == 1
    P["zfactor.c"] = {"f": [s(c) for c in sd]}

    assert sympy.isprime(P31) and P31 < 2 ** 31
    r = rng("fpfactor")
    P["fpfactor"] = {"p": s(P31), "f": [s(r.randrange(P31)) for _ in range(300)] + ["1"]}

    r = rng("fpmul")
    a = [r.randrange(P31) for _ in range(20001)]
    b = [r.randrange(P31) for _ in range(20001)]
    a[-1] = a[-1] or 1
    b[-1] = b[-1] or 1
    P["fpmul"] = {"p": s(P31), "a": [s(c) for c in a], "b": [s(c) for c in b]}

    r = rng("det")
    P["det"] = {"m": [[s(r.randint(-99, 99)) for _ in range(100)] for _ in range(100)]}

    r = rng("rank")
    X = [[r.randint(-5, 5) for _ in range(150)] for _ in range(200)]
    Y = [[r.randint(-5, 5) for _ in range(200)] for _ in range(150)]
    M = [[sum(X[i][k] * Y[k][j] for k in range(150)) for j in range(200)] for i in range(200)]
    P["rank"] = {"inner": 150, "m": [[s(c) for c in row] for row in M]}

    r = rng("snf")
    P["snf"] = {"m": [[s(r.randint(-9, 9)) for _ in range(50)] for _ in range(50)]}

    # Knapsack lattice: n rows of length n + 1, row i = (e_i, 2^16 * a_i), with
    # a_i uniform in [2^199, 2^200) (exactly 200 bits). Reduce with delta = 0.99.
    for n in (40, 80):
        r = rng("lll%d" % n)
        a = [r.randrange(2 ** 199, 2 ** 200) for _ in range(n)]
        rows = [[1 if j == i else 0 for j in range(n)] + [a[i] << 16] for i in range(n)]
        P["lll%d" % n] = {"delta": "99/100", "m": [[s(c) for c in row] for row in rows]}

    names4 = ["x", "y", "z", "w"]
    r = rng("mgcd")
    A, B, G = (mrand(r, 4, 8, 40, 1000) for _ in range(3))
    P["mgcd"] = {"f": mjson(mmul(A, G), names4), "g": mjson(mmul(B, G), names4)}

    names3 = ["x", "y", "z"]
    r = rng("mfactor")
    F1, F2, F3 = (mrand(r, 3, 5, 15, 50) for _ in range(3))
    P["mfactor"] = {"f": mjson(mmul(mmul(F1, F2), F3), names3)}

    # cyclic-n: sum_i prod_{j<d} x_{(i+j) mod n} for d = 1..n-1, and x_0...x_{n-1} - 1,
    # over Q, grevlex with x0 > x1 > ... > x{n-1}.
    for n in (5, 6):
        P["cyclic%d" % n] = {"n": n, "vars": ["x%d" % i for i in range(n)], "order": "grevlex"}

    # A fixed rational function, numerator of degree 10 over a squarefree
    # denominator of degree 12 with irreducible quadratic factors.
    num = [1, -4, 7, 0, -1, 5, 0, 2, 0, -1, 3]  # 3x^10 - x^9 + 2x^7 + 5x^5 - x^4 + 7x^2 - 4x + 1
    den_factors = [[-1, 1], [2, 1], [-3, 1], [4, 1], [1, 0, 1], [1, 1, 1], [5, 2, 1], [3, 0, 1]]
    den = [1]
    for q in den_factors:
        den = pmul(den, q)
    assert len(den) == 13
    P["integrate"] = {"var": "x", "num": [s(c) for c in num], "den": [s(c) for c in den],
                      "den_factors": [[s(c) for c in q] for q in den_factors]}

    r = rng("factorint")
    p = sympy.nextprime(4 * 10 ** 19 + r.randrange(10 ** 19))
    q = sympy.nextprime(6 * 10 ** 19 + r.randrange(10 ** 19))
    assert len(str(p)) == len(str(q)) == 20 and len(str(p * q)) == 40
    P["factorint"] = {"n": s(p * q)}

    r = rng("isprime")
    n = sympy.nextprime(10 ** 299 + r.randrange(10 ** 6))
    assert len(str(n)) == 300
    P["isprime"] = {"n": s(n)}

    # Sagebrush and Sage only.
    P["classgroup"] = {"d": "-10007"}
    P["classnum3"] = {"f": ["1", "-1000", "-1", "1"]}
    P["s2_389"] = {"level": 389, "weight": 2}
    P["unit94"] = {"d": "94"}
    return P


ORDER = ["zmul", "zgcd", "zfactor.a", "zfactor.b", "zfactor.c", "fpfactor", "fpmul", "det", "rank", "snf",
         "lll40", "lll80", "mgcd", "mfactor", "cyclic5", "cyclic6", "integrate", "factorint", "isprime",
         "classgroup", "classnum3", "s2_389", "unit94"]


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, "inputs")
    os.makedirs(out, exist_ok=True)
    P = problems()
    assert sorted(P) == sorted(ORDER)
    for k in ORDER:
        with open(os.path.join(out, k + ".json"), "w") as fh:
            json.dump(dict(id=k, seed=SEED, **P[k]), fh, separators=(",", ":"))
            fh.write("\n")
    with open(os.path.join(out, "problems.json"), "w") as fh:
        json.dump(ORDER, fh)
        fh.write("\n")
    print("wrote %d problems to %s" % (len(ORDER), out))


if __name__ == "__main__":
    main()
