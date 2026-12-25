"""Runs the recorded cases of quantile-cases.md (trailing blanks removed), the help pages' examples and our own choices
(run by test/rill-stats.test.ts)."""

import cmath
import datetime
import math
import random
import re
from decimal import Decimal
from fractions import Fraction
from pathlib import Path

import rill_stub as rill
from _rill.quantiles import quantile_type, quantile_values
from rill_stub import BUILTINS, NULL, NotSupported, RError, RList, RVector, chr_, dbl, int_, lgl

NAN, INF, NA = math.nan, math.inf, None
quantile, iqr = BUILTINS["quantile"], BUILTINS["IQR"]
CASES = (Path(__file__).parent / "quantile-cases.md").read_text()


# A small printer, only for comparison with CASES.md

def places_needed(v):
    if v is None or not math.isfinite(v) or v == 0:
        return 0
    short = Decimal(f"{v:.6e}").normalize()
    return max(0, -short.as_tuple().exponent)


def show(vector):
    if not vector.data:
        return [{"character": "character(0)"}.get(vector.type, "numeric(0)")]
    if vector.type == "character":
        cells = ["NA" if v is None else f'"{v}"' for v in vector.data]
    else:
        places = max(places_needed(v) for v in vector.data)
        cells = ["NA" if v is None else "NaN" if v != v
                 else ("-Inf" if v < 0 else "Inf") if math.isinf(v)
                 else f"{v:.{places}f}" for v in vector.data]
    names = (vector.attrs or {}).get("names")
    width = max(map(len, cells + (names.data if names else [])))
    line = " ".join(c.rjust(width) for c in cells)
    if names:
        return [" ".join(n.rjust(width) for n in names.data).rstrip(), line.rstrip()]
    return ["[1] " + line]


def printed(number):
    block = CASES.split(f"### {number}\n")[1]
    output = block.split("```\n```\n")[1].split("```")[0]
    return [line.rstrip() for line in output.rstrip("\n").split("\n")]


class Warnings:
    def __init__(self):
        self.heard = []
        self.options = {"scipen": 0}

    def warn(self, message, call):
        self.heard.append(message)


def q(x, probs=None, **more):
    args = [("x", x)] + ([] if probs is None else [("probs", probs)])
    return quantile(Warnings(), None, args + arguments(more))


def arguments(more):
    def wrap(v):
        return v if isinstance(v, RVector) else lgl([v]) if isinstance(v, bool) \
            else dbl([v]) if isinstance(v, float) else int_([v])

    return [(k.replace("na_rm", "na.rm"), wrap(v)) for k, v in more.items()]


def spread(x, **more):
    return iqr(Warnings(), None, [("x", x)] + arguments(more))


def names(v):
    return v.attrs["names"].data


results = []


def check(label, passed):
    results.append((label, bool(passed)))
    if not passed:
        print("FAILS:", label)


def fails(kind, action):
    try:
        action()
    except kind:
        return True
    return False


# quantile() and IQR() in CASES.md, compared as printed text

def factor(codes, levels, *classes):
    return RVector("integer", codes, {"levels": chr_(levels), "class": chr_(list(classes))})


def seq(a, b):
    return int_(list(range(a, b + 1)))


eight = dbl([3., 1., 4., 1., 5., 9., 2., 6.])
nine, five_p = dbl([2., 4., 4., 5., 7., 9., 10., 12., 15.]), dbl([.1, .25, .5, .75, .9])
named = RVector("double", [1., 5., 3.], {"names": chr_(["a", "b", "c"])})
matrix = RVector("integer", [1, 2, 3, 4, 5, 6], {"dim": int_([2, 3])})
sixteen = [q(dbl([-3.5, .25, 1., 1., 8.]), dbl([0., .2, .3, .5, .8, 1.]), na_rm=k, names=False)
           for k in range(1, 10)]
four = dbl([1.5, 2.5, 10., 7.])
truth = lgl([True, False, True])

PRINTED = {
    1: [q(eight)],
    2: [q(dbl([2., 4., 6., 8., 10., 12., 14.]), dbl([.9]))],
    3: [q(seq(1, 10))],
    4: [q(four, dbl([.1, .9]))],
    5: [q(seq(1, 10)), q(four, dbl([.1, .9])), q(truth)],
    6: [q(seq(1, 3), dbl([.5]), names=False, digits=0), q(seq(1, 3), dbl([]), digits=0),
        q(seq(1, 3), dbl([1 / 3])), q(seq(1, 3), dbl([NA, NAN, 1 / 3]))],
    7: [q(dbl([])), q(dbl([]), names=False), q(NULL), q(dbl([1., NA]), na_rm=True)],
    8: [q(dbl([-INF, INF]), dbl([.5])), q(dbl([-INF, 1., INF])),
        q(dbl([1., INF, INF]), dbl([.75]), type=6)],
    9: [q(named), q(matrix)],
    12: [q(seq(1, 10), dbl([NA, .5, NAN])), q(seq(1, 5), dbl([])), q(seq(1, 5), NULL)],
    13: [q(seq(1, 5), dbl([-2.2e-14])), q(seq(1, 5), dbl([1 + 2.2e-14]))],
    14: [q(chr_(["b", "a", "d", "c"]), type=1),
         q(chr_(["b", "a", NA]), dbl([.5, NA, NAN]), type=3, na_rm=True),
         q(chr_([]), dbl([.5, NAN]), type=1)],
    15: [q(nine, five_p, type=k) for k in range(1, 10)],
    16: sixteen,
    17: [spread(factor([2, 1, 2], ["a", "b"], "factor"))],
    18: [spread(factor([1, 2, 1], ["lo", "hi"], "ordered", "factor"))],
    19: [spread(seq(1, 10)), spread(dbl([1., NA, 5.]), na_rm=True), spread(seq(1, 10), type=1),
         spread(dbl([])), spread(lgl([True, False])),
         spread(factor([1, 2, 3], ["1", "2", "3"], "factor"))],
}
for number, vectors in PRINTED.items():
    got = [line for v in vectors for line in show(v)]
    check(f"case {number}", got == printed(number))
    if got != printed(number):
        print(*got, "--- recorded:", *printed(number), sep="\n")

