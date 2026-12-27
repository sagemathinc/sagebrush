# Membership and conversion between rings of different kinds, and the order and the immutability of
# factorizations. Sage 10.10.
def p(*fs):
    """The value of each function, or the type of its error."""
    out = []
    for f in fs:
        try:
            out.append(str(f()))
        except Exception as e:
            out.append(type(e).__name__)
    print(*out, sep=' | ')

K = QuadraticField(5, 'a'); a = K.gen(); t, u = var('t,u'); P = RR['x,y']

print("polynomials, fractions and series in rings of other kinds")
p(lambda: QQ['x,y'](2) in GF(5), lambda: QQ['x,y'](2) in GF(5)['x,y'], lambda: GF(4, 'b')['x'].gen() in ZZ['x'],
  lambda: 1/QQ['x'].gen() in LaurentSeriesRing(QQ, 'x'), lambda: QQ['x'].gen() in PowerSeriesRing(QQ['x'], 'y'),
  lambda: QQ[['x']].gen() in LaurentSeriesRing(QQ[['x']], 'y'), lambda: QQ['t'].gen() in ZZ[['t']],
  lambda: 1/(5*ZZ['x,y'].gen(0)) in GF(5)['x,y'].fraction_field(), lambda: 1/(5*ZZ['x,y'].gen(0)) in QQ['x,y'].fraction_field(),
  lambda: QQ['x'].fraction_field()(1) in QQ, lambda: K['x,y'](a) in K.ring_of_integers(), lambda: K['x,y'](a/2) in K.ring_of_integers())
print("symbolic expressions")
p(lambda: t in K['t'], lambda: t^2 + 1 in K['t'], lambda: u in QQ['t'], lambda: SR(1/2) in K, lambda: SR(x^2 + 1) in QQ[['x']],
  lambda: sqrt(5) in K, lambda: SR(I) in K)
print("real and complex numbers")
p(lambda: (1.23456789 + 0) in QQ, lambda: float('nan') in CDF, lambda: RDF('NaN') in SR, lambda: RealField(100)('NaN') in RR,
  lambda: complex(1, 0) in RR, lambda: complex(1, 1) in RR, lambda: RIF(1) in ZZ, lambda: RIF(1, 2) in ZZ, lambda: GF(4, 'b')(1) in ZZ)

print("conversions into a polynomial ring in one variable")
E = [1.5*t, t + 1.0, (t^2 - 1)/(t - 1), 1/t, t + sqrt(5), sin(t), t/2, sqrt(t), (2*t^2 + 2*t)/(4*t + 4), 1/(t + 1), t^2*(1/t)]
for S in (QQ, ZZ, K):
    p(*[lambda e=e: S['t'](e) for e in E])
p(lambda: GF(7)['t'](1/t), lambda: QQ['t'](u), lambda: QQ['t'](t/u), lambda: K(sqrt(5)), lambda: K((1 + sqrt(5))/2), lambda: K(sqrt(2)), lambda: K(pi),
  lambda: K(AA(5).sqrt()), lambda: K(QQbar(5).sqrt()/2 + 1))
p(lambda: P({(1,): 1, (3/2,): 0, (1, 0): 2})(1, 1), lambda: P({(1,): 1, (3/2,): 0}))

print("the order of factorizations")
Z = ZZ['x'].gen(); Q = QQ['x'].gen(); Y = ZZ['y'].gen(); X = K['x'].gen(); g = GF(7)['x'].gen()
F = [factor(2), factor(3), factor(3/2), factor(QQ['x'](2)), factor(ZZ['x'](2)), factor(Q), factor(Q + 1), factor(Q^2), factor(Z)]
for A in F:
    p(*[lambda B=B: A < B for B in F])
p(lambda: factor(Z) < factor(Y + 1), lambda: factor(Q) < factor(g^2), lambda: factor(g) < factor(g^2), lambda: factor(g) < factor(g + 3),
  lambda: factor(X + 1) < factor(X + 2), lambda: factor(X + 2) < factor(X + 1), lambda: K.ideal(2).factor() < K.ideal(3).factor(),
  lambda: K.ideal(3).factor() < K.ideal(2).factor(), lambda: K.ideal(5).factor() == K.ideal(5).factor())
v, w = QQ['x,y'].gens()
p(lambda: factor(v) < factor(w), lambda: factor(w) < factor(v), lambda: factor(v^2 - 1), lambda: factor(v) == factor(Q))

print("a factorization cannot be changed")
f = factor(12); D = {f: 10}
def put(): f[0] = (3, 1)
def drop(): del f[0]
p(put, drop, lambda: f.append((5, 1)), lambda: f.extend([]), lambda: f.pop(), lambda: f.clear(), lambda: f.insert(0, 1), lambda: f in D, lambda: f)
p(lambda: f*f, lambda: f^2, lambda: 2*f, lambda: ~f, lambda: factor(12)*factor(-2/3), lambda: factor(Q)*factor(Q + 1), lambda: f*f^-1, lambda: f + 1)
import copy, pickle
for h in (copy.copy(f), copy.deepcopy(f), pickle.loads(pickle.dumps(f))):
    print(h, h == f, hash(h) == hash(f))

