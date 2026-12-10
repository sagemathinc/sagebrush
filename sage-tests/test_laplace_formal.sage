# inverse_laplace of a constant (c*dirac_delta(t)) and of a transform left
# unevaluated (laplace(g(t), t, s) -> g(t)) (lib/_sage_expr.py).  Lines 1-3
# are Sage 10.10's output; the rest follow by linearity and the delay rule.
t, s, x = var('t s x')
g = function('g')
print(inverse_laplace(0, s, t))
print(inverse_laplace(1, s, t))
print(inverse_laplace(laplace(g(t), t, s), s, t))
print(inverse_laplace(3, s, t))
print(inverse_laplace(2*laplace(g(x), x, s), s, t))
print(inverse_laplace(exp(-2*s), s, t))
print(inverse_laplace(laplace(g(t), t, s)*exp(-s), s, t))
