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
print("# fractions over QQbar with inexact numbers: ==")
A = P(QQbar).fraction_field()
for na, s in [("3", A(3)), ("sqrt(2)", A(QQbar(2).sqrt())), ("0", A(0)), ("(x+1)/(x+3)", (A.gen() + 1)/(A.gen() + 3)), ("(2*x+2)/(x+1)", (2*A.gen() + 2)/(A.gen() + 1))]:
    for nb, t in [("RR(3)", RR(3)), ("RR(2)", RR(2)), ("RR(0)", RR(0)), ("NaN", RR('NaN')), ("RDF(3)", RDF(3)), ("float(3)", float(3)), ("CC(3)", CC(3)), ("CDF(3)", CDF(3)), ("CC(I)", CC.gen())]:
        print("%s == %s: %s %s %s" % (na, nb, s == t, t == s, s != t))
print("# Python's Fraction, its denominator 0 in the field")
import fractions as pyfractions
half = pyfractions.Fraction(int(1), int(2))
for f in [lambda: P(GF(2)).fraction_field()(1) + half, lambda: half * P(GF(2)).fraction_field()(1), lambda: P(GF(2)).fraction_field()(1) == half, lambda: half == P(GF(2)).fraction_field()(1)]:
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)
print("# quotient rings with wider fields: ==")
Rw = NumberField(x^2 - 2, 'w')
for nq, B in [("ZZ", ZZ), ("QQ", QQ), ("GF(5)", GF(5))]:
    S = P(B).quotient(P(B).gen()^2 + 2, 't')
    for na, s in [("3", S(3)), ("t", S.gen()), ("0", S(0))]:
        for nb, t in [("float(3)", float(3)), ("complex(3)", complex(3)), ("float(0)", float(0)), ("complex(0)", complex(0)), ("RR(3)", RR(3)), ("RR(0)", RR(0)), ("RealField(100)(3)", RealField(100)(3)), ("RDF(3)", RDF(3)), ("CC(3)", CC(3)), ("CDF(3)", CDF(3)), ("ComplexField(100)(3)", ComplexField(100)(3)),
                      ("NaN", RDF(RR('NaN'))), ("QQbar(3)", QQbar(3)), ("AA(3)", AA(3)), ("QQbar[x](3)", P(QQbar)(3)), ("QQbar[x](x)", P(QQbar).gen()), ("AA[x](3)", P(AA)(3)), ("QQbar[y](3)", P(QQbar, 'y')(3)), ("RR[x](3)", P(RR)(3)), ("RDF[x](3)", P(RDF)(3)), ("CC[x](x)", P(CC).gen()), ("K[x](3)", P(Rw)(3))]:
            print("%s[x]/(x^2+2) %s == %s: %s %s %s" % (nq, na, nb, s == t, t == s, s != t))
print("# fractions and quotient rings with algebraic numbers and number fields")
r2 = QQbar(2).sqrt()
for nb, B in [("ZZ", ZZ), ("QQ", QQ)]:
    F = P(B).fraction_field()
    S = P(B).quotient(P(B).gen()^2 + 2, 't')
    for na, s in [("F(0)", F(0)), ("F(3)", F(3)), ("x", F.gen()), ("1/x", 1/F.gen()), ("S(3)", S(3)), ("t", S.gen())]:
        for nt, t in [("QQbar(0)", QQbar(0)), ("QQbar(3)", QQbar(3)), ("QQbar(sqrt(2))", r2), ("AA(3)", AA(3)), ("QQbar[x](x)", P(QQbar).gen()), ("sqrt(2)*x", r2*P(QQbar).gen()), ("QQbar[x](x^3)", P(QQbar).gen()^3), ("AA[x](x)", P(AA).gen())] + ([("w", Rw.gen()), ("K(3)", Rw(3)), ("K[x](x)", P(Rw).gen()), ("w*x", Rw.gen()*P(Rw).gen())] if "S" not in na and na != "t" else []):
            print("%s: %s, %s ==: %s %s %s" % (nb, na, nt, s == t, t == s, s != t))
            # (not here: w in arithmetic, which Sage refuses, and quotients Sagebrush prints in another form)
            for op, f in [("+", lambda: s + t), ("-", lambda: s - t), ("r*", lambda: t * s), ("*", lambda: s * t), ("/", lambda: s / t)][:0 if nt == "w" else 4 if "K" in nt or "sqrt" in nt else 5]:
                try:
                    r = f()
                    print("   ", op, r, *([] if "K" in nt else [r.parent()]))
                except (TypeError, ZeroDivisionError, ArithmeticError) as e:
                    print("   ", op, type(e).__name__)
for nb, B in [("GF(5)", GF(5)), ("Zmod(6)", Zmod(6)), ("ZZ", ZZ)]:
    for na, s in ([("frac", P(B).fraction_field())] if nb != "Zmod(6)" else []) + [("quo", P(B).quotient(P(B).gen()^2 + 2, 't'))]:
        print(nb, na, [(s(c) == z, z == s(c), s(c) != z) for c in (0, 5) for z in (0.0r, -0.0r, 0jr, 5.0r)])
