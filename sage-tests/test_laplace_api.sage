# laplace and inverse_laplace as methods of an expression, and their
# algorithm= keyword (lib/_sage_expr.py).  Lines 1 and 2 are Sage 10.10's
# output; Sage documents algorithm='maxima' (its default), 'sympy' and 'giac'.
t, s = var('t s')
print(sin(t).laplace(t, s))
print(laplace(sin(t), t, s, algorithm="maxima"))
print((1/(s^2 + 1)).inverse_laplace(s, t))
print(inverse_laplace(1/(s - 3), s, t, algorithm="maxima"))
print(tan(t).laplace(t, s))
