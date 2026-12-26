# Polynomials of two rings meet where Sage's coercion makes them meet, in the
# common ring, or not at all.  (QQ[u,v] with GF(7)[u] lifted the residues:
# (u + 10) + (w + 5) was 2*u + 15.)
import operator
def show(f):
    try:
        v = f()
        return "%s | %s" % (v, v.parent()) if hasattr(v, 'parent') and v is not True and v is not False else str(v)
    except Exception as e:
        return type(e).__name__
u = GF(7)['u'].gen() + 5
for B in (ZZ, QQ, GF(7), GF(49, 'a'), GF(5), Zmod(14)):
    R = B['u', 'v']
    print(B, show(lambda: (R.gen(0) + 10) + u), show(lambda: u + (R.gen(0) + 10)))

K = QuadraticField(2, 's')
bases = [ZZ, QQ, GF(7), GF(49, 'a'), GF(343, 'b'), GF(5), Zmod(6), Zmod(14), K]
ops = [operator.add, operator.sub, operator.mul, operator.eq, operator.ne]
for A in bases:
    R = A['x', 'y']; x, y = R.gens(); f = x^2 + 10*x*y - 3
    for B in bases:
        for S in (B['x', 'y'], B['x'], B['y', 'z'], B['z']):
            g = S.gen(0)^2 + 5
            for op in ops:
                print(A, S, op.__name__, show(lambda: op(f, g)), show(lambda: op(g, f)))
    print(A, [show(lambda: x == B['x', 'y'].gen(0)) for B in bases], [show(lambda: x + 3 == B['x'].gen() + 10) for B in bases])

# the methods that coerce both arguments
for A in bases[:6]:
    R = A['x', 'y']; x, y = R.gens()
    for B in bases[:6]:
        S = B['x', 'y']; X, Y = S.gens(); T = B['x']; t = T.gen()
        print(A, B, show(lambda: (x^2 + 10*y).resultant(X + 5*Y)), show(lambda: (x^2 + 10*y).resultant(t + 5)),
              show(lambda: (x + 1).divides(X^2 - 1)), show(lambda: (x + 10).divides(t^2 - 9)), show(lambda: (x*y).lcm(X)), show(lambda: ((x + 10)*y).gcd(X + 3)))

# names and orders: a smaller ring maps into a larger one, others merge if both fix one order
def P(B, names, order='degrevlex'):
    return PolynomialRing(B, len(names), list(names), order=order)
rings = [P(QQ, 'xy'), P(QQ, 'yx'), P(QQ, 'xy', 'lex'), P(ZZ, 'yz'), P(ZZ, 'xz'), P(GF(7), 'xyz'), P(ZZ, 'zy', 'lex'), P(QQ, 'x'), P(ZZ, 'uv')]
for R in rings:
    for S in rings:
        f = sum(R.gens())*3 + 1; g = sum(S.gens())^2
        if set(R.variable_names()) & set(S.variable_names()) or R is S or R.base_ring() is not S.base_ring():
            print(R, R.term_order().name(), S, S.term_order().name(), show(lambda: repr((f + g).parent())), show(lambda: f + g))

# explicit conversions still reduce and lift
for B in (ZZ, QQ, GF(5), Zmod(6), K, GF(49, 'a')):
    f = GF(7)['x', 'y'].gen(0)*3 + 5
    print(B, show(lambda: B['x', 'y'](f)), show(lambda: B['x', 'y', 'z'](f)), show(lambda: B['u', 'v'](f)), show(lambda: B['x', 'y'](QQ['x', 'y'].gen(0) - 12)))
# coefficients over Zmod(7) print as residues, over GF(7) with signs
print(Zmod(7)['x', 'y'].gen(0)*5 + 6, GF(7)['x', 'y'].gen(0)*5 + 6, Zmod(14)['x', 'y'].gen(0)*13)
# real and complex coefficients print with their signs
for B in (RR, RDF, CC, CDF, AA, QQbar, RealField(100)):
    x, y = B['x', 'y'].gens()
    print([-x, x - y, 1 - x, -2*x - 1, x - 3*y + x*y, -x*y - 1/2, x - x, ZZ['x', 'y'].gen(0) - 2*y])
i = CC.gen(); x, y = CC['x', 'y'].gens(); print([i*x, -i*x, x - i*y, (1 - i)*x - i, x + i - 1, -x + (i - 2)*y])
