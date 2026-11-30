# np.unique's zero, a KNOWN row of B114: -0.0 == 0.0, so the zero unique keeps is the first in its sorted array, and
# NumPy's default sort is unstable: the order it leaves equal values in is its sort algorithm's, which its CPU dispatch
# picks. NumPy 2.5.1 gives different zeros for the same input on x86-64 with AVX2 and with AVX-512 (the "AVX2" and
# "AVX-512" columns below, both measured), so no fixed answer matches NumPy everywhere. Sagebrush keeps the first zero
# in the input, as NumPy does wherever its sort keeps those ties in order (the short arrays of test_b114_manip.py).
# Sagebrush's answer asserted (exit status 1, which run.py reports, if it changes); NumPy's asserted to be a zero, its
# sign the dispatch's; the printed lines the same.
import math
import sys
import numpy as np

SAGEBRUSH = sys.implementation.name != "cpython"
n = float("nan")

# (input, NumPy 2.5.1's zero with AVX2, with AVX-512, Sagebrush's zero)
rows = [
    ("resize([3., 0., -0., 1., 2.], 64)", np.resize([3.0, 0.0, -0.0, 1.0, 2.0], 64), -0.0, -0.0, 0.0),
    ("resize([3., -0., 0., 1., 2.], 64)", np.resize([3.0, -0.0, 0.0, 1.0, 2.0], 64), 0.0, 0.0, -0.0),
    ("resize([3., 0., -0., 1., 2.], 32)", np.resize([3.0, 0.0, -0.0, 1.0, 2.0], 32), -0.0, 0.0, 0.0),
    ("resize([0., -0.], 20)", np.resize([0.0, -0.0], 20), -0.0, 0.0, 0.0),
    ("resize([0., -0.], 16)", np.resize([0.0, -0.0], 16), 0.0, -0.0, 0.0),
    ("resize([3., -0., 0., 1., nan], 50)", np.resize([3.0, -0.0, 0.0, 1.0, n], 50), -0.0, 0.0, -0.0),
    ("resize([3., 0., -0., 1., nan], 50)", np.resize([3.0, 0.0, -0.0, 1.0, n], 50), 0.0, -0.0, 0.0),
]
for label, a, avx2, avx512, sagebrush_zero in rows:
    for equal_nan in (True, False):
        z = np.unique(a, equal_nan=equal_nan)[0]
        print(label, "equal_nan", equal_nan, "unique's first value a zero:", z == 0)
        if z != 0 or (SAGEBRUSH and math.copysign(1, z) != math.copysign(1, sagebrush_zero)):
            sys.exit("row %s of test_b114_known.py changed (%r, recorded %r): it needs re-review" % (label, float(z), sagebrush_zero))
print("rows asserted")
