#!/usr/bin/env python3
"""Compare Rill's binary64 distribution results with mpmath (BSD-3-Clause)."""

import argparse
import hashlib
import json
import math
from pathlib import Path
import random
import struct
import sys

from mpmath import mp

sys.path.append(str(Path(__file__).resolve().parents[1] / "lib"))
from _rill.dist import ENTRIES
from _rill.eval import NotSupported, RError, Session
from _rill.parse import parse
from _rill.values import RVector


SEED = 0x52494C4C
PRECISION = 200
FAMILIES = ("norm", "unif", "exp", "binom", "pois", "t", "f")
THRESHOLDS = Path(__file__).with_name("dist-thresholds.json")


def probability_grid(family, log_p):
    """Include the endpoints, the center, and probabilities close to both endpoints."""
    if family in ("t", "f"):
        # Finite degrees of freedom, with small tails on both probability scales.
        if log_p:
            return [-math.inf, -100.0, -32.0, -1.0, -0.6931471805599453, -0.01, -1e-16, 0.0]
        return [0.0, 1e-50, 1e-10, 2.0**-32, 0.01, 0.25, 0.5,
                math.nextafter(0.5, 1.0), 0.95, math.nextafter(1.0, 0.0), 1.0]
    if log_p:
        deep = {"norm": -10000.0, "binom": -700.0}.get(family, -1000.0)
        return [-math.inf, deep, -700.0, -100.0, -32.0, -1.0, -0.6931471805599453, -0.01, -1e-16, 0.0]
    return [0.0, 5e-324, 1e-300, 1e-100, 2.0**-32, 0.01, 0.25, 0.5,
            math.nextafter(0.5, 1.0), 0.95, math.nextafter(1.0, 0.0), 1.0]


def positive_sample(rng, lo, hi):
    """Sample a mantissa and a binary exponent without platform-dependent pow()."""
    return math.ldexp(rng.uniform(1, 2), rng.randrange(lo, hi + 1))


