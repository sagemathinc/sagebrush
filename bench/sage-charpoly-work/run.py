"""Calibration of matrix.charpoly_work (lib/_sage_rdf.py: _spectrum_work,
_square_work, _repeated_work, _yun_work): the whole call's time against the
charge production admits for it (_eigen_charge and _sv_charge, the same
functions the routes call, so complex fields are priced with cx=True, and
Yun's step on top where it runs), for eigenvalues and singular values over
RR, CC, RealField(p) and ComplexField(p), over the number of rows m, the
columns n and the entries' binary exponents (their exact bit sizes), dense
matrices whose characteristic polynomial's coefficients grow to about n b
bits; and over RR in the doubles' range, the repeated-root detector
(_repeated_work), alone (squarefree: then LAPACK, whose time is counted
too) and followed by the exact route with Yun's step (two equal blocks).

    node dist/src/cli.js --sage bench/sage-charpoly-work/run.py GROUP

GROUP is one of the names in GROUPS below (each well under a minute in the
CLI); every line printed is one case as JSON.  bench/sage-charpoly-work/
results.md has the table of a run and the time per charged unit."""
import json
import random
import sys
import time

import _sage_rdf as S


def entries(rng, count, E, F):
    """count entries of F with exponents in [-E/2, E/2], the two ends both
    present (so the span is E bits: past 500, the exact route)."""
    out = []
    for i in range(count):
        k = -E // 2 if i == 0 else (E // 2 if i == 1 else rng.randint(-E // 2, E // 2))
        if S._is_complex_base(F):
            # (full mantissas at F's precision, real and imaginary parts)
            p = int(F.precision())
            Rr = RealField(p)
            x = (Rr(rng.getrandbits(p) | (1 << (p - 1))) / Rr(2) ** p) * Rr(2) ** k * rng.choice([-1, 1])
            y = (Rr(rng.getrandbits(p) | (1 << (p - 1))) / Rr(2) ** p) * Rr(2) ** rng.randint(-E // 2, E // 2)
            x = F(x, y)
        else:
            # (a full mantissa at F's precision)
            p = int(F.precision())
            x = (F(rng.getrandbits(p) | (1 << (p - 1))) / F(2) ** p) * F(2) ** k * rng.choice([-1, 1])
        out.append(x)
    rng.shuffle(out)
    return out


def case(kind, F, m, n, E, seed):
    rng = random.Random(seed)
    if kind == "eig-repeated":
        # (two equal dense blocks: a squared characteristic polynomial, Yun's route)
        k = m // 2
        B = entries(rng, k * k, E, F)
        z = F(0)
        A = matrix(F, m, m, [B[i * k + j] if i < k and j < k else (B[(i - k) * k + j - k] if i >= k and j >= k else z)
                             for i in range(m) for j in range(m)])
    else:
        A = matrix(F, m, n, entries(rng, m * n, E, F))
    cx = S._is_complex_base(F)
    if kind.startswith("eig"):
        # (production's charge: the route's admitted work, and Yun's step on
        # top where it runs: always admitted with the repeated-root route)
        route, b, units = S._eigen_charge(A)
        if route == "repeated" or kind == "eig-repeated":
            units += S._yun_work(m, b)
        t = time.time()
        A.eigenvalues()
    else:
        route, bh, units, wide = S._sv_charge(A)
        t = time.time()
        A.singular_values()
    dt = time.time() - t
    exact = route != "lapack"
    field = ("CC" if F is CC else "C%d" % F.precision()) if cx else ("RR" if F is RR else "R%d" % F.precision())
    print(json.dumps({"kind": kind, "field": field, "m": m, "n": n, "E": E, "route": route, "exact_route": exact,
                      "units": units, "seconds": round(dt, 4), "us_per_unit": round(dt / units * 1e6, 4) if units else None}))
    sys.stdout.flush()


GROUPS = {
    "eig-rr-small": [("eig", RR, k, k, E) for k in (2, 3, 4, 5, 6) for E in (600, 1200, 2000)],
    "eig-rr-big": [("eig", RR, k, k, E) for k in (8, 10, 12) for E in (600, 1200)],
    "eig-rr-repeated": [("eig-repeated", RR, k, k, E) for k in (2, 4, 6) for E in (600, 1200)],
    "eig-cc-repeated": [("eig-repeated", CC, k, k, 600) for k in (2, 4)],
    "eig-cc-small": [("eig", CC, k, k, E) for k in (2, 3, 4, 5) for E in (8, 600, 1200)],
    "eig-cc-6": [("eig", CC, 6, 6, E) for E in (8, 600)],
    "eig-cc-big": [("eig", CC, k, k, 8) for k in (8, 10, 12)],
    "svd-rr-wide": [("svd", RR, m, n, 1200) for m in (1, 2) for n in (1, 64, 1024, 8192)],
    "svd-rr-rows": [("svd", RR, m, n, E) for m in (3, 4, 5) for n in (4, 64) for E in (600, 1200)],
    "svd-rr-6": [("svd", RR, 6, n, 600) for n in (6, 64)],
    "svd-cc": [("svd", CC, m, n, E) for m in (1, 2, 3) for n in (1, 64, 1024) for E in (600, 1200)],
    "svd-cc-4": [("svd", CC, 4, n, 600) for n in (4, 64)],
    # RealField(p) precision decades (more than 53 bits: always the exact route)
    "eig-prec": [("eig", RealField(p), k, k, E) for p in (100, 500, 2000, 10000) for k in (3, 6) for E in (8, 600)],
    "svd-prec": [("svd", RealField(p), m, n, E) for p in (53, 100, 500, 2000, 10000) for m in (2, 4) for n in (4, 64) for E in (8, 600)],
    # ComplexField(p) precision decades (always the exact route for eigenvalues; singular values past 53 bits
    # or past the doubles' range), _polished's Newton steps and A*A^H at the field's precision
    "eig-cprec": [("eig", ComplexField(p), k, k, E) for p in (53, 100, 500, 2000, 10000) for k in (3, 6) for E in (8, 600)],
    "svd-cprec": [("svd", ComplexField(p), m, n, E) for p in (53, 100, 500, 2000, 10000) for m in (2, 4) for n in (4, 64) for E in (8, 600)],
    # RR in the doubles' range by default: the repeated-root detector, then LAPACK (squarefree) or the exact
    # route with Yun's step (two equal dense blocks)
    "eig-rr-detector": [("eig", RR, k, k, E) for k in (2, 5, 10, 20, 50, 100, 200) for E in (8, 300)],
    "eig-rr-detector-repeated": [("eig-repeated", RR, k, k, E) for k in (2, 4, 6, 8, 10) for E in (8, 300)],
}

# (warm-up calls first, one on each route: the first one's imports aren't the route's work)
matrix(RR, [[RR(2) ** 600, 0], [0, 1]]).eigenvalues()
matrix(RR, [[2, 1], [0, 3]]).eigenvalues()
matrix(RR, [[2, 0], [0, 2]]).eigenvalues()
matrix(CC, [[1, 2], [3, 4]]).eigenvalues()
matrix(RR, [[RR(2) ** 600, 1], [0, 1]]).singular_values()
matrix(RealField(100), [[1, 2], [3, 4]]).singular_values()
matrix(ComplexField(100), [[1, 2], [3, 4]]).singular_values()
for i, c in enumerate(GROUPS[sys.argv[1]]):
    case(*c, seed=1000 * i + 7)