p10 = dbl([0., 1e-10, 1e-5, .0123456789, 1 / 3, .5, 2 / 3, .99999999, 1.])
got = names(q(seq(1, 10), p10)) + names(q(seq(1, 10), p10, digits=3)) \
    + names(q(seq(1, 10), p10, digits=12))
check("case 10", got == re.findall(r'"(.*?)"', " ".join(printed(10))))

p11 = dbl([.255, .995, .333, .05, .125, .9995, .0123])
got = names(q(seq(1, 3), p11, digits=1)) + names(q(seq(1, 3), dbl([.255, .0123]), digits=2))
lines = printed(11)
check("case 11", got == re.findall(r'"(.*?)"', " ".join(lines))
      and show(q(seq(1, 3), digits=1)) == lines[:2]
      and show(q(seq(1, 3), dbl([.5]), digits=2.5)) == lines[-2:])


# summary() in CASES.md: only the two quartiles are ours. A value agrees if it
# rounds to the recorded text.

def agrees(value, text):
    if "Inf" in text:
        return value == float(text.replace("Inf", "inf"))
    places = len(text.partition(".")[2])
    return f"{value:.{places}f}" == text


def quartile_texts(number):
    lines = printed(number)
    if any("1st Qu.:" in line for line in lines):
        found = {k: re.findall(k + r" Qu\.: *(\S+)", " ".join(lines))
                 for k in ("1st", "3rd")}
        return list(zip(found["1st"], found["3rd"]))
    rows = [lines[i + 1].split() for i, line in enumerate(lines) if "1st Qu." in line]
    return [(row[1], row[4]) for row in rows]


SUMMARIES = {
    20: [(eight.data, 7)],
    21: [([1.5, INF], 7), ([-INF, INF, 1.], 7)],
    23: [([5.], 7)],
    24: [([1e-10, 1., 2.], 7), ([1.5], 7), ([], 7), ([1.], 7), ([1., 3.], 7)],
    25: [([1., 2., 3., 4., 100.], 7), (list(range(1, 11)), 7), ([1.23456789, 2.], 7),
         ([31.4159, 2.718, 1.414], 7), ([10.5, 2000.25, 3.], 7)],
    26: [([1., 2., 3.], 1), ([1., 2., 3., 4.], 6)],
    27: [([1., 2., 3., 4.], 1), ([2., 9., 4., 7., 1.], 6), ([1., 2., 3., 4., 5.], 6)],
    28: [([1., 2., 3., 4.], 7), ([2.5, 3., 4., 10.], 7)],
    29: [([1., 3.], 7), ([1., 2.], 7)],
}
for number, samples in SUMMARIES.items():
    texts = quartile_texts(number)
    good = len(texts) == len(samples)
    for (values, type), (low, high) in zip(samples, texts):
        found = quantile_values(values, [.25, .75], type)
        if not values:  # the caller turns our NaN into NA
            good &= all(v != v for v in found) and low == high == "NA"
        else:
            good &= agrees(found[0], low) and agrees(found[1], high)
    check(f"case {number} (quartiles)", good)

in_cases = len(results)
passed_cases = sum(ok for _, ok in results)


# The help page's examples, with a sample of our own

random.seed(4)
sample = [random.gauss(0, 1) for _ in range(1001)]
for type in range(1, 10):
    check(f"0% and 100% are min and max, type {type}",
          quantile_values(sample, [0., 1.], type) == [min(sample), max(sample)])
    z = RVector("complex", [complex(v, -10 * v) for v in sample], None)
    ps = [.001, .005, .01, .02, .05, .1, .5]
    check(f"complex example, type {type}", all(
        cmath.isclose(a, complex(b, -10 * b), rel_tol=1e-12) for a, b in
        zip(q(z, dbl(ps), type=type, names=False).data, quantile_values(sample, ps, type))))
check("percent names of the example", names(q(dbl(sample), dbl(
    [v / 100 for v in (.1, .5, 1, 2, 5, 10, 50)] + [NA])))
    == ["0.1%", "0.5%", "1%", "2%", "5%", "10%", "50%", ""])


# The page's formulas with m, j, g and gamma, literally, against our ranks

def by_the_page(x, p, type):
    """Exact p, x sorted, both rational."""
    n = len(x)
    m = [0, 0, Fraction(-1, 2), 0, Fraction(1, 2), p, 1 - p, (p + 1) / 3,
         p / 4 + Fraction(3, 8)][type - 1]
    j = math.floor(n * p + m)
    g = n * p + m - j
    gamma = {1: 0 if g == 0 else 1, 2: Fraction(1, 2) if g == 0 else 1,
             3: 0 if g == 0 and j % 2 == 0 else 1}.get(type, g)
    at = lambda k: x[min(max(k, 1), n) - 1]
    return (1 - gamma) * at(j) + gamma * at(j + 1)


