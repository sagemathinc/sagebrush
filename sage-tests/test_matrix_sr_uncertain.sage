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
