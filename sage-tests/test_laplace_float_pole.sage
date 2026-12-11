# inverse_laplace of a repeated real pole with floating coefficients
# (lib/_sage_expr.py _ilt_term): the quadratic's discriminant is 0.0, a zero,
# so it is the double pole, not a division by zero.  Sage 10.10 gives t*e^t
# for line 1 (its Maxima makes the floats exact): see the .deviations.md.
t, s = var('t s')
print(inverse_laplace(1/(s - RDF(1))**2, s, t))
print(inverse_laplace(1/(s + RDF(2))**2, s, t))
print(inverse_laplace(1/(s - 1)**2, s, t))
