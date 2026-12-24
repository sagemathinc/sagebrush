"""Checks spread.py (run by test/rill-stats.test.ts): every case of CASES.md and CASES-2.md, the examples of the help pages, our own choices.

Values are compared as printed (7 significant digits, or the decimals shown). A case counts as
passed only if everything in it agrees, warnings and message texts included. A case that needs
data we don't have (WAIT) is never counted as passed: it is to be run with Rill's own data."""
import math
import random
import sys
import time
from fractions import Fraction as F

import _rill.spread as V
from rill_stub import (NULL, NotSupported, RError, RList, RVector, chr_, dbl, int_, lgl, run, show)

NA, NaN, Inf = None, math.nan, math.inf
passed, failed = {}, {}


def check(group, name, got, want):
    (passed if got == want else failed).setdefault(group, []).append(name)
    if got != want:
        print("NOT EQUAL  %s %s\n   got  %r\n   want %r" % (group, name, got, want))


def out(f, *a, **k):
    """What a call shows: numbers as text, then warnings; or the error's message."""
    try:
        value, warnings = run(f, *a, **k)
    except RError as e:
        return "Error: " + e.message
    except NotSupported as e:
        return "refused"
    return show(value) + ["Warning: " + w for w in warnings]


def num(f, *a, **k):
    return run(f, *a, **k)[0].data[0]


def c(*v): return dbl([None if x is None else float(x) for x in v])
def seq(a, b): return int_(range(a, b + 1) if a <= b else range(a, b - 1, -1))
def s(t): return chr_([t])
def matrix(v, rows, cols, names=None):
    v = v if isinstance(v, RVector) else c(*v)
    v.attrs = {"dim": int_([rows, cols])}
    if names:
        v.attrs["dimnames"] = RList([NULL, chr_(names)])
    return v
def frame(**cols):
    return RList(cols.values(), {"names": chr_(cols), "class": chr_(["data.frame"])})
def factor(codes, *levels, ordered=False):
    return RVector("integer", codes, {"levels": chr_(levels),
                                      "class": chr_((["ordered"] if ordered else []) + ["factor"])})
class Function:
    """An R function as an argument, such as method = mean: it has no data."""
    attrs = None
def fixed(v, d): return "%.*f" % (d, v)


