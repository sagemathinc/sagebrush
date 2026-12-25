"""Examples of the pages, choices of BASIS.md, error bounds against exact fractions, odd values."""
import cmath, itertools, math, random, sys, traceback
FEW = "--few" in sys.argv
from fractions import Fraction as Fr
import rill_stub as s
from rill_stub import RVector, RList, NULL, RError, NotSupported, call
from _rill.parts.linear import linear
from made import qr
from test_cases import msg, mat, vec, num, dg, solve, c2i, det, diag, eig, cols, mm, flat, chol, S2, P2, T, F

done, failed = 0, []
def ok(name, truth):
    global done
    done += 1
    if not truth: failed.append(name)
def ends(kind, f, *a, **k):
    try: f(*a, **k)
    except kind: return True
    except (RError, NotSupported): return False
    return False
def near(a, b, tol=1e-12): return len(a) == len(b) and all(abs(x - y) <= tol for x, y in zip(a, b))
def dn(m): return [NULL if p is NULL else p.data for p in m.attrs["dimnames"].data]
def fit(x, value, r):                      # x v = value v and |v| = 1, for each column
    x = cols(x); n = len(x); v = cols(r.data[1])
    return all(abs(sum(x[k][i] * c[k] for k in range(n)) - e * c[i]) < 1e-12 * (1 + abs(e))
               for e, c in zip(r.data[0].data, v) for i in range(n)) and \
        all(abs(sum(abs(e) ** 2 for e in c) - 1) < 1e-14 for c in v)

# ---- examples of the pages
h8 = mat([1 / (i + j + 1) for j in range(8) for i in range(8)], 8)
ok("solve page: h8", near(flat(mm(cols(solve(h8)), cols(h8))), [float(i == j) for j in range(8) for i in range(8)], 5e-4))
ok("solve page: complex (X1, q1.cplx)", near(solve(mat([1 + 1j, 2, 3, 4 - 1j], 2, t="complex")).data, [-.7 - 1.1j, .2 + .6j, .3 + .9j, .2 - .4j]))
ma = [[1, 1, 1], [1, 2, 3], [1, 3, 7]]
ok("chol2inv page (QR part in place of chol)", near(flat(mm(cols(c2i(mat(flat(chol([[3, 6, 11], [6, 14, 28], [11, 28, 59]])), 3))), [[3, 6, 11], [6, 14, 28], [11, 28, 59]])), [1, 0, 0, 0, 1, 0, 0, 0, 1], 1e-9))
r = call("determinant", mat([1, 2, 3, 4], 2, t="integer"))
ok("det page", near(r.data[0].data, [math.log(2)]) and r.data[1].data == [-1] and near(det(mat([1, 2, 3, 4], 2)).data, [-2]))
ok("det page 3x3", near(det(mat([1, 1, 1, 1, 2, 3, 2, 0, 1], 3)).data, [3]))
d = diag(num(10), num(3), num(4)); ok("diag page 10,3,4", d.data == [10, 0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0] and d.attrs["dim"].data == [3, 4])
m = call("diag<-", mat([0.0] * 9, 3), vec([1, 2, 3], "integer")); ok("diag page <-", m.data == diag(vec([1, 2, 3], "integer")).data and m.type == "double")
ok("diag page complex", diag(vec([1j, 2j], "complex")).data == [1j, 0, 0, 2j])
ok("diag page logical", diag(T, num(3)).type == "logical")
d = diag(vec([2, 1], "integer"), num(4)); ok("diag page D2", d.data[::5] == [2, 1, 2, 1] and d.type == "integer")
XY = ["X", "Y"]; d = diag(mat([2.5, 1, 1, 3], 2, dn=(XY, XY))); ok("diag page names", d.attrs["names"].data == XY)
d = diag(mat(range(10), 5, dn=(XY + [""] * 3, XY))); ok("diag page rownames(M)", d.attrs["names"].data == XY)
ok("diag page names=FALSE", diag(mat([2.5, 1, 1, 3], 2, dn=(XY, XY)), names=F).attrs is None)
q = math.sqrt(.5); E1 = mat([1, -1, -1, 1], 2)
for k in ({}, {"symmetric": F}):
    r = eig(E1, **k); ok("eigen page 1 %s" % k, near(r.data[0].data, [2, 0]) and fit(E1, 0, r))
ok("eigen page only.values", near(eig(mat([1, 1, 1, -1], 2), only__values=T).data[0].data, [2 ** .5, -2 ** .5]))
E4 = mat([-1, -1, 2, 1], 2); r = eig(E4); ok("eigen page complex", near(r.data[0].data, [1j, -1j]) and fit(E4, 0, r))
r = eig(mat([0, 1j, -1j, 0], 2, t="complex")); ok("eigen page Hermite (Z3, q2.herm)", r.data[0].data == [1, -1] and near(r.data[1].data, [-q, -q * 1j, -q, q * 1j]))

# ---- choices
TOL = 1 / ((1 + .3) * 1.3 / (.09 * (1 + 2 ** -49) - .3 * .3))      # about its rcond
ab = ["a", "b"]; N2 = mat([2, 1, 1, 3], 2, dn=(["r", "s"], ab))
ok("names of the inverse", dn(solve(N2)) == [ab, ["r", "s"]])
ok("names with a matrix b", dn(solve(N2, mat([1, 2], 2, dn=(None, ["y"])))) == [ab, ["y"]])
nam = lambda r: None if not r.attrs or "names" not in r.attrs else r.attrs["names"].data
ok("S14c names of a vector result", nam(solve(N2, vec([1, 2]))) == ab and nam(solve(P2, vec([1, 2]))) is None and nam(solve(mat([2, 1, 1, 3], 2, dn=(ab, None)), vec([1, 2]))) is None)
ok("singular", ends(RError, solve, mat([1, 2, 2, 4], 2)) and ends(RError, solve, mat(range(1, 10), 3)) and ends(RError, solve, mat([0], 1)))
ok("LINPACK", ends(RError, solve, P2, LINPACK=T) and ends(RError, solve, P2, LINPACK=F) and ends(RError, c2i, P2, LINPACK=F))
ok("S22 close to tol, both sides decided", 
   solve(mat([1, .3, .3, .09 * (1 + 2 ** -49)], 2), tol=num(TOL / 10)).data and ends(RError, solve, mat([1, .3, .3, .09 * (1 + 2 ** -49)], 2), tol=num(TOL * 10)))
ok("C2a chol2inv size cut", all(c2i(P2, size=v).data == [.25] for v in (num(1.5), num("1.9", "character"), num("0x1", "character"), num(" 1 ", "character"))) and all(ends(RError, c2i, P2, size=v) for v in (num(.9), num("1e-1", "character"), num("x", "character"))))
ok("C6a chol2inv of a vector", near(c2i(num(5)).data, [.04]) and c2i(vec([2, 3])).data == [.25] and ends(RError, c2i, vec([1, 2, 3], "integer")))
ok("determinant: size 0, overflow, singular", call("determinant", mat([], 0, 0)).data[0].data == [0] and
   near(call("determinant", dg([1e200] * 3)).data[0].data, [600 * math.log(10)], 1e-9))
r = call("determinant", dg([-1, 0])); ok("D4n, D3a determinant 0", r.data[0].data == [-math.inf] and r.data[1].data == [1] and r.attrs["class"].data == ["det"] and r.data[0].attrs["logarithm"].data == [True] and
   call("determinant", mat([1, 2, 2, 4], 2), F).data[0].data == [0] and call("determinant", mat([0.0] * 40000, 200)).data[0].data == [-math.inf])
ok("D4o a zero by rounding", call("determinant", mat([3, 1, 1, 1 / 3], 2)).data[0].data == [-math.inf] and det(mat([3, 1, 1, 1 / 3], 2)).data == [0])
ok("determinant logarithm=FALSE", call("determinant", mat([1, 2, 3, 4], 2), F).data[0].data == [2])
ok("det without overflow on the way", near([det(dg([1e200, 1e200, 1e-200, 1e-200])).data[0]], [1], 1e-12))
x = det(mat([1.5e308, -1.5e308, 0, 0, 1.5e308, 1.5e308, 0, 0, 0, 0, 1e-308, 0, 0, 0, 0, 1e-308], 4)).data[0]; ok("det, u22 = 3e308", near([x], [4.5], 1e-12))
ss = s.Session(); d = call("diag", vec([1, 2, 3]), num(2), sess=ss); ok("G4a diag truncates without a warning", d.data == [1, 0, 0, 2] and not ss.warnings)
ss = s.Session(); call("diag", vec([1, 2]), num(3), sess=ss); ok("G4a diag recycles without a warning", not ss.warnings)
ss = s.Session(); d = call("diag", vec([1, 2]), ncol=num(3), sess=ss); ok("diag ncol alone", d.data == [1, 0, 0, 2, 0, 0] and not ss.warnings)
ok("G3a one number", diag(num(3), ncol=num(2)).data == [3, 0] and diag(num(3), names=F).data == [3] and diag(num(2.7)).data == [1, 0, 0, 1])
ok("G5a, G10", diag(vec([1, 2]), num(0)).data == [] and diag(vec([1, 2]), num(2), num(0)).attrs["dim"].data == [2, 0] and ends(RError, diag, ncol=num(3)) and ends(RError, diag, num(5), nrow=NULL) and diag(num(5), ncol=vec([2, 3])).data == [5, 0])
m = call("diag<-", mat([1, 2, 3, 4], 2, t="integer", dn=(ab, ab)), num(.5)); ok("diag<- higher type, names kept", m.data == [.5, 2, 3, .5] and m.type == "double" and dn(m) == [ab, ab])
ok("diag<- wrong length", ends(RError, call, "diag<-", mat([1, 2, 3, 4], 2), vec([1, 2, 3])) and ends(RError, call, "diag<-", vec([1, 2]), num(1)))
sy = eig(mat([1, 2, 2, -3], 2), symmetric=T); ok("E5b names don't count", all((lambda r: r.data[0].data == sy.data[0].data and r.data[1].data == sy.data[1].data)(eig(mat([1, 2, 2, -3], 2, dn=q))) for q in ((None, ab), (ab, None), (ab, ["c", "d"]), (ab, ab))) and sy.data[0].data[0] > 0)
# round 2, findings 1 to 3 (orders: LAPACK as SciPy carries it, see fuzz_ties.py)
v2 = lambda *m, **k: eig(mat(m, 2), **k).data[0].data
ok("finding 1: a product overflows", v2(1e308, 1e300, 2e299, -1e308) == [1e308, -1e308])
ok("finding 2: very small, r and -r", near(v2(0, 4e-20, 1e-20, 0, symmetric=F), [2e-20, -2e-20], 1e-33))
ok("E12c minus zero", near(v2(-0.0, 4, 1, 0), [-2, 2]) and near(v2(0, 4, 1, 0), [2, -2]) and near(v2(0, 4, 1, -0.0), [2, -2]) and near(v2(-0.0, 4, 1, -0.0), [2, -2]))
ok("E14a saddle with a diagonal", v2(1, 3, 1, -1) == [2, -2] and v2(3, 8, 2, -3) == [5, -5])
ok("E19, E21e a spiral", near(v2(1, 1, -1, 2, only__values=T), [1.5 + .75 ** .5 * 1j, 1.5 - .75 ** .5 * 1j]) and near(eig(mat([1, 2, -2, 3], 2)).data[1].data, [-q, q / 2 + .375 ** .5 * 1j, -q, q / 2 - .375 ** .5 * 1j]) and near(eig(mat([1, 1, -1, 2], 2)).data[1].data[:2], [q / 2 - .375 ** .5 * 1j, -q]) and
   v2(2, 1e-17, 1e-17, 2 + 4e-16, symmetric=T, only__values=T))
