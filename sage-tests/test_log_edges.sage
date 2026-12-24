# log_gamma near its zeros 1 and 2, logarithms to the base 1 and 0, and erf, erfc, gamma
# in CC inside the range of a double (part of #3086, #3078)
def show(label, f):
    try:
        r = f()
        print(label, "|", r)
    except Exception as e:
        print(label, "| ERR", type(e).__name__)

show("near 1", lambda: [RR(1 + k/2^51).log_gamma() for k in [-3, -1, 1, 2]])
show("near 2", lambda: [RR(2 + k/2^50).log_gamma() for k in [-3, -1, 1, 2]])
show("near 1 and 2", lambda: [RR(t).log_gamma() for t in ['1.000001', '2.000001', '0.8', '1.25', '1.9']])
show("the function", lambda: log_gamma(RR(1 - 1/2^51)))
show("at the zeros", lambda: [RR(1).log_gamma(), RR(2).log_gamma()])
for F in [RR, RDF, RealField(100), RealField(2)]:
    for b in [1, 0, 2, 1/2, RR('+infinity')]:
        show("log to the base %s in %s" % (b, F), lambda: [F(t).log(b) for t in [0, 1/2, 1, 2, RR('+infinity')]])
show("base -1", lambda: [RealField(100)(t).log(-1) for t in [1/2, 1, 2]] + [RR(2).log(-1)])
show("in range", lambda: [gamma(CC(1, 1)), erf(CC(1, 1)), erf(CC(0, 0))])
