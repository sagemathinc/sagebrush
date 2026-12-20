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
