# f(v), f.subs(t=v), f.subs({t: v}) and f.subs(v) are one value in one ring: for f over 13 rings and values from each of them
# (a number, polynomials in one variable, dense and sparse, and in two, fractions, matrices) and from SR.
# One line for a value and its ring; the values f refuses are listed together; "differ" where the four are not alike.
QS = QQ[sqrt(2)]; C5 = CyclotomicField(5); R100 = RealField(100); y = SR.var('y')
B = [("ZZ", ZZ), ("QQ", QQ), ("RR", RR), ("CC", CC), ("RDF", RDF), ("CDF", CDF), ("R100", R100), ("AA", AA), ("QQbar", QQbar),
     ("QS", QS), ("C5", C5), ("GF7", GF(7)), ("Z6", Zmod(6)), ("SR", SR)]
one = {"ZZ": 3, "QQ": 1/2, "RR": 0.5, "CC": CC(1, 2), "RDF": RDF(1/2), "CDF": CDF(1, 2), "R100": R100(1/2), "AA": AA(2).sqrt(),
       "QQbar": QQbar(I), "QS": QS.gen(), "C5": C5.gen(), "GF7": GF(7)(3), "Z6": Zmod(6)(5), "SR": SR(3)}
V = [("I", I), ("sqrt(2)", sqrt(2)), ("pi", pi), ("y", y), ("y+sqrt(3)", y + sqrt(3)), ("SR(I)", SR(I))]
for n, S in B:
    z = S['z'].gen(); u, v = S['u,v'].gens()
    V += [(n, one[n]), (n + "[z]", z + 2), (n + "[u,v]", 2*u + v)]
    if n not in ("AA", "QQbar", "SR"):  # (their sparse rings are dense in Sagebrush)
        V += [(n + "[z] sparse", PolynomialRing(S, 'z', sparse=True).gen() + 2)]
    if n not in ("RDF", "CC", "CDF", "Z6"):  # (no fractions over RDF, CC and CDF in Sagebrush)
        V += [(n + "(z)", 1/(z + 2))]
    V += [(n + " matrix", matrix(S, 2, 2, [1, 2, 3, 4]))]

def names(P):
    s = repr(P)
    for a, b in (("Fraction Field of ", "Frac "), ("Univariate Polynomial Ring in ", "poly "), ("Multivariate Polynomial Ring in ", "poly "),
                 ("Full MatrixSpace of 2 by 2 dense matrices", "matrices"), (" with 53 bits of precision", ""), (" with 100 bits of precision", " 100"),
                 (" with defining polynomial x^2 - 2 with sqrt2 = 1.414213562373095?", ""), ("Cyclotomic Field of order 5 and degree 4", "C5")):
        s = s.replace(a, b)
    return s

def value(f):
    try:
        r = f()
    except (TypeError, ValueError, NotImplementedError, ArithmeticError) as e:
        return type(e).__name__
    if parent(r) is SR:
        r = r.expand()  # (a sum may be written in another form)
    return str(r).replace("\n", "/") + " | " + names(parent(r))

# Not printed, since Sagebrush answers otherwise in the call too: a number of C5 in or beside a real or complex field is refused; I and
# SR(I) give a number of another ring; a sparse value in AA['t'], QQbar['t'] gives a dense polynomial; f over RDF at sqrt(2) differs in
# the last digit; a constant at a fraction, or over RR at a symbolic value, is in another ring than Sage's.
sparse = ["ZZ[z] sparse", "QQ[z] sparse", "QS[z] sparse", "C5[z] sparse", "SR(I)"]
SKIP = {"ZZ": ["I"], "QQ": ["I"], "RR": ["C5"], "R100": ["C5"], "CC": ["C5", "SR(I)"], "RDF": ["C5", "I", "AA", "QS", "R100 matrix"], "CDF": ["C5", "I", "AA", "QS"],
        "AA": sparse, "QQbar": sparse, "C5": ["RR", "CC", "RDF", "CDF", "R100", "RR(z)", "R100(z)"],
        "RR constant": ["C5", "I", "SR(I)", "QQbar", "SR", "SR[z]"], "QQbar constant": sparse,
        "C5 constant": ["RR", "CC", "RDF", "CDF", "R100"] + [r + "(z)" for r in ("ZZ", "QQ", "RR", "R100", "AA", "QS")]}
def table(f, t, name):
    refused = {}
    for l, v in V:
        if l in SKIP.get(name, ()):
            continue
        r = [value(g) for g in (lambda: f(v), lambda: f.subs(t=v), lambda: f.subs({t: v}), lambda: f.subs(v))]
        if len(set(r)) > 1:
            print(name, "at", l, "differ", r)
        elif " | " in r[0]:
            print(name, "at", l, "=", r[0])
        else:
            refused.setdefault(r[0], []).append(l)
    for e in sorted(refused):
        print(name, e, "at", ", ".join(refused[e]))

for n, S in B[:-1]:
    t = S['t'].gen(); table(t^2 + t + 1, t, n)
for n, S in B:
    if n in ("RR", "QQbar", "C5", "GF7"):
        t = PolynomialRing(S, 't', sparse=True).gen(); table(t.parent()(2), t, n + " constant")

# a zero given by position is no value: the keyword's counts
for n, S in B:
    for sparse in (False, True):
        t = PolynomialRing(S, 't', sparse=sparse).gen(); f = t^2 + t + 1
        print(n, sparse, *[value(lambda: f.subs(z, t=2)) for z in (0, S(0), t - t, GF(3)(0), matrix(ZZ, 2, 2, 0))])