# ---- CASES.md ----
def cases():
    T = lgl([True])
    FACTOR = ("Error: Calling var(x) on a factor x is defunct.\n  Use something like "
              "'all(duplicated(x)[-1L])' to test for a constant vector.")
    MISS, EMPTY = "Error: missing observations in cov/cor", "Error: 'x' is empty"
    NONE, XNUM = "Error: no complete element pairs", "Error: 'x' must be numeric"
    BOTH = "Error: supply both 'x' and 'y' or a matrix-like 'x'"
    COERCED = "Warning: NAs introduced by coercion"
    PAIR = "Error: cannot handle 'pairwise.complete.obs'"
    al, co, pw, nc = map(s, ("all.obs", "complete.obs", "pairwise.complete.obs", "na.or.complete"))
    ke, sp = s("kendall"), s("spearman")
    none = lambda: dbl([])
    v = c(2, 4, 4, 4, 5, 5, 7, 9)
    yield 1, [out("var", factor([2, 1, 2], "a", "b"))], [FACTOR]
    yield 2, [out("var", factor([1, 2, 1], "lo", "hi", ordered=True))], [FACTOR]
    yield 3, [out("sd", v), out("var", v)], [["2.13809"], ["4.571429"]]
    h = c(165, 172, 158, 180, 175, 169)
    yield 4, [out("sd", h)], [["7.73089"]]
    yield 5, [fixed(num("var", c(12.5, 14.1, 9.8, 11.2, 13.7)), 3)], ["3.173"]
    x = c(98.2, 98.6, 99.1, 97.9, 98.4, 98.8)
    # qt(0.975, 5) from the density of t with 5 degrees of freedom: with t = sqrt(5) tan u
    # it is proportional to cos(u)^4, whose integral is 3u/8 + sin(2u)/4 + sin(4u)/32.
    G = lambda u: 3 * u / 8 + math.sin(2 * u) / 4 + math.sin(4 * u) / 32
    lo, hi = 0.0, math.pi / 2
    for _ in range(60):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if G(mid) < 0.95 * G(math.pi / 2) else (lo, mid)
    half = math.sqrt(5) * math.tan(lo) * num("sd", x) / math.sqrt(6)
    mean = sum(x.data) / 6
    yield 6, [fixed(mean - half, 5), fixed(mean + half, 5)], ["98.04984", "98.95016"]
    yield 7, [fixed(num("sd", c(10, 12, 14, 16)) / 13 * 100, 2)], ["19.86"]
    yield 8, ["%.7g" % (num("sd", c(4, 6, 8, 10)) / 2)], ["1.290994"]
    x = c(10, 15, 20, 25, 30)
    yield 10, [fixed((t - 20) / num("sd", x), 7) for t in x.data], [
        "-1.2649111", "-0.6324555", "0.0000000", "0.6324555", "1.2649111"]
    yield 11, ["%.7g" % math.sqrt(num("var", c(1, 2, 3)) / 3)], ["0.5773503"]
    state = ("tas sa qld nsw nsw nt wa wa qld vic nsw vic qld qld sa tas sa nt wa vic qld nsw "
             "nsw wa sa act nsw vic vic act").split()
    incomes = [60, 49, 40, 61, 64, 60, 59, 54, 62, 69, 70, 42, 56, 61, 61, 61, 58, 51, 48, 65, 49,
               49, 41, 48, 52, 46, 59, 46, 58, 43]
    groups = [[i for i, t in zip(incomes, state) if t == g] for g in sorted(set(state))]
    yield 12, [fixed(math.sqrt(num("var", c(*g)) / len(g)), 6) for g in groups], [
        "1.500000", "4.310195", "4.500000", "4.106093", "2.738613", "0.500000", "5.244044",
        "2.657536"]
    yield 13, [out("var", v), out("sd", v)], [["4.571429"], ["2.13809"]]
    ab = RVector("double", [1.0, 2.0], {"names": chr_(["a", "b"])})
    yield 14, [out("var", seq(1, 4)), out("var", lgl([True, False])), out("var", ab),
               out("var", c(1, NA, 3), na_rm=T), out("sd", seq(1, 4)),
               out("sd", lgl([True, False, True])), out("sd", c(1, NA, 3), na_rm=T),
               run("var", ab)[0].attrs], [
        ["1.666667"], ["0.5"], ["0.5"], ["2"], ["1.290994"], ["0.5773503"], ["1.414214"], None]
    yield 15, [out("var", chr_(["1", "3", "x"]))], [["NA", COERCED]]
    yield 16, [out("var", factor([1, 2, 3], "1", "2", "3"))], [FACTOR]
    yield 17, [out(f, x)[0] for f, x in [
        ("var", c(1)), ("var", none()), ("var", c(1, NA)), ("var", c(1, NaN, 3)), ("var", c(1, Inf)),
        ("sd", c(1)), ("sd", c(1, NA)), ("sd", NULL)]], ["NA"] * 4 + ["NaN"] + ["NA"] * 3
    yield 18, [out("var", NULL)], ["Error: 'x' is NULL"]
    yield 19, [out("var", seq(1, 3), seq(1, 3))], [["1"]]
    yield 20, [out("var", none(), use=pw)], [EMPTY]
    yield 21, [out("var", c(-Inf), NULL, use=al), out("var", c(1, NA, 4), use=co),
               out("var", c(-0.0, 0), NULL, use=s("everything"))], [["NA"], ["4.5"], ["0"]]
    yield 22, [out("var", c(1, NA, 4), use=al)], [MISS]
    yield 23, [out("var", chr_(["1", "2", "x"]), seq(1, 3), use=co)], [["0.5", COERCED]]
    yield 24, [out("var", none(), none(), use=al)], [EMPTY]
    yield 25, [out("var", factor([1, 2, 3], "1", "2", "3"), seq(1, 3))], [FACTOR]
    yield 26, [out("cor", int_([2, 1, 2]), seq(1, 3))], [["0"]]
    y5 = c(2, 4, 6, 8, 10)
    yield 27, [out("cov", seq(1, 5), y5)], [["5"]]
    yield 28, [fixed(num("cor", c(5, 7, 8, 9, 10, 12), c(2, 4, 5, 4, 7, 9)), 4)], ["0.9450"]
    yield 29, [out("var", c(1, 2), c(3, 5)), out("cov", seq(1, 5), y5)], [["1"], ["5"]]
    yield 30, [out("cor", c(1, 2, 3, 4, 5), c(2.1, 3.9, 6.2, 7.8, 10.1))], [["0.9986518"]]
    x = c(1, NA, 3, 4)
    yield 31, [out("cor", x, seq(1, 4), use=al)], [MISS]
    yield 32, [out("cor", seq(1, 3), seq(3, 1), use=s("foo"))], ["Error: invalid 'use' argument"]
    y = c(2, 4, 5, 4, 5)
    one = seq(1, 5)
    yield 33, [out("cor", seq(1, 3), seq(3, 1)), out("cor", one, y), out("cov", one, y),
               out("var", one, y), out("cor", seq(1, 10), c(*[i * i for i in range(1, 11)])),
               out("cor", c(1, 2), c(3, 4))], [
        ["-1"], ["0.7745967"], ["1.5"], ["1.5"], ["0.9745586"], ["1"]]
    m = matrix
    nochar = frame(x=chr_([]))
    yield 34, [
        out("cor", m([NA, 2, 3, 4], 2, 2), use=al), out("cov", m([NA, NA, 1, 2], 2, 2), use=co),
        out("cor", nochar, use=al), out("cor", m([], 0, 2), use=al), out("cov", m([], 0, 2), use=al),
        out("cor", frame(a=none()), use=al), out("cor", m([], 2, 0), use=al),
        out("cor", m([], 2, 0), use=co), out("cor", m([NaN, 1, 2, 3], 2, 2), use=al),
        out("cor", frame(a=c(1, NA), b=c(1, 2)), use=al),
        out("cor", frame(a=c(1, NA), b=c(NA, 2)), use=co),
        out("cor", m(lgl([NA, NA]), 1, 2), use=co), out("cor", frame(), use=al),
        out("cor", frame(), use=co), out("cor", nochar, use=co), out("cov", nochar, use=al),
        out("cor", m([NA, 2, 3, 4], 2, 2), use=al, method=sp),
        out("cor", m([NA, NA, 1, 2], 2, 2), use=co, method=ke),
        out("cor", m([1, NA, 1, 2], 2, 2), use=al), out("cor", frame(a=chr_(["a", NA])), use=al),
        out("cor", m(chr_([]), 0, 1), use=al)], [
        MISS, NONE, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, NONE, MISS, MISS, NONE, NONE, EMPTY, NONE,
        NONE, EMPTY, MISS, NONE, MISS, XNUM, XNUM]
    yield 35, [out("cor", none(), none(), use=al)], [EMPTY]
    yield 36, [out("cor", none(), none(), use=nc), out("cor", none(), none()),
               out("var", none(), use=nc), out("cov", none(), none(), method=ke)], [["NA"]] * 4
    yield 37, [out("cor", none(), none(), use=pw)], [EMPTY]
    yield 38, [out("cor", factor([1, 2, 3], "1", "2", "3"), seq(1, 3))], [XNUM]
    yield 39, [out("cor", seq(1, 3), seq(1, 4))], ["Error: incompatible dimensions"]
    yield 40, [out("cor", seq(1, 3), RList([c(1), c(2), c(3)]))], ["Error: 'y' must be numeric"]
    yield 41, [out("cor", seq(1, 3))], [BOTH]
    o = seq(1, 4)
    gone = c(NA, NA, 3)
    yield 42, [out("cor", x, o)] + [out("cor", x, o, use=u) for u in (co, pw, nc, s("complete"))] + [
        out("cov", seq(1, 3), c(1, NaN, 2)), out("cor", gone, seq(1, 3), use=co),
        out("cor", gone, seq(1, 3), use=nc), out("var", c(1, NA, 3), c(1, 2, 3), na_rm=T)], [
        ["NA"], ["1"], ["1"], ["1"], ["1"], ["NA"], ["NA"], ["NA"], ["2"]]
    yield 43, [out("cor", c(NA, NaN), seq(1, 2), use=co)], [NONE]
    yield 44, [out("cor", none(), none(), method=ke, use=pw)], [
        "Error: both 'x' and 'y' must be non-empty"]
    yield 45, [out("cor", seq(1, 3), seq(3, 1), method=ke, use=pw),
               out("cor", lgl([NA, NA]), seq(1, 2), use=pw)], [["-1"], ["NA"]]
    yield 46, [out("cor", c(1), c(2)), out("cov", c(1), c(2)), out("cor", none(), none()),
               out("cov", none(), none()), out("cor", seq(1, 3), c(1, Inf, 2))], [
        ["NA"], ["NA"], ["NA"], ["NA"], ["NaN"]]
    yield 47, [out("cor", one, y, method=sp), out("cor", one, y, method=ke),
               out("cov", one, y, method=sp), out("cov", one, y, method=ke),
               out("cor", one, y, method=s("k"))], [
        ["0.7378648"], ["0.6708204"], ["1.75"], ["12"], ["0.6708204"]]
    a, b = c(1, 1, 2, 3, 3, 3), c(6, 5, 5, 4, 1, 2)
    yield 48, [out("cor", a, b, method=sp), out("cor", a, b, method=ke)], [
        ["-0.8923696"], ["-0.805823"]]
    yield 49, [out("cor", chr_(["a", "b"]), seq(1, 2))], [XNUM]
    abc = RVector("double", [1.0, 2.0, 3.0], {"names": chr_(["a", "b", "c"])})
    yield 50, [out("cor", lgl([True, False, True]), seq(1, 3)), out("cor", abc, seq(3, 1)),
               out("cov", lgl([True, False]), int_([2, 7])), run("cor", abc, seq(3, 1))[0].attrs], [
        ["0"], ["-1"], ["-2.5"], None]
    yield 51, [out("cor", c(1, 1, 1), seq(1, 3))], [["NA", "Warning: the standard deviation is zero"]]
    yield 52, [out("cov", none(), none(), use=al)], [EMPTY]
    yield 53, [out("cov", seq(1, 3), seq(3, 1), method=ke, use=pw)], [PAIR]
    yield 54, [out("cov", seq(1, 3), NULL)], [BOTH]
    yield 55, [out("cov", seq(1, 3), seq(3, 1), method=sp, use=pw)], [PAIR]


