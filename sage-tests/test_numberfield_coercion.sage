# Sage 10.10. Explicit conversion substitutes the generator. Arithmetic
# promotes the coefficients and keeps the polynomial variable.
R.<X> = QQ[]
K.<u> = NumberField(X^2 - 2)
L.<v> = K.extension(X^2 - 3)
Y = K['Y'].gen()
print(L(X), L(Y))
for t in [X, Y]:
    print(v == t, t == v, v*t, t + v, v - t, t/v, v/t)
    print((v*t + t)(2), (v*t).base_ring() == L, v^2 == t^2)
c = L['Y'](v)
print(v == c, c == v, L(3) == R(3))
p, q = QQ['p,q'].gens()
print(v == p, v*(p + q), (v*Y + Y).parent())

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

print((v^2)^(1/2), (v^2)^(-1/2), L(1/4)^(1/2), v^(-2))
show(lambda: v^(1/2))
show(lambda: (v + 1)^(3/2))
print(v^2 == 3, v^2 in {3}, L(1/2) in {1/2}, v - v in {0})
M = matrix(L, [[v]])
print(v == M, M == v, v != M, M != v, v == matrix(L, [[u]]))
for coords in [[], [1], [1, 2, 3], (1, 2, 3, 4), [u, 1], (1, 2)]:
    show(lambda: L(coords))

print(K.extension(X^2 - 3, ('w',)).variable_name())
print((X^2 - 2).root_field(['b']).variable_name())
show(lambda: (X^2 - 2).root_field(['b', 'c']))
for f in [ZZ['z'](2), ZZ['z'](-3), ZZ['z'](4), R(2), R(0)]:
    show(lambda: f.root_field('b'))

for A in [QQbar, AA]:
    S = A['t']
    t = S.gen()
    print(S, S.ngens(), (t^2 + 1)(A(2)), (A.zeta()*t + 1)^2)
    print(t.is_gen(), t.is_monomial(), (t + 1/2).change_ring(QQ), (3*t^2 + 3).radical())
    show(lambda: (t + 1/2).change_ring(ZZ))
    show(lambda: A.zeta(None))
    show(lambda: A.zeta(3/2))
for a in [QQbar.zeta(4) + 1, 2 - QQbar.zeta(4)/2]:
    a.simplify()
    print(a)

# The last coordinate collides. Of the original finite projections
# only x + y separates these twelve points.
x, y = QQ['x,y'].gens()
T = [0, 2, 3, 4, 5, 6, 10, 15, 20, 25, 30]
J = x.parent().ideal(y*(x - y^2), (x + 1)*(x - y^2), prod(y + t for t in T))
print(len(J.variety(QQbar)))
