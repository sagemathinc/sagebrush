# Matrices over SR (lane 4b): sagebrush-only checks of the guards .  No Sage counterpart: the .out is ours, each line a structural fact.  Spies make a
# helper that must not be reached raise; boundary pairs use stub matrices (only their shape), never a
# large allocation.  One statement per line; an error prints as its type (and which guard, where it matters).
import sys
# T8: ZZ/QQ matrix work leaves the SR module unloaded; the first SR operation loads it
A = matrix(ZZ, [[1, 2], [3, 4]]); A.det(), A.rank(), matrix(QQ, [[1, 2], [3, 5]]).inverse(), A.echelon_form()
print('_sage_matrix_sr' in sys.modules)
matrix(SR, [[x, 1], [1, x]]).rank()
print('_sage_matrix_sr' in sys.modules)
import _sage_matrix_sr as S
import _sage_ffmat as FM
FM._heap_limit = lambda: 4 * 134348800
class Stub:
    def __init__(self, m, n):
        # (rows only for a small stub: a large one must be refused before its rows are read)
        self.m, self.n, self._poly = m, n, None
        self._rows = [[0] * n for _ in range(m)] if m * n <= 64 else None
    def nrows(self):
        return self.m
    def ncols(self):
        return self.n
def which(f):
    try:
        f()
        return 'ok'
    except Exception as e:
        t = type(e).__name__
        s = str(e)
        return t + (' symbolic' if 'symbolic' in s else ' shape' if 'matrix' in s else ' other') if t == 'SagebrushMemoryError' else t
def spied(name, f):
    orig = getattr(S, name)
    def boom(*a, **k):
        raise RuntimeError('reached ' + name)
    setattr(S, name, boom)
    try:
        return which(f)
    finally:
        setattr(S, name, orig)
def limited(chars, f):
    orig = S._SR_MAX_CHARS
    S._SR_MAX_CHARS = chars
    try:
        return which(f)
    finally:
        S._SR_MAX_CHARS = orig
