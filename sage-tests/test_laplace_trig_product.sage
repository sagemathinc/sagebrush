# laplace of products and powers of sines and cosines (lib/_sage_expr.py
# _laplace): the product-to-sum formulas.  Line 1 is Sage 10.10's output; the
# others print the transform's value at s = 3, which does not depend on the
# form it is written in (2/(s*(s^2 + 4)) for sin(t)^2, and so on).
t, s = var('t s')
print(laplace(sin(t)*cos(t), t, s))
print(laplace(sin(t)^2, t, s).subs(s=3))
print(laplace(cos(2*t)*cos(t), t, s).subs(s=3))
print(laplace(sin(t)*sin(3*t), t, s).subs(s=3))
print(laplace(cos(t)^3, t, s).subs(s=3))
print(laplace(t*sin(t)*cos(t), t, s).subs(s=3))
print(laplace(exp(t)*sin(t)*cos(t), t, s).subs(s=3))
