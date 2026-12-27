"""Runs the recorded cases of quantile-cases.md (trailing blanks removed), the help pages' examples and our own choices
(run by test/rill-stats.test.ts)."""

import cmath
import datetime
import math
import random
import sys
import re
from decimal import Decimal
from fractions import Fraction
from pathlib import Path

import rill_stub as rill
from _rill.quantiles import quantile_type, quantile_values
from rill_stub import BUILTINS, NULL, NotSupported, RError, RList, RVector, chr_, dbl, int_, lgl

NAN, INF, NA = math.nan, math.inf, None
ALL = "--all" in sys.argv  # every size in the two longest loops (half a minute on the host, several in the engine)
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
        return v if isinstance(v, RVector) or v is NULL else lgl([v]) if isinstance(v, bool) \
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
    "infinite fuzz": lambda: q(seq(1, 3), fuzz=INF),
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


# "Repairs for the pull request", point 1, written from its text in fractions and
# apart from quantile.py. The answer is a float or REFUSED.

REFUSED_HERE = "refused"
EPS = Fraction(1, 2 ** 52)
A = [0, 0, Fraction(-1, 2), 0, Fraction(1, 2), 0, 1, Fraction(1, 3), Fraction(3, 8)]
B = [0, 0, 0, 0, 0, 1, -1, Fraction(1, 3), Fraction(1, 4)]


def by_the_text(x, p, type, round_21=False):
    """x sorted floats, infinite ones allowed. With round_21 the text before the "third
    repair": types 4, 5, 6, 8, 9 whole up to 2 e k above k, too."""
    n = len(x)
    t = A[type - 1] + (n + B[type - 1]) * Fraction(p)
    r = Fraction(float(t))
    k = math.floor(r + Fraction(1, 2))
    d = abs(t - k)
    at = lambda i: x[min(max(i, 1), n) - 1]

    def mean(i, w):
        """(1 - w) x[i] + w x[i + 1] with 0 < w < 1: a Fraction or an odd float."""
        u, v = at(i), at(i + 1)
        if u == v:
            return u if math.isinf(u) else Fraction(u)
        if math.isinf(u) or math.isinf(v):
            return u + v  # the infinite one, or NaN for opposite ones
        return (1 - w) * Fraction(u) + w * Fraction(v)

    def whole():
        return mean(k, Fraction(1, 2)) if type == 2 else at(k + k % 2) if type == 3 else at(k)

    def not_whole():
        j = math.floor(r)
        return at(j + 1) if type <= 3 else mean(j, t - j)

    if r == k:
        return float(whole())
    if k < 1 or d > (2 if type == 7 else 6) * EPS * k:  # type 7: "After round 19", point 1
        return float(not_whole())
    if type == 3 and k % 2 == 0:  # "After round 18": from above and from below
        return float(at(k)) if at(k) == at(k + 1) else REFUSED_HERE
    if r > k and type <= 3:
        return float(not_whole())
    if type != 7 and d <= 2 * EPS * k and (r < k or round_21):  # "After round 21", point 1
        return float(whole())
    one, two = whole(), not_whole()
    if float(one) == float(two):
        return float(two)
    if type >= 4 and math.isfinite(one) and math.isfinite(two):
        one, two = Fraction(one), Fraction(two)
        if 0 in (one, two) or abs(one - two) <= Fraction(1, 2 ** 40) * min(abs(one), abs(two)):
            return float(two)
    return REFUSED_HERE


def ours(x, p, type):
    try:
        return quantile_values(x, [p], type)[0]
    except NotSupported:
        return REFUSED_HERE


def same(a, b):
    return a == b or a != a and b != b


def beside(p, steps):
    """The double `steps` doubles above p, below it if negative."""
    for _ in range(abs(steps)):
        p = math.nextafter(p, math.inf if steps > 0 else -math.inf)
    return p


random.seed(17)
wrong, near, no_answer = [], 0, 0
for trial in range(20000):
    n, type = random.randint(1, 300), random.randint(1, 9)
    x = [float(k * k) for k in range(1, n + 1)]
    p = random.choice([random.random(), random.randint(0, 100) / 100, random.randint(0, 20) * .05,
                       random.randint(0, n) / n, 1 - random.randint(0, 20) / 20])
    p = min(max(beside(p, random.randint(-9, 9)), 0.), 1.)
    t = A[type - 1] + (n + B[type - 1]) * Fraction(p)
    near += 0 < abs(t - round(t)) < 1e-12
    got = ours(x, p, type)
    no_answer += got is REFUSED_HERE
    if not same(got, by_the_text(x, p, type)):
        wrong.append((n, type, p))
print(wrong[:3] or "", end="\n" if wrong else "")
check(f"point 1: 20000 random calls, {near} close to a whole position, {no_answer} refused",
      not wrong and near > 2000 and no_answer > 100)


# Point 6: the borders, for every type, small and large n, first to last rank

def border_samples(n, k):
    """Sorted samples in which the ranks beside k differ much, not at all, or a little."""
    count = range(1, n + 1)
    yield "huge after k", [float(i) if i <= k else 1e300 for i in count]
    yield "infinite after k", [float(i) if i <= k else INF for i in count]
    yield "minus infinite before k", [float(i) if i >= k else -INF for i in count]
    yield "k between two infinities", [-INF if i < k else INF if i > k else 5. for i in count]
    yield "opposite infinities", [-INF if i <= k else INF for i in count]
    yield "equal", [3.5] * n
    yield "around zero", [float(i - k) for i in count]
    yield "neighbours", [1 + i * 2. ** -52 for i in count]
    yield "gaps of 2^-20", [1 + i * 2. ** -20 for i in count]


