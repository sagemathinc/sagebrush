# Integrals: the bounds and options, parameters, assumed values, and numerical values.
import warnings; warnings.formatwarning = lambda m, c, *a, **k: f"{c.__name__}: {m}\n"
def row(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__)
    forget()

var('x y t a b')
f = function('f')
# the bounds by keyword, for the function, the method and vectors
row('both', lambda: integral(x^2, x, a=0, b=1))
row('second', lambda: integral(x^2, x, 0, b=1))
row('variable', lambda: integrate(sin(x), v=x, a=0, b=pi))
row('tuple by name', lambda: integral(x^2, v=(x, 0, 1)))
row('tuple of one', lambda: integral(x^2, (x,)))
row('method', lambda: (x^2).integral(x, a=0, b=1))
row('method 2', lambda: (x^2).integrate(x, 0, b=1))
row('parameter', lambda: integral(x*y, x, a=0, b=y))
row('constant', lambda: (integral(5, x, a=0, b=2), integral(y, x, a=0, b=2)))
row('divergent', lambda: integral(1/x, x, a=1, b=oo))
row('vector', lambda: integral(vector([x, x^2]), x, a=0, b=1))
row('vector method', lambda: vector([x, x^2]).integral(x, a=0, b=1))
row('hold', lambda: integral(x^2, x, a=0, b=1, hold=True))
row('none', lambda: integral(x^2, x, a=None, b=None))
row('positional', lambda: (integral(x^2, x, 0, 1), integral(x^2, (x, 0, 1)), integral(x^2, x, 0, 1, 'maxima'), integral(x^2, x, 0, 1, None)))
row('algorithms', lambda: [integral(x^2, x, algorithm=s) for s in (None, 'maxima', 'sympy')])
# what is refused
row('only a', lambda: integral(x^2, x, a=0))
row('only b', lambda: integral(x^2, x, b=0))
row('only a, method', lambda: (x^2).integral(x, 0))
row('b is None', lambda: integral(x^2, x, 0, None))
row('a twice', lambda: integral(x^2, x, 0, a=1))
row('b twice', lambda: integral(x^2, x, 0, 1, b=2))
row('tuple and bounds', lambda: integral(x^2, (x, 0, 1), a=0, b=1))
row('tuple of two', lambda: integral(x^2, (0, 1)))
row('tuple of four', lambda: integral(x^2, (x, 0, 1, 2)))
row('unknown keyword', lambda: integral(x^2, x, foo=1))
row('unknown keyword, method', lambda: (x^2).integral(x, foo=1))
row('unknown keyword, vector', lambda: integral(vector([x, x^2]), x, foo=1))
row('unknown algorithm', lambda: integral(x^2, x, algorithm='nonsense'))
row('unknown algorithm, definite', lambda: integral(x^2, x, 0, 1, algorithm='nonsense'))
row('polynomial', lambda: integral(PolynomialRing(QQ, 'w')([0, 0, 1]), foo=1))

# derivatives of unevaluated calls
F = integral(f(x, y), x)
row('by a parameter', lambda: F.diff(y))
row('twice', lambda: F.diff(y, 2))
row('mixed', lambda: (F.diff(y, x), F.diff(x, y), F.diff(x)))
row('absent', lambda: (integral(f(x), x).diff(y), binomial(x, t).diff(y)))
row('factor', lambda: integral(sqrt(1 + y*x^4 + x^7), x).diff(y))
row('chain', lambda: integral(sqrt(1 + y^2*x^4 + x^7), x).diff(y))
row('binomial', lambda: (diff(binomial(x, t), x), diff(binomial(x, t), t), diff(binomial(x, t), x, 2), diff(binomial(x, t), x, t)))
row('binomial, chain', lambda: (diff(binomial(x^2, t), x), diff(binomial(2*x, x), x), diff(binomial(5, x), x)))
row('binomial, integer', lambda: diff(binomial(x, 2), x))

# an assumed value of a parameter where the general answer has none
def under(r, g):
    assume(r)
    return g()
row('a == -1', lambda: under(a == -1, lambda: (integral(x^a, x), integral((x + 1)^a, x))))
row('-1 == a', lambda: under(-1 == a, lambda: integral(x^a, x)))
row('a == 1', lambda: under(a == 1, lambda: integral(1/x^a, x)))
row('a == 0', lambda: under(a == 0, lambda: integral(1/(x^2 + a^2), x)))
row('a == b', lambda: under(a == b, lambda: bool(integral(sin(a*x)*sin(b*x), x) == x/2 - sin(2*b*x)/(4*b))))
def under2(r, s, g):
    assume(r, s)
    return g()
