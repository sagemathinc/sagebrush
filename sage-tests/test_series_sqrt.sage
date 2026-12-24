# Square roots of power series over QQ at precisions where the long-series route applies (64 terms
# and more), next to short ones: exact series, series with a big-oh, a leading coefficient that is a
# square other than 1, an even valuation, and an exact square.
def show(label, f):
    try:
        r = repr(f())
    except Exception as e:
        r = "!" + type(e).__name__
    print(label, r)

R.<t> = PowerSeriesRing(QQ, default_prec=200)
s = (1 + t).sqrt()
show("(1 + t).sqrt() at 200, coefficients 190-199", lambda: [s[k] for k in range(190, 200)])
show("its precision, and s^2 == 1 + t", lambda: (s.prec(), s^2 == 1 + t + O(t^200)))
u = (4 + 3*t - t^5 + 7/2*t^9).sqrt()
show("(4 + 3t - t^5 + 7/2 t^9).sqrt() at 200, coefficients 100-104", lambda: [u[k] for k in range(100, 105)])
show("its square", lambda: u^2 == 4 + 3*t - t^5 + 7/2*t^9 + O(t^200))
show("((1 + t + t^2)^2).sqrt()", lambda: ((1 + t + t^2)^2).sqrt())
w = (9*t^4 + t^5 + O(t^150)).sqrt()
show("(9t^4 + t^5 + O(t^150)).sqrt(): valuation, precision, coefficients 70-74", lambda: (w.valuation(), w.prec(), [w[k] for k in range(70, 75)]))
show("(1 + t).sqrt(prec=70) coefficients 65-69", lambda: list((1 + t).sqrt(prec=70))[65:70])
show("(1 + t).sqrt(prec=5)", lambda: (1 + t).sqrt(prec=5))
show("(1 + t + O(t^100)).sqrt() coefficient 99", lambda: (1 + t + O(t^100)).sqrt()[99])
show("(2 + t).sqrt()", lambda: (2 + t).sqrt())
show("(1/4 - t^3 + O(t^80)).sqrt() coefficients 75-79", lambda: list((1/4 - t^3 + O(t^80)).sqrt())[75:80])
show("((2^1024 + t)^2).sqrt(prec=128)", lambda: ((2^1024 + t)^2).sqrt(prec=128))
show("((1000 + t)^2).sqrt(prec=500)", lambda: ((1000 + t)^2).sqrt(prec=500))
show("(10^30 + t).sqrt(prec=80) coefficient 79", lambda: (10^30 + t).sqrt(prec=80)[79])
show("(1 + 3/7*t).sqrt(prec=100) coefficient 99", lambda: (1 + 3/7*t).sqrt(prec=100)[99])
