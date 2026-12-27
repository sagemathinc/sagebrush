# Generated from ../test_membership_and_factorization_order.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_5 = Integer(5); _sage_const_2 = Integer(2); _sage_const_4 = Integer(4); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_1p23456789 = RealNumber('1.23456789'); _sage_const_100 = Integer(100); _sage_const_1p5 = RealNumber('1.5'); _sage_const_1p0 = RealNumber('1.0'); _sage_const_7 = Integer(7); _sage_const_3 = Integer(3); _sage_const_12 = Integer(12); _sage_const_10 = Integer(10); _sage_const_2p2 = RealNumber('2.2'); _sage_const_8 = Integer(8); _sage_const_20 = Integer(20); _sage_const_141421356 = Integer(141421356); _sage_const_40 = Integer(40); _sage_const_1000 = Integer(1000); _sage_const_6 = Integer(6)# Membership and conversion between rings of different kinds, and the order and the immutability of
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

K = QuadraticField(_sage_const_5 , 'a'); a = K.gen(); t, u = var('t,u'); P = RR['x,y']

print("polynomials, fractions and series in rings of other kinds")
p(lambda: QQ['x,y'](_sage_const_2 ) in GF(_sage_const_5 ), lambda: QQ['x,y'](_sage_const_2 ) in GF(_sage_const_5 )['x,y'], lambda: GF(_sage_const_4 , 'b')['x'].gen() in ZZ['x'],
  lambda: _sage_const_1 /QQ['x'].gen() in LaurentSeriesRing(QQ, 'x'), lambda: QQ['x'].gen() in PowerSeriesRing(QQ['x'], 'y'),
  lambda: QQ[['x']].gen() in LaurentSeriesRing(QQ[['x']], 'y'), lambda: QQ['t'].gen() in ZZ[['t']],
  lambda: _sage_const_1 /(_sage_const_5 *ZZ['x,y'].gen(_sage_const_0 )) in GF(_sage_const_5 )['x,y'].fraction_field(), lambda: _sage_const_1 /(_sage_const_5 *ZZ['x,y'].gen(_sage_const_0 )) in QQ['x,y'].fraction_field(),
  lambda: QQ['x'].fraction_field()(_sage_const_1 ) in QQ, lambda: K['x,y'](a) in K.ring_of_integers(), lambda: K['x,y'](a/_sage_const_2 ) in K.ring_of_integers())
print("symbolic expressions")
p(lambda: t in K['t'], lambda: t**_sage_const_2  + _sage_const_1  in K['t'], lambda: u in QQ['t'], lambda: SR(_sage_const_1 /_sage_const_2 ) in K, lambda: SR(x**_sage_const_2  + _sage_const_1 ) in QQ[['x']],
  lambda: sqrt(_sage_const_5 ) in K, lambda: SR(I) in K)
print("real and complex numbers")
p(lambda: (_sage_const_1p23456789  + _sage_const_0 ) in QQ, lambda: float('nan') in CDF, lambda: RDF('NaN') in SR, lambda: RealField(_sage_const_100 )('NaN') in RR,
  lambda: complex(_sage_const_1 , _sage_const_0 ) in RR, lambda: complex(_sage_const_1 , _sage_const_1 ) in RR, lambda: RIF(_sage_const_1 ) in ZZ, lambda: RIF(_sage_const_1 , _sage_const_2 ) in ZZ, lambda: GF(_sage_const_4 , 'b')(_sage_const_1 ) in ZZ)

print("conversions into a polynomial ring in one variable")
E = [_sage_const_1p5 *t, t + _sage_const_1p0 , (t**_sage_const_2  - _sage_const_1 )/(t - _sage_const_1 ), _sage_const_1 /t, t + sqrt(_sage_const_5 ), sin(t), t/_sage_const_2 , sqrt(t), (_sage_const_2 *t**_sage_const_2  + _sage_const_2 *t)/(_sage_const_4 *t + _sage_const_4 ), _sage_const_1 /(t + _sage_const_1 ), t**_sage_const_2 *(_sage_const_1 /t)]
for S in (QQ, ZZ, K):
    p(*[lambda e=e: S['t'](e) for e in E])
