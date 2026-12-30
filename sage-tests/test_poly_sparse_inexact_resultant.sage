# Resultants of polynomials over ZZ and QQ with ones over real fields, from sparse and dense rings.
z = ZZ['t'].gen(); q = QQ['t'].gen()
for B in (RR, RDF, RealField(100)):
    for sparse in (True, False):
        s = PolynomialRing(B, 't', sparse=sparse).gen()
        print(s.parent())
        for f in (z + 4, q + 4/5, 2*z^2 - 1):
            print(f.resultant(s - 1), f.resultant(s^2 + 1/2), parent(f.resultant(s - 1)))
        try:
            (QQ['y'].gen() + 1).resultant(s - 1)
        except TypeError:
            print("TypeError")
