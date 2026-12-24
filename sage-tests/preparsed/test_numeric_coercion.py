# Generated from ../test_numeric_coercion.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_8 = Integer(8); _sage_const_96 = Integer(96); _sage_const_80 = Integer(80); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_7 = Integer(7); _sage_const_110 = Integer(110); _sage_const_5 = Integer(5); _sage_const_4 = Integer(4); _sage_const_20 = Integer(20); _sage_const_90 = Integer(90); _sage_const_25 = Integer(25); _sage_const_11 = Integer(11); _sage_const_10 = Integer(10); _sage_const_100 = Integer(100); _sage_const_130 = Integer(130); _sage_const_6 = Integer(6); _sage_const_9 = Integer(9); _sage_const_1p7 = RealNumber('1.7'); _sage_const_2p2 = RealNumber('2.2'); _sage_const_1030 = Integer(1030); _sage_const_1100 = Integer(1100); _sage_const_54 = Integer(54); _sage_const_55 = Integer(55); _sage_const_70 = Integer(70); _sage_const_172 = Integer(172); _sage_const_256 = Integer(256); _sage_const_200 = Integer(200); _sage_const_60 = Integer(60); _sage_const_63 = Integer(63); _sage_const_64 = Integer(64); _sage_const_65 = Integer(65); _sage_const_128 = Integer(128); _sage_const_1p5 = RealNumber('1.5'); _sage_const_1p6 = RealNumber('1.6'); _sage_const_0p6 = RealNumber('0.6'); _sage_const_1p3 = RealNumber('1.3'); _sage_const_2p0000000000000000000 = RealNumber('2.0000000000000000000'); _sage_const_40 = Integer(40); _sage_const_53 = Integer(53); _sage_const_2p5 = RealNumber('2.5'); _sage_const_0p1 = RealNumber('0.1'); _sage_const_0p0 = RealNumber('0.0'); _sage_const_400 = Integer(400); _sage_const_300 = Integer(300)# Numeric parents and approximation, recorded with Sage 10.10.
import sys
sys.tracebacklimit = _sage_const_0 

def check(f, message=False):
    try:
        print(f())
    except Exception as exc:
        if message:
            print(type(exc).__name__, str(exc))
        else:
            print(type(exc).__name__)

# 1. Compare after converting to the field, including reflected comparisons.
for R in (RR, RDF, RealField(_sage_const_8 ), RealField(_sage_const_96 ), CC, ComplexField(_sage_const_80 )):
    for q in (_sage_const_1 /_sage_const_3 , -_sage_const_2 /_sage_const_7 , _sage_const_2 **_sage_const_110  + _sage_const_1 , int(_sage_const_2 **_sage_const_110  + _sage_const_1 )):
        check(lambda: (R(q) == q, q == R(q), R(q) != q, q < R(q), R(q) < q, q >= R(q)))
check(lambda: (RealField(_sage_const_5 )(_sage_const_1 /_sage_const_3 ) < _sage_const_3 /_sage_const_8 , _sage_const_2 /_sage_const_7  < RR(_sage_const_1 /_sage_const_3 ), CC(_sage_const_1 , _sage_const_2 ) > _sage_const_1 ))

# 2. Free variables and relations cannot be approximated.
check(lambda: N(x), True)
check(lambda: numerical_approx(sin(x) + pi, _sage_const_80 ), True)
check(lambda: (sqrt(x) + _sage_const_1 ).numerical_approx(digits=_sage_const_4 ), True)
check(lambda: (x == _sage_const_1 ).n(), True)
check(lambda: N(x - x + _sage_const_1 ))

# 3. Arithmetic in the Gaussian field versus explicit conversion to SR.
for R in (RR, RDF, RealField(_sage_const_20 ), RealField(_sage_const_90 )):
    check(lambda: (parent(R(_sage_const_1 ) + I), parent(I - R(_sage_const_2 )), parent(R(_sage_const_1 ) * (_sage_const_1  + I)), parent(I / R(_sage_const_2 ))))
    check(lambda: (parent(R(_sage_const_1 ) + pi), parent(e * R(_sage_const_2 )), parent(R(_sage_const_1 ) + SR(I)), parent(sqrt(_sage_const_2 ) / R(_sage_const_2 ))))
    check(lambda: (R(_sage_const_1 ) + I, I - R(_sage_const_2 ), R(_sage_const_1 ) / I))

# 4. Unary operations retain field elements.
for R in (RR, RDF, RealField(_sage_const_25 )):
    a = R(-_sage_const_3 /_sage_const_2 )
    check(lambda: (parent(a.conjugate()), parent(a.real()), parent(a.imag()), parent(a.abs()), parent(abs(a))))
    check(lambda: (parent(+a), parent(-a), parent(~a), parent(a.frac()), parent(a.trunc()), parent(a.ulp())))
    check(lambda: (a.conjugate(), a.frac(), a.trunc()))

