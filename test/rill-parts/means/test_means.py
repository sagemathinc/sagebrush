"""Recorded cases, page examples, own choices, odd values, outside check (run by test/rill-part-means.test.ts).

A recorded case we don't give stands in KNOWN with our exact value; it must be listed in rill-tests/basis/means/DIFFERENCES.md.
"""
import math
import random
import struct
import sys
import time
from fractions import Fraction

from _rill.parts.means import rill_means
from _rill.values import cplx_of, cplx_parts
from rill_stub import (NULL, NotSupported, RError, RList, RVector, Session, SummaryCounts,
                       SummaryValue, call, chr_, dbl, int_, lgl, signif)

NA, NaN, Inf, T, F = None, math.nan, math.inf, True, False
XMAX, IMAX = sys.float_info.max, 2147483647
passed, failed, differing, cases = 0, [], [], {}


def v(*data, names=None, dim=None, cls=None, levels=None):
    kinds = {type(d) for d in data if d is not None}
    if kinds <= {bool}:
        kind = "logical"
    elif float in kinds:
        kind = "double"
        data = [float(d) if d is not None else None for d in data]
    else:
        kind = "character" if str in kinds else "integer"
    attrs = {}
    if names:
        attrs["names"] = chr_(names)
    if dim:
        attrs["dim"] = int_(dim)
    if cls:
        attrs["class"] = chr_(cls)
    if levels:
        attrs["levels"] = chr_(levels)
    return RVector(kind, data, attrs or None)


def d(*data, **more):
    out = v(*data, **more)
    out.type, out.data = "double", [None if e is None else float(e) for e in out.data]
    return out


def i(a, b, step=1):
    return int_(range(a, b + step, step))


def note(ok, label, detail=""):
    global passed
    if ok:
        passed += 1
    else:
        failed.append("%s: %s" % (label, detail))


def run(name, *args, **named):
    """('value', data) or ('error', text) or ('refused', text), and the warnings."""
    sess = Session()
    try:
        out = call(name, *args, sess=sess, **named)
    except RError as e:
        return ("error", e.message), sess.warnings
    except NotSupported as e:
        return ("refused", str(e)), sess.warnings
    return ("value", out), sess.warnings


def agrees(ours, printed):
    """printed: a token as R printed it, 7 digits or fewer; ours within half a unit of its last place."""
    if printed == "NA":
        return ours is None
    if ours is None:
        return False
    if printed == "NaN":
        return ours != ours
    if printed in ("TRUE", "FALSE"):
        return ours is (printed == "TRUE")
    want = float(printed)
    if math.isinf(want) or math.isinf(ours) or ours != ours:
        return want == ours
    digits = printed.lower().split("e")
    places = len(digits[0].split(".")[1]) if "." in digits[0] else 0
    unit = Fraction(10) ** ((int(digits[1]) if len(digits) > 1 else 0) - places)
    return abs(Fraction(ours) - Fraction(printed)) <= unit / 2 * Fraction(1000001, 1000000)


def digits_as_signif():
    """B40, B53: digits is signif()'s, of the doubles nearest to the exact quantiles and the exact mean."""
    is_value("B40 true halves", [1.2] * 6, S, d(1.25), digits=d(2))
    is_value("B40 up into the next place", [1000] * 6, S, d(999.5), digits=d(3))
    is_value("B40 whole numbers", [1200] * 6, S, v(1250), digits=d(2))
    is_value("B40 smallest", [5e-324] * 6, S, d(5e-324), digits=d(3))
    is_value("B40 none", [0, 0, 0, 0, 0, 0], S, d(0.0), digits=d(3))
    is_value("B53 infinite", [-Inf, NaN, NaN, NaN, NaN, Inf], S, d(-Inf, Inf), digits=d(3))
    is_value("B53 infinite", [1, 1, 2, Inf, 2, Inf], S, d(1, 2, Inf), digits=d(3), quantile_type=d(3))
    is_value("B53 infinite", [-Inf, -Inf, -Inf, NaN, Inf, Inf], S, d(-Inf, Inf), digits=d(3), quantile_type=d(1))
    is_value("B53 infinite, type 8", [-Inf, -Inf, -Inf, -Inf, 1.58, 2], S, d(-Inf, -Inf, 1, 2), digits=d(3), quantile_type=d(8))
    is_value("B37 exact", [exact([2.7, 3.3], [Fraction(3, 4), Fraction(1, 4)])], M, dbl([run(S, d(3.3, 1.3, 2.7, 1.3))[0][1].values[4]]))
    rng = random.Random(14)
    for k in range(2000):
        g, t, n = rng.randint(1, 22), rng.randint(1, 9), rng.randint(1, 7)
        size = rng.choice((0, 0, 0, rng.randint(-30, 30), rng.randint(-320, 306)))
        x = sorted(float("%.*fe%d" % (rng.randint(0, 4), rng.uniform(-9.5, 9.5), size)) for _ in range(n))
        kind, out = run(S, dbl(rng.sample(x, n)), digits=d(g), quantile_type=d(t))[0]
        want = [float(rill_means.quantile_point(x, Fraction(q, 4), t)) for q in range(5)]
        want.insert(3, float(sum(map(Fraction, x)) / n))
        note(kind == "value" and out.values == signif(want, d(g)), "B40 signif", (x, g, t))


def series(data, start=1, dim=None):
    out = v(*data, dim=dim)
    out.attrs = dict(out.attrs or {}, tsp=d(start, start + (dim[0] if dim else len(data)) - 1, 1), **{"class": chr_(["ts"])})
    return out


def with_series():
    """B49, B50: what counts as numbers, and what is refused."""
    four, ones = series([1, 2, 3, 4]), [1, 1, 1, 1]
    for dim in ([4, 1], [4, 1, 1], [4], [2, 2], [1, 4]):                     # a series without extents, and extents
        for x, w in ((four, v(*ones, dim=dim)), (v(4, 3, 2, 1, dim=dim), series(ones))):
            ends("B50 other extents", "refused", W, x, w)
            is_value("B50 na.rm", [2.5], W, x, w, na_rm=v(T))
    square = series([1, 2, 3, 4], dim=[2, 2])
    is_value("B50 plain vector", [2.5], W, four, v(*ones))
    is_value("B50 plain vector", [2.5], W, v(1, 2, 3, 4), series(ones, 7))
    is_value("B50 matrix series", [2.5], W, square, v(*ones, dim=[2, 2]))
    is_value("B50 matrix series", [2.5], W, square, v(*ones))
    ends("B50 matrix series", "refused", W, square, v(*ones, dim=[4, 1]))
    # two series
    is_value("B50 same times", [2.5], W, four, series(ones))
    is_value("B50 same times, one column", [2.5], W, four, series(ones, dim=[4, 1]))
    is_value("B50 same times, matrices", [2.5], W, square, series(ones, dim=[2, 2]))
    ends("B50 other times", "refused", W, four, series(ones, 2))
    ends("B50 other times, extents", "refused", W, series([3, 2.5], dim=[1, 2]), series([0, 3]))        # report-12, finding 2
    ends("B50 other times, same extents", "refused", W, square, series(ones, 2, dim=[2, 2]))
    is_value("B50 other times, na.rm", [2.75], W, series([3, 2.5], dim=[1, 2]), series([1, 1]), na_rm=v(T))
    eight, ones8 = [1, 2, 3, 4, 5, 6, 7, 8], [1] * 8                         # l:same, l:mts
    for one, two, good in (([8], [8, 1], 1), ([8, 1, 1], [8], 1), ([4, 2], [4, 2], 1), ([1, 8], [1, 8], 1), ([4, 2], [4, 2, 1], 0),
                           ([4, 1, 2], [4, 1, 2], 0), ([2, 2, 2], [2, 4], 0), ([1, 8, 1], [1, 8, 1], 0)):
        x, w = series(eight, dim=one), series(ones8, dim=two)
        is_value("B50 same times", [4.5], W, x, w) if good else ends("B50 same times, more extents", "refused", W, x, w)
        is_value("B50 same times, na.rm", [4.5], W, x, w, na_rm=v(T))
    # a tsp without the class, on either side
    for other in (v(*ones), v(*ones, dim=[4]), four, square):
        bare = v(*ones)
        bare.attrs = {"tsp": d(1, 4, 1)}
        ends("B50 no class", "refused", W, bare, other)
        ends("B50 no class", "refused", W, other, bare)
        is_value("B50 no class, na.rm", [1 if other.data == ones else 2.5], W, other, bare, na_rm=v(T))
        is_value("B50 no class, no weights", [1], W, bare)
    is_value("B44 class without times", [2.5], W, v(1, 2, 3, 4, cls=["ts"]), v(*ones, dim=[2, 2]))
    ends("B28 stays", "error", W, v(*ones, dim=[4, 1]), v(*ones, dim=[1, 4]))
    # B49: a factor beside a series
    f = v(1, 2, 2, cls=["factor"], levels=["4", "7"])
    for named in ({}, {"na_rm": v(F)}, {"na_rm": v(T)}):
        ends("B49 factor and series", "refused", W, f, series([1, 2, 3]), **named)
        ends("B49 series and factor", "refused", W, series([1, 2, 3]), f, **named)
    is_value("B49 class without times", [NA], W, f, v(1, 2, 3, cls=["ts"]))


