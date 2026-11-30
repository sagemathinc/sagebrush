# np.unique's zero, a KNOWN row of B114: -0.0 == 0.0, so which of them unique keeps is the first in its sorted array,
# and NumPy's default sort is unstable: its order of equal values is its sort algorithm's (on x86-64, the SIMD sort
# its CPU dispatch picks; an insertion sort, so input order, for short arrays). Sagebrush keeps the first zero in the
# input, as NumPy does whenever its sort keeps ties in order. The rows below are NumPy 2.5.1's on x86-64 with AVX2,
# where its sort reorders the zeros: each side's own answer asserted (exit status 1, which run.py reports, if it
# changes), the printed lines the same.
import math
import sys
import numpy as np

SAGEBRUSH = sys.implementation.name != "cpython"

# (input, NumPy 2.5.1's zero, Sagebrush's zero)
rows = [
    ("resize([3., 0., -0., 1., 2.], 64)", np.resize([3.0, 0.0, -0.0, 1.0, 2.0], 64), -0.0, 0.0),
    ("resize([3., -0., 0., 1., 2.], 64)", np.resize([3.0, -0.0, 0.0, 1.0, 2.0], 64), 0.0, -0.0),
    ("resize([0., -0.], 20)", np.resize([0.0, -0.0], 20), -0.0, 0.0),
]
for label, a, numpy_zero, sagebrush_zero in rows:
    for equal_nan in (True, False):
        z = np.unique(a, equal_nan=equal_nan)[0]
        print(label, "equal_nan", equal_nan, "unique's first value a zero:", z == 0)
        want = sagebrush_zero if SAGEBRUSH else numpy_zero
        if z != 0 or math.copysign(1, z) != math.copysign(1, want):
            sys.exit("row %s of test_b114_known.py changed (%r, recorded %r): it needs re-review" % (label, float(z), want))
print("rows asserted")
