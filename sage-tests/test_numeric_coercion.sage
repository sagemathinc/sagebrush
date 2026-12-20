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
check(lambda: (N(arccos(2)), N(arccos(-3/2), 80), N(arccos(pi)), N(arcsin(2))))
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