# findings 4: the zero strip, zero pivots, order of the pivots
Z = mat([.1, .1, -.5, .2, -.6, .8, .1, -.7, 1.3], 3)
ok("S6a exactly singular at any tol", all(ends(RError, solve, mat(range(1, n * n + 1), n), tol=num(t)) for n in (3, 4, 5) for t in (0, 1e-300, 2.0 ** -52)))
N = mat([1, 1 / 3, 1 / 3, 1 / 9], 2); zero = 0.0 in linear._Factors(cols(N)).pivots
ok("S6g a zero pivot by rounding", zero and not linear._exactly_singular(cols(N)) and ends(NotSupported, solve, N, tol=num(0)) and ends(NotSupported, solve, N, tol=num(1e-60)) and "condition number" in msg(solve, N))
# round 3
q3 = mat([3, -1, 0, -2, 1, -3, 2, 1, 1], 3); pass
b6 = [42486082.90001843, 21243041.450009216, 10621520.725004608]
def six(b, c, a): return mat([x for col in zip([b+1, -c, c, -c, b, -b], [c, -a+1, a, -a, c, -c], [-b, c, -c+1, c, -b, b], [-b, c, -c, c+1, -b, b], [-b, c, -c, c, -b+1, b], [c, -a, a, -a, c, -c+1]) for x in col], 6)
rc6 = 1 / 6.33333349 / max(sum(map(abs, c)) for c in cols(six(*b6))); ok("S9d the reader's matrix of order 6", ends(RError, solve, six(*b6), tol=num(rc6 * 1.1)) and solve(six(*b6), tol=num(rc6 * .9)).data)
ok("S6d the reader's singular matrix, tol = 0", ends(RError, solve, mat([3, -2, 2, -1, -2, 1, 1, 2, -1], 3), tol=num(0)))
def singular(n, r): X = [[r.randint(-4, 5) for _ in range(n)] for _ in range(n - 1)]; k = [r.randint(-1, 2) for _ in range(n - 1)]; X.append([sum(e * c[i] for e, c in zip(k, X)) for i in range(n)]); r.shuffle(X); return X
r6 = random.Random(6); ok("S6d 2,000 singular matrices, every tol", all(ends(RError, solve, mat(flat(singular(n, r6)), n), tol=num(t)) for n in (2, 3, 4, 7) for _ in range(125) for t in (0, -1, 2.0 ** -52, 1e-30)))
ok("S6d order 200", all(ends(RError, solve, mat(d, 200), tol=num(t)) for d in ([0.0] * 40000, [1.0] * 40000, [float(i == j and i != 7) for i in range(200) for j in range(200)], flat(singular(200, r6))) for t in (0, 2.0 ** -52)))
ok("S6d primes", all(all(p % k for k in range(2, 4097)) for p in linear.PRIMES) and not linear._exactly_singular(cols(P2)) and not linear._exactly_singular([[r6.gauss(0, 1) for _ in range(70)] for _ in range(70)]))
ok("S6e, S14d texts", msg(solve, mat([1, 2, 2, 4], 2)) == "Lapack routine dgesv: system is exactly singular: U[2,2] = 0" and msg(solve, mat(range(6), 2)) == "'a' (2 x 3) must be square" and msg(solve, P2, vec([1, 2, 3])) == "'b' (3 x 1) must be compatible with 'a' (2 x 2)")
bad = dg([1, 1e-17]); ok("S7a tol", all(solve(bad, tol=t).data == [1, 0, 0, 1e17] for t in (num(None), num(math.nan), NULL, vec([]), vec([1e-20, 1]), F)) and all(ends(RError, solve, bad, tol=t) for t in (T, vec([1, 0]), num(math.inf))))
xn = mat([5, None, 9, None, None, None, 9, None, 20], 3); pass
na = lambda m, n: det(mat(m, n)).data == [None]
fr = lambda rn, *c: RList([vec(x) for x in c], {"names": s.chr_(ab), "class": s.chr_(["data.frame"]), "row.names": rn})
ok("S20 data frame", dn(solve(fr(vec([1, 2], "integer"), [2, 1], [1, 3]))) == [ab, NULL] and dn(solve(fr(s.chr_(["u", "v"]), [2, 1], [1, 3]))) == [ab, ["u", "v"]] and eig(fr(vec([1, 2], "integer"), [1, 2], [2, 1])).data[0].data == [3, -1])
ok("G9 classes", diag(RVector("integer", [2, 1], {"levels": s.chr_(ab), "class": s.chr_(["factor"])})).data == [2, 0, 0, 1])
h12 = mat([1 / (i + j + 1) for j in range(12) for i in range(12)], 12); ok("S10u hilbert(12): the error", ends(RError, solve, h12))
g = [[1.0] * 9, [1.0] * 5 + [0.0] * 4, [0.0] * 5 + [1.0] * 4]; ok("dummy trap: the error", ends(RError, solve, mat([sum(p * q for p, q in zip(u, v)) for u in g for v in g], 3)))
ok("own text for the number of rows", ends(RError, solve, P2, vec([1, 2, 3])))
ok("eigen: by modulus if not symmetric", eig(mat([1, 0, 1, -3], 2)).data[0].data == [-3, 1])
r = eig(mat([2, 0, 1, 2], 2)); ok("eigen [2 1; 0 2]", r.data[0].data == [2, 2] and near(r.data[1].data, [1, 0, -1, 2 ** -51], 1e-30))
r = eig(mat([3, 1, -1, 1], 2)); ok("E21 double value", near(r.data[0].data, [2, 2], 1e-7) and near(r.data[1].data, [q] * 4, 1e-7) and not isinstance(r.data[0].data[0], complex))
r = eig(mat([0, 1, -1, 0], 2)); ok("eigen quarter turn", near(r.data[0].data, [1j, -1j]) and near(r.data[1].data, [q, -q * 1j, q, q * 1j]))

# round 4 (values are those R 4.5.3 printed, see BASIS.md)
def value(f, *a, **k):
    ss = s.Session(); r = call(f, *a, sess=ss, **k); return r.data, ss.warnings
ints = lambda *d: vec(d, "integer"); chars = lambda *d: s.chr_(d); lst = lambda *d: RList(d); U3 = mat([2, 0, 1, 3], 2)
frame = lambda rows, **k: RList(list(k.values()), {"names": s.chr_(list(k)), "class": s.chr_(["data.frame"]), "row.names": rows})
f0 = frame(s.chr_(ab), a=vec([1, .5]), b=vec([.5, 1])); r = call("diag<-", f0, num(0))
ok("finding 1: diag<- of a data frame", s.is_df(r) and [c.data for c in r.data] == [[0, .5], [.5, 0]] and r.attrs["row.names"].data == ab and f0.data[0].data == [1, .5])
r = call("diag<-", frame(ints(1, 2, 3), a=ints(1, 2, 3), b=vec([4, 5, 6]), c=chars("x", "y", "z"), d=ints(1, 1, 1)), s.lgl([None])); ok("G8b types and spare columns", [(c.type, c.data) for c in r.data] == [("integer", [None, 2, 3]), ("double", [4, None, 6]), ("character", ["x", "y", None]), ("integer", [1, 1, 1])])
ok("G8b length", ends(RError, call, "diag<-", f0, vec([1, 2, 3])) and ends(RError, call, "diag<-", f0, NULL))
r = call("diag<-", P2, chars("z")); ok("G8d text", r.data == ["z", "1", "1", "z"] and call("diag<-", mat(["a", "b", "c", "d"], 2, t="character"), num(1)).data == ["1", "b", "c", "1"])
r = call("diag<-", P2, lst(num(1), chars("a"))); ok("G8e a list loses the extents", isinstance(r, RList) and r.attrs is None and [e.data[0] for e in r.data] == [1, 1, 1, "a"])
r = call("diag<-", mat([], 0, 0), num(1j, "complex")); ok("G8c no diagonal", r.type == "double" and call("diag<-", mat([], 0, 0), NULL).data == [])
r = call("diag<-", RVector("integer", [1, 2, 3, 4], {"dim": ints(2, 2), "class": s.chr_(["table"])}), num(0, "integer")); ok("G8g class kept", r.data == [0, 2, 3, 0] and r.attrs["class"].data == ["table"])
ok("finding 2: chol2inv of a vector", [c2i(v).data for v in (vec([2, 3]), vec([]), num(5), vec([3, 0]), vec([2, None]), num(None))] == [[.25], [math.inf], [.2 ** 2], [(1 / 3) ** 2], [.25], [None]] and c2i(vec([4, 5]), size=num(1)).data == [.0625] and
   all(ends(RError, c2i, v) for v in (num(5, "integer"), T, ints(2, 3), chars("a"), lst(num(2)), num(0), vec([0, 3]))) and ends(RError, c2i, vec([4, 5]), size=num(2)) and math.isnan(c2i(num(math.nan)).data[0]) and c2i(num(math.inf)).data == [0])