# 5. Algebraic coercions require an embedding.
for A in (AA, QQbar):
    check(lambda: (parent(A(_sage_const_1 ) + sqrt(_sage_const_2 )), parent(sqrt(_sage_const_2 ) - A(_sage_const_1 )), parent(A(_sage_const_2 ) * pi), parent(SR(_sage_const_2 ) / A(_sage_const_1 ))))
    check(lambda: parent(A(_sage_const_1 ) + I))
    check(lambda: parent(I - A(_sage_const_2 )))
    check(lambda: parent(A(_sage_const_1 ) + QuadraticField(_sage_const_2 , 'b').gen()))
    check(lambda: parent(QuadraticField(-_sage_const_1 , 'j').gen() * A(_sage_const_1 )))
    check(lambda: parent(A(_sage_const_1 ) + NumberField(x**_sage_const_2  - _sage_const_2 , 'b').gen()))
    check(lambda: parent(QuadraticField(_sage_const_2 , "b", embedding=False).gen() + A(_sage_const_1 )))
    check(lambda: parent(A(_sage_const_1 ) + CyclotomicField(_sage_const_3 ).gen()))
check(lambda: (parent(AA(_sage_const_2 ).sqrt() + x), parent(AA(_sage_const_2 ) + QQbar(_sage_const_1 ))))

# 6. At equal modulus GF(p) wins in both orders.
for p in (_sage_const_5 , _sage_const_7 , _sage_const_11 ):
    a, b = GF(p)(_sage_const_3 ), Zmod(p)(_sage_const_2 )
    check(lambda: (parent(a+b), parent(b+a), parent(a-b), parent(b/a), parent(a*b), a-b, b-a))
check(lambda: parent(GF(_sage_const_5 )(_sage_const_3 ) + Zmod(_sage_const_5 )(_sage_const_3 )))
check(lambda: parent(GF(_sage_const_5 )(_sage_const_1 ) + Zmod(_sage_const_10 )(_sage_const_1 )))
check(lambda: parent(Zmod(_sage_const_5 )(_sage_const_1 ) + GF(_sage_const_7 )(_sage_const_1 )))

# 7. Real and symbolic inverse functions have different continuations.
# Sage 10.10 prints (NaN, NaN, NaN, 1.57079632679490 - 1.31695789692482*I)
# Certified N uses the complex continuation outside [-1, 1].
check(lambda: (N(arccos(_sage_const_2 )), N(arccos(-_sage_const_3 /_sage_const_2 ), _sage_const_80 ), N(arccos(pi)), N(arcsin(_sage_const_2 ))))
# Sage 10.10 prints (0.000000000000000, NaN)
# Certified N keeps the displacement from 1 before continuing.
check(lambda: (N(arccos(_sage_const_1  + _sage_const_2 **(-_sage_const_100 ))), N(arccos(_sage_const_1  + _sage_const_2 **(-_sage_const_100 )), _sage_const_130 )))
check(lambda: N(arccos(_sage_const_1  + I)))
for R in (RR, RDF, RealField(_sage_const_80 )):
    check(lambda: (arcsin(R(_sage_const_2 )), arccos(R(-_sage_const_2 )), R(_sage_const_2 ).arccos(), arctanh(R(-_sage_const_2 ))))
    check(lambda: (parent(log(R(-_sage_const_2 ))), parent(sqrt(R(-_sage_const_2 ))), N(log(R(-_sage_const_1 ))), N(sqrt(R(-_sage_const_1 )))))
check(lambda: N(sqrt(RealField(_sage_const_20 )(-_sage_const_1 ))), True)

# 8. Positive decimal digits, with an explicit bit precision taking priority.
check(lambda: N(_sage_const_1 , digits=_sage_const_0 ), True)
check(lambda: N(pi, digits=-_sage_const_1 ), True)
check(lambda: (N(pi, _sage_const_5 , digits=_sage_const_5 ), N(_sage_const_1 /_sage_const_3 , _sage_const_6 , digits=_sage_const_0 ), pi.n(_sage_const_5 , digits=_sage_const_7 ), N(_sage_const_1 /_sage_const_3 , digits=_sage_const_3 )))
check(lambda: (RR(_sage_const_2 ).n(_sage_const_5 , digits=_sage_const_10 ), RealField(_sage_const_80 )(_sage_const_1 ).n(_sage_const_5 , digits=_sage_const_0 )))

# 9. Signed and unsigned infinities, and poles at inexact inputs.
for a in (gamma(_sage_const_0 ), gamma(-_sage_const_3 ), zeta(_sage_const_1 ), cot(_sage_const_0 ), tan(pi/_sage_const_2 )):
    check(lambda: N(a), True)
    check(lambda: N(a, _sage_const_80 ), True)
