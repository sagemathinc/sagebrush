# The inverse transform's delay rule (lib/_sage_expr.py _inverse_laplace).
# Output lines 1 and 4 are Sage 10.10's with algorithm='sympy' (its default
# leaves them unevaluated), line 3 is checked by hand: see the .deviations.md.
t, s = var('t s')
# t in F is a constant: the delay shifts the transform's variable only,
# so t*e^(-s)/s gives t*heaviside(t - 1), not (t - 1)*heaviside(t - 1)
print(inverse_laplace(t*exp(-s)/s, s, t))
print(inverse_laplace(t/s, s, t))
# two delays that print alike stay two delays
R = RealField(8); a = R(1); b = a.nextabove()
f = inverse_laplace((exp(-a*s) + exp(-b*s))/s, s, t)
print(len(f.operands()), f.subs(t=2), f.subs(t=QQ(1)/2))
print(inverse_laplace((exp(-s) + exp(-QQ(129)/128*s))/s, s, t).subs(t=QQ(257)/256))