row('a == b == 0', lambda: under2(a == b, b == 0, lambda: integral(x^a + x^b, x)))
row('a limit', lambda: under(a == 0, lambda: limit(a^x, x=oo)))
row('a == 2', lambda: under(a == 2, lambda: (integral(a*x, x), integral(x^a, x), integral(exp(a*x), x, 0, 1))))

# products of sines and cosines
def value(e, at=0.7):
    return '%.12g' % e.subs({x: at})
row('sin(5x)^4 cos(x)^2', lambda: value(integral(sin(5*x)^4*cos(x)^2, x)))
row('cos(6x)^4 sin(x)^2', lambda: value(integral(cos(6*x)^4*sin(x)^2, x)))
row('over a period', lambda: integral(sin(5*x)^4*cos(x)^2, x, 0, pi))
row('a phase', lambda: integral(sin(x)*sin(x + b), x))

# numerical_integral with 0/0 or log(0) at the midpoint, and without a value on a half
row('0/0', lambda: [numerical_integral(g, -1, 1)[0] for g in (sin(x)/x, (exp(x) - 1)/x, (1 - cos(x))/x^2)])
row('log(0)', lambda: (numerical_integral(log(x^2), -1, 1)[0], numerical_integral(log(abs(x)), -1, 1)))
row('no value', lambda: (numerical_integral(log(x), -1, 1), numerical_integral(sqrt(x), -1, 1)))
row('off the midpoint', lambda: numerical_integral(sin(x)/x, -1, 2))

# N of integrals without a closed form here: peaks, singular ends, a constant
def near(e, digits=11):
    return ('%%.%dg' % digits) % N(e)
row('peak', lambda: near(integral(exp(-(x - 50)^2)*cos(x/100), x, -oo, oo)))
row('singular end', lambda: [near(integral(g, x, 0, 1)) for g in (1/sqrt(1 - x^4), 1/sqrt(1 - x^3), x^(-1/2)/(1 + x^4)^(1/2))])
row('smooth', lambda: near(integral(sqrt(1 + x^4), x, 0, 1)))
row('tail', lambda: near(integral(exp(-x^4), x, 0, oo)))
G = integral(sqrt(a + x^4), x, 0, 1)
row('substituted', lambda: near(G.subs(a=2)))

# the variable and the bounds: neither left out, nor None, nor completed for a function
row('None', lambda: integral(x^2, None, 0, 1))
row('None in a tuple', lambda: integral(x^2, (None, 0, 1)))
row('None alone', lambda: integral(x^2, None))
row('no variable', lambda: integral(x^2, a=0, b=1))
g(x) = x^2
row('function', lambda: (g.integral(x, 0, 1), g.integral((x, 0, 1)), g.integral(x, 0, 1, algorithm='maxima'), g.integral(x, None, None)))
row('function, one bound by keyword', lambda: g.integral(x, 0, b=1))
row('function, algorithm by position', lambda: g.integral(x, 0, 1, 'maxima'))
row('function, hold by position', lambda: g.integral(x, 0, 1, None, True))
# algorithm: hold does nothing beside it, its error comes after the bounds'
row('maxima and hold', lambda: (integral(x^2, x, 0, 1, 'maxima', True), integral(x^2, x, 0, 1, 'sympy', True), integral(x^2, x, algorithm='maxima', hold=True)))
row('maxima and hold, divergent', lambda: integral(1/x, x, 0, 1, 'maxima', True))
row('None and hold', lambda: integral(x^2, x, 0, 1, None, True))
row('fricas', lambda: integral(x^2, x, 0, 1, 'fricas'))
row('a list', lambda: integral(x^2, x, 0, 1, []))
row('one bound, unknown algorithm', lambda: integral(x^2, x, a=0, algorithm='nonsense'))
row('tuple of two, unknown algorithm', lambda: integral(x^2, (x, 0), algorithm='nonsense'))
row('two bounds, unknown algorithm', lambda: integral(x^2, (x, 0), 0, 1, algorithm='nonsense'))