# (S._la gives the module of the algorithms: with it spied, nothing is computed)
# no limit on the size of a matrix but its number of entries and the length of the entries
d = lambda n, e: matrix(SR, n, n, lambda i, j: e if i == j else 0)
print(d(17, sqrt(2)).rank(), d(17, x).rref().rank(), d(9, sqrt(2)).inverse()[8, 8], d(12, x).det(), d(9, x).solve_right(matrix(SR, 9, 9, lambda i, j: 1))[0, 8])
# _shape on the inverse's n x 2n workspace, before anything: n = 1449 is past the allowance, 1448 is within it
print(spied('_la', lambda: S.inverse(Stub(1449, 1449))))
print(spied('_series_inexact', lambda: S.inverse(Stub(1448, 1448))))
# solve: _shape(m, n + k), then _shape(n, k), before the workspace (one row; a vector, k = 1)
print(spied('_entry_rows', lambda: S.solve_right(Stub(1, 4198398), vector([1]))))
print(spied('_la', lambda: S.solve_right(Stub(1, 15), vector([1]))))
print(spied('_entry_rows', lambda: S.solve_right(Stub(1, 2048), matrix(SR, 1, 2049, 0))))
# kernels: degree-zero spaces return early; the whole space is refused by _shape first
print(spied('_la', lambda: matrix(SR, 0, 100000, []).right_kernel()))
print(spied('_la', lambda: matrix(SR, 100000, 0, []).left_kernel()))
print(which(lambda: matrix(SR, 100000, 0, []).right_kernel().degree()))
print(which(lambda: matrix(SR, 0, 100000, []).left_kernel().degree()))
print(spied('_la', lambda: matrix(SR, 100000, 0, []).right_kernel()))
print(spied('_la', lambda: matrix(SR, 0, 2048, []).right_kernel()))
print(spied('_la', lambda: matrix(SR, 0, 2049, []).right_kernel()))
print(which(lambda: matrix(SR, 0, 20, []).right_kernel().dimension()))
# jacobian: _shape(functions, variables) before any derivative
print(spied('_derivative', lambda: S.jacobian([x] * 2049, [x] * 2048)))
print(spied('_derivative', lambda: S.jacobian([x] * 2048, [x] * 2048)))
# the expression-size check after each step (the measure: the engine strings' total length)
M = matrix([[x, 1, 2], [3, x, 4], [5, 6, x]])
size = lambda a: sum(S._chars(e) for r in a._rows for e in r)  # (as they are stored: list() has the elements of SR)
print(S._SR_MAX_CHARS, size(M))
for f in ('echelon_form', 'inverse', 'det', 'charpoly', 'adjugate', 'rank', 'pivots', 'right_kernel', 'left_kernel'):
    print(f, limited(size(M) // 2, lambda: getattr(M, f)()), limited(10**6, lambda: getattr(M, f)()))
print('solve_right', limited(size(M), lambda: M.solve_right(vector(SR, [1, 2, 3]))), limited(10**6, lambda: M.solve_right(vector(SR, [1, 2, 3]))))
# a generic matrix whose inverse is too long ends with the memory guard's error
print(which(lambda: matrix(SR, 9, 9, lambda i, j: SR.var('m%d%d' % (i, j))).inverse()))
# an error or an interrupt in the zero test is not taken for an answer
def raising(exc, f):
    orig = S._Entries._nonzero_at
    def spy(*a):
        raise exc
    S._Entries._nonzero_at = spy
    try:
        f()
        return 'ok'
    except BaseException as e:
        return type(e).__name__
    finally:
        S._Entries._nonzero_at = orig
print(raising(S._memory_error('a spy', 2, 1), lambda: matrix([[sin(x)*cos(x)]]).rank()))
print(raising(KeyboardInterrupt(), lambda: matrix([[sin(x)*cos(x)]]).rank()))
# what the zero test decides: False, True or None
def val(f):
    try:
        return str(f())
    except Exception as e:
        return type(e).__name__
var('a b y t')
def zero(e):
    return S._Entries([e]).is_zero(e)
u, v = function('u'), function('v')
print('not zero:', [zero(e) for e in [x, x - 1, sin(x)*cos(x), sqrt(x) - 1, abs(x) + 1, sqrt(x^2) + 1, sin(0.1*x)*cos(x), x^a - x^b, erf(x) - x, zeta(x) - 1, factorial(x) - x, u(x), u(x) - v(x), u(x) - u(x + 1), diff(u(x), x) - u(x), log(2) + sqrt(3) - pi, function('F3:sin1{')(x), function('ééé')(sin(x))]])
print('zero:', [zero(e) for e in [(x + 1)^2 - x^2 - 2*x - 1, sin(x)^2 + cos(x)^2 - 1, sin(2*x) - 2*sin(x)*cos(x), sqrt(2)*sqrt(3) - sqrt(6), exp(x)*exp(-x) - 1, u(x)*(x + 1) - x*u(x) - u(x), u(x) - u(x + sin(x)^2 + cos(x)^2 - 1)]])
O = (sqrt(2) + sqrt(3))^2 - 5 - 2*sqrt(6)   # (0, and rounding noise in decimals)
print('not zero, a function without an enclosure:', [zero(e) for e in [erf(x), erf(10^-12*x), erf(x) + 1, x*erf(x)^2, erf(sqrt(2) - 1), zeta(x + sin(x)), zeta(erf(x) + 3) + x, erf(10^20*x), gamma(I + x)]])
print('undecided, noise inside one:', [zero(e) for e in [erf(10^20*O), erf(10^20*(sin(x)^2 + cos(x)^2 - 1) + O), x*erf(10^20*O), erf(erf(10^20*O)), zeta(O - 2), erf(x + O) - erf(x), 1 - erf(x) - 1 + erf(x + O), erf(x) + erf(-x), erf(10^20*sin(10^20*pi + O))]])
# (Z is pi^2/6, so all of these are 0; sin, cos and tan have an enclosure, zeta(2*W) has none)
W = sin(1)^2 + cos(1)^2; Z = zeta(2*W); T = sin(6*10^12*Z/pi)
print('magnified noise is not nonzero:', [zero(e) is not False for e in [T, sin(6*10^9*Z/pi), sin(6*10^20*Z/pi), cos(6*10^12*Z/pi) - 1, x*T, tan(6*10^14*Z/pi), sin(6*10^12*Z/pi + x) - sin(x), sin(10^12*pi*erf(x)/erf(x*W)), erf(T), erf(10^20*T^2), sgn(T)^2, erf(10^9*T^2), Z - pi^2/6, abs(Z - pi^2/6)]])
print('not zero:', [zero(e) for e in [sin(Z), cos(6*Z/pi) - 1, sin(erf(x)) - x, exp(zeta(x + 2)), erf(x)^2 + erf(x) - 1, log(2 + zeta(3)), erf(x)*zeta(x + 2) - 10^-6]])
print(val(lambda: matrix(SR, [[erf(10^20*O)]]).rank()), val(lambda: ~matrix(SR, [[erf(10^20*O), 1], [0, 1]])))
print('undecided:', [zero(e) for e in [sqrt(x^2) - x, abs(x) - x, sqrt(x^2) + x, abs(x) + x, abs(a*b) - a*b, sqrt((a - b)^2) - a + b, 4^x - 2^(2*x), log(x*y) - log(x) - log(y), arctan(x) + arctan(1/x) - pi/2, SR(oo)]])
# jacobian and gradient read their inputs bounded and check the size before any derivative (audit B1409, the first review's #3, #4):
# with an allowance of 16 entries, a callable vector of 4 components in 3 variables is refused with no derivative taken, a gradient
# of 50 variables after reading 17, and one whose second variable is not one stops there
from _sage_expr import Expression as _E
x, y = var('x y')
V4, X3, F1 = vector([x]*4).function(x), [x]*3, x.function(x)
_diff, _n = _E.diff, [0]
def _spy(self, *a, **k):
    _n[0] += 1
    return _diff(self, *a, **k)
_E.diff = _spy
def reading(items, n):
    for v in items:
        n[0] += 1
        yield v
FM._heap_limit = lambda: 4 * 512
print(which(lambda: jacobian(V4, X3)), _n[0])
_r = [0]
print(which(lambda: F1.gradient(reading([x]*50, _r))), _r[0])
_r = [0]
print(which(lambda: F1.gradient(reading([x, x + y] + [x]*20, _r))), _r[0])
FM._heap_limit = lambda: 4 * 134348800
_E.diff = _diff
_n[0] = 0
print(jacobian(V4, X3).dimensions(), len(F1.gradient(reading([x]*50, [0]))))
# Codex's review of the rewrite: a kernel's basis is admitted before it is built, a float adjugate has the cofactors, all signs are tried
FM._heap_limit = lambda: 4 * 512
R8 = matrix(SR, 1, 8, [1]*8)
print(which(lambda: R8.right_kernel().dimension()), which(lambda: R8.right_kernel(basis='pivot').dimension()), which(lambda: R8.transpose().left_kernel().dimension()))
FM._heap_limit = lambda: 4 * 134348800
D = matrix(SR, [[10.0^20, 0], [0, 1]]); print(D.adjugate()[0, 0], bool((D*D.adjugate())[0, 0] == 10^20))
def cofactors(M):
    n = M.nrows(); rest = lambda i: [k for k in range(n) if k != i]
    return bool(max(abs(SR(M.adjugate()[i, j] - (-1)^(i + j)*M.matrix_from_rows_and_columns(rest(j), rest(i)).det()).subs(x=1, y=2)) for i in range(n) for j in range(n)) == 0)
print([cofactors(M) for M in (D, matrix(SR, 3, 3, [1e20, 1, 2, 3, 1, 5, 6, 7, 1]), matrix(SR, 3, 3, [x, 1e18, 2, 3.0, 1, 5, 6, y, 1]), matrix(SR, 4, 4, lambda i, j: 10.0^(5*i) if i == j else 1))], val(lambda: matrix(SR, 6, 6, lambda i, j: 1.5*x^i + j).adjugate().nrows()), val(lambda: matrix(SR, 7, 7, lambda i, j: 1.5*x^i + j).adjugate()))
c, s = SR.var('c'), [SR.var('s%d' % i) for i in range(12)]
print([val(lambda: matrix(SR, [[e]]).rank()) for e in (abs(a) + abs(b) + abs(c) + abs(x) + abs(y) + a + b - c - x - y, sum(abs(v) for v in s[:10]) - sum(s[:9]) + s[9], sum(sqrt(v) for v in s), abs(u(x)) + u(x), abs(u(x)) + 1)])
# floats whose digits decide: neither a pivot nor zero
print([zero(e) for e in [sin(0.1*x) - sin(x/10), exp(0.3*x) - exp(0.1*x)^3, sin(1.0*x) - sin(x), x*1.0000000000001 - x, x - 0.1, sqrt(x) - 1.5, abs(1.0*x) - abs(x)]])
# the answer by determinants and the cofactors of floats are charged together; a space with a user basis is pickled
Q = matrix(SR, 4, 4, lambda i, j: abs(a) + (-1)^i*a if j == 0 else SR.var('m%d%d' % (i, j)))
R40 = matrix(SR, 4, 40, lambda i, j: i + j + 1)
_limit, S._SR_MAX_CHARS = S._SR_MAX_CHARS, 40000
print(which(lambda: Q.solve_right(R40)), Q.solve_right(R40[:, :1]).dimensions())
S._SR_MAX_CHARS = 108
print(which(lambda: matrix(SR, 3, 3, lambda i, j: x + 1.5 if i == j else y).adjugate()))
S._SR_MAX_CHARS = _limit
import pickle, copy
for K in (matrix(SR, [[1, 2, 3]]).right_kernel(basis='pivot'), matrix(SR, [[x, y, 1]]).right_kernel(basis='pivot')):
    L = pickle.loads(pickle.dumps(K)); print(L == K, hash(L) == hash(K), repr(L) == repr(K), copy.copy(K) == K, copy.deepcopy(K) == K)
# floats whose rows have different units: the coefficients are those of the exact matrix, rounded once
def coefficients(L):
    p = matrix(SR, L).charpoly('t').list(); q = matrix(QQ, [[QQ(RR(e).exact_rational()) for e in r] for r in L]).charpoly('t').list()
    return all(abs(RR(u) - RR(v)) <= 1e-15*abs(RR(v)) for u, v in zip(p, q)) and len(p) == len(q)
U = [[900.0, 900.0, 400.0, 800.0, 500.0], [0.7, 0.9, 0.6, 0.5, 0.9], [500000.0, 800000.0, 900000.0, 300000.0, 600000.0], [0.8, 0.7, 0.9, 0.9, 0.5], [0.4, 0.1, 0.1, 0.5, 0.4]]
A = matrix(SR, U); print(coefficients(U), A.charpoly('t')[0], A.det())
A[0, 0] = 900.0*x; print(A.charpoly('t')[0], bool(abs(A.charpoly('t')[0].subs(x=1) + 7840000) < 1e-6))
U = [[(i + 2)^(j + 1) % 13 * [10.0^5, 1.0, 10.0^-3, 100.0][i % 4] for j in range(11)] for i in range(11)]
d = matrix(SR, U).det(); q = matrix(QQ, [[QQ(RR(e).exact_rational()) for e in r] for r in U]).det()
print(coefficients(U), q != 0, bool(abs(RR(d) - RR(q)) <= 1e-15*abs(RR(q))))
A = matrix(SR, U); A[0, 0] += y; print(bool(abs(RR(A.det().subs(y=0)) - RR(q)) <= 1e-15*abs(RR(q))))
print(matrix(SR, 2, 2, [RealField(100)(1/3)*x, 1.5, y, 1]).charpoly('t'), matrix(SR, 2, 2, [0.1*x + 2*y, 1.5, 1.0*I, 3 + 0.5*I]).charpoly('t'))
