# (vectors over series beside other vectors, both ways round: #23518's review)
def rows(u, v):
    return ''.join(str(b)[0] for b in (u == v, v == u, u != v, v != u))

for F in (GF(5), GF(2), Zmod(6), GF(4, 'a'), QQ):
    L = LaurentSeriesRing(F, 't'); t = L.gen()
    print(F, [rows(vector(e), vector(L, e)) for e in ([t, 1], [t, 2], [1, t], [t, t], [t + 1, 3])], rows(vector([t, 1]), vector(L, [1, t])))

K = QuadraticField(2)
for F in (K, RR, CC, RDF, CDF, QQbar, RealField(100), RIF):
    for B in (QQ, ZZ, K):
        print(F, '|', B, [rows(vector(F, [1, 2]), vector(R(B, 't'), e)) for R in (LaurentSeriesRing, PowerSeriesRing) for e in ([1, 2], [1, 3], [0, 0])])
print([rows(vector(RIF, [1, 2]), vector(LaurentSeriesRing(B, 't'), [1, 2])) for B in (RR, RDF, CC)])
