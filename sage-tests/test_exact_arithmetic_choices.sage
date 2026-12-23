# Values where Sagebrush and Sage 10.10 differ on purpose: the output is Sagebrush's, and each line's reason is in
# test_exact_arithmetic_choices.deviations.md.
def show(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__, str(e)[:100])

show("sigma(6, -1)", lambda: sigma(6, -1))
show("sigma(2, -1)", lambda: sigma(2, -1))
show("euler_phi(6.0)", lambda: euler_phi(6.0))
show("euler_phi(1/2)", lambda: euler_phi(1/2))
show("inverse_mod(1/2, 7)", lambda: inverse_mod(1/2, 7))
show("inverse_mod(3/1, 7)", lambda: inverse_mod(3/1, 7))
show("inverse_mod(Mod(2, 15), 5)", lambda: inverse_mod(Mod(2, 15), 5))
show("cyclotomic_polynomial(5/2)", lambda: QQ['x'].cyclotomic_polynomial(5/2))
show("Mod(1, 1).log()", lambda: Mod(1, 1).log())
V = GF(5)^2
W = V.subspace([V([1, 0]), V([0, 1])])
show("equal spaces, equal hashes", lambda: (V == W, hash(V) == hash(W)))
F = GF(4)
show("GF(4) augmented by GF(2)", lambda: matrix(F, [[F.gen()]]).augment(matrix(GF(2), [[1]])))
show("GF(2) augmented by GF(5)", lambda: matrix(GF(2), [[1]]).augment(matrix(GF(5), [[1]])))
show("RR, no solution", lambda: matrix(RR, [[1], [1]]).solve_right(vector(RR, [1, 3])))
show("RR, singular, no solution", lambda: matrix(RR, [[1, 1], [1, 1]]).solve_right(vector(RR, [1, 2])))
show("singular values of a singular matrix", lambda: [matrix(RDF, [[t, t], [t, t]]).singular_values()[1] for t in [1e160, 1e-170]])
show("subnormal singular value", lambda: matrix(RDF, [[0, 1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [-5e-324, 0, 5e-324, -5e-324]]).singular_values())
show("factor(-12) * (-3)", lambda: factor(-12) * (-3))
show("factor(12) * 0", lambda: factor(12) * 0)
show("factor(48*49, limit=1), limit=2, limit=3", lambda: [factor(48*49, limit=b) for b in (1, 2, 3)])
show("factor(12, limit=1)", lambda: factor(12, limit=1))
show("gcd of a NaN", lambda: gcd([RR("NaN")]))
show("GF(1000003, modulus='conway').gen()", lambda: GF(1000003, modulus="conway").gen())
show("a singular system over RR off by 0.01", lambda: matrix(RR, [[0.1, 0.2], [0.3, 0.6]]).solve_right(vector(RR, [0.1, 0.31])))
