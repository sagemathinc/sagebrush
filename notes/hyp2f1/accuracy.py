"""Compare NAME.out.npy (or NAME.SUFFIX.npy) with NAME.ref.npy: raw and conditioned ulps, median / p99 / max."""
import math
import sys
import numpy as np
from fractions import Fraction


def ulps(y, ref):
    hi = ref[0]
    if not math.isfinite(hi):
        return 0.0 if y == hi else math.inf
    if not math.isfinite(y):
        return math.inf
    if abs(hi) < 1e-300:
        return abs(y - hi) / math.ulp(hi)
    d = Fraction(y) - Fraction(hi) - Fraction(ref[1]) - Fraction(ref[2])
    try:
        return float(abs(d) / Fraction(math.ulp(hi)))
    except OverflowError:
        return math.inf


def measure(name, suffix):
    ref = np.load(name + ".ref.npy")
    y = np.load(name + "." + suffix + ".npy")[:len(ref)]
    x = np.load(name + ".npy").T[:len(ref)]
    keep = ~np.isnan(ref[:, 0])
    refused = np.isnan(y) & keep
    ok = keep & ~refused
    raw = np.array([ulps(float(v), [float(t) for t in r[:3]]) for v, r in zip(y[ok], ref[ok])])
    con = raw / ref[ok, 3]
    q = lambda e: " / ".join("%.3g" % v for v in np.sort(e)[[len(e) // 2, len(e) * 99 // 100, -1]]) if len(e) else "-"
    bad = np.flatnonzero(con > 100)
    print("| %-10s | %d | %d | %s | %s |" % (name, ok.sum(), refused.sum(), q(raw), q(con)), flush=True)
    if "-v" in sys.argv:
        order = np.argsort(-con)[:4]
        for i in order:
            j = np.flatnonzero(ok)[i]
            print("    ", x[j].tolist(), y[j], ref[j, 0], "raw %.3g con %.3g" % (raw[i], con[i]))
        for j in np.flatnonzero(refused)[:3]:
            print("     refused", x[j].tolist(), ref[j, 0])
    return len(bad)


if __name__ == "__main__":
    suffix = sys.argv[1]
    print("| Family | values | refused | raw ulps (median / p99 / max) | conditioned |\n|---|---:|---:|---:|---:|")
    total = sum(measure(n, suffix) for n in sys.argv[2:] if n != "-v")
    print("above 100 conditioned ulps:", total)
