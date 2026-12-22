# expit and logit (float64): xsf's formulas, so every value is SciPy's to the last bit. logit near 1/2 uses
# log1p(s) - log1p(-s) on [0.3, 0.65], where log(p / (1 - p)) would lose the low bits (one double below 1/2 is
# -2.220446049250313e-16, not -1.11e-16); expit is 1 / (1 + exp(-x)) on both sides while exp(-x) is finite.
# Below about -709.78 SciPy's 1 / inf flushes the representable tail (down to -745.13) to 0; Sagebrush returns
# exp(x) there, the correctly rounded value, so that range is not compared here (test/scipy-special.test.ts checks it).
import numpy as np
from scipy.special import expit, logit

h = 0.5 + np.arange(-6, 7) * 2.0 ** -53
p = np.concatenate([h, np.array([np.nextafter(0.5, 0), np.nextafter(0.5, 1), 0.3, np.nextafter(0.3, 0), np.nextafter(0.3, 1),
                        0.65, np.nextafter(0.65, 0), np.nextafter(0.65, 1), 0.31, 0.4, 0.45, 0.499, 0.501, 0.6, 0.64,
                        0.0, 1.0, -0.0, 5e-324, 1e-300, 0.1, 0.9, 1 - 2 ** -53, -1e-300, 1.5, -np.inf, np.inf, np.nan]),
                    np.linspace(0.29, 0.66, 75)])
with np.errstate(all="ignore"):
    for v, r in zip(p.tolist(), logit(p).tolist()):
        print("logit", repr(v), repr(r))
x = np.concatenate([np.array([0.0, -0.0, 1e-300, -1e-300, 0.5, -0.5, 1.0, -1.0, 36.7, 37.0, -36.7, -37.0, 709.0, -709.0, 709.78,
                     -709.78, -746.0, -1e300, 1e300, 5e-324, np.inf, -np.inf, np.nan]),
                    np.linspace(-40.0, 40.0, 81), np.linspace(-709.0, -700.0, 10)])
with np.errstate(all="ignore"):
    for v, r in zip(x.tolist(), expit(x).tolist()):
        print("expit", repr(v), repr(r))
print(logit(np.float64(0.4999999999999999)), expit(np.float64(-3.0)), logit(0.25), expit(-2))
print(logit(np.array([[0.4, 0.6], [0.45, 0.55]])))
