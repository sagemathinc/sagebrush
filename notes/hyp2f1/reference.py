"""NAME.ref.npy: for each row mpmath's value (three doubles, unevaluated sum) and the largest of the
condition numbers |x f_x/f|, |a f_a/f|, |b f_b/f|, |c f_c/f|. The precision doubles until two agree."""
import sys
from multiprocessing import Pool
import numpy as np
from mpmath import mp, mpf


def whole(v):
    return v <= 0 and v == int(v)


def series(a, b, c, x):
    # mpmath stops a series at its first negligible term, but for c < 0 the terms can grow again past k = -c
    s = t = mpf(1)
    k = 0
    r = mpf(1)
    while k <= -c + 1 or k <= -a + 1 or k <= -b + 1 or abs(r) >= 1 or abs(t) > abs(s) * mp.eps * (1 - abs(r)):
        r = (a + k) * (b + k) * x / ((c + k) * (k + 1))
        t *= r
        s += t
        k += 1
        if k > 10**6:
            raise mp.NoConvergence
    return s


def value(a, b, c, x):
    # x < -1 through Pfaff, which keeps mpmath on one series or its limit at 1
    kw = dict(maxprec=60000, maxterms=10**6)
    if x < -1 and not whole(a) and not whole(b):
        return (1 - x) ** -a * value(a, c - b, c, x / (x - 1))
    return series(a, b, c, x) if c < -20 and abs(x) < 0.999 else mp.hyp2f1(a, b, c, x, **kw)


def stable(args, digits):
    last = None
    dps = digits + 20
    while dps <= 1200:
        mp.dps = dps
        try:
            y = value(*args).real
        except (ValueError, ZeroDivisionError, mp.NoConvergence):
            y = None
        if y is not None and last is not None and abs(y - last) <= abs(y) * mpf(10) ** -digits:
            return y
        last = y
        dps *= 2
    return None


def row(r):
    v = [mpf(float(t)) for t in r]
    y = stable(v, 40)
    if y is None:
        return [np.nan] * 4
    out, rest = [], y
    for _ in range(3):
        out.append(float(rest))
        if not np.isfinite(out[-1]):
            return [out[0], 0.0, 0.0, 1.0]
        rest -= mpf(out[-1])
    cond = 1.0
    if y != 0:
        h = mpf(2) ** -70
        for i in range(4):
            # an integer that ends the series is exact: its derivative is not counted
            if v[i] == 0 or i < 3 and whole(v[i]) or (i == 3 and v[3] < 1 and v[3] * (1 + h) >= 1):
                continue
            lo, hi = list(v), list(v)
            mp.dps = 60
            lo[i], hi[i] = v[i] * (1 - h), v[i] * (1 + h)
            p, q = stable(hi, 40), stable(lo, 40)
            if p is None or q is None:
                continue
            mp.dps = 60
            cond = max(cond, float(min(abs((p - q) / (2 * h * y)), mpf(10) ** 300)))
    return out + [cond]


if __name__ == "__main__":
    with Pool() as pool:
        for name in sys.argv[1:]:
            name, _, count = name.partition(":")  # NAME:500 for the first 500 rows
            rows = np.load(name + ".npy").T[:int(count) if count else None]
            ref = np.array(pool.map(row, rows, chunksize=8))
            np.save(name + ".ref.npy", ref)
            print(name, len(ref), "unresolved", int(np.isnan(ref[:, 0]).sum()), flush=True)