for type in range(1, 10):
    good = True
    for n in (1, 2, 3, 4, 5, 8, 11, 16):
        x = [Fraction(k * k) for k in range(1, n + 1)]
        for k in range(65):  # these probabilities are exact as doubles
            want = float(by_the_page(x, Fraction(k, 64), type))
            good &= quantile_values([float(v) for v in x], [k / 64], type) == [want]
    check(f"the page's formula, type {type}", good)


# Our own choices

check("a whole position beside Inf",
      quantile_values([float(k) for k in range(1, 11)] + [INF], [.9], 7) == [10.])
check("a whole position", quantile_values(list(map(float, range(1, 11))), [.1], 1) == [1.]
      and quantile_values(list(map(float, range(1, 11))), [.1], 2) == [1.5])
check("type 1 at 10 * 0.3", quantile_values(list(map(float, range(1, 11))), [.3], 1) == [3.])
check("largest doubles", quantile_values([-1.7e308, 1.7e308], [.5], 7) == [0.]
      and spread(dbl([-1.7e308] * 3 + [1.7e308] * 3)).data == [INF])
check("quantile_values without values", all(
    v != v for v in quantile_values([], [.25, .75], 7)))
dates = RVector("double", [19000., 18000., 18500.], {"class": chr_(["Date"])})
check("dates", q(dates, dbl([.5]), type=1).data == [18500.]
      and rill.has_class(q(dates, type=3), "Date"))
sizes = factor([3, 1, 2, 2], ["s", "m", "l"], "ordered", "factor")
picked = q(sizes, dbl([0., .5, 1.]), type=1)
check("ordered factor", picked.data == [1, 2, 3] and picked.attrs["levels"].data == ["s", "m", "l"])
check("whole numbers become doubles (A07, B10)", q(seq(1, 4), type=1).type == "double")
check("no names without probabilities", not q(seq(1, 4), dbl([])).attrs)


# After the second reading (CHANGES.md)

def ramp(n):
    return [float(k) for k in range(1, n + 1)]


check("exactly whole stays", quantile_values(ramp(100), [.25, .5, .75], 1) == [25., 50., 75.]
      and quantile_values(ramp(100), [.25, .5, .75], 2) == [25.5, 50.5, 75.5])
check("clear of a jump stays", quantile_values(ramp(100), [.071, .145], 1) == [8., 15.])
check("types 4 to 9 aren't refused", all(
    abs(quantile_values(ramp(100), [.14], t)[0] - 14.5) < 1 for t in range(4, 10)))
good = True
for n in range(1, 401):
    x = [Fraction(k) for k in range(1, n + 1)]
    for t in (1, 2, 3):
        good &= quantile_values(ramp(n), [.25, .5, .75], t) == [
            float(by_the_page(x, Fraction(k, 4), t)) for k in (1, 2, 3)]
check("quartiles of types 1 to 3, n up to 400", good)


check("deciles by a product (A01)", quantile_values(ramp(10), [k * .1 for k in range(11)], 1)
      == [1., 1., 2., 4., 4., 5., 7., 8., 8., 9., 10.]
      and quantile_values(ramp(10), [k * .1 for k in range(11)], 2)
      == [1., 1.5, 2.5, 4., 4.5, 5.5, 7., 8., 8.5, 9.5, 10.]
      and quantile_values(ramp(10), [k * .1 for k in range(11)], 3)
      == [1., 1., 2., 3., 4., 5., 6., 7., 8., 9., 10.])
check("deciles typed as k / 10", quantile_values(
    ramp(10), [k / 10 for k in range(11)], 1) == [1.] + ramp(10))


def with_digits(digits, probs=None):
    sess = Warnings()
    args = [("x", seq(1, 3)), ("digits", dbl([digits]))] + ([("probs", probs)] if probs else [])
    return names(quantile(sess, None, args)), len(sess.heard)


FIVE = ["0%", "25%", "50%", "75%", "100%"]
check("answer 5: digits = Inf", with_digits(INF) == (FIVE, 1))
check("digits from 16 to 50 without a warning", with_digits(16.) == with_digits(50.) == (FIVE, 0))
check("digits above 50 warn once", with_digits(51.) == (FIVE, 1))
check("a warning even if every probability is missing (B03)", with_digits(INF, dbl([NA])) == ([""], 1))


sign = lambda values: [math.copysign(1, v) for v in values]
check("a zero keeps its sign in both functions", all(
    sign(quantile_values([-0.0], [.5], t)) == [-1]
    == sign(q(dbl([-0.0]), dbl([.5]), type=t).data) for t in (1, 3, 7)))
labelled = RVector("double", [.1, .9], {"names": chr_(["low", "high"])})
check("names of probs", names(q(four, labelled)) == ["10%", "90%"]
      and not q(four, labelled, names=False).attrs)
check("dim of probs", not q(four, RVector("double", [.1, .9], {"dim": int_([1, 2])}),
                            names=False).attrs)
whole = q(seq(1, 4), dbl([.5, NAN, NA]), type=1)
check("NaN among whole numbers", whole.type == "double" and whole.data[0] == 2.
      and whole.data[1] != whole.data[1] and whole.data[2] is None)


# quantile_type(), one rule for quantile(), IQR() and summary()

