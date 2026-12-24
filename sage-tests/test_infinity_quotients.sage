# A finite expression over an infinity is 0, whatever the direction; powers of an infinity; arccosh and arctanh in CDF
# and of a Python complex number at the infinities.
y = var('y')
O = [('oo', SR(oo)), ('-oo', -SR(oo)), ('(pi-4)*oo', (pi - 4)*SR(oo)), ('(sqrt(2)-2)*oo', (sqrt(2) - 2)*SR(oo)), ('I*oo', I*SR(oo)), ('(1+I)*oo', (1 + I)*SR(oo))]
for l, z in O:
    print(l, [a/z for a in [SR(2), SR(-1/3), SR(I), SR(1.5), pi, x, sin(x), x + 2, 1 + 1/x]])
    print(l, [z^k for k in [-3, -1, -1/2, -1/3, -5/2]], [f.subs(x=z) for f in [1/x, 1/x^2, 1/(2*x + 3), 5*x^-3 + 2, sqrt(1/x), 1/sqrt(x), cos(1/x), y/(x + 1)]])
z = -SR(oo)
print([z^k for k in [2, 3, 4, 1/2, 1/3, 5/2]], x.subs(x=z)^2, (x^3).subs(x=z), (x^2).subs(x=z))
def parts(w):
    w = complex(w); return tuple('nan' if t != t else 'inf' if abs(t) > 1e300 else '%.12f' % abs(t) for t in (w.real, w.imag)), w.real > 0, w.imag > 0
for f, V in [('arccosh', [(1, oo), (-2, oo), (0, -oo), (1/2, -oo), (oo, oo), (-oo, 0), (oo, 0)]), ('arctanh', [(0, oo), (0, -oo), (1, 0), (-1, 0), (oo, 0), (-oo, 0)])]:
    for a, b in V:
        g = {'arccosh': arccosh, 'arctanh': arctanh}[f]; print(f, a, b, parts(g(CDF(a, b))), parts(g(complex(a, b))))
print(arccosh(CDF(1, oo)), arccosh(complex(1, oo)), [arccosh(SR(CDF(1, oo))), arctanh(SR(CDF(1, oo)))])
