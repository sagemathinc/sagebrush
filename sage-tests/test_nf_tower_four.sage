# A tower of four fields: numbers, vectors and matrices of any two levels, and absolute values.
def _r(t, f):
    try: v = f()
    except Exception as e: v = type(e).__name__
    print(t, ' => ', v)
import operator
x = polygen(QQ)
ops = [('+', operator.add), ('-', operator.sub), ('*', operator.mul), ('/', operator.truediv), ('//', operator.floordiv), ('==', operator.eq), ('!=', operator.ne)]
T.<d,c1,b1,a1> = NumberField([x^2-7, x^2-5, x^2-3, x^2-2]); M = T.base_field(); N = M.base_field(); A = N.base_field()
fs = [('T', T), ('M', M), ('N', N), ('A', A), ('QQ', QQ)]
for i, (n, F) in enumerate(fs):
    for m, H in fs[i+1:]:
        if (n, m) in (('T', 'N'), ('M', 'QQ'), ('N', 'QQ'), ('A', 'QQ')): continue
        for g, h in ((F.gen(), H.gen() if H is not QQ else 1/2), (F(0), H(0)), (F(2), H(2))):
            for t, f in (ops if g == F.gen() else ops[:1] + ops[3:4] + ops[5:6]): _r('%s: %s %s %s' % (n + m, g, t, h), lambda: f(g, h)); _r('%s: %s %s %s' % (m + n, h, t, g), lambda: f(h, g))
        h = H.gen() if H is not QQ else 1/2
        _r('%s(%s) and %s in %s' % (n, h, h, m), lambda: (F(h) == h, h == F(h), F(h) - h))
        _r('%s(2) in %s' % (n, m), lambda: F(2) in H)
        if m == 'QQ': continue
        v = vector(F, [F.gen(), 1]); w = vector(H, [h, 2]); X = matrix(F, 2, 2, [F.gen(), 1, 0, F.gen()]); Y = matrix(H, 2, 2, [1, h, 2, 1])
        for t, f in (('v*s', lambda: v*h), ('s*v', lambda: h*v), ('v/s', lambda: v/h), ('X*s', lambda: X*h), ('s*X', lambda: h*X), ('X+s', lambda: X+h), ('v+w', lambda: v+w), ('v*w', lambda: v*w), ('X*w', lambda: X*w), ('w*X', lambda: w*X), ('X+Y', lambda: X+Y), ('X*Y', lambda: X*Y), ('Y*X', lambda: Y*X), ('X\\w', lambda: X.solve_right(w)), ('v==w', lambda: v==w), ('vec', lambda: vector([h, F.gen()]).base_ring() is F)):
            _r('%s %s' % (n + m, t), f)
z.<p1,q1,r1> = NumberField([x^3-5, x^2+1, x^2-2])
_r('abs in degree 12', lambda: [abs(e).n(30) for e in (p1+q1, p1+r1, p1*q1+r1)])
