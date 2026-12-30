"""scipy.optimize for Sagebrush: minimize (BFGS, CG, Nelder-Mead, L-BFGS-B,
Newton-CG, trust-ncg, trust-exact, and over the kernels of
_packs/descent_large_unconstrained.py dogleg, trust-krylov, TNC and trust-exact's
steps for Hessians that aren't tridiagonal; Powell, COBYLA and, in a box, COBYQA in
_packs/descent_derivative_free.py; with constraints, by methods of their own, SLSQP in
_packs/nonlinear_sqp_filter.py and trust-constr in _packs/interior_interior_filter.py),
fmin_l_bfgs_b, fmin_tnc, fmin_slsqp, linprog, milp, nnls, lsq_linear, minimize_scalar (Brent, bounded, golden), the line searches
they use, Bounds, LinearConstraint, NonlinearConstraint, BFGS, SR1, approx_fprime, the Rosenbrock test functions, and the
bracketing root finders brentq, brenth, bisect and ridder, plus
linear_sum_assignment for dense cost matrices.  Dense root and
least_squares are in _minpack.py and _lsq.py.  (Under CPython,
use SciPy itself.)

The algorithms are SciPy 1.18's scipy/optimize (BSD 3-Clause, see NOTICE.md),
followed line for line so that iterates, nfev, njev and nit are SciPy's:
_optimize.py, _linesearch.py, _dcsrch.py, _differentiable_functions.py's
ScalarFunction, _numdiff.py's dense differences, _minimize.py's minimize
(with its bounds handling) and minimize_scalar, _constraints.py's classes, and
L-BFGS-B: SciPy 1.18.1's src/lbfgsb.c (L-BFGS-B 3.0 in C) as Python and
_lbfgsb_py.py's driver, fmin_l_bfgs_b and LbfgsInvHessProduct.  The bracketing
root finders are written from the literature (Brent 1973, Ridders 1979) and
matched to SciPy 1.18.1's behaviour; brentq's, brenth's and
ridder's steps follow its scipy/optimize/Zeros.  The
assignment solver follows Crouse (2016) with SciPy's tie order.  What is not
ported (other methods, sparse differences) raises
NotImplementedError, never a plausible answer.

SciPy's _optimize.py has this notice at its head:

    optimize.py module by Travis E. Oliphant

    You may copy and use this module as you see fit with no
    guarantee implied provided you keep this notice in all copies.
"""
import functools
import sys
import sys as _sys
import warnings
from warnings import warn
from math import sqrt, fsum, nextafter, copysign, isqrt, isfinite
from itertools import chain as _lb_chain
from operator import index as _operator_index
from array import array as _array
from collections import namedtuple
import numpy as np
from numpy import asarray
from numpy.linalg import LinAlgError, cholesky
try:
    from _numpy import _admit_work
except ImportError:  # (this file under CPython, for scipy-tests' memory trace: no limit to admit against)
    def _admit_work(nbytes, what):
        pass

__all__ = ["minimize", "minimize_scalar", "OptimizeResult", "OptimizeWarning", "approx_fprime", "line_search",
           "brent", "golden", "bracket", "fminbound", "fmin", "fmin_bfgs", "fmin_cg", "fmin_l_bfgs_b", "rosen",
           "rosen_der", "rosen_hess", "rosen_hess_prod", "BracketError", "LineSearchWarning", "LbfgsInvHessProduct",
           "root", "least_squares", "Bounds", "brentq", "brenth", "bisect", "ridder", "RootResults",
           "linear_sum_assignment", "differential_evolution", "dual_annealing", "basinhopping",
           "quadratic_assignment", "direct", "fmin_tnc", "curve_fit", "fmin_powell", "fmin_cobyla", "newton_krylov",
           "broyden1", "anderson", "NoConvergence", "linprog", "LinearConstraint", "milp", "NonlinearConstraint",
           "fmin_slsqp", "HessianUpdateStrategy", "BFGS", "SR1", "isotonic_regression", "nnls", "lsq_linear"]


def _unsupported(what):
    raise NotImplementedError("scipy.optimize: %s is not in Sagebrush's scipy subset" % what)


def _workers_map(workers):
    # (SciPy's `workers`, read where a finite difference first needs it, so an analytic gradient never reads it: a
    # false value is the builtin map, a callable is used as workers(fun, iterable), anything else is read with int():
    # 1 is the builtin map, -1 and ints above 1 a multiprocessing pool, which Sagebrush does not have, other ints a
    # RuntimeError; int() of an array is NumPy's, only for 0-d arrays)
    if not workers:
        return map
    if callable(workers):
        return workers
    if isinstance(workers, np.ndarray) and workers.ndim != 0:
        raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
    n = int(workers)
    if n == 1:
        return map
    if n == -1 or n > 1:
        _unsupported("workers=%d (a process pool; pass workers=1 or a map-like callable)" % n)
    raise RuntimeError("Number of workers specified must be -1, an int >= 1, or a map-like callable")


def _admit(nbytes, what):
    # (the working memory a step keeps at once, admitted against the array limit before its first array is made:
    # each array's own check alone would let several, each under the limit, together exceed it; MemoryError if not)
    _admit_work(nbytes, what)


class HessianUpdateStrategy:

    def initialize(self, n, approx_type):
        raise NotImplementedError("The method ``initialize(n, approx_type)`` is not implemented.")

    def update(self, delta_x, delta_grad):
        raise NotImplementedError("The method ``update(delta_x, delta_grad)`` is not implemented.")

    def dot(self, p):
        raise NotImplementedError("The method ``dot(p)`` is not implemented.")

    def get_matrix(self):
        raise NotImplementedError("The method ``get_matrix(p)`` is not implemented.")

    def __matmul__(self, p):
        return self.dot(p)


class FullHessianUpdateStrategy(HessianUpdateStrategy):
    # (one matrix M, the Hessian's or its inverse's, kept symmetric; SciPy keeps a triangle)

    def __init__(self, init_scale='auto'):
        self.init_scale = init_scale
        self.first_iteration = self.approx_type = self.B = self.H = None

    def initialize(self, n, approx_type):
        self.first_iteration = True
        self.n = n
        self.approx_type = approx_type
        if approx_type not in ('hess', 'inv_hess'):
            raise ValueError("`approx_type` must be 'hess' or 'inv_hess'.")
        self._M = np.eye(n, dtype=float)

    @property
    def _M(self):
        return self.B if self.approx_type == 'hess' else self.H

    @_M.setter
    def _M(self, M):
        if self.approx_type == 'hess':
            self.B = M
        else:
            self.H = M

    def _auto_scale(self, delta_x, delta_grad):
        s_norm2 = np.dot(delta_x, delta_x)
        y_norm2 = np.dot(delta_grad, delta_grad)
        ys = np.abs(np.dot(delta_grad, delta_x))
        if ys == 0.0 or y_norm2 == 0 or s_norm2 == 0:
            return 1
        return y_norm2 / ys if self.approx_type == 'hess' else ys / y_norm2

    def _update_implementation(self, delta_x, delta_grad):
        raise NotImplementedError("The method ``_update_implementation`` is not implemented.")

    def update(self, delta_x, delta_grad):
        if np.all(delta_x == 0.0):
            return
        if np.all(delta_grad == 0.0):
            warn('delta_grad == 0.0. Check if the approximated function is linear. If the function is linear better '
                 'results can be obtained by defining the Hessian as zero instead of using quasi-Newton '
                 'approximations.', UserWarning, stacklevel=2)
            return
        if self.first_iteration:
            if isinstance(self.init_scale, str) and self.init_scale == "auto":
                scale = self._auto_scale(delta_x, delta_grad)
            else:
                scale = self.init_scale
            if np.size(scale) == 1:
                self._M = self._M * float(scale)
            elif np.iscomplexobj(scale):
                raise TypeError("init_scale contains complex elements, must be real.")
            else:
                shape, scale = np.shape(self._M), np.array(scale, dtype=float)
                if shape != np.shape(scale):
                    raise ValueError("If init_scale is an array, it must have the "
                                     f"dimensions of the hess/inv_hess: {shape}. Got {np.shape(scale)}.")
                if not issymmetric(scale):
                    raise ValueError("If init_scale is an array, it must be symmetric (passing "
                                     "scipy.linalg.issymmetric) to be an approximation of a hess/inv_hess.")
                self._M = scale
            self.first_iteration = False
        self._update_implementation(delta_x, delta_grad)

    def _pair(self, delta_x, delta_grad):
        return (delta_x, delta_grad) if self.approx_type == 'hess' else (delta_grad, delta_x)

    def dot(self, p):
        return np.dot(self._M, p)

    def get_matrix(self):
        return np.copy(self._M)


class BFGS(FullHessianUpdateStrategy):

    def __init__(self, exception_strategy='skip_update', min_curvature=None, init_scale='auto'):
        if exception_strategy not in ('skip_update', 'damp_update'):
            raise ValueError("`exception_strategy` must be 'skip_update' or 'damp_update'.")
        if min_curvature is None:
            min_curvature = 1e-8 if exception_strategy == 'skip_update' else 0.2
        self.min_curvature = min_curvature
        super().__init__(init_scale)
        self.exception_strategy = exception_strategy

    def _update_implementation(self, delta_x, delta_grad):
        w, z = self._pair(delta_x, delta_grad)
        wz = np.dot(w, z)
        Mw = self @ w
        wMw = Mw.dot(w)
        if wMw <= 0.0:
            self._M = self._auto_scale(delta_x, delta_grad) * np.eye(self.n, dtype=float)
            Mw = self @ w
            wMw = Mw.dot(w)
        if wz <= self.min_curvature * wMw:
            if self.exception_strategy == 'skip_update':
                return
            update_factor = (1 - self.min_curvature) / (1 - wz / wMw)
            z = update_factor * z + (1 - update_factor) * Mw
            wz = np.dot(w, z)
        if self.approx_type == 'hess':
            self.B = self.B + np.outer(z / wz, z) - np.outer(Mw / wMw, Mw)
        else:
            t = np.outer(z, Mw / wz)
            self.H = self.H - (t + t.T) + np.outer((wz + wMw) / wz ** 2 * z, z)


class SR1(FullHessianUpdateStrategy):

    def __init__(self, min_denominator=1e-8, init_scale='auto'):
        self.min_denominator = min_denominator
        super().__init__(init_scale)

    def _update_implementation(self, delta_x, delta_grad):
        w, z = self._pair(delta_x, delta_grad)
        rest = z - self @ w
        denominator = np.dot(w, rest)
        if np.abs(denominator) <= self.min_denominator * np.linalg.norm(w) * np.linalg.norm(rest):
            return
        self._M = self._M + np.outer(rest / denominator, rest)


def wrapped_inspect_signature(callback):
    import inspect  # (only _wrap_callback and fixed variables ask, for the intermediate_result form)
    try:
        return inspect.signature(callback)
    except ValueError as e:
        # (a built-in function or type: Sagebrush has no signature for many that CPython has one for, and none of them
        # has a parameter intermediate_result)
        if "no signature found for builtin" not in str(e) and not (
                isinstance(callback, type) and callback.__module__ in ("builtins", "numpy")):
            raise
        return inspect.Signature()


def issymmetric(a):
    return np.array_equal(a, np.transpose(a))


def _check_positive_definite(Hk):
    def is_pos_def(A):
        if issymmetric(A):
            try:
                cholesky(A)
                return True
            except LinAlgError:
                return False
        else:
            return False
    if Hk is not None:
        if not is_pos_def(Hk):
            raise ValueError("'hess_inv0' matrix isn't positive definite.")


class LinearOperator:
    # (scipy.sparse.linalg's LinearOperator, what LbfgsInvHessProduct uses of it: shape, dtype, matvec, matmat, dot,
    # @ and *; its adjoint and its arithmetic are not here)
    ndim = 2

    def __init__(self, dtype, shape):
        if dtype is not None:
            dtype = np.dtype(dtype)
        shape = tuple(shape)
        if not (len(shape) == 2 and all(isinstance(v, (int, np.integer)) and v >= 0 for v in shape)):
            raise ValueError(f"invalid shape {shape!r} (must be 2-d)")
        self.dtype = dtype
        self.shape = shape

    def matvec(self, x):
        x = np.asanyarray(x)
        M, N = self.shape
        if x.shape != (N,) and x.shape != (N, 1):
            raise ValueError('dimension mismatch')
        y = np.asarray(self._matvec(x))
        if x.ndim == 1:
            y = y.reshape(M)
        elif x.ndim == 2:
            y = y.reshape(M, 1)
        else:
            raise ValueError('invalid shape returned by user-defined matvec()')
        return y

    def matmat(self, X):
        X = np.asanyarray(X)
        if X.ndim != 2:
            raise ValueError(f'expected 2-d ndarray or matrix, not {X.ndim}-d')
        if X.shape[0] != self.shape[1]:
            raise ValueError(f'dimension mismatch: {self.shape}, {X.shape}')
        return self._matmat(X)

    def dot(self, x):
        if isinstance(x, LinearOperator):
            _unsupported("a product of LinearOperators")
        elif np.isscalar(x):
            _unsupported("a LinearOperator times a scalar")
        x = np.asarray(x)
        if x.ndim == 1 or (x.ndim == 2 and x.shape[1] == 1):
            return self.matvec(x)
        elif x.ndim == 2:
            return self.matmat(x)
        raise ValueError(f'expected 1-d or 2-d array or matrix, got {x!r}')

    def __call__(self, x):
        return self.dot(x)

    def __mul__(self, x):
        return self.dot(x)

    def __matmul__(self, other):
        if np.isscalar(other):
            raise ValueError("Scalar operands are not allowed, use '*' instead")
        return self.dot(other)

    def rmatvec(self, x):
        _unsupported("LinearOperator.rmatvec")

    def rmatmat(self, X):
        _unsupported("LinearOperator.rmatmat")

    def adjoint(self):
        _unsupported("LinearOperator.adjoint")

    def transpose(self):
        _unsupported("LinearOperator.transpose")

    def __repr__(self):
        M, N = self.shape
        dt = 'unspecified dtype' if self.dtype is None else 'dtype=' + str(self.dtype)
        return f'<{M}x{N} {self.__class__.__name__} with {dt}>'


class sps:
    # (no scipy.sparse here: a Hessian is never a sparse array)
    @staticmethod
    def issparse(a):
        return False


def _floating(x):
    # (SciPy's xp_promote(..., force_floating=True): the Rosenbrock derivatives of integers are float64, with no
    # integer overflow and nothing truncated)
    x = np.asarray(x)
    return x if x.dtype.kind in "fc" else x.astype(float)


def rosen(x):
    x = np.asarray(x)
    r = np.sum(100.0 * (x[1:] - x[:-1] ** 2.0) ** 2.0 + (1 - x[:-1]) ** 2.0, axis=0)
    return r


def rosen_der(x):
    x = _floating(x)
    xm = x[1:-1]
    xm_m1 = x[:-2]
    xm_p1 = x[2:]
    der = np.zeros_like(x)
    der[1:-1] = (200 * (xm - xm_m1 ** 2) - 400 * (xm_p1 - xm ** 2) * xm - 2 * (1 - xm))
    der[0] = -400 * x[0] * (x[1] - x[0] ** 2) - 2 * (1 - x[0])
    der[-1] = 200 * (x[-1] - x[-2] ** 2)
    return der


def rosen_hess(x):
    x = np.atleast_1d(_floating(x))
    _admit(max(8, x.dtype.itemsize) * 4 * len(x) * len(x), "rosen_hess")
    H = np.diag(-400 * x[:-1], 1) - np.diag(400 * x[:-1], -1)
    diagonal = np.zeros(len(x), dtype=x.dtype)
    diagonal[0] = 1200 * x[0] ** 2 - 400 * x[1] + 2
    diagonal[-1] = 200
    diagonal[1:-1] = 202 + 1200 * x[1:-1] ** 2 - 400 * x[2:]
    H = H + np.diag(diagonal)
    return H


def rosen_hess_prod(x, p):
    x = np.atleast_1d(_floating(x))
    p = np.asarray(p, dtype=x.dtype)
    Hp = np.zeros(len(x), dtype=x.dtype)
    Hp[0] = (1200 * x[0] ** 2 - 400 * x[1] + 2) * p[0] - 400 * x[0] * p[1]
    Hp[1:-1] = (-400 * x[:-2] * p[:-2] + (202 + 1200 * x[1:-1] ** 2 - 400 * x[2:]) * p[1:-1] - 400 * x[1:-1] * p[2:])
    Hp[-1] = -400 * x[-2] * p[-2] + 200 * p[-1]
    return Hp


def approx_derivative(fun, x0, method='3-point', rel_step=None, abs_step=None, f0=None, bounds=(-np.inf, np.inf),
                      sparsity=None, as_linear_operator=False, args=(), kwargs=None, full_output=False, workers=None):
    if method not in ['2-point', '3-point', 'cs']:
        raise ValueError(f"Unknown method '{method}'. ")
    if sparsity is not None:
        _unsupported("approx_derivative's sparsity")
    if as_linear_operator:
        _unsupported("approx_derivative's as_linear_operator")
    info_dict = {'nfev': None}
    _x = np.atleast_1d(np.asarray(x0))
    _dtype = np.float64
    if np.issubdtype(_x.dtype, np.floating):
        _dtype = _x.dtype
    x0 = _x.astype(_dtype)
    if x0.ndim > 1:
        raise ValueError('`x0` must have at most 1 dimension.')
    lb, ub = _prepare_bounds(bounds, x0)
    if lb.shape != x0.shape or ub.shape != x0.shape:
        raise ValueError('Inconsistent shapes between bounds and `x0`.')
    if kwargs is None:
        kwargs = {}
    fun_wrapped = _Fun_Wrapper(fun, x0, args, kwargs)
    nfev = _nfev = 0
    if f0 is None:
        f0 = fun_wrapped(x0)
        nfev = 1
    else:
        f0 = np.atleast_1d(f0)
        if f0.ndim > 1:
            raise ValueError('`f0` passed has more than 1 dimension.')
    if np.any((x0 < lb) | (x0 > ub)):
        raise ValueError('`x0` violates bound constraints.')
    if abs_step is None:
        h = _compute_absolute_step(rel_step, x0, f0, method)
    else:
        sign_x0 = (x0 >= 0).astype(x0.dtype) * 2 - 1
        h = abs_step
        dx = x0 + h - x0
        h = np.where(dx == 0, _eps_for_method(x0.dtype, f0.dtype, method) * sign_x0 * np.maximum(1.0, np.abs(x0)), h)
        h = h.astype(x0.dtype)
    if method == '2-point':
        h, use_one_sided = _adjust_scheme_to_bounds(x0, h, 1, '1-sided', lb, ub)
    elif method == '3-point':
        h, use_one_sided = _adjust_scheme_to_bounds(x0, h, 1, '2-sided', lb, ub)
    elif method == 'cs':
        use_one_sided = False
    J, _nfev = _dense_difference(fun_wrapped, x0, f0, h, use_one_sided, method, _workers_map(workers))
    if full_output:
        nfev += _nfev
        info_dict['nfev'] = nfev
        return (J, info_dict)
    else:
        return J


def _dense_difference(fun, x0, f0, h, use_one_sided, method, workers):
    # (SciPy's, each difference written into the Jacobian as it is made rather than all of them kept in lists first,
    # and 3-point's steps computed as the scalars SciPy reads from a second copy of each point: the same arithmetic,
    # so the same values, with one n x m array the peak, admitted with everything kept beside it, charged at 16
    # bytes an element: approx_derivative's own vectors (x0, the bounds, the steps and their temporaries: 12 n),
    # the points made (two for 3-point, and a copy the function may make: 4 n) and the function's values and the
    # difference's temporaries (8 m); scipy-tests/test_optimize_memory.py traces the true peak against it)
    m = f0.size
    n = x0.size
    nfev = 0
    result_type = np.result_type(x0, f0, 1.0)
    _admit(np.dtype(result_type).itemsize * n * m + 16 * (16 * n + 8 * m), "approx_derivative")
    J_transposed = np.empty((n, m), dtype=result_type)
    if method == '2-point':

        def x_generator2(x0, h):
            for i in range(n):
                x1 = np.copy(x0)
                x1[i] = x0[i] + h[i]
                yield x1
        k = 0
        for i, f_eval in enumerate(workers(fun, x_generator2(x0, h))):
            J_transposed[i] = (f_eval - f0) / (x0[i] + h[i] - x0[i])
            k += 1
        nfev += k
    elif method == '3-point':

        def x_generator3(x0, h, use_one_sided):
            for i, one_sided in enumerate(use_one_sided):
                x1 = np.copy(x0)
                x2 = np.copy(x0)
                if one_sided:
                    x1[i] = x0[i] + h[i]
                    x2[i] = x0[i] + 2 * h[i]
                else:
                    x1[i] = x0[i] - h[i]
                    x2[i] = x0[i] + h[i]
                yield x1
                yield x2
        f_evals = iter(workers(fun, x_generator3(x0, h, use_one_sided)))
        k = 0
        for i, one_sided in enumerate(use_one_sided):
            f1 = next(f_evals)
            f2 = next(f_evals)
            if one_sided:
                J_transposed[i] = (-3.0 * f0 + 4 * f1 - f2) / ((x0[i] + 2 * h[i]) - x0[i])
            else:
                J_transposed[i] = (f2 - f1) / ((x0[i] + h[i]) - (x0[i] - h[i]))
            k += 1
        nfev += 2 * k
    elif method == 'cs':

        def x_generator_cs(x0, h):
            for i in range(n):
                xc = x0.astype(complex, copy=True)
                xc[i] += h[i] * 1j
                yield xc
        k = 0
        for i, (f1, hi) in enumerate(zip(workers(fun, x_generator_cs(x0, h)), h)):
            J_transposed[i] = f1.imag / hi
            k += 1
        nfev += k
    else:
        raise RuntimeError('Never be here.')
    if m == 1:
        J_transposed = np.ravel(J_transposed)
    return (J_transposed.T, nfev)


class _RichResult(dict):

    def __getattr__(self, name):
        try:
            return self[name]
        except KeyError as e:
            raise AttributeError(name) from e
    __setattr__ = dict.__setitem__
    __delattr__ = dict.__delitem__

    def __repr__(self):
        order_keys = ['message', 'success', 'status', 'fun', 'funl', 'x', 'xl', 'col_ind', 'nit', 'lower', 'upper', 'eqlin', 'ineqlin', 'converged', 'flag', 'function_calls', 'iterations', 'root']
        order_keys = getattr(self, '_order_keys', order_keys)
        omit_keys = {'slack', 'con', 'crossover_nit', '_order_keys'}

        def key(item):
            try:
                return order_keys.index(item[0].lower())
            except ValueError:
                return np.inf

        def omit_redundant(items):
            for item in items:
                if item[0] in omit_keys:
                    continue
                yield item

        def item_sorter(d):
            return sorted(omit_redundant(d.items()), key=key)
        if self.keys():
            return _dict_formatter(self, sorter=item_sorter)
        else:
            return self.__class__.__name__ + '()'

    def __dir__(self):
        return list(self.keys())




def _indenter(s, n=0):
    split = s.split('\n')
    indent = ' ' * n
    return ('\n' + indent).join(split)




def _float_formatter_10(x):
    if np.isposinf(x):
        return '       inf'
    elif np.isneginf(x):
        return '      -inf'
    elif np.isnan(x):
        return '       nan'
    return np.format_float_scientific(x, precision=3, pad_left=2, unique=False)




def _dict_formatter(d, n=0, mplus=1, sorter=None):
    if isinstance(d, dict):
        m = max(map(len, list(d.keys()))) + mplus
        s = '\n'.join([k.rjust(m) + ': ' + _indenter(_dict_formatter(v, m + n + 2, 0, sorter), m + 2) for k, v in sorter(d)])
    else:
        with np.printoptions(linewidth=76 - n, edgeitems=2, threshold=12, formatter={'float_kind': _float_formatter_10}):
            s = str(d)
    return s




def _call_callback_maybe_halt(callback, res):
    if callback is None:
        return False
    try:
        callback(res)
        return False
    except StopIteration:
        callback.stop_iteration = True
        return True




class _ScalarFunctionWrapper:

    def __init__(self, f, args=None):
        self.f = f
        self.args = [] if args is None else args
        self.nfev = 0

    def __call__(self, x):
        fx = self.f(np.copy(x), *self.args)
        self.nfev += 1
        if not np.isscalar(fx):
            _dt = getattr(fx, 'dtype', np.dtype(np.float64))
            try:
                fx = _dt.type(np.asarray(fx).item())
            except (TypeError, ValueError) as e:
                raise ValueError('The user-provided objective function must return a scalar value.') from e
        return fx




class MemoizeJac:

    def __init__(self, fun):
        self.fun = fun
        self.jac = None
        self._value = None
        self.x = None

    def _compute_if_needed(self, x, *args):
        if not np.all(x == self.x) or self._value is None or self.jac is None:
            self.x = np.asarray(x).copy()
            fg = self.fun(x, *args)
            self.jac = fg[1]
            self._value = fg[0]

    def __call__(self, x, *args):
        self._compute_if_needed(x, *args)
        return self._value

    def derivative(self, x, *args):
        self._compute_if_needed(x, *args)
        return self.jac




_epsilon = np.sqrt(np.finfo(float).eps)  # (np.float64, as SciPy's: a Python float takes the steps of a float32 x0 in float32)




_status_message = {'success': 'Optimization terminated successfully.', 'maxfev': 'Maximum number of function evaluations has been exceeded.', 'maxiter': 'Maximum number of iterations has been exceeded.', 'pr_loss': 'Desired error not necessarily achieved due to precision loss.', 'nan': 'NaN result encountered.', 'out_of_bounds': 'The result is outside of the provided bounds.'}




class OptimizeResult(_RichResult):
    pass




class OptimizeWarning(UserWarning):
    pass




def _check_unknown_options(unknown_options):
    if unknown_options:
        msg = ', '.join(map(str, unknown_options.keys()))
        warnings.warn(f'Unknown solver options: {msg}', OptimizeWarning, stacklevel=4)




def is_finite_scalar(x):
    return np.size(x) == 1 and np.isfinite(x)




def vecnorm(x, ord=2):
    if ord == np.inf:
        return np.amax(np.abs(x))
    elif ord == -np.inf:
        return np.amin(np.abs(x))
    else:
        return np.sum(np.abs(x) ** ord, axis=0) ** (1.0 / ord)




def _prepare_scalar_function(fun, x0, jac=None, args=(), bounds=None, epsilon=None, finite_diff_rel_step=None, hess=None, workers=None):
    if callable(jac):
        grad = jac
    elif jac in FD_METHODS:
        epsilon = None
        grad = jac
    else:
        grad = '2-point'
        epsilon = epsilon
    if hess is None:

        def hess(x, *args):
            return None
    if bounds is None:
        bounds = (-np.inf, np.inf)
    workers = workers or map
    sf = ScalarFunction(fun, x0, args, grad, hess, finite_diff_rel_step, bounds, epsilon=epsilon, workers=workers)
    return sf




def _wrap_scalar_function(function, args):
    ncalls = [0]
    if function is None:
        return (ncalls, None)

    def function_wrapper(x, *wrapper_args):
        ncalls[0] += 1
        fx = function(np.copy(x), *wrapper_args + args)
        if not np.isscalar(fx):
            _dt = getattr(fx, 'dtype', np.dtype(np.float64))
            try:
                fx = _dt.type(np.asarray(fx).item())
            except (TypeError, ValueError) as e:
                raise ValueError('The user-provided objective function must return a scalar value.') from e
        return fx
    return (ncalls, function_wrapper)




class _MaxFuncCallError(RuntimeError):
    pass




def _wrap_scalar_function_maxfun_validation(function, args, maxfun):
    ncalls = [0]
    if function is None:
        return (ncalls, None)

    def function_wrapper(x, *wrapper_args):
        if ncalls[0] >= maxfun:
            raise _MaxFuncCallError('Too many function calls')
        ncalls[0] += 1
        fx = function(np.copy(x), *wrapper_args + args)
        if not np.isscalar(fx):
            _dt = getattr(fx, 'dtype', np.dtype(np.float64))
            try:
                fx = _dt.type(np.asarray(fx).item())
            except (TypeError, ValueError) as e:
                raise ValueError('The user-provided objective function must return a scalar value.') from e
        return fx
    return (ncalls, function_wrapper)


