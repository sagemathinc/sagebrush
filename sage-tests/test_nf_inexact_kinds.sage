# an element of, or a polynomial over, a number field beside the numbers and the polynomials of every inexact field: by the
# field's embedding (real or complex, of a quadratic, a cubic or a cyclotomic field), in both orders; refused without one
import operator as o
def r(n, f):
    try:
        z = f(); print(n, "|", z, "|", [parent(c) for c in z] if isinstance(z, tuple) else type(z).__name__ if isinstance(parent(z), type) else parent(z))
    except Exception as e:
        print(n, "|", type(e).__name__, *(["|", e] if n in words else []))
words = ("v+t", "t*n", "n/t", "v*2.0r", "v(RR(2))", "t(n)", "v(t)", "v%RR(2)", "RR(2)%v", "v.quo_rem(RR(2))", 'u+RR["s"].gen()', 'RR["s"].gen()*u')
x = polygen(QQ, 'x')
K = {'q3': QuadraticField(3, 'w'), '-q3': NumberField(x^2 - 3, 'w', embedding=-1.7), 'i': QuadraticField(-1, 'j'), 'c2': NumberField(x^3 - 2, 'c', embedding=1.26),
     'c2*z': NumberField(x^3 - 2, 'c', embedding=CC(-0.63, 1.09)), 'z5': CyclotomicField(5), 'z1': CyclotomicField(1), 'cc3': NumberField(x^2 - 3, 'a', embedding=CC(1.73))}
F = {'RR': RR, 'CC': CC, 'R100': RealField(100), 'C100': ComplexField(100), 'RDF': RDF, 'CDF': CDF, 'R40': RealField(40, rnd='RNDZ')}
ops = {'+': o.add, '-': o.sub, '*': o.mul, '/': o.truediv, '%': o.mod, '==': o.eq}
def g(k, f):
    # (fields and precisions whose last digits are Sage's)
    if k in ('c2', 'c2*z', 'z5'): return f in ('R100', 'C100')
    return f != 'R40' if k == 'cc3' else True
