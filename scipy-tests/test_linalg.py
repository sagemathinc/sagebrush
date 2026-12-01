"""scipy.linalg's dense direct solvers (lstsq, solve, cholesky, cho_factor, cho_solve), as SciPy 1.18.1's: types,
shapes, dtypes, ranks, warnings and errors exactly; the floating-point values as check() lines, within float64's
rtol 1e-13 (atol 1e-15) or float32's rtol 1e-6 (atol 1e-7), since LAPACK's GELSD, GETRS and POTRS round in their own
(and the CPU's OpenBLAS kernels') order. test/scipy-linalg.test.ts pins Sagebrush's own output, these values to the
bit, in linalg.out."""

import sys
import warnings

import numpy as np
from scipy import linalg
from _check import check

sys.tracebacklimit = 0
pending = []


def observation(value):
    if isinstance(value, tuple):
        return tuple(observation(x) for x in value)
    if isinstance(value, (np.ndarray, np.generic)):
        data = np.asarray(value).ravel().tolist()
        if value.dtype.kind == "f":
            # (the values follow as a check() line, numbered within the row)
            pending.append((data, value.dtype == np.float32))
            data = "check %d" % (len(pending) - 1)
        return type(value).__name__, str(value.dtype), value.shape, data
    return value


def row(name, func):
    del pending[:]
    try:
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            result = observation(func())
        print(name, result)
        for i, (data, single) in enumerate(pending):
            check("%s %d" % (name, i), data, 1e-6 if single else 1e-13, 1e-7 if single else 1e-15)
        for warning in caught:
            print(type(warning.message).__name__, str(warning.message))
    except Exception as exc:
        print(name, type(exc).__name__, str(exc))


tall = np.array([[1., 0.], [0., 1.], [1., 1.], [2., -1.]])
rhs = np.array([[1., 2.], [3., -1.], [2., 1.], [0., 4.]])
upper = np.array([[4., 2.], [99., 5.]])
nonsym = np.array([[3., 2.], [4., 1.]])
singular = np.ones((2, 2))

row("gelsd residuals", lambda: linalg.lstsq(tall, rhs, lapack_driver="gelsd"))
row("gelsd vector residual", lambda: linalg.lstsq(tall, rhs[:, 0]))
row("gelsd rank cutoff", lambda: linalg.lstsq(np.diag([1., 1e-8]), [3., 2.], cond=1e-6))
row("gelsd duplicate columns", lambda: linalg.lstsq(np.ones((3, 2)), [2., 3., 4.]))
row("gelsd rank deficient", lambda: linalg.lstsq(np.array([[1., 0.], [1., 0.], [1., 0.]]), [2., 3., 4.]))
row("gelsd wide", lambda: linalg.lstsq(tall.T, [1., 2.]))
row("gelsd single precision", lambda: linalg.lstsq(tall.astype(np.float32), rhs[:, 1].astype(np.float32)))
row("gelsd batched", lambda: linalg.lstsq(np.stack((tall, tall * 2)), rhs))
row("gelsd no columns", lambda: linalg.lstsq(np.empty((2, 0)), [3., 4.]))
row("gelsd no rows", lambda: linalg.lstsq(np.empty((0, 3)), np.empty((0, 2))))
row("gelsd mismatch", lambda: linalg.lstsq(tall, [1., 2.]))
row("gelsd 1d input", lambda: linalg.lstsq(np.ones(2), [1., 2.]))
row("gelsd array-like a", lambda: linalg.lstsq([[1., 2.]], [3.]))
row("gelsd unknown driver", lambda: linalg.lstsq(tall, rhs, lapack_driver="invalid"))

