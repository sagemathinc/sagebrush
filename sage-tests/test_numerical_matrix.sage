# Matrices over RDF and CDF (Sage's Matrix_double_dense: LAPACK) and over RR (Sage's generic matrices: the
# field's own arithmetic), as Sage 10.10 (audit B105; the expected output is Sage 10.10's): eigenvalue options and parents, solve_right and
# solve_left (an LU solve for a square matrix, the minimum-norm least squares solution otherwise, elimination
# in the field over RR), LU, condition numbers, norm orders, singular values and their cutoff, factors'
# shapes and immutability, and the errors for nonfinite entries.  Values that agree with Sage's only to
# within rounding are printed rounded.  (An inconsistent system over RR is a ValueError, where Sage returns
# an unchecked solution: the deliberate deviation of test_realfield_matrix.deviations.md, pinned in
# test/sage-mpmat.test.ts.)
def probe(label, f):
    try:
        print(label, "|", repr(f()).replace("\n", " / "))
    except Exception as e:
        print(label, "|", type(e).__name__, str(e).replace("\n", " / "))
def spectra(A, **kwargs):
    return [(x, x.parent()) for x in A.eigenvalues(**kwargs)]
def solo(F, x):
    return matrix(F, [[F(x)]])
def rounded(v):
    return [round(float(x), 12) for x in v]
def mutable(k):
    F = getattr(solo(RDF, 2), k)()[0]
    F[0, 0] = 9
    return F
