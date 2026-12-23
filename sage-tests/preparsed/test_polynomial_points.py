# Generated from ../test_polynomial_points.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_4 = Integer(4); _sage_const_3 = Integer(3); _sage_const_7 = Integer(7); _sage_const_6 = Integer(6); _sage_const_100 = Integer(100); _sage_const_9 = Integer(9); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_27 = Integer(27); _sage_const_81 = Integer(81); _sage_const_0p1 = RealNumber('0.1'); _sage_const_2p5 = RealNumber('2.5'); _sage_const_1e4 = RealNumber('1e4'); _sage_const_1en10 = RealNumber('1e-10'); _sage_const_3p14159 = RealNumber('3.14159')# The value a polynomial is called at, what converts into a polynomial ring or a finite field, and NumPy
# floats as rationals. Sage 10.10. (#12857, #10674, #11349, #12848)
def p(n, *fs):
    out = []
    for f in fs:
        try: out.append(str(f()))
        except Exception as e: out.append(type(e).__name__)
    print(n, *out, sep=' | ')

N = NumberField(QQ['t']('t^2-2'), 'a'); f = N['x'].gen() + _sage_const_1 ; x = N['x'].gen()
p('nf', lambda: f(_sage_const_2 , x=_sage_const_4 ), lambda: f(x=_sage_const_4 ), lambda: f(_sage_const_2 ), lambda: f(y=_sage_const_4 ), lambda: f(), lambda: f(_sage_const_2 , _sage_const_3 ), lambda: f([_sage_const_3 ]), lambda: f((_sage_const_3 , _sage_const_4 )), lambda: f.subs({x: _sage_const_4 }), lambda: f.subs(), lambda: f.subs(y=_sage_const_4 ))
rings = (ZZ, QQ, GF(_sage_const_7 ), RR, CC, AA, QQbar, Zmod(_sage_const_6 ), RealField(_sage_const_100 ), RDF)
for name, h in (('f(2, x=4)', lambda f: f(_sage_const_2 , x=_sage_const_4 )), ('f(2, y=4)', lambda f: f(_sage_const_2 , y=_sage_const_4 )), ('f(2, 3)', lambda f: f(_sage_const_2 , _sage_const_3 )), ('f(z=1)', lambda f: f(z=_sage_const_1 )),
                ('f()', lambda f: f()), ('f(x=4)', lambda f: f(x=_sage_const_4 )), ('f([3])', lambda f: f([_sage_const_3 ])), ('f((3,))', lambda f: f((_sage_const_3 ,))), ('f((3, 4))', lambda f: f((_sage_const_3 , _sage_const_4 ))),
                ('subs(x=4)', lambda f: f.subs(x=_sage_const_4 )), ('subs(y=4)', lambda f: f.subs(y=_sage_const_4 )), ('subs({x: 4})', lambda f: f.subs({f.parent().gen(): _sage_const_4 })),
                ('subs(4)', lambda f: f.subs(_sage_const_4 )), ('subs()', lambda f: f.subs())):
    p(name, *[lambda R=R: h(R['x'].gen()**_sage_const_2  + _sage_const_1 ) for R in rings])
g = GF(_sage_const_9 , 'c')['x'].gen() + _sage_const_1 
p('GF(9)', lambda: g(_sage_const_2 ), lambda: g(x=_sage_const_2 ), lambda: g([_sage_const_2 ]), lambda: g(_sage_const_2 , x=_sage_const_2 ), lambda: g.subs({g.parent().gen(): _sage_const_2 }))

for R in (ZZ, QQ, GF(_sage_const_7 ), GF(_sage_const_9 , 'c'), RR, CC, AA, QQbar, Zmod(_sage_const_6 ), RealField(_sage_const_100 ), RDF):
    v = vector(R, [_sage_const_1 , _sage_const_2 ])
    p(R, lambda: R['t'](v), lambda: R['t'](vector(ZZ, [_sage_const_1 , _sage_const_2 ])), lambda: R['t'](list(v)), lambda: R['t']((_sage_const_1 , _sage_const_2 )), lambda: R(vector(R, [_sage_const_1 ])))

G = GF(_sage_const_9 , 'b'); b = G.gen()
p('into GF(9)', lambda: G(G['x'].gen()), lambda: G(G['x'](b)), lambda: G(GF(_sage_const_3 )['x'].gen()), lambda: G(GF(_sage_const_3 )['b'].gen()), lambda: G(ZZ['x'].gen()),
  lambda: G(ZZ['x'](_sage_const_5 )), lambda: G(QQ['b'].gen()**_sage_const_2  + _sage_const_1 ), lambda: G(G['x'].gen()**_sage_const_2 ), lambda: G(G['x'](_sage_const_0 )), lambda: G(GF(_sage_const_3 )['x,y'].gen(_sage_const_0 )),
  lambda: G(GF(_sage_const_5 )['x'].gen()), lambda: G(GF(_sage_const_27 , 'c')['x'].gen()), lambda: G(GF(_sage_const_27 , 'c')['x'](_sage_const_1 )), lambda: G(GF(_sage_const_81 , 'c')['x'](_sage_const_1 )), lambda: G(Zmod(_sage_const_6 )['x'].gen()), lambda: GF(_sage_const_81 , 'c')(G['x'](b)).minimal_polynomial())

import numpy as np
for R in (QQ, Rational):
    print([R(np.float32(v)) for v in (float(_sage_const_0p1 ), float(_sage_const_1 /_sage_const_3 ), _sage_const_2p5 , _sage_const_1e4 , float(-_sage_const_0p1 ), float(_sage_const_1en10 ), float(_sage_const_3p14159 ))], R(np.float64(_sage_const_0p1 )), R(np.int64(_sage_const_3 )))
    p('nan', *[lambda T=T, v=v: R(T(v)) for T in (np.float32, np.float64) for v in ('nan', 'inf')])