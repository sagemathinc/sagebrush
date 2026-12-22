#@ construct poly-ring-zz
R.<x> = ZZ[]
R

#@ construct poly-ring-qq-name
R.<t> = PolynomialRing(QQ)
R

#@ construct poly-ring-gf7
R.<y> = GF(7)[]
R

#@ construct poly-ring-multivariate
R.<a,b,c> = QQ[]
R

#@ construct poly-from-list
R.<x> = QQ[]
R([3, 0, -2, 5])

#@ construct poly-from-list-trailing-zeros
R.<x> = ZZ[]
R([1, 2, 0, 0])

#@ construct poly-zero
R.<x> = QQ[]
R(0)

#@ construct poly-gen-power
R.<x> = ZZ[]
x^7

#@ construct poly-coefficients
R.<x> = QQ[]
f = 4*x^5 - x^2 + 7
f.coefficients()

#@ construct poly-list
R.<x> = QQ[]
f = 4*x^5 - x^2 + 7
f.list()

#@ construct poly-dict-sparse
R.<x> = ZZ[]
(x^9 + 3*x^4 - 1).dict()

#@ construct poly-degree
R.<x> = QQ[]
(2*x^6 - x + 11).degree()

#@ construct poly-degree-zero-poly
R.<x> = QQ[]
R(0).degree()

#@ construct poly-leading-coefficient
R.<x> = ZZ[]
(-6*x^4 + x - 2).leading_coefficient()

#@ construct poly-parent-of-sum
R.<x> = ZZ[]
(x + 1/2).parent()

#@ arithmetic poly-add
R.<x> = QQ[]
(3*x^2 - x + 1) + (x^3 - 3*x^2 + 4)

#@ arithmetic poly-mul
R.<x> = ZZ[]
(x^2 + x + 1) * (x^2 - x + 1)

#@ arithmetic poly-pow
R.<x> = ZZ[]
(x - 2)^6

