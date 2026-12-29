# Parts of a matrix (submatrix, delete_rows, matrix_from_rows, with_swapped_rows, ...), its numerical values, the functions
# det and product, the period of a quadratic irrational's continued fraction, height(normalised=) and a subspace's Sturm bound
# (outputs from Sage 10.10)
def t(s):
    try:
        r = sage_eval(s, locals=globals())
        print(s, '->', repr(r).replace('\n', ' / '), *([r.base_ring()] if hasattr(r, 'nrows') else []))
    except Exception as e:
        print(s, '->', type(e).__name__)

M = matrix(QQ, 3, 4, range(12)); Z = matrix(ZZ, 3, 4, range(12)); F = matrix(GF(7), 3, 4, range(12)); X0 = matrix(QQ, 0, 3)
var('u k y'); Y = matrix(SR, 2, 2, [u, 1, 2, u^2]); R.<x> = QQ[]; P = matrix([[x, 1], [2, x^2]])
RR3 = matrix(RR, 2, 2, [1, 2, 3, 4]); Q8 = matrix(Zmod(8), 2, 2, [1, 2, 3, 5]); K.<a> = QuadraticField(7); KM = matrix(K, 2, 2, [a, 1, 2, a])
for A in ["M", "Z", "F", "Y", "P", "RR3", "Q8", "KM", "X0"]:
    for c in ["submatrix()", "submatrix(1)", "submatrix(0,1)", "submatrix(1,1,1,1)", "delete_rows([0])", "delete_columns([0])", "matrix_from_rows([1,0])", "matrix_from_columns([1,1])", "n()", "n(digits=5)", "n(20)", "with_swapped_rows(0,1)", "with_swapped_columns(0,1)", "apply_map(lambda e: e + 1)", "nonpivots()"]:
        t(A + "." + c)
for s in ["M.submatrix(-1,-1)", "M.submatrix(5,5)", "M.submatrix(0,0,9,9)", "M.submatrix(0,0,0,2)", "M.submatrix(row=1,col=1,nrows=1,ncols=2)", "M.submatrix(0,0,-1,-1)", "M.submatrix(0,0,-2,2)", "M.delete_rows([5])", "M.delete_rows([-1])", "M.delete_rows([0,0])", "M.delete_rows([5], check=False)", "F.delete_rows([5], check=False)", "M.delete_rows(0)", "M.delete_rows([])", "M.delete_rows(range(3))", "M.matrix_from_rows([3])", "M.matrix_from_rows([-1])", "M.matrix_from_columns([4])", "M.matrix_from_rows([])", "M.with_swapped_rows(0,3)", "M.apply_map(lambda e: e, ZZ)", "Z.apply_map(lambda e: e/2)", "Z.apply_map(lambda e: 1.5)", "Z.apply_map(str)"]:
    t(s)
for s in ["matrix([[I,1],[1,2]]).n()", "matrix(CC,1,1,[2]).n(20)", "matrix(QQbar,1,1,[2]).n()", "matrix(QQ,1,1,[1/3]).numerical_approx(30)", "numerical_approx(matrix(QQ,1,1,[1/3]))"]:
    t(s)
for s in ["det(M)", "det(Q8)", "det(M.submatrix(0,0,3,3))", "det(P)", "product([])", "product([2,3],7)", "product(iter([2,3]))", "product([matrix([[1,1],[0,1]])]*3)", "product(k,k,1,5)", "product(1+1/k,k,1,4)", "product(k,k,3,1)"]:
    t(s)
for s in ["vector([1,2]).apply_map(lambda e:e/2)", "vector([1,2]).apply_map(lambda e:e, QQ)", "vector([1,2]).pairwise_product(vector(QQ,[1/2,4]))", "vector([1,2]).inner_product(vector([3,4]))"]:
    t(s)
for s in ["continued_fraction(a).period()", "continued_fraction((1+a)/2).preperiod()", "continued_fraction((3+a)/5).period()", "continued_fraction(-a).preperiod_length()", "continued_fraction(a).period_length()", "continued_fraction(3/7).period()", "continued_fraction(3/7).preperiod()"]:
    t(s)
E = EllipticCurve([0,0,1,-1,0]); print(E(0,0).height(normalised=False) == E(0,0).height(normalised=True) == E(0,0).height(), E(0).height(normalised=False))
print(ModularSymbols(11,2).cuspidal_subspace().sturm_bound(), ModularSymbols(37,2).new_subspace().sturm_bound(), ModularSymbols(11,4).eisenstein_subspace().sturm_bound())
