# Ranges with a negative endpoint tolerance, and ranges of polynomials in several variables over ZZ. Sage 10.10's answers,
# but for the rows named in test_range_tolerances.deviations.md.
def show(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__)

def both(a, b, s, **kw):
    return srange(a, b, s, **kw), srange(a, b, s, include_endpoint=True, **kw)

# a negative tolerance takes the numbers whose index lies below the quotient minus it: 0.9 + 0.1 is 1, and 1 isn't
show("0.9", lambda: srange(0, 0.9, endpoint_tolerance=-0.1))
show("-0.9", lambda: srange(0, -0.9, -1, endpoint_tolerance=-0.1))
show("0.95", lambda: srange(0, 0.95, endpoint_tolerance=-0.1))
show("2^-52", lambda: len(srange(0, 1.0, endpoint_tolerance=-2^-52)))
show("2^-60", lambda: len(srange(0, 1.0, endpoint_tolerance=-2^-60)))
show("pi", lambda: srange(0, pi, endpoint_tolerance=-0.1))
def lengths(K, tolerance):
    return [len(srange(K(0), K(i)/10, K(1)/j, endpoint_tolerance=tolerance)) for i in range(-2, 22) for j in (1, 3, 7)]
for K in (RR, RDF, RealField(24), RealField(100), SR):
    for name, tolerance in (("-0.1", -0.1), ("-1/10", -1/10), ("float", float(-0.1)), ("100 bits", RealField(100)(-1/10)), ("-0.25", -0.25)):
        show("%s, %s" % (K, name), lambda: lengths(K, tolerance))

# polynomials in several variables
P = ZZ['a,b']; a, b = P.gens()
show("0, 1, 2", lambda: srange(0, 1, 2, universe=P))
show("0, 3, 1", lambda: srange(0, 3, 1, universe=P))
show("0, 4, 2", lambda: both(0, 4, 2, universe=P))
show("0, -1, -2", lambda: srange(0, -1, -2, universe=P))
show("0, -1, 2", lambda: srange(0, -1, 2, universe=P))
show("3b by 2b + 1", lambda: [0, 2*b + 1 .. 3*b])
show("3b by b", lambda: both(0, 3*b, b))
show("3b + 1 by b", lambda: srange(0, 3*b + 1, b))
show("b - a by 3b", lambda: srange(0, b - a, 3*b))
show("a^2 by 5a^2", lambda: srange(0, a^2, 5*a^2))
show("a by b", lambda: srange(0, a, b))
show("iterator", lambda: list(xsrange(0, 1, 2, universe=P)))
show("0, 5, 3", lambda: srange(0, 5, 3, universe=P))
show("0, 5, 3 in ZZ", lambda: srange(0, 5, 3))
show("0, 5, 3 in QQ[a,b]", lambda: srange(0, 5, 3, universe=QQ['a,b']))

# the end belongs to [a..b]
for p in (2, 3, 5):
    k = GF(p)
    show("GF(%s)" % p, lambda: [k(0) .. k(p - 1)])
    v = vector(k, [1, 0])
    show("GF(%s)^2" % p, lambda: [0*v, v .. (p - 1)*v])
w = vector(QQ, [1, 2])
show("QQ^2", lambda: [0*w, w .. 3*w])
