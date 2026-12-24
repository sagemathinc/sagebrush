# Powers of 0 and of units to complex exponents, digamma at any precision,
# sums in a coarse real field and embedded quadratic fields, recorded with
# Sage 10.10.  Rows where Sage's own answer is wrong are left out: see
# test_numeric_zero_powers.deviations.md.
import sys
sys.tracebacklimit = 0
x = var('x')

def check(f):
    try:
        print(f())
    except Exception as exc:
        print(type(exc).__name__)

# 1. A power of 0 or 1 to a Gaussian exponent is held for display, and
# evaluated by a comparison, an operation or an approximation.
for z in (1+I, 1/2+I, 2-3*I, (1+I)/2):
    check(lambda: (0^z, parent(0^z), bool(0^z == 0), bool(0^z != 0), bool(0 == 0^z), bool(0^z)))
    check(lambda: (N(0^z), N(0^z, 100), numerical_approx(0^z, digits=30), parent(N(0^z))))
    check(lambda: (0^z*2, 0^z*pi, x*0^z, 1-0^z, I*0^z, -(0^z), abs(0^z), 0^z/2, (0^z)^2))
    check(lambda: (bool(0^z < 1), bool(0^z >= 0), bool(0^z <= 0), bool(0^z > 0), bool(0^z == 1), bool(0^z == x)))
check(lambda: (bool(0^(1+I) == 0^(2+I)), bool(0^(1+I) + 1 == 1), bool(0^(1+I)*x == 0), bool(0^(1+I) + x == x)))
check(lambda: (bool(0^(1+I) == QQbar(0)), bool(QQbar(0) == 0^(1+I)), bool(AA(0) >= 0^(1+I)), bool(0^(1+I) == CC(0))))
check(lambda: (0^(1+I) in [0], (0^(1+I)).is_zero(), matrix([[0^(1+I)]]).is_zero(), (0^(1+I)).simplify()))
check(lambda: (sin(0^(1+I)), bool(sin(0^(1+I)) == 0), N(cos(0^(1+I)) + 1)))
check(lambda: 1/0^(1+I))
check(lambda: 0^(1+I)/0^(1+I))
check(lambda: (0^(1+I))^(-1))
check(lambda: (2*1^I, 1-1^I, 1^I*I, 1^I/2, 1^I+1^I, -(1^I), (1^I)^2, (1^I).simplify()))
check(lambda: (bool(1^I + 1 == 2), bool(2*1^I == 2), bool(1^I < 2)))

# 2. Undefined powers: held, then an error once evaluated.
for z in (I, -I, 2*I, I/2, -1+I, -1/2-2*I):
    check(lambda: (0^z, parent(0^z)))
    check(lambda: N(0^z))
    check(lambda: N(0^z, 100))
    check(lambda: bool(0^z == 0))
    check(lambda: 0^z*2)
    check(lambda: -(0^z))
check(lambda: bool(0^I > 0))
check(lambda: bool(0^I == oo))
check(lambda: bool(0^(1+I) == 0^I))
check(lambda: (0^I).is_zero())
check(lambda: (0^I).simplify())
check(lambda: 0^((I^2)/2))
check(lambda: 0^((I^2)*3/2))
check(lambda: (I-I)^(-1/2))
check(lambda: 0^(-1/2))
check(lambda: 0^((-I^2)/2))
check(lambda: 0^(I^2))

# 3. From SR's 0, or by substitution, the power is evaluated at once.
check(lambda: (SR(0)^(1+I), 0^SR(1/2+I), SR(0)^SR(2-I), (x^(1+I)).subs(x=0), (0^x).subs(x=1+I), (0^(x+I)).subs(x=1)))
check(lambda: SR(0)^I)
check(lambda: 0^SR(-1+I))
check(lambda: SR(0)^((I^2)/2))
check(lambda: (x^I).subs(x=0))
check(lambda: (0^x).subs(x=I-1))
check(lambda: ((0^I).subs(x=1), (1^I).subs(x=1)))