def outcome(action):
    """What an action answers, or how it fails: kind, text and call."""
    try:
        return action()
    except (RError, NotSupported) as problem:
        return problem.__class__, str(problem), getattr(problem, "call", None)


check("quantile_type reads 1 to 9", all(
    quantile_type(v, "the call") == k and isinstance(quantile_type(v, "the call"), int)
    for k in range(1, 10) for v in (int_([k]), dbl([float(k)]))))
BAD_TYPES = {
    RError: [lgl([True]), lgl([False]), int_([0]), int_([10]), dbl([2.5]), dbl([NAN]), dbl([INF]), int_([NA]), lgl([NA]),
             int_([]), int_([1, 2]), chr_(["7"]), NULL, RList([int_([7])])],
}
for kind, values in BAD_TYPES.items():
    told = [[outcome(lambda: quantile_type(v, "the call")),
             outcome(lambda: quantile(None, "the call", [("x", seq(1, 3)), ("type", v)])),
             outcome(lambda: iqr(None, "the call", [("x", seq(1, 3)), ("type", v)]))]
            for v in values]
    check(f"a bad type fails alike in all three: {kind.__name__}", all(
        a == b == c and a[0] is kind and a[2] == ("the call" if kind is RError else None)
        for a, b, c in told))
given = [3., 1., 2.]
quantile_values(given, [.5], 7)
check("quantile_values leaves its list alone", given == [3., 1., 2.])

ERRORS = {
    "TRUE as type": lambda: q(seq(1, 5), type=True),
    "strings, type 7, none there (B01)": lambda: q(chr_([])),
    "plain factor, type 1 (A08)": lambda: q(factor([1, 2], ["a", "b"], "factor"), type=1),
    "a list (A20)": lambda: q(RList([])),
    "TRUE as digits (A12)": lambda: q(seq(1, 3), digits=True),
    "a list with something as probs (A19)": lambda: q(seq(1, 3), RList([dbl([.5])])),
    "IQR of strings that aren't numbers": lambda: spread(chr_(["a", "b"])),
    "infinite fuzz (A16)": lambda: q(seq(1, 3), fuzz=INF),
    "strings with type 7": lambda: q(chr_(["a", "b"])),
    "plain factor with type 7": lambda: q(factor([1, 2, 3], ["1", "2", "3"], "factor")),
    "IQR of strings, type 1": lambda: spread(chr_(["a", "b"]), type=1),
    "NA in x": lambda: q(dbl([1., NA])),
    "NaN in x": lambda: q(dbl([1., NAN])),
    "NA in IQR": lambda: spread(dbl([1., NA])),
    "probability 1.5": lambda: q(seq(1, 3), dbl([1.5])),
    "probability -1e-13": lambda: q(seq(1, 3), dbl([-1e-13])),
    "infinite probability": lambda: q(seq(1, 3), dbl([INF])),
    "strings as probs": lambda: q(seq(1, 3), chr_(["a"])),
    "type 0": lambda: q(seq(1, 3), type=0),
    "type 10": lambda: q(seq(1, 3), type=10),
    "type 2.5": lambda: q(seq(1, 3), type=2.5),
    "type in quantile_values": lambda: quantile_values([1.], [.5], 12),
    "digits 0": lambda: q(seq(1, 3), digits=0),
    "digits NA": lambda: q(seq(1, 3), digits=int_([NA])),
    "negative fuzz": lambda: q(seq(1, 3), fuzz=-.1),
    "no x": lambda: quantile(None, None, []),
    "no x for IQR": lambda: iqr(None, None, []),
    "dates with type 7": lambda: q(dates),
    "ordered factor with type 7": lambda: q(sizes),
}
REFUSED = {
    "a factor as probs": lambda: q(seq(1, 3), factor([1], ["a"], "factor")),
    "a class with its own ways": lambda: q(RVector("integer", [1, 2], {"class": chr_(["roman"])})),
}
for label, action in ERRORS.items():
    check("error: " + label, fails(RError, action))
for label, action in REFUSED.items():
    check("refused: " + label, fails(NotSupported, action))

# ANSWERS.md, after round 16. Expected values come from its text, none from R.

def told(x, probs=None, **more):
    """The result and the warnings given."""
    sess = Warnings()
    result = quantile(sess, None, [("x", x)] + ([("probs", probs)] if probs else []) + arguments(more))
    return result, len(sess.heard)


def spread_told(x, **more):
    sess = Warnings()
    return iqr(sess, None, [("x", x)] + arguments(more)).data[0], len(sess.heard)


def refused(*args, **more):
    return fails(NotSupported, lambda: q(*args, **more))


def error(*args, **more):
    return fails(RError, lambda: q(*args, **more))


def classed(type, data, *classes, **attrs):
    return RVector(type, data, {"class": chr_(list(classes)), **attrs})


def classes(v):
    return ((v.attrs or {}).get("class") or chr_([])).data


# Point 1. The rule once more, in whole numbers only and written apart from quantile.py

