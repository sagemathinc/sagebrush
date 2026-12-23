# The built-in I beside a vector or matrix over a number field: the field's own square root of -1 where it has one
def go(label, f):
    try:
        r = f(); print(label, "|", r, "|", r.base_ring())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
x = polygen(QQ)
fields = [QuadraticField(-1, 'j'), QuadraticField(-4, 'j'), QuadraticField(-9, 'j'), CyclotomicField(4), CyclotomicField(12), CyclotomicField(20),
          NumberField(x^2 + 2*x + 2, 'c', embedding=CC(-1, -1)), NumberField(x^2 + 2*x + 5, 'c', embedding=CC(-1, 2))]
for K in fields + [NumberField(x^2 + 1, 'c')]:
    v = vector(K, [1, K.gen()]); A = matrix(K, 2, [1, K.gen(), 0, 1])
    go("v*I", lambda: v*I); go("I*v", lambda: I*v); go("v/I", lambda: v/I); go("A*I", lambda: A*I); go("I*A", lambda: I*A); go("A/I", lambda: A/I)
j = QuadraticField(-1, 'j').gen(); Y = polygen(j.parent(), 'Y'); L.<l> = j.parent().extension(Y^2 - 3)
go("relative", lambda: vector([l, 1])*I); go("relative, matrix", lambda: I*matrix(L, 1, [l]))

# I beside the generator of a shifted field: the generator is p + q*I for any p and q
for a0 in (1 + I, 1 - I, 2*I + 3, -2 - 3*I, 1/2 + I/2, -I/3):
    K = QQ[a0]; a = K.gen()
    print(a0, (I*matrix(K, 1, [a])).list(), vector(K, [1, a])*I, I*vector(K, [1, a]), vector(K, [1, a])/I)
    print([a == I, a != I, I == a, I != a], [matrix(K, 1, [a]) == I, I == matrix(K, 1, [a]), matrix(K, 1, [1])*I == I])

# a matrix over a number field == I, != I, both ways, and I in sets
x = polygen(QQ)
for K, i in ((QuadraticField(-1, 'j'), QuadraticField(-1, 'j').gen()), (CyclotomicField(12), CyclotomicField(12).gen()^3),
             (QuadraticField(-4, 'k'), QuadraticField(-4, 'k').gen()/2), (QuadraticField(2, 'r'), 0), (CyclotomicField(3), 0),
             (NumberField(x^2 + 1, 'c'), NumberField(x^2 + 1, 'c').gen())):
    i = K(i)
    for B in (matrix(K, 2, [1, K.gen(), 0, 1]), i*identity_matrix(K, 2), 0*identity_matrix(K, 2), matrix(K, 1, 2, [i, 1]), matrix(K, 1, [i]), vector(K, [i, 1])):
        print([B == I, I == B, B != I, I != B])
K = QuadraticField(-1, 'j'); j = K.gen(); v = vector([1, j])
print(I in v*I, I in set(v*I), len(set(v*I) | {I}), hash(j) == hash(I), {I: 1}.get(j), {j: 1}.get(I), j in {I}, I in {j})
Y = polygen(K, 'Y'); L = K.extension(Y^2 - 3, 'l'); w = vector([L.gen(), 1])*I
print(I in w, w[1] == I, I == w[1], w[1] != I, w[0] == I, I != w[0], w[1] - I, I*w[1], w[1]*I, matrix(L, 1, [w[1]]) == I)
M = I*identity_matrix(QQ, 2)
print(M == I, I == M, identity_matrix(QQ, 2)*I == I, M != I, matrix(SR, [[I, 0], [0, I]]) == I, I == matrix(SR, [[I, 0], [0, I]]), matrix(SR, 2, 2, 1) == I)
print([matrix(QQbar, [[QQbar(I)]]) == I, matrix(CC, [[I]]) == I, matrix(CDF, [[I]]) == I, matrix(RR, [[1]]) == I, matrix(ZZ, [[1]]) == I, matrix(GF(5), [[2]]) == I])
# a + b*I, not only I
print(v*(1 + 2*I), (2 - I)*v, v/(1 + I), v*(-I), identity_matrix(K, 2)*(1 + I) == 1 + I, 1 + 2*j == 1 + 2*I, 1 + 2*I == 2*j, hash(1 + 2*j) == hash(1 + 2*I))
z = CyclotomicField(12).gen(); print(vector([z, 1])*(1 + 2*I), 3*z^3 - 1 == 3*I - 1)

# real() and imag() of an exact constant are exact
s = QQbar(I) + sqrt(2)
print(bool(real(s) == sqrt(2)), bool(imag(s) == 1), real(s), imag(s), s.real(), real(sqrt(2) + QQbar(sqrt(-2))), imag(sqrt(2)*QQbar(I)), real(QQbar(I)*sqrt(2)), imag(QQbar(1 + I)*pi))
for q in (sqrt(2) + I, (1 + I)*sqrt(2), pi*I + 1, (sqrt(2) + I)*(sqrt(3) + I), (sqrt(2) + I)^2, (sqrt(2) + I)^3, 1/(sqrt(2) + I), sqrt(2)*pi, log(2) + I*log(3),
          I*sin(1) + cos(1), exp(1)*I, sqrt(2) + sqrt(3)*I + I, I*2^(1/3) + 3^(1/3), I*pi^2, sqrt(1 + sqrt(2)) + I, SR(2)^(1/3)*(1 - I), pi + I*e, sqrt(-2) + 1):
    print(real(q), imag(q))