STEPS = [0] + [sign * s for s in (1, 2, 3, 4, 5, 8, 40) for sign in (-1, 1)]
wrong, tried_here, kinds = [], 0, {}
for type in range(1, 10):
    for n in (1, 2, 3, 10, 11, 999, 1000):
        for k in sorted({1, 2, 5, 6, n - 1, n, n + 1} & set(range(1, n + 2))):
            if n + B[type - 1] == 0:
                continue  # type 7 with one observation: no p to look for
            p0 = float((k - A[type - 1]) / Fraction(n + B[type - 1]))
            for label, x in border_samples(n, k):
                for step in STEPS:
                    p = beside(p0, step)
                    if not 0 <= p <= 1:
                        continue
                    tried_here += 1
                    want, got = by_the_text(x, p, type), ours(x, p, type)
                    kinds[type, want is REFUSED_HERE] = kinds.get((type, want is REFUSED_HERE), 0) + 1
                    if not same(want, got):
                        wrong.append((type, n, k, label, step, want, got))
print(wrong[:3] or "", end="\n" if wrong else "")
check(f"point 6: {tried_here} calls at the borders, {sum(v for (_, no), v in kinds.items() if no)} refused",
      not wrong and {t for t, no in kinds if no} == {2, 3, 4, 5, 6, 7, 8, 9})

