"""Runs the recorded cases of quantile-cases.md (trailing blanks removed), the help pages' examples and our own choices
(run by test/rill-stats.test.ts)."""

import cmath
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


def q(x, probs=None, **more):
    args = [("x", x)] + ([] if probs is None else [("probs", probs)])
    return quantile(None, None, args + arguments(more))


def arguments(more):
    def wrap(v):
        return v if isinstance(v, RVector) else lgl([v]) if isinstance(v, bool) \
            else dbl([v]) if isinstance(v, float) else int_([v])

    return [(k.replace("na_rm", "na.rm"), wrap(v)) for k, v in more.items()]


def spread(x, **more):
    return iqr(None, None, [("x", x)] + arguments(more))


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
check("an integer stays one", q(seq(1, 4), type=1).type == "integer")
check("no names without probabilities", not q(seq(1, 4), dbl([])).attrs)


# After the second reading (CHANGES.md)

def ramp(n):
    return [float(k) for k in range(1, n + 1)]


def refused_at(n, p, type, **more):
    direct = more or fails(NotSupported, lambda: quantile_values(ramp(n), [p], type))
    return direct and fails(NotSupported, lambda: q(dbl(ramp(n)), dbl([p]), type=type, **more))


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


# Answers 1 to 3 of ANSWERS.md are used nowhere in this file.

check("deciles by a product: 3, 6 and 7 times 0.1 are refused", all(
    refused_at(10, k * .1, 1) == (k in (3, 6, 7)) for k in range(11)))
check("deciles typed as k / 10 aren't", quantile_values(
    ramp(10), [k / 10 for k in range(11)], 1) == [1.] + ramp(10))


class Warnings:
    def __init__(self):
        self.heard = []

    def warn(self, message, call):
        self.heard.append(message)


def with_digits(digits, probs=None):
    sess = Warnings()
    args = [("x", seq(1, 3)), ("digits", dbl([digits]))] + ([("probs", probs)] if probs else [])
    return names(quantile(sess, None, args)), len(sess.heard)


FIVE = ["0%", "25%", "50%", "75%", "100%"]
check("answer 5: digits = Inf", with_digits(INF) == (FIVE, 1))
check("digits from 16 to 50 without a warning", with_digits(16.) == with_digits(50.) == (FIVE, 0))
check("digits above 50 warn once", with_digits(51.) == (FIVE, 1))
check("no warning if no percentage is written", with_digits(INF, dbl([NA])) == ([""], 0))


# Just below and just above a jump (rows 59, 60, 63, 71 to 76)

check("above a jump: types 1 to 3 refused", all(
    refused_at(n, p, t) for n, p in ((100, .07), (25, .56), (100, .55)) for t in (1, 2))
      and refused_at(25, .58 + 2**-52, 3))  # k = 14 is even
check("above a jump: type 3 with k odd, where the readings agree",
      quantile_values(ramp(45), [.7 + 2**-52], 3) == [32.])
check("above a jump: fuzz = 0 leaves one reading", q(
    dbl(ramp(100)), dbl([.07]), type=1, fuzz=0.0, names=False).data == [8.])
check("below a jump: types 1 to 3 refused", all(
    refused_at(n, p, t) for n, p in ((100, .29), (100, .57), (100, .58)) for t in (1, 2))
      and refused_at(45, .7, 3) and refused_at(25, 0.58, 3))  # k odd, k even
check("below the last observation nothing is open", all(
    quantile_values(ramp(100), [1 - 2**-53], t) == [100.] for t in (1, 2)))
check("types 4 to 9 below a whole position: the page's formula, rounded once", all(
    quantile_values(ramp(100), [.29], t) == [float(100 * Fraction(.29) + m(Fraction(.29)))]
    for t, m in ((4, lambda p: 0), (6, lambda p: p), (9, lambda p: p / 4 + Fraction(3, 8)))))


def beside_infinity(low, high, type):
    """Position just below 29 of 100, with `low` values -Inf and `high` values Inf."""
    return [-INF] * low + ramp(100 - low - high) + [INF] * high, [.29], type


check("just below a whole position beside Inf: refused", all(
    fails(NotSupported, lambda: quantile_values(*beside_infinity(*ends, 4)))
    for ends in ((28, 0), (29, 0), (0, 72), (0, 71))))
check("one observation further, or only Inf, it isn't", all(
    math.isfinite(quantile_values(*beside_infinity(*ends, 4))[0]) for ends in ((27, 0), (0, 70)))
      and quantile_values(*beside_infinity(30, 0, 4)) == [-INF])
check("fuzz = 0 lifts nothing", q(dbl(ramp(100)), dbl([.29]), type=1, fuzz=0.0,
                                  names=False).data == [29.])
check("just below a whole number", refused_at(100, .29, 1))
check("a given fuzz just below an observation is refused, types 4 to 9", all(
    refused_at(5, p, t, fuzz=.01) for p, t in
    ((.399, 4), (.299, 5), (.333, 6), (.2499, 7), (.3124, 8), (.309, 9))))
check("and at the last observation, where the readings differ too",
      refused_at(5, .999, 4, fuzz=.01))
check("a fuzz with fuzz * n of 1/2 or more is refused for every probability", all(
    refused_at(100, p, t, fuzz=f) for p in (.609, .5, .605) for t in (1, 3, 5, 7)
    for f in (.005, .01, .4)))