def answers():
    G = "ANSWERS.md"
    flat = "Warning: the standard deviation is zero"
    r = out("cor", matrix([1, 2, 3, 4, 2, 2, 2, 2, 1, 3, 2, 5], 4, 3, "abc"))
    check(G, "1, values recorded", [r[i] for i in (0, 1, 3, 4, 5, 7, 8)],
          ["1", "NA", "NA", "1", "NA", "NA", "1"])
    check(G, "1, one warning", r[9:], [flat])
    r = out("cor", matrix([Inf, 1, 2, 2, 3, 1, 1, 1, 4], 3, 3))
    check(G, "2", [r[i] for i in (0, 1, 2, 3, 4, 6, 8)], ["1", "NaN", "NaN", "NaN", "1", "NaN", "1"])
    x = c(1e-200, 2e-200)
    check(G, "3, 1 where R prints NaN", out("cor", x, x), ["1"])
    check(G, "3, -0.5 where R prints NaN",
          out("cor", c(1e-200, 3e-200, 2e-200), c(1e-200, -3e-200, 5e-200)), ["-0.5"])
    check(G, "3, large numbers", out("cor", matrix([1e200, 2e200] * 2, 2, 2)), ["1"] * 4)
    check(G, "3, 1 where R prints NA and warns", out("cor", matrix([1e-200, 2e-200, 1, 3], 2, 2)),
          ["1"] * 4)
    letters = chr_("abcdefghijklmnopqrstuvwxyz")
    check(G, "5", out("sd", letters), ["NA", "Warning: NAs introduced by coercion"])
    check(G, "5, na.rm", out("sd", chr_(["1", "x", "3"]), na_rm=lgl([True])),
          ["1.414214", "Warning: NAs introduced by coercion"])
    z = RVector("complex", [1j, 2 + 0j])
    lost = "Warning: imaginary parts discarded in coercion"
    check(G, "6", [out("var", z), out("sd", z)], [["2", lost], ["1.414214", lost]])
    z = RVector("complex", [1j, None, 2 + 0j])
    check(G, "6, missing", [out("sd", z), out("sd", z, na_rm=lgl([True]))],
          [["NA", lost], ["1.414214", lost]])
    check(G, "8", out("cov", matrix(chr_("ab"), 2, 1)), "Error: 'x' must be numeric")