ok("C6c, C6d a matrix read as numbers", near(c2i(mat(["2", "0", "1", "3"], 2, t="character")).data, c2i(U3).data) and near(c2i(RList([num(2), num(0), num(1), num(3)], {"dim": ints(2, 2)})).data, c2i(U3).data) and c2i(mat([5], 1, t="integer")).data == [.2 ** 2])
ok("finding 3: several values", c2i(U3, size=vec([1, 2])).data == [.25] and len(c2i(U3, size=ints(2, 1)).data) == 4 and c2i(U3, size=vec([1, None])).data == [.25] and all(ends(RError, c2i, U3, size=v) for v in (vec([0, 1]), vec([None, 1]), vec([3, 1]), lst(num(1)), vec([]), NULL)))
ok("D7a logarithm", near(call("determinant", P2, s.lgl([False, True])).data[0].data, [5]) and near(call("determinant", P2, s.lgl([True, None])).data[0].data, [math.log(5)]) and all(ends(RError, call, "determinant", P2, v) for v in (s.lgl([None, True]), s.lgl([]), NULL, lst(T), chars("a"))))
texts = [("symmetric", s.lgl([True, False]), "the condition has length > 1"), ("symmetric", s.lgl([]), "argument is of length zero"), ("symmetric", s.lgl([None]), "missing value where TRUE/FALSE needed"), ("symmetric", chars("a"), "argument is not interpretable as logical"), ("only.values", s.lgl([None, True]), "invalid 'only.values' argument"), ("only.values", s.lgl([False, True]), "the condition has length > 1")]
ok("E3a, E3b flags of eigen", all(msg(eig, S2, (k, v)) == w for k, v, w in texts) and msg(diag, S2, names=s.lgl([True, False])) == "the condition has length > 1")
fc = RVector("integer", [2, 1], {"levels": s.chr_(ab), "class": s.chr_(["factor"])})
ok("finding 4: b as factor, text, list", near(solve(P2, fc).data, [1, 0]) and near(solve(P2, chars("1", "2")).data, [.2, .6]) and near(solve(P2, lst(num(1), chars("2"))).data, [.2, .6]) and value("solve", P2, chars("1", "x")) == ([None, None], ["NAs introduced by coercion"]) and ends(RError, solve, P2, lst(num(1), vec([1, 2]))) and near(solve(mat([5], 1), frame(ints(1), a=num(3))).data, [.6]) and ends(RError, solve, P2, frame(ints(1, 2), y=vec([1, 2]))))
ok("G11 diag of a data frame, a list, text", len(diag(frame(ints(1), a=num(3))).data) == 9 and diag(lst(num(1), num(2))).data == [1, 0, 0, 2] and len(diag(chars("3")).data) == 9 and value("diag", chars("1", "b")) == ([1, 0, 0, None], ["NAs introduced by coercion"]) and value("diag", num(2 + 1j, "complex")) == ([1, 0, 0, 1], ["imaginary parts discarded in coercion"]))
LM = RList([num(2), num(1), num(1), chars("3")], {"dim": ints(2, 2)}); ok("D9 det of a list or text", det(LM).data == [5] and det(mat(["2", "1", "1", "3"], 2, t="character")).data == [5] and call("determinant", LM).data[1].data == [1] and diag(LM).data[1].data == ["3"] and ends(RError, det, RVector("double", [1.0] * 4, {"dim": ints(2, 2), "class": s.chr_(["table"])})) and ends(RError, eig, LM) and ends(RError, solve, LM))
ok("T1 text read as a number", [linear._read_number(e) for e in ("1", " 2 ", ".5", "1.", "1e3", "0x1F", "0x1.8", "-0x10", "", None, "NA", "1L", "1d3", "1,5", "x", "1e400", "-inf", "00012", "\u0663", "1_000")] ==
   [(1, False), (2, False), (.5, False), (1, False), (1000, False), (31, False), (1.5, False), (-16, False), (None, False), (None, False), (None, True), (None, True), (None, True), (None, True), (None, True), (math.inf, False), (-math.inf, False), (12, False), (None, True), (None, True)])
ok("S14g texts", msg(solve, mat([], 0, 2)) == "'a' (0 x 2) must be square" and msg(solve, mat([], 0, 0)) == "'a' is 0-diml" and msg(solve, P2, mat([], 0, 0)) == "no right-hand side in 'b'")
m = mat([None, -2.7, -2.9, -2.2], 2); pass
low = mat([0, -3, 0, None, -2, 7, 7, 1, 2, -2, None, None, 5, 9, 5, -4], 4); pass

# round 5 (values are those R 4.5.3 printed, see BASIS.md)
for e, w in ((1e-151, 1.0000000000000001e+302), (1e-152, 9.9999999999999982e+303), (7.4583407312002080e-155, 1.7976931348623151e+308), (-1e-152, 9.9999999999999982e+303), (7.4583407312002070e-155, math.inf), (1e-160, math.inf), (1e161, 9.8813129168249309e-323), (1e162, 0)):
    ok("finding 1: chol2inv(%r)" % e, all(c2i(*z).data == [w] for z in ((num(e),), (mat([e], 1),), (dg([e, 1]), num(1)))) and c2i(dg([e, 1])).data[0] == w)
r5 = random.Random(5); bad = 0
for _ in range(1500 if FEW else 20000):
    e = r5.uniform(1, 10) * 10.0 ** r5.randint(-320, 307); t = (1 / Fr(e)) ** 2; g = c2i(num(e)).data[0]
    if t >= Fr(2) ** 1024: bad += not (g == math.inf or t < Fr(2) ** 1024 * (1 + Fr(1, 2 ** 50)))
    else: bad += g == math.inf and t < Fr(2) ** 1024 * (1 - Fr(1, 2 ** 50)) or g != math.inf and abs(Fr(g) - t) > max(t * Fr(4, 2 ** 53), Fr(2, 2 ** 1074))
ok("finding 1: 20,000 numbers over the whole range against exact fractions", bad == 0)
named = lambda v, *n: RVector(v.type, v.data, {"names": s.chr_(n)}); ext = lambda *n, **k: RVector("double", [2.0], dict({"dim": ints(1), "dimnames": RList([s.chr_(n)])}, **k))
for i, x in enumerate((named(num(2), "a"), named(ints(2), "a"), ext("a"), ext("a", **{"class": s.chr_(["table"])}))):
    r = solve(x); ok("finding 2: one number with a name %d" % i, r.data == [.5] and r.attrs["dim"].data == [1, 1] and dn(r) == [NULL, ["a"]] and not solve(x, num(3)).attrs and "dimnames" not in solve(x, mat([3], 1)).attrs)
pass; pass
ok("S20b three extents: no names", "dimnames" not in solve(RVector("double", [2.0], {"dim": ints(1, 1, 1), "dimnames": lst(chars("a"), chars("b"), chars("c"))})).attrs)
ok("S20b a 1 x 1 matrix follows S13", dn(solve(RVector("double", [2.0], {"dim": ints(1, 1), "dimnames": lst(chars("a"), chars("b"))}))) == [["b"], ["a"]] and dn(solve(RVector("double", [2.0], {"dim": ints(1, 1), "dimnames": lst(NULL, chars("b"))}))) == [["b"], NULL])
SIZE, MATRIX = "'size' argument must be a positive integer", "'a' must be a numeric matrix"
none = frame(ints(1, 2, 3)); ok("S20c, E25", msg(solve, frame(ints())) == "'a' is 0-diml" and msg(solve, none) == "'a' (3 x 0) must be square" and msg(eig, frame(ints())) == "0 x 0 matrix" and msg(eig, none) == "non-square matrix in 'eigen'" and msg(eig, NULL) == msg(solve, NULL))
ok("C1b a complex vector", msg(c2i, num(1j, "complex")) == MATRIX and value("chol2inv", mat([2 + 1j, 0, 1, 3 - 2j], 2, t="complex"))[1] == ["imaginary parts discarded in coercion"])
ok("S14f", msg(solve, NULL) == "'data' must be of a vector type, was 'NULL'")
two = lst(num(1), vec([1, 2]))
def dt(x, log=T): r = call("determinant", x, log); return r.data[0].data[0], r.data[1].data[0]
ok("D4n a zero row or column", dt(mat([1, 5, 0, 0], 2)) == (-math.inf, 1) and dt(mat([1, 5, 0, 0], 2), F) == (0, 1) and dt(mat([.1, 0, .3, .2, 0, .7, .3, 0, -.1], 3)) == (-math.inf, 1) and dt(mat([0, 0, 1, 2], 2)) == (-math.inf, 1))
ok("D4n the other side", dt(mat([1, 5, 2, 3], 2))[0] == math.log(7) and dt(mat(range(1, 26), 5))[0] == -math.inf)
wide = [[random.Random(i * 200 + j).gauss(0, 1) if i != 7 else 0.0 for i in range(150)] for j in range(150)]
ok("D4n order 150, a zero row", dt(mat([e for c in wide for e in c], 150)) == (-math.inf, 1))
fc2 = lambda codes, *lv: RVector("integer", codes, {"levels": s.chr_(lv), "class": s.chr_(["factor"])}); IFL = "invalid factor level, NA generated"
def put(x, v): r, w = value("diag<-", x, v); return [c.data for c in r], w
ff = frame(ints(1, 2), u=fc2([1, 2], "a", "b"), v=ints(1, 2))
ok("G8h factor on the diagonal", put(ff, chars("b")) == ([[2, 2], ["1", "b"]], []) and put(ff, num(0))[0][0] == [None, 2] and put(ff, num(0))[1] == [IFL] and put(ff, num(None))[1] == [] and put(ff, fc2([1], "b"))[0] == [[2, 2], [1, 1]] and s.is_factor(call("diag<-", ff, chars("a")).data[0]) and ff.data[0].data == [1, 2])
ok("G8h refused", ends(NotSupported, call, "diag<-", ff, lst(num(1))) and ends(NotSupported, call, "diag<-", frame(ints(1), u=fc2([1], "NA")), num(None)) and ends(NotSupported, call, "diag<-", frame(ints(1), u=RVector("integer", [1], {"class": s.chr_(["factor"])})), num(1)))
dd = frame(ints(1, 2), u=RVector("double", [5, 6], {"class": s.chr_(["Date"])}), v=ints(1, 2)); r = call("diag<-", dd, ints(1))
ok("G8i date on the diagonal", r.data[0].data == [1, 6] and r.data[0].attrs["class"].data == ["Date"] and "do not know how" in msg(call, "diag<-", dd, T))
put1 = lambda f, *t: [c.data[k] for k, c in zip((0, 1), call("diag<-", f, chars(*t)).data)]
NAD = "character string is not in a standard unambiguous format"
ok("G8k text on a date", put1(dd, "2024-01-05")[0] == 19727 and put1(dd, "1969/12/31")[0] == -1 and put1(dd, "2024-1-5")[0] == 19727 and call("diag<-", dd, chars(None)).data[0].data == [None, 6] and all(msg(call, "diag<-", dd, chars(t)) == NAD for t in ("abc", "2024-02-30", "2024-13-01", "NA", "2024-01-32", "2024-00-10")) and all(ends(NotSupported, call, "diag<-", dd, chars(t)) for t in ("", "24-01-05", "2024-01-05 10:00", " 2024-01-05", "2024-01/05", "0000-01-01")))
clocks = lambda z: frame(ints(1, 2), u=RVector("double", [5, 6], {"class": s.chr_(["POSIXct", "POSIXt"]), **({"tzone": s.chr_([z])} if z else {})}), v=ints(1, 2))
ok("G8k text on a date-time", put1(clocks("UTC"), "2024-01-05")[0] == 1704412800 and ends(NotSupported, call, "diag<-", clocks("Europe/Paris"), chars("2024-01-05")) and ends(NotSupported, call, "diag<-", clocks(None), chars("2024-01-05")))
own = lambda c: frame(ints(1, 2), u=RVector("double", [5, 6], {"class": s.chr_([c])}), v=ints(1, 2)); r = call("diag<-", own("AsIs"), chars("z"))
ok("G8j AsIs, difftime, other classes", r.data[0].type == "character" and r.data[0].data == ["z", "6"] and r.data[0].attrs["class"].data == ["AsIs"] and call("diag<-", own("difftime"), num(1)).data[0].data == [1, 6] and ends(NotSupported, call, "diag<-", own("foo"), num(1)))

