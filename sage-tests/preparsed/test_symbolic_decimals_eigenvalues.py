# Generated from ../test_symbolic_decimals_eigenvalues.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_7 = Integer(7); _sage_const_260 = Integer(260); _sage_const_1 = Integer(1); _sage_const_10 = Integer(10); _sage_const_6 = Integer(6); _sage_const_2 = Integer(2); _sage_const_20 = Integer(20); _sage_const_16 = Integer(16); _sage_const_0 = Integer(0)# The rational eigenvalue of a 1 x 1 matrix over SR with a decimal, of either sign, for 260 numbers.
import random as _r
_r.seed(int(_sage_const_7 ))
for i in range(_sage_const_260 ):
    v=float(_r.choice([-_sage_const_1 ,_sage_const_1 ])*_r.random()*_sage_const_10 **_r.randrange(-_sage_const_6 ,_sage_const_7 )) if i%_sage_const_2  else float(round(_r.uniform(-_sage_const_20 ,_sage_const_20 ),_r.randrange(_sage_const_1 ,_sage_const_16 )))
    try: print(repr(v), matrix(SR,[[v]]).eigenvalues()[_sage_const_0 ])
    except Exception as e: print(repr(v), type(e).__name__)