WAIT = {9: "mtcars", 27: "mtcars (first line)", 64: "airquality, mtcars",
        69: "mtcars (third program)", 70: "mtcars (second program)"}


def unlike(printed, f, *a, **k):
    """Where a matrix result differs from R's print of it: shape, names, each number at the
    decimals shown, and the warning, which stands on a last line of its own. [] if nowhere."""
    lines = printed.strip().splitlines()
    warned = [lines.pop()] if lines[-1].startswith("Warning") else []
    heads, body = lines[0].split(), [line.split() for line in lines[1:]]
    result, warnings = run(f, *a, **k)
    wrong = [] if ["Warning: " + w for w in warnings] == warned else [warnings]
    if result.attrs["dim"].data != [len(body), len(heads)]:
        return wrong + ["shape"]
    sides = [[row[0] for row in body], heads]
    names = result.attrs.get("dimnames")
    if names is None:
        wrong += [] if sides[1][0] == "[,1]" and sides[0][0] == "[1,]" else ["no names"]
    elif [n.data for n in names.data] != sides:
        wrong.append("names")
    for i, row in enumerate(body):
        for j, shown in enumerate(row[1:]):
            v = result.data[i + len(body) * j]
            text = "NA" if v is None else "NaN" if v != v else fixed(v, len(shown.partition(".")[2]))
            wrong += [] if text == shown else [(i, j, text, shown)]
    return wrong


def cases_2():
    zero = "\nWarning: the standard deviation is zero"
    def cols(**k): return matrix([v for col in k.values() for v in col], len(next(iter(k.values()))),
                                 len(k), list(k))
    def bare(*k): return matrix([v for col in k for v in col], len(k[0]), len(k))
    def grid(names, *rows):
        return "\n".join([" ".join(names)] + [n + " " + r for n, r in zip(names, rows)])
    def bare_grid(*rows):
        n = range(1, len(rows) + 1)
        return "\n".join([" ".join("[,%d]" % i for i in n)] + ["[%d,] %s" % r for r in zip(n, rows)])
    co, nc, pw = s("complete.obs"), s("na.or.complete"), s("pairwise")
    T = lgl([True])
    k = dict(a=(1, 2, 4), b=(NA, 1, NA), c=(3, NA, 1), d=(5, 1, 9))
    cv = grid("abcd", "2.333333 NA NA 4", "NA NA NA NA", "NA NA NA NA", "4.000000 NA NA 16")
    yield 56, [unlike(grid("abcd", "1.0000000 NA NA 0.6546537", "NA 1 NA NA", "NA NA 1 NA",
                           "0.6546537 NA NA 1.0000000"), "cor", cols(**k)),
               unlike(cv, "cov", cols(**k)), unlike(cv, "var", cols(**k)),
               unlike(cv, "cov", frame(**{n: c(*v) for n, v in k.items()})),
               unlike(grid("abcd", *["NA NA NA NA"] * 4), "cor", cols(**k), use=nc)], [[]] * 5
    yield 57, [unlike(bare_grid("1 NA NA", "NA 1 NA", "NA NA 1") + zero, "cor",
                      bare((1, 1, 1), (1, NA, 2), (3, 1, 2)))], [[]]
    ones, nas2 = bare_grid("1 NA", "NA 1"), bare_grid("NA NA", "NA NA")
    yield 58, [unlike(ones, "cor", bare((1, 1, 1), (1, NA, 2)))], [[]]
    yield 59, [unlike(ones + zero, "cor", bare((1, NA, 2), (1, 1, 1))),
               unlike(ones, "cor", bare((1, NA, 2), (Inf, Inf, Inf))),
               unlike(ones, "cor", bare((1, NA), (1, 2)))], [[]] * 3
    nas = grid("ab", "NA NA", "NA NA")
    yield 60, [unlike(nas, "cor", cols(a=[1], b=[NA])), unlike(nas2, "cov", bare([1], [NA])),
               unlike(nas2, "cor", bare([1], [NA]), use=nc)], [[]] * 3
    k = dict(a=(1, 2, 4, NA, 7), b=(NA, 1, 5, 2, 3), c=(3, 9, 1, 2, 2))
    m = cols(**k)
    m.attrs["dimnames"].data[0] = chr_("abcde")
    kept = cols(**{n: [v[i] for i in (1, 2, 4)] for n, v in k.items()})
    cr = grid("abc", "1.0000000 0.3973597 -0.7292846", "0.3973597 1.0000000 -0.9176629",
              "-0.7292846 -0.9176629 1.0000000")
    yield 61, [unlike(cr, "cor", m, use=co),
               unlike(grid("abc", "6.333333 2 -8", "2.000000 4 -8", "-8.000000 -8 19"), "cov", m, use=nc),
               unlike(cr, "cor", frame(**{n: c(*v) for n, v in k.items()}), use=co),
               run("cor", m, use=s("c"))[0].data == run("cor", kept)[0].data], [[], [], [], True]
    a, b = (1, NaN, 4, 7), (2, 1, 5, NA)
    g = grid("ab", "4.5 4.5", "4.5 4.5")
    yield 62, [unlike(g, "var", cols(a=a, b=b), na_rm=T),
               unlike(g, "var", frame(a=c(*a), b=c(*b)), use=co),
               unlike(grid("ab", "3 3", "3 3"), "var", cols(a=a + (1,), b=b + (2,)), na_rm=T)], [[]] * 3
    a, b = (1, NA, 4), (2, 1, NA)
    yield 63, [unlike(nas, "cor", cols(a=a, b=b), use=co),
               unlike(nas, "cov", frame(a=c(*a), b=c(*b)), use=nc),
               unlike(nas, "cor", cols(a=a[1:], b=b[1:]), use=nc)], [[]] * 3
    x = cols(a=(1, NA, 3), b=(NA, 2, 5))
    yield 65, [unlike(grid("ab", "1 NA", "NA 1"), "cor", x, use=pw),
               unlike(grid("ab", "2 NA", "NA 4.5"), "cov", x, use=pw),
               unlike(grid("ab", "NA NA", "NA 1"), "cor", cols(a=(NA, NA, NA), b=(1, 2, 4)), use=pw,
                      method=s("spearman")),
               unlike(nas, "cor", cols(a=[1], b=[2]), use=pw, method=s("kendall"))], [[]] * 4
    m = cols(a=(1, 2, 3, 4), b=(2, 1, 4, 3), c=(1, 3, 2, 5))
    cr = grid("abc", "1.0000000 0.60000000 0.83152184", "0.6000000 1.00000000 0.07559289",
              "0.8315218 0.07559289 1.00000000")
    u = matrix(seq(1, 12), 4, 3, "uvw")
    u.attrs["dimnames"].data[0] = chr_("abcd")
    yield 66, [unlike(cr, "cor", m), unlike(grid(
        "abc", "1.666667 1.0000000 1.8333333", "1.000000 1.6666667 0.1666667",
        "1.833333 0.1666667 2.9166667"), "cov", m), unlike(cr, "cor", m, use=co),
        unlike(grid("uvw", *["1 1 1"] * 3), "cor", u)], [[]] * 4
    a, b = (1, 2, 4, 3), (2, 1, 5, 9)
    d = frame(a=c(*a), b=c(*b))
    cr = grid("ab", "1.000000 0.610658", "0.610658 1.000000")
    yield 67, [unlike(cr, "cor", d),
               unlike(grid("ab", "1.666667 2.833333", "2.833333 12.916667"), "cov", d),
               unlike(cr, "cor", d, use=co)], [[]] * 3
    yield 68, [unlike(grid("ab", "1 NA", "NA 1") + zero, "cor", frame(a=c(1, 1, 1), b=seq(1, 3)))], [[]]
    yield 69, [unlike(grid("a", "1"), "cor", frame(a=seq(1, 3))),
               unlike(grid("ab", "1 0", "0 1"), "cor", frame(a=lgl([True, False, True]), b=seq(1, 3))),
               unlike(cr, "cor", cols(a=a, b=b)),
               unlike(grid("x", "NA"), "cor", frame(x=chr_([])))], [[]] * 4
    yield 70, [unlike(grid("ab", "1.0 1.500000", "1.5 4.333333"), "var", cols(a=(1, 2, 3), b=(2, 1, 5))),
               unlike(grid("ab", "2.333333 -0.5", "-0.500000 1.0"), "var",
                      frame(a=chr_("124"), b=factor([3, 1, 2], "1", "2", "3")))], [[]] * 2


