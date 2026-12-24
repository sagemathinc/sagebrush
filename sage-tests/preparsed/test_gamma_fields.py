# Generated from ../test_gamma_fields.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_4 = Integer(4); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2)# Scalar gamma in real fields, including calls through factorial and CC.
for R in (RR, RDF):
    print(gamma(R(_sage_const_0 )), gamma(-R(_sage_const_0 )), gamma(R(-_sage_const_4 )), parent(gamma(R(_sage_const_0 ))))
print(factorial(RR(-_sage_const_1 )), parent(factorial(RR(-_sage_const_1 ))), factorial(RR(_sage_const_4 )))
for a in (_sage_const_1 , _sage_const_4 , -_sage_const_2 ):
    z = gamma(CC(a, float('nan')))
    print(z, parent(z))