for kn, k in K.items():
    w = k.gen(); u = k['t'].gen(); p = w*u + 2
    for fn, f in F.items():
        if not g(kn, fn): continue
        t = f['t'].gen(); c = f(3/2); q = t + 1/2; n = kn + " " + fn + " "
        for on, op in ops.items():
            r(n + "w " + on + " q", lambda: op(w, q))
            if on != '/' or fn not in ('RDF', 'CDF'): r(n + "q " + on + " w", lambda: op(q, w))
            if on != '/': r(n + "p " + on + " q", lambda: op(p, q))
            if on != '/' and (on != '%' or kn != 'z5'): r(n + "q " + on + " p", lambda: op(q, p))
            if on in '*/' and (kn == 'z1' or kn == 'cc3'): continue  # (test_nf_inexact_dev)
            r(n + "p " + on + " c", lambda: op(p, c))
            if on != '/': r(n + "c " + on + " p", lambda: op(c, p))
        if kn != '-q3' or fn not in ('RDF', 'CDF'): r(n + "p(c)", lambda: p(c))  # (test_nf_inexact_dev)
        r(n + "q(w)", lambda: q(w)); r(n + "p.quo_rem(c)", lambda: p.quo_rem(c)); r(n + "c // p", lambda: c // p)
        r(n + "p(q)", lambda: p(q)); r(n + "q(p)", lambda: q(p))
# equality in both orders, hashes, membership, fields without an embedding, other variables, substitution
K = QuadraticField(3, 'w'); w = K.gen(); S = K['t']; u = S.gen(); R = RR['t']; t = R.gen(); N = NumberField(x^2 - 7, 'n'); n = N.gen(); v = N['t'].gen(); J = QuadraticField(-1, 'j')
r('hash(R(2))==hash(K(2))', lambda: hash(R(2))==hash(K(2)))
r('hash(K(2))==hash(RR(2))', lambda: hash(K(2))==hash(RR(2)))
r('R(2)in{K(2)}', lambda: R(2) in {K(2)})
r('K(2)in{R(2)}', lambda: K(2) in {R(2)})
r('winRR', lambda: w in RR)
r('winR', lambda: w in R)
r('uinR', lambda: u in R)
r('w*uinR', lambda: w*u in R)
r('tinK["t"]', lambda: t in K["t"])
r('R(w)inK', lambda: R(w) in K)
r('winCC["t"]', lambda: w in CC["t"])
r('RR(2)inS', lambda: RR(2) in S)
r('S(2)inRR', lambda: S(2) in RR)
r('R(2)inK', lambda: R(2) in K)
r('w==R(w)', lambda: w==R(w))
r('R(w)==w', lambda: R(w)==w)
r('K(1/3)==R(1/3)', lambda: K(1/3)==R(1/3))
r('R(1/3)==K(1/3)', lambda: R(1/3)==K(1/3))
r('S(1/3)==R(1/3)', lambda: S(1/3)==R(1/3))
r('R(1/3)==S(1/3)', lambda: R(1/3)==S(1/3))
r('S(1/3)==RR(1/3)', lambda: S(1/3)==RR(1/3))
r('RR(1/3)==S(1/3)', lambda: RR(1/3)==S(1/3))
r('w*u==w*t', lambda: w*u==w*t)
r('w*t==w*u', lambda: w*t==w*u)
r('w*u==RR(w)*t', lambda: w*u==RR(w)*t)
r('K(2)!=R(2)', lambda: K(2)!=R(2))
r('R(2)!=K(2)', lambda: R(2)!=K(2))
r('N(2)==R(2)', lambda: N(2)==R(2))
r('R(2)==N(2)', lambda: R(2)==N(2))
r('J(2)==R(2)', lambda: J(2)==R(2))
r('R(2)==J(2)', lambda: R(2)==J(2))
r('J.gen()==CC["t"](I)', lambda: J.gen()==CC["t"](I))
r('CC["t"](J.gen())==J.gen()', lambda: CC["t"](J.gen())==J.gen())
r('v+t', lambda: v+t)
r('t+v', lambda: t+v)
r('n*t', lambda: n*t)
r('t*n', lambda: t*n)
r('t/n', lambda: t/n)
r('n/t', lambda: n/t)
r('t/v', lambda: t/v)
r('v/t', lambda: v/t)
r('v+RR(2)', lambda: v+RR(2))
r('RR(2)*v', lambda: RR(2)*v)
r('v*2.0r', lambda: v*2.0r)
r('v(RR(2))', lambda: v(RR(2)))
r('t(n)', lambda: t(n))
r('t(v)', lambda: t(v))
r('v(t)', lambda: v(t))
r('v%RR(2)', lambda: v%RR(2))
r('RR(2)%v', lambda: RR(2)%v)
r('v==t', lambda: v==t)
r('t==v', lambda: t==v)
r('v==RR(2)', lambda: v==RR(2))
r('v//RR(2)', lambda: v//RR(2))
r('v.quo_rem(RR(2))', lambda: v.quo_rem(RR(2)))
r('v.quo_rem(t)', lambda: v.quo_rem(t))
r('t.quo_rem(v)', lambda: t.quo_rem(v))
r('divmod(v,RR(2))', lambda: divmod(v,RR(2)))
r('t-n', lambda: t-n)
r('N["t"](2)==R(2)', lambda: N["t"](2)==R(2))
r('N["t"](2)==RR(2)', lambda: N["t"](2)==RR(2))
r('n==R(2)', lambda: n==R(2))
r('N(2)+t', lambda: N(2)+t)
r('N["s"].gen()+t', lambda: N["s"].gen()+t)
r('u+RR["s"].gen()', lambda: u+RR["s"].gen())
r('RR["s"].gen()*u', lambda: RR["s"].gen()*u)
r('u(RR["s"].gen())', lambda: u(RR["s"].gen()))
r('w*RR["s"].gen()', lambda: w*RR["s"].gen())
r('u.subs({u:t})', lambda: u.subs({u:t}))
r('u.subs(t=RR(2))', lambda: u.subs(t=RR(2)))
r('u.subs({t:RR(2)})', lambda: u.subs({t:RR(2)}))
r('t.subs({t:u})', lambda: t.subs({t:u}))
r('t.subs(t=w)', lambda: t.subs(t=w))
r('t.substitute(t=u)', lambda: t.substitute(t=u))
r('u/2.0r', lambda: u/2.0r)
r('2.0r/u', lambda: 2.0r/u)
r('t/2.0r', lambda: t/2.0r)
r('(w*t).parent()isR', lambda: (w*t).parent() is R)
r('(J.gen()*t).parent()isCC["t"]', lambda: (J.gen()*t).parent() is CC["t"])
r('(t+1)/w', lambda: (t+1)/w)
r('(t+1)/K(3)', lambda: (t+1)/K(3))
r('(t+1)/(w+1)', lambda: (t+1)/(w+1))
r('w/(t+1)', lambda: w/(t+1))
r('u/t', lambda: u/t)
r('t/u', lambda: t/u)
r('u/RR(3)', lambda: u/RR(3))
r('RR(3)/u', lambda: RR(3)/u)
r('sum([u,t,RR(1),w,1])', lambda: sum([u,t,RR(1),w,1]))
r('u^2-t^2', lambda: u^2-t^2)
r('w*u-t', lambda: w*u-t)
# sparse polynomials
s = PolynomialRing(K, 't', sparse=True).gen(); z = PolynomialRing(RR, 't', sparse=True).gen()
for on, op in ops.items():
    for a, b in ((s, t), (t, s), (s, z), (z, s), (z, u), (u, z), (s, RR(2)), (RR(2), s), (z, w), (w, z)):
        if on != '/' or a is s and b == 2:
            r("sparse " + on, lambda: op(a, b)); r("sparse " + on, lambda: op(a, b).parent().is_sparse())
# Python numbers
for c in (float(1.5), complex(1, 2)):
    for a, b in (('u', u + 1), ('v', v), ('j', J['t'].gen())):
        for on, op in ops.items():
            r("%s %s %s" % (a, on, c), lambda: op(b, c))
            if on != '%': r("%s %s %s" % (c, on, a), lambda: op(c, b))
        r("%s(%s)" % (a, c), lambda: b(c)); r("2(%s) %s" % (c, a), lambda: (0*b + 2)(c))
# order elements, sums and products
g = K.ring_of_integers().gen(1)
for nm, f in {'g*t': lambda: g*t, 't + g': lambda: t + g, 't(g)': lambda: t(g), 'O(2) == R(2)': lambda: K.ring_of_integers()(2) == R(2), 'cube': lambda: (w*t + 1)^3, 'prod': lambda: prod([t - w, t + w]), 'matrix': lambda: matrix([[t, w]]),
              'two variables': lambda: RR['x,y'].gen(0)*w, 'fraction': lambda: 1/t + w, 'fraction 2': lambda: t + 1/u}.items():
    r(nm, f)
