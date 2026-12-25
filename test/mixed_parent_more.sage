# Mixed-parent arithmetic and ==, more families: residues with polynomials over ZZ and QQ, vectors with none or rational
# entries, two quotient rings, fractions in quotient rings and over AA and QQbar, and == with inexact numbers
# (lib/_sage_frac.py _quotient_pair, _fraction_pair and _equals_inexact; lib/_sage_poly.py _over_residues;
# lib/_sage_ffmat.py _vector_times_polynomial; test/mixed-parent.test.ts; issue 17430).  mixed_parent_more.out is this
# file's output in Sage 10.10.
def P(B, v='x'):
    return PolynomialRing(B, v)
def entries(f):
    try:
        return list(f())
    except TypeError:
        return "TypeError"
    except ArithmeticError:
        return "ArithmeticError"  # (its subclass ZeroDivisionError here)
print("# residues with polynomials over ZZ and QQ")
R25 = GF(25, 'b'); xz = P(ZZ).gen(); xq = P(QQ).gen()
def value(f):
    try:
        r = f()
        return "%s in %s" % (r, str(parent(r)).replace(" (using NTL)", "").replace("Univariate Quotient Polynomial Ring in", "Quo").replace("Univariate Polynomial Ring in", "Pol"))
    except (TypeError, ZeroDivisionError) as e:
        return type(e).__name__
for nf, a in [("GF(5)(3)", GF(5)(3)), ("GF(5)(0)", GF(5)(0)), ("GF(25)(b)", R25.gen()), ("GF(2)(1)", GF(2)(1)), ("Zmod(5)(2)", Zmod(5)(2)), ("Zmod(6)(5)", Zmod(6)(5)), ("Zmod(6)(3)", Zmod(6)(3)), ("Zmod(1)(0)", Zmod(1)(0))]:
    for np, p in [("x", xz), ("3*x^3-10*x+7", 3*xz^3 - 10*xz + 7), ("ZZ[x](0)", 0*xz), ("QQ[x](x)", xq), ("x/3", xq/3), ("x/5+1", xq/5 + 1), ("QQ[x](0)", 0*xq)]:
        print("%s, %s:" % (np, nf), "; ".join(value(f) for f in [lambda: p + a, lambda: a + p, lambda: p - a, lambda: a - p, lambda: p * a, lambda: a * p, lambda: p / a, lambda: a / p, lambda: p == a]))
