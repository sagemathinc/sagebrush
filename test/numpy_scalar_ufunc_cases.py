# NumPy's one-operand ufuncs on an np.float64 or a Python float take a fast path (#4191): every result, its type, its
# bits and its errors as master gave them (warnings not compared: Sagebrush's float64 scalars give none yet). Compared
# with master's output, test/numpy_scalar_ufunc_cases.expected (test/numpy-scalar-ufunc.test.ts).
import struct
import warnings

import numpy as np

warnings.simplefilter("ignore")
VALS = [0.0, -0.0, 0.5, -0.5, 0.7, 1.0, -1.0, 2.0, 3.141592653589793, 10.0, -10.0, 700.0, 710.0, -745.0, 1e-300,
        5e-324, 1e308, float("inf"), float("-inf"), float("nan"), 0.1, 123.456, -2.5, 2.5, 1e16, 0.9999999999999999]
NAMES = ["exp", "log", "sin", "cos", "tan", "sqrt", "tanh", "sinh", "cosh", "arctan", "arcsin", "arccos", "arcsinh",
         "arccosh", "arctanh", "exp2", "expm1", "log2", "log10", "log1p", "cbrt", "absolute", "negative", "positive",
         "square", "reciprocal", "sign", "floor", "ceil", "trunc", "rint", "fabs", "deg2rad", "rad2deg", "degrees",
         "radians", "isnan", "isinf", "isfinite", "signbit", "spacing", "conjugate"]


def show(r):
    if isinstance(r, np.ndarray):
        return "ndarray %s %r" % (r.dtype, r.tolist())
    v = r.item() if isinstance(r, np.generic) else r
    return "%s %r" % (type(r).__name__, v) + (" " + struct.pack(">d", v).hex() if isinstance(v, float) else "")


for name in NAMES:
    f = getattr(np, name, None)
    if f is None:
        continue
    for v in VALS:
        row = []
        # (a 0-d array operand is not compared: Sagebrush gives a 0-d array where NumPy gives a scalar, on master too)
        for x in (np.float64(v), v):
            try:
                row.append(show(f(x)))
            except Exception as e:
                row.append("!! %s" % type(e).__name__)
        print(name, repr(v), " | ".join(row))
# (keywords and dtype= keep the general path)
print(show(np.exp(np.float64(1.0), dtype=np.float32)), show(np.sqrt(2.0, where=True)), show(np.exp(1)),
      show(np.exp(np.int64(2))))
