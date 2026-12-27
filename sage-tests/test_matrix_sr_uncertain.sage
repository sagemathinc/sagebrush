# Matrices of series and intervals whose determinant is 0 only to a precision, and series whose coefficients are known to a precision only (O(q^2) as a constant of QQ[[q]][[t]]): singular or not is answered only when it is proved, and the inner precision is kept.
def show(name, f):
    try: print(name, f())
    except (NotImplementedError, ZeroDivisionError) as e: print(name, type(e).__name__)
R.<q> = PowerSeriesRing(QQ); S.<t> = PowerSeriesRing(R); L.<w> = LaurentSeriesRing(QQ)
z = S([O(q^2)])
Ms = [matrix([[1, 1], [1, 1 + O(q^2)]]), matrix([[1, 1], [1, 1 + O(w^2)]]), matrix([[O(q^3)]]), matrix([[q, q], [1, 1]]), matrix([[1, 1], [1, 2 + O(q^2)]]), matrix([[w, 0], [0, 1]]),
      matrix([[RIF(1), RIF(1)], [RIF(1), RIF(0, 2)]]), matrix([[RIF(1), RIF(1)], [RIF(1), RIF(2, 3)]]), matrix([[RIF(1), RIF(1)], [RIF(1), RIF(1)]]),
      matrix([[z, 1], [1, 1 + O(t^2)]]), matrix([[z, S(1)], [S(1), S(1)]]), matrix([[z, S(0)], [S(0), S(1)]]), matrix([[S(1), S(1)], [S(1), 1 + t*O(q^2)]])]
for i, M in enumerate(Ms):
    show("%d is_singular" % i, M.is_singular)
    if i > 8:
        for f in ("det", "inverse", "rank", "adjugate"): show("%d %s" % (i, f), getattr(M, f))
# is_invertible: the determinant is a unit of the ring (q is none of QQ[[q]], w is one of QQ((w)), 2 none of ZZ[[v]]), or refused where that isn't known
Z.<v> = PowerSeriesRing(ZZ); LZ.<u> = LaurentSeriesRing(ZZ); X.<a, b> = QQ[]
for n, e in [("q", q), ("1 + q", 1 + q), ("O(q^2)", O(q^2)), ("1 + O(q^2)", 1 + O(q^2)), ("O(q^0)", R(0).add_bigoh(0)), ("0", R(0)), ("w", w), ("1/w + O(w)", 1/w + O(w)), ("O(w^2)", O(w^2)), ("2 + v", 2 + v), ("-1 + O(v)", -1 + O(v)), ("u", u), ("2*u", 2*u), ("z", z), ("1 + z", 1 + z), ("q + t", q + t), ("1 + q + t", 1 + q + t), ("RIF(0, 1)", RIF(0, 1)), ("RIF(1, 2)", RIF(1, 2)), ("a", a), ("X(3)", X(3))]:
    A = e.parent(); show(n, matrix(2, 2, [e, A(0), A(0), A(1)]).is_invertible); show(n, matrix(2, 2, [A(1), A(1), A(1), 1 + e]).is_invertible)
print(matrix([[q, 1]]).is_invertible())
