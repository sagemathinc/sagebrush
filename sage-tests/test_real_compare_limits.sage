# Comparisons of real numbers at the ends of a double's exponent range, of
# decimal literals under directed rounding, and beside Python's fractions.
from fractions import Fraction
def show(n, h):
    try: print(n, h())
    except Exception as e: print(n, type(e).__name__)
for r in ("RNDN", "RNDU", "RNDD", "RNDZ"):
    R = RealField(53, rnd=r)
    for t in ("1.200000000000000", "0.1", "1.3", "0.1000000000000000000"):
        x = sage_eval(t); a = R(abs(x)); b = R(x)
        show(f"{r} {t}", lambda: (a == x, a < x, x > a, b == x, b < x, x > b, a == abs(x), a == -(-x), R(1)/10 == x))
F = Fraction(int(1), int(3))
for n, r in (("RF", RealField(100)(1)/3), ("R30", RealField(30)(1)/3), ("RR", RR(1)/3), ("RDF", RDF(1)/3), ("C", ComplexField(100)(1/3))):
    show("Fraction " + n, lambda: (r == F, F == r, r != F, F != r))
for m, q in enumerate((1/10^300, 10^301/3, 1/10^307, 10^308/3, 1/10^310, 1/3/10^320, 10^309/3, 2^-1074/3, 2^-1022/3, 10^400/3)):
    for n, K in (("RR", RR), ("RDF", RDF)):
        show(f"rational {m} {n}", lambda: (K(q) == q, q == K(q), q < K(q), q > K(q), K(q) < q, K(1) < q, q < K(1), K(0) == q, q == K(0), q > K(0)))
for p, r in ((30, "RNDN"), (30, "RNDU"), (100, "RNDN"), (100, "RNDU"), (100, "RNDD"), (100, "RNDZ")):
    R = RealField(p, rnd=r); u = R(2)^-1100; v = R(2)^1100; t = R(2)^1024*(1 - R(2)^-54)
    for n, K in (("RDF", RDF), ("float", float), ("RR", RR)):
        o = K(0); i = K("inf")
        show(f"{p} {r} {n}", lambda: (u == o, u > o, o == u, o < u, v == i, v < i, i == v, i > v, -v == -i, -v > -i, u == -o, t == i, u == K(5e-324), v > K(1e308), max(u, o) == u))
C = ComplexField(100); u = RealField(100)(2)^-1100; v = 1/u; z = C(u)
show("complex", lambda: (z == CDF(0), CDF(0) == z, z == complex(0), complex(0) == z, u == complex(0), complex(0) == u, u == CDF(0), CDF(0) == u))
show("complex i", lambda: (C(0, u) == CDF(0), CDF(0) == C(0, u), C(0, u) == RDF(0), C(0, u) == float(0), z == RDF(0), RDF(0) == z, z == float(0), z == RR(0)))
show("complex inf", lambda: (C(v) == RDF("inf"), C(v) == float("inf"), C(v) == CDF(RDF("inf"), 0), v == complex(float("inf"), 0)))
for m in (400, -400):
    for p in (24, 53, 80):
        a = RR(10)^m; b = RealField(p)(10)^m
        show(f"{m} {p}", lambda: (a == b, b == a, a < b, b < a, a > b, a != b, a <= b, a == 10^m))
d = 2^1048576
show("large", lambda: (RealField(100)(3) == (d+1)/d, RealField(100)(3) > (d+1)/d, C(3) == (d+1)/d, RR(1) == (d+1)/d))
