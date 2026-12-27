# `in` a polynomial ring, for polynomials over inexact fields from sparse and dense rings.
K.<a> = QuadraticField(2)
rings = [ZZ, QQ, RR, RDF, CC, CDF, RealField(100), K]
for A in (RR, RDF, CC, CDF, RealField(100)):
    for sparse in (True, False):
        s = PolynomialRing(A, 't', sparse=sparse).gen()
        print(s.parent())
        for f in (s, 2*s, s/2 + 1, s.parent()(3), s.parent()(1/4)):
            print([f in PolynomialRing(B, 't', sparse=b) for B in rings[:-1] for b in (True, False)])
        print([s in PolynomialRing(B, 't', sparse=b) for B in (K,) for b in (True, False)])
        print([2*s + 1 in B['t,u'] for B in (RR, RDF, CC, CDF, RealField(100))], [s in B['u,v'] for B in rings])
        print([f in B['u'] for B in (ZZ, QQ, RR) for f in (s, s + 1)], s.variables()[0] == s)