ZERO = "system is computationally singular: reciprocal condition number = 0"
ok("S7b order 1: the limit is 2^-1022", msg(solve, num(1e-308)) == ZERO and msg(solve, num(2.2250738585072009e-308), tol=num(1e-20)) == ZERO and solve(num(2.2250738585072014e-308)).data == [2.0 ** 1022] and solve(num(-2.3e-308)).data[0] < -4e307 and solve(num(1e-308), tol=num(0)).data == [1e308])
ok("S7b larger: error, refusal, value", msg(solve, dg([1e-308, 2e-308])) == ZERO and msg(solve, dg([1.0, 1e-308]), tol=num(5e-324)) == ZERO and msg(solve, dg([4e-308] * 2)) == ZERO and ends(NotSupported, solve, mat([-6.675221575521604e-308, 4.450147717014403e-308, 8.900295434028806e-308, 0], 2)) and near([e / 1e307 for e in solve(dg([1e-307] * 2)).data], [1, 0, 0, 1]))
ok("C9b", c2i(dg([1e-160, 1])).data == [math.inf, 0, 0, 1] and ends(NotSupported, c2i, mat([1.859016357779921e-307, 7, 7, 4.450147717014403e-308, 8.900295434028806e-308, 7, 2.6700886302086417e-307, 5.340177260417283e-307, -1.4224261932161105e-307], 3)) and c2i(dg([1e-150, 1])).data[1:] == [0, 0, 1])
p2 = lambda *k: solve(dg([2.0 ** e for e in k]))
ok("S7j powers of two on the limit itself", p2(-1021, -1021).data[0] == 2.0 ** 1021 and p2(-1022, -1021).data[0] == 2.0 ** 1022 and msg(solve, dg([2.0 ** -1021, 2.0 ** -1022])) == ZERO and ends(NotSupported, solve, dg([3 * 2.0 ** -1022, 2.0 ** -1021])))
up3 = mat([1e-110, 0, 0, 1e200, 1e200, 0, 1.0, 0, 1], 3)
ok("S7k infinite results", solve(dg([1e-200, 1]), vec([1e200, 1]), tol=num(0)).data == [math.inf, 1] and ends(NotSupported, solve, mat([1, 0, 0, 1e-200], 2), vec([1, 1e200]), tol=num(0)) and near(solve(dg([1e-200, 1]), vec([1e-200, 1]), tol=num(0)).data, [1, 1]))
ok("S7c tol 0", ends(NotSupported, solve, dg([1e-308] * 2), tol=num(0)) and solve(dg([4e-308] * 2), tol=num(0)).data[0] == 2.5e307)
ok("S7b an exactly singular matrix stays the error", ends(RError, solve, mat([1e-308, 1e-308, 1e-308, 1e-308], 2)))
# round 6: the reader's six matrices near 2^-1022, where R solves three (g) and has the error for three (v); then S7h, S9e, S9f
g1 = [-1.804808551449749e-308, 3.918417918898687e-309, -4.2291057515196953e-308, -6.303407121234104e-308, -3.397097448457598e-308, -7.909767643738311e-308, 1.391156818702521e-307, -2.3361804873329124e-308, 1.4373514613770146e-307]
g2 = [8.091177667298914e-308, 6.472942133839131e-308, 6.472942133839131e-308, -8.091177667298914e-308, -8.091177667298914e-308, 0, 0, 1.618235533459783e-308, 1.618235533459783e-308]
v1, v2, v3 = [-6.675221575521604e-308, 4.450147717014403e-308, 8.900295434028806e-308, 0], [3.8144123288694884e-308, -1.2714707762898293e-308, -2.5429415525796586e-308, -5.085883105159317e-308], [4.450147717014403e-308, 1.3350443151043208e-307, 0, 1.7800590868057611e-307]
ok("S7f an element above the limit isn't enough for the error", all(ends(NotSupported, solve, mat(g, 3)) for g in (g1, g2)))
ok("S7f no answer on the limit", all(ends(NotSupported, solve, mat(v, 2)) for v in (v1, v2, v3)))
ok("S7f case 20 stays solved; the other order is the error (2 falls on the larger element)", near([e / 1e307 for e in solve(dg([3e-308, 7e-308])).data], [10 / 3, 0, 0, 10 / 7]) and msg(solve, dg([7e-308, 3e-308])) == ZERO)
L22 = 2.0 ** -1022
ok("S7h the sum overflows though no element does", msg(solve, dg([L22 * 2.5] * 9)) == ZERO and near([e * L22 for e in solve(dg([L22 * 4] * 9)).data[:1]], [.25]) and near([e * L22 for e in solve(dg([L22 * 2.5] * 4)).data[:1]], [.4]))

tiny2 = mat([1e-310, 0, 3, -2], 2); tiny3 = mat([0, 1e-310, 1, 0], 2); tiny4 = mat([4e-310, 1e-310, 1, 5], 2)
ok("D4j a small pivot on the diagonal, zeros below", near([dt(dg([1e-310, 1]))[0] - math.log(1e-310)], [0]) and near([dt(tiny2)[0] - math.log(2e-310)], [0], 1e-9) and dt(tiny2)[1] == -1 and det(tiny2).data == [-2e-310] and ends(NotSupported, dt, tiny3) and ends(NotSupported, det, tiny3) and ends(NotSupported, dt, tiny4))
ok("D4h pivots below the normal range", det(dg([1e-310, 1e-20])).data == [0] and dt(mat([1e-310], 1))[1] == 1)
z = dt(dg([-1e-200, 1e-200]), F); pass
PART = sys.argv[1] if len(sys.argv) > 1 else "all"           # "checks", "odd" or both
# ---- bounds against exact fractions
def exact_inverse(c):
    n = len(c); a = [[Fr(c[j][i]) for j in range(n)] + [Fr(int(i == k)) for k in range(n)] for i in range(n)]
    dt = Fr(1)
    for k in range(n):
        p = max(range(k, n), key=lambda i: abs(a[i][k]))
        if a[p][k] == 0: return Fr(0), None
        if p != k: a[k], a[p], dt = a[p], a[k], -dt
        dt *= a[k][k]; a[k] = [e / a[k][k] for e in a[k]]
        for i in range(n):
            if i != k and a[i][k]: f = a[i][k]; a[i] = [e - f * g for e, g in zip(a[i], a[k])]
    return dt, [r[n:] for r in a]
rnd = random.Random(5); U = 2.0 ** -53; worst = {"solve": 0, "det": 0, "chol2inv": 0, "eigen": 0, "eigen vector": 0}
for t in range((60 if FEW else 300) if PART != "odd" else 0):
    n = rnd.randint(1, 8); c = [[rnd.gauss(0, 1) * 10 ** rnd.uniform(-3, 3) for _ in range(n)] for _ in range(n)]
    dt, W = exact_inverse(c); f = linear._Factors(c); b = [rnd.gauss(0, 1) for _ in range(n)]
    lu = [[0.0] * n for _ in range(n)]     # rows of P'|L||U|
    for i in range(n):
        for j in range(n):
            lu[f.perm[i]][j] = sum(abs(l * u) for l, u in zip(f.low[i][:j + 1] + ([1.0] if i <= j else []), f.ut[j]))
    x = f.solve([b])[0]; true = [sum(w * Fr(e) for w, e in zip(r, b)) for r in W]
    mid = [sum(lu[i][j] * abs(x[j]) for j in range(n)) for i in range(n)]
    for i in range(n):
        bound = 9 * U * sum(abs(float(W[i][k])) * mid[k] for k in range(n)) * 1.01
        worst["solve"] = max(worst["solve"], abs(float(Fr(x[i]) - true[i])) / bound)
    dbound = float(abs(dt)) * (3 * U * sum(abs(float(W[j][i])) * lu[i][j] for i in range(n) for j in range(n)) + n * U) * 1.01
    if dt: worst["det"] = max(worst["det"], abs(float(Fr(det(mat(flat(c), n)).data[0]) - dt)) / dbound)
    up = [[c[j][i] if i < j else abs(c[j][j]) if i == j else 0.0 for i in range(n)] for j in range(n)]
    V = exact_inverse(up)[1]; X = cols(c2i(mat(flat(up), n))); aV = [[abs(float(e)) for e in r] for r in V]
    aU = [[abs(up[j][i]) for j in range(n)] for i in range(n)]
    P = lambda p, z: [[sum(a * b for a, b in zip(r, q)) for q in zip(*z)] for r in p]
    B = P(P(P(aV, aU), aV), [list(r) for r in zip(*aV)])
    for i in range(n):
        for j in range(n):
            e = abs(float(Fr(X[j][i]) - sum(V[i][k] * V[j][k] for k in range(n))))
            worst["chol2inv"] = max(worst["chol2inv"], e / ((n + 3) * U * (B[i][j] + B[j][i])))
    v = [rnd.gauss(0, 1) * 10 ** rnd.uniform(-6, 6) for _ in range(4)]
    try: r = eig(mat(v, 2), symmetric=F)
    except NotSupported: r = None
    if r and v[1] and v[2]:                # E23: A v - w v on the balanced matrix
        A = [[v[0], v[2]], [v[1], v[3]]]; g = linear._balanced(v[0], v[2], v[1], v[3])[2]
        B = [[Fr(A[i][j]) * Fr(g[j]) / Fr(g[i]) for j in (0, 1)] for i in (0, 1)]; size = math.sqrt(sum(float(e) ** 2 for q in B for e in q))
        for e, z in zip(r.data[0].data, cols(r.data[1])):
            e, z = complex(e), [complex(x) / h for x, h in zip(z, g)]; far = 0.0
            for i in (0, 1):
                re = sum(B[i][j] * Fr(z[j].real) for j in (0, 1)) - Fr(e.real) * Fr(z[i].real) + Fr(e.imag) * Fr(z[i].imag)
                im = sum(B[i][j] * Fr(z[j].imag) for j in (0, 1)) - Fr(e.real) * Fr(z[i].imag) - Fr(e.imag) * Fr(z[i].real)
                far += float(re) ** 2 + float(im) ** 2
            worst["eigen unsymmetric"] = max(worst.get("eigen unsymmetric", 0), math.sqrt(far) / math.sqrt(sum(abs(x) ** 2 for x in z)) / (16 * U * size))
    for sym in (T,):
        try: r = eig(mat(v, 2), symmetric=sym)
        except NotSupported: continue
        a, cc, bb, dd = map(Fr, v); bb = cc if sym is T else bb
        for e, z in zip(r.data[0].data, cols(r.data[1])):
            if isinstance(e, complex): continue
            f0 = Fr(e); g = f0 * f0 - (a + dd) * f0 + a * dd - bb * cc       # one Newton step: the error
            step = 2 * f0 - (a + dd)
            worst["eigen"] = max(worst["eigen"], abs(float(g / step)) / (math.ulp(e) / 2))
            lam = f0 - g / step; w = (bb, lam - a) if abs(lam - a) >= abs(lam - dd) else (lam - dd, cc)
            total = w[0] ** 2 + w[1] ** 2          # exact squares of the elements
            for p, q in zip(w, z):
                sq = p * p / total
                if sq: worst["eigen vector"] = max(worst["eigen vector"], abs(float((Fr(q) ** 2 / sq - 1) / 2)) * abs(q) / (3 * math.ulp(abs(q))))
