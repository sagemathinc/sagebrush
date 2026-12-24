# Scalar gamma in real fields, including calls through factorial and CC.
for R in (RR, RDF):
    print(gamma(R(0)), gamma(-R(0)), gamma(R(-4)), parent(gamma(R(0))))
print(factorial(RR(-1)), parent(factorial(RR(-1))), factorial(RR(4)))
for a in (1, 4, -2):
    z = gamma(CC(a, float('nan')))
    print(z, parent(z))
