"""Recorded cases, page examples, own choices and odd values for the arithmetic part (run by test/rill-part-arithmetic.test.ts)."""
import itertools
import math
import random
import sys
import traceback

from _rill.values import PartNA
from tools import S, canonical, dump, run

nan, inf = math.nan, math.inf
L, I, D, C = S.lgl, S.int_, S.dbl, S.chr_
Z = lambda d, attrs=None: S.RVector("complex", d, attrs)
passed, failed = {}, []


def call(name, *values, **named):
    return run(name, [(None, v) for v in values] + [(k.replace("_", "."), v) for k, v in named.items()])


def check(group, label, got, want):
    if isinstance(got, tuple) and len(got) == 4: got = got[0], got[1], got[2], len(got[3])
    ok = got == want if not callable(want) else want(got)
    passed[group] = passed.get(group, 0) + ok
    if not ok: failed.append((group, label, got, want))


def res(kind, elements, warnings=0, *at):
    return kind, elements.split(), list(at), warnings


def text(group, label, got, words):
    check(group, label, (got[0], got[1]), ("ERR", words))


T, F, N = L([True]), L([False]), L([None])
names = lambda *n: {"names": C(list(n))}
shape = lambda *d: S.int_(list(d))

# ---- CASES.md, by number (what needs other functions: only the part of these functions, on values worked out by hand)
g = "cases"
one = lambda *a: res("logical", *a)
check(g, "1a", call("xor", T, F), one("TRUE")); check(g, "1b", call("isTRUE", L([True, True])), one("FALSE"))
check(g, "2", call("any", D([1.0])), one("TRUE", 1))
s = S.Session(); S.BUILTINS["any"](s, None, [(None, D([1.0]))])
check(g, "2w", s.warnings, ["coercing argument of type 'double' to logical"])
text(g, "4", call("isTRUE"), 'argument "x" is missing, with no default')
for v, w in ((F, "TRUE"), (T, "FALSE"), (N, "FALSE"), (D([0.0]), "FALSE"), (L([False], names("a")), "TRUE")):
    check(g, "5", call("isFALSE", v), one(w))
check(g, "6a", call("any", S.RList([F, T])), one("TRUE", 1))
check(g, "6b", call("all", S.RList([D([1.0])]), T), one("TRUE", 1))
check(g, "6c", call("any", S.RList([])), one("FALSE"))
for v, w in ((T, "TRUE"), (F, "FALSE"), (N, "FALSE"), (L([True, True]), "FALSE"), (D([1.0]), "FALSE"), (C(["TRUE"]), "FALSE"), (S.NULL, "FALSE"), (S.RList([T]), "FALSE")):
    check(g, "8", call("isTRUE", v), one(w))
E0 = D([])
check(g, "9a", call("any", C([])), one("FALSE")); check(g, "9b", call("all", C([])), one("TRUE"))
check(g, "9c", call("any", E0, T), one("TRUE")); check(g, "9d", call("all", E0, C([]), na_rm=T), one("TRUE"))
check(g, "9e", call("any", E0, D([0.0])), one("FALSE", 1))
v = S.BUILTINS[">"](S.Session(), None, [(None, D([1.0, 5.0])), (None, D([4.0]))])
for label, f, vs, w in (("10a", "any", [v], "TRUE"), ("10b", "all", [v], "FALSE"), ("10c", "any", [L([None, True])], "TRUE"), ("10d", "any", [L([None, False])], "NA"),
                        ("10e", "all", [L([None, True])], "NA"), ("10f", "all", [L([None, False])], "FALSE"), ("10g", "any", [], "FALSE"), ("10h", "all", [], "TRUE"),
                        ("10j", "all", [L([])], "TRUE"), ("10k", "all", [I([1, 2])], "TRUE"), ("12a", "any", [v], "TRUE"), ("12b", "all", [v], "FALSE")):
    check(g, label, call(f, *vs), one(w))
