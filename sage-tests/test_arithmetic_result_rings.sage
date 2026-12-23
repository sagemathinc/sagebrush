# The ring and the value of results where exact and inexact, or integral and
# rational, meet: numerical linear algebra at the ends of the doubles' range,
# entries joined to integer matrices, prime fields with a modulus of their own,
# modular powers, factorizations as numbers, gcds of reals.  Compared with Sage 10.10.
def show(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)

def near(v, w):
    return len(v) == len(w) and all(abs(a - b) <= 1e-9*(1 if b == 0 else abs(b)) for a, b in zip(v, w))

# singular complex matrices: the elimination decides, as in Sage
A = matrix(CDF, [[5, 3], [10, 6]])
show("singular CDF inverse", lambda: A.inverse())
show("singular CDF solve", lambda: A.solve_right(vector(CDF, [1, 3])))
show("CDF rank", lambda: A.rank())
show("CDF 3x3 singular inverse", lambda: matrix(CDF, [[1, 2, 3], [2, 4, 6], [1, 1, 1]]).inverse())
show("CDF regular", lambda: near((matrix(CDF, [[1, I], [2, 1]])*matrix(CDF, [[1, I], [2, 1]]).inverse()).list(), [1, 0, 0, 1]))
show("CDF det", lambda: near([matrix(CDF, 4, 4, lambda i, j: 1/(i + j + 1)).det()], [1.65343915343e-7]))

# least squares keeps every direction above the rounding of one double
for K in (RDF, CDF):
    show("least squares", lambda: near(matrix(K, [[1, 0], [0, 5e-16], [0, 0]]).solve_right(vector(K, [1, 1, 0])), [1, 2e15]))
    show("least squares, wide", lambda: near(matrix(K, [[1, 0, 0], [0, 5e-16, 0]]).solve_right(vector(K, [1, 1])), [1, 2e15, 0]))

# blocks of different size are all kept, and only one triangle is read
for c in (1e200, 1e-200, 1e300, 1e150):
    M = matrix(RDF, [[c, 0, 0], [0, 0, 1], [0, 1, 0]])
    show("symmetric blocks", lambda: near(sorted(M.eigenvalues(algorithm='symmetric')), sorted([RDF(-1), RDF(1), RDF(c)])))
    N = matrix(CDF, [[c, 0, 0], [0, 0, I], [0, -I, 0]])
    show("Hermitian blocks", lambda: near(sorted(e.real() for e in N.eigenvalues(algorithm='hermitian')), sorted([RDF(-1), RDF(1), RDF(c)])))
show("lower triangle only", lambda: near(sorted(matrix(RDF, [[0, 1e300], [1, 0]]).eigenvalues(algorithm='symmetric')), [-1, 1]))
show("lower triangle only, CDF", lambda: near(sorted(e.real() for e in matrix(CDF, [[0, 1e300], [I, 0]]).eigenvalues(algorithm='hermitian')), [-1, 1]))
show("graded singular values", lambda: near(matrix(RDF, [[1e-200, 0], [0, 1e200]]).singular_values(), [1e200, 1e-200]))
show("norm of a string", lambda: [matrix(RDF, [[1, 2], [3, 4]]).norm(p) for p in ('1',)])
show("norm '2'", lambda: matrix(RDF, [[1]]).norm('2'))

# fields with a precision: 64 bits, and their own arguments
A = matrix(CC, [[1]])
show("CC singular value ring", lambda: A.singular_values()[0].parent())
show("CC eigenvalue ring", lambda: A.eigenvalues()[0].parent())
show("CC eigenvalues", lambda: sorted(ComplexField(40)(e).real() for e in matrix(CC, [[2, 1], [1, 2]]).eigenvalues()))
M = matrix(RealField(100), 12, 12, lambda i, j: 1/(i + j + 1))
show("RealField(100), 12 rows", lambda: (abs(sum(M.eigenvalues()) - M.trace()) < 1e-17, M.eigenvalues()[0].parent(), M.singular_values()[-1].parent()))
show("RR eigenvalues, positional", lambda: matrix(RR, [[1]]).eigenvalues(None, True))
show("CC solve at 1e-310", lambda: matrix(CC, [[1e-310]]).solve_right(vector(CC, [1e-310])))
show("CC solve at 1e200", lambda: matrix(CC, [[1e200, 0], [0, 1e-200]]).solve_right(vector(CC, [1e200, 1e-200])))
show("CC solve at 1e300", lambda: matrix(CC, [[1e300, 1e300], [1e300, -1e300]]).solve_right(vector(CC, [1e300, 0])))

# an integer matrix stays one
y = var('y')
A = matrix(ZZ, [[1]])
show("ZZ augment 1/2", lambda: A.augment(vector([1/2])))
show("ZZ augment y", lambda: A.augment(vector([y])))
show("ZZ augment QQ 2", lambda: A.augment(vector(QQ, [2])).base_ring())
show("ZZ augment RR 2.5", lambda: A.augment(vector(RR, [2.5])))
show("ZZ augment RR 2", lambda: A.augment(vector(RR, [2])).base_ring())
show("ZZ augment GF(5) 3", lambda: A.augment(vector(GF(5), [3])).base_ring())
show("QQ augment 1/2", lambda: matrix(QQ, [[1]]).augment(vector([1/2])))
for B in (ZZ, QQ):
    show("scalar GF(5)(3)", lambda: matrix(B, 2, 2, GF(5)(3)).rows())
    show("scalar '3'", lambda: matrix(B, 2, 2, '3').rows())
