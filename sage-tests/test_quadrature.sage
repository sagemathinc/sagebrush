# Embedded rules, the roundoff floor, and a capped adaptive run.
def row(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, str(e))

row('constant', lambda: numerical_integral(7, [-2, 1]))
row('floor', lambda: integral_numerical(x, 3, -1))
for k in range(1, 7):
    row(k, lambda: numerical_integral(sqrt(x), 0, 4, rule=k, max_points=1))
row('split', lambda: numerical_integral(sqrt(x), 0, 4, max_points=3))
row('adaptive', lambda: numerical_integral(sqrt(x), 0, 4))
row('power', lambda: numerical_integral(exp(-x^64), 0, 1.125))
row('half line', lambda: numerical_integral(exp(-x), 0, oo))
row('parameters', lambda: numerical_integral(lambda t, p: t*p[0], 0, 1, params=[5]))

# Count distinct evaluations, including those saved across Patterson rules.
def patterson(n):
    points = []
    def sample(t):
        points.append(t)
        return t^n
    result = numerical_integral(sample, 0, 1, algorithm='qng')
    return len(points), len(set(points)), result

for n in [2, 70, 150]:
    row(n, lambda: patterson(n))
row('exhausted', lambda: numerical_integral(sqrt(x), 0, 4, algorithm='qng', eps_abs=0, eps_rel=1e-11))

from sage.calculus.calculus import nintegral
row('smooth', lambda: nintegral(x^3, x, 0, 1))
row('endpoint', lambda: log(x).nintegral(x, 0, 1))
row('subintervals', lambda: nintegral(sqrt(x), x, 0, 1, maximum_num_subintervals=2))
row('tolerance', lambda: nintegral(x^2, x, 0, 2, 1e-16))
row('held', lambda: float(N(integrate(sin(sin(x)), x, 0, 2))))
row('oscillation', lambda: N(integrate(sin(x^2)/x^2, x, 2, oo)))
row('moment', lambda: '%.12g' % N(integrate(exp(-x^2)*log(x), x, 2, 6)))

def evaluations():
    import math
    calls = []
    def wave(t):
        calls.append(t)
        return math.sin(100000*t)
    numerical_integral(wave, 0, 1)
    return len(calls)

row('default subdivisions', evaluations)

def unmet_tolerance():
    import warnings
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        result = numerical_integral(sin(100000*x), 0, 1, eps_abs=1e-10, eps_rel=1e-10)
        return result, len(caught)

row('unmet tolerance', unmet_tolerance)
row('nested', lambda: numerical_integral(lambda u: numerical_integral(lambda t: t+u, 0, u)[0], 0, 1))
row('divergence', lambda: nintegral(x^(-2), x, 0, 1))
row('log pole', lambda: nintegral(1/x, x, 0, 1, maximum_num_subintervals=10))

# Signature, option validation and shortcuts.
row('positional', lambda: numerical_integral(sqrt(x), 0, 1, 'qag', 1))
row('keyword', lambda: numerical_integral(func=x, a=[2, 4], b=0))
row('integral f', lambda: numerical_integral(f=x, a=1, b=3))
row('algorithm', lambda: numerical_integral(x, 0, 1, 3))
row('trivial', lambda: (numerical_integral(x, 1, 1, algorithm='bad'),
                        numerical_integral(3, 0, 1, algorithm='bad')))
row('points', lambda: numerical_integral(x, 0, 1, max_points=None))
row('unsigned', lambda: numerical_integral(x, 0, 1, max_points=-1))
row('rule type', lambda: numerical_integral(x, 0, 1, rule='1'))
row('rule range', lambda: numerical_integral(x, 0, 1, rule=2^32))
row('tolerance type', lambda: numerical_integral(x, 0, 1, eps_abs='0'))
row('missing params', lambda: numerical_integral(lambda t, c=1: t*c, 0, 1))
row('builtin', lambda: numerical_integral(sin, 0, pi))
row('qags', lambda: numerical_integral(sqrt(x), 0, 1, algorithm='qags'))
row('workspace', lambda: (numerical_integral(sqrt(x), 0, 1, 'qags', 3),
                          numerical_integral(exp(-x), 0, oo, max_points=3)))
row('backwards', lambda: numerical_integral(exp(-x), oo, 0))
row('midpoint', lambda: numerical_integral(1/x^2, -1, 1))
row('domain', lambda: numerical_integral(sqrt(x), -1, 1))
row('maximum', lambda: numerical_integral(max_symbolic(x, 1-x), 0, 1))