def by_the_text(x, p, type, fuzz):
    n = len(x)
    pp = Fraction(p)
    a = [0, 0, Fraction(-1, 2), 0, Fraction(1, 2), 0, 1, Fraction(1, 3), Fraction(3, 8)][type - 1]
    b = [0, 0, 0, 0, 0, 1, -1, Fraction(1, 3), Fraction(1, 4)][type - 1]
    t = a + (n + b) * pp
    r = Fraction(float(t))
    k = math.floor(r + Fraction(1, 2))
    at = lambda i: Fraction(x[min(max(i, 1), n) - 1])
    if r == k or (r < k and r * (1 + Fraction(fuzz)) >= k):
        if type == 3 and r != k and k % 2 == 0:  # row 158
            return None
        if type == 2:
            return float((at(k) + at(k + 1)) / 2)
        return float(at(k + k % 2) if type == 3 else at(k))
    j = math.floor(r)
    if type <= 3:
        return float(at(j + 1))
    w = min(max(t - j, 0), 1)
    return float((1 - w) * at(j) + w * at(j + 1))


random.seed(17)
EPS = 2.0 ** -52
good, near = True, 0
for trial in range(20000):
    n, type = random.randint(1, 300), random.randint(1, 9)
    x = [float(k * k) for k in range(1, n + 1)]
    p = random.choice([random.random(), random.randint(0, 100) / 100, random.randint(0, 20) * .05,
                       random.randint(0, n) / n, 1 - random.randint(0, 20) / 20])
    p = min(max(p * (1 + random.randint(-3, 3) * EPS), 0.), 1.)
    a, b = {1: (0, 0), 2: (0, 0), 3: (-.5, 0), 4: (0, 0), 5: (.5, 0), 6: (0, 1), 7: (1, -1),
            8: (1 / 3, 1 / 3), 9: (.375, .25)}[type]
    r = a + (n + b) * p
    near += 0 < abs(r - round(r)) < 1e-12
    want = by_the_text(x, p, type, 0 if type == 7 else 4 * EPS)
    good &= (fails(NotSupported, lambda: quantile_values(x, [p], type)) if want is None
             else quantile_values(x, [p], type) == [want])
check(f"point 1: 20000 random calls, {near} close to a whole position", good and near > 1000)
check("point 1: above a whole position fuzz does nothing, below it does",
      quantile_values(ramp(100), [.55, .57], 1) == [56., 57.]
      and quantile_values(ramp(100), [.55, .57], 2) == [56., 57.5])
check("point 1: one rule for quantile(), quantile_values() and IQR()", all(
    q(dbl(ramp(n)), dbl([.25, .75]), type=t, names=False).data == quantile_values(ramp(n), [.25, .75], t)
    and spread(dbl(ramp(n)), type=t).data[0]
    == quantile_values(ramp(n), [.75], t)[0] - quantile_values(ramp(n), [.25], t)[0]
    for t in (1, 2, 3, 4, 5, 6, 7) for n in range(1, 41)))
ten = dbl(ramp(10))
check("point 1: a user's fuzz makes 2.999 whole", q(ten, dbl([.2999]), type=2, fuzz=.001, names=False).data == [3.5]
      and q(ten, dbl([.2999]), type=2, fuzz=1e-5, names=False).data == [3.]
      and q(ten, dbl([.2999]), type=4, fuzz=.001, names=False).data == [3.]
      and q(ten, dbl([.2999]), type=7, fuzz=.1, names=False).data == [4.]
      and refused(ten, dbl([.4499]), type=3, fuzz=.001, names=False))
check("point 1: just above, types 1 to 3 and 7 answer, the others refuse",
      [q(ten, dbl([.3001]), type=t, fuzz=.01, names=False).data for t in (1, 2)] == [[4.], [4.]]
      and not refused(ten, dbl([1 / 3 + 1e-6]), type=7, fuzz=.01)
      and all(refused(ten, dbl([p]), type=t, fuzz=.01) for t, p in
              ((4, .3001), (5, .2501), (6, 3.001 / 11), (8, (2.667 / (31 / 3))), (9, 2.626 / 10.25))))
check("point 1: a user's fuzz past the last observation", refused(ten, dbl([.9999]), type=6, fuzz=.01)
      and not refused(ten, dbl([1.]), type=6, fuzz=.01) and not refused(ten, dbl([.9999]), type=4, fuzz=.01))
check("point 1: between two whole numbers", refused(ten, dbl([.25]), type=1, fuzz=.3)
      and q(ten, dbl([.25]), type=1, fuzz=.1, names=False).data == [3.])
check("point 1: fuzz of 1/2 and more refused, FALSE is 0", refused(ten, fuzz=.5) and refused(ten, fuzz=True)
      and refused(ten, fuzz=1e300) and q(ten, fuzz=False, names=False).data == q(ten, names=False).data
      and error(ten, fuzz=dbl([.1, .1])) and error(ten, fuzz=dbl([NA])) and error(ten, fuzz=dbl([NAN])))
good = True
for n in range(1, 61):
    for t in range(1, 10):
        for p in [k * .05 for k in range(20)] + [k / 100 for k in range(101)]:
            try:
                quantile_values(ramp(n), [p], t)
                q(dbl(ramp(n)), dbl([p]), type=t)
            except NotSupported:
                good &= t == 3 and n in (25, 50)  # row 158
check("point 1: no refusal with the default fuzz but row 158's", good)

# Point 2
check("point 2: logical values and whole numbers give doubles", all(
    q(x, type=t).type == "double" for x in (truth, seq(1, 4)) for t in range(1, 10)))
missing_ps = dbl([.5, NA, NAN])
check("point 2: missing probabilities", all(
    v.data[0] == (1.5 if t == 4 else 2) and v.data[1] is None and v.data[2] != v.data[2]
    for t in range(1, 10) for v in [q(seq(1, 3), missing_ps, type=t)])
      and q(dates, missing_ps, type=1).data == [18500., NA, NA]
      and q(sizes, missing_ps, type=3).data == [2, NA, NA])