def flat(out):
    if isinstance(out, SummaryValue):
        return out.values + ([out.nas] if out.nas else [])
    if isinstance(out, SummaryCounts):
        return out.counts
    return out.data


def case(number, printed, name, *args, known=None, warns=None, **named):
    """printed: R's tokens in one string, or ('error', text). known: our value where we differ on purpose."""
    (kind, out), warned = run(name, *args, **named)
    label = "case %s %s" % (number, name)
    if warns is not None:
        note(warned == warns, label + " warnings", warned)
    tally = cases.setdefault(number, [0, 0])
    if isinstance(printed, tuple):
        ok = (kind, out) == printed
    else:
        got = flat(out) if kind == "value" else None
        tokens = printed.split()
        ok = got is not None and len(got) == len(tokens) and all(map(agrees, got, tokens))
        if known is not None:
            ours = got is not None and all(
                a == b if not isinstance(b, float) or b == b else a != a for a, b in zip(got, known))
            differs = ours and not all(a == b if None in (a, b) else math.isclose(a, b, rel_tol=1e-6) for a, b in zip(got, [None if p == "NA" else float(p) for p in tokens]))
            note(differs, label + " (kept exact)", (got, known))
            differing.append("%s: R %s, ours %s" % (number, printed, got))
            tally[1] += 1
            return
    tally[0] += ok
    note(ok, label, "%s %s, wanted %s" % (kind, flat(out) if kind == "value" else out, printed))


def exact(xs, ws=None):
    """Outside check with Fraction alone."""
    ws = ws or [1] * len(xs)
    q = sum(Fraction(x) * Fraction(w) for x, w in zip(xs, ws)) / sum(map(Fraction, ws))
    try:
        return q.numerator / q.denominator
    except OverflowError:
        return Inf if q > 0 else -Inf


W, M, S, FN = "weighted.mean", "mean", "summary", "fivenum"


