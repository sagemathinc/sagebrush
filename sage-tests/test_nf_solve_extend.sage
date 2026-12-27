# M.solve_right(b, extend=False) and solve_left for polynomials in b: a solution in the ring of polynomials, not in its
# fraction field; over ZZ['z'] an integral one or none. And b of polynomials beside fractions.
Z.<z> = ZZ[]; R.<t> = QQ[]; F = R.fraction_field(); K.<a> = QuadraticField(2); S.<s> = K[]
def r(n, f):
    try: x = f(); print(n, "|", x, "|", x.base_ring())
    except (ValueError, TypeError) as e: print(n, "|", type(e).__name__, "|", e)
Ms = {"ZZ2": matrix(ZZ, [[2]]), "ZZ1": matrix(ZZ, [[1]]), "ZZsq": matrix(ZZ, [[2, 1], [0, 3]]), "ZZtall": matrix(ZZ, [[1], [1]]), "QQ2": matrix(QQ, [[2]]), "QQsq": matrix(QQ, [[1, 2], [3, 4]]), "K": matrix(K, [[a]]), "GF7": matrix(GF(7), [[2]]), "SR": matrix(SR, [[2]]), "AA": matrix(AA, [[2]])}
bs = {"z": [z], "2z": [2*z], "2z+4": [2*z + 4], "0": [Z(0)], "z,3": [z, Z(3)], "2z+1,3": [2*z + 1, Z(3)], "z,z": [z, z]}
for m, M in Ms.items():
    for b, L in bs.items():
        if len(L) != M.nrows(): continue
        r(m + " " + b, lambda: M.solve_right(vector(Z, L), extend=False)); r(m + " left " + b, lambda: M.transpose().solve_left(vector(Z, L), extend=False))
        r(m + " inferred " + b, lambda: M.solve_right(vector(L), extend=False)); m != "GF7" and r(m + " extended " + b, lambda: M.solve_right(vector(R, [c.change_ring(QQ).list() for c in L])))
for m in ("ZZ2", "QQ2", "ZZsq", "QQsq"):
    M = Ms[m]; n = M.nrows()
    for nm, v in (("t", vector(R, [t, 1][:n])), ("1/t", vector(F, [1/t, 1][:n])), ("s", vector(S, [a*s, 1][:n])), ("2/t", vector(F, [2/t, 6][:n]))):
        r(m + " " + nm, lambda: M.solve_right(v, extend=False))
r("unchecked", lambda: matrix(ZZ, [[1], [1]]).solve_right(vector(Z, [z, 1]), check=False)); r("unchecked, not extended", lambda: matrix(ZZ, [[2]]).solve_right(vector(Z, [z]), check=False, extend=False))
for n, w in (("1/t, t", [1/t, t]), ("t, 1/t", [t, 1/t]), ("1/t, 2", [1/t, 2]), ("z, 1/2", [z, 1/2]), ("1/z, z", [1/z, z])):
    r(n, lambda: identity_matrix(QQ, 2).solve_right(vector(w)) if n != "1/z, z" else identity_matrix(ZZ, 2).solve_right(vector(w))); r(n + " not extended", lambda: identity_matrix(ZZ, 2).solve_right(vector(w), extend=False))
