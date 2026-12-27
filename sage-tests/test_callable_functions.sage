# Functions of callable expressions f(x) = ... keep the arguments: sin(f)(3) puts 3 for x, never for another variable.
def row(name, f):
    try:
        r = str(f())
    except Exception as e:
        r = type(e).__name__
    print(name, '=>', r)

var('a t x y z')
f(x) = a*x
g(x, y) = a*x*y
h(y) = y + a
n(t, x) = t - x*a
u(y, x) = x - y
w(x, z) = z*x
c(x) = 1/4

for name, F in (('sin', sin), ('cos', cos), ('tan', tan), ('exp', exp), ('log', log), ('sqrt', sqrt), ('abs', abs), ('gamma', gamma), ('arctan', arctan), ('sinh', sinh), ('arcsinh', arcsinh), ('factorial', factorial), ('log_gamma', log_gamma), ('zeta', zeta)):
    row(name + '(f)', lambda: F(f))
    row('parent', lambda: parent(F(f)))
    row(name + '(f)(3)', lambda: F(f)(3))
    row(name + '(g)(2, 3)', lambda: F(g)(2, 3))
    row(name + '(g)(2)', lambda: F(g)(2))
    row(name + '(h)(1/2)', lambda: F(h)(1/2))
    row(name + '(n)(1, 2)', lambda: F(n)(1, 2))
    row(name + '(c)', lambda: F(c))

for s in ('f + g', 'f + h', 'h + f', 'f*n', 'g - n', 'n/g', 'g + u', 'u + g', 'w - g', 'g*w', 'f^h', 'h^f', '2^f', 'e^f', 'x^f', '(1/2)^g', 'f^2', '~f', '-f', '+f', 'f == 1', 'f == h', 'f < g', 'f != f', 'x + f', 'f/x', 'sin(f) + h', 'sin(cos(f))', 'sin(f)*x', 'log(f, 2)', 'log(f, 10)', 'binomial(f, 2)', 'binomial(f, a)', 'sin(f).diff(x)', 'sin(f).integral(x)', 'diff(exp(f), x, 2)', 'vector([1, f])', 'vector([f, g])', 'vector([f, 1/2, x])', 'vector([1, f])*2', 'symbolic_expression(f)', 'symbolic_expression([f, 1])', 'symbolic_expression(sin(g))'):
    v = sage_eval(s, globals())
    row(s, lambda: v)
    row('  parent', lambda: parent(v))
    row('  (3)', lambda: v(3))
    row('  (3, 5)', lambda: v(3, 5))

row('arguments', lambda: (sin(f).arguments(), sin(g).args(), sin(g).number_of_arguments()))
row('bool', lambda: (bool(f == f), bool(f == g), bool(f == a*x), bool(f), bool(f - f), f in [g, f]))
row('apply_map', lambda: matrix([[f, g], [f, f]]).apply_map(sin)[0, 0](3))
row('vector', lambda: vector([1, f])(3))
row('dot', lambda: vector([1, f]).dot_product(vector([2, x])))
row('function', lambda: sin(f).function(a)(3))
row('solve', lambda: solve(f == 1, x)[0])
row('solve', lambda: solve([f == 1, h == 2], x, y)[0][:2])
row('latex', lambda: latex(sin(f)))
row('subs', lambda: sin(f).subs(a=2))
p(x) = sin(f)
row('p', lambda: (p, p(2)))
q(a) = exp(f)
row('q', lambda: (q, q(2)))
row('find_root', lambda: bool(abs(find_root(cos(f.subs(a=1)) == 0, 1, 2) - pi/2) < 1e-10))
row('limit', lambda: limit(sin(f)/x, x=0))