def weighted_cases():
    a, b = d(1, 2, 3), v(3, 2, 1)
    case(1, "1.666667", W, a, d(3, 2, 1))
    for p, x, w in (("1.666667", a, b), ("1.666667", i(1, 3), b), ("0.6666667", v(T, F, T), i(1, 3)),
                    ("3.453333", d(3.7, 3.3, 3.5, 2.8), d(*[k / 15 for k in (5, 5, 4, 1)])),
                    ("2", a, v(T, F, T)), ("1.75", d(1, 2, names=["a", "b"]), d(1, 3, names=["x", "y"])),
                    ("3", v(1, 2, 3, 4, dim=[2, 2]), i(1, 4)), ("3", i(1, 3), d(-1, 2, 3))):
        case(2, p, W, x, w)
    case(2, "1.666667", W, w=i(1, 3), x=b)
    for p, x in (("3", d(1, 2, 6)), ("2.5", i(1, 4)), ("0.6666667", v(T, F, T)), ("NaN", dbl([])), ("NaN", NULL)):
        case(3, p, W, x)
    case(3, "3.5", W, d(1, NA, 6), na_rm=v(T))

    lengths = ("error", "'x' and 'w' must have the same length")
    text = ("error", "non-numeric argument to binary operator")
    shape = ("error", "non-conformable arrays")
    for w in (i(1, 2), i(1, 4), d(2), NULL):
        case(4, lengths, W, i(1, 3), w)
    case(4, lengths, W, v("a", "b", "c"), i(1, 2))
    case(4, text, W, v("a", "b"), d(1, 2))
    case(4, text, W, d(1, 2), v("1", "2"))
    case(4, ("error", "invalid 'type' (character) of argument"), W, v("a", "b"))
    case(4, ("error", 'argument "x" is missing, with no default'), W)
    case(4, lengths, W, d(1, NA, 3), i(1, 2), na_rm=v(T))
    case(4, lengths, W, i(1, 3), i(1, 2), na_rm=v(NA))
    case(5, "2.166667", W, d(1, 2, 4), v(3, 1, 2))
    case(5, "2.833333", W, d(1, 2, 4), w=a)
    case(5, "1.833333", W, v(3, 1, 2), w=a)

    for p, x, w in (("Inf", (1, Inf), (1, 1)), ("Inf", (1, Inf), (1, -3)), ("NaN", (-Inf, Inf), (1, 1)),
                    ("-Inf", (1, Inf), (1, -1)), ("NaN", (1, 2), (1, Inf)), ("NaN", (1, 0), (1, Inf)),
                    ("NaN", (5,), (Inf,)), ("NaN", (1, 2), (Inf, -Inf)), ("NA", (NA, 2), (1, Inf)),
                    ("NaN", (NaN, 2), (1, Inf)), ("NA", (2, 3, NA), (Inf, -Inf, 1))):
        case(6, p, W, d(*x), d(*w))
    case(6, "Inf", W, d(1, Inf))
    case(6, "NaN", W, d(-Inf, Inf))
    case(6, "NaN", W, d(1, Inf), d(1.7e308, 1.7e308), known=[Inf])

    over = ["NAs produced by integer overflow"]
    case(7, "NA", W, v(46341, 1), v(46341, 1), warns=over)
    case(7, "46339", W, v(46340, 1), v(46340, 1), warns=[])
    case(7, "NA", W, v(NA, 5), v(IMAX, IMAX), warns=over)
    case(7, "5", W, v(NA, 5), v(IMAX, 2), na_rm=v(T))
    case(7, "2147483647", W, v(IMAX, IMAX), d(2, 2))
    case(7, "1.75", W, d(1.5, 2), v(2000000000, 2000000000))
    case(7, "1073741824", W, v(IMAX, 1), v(1, 1))
    case(7, "0", W, v(0, 0), v(IMAX, 1))
    case(7, "2147483647", W, v(IMAX, IMAX))

    half = XMAX / 2
    case(8, "8.988466e+307", W, d(XMAX, 2.0 ** 959), d(1, 1))
    case(8, "Inf", W, d(XMAX, 2.0 ** 960), d(1, 1), known=[half])
    case(8, "0.5", W, d(.5, .5), d(XMAX, 2.0 ** 959))
    case(8, "0", W, d(.5, .5), d(XMAX, 2.0 ** 960), known=[.5])

    tiny, m = 5e-324, XMAX
    for p, x, w, ours in (("NaN", (1, 2), (1e308, 1e308), 1.5), ("Inf", (1.7e308, 1.7e308), (1, 1), 1.7e308),
                          ("Inf", (1.7e308, -1.7e308), (3, -2), None), ("2", (1, 2, 3), (tiny,) * 3, None),
                          ("4.940656e-324", (tiny,) * 3, (1, 1, 1), None), ("Inf", (1e200, 1), (1e200, 1), 1e200),
                          ("NaN", (1e200, -1e200), (1e200, 1e200), 0.0), ("5.99231e+307", (m, m, -m), (1, 1, 1), None),
                          ("1", (1, 1, 1), (m, m, -m), None), ("NaN", (2, 2), (m, m), 2.0), ("0", (0, 0), (m, m), None)):
        case(9, p, W, d(*x), d(*w), known=None if ours is None else [ours])
    for p, x, w in (("Inf", (-0.0, -0.0), (1, 1)), ("-Inf", (0, 0), (-1, -1)), ("-Inf", (1, -1), (-1, -1))):
        (_, out), _ = run(W, d(*x), d(*w))
        ok = out.data[0] == 0 and math.copysign(Inf, out.data[0]) == float(p)
        cases[9][0] += ok
        note(ok, "case 9 sign of zero", out)
    case(9, "0", W, d(.25, .25), d(m, m), known=[.25])
    case(9, "0", W, d(-.25, -.25), d(m, m), known=[-.25])

    n3 = i(1, 3)
    for p, x, w, more in (("NA", (1, NA, 3), n3, {}), ("NaN", (1, NaN, 3), n3, {}), ("NA", (NA, NaN, 3), n3, {}),
                          ("NA", (NaN, NA, 3), n3, {}), ("2.5", (1, NA, 3), n3, dict(na_rm=v(T))),
                          ("2.5", (1, NaN, 3), n3, dict(na_rm=v(T))), ("NaN", (NA, NA), d(1, 2), dict(na_rm=v(T))),
                          ("NA", (1, 2, 3), d(1, NA, 1), {}),
                          ("NA", (1, 2, 3), d(1, NA, 1), dict(na_rm=v(T))), ("2", (1, NA, 3), d(1, NA, 1), dict(na_rm=v(T))),
                          ("NA", (NA, 1, 1), d(1, 1, NA), {})):
        case(10, p, W, d(*x), w, **more)
    case(10, "NA", W, d(1, 2, 3), d(1, NaN, 1), known=[NaN])                 # B20: no NA takes part
    case(10, "NA", W, d(1, 2, 3), d(1, -1, NaN), known=[NaN])
    case(10, "NA", W, v(1, NA), i(1, 2))
    for p, x in (("NA", (1, NA, 6)), ("NaN", (NaN, NA)), ("NA", (NA, NaN)), ("NA", (Inf, NA)),
                 ("NaN", (Inf, -Inf, NA)), ("NA", (NA, Inf, -Inf))):
        case(11, p, W, d(*x))
    case(11, "NA", W, v(1, NA))

    case(13, "2", W, v(1, NA, 3), d(1, 0, 1))
    for p, x, w in (("2.5", (1, 2, 3), (0, 1, 1)), ("2", (1, NA, 3), (1, 0, 1)), ("1", (1, Inf), (1, 0)),
                    ("2", (NaN, 2), (0, 1)), ("NaN", (1, 2, 3), (0, 0, 0)), ("-Inf", (1, 2), (1, -1)),
                    ("Inf", (2, 1), (1, -1)), ("NaN", (1, 1), (1, -1))):
        case(13, p, W, d(*x), d(*w))
    case(14, "2.333333", W, na_rm=v(T), w=n3, x=n3)
    case(14, "2", W, na_rm=v(T), x=n3)
    case(14, "2.333333", W, ("w", n3), n3)
    case(15, lengths, W, n3, i(1, 2))
    case(16, "0", W, d(1e20, 1, -1e20), known=[1 / 3])
    case(16, "0", W, d(1e20, 1, -1e20), d(1, 1, 1), known=[1 / 3])
    case(17, "NA", W, d(Inf, 1), d(1, NA))
    case(17, "NA", W, d(1, 2), d(Inf, NA))
    case(18, "NaN", W, d(NaN, 1), d(1, NA), known=[NA])                       # B20: the NA takes part
    case(18, "NA", W, d(1, NaN), d(NA, 1))
    case(19, "2.5", W, d(1, NA, 3), n3, na_rm=d(1))
    case(21, "2.333333", W, n3, n3)
    case(22, "3", W, i(1, 4), i(1, 4))
    case(23, "NA", W, d(1, NA, 3), n3, na=v(T))
    q = 2.0 ** -50
    for p, x, w in (("Inf", (1e300, -1e300), (1, -1 + q)), ("-Inf", (-1e300, 1e300), (1, -1 + q)),
                    ("Inf", (1e300, -1e300), (-1, 1 - q)), ("-Inf", (-1e300, 1e300), (-1, 1 - q))):
        case(24, p, W, d(*x), d(*w))

    x6 = range(1, 7)
    a, b, c, o = v(*x6, dim=[2, 3]), v(*x6, dim=[3, 2]), i(1, 6), v(*x6, dim=[6])
    for x, w in ((a, b), (a, o), (v(*x6, dim=[1, 6]), v(*x6, dim=[6, 1]))):
        case(25, shape, W, x, w)
    for x, w in ((a, a), (a, c), (c, a), (c, o)):
        case(25, "4.333333", W, x, w)
    case(25, "4.333333", W, a, b, na_rm=v(T))
    e2, e3 = RVector("double", [], {"dim": int_([0, 2])}), RVector("double", [], {"dim": int_([0, 3])})
    case(25, shape, W, e2, e3)
    case(25, "NaN", W, e2, e3, na_rm=v(T))
    case(26, lengths, W, a, v(1, 2, 3, 4, dim=[2, 2]))
    case(26, text, W, v(*"abcdef", dim=[2, 3]), b)
    case(26, shape, W, d(1, NA, 3, 4, 5, 6, dim=[2, 3]), b)
    case(26, shape, W, a, d(*[0] * 6, dim=[3, 2]))
    case(26, shape, W, v(*[50000] * 6, dim=[2, 3]), v(*[50000] * 6, dim=[3, 2]), warns=[])
    case(27, "1.666667", W, n3, v(3, 2, 1))
    case(28, "5.99231e+307", W, d(m, 2.0 ** 959, 1))
    case(28, "Inf", W, d(m, 2.0 ** 960), known=[half])
    case(28, "Inf", W, d(m, m), known=[m])
    case(28, "-Inf", W, d(-m, -m), known=[-m])

    big = 5 * (m / 5)
    for p, x, w, ours in (("3.59538626972463e+307", (m / 5,), (5,), None), ("-3.59538626972463e+307", (-m / 5,), (5,), None),
                          ("Inf", (m / 3,), (3,), m / 3), ("8.98846567431158e+307", (m / 2,), (2,), None),
                          ("Inf", (m / 7,), (7,), m / 7), ("2.99615522477053e+307", (m / 5, 1), (5, 1), None),
                          ("Inf", (m / 5, 2.0 ** 960), (5, 1), exact([m / 5, 2.0 ** 960], [5, 1])),
                          ("Inf", (m / 5, m / 5), (5, 5), m / 5), ("5.99231044954105e+307", (m, m, -m), (1, 1, 1), None),
                          ("5.99231044954105e+307", (m, -m, m), (1, 1, 1), None)):
        case(29, p, W, d(*x), d(*w), known=None if ours is None else [ours])
    h, k = 2.0 ** 959, 2.0 ** 960
    for p, x, w, ours in (("0.5", [.5] * 3, (m, h, 1), None), ("0.5", [.5] * 3, (1, m, h), None),
                          ("0", [.5] * 3, (h, 2.0 ** 950, m), .5), ("0.5", [.5] * 3, (m, h, h), None),
                          ("0", [.5] * 2, (m, k), .5), ("0.5", [.5] * 4, (m, h, 2.0 ** 958, 1), None),
                          ("1", [1] * 3, (m, m, -m), None)):
        case(30, p, W, d(*x), d(*w), known=None if ours is None else [ours])
    case(31, "2", W, n3)
    case(31, "1.666667", W, n3, v(3, 2, 1))
    case(31, "2", W, d(1, NA, 3), na_rm=v(T))
    case(33, "2.333333", W, n3, n3, na=v(T))
    case(33, "2.333333", W, n3, n3, v(T))
    case(33, "NA", W, d(1, NA, 3), n3, v(T))
    case(33, "2.5", W, d(1, NA, 3), n3, d(5), na_rm=v(T))
    case(33, "1.666667", W, n3, v(3, 2, 1), foo=v(T))
    case(33, "2", W, n3, weights=v(3, 2, 1))
    case(33, lengths, W, n3, i(1, 2), foo=v(T))
    case(33, "1.666667", W, n3, v(3, 2, 1), d(7))