# 4. Real and complex constant exponents.
check(lambda: (0^pi, 0^pi + 1, bool(0^pi == 0), bool(0^sqrt(2) == 0), bool(0^pi < 1), N(0^pi + 1), bool(0^pi == 0^(1+pi))))
check(lambda: (bool(0^(1+pi*I) == 0), N(0^pi) == 0))
check(lambda: N(0^(pi*I)))
check(lambda: N(0^(-1+pi*I)))
check(lambda: N(0^(-pi)))
check(lambda: bool(0^(-pi) == 0))
check(lambda: bool(0^(pi*I) == 0))

# 5. Units to complex powers, and roots, against closed forms.
check(lambda: (bool(I^I == e^(-pi/2)), bool((-1)^I == e^(-pi)), bool((-I)^I == e^(pi/2)), bool(I^(1+I) == I*e^(-pi/2))))
check(lambda: (bool((-1)^(1+I) == -(-1)^I), bool((-1)^(1+I) == -e^(-pi)), bool(I^(1+I) == I*I^I), bool((-1)^(1+I) == (-1)^(1-I))))
check(lambda: (bool((-1)^(1+I) < 0), bool((-1)^I > 0), bool(I^I < 1), bool(I^I == 0), bool(I^I == (-1)^(I/2))))
check(lambda: (N(I^I), N((-1)^I, 100), N(I^(1/3+I)), N((-1)^(1/3+I)), (-1)^(1+I)))
check(lambda: (bool((-8)^(1/3) == 1+I*sqrt(3)), bool((-8)^(1/3) == -2), bool((-4)^(1/4) == 1+I), bool((2*I)^(1/2) == 1+I)))
check(lambda: (bool((-7+24*I)^(1/2) == 3+4*I), bool((-7-24*I)^(1/2) == 3-4*I), bool((-7-24*I)^(1/2) == -3+4*I)))
check(lambda: (bool((-1)^(-5/3) == (-1)^(1/3)), bool(I^(-1/2) == (1-I)/sqrt(2)), bool((2+11*I)^(1/3) == 2+I)))

# 6. Digamma: correctly rounded at every precision.
check(lambda: (psi(3.00000000000000000000), parent(psi(3.00000000000000000000))))
check(lambda: (psi(-0.500000000000000000000), psi(-1000000.50000000000000)))
check(lambda: (psi(1.0000000000000000000e30), psi(1.0000000000000000000e-30), psi(-1.0000000000000000000e-30), psi(1.0000000000000000000e4000)))
for p in (10, 24, 54, 113, 250):
    R = RealField(p)
    check(lambda: [psi(R(q)) for q in (1/3, -1/3, 5/2, -7/2, 1001/7, -99/13, 1/2^300, -1/2^300, 2^200/3, 22/15)])
for rnd in ('RNDU', 'RNDD', 'RNDZ'):
    R = RealField(80, rnd=rnd)
    check(lambda: [psi(R(q)) for q in (5/3, -5/3, 1/2^300, -1/2^300, 2^500)])
check(lambda: (psi(RealField(100)(0)), psi(RealField(100)(-3)), psi(RealField(100)(oo)), psi(RR(2^3000/3))))

# 7. CC with a real field of fewer bits.
for a in (RealField(20)(1/3), RealField(2)(1), RealField(52)(1/3), RealField(20)(oo), RealField(20)(0)):
    check(lambda: (CC(2,3) + a, a + CC(2,3), CC(2,3) - a, a - CC(2,3), parent(CC(2,3) + a)))
check(lambda: (CC(1/3,1/7) + RealField(20)(1/3), RealField(100)(1/3) + CC(2,3), CC(1/3,1/7) - RealField(52)(1/3)))

