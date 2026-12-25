# Sage 10.10. Relative coordinates and change of basis.
R.<X> = QQ[]
K.<u> = (X^2 - 2).root_field()
L.<v> = K.extension(X^2 - 3)
print(K, L)
print(L.gens(), L.base_field() == K, L.relative_degree(), L.absolute_degree())
print((u + v)^2, 1/v, L(u) == u, u == L(u), L(u)^2)
col = [u, v, 1]
M = matrix(L, [[a*b for b in col] for a in col])
D, P = M.jordan_form(transformation=True)
print(D)
print(P)
print(M*P == P*D)
for make in [lambda: K.extension(X^2 - 2, 't'), lambda: (X^2 - 4).root_field('t')]:
    try:
        make()
    except ValueError as e:
        print(type(e).__name__)
print((X - 7).root_field('t'))

# A nontrivial index, then a monogenic cubic.
for f in [R([8, -2, 1, 1]), X^3 - 11]:
    F = NumberField(f, 'b')
    Q = F.polynomial_quotient_ring()
    print(Q, f(Q.gen()))
    units = F.units()
    print(units, units[0].norm())

# Exact reduction of a rational power, a zero and a small nonzero.
r = AA(7).nth_root(4)^4
print(r.simplify(), r)
s = QQbar(2).sqrt()
print([(s^2 + d - 2).is_zero() for d in [0, 1/10^80, -1]])
print(QQbar.zeta(), AA.zeta(), QQbar.zeta(1), QQbar.zeta(2))
w = QQbar.zeta(17)
print(w, w^17 == 1, w != 1)
try:
    QQbar.zeta(-1)
except ValueError as e:
    print(type(e).__name__)
S.<p,q> = QQ[]
points = S.ideal(p - 2*q^3, q^5 - 1).variety(QQbar)
a, b = QQbar['p,q'].gens()
print(Set(z[b] for z in points) == Set(QQbar.zeta(5)^j for j in range(5)))
print(Set(abs(z[a]) for z in points))