def fivenum_cases():
    for n, p in ((3, "1 1.5 2 2.5 3"), (4, "1 1.5 2.5 3.5 4"), (5, "1 2 3 4 5"), (6, "1 2 3.5 5 6")):
        case(34, p, FN, i(1, n))
    case(35, "1.0 2.0 3.5 5.0 6.0", FN, d(1, 2, 3, 4, 5, 6))
    none = "NA NA NA NA NA"
    case(36, "1.0 1.5 2.5 3.5 4.0", FN, d(1, 2, 3, 4))
    case(36, "1 2 3 4 5", FN, i(1, 5))
    case(36, "1 1 2 3 3", FN, d(1, NA, 3))
    case(36, none, FN, d(1, NA, 3), na_rm=v(F))
    case(36, none, FN, dbl([]))
    case(36, "0.0 0.0 0.5 1.0 1.0", FN, v(T, F))
    case(37, "1.0 1.0 1.5 2.0 2.0", FN, d(1, 2, names=["a", "b"]))
    note(run(FN, d(1, 2, names=["a", "b"]))[0][1].attrs["names"].data == list("aaabb"), "case 37 names")
    big = [1e308, 1.5e308, 1.7e308, 1.79e308]
    case(37, "Inf Inf Inf Inf Inf", FN, d(*big),
         known=[1e308, exact(big[:2]), exact(big[1:3]), exact(big[2:]), 1.79e308])
    case(37, "-Inf -Inf NaN Inf Inf", FN, d(-Inf, Inf))
    case(37, "1 1 1 1 1", FN, d(1, NaN))
    for args, more in (((dbl([]),), {}), ((d(NA),), dict(na_rm=v(T))), ((d(1, NA),), dict(na_rm=v(F)))):
        case(38, none, FN, *args, **more)
        note(run(FN, *args, **more)[0][1].type == "logical", "case 38 type")


def mean_cases():
    case(39, "NA", M, int_([NA]))
    x = [10.4, 5.6, 3.1, 6.4, 21.7]
    mid = run(M, d(*x))[0][1].data[0]
    case(41, "53.853", M, d(sum((e - mid) ** 2 for e in x) / 4))
    case(42, "5", M, d(2, 4, 4, 4, 5, 5, 7, 9))
    for p, x in (("2.5", i(1, 4)), ("4.666667", d(1.5, 2.5, 10)), ("0.5", v(T, F))):
        case(44, p, M, x)
    note(run(M, i(1, 4))[0][1].type == "double", "case 44 type")
    strip = dict(na_rm=v(T))
    case(45, "1", M, d(1, NA), **strip)
    for p, x in (("NA", (1, NA)), ("NA", (NaN, NA)), ("NA", (NA, NaN)), ("NaN", (NaN, 1)), ("NaN", ())):
        case(45, p, M, d(*x))
    for p, x in (("Inf", (1, Inf)), ("-Inf", (-Inf, 1, 2)), ("NaN", (Inf, -Inf)), ("NA", (Inf, -Inf, NA)), ("1e+308", [1e308] * 4)):
        case(46, p, M, d(*x))
    for n, p, x, t in ((47, "5.5", i(1, 10), .1), (47, "2.5", d(1, 100, 2, 3), .25), (47, "5.5", i(1, 10), .5),
                       (47, "3", d(5, 1, 3), .6), (47, "1.5", d(1, 2), 3), (48, "5.5", d(*range(1, 10), 100), .15),
                       (49, "2", i(1, 3), .5), (49, "TRUE", v(F, T, T), .5), (49, "2", v(3, 1, 2), .6),
                       (49, "2.5", d(2.5, 1, 3), .5), (49, "0.5", v(T, F), .5), (49, "2.5", i(1, 4), .5),
                       (50, "NA", d(NaN, 1, 2), .1), (50, "NA", d(1, 2, NaN), .5), (50, "NA", d(1, NA), .1),
                       (50, "NaN", dbl([]), .1), (50, "5", d(5, 1, Inf), .4), (50, "NaN", d(5, 1, -Inf, Inf), .1),
                       (50, "2.5", d(3, 1, 2, 10), .6),
                       (51, "19.875", d(1, 2, 3, 4, 10, 20, 30, 40, 50, 1000), .15), (51, "4", i(1, 7), .2),
                       (54, "2", i(1, 3), -.1), (54, "2", i(1, 3), -Inf), (54, "35.33333", d(1, 5, 100), -.4),
                       (54, "NA", d(1, NA, 3), -1), (54, "0.6666667", v(T, F, T), -.2)):
        case(n, p, M, x, d(t))
    for t, x in (("integer", i(1, 3)), ("double", i(1, 4)), ("double", v(T, F))):
        note(run(M, x, trim=d(.5))[0][1].type == t, "case 49 type")
    case(50, "2", M, d(1, NA, 3), trim=d(.2), **strip)
    case(54, "2", M, d(1, NA, 3), trim=d(-1), **strip)
    case(52, "NA", M, d(NaN, NA))
    case(52, "NA", M, d(NA, NaN))
    for r in (d(1), v("TRUE"), d(0), v("yes"), v(NA), d(NaN), v(T, F), v(T, T), lgl([]), NULL, RList([v(T)]), v(1)):
        case(53, "NA", M, d(1, NA), na_rm=r)
    case(53, "1", M, d(1, NA), na_rm=v(T, names=["a"]))
    case(53, "1.5", M, d(1, 2), na_rm=v("yes"))
    b = XMAX
    for n, p in ((1, "1.797693e+308"), (2, "1.797693e+308"), (8, "1.797693e+308")):
        case(55, p, M, d(*[b] * n))
    for n in (3, 6, 7):
        case(55, "Inf", M, d(*[b] * n), known=[b])
    case(56, "1.08", M, d(b, b, -b, -b, 3), known=[.6])
    case(56, "0", M, d(1e300, 1, 1e-300, -1e300), known=[.25])
    case(57, "0.1", M, d(*[.1] * 100000))
    note(run(M, d(*[.1] * 100000))[0][1].data[0] == .1, "case 57 equal")
    case(57, "1000000.1", M, d(*[1e6 + .1] * 50000))
    for p, x, more in (("NA", (1, NA, 3), {}), ("2", (1, NA, 3), strip), ("NA", (NaN, 1, NA), {}),
                       ("1e+308", (1e308, NaN, 1e308), strip), ("NA", (NA, Inf), {}), ("NaN", (Inf, NaN), {}),
                       ("NaN", (NA, NaN), strip)):
        case(58, p, M, d(*x), **more)
    case(58, "NA", M, v(NA))
    case(59, "0", M, d(b, b, 1, -b, -b), known=[.2])
    case(60, "1e+308", M, d(1e308, 1e308))
    case(60, "-1e+308", M, d(-1e308, -1e308, -1e308))
    case(60, "1.3e+308", M, d(1e308, 1.2e308, 1.4e308, 1.6e308), trim=d(.25))