p(lambda: GF(_sage_const_7 )['t'](_sage_const_1 /t), lambda: QQ['t'](u), lambda: QQ['t'](t/u), lambda: K(sqrt(_sage_const_5 )), lambda: K((_sage_const_1  + sqrt(_sage_const_5 ))/_sage_const_2 ), lambda: K(sqrt(_sage_const_2 )), lambda: K(pi),
  lambda: K(AA(_sage_const_5 ).sqrt()), lambda: K(QQbar(_sage_const_5 ).sqrt()/_sage_const_2  + _sage_const_1 ))
p(lambda: P({(_sage_const_1 ,): _sage_const_1 , (_sage_const_3 /_sage_const_2 ,): _sage_const_0 , (_sage_const_1 , _sage_const_0 ): _sage_const_2 })(_sage_const_1 , _sage_const_1 ), lambda: P({(_sage_const_1 ,): _sage_const_1 , (_sage_const_3 /_sage_const_2 ,): _sage_const_0 }))

print("the order of factorizations")
Z = ZZ['x'].gen(); Q = QQ['x'].gen(); Y = ZZ['y'].gen(); X = K['x'].gen(); g = GF(_sage_const_7 )['x'].gen()
F = [factor(_sage_const_2 ), factor(_sage_const_3 ), factor(_sage_const_3 /_sage_const_2 ), factor(QQ['x'](_sage_const_2 )), factor(ZZ['x'](_sage_const_2 )), factor(Q), factor(Q + _sage_const_1 ), factor(Q**_sage_const_2 ), factor(Z)]
for A in F:
    p(*[lambda B=B: A < B for B in F])
p(lambda: factor(Z) < factor(Y + _sage_const_1 ), lambda: factor(Q) < factor(g**_sage_const_2 ), lambda: factor(g) < factor(g**_sage_const_2 ), lambda: factor(g) < factor(g + _sage_const_3 ),
  lambda: factor(X + _sage_const_1 ) < factor(X + _sage_const_2 ), lambda: factor(X + _sage_const_2 ) < factor(X + _sage_const_1 ), lambda: K.ideal(_sage_const_2 ).factor() < K.ideal(_sage_const_3 ).factor(),
  lambda: K.ideal(_sage_const_3 ).factor() < K.ideal(_sage_const_2 ).factor(), lambda: K.ideal(_sage_const_5 ).factor() == K.ideal(_sage_const_5 ).factor())
v, w = QQ['x,y'].gens()
p(lambda: factor(v) < factor(w), lambda: factor(w) < factor(v), lambda: factor(v**_sage_const_2  - _sage_const_1 ), lambda: factor(v) == factor(Q))

print("a factorization cannot be changed")
f = factor(_sage_const_12 ); D = {f: _sage_const_10 }
def put(): f[_sage_const_0 ] = (_sage_const_3 , _sage_const_1 )
def drop(): del f[_sage_const_0 ]
p(put, drop, lambda: f.append((_sage_const_5 , _sage_const_1 )), lambda: f.extend([]), lambda: f.pop(), lambda: f.clear(), lambda: f.insert(_sage_const_0 , _sage_const_1 ), lambda: f in D, lambda: f)
p(lambda: f*f, lambda: f**_sage_const_2 , lambda: _sage_const_2 *f, lambda: ~f, lambda: factor(_sage_const_12 )*factor(-_sage_const_2 /_sage_const_3 ), lambda: factor(Q)*factor(Q + _sage_const_1 ), lambda: f*f**-_sage_const_1 , lambda: f + _sage_const_1 )
import copy, pickle
for h in (copy.copy(f), copy.deepcopy(f), pickle.loads(pickle.dumps(f))):
    print(h, h == f, hash(h) == hash(f))

