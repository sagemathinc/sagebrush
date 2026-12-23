# Numeric parents and approximation, recorded with Sage 10.10.
import sys
sys.tracebacklimit = 0

def check(f, message=False):
    try:
        print(f())
    except Exception as exc:
        if message:
            print(type(exc).__name__, str(exc))
        else:
            print(type(exc).__name__)

# 1. Compare after converting to the field, including reflected comparisons.
for R in (RR, RDF, RealField(8), RealField(96), CC, ComplexField(80)):
    for q in (1/3, -2/7, 2^110 + 1, int(2^110 + 1)):
        check(lambda: (R(q) == q, q == R(q), R(q) != q, q < R(q), R(q) < q, q >= R(q)))
check(lambda: (RealField(5)(1/3) < 3/8, 2/7 < RR(1/3), CC(1, 2) > 1))

# 2. Free variables and relations cannot be approximated.
check(lambda: N(x), True)
check(lambda: numerical_approx(sin(x) + pi, 80), True)
check(lambda: (sqrt(x) + 1).numerical_approx(digits=4), True)
check(lambda: (x == 1).n(), True)
check(lambda: N(x - x + 1))

# 3. Arithmetic in the Gaussian field versus explicit conversion to SR.
for R in (RR, RDF, RealField(20), RealField(90)):
    check(lambda: (parent(R(1) + I), parent(I - R(2)), parent(R(1) * (1 + I)), parent(I / R(2))))
    check(lambda: (parent(R(1) + pi), parent(e * R(2)), parent(R(1) + SR(I)), parent(sqrt(2) / R(2))))
    check(lambda: (R(1) + I, I - R(2), R(1) / I))

# 4. Unary operations retain field elements.
for R in (RR, RDF, RealField(25)):
    a = R(-3/2)
    check(lambda: (parent(a.conjugate()), parent(a.real()), parent(a.imag()), parent(a.abs()), parent(abs(a))))
    check(lambda: (parent(+a), parent(-a), parent(~a), parent(a.frac()), parent(a.trunc()), parent(a.ulp())))
    check(lambda: (a.conjugate(), a.frac(), a.trunc()))

# 5. Algebraic coercions require an embedding.
for A in (AA, QQbar):
    check(lambda: (parent(A(1) + sqrt(2)), parent(sqrt(2) - A(1)), parent(A(2) * pi), parent(SR(2) / A(1))))
    check(lambda: parent(A(1) + I))
    check(lambda: parent(I - A(2)))
    check(lambda: parent(A(1) + QuadraticField(2, 'b').gen()))
    check(lambda: parent(QuadraticField(-1, 'j').gen() * A(1)))
    check(lambda: parent(A(1) + NumberField(x^2 - 2, 'b').gen()))
    check(lambda: parent(QuadraticField(2, "b", embedding=False).gen() + A(1)))
    check(lambda: parent(A(1) + CyclotomicField(3).gen()))
check(lambda: (parent(AA(2).sqrt() + x), parent(AA(2) + QQbar(1))))

# 6. At equal modulus GF(p) wins in both orders.
for p in (5, 7, 11):
    a, b = GF(p)(3), Zmod(p)(2)
    check(lambda: (parent(a+b), parent(b+a), parent(a-b), parent(b/a), parent(a*b), a-b, b-a))
check(lambda: parent(GF(5)(3) + Zmod(5)(3)))
check(lambda: parent(GF(5)(1) + Zmod(10)(1)))
check(lambda: parent(Zmod(5)(1) + GF(7)(1)))

# 7. Real and symbolic inverse functions have different continuations.
# Sage 10.10 prints (NaN, NaN, NaN, 1.57079632679490 - 1.31695789692482*I)
# Certified N uses the complex continuation outside [-1, 1].
check(lambda: (N(arccos(2)), N(arccos(-3/2), 80), N(arccos(pi)), N(arcsin(2))))
# Sage 10.10 prints (0.000000000000000, NaN)
# Certified N keeps the displacement from 1 before continuing.
check(lambda: (N(arccos(1 + 2^(-100))), N(arccos(1 + 2^(-100)), 130)))
check(lambda: N(arccos(1 + I)))
for R in (RR, RDF, RealField(80)):
    check(lambda: (arcsin(R(2)), arccos(R(-2)), R(2).arccos(), arctanh(R(-2))))
    check(lambda: (parent(log(R(-2))), parent(sqrt(R(-2))), N(log(R(-1))), N(sqrt(R(-1)))))