check(g, "10i", call("any", L([None, False]), na_rm=T), one("FALSE"))
check(g, "11a", call("isTRUE", L([True], names("a"))), one("TRUE")); check(g, "11b", call("isTRUE", L([True, True], names("a", "b"))), one("FALSE"))
nine = D([1.0, 5.0, 9.0])
check(g, "13a", call(">", nine, D([8.0])), one("FALSE FALSE TRUE")); check(g, "13b", call(">", nine, D([0.0])), one("TRUE TRUE TRUE"))
check(g, "14a", call("/", D([1.0]), D([3.0])), res("double", "0.33333333333333331"))
sum3 = S.BUILTINS["+"](S.Session(), None, [(None, D([.1])), (None, D([.2]))])
check(g, "14e 17a", call("==", sum3, D([.3])), one("FALSE"))
check(g, "15", call("any", L([False, False, True])), one("TRUE"))
check(g, "16", call(">=", D([0.0, .1, 5.0]), D([0.0])), one("TRUE TRUE TRUE"))
check(g, "24", call("abs", I([-3, -2, -1, 0, 1, 2, 3])), res("integer", "3 2 1 0 1 2 3"))
check(g, "25a", call("sign", D([-2.0, 0.0, 3.0, None, nan])), res("double", "-1 0 1 NA NaN"))
check(g, "25b", call("/", D([1.0]), S.BUILTINS["sign"](None, None, [(None, D([-0.0]))])), res("double", "Inf"))
check(g, "27a", call("sign", D([-1.5, 2.0], names("a", "b"))), res("double", "-1 1", 0, ("names", "character['a' 'b']")))
check(g, "27b", call("sign", D([-1.0, 0.0, 2.0, -3.0], {"dim": shape(2, 2)})), res("double", "-1 0 1 -1", 0, ("dim", "integer[2 2]")))
check(g, "28", call("abs", D([-2.0, 0.0, 3.0, -4.0])), res("double", "2 0 3 4"))
check(g, "29a", call("sign", I([-2, 0, 5, None])), res("double", "-1 0 1 NA")); check(g, "29b", call("sign", T), res("double", "1"))
check(g, "29c", call("sign", L([True, False])), res("double", "1 0"))
t1 = {"dim": shape(2), "dimnames": S.RList([C(["a", "b"])], names("")), "class": C(["table"])}
check(g, "31", call("sign", I([1, 2], t1)), lambda r: r[:2] == ("double", ["1", "1"]) and [k for k, _ in r[2]] == ["dim", "dimnames", "class"])
check(g, "32", call("abs", D([-3.0])), res("double", "3"))
check(g, "33", call("abs", D([-.5, .5], {"dim": shape(1, 2), "scaled:center": D([1.5, 3.5])})), res("double", "0.5 0.5", 0, ("dim", "integer[1 2]"), ("scaled:center", "double[1.5 3.5]")))
check(g, "34", call("==", S.BUILTINS["abs"](None, None, [(None, I([0, -1, 1]))]), D([1.0])), one("FALSE TRUE TRUE"))
check(g, "36", call("abs", D([-1.0])), res("double", "1"))
text(g, "37", call("-", C(["a"])), "invalid argument to unary operator")

# ---- examples of the help pages
g = "pages"
x = D([float(i) for i in range(-1, 13)])
check(g, "Arithmetic x + 1", call("+", x, D([1.0])), res("double", " ".join(str(i + 1) for i in range(-1, 13))))
check(g, "Arithmetic 2*x + 3", call("*", D([2.0]), x), res("double", " ".join(str(2 * i) if i else "0" for i in range(-1, 13))))
x1 = S.BUILTINS["-"](S.Session(), None, [(None, D([.5])), (None, D([.3]))]); x2 = S.BUILTINS["-"](S.Session(), None, [(None, D([.3])), (None, D([.1]))])
check(g, "Comparison x1 == x2", call("==", x1, x2), one("FALSE"))
tri = [None, False, True]
for f, table in (("&", "NA FALSE NA FALSE FALSE FALSE NA FALSE TRUE"), ("|", "NA NA TRUE NA FALSE TRUE TRUE TRUE TRUE")):
    check(g, "Logic table " + f, call(f, L(tri * 3), L([v for v in tri for _ in tri])), one(table))