print("the order of polynomials in several variables over ZZ and QQ")
for S in (ZZ, QQ):
    for O in ('degrevlex', 'lex'):
        T = PolynomialRing(S, 'x,y', order=O); v, w = T.gens()
        L = [T(0), T(1), T(-1), v, v - 1, v + 1, -v, 2*v, v + w, v - w, w, w^2, v*w, v*w - 1, v^2, v^2 - v, w - v^2, 3*w^3]
        for m in L:
            print(''.join('<' if m < n else '=' if m == n else '>' for n in L))
        print(sorted(L))

print("elements of a quadratic field beside symbolic expressions")
J = QuadraticField(5, 'a', embedding=-2.2); G = QuadraticField(-1, 'i')
p(lambda: SR(K(1/2)), lambda: SR(2*a - 1/3), lambda: SR(J.gen()), lambda: J, lambda: SR(G.gen() + 1), lambda: a*t, lambda: a + t, lambda: a + sqrt(5),
  lambda: a == t, lambda: bool(sqrt(5) == a), lambda: bool(a == SR(5)), lambda: a == AA(5).sqrt(), lambda: K(3) + SR(1), lambda: J.gen() in RR,
  lambda: QuadraticField(5, 'a', embedding=None), lambda: a in [t, a], lambda: sin(a), lambda: J(sqrt(5)))

print("algebraic numbers and radicals in number fields, and polynomials over them")
C5, C8, C12 = CyclotomicField(5), CyclotomicField(8), CyclotomicField(12); K2 = QuadraticField(2, 'c')
p(lambda: I in C8, lambda: sqrt(2) in C8, lambda: I in C12, lambda: sqrt(3) in C12, lambda: sqrt(5) in C5, lambda: sqrt(2) in C5, lambda: C5(sqrt(5)))
p(lambda: K2((3 - 2*sqrt(2))^20), lambda: K2(10^8*sqrt(2) - 141421356), lambda: K((sqrt(5) - 2)^40), lambda: K(10^10 + sqrt(5)),
  lambda: K(sqrt(5)/10^10), lambda: C5(10^10 + QQbar.zeta(5)), lambda: K((1 + sqrt(5))^1000) == (1 + a)^1000, lambda: C8(QQbar.zeta(8)^3 + 1))
p(lambda: sqrt(5)*x in AA['x'], lambda: sqrt(2)*t in QQbar['t'], lambda: I*t in AA['t'], lambda: sqrt(2)*t in RR['t'], lambda: pi*x in RR['x'], lambda: sqrt(2)*x in K['x'])
p(lambda: a in AA, lambda: a in QQbar, lambda: G.gen() in AA, lambda: K['y'](a) in AA, lambda: AA(1) in RIF, lambda: SR(1) in RIF, lambda: SR(1/3) in RIF,
  lambda: 1/X in GF(5)['x'].fraction_field(), lambda: I*I in LaurentSeriesRing(QQ, 'x'), lambda: matrix(QQ, 1, [1]) in SR, lambda: RIF(2) in SR, lambda: RIF(1, 2) in SR)
O = K.ring_of_integers(); p(lambda: O([1, 2]), lambda: O((1, 2)), lambda: O([1/2, 0]), lambda: O((1 + a)/2), lambda: O(1/2))
print("the zero ring and a factorization times 0")
p(*[lambda n=n: Zmod(1)(0) in Zmod(n) for n in (2, 5, 6)], lambda: Zmod(1)(0) in GF(5), lambda: Zmod(4)(3) in Zmod(1), lambda: Zmod(6)(1) in Zmod(1)['x'], lambda: Zmod(1)(0) in Zmod(6)['x'])
p(lambda: factor(12)*0, lambda: 0*factor(Q^2 - 1), lambda: factor(g^2 - 1)*0, lambda: factor(X^2 - 5)*0, lambda: (factor(12)*0).value(), lambda: factor(12)*0*2)
print("numbers of AA, QQbar and SR beside a field without an embedding and a quotient ring")
X = QQ['x'].gen(); N = NumberField(X^2 - 5, 'b'); b = N.gen(); Y = K['y'].gen(); E = K.extension(Y^2 - 3, 'l'); W = QQ['x'].quotient(X^2 - 5, 'w'); w = W.gen()
p(lambda: b + AA(2), lambda: N(3) + AA(2), lambda: E.gen() + AA(5).sqrt(), lambda: E(3) + AA(2), lambda: E(3) + QQbar(5).sqrt(), lambda: w + SR(3), lambda: W(3) + SR(1/2),
  lambda: W(3) == SR(3), lambda: a + AA(2), lambda: b + 2, lambda: w + 1/2, lambda: QQ['x'](3) in E, lambda: QQ['x'].gen() in E)
p(lambda: N(sqrt(2)), lambda: N(sqrt(5)), lambda: N(pi), lambda: N(AA(2).sqrt()), lambda: N(QQbar(5).sqrt()), lambda: N(AA(2)), lambda: N(SR(1/2)), lambda: K(QQ[['q']](3)), lambda: K(QQbar(5).sqrt()))
