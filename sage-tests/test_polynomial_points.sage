# The value a polynomial is called at, what converts into a polynomial ring or a finite field, and NumPy
# floats as rationals. Sage 10.10. (#12857, #10674, #11349, #12848)
def p(n, *fs):
    out = []
    for f in fs:
        try: out.append(str(f()))
        except Exception as e: out.append(type(e).__name__)
    print(n, *out, sep=' | ')

N = NumberField(QQ['t']('t^2-2'), 'a'); f = N['x'].gen() + 1; x = N['x'].gen()
p('nf', lambda: f(2, x=4), lambda: f(x=4), lambda: f(2), lambda: f(y=4), lambda: f(), lambda: f(2, 3), lambda: f([3]), lambda: f((3, 4)), lambda: f.subs({x: 4}), lambda: f.subs(), lambda: f.subs(y=4))
rings = (ZZ, QQ, GF(7), RR, CC, AA, QQbar, Zmod(6), RealField(100), RDF)
for name, h in (('f(2, x=4)', lambda f: f(2, x=4)), ('f(2, y=4)', lambda f: f(2, y=4)), ('f(2, 3)', lambda f: f(2, 3)), ('f(z=1)', lambda f: f(z=1)),
                ('f()', lambda f: f()), ('f(x=4)', lambda f: f(x=4)), ('f([3])', lambda f: f([3])), ('f((3,))', lambda f: f((3,))), ('f((3, 4))', lambda f: f((3, 4))),
                ('subs(x=4)', lambda f: f.subs(x=4)), ('subs(y=4)', lambda f: f.subs(y=4)), ('subs({x: 4})', lambda f: f.subs({f.parent().gen(): 4})),
                ('subs(4)', lambda f: f.subs(4)), ('subs()', lambda f: f.subs())):
    p(name, *[lambda R=R: h(R['x'].gen()^2 + 1) for R in rings])
g = GF(9, 'c')['x'].gen() + 1
p('GF(9)', lambda: g(2), lambda: g(x=2), lambda: g([2]), lambda: g(2, x=2), lambda: g.subs({g.parent().gen(): 2}))

for R in (ZZ, QQ, GF(7), GF(9, 'c'), RR, CC, AA, QQbar, Zmod(6), RealField(100), RDF):
    v = vector(R, [1, 2])
    p(R, lambda: R['t'](v), lambda: R['t'](vector(ZZ, [1, 2])), lambda: R['t'](list(v)), lambda: R['t']((1, 2)), lambda: R(vector(R, [1])))

G = GF(9, 'b'); b = G.gen()
p('into GF(9)', lambda: G(G['x'].gen()), lambda: G(G['x'](b)), lambda: G(GF(3)['x'].gen()), lambda: G(GF(3)['b'].gen()), lambda: G(ZZ['x'].gen()),
  lambda: G(ZZ['x'](5)), lambda: G(QQ['b'].gen()^2 + 1), lambda: G(G['x'].gen()^2), lambda: G(G['x'](0)), lambda: G(GF(3)['x,y'].gen(0)),
  lambda: G(GF(5)['x'].gen()), lambda: G(GF(27, 'c')['x'].gen()), lambda: G(GF(27, 'c')['x'](1)), lambda: G(GF(81, 'c')['x'](1)), lambda: G(Zmod(6)['x'].gen()), lambda: GF(81, 'c')(G['x'](b)).minimal_polynomial())

import numpy as np
for R in (QQ, Rational):
    print([R(np.float32(v)) for v in (float(0.1), float(1/3), 2.5, 1e4, float(-0.1), float(1e-10), float(3.14159))], R(np.float64(0.1)), R(np.int64(3)))
    p('nan', *[lambda T=T, v=v: R(T(v)) for T in (np.float32, np.float64) for v in ('nan', 'inf')])
