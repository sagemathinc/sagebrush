#!/usr/bin/env python3
"""The CR tier's correctness corpus (design/mpfloat.md, P0): every operation at
every precision in all five rounding modes, on fixed operands and on operands
chosen to be hard to round, with each result written exactly.

The same file runs in two Pythons and their outputs are compared line by line
(compare.py):

    python bench/mpfloat/corpus.py > sagebrush.jsonl          # Sagebrush's package
    sage -python bench/mpfloat/corpus.py > mpfr.jsonl         # native Sage (MPFR), as a black box

Every operand is a dyadic rational that the field holds exactly, so the two
sides start from the same numbers. A result is written as Sage's
sign_mantissa_exponent() with the mantissa made odd (or nan / +inf / -inf / +0
/ -0), so equal lines mean bit-identical results. The last line, {"end": n},
marks a complete run.
"""
import json
import random
import sys

try:
    from sagebrush.sage import QQ, Integer, RealField
    SIDE = "sagebrush"
except ImportError:
    try:
        from sage.all import QQ, Integer, RealField
        SIDE = "sage"
    except ImportError:  # (no field: enough for keys(), which compare.py imports this file for)
        from fractions import Fraction as QQ
        Integer = RealField = SIDE = None

PRECS = [53, 64, 113, 128, 256, 1000]
MODES = ["RNDN", "RNDZ", "RNDU", "RNDD", "RNDA"]
UNARY = ["sqrt", "exp", "log", "sin", "cos", "atan"]
BINARY = ["add", "sub", "mul", "div", "pow"]
ALL = BINARY + UNARY
ARITH = ["add", "sub", "mul", "div", "sqrt"]


def dyadic(m, e):
    return QQ(m) * QQ(2) ** e


