"""Tests: the cases of cases.md, the examples of the pages, own choices, odd values for every argument, exactness.
Expected texts of cases are read from cases.md itself (run by test/rill-part-matrices.test.ts)"""
import cmath, itertools, math, os, re, sys, time
from fractions import Fraction
H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, H)
from rill_stub import *
from _rill.parts.matrices import matrices
FEW = "--few" in sys.argv
from printer import show

passed = failed = 0


def check(what, got, want):
    global passed, failed
    if got == want or got != got and want != want: passed += 1
    else: failed += 1; print("FAILED %s\n got: %r\nwant: %r" % (what, got, want))


def R(name, *given, **named):
    return run(name, *given, **named)[0]


def message(name, *given, **named):
    try: run(name, *given, **named)
    except RError as e: return e.message
    except NotSupported as e: return "REFUSED"
    return "value"


I = lambda *d: int_(d); D = lambda *d: dbl(map(float, d)); T, F = lgl([True]), lgl([False])
def named(v, *n): return RVector(v.type, v.data, {**v.attrs, "names": chr_(n)})
def mat(v, r, c=None, by=False, dn=None):
    return R("matrix", v, D(r), **({"ncol": D(c)} if c is not None else {}), **({"byrow": T} if by else {}), **({"dimnames": dn} if dn else {}))
def dn(a, b, names=None): return RList([NULL if a is None else chr_(a), NULL if b is None else chr_(b)], {"names": chr_(names)} if names else {})
def frame(names, *cols, rows=None): n = len(cols[0].data); return RList(list(cols), {"names": chr_(names), "class": chr_(["data.frame"]), "row.names": chr_(rows) if rows else int_(range(1, n + 1))})
def arr(v, *d, dimnames=None): return (RList if isinstance(v, RList) else lambda q, a: RVector(v.type, q, a))(v.data, {"dim": int_(d), **({"dimnames": dimnames} if dimnames else {})})
def fun(f): return RFunction(f)
def table(d, r, c, names=("", "")): return RVector("integer", d, {"dim": int_([len(r), len(c)]), "dimnames": dn(r, c, names), "class": chr_(["table"])})
def plus(x, y, k=None):
    if any(not isinstance(v, RVector) or v.type not in ("integer", "double") or None in v.data for v in (x, y)): raise RError("non-numeric argument to binary operator")
    return dbl([a + b + (k.data[0] if k else 0) for a, b in zip(x.data, y.data)])
def times(x, y): return RVector("double" if "double" in (x.type, y.type) else "integer", [None if a * b > 2 ** 31 - 1 and "double" not in (x.type, y.type) else a * b for a, b in zip(x.data, y.data)])
def paste(x, y): return chr_([str(a) + " " + str(b) for a, b in zip(to_strings(x), to_strings(y))])


# ---- CASES.md
cases = {}
for part in re.split(r"^### ", open(os.path.join(H, "cases.md")).read(), flags=re.M)[1:]:
    b = re.findall(r"```(?:r)?\n(.*?)```", part, flags=re.S)
    if len(b) > 1: cases[int(part.split()[0])] = "\n".join(s.rstrip() for s in b[1].rstrip("\n").split("\n"))