check(lambda: (N(log(_sage_const_0 )), N(log_gamma(_sage_const_0 )), N(gamma(RR(_sage_const_0 ))), N(gamma(RDF(_sage_const_0 )))))
check(lambda: (N(gamma(RealField(_sage_const_90 )(-_sage_const_2 ))), N(zeta(RealField(_sage_const_90 )(_sage_const_1 ))), N(psi(RealField(_sage_const_90 )(-_sage_const_2 )))))
check(lambda: N(psi(_sage_const_0 )), True)

# 10. The trivial residue ring and its neighbours.
for m in (_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_8 , _sage_const_9 , _sage_const_10 ):
    check(lambda: Zmod(m).multiplicative_generator())

# 11. Embeddings determine both the allowed coercions and the root chosen.
check(lambda: AA(_sage_const_0 ) + QuadraticField(_sage_const_3 , "c", embedding=None).gen())
check(lambda: QQbar(_sage_const_0 ) + QuadraticField(_sage_const_3 , "c", embedding=-sqrt(_sage_const_3 )).gen())
check(lambda: AA(QuadraticField(_sage_const_3 , "c", embedding=False).gen()))
check(lambda: AA(QuadraticField(_sage_const_3 , "c", embedding=False)(_sage_const_7 )))
check(lambda: AA(_sage_const_0 ) + QuadraticField(_sage_const_3 , "c", embedding=-_sage_const_1p7 ).gen() < _sage_const_0 )
check(lambda: AA(NumberField(x**_sage_const_2  - _sage_const_5 , "b", embedding=-_sage_const_2p2 ).gen()) < _sage_const_0 )
check(lambda: QQbar(QuadraticField(-_sage_const_1 , "j", embedding=-I).gen()) == -QQbar(I))
check(lambda: (AA(QQ[-sqrt(_sage_const_2 )/_sage_const_2 ].gen()) * AA(_sage_const_2 ).sqrt() == -_sage_const_1 , QQbar(QQ[-I].gen())))
check(lambda: QQbar(QQ[_sage_const_1  + sqrt(_sage_const_3 )].gen()) - QQbar(_sage_const_3 ).sqrt() == _sage_const_1 )
check(lambda: (AA.has_coerce_map_from(CyclotomicField(_sage_const_1 )), AA.has_coerce_map_from(CyclotomicField(_sage_const_2 ))))
check(lambda: AA(_sage_const_0 ) + CyclotomicField(_sage_const_2 ).gen())

# 12. Exact Gaussian operations, powers and explicit conversion to SR.
check(lambda: (I.parent(), parent(I**_sage_const_2 ) == parent(I), parent(SR(I)), parent(N(I-I))))
check(lambda: (parent(I)(I) + RR(_sage_const_2 ), hash(parent(I)(I)) == hash(I), parent(I)(I) == I))
check(lambda: (parent(RR(_sage_const_2 ) + I.conjugate()), parent(~I + RDF(_sage_const_1 )), ~I))
check(lambda: (I**RR(_sage_const_1 /_sage_const_2 ), parent(I**CC(_sage_const_2 )), parent(I**CDF(_sage_const_2 )), parent(I**AA(_sage_const_0 ))))
check(lambda: I**QQbar(_sage_const_2 ))
check(lambda: I**QQbar(_sage_const_1 /_sage_const_2 ))
check(lambda: SR(I) / AA(_sage_const_0 ))
check(lambda: (parent(ComplexField(_sage_const_90 )(_sage_const_1 ) + SR(I)), parent(ComplexField(_sage_const_90 )(_sage_const_1 ) + I)))

