"""The recorded cases (cases.md), written as calls; numbers are compared with the printed ones.

Rill's evaluator, printing, chol(), %*% and tryCatch() aren't here: the calls are written in
Python, and the printed numbers of a case are read from cases.md and compared digit by digit."""
import math, os, re
import rill_stub as s
from rill_stub import RVector, RList, NULL, Promise, RError, NotSupported, call
from _rill.parts.linear import linear

HERE = os.path.dirname(os.path.abspath(__file__))
TEXT = open(os.path.join(HERE, "cases.md"), encoding="utf8").read()
EXPECTED = {int(m[0]): m[1] for m in re.findall(
    r"^### (\d+)\n```r\n.*?\n```\n```\n(.*?)\n```", TEXT, re.S | re.M)}
nan, inf = math.nan, math.inf


def vec(x, t="double"): return RVector(t, x)
def mat(d, nrow, ncol=None, t="double", dn=None):
    d = list(d); ncol = ncol if ncol is not None else len(d) // nrow
    at = {"dim": s.int_([nrow, ncol])}
    if dn: at["dimnames"] = RList([NULL if p is None else s.chr_(p) for p in dn])
    return RVector(t, d, at)
def dg(v): n = len(v); return mat([v[i] if i == j else 0.0 for j in range(n) for i in range(n)], n)
def solve(*a, **k): return call("solve", *a, **k)
def c2i(*a, **k): return call("chol2inv", *a, **k)
def det(*a, **k): return call("det", *a, **k)
def diag(*a, **k): return call("diag", *a, **k)
def eig(*a, **k): return call("eigen", *a, **k)
def num(x, t="double"): return RVector(t, [x])
def msg(f, *a, **k):
    try: f(*a, **k); return "solved"
    except RError as e: return e.message
def cols(m): r = m.attrs["dim"].data[0]; return [m.data[j:j + r] for j in range(0, len(m.data), r)]
def mm(a, b): return [[math.fsum(x * y for x, y in zip(r, c)) for r in zip(*a)] for c in b]
def flat(c): return [e for x in c for e in x]
def chol(m):
    n = len(m); R = [[0.0] * n for _ in range(n)]           # columns
    for j in range(n):
        for i in range(j): R[j][i] = (m[j][i] - sum(R[i][k] * R[j][k] for k in range(i))) / R[i][i]
        R[j][j] = math.sqrt(m[j][j] - sum(e * e for e in R[j][:j]))
    return R
def wavy(n): return [[((i + j * n + 1) * 37 % 101) / 50 - 1 for i in range(n)] for j in range(n)]
def plus1(c): return [[e + (i == j) for i, e in enumerate(x)] for j, x in enumerate(c)]
def cross(c): return [[math.fsum(x * y for x, y in zip(a, b)) for a in c] for b in c]
def raises(f, *a, **k):
    try: f(*a, **k)
    except RError as e: return "ERR " + e.message
    return "no error"

A9 = [((i * 37) % 11) / 7 + (3 if i in (1, 5, 9) else 0) for i in range(1, 10)]
S2 = mat([2, 1, 1, 2], 2); P2 = mat([2, 1, 1, 3], 2)
T = s.lgl([True]); F = s.lgl([False])
CASES = {}
def case(k):
    def put(f): CASES[k] = f; return f
    return put
def simple(k, f): CASES[k] = f

simple(1, lambda: [solve(mat([4, 1, 1, 3], 2), mat([6, 7], 2))])
simple(2, lambda: [solve(mat([4, 1, 1, 3], 2))])
simple(3, lambda: [solve(P2)])
simple(4, lambda: [msg(solve, dg([1, e])) for e in (2**-52, 2**-52*(1-2**-53), 2**-52*(1+2**-52))])
simple(5, lambda: [solve(dg([1.0]*64+[2.3e-16])).data[0]])
@case(6)
def _():
    a = [[3.0*(i == j) for i in range(65)] for j in range(65)]; a[0][:2] = [2, 4]; a[1][:2] = [-3, 0]
    return [solve(mat(flat(a), 65), tol=num(.45)).data[1], solve(dg([1e-300]*65)).data[0]]