# eigenvalues
probe("eig-symmetric-option", lambda: rounded(matrix(RDF, [[0, 10], [1, 0]]).eigenvalues(algorithm="symmetric")))
probe("eig-bad-keyword", lambda: solo(RDF, 2).eigenvalues(unrecognized=True))
probe("eig-homogeneous", lambda: solo(RDF, 2).eigenvalues(homogeneous=True))
probe("eig-tol", lambda: identity_matrix(RDF, 2).eigenvalues(tol=0.1))
probe("eig-parent", lambda: spectra(solo(RDF, 2)))
probe("eig-order", lambda: matrix(RDF, [[0, 1], [1, 0]]).eigenvalues())
probe("eig-zero-empty", lambda: matrix(RDF, 0, 0).eigenvalues())
probe("eig-nonsquare", lambda: matrix(RDF, 1, 2, [1, 2]).eigenvalues())
probe("eig-empty-nonsquare", lambda: matrix(RDF, 0, 3).eigenvalues())
probe("eig-inf", lambda: solo(RDF, float("inf")).eigenvalues())
probe("eig-nan", lambda: solo(RDF, float("nan")).eigenvalues())
probe("eig-RR-parent", lambda: spectra(solo(RR, 2)))
probe("eig-RR-extend", lambda: matrix(RR, [[0, 1], [-1, 0]]).eigenvalues(extend=False))
probe("eig-RR-repeated", lambda: matrix(RR, [[1, 1], [0, 1]]).eigenvalues())
probe("eig-RR-extend-real", lambda: matrix(RR, [[1, 1], [0, 1]]).eigenvalues(extend=False))
probe("eig-RR-unknown-algorithm", lambda: matrix(RR, [[1]]).eigenvalues(algorithm="unknown"))
# solutions
probe("RR-overflow-solve", lambda: matrix(RR, [[RR("1e310")]]).solve_right(vector(RR, [RR("1e310")])))
probe("RR-underflow-solve", lambda: matrix(RR, [[RR("1e-330")]]).solve_right(vector(RR, [RR("1e-330")])))
probe("RR-left-overflow", lambda: matrix(RR, [[RR("1e310")]]).solve_left(vector(RR, [RR("1e310")])))
probe("solve-RR-square-singular", lambda: matrix(RR, [[1, 1], [1, 1]]).solve_right(vector(RR, [1, 1])))
probe("solve-literal-right", lambda: solo(RDF, 2).solve_right([1]))
probe("solve-literal-left", lambda: solo(RDF, 2).solve_left([1]))
probe("solve-check", lambda: solo(RDF, 2).solve_right(vector(RDF, [1]), check=False))
probe("solve-extend", lambda: solo(RDF, 2).solve_left(vector(RDF, [1]), extend=False))
probe("solve-inconsistent", lambda: rounded(matrix(RDF, [[1], [1]]).solve_right(vector(RDF, [1, 3]))))
probe("solve-underdetermined", lambda: rounded(matrix(RDF, [[1, 1]]).solve_right(vector(RDF, [2]))))
probe("solve-CDF-underdetermined", lambda: round(float(matrix(CDF, [[1, CDF(0, 1)]]).solve_right(vector(CDF, [2])).norm()), 12))
probe("solve-square-singular", lambda: matrix(RDF, [[1, 1], [1, 1]]).solve_right(vector(RDF, [1, 1])))
probe("solve-RDF-mixed-real", lambda: solo(RDF, 2).solve_right(vector(RR, [1])).base_ring())
probe("solve-RDF-mixed-complex", lambda: solo(RDF, 2).solve_right(vector(CDF, [CDF(0, 1)])))
probe("solve-CDF", lambda: solo(CDF, CDF(0, 1)).solve_right(vector(CDF, [1])))
probe("solve-left-exact-B", lambda: solo(RDF, 2).solve_left(matrix(QQ, [[1]])))
probe("solve-nan-B", lambda: solo(RDF, 2).solve_right(vector(RDF, [float("nan")])))
probe("solve-inf-B", lambda: solo(RDF, 2).solve_right(vector(RDF, [float("inf")])))
probe("solve-empty-rhs", lambda: solo(RDF, 2).solve_right(matrix(RDF, 1, 0)))
probe("solve-empty", lambda: matrix(RDF, 0, 0).solve_right(vector(RDF, [])))
probe("solve-empty-left", lambda: matrix(RDF, 0, 0).solve_left(vector(RDF, [])))
probe("solve-wrong-rhs", lambda: solo(RDF, 2).solve_right(vector(RDF, [])))
# LU and condition numbers
probe("LU-RDF", lambda: solo(RDF, 2).LU())
probe("LU-CDF", lambda: solo(CDF, CDF(0, 1)).LU())
probe("LU-RR", lambda: solo(RR, 2).LU())
probe("cond-RDF", lambda: identity_matrix(RDF, 2).condition())
probe("cond-CDF", lambda: identity_matrix(CDF, 2).condition())
# norms
probe("norm-fro", lambda: solo(RDF, 2).norm("fro"))
probe("norm-nuc", lambda: solo(RDF, 2).norm("nuc"))
probe("norm-neg-infinity", lambda: matrix(RDF, [[1, 3], [2, 6]]).norm(-Infinity))
probe("norm-empty", lambda: matrix(RDF, 0, 0).norm())
probe("norm-frob", lambda: solo(RDF, 2).norm("frob"))
probe("norm-inf-float", lambda: solo(RDF, 2).norm(float("inf")))
probe("norm-inf", lambda: solo(RDF, 2).norm(Infinity))
probe("norm-fraction", lambda: solo(RDF, 2).norm(RDF(1.5)))
probe("norm-CDF", lambda: solo(CDF, CDF(0, 1)).norm())
probe("norm-RR-frob", lambda: identity_matrix(RR, 2).norm("frob"))
probe("norm-RR-negative", lambda: solo(RR, 2).norm(-1))
probe("norm-RR-overflow", lambda: matrix(RR, [[RR("1e310")]]).norm())
# singular values, SVD and QR
probe("RR-singular-values-wide", lambda: matrix(RR, 1, 2, [2, 0]).singular_values())
probe("RR-singular-values-tall", lambda: matrix(RR, 2, 1, [2, 0]).singular_values())
probe("RR-singular-values-order", lambda: diagonal_matrix(RR, [1, 2]).singular_values())
probe("sv-CDF", lambda: solo(CDF, CDF(0, 1)).singular_values())
probe("sv-eps", lambda: solo(RDF, 1).singular_values(eps=2))
probe("sv-auto", lambda: matrix(RDF, [[1, 1], [1, 1]]).singular_values(eps="auto"))
probe("SVD-empty-wide", lambda: [(x.nrows(), x.ncols()) for x in matrix(RDF, 0, 1).SVD()])
probe("SVD-empty-tall", lambda: [(x.nrows(), x.ncols()) for x in matrix(RDF, 1, 0).SVD()])
probe("QR-empty-tall", lambda: [(x.nrows(), x.ncols()) for x in matrix(RDF, 1, 0).QR()])
probe("SVD-immutable", lambda: solo(RDF, 2).SVD()[0].is_immutable())
probe("QR-immutable", lambda: solo(RDF, 2).QR()[0].is_immutable())
probe("SVD-factor-mutation", lambda: mutable("SVD"))
probe("QR-factor-mutation", lambda: mutable("QR"))
probe("QR-nonfinite", lambda: matrix(RDF, [[RDF(float("inf"))]]).QR())
probe("SVD-nonfinite", lambda: matrix(RDF, [[RDF(float("inf"))]]).SVD())
probe("QR-RR", lambda: solo(RR, 2).QR())
probe("QR-RR-full", lambda: solo(RR, 2).QR(full=False))
probe("QR-RR-empty", lambda: matrix(RR, 0, 0).QR())
# least squares at the ends of the doubles' range; coercion of the right-hand side; RR's singular values and
# eigenvalues (exact zero roots, exponents past the doubles', ordering, algorithms); LU's shapes for a tall
# matrix and a subnormal pivot; nonfinite condition numbers and an empty right-hand side
probe("solve-tiny-lstsq", lambda: rounded(matrix(RDF, [[1e-308], [0]]).solve_right(vector(RDF, [1e-308, 10]))))
probe("solve-QQbar-rhs", lambda: (lambda x: (x, x.parent()))(solo(RDF, 2).solve_right(vector(QQbar, [QQbar(I)]))))
probe("solve-CC-rhs", lambda: solo(RDF, 2).solve_right(vector(CC, [CC(0, 1)])).parent())
probe("solve-GF7-rhs", lambda: solo(RDF, 2).solve_right(vector(GF(7), [3])))
probe("solve-RR-GF7-rhs", lambda: solo(RR, 2).solve_right(vector(GF(7), [3])))
probe("RR-singular-values-rank-1", lambda: [round(float(x), 5) for x in matrix(RR, [[1, 1], [4, 4], [5, 5]]).singular_values()])
probe("RR-singular-values-range", lambda: matrix(RR, [[1e170, 0], [0, 1]]).singular_values())
probe("RR-overflow-eig", lambda: matrix(RR, [[RR("1e310")]]).eigenvalues())
probe("RR-eig-mpmath", lambda: matrix(RR, [[0, 1], [-1, 0]]).eigenvalues(algorithm="mpmath"))
probe("RR-eig-order", lambda: matrix(RR, block_diagonal_matrix([matrix(QQ, [[2, 1], [-1, 2]]), matrix(QQ, [[-1, 2], [-2, -1]])]).rows()).eigenvalues())
probe("LU-tall-shapes", lambda: [(X.nrows(), X.ncols()) for X in matrix(RDF, [[0, 1], [0, 2], [1, 0]]).LU()])
probe("LU-subnormal-pivot", lambda: (lambda P, L, U: (L[1, 0], U[1, 1]))(*matrix(RDF, [[1e-310, 1], [1e-310, 2]]).LU()))
probe("cond-inf-sv", lambda: solo(RDF, float("inf")).condition("sv"))
probe("cond-CDF-inf-sv", lambda: matrix(CDF, [[float("inf")]]).condition("sv"))
probe("cond-nan-sv", lambda: solo(RDF, float("nan")).condition("sv"))
probe("cond-nan-frob", lambda: solo(RDF, float("nan")).condition())
probe("solve-nan-empty-rhs", lambda: solo(RDF, float("nan")).solve_right(matrix(RDF, 1, 0)))
# scaling with right-hand sides of mixed sizes; a symbolic right-hand side; RR and CC singular values and
# eigenvalues (in doubles, printed rounded; from the exact characteristic
# polynomial when the entries span more than the doubles' range); condition numbers of infinite entries by order
probe("solve-mixed-columns", lambda: solo(RDF, 1).solve_right(matrix(RDF, [[1e300, 1e-300]])))
probe("solve-tall-mixed-columns", lambda: matrix(CDF, [[1], [0]]).solve_right(matrix(CDF, [[1e300, 1e-300], [0, 0]])))
probe("solve-wide-range-diagonal", lambda: rounded(matrix(RDF, [[1e300, 0], [0, 1e-300]]).solve_right(vector(RDF, [1e300, 1e-300]))))
probe("solve-SR-rhs", lambda: (lambda x: (x, x.parent()))(solo(RDF, 2).solve_right(vector(SR, [SR.var("x")]))))
probe("RR-singular-values-rank-1-4", lambda: [round(float(x), 5) for x in matrix(RR, [[4, 12], [9, 27], [7, 21], [11, 33]]).singular_values()])
probe("RR-singular-values-tiny", lambda: [round(float(x), 13) for x in matrix(RR, [[1, 10], [0, RR("1e-10")]]).singular_values()])
probe("CC-singular-values-range", lambda: matrix(CC, [[CC(RR("1e200"), 0), 0], [0, 1]]).singular_values())
probe("RR-eig-range", lambda: matrix(RR, [[RR("1e310"), 0], [0, -RR("1e-100")]]).eigenvalues())
probe("RR-eig-doubles", lambda: [round(float(x), 13) for x in matrix(RR, [[1, 2], [3, 4]]).eigenvalues()])
probe("RR-eig-imaginary", lambda: matrix(RR, block_diagonal_matrix([matrix(QQ, [[0, 3], [-3, 0]]), matrix(QQ, [[5]])]).rows()).eigenvalues())
probe("cond-inf-orders", lambda: [matrix(RDF, [[float("inf"), 0], [0, 1]]).condition(p) for p in [-1, -Infinity, 1, Infinity, "frob", 2, -2, "sv"]])
probe("cond-CDF-inf-orders", lambda: [matrix(CDF, [[float("inf"), 0], [0, 1]]).condition(p) for p in [-1, -Infinity, 1]])
# RealField(p) and ComplexField(p) of more than 53 bits: eigenvalues and singular values as Sage's generic ones
# (at 64 bits), from the exact characteristic polynomial
for p in [100, 500]:
    probe("R%d-eig" % p, lambda: spectra(matrix(RealField(p), [[1, 2], [3, 4]])))
    probe("R%d-singular-values" % p, lambda: (lambda s: (s, s[0].parent()))(matrix(RealField(p), [[1, 2], [3, 4]]).singular_values()))