# The same as plain numbers. With n = 10 and p = 0.5 - m 2^-54 the position n p is
# 5 - 10 m 2^-54; the limits 2 e k and 6 e k are 40 and 120 of 2^-54, so below 5
# (m negative) m up to 4 is whole and m up to 12 open. Above 5 types 4, 5, 6, 8 and 9
# are open up to m = 12 (row 173). The doubles above 0.5 are the even m.
ten_values = [1., 2., 3., 4., 5., 60., 70., 80., 90., 100.]
half_plus = lambda m: .5 + m * 2. ** -54
far_up, minus_far = [1., 2., 3., 4., 5.] + [INF] * 4, [-INF] * 4 + [5.] * 5  # both 5 at rank 5
around_0 = [-4., -3., -2., -1., 0., 1., 2., 3., 4.]
PLAIN = [  # x, p, type, answer
    # Type 1: x[5] up to the whole position, x[6] above it
    (ten_values, half_plus(0), 1, 5.), (ten_values, half_plus(-1), 1, 5.), (ten_values, half_plus(-8), 1, 5.),
    (ten_values, half_plus(-40), 1, 5.), (ten_values, half_plus(2), 1, 60.), (ten_values, half_plus(40), 1, 60.),
    # Type 2: the mean of 5 and 60 while the position is whole
    (ten_values, half_plus(0), 2, 32.5), (ten_values, half_plus(-1), 2, 32.5), (ten_values, half_plus(-4), 2, 32.5),
    (ten_values, half_plus(-5), 2, REFUSED_HERE), (ten_values, half_plus(-12), 2, REFUSED_HERE),
    (ten_values, half_plus(-13), 2, 5.), (ten_values, half_plus(2), 2, 60.), (ten_values, half_plus(8), 2, 60.),
    # Type 4: x[5] while whole; above that 5 + 55 * 10 m 2^-54, and x[4] = 4 far away below.
    # m = 2: 1100 of 2^-54 are 68.75 of 2^-50; m = 4: 137.5, a tie that goes to the even 138
    (ten_values, half_plus(0), 4, 5.), (ten_values, half_plus(2), 4, 5 + 69 * 2. ** -50),
    (ten_values, half_plus(4), 4, 5 + 138 * 2. ** -50), (ten_values, half_plus(-4), 4, 5.),
    # open, and the two answers differ by 550 * 6 * 2^-54, far less than 5 * 2^-40: the interpolation
    (ten_values, half_plus(6), 4, 5 + 3300 * 2. ** -54), (ten_values, half_plus(14), 4, 5 + 7700 * 2. ** -54),
    # with Inf or a huge value after x[5] the open positions are refused
    ([1., 2., 3., 4., 5.] + [INF] * 5, half_plus(2), 4, REFUSED_HERE), ([1., 2., 3., 4., 5.] + [INF] * 5, half_plus(4), 4, REFUSED_HERE),
    ([1., 2., 3., 4., 5.] + [INF] * 5, half_plus(0), 4, 5.), ([1., 2., 3., 4., 5.] + [INF] * 5, half_plus(6), 4, REFUSED_HERE),
    ([1., 2., 3., 4., 5.] + [INF] * 5, half_plus(12), 4, REFUSED_HERE), ([1., 2., 3., 4., 5.] + [INF] * 5, half_plus(14), 4, INF),
    ([1., 2., 3., 4., 5.] + [2. ** 54] * 5, half_plus(4), 4, REFUSED_HERE),
    ([1., 2., 3., 4., 5.] + [2. ** 54] * 5, half_plus(12), 4, REFUSED_HERE),
    ([-INF] * 4 + [5.] * 6, half_plus(-4), 4, 5.), ([-INF] * 4 + [5.] * 6, half_plus(-8), 4, REFUSED_HERE),
    ([-INF] * 4 + [5.] * 6, half_plus(-13), 4, -INF),
    ([-INF] * 5 + [INF] * 5, half_plus(4), 4, REFUSED_HERE), ([-INF] * 5 + [INF] * 5, half_plus(8), 4, REFUSED_HERE),
    # Equal observations: no refusal
    ([7.] * 10, half_plus(-8), 2, 7.), ([7.] * 10, half_plus(8), 4, 7.), ([7.] * 10, half_plus(8), 3, 7.),
    ([1.] * 5 + [INF] * 5, half_plus(-8), 1, 1.), ([-INF] * 10, half_plus(-8), 2, -INF),
    # Type 3, position n p - 1/2, n = 9: 4 at p = 1/2 (even), 3 at 7/18, 5 at 11/18 (odd)
    (ramp(9), .5, 3, 4.), (ramp(9), half_plus(-1), 3, REFUSED_HERE), (ramp(9), half_plus(-10), 3, REFUSED_HERE),
    (ramp(9), half_plus(-11), 3, 4.), (ramp(9), half_plus(-40), 3, 4.),
    (ramp(9), half_plus(2), 3, REFUSED_HERE), (ramp(9), half_plus(10), 3, REFUSED_HERE), (ramp(9), half_plus(12), 3, 5.),
    # Type 3, n = 11: 5 at p = 1/2 (odd): whole gives x[6], just below too, further below x[5]
    (ramp(11), .5, 3, 6.), (ramp(11), half_plus(-3), 3, 6.), (ramp(11), half_plus(-4), 3, REFUSED_HERE),
    (ramp(11), half_plus(-10), 3, REFUSED_HERE), (ramp(11), half_plus(-11), 3, 5.), (ramp(11), half_plus(2), 3, 6.),
    # Type 6, position 10 p with n = 9, and type 5, position 9 p + 1/2 with n = 9
    ([1., 2., 3., 4., 5.] + [INF] * 4, half_plus(4), 6, REFUSED_HERE), ([1., 2., 3., 4., 5.] + [INF] * 4, half_plus(6), 6, REFUSED_HERE),
    ([1., 2., 3., 4., 5.] + [INF] * 4, half_plus(14), 6, INF), ([1., 2., 3., 4., 5.] + [INF] * 4, half_plus(4), 5, REFUSED_HERE),
    ([1., 2., 3., 4., 5.] + [INF] * 4, half_plus(8), 5, REFUSED_HERE), ([1., 2., 3., 4., 5.] + [INF] * 4, half_plus(14), 5, INF),
    # Type 7, position 8 p + 1 with n = 9: 5 + 8 m 2^-54, open up to 40 of 2^-54, so m up to 5.
    # Doubles near 5 are 2^-50 apart, so m = -1 is a tie that is rounded to the even 5: whole
    (minus_far, half_plus(-1), 7, 5.), (minus_far, half_plus(-2), 7, REFUSED_HERE),
    (minus_far, half_plus(-5), 7, REFUSED_HERE), (minus_far, half_plus(-6), 7, -INF),
    (far_up, half_plus(0), 7, 5.), (far_up, half_plus(2), 7, REFUSED_HERE), (far_up, half_plus(4), 7, REFUSED_HERE),
    (far_up, half_plus(6), 7, INF),
    # 5 + 55 * 32 * 2^-54 agrees with 5; 5 + (2^54 - 5) * 48 * 2^-54 is 53 less 1.9 steps of 2^-47
    ([1., 2., 3., 4., 5.] + [60.] * 4, half_plus(4), 7, 5 + 110 * 2. ** -50),
    ([1., 2., 3., 4., 5.] + [2. ** 54] * 4, half_plus(4), 7, REFUSED_HERE),
    ([1., 2., 3., 4., 5.] + [2. ** 54] * 4, half_plus(6), 7, 53 - 2. ** -46),
    # Row 172: with x[5] = 0 the interpolation is given, 8 m of 2^-54 times the neighbour
    (around_0, half_plus(2), 7, 16 * 2. ** -54), (around_0, half_plus(4), 7, 32 * 2. ** -54),
    (around_0, half_plus(-2), 7, -16 * 2. ** -54), (around_0, half_plus(6), 7, 48 * 2. ** -54),
    ([0.] * 5 + [1e18] * 4, half_plus(2), 7, 1e18 * 2. ** -50),
    ([-1e18] * 4 + [0.] * 5, half_plus(-2), 7, -1e18 * 2. ** -50),
    # a 0 at rank 6, or at rank 4 for a position below 5: x[5] has a size, and 2^-50 of it agrees
    ([-1.] * 5 + [0.] * 4, half_plus(2), 7, -1 + 2. ** -50), ([0.] * 4 + [1.] * 5, half_plus(-2), 7, 1 - 2. ** -50),
    # 0 beside Inf
    ([0.] * 5 + [INF] * 4, half_plus(2), 7, REFUSED_HERE), ([-INF] * 4 + [0.] * 5, half_plus(-2), 7, REFUSED_HERE),
    # the other types where they are open; type 4 has n = 10, so 10 m of 2^-54
    (around_0 + [5.], half_plus(4), 4, 40 * 2. ** -54), (around_0 + [5.], half_plus(-4), 4, 0.),
    ([0.] * 5 + [INF] * 4, half_plus(2), 6, REFUSED_HERE), (around_0 + [5.], half_plus(6), 4, 60 * 2. ** -54),
    (around_0 + [5.], half_plus(-6), 4, -60 * 2. ** -54), (around_0, half_plus(6), 5, 54 * 2. ** -54),
    (around_0, half_plus(6), 6, 60 * 2. ** -54), (around_0, half_plus(6), 8, 56 * 2. ** -54),
    (around_0, half_plus(6), 9, 111 * 2. ** -55), (around_0, half_plus(-6), 9, -111 * 2. ** -55),
    ([0.] * 5 + [INF] * 4, half_plus(6), 6, REFUSED_HERE), ([0.] * 5 + [INF] * 4, half_plus(6), 9, REFUSED_HERE),
    # types 2 and 3 pick or take the mean: refused as before, -1 or 0 for type 3
    (around_0 + [5.], half_plus(-5), 2, REFUSED_HERE), (around_0, half_plus(2), 3, REFUSED_HERE),
    ([-4.] + [0.] * 8, half_plus(2), 7, 0.), ([-INF] * 9, half_plus(-2), 7, -INF),
    # Type 8 with n = 9: 1/3 + 28/3 p is 5 at 1/2, then 28/3 m of 2^-54. Below 5 whole up
    # to 40 of 2^-54 (m = 4: 37.3), open up to 120 (m = 5: 46.7, m = 12: 112), beyond at
    # m = 13 (121.3); above 5 open up to m = 12
    (far_up, half_plus(0), 8, 5.), (far_up, half_plus(2), 8, REFUSED_HERE),
    (far_up, half_plus(4), 8, REFUSED_HERE), (far_up, half_plus(6), 8, REFUSED_HERE),
    (far_up, half_plus(12), 8, REFUSED_HERE), (far_up, half_plus(14), 8, INF),
    (minus_far, half_plus(-4), 8, 5.), (minus_far, half_plus(-5), 8, REFUSED_HERE),
    (minus_far, half_plus(-12), 8, REFUSED_HERE), (minus_far, half_plus(-13), 8, -INF),
    # 55 * 28/3 * 14 = 7186.7 of 2^-54 are 449.2 of 2^-50
    ([1., 2., 3., 4., 5.] + [60.] * 4, half_plus(14), 8, 5 + 449 * 2. ** -50),
    # Type 9 with n = 9: 3/8 + 37/4 p is 5 at 1/2, then 37/4 m: 37, 46.25, 111, 120.25
    (far_up, half_plus(0), 9, 5.), (far_up, half_plus(2), 9, REFUSED_HERE),
    (far_up, half_plus(4), 9, REFUSED_HERE), (far_up, half_plus(6), 9, REFUSED_HERE),
    (far_up, half_plus(12), 9, REFUSED_HERE), (far_up, half_plus(14), 9, INF),
    (minus_far, half_plus(-4), 9, 5.), (minus_far, half_plus(-5), 9, REFUSED_HERE),
    (minus_far, half_plus(-12), 9, REFUSED_HERE), (minus_far, half_plus(-13), 9, -INF),
    # 55 * 37/4 * 14 = 7122.5 of 2^-54 are 445.2 of 2^-50
    ([1., 2., 3., 4., 5.] + [60.] * 4, half_plus(14), 9, 5 + 445 * 2. ** -50),
]
bad = [(p, t, want, ours(x, p, t), by_the_text(sorted(x), p, t)) for x, p, t, want in PLAIN
       if not same(want, ours(x, p, t)) or not same(want, by_the_text(sorted(x), p, t))]