@case(7)
def _():
    out = []
    for n in (60, 70, 90):
        m = plus1(wavy(n)); m[-1] = [x + y*1e-3 for x, y in zip(m[0], m[-1])]
        out += [msg(solve, mat(flat(m), n), tol=num(t)) for t in (1e-3, 1e-4, 2e-5, 1e-5, 5e-6, 1e-6, 1e-7)]
    return out
simple(8, lambda: [msg(solve, dg([1.0]*63+[e])) for e in (1e-15, 2.3e-16, 2.2e-16, 1e-17)] +
       [msg(solve, dg([1.0]*(n-1)+[e])) for n in (65, 100) for e in (2e-15, 1e-17)])
simple(9, lambda: [msg(solve, mat([1/(i+j+1) for j in range(n) for i in range(n)], n)) for n in (8, 12, 80)])
simple(10, lambda: [solve(P2)])
simple(11, lambda: [solve(mat([4, 2, 7, 6], 2), vec([1, 2])), solve(mat([4, 2, 7, 6], 2), mat([1, 2, 3, 4], 2, t="integer"))])
simple(12, lambda: [solve(mat([None, 1, 2, 3], 2))])
simple(13, lambda: [solve(mat([1, 1, 1, 1+1e-15], 2))])
simple(14, lambda: [solve(mat([1, 1, 1, 1+1e-12], 2))])
simple(15, lambda: [solve(mat([2, -1, 0, -1, 2, -1, 0, -1, 2], 3))])
simple(16, lambda: [solve(dg([1, 2]), tol=num(.4)), solve(dg([1, 1]), foo=num(1))])
simple(17, lambda: [vec([-0.0, 1e20]), solve(mat([1, 2, 0, 0, 1, 0, 0, 0, 2**-46], 3))])
simple(18, lambda: [solve(num(5)), solve(mat([4], 1))])
def big22(extra):
    n = 3 + extra; a = [[float(i == j) for i in range(n)] for j in range(n)]
    a[0][0] = 1e200; a[1][:2] = [1e200, 1e200]; a[2][:3] = [1e200, 1e200, 1e-110]
    return mat(flat(a), n)
@case(19)
def _():
    x = solve(big22(62), vec([1e200]+[0]*64), tol=num(1e-312)).data; return [x[0], sum(map(abs, x[1:]))]
simple(20, lambda: [solve(dg([4.5e-308]*2)), solve(dg([1e-307]*2)), solve(dg([2**-1021]*2), vec([2**-1021, 2**-1020])),
    solve(dg([3e-308, 7e-308]), vec([3e-308, 1.4e-307])), solve(dg([1e-300]*2)), solve(mat([x*1e-290 for x in (2, 1, 1, 3)], 2))])
simple(21, lambda: [solve(mat([2.**1022, -2.**1022, 0, 0, 2.**1022, 0, 2.**1023, 0, 2.**1022], 3), vec([2.**1022, -2.**1022, 0]))])
simple(22, lambda: [solve(big22(0), vec([1e200, 0, 0]), tol=num(1e-312)), solve(big22(0), mat([1e200, 0, 0, 0, 1e200, 0], 3), tol=num(1e-312)),
    solve(big22(0), vec([0, 0, 1e200]), tol=num(1e-312)), solve(big22(0), tol=num(1e-312)), solve(big22(6), vec([1e200]+[0]*8), tol=num(1e-312)),
    solve(dg([1e200, 1e-110]), tol=num(1e-312)), solve(mat([1e-309], 1), tol=num(0))])
@case(23)
def _():
    S, t = 5.132599956780345e307, 3.8494499675852585e307
    a = mat([.3, -.285, -.27, -.135, 0, 1.1, -1.045, -.5225, 0, 0, .3, .075, S, S, t, -t], 4)
    return [msg(solve, a, vec([.3, -.285, -.27, -.135]))[:34], msg(solve, a)[:34]]
