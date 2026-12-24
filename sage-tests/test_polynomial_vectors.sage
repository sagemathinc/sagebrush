# Vectors of polynomials, fractions and power series: assignment, constants beside other rings, stack and augment,
# number fields beside real matrices, and a series times a rational vector, as in Sage 10.10.
def run(name, f):
    try:
        r = str(f())
    except Exception as e:
        r = type(e).__name__
    print(name + " => " + r.replace("\n", " / "))


def put(v, i, x):
    v[i] = x
    return v


# the HOLD's rows
for n, k in (("GF7", GF(7)), ("GF4", GF(4, 'z2')), ("Z6", Zmod(6)), ("QQ", QQ), ("ZZ", ZZ)):
    X = k['x'].gen()
    run("1a " + n, lambda: put(vector([X + 1, X.parent()(1)]), 1, X))
    run("1i " + n, lambda: put(vector([X + 1, X.parent()(1)]), 1, 3))
    run("1s " + n, lambda: put(vector([X + 1, X.parent()(1)]), slice(0, 2), [X, 2]))
R2 = GF(2)['x']; x2 = R2.gen()
def loop():
    v = vector(R2, [0, 0, 0])
    for i in range(3):
        v[i] = x2^i
    return v
run("1b", loop)
R5 = GF(5)['x,y']; x5, y5 = R5.gens()
run("1c", lambda: put(vector(R5, [0, 0]), 0, x5*y5))
QXY = QQ['x,y']; qx, qy = QXY.gens()
run("1d", lambda: put(vector([1/qx, qy]), 1, 1/qy))
S = QQ[['t']]; t = S.gen()
run("1e", lambda: put(vector([1 + t, S(1)]), 1, t^2))
R = QQ['x']; x = R.gen()
run("1f", lambda: put(vector(R, [x, x^2]), 0, x + 1)[0].degree())
run("1g", lambda: put(vector(R, [x, x^2]), 0, x^2 - 1)[0] % (x + 2))
K = QuadraticField(2, 'a'); a = K.gen(); kx = K['x'].gen()
run("1h", lambda: put(vector([kx, K['x'](1)]), 1, a*kx + 1))
R7 = GF(7)['x']; v = vector(R7, [1, 2]); M7 = matrix(GF(7), [[1, 2], [3, 5]])
run("2a", lambda: v == vector(GF(7), [1, 2]))
run("2a'", lambda: vector(GF(7), [1, 2]) == v)
run("2b", lambda: v - vector(GF(7), [1, 1]))
run("2b'", lambda: vector(GF(7), [1, 1]) + v)
run("2c", lambda: v*vector(GF(7), [3, 4]))
run("2d", lambda: M7*v)
run("2e", lambda: v*M7)
w = vector(R, [1, 2]); A = matrix(QQ, [[1, 2], [3, 5]])
run("2f", lambda: A.solve_right(w))
run("2g", lambda: matrix(RR, [[1, 2], [3, 5]])*w)
run("2h", lambda: w*AA(sqrt(3)))
run("2h'", lambda: AA(sqrt(3))*w)
run("2i", lambda: w in w.parent())
run("3a", lambda: matrix([[1/qx, 1], [2, 1/qy]]).augment(vector([qx, qy])).list())
run("3b", lambda: matrix([[qx, 1], [2, qy]]).stack(vector(QQ['x'], [1, 2])).list())
zx, zy = ZZ['x,y'].gens()
run("3c", lambda: matrix([[zx, 1], [2, zy]]).stack(vector([qx/2, qy])).list())
run("3d", lambda: A.stack(vector(S, [1, 2])).list())
run("4a", lambda: matrix([[a, 1]]) == matrix(RR, [[1.5, 1]]))
run("4a'", lambda: matrix([[a, 1]]) == matrix(RDF, [[1.5, 1]]))
run("4a''", lambda: matrix(CC, [[1.5, 1]]) == matrix([[a, 1]]))
run("4c", lambda: matrix([[CyclotomicField(5).gen(), 1]]) == matrix(RR, [[1.5, 1]]))
run("4b", lambda: matrix([[a, 1]]).change_ring(K['x']).list())
T = ZZ[['t']]; tz = T.gen()
run("5a", lambda: (1 + tz)*vector([1/2, 1]))
run("5b", lambda: tz*vector([1/3, 1/2, 1]))
run("5c", lambda: (1 + tz)*vector([2, 1]))
run("5d", lambda: vector([1/2, 1])*(1 + tz))
# constants of a polynomial ring beside rings it doesn't meet, entries converted from other rings, membership
F = R.fraction_field(); g = GF(7)['x'].gen()
run("6a", lambda: vector(F, [1, 2])*GF(7)(3))
run("6b", lambda: vector(F, [1, 2])*(g + 1))
run("6c", lambda: vector(F, [1, 2]) == vector(SR, [1, 2]))
run("6d", lambda: vector(QXY, [1, 2])*RDF(1.5))
run("6e", lambda: vector(QQ, [1, 2])*g)
run("7a", lambda: put(vector([x, x + 1]), 1, GF(7)(3)))
run("7b", lambda: put(vector([x, x + 1]), 1, g + 5))
run("7c", lambda: put(vector([x, x + 1]), 1, 1/x))
run("7d", lambda: put(vector([zx, zy]), 1, qx/2))
run("7e", lambda: matrix([[x, 1], [2, x]]).augment(vector(GF(7), [1, 2])).list())
run("8a", lambda: [vector(R, [1, 2]) in vector([k(1), k(2)]).parent() for k in (ZZ, QQ, GF(7), RR, QQbar, SR, ZZ['x'], F)])
run("8b", lambda: [vector([x, 1]) in vector([k.gen(), k(1)]).parent() for k in (ZZ['x'], R, F, g.parent())])
run("8c", lambda: vector([QQ(1), QQ(2)])[1].parent())