print("largest error / bound:", {k: round(e, 3) for k, e in worst.items()})
for k, e in worst.items(): ok("bound " + k, e <= 1.01)

# ---- odd values for every argument
fac = RVector("integer", [1, 2], {"levels": s.chr_(ab), "class": s.chr_(["factor"])})
df = RList([vec([1, 2]), vec([3, 4])], {"names": s.chr_(ab), "class": s.chr_(["data.frame"]), "row.names": vec([1, 2], "integer")})
ODD = [NULL, vec([]), s.chr_([]), s.lgl([]), num(None, "logical"), num(None), num(None, "integer"), num(None, "character"), num(math.nan), num(math.inf), num(-math.inf),
       num(1e308), num(-1e308), num(5e-324), num(0), num(-0.0), num(1), num(2), num(2 ** 31), num(1e18), num(10 ** 400, "integer"), num(1 + 1j, "complex"), num(complex(math.nan, 1), "complex"), num(None, "complex"),
       s.chr_(["x"]), s.chr_(["1"]), s.chr_([""]), s.chr_(["\u00b2"]), s.chr_(["9" * 30]), T, F, s.lgl([True, None]), fac, RList([]), RList([num(1), NULL]), df, s.RFunction(), s.REnvironment(),
       vec([1, 2]), vec([1, 2, 3, 4], "integer"), S2, P2, N2, mat([], 0, 0), mat([], 0, 3), mat([], 3, 0), mat([1, 2, 3, 4, 5, 6], 2), mat([1, 2, 3, 4, 5, 6], 3),
       mat([None, 1, 2, 3], 2), mat([math.inf, 1, 2, 3], 2), mat([1e308, 1e308, -1e308, 1e308], 2), mat([5e-324, 0, 0, 5e-324], 2), mat([5e-324, 5e-324, 1e308, 1e308], 2), mat([1e308, 5e-324, 5e-324, 1e-308], 2),
       mat([0, 0, 0, 0], 2), mat(["a", "b", "c", "d"], 2, t="character"), mat([1j, 0, 0, 1j], 2, t="complex"), mat([True, False, None, True], 2, t="logical"),
       RVector("double", [1.0] * 8, {"dim": vec([2, 2, 2], "integer")}), RVector("double", [1.0, 2.0], {"dim": vec([2], "integer")}), RList([num(1)] * 4, {"dim": vec([2, 2], "integer")}),
       RVector("raw", [1, 2]), RVector("double", [1.0] * 4, {"dim": vec([2, 2], "integer"), "class": s.chr_(["qr"])}), RVector("double", [1.0] * 4, {"dim": vec([2, 2], "integer"), "class": s.chr_(["table", "x"])}),
       dg([1e-300, 1e300, 1]), mat([1, 2, 3, 4, 5, 6, 7, 8, 9], 3, t="integer")]
calls = crashes = 0
def odd(fn, given):
    global calls, crashes
    calls += 1
    try: call(fn, *given)
    except (RError, NotSupported) as e:
        if not isinstance(e.message, str): crashes += 1
    except Exception:
        crashes += 1
        if crashes < 6: print(fn, given); traceback.print_exc(limit=-3)
GOOD = {"x": S2, "a": P2, "b": vec([1, 2]), "value": num(1), "nrow": num(2), "ncol": num(2), "size": num(1)}
for fn, sig in s.FORMALS.items() if PART != "checks" else ():
    names = [f for f in sig.formals if f != "..."]
    for v in ODD: odd(fn, [(names[0], v)])
    for n1, n2 in itertools.combinations(names, 2):
        for v, w in itertools.islice(itertools.product(ODD, ODD), 0, None, 41 if FEW else 1):
            given = [(n1, v), (n2, w)]
            if names[0] not in (n1, n2): given.append((names[0], GOOD[names[0]] if fn != "diag" else vec([1, 2])))
            odd(fn, given)
special = [0.0, 1.0, -3.0, 1e-17, 5e-324, 1e-160, 1e160, -1.7e308]
for v in itertools.islice(itertools.product(special, repeat=4), 0, None, 29 if FEW else 1) if PART != "checks" else ():
    m = mat(v, 2)
    for fn, extra in (("eigen", [("symmetric", F)]), ("eigen", [("symmetric", T)]), ("eigen", []), ("solve", []), ("solve", [("tol", num(0))]), ("det", []), ("chol2inv", [])):
        odd(fn, [("x" if fn != "solve" else "a", m)] + extra)
r7 = random.Random(7); wild = lambda: r7.choice([0.0, -0.0, 1.0, -3.0, 1e-17, 5e-324, 1e-308, 1e-160, 1e160, 9e307, -1.7976931348623157e308, r7.gauss(0, 1), r7.gauss(0, 1) * 10.0 ** r7.randint(-300, 300)])
for _ in range((900 if FEW else 40000) if PART != "checks" else 0):
    n = r7.choice([2, 2, 2, 3]); m = mat([wild() for _ in range(n * n)], n)
    if n == 2: odd("eigen", [("x", m)] + r7.choice([[], [("symmetric", F)], [("symmetric", T)], [("only.values", T)]]))
    if r7.random() < .3: odd(r7.choice(["det", "determinant", "chol2inv", "diag"]), [("x", m)]); odd("solve", [("a", m), ("b", vec([wild() for _ in range(n)]))])
ok("no Python exception", crashes == 0)
print("%d calls with odd values, %d Python exceptions" % (calls, crashes))

# ---- round 11: each answer is R's, from the program of asked/ named in the text
def cx(d, n, k=None): return mat([complex(e) for e in d], n, k, t="complex")
inf = math.inf; nan = math.nan
def shape(r): return ["N" if e is None else "n" if e != e else round(e, 6) for e in r.data]
ok("X1, X2 complex (q1.cplx)", near(solve(cx([1 + 1j, 2, 3, 4 - 1j], 2), vec([1, 2])).data, [-.1 + .7j, .6 - .2j]) and near(solve(P2, vec([1j, 2], "complex")).data, [-.4 + .6j, .8 - .2j]) and msg(solve, cx([1, 1, 1, 1], 2)).endswith("U[2,2] = 0"))
ok("X3 complex condition (q1.cplx, q2.rcomplex)", msg(solve, cx([1 + 1j, 0, 0, 1e-18], 2)).endswith("= 7.07107e-19") and msg(solve, cx([1, 2, 3, 4], 2), vec([1, 2]), tol=num(.9)).endswith("= 0.047619"))
zz = [5 + 0j, -4, -1, -2 - 2j]; kk = mat([8, -5], 2, 1, dn=(None, ["k"]))
ok("X6 complex names (q6.cnames, q7.cbreal)", "dimnames" not in solve(mat(zz, 2, t="complex", dn=(["r", "s"], None))).attrs and "dimnames" not in solve(mat(zz, 2, t="complex"), kk).attrs and dn(solve(mat(zz, 2, t="complex", dn=(None, ab)), kk)) == [ab, ["k"]] and nam(solve(mat(zz, 2, t="complex", dn=(None, ab)), vec([1, 2]))) == ab)
def qrx(d, n, p, r, aux, piv=None, **at): return RList([mat(d, n), s.int_([r]), vec(aux), s.int_(piv or range(1, p + 1))], dict({"names": s.chr_(["qr", "rank", "qraux", "pivot"]), "class": s.chr_(["qr"])}, **at))
Q1 = qrx([-4.58257569495583983, .21821789023599239, .87287156094396956, -1.09108945117996203, -2.96808419852331840, -.42811507803250748, -8.72871560943969804, -.49735464948228625, -1.24986485755947507], 3, 3, 3, [1.4364357804719847, 1.9037242278268411, 1.2498648575594604])
ok("Q1 qr object (q2.qrform)", near(solve(Q1, vec([1, 2, 3])).data, [1.88235294117646856, .47058823529411764, -.64705882352941069]))
Q2 = qrx([-8.8317609, .1445947, .5060816, -1.2455047, -2.9066678, -.2035852, -4.5291081, .2205363, .6622260], 3, 3, 3, [1.566139, 1.920405, 0], [3, 2, 1], useLAPACK=T)
ok("Q2 qr object of LAPACK (q2.qrform)", near(solve(Q2, vec([1, 2, 3])).data, [1.8823529, .4705882, -.6470588], 1e-6))
ok("Q3 errors of qr objects (q1.qr, q2.qr2)", msg(solve, qrx([1] * 6, 3, 2, 2, [1, 1])) == "only square matrices can be inverted" and msg(solve, qrx([1] * 4, 2, 2, 1, [1, 1])) == "singular matrix 'a' in 'solve'" and msg(solve, Q1, vec([1, 2])) == "'qr' and 'y' must have the same number of rows" and ends(NotSupported, solve, Q1, vec([1, None, 2])))
ok("S7m tol of other kinds (q1.tol, q8.c2icplx)", ends(RError, solve, P2, tol=num("0.9", "character")) and all(solve(P2, tol=v).data for v in (lst(num(.9)), s.RFunction(), num(1j, "complex"), RList([]))) and value("solve", P2, vec([1, 2]), num("a", "character"))[1] == ["NAs introduced by coercion"] and ends(RError, solve, P2, tol=fc))
ok("Z1 to Z5 complex eigen (q1.ceig, q2.herm, q2.cgen, q4.modtie)", near(eig(cx([2, 1j, -1j, 3], 2)).data[1].data, [-.525731112119133, -.85065080835204j, -.85065080835204, .525731112119133j]) and near(eig(cx([1 + 1j, 2, 3, 4 - 1j], 2)).data[0].data, [5.2473785 - .545975j, -.2473785 + .545975j], 1e-7) and near(eig(cx([1 + 1j, 2, 3, 4 - 1j], 2)).data[1].data, [.5196467 + .1891427j, .8331821, .9144773, -.3802331 - .1383985j], 1e-7) and eig(cx([1j, 0, 0, 1j], 2)).data[1].data == [1, 0, 0, 1] and ends(NotSupported, eig, cx([1, 1j, 1j, 1], 2)) and eig(num(1j, "complex")).data[0].data == [1j])
ok("Z3 rounding at trace 0 (q4.herm0)", near(eig(cx([1, 3 + 4j, 3 - 4j, -1], 2)).data[1].data, [-.773342, -.380393 - .507191j, .633989, -.464005 - .618674j], 1e-5) and near(eig(cx([1, 1j, -1j, -1], 2)).data[1].data, [-.92388, -.382683j, -.382683, .92388j], 1e-5))
ok("Z3a the last bit of the length (herm0)", near(eig(cx([2, -3 - 2j, -3 + 2j, -2], 2)).data[1].data, [-.861705068, .422190203 + .281460135j, .507409475, .716981956 + .477987971j], 1e-8))
ok("Z2 nearly Hermitian (q2.csym)", eig(cx([1, 1j + 1e-14, -1j, 3], 2)).data[0].type == "double" and eig(cx([1, 1j + 1e-12, -1j, 3], 2)).data[0].type == "complex")

