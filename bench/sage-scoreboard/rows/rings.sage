# Rings and fields: constructing them, their elements, and basic properties.
# Owner: coercion/parents/structure lead.

#@ integers zz-repr
ZZ
#@ integers zz-elt-ops
(ZZ(17) // 5, ZZ(17) % 5, ZZ(-17) // 5, ZZ(-17) % 5)
#@ integers zz-gcd-xgcd
xgcd(ZZ(240), ZZ(46))
#@ integers zz-is-prime
[n for n in range(1, 40) if ZZ(n).is_prime()]
#@ integers zz-factor
factor(ZZ(360))
#@ integers zz-divisors
ZZ(60).divisors()
#@ integers zz-digits
ZZ(2024).digits(10)
#@ integers zz-nbits
(ZZ(1000).nbits(), ZZ(1000).ndigits())
#@ integers zz-sqrt-exact
(ZZ(144).sqrt(), ZZ(144).is_square(), ZZ(145).is_square())
#@ integers zz-is-field
(ZZ.is_field(), ZZ.characteristic(), ZZ.is_finite())
#@ integers zz-big-pow
ZZ(3)^100
#@ integers zz-unit-group
(ZZ(1).is_unit(), ZZ(-1).is_unit(), ZZ(2).is_unit())
#@ rationals qq-repr
QQ
#@ rationals qq-elt
QQ(6)/QQ(4)
#@ rationals qq-num-den
q = QQ(-22)/7
(q.numerator(), q.denominator(), q.floor(), q.ceil(), q.round())
#@ rationals qq-from-string
QQ('3/12')
#@ rationals qq-from-float
QQ(0.75)
#@ rationals qq-pow
(QQ(2)/3)^-3
#@ rationals qq-height
(QQ(-22)/7).height()
#@ rationals qq-continued-fraction
continued_fraction(QQ(415)/93)
#@ finite-fields gf-prime
GF(7)
#@ finite-fields gf-prime-elt
F = GF(7)
(F(3) + F(5), F(3) * F(5), F(3)^-1, F(3)/F(5))
#@ finite-fields gf-prime-order
(GF(101).order(), GF(101).characteristic(), GF(101).is_field())
#@ finite-fields gf-mult-order
GF(13)(2).multiplicative_order()
#@ finite-fields gf-prime-gen
GF(13).multiplicative_generator()
#@ finite-fields gf-sqrt
GF(13)(10).sqrt()
#@ finite-fields gf-is-square
[a for a in GF(11) if a.is_square()]
#@ finite-fields gf-ext-repr
GF(9, 'a')
#@ finite-fields gf-ext-modulus
GF(8, 'a').modulus()
#@ finite-fields gf-ext-arith
K.<a> = GF(9)
(a^2, a^4, a^8, (a + 1)^-1)
#@ finite-fields gf-ext-order
K.<a> = GF(16)
(K.order(), a.multiplicative_order(), K.degree())
#@ finite-fields gf-ext-list-len
len(list(GF(27, 'b')))
#@ finite-fields gf-ext-minpoly
K.<a> = GF(25)
(a^3).minpoly()
#@ finite-fields gf-ext-frobenius
K.<a> = GF(27)
(a^3 == K.frobenius_endomorphism()(a))
#@ finite-fields gf-not-prime-power
GF(6)
#@ integers-mod zmod-repr
Zmod(12)
#@ integers-mod zmod-arith
R = Zmod(12)
(R(5) * R(7), R(5)^-1, R(4) + R(9))
#@ integers-mod zmod-noninvertible
Zmod(12)(4)^-1
#@ integers-mod zmod-units
Zmod(12).unit_group_order()
#@ integers-mod zmod-is-field
(Zmod(12).is_field(), Zmod(13).is_field())
#@ integers-mod zmod-lift
(Mod(-3, 10), Mod(-3, 10).lift(), Mod(7, 10).parent())
#@ integers-mod zmod-crt
crt(2, 3, 5, 7)
#@ integers-mod zmod-power-mod
power_mod(3, 1000, 101)
#@ integers-mod zmod-sqrt
Mod(4, 15).sqrt(all=True)
#@ reals rr-repr
RR
#@ reals rr-pi
RR(pi)
#@ reals rr-prec
RealField(100)(2).sqrt()
#@ reals rr-elt-ops
x = RR(2.5)
(x.floor(), x.ceil(), x.round(), x.trunc(), x.frac())
#@ reals rr-exact-rational
RR(1/3).exact_rational()
#@ reals rr-sqrt-neg
RR(-4).sqrt()
#@ reals rr-log
RR(100).log(10)
#@ reals rdf-repr
(RDF, RDF(1/3))
#@ reals rdf-ops
RDF(2).sqrt() * RDF(3)
#@ complexes cc-repr
CC
#@ complexes cc-elt
CC(1, 2) * CC(3, -1)
#@ complexes cc-abs-arg
z = CC(3, 4)
(abs(z), z.real(), z.imag(), z.conjugate())
#@ complexes cc-i
CC.gen()^2
#@ complexes cdf-elt
CDF(1, 1)^8
#@ complexes complexfield-prec
ComplexField(80)(1, 1).sqrt()
#@ algebraic qqbar-sqrt2
QQbar(2).sqrt()
#@ algebraic qqbar-minpoly
(QQbar(2).sqrt() + QQbar(3).sqrt()).minpoly()
#@ algebraic qqbar-exact-eq
QQbar(2).sqrt()^2 == 2
#@ algebraic qqbar-i
QQbar(-1).sqrt()
#@ algebraic aa-sign
(AA(2).sqrt() - AA(3)/2).sign()
#@ algebraic aa-nth-root
AA(8).nth_root(3)
#@ algebraic qqbar-radical-expr
QQbar(5).sqrt().radical_expression()
#@ number-fields nf-define
K.<a> = NumberField(x^2 - 5)
K
#@ number-fields nf-degree-disc
K.<a> = NumberField(x^3 - 2)
(K.degree(), K.discriminant())
#@ number-fields nf-elt-arith
K.<a> = NumberField(x^2 - 5)
((1 + a)^3, (1 + a)^-1)
#@ number-fields nf-elt-norm-trace
K.<a> = NumberField(x^2 - 5)
((2 + 3*a).norm(), (2 + 3*a).trace())
#@ number-fields nf-minpoly
K.<a> = NumberField(x^3 - 2)
(a^2 + 1).minpoly()
#@ number-fields nf-ring-of-integers
K.<a> = NumberField(x^2 - 5)
K.ring_of_integers().basis()
#@ number-fields nf-class-number
QuadraticField(-23).class_number()
#@ number-fields nf-quadratic
K = QuadraticField(-1, 'i')
(K, K.gen()^2)
#@ number-fields nf-cyclotomic
K = CyclotomicField(5)
(K.degree(), K.gen()^5)
#@ number-fields nf-units
K.<a> = QuadraticField(2)
K.units()
#@ number-fields nf-is-galois
(NumberField(x^3 - 2, 'a').is_galois(), CyclotomicField(7).is_galois())
#@ number-fields nf-embeddings
K.<a> = NumberField(x^2 - 2)
[e(a) for e in K.embeddings(RR)]
#@ number-fields nf-reducible
NumberField(x^2 - 4, 'a')
#@ number-fields nf-factor-ideal
K.<i> = QuadraticField(-1)
K.ideal(5).factor()
#@ quotient-rings quo-zz
R = ZZ.quo(6*ZZ)
(R, R(5) + R(4))
#@ quotient-rings quo-poly
R.<x> = QQ[]
S.<t> = R.quo(x^2 + 1)
(S, t^2, (t + 1)^3)
#@ quotient-rings quo-poly-gf
R.<x> = GF(2)[]
S.<t> = R.quotient(x^3 + x + 1)
(t^7, S.is_field())
#@ ideals ideal-zz
I = ZZ.ideal(12, 18)
(I, I.gen())
#@ ideals ideal-poly
R.<x, y> = QQ[]
I = R.ideal(x^2 - y, y^2 - 1)
I.groebner_basis()
#@ ideals ideal-contains
R.<x, y> = QQ[]
I = R.ideal(x - y)
(x^2 - y^2 in I, x + y in I)
#@ ideals ideal-dimension
R.<x, y, z> = QQ[]
R.ideal(x*y, z).dimension()
#@ series power-series
R.<t> = PowerSeriesRing(QQ)
1/(1 - t - t^2) + O(t^8)
#@ series power-series-exp
R.<t> = PowerSeriesRing(QQ, default_prec=6)
exp(t)
#@ series power-series-inverse
R.<t> = PowerSeriesRing(QQ, default_prec=5)
(1 + t)^-1
#@ series laurent-series
R.<t> = LaurentSeriesRing(QQ)
(1/t + 1 + t + O(t^3)) * t^-2
#@ fraction-fields frac-poly
R.<x> = QQ[]
F = R.fraction_field()
(F, F(x^2 - 1)/F(x - 1))
#@ fraction-fields frac-zz
(ZZ.fraction_field(), FractionField(ZZ) is QQ)
#@ fraction-fields frac-rational-function
R.<x> = QQ[]
f = (x^2 - 1)/(x^2 + 2*x + 1)
(f, f.numerator(), f.denominator())
#@ properties ring-properties
[(R, R.is_field(), R.is_exact(), R.characteristic()) for R in [ZZ, QQ, GF(5), RR, Zmod(8)]]
#@ properties ring-zero-one
[(R.zero(), R.one()) for R in [ZZ, QQ, GF(5), RDF, QQbar]]
#@ properties ring-cardinality
(GF(7).cardinality(), ZZ.cardinality(), Zmod(10).cardinality())
#@ properties ring-category
GF(5).category()
#@ properties ring-is-integral-domain
(ZZ.is_integral_domain(), Zmod(6).is_integral_domain())
#@ properties ring-random-is-in
GF(7).random_element() in GF(7)
#@ properties ring-list-small
list(GF(5))
#@ properties ring-equality
(GF(5) == GF(5), Zmod(5) == GF(5), QQ == QQbar)
#@ properties ring-latex
latex(QQ)
#@ properties ring-gens
(ZZ.gens(), GF(9, 'a').gens(), PolynomialRing(QQ, 'x,y').gens())