print("# a quotient ring and an operand over another base: the quotient ring over the base where they meet")
def answer(f):
    try:
        r = f()
        return "%s in %s" % (r, r.parent())
    except (TypeError, ValueError) as e:
        return type(e).__name__
    except ArithmeticError:
        return "ArithmeticError"  # (its subclass ZeroDivisionError here)
operands = [("QQ 1/2", 1/2), ("QQ 3", QQ(3)), ("QQ[x]", P(QQ)([1/3, 1, 2, 1]))]
for nb, B in [("GF(5)", GF(5)), ("GF(25)", GF(25, 'b')), ("GF(7)", GF(7)), ("Zmod(5)", Zmod(5)), ("Zmod(6)", Zmod(6)), ("Zmod(10)", Zmod(10)), ("Zmod(25)", Zmod(25)), ("Zmod(42)", Zmod(42))]:
    operands += [(nb + " 3", B(3)), (nb + "[x] 3", P(B)(3)), (nb + "[x]", P(B)([3, 1, 0, 1]))]
operands.append(("GF(25) b", GF(25, 'b').gen()))
operands.append(("Zmod(1)", Zmod(1)(0)))
for nq, B in [("ZZ", ZZ), ("QQ", QQ), ("GF(5)", GF(5)), ("GF(25)", GF(25, 'b')), ("Zmod(5)", Zmod(5)), ("Zmod(6)", Zmod(6)), ("Zmod(10)", Zmod(10)), ("Zmod(30)", Zmod(30))]:
    S = P(B).quotient(P(B).gen()^2 + 2, 't')
    for na, s in [("3", S(3)), ("t+1", S.gen() + 1)]:
        for nt, t in operands:
            print("%s[x]/(x^2+2) %s, %s: ==" % (nq, na, nt), s == t, t == s, "+", answer(lambda: s + t), "r-", answer(lambda: t - s), "*", answer(lambda: s * t), "/", answer(lambda: s / t), "r/", answer(lambda: t / s))
for nb, B in [("K", Rw), ("RDF", RDF), ("CC", CC), ("CDF", CDF), ("QQbar", QQbar), ("Qp(5)", Qp(5))]:
    S = P(QQ).quotient(P(QQ).gen()^2 + 2, 't')
    y = P(B).gen()
    print(nb, [(s == p, p == s, p != s) for s in (S.gen(), -2*S.gen(), S(-2), S(4)) for p in (y, y^2, y^3, y^4)])
print("# times a vector: entry by entry (the parents, which Sagebrush has over the Symbolic Ring, are not shown)")
def entries(f):
    try:
        return list(f())
    except TypeError:
        return "TypeError"
    except ArithmeticError:
        return "ArithmeticError"  # (its subclass ZeroDivisionError here)
for nb, B in [("ZZ", ZZ), ("QQ", QQ), ("GF(5)", GF(5)), ("GF(25)", GF(25, 'b')), ("Zmod(6)", Zmod(6))]:
    y = P(B).gen()
    for no, o in [("y", y), ("t", P(B).quotient(y^2 + 2, 't').gen())] + ([] if nb == "Zmod(6)" else [("1/y", 1/y), ("(y+1)/(y+3)", (y + 1)/(y + 3))]):
        for nv, v in [("ZZ", vector(ZZ, [1, 7])), ("QQ", vector(QQ, [1, 2])), ("GF(5)", vector(GF(5), [1, 7])), ("GF(25)", vector(GF(25, 'b'), [1, 7])), ("GF(7)", vector(GF(7), [1, 2])), ("Zmod(6)", vector(Zmod(6), [1, 7]))]:
            if nb == "ZZ" and no == "y" and nv not in ("ZZ", "QQ") or nv == "QQ" and no in ("y", "t") and nb != "QQ":
                continue  # (Sagebrush refuses a polynomial over ZZ times a residue, and one over GF(q) times a rational number)
            print("%s[y] %s, vector over %s:" % (nb, no, nv), entries(lambda: o * v), entries(lambda: v * o), entries(lambda: v / o), entries(lambda: o + v), entries(lambda: v - o), o == v)
print("# units of a quotient of ZZ[x]")
S = ZZ['x'].quotient(ZZ['x'].gen()^2 - 2, 's')
s = S.gen()
print([entries(lambda: [a / b]) for a in (S(1), S(3), s, 1, ZZ['x'].gen()) for b in (S(1), S(-1), S(3), s, 1 + s, 3 - 2*s, 2 + s, S(0))])
print([entries(lambda: [~b, b^-2]) for b in (S(-1), S(3), 1 + s, 3 - 2*s)], entries(lambda: [S(6) / 3]), entries(lambda: [S(3) / 3]), entries(lambda: [(1 + s) / -1]))
