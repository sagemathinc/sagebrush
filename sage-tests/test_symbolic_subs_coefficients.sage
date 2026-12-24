# Substitution, coefficients, Taylor expansions and canonical radicals of symbolic
# expressions (part of #2896, #3029)
def show(label, f):
    try:
        r = f()
        print(label, "|", r)
    except Exception as e:
        print(label, "| ERR", type(e).__name__)

x, y, a = var('x, y, a')
show("radical", lambda: [sqrt(-x).canonicalize_radical().subs(x=t) for t in [-1, -4, 4]])
show("radicals", lambda: [f.canonicalize_radical() for f in [sqrt(x^2), sqrt(-2*x), sqrt(-x)*sqrt(x), sqrt(x^2 - 2*x + 1)]])
show("larger pattern first", lambda: (x + 1).subs({x + 1: y, x: 1}))
show("simultaneous", lambda: (x + 2*y).subs({x: y, y: x}))
show("sin(x) pattern", lambda: (sin(x)^2 + x).subs({sin(x): y}))
show("duplicates", lambda: x.subs({x: 1}, x=2))
show("an inequality", lambda: x.subs(x > 1))
show("None", lambda: x.subs(None))
show("rational power", lambda: (x + 1).coefficient(x, QQ(1)/2))
show("fractional powers", lambda: [(3*sqrt(x) + x^(3/2)).coefficient(x, QQ(k)/2) for k in [0, 1, 2, 3]])
show("negative powers", lambda: ((1/x).coefficients(x), (2/x^2 + x).coefficients(x)))
show("symbolic power", lambda: (3*x^a + x).coefficient(x, a))
show("of sin(x)", lambda: ((sin(x) + 1).coefficient(sin(x)), (y*sin(x)^2).coefficient(sin(x), 2)))
show("of zero", lambda: SR(0).coefficients(x))
show("order 0", lambda: (taylor(x, x, 0, 0), taylor(cos(x), x, 0, 0), taylor(exp(x), x, 1, 0)))
show("at infinity", lambda: (taylor(1/x, x, oo, 1), taylor(x/(x + 1), x, oo, 2)))
show("two variables", lambda: (taylor(x + y, (x, 0), (y, 0), 1), taylor(exp(x + y), (x, 0), (y, 0), 1)))
show("a rational order", lambda: taylor(exp(x), x, 0, 3/2))
show("diff 0 times", lambda: (diff(1, 0), diff(x^2, x, 0), diff(5, x)))
assume(x, 'rational')
show("rational solutions", lambda: ([s for s in solve(x == pi, x)], [s for s in solve(x == 1/2, x)]))
forget()

# the coefficient of a product: all its factors, each to the same power; an exponent or an order given as a real
def shown(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__
var('x y z a')
print([(2*x*y*z + x*y + x^2*y).coefficient(x*y), (x^2*y).coefficient(x*y), (7*x^2*y^3*z).coefficient(x^2*y^3), (x*y).coefficient(2*x), (-x*y).coefficient(x*y)])
print([(x/y).coefficient(x/y), (x*sin(x)*y).coefficient(x*sin(x)), (sqrt(2)*x*y).coefficient(sqrt(2)*x), (x*y*z).coefficient(x*z), (x + 5).coefficient(5)])
print([(3*x^2 + 1).coefficient(x, 2.0), (3*sqrt(x) + 1).coefficient(x, 0.5), shown(lambda: (x + 1).coefficient(x, 'a'))])
print([(x/(x + 1)).coefficients(x), (x^2/(x + 1) + x).coefficients(x), (x*e^x + x).coefficients(x), (x*sin(x) + x + 1).coefficients(x)])
print([taylor(sin(x), x, 0, 3.0), sin(x).taylor(x, 0, RDF(3)), taylor(sin(x)*y, (x, 0), (y, 0), 3.0), shown(lambda: taylor(sin(x), x, 0, 3.5))])
print([continued_fraction(0.1 + 0), continued_fraction(RR(10^-20) + 0).value(), shown(lambda: srange(None)), shown(lambda: srange(1, 3, 'a')), shown(lambda: [None..3])])

# real exponents, by value
x, y = SR.var('x y')
print((3*x^2.0 + x).coefficient(x, 2), (3*x^2.0 + x).coefficient(x, 2.0), (x^0.5).coefficient(x, 0.5), (x + x^1.5).coefficient(x, 3/2))
print((x^1.0).coefficient(x), (x^(1/10)).coefficient(x, 0.1), (x^0.5).coefficient(x, 1/2), (x^2.0 + x).coefficient(x, 3))

# the sign of a radical is not moved past a reciprocal or into another radical
for f in (sqrt(-1/x)*sqrt(x), log(-1/x) + log(x), sqrt(-y/x)*sqrt(x/y), sqrt(-1/(x + 1))*sqrt(x + 1), sqrt(-sqrt(-x)), sqrt(-log(-x)),
          log(-sqrt(-x)), sqrt(-sqrt(1 - x)), sqrt(-x*sqrt(-y)), sqrt(-(-x)^(1/3)), sqrt(-sqrt(x)), sqrt(-1/x), sqrt(-x)):
    print(f.canonicalize_radical())

# taylor at infinity in several variables, and a repeated variable
print(taylor(x*y, (x, oo), (y, 0), 2), taylor(1/x + y, (x, oo), (y, 0), 2))
try:
    print(taylor(sin(x), (x, 0), (x, 1), 2))
except ValueError:
    print("ValueError")
