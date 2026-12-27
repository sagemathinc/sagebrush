"""Checks spread.py (run by test/rill-stats.test.ts): every case of CASES.md and CASES-2.md, the examples of the help pages, our own choices.

Values are compared as printed (7 significant digits, or the decimals shown). A case counts as
passed only if everything in it agrees, warnings and message texts included. A case that needs
data we don't have (WAIT) is never counted as passed: it is to be run with Rill's own data."""
import math
import random
import sys
import time
from fractions import Fraction as F

import rill_stub as V_stub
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


def before_error(f, *a, **k):
    """The error's message and the warnings given before it."""
    sess, formals = V_stub.Session(), V_stub.FORMALS[f].formals
    given = {**dict(zip(formals, a)), **{n.replace("_", "."): v for n, v in k.items()}}
    try:
        V_stub.BUILTINS[f](sess, f, [(n, given[n]) for n in formals if n in given])
    except RError as e:
        return e.message, [m for m, _ in sess.warnings]
    except NotSupported as e:
        return "refused: " + str(e), []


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
    first = next(iter(cols.values()), None)
    rows = 0 if first is None else first.attrs["dim"].data[0] if (getattr(first, "attrs", None) or {}).get(
        "dim") else len(getattr(first, "data", ()))
    if isinstance(first, RList) and "row.names" in (first.attrs or {}):
        rows = abs((first.attrs["row.names"].data or [0])[-1])
    return RList(cols.values(), {"names": chr_(cols), "class": chr_(["data.frame"]),
                                 "row.names": int_([None, -rows] if rows else [])})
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


# ---- CASES-2.md ----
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
    for name, columns in (
            ("G3, with a complete column, first", [3, 1, 2, 1, NA, 2, 1, 1, 1, 2, NA, 5]),
            ("G3, with a complete column, last", [1, NA, 2, 1, 1, 1, 2, NA, 5, 1, 2, 3]),
            ("G3, with a second constant", [1, NA, 2, 1, 1, 1, 2, NA, 5, 2, 2, 2])):
        for method in (s("pearson"), sp):
            r = out("cor", matrix(columns, 3, 4), method=method)
            check(G, name, r, ["1" if i == j else "NA" for i in range(4) for j in range(4)]
                  + ["Warning: the standard deviation is zero"])
    check(G, "G3, spearman", out("cor", matrix([1, NA, 2, 1, 1, 1, 2, NA, 5], 3, 3), method=sp),
          ["1", "NA", "NA", "NA", "1", "NA", "NA", "NA", "1", "Warning: the standard deviation is zero"])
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
    ZERO, COERCED = "Warning: the standard deviation is zero", "Warning: NAs introduced by coercion"
    A = "asked, lists a to x"
    three = matrix([1, 2, 4, 3, 1, 2], 3, 2)
    for name, x, k, want in [
            ("all methods in order", three, {"method": chr_(["pearson", "kendall", "spearman"])}, ["1", "-0.3273268", "-0.3273268", "1"]),
            ("a constant in two pairs, each with its own rows", matrix(
                [1, 1, 1, 2, 1, 2, 3, NA, 3, 1, 2, NA], 4, 3), {"use": pw},
             ["1", "NA", "NA", "NA", "1", "-0.5", "NA", "-0.5", "1", ZERO]),
            ("no columns, pairwise", matrix([], 2, 0), {"use": pw}, "Error: 'x' is empty"),
            ("no columns, na.or.complete", frame(), {"use": s("na.or")}, []),
            ("pairwise, constant with itself", matrix([1, 1, 1], 3, 1), {"use": pw}, ["NA", ZERO]),
            ("pairwise, infinite with itself", matrix([1, Inf, 2], 3, 1), {"use": pw}, ["NaN"]),
            ("kendall, constant with itself", matrix([1, 1, 1], 3, 1), {"method": ke}, ["1"]),
            ("kendall, missing with itself", matrix([1, NA, 2], 3, 1), {"method": ke}, ["1"]),
            ]:
        check(A, name, out("cor", x, **k), want)
    check(G, "no rows, pairwise", out("cor", matrix([], 0, 1), use=pw), "Error: 'x' is empty")
    dated = RVector("double", [1.0, 2.0], {"class": chr_(["Date"])})
    z = RVector("complex", [1j, 2 + 0j])
    def ts(*v):
        return RVector("double", c(*v).data, {"class": chr_(["ts"]), "tsp": dbl([1, len(v), 1])})
    for name, call, want in [
            ("logical beside string", ("var", frame(a=lgl([True, False, True]), b=chr_("124"))),
             ["NA", "NA", "NA", "2.333333", COERCED]),
            ("factor by its labels", ("var", frame(a=factor([1, 3, 2], "10", "20", "30"))), ["100"]),
            ("text column that fails", ("var", frame(a=chr_(["1", "x", "4"]))), ["NA", COERCED]),
            ("constant between missing", ("cor", matrix([1, NA, 2, 1, 1, 1, 2, NA, 5], 3, 3)),
             ["1", "NA", "NA", "NA", "1", "NA", "NA", "NA", "1", ZERO]),
            ("a variable without any value", ("cor", matrix([NA, NA, 1, 2], 2, 2)), ["1", "NA", "NA", "1"]),
            ("two constants and another", ("cor", matrix([1, 1, 1, 2, 2, 2, 1, 2, 3], 3, 3)),
             ["1", "NA", "NA", "NA", "1", "NA", "NA", "NA", "1", ZERO]),
            ("constant beside missing, x and y", ("cor", c(1, 1, 1), c(1, NA, 2)), ["NA"]),
            ("constant beside infinite", ("cor", c(1, 1, 1), c(1, Inf, 3)), ["NA", ZERO]),
            ("array of three dimensions", ("var", cube), ["0.5"]),
            ("Date in cov", ("cov", dated, dated), "Error: 'x' must be numeric"),
            ("Date in var", ("var", dated), ["0.5"]),
            ("complex without imaginary part", ("sd", RVector("complex", [1 + 0j, 2 + 0j])), ["0.7071068"]),
            ("complex x with y", ("var", z, seq(1, 2)), ["1", "Warning: imaginary parts discarded in coercion"]),
            ("na.rm = 1 in var", ("var", seq(1, 10), NULL, c(1)), ["9.166667"]),
            ("na.rm = 1 in sd", ("sd", c(1, NA, 3), c(1)), ["1.414214"]),
            ("na.rm as text", ("sd", c(1, NA, 3), s("T")), ["1.414214"]),
            ("na.rm a function", ("sd", seq(1, 10), Function()), "Error: na.rm has to be TRUE or FALSE"),
            ("na.rm of length two", ("sd", seq(1, 10), lgl([True, False])),
             "Error: na.rm has to be TRUE or FALSE"),
            ("x of var a function", ("var", Function()),
             "Error: var() needs numbers, or what can be turned into numbers"),
            ("text as y", ("var", seq(1, 3), chr_("124")), ["1.5"]),
            ("no columns", ("cor", matrix([], 2, 0)), []),
            ("the text NA is lost, a blank isn't", ("sd", chr_(["1", "NA"])), ["NA", COERCED]),
            ("a blank", ("sd", chr_(["1", ""])), ["NA"])]:
        check(A, name, out(*call), want)
    TEXT = "Warning: NAs introduced by coercion"
    clock = moment([70, 70], [0, 5])
    for name, t in (("infinite", moment([70, NA], [0, Inf])), ("short components", moment([70], [0, 5])),
                    ("no components", RList([dbl([0])] * 2, {"class": chr_(["POSIXlt", "POSIXt"])}))):
        check(G, "refused: a POSIXlt column, " + name, out("var", frame(a=c(1, 2), t=t)), "refused")
    check(G, "refused: POSIXlt beside a list", out("var", frame(t=clock, z=RList([c(1), c(2)]))), "refused")
    check(A, "a POSIXlt column in cov", out("cov", frame(a=c(1, 2), t=clock)), "Error: 'x' must be numeric")
    r = run("var", frame(a=seq(1, 3), m=matrix([1, 2, 4, 3, 1, 2], 3, 2)))[0]
    check(A, "a matrix as a column", r.attrs["dimnames"].data[0].data, ["a", "m.1", "m.2"])
    check(G, "refused: columns of different lengths", out("cov", frame(a=c(1, 2), b=c(1, 2, 3))), "refused")
    for name, call, k in [
            ("sd of a factor", ("sd", factor([1, 2], "a", "b")), {}),
            ("method unknown", ("cor", seq(1, 3), seq(1, 3)), {"method": s("foo")}),
            ("method empty", ("cor", seq(1, 3), seq(1, 3)), {"method": s("")}),
            ("na.rm = NA", ("var", seq(1, 3)), {"na_rm": lgl([None])}),
            ("method a function", ("cor", seq(1, 2), seq(1, 2)), {"method": Function()}),
            ("method a function, cov", ("cov", seq(1, 2), seq(1, 2)), {"method": Function()}),
            ("method a list", ("cor", seq(1, 2), seq(1, 2)), {"method": RList([s("p"), s("k")])}),
            ("method numbers", ("cor", seq(1, 2), seq(1, 2)), {"method": seq(1, 2)}),
            ("use a function", ("cor", seq(1, 2), seq(1, 2)), {"use": Function()}),
            ("x a function", ("cor", Function(), seq(1, 2)), {}),
            ("y a function", ("cor", seq(1, 2), Function()), {}),
            ("no x", ("var",), {}), ("x NULL", ("cor", NULL, seq(1, 3)), {}),
            ("complex", ("cor", z, z), {})]:
        check(G, "error: " + name, out(*call, **k)[:7], "Error: ")