def summary_cases():
    one10 = "1.00 3.25 5.50 5.50 7.75 10.00"
    case(61, "123456 179012 234567 234567 290122 345678", S, d(123456, 234567, 345678))
    case(62, one10, S, i(1, 10))
    case(63, "1 1 1 1 1 1 1", S, v(1, NA))
    case(64, "1 2 1", S, v(T, F, T, NA))
    note(run(S, v(T, F, T, NA))[0][1].names == ["FALSE", "TRUE", "NA's"], "case 64 names")
    case(65, "2", S, v(T, T))
    case(66, "1.000 2.000 3.000 2.667 3.500 4.000 1", S, d(1, NA, 3, 4))
    out = run(S, d(2, 4, 6))[0][1]
    case(67, "2 3 4 4 5 6", S, d(2, 4, 6))
    note(out.names == ["Min.", "1st Qu.", "Median", "Mean", "3rd Qu.", "Max."] and out.values[3] == 4, "case 67 names")
    case(68, "1.0 1.5 2.0 2.0 2.5 3.0", S, d(1, 2, 3), digits=d(2))
    case(68, "1.23 1.43 1.62 1.62 1.81 2.00", S, d(1.23456789, 2), digits=d(3))
    note(run(S, d(1.23456789, 2), digits=d(3))[0][1].values == [1.23, 1.43, 1.62, 1.62, 1.81, 2], "case 68 rounded values")
    case(68, "0.0 0.5 1.0 1.0 1.5 2.0", S, d(1e-20, 1, 2), digits=d(10))
    for p, x in (("1 30864198 61728395 61728395 92592592 123456789", d(123456789, 1)),
                 ("1.234e-05 1.426e-05 1.617e-05 1.617e-05 1.809e-05 2.000e-05", d(0.000012345, 0.00002)),
                 ("1.000e+10 1.500e+10 2.000e+10 2.110e+10 2.665e+10 3.330e+10", d(1e10, 2e10, 3.33e10)),
                 ("1.0e+00 2.5e+14 5.0e+14 5.0e+14 7.5e+14 1.0e+15", d(1e15, 1)),
                 (" ".join(["2.147e+09"] * 6), v(IMAX)), ("-1e+300 -5e+299 0e+00 0e+00 5e+299 1e+300", d(1e300, -1e300)),
                 ("1 250001 500000 500000 750000 1000000", d(1, 1000000)), ("1e+05 " * 6, d(99999.5, 100000.5)),
                 ("1 1 1 1 1 1", d(1.0001, 1.0002)), ("0 0 0 0 0 0", d(-0.0))):
        case(69, p, S, x)
    for p, x in (("0.0 0.5 1.0 1.0 1.5 2.0 1", d(1e-10, 1, 2, NA)), ("1.5 1.5 1.5 1.5 1.5 1.5 2", d(1.5, NA, NA)),
                 ("NA NA NA NaN NA NA 2", d(NA, NA)), ("1 1 1 1 1 1 1", d(NaN, 1)),
                 ("1.0 1.5 2.0 2.0 2.5 3.0 2", d(1, 3, NA, NaN))):
        case(70, p, S, x)
    for p, x in (("1 2 3 22 4 100", d(1, 2, 3, 4, 100)), (one10, i(1, 10)),
                 ("1.235 1.426 1.617 1.617 1.809 2.000", d(1.23456789, 2)),
                 ("1.414 2.066 2.718 11.849 17.067 31.416", d(31.4159, 2.718, 1.414)),
                 ("3.00 6.75 10.50 671.25 1005.38 2000.25", d(10.5, 2000.25, 3))):
        case(71, p, S, x)
    for p, x in (("1 1 1", v(T, F, NA)), ("2", v(F, F)), ("", lgl([])), ("1", v(NA))):
        case(72, p, S, x)
    case(73, "1 1 2 2 3 3", S, i(1, 3), quantile_type=d(1))
    case(73, "1.00 1.25 2.50 2.50 3.75 4.00", S, d(1, 2, 3, 4), quantile_type=d(6))
    for p, x in (("0.0 0.5 1.0 1.0 1.5 2.0", d(1e-10, 1, 2)), ("0 25000 50000 50000 75000 100000", d(-1e-5, 1e5)),
                 ("0 308642 617284 617284 925925 1234567", d(0.00011, 1234567)), ("0.00 0.25 0.50 0.50 0.75 1.00", d(1, 2.5e-9)),
                 # R prints 1.0e-08 here: print() rounds to 8 places first (page summary, zdigits). The value is 1.5e-08.
                 ("1.5e-08 2.5e-01 5.0e-01 5.0e-01 7.5e-01 1.0e+00", d(1.5e-8, 1))):
        case(74, p, S, x)
    case(75, "1.0 1.5 2.0 2.333333 3.0 4.0", S, d(1, 2, 4))
    for p, x in (("1.500 1.750 2.000 2.167 2.500 3.000", d(1.5, 2, 3)), ("1.500 1.875 2.250 2.250 2.625 3.000 1", d(1.5, NA, 3)),
                 ("3.0 310.9 618.8 618.8 926.7 1234.6 1", d(1234.5678, NA, 3)), ("1.0 1.5 2.0 2.0 2.5 3.0 1", v(1, NA, 3))):
        case(76, p, S, x)


def is_value(label, want, name, *args, **named):
    (kind, out), _ = run(name, *args, **named)
    got = flat(out) if kind == "value" else (kind, out)
    note(kind == "value" and len(got) == len(want) and all(
        a == b or (a is not None and b is not None and a != a and b != b) for a, b in zip(got, want)), label, (got, want))


def ends(label, kind, name, *args, **named):
    got = run(name, *args, **named)[0]
    note(got[0] == kind, label, got)