nothing = [chr_([]), classed("double", [], "Date"), factor([], ["a"], "ordered", "factor")]
check("point 2: only types 1 and 3, whatever the data", all(
    error(x, type=t) for t in (2, 4, 5, 6, 7, 8, 9) for x in nothing + [dates, sizes, chr_(["a"]), chr_(["a", NA])]))
check("point 2: no observations", all(q(x, type=t).data == [NA] * 5 and q(x, type=t).type == x.type
                                      for x in nothing for t in (1, 3))
      and q(RVector("complex", []), type=7).data == [NA] * 5)
check("point 2: factors without an order", all(error(factor(c, ["a"], "factor"), type=t)
                                              for c in ([], [1]) for t in range(1, 10)))
z = RVector("complex", [2 + 1j, 1 + 5j, 1 - 5j, 1 + 0j])
check("point 2: complex, ties by the imaginary part", q(z, dbl([0., .5, 1.]), type=1).data == [1 - 5j, 1 + 0j, 2 + 1j]
      and q(z, dbl([.5]), type=7).data == [1 + 2.5j])
far = q(RVector("complex", [complex(1, -INF), complex(2, 3), complex(INF, INF)]), dbl([.25, .75, NA, NAN])).data
check("point 2: complex, infinite parts by themselves", far[0] == complex(1.5, -INF) and far[1] == complex(INF, INF)
      and far[2] is None and cmath.isnan(far[3]))

# Point 3
zone = chr_(["America/New_York"])
moments = classed("double", [0., 10., 40.], "POSIXct", "POSIXt", tzone=zone, names=chr_(["a", "b", "c"]))
waits = classed("double", [3., 1., 10.], "difftime", units=chr_(["hours"]), names=chr_(["a", "b", "c"]))
half = q(moments, dbl([.75]))
check("point 3: date-times", half.data == [25.] and classes(half) == ["POSIXct", "POSIXt"]
      and half.attrs["tzone"] is zone and names(half) == ["75%"])
half = q(waits, dbl([.75]))
check("point 3: time differences", half.data == [6.5] and classes(half) == ["difftime"]
      and half.attrs["units"].data == ["hours"])
check("point 3: noquote, dates, ordered factors",
      classes(q(classed("character", ["b", "a"], "noquote"), type=1)) == ["noquote"]
      and classes(q(classed("double", [1., 2.], "noquote"))) == ["noquote"]
      and classes(q(dates, type=1)) == ["Date"] and classes(q(sizes, type=1)) == ["ordered", "factor"])
counts = classed("integer", [2, 1, 3], "table", dim=int_([3]), dimnames=RList([chr_(["1", "2", "3"])]))
check("point 3: tables and I() give a plain vector", all(
    set(q(x).attrs) == {"names"} and not q(x, names=False).attrs and q(x, names=False).data == [1., 1.5, 2., 2.5, 3.]
    for x in (counts, classed("double", [1., 2., 3.], "AsIs"))))
check("point 3: names = FALSE leaves no names", all(
    "names" not in (q(x, names=False, type=1).attrs or {}) for x in (named, moments, waits)))

# Point 4
BAD_FLAGS = [lgl([NA]), dbl([NA]), dbl([NAN]), int_([NA]), lgl([]), lgl([True, True]), chr_(["TRUE"]), NULL,
             RVector("complex", [1 + 0j]), RVector("raw", [1]), RList([lgl([True])]),
             factor([1], ["TRUE"], "factor"), classed("double", [1.], "Date")]
check("point 4: na.rm and names, always checked", all(
    fails(RError, lambda: quantile(Warnings(), None, [("x", x), ("probs", ps), (name, bad)]))
    for bad in BAD_FLAGS for name in ("na.rm", "names") for x in (dbl([]), ten) for ps in (NULL, dbl([.5])))
      and all(fails(RError, lambda: iqr(Warnings(), None, [("x", ten), ("na.rm", bad)])) for bad in BAD_FLAGS))
check("point 4: whole and double values", q(dbl([1., NA]), na_rm=2, names=0.).attrs is None
      and error(dbl([1., NA]), na_rm=0.) and "names" in q(ten, names=.5).attrs)

# Point 5; rows 105, 106, 109
PARTS = ("sec", "min", "hour", "mday", "mon", "year", "wday", "yday", "isdst")


def broken_down(zone="UTC", leave=(), **parts):
    held = dict(sec=dbl([0.]), min=int_([0]), hour=int_([0]), mday=int_([1]), mon=int_([0]), year=int_([70]),
                wday=int_([0]), yday=int_([0]), isdst=int_([0]))
    held.update({k: v if isinstance(v, (RVector, RList)) or v is NULL else dbl(v) for k, v in parts.items()})
    kept = [k for k in held if k not in leave]
    return RList([held[k] for k in kept], {"names": chr_(kept), "class": chr_(["POSIXlt", "POSIXt"]),
                                           "tzone": chr_([zone])})


def seconds(x, **more):
    return q(x, dbl([0., 1.]), names=False, **more).data


good = True
for trial in range(2000):
    then = datetime.datetime(random.randint(1, 9000), random.randint(1, 12), random.randint(1, 28),
                             random.randint(0, 23), random.randint(0, 59), random.randint(0, 59))
    want = (then - datetime.datetime(1970, 1, 1)) // datetime.timedelta(seconds=1)
    good &= seconds(broken_down(sec=[then.second], min=[then.minute], hour=[then.hour], mday=[then.day],
                                mon=[then.month - 1], year=[then.year - 1900])) == [want, want]
