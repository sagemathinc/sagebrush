# Generated from ../test_embedded_field_numbers_better.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_5 = Integer(5); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_20 = Integer(20); _sage_const_53 = Integer(53); _sage_const_100 = Integer(100); _sage_const_200 = Integer(200); _sage_const_40 = Integer(40); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_0 = Integer(0); _sage_const_0p5 = RealNumber('0.5'); _sage_const_1p0 = RealNumber('1.0')# Values that are correctly rounded here and not in Sage 10.10 (test_embedded_field_numbers_better.deviations.md).
K = QuadraticField(_sage_const_5 , names=('a',)); (a,) = K._first_ngens(1); C = CyclotomicField(_sage_const_5 , names=('z',)); (z,) = C._first_ngens(1)

def nearest(v, u, p):
    """Whether v is a number of p bits nearest to the real algebraic number u, by exact comparison."""
    v = v.exact_rational()
    h = QQ(_sage_const_2 )**(floor(log(RR(abs(v)), _sage_const_2 )) + _sage_const_1  - p)/_sage_const_2 
    return bool(abs(QQbar(u) - v) <= h)

for p in (_sage_const_20 , _sage_const_53 , _sage_const_100 , _sage_const_200 ):
    R = RealField(p)
    for k in range(_sage_const_1 , _sage_const_40 ):
        u = a/k - _sage_const_1 
        assert nearest(R(u), AA(u), p), (p, k)
        w = ComplexField(p)(_sage_const_1  - k*z)
        assert nearest(w.real(), QQbar(_sage_const_1  - k*z).real(), p) and nearest(w.imag(), QQbar(_sage_const_1  - k*z).imag(), p), (p, k)
print(RealField(_sage_const_100 )(a/_sage_const_3  - _sage_const_1 ), RealField(_sage_const_100 )(a/_sage_const_3  - _sage_const_1 ) + RealField(_sage_const_100 )(_sage_const_1 /_sage_const_4 ))
print(ComplexField(_sage_const_100 )(_sage_const_1  - _sage_const_2 *z), CDF(_sage_const_1  - _sage_const_2 *z), CC(_sage_const_1  - _sage_const_2 *z))
r = z + _sage_const_1 /z
print(RR(r), RDF(r), float(r), CC(r), CDF(r), RealField(_sage_const_100 )(r), ComplexField(_sage_const_100 )(r).imag() == _sage_const_0 )
print(r.n(), r.n(_sage_const_100 ), parent(r.n()), r + _sage_const_0p5 , _sage_const_1 /(r + _sage_const_1p0 ))
print(r == RR(r), r == CC(r), CC(r) == r)
i4 = CyclotomicField(_sage_const_4 ).gen()
print(CC(i4), CDF(i4), complex(i4), i4.n(_sage_const_100 ), _sage_const_0p5 *i4, _sage_const_1 /(i4*_sage_const_1p0 ), i4 + RDF(_sage_const_0p5 ), i4 == CC(_sage_const_0 , _sage_const_1 ))