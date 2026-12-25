# Polynomial rings over the symbolic ring: an expression is a constant there, whatever its variables are called.
x, y, t = var('x y t'); R = SR['u,v']; u, v = R.gens()
C = [x+y, -x, -x+y, x-y, -x-y, x*y+1, -x*y, SR(-1), SR(-2), pi-1, 1-pi, x==y, -(x+1), (x+1)*(x+2), (x+1)/(x+2), -(x+1)*y, x^2, -x^2+1, sqrt(2), -sqrt(2), I, -I, 1+I, SR(0.5), SR(-0.5), 1/x, -1/x, exp(-x), x^(y+1)]
for c in C:
    for f in (lambda: R(c), lambda: c*u, lambda: u + c, lambda: u - c, lambda: c*u + v, lambda: u + c*v, lambda: -c*u*v + c):
        try: print(c, '|', f())
        except Exception as e: print(c, '|', type(e).__name__)
x, y, z = var('x y z')
for nm in ('x,y', 'y,z'):
    R = SR[nm]; g = R.gens(); w = g[0]
    for e in (x, pi*x, x+y, x*y+1, z, sin(x), 1/x, x^2, x^z, SR(2), x == 1, x < 1, 0.5*x, 1/3):
        p = R(e); print(nm, e, '|', p, parent(p) is R, p.degree(), p(2, 3), p.constant_coefficient(), e in R, '|', e + w, parent(e + w) is R, w*e, (w*e).degree(), (e == w, w == e), (e*w + 1).coefficients(), parent(e/w))
# texts with comments; decimals have no value over Z/n
for s in ('x^2/3 # test', 'x # y\n', '# x', '(x # a\n + y)', 'x + 1 #'):
    for R in (GF(5)['x,y'], QQ['x,y']):
        try: print(repr(s), R(s))
        except Exception as e: print(repr(s), type(e).__name__)
for R in (Zmod(6)['x,y'], Zmod(4)['x,y'], GF(5)['x,y']):
    for e in (x == 1.2*y, x == 2.0*y, 1.2*y, 2.0*y, x == 0.5):
        try: print(R.base_ring(), e, R(e))
        except Exception as E: print(R.base_ring(), e, type(E).__name__)
