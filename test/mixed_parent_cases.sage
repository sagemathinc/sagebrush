# Mixed-parent + - * / and ==, in both orders: residues, polynomials and fractions of polynomials over ZZ, QQ, Zmod(n)
# and finite fields, with each other and with real and complex numbers (lib/_sage_frac.py _fraction_pair, lib/_sage_ff.py;
# test/mixed-parent.test.ts; issue 17430).  mixed_parent_cases.out is this file's output in Sage 10.10.  One row for an
# ordered pair: "none" when the four operations raise Sage's "unsupported operand parent(s)" TypeError and == is False;
# otherwise the five results, then the parent (the quotient's too, if another).
def P(B, v='x'):
    return PolynomialRing(B, v)
def frac(B, v='x'):
    return 1/(P(B, v).gen() + 2)
b = GF(25, 'b').gen()
third = QQ(1)/3
ops = [('+', lambda s, t: s + t), ('-', lambda s, t: s - t), ('*', lambda s, t: s * t), ('/', lambda s, t: s / t)]
def row(na, s, nb, t):
    out, parents = [], []
    for sym, f in ops:
        try:
            r = f(s, t)
            out.append(str(r))
            if str(parent(r)) not in parents:
                parents.append(str(parent(r)))
        except Exception as e:
            m = str(e)
            if m.replace(" (using NTL)", "") == "unsupported operand parent(s) for %s: '%s' and '%s'" % (sym, parent(s), parent(t)):
                m = "no common parent"
            out.append("%s(%s)" % (type(e).__name__, m))
    try:
        out.append(str(s == t))
    except Exception as e:
        out.append("%s(%s)" % (type(e).__name__, e))
    if out == ["TypeError(no common parent)"] * 4 + ["False"]:
        out = ["none"]
    print("%s ; %s: %s%s" % (na, nb, " | ".join(out), "".join(" [%s]" % p for p in parents)))
def both(A, B):
    for na, s in A:
        for nb, t in B:
            row(na, s, nb, t)
            row(nb, t, na, s)
fractions = [("Frac(ZZ[x])", frac(ZZ)), ("Frac(QQ[x])", frac(QQ)), ("Frac(GF(5)[x])", frac(GF(5))), ("Frac(GF(7)[x])(1)", P(GF(7)).fraction_field()(1)), ("Frac(GF(25)[x])", b*frac(GF(25, 'b')))]
residues = [("GF(2)(1)", GF(2)(1)), ("GF(5)(3)", GF(5)(3)), ("GF(7)(3)", GF(7)(3)), ("GF(25)(b)", b), ("GF(49)(c)", GF(49, 'c').gen()), ("Zmod(4)(3)", Zmod(4)(3)), ("Zmod(5)(3)", Zmod(5)(3)), ("Zmod(6)(1)", Zmod(6)(1)), ("Zmod(10)(3)", Zmod(10)(3)), ("Zmod(35)(8)", Zmod(35)(8))]
polynomials = [("ZZ[x]", 3*P(ZZ).gen() + 7), ("QQ[x]", P(QQ).gen()/2), ("GF(5)[x](1)", P(GF(5))(1)), ("GF(7)[x](1)", P(GF(7))(1)), ("GF(25)[x]", b*P(GF(25, 'b')).gen()), ("Zmod(6)[x]", P(Zmod(6)).gen()), ("Zmod(35)[x]", 8*P(Zmod(35)).gen() + 1),
               ("GF(5)[y]", P(GF(5), 'y').gen()), ("QQ[y](1)", P(QQ, 'y')(1)), ("RR[y](1)", P(RR, 'y')(1))]
print("# the issue's rows")
row("GF(5)[x](1)", P(GF(5))(1), "GF(7)(3)", GF(7)(3))
row("GF(7)(3)", GF(7)(3), "GF(5)[x](1)", P(GF(5))(1))
print("# fractions with exact numbers and residues")
both(fractions, [("ZZ(3)", ZZ(3)), ("QQ(1/3)", third)] + residues)
print("# fractions with polynomials")
both(fractions, polynomials)
print("# fractions with fractions")
for i in range(len(fractions)):
    both([fractions[i]], fractions[i + 1:] + [("Frac(QQ[y])", frac(QQ, 'y'))])