def moment(year, sec):
    """A POSIXlt value, as far as variance.py looks at it."""
    return RList([dbl(sec), int_(year)], {"names": chr_(["sec", "year"]), "class": chr_(["POSIXlt", "POSIXt"])})




def types_first():
    """Rows 126, 127: a frame without names; objects that have no attributes at all."""
    class Bare:
        pass

    B_ = "types first"
    for f, a in (("var", 1), ("cor", 1), ("cov", 2)):
        for d in (frame(a=Bare()), RList([Bare()], {"class": chr_(["data.frame"])}), frame(a=c(1, 2), b=Bare())):
            check(B_, "a function as a column", out(f, *[d, c(1, 2)][:a]), "refused")
    d = RList([c(1, 2, 3, 4), matrix([1, 2, 5, 3, 4, 3, 2, 1], 4, 2)],
              {"class": chr_(["data.frame"]), "row.names": int_([1, 2, 3, 4])})
    check(B_, "matrix in a frame without names", out("var", d)[:6], "Error:")
    d = RList([c(1, 2, 3, 4), c(2, 1, 4, 3)], d.attrs)
    check(B_, "frame without names", out("cor", d), ["1", "0.6", "0.6", "1"])
    x, bare = c(1, 2, 4), Bare()
    for f, a, k in (("sd", (bare,), {}), ("sd", (x, bare), {}), ("var", (bare,), {}), ("var", (x, bare), {}),
                    ("var", (x, x, bare), {}), ("var", (x,), {"use": bare}), ("cor", (bare, x), {}), ("cor", (x, bare), {}),
                    ("cor", (x, x), {"use": bare}), ("cov", (x, x), {"method": bare}), ("cor", (x, x), {"use": RList([bare])})):
        check(B_, f, out(f, *a, **k)[:6], "Error:")
    check(B_, "lists", [out("sd", RList([bare])), out("var", frame(a=RList([bare, bare])))], ["refused"] * 2)


