"""hyp2f1 over a grid of 51,900 special arguments, one line each: run it under SciPy and on Sagebrush's CLI, and diff.
The lines that differ are finite polynomials where SciPy gives nan, inf or a rounded zero, and its recurrence on infinite terms."""
import itertools
import math
import warnings
import numpy as np
import scipy.special as sc

warnings.simplefilter("ignore")
inf, nan = math.inf, math.nan
P = [0.0, -1.0, -2.0, -3.0, -5.0, 1.0, 2.0, 0.5, 1.5, -0.5, -1.5, 2.25, -2.75, 3.0, inf, -inf, nan]
special = [inf, -inf, nan, 0.0, 1.0, 1.5, 3.0, -1.0]
plain = [0.25, -0.25, -4.0, 0.95]
for a, b, c in itertools.product(P, P, P):
    # (at a plain x: the special parameters)
    pole = math.isfinite(a + b + c) and not (c <= 0 and c == int(c))
    xs = special + ([] if pole else plain)
    for x, y in zip(xs, sc.hyp2f1(a, b, c, np.array(xs)).tolist()):
        print(a, b, c, x, "%.10g" % (0 if abs(y) < 1e-20 else y))