# 13. Common precision in both orders, machine bounds and the zero ring.
check(lambda: (RR(_sage_const_1 /_sage_const_3 ) == RealField(_sage_const_8 )(_sage_const_1 /_sage_const_3 ), RealField(_sage_const_80 )(_sage_const_1 /_sage_const_3 ) > RR(_sage_const_1 /_sage_const_3 ), RealField(_sage_const_8 )(_sage_const_1 /_sage_const_3 ) == CC(_sage_const_1 /_sage_const_3 )))
check(lambda: (ComplexField(_sage_const_80 )(_sage_const_1 /_sage_const_3 ) == CC(_sage_const_1 /_sage_const_3 ), CDF(_sage_const_1 /_sage_const_3 ) == ComplexField(_sage_const_20 )(_sage_const_1 /_sage_const_3 )))
check(lambda: (CC(_sage_const_0 ,_sage_const_1 ) > CC(_sage_const_0 ,-_sage_const_1 ), ComplexField(_sage_const_20 )(_sage_const_1 /_sage_const_3 ) < RR(_sage_const_1 /_sage_const_3 ), CDF(_sage_const_1 /_sage_const_3 ) <= _sage_const_1 /_sage_const_3 ))
check(lambda: (CC(_sage_const_2 **_sage_const_1030 ) == _sage_const_2 **_sage_const_1030 , CC(_sage_const_2 **-_sage_const_1100 ) > _sage_const_0 , CDF(_sage_const_2 **_sage_const_1030 ) == _sage_const_2 **_sage_const_1030 , CDF(_sage_const_2 **_sage_const_1030 ) <= _sage_const_2 **_sage_const_1030 ))
check(lambda: RealField(_sage_const_80 )(_sage_const_2 **_sage_const_1100 ) == RDF(oo))
check(lambda: CDF(_sage_const_1 ).n(_sage_const_54 ), True)
check(lambda: (Zmod(_sage_const_5 ).has_coerce_map_from(GF(_sage_const_5 )), GF(_sage_const_5 ).has_coerce_map_from(Zmod(_sage_const_5 )), GF(_sage_const_5 )(_sage_const_1 ) == Zmod(_sage_const_1 )(_sage_const_0 )))
check(lambda: GF(_sage_const_5 )(_sage_const_1 ) + Zmod(_sage_const_1 )(_sage_const_0 ))
check(lambda: Zmod(_sage_const_1 )(_sage_const_0 ) * GF(_sage_const_3 )(_sage_const_0 ))

# 14. Inverse pairs, powers and sums across the arccos cut.
check(lambda: (N(cos(arccos(_sage_const_3 )) + _sage_const_1 ), N(arccos(-_sage_const_3 ) + arccos(_sage_const_3 ))))
check(lambda: (N(sin(arccos(_sage_const_2 ))).imag(), N(tan(arccos(_sage_const_2 ))).imag()))
# Sage 10.10 prints (NaN + NaN*I, NaN + NaN*I, NaN)
# Certified N continues arccos before taking powers or adding.
check(lambda: (N(arccos(_sage_const_2 )**_sage_const_2 ), N(_sage_const_1 /arccos(_sage_const_2 )), N(arccos(_sage_const_2 )+_sage_const_1 )))
# Sage 10.10 prints (1.00000000000000, 6.28318530717959)
# Certified N preserves both tiny imaginary parts at the cut.
check(lambda: (N(arccos(_sage_const_1 +_sage_const_2 **-_sage_const_100 )+_sage_const_1 ), N(_sage_const_2 *arccos(-_sage_const_1 -_sage_const_2 **-_sage_const_100 ))))
check(lambda: (N(arccos(_sage_const_1 +I), _sage_const_55 ), N(arccos(_sage_const_1 -I), _sage_const_55 )))
check(lambda: N(factorial(_sage_const_2 +I)+_sage_const_1 ))

# 15. Inexact factorials, overflow, poles and non-finite arguments.
check(lambda: (parent(factorial(RR(-_sage_const_3 ))), factorial(RealField(_sage_const_70 )(-_sage_const_2 )), factorial(RR(-_sage_const_1 ))))
check(lambda: (factorial(CDF(_sage_const_3 )), factorial(CDF(-_sage_const_1 )), factorial(ComplexField(_sage_const_70 )(_sage_const_1 /_sage_const_2 ))))
check(lambda: (gamma(CC(_sage_const_172 )), factorial(CC(_sage_const_256 )), gamma(ComplexField(_sage_const_70 )(-_sage_const_2 ))))
check(lambda: (log_gamma(CC(oo)), psi(CC(oo)), gamma(CC(-oo))))
check(lambda: zeta(CC(oo)))
check(lambda: factorial(CC(oo)))
check(lambda: factorial(CDF(-oo)))
check(lambda: (arccosh(RDF(_sage_const_0 )), arccosh(RDF(oo)), cot(RDF(oo)), csc(RDF(-oo))))
check(lambda: (psi(RDF(oo)), log_gamma(RDF(oo)), gamma(RDF(-oo)), zeta(RDF(-oo))))
check(lambda: (log_gamma(RealField(_sage_const_70 )(-oo)), psi(RR(oo)), zeta(RealField(_sage_const_70 )(oo))))
check(lambda: (gamma(RDF(float("nan"))), log_gamma(RDF(float("nan"))), zeta(RDF(float("nan")))))
check(lambda: (factorial(RR(float("nan"))), psi(RealField(_sage_const_70 )(float("nan")))))
check(lambda: N(factorial(RR(float("nan")))))
check(lambda: CC("NaN"))
check(lambda: ComplexField(_sage_const_70 )("NaN"))
check(lambda: CDF("NaN"))

