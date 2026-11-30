# numpy.roots' KNOWN row (B86): a degree-11 complex polynomial whose last two eigenvalues converge in the same
# zlahqr step, so which of them is stored first depends on rounding (NumPy's BLAS; Sagebrush doesn't emulate it;
# 1-ulp changes to the coefficients swap them in Sagebrush's port). The roots agree as a set; NumPy 2.5.1 lists
# 1.16485937-1.58973759j first, Sagebrush -1.54461541-1.02484495j. Both sides print the same lines; each asserts
# its own recorded order and exits 1 on a change.
import sys

import numpy as np

sagebrush = sys.implementation.name != "cpython"
p = [1, 1j, 0, 2+3j, 3-2j, 1j, 1-1j, -2+2j, 2-3j, 3+2j, 0, 3-2j]
r = np.roots(p)
s = np.sort_complex(np.round(r.real, 6) + 1j * np.round(r.imag, 6))
print("roots as a set:", [complex(round(z.real, 6) + 0, round(z.imag, 6) + 0) for z in s])
first = (-1.54461541 - 1.02484495j) if sagebrush else (1.16485937 - 1.58973759j)
second = (1.16485937 - 1.58973759j) if sagebrush else (-1.54461541 - 1.02484495j)
if abs(r[0] - first) > 1e-6 or abs(r[1] - second) > 1e-6:
    side = "Sagebrush" if sagebrush else "NumPy"
    sys.exit("%s's root order changed for the KNOWN row (first two %r): it needs re-review" % (side, list(r[:2])))
print("KNOWN row's order as recorded")
