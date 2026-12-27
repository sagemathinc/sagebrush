# M.solve_right(b) and b/M for a vector b of polynomials or fractions in one variable: coefficient by coefficient,
# where M and the coefficients meet; and fractions beside something that has no common parent with them
R.<t> = QQ[]; F = R.fraction_field(); K.<a> = QuadraticField(2); J.<i> = QuadraticField(-1); S.<s> = K[]; Z.<z> = ZZ[]
def show(f):
    try: r = f()
    except (TypeError, ValueError, ZeroDivisionError) as e: print(type(e).__name__); return
    print(r, "|", r.base_ring())
A = [[1, 2], [3, 1/3]]; T = [[2, 3], [1, 1], [3, 4]]
for B in (QQ, K, J, AA, QQbar):
    for v in (vector(R, [1, t]), vector(R, [1, 2]), vector(R, [t^2 - 1, t/2])):
        show(lambda: matrix(B, A).solve_right(v)); show(lambda: matrix(B, A).solve_left(v)); show(lambda: v/matrix(B, A))
for v in (vector(F, [1/t, t]), vector(F, [1/(t + 1), 1/(t^2 - 1)]), vector(F, [1/2, 3])):
    show(lambda: matrix(QQ, A).solve_right(v)); show(lambda: v/matrix(QQ, A))
for b in ([t, 1, t + 1], [t, 1, t], [0, 0, 0]):
    show(lambda: matrix(QQ, T).solve_right(vector(R, b))); show(lambda: matrix(K, T).solve_right(vector(S, [S(R(c).list()) for c in b])))
show(lambda: matrix(QQ, [[1, 2, 3], [2, 4, 7]]).solve_right(vector(R, [t, 1])))
show(lambda: matrix(K, [[a, 1], [0, 2]]).solve_right(vector(S, [s, a*s + 1])))
show(lambda: matrix(K, [[a + 1]]).solve_right(vector(R, [t^3]))); show(lambda: matrix(QQ, [[2]]).solve_right(vector(S, [a*s])))
show(lambda: matrix(ZZ, [[2, 1], [0, 3]]).solve_right(vector(Z, [z, 1]))); show(lambda: vector(Z, [z, 1])/identity_matrix(ZZ, 2))
show(lambda: matrix(GF(7), [[2, 1], [0, 3]]).solve_right(vector(GF(7)["w"], [GF(7)["w"].gen(), 1]))); show(lambda: matrix(GF(7), [[2]]).solve_right(vector(R, [t])))
show(lambda: matrix(QQ, A).solve_right(vector(R, [t]))); show(lambda: matrix(QQ, [[1, 1], [1, 1]]).solve_right(vector(R, [t, 1])))
show(lambda: matrix(QQ, A).solve_right(vector([t, 1]))); show(lambda: vector([t, 1])/matrix(K, [[1, a], [0, 1]]))
def ref(f):
    try: return f()
    except TypeError: return "TypeError"
print([ref(lambda: x - 1/z) for x in (Zmod(6)(5), "2", QQ["x"](2), QQ["x"].gen())], [ref(lambda: 1/z - x) for x in (Zmod(6)(5), "2", QQ["x"].gen())])