check(g, "NA &", call("&", L([True, False]), N), one("NA FALSE")); check(g, "NA |", call("|", L([True, False]), N), one("TRUE NA"))
check(g, "sign(pi)", call("sign", D([math.pi])), res("double", "1")); check(g, "sign(-2:3)", call("sign", I([-2, -1, 0, 1, 2, 3])), res("double", "-1 -1 0 1 1 1"))
check(g, "all(logical(0))", call("all", L([])), one("TRUE")); check(g, "double", call("==", D([0.0] * 3), D([0.0])), one("TRUE TRUE TRUE"))
check(g, "abs(-9:9)", call("abs", I(list(range(-9, 10)))), res("integer", " ".join(str(abs(i)) for i in range(-9, 10))))
check(g, "x>0 & x<1", call("&", L([True, True, False]), L([True, False, True])), one("TRUE FALSE FALSE"))

# ---- own choices, each with its row of BASIS.md
g = "choices"
big = I([2147483647])
check(g, "4", call("+", big, I([1])), res("integer", "NA", 1)); check(g, "4", call("-", I([-2147483647])), res("integer", "2147483647"))
for (a, b, w) in ((1.0, 0.0, "Inf"), (1.0, -0.0, "-Inf"), (-1.0, 0.0, "-Inf"), (0.0, 0.0, "NaN"), (-inf, 0.0, "-Inf"), (nan, 0.0, "NaN"), (1e308, 1e-10, "Inf")):
    check(g, "6", call("/", D([a]), D([b])), res("double", w))
rnd = random.Random(3)
for _ in range(500):
    a, b = rnd.uniform(-1e3, 1e3), rnd.randint(-40, 40)
    from fractions import Fraction
    r = float(S.BUILTINS["^"](None, None, [(None, D([a])), (None, D([float(b)]))]).data[0])
    exact = Fraction(a) ** b
    check(g, "7 error below one unit", abs(Fraction(r) - exact) < Fraction(math.ulp(r)), True)
    check(g, "8", call("^", D([a]), D([2.0]))[1], call("*", D([a]), D([a]))[1])
for a, b, w in ((2.0, 10.0, "1024"), (None, 0.0, "1"), (1.0, None, "1"), (nan, 0.0, "1"), (-8.0, 1 / 3, "NaN"), (-0.0, -1.0, "Inf"), (-inf, 3.0, "-Inf"),
                (-inf, .5, "NaN"), (-2.0, inf, "NaN"), (.5, -inf, "Inf"), (2.0, 5000.0, "Inf"), (-2.0, 1077.0, "-Inf"), (-2.0, -1077.0, "-0"), (0.0, None, "NA")):
    check(g, "9-12", call("^", D([a]), D([b])), res("double", w))
for a, b in ((-0.0, 3.0), (0.0, 3.0), (-0.0, 2.0), (-0.0, .5), (-0.0, inf), (-inf, -3.0), (-inf, -1.0), (-inf, -2.0), (inf, -3.0), (inf, -.5), (-inf, -1e30)):
    check(g, "10, 11 the value is 0", S.BUILTINS["^"](S.Session(), None, [(None, D([a])), (None, D([b]))]).data[0] == 0, True)
    check(g, "10, 11 our own arrangement (not R's or C's): that zero has no sign", call("^", D([a]), D([b])), res("double", "0"))
