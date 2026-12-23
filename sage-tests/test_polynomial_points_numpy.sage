# (no preparsed copy: the CPython job has no NumPy)
def p(n, *fs):
    out = []
    for f in fs:
        try: out.append(str(f()))
        except Exception as e: out.append(type(e).__name__)
    print(n, *out, sep=' | ')

import numpy as np
for R in (QQ, Rational):
    print([R(np.float32(v)) for v in (float(0.1), float(1/3), 2.5, 1e4, float(-0.1), float(1e-10), float(3.14159))], R(np.float64(0.1)), R(np.int64(3)))
    p('nan', *[lambda T=T, v=v: R(T(v)) for T in (np.float32, np.float64) for v in ('nan', 'inf')])