def own_choices():
    # examples of the pages
    x = d(*range(11), 50)
    is_value("page mean", [8.75], M, x)
    is_value("page mean trimmed", [5.5], M, x, trim=d(.1))
    wt = [k / 15 for k in (5, 5, 4, 1)]
    is_value("page weighted.mean", [exact([3.7, 3.3, 3.5, 2.8], wt)], W, d(3.7, 3.3, 3.5, 2.8), d(*wt))
    rng = random.Random(1)
    xs = [rng.gauss(0, 1) for _ in range(100)]
    s = sorted(xs + [-Inf, 0.0, Inf])                                       # n = 103 = 4*25+3
    is_value("page fivenum", [-Inf, exact(s[25:27]), s[51], exact(s[76:78]), Inf], FN, d(*xs, -Inf, 0, Inf))
    # B5, B6, B44
    for bad in (v("1", "2"), v(1, 2, cls=["factor"], levels=["a", "b"]), RList([d(1)]), NULL, len,
                RList([d(1)], {"class": chr_(["data.frame"])})):
        (kind, out), warned = run(M, bad)
        note(kind == "value" and out.data == [None] and out.type == "double" and len(warned) == 1, "B5", (out, warned))
    for name in (M, W, FN, S):
        if name != M:
            ends("B6 complex", "refused", name, RVector("complex", [1 + 1j]))
            ends("B6 date", "refused", name, d(1, cls=["Date"]))
        ends("B44 class", "value", name, d(1, cls=["foo"]))
        ends("B44 other methods", "refused", name, d(1, cls=["roman"]))
        ends("B44 ts", "value", name, d(1, 2, cls=["ts"]))
    for cls, kept, row in (("Date", ["Date"], "B62"), ("difftime", None, "B61")):
        kind, out = run(M, d(1, 2, cls=[cls]))[0]
        got = kind == "value" and (out.attrs or {}).get("class")
        note(kind == "value" and out.data == [1.5] and (got.data if got else None) == kept, row, out)
    is_value("B44 table", [2], M, v(1, 3, dim=[2], cls=["table"]))
    complex_means()
    # B12: the user's 0.3 of 10 is 3; B14, B15
    is_value("B12", [exact([4, 5, 6, 70])], M, d(1, 2, 3, 4, 5, 6, 70, 800, 900, 1000), trim=d(.3))
    trimming()
    is_value("B14", [NaN], M, dbl([]), trim=d(.5))
    is_value("B15 nothing left", [NaN], M, dbl([]), trim=d(NaN))
    for t in (d(NA), d(NaN), v(T), NULL, v("a"), d(.1, .2), RList([d(1)]), len, dbl([])):
        ends("B15", "error", M, d(1, 2), trim=t)
    is_value("B16", [2], M, i(1, 3), foo=d(5))
    # B29
    for r in (v(NA), NULL, v("yes"), v("t"), d(NaN), v(T, T), RList([v(T)]), len):
        ends("B29", "error", W, d(1, NA), d(1, 1), na_rm=r)
        ends("B29", "error", W, d(1, 2), na_rm=r)
        ends("B34", "error", FN, d(1, NA), na_rm=r)
        is_value("B34 nothing missing, not read", [1, 1, 1.5, 2, 2], FN, d(1, 2), na_rm=r)
        is_value("B34 nothing missing, not read", [NA] * 5, FN, NULL, na_rm=r)
    for r in (v("TRUE"), v("true"), v("T"), d(2), d(-.5), v(T, cls=["foo"])):
        is_value("B29 yes", [1], W, d(1, NA), d(1, 1), na_rm=r)
        is_value("B29 yes without w", [1], W, d(1, NA), na_rm=r)
        is_value("B34 yes", [1] * 5, FN, d(1, NA), na_rm=r)
    for r in (v("FALSE"), v("F"), d(0)):
        is_value("B29 no", [NA], W, d(1, NA), d(1, 1), na_rm=r)
        is_value("B34 no", [NA] * 5, FN, d(1, NA), na_rm=r)
    # B23
    is_value("B23 +", [Inf], W, d(Inf, 1), d(1, -1))
    is_value("B23 both signs", [nan_], W, d(Inf, Inf), d(1, -1))
    is_value("B23 zero weight beside Inf", [2], W, d(Inf, 2, -Inf), d(0, 1, 0))
    # B35 ties, B34, B33 against a plain reading of the depths
    out = run(FN, d(1, 1, names=["b", "a"]))[0][1]
    note(out.attrs["names"].data == ["b", "b", "b", "a", "a"], "B35", out)
    is_value("B34 no NA", [1, 1, 1.5, 2, 2], FN, d(1, 2), na_rm=v(F))
    for n in range(1, 60):
        xs = sorted(rng.uniform(-9, 9) for _ in range(n))
        part = (n + 1) // 2                                                 # half with the median in it
        mid = lambda a: exact([a[(len(a) - 1) // 2], a[len(a) // 2]])
        is_value("B33 n=%d" % n, [xs[0], mid(xs[:part]), mid(xs), mid(xs[-part:]), xs[-1]], FN, d(*rng.sample(xs, n)))
    # B33, B35: names of the lower neighbour for each remainder of n by 4, after sorting
    for n, want in ((5, "abcde"), (6, "abcef"), (7, "abdeg"), (8, "abdfh"), (1, "aaaaa"), (3, "aabbc")):
        letters = list("abcdefgh"[:n])
        rng.shuffle(letters)
        out = run(FN, d(*[ord(c) for c in letters], names=letters))[0][1]
        note(out.attrs["names"].data == list(want), "B35 n=%d" % n, out.attrs["names"].data)
    out = run(FN, d(NA, 2, NaN, 1, names=list("abcd")))[0][1]
    note(out.attrs["names"].data == list("dddbb") and out.data == [1, 1, 1.5, 2, 2], "B35 with missing", out)
    # B46
    def array1(kind, data, names, cls=None):
        attrs = {"dim": int_([len(data)])}
        if names is not None:
            attrs["dimnames"] = RList([names], {"names": chr_([""])})
        if cls:
            attrs["class"] = chr_([cls])
        return RVector(kind, data, attrs)
    abc = chr_(["a", "b", "c"])
    def shape(label, want, x, **named):
        a = run(FN, x, **named)[0][1].attrs or {}
        got = [k for k in ("dim", "names", "dimnames", "class") if k in a]
        note(got == want.split(), label, got)
    for kind in ("integer", "double"):
        for data in ([3, 1, 2], [1, 1, 2], [1, 2, 3], [NA, 1, NA], [1, NA, 3]):
            shape("B46", "dim dimnames", array1(kind, data, abc))
            shape("B48 unknown class", "dim dimnames", array1(kind, data, abc, "foo"))
            shape("B48 kept class", "dim dimnames class", array1(kind, data, abc, "table"))
            shape("B48 kept class", "dim dimnames class", array1(kind, data, abc, "AsIs"))
        shape("B46 one value", "dim dimnames", array1(kind, [7], chr_(["a"])))
        shape("B46 no names", "dim", array1(kind, [1, 2, 3], None))
    out = run(FN, array1("integer", [3, 1, 2], abc))[0][1]
    note(out.attrs["dimnames"].data[0].data == list("bbcca"), "B46 names", out)
    is_value("B46 no names", [1, 1.5, 2, 2.5, 3], FN, array1("integer", [3, 1, 2], None))
    is_value("B46 NULL names", [1, 1.5, 2, 2.5, 3], FN, array1("integer", [3, 1, 2], NULL))
    is_value("B46 nothing left", [NA] * 5, FN, array1("integer", [3, NA, 2], abc), na_rm=v(F))
    two = RVector("integer", [1, 2, 3, 4], {"dim": int_([2, 2]), "dimnames": RList([chr_(["a", "b"]), NULL])})
    shape("B48 matrix", "", RVector("integer", [1, 2, 3, 4], {"dim": int_([2, 2]), "class": chr_(["table"])}))
    is_value("B46 matrix", [1, 1.5, 2.5, 3.5, 4], FN, two)
    # B38, B40, B41, B43
    is_value("B38", [NA, NA, NA, NaN, NA, NA], S, dbl([]))
    is_value("B40 tie to even", [2, 2, 2, 2, 3, 3], S, d(2, 3), digits=d(1))
    is_value("B40 many digits", [.1] * 6, S, d(.1), digits=d(1e308))
    is_value("B41 counts stay", [1] * 6 + [123], S, d(*[NA] * 123, 1), digits=d(2))
    is_value("B42 digits", [123], S, v(*[T] * 123), digits=NULL)
    is_value("B40 halves of digits go up", [1.23] * 6, S, d(1.234), digits=d(2.5))
    is_value("B41 in turn", [1, 1.2, 1, 1.2, 1, 1.2], S, d(1.234), digits=d(1, 2))
    is_value("B41 missing digits", [NA] * 6, S, d(1), digits=d(NA))
    is_value("B41 NaN digits", [NaN] * 6, S, d(1), digits=d(NaN))
    ends("B41 seven", "refused", S, d(1), digits=d(*range(1, 8)))
    for g in (NULL, v("3"), dbl([]), RList([d(1)]), len):
        ends("B41", "error", S, d(1), digits=g)
    # B43, B47: further arguments change nothing
    for x in (d(1, 2, 4), i(1, 5), d(Inf, 1), v(T, F, T), dbl([]), d(1, NA, 3), v(T, NA)):
        plain = flat(run(S, x)[0][1])
        for r in (v(T), v(F), v(NA), NULL, v("x"), len):
            is_value("B47", plain, S, x, na_rm=r)
            is_value("B43", plain, S, x, r, foo=r)
    # B20: NA if one takes part, among the values or the weights, wherever it stands; else NaN
    for want, x, w in (([NA], (NaN, 1), (NA, 1)), ([NaN], (NaN, 1), (NaN, 1)), ([NA], (1, NaN), (NA, 1)), ([NA], (NaN, 1), (1, NA)),
                       ([NA], (NaN, NA), (1, NaN)), ([NA], (NaN, NA, 1), (1, 1, NaN)), ([NaN], (1, 2), (NaN, 1)), ([NaN], (Inf, 1), (1, NaN)),
                       ([NA], (Inf, -Inf, 1), (1, 1, NA)), ([NaN], (Inf, -Inf, 1), (1, 1, NaN)), ([NA], (0, 1), (Inf, NA)),
                       ([NaN], (NA, NaN), (0, 1)), ([NaN], (NA, 1), (0, NaN)), ([2], (NA, 2, NaN), (0, 1, 0))):
        is_value("B20", want, W, d(*x), d(*w))
        is_value("B20 turned round", want, W, d(*x[::-1]), d(*w[::-1]))
    is_value("B20 dropped", [1], W, d(NaN, 1), d(NA, 1), na_rm=v(T))
    is_value("B20 na.rm keeps the pair", [NA], W, d(2, 1), d(NA, 1), na_rm=v(T))
    is_value("B20 na.rm keeps the pair", [NaN], W, d(2, 1), d(NaN, 1), na_rm=v(T))
    # B7: a classed TRUE is a TRUE; what can't be TRUE stays FALSE (case 53)
    marked = (v(T, cls=["foo"]), v(T, dim=[1]), v(T, names=["a"], cls=["foo"]))
    for flag in marked:
        is_value("B7", [1], M, d(1, NA), na_rm=flag)
        is_value("B7 trim", [2], M, d(1, NaN, 3), trim=d(.1), na_rm=flag)
        is_value("B7 nothing missing", [1.5], M, d(1, 2), na_rm=flag)
    is_value("B7 classed FALSE", [NA], M, d(1, NA), na_rm=v(F, cls=["foo"]))
    is_value("B7 classed NA", [NA], M, d(1, NA), na_rm=v(NA, cls=["foo"]))
    is_value("B7 NULL as class", [1], M, d(1, NA), na_rm=RVector("logical", [T], {"class": NULL}))
    # B49, B51: factors and what isn't a number
    f = v(1, 2, cls=["factor"], levels=["a", "b"])
    for want, warnings, name, args in (
            ([NA], 1, W, (f, d(0, 1))), ([NaN], 1, W, (f, d(0, 0))), (None, 0, W, (f,)), (None, 0, W, (d(1, 2), f)),
            (None, 0, W, (f, f)), (None, 0, W, (f, v("a", "b"))), (None, 0, W, (len,)), (None, 0, W, (len, len)),
            (None, 0, W, (len, d(1), ("na.rm", v(T)))), (None, 0, W, (len, ("na.rm", v(T)))), (None, 0, W, (d(1), len, ("na.rm", v(T)))),
            (None, 0, S, (d(1), ("quantile.type", len))), (None, 0, S, (d(1), ("digits", len))),
            ([NA] * 5, 1, FN, (f,)), ([NA] * 5, 0, FN, (NULL,)), (None, 0, FN, (chr_(["a"]),)), ([NA] * 5, 0, FN, (chr_([NA]),)),
            (None, 0, FN, (RList([d(1)]),)), (None, 0, FN, (len,))):
        (kind, out), warned = run(name, *args)
        got = out.data if kind == "value" else None
        note(repr(got) == repr(want) and len(warned) == warnings, "B49 B51 B39", (name, got, want, warned))
    # B13: which class stays with the middle value
    for cls, trim, stays in (("AsIs", .5, True), ("noquote", .5, True), ("foo", .5, False), ("table", .5, True), ("AsIs", .4, False)):
        out = run(M, v(3, 1, 2, cls=[cls]), trim=d(trim))[0][1]
        note(bool(out.attrs) == stays and out.data == [2], "B13 class", (cls, trim, out))
    for q in (d(0), d(10), d(1.5), d(NA), NULL, v("7"), d(Inf), len):
        ends("B39", "error", S, d(1), quantile_type=q)
    is_value("infinite summary", [-Inf, NaN, NaN, NaN, NaN, Inf], S, d(-Inf, Inf))
    is_value("infinite above", [1, 1.5, 2, Inf, Inf, Inf], S, d(1, 2, Inf))
    is_value("largest", [XMAX] * 6, S, d(XMAX, XMAX, XMAX))
    # B33, B36: whole numbers near the end of their range give the exact value, without a warning
    top = 1073741823
    for data, want in (([top], [top] * 5), ([top + 1], [top + 1] * 5), ([-top - 1], [-top - 1] * 5),
                       ([top, top + 1], [top, top, top + .5, top + 1, top + 1]), ([1, 1500000000], [1, 1, 750000000.5, 1500000000, 1500000000]),
                       ([-IMAX, IMAX], [-IMAX, -IMAX, 0, IMAX, IMAX]), ([IMAX, IMAX], [IMAX] * 5), ([3, 1, 2, 1500000000, 4], [1, 2, 3, 4, 1500000000])):
        for kind in ("integer", "double"):
            got, warned = run(FN, RVector(kind, data if kind == "integer" else list(map(float, data))))
            note(got[0] == "value" and got[1].data == want and got[1].type == "double" and not warned, "B36 large whole numbers", (data, got, warned))
    # B3: the exact mean where the values cancel (report-13, finding 1)
    x = [1.5, 2.5, 4.5]
    centred = [k - run(M, d(*x))[0][1].data[0] for k in x]
    is_value("B3 centred", [exact(centred)], M, d(*centred))
    note("%.7g" % exact(centred) == "-1.480297e-16", "B3 the reader's example", exact(centred))


nan_ = NaN


def trimming():
    """B12: the count is the whole part of the product in doubles, also where that isn't the fraction as written."""
    for n, share, k in ((100, .29, 28), (180, .35, 62), (6, 1 / 3, 2), (7, 1 / 7, 1), (10, .3, 3), (20, .15, 3), (7, 1 / 3, 2),
                        (6, .5 - 2 ** -54, 2), (5, .5 - 2 ** -54, 2), (3, 5e-324, 0)):
        powers = [2.0 ** e for e in range(n)]
        is_value("B12 %r of %d" % (share, n), [exact(powers[k:n - k])], M, d(*powers), trim=d(share))
    is_value("B12 after na.rm", [exact([4, 5, 6, 70])], M, d(NA, 1, 2, 3, 4, 5, 6, 70, 800, 900, 1000), trim=d(.3), na_rm=v(T))


def at_doubles(xs, p, kind):
    return rill_means.in_doubles(rill_means.quantile_point(xs, p, kind))


def quantile_types():
    """The nine types against the page's points p_k (4 to 9) and against counting (1 to 3)."""
    point = {4: lambda k, n: Fraction(k, n), 5: lambda k, n: (k - Fraction(1, 2)) / n,
             6: lambda k, n: Fraction(k, n + 1), 7: lambda k, n: Fraction(k - 1, max(n - 1, 1)),
             8: lambda k, n: (k - Fraction(1, 3)) / (n + Fraction(1, 3)),
             9: lambda k, n: (k - Fraction(3, 8)) / (n + Fraction(1, 4))}
    for n in range(1, 14):
        xs = [k * k + .25 for k in range(1, n + 1)]
        for q in range(5):
            p = Fraction(q, 4)
            for kind, at in point.items():
                ps = [at(k, n) for k in range(1, n + 1)]
                if p <= ps[0]:
                    want = xs[0]
                elif p >= ps[-1]:
                    want = xs[-1]
                else:
                    k = max(j for j in range(n) if ps[j] <= p)
                    t = (p - ps[k]) / (ps[k + 1] - ps[k])
                    f = (1 - t) * Fraction(xs[k]) + t * Fraction(xs[k + 1])
                    want = f.numerator / f.denominator
                note(at_doubles(xs, p, kind) == want, "type %d n=%d p=%s" % (kind, n, p))
            k = next(j for j in range(n) if Fraction(j + 1, n) >= p)        # smallest x with F(x) >= p
            note(at_doubles(xs, p, 1) == xs[k], "type 1 n=%d p=%s" % (n, p))
            on_step = 0 < p < 1 and (n * p).denominator == 1
            note(at_doubles(xs, p, 2) == (exact(xs[k:k + 2]) if on_step else xs[k]), "type 2")
            near = round(n * p)                                             # Python's round: ties to even
            note(at_doubles(xs, p, 3) == xs[min(max(near, 1), n) - 1], "type 3 n=%d p=%s" % (n, p))


def exactness():
    rng = random.Random(7)

    def any_double():
        while True:
            x = struct.unpack("<d", struct.pack("<Q", rng.getrandbits(64)))[0]
            if math.isfinite(x):
                return x
    makers = (any_double, lambda: rng.uniform(-1, 1), lambda: rng.choice([0.0, 5e-324, -5e-324, XMAX, -XMAX, 1.0]),
              lambda: math.ldexp(rng.random(), rng.randint(-1074, -1000)), lambda: float(rng.randint(-5, 5)),
              lambda: 1 + rng.randint(-3, 3) * 2.0 ** -52)
    for k in range(6000):
        make, other = rng.choice(makers), rng.choice(makers)
        n = rng.randint(1, 9)
        xs, ws = [make() for _ in range(n)], [other() for _ in range(n)]
        is_value("exact mean", [exact(xs)], M, d(*xs))
        if sum(map(Fraction, ws)):
            is_value("exact weighted", [exact(xs, ws)], W, d(*xs), d(*ws))


def complex_means():
    """B56 to B58: every sum here is exact in doubles or worked out in fractions; NA and NaN told apart."""
    z = lambda *parts: RVector("complex", [cplx_of(*p) for p in parts])  # noqa: E731

    def gives(label, want, x, **named):
        (kind, out), _ = run(M, x, **named)
        got = cplx_parts(out.data[0]) if kind == "value" and out.type == "complex" and not out.attrs else (kind, out)
        note(all(a is b is None or None not in (a, b) and (a == b or a != a and b != b) for a, b in zip(got, want)), label, (got, want))

    rng = random.Random(9)
    for _ in range(400):
        parts = [(rng.choice([rng.gauss(0, 1), rng.gauss(0, 1e16)]), rng.gauss(5, 100)) for _ in range(rng.randint(1, 9))]
        gives("B56", [exact([p[k] for p in parts]) for k in (0, 1)], z(*parts))
    gives("B56 cancelling", [0, 1 / 3], z((0., 1e16), (0., 1.), (0., -1e16)))
    gives("B56 none", [NaN, NaN], z())
    gives("B56 attributes", [2, 1], RVector("complex", [1 + 2j, 3 + 0j], {"names": chr_(["a", "b"])}))
    gives("B56 matrix", [2, 1], RVector("complex", [1 + 2j, 3 + 0j], {"dim": int_([1, 2])}))
    for first, second, want in ((NA, NaN, NA), (NaN, NA, NaN), (1., NA, NA), (1., NaN, NaN), (Inf, 1., Inf), (Inf, -Inf, NaN), (-Inf, NA, NA)):
        for k in (0, 1):
            gives("B57", [want, 2] if k == 0 else [2, want], z(*[(v, 2.) if k == 0 else (2., v) for v in (first, second)]))
    gives("B57 both parts", [NA, NaN], z((NA, NaN)))
    gives("B57 third", [NaN, 0], z((Inf, 0.), (-Inf, 0.), (NA, 0.)))
    for gone in ((NA, 1.), (1., NA), (NaN, 1.), (1., NaN), (NA, NA), (NaN, NA)):
        gives("B57 na.rm", [1, 2], z((1., 2.), gone), na_rm=v(T))
        gives("B57 na.rm, none left", [NaN, NaN], z(gone), na_rm=v(T))
    for t in (d(.1), d(.5), d(7), i(1, 1), d(NaN), d(NA), v(T), v("a"), NULL):
        ends("B58", "error", M, z((1., 2.), (3., 4.)), trim=t)
    for t in (d(0), d(-1), d(-Inf)):
        gives("B58 none", [2, 3], z((1., 2.), (3., 4.)), trim=t)
    gives("B58 no values", [NaN, NaN], z((NA, 1.)), trim=d(.1), na_rm=v(T))


def odd_values():
    odd = [NULL, dbl([]), int_([]), lgl([]), chr_([]), d(NA), v(NA), int_([NA]), chr_([NA]), d(NaN), d(Inf), d(-Inf),
           d(Inf, -Inf), d(1e308, -1e308), d(5e-324), d(0), d(-0.0), d(-1), d(.5), v(1), v(T), v(F), v("a"), v("a", "b"),
           d(1, 2), v(IMAX, -IMAX), v(T, F, NA), RList([]), RList([d(1), v("a")]), len, object(), None, 3, "x",
           v(1, 2, cls=["factor"], levels=["a", "b"]), RVector("complex", [1j, None]), RVector("raw", [1]),
           RList([d(1, 2)], {"names": chr_(["a"]), "class": chr_(["data.frame"]), "row.names": int_([1, 2])}),
           RVector("integer", [3, 1], {"dim": int_([2]), "dimnames": RList([chr_(["a", "b"])])}),
           RVector("integer", [3, 1], {"dim": int_([2]), "dimnames": RList([])}), RVector("integer", [3, 1], {"dim": int_([2]), "dimnames": NULL}),
           v(T, cls=["foo"]), d(1, 2, dim=[1, 2]), d(1, 2, cls=["Date"]), d(1, 2, cls=["ts"]), d(1, 2, names=["a", None]),
           RVector("double", [1.0], {"names": NULL}), RVector("double", [2.0], {}), d(1e300), d(NaN, NA, Inf)]
    count = 0
    slots = {M: ("x", "trim", "na.rm", "foo"), W: ("x", "w", "na.rm", "foo"), FN: ("x", "na.rm"),
             S: ("object", "digits", "quantile.type", "na.rm", "foo")}
    for name, formals in slots.items():
        for a in odd:
            for f in formals[1:]:
                for b in odd:
                    for base in ([(formals[0], a), (f, b)], [(f, a), (formals[0], d(1, NA, 2)), ("zz", b)]):
                        if name == FN and base[-1][0] == "zz":
                            continue
                        if name == M and f == "trim":
                            base = base + [("na.rm", v(T))]
                        count += 1
                        try:
                            run(name, *base)
                        except Exception as e:
                            note(False, "odd %s %s" % (name, base), repr(e))
        for bad in odd:
            for w in odd:
                if name == W:
                    count += 1
                    try:
                        run(W, ("x", bad), ("w", w), ("na.rm", v(T)))
                    except Exception as e:
                        note(False, "odd W", repr(e))
        note(run(name)[0][0] == "error", "no argument " + name)
    note(count > 10000, "odd values tried", count)
    return count


def speed():
    rng = random.Random(3)
    for n in (250000, 1000000):
        usual = dbl([rng.gauss(0, 1) for _ in range(n)])
        weights = dbl([rng.random() for _ in range(n)])
        wide = dbl([math.ldexp(rng.random(), rng.randint(-1070, 1000)) for _ in range(n)])
        for label, name, args in (("mean", M, (usual,)), ("mean, wide range", M, (wide,)), ("mean of integers", M, (i(1, n),)),
                                  ("mean, trim 0.1", M, (usual, d(.1))), ("weighted.mean", W, (usual, weights)),
                                  ("weighted.mean, wide range", W, (wide, wide)), ("fivenum", FN, (usual,)), ("summary", S, (usual,))):
            t = time.perf_counter()
            call(name, *args)
            print("%8d  %-26s %.2f s" % (n, label, time.perf_counter() - t))


if __name__ == "__main__":
    weighted_cases()
    fivenum_cases()
    mean_cases()
    summary_cases()
    numbers = passed
    own_choices()
    quantile_types()
    digits_as_signif()
    with_series()
    exactness()
    tried = odd_values()
    same, other = sum(a for a, _ in cases.values()), sum(b for _, b in cases.values())
    print("recorded results run: %d in %d cases; as recorded %d, kept exact instead %d"
          % (same + other, len(cases), same, other))
    print("kept exact:", *differing, sep="\n  ")
    print("checks passed %d, failed %d; odd argument combinations %d" % (passed, len(failed), tried))
    print(*failed[:40], sep="\n")
    if "speed" in sys.argv:
        speed()
    sys.exit(bool(failed))