def round_15():
    """Rows 143 to 155, with what R printed for lists zg and zh of asked/."""
    G, E, N, W = "round 15, lists zg to zj", "Error:", "NA", "Warning: NAs introduced by coercion"
    I = "Warning: imaginary parts discarded in coercion"
    def of(v, *cls, **attrs):
        if "difftime" in cls:
            attrs = {"units": s("days"), **attrs}
        return RVector(v.type, v.data, {**{k: a for k, a in attrs.items() if a is not None}, "class": chr_(cls)})
    def beside(v, **more):
        return frame(b=c(5, 3, 9), a=v, **more)
    def kind(*a, **k):      # an error as "Error:", else as shown
        r = out(*a, **k)
        return E if isinstance(r, str) and r.startswith(E) else r
    txt, tna, tbad, cpl, cpi = chr_(["1", "3", "4"]), chr_(["1", None, "4"]), chr_(["1", None, "x"]), RVector(
        "complex", [1 + 0j, 3 + 0j, 4 + 0j]), RVector("complex", [1 + 2j, 3 + 0j, 4 + 0j])
    yes, whole, y = lgl([True, False, True]), int_([1, 3, 4]), c(5, 3, 9)
    v, full = "2.333333", ["9.333333", "2.333333", "2.333333", "2.333333"]
    lost, sevens = ["9.333333", N, N, N], chr_(["7", "8", "3"])
    for cls in (["Date"], ["POSIXct", "POSIXt"], ["difftime"]):
        t = lambda x: of(x, *cls)
        check(G, "zg-V, text", [kind("sd", t(txt)), kind("var", t(txt)), kind("var", y, t(txt)), kind("cor", t(txt), y),
              kind("cor", y, t(txt), method=s("spearman")), kind("sd", t(tna)), kind("sd", t(tna), na_rm=lgl([True])), kind("sd", t(tbad)),
              kind("var", t(chr_(["2024-01-05", "2024-01-09"]))), kind("sd", t(chr_([]))), kind("sd", t(chr_(["1", "3"])))],
              [["1.527525"], [v], [v], E, E, [N], ["2.12132"], [N, W], [N, W], [N], ["1.414214"]])
        check(G, "zg-F, text", [kind("var", beside(t(txt))), kind("cor", beside(t(txt))), kind("var", beside(t(tna))), kind("var", beside(t(tbad))),
              kind("var", beside(t(txt), s=RList([c(1), c(2), c(7)]))), kind("var", beside(RList([t(s("1")), c(2), c(7)])))],
              [full, E, lost, lost + [W], "refused", "refused"])
        check(G, "zg-V, complex and logical", [kind("sd", t(cpi)), kind("var", t(cpl)), kind("cor", t(cpl), y), kind("sd", t(yes)), kind("cor", t(yes), y),
              kind("cor", t(lgl([True, False])), c(3, 1)), kind("cov", t(yes), y, method=s("kendall")), kind("var", beside(RList([t(lgl([True])), c(2), c(7)])))],
              [["1.527525", I], [v], E, ["0.5773503"], ["0.7559289"], ["1"], ["4"], "refused"])
        check(G, "against: numbers", [kind("var", t(whole)), kind("cor", t(whole), y), kind("var", beside(t(whole))), kind("cov", beside(t(whole)))],
              [[v], E, lost + [W], E])
    for f, x in (("var", yes), ("cor", yes), ("var", cpi), ("cov", cpl)):
        for cls in (["Date"], ["POSIXct", "POSIXt"]):
            check(G, "row 145: refused", out(f, beside(of(x, *cls))), "refused")
    dt = lambda x, **a: of(x, "difftime", **a)
    check(G, "zg-F with T", [kind("var", beside(dt(yes))), kind("var", beside(dt(cpi))), kind("cor", beside(dt(cpl))), kind("var", beside(dt(yes), s=sevens))[3:5]],
          [["9.333333", "1.333333", "1.333333", "0.3333333"], full + [I], E, [N, N]])
    lt = of(c(1, 3, 4), "POSIXlt", "POSIXt")
    check(G, "zh-Q", [out("sd", lt), out("var", lt), out("cor", lt, y)[0][:3], out("var", beside(lt))], ["refused", [v], "'x", "refused"][:2] + [out("cor", c(1, 3, 4), y)[0][:3], "refused"])

    def bare(rows, as_frame):
        return RList([], {"names": chr_([]), "class": chr_(["data.frame"]), "row.names": int_([None, -rows])}) if as_frame else RVector(
            "double", [], {"dim": int_([rows, 0])})
    huge = 2 ** 31 - 1
    for x in (matrix([], 0, huge), matrix([], 0, 40000)):
        check(G, "row 149", [out(f, x) for f in ("var", "cov", "cor")], ["refused"] * 3)

    for name in ("roman", "hexmode", "octmode", "object_size"):
        x = of(c(1, 5, 10), name)
        check(G, "zi-C", [kind("var", beside(x, s=sevens)), kind("var", beside(x)), kind("cor", beside(x, s=sevens)), kind("sd", x)],
              ["refused", ["9.333333", "9.666667", "9.666667", "20.33333"], E, ["4.50925"]])
    four, gap = c(3, 1, 2, 7), c(4, None, 3, 5)
    drops = ("complete.obs", "na.or.complete", "pairwise.complete.obs")
    for name in ("roman", "hexmode", "octmode", "numeric_version"):
        lone, wide = of(gap, name), of(c(4, None, 3, 5), name, dim=int_([4, 1]))
        for m in ("spearman", "kendall"):
            for use in drops:
                check(G, "row 154", [out("cor", wide, four, use=s(use), method=s(m)), out("cor", four, wide, use=s(use), method=s(m)),
                      out("cor", wide, use=s(use), method=s(m))], ["refused"] * 3)
                check(G, "row 154, against", kind("cor", lone, four, use=s(use), method=s(m)),
                      "refused" if name == "numeric_version" else kind("cor", gap, four, use=s(use), method=s(m)))
            check(G, "row 154, against", kind("cor", wide, four, method=s(m)), kind("cor", matrix([4, None, 3, 5], 4, 1), four, method=s(m)))
        check(G, "row 154, against", kind("cor", wide, four, use=s("complete.obs")), kind("cor", matrix([4, None, 3, 5], 4, 1), four, use=s("complete.obs")))
    check(G, "row 154, difftime", [out("cov", y, of(yes, "difftime", units=None), method=s("kendall")), out("cov", y, of(yes, "difftime", units=s("days")), method=s("kendall"))],
          ["refused", ["4"]])
    for x in (whole, c(4, 1, 3.5), yes):
        check(G, "row 155", [out(f, beside(of(x, "difftime", units=None))) for f in ("var", "cor", "cov")], ["refused"] * 3)
        check(G, "row 155, against", [out("var", of(x, "difftime", units=None)), out("sd", of(x, "difftime", units=None))], [out("var", x), out("sd", x)])
    for name in ("noquote", "AsIs", "table", "ts", "mine"):
        check(G, "zi-C, against", kind("var", beside(of(c(1, 5, 10), name), s=sevens))[:3], ["9.333333", "9.666667", "-8"])


def round_14():
    """Rows 139 to 142, with what R printed for lists zd and ze of asked/."""
    G, E = "round 14, lists zd and ze", "Error:"
    def rows(names, *cols):
        return RList([c(*v) for v in cols], {"names": chr_(["a", "b"][:len(cols)]), "class": chr_(["data.frame"]),
                                             "row.names": names})
    two, three, k = ([1, 2], [5, 3]), ([1, 2, 4], [5, 3, 9]), {"use": s("complete.obs"), "method": s("spearman")}
    want2 = [["0.5", "-1", "-1", "2"], ["1", "-1", "-1", "1"], ["1", "-1", "-1", "1"]]
    def got(d):
        return [out("var", d), out("cor", d), out("cor", d, **k)]
    for names in (chr_([None, "x"]), chr_([None, None]), chr_(["a", None]), chr_(["a", "b"]), int_([3, None]), int_([5, 7]),
                  int_([None, 2]), int_([None, -2]), dbl([None, 2.0]), dbl([None, -2.0]), dbl([NaN, 2.0]), dbl([NaN, -2.0]),
                  dbl([None, 2.5]), dbl([None, -2.5]), dbl([None, -2.999])):
        check(G, "zd-A0 to A2, A7 to A14, A30; ze-A7", got(rows(names, *two)), want2)
        d = rows(names, *two)
        outer = RList([c(4, 9), d], {"names": chr_(["q", "z"]), "class": chr_(["data.frame"]), "row.names": int_([None, -2])})
        check(G, "zd-B0 to B2, B4: inside a frame", [out("var", outer), out("cor", c(1, 5), outer)],
              [["12.5", "2.5", "-5", "2.5", "0.5", "-1", "-5", "-1", "2"], ["1", "1", "-1"]])
        check(G, "as y", out("cor", c(1, 5), d), ["1", "-1"])
    for names in (chr_([None, "x", "y"]), chr_(["x", None, "y"]), chr_([None, None, "y"]), int_([None, 2, 3]), int_([None, -3]), int_([None, 3])):
        check(G, "zd-C0 to C4", [out("var", rows(names, *three)), out("cor", rows(names, *three))],
              [["2.333333", "3.666667", "3.666667", "9.333333"], ["1", "0.7857143", "0.7857143", "1"]])
    for names in (int_([None, None]), dbl([None, None]), dbl([None, NaN]), dbl([None, Inf]), dbl([None, -Inf]), dbl([None, 1e10]), dbl([None, -2.0 ** 31])):
        for f, a in (("var", (rows(names, *two),)), ("cor", (rows(names, *two),)), ("cov", (c(1, 5), rows(names, *two))), ("cor", (RList([c(4, 9), rows(names, *two)], rows(int_([1, 2]), *two).attrs),))):
            check(G, "zd-A3, A5, A6, A15 to A17", out(f, *a)[:6], E)
    for names in (int_([None, 0]), dbl([None, 0.5]), chr_([]), int_([])):
        check(G, "zd-A18, A35, A36, ze-A8: no rows", [out("var", rows(names, [], [])), out("cor", rows(names, [], []))], [["NA"] * 4] * 2)
    for names in (lgl([None, None]), lgl([None, True]), lgl([True, False]), RVector("complex", [None, 2 + 0j]), RList([dbl([None]), int_([2])]),
                  RList([s("a"), s("b")]), factor([1, 2], "u", "v"), factor([None, 1], "v"), dbl([1.5, 2.5]), dbl([1, 2]), dbl([2, None]), dbl([]), Function()):
        check(G, "zd-A4, A20 to A28, A31, A40; ze", got(rows(names, *two)), ["refused"] * 3)
    for v, plain in ((c(1, 2, 4), "1.527525"), (matrix([1, 2, 4, 3, 9, 5], 3, 2), "2.828427"), (chr_(["1", "2"]), "0.7071068")):
        for names in (None, int_([1, 2, 3]), int_([None, -3])):
            x = RVector(v.type, v.data, dict(v.attrs or {}, **{"class": chr_(["data.frame"])}, **({} if names is None else {"row.names": names})))
            check(G, "zd-D: no list", [out("var", x), out("cor", x), out("cov", x, c(2, 1, 5)), out("cor", c(2, 1, 5), x), out("var", c(2, 1, 5), x),
                                       out("var", RList([c(1, 2, 4), x], rows(int_([1, 2, 3]), *three).attrs))], ["refused"] * 6)
            check(G, "zd-D: sd", out("sd", x), [plain])