S9, m12, m16, m14 = mat(I(*range(1, 10)), 3), mat(I(1, 2), 2), mat(I(*range(1, 7)), 2), mat(I(1, 2, 3, 4), 2)
mt = table([3, 4, 12, 8, 3, 2], ["4", "6", "8"], ["0", "1"]); mtna = table([3, 4, 12, 8, None, 2], ["4", "6", "8"], ["0", "1"])
sc = lambda *d: arr(dbl(d), 2, 2); h = math.sqrt(.5)
xy = mat(I(1, 2, 3, 4), 2, dn=dn(["a", "b"], ["x", "y"]))
def op(f, a, b=None): return RVector("double", [f(p, q) for p, q in zip(a.data, b.data)], a.attrs)
def pick(m, mask): return int_([v for v, k in zip(m.data, mask.data) if k])
def P(*v): return "\n".join(x if isinstance(x, str) else show(x) for x in v)
rc = named(I(1, 2, 3), "x", "y", "z")
runs = {
    1: lambda: show(RVector("double", [a / b for a, b in zip(mt.data[3:], R("rowSums", mt).data)], R("rowSums", mt).attrs)),
    3: lambda: show(R("rowMeans", mat(I(6, 9, 12, 10, 7, 6, 9, 12, 5, 7, 6, 9), 4))),
    10: lambda: show(R("colMeans", frame(["x", "y"], I(1, 2, 3), I(4, 5, 6)))),
    11: lambda: show(R("rowSums", mtna, na__rm=T)),
    13: lambda: show(R("colMeans", arr(dbl([-h, h, math.nan, math.nan]), 2, 2))),
    14: lambda: P(R("rowSums", frame(["a"], I(1, 0, 0, 0, 0), rows=list("12345"))), R("rowSums", frame(["a"], I(1, 2, 3)))),
    15: lambda: P(R("rowSums", m16), R("colMeans", m16)),
    17: lambda: P(R("rowSums", m16), R("colMeans", m16)),
    18: lambda: show(R("rowSums", frame(["a"], int_([1, 2, None, 9]), rows=list("1234")))),
    20: lambda: show(R("rowSums", frame(["u", "v"], I(0, 2, 0), I(1, 1, 1), rows=list("abc")))),
    21: lambda: "Error: " + message("crossprod", I(1, 2, 3), D(1)),
    22: lambda: P(R("crossprod", D(1), I(1, 2, 3)), R("crossprod", mat(I(1, 2, 3), 1), I(1, 2)), R("tcrossprod", I(1, 2, 3), m16), R("tcrossprod", I(1, 2, 3), I(1, 2))),
    23: lambda: "Error: " + message("kronecker", I(1, 2), I(1, 2), chr_(["nosuch"])),
    24: lambda: P(*[R(o, *a) for o, *a in (("crossprod", dbl([None]), dbl([math.nan])), ("crossprod", dbl([math.nan]), lgl([None])), ("tcrossprod", lgl([None]), dbl([math.nan])),
        ("%*%", lgl([None]), dbl([math.nan])), ("crossprod", dbl([None, 1.]), dbl([1., math.nan])), ("crossprod", dbl([math.nan, 1.]), dbl([1., None])), ("crossprod", dbl([math.nan, None])))]),
    26: lambda: P(R("crossprod", m16), R("tcrossprod", m16), R("crossprod", m16, m14)),
    27: lambda: show(R("kronecker", I(1, 2), D(3), fun(plus))),
    28: lambda: show(R("crossprod", mat(D(1, 1, 0, 0, 0, 0, 1, 1), 4), mat(D(1, 0, 1, 0, 0, 1, 0, 1), 4))),
    29: lambda: show(R("kronecker", I(1, 2), D(3), fun(plus), k=D(1))),
    30: lambda: show(R("kronecker", I(1, 2), D(3), fun(lambda key, y, k: dbl([k.data[0] + a * b for a, b in zip(key.data, y.data)])), k=D(5))),
    33: lambda: show(R("kronecker", I(1, 2), I(1, 2, 3))),
    35: lambda: message("kronecker"), 37: lambda: message("kronecker", I(1, 2)),
    36: lambda: show(R("kronecker", I(1, 2), I(1, 2), fun(plus))),
    38: lambda: show(R("kronecker", I(1, 2), I(1, 2), fun(lambda x, y: dbl([a * b for a, b in zip(x.data, y.data)])))),
    39: lambda: show(R("kronecker", chr_(["a"]), chr_(["b"]), fun(paste))),
    40: lambda: message("kronecker", NULL, D(1)),
    41: lambda: show(R("lower.tri", chr_(["a"]), T)), 42: lambda: show(R("upper.tri", RList([D(1), D(2)]), T)),
    43: lambda: show(R("row", mat(D(0), 2, 3), chr_(["TRUE"]))), 44: lambda: show(pick(m16, lgl([c == 1 for c in R("col", m16).data]))),
    45: lambda: show(R("lower.tri", D(5), diag=T)), 46: lambda: show(pick(S9, R("upper.tri", S9))),
    47: lambda: (lambda r, c: P(RVector("logical", [a == b for a, b in zip(r.data, c.data)], r.attrs), op(lambda a, b: a - b, r, c), op(lambda a, b: abs(a - b), r, c), op(lambda a, b: a + 10 * b, r, c)))(R("row", m14), R("col", m14)),
    48: lambda: show(R("col", mat(D(0), 2, 12))), 49: lambda: show(R("lower.tri", I(1, 2, 3), T)), 50: lambda: show(R("upper.tri", arr(I(1, 2, 3), 3), T)),
    51: lambda: message("row"), 52: lambda: message("col"), 53: lambda: show(R("lower.tri", chr_(["a"]), diag=T)), 54: lambda: show(R("upper.tri", mat(D(0), 0, 3) if 0 else arr(dbl([]), 0, 3), diag=T)),
    55: lambda: show(RVector("double", [None if a == b else float(v) for v, a, b in zip(m14.data, R("row", m14).data, R("col", m14).data)], m14.attrs)), 56: lambda: message("col"),
    57: lambda: show(pick(S9, R("lower.tri", S9))), 58: lambda: show(R("upper.tri", S9, diag=D(1))), 59: lambda: show(R("row", arr(dbl([]), 0, 2))),
    62: lambda: show(R("t", mat(I(1, 2, 1, 3, 1, 4, 2, 3, 2, 4, 3, 4), 2))),
    64: lambda: P(R("%*%", I(1, 2, 3), I(1, 2, 3)), R("%*%", I(1, 2, 3), R("t", I(1, 2, 3))), R("%*%", m16, I(1, 2, 3))), 65: lambda: show(R("matrix", I(1, 2, 3, 4), nrow=D(2))),
    66: lambda: (lambda m, n: P(R("t", m), R("t", R("t", m)), R("t", n), "$cols\nNULL\n\n$rows\nNULL" if R("t", n).attrs["dimnames"].attrs["names"].data == ["cols", "rows"] else "?"))(
        mat(I(1, 2, 3, 4), 2, dn=dn(["a", "b"], ["x", "y"], ["rows", "cols"])), mat(I(1, 2, 3, 4), 2, dn=dn(None, None, ["rows", "cols"]))),
    70: lambda: P(R("t", m14), show(R("t", m14).attrs["dim"]), R("%*%", m14, m14)), 71: lambda: P(R("matrix", D(7)), R("matrix", I(1, 2, 3))), 72: lambda: P(m16, m16.attrs["dim"], R("t", m16)),
    74: lambda: P(R("t", mat(I(*range(1, 7)), 2, dn=dn(["a", "b"], ["x", "y", "z"]))), R("t", I(1, 2, 3))),
    75: lambda: "Error in matrix(1:2, nrow = 0) : " + message("matrix", I(1, 2), nrow=D(0)),
    76: lambda: P(R("%*%", RVector("double", [v + 1. for v in xy.data], xy.attrs), xy), R("t", RVector("double", [v * 2. for v in xy.data], xy.attrs)), R("%*%", R("t", xy), RVector("logical", [v > 1 for v in xy.data], xy.attrs))),
    77: lambda: "Error in matrix(1, NaN, 2) : " + message("matrix", D(1), dbl([math.nan]), D(2)),
    8: lambda: show(R("rowSums", mt)), 9: lambda: show(R("colSums", sc(.5, .5, .5, .5))), 60: lambda: message("col", D(1), lgl([None])),
    68: lambda: show(R("t", m16).attrs["dim"]),
    80: lambda: P(R("t", frame(["a", "b"], chr_(["x", "y"]), dbl([1.5, None]))), R("t", R("t", frame(["a"], I(1, 2))))),
    79: lambda: "Error in matrix(1, n = 2) : " + message("matrix", D(1), n=D(2)),
}
last = {10: 2, 11: 2, 14: None, 17: None, 18: None, 20: None, 47: None}
partly = {10: "x y \n2 5".replace(" \n", "\n"), 11: "4  6  8\n11  4 14"}
cut = lambda t, a, b=None: "\n".join(t.split("\n")[a:b])
want = dict(cases); want[10] = cut(cases[10], 0, 2); want[11] = cut(cases[11], 6); want[14] = P(cut(cases[14], 2, 4), cut(cases[14], 5)); want[17] = cut(cases[17], 2)
want[18] = cut(cases[18], 7, 9); want[20] = "a b c\n1 3 1"; want[8] = " 4  6  8 \n11  7 14"; want[9] = "[1] 1 1"; want[68] = "[1] 3 2"; want[80] = cut(cases[80], 0, 6); want[60] = "missing value where TRUE/FALSE needed"
strip = lambda t: "\n".join(re.sub(r"\s+$", "", re.sub(r"^\s+", "", l)) for l in t.split("\n"))
for k, f in runs.items(): check("case %d" % k, strip(f()), strip(want[k]))
print("cases of CASES.md run: %d of %d" % (len(runs), len(cases)), "not run:", sorted(set(cases) - set(runs)))

