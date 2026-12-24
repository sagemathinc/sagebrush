"""Tests of mad(): recorded results, the help pages' examples, and our own choices (run by test/rill-stats.test.ts)."""

import math
import random
from fractions import Fraction

from rill_stub import (
    BUILTINS, NULL, NotSupported, RError, RList, RVector, chr_, dbl, int_, lgl,
)

INF, NAN, NA = math.inf, math.nan, None
groups, current = {}, None


def group(name):
    global current
    current = groups.setdefault(name, [0, 0])


def check(label, ok):
    current[1] += 1
    current[0] += bool(ok)
    if not ok:
        print("FAIL", label)


def vec(v):
    if not isinstance(v, (list, int, float)) or isinstance(v, bool):
        return lgl([v]) if isinstance(v, bool) else v
    v = v if isinstance(v, list) else [v]
    whole = all(type(e) is int for e in v) and v
    return int_(v) if whole else dbl(v)


def mad(x, **named):
    args = [("x", vec(x))]
    for formal in ("center", "constant", "na_rm", "low", "high"):
        if formal in named:
            args.append((formal.replace("_", "."), vec(named[formal])))
    result = BUILTINS["mad"](None, "the call", args)
    assert result.type == "double" and not result.attrs and len(result.data) == 1
    return result.data[0]


def shown(v):
    """How R prints one double, for the simple values used here."""
    if v is None:
        return "NA"
    if v != v:
        return "NaN"
    return {INF: "Inf", -INF: "-Inf"}.get(v) or "%.7g" % v


def outcome(x, **named):
    try:
        return shown(mad(x, **named))
    except RError as e:
        return "error: " + e.message
    except NotSupported:
        return "refused"


def same(label, got, want):
    check(f"{label}: got {got}, want {want}", got == want)


R14 = [1, 2, 3, 4]

group("CASES.md")
for label, got, want in [
    ("1.1", outcome([1., 2., 3., 4., 100.]), "1.4826"),
    ("1.2", outcome(R14), "1.4826"),
    ("1.3", outcome(R14, low=True), "0.7413"),
    ("1.4", outcome(R14, high=True), "2.2239"),
    ("1.5", outcome([1., NA]), "NA"),
    ("1.6", outcome([1., NA, 3.], na_rm=True), "1.4826"),
    ("1.7", outcome([]), "NA"),
    ("1.8", outcome([1.]), "0"),
    ("1.9", outcome(R14, center=0.), "3.7065"),
    ("1.10", outcome(R14, constant=1.), "1"),
    ("2", outcome(R14, low=True, high=True), "error: 'low' and 'high' cannot be both TRUE"),
    ("3.1", outcome([INF, -INF]), "NA"),
    ("3.2 (not NaN)", str(mad([INF, -INF]) is None), "True"),
    ("3.3", outcome([1., NAN]), "NA"),
    ("4.1", outcome([1, 2, 3], low=True, high=True), "1.4826"),
    ("4.2", outcome([1., 5., 9., 20., 3.], low=True, high=True), "5.9304"),
    ("5.1", outcome([1., INF], low=True), "Inf"),
    ("5.2", outcome([1., 2., 3., INF], center=INF, high=True), "Inf"),
    ("5.3", outcome([1., INF], constant=0., low=True), "NaN"),
]:
    same(label, got, want)
# 3.4 is median(c(NaN, 1)), another function; it is a basis, not a case for mad().

group("help page examples")
nine, x = list(range(1, 10)), [1., 2., 3., 5., 7., 8.]
same("mad(1:9)", outcome(nine), shown(1.4826 * 2))
same("constant = 1", mad(nine, constant=1.), 2.0)
same("outlier", mad([1., 2., 3., 4., 5., 6., 7., 8., 100.], constant=1.), 2.0)
# median 4, distances 3 2 1 1 3 4, sorted 1 1 2 3 3 4
same("x", mad(x, constant=1.), 2.5)
same("x low", mad(x, constant=1., low=True), 2.0)
same("x high", mad(x, constant=1., high=True), 3.0)
# The median page's examples, through distances from 0
same("median(1:4)", mad(R14, center=0, constant=1), 2.5)
same("median robust", mad([1., 2., 3., 100., 1000.], center=0, constant=1), 3.0)