A, B = D([None]), D([nan])
for op, w in (("+", "NA"), ("-", "NA"), ("*", "NA"), ("/", "NA"), ("^", "NaN")): check(g, "13", call(op, A, B), res("double", w))
check(g, "13", call("+", D([None] * 2), D([nan] * 2)), res("double", "NaN NaN")); check(g, "13", call("+", B, I([None])), res("double", "NA"))
check(g, "15", call("*", Z([1 + 2j]), Z([3 + 4j])), res("complex", "-5|10")); check(g, "15", call("*", Z([complex(inf, nan)]), D([2.0])), lambda r: r[0] == "REFUSED")
check(g, "16", call("/", Z([1j]), D([2.0])), res("complex", "0|0.5"))
check(g, "18", call("+", I([1, 2, 3]), I([1, 2])), res("integer", "2 4 4", 1)); check(g, "18", call("+", I([1, 2]), D([])), res("double", ""))
M = lambda d, *e: I(d, {"dim": shape(*e)})
text(g, "21", call("+", M([1, 2], 1, 2), M([1, 2], 2, 1)), "non-conformable arrays")
check(g, "22", call("+", M([1, 2, 3, 4], 2, 2), I([1, 2])), res("integer", "2 4 4 6", 0, ("dim", "integer[2 2]")))
check(g, "22", call("+", M([1, 2], 1, 2), I([1, 2, 3])), lambda r: r[0] == "ERR" and len(r[2]) == 1)
check(g, "23", call("+", M([1], 1, 1), I([1, 2])), res("integer", "2 3", 1)); check(g, "23", call("==", M([1], 1, 1), I([1, 2])), lambda r: r[0] == "ERR")
check(g, "26", call("+", D([1.0], names("a")), D([1.0, 2.0], names("x", "y"))), res("double", "2 3", 0, ("names", "character['x' 'y']")))
fo = lambda d, **k: I(d, {a: C([b]) for a, b in k.items()})
check(g, "28", call("+", fo([1], foo="a"), fo([2], foo="b", bar="c")), res("integer", "3", 0, ("foo", "character['a']"), ("bar", "character['c']")))
check(g, "29", call("==", fo([1], foo="a"), I([1])), one("TRUE"))
ts = lambda d, start=1.0: I(d, {"tsp": D([start, start + len(d) - 1, 1.0]), "class": C(["ts"])})
axis = [("tsp", "double[1 3 1]"), ("class", "character['ts']")]
check(g, "30", call("+", ts([1, 2, 3]), D([1.0])), res("double", "2 3 4", 0, *axis)); check(g, "30", call("==", ts([1, 2, 3]), D([1.0])), res("logical", "TRUE FALSE FALSE", 0, *axis))
text(g, "30", call("+", ts([1, 2, 3]), I([1] * 6)), "time-series/vector length mismatch"); check(g, "30", call("+", ts([1, 2]), ts([1, 2], 2.0)), lambda r: r[0] == "REFUSED")
check(g, "31", call("-", L([True], {"foo": T, "names": C(["a"])})), res("integer", "-1", 0, ("names", "character['a']")))
check(g, "32", call("!", L([True], {"foo": T})), res("logical", "FALSE", 0, ("foo", "logical[TRUE]"))); check(g, "32", call("!", D([1.0, 0.0, nan], {"foo": T})), one("FALSE TRUE NA"))
for a, b, w in ((I([100000]), C(["1e+05"]), "FALSE"), (D([1e5]), C(["1e+05"]), "TRUE"), (T, C(["TRUE"]), "TRUE"), (D([nan]), C(["NaN"]), "TRUE"), (N, C(["NA"]), "NA"), (Z([1j]), C(["0+1i"]), "TRUE"), (D([.3]), C(["0.3"]), "TRUE")):
    check(g, "33", call("==", a, b), one(w))
