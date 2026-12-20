"""Matrix-free products for dense optimization."""
import numpy as np
from scipy.optimize import LinearOperator as _LinearOperator


class LinearOperator(_LinearOperator):
    # The existing matrix-vector interface, including SciPy's dtype probe.
    def __init__(self, shape, matvec, *, dtype=None):
        self._matvec = matvec
        if dtype is None:
            try:
                dtype = np.asarray(matvec(np.zeros(shape[1], dtype=np.int8))).dtype
            except NotImplementedError:
                raise
            except (OverflowError, TypeError, RuntimeError):
                dtype = np.int64
        super().__init__(dtype, shape)

    def _matmat(self, X):
        return np.hstack([self.matvec(col[:, None]) for col in X.T])