# ---- plain reference computations, straight from the definitions ----
def ref_cov(a, b):
    n = len(a)
    ma, mb = sum(map(F, a)) / n, sum(map(F, b)) / n
    return sum((F(p) - ma) * (F(q) - mb) for p, q in zip(a, b)) / (n - 1)
def ref_rank(a):
    order = sorted(a)
    return [F(sum(i for i, w in enumerate(order, 1) if w == v), order.count(v)) for v in a]
def ref_kendall(a, b):
    sign = lambda p, q: (p > q) - (p < q)
    return F(sum(sign(p, r) * sign(q, t) for p, q in zip(a, b) for r, t in zip(a, b)))
REF = {"pearson": ref_cov, "spearman": lambda a, b: ref_cov(ref_rank(a), ref_rank(b)),
       "kendall": ref_kendall}


def nearest(v, exact):
    """Whether no neighbour of the double v is closer to the exact ratio."""
    err = abs(F(v) - exact)
    return all(err <= abs(F(math.nextafter(v, w)) - exact) for w in (-Inf, Inf))


def nearest_as_root(v, square):
    """Whether v >= 0 is the double nearest to the root: the midpoints beside it enclose it."""
    low = (F(v) + F(math.nextafter(v, -Inf))) / 2
    high = (F(v) + F(math.nextafter(v, Inf))) / 2
    return (low < 0 or low ** 2 <= square) and square <= high ** 2


def examples():
    G = "help pages"
    check(G, "var(1:10)", out("var", seq(1, 10)), ["9.166667"])
    check(G, "var(1:5, 1:5)", out("var", seq(1, 5), seq(1, 5)), ["2.5"])
    check(G, "cor(1:10, 2:11) == 1", num("cor", seq(1, 10), seq(2, 11)), 1.0)
    check(G, "sd(1:2)^2", "%.7g" % num("sd", seq(1, 2)) ** 2, "0.5")
    # longley and swiss aren't available here; the same demands on columns of our own.
    rnd = random.Random(1)
    data = {n: c(*[round(rnd.gauss(50, 9), 1) for _ in range(20)]) for n in "abcd"}
    for method in ("pearson", "kendall"):
        cv = run("cov", frame(**data), method=s(method))[0].data
        cr = run("cor", frame(**data), method=s(method))[0].data
        check(G, "cor is the scaled cov, " + method, all(
            math.isclose(cr[i + 4 * j], cv[i + 4 * j] / math.sqrt(cv[5 * i] * cv[5 * j]),
                         rel_tol=1e-14) for i in range(4) for j in range(4)), True)
    for n, i in (("a", 1), ("b", 7), ("c", 7)):
        data[n].data[i] = None
    check(G, "cov, everything", [v is None for v in run("cov", frame(**data))[0].data],
          [i < 3 or j < 3 for j in range(4) for i in range(4)])
    check(G, "cov, use = all", out("cov", frame(**data), use=s("all")),
          "Error: missing observations in cov/cor")
    check(G, "complete identical to na.or.complete",
          run("cov", frame(**data), use=s("complete"))[0].data,
          run("cov", frame(**data), use=s("na.or.complete"))[0].data)
    for method, reference in REF.items():
        for use in ("complete", "pairwise"):
            got = run("cor", frame(**data), use=s(use), method=s(method))[0].data
            ok, cols = True, [data[n].data for n in "abcd"]
            for i in range(4):
                for j in range(4):
                    rows = [r for r in zip(cols[i], cols[j], *(cols if use == "complete" else ()))
                            if None not in r]
                    p, q = [r[0] for r in rows], [r[1] for r in rows]
                    cc = reference(p, q)
                    v = got[i + 4 * j]
                    ok &= nearest_as_root(abs(v), cc ** 2 / (reference(p, p) * reference(q, q)))
                    ok &= v * cc >= 0
            check(G, "cor, %s, %s" % (use, method), ok, True)