check("point 5: 2000 random times against Python's calendar", good)
start = dict(sec=30., min=20, hour=10, mday=31, mon=0, year=124)
# (what R 4.5.3 answered: a part, its value, the seconds)
H03 = """
mon 1 1709374830
mon 11 1735640430
mon 12 1738318830
mon 13 1740997230
mon -1 1704018030
mon -7 1688206830
mon 100 1969611630
mday 0 1704018030
mday -7 1703413230
mday 400 1738578030
hour 5000 1724660430
hour -30 1706552430
min 61 1706698890
min -61 1706691570
sec 61.5 1706696461.5
sec -3.25 1706696396.75
year 0 -2206359570
year -1 -2237895570
year -300 -11673466770
year 200 4105074030
year 1000 29350635630
"""
lines = [line.split() for line in H03.strip().splitlines()]
check("row 106: parts out of range (H03)", len(lines) == 21 and all(
    seconds(broken_down(**{k: [v] for k, v in {**start, part: float(value)}.items()}))[0] == float(answer)
    for part, value, answer in lines))
check("point 5: shorter parts are repeated", seconds(broken_down(sec=[0., 1., 2.], min=[0, 1])) == [0., 61.])
check("point 5: empty parts", error(broken_down(min=[]))
      and q(broken_down(**{k: [] for k in PARTS[:6]})).data == [NA] * 5)
check("point 5: parts that aren't numbers", all(
    error(broken_down(**{k: bad})) for k in PARTS[:6]
    for bad in (chr_(["1"]), lgl([True]), NULL, RList([]), factor([1], ["1"], "factor"))))
check("point 5: the others aren't looked at", all(
    seconds(broken_down(**{k: odd})) == [0., 0.] for k in PARTS[6:] for odd in (chr_(["x"]), NULL, dbl([]), dbl([NA] * 5)))
      and error(broken_down(leave=["isdst"])) and error(broken_down(leave=["year"])))
check("point 5: missing before infinite", error(broken_down(sec=[INF], mon=[NA]))
      and seconds(broken_down(sec=[INF, 0., -INF], mon=[0, NA, 0]), na_rm=True) == [-INF, INF]
      and all(error(broken_down(**{k: [NA]})) for k in PARTS[:6]))
check("point 5: beyond 1,000,000", all(refused(broken_down(**{k: [v]})) for k in PARTS[:6] for v in (1000001., -1000001.))
      and all(refused(broken_down(**{k: [INF]})) for k in PARTS[1:6])
      and seconds(broken_down(hour=[1e6])) == [3.6e9, 3.6e9])
check("point 5: no warnings", told(broken_down(sec=[61.5]))[1] == 0)
check("row 151: a fraction outside sec", all(refused(broken_down(**{k: [.5]})) for k in PARTS[1:6])
      and seconds(broken_down(sec=[.5])) == [.5, .5])
check("row 105: another time zone", refused(broken_down("Europe/Paris")) and seconds(broken_down("GMT")) == [0., 0.])
check("point 5: IQR()", spread(broken_down(sec=[0., 4.])).data == [2.])


# Point 6
def frame(*columns):
    return RList(list(columns), {"names": chr_([f"v{i}" for i in range(len(columns))]), "class": chr_(["data.frame"]),
                                 "row.names": int_(list(range(1, 1 + len(columns[0].data) if columns else 1)))})


check("point 6: all values together", q(frame(int_([1, 2]), dbl([NA, 10.]), lgl([True, False])), na_rm=True,
                                        names=False).data == [0., 1., 1., 2., 10.])
check("point 6: without na.rm an error", all(error(frame(*c)) for c in ([dbl([1.])], [chr_(["a"])], [])))
unlike = [[chr_(["a"])], [dbl([1.]), factor([1], ["a"], "factor")], [classed("double", [1.], "Date")], [dbl([])], [],
          [RVector("double", [1.], {"dim": int_([1, 1])})], [RVector("complex", [1j])], [RList([dbl([1.])])]]
texts = set()
for columns in unlike:
    for t in (1, 7):
        try:
            texts.add(q(frame(*columns), na_rm=True, type=t))
        except NotSupported as problem:
            texts.add(str(problem))
check("point 6: anything else refused, with one text", len(texts) == 1 and isinstance(texts.pop(), str))

# Point 7
check("point 7: by their numbers", spread(classed("double", [0., 1., 2.], "Date")).data == [1.]
      and spread(moments).data == [20.] and spread(waits).data == [4.5] and spread(counts).data == [1.]
      and not spread(waits).attrs and spread(sizes).data == [.5] and spread(truth).data == [.5])
check("point 7: strings", spread_told(chr_(["1", "3"])) == (1., 0) and spread_told(chr_(["1", "x", "3"]), na_rm=True) == (1., 1)
      and spread_told(chr_(["1", NA, "3"]), na_rm=True) == (1., 0) and spread_told(chr_(["x"]), na_rm=True) == (NA, 1))
heard = Warnings()
check("point 7: no warning beside an error", fails(RError, lambda: iqr(heard, None, [("x", chr_(["1", "x"]))]))
      and not heard.heard)
check("point 7: refused", all(fails(NotSupported, lambda: spread(x, na_rm=True)) for x in (
    RVector("complex", [1j]), RVector("raw", [1]), RList([]), RList([dbl([1.])]), frame(dbl([1.])))))