def operands(p, rng):
    """(name, x, y) triples as exact rationals, each held exactly at p bits."""
    out = []
    top = 2 ** p
    # fixed values
    for name, x, y in [("sqrt2-ish", dyadic(top * 7 // 5 | 1, -p), dyadic(top * 11 // 10 | 1, -p)),
                       ("small", dyadic(3, -40), dyadic(5, -3)),
                       ("large", dyadic(top - 1, 20), dyadic(top // 3 | 1, -p + 2)),
                       ("negative", -dyadic(top * 5 // 7 | 1, -p + 1), dyadic(top * 9 // 8 | 1, -p))]:
        out.append((name, x, y))
    # random mantissas, random exponents
    for i in range(6):
        m1 = rng.randrange(top // 2, top) * rng.choice([1, -1])
        m2 = rng.randrange(top // 2, top)
        out.append(("random%d" % i, dyadic(m1, -p + rng.randrange(-4, 5)), dyadic(m2, -p + rng.randrange(-4, 5))))
    # hard to round: products and quotients that land next to a midpoint, squares
    # one ulp off, and arguments where exp/log/sin/atan sit just past 1 or 0
    h = 2 ** (p // 2)
    # (2^k + 1)(2^(p-k) + 1) = 2^p + 2^(p-k) + 2^k + 1 and (2^k + 1)(2^(p-k) + 3)
    # have p + 1 bits ending in 1: exact ties at every p, the first rounding to
    # nearest down (its kept last bit is even), the second up
    k = p // 2
    out.append(("mul-tie-down", dyadic(2 ** k + 1, 0), dyadic(2 ** (p - k) + 1, 0)))
    out.append(("mul-tie-up", dyadic(2 ** k + 1, 0), dyadic(2 ** (p - k) + 3, 0)))
    out.append(("div-near-one", dyadic(top - 1, -p), dyadic(top - 3, -p)))
    s = rng.randrange(h // 2, h)
    # a square of a p/2-bit integer, one off: its root is next to an integer
    out.append(("sqrt-square-plus", dyadic(s * s + 1, 0), dyadic(1, 0)))
    out.append(("sqrt-square-minus", dyadic(s * s - 1, 0), dyadic(1, 0)))
    for k in (p // 2, p - 1, p + 3, 2 * p):
        out.append(("tiny-2^-%d" % k, dyadic(1, -k), dyadic(1, -k)))
        # (at k >= p, 1 + 2^-k is not in the field: the number just above 1 instead)
        out.append(("one-plus-2^-%d" % k, 1 + dyadic(1, -min(k, p - 1)), dyadic(3, -k)))
    # signs: a negative base to an integer power, a positive one to a negative power
    out.append(("pow-neg-base", -dyadic(top - 1, -p + 2), dyadic(3, 0)))
    out.append(("pow-neg-exp", dyadic(top - 1, -p + 2), dyadic(-3, 0)))
    out.append(("pow-small-ints", dyadic(-2, 0), dyadic(3, 0)))
    out = [(name, fit(x, p), fit(y, p), ALL) for name, x, y in out]
    # specials, built in the field: signed zeros, NaN, infinities
    out.append(("signed-zero", "-0", "+0", ALL))
    out.append(("zero-neg-one", "+0", -1, ALL))
    out.append(("nan", "nan", 1, ALL))
    out.append(("infinities", "+inf", "-inf", ALL))
    # the ends of the exponent range (arithmetic only: argument reduction of
    # 2^(2^62) is not a benchmark); written with the odd mantissa, see exact()
    out.append(("near-emin", ("2^", -2 ** 62), 2, ARITH))
    # underflow off the tie (x / 2 above is exactly half the smallest positive
    # number, to nearest +0): x * 3/4 and x / (3/2) lie above half of it and
    # round to nearest up to it, so returning zero on every underflow fails;
    # x * -1/2 is the negative tie, to nearest -0
    out.append(("near-emin-above-half", ("2^", -2 ** 62), QQ(3) / 4, ARITH))
    out.append(("near-emin-div-above-half", ("2^", -2 ** 62), QQ(3) / 2, ARITH))
    out.append(("near-emin-neg-tie", ("2^", -2 ** 62), -QQ(1) / 2, ARITH))
    # double rounding: the next number above u times the one below 1/2 is
    # u/2 (1 + 2^-p - 2^(1-2p)), above the tie by less than half an ulp at p
    # bits, so to nearest it is u, but rounding to p bits first makes it the tie
    out.append(("near-emin-double-round", ("2^", -2 ** 62, 1 + dyadic(1, 1 - p)), dyadic(2 ** p - 1, -p - 1), ARITH))
    out.append(("near-emax", ("2^", 2 ** 62 - 2), 2, ARITH))
    return out


def fit(q, p):
    """q cut to its leading p bits (truncated toward zero), so the field holds
    it exactly: a dyadic rational num / 2^k."""
    if callable(q.numerator):
        num, den = q.numerator(), q.denominator()
    else:  # (a Python Fraction, without a field: see keys())
        num, den = q.numerator, q.denominator
    sign = -1 if num < 0 else 1
    num = abs(num)
    extra = int(num).bit_length() - p
    if extra > 0:
        num = (num >> extra) << extra
    return sign * QQ(num) / QQ(den)


def held(R, q):
    """q as an element of R, exactly (every corpus operand is representable).
    A string is a special value; ("2^", e) is 2^e and ("2^", e, m) is m 2^e,
    built in the field (m held exactly at p bits, so the product is exact)."""
    if isinstance(q, str):
        return R(q)
    if isinstance(q, tuple):
        return R(2) ** Integer(q[1]) * (held(R, q[2]) if len(q) > 2 else 1)
    x = R(q)
    assert x.exact_rational() == q, (q, R)
    return x


def exact(v):
    if not hasattr(v, "is_NaN"):
        import math
        f = float(v)
        if math.isnan(f):
            return "nan"
        if math.isinf(f):
            return "+inf" if f > 0 else "-inf"
        if f == 0:
            return "-0" if math.copysign(1, f) < 0 else "+0"
    elif v.is_NaN():
        return "nan"
    elif v.is_infinity():
        return "+inf" if v > 0 else "-inf"
    elif v == 0:
        return "-0" if str(v).startswith("-") else "+0"
    if hasattr(v, "sign_mantissa_exponent"):
        s, m, e = v.sign_mantissa_exponent()
    else:
        # (a Python float, as older Sagebrush's RealField(53) with RNDN held)
        num, den = float(v).as_integer_ratio()
        s, m, e = (1 if num > 0 else -1), abs(num), -(den.bit_length() - 1)
    # the odd mantissa: the same number has one form (Sage pads to the
    # precision, and near the exponent ends the two sides pad differently)
    m = abs(m)
    while m % 2 == 0:
        m //= 2
        e += 1
    return "%d:%x:%d" % (s, m, e)


def run(op, R, x, y):
    try:
        if op == "add":
            v = x + y
        elif op == "sub":
            v = x - y
        elif op == "mul":
            v = x * y
        elif op == "div":
            v = x / y
        elif op == "pow":
            # (a negative base only to an integer power: else the result is complex)
            v = x ** y if (x >= 0 or y.is_integer()) else abs(x) ** y
        elif op == "sqrt":
            v = x.sqrt() if x >= 0 else abs(x).sqrt()
        elif op == "log":
            v = abs(x).log()
        elif op == "atan":
            v = x.arctan()
        else:
            v = getattr(x, op)()
        return exact(v)
    except Exception as e:  # (an error is a result too: its type is compared)
        return "error:" + type(e).__name__


SEED = 20261208


def keys():
    """Every (prec, rnd, case, op) of a complete run, in the order main() writes
    them. The cases' names don't depend on the field, so this runs without one:
    compare.py checks that each run covers exactly these."""
    rng = random.Random(SEED)
    return [(p, mode, name, op) for p in PRECS for cases in [operands(p, rng)]
            for mode in MODES for name, _, _, ops in cases for op in ops]


def main():
    if RealField is None:
        sys.exit("corpus.py runs in Sagebrush's Python package or in sage -python")
    rng = random.Random(SEED)
    n = 0
    for p in PRECS:
        cases = operands(p, rng)
        for mode in MODES:
            R = RealField(p, rnd=mode)
            for name, qx, qy, ops in cases:
                x, y = held(R, qx), held(R, qy)
                for op in ops:
                    row = {"prec": p, "rnd": mode, "case": name, "op": op, "result": run(op, R, x, y)}
                    print(json.dumps(row, sort_keys=True), flush=True)
                    n += 1
    print(json.dumps({"end": n}))
    print("%s: %d results" % (SIDE, n), file=sys.stderr)


if __name__ == "__main__":
    main()