show("scalar '1/2' over ZZ", lambda: matrix(ZZ, 2, 2, '1/2'))
show("scalar GF(5)(3), 2 x 3", lambda: matrix(ZZ, 2, 3, GF(5)(3)))

# a prime field with a modulus keeps its generator to itself
for m in ([1, 1], 'primitive', [2, 1]):
    F = GF(5, modulus=m)
    show("GF(5, modulus)", lambda: (F.gen(), F.prime_subfield().gen(), F.gen().parent().gen(), F(3).parent().gen(), F.base_ring().gen(), GF(5).gen()))
show("conway", lambda: [GF(q, 'a', modulus='conway') == GF(q, 'a') for q in (4, 8, 9, 25, 49)])
show("first_lexicographic", lambda: [GF(q, 'a', modulus='first_lexicographic').modulus() for q in (8, 9, 25, 81)])
show("minimal_weight", lambda: GF(2^8, 'a', modulus='minimal_weight').modulus())
show("primitive", lambda: GF(5^3, 'a', modulus='primitive').gen().multiplicative_order())
show("random", lambda: GF(7^2, 'a', modulus='random').modulus().is_irreducible())
show("unknown modulus name", lambda: GF(9, 'a', modulus='nothing'))
show("unnamed, with a modulus", lambda: GF(4, modulus=[1, 1, 1]))
show("Mod(x, 0)", lambda: [(a, a.parent()) for a in (Mod(1/2, 0), Mod(3, 0))])

# powers and inverses modulo a real number or a polynomial
t = QQ['t'].gen(); z = ZZ['z'].gen()
for a, n, m in ((RDF(2), 3, 5), (2, 3, RDF(5)), (1/2, 3, RR(5)), (RR(2), 3, 5), (2, 3, RR(5)), (2, 10, t), (t, 5, t^2 + 1), (t, -1, t^2 + 1), (1/2, 3, 5), (Mod(2, 7), 3, 7), (2, -1, 7), (2, 3, 0)):
    show("power_mod(%s, %s, %s)" % (a, n, m), lambda: power_mod(a, n, m))
for a, m in ((2, t^2), (2, z), (1, t), (t, t^2 + 1), (t + 1, t^2), (t, t^2), (2, 7), (2, 6)):
    show("inverse_mod(%s, %s)" % (a, m), lambda: inverse_mod(a, m))

# factorizations: a repeated prime, a unit, rational numbers
B = Factorization([(2, 1), (2, 2)], simplify=False)
show("repeated prime", lambda: ((B*factor(3)).value(), (B/factor(2)).value(), B.gcd(factor(8)).value(), B.lcm(factor(4)).value()))
show("as given", lambda: (B, copy(B), B^2, B^-2, -B, ~B, B*B, B^0))
J = Factorization([(QQ(2), 1)], unit=QQ(3))
show("unit", lambda: ((J^2).value(), (~J).value(), (J/J).value(), (J^-2).value(), (J*J).unit(), (J^3).unit()))
show("rational gcd", lambda: (factor(3/2).gcd(factor(3)), factor(1/2).gcd(factor(1/3)), factor(3/2).gcd(factor(5/4)), factor(3/2).lcm(factor(1/3))))
show("rational scalars", lambda: ((factor(2)*QQ(3)).value(), (factor(2)/QQ(3)).value(), (factor(2)*(3/4)).value()))
show("sums", lambda: (factor(12) + factor(10), factor(12) + 1, 1 - factor(12), factor(12) - factor(12), sum([factor(4), factor(6)])))
show("gcd with a number", lambda: factor(12).gcd(6))
show("number over factorization", lambda: 2/factor(12))
show("real exponent", lambda: (factor(12)^2.0, factor(12)^(1/2)))
show("factor(QQ, limit)", lambda: factor(QQ(49), limit=3))
show("factor(algorithm, limit)", lambda: factor(49, algorithm='pari', limit=3))
show("factor(polynomial, limit)", lambda: factor(t^2 - 1, limit=3))
show("factor, third argument", lambda: factor(49, None, True))

# gcd, lcm and xgcd of real numbers
show("lcm of a real list", lambda: [lcm(v) for v in ([0.5, 2, 3], [2, 3, 0.5], [RDF(4), 6], [2.0, 1/2], [0.5])])
show("their rings", lambda: [lcm(v).parent() for v in ([0.5, 2, 3], [RDF(4), 6])])
show("lcm of a rational list", lambda: (lcm([1/2, 1/2]), lcm([2/3, 2/3]), lcm(1/2, 1/2), lcm([1/2, 3])))
show("gcd of a real list", lambda: [gcd(v) for v in ([0.5, 2, 3], [4.0, 6], [RDF(4), 6])])
show("xgcd of a real list", lambda: [xgcd([v]) for v in (RR(-0.5), RR(-3), RR(0), RR(2))])
show("xgcd, real and rational", lambda: (xgcd(RR(2), 1/2), xgcd(1/2, RR(2)), xgcd(RR(0), 1/2), xgcd(RR(4), RR(6))))
