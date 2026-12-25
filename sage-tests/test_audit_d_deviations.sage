# Where Sage 10.10 is wrong or gives up and Sagebrush does not (audits B69, B85, B259): every line that differs has its proof in
# test_audit_d_deviations.deviations.md.
def show(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)

var('x y a')
A = matrix(ZZ, [[4, 1, 7], [2, 9, 5], [3, 3, 8]])
def reduced_one():
    B, T = A.LLL(delta=1, transformation=True)
    return T*A == B and abs(T.det()) == 1 and B.is_LLL_reduced(delta=1)
show("LLL, delta = 1", reduced_one)
show("polylog on the cut", lambda: abs(CC(polylog(1, RR(3))) + CC(log(-2.0))) < 1e-12)
show("dilog on the cut", lambda: abs(CC(dilog(RDF(2))) - CC(pi^2/4, -pi*log(2))) < 1e-12)
def assumed(facts, f):
    forget()
    for q in facts:
        assume(*q) if isinstance(q, tuple) else assume(q)
    show(facts, f)
    forget()
assumed([a == y], lambda: limit((a - y)*x + 1, x=oo))
assumed([(x, 'integer')], lambda: list(solve(x == 1/2, x)))
assumed([(x, 'integer')], lambda: list(solve(x == 5, x)))
assumed([(x, 'even')], lambda: list(solve(x == 3, x)))
show("0^x at 0", lambda: limit(SR(0)^x, x=0))
show("0^x at -1", lambda: limit(SR(0)^x, x=-1))
var('x y')
show("taylor, order 0 in two variables", lambda: (taylor(x + y, (x, 1), (y, 2), 0), taylor(x + y, (x, 0), (y, 0), 0)))
show("taylor, order 0, one variable of two", lambda: taylor(x + y, (x, 1), 0))
show("taylor, order -1 in two variables", lambda: taylor(x + y, (x, 1), (y, 2), -1))
show("taylor, dependent points", lambda: taylor(x*y, (x, y), (y, 0), 1))
show("matrix(GF(5), [[2]]).row_space(base_ring=Zmod(6))", lambda: matrix(GF(5), [[2]]).row_space(base_ring=Zmod(6)))
show("RDF, check=False, no solution", lambda: matrix(RDF, [[1], [1]]).solve_right(vector(RDF, [2, 3]), check=False))
show("2 x + 3 y = 1 mod 12", lambda: matrix(Zmod(12), [[2, 3]]).solve_right(vector(Zmod(12), [1])))
show("row spaces over Zmod(6) with a basis", lambda: [matrix(GF(5), m).row_space(base_ring=Zmod(6)).basis_matrix().rows() for m in ([[1]], [[1, 2]], [[1, 2], [0, 1]])])
show("eta = 0.6, a double below 3/5", lambda: matrix(ZZ, [[5, 0], [3, 8]]).is_LLL_reduced(eta=RR(3/5)))
show("mu just above 3/5", lambda: [matrix(ZZ, [[10^20, 0], [6*10^19 + 1, 10^20]]).is_LLL_reduced(eta=e) for e in (3/5, SR(3/5), AA(3/5))])
show("mu just below sqrt(3)/3", lambda: [matrix(ZZ, [[10^30, 0], [isqrt(10^60//3), 10^30]]).is_LLL_reduced(eta=e) for e in (sqrt(3)/3, AA(sqrt(3)/3))])
show("eta = sqrt(delta)", lambda: matrix(ZZ, [[2, 0], [1, 2]]).is_LLL_reduced(delta=AA(3/4), eta=AA(3/4).sqrt()))
show("delta = pi/4", lambda: matrix(ZZ, [[5, 0], [3, 8]]).LLL(delta=pi/4))
show("taylor, a zero of order above n", lambda: [taylor(x - 1, x, 1, 0), (x - 1).taylor(x, 1, 0), taylor(x + 1, x, 1, -1), taylor(5, x, 1, -1)])