probe("C100-eig", lambda: matrix(ComplexField(100), [[ComplexField(100)(0, 1), 1], [0, 2]]).eigenvalues())
probe("C100-singular-values", lambda: matrix(ComplexField(100), [[ComplexField(100)(0, 1), 1], [0, 2]]).singular_values())
# a defective companion matrix over RR (a 4-fold eigenvalue 1, from the exact characteristic polynomial, not
# LAPACK's 1 +- 1e-4 +- 1e-4*I); flint's and mpmath's order; a nonzero real part of a complex eigenvalue
probe("RR-eig-defective-companion", lambda: matrix(RR, [[0, 0, 0, -1], [1, 0, 0, 4], [0, 1, 0, -6], [0, 0, 1, 4]]).eigenvalues())
for alg in ["flint", "mpmath"]:
    probe("RR-eig-order-" + alg, lambda: matrix(RR, [[RR("1e300"), 0], [0, RR("1e-30")]]).eigenvalues(algorithm=alg))
probe("CC-eig-tiny-real-part", lambda: matrix(CC, [[CC(RR("1e-30"), 1)]]).eigenvalues())
probe("RR-eig-inf", lambda: matrix(RR, [[RR("inf")]]).eigenvalues())
probe("CC-eig-inf", lambda: matrix(CC, [[CC(RR("inf"), 1)]]).eigenvalues())
# least squares with a right-hand side of entries of mixed sizes (the solution 1 for each column)
for F in [RDF, CDF]:
    A, B = matrix(F, [[1e-300], [0]]), matrix(F, [[1e-300, 1e-300], [0, 1e300]])
    probe("lstsq-mixed-rhs-%s" % F, lambda: [[round(float(x.real()), 12) for x in r] for r in A.solve_right(B).rows()])
    probe("lstsq-mixed-rhs-column-%s" % F, lambda: [round(float(x.real()), 12) for x in A.solve_right(B.column(1))])
    probe("lstsq-mixed-rhs-left-%s" % F, lambda: [[round(float(x.real()), 12) for x in r] for r in A.transpose().solve_left(B.transpose()).rows()])
