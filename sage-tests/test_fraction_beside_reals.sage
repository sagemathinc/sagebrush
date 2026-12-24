# Fractions of polynomials over ZZ and QQ beside real and complex numbers: over the numbers' field, as Sage 10.10
y = QQ["y"].gen(); z = ZZ["y"].gen()
def s(n, g):
    try: v = g(); print(n, v, '|', str(parent(v))[-60:])
    except Exception as e: print(n, type(e).__name__)
for nm, f in (('1/y', 1/y), ('ZZ 1/y', 1/z), ('1/(3y+1)', 1/(3*y+1))):
    for c in (RR(3), RR(1.5), RDF(3), CC(3), float(3), RealField(100)(3), RR(0)):
        t = '%s %s %s: ' % (nm, c, str(parent(c))[:20])
        for o, g in (('*', lambda: f*c), ('r*', lambda: c*f), ('/', lambda: f/c), ('r/', lambda: c/f), ('+', lambda: f+c), ('-', lambda: f-c), ('r-', lambda: c-f), ('==', lambda: f*3 == c)): s(t+o, g)
y = QQ["y"].gen(); a = 1/y + RR(1.5); r = RR["y"].gen(); K = QuadraticField(2, 'a')
bs = dict(rx=RR["x"].gen(), qx=QQ["x"].gen(), zy=ZZ["y"].gen(), qy=y, ry=r, rdfy=RDF["y"].gen(), f5=GF(5)(2), f5y=GF(5)["y"].gen(), f9=GF(9,'b').gen(), n3=3, h=1/2, iy=1/y, ix=1/QQ["x"].gen(), irx=1/RR["x"].gen(), rr=RR(2), rdf=RDF(2), r100=RealField(100)(2), aa=AA(2), pf=1.5r, cst=QQ["x"](3), ky=K["y"].gen(), t=True)
for n in sorted(bs):
    b = bs[n]
    for o, g in (('+', lambda: a+b), ('r+', lambda: b+a), ('*', lambda: a*b), ('r-', lambda: b-a), ('/', lambda: a/b), ('r/', lambda: b/a), ('==', lambda: a == b)): s(n + ' ' + o, g)
# (polynomials over AA, whose order is infinite: the refusal of a mixed pair asked for it as an integer)
import operator as op
p, y, q = AA['x'].gen() + 1, AA['y'].gen(), QQbar['x'].gen() + QQbar(2).sqrt()
for F in (RR, RealField(100)):
    r = F['x'].gen()
    for n, a in (("AA", p), ("AA constant", AA['x'](2)), ("another variable", y)) + ((("QQbar", q),) if F is not RR else ()):
        for m, b in (("1/(r + 2)", 1/(r + 2)), ("(r + 1)/(r^2 + 3)", (r + 1)/(r^2 + 3))):
            for k, o in (("+", op.add), ("-", op.sub), ("*", op.mul), ("/", op.truediv), ("==", op.eq)):
                for u, v in ((a, b), (b, a)):
                    try: print(n, m, k, o(u, v))
                    except TypeError: print(n, m, k, "TypeError")
print(p == RR['x'].gen(), RR['x'].gen() + 1 == p, p == CC['x'].gen(), CC['x'].gen() + 1 == p, p*RR['x'].gen(), RDF['x'].gen() - p, parent(q + RR['x'].gen()), parent(RDF['x'].gen()*q))
# (a quotient of the polynomials themselves)
for F in (RR, RealField(100)):
    r = F['x'].gen()
    for n, a in (("AA", p), ("AA constant", AA['x'](2)), ("another variable", y)):
        for u, v in ((a, r + 2), (r + 2, a)):
            try: print(F, n, u/v)
            except TypeError: print(F, n, "TypeError")
