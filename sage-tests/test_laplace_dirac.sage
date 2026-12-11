# laplace of a Dirac delta (lib/_sage_expr.py _laplace): the sifting
# property over [0, oo).  Line 1 is Sage 10.10's output (the step's derivative
# is dirac_delta(t + 1), a spike at t = -1, outside [0, oo)); the others are
# the sifting property's values, Maxima's convention (1 at t = 0).
t, s = var('t s')
print(laplace(diff(heaviside(t + 1), t), t, s))
print(laplace(dirac_delta(t), t, s))
print(laplace(dirac_delta(t - 2), t, s))
print(laplace(dirac_delta(t + 1), t, s))
print(laplace(diff(heaviside(t - 3), t), t, s))
