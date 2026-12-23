# ideals in the local term orders: leading monomials, membership and dimension (review of #22911: in neglex a tail
# term of high degree was dropped although it is not in the ideal; one basis did not end)
for o in ("neglex", "negdegrevlex", "negdeglex"):
    R.<x,y> = PolynomialRing(QQ, order=o)
    for F in ([y^2 + y^3 - x, x^2], [x^2 + y^3, x*y - y^4], [x - x^2*y + y^2, y^3 - x^4], [x^3 - y^2 + x*y^2, x^2*y + y^3], [x + y, x - y + x^2*y]):
        I = R.ideal(F); G = I.groebner_basis()
        print(o, F, sorted(str(g.lm()) for g in G), [f in I for f in F], [m in I for m in (y^2 - x, x, y, x^2, y^2, x*y, y^3, x^3, y^4, x^2*y^2)], I.vector_space_dimension(), R.ideal(list(G)) == I)
    R.<x,y,z> = PolynomialRing(QQ, order=o)
    for F in ([x + x^2 + 2*x*y + y*z, y^3 + x*z^2, -x*y + 2*y^2 + z^2 - y^2*z], [y*z + x^3, 4*y, x + z + z^2], [x - y + z + y*z^2, y - x*y, z + 2*x*y], [x^2 - y*z, y^2 - x*z^2, z^2 - x*y + x^3]):
        I = R.ideal(F); G = I.groebner_basis()
        print(o, F, sorted(str(g.lm()) for g in G), [f in I for f in F], [m in I for m in (x, y, z, x^2, y^2, z^2, x*y*z, z^3, z^4, z^5, z^6, y^3 - z^2)], I.vector_space_dimension(), R.ideal(list(G)) == I)
