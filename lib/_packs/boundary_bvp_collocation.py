"""Boundary value problems for Sagebrush, over the kernel of engine/algo-boundary-bvp-collocation: scipy.integrate.solve_bvp,
and `run` for it and for MATLAB's bvp4c (lib/_matlab_bvp.py).

The arguments of solve_bvp, their checks and messages, the report it prints and its result are those of SciPy 1.18.1's
scipy/integrate/_bvp.py (BSD 3-Clause, see NOTICE.md).
"""

import warnings

import numpy as np
import _algos

_EPS = np.finfo(float).eps
# the kernel's statuses
CONVERGED, MESH, SINGULAR, BOUNDARY, MESHES, NOT_FINITE = range(6)


class Run:
    """what a mesh gave: x (m), y and yp (m, n), p (k), res (one an interval), status, max_bc, converged (Newton's method),
    meshes"""


def run(x, y, p, functions, *, regions=1, rtol, bc_tol, atol=1.0, max_nodes, one_plus, mean, remove=False, S=None,
        complex_pairs=False, each=None):
    """Solve from the values y (m, n) at the nodes x, float64 and finite, and the parameters p (k), mesh by mesh:
    each(run, nodes of the next mesh or None) after each one.  None if f or a boundary condition isn't finite there.
    functions: f, the boundary conditions, and the derivatives of either or None, as the kernel calls them (ADVANCE in
    engine/algos-boundary/src/bvp_collocation.rs), but given a flat array and giving any float64 array in that order."""
    n, last, kept, failed, meshes = y.shape[1], None, None, 0, 0

    def flat(f):
        return lambda X: np.ascontiguousarray(f(X[0]))

    calls = [flat(f or functions[0]) for f in functions]
    atol = np.ascontiguousarray(np.atleast_1d(np.asarray(atol, float)))
    x, y, p = np.ascontiguousarray(x), np.ascontiguousarray(y), np.ascontiguousarray(p)
    S = None if S is None else np.ascontiguousarray(S)
    while True:
        got = _algos.call("boundary", "bvp-collocation", (x, y, p if p.size else None, S, kept, atol),
                          (n, regions, one_plus, mean, rtol, bc_tol, max_nodes, remove, complex_pairs, meshes, failed,
                           functions[2] is not None, functions[3] is not None), calls)
        if type(got) is int:
            if got == -12:
                if last is not None:
                    last.status = NOT_FINITE
                return last
            raise ValueError("the boundary value problem is too large for the address space" if got == -11 else
                             "the solver refused its options")
        r = last = Run()
        y, r.yp, p, r.res, (status, r.max_bc, converged, failed), *more = got
        meshes += 1
        r.x, r.y, r.yp, r.p, r.meshes = x, y.reshape(-1, n), r.yp.reshape(-1, n), p, meshes
        r.status, r.max_bc, r.converged = int(status), float(r.max_bc), bool(converged)
        if each is not None:
            each(r, more[0].size if more else None)
        if not more:
            return r
        x, y, kept = more


_MESSAGES = {
    0: "The algorithm converged to the desired accuracy.",
    1: "The maximum number of mesh nodes is exceeded.",
    2: "A singular Jacobian encountered when solving the collocation system.",
    3: "The solver was unable to satisfy boundary conditions tolerance on iteration {}.",
}
_NOT_FINITE = ("The right-hand side, the boundary conditions or their derivatives are not finite where the collocation "
               "system needs them.")
_result = None


def _result_class():
    # (made at the first result: scipy.optimize is loaded for its base class)
    global _result
    if _result is None:
        from scipy.optimize import OptimizeResult

        class BVPResult(OptimizeResult):
            pass
        BVPResult.__module__, BVPResult.__qualname__ = "scipy.integrate._bvp", "BVPResult"
        _result = BVPResult
    return _result


def _spline(x, y, yp):
    """the piecewise cubic with these values and slopes, (n, m), at the nodes, as a PPoly"""
    from scipy.interpolate import PPoly
    h = np.diff(x)
    c = np.empty((4, y.shape[0], h.size), dtype=y.dtype)
    slope = (y[:, 1:] - y[:, :-1]) / h
    t = (yp[:, :-1] + yp[:, 1:] - 2 * slope) / h
    c[0] = t / h
    c[1] = (slope - yp[:, :-1]) / h - t
    c[2] = yp[:, :-1]
    c[3] = y[:, :-1]
    return PPoly(np.moveaxis(c, 1, 0), x, extrapolate=True, axis=1)