# a small singular value of a graded matrix (0.707..., not 0), its condition number; precision-sensitive
# complex singular values (1 + 2^-80 in A*A^H over ComplexField(100))
for F in [RDF, CDF, RR, CC]:
    probe("sv-graded-%s" % F, lambda: round(float(min(matrix(F, [[1e100, 1e100], [0, 1]]).singular_values())), 12))
for F in [RDF, CDF]:
    probe("cond-sv-graded-%s" % F, lambda: "%.10e" % matrix(F, [[1e100, 1e100], [0, 1]]).condition("sv"))
    probe("norm-minus-2-graded-%s" % F, lambda: round(float(matrix(F, [[1e100, 1e100], [0, 1]]).norm(-2)), 12))
for p in [100, 500]:
    K = ComplexField(p)
    probe("C%d-sv-precision" % p, lambda: (matrix(K, [[1, 0], [1, K(2) ** -40]]).singular_values(), matrix(K, [[1, 0], [1, K(2) ** -40]]).transpose().singular_values()))
# empty matrices: symbolic right-hand sides keep the solution's shape; norm orders as Sage's NumPy
def attempt(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__
for F in [RDF, CDF]:
    probe("solve-SR-empty-%s" % F, lambda: matrix(F, 0, 2).solve_right(matrix(SR, 0, 1)).dimensions())
    for (m, n) in [(0, 0), (1, 0), (0, 1)]:
        probe("norm-empty-%s-%d-%d" % (F, m, n), lambda: [attempt(lambda: matrix(F, m, n).norm(q)) for q in [2, -2, 1, -1, Infinity, -Infinity, "frob"]])
# least squares: right-hand sides whose small components are fitted exactly, or near the doubles' largest
# (numpy's lstsq where it is finite, else a wider exponent range); flint's and mpmath's order of tiny
# eigenvalues (the diagonal's); an LU pivot with both parts subnormal (its column unscaled)
for F in [RDF, CDF]:
    A, B = matrix(F, [[1, 0], [0, 1], [0, 0]]), matrix(F, [[1e280, 1e-150], [1e-150, 1e280], [0, 0]])
    probe("lstsq-small-components-%s" % F, lambda: [["%.6e" % float(x.real()) for x in r] for r in A.solve_right(B).rows()])
    probe("lstsq-small-components-left-%s" % F, lambda: [["%.6e" % float(x.real()) for x in r] for r in A.transpose().solve_left(B.transpose()).rows()])
    probe("lstsq-near-largest-%s" % F, lambda: ["%.6e" % float(x.real()) for x in matrix(F, [[2], [2]]).solve_right(vector(F, [1.5e308, 1.5e308]))])
for alg in ["flint", "mpmath"]:
    probe("RR-eig-order-tiny-" + alg, lambda: matrix(RR, [[RR("1e300"), 0, 0], [0, RR("2e-30"), 0], [0, 0, RR("1e-30")]]).eigenvalues(algorithm=alg))
probe("LU-CDF-subnormal-parts", lambda: (lambda P, L, U: (L[1, 0], U[1, 1]))(*matrix(CDF, [[CDF(1.7e-308, 1.7e-308), 1], [1.7e-308, 2]]).LU()))
# a fitted component that numpy's scaling of b with a underflowed (1e-315); repeated tiny eigenvalues
# (mpmath: the diagonal's order, each entry once; flint: Sage's ValueError, its balls can't be isolated);
# singular values past the doubles' largest (+Infinity, not an OverflowError); CDF's 2-norms of an
# infinite entry (NaN, as Sage's LAPACK)
for F in [RDF, CDF]:
    A = matrix(F, [[1e300, 0], [0, 1e285], [0, 0]])
    probe("lstsq-subnormal-component-%s" % F, lambda: ["%.6e" % float(x.real()) for x in A.solve_right(vector(F, [0, 1e-30, 0]))])
    probe("lstsq-subnormal-component-left-%s" % F, lambda: ["%.6e" % float(x.real()) for x in A.transpose().solve_left(vector(F, [0, 1e-30, 0]))])
    probe("cond-past-largest-%s" % F, lambda: [matrix(F, [[1e308, 1e308], [1e308, 1e308]]).condition(p) for p in ["sv", 2, -2]])
probe("norm-2-CDF-infinite", lambda: [attempt(lambda: matrix(CDF, [[float("inf")]]).norm(q)) for q in [2, -2]])
for alg in ["flint", "mpmath"]:
    probe("RR-eig-order-tiny-repeated-" + alg, lambda: matrix(RR, [[RR("1e300"), 0, 0, 0], [0, RR("2e-30"), 0, 0], [0, 0, RR("1e-30"), 0], [0, 0, 0, RR("2e-30")]]).eigenvalues(algorithm=alg))
# KNOWN row (asserted on each side): condition(-1) and condition(-Infinity) of diag(1e-310, 1). Sage's +Infinity
# comes from OpenBLAS's triangular solve, which multiplies by the overflowed reciprocal of the pivot (0 * inf =
# NaN in A^-1, which NumPy's cond reads as infinity); the inverse's columns are exactly diag(inf, 1), whose
# smallest column (row) sum is 1, and Sagebrush gives 1e-310, the product of the two norms.
import sys
for F in [RDF, CDF]:
    D = matrix(F, [[1e-310, 0], [0, 1]])
    got = [D.condition(-1), D.condition(-Infinity)]
    want = [RDF(1e-310)] * 2 if sys.implementation.name == "pyjs" else [Infinity] * 2
    assert got == want, ("KNOWN row cond-negative-subnormal changed: it needs re-review", F, got)
    probe("cond-negative-subnormal-KNOWN-%s" % F, lambda: "as recorded")
# a fitted component past the cancellation of b's large entries (2^200 - 2^200 + 2^-950), next to a tiny entry
# in a zero row: unscaled (a's entries 1) and scaled down by numpy's lstsq (a's entries 2^600)
for F in [RDF, CDF]:
    for s, bb in [(0, [0, 2^200, -2^200, 0, 2^-950, 2^-1000]), (600, [0, 2^1020, -2^1020, 0, 2^-60, 2^-1000])]:
        A = matrix(F, [[0], [2^s], [2^s], [2^s], [2^s], [0]])
        b = vector(F, [F(t) for t in bb])
        probe("lstsq-cancelled-%d-%s" % (s, F), lambda: ["%.6e" % float(x.real()) for x in A.solve_right(b)])
        probe("lstsq-cancelled-left-%d-%s" % (s, F), lambda: ["%.6e" % float(x.real()) for x in A.transpose().solve_left(b)])
# CDF's 2-norms: an entry of NaN modulus raises, an infinite one with a NaN part is NaN
inf, nan = float("inf"), float("nan")
for z in [[[CDF(inf, nan)]], [[CDF(nan, inf)]], [[CDF(-inf, nan), 1], [0, 1]], [[CDF(inf, 0), CDF(nan, 0)]]]:
    probe("norm-2-CDF-inf-nan-%s" % z, lambda: [attempt(lambda: matrix(CDF, z).norm(q)) for q in [2, -2]])
# a subnormal right-hand side numpy's lstsq leaves unscaled (a's entries 2^-499): the solution 2^-575 is kept
for F in [RDF, CDF]:
    A = matrix(F, [[0], [2^-499], [2^-499], [2^-499], [2^-499]])
    b = vector(F, [0] + [F(2^-1074)] * 4)
    probe("lstsq-subnormal-b-%s" % F, lambda: ["%.6e" % float(x.real()) for x in A.solve_right(b)])
    probe("lstsq-subnormal-b-left-%s" % F, lambda: ["%.6e" % float(x.real()) for x in A.transpose().solve_left(b)])
