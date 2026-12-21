# Sage 10.10, Tutorial tour_advanced 000-007, in one session.
x, y = AffineSpace(2, QQ, 'xy').gens()
C2 = Curve(x^2 + y^2 - 1)
C3 = Curve(x^3 + y^3 - 1)
D = C2 + C3
print(D)
print(D.irreducible_components())
V = C2.intersection(C3)
print(V.irreducible_components())

# The later NumberField example still sees the bivariate parent.
try:
    K.<i> = NumberField(x^2+1)
except ValueError as e:
    print(type(e).__name__ + ":", str(e))

print(AffineSpace(2, QQ, 'xy'))
print(x.parent())
print(C2)
print(C3)
print(V)
print(V.defining_ideal())

# Shared factors, tangency, and points not separated by either coordinate.
u, v = AffineSpace(2, QQ, 'uv').gens()
print(Curve(u*v) + Curve(u*(v-1)))
print(C2.intersection(Curve(y-1)).irreducible_components())
print(Curve(u^2-2).intersection(Curve(v^2-2)).irreducible_components())

A = AffineSpace(2, QQ, 'xy')
x, y = A.gens()
C, D = Curve(x), Curve(y)

# Residual points on and off common factors, including repeated points.
for f, g in [(x^2, x*y), (x*y, x^3), (x^3, x*y^2), (x^3, x^2*y),
             (x^2*y, x*y^2), (x*y*(x-1), x*y^2), (x*(x-1), x*y),
             (x^2*(x-1), x*y), (x^2, x*y*(y-1)), (x^2*(x-1), x*y*(y-1)),
             ((x+y)*x, (x+y)*y), ((x-1)^3, (x-1)*(y^2-1)),
             (x^2*y*(x-1), x*y^2*(y-1)), (y^2, y*(x^2-2)),
             (x^2, x*(y^2+1)), (x*y, x*y)]:
    B = Curve(f).intersection(Curve(g))
    print([w.defining_ideal().gens() for w in B.irreducible_components()])

print((A == C.ambient_space(), C == Curve(2*x), C+C == C, C+D == D+C,
       C.intersection(D) == D.intersection(C)))
print((C == D, C == Curve(x^2), C == C.intersection(C),
       C.intersection(D) == C.intersection(Curve(x+y)), A == AffineSpace(2, QQ, 'uv')))
print((hash(A) == hash(C.ambient_space()), hash(C+C) == hash(C), hash(C+D) == hash(D+C)))

for order in ['lex', 'degrevlex']:
    u, v = PolynomialRing(QQ, 'u,v', order=order).gens()
    F = Curve(u - v^2)
    print((F+F).defining_polynomial(), (F+Curve(v)).defining_polynomial())
    print((Curve(v-u) + Curve(v-u)).defining_polynomial())

for names in [('u', 'u'), ('', 'y'), '', 'x,,y', 'x,', ('x-y', 'y'), '1a',
              ('_x', 'y'), ('x',), 'x,y,z', 'xx', ' x, y ', (' u ', 'v'), None]:
    try:
        print(AffineSpace(2, QQ, names).gens())
    except (ValueError, IndexError) as e:
        print(type(e).__name__ + ":", str(e))

print(Curve(x, A))
print(Curve(x, A).ambient_space() is A)
print(Curve([x+y], A=A), Curve([x+y+1]))
for equation in [[x+y], (x+y,), [x^2+y^2]]:
    try:
        print(Curve(equation))
    except TypeError as e:
        print(type(e).__name__ + ":", str(e))
try:
    print(Curve(x, AffineSpace(2, QQ, 'st')))
except TypeError as e:
    print(type(e).__name__ + ":", str(e))
print(A.dimension(), C.dimension(), C.base_ring())
print(C.intersection(D).dimension(), C.intersection(Curve(x-1)).dimension())
