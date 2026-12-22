"""Run a script under SciPy 1.18.1 with LIL and DOK true division corrected:

    python scipy_sparse_true_division_reference.py SCRIPT > OUT

The dtype is what SciPy's CSR gives for the same operands and the values are NumPy's quotients in that precision
(CSR's own by a zero divisor). CSR multiplies by the rounded reciprocal, whose last digits can differ. /= obeys NumPy's casting rule on a dense array of the same dtype.
"""
import runpy
import sys
import warnings
import numpy as np
from scipy.sparse import _dok, _lil


def divide(self, other):
    a = self.tocsr()
    quotient = a / other
    if not (np.isscalar(other) or isinstance(other, np.ndarray) and other.ndim == 0):
        return quotient
    if other != 0:
        with np.errstate(all="ignore"):
            data = (a.data if a.dtype.kind == "c" else a.data.astype(float)) / other
        np.testing.assert_allclose(data, quotient.data, rtol=1e-6)
        quotient.data = data.astype(quotient.dtype)
    return quotient.asformat(self.format)


def divide_in_place(self, other):
    if not (np.isscalar(other) or isinstance(other, np.ndarray) and other.ndim == 0):
        return NotImplemented
    quotient = divide(self, other)
    dense = np.ones(1, dtype=self.dtype)
    with np.errstate(all="ignore"):
        dense /= other
    if self.format == "lil":
        self[:, :] = quotient
    else:
        self._dict.update((k, self.dtype.type(v)) for k, v in quotient.items())
    return self


for cls in (_lil._lil_base, _dok._dok_base):
    cls.__truediv__, cls.__itruediv__ = divide, divide_in_place
sys.argv = sys.argv[1:]
runpy.run_path(sys.argv[0], run_name="__main__")
