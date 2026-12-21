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