print("the order of polynomials in several variables over ZZ and QQ")
for S in (ZZ, QQ):
    for O in ('degrevlex', 'lex'):
        T = PolynomialRing(S, 'x,y', order=O); v, w = T.gens()
        L = [T(_sage_const_0 ), T(_sage_const_1 ), T(-_sage_const_1 ), v, v - _sage_const_1 , v + _sage_const_1 , -v, _sage_const_2 *v, v + w, v - w, w, w**_sage_const_2 , v*w, v*w - _sage_const_1 , v**_sage_const_2 , v**_sage_const_2  - v, w - v**_sage_const_2 , _sage_const_3 *w**_sage_const_3 ]
        for m in L:
            print(''.join('<' if m < n else '=' if m == n else '>' for n in L))
        print(sorted(L))

print("elements of a quadratic field beside symbolic expressions")
J = QuadraticField(_sage_const_5 , 'a', embedding=-_sage_const_2p2 ); G = QuadraticField(-_sage_const_1 , 'i')
p(lambda: SR(K(_sage_const_1 /_sage_const_2 )), lambda: SR(_sage_const_2 *a - _sage_const_1 /_sage_const_3 ), lambda: SR(J.gen()), lambda: J, lambda: SR(G.gen() + _sage_const_1 ), lambda: a*t, lambda: a + t, lambda: a + sqrt(_sage_const_5 ),
  lambda: a == t, lambda: bool(sqrt(_sage_const_5 ) == a), lambda: bool(a == SR(_sage_const_5 )), lambda: a == AA(_sage_const_5 ).sqrt(), lambda: K(_sage_const_3 ) + SR(_sage_const_1 ), lambda: J.gen() in RR,
  lambda: QuadraticField(_sage_const_5 , 'a', embedding=None), lambda: a in [t, a], lambda: sin(a), lambda: J(sqrt(_sage_const_5 )))

print("algebraic numbers and radicals in number fields, and polynomials over them")
C5, C8, C12 = CyclotomicField(_sage_const_5 ), CyclotomicField(_sage_const_8 ), CyclotomicField(_sage_const_12 ); K2 = QuadraticField(_sage_const_2 , 'c')
p(lambda: I in C8, lambda: sqrt(_sage_const_2 ) in C8, lambda: I in C12, lambda: sqrt(_sage_const_3 ) in C12, lambda: sqrt(_sage_const_5 ) in C5, lambda: sqrt(_sage_const_2 ) in C5, lambda: C5(sqrt(_sage_const_5 )))
p(lambda: K2((_sage_const_3  - _sage_const_2 *sqrt(_sage_const_2 ))**_sage_const_20 ), lambda: K2(_sage_const_10 **_sage_const_8 *sqrt(_sage_const_2 ) - _sage_const_141421356 ), lambda: K((sqrt(_sage_const_5 ) - _sage_const_2 )**_sage_const_40 ), lambda: K(_sage_const_10 **_sage_const_10  + sqrt(_sage_const_5 )),
  lambda: K(sqrt(_sage_const_5 )/_sage_const_10 **_sage_const_10 ), lambda: C5(_sage_const_10 **_sage_const_10  + QQbar.zeta(_sage_const_5 )), lambda: K((_sage_const_1  + sqrt(_sage_const_5 ))**_sage_const_1000 ) == (_sage_const_1  + a)**_sage_const_1000 , lambda: C8(QQbar.zeta(_sage_const_8 )**_sage_const_3  + _sage_const_1 ))