check(lambda: N(sqrt(RealField(20)(-1))), True)

# 8. Positive decimal digits, with an explicit bit precision taking priority.
check(lambda: N(1, digits=0), True)
check(lambda: N(pi, digits=-1), True)
check(lambda: (N(pi, 5, digits=5), N(1/3, 6, digits=0), pi.n(5, digits=7), N(1/3, digits=3)))
check(lambda: (RR(2).n(5, digits=10), RealField(80)(1).n(5, digits=0)))

# 9. Signed and unsigned infinities, and poles at inexact inputs.
for a in (gamma(0), gamma(-3), zeta(1), cot(0), tan(pi/2)):
    check(lambda: N(a), True)
    check(lambda: N(a, 80), True)
check(lambda: (N(log(0)), N(log_gamma(0)), N(gamma(RR(0))), N(gamma(RDF(0)))))
check(lambda: (N(gamma(RealField(90)(-2))), N(zeta(RealField(90)(1))), N(psi(RealField(90)(-2)))))
check(lambda: N(psi(0)), True)

# 10. The trivial residue ring and its neighbours.
for m in (1, 2, 3, 4, 5, 8, 9, 10):
    check(lambda: Zmod(m).multiplicative_generator())

# 11. Embeddings determine both the allowed coercions and the root chosen.
check(lambda: AA(0) + QuadraticField(3, "c", embedding=None).gen())
check(lambda: QQbar(0) + QuadraticField(3, "c", embedding=-sqrt(3)).gen())
check(lambda: AA(QuadraticField(3, "c", embedding=False).gen()))
check(lambda: AA(QuadraticField(3, "c", embedding=False)(7)))
check(lambda: AA(0) + QuadraticField(3, "c", embedding=-1.7).gen() < 0)
check(lambda: AA(NumberField(x^2 - 5, "b", embedding=-2.2).gen()) < 0)
check(lambda: QQbar(QuadraticField(-1, "j", embedding=-I).gen()) == -QQbar(I))
check(lambda: (AA(QQ[-sqrt(2)/2].gen()) * AA(2).sqrt() == -1, QQbar(QQ[-I].gen())))
check(lambda: QQbar(QQ[1 + sqrt(3)].gen()) - QQbar(3).sqrt() == 1)
check(lambda: (AA.has_coerce_map_from(CyclotomicField(1)), AA.has_coerce_map_from(CyclotomicField(2))))
check(lambda: AA(0) + CyclotomicField(2).gen())

# 12. Exact Gaussian operations, powers and explicit conversion to SR.
check(lambda: (I.parent(), parent(I^2) == parent(I), parent(SR(I)), parent(N(I-I))))
check(lambda: (parent(I)(I) + RR(2), hash(parent(I)(I)) == hash(I), parent(I)(I) == I))
check(lambda: (parent(RR(2) + I.conjugate()), parent(~I + RDF(1)), ~I))
check(lambda: (I^RR(1/2), parent(I^CC(2)), parent(I^CDF(2)), parent(I^AA(0))))
check(lambda: I^QQbar(2))
check(lambda: I^QQbar(1/2))
check(lambda: SR(I) / AA(0))
check(lambda: (parent(ComplexField(90)(1) + SR(I)), parent(ComplexField(90)(1) + I)))