row("solve general", lambda: linalg.solve(nonsym, [1., 2.], assume_a="gen"))
row("solve transposed", lambda: linalg.solve(nonsym, np.eye(2), assume_a="gen", transposed=True))
row("solve pos upper", lambda: linalg.solve(upper, [6., 7.], assume_a="pos"))
row("solve pos lower", lambda: linalg.solve(upper.T, [6., 7.], lower=True, assume_a="pos"))
row("solve batched", lambda: linalg.solve(np.stack((nonsym, nonsym * 2)), np.eye(2), assume_a="gen"))
row("solve scalar", lambda: linalg.solve(2., [6., 10.], assume_a="gen"))
row("solve empty", lambda: linalg.solve(np.empty((0, 0), dtype=np.float32), np.empty(0, dtype=np.float32)))
row("solve singular", lambda: linalg.solve(singular, [1., 2.], assume_a="gen"))
row("solve pos singular", lambda: linalg.solve(singular, [1., 2.], assume_a="pos"))
row("solve mismatched rhs", lambda: linalg.solve(nonsym, [1., 2., 3.]))
row("solve unknown structure", lambda: linalg.solve(nonsym, [1., 2.], assume_a="invalid"))

row("cholesky upper", lambda: linalg.cholesky(upper))
row("cholesky lower", lambda: linalg.cholesky(upper.T, lower=True))
row("cholesky integer dtype", lambda: linalg.cholesky(np.eye(2, dtype=np.int16)))
row("cholesky bad pivot", lambda: linalg.cholesky(singular))
row("cholesky bad batch pivot", lambda: linalg.cholesky(np.stack((np.eye(2), singular))))
row("cholesky empty batch", lambda: linalg.cholesky(np.empty((0, 2, 2))))
row("cholesky nonsquare", lambda: linalg.cholesky(tall))
row("cholesky nonfinite", lambda: linalg.cholesky([[4., 2.], [np.nan, 5.]]))
row("cholesky ignore unused nan", lambda: linalg.cholesky([[4., 2.], [np.nan, 5.]], check_finite=False))

row("cho_factor upper", lambda: linalg.cho_factor(upper))
row("cho_factor lower", lambda: linalg.cho_factor(upper.T, lower=True))
row("cho_factor invalid list", lambda: linalg.cho_factor([[1., 2.]]))
row("cho_factor valid list", lambda: linalg.cho_factor([[1.]]))
row("cho_factor zero matrix", lambda: linalg.cho_factor(np.empty((0, 0)), lower=True))
row("cho_solve upper vector", lambda: linalg.cho_solve(linalg.cho_factor(upper), [6., 7.]))
row("cho_solve ignores other triangle", lambda: linalg.cho_solve(([[2., 1.], [99., 2.]], False), [6., 7.]))
row("cho_solve lower matrix", lambda: linalg.cho_solve(linalg.cho_factor(upper.T, lower=True), np.eye(2)))
row("cho_solve batched rhs", lambda: linalg.cho_solve(linalg.cho_factor(upper), np.stack((np.eye(2), 2 * np.eye(2)))))
row("cho_solve shape mismatch", lambda: linalg.cho_solve((upper, False), [6., 7., 8.]))

row("solve general singular batch", lambda: linalg.solve(np.stack((np.eye(2), singular, singular)), [1., 2.],
                                                         assume_a="gen"))
row("solve pos singular batch", lambda: linalg.solve(np.stack((np.eye(2), singular, singular)), [1., 2.],
                                                     assume_a="pos"))
tiny = 2.0 ** -60
row("solve general ill-conditioned", lambda: linalg.solve(np.diag([tiny, 1.]), [tiny, 1.], assume_a="gen"))
row("solve pos ill-conditioned", lambda: linalg.solve(np.diag([tiny, 1.]), [tiny, 1.], assume_a="pos"))
row("cho_solve batched factor", lambda: linalg.cho_solve(linalg.cho_factor(np.stack((upper, upper))), [6., 7.]))
# (the warning's rcond with ||A||_1 = 4, not 1; and a positive definite solve whose last bits are POTRS's
# multiplications by the diagonal's reciprocals, as OpenBLAS's trsm)
row("solve general ill-conditioned scaled", lambda: linalg.solve(np.diag([tiny, 4.]), [tiny, 4.], assume_a="gen"))
row("solve pos ill-conditioned scaled", lambda: linalg.solve(np.diag([tiny, 4.]), [tiny, 4.], assume_a="pos"))
row("solve pos reciprocal rounding", lambda: linalg.solve([[15., 2.], [2., 3.]], [30., 6.], assume_a="pos"))
row("cho_solve reciprocal rounding", lambda: linalg.cho_solve(linalg.cho_factor(np.array([[16., 2.], [2., 4.]])), [30., 6.]))
