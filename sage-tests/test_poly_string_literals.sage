# A polynomial ring converts a string with exact literals: '1/10' is a rational, not a float, and
# '3' an element of the ring, not a Python int; over a number field the ring's variable wins over
# the field's generator when they share a name.  Sage's answers.
K.<a> = NumberField(QQ['t']('t^2-2'))
R.<x> = PolynomialRing(K)

def show(label, f):
    try:
        v = f()
        print(label, "|", v, "|", v.parent())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)

show("nf 1/10+2/10-3/10", lambda: (x^2 - 2 + R("1/10+2/10-3/10")).factor()[0][0])
show("nf 1/3", lambda: R("1/3"))
show("nf y^2 + a", lambda: R("x^2 + a"))
show("nf exponents", lambda: R("a/3*x^(2) - 2^-1"))
P = PolynomialRing(K, 'a')
show("nf shared name", lambda: P("a^2-3"))
F = P("a^2-3").factor()
print("nf shared name factor |", F, "|", F.unit(), len(F))
show("nf shared name degree", lambda: P("a").degree())
Q.<y> = QQ[]
show("QQ 1/10+2/10", lambda: Q("1/10+2/10"))
show("QQ y^2/3", lambda: Q("y^2/3"))
show("QQ 3", lambda: Q("3"))
Z.<z> = ZZ[]
for s in ["1/2", "z/2", "4/2*z", "(z+1)^2", "-3"]:
    show("ZZ " + s, lambda: Z(s))