group("own choices")
for label, got, want in [
    ("no value + flag", outcome([], low=True), "refused"),
    ("one value + flag", outcome([1.], high=True), "refused"),
    ("one left + flag", outcome([1., NA], na_rm=True, low=True), "refused"),
    ("low = NA", outcome(R14, low=lgl([NA])), "refused"),
    ("high = 1", outcome(R14, high=dbl([1.])), "refused"),
    ("low of length 2", outcome(R14, low=lgl([True, False])), "refused"),
    ("na.rm = NA", outcome(R14, na_rm=lgl([NA])), "refused"),
    ("flags FALSE", outcome(R14, low=False, high=False, na_rm=False), "1.4826"),
    ("logical x", outcome(lgl([True, False])), "refused"),
    ("complex x", outcome(RVector("complex", [1j])), "refused"),
    ("NULL x", outcome(NULL), "refused"),
    ("list x", outcome(RList([dbl([1.])])), "refused"),
    ("names", outcome(RVector("double", [1., 2.], {"names": chr_(["a", "b"])})), "refused"),
    ("strings", outcome(chr_(["a"])), "error: mad() needs numbers, and 'x' holds strings"),
    ("factor", outcome(RVector("integer", [1, 2], {"levels": chr_(["a", "b"]), "class": chr_(["factor"])})),
     "error: mad() needs numbers, and 'x' is a factor"),
    ("center vector", outcome(R14, center=[1., 2.]), "refused"),
    ("center string", outcome(R14, center=chr_(["1"])), "error: 'center' must be a number, not a string"),
    ("center NA", outcome(R14, center=dbl([NA])), "NA"),
    ("center NaN", outcome(R14, center=dbl([NAN])), "NA"),
    ("center NA + flag", outcome(R14, center=dbl([NA]), low=True), "refused"),
    ("constant NA", outcome(R14, constant=dbl([NA])), "refused"),
    ("NA, center given", outcome([1., 2., NA], center=0.), "NA"),
    ("NA, center, low", outcome([1., 2., 3., NA], center=0., low=True), "refused"),
    ("NA, center, high", outcome([1., 2., NA], center=0., high=True), "refused"),
    ("NaN, center, low", outcome([1., 2., NAN], center=0., low=True), "refused"),
    ("NA, center, both, odd", outcome([1., 2., NA], center=0., low=True, high=True), "refused"),
    ("NA stripped, center, low", outcome([1., 2., NA], center=0., low=True, na_rm=True), "1.4826"),
    ("NA, default center, low", outcome([1., 2., 3., NA], low=True), "NA"),
    ("NA, default center, high", outcome([1., 2., NA], high=True), "NA"),
    ("NA, both flags, even", outcome([1., NA], low=True, high=True), "refused"),
    ("NaN stripped", outcome([1., NAN, 3.], na_rm=True), "1.4826"),
    ("even after strip, both", outcome([1., NA, 3.], na_rm=True, low=True, high=True),
     "error: 'low' and 'high' cannot be both TRUE"),
    ("nothing left", outcome([NA, NAN], na_rm=True), "NA"),
    ("no values, center", outcome([], center=0.), "NA"),
    ("undefined, na.rm", outcome([INF, -INF], na_rm=True), "NA"),
    ("one Inf, finite center", outcome([1., 2., INF]), "1.4826"),
    ("rank undefined", outcome([1., 2., INF, INF, INF, INF], center=INF, low=True), "refused"),
    ("odd, undefined, flag", outcome([1., 2., INF], center=INF, low=True), "refused"),
    ("all undefined, flag", outcome([INF, -INF], low=True), "refused"),
    ("infinite, negative constant", outcome([1., 2.], center=INF, constant=-1.), "-Inf"),
    ("0 * Inf", outcome([1.], constant=INF), "NaN"),
    ("Inf constant", outcome([1., 3.], constant=INF), "Inf"),
    ("overflow", outcome([-1.7e308, 1.7e308], constant=-2.), "-Inf"),
    ("no overflow on the way", outcome([1.7e308, 1.6e308], constant=1.), "5e+306"),
]:
    same(label, got, want)
# The example of DIFFERENCES.md: exact centre 1 + u/2, as a double 1
u = 2.0 ** -52
near = [1 - 5 * u, 1., 1 + u, 1 + 5 * u]
same("rounded centre", (near[1] + near[2]) / 2, 1.0)
same("exact centre", mad(near, constant=1.), 2.5 * u)
same("centre given as a double", mad(near, center=1., constant=1.), 3 * u)
for label, args in [("no x", [])]:
    try:
        BUILTINS["mad"](None, "the call", args)
        check(label, False)
    except RError as e:
        check(label, e.call == "the call")

group("refused after a second look at the pages")
same("names, odd", outcome(RVector("double", [1., 2., 4.], {"names": chr_(["a", "b", "c"])})), "refused")
same("logical, odd", outcome(lgl([True, False, True])), "refused")

group("nearest double")


def by_fractions(values, center, constant, pick):
    """The definition, written directly with fractions."""
    def middle(v, pick):
        v = sorted(v)
        lo, hi = v[(len(v) - 1) // 2], v[len(v) // 2]
        return {"mean": (lo + hi) / 2, "low": lo, "high": hi}[pick]
    f = [Fraction(v) for v in values]
    c = middle(f, "mean") if center is None else Fraction(center)
    return Fraction(constant) * middle([abs(v - c) for v in f], pick)


rng = random.Random(20261224)
for i in range(600):
    size = rng.choice([1e-320, 1e-300, 1e-5, 1., 1e10, 1e300])
    values = [rng.choice([0., 1.]) * size + rng.uniform(-1, 1) * size * rng.choice([1., 1e-15])
              for _ in range(rng.randint(2, 12))]
    pick = rng.choice(["mean", "low", "high"])
    options = {} if pick == "mean" else {pick: True}
    constant = 1.4826
    if i % 2:
        constant = options["constant"] = rng.uniform(-3, 3)
    center = None
    if i % 3 == 0:
        center = options["center"] = rng.uniform(-1, 1) * size
    got = mad(values, **options)
    true = by_fractions(values, center, constant, pick)
    error = abs(Fraction(got) - true)
    check(f"random {i}", all(error <= abs(Fraction(math.nextafter(got, way)) - true) for way in (-INF, INF)))

total = [sum(c) for c in zip(*groups.values())]
for name, (good, of) in groups.items():
    print(f"{name}: {good} of {of} pass")
print(f"all: {total[0]} of {total[1]} pass")