print(*bad, sep="\n", end="\n" if bad else "")
check(f"point 6: {len(PLAIN)} answers as plain numbers", not bad and len(PLAIN) >= 30)

ten = dbl(ramp(10))
check("point 1: the examples of the text", ours([1., 2., 3., INF], .75, 4) == 3.
      and refused(ten, dbl([.5 - 2 ** -51]), type=2)
      and q(ten, dbl([k * .1 for k in range(11)]), type=1, names=False).data
      == [1., 1., 2., 4., 4., 5., 7., 8., 8., 9., 10.])

# "After round 21", point 1: types 4, 5, 6, 8, 9 just above a whole position (row 173)
up_to = lambda k, many, rest=INF: [float(i) for i in range(1, k + 1)] + [rest] * many
TENTHS, TWENTIETHS, HUNDREDTHS = ([i * .1 for i in range(11)], [i * .05 for i in range(21)],
                                  [i / 100 for i in range(1, 100)])  # as R's seq() and (1:99) / 100
OPEN_NOW = [  # the programs of the text; round 21 gave the last whole number in each
    (up_to(7, 3), TENTHS, 4), (up_to(7, 3, 1e18), TENTHS, 4), (up_to(7, 18), [.28], 4),
    (up_to(7, 17), [.28], 6), (up_to(28, 22), [.55], 5),
    (up_to(26, 5), [.01 * 82], 9), (up_to(3, 1), [.75 + 2 ** -53], 4), (up_to(3, 1, 1e18), [.75 + 2 ** -53], 4)]
check(f"row 173: {len(OPEN_NOW)} programs of the text are refused", all(
    refused(dbl(x), dbl(ps), type=t) for x, ps, t in OPEN_NOW))
# The text lists one more, type 8 with 83 values at 0.08. There t is above 7 by 0.625 of 2^-52 and
# the doubles above 7 are 4 of 2^-52 apart, so r = 7 = k, and that is whole by the same text (row 157).
eighth = Fraction(1, 3) + (83 + Fraction(1, 3)) * Fraction(.08)
check("NOT as the text's list has it: type 8, 83 values, 0.08 is 7, since r = k (QUESTIONS.md 11)",
      (eighth - 7) / EPS == Fraction(5, 8) and float(eighth) == 7. and ours(up_to(7, 76), .08, 8) == 7.)
check("row 173: only the one probability is, and with 0.7 typed as such it isn't",
      all(v is w or math.isclose(v, w, rel_tol=1e-15) for v, w in zip(
          [ours(up_to(7, 3), p, 4) for p in TENTHS], [1., 1., 2., 3., 4., 5., 6., REFUSED_HERE, INF, INF, INF]))
      and q(dbl(up_to(7, 3)), dbl([.7]), type=4).data == [7.])
check("row 173: the same positions in ordinary data", all(
    math.isclose(ours(ramp(n), p, t), k, rel_tol=2. ** -40) and ours(ramp(n), p, t) != REFUSED_HERE
    for n, p, t, k in ((10, 7 * .1, 4, 7), (25, .28, 4, 7), (24, .28, 6, 7), (50, .55, 5, 28), (83, .08, 8, 7),
                       (31, .01 * 82, 9, 26), (4, .75 + 2 ** -53, 4, 3))))