# 8. Embedded quadratic fields meet in the left operand's field.
X = polygen(QQ, 'X')
S = NumberField(X^2-X-1, 't', embedding=1.6)
T = NumberField(X^2-X-1, 't', embedding=-0.6)
C = NumberField(X^2-X-1, 't', embedding=CC(-0.6))
P, M = NumberField(X^2-5, 's', embedding=2.2), NumberField(X^2-5, 's', embedding=-2.2)
F, G = NumberField(2*X^2+3*X-1, 'e', embedding=0.28), NumberField(4*X^2-68, 'f', embedding=-4.1)
W, Z = NumberField(X^2+X+1, 'w', embedding=CC(-0.5,-0.8)), CyclotomicField(3)
for A, B in ((S, T), (T, S), (S, C), (C, S), (P, M), (S, M), (M, S), (F, G), (G, F), (W, Z), (Z, W), (QuadraticField(5), S)):
    a, b = A.gen(), B.gen()
    check(lambda: (a + b, a - b, a*b, a/b, parent(a + b) is A, A(b), A.coerce(b), A.has_coerce_map_from(B), b in A))
    check(lambda: (a == b, a == 1 - b, a == -b, a == A(b), A(b) == b))
N3 = NumberField(X^2-X-1, 't')
D, E = NumberField(X^3-2, 'd', embedding=1.2), NumberField(X^3-2, 'd', embedding=CC(-0.6,1.09))
for A, B in ((S, N3), (N3, S), (D, E), (S, QuadraticField(2)), (S, Z)):
    check(lambda: A.gen() + B.gen())
    check(lambda: A.gen() == B.gen())

# 9. An undefined power of 0 as part of an expression: equal expressions are
# equal, the rest decides where it cancels, and substitution leaves it.
f = function('f')
z = 0^(-pi)
check(lambda: (bool(z == 0^(-pi)), bool(z != 0^(-pi)), {z: 1}[0^(-pi)], z in [0^(-pi)], bool(1/0^pi == z), bool(0^(pi*I) == 0^(pi*I))))
check(lambda: (bool(x + z == x + 0^(-pi)), bool(x + z == 2*x + z), bool(z == z + 1), bool(z < z), bool(z <= z)))
check(lambda: (bool(f(0^I) == f(0^I)), bool(f(0^I) != f(0^I)), bool(x^(0^I) == x^(0^I)), {f(0^I): 3}[f(0^I)], bool(sin(0^I) == sin(0^I))))
check(lambda: (vector([z, 1]) == vector([z, 1]), bool(0^I + 1 == 0^I + 1), bool(0^I + x == 0^I + x)))
check(lambda: bool(0^I == 0^I))
check(lambda: bool(0^(-1+I) == 0^(-1+I)))
check(lambda: bool(f(0^I) == f(0^(2*I))))
check(lambda: bool(sin(0^I) == 0))
check(lambda: bool(z < 0))
check(lambda: ((f(0^I)*x).subs(x=2), (f(0^(1+I))*x).subs(x=2), (x < 1^I).subs(x=0), (x == 0^I).subs(x=1), (x < 0^(1+I)).subs(x=0)))
check(lambda: ((f(1^I) + x).subs(x=1), (sin(0^(1+I))*x).subs(x=2), (x^(0^I)).subs(x=2), ((0^(1+I))^x).subs(x=2)))
check(lambda: ((0^I)^x).subs(x=2))
check(lambda: (f(0^I)*x^I).subs(x=0))

