print("# embedded number fields with AA and QQbar, zero and constant polynomials, inexact numbers, dictionary keys")
def row(n, f):
    try: r = f()
    except Exception as e: r = type(e).__name__
    print("%s: %s" % (n, r))
def said(r): return "%s [%s]" % (r, str(parent(r)).replace("Univariate Polynomial Ring", "PR"))
K2=QuadraticField(2,'w'); Km=QuadraticField(-1,'i'); K3=QuadraticField(-3,'s'); Z5=CyclotomicField(5); Nb=NumberField(polygen(QQ)^2-3,'b')
fields=[("K2",K2),("Km",Km),("K3",K3),("Z5",Z5),("Nb",Nb)]
for nK,K in fields:
    x=PolynomialRing(K,'x').gen(); f=1/x; g=K.gen()
    for nA,A in [("AA",AA),("QQbar",QQbar)]:
        y=PolynomialRing(A,'x').gen(); other=PolynomialRing(A,'y').gen()
        for nc,c in [("0",y-y),("1",y^0),("1/y",1/y),("y",y),("number 0",A(0)),("number 1",A(1)),("sqrt5",A(5).sqrt()),("other 0",other-other)]:
            if nK=="Nb" and nc.startswith("number"): continue
            row("1/x %s %s %s ==" % (nK,nA,nc), lambda: (f-f==c, c==f-f, f-f!=c, f/f==c, c==f/f, f==c, c==f))
            row("1/x %s %s %s +" % (nK,nA,nc), lambda: said(f+c)); nc.endswith("0") or row("1/x %s %s %s -" % (nK,nA,nc), lambda: said(c-f)); row("1/x %s %s %s *" % (nK,nA,nc), lambda: said(f*c))
        for nc,c in [("0",K(0)),("1/3",K(1/3)),("g",g),("g^2",g^2),("g^3+g",g^3+g),("-g",-g)]:
            row("%s(%s %s)" % (nA,nK,nc), lambda: said(A(c)))
            row("%s(%s %s) ==" % (nA,nK,nc), lambda: (A(c)==c, c==A(c), c!=A(c), c==A(5), c in [A(c)]))
            row("%s 1 + %s %s" % (nA,nK,nc), lambda: said(A(1)+c)); row("%s %s * %s 2" % (nK,nc,nA), lambda: said(c*A(2)))
for nK,K in fields:
    if nK=="Nb": continue
    x=PolynomialRing(K,'x').gen(); g=K.gen()
    for nE,E in [("CC",CC),("CDF",CDF)] + ([("RR",RR),("RDF",RDF)] if nK=="K2" else []):
        X=PolynomialRing(E,'x').gen()
        for nc,c in [("g",g),("g^2",g^2)]:
            if nK=="Z5": continue
            z=E(QQbar(c)) if nE in ("CC","CDF") else E(AA(c))
            row("%s %s %s" % (nK,nE,nc), lambda: ((c*x^2)/x==z*X, z*X==(c*x^2)/x, (c*x)/x==z, z==(c*x)/x, (c*x)/x==2*z+1, (c*x)/x!=z))
x=AA['x'].gen(); y=RR['x'].gen(); g=(x^2+10*x)/(10*x)
row("AA 0.1", lambda: (g==0.1*y+1, 0.1*y+1==g, g!=0.1*y+1, g==0.2*y+1, g==0.1*y))
for nE,E in [("RR",RR),("RDF",RDF),("CC",CC),("CDF",CDF)]:
    y=PolynomialRing(E,'x').gen()
    for q in (1/10,1/7,5/8): row("AA %s %s" % (nE,q), lambda: (AA(q)*x/x==E(q), E(q)==AA(q)*x/x, AA(q)*x^2/x==E(q)*y, AA(q)*x/x==E(q)+1))
R=QQ['x']; x=R.gen(); t=R.quotient(x^2+1,'t').gen(); u=R.quotient(x^4-1,'u').gen()
row("keys t u", lambda: (t==u, u in [t], u in {t}, {t:9}.get(u), len({t,u}), t+1 in {u+1}, t in {x}, t.parent()(1/2) in {1/2}))
s=ZZ['x'].quotient(ZZ['x'].gen()^2+1,'s').gen(); r=GF(5)['x'].quotient(GF(5)['x'].gen()^2+1,'r').gen()
row("keys s t r", lambda: (s==t, s in {t}, s==r, s in {r}, len({s,t})))
print("# fractions with polynomials over QQ[x] and GF(5)[x]")
def pair(n, f):
    try: r = f(); print("%s: %s [%s]" % (n, r, str(parent(r)).replace("Univariate Polynomial Ring", "PR")))
    except Exception as e: print("%s: %s" % (n, type(e).__name__))
x=QQ['x'].gen(); y=QQ['x']['y'].gen(); g=GF(5)['x'].gen(); h=GF(5)['x']['y'].gen()
for na,a,nb,b in [("1/x",1/x,"1/y",1/y),("1/x",1/x,"y",y),("1/y",1/y,"x",x),("1/y",1/y,"g",g),("1/g",1/g,"1/h",1/h),("1/g",1/g,"h",h),("1/y",1/y,"1/3",1/3),("1/x",1/x,"y/x",y/x)]:
    pair("%s + %s"%(na,nb), lambda: a+b); pair("%s + %s"%(nb,na), lambda: b+a); pair("%s * %s"%(na,nb), lambda: a*b); pair("%s == %s"%(na,nb), lambda: (a==b, b==a))
pair("1/x == 1/x over the tower", lambda: (1/x==(y/x)/y, (y/x)/y==1/x))