# SciPy 1.18.1, scipy/optimize/_optimize.py (BSD-3-Clause, see NOTICE.md).
# Keep the default argsort even on ties: vertex order affects the next centroid.
def _minimize_neldermead(func, x0, args=(), callback=None, maxiter=None, maxfev=None, disp=False, return_all=False, initial_simplex=None, xatol=0.0001, fatol=0.0001, adaptive=False, bounds=None, **unknown_options):
    _check_unknown_options(unknown_options)
    maxfun = maxfev
    retall = return_all
    x0 = np.atleast_1d(x0).flatten()
    dtype = x0.dtype if np.issubdtype(x0.dtype, np.inexact) else np.float64
    x0 = np.asarray(x0, dtype=dtype)
    if adaptive:
        dim = float(len(x0))
        rho = 1
        chi = 1 + 2 / dim
        psi = 0.75 - 1 / (2 * dim)
        sigma = 1 - 1 / dim
    else:
        rho = 1
        chi = 2
        psi = 0.5
        sigma = 0.5
    nonzdelt = 0.05
    zdelt = 0.00025
    if bounds is not None:
        lower_bound, upper_bound = (bounds.lb, bounds.ub)
        if (lower_bound > upper_bound).any():
            raise ValueError('Nelder Mead - one of the lower bounds is greater than an upper bound.')
        if np.any(lower_bound > x0) or np.any(x0 > upper_bound):
            warnings.warn('Initial guess is not within the specified bounds', OptimizeWarning, stacklevel=3)
    if bounds is not None:
        x0 = np.clip(x0, lower_bound, upper_bound)
    _admit(max(8, x0.dtype.itemsize) * 5 * (len(x0) + 1) * len(x0), "Nelder-Mead's simplex")
    if initial_simplex is None:
        N = len(x0)
        sim = np.empty((N + 1, N), dtype=x0.dtype)
        sim[0] = x0
        for k in range(N):
            y = np.array(x0, copy=True)
            if y[k] != 0:
                y[k] = (1 + nonzdelt) * y[k]
            else:
                y[k] = zdelt
            sim[k + 1] = y
    else:
        sim = np.atleast_2d(initial_simplex).copy()
        dtype = sim.dtype if np.issubdtype(sim.dtype, np.inexact) else np.float64
        sim = np.asarray(sim, dtype=dtype)
        if sim.ndim != 2 or sim.shape[0] != sim.shape[1] + 1:
            raise ValueError('`initial_simplex` should be an array of shape (N+1,N)')
        if len(x0) != sim.shape[1]:
            raise ValueError('Size of `initial_simplex` is not consistent with `x0`')
        N = sim.shape[1]
    if retall:
        allvecs = [sim[0]]
    if maxiter is None and maxfun is None:
        maxiter = N * 200
        maxfun = N * 200
    elif maxiter is None:
        if maxfun == np.inf:
            maxiter = N * 200
        else:
            maxiter = np.inf
    elif maxfun is None:
        if maxiter == np.inf:
            maxfun = N * 200
        else:
            maxfun = np.inf
    if bounds is not None:
        msk = sim > upper_bound
        sim = np.where(msk, 2 * upper_bound - sim, sim)
        sim = np.clip(sim, lower_bound, upper_bound)
    one2np1 = list(range(1, N + 1))
    fsim = np.full((N + 1,), np.inf, dtype=float)
    fcalls, func = _wrap_scalar_function_maxfun_validation(func, args, maxfun)
    try:
        for k in range(N + 1):
            fsim[k] = func(sim[k])
    except _MaxFuncCallError:
        pass
    finally:
        ind = np.argsort(fsim)
        sim = np.take(sim, ind, 0)
        fsim = np.take(fsim, ind, 0)
    ind = np.argsort(fsim)
    fsim = np.take(fsim, ind, 0)
    sim = np.take(sim, ind, 0)
    iterations = 1
    while fcalls[0] < maxfun and iterations < maxiter:
        try:
            if np.max(np.ravel(np.abs(sim[1:] - sim[0]))) <= xatol and np.max(np.abs(fsim[0] - fsim[1:])) <= fatol:
                break
            xbar = np.add.reduce(sim[:-1], 0) / N
            xr = (1 + rho) * xbar - rho * sim[-1]
            if bounds is not None:
                xr = np.clip(xr, lower_bound, upper_bound)
            fxr = func(xr)
            doshrink = 0
            if fxr < fsim[0]:
                xe = (1 + rho * chi) * xbar - rho * chi * sim[-1]
                if bounds is not None:
                    xe = np.clip(xe, lower_bound, upper_bound)
                fxe = func(xe)
                if fxe < fxr:
                    sim[-1] = xe
                    fsim[-1] = fxe
                else:
                    sim[-1] = xr
                    fsim[-1] = fxr
            elif fxr < fsim[-2]:
                sim[-1] = xr
                fsim[-1] = fxr
            else:
                if fxr < fsim[-1]:
                    xc = (1 + psi * rho) * xbar - psi * rho * sim[-1]
                    if bounds is not None:
                        xc = np.clip(xc, lower_bound, upper_bound)
                    fxc = func(xc)
                    if fxc <= fxr:
                        sim[-1] = xc
                        fsim[-1] = fxc
                    else:
                        doshrink = 1
                else:
                    xcc = (1 - psi) * xbar + psi * sim[-1]
                    if bounds is not None:
                        xcc = np.clip(xcc, lower_bound, upper_bound)
                    fxcc = func(xcc)
                    if fxcc < fsim[-1]:
                        sim[-1] = xcc
                        fsim[-1] = fxcc
                    else:
                        doshrink = 1
                if doshrink:
                    for j in one2np1:
                        sim[j] = sim[0] + sigma * (sim[j] - sim[0])
                        if bounds is not None:
                            sim[j] = np.clip(sim[j], lower_bound, upper_bound)
                        fsim[j] = func(sim[j])
            iterations += 1
        except _MaxFuncCallError:
            pass
        ind = np.argsort(fsim)
        sim = np.take(sim, ind, 0)
        fsim = np.take(fsim, ind, 0)
        if retall:
            allvecs.append(sim[0])
        intermediate_result = OptimizeResult(x=sim[0], fun=fsim[0])
        if _call_callback_maybe_halt(callback, intermediate_result):
            break
    x = sim[0]
    fval = np.min(fsim)
    warnflag = 0
    if fcalls[0] >= maxfun:
        warnflag = 1
        msg = _status_message['maxfev']
        if disp:
            warnings.warn(msg, RuntimeWarning, stacklevel=3)
    elif iterations >= maxiter:
        warnflag = 2
        msg = _status_message['maxiter']
        if disp:
            warnings.warn(msg, RuntimeWarning, stacklevel=3)
    else:
        msg = _status_message['success']
        if disp:
            print(msg)
            print(f'         Current function value: {fval:f}')
            print(f'         Iterations: {iterations:d}')
            print(f'         Function evaluations: {fcalls[0]:d}')
    result = OptimizeResult(fun=fval, nit=iterations, nfev=fcalls[0], status=warnflag, success=warnflag == 0, message=msg, x=x, final_simplex=(sim, fsim))
    if retall:
        result['allvecs'] = allvecs
    return result




def approx_fprime(xk, f, epsilon=_epsilon, *args):
    xk = np.asarray(xk, float)
    f0 = f(xk, *args)
    return approx_derivative(f, xk, method='2-point', abs_step=epsilon, args=args, f0=f0)




class _LineSearchError(RuntimeError):
    pass




def _line_search_wolfe12(f, fprime, xk, pk, gfk, old_fval, old_old_fval, **kwargs):
    extra_condition = kwargs.pop('extra_condition', None)
    dot = kwargs.pop('_dot', np.dot)
    ret = _search_wolfe1(dot, f, fprime, xk, pk, gfk, old_fval, old_old_fval, **kwargs)
    if ret[0] is not None and extra_condition is not None:
        xp1 = xk + ret[0] * pk
        if not extra_condition(ret[0], xp1, ret[3], ret[5]):
            ret = (None,)
    if ret[0] is None:
        with warnings.catch_warnings():
            warnings.simplefilter('ignore', LineSearchWarning)
            kwargs2 = {}
            for key in ('c1', 'c2', 'amax'):
                if key in kwargs:
                    kwargs2[key] = kwargs[key]
            ret = _search_wolfe2(dot, f, fprime, xk, pk, gfk, old_fval, old_old_fval, extra_condition=extra_condition, **kwargs2)
    if ret[0] is None:
        raise _LineSearchError()
    return ret




def _minimize_bfgs(fun, x0, args=(), jac=None, callback=None, gtol=1e-05, norm=np.inf, eps=_epsilon, maxiter=None, disp=False, return_all=False, finite_diff_rel_step=None, xrtol=0, c1=0.0001, c2=0.9, hess_inv0=None, workers=None, **unknown_options):
    _check_unknown_options(unknown_options)
    _check_positive_definite(hess_inv0)
    retall = return_all
    x0 = asarray(x0).flatten()
    if x0.ndim == 0:
        x0 = x0.reshape((1,))
    _admit(8 * 8 * len(x0) * len(x0), "BFGS's inverse Hessian")
    if maxiter is None:
        maxiter = len(x0) * 200
    sf = _prepare_scalar_function(fun, x0, jac, args=args, epsilon=eps, finite_diff_rel_step=finite_diff_rel_step, workers=workers)
    f = sf.fun
    myfprime = sf.grad
    old_fval = f(x0)
    gfk = myfprime(x0)
    k = 0
    N = len(x0)
    I = np.eye(N, dtype=int)
    Hk = I if hess_inv0 is None else hess_inv0
    old_old_fval = old_fval + np.linalg.norm(gfk) / 2
    xk = x0
    if retall:
        allvecs = [x0]
    warnflag = 0
    gnorm = vecnorm(gfk, ord=norm)
    while gnorm > gtol and k < maxiter:
        pk = -np.dot(Hk, gfk)
        try:
            alpha_k, fc, gc, old_fval, old_old_fval, gfkp1 = _line_search_wolfe12(f, myfprime, xk, pk, gfk, old_fval, old_old_fval, amin=1e-100, amax=1e+100, c1=c1, c2=c2)
        except _LineSearchError:
            warnflag = 2
            break
        sk = alpha_k * pk
        xkp1 = xk + sk
        if retall:
            allvecs.append(xkp1)
        xk = xkp1
        if gfkp1 is None:
            gfkp1 = myfprime(xkp1)
        yk = gfkp1 - gfk
        gfk = gfkp1
        k += 1
        intermediate_result = OptimizeResult(x=xk, fun=old_fval)
        if _call_callback_maybe_halt(callback, intermediate_result):
            break
        gnorm = vecnorm(gfk, ord=norm)
        if gnorm <= gtol:
            break
        if alpha_k * vecnorm(pk) <= xrtol * (xrtol + vecnorm(xk)):
            break
        if not np.isfinite(old_fval):
            warnflag = 2
            break
        rhok_inv = np.dot(yk, sk)
        if rhok_inv == 0.0:
            rhok = 1000.0
            if disp:
                msg = 'Divide-by-zero encountered: rhok assumed large'
                _print_success_message_or_warn(True, msg)
        else:
            rhok = 1.0 / rhok_inv
        A1 = I - sk[:, np.newaxis] * yk[np.newaxis, :] * rhok
        A2 = I - yk[:, np.newaxis] * sk[np.newaxis, :] * rhok
        Hk = np.dot(A1, np.dot(Hk, A2)) + rhok * sk[:, np.newaxis] * sk[np.newaxis, :]
    fval = old_fval
    if warnflag == 2:
        msg = _status_message['pr_loss']
    elif k >= maxiter:
        warnflag = 1
        msg = _status_message['maxiter']
    elif np.isnan(gnorm) or np.isnan(fval) or np.isnan(xk).any():
        warnflag = 3
        msg = _status_message['nan']
    else:
        msg = _status_message['success']
    if disp:
        _print_success_message_or_warn(warnflag, msg)
        print(f'         Current function value: {fval:f}')
        print(f'         Iterations: {k:d}')
        print(f'         Function evaluations: {sf.nfev:d}')
        print(f'         Gradient evaluations: {sf.ngev:d}')
    result = OptimizeResult(fun=fval, jac=gfk, hess_inv=Hk, nfev=sf.nfev, njev=sf.ngev, status=warnflag, success=warnflag == 0, message=msg, x=xk, nit=k)
    if retall:
        result['allvecs'] = allvecs
    return result




def _print_success_message_or_warn(warnflag, message, warntype=None):
    if not warnflag:
        print(message)
    else:
        warnings.warn(message, warntype or OptimizeWarning, stacklevel=3)




def _minimize_cg(fun, x0, args=(), jac=None, callback=None, gtol=1e-05, norm=np.inf, eps=_epsilon, maxiter=None, disp=False, return_all=False, finite_diff_rel_step=None, c1=0.0001, c2=0.4, workers=None, **unknown_options):
    _check_unknown_options(unknown_options)
    retall = return_all
    x0 = asarray(x0).flatten()
    if maxiter is None:
        maxiter = len(x0) * 200
    sf = _prepare_scalar_function(fun, x0, jac=jac, args=args, epsilon=eps, finite_diff_rel_step=finite_diff_rel_step, workers=workers)
    f = sf.fun
    myfprime = sf.grad
    old_fval = f(x0)
    gfk = myfprime(x0)
    k = 0
    xk = x0
    old_old_fval = old_fval + np.linalg.norm(gfk) / 2
    if retall:
        allvecs = [xk]
    warnflag = 0
    pk = -gfk
    gnorm = vecnorm(gfk, ord=norm)
    sigma_3 = 0.01
    while gnorm > gtol and k < maxiter:
        deltak = np.dot(gfk, gfk)
        cached_step = [None]

        def polak_ribiere_powell_step(alpha, gfkp1=None):
            xkp1 = xk + alpha * pk
            if gfkp1 is None:
                gfkp1 = myfprime(xkp1)
            yk = gfkp1 - gfk
            beta_k = max(0, np.dot(yk, gfkp1) / deltak)
            pkp1 = -gfkp1 + beta_k * pk
            gnorm = vecnorm(gfkp1, ord=norm)
            return (alpha, xkp1, pkp1, gfkp1, gnorm)

        def descent_condition(alpha, xkp1, fp1, gfkp1):
            cached_step[:] = polak_ribiere_powell_step(alpha, gfkp1)
            alpha, xk, pk, gfk, gnorm = cached_step
            if gnorm <= gtol:
                return True
            return np.dot(pk, gfk) <= -sigma_3 * np.dot(gfk, gfk)
        try:
            alpha_k, fc, gc, old_fval, old_old_fval, gfkp1 = _line_search_wolfe12(f, myfprime, xk, pk, gfk, old_fval, old_old_fval, c1=c1, c2=c2, amin=1e-100, amax=1e+100, extra_condition=descent_condition)
        except _LineSearchError:
            warnflag = 2
            break
        if alpha_k == cached_step[0]:
            alpha_k, xk, pk, gfk, gnorm = cached_step
        else:
            alpha_k, xk, pk, gfk, gnorm = polak_ribiere_powell_step(alpha_k, gfkp1)
        if retall:
            allvecs.append(xk)
        k += 1
        intermediate_result = OptimizeResult(x=xk, fun=old_fval)
        if _call_callback_maybe_halt(callback, intermediate_result):
            break
    fval = old_fval
    if warnflag == 2:
        msg = _status_message['pr_loss']
    elif k >= maxiter:
        warnflag = 1
        msg = _status_message['maxiter']
    elif np.isnan(gnorm) or np.isnan(fval) or np.isnan(xk).any():
        warnflag = 3
        msg = _status_message['nan']
    else:
        msg = _status_message['success']
    if disp:
        _print_success_message_or_warn(warnflag, msg)
        print(f'         Current function value: {fval:f}')
        print(f'         Iterations: {k:d}')
        print(f'         Function evaluations: {sf.nfev:d}')
        print(f'         Gradient evaluations: {sf.ngev:d}')
    result = OptimizeResult(fun=fval, jac=gfk, nfev=sf.nfev, njev=sf.ngev, status=warnflag, success=warnflag == 0, message=msg, x=xk, nit=k)
    if retall:
        result['allvecs'] = allvecs
    return result




# SciPy 1.18.1 (BSD-3-Clause), _optimize.py's Newton-CG and _trustregion.py,
# _trustregion_ncg.py and _trustregion_exact.py. Keep the order of evaluations
# (including rejected steps) and ScalarFunction's caching and counters.
def _admit_newton(x, hess, method):
    if hess in FD_METHODS or isinstance(hess, HessianUpdateStrategy):
        _unsupported("%s with hess=%r" % (method, hess))
    if x.dtype != np.float64:
        _unsupported("%s with x0 dtype %s" % (method, x.dtype))
    # Live vectors in the model, trial step, CG and line search, plus dense
    # Hessians for the model and trial point. Products alone take linear space.
    n = len(x)
    matrices = 12 if method == 'trust-exact' else (2 if callable(hess) else 0)
    # The fixed part is the call's own objects, all there is for a few unknowns.
    work = 16384 + 8 * (32 * n + matrices * n * n)
    _admit(work, method + "'s working memory")
    return work


def _opt_fma(a, b, c):
    # The Haswell dot kernel rounds each lane once. The ratios have
    # power-of-two denominators, so integer division rounds the exact sum.
    if c == 0.0 or not (isfinite(a) and isfinite(b) and isfinite(c)):
        return a*b + c
    x, u = a.as_integer_ratio()
    y, v = b.as_integer_ratio()
    z, w = c.as_integer_ratio()
    num = x*y*w + z*u*v
    try:
        return num / (u*v*w)
    except OverflowError:
        return np.inf if num > 0 else -np.inf


def _shape_text(a):
    return "(%s)" % (",".join(map(str, a.shape)) + ("," if a.ndim == 1 else ""))


def _opt_dot(a, b):
    # Newton/Steihaug iterations and Wolfe directional derivatives. NumPy
    # 2.5.1's Haswell ddot reduces 16 contiguous doubles at a time, then
    # adds the scalar tail. Sagebrush's vector dot uses the scalar loop.
    a, b = np.asarray(a), np.asarray(b)
    if a.ndim and b.ndim:
        k = max(b.ndim - 2, 0)
        if a.shape[-1] != b.shape[k]:
            raise ValueError("shapes %s and %s not aligned: %d (dim %d) != %d (dim %d)" % (
                _shape_text(a), _shape_text(b), a.shape[-1], a.ndim - 1, b.shape[k], k))
    if a.ndim != 1 or b.ndim != 1 or np.result_type(a, b) != np.float64:
        return np.dot(a, b)
    # NumPy copies an operand of another dtype to contiguous doubles first.
    if a.dtype != np.float64:
        a = a.astype(np.float64)
    if b.dtype != np.float64:
        b = b.astype(np.float64)
    if a.strides[0] > 8 or b.strides[0] > 8:
        # A positive non-unit stride selects the two-accumulator loop.
        products = (a * b).tolist()
        even = odd = 0.0
        end = len(products) // 4 * 4
        for i in range(0, end, 4):
            even += products[i] + products[i + 2]
            odd += products[i + 1] + products[i + 3]
        for i in range(end, len(products)):
            even += products[i]
        return np.float64(even + odd)
    if a.size < 16:
        return np.dot(a, b)
    end = a.size // 16 * 16
    p = np.abs(a * b)
    if np.all((p >= 2.0**-900) & (p <= 2.0**900) & (np.abs(a) <= 2.0**995) & (np.abs(b) <= 2.0**995)):
        # Each product with its exact error (Dekker), then fsum rounds the
        # sum with the lane once, as the fused multiply-add does.
        hi, lo = _lb_two_prod(a[:end], b[:end])
        hi, lo = hi.tolist(), lo.tolist()
        sums = []
        for j in range(16):
            total = 0.0
            for u, v in zip(hi[j::16], lo[j::16]):
                total = fsum((u, v, total))
            sums.append(total)
        x, y = [0.0] * end + a[end:].tolist(), [0.0] * end + b[end:].tolist()
    else:
        x, y = a.tolist(), b.tolist()
        sums = [0.0] * 16
        for i in range(end):
            j = i % 16
            sums[j] = _opt_fma(x[i], y[i], sums[j])
    for stride in (2, 4, 8, 1):
        for j in range(16):
            if (j & stride) == 0:
                sums[j] += sums[j + stride]
    total = sums[0]
    for i in range(end, len(x)):
        total += x[i] * y[i]
    return np.float64(total)


def _minimize_newtoncg(fun, x0, args=(), jac=None, hess=None, hessp=None,
                       callback=None, xtol=1e-5, eps=_epsilon, maxiter=None,
                       disp=False, return_all=False, c1=1e-4, c2=0.9, workers=None,
                       **unknown_options):
    _check_unknown_options(unknown_options)
    if jac is None:
        raise ValueError('Jacobian is required for Newton-CG method')
    work = _admit_newton(x0, hess, "Newton-CG")
    fhess_p = hessp
    fhess = hess
    x0 = asarray(x0).flatten()
    sf = _prepare_scalar_function(
        fun, x0, jac, args=args, epsilon=eps, hess=hess, workers=workers
    )
    f = sf.fun

    def fprime(x):
        return _check_gradient(sf.grad(x), 'Newton-CG')

    if isinstance(_check_hessian(sf.hess(x0), 'Newton-CG'), LinearOperator):
        fhess = None

        def _hessp(x, p, *args):
            return sf.hess(x).dot(p)
        fhess_p = _hessp

    def terminate(warnflag, msg):
        if disp:
            _print_success_message_or_warn(warnflag, msg)
            print(f"         Current function value: {old_fval:f}")
            print(f"         Iterations: {k:d}")
            print(f"         Function evaluations: {sf.nfev:d}")
            print(f"         Gradient evaluations: {sf.ngev:d}")
            print(f"         Hessian evaluations: {hcalls:d}")
        result = OptimizeResult(fun=old_fval, jac=gfk, nfev=sf.nfev,
                                njev=sf.ngev, nhev=hcalls, status=warnflag,
                                success=(warnflag == 0), message=msg, x=xk,
                                nit=k)
        if return_all:
            result['allvecs'] = allvecs
        return result

    hcalls = 0
    if maxiter is None:
        maxiter = len(x0)*200
    cg_maxiter = 20*len(x0)
    xtol = len(x0) * xtol
    update_l1norm = np.finfo(float).max
    xk = np.copy(x0)
    if return_all:
        allvecs = [xk]
    k = 0
    gfk = None
    old_fval = f(x0)
    old_old_fval = None
    float64eps = np.finfo(np.float64).eps
    while update_l1norm > xtol:
        if k >= maxiter:
            msg = "Warning: " + _status_message['maxiter']
            return terminate(1, msg)

        # Inner CG solves H p = -g, stopping early on small or negative curvature.
        b = -fprime(xk)
        maggrad = np.linalg.norm(b, ord=1)
        eta = min(0.5, sqrt(maggrad))
        termcond = eta * maggrad
        xsupi = np.zeros(len(x0), dtype=x0.dtype)
        ri = -b
        psupi = -ri
        dri0 = _opt_dot(ri, ri)
        if fhess is not None:
            A = _check_hessian(sf.hess(xk), 'Newton-CG', True)
            hcalls += 1
        for k2 in range(cg_maxiter):
            if np.sum(np.abs(ri), axis=0) <= termcond:
                break
            if fhess is None:
                if fhess_p is None:
                    f1 = fprime(xk)
                    Ap = (fprime(xk + eps * psupi) - f1) / eps
                else:
                    Ap = _check_product(fhess_p(xk, psupi, *args), 'Newton-CG')
                    hcalls += 1
            else:
                Ap = A.dot(psupi) if psupi.ndim == 1 and A.shape[-1:] == psupi.shape else _opt_dot(A, psupi)
            Ap = asarray(Ap).squeeze()
            curv = _opt_dot(psupi, Ap)
            if 0 <= curv <= 3 * float64eps:
                break
            if curv < 0:
                if k2 == 0:
                    xsupi = dri0 / (-curv) * b
                break
            alphai = dri0 / curv
            xsupi += alphai * psupi
            ri += alphai * Ap
            dri1 = _opt_dot(ri, ri)
            betai = dri1 / dri0
            psupi = -ri + betai * psupi
            dri0 = dri1
        else:
            msg = ("Warning: CG iterations didn't converge. The Hessian is not "
                   "positive definite.")
            return terminate(3, msg)

        pk = xsupi
        gfk = -b  # SciPy reports the gradient from before the last update.
        try:
            alphak, fc, gc, old_fval, old_old_fval, gfkp1 = \
                     _line_search_wolfe12(f, fprime, xk, pk, gfk,
                                          old_fval, old_old_fval, c1=c1, c2=c2, _dot=_opt_dot)
        except _LineSearchError:
            msg = "Warning: " + _status_message['pr_loss']
            return terminate(2, msg)
        update = alphak * pk
        xk += update
        if return_all:
            # Newton-CG retains references to the same in-place iterate.
            _admit(work + 8 * (k + 2), "Newton-CG's working memory")
            allvecs.append(xk)
        k += 1
        intermediate_result = OptimizeResult(x=xk, fun=old_fval)
        if _call_callback_maybe_halt(callback, intermediate_result):
            return terminate(5, "")
        update_l1norm = np.linalg.norm(update, ord=1)
    else:
        if np.isnan(old_fval) or np.isnan(update_l1norm):
            return terminate(3, _status_message['nan'])
        msg = _status_message['success']
        return terminate(0, msg)


def _trust_norm(v):
    # scipy.linalg.norm on a double vector uses BLAS dnrm2.
    if not np.all(np.isfinite(v)):
        raise ValueError("array must not contain infs or NaNs")
    if v.ndim != 1:  # only on the way to the shape errors of the products
        return float(np.linalg.norm(v))
    return _x87_dnrm2(v.tolist())


def _x87_round(n):
    # The integer n to 64 significant bits, ties to even.
    b = n.bit_length() - 64
    if b <= 0:
        return n
    q = n >> b
    rest = n - (q << b)
    half = 1 << (b - 1)
    if rest > half or (rest == half and q & 1):
        q += 1
    return q << b


def _x87_dnrm2(x):
    # OpenBLAS's x86-64 dnrm2 (kernel/x86_64/nrm2.S, BSD 3-Clause) keeps
    # four sums in 80-bit registers and rounds the root twice, to 64 and
    # then 53 bits. About one norm in a thousand is then one ulp off the
    # correctly rounded root. Do the same on integers in a common unit.
    # (Nothing is kept of the numbers but the sums: a small float's
    # denominator alone takes 170 bytes.)
    unit = max((a.as_integer_ratio()[1] for a in x), default=1)
    s = [0, 0, 0, 0]
    whole = len(x) // 8 * 8
    for i, a in enumerate(x):
        p, d = a.as_integer_ratio()
        p *= unit // d
        j = i % 4 if i < whole else 0
        s[j] = _x87_round(s[j] + _x87_round(p * p))
    total = _x87_round(s[2] + s[0])
    total = _x87_round(total + s[1])
    total = _x87_round(total + s[3])
    if not total:
        return 0.0
    shift = max(0, 140 - total.bit_length()) // 2 + 1
    total <<= 2 * shift
    root = isqrt(total)
    root = _x87_round(2 * root + (root * root != total))
    try:
        return root / (unit << (shift + 1))
    except OverflowError:
        return np.inf


class error(Exception):
    """f2py's name for an argument that LAPACK's wrapper refuses."""


def _check_hessian(H, method, used=False):
    if used and H is None:
        _unsupported('%s with hess returning None' % method)
    if isinstance(H, np.ndarray) and H.dtype.kind not in 'biuf':
        _unsupported('%s with hess dtype %s' % (method, H.dtype))
    return H


def _check_product(p, method):
    if np.asarray(p).dtype.kind not in 'biuf':
        _unsupported('%s with hessp dtype %s' % (method, np.asarray(p).dtype))
    return p


def _check_gradient(g, method):
    # BLAS rounds single-precision products and norms on its own path.
    if g.dtype.kind not in 'biuf' or (g.dtype.kind == 'f' and g.dtype != np.float64):
        _unsupported('%s with jac dtype %s' % (method, g.dtype))
    return g


def _wrap_hessp(function, args, method):
    ncalls = [0]
    if function is None:
        return ncalls, None

    def function_wrapper(x, p):
        ncalls[0] += 1
        return _check_product(function(np.copy(x), p, *args), method)

    return ncalls, function_wrapper


class _BaseQuadraticSubproblem:
    def __init__(self, x, fun, jac, hess=None, hessp=None):
        self._x = x
        self._f = None
        self._g = None
        self._h = None
        self._g_mag = None
        self._fun = fun
        self._jac = jac
        self._hess = hess
        self._hessp = hessp

    def __call__(self, p):
        return self.fun + _opt_dot(self.jac, p) + 0.5 * _opt_dot(p, self.hessp(p))

    @property
    def fun(self):
        if self._f is None:
            self._f = self._fun(self._x)
        return self._f

    @property
    def jac(self):
        if self._g is None:
            self._g = self._jac(self._x)
        return self._g

    @property
    def hess(self):
        if self._h is None:
            self._h = self._hess(self._x)
        return self._h

    def hessp(self, p):
        if self._hessp is not None:
            return self._hessp(self._x, p)
        else:
            H = self.hess
            return np.dot(H, p) if p.ndim == 1 and H.shape[-1:] == p.shape else _opt_dot(H, p)

    @property
    def jac_mag(self):
        if self._g_mag is None:
            self._g_mag = _trust_norm(self.jac)
        return self._g_mag

    def get_boundaries_intersections(self, z, d, trust_radius):
        # Roots of ||z + t*d|| = trust_radius, avoiding cancellation.
        a = _opt_dot(d, d)
        b = 2 * _opt_dot(z, d)
        c = _opt_dot(z, z) - trust_radius**2
        sqrt_discriminant = sqrt(b*b - 4*a*c)
        aux = b + copysign(sqrt_discriminant, b)
        # At a stationary point with gtol <= 0 Steihaug still intersects
        # the boundary. Report NumPy's scalar exceptions under np.seterr.
        if a == 0 and aux == 0 and hasattr(np.linalg, '_fp_error'):
            np.linalg._fp_error('invalid', 'scalar divide')
            np.linalg._fp_error('divide' if c else 'invalid', 'scalar divide')
        with np.errstate(all="ignore"):
            ta = -aux / (2*a)
            tb = -2*c / aux
        return sorted([ta, tb])


class _CGSteihaugSubproblem(_BaseQuadraticSubproblem):
    METHOD = 'trust-ncg'

    def solve(self, trust_radius):
        z = np.zeros_like(self.jac)
        tolerance = min(0.5, sqrt(self.jac_mag)) * self.jac_mag
        r = self.jac
        d = -r
        while True:
            Bd = self.hessp(d)
            dBd = _opt_dot(d, Bd)
            if dBd <= 0:
                ta, tb = self.get_boundaries_intersections(z, d, trust_radius)
                pa = z + ta * d
                if np.isinf(tb) and np.any(d == 0) and hasattr(np.linalg, '_fp_error'):
                    np.linalg._fp_error('invalid', 'multiply')
                with np.errstate(all="ignore"):
                    pb = z + tb * d
                return (pa if self(pa) < self(pb) else pb), True
            r_squared = _opt_dot(r, r)
            alpha = r_squared / dBd
            z_next = z + alpha * d
            if _trust_norm(z_next) >= trust_radius:
                ta, tb = self.get_boundaries_intersections(z, d, trust_radius)
                return z + tb * d, True
            r_next = r + alpha * Bd
            r_next_squared = _opt_dot(r_next, r_next)
            if sqrt(r_next_squared) < tolerance:
                return z_next, False
            beta_next = r_next_squared / r_squared
            d = -r_next + beta_next * d
            z = z_next
            r = r_next


def _minimize_trust_ncg(fun, x0, args=(), jac=None, hess=None, hessp=None,
                        **trust_region_options):
    if jac is None:
        raise ValueError('Jacobian is required for Newton-CG trust-region '
                         'minimization')
    if hess is None and hessp is None:
        raise ValueError('Either the Hessian or the Hessian-vector product '
                         'is required for Newton-CG trust-region minimization')
    return _minimize_trust_region(fun, x0, args=args, jac=jac, hess=hess,
                                  hessp=hessp, subproblem=_CGSteihaugSubproblem,
                                  **trust_region_options)


def _minimize_trust_region(fun, x0, args=(), jac=None, hess=None, hessp=None,
                           subproblem=None, initial_trust_radius=1.0,
                           max_trust_radius=1000.0, eta=0.15, gtol=1e-4,
                           maxiter=None, disp=False, return_all=False,
                           callback=None, inexact=True, workers=None,
                           subproblem_maxiter=None, **unknown_options):
    _check_unknown_options(unknown_options)
    if not (0 <= eta < 0.25):
        raise Exception('invalid acceptance stringency')
    if max_trust_radius <= 0:
        raise Exception('the max trust radius must be positive')
    if initial_trust_radius <= 0:
        raise ValueError('the initial trust radius must be positive')
    if initial_trust_radius >= max_trust_radius:
        raise ValueError('the initial trust radius must be less than the '
                         'max trust radius')
    method = subproblem.METHOD
    work = _admit_newton(x0, hess, method)
    x0 = np.asarray(x0).flatten()
    sf = _prepare_scalar_function(
        fun, x0, jac=jac, hess=hess, args=args, workers=workers
    )
    fun = sf.fun

    def jac(x):
        return _check_gradient(sf.grad(x), method)

    if callable(hess):
        def hess(x):
            return _check_hessian(sf.hess(x), method, True)
    elif not callable(hessp):
        raise ValueError('Either the Hessian or the Hessian-vector product '
                         'is currently required for trust-region methods')
    nhessp, hessp = _wrap_hessp(hessp, args, method)
    if maxiter is None:
        maxiter = len(x0)*200
    warnflag = 0
    trust_radius = initial_trust_radius
    x = x0
    if return_all:
        allvecs = [x]
    subproblem_init_kw = {'maxiter': subproblem_maxiter} if method == 'trust-exact' else {}
    m = subproblem(x, fun, jac, hess, hessp, **subproblem_init_kw)
    k = 0

    while m.jac_mag >= gtol:
        try:
            p, hits_boundary = m.solve(trust_radius)
        except np.linalg.LinAlgError:
            warnflag = 3
            break
        # Evaluate the proposed model before testing the reduction, even for a rejected step.
        predicted_value = m(p)
        x_proposed = x + p
        m_proposed = subproblem(x_proposed, fun, jac, hess, hessp, **subproblem_init_kw)
        actual_reduction = m.fun - m_proposed.fun
        predicted_reduction = m.fun - predicted_value
        if predicted_reduction <= 0:
            warnflag = 2
            break
        rho = actual_reduction / predicted_reduction
        if rho < 0.25:
            trust_radius *= 0.25
        elif rho > 0.75 and hits_boundary:
            trust_radius = min(2*trust_radius, max_trust_radius)
        if rho > eta:
            x = x_proposed
            m = m_proposed
        if return_all:
            _admit(work + 8 * (k + 1) * (len(x) + 1), method + "'s working memory")
            allvecs.append(np.copy(x))
        k += 1
        intermediate_result = OptimizeResult(x=x, fun=m.fun)
        if _call_callback_maybe_halt(callback, intermediate_result):
            break
        if m.jac_mag < gtol:
            warnflag = 0
            break
        if k >= maxiter:
            warnflag = 1
            break

    status_messages = (
        _status_message['success'],
        _status_message['maxiter'],
        'A bad approximation caused failure to predict improvement.',
        'A linalg error occurred, such as a non-psd Hessian.',
    )
    if disp:
        if warnflag == 0:
            print(status_messages[warnflag])
        else:
            warnings.warn(status_messages[warnflag], RuntimeWarning, stacklevel=3)
        print(f"         Current function value: {m.fun:f}")
        print(f"         Iterations: {k:d}")
        print(f"         Function evaluations: {sf.nfev:d}")
        print(f"         Gradient evaluations: {sf.ngev:d}")
        print(f"         Hessian evaluations: {sf.nhev + nhessp[0]:d}")
    result = OptimizeResult(x=x, success=(warnflag == 0), status=warnflag,
                            fun=m.fun, jac=m.jac, nfev=sf.nfev, njev=sf.ngev,
                            nhev=sf.nhev + nhessp[0], nit=k,
                            message=status_messages[warnflag])
    # SciPy records nhev before fetching the final Hessian.
    if hess is not None:
        result['hess'] = m.hess
    if return_all:
        result['allvecs'] = allvecs
    return result


