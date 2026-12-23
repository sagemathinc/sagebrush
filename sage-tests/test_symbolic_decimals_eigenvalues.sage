# The rational eigenvalue of a 1 x 1 matrix over SR with a decimal, of either sign, for 260 numbers.
import random as _r
_r.seed(int(7))
for i in range(260):
    v=float(_r.choice([-1,1])*_r.random()*10^_r.randrange(-6,7)) if i%2 else float(round(_r.uniform(-20,20),_r.randrange(1,16)))
    try: print(repr(v), matrix(SR,[[v]]).eigenvalues()[0])
    except Exception as e: print(repr(v), type(e).__name__)