check("a fuzz with fuzz * n below 1/2 isn't", q(
    dbl(ramp(100)), dbl([.605]), type=1, fuzz=.0049, names=False).data == [61.])
check("type 3 where n p is a half", quantile_values(ramp(125), [.036], 3) == [4.]
      and quantile_values(ramp(10), [1 - .55], 3) == [4.]
      and quantile_values(ramp(450), [.57], 3) == [256.]
      and quantile_values(ramp(625), [.82], 3) == [512.])
message = ""
try:
    quantile_values(ramp(100), [.5, .29], 2)
except NotSupported as problem:
    message = str(problem)
check("the refusal names type and probability", "type 2" in message and "0.29" in message)
check("a given fuzz does nothing from above, types 4 to 9",
      abs(q(seq(1, 5), dbl([.401]), type=4, fuzz=.01, names=False).data[0] - 2.005) < 1e-12)
check("a given fuzz between the two scales is refused",
      refused_at(100, .0999, 4, fuzz=.0005) and refused_at(100, .1049, 3, fuzz=.0005))
check("types 4 to 9 are never refused with their own fuzz", all(
    len(quantile_values(ramp(n), [c / 100 for c in range(101)], t)) == 101
    for n in range(1, 201) for t in range(4, 10)))


def expected_rank_sum(n, thousandths, type):
    """Types 1 to 3 at c/1000 from whole numbers and plain doubles, without the
    module's own steps: twice the mean rank, or None for a refusal."""
    half = 500 if type == 3 else 0
    k, rest = divmod(n * thousandths - half, 1000)
    clip = lambda rank: min(max(rank, 1), n)
    if rest:  # clear of a jump
        return 2 * clip(k + 1)
    computed = n * (thousandths / 1000) - half / 1000
    if computed == k:
        return {1: 2 * clip(k), 2: clip(k) + clip(k + 1), 3: 2 * clip(k + k % 2)}[type]
    if computed > k and type == 3 and k % 2:
        return 2 * clip(k + 1)
    return None if clip(k) != clip(k + 1) else 2 * clip(k)


good, near = True, 0
for n in range(1, 201):
    for t in (1, 2, 3):
        for c in range(1001):
            if (n * c - (500 if t == 3 else 0)) % 1000:
                continue
            near += 1
            try:
                found = 2 * quantile_values(ramp(n), [c / 1000], t)[0]
            except NotSupported:
                found = None
            good &= found == expected_rank_sum(n, c, t)
check("sweep at the jumps, types 1 to 3, c/1000, n up to 200", good and near > 3000)
good, refusals = True, {1: 0, 2: 0, 3: 0}
for n in range(1, 201):
    for t in (1, 2, 3):
        half = 50 if t == 3 else 0
        for c in range(101):
            try:
                quantile_values(ramp(n), [c / 100], t)
            except NotSupported:
                refusals[t] += 1
                good &= ((n * c - half) % 100 == 0
                         and n * (c / 100) - half / 100 != (n * c - half) // 100)
check("types 1 to 3 are refused only just beside a jump", good and all(refusals.values()))
print("Refused of 20200 pairs (n up to 200, c/100):", refusals)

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
    "strings with type 7": lambda: q(chr_(["a", "b"])),
    "plain factor with type 7": lambda: q(factor([1, 2, 3], ["1", "2", "3"], "factor")),
    "IQR of strings": lambda: spread(chr_(["a", "b"])),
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
    "TRUE as fuzz": lambda: q(seq(1, 3), fuzz=True),
    "TRUE as digits": lambda: q(seq(1, 3), digits=True),
    "list as probs": lambda: q(seq(1, 3), RList([])),
    "NaN for an ordered factor": lambda: q(sizes, dbl([NAN]), type=1),
    "strings, type 7, none there": lambda: q(chr_([])),
    "IQR of no strings": lambda: spread(chr_([])),
    "IQR of a table": lambda: spread(RVector("integer", [1, 2], {"class": chr_(["table"])})),
    "plain factor": lambda: q(factor([1, 2], ["a", "b"], "factor"), type=1),
    "logical with type 1": lambda: q(truth, type=1),
    "date-time": lambda: q(RVector("double", [0.], {"class": chr_(["POSIXct", "POSIXt"])})),
    "list": lambda: q(RList([])),
    "readings of 7% differ with 17 digits": lambda: q(seq(1, 3), dbl([.07]), digits=17),
    "digits 2.5 where it matters": lambda: q(seq(1, 3), dbl([1 / 3]), digits=2.5),
    "readings of 57.5 differ": lambda: q(seq(1, 3), dbl([.575]), digits=2),
    "name of 1e-12": lambda: q(seq(1, 3), dbl([1e-12])),
    "complex ties": lambda: q(RVector("complex", [1 + 1j, 1 + 2j], None)),
    "IQR of dates": lambda: spread(dates),
}
for label, action in ERRORS.items():
    check("error: " + label, fails(RError, action))
for label, action in REFUSED.items():
    check("refused: " + label, fails(NotSupported, action))

others = results[in_cases:]
print(f"CASES.md: {passed_cases} of {in_cases} checked cases pass (30 recorded; "
      "22 holds no quartile, 30 needs the mtcars data)")
print(f"Our own checks: {sum(ok for _, ok in others)} of {len(others)} pass")