# assumed equalities in any order and form, and between bounds
def given(rs, g):
    assume(*rs)
    return g()
var('c')
row('a == b, b == -1', lambda: given([a == b, b == -1], lambda: (integral(x^a, x), integral(x^a + x^b, x))))
row('b == -1, a == b', lambda: given([b == -1, a == b], lambda: (integral(x^a, x), integral(x^a + x^b, x))))
row('three', lambda: given([b == c, c == -1, a == b], lambda: integral(x^a, x)))
for r in (a + 1 == 0, 0 == a + 1, 2*a == -2, a == -1.0):
    row(r, lambda: given([r], lambda: (integral(x^a, x), integral(x^a, x, 1, 2))))
row('a + b == -1', lambda: given([a + b == -1], lambda: integral(x^(a + b), x)))
row('2*a + 1', lambda: given([a == -1], lambda: integral(x^(2*a + 1), x)))
row('bounds', lambda: given([a == -1], lambda: (integral(x^a, x, a=1, b=2), integral(c*x^a, x, 1, 2))))
row('bounds, divergent', lambda: given([a == -1], lambda: integral(x^a, x, 0, 1)))
row('bounds, divergent with a factor', lambda: given([a == -1], lambda: integral(c*x^a, x, 0, 1)))
row('other parameters', lambda: given([a == -1, c == 3], lambda: integral(c*x^a, x)))
H = given([a == 2], lambda: integral(x^a, x, 0, 1)); forget()
row('used after forget()', lambda: near(H.subs(a=3)))

# N with a peak or a dip on a background, tails, and constants
row('on a background', lambda: [near(integral(e, x, 0, 1, hold=True), 10) for e in (2 + exp(-(10000*x - 5000)^4), 2 - exp(-(10000*x - 5000)^4), exp(-(10000*x - 5000)^4), 5 + cos(x) + exp(-(10000*x - 5000)^4))])
row('a tail', lambda: [near(integral(e, x, 1, oo, hold=True), 9) for e in (1/(1 + x^2), 1/(1 + x^2) + 1/(1 + (30*(x - 3))^2))])
row('constants', lambda: [N(integral(e, x, 0, oo, hold=True)) for e in (0, 2, -2)] + [N(integral(2, x, 0, 3, hold=True))])

# equalities that decide a parameter only together, or with it on both sides
def both(rs, g):
    # (the two orders; the same answer twice is shown once)
    out = []
    for q in (rs, rs[::-1]):
        forget()
        out.append(given(q, g))
    return out[0] if str(out[0]) == str(out[1]) else out
row('a == 1 - a', lambda: [given([r], lambda: (integral(1/x^(2*a), x), integral(1/x^(2*a), x, 1, 2))) for r in (a == 1 - a, 1 - a == a)])
row('a + b == 1, a == b', lambda: both([a + b == 1, a == b], lambda: (integral(x^(a - b - 1), x), integral(x^(a + b - 2), x))))
row('sines', lambda: both([a + b == 1, a == b], lambda: integral(sin(a*x)*sin(b*x), x)))
row('b == a', lambda: both([a + b == 1, b == a], lambda: integral(x^(a - b - 1), x)))
row('a - b == 3, a + b == 1', lambda: both([a - b == 3, a + b == 1], lambda: (integral(x^(a - b - 4), x), integral(x^(a + b - 2), x))))
row('cancelling', lambda: given([a + b == b - 1], lambda: integral(x^a, x)))
row('three parameters', lambda: both([a + b + c == 0, a - b == 1, b == c], lambda: [integral(x^(e - 1), x) for e in (a - b - 1, a + b + c, b - c)]))
row('a*b == 1, a == b', lambda: both([a*b == 1, a == b], lambda: (integral(x^(a - b - 1), x), integral(x^(a*b - 2), x))))
row('a^2 == 2*a + 1', lambda: given([a^2 == 2*a + 1], lambda: integral(x^(a^2 - 2*a - 2), x)))
row('a^2 + b^2 == 1', lambda: given([a^2 + b^2 == 1], lambda: integral(x^(a^2 + b^2 - 2), x)))
row('a^2 == 4, a + b == 1', lambda: both([a^2 == 4, a + b == 1], lambda: integral(x^(a + b - 2), x)))
row('sin(a) == 0', lambda: given([sin(a) == 0], lambda: integral(x^(sin(a) - 1), x)))