def _minimize_trustregion_exact(fun, x0, args=(), jac=None, hess=None,
                                **trust_region_options):
    if jac is None:
        raise ValueError('Jacobian is required for trust region '
                         'exact minimization.')
    if not callable(hess):
        raise ValueError('Hessian matrix is required for trust region '
                         'exact minimization.')
    return _minimize_trust_region(fun, x0, args=args, jac=jac, hess=hess,
                                  subproblem=_IterativeSubproblem,
                                  **trust_region_options)


# On a tridiagonal Hessian the upper Cholesky factor is bidiagonal.
# Each subtraction then has at most one nonzero product, so optimize's
# existing unblocked potrf and triangular solves have the oracle's order.
# Keep the partial factor on failure for the next damping shift.
def _single(v):
    return float(np.float32(v))


def _trust_factor_single(H):
    # LAPACK's single-precision potrf on a tridiagonal matrix: one product
    # an entry, each operation rounded to 24 bits. (A double operation on
    # singles, rounded to single, is the single operation.)
    n = len(H)
    with np.errstate(all='ignore'):
        d = np.diag(H).astype(np.float32).tolist()
        o = np.diag(H, 1).astype(np.float32).tolist()
        info = 0
        for k in range(n):
            if k:
                o[k-1] = _single(o[k-1] * _single(1.0 / d[k-1]))
                d[k] = _single(d[k] - _single(o[k-1] * o[k-1]))
            if d[k] <= 0.0:
                info = k + 1
                break
            d[k] = _single(sqrt(d[k]))
    return np.diag(np.array(d, dtype=np.float32)) + np.diag(np.array(o, dtype=np.float32), 1), info


def _trust_factor(H, single=False):
    n = len(H)
    if H.ndim != 2 or H.shape[1] != n:
        raise error("(shape(a,0)==shape(a,1)) failed for 1st argument a")
    if single:
        return _trust_factor_single(H)
    a = H.T.flatten().tolist()
    info = 0
    if np.any(np.isnan(np.diag(H))):
        # OpenBLAS stops at a pivot <= 0, which NaN is not. The factor then
        # holds NaN, and the solves raise.
        return np.full((n, n), np.nan), info
    info = _lb_dpotrf(a, 0, n, n)
    return np.triu(np.array(a).reshape(n, n).T), info


