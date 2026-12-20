# Single projections from the two-loop recursion, compared to NumPy's
# Haswell ddot. Public np.dot in Sagebrush keeps its own reduction order.
import sys
import numpy as np
import scipy.optimize as optimize

sys.tracebacklimit = 0
projection = getattr(optimize, "_lbfgs_dot", np.dot)


def fused(label, c, a, b):
    try:
        x, y = np.zeros(32), np.ones(32)
        x[0], x[16], y[16] = c, a, b
        with np.errstate(all="ignore"):
            print(label, float(projection(x, y)).hex())
    except Exception as e:
        print(label, type(e).__name__, str(e))


fused("cancel", -1., 1. + 2. ** -27, 1. - 2. ** -27)
fused("overflowing product", -1e308, 1e308, 2.)
fused("overflowing result", 1e308, 1e308, 2.)
fused("subnormal", 5e-324, 5e-324, 0.5)
fused("tie", 1., 2. ** -53, 1.)
fused("invalid", 1., float("inf"), 0.)
fused("infinite addend", float("-inf"), 1e308, 2.)