# 10. Powers of a held power: evaluated for an integer exponent, or where the
# product of the exponents is real.
check(lambda: ((0^(1+I))^(1/2), sqrt(0^(1+I)), sqrt(1^I), sqrt(0^I), (1^I)^(1/3), (0^(1+I))^(-1/2), (0^(1+I))^SR(1/2)))
check(lambda: ((0^(1+I))^I, (0^(1+I))^(1+I), (0^(1+I))^(1-I), (1^I)^I, (0^I)^0, (0^I)^1, (0^(1+I))^3, (1^I)^(-1)))
check(lambda: (0^I)^2)
check(lambda: (0^I)^I)
check(lambda: (0^(1+I))^(-1+I))
check(lambda: bool((0^(1+I))^I == 0))
check(lambda: (bool(sqrt(1^I) == 1), bool(sqrt(0^(1+I)) == 0), N(sqrt(0^(1+I))), N(sqrt(1^I))))

# 11. Nested and symbolic powers of units, by the principal logarithm.
check(lambda: (bool((-1)^(7/3+2*I) == (-1)^(1/3)*e^(-2*pi)), bool((I^I)^I == -I), bool((-1)^(I*sqrt(2)) == e^(-pi*sqrt(2)))))
check(lambda: (bool(abs((-1)^(1+I)) == e^(-pi)), bool((-1)^(1+pi*I) == -e^(-pi^2)), bool((I^(5/2+I))^2 == I^(5+2*I))))
check(lambda: (bool(((-1)^(1/2+I))^(1/2) == I^(1/2+I)), bool(I^(1/3+I) == I^(1/3)*e^(-pi/2)), bool((-1)^(1/6+I) == I^(1/3)*e^(-pi))))

# 12. psi at 1 and 2 in coarse and directed fields, and in RR and CC.
for p in (2, 10, 20, 53, 64, 200):
    for rnd in ('RNDN', 'RNDU', 'RNDD', 'RNDZ'):
        R = RealField(p, rnd=rnd)
        check(lambda: [psi(R(k)).exact_rational() for k in (1, 2, 3)])
check(lambda: (psi(RealField(20)(2)).str(), psi(1.0), psi(2.0), psi(-0.5), psi(0.1), psi(-1e15-0.5), psi(CC(-0.5)), psi(SR(-0.5))))
check(lambda: [psi(RR(k)/7).exact_rational() for k in (-20, -9, 1, 5, 12, 100, 7001)])
check(lambda: (psi(RR(0)), psi(RR(-2)), psi(RR(1e-310)), psi(RR('1e400'))))

# 13. A number field element and a polynomial meet in a polynomial ring over
# the field, never at x = the generator.
a, b, c = QuadraticField(2,'a').gen(), QuadraticField(8,'b').gen(), NumberField(X^3-2,'c').gen()
KX, LX, ZX = polygen(a.parent(),'X'), polygen(b.parent(),'X'), polygen(ZZ,'X')
check(lambda: (X*(a+b), (X+a)*(X+b), X*a, a*X, X+a, a-X, X-a, (X^2+1)/a, a/X, X == a, (a+X^2)*b, (X^2+1)-b))
check(lambda: (ZX*a, polygen(QQ,'a')*a, KX*b, KX+b, b*KX, b-KX, KX-b, KX/b, X*c, c-X, CyclotomicField(5).gen()*X + 1, sum([X,a,1])))
check(lambda: [parent(t) is KX.parent() for t in (X*a, X*a*b, KX*b, KX*LX, X.parent()(3)*a, X.parent()(3)+a, a*X.parent()(0), KX+LX.parent()(0))])
check(lambda: ((KX+a)*(LX-b), (KX+a)-(LX+b/2), KX+a == LX+b/2, KX+a == LX+b, LX+b/2 == KX+a, hash(KX+a) == hash(LX+b/2)))
check(lambda: KX*c)
check(lambda: a.parent()(X+1))

# 14. Directed coarse reals minus a CC: rounded as CC - real, then negated.
for p in (3, 20, 52, 53):
    for rnd in ('RNDN', 'RNDU', 'RNDD', 'RNDZ'):
        R = RealField(p, rnd=rnd)
        for u, v in ((R(1), CC(1/7)), (R(1/3), CC(1/7,2/3)), (-R(1/3), CC(1/7,-2/3))):
            check(lambda: ((u-v).real().exact_rational(), (u-v).imag().exact_rational(), u-v == -(v-u)))