def _trust_solve(U, b, trans=False, both=False, fused=True):
    # cho_solve uses both passes and multiplies by the reciprocals;
    # solve_triangular takes one pass and divides by each pivot.
    # Both refuse a factor or right side that is not finite. fused is for a
    # whole (column-major) factor. solve_triangular copies a slice of one by
    # rows, and then the back substitution takes inner products instead.
    if not (np.all(np.isfinite(U)) and np.all(np.isfinite(b))):
        raise ValueError("array must not contain infs or NaNs")
    if both and len(U) != b.shape[max(b.ndim - 2, 0)]:
        raise ValueError("incompatible dimensions (%r and %r)" % (U.shape, b.shape[-2:]))
    if b.ndim > 2:  # (a stack of right sides)
        return np.stack([_trust_solve(U, side, trans, both) for side in b])
    if b.ndim != 1:
        return np.stack([_trust_solve(U, col, trans, both) for col in b.T], axis=1)
    n = len(b)
    a = U.T.flatten().tolist()
    x = b.tolist()
    if fused and not (both or trans) and np.all(np.diag(U)):
        # dtrsv works in blocks of 64 columns from the end. Within one, daxpy
        # rounds once in each complete group of 16 rows above the diagonal,
        # and only the row just above it has a nonzero in this factor.
        for k in range(n - 1, -1, -1):
            c = n * k
            x[k] /= a[c + k]
            if x[k] != 0.0:
                p = k - max(0, n - 64 * ((n - 1 - k) // 64 + 1))
                for i in range(k):
                    x[i] = (_opt_fma(-x[k], a[c + i], x[i]) if i == k - 1 and p and p % 16 == 0
                            else x[i] - x[k] * a[c + i])
        return np.array(x)
    for t in ((True, False) if both else (trans,)):
        if _lb_dtrtrs(t, n, 1, a, n, x, 0, n, reciprocal=both):
            raise LinAlgError("singular matrix")
    return np.array(x)


def _trust_back_single(U, b, fused):
    # (both sides in single precision, so LAPACK's strtrs)
    if not (np.all(np.isfinite(U)) and np.all(np.isfinite(b))):
        raise ValueError("array must not contain infs or NaNs")
    x, d, o = b.tolist(), np.diag(U).tolist(), np.diag(U, 1).tolist()
    with np.errstate(all='ignore'):
        for k in range(len(x) - 1, -1, -1):
            if k + 1 < len(x):
                x[k] = _single(x[k] - _single(o[k] * x[k+1]))
            x[k] = _single(x[k] / d[k])
    return np.array(x, dtype=np.float32)


def _estimate_smallest_singular_value(U):
    U = np.atleast_2d(U)
    m, n = U.shape
    if m != n:
        raise ValueError("A square triangular matrix should be provided.")
    p = np.zeros(n)
    w = np.empty(n)
    for k in range(n):
        wp = (1-p[k]) / U.T[k, k]
        wm = (-1-p[k]) / U.T[k, k]
        pp = p[k+1:] + U.T[k+1:, k]*wp
        pm = p[k+1:] + U.T[k+1:, k]*wm
        if abs(wp) + np.sum(np.abs(pp)) >= abs(wm) + np.sum(np.abs(pm)):
            w[k] = wp
            p[k+1:] = pp
        else:
            w[k] = wm
            p[k+1:] = pm
    v = _trust_solve(U, w)
    v_norm = _trust_norm(v)
    w_norm = _trust_norm(w)
    s_min = w_norm / v_norm
    z_min = v / v_norm
    return s_min, z_min


def _gershgorin_bounds(H):
    H_diag = np.diag(H)
    H_diag_abs = np.abs(H_diag)
    H_row_sums = np.sum(np.abs(H), axis=1)
    lb = np.min(H_diag + H_diag_abs - H_row_sums)
    ub = np.max(H_diag - H_diag_abs + H_row_sums)
    return lb, ub


def _singular_leading_submatrix(A, U, k):
    delta = np.sum(U[:k-1, k-1]**2) - A[k-1, k-1]
    n = len(A)
    v = np.zeros(n)
    v[k-1] = 1
    if k != 1:
        v[:k-1] = (_trust_back_single if U.dtype == np.float32 else _trust_solve)(
            U[:k-1, :k-1], -U[:k-1, k-1], fused=False)
    return delta, v


class _IterativeSubproblem(_BaseQuadraticSubproblem):
    METHOD = 'trust-exact'
    UPDATE_COEFF = 0.01
    MAXITER_DEFAULT = 25  # use np.inf for infinite number of iterations
    EPS = np.finfo(float).eps

    def __init__(self, x, fun, jac, hess, hessp=None,
                 k_easy=0.1, k_hard=0.2, maxiter=None):
        super().__init__(x, fun, jac, hess)
        self.previous_tr_radius = -1
        self.lambda_lb = None
        self.niter = 0
        self.k_easy = k_easy
        self.k_hard = k_hard
        self.maxiter = self.MAXITER_DEFAULT if maxiter is None else maxiter
        if self.maxiter < 0:
            raise ValueError("maxiter must not be set to a negative number"
                             ", use np.inf to mean infinite.")
        if self.hess.dtype.kind not in 'biuf':
            _unsupported('trust-exact with hess dtype %s' % self.hess.dtype)
        if not np.all(np.isfinite(self.hess)):
            raise ValueError("array must not contain infs or NaNs")
        # SciPy factors in single precision what single precision holds.
        self.single = self.hess.dtype.char in '?bBhH'
        square = self.hess.shape[0] == self.hess.shape[1]
        self.dense = square and bool(np.any(np.triu(self.hess, 2)) or np.any(np.tril(self.hess, -2)))
        if self.dense:
            return
        if self.hess.dtype.char in 'ef':
            _unsupported('trust-exact with hess dtype %s' % self.hess.dtype)
        self.dimension = len(self.hess)
        self.hess_gershgorin_lb,\
            self.hess_gershgorin_ub = _gershgorin_bounds(self.hess)
        if square and self.hess.dtype == np.float64 and (self.hess.flags.c_contiguous or self.hess.flags.f_contiguous):
            # LAPACK's dlange adds each row from left to right, where
            # NumPy's reduction pairs the terms of 8 or more columns.
            rows = np.abs(np.diag(self.hess))
            if self.dimension > 1:
                rows[1:] = np.abs(np.diag(self.hess, -1)) + rows[1:]
                rows[:-1] = rows[:-1] + np.abs(np.diag(self.hess, 1))
            self.hess_inf = float(np.max(rows)) if rows.size else 0.0
        else:
            self.hess_inf = float(np.linalg.norm(self.hess, np.inf))
        # (norm's ravel(order='K'))
        flat = self.hess.T if self.hess.flags.f_contiguous and not self.hess.flags.c_contiguous else self.hess
        flat = flat.astype(float).ravel()
        self.hess_fro = np.sqrt(_opt_dot(flat, flat))
        self.CLOSE_TO_ZERO = self.dimension * self.EPS * self.hess_inf

    def _initial_values(self, tr_radius):
        # Bound the damping shift, reusing the lower bound after a rejected step.
        lambda_ub = max(0, self.jac_mag/tr_radius + min(-self.hess_gershgorin_lb,
                                                        self.hess_fro,
                                                        self.hess_inf))
        lambda_lb = max(0, -min(np.diag(self.hess)),
                        self.jac_mag/tr_radius - min(self.hess_gershgorin_ub,
                                                     self.hess_fro,
                                                     self.hess_inf))
        if tr_radius < self.previous_tr_radius:
            lambda_lb = max(self.lambda_lb, lambda_lb)
        if lambda_lb == 0:
            lambda_initial = 0
        else:
            lambda_initial = max(np.sqrt(lambda_lb * lambda_ub),
                                 lambda_lb + self.UPDATE_COEFF*(lambda_ub-lambda_lb))
        return lambda_initial, lambda_lb, lambda_ub

    def solve(self, tr_radius):
        if self.dense:
            from _packs import descent_large_unconstrained as _descent
            return _descent.exact(self, tr_radius)
        lambda_current, lambda_lb, lambda_ub = self._initial_values(tr_radius)
        n = self.dimension
        hits_boundary = True
        already_factorized = False
        self.niter = 0
        while self.niter < self.maxiter:
            if already_factorized:
                already_factorized = False
            else:
                H = self.hess+lambda_current*np.eye(n)
                U, info = _trust_factor(H, self.single)
            self.niter += 1
            if info == 0 and self.jac_mag > self.CLOSE_TO_ZERO:
                p = _trust_solve(U, -self.jac, both=True)
                p_norm = _trust_norm(p)
                if p_norm <= tr_radius and lambda_current == 0:
                    hits_boundary = False
                    break
                w = _trust_solve(U, p, trans=True)
                w_norm = _trust_norm(w)

                # Newton step for the damping shift.
                delta_lambda = (p_norm/w_norm)**2 * (p_norm-tr_radius)/tr_radius
                lambda_new = lambda_current + delta_lambda
                if p_norm < tr_radius:  # Inside boundary
                    s_min, z_min = _estimate_smallest_singular_value(U)
                    ta, tb = self.get_boundaries_intersections(p, z_min,
                                                               tr_radius)
                    step_len = min([ta, tb], key=abs)
                    quadratic_term = _opt_dot(p, np.dot(H, p))
                    relative_error = ((step_len**2 * s_min**2)
                                      / (quadratic_term + lambda_current*tr_radius**2))
                    if relative_error <= self.k_hard:
                        p += step_len * z_min
                        break
                    lambda_ub = lambda_current
                    lambda_lb = max(lambda_lb, lambda_current - s_min**2)
                    H = self.hess + lambda_new*np.eye(n)
                    c, info = _trust_factor(H, self.single)
                    if info == 0:  # Successful factorization
                        lambda_current = lambda_new
                        already_factorized = True
                        U = c
                    else:  # Unsuccessful factorization
                        lambda_lb = max(lambda_lb, lambda_new)
                        lambda_current = max(
                            np.sqrt(np.abs(lambda_lb * lambda_ub)),
                            lambda_lb + self.UPDATE_COEFF*(lambda_ub-lambda_lb)
                        )
                else:  # Outside boundary
                    relative_error = abs(p_norm - tr_radius) / tr_radius
                    if relative_error <= self.k_easy:
                        break
                    lambda_lb = lambda_current
                    lambda_current = lambda_new
            elif info == 0 and self.jac_mag <= self.CLOSE_TO_ZERO:
                if lambda_current == 0:
                    p = np.zeros(n)
                    hits_boundary = False
                    break
                s_min, z_min = _estimate_smallest_singular_value(U)
                step_len = tr_radius
                p = step_len * z_min
                if (step_len**2 * s_min**2
                    <= self.k_hard * lambda_current * tr_radius**2):
                    break
                lambda_ub = lambda_current
                lambda_lb = max(lambda_lb, lambda_current - s_min**2)
                lambda_current = max(
                    np.sqrt(lambda_lb * lambda_ub),
                    lambda_lb + self.UPDATE_COEFF*(lambda_ub-lambda_lb)
                )
            else:  # Unsuccessful factorization
                # Shift past the singular leading submatrix.
                delta, v = _singular_leading_submatrix(H, U, info)
                v_norm = _trust_norm(v)
                lambda_lb = max(lambda_lb, lambda_current + delta/v_norm**2)
                lambda_current = max(
                    np.sqrt(np.abs(lambda_lb * lambda_ub)),
                    lambda_lb + self.UPDATE_COEFF*(lambda_ub-lambda_lb)
                )
        self.lambda_lb = lambda_lb
        self.lambda_current = lambda_current
        self.previous_tr_radius = tr_radius
        return p, hits_boundary


def _minimize_scalar_bounded(func, bounds, args=(), xatol=1e-05, maxiter=500, disp=0, **unknown_options):
    _check_unknown_options(unknown_options)
    maxfun = maxiter
    if len(bounds) != 2:
        raise ValueError('bounds must have two elements.')
    x1, x2 = bounds
    if not (is_finite_scalar(x1) and is_finite_scalar(x2)):
        raise ValueError('Optimization bounds must be finite scalars.')
    if x1 > x2:
        raise ValueError('The lower bound exceeds the upper bound.')
    flag = 0
    header = ' Func-count     x          f(x)          Procedure'
    step = '       initial'
    sqrt_eps = sqrt(2.2e-16)
    golden_mean = 0.5 * (3.0 - sqrt(5.0))
    a, b = (x1, x2)
    fulc = a + golden_mean * (b - a)
    nfc, xf = (fulc, fulc)
    rat = e = 0.0
    x = xf
    fx = func(x, *args)
    num = 1
    fmin_data = (1, xf, fx)
    fu = np.inf
    ffulc = fnfc = fx
    xm = 0.5 * (a + b)
    tol1 = sqrt_eps * np.abs(xf) + xatol / 3.0
    tol2 = 2.0 * tol1
    if disp > 2:
        print(' ')
        print(header)
        print('%5.0f   %12.6g %12.6g %s' % (fmin_data + (step,)))
    while np.abs(xf - xm) > tol2 - 0.5 * (b - a):
        golden = 1
        if np.abs(e) > tol1:
            golden = 0
            r = (xf - nfc) * (fx - ffulc)
            q = (xf - fulc) * (fx - fnfc)
            p = (xf - fulc) * q - (xf - nfc) * r
            q = 2.0 * (q - r)
            if q > 0.0:
                p = -p
            q = np.abs(q)
            r = e
            e = rat
            if np.abs(p) < np.abs(0.5 * q * r) and p > q * (a - xf) and (p < q * (b - xf)):
                rat = (p + 0.0) / q
                x = xf + rat
                step = '       parabolic'
                if x - a < tol2 or b - x < tol2:
                    si = np.sign(xm - xf) + (xm - xf == 0)
                    rat = tol1 * si
            else:
                golden = 1
        if golden:
            if xf >= xm:
                e = a - xf
            else:
                e = b - xf
            rat = golden_mean * e
            step = '       golden'
        si = np.sign(rat) + (rat == 0)
        x = xf + si * np.maximum(np.abs(rat), tol1)
        fu = func(x, *args)
        num += 1
        fmin_data = (num, x, fu)
        if disp > 2:
            print('%5.0f   %12.6g %12.6g %s' % (fmin_data + (step,)))
        if fu <= fx:
            if x >= xf:
                a = xf
            else:
                b = xf
            fulc, ffulc = (nfc, fnfc)
            nfc, fnfc = (xf, fx)
            xf, fx = (x, fu)
        else:
            if x < xf:
                a = x
            else:
                b = x
            if fu <= fnfc or nfc == xf:
                fulc, ffulc = (nfc, fnfc)
                nfc, fnfc = (x, fu)
            elif fu <= ffulc or fulc == xf or fulc == nfc:
                fulc, ffulc = (x, fu)
        xm = 0.5 * (a + b)
        tol1 = sqrt_eps * np.abs(xf) + xatol / 3.0
        tol2 = 2.0 * tol1
        if num >= maxfun:
            flag = 1
            break
    if np.isnan(xf) or np.isnan(fx) or np.isnan(fu):
        flag = 2
    fval = fx
    if disp > 0:
        _endprint(x, flag, fval, maxfun, xatol, disp)
    result = OptimizeResult(fun=fval, status=flag, success=flag == 0, message={0: 'Solution found.', 1: 'Maximum number of function calls reached.', 2: _status_message['nan']}.get(flag, ''), x=xf, nfev=num, nit=num)
    return result




class Brent:

    def __init__(self, func, args=(), tol=1.48e-08, maxiter=500, full_output=0, disp=0):
        self.func = func
        self.args = args
        self.tol = tol
        self.maxiter = maxiter
        self._mintol = 1e-11
        self._cg = 0.381966
        self.xmin = None
        self.fval = None
        self.iter = 0
        self.funcalls = 0
        self.disp = disp

    def set_bracket(self, brack=None):
        self.brack = brack

    def get_bracket_info(self):
        func = self.func
        args = self.args
        brack = self.brack
        if brack is None:
            xa, xb, xc, fa, fb, fc, funcalls = bracket(func, args=args)
        elif len(brack) == 2:
            xa, xb, xc, fa, fb, fc, funcalls = bracket(func, xa=brack[0], xb=brack[1], args=args)
        elif len(brack) == 3:
            xa, xb, xc = brack
            if xa > xc:
                xc, xa = (xa, xc)
            if not (xa < xb and xb < xc):
                raise ValueError('Bracketing values (xa, xb, xc) do not fulfill this requirement: (xa < xb) and (xb < xc)')
            fa = func(*(xa,) + args)
            fb = func(*(xb,) + args)
            fc = func(*(xc,) + args)
            if not (fb < fa and fb < fc):
                raise ValueError('Bracketing values (xa, xb, xc) do not fulfill this requirement: (f(xb) < f(xa)) and (f(xb) < f(xc))')
            funcalls = 3
        else:
            raise ValueError('Bracketing interval must be length 2 or 3 sequence.')
        return (xa, xb, xc, fa, fb, fc, funcalls)

    def optimize(self):
        func = self.func
        xa, xb, xc, fa, fb, fc, funcalls = self.get_bracket_info()
        _mintol = self._mintol
        _cg = self._cg
        x = w = v = xb
        fw = fv = fx = fb
        if xa < xc:
            a = xa
            b = xc
        else:
            a = xc
            b = xa
        deltax = 0.0
        iter = 0
        if self.disp > 2:
            print(' ')
            print(f"{'Func-count':^12} {'x':^12} {'f(x)': ^12}")
            print(f'{funcalls:^12g} {x:^12.6g} {fx:^12.6g}')
        while iter < self.maxiter:
            tol1 = self.tol * np.abs(x) + _mintol
            tol2 = 2.0 * tol1
            xmid = 0.5 * (a + b)
            if np.abs(x - xmid) < tol2 - 0.5 * (b - a):
                break
            if np.abs(deltax) <= tol1:
                if x >= xmid:
                    deltax = a - x
                else:
                    deltax = b - x
                rat = _cg * deltax
            else:
                tmp1 = (x - w) * (fx - fv)
                tmp2 = (x - v) * (fx - fw)
                p = (x - v) * tmp2 - (x - w) * tmp1
                tmp2 = 2.0 * (tmp2 - tmp1)
                if tmp2 > 0.0:
                    p = -p
                tmp2 = np.abs(tmp2)
                dx_temp = deltax
                deltax = rat
                if p > tmp2 * (a - x) and p < tmp2 * (b - x) and (np.abs(p) < np.abs(0.5 * tmp2 * dx_temp)):
                    rat = p * 1.0 / tmp2
                    u = x + rat
                    if u - a < tol2 or b - u < tol2:
                        if xmid - x >= 0:
                            rat = tol1
                        else:
                            rat = -tol1
                else:
                    if x >= xmid:
                        deltax = a - x
                    else:
                        deltax = b - x
                    rat = _cg * deltax
            if np.abs(rat) < tol1:
                if rat >= 0:
                    u = x + tol1
                else:
                    u = x - tol1
            else:
                u = x + rat
            fu = func(*(u,) + self.args)
            funcalls += 1
            if fu > fx:
                if u < x:
                    a = u
                else:
                    b = u
                if fu <= fw or w == x:
                    v = w
                    w = u
                    fv = fw
                    fw = fu
                elif fu <= fv or v == x or v == w:
                    v = u
                    fv = fu
            else:
                if u >= x:
                    a = x
                else:
                    b = x
                v = w
                w = x
                x = u
                fv = fw
                fw = fx
                fx = fu
            if self.disp > 2:
                print(f'{funcalls:^12g} {x:^12.6g} {fx:^12.6g}')
            iter += 1
        self.xmin = x
        self.fval = fx
        self.iter = iter
        self.funcalls = funcalls

    def get_result(self, full_output=False):
        if full_output:
            return (self.xmin, self.fval, self.iter, self.funcalls)
        else:
            return self.xmin




def brent(func, args=(), brack=None, tol=1.48e-08, full_output=0, maxiter=500):
    options = {'xtol': tol, 'maxiter': maxiter}
    res = _minimize_scalar_brent(func, brack, args, **options)
    if full_output:
        return (res['x'], res['fun'], res['nit'], res['nfev'])
    else:
        return res['x']




def _minimize_scalar_brent(func, brack=None, args=(), xtol=1.48e-08, maxiter=500, disp=0, **unknown_options):
    _check_unknown_options(unknown_options)
    tol = xtol
    if tol < 0:
        raise ValueError(f'tolerance should be >= 0, got {tol!r}')
    brent = Brent(func=func, args=args, tol=tol, full_output=True, maxiter=maxiter, disp=disp)
    brent.set_bracket(brack)
    brent.optimize()
    x, fval, nit, nfev = brent.get_result(full_output=True)
    success = nit < maxiter and (not (np.isnan(x) or np.isnan(fval)))
    if success:
        message = f'\nOptimization terminated successfully;\nThe returned value satisfies the termination criteria\n(using xtol = {xtol} )'
    else:
        if nit >= maxiter:
            message = '\nMaximum number of iterations exceeded'
        if np.isnan(x) or np.isnan(fval):
            message = f"{_status_message['nan']}"
    if disp:
        _print_success_message_or_warn(not success, message)
    return OptimizeResult(fun=fval, x=x, nit=nit, nfev=nfev, success=success, message=message)




def golden(func, args=(), brack=None, tol=_epsilon, full_output=0, maxiter=5000):
    options = {'xtol': tol, 'maxiter': maxiter}
    res = _minimize_scalar_golden(func, brack, args, **options)
    if full_output:
        return (res['x'], res['fun'], res['nfev'])
    else:
        return res['x']




def _minimize_scalar_golden(func, brack=None, args=(), xtol=_epsilon, maxiter=5000, disp=0, **unknown_options):
    _check_unknown_options(unknown_options)
    tol = xtol
    if brack is None:
        xa, xb, xc, fa, fb, fc, funcalls = bracket(func, args=args)
    elif len(brack) == 2:
        xa, xb, xc, fa, fb, fc, funcalls = bracket(func, xa=brack[0], xb=brack[1], args=args)
    elif len(brack) == 3:
        xa, xb, xc = brack
        if xa > xc:
            xc, xa = (xa, xc)
        if not (xa < xb and xb < xc):
            raise ValueError('Bracketing values (xa, xb, xc) do not fulfill this requirement: (xa < xb) and (xb < xc)')
        fa = func(*(xa,) + args)
        fb = func(*(xb,) + args)
        fc = func(*(xc,) + args)
        if not (fb < fa and fb < fc):
            raise ValueError('Bracketing values (xa, xb, xc) do not fulfill this requirement: (f(xb) < f(xa)) and (f(xb) < f(xc))')
        funcalls = 3
    else:
        raise ValueError('Bracketing interval must be length 2 or 3 sequence.')
    _gR = 0.61803399
    _gC = 1.0 - _gR
    x3 = xc
    x0 = xa
    if np.abs(xc - xb) > np.abs(xb - xa):
        x1 = xb
        x2 = xb + _gC * (xc - xb)
    else:
        x2 = xb
        x1 = xb - _gC * (xb - xa)
    f1 = func(*(x1,) + args)
    f2 = func(*(x2,) + args)
    funcalls += 2
    nit = 0
    if disp > 2:
        print(' ')
        print(f"{'Func-count':^12} {'x':^12} {'f(x)': ^12}")
    for i in range(maxiter):
        if np.abs(x3 - x0) <= tol * (np.abs(x1) + np.abs(x2)):
            break
        if f2 < f1:
            x0 = x1
            x1 = x2
            x2 = _gR * x1 + _gC * x3
            f1 = f2
            f2 = func(*(x2,) + args)
        else:
            x3 = x2
            x2 = x1
            x1 = _gR * x2 + _gC * x0
            f2 = f1
            f1 = func(*(x1,) + args)
        funcalls += 1
        if disp > 2:
            if f1 < f2:
                xmin, fval = (x1, f1)
            else:
                xmin, fval = (x2, f2)
            print(f'{funcalls:^12g} {xmin:^12.6g} {fval:^12.6g}')
        nit += 1
    if f1 < f2:
        xmin = x1
        fval = f1
    else:
        xmin = x2
        fval = f2
    success = nit < maxiter and (not (np.isnan(fval) or np.isnan(xmin)))
    if success:
        message = f'\nOptimization terminated successfully;\nThe returned value satisfies the termination criteria\n(using xtol = {xtol} )'
    else:
        if nit >= maxiter:
            message = '\nMaximum number of iterations exceeded'
        if np.isnan(xmin) or np.isnan(fval):
            message = f"{_status_message['nan']}"
    if disp:
        _print_success_message_or_warn(not success, message)
    return OptimizeResult(fun=fval, nfev=funcalls, x=xmin, nit=nit, success=success, message=message)




def bracket(func, xa=0.0, xb=1.0, args=(), grow_limit=110.0, maxiter=1000):
    _gold = 1.618034
    _verysmall_num = 1e-21
    xa, xb = np.asarray([xa, xb])
    fa = func(*(xa,) + args)
    fb = func(*(xb,) + args)
    if fa < fb:
        xa, xb = (xb, xa)
        fa, fb = (fb, fa)
    xc = xb + _gold * (xb - xa)
    fc = func(*(xc,) + args)
    funcalls = 3
    iter = 0
    while fc < fb:
        tmp1 = (xb - xa) * (fb - fc)
        tmp2 = (xb - xc) * (fb - fa)
        val = tmp2 - tmp1
        if np.abs(val) < _verysmall_num:
            denom = 2.0 * _verysmall_num
        else:
            denom = 2.0 * val
        w = xb - ((xb - xc) * tmp2 - (xb - xa) * tmp1) / denom
        wlim = xb + grow_limit * (xc - xb)
        msg = 'No valid bracket was found before the iteration limit was reached. Consider trying different initial points or increasing `maxiter`.'
        if iter > maxiter:
            raise RuntimeError(msg)
        iter += 1
        if (w - xc) * (xb - w) > 0.0:
            fw = func(*(w,) + args)
            funcalls += 1
            if fw < fc:
                xa = xb
                xb = w
                fa = fb
                fb = fw
                break
            elif fw > fb:
                xc = w
                fc = fw
                break
            w = xc + _gold * (xc - xb)
            fw = func(*(w,) + args)
            funcalls += 1
        elif (w - wlim) * (wlim - xc) >= 0.0:
            w = wlim
            fw = func(*(w,) + args)
            funcalls += 1
        elif (w - wlim) * (xc - w) > 0.0:
            fw = func(*(w,) + args)
            funcalls += 1
            if fw < fc:
                xb = xc
                xc = w
                w = xc + _gold * (xc - xb)
                fb = fc
                fc = fw
                fw = func(*(w,) + args)
                funcalls += 1
        else:
            w = xc + _gold * (xc - xb)
            fw = func(*(w,) + args)
            funcalls += 1
        xa = xb
        xb = xc
        xc = w
        fa = fb
        fb = fc
        fc = fw
    cond1 = fb < fc and fb <= fa or (fb < fa and fb <= fc)
    cond2 = xa < xb < xc or xc < xb < xa
    cond3 = np.isfinite(xa) and np.isfinite(xb) and np.isfinite(xc)
    msg = 'The algorithm terminated without finding a valid bracket. Consider trying different initial points.'
    if not (cond1 and cond2 and cond3):
        e = BracketError(msg)
        e.data = (xa, xb, xc, fa, fb, fc, funcalls)
        raise e
    return (xa, xb, xc, fa, fb, fc, funcalls)




class BracketError(RuntimeError):
    pass




def _recover_from_bracket_error(solver, fun, bracket, args, **options):
    try:
        res = solver(fun, bracket, args, **options)
    except BracketError as e:
        msg = str(e)
        xa, xb, xc, fa, fb, fc, funcalls = e.data
        xs, fs = ([xa, xb, xc], [fa, fb, fc])
        if np.any(np.isnan([xs, fs])):
            x, fun = (np.nan, np.nan)
        else:
            imin = np.argmin(fs)
            x, fun = (xs[imin], fs[imin])
        return OptimizeResult(fun=fun, nfev=funcalls, x=x, nit=0, success=False, message=msg)
    return res




def _endprint(x, flag, fval, maxfun, xtol, disp):
    if flag == 0:
        if disp > 1:
            print('\nOptimization terminated successfully;\nThe returned value satisfies the termination criteria\n(using xtol = ', xtol, ')')
        return
    if flag == 1:
        msg = '\nMaximum number of function evaluations exceeded --- increase maxfun argument.\n'
    elif flag == 2:
        msg = f"\n{_status_message['nan']}"
    _print_success_message_or_warn(flag, msg)
    return




def _wrap_callback(callback, method=None):
    if callback is None or method in {'tnc', 'cobyla', 'cobyqa'}:
        return callback
    sig = wrapped_inspect_signature(callback)
    if set(sig.parameters) == {'intermediate_result'}:

        def wrapped_callback(res):
            return callback(intermediate_result=res)
    elif method == 'trust-constr':

        def wrapped_callback(res):
            return callback(np.copy(res.x), res)
    elif method == 'differential_evolution':

        def wrapped_callback(res):
            return callback(np.copy(res.x), res.convergence)
    else:

        def wrapped_callback(res):
            return callback(np.copy(res.x))
    wrapped_callback.stop_iteration = False
    return wrapped_callback




def fminbound(func, x1, x2, args=(), xtol=1e-05, maxfun=500, full_output=0, disp=1):
    options = {'xatol': xtol, 'maxiter': maxfun, 'disp': disp}
    res = _minimize_scalar_bounded(func, (x1, x2), args, **options)
    if full_output:
        return (res['x'], res['fun'], res['status'], res['nfev'])
    else:
        return res['x']




def fmin(func, x0, args=(), xtol=0.0001, ftol=0.0001, maxiter=None, maxfun=None, full_output=0, disp=1, retall=0, callback=None, initial_simplex=None):
    opts = {'xatol': xtol, 'fatol': ftol, 'maxiter': maxiter, 'maxfev': maxfun, 'disp': disp, 'return_all': retall, 'initial_simplex': initial_simplex}
    callback = _wrap_callback(callback)
    res = _minimize_neldermead(func, x0, args, callback=callback, **opts)
    if full_output:
        retlist = (res['x'], res['fun'], res['nit'], res['nfev'], res['status'])
        if retall:
            retlist += (res['allvecs'],)
        return retlist
    elif retall:
        return (res['x'], res['allvecs'])
    else:
        return res['x']




def fmin_bfgs(f, x0, fprime=None, args=(), gtol=1e-05, norm=np.inf, epsilon=_epsilon, maxiter=None, full_output=0, disp=1, retall=0, callback=None, xrtol=0, c1=0.0001, c2=0.9, hess_inv0=None):
    opts = {'gtol': gtol, 'norm': norm, 'eps': epsilon, 'disp': disp, 'maxiter': maxiter, 'return_all': retall, 'xrtol': xrtol, 'c1': c1, 'c2': c2, 'hess_inv0': hess_inv0}
    callback = _wrap_callback(callback)
    res = _minimize_bfgs(f, x0, args, fprime, callback=callback, **opts)
    if full_output:
        retlist = (res['x'], res['fun'], res['jac'], res['hess_inv'], res['nfev'], res['njev'], res['status'])
        if retall:
            retlist += (res['allvecs'],)
        return retlist
    elif retall:
        return (res['x'], res['allvecs'])
    else:
        return res['x']




def fmin_cg(f, x0, fprime=None, args=(), gtol=1e-05, norm=np.inf, epsilon=_epsilon, maxiter=None, full_output=0, disp=1, retall=0, callback=None, c1=0.0001, c2=0.4):
    opts = {'gtol': gtol, 'norm': norm, 'eps': epsilon, 'disp': disp, 'maxiter': maxiter, 'return_all': retall}
    callback = _wrap_callback(callback)
    res = _minimize_cg(f, x0, args, fprime, callback=callback, c1=c1, c2=c2, **opts)
    if full_output:
        retlist = (res['x'], res['fun'], res['nfev'], res['njev'], res['status'])
        if retall:
            retlist += (res['allvecs'],)
        return retlist
    elif retall:
        return (res['x'], res['allvecs'])
    else:
        return res['x']




def fmin_powell(func, x0, args=(), xtol=1e-4, ftol=1e-4, maxiter=None, maxfun=None, full_output=0, disp=1, retall=0,
                callback=None, direc=None):
    """Find a local minimum of func(x, *args) from x0 by Powell's method, without derivatives:
    minimize(method="Powell") with older names.  Returns x, or with full_output x, the value, the directions, the numbers
    of iterations and calls and a warning flag (0: success); with retall the points of all iterations too."""
    from _packs import descent_derivative_free as _dfo
    return _dfo.fmin_powell(func, x0, args, xtol, ftol, maxiter, maxfun, full_output, disp, retall, callback, direc)


def fmin_cobyla(func, x0, cons, args=(), consargs=None, rhobeg=1.0, rhoend=1e-4, maxfun=1000, disp=None, catol=2e-4, *,
                callback=None):
    """Find a local minimum of func(x, *args) where each function of cons is >= 0, without derivatives, by linear
    models: minimize(method="COBYLA") with older names.  Returns x.  rhobeg should be about a tenth of the size of the
    region the constraints leave."""
    from _packs import descent_derivative_free as _dfo
    return _dfo.fmin_cobyla(func, x0, cons, args, consargs, rhobeg, rhoend, maxfun, disp, catol, callback)


class LineSearchWarning(RuntimeWarning):
    pass




def _check_c1_c2(c1, c2):
    if not 0 < c1 < c2 < 1:
        raise ValueError("'c1' and 'c2' do not satisfy'0 < c1 < c2 < 1'.")




def line_search_wolfe1(f, fprime, xk, pk, gfk=None, old_fval=None, old_old_fval=None, args=(), c1=0.0001, c2=0.9, amax=50, amin=1e-08, xtol=1e-14):
    return _search_wolfe1(np.dot, f, fprime, xk, pk, gfk, old_fval, old_old_fval, args, c1, c2, amax, amin, xtol)


def _search_wolfe1(_dot, f, fprime, xk, pk, gfk=None, old_fval=None, old_old_fval=None, args=(), c1=0.0001, c2=0.9, amax=50, amin=1e-08, xtol=1e-14):
    # (_dot: Newton-CG's exact kernel, _opt_dot; BFGS and CG keep the fast np.dot)
    if gfk is None:
        gfk = fprime(xk, *args)
    gval = [gfk]
    gc = [0]
    fc = [0]

    def phi(s):
        fc[0] += 1
        return f(xk + s * pk, *args)

    def derphi(s):
        gval[0] = fprime(xk + s * pk, *args)
        gc[0] += 1
        return _dot(gval[0], pk)
    derphi0 = _dot(gfk, pk)
    stp, fval, old_fval = scalar_search_wolfe1(phi, derphi, old_fval, old_old_fval, derphi0, c1=c1, c2=c2, amax=amax, amin=amin, xtol=xtol)
    return (stp, fc[0], gc[0], fval, old_fval, gval[0])




def scalar_search_wolfe1(phi, derphi, phi0=None, old_phi0=None, derphi0=None, c1=0.0001, c2=0.9, amax=50, amin=1e-08, xtol=1e-14):
    _check_c1_c2(c1, c2)
    if phi0 is None:
        phi0 = phi(0.0)
    if derphi0 is None:
        derphi0 = derphi(0.0)
    if old_phi0 is not None and derphi0 != 0:
        alpha1 = min(1.0, 1.01 * 2 * (phi0 - old_phi0) / derphi0)
        if alpha1 < 0:
            alpha1 = 1.0
    else:
        alpha1 = 1.0
    maxiter = 100
    dcsrch = DCSRCH(phi, derphi, c1, c2, xtol, amin, amax)
    stp, phi1, phi0, task = dcsrch(alpha1, phi0=phi0, derphi0=derphi0, maxiter=maxiter)
    return (stp, phi1, phi0)




def line_search_wolfe2(f, myfprime, xk, pk, gfk=None, old_fval=None, old_old_fval=None, args=(), c1=0.0001, c2=0.9, amax=None, extra_condition=None, maxiter=10):
    return _search_wolfe2(np.dot, f, myfprime, xk, pk, gfk, old_fval, old_old_fval, args, c1, c2, amax, extra_condition, maxiter)


def _search_wolfe2(_dot, f, myfprime, xk, pk, gfk=None, old_fval=None, old_old_fval=None, args=(), c1=0.0001, c2=0.9, amax=None, extra_condition=None, maxiter=10):
    fc = [0]
    gc = [0]
    gval = [None]
    gval_alpha = [None]

    def phi(alpha):
        fc[0] += 1
        return f(xk + alpha * pk, *args)
    fprime = myfprime

    def derphi(alpha):
        gc[0] += 1
        gval[0] = fprime(xk + alpha * pk, *args)
        gval_alpha[0] = alpha
        return _dot(gval[0], pk)
    if gfk is None:
        gfk = fprime(xk, *args)
    derphi0 = _dot(gfk, pk)
    if extra_condition is not None:

        def extra_condition2(alpha, phi):
            if gval_alpha[0] != alpha:
                derphi(alpha)
            x = xk + alpha * pk
            return extra_condition(alpha, x, phi, gval[0])
    else:
        extra_condition2 = None
    alpha_star, phi_star, old_fval, derphi_star = scalar_search_wolfe2(phi, derphi, old_fval, old_old_fval, derphi0, c1, c2, amax, extra_condition2, maxiter=maxiter)
    if derphi_star is None:
        warn('The line search algorithm did not converge', LineSearchWarning, stacklevel=3)
    else:
        derphi_star = gval[0]
    return (alpha_star, fc[0], gc[0], phi_star, old_fval, derphi_star)




def scalar_search_wolfe2(phi, derphi, phi0=None, old_phi0=None, derphi0=None, c1=0.0001, c2=0.9, amax=None, extra_condition=None, maxiter=10):
    _check_c1_c2(c1, c2)
    if phi0 is None:
        phi0 = phi(0.0)
    if derphi0 is None:
        derphi0 = derphi(0.0)
    alpha0 = 0
    if old_phi0 is not None and derphi0 != 0:
        alpha1 = min(1.0, 1.01 * 2 * (phi0 - old_phi0) / derphi0)
    else:
        alpha1 = 1.0
    if alpha1 < 0:
        alpha1 = 1.0
    if amax is not None:
        alpha1 = min(alpha1, amax)
    phi_a1 = phi(alpha1)
    phi_a0 = phi0
    derphi_a0 = derphi0
    if extra_condition is None:

        def extra_condition(alpha, phi):
            return True
    for i in range(maxiter):
        if alpha1 == 0 or (amax is not None and alpha0 > amax):
            alpha_star = None
            phi_star = phi0
            phi0 = old_phi0
            derphi_star = None
            if alpha1 == 0:
                msg = 'Rounding errors prevent the line search from converging'
            else:
                msg = 'The line search algorithm could not find a solution ' + f'less than or equal to amax: {amax}'
            warn(msg, LineSearchWarning, stacklevel=2)
            break
        not_first_iteration = i > 0
        if phi_a1 > phi0 + c1 * alpha1 * derphi0 or (phi_a1 >= phi_a0 and not_first_iteration):
            alpha_star, phi_star, derphi_star = _zoom(alpha0, alpha1, phi_a0, phi_a1, derphi_a0, phi, derphi, phi0, derphi0, c1, c2, extra_condition)
            break
        derphi_a1 = derphi(alpha1)
        if abs(derphi_a1) <= -c2 * derphi0:
            if extra_condition(alpha1, phi_a1):
                alpha_star = alpha1
                phi_star = phi_a1
                derphi_star = derphi_a1
                break
        if derphi_a1 >= 0:
            alpha_star, phi_star, derphi_star = _zoom(alpha1, alpha0, phi_a1, phi_a0, derphi_a1, phi, derphi, phi0, derphi0, c1, c2, extra_condition)
            break
        alpha2 = 2 * alpha1
        if amax is not None:
            alpha2 = min(alpha2, amax)
        alpha0 = alpha1
        alpha1 = alpha2
        phi_a0 = phi_a1
        phi_a1 = phi(alpha1)
        derphi_a0 = derphi_a1
    else:
        alpha_star = alpha1
        phi_star = phi_a1
        derphi_star = None
        warn('The line search algorithm did not converge', LineSearchWarning, stacklevel=2)
    return (alpha_star, phi_star, phi0, derphi_star)




def _cubicmin(a, fa, fpa, b, fb, c, fc):
    with np.errstate(divide='raise', over='raise', invalid='raise'):
        try:
            C = fpa
            db = b - a
            dc = c - a
            denom = (db * dc) ** 2 * (db - dc)
            d1 = np.empty((2, 2))
            d1[0, 0] = dc ** 2
            d1[0, 1] = -db ** 2
            d1[1, 0] = -dc ** 3
            d1[1, 1] = db ** 3
            [A, B] = np.dot(d1, np.asarray([fb - fa - C * db, fc - fa - C * dc]).flatten())
            A /= denom
            B /= denom
            radical = B * B - 3 * A * C
            xmin = a + (-B + np.sqrt(radical)) / (3 * A)
        except ArithmeticError:
            return None
    if not np.isfinite(xmin):
        return None
    return xmin




def _quadmin(a, fa, fpa, b, fb):
    with np.errstate(divide='raise', over='raise', invalid='raise'):
        try:
            D = fa
            C = fpa
            db = b - a * 1.0
            B = (fb - D - C * db) / (db * db)
            xmin = a - C / (2.0 * B)
        except ArithmeticError:
            return None
    if not np.isfinite(xmin):
        return None
    return xmin




def _zoom(a_lo, a_hi, phi_lo, phi_hi, derphi_lo, phi, derphi, phi0, derphi0, c1, c2, extra_condition):
    maxiter = 10
    i = 0
    delta1 = 0.2
    delta2 = 0.1
    phi_rec = phi0
    a_rec = 0
    while True:
        dalpha = a_hi - a_lo
        if dalpha < 0:
            a, b = (a_hi, a_lo)
        else:
            a, b = (a_lo, a_hi)
        if i > 0:
            cchk = delta1 * dalpha
            a_j = _cubicmin(a_lo, phi_lo, derphi_lo, a_hi, phi_hi, a_rec, phi_rec)
        if i == 0 or a_j is None or a_j > b - cchk or (a_j < a + cchk):
            qchk = delta2 * dalpha
            a_j = _quadmin(a_lo, phi_lo, derphi_lo, a_hi, phi_hi)
            if a_j is None or a_j > b - qchk or a_j < a + qchk:
                a_j = a_lo + 0.5 * dalpha
        phi_aj = phi(a_j)
        if phi_aj > phi0 + c1 * a_j * derphi0 or phi_aj >= phi_lo:
            phi_rec = phi_hi
            a_rec = a_hi
            a_hi = a_j
            phi_hi = phi_aj
        else:
            derphi_aj = derphi(a_j)
            if abs(derphi_aj) <= -c2 * derphi0 and extra_condition(a_j, phi_aj):
                a_star = a_j
                val_star = phi_aj
                valprime_star = derphi_aj
                break
            if derphi_aj * (a_hi - a_lo) >= 0:
                phi_rec = phi_hi
                a_rec = a_hi
                a_hi = a_lo
                phi_hi = phi_lo
            else:
                phi_rec = phi_lo
                a_rec = a_lo
            a_lo = a_j
            phi_lo = phi_aj
            derphi_lo = derphi_aj
        i += 1
        if i > maxiter:
            a_star = None
            val_star = None
            valprime_star = None
            break
    return (a_star, val_star, valprime_star)




class DCSRCH:

    def __init__(self, phi, derphi, ftol, gtol, xtol, stpmin, stpmax):
        self.stage = None
        self.ginit = None
        self.gtest = None
        self.gx = None
        self.gy = None
        self.finit = None
        self.fx = None
        self.fy = None
        self.stx = None
        self.sty = None
        self.stmin = None
        self.stmax = None
        self.width = None
        self.width1 = None
        self.ftol = ftol
        self.gtol = gtol
        self.xtol = xtol
        self.stpmin = stpmin
        self.stpmax = stpmax
        self.phi = phi
        self.derphi = derphi

    def __call__(self, alpha1, phi0=None, derphi0=None, maxiter=100):
        if phi0 is None:
            phi0 = self.phi(0.0)
        if derphi0 is None:
            derphi0 = self.derphi(0.0)
        phi1 = phi0
        derphi1 = derphi0
        task = b'START'
        for i in range(maxiter):
            stp, phi1, derphi1, task = self._iterate(alpha1, phi1, derphi1, task)
            if not np.isfinite(stp):
                task = b'WARN'
                stp = None
                break
            if task[:2] == b'FG':
                alpha1 = stp
                phi1 = self.phi(stp)
                derphi1 = self.derphi(stp)
            else:
                break
        else:
            stp = None
            task = b'WARNING: dcsrch did not converge within max iterations'
        if task[:5] == b'ERROR' or task[:4] == b'WARN':
            stp = None
        return (stp, phi1, phi0, task)

    def _iterate(self, stp, f, g, task):
        p5 = 0.5
        p66 = 0.66
        xtrapl = 1.1
        xtrapu = 4.0
        if task[:5] == b'START':
            if stp < self.stpmin:
                task = b'ERROR: STP .LT. STPMIN'
            if stp > self.stpmax:
                task = b'ERROR: STP .GT. STPMAX'
            if g >= 0:
                task = b'ERROR: INITIAL G .GE. ZERO'
            if self.ftol < 0:
                task = b'ERROR: FTOL .LT. ZERO'
            if self.gtol < 0:
                task = b'ERROR: GTOL .LT. ZERO'
            if self.xtol < 0:
                task = b'ERROR: XTOL .LT. ZERO'
            if self.stpmin < 0:
                task = b'ERROR: STPMIN .LT. ZERO'
            if self.stpmax < self.stpmin:
                task = b'ERROR: STPMAX .LT. STPMIN'
            if task[:5] == b'ERROR':
                return (stp, f, g, task)
            self.brackt = False
            self.stage = 1
            self.finit = f
            self.ginit = g
            self.gtest = self.ftol * self.ginit
            self.width = self.stpmax - self.stpmin
            self.width1 = self.width / p5
            self.stx = 0.0
            self.fx = self.finit
            self.gx = self.ginit
            self.sty = 0.0
            self.fy = self.finit
            self.gy = self.ginit
            self.stmin = 0
            self.stmax = stp + xtrapu * stp
            task = b'FG'
            return (stp, f, g, task)
        ftest = self.finit + stp * self.gtest
        if self.stage == 1 and f <= ftest and (g >= 0):
            self.stage = 2
        if self.brackt and (stp <= self.stmin or stp >= self.stmax):
            task = b'WARNING: ROUNDING ERRORS PREVENT PROGRESS'
        if self.brackt and self.stmax - self.stmin <= self.xtol * self.stmax:
            task = b'WARNING: XTOL TEST SATISFIED'
        if stp == self.stpmax and f <= ftest and (g <= self.gtest):
            task = b'WARNING: STP = STPMAX'
        if stp == self.stpmin and (f > ftest or g >= self.gtest):
            task = b'WARNING: STP = STPMIN'
        if f <= ftest and abs(g) <= self.gtol * -self.ginit:
            task = b'CONVERGENCE'
        if task[:4] == b'WARN' or task[:4] == b'CONV':
            return (stp, f, g, task)
        if self.stage == 1 and f <= self.fx and (f > ftest):
            fm = f - stp * self.gtest
            fxm = self.fx - self.stx * self.gtest
            fym = self.fy - self.sty * self.gtest
            gm = g - self.gtest
            gxm = self.gx - self.gtest
            gym = self.gy - self.gtest
            with np.errstate(invalid='ignore', over='ignore'):
                tup = dcstep(self.stx, fxm, gxm, self.sty, fym, gym, stp, fm, gm, self.brackt, self.stmin, self.stmax)
                self.stx, fxm, gxm, self.sty, fym, gym, stp, self.brackt = tup
            self.fx = fxm + self.stx * self.gtest
            self.fy = fym + self.sty * self.gtest
            self.gx = gxm + self.gtest
            self.gy = gym + self.gtest
        else:
            with np.errstate(invalid='ignore', over='ignore'):
                tup = dcstep(self.stx, self.fx, self.gx, self.sty, self.fy, self.gy, stp, f, g, self.brackt, self.stmin, self.stmax)
            self.stx, self.fx, self.gx, self.sty, self.fy, self.gy, stp, self.brackt = tup
        if self.brackt:
            if abs(self.sty - self.stx) >= p66 * self.width1:
                stp = self.stx + p5 * (self.sty - self.stx)
            self.width1 = self.width
            self.width = abs(self.sty - self.stx)
        if self.brackt:
            self.stmin = min(self.stx, self.sty)
            self.stmax = max(self.stx, self.sty)
        else:
            self.stmin = stp + xtrapl * (stp - self.stx)
            self.stmax = stp + xtrapu * (stp - self.stx)
        stp = np.clip(stp, self.stpmin, self.stpmax)
        if self.brackt and (stp <= self.stmin or stp >= self.stmax) or (self.brackt and self.stmax - self.stmin <= self.xtol * self.stmax):
            stp = self.stx
        task = b'FG'
        return (stp, f, g, task)




def dcstep(stx, fx, dx, sty, fy, dy, stp, fp, dp, brackt, stpmin, stpmax):
    sgn_dp = np.sign(dp)
    sgn_dx = np.sign(dx)
    sgnd = sgn_dp * sgn_dx
    if fp > fx:
        theta = 3.0 * (fx - fp) / (stp - stx) + dx + dp
        s = max(abs(theta), abs(dx), abs(dp))
        gamma = s * np.sqrt((theta / s) ** 2 - dx / s * (dp / s))
        if stp < stx:
            gamma *= -1
        p = gamma - dx + theta
        q = gamma - dx + gamma + dp
        r = p / q
        stpc = stx + r * (stp - stx)
        stpq = stx + dx / ((fx - fp) / (stp - stx) + dx) / 2.0 * (stp - stx)
        if abs(stpc - stx) <= abs(stpq - stx):
            stpf = stpc
        else:
            stpf = stpc + (stpq - stpc) / 2.0
        brackt = True
    elif sgnd < 0.0:
        theta = 3 * (fx - fp) / (stp - stx) + dx + dp
        s = max(abs(theta), abs(dx), abs(dp))
        gamma = s * np.sqrt((theta / s) ** 2 - dx / s * (dp / s))
        if stp > stx:
            gamma *= -1
        p = gamma - dp + theta
        q = gamma - dp + gamma + dx
        r = p / q
        stpc = stp + r * (stx - stp)
        stpq = stp + dp / (dp - dx) * (stx - stp)
        if abs(stpc - stp) > abs(stpq - stp):
            stpf = stpc
        else:
            stpf = stpq
        brackt = True
    elif abs(dp) < abs(dx):
        theta = 3 * (fx - fp) / (stp - stx) + dx + dp
        s = max(abs(theta), abs(dx), abs(dp))
        gamma = s * np.sqrt(max(0, (theta / s) ** 2 - dx / s * (dp / s)))
        if stp > stx:
            gamma = -gamma
        p = gamma - dp + theta
        q = gamma + (dx - dp) + gamma
        r = p / q
        if r < 0 and gamma != 0:
            stpc = stp + r * (stx - stp)
        elif stp > stx:
            stpc = stpmax
        else:
            stpc = stpmin
        stpq = stp + dp / (dp - dx) * (stx - stp)
        if brackt:
            if abs(stpc - stp) < abs(stpq - stp):
                stpf = stpc
            else:
                stpf = stpq
            if stp > stx:
                stpf = min(stp + 0.66 * (sty - stp), stpf)
            else:
                stpf = max(stp + 0.66 * (sty - stp), stpf)
        else:
            if abs(stpc - stp) > abs(stpq - stp):
                stpf = stpc
            else:
                stpf = stpq
            stpf = np.clip(stpf, stpmin, stpmax)
    elif brackt:
        theta = 3.0 * (fp - fy) / (sty - stp) + dy + dp
        s = max(abs(theta), abs(dy), abs(dp))
        gamma = s * np.sqrt((theta / s) ** 2 - dy / s * (dp / s))
        if stp > sty:
            gamma = -gamma
        p = gamma - dp + theta
        q = gamma - dp + gamma + dy
        r = p / q
        stpc = stp + r * (sty - stp)
        stpf = stpc
    elif stp > stx:
        stpf = stpmax
    else:
        stpf = stpmin
    if fp > fx:
        sty = stp
        fy = fp
        dy = dp
    else:
        if sgnd < 0:
            sty = stx
            fy = fx
            dy = dx
        stx = stp
        fx = fp
        dx = dp
    stp = stpf
    return (stx, fx, dx, sty, fy, dy, stp, brackt)




FD_METHODS = ('2-point', '3-point', 'cs')




class _ScalarGradWrapper:

    def __init__(self, grad, fun=None, args=None, finite_diff_options=None):
        self.fun = fun
        self.grad = grad
        self.args = [] if args is None else args
        self.finite_diff_options = finite_diff_options
        self.ngev = 0
        self.nfev = 0

    def __call__(self, x, f0=None, **kwds):
        if callable(self.grad):
            g = np.atleast_1d(self.grad(np.copy(x), *self.args))
        elif self.grad in FD_METHODS:
            g, dct = approx_derivative(self.fun, x, f0=f0, **self.finite_diff_options)
            self.nfev += dct['nfev']
        self.ngev += 1
        return g




class _ScalarHessWrapper:

    def __init__(self, hess, x0=None, grad=None, args=None, finite_diff_options=None):
        self.hess = hess
        self.grad = grad
        self.args = [] if args is None else args
        self.finite_diff_options = finite_diff_options
        self.ngev = 0
        self.nhev = 0
        self.H = None
        self._hess_func = None
        if callable(hess):
            self.H = hess(np.copy(x0), *args)
            self.nhev += 1
            if sps.issparse(self.H):
                self._hess_func = 'sparse_callable'
                self.H = sps.csr_array(self.H)
            elif isinstance(self.H, LinearOperator):
                self._hess_func = 'linearoperator_callable'
            else:
                self._hess_func = 'dense_callable'
                self.H = None if self.H is None else np.atleast_2d(np.asarray(self.H))
        elif hess in FD_METHODS:
            self._hess_func = 'fd_hess'

    def __call__(self, x, f0=None, **kwds):
        match self._hess_func:
            case 'sparse_callable':
                _h = self._sparse_callable
            case 'linearoperator_callable':
                _h = self._linearoperator_callable
            case 'dense_callable':
                _h = self._dense_callable
            case 'fd_hess':
                _h = self._fd_hess
        return _h(np.copy(x), f0=f0)

    def _fd_hess(self, x, f0=None, **kwds):
        self.H, dct = approx_derivative(self.grad, x, f0=f0, **self.finite_diff_options)
        self.ngev += dct['nfev']
        return self.H

    def _sparse_callable(self, x, **kwds):
        self.nhev += 1
        self.H = sps.csr_array(self.hess(x, *self.args))
        return self.H

    def _dense_callable(self, x, **kwds):
        self.nhev += 1
        self.H = np.atleast_2d(np.asarray(self.hess(x, *self.args)))
        return self.H

    def _linearoperator_callable(self, x, **kwds):
        self.nhev += 1
        self.H = self.hess(x, *self.args)
        return self.H




class ScalarFunction:

    def __init__(self, fun, x0, args, grad, hess, finite_diff_rel_step=None, finite_diff_bounds=(-np.inf, np.inf), epsilon=None, workers=None):
        if not callable(grad) and grad not in FD_METHODS:
            raise ValueError(f'`grad` must be either callable or one of {FD_METHODS}.')
        if not (callable(hess) or hess in FD_METHODS or isinstance(hess, HessianUpdateStrategy)):
            raise ValueError(f'`hess` must be either callable, HessianUpdateStrategy or one of {FD_METHODS}.')
        if grad in FD_METHODS and hess in FD_METHODS:
            raise ValueError('Whenever the gradient is estimated via finite-differences, we require the Hessian to be estimated using one of the quasi-Newton strategies.')
        _x = np.atleast_1d(np.asarray(x0))
        _dtype = np.float64
        if np.issubdtype(_x.dtype, np.floating):
            _dtype = _x.dtype
        self._wrapped_fun = _ScalarFunctionWrapper(fun, args)
        self._orig_fun = fun
        self._orig_grad = grad
        self._orig_hess = hess
        self._args = args
        self.x = _x.astype(_dtype)
        self.x_dtype = _dtype
        self.n = self.x.size
        self.f_updated = False
        self.g_updated = False
        self.H_updated = False
        self._lowest_x = None
        self._lowest_f = np.inf
        workers = workers or map
        finite_diff_options = {}
        if grad in FD_METHODS:
            finite_diff_options['method'] = grad
            finite_diff_options['rel_step'] = finite_diff_rel_step
            finite_diff_options['abs_step'] = epsilon
            finite_diff_options['bounds'] = finite_diff_bounds
            finite_diff_options['workers'] = workers
            finite_diff_options['full_output'] = True
        if hess in FD_METHODS:
            finite_diff_options['method'] = hess
            finite_diff_options['rel_step'] = finite_diff_rel_step
            finite_diff_options['abs_step'] = epsilon
            finite_diff_options['as_linear_operator'] = True
            finite_diff_options['workers'] = workers
            finite_diff_options['full_output'] = True
        self._nfev = 0
        self._update_fun()
        self._wrapped_grad = _ScalarGradWrapper(grad, fun=self._wrapped_fun, args=args, finite_diff_options=finite_diff_options)
        self._update_grad()
        if isinstance(hess, HessianUpdateStrategy):
            self.H = hess
            self.H.initialize(self.n, 'hess')
            self.H_updated = True
            self.x_prev = None
            self.g_prev = None
            _FakeCounter = namedtuple('_FakeCounter', ['ngev', 'nhev'])
            self._wrapped_hess = _FakeCounter(ngev=0, nhev=0)
        elif callable(hess):
            self._wrapped_hess = _ScalarHessWrapper(hess, x0=x0, args=args, finite_diff_options=finite_diff_options)
            self.H = self._wrapped_hess.H
            self.H_updated = True
        elif hess in FD_METHODS:
            self._wrapped_hess = _ScalarHessWrapper(hess, x0=x0, args=args, grad=self._wrapped_grad, finite_diff_options=finite_diff_options)
            self._update_grad()
            self.H = self._wrapped_hess(self.x, f0=self.g)
            self.H_updated = True

    @property
    def nfev(self):
        return self._nfev + self._wrapped_grad.nfev

    @property
    def ngev(self):
        return self._wrapped_grad.ngev

    @property
    def nhev(self):
        return self._wrapped_hess.nhev

    def _update_x(self, x):
        if isinstance(self._orig_hess, HessianUpdateStrategy):
            self._update_grad()
            self.x_prev = self.x
            self.g_prev = self.g
            _x = np.atleast_1d(np.asarray(x))
            self.x = _x.astype(self.x_dtype)
            self.f_updated = False
            self.g_updated = False
            self.H_updated = False
            self._update_hess()
        else:
            _x = np.atleast_1d(np.asarray(x))
            self.x = _x.astype(self.x_dtype)
            self.f_updated = False
            self.g_updated = False
            self.H_updated = False

    def _update_fun(self):
        if not self.f_updated:
            fx = self._wrapped_fun(self.x)
            self._nfev += 1
            if fx < self._lowest_f:
                self._lowest_x = self.x
                self._lowest_f = fx
            self.f = fx
            self.f_updated = True

    def _update_grad(self):
        if not self.g_updated:
            if self._orig_grad in FD_METHODS:
                self._update_fun()
            self.g = self._wrapped_grad(self.x, f0=self.f)
            self.g_updated = True

    def _update_hess(self):
        if not self.H_updated:
            if self._orig_hess in FD_METHODS:
                self._update_grad()
                self.H = self._wrapped_hess(self.x, f0=self.g)
            elif isinstance(self._orig_hess, HessianUpdateStrategy):
                self._update_grad()
                self.H.update(self.x - self.x_prev, self.g - self.g_prev)
            else:
                self.H = self._wrapped_hess(self.x)
            self.H_updated = True

    def fun(self, x):
        if not np.array_equal(x, self.x):
            self._update_x(x)
        self._update_fun()
        return self.f

    def grad(self, x):
        if not np.array_equal(x, self.x):
            self._update_x(x)
        self._update_grad()
        return self.g

    def hess(self, x):
        if not np.array_equal(x, self.x):
            self._update_x(x)
        self._update_hess()
        return self.H

    def fun_and_grad(self, x):
        if not np.array_equal(x, self.x):
            self._update_x(x)
        self._update_fun()
        self._update_grad()
        return (self.f, self.g)




class _Fun_Wrapper:

    def __init__(self, fun, x0, args, kwargs):
        self.fun = fun
        self.x0 = x0
        self.args = args
        self.kwargs = kwargs

    def __call__(self, x):
        if np.issubdtype(x.dtype, np.floating) and x.dtype != self.x0.dtype:
            x = x.astype(self.x0.dtype)
        f = np.atleast_1d(self.fun(x, *self.args, **self.kwargs))
        if f.ndim > 1:
            raise RuntimeError('`fun` return value has more than 1 dimension.')
        return f




def _adjust_scheme_to_bounds(x0, h, num_steps, scheme, lb, ub):
    if scheme == '1-sided':
        use_one_sided = np.ones_like(h, dtype=bool)
    elif scheme == '2-sided':
        h = np.abs(h)
        use_one_sided = np.zeros_like(h, dtype=bool)
    else:
        raise ValueError("`scheme` must be '1-sided' or '2-sided'.")
    if np.all((lb == -np.inf) & (ub == np.inf)):
        return (h, use_one_sided)
    h_total = h * num_steps
    h_adjusted = h.copy()
    lower_dist = x0 - lb
    upper_dist = ub - x0
    if scheme == '1-sided':
        x = x0 + h_total
        violated = (x < lb) | (x > ub)
        fitting = np.abs(h_total) <= np.maximum(lower_dist, upper_dist)
        h_adjusted[violated & fitting] *= -1
        forward = (upper_dist >= lower_dist) & ~fitting
        h_adjusted[forward] = upper_dist[forward] / num_steps
        backward = (upper_dist < lower_dist) & ~fitting
        h_adjusted[backward] = -lower_dist[backward] / num_steps
    elif scheme == '2-sided':
        central = (lower_dist >= h_total) & (upper_dist >= h_total)
        forward = (upper_dist >= lower_dist) & ~central
        h_adjusted[forward] = np.minimum(h[forward], 0.5 * upper_dist[forward] / num_steps)
        use_one_sided[forward] = True
        backward = (upper_dist < lower_dist) & ~central
        h_adjusted[backward] = -np.minimum(h[backward], 0.5 * lower_dist[backward] / num_steps)
        use_one_sided[backward] = True
        min_dist = np.minimum(upper_dist, lower_dist) / num_steps
        adjusted_central = ~central & (np.abs(h_adjusted) <= min_dist)
        h_adjusted[adjusted_central] = min_dist[adjusted_central]
        use_one_sided[adjusted_central] = False
    return (h_adjusted, use_one_sided)




def _compute_absolute_step(rel_step, x0, f0, method):
    sign_x0 = (x0 >= 0).astype(x0.dtype) * 2 - 1
    rstep = _eps_for_method(x0.dtype, f0.dtype, method)
    default_abs_step = (rstep * sign_x0 * np.maximum(1.0, np.abs(x0))).astype(x0.dtype)
    if rel_step is None:
        abs_step = default_abs_step
    else:
        abs_step = (rel_step * sign_x0 * np.abs(x0)).astype(x0.dtype)
        dx = x0 + abs_step - x0
        abs_step = np.where(dx == 0, default_abs_step, abs_step)
    return abs_step




def _prepare_bounds(bounds, x0):
    lb, ub = (np.asarray(b, dtype=float) for b in bounds)
    if lb.ndim == 0:
        lb = np.resize(lb, x0.shape)
    if ub.ndim == 0:
        ub = np.resize(ub, x0.shape)
    return (lb, ub)




@functools.lru_cache
def _eps_for_method(x0_dtype, f0_dtype, method):
    EPS = np.finfo(np.float64).eps
    x0_is_fp = False
    if np.issubdtype(x0_dtype, np.inexact):
        EPS = np.finfo(x0_dtype).eps
        x0_itemsize = np.dtype(x0_dtype).itemsize
        x0_is_fp = True
    if np.issubdtype(f0_dtype, np.inexact):
        f0_itemsize = np.dtype(f0_dtype).itemsize
        if x0_is_fp and f0_itemsize < x0_itemsize:
            EPS = np.finfo(f0_dtype).eps
    if method in ['2-point', 'cs']:
        return EPS ** 0.5
    elif method in ['3-point']:
        return EPS ** (1 / 3)
    else:
        raise RuntimeError("Unknown step method, should be one of {'2-point', '3-point', 'cs'}")




# ---------------------------------------------------------------------------------------------------------------------
# L-BFGS-B: SciPy 1.18.1's scipy/optimize/src/lbfgsb.c (its C translation of L-BFGS-B 3.0, Zhu, Byrd, Lu, Nocedal and
# Morales, BSD 3-Clause), function by function in the same arithmetic order: setulb's reverse communication is a
# generator (_lb_mainlb) that yields where mainlb returns for f and g (FG) or a new iterate (NEW_X).  Its BLAS and LAPACK
# calls are plain loops in the reference order (ddot, daxpy, dscal and dcopy; dpotrf as dpotf2, dtrtrs as dtrsm), but
# dnrm2, which OpenBLAS sums in x87 extended precision on x86-64, is the correctly rounded norm.  The arrays are lists
# of floats: ws and wy (n x m) as m columns, sy, ss and wt (m x m) and wn and snd (2m x 2m) column-major as in the C.

_LB_START, _LB_NEW_X, _LB_RESTART, _LB_FG, _LB_CONVERGENCE, _LB_STOP, _LB_WARNING, _LB_ERROR, _LB_ABNORMAL = range(9)
_LB_NO_MSG, _LB_FG_START, _LB_FG_LNSRCH, _LB_CONV_GRAD, _LB_CONV_F = 0, 301, 302, 401, 402
_lb_epsmach = 2.220446049250313e-016
_lb_inf = float("inf")
_lb_nan = float("nan")


def _lb_div(a, b):
    # (C's a / b: by zero, an infinity or NaN rather than ZeroDivisionError)
    if b != 0.0:
        return a / b
    if a != a or a == 0.0:
        return _lb_nan
    return copysign(_lb_inf, a) * copysign(1.0, b)


def _lb_sqrt(a):
    return sqrt(a) if a >= 0.0 else _lb_nan


def _lb_fmax(a, b):
    # (glibc's fmax and fmin: a NaN argument loses to a number)
    return a if (a >= b or b != b) else b


def _lb_fmin(a, b):
    return a if (a <= b or b != b) else b


def _lb_ddot(nn, x, y):
    s = 0.0
    for i in range(nn):
        s = s + x[i] * y[i]
    return s


def _lb_two_prod(a, b):
    # (a * b = p + e exactly: Dekker's product, for |a|, |b| well inside the exponent range)
    p = a * b
    c = 134217729.0 * a
    ah = c - (c - a)
    al = a - ah
    c = 134217729.0 * b
    bh = c - (c - b)
    bl = b - bh
    return p, ((ah * bh - p) + ah * bl + al * bh) + al * bl


def _lb_square_terms(x, nn, scale):
    # (each (scale x[i])^2 as the exact pair p + e, Dekker's split; scale a power of two)
    for i in range(nn):
        a = x[i] * scale
        p = a * a
        c = 134217729.0 * a
        h = c - (c - a)
        t = a - h
        yield p
        yield ((h * h - p) + 2.0 * h * t) + t * t


def _lb_dnrm2(nn, x):
    # (the correctly rounded square root of the exact sum of squares, as OpenBLAS's x87 dnrm2 has it on x86-64: the
    # squares split exactly (Dekker) and summed by fsum, then the root's last bit decided against the exact sum)
    big = 0.0
    for i in range(nn):
        a = abs(x[i])
        if a != a:
            return a
        if a > big:
            big = a
    if big == 0.0 or big == _lb_inf:
        return big
    if big > 1e150 or big < 1e-140:
        return _lb_nrm2_exact(nn, x)
    return _lb_nrm2_scaled(nn, x, 1.0)


def _lb_nrm2_exact(nn, x):
    # (far from 1, where squares would overflow or lose bits: the sum of squares exactly, an integer over a power of
    # four, its root to 66 or more bits by isqrt with a sticky bit for any remainder, and that rounded once by int
    # division, correctly rounded into the subnormals, inf past the largest double, as BLAS's dnrm2 there)
    # (two passes over x, no list of its ratios beside L-BFGS-B's admitted state)
    qmax = max(float(x[i]).as_integer_ratio()[1].bit_length() - 1 for i in range(nn))
    total = 0
    for i in range(nn):
        p, d = float(x[i]).as_integer_ratio()
        total += (p * p) << (2 * (qmax - (d.bit_length() - 1)))
    t = max(0, (134 - total.bit_length()) // 2 + 1)
    r = isqrt(total << (2 * t))
    m = 2 * r + (1 if r * r != total << (2 * t) else 0)
    try:
        return m / (1 << (qmax + t + 1))
    except OverflowError:
        return _lb_inf


def _lb_nrm2_scaled(nn, x, scale):
    # (the terms generated twice rather than kept in a list: no scratch beside L-BFGS-B's admitted state)
    s = fsum(_lb_square_terms(x, nn, scale))
    s_lo = fsum(_lb_chain(_lb_square_terms(x, nn, scale), (-s,)))
    r = sqrt(s)
    p, e = _lb_two_prod(r, r)
    rn = nextafter(r, _lb_inf) if fsum([s, s_lo, -p, -e]) > 0.0 else nextafter(r, 0.0)
    # (the exact root lies between r and rn: r unless the exact sum is beyond the square of their midpoint,
    # 4 (s + s_lo) against r^2 + 2 r rn + rn^2)
    p2, e2 = _lb_two_prod(rn, rn)
    p3, e3 = _lb_two_prod(r, rn)
    beyond = fsum([4.0 * s, 4.0 * s_lo, -p, -e, -p2, -e2, -2.0 * p3, -2.0 * e3])
    if rn > r:
        return rn if beyond > 0.0 else r
    return rn if beyond < 0.0 else r


def _lb_daxpy(nn, a, x, y):
    if a == 0.0:
        return
    for i in range(nn):
        y[i] = y[i] + a * x[i]


def _lb_dpotrf(a, off, lda, nn):
    # (dpotrf, upper, as dpotf2: U'U = A, each row of U after its diagonal scaled by the diagonal's reciprocal)
    for j in range(nn):
        cj = off + lda * j
        s = 0.0
        for k in range(j):
            s = s + a[cj + k] * a[cj + k]
        ajj = a[cj + j] - s
        if not ajj > 0.0:
            a[cj + j] = ajj
            return j + 1
        ajj = sqrt(ajj)
        a[cj + j] = ajj
        rinv = 1.0 / ajj
        for i in range(j + 1, nn):
            ci = off + lda * i
            s = 0.0
            for k in range(j):
                s = s + a[ci + k] * a[cj + k]
            a[ci + j] = (a[ci + j] - s) * rinv
    return 0


def _lb_dtrtrs(trans, nn, nrhs, a, lda, b, boff, ldb, reciprocal=False):
    # (dtrtrs, upper, non-unit: a zero diagonal is info > 0; then dtrsm's reference loops, U'X = B or UX = B)
    for i in range(nn):
        if a[i + lda * i] == 0.0:
            return i + 1
    for j in range(nrhs):
        bj = boff + ldb * j
        if trans:
            for i in range(nn):
                temp = b[bj + i]
                ci = lda * i
                for k in range(i):
                    temp = temp - a[ci + k] * b[bj + k]
                pivot = a[ci + i]
                b[bj + i] = temp * (1.0 / pivot) if reciprocal else temp / pivot
        else:
            for k in range(nn - 1, -1, -1):
                if b[bj + k] != 0.0:
                    ck = lda * k
                    pivot = a[ck + k]
                    b[bj + k] = b[bj + k] * (1.0 / pivot) if reciprocal else b[bj + k] / pivot
                    bk = b[bj + k]
                    for i in range(k):
                        b[bj + i] = b[bj + i] - bk * a[ck + i]
    return 0


def _lb_active(n, l, u, nbd, x, iwhere):
    prjctd = 0
    cnstnd = 0
    boxed = 1
    for i in range(n):
        if nbd[i] > 0:
            if nbd[i] <= 2 and x[i] <= l[i]:
                if x[i] < l[i]:
                    prjctd = 1
                    x[i] = l[i]
            elif nbd[i] >= 2 and x[i] >= u[i]:
                if x[i] > u[i]:
                    prjctd = 1
                    x[i] = u[i]
    for i in range(n):
        if nbd[i] != 2:
            boxed = 0
        if nbd[i] == 0:
            iwhere[i] = -1
        else:
            cnstnd = 1
            if nbd[i] == 2 and u[i] - l[i] <= 0.0:
                iwhere[i] = 3
            else:
                iwhere[i] = 0
    return prjctd, cnstnd, boxed


def _lb_bmv(m, sy, wt, col, v, p):
    if col == 0:
        return 0
    p[col] = v[col]
    for i in range(1, col):
        i2 = col + i
        ssum = 0.0
        for k in range(i):
            ssum = ssum + sy[i + m * k] * v[k] / sy[k + m * k]
        p[i2] = v[i2] + ssum
    info = _lb_dtrtrs(True, col, 1, wt, m, p, col, col)
    if info != 0:
        return info
    for i in range(col):
        p[i] = v[i] / sqrt(sy[i + m * i])
    info = _lb_dtrtrs(False, col, 1, wt, m, p, col, col)
    if info != 0:
        return info
    for i in range(col):
        p[i] = -p[i] / sqrt(sy[i + m * i])
    for i in range(col):
        ssum = 0.0
        for k in range(i + 1, col):
            ssum = ssum + sy[k + m * i] * p[col + k] / sy[i + m * i]
        p[i] = p[i] + ssum
    return 0


def _lb_cauchy(n, x, l, u, nbd, g, iorder, iwhere, t, d, xcp, m, wy, ws, sy, wt, theta, col, head, p, c, wbp, v,
               nseg, sbgnrm):
    # (returns nseg and info)
    f1 = 0.0
    tl = 0.0
    tu = 0.0
    if sbgnrm <= 0.0:
        xcp[:] = x
        return nseg, 0
    bnded = 1
    nfree = n
    nbreak = -1
    ibkmin = 0
    bkmin = 0.0
    col2 = 2 * col
    for i in range(col2):
        p[i] = 0.0
    for i in range(n):
        neggi = -g[i]
        nbdi = nbd[i]
        if iwhere[i] != 3 and iwhere[i] != -1:
            if nbdi <= 2:
                tl = x[i] - l[i]
            if nbdi >= 2:
                tu = u[i] - x[i]
            xlower = nbdi <= 2 and tl <= 0.0
            xupper = nbdi >= 2 and tu <= 0.0
            iwhere[i] = 0
            if xlower:
                if neggi <= 0.0:
                    iwhere[i] = 1
            elif xupper:
                if neggi >= 0.0:
                    iwhere[i] = 2
            else:
                if abs(neggi) <= 0.0:
                    iwhere[i] = -3
        pointr = head
        if iwhere[i] != 0 and iwhere[i] != -1:
            d[i] = 0.0
        else:
            d[i] = neggi
            f1 = f1 - neggi * neggi
            for j in range(col):
                p[j] = p[j] + wy[pointr][i] * neggi
                p[col + j] = p[col + j] + ws[pointr][i] * neggi
                pointr = (pointr + 1) % m
            if nbdi <= 2 and nbdi != 0 and neggi < 0.0:
                nbreak += 1
                iorder[nbreak] = i
                t[nbreak] = tl / (-neggi)
                if nbreak == 0 or t[nbreak] < bkmin:
                    bkmin = t[nbreak]
                    ibkmin = nbreak
            elif nbdi >= 2 and neggi > 0.0:
                nbreak += 1
                iorder[nbreak] = i
                t[nbreak] = tu / neggi
                if nbreak == 0 or t[nbreak] < bkmin:
                    bkmin = t[nbreak]
                    ibkmin = nbreak
            else:
                nfree -= 1
                iorder[nfree] = i
                if abs(neggi) > 0.0:
                    bnded = 0
    if theta != 1.0:
        for j in range(col):
            p[col + j] = theta * p[col + j]
    xcp[:] = x
    if nbreak == -1 and nfree == n:
        return nseg, 0
    for j in range(col2):
        c[j] = 0.0
    f2 = -theta * f1
    f2_org = f2
    if col > 0:
        info = _lb_bmv(m, sy, wt, col, p, v)
        if info != 0:
            return nseg, info
        f2 = f2 - _lb_ddot(col2, v, p)
    dtm = _lb_div(-f1, f2)
    tsum = 0.0
    nseg = 1
    nleft = nbreak
    it = 0
    tj = 0.0
    while nbreak > -1:
        tj0 = tj
        if it == 0:
            tj = bkmin
            ibp = iorder[ibkmin]
        else:
            if it == 1:
                if ibkmin != nbreak:
                    t[ibkmin] = t[nbreak]
                    iorder[ibkmin] = iorder[nbreak]
            _lb_hpsolb(nleft, t, iorder, it - 1)
            tj = t[nleft]
            ibp = iorder[nleft]
        dt = tj - tj0
        if dtm < dt:
            if dtm <= 0.0:
                dtm = 0.0
            tsum = tsum + dtm
            _lb_daxpy(n, tsum, d, xcp)
            if col > 0:
                _lb_daxpy(col2, dtm, p, c)
            return nseg, 0
        tsum = tsum + dt
        nleft -= 1
        it += 1
        dibp = d[ibp]
        d[ibp] = 0.0
        if dibp > 0.0:
            zibp = u[ibp] - x[ibp]
            xcp[ibp] = u[ibp]
            iwhere[ibp] = 2
        else:
            zibp = l[ibp] - x[ibp]
            xcp[ibp] = l[ibp]
            iwhere[ibp] = 1
        if nleft == -1 and nbreak == n:
            dtm = dt
            if col > 0:
                _lb_daxpy(col2, dtm, p, c)
            return nseg, 0
        nseg += 1
        dibp2 = dibp * dibp
        f1 = f1 + dt * f2 + dibp2 - theta * dibp * zibp
        f2 = f2 - theta * dibp2
        if col > 0:
            _lb_daxpy(col2, dt, p, c)
            pointr = head
            for j in range(col):
                wbp[j] = wy[pointr][ibp]
                wbp[col + j] = theta * ws[pointr][ibp]
                pointr = (pointr + 1) % m
            info = _lb_bmv(m, sy, wt, col, wbp, v)
            if info != 0:
                return nseg, info
            wmc = _lb_ddot(col2, c, v)
            wmp = _lb_ddot(col2, p, v)
            wmw = _lb_ddot(col2, wbp, v)
            dibp = -dibp
            _lb_daxpy(col2, dibp, wbp, p)
            dibp = -dibp
            f1 = f1 + dibp * wmc
            f2 = f2 + dibp * 2.0 * wmp - dibp2 * wmw
        f2 = _lb_fmax(_lb_epsmach * f2_org, f2)
        if nleft >= 0:
            dtm = _lb_div(-f1, f2)
        elif bnded:
            dtm = 0.0
            break
        else:
            dtm = _lb_div(-f1, f2)
            break
    if dtm <= 0.0:
        dtm = 0.0
    tsum = tsum + dtm
    _lb_daxpy(n, tsum, d, xcp)
    if col > 0:
        _lb_daxpy(col2, dtm, p, c)
    return nseg, 0


def _lb_cmprlb(n, m, x, g, ws, wy, sy, wt, z, r, wa_p, wa_c, index, theta, col, head, nfree, cnstnd):
    # (wa_c, the Cauchy step's c (wa[2m:4m] in the C), in; wa_p (wa[0:2m]) out)
    if not cnstnd and col > 0:
        for i in range(n):
            r[i] = -g[i]
    else:
        for i in range(nfree):
            k = index[i]
            r[i] = -theta * (z[k] - x[k]) - g[k]
        info = _lb_bmv(m, sy, wt, col, wa_c, wa_p)
        if info != 0:
            return -8
        pointr = head
        for j in range(col):
            a1 = wa_p[j]
            a2 = theta * wa_p[col + j]
            wyc = wy[pointr]
            wsc = ws[pointr]
            for i in range(nfree):
                k = index[i]
                r[i] = r[i] + wyc[k] * a1 + wsc[k] * a2
            pointr = (pointr + 1) % m
    return 0


def _lb_errclb(n, m, factr, l, u, nbd):
    # (returns task, task_msg, info)
    task = None
    task_msg = None
    info = 0
    if n <= 0:
        task, task_msg = _LB_ERROR, 712
    if m <= 0:
        task, task_msg = _LB_ERROR, 711
    if factr < 0:
        task, task_msg = _LB_ERROR, 702
    for i in range(n):
        if nbd[i] < 0 or nbd[i] > 3:
            task, task_msg, info = _LB_ERROR, 713, -6
        if nbd[i] == 2:
            if l[i] > u[i]:
                task, task_msg, info = _LB_ERROR, 701, -7
    return task, task_msg, info


def _lb_formk(n, nsub, ind, nenter, ileave, indx2, iupdat, updatd, wn, wn1, m, ws, wy, sy, theta, col, head):
    m2 = 2 * m
    if updatd:
        if iupdat > m:
            for jy in range(m - 1):
                js = m + jy
                ln = m - (jy + 1)
                src = (jy + 1) + m2 * (jy + 1)
                dst = jy + m2 * jy
                wn1[dst:dst + ln] = wn1[src:src + ln]
                src = (js + 1) + m2 * (js + 1)
                dst = js + m2 * js
                wn1[dst:dst + ln] = wn1[src:src + ln]
                ln = m - 1
                src = (m + 1) + m2 * (jy + 1)
                dst = m + m2 * jy
                wn1[dst:dst + ln] = wn1[src:src + ln]
        pbegin = 0
        pend = nsub
        dbegin = nsub
        dend = n
        iy = col - 1
        is_ = m + col - 1
        ipntr = head + col - 1
        if ipntr >= m:
            ipntr -= m
        jpntr = head
        wyi = wy[ipntr]
        wsi = ws[ipntr]
        for jy in range(col):
            js = m + jy
            temp1 = 0.0
            temp2 = 0.0
            temp3 = 0.0
            wyj = wy[jpntr]
            wsj = ws[jpntr]
            for k in range(pbegin, pend):
                k1 = ind[k]
                temp1 = temp1 + wyi[k1] * wyj[k1]
            for k in range(dbegin, dend):
                k1 = ind[k]
                temp2 = temp2 + wsi[k1] * wsj[k1]
                temp3 = temp3 + wsi[k1] * wyj[k1]
            wn1[iy + m2 * jy] = temp1
            wn1[is_ + m2 * js] = temp2
            wn1[is_ + m2 * jy] = temp3
            jpntr = (jpntr + 1) % m
        jy = col - 1
        jpntr = head + col - 1
        if jpntr >= m:
            jpntr -= m
        ipntr = head
        wyj = wy[jpntr]
        for i in range(col):
            is_ = m + i
            temp3 = 0.0
            wsi = ws[ipntr]
            for k in range(pbegin, pend):
                k1 = ind[k]
                temp3 = temp3 + wsi[k1] * wyj[k1]
            ipntr = (ipntr + 1) % m
            wn1[is_ + m2 * jy] = temp3
        upcl = col - 1
    else:
        upcl = col
    ipntr = head
    for iy in range(upcl):
        is_ = m + iy
        jpntr = head
        wyi = wy[ipntr]
        wsi = ws[ipntr]
        for jy in range(iy + 1):
            js = m + jy
            temp1 = 0.0
            temp2 = 0.0
            temp3 = 0.0
            temp4 = 0.0
            wyj = wy[jpntr]
            wsj = ws[jpntr]
            for k in range(nenter):
                k1 = indx2[k]
                temp1 = temp1 + wyi[k1] * wyj[k1]
                temp2 = temp2 + wsi[k1] * wsj[k1]
            for k in range(ileave, n):
                k1 = indx2[k]
                temp3 = temp3 + wyi[k1] * wyj[k1]
                temp4 = temp4 + wsi[k1] * wsj[k1]
            wn1[iy + m2 * jy] = wn1[iy + m2 * jy] + temp1 - temp3
            wn1[is_ + m2 * js] = wn1[is_ + m2 * js] - temp2 + temp4
            jpntr = (jpntr + 1) % m
        ipntr = (ipntr + 1) % m
    ipntr = head
    for is_ in range(m, m + upcl):
        jpntr = head
        wsi = ws[ipntr]
        for jy in range(upcl):
            temp1 = 0.0
            temp3 = 0.0
            wyj = wy[jpntr]
            for k in range(nenter):
                k1 = indx2[k]
                temp1 = temp1 + wsi[k1] * wyj[k1]
            for k in range(ileave, n):
                k1 = indx2[k]
                temp3 = temp3 + wsi[k1] * wyj[k1]
            if is_ <= jy + m:
                wn1[is_ + m2 * jy] = wn1[is_ + m2 * jy] + temp1 - temp3
            else:
                wn1[is_ + m2 * jy] = wn1[is_ + m2 * jy] - temp1 + temp3
            jpntr = (jpntr + 1) % m
        ipntr = (ipntr + 1) % m
    for iy in range(col):
        is_ = col + iy
        is1 = m + iy
        for jy in range(iy + 1):
            js = col + jy
            js1 = m + jy
            wn[jy + m2 * iy] = wn1[iy + m2 * jy] / theta
            wn[js + m2 * is_] = wn1[is1 + m2 * js1] * theta
        for jy in range(iy):
            wn[jy + m2 * is_] = -wn1[is1 + m2 * jy]
        for jy in range(iy, col):
            wn[jy + m2 * is_] = wn1[is1 + m2 * jy]
        wn[iy + m2 * iy] = wn[iy + m2 * iy] + sy[iy + m * iy]
    info = _lb_dpotrf(wn, 0, m2, col)
    if info != 0:
        return -1
    col2 = 2 * col
    _lb_dtrtrs(True, col, col, wn, m2, wn, m2 * col, m2)
    for is_ in range(col, col2):
        for js in range(is_, col2):
            ci = m2 * is_
            cj = m2 * js
            s = 0.0
            for k in range(col):
                s = s + wn[ci + k] * wn[cj + k]
            wn[is_ + m2 * js] = wn[is_ + m2 * js] + s
    info = _lb_dpotrf(wn, col + m2 * col, m2, col)
    if info != 0:
        return -2
    return 0


def _lb_formt(m, wt, sy, ss, col, theta):
    for j in range(col):
        wt[m * j] = theta * ss[m * j]
    for i in range(1, col):
        for j in range(i, col):
            k1 = j if i > j else i
            ddum = 0.0
            for k in range(k1):
                ddum = ddum + ((sy[i + m * k] * sy[j + m * k]) / sy[k + m * k])
            wt[i + m * j] = ddum + theta * ss[i + m * j]
    info = _lb_dpotrf(wt, 0, m, col)
    if info != 0:
        return -3
    return 0


def _lb_freev(n, nfree, idx, idx2, iwhere, updatd, cnstnd, it):
    # (returns nfree, nenter, ileave, wrk)
    nenter = 0
    ileave = n
    if it > 0 and cnstnd:
        for i in range(nfree):
            k = idx[i]
            if iwhere[k] > 0:
                ileave -= 1
                idx2[ileave] = k
        for i in range(nfree, n):
            k = idx[i]
            if iwhere[k] <= 0:
                idx2[nenter] = k
                nenter += 1
    wrk = 1 if (ileave < n or nenter > 0 or updatd) else 0
    nfree = 0
    iact = n
    for i in range(n):
        if iwhere[i] <= 0:
            idx[nfree] = i
            nfree += 1
        else:
            iact -= 1
            idx[iact] = i
    return nfree, nenter, ileave, wrk


def _lb_hpsolb(n, t, iorder, iheap):
    if iheap == 0:
        for k in range(2, n + 2):
            ddum = t[k - 1]
            indxin = iorder[k - 1]
            i = k
            while i > 1:
                j = i // 2
                if ddum < t[j - 1]:
                    t[i - 1] = t[j - 1]
                    iorder[i - 1] = iorder[j - 1]
                    i = j
                else:
                    break
            t[i - 1] = ddum
            iorder[i - 1] = indxin
    if n > 0:
        i = 1
        out = t[0]
        indxout = iorder[0]
        ddum = t[n]
        indxin = iorder[n]
        while True:
            j = i + i
            if j <= n:
                if t[j] < t[j - 1]:
                    j += 1
                if t[j - 1] < ddum:
                    t[i - 1] = t[j - 1]
                    iorder[i - 1] = iorder[j - 1]
                    i = j
                else:
                    break
            else:
                break
        t[i - 1] = ddum
        iorder[i - 1] = indxin
        t[n] = out
        iorder[n] = indxout


def _lb_lnsrlb(S, n, l, u, nbd, x, g, d, r, t, z):
    if S.task_msg != _LB_FG_LNSRCH:
        S.dnorm = _lb_dnrm2(n, d)
        S.dtd = S.dnorm * S.dnorm
        stpmx = 1.0e+10
        if S.cnstnd:
            if S.iter == 0:
                stpmx = 1.0
            else:
                for i in range(n):
                    a1 = d[i]
                    if nbd[i] != 0:
                        if a1 < 0.0 and nbd[i] <= 2:
                            a2 = l[i] - x[i]
                            if a2 >= 0.0:
                                stpmx = 0.0
                            elif a1 * stpmx < a2:
                                stpmx = a2 / a1
                        elif a1 > 0.0 and nbd[i] >= 2:
                            a2 = u[i] - x[i]
                            if a2 <= 0.0:
                                stpmx = 0.0
                            elif a1 * stpmx > a2:
                                stpmx = a2 / a1
        S.stpmx = stpmx
        if S.iter == 0 and not S.boxed:
            S.stp = _lb_fmin(_lb_div(1.0, S.dnorm), stpmx)
        else:
            S.stp = 1.0
        t[:] = x
        r[:] = g
        S.fold = S.f
        S.ifun = 0
        S.iback = 0
        S.temp_task = _LB_START
        S.temp_taskmsg = _LB_NO_MSG
    S.gd = _lb_ddot(n, g, d)
    if S.ifun == 0:
        S.gdold = S.gd
        if S.gd >= 0.0:
            S.info = -4
            return
    _lb_dcsrch(S, S.f, S.gd, 1e-3, 0.9, 0.1, 0.0, S.stpmx)
    S.xstep = S.stp * S.dnorm
    if S.temp_task != _LB_CONVERGENCE and S.temp_task != _LB_WARNING:
        S.task = _LB_FG
        S.task_msg = _LB_FG_LNSRCH
        S.ifun += 1
        S.nfgv += 1
        S.iback = S.ifun - 1
        if S.stp == 1.0:
            x[:] = z
        else:
            stp = S.stp
            for i in range(n):
                xi = stp * d[i] + t[i]
                nb = nbd[i]
                if nb == 1 or nb == 2:
                    xi = _lb_fmax(xi, l[i])
                if nb == 2 or nb == 3:
                    xi = _lb_fmin(xi, u[i])
                x[i] = xi
    else:
        S.task = _LB_NEW_X
        S.task_msg = _LB_NO_MSG


def _lb_matupd(S, n, m, ws, wy, sy, ss, d, r, rr, dr):
    iupdat = S.iupdat
    if iupdat <= m:
        S.col = iupdat
        S.itail = (S.head + iupdat - 1) % m
    else:
        S.itail = (S.itail + 1) % m
        S.head = (S.head + 1) % m
    col = S.col
    ws[S.itail][:] = d
    wy[S.itail][:] = r
    S.theta = rr / dr
    if iupdat > m:
        for j in range(1, col):
            ss[m * (j - 1):m * (j - 1) + j] = ss[1 + m * j:1 + m * j + j]
            ln = col - j
            sy[(j - 1) + m * (j - 1):(j - 1) + m * (j - 1) + ln] = sy[j + m * j:j + m * j + ln]
    pointr = S.head
    for j in range(col - 1):
        sy[col - 1 + m * j] = _lb_ddot(n, d, wy[pointr])
        ss[j + m * (col - 1)] = _lb_ddot(n, ws[pointr], d)
        pointr = (pointr + 1) % m
    ss[(col - 1) + m * (col - 1)] = S.dtd if S.stp == 1.0 else S.stp * S.stp * S.dtd
    sy[(col - 1) + m * (col - 1)] = dr


def _lb_projgr(n, l, u, nbd, x, g):
    sbgnrm = 0.0
    for i in range(n):
        gi = g[i]
        if gi != gi:
            return gi
        if nbd[i] != 0:
            if gi < 0.0:
                if nbd[i] >= 2:
                    gi = _lb_fmax(x[i] - u[i], gi)
            else:
                if nbd[i] <= 2:
                    gi = _lb_fmin(x[i] - l[i], gi)
        # (fmax(sbgnrm, |gi|), neither a NaN)
        if abs(gi) > sbgnrm:
            sbgnrm = abs(gi)
    return sbgnrm


def _lb_subsm(n, m, nsub, ind, l, u, nbd, x, d, xp, ws, wy, theta, xx, gg, col, head, iword, wv, wn):
    # (returns iword and info; x is the Cauchy point z, made the subspace minimizer, d the reduced gradient r)
    if nsub <= 0:
        return iword, 0
    pointr = head
    for i in range(col):
        temp1 = 0.0
        temp2 = 0.0
        wyc = wy[pointr]
        wsc = ws[pointr]
        for j in range(nsub):
            k = ind[j]
            temp1 += wyc[k] * d[j]
            temp2 += wsc[k] * d[j]
        wv[i] = temp1
        wv[col + i] = theta * temp2
        pointr = (pointr + 1) % m
    m2 = 2 * m
    col2 = 2 * col
    info = _lb_dtrtrs(True, col2, 1, wn, m2, wv, 0, m2)
    if info != 0:
        return iword, info
    for i in range(col):
        wv[i] = -wv[i]
    info = _lb_dtrtrs(False, col2, 1, wn, m2, wv, 0, m2)
    if info != 0:
        return iword, info
    pointr = head
    for jy in range(col):
        js = col + jy
        wyc = wy[pointr]
        wsc = ws[pointr]
        wvj = wv[jy]
        wvs = wv[js]
        for i in range(nsub):
            k = ind[i]
            d[i] = d[i] + (wyc[k] * wvj / theta) + (wsc[k] * wvs)
        pointr = (pointr + 1) % m
    temp = 1.0 / theta
    for i in range(nsub):
        d[i] = temp * d[i]
    iword = 0
    xp[:] = x
    for i in range(nsub):
        k = ind[i]
        dk = d[i]
        xk = x[k]
        if nbd[k] != 0:
            if nbd[k] == 1:
                x[k] = _lb_fmax(l[k], xk + dk)
                if x[k] == l[k]:
                    iword = 1
            else:
                if nbd[k] == 2:
                    xk = _lb_fmax(l[k], xk + dk)
                    x[k] = _lb_fmin(u[k], xk)
                    if x[k] == l[k] or x[k] == u[k]:
                        iword = 1
                else:
                    if nbd[k] == 3:
                        x[k] = _lb_fmin(u[k], xk + dk)
                        if x[k] == u[k]:
                            iword = 1
        else:
            x[k] = xk + dk
    if iword == 0:
        return iword, 0
    dd_p = 0.0
    for i in range(n):
        dd_p = dd_p + (x[i] - xx[i]) * gg[i]
    if dd_p > 0.0:
        x[:] = xp
    else:
        return iword, 0
    alpha = 1.0
    temp1 = 1.0
    ibd = 0
    for i in range(nsub):
        k = ind[i]
        dk = d[i]
        if nbd[k] != 0:
            if dk < 0.0 and nbd[k] <= 2:
                temp2 = l[k] - x[k]
                if temp2 >= 0.0:
                    temp1 = 0.0
                elif dk * alpha < temp2:
                    temp1 = temp2 / dk
            elif dk > 0.0 and nbd[k] >= 2:
                temp2 = u[k] - x[k]
                if temp2 <= 0.0:
                    temp1 = 0.0
                elif dk * alpha > temp2:
                    temp1 = temp2 / dk
            if temp1 < alpha:
                alpha = temp1
                ibd = i
    if alpha < 1.0:
        dk = d[ibd]
        k = ind[ibd]
        if dk > 0.0:
            x[k] = u[k]
            d[ibd] = 0.0
        elif dk < 0.0:
            x[k] = l[k]
            d[ibd] = 0.0
    for i in range(nsub):
        k = ind[i]
        x[k] = x[k] + alpha * d[i]
    return iword, 0


def _lb_dcsrch(S, f, g, ftol, gtol, xtol, stpmin, stpmax):
    # (lbfgsb.c's dcsrch, MINPACK-2's: its saved state S.ls, the step S.stp, the task S.temp_task and S.temp_taskmsg)
    xtrapl = 1.1
    xtrapu = 4.0
    stp = S.stp
    if S.temp_task == _LB_START:
        if stp < stpmin:
            S.temp_task, S.temp_taskmsg = _LB_ERROR, 706
        if stp > stpmax:
            S.temp_task, S.temp_taskmsg = _LB_ERROR, 707
        if g >= 0.0:
            S.temp_task, S.temp_taskmsg = _LB_ERROR, 710
        if ftol < 0.0:
            S.temp_task, S.temp_taskmsg = _LB_ERROR, 703
        if gtol < 0.0:
            S.temp_task, S.temp_taskmsg = _LB_ERROR, 704
        if xtol < 0.0:
            S.temp_task, S.temp_taskmsg = _LB_ERROR, 705
        if stpmin < 0.0:
            S.temp_task, S.temp_taskmsg = _LB_ERROR, 708
        if stpmax < stpmin:
            S.temp_task, S.temp_taskmsg = _LB_ERROR, 709
        if S.temp_task == _LB_ERROR:
            return
        brackt = 0
        stage = 1
        finit = f
        ginit = g
        gtest = ftol * ginit
        width = stpmax - stpmin
        width1 = width / 0.5
        stx = 0.0
        fx = finit
        gx = ginit
        sty = 0.0
        fy = finit
        gy = ginit
        stmin = 0.0
        stmax = stp + xtrapu * stp
        S.temp_task = _LB_FG
        S.temp_taskmsg = _LB_NO_MSG
        S.ls = [brackt, stage, ginit, gtest, gx, gy, finit, fx, fy, stx, sty, stmin, stmax, width, width1]
        return
    brackt, stage, ginit, gtest, gx, gy, finit, fx, fy, stx, sty, stmin, stmax, width, width1 = S.ls
    ftest = finit + stp * gtest
    if stage == 1 and f <= ftest and g >= 0.0:
        stage = 2
    if brackt and (stp <= stmin or stp >= stmax):
        S.temp_task, S.temp_taskmsg = _LB_WARNING, 601
    if brackt and (stmax - stmin) <= xtol * stmax:
        S.temp_task, S.temp_taskmsg = _LB_WARNING, 604
    if stp == stpmax and f <= ftest and g <= gtest:
        S.temp_task, S.temp_taskmsg = _LB_WARNING, 602
    if stp == stpmin and (f > ftest or g >= gtest):
        S.temp_task, S.temp_taskmsg = _LB_WARNING, 603
    if f <= ftest and abs(g) <= gtol * (-ginit):
        S.temp_task = _LB_CONVERGENCE
    if S.temp_task == _LB_WARNING or S.temp_task == _LB_CONVERGENCE:
        S.ls = [brackt, stage, ginit, gtest, gx, gy, finit, fx, fy, stx, sty, stmin, stmax, width, width1]
        return
    if stage == 1 and f <= fx and f > ftest:
        fm = f - stp * gtest
        fxm = fx - stx * gtest
        fym = fy - sty * gtest
        gm = g - gtest
        gxm = gx - gtest
        gym = gy - gtest
        stx, fxm, gxm, sty, fym, gym, stp, brackt = _lb_dcstep(stx, fxm, gxm, sty, fym, gym, stp, fm, gm, brackt,
                                                               stmin, stmax)
        fx = fxm + stx * gtest
        fy = fym + sty * gtest
        gx = gxm + gtest
        gy = gym + gtest
    else:
        stx, fx, gx, sty, fy, gy, stp, brackt = _lb_dcstep(stx, fx, gx, sty, fy, gy, stp, f, g, brackt, stmin, stmax)
    if brackt:
        if abs(sty - stx) >= 0.66 * width1:
            stp = stx + 0.5 * (sty - stx)
        width1 = width
        width = abs(sty - stx)
    if brackt:
        stmin = _lb_fmin(stx, sty)
        stmax = _lb_fmax(stx, sty)
    else:
        stmin = stp + xtrapl * (stp - stx)
        stmax = stp + xtrapu * (stp - stx)
    stp = _lb_fmax(stp, stpmin)
    stp = _lb_fmin(stp, stpmax)
    if (brackt and (stp <= stmin or stp >= stmax)) or (brackt and stmax - stmin <= xtol * stmax):
        stp = stx
    S.stp = stp
    S.temp_task = _LB_FG
    S.temp_taskmsg = _LB_NO_MSG
    S.ls = [brackt, stage, ginit, gtest, gx, gy, finit, fx, fy, stx, sty, stmin, stmax, width, width1]


def _lb_dcstep(stx, fx, dx, sty, fy, dy, stp, fp, dp, brackt, stpmin, stpmax):
    # (lbfgsb.c's dcstep, which differs from _dcsrch.py's in its tie-breaks and its signs)
    sgnd = dp * _lb_div(dx, abs(dx))
    if fp > fx:
        theta = _lb_div(3.0 * (fx - fp), stp - stx) + dx + dp
        s = _lb_fmax(abs(theta), _lb_fmax(abs(dx), abs(dp)))
        ts = _lb_div(theta, s)
        gamma = s * _lb_sqrt(ts * ts - _lb_div(dx, s) * _lb_div(dp, s))
        if stp < stx:
            gamma = -gamma
        p = (gamma - dx) + theta
        q = ((gamma - dx) + gamma) + dp
        r = _lb_div(p, q)
        stpc = stx + r * (stp - stx)
        stpq = stx + (_lb_div(dx, _lb_div(fx - fp, stp - stx) + dx) / 2.0) * (stp - stx)
        if abs(stpc - stx) < abs(stpq - stx):
            stpf = stpc
        else:
            stpf = stpc + (stpq - stpc) / 2.0
        brackt = 1
    elif sgnd < 0.0:
        theta = _lb_div(3.0 * (fx - fp), stp - stx) + dx + dp
        s = _lb_fmax(abs(theta), _lb_fmax(abs(dx), abs(dp)))
        ts = _lb_div(theta, s)
        gamma = s * _lb_sqrt(ts * ts - _lb_div(dx, s) * _lb_div(dp, s))
        if stp > stx:
            gamma = -gamma
        p = (gamma - dp) + theta
        q = ((gamma - dp) + gamma) + dx
        r = _lb_div(p, q)
        stpc = stp + r * (stx - stp)
        stpq = stp + _lb_div(dp, dp - dx) * (stx - stp)
        if abs(stpc - stp) > abs(stpq - stp):
            stpf = stpc
        else:
            stpf = stpq
        brackt = 1
    elif abs(dp) < abs(dx):
        theta = _lb_div(3.0 * (fx - fp), stp - stx) + dx + dp
        s = _lb_fmax(abs(theta), _lb_fmax(abs(dx), abs(dp)))
        ts = _lb_div(theta, s)
        gamma = s * _lb_sqrt(_lb_fmax(0.0, ts * ts - _lb_div(dx, s) * _lb_div(dp, s)))
        if stp > stx:
            gamma = -gamma
        p = (gamma - dp) + theta
        q = (gamma + (dx - dp)) + gamma
        r = _lb_div(p, q)
        if r < 0.0 and gamma != 0.0:
            stpc = stp + r * (stx - stp)
        elif stp > stx:
            stpc = stpmax
        else:
            stpc = stpmin
        stpq = stp + _lb_div(dp, dp - dx) * (stx - stp)
        if brackt:
            if abs(stpc - stp) < abs(stpq - stp):
                stpf = stpc
            else:
                stpf = stpq
            if stp > stx:
                stpf = _lb_fmin(stp + 0.66 * (sty - stp), stpf)
            else:
                stpf = _lb_fmax(stp + 0.66 * (sty - stp), stpf)
        else:
            if abs(stpc - stp) > abs(stpq - stp):
                stpf = stpc
            else:
                stpf = stpq
            stpf = _lb_fmin(stpmax, stpf)
            stpf = _lb_fmax(stpmin, stpf)
    else:
        if brackt:
            theta = _lb_div(3.0 * (fp - fy), sty - stp) + dy + dp
            s = _lb_fmax(abs(theta), _lb_fmax(abs(dy), abs(dp)))
            ts = _lb_div(theta, s)
            gamma = s * _lb_sqrt(ts * ts - _lb_div(dy, s) * _lb_div(dp, s))
            if stp > sty:
                gamma = -gamma
            p = (gamma - dp) + theta
            q = ((gamma - dp) + gamma) + dy
            r = _lb_div(p, q)
            stpc = stp + r * (sty - stp)
            stpf = stpc
        elif stp > stx:
            stpf = stpmax
        else:
            stpf = stpmin
    if fp > fx:
        sty = stp
        fy = fp
        dy = dp
    else:
        if sgnd < 0.0:
            sty = stx
            fy = fx
            dy = dx
        stx = stp
        fx = fp
        dx = dp
    stp = stpf
    return stx, fx, dx, sty, fy, dy, stp, brackt


class _LbState:
    # (mainlb's saved variables, lsave, isave and dsave in the C, and its arrays)
    pass


def _lb_reset(S):
    # (the C's restart: forget the limited-memory matrix)
    S.info = 0
    S.col = 0
    S.head = 0
    S.theta = 1.0
    S.iupdat = 0
    S.updatd = 0


def _lb_mainlb(S):
    # mainlb as a generator: it yields (S.task FG, S.task_msg FG_START or FG_LNSRCH) where the C returns for f and g at
    # S.x, which the caller puts in S.f and S.g before resuming it, and (S.task NEW_X) after each iteration; it returns
    # with S.task CONVERGENCE, ABNORMAL or ERROR.
    n, m = S.n, S.m
    x, l, u, nbd, g = S.x, S.l, S.u, S.nbd, S.g
    ws, wy, sy, ss, wt, wn, snd = S.ws, S.wy, S.sy, S.ss, S.wt, S.wn, S.snd
    z, r, d, t, xp = S.z, S.r, S.d, S.t, S.xp
    wa_p, wa_c, wa_wbp, wa_v = S.wa_p, S.wa_c, S.wa_wbp, S.wa_v
    index, iwhere, indx2 = S.index, S.iwhere, S.indx2
    pgtol = S.pgtol
    maxls = S.maxls
    S.stpmx = 0.0
    S.col = 0
    S.head = 0
    S.theta = 1.0
    S.iupdat = 0
    S.updatd = 0
    S.iback = 0
    S.itail = 0
    S.iword = 0
    S.nact = 0
    S.ileave = 0
    S.nenter = 0
    S.fold = 0.0
    S.dnorm = 0.0
    S.gd = 0.0
    S.sbgnrm = 0.0
    S.stp = 0.0
    S.gdold = 0.0
    S.dtd = 0.0
    S.iter = 0
    S.nfgv = 0
    S.nseg = 0
    S.nintol = 0
    S.nskip = 0
    S.nfree = n
    S.ifun = 0
    S.tol = S.factr * _lb_epsmach
    S.info = 0
    task, task_msg, info = _lb_errclb(n, m, S.factr, l, u, nbd)
    if task == _LB_ERROR:
        S.task, S.task_msg, S.info = task, task_msg, info
        return
    S.prjctd, S.cnstnd, S.boxed = _lb_active(n, l, u, nbd, x, iwhere)
    S.task = _LB_FG
    S.task_msg = _LB_FG_START
    yield
    # (LINE111)
    S.nfgv = 1
    S.sbgnrm = _lb_projgr(n, l, u, nbd, x, g)
    if S.sbgnrm <= pgtol:
        S.task = _LB_CONVERGENCE
        S.task_msg = _LB_CONV_GRAD
        return
    while True:
        S.iword = -1
        if S.cnstnd or S.col == 0:
            S.nseg, S.info = _lb_cauchy(n, x, l, u, nbd, g, indx2, iwhere, t, d, z, m, wy, ws, sy, wt, S.theta, S.col,
                                        S.head, wa_p, wa_c, wa_wbp, wa_v, S.nseg, S.sbgnrm)
            if S.info != 0:
                _lb_reset(S)
                continue
            S.nintol += S.nseg
            S.nfree, S.nenter, S.ileave, wrk = _lb_freev(n, S.nfree, index, indx2, iwhere, S.updatd, S.cnstnd, S.iter)
            S.nact = n - S.nfree
        else:
            z[:] = x
            wrk = S.updatd
            S.nseg = 0
        if S.nfree != 0 and S.col != 0:
            if wrk:
                S.info = _lb_formk(n, S.nfree, index, S.nenter, S.ileave, indx2, S.iupdat, S.updatd, wn, snd, m, ws,
                                   wy, sy, S.theta, S.col, S.head)
            if S.info != 0:
                _lb_reset(S)
                continue
            S.info = _lb_cmprlb(n, m, x, g, ws, wy, sy, wt, z, r, wa_p, wa_c, index, S.theta, S.col, S.head, S.nfree,
                                S.cnstnd)
            if S.info == 0:
                S.iword, S.info = _lb_subsm(n, m, S.nfree, index, l, u, nbd, z, r, xp, ws, wy, S.theta, x, g, S.col,
                                            S.head, S.iword, wa_p, wn)
            if S.info != 0:
                _lb_reset(S)
                continue
        for i in range(n):
            d[i] = z[i] - x[i]
        restart = False
        while True:
            # (LINE666)
            _lb_lnsrlb(S, n, l, u, nbd, x, g, d, r, t, z)
            if S.info != 0 or S.iback >= maxls:
                x[:] = t
                g[:] = r
                S.f = S.fold
                if S.col == 0:
                    if S.info == 0:
                        S.info = -9
                        S.nfgv -= 1
                        S.ifun -= 1
                        S.iback -= 1
                    S.task = _LB_ABNORMAL
                    S.task_msg = _LB_NO_MSG
                    S.iter += 1
                    return
                if S.info == 0:
                    S.nfgv -= 1
                _lb_reset(S)
                S.task = _LB_RESTART
                S.task_msg = _LB_NO_MSG
                restart = True
                break
            elif S.task == _LB_FG and S.task_msg == _LB_FG_LNSRCH:
                yield
            else:
                S.iter += 1
                S.sbgnrm = _lb_projgr(n, l, u, nbd, x, g)
                yield
                break
        if restart:
            continue
        # (LINE777)
        if S.sbgnrm <= pgtol:
            S.task = _LB_CONVERGENCE
            S.task_msg = _LB_CONV_GRAD
            return
        ddum = _lb_fmax(_lb_fmax(abs(S.fold), abs(S.f)), 1.0)
        if (S.fold - S.f) <= S.tol * ddum:
            S.task = _LB_CONVERGENCE
            S.task_msg = _LB_CONV_F
            if S.iback >= 10:
                S.info = -5
            return
        for i in range(n):
            r[i] = g[i] - r[i]
        rr = _lb_dnrm2(n, r)
        rr = rr * rr
        stp = S.stp
        if stp == 1.0:
            dr = S.gd - S.gdold
            ddum = -S.gdold
        else:
            dr = (S.gd - S.gdold) * stp
            for i in range(n):
                d[i] = stp * d[i]
            ddum = -S.gdold * stp
        if dr <= _lb_epsmach * ddum:
            S.nskip += 1
            S.updatd = 0
            continue
        S.updatd = 1
        S.iupdat += 1
        _lb_matupd(S, n, m, ws, wy, sy, ss, d, r, rr, dr)
        S.info = _lb_formt(m, wt, sy, ss, S.col, S.theta)
        if S.info != 0:
            _lb_reset(S)
            continue


_lb_status_messages = {0: "START", 1: "NEW_X", 2: "RESTART", 3: "FG", 4: "CONVERGENCE", 5: "STOP", 6: "WARNING",
                       7: "ERROR", 8: "ABNORMAL"}
_lb_task_messages = {
    0: "", 301: "", 302: "",
    401: "NORM OF PROJECTED GRADIENT <= PGTOL", 402: "RELATIVE REDUCTION OF F <= FACTR*EPSMCH",
    501: "CPU EXCEEDING THE TIME LIMIT", 502: "TOTAL NO. OF F,G EVALUATIONS EXCEEDS LIMIT",
    503: "PROJECTED GRADIENT IS SUFFICIENTLY SMALL", 504: "TOTAL NO. OF ITERATIONS REACHED LIMIT",
    505: "CALLBACK REQUESTED HALT",
    601: "ROUNDING ERRORS PREVENT PROGRESS", 602: "STP = STPMAX", 603: "STP = STPMIN", 604: "XTOL TEST SATISFIED",
    701: "NO FEASIBLE SOLUTION", 702: "FACTR < 0", 703: "FTOL < 0", 704: "GTOL < 0", 705: "XTOL < 0",
    706: "STP < STPMIN", 707: "STP > STPMAX", 708: "STPMIN < 0", 709: "STPMAX < STPMIN", 710: "INITIAL G >= 0",
    711: "M <= 0", 712: "N <= 0", 713: "INVALID NBD",
}


def fmin_l_bfgs_b(func, x0, fprime=None, args=(), approx_grad=0, bounds=None, m=10, factr=1e7, pgtol=1e-5,
                  epsilon=1e-8, maxfun=15000, maxiter=15000, callback=None, maxls=20):
    if approx_grad:
        fun = func
        jac = None
    elif fprime is None:
        fun = MemoizeJac(func)
        jac = fun.derivative
    else:
        fun = func
        jac = fprime
    callback = _wrap_callback(callback)
    opts = {'maxcor': m, 'ftol': factr * np.finfo(float).eps, 'gtol': pgtol, 'eps': epsilon, 'maxfun': maxfun,
            'maxiter': maxiter, 'callback': callback, 'maxls': maxls}
    res = _minimize_lbfgsb(fun, x0, args=args, jac=jac, bounds=bounds, **opts)
    d = {'grad': res['jac'], 'task': res['message'], 'funcalls': res['nfev'], 'nit': res['nit'],
         'warnflag': res['status']}
    f = res['fun']
    x = res['x']
    return (x, f, d)


def fmin_tnc(func, x0, fprime=None, args=(), approx_grad=0, bounds=None, epsilon=1e-8, scale=None, offset=None,
             messages=15, maxCGit=-1, maxfun=None, eta=-1, stepmx=0, accuracy=0, fmin=0, ftol=-1, xtol=-1, pgtol=-1,
             rescale=-1, disp=None, callback=None):
    """minimize(method="TNC") in its older form: returns x, the number of function evaluations and the return code."""
    from _packs import descent_large_unconstrained as _descent
    return _descent.fmin_tnc(func, x0, fprime, args, approx_grad, bounds, epsilon, scale, offset, messages, maxCGit,
                             maxfun, eta, stepmx, accuracy, fmin, ftol, xtol, pgtol, rescale, disp, callback)


def _minimize_lbfgsb(fun, x0, args=(), jac=None, bounds=None, maxcor=10, ftol=2.2204460492503131e-09, gtol=1e-5,
                     eps=1e-8, maxfun=15000, maxiter=15000, callback=None, maxls=20, finite_diff_rel_step=None,
                     workers=None, _n_whole=None, **unknown_options):
    _check_unknown_options(unknown_options)
    # (the scalars as setulb receives them, C ints and doubles: a NumPy integer maxcor is an int, and a float32 gtol
    # or ftol is compared as a double, not by NEP 50 at float32 with a projected-gradient norm rounded down to it)
    m = _operator_index(maxcor)
    pgtol = float(gtol)
    factr = float(ftol / np.finfo(float).eps)
    x0 = np.asarray(x0).ravel()
    n, = x0.shape
    if m < 0:
        # (SciPy's own work array is then misshapen; m = 0 is its "ERROR: M <= 0", below)
        _unsupported("L-BFGS-B with a negative maxcor")
    # (everything the whole operation keeps at once, admitted before its first array is made, as one amount: the
    # work arrays, wa's 2mn + 5n + 11m^2 + 8m doubles and iwa's 3n, as lists at 32 bytes an element (a float and its
    # list slot), with a third m x n for the steps' temporaries; the result's s, y and rho (8 (3mn + m), with
    # einsum's product); and 1024 bytes for each variable beside them: the lists made from x, g and the bounds each
    # evaluation, ScalarFunction's copies, a finite-difference gradient's own scratch (approx_derivative's 264 n,
    # admitted again on its own) and an elementwise function's temporaries (the function's own arrays beyond that
    # are admitted as it makes them), counted over all of minimize's variables when it removed fixed ones (each
    # evaluation rebuilds the whole x around the free ones); plus 16 KiB of fixed objects.
    # scipy-tests/test_optimize_lbfgsb_memory.py traces the true peak against it)
    _admit(32 * (3 * m * n + 11 * m * m + 8 * m) + 8 * (3 * m * n + m) + 1024 * max(n, _n_whole or 0) + 16384,
           "L-BFGS-B's working memory")
    if bounds is None:
        pass
    elif len(bounds) != n:
        raise ValueError('length of x0 != length of bounds')
    else:
        bounds = np.array(old_bound_to_new(bounds))
        if (bounds[0] > bounds[1]).any():
            raise ValueError("LBFGSB - one of the lower bounds is greater than an upper bound.")
        x0 = np.clip(x0, bounds[0], bounds[1])
    sf = _prepare_scalar_function(fun, x0, jac=jac, args=args, epsilon=eps, bounds=bounds,
                                  finite_diff_rel_step=finite_diff_rel_step, workers=workers)
    func_and_grad = sf.fun_and_grad
    nbd = [0] * n
    low_bnd = [0.0] * n
    upper_bnd = [0.0] * n
    bounds_map = {(-np.inf, np.inf): 0, (1, np.inf): 1, (1, 1): 2, (-np.inf, 1): 3}
    if bounds is not None:
        for i in range(0, n):
            L, U = float(bounds[0, i]), float(bounds[1, i])
            if not np.isinf(L):
                low_bnd[i] = float(L)
                L = 1
            if not np.isinf(U):
                upper_bnd[i] = float(U)
                U = 1
            nbd[i] = bounds_map[L, U]
    if not maxls > 0:
        raise ValueError('maxls must be positive.')
    maxls = _operator_index(maxls)
    x = np.array(x0, dtype=np.float64)
    f = np.array(0.0, dtype=np.float64)
    S = _LbState()
    S.n, S.m = n, m
    S.x = [float(v) for v in x.tolist()]
    S.l, S.u, S.nbd = low_bnd, upper_bnd, nbd
    S.f = 0.0
    S.g = [0.0] * n
    S.factr, S.pgtol, S.maxls = factr, pgtol, maxls
    S.ws = [[0.0] * n for _ in range(m)]
    S.wy = [[0.0] * n for _ in range(m)]
    S.sy = [0.0] * (m * m)
    S.ss = [0.0] * (m * m)
    S.wt = [0.0] * (m * m)
    S.wn = [0.0] * (4 * m * m)
    S.snd = [0.0] * (4 * m * m)
    S.z, S.r, S.d, S.t, S.xp = [0.0] * n, [0.0] * n, [0.0] * n, [0.0] * n, [0.0] * n
    S.wa_p, S.wa_c, S.wa_wbp, S.wa_v = [0.0] * (2 * m), [0.0] * (2 * m), [0.0] * (2 * m), [0.0] * (2 * m)
    S.index, S.iwhere, S.indx2 = [0] * n, [0] * n, [0] * n
    S.ls = [0, 0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]
    S.iupdat = 0
    n_iterations = 0
    for _ in _lb_mainlb(S):
        x[:] = S.x
        if S.task == _LB_FG:
            f, g = func_and_grad(x)
            S.f = float(f)
            gl = np.asarray(g, dtype=np.float64).ravel().tolist()
            if len(gl) != n:
                # (SciPy's setulb reads n values from whatever array it is given)
                raise ValueError("L-BFGS-B: the gradient has %d components, x has %d" % (len(gl), n))
            S.g[:] = gl
        else:
            n_iterations += 1
            intermediate_result = OptimizeResult(x=x, fun=f)
            if _call_callback_maybe_halt(callback, intermediate_result):
                S.task, S.task_msg = _LB_STOP, 505
            if n_iterations >= maxiter:
                S.task, S.task_msg = _LB_STOP, 504
            elif sf.nfev > maxfun:
                S.task, S.task_msg = _LB_STOP, 502
            if S.task == _LB_STOP:
                break
    x[:] = S.x
    g = np.array(S.g, dtype=np.float64)
    if S.task == _LB_CONVERGENCE:
        warnflag = 0
    elif sf.nfev > maxfun or n_iterations >= maxiter:
        warnflag = 1
    else:
        warnflag = 2
    n_bfgs_updates = S.iupdat
    n_corrs = min(n_bfgs_updates, maxcor)
    s = np.array(S.ws[:n_corrs], dtype=np.float64).reshape(n_corrs, n)
    y = np.array(S.wy[:n_corrs], dtype=np.float64).reshape(n_corrs, n)
    hess_inv = LbfgsInvHessProduct(s, y)
    msg = _lb_status_messages[S.task] + ": " + _lb_task_messages[S.task_msg]
    return OptimizeResult(fun=f, jac=g, nfev=sf.nfev, njev=sf.ngev, nit=n_iterations, status=warnflag, message=msg,
                          x=x, success=warnflag == 0, hess_inv=hess_inv)


class LbfgsInvHessProduct(LinearOperator):

    def __init__(self, sk, yk):
        if sk.shape != yk.shape or sk.ndim != 2:
            raise ValueError('sk and yk must have matching shape, (n_corrs, n)')
        n_corrs, n = sk.shape
        super().__init__(dtype=np.float64, shape=(n, n))
        self.sk = sk
        self.yk = yk
        self.n_corrs = n_corrs
        self.rho = 1 / np.einsum('ij,ij->i', sk, yk)

    def _matvec(self, x):
        s, y, n_corrs, rho = (self.sk, self.yk, self.n_corrs, self.rho)
        q = np.array(x, dtype=self.dtype, copy=True)
        if q.ndim == 2 and q.shape[1] == 1:
            q = q.reshape(-1)
        alpha = np.empty(n_corrs)
        for i in range(n_corrs - 1, -1, -1):
            alpha[i] = rho[i] * np.dot(s[i], q)
            q = q - alpha[i] * y[i]
        r = q
        for i in range(n_corrs):
            beta = rho[i] * np.dot(y[i], r)
            r = r + s[i] * (alpha[i] - beta)
        return r

    def _matmat(self, X):
        s, y, n_corrs, rho = (self.sk, self.yk, self.n_corrs, self.rho)
        Q = np.array(X, dtype=self.dtype, copy=True)
        alpha = np.empty((n_corrs, Q.shape[1]))
        for i in range(n_corrs - 1, -1, -1):
            alpha[i] = rho[i] * np.dot(s[i], Q)
            Q -= alpha[i] * y[i][:, np.newaxis]
        R = Q
        for i in range(n_corrs):
            beta = rho[i] * np.dot(y[i], R)
            R += s[i][:, np.newaxis] * (alpha[i] - beta)
        return R

    def todense(self):
        I_arr = np.eye(*self.shape, dtype=self.dtype)
        return self._matmat(I_arr)




MINIMIZE_SCALAR_METHODS = ['brent', 'bounded', 'golden']




class Bounds:
    # (scipy/optimize/_constraints.py's)

    def _input_validation(self):
        if self.lb.size == 0 or self.ub.size == 0:
            raise ValueError("`lb` and `ub` must be non-empty.")
        try:
            res = np.broadcast_arrays(self.lb, self.ub, self.keep_feasible)
            self.lb, self.ub, self.keep_feasible = res
        except ValueError:
            message = "`lb`, `ub`, and `keep_feasible` must be broadcastable."
            raise ValueError(message)

    def __init__(self, lb=-np.inf, ub=np.inf, keep_feasible=False):
        if sps.issparse(lb) or sps.issparse(ub):
            raise ValueError("Lower and upper bounds must be dense arrays.")
        self.lb = np.atleast_1d(lb)
        self.ub = np.atleast_1d(ub)
        if sps.issparse(keep_feasible):
            raise ValueError("`keep_feasible` must be a dense array.")
        self.keep_feasible = np.atleast_1d(keep_feasible).astype(bool)
        self._input_validation()

    def __repr__(self):
        start = f"{type(self).__name__}({self.lb!r}, {self.ub!r}"
        if np.any(self.keep_feasible):
            end = f", keep_feasible={self.keep_feasible!r})"
        else:
            end = ")"
        return start + end

    def residual(self, x):
        return (x - self.lb, self.ub - x)


def _issparse(x):
    # (a sparse array's module is loaded already)
    sparse = sys.modules.get("scipy.sparse")
    return sparse is not None and sparse.issparse(x)


class LinearConstraint:
    """lb <= A @ x <= ub, for minimize and milp: equal limits are an equation, infinite ones none."""
    # (scipy/optimize/_constraints.py's)

    def _input_validation(self):
        if self.A.ndim != 2:
            raise ValueError("`A` must have exactly two dimensions.")
        try:
            shape = self.A.shape[0:1]
            self.lb = np.broadcast_to(self.lb, shape)
            self.ub = np.broadcast_to(self.ub, shape)
            self.keep_feasible = np.broadcast_to(self.keep_feasible, shape)
        except ValueError:
            raise ValueError("`lb`, `ub`, and `keep_feasible` must be broadcastable to shape `A.shape[0:1]`")

    def __init__(self, A, lb=-np.inf, ub=np.inf, keep_feasible=False):
        if not _issparse(A):
            with warnings.catch_warnings():
                warnings.simplefilter("error")
                self.A = np.atleast_2d(A).astype(np.float64)
        else:
            self.A = A
        if _issparse(lb) or _issparse(ub):
            raise ValueError("Constraint limits must be dense arrays.")
        self.lb = np.atleast_1d(lb).astype(np.float64)
        self.ub = np.atleast_1d(ub).astype(np.float64)
        if _issparse(keep_feasible):
            raise ValueError("`keep_feasible` must be a dense array.")
        self.keep_feasible = np.atleast_1d(keep_feasible).astype(bool)
        self._input_validation()

    def residual(self, x):
        """(A @ x - lb, ub - A @ x)"""
        return self.A @ x - self.lb, self.ub - self.A @ x


class NonlinearConstraint:
    """lb <= fun(x) <= ub, for minimize: fun gives the m values, lb and ub are numbers or have m, equal ones make an
    equation, infinite ones no limit; jac(x) gives the m x n derivatives (else they are taken by differences)"""

    def __init__(self, fun, lb, ub, jac='2-point', hess=None, keep_feasible=False, finite_diff_rel_step=None,
                 finite_diff_jac_sparsity=None):
        if hess is None:
            hess = BFGS()
        self.fun = fun
        self.lb = lb
        self.ub = ub
        self.finite_diff_rel_step = finite_diff_rel_step
        self.finite_diff_jac_sparsity = finite_diff_jac_sparsity
        self.jac = jac
        self.hess = hess
        self.keep_feasible = keep_feasible


def _arr_to_scalar(x):
    return x.item() if isinstance(x, np.ndarray) else x


def new_bounds_to_old(lb, ub, n):
    lb = np.broadcast_to(lb, n)
    ub = np.broadcast_to(ub, n)
    lb = [float(x) if x > -np.inf else None for x in lb]
    ub = [float(x) if x < np.inf else None for x in ub]
    return list(zip(lb, ub))


def old_bound_to_new(bounds):
    lb, ub = zip(*bounds)
    lb = np.array([float(_arr_to_scalar(x)) if x is not None else -np.inf for x in lb])
    ub = np.array([float(_arr_to_scalar(x)) if x is not None else np.inf for x in ub])
    return (lb, ub)


def _validate_bounds(bounds, x0, meth):
    msg = "An upper bound is less than the corresponding lower bound."
    if np.any(bounds.ub < bounds.lb):
        raise ValueError(msg)
    msg = "The number of bounds is not compatible with the length of `x0`."
    try:
        bounds.lb = np.broadcast_to(bounds.lb, x0.shape)
        bounds.ub = np.broadcast_to(bounds.ub, x0.shape)
    except Exception as e:
        raise ValueError(msg) from e
    return bounds


def standardize_bounds(bounds, x0, meth):
    if meth in {'trust-constr', 'powell', 'nelder-mead', 'cobyla', 'cobyqa', 'new'}:
        if not isinstance(bounds, Bounds):
            lb, ub = old_bound_to_new(bounds)
            bounds = Bounds(lb, ub)
    elif meth in ('l-bfgs-b', 'tnc', 'slsqp', 'old'):
        if isinstance(bounds, Bounds):
            bounds = new_bounds_to_old(bounds.lb, bounds.ub, x0.shape[0])
    return bounds


def old_constraint_to_new(ic, con):
    try:
        ctype = con['type'].lower()
    except KeyError as e:
        raise KeyError(f'Constraint {ic} has no type defined.') from e
    except TypeError as e:
        raise TypeError('Constraints must be a sequence of dictionaries.') from e
    except AttributeError as e:
        raise TypeError("Constraint's type must be a string.") from e
    if ctype not in ['eq', 'ineq']:
        raise ValueError(f"Unknown constraint type '{con['type']}'.")
    if 'fun' not in con:
        raise ValueError(f'Constraint {ic} has no function defined.')
    fun, jac = con['fun'], con.get('jac', '2-point')
    if 'args' in con:
        args = con['args']

        def fun(x):
            return con['fun'](x, *args)
        if 'jac' in con:
            def jac(x):
                return con['jac'](x, *args)
    return NonlinearConstraint(fun, 0, 0 if ctype == 'eq' else np.inf, jac)


def standardize_constraints(constraints, x0, meth):
    if constraints is None:
        constraints = []
    elif isinstance(constraints, (dict, LinearConstraint, NonlinearConstraint)):
        constraints = [constraints]
    else:
        constraints = list(constraints)
    if meth in ('trust-constr', 'cobyqa'):
        return [c if isinstance(c, (LinearConstraint, NonlinearConstraint)) else old_constraint_to_new(i, c)
                for i, c in enumerate(constraints)]
    # (dicts for the others; a constraint without any limit is left out.  COBYLA is given dicts here, SciPy's the classes)
    extra = []
    for i, con in enumerate(constraints):
        if isinstance(con, (NonlinearConstraint, LinearConstraint)):
            from _packs import nonlinear_sqp_filter
            old = nonlinear_sqp_filter.new_constraint_to_old(con, x0)
            constraints[i] = old[0] if old else None
            extra += old[1:]
    return [con for con in constraints if con is not None] + extra


def _remove_from_bounds(bounds, i_fixed):
    lb = bounds.lb[~i_fixed]
    ub = bounds.ub[~i_fixed]
    return Bounds(lb, ub)


class _Patch_Callback_Equal_Variables:

    def __init__(self, callback, i_fixed, x_fixed):
        self.callback = callback
        self.i_fixed = i_fixed
        self.x_fixed = x_fixed

    def __call__(self, intermediate_result):
        x_in = intermediate_result.x
        x_out = np.zeros_like(self.i_fixed, dtype=x_in.dtype)
        x_out[self.i_fixed] = self.x_fixed
        x_out[~self.i_fixed] = x_in
        intermediate_result.x = x_out
        return self.callback(intermediate_result)


class _Remove_From_Func:

    def __init__(self, fun_in, i_fixed, x_fixed, min_dim=None, remove=0):
        self.fun_in = fun_in
        self.i_fixed = i_fixed
        self.x_fixed = x_fixed
        self.min_dim = min_dim
        self.remove = remove

    def __call__(self, x_in, *args, **kwargs):
        x_out = np.zeros_like(self.i_fixed, dtype=x_in.dtype)
        x_out[self.i_fixed] = self.x_fixed
        x_out[~self.i_fixed] = x_in
        y_out = self.fun_in(x_out, *args, **kwargs)
        y_out = np.array(y_out)
        if self.min_dim == 1:
            y_out = np.atleast_1d(y_out)
        elif self.min_dim == 2:
            y_out = np.atleast_2d(y_out)
        if self.remove == 1:
            y_out = y_out[..., ~self.i_fixed]
        elif self.remove == 2:
            y_out = y_out[~self.i_fixed, ~self.i_fixed]
        return y_out


def _add_to_array(x_in, i_fixed, x_fixed):
    i_free = ~i_fixed
    if x_in.ndim == 2:
        i_free = i_free[:, None] @ i_free[None, :]
    x_out = np.zeros_like(i_free, dtype=x_in.dtype)
    x_out[~i_free] = x_fixed
    x_out[i_free] = x_in.ravel()
    return x_out


def _optimize_result_for_equal_bounds(fun, bounds, method, args=(), constraints=()):
    success = True
    message = 'All independent variables were fixed by bounds.'
    x0 = bounds.lb
    if constraints:
        from _packs import nonlinear_sqp_filter
        worst = nonlinear_sqp_filter.at_fixed(constraints, x0)
        message = "All independent variables were fixed by bounds at values that satisfy the constraints."
        if worst:
            success = False
            message = ("All independent variables were fixed by bounds, but the independent variables do not satisfy the "
                       f"constraints exactly. (Maximum violation: {worst}).")
    return OptimizeResult(x=x0, fun=fun(x0, *args), success=success, message=message, nfev=1, njev=0, nhev=0)




_PORTED = ('nelder-mead', 'cg', 'bfgs', 'l-bfgs-b', 'newton-cg', 'trust-ncg', 'trust-exact', 'dogleg', 'trust-krylov',
           'tnc', 'powell', 'cobyla', 'cobyqa', 'slsqp', 'trust-constr')


def _any_constraints(constraints):
    # (np.any(constraints) as NumPy reads it: None, a dict or a sequence of dicts held as an object array, truthy
    # when some element is; Sagebrush's np.any doesn't reduce object arrays)
    if constraints is None:
        return False
    if isinstance(constraints, dict):
        return bool(constraints)
    if isinstance(constraints, (NonlinearConstraint, LinearConstraint)):
        return True
    if isinstance(constraints, (list, tuple)):
        return any(bool(c) for c in constraints)
    return bool(np.any(constraints))


def minimize(fun, x0, args=(), method=None, jac=None, hess=None, hessp=None, bounds=None, constraints=(), tol=None,
             callback=None, options=None):
    x0 = np.atleast_1d(np.asarray(x0))
    if x0.ndim != 1:
        raise ValueError("'x0' must only have one dimension.")
    if x0.dtype.kind in 'bBhHiIlLqQnNpP':  # (np.typecodes['AllInteger'], as SciPy asks)
        x0 = np.asarray(x0, dtype=float)
    if not isinstance(args, tuple):
        args = (args,)
    if method is None:
        if constraints:
            method = 'SLSQP'
        elif bounds is not None:
            method = 'L-BFGS-B'
        else:
            method = 'BFGS'
    if callable(method):
        meth = '_custom'
    else:
        meth = method.lower()
    if options is None:
        options = {}
    if meth not in _PORTED and meth != '_custom':
        _unsupported("minimize's method %r" % method)
    if meth in ('nelder-mead', 'powell', 'cobyla', 'cobyqa') and bool(jac):
        warn(f'Method {method} does not use gradient information (jac).', RuntimeWarning, stacklevel=2)
    if meth not in ('newton-cg', 'dogleg', 'trust-ncg', 'trust-constr', 'trust-krylov', 'trust-exact', '_custom') and hess is not None:
        warn(f'Method {method} does not use Hessian information (hess).', RuntimeWarning, stacklevel=2)
    if meth not in ('newton-cg', 'trust-ncg', 'trust-constr', 'trust-krylov', '_custom') and hessp is not None:
        warn(f'Method {method} does not use Hessian-vector product information (hessp).', RuntimeWarning, stacklevel=2)
    if meth not in ('cobyla', 'cobyqa', 'slsqp', 'trust-constr', '_custom') and _any_constraints(constraints):
        warn(f'Method {method} cannot handle constraints.', RuntimeWarning, stacklevel=2)
    if meth not in ('nelder-mead', 'powell', 'l-bfgs-b', 'cobyla', 'cobyqa', 'slsqp', 'tnc', 'trust-constr', '_custom') and bounds is not None:
        warn(f'Method {method} cannot handle bounds.', RuntimeWarning, stacklevel=2)
    if meth in ('l-bfgs-b', 'tnc', 'cobyla', 'cobyqa', 'slsqp') and options.get('return_all', False):
        warn(f'Method {method} does not support the return_all option.', RuntimeWarning, stacklevel=2)
    if callable(jac):
        pass
    elif jac is True:
        fun = MemoizeJac(fun)
        jac = fun.derivative
    elif jac in FD_METHODS and meth in ['trust-constr', 'bfgs', 'cg', 'l-bfgs-b', 'tnc', 'slsqp']:
        pass
    elif meth in ['trust-constr']:
        jac = '2-point'
    elif jac is None or bool(jac) is False:
        jac = None
    else:
        jac = None
    if tol is not None:
        options = dict(options)
        if meth == 'nelder-mead':
            options.setdefault('xatol', tol)
            options.setdefault('fatol', tol)
        if meth in ('l-bfgs-b', 'tnc', 'powell', 'slsqp'):
            options.setdefault('ftol', tol)
        if meth in ('newton-cg', 'tnc', 'powell'):
            options.setdefault('xtol', tol)
        if meth == 'cobyqa':
            options.setdefault('final_tr_radius', tol)
        if meth in ('bfgs', 'cg', 'l-bfgs-b', 'tnc', 'dogleg', 'trust-ncg', 'trust-exact', 'trust-krylov'):
            options.setdefault('gtol', tol)
        if meth == 'trust-constr':
            options.setdefault('xtol', tol)
            options.setdefault('gtol', tol)
            options.setdefault('barrier_tol', tol)
        if meth in ('cobyla', '_custom'):
            options.setdefault('tol', tol)
    if meth == '_custom':
        return method(fun, x0, args=args, jac=jac, hess=hess, hessp=hessp, bounds=bounds, constraints=constraints,
                      callback=callback, **options)
    constraints = standardize_constraints(constraints, x0, meth)
    remove_vars = False
    n_whole = None
    # (BFGS and CG warn above and ignore them, as before, unread)
    if bounds is not None and meth in ('l-bfgs-b', 'nelder-mead', 'tnc', 'powell', 'cobyla', 'cobyqa', 'slsqp', 'trust-constr'):
        bounds = standardize_bounds(bounds, x0, 'new')
        bounds = _validate_bounds(bounds, x0, meth)
        if meth in {"tnc", "slsqp", "l-bfgs-b"}:
            # (L-BFGS-B's finite differences can't step off a variable its bounds fix: such variables are removed)
            i_fixed = bounds.lb == bounds.ub
            if np.all(i_fixed):
                return _optimize_result_for_equal_bounds(fun, bounds, meth, args=args, constraints=constraints)
            fd_needed = not callable(jac)
            for con in constraints:
                if not callable(con.get('jac', None)):
                    fd_needed = True
            remove_vars = i_fixed.any() and (fd_needed or meth == "tnc")
            if remove_vars:
                n_whole = x0.size
                x_fixed = bounds.lb[i_fixed]
                x0 = x0[~i_fixed]
                bounds = _remove_from_bounds(bounds, i_fixed)
                fun = _Remove_From_Func(fun, i_fixed, x_fixed)
                if callable(callback):
                    sig = wrapped_inspect_signature(callback)
                    if set(sig.parameters) == {'intermediate_result'}:
                        callback = _Patch_Callback_Equal_Variables(callback, i_fixed, x_fixed)
                    else:
                        callback = _Remove_From_Func(callback, i_fixed, x_fixed)
                if callable(jac):
                    jac = _Remove_From_Func(jac, i_fixed, x_fixed, remove=1)
                constraints = [con.copy() for con in constraints]
                for con in constraints:
                    con['fun'] = _Remove_From_Func(con['fun'], i_fixed, x_fixed, min_dim=1, remove=0)
                    if callable(con.get('jac', None)):
                        con['jac'] = _Remove_From_Func(con['jac'], i_fixed, x_fixed, min_dim=2, remove=1)
        bounds = standardize_bounds(bounds, x0, meth)
    callback = _wrap_callback(callback, meth)
    if meth == 'nelder-mead':
        res = _minimize_neldermead(fun, x0, args, callback, bounds=bounds, **options)
    elif meth in ('powell', 'cobyla', 'cobyqa'):
        from _packs import descent_derivative_free as _dfo  # (fetched here: its kernels are a module of their own)
        if meth == 'powell':
            res = _dfo.minimize_powell(fun, x0, args, callback, bounds, **options)
        elif meth == 'cobyla':
            res = _dfo.minimize_cobyla(fun, x0, args, constraints, callback=callback, bounds=bounds, **options)
        else:
            res = _dfo.minimize_cobyqa(fun, x0, args, bounds, constraints, callback, **options)
    elif meth == 'cg':
        res = _minimize_cg(fun, x0, args, jac, callback, **options)
    elif meth == 'bfgs':
        res = _minimize_bfgs(fun, x0, args, jac, callback, **options)
    elif meth == 'newton-cg':
        res = _minimize_newtoncg(fun, x0, args, jac, hess, hessp, callback, **options)
    elif meth == 'trust-ncg':
        res = _minimize_trust_ncg(fun, x0, args, jac, hess, hessp, callback=callback, **options)
    elif meth == 'trust-exact':
        res = _minimize_trustregion_exact(fun, x0, args, jac, hess, callback=callback, **options)
    elif meth in ('dogleg', 'trust-krylov', 'tnc'):
        from _packs import descent_large_unconstrained as _descent
        if meth == 'dogleg':
            res = _descent.dogleg(fun, x0, args, jac, hess, callback=callback, **options)
        elif meth == 'trust-krylov':
            res = _descent.krylov(fun, x0, args, jac, hess, hessp, callback=callback, **options)
        else:
            res = _descent.tnc(fun, x0, args, jac, bounds, callback=callback, **options)
    elif meth == 'slsqp':
        from _packs import nonlinear_sqp_filter
        res = nonlinear_sqp_filter.slsqp(fun, x0, args, jac, bounds, constraints, callback=callback, **options)
    elif meth == 'trust-constr':
        from _packs import interior_interior_filter as _side
        res = _side._minimize_trustregion_constr(fun, x0, args, jac, hess, hessp, bounds, constraints, callback=callback,
                                                 **options)
    else:
        res = _minimize_lbfgsb(fun, x0, args, jac, bounds, callback=callback, _n_whole=n_whole, **options)
    if remove_vars:
        res.x = _add_to_array(res.x, i_fixed, x_fixed)
        res.jac = _add_to_array(res.jac, i_fixed, np.nan)
        if "hess_inv" in res:
            res.hess_inv = None
    if getattr(callback, 'stop_iteration', False):
        res.success = False
        res.status = 99
        res.message = '`callback` raised `StopIteration`.'
    return res


def fmin_slsqp(func, x0, eqcons=(), f_eqcons=None, ieqcons=(), f_ieqcons=None, bounds=(), fprime=None, fprime_eqcons=None,
               fprime_ieqcons=None, args=(), iter=100, acc=1.0E-6, iprint=1, disp=None, full_output=0, epsilon=_epsilon,
               callback=None):
    """x where func(x, *args) is least subject to eqcons[j](x, *args) == 0, ieqcons[j](x, *args) >= 0 and the bounds: the older
    form of minimize(method='SLSQP').  f_eqcons and f_ieqcons give all values at once, with fprime_eqcons and
    fprime_ieqcons their derivatives.  With full_output: x, func(x), the iterations, the exit mode and its message."""
    from _packs import nonlinear_sqp_filter
    if disp is not None:
        iprint = disp
    cons = [{'type': 'eq', 'fun': c, 'args': args} for c in eqcons] + [{'type': 'ineq', 'fun': c, 'args': args} for c in ieqcons]
    if f_eqcons:
        cons.append({'type': 'eq', 'fun': f_eqcons, 'jac': fprime_eqcons, 'args': args})
    if f_ieqcons:
        cons.append({'type': 'ineq', 'fun': f_ieqcons, 'jac': fprime_ieqcons, 'args': args})
    res = nonlinear_sqp_filter.slsqp(func, x0, args, jac=fprime, bounds=bounds, constraints=cons, maxiter=iter, ftol=acc,
                                     iprint=iprint, disp=iprint != 0, eps=epsilon, callback=_wrap_callback(callback, 'slsqp'))
    return (res.x, res.fun, res.nit, res.status, res.message) if full_output else res.x


def minimize_scalar(fun, bracket=None, bounds=None, args=(), method=None, tol=None, options=None):
    if not isinstance(args, tuple):
        args = (args,)
    if callable(method):
        meth = '_custom'
    elif method is None:
        meth = 'brent' if bounds is None else 'bounded'
    else:
        meth = method.lower()
    if options is None:
        options = {}
    if bounds is not None and meth in {'brent', 'golden'}:
        message = f"Use of `bounds` is incompatible with 'method={method}'."
        raise ValueError(message)
    if tol is not None:
        options = dict(options)
        if meth == 'bounded' and 'xatol' not in options:
            warn("Method 'bounded' does not support relative tolerance in x; defaulting to absolute tolerance.", RuntimeWarning, stacklevel=2)
            options['xatol'] = tol
        elif meth == '_custom':
            options.setdefault('tol', tol)
        else:
            options.setdefault('xtol', tol)
    disp = options.get('disp')
    if isinstance(disp, bool):
        options['disp'] = 2 * int(disp)
    if meth == '_custom':
        res = method(fun, args=args, bracket=bracket, bounds=bounds, **options)
    elif meth == 'brent':
        res = _recover_from_bracket_error(_minimize_scalar_brent, fun, bracket, args, **options)
    elif meth == 'bounded':
        if bounds is None:
            raise ValueError('The `bounds` parameter is mandatory for method `bounded`.')
        res = _minimize_scalar_bounded(fun, bounds, args, **options)
    elif meth == 'golden':
        res = _recover_from_bracket_error(_minimize_scalar_golden, fun, bracket, args, **options)
    else:
        raise ValueError(f'Unknown solver {method}')
    res.fun = np.asarray(res.fun)[()]
    res.x = np.reshape(res.x, res.fun.shape)[()]
    return res

line_search = line_search_wolfe2


# ---------------------------------------------------------------- scalar root finders: brentq, brenth, bisect, ridder
#
# Written for Sagebrush from the literature, and matched to SciPy 1.18.1 (its results, iteration and call counts,
# messages): brentq is Brent's zero procedure (R. P. Brent, "Algorithms for Minimization
# without Derivatives", 1973, ch. 4), brenth the same procedure with the inverse quadratic step replaced by the
# zero of the rational interpolant (x - r)/(p x + q) through the three points (Bus and Dekker, 1975), bisect plain
# bisection, and ridder Ridders' exponential step (C. J. F. Ridders, IEEE Trans. Circuits Syst. 26, 1979) from the
# bracket's midpoint, kept half a tolerance inside the bracket.  Brent's and Ridders' steps are computed with the
# arithmetic of scipy/optimize/Zeros, so that every iterate is SciPy's to the last bit.

_ECONVERGED, _ESIGNERR, _ECONVERR, _EVALUEERR, _EINPROGRESS = 0, -1, -2, -3, 1
_ROOT_FLAGS = {_ECONVERGED: "converged", _ESIGNERR: "sign error", _ECONVERR: "convergence error",
               _EVALUEERR: "value error", _EINPROGRESS: "No error"}
_ROOT_RTOL = 4 * np.finfo(float).eps


class RootResults(OptimizeResult):
    """A scalar root finder's result: root, iterations, function_calls,
    converged, flag (a message) and method."""

    def __init__(self, root, iterations, function_calls, flag, method):
        self.root = root
        self.iterations = iterations
        self.function_calls = function_calls
        self.converged = flag == _ECONVERGED
        self.flag = _ROOT_FLAGS.get(flag, flag)
        self.method = method


def _root_complex_real(v):
    # (a NumPy complex scalar read as a double: its real part, with NumPy's ComplexWarning, as SciPy reads it)
    warnings.warn("Casting complex values to real discards the imaginary part", np.exceptions.ComplexWarning, stacklevel=4)
    return float(v.real)


def _root_too_small(v, least, inclusive):
    # v <= least, xtol's test, or v < least, rtol's: SciPy compares them with a Python int and a NumPy float
    if isinstance(v, np.complexfloating) and (inclusive or isinstance(v, np.complex128)):
        # (two scalars of one precision: by the real parts, then the imaginary, a NaN being no more than unordered)
        re, im = float(v.real), float(v.imag)
        return re < least or re == least and (im <= 0 if inclusive else im < 0)
    if type(v) is int and not inclusive:
        v = float(v)
    elif not inclusive and not isinstance(v, (int, float, np.generic, np.ndarray)):
        from array import array
        from collections import deque
        if isinstance(v, bytearray):
            # (it compares itself with the bytes of the NumPy float)
            return bytes(memoryview(v)) < least.tobytes()
        if isinstance(v, (complex, list, tuple, range, memoryview, array, deque)):
            return least > np.asarray(v)
    return v <= least if inclusive else v < least


def _root_double(v):
    # (v as CPython's C layer reads a double: a float's own value, else what the type's __float__ or __index__ gives.
    # float() would parse text and buffers, which have neither, though a subclass may; TypeError for the rest)
    t = type(v)
    if t is float or t is int or t is np.float64:
        return float(v)
    if isinstance(v, float) and not isinstance(v, np.generic):
        return float.__pos__(v)
    from array import array
    if (isinstance(v, (str, bytes, bytearray, memoryview, complex, array)) and (isinstance(v, np.generic) or not any(
            getattr(t, name, None) is not None for name in ("__float__", "__index__")))
            or isinstance(v, np.ndarray) and (v.ndim or v.dtype.kind == "c")):
        raise TypeError("must be real number, not %s" % t.__name__)
    if isinstance(v, np.ndarray) and v.dtype.kind in "SU":
        v = v.item()  # (a 0-d array of text does convert, by its text)
    try:
        return float(v)
    except TypeError:
        if getattr(t, "__float__", None) is None and getattr(t, "__index__", None) is None:
            raise TypeError("must be real number, not %s" % t.__name__) from None
        raise


def _root_real(v):
    # (an endpoint, xtol or rtol: whatever goes wrong is SciPy's RuntimeError)
    try:
        return _root_complex_real(v) if isinstance(v, np.complexfloating) else _root_double(v)
    except Exception:  # (whatever __float__ raises, or a ComplexWarning made an error)
        raise RuntimeError("Unable to parse arguments") from None


def _root_flag(v):
    # (maxiter, full_output and disp as SciPy's C layer reads a 32-bit int: a Python int or bool, or an object with
    # __index__; not None, a float or NumPy's bool)
    if isinstance(v, np.bool_):
        raise RuntimeError("Unable to parse arguments")
    try:
        v = _operator_index(v)
    except Exception:  # (whatever __index__ raises)
        raise RuntimeError("Unable to parse arguments") from None
    if not -2147483648 <= v <= 2147483647:
        raise RuntimeError("Unable to parse arguments")
    return v


def _sgn(v):
    # (the sign of a function value, -1, 0 or 1: signs are compared, never products, which underflow to 0 for values
    # like 1e-200)
    return (v > 0) - (v < 0)


def _ieee_div(p, q):
    # (p / q as C divides doubles: by zero, an infinity of the quotient's sign, or NaN for 0/0)
    if q == 0:
        if p == 0 or p != p:
            return float("nan")
        return copysign(float("inf"), p) * copysign(1.0, q)
    return p / q


def _root_value(v):
    # (f's value as a double: an array of more than one element is NumPy's TypeError, other non-numbers SciPy's)
    if type(v) is float:
        return v
    if isinstance(v, np.ndarray) and v.ndim:
        raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
    if isinstance(v, np.complexfloating):
        return _root_complex_real(v)
    return _root_double(v)


def _root_setup(f, a, b, args, xtol, rtol, maxiter, full_output, disp):
    maxiter = _operator_index(maxiter)
    if _root_too_small(xtol, 0, True):
        raise ValueError(f"xtol too small ({xtol:g} <= 0)")
    if _root_too_small(rtol, _ROOT_RTOL, False):
        raise ValueError(f"rtol too small ({rtol:g} < {_ROOT_RTOL:g})")
    if not isinstance(args, tuple):
        args = (args,)
    a, b = _root_real(a), _root_real(b)
    xtol, rtol = _root_real(xtol), _root_real(rtol)
    _root_flag(maxiter)
    full, disp = _root_flag(full_output), _root_flag(disp)
    if maxiter < 0:
        raise ValueError("maxiter must be >= 0")
    counter = [0]

    def g(x):
        counter[0] += 1
        v = f(x, *args)
        if np.isnan(v):
            raise ValueError("The function value at x=%s is NaN; solver cannot continue." % x)
        return _root_value(v)
    return g, a, b, xtol, rtol, maxiter, counter, full, disp


def _root_finish(x, iterations, counter, flag, method, full_output, full, disp):
    if disp and flag != _ECONVERGED:
        raise RuntimeError("Failed to converge after %d iterations." % iterations)
    # (full, full_output's int, says what SciPy's C layer returns; full_output's truth what is made of it)
    r = (x, counter[0], iterations, flag) if full else x
    if full_output:
        x, calls, iterations, flag = r
        return x, RootResults(root=x, iterations=iterations, function_calls=calls, flag=flag, method=method)
    return r


def _brent_zero(f, a, b, xtol, rtol, maxiter, hyperbolic):
    # Brent's zero, with SciPy's arithmetic (scipy/optimize/Zeros/brentq.c and brenth.c), so that the iterates are
    # its to the last bit: cur the best estimate, blk the point across the root from it, pre the previous cur; each
    # step tries the secant or, through three points, an extrapolation (inverse quadratic or hyperbolic) and falls
    # back to bisection when the step is not small enough. The tolerance is (xtol + rtol*|cur|)/2 on half the
    # bracket, so the bracket ends within xtol + rtol*|cur|.  Returns (root, iterations, flag).
    pre, cur = a, b
    fpre, fcur = f(pre), f(cur)
    if fpre == 0:
        return pre, 0, _ECONVERGED
    if fcur == 0:
        return cur, 0, _ECONVERGED
    if (fpre > 0) == (fcur > 0):
        raise ValueError("f(a) and f(b) must have different signs")
    blk = fblk = spre = scur = 0.0
    it = 0
    while it < maxiter:
        it += 1
        if fpre != 0 and fcur != 0 and (fpre > 0) != (fcur > 0):
            blk, fblk = pre, fpre
            spre = scur = cur - pre
        if abs(fblk) < abs(fcur):
            pre, cur, blk = cur, blk, cur
            fpre, fcur, fblk = fcur, fblk, fcur
        delta = (xtol + rtol * abs(cur)) / 2
        half = (blk - cur) / 2
        if fcur == 0 or abs(half) < delta:
            return cur, it, _ECONVERGED
        step = None
        if abs(spre) > delta and abs(fcur) < abs(fpre):
            if pre == blk:
                step = _ieee_div(-fcur * (cur - pre), fcur - fpre)
            else:
                dpre = _ieee_div(fpre - fcur, pre - cur)
                dblk = _ieee_div(fblk - fcur, blk - cur)
                if hyperbolic:
                    step = _ieee_div(-fcur * (fblk - fpre), fblk * dpre - fpre * dblk)
                else:
                    step = _ieee_div(-fcur * (fblk * dblk - fpre * dpre), dblk * dpre * (fblk - fpre))
            # (a NaN step is no step)
            if not (2 * abs(step) < abs(spre) and 2 * abs(step) < 3 * abs(half) - delta):
                step = None
        if step is None:
            spre = scur = half
        else:
            spre, scur = scur, step
        pre, fpre = cur, fcur
        cur += scur if abs(scur) > delta else delta if half > 0 else -delta
        fcur = f(cur)
    return cur, it, _ECONVERR


def _bisect(f, a, b, xtol, rtol, maxiter):
    fa, fb = f(a), f(b)
    if _sgn(fa) * _sgn(fb) > 0:
        raise ValueError("f(a) and f(b) must have different signs")
    if fa == 0:
        return a, 0, _ECONVERGED
    if fb == 0:
        return b, 0, _ECONVERGED
    dm = b - a
    it = 0
    while it < maxiter:
        it += 1
        dm *= 0.5
        xm = a + dm
        fm = f(xm)
        if _sgn(fm) * _sgn(fa) >= 0:
            a = xm
        if fm == 0 or abs(dm) < xtol + rtol * abs(xm):
            return xm, it, _ECONVERGED
    return a, it, _ECONVERR


def _ridder(f, a, b, xtol, rtol, maxiter):
    # Ridders: through the ends and the midpoint, f times an exponential is a straight line; its zero is the next
    # point, kept half a tolerance inside the bracket; the bracket is then the smallest that still changes sign
    fa, fb = f(a), f(b)
    if _sgn(fa) * _sgn(fb) > 0:
        raise ValueError("f(a) and f(b) must have different signs")
    if fa == 0:
        return a, 0, _ECONVERGED
    if fb == 0:
        return b, 0, _ECONVERGED
    x = a
    tol = xtol + rtol * min(abs(a), abs(b))
    it = 0
    while it < maxiter:
        it += 1
        dm = 0.5 * (b - a)
        xm = a + dm
        fm = f(xm)
        if fm == 0:
            return xm, it, _ECONVERGED
        r = fm / fa
        # (a zero square root, when fm/fa and fb/fa underflow or fa is infinite, divides as C does: a NaN or
        # infinite step, kept inside the bracket below)
        dn = _ieee_div(dm * r, sqrt(r * r - fb / fa))
        lim = abs(dm) - 0.5 * tol
        step = abs(dn) if abs(dn) < lim else lim
        # (a NaN step, from an infinite value, goes the whole way toward a, as SciPy's does)
        x = xm + step if dn > 0 else xm - step
        fx = f(x)
        if _sgn(fx) * _sgn(fm) < 0:
            a, fa, b, fb = x, fx, xm, fm
        elif _sgn(fx) * _sgn(fa) < 0:
            b, fb = x, fx
        else:
            a, fa = x, fx
        # (SciPy leaves out the abs, so that a negative root's tolerance is too small, or below 0 and never met)
        tol = xtol + rtol * abs(x)
        if fx == 0 or abs(b - a) < tol:
            return x, it, _ECONVERGED
    return x, it, _ECONVERR


def brentq(f, a, b, args=(), xtol=2e-12, rtol=_ROOT_RTOL, maxiter=100, full_output=False, disp=True):
    """A root of f in [a, b], where f(a) and f(b) differ in sign: Brent's
    method (secant and inverse quadratic interpolation, safeguarded by
    bisection).  The root is within xtol + rtol*|root| of a sign change of f."""
    g, a, b, xtol, rtol, maxiter, n, full, disp = _root_setup(f, a, b, args, xtol, rtol, maxiter, full_output, disp)
    x, it, flag = _brent_zero(g, a, b, xtol, rtol, maxiter, False)
    return _root_finish(x, it, n, flag, "brentq", full_output, full, disp)


def brenth(f, a, b, args=(), xtol=2e-12, rtol=_ROOT_RTOL, maxiter=100, full_output=False, disp=True):
    """A root of f in [a, b], where f(a) and f(b) differ in sign: Brent's
    method with hyperbolic extrapolation in place of inverse quadratic
    interpolation."""
    g, a, b, xtol, rtol, maxiter, n, full, disp = _root_setup(f, a, b, args, xtol, rtol, maxiter, full_output, disp)
    x, it, flag = _brent_zero(g, a, b, xtol, rtol, maxiter, True)
    return _root_finish(x, it, n, flag, "brenth", full_output, full, disp)


def bisect(f, a, b, args=(), xtol=2e-12, rtol=_ROOT_RTOL, maxiter=100, full_output=False, disp=True):
    """A root of f in [a, b], where f(a) and f(b) differ in sign, by
    bisection."""
    g, a, b, xtol, rtol, maxiter, n, full, disp = _root_setup(f, a, b, args, xtol, rtol, maxiter, full_output, disp)
    x, it, flag = _bisect(g, a, b, xtol, rtol, maxiter)
    return _root_finish(x, it, n, flag, "bisect", full_output, full, disp)


def ridder(f, a, b, args=(), xtol=2e-12, rtol=_ROOT_RTOL, maxiter=100, full_output=False, disp=True):
    """A root of f in [a, b], where f(a) and f(b) differ in sign: Ridders'
    method."""
    g, a, b, xtol, rtol, maxiter, n, full, disp = _root_setup(f, a, b, args, xtol, rtol, maxiter, full_output, disp)
    x, it, flag = _ridder(g, a, b, xtol, rtol, maxiter)
    return _root_finish(x, it, n, flag, "ridder", full_output, full, disp)


def root(fun, x0, args=(), method='hybr', jac=None, tol=None, callback=None, options=None):
    """Find a vector root: MINPACK's hybrid ('hybr') or Levenberg-Marquardt method ('lm'), or 'krylov', 'broyden1' or
    'anderson' (newton_krylov and the functions beside it)."""
    from scipy._minpack import root as solve
    return solve(fun, x0, args, method, jac, tol, callback, options)


class NoConvergence(Exception):
    """Raised by newton_krylov, broyden1 and anderson when no solution was found; its argument is the last point."""


def newton_krylov(F, xin, iter=None, rdiff=None, method='lgmres', inner_maxiter=20, inner_M=None, outer_k=10, verbose=False,
                  maxiter=None, f_tol=None, f_rtol=None, x_tol=None, x_rtol=None, tol_norm=None, line_search='armijo',
                  callback=None, **kw):
    """A root of F from xin by Newton's method, its linear systems solved by restarted GMRES with products J v from
    differences of F, or with the preconditioner inner_M.  For large systems."""
    from _packs.solvers_nonlinear_systems import krylov_jacobian, solve
    return solve(F, xin, krylov_jacobian(rdiff, method, inner_maxiter, inner_M, outer_k, **kw), iter, verbose, maxiter,
                 f_tol, f_rtol, x_tol, x_rtol, tol_norm, line_search, callback)


def broyden1(F, xin, iter=None, alpha=None, reduction_method='restart', max_rank=None, verbose=False, maxiter=None,
             f_tol=None, f_rtol=None, x_tol=None, x_rtol=None, tol_norm=None, line_search='armijo', callback=None, **kw):
    """A root of F from xin by Broyden's good method."""
    from _packs.solvers_nonlinear_systems import broyden_first, solve
    return solve(F, xin, broyden_first(alpha, reduction_method, max_rank, **kw), iter, verbose, maxiter,
                 f_tol, f_rtol, x_tol, x_rtol, tol_norm, line_search, callback)


def anderson(F, xin, iter=None, alpha=None, w0=0.01, M=5, verbose=False, maxiter=None, f_tol=None, f_rtol=None,
             x_tol=None, x_rtol=None, tol_norm=None, line_search='armijo', callback=None, **kw):
    """A root of F from xin by Anderson mixing of the last M steps."""
    from _packs.solvers_nonlinear_systems import anderson_mixing, solve
    return solve(F, xin, anderson_mixing(alpha, w0, M, **kw), iter, verbose, maxiter,
                 f_tol, f_rtol, x_tol, x_rtol, tol_norm, line_search, callback)


def least_squares(
        fun, x0, jac='2-point', bounds=(-np.inf, np.inf), method='trf',
        ftol=1e-8, xtol=1e-8, gtol=1e-8, x_scale=None, loss='linear',
        f_scale=1.0, diff_step=None, tr_solver=None, tr_options=None,
        jac_sparsity=None, max_nfev=None, verbose=0, args=(), kwargs=None,
        callback=None, workers=None
):
    """Minimize a sum of squared residuals with LM or trust-region reflection."""
    from scipy._lsq import least_squares as solve
    return solve(fun, x0, jac, bounds, method, ftol, xtol, gtol, x_scale, loss, f_scale,
                 diff_step, tr_solver, tr_options, jac_sparsity, max_nfev, verbose,
                 args, kwargs, callback, workers)


_NO_ARRAY_METHOD = object()


def _assignment_array(value):
    # SciPy requests doubles, but a provider can return another dtype.
    # Keep that array for the safe-cast check (or a nested row's cast).
    if isinstance(value, np.ndarray):
        return value
    if isinstance(value, memoryview) and value.ndim > 1:
        return np.asarray(value)
    if not isinstance(value, (np.generic, int, float, complex, str, bytes)):
        method = getattr(value, "__array__", _NO_ARRAY_METHOD)
        if method is not _NO_ARRAY_METHOD:
            a = method(np.dtype(float))
            if not isinstance(a, np.ndarray):
                raise ValueError("object __array__ method not producing an array")
            return a


class _AssignmentInput:
    # As in asarray(cost, dtype=float), discover the common shape before
    # converting any cells. Keep arrays whole for NumPy's casts, and
    # ranges compact until the fill. Going through an object array loses
    # complex rows' dtype and materializes every integer in a range.
    def __init__(self):
        self.parts = []
        self.retained = 0
        self.ragged = False

    def admit(self, extra):
        # Part references with list slack, arrays returned by providers
        # (data and headers), and fixed scratch for conversion.
        _admit(16 * len(self.parts) + self.retained + extra + 8192, "linear_sum_assignment's input")

    def discover(self, x, depth=0):
        if depth:
            a = _assignment_array(x)
            if a is not None:
                # A 0-d provider contributes the original scalar to the fill.
                if a.ndim and a is not x:
                    self.retained += 192 + a.nbytes
                    self.admit(16)
                self.parts.append(a if a.ndim else x)
                return a.shape
        if isinstance(x, (range, bytearray, memoryview, _array)):
            self.parts.append(x)
            return x.shape if isinstance(x, memoryview) else (len(x),)
        if (isinstance(x, (str, bytes, np.generic, dict)) or
                not hasattr(type(x), "__len__") or not hasattr(type(x), "__getitem__")):
            self.parts.append(x)
            return ()
        if depth == 64:  # NumPy's maximum rank, including self-referential lists
            raise ValueError("setting an array element with a sequence. The requested array would exceed "
                             "the maximum number of dimension of 64.")
        self.admit(16 * len(x))
        shape = None
        for item in x:
            dims = self.discover(item, depth + 1)
            if shape is None:
                shape = dims
            elif shape != dims:
                self.ragged = True
                while shape != dims[:len(shape)]:
                    shape = shape[:-1]
        return (len(x),) + (shape or ())

    def values(self):
        for part in self.parts:
            if isinstance(part, np.ndarray):
                yield from np.asarray(part, dtype=float).flat
            elif isinstance(part, memoryview) and part.ndim == 0:
                yield float(part)
            elif isinstance(part, memoryview) and part.format == "c":
                for b in part:
                    try:
                        yield float(b)
                    except ValueError:
                        raise ValueError("could not convert string to float: np.bytes_(%r)" % b) from None
            elif isinstance(part, _array) and part.typecode in "uw":
                yield from (float(np.str_(c)) for c in part)
            elif isinstance(part, (range, bytearray, memoryview, _array)):
                yield from map(float, part)
            else:
                try:
                    value = float(part) if part is not None else float("nan")
                except (TypeError, ValueError):
                    if not isinstance(part, (str, bytes, dict)) and hasattr(type(part), "__getitem__"):
                        raise ValueError("setting an array element with a sequence.") from None
                    raise
                yield value


def _assignment_matrix(cost):
    a = _assignment_array(cost)
    if a is not None:
        if a.dtype.kind in "biuf" and a.dtype.itemsize <= 8:
            if a is not cost and a.dtype != np.dtype(float):
                _admit(a.nbytes + 8 * a.size, "linear_sum_assignment's input")
            return np.asarray(a, dtype=float)
        dtype, ndim = repr(a.dtype), a.ndim
    elif isinstance(cost, memoryview) and cost.format == "c":
        dtype, ndim = "dtype('S1')", cost.ndim
    elif isinstance(cost, _array) and cost.typecode in "uw":
        dtype, ndim = "dtype('<U1')", 1
    else:
        data = _AssignmentInput()
        shape = data.discover(cost)
        if data.ragged:
            raise ValueError("setting an array element with a sequence. The requested array has an inhomogeneous shape after "
                             "%d dimensions. The detected shape was %r + inhomogeneous part." % (len(shape), shape))
        size = 1
        for n in shape:
            size *= n
        # fromiter's floats and result, plus a row cast. Even empty
        # rows must be cast (a complex one still gives ComplexWarning).
        data.admit(56 * size)
        return np.fromiter(data.values(), dtype=float, count=size or -1).reshape(shape)
    raise TypeError("Cannot cast %s from %s to dtype('float64') according to the rule 'safe'"
                    % ("array data" if ndim else "scalar", dtype))


# From this many costs on the kernel saves time: the first number until it is loaded, which takes longer than a small problem.
_KERNEL_FILE = "_packs.convex_transport"
_ASSIGNMENT_KERNEL = 60000, 1600


def _assignment_ties(matrix):
    """whole numbers so close together that several assignments are probably as good: then the kernel's answer isn't used"""
    row = matrix[0]
    if (row != np.floor(row)).any():  # (most matrices are told by their first row)
        return False
    low, high = matrix.min(), matrix.max()
    return bool(high - low < matrix.size and (matrix == np.floor(matrix)).all())


def linear_sum_assignment(*args, **kwargs):
    """linear_sum_assignment(cost_matrix, maximize=False)

    Return sorted row indices and corresponding column indices for a
    minimum-cost assignment, or maximum-cost if maximize is true. Each
    index on the smaller side of a rectangular matrix is matched once.
    """
    # SciPy's C argument parser counts keywords too, and truth-tests
    # maximize before converting the cost matrix.
    nargs = len(args) + len(kwargs)
    if nargs > 2:
        raise TypeError("function takes at most 2 arguments (%d given)" % nargs)
    if not args and "cost_matrix" not in kwargs:
        raise TypeError("function missing required argument 'cost_matrix' (pos 1)")
    if args and "cost_matrix" in kwargs:
        raise TypeError("argument for function given by name ('cost_matrix') and position (1)")
    cost = args[0] if args else kwargs.pop("cost_matrix")
    maximize = args[1] if len(args) == 2 else kwargs.pop("maximize", False)
    if kwargs:
        # The same CPython keyword spelling hints as the C constructors.
        from hashlib import _suggestion
        key = next(iter(kwargs))
        hint = _suggestion(key, ("cost_matrix", "maximize"))
        raise TypeError("this function got an unexpected keyword argument '%s'%s" % (key, hint))
    if isinstance(maximize, np.ndarray) and not maximize.size:
        raise ValueError("The truth value of an empty array is ambiguous. Use `array.size > 0` to check that an array is not empty.")
    maximize = bool(maximize)

    matrix = _assignment_matrix(cost)
    if matrix.ndim != 2:
        raise ValueError("expected a matrix (2-D array), got a %d array" % matrix.ndim)
    nr, nc = matrix.shape
    if not nr or not nc:
        return np.empty(0, dtype=np.int64), np.empty(0, dtype=np.int64)
    if nr * nc >= _ASSIGNMENT_KERNEL[_KERNEL_FILE in _sys.modules] and not _assignment_ties(matrix):
        # A kernel's, where it can be had and no other assignment is as good.
        try:
            from _packs import convex_transport as _side
        except ImportError:
            pass
        else:
            found = _side.assignment(matrix, maximize)
            if found is not None:
                return found

    # Array, list of floats and transposition, plus row headers,
    # search vectors (including replacements), matches and outputs.
    _admit(56 * nr * nc + 384 * (nr + nc) + 4096, "linear_sum_assignment's working memory")
    costs = matrix.tolist()
    inf = float("inf")
    invalid = False
    for row in costs:
        for j, value in enumerate(row):
            if maximize:
                value = -value
            row[j] = value
            if value != value or value == -inf:
                invalid = True
    if invalid:
        raise ValueError("matrix contains invalid numeric entries")
    tall = nr > nc
    if tall:
        costs = [[row[j] for row in costs] for j in range(nc)]
        nr, nc = nc, nr

    # Rectangular Jonker-Volgenant without initialization (Crouse, 2016).
    # Grow a shortest augmenting path from each new row. The scan order
    # matters even for columns of equal cost: start backwards, prefer the
    # last free column at the minimum, and fill each hole from the end.
    u = [0.0] * nr
    v = [0.0] * nc
    col_for_row = [-1] * nr
    row_for_col = [-1] * nc
    parent = [-1] * nc
    for root in range(nr):
        remaining = list(range(nc - 1, -1, -1))
        distance = [inf] * nc
        visited = []
        i = root
        length = 0.0
        while True:
            best = inf
            row = costs[i]
            for k, j in enumerate(remaining):
                candidate = length + row[j] - u[i] - v[j]
                if candidate < distance[j]:
                    distance[j] = candidate
                    parent[j] = i
                if distance[j] < best or (distance[j] == best and row_for_col[j] == -1):
                    best = distance[j]
                    pos = k
            if best == inf:
                raise ValueError("cost matrix is infeasible")
            length = best
            j = remaining[pos]
            visited.append(j)
            remaining[pos] = remaining[-1]
            remaining.pop()
            i = row_for_col[j]
            if i == -1:
                break

        # Update duals along the search tree, then flip the path back
        # from the free column to the root.
        u[root] += length
        for col in visited:
            r = row_for_col[col]
            if r != -1:
                u[r] += length - distance[col]
            v[col] -= length - distance[col]
        while j != -1:
            i = parent[j]
            row_for_col[j] = i
            j, col_for_row[i] = col_for_row[i], j

    if tall:
        rows = [j for j, i in enumerate(row_for_col) if i != -1]
        return np.array(rows, dtype=np.int64), np.array([row_for_col[j] for j in rows], dtype=np.int64)
    return np.arange(nr, dtype=np.int64), np.array(col_for_row, dtype=np.int64)


def quadratic_assignment(A, B, method="faq", options=None):
    """Match the nodes of two graphs: a permutation p that makes (A * B[p][:, p]).sum() small, or large with the option
    maximize=True.  An approximation, not always the optimum.

    A and B are square matrices of one size; method is "faq" (Frank-Wolfe steps) or "2opt" (exchanges of two nodes,
    until none improves the sum).  options is a dict: maximize, partial_match (pairs [i, j] that fix p[i] = j) and rng for
    both; P0 ("barycenter", "randomized" or a doubly stochastic matrix), shuffle_input, maxiter and tol for "faq";
    partial_guess (pairs to start from) for "2opt".  Returns an OptimizeResult with col_ind (p), fun and nit."""
    from _packs import optimize_qap as _qap
    return _qap.method(method)(A, B, **({} if options is None else options))


_NOT_GIVEN = object()


def _rng_or_seed(position):
    """rng= and seed= as SciPy reads them: a positional generator is what seed= means, and one may be given"""
    def decorate(f):
        @functools.wraps(f)
        def wrapper(*args, **kwargs):
            given = len(args) > position
            if given + ("rng" in kwargs) + ("seed" in kwargs) > 1:
                raise TypeError(f"{f.__name__}() got multiple values for argument now known as `rng`. "
                                "Specify one of `rng` or `seed`.")
            if given:
                kwargs["seed"] = args[position]
                args = args[:position] + (_NOT_GIVEN,) + args[position + 1:]
            return f(*args, **kwargs)
        return wrapper
    return decorate


@_rng_or_seed(9)
def differential_evolution(func, bounds, args=(), strategy='best1bin', maxiter=1000, popsize=15, tol=0.01,
                           mutation=(0.5, 1), recombination=0.7, rng=_NOT_GIVEN, callback=None, disp=False,
                           polish=True, init='latinhypercube', atol=0, updating='immediate', workers=1,
                           constraints=(), x0=None, *, integrality=None, vectorized=False, seed=_NOT_GIVEN):
    """Find a small value of func(x, *args) over the box `bounds` by differential evolution.

    A population of points is changed by differences of its members, the
    better ones kept; it needs no derivatives and can leave a local minimum,
    but nothing guarantees the global one.  rng (a seed or a NumPy
    Generator) makes a run repeatable, with SciPy's numbers; polish improves
    the best point with minimize(method="L-BFGS-B") at the end.  Returns an
    OptimizeResult with x, fun, nit, nfev, success, message, population and
    population_energies."""
    from _packs import diffevol as _de
    return _de.solve(func, bounds, args, strategy, maxiter, popsize, tol, mutation, recombination,
                     _de._DEFAULT if rng is _NOT_GIVEN else rng, _de._DEFAULT if seed is _NOT_GIVEN else seed,
                     callback, disp, polish, init, atol, updating, workers, constraints, x0, integrality, vectorized)


@_rng_or_seed(10)
def dual_annealing(func, bounds, args=(), maxiter=1000, minimizer_kwargs=None, initial_temp=5230.,
                   restart_temp_ratio=2.e-5, visit=2.62, accept=-5.0, maxfun=1e7, rng=_NOT_GIVEN,
                   no_local_search=False, callback=None, x0=None, *, seed=_NOT_GIVEN):
    """Find a small value of func(x, *args) over the box `bounds` by dual annealing.

    Random steps, long ones first and shorter ones as the temperature falls,
    with minimize (L-BFGS-B, or as minimizer_kwargs says) from the best
    points; it can leave a local minimum, but nothing guarantees the global
    one.  rng (a seed or a NumPy Generator) makes a run repeatable, with
    SciPy's numbers.  callback(x, f, context) is told each new best point
    and stops the run if it returns True.  Returns an OptimizeResult.

    Unlike SciPy: visit must be below 3 and x0 within the bounds, a value
    that is not finite is never the result, and maxfun is not exceeded but by
    a local search.  Scale a variable whose bounds are closer than about
    1e-15: with so narrow a side a minimum can be missed."""
    from _packs import optimize_dual_annealing as _da
    return _da.anneal(func, bounds, args, maxiter, minimizer_kwargs, initial_temp, restart_temp_ratio, visit, accept,
                      maxfun, _da._DEFAULT if rng is _NOT_GIVEN else rng, _da._DEFAULT if seed is _NOT_GIVEN else seed,
                      no_local_search, callback, x0)


@_rng_or_seed(12)
def basinhopping(func, x0, niter=100, T=1.0, stepsize=0.5, minimizer_kwargs=None, take_step=None, accept_test=None,
                 callback=None, interval=50, disp=False, niter_success=None, rng=_NOT_GIVEN, *, target_accept_rate=0.5,
                 stepwise_factor=0.9, seed=_NOT_GIVEN):
    """Find a small value of func by basin hopping, starting from x0.

    niter times a random step of at most `stepsize` in each variable, a
    local minimization (minimize, with minimizer_kwargs), and the new
    minimum is taken if it is lower, or by chance if it is higher by not much
    more than T.  take_step(x) can replace the step, accept_test can refuse
    or force one, and callback(x, f, accepted) stops the run if it returns
    True.  rng (a seed or a NumPy Generator) makes a run repeatable, with
    SciPy's numbers.  Returns an OptimizeResult.

    Unlike SciPy: a minimum that is not finite is never taken for a success,
    and nit is 0 for niter=0."""
    from _packs import optimize_dual_annealing as _da
    return _da.hop(func, x0, niter, T, stepsize, minimizer_kwargs, take_step, accept_test, callback, interval, disp,
                   niter_success, _da._DEFAULT if rng is _NOT_GIVEN else rng,
                   _da._DEFAULT if seed is _NOT_GIVEN else seed, target_accept_rate, stepwise_factor)


def direct(func, bounds, *, args=(), eps=1e-4, maxfun=None, maxiter=1000, locally_biased=True, f_min=-np.inf,
           f_min_rtol=1e-4, vol_tol=1e-16, len_tol=1e-6, callback=None):
    """Find a small value of func(x, *args) over the box `bounds` by DIRECT, dividing rectangles.

    The box is cut into ever smaller rectangles where func is low or little
    is known; no derivatives and no random numbers.  Nothing guarantees the
    global minimum, and `success` only says that one of f_min_rtol, vol_tol
    and len_tol was met.  locally_biased=False searches more widely.  maxfun
    (1000 for each variable if None) and maxiter end the search too; 0 is no
    limit.  A value that is not finite marks a point where func failed.
    Returns an OptimizeResult with x, fun, nfev, nit, status, success and
    message.  The rectangles chosen are those of the published algorithm,
    so the numbers differ from SciPy's in their last digits and counts."""
    from _packs import optimize_global_direct as _gd
    return _gd.solve(func, bounds, args, eps, maxfun, maxiter, locally_biased, f_min, f_min_rtol, vol_tol, len_tol,
                     callback)


def curve_fit(f, xdata, ydata, p0=None, sigma=None, absolute_sigma=False, check_finite=None,
              bounds=(-np.inf, np.inf), method=None, jac=None, *, full_output=False, nan_policy=None, **kwargs):
    """Fit the function f(x, *params) to data by least squares, from the start p0, perhaps within bounds.

    sigma: the standard deviations of ydata, or their covariance matrix.
    Returns the parameters and their covariance (with full_output also a dict,
    a message and a number, 1 to 4 if a solution was found); raises
    RuntimeError if no solution is found.  See lib/_packs/descent_curve_fit.py
    for the two algorithms and what differs from SciPy."""
    from _packs import descent_curve_fit as _cf
    return _cf.curve_fit(f, xdata, ydata, p0, sigma, absolute_sigma, check_finite, bounds, method, jac,
                         full_output, nan_policy, kwargs)


def linprog(c, A_ub=None, b_ub=None, A_eq=None, b_eq=None, bounds=(0, None), method='highs', callback=None,
            options=None, x0=None, integrality=None):
    """Minimize c @ x subject to A_ub @ x <= b_ub, A_eq @ x == b_eq and bounds on x: a linear program.

    bounds is one (min, max) pair for all variables or one for each; None is
    no bound, and without bounds every variable is >= 0.  The matrices may be
    dense or scipy.sparse.  Returns an OptimizeResult with x, fun, slack, con,
    status (0 optimal, 1 a limit was reached, 2 infeasible, 3 unbounded,
    4 numerical difficulties), success, message, nit, and the sensitivities
    ineqlin, eqlin, lower and upper, each with residual and marginals.

    method='highs-ds' is Sagebrush's own dual simplex method, 'highs-ipm' its
    interior point method, which goes on to a vertex, and 'highs' the one of
    the two that is likely to be quicker: where several points are optimal x
    may be another one than SciPy's.  With integrality (as in milp, for method
    'highs') it is a branch and bound.  The older methods are not supported."""
    from _packs import linprog_dual_simplex as _lp
    return _lp.linprog(c, A_ub, b_ub, A_eq, b_eq, bounds, method, callback, options, x0, integrality)


def milp(c, *, integrality=None, bounds=None, constraints=None, options=None):
    """Minimize c @ x where the constraints and bounds hold and some of x are integers.

    integrality: for each variable 0 (any number), 1 (an integer), 2 (0 or
    within its bounds) or 3 (0 or an integer within them).  bounds: a Bounds
    or (lb, ub), 0 and infinity unless given.  constraints: a
    LinearConstraint, (A, lb, ub), or a sequence of these.  options: disp,
    node_limit, time_limit (seconds), mip_rel_gap (1e-4) and presolve, which
    changes nothing here.  Returns an OptimizeResult with status, message,
    success, x, fun, mip_node_count, mip_dual_bound and mip_gap.

    The solver is a branch and bound of Sagebrush's own, not HiGHS: where
    several points are optimal it may return another one, its node counts are
    others, and without cutting planes hard problems take longer."""
    from _packs import mip_mip_branch_bound as _side
    return _side.milp(c, integrality, bounds, constraints, options)


def isotonic_regression(y, *, weights=None, increasing=True):
    """The nondecreasing (or, with increasing=False, nonincreasing) values nearest to y in the weighted least squares sense.

    Returns an OptimizeResult with x, the values; blocks, where each run
    of equal values starts, and the length of y last; and weights, the sum
    of the weights in each run.  Weights must be positive.  Unlike SciPy, y
    or weights that are NaN or infinite are a ValueError."""
    from _packs import metrics_calibration as _mc
    return _mc.isotonic_regression(y, weights, increasing)


def nnls(A, b, *, maxiter=None):
    """Solve argmin_x || A x - b ||_2 for x >= 0.

    Returns (x, rnorm): the solution and the 2-norm of the residual.  maxiter
    is the most variables that may be set free one after the other; one more
    is a RuntimeError.  Without it there is no limit (SciPy's is 3 * n).  Where
    several x are equally good, it returns one of them."""
    from _packs import bounded_nnls_bvls as _bounded
    return _bounded.nnls(A, b, maxiter)


def lsq_linear(A, b, bounds=(-np.inf, np.inf), method='trf', tol=1e-10, lsq_solver=None, lsmr_tol=None,
               max_iter=None, verbose=0, *, lsmr_maxiter=None):
    """Minimize 0.5 * || A x - b ||**2 subject to lb <= x <= ub.

    A is a matrix or a sparse array; bounds is a pair of numbers or arrays, or
    a Bounds.  Both methods find the solution by an active set method, with
    the active bounds met exactly, so tol, lsmr_tol and lsmr_maxiter change
    nothing and nit counts the variables set free.  Returns an OptimizeResult
    with x, cost, fun (A x - b), optimality, active_mask (-1 at the lower
    bound, 1 at the upper), nit, status, message, success and unbounded_sol,
    which is None for a sparse A and with lsq_solver='lsmr'.  Where columns of
    A are dependent and the bounds don't matter, SciPy can return a point far
    from any minimum; this returns the shortest x of least cost."""
    from _packs import bounded_nnls_bvls as _bounded
    return _bounded.lsq_linear(A, b, bounds, method, tol, lsq_solver, lsmr_tol, max_iter, verbose, lsmr_maxiter)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
