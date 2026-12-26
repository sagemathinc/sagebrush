# factorial(x) at floating-point numbers put into a symbolic expression: the poles, and the last digits.
var('y')
f = factorial(x)
print([f(x=RR(n)) for n in (-1, -2, -3, -7, -171, 0, 1, 3, 10, 22, 30, 170)])
print([f(x=RDF(n)) for n in (-2, -3, -7, -171, 0, 1, 3, 10, 22, 30, 170, 171)])
print([f.subs(x=v) for v in (0.5, -0.5, 2.5, -2.5, 170.6, -1 + 1e-15, -2 + 1e-14, 1e-20, -0.0, 100.25)])
print(factorial(y - 3)(y=1.0), factorial(y - 3)(y=0.5), (f/factorial(x - 1))(x=30.5))
print(factorial(SR(0.5)), factorial(SR(-3.0)))
print([gamma(c).n() for c in (sqrt(2), 7/3)])