#@ arithmetic poly-floordiv-mod
R.<x> = QQ[]
f = x^5 + 2*x^3 - x + 9
g = x^2 + 3
(f // g, f % g)

#@ arithmetic poly-quo-rem
R.<x> = QQ[]
(x^4 - 7*x + 1).quo_rem(2*x - 1)

#@ arithmetic poly-div-to-fraction-field
R.<x> = ZZ[]
f = (x^2 - 1) / (x + 1)
(f, f.parent())

#@ arithmetic poly-exact-division-zz
R.<x> = ZZ[]
(x^3 - 8) // (x - 2)

#@ arithmetic poly-call-number
R.<x> = QQ[]
f = x^3 - 4*x + 1/3
f(5/2)

#@ arithmetic poly-call-poly
R.<x> = ZZ[]
f = x^2 + 1
f(x^3 - x)

#@ arithmetic poly-compose-gf
R.<x> = GF(11)[]
f = x^3 + 5
f(f)

#@ arithmetic poly-derivative
R.<x> = QQ[]
(x^5/5 - 3*x^2 + x - 8).derivative()

#@ arithmetic poly-integral
R.<x> = QQ[]
(6*x^2 - 4*x + 1).integral()

#@ arithmetic poly-neg-scalar
R.<x> = ZZ[]
-3 * (x^2 - x + 4)

#@ arithmetic poly-scalar-rational-into-zz
R.<x> = ZZ[]
((1/2) * (4*x + 6)).parent()

#@ arithmetic poly-gf-mul-wraps
R.<x> = GF(5)[]
(3*x + 4) * (2*x + 3)

#@ arithmetic poly-gf-frobenius-pow
R.<x> = GF(3)[]
(x + 1)^9

#@ arithmetic poly-equality-across-rings
R.<x> = ZZ[]
S.<x> = QQ[]
R.gen()^2 + 1 == S.gen()^2 + 1

#@ factor poly-factor-zz-simple
R.<x> = ZZ[]
(x^4 - 1).factor()

#@ factor poly-factor-zz-content
R.<x> = ZZ[]
(6*x^3 - 6*x).factor()

#@ factor poly-factor-qq-unit
R.<x> = QQ[]
(2*x^2 - 1/2).factor()

#@ factor poly-factor-cyclotomic
R.<x> = ZZ[]
(x^12 - 1).factor()

#@ factor poly-factor-irreducible
R.<x> = QQ[]
(x^4 + x + 1).factor()

#@ factor poly-factor-repeated
R.<x> = ZZ[]
((x - 1)^3 * (x + 2)^2).factor()

#@ factor poly-factor-gf
R.<x> = GF(2)[]
(x^8 + x).factor()

#@ factor poly-factor-gf-large-p
R.<x> = GF(101)[]
(x^4 + 3).factor()

#@ factor poly-factor-list
R.<x> = QQ[]
list((x^3 - x^2 - x + 1).factor())

#@ factor poly-is-irreducible
R.<x> = QQ[]
((x^2 + 1).is_irreducible(), (x^2 - 4).is_irreducible())

#@ factor poly-is-irreducible-gf
R.<x> = GF(3)[]
(x^2 + 1).is_irreducible()

#@ factor poly-squarefree-decomposition
R.<x> = QQ[]
((x + 1)^2 * (x - 3)^3 * x).squarefree_decomposition()

#@ factor poly-factor-multivariate
R.<a,b> = QQ[]
(a^2 - b^2).factor()

#@ factor poly-factor-multivariate-zz
R.<a,b> = ZZ[]
(a^3*b + 2*a^2*b^2 + a*b^3).factor()

#@ gcd poly-gcd-qq
R.<x> = QQ[]
gcd(x^4 - 1, x^6 - 1)

#@ gcd poly-gcd-zz-content
R.<x> = ZZ[]
gcd(4*x^2 - 4, 6*x + 6)

#@ gcd poly-gcd-coprime
R.<x> = QQ[]
gcd(x^2 + 1, x - 1)

#@ gcd poly-lcm-zz
R.<x> = ZZ[]
lcm(x^2 - 1, x^2 + 2*x + 1)

#@ gcd poly-xgcd
R.<x> = QQ[]
xgcd(x^2 + 1, x^3)

#@ gcd poly-gcd-gf
R.<x> = GF(7)[]
gcd(x^3 + 1, x^2 + 6)

#@ gcd poly-gcd-multivariate
R.<a,b> = QQ[]
gcd(a^2*b - a*b^2, a^3 - a*b^2)

#@ gcd poly-resultant
R.<x> = ZZ[]
(x^2 + 1).resultant(x^2 - 2)

#@ gcd poly-discriminant
R.<x> = QQ[]
(x^3 - 3*x + 1).discriminant()

#@ roots poly-roots-qq
R.<x> = QQ[]
(x^3 - 6*x^2 + 11*x - 6).roots()

#@ roots poly-roots-qq-multiplicity
R.<x> = QQ[]
((x - 1/3)^2 * (x + 4)).roots()

#@ roots poly-roots-no-mult
R.<x> = QQ[]
(x^2 - 5*x + 6).roots(multiplicities=False)

#@ roots poly-roots-none-rational
R.<x> = QQ[]
(x^2 - 2).roots()

#@ roots poly-roots-ring-rr
R.<x> = QQ[]
(x^2 - 2).roots(ring=RR)

#@ roots poly-roots-ring-qqbar
R.<x> = QQ[]
(x^2 + x + 1).roots(QQbar)

#@ roots poly-roots-ring-aa
R.<x> = QQ[]
(x^3 - 2).roots(AA)

#@ roots poly-roots-gf
R.<x> = GF(13)[]
(x^2 - 3).roots()

#@ roots poly-roots-cc
R.<x> = QQ[]
(x^2 + 4).roots(CC)

#@ roots poly-roots-rdf
R.<x> = RDF[]
(x^2 - 3*x + 2).roots()

#@ change-ring poly-change-ring-gf
R.<x> = ZZ[]
(x^3 + 10*x^2 - 4).change_ring(GF(5))

#@ change-ring poly-change-ring-qq
R.<x> = ZZ[]
(x^2 + 3).change_ring(QQ).parent()

#@ change-ring poly-change-ring-zz-fails
R.<x> = QQ[]
(x/2 + 1).change_ring(ZZ)

#@ change-ring poly-base-ring
R.<x> = GF(17)[]
R.base_ring()

#@ change-ring poly-coerce-zz-into-qq
R.<x> = ZZ[]
S = QQ['x']
S(3*x^2 + 1).parent()

#@ change-ring poly-variable-name-change
R.<x> = QQ[]
(x^2 + 1).change_variable_name('z')

#@ misc poly-monic
R.<x> = QQ[]
(3*x^2 - 6*x + 1).monic()

#@ misc poly-content-zz
R.<x> = ZZ[]
(12*x^3 + 18*x - 30).content()

#@ misc poly-reverse
R.<x> = QQ[]
(x^3 + 2*x + 5).reverse()

#@ misc poly-truncate
R.<x> = ZZ[]
(x^6 + 4*x^4 - x^2 + 9).truncate(3)

#@ misc poly-shift
R.<x> = ZZ[]
(x^2 + 1).shift(3)

#@ misc poly-is-monic
R.<x> = QQ[]
((x^2 + 2).is_monic(), (2*x + 1).is_monic())

#@ misc poly-is-constant
R.<x> = QQ[]
(R(5).is_constant(), x.is_constant())

#@ misc poly-newton-raphson-free-eval-list
R.<x> = QQ[]
[ (x^2 - x)(k) for k in range(5) ]

#@ misc poly-str
R.<x> = QQ[]
str(-x^3 + 1/2*x - 1)

#@ misc poly-latex
R.<x> = ZZ[]
latex(x^2 - 3*x + 1)

#@ misc poly-sage-input-repr-gf
R.<x> = GF(2)[]
x^5 + x^2 + 1

#@ multivariate mpoly-arith
R.<a,b,c> = QQ[]
(a + b - c)^2

#@ multivariate mpoly-degree
R.<a,b> = QQ[]
f = a^3*b^2 + a*b^4 - 7
(f.degree(), f.degree(a), f.degree(b))

#@ multivariate mpoly-monomials
R.<a,b> = QQ[]
(3*a^2*b - a*b + 5*b^3).monomials()

#@ multivariate mpoly-subs
R.<a,b> = QQ[]
(a^2 + a*b + b^2).subs(a=2, b=-1)

#@ multivariate mpoly-partial-subs
R.<a,b> = ZZ[]
(a^2*b + b + 1).subs(b=a)

#@ multivariate mpoly-derivative
R.<a,b> = QQ[]
(a^3*b^2 - a*b).derivative(a)

#@ multivariate mpoly-term-order
R.<a,b,c> = PolynomialRing(QQ, order='lex')
a*c^3 + b^2 + a^2*b

#@ multivariate mpoly-lt-default-order
R.<a,b,c> = QQ[]
(a*c^3 + b^2 + a^2*b).lt()

#@ multivariate mpoly-gf
R.<a,b> = GF(3)[]
(a + b)^3

#@ multivariate mpoly-ideal-groebner
R.<a,b> = QQ[]
I = R.ideal([a^2 + b^2 - 1, a - b])
I.groebner_basis()

#@ multivariate mpoly-ideal-membership
R.<a,b> = QQ[]
I = R.ideal([a - 1, b - 2])
(a*b - 2) in I

#@ multivariate mpoly-reduce
R.<a,b> = QQ[]
(a^3 + b).reduce([a^2 - b])

#@ gf-poly poly-gf-gcd-lcm
R.<x> = GF(5)[]
(gcd(x^3 - 1, x^2 - 1), lcm(x + 1, x^2 - 1))

#@ gf-poly poly-gf-quo-rem
R.<x> = GF(7)[]
(x^5 + 3*x + 2).quo_rem(x^2 + 1)

#@ gf-poly poly-gf-irreducible-count
R.<x> = GF(2)[]
len([f for f in R.polynomials(of_degree=4) if f.is_irreducible()])

#@ gf-poly poly-gf-roots-multiplicity
R.<x> = GF(3)[]
((x - 1)^3 * (x + 1)).roots()

#@ gf-poly poly-gf-derivative-char-p
R.<x> = GF(3)[]
(x^6 + x^3 + 1).derivative()

#@ gf-poly poly-gf-monic-inverse
R.<x> = GF(11)[]
(3*x^2 + 5).monic()

#@ nf-poly poly-nf-roots
K.<a> = NumberField(x^2 - 2)
R.<t> = K[]
(t^2 - 2).roots()

#@ nf-poly poly-nf-factor
K.<a> = NumberField(x^2 + 1)
R.<t> = K[]
(t^2 + 1).factor()

#@ nf-poly poly-nf-gcd
K.<a> = NumberField(x^2 - 3)
R.<t> = K[]
gcd(t^2 - 3, t - a)

#@ construct poly-from-roots
R.<x> = QQ[]
prod(x - r for r in [1, 2, 3])

#@ construct poly-cyclotomic
R.<x> = ZZ[]
R.cyclotomic_polynomial(12)

#@ construct poly-random-free-lagrange
R = PolynomialRing(QQ, 'x')
R.lagrange_polynomial([(0, 1), (1, 2), (2, 5)])

#@ arithmetic poly-power-mod
R.<x> = QQ[]
(x^10) % (x^2 + 1)

#@ arithmetic poly-mod-ideal
R.<x> = QQ[]
S = R.quotient(x^2 + 1, 'i')
S.gen()^2

#@ arithmetic poly-compose-variable
R.<x> = QQ[]
(x^2 + x)(x + 1)

#@ arithmetic poly-evaluate-list
R.<x> = ZZ[]
[(x^2 - 2*x)(k) for k in [-1, 0, 3]]

#@ arithmetic poly-mul-mixed-rings
R.<x> = ZZ[]
S.<y> = QQ[]
(x + 1) * (1/2)

#@ factor poly-factor-content-negative
R.<x> = ZZ[]
(-2*x^2 + 2).factor()

#@ factor poly-factor-degree-2-gf
R.<x> = GF(13)[]
(x^2 + 1).factor()

#@ factor poly-factor-large-integer-coeffs
R.<x> = ZZ[]
(x^2 - 1000001*x + 1000000).factor()

#@ factor poly-factor-unit
R.<x> = QQ[]
R(5).factor()

#@ roots poly-roots-cubic-qqbar
R.<x> = QQ[]
(x^3 - 2).roots(QQbar)

#@ roots poly-roots-multiple-rr
R.<x> = QQ[]
((x - 1)^2 * (x^2 - 2)).roots(RR)

#@ roots poly-roots-zz-ring
R.<x> = QQ[]
(2*x^2 - x - 1).roots(ZZ)

#@ roots poly-real-roots
R.<x> = QQ[]
(x^3 - x).real_roots()

#@ roots poly-complex-roots
R.<x> = QQ[]
(x^2 + 1).complex_roots()

#@ misc poly-valuation
R.<x> = QQ[]
(x^5 + x^3).valuation()

#@ misc poly-padded-list
R.<x> = ZZ[]
(x^2 + 1).padded_list(5)

#@ misc poly-constant-coefficient
R.<x> = QQ[]
(3*x^4 - 2*x + 7).constant_coefficient()

#@ misc poly-number-of-terms
R.<x> = ZZ[]
(x^10 + x^5 + 1).number_of_terms()

#@ misc poly-is-square
R.<x> = QQ[]
((x + 1)^2).is_square(), (x^2 + 1).is_square()

#@ misc poly-sqrt
R.<x> = QQ[]
(x^2 + 2*x + 1).sqrt()

#@ misc poly-nth-root
R.<x> = QQ[]
((x - 1)^3).nth_root(3)

#@ misc poly-hash-dict-key
R.<x> = QQ[]
d = {x^2: 'a', x + 1: 'b'}
d[x^2]

#@ misc poly-sorting
R.<x> = QQ[]
sorted([x^2, x, R(3), x^3 - 1])

#@ multivariate mpoly-lex-groebner-elimination
R.<a,b,c> = PolynomialRing(QQ, order='lex')
R.ideal([a + b + c - 1, a - b, b - c]).groebner_basis()

#@ multivariate mpoly-variety
R.<a,b> = QQ[]
sorted(R.ideal([a^2 - 1, b - a]).variety(), key=str)

#@ multivariate mpoly-resultant
R.<a,b> = QQ[]
(a^2 + b^2 - 1).resultant(a - b, a)

#@ multivariate mpoly-total-degree
R.<a,b,c> = ZZ[]
(a^2*b + c^4 - a*b*c).total_degree()

#@ multivariate mpoly-coefficient
R.<a,b> = QQ[]
(3*a^2*b + 5*a*b - b).coefficient({a: 1})
