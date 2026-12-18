# Symbolic expressions: building, simplifying, expanding, substituting,
# solving.  Starter rows.

#@ build var-declare
var('a b c')
(a + b)^2
#@ build var-function
var('a')
f(t) = t^2 + 1
(f, f(3), f(a))
#@ build sr-constants
(pi + e, I^2, golden_ratio^2 - golden_ratio, euler_gamma > 0)
#@ build sr-sqrt-simplify
(sqrt(8), sqrt(12)/sqrt(3), sqrt(-4), 8^(1/3))
#@ build sr-rational-power
(4^(3/2), (-8)^(1/3), 2^(1/2) * 2^(1/2))
#@ build sr-exact-trig
(sin(pi/6), cos(pi/4), tan(pi/3), sin(pi))
#@ build sr-exact-log-exp
(log(e^3), exp(log(5)), log(8, 2), log(100, 10))
#@ build sr-infinity
(oo + 1, -oo, 1/oo, oo > 10^100)
#@ build sr-infinity-indeterminate
oo - oo
#@ build sr-division-by-zero
1/x - 1/x + 1/0
#@ expand expand-binomial
expand((x + 1)^5)
#@ expand expand-product
expand((x - 1)*(x^2 + x + 1))
#@ expand expand-trig
sin(2*x).expand_trig()
#@ expand expand-log
var('y')
log(x^2*y).expand_log()
#@ factor factor-poly-sr
factor(x^4 - 1)
#@ factor factor-multivar-sr
var('y')
factor(x^2 - y^2)
#@ factor factor-rational-function
factor((x^2 - 1)/(x^2 + 2*x + 1))
#@ simplify simplify-rational
((x^2 - 1)/(x - 1)).simplify_rational()
#@ simplify simplify-full
(sin(x)^2 + cos(x)^2).simplify_full()
#@ simplify simplify-trig
(sin(x)^4 - cos(x)^4).simplify_trig()
#@ simplify simplify-log
var('y')
(log(x) + log(y)).simplify_log()
#@ simplify full-simplify-sqrt
sqrt(x^2).simplify()
#@ simplify canonicalize-radical
sqrt(x^2).canonicalize_radical()
#@ simplify combine
var('y')
(x/2 + y/2).combine()
#@ simplify partial-fraction
(1/(x^2 - 1)).partial_fraction()
#@ simplify collect
var('y')
(x*y + 2*x + y^2*x).collect(x)
#@ substitute subs-dict
var('y')
(x^2 + y).subs({x: 2, y: 3})
#@ substitute subs-keyword
var('y')
(x^2 + 1).subs(x=y + 1)
#@ substitute call-expr
(x^2 + 1)(x=3)
#@ substitute substitute-function
f = function('f')
(f(x) + f(2*x)).substitute_function(f, sin)
#@ inspect operands
(x^2 + 3*x).operands()
#@ inspect operator
((x + 1)*(x - 1)).operator()(2, 3)
#@ inspect variables
var('y')
(x*y + sin(y)).variables()
#@ inspect degree-coefficients
((x + 1)^3).expand().coefficients()
#@ inspect coefficient
var('y')
expand((x + y)^4).coefficient(x^2)
#@ inspect is-numeric
(sqrt(2).is_numeric(), (pi + 1).is_constant(), x.is_symbol())
#@ inspect numerator-denominator
f = (x + 1)/(x^2 + 2)
(f.numerator(), f.denominator())
#@ inspect polynomial-conversion
(x^3 + 2*x).polynomial(QQ)
#@ numeric n-sqrt2
n(sqrt(2), 60)
#@ numeric n-expr
N(pi^2 / 6)
#@ numeric n-complex
N(exp(I*pi/3))
#@ numeric numerical-approx-digits
(e^pi).n(digits=20)
#@ compare bool-equation
(bool(x^2 - 1 == (x - 1)*(x + 1)), bool(sin(x)^2 + cos(x)^2 == 1))
#@ compare bool-inequality-constants
(bool(pi > 3), bool(sqrt(2) < 3/2), bool(e^pi > pi^e))
#@ compare bool-symbolic-unknown
bool(x > 0)
#@ compare assume-positive
assume(x > 0)
r = sqrt(x^2)
forget()
r
#@ compare assume-integer
var('k')
assume(k, 'integer')
r = sin(k*pi)
forget()
r.simplify()
#@ solve solve-quadratic
solve(x^2 - 5*x + 6 == 0, x)
#@ solve solve-complex-roots
solve(x^2 + 1 == 0, x)
#@ solve solve-system
var('y')
solve([x + y == 3, x - y == 1], x, y)
#@ solve solve-dict
solve(x^2 == 4, x, solution_dict=True)
#@ solve solve-cubic
solve(x^3 - 6*x^2 + 11*x - 6 == 0, x)
#@ solve solve-trig
solve(sin(x) == 1/2, x)
#@ solve solve-no-solution
solve(x^2 + 1 == x^2, x)
#@ solve find-root
find_root(cos(x) == x, 0, 1)
#@ solve roots-multiplicity
(x^3 - 3*x + 2).roots()
#@ solve roots-ring
(x^2 - 2).roots(ring=RR)
#@ equations equation-ops
eq = x + 1 == 3
(eq.lhs(), eq.rhs(), eq - 1, eq * 2)
#@ equations equation-solve-for
var('y')
(x*y + 3 == 7).solve(y)
#@ functions symbolic-function-diff
f = function('f')(x)
diff(f^2, x)
#@ functions piecewise
p = piecewise([((-1, 0), -x), ([0, 1], x)])
(p(-1/2), p(1/2))
#@ functions abs-sign
(abs(-x), sgn(-3), abs(-3 + 4*I))
#@ functions floor-ceil-sr
(floor(7/2), ceil(-7/2), floor(pi), ceil(sqrt(2)))
#@ functions gamma-values
(gamma(5), gamma(1/2), factorial(x).subs(x=4))
#@ functions sum-symbolic
var('k m')
sum(k^2, k, 1, m)
#@ functions sum-geometric
var('k')
sum(1/2^k, k, 0, oo)
#@ functions product-symbolic
var('k')
product(k, k, 1, 5)
#@ latex latex-expr
latex(x^2/(1 + sqrt(x)))
#@ latex latex-matrix
latex(matrix([[1, x], [0, 1]]))
