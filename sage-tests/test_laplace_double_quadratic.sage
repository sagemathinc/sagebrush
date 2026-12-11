# inverse_laplace of a repeated quadratic pole (lib/_sage_expr.py _ilt_term):
# (p*s + q)/(s^2 + beta*s + gam)^2.  Line 1 is Sage 10.10's output; the others
# print laplace(inverse_laplace(F)) - F at s = 5, which is 0 whatever form the
# inverse is written in.
t, s = var('t s')
print(inverse_laplace(s/(s^2 + 1)^2, s, t))
for F in [1/(s^2 + 1)^2, s/(s^2 + 4)^2, (s + 1)/(s^2 + 2*s + 2)^2, 1/(s^2 + 2*s + 2)^2,
          1/(2*s^2 + 2)^2, (3*s + 1)/(s^2 + 1)^2 + 1/(s + 1)]:
    print((laplace(inverse_laplace(F, s, t), t, s) - F).subs(s=5))