check(g, "33", call("<", C(["10"]), D([9.0])), one("TRUE")); check(g, "35", call("<", C(["a", "B", None]), C(["B", "a", "a"])), one("TRUE FALSE NA"))
text(g, "36", call("<", Z([1j]), D([2.0])), "invalid comparison with complex values"); check(g, "36", call("<", Z([1j]), D([])), one(""))
check(g, "38", call("&", D([nan]), F), one("FALSE")); check(g, "38", call("&", D([nan]), T), one("NA")); check(g, "40", call("xor", N, F), one("NA"))
check(g, "41", call("xor", I([1, 2, 3]), L([True, False])), one("FALSE TRUE FALSE", 2))
never = S.Delayed(lambda: 1 / 0)
check(g, "42", call("&&", F, never), one("FALSE")); check(g, "42", call("||", T, never), one("TRUE")); check(g, "42", call("&&", L([]), T), one("NA"))
text(g, "42", call("&&", L([True, True]), T), "'length = 2' in coercion to 'logical(1)'"); text(g, "42", call("||", F, S.NULL), "invalid 'y' type in 'x || y'")
check(g, "44", call("any", D([0.0]), D([1.0])), one("TRUE", 2)); check(g, "44", call("any", D([1.0]), D([2.0])), one("TRUE", 1)); check(g, "43", call("any", T, S.RFunction()), one("TRUE"))
for w, v in (("T", "TRUE"), ("False", "FALSE"), ("t", "NA"), ("1", "NA"), (" TRUE", "NA")): check(g, "45", call("any", C([w])), one(v, 1))
for flag, w in ((D([0.0]), "NA"), (C(["F"]), "NA"), (N, "FALSE"), (C(["0"]), "FALSE"), (S.NULL, "FALSE"), (S.RList([F]), "FALSE")): check(g, "47", call("any", N, na_rm=flag), one(w))
check(g, "50", call("abs", L([True, None], {"foo": T})), res("integer", "1 NA", 0, ("foo", "logical[TRUE]"))); check(g, "50", call("abs", D([-0.0])), res("double", "0"))
check(g, "51", call("abs", Z([3 + 4j, complex(inf, nan), 1.7e308 + 1.7e308j])), res("double", "5 Inf Inf"))
check(g, "54", run("-", [("e2", I([1])), ("e1", I([5]))]), res("integer", "-4"))
check(g, "55", call("+", I([1], {"class": C(["factor"]), "levels": C(["a"])}), I([1])), one("NA", 1))

# ---- round 2
g = "round 2"
result = lambda f, *vs: S.BUILTINS[f](S.Session(), None, [(None, v) for v in vs])
PY = {"logical": bool, "integer": int, "double": float, "complex": complex, "character": str}
typed = lambda v: all(x is None or type(x) is PY[v.type] or v.type == "complex" and type(x) is PartNA for x in v.data)
refused = lambda r: r[0] == "REFUSED"
stops = lambda r: r[0] == "ERR"
small = [L([True, None, False]), I([3, None, 2]), D([1.5, nan, None]), L([True, False]), I([3, 2]), D([1.5, 2.0]), I([2]), L([True]), D([2.0]), I([0]), L([]), I([]), D([]), Z([1 + 2j]), S.NULL]
for f in ("+", "-", "*", "/", "^", "==", "!=", "<", ">", "<=", ">=", "&", "|", "xor", "&&", "||", "any", "all"):
    for a, b in itertools.product(small, small):
        try: out = result(f, a, b)
        except (S.RError, S.NotSupported): continue
        check(g, "62 types %s %s" % (f, (a.type if a is not S.NULL else "", b.type if b is not S.NULL else "")), typed(out), True)
for f in ("+", "-", "!", "abs", "sign", "isTRUE", "isFALSE"):
    for a in small[:-1]:
        try: out = result(f, a)
        except (S.RError, S.NotSupported): continue
        check(g, "62 types " + f, typed(out), True)
check(g, "62", result("^", I([1, 2, 3, 4]), D([2.0])).data, [1.0, 4.0, 9.0, 16.0])
check(g, "62 rounding", result("^", I([2147483647]), I([2])).data, [4611686014132420608.0])
for bad in (I([10 ** 400, 1]), I([2 ** 31, 1]), D([10 ** 400, 1.0])):
    for f in "+*/^": check(g, "62 beyond", call(f, bad, D([2.0])), refused); check(g, "62 beyond", call(f, D([2.0]), bad), refused)