# 13. Common precision in both orders, machine bounds and the zero ring.
check(lambda: (RR(1/3) == RealField(8)(1/3), RealField(80)(1/3) > RR(1/3), RealField(8)(1/3) == CC(1/3)))
check(lambda: (ComplexField(80)(1/3) == CC(1/3), CDF(1/3) == ComplexField(20)(1/3)))
check(lambda: (CC(0,1) > CC(0,-1), ComplexField(20)(1/3) < RR(1/3), CDF(1/3) <= 1/3))
check(lambda: (CC(2^1030) == 2^1030, CC(2^-1100) > 0, CDF(2^1030) == 2^1030, CDF(2^1030) <= 2^1030))
check(lambda: RealField(80)(2^1100) == RDF(oo))
check(lambda: CDF(1).n(54), True)
check(lambda: (Zmod(5).has_coerce_map_from(GF(5)), GF(5).has_coerce_map_from(Zmod(5)), GF(5)(1) == Zmod(1)(0)))
check(lambda: GF(5)(1) + Zmod(1)(0))
check(lambda: Zmod(1)(0) * GF(3)(0))

# 14. Inverse pairs, powers and sums across the arccos cut.
check(lambda: (N(cos(arccos(3)) + 1), N(arccos(-3) + arccos(3))))
check(lambda: (N(sin(arccos(2))).imag(), N(tan(arccos(2))).imag()))
# Sage 10.10 prints (NaN + NaN*I, NaN + NaN*I, NaN)
# Certified N continues arccos before taking powers or adding.
check(lambda: (N(arccos(2)^2), N(1/arccos(2)), N(arccos(2)+1)))
# Sage 10.10 prints (1.00000000000000, 6.28318530717959)
# Certified N preserves both tiny imaginary parts at the cut.
check(lambda: (N(arccos(1+2^-100)+1), N(2*arccos(-1-2^-100))))
check(lambda: (N(arccos(1+I), 55), N(arccos(1-I), 55)))
check(lambda: N(factorial(2+I)+1))

# 15. Inexact factorials, overflow, poles and non-finite arguments.
check(lambda: (parent(factorial(RR(-3))), factorial(RealField(70)(-2)), factorial(RR(-1))))
check(lambda: (factorial(CDF(3)), factorial(CDF(-1)), factorial(ComplexField(70)(1/2))))
check(lambda: (gamma(CC(172)), factorial(CC(256)), gamma(ComplexField(70)(-2))))
check(lambda: (log_gamma(CC(oo)), psi(CC(oo)), gamma(CC(-oo))))
check(lambda: zeta(CC(oo)))
check(lambda: factorial(CC(oo)))
check(lambda: factorial(CDF(-oo)))
check(lambda: (arccosh(RDF(0)), arccosh(RDF(oo)), cot(RDF(oo)), csc(RDF(-oo))))
check(lambda: (psi(RDF(oo)), log_gamma(RDF(oo)), gamma(RDF(-oo)), zeta(RDF(-oo))))
check(lambda: (log_gamma(RealField(70)(-oo)), psi(RR(oo)), zeta(RealField(70)(oo))))
check(lambda: (gamma(RDF(float("nan"))), log_gamma(RDF(float("nan"))), zeta(RDF(float("nan")))))
check(lambda: (factorial(RR(float("nan"))), psi(RealField(70)(float("nan")))))
check(lambda: N(factorial(RR(float("nan")))))
check(lambda: CC("NaN"))
check(lambda: ComplexField(70)("NaN"))
check(lambda: CDF("NaN"))

# 16. Converting back through the Gaussian parent, and unequal component sizes.
check(lambda: (I in I.parent(), I.parent().gen() == I, hash(I) == hash(I.parent().gen())))
check(lambda: (I.parent() == QuadraticField(-1, "I"), parent(I.parent()(3) + RR(2))))
check(lambda: (I^2 == -1, I > -I, I < 2, I == QQbar(I), I == CDF(I)))
check(lambda: (parent(I.real()), parent((I-I).imag()), (2+I).conjugate()))
check(lambda: (I-I)^(-1))
check(lambda: (N(arccos(I/2^100), 80), N(arccos(2-I/2^200), 60)))
# Sage 10.10 prints (7.45058059692383e-9 - 7.45058059692383e-9*I, 0.00000000000000000, Complex Field with 60 bits of precision)
# The complex continuation retains the displacement lost at 60 bits.
check(lambda: (N(arccos(1+I/2^54)), N(arccos(1+I/2^80), 60), parent(N(arccos(1+I/2^80), 60))))
# Sage 10.10 prints (True, False, True, 3.1415926535897932385128)
# The continuation keeps the nonzero displacements at both endpoints.
check(lambda: (bool(N(arccos(1+I/2^63), 64)), bool(N(arccos(1+I/2^64), 64)), bool(N(arccos(1+I/2^64), 65)), N(arccos(-1-I/2^128), 80)))