p(lambda: sqrt(_sage_const_5 )*x in AA['x'], lambda: sqrt(_sage_const_2 )*t in QQbar['t'], lambda: I*t in AA['t'], lambda: sqrt(_sage_const_2 )*t in RR['t'], lambda: pi*x in RR['x'], lambda: sqrt(_sage_const_2 )*x in K['x'])
p(lambda: a in AA, lambda: a in QQbar, lambda: G.gen() in AA, lambda: K['y'](a) in AA, lambda: AA(_sage_const_1 ) in RIF, lambda: SR(_sage_const_1 ) in RIF, lambda: SR(_sage_const_1 /_sage_const_3 ) in RIF,
  lambda: _sage_const_1 /X in GF(_sage_const_5 )['x'].fraction_field(), lambda: I*I in LaurentSeriesRing(QQ, 'x'), lambda: matrix(QQ, _sage_const_1 , [_sage_const_1 ]) in SR, lambda: RIF(_sage_const_2 ) in SR, lambda: RIF(_sage_const_1 , _sage_const_2 ) in SR)
O = K.ring_of_integers(); p(lambda: O([_sage_const_1 , _sage_const_2 ]), lambda: O((_sage_const_1 , _sage_const_2 )), lambda: O([_sage_const_1 /_sage_const_2 , _sage_const_0 ]), lambda: O((_sage_const_1  + a)/_sage_const_2 ), lambda: O(_sage_const_1 /_sage_const_2 ))
print("the zero ring and a factorization times 0")
p(*[lambda n=n: Zmod(_sage_const_1 )(_sage_const_0 ) in Zmod(n) for n in (_sage_const_2 , _sage_const_5 , _sage_const_6 )], lambda: Zmod(_sage_const_1 )(_sage_const_0 ) in GF(_sage_const_5 ), lambda: Zmod(_sage_const_4 )(_sage_const_3 ) in Zmod(_sage_const_1 ), lambda: Zmod(_sage_const_6 )(_sage_const_1 ) in Zmod(_sage_const_1 )['x'], lambda: Zmod(_sage_const_1 )(_sage_const_0 ) in Zmod(_sage_const_6 )['x'])
p(lambda: factor(_sage_const_12 )*_sage_const_0 , lambda: _sage_const_0 *factor(Q**_sage_const_2  - _sage_const_1 ), lambda: factor(g**_sage_const_2  - _sage_const_1 )*_sage_const_0 , lambda: factor(X**_sage_const_2  - _sage_const_5 )*_sage_const_0 , lambda: (factor(_sage_const_12 )*_sage_const_0 ).value(), lambda: factor(_sage_const_12 )*_sage_const_0 *_sage_const_2 )
print("numbers of AA, QQbar and SR beside a field without an embedding and a quotient ring")
X = QQ['x'].gen(); N = NumberField(X**_sage_const_2  - _sage_const_5 , 'b'); b = N.gen(); Y = K['y'].gen(); E = K.extension(Y**_sage_const_2  - _sage_const_3 , 'l'); W = QQ['x'].quotient(X**_sage_const_2  - _sage_const_5 , 'w'); w = W.gen()
p(lambda: b + AA(_sage_const_2 ), lambda: N(_sage_const_3 ) + AA(_sage_const_2 ), lambda: E.gen() + AA(_sage_const_5 ).sqrt(), lambda: E(_sage_const_3 ) + AA(_sage_const_2 ), lambda: E(_sage_const_3 ) + QQbar(_sage_const_5 ).sqrt(), lambda: w + SR(_sage_const_3 ), lambda: W(_sage_const_3 ) + SR(_sage_const_1 /_sage_const_2 ),
  lambda: W(_sage_const_3 ) == SR(_sage_const_3 ), lambda: a + AA(_sage_const_2 ), lambda: b + _sage_const_2 , lambda: w + _sage_const_1 /_sage_const_2 , lambda: QQ['x'](_sage_const_3 ) in E, lambda: QQ['x'].gen() in E)
p(lambda: N(sqrt(_sage_const_2 )), lambda: N(sqrt(_sage_const_5 )), lambda: N(pi), lambda: N(AA(_sage_const_2 ).sqrt()), lambda: N(QQbar(_sage_const_5 ).sqrt()), lambda: N(AA(_sage_const_2 )), lambda: N(SR(_sage_const_1 /_sage_const_2 )), lambda: K(QQ[['q']](_sage_const_3 )), lambda: K(QQbar(_sage_const_5 ).sqrt()))