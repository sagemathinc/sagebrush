# a matrix over SR with an RDF, CDF, RR or CC right-hand side, and check=False over a number field
def E(name, f):
    try: r = f(); print("%s | %s | %s" % (name, r, r.base_ring()))
    except Exception as e: print("%s | %s" % (name, type(e).__name__))
u = var("u"); S = matrix(SR, 2, [u, 1, 0, 2]); K = QuadraticField(2, "a"); a = K.gen(); L = QuadraticField(-1, "i"); i = L.gen()
for n, v in (("RDF 1 2", vector(RDF, [1, 2])), ("RDF .1 2.5", vector(RDF, [0.1, 2.5])), ("CDF", vector(CDF, [CDF(0, 1), 2])), ("RR", vector(RR, [1, 2.5])), ("CC", vector(CC, [CC(0, 1), 2])), ("QQ", vector(QQ, [1/2, 2]))):
    E(n + " right", lambda: S.solve_right(v)); E(n + " left", lambda: S.solve_left(v))
    E(n + " +", lambda: vector(SR, [u, 1]) + v)
for n, M in (("RDF", matrix(RDF, 2, [1, 2, 3, 4])), ("CDF", matrix(CDF, 2, [1, 2, 3, CDF(0, 1)])), ("RR", matrix(RR, 2, [1, 2, 3, 4]))):
    E(n + " change_ring", lambda: M.change_ring(SR).rows()[0]); E(n + " solve_right matrix", lambda: S.solve_right(M).row(0))
for n, M in (("QQ", matrix(QQ, 2, [1, 2, 2, 4])), ("ZZ", matrix(ZZ, 2, [1, 2, 2, 4])), ("3x2", matrix(QQ, 3, 2, [1, 0, 0, 1, 1, 1])), ("zero", matrix(QQ, 2, 2, 0))):
    for m, v in (("K 1 1", vector(K, [1]*M.nrows())), ("K a 1", vector(K, [a, 1, 0][:M.nrows()])), ("K a 2a", vector(K, [a, 2*a, 3*a][:M.nrows()])), ("L i 2i", vector(L, [i, 2*i, 0][:M.nrows()]))):
        for c in (True, False): E("%s %s check=%s" % (n, m, c), lambda: M.solve_right(v, check=c)); E("%s %s left check=%s" % (n, m, c), lambda: M.transpose().solve_left(v, check=c))