print("# no floor division in GF(25)")
print([value(f) for f in [lambda: R25(3) // Zmod(10)(3), lambda: R25(3) // R25(3), lambda: R25(3) // 3, lambda: GF(5)(3) // R25(3), lambda: 3 // R25(3), lambda: Zmod(10)(3) // GF(5)(2)]])
print("# vectors: the parents decide with no entries too")
for no, o in [("GF(5) y", P(GF(5)).gen()), ("GF(5) 1/y", 1/P(GF(5)).gen()), ("GF(5) t", P(GF(5)).quotient(P(GF(5)).gen()^2 + 1, 't').gen()), ("GF(25) y", P(R25).gen()), ("Zmod(6) y", P(Zmod(6)).gen()), ("ZZ y", xz), ("ZZ t", P(ZZ).quotient(xz^2 + 1, 't').gen()), ("ZZ y+1/y+3", (xz + 1)/(xz + 3)), ("QQ y", xq), ("QQ 1/y", 1/xq), ("QQ t", P(QQ).quotient(xq^2 + 1, 't').gen())]:
    for nv, v in [(nb, vector(B, c)) for nb, B in [("ZZ", ZZ), ("QQ", QQ), ("GF(5)", GF(5)), ("GF(7)", GF(7)), ("GF(25)", R25), ("Zmod(6)", Zmod(6))] for c in ([], [1, 0, 7])] + [("QQ/2", vector(QQ, [1/2, 3])), ("QQ/5", vector(QQ, [1/5, 3]))][:-1 if "GF(5)" in no else None]:
        # (1/5 over GF(5): Sage 10.10 ends in a segmentation fault, Sagebrush in a ZeroDivisionError)
        print("%s, %s^%s:" % (no, nv, len(v)), entries(lambda: o * v), entries(lambda: v * o), entries(lambda: v / o), entries(lambda: v + o))
print("# quotient rings with quotient rings and with fractions")
def quo(B, f, name='t'):
    return P(B).quotient(f(P(B).gen()), name).gen()
two = [("x^2+1", lambda x: x^2 + 1), ("x^4-1", lambda x: x^4 - 1), ("x^2+2", lambda x: x^2 + 2), ("x+3", lambda x: x + 3)]
for nb, B in [("ZZ", ZZ), ("QQ", QQ), ("GF(5)", GF(5)), ("GF(25)", R25), ("Zmod(10)", Zmod(10)), ("QQbar", QQbar)]:
    for nf, f in two:
        for ng, g in two:
            s, t = quo(B, f), quo(B, g, 'u') + 1
            print("%s[x]/(%s), (%s):" % (nb, nf, ng), "; ".join(value(h) for h in [lambda: s + t, lambda: s - t, lambda: s * t, lambda: s == t, lambda: s == t - 1]))
# (over two bases Sage 10.10 takes the first modulus that divides, whatever the bases: only the values it has right)
for (nb, B), (nc, C) in [(("QQ", QQ), ("ZZ", ZZ)), (("GF(5)", GF(5)), ("ZZ", ZZ)), (("GF(25)", R25), ("GF(5)", GF(5))), (("GF(5)", GF(5)), ("Zmod(10)", Zmod(10))), (("GF(7)", GF(7)), ("GF(5)", GF(5))), (("QQ", QQ), ("GF(5)", GF(5)))]:
    s, t = quo(B, two[0][1]), quo(C, two[0][1])
    print("%s, %s:" % (nb, nc), "; ".join(value(h) for h in [lambda: s + t, lambda: s - (t + 1), lambda: s * t, lambda: s == t, lambda: t == s, lambda: s == t + 1]))
t = quo(ZZ, two[0][1]); print(t + QQ(0) == t, (t + QQ(1)) - t, t == t + QQ(1))
for nb, B in [("ZZ", ZZ), ("QQ", QQ), ("GF(5)", GF(5))]:
    s = quo(B, two[0][1])
    for nf, f in [("x", P(QQ).fraction_field().gen()), ("1", P(QQ).fraction_field()(1)), ("ZZ x", P(ZZ).fraction_field().gen()), ("GF(5) x", P(GF(5)).fraction_field().gen())]:
        print("%s[x]/(x^2+1), Frac %s:" % (nb, nf), "; ".join(value(h) for h in [lambda: s + f, lambda: f - s, lambda: s * f, lambda: f / s, lambda: s == f, lambda: f == s]))
print("# fractions over AA and QQbar")
def one(B):
    return P(B).gen()/P(B).gen()
for nb, B in [("AA", AA), ("QQbar", QQbar)]:
    for nc, c in [("Frac AA", one(AA)), ("Frac QQbar", one(QQbar)), ("AA x", P(AA).gen()), ("QQbar x", P(QQbar).gen()), ("AA(1)", AA(1)), ("QQbar(1)", QQbar(1)), ("QQbar(I)", QQbar(-1).sqrt()), ("Frac QQ", one(QQ)), ("QQ x", xq), ("Frac ZZ", 1/xz), ("Frac GF(5)", one(GF(5))), ("GF(5) 1", P(GF(5))(1)), ("GF(5)(1)", GF(5)(1)), ("Frac GF(25)", one(R25))]:
        s = one(B)
        print("Frac %s, %s:" % (nb, nc), "; ".join(value(h) for h in [lambda: s + c, lambda: c + s, lambda: s - c, lambda: s * c, lambda: c / s, lambda: s == c, lambda: c == s]))
print("# fractions and quotient rings with inexact numbers: ==, converted first")
def told(name, f):
    print("%s: %s" % (name, f()))
K=QuadraticField(2,'w'); Ki=QuadraticField(-1,'i'); C5=CyclotomicField(5); N=NumberField(QQ['x'].gen()^2-2,'z')
nums=[("RR",RR),("CC",CC),("RDF",RDF),("CDF",CDF),("R100",RealField(100)),("C24",ComplexField(24))]
for nB,B in [("K",K),("Ki",Ki),("C5",C5),("N",N),("AA",AA),("QQbar",QQbar)]:
    x=PolynomialRing(B,'x').gen()
    for nE,E in nums:
        X=PolynomialRing(E,'x').gen()
        for nq,q in [("1/3",1/3),("0",0),("-2",-2),("5/7",5/7)]:
            if nB in ("AA","QQbar") and nq in ("1/3","5/7"): continue
            f=(B(q)*x^2)/x; c=(B(q)*x)/x; g=(x^2+B(q))/x; h=(x^2+B(q)*x)/x
            told("%s %s %s"%(nB,nE,nq), lambda: (f==E(q)*X, E(q)*X==f, f==X, c==E(q), E(q)==c, c==E(1), g==X, h==X+E(q), h==X, X+E(q)==h, f==E(q)*PolynomialRing(E,'y').gen(), c!=E(q)))
    x0=x/x
    told("%s py"%nB, lambda: (x0==1.0r, 1.0r==x0, x0==complex(1), complex(1)==x0, x0==complex(1,1), x0==float('nan'), x0==float('inf'), 0*x0==0.0r, x0==RR('NaN')))
# quotient rings against inexact numbers
for nB,B in [("QQ",QQ),("ZZ",ZZ)]:
    R=PolynomialRing(B,'x'); x=R.gen()
    for nf,f in [("x2+1",x^2+1),("x3-2",x^3-2)]+([("x2+1/3",x^2+1/3),("x2-2/7x+5/3",x^2-2/7*x+5/3)] if nB=="QQ" else []):
        t=R.quotient(f,'t').gen()
        for nE,E in nums:
            X=PolynomialRing(E,'x').gen()
            for nq,q in ([("1/3",1/3),("5/7",5/7),("2",2)] if nB=="QQ" else [("2",2),("0",0)]):
                s=t.parent()(q)
                told("q %s %s %s %s"%(nB,nf,nE,nq), lambda: (s==E(q), E(q)==s, s*t==E(q)*X, s==X, t==X, X==t, t^2==X^2, t^3+s==X^3+E(q), X^3+E(q)==t^3+s, s!=E(q), s==E(q+1)))
        told("q py %s %s"%(nB,nf), lambda: (t.parent()(1)==1.0r, 1.0r==t.parent()(1), t.parent()(1)==complex(1), t==1.0r, t.parent()(1)==float('nan'), t.parent()(0)==0.0r))
    if nB=="QQ": told("q py third", lambda: [(R.quotient(x^2+1,'t')(q)==float(q), complex(q)==R.quotient(x^2+1,'t')(q)) for q in (1/3,1/7,2/5)])
print("# fractions over a number field and over its relative extension")
def shown(name, f):
    try:
        r = f(); print("%s: %s [%s]" % (name, r, "FL" if parent(r) is FL else "FK" if parent(r) is FK else parent(r) is bool))
    except Exception as e: print("%s: %s" % (name, type(e).__name__))
K.<w>=QuadraticField(2); y=polygen(K,'y'); L.<v>=K.extension(y^2-3)
xK=PolynomialRing(K,'x').gen(); xL=PolynomialRing(L,'x').gen(); FK=parent(1/xK); FL=parent(1/xL)
for na,a in [("L", (xL+1)/(xL+2)), ("vL", (v*xL+1)/(xL+2)), ("K", (xK+1)/(xK+2)), ("wK", (w*xK+1)/(xK+2))]:
    for nc,c in [("w", w), ("K x", xK), ("w x", w*xK), ("1/x", 1/xK), ("w/x", w/xK), ("v", v), ("L x", xL), ("v x", v*xL), ("v/x", v/xL)]:
        for o,g in [("+", lambda a,b: a+b), ("-", lambda a,b: a-b), ("*", lambda a,b: a*b), ("==", lambda a,b: a==b)]:
            if nc == "v" and na in ("K", "wK") and o != "==": continue  # (computed here, a TypeError in Sage: design/sage-deviations.md)
            shown("%s %s %s"%(na,o,nc), lambda: g(a,c)); shown("%s %s %s"%(nc,o,na), lambda: g(c,a))
