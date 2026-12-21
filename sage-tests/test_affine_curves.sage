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

for order in ['lex', 'degrevlex', 'deglex', 'invlex']:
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
print(Curve(F=x, A=A))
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

# A curve creates the named plane with its own term order.
a, b = PolynomialRing(QQ, 'a,b', order='lex').gens()
F = Curve(a-b^2)
B = AffineSpace(2, QQ, 'ab')
p, q = B.gens()
print((F.ambient_space() is B, B is AffineSpace(QQ, 2, ('a', 'b')),
       B.coordinate_ring() is a.parent(), (p-q^2).lm(), (p-q^2).lc()))

# An existing plane takes the new coordinate ring. Old generators and
# defining ideals keep their parents until a new scheme is constructed.
print((A is AffineSpace(2, QQ, 'xy'), Curve(x).ambient_space() is A))
E = Curve(x-y^2)
V = E.intersection(Curve(x^2-1))
u, v = PolynomialRing(QQ, 'x,y', order='lex').gens()
print(A.coordinate_ring().term_order())
try:
    print(Curve(u, A))
except TypeError as e:
    print(type(e).__name__ + ":", str(e))
G = Curve(u-v^2)
p, q = AffineSpace(2, QQ, 'xy').gens()
print((G.ambient_space() is A, C.ambient_space() is A, A.coordinate_ring() is u.parent(),
       (x-y^2).lm(), (p-q^2).lm(), (p-q^2).lc()))
print(A.coordinate_ring().term_order(), C.defining_polynomial().parent().term_order())
print((C+C).defining_polynomial().parent().term_order(),
      C.intersection(D).defining_ideal().ring().term_order())
p = E.irreducible_components()[0].defining_ideal().gen(0)
print(p, p.parent() is A.coordinate_ring(), Curve(p, A))
print([(w.defining_ideal().gens(), w.defining_ideal().ring() is A.coordinate_ring())
       for w in V.irreducible_components()])

# Different names versus different term orders on the same plane.
for H in [Curve(a), Curve(u)]:
    for op in [lambda: C+H, lambda: C.intersection(H)]:
        try:
            print(op())
        except (TypeError, ValueError) as e:
            print(type(e).__name__ + ":", str(e))

print(Curve(x).ambient_space() is A, A.coordinate_ring().term_order())
for equation in [0, [1], (0,), x-x, [x-x]]:
    try:
        print(Curve(equation, A))
    except TypeError as e:
        print(type(e).__name__ + ":", str(e))
for equation in [0, [1], x-x, [x-x], (x-x,), [x-x, y-y], [x-x, a-a]]:
    try:
        L = Curve(equation)
        print(L, L.dimension(), L.defining_ideal(), L.coordinate_ring() is x.parent())
    except (TypeError, ValueError) as e:
        print(type(e).__name__ + ":", str(e))
L = Curve([u-u, x-x])
print(L.ambient_space(), L.ambient_space().variable_names(), L.ambient_space().dimension_relative())
print(L.coordinate_ring().term_order(), A.coordinate_ring().term_order())
L = Curve([x-x])
P = L.ambient_space()
print(Curve([x-x], P), Curve(F=[x-x], A=P).ambient_space() is P)

for n, R in [(int(2), QQ), (2, QQ), (QQ(2), QQ), (GF(3)(2), QQ), (QQ(3)/2, QQ),
             (2.0, QQ), (RR(2), QQ), (float(2), QQ), (QQ, QQ(2)), (-1, QQ)]:
    try:
        print(AffineSpace(n, R, 'xy'))
    except (TypeError, ValueError) as e:
        print(type(e).__name__ + ":", str(e))