# 17. Comparisons require the same canonical maps as mixed arithmetic.
for K in (NumberField(x^2-2, 'a'), CyclotomicField(1), CyclotomicField(2), QuadraticField(-1, 'j')):
    check(lambda: (AA(1) == K(1), K(1) == AA(1), AA(1) != K(1)))
    check(lambda: AA(0) < K.gen())
    check(lambda: K.gen() > AA(0))
check(lambda: QQbar(0) < NumberField(x^2-2, 'a')(1))
check(lambda: AA(1) == CyclotomicField(1).gen())
for hint in (RR(-2), CC(-2), QQbar(-2), CDF(-2), AA(-2)):
    K = QuadraticField(2, 'a', embedding=hint)
    check(lambda: (AA.has_coerce_map_from(K), QQbar.has_coerce_map_from(K), QQbar(0) + K.gen()))
    check(lambda: AA(0) + K.gen())
    check(lambda: K.gen() * AA(2))
check(lambda: QuadraticField(-2, 'a', embedding=1.5))
check(lambda: QuadraticField(-2, 'a', embedding=AA(1)))
check(lambda: QQbar(QuadraticField(-2, 'a', embedding=CC(0,1)).gen()))
check(lambda: AA(0) + NumberField(x^2-x-1, 'a', embedding=1.6).gen())
check(lambda: NumberField(x^2-x-1, 'a', embedding=-0.6).gen() + AA(0))
check(lambda: QQbar(0) + NumberField(x^3-2, 'u', embedding=1.3).gen())

# 18. Gaussian powers, comparisons and real literal subclasses.
check(lambda: (parent(1^I + RR(1)), parent(0^I), parent(I^I)))
check(lambda: I^2.0000000000000000000)
check(lambda: (gamma(-2.0000000000000000000), parent(gamma(2.0000000000000000000))))
check(lambda: (AA(0) == I-I, I-I == AA(0), QQbar(0) == I-I, I-I == QQbar(0)))
check(lambda: AA(0) < I)
check(lambda: I > AA(0))
check(lambda: (parent(abs(I)), parent(norm(I)), abs(3+4*I), abs(1+I)))
check(lambda: (I.norm(), (2+I).trace(), (3+4*I).norm()))
check(lambda: (I-I)^(-1/1))
check(lambda: 2^(I^2))
check(lambda: parent(CC(1) == I^0))
check(lambda: Zmod(1)(0) <= GF(5)(1))
check(lambda: GF(5)(1) >= Zmod(1)(0))
check(lambda: RR(-oo).gamma())
check(lambda: RR(float('nan')).log_gamma())
check(lambda: parent(AA(2).sqrt()^x))

# 19. The two components of non-finite arguments matter separately.
nan = float('nan')
for C in (CC, ComplexField(80), CDF):
    z = C(nan, 1)
    check(lambda: (gamma(z).imag().is_NaN(), psi(z).imag().is_NaN()))
    check(lambda: gamma(C(0,oo)))
    check(lambda: factorial(C(0,oo)))
    check(lambda: (psi(C(0,oo)), psi(C(0,-oo)), psi(C(1,oo))))
    check(lambda: zeta(C(0,nan)))
    check(lambda: zeta(C(nan,1)))
    check(lambda: gamma(C(1,nan)))
    check(lambda: (C(nan) <= 0, C(0,nan) >= 0, C(0,nan) == 0, C(nan) < 0))
    check(lambda: (C(2) > 1.5, 1.5 < C(2), C(2) <= 2.0000000000000000000))
    check(lambda: parent(N(C(1),54)), True)
    check(lambda: parent(N(C(1),40)))
