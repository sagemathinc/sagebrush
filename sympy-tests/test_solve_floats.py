# solve with Float coefficients: roots that round to the same Float are one
# root, and a root below the float range keeps its 53-bit value under
# arithmetic (#8522 final review)
from sympy import Symbol, solve
x = Symbol("x")
print(solve(0.5*(x - 10**16)*(x - (10**16 + 1)), x))
print(solve(0.5*(x - 10**16)*(x - (10**16 + 2)), x))
print(solve(2.0*(x - 1)*(x - 2)*(x - 3), x))
a = solve(10**200*x - 1e-200, x)[0]
print(a, a*1 == a, 1*a == a, a + 0 == a, a*2 == 2*a, -a == -1*a)
b = solve(x**2 - 1e-200, x)
print(b, [r*1 == r for r in b])