print("# characteristic p with inexact numbers")
both(fractions[2:], [("RR(3/2)", RR(3)/2), ("RDF(3/2)", RDF(3)/2), ("RealField(100)(3/2)", RealField(100)(3)/2), ("CC(I)", CC.gen()), ("CDF(I)", CDF.gen()), ("RR[x]", P(RR).gen())])
print("# ZZ and QQ with inexact numbers: ==, compared over the inexact field")
F, Z = P(QQ).fraction_field(), P(ZZ).fraction_field()
x = P(QQ).gen()
for na, s in [("1", F(1)), ("1/3", F(third)), ("Frac(ZZ[x])(1/3)", Z(1)/Z(3)), ("x/3", F(x/3)), ("1/(3*x+1)", 1/(3*x + 1)), ("(x+1/3)/(x+1/7)", (x + third)/(x + QQ(1)/7))]:
    for nb, t in [("RR(1)", RR(1)), ("RR(1/3)", RR(third)), ("RDF(1/3)", RDF(third)), ("CC(1/3)", CC(third)), ("CDF(1/3)", CDF(third)), ("RealField(100)(1/3)", RealField(100)(third)), ("RealField(24)(1/3)", RealField(24)(third)),
                  ("ComplexField(100)(1/3)", ComplexField(100)(third)), ("ComplexField(24)(1/3)", ComplexField(24)(third)), ("RR(0.3333)", RR(3333)/10000), ("NaN", RR('NaN')), ("RR[x](x/3)", P(RR)(x/3)), ("CC[x](1/3)", P(CC)(third)), ("RR[y](1/3)", P(RR, 'y')(third))]:
        print("%s == %s: %s %s" % (na, nb, s == t, t == s))
print("# residues with residues and with ZZ[x]: ==, and the residue rings' common ring")
both([("Zmod(10)(3)", Zmod(10)(3)), ("Zmod(12)(5)", Zmod(12)(5)), ("GF(5)(3)", GF(5)(3)), ("GF(25)(3)", GF(25, 'b')(3))], residues + [("Zmod(18)(13)", Zmod(18)(13))])
for nb, t in residues:
    for na, s in [("ZZ[x](1)", P(ZZ)(1)), ("ZZ[x](3)", P(ZZ)(3)), ("ZZ[x](8)", P(ZZ)(8)), ("QQ[x](3)", P(QQ)(3)), ("ZZ[x](x+3)", P(ZZ).gen() + 3)]:
        print("%s == %s: %s %s" % (na, nb, s == t, t == s))
print("# characteristic p with characteristic 0")
K = NumberField(x^2 - 2, 'w')
both([fractions[2]], [("K(1)", K(1)), ("K[x]", P(K).gen()), ("QQbar(1/3)", QQbar(third)), ("AA(1/3)", AA(third)), ("Zp(5)(3)", Zp(5, 5)(3)), ("Qp(5)(3)", Qp(5, 5)(3))])
row("Frac(K[x])", 1/P(K).gen(), "K[y](1)", P(K, 'y')(1))
row("QQ[u,v](1)", PolynomialRing(QQ, 'u,v')(1), "Frac(QQ[x])", fractions[1][1])
print("# fractions over number fields")
L = QuadraticField(2, 'r')
over = [("Frac(K[x])", K.gen()/(P(K).gen() + 2)), ("Frac(K[x])(1/(x+2))", P(K)(1)/(P(K).gen() + 2)), ("Frac(L[x])", L.gen()/(P(L).gen() + 2))]
both(over, fractions[:3] + [("Frac(QQ[y])", frac(QQ, 'y'))])
both(over[:1], over[2:] + [("RR(3/2)", RR(3)/2), ("RR[x]", P(RR).gen())])
print([[over[2][1] == t, t == over[2][1], L.gen()*over[2][1]*0 == t] for t in [RR(0), RR(1), CDF(1, 2), P(RR).gen()]])
print("# quotient rings")
quotients = [("QQ[x]/(x^2+1)", P(QQ).quotient(x^2 + 1, 't').gen()), ("GF(5)[x]/(x^2+2)", P(GF(5)).quotient(P(GF(5)).gen()^2 + 2, 't').gen())]
both(quotients, [("QQ[y](1)", P(QQ, 'y')(1)), ("GF(7)(3)", GF(7)(3)), ("GF(7)[x](x)", P(GF(7)).gen()), ("Zmod(6)(1)", Zmod(6)(1)), ("GF(5)(3)", GF(5)(3)), ("ZZ(3)", ZZ(3))])
row("GF(5)[x]/(x^2+2)", quotients[1][1], "QQ(1/3)", third)
row("QQ(1/3)", third, "GF(5)[x]/(x^2+2)", quotients[1][1])
# (Sage's * and / with a real number stop at an AttributeError inside Sage, Sagebrush's at + and -'s TypeError)
for f in [lambda: quotients[0][1] + RR(3)/2, lambda: RR(3)/2 - quotients[0][1], lambda: quotients[0][1] == RR(0)]:
    try:
        print(f())
    except TypeError as e:
        print("TypeError: %s" % e)
print("# strings are not coerced")
print([s == t for s in (F(x), quotients[0][1]) for t in ("x", "t")])