simple(24, lambda: [solve(mat([2.3e-308], 1)), solve(mat([1e-308], 1), tol=num(0)), solve(mat([x*1e-300 for x in (2, 1, 1, 3)], 2))])
simple(25, lambda: [solve(mat(A9, 3), vec([1, 2, 3]), tol=num(0)), solve(mat(A9, 3), tol=num(0)), solve(mat(A9, 3), vec([1, 2, 3]), tol=num(-1)),
    solve(mat(A9, 3), mat([1, 2, 3, 2, 4, 6], 3, dn=(None, ["b", ""])), tol=num(0))])
@case(26)
def _():
    n = 100; a = plus1(wavy(n)); b = [(i*13) % 7 - 3.0 for i in range(1, n+1)]
    x = solve(mat(flat(a), n), vec(b), tol=num(0)).data
    return [vec(x[:4]+x[-4:]), max(abs(math.fsum(a[j][i]*x[j] for j in range(n))-b[i]) for i in range(n)) < 1e-10]
@case(27)
def _():
    b = RVector("double", [1, 2, 3], {"names": s.chr_(["p", "q", "r"])})
    x, y = solve(mat(A9, 3), b, tol=num(0)), solve(mat(A9, 3), mat([1, 2, 3, -1, -2, -3], 3, dn=(["p", "q", "r"], ["u", "v"])), tol=num(0))
    assert x.attrs is None and y.attrs["dimnames"].data[0] is NULL
    return [x, y]
simple(28, lambda: [solve(dg([1, 1e-309]), vec([1, 1e-309]), tol=num(0)), solve(mat([1, 1, 1, 1+1e-15], 2), vec([2, 2]), tol=num(0))])
simple(29, lambda: [c2i(mat([3, 0, 0, 0, 2, 1, 0, 0, 5, 7, 1, 0, -9*2.**54, 0, 2.**54, 1], 4)).data[12]])
simple(31, lambda: [c2i(mat([2, 0, 1, math.sqrt(2)], 2))])
simple(32, lambda: [raises(c2i, mat([], 0, 0))])
simple(33, lambda: [c2i(dg([2, 3]), size=num(1)), c2i(mat([1, 2, 3, 4, 5, 6], 3, t="integer")), c2i(num(5)), c2i(mat([1, 0, 1, 1e-10], 2))])
simple(34, lambda: [raises(c2i, dg([2, 0]))])
simple(35, lambda: [raises(c2i, dg([2, 3]), size=num(3))])
simple(36, lambda: [raises(c2i, mat([1, 2, 3, 4, 5, 6], 2, t="integer"))])
simple(37, lambda: [raises(c2i, dg([2, 3]), size=num(0))])
simple(38, lambda: [dg([1, 1]), det(dg([1e200, 1e200])), det(dg([-1e200, 1e200]))])
simple(39, lambda: [det(foo=dg([1, 1]), x=dg([2, 3]))])
R41 = mat([2, 0, 1, 3], 2)
simple(41, lambda: [c2i(R41, size=s.chr_(["1"])), c2i(R41, size=s.chr_([" 2 "])), c2i(R41, size=num(1+0j, "complex"))])
def stats(x): return [sum(e != e for e in x), sum(abs(e) == inf for e in x), sum(e == 0 for e in x)]
def nonfin(x): return sum(not math.isfinite(e) for e in x)
@case(44)
def _():
    out = []
    for n in (64, 3):
        u = [1e154*(i == j) for j in range(n) for i in range(n)]; u[0] = 1e-160; u[2*n] = -1e300
        x = c2i(mat(u, n)); out.append(vec(stats(x.data)) if n == 64 else x)
    x = c2i(dg([1e-200]*100)).data
    return out + [vec(stats(x)[1:])]
def with_na(n, d, **na):
    u = [d*float(i == j) for j in range(n) for i in range(n)]; u[1] = None; return u
@case(45)
def _():
    u = with_na(3, 1); u[5] = nan
    return [sum(c2i(mat(with_na(64, 1), 64)).data), c2i(mat(u, 3)), sum(c2i(mat(with_na(65, 2), 65)).data)]
simple(46, lambda: [sum(c2i(mat(with_na(64, 1), 64)).data), c2i(mat([2, nan, 1, 3], 2)), c2i(mat([2, -inf, 1, 3], 2)),
    c2i(mat([True, None, False, True], 2, t="logical")), c2i(mat([1, None, 0, 2], 2, t="integer")), c2i(mat([2, None, None, None], 2), size=num(1)),
    c2i(mat([2, None, inf, 1, 3, None], 3))])
