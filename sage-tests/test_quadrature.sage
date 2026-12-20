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
row('nested', lambda: numerical_integral(lambda u: numerical_integral(lambda t: t+u, 0, u)[0], 0, 1))
row('divergence', lambda: nintegral(x^(-2), x, 0, 1))
row('log pole', lambda: nintegral(1/x, x, 0, 1, maximum_num_subintervals=10))
