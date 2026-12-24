# The entries of a matrix over the symbolic ring are symbolic, constants too, as in Sage 10.10.
def T(n, f):
    try: print(n, '|', f())
    except Exception as e: print(n, '|', type(e).__name__)
var('x')
def S(m): return [(e, parent(e) is SR, e.diff(x), e.subs(x=2), e.degree(x) if e else None, e.variables(), bool(e.full_simplify() == e)) for e in m]
A = matrix(SR, [[x, 1], [x^2, 2]]); K = QuadraticField(2, 'a')
B = matrix(SR, 2, 2); B[0,0] = 1; B[1,0] = 1/2; B[1,1] = x
C = matrix(SR, 2, 2); C[0] = [3, x]; C[:,1] = matrix(SR, [[5], [1/3]])
M = dict(A=A, B=B, C=C, flat=matrix(SR, 2, 2, [1, 2, 3, 4]), half=matrix(SR, [[1/2, x]]), ints=matrix(SR, [[1, 2], [2, -1]]), dic=matrix(SR, 2, 2, {(0,1): 1, (1,0): x}), fun=matrix(SR, 2, 2, lambda i, j: i + j),
    scalar=matrix(SR, 2, 2, 3), real=matrix(SR, [[1.5, 2]]), field=matrix(SR, [[K.gen(), 1]]), poly=matrix(SR, [[QQ['x'].gen(), 1]]), fromQQ=matrix(SR, matrix(QQ, [[1/2, 1]])), text=matrix(SR, [['1', 'x+1']]),
    cr=matrix(QQ, [[1/2, 1]]).change_ring(SR), space=MatrixSpace(SR, 2)([1, x, 0, 2]), alg=matrix(SR, [[AA(2), 1]]), nrows=matrix(SR, 2, [1, 2, x, 0]))
for n, m in M.items():
    T((n, 'entries'), lambda: S(m.list())); T((n, 'row'), lambda: S(m.row(0))); T((n, 'column'), lambda: S(m.column(1))); T((n, 'item'), lambda: S(m[0])); T((n, 'transpose'), lambda: S(m.transpose().list()))
    T((n, 'sum'), lambda: S((m + m).list())); T((n, 'minus'), lambda: S((-m).list())); T((n, 'twice'), lambda: S((2*m).list())); T((n, 'times x'), lambda: S((x*m).list())); T((n, 'slice'), lambda: S(m[:, 0].list())); T((n, 'stack'), lambda: S(m.stack(m).list()))
    T((n, 'augment'), lambda: S(m.augment(m).list())); T((n, 'copy'), lambda: S(copy(m).list())); T((n, 'gram'), lambda: S((m * m.transpose()).list())); T((n, 'print'), lambda: '%s %s' % (m, m.base_ring()))
for n in ('A', 'B', 'C', 'flat', 'ints', 'scalar'):
    m = M[n]; T((n, 'square'), lambda: S((m*m).list())); T((n, 'det'), lambda: S([m.det(), m.trace()])); T((n, 'shift'), lambda: S((m + 1).list()))
for n, v in (('v1', vector(SR, [1, x])), ('v2', vector(SR, [1/2, 2])), ('v5', A*vector([1, 2])), ('v6', vector(SR, [1, 2]) + vector([1, 1]))): T(n, lambda: S(v))