# 16. Converting back through the Gaussian parent, and unequal component sizes.
check(lambda: (I in I.parent(), I.parent().gen() == I, hash(I) == hash(I.parent().gen())))
check(lambda: (I.parent() == QuadraticField(-_sage_const_1 , "I"), parent(I.parent()(_sage_const_3 ) + RR(_sage_const_2 ))))
check(lambda: (I**_sage_const_2  == -_sage_const_1 , I > -I, I < _sage_const_2 , I == QQbar(I), I == CDF(I)))
check(lambda: (parent(I.real()), parent((I-I).imag()), (_sage_const_2 +I).conjugate()))
check(lambda: (I-I)**(-_sage_const_1 ))
check(lambda: (N(arccos(I/_sage_const_2 **_sage_const_100 ), _sage_const_80 ), N(arccos(_sage_const_2 -I/_sage_const_2 **_sage_const_200 ), _sage_const_60 )))
# Sage 10.10 prints (7.45058059692383e-9 - 7.45058059692383e-9*I, 0.00000000000000000, Complex Field with 60 bits of precision)
# The complex continuation retains the displacement lost at 60 bits.
check(lambda: (N(arccos(_sage_const_1 +I/_sage_const_2 **_sage_const_54 )), N(arccos(_sage_const_1 +I/_sage_const_2 **_sage_const_80 ), _sage_const_60 ), parent(N(arccos(_sage_const_1 +I/_sage_const_2 **_sage_const_80 ), _sage_const_60 ))))
# Sage 10.10 prints (True, False, True, 3.1415926535897932385128)
# The continuation keeps the nonzero displacements at both endpoints.
check(lambda: (bool(N(arccos(_sage_const_1 +I/_sage_const_2 **_sage_const_63 ), _sage_const_64 )), bool(N(arccos(_sage_const_1 +I/_sage_const_2 **_sage_const_64 ), _sage_const_64 )), bool(N(arccos(_sage_const_1 +I/_sage_const_2 **_sage_const_64 ), _sage_const_65 )), N(arccos(-_sage_const_1 -I/_sage_const_2 **_sage_const_128 ), _sage_const_80 )))

# 17. Comparisons require the same canonical maps as mixed arithmetic.
for K in (NumberField(x**_sage_const_2 -_sage_const_2 , 'a'), CyclotomicField(_sage_const_1 ), CyclotomicField(_sage_const_2 ), QuadraticField(-_sage_const_1 , 'j')):
    check(lambda: (AA(_sage_const_1 ) == K(_sage_const_1 ), K(_sage_const_1 ) == AA(_sage_const_1 ), AA(_sage_const_1 ) != K(_sage_const_1 )))
    check(lambda: AA(_sage_const_0 ) < K.gen())
    check(lambda: K.gen() > AA(_sage_const_0 ))
check(lambda: QQbar(_sage_const_0 ) < NumberField(x**_sage_const_2 -_sage_const_2 , 'a')(_sage_const_1 ))
check(lambda: AA(_sage_const_1 ) == CyclotomicField(_sage_const_1 ).gen())
for hint in (RR(-_sage_const_2 ), CC(-_sage_const_2 ), QQbar(-_sage_const_2 ), CDF(-_sage_const_2 ), AA(-_sage_const_2 )):
    K = QuadraticField(_sage_const_2 , 'a', embedding=hint)
    check(lambda: (AA.has_coerce_map_from(K), QQbar.has_coerce_map_from(K), QQbar(_sage_const_0 ) + K.gen()))
    check(lambda: AA(_sage_const_0 ) + K.gen())
    check(lambda: K.gen() * AA(_sage_const_2 ))
check(lambda: QuadraticField(-_sage_const_2 , 'a', embedding=_sage_const_1p5 ))
check(lambda: QuadraticField(-_sage_const_2 , 'a', embedding=AA(_sage_const_1 )))
check(lambda: QQbar(QuadraticField(-_sage_const_2 , 'a', embedding=CC(_sage_const_0 ,_sage_const_1 )).gen()))
check(lambda: AA(_sage_const_0 ) + NumberField(x**_sage_const_2 -x-_sage_const_1 , 'a', embedding=_sage_const_1p6 ).gen())
check(lambda: NumberField(x**_sage_const_2 -x-_sage_const_1 , 'a', embedding=-_sage_const_0p6 ).gen() + AA(_sage_const_0 ))
check(lambda: QQbar(_sage_const_0 ) + NumberField(x**_sage_const_3 -_sage_const_2 , 'u', embedding=_sage_const_1p3 ).gen())

