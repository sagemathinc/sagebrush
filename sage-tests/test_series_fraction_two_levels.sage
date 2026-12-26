# Series over the fractions of a polynomial ring beside polynomials in two levels, and fractions of them (after #22907):
# both take their values in the common ring, on either side
def show(f):
    try:
        r = f()
        print(r, '|', r.parent())
    except Exception as e:
        print(type(e).__name__)
R = QQ['x']['y']; y = R.gen(); x = R(R.base_ring().gen())
S = PowerSeriesRing(Frac(QQ['y']), 't'); t = S.gen(); g = S(QQ['y'].gen())
print(g == y, y == g, g != y, y != g, g == x, x == g, g + t == y, y == g + t)
for f in (lambda: g + y, lambda: y + g, lambda: g - x, lambda: x - g, lambda: (g + t)*y, lambda: y*(g + t), lambda: (x + y)*t, lambda: (g + t)/(g + 1) + x):
    show(f)
show(lambda: x + (g + t + O(t^2)))
Z = ZZ['x']['y']; z = Z.gen(); w = Z(Z.base_ring().gen())
print(g == z, z == g, g == w)
for f in (lambda: g + z, lambda: z - g, lambda: t*w, lambda: (w + z)*(1 + t)):
    show(f)
L = LaurentSeriesRing(Frac(QQ['y']), 't'); u = L.gen()
print(L(QQ['y'].gen()) == y, y == L(QQ['y'].gen()))
for f in (lambda: 1/u + y, lambda: x/u, lambda: y - 1/u):
    show(f)
F = PowerSeriesRing(Frac(GF(5)['y']), 't'); h = F(GF(5)['y'].gen()); v = GF(5)['x']['y'].gen()
print(h == v, v == h)
show(lambda: 3*h + 2*v)
show(lambda: v*F.gen() + h)
P = PowerSeriesRing(QQ['y'], 't'); k = P(QQ['y'].gen()); q = Frac(R)(y); a = Frac(R)(x)/Frac(R)(y)
print(k == q, q == k, k == a, a == k)
for f in (lambda: k + q, lambda: q - k, lambda: k*a, lambda: a*(1 + P.gen()), lambda: k + a):
    show(f)
A = QQ['y']['x']; T = PowerSeriesRing(Frac(QQ['x']), 't'); c = T(QQ['x'].gen())
print(c == A.gen(), A.gen() == c)
show(lambda: c + A.gen()); show(lambda: A.gen()*T.gen() + A(A.base_ring().gen()))
print(vector(S, [t, 1])*vector(R, [y, x]))
