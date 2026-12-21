# Symbolic conversions, parent identity and division. Sage 10.10.
w = var('w')
A = ZZ['w']
B = QQ['w']
h = A((w-2)^2)*A(w+3)
print(h, h.parent(), factor(h))
print(h+2/h, parent(h+2/h))
print(B(w^2/3-7/5), B(h), ZZ['v'](B(h)))
K = QQ[sqrt(3)]
print(K['w'](w^2-3).factor())
try:
    print(A(w/3))
except TypeError as exc:
    print(type(exc).__name__, str(exc))
S = PolynomialRing(ZZ, 'w', sparse=True)
T = PolynomialRing(ZZ, 'w', implementation='NTL')
print(S, T, S == A, A == T, S.gen() == A.gen(), S.change_ring(QQ))
print(I.parent(), (3.5*I+4.).parent(), CC(i).imag())
D = QuadraticField(-1, 'j')
print(D.gen().parent(), (2.5*D.gen()+3.).parent())
r = Zmod(21)(-4)
print(ZZ(r), type(ZZ(r)), r.lift() == ZZ(r), ZZ(r)/2, ZZ(r).parent())
u = polygen(Zmod(15), 'u')
print((u^3-2*u)//u)
try:
    print((u^3-2*u)/u)
except TypeError as exc:
    print(type(exc).__name__, str(exc))
R = QQ['a,b,c,d']
a,b,c,d = R.gens()
print(3*b^2*c^2-a^2*c*d+b^3*d+a*b*c^2+2*a^3*d-c)
try:
    print((a+b).subs(matrix([[3,1],[7,2]])))
except TypeError as exc:
    print(type(exc).__name__, str(exc))
for F in [QQ,GF(7),ZZ]:
    a,b,c = PolynomialRing(F,'a,b,c',order='lex').gens()
    f = a^3+b^2*c+c^2
    for g in [a-b,a*b+c]:
        print(f//g, f%g, (f//g)*g+f%g == f)
z = CC(5/7,-2/9)
print(z.real() == 5/7, -2/9 == z.imag(), z.real() < 5/7)
print(A((w^2-4)/(w+2)), B(GF(7)['v']([6,3])), A(K['v']([1,5])))
print(B(RealField(30)['v']([1/7,3])))
print(S.is_sparse(), (S.gen()+A.gen()).parent(), (S.gen()*S.gen()).parent())
try:
    print(B(var('unused')^2))
except TypeError as exc:
    print(type(exc).__name__, str(exc))
print(z.n(12), z.n().parent())
a,b = ZZ['a,b'].gens()
for f,g in [(4*a,3*a+2*b), (b^3,3*a+2*b), (-5*a,3*a), (2*a^2,2*a+3*b)]:
    print(f//g, f%g, f.quo_rem(g))
# Coercion back to the Gaussian field and explicit conversion to SR.
print(I.parent()(I), I == I.parent().gen(), I in I.parent(), SR(I).parent() == SR)
d, n, s = A.gen(), T.gen(), S.gen()
print([((f+g).parent() == A, (g+f).parent() == A, (f*g).parent() == A, (f.gcd(g)).parent() == A,
       (f//g).parent() == A, (f%g).parent() == A, (f/g).parent() == A.fraction_field())
      for f,g in [(n,d),(d,n)]])
print((s/d).parent() == A.fraction_field(), (d/s).parent() == A.fraction_field(),
      (s+n).parent() == T, (n*s).parent() == T, (s/n).parent() == T.fraction_field())
print([P((w^2-1)/(w-1)-w) for P in (A,B)], B((w^2-1)/(2*w-2)-w/2))
E = GF(4,'a')
print(A(E['w']([1,1])))
for P,c in [(B,E(1)), (A,E.gen())]:
    try:
        print(P(E['w']([c,1])))
    except TypeError as exc:
        print(type(exc).__name__, str(exc))
print(QQ[sqrt(2)]['w'](w+sqrt(2)), I.parent()['w'](w+I))
print(QQ[sqrt(2)]['w']((2+sqrt(2))*w+3*sqrt(2)))
for F in [RR,CC,RDF,CDF,GF(7),K,Qp(5)]:
    P = PolynomialRing(F,'w',sparse=True)
    print(P == F['w'], P.is_sparse(), (P.gen()^2+1).parent() == P)
U = PolynomialRing(GF(7),'w',implementation='NTL')
print(U, U == GF(7)['w'], U.gen() == GF(7)['w'].gen())
try:
    print(PolynomialRing(RR,'w',implementation='NTL'))
except ValueError as exc:
    print(type(exc).__name__, str(exc))
print([CC(1,2).n(prec=20,digits=k).prec() for k in [4,20]])
a,b = QQ['a,b'].gens()
print((a+b).subs(matrix([[0]])))
for F in [Zmod(6),GF(7)]:
    t = polygen(F,'t')
    try:
        print(t/t.parent()(0))
    except Exception as exc:
        print(type(exc).__name__, str(exc))
print((B.gen()^2+1).subs(matrix([[0]])), (t^2+1).subs(matrix([[2]])))
print(RealField(16)(1/3) == 1/3, 1/3 == RealField(16)(1/3))
# Sparse floor division treats a divisor outside the parent as a scalar.
print(s.quo_rem(d), (3*s+1)//A(2))
for F in [ZZ,QQ,GF(7),K]:
    p = PolynomialRing(F,'w',sparse=True).gen()
    try:
        print(p//F['w'].gen())
    except TypeError as exc:
        print(type(exc).__name__, str(exc))
try:
    print((3*s+1)//S(2))
except ArithmeticError as exc:
    print(type(exc).__name__, str(exc))
q = PolynomialRing(QQ,'w',sparse=True).gen()
for f,g in [(q,n),(n,q)]:
    try:
        print(f+g)
    except TypeError as exc:
        print(type(exc).__name__)
# Positional zero is empty. A keyword or a generator key evaluates at zero.
for F in [GF(7), GF(9,'b'), Zmod(12), ZZ, QQ, K, RR, CC, RDF, CDF, Qp(5,6)]:
    x = polygen(F,'x')
    f = x^2+1
    M = zero_matrix(F,2)
    try:
        empty = f.subs(M) == f
    except TypeError as exc:
        empty = type(exc).__name__
    print(f.subs(x=M).list(), empty, f.subs({x:M}) == identity_matrix(F,2))
    H = matrix(ZZ,[[1,2],[0,1]])
    print(f.subs(x=H).list(), f.subs(x=H).base_ring() == F)
t = polygen(GF(7),'t')
print((t^2+1).subs(t=zero_matrix(GF(7),2)))
for v in [matrix(QQ,[[1/2]]), zero_matrix(QQ,2), matrix(GF(5),[[1]]),
          vector(GF(7),[2,3]), matrix(ZZ,1,2,[1,2]), QQ['y'].gen(), [1,2]]:
    try:
        print((t^2+1).subs(t=v))
    except TypeError as exc:
        print(type(exc).__name__)
print((t^2+1).subs(t=ZZ['y'].gen()).parent(), (t^2+1).subs(t=ZZ['y,z'].gen()))
v = vector(ZZ,[2,3])
print((A.gen()^2).subs(w=v), (A.gen()^3).subs(w=v))
print((K['t'].gen()+K.gen()).subs(t=var('u')))
# Dense, sparse and NTL parents in both orders, including exact divisibility.
def mixed(a,b):
    f,g = a^2-1,b-1
    P = b.parent() if a.parent().is_sparse() else a.parent()
    Q = a.parent() if b.parent().is_sparse() else b.parent()
    print(f.gcd(g), f.lcm(g), [v.parent() == P for v in
          (f.gcd(g), f.lcm(g), f+g, f-g, f*g, f%g, f.xgcd(g)[0], f.gcd(0*b), (0*a).lcm(g))],
          (f/g).parent().ring() == Q)
for F in [GF(7), K]:
    d = F['t'].gen()
    s = PolynomialRing(F,'t',sparse=True).gen()
    mixed(d,s)
    mixed(s,d)
n = PolynomialRing(GF(7),'t',implementation='NTL').gen()
for p in [t,PolynomialRing(GF(7),'t',sparse=True).gen()]:
    mixed(n,p)
    mixed(p,n)
w = var('w')
for P in [ZZ['w'],QQ['w']]:
    print(P((w^4-1)/(w^2+1)-w^2), P((w^6-4)/(w^3+2)-w^3))
    try:
        print(P((w^4+1)/(w^2+1)-w^2))
    except TypeError as exc:
        print(type(exc).__name__)
print([F['w']((w^4-1)/(w^2+1)-w^2) for F in [GF(7),GF(9,'b'),K]])
print(QQ[1+sqrt(2)]['w'](w+sqrt(2)), QQ[sqrt(-2)]['w'](w+2*sqrt(-2)))
print(I in QuadraticField(-1,'j'), I in QuadraticField(3,'j'))
for F in [CC,RealField(80),ComplexField(80),RDF,CDF]:
    u = PolynomialRing(F,'u',sparse=True).gen()
    print(u^2, u^3-u+1)
# ZZ checks the rational multiplier of each summand before their sum cancels.
for k in (1,2):
    try:
        print(ZZ['w']((2*w^3+2*w+k)/(2*w^2+2)-k/(2*w^2+2)))
    except TypeError as exc:
        print(type(exc).__name__)
# A rational-function argument determines the variable and sparsity.
# Changing the coefficient field must preserve both, without an exact gcd.
x = QQ['x'].gen()
for F in [RR, CC, RDF, CDF, RealField(100), ComplexField(100)]:
    f = (x+1).change_ring(F)
    r = f.subs(x=1/x)
    print(r, r.parent(), r(2))
    print((f^2).subs(x=x/(x+1)), f.parent()(0).subs(x=1/x))
p = PolynomialRing(QQ, 'p', sparse=True).gen()
u = PolynomialRing(CC, 'u', sparse=True).gen()
print((u+1).subs(u=1/p), (u+1).subs(u=1/p).parent())
y = ZZ['y'].gen()
print((u+1).subs(u=1/(2*y)))
for v in [1/y, y/(y+1)]:
    r = (x^2+x+1).subs(x=v)
    print(r, r.parent())
a = Qp(5,6)['t'].gen()
print((a+1).subs(a.parent()(0)), (a+1).subs(a-a), (a+1).subs(t=a.parent()(0)))
print((a+1).subs(t=1/x))
b = Zp(5,6)['t'].gen()
print((b+1).subs(t=1/y))
# Zero arguments use the gcd convention of the common polynomial ring.
d = GF(7)['t'].gen()
s = PolynomialRing(GF(7), 't', sparse=True).gen()
n = PolynomialRing(GF(7), 't', implementation='NTL').gen()
for f,g in [(2*d+1,0*s), (0*s,2*d+1), (2*s+1,0*d), (0*d,0*s), (2*s+1,0*s), (2*n+1,0*s)]:
    print(f.gcd(g), f.xgcd(g), f.gcd(g).parent() == d.parent())
K = QQ[sqrt(2)]
J = QQ[1+sqrt(2)]
c = K['t'].gen()
h = J['t'].gen()
# Sage 10.10 raises TypeError at 1/y. Sagebrush deliberately promotes
# the argument to K(y) automatically (also checked without a fallback
# in the subs doctest). Use the explicit promotion for the oracle.
try:
    r = (c+K.gen()).subs(t=1/y)
except TypeError:
    r = (c+K.gen()).subs(t=1/K['y'].gen())
print(r, r.parent())
print((h+J.gen()).subs(t=matrix(K,[[K.gen()]])))
print((c+K.gen()).subs(t=matrix(J,[[J.gen()]])))
# The argument polynomial receives the coefficients as scalars.
for F,G in [(RDF,RR), (CDF,RR), (RR,RDF), (CDF,RealField(100))]:
    z = (F['t'].gen()+2).subs(t=G['z'].gen())
    print(z, z.parent())
l = K['l'].gen()
r = (RR['t'].gen()+2).subs(t=1/l)
print(r, r.parent())
d = GF(7)['d'].gen()
print((x+2).subs(x=1/d), (x^2+x+1).subs(x=d/(d+1)))