# 15. psi past the largest number: rounded in the field's direction.
for rnd in ('RNDN', 'RNDU', 'RNDD', 'RNDZ'):
    R = RealField(20, rnd=rnd)
    q = R(0).nextabove()
    check(lambda: [(psi(k*q).is_infinity(), psi(k*q) == R(oo).nextbelow(), psi(k*q) == R(-oo).nextabove()) for k in (1,2,3,5,-1,-2,-3,-5)])

# 16. Substitution keeps a power of 0 or 1 that was there and evaluates one it forms.
y = var('y'); h = 0^(1+I)
for g in (lambda: (x^I+x*sin(0^I)).subs(x=0), lambda: (x^I+sin(0^I)).subs(x=0), lambda: f(x^I).subs(x=0), lambda: (x^I*f(0^I)).subs(x=0), lambda: (x*y).subs(x=0^I), lambda: (2*x).subs(x=0^I), lambda: (x^y).subs(x=0,y=I)):
    check(g)
check(lambda: ((x^(1+I)+f(h)).subs(x=0), (sin(x^(1+I))+x*sin(h)).subs(x=0), (x+sin(0^I)).subs(x=0), f(x^(1+I)).subs(x=0), (f(0^I)+x).subs(x=f(0^I)), (f(1^I)+x^I).subs(x=1)))
check(lambda: ((x*y).subs(x=h), (x+y).subs(x=h,y=h), (x^2).subs(x=h), sqrt(x).subs(x=h), (f(h)+x).subs({f(h): 3}), f(h,x).subs({h: x}), (x^y+f(h)).subs(x=0,y=1+I), (f(x)*f(h)).subs(x=h)))

# 17. Nested powers of 0, and exponents past the doubles.
for z in (lambda: (0^pi)^(1+I), lambda: (h)^(1+I), lambda: (0^pi)^pi, lambda: ((0^pi)^pi)^(2+I), lambda: ((0^pi)^(1+I)+1)^2 - 1, lambda: (0^pi)^I, lambda: (0^pi)^(-1), lambda: 0^(1+I*exp(1000)), lambda: 0^(exp(1000)*(1+I)), lambda: 0^(exp(-1000)+I), lambda: 0^(-1+I*exp(1000)), lambda: 0^(I*exp(1000))):
    check(lambda: (bool(z() == 0), z().is_zero(), bool(N(z()) == 0)))

# 18. Roots of unity in radicals, and powers of an absolute value.
r2 = sqrt(2)
for u, v in ((I^(1/2+I), (1+I)/r2*e^(-pi/2)), ((-1)^(1/3+I), (1+I*sqrt(3))/2*e^(-pi)), (I^(1/3+I), (sqrt(3)+I)/2*e^(-pi/2)), ((-I)^(1/2+I), (1-I)/r2*e^(pi/2)), ((-1)^(3/4+I), (I-1)/r2*e^(-pi)), (I^(1/2+I)+1, (1+I)/r2*e^(-pi/2)+1), (I^(1/2+I)*x, x*(1+I)/r2*e^(-pi/2)), (sqrt(I), (1+I)/r2), (I^(1/2+I), (1-I)/r2*e^(-pi/2)), ((-1)^(1/12+I), ((sqrt(6)+r2)/4+I*(sqrt(6)-r2)/4)*e^(-pi))):
    check(lambda: (bool(u == v), bool(u != v), bool(v == u), (u-v).is_zero()))
check(lambda: (bool(abs(I^I)^I == -I), bool(abs(I^I)^I != -I), bool(abs(I^(1+I))^(2*I) == -1), bool(abs(I^I)^(1+I) == -I*e^(-pi/2)), bool((2*I^I)^I == -I*2^I), bool(sqrt(I^I)^(2*I) == -I)))