def round_16():
    """ANSWERS.md, after round 15, point by point: rows 156 to 165."""
    G = "round 16, points 1 to 9"
    ZERO, LOST = "Warning: the standard deviation is zero", "Warning: NAs introduced by coercion"
    IMAG = "Warning: imaginary parts discarded in coercion"
    ranks, T = (s("kendall"), s("spearman")), lgl([True])
    every = [s(m) for m in REF]
    uses = {u: s(u) for u in V.USES}
    warned = lambda *a, **k: [w for w in out(*a, **k) if w.startswith("Warning")]
    eye = lambda n: ["1" if i == j else "NA" for i in range(n) for j in range(n)]

    # 1: at most one warning, and none without a constant column
    flat3 = [1, 1, 1, 1, 2, 2, 2, 2, 5, 5, 5, 5, 3, 1, 2, 7]
    rnd = random.Random(16)
    for m in every:
        for u in uses.values():
            check(G, "1, three constants", warned("cor", matrix(flat3, 4, 4), use=u, method=m), [ZERO])
            check(G, "1, x and y", warned("cor", matrix(flat3, 4, 4), matrix(flat3, 4, 4), use=u, method=m), [ZERO])
            check(G, "1, none", warned("cor", matrix([1, 2, 3, 4, 2, 2, 5, 1], 4, 2), use=u, method=m), [])
        for name, columns, want in (("case 57", [1, 1, 1, 1, NA, 2, 3, 1, 2], [ZERO]), ("case 58", [1, 1, 1, 1, NA, 2], []),
                                    ("case 59", [1, NA, 2, 1, 1, 1], [ZERO]), ("case 68", [1, 1, 1, 1, 2, 3], [ZERO])):
            check(G, "1, " + name, warned("cor", matrix(columns, 3, len(columns) // 3), method=m), want)
        for _ in range(100):        # no constant column among the values used: never a warning
            a, b = ([rnd.choice((NA, 1.0, 2.0, 3.0)) for _ in range(6)] for _ in "ab")
            if len(set(a) - {NA}) > 1 and len(set(b) - {NA}) > 1:
                check(G, "1, no constant", warned("cor", matrix(a + b, 6, 2), method=m), [])
    # 2: a column with itself, ranks by pairs
    pw = uses["pairwise.complete.obs"]
    for m in ranks:
        check(G, "2", [out("cor", matrix(v, len(v), 1, ["a"]), use=pw, method=m) for v in (
            [3, 1, 2], [3, NA, 2], [2, 2, 2], [2, NA, 2], [2, NA, NA], [NA, NA], [5], [1, Inf])],
            [["1"], ["1"], ["NA", ZERO], ["NA", ZERO], ["NA"], ["NA"], ["NA"], ["1"]])
        check(G, "2, with another", out("cor", matrix([3, 1, 2, 2, 2, 2], 3, 2), use=pw, method=m), ["1", "NA", "NA", "NA", ZERO])
        check(G, "2, data frame", out("cor", frame(a=seq(1, 4)), use=pw, method=m), ["1"])
    # 3: one row
    one, gap = matrix([1, 2], 1, 2, "ab"), matrix([1, NA], 1, 2, "ab")
    for f in ("cov", "cor"):
        for m in every:
            for n, u in uses.items():
                if f == "cov" and u is pw and m is not every[0]:
                    continue
                for x in (one, frame(a=c(1), b=c(2))):
                    r, warnings = run(f, x, use=u, method=m)
                    check(G, "3", (r.data, r.attrs["dim"].data, [d.data for d in r.attrs["dimnames"].data], warnings),
                          ([NA] * 4, [2, 2], [["a", "b"]] * 2, []))
                r = run(f, one, c(3), use=u, method=m)[0]
                check(G, "3, with y", (r.data, r.attrs["dimnames"].data[0].data), ([NA] * 2, ["a", "b"]))
                check(G, "3, missing", out(f, gap, use=u, method=m), {
                    "all.obs": "Error: missing observations in cov/cor", "complete.obs": "Error: no complete element pairs"}.get(n, ["NA"] * 4))
    # 4: numbers of rows
    unequal = ("incompatible dimensions", [])
    def ts(v, *tsp, **more):
        return RVector("double", c(*v).data, {"class": chr_(["ts"]), **({"tsp": dbl(tsp)} if tsp else {}), **more})
    for m in every:
        for u in uses.values():
            for f in ("cov", "cor"):
                for x, y in ((seq(1, 3), seq(1, 4)), (c(1), seq(1, 4)), (seq(1, 4), c(1)), (c(1, NA, 3, 4), seq(1, 2)), (c(), seq(1, 3)), (seq(1, 3), c()),
                             (matrix([1, 2, 3, 4], 2, 2), seq(1, 3)), (seq(1, 4), frame(a=c(1, 2))), (ts([1, 2, 3], 1, 3, 1), ts([1, NA], 1, 2, 1)),
                             (matrix([], 0, 2), seq(1, 2)), (matrix([], 3, 0), seq(1, 2)),
                             (RVector("double", [1.0, 2.0], {"class": chr_(["numeric_version"])}), seq(1, 3))):
                    check(G, "4", before_error(f, x, y, use=u, method=m), unequal)
    for u in uses.values():
        for x, y in ((chr_(["1", "x"]), seq(1, 3)), (seq(1, 3), chr_(["1", "x"])), (RVector("complex", [1j, 2 + 0j]), seq(1, 3)), (frame(a=chr_(["x", "y"])), seq(1, 3))):
            check(G, "4, no warning before it", before_error("var", x, y, use=u), unequal)
    # 5: time series
    a, b = [1, NA, 3, 5, 2, 8], [2, 6, 1, NA, 4, 9]
    drops = (uses["complete.obs"], uses["na.or.complete"])
    for f in ("cov", "cor"):
        for m in ranks:
            for u in drops:
                plain = out(f, c(*a), c(*b), use=u, method=m)
                A, B = ts(a, 2, 7, 1), ts(b, 2, 7, 1)
                check(G, "5, like plain vectors", [out(f, x, y, use=u, method=m) for x, y in (
                    (A, B), (A, c(*b)), (c(*a), B), (ts(a), c(*b)), (c(*a), ts(b)), (ts(a, 2, 7, 1), RVector("double", c(*b).data, {"class": chr_(["ts"]), "tsp": int_([2, 7, 1])})))],
                    [plain] * 6)
                check(G, "5, a frame of series is no series", out(f, frame(q=A), frame(r=ts(b, 3, 8, 1)), use=u, method=m), plain)
                wide = lambda **k: RVector("double", c(*a, *b).data, {"dim": int_([6, 2]), "class": chr_(["mts", "ts"]), **k})
                check(G, "5, x alone", [out(f, wide(tsp=dbl([1, 6, 1])), use=u, method=m), out(f, wide(), use=u, method=m)], [out(f, matrix(a + b, 6, 2), use=u, method=m)] * 2)
                for other in ((3, 8, 1), (2, 7, 1 + 1e-9), (2 + 1e-12, 7, 1), (2, 7.5, 1), (), (2, 7), (2, NA, 1), (2, NaN, 1), (2, Inf, 1), (2, 7, 0), (2, 7, -1)):
                    check(G, "5, other times", [out(f, A, ts(b, *other), use=u, method=m), out(f, ts(a, *other), B, use=u, method=m)], ["refused"] * 2)
                for bad in ((), (2, 7), (2, NaN, 1), (2, Inf, 1), (2, 7, 0)):
                    check(G, "5, the same unusable times", out(f, ts(a, *bad), ts(b, *bad), use=u, method=m), "refused")
                for tsp in (NULL, chr_(["2", "7", "1"]), RList([c(2), c(7), c(1)])):
                    check(G, "5, tsp of another type", out(f, A, ts(b, tsp=tsp), use=u, method=m), "refused")
        for m in every:
            for n, u in uses.items():
                if u in drops and m is not every[0]:
                    continue
                check(G, "5, others don't look", out(f, ts(a, 2, 7, 1), ts(b, 9, 14, 1), use=u, method=m), out(f, c(*a), c(*b), use=u, method=m))
    try:
        run("cor", ts(a, 2, 7, 1), ts(b, 3, 8, 1), use=drops[0], method=ranks[0])
    except NotSupported as e:
        check(G, "5, the advice", "ts.intersect()" in str(e) and "plain vectors" in str(e), True)
    # 6: a list as a column, 9: sd of a list
    three = RList([c(1), c(2), c(4)])
    inner = frame(p=c(1, 2, 3), q=three)
    for d in (frame(a=c(1, 2, 3), z=three), frame(a=chr_("123"), z=three), frame(a=c(1, 2, 3), z=inner), frame(z=RList([])), frame(z=frame(q=RList([])))):
        check(G, "6", [out("var", d), out("var", d, use=uses["complete.obs"]), out("var", seq(1, 3), d)], ["refused"] * 3)
        check(G, "9", out("sd", d), "refused")
    check(G, "6, cov and cor", [out(f, frame(a=c(1, 2, 3), z=three)) for f in ("cov", "cor")], ["Error: 'x' must be numeric"] * 2)
    check(G, "9", [out("sd", x, **k) for x in (three, RList([]), RList([c(1, 2), c(3)]), RList([s("a")]), frame(), frame(a=c(1, 2, 3)), moment([70, 71], [0, 5])) for k in ({}, {"na_rm": T})], ["refused"] * 14)
    check(G, "9, no list", [out("sd", NULL), out("sd", NULL, na_rm=T), out("sd", Function())[:6]], [["NA"], ["NA"], "Error:"])
    # 7: numbers beside text, exactly
    texts, numbers = chr_("1247"), [1 / 3, 2 / 3, 0.1 + 0.2, 12345678.901234567]
    r = run("var", frame(a=dbl(numbers), b=texts))[0].data
    want = run("cov", matrix(dbl(numbers + [1.0, 2.0, 4.0, 7.0]), 4, 2))[0].data
    check(G, "7, exact", r, want)
    for v in (dbl(numbers), int_([5, 3, 9, 1]), dbl([1e300, 1e-300, 2.0, -5e-324]), dbl([1.0, None, 3.0, 4.0]), dbl([1.0, NaN, 3.0, 4.0]), dbl([1.0, Inf, 3.0, 4.0])):
        for other in (texts, factor([1, 2, 3, 3], "2", "5", "9")):
            for u in uses.values():
                plain = c(1, 2, 4, 7) if other is texts else c(2, 5, 9, 9)
                check(G, "7, like a number column", out("var", frame(a=v, b=other), use=u), out("var", frame(a=v, b=plain), use=u))
    check(G, "7, beside a factor that is no number", out("var", frame(a=c(1.5, 2, 4), g=factor([1, 3, 2], "u", "v", "w"))), ["1.75", "NA", "NA", "NA", LOST])
    date = RVector("double", [1.0, 2.0, 4.0, 5.0], {"class": chr_(["Date"])})
    for v in (lgl([True, False, True, True]), date, RVector("complex", [1 + 0j, 2j, 3 + 0j, 1 + 0j])):
        check(G, "7, still NA", out("var", frame(a=v, b=texts, n=c(1, 2, 3, 5))), ["NA"] * 4 + ["7", "4.5"] + ["NA", "4.5", "2.916667"] + [LOST])
    # 8: several columns in one
    bools = lambda n: matrix(lgl([True, False, True, True] * n), 4, n)
    zdiff = matrix(RVector("complex", [1j, 2 + 0j, 3 + 0j, 1 + 0j] * 2), 4, 2)
    zdiff.attrs.update({"class": chr_(["difftime"]), "units": s("days")})
    dates = lambda n: RVector("double", [float(i) for i in range(4 * n)], {"dim": int_([4, n]), "class": chr_(["Date"])})
    flags = frame(p=lgl([True, False, True, True]), q=lgl([False, False, True, True]))
    for wide in (bools(2), zdiff, flags, dates(2)):
        check(G, "8, beside text", [out("var", frame(b=texts, m=wide)), out("var", frame(m=wide, b=factor([1, 1, 2, 2], "1", "2")))], ["refused"] * 2)
    check(G, "8, times without text", out("var", frame(a=c(1, 2, 3, 4), m=dates(2))), "refused")
    check(G, "8, against: one column", out("var", frame(b=texts, m=bools(1))), ["7", "NA", "NA", "NA", LOST])
    check(G, "8, against: no text", len(out("var", frame(b=c(1, 2, 3, 4), m=bools(2)))), 9)
    # the kinds of loss, one warning for each argument
    z = lambda *v: RVector("complex", [complex(t) for t in v])
    check(G, "ra-E1", [out("var", z(1j, 2), z(1, 3j)), out("var", chr_("x2"), chr_("y3")), out("var", chr_(["x", "y", "3"]), z(1j, 2, 3))],
          [["-1", IMAG, IMAG], ["NA", LOST, LOST], ["NA", LOST, IMAG]])
    # list ra, the rest: POSIXlt columns, frames without names
    clock = moment([70, NA, 70], [0, NA, 0])
    check(G, "ra-A1 to A4", [out("var", frame(a=c(1, 2, 4), t=clock)), out("var", frame(a=c(1, 2, 4), t=moment([NA] * 3, [NA] * 3))), out("cov", frame(a=c(1, 2, 4), t=clock))],
          [["2.333333", "NA", "NA", "NA", LOST], ["2.333333", "NA", "NA", "NA"], "Error: 'x' must be numeric"])


def round_13():
    """Rows 133 to 138, with what R printed for list ra of asked/."""
    G = "round 13, list ra"
    E, F = "Error:", {"class": chr_(["factor"])}

    x, y = c(1, 2, 4), c(2, 1, 5)
    class Bare:
        pass

    d = RList([x, c(3, 1, 2)], {"names": chr_(["a", "b"]), "class": chr_(["data.frame"])})
    four = ["NA"] * 4
    check(G, "ra-C1: no row.names", [out("var", d), out("cor", d), out("cor", d, method=s("spearman")), out("var", d, **{"na.rm": lgl([True])}),
          out("cor", d, d), out("cor", d, use=s("pairwise"), method=s("spearman")), out("cor", d, c())],
          [four, four, four, four, four, four, ["NA", "NA"]])
    for f, a, k in (("cov", (d,), {"use": s("complete.obs")}), ("cor", (d,), {"use": s("pairwise")}), ("cor", (d, y), {}),
                    ("cor", (y, d), {}), ("var", (d, y), {}), ("cor", (d, frame(e=x)), {})):
        check(G, "ra-C2: errors", out(f, *a, **k)[:6], E)
    check(G, "against: with row.names", out("cor", frame(a=x, b=c(3, 1, 2)))[0], "1")

    def beside(codes, levels, type="integer"):
        return frame(b=x, f=RVector(type, codes, dict(F, **({} if levels is None else {"levels": levels}))))
    text = chr_(["7", "8"])
    check(G, "ra-D1, D2", [out("var", beside([1, 2, 3], chr_(["7"]))), out("var", beside([1, 3, 2], chr_(["5", "x"])))],
          [["2.333333", "NA", "NA", "NA"], ["2.333333", "NA", "NA", "NA", "Warning: NAs introduced by coercion"]])
    check(G, "against, ra-D3: codes that fit", out("var", beside([1, 2, 2], text)), ["2.333333", "0.6666667", "0.6666667", "0.3333333"])
    for f in ("var", "cor", "cov"):
        check(G, "ra-D4", out(f, beside([1, 2, 3], None))[:6], E)
        for codes, levels, type in (([1, 0, 2], text, "integer"), ([1, -1, 2], text, "integer"), ([1.0, 2.0, 2.0], text, "double"),
                                    (["7", "8", "8"], text, "character"), ([1, 2, 2], int_([5, 7]), "integer"), ([1, 2, 2], Bare(), "integer")):
            check(G, "row 136, refused", out(f, beside(codes, levels, type)), "refused")
    # the same reader serves a factor given as use
    check(G, "use as a factor", out("cor", x, y, use=RVector("integer", [1], dict(F, levels=chr_(["everything"])))), out("cor", x, y))
    for codes, levels in (([1], NULL), ([2], chr_(["everything"])), ([0], chr_(["everything"])), ([1], int_([5])), ([None], chr_(["everything"]))):
        check(G, "use as a malformed factor", out("cor", x, y, use=RVector("integer", codes, dict(F, levels=levels)))[:6] in (E, "refuse"), True)
    outer = {"names": chr_(["a", "m"]), "class": chr_(["data.frame"]), "row.names": int_([1, 2, 3])}
    for inner in (matrix([1, 2, 3, 4, 5, 6], 2, 3), matrix([1, 2, 3, 4], 4, 1), frame(q=c(1, 2)), d):
        for f in ("var", "cor"):
            check(G, "row 138", out(f, RList([x, inner], outer)), "refused")


def round_17():
    """Rows 166 to 169: complex numbers with a missing part, a factor's levels. The first checks of
    each part are the examples of ANSWERS.md, "Repairs for the pull request"."""
    G, I = "round 17, rows 166 to 169", "Warning: imaginary parts discarded in coercion"
    MISSING, NUMERIC = "Error: missing observations in cov/cor", "Error: '%s' must be numeric"
    T = lgl([True])
    z = lambda *v: RVector("complex", [None if t is None else complex(t) for t in v])
    part = complex(1, NaN)
    check(G, "example", [out("var", z(part, 2, 3)), out("sd", z(part, 2, 3)), out("var", z(part, 2, 3), na_rm=T),
                         out("sd", z(part, 2, 3), na_rm=T)], [["NA"], ["NA"], ["0.5"], ["0.7071068"]])
    check(G, "example, all.obs", out("var", z(part, 2, 3), use=s("all.obs")), MISSING)
    # every way an element can be missing gives what None gives, in every place, with every use
    y = c(4, 9, 1, 7, 2)
    places = [lambda e: (z(3, e, 5, 1, 9),), lambda e: (z(3, e, 5, 1, 9), y), lambda e: (y, z(3, e, 5, 1, 9)),
              lambda e: (matrix(z(3, e, 5, 1, 9, 2, 8, 5, 1, e), 5, 2),), lambda e: (y, matrix(z(3, e, 5, 1, 9, 2, 8, 5, 1, e), 5, 2)),
              lambda e: (frame(a=y, b=z(3, e, 5, 1, 9)),), lambda e: (y, frame(b=z(3, e, 5, 1, 9))),
              lambda e: (frame(a=y, m=matrix(z(3, e, 5, 1, 9, 2, 8, 5, 1, e), 5, 2)),),
              lambda e: (frame(a=y, i=frame(b=z(3, e, 5, 1, 9), k=int_([1, 2, 3, 5, 4]))),),
              lambda e: (frame(a=y, b=z(3, e, 5, 1, 9), t=chr_("51432")),),
              lambda e: (z(e, e, e, e, e),), lambda e: (z(e, 2, e, e, e),), lambda e: (z(e),)]
    ways = (part, complex(NaN, 2), complex(NaN, 0), complex(NaN, NaN), complex(Inf, NaN), complex(NaN, -Inf))
    for i, place in enumerate(places):
        options = [{"use": s(u)} for u in USES_] + [{"na_rm": T}, {}]
        for k in options:
            want = out("var", *place(None), **k)
            for way in ways:
                check(G, "var, place %d" % i, out("var", *place(way), **k), want)
        x = place(None)[0]
        if len(place(None)) == 1 and isinstance(x, RVector):
            for k in ({}, {"na_rm": T}):
                for way in ways:
                    check(G, "sd, place %d" % i, out("sd", *place(way), **k), out("sd", x, **k))
    check(G, "None itself", [out("var", z(3, NA, 5, 1, 9)), out("var", z(3, NA, 5, 1, 9), na_rm=T), out("var", z(NA, NA), na_rm=T),
                             out("sd", z(NA, NA), na_rm=T), out("var", z(NA, 2), na_rm=T), out("sd", z(NA, 2, 6), na_rm=T)],
          [["NA"], ["11.66667"], ["NA"], ["NA"], ["NA"], ["2.828427"]])
    check(G, "none left, complete.obs", out("var", z(part, part), use=s("complete")), "Error: no complete element pairs")
    check(G, "pairs and rows in a matrix", [out("var", matrix(z(part, 2, 4, 1, 5, 7), 3, 2), use=s(u)) for u in ("e", "p", "n")],
          [["NA", "NA", "NA", "9.333333"], ["2", "2", "2", "9.333333"], ["2", "2", "2", "2"]])
    # the warning belongs to elements that aren't missing
    check(G, "warning", [out("var", z(part, 2, 3 + 1j)), out("var", z(part, 2, 3 + 1j), na_rm=T), out("sd", z(complex(NaN, 5), 2, 3), na_rm=T),
                         out("var", z(part, 2 + 1j, 3), z(part, 1, 5 + 2j), na_rm=T)], [["NA", I], ["0.5", I], ["0.7071068"], ["2", I, I]])
    check(G, "infinite, not missing", [out("var", z(complex(Inf, 0), 2, 3)), out("sd", z(complex(2, Inf), 2, 4))], [["NaN"], ["1.154701", I]])
    # cov and cor take no complex data
    for f in ("cov", "cor"):
        for u in USES_:
            for e in (part, 1j, None):
                x = z(3, e, 5, 1, 9)
                check(G, f + ", complex", [out(f, x, y, use=s(u)), out(f, y, x, use=s(u)), out(f, frame(a=y, b=x), use=s(u)),
                                           out(f, matrix(z(3, e, 5, 1), 2, 2), use=s(u))],
                      [NUMERIC % "x", NUMERIC % "y", NUMERIC % "x", NUMERIC % "x"])
    # levels
    many = [str(i) for i in range(1, 30001)]
    big = lambda *codes: factor(codes, *many)
    check(G, "30,000 levels", [out("var", frame(x=big(1, 2))), out("var", frame(x=big(30000, 1, 29999))), out("var", frame(x=big(1, 30001, 3))),
                               out("var", frame(x=big(1, None, 3)), na_rm=T), out("var", frame(x=factor([1, 2, 3], "7", "b", "9")))],
          [["0.5"], ["2.9997e+08"], ["NA"], ["2"], ["NA", "Warning: NAs introduced by coercion"]])
    check(G, "a level no code names isn't read", out("var", frame(x=factor([1, 3], "7", "b", "9"))), ["2"])
    check(G, "components without data", out("var", frame(a=c(1, 2), t=RList(
        [int_([70, 71]), RVector("double", []), NoData()], {"names": chr_(["year", "mon", "sec"]), "class": chr_(["POSIXlt", "POSIXt"])}))), "refused")


def odd_factors(two=False):
    """Objects of class "factor" whose codes or levels aren't those of a factor. two: with two values
    each, for columns side by side."""
    codes = [("complex", [1 + 0j, 2 + 0j]), ("complex", [1 + 0j, None]), ("complex", [complex(1, NaN), 2j]),
             ("double", [1.0, 2.0]), ("double", [NaN, 2.0]), ("double", [Inf, -Inf]), ("character", ["1", "2"]),
             ("character", ["a", None]), ("logical", [True, False]), ("logical", [None, None]), ("integer", [0, 2]), ("integer", [-1, None])]
    if not two:
        codes += [(k, d[:1]) for k, d in codes] + [("complex", []), ("double", [])]
    make = lambda kind, data, levels: RVector(kind, data, {"levels": levels, "class": chr_(["factor"])})
    return [make(k, d, chr_(["1", "2"])) for k, d in codes] + [
        make(k, [1, 2], levels) for k in ("integer", "complex") for levels in (int_([1, 2]), RList([s("1"), s("2")]), Function())]


def round_18():
    """Row 170: the type of a factor's codes is tested before they are compared."""
    G, NONE = "round 18, row 170", "Error: a factor without levels"
    for x in odd_factors(two=True):
        name = "%s %r" % (x.type, x.data)
        for f in ("var", "cov", "cor"):
            inner = frame(a=c(3, 5), i=frame(k=x))
            check(G, f + ", " + name, [out(f, frame(a=x)), out(f, frame(a=c(3, 5), b=x)), out(f, c(3, 5), frame(b=x)), out(f, inner)],
                  ["refused"] * 4)
    for x in odd_factors():
        if len(x.data) == 1:
            for f in ("var", "cov", "cor"):
                check(G, "%s, use = %s %r" % (f, x.type, x.data), out(f, c(3, 5), c(1, 2), use=x),
                      "Error: invalid 'use' argument" if x.data == [None] and x.type == "integer" else "refused")
    for kind, data in (("complex", [1j, 2j]), ("double", [1.0, 2.0]), ("integer", [0, 1])):
        for attrs in ({}, {"levels": NULL}):
            check(G, "no levels, " + kind, out("var", frame(a=RVector(kind, data, {**attrs, "class": chr_(["factor"])}))), NONE)
    # what a factor may hold stays as it was
    check(G, "codes that fit", [out("var", frame(a=factor([1, 2], "1", "4"))), out("var", frame(a=factor([1, 3], "1", "4"))),
                                out("var", frame(a=factor([None, None], "1"))), out("var", c(3, 5), c(1, 2), use=factor([1], "all.obs"))],
          [["4.5"], ["NA"], ["NA"], ["1"]])


class NoData:
    """An object whose data are None (check/report-16.md, finding 3)."""
    attrs = data = None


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


def zoo_calls():
    """No input may end in a Python exception: every pair out of a set of odd values."""
    t = chr_
    bare = type("Bare", (), {})()       # not even attrs
    odd = [NULL, Function(), bare, frame(a=bare), frame(a=c(1, 2, 4), t=moment([70, 71, NA], [0, NA, Inf])),
           frame(a=c(1, 2, 4), t=moment([70, 71, 72], [0, 5, 9])),
           RVector("double", [1.0, 2.0, None], {"class": t(["ts"]), "tsp": dbl([-1, 1, 1])}),
           RVector("double", [None, 2.0, 5.0, 1.0, None, 3.0], {
               "dim": int_([3, 2]), "class": t(["ts"]), "tsp": dbl([2, 4, 1])}),
           RVector("double", [2.0, None], {"dim": int_([2, 1]), "class": t(["ts"]), "tsp": dbl([None, 4, 1])}),
           RVector("double", [2.0], {"class": t(["ts"]), "tsp": dbl([])}), dbl([]), dbl([1]), c(1, NA, NaN), c(Inf, -Inf, 1), c(1e308, -1e308, 5e-324),
           int_([2 ** 31 - 1, -5, None]), lgl([None]), t([]), t([None]), t(["1", "NA", ""]), t(["all"]),
           t(["comp"]), t(["pair"]), t(["k"]), t(["s"]), RVector("complex", [1j, None]), RVector("complex", [complex(1, NaN), 2, complex(NaN, 3)]), RList([]),
           RList([NULL]), RList([Function(), c(1, 2)], {"class": t(["foo"])}), factor([1, None], "a"),
           RVector("double", [1.0, None, 3.0], {"class": t(["ts"]), "tsp": dbl([1, 3, 1])}),
           RVector("double", [1.0, 2.0, 3.0], {"class": t(["ts"]), "tsp": dbl([2, 2.5, 4])}),
           matrix([], 0, 0), matrix([], 3, 0), matrix([], 0, 2), matrix([1, 2, 3, 4, NA, Inf], 3, 2, ["a", None]),
           matrix(t(["1", "x"]), 2, 1), RList([c(1), c(2)], {"dim": int_([1, 2])}), frame(),
           frame(a=c(1, 2, 3), b=t(["1", "x", None])), frame(a=RList([Function(), NULL, c(1, 2)])),
           frame(z=frame(a=c(1, 2, 4), b=lgl([True, None, False])), q=RVector("complex", [1j, 2j, 3j])),
           frame(a=c(1, 2), b=c(1)), RList([c(1, 2, 3)], {"class": t(["data.frame"])}),
           RVector("double", [1.0, 2.0], {"class": t(["data.frame"])})] + [
           RList([c(1, 2), c(5, 3)], {"names": t(["a", "b"]), "class": t(["data.frame"]), "row.names": r}) for r in (
               t([None, "x"]), int_([None, None]), int_([None, -2]), dbl([None, Inf]), dbl([1, 2]), lgl([None, True]), RList([c(1)]), Function(), bare)]
    odd += [RVector(k, d, {"class": t(cls)}) for cls in (["Date"], ["POSIXct", "POSIXt"], ["difftime"]) for k, d in (
        ("character", ["2024-01-05", "2", None]), ("complex", [1j, 2 + 0j, None]), ("logical", [True, None, False]))]
    odd += [RVector("double", [1.0, None, 4.0], {"class": t(["ts"]), "tsp": tsp}) for tsp in (NULL, bare, RList([c(1)]), dbl([1, NaN, 1]), t(["1"]))]
    odd += [frame(a=c(1, 2, 4), b=t(["1", "x", None]), z=RList([bare, NULL, Function()])), frame(a=c(Inf, NaN, NA), b=t(["1", "2", "3"]))]
    odd += [frame(a=c(1, 2, 4), b=odd[-9]), frame(a=c(1, 2, 4), b=odd[-2]), RVector("double", [], {"dim": int_([2 ** 31 - 1, 0])}),
            RVector("double", [], {"dim": int_([0, 2 ** 31 - 1])})]
    odd += [f for x in odd_factors() if x.type != "integer" or min(x.data[0], 1) < 1 for f in (x, frame(a=x))]
    options = {"var": [{}, {"use": s("comp")}, {"use": s("pair")}], "sd": [{}]}
    options["cov"] = options["cor"] = [{"use": s(u), "method": s(m)} for u in USES_ for m in "pks"]
    for x in odd:
        for z in odd:
            for f in ("var", "sd"):
                yield f, (x,), {"na_rm": z}
            for f in ("var", "cov", "cor"):
                yield f, (x,), {"use": z}
                for k in options[f]:
                    yield f, (x, z), k
            for f in ("cov", "cor"):
                yield f, (x,), {"method": z}


USES_ = ("e", "a", "c", "n", "p")
def second_reading():
    """The roots just above the midpoint of two doubles, where the lower one is even; the limit on columns."""
    G = "second reading"
    for low in (1.0, 1.5, 2.0 ** 52, 2.0 ** -300, 4 / 3):
        high = math.nextafter(low, Inf)
        if F(low) / F(math.ulp(low)) % 2:
            low, high = high, math.nextafter(high, Inf)
        middle = (F(low) + F(high)) / 2
        # (how far beyond: the first leaves a rest in the division, the second in the root alone)
        for beyond in (F(math.ulp(low)) ** 2 / 2 ** 196, F(math.ulp(low)) ** 2 / 2 ** 26):
            for name, square, want in (("above", middle ** 2 + beyond, high), ("at", middle ** 2, low),
                                       ("below", middle ** 2 - beyond, low)):
                check(G, "the root %s the midpoint after %r" % (name, low), V.nearest_root(square.numerator, square.denominator), want)
    # (little memory, so that a result this large is never begun)
    from _rill import mem
    real, mem._allowance = mem._allowance, lambda: (1 << 30, None)
    try:
        for f, a in (("cov", [matrix([0] * 12000, 1, 12000)]), ("cor", [matrix([0] * 12000, 1, 12000)])):
            try:
                said = repr(run(f, *a)[0])
            except Exception as e:
                said = type(e).__name__ + ": " + str(e)
            check(G, f + " of 12,000 columns", said.split(" (")[0], "NotSupported: so many columns")
    finally:
        mem._allowance = real


count, broken = 0, []
for f, a, k in zoo_calls():
    count += 1
    try:
        run(f, *a, **k)
    except (RError, NotSupported):
        pass
    except Exception as e:
        broken.append((f, repr(e)))
check("odd values", "%d calls without a Python exception" % count, broken[:3], [])

seen = set()
for source in (cases, cases_2):
    for number, got, want in source():
        seen.add(number)
        group = "cases that wait for data, the rest of the program" if number in WAIT else "recorded cases"
        check(group, number, got, want)
answers()
examples()
own()
types_first()
round_13()
round_14()
round_15()
round_16()
round_17()
round_18()
second_reading()
assert seen | set(WAIT) == set(range(1, 71))
good = len(passed.get("recorded cases", ()))
print("Recorded cases: 70. Pass %d, differ %d, to be run with Rill's own data %d." % (
    good, 70 - len(WAIT) - good, len(WAIT)))
for number, data in WAIT.items():
    print("   to be run with Rill's own data: case %d, %s" % (number, data))
for group in ("cases that wait for data, the rest of the program", "ANSWERS.md", "help pages",
              "own choices", "asked, lists a to x", "types first", "round 13, list ra", "round 14, lists zd and ze", "round 15, lists zg to zj", "round 16, points 1 to 9", "round 17, rows 166 to 169", "round 18, row 170", "second reading", "odd values"):
    good, bad = len(passed.get(group, ())), len(failed.get(group, ()))
    print("%s: %d pass out of %d" % (group, good, good + bad))
if "--times" in sys.argv:
    times()
sys.exit(bool(failed))
