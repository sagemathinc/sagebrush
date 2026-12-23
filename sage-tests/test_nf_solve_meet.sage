# M*x = b and x*M = b over the ring where M and b meet
K.<a> = QuadraticField(2); M = matrix(K, [[a, 1], [0, 2]]); b = vector([1, sqrt(2)])
print(M.solve_right(b), M.solve_right(b).parent())
print(M.solve_left(b), M.solve_left(b).parent())
# a scalar of the number field beside vectors over AA and QQbar
print(vector(AA, [1, 2])*a, a*vector(AA, [1, 2]), vector(AA, [1, 2])/a, (vector(AA, [1, 2])*a).base_ring())
print(vector(QQbar, [1, 2])*a, (a*vector(QQbar, [1, 2])).base_ring())
# a scalar of QQbar beside vectors and matrices over RDF and RR
j = QQbar(-1).sqrt(); r2 = QQbar(2).sqrt()
for R in (RDF, RealField(40)):
    v = vector(R, [1, 2]); D = matrix(R, [[1, 2], [3, 5]])
    print(v*j, j*v, v/j, D*j, j*D, D/j, (v*r2).base_ring(), (r2*D).base_ring(), (v*AA(2)).base_ring())

def r(n, f):
    try:
        z = f(); print(n, "|", repr(z).replace("\n", " / "), "|", z.base_ring())
    except Exception as e:
        print(n, "|", type(e).__name__)

def ring(n, f):
    try:
        print(n, "|", f().base_ring())
    except Exception as e:
        print(n, "|", type(e).__name__)

L.<b> = QuadraticField(3); C = CyclotomicField(4); i = C.gen(); N.<n> = NumberField(polygen(QQ)^2 - 7)
B = {'ZZ': (ZZ, 1), 'QQ': (QQ, 1/2), 'K': (K, a), 'L': (L, b), 'C': (C, i), 'N': (N, n), 'SR': (SR, SR(2).sqrt()), 'AA': (AA, AA(2).sqrt()), 'QQb': (QQbar, QQbar(-1).sqrt()), 'RR': (RealField(40), RealField(40)(1.5)), 'RDF': (RDF, RDF(1.5)), 'GF': (GF(7), GF(7)(3))}
for m, (R, e) in B.items():
    M = matrix(R, [[1, 2], [3, e]]); W = matrix(R, [[1, 2, 3], [3, e, 1]]); T = matrix(R, [[1, 2], [3, e], [4, 2 + e]])
    for v, (S, f) in B.items():
        if m == v or not {m, v} & {'K', 'L', 'C', 'N', 'SR', 'AA', 'QQb'} or m in ('C', 'QQb', 'N') and v in ('RR', 'RDF'):
            continue
        # (rational right-hand sides over fields that do not meet: see the deviations file)
        apart = {m, v} <= {'K', 'L', 'C', 'N'} or m == 'GF' or v == 'N' and m != 'SR' or (m, v) in (('N', 'SR'), ('AA', 'C'))
        w = vector(S, [1, f]); X = matrix(S, [[1, f], [0, 1]]); Y = matrix(S, [[1], [f]]); k = m + " " + v
        # (AA beside SR: the same numbers, printed otherwise)
        g = ring if {m, v} & {'RR', 'RDF'} or {m, v} == {'AA', 'SR'} else r
        g(k + " right", lambda: M.solve_right(w)); g(k + " left", lambda: M.solve_left(w))
        ring(k + " Mright", lambda: M.solve_right(X)); g(k + " Mleft", lambda: M.solve_left(X)); g(k + " M1", lambda: M.solve_right(Y))
        g(k + " wide", lambda: W.solve_right(w))
        if g is r:
            r(k + " tall", lambda: T.solve_right(vector(S, [1, f, 1 + f])))
            r(k + " none", lambda: T.solve_right(vector(S, [1, f, 1])))
        if not apart:
            ring(k + " zero", lambda: M.solve_right(vector(S, [0, 0])))
            g(k + " int", lambda: M.solve_right(vector(S, [2, 4])))
        g(k + " short", lambda: M.solve_right(vector(S, [1]))); g(k + " long", lambda: M.solve_left(matrix(S, [[1, 2, 3]])))
