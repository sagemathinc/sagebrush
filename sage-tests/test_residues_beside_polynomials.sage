# (vectors over residues and over polynomials; a decimal in an interval; numbers in strings: #23518's review)
for S in (QQ, ZZ):
    P = PolynomialRing(S, 'x'); Q = P.quotient(P.gen()^2 + 1); q = Q.gen()
    for B in (RDF, CDF, CC, RR, QQbar, QuadraticField(2, 'a'), Zp(5), QQ, ZZ):
        r = []
        for R in (PolynomialRing(B, 'x'), PolynomialRing(B, 'y')) + (() if B is Zp(5) else (PolynomialRing(B, 'x, y'), PolynomialRing(B, 'u, v'))):
            g = R.gen(0)
            r += [vector(Q, [1, 2]) == vector(R, [1, 2]), vector(R, [g, 1]) == vector(Q, [q, 1]),
                  vector(Q, [-1, 1]) == vector(R, [g^2, 1]), vector(Q, [1, 2]) == vector(R, [1, 3])]
        print(S, B, ''.join(str(t)[0] for t in r))
P = GF(5)['x']; Q = P.quotient(P.gen()^2 + 2); R = ZZ['x, y']
print(vector(Q, [Q.gen(), -2]) == vector(R, [R.gen(0), 3]), vector(Q, [1, 1]) == vector(R, [R.gen(1), 1]))
R = QQ['y, z']['x']; P = QQ['x']; Q = P.quotient(P.gen()^2 + 1)
print(vector(Q, [-1, 1]) == vector(R, [R.gen()^2, 1]), vector(Q, [-1, 1]) == vector(R, [R.gen(), 1]))

for R in (QQ['x, y']['t'], QQ['x']['t'], RDF['x']['t']):
    g = R(R.base_ring().gen(0))
    print(vector(Q, [Q.gen(), 1]) == vector(R, [g, 1]), vector(Q, [-1, 1]) == vector(R, [g^2, 1]), vector(Q, [1, 2]) == vector(R, [1, R.gen()]))
R = QQ['y, z']['x']; P = QQ['z']; Q = P.quotient(P.gen()^2 + 1)
for I in (RIF(0.1), RIF(0, 0.1), RIF(0.1, 0.2), RIF(1/10), RealIntervalField(100)(0.1), RIF(1e400), RIF(1e-400)):
    print([x in I for x in (0.1, RR(0.1), 1/10, RDF(0.1), 0.3, 1e400, 1e-400, 0)])

def attempt(f):
    try:
        return f()
    except (TypeError, SyntaxError):
        return 'refused'

for R in (QQ['x, y'], ZZ['x, y'], GF(7)['x, y'], RR['x, y'], Frac(QQ['x, y'])):
    print([attempt(lambda: R(s)) for s in ('0x10', '0b101*x', '0o17', '1_000*x', 'x^0x2', 'x^1_0', '0x1e3', '0x1e+3', '017', '0_7', '1__0 + x')])
print(RR['x, y']('1_0.5*x + 1e1_0'))

# (fields of one size with other generators, after the merge of master)
A, B, C = GF(5, modulus='conway'), GF(5, modulus='first_lexicographic'), GF(5)
print([X == Y for X in (A, B, C) for Y in (A, B, C, GF(5, modulus='conway'))], hash(A) == hash(GF(5, modulus='conway')))
print([(X(2) + Y(1)).parent() is X for X in (A, B, C) for Y in (A, B, C, Zmod(5))], (Zmod(5)(2) + A(1)).parent() is A)

# (beside numbers)
P.<x> = QQ[]
for Q in (P.quotient(x^2 + 1), P.quotient(x^3 - 2, 'c')):
    print([''.join(str(b)[0] for b in (vector(Q, [1, 2]) == vector(F, e), vector(F, e) == vector(Q, [1, 2]))) for F in (QQ, RR, RDF, CC, CDF, QQbar, AA, QuadraticField(2, 'a')) for e in ([1, 2], [1, 3])])
c = P.quotient(x^3 - 2, 'c').gen()
print(vector([c, 1]) == vector(c.parent(), [c, 1]), vector([c, 1/2]) != vector(c.parent(), [c, 1]))

# (vectors of residues without a named ring; residues and symbols; a decimal is the rational QQ takes it for)
for F, m in ((GF(5), 2), (Zmod(6), 1), (QQ, 1)):
    A.<z> = F[]; Q = A.quotient(z^2 + m); g = Q.gen()
    print(vector([g, 1]) == vector(Q, [g, 1]), vector(Q, [g, 1]) == vector([g, 1]), vector([g, 1]) == vector([g, 2]), vector(Q, [1, 2]) == vector(SR, [1, 2]))
for R in (QQ['x'], QQ['x,y'], Frac(QQ['x']), QQ['x'].quotient(x^2 + 1), QQ['x']['y']):
    print(R(0.1), R(1e-3), R(RealField(100)(0.1)), R(RDF(0.3)), vector(QQ, [0.1, 2]) == vector(R, [0.1, 2]))
var('w')
for F in (RIF, RealIntervalField(100)):
    print([vector(F, [1, 2]) == vector(SR, e) for e in (['w^2/2', '3'], ['w', '2'], [1, 2])], vector(SR, ['w', 2]) == vector(F, [1, 2]))

# (residues in several variables without a named ring; rounding beside RDF)
for F in (QQ, GF(5), ZZ):
    A = F['x,y']; u, v = A.gens(); Q = A.quotient([u^2 + 1, v^2 - u]); g, h = Q.gen(0), Q.gen(1)
    print(vector([g, 1]) == vector(Q, [g, 1]), vector(Q, [g, 1]) == vector([g, 1]), vector([h^2, 1]) == vector(Q, [g, 1]), vector([g, 1]) == vector([g, 2]))
A.<x> = QQ[]; Q = A.quotient(x^3 - 2); g = Q.gen()
for F in (RDF, CDF):
    X = F['x'].gen()
    print(vector(F, [1/3, 2]) == vector(Q, [1/3, 2]), vector(Q, [1/3, 2]) == vector(F, [1/7, 2]), vector(Q, [g^4/3 + g/7, 1]) == vector(F['x'], [X^4/3 + X/7, 1]))
