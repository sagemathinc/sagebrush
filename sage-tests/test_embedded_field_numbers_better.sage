# Values that are correctly rounded here and not in Sage 10.10 (test_embedded_field_numbers_better.deviations.md).
K.<a> = QuadraticField(5); C.<z> = CyclotomicField(5)

def nearest(v, u, p):
    """Whether v is a number of p bits nearest to the real algebraic number u, by exact comparison."""
    v = v.exact_rational()
    h = QQ(2)^(floor(log(RR(abs(v)), 2)) + 1 - p)/2
    return bool(abs(QQbar(u) - v) <= h)

for p in (20, 53, 100, 200):
    R = RealField(p)
    for k in range(1, 40):
        u = a/k - 1
        assert nearest(R(u), AA(u), p), (p, k)
        w = ComplexField(p)(1 - k*z)
        assert nearest(w.real(), QQbar(1 - k*z).real(), p) and nearest(w.imag(), QQbar(1 - k*z).imag(), p), (p, k)
print(RealField(100)(a/3 - 1), RealField(100)(a/3 - 1) + RealField(100)(1/4))
print(ComplexField(100)(1 - 2*z), CDF(1 - 2*z), CC(1 - 2*z))
r = z + 1/z
print(RR(r), RDF(r), float(r), CC(r), CDF(r), RealField(100)(r), ComplexField(100)(r).imag() == 0)
print(r.n(), r.n(100), parent(r.n()), r + 0.5, 1/(r + 1.0))
print(r == RR(r), r == CC(r), CC(r) == r)
i4 = CyclotomicField(4).gen()
print(CC(i4), CDF(i4), complex(i4), i4.n(100), 0.5*i4, 1/(i4*1.0), i4 + RDF(0.5), i4 == CC(0, 1))
