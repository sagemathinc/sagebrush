# augment and stack over the ring where the two base rings meet, for every
# pair of 12 rings (augmenting an integer matrix is in the deviations file)
L = [('ZZ', ZZ), ('QQ', QQ), ('SR', SR), ('AA', AA), ('QQbar', QQbar), ('RR', RR), ('RDF', RDF), ('CC', CC), ('CDF', CDF), ('R100', RealField(100)),
     ('GF5', GF(5)), ('Z10', Zmod(10))]
def show(f):
    try:
        m = f()
        return "%s %s %s" % (m.base_ring(), m.dimensions(), m.list())
    except TypeError:
        return "TypeError"
for n, R in L:
    for k, S in L:
        A = matrix(R, [[1, 2]]); B = matrix(S, [[3, 4]])
        print(n, k, "|", "-" if n == 'ZZ' and k != 'ZZ' else show(lambda: A.augment(B)), "|", show(lambda: A.stack(B)))
A = matrix(QQ, [[1/2, 1], [0, 3]])
print(show(lambda: A.augment(matrix(RR, [[2], [1/3]]))), show(lambda: A.stack(matrix(QQbar, [[I, 0]]))), show(lambda: A.augment(matrix(SR, [[pi], [1]]))))
print(show(lambda: A.augment(vector(RR, [1, 2]))), show(lambda: A.stack(vector(QQ, [1, 2]))), show(lambda: matrix(RDF, [[1], [2]]).augment(matrix(CDF, [[I], [1]]))))
for S in (RR, QQbar, SR, GF(7)):
    M = matrix(ZZ if S is GF(7) else QQ, [[1, 2]])
    print(M.stack(matrix(S, [[3, 4]]), subdivide=True))
    print(matrix(QQ, [[1], [2]]).augment(matrix(RR if S is GF(7) else S, [[3], [4]]), subdivide=True))
# polynomials and elements of a tower stay what they are
R.<x> = QQ[]; K.<a> = NumberField(polygen(QQ)^2 + 5); T.<b> = K.extension(polygen(K)^2 - 3)
for g in (x, b):
    P = matrix([[g, 1]])
    for Q in (matrix(QQ, [[2, 1/3]]), matrix(K, [[a, 1]])):
        S = P.stack(Q)
        print(P.augment(Q), Q.augment(P), S.list(), Q.stack(P).list())
    print(P.augment(matrix(ZZ, [[2, 3]])), P.stack(matrix(QQ, [[2, 1/3]]))[0, 0].parent() is g.parent())
print(matrix([[x, 1]]).stack(matrix(QQ, [[2, 1/3]])).det())
