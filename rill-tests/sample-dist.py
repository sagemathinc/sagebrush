#!/usr/bin/env python3
"""Random samples behind the counts of design/rill.md section 14 for dnorm, dexp, pexp, qexp, qunif and pnorm.

python3 rill-tests/sample-dist.py [--n N] [--r RSCRIPT] [NAME...]: for each sample N points (20,000) from random.Random("52494C4C:NAME"),
the worst error against mpmath (250 bits) and its arguments, and with --r how many doubles are R's and R's worst error.  Errors are in
ulps of the exact result (units of 2^-1074 below 2^-1022), for qunif in ulps of the larger end."""
import argparse
import math
import os
from pathlib import Path
import random
import subprocess
import sys
import tempfile

from mpmath import mp

sys.path.append(str(Path(__file__).resolve().parents[1] / "lib"))
from _rill import dist

mp.prec = 250
M = mp.mpf


def normal(zlo, zhi, scaled):
    def draw(r):
        mu, sd = (r.uniform(-5, 5), math.exp(r.uniform(-6, 6))) if scaled else (0.0, 1.0)
        return mu + r.choice((-1, 1)) * r.uniform(zlo, zhi) * sd, mu, sd
    return draw


def small_sd(r):
    sd = math.ldexp(r.uniform(1, 2), r.randrange(-1000, -900))
    return r.uniform(37, 50) * sd, 0.0, sd


def times_rate(r):
    # rate from 1e-3 to 1e3, rate x from 1e-6 to 650, both evenly in the log
    rate = math.exp(r.uniform(math.log(1e-3), math.log(1e3)))
    return math.exp(r.uniform(math.log(1e-6), math.log(650))) / rate, rate


def prob_rate(log):
    def draw(r):
        rate = math.exp(r.uniform(math.log(1e-3), math.log(1e3)))
        return (-math.exp(r.uniform(-30, 6)) if log else r.random()), rate
    return draw


def interval(log):
    def draw(r):
        # ends with two decimals, p with three
        a = round(r.uniform(-100, 100), 2)
        b = round(a + r.uniform(0.01, 100), 2)
        return (-math.exp(r.uniform(-30, 4)) if log else r.randrange(1001) / 1000), a, max(b, a + 0.01)
    return draw


def z2(x, mu, sd):
    return ((M(x) - M(mu)) / M(sd)) ** 2 / 2


def dnorm(x, mu, sd):
    return mp.exp(-z2(x, mu, sd)) / (mp.sqrt(2 * mp.pi) * M(sd))


def lognorm(x, mu, sd):
    return -(z2(x, mu, sd) + mp.log(2 * mp.pi) / 2 + mp.log(M(sd)))


def comp(lp):  # log(1 - exp(lp))
    return mp.log(-mp.expm1(lp)) if lp > -1 else mp.log1p(-mp.exp(lp))


def share(p, a, b, lower, log):
    q = mp.exp(M(p)) if log else M(p)
    return M(a) + q * (M(b) - M(a)) if lower else M(b) - q * (M(b) - M(a))


