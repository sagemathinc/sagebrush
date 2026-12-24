"""Evaluate NAME.npy into NAME.SUFFIX.npy: python values.py SUFFIX NAME...  Runs on Sagebrush's CLI and on SciPy."""
import sys
import numpy as np
import scipy.special as sc

for name in sys.argv[2:]:
    a, b, c, x = np.load(name + ".npy")
    out = np.full(a.size, np.nan)
    for i in range(a.size):  # one at a time: a refusal costs only its own row
        try:
            out[i] = sc.hyp2f1(a[i], b[i], c[i], x[i])
        except NotImplementedError:
            pass
    np.save(name + "." + sys.argv[1] + ".npy", out)