def _parts(a):
    """complex numbers in the last axis as pairs of real ones"""
    return np.stack((a.real, a.imag), axis=-1).reshape(a.shape[:-1] + (2 * a.shape[-1],))


def _whole(a):
    return a[..., ::2] + 1j * a[..., 1::2]


def _parts_of_derivatives(a):
    """the same for the derivatives of an analytic function, (..., by, of)"""
    return np.stack((_parts(a), _parts(1j * a)), axis=-2).reshape(a.shape[:-2] + (2 * a.shape[-2], 2 * a.shape[-1]))


def solve_bvp(fun, bc, x, y, p, S, fun_jac, bc_jac, tol, max_nodes, verbose, bc_tol):
    x = np.asarray(x, dtype=float)
    if x.ndim != 1:
        raise ValueError("`x` must be 1 dimensional.")
    if np.any(np.diff(x) <= 0):
        raise ValueError("`x` must be strictly increasing.")
    y = np.asarray(y)
    is_complex = np.issubdtype(y.dtype, np.complexfloating)
    dtype = complex if is_complex else float
    y = y.astype(dtype, copy=False)
    if y.ndim != 2:
        raise ValueError("`y` must be 2 dimensional.")
    if y.shape[1] != x.shape[0]:
        raise ValueError(f"`y` is expected to have {x.shape[0]} columns, but actually has {y.shape[1]}.")
    p = np.array([], dtype) if p is None else np.asarray(p, dtype=dtype)
    if p.ndim != 1:
        raise ValueError("`p` must be 1 dimensional.")
    if tol < 100 * _EPS:
        warnings.warn(f"`tol` is too low, setting to {100 * _EPS:.2e}", stacklevel=3)
        tol = 100 * _EPS
    if verbose not in [0, 1, 2]:
        raise ValueError("`verbose` must be in [0, 1, 2].")
    n, m, k = y.shape[0], x.size, p.size
    if S is not None:
        S = np.asarray(S, dtype=dtype)
        if S.shape != (n, n):
            raise ValueError(f"`S` is expected to have shape {(n, n)}, but actually has {S.shape}")
        if not np.all(np.abs(S) < 1e100):
            raise ValueError("`S` must be finite.")
    if bc_tol is None:
        bc_tol = tol
    # (SciPy runs with these to its last iteration, and fails)
    if np.isnan(tol) or not bc_tol >= 0:
        raise ValueError("`tol` must not be NaN, and `bc_tol` must be at least 0.")
    if m == 0:
        raise IndexError("index 0 is out of bounds for axis 0 with size 0")
    if n == 0:
        raise ValueError("`y` must have at least one row.")
    if m == 1:
        raise ValueError("at least 2 breakpoints are needed")
    if np.isnan(x).any():
        raise ValueError("`x` must be strictly increasing or decreasing.")
    0 > max_nodes  # (a TypeError for what isn't a number)

    # Complex numbers go to the kernel as pairs of real ones.
    w = 2 if is_complex else 1
    N, K = w * n, w * k
    parts, whole, derivatives = (_parts, _whole, _parts_of_derivatives) if is_complex else (lambda a: a,) * 3
    args = (lambda q: (whole(q),)) if k else (lambda q: ())

    def points(a):
        q = (a.size - 1 - K) // (N + 1)
        return a[1 + K:1 + K + q], whole(a[1 + K + q:].reshape(q, N)).T, *args(a[1:1 + K])

    def ends(a):
        return whole(a[K:K + N]), whole(a[K + N:]), *args(a[:K])

    def rhs(a):
        x, *more = points(a)
        f = np.asarray(fun(x, *more), dtype)
        if f.shape != (n, x.size):
            raise ValueError(f"`fun` return is expected to have shape {(n, x.size)}, but actually has {f.shape}.")
        return parts(f.T)

    def boundary(a):
        g = np.asarray(bc(*ends(a)), dtype)
        if g.shape != (n + k,):
            raise ValueError(f"`bc` return is expected to have shape {(n + k,)}, but actually has {g.shape}.")
        return parts(g)

    def shaped(name, got, *shapes):
        got = [np.asarray(d, dtype) for d in got]
        for d, shape in zip(got, shapes):
            if d.shape != shape:
                raise ValueError(f"`{name}` return is expected to have shape {shape}, but actually has {d.shape}.")
        return np.concatenate([derivatives(d.T).ravel() for d in got])

    def rhs_jac(a):
        x, *more = points(a)
        got = fun_jac(x, *more)
        if k:
            by_y, by_p = got
            return shaped("fun_jac", (by_y, by_p), (n, n, x.size), (n, k, x.size))
        return shaped("fun_jac", (got,), (n, n, x.size))

    def boundary_jac(a):
        if k:
            by_a, by_b, by_p = bc_jac(*ends(a))
            return shaped("bc_jac", (by_a, by_b, by_p), (n + k, n), (n + k, n), (n + k, k))
        by_a, by_b = bc_jac(*ends(a))
        return shaped("bc_jac", (by_a, by_b), (n, n), (n, n))

    def each(r, nodes):
        m = r.x.size
        if r.status == SINGULAR or r.status == NOT_FINITE:
            return
        added = 0
        if nodes is not None:
            added = nodes - m
        elif r.status == MESH:
            added = f"({np.count_nonzero(r.res > tol) + np.count_nonzero(r.res >= 100 * tol) or m - 1})"
        print(f"{r.meshes:^15}{np.max(r.res):^15.2e}{r.max_bc:^15.2e}{m:^15}{added:^15}")

    if verbose == 2:
        print(f"{'Iteration':^15}{'Max residual':^15}{'Max BC residual':^15}{'Total nodes':^15}{'Nodes added':^15}")
    r = None
    if np.isfinite(x).all() and np.isfinite(y).all() and np.isfinite(p).all():
        r = run(x, parts(y.T), parts(p), (rhs, boundary, rhs_jac if fun_jac is not None else None,
                                          boundary_jac if bc_jac is not None else None),
                # (a tolerance of 0 is met by 0 alone)
                rtol=min(float(tol), 1e300), bc_tol=min(max(float(bc_tol), 5e-324), 1e300), max_nodes=float(max_nodes),
                one_plus=True, mean=True, S=None if S is None else derivatives(S.T),
                complex_pairs=is_complex, each=each if verbose == 2 else None)
    if r is None:
        # nothing can be solved from values like these: they come back as they are, as SciPy's do
        r = Run()
        given = np.concatenate((np.zeros(1), parts(p), x, np.ascontiguousarray(parts(y.T)).ravel()))
        r.x, r.y, r.yp, r.p, r.meshes, r.status = x, parts(y.T), rhs(given), parts(p), 1, NOT_FINITE
        r.max_bc = np.max(np.abs(whole(boundary(np.concatenate((parts(p), parts(y[:, 0]), parts(y[:, -1])))))))
        r.res = np.full(m - 1, np.nan)

    y, yp, iteration = whole(r.y).T, whole(r.yp).T, r.meshes
    status = SINGULAR if r.status == NOT_FINITE else r.status
    # (as SciPy: a guess with more nodes than the limit is over it)
    if status == CONVERGED and r.x.size > max_nodes:
        status = MESH
    if verbose > 0:
        print((f"Solved in {iteration} iterations, number of nodes {r.x.size}. " if status == 0 else
               f"Number of nodes is exceeded after iteration {iteration}. " if status == 1 else
               f"Singular Jacobian encountered when solving the collocation system on iteration {iteration}. "
               if status == 2 else
               f"The solver was unable to satisfy boundary conditions tolerance on iteration {iteration}. ")
              + f"\nMaximum relative residual: {np.max(r.res):.2e} \nMaximum boundary residual: {r.max_bc:.2e}")
    return _result_class()(sol=_spline(r.x, y, yp), p=whole(r.p) if k else None, x=r.x, y=y, yp=yp, rms_residuals=r.res,
                           niter=iteration, status=status,
                           message=_NOT_FINITE if r.status == NOT_FINITE else _MESSAGES[status].format(iteration),
                           success=status == 0)