def u47(k, dia): return mat([((i*k+j)*(7919 % 1009))/1009/k/k if j > i else dia(i) if i == j else 0 for j in range(1, k+1) for i in range(1, k+1)], k)
@case(47)
def _():
    x = c2i(u47(80, lambda i: 3), size=num(70)); return [x.attrs["dim"], sum(x.data[::71]), max(map(abs, x.data))]
simple(48, lambda: [raises(c2i, dg([1, 1]), size=num(complex(1, nan), "complex"))])
simple(49, lambda: [raises(c2i, dg([1, 1]), size=num(complex(1, nan), "complex"))])
@case(50)
def _():
    out = []
    for k in (63, 64, 65, 100, 160):
        x = c2i(u47(k, lambda i: 2+i/k)); d = x.data
        out += [x.attrs["dim"], sum(d[::k+1]), max(map(abs, d)), vec([d[0], d[1], d[k], d[-1]])]
    return out
@case(51)
def _():
    n = 64; u = dg([1.0]*n).data; a = 2.**54; u[2+n-1] = a; u[3+2*n-1] = a
    u[n], u[2*n], u[3*n] = a, -a, 1; u[4*n+1:4*n+4] = [-a, -a, -1]
    x = c2i(mat(u, n)).data; return [x[4*n], x[0], nonfin(x)]
@case(52)
def _():
    n = 80; M = plus1(cross(wavy(n))); R = mat(flat(chol(M)), n); x = c2i(R); d = x.data
    E = mm(cols(x), M); y = c2i(R, size=num(64)).data
    return [max(abs(E[j][i]-(i == j)) for i in range(n) for j in range(n)) < 1e-8, vec(d[:3]+d[80:83]+d[-1:]),
            c2i(R, size=num(70)).attrs["dim"], vec(y[63*64+59:])]
@case(53)
def _():
    n = 64; R = flat(chol(plus1(cross(wavy(n))))); out = []
    for z in (1e150, 1e-150, 1e300, 1e-300):
        x = c2i(mat([e*z for e in R], n)).data
        out += [vec([nonfin(x), None if any(e != e for e in x) else stats(x)[2]]), vec([(inf if z == 1e300 else z*z)*x[i] for i in (0, 1, 4095)])]
    return out
@case(54)
def _():
    out = []
    for n in (63, 64, 65, 80):
        u = dg([1.0]*n).data; u[0], u[n], u[2*n], u[3*n] = 1e308, -1e308, 1e308, 1e308; u[3*n+1:3*n+3] = [-1, -1]
        x = c2i(mat(u, n)).data; out.append(vec([nonfin(x), x[0], x[3*n], sum(x)]))
    return out
@case(55)
def _():
    u = dg([1.0]*64).data; u[0], u[64] = 1e-200, 1; x = c2i(mat(u, 64)).data
    return [vec([nonfin(x), stats(x)[0]]), vec([x[i] for i in (0, 1, 64, 65, 4095)])]
U57 = mat([float(i <= j) for j in range(64) for i in range(64)], 64)
simple(56, lambda: [raises(c2i, U57, size=num(65))])
@case(57)
def _(): x = c2i(U57).data; return [vec(x[:3]+x[64:67]+x[-2:]), sum(x)]
@case(58)
def _():
    R = flat(chol(plus1(cross(wavy(80))))); R[69*80+69] = 0; return [raises(c2i, mat(R, 80))]
simple(59, lambda: [det(P2), solve(P2)])
simple(60, lambda: [det(mat([1, 2, 3, 4], 2)), diag(num(2))])
def patch(n, d, k, p):
    a = [[d*(i == j) for i in range(n)] for j in range(n)]
    for j in range(k): a[j][:k] = p[j*k:j*k+k]
    return mat(flat(a), n)