ab = names("a", "b"); kept_names = [("names", "character['a' 'b']")]
for f in "+-*/^":
    for ta, xa in (("L", L([True, False], ab)), ("I", I([5, 6], ab)), ("D", D([5.0, 6.0], ab)), ("Z", Z([1j, 2j], ab))):
        for tb, xb in (("L", L([True], {"dim": shape(1, 1)})), ("I", I([3], {"dim": shape(1, 1)})), ("D", D([2.0], {"dim": shape(1)})), ("Z", Z([2j], {"dim": shape(1, 1)}))):
            if "Z" in ta + tb and f in "/^": continue
            want = ("keep" if tb == "Z" != ta or ta + tb == "LD" else "drop" if ta == "L" or ta + tb == "ID" or ta == "I" and f in "/^" else "refuse")
            got = call(f, xa, xb)
            check(g, "58 %s %s %s" % (ta, f, tb), "refuse" if refused(got) else "keep" if got[2] == kept_names else "drop" if not got[2] else got, want)
            check(g, "58 array first", (call(f, xb, xa)[2], len(call(f, xb, xa)[3])), ([], 1))
check(g, "58 without names", call("*", D([1.0, 3.0]), D([2.0], {"dim": shape(1, 1)})), res("double", "2 6", 1))
check(g, "58 one element", call("*", D([3.0], names("a")), D([2.0], {"dim": shape(1, 1)})), res("double", "6", 0, ("dim", "integer[1 1]")))
for y, w, k in ((2.0 ** 64, "Inf", 0), (2.0 ** 64 + 4096, "Inf", 1), (1e308, "Inf", 1), (-1e30, "0", 0), (inf, "NaN", 0)): check(g, "60", call("^", D([-inf]), D([y])), res("double", w, k))
check(g, "60", call("^", D([-inf, 1.0, None, -inf]), D([2.0 ** 70])), res("double", "Inf 1 NA Inf", 2))
for f in "+-*":
    check(g, "63", call(f, I([], {"foo": T}), I([1])), refused); check(g, "63", call(f, L([True]), I([], {"class": C(["k"])})), refused)
check(g, "63 double", call("+", I([], {"foo": T}), D([1.0])), res("double", "")); check(g, "63 /", call("/", I([], {"foo": T}), I([1])), res("double", ""))
check(g, "63 logical", call("+", L([], {"foo": T}), I([1])), res("integer", "")); check(g, "63 names", call("+", I([], {"names": C([])}), I([1]))[:2], ("integer", []))


def series(d, start=1.0, freq=1.0, **more):
    make = D if type(d[0]) is float else C if type(d[0]) is str else I
    return make(d, {"tsp": D([start, start + (len(d) - 1) / freq, freq]), "class": C(["ts"]), **more})


