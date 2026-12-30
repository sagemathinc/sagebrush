# Matrices over GF(p^n), n > 1, large enough for the engine: product, echelon
# form, pivots, determinant, inverse, kernels, solutions, characteristic
# polynomial; the modulus primitive or not, p = 2, small, and near 2^63.
K8.<a> = GF(2^8); AES.<b> = GF(2^8, modulus=polygen(GF(2))^8 + polygen(GF(2))^4 + polygen(GF(2))^3 + polygen(GF(2)) + 1); K9.<i> = GF(9, modulus=polygen(GF(3))^2 + 1); K243.<c> = GF(3^5); P.<w> = GF((2^61 - 1)^2, modulus=polygen(GF(2^61 - 1))^2 + 1); Q.<u> = GF(9223372036854775783^2, modulus=polygen(GF(9223372036854775783))^2 + 1)
full = lambda K, m, n: matrix(K, m, n, [(K.gen() + 2)^(r*r + 3*r*s + s) + r*s for r in range(m) for s in range(n)])
low = lambda K, m, n: full(K, m, 3) * full(K, 3, n)
print([full(K, 8, 8).det() for K in (K8, AES, K9, K243, P, Q)])
print([full(K, 7, 7).charpoly() for K in (K8, AES, K9, K243, P, Q)])
print([(full(K, 7, 9) * full(K, 9, 5))[6, 4] for K in (K8, AES, K9, K243, P, Q)])
print(low(AES, 8, 10).echelon_form())
print(low(K243, 8, 10).pivots(), low(K243, 8, 10).rank(), low(K9, 9, 9).det(), low(K9, 9, 9).charpoly())
print(low(K9, 7, 9).right_kernel())
print(low(K8, 7, 8).left_kernel().basis_matrix())
print((full(K243, 8, 8)^-1)[7], full(K243, 8, 8)^-1 * full(K243, 8, 8) == 1)
print(full(P, 8, 8).solve_right(vector(P, range(8))) == full(P, 8, 8)^-1 * vector(P, range(8)))
print((low(K8, 8, 8) * low(K8, 8, 8).solve_right(low(K8, 8, 6))) == low(K8, 8, 6))
print([block_diagonal_matrix([full(K, 3, 3)] * 3).charpoly().factor() for K in (AES, K9)])
print([identity_matrix(K, 9).charpoly() == (polygen(K) - 1)^9 for K in (K8, K9, P)], [zero_matrix(K, 9).charpoly() for K in (K8, Q)], [(K.gen() * identity_matrix(K, 8)).det() for K in (AES, K243)])
print([matrix(K, 9, 9, lambda r, s: K.gen()^r if s > r else 0).charpoly() for K in (K243, P)], [matrix(K, 9, 9, lambda r, s: K.gen()^r if (r + 4) % 9 == s else 0).det() for K in (K8, K9, K243)])
print([matrix(K, 9, 9, lambda r, s: K.gen()^r if (r + 3) % 9 == s else 0).charpoly() for K in (AES, K9)])
def said(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)
said(lambda: low(K9, 8, 8)^-1)
said(lambda: low(AES, 8, 8)^-1)
said(lambda: low(K243, 8, 8).solve_right(vector(K243, range(8))))
said(lambda: low(K243, 8, 8).solve_right(full(K243, 8, 4)))