# fields of higher degree with I or without it
for F in (NumberField(x^4 + 1, 'c', embedding=CC(0.7, 0.7)), NumberField(x^4 + 1, 'c', embedding=CC(-0.7, 0.7)), QQ[I + sqrt(2)], NumberField(x^4 - x^2 + 1, 'c', embedding=CC(0.86, -0.5)),
          NumberField(x^8 + 1, 'c', embedding=CC(0.92, 0.38)), NumberField(x^4 - 2, 'c', embedding=CC(0, 1.1)), NumberField(x^4 + x + 1, 'c', embedding=CC(0.7, 0.9)), NumberField(x^3 - 2, 'c', embedding=1.2),
          NumberField(x^4 + 1, 'c'), QuadraticField(2, 'c'), CyclotomicField(5), QuadraticField(-3, 'c'), QuadraticField(-1, 'c')):
    c = F.gen()
    print([c^2 == I, I == c^2, c^2 + 1 == 1 + I, F(3) == 3 + 0*I, c == I, c != I, F(-1) == I^2, I^2 == F(-1)])
    print([matrix(F, 1, [c^2]) == I, matrix(F, 1, [-1]) == I^2, matrix(F, 1, [0]) == I - I, matrix(F, 0, 0) == I, matrix(F, 1, 2, [0, 0]) == I - I, vector(F, [0, 0]) == I - I])
c = NumberField(x^4 + 1, 'c', embedding=CC(0.7, 0.7)).gen(); print(vector([c, 1])*I, I*matrix(c.parent(), 1, [c + 1]))
c = QQ[I + sqrt(2)].gen(); print(vector([c, 1])*I)

# i of one field is i of another
a = NumberField(x^4 + 1, 'a', embedding=CC(0.7, 0.7)).gen(); b = NumberField(x^4 + 1, 'b', embedding=CC(-0.7, 0.7)).gen(); i = QuadraticField(-1).gen(); w = CyclotomicField(8).gen(); m = QuadraticField(-4, 'm').gen(); p = NumberField(x^4 + 1, 'p').gen(); r = QuadraticField(2, 'r').gen()
print([a^2 == I, a^2 == i, i == a^2, a^2 == w^2, w^2 == a^2, b^2 == -i, b^2 == i, m/2 == a^2, 2*a^2 + 3 == 3 + 2*i, 2*a^2 + 3 == 3 + 2*w^2, a^2 == r, p^2 == i, p^2 == I, i == CyclotomicField(4).gen(), m == 2*CyclotomicField(12).gen()^3])

# a multiple of i over a relative extension of QQ[i]
K = QuadraticField(-1, 'i'); y = polygen(K, 'y'); R = K.extension(y^2 - 2, 'r'); r = R.gen()
print([I*R(2) == 2*I, R(2)*I == 2*I, 2*I == I*R(2), R(K.gen())*2 == 2*I, R(2)*I == I, R(3) + I*R(2) == 3 + 2*I, I*R(2), r*I == I*r, (1 + 2*I)*r == r + 2*I*r])

# a field embedded by a symbolic root: sets of its elements, and the sign of that root
for D in (2, 3, 5, 10^40 + 1):
    for s in (1, -1):
        for e in (s*sqrt(D), s*QQbar(D).sqrt(), s*CC(D).sqrt()):
            a = QuadraticField(D, 'a', embedding=e).gen(); b = a/3 + 1
            print(len({a, -a}), len({a, a + 0, b, b*1}), {a: 1}[a + a - a], a in {a, -a}, len({b, -b, 1/b}))
for f, e in ((x^2 - x - 1, (1 - sqrt(5))/2), (2*x^2 + 2*x - 1, (-1 - sqrt(3))/2), (x^2 + x + 1, (-1 - sqrt(-3))/2), (4*x^2 + 4*x + 3, (-1 - I*sqrt(2))/2)):
    a = NumberField(f, 'a', embedding=e).gen()
    print(len({a, -a, a + 1}), hash(a) == hash(a + 0), len({a, a.parent()(1), 1}))
for z in (QQbar(I), QQbar(1), AA(1), AA(-3)):
    print(z, [(bool(z < o), bool(z <= o), bool(z > o), bool(z >= o), bool(o < z), bool(o >= z)) for o in (1^I, 1^(I/2))])

# the order follows the embedding (for the symbolic root -sqrt(2), test/sage-deviations.test.ts)
for e in (AA(-sqrt(2)), RR(-1.4), sqrt(2)):
    a = QuadraticField(2, 'a', embedding=e).gen()
    print(a < 0, a > 0, sorted([a, -a]), sorted([-a, a, 0*a, a + 1]), max(a, -a), 3*a < -4)