# 18. Gaussian powers, comparisons and real literal subclasses.
check(lambda: (parent(_sage_const_1 **I + RR(_sage_const_1 )), parent(_sage_const_0 **I), parent(I**I)))
check(lambda: I**_sage_const_2p0000000000000000000 )
check(lambda: (gamma(-_sage_const_2p0000000000000000000 ), parent(gamma(_sage_const_2p0000000000000000000 ))))
check(lambda: (AA(_sage_const_0 ) == I-I, I-I == AA(_sage_const_0 ), QQbar(_sage_const_0 ) == I-I, I-I == QQbar(_sage_const_0 )))
check(lambda: AA(_sage_const_0 ) < I)
check(lambda: I > AA(_sage_const_0 ))
check(lambda: (parent(abs(I)), parent(norm(I)), abs(_sage_const_3 +_sage_const_4 *I), abs(_sage_const_1 +I)))
check(lambda: (I.norm(), (_sage_const_2 +I).trace(), (_sage_const_3 +_sage_const_4 *I).norm()))
check(lambda: (I-I)**(-_sage_const_1 /_sage_const_1 ))
check(lambda: _sage_const_2 **(I**_sage_const_2 ))
check(lambda: parent(CC(_sage_const_1 ) == I**_sage_const_0 ))
check(lambda: Zmod(_sage_const_1 )(_sage_const_0 ) <= GF(_sage_const_5 )(_sage_const_1 ))
check(lambda: GF(_sage_const_5 )(_sage_const_1 ) >= Zmod(_sage_const_1 )(_sage_const_0 ))
check(lambda: RR(-oo).gamma())
check(lambda: RR(float('nan')).log_gamma())
check(lambda: parent(AA(_sage_const_2 ).sqrt()**x))

# 19. The two components of non-finite arguments matter separately.
nan = float('nan')
for C in (CC, ComplexField(_sage_const_80 ), CDF):
    z = C(nan, _sage_const_1 )
    check(lambda: (gamma(z).imag().is_NaN(), psi(z).imag().is_NaN()))
    check(lambda: gamma(C(_sage_const_0 ,oo)))
    check(lambda: factorial(C(_sage_const_0 ,oo)))
    check(lambda: (psi(C(_sage_const_0 ,oo)), psi(C(_sage_const_0 ,-oo)), psi(C(_sage_const_1 ,oo))))
    check(lambda: zeta(C(_sage_const_0 ,nan)))
    check(lambda: zeta(C(nan,_sage_const_1 )))
    check(lambda: gamma(C(_sage_const_1 ,nan)))
    check(lambda: (C(nan) <= _sage_const_0 , C(_sage_const_0 ,nan) >= _sage_const_0 , C(_sage_const_0 ,nan) == _sage_const_0 , C(nan) < _sage_const_0 ))
    check(lambda: (C(_sage_const_2 ) > _sage_const_1p5 , _sage_const_1p5  < C(_sage_const_2 ), C(_sage_const_2 ) <= _sage_const_2p0000000000000000000 ))
    check(lambda: parent(N(C(_sage_const_1 ),_sage_const_54 )), True)
    check(lambda: parent(N(C(_sage_const_1 ),_sage_const_40 )))
for C in (CC, ComplexField(_sage_const_20 ), ComplexField(_sage_const_80 )):
    check(lambda: (C(_sage_const_2 **-_sage_const_1100 ) > CDF(_sage_const_0 ), C(_sage_const_2 **_sage_const_1100 ) == CDF(oo)))
    check(lambda: (CDF(_sage_const_0 ) < C(_sage_const_2 **-_sage_const_1100 ), CDF(oo) == C(_sage_const_2 **_sage_const_1100 )))
check(lambda: (CC(_sage_const_2 **_sage_const_1100 )+I, I+CC(_sage_const_2 **_sage_const_1100 ), I*CC(_sage_const_2 **-_sage_const_1100 )))
check(lambda: (ComplexField(_sage_const_80 )(_sage_const_2 **_sage_const_1100 ).n(), ComplexField(_sage_const_80 )(_sage_const_2 **-_sage_const_1100 ).n()))

# 20. Continuation, cancellation and special functions in sums.
for bits in (_sage_const_53 , _sage_const_80 ):
    # Sage 10.10 at 53 bits prints (NaN - 1.31695789692482*I, NaN + 1.31695789692482*I)
    # Sage 10.10 at 80 bits prints (NaN - 1.3169578969248167086250*I, NaN + 1.3169578969248167086250*I)
    # Certified N cancels opposite imaginary parts exactly and adds like signs.
    check(lambda: (N(arccos(_sage_const_2 )+arcsin(_sage_const_2 ), bits), N(arccos(_sage_const_2 )+arcsin(-_sage_const_2 ), bits)))
    # Sage 10.10 at 53 bits prints (NaN, NaN, NaN + 3.14159265358979*I)
    # Sage 10.10 at 80 bits prints (NaN, NaN, NaN + 3.1415926535897932384626*I)
    # Certified N continues arccosh below 1, including negative arguments.
    check(lambda: (N(arccosh(-pi), bits), N(arccosh(_sage_const_1 /_sage_const_2 ), bits), N(arccosh(-_sage_const_1 /_sage_const_2 ), bits)))
    # Sage 10.10 at 53 bits prints (1.57079632679490*I, -1.31695789692482 + 3.14159265358979*I, 0.000000000000000)
    # Sage 10.10 at 80 bits prints (1.5707963267948966192313*I, -1.3169578969248167086250 + 3.1415926535897932384626*I, NaN)
    # Certified N resolves 1 - 2^-70 before continuing below the cut.
    check(lambda: (N(arccosh(_sage_const_0 ), bits), N(arccosh(-_sage_const_2 ), bits), N(arccosh(_sage_const_1 -_sage_const_2 **-_sage_const_70 ), bits)))

