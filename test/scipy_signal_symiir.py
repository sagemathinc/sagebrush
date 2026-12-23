"""Symmetric IIR grid sample for CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1."""
import random
import sys
sys.tracebacklimit = 0
import numpy as np
from scipy import signal as s

rng = random.Random(20741)
freqs = list(np.linspace(0, np.pi, 33, dtype=np.float32))
freqs += list(np.linspace(0, np.pi, 33, dtype=np.float64))
freqs += [0., np.pi]

for dtype in ("float32", "float64", "complex64", "complex128"):
    for r in (.1, .5, .9):
        for precision in (None, .01):
            kwargs = {} if precision is None else {"precision": precision}
            # Sample interior frequencies and always include all six endpoints.
            # Complex signals have the same order-two cast error at every frequency.
            indices = [32] if dtype.startswith("complex") else (
                [0, 32, 33, 65, 66, 67] + rng.sample(list(range(1, 32)) + list(range(34, 65)), 12)
            )
            for i in [None, None] + indices:
                n = rng.randint(1, 64)
                w = freqs[i] if i is not None else None
                print(">>>", dtype, n, r, repr(w), precision)
                try:
                    x = np.ones(n, dtype=dtype)
                    y = s.symiirorder1(x, 1., r, **kwargs) if w is None else s.symiirorder2(x, r, w, **kwargs)
                    print(y.dtype, y)
                except Exception as exc:
                    print(type(exc).__name__ + ": " + str(exc))