# ---- examples of the pages
x = RVector("double", [3.] * 8 + [4., 3, 2, 1, 2, 3, 4, 5], {"dim": I(8, 2), "dimnames": dn(None, ["x1", "x2"])})
check("page colSums 1", (R("rowSums", x).data, show(R("colSums", x))), ([7., 6, 5, 4, 5, 6, 7, 8], "x1 x2\n24 24"))
xn = RVector("double", list(x.data), x.attrs); xn.data[2] = xn.data[10] = xn.data[11] = None
check("page colSums NA", R("rowMeans", xn, na__rm=T).data[1::2], [3.0, 3.0, 3.0, 4.0]); check("page colSums NaN", R("rowMeans", xn, na__rm=T).data[2], math.nan)
A = arr(I(*range(1, 25)), 2, 3, 4)
check("page slice.index", [k for k, v in enumerate(R("slice.index", A, D(1, 3)).data) if v == 5], [12, 14, 16])
check("page slice.index 2", R("slice.index", A, D(2)).data, [1, 1, 2, 2, 3, 3] * 4)
check("page slice.index formula", R("slice.index", A, D(3, 1)).data, [1 + (k // 6) + 4 * (k % 2) for k in range(24)])
v, v2 = I(1, 2, 3), I(2, 1); eq = lambda a, b: (a.data, a.attrs["dim"].data) == (b.data, b.attrs["dim"].data)
check("page crossprod", [eq(R("tcrossprod", v, m16), R("%*%", v, R("t", m16))), eq(R("tcrossprod", v, m16), R("crossprod", v, R("t", m16))), eq(R("crossprod", m16, v2), R("%*%", R("t", m16), v2)), R("crossprod", I(1, 2, 3, 4)).data], [True] * 3 + [[30.]])
fred = mat(I(*range(1, 13)), 3, 4, dn=dn(list("ABC"), list("DEFG"))); bill = named(D(100, 1000), "happy", "sad"); k = R("kronecker", fred, bill, make__dimnames=T)
check("page kronecker", (k.attrs["dimnames"].data[0].data, k.attrs["dimnames"].data[1].data, k.data[:4]), (["A:happy", "A:sad", "B:happy", "B:sad", "C:happy", "C:sad"], ["D:", "E:", "F:", "G:"], [100., 1000, 200, 2000]))
check("page matmult", R("%*%", I(1, 2, 3, 4), mat(I(*range(1, 13)), 4)).data, [30., 70, 110]); check("page lower.tri", sum(R("lower.tri", mat(I(*range(1, 21)), 4)).data), 6)
check("page matrix", show(mat(D(1, 2, 3, 11, 12, 13), 2, 3, True, dn(["row1", "row2"], ["C.1", "C.2", "C.3"]))), "     C.1 C.2 C.3\nrow1   1   2   3\nrow2  11  12  13")
check("page row", R("row", mat(I(*range(1, 13)), 3, 4)).data, [1, 2, 3] * 4); check("page t", R("t", R("t", m16)).data, m16.data)

# ---- questions of TASK.md and choices
check("warning", [run("matrix", I(*range(1, 7)), D(4), D(4))[1], run("matrix", I(*range(1, 13)), D(3), D(2))[1], run("matrix", int_([]), D(2), D(2))[1]],
      [["data length [6] is not a sub-multiple or multiple of the number of rows [4]"], ["data length differs from size of matrix: [12 != 3 x 2]"], []])
check("sum exact", R("rowSums", mat(D(1, 1e100, 1, -1e100), 1)).data, [2.0]); check("overflow on the way", R("colSums", mat(D(1e308, 1e308, -1e308), 3)).data + R("colMeans", mat(D(1e308, 1e308, 1e308), 3)).data, [1e308] * 2)
check("no -0", [math.copysign(1, z) for z in R("rowSums", mat(dbl([-0.0]), 1)).data + R("%*%", dbl([-0.0]), D(1)).data + R("kronecker", D(0), D(-1)).data], [1.0] * 3)
check("integer overflow", (R("rowSums", mat(I(2147483647, 2147483647), 1)).data, R("%*%", I(2147483647), I(2)).data), ([4294967294.0], [4294967294.0]))
check("memory", message("matrix", I(1, 2), D(1e5), D(1e5))[:15], "cannot allocate"); check("memory 2", message("crossprod", arr(dbl([]), 0, 2 ** 20))[:15], "cannot allocate")
check("huge empty", R("matrix", int_([]), D(2 ** 31 - 1), D(0)).attrs["dim"].data, [2 ** 31 - 1, 0])

seen = []
R("kronecker", dbl([]), arr(int_([]), 1, 0), fun(lambda a, b: seen.append((a.attrs["dim"].data, b.attrs["dim"].data)) or a)); R("kronecker", D(1, 2), arr(int_([]), 1, 0), fun(lambda a, b: seen.append(a.attrs) or b))
check("empty operands of FUN", seen, [([0, 1], [1, 0]), {}])

# ---- exactness against fractions; products against the error bound
import random
rnd = random.Random(5)
for _ in range(400):
    r, n, c = rnd.randint(1, 4), rnd.randint(1, 6), rnd.randint(1, 4); g = lambda k: [rnd.uniform(-1, 1) * 10. ** rnd.randint(-12, 12) for _ in range(k)]
    a, b = arr(dbl(g(r * n)), r, n), arr(dbl(g(n * c)), n, c); p = R("%*%", a, b); ok = True
    for i in range(r):
        row = list(map(Fraction, a.data[i::r])); ok &= R("rowSums", a).data[i] == float(sum(row)); ok &= R("rowMeans", a).data[i] == float(sum(row) / n)
        for k in range(c):
            col = list(map(Fraction, b.data[k * n:(k + 1) * n])); e = abs(Fraction(p.data[i + k * r]) - sum(s * t for s, t in zip(row, col)))
            ok &= e <= Fraction(n, 2 ** 53) * sum(abs(s * t) for s, t in zip(row, col)) * Fraction(1001, 1000)
    check("exact", ok, True)
for _ in range(300):       # patched cells against the plain loop
    r, n, c = rnd.randint(1, 4), rnd.randint(1, 5), rnd.randint(1, 4); pickv = lambda: rnd.choice([None, math.nan, math.inf, -math.inf, 0., 1., -2., 3.5, 2., 1e200 if _ % 3 == 0 else 1.])
    a, b = arr(dbl([pickv() for _k in range(r * n)]), r, n), arr(dbl([pickv() for _k in range(n * c)]), n, c); want_ = []
    for k in range(c):
        for i in range(r):
            s = 0.
            for j in range(n):
                p, q = a.data[i + j * r], b.data[j + k * n]
                if s is None or s != s: break
                v_ = next((z for z in (p, q) if z is None or z != z), 0) if (p is None or q is None or p != p or q != q) else p * q
                s = v_ if v_ is None or v_ != v_ else s + v_
            want_.append(s)
    check("patched", list(map(repr, R("%*%", a, b).data)), list(map(repr, want_)))

# ---- round 2: one block per finding of the reader's first report; BASIS rows in brackets
nan, inf, big = math.nan, math.inf, 1.7e308
def fac(*d, levels=None, cls=("factor",)): lv = levels or sorted({q for q in d if q is not None}); return int_([None if q is None else lv.index(q) + 1 for q in d], {"levels": chr_(lv), "class": chr_(cls)})
def Z(*d): return RVector("complex", list(d))
def cells(v): return [repr(e) for e in v.data]
hz = complex(big, big)
check("1 huge complex beside NA [D12]", [R("%*%", Z(hz, None), Z(1 + 0j, 1 + 0j)).data, R("crossprod", Z(hz), Z(None)).data, R("tcrossprod", Z(None, hz), Z(None)).data[0], R("%*%", Z(None, hz), Z(1 + 0j, 2 - 1j)).data], [[None], [None], None, [None]])
check("1 huge complex beside NaN", cells(R("%*%", Z(hz, complex(nan, 0)), Z(2 - 1j, 1 + 0j))), ["(nan+nanj)"])
check("1 huge complex sums", (R("rowSums", mat(Z(hz, hz), 1)).data, R("rowMeans", mat(Z(hz, hz), 1)).data), ([complex(inf, inf)], [hz]))
for label in ("FALSE", "F", "false", "TRUE", "no", "b", "0", "1"):                    # finding 2 [A2, A3]
    f_ = fac(label)
    check("2 factor " + label, [R("upper.tri", m14, diag=f_).data, R("lower.tri", m14, diag=f_).data, R("row", m14, as__factor=f_).attrs["levels"].data, R("col", m14, as__factor=f_).attrs["levels"].data,
          mat(I(1, 2, 3, 4), 2).data != R("matrix", I(1, 2, 3, 4), D(2), byrow=f_).data] + [R(n, mat(dbl([1., None]), 1 if n[0] == "r" else 2), na__rm=f_).data for n in ("rowSums", "colSums", "rowMeans", "colMeans")],
          [[True, False, True, True], [True, True, False, True], ["1", "2"], ["1", "2"], True] + [[1.]] * 4)
check("2 the words themselves", [R("upper.tri", m14, diag=chr_([w])).data[0] for w in ("FALSE", "F", "false", "False", "TRUE", "T", "true", "True")], [False] * 4 + [True] * 4)
check("2 factor, wrong", [message("row", m14, fac(None, levels=["a"])), message("row", m14, fac("a", "b")), message("row", m14, fac()), message("kronecker", I(1), I(1), make__dimnames=fac("TRUE")), message("matrix", I(1), byrow=fac(None, levels=["a"])), message("rowSums", m14, na__rm=fac()), message("row", m14, chr_([None]))],
      ["argument is not interpretable as logical", "the condition has length > 1", "argument is of length zero", "argument is not interpretable as logical", "invalid 'byrow' argument", "invalid 'na.rm' argument", "argument is not interpretable as logical"])
def bare(cols, rn): return RList(cols, {"names": chr_(["a", "b"][:len(cols)]), "class": chr_(["data.frame"]), "row.names": rn})      # findings 3 and 4 [A4, A5]
check("3 row names", [R("row", bare([I(5, 6)], I(4, 2)), T).attrs["levels"].data, R("col", bare([I(5, 6)], I(4, 2)), T).attrs["levels"].data, R("row", bare([I(5, 6)], chr_(["p", "q"]))).data, R("lower.tri", bare([], chr_(["p", "q"]))).attrs["dim"].data], [["4", "2"], ["a"], [1, 2], [2, 0]])
check("3 row names that don't fit", [message(n, bare([I(5, 6, 7)], rn)) for rn in (int_([None, -3]), int_([None, 3]), int_([None]), I(1, 2), int_([]), NULL) for n in ("row", "lower.tri", "rowSums")], ["REFUSED"] * 18)
got_ = []                                                                              # finding 3, series and other classes as operands of FUN [E3, E9]
def look(a, b): got_.append(tuple({k: v.data for k, v in o.attrs.items()} for o in (a, b))); return dbl([0.] * len(a.data))
def cl(v, *c, **more): a = {**v.attrs, "class": chr_(c), **more}; return RList(v.data, a) if isinstance(v, RList) else RVector(v.type, v.data, a)
uv, day, sec, dif, ser, own = fac("u", "v"), cl(D(1, 2), "Date", foo=I(1)), cl(D(1, 2), "POSIXct", "POSIXt", tzone=chr_(["UTC"])), cl(D(1, 2), "difftime", units=chr_(["hours"])), cl(I(1, 2), "ts", tsp=D(1, 2, 1)), cl(named(D(1, 2), "a", "b"), "noquote", units=chr_(["u"]))
for o in (uv, day, dif, ser, own, cl(I(1, 2), "noquote"), RVector("integer", [1, 2], {"foo": I(1)})):
    R("kronecker", o, D(1, 2), fun(look)); R("kronecker", D(1, 2), o, fun(look))
check("3 operands of FUN", [g[k % 2] for k, g in enumerate(got_)], [e for w in ({"class": ["factor"], "levels": ["u", "v"]}, {"class": ["Date"]}, {"class": ["difftime"], "units": ["hours"]}, {}, None, {}, {})
      for e in ([w, w] if w is not None else [{"names": list("abab")}, {"names": list("aabb")}])])
got_.clear(); R("kronecker", cl(dbl([]), "zz"), I(1, 2), fun(look)); R("kronecker", own, dbl([]), fun(look))
check("3 operands without values", [g[0] for g in got_], [{"class": ["zz"], "dim": [0]}, {"names": []}]); got_.clear()
for a_, b_ in ((own, m14), (m14, own), (own, I(1)), (cl(named(I(1, 2), "a", "b"), "Date"), m14)): R("kronecker", a_, b_, fun(look))
check("names of a padded operand [E10]", got_, [({}, {}), ({}, {}), ({"names": ["a", "b"]}, {}), ({"class": ["Date"]}, {})])
check("3 broken-down times", message("kronecker", RList([D(1)] * 11, {"class": chr_(["POSIXlt", "POSIXt"])}), D(1), fun(look)), "REFUSED")
check("3 slice numbers [G11]", [max(R("slice.index", arr(I(1, 2), 2, 1), dbl([1.] * 30)).data), message("slice.index", arr(I(1, 2), 2, 1), dbl([1.] * 31)), max(R("slice.index", R("matrix", I(0), D(1290)), D(1, 1, 1)).data), message("slice.index", R("matrix", I(0), D(1291)), D(1, 1, 1))], [2 ** 30, "REFUSED", 1290 ** 3, "REFUSED"])
for n in ("rowSums", "colSums", "rowMeans", "colMeans"):                               # finding 5 [F2]
    check("5 dims " + n, [message(n, A, dims=v) for v in (chr_(["1"]), chr_(["2"]), chr_(["a"]), chr_([None]), fac("1"), chr_([]), D(1), D(2), D(1.9), T, F, D(3), D(2.5), D(.5), D(1, 1))], ["REFUSED"] * 5 + ["invalid 'dims'"] + ["value"] * 4 + ["invalid 'dims'"] * 5)
for e in (chr_([]), int_([]), lgl([]), dbl([]), Z(), fac(), RList([]), arr(dbl([]), 0, 2), named(chr_([]))):   # finding 6 [B8]
    check("6 dimnames empty", R("matrix", I(1, 2), dimnames=e).attrs.keys(), {"dim": 0}.keys())
check("6 dimnames with values", [message("matrix", I(1, 2), dimnames=e) for e in (chr_(["a", "b"]), lgl([None]), I(1), uv, fun(plus), REnvironment())], ["'dimnames' must be a list"] * 6)
fd = lambda *c: RList(list(c), {"names": chr_(["u", "v", "w"][:len(c)]), "class": chr_(["data.frame"]), "row.names": int_(range(1, len(c[0].data) + 1) if c else [])})
def dnames(v): d = R("matrix", I(1, 2, 3, 4), D(2), dimnames=v).attrs.get("dimnames"); return d and ([e if e is NULL else e.data for e in d.data], d.attrs["names"].data)
check("6 a frame as dimnames", [dnames(fd(chr_(["a", "b"]), dbl([1.5, 2.]))), dnames(fd(fac("q", "p"), lgl([True, None]))), dnames(fd(I(1, 2))), dnames(fd()), dnames(fd(cl(D(19723, 19724), "Date"), I(1, 2)))],
      [([["a", "b"], ["1.5", "2"]], ["u", "v"]), ([["q", "p"], ["TRUE", None]], ["u", "v"]), ([["1", "2"], NULL], ["u", ""]), None, ([["19723", "19724"], ["1", "2"]], ["u", "v"])])
check("6 a frame that doesn't fit", [message("matrix", I(1, 2, 3, 4), D(2), dimnames=v) for v in (fd(I(1), I(1)), fd(I(1, 2), I(1, 2), I(1, 2)))], ["length of 'dimnames' [1] not equal to array extent", "length of 'dimnames' [3] must match that of 'dims' [2]"])
def three(a, b): return [cells(R("%*%", a, b)), cells(R("crossprod", a, b)), cells(R("tcrossprod", mat(a, 1), mat(b, 1)))]       # finding 8 [D20, D21]
for a_, b_, w in ((D(1e200, 1), D(1e200, -1), "inf"), (D(-1, 1e200), D(1, 1e200), "inf"), (D(1e200, 1e200), D(-1e200, -1), "-inf"), (D(big, big), D(1, 1), "inf"), (D(big, -big), D(1, 1), "0.0"), (D(1e154, 1), D(1e153, 1), repr(1e154 * 1e153 + 1))):
    check("8 range " + w, three(a_, b_), [[w]] * 3)
check("8 order decides", [message(o, a_, b_) for a_, b_ in ((D(big, -1e200), D(1e200, 1e200)), (D(big, big, -big), D(1, 1, 1)), (D(1e200, 1e200, 1), D(1e200, -1e200, 1)), (Z(hz), Z(2 - 1j)), (Z(1e200 + 0j), Z(1e200 + 0j)), (Z(1e200 + 1e200j), Z(1e200 + 1e200j))) for o in ("%*%", "crossprod")], ["REFUSED"] * 12)
check("8 beside NA", (cells(R("%*%", arr(dbl([1e200, None, 1., 1e200]), 2, 2), arr(D(1e200, 1, 1, 1e200), 2, 2))), message("%*%", arr(Z(hz, None), 2, 1), Z(1 + 0j)), message("%*%", arr(Z(hz, None), 2, 1), Z(2 - 1j))), (["inf", "None", "2e+200", "None"], "value", "REFUSED"))
check("8 Kronecker", (cells(R("kronecker", D(1e200, 1), D(-1e200, 2))), message("kronecker", Z(hz), Z(2 - 1j))), (["-inf", "2e+200", "-1e+200", "2.0"], "REFUSED"))
check("10 sign of zero [E8]", [str(R("kronecker", Z(a_), Z(b_)).data[0]) for a_, b_ in ((-1 + 0j, 0j), (0j, -2 + 0j), (complex(-0.0, -1), 1 + 0j), (0j, 0j))], ["0j", "0j", "-1j", "0j"])
f22, f222 = arr(fac("b", "a", "b", "c"), 2, 2), arr(fac(*"12345678"), 2, 2, 2)           # refused input 1 [F1]
f22, f222 = (RVector("integer", o.data, {**o.attrs, "levels": o_.attrs["levels"], "class": chr_(["factor"])}) for o, o_ in ((f22, fac("b", "a", "b", "c")), (f222, fac(*"12345678"))))
check("factor matrix", [R(n, f22).data for n in ("rowSums", "colSums", "rowMeans", "colMeans")] + [R("rowSums", f222, dims=D(2)).data], [[4., 4.], [3., 5.], [2., 2.], [1.5, 2.5], [6., 8., 10., 12.]])
check("a frame has no names of dimensions [G9]", message("slice.index", fd(I(1, 2), I(1, 2)), chr_(["u"])), "'x' must have named dimnames")

# ---- round 3: the reader's second report
# What rep() leaves of a class vector, as R showed it for each: the attributes it keeps beside the class, or None if the
# class goes too [A6, E3]
CLASSES = {
    ("factor",): ("levels",), ("ordered", "factor"): ("levels",), ("AsIs", "factor"): ("levels",),
    ("Date",): (), ("AsIs", "Date"): (), ("POSIXct", "POSIXt"): ("tzone",), ("difftime",): ("units",),
    ("numeric_version",): (), ("package_version", "numeric_version"): (),
    ("R_system_version", "package_version", "numeric_version"): (), ("roman",): (), ("person",): (),
    **dict.fromkeys([(c,) for c in (
        "noquote", "AsIs", "table", "ftable", "by", "hexmode", "octmode", "object_size", "proc_time", "ts", "dist", "rle",
        "logLik", "density", "htest", "acf", "simple.list", "loadings", "matrix", "integer", "numeric", "character",
        "logical", "list")]),
    ("summaryDefault", "table"): None, ("xtabs", "table"): None, ("poly", "matrix"): None, ("matrix", "array"): None,
    ("mts", "ts", "matrix", "array"): None}
refused = []; keep = {"levels": chr_(["u", "v"]), "units": chr_(["mins"]), "tzone": chr_(["UTC"])}
for c_, k_ in CLASSES.items():                                                          # finding 1 [A6, E3]
    o, w = RVector("integer", [1, 2], {**{k: keep[k] for k in k_ or ()}, "foo": I(1), "class": chr_(c_)}), {**({} if k_ is None else {"class": list(c_), **{k: keep[k].data for k in k_}})}
    if c_ == ("person",): o = RList([I(1), I(2)], o.attrs)
    if message("kronecker", o, D(1, 2), fun(look)) == "REFUSED": refused.append(c_); continue
    got_.clear(); R("kronecker", o, D(1, 2), fun(look)); R("kronecker", D(1, 2), o, fun(look)); check("1 class " + "/".join(c_), [got_[0][0], got_[1][1]], [w, w])
check("classes whose rep() Rill refuses", refused, [("POSIXct", "POSIXt"), ("numeric_version",), ("package_version", "numeric_version"), ("R_system_version", "package_version", "numeric_version"), ("roman",), ("person",)])
rom = cl(I(1, 2), "roman")
check("1 roman reaches FUN", message("kronecker", rom, chr_(["x", "y"]), fun(lambda a, b: chr_([("I" * i if a.attrs["class"].data == ["roman"] else str(i)) + " " + s for i, s in zip(a.data, b.data)]))), "REFUSED")
strange = [cl(I(1, 2), "zz"), cl(I(1, 2), "zz", "factor", levels=chr_(["p", "q"])), cl(I(1, 2), "mine", "roman"), cl(I(1, 2), "Surv"), cl(RList([I(1), I(2)]), "zz"), cl(RList([D(1)] * 11), "POSIXlt", "POSIXt"), cl(I(1, 2), "Date", "zz")]
for o in strange:
    check("1 class never observed", [message("lower.tri", o), message("upper.tri", o), message("slice.index", o, D(1))] , ["REFUSED"] * 3)
check("1 what doesn't ask for the class", [R("matrix", strange[0]).data, R("t", strange[0]).attrs["class"].data, R("lower.tri", cl(m14, "zz")).data, R("rowSums", cl(m14, "zz")).data, R("crossprod", strange[0]).data], [[1, 2], ["zz"], [False, True, False, False], [4., 6.], [5.]])
def far(n, k): return cl(dbl([1.] * k), "dist", Size=n)                                 # the same elsewhere: triangles of distances [G2]
check("1 triangles of distances", [R("lower.tri", far(I(3), 3)).data, R("upper.tri", far(I(3), 3), T).data, R("lower.tri", far(D(2), 1)).attrs["dim"].data, R("lower.tri", far(I(4), 6)).attrs["dim"].data],
      [[False, True, True, False, False, True, False, False, False], [True, False, False, True, True, False, True, True, True], [2, 2], [4, 4]])
check("1 distances that don't fit", [message("lower.tri", far(n, k)) for n, k in ((I(3), 2), (I(4), 3), (NULL, 3), (int_([None]), 3), (dbl([nan]), 3), (dbl([inf]), 3), (chr_(["3"]), 3), (I(1), 0), (D(2.5), 3), (int_([]), 1), (I(-2), 3))], ["REFUSED"] * 11)
H_, h_ = 1e200 + 0j, 1e200 + 1e200j                                                       # finding 2 [D12]
for a_, b_, w in ((Z(H_, -H_, None), Z(H_, H_, 1 + 0j), "REFUSED"), (Z(None, H_, -H_), Z(1 + 0j, H_, H_), "REFUSED"), (Z(H_, None, -H_), Z(H_, 1 + 0j, H_), "REFUSED"), (Z(h_, None), Z(h_, 1 + 0j), "REFUSED"), (Z(h_, None), Z(h_.conjugate(), 1 + 0j), "REFUSED"), (Z(H_, 1e200j, None), Z(H_, 1e200j, 1 + 0j), "REFUSED"),
                  (Z(H_, H_, None), Z(H_, H_, 1 + 0j), "value"), (Z(H_, None), Z(H_, 1 + 0j), "value"), (Z(1 + 1e200j, None), Z(2 + 1e200j, 1 + 0j), "value"), (Z(H_, -H_, 1 + 0j, None), Z(1 + 0j, 1 + 0j, 1 + 0j, 1 + 0j), "value"), (Z(hz, None), Z(2 - 1j, 1 + 0j), "value")):
    check("2 complex range beside NA", [message(o, a_, b_) for o in ("%*%", "crossprod")] + [message("tcrossprod", mat(a_, 1), mat(b_, 1))], [w] * 3)
    if w == "value": check("2 NA then", R("%*%", a_, b_).data, [None])
check("2 NaN stays NaN", cells(R("%*%", Z(H_, -H_, complex(nan, 0)), Z(H_, H_, 1 + 0j))), ["(nan+nanj)"]); check("2 real, unchanged", cells(R("%*%", dbl([1e200, -1e200, None]), D(1e200, 1e200, 1))), ["nan"])
for name in ("rowSums", "colSums", "rowMeans", "colMeans"):                              # the same elsewhere: complex sums [F8]
    m_ = lambda *z: mat(Z(*z), 1 if name[0] == "r" else len(z))
    check("2 " + name, [message(name, m_(*z)) for z in ((complex(inf, 0), complex(-inf, 0), None), (None, complex(1, nan)), (complex(nan, 0), None), (complex(0, inf), None, complex(0, -inf)), (complex(inf, 1), None), (complex(inf, -inf), None), (1j, None), (complex(nan, 0), 1j))], ["REFUSED"] * 4 + ["value"] * 4)
    check("2 na.rm " + name, message(name, m_(None, complex(1, nan)), T), "value"); check("2 NA " + name, R(name, m_(complex(inf, 1), None)).data, [None])
for name, w in (("+", [4., 5.]), ("*", [3., 6.])):                                        # refused input 1 [E5]
    s_ = Session(); s_.base.update({"+": fun(plus), "*": fun(times)}); check("symbol as FUN " + name, run("kronecker", I(1, 2), I(3), RSymbol(name), sess=s_)[0].data, w)
check("symbol, unknown", message("kronecker", I(1), I(1), RSymbol("nosuch")), "object 'nosuch' of mode 'function' was not found")
def rowl(e): return R("matrix", I(1, 2), dimnames=RList([e])).attrs["dimnames"].data[0]    # found by ourselves [B8]
check("names and class of labels", [{k: v.data for k, v in rowl(e).attrs.items()} for e in (named(I(1, 2), "p", "q"), fac("u", "v"), named(chr_(["a", "b"]), "p", "q"), cl(chr_(["a", "b"]), "noquote"), RList([chr_(["a"]), chr_(["b"])], {"names": chr_(["p", "q"])}))], [{}, {}, {"names": ["p", "q"]}, {"class": ["noquote"]}, {}])
broken = [cl(I(1, 2), "factor"), cl(I(1, 2), "factor", levels=chr_(["a"])), cl(D(1, 2), "factor", levels=chr_(["a", "b"])), cl(I(0, 1), "factor", levels=chr_(["a"])), cl(I(1, 2), "factor", levels=NULL)]
check("factor without its labels [A7]", [message("matrix", o) for o in broken] + [message("matrix", I(1, 2), dimnames=RList([o])) for o in broken], ["REFUSED"] * 10)
nameless = [RList([I(1, 2)], {"class": chr_(["data.frame"]), "row.names": I(1, 2)}), RList([I(1, 2)], {"class": chr_(["data.frame"]), "row.names": I(1, 2), "names": NULL}), RList([I(1, 2)], {"class": chr_(["data.frame"]), "row.names": broken[0], "names": chr_(["a"])})]
check("a frame without names [G5]", [message("col", nameless[0], T), message("col", nameless[1], T), message("row", nameless[2], T)], ["REFUSED"] * 3)
check("third argument of a product: Rill's evaluator has warned already (_rill/rare.py)", run("%*%", I(1), I(1), I(1))[1], [])

# ---- round 4: the reader's third report
def with_base(f, *a, **k):
    s_ = Session(); s_.base.update({"+": fun(plus), "*": fun(times), "paste": fun(paste)}); s_.functions.update({"*": fun(lambda a, b: chr_(["own"] * len(a.data))), "paste": fun(times), "mine": fun(times)})
    return run("kronecker", *a, f, sess=s_, **k)[0]
def tv(x): return x.type, x.data
for f_ in (chr_(["*"]), chr_(["*"], {"names": chr_(["a"])}), cl(chr_(["*"]), "AsIs"), cl(chr_(["*"]), "noquote"), arr(chr_(["*"]), 1), arr(chr_(["*"]), 1, 1)):   # finding 1 [E5]
    check("1 the text *", [tv(with_base(f_, I(1, 2), I(3))), tv(with_base(f_, I(100000), I(100000))), tv(with_base(f_, lgl([True, False]), T))], [("double", [3., 6.]), ("double", [1e10]), ("double", [1., 0.])])
for f_ in (RSymbol("*"), fun(times)):
    check("1 the symbol or function *", [tv(with_base(f_, I(1, 2), I(3))), tv(with_base(f_, I(100000), I(100000))), tv(with_base(f_, I(1, 2), D(1.5)))], [("integer", [3, 6]), ("integer", [None]), ("double", [1.5, 3.])])
check("1 no FUN", tv(run("kronecker", I(1, 2), I(3))[0]), ("double", [3., 6.]))
check("1 base before one's own [E11]", [tv(with_base(f_, I(1), I(3))) for f_ in (chr_(["paste"]), RSymbol("paste"), chr_(["mine"]), RSymbol("mine"))], [("character", ["1 3"])] * 2 + [("integer", [3])] * 2)
check("1 * as factor or list", [message("kronecker", I(1), I(1), f_) for f_ in (fac("*"), RList([chr_(["*"])]))], ["FUN has to be a function or one name of a function"] * 2)
check("1 further arguments with * [E12]", [message("kronecker", I(1, 2), I(3), k=v) for v in (D(1), NULL)] + [message("kronecker", I(1, 2), I(3), chr_(["*"]), F, v) for v in (D(1), NULL, chr_(["a"]))], ['the product "*" takes no further arguments'] * 5)
own2 = lambda d, *n: named(arr(I(*range(1, math.prod(d) + 1)), *d), *n)                    # finding 2 [E10]
nm = lambda *a: [NULL if "names" not in o.attrs else o.attrs["names"].data for o in seen(*a)]
def seen(x, y): keep_ = []; R("kronecker", x, y, fun(lambda a, b: (keep_.extend([a, b]), dbl([0.] * len(a.data)))[1])); return keep_
M_, V_ = own2([1, 2], "a", "b"), named(I(1, 2), "p", "q")
check("2 names of a matrix", [nm(M_, I(1, 2)), nm(I(1, 2), M_), nm(M_, M_), nm(V_, M_), nm(M_, V_)], [[list("abab"), NULL], [NULL, list("aabb")], [list("abab"), list("aabb")], [NULL, list("aabb")], [list("abab"), NULL]])
check("2 names of an array", [nm(own2([2, 1, 2], *"abcd"), I(1, 2)), nm(M_, own2([1, 1, 2], "u", "v")), nm(own2([1, 1, 2], "u", "v"), arr(D(1), 1, 1, 1, 1))], [[list("abcdabcd"), NULL], [NULL, list("uuvv")], [NULL, NULL]])
check("2 names beside dimnames", [nm(named(mat(I(1, 2), 1, dn=dn(["r"], ["u", "v"])), "a", "b"), I(1)), nm(mat(I(1, 2), 1, dn=dn(["r"], ["u", "v"])), I(1)), nm(named(arr(I(1, 2), 1, 2), "a", None), I(1))], [[["a", "b"], NULL], [NULL, NULL], [["a", None], NULL]])
check("2 names and class", [sorted(o.attrs) for o in seen(*[RVector(v.type, v.data, {**v.attrs, "dim": int_([1, 2]), "names": chr_(["a", "b"])}) for v in (fac("u", "v"), day)])], [["class", "levels", "names"], ["class", "names"]])
check("2 the reader's call", (lambda v: (v.attrs["dim"].data, v.data))(R("kronecker", M_, I(1, 2), fun(lambda a, b: a.attrs["names"]))), ([2, 2], list("aabb")))
e02 = arr(int_([]), 0, 2, dimnames=dn(None, ["u", "v"])); e02n = RVector("integer", [], {**e02.attrs, "names": chr_([])})     # the same elsewhere: empty operands [E9]
check("2 empty operands", [sorted(seen(*p)[k].attrs) for p, k in (((e02, I(1, 2)), 0), ((I(1, 2), e02), 1), ((e02, arr(D(1), 1, 1, 1)), 0), ((e02n, I(1, 2)), 0), ((e02n, arr(D(1), 1, 1, 1)), 0), ((named(int_([])), I(1)), 0), ((M_, int_([])), 0), ((M_, int_([])), 1))],
      [["dim", "dimnames"], ["dim", "dimnames"], ["dim"], ["dim", "dimnames", "names"], ["dim"], ["dim"], ["names"], ["dim"]])
for n, *a in (("matrix", D(2)), ("t",), ("%*%", M_), ("crossprod",), ("tcrossprod",), ("%x%", I(1, 2)), ("rowSums",), ("colMeans",), ("lower.tri",), ("row",), ("col",), ("slice.index", D(1))):
    x_ = own2([2, 2], *"abcd"); check("2 no other function keeps such names " + n, "names" in R(n, x_, *([x_] if n == "%*%" else a)).attrs, False)
check("3 NA beside a number", [R("rowSums", mat(Z(1 + 2j, None), 1)).data, R("rowMeans", mat(Z(1 + 2j, None), 1)).data], [[None], [None]])

# ---- odd values for every argument: a value, RError or NotSupported, never another exception
odd = [NULL, int_([]), dbl([]), chr_([]), lgl([None]), dbl([None]), dbl([math.nan]), dbl([math.inf]), dbl([-math.inf]), D(-1), D(0), D(1.5), D(1e300), D(2 ** 31), D(2 ** 53), int_([None]), I(1, 2, 3),
       chr_([None]), chr_(["a"]), chr_(["TRUE"]), chr_([""]), T, F, lgl([True, None]), RList([]), RList([D(1), chr_(["b"])]), RList([NULL, NULL]), RVector("complex", [1j]), RVector("complex", [None, complex(math.nan, 1)]),
       RVector("complex", [complex(math.inf, 1)]), RVector("complex", []), int_([1, 2], {"levels": chr_(["u", "v"]), "class": chr_(["factor"])}), int_([None], {"levels": chr_([]), "class": chr_(["factor"])}), RFunction(plus), RFunction(paste),
       RFunction(lambda *a, **k: NULL), REnvironment(), RSymbol("q"), m16, xy, A, arr(dbl([]), 0, 3), arr(dbl([]), 3, 0), arr(dbl([]), 0, 0), arr(chr_([]), 0, 2), arr(I(1, 2), 2, dimnames=RList([chr_(["a", None])])),
       frame(["a", "b"], I(1, 2), D(1, 2)), frame(["a"], chr_(["x"])), RList([], {"names": chr_([]), "class": chr_(["data.frame"]), "row.names": int_([])}), arr(RList([D(1), NULL]), 1, 2), D(5e-324, 1e308, 1e308), D(big, -1e200), D(1e200, 1e200), Z(hz), Z(hz, None), Z(None, hz), Z(complex(big, inf), hz), arr(Z(hz, None, 1j, hz), 2, 2), arr(dbl([big, None, -big, inf]), 2, 2),
       fac("FALSE"), fac("a", None), arr(fac("a", "b"), 1, 2), f22, chr_(["1", "2"]), Z(None), Z(), bare([I(1, 2, 3)], int_([None, -3])), bare([I(1)], NULL), fd(chr_(["a", "b"]), I(1, 2)), uv, day, sec, ser, own, *strange, *broken, nameless[2], far(I(3), 3), far(I(3), 2), rom, Z(H_, -H_, None), None]
odd.pop(); odd += [M_, e02n, RSymbol("*"), RSymbol(""), chr_(["*"])]
usual = {"X": m16, "Y": I(1, 2), "FUN": RFunction(plus), "make.dimnames": T, "data": I(*range(1, 7)), "nrow": D(2), "ncol": D(3), "byrow": T, "dimnames": NULL, "x": m16, "diag": T, "as.factor": T, "MARGIN": D(1), "na.rm": T, "dims": D(1)}
calls = bad = 0; t0 = time.time()
def probe(name, given):
    global calls, bad
    calls += 1
    try: BUILTINS[name](Session(), None, given)
    except (RError, NotSupported): pass
    except Exception as e: bad += 1; bad < 6 and print("EXCEPTION", name, given, repr(e))
for name, sig in FORMALS.items():
    fs = [f for f in sig.formals if f != "..."]
    probe(name, [])
    if sig.formals == ("...",):
        for a in odd:
            probe(name, [(None, a)])
            for b in itertools.islice(odd, calls % 7, None, 7) if FEW else odd: probe(name, [(None, a), ("y", b)])
        probe(name, [(None, D(1))] * 4); continue
    for f in fs:
        for o in odd: probe(name, [(g, o if g == f else usual[g]) for g in fs]); probe(name, [(f, o)])
    for f, g in itertools.combinations(fs, 2):
        for o in odd:
            for p in itertools.islice(odd, calls % 23, None, 23) if FEW else odd: probe(name, [(q, o if q == f else p if q == g else usual[q]) for q in fs])
print("odd values: %d calls, %d Python exceptions, %.1f s" % (calls, bad, time.time() - t0)); check("odd values", bad, 0)
print("checks passed %d, failed %d" % (passed, failed)); sys.exit(failed > 0)