for C in (CC, ComplexField(20), ComplexField(80)):
    check(lambda: (C(2^-1100) > CDF(0), C(2^1100) == CDF(oo)))
    check(lambda: (CDF(0) < C(2^-1100), CDF(oo) == C(2^1100)))
check(lambda: (CC(2^1100)+I, I+CC(2^1100), I*CC(2^-1100)))
check(lambda: (ComplexField(80)(2^1100).n(), ComplexField(80)(2^-1100).n()))

# 20. Continuation, cancellation and special functions in sums.
for bits in (53, 80):
    # Sage 10.10 at 53 bits prints (NaN - 1.31695789692482*I, NaN + 1.31695789692482*I)
    # Sage 10.10 at 80 bits prints (NaN - 1.3169578969248167086250*I, NaN + 1.3169578969248167086250*I)
    # Certified N cancels opposite imaginary parts exactly and adds like signs.
    check(lambda: (N(arccos(2)+arcsin(2), bits), N(arccos(2)+arcsin(-2), bits)))
    # Sage 10.10 at both precisions prints (NaN, NaN)
    # These sums use the whole-expression fallback. At 53 bits pyjs continues
    # arccos, but native without NumPy raises NotImplementedError. At 80 bits
    # pyjs refuses erf (NotImplementedError). Native zeta raises ModuleNotFoundError
    # without mpmath before reaching erf, a known divergence on master.
    check(lambda: (N(arccos(2)+zeta(3), bits), N(arccos(2)+erf(1), bits)))
    # Sage 10.10 at 53 bits prints (NaN, NaN, NaN + 3.14159265358979*I)
    # Sage 10.10 at 80 bits prints (NaN, NaN, NaN + 3.1415926535897932384626*I)
    # Certified N continues arccosh below 1, including negative arguments.
    check(lambda: (N(arccosh(-pi), bits), N(arccosh(1/2), bits), N(arccosh(-1/2), bits)))
    # Sage 10.10 at 53 bits prints (1.57079632679490*I, -1.31695789692482 + 3.14159265358979*I, 0.000000000000000)
    # Sage 10.10 at 80 bits prints (1.5707963267948966192313*I, -1.3169578969248167086250 + 3.1415926535897932384626*I, NaN)
    # Certified N resolves 1 - 2^-70 before continuing below the cut.
    check(lambda: (N(arccosh(0), bits), N(arccosh(-2), bits), N(arccosh(1-2^-70), bits)))

# Wide components and lower precision in the reflected direction.
check(lambda: (CC(2^1100)+CDF(1), CC(1)*ComplexField(80)(2^-1100)))
check(lambda: (CDF(2)*RealField(20)(1), RealField(20)(1)-CDF(2)))
# Sage 10.10 prints (0.000000000000000, 3.14159265358979*I)
# Certified N keeps the half-ulp displacement at both branch points.
check(lambda: (N(arccosh(1+2^-53)), N(arccosh(-1-2^-53))))

# 21. Compositions with arccosh below the real domain.
for bits in (53, 80):
    check(lambda: (N(cosh(arccosh(1/2)), bits), N(cosh(arccosh(pi/4)) + 1, bits)))
    check(lambda: (N(exp(arccosh(1/2)), bits), N(e^(-arccosh(2/3)), bits)))
    check(lambda: (N(sinh(arccosh(1/2)), bits).imag(), N(tanh(arccosh(1/2)), bits).imag()))
    # Sage 10.10 at 53 bits prints (-0.500000000000000 + 0.866025403784439*I, NaN)
    # Sage 10.10 at 80 bits prints (-0.50000000000000000000000 + 0.86602540378443864676372*I, NaN)
    # Certified N continues arccosh inside the exponential as well.
    check(lambda: (N(exp(2*arccosh(1/2)), bits), N(exp(arccosh(1/2)+1), bits)))
check(lambda: N(exp(pi*arccosh(1/2)), 80))

