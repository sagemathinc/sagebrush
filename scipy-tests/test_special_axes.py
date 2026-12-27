"""scipy.special's complex functions next to the axes, where one part is tiny beside the other (a complex step's
derivative): each part against SciPy's (scipy-tests/run.py), relative to itself."""
import math
import warnings
import numpy as np

import scipy.special as sp
from _check import check

warnings.simplefilter("ignore")


def out(label, f):
    try:
        v = f()
    except Exception as e:
        print(label, "raises", type(e).__name__)
        return
    for a in (v if isinstance(v, tuple) else (v,)):
        a = np.asarray(a)
        print(label, a.dtype, list(a.shape), repr(a.tolist()))


STEPS = (1e-3, 1e-5, 1e-8, 1e-12, 1e-20, 1e-100, -1e-8)
NAMES = ("erf", "erfc", "erfcx", "erfi", "digamma", "ndtr", "log1p", "expm1", "xlog1py")
F = [(sp.erf, (-2.0, -0.3, 0.3, 0.7, 1.0, 3.0)), (sp.erfc, (-2.0, 0.001, 0.7, 1.0, 5.0)), (sp.erfcx, (-2.0, 0.3, 1.0, 5.9, 8.0)),
     (sp.erfi, (-2.0, 0.3, 1.0, 3.0)), (sp.digamma, (-2.25, -0.4, 0.3, 3.5, 20.0)), (sp.ndtr, (-2.0, 0.5, 1.0)),
     (sp.log1p, (-0.5, 1e-10, 0.3, 2.0)), (sp.expm1, (-0.5, 1e-10, 2.0)), (lambda z: sp.xlog1py(1 + 0j, z), (-0.5, 1e-10, 0.3, 2.0))]
for name, (f, xs) in zip(NAMES, F):
    for x in xs:
        z = np.array([complex(x, h) for h in STEPS])
        v = f(z)
        check("%s(%s + ih).real" % (name, x), v.real, 1e-13)
        check("%s(%s + ih).imag" % (name, x), v.imag, 3e-13)
for f in (sp.erf, sp.erfc, sp.erfi, sp.erfcx):
    for y in (0.6, 1.0, 3.0, 20.0):
        v = f(np.array([complex(h, y) for h in STEPS]))
        if f is not sp.erfc:
            check("%s(h + %si).real" % (f.__name__, y), v.real, 1e-13)
        check("%s(h + %si).imag" % (f.__name__, y), v.imag, 1e-13)
# the zeta function on the negative real axis: 0 at the trivial zeros, and no imaginary part
out("zeta trivial", lambda: sp.zeta(np.array([-2 + 0j, -4 - 0j, -60 + 0j, -1000 + 0j])))
v = sp.zeta(np.array([-1 + 0j, -3 + 0j, -2.5 + 0j, -7.25 + 0j]))
check("zeta negative", v.real, 1e-13)
print("zeta negative", v.imag.tolist())