def sample(family, i, rng):
    if family == "t":
        dfs = (0.5, 1.0, 2.0, 5.0, 30.0, 100.0)
        xs = (0.0, -1.0, 1.0, -8.0, 8.0, -40.0, 40.0, -1e8, 1e8)
        return (xs[i] if i < len(xs) else rng.uniform(-40, 40)), dfs[i % len(dfs)]
    if family == "f":
        dfs = ((0.5, 1.0), (1.0, 2.0), (2.0, 5.0), (5.0, 30.0), (30.0, 100.0), (100.0, 0.5))
        xs = (0.0, -1.0, 1.0, 1e-16, 1e16, 0.25, 4.0, 100.0)
        return (xs[i] if i < len(xs) else positive_sample(rng, -30, 29)), *dfs[i % len(dfs)]
    if family == "norm":
        scales = [(0.0, 1.0), (0.0, 2.0**-900), (2.0**900, 2.0**895), (-3.0, 0.25)]
        zs = [0, -1, 1, -8, 8, -38, 38, -40, 40, 40, 2.828, -10, 10, -20, 20, -37, 37, -5, 5, 1e-16]
        if i < len(zs):
            mu, sd = scales[i % len(scales)]
            z = zs[i]
        else:
            mu, sd, z = rng.uniform(-5, 5), rng.uniform(0.1, 5), rng.uniform(-36, 36)
        return mu + sd * z, mu, sd
    if family == "unif":
        # Probe each interval at both endpoints, one double inside either end, and the midpoint.
        intervals = [(-1.0, 1.0), (0.0, 2.0**-1022), (-2.0**1000, 2.0**999), (-5.0, -1.0)]
        if i < 5 * len(intervals):
            a, b = intervals[i % len(intervals)]
            x = (a, b, math.nextafter(a, b), math.nextafter(b, a), a / 2 + b / 2)[i // len(intervals)]
        else:
            a, b = rng.uniform(-4, 0), rng.uniform(0, 4)
            x = a + (b - a) * rng.uniform(-0.1, 1.1)
        return x, a, b
    if family == "exp":
        rates = (1.0, 2.0**-996, 2.0**996, 3.0)
        zs = [0, 1e-300, 1e-30, 1e-16, 0.5, -1, 1e-16, 5, 1, 700, 740, 1000, 5e-324, 1e-300, 1e-30, 2]
        if i < len(zs):
            rate, z = rates[i % len(rates)], zs[i]
        else:
            rate, z = positive_sample(rng, -500, 499), positive_sample(rng, -50, 9)
        return z / rate, rate
    if family == "binom":
        edges = [(32, 0.5, -1), (32, 0.5, 0), (32, 0.5, 16), (32, 0.5, 32),
                 (1024, 0.5, 25), (1024, 0.5, 999), (10**9, 1e-8, 1),
                 (10**6, 1 - 1e-5, 999980), (25, 1e-300, 1), (25, 1e-30, 10),
                 (1, 0.5, 0), (1024, 0.5, 0)]
        if i < len(edges):
            n, p, x = edges[i]
        else:
            n, p = rng.randrange(1, 1025), rng.uniform(0.005, 0.995)
            x = min(n, max(0, round(n * p + rng.uniform(-12, 12) * math.sqrt(n * p * (1 - p)))))
        return x, n, p
    edges = [(1.0, -1), (1.0, 0), (1e-300, 0), (1e-300, 1), (1e-30, 10),
             (0.25, 50), (10.0, 0), (10.0, 250), (1024.0, 25), (1024.0, 1024),
             (1024.0, 1850), (1024.0, 2000)]
    if i < len(edges):
        lam, x = edges[i]
    else:
        lam = positive_sample(rng, -20, 9)
        x = max(0, round(lam + rng.uniform(-24, 24) * math.sqrt(lam)))
    return x, lam


def cases(name):
    """Generate the seeded grid, then append fixed regression boundaries."""
    kind, family = name[0], name[1:]
    rng = random.Random(f"{SEED}:{name}")
    for lower in ((True,) if kind == "d" else (True, False)):
        for log_p in (False, True):
            probs = probability_grid(family, log_p) if kind == "q" else []
            for i in range(68 if kind == "d" else 34):
                x, *params = sample(family, i, rng)
                if kind == "q":
                    if i < len(probs):
                        x = probs[i]
                    elif family in ("t", "f") and log_p:
                        x = -positive_sample(rng, -30, 6)
                    elif family in ("t", "f"):
                        x = rng.random() if i % 3 == 0 else positive_sample(rng, -160, -5)
                    elif log_p:
                        x = -positive_sample(rng, -46, 8)
                    else:
                        x = rng.random() if i % 3 == 0 else positive_sample(rng, -1022, -5)
                yield (x, *params), lower, log_p
    if name == "dt":
        # Cauchy densities stay nonzero/subnormal even when binary64 x*x overflows.
        # Append rather than renumbering the existing pointwise pins.
        yield (1e155, 1.0), True, False
        yield (-1e155, 1.0), True, False


def log_complement(lp):
    if lp < -mp.ln(2):
        return mp.log1p(-mp.exp(lp))
    return mp.log(-mp.expm1(lp))


def density(family, x, params):
    """Log density or mass, formed before converting to the requested scale."""
    if family == "t":
        nu, = params
        return (mp.loggamma((nu + 1) / 2) - mp.loggamma(nu / 2)
                - mp.log(nu * mp.pi) / 2 - (nu + 1) / 2 * mp.log1p(x*x / nu))
    if family == "f":
        nu1, nu2 = params
        a, b = nu1 / 2, nu2 / 2
        if x < 0:
            return -mp.inf
        if x == 0:
            return mp.inf if a < 1 else (mp.zero if a == 1 else -mp.inf)
        return a * mp.log(nu1 / nu2) + (a - 1) * mp.log(x) - mp.log(mp.beta(a, b)) - (a + b) * mp.log1p(nu1*x / nu2)
    if family == "norm":
        mu, sd = params
        return -((x - mu) / sd)**2 / 2 - mp.log(2 * mp.pi) / 2 - mp.log(sd)
    if family == "unif":
        a, b = params
        return -mp.log(b - a) if a <= x <= b else -mp.inf
    if family == "exp":
        rate, = params
        return mp.log(rate) - x * rate if x >= 0 else -mp.inf
    if family == "binom":
        n, p = params
        if not 0 <= x <= n:
            return -mp.inf
        return mp.log(mp.binomial(n, x)) + x * mp.log(p) + (n - x) * mp.log1p(-p)
    lam, = params
    return x * mp.log(lam) - lam - mp.loggamma(x + 1) if x >= 0 else -mp.inf


def discrete_tails(family, x, params):
    if x < 0:
        return -mp.inf, mp.zero
    if family == "binom":
        n, p = params
        if x >= n:
            return mp.zero, -mp.inf
        lower = x < mp.floor((n + 1) * p)
        if lower:
            small = mp.betainc(n - x, x + 1, 0, 1 - p, regularized=True)
        else:
            small = mp.betainc(x + 1, n - x, 0, p, regularized=True)
    else:
        lam, = params
        lower = x < mp.floor(lam)
        a, b = (lam, mp.inf) if lower else (0, lam)
        small = mp.gammainc(x + 1, a, b, regularized=True)
    tails = mp.log(small), mp.log1p(-small)
    return tails if lower else tails[::-1]


def log_tails(family, x, params):
    """Log probabilities of X <= x and X > x, keeping both tails."""
    if family == "t":
        nu, = params
        small = mp.betainc(nu / 2, mp.mpf('0.5'), 0, nu / (nu + x*x), regularized=True) / 2
        tails = mp.log(small), mp.log1p(-small)
        return tails if x <= 0 else tails[::-1]
    if family == "f":
        if x <= 0:
            return -mp.inf, mp.zero
        nu1, nu2 = params
        a, b = nu1 / 2, nu2 / 2
        ratio = nu1 * x / nu2
        lower = mp.betainc(a, b, 0, ratio / (1 + ratio), regularized=True)
        upper = mp.betainc(b, a, 0, 1 / (1 + ratio), regularized=True)
        # Evaluate both beta tails directly, then complement only the smaller one.
        if lower <= upper:
            return mp.log(lower), mp.log1p(-lower)
        return mp.log1p(-upper), mp.log(upper)
    if family == "norm":
        mu, sd = params
        z = (x - mu) / sd
        small = mp.erfc(abs(z) / mp.sqrt(2)) / 2
        tails = mp.log(small), mp.log1p(-small)
        return tails if z <= 0 else tails[::-1]
    if family == "unif":
        a, b = params
        if x <= a:
            return -mp.inf, mp.zero
        if x >= b:
            return mp.zero, -mp.inf
        if x - a <= b - x:
            small = (x - a) / (b - a)
            return mp.log(small), mp.log1p(-small)
        small = (b - x) / (b - a)
        return mp.log1p(-small), mp.log(small)
    if family == "exp":
        rate, = params
        upper = -max(0, x) * rate
        return log_complement(upper), upper
    return discrete_tails(family, x, params)


def normal_quantile(lp, up):
    small = min(lp, up)
    if small == -mp.inf:
        z = mp.inf
    elif small > -mp.ln(4):
        # Center the probability with expm1 so values close to 1/2 keep their sign and magnitude.
        z = mp.sqrt(2) * mp.erfinv(-mp.expm1(small + mp.ln(2)))
    else:
        # Bracket the positive root of log(P(Z > z)) = small, even below binary64 underflow.
        lo, hi = mp.zero, mp.sqrt(-2 * small)
        for _ in range(mp.prec):
            mid = (lo + hi) / 2
            if mp.log(mp.erfc(mid / mp.sqrt(2)) / 2) > small:
                lo = mid
            else:
                hi = mid
        z = (lo + hi) / 2
    return -z if lp < up else z


def quantile(family, lp, up, params):
    if family in ("t", "f"):
        if lp == -mp.inf:
            return -mp.inf if family == "t" else mp.zero
        if up == -mp.inf:
            return mp.inf
        if family == "t" and lp == up:
            return mp.zero
        # Invert in log(x), retaining relative accuracy for tiny positive roots.
        # Student t is symmetric: invert its smaller tail on the positive side.
        def reached(logx):
            left, right = log_tails(family, mp.exp(logx), params)
            if family == "t":
                return right <= min(lp, up)
            return left >= lp if lp <= up else right <= up
        lo, hi = -mp.one, mp.one
        while reached(lo):
            lo *= 2
        while not reached(hi):
            hi *= 2
        for _ in range(mp.prec + 16):
            mid = (lo + hi) / 2
            if reached(mid):
                hi = mid
            else:
                lo = mid
        x = mp.exp((lo + hi) / 2)
        return -x if family == "t" and lp < up else x
    if family == "norm":
        mu, sd = params
        return mu + sd * normal_quantile(lp, up)
    if family == "unif":
        a, b = params
        return a * mp.exp(up) + b * mp.exp(lp)
    if family == "exp":
        rate, = params
        return -up / rate

    hi = int(params[0]) if family == "binom" else 1
    if lp == -mp.inf:
        return 0
    if up == -mp.inf:
        return hi if family == "binom" else mp.inf

    def reached(x):
        left, right = discrete_tails(family, x, params)
        return left >= lp if lp <= up else right <= up

    if family == "pois":
        while not reached(hi):
            hi *= 2
    lo = -1
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if reached(mid):
            hi = mid
        else:
            lo = mid
    return hi


def reference(name, args, lower, log_p):
    kind, family = name[0], name[1:]
    x, *params = map(mp.mpf, args)
    if kind == "d":
        lp = density(family, x, params)
        return (lp if log_p else mp.exp(lp)), lp
    if kind == "p":
        lp, up = log_tails(family, x, params)
        selected = lp if lower else up
        return (selected if log_p else mp.exp(selected)), min(lp, up)
    lp, up = (x, log_complement(x)) if log_p else (mp.log(x), mp.log1p(-x))
    if not lower:
        lp, up = up, lp
    return quantile(family, lp, up, params), min(lp, up)


def r_call(name, args, lower, log_p):
    values = ", ".join(str(arg).replace("inf", "Inf") for arg in args)
    log = "TRUE" if log_p else "FALSE"
    flags = f"log = {log}" if name[0] == "d" else f"lower.tail = {'TRUE' if lower else 'FALSE'}, log.p = {log}"
    return f"{name}({values}, {flags})"


def rill_value(call):
    session = Session(lambda _: None, lambda _: None)
    try:
        result = session.evaluate(parse(call)[0])
    except (NotSupported, RError, ArithmeticError) as exc:
        return f"{type(exc).__name__}: {exc}"
    if not isinstance(result, RVector) or result.type != "double" or len(result.data) != 1:
        return "expected one Rill double"
    value = result.data[0]
    if session.warnings:
        return f"{value!r} (warning: {session.warnings[0][1]})"
    return value


def round_binary64(value):
    # mpmath converts to 53 bits before scaling to double. Round subnormals directly in
    # units of the least subnormal to avoid rounding twice at a subnormal midpoint.
    if 0 < abs(value) < sys.float_info.min:
        return math.ldexp(int(mp.nint(mp.ldexp(value, 1074))), -1074)
    return float(value)


def ulps(want, got):
    """Count representable steps from the correctly rounded result, identifying -0 with +0."""
    if not isinstance(got, float) or math.isnan(got) or math.isnan(want):
        return math.inf
    if not math.isfinite(want) or not math.isfinite(got):
        return 0 if want == got else math.inf

    def rank(x):
        bits, = struct.unpack(">q", struct.pack(">d", x))
        return -(bits + 2**63) if bits < 0 else bits

    return abs(rank(got) - rank(want))


def points(name):
    return [(r_call(name, *case), *case) for case in cases(name)]


def grid_hash(rows):
    return hashlib.sha256("\n".join(row[0] for row in rows).encode("ascii")).hexdigest()


def check(names, thresholds):
    failed = False
    deep_tail = -32 * mp.ln(2)
    for name in names:
        rows = points(name)
        limits = thresholds[name]
        if limits["grid_sha256"] != grid_hash(rows):
            raise ValueError(f"{name}: grid changed; review the per-point thresholds")
        exceptions = limits["points"]
        r_matched = {str(i) for i in limits.get("r_matched_inexactness", [])}
        indices = {str(i) for i in range(len(rows))}
        if any(i not in indices or type(n) is not int or n < 0
               for i, n in exceptions.items()):
            raise ValueError(f"{name}: invalid point threshold")
        if not r_matched <= set(exceptions):
            raise ValueError(f"{name}: R-matched annotations must name pinned outliers")
        worst = outliers = regressions = 0
        for i, (call, args, lower, log_p) in enumerate(rows):
            want, tail = reference(name, args, lower, log_p)
            got = rill_value(call)
            rounded = round_binary64(want)
            distance = ulps(rounded, got)
            target = 4 if tail <= deep_tail else 2
            threshold = exceptions.get(str(i), target)
            worst = max(worst, distance)
            regression = distance > threshold
            if distance > target or regression:
                outliers += distance > target
                regressions += regression
                label = ("REGRESSION" if regression else
                         "R-MATCHED-INEXACTNESS" if str(i) in r_matched else "OUTLIER")
                print(f"{label} {name}/{i} {call} | reference {mp.nstr(want, 25)} "
                      f"(rounded {rounded!r}) | Rill {got!r} | {distance} ulps "
                      f"(target {target}, threshold {threshold})")
        print(f"{name}: {len(rows)} points, max {worst} ulps, {outliers} outliers, {regressions} regressions")
        failed |= regressions > 0
    return int(failed)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    expected = {kind + family for family in FAMILIES for kind in "dpq"}
    parser.add_argument("--function", choices=sorted(expected), help="run one function's grid")
    args = parser.parse_args()
    thresholds = json.loads(THRESHOLDS.read_text(encoding="utf-8"))
    if set(ENTRIES) != expected or set(thresholds) != expected:
        parser.error("distribution inventory changed; update the reference grid and thresholds")
    sys.tracebacklimit = 0
    print(f"mpmath reference at {PRECISION} bits, grid seed {SEED:#x}")
    with mp.workprec(PRECISION):
        return check([args.function] if args.function else sorted(expected), thresholds)


if __name__ == "__main__":
    sys.exit(main())