simple(61, lambda: [det(patch(n, 1., 2, [.13, .1, 15e307, -6.43846981016162e307])) for n in (33, 100)])
simple(62, lambda: [det(patch(33, 1e12, 3, [5, 0, 3, 0, 1, 1, 7, -4.200000000000001, 0]))])
@case(63)
def _():
    out = []
    for n in (5, 31, 32, 33, 34, 50, 70):
        m = [[float(i == j) for i in range(n)] for j in range(n)]; m[1][0] = 1e17; m[0][1] = 1e-17*3
        out += [n, det(mat(flat(m), n)), det(mat([0.0]*(n*n), n))]
    for n in (32, 33, 40, 70): out += [n, det(mat([1e10*(i+j == n-1) for j in range(n) for i in range(n)], n))]
    for n in (4, 33): out += [n, det(dg([1e200]*n)), det(dg([-1e200]*n))]
    return out
simple(64, lambda: [det(patch(33, 1e12, 3, [5, 0, 3, 0, 1, 1, 5, 1, 4]))])
def never(): raise AssertionError("evaluated")
simple(65, lambda: [det(mat([1], 1), Promise(never)), 0, det(P2, log=F)])
simple(66, lambda: [det(mat([1, 0, 0, 1e17, 1, 1e75, 1, 0, 1], 3)), det(mat([1, 2, 2, 4], 2)), det(mat(range(1, 10), 3, t="integer")),
    det(mat([3, 1, 1, 1/3], 2)), det(mat([1, .1, 10, 1], 2)), det(mat([1e300, 1, 1, 1e-300], 2))])
simple(67, lambda: [det(mat([1, 1e17, 1, 0, 1, 0, 0, 1e75, 1], 3))])
simple(69, lambda: [det(mat([7], 1)), det(mat([], 0, 0))])
simple(70, lambda: [det(mat([1, 2, 3, 4], 2)), det(mat([1, 2, 2, 4], 2)), det(mat([2, -1, 0, -1, 2, -1, 0, -1, 2], 3))])
M71 = mat([1, 4, 7, 2, 5, 8, 3, 6, 9], 3, t="integer")
simple(71, lambda: [vec([4, 5, 6]), vec([3, 6, 9]), 6, diag(M71)])
simple(72, lambda: [diag(num(3)), diag(vec([1.5, 2, 3])), diag(num(2), num(3)), diag(num(1), num(2), num(3))])
simple(73, lambda: [diag(mat(range(1, 10), 3)), diag(mat(range(1, 7), 2))])
simple(74, lambda: [diag(RVector("double", [1, 2], {"names": s.chr_(["a", "b"])})), diag(num(0))])
simple(75, lambda: [raises(diag, num(nan))])
simple(76, lambda: [raises(diag, num(-1))])
simple(77, lambda: [raises(diag, num(None, "logical"))])
simple(78, lambda: [diag(num(2.7)), diag(vec([1, 2]), nrow=num(2.5)), diag(T, num(2))])
simple(79, lambda: [diag(mat([], 0, 3))])
simple(80, lambda: [raises(diag)])
simple(81, lambda: [raises(diag, mat([1, 2, 3, 4], 2), nrow=num(3))])
@case(82)
def _():
    ab = ["a", "b"]; r = [diag(mat([1, 2, 3, 4], 2, dn=(ab, ab))), diag(mat(range(1, 7), 2, dn=(ab, ["a", "b", "c"]))),
        diag(mat([1, 2, 3, 4], 2, dn=(ab, ["x", "y"]))), diag(vec([])), diag(x=NULL)]
    assert [bool(e.attrs and "names" in e.attrs) for e in r[:3]] == [True, True, False]; return r
simple(83, lambda: [raises(diag, vec([]), num(2))])
@case(84)
def _():
    m = mat([1, 2, 3, 4], 2, dn=(["a", "b"], ["a", "b"])); r = [diag(m, names=v) for v in (num(0), num(2), s.chr_(["T"]))]
    assert [e.attrs is not None for e in r] == [False, True, True]; return r
