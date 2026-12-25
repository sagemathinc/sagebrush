# Iterating a p-adic power series with no known coefficients (zero precision, or O(t^k)) gives
# list()'s [0], as Sage does; other bases give [].
R.<t> = PowerSeriesRing(Qp(3, 5))
S.<u> = PowerSeriesRing(Zp(5, 4))
T.<w> = PowerSeriesRing(QQ)
def show(label, f):
    try:
        r = repr(f())
    except Exception as e:
        r = "!" + type(e).__name__
    print(label, r)
show("list(R(0).add_bigoh(0))", lambda: list(R(0).add_bigoh(0)))
show("list(R(0).add_bigoh(2))", lambda: list(R(0).add_bigoh(2)))
show("list(O(t^3))", lambda: list(O(t^3)))
show("list(S(0).add_bigoh(0))", lambda: list(S(0).add_bigoh(0)))
show("[c for c in O(u^2)]", lambda: [c for c in O(u^2)])
show("list(O(w^3))", lambda: list(O(w^3)))
show("list(R(0).add_bigoh(0)) == R(0).add_bigoh(0).list()", lambda: list(R(0).add_bigoh(0)) == R(0).add_bigoh(0).list())
show("list(1 + t + O(t^3))", lambda: list(1 + t + O(t^3)))
