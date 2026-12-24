# A vector over a fraction field of polynomials beside a symbolic number, vector or matrix is over SR, and so is a
# symbolic vector beside a fraction
def show(name, f):
    try: r = f(); print(name, '->', r, '|', r.parent())
    except Exception as e: print(name, '->', type(e).__name__)
var('t0'); X = ZZ['x'].gen(); Y = QQ['x'].gen(); s = vector(SR, [t0, 1]); n = vector(SR, [1, 2]); M = matrix(SR, 2, [t0, 1, 1, 1])
for name, f in (('ZZ', vector([1/X, X])), ('QQ', vector([1/Y, 1])), ('Frac', vector(Y.parent().fraction_field(), [Y, 1])), ('GF(5)', vector([1/GF(5)['x'].gen(), 1]))):
    show(name + ' f + s', lambda: f + s); show(name + ' s + f', lambda: s + f); show(name + ' f - n', lambda: f - n); show(name + ' n - f', lambda: n - f)
    show(name + ' f*s', lambda: f*s); show(name + ' s*f', lambda: s*f); show(name + ' dot', lambda: s.dot_product(f)); show(name + ' each', lambda: f.pairwise_product(s))
    show(name + ' f*t0', lambda: f*t0); show(name + ' t0*f', lambda: t0*f); show(name + ' f/t0', lambda: f/t0); show(name + ' f*pi', lambda: f*pi)
    show(name + ' f*SR(2)', lambda: f*SR(2)); show(name + ' f/SR(0)', lambda: f/SR(0)); show(name + ' f + s of 3', lambda: f + vector(SR, [1, 2, 3]))
    show(name + ' M*f', lambda: M*f); show(name + ' f*M', lambda: f*M)
for name, q in (('1/X', 1/X), ('1/Y', 1/Y), ('Y/1', Y/Y^0), ('GF(5)', 1/GF(5)['x'].gen())):
    show('n*' + name, lambda: n*q); show(name + '*n', lambda: q*n); show('s/' + name, lambda: s/q)
u = QQ[['x']].gen(); show('series', lambda: vector([u, 1]) + s)
f, s = vector([1/Y, 1, 2]), vector(SR, [t0, 1, 3]); show('cross', lambda: f.cross_product(s)); show('cross', lambda: s.cross_product(f)); show('dot, sizes', lambda: s.dot_product(f[:2]))
# a vector of polynomials beside a fraction is not symbolic: fractions cancel, and another variable is refused
t = QQ['t'].gen(); u = QQ['u'].gen(); z = ZZ['z'].gen()
for name, v, q in (('t', vector([t^2-1, t-1]), 1/(t-1)), ('z', vector([z^2-1, z-1]), 1/(z-1)), ('u', vector([u, 1]), 1/t), ('0', vector([t, 0]), 1/t)):
    for w in (lambda: v*q, lambda: q*v, lambda: v/q, lambda: v/(1/q)):
        try: a = w()[0]; print(name, w(), a.numerator(), a.denominator(), a.numerator()(3))
        except Exception as e: print(name, type(e).__name__)
