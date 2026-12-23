# Texts and symbolic expressions as polynomials whose coefficients are intervals, polynomials, series, p-adic numbers
# or expressions. The terms are printed as a dictionary.
import warnings; warnings.formatwarning = lambda m, c, *a, **k: f"{c.__name__}: {m}\n"

def show(label, f):
    try:
        v = f()
        print(label, '=>', v if isinstance(v, bool) else sorted((tuple(e), str(c)) for e, c in v.dict().items()))
    except (TypeError, ValueError, ArithmeticError, NotImplementedError) as e:
        print(label, '=>', type(e).__name__)

z = polygen(QQ, 'z')
bases = (('SR', SR), ('RIF', RIF), ('QQ[t]', QQ['t']), ('ZZ[t]', ZZ['t']), ('GF(5)[t]', GF(5)['t']), ('Q(sqrt 2)', QQ['z'].quotient(z^2 - 2)),
         ('Q5', Qp(5)), ('QQ[[w]]', QQ[['w']]), ('QQ(t)', Frac(QQ['t'])))
texts = ('x/2', 'x+y', '(1/2)^-2', '1/2', '7/7', 'x/7', 'x*y/6', 'x/3*3', 'x/2*2', '(x\n+y)', '1_0', '2^-1', 'x^12/12', '-x^2', 'x/2/2', '1/3+x+1/3', 'x-1/2-y',
         '3-2-1', '(x+1)^3/2', '2/4*x', '0x10*x', '  x ', 'x**2', '2^3^2', '-2^2', '2*x^2*3', '0*x/5', 'x*5/5',
         'x^-1', '1/x', 'x^2.5', 'x^1e1000000000', '1.5/x', 'I*x', 'z', '1/0', 'x/0', '0^-1', 'x if 1 else y')
for name, B in bases:
    R = PolynomialRing(B, 'x,y')
    for t in texts:
        show(name + ' ' + repr(t), lambda: R(t))
    for t in ('4^0.5', '2^1.0', '0.5+0.5', '1.0'):
        show(name + ' ' + repr(t), lambda: R(t))
x, y = var('x y')
for name, B in bases[1:]:
    R = PolynomialRing(B, 'x,y')
    for label, e in (('x/2', x/2), ('3', SR(3)), ('x == y', x == y), ('x < y', x < y), ('4*(x + 1/2)*(x - 1/2)', 4*(x + 1/2)*(x - 1/2)), ('1/x', 1/x), ('x*(y + 1)^2', x*(y + 1)^2), ('sin(x)', sin(x))):
        show(name + ' of ' + label, lambda: R(e))
for e in (x/2, SR(3), x < y, x == y, 0.1*x, pi*x, 1/x, sin(x)):
    print(e, e in PolynomialRing(SR, 'x,y'))
for e in (x/2, SR(3), 0.1*x, pi*x, sqrt(2)*x, 1/x):
    print(e, e in PolynomialRing(RIF, 'x,y'))