def invalid_count():
    try:
        return nintegral(x, x, 0, 1, maximum_num_subintervals=1.5)
    except TypeError:
        return 'TypeError'

row('fractional count', invalid_count)
row('threshold', lambda: nintegral(x, x, 0, 1, 1.1102230246251565e-14))
row('last split', lambda: nintegral(abs(x), x, -1, 1, maximum_num_subintervals=2))
row('inverse root', lambda: nintegral(1/sqrt(x), x, 0, 1))
row('fourth root', lambda: nintegral(x^(1/4), x, 0, 1))
row('interior pole', lambda: nintegral(1/x, x, -1, 1))
row('variable', lambda: nintegral(x^2, 'x', 0, 1))

# Held integrals and declared arguments, including an unused argument.
row('Fresnel', lambda: (N(integrate(cos(x^2), x, 0, oo)), N(integrate(sin(x^2), x, 0, oo))))
g(y, x) = 10*y+x
h(x, y) = y
row('argument order', lambda: numerical_integral(g, 0, 1, params=[3]))
row('unused argument', lambda: numerical_integral(h, 0, 1, params=[3]))
row('arity', lambda: numerical_integral(h, 0, 1))
singular = 1/sqrt(abs(x-1/7))
row('interior', lambda: numerical_integral(singular, 0, 1, 'qags', eps_abs=0, eps_rel=1e-8))
row('interior count', lambda: singular.nintegral(x, 0, 1))
ends = x^(-2/3) + (1-x)^(-1/3)
row('two ends', lambda: nintegral(ends, x, 0, 1, maximum_num_subintervals=16))
row('limited qags', lambda: numerical_integral(ends, 0, 1, 'qags', 17, eps_abs=0, eps_rel=1e-8))
row('infinite singular', lambda: numerical_integral(exp(-x)/sqrt(x), 0, oo))
held = integrate(sin(sin(x)), x, 0, 2)
row('held precision', lambda: (N(held, 100), N(held, digits=10), N(held+1)))
row('nested maximum', lambda: numerical_integral(1+max_symbolic(0, x), -1, 2))
row('text', lambda: numerical_integral('3', 0, 1))
row('rational tolerance', lambda: nintegral(x, x, 0, 1, desired_relative_error='1/1000'))
row('float infinity', lambda: numerical_integral(1/(1+x^2), 0, float('inf')))

# A double can have a plausible magnitude and still have lost most of
# its significant digits. Require the requested field and value, or a
# refusal naming this integral and the requested precision.
def moment_value(m, bits, check, digits=None):
    try:
        value = N(m, bits) if digits is None else N(m, digits=digits)
    except NotImplementedError as e:
        return str(e) == 'cannot evaluate %s at %s bits' % (m, bits)
    return value.prec() == bits and check(value)

moment = integrate(exp(-x^2)*log(x), x, 4, 5)
row('moment machine', lambda: (N(moment), N(moment, prec=53)))
row('moment bits', lambda: moment_value(moment, 100, lambda v: str(v) == '1.9331663603428459630828811847e-8'))
row('moment digits', lambda: moment_value(moment, 103, lambda v: str(v) == '1.93316636034284596308264452642e-8', digits=30))
row('moment bounds', lambda: moment_value(integrate(exp(-x^2)*log(x), x, 4, 4+1/10^30),
                                          200, lambda v: 1.56e-37 < v < 1.57e-37))
row('gamma moment', lambda: moment_value(integrate(x^(1/3)*exp(-x), x, 25, 26),
                                         64, lambda v: str(v) == '2.58114585383594163e-11'))
row('erfc tail', lambda: moment_value(integrate(erfc(x), x, 4, oo),
                                     200, lambda v: str(v) == '1.8221417582127159331121240489923871502472057990644499793565e-9'))
row('oscillatory tail', lambda: moment_value(integrate(sin(x^2)/x^2, x, 2, oo),
                                            103, lambda v: str(v) == '-0.0480100352048966202113852159059', digits=30))
row('tail cancellation', lambda: moment_value(integrate(exp(-x^2)*log(x), x, 9, 11),
                                             137, lambda v: 0 < v < 1e-35, digits=40))

# Sage leaves this half-line integral unevaluated and returns a machine float.
# (8 digits: its later ones are not the integral's)
row('held Gaussian tail', lambda: '%.8g' % N(integrate(exp(-x^2)*log(x), x, 4, oo), prec=100))