def own():
    G = "own choices"
    rnd = random.Random(2)
    draw = [lambda: rnd.gauss(0, 1), lambda: float(rnd.randint(0, 4)), lambda: 1e9 + rnd.random(),
            lambda: rnd.choice((-1, 1)) * math.ldexp(rnd.random(), rnd.randint(-1070, 1020)),
            lambda: rnd.choice((0.1, 0.2, 0.3))]
    for method, reference in REF.items():
        ok = inside = True
        for trial in range(200):
            n = rnd.randint(2, 12)
            a, b = ([f() for _ in range(n)] for f in (rnd.choice(draw), rnd.choice(draw)))
            exact = reference(a, b)
            v = num("cov", dbl(a), dbl(b), method=s(method))
            ok &= math.isinf(v) and abs(exact) > F(sys.float_info.max) or nearest(v, exact)
            flat = not (reference(a, a) and reference(b, b))
            r, warnings = run("cor", dbl(a), dbl(b), method=s(method))
            r = r.data[0]
            if flat:
                ok &= r is None and warnings == ["the standard deviation is zero"]
            else:
                ok &= nearest_as_root(abs(r), exact ** 2 / (reference(a, a) * reference(b, b)))
                inside &= abs(r) <= 1
        check(G, "nearest double, cov and cor, " + method, ok, True)
        check(G, "|cor| <= 1, " + method, inside, True)
    ok = True
    for trial in range(200):
        a = [rnd.choice(draw)() for _ in range(rnd.randint(2, 9))]
        v = num("sd", dbl(a))
        ok &= math.isinf(v) or nearest_as_root(v, ref_cov(a, a))
    check(G, "nearest double, sd", ok, True)
    ok = True
    for trial in range(2000):
        p, q = rnd.getrandbits(rnd.randint(1, 1500)) + 1, rnd.getrandbits(rnd.randint(1, 1500)) + 1
        v = V.nearest_ratio(p, q)
        ok &= math.isinf(v) and F(p, q) > F(sys.float_info.max) or nearest(v, F(p, q))
        w = V.nearest_root(p, q)
        ok &= nearest_as_root(w, F(p, q))
    check(G, "single rounding on random ratios", ok, True)

    check(G, "sd where the variance overflows", out("sd", c(1e300, 2e300, 3e300)), ["1e+300"])
    check(G, "var beyond the doubles", out("var", c(1e300, 2e300, 3e300)), ["Inf"])
    check(G, "cov beyond, negative", out("cov", c(1e300, 2e300), c(2e300, 1e300)), ["-Inf"])
    check(G, "cor of very large", out("cor", c(1e300, 2e300, 3e300), seq(1, 3)), ["1"])
    check(G, "cor of very small", out("cor", c(1e-300, 2e-300, 3e-300), seq(3, 1)), ["-1"])
    check(G, "sd of very small", out("sd", c(1e-300, 2e-300, 3e-300)), ["1e-300"])
    check(G, "constant 0.1 has sd 0", out("cor", c(*[0.1] * 7), seq(1, 7)),
          ["NA", "Warning: the standard deviation is zero"])
    check(G, "1e16 beside 1", out("var", c(1e16, 1e16 + 2, 1e16 + 4)), ["4"])

    ke, sp = s("kendall"), s("spearman")
    na_frame = frame(a=c(1, NA, 3), b=c(1, 2, 4))
    m = lambda **k: matrix([1, 2, 4, 3, 1, 2], 3, 2, **k)
    r = run("cov", m(names=["a", "b"]))[0]
    check(G, "matrix result", (show(r), r.attrs["dim"].data,
                               [d.data for d in r.attrs["dimnames"].data]),
          (["2.333333", "-0.5", "-0.5", "1"], [2, 2], [["a", "b"], ["a", "b"]]))
    check(G, "no names, no dimnames", "dimnames" in run("cov", m())[0].attrs, False)
    r = run("cov", m(names=["a", "b"]), seq(1, 3))[0]
    check(G, "matrix with vector", (show(r), r.attrs["dim"].data, r.attrs["dimnames"].data[0].data,
                                    r.attrs["dimnames"].data[1] is NULL),
          (["1.5", "-0.5"], [2, 1], ["a", "b"], True))
    r = run("cov", seq(1, 3), frame(p=c(1, 2, 4), q=c(3, 1, 2)))[0]
    check(G, "vector with data frame", (show(r), r.attrs["dim"].data), (["1.5", "-0.5"], [1, 2]))
    check(G, "var of a data frame", out("var", frame(p=c(1, 2, 4))), ["2.333333"])
    check(G, "one warning for a matrix", out("cor", matrix([1, 1, 1, 1, 2, 3], 3, 2)),
          ["1", "NA", "NA", "1", "Warning: the standard deviation is zero"])
    check(G, "0 x 2 matrix, everything", out("cov", matrix([], 0, 2)), ["NA"] * 4)
    check(G, "reranking per pair", out("cor", c(1, NA, 3, 4), c(4, 1, 2, 3), use=s("pair"), method=sp),
          ["-0.5"])
    check(G, "infinite values in order, kendall", out("cor", c(1, Inf, 2), seq(1, 3), method=ke),
          ["0.3333333"])
    check(G, "infinite values in order, spearman", out("cor", c(-Inf, Inf, 2), seq(1, 3), method=sp),
          ["0.5"])
    check(G, "infinite with itself, all equal", out("cor", matrix([Inf, Inf, Inf, 1, 2, 4], 3, 2)),
          ["1", "NaN", "NaN", "1"])
    check(G, "some infinite, spearman is by order",
          out("cor", matrix([1, Inf, 3, 1, 2, 4], 3, 2), method=sp), ["1", "0.5", "0.5", "1"])
    check(G, "some infinite, cov", out("cov", matrix([1, Inf, 3, 1, 2, 4], 3, 2)),
          ["NaN", "NaN", "NaN", "2.333333"])
    check(G, "x and y, no special diagonal", out("cor", na_frame, na_frame), ["NA", "NA", "NA", "1"])
    check(G, "spearman, missing first, then constant",
          out("cor", matrix([1, NA, 2, 1, 1, 1], 3, 2), method=sp),
          ["1", "NA", "NA", "1", "Warning: the standard deviation is zero"])
    check(G, "constant after two with missing values: one warning",
          out("cor", matrix([1, NA, 2, 2, NA, 5, 1, 1, 1], 3, 3)),
          ["1", "NA", "NA", "NA", "1", "NA", "NA", "NA", "1",
           "Warning: the standard deviation is zero"])
    check(G, "G3, constant before two with missing values",
          out("cor", matrix([1, 1, 1, 1, NA, 2, 2, NA, 5], 3, 3)),
          ["1", "NA", "NA", "NA", "1", "NA", "NA", "NA", "1"])
    for name, columns, want in (
            ("G3, with a complete column, first", [3, 1, 2, 1, NA, 2, 1, 1, 1, 2, NA, 5], True),
            ("G3, with a complete column, last", [1, NA, 2, 1, 1, 1, 2, NA, 5, 1, 2, 3], True),
            ("G3, with a second constant", [1, NA, 2, 1, 1, 1, 2, NA, 5, 2, 2, 2], False)):
        for method in (s("pearson"), sp):
            r = out("cor", matrix(columns, 3, 4), method=method)
            check(G, name, r if r == "refused" else r[16:],
                  ["Warning: the standard deviation is zero"] if want else "refused")
            if want:
                check(G, name + ", values", r[:16], [
                    "1" if i == j else "NA" for i in range(4) for j in range(4)])
    check(G, "G3, spearman", out("cor", matrix([1, NA, 2, 1, 1, 1, 2, NA, 5], 3, 3), method=sp),
          "refused")
    check(G, "spearman, constant first, then missing",
          out("cor", matrix([1, 1, 1, 1, NA, 2], 3, 2), method=sp), ["1", "NA", "NA", "1"])
    ok = True
    for trial in range(200):
        n = rnd.randint(3, 10)
        a, b = ([rnd.choice((-Inf, -2.0, 0.5, 3.0, Inf)) for _ in range(n)] for _ in "ab")
        for method in (ke, sp):
            ok &= out("cor", dbl(a), dbl(b), method=method) == out(
                "cor", dbl(map(math.atan, a)), dbl(map(math.atan, b)), method=method)
    check(G, "order only: infinite values as their arc tangents", ok, True)
    check(G, "NA goes before infinite", out("cov", c(1, NA, Inf), seq(1, 3)), ["NA"])
    check(G, "sd of number strings", out("sd", chr_(["1", "3"])), ["1.414214"])
    check(G, "sd of a matrix", out("sd", matrix([1, 2, 3, 4], 2, 2)), ["1.290994"])
    check(G, "sd with an infinite value", out("sd", c(1, Inf)), ["NaN"])
    check(G, "use decides over na.rm", out("var", c(1, NA, 3), na_rm=lgl([True]), use=s("all")),
          "Error: missing observations in cov/cor")

    cube = c(1, 2)
    cube.attrs = {"dim": int_([2, 1, 1])}
    pw = s("pairwise")
    for name, x, k in [
            ("a method of three strings", na_frame, {"method": chr_(list(REF))}),
            ("a constant in two pairs, each with its own rows", matrix(
                [1, 1, 1, 2, 1, 2, 3, NA, 3, 1, 2, NA], 4, 3), {"use": pw}),
            ("no columns, pairwise", matrix([], 2, 0), {"use": pw}),
            ("no columns, na.or.complete", frame(), {"use": s("na.or")}),
            ("pairwise, constant with itself", matrix([1, 1, 1], 3, 1), {"use": pw}),
            ("pairwise, infinite with itself", matrix([1, Inf, 2], 3, 1), {"use": pw}),
            ("kendall, constant with itself", matrix([1, 1, 1], 3, 1), {"method": ke}),
            ("kendall, missing with itself", matrix([1, NA, 2], 3, 1), {"method": ke})]:
        check(G, "refused: " + name, out("cor", x, **k), "refused")
    check(G, "no rows, pairwise", out("cor", matrix([], 0, 1), use=pw), "Error: 'x' is empty")
    dated = RVector("double", [1.0, 2.0], {"class": chr_(["Date"])})
    z = RVector("complex", [1j, 2 + 0j])
    for name, call in {
            "G2, logical beside string": (
                "var", frame(a=lgl([True, False, True]), b=chr_("124"))),
            "G2, numeric beside string": ("var", frame(a=c(1.5, 2, 4), b=chr_("124"))),
            "G2, factor beside integer": (
                "var", frame(a=factor([3, 1, 2], "1", "2", "3"), b=seq(1, 3))),
            "G3, constant between missing": (
                "cor", matrix([1, NA, 2, 1, 1, 1, 2, NA, 5], 3, 3)),
            "a variable without any value": ("cor", matrix([NA, NA, 1, 2], 2, 2)),
            "two constants and another": ("cor", matrix([1, 1, 1, 2, 2, 2, 1, 2, 3], 3, 3)),
            "constant matrix beside missing, x and y": (
                "cor", matrix([1, NA, 2], 3, 1), matrix([1, 1, 1], 3, 1)),
            "array of three dimensions": ("cov", cube),
            "matrix as a column": ("cov", frame(a=matrix([1, 2], 2, 1))),
            "columns of different lengths": ("cov", frame(a=c(1, 2), b=c(1, 2, 3))),
            "constant beside missing": ("cor", c(1, 1, 1), c(1, NA, 2)),
            "constant beside infinite": ("cor", c(1, 1, 1), c(1, Inf, 2)),
            "class Date": ("cov", dated, dated),
            "complex without imaginary part": ("sd", RVector("complex", [1 + 0j, 2 + 0j])),
            "complex matrix in var": (
                "var", RVector("complex", [1j, 2 + 0j], {"dim": int_([2, 1])})),
            "complex x with y": ("var", z, seq(1, 2)),
            "na.rm = 1 in var": ("var", seq(1, 10), NULL, c(1)),
            "na.rm = 1 in sd": ("sd", seq(1, 10), c(1)),
            "na.rm a function": ("sd", seq(1, 10), Function()),
            "x of var a function": ("var", Function()),
            "na.rm of length two": ("sd", seq(1, 10), lgl([True, False])),
            "a constant in two pairs, x and y": (
                "cor", c(1, 1, 1), matrix([1, 2, 3, 3, 1, 2], 3, 2)),
            "var, string y": ("var", seq(1, 2), chr_(["1", "2"])),
            "var, failing string column": ("var", frame(a=chr_(["1", "x"]))),
            "var, factor column, codes not labels": ("var", frame(a=factor([1, 2], "10", "20"))),
            "no columns, everything": ("cor", matrix([], 2, 0))}.items():
        check(G, "refused: " + name, out(*call), "refused")
    for name, call, k in [
            ("sd of a factor", ("sd", factor([1, 2], "a", "b")), {}),
            ("method unknown", ("cor", seq(1, 3), seq(1, 3)), {"method": s("foo")}),
            ("method empty", ("cor", seq(1, 3), seq(1, 3)), {"method": s("")}),
            ("na.rm = NA", ("var", seq(1, 3)), {"na_rm": lgl([None])}),
            ("method a function", ("cor", seq(1, 2), seq(1, 2)), {"method": Function()}),
            ("method a function, cov", ("cov", seq(1, 2), seq(1, 2)), {"method": Function()}),
            ("method a list", ("cor", seq(1, 2), seq(1, 2)), {"method": RList([s("p"), s("k")])}),
            ("method numbers", ("cor", seq(1, 2), seq(1, 2)), {"method": seq(1, 2)}),
            ("method NULL", ("cor", seq(1, 2), seq(1, 2)), {"method": NULL}),
            ("use a function", ("cor", seq(1, 2), seq(1, 2)), {"use": Function()}),
            ("x a function", ("cor", Function(), seq(1, 2)), {}),
            ("y a function", ("cor", seq(1, 2), Function()), {}),
            ("no x", ("var",), {}), ("x NULL", ("cor", NULL, seq(1, 3)), {}),
            ("complex", ("cor", z, z), {})]:
        check(G, "error: " + name, out(*call, **k)[:7], "Error: ")


