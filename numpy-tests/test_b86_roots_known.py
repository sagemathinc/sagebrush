# numpy.roots' KNOWN row (B86): a degree-11 complex polynomial on which zlahqr's order is decided by rounding
# (NumPy's BLAS; Sagebrush doesn't emulate it). The iteration deflates a different eigenvalue first, so 10 of the
# 11 positions differ; 1-ulp changes to single coefficients give NumPy's order in Sagebrush's port in 4 of 44
# cases. The roots agree as a set. Both sides print the same lines; each asserts its own recorded order, all 11
# positions, and exits 1 on a change.
import sys

import numpy as np

sagebrush = sys.implementation.name != "cpython"
p = [1, 1j, 0, 2+3j, 3-2j, 1j, 1-1j, -2+2j, 2-3j, 3+2j, 0, 3-2j]
r = np.roots(p)
s = np.sort_complex(np.round(r.real, 6) + 1j * np.round(r.imag, 6))
print("roots as a set:", [complex(round(z.real, 6) + 0, round(z.imag, 6) + 0) for z in s])
numpy_order = [1.16485937-1.58973759j, -1.54461541-1.02484495j, -0.97494800+0.69774581j, -0.28411657+1.19254205j,
               0.72198546+1.02198969j, 0.96212235+0.35756185j, 0.27938579+0.72240850j, 0.85645717-0.52482009j,
               0.11484714-0.88034322j, -0.53129829-0.80921614j, -0.76467900-0.16328592j]
sagebrush_order = [-1.54461541-1.02484495j, 1.16485937-1.58973759j, -0.97494800+0.69774581j, -0.53129829-0.80921614j,
                   -0.76467900-0.16328592j, 0.11484714-0.88034322j, 0.85645717-0.52482009j, -0.28411657+1.19254205j,
                   0.72198546+1.02198969j, 0.96212235+0.35756185j, 0.27938579+0.72240850j]
want = sagebrush_order if sagebrush else numpy_order
print("positions that differ:", sum(abs(z - w) > 1e-6 for z, w in zip(numpy_order, sagebrush_order)))
if len(r) != len(want) or max(abs(z - w) for z, w in zip(r, want)) > 1e-6:
    side = "Sagebrush" if sagebrush else "NumPy"
    sys.exit("%s's root order changed for the KNOWN row (%r): it needs re-review" % (side, list(r)))
print("KNOWN row's order as recorded, all 11 positions")