# 22. Gaussian powers of one stay symbolic but compare by value.
check(lambda: (1^I, parent(1^I), bool(1^I == 1), bool(1^I != 1)))
check(lambda: (bool(1 == QQ(1)^(-I)), bool(1 != (I^0)^(1+I)), bool(1^I == 1^(I/2))))
check(lambda: (bool(1^I <= 1), bool(AA(1) >= 1^I), bool(1^I == QQbar(1)), bool(CC(1) == 1^I), bool(1^I > QQbar(I)), bool(QQbar(I) < 1^I)))

# 23. One root in different embedding targets, in both orders.
K = QuadraticField(2, 'a')
L = QuadraticField(2, 'a', embedding=CC(sqrt(2)))
check(lambda: (K == L, K.gen() == L.gen(), L.gen() != K.gen(), K.gen() == -L.gen()))
check(lambda: (K.has_coerce_map_from(L), L.has_coerce_map_from(K), K(L.gen()), L.coerce(K.gen())))
check(lambda: (K.gen()+L.gen(), L.gen()-K.gen(), K.gen()*L.gen(), L.gen()/K.gen()))
for hint in (1.6, -0.6):
    K = NumberField(x^2-x-1, 't', embedding=hint)
    L = NumberField(x^2-x-1, 't', embedding=CC(hint))
    check(lambda: (K.gen() == L.gen(), L.gen() == K.gen(), 2*K.gen()+1 != 2*L.gen()+1))
check(lambda: NumberField(x^3-2, 'u', embedding=QQbar(1)).gen() == NumberField(x^3-2, 'u', embedding=AA(1)).gen())

# A number of SR and an algebraic number meet as numbers (the parents of the irrational results: test_numeric_coercion.deviations.md)
s, i, S = AA(5).sqrt(), QQbar(I), AA(3).sqrt()
check(lambda: (SR(2) + s, s - SR(2), SR(1/2)*s, s/SR(2), SR(I)*QQbar(3), SR(2)/s, i*SR(2), parent(i*SR(2)), parent(AA(2) + SR(3))))
check(lambda: (SR(1.5) - s, s*SR(RR(2)), SR(RDF(2))/s, parent(SR(1.5) + s)))
check(lambda: (s*SR(I), SR(I) - S))
check(lambda: (parent(SR(2) + s), parent(s*SR(I))))
check(lambda: s/SR(0))
check(lambda: (matrix(SR, [[2]])*matrix(AA, [[s]]), matrix(SR, [[i]])*s, matrix(SR, [[s, 2], [2, s]]).det()))
for f in (lambda: SR(2.5)/AA(0), lambda: SR(RDF(0.1))/(s - s), lambda: SR(0.0)/QQbar(0), lambda: AA(0)/SR(0.0)):
    check(f)
check(lambda: (SR(0.0) - AA(0), AA(0) - SR(0.0), SR(0.0) - AA(2), sin(SR(0.0) + AA(2)), parent(SR(0.0) - QQbar(I)), SR(0.0) - s))
check(lambda: (RDF(AA(10^400)), SR(RDF(2.5))*AA(10^400), SR(RDF(2.5)) - AA(10^400), SR(RDF(2.5))*AA(10^300)))

# An algebraic number without an exact expression here, beside sqrt(2): an algebraic number, too
c, z = AA(2)^(1/3), matrix(QQ, 3, [0,0,2,1,0,0,0,1,0]).eigenvalues()[0]
check(lambda: (sqrt(2) + c, c + sqrt(2), sqrt(2) - c, c - sqrt(2), sqrt(2)*c, c*sqrt(2), sqrt(2)/c, c/sqrt(2)))
check(lambda: (sqrt(3)*z, z*sqrt(3), (1 + sqrt(2))*c, c - sqrt(2)*I, 2^(1/3)/c == 1, sqrt(3)*QQbar(c), parent(sqrt(2) + c)))
check(lambda: (sqrt(3)*vector(AA, [c, 1]), vector(AA, [c, 1])*sqrt(3), sqrt(3)*matrix(AA, 1, [c]), matrix(AA, 1, [c])/sqrt(3)))
for f in (lambda: c + pi, lambda: x*c, lambda: c - 1.5*sqrt(2), lambda: (sqrt(2) - sqrt(2))/c, lambda: c/(sqrt(2)*sqrt(2) - 2)):
    check(f)
