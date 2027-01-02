# Every place that gives numbers out of an int64 or uint64 array with values past 2**53: the exact answer, worked out
# here in Python's integers, or a NotImplementedError; never a rounded number. Prints the wrong ones, then the counts.
import warnings
import numpy as np

warnings.simplefilter("ignore")
right, refused, wrong = 0, [], 0


def ints(x):
    x = x.tolist() if hasattr(x, "tolist") else x
    return [ints(y) for y in x] if isinstance(x, (list, tuple)) else x


def check(label, f, want):
    global right, wrong
    try:
        got = ints(f())
    except NotImplementedError:
        refused.append(label)
        return
    if got == want and type(got) is type(want):
        right += 1
    else:
        wrong += 1
        print("WRONG", label, got, want)


for t, vals, probes in [
        (np.int64, [2**62, -2**63, 2**60 + 2**8, -2**54 - 4, 3, 2**53, 2**62 + 2**10], [2**62 + 1, 2**53 + 1, -2**54 - 3, 2**63 - 1]),
        (np.uint64, [2**63, 2**64 - 2**11, 2**60 + 2**8, 2**54 + 4, 3, 2**53, 2**63 + 2**11], [2**63 + 1, 2**53 + 1, 2**64 - 1])]:
    name = t.__name__
    a, n = np.array(vals, t), len(vals)

    def wrap(v):
        v %= 2**64
        return v - 2**64 if t is np.int64 and v >= 2**63 else v
    run, prod, sums, prods = 0, 1, [], []
    for v in vals:
        run, prod = wrap(run + v), wrap(prod * v)
        sums.append(run)
        prods.append(prod)
    check(name + " tolist", lambda: a.tolist(), vals)
    check(name + " items", lambda: [a.item(k) for k in range(n)], vals)
    check(name + " index", lambda: [int(a[k]) for k in range(n)], vals)
    check(name + " iterate", lambda: [int(x) for x in a], vals)
    check(name + " slice", lambda: a[::-2], vals[::-2])
    check(name + " take", lambda: a[[3, 0, 1]], [vals[3], vals[0], vals[1]])
    check(name + " mask", lambda: a[a > 3], [v for v in vals if v > 3])
    check(name + " object", lambda: a.astype(object).tolist(), vals)
    check(name + " str", lambda: [int(str(x)) for x in a], vals)
    check(name + " max", lambda: a.max(), max(vals))
    check(name + " min", lambda: a.min(), min(vals))
    check(name + " maximum", lambda: np.maximum(a, a[::-1]), [max(p) for p in zip(vals, vals[::-1])])
    check(name + " argsort", lambda: np.argsort(a), sorted(range(n), key=vals.__getitem__))
    check(name + " sort", lambda: np.sort(a), sorted(vals))
    check(name + " unique", lambda: np.unique(np.concatenate([a, a])), sorted(vals))
    check(name + " ptp", lambda: np.ptp(a), wrap(max(vals) - min(vals)))
    check(name + " clip", lambda: a.clip(3, 2**60), [min(max(v, 3), 2**60) for v in vals])
    check(name + " sum", lambda: a.sum(), run)
    check(name + " sum keepdims", lambda: a.sum(keepdims=True), [run])
    check(name + " sum rows", lambda: np.stack([a, a[::-1]]).sum(axis=1), [run, run])
    check(name + " sum columns", lambda: np.stack([a, a[::-1]]).sum(axis=0), [wrap(p + q) for p, q in zip(vals, vals[::-1])])
    check(name + " prod", lambda: a.prod(), prod)
    check(name + " cumsum", lambda: a.cumsum(), sums)
    check(name + " cumprod", lambda: a.cumprod(), prods)
    check(name + " add.accumulate", lambda: np.add.accumulate(a), sums)
    check(name + " add.reduceat", lambda: np.add.reduceat(a, [0, 2]), [wrap(sum(vals[:2])), wrap(sum(vals[2:]))])
    check(name + " diff", lambda: np.diff(a), [wrap(q - p) for p, q in zip(vals, vals[1:])])
    check(name + " dot", lambda: a.dot(a), wrap(sum(v * v for v in vals)))
    check(name + " matrix product", lambda: a[:4].reshape(2, 2) @ a[:4].reshape(2, 2),
          [[wrap(sum(vals[2 * r + k] * vals[2 * k + c] for k in (0, 1))) for c in (0, 1)] for r in (0, 1)])
    check(name + " outer", lambda: np.outer(a, a[:2]), [[wrap(v * w) for w in vals[:2]] for v in vals])
    check(name + " square", lambda: a * a, [wrap(v * v) for v in vals])
    check(name + " cube", lambda: a ** 3, [wrap(v**3) for v in vals])
    check(name + " plus 1", lambda: a + 1, [wrap(v + 1) for v in vals])
    check(name + " floor division", lambda: a // 3, [v // 3 for v in vals])
    check(name + " remainder", lambda: a % 7, [v % 7 for v in vals])
    check(name + " shift", lambda: a >> 3, [v >> 3 for v in vals])
    check(name + " and", lambda: a & 1023, [v & 1023 for v in vals])
    check(name + " invert", lambda: ~a, [wrap(~v) for v in vals])
    check(name + " negative", lambda: -a, [wrap(-v) for v in vals])
    check(name + " convert", lambda: a.astype(np.int64 if t is np.uint64 else np.uint64),
          [(v % 2**64) - (2**64 if t is np.uint64 and v % 2**64 >= 2**63 else 0) for v in vals])
    check(name + " to int32", lambda: a.astype(np.int32), [(v + 2**31) % 2**32 - 2**31 for v in vals])
    check(name + " in list", lambda: [bool(v in a) for v in vals], [True] * n)
    for w in vals + probes:
        check("%s == %d" % (name, w), lambda: a == w, [v == w for v in vals])
        check("%s < %d" % (name, w), lambda: a < w, [v < w for v in vals])
        check("%s >= scalar %d" % (name, w), lambda: a >= t(w), [v >= w for v in vals])
        check("%s searchsorted %d" % (name, w), lambda: np.searchsorted(np.sort(a), w), sum(v < w for v in vals))
        check("%s maximum %d" % (name, w), lambda: np.maximum(a, w), [max(v, w) for v in vals])
        check("%s in %d" % (name, w), lambda: bool(w in a), w in vals)
print("wrong", wrong)
print("right", right)
print("refused", len(refused))
for r in refused:
    print("  " + r)