rng, wrong, met = random.Random(22), [], {t: 0 for t in (4, 5, 6, 8, 9)}
ORDINARY = [lambda n: ramp(n), lambda n: [round(rng.uniform(1, 60), 1) for _ in range(n)],
            lambda n: [rng.gauss(50, 10) for _ in range(n)], lambda n: [float(i - n // 2) for i in range(n)],
            lambda n: [float(max(0, rng.randint(-3, 6))) for _ in range(n)],
            lambda n: [float(rng.random() < .4) for _ in range(n)]]
for n in [4, 10, 24, 25, 31, 50, 83] + list(range(15, 201, 15)) + [81, 133, 181]:
    for make in ORDINARY:
        x = sorted(make(n))
        for t in met:
            for p in {min(p, 1.) for ps in (TENTHS, TWENTIETHS, HUNDREDTHS) for p in ps}:
                at = A[t - 1] + (n + B[t - 1]) * Fraction(p)
                k, got, was = round(at), ours(x, p, t), by_the_text(x, p, t, round_21=True)
                if got == was and got is not REFUSED_HERE:
                    continue
                met[t] += 1
                above = at > k and 1 <= k < n and at - k <= 2 * EPS * k
                near = above and got is not REFUSED_HERE and (
                    abs(got) <= 6 * EPS * k * abs(x[k]) if was == 0 else math.isclose(got, was, rel_tol=2. ** -40))
                if not near:
                    wrong.append((n, t, p, was, got))
print(wrong[:3] or "", end="\n" if wrong else "")
check(f"row 173: ordinary data, none refused; {met} values changed, by rounding only", not wrong and all(met.values()))
wrong = 0
for trial in range(6000):  # the same data a few doubles below k: the results of round 21, bit for bit
    n, t = rng.randint(2, 200), rng.choice([4, 5, 6, 8, 9])
    x, k = sorted(rng.choice(ORDINARY)(n)), rng.randint(1, n)
    p = beside(float((k - A[t - 1]) / Fraction(n + B[t - 1])), -rng.randint(0, 12))
    if 0 <= p <= 1 and float(A[t - 1] + (n + B[t - 1]) * Fraction(p)) <= k:
        wrong += not same(ours(x, p, t), by_the_text(x, p, t, round_21=True))
check("row 173: just below a whole position as before, bit for bit", not wrong)

# "After round 18": type 3 at an even k reached only by rounding, from both sides (row 167)
near_powers = [k + .5 ** k for k in range(1, 176)]
check("row 167: the programs of the text are refused", refused(int_(list(range(1, 51))), dbl([.29]), type=3)
      and refused(int_(list(range(1, 26))), dbl([.58]), type=3)
      and refused(dbl(near_powers), dbl([.7]), type=3, names=False)
      and all(ours(x, p, 3) is REFUSED_HERE for x, p in (
          (ramp(50), .29), (ramp(25), .58), (near_powers, .7))))
pairs = [float(k) for k in range(1, 26) for _ in range(2)]  # x[14] = 7, x[15] = 8
shifted = [0.] + pairs[:49]  # x[14] = x[15] = 7
check("row 168: equal neighbours have an answer", ours(shifted, .29, 3) == 7. and ours(pairs, .29, 3) is REFUSED_HERE
      and q(dbl(shifted), dbl([.29]), type=3).data == [7.] and refused(dbl(pairs), dbl([.29]), type=3)
      and ours([2.] * 14 + [9.] * 11, .58, 3) is REFUSED_HERE and ours([2.] * 13 + [9.] * 12, .58, 3) == 9.)
# With n = 2k + 1 and p = 1/2 - s 2^-54 the position lies n s 2^-54 below k, and 6 e k is
# 24 k of 2^-54, so s up to 9 (n = 5) or 11 is refused. Above 1/2 the doubles are 2^-53 apart.
wrong = [(n, side, s) for n, k in ((5, 2), (9, 4), (13, 6), (17, 8), (101, 50), (1001, 500))
         for side, answers in ((-1, {0: k, 1: None, 2: None, 3: None, 8: None, 40: k}),
                               (1, {1: None, 2: None, 3: None, 8: k + 1, 40: k + 1}))
         for s, want in answers.items()
         if ours(ramp(n), beside(.5, side * s), 3) != (REFUSED_HERE if want is None else want)
         or ours([1.] * (k - 1) + [6.] * (n - k + 1), beside(.5, side * s), 3) != 6.]
print(wrong or "", end="\n" if wrong else "")
check("row 167: doubles beside an even k, several n", not wrong)
check("row 167: an odd k is as before", quantile_values(ramp(45), [.7], 3) == [32.]
      and [ours(ramp(11), beside(.5, -s), 3) for s in (0, 1, 2, 3, 8, 40)] == [6., 6., 6., 6., REFUSED_HERE, 5.])

# Every recorded answer near a whole position: given, or refused and listed here, never another
# value. S14 and S15 are in SETTLE-ANSWERS.md, J1 to J3 in "Answers from the first join".
hundred = [.07, .14, .28, .29, .55, .56, .57, .58]
by_tenths, by_twentieths = [k * .1 for k in range(11)], [.05 * k for k in range(21)]
powers = lambda n: [k + .5 ** k for k in range(1, n + 1)]
RECORDED = {  # name: (x, probs, type, R's answers, places refused here)
    "S14.1a": (ramp(10), by_tenths, 1, [1, 1, 2, 4, 4, 5, 7, 8, 8, 9, 10], []),
    "S14.1b": (ramp(10), by_tenths, 2, [1, 1.5, 2.5, 4, 4.5, 5.5, 7, 8, 8.5, 9.5, 10], []),
    "S14.1c": (ramp(10), by_tenths, 3, ramp(10)[:1] + ramp(10), []),
    "S14.2a": (ramp(100), hundred, 1, [8, 15, 29, 29, 56, 57, 57, 58], []),
    "S14.2b": (ramp(100), hundred, 2, [8, 15, 29, 29.5, 56, 57, 57.5, 58.5], []),
    "S14.2c": (ramp(100), hundred, 3, [7, 14, 28, 29, 55, 56, 57, 58], []),
    "S14.3": (ramp(20), by_twentieths, 1,
              [1, 1, 2, 4, 4, 5, 7, 8, 8, 9, 10, 11, 13, 13, 15, 15, 16, 17, 18, 19, 20], []),
    "S14.4": (ramp(15), by_tenths, 3, [1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15], [3, 7]),
    "S14.5": (ramp(45), [.7], 3, [32], []),
    "S14.6": (ramp(50), [1 - .93], 3, [4], [0]),
    "S14.7": (ramp(125), [.036], 3, [4], [0]),
    "J1": (powers(275), [0.01090909090909091], 2, [4.0625], []),
    "J2": (near_powers, [.7], 3, [123], [0]),
    "J3a": (powers(104), [0.57692307692307687], 4, [60], []),
    "J3b": (powers(164), [0.042682926829268296], 4, [7.0078125], []),
}
RECORDED.update({f"S15 {n} {k}": (ramp(n), [.3 - k * 2 ** -54, .3 + k * 2 ** -54], 1, [n * .3, n * .3 + 1], [])
                 for n in (10, 100, 1000) for k in (1, 2, 3, 4, 5, 8, 16)})
wrong = []
for name, (x, ps, t, theirs, no) in RECORDED.items():
    for i, (p, want) in enumerate(zip(ps, theirs)):
        got = ours(x, p, t)
        if (got is REFUSED_HERE) != (i in no) or got is not REFUSED_HERE and not math.isclose(got, want, rel_tol=1e-14):
            wrong.append((name, p, want, got))
print(*wrong, sep="\n", end="\n" if wrong else "")
check("recorded answers near a whole position: given or refused, never another value", not wrong)
check("point 1: above a whole position types 1 and 2 move on, just below they don't",
      quantile_values(ramp(100), [.55, .57], 1) == [56., 57.]
      and quantile_values(ramp(100), [.55, .57], 2) == [56., 57.5])
check("rows 158 and 167: type 3 at an even k from both sides, by its kinds", all(
    refused(x, dbl([half_plus(m)]), type=3) for m in (2, -2) for x in (
        dbl(ramp(9)), chr_(list("abcdefghi")), classed("double", ramp(9), "Date"),
        factor(list(range(1, 10)), list("abcdefghi"), "ordered", "factor"),
        RVector("complex", [complex(1, i) for i in range(9)])))
      and all(q(chr_(["a"] * 9), dbl([half_plus(m)]), type=3).data == ["a"]
              and q(RVector("complex", [1j] * 9), dbl([half_plus(m)]), type=3).data == [1j] for m in (2, -2)))
check("row 161: complex numbers part by part", refused(
    RVector("complex", [complex(1, i) for i in range(10)]), dbl([half_plus(-8)]), type=2)
      and q(RVector("complex", [complex(1, 2)] * 10), dbl([half_plus(-8)]), type=2).data == [1 + 2j])
check("row 162: quartiles are never refused, one rule for all three", all(
    q(dbl(ramp(n)), dbl([.25, .75]), type=t, names=False).data == quantile_values(ramp(n), [.25, .75], t)
    and math.isclose(spread(dbl(ramp(n)), type=t).data[0], quantile_values(ramp(n), [.75], t)[0]
                     - quantile_values(ramp(n), [.25], t)[0], abs_tol=1e-9)
    for t in range(1, 10) for n in range(1, 301)))
check("row 162: the distance from a whole number", all(
    t == round(t) or abs(t - round(t)) >= Fraction(1, 16)
    for k in range(9) for n in range(1, 301) for p in (Fraction(1, 4), Fraction(1, 2), Fraction(3, 4))
    for t in [A[k] + (n + B[k]) * p]))

# "After round 19", point 1: type 7
tenths = [k * .1 for k in range(11)]  # as seq(0, 1, 0.1) gives them
sixteen_up = lambda rest: [float(k) for k in range(1, 17)] + [rest] * 10
logs = [-INF] * 16 + [math.log(k) for k in range(1, 36)]
check("row 169: the examples of the text are refused, 0.6 typed as such is 16", all(
    refused(dbl(sixteen_up(rest)), dbl(tenths)) and ours(sixteen_up(rest), 6 * .1, 7) is REFUSED_HERE
    and q(dbl(sixteen_up(rest)), dbl([.6])).data == [16.] for rest in (INF, 1e18))
      and refused(dbl(logs), dbl([1 - .68])) and q(dbl(logs), dbl([.32])).data == [0.])
check("row 169: ordinary data have an answer, the exact interpolation", all(
    math.isclose(v, 1 + (n - 1) * p, rel_tol=1e-15) for n in range(1, 301)
    for p, v in zip(tenths, quantile_values(ramp(n), tenths, 7)))
      and quantile_values(ramp(11), [6 * .1], 7) == [float(1 + 10 * Fraction(6 * .1))] != [7.])
# "After round 20": an observation of exactly 0 there (row 172)
minus_6_to_4, zeros_ones = [float(k) for k in range(-6, 5)], [0.] * 7 + [1.] * 4
of_type_7 = lambda x, ps=tenths: q(dbl(x), dbl(ps), names=False).data
check("row 172: the two programs of the text", all(
    len(got) == 11 and got[6] == 2. ** -50 and f"{got[6]:.6e}" == "8.881784e-16"
    for got in (of_type_7(minus_6_to_4), q(int_(list(range(-6, 5))), dbl(tenths)).data, of_type_7(zeros_ones)))
      and all(math.isclose(v, k - 6, abs_tol=1e-14) for k, v in enumerate(of_type_7(minus_6_to_4)))
      and of_type_7(zeros_ones)[:6] == [0.] * 6 and of_type_7(zeros_ones)[7:] == [1.] * 4)
check("row 172: the same data in another unit, and times -1 at 1 - p", all(
    of_type_7([v * 2. ** 40 for v in x]) == [v * 2. ** 40 for v in of_type_7(x)]
    and of_type_7([-v for v in x], [1 - 6 * .1]) == [-2. ** -50]
    and len(of_type_7([-v for v in x])) == 11 for x in (minus_6_to_4, zeros_ones)))
check("row 172: a 0 at rank k + 1 in place of k", of_type_7([-1.] * 7 + [0.] * 4, [6 * .1]) == [-1 + 2. ** -50]
      and of_type_7([float(k) for k in range(-7, 4)], [6 * .1]) == [-1 + 2. ** -50])
check("row 172: 0 beside Inf is refused, and so are Inf and 1e18 beside 16",
      refused(dbl([0.] * 7 + [INF] * 4), dbl(tenths)) and refused(dbl(sixteen_up(1e18)), dbl(tenths))
      and refused(dbl([-INF] * 4 + [0.] * 7), dbl([1 - 6 * .1])) and refused(dbl(sixteen_up(INF)), dbl(tenths)))
near_0 = [-2., -1., -.5, -.4, -.3, -.2, 1e-4, 1., 2., 3., 4.]
check("row 169: finite data still refused, a jump that is large against x[k] (QUESTIONS.md 10)",
      refused(dbl(near_0), dbl(tenths)) and refused(int_([1] * 6601 + [2] * 4400), dbl(tenths))
      and len(of_type_7(near_0[:6] + [0.] + near_0[7:])) == 11)
rng, wrong, met = random.Random(21), [], 0
COMPUTED = [tenths, [k * .05 for k in range(21)], [1 - k / 20 for k in range(21)], [k * .01 for k in range(101)]]
for trial in range(4000 if ALL else 800):
    n = rng.choice([11, 21, 26, 51, 101, 151, rng.randint(1, 500)])
    x = rng.choice([lambda: [float(rng.random() < .4) for _ in range(n)],
                    lambda: [float(max(0, rng.randint(-3, 6))) for _ in range(n)]])()
    ordered = sorted(x)
    for p in map(lambda p: min(p, 1.), rng.choice(COMPUTED)):
        # round 19: whole if the nearest double is, else the exact interpolation
        at = 1 + (n - 1) * Fraction(p)
        if float(at).is_integer():
            want = ordered[round(float(at)) - 1]
        else:
            k = math.floor(at)
            want = float((k + 1 - at) * Fraction(ordered[k - 1]) + (at - k) * Fraction(ordered[min(k, n - 1)]))
            met += abs(at - round(at)) < 1e-11 and ordered[round(at) - 1] == 0 != want
        if ours(x, p, 7) != want:
            wrong.append((n, p, want, ours(x, p, 7)))
print(wrong[:3] or "", end="\n" if wrong else "")
check(f"row 172: counts and 0/1 data as in round 19, none refused; {met} beside a 0", not wrong and met > 20)
check("row 169: complex numbers part by part", refused(
    RVector("complex", [complex(16, k) for k in range(1, 17)] + [complex(16, 1e18)] * 10), dbl([6 * .1]))
      and q(RVector("complex", [complex(1, k) for k in range(-6, 5)]), dbl([6 * .1])).data == [complex(1, 2. ** -50)]
      and q(RVector("complex", [complex(k, 0) for k in range(1, 12)]), dbl([6 * .1])).data[0].imag == 0)

# Row 171: quartiles, for all types, n up to 5000, finite and with Inf from a rank beside a
# quartile on. Through quantile_values() (summary(), lm()), and IQR() with the type it hands on.
bad = []
for n in range(1, 5001) if ALL else [*range(1, 121), *range(121, 5000, 131), 4997, 4998, 4999, 5000]:
    first_far = max(1, n * (1 + n % 3) // 4 + n % 2)
    x = [float(k) if k <= first_far else INF for k in range(1, n + 1)]
    for t in range(1, 10):
        got = [ours(x, p, t) for p in (.25, .5, .75)] if n <= 300 else quantile_values(x, [.25, .5, .75], t)
        if not all(same(v, by_the_text(x, p, t)) and v is not REFUSED_HERE for v, p in zip(got, (.25, .5, .75))):
            bad.append((n, t, got))
        if n <= 300 or n % 50 < 4:
            between = spread(dbl(x), type=quantile_type(int_([t]), None)).data[0]
            if not (same(between, got[2] - got[0]) or abs(between - got[2] + got[0]) < 1e-9):
                bad.append((n, t, got, between))
print(bad[:3] or "", end="\n" if bad else "")
check("row 171: quartiles and IQR() are never refused, n up to 5000, with Inf", not bad)
least = {}
for t in range(1, 10):
    away = [abs(at - round(at)) for n in range(1, 5001) for p in (Fraction(1, 4), Fraction(1, 2), Fraction(3, 4))
            for at in [A[t - 1] + (n + B[t - 1]) * p]]
    least[t] = min(d for d in away if d)
check("row 171: the least distance of each type from a whole number",
      least == {**{t: Fraction(1, 4) for t in range(1, 8)}, 8: Fraction(1, 12), 9: Fraction(1, 16)}
      and Fraction(1, 16) > 6 * EPS * 5000)

# "After round 19", points 2 and 3
check("point 2: IQR() where large numbers cancel", f"{spread(dbl([100000000.52010915, 100000000.468034, 100000000.52734509]), type=5).data[0]:.7g}"
      == "0.04448332")
check("point 2: the mean of two zeros has no sign", sign(q(dbl([-0., -0.]), dbl([.5]), names=False).data) == [1])
rounded_apart = quantile_values([1e10 + c for c in (.1, .25, .7, .9, 1.3, 1.77)], [.25, .75], 7)
check("point 3: IQR() rounds once", f"{spread(dbl([1e10 + c for c in (.1, .25, .7, .9, 1.3, 1.77)])).data[0]:.7g}"
      == "0.8374991" and f"{rounded_apart[1] - rounded_apart[0]:.7g}" == "0.8374996")
check("point 3: digits = 2.5", with_digits(2.5, dbl([1 / 3])) == (["33%"], 0))
check("point 3: type 4, open and 2^20 apart", refused(dbl(ramp(5) + [2. ** 20] * 5), dbl([half_plus(6)]), type=4)
      and ours(ramp(5) + [2. ** 20] * 5, half_plus(6), 4) is REFUSED_HERE)
check("point 3: 100 steps below 0", q(seq(1, 3), dbl([-100 * 2. ** -52])).data == [1.])
hundred_ps = dbl([k / 100 for k in range(100)])
check("point 3: 100 probabilities with digits = 23", error(seq(1, 3), hundred_ps, digits=23)
      and len(q(seq(1, 3), hundred_ps, digits=22).data) == 100
      and len(q(seq(1, 3), dbl(hundred_ps.data[1:]), digits=23).data) == 99)

# "After round 21", point 2, and finding 1 of report-21.md (DIFFERENCES.md)
check("point 2: type 8 exactly whole, IQR() near 1e16, na.rm as text", ours(up_to(9, 8), .5, 8) == 9.
      and spread(dbl([1e16, 1e16 + 2, 1e16 + 4])).data == [2.]
      and error(dbl([1., NA, 3.]), **{"na.rm": chr_(["TRUE"])})
      and fails(RError, lambda: spread(dbl([1., NA, 3.]), na_rm=chr_(["TRUE"]))))
check("0 and about 1e-15: the three programs", all(f"{v:.6e}" == "2.220446e-15" for v in (
    ours([0.] * 16 + [1.] * 20 + [2.] * 15, TENTHS[3], 7), ours([float(k) for k in range(-15, 11)], TENTHS[6], 7)))
      and ours([0.] * 11 + [1.] * 10, .5, 8) == 0.)

# "Repairs", point 2
own_fuzz = 4 * 2. ** -52
check("point 2: the type's own fuzz changes nothing", all(
    q(ten, type=t, fuzz=0. if t == 7 else own_fuzz).data == q(ten, type=t).data for t in range(1, 10))
      and q(ten, fuzz=False).data == q(ten, fuzz=0).data == q(ten).data)
check("point 2: any other is refused", refused(dbl(ramp(1000)), dbl([.5]), type=2, fuzz=.002)
      and refused(dbl(ramp(100)), dbl([.55]), fuzz=.02)
      and all(refused(ten, type=t, fuzz=f) for t in range(1, 10) for f in (True, 1e-15, .5, 1e300, 5e-324))
      and refused(ten, fuzz=own_fuzz) and refused(ten, type=1, fuzz=0.))
check("point 2: no usable number is an error", all(error(ten, type=t, fuzz=f) for t in (1, 7) for f in (
    dbl([.1, .1]), dbl([]), dbl([NA]), dbl([NAN]), dbl([INF]), dbl([-1e-300]), lgl([NA]), chr_(["0"]), NULL)))

# "Repairs", points 3 and 5
check("point 3: large numbers that cancel",
      f"{q(dbl([-1e16] + [1e16] * 5), dbl([.1])).data[0]:.7f}" == "0.5551115")
check("point 5: equal keys keep the order of the input",
      q(chr_(["a", "a\x01", "a"]), dbl([.5]), type=1).data == ["a\x01"]
      and q(chr_(["b", "a\x02", "a", "a\x01", "a\x02"]), dbl([0., .3, .5, .7, 1.]), type=1).data
      == ["a\x02", "a", "a\x01", "a\x02", "b"])
check("row 47a: a date and a time difference as probs", all(
    q(dbl([1., 5., 2., 9., 4.]), p).data == [4.] and names(q(dbl([1., 5., 2., 9., 4.]), p)) == ["50%"]
    for p in (classed("double", [.5], "Date"), classed("double", [.5], "difftime", units=chr_(["mins"])))))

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
far = RVector("complex", [complex(1, -INF), complex(2, 3), complex(3, 4), complex(INF, INF)])
check("repairs, point 4: complex, an infinite part is refused where it is used",
      all(refused(far, dbl([p]), type=t) for p in (0., .1, 1.) for t in range(1, 10))
      and q(far, dbl([.5, NA]), type=7).data == [2.5 + 3.5j, NA] and q(far, dbl([.5]), type=1).data == [2 + 3j]
      and refused(RVector("complex", [complex(1, 1), complex(INF, 2)]), dbl([.5])))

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
for f in (0., 4 * 2. ** -52, .3, 1.7e308):
    for t in range(1, 10):
        for n in (0, 1, 2, 50):
            attempt(quantile, [("x", dbl(ramp(n))), ("probs", dbl([0., 1e-300, .3, 1.])),
                               ("type", int_([t])), ("fuzz", dbl([f]))])
for problem in broken[:3]:
    print(problem)
check(f"no Python exception in {tried} odd calls", not broken)

# options(scipen =) and the names (row 176)

def penalized(scipen, probs, **more):
    sess = Warnings()
    sess.options["scipen"] = scipen
    try:
        result = quantile(sess, None, [("x", seq(1, 3)), ("probs", dbl(probs))] + arguments(more))
    except NotSupported:
        return "refused"
    return names(result) if "names" in (result.attrs or {}) else "no names"


tiny = [k * 1e-9 for k in range(120)]
check("row 176: above 0, names without an exponent stand", penalized(999, [0., .5, 1 / 3]) == penalized(0, [0., .5, 1 / 3])
      == ["0%", "50%", "33.33333%"] and penalized(999, [k / 100 for k in range(101)]) == penalized(0, [k / 100 for k in range(101)]))
check("row 176: above 0, names with an exponent are refused", any("e" in name for name in penalized(0, tiny)) and penalized(1, tiny) == "refused")
check("row 176: below 0, refused", penalized(-1, [.5]) == "refused")
check("row 176: without names scipen plays no part", penalized(-5, [.5], names=False) == "no names" and penalized(-5, [NA]) == [""])

others = results[in_cases:]
print(f"CASES.md: {passed_cases} of {in_cases} checked cases pass (30 recorded; "
      "22 holds no quartile, 30 needs the mtcars data)")
print(f"Our own checks: {sum(ok for _, ok in others)} of {len(others)} pass")