# 19. A coarse real minus a complex number: a part that cancels is +0.
for p in (2, 10, 40):
    for rnd in ('RNDN', 'RNDU', 'RNDD', 'RNDZ'):
        R = RealField(p, rnd=rnd)
        check(lambda: (R(1)-CC(1), log(R(1)-CC(2)), (R(1)-CC(2)).argument(), (R(1)-CC(2))^(1/3), R(1)-CC(1,1), R(0)-CC(0), -R(0)-CC(0), R(0)-CC(1)))

# 20. Substitution: a value that forms another power of 0, a rule on an
# exponent, and a variable named like the placeholders.
g = x^(1+I); v = var('_held0_')
for t in (lambda: g^(1+I), lambda: g^(1+I) + 5*y, lambda: 1/(1+g^(1+I)), lambda: g^(-1+I), lambda: g^I + 1, lambda: f(g^(1+I))):
    check(lambda: t().subs(x=0))
check(lambda: ((x*y)^I).subs({x: h}))
check(lambda: ((v+x+f(h)).subs(x=1), (v*x+f(h)).subs(x=2)))
check(lambda: (f(h).subs({SR(1+I): 2}), f(0^I).subs({SR(0): 1}), f(1^I).subs({SR(1): 2}), (x+f(1^I)).subs({SR(1): 2})))

# 21. Units to rational powers inside other powers; the zero test beside
# high powers of sums.
w = (-1)^(1/3); q = var('q')
check(lambda: (bool(w^I == e^(-pi/3)), (w^I - e^(-pi/3)).is_zero(), bool(w*w^I == w*e^(-pi/3)), bool(sqrt(I)^I == e^(-pi/4))))
check(lambda: (N(w^I), N(sqrt(I)^I), (abs(w)-1).is_zero(), bool((-I)^(1/5) == (-1)^(-1/10)), bool((-I)^(1/5) == (-1)^(1/10))))
check(lambda: ((w/(x+y+q+1)^14 - 1).is_zero(), bool((-1)^I*w/(x+y+q+1)^14 == 1)))
check(lambda: (bool((x+y+1)^60*w*(-1)^I == (x+y+1)^60*w*(-1)^I + 1), bool((x+y+1)^60*w*(-1)^I == (x+y+1)^60*w*(-1)^I)))

# 22. Polynomials beside elements of embedded fields: the common ring, its
# scalars, equality in both orders.
X = polygen(QQ, 'X'); K = QuadraticField(2, 'a'); L = QuadraticField(8, 'b'); a = K.gen(); b = L.gen(); U = polygen(K, 'X')
p = (X+a) - X; t = U/b
check(lambda: (a == p, p == a, a != p, a in [p], p in [a], hash(a) == hash(p), b == (U+b)-U, (U+b)-U == b))
check(lambda: (t.denominator(), t.parent() == U.parent(), t.parent().is_field(), ((X^2+1)/a).denominator(), (((1+a)/6)*U + a/4).denominator(), (U*0).denominator()))
check(lambda: (U*b, b*U, U+b, b-U, U-b, b/U, (U^2+1)//b, (U+1)%b))
for e in (b, L(3), L(0), 1+b/2):
    for q in (U, 2*U^2+a*U+1, U.parent()(a), U.parent()(0)):
        check(lambda: (e+q, q-e, e-q, e*q, q*e, e == q, q == e, (q*e).parent() == U.parent()))
        check(lambda: (q/e, (q/e).parent() == U.parent()))

# 23. 13 bits.
for rnd in ('RNDN', 'RNDU', 'RNDD', 'RNDZ'):
    R = RealField(13, rnd=rnd); q = R(0).nextabove().nextabove()
    check(lambda: (psi(q).is_infinity(), psi(q) == R(-oo).nextabove(), (R(1)-CC(2)).argument(), (R(1)-CC(2,1)).argument()))