T, F = True, False
flags = {(T, F): "", (F, F): ", F", (T, T): ", T, T", (F, T): ", F, T"}
SAMPLES = {
    "dnorm-near": (normal(0, 5, F), "dnorm", (F,), dnorm), "dnorm-far": (normal(5, 38.5, F), "dnorm", (F,), dnorm),
    "dnorm-scaled": (normal(0, 38.5, T), "dnorm", (F,), dnorm), "dnorm-small-sd": (small_sd, "dnorm", (F,), dnorm),
    "dnorm-log": (normal(0, 38.5, F), "dnorm", (T,), lognorm),
    "dnorm-log-mean": (lambda r: (r.uniform(-100, 100), r.uniform(-100, 100), 1.0), "dnorm", (T,), lognorm),
    "dnorm-log-scaled": (normal(0, 38.5, T), "dnorm", (T,), lognorm),
    "dexp": (times_rate, "dexp", (F,), lambda x, r: M(r) * mp.exp(-M(r) * x)),
    "pexp-lower": (times_rate, "pexp", (T, F), lambda x, r: -mp.expm1(-M(r) * x)),
    "pexp-upper": (times_rate, "pexp", (F, F), lambda x, r: mp.exp(-M(r) * x)),
    "pexp-lower-log": (times_rate, "pexp", (T, T), lambda x, r: comp(-M(r) * x)),
    "pexp-upper-log": (times_rate, "pexp", (F, T), lambda x, r: -M(r) * x),
    "qexp-lower": (prob_rate(F), "qexp", (T, F), lambda p, r: -mp.log1p(-M(p)) / M(r)),
    "qexp-upper": (prob_rate(F), "qexp", (F, F), lambda p, r: -mp.log(M(p)) / M(r)),
    "qexp-lower-log": (prob_rate(T), "qexp", (T, T), lambda p, r: -comp(M(p)) / M(r)),
    "qexp-upper-log": (prob_rate(T), "qexp", (F, T), lambda p, r: -M(p) / M(r)),
    "pnorm-tail": (lambda r: (r.uniform(-38.4, -5), 0.0, 1.0), "pnorm", (T, F), lambda x, m, s: mp.erfc(-M(x) / mp.sqrt(2)) / 2),
}
for _l, _g in flags:
    SAMPLES["qunif-" + ("lower" if _l else "upper") + ("-log" if _g else "")] = (
        interval(_g), "qunif", (_l, _g), lambda p, a, b, _l=_l, _g=_g: share(p, a, b, _l, _g))


def r_values(rscript, fn, fl, points):
    """R's doubles for the points, written and read as hexadecimal."""
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "args")
        Path(path).write_text("\n".join(float(v).hex() for p in points for v in p) + "\n")
        tail = "".join(", " + ("TRUE" if f else "FALSE") for f in fl)
        cols = ", ".join("v[%d, ]" % (i + 1) for i in range(len(points[0])))
        src = ('options(warn = -1)\nv <- matrix(as.numeric(scan("%s", "", quiet = TRUE)), %d)\ncat(sprintf("%%a", %s(%s%s)), sep = "\\n")\n'
               % (path, len(points[0]), fn, cols, tail))
        out = subprocess.run([rscript, "-"], input=src, capture_output=True, text=True).stdout.split()
    if len(out) != len(points):
        raise SystemExit("R gave %d values for %d points" % (len(out), len(points)))
    return [float.fromhex(v) for v in out]


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--n", type=int, default=20000)
    ap.add_argument("--r")
    ap.add_argument("names", nargs="*")
    a = ap.parse_args()
    for name in a.names or SAMPLES:
        draw, fn, fl, exact = SAMPLES[name]
        rng = random.Random("52494C4C:" + name)
        pts = [draw(rng) for _ in range(a.n)]
        rs = r_values(a.r, fn, fl, pts) if a.r else None
        worst, at, rworst, same, apart = 0.0, None, 0.0, 0, 0.0
        for i, p in enumerate(pts):
            t = exact(*p)
            unit = math.ulp(max(abs(p[1]), abs(p[2]))) if fn == "qunif" else math.ulp(float(t))
            g = getattr(dist, fn)(*p, *fl)
            e = float(abs(M(g) - t) / unit)
            if e > worst:
                worst, at = e, p
            if rs:
                same += rs[i] == g
                rworst = max(rworst, float(abs(M(rs[i]) - t) / unit))
                apart = max(apart, abs(rs[i] - g) / unit)
        print("%-17s n %d worst %.3f at %r" % (name, a.n, worst, at) + ("; same as R %d, R's worst %.4g, apart %.4g" % (same, rworst, apart) if rs else ""), flush=True)


if __name__ == "__main__":
    main()
