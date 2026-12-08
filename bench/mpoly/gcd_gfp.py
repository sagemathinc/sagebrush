"""Time dense multivariate gcd and lcm over prime fields, one JSON line per case.

Run with `sage -python bench/mpoly/gcd_gfp.py` or
`sagebrush --sage bench/mpoly/gcd_gfp.py`. Optional arguments select case IDs
such as n3-d20-p32003-shared-lcm. Input construction and hashing are untimed.
"""

import sys

sys.tracebacklimit = 0

import hashlib
import json
import time

try:
    PolynomialRing, GF
except NameError:
    from sage.all import GF, PolynomialRing


SHAPES = ((2, 30), (3, 20), (6, 10))
PRIMES = (7, 32003, 536870909, 2147483659)


def exponents(n, d):
    if n == 0:
        yield ()
    else:
        for k in range(d + 1):
            for tail in exponents(n - 1, d - k):
                yield (k,) + tail


def dense(R, n, d, p, seed):
    state = seed
    terms = {}
    for e in exponents(n, d):
        state = (6364136223846793005 * state + 1442695040888963407) % (1 << 64)
        terms[e] = (state >> 32) % p
    terms[(d,) + (0,) * (n - 1)] = 2
    return R(terms)


def answer_hash(f, p, unit=1):
    terms = sorted((tuple(map(int, e)), int(c) * unit % p) for e, c in f.dict().items())
    return hashlib.sha256(json.dumps(terms, separators=(",", ":")).encode()).hexdigest()


def inputs(n, d, p, kind):
    R = PolynomialRing(GF(p), n, "x")
    if kind == "shared":
        h = dense(R, n, d // 2, p, 17)
        return h * dense(R, n, d - d // 2, p, 23), h * dense(R, n, d - d // 2, p, 29)
    a = dense(R, n, d, p, 31)
    return a, a + 1  # a and a + 1 generate the unit ideal


def run(n, d, p, kind, ops):
    try:
        a, b = inputs(n, d, p, kind)
    except Exception as exc:
        for _, case in ops:
            print(json.dumps({"case": case, "phase": "setup", "error": type(exc).__name__, "message": str(exc)}), flush=True)
        return

    for op, case in ops:
        start = time.perf_counter()
        try:
            f = getattr(a, op)(b)
            seconds = time.perf_counter() - start
            degree = int(f.total_degree())
            lc = int(f.lc()) if f else 0
            raw = answer_hash(f, p)
            row = {"case": case, "seconds": seconds, "degree": degree, "lc": lc,
                   "sha256": raw, "monic_sha256": raw if lc in (0, 1) else answer_hash(f, p, pow(lc, -1, p))}
        except Exception as exc:
            row = {"case": case, "seconds": time.perf_counter() - start,
                   "error": type(exc).__name__, "message": str(exc)}
        print(json.dumps(row), flush=True)


if __name__ == "__main__":
    selected = set(sys.argv[1:])
    for n, d in SHAPES:
        for p in PRIMES:
            for kind in ("shared", "coprime"):
                ops = [(op, f"n{n}-d{d}-p{p}-{kind}-{op}") for op in ("gcd", "lcm")]
                ops = [(op, case) for op, case in ops if not selected or case in selected]
                if ops:
                    run(n, d, p, kind, ops)