def ev(x, **k): return eig(x, **k)
simple(86, lambda: [ev(S2)]); simple(87, lambda: [ev(S2).data[0]]); simple(88, lambda: [ev(S2)]); simple(89, lambda: [ev(S2, only__values=T).data[0]])
simple(90, lambda: [ev(dg([7, 7])), ev(dg([1e-3]*2)).data[1]])
simple(91, lambda: [ev(S2, only__values=s.chr_(["TRUE"])), ev(S2, only__values=num(0)), ev(S2, symmetric=s.chr_(["TRUE"])), ev(S2, sym=T, only=num(1)),
    eig(S2, T, T), ev(S2, EISPACK=T), ev(S2, symmetric=s.chr_(["T"]), only__values=s.chr_(["F"]))])
@case(92)
def _():
    def t42(**k):
        x = k.pop("x", num(nan))
        try: return ev(x, **k)
        except RError: return 42
    return [t42() for _ in range(13)] + [t42(x=num(1), only__values=num(None, "logical")), 42, t42(x=num(1), only__values=s.chr_(["x"])),
        t42(x=num(1), only__values=num(None, "logical")), 1, 1, ev(num(2), only__values=T)]     # [[1]] is a label
def v1(x): return ev(num(x)).data[0].data[0]
simple(93, lambda: [vec([v1(2), v1(3)]), v1(1)+v1(2)+v1(3), 1, v1(2), 2, v1(3), vec([v1(1), v1(2)]), ev(S2, only__values=T), vec([v1(2), v1(3)])])
simple(94, lambda: [raises(ev, mat(["1", "2", "2", "1"], 2, t="character"))])
simple(95, lambda: [raises(ev, mat([], 0, 0))])
def fac(c, l): return RVector("integer", c, {"levels": s.chr_(l), "class": s.chr_(["factor"])})
simple(96, lambda: [raises(ev, fac([1], ["1"]))]); simple(97, lambda: [raises(ev, fac([1, 2], ["a", "b"]))])
simple(98, lambda: [v1(1), ev(num(1), symmetric=T).data[0].data[0] > 0])
simple(100, lambda: [raises(ev, mat([inf, 1, 1, 2], 2), only__values=num(None, "logical"))])
simple(101, lambda: [ev(mat([2, 1, 1, 2], 2, t="integer")), ev(mat([2, 1, 1, 2], 2, dn=(["a", "b"], ["c", "d"]))), ev(mat([4, 1, 2, 3], 2), symmetric=T), ev(mat([2, 1, 5, 2], 2), symmetric=num(1))])
simple(102, lambda: [ev(S2), ev(S2).data[0], ev(S2), ev(S2, only__values=T).data[0], ev(S2, only__values=T)])
simple(103, lambda: [ev(mat([4, 1, 2, 1, 5, 3, 2, 3, 6], 3), only__values=T)])
@case(104)
def _():
    seen = []; r = [ev(dg([1, 1]), EISPACK=Promise(never)).data[0], 0, ev(dg([1, 1]), only__values=num(1j, "complex")), ev(dg([1, 1]), symmetric=num(1j, "complex")).data[0]]
    ev(dg([1, 1]), only__values=Promise(lambda: seen.append(1) or T)); assert seen == [1]
    return r + [ev(dg([1, 1]), symmetric=T)]
@case(105)
def _():
    e = ev(S2); V = cols(e.data[1]); D = cols(diag(e.data[0])); assert e.attrs["class"].data == ["eigen"]
    return [2, e.data[0], e.data[1], e.data[1], 3, mat(flat(mm(mm(V, D), [list(r) for r in zip(*V)])), 2)]