lag = lambda v, k: S.RVector(v.type, v.data, {"tsp": D([v.attrs["tsp"].data[0] - k / v.attrs["tsp"].data[2], v.attrs["tsp"].data[1] - k / v.attrs["tsp"].data[2], v.attrs["tsp"].data[2]]), "class": C(["ts"])})
at = lambda a, b, f: (("tsp", "double[%s %s %s]" % (a, b, f)), ("class", "character['ts']"))
q = series([3.0, 5.0, 9.0, 4.0])
check(g, "64 lag 1", call("-", q, lag(q, 1)), res("double", "-2 -4 5", 0, *at(1, 3, 1))); check(g, "64 lag -1", call("-", q, lag(q, -1)), res("double", "2 4 -5", 0, *at(2, 4, 1)))
check(g, "64 inside", call("+", series(list(range(1, 9))), series([1, 2, 3], 3.0)), res("integer", "4 6 8", 0, *at(3, 5, 1)))
check(g, "64 months; last digits of the times our own", call("+", series(list(range(1, 10)), 1.0, 12.0), series(list(range(1, 10)), 1 + 2 / 12, 12.0)), res("integer", "4 6 8 10 12 14 16", 0, *at("1.1666666666666667", "1.6666666666666667", 12)))
nine = series([1, 2, 3, 4, 5, 6], 1 + 8 / 12, 12.0); cut = S.BUILTINS["+"](S.Session(), None, [(None, nine), (None, lag(nine, -1))])
check(g, "64 lag from September, values", cut.data, [3, 5, 7, 9, 11]); check(g, "64 lag from September, times to 8 digits", [round(t, 7) for t in cut.attrs["tsp"].data], [1.75, 2.0833333, 12.0])
check(g, "64 the later start, our own last digits", cut.attrs["tsp"].data[0], max(v.attrs["tsp"].data[0] for v in (nine, lag(nine, -1))))
check(g, "64 67 starts 1e-8 apart: the later one, our own arrangement", call("+", series([1, 2, 3, 4]), series([4, 3, 2, 1], 1.00000001))[:3], ("integer", ["5"] * 4, list(at("1.0000000099999999", "4.0000000099999999", 1))))
check(g, "64 <", call("<", series([1, 2, 3, 4]), series([1, 2, 3, 4], 2.0)), res("logical", "FALSE FALSE FALSE", 0, *at(2, 4, 1))); check(g, "64 xor", call("xor", series([1, 2, 3, 4]), series([0, 1, 2, 3], 2.0)), res("logical", "TRUE FALSE FALSE", 0, *at(2, 4, 1)))
check(g, "64 overflow outside", call("+", series([2147483647, 1, 1]), series([1, 1, 2147483647], 2.0)), res("integer", "2 2", 0, *at(2, 3, 1)))
extra = {"foo": T, "names": C(list("abcd"))}
for f, w in (("+", "2 4 6 8"), ("==", "TRUE TRUE TRUE TRUE"), ("&", "TRUE TRUE TRUE TRUE"), ("xor", "FALSE FALSE FALSE FALSE")):
    check(g, "65", call(f, series([1, 2, 3, 4], **extra), series([1, 2, 3, 4], **extra)), lambda r, w=w: r[1:] == (w.split(), list(at(1, 4, 1)), 0))
check(g, "65 one series", call("+", series([1, 2, 3, 4], **extra), I([1]))[2], lambda k: {"foo", "names"} <= {n for n, _ in k})
for f in ("+", "==", "&"): check(g, "66", call(f, series([1, 2, 3]), series([1, 2, 3], 4.0)), ("NULL", ["NULL"], [], 1))
check(g, "66 text", call("+", series(["a", "b"]), series([1, 2], 9.0)), ("NULL", ["NULL"], [], 1)); check(g, "66 xor", call("xor", series([1, 2]), series([1, 2], 9.0)), lambda r: stops(r) and len(r[2]) == 2)
for s2, w in ((series([1, 2, 3, 4], 1.0, 2.0), stops), (series([1, 2, 3, 4], 1.5), stops), (series([1, 2, 3, 4], 1 + 2e-5), stops), (series([1, 2, 3, 4], 1 + 1e-6), refused), (series([1, 2, 3, 4], 1.0, 1 + 1e-6), refused), (series([1, 2, 3, 4], 1 + 5e-8), lambda r: r[1] == ["2", "4", "6", "8"])):
    check(g, "67", call("+", series([1, 2, 3, 4]), s2), w)
check(g, "68 one time", call("+", series([1, 2, 3]), series([1, 2, 3], 3.0)), refused); check(g, "68 length one", call("*", series([5]), series([6])), refused); check(g, "68 columns", call("+", series([1, 2, 3], dim=shape(3, 1)), series([1, 2, 3])), refused)
for f in ("+", "==", "&"):
    check(g, "69", call(f, series([1, 2, 3]), I([1, 2, 3], {"dim": shape(3, 1)})), lambda r: r[0] in ("integer", "logical") and sorted(r[2]) == sorted([*at(1, 3, 1), ("dim", "integer[3 1]")]))
    check(g, "69", call(f, I([1, 2, 3], {"dim": shape(1, 3)}), series([1, 2, 3])), stops)
