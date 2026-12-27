# Which vectors a subspace over SR has as members, and the parent of a multiple of a vector of a full subspace.
def t(f):
    try: return str(f())
    except Exception as e: return type(e).__name__
V = matrix(SR, 2, 2).right_kernel(); U = matrix(SR, [[1, 2]]).right_kernel(); b = U.basis()[0]
w = matrix(QQ, [[1, 2]]).right_kernel().basis()[0]
for R in [ZZ, QQ, AA, QQbar, RR, CC, RDF, CDF, QQ['t'], GF(5), Zmod(6), SR]:
    print(R, t(lambda: vector(R, [1, 1]) in V), t(lambda: vector(R, [2, -1]) in U), t(lambda: vector(R, [1, 1]) in U))
print(vector([1, 1]) in V, w in U, 0 in U, [2, -1] in U, b in U, 3*b in U, w/2 in U, matrix(QQ, [[1, 3]]).right_kernel().basis()[0] in U)
w = matrix(QQ, 2, 2).right_kernel().basis()[0]; u = matrix(QQ, [[1,2],[3,4]]).row_space().basis()[0]
print((w/2).parent() == QQ^2, (w/2).parent() != QQ^2, (w*(1/3)).parent() == QQ^2, (w/2 + vector(QQ, [1, 1])).parent() == (w/2).parent(), (u/2).parent() == QQ^2)
print(QQ^2 == (w/2).parent())
v = matrix(QQ, [[1, 2]]).right_kernel().basis()[0]
print((matrix(QQ, [[1, 1], [0, 1]])*v).parent() == QQ^2, (v/2).parent() == QQ^2, (v/2).parent() == matrix(QQ, [[1, 2]]).right_kernel())
# a matrix and a vector have no sum: the zero vector was taken for the scalar 0 (M + v was M)
def refused(f):
    try:
        return f()
    except TypeError:
        return 'TypeError'
for R in (ZZ, QQ, SR, GF(7), RDF):
    M = matrix(R, [[1, 2], [3, 4]])
    for v in (vector(R, [0, 0]), vector(R, [1, 2]), (QQ^2).zero(), M.row_space().zero() if R in (ZZ, QQ) else vector(ZZ, [0, 0])):
        print([refused(f) for f in (lambda: M + v, lambda: v + M, lambda: M - v, lambda: v - M)], M == v, v == 0)
