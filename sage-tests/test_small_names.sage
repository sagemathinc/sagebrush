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
