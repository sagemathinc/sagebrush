# A zero of NumPy's float64 or complex128 beside matrices and vectors over finite rings.
import warnings
import numpy as np
warnings.filterwarnings("ignore")

def show(r):
    if isinstance(r, np.ndarray):
        return "array %s %s" % (r.dtype, [str(e) for e in r.reshape(-1).tolist()])
    if hasattr(r, "base_ring"):
        return "%s over %s" % (r.list(), r.base_ring())
    return str(r)

f, c = np.float64(0), np.complex128(0)
for A in (vector(GF(7), [5, 6]), matrix(GF(7), [[5, 6]]), matrix(GF(5), [[1]])):
    print(show(f * A), show(c * A), show(f + A), show(f - A), show(f / A), show(f < A))
print(show(matrix(GF(7), [[5, 6]]) * f), show(matrix(GF(5), [[1]]) * f))
A = vector(AA, [3, -5])
print((A // np.float64(2)).tolist(), (np.float64(2) // A).tolist(), (np.float64(2) % A).tolist())