# Point 8
check("point 8: one digit, below 100 probabilities",
      names(q(ten, dbl([.95, .095, .0951, .33, .996, 1e-6, .15]), digits=1))
      == ["100%", "10%", "10%", "33%", "100%", "0.0001%", "15%"])


def of_many(ps, digits):
    return names(q(ten, dbl((ps * 100)[:100]), digits=digits))[:len(ps)]


check("point 8: from 100 on, one digit", of_many([.33, .5], 1) == ["33%", "50%"]
      and of_many([.95, .5], 1) == ["95%", "50%"] and of_many([1 / 3, 1e-4], 1) == ["33.33%", "0.01%"]
      and of_many([1e-12, .5], 1) == ["1e-10%", "5e+01%"])
check("row 96: from 100 on, more digits", of_many([1 / 3, .5], 7) == ["33.33333%", "50.00000%"]
      and of_many([.0951, .5], 3) == ["9.51%", "50.00%"])



# No input may end in a Python exception: every odd value for every argument, alone and in pairs

class Function:
    """Neither a vector nor a list."""


ODD = [NULL, Function(), RList([]), RList([dbl([1.]), NULL]), RList([chr_(["a"])], {"class": chr_(["foo"])}),
       *(dbl(v) for v in ([], [NA], [NAN], [INF], [-INF], [1e308], [1.7e308], [-1e308], [1e15], [-1.], [0.], [-0.],
                          [5e-324], [.5], [1.], [2.], [8.], [1., 2.], [INF, -INF, 1.], [1.7e308, -1.7e308])),
       *(int_(v) for v in ([], [NA], [7], [2**31 - 1])), *(lgl(v) for v in ([], [NA], [True], [False])),
       *(chr_(v) for v in ([], [NA], ["a"], ["TRUE"], ["1", "x"])), RVector("complex", [1j, NA]),
       RVector("complex", [complex(INF, NAN), 1j]), RVector("raw", [1]), dates, sizes,
       factor([1, NA], ["a"], "factor"), RVector("integer", [2], {"class": chr_(["table"]), "dim": int_([1])}),
       RVector("double", [.1, .4], {"dim": int_([1, 2])})]
tried, broken = 0, []


def attempt(function, args):
    global tried
    tried += 1
    try:
        function(Warnings(), None, args)
    except (RError, NotSupported):
        pass
    except Exception as problem:
        broken.append((repr(problem), args))


for function, formals in ((quantile, ["x", "probs", "na.rm", "names", "type", "digits", "fuzz"]),
                          (iqr, ["x", "na.rm", "type"])):
    for i, first in enumerate(formals):
        for a in ODD:
            for t in range(1, 10):
                plain = [("x", dbl([3., 1., 2.])), ("type", int_([t]))]
                attempt(function, [pair for pair in plain if pair[0] != first] + [(first, a)])
            for second in formals[i + 1:]:
                for b in ODD:
                    attempt(function, [("x", dbl([3., 1., 2.]))] * (first != "x") + [(first, a), (second, b)])
for f in (1e-300, 1e-15, .3, 1.5, 1e15, 1e300, 1e308, 1.7e308):  # huge fuzz with every type and size
    for t in range(1, 10):
        for n in (0, 1, 2, 50):
            attempt(quantile, [("x", dbl(ramp(n))), ("probs", dbl([0., 1e-300, .3, 1.])),
                               ("type", int_([t])), ("fuzz", dbl([f]))])
for problem in broken[:3]:
    print(problem)
check(f"no Python exception in {tried} odd calls", not broken)

# Type 3 just below an even rank (row 158)
sums = lambda n: [k + .5 ** k for k in range(1, n + 1)]
check("row 158: refused, and only there", fails(NotSupported, lambda: quantile_values(sums(175), [.7], 3))
      and refused(seq(1, 50), dbl([.29]), type=3)
      and quantile_values(ramp(50), [.3], 3) == [15.] and quantile_values(sums(275), [.01090909090909091], 2) == [4.0625])

# options(scipen =) and the names (row 157)

def penalized(scipen, probs, **more):
    sess = Warnings()
    sess.options["scipen"] = scipen
    try:
        result = quantile(sess, None, [("x", seq(1, 3)), ("probs", dbl(probs))] + arguments(more))
    except NotSupported:
        return "refused"
    return names(result) if "names" in (result.attrs or {}) else "no names"


tiny = [k * 1e-9 for k in range(120)]
check("row 157: above 0, names without an exponent stand", penalized(999, [0., .5, 1 / 3]) == penalized(0, [0., .5, 1 / 3])
      == ["0%", "50%", "33.33333%"] and penalized(999, [k / 100 for k in range(101)]) == penalized(0, [k / 100 for k in range(101)]))
check("row 157: above 0, names with an exponent are refused", any("e" in name for name in penalized(0, tiny)) and penalized(1, tiny) == "refused")
check("row 157: below 0, refused", penalized(-1, [.5]) == "refused")
check("row 157: without names scipen plays no part", penalized(-5, [.5], names=False) == "no names" and penalized(-5, [NA]) == [""])

others = results[in_cases:]
print(f"CASES.md: {passed_cases} of {in_cases} checked cases pass (30 recorded; "
      "22 holds no quartile, 30 needs the mtcars data)")
print(f"Our own checks: {sum(ok for _, ok in others)} of {len(others)} pass")
