# Generated from ../test_symbolic_bounds_residues.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_50 = Integer(50); _sage_const_1 = Integer(1); _sage_const_5 = Integer(5); _sage_const_15 = Integer(15); _sage_const_7 = Integer(7); _sage_const_3 = Integer(3); _sage_const_10 = Integer(10); _sage_const_90 = Integer(90); _sage_const_30 = Integer(30); _sage_const_4 = Integer(4); _sage_const_64 = Integer(64); _sage_const_9 = Integer(9); _sage_const_6 = Integer(6); _sage_const_0 = Integer(0); _sage_const_8 = Integer(8); _sage_const_0p5 = RealNumber('0.5'); _sage_const_12 = Integer(12)# prime_range with symbolic bounds, ZZ polynomials in finite rings, log to a residue, the empty CDF matrix
def show(f):
    try:
        r = f()
    except (TypeError, OverflowError) as e:
        r = type(e).__name__
    print(r)

for b in [pi, sqrt(_sage_const_2 ), sqrt(_sage_const_50 ), SR(_sage_const_1 /_sage_const_2 ), SR(_sage_const_5 /_sage_const_2 ), SR(_sage_const_15 /_sage_const_2 ), SR(_sage_const_7 ), -pi, exp(_sage_const_3 ), _sage_const_10 *pi**_sage_const_2  - _sage_const_90 , oo, -oo]:
    show(lambda: (prime_range(b), prime_range(_sage_const_3 , b), prime_range(b, _sage_const_30 )))
show(lambda: prime_range(I))

u = ZZ['u'].gen()
for K in [GF(_sage_const_4 , 'a'), GF(_sage_const_64 , 'a'), GF(_sage_const_9 , 'b'), GF(_sage_const_2 ), GF(_sage_const_7 ), Zmod(_sage_const_6 )]:
    print([f in K for f in (_sage_const_6 *u + _sage_const_3 , _sage_const_6 *u, _sage_const_2 *u, u, u*_sage_const_0  + _sage_const_3 , u*_sage_const_0 , _sage_const_6 *u**_sage_const_2  + _sage_const_1 )])
print([f in GF(_sage_const_7 ) for f in (QQ['u'].gen()*_sage_const_0  + _sage_const_1 , GF(_sage_const_7 )['u'].gen()*_sage_const_0  + _sage_const_1 , GF(_sage_const_7 )['u'].gen())])

for a in [_sage_const_8 , _sage_const_1 , SR(_sage_const_8 ), pi, -_sage_const_1 , I, float(_sage_const_0p5 )]:
    for b in [Mod(_sage_const_0 , _sage_const_12 ), Mod(_sage_const_1 , _sage_const_12 ), Mod(_sage_const_0 , _sage_const_7 )]:
        show(lambda: log(a, b))
print(matrix(CDF, _sage_const_0 , _sage_const_0 ).eigenvalues(algorithm='symmetric'), matrix(CDF, _sage_const_0 , _sage_const_0 ).eigenvalues())
show(lambda: identity_matrix(CDF, _sage_const_2 ).eigenvalues(algorithm='symmetric'))
show(lambda: matrix(CDF, _sage_const_2 , [_sage_const_1 , I, -I, _sage_const_1 ]).eigenvalues(algorithm='symmetric'))