# Wide components and lower precision in the reflected direction.
check(lambda: (CC(_sage_const_2 **_sage_const_1100 )+CDF(_sage_const_1 ), CC(_sage_const_1 )*ComplexField(_sage_const_80 )(_sage_const_2 **-_sage_const_1100 )))
check(lambda: (CDF(_sage_const_2 )*RealField(_sage_const_20 )(_sage_const_1 ), RealField(_sage_const_20 )(_sage_const_1 )-CDF(_sage_const_2 )))
# Sage 10.10 prints (0.000000000000000, 3.14159265358979*I)
# Certified N keeps the half-ulp displacement at both branch points.
check(lambda: (N(arccosh(_sage_const_1 +_sage_const_2 **-_sage_const_53 )), N(arccosh(-_sage_const_1 -_sage_const_2 **-_sage_const_53 ))))

# 21. Compositions with arccosh below the real domain.
for bits in (_sage_const_53 , _sage_const_80 ):
    check(lambda: (N(cosh(arccosh(_sage_const_1 /_sage_const_2 )), bits), N(cosh(arccosh(pi/_sage_const_4 )) + _sage_const_1 , bits)))
    check(lambda: (N(exp(arccosh(_sage_const_1 /_sage_const_2 )), bits), N(e**(-arccosh(_sage_const_2 /_sage_const_3 )), bits)))
    check(lambda: (N(sinh(arccosh(_sage_const_1 /_sage_const_2 )), bits).imag(), N(tanh(arccosh(_sage_const_1 /_sage_const_2 )), bits).imag()))
    # Sage 10.10 at 53 bits prints (-0.500000000000000 + 0.866025403784439*I, NaN)
    # Sage 10.10 at 80 bits prints (-0.50000000000000000000000 + 0.86602540378443864676372*I, NaN)
    # Certified N continues arccosh inside the exponential as well.
    check(lambda: (N(exp(_sage_const_2 *arccosh(_sage_const_1 /_sage_const_2 )), bits), N(exp(arccosh(_sage_const_1 /_sage_const_2 )+_sage_const_1 ), bits)))
check(lambda: N(exp(pi*arccosh(_sage_const_1 /_sage_const_2 )), _sage_const_80 ))

# 22. Gaussian powers of one stay symbolic but compare by value.
check(lambda: (_sage_const_1 **I, parent(_sage_const_1 **I), bool(_sage_const_1 **I == _sage_const_1 ), bool(_sage_const_1 **I != _sage_const_1 )))
check(lambda: (bool(_sage_const_1  == QQ(_sage_const_1 )**(-I)), bool(_sage_const_1  != (I**_sage_const_0 )**(_sage_const_1 +I)), bool(_sage_const_1 **I == _sage_const_1 **(I/_sage_const_2 ))))
check(lambda: (bool(_sage_const_1 **I <= _sage_const_1 ), bool(AA(_sage_const_1 ) >= _sage_const_1 **I), bool(_sage_const_1 **I == QQbar(_sage_const_1 )), bool(CC(_sage_const_1 ) == _sage_const_1 **I), bool(_sage_const_1 **I > QQbar(I)), bool(QQbar(I) < _sage_const_1 **I)))

# 23. One root in different embedding targets, in both orders.
K = QuadraticField(_sage_const_2 , 'a')
L = QuadraticField(_sage_const_2 , 'a', embedding=CC(sqrt(_sage_const_2 )))
check(lambda: (K == L, K.gen() == L.gen(), L.gen() != K.gen(), K.gen() == -L.gen()))
check(lambda: (K.has_coerce_map_from(L), L.has_coerce_map_from(K), K(L.gen()), L.coerce(K.gen())))
check(lambda: (K.gen()+L.gen(), L.gen()-K.gen(), K.gen()*L.gen(), L.gen()/K.gen()))
for hint in (_sage_const_1p6 , -_sage_const_0p6 ):
    K = NumberField(x**_sage_const_2 -x-_sage_const_1 , 't', embedding=hint)
    L = NumberField(x**_sage_const_2 -x-_sage_const_1 , 't', embedding=CC(hint))
    check(lambda: (K.gen() == L.gen(), L.gen() == K.gen(), _sage_const_2 *K.gen()+_sage_const_1  != _sage_const_2 *L.gen()+_sage_const_1 ))
check(lambda: NumberField(x**_sage_const_3 -_sage_const_2 , 'u', embedding=QQbar(_sage_const_1 )).gen() == NumberField(x**_sage_const_3 -_sage_const_2 , 'u', embedding=AA(_sage_const_1 )).gen())

# A number of SR and an algebraic number meet as numbers (the parents of the irrational results: test_numeric_coercion.deviations.md)
s, i, S = AA(_sage_const_5 ).sqrt(), QQbar(I), AA(_sage_const_3 ).sqrt()
check(lambda: (SR(_sage_const_2 ) + s, s - SR(_sage_const_2 ), SR(_sage_const_1 /_sage_const_2 )*s, s/SR(_sage_const_2 ), SR(I)*QQbar(_sage_const_3 ), SR(_sage_const_2 )/s, i*SR(_sage_const_2 ), parent(i*SR(_sage_const_2 )), parent(AA(_sage_const_2 ) + SR(_sage_const_3 ))))
check(lambda: (SR(_sage_const_1p5 ) - s, s*SR(RR(_sage_const_2 )), SR(RDF(_sage_const_2 ))/s, parent(SR(_sage_const_1p5 ) + s)))
check(lambda: (s*SR(I), SR(I) - S))
check(lambda: (parent(SR(_sage_const_2 ) + s), parent(s*SR(I))))
check(lambda: s/SR(_sage_const_0 ))
check(lambda: (matrix(SR, [[_sage_const_2 ]])*matrix(AA, [[s]]), matrix(SR, [[i]])*s, matrix(SR, [[s, _sage_const_2 ], [_sage_const_2 , s]]).det()))
for f in (lambda: SR(_sage_const_2p5 )/AA(_sage_const_0 ), lambda: SR(RDF(_sage_const_0p1 ))/(s - s), lambda: SR(_sage_const_0p0 )/QQbar(_sage_const_0 ), lambda: AA(_sage_const_0 )/SR(_sage_const_0p0 )):
    check(f)
check(lambda: (SR(_sage_const_0p0 ) - AA(_sage_const_0 ), AA(_sage_const_0 ) - SR(_sage_const_0p0 ), SR(_sage_const_0p0 ) - AA(_sage_const_2 ), sin(SR(_sage_const_0p0 ) + AA(_sage_const_2 )), parent(SR(_sage_const_0p0 ) - QQbar(I)), SR(_sage_const_0p0 ) - s))
check(lambda: (RDF(AA(_sage_const_10 **_sage_const_400 )), SR(RDF(_sage_const_2p5 ))*AA(_sage_const_10 **_sage_const_400 ), SR(RDF(_sage_const_2p5 )) - AA(_sage_const_10 **_sage_const_400 ), SR(RDF(_sage_const_2p5 ))*AA(_sage_const_10 **_sage_const_300 )))

# An algebraic number without an exact expression here, beside sqrt(2): an algebraic number, too
c, z = AA(_sage_const_2 )**(_sage_const_1 /_sage_const_3 ), matrix(QQ, _sage_const_3 , [_sage_const_0 ,_sage_const_0 ,_sage_const_2 ,_sage_const_1 ,_sage_const_0 ,_sage_const_0 ,_sage_const_0 ,_sage_const_1 ,_sage_const_0 ]).eigenvalues()[_sage_const_0 ]
check(lambda: (sqrt(_sage_const_2 ) + c, c + sqrt(_sage_const_2 ), sqrt(_sage_const_2 ) - c, c - sqrt(_sage_const_2 ), sqrt(_sage_const_2 )*c, c*sqrt(_sage_const_2 ), sqrt(_sage_const_2 )/c, c/sqrt(_sage_const_2 )))
check(lambda: (sqrt(_sage_const_3 )*z, z*sqrt(_sage_const_3 ), (_sage_const_1  + sqrt(_sage_const_2 ))*c, c - sqrt(_sage_const_2 )*I, _sage_const_2 **(_sage_const_1 /_sage_const_3 )/c == _sage_const_1 , sqrt(_sage_const_3 )*QQbar(c), parent(sqrt(_sage_const_2 ) + c)))
check(lambda: (sqrt(_sage_const_3 )*vector(AA, [c, _sage_const_1 ]), vector(AA, [c, _sage_const_1 ])*sqrt(_sage_const_3 ), sqrt(_sage_const_3 )*matrix(AA, _sage_const_1 , [c]), matrix(AA, _sage_const_1 , [c])/sqrt(_sage_const_3 )))
for f in (lambda: c + pi, lambda: x*c, lambda: c - _sage_const_1p5 *sqrt(_sage_const_2 ), lambda: (sqrt(_sage_const_2 ) - sqrt(_sage_const_2 ))/c, lambda: c/(sqrt(_sage_const_2 )*sqrt(_sage_const_2 ) - _sage_const_2 )):
    check(f)