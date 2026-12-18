"""Univariate polynomials over ZZ and QQ: one fixed benchmark run three ways, with the same inputs.

    python3 bench/poly/bench.py sage [CASE...]  # with Sage's own Python (black box)
    node dist/src/cli.js --sage bench/poly/bench.py sagebrush [...] # Sagebrush's Sage mode
    python3 bench/poly/bench.py flint [CASE...]                     # python-flint (black box)

Prints one JSON line per case: {"case", "system", "seconds", "check"}.  seconds is the
least of 5 to 20 runs, the first a warm-up (20 or about half a second for small cases; one run past 2 s); check is a
short hash of the answer, so the three systems' answers can be compared.  Inputs come
from a fixed linear congruential generator, so every system builds the same polynomials.
"""

import hashlib
import json
import sys
import time

sys.tracebacklimit = 0
SYSTEM = sys.argv[1] if len(sys.argv) > 1 else "sage"
ONLY = set(sys.argv[2:])


def lcg(seed):
    x = seed
    while True:
        x = (x * 6364136223846793005 + 1442695040888963407) % 2**64
        yield x >> 33


def coeffs(n, bits, seed):
    """n + 1 integer coefficients of about `bits` bits, nonzero leading one."""
    g = lcg(seed)
    m = 1 << bits
    c = [next(g) % (2 * m + 1) - m for _ in range(n + 1)]
    if c[-1] == 0:
        c[-1] = 1
    return c


def qcoeffs(n, bits, seed):
    """Rational coefficients: numerators of `bits` bits over small denominators."""
    g = lcg(seed + 7)
    return [(c, 1 + next(g) % 9) for c in coeffs(n, bits, seed)]


def mul_coeffs(a, b):
    out = [0] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        for j, y in enumerate(b):
            out[i + j] += x * y
    return out


# ---------------------------------------------------------------- the systems


if SYSTEM in ("sage", "sagebrush"):
    from sage.all import QQ, ZZ, PolynomialRing

    RZ = PolynomialRing(ZZ, "x")
    RQ = PolynomialRing(QQ, "x")

    def zz(c):
        return RZ(c)

    def qq(c):
        return RQ([QQ(a) / QQ(b) for a, b in c])

    def answer(v):
        return str(v)

elif SYSTEM == "flint":
    import flint

    def zz(c):
        return flint.fmpz_poly(c)

    def qq(c):
        return flint.fmpq_poly([flint.fmpq(a, b) for a, b in c])

    def answer(v):
        # python-flint prints polynomials with the highest term first, as Sage does
        return str(v).replace(" ", "").replace("^", "^")

else:
    raise SystemExit("unknown system %r" % SYSTEM)


def resultant(f, g):
    return f.resultant(g)


def discriminant(f):
    return (
        f.discriminant()
        if SYSTEM != "flint"
        else f.discriminant()
        if hasattr(f, "discriminant")
        else None
    )


def compose(f, g):
    return f(g)


def is_squarefree(f):
    return f.is_squarefree()


def gcd(f, g):
    return f.gcd(g)


def lcm(f, g):
    return f.lcm(g) if SYSTEM != "flint" else (f * g) / f.gcd(g)


def mul(f, g):
    return f * g


# ----------------------------------------------------------------- the cases

CASES = []


def case(name, build, op):
    CASES.append((name, build, op))


for n in (28, 56):
    # a shared factor of degree n/2: the resultant is 0
    case(
        "resultant_zz_shared_%d" % n,
        lambda n=n: (
            zz(mul_coeffs(coeffs(n // 2, 20, 1), coeffs(n // 2, 20, 2))),
            zz(mul_coeffs(coeffs(n // 2, 20, 1), coeffs(n // 2, 20, 3))),
        ),
        lambda fg: resultant(*fg),
    )
    case(
        "resultant_qq_dense_%d" % n,
        lambda n=n: (qq(qcoeffs(n, 20, 4)), qq(qcoeffs(n, 20, 5))),
        lambda fg: resultant(*fg),
    )
    case(
        "resultant_zz_dense_%d" % n,
        lambda n=n: (zz(coeffs(n, 20, 4)), zz(coeffs(n, 20, 5))),
        lambda fg: resultant(*fg),
    )
    case("discriminant_zz_dense_%d" % n, lambda n=n: zz(coeffs(n, 20, 6)), discriminant)
    case(
        "discriminant_qq_dense_%d" % n, lambda n=n: qq(qcoeffs(n, 20, 6)), discriminant
    )
case(
    "resultant_zz_dense_128",
    lambda: (zz(coeffs(128, 64, 8)), zz(coeffs(127, 64, 9))),
    lambda fg: resultant(*fg),
)
for n in (16, 48, 128):
    case(
        "compose_qq_shift_%d" % n,
        lambda n=n: (qq(qcoeffs(n, 20, 10)), qq([(1, 1), (1, 1)])),
        lambda fg: compose(*fg),
    )
case(
    "compose_zz_dense_128_16",
    lambda: (zz(coeffs(128, 20, 11)), zz(coeffs(16, 20, 12))),
    lambda fg: compose(*fg),
)
case(
    "compose_qq_dense_24_5",
    lambda: (qq(qcoeffs(24, 12, 23)), qq(qcoeffs(5, 8, 24))),
    lambda fg: compose(*fg),
)
case(
    "is_squarefree_qq_repeated_128",
    lambda: qq(
        [
            (c, 1)
            for c in mul_coeffs(
                mul_coeffs(coeffs(42, 10, 13), coeffs(42, 10, 13)), coeffs(44, 10, 14)
            )
        ]
    ),
    is_squarefree,
)
case(
    "gcd_qq_dense_48",
    lambda: (qq(qcoeffs(48, 20, 15)), qq(qcoeffs(48, 20, 16))),
    lambda fg: gcd(*fg),
)
case(
    "lcm_qq_dense_16",
    lambda: (qq(qcoeffs(16, 20, 17)), qq(qcoeffs(16, 20, 18))),
    lambda fg: lcm(*fg),
)
case(
    "mul_qq_dense_64",
    lambda: (qq(qcoeffs(64, 20, 19)), qq(qcoeffs(64, 20, 20))),
    lambda fg: mul(*fg),
)
case(
    "mul_zz_dense_1024",
    lambda: (zz(coeffs(1024, 64, 21)), zz(coeffs(1024, 64, 22))),
    lambda fg: mul(*fg),
)


def run(name, build, op):
    try:
        x = build()
        t0 = time.perf_counter()
        v = op(x)  # warm-up
        first = time.perf_counter() - t0
        best = first
        # (small cases repeat more: up to 20 runs or about half a second, so a
        # JIT warm-up or one slow run doesn't set the figure; over 2 s, one run)
        spent, runs = first, 1
        while first <= 2 and runs < 20 and (runs < 5 or spent < 0.5):
            t0 = time.perf_counter()
            op(x)
            dt = time.perf_counter() - t0
            best, spent, runs = min(best, dt), spent + dt, runs + 1
        if name.startswith("compose_"):
            # Hash coefficients, independent of polynomial printer syntax.
            coeff = v.coeffs() if SYSTEM == "flint" else v.list()
            value = ",".join(str(c) for c in coeff)
        else:
            value = answer(v) if v is not None else None
        check = hashlib.sha256(value.encode()).hexdigest()[:12] if value is not None else None
    except (
        Exception
    ) as ex:  # an unsupported operation or a refusal: recorded, not timed
        msg = "%s: %s" % (type(ex).__name__, str(ex)[:160])
        print(
            json.dumps({"case": name, "system": SYSTEM, "seconds": None, "error": msg}),
            flush=True,
        )
        return
    print(
        json.dumps({"case": name, "system": SYSTEM, "seconds": best, "check": check}),
        flush=True,
    )


for name, build, op in CASES:
    if not ONLY or name in ONLY:
        run(name, build, op)