def times():
    rnd = random.Random(3)
    for n in (1000, 100000):
        a, b = (dbl([rnd.gauss(0, 1) for _ in range(n)]) for _ in "ab")
        for method in REF:
            t = time.perf_counter()
            run("cor", a, b, method=s(method))
            print("time: cor, %s, n = %d: %.3f s" % (method, n, time.perf_counter() - t))
    a = dbl([rnd.choice((1e308, 5e-324, 1.0)) * rnd.random() for _ in range(10000)])
    t = time.perf_counter()
    run("var", a)
    print("time: var, widest range of exponents, n = 10000: %.3f s" % (time.perf_counter() - t))


seen = set()
for source in (cases, cases_2):
    for number, got, want in source():
        seen.add(number)
        group = "cases that wait for data, the rest of the program" if number in WAIT else "recorded cases"
        check(group, number, got, want)
answers()
examples()
own()
assert seen | set(WAIT) == set(range(1, 71))
good = len(passed.get("recorded cases", ()))
print("Recorded cases: 70. Pass %d, differ %d, to be run with Rill's own data %d." % (
    good, 70 - len(WAIT) - good, len(WAIT)))
for number, data in WAIT.items():
    print("   to be run with Rill's own data: case %d, %s" % (number, data))
for group in ("cases that wait for data, the rest of the program", "ANSWERS.md", "help pages",
              "own choices"):
    good, bad = len(passed.get(group, ())), len(failed.get(group, ()))
    print("%s: %d pass out of %d" % (group, good, good + bad))
if "--times" in sys.argv:
    times()
sys.exit(bool(failed))
