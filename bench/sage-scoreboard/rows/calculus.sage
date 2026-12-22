# Calculus: derivatives, integrals, limits, series, ODEs.  Starter rows.

#@ diff diff-poly
diff(x^5 + 3*x^2, x)
#@ diff diff-higher
diff(sin(x), x, 3)
#@ diff diff-chain
diff(sin(x^2), x)
#@ diff diff-product-quotient
(diff(x*exp(x), x), diff(x/(1 + x), x))
#@ diff diff-partial
var('y')
diff(x^2*y^3, x, y)
#@ diff diff-implicit-function
f = function('f')
diff(f(x^2), x)
#@ diff derivative-method
(x^3).derivative(x, 2)
#@ diff gradient
var('y')
f(x, y) = x^2*y + y^3
f.gradient()
#@ diff hessian
var('y')
f(x, y) = x^2*y + y^3
f.hessian()
#@ diff jacobian
var('y')
jacobian([x*y, x + y], [x, y])
#@ diff diff-abs
diff(abs(x), x)
#@ integrate integrate-poly
integrate(x^3 + 2*x, x)
#@ integrate integrate-definite
integrate(x^2, x, 0, 3)
#@ integrate integrate-trig
integrate(sin(x)^2, x)
#@ integrate integrate-exp
integrate(x*exp(x), x)
#@ integrate integrate-rational
integrate(1/(x^2 + 1), x)
#@ integrate integrate-partial-fractions
integrate(1/(x^2 - 1), x)
#@ integrate integrate-log
integrate(log(x), x)
#@ integrate integrate-improper
integrate(exp(-x), x, 0, oo)
#@ integrate integrate-gaussian
integrate(exp(-x^2), x, -oo, oo)
#@ integrate integrate-divergent
integrate(1/x, x, 1, oo)
#@ integrate integrate-sqrt
integrate(sqrt(1 - x^2), x, -1, 1)
#@ integrate integrate-substitution
integrate(2*x*cos(x^2), x)
#@ integrate integrate-by-parts
integrate(x^2*sin(x), x)
#@ integrate integrate-numerical
numerical_integral(sin(x)/x, 1, 2)[0]
#@ integrate integrate-numerical-n
N(integrate(exp(-x^2), x, 0, 1))
#@ integrate integrate-double
var('y')
integrate(integrate(x*y, y, 0, x), x, 0, 1)
#@ integrate integrate-symbolic-bounds
var('a')
integrate(x, x, 0, a)
#@ integrate integrate-assume-needed
var('a')
integrate(x^a, x)
#@ limit limit-basic
limit(sin(x)/x, x=0)
#@ limit limit-infinity
limit((1 + 1/x)^x, x=oo)
#@ limit limit-rational-infinity
limit((2*x^2 + 1)/(x^2 - 3), x=oo)
#@ limit limit-one-sided
(limit(1/x, x=0, dir='+'), limit(1/x, x=0, dir='-'))
#@ limit limit-two-sided-und
limit(1/x, x=0)
#@ limit limit-oscillating
limit(sin(1/x), x=0)
#@ limit limit-exp-log
limit(x*log(x), x=0, dir='+')
#@ limit limit-lhopital
limit((exp(x) - 1 - x)/x^2, x=0)
#@ limit limit-sequence
var('k')
limit((1 + 2/k)^k, k=oo)
#@ series taylor-sin
taylor(sin(x), x, 0, 7)
#@ series taylor-at-point
taylor(log(x), x, 1, 4)
#@ series taylor-multivar
var('y')
taylor(exp(x + y), (x, 0), (y, 0), 2)
#@ series series-method
(1/(1 - x)).series(x, 5)
#@ series series-laurent
(1/sin(x)).series(x, 4)
#@ series series-truncate
exp(x).series(x, 4).truncate()
#@ sums sum-finite
var('k')
sum(k, k, 1, 100)
#@ sums sum-closed-form
var('k m')
sum(k^3, k, 1, m).factor()
#@ sums sum-basel
var('k')
sum(1/k^2, k, 1, oo)
#@ sums sum-divergent
var('k')
sum(1/k, k, 1, oo)
#@ ode desolve-first-order
y = function('y')(x)
desolve(diff(y, x) - y == 0, y)
#@ ode desolve-ivp
y = function('y')(x)
desolve(diff(y, x) + y == x, y, ics=[0, 1])
#@ ode desolve-second-order
y = function('y')(x)
desolve(diff(y, x, 2) + y == 0, y)
#@ ode desolve-rk4
var('y')
len(desolve_rk4(x + y, y, ics=[0, 1], end_points=1, step=0.25))
#@ transforms laplace
var('s t')
laplace(t^2*exp(-t), t, s)
#@ transforms inverse-laplace
var('s t')
inverse_laplace(1/(s^2 + 1), s, t)
#@ optimize critical-points
solve(diff(x^3 - 3*x, x) == 0, x)
#@ optimize find-local-minimum
r = find_local_minimum(x^2 - 2*x, -5, 5)
(round(r[0], 6), round(r[1], 6))
#@ optimize minimize-scalar
r = minimize(x^2 + 1, [3])
round(r[0], 4)
#@ vectors curl-divergence
var('y z')
F = vector([x*y, y*z, z*x])
(F.div([x, y, z]), F.curl([x, y, z]))
#@ vectors arc-length
integrate(sqrt(1 + diff(x^2, x)^2), x, 0, 1).simplify_full()
