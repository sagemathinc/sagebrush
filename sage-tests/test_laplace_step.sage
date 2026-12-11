# laplace of a step with a scaled or floating argument (lib/_sage_expr.py
# _laplace): heaviside(a*t + b) is heaviside(t + b/a) for a known a > 0, and
# a floating delay is a known real.  Lines 1-3 and 5 are Sage 10.10's output;
# lines 4 and 6 differ in printed form only: see the .deviations.md.
t, s = var('t s')
print(laplace(heaviside(2*t), t, s))
print(laplace(heaviside(t - RDF(1)), t, s))
print(laplace(heaviside(2*t - 4), t, s))
print(laplace(heaviside(t - 1.5), t, s))
print(laplace(heaviside(t + RDF(1)), t, s))
print(laplace(heaviside(2*t - 2)*sin(t - 1), t, s))
