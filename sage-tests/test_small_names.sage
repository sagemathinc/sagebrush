# fundamental_discriminant, smith_form(transformation=), Order.ideal, a[i] of a number field element
print([fundamental_discriminant(d) for d in [20, 1, 0, 4, 5, -23, -4, 8, 12, -12, 45, 18, -1, 3, 10^20 + 39]])
print([d for d in range(-60, 61) if ZZ(d).is_fundamental_discriminant()])
print(matrix(ZZ, 2, 2, [2, 4, 6, 8]).smith_form(transformation=False)); print(matrix(ZZ, 2, 3, [1..6]).smith_form(False))
C = matrix(QQ, 2, 2, [1/2, 4, 6, 8]); print(C.smith_form(transformation=False)); print(C.smith_form(transformation=False, integral=True))
D, U, V = C.smith_form(integral=ZZ); print(D == U*C*V, abs(U.det()), abs(V.det()))
def t(f):
    try: print(f())
    except (TypeError, IndexError) as e: print(type(e).__name__)
x = polygen(QQ, 'x'); K.<w> = NumberField(x^3 + x^2 - 2*x - 1); O = K.maximal_order(); P = K.order(2*w); a = w^2 + 1
print(a[0], a[1], a[2], (w/2)[1], K(5)[1], O(w)[1]); t(lambda: a[3]); t(lambda: a[-1])
Q.<s> = QuadraticField(5); print((s + 3)[1], (s + 3)[-1]); t(lambda: s[2])
for A, gens in [(O, [7, 0, a, [7, w], [13, w - 5], 1/2]), (P, [7, 2*w, [2, 2*w], w]), (Q.maximal_order(), [2, s, [11, s - 4]]), (Q.order(s), [2, [2, s + 1], s + 3, 0])]:
    for g in gens: t(lambda: (A.ideal(g), A.ideal(g).norm()))
V.<v> = NumberField(x^3 - 8*x + 40); B = V.maximal_order(); print(B.ideal(v), B.ideal([2, v]).norm(), v/2 in B.ideal(v), B.ideal(v)*B.ideal([3, v + 1]))
R = Q.order(s); I = R.ideal([2, s + 1]); print(I*I == R.ideal(2)*I, I == R.ideal(2), I + 3, I*s, I^3, 2*R, I <= R.ideal(1), 1 + s in I, 1 in I, I.ring() is R, I.gens())
print(Q.maximal_order().ideal(2) == Q.ideal(2), Q.maximal_order().ideal(2)*Q.ideal(3))

# a function of the user's gets Sage's integers, empty objects keep their ring, and an index counts by its value
for M in matrix(QQ, 2, 3, range(6)), matrix(GF(7), 2, 3, range(6)):
    print(M.delete_rows([1.0]).list(), M.delete_columns([1.0]).list(), M.delete_rows([1/2, 7, -1], check=False) == M)
    for bad in [1/2], [7, -1]:
        try:
            M.delete_columns(bad)
        except IndexError as e:
            print(e)
print(matrix(ZZ, [[2, 3]]).apply_map(lambda z: 1/z), vector([2, 3]).apply_map(lambda z: 1/z), matrix(ZZ, [[2, 4]]).apply_map(lambda z: z.is_prime()))
print([X.apply_map(lambda z: z, QQ).base_ring() for X in (matrix(ZZ, 0, 2), matrix(GF(5), 2, 0), vector(ZZ, []), vector(GF(5), []))])
for R, S in (ZZ, QQ), (GF(7), ZZ), (RR, CC), (ZZ, ZZ['x']):
    print([vector(R, v).pairwise_product(vector(S, v)).base_ring() for v in ([], [1])])
for v in [], [1]:
    try:
        vector(QQ, v).pairwise_product(vector(GF(7), v))
    except TypeError as e:
        print(e)
s = QuadraticField(5, 's').gen(); c = continued_fraction(s)
print(1/c.period()[0], 1/c.preperiod()[0], parent(c.period_length()), 1/product([]), parent(product(iter([]))), product([2, 3], z=7))
k = var('k'); print(product(k, k, 1, 3, algorithm='maxima'), 1/product(k, k, 1, 3))
try:
    product(k, k, 1, 3, algorithm='bogus')
except ValueError as e:
    print(e)
# one entry is its own Smith form over a field; over ZZ the transformations are over ZZ
D, U, V = matrix(QQ, [[1/2, 4], [6, 8]]).smith_form(integral=ZZ); print(U.base_ring(), V.base_ring(), D.base_ring(), D.diagonal())
print(matrix(QQ, [[2/3]]).smith_form(), matrix(QQ, [[-4]]).smith_form(False, integral=True))
# more digits than an entry has, and an integer in a finite field
for A in matrix(RR, [[1]]), matrix(CC, [[CC(0, 1)]]), matrix(CDF, [[1]]), matrix(GF(4, 'b'), [[1]]):
    print(A.n(80), A.n(80).base_ring(), A.n(digits=5))
# coordinates: pairs in the field of a square root
x = polygen(QQ, 'x')
for a in s, NumberField(x^2 - 5, 't').gen(), NumberField(x^2 - x - 1, 't').gen(), CyclotomicField(3).gen(), NumberField(x^3 - 2, 't').gen(), s.parent().maximal_order().gen(1):
    r = []
    for i in -1, slice(None), 2:
        try:
            r.append(a[i])
        except (IndexError, TypeError) as e:
            r.append(type(e).__name__)
    print(r)
# ideals of two orders and of the field
K = s.parent(); A, B = K.maximal_order(), K.order(s); J, T, H = A.ideal(2), B.ideal(2), K.ideal(2)
print(J == A(2), A(2) == J, J == K(2), K(2) == J, J == 2, 2 == J, T == B(2), J == T, J == H, H == J, T == H, H == T, J != H)
print(J < A.ideal(1), J <= J, J < J, A.ideal(1) > J, T < 1, J <= H, H >= J)
print([I.norm() for I in (H + J, J + H, J + T, T + J, T + H, H + T, J + J, J*H, T*H, QQ(2)*B, J*QQ(2), J + QQ(2), 2*J, J/H, H/J)])
print(J.base_ring(), J.gens_reduced()[0].parent() == A, J.ring() == A, parent(T.norm()))
for f in (lambda: J*T, lambda: J - J, lambda: J - A(2), lambda: J*(1/2), lambda: J < T, lambda: J < K(2), lambda: T + A.ideal(1)):
    try:
        print(f())
    except TypeError:
        print("TypeError")
# a Smith form is a matrix of its own, and a slice of the coordinates holds rationals
for f in (lambda M: M.smith_form(), lambda M: [M.smith_form(False)], lambda M: [M.smith_form(False, integral=True)]):
    M = matrix(QQ, [[3]]); D = f(M)[0]; D[0, 0] = 7; print(M, D)
a, b = (1 + 3*s)[:]; print(parent(a), parent(b), a/b, (a/b)*s, (1 + 3*s)[1:], (4*s)[::-1])
