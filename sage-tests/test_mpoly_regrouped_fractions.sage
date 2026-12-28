# A polynomial or a fraction of QQ[s, x, y] beside one of QQ[s][x, y], in both orders: the ring of the result, the
# degrees of its numerator and denominator (of a polynomial its degree) and its value at s = 2, x = 4, y = 3.  Of two
# fractions the left one's ring counts, of a fraction and a polynomial the fraction's, of two polynomials the left one's.
import operator
OPS = [("+", operator.add), ("-", operator.sub), ("*", operator.mul), ("/", operator.truediv), ("//", operator.floordiv),
       ("%", operator.mod), ("<", operator.lt), ("==", operator.eq), ("!=", operator.ne)]
RINGS = [("QQ[s,x,y], QQ[s][x,y]", QQ['s,x,y'], QQ['s']['x,y']), ("ZZ[s,x,y], QQ[s][x,y]", ZZ['s,x,y'], QQ['s']['x,y']),
         ("QQ[s,x,y], ZZ[s][x,y]", QQ['s,x,y'], ZZ['s']['x,y']), ("QQ[s,x,y,z], QQ[s][x,y]", QQ['s,x,y,z'], QQ['s']['x,y']),
         ("QQ[s,x,z,y], QQ[s][x,y]", QQ['s,x,z,y'], QQ['s']['x,y']),
         ("QQ[s,x,y], QQ[s,t][x,y]", QQ['s,x,y'], QQ['s,t']['x,y']), ("QQ[x,s], QQ[s][x,y]", QQ['x,s'], QQ['s']['x,y']),
         ("QQ[s,x,y], Frac(QQ[s])[x,y]", QQ['s,x,y'], Frac(QQ['s'])['x,y']),
         ("QQ[s,x,y,z], Frac(QQ[s])[x,y]", QQ['s,x,y,z'], Frac(QQ['s'])['x,y']),
         ("GF(5)[s,x,y], GF(5)[s][x,y]", GF(5)['s,x,y'], GF(5)['s']['x,y']), ("GF(7)[s,x,y], GF(7)[s][x,y]", GF(7)['s,x,y'], GF(7)['s']['x,y']),
         ("GF(4)[s,x,y], GF(4)[s][x,y]", GF(4, 'a')['s,x,y'], GF(4, 'a')['s']['x,y'])]

def degrees(r):
    P = r.parent()
    if P.is_field():
        return r.numerator().degree(), r.denominator().degree()
    return r.degree()

def value(r):
    at = {'s': 2, 'x': 4, 'y': 3, 'z': 5, 't': 6}
    try:
        while str(r.parent().gen(0)) in at:
            r = r(*[at[str(g)] for g in r.parent().gens()])
    except ZeroDivisionError:
        return None
    return r

def short(P):
    for a, b in (("Multivariate Polynomial Ring in ", ""), ("Univariate Polynomial Ring in ", ""), ("Fraction Field of ", "Frac "),
                 ("Rational Field", "QQ"), ("Integer Ring", "ZZ"), ("Finite Field", "GF")):
        P = P.replace(a, b)
    return P

def tell(op, a, b):
    try:
        r = op(a, b)
    except Exception as err:
        return type(err).__name__
    return r if r in (True, False) and isinstance(r, bool) else (r.parent(), degrees(r), value(r))

for name, F, N in RINGS:
    print("==", name)
    s, x = [F.gen(F.variable_names().index(v)) for v in 'sx']
    c, X = N(N.base_ring().gen(0)), N.gen(0)
    for m, a in (("s^2 + x", s^2 + x), ("1/s", 1/s), ("s^2/x", s^2/x)):
        for n, b in (("X + S", X + c), ("1/X", 1/X)):
            for text, u, v in ((m + " | " + n, a, b), (n + " | " + m, b, a)):
                rows = [(o, tell(op, u, v)) for o, op in OPS]
                for P in dict.fromkeys(r[0] if isinstance(r, tuple) else r for o, r in rows):
                    print(text, ":", short(str(P)), *["%s %s %s;" % (o, r[1], r[2]) if isinstance(r, tuple) else o for o, r in rows
                                          if (r[0] if isinstance(r, tuple) else r) == P])
B = QQ['b,a,x,y']; a = QQ['a,b']['x,y']; f, g = a.gen(0), B.gen(1)
print([(short(str(r.parent())), degrees(r)) for r in (f + g, g + f, 1/f + g, g*(1/f), f - B.gen(2), B.gen(2)*f)], f == B.gen(2))
# conversions between the two groupings, and matrices with entries of both
for B in (QQ, GF(5)):
    F, N = B['s,x,y'], B['s']['x,y']
    s, x, y = F.gens(); X = N.gen(0)
    m = matrix([[X, s]]); v = vector([X, 1])
    print(m, m.base_ring() == N, matrix([[s, X]]).base_ring() == F, vector([X, s]), v*vector([s, x]) == s*X + X, s*vector([X, X]))
    print(N(s), N(s*x + 1), F(N(s)*X), F(N(s)*X).degree(), Frac(N)(s/x), Frac(F)(1/X))
S = Frac(GF(5)['s']); s = S.gen(); x = S['x,y'].gen()
print([a*x < b*x for a in (1, s, 1/s, s^2) for b in (1, s, 1/s, s^2)])
