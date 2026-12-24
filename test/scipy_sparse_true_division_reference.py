"""Run a script under SciPy 1.18.1 with / and *= corrected for integer and boolean LIL and DOK arrays:

    python scipy_sparse_true_division_reference.py SCRIPT > OUT

The quotient's dtype is what SciPy's CSR gives for the same operands, and the values are NumPy's double precision
quotients. /= , and *= by a scalar that isn't an integer, obey NumPy's casting rule on a dense array of the same
dtype. Everything else is SciPy's own.
"""
import runpy
import sys
import numpy as np
from scipy.sparse import _dok, _lil


def isscalar(x):
    return np.isscalar(x) or isinstance(x, np.ndarray) and x.ndim == 0


def corrected(cls):
    divide, times = cls.__truediv__, cls.__imul__

    def true_divide(self, other):
        if self.dtype.kind not in "biu" or not isscalar(other):
            return divide(self, other)
        if self.format == "lil" and type(other) in (int, float, bool) and other == 0 and self.nnz:
            raise ZeroDivisionError("division by zero")
        one = self.astype(float).tocsr()
        with np.errstate(all="ignore"):
            dtype = (one / (1 if other == 0 else other)).dtype
            one.data = (one.data / other).astype(dtype)
        return one.asformat(self.format)

    def check(ufunc, self, other):
        dense = np.ones(1, dtype=self.dtype)
        with np.errstate(all="ignore"):
            ufunc(dense, other, out=dense)

    def divide_in_place(self, other):
        if not isscalar(other):
            return NotImplemented
        if self.dtype.kind in "biu":
            true_divide(self, other)
            check(np.divide, self, other)
        return plain(self, other)

    def times_in_place(self, other):
        if isscalar(other) and self.dtype.kind in "biu" and np.asarray(other).dtype.kind in "fc":
            check(np.multiply, self, other)
        return times(self, other)

    plain = cls.__itruediv__
    cls.__truediv__, cls.__itruediv__, cls.__imul__ = true_divide, divide_in_place, times_in_place


for cls in (_lil._lil_base, _dok._dok_base):
    corrected(cls)
sys.argv = sys.argv[1:]
runpy.run_path(sys.argv[0], run_name="__main__")