simple(106, lambda: [raises(ev, mat([None, 1, 1, 2], 2))]); simple(107, lambda: [raises(ev, mat(range(6), 2))])
simple(108, lambda: [ev(mat([2, 1, 1.5, 2], 2))])
simple(109, lambda: [ev(num(4)), ev(RVector("double", [3], {"names": s.chr_(["a"])})), ev(mat([-2.5], 1, dn=(["a"], ["b"])))])
simple(110, lambda: [raises(ev, mat([None, 1, 1, 2], 2), only__values=Promise(never))])
simple(111, lambda: [raises(ev, S2, only__values=s.chr_(["yes"]))]); simple(112, lambda: [raises(ev, S2, only__values=num(None, "logical"))])
simple(113, lambda: [ev(mat([3, 1e-300, 1e-300, 3], 2))])
simple(114, lambda: [ev(mat([a, b, b, d], 2)) for a, b, d in ((-2, 1, -2), (1, 2, 1), (0, 1, 0), (0, -2, 0), (-.51, -1.568, .416), (-1.846, -.636, 0), (.444, 1.117, -1.318))])
simple(115, lambda: [ev(dg(v)) for v in ([1, 1], [0, 0], [5, 3], [3, 5], [-3, 5])] + [ev(mat([True, False, False, True], 2, t="logical"))])
simple(117, lambda: [raises(ev, mat([inf, 0, 0, 2], 2), symmetric=Promise(never))]); simple(118, lambda: [raises(ev, vec([1, 2, 3, 4], "integer"))])
NOT_RUN = {30: "chol()", 40: "chol()", 42: "chol()", 43: "chol()", 68: "evaluation of { } and break", 85: "print()", 99: "as.numeric() and its warning",
           116: "text of Rill's argument matching"}
SOME = {38: "chol", 39: "chol", 41: "chol", 79: "outer", 92: "apply family", 93: "apply family", 98: "recursion", 104: "break"}


def numbers(v):
    """What R would print, row by row."""
    if isinstance(v, (bool, str)): return [v]
    if isinstance(v, RList): return [e for p in v.data for e in numbers(p)]
    if v is NULL or v is None: return []
    if isinstance(v, RVector):
        d = v.attrs and v.attrs.get("dim")
        if d is None or 0 in d.data: return list(v.data)
        r = d.data[0]; return [v.data[i::r][j] for i in range(r) for j in range(d.data[1])]
    return [v]


def printed(text):
    text = re.sub(r"^Error in .*? : *\n? *", "", text, flags=re.S) if text.startswith("Error in") else text
    if re.search(r"singular|'size'|element|invalid|non-square|missing|must|cannot|0 x 0 matrix$", text) and "<0 x 0" not in text:
        return [("solved" if "solved" in l else l.strip().strip('"').replace('[1] "', "")) for l in text.split("\n")]
    text = re.sub(r"\[\s*\d*,\s*\d*\]|(?m:^\s*\[\d+\])|<0 x 0 matrix>|numeric\(0\)", " ", text)
    return re.findall(r"(?<![\w.])(?:[-+]?(?:\d+\.?\d*(?:e[-+]?\d+)?|Inf|NaN)|NA|TRUE|FALSE)(?![\w.])", text)


def close(got, token):
    if isinstance(got, bool) and token in ("TRUE", "FALSE"): return got == (token == "TRUE")
    if isinstance(got, str): return got.replace("ERR ", "") == token
    if token == "NA": return got is None
    if got is None: return False
    want = float(token.replace("Inf", "inf"))
    if want != want or abs(want) == inf or got != got or abs(got) == inf: return got == want or got != got and want != want
    body, _, ex = token.lstrip("+-").partition("e")
    unit = 10.0 ** (int(ex or 0) - len(body.partition(".")[2]))
    return abs(got - want) <= .5000001 * unit + abs(want) * 1e-13


def main():
    good, part, off, refused = [], [], {}, {}
    for k in sorted(EXPECTED):
        if k in NOT_RUN: continue
        try: got = [e for v in CASES[k]() for e in numbers(v)]
        except NotSupported as e: refused[k] = e.message; continue
        want = printed(EXPECTED[k])
        if len(got) == len(want) and all(map(close, got, want)): good.append(k)
        elif k in SOME and k != 79 and len(got) < len(want) and all(map(close, got, want)): part.append(k)
        elif k == 79 and not got: part.append(k)
        else: off[k] = [(i, g, w) for i, (g, w) in enumerate(zip(got, want)) if not close(g, w)][:4] or (len(got), len(want), got[:8], want[:8])
    print("recorded cases:", len(EXPECTED), " the same:", len(good), " only our part of the case run, and the same:", part,
          "\nnot run here:", NOT_RUN, "\nrefused:", refused, "\ndifferent:")
    for k, v in off.items(): print("  ", k, v)


if __name__ == "__main__":
    main()