check(g, "69 one element", call("+", series([1, 2, 3]), I([5], {"dim": shape(1, 1)})), res("integer", "6 7 8", 1, *at(1, 3, 1)))
X = lambda f, *a: run(f, list(a))
check(g, "70", X("xor", ("y", T), ("x", F))[1], ["TRUE"]); check(g, "70", X("xor", (None, T), ("y", F))[1], ["TRUE"])
for a in ([("x", T), ("x", F)], [(None, T), ("z", F)], [(None, T)], [("y", T)], [(None, T)] * 3): check(g, "70", X("xor", *a), stops)
check(g, "70", X("any", (None, T), ("na.rm", T), ("na.rm", F)), stops); check(g, "70", X("any", (None, N), ("na.rm", T))[1], ["FALSE"])
for f in ("abs", "sign"): check(g, "70", X(f, ("y", D([1.0]))), stops); check(g, "70", X(f, ("x", D([1.0])))[1], ["1"])

# ---- odd values for every argument: a value, RError or NotSupported, never a Python exception
g = "odd values"
ODD = [S.NULL, L([]), I([]), D([]), C([]), Z([]), N, I([None]), D([None]), C([None]), Z([None]), B, D([inf, -inf, -0.0]), D([1e308, 5e-324]), 
       S.RList([]), S.RList([D([1.0]), S.NULL]), S.RList([S.RFunction()]), S.RList([S.RList([])]), S.RFunction(), S.REnvironment(),
       I([1, 2], {"class": C(["factor"]), "levels": C(["a", "b"])}), S.RList([D([1.0])], {"class": C(["data.frame"]), "names": C(["a"])}), D([1.0], {"class": C(["Date"])}), C(["a"]), C(["TRUE", ""]),
       Z([complex(nan, 1), complex(inf, inf)]), S.RVector("raw", [1]), I([1, 2, 3]), D([1.5] * 7, names(*"abcdefg")), M([1, 2, 3, 4], 2, 2), M([1], 1, 1), M([], 0, 3), ts([1, 2, 3]), I([1, 2], {"dim": S.NULL, "names": S.NULL}), ts([1, 2, 3], 2.0), I([1, 2], {"tsp": T, "class": C(["ts"])}), D([1.0, 2.0], {"tsp": D([nan, inf, None]), "class": C(["ts"])}), C(["a", "b"], {"tsp": D([1e300, 1e300, 1.0]), "class": C(["ts"])}),
       I([3], {"tsp": D([1.0, 1.0, 1.0])}), D([-1e-300, 1e300, -2.0])]
for f in S.BUILTINS:
    tries = [()] + [(a,) for a in ODD] + list(itertools.product(ODD, ODD)) + [(T, a, T) for a in ODD]
    for vs in tries:
        for flags in ([], [("na.rm", vs[-1])]) if f in ("any", "all") and vs else ([],):
            args = [(None, v) for v in (vs[:-1] if flags else vs)] + flags
            try:
                out = S.BUILTINS[f](S.Session(), None, args)
                ok = out is S.NULL or isinstance(out, S.RVector) and isinstance(out.data, list) and typed(out)
                if out is S.NULL: passed[g] = passed.get(g, 0) + ok; continue
                if ok: dump(out, [])
                if f == "abs" or f in ("+", "-", "*") and out.type == "integer": ok = ok and all(x is None or abs(x) < 2 ** 31 for x in out.data if out.type == "integer")
            except (S.RError, S.NotSupported):
                ok = True
            except Exception:
                ok = False; failed.append((g, f, vs, traceback.format_exc()[-400:]))
            passed[g] = passed.get(g, 0) + ok
for f in ("xor", "isTRUE", "isFALSE", "abs", "sign"):
    for n in ("x", "y", "zz", ""): check(g, f + " named", run(f, [(n, T)])[0] in ("logical", "integer", "double", "ERR"), True)

for k, n in passed.items(): print("%-11s %5d passed, %d failed" % (k, n, sum(1 for e in failed if e[0] == k)))
for e in failed[:12]: print("FAILED", *e[:2], "\n   got ", str(e[2])[:300], "\n   want", str(e[3])[-400:])
sys.exit(bool(failed))