# ---- round 12: each answer is R's, from the program named
def nas(r): return ["N" if e is None or e != e else 0 for e in r.data]
def top_na(n, one=1.0): return mat([None if i == 0 else float((i * 7 + i // n) % 11 + (i % (n + 1) == 0) * 5) for i in range(n * n)], n)
last = [float((i * 7 + i // 12) % 11 + (i % 13 == 0) * 5) for i in range(144)]; last[132] = None
def cn(d, n): return RVector("complex", [None if e is None else complex(e) for e in d], {"dim": s.int_([n, n])})
def frame(**c): return RList([vec(v) for v in c.values()], {"names": s.chr_(list(c)), "class": s.chr_(["data.frame"]), "row.names": s.int_(range(1, len(next(iter(c.values()))) + 1))})
QN = qr([4, 2, 7, 6], 2, 2, ["a", "b"])
two = solve(QN, frame(p=[1, 3], q=[2, 3])); one = solve(QN, frame(p=[1, 3]))
ok("Q3a a data frame beside a qr object (q12.qrdf, q12b.qrnames)", near(two.data, [-1.5, 1, -.9, .8]) and dn(two) == [["a", "b"], NULL] and near(one.data, [-1.5, 1]) and "dim" not in one.attrs and one.attrs["names"].data == ["a", "b"] and msg(solve, QN, frame(p=[1, 2, 3])) == "'qr' and 'y' must have the same number of rows")
ok("Q5 a solution beyond the range", ends(NotSupported, solve, qrx([1e-10], 1, 1, 1, [0]), vec([1e308])))
ok("S6f the text at a tiny tol", "number" not in msg(solve, mat([1 / 3, 1, 2 / 3, 2], 2), tol=num(1e-300)) and msg(solve, mat(range(1, 10), 3)).startswith("Lapack") + msg(solve, mat(range(1, 10), 3)).startswith("system") == 1)
def vectors(*d, **k): return eig(cx(d, 2), **k).data[1].data
small = vectors(0j, 1, 0, 0)
ok("Z4a double value 0 (check/tri11)", small[:2] == [0, 1] and abs(small[2] / -2.004168360008973e-292 - 1) < 1e-12 and small[3] == 1 and vectors(0j, 0, 1j, 0)[:3] == [1, 0, 1])
ok("Z4a the ends of the range (q12.extreme)", near(vectors(1j, 0, 1e308 + 1e308j, 1j), [1, 0, 1, 0]) and near(vectors(1.2e308 + 1.2e308j, 1, 2, 3), [1, 0, 0, 1]) and near(vectors(4e307, 5e307 - 5e307j, 5e307 + 5e307j, -3e307)[:1], vectors(4e7, 5e7 - 5e7j, 5e7 + 5e7j, -3e7)[:1]))
circ = cx([1 + 1j, 2, 2, 1 + 1j], 2)
ok("Z4b both elements equally long (check/ctie11)", ends(NotSupported, eig, circ) and near(call("eigen", circ, **{"only.values": T}).data[0].data, [3 + 1j, -1 + 1j]))
ok("Z5a equal modulus", ends(NotSupported, eig, cx([1, 1j, 1j, 1], 2)) and ends(NotSupported, eig, cx([0, 1, -1, 0], 2)))
ok("Z3c equal diagonal (herm12)", near(vectors(-9, -1 - 5j, -1 + 5j, -9), [-.70710678118654746, .13867504905630723 + .6933752452815364j, -.70710678118654757, -.13867504905630718 - .6933752452815362j]) and near(vectors(-7, 1 - 5j, 1 + 5j, -7), [.70710678118654746, .13867504905630723 - .6933752452815364j, -.70710678118654757, .13867504905630718 - .6933752452815362j]))
ok("Z3b beyond the range", ends(NotSupported, eig, cx([1.5e308 + 1.5e308j, 1, 2, 3], 2)) and ends(NotSupported, eig, cx([-2e307, 3e307 + 3e307j, 3e307 - 3e307j, -2e307], 2)))
rr = random.Random(12); odd12 = 0; parts = [0., 0., 1., -1., 2., 1e-320, -5e-324, 1e-300, 1e-160, 1e160, 1e300, 1e308, -1.7e308, 1 + 2 ** -52, nan, inf]
for _ in range(1500 if FEW else 25000):
    d = [None if rr.random() < .02 else complex(rr.choice(parts[:14] if rr.random() < .9 else parts), rr.choice(parts[:14] if rr.random() < .9 else parts)) for _ in range(4)]
    if rr.random() < .4: d[3] = d[0]
    if rr.random() < .3 and None not in d: d[2] = d[1].conjugate()
    if rr.random() < .3: d[rr.choice([1, 2])] = 0j
    m = RVector("complex", d, {"dim": s.int_([2, 2])}); what = rr.random()
    try: r = call("eigen", m, **({"symmetric": s.lgl([rr.random() < .5])} if rr.random() < .5 else {})) if what < .8 else solve(m)
    except (RError, NotSupported): continue
    except Exception as e: odd12 += 1; print(type(e).__name__, e, d); continue
    if what < .8 and not all(cmath.isfinite(e) for p in r.data for e in p.data): odd12 += 1; print("not finite", d)
ok("complex numbers at the ends of the range: no exception, no NaN or Inf from eigen()", odd12 == 0)
# ---- round 13: each answer is R's, from the program named
def is_double(*d, **k): return eig(cx(d, int(len(d) ** .5)), **k).data[0].type == "double"
ok("Z2a an unsymmetric complex matrix at every scale (check/band12, sym13)", not any(is_double((1 + 1j) * p, 2 * p, 1j * p, (4 - 1j) * p) for p in [10. ** e for e in range(-12, 308)]) and near(eig(cx([(1 + 1j) * 1e130, 2e130, 1e130j, (4 - 1j) * 1e130], 2)).data[0].data, [3.6938969e130 - 4.187965e129j, 1.306103e130 + 4.187965e129j], 1e124))
ok("Z2a one element", is_double(3e130 + 0j) and not is_double(3e130 + 1e130j) and not is_double(3e160 + 3e160j) and is_double(1e-15 + 1e-15j))
ok("Z2a nearly Hermitian at every scale (sym13)", all(is_double(p, (1 + 1j) * p, (1 - 1j) * p * (1 + 1e-14), 3 * p) and not is_double(p, (1 + 1j) * p, (1 - 1j) * p * (1 + 1e-12), 3 * p) for p in [1e-10, 1., 1e119, 1e121, 1e140, 1e165, 1e167, 1e200, 1e300, 1e306]))
ok("Z2a tiny elements beside a huge diagonal (sym13)", is_double(1e125, 3e-15 + 1e-15j, 1e-15j, 2e125) and not is_double(1e125, 3e-12 + 1e-12j, 1e-12j, 2e125))
far = eig(cx([-4.0675480121565806e304, 0j - 9.361080270265706e-16 + 6.347330528426285e-16j, -9.361080270265706e-16 - 6.347330528426285e-16j, -8.093665268004952e304], 2)).data[1].data[3]
ok("Z3d the phase of a tiny element beside a huge diagonal (sym13)", abs(abs(far) - 1) < 1e-12 and abs(far - complex(-9.361080270265706, 6.347330528426285) / abs(complex(-9.361080270265706, 6.347330528426285))) < 1e-12)
one_nan = [complex(nan, 0), complex(0, nan), complex(nan, 2), complex(2, nan)]
def hole(e, i, n=3): d = [1j, 2 - 5j, -4, 3 - 1j, 1, 4, 3 + 2j, 5, -2j][:n * n]; d[i] = e; return cn(d, n)
def warned(x, size): ses = s.Session(); return msg(call, "chol2inv", x, vec([size]), sess=ses), len(ses.warnings)
def told(f, *a, **k):
    ses = s.Session()
    try: r = len(call(f, *a, sess=ses, **k).data)
    except RError as e: r = e.message
    return r, [w if isinstance(w, str) else w[0] for w in ses.warnings]
IMAG, RANGE = "imaginary parts discarded in coercion", "NAs introduced by coercion to integer range"; z1 = lambda e, i=1.: RVector("complex", [complex(e, i)])
# ---- round 14
U14 = 2. ** -52
def lead(*d): return [i for i, e in enumerate(eig(cx(d, 2)).data[1].data) if e.imag == 0 and e.real > 0 and abs(e) < .8]
ok("Z2c one row further off (check/row13, gram13)", not is_double(1 + 1e-12j, 0, 0, 1e6 + 1e-10j) and not is_double(1e6 + 1e-10j, 0, 0, 1 + 1e-12j) and is_double(1 + 1e-14j, 0, 0, 1e6 + 1e-10j))
ok("Z2c the edge of 800 eps (check/edge13, rowside14)", all(is_double(*m(800)) and not is_double(*m(800.5)) for m in (lambda q: (complex(1, q / 2 * U14), 0, 0, complex(2 ** 20, 2 ** 20 * U14)), lambda q: (complex(2 ** 20, 2 ** 20 * U14), 0, 0, complex(1, q / 2 * U14)))))
ok("Z2c rows below their tolerance count as they are (edge14)", is_double(complex(300 * U14, 350 * U14), 0, 0, complex(1e6, 1e6 * U14)) and not is_double(complex(300 * U14, 450 * U14), 0, 0, complex(1e6, 1e6 * U14)))
ok("Z2d exactly 100 eps (check/tie13, edge14)", is_double(1 + 50j * U14) and is_double(complex(0, 50 * U14)) and not is_double(1 + 50.5j * U14) and not is_double(complex(0, 50.5 * U14)))
ok("Z4e refused beyond the range of zgeev", all(ends(NotSupported, eig, cx([0, 0, -q, q], 2), symmetric=F) for q in (2. ** 470, 2. ** -470)))
ok("Z3e a tiny element beside 0 (check/zero13, drop14)", eig(cx([0, 1e-160j, -1e-160j, 1], 2)).data[1].data[0] == 0 and near(eig(cx([0, 1e-160j, -1e-160j, 1], 2)).data[1].data[2:], [1, 0]) and abs(eig(cx([0, 1e-150j, -1e-150j, 1], 2)).data[1].data[0]) > 0)
r = eig(cx([31, complex(2.240628287274307e-16, 3.820256385729588e-16), complex(2.240628287274307e-16, -3.820256385729588e-16), 31.000000000000007], 2)); ok("Z3f nearly equal diagonal (equal14)", near(r.data[1].data, [1, 0, 0, -.5059157040698103 - .8625829237676502j]))
def first(p, x, y): return eig(cx([0, complex(x, y * p / 3), complex(x, -y * p / 3), p], 2), symmetric=T).data[1].data[0].real > 0
ok("Z3g a real part of -0 (negzero14)", all(first(2. ** e, -0., 1) != first(2. ** e, 0., 1) for e in (0, 600, -600)) and first(1., -0., -1) != first(1., 0., -1) and all(first(2. ** e, -0., -1) == first(2. ** e, 0., -1) for e in (600, -600)))
# ---- round 15
def fits(a, b, d, **more):
    """Whether each vector belongs to its value, and the values fall."""
    r = eig(cx([a, b.conjugate(), b, d], 2), **more); w, v = r.data[0].data, r.data[1].data; x = [a, b.conjugate(), b, d]; top = max(map(abs, x))
    return w[0] >= w[1] and max(abs(x[i] * v[2 * j] + x[2 + i] * v[2 * j + 1] - w[j] * v[2 * j + i]) for j in (0, 1) for i in (0, 1)) < 1e-14 * top
ok("Z3h the vectors belong to the values (check/hold14.R)", fits(1.215, -2.76 + 1.57j, -1.2149999999999999) and near(eig(cx([1.215, -2.76 - 1.57j, -2.76 + 1.57j, -1.2149999999999999], 2)).data[1].data[:2], [-.8238242, .4927080 + .2802723j], 1e-6) and fits(1 + 2 ** -52, 3 - 1j, -1.))
import random as rnd15
r15 = rnd15.Random(15); some = [(a, complex(r15.randint(-50, 50) / 10, r15.randint(1, 50) / 10), -a * (1 + j * U14)) for a in (1.215, -1.215, .1, -.7, 3., -3.) for j in range(-6, 7) for _ in range(20)]
ok("Z3h trace 0 but for the last digits, 1,560 matrices (trace15)", all(fits(*m) for m in some))
def shift15(e, j=1): f = 2. ** e; return [1.25 * f, complex(.5, .75) * f, complex(.5, -.75) * f, -1.25 * (1 + j * U14) * f]
ok("Z3i no refusal where LAPACK keeps the scale (ends15)", all(eig(cx(shift15(e), 2)).data[1].data == eig(cx(shift15(0), 2)).data[1].data for e in (410, 480, -402)) and all(ends(NotSupported, eig, cx(shift15(e), 2)) for e in (486, 700, -408, -480, -700)))
# ---- round 16 (ANSWERS.md, "after round 15"; the texts are its rules, nothing here is an answer of R)
r16 = random.Random(16); HOLES = (None, nan, inf, -inf)
def dtm(x, log=T): r = call("determinant", x, log); return r.data[0].data[0], r.data[1].data[0]
def state(d):
    d = getattr(d, "data", d)
    return "N" if all(e is None for e in d) else "n" if all(e is not None and e != e for e in d) else "" if all(e is not None and cmath.isfinite(e) for e in d) else "mixed"
def fine(kind, f, *a, **k):
    try: return kind(f(*a, **k))
    except NotSupported: return "refused"
    except RError: return "error"
# point 1: sums rounded once, zero pivots, singular matrices
bad = 0
for _ in range(400):
    n = r16.choice([1, 2, 2, 3, 3, 4, 6]); c = [[r16.gauss(0, 1) if _ % 2 else r16.randint(-30, 30) / 10 for _i in range(n)] for _j in range(n)]; f = linear._Factors(c)
    for j in range(n):
        for i in range(j + 1): bad += f.ut[j][i] != float(Fr(c[j][f.perm[i]]) - sum(Fr(f.low[i][k] * f.ut[j][k]) for k in range(i)))
        for i in range(j + 1, n):
            top = float(Fr(c[j][f.perm[i]]) - sum(Fr(f.low[i][k] * f.ut[j][k]) for k in range(j))); bad += f.pivots[j] != 0 and f.low[i][j] != top * (1.0 / f.pivots[j])
ok("S2c each element is one sum of rounded products, rounded once, orders 1 to 6", bad == 0)
sing = [mat(flat(singular(n, r16)), n) for n in (2, 3, 4, 6) for _ in range(60)] + [mat([e * p for e in d], n) for p in (2. ** -1060, 2. ** 900) for d, n in (([1, 2, 2, 4], 2), (range(1, 10), 3))] + [mat([0, 0, 1e-310, 1], 2), mat([5e-324] * 4, 2), mat(flat(singular(150, r16)), 150), mat([0.] * 9, 3)]
ok("D4n exactly singular: 0, -Inf, sign 1 at every scale", all(det(x).data == [0] and dtm(x) == (-math.inf, 1) and dtm(x, F) == (0, 1) for x in sing))
ok("S6g, S6e exactly singular: an error at every tol", all(fine(state, solve, x, tol=num(t)) == "error" for x in sing for t in (2. ** -52, 0, -1, 1e-300)))
ok("D4o the product of our pivots", dtm(mat([3, 1, 1, 1 / 3], 2)) == (-math.inf, 1) and det(N).data == [0] and all(near([dtm(mat(d, 2))[0]], [math.log(abs(math.prod(linear._Factors([list(d[:2]), list(d[2:])]).pivots)))]) for d in ((1, 1, 1, 1 + 2 ** -50), (.1, .3, .3, .9 + 1e-15))))
ok("S6g regular with a zero pivot", msg(solve, N).startswith("system is computationally singular") and all(fine(state, solve, N, tol=num(t)) == "refused" for t in (0, -1, 1e-60)))
cN, cS = cx(N.data, 2), cx([1 + 1j, 2, 2j, 2 + 2j], 2)
ok("S6h complex: the same", msg(solve, cN).startswith("system is computationally singular") and fine(state, solve, cN, tol=num(0)) == "refused" and all(msg(solve, cS, tol=num(t)).endswith("zgesv: system is exactly singular: U[2,2] = 0") for t in (0, 2. ** -52)))
def csing(n):
    X = [[complex(r16.randint(-3, 4), r16.randint(-3, 3)) for _ in range(n)] for _ in range(n - 1)]; k = [complex(r16.randint(-1, 2), r16.randint(-1, 1)) for _ in range(n - 1)]
    X.append([sum(e * c[i] for e, c in zip(k, X)) for i in range(n)]); r16.shuffle(X); return X
ok("S6h 240 singular complex matrices, order 130 too", all(fine(state, solve, mat(flat(csing(n)), n, t="complex"), tol=num(t)) == "error" for n in (2, 3, 4, 5) for _ in range(20) for t in (2. ** -52, 0, 1e-30)) and all(fine(state, solve, mat(flat(csing(130)), 130, t="complex"), tol=num(t)) == "error" for t in (2. ** -52, 0)))
ok("S6h regular complex matrices stay solved", all(fine(state, solve, cx([complex(r16.gauss(0, 1), r16.gauss(0, 1)) for _ in range(n * n)], n), tol=num(t)) == "" for n in (1, 2, 3, 5) for _ in range(20) for t in (2. ** -52, 0)))
# point 2: missing and infinite numbers
def cols_of(r): return cols(r) if r.attrs and "dim" in r.attrs else [r.data]
def wants(d): return "N" if None in d else "n" if any(e != e for e in d) else "refused" if any(cmath.isinf(e) for e in d) else ""
bad = []
for _ in range(600 if FEW else 6000):
    n = r16.choice([1, 2, 2, 3, 4]); k = r16.choice([1, 1, 2, 3]); z = r16.random() < .4; one = (lambda: complex(r16.randint(-9, 9), r16.randint(-9, 9))) if z else (lambda: float(r16.randint(-9, 9)))
    def hol(): e = r16.choice(HOLES); return e if e is None or not z else r16.choice([complex(e, 1), complex(1, e), complex(e, nan)])
    a = [one() for _ in range(n * n)]; b = [one() for _ in range(n * k)]
    for i in range(n): a[i * (n + 1)] += 50
    for d, p in ((a, .4), (b, .5)):
        while r16.random() < p: d[r16.randrange(len(d))] = hol()
    ty = "complex" if z else "double"; x = mat(a, n, n, t=ty)
    if r16.random() < .25: got, want = fine(lambda r: state(r.data), solve, x), wants(a)
    else:
        got = fine(lambda r: [state(c) for c in cols_of(r)], solve, x, mat(b, n, k, t=ty) if k > 1 or r16.random() < .5 else vec(b, ty)); w = wants(a); each = [wants(b[j * n:(j + 1) * n]) for j in range(k)]
        want = "refused" if w == "refused" or not w and "refused" in each else [w] * k if w else each
    if got != want: bad.append((a, b, got, want))
    if not z:
        w = wants(a); g = fine(lambda r: state(r.data), det, x), fine(lambda r: (state(r.data[0]), r.data[1].data[0]), call, "determinant", x, T)
        if w and g != (w, "refused" if w == "refused" else (w, 1)): bad.append((a, g, w))
        if n > 1:
            up = [a[j * n + i] for j in range(n) for i in range(j + 1)]; g = fine(lambda r: state(r.data), c2i, x)
            if 0 not in a[::n + 1] and g != wants(up): bad.append((a, "chol2inv", g, wants(up)))
ok("S16p to S16r, D6c, C11a 6,000 random calls with missing and infinite numbers", not bad)
if bad: print(bad[:3])
ok("S16p, S16q names, extents, type", (lambda r: dn(r) == [ab, ["r", "s"]] and r.data == [None] * 4 and r.type == "double")(solve(mat([None, 1, 2, 3], 2, dn=(["r", "s"], ab)))) and solve(P2, vec([None, 1])).attrs is None and solve(mat([None, 1, 1, 2], 2, t="integer"), vec([1, 2])).type == "double" and solve(num(None)).data == [None])
ok("S16q the other column as usual, a singular 'a' stays the error", near(solve(P2, mat([None, 1, 1, 2], 2)).data[2:], [.2, .6]) and ends(RError, solve, mat([1, 2, 2, 4], 2), vec([None, 1])))
ok("S16p after the checks of the arguments", msg(solve, mat([None, 1, 2, 3], 2), vec([1, 2, 3])).startswith("'b' (3 x 1)") and ends(RError, solve, mat([None, 1, 2, 3], 2), LINPACK=F) and ends(RError, call, "determinant", mat([None, 1, 2, 3], 2), NULL) and msg(det, mat([None] * 6, 2)) == "'x' must be a square matrix")
ok("S16r NA before NaN in a complex matrix", solve(cn([complex(nan, 1), None, 1, 2], 2)).data == [None] * 4 and all(cmath.isnan(e) for e in solve(cn([complex(nan, inf), 0, 1, 2], 2)).data))
ok("C11a a zero on the diagonal first; below it nothing counts; size 1 follows C8", "element (2, 2) is zero" in msg(c2i, mat([None, 0, 1, 0], 2)) and c2i(mat([1, None, 0, 1], 2)).data == [1, 0, 0, 1] and c2i(mat([None, 0, 1, 1], 2), size=num(1)).data == [None] and c2i(num(inf)).data == [0])
ok("S16p, D6c order 150", solve(mat([None] + [1.] * 22499, 150)).data == [None] * 22500 and det(mat([1.] * 22499 + [nan], 150)).data[0] != 0 and dtm(dg([-1e-200, 1e-200]), F) == (0, -1) and dtm(dg([-1e-200, 1e-200]))[1] == -1)
# point 3: the order of the page, each argument once, one warning
def seen(fn, *names, **values):
    """The arguments in the order in which they are evaluated, how the call ended, and its warnings."""
    order, ses = [], s.Session()
    def late(k, v): return s.Promise(lambda: (order.append(k), v)[1])
    try: call(fn, *[(k.replace("__", "."), late(k, v)) for k, v in values.items()], sess=ses); end = "value"
    except RError as e: end = e.message
    return order, end, ses.warnings
CO = "NAs introduced by coercion"; txt = chars("1", "x"); im = num(2 + 1j, "complex")
ok("O1 every argument once, in the order of the page", seen("solve", tol=num(0), b=vec([1, 2]), a=P2)[0] == ["a", "b", "tol"] and seen("chol2inv", size=num(1), x=P2)[0] == ["x", "size"] and seen("diag", ncol=num(1), nrow=num(2), x=vec([1, 2]))[0] == ["x", "nrow", "ncol"] and seen("eigen", only__values=T, symmetric=T, x=S2)[0] == ["x", "symmetric", "only__values"] and seen("determinant", logarithm=T, x=S2)[0] == ["x", "logarithm"] and seen("diag<-", value=num(1), x=S2)[0] == ["x", "value"])
ok("S14g 'b' with its numbers, tol, LINPACK, then the rows", seen("solve", a=P2, b=chars("x", "1", "2"), tol=chars("y"))[1:] == ("'b' (3 x 1) must be compatible with 'a' (2 x 2)", [CO, CO]) and "LINPACK" in seen("solve", a=P2, b=vec([1, 2, 3]), LINPACK=F)[1] and "coerced" in seen("solve", a=P2, b=lst(vec([1, 2])))[1] and seen("solve", a=mat([1] * 6, 2), b=txt)[0] == ["a"])
ok("C1b x first, then size, then both", seen("chol2inv", x=NULL, size=num(0))[1] == MATRIX and seen("chol2inv", x=mat(["1", "0", "x", "1"], 2, t="character"), size=chars("y"))[1:] == (SIZE, [CO, CO]) and seen("chol2inv", x=vec([1, 2]), size=num(0))[1] == SIZE and seen("chol2inv", x=vec([1, 2]), size=num(2))[1] == MATRIX and seen("chol2inv", x=mat([1] * 6, 3), size=num(4))[1].endswith("ncol(x) = 2"))
ok("G12 diag: x, nrow once, ncol", seen("diag", x=vec([1, 2]), nrow=im) == (["x", "nrow"], "value", [IMAG]) and seen("diag", nrow=im) == (["nrow"], "value", [IMAG]) and seen("diag", x=chars("a"), nrow=num(-1))[1:] == ("invalid 'nrow' value (< 0)", [CO]) and "coerced" in seen("diag", x=lst(vec([1, 2])), nrow=num(-1))[1] and seen("diag", x=vec([]), nrow=num(-1))[1] == "invalid 'nrow' value (< 0)")
ok("O2 a size: one warning at most, none for a large number", all(seen("diag", nrow=v)[1:] == ("invalid 'nrow' value (too large or NA)", w) for v, w in ((num(1e10), []), (num(-1e10), []), (num(inf), []), (num(2 ** 31), []), (chars("1e10"), []), (chars("a"), [CO]), (num(1e10 + 1j, "complex"), [IMAG]), (num(None), []), (num(complex(nan, 1), "complex"), []))) and seen("chol2inv", x=P2, size=num(1e10))[1:] == (SIZE, []))
ok("T2a one warning of each kind", seen("solve", a=P2, b=lst(num(1 + 1j, "complex"), num(2 + 1j, "complex")))[2] == [IMAG] and sorted(seen("diag", x=lst(im, chars("x"), im))[2]) == [CO, IMAG] and seen("det", x=mat(["1", "x", "y", "2"], 2, t="character"))[2] == [CO])
ok("E1a symmetric before only.values", "TRUE/FALSE" in seen("eigen", x=S2, only__values=NULL, symmetric=s.lgl([None]))[1] and seen("eigen", x=mat([inf, 0, 0, 1], 2), symmetric=T)[0] == ["x"])
ok("G8l diag<-: the kind of the value before its length", ends(NotSupported, call, "diag<-", P2, s.RFunction()) and ends(NotSupported, call, "diag<-", mat([], 0, 0), s.REnvironment()) and seen("diag<-", x=vec([1]), value=num(1))[0] == ["x"])
E0 = mat([], 0, 0)
ok("D7d determinant() of size 0 (asked/size0r16)", [msg(call, "determinant", E0, v) for v in (s.lgl([False, True]), s.lgl([None]), NULL, chars("a"), lst(T), s.RFunction())] == ["the condition has length > 1", "missing value where TRUE/FALSE needed", "argument is of length zero"] + ["argument is not interpretable as logical"] * 3 and [dtm(E0, v)[0] for v in (T, F, chars("F"), num(0), num(2.5))] == [0, 1, 1, 1, 0] and call("determinant", E0, chars("F")).data[0].attrs["logarithm"].data == ["F"] and dtm(E0) == (0, 1))
# point 4
ok("Z4e equally long elements are refused, in a triangle too", all(ends(NotSupported, eig, m) for m in (circ, cx([1, 0, 1, 2], 2), cx([2j, 1j, 0, 1j], 2), cx([1 + 1j, 0, 1, 2 + 1j], 2))) and eig(cx([1, 0, 1, 2 + 1j], 2), only__values=T).data[0].data == [2 + 1j, 1])
# ---- round 17
UE = 2. ** -52; plain = lambda b, c, a=1., d=3.: eig(mat([a, b, c, d], 2)).data[1].data; sy = lambda b, c, a=1., d=3.: eig(mat([a, b, c, d], 2), symmetric=T).data[1].data; un = lambda b, c, a=1., d=3.: eig(mat([a, b, c, d], 2), symmetric=F).data[1].data
two = [2., 1., 1., 3.]; parts = lambda **k: RList([{**dict(qr=mat(two, 2), rank=s.int_([2]), qraux=vec([1, 1]), pivot=s.int_([1, 2])), **k}[n] for n in ("qr", "rank", "qraux", "pivot")], {"names": s.chr_(["qr", "rank", "qraux", "pivot"]), "class": s.chr_(["qr"])})
listed = RList([num(e) for e in two], {"dim": s.int_([2, 2])})
ok("Q6 parts of a qr object of another kind are refused", all(ends(NotSupported, call, "solve", parts(**{n: v}), *b) for n in ("qr", "rank", "qraux", "pivot") for v in (listed, NULL, s.RFunction(), s.REnvironment(), RList([]), df, chars("a")) for b in ((), (vec([1, 2]),))) and len(solve(parts()).data) == 4)
ok("G13 diag() of an array; one extent is taken", ends(RError, diag, RVector("integer", list(range(1, 9)), {"dim": s.int_([2, 2, 2])})) and diag(RVector("double", [1., 2.], {"dim": s.int_([2])})).data == [1, 0, 0, 2])
ok("E22b eigen() of a list", "default method" in msg(eig, RList([num(1)])) and "non-square" in msg(eig, RList([num(1), num(2)])) and "default method" in msg(eig, listed))
def both_ways(lo, hi, f):
    """The same calls with the limits of linear.py moved: the results have to be the same."""
    keep = linear.MODEST; linear.MODEST = lo, hi
    try: return f()
    finally: linear.MODEST = keep
r17 = random.Random(1717); zs = [[complex(r17.gauss(0, 1), r17.gauss(0, 1)) * 2. ** e for _ in range(4)] for e in (-399, -200, -30, 0, 77, 200, 399) for _ in range(60)]; states = lambda: [[repr(v.data) for v in eig(cx(z, 2), symmetric=y).data] for z in zs for y in (F, T)]
ok("Z4f the place of the limits changes nothing", states() == both_ways(1., 1., states))
ok("G8m diag<- on a data frame whose columns don't fit its rows", all(ends(NotSupported, call, "diag<-", RList([vec([1, 2]), c], {"names": s.chr_(ab), "class": s.chr_(["data.frame"]), "row.names": vec([1, 2], "integer")}), vec([3, 4])) for c in (vec([]), vec([1]), vec([1, 2, 3]), NULL, s.RFunction())) and ends(NotSupported, call, "diag<-", RList([NULL], {"class": s.chr_(["data.frame"]), "row.names": vec([1], "integer")}), num(1)))
print("checks: %d, failed: %d" % (done, len(failed)), failed)
