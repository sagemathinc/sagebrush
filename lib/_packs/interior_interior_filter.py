"""Constrained minimization over the kernels of engine/algo-interior-interior-filter: scipy.optimize.minimize's
method='trust-constr'.

It keeps the arguments, defaults, checks and results of the function people know (SciPy 1.18.1's
scipy/optimize/_trustregion_constr/minimize_trustregion_constr.py, BSD 3-Clause, see NOTICE.md).
The method is another one, an interior point method with a filter line search, so iterates and counts are its own.
"""

import time

import numpy as np
import _algos

_FILL, _BAD_INPUT = -10, -11
_BFGS, _EXACT, _DIFFERENCES = 0, -1, -2
_HUGE = 1e150  # (a finite bound beyond this is refused by the kernel, whose squares would overflow: it is none)


def _run(kernel, arrays, numbers, functions, again):
    """A call of a kernel, repeated with more room where its matrices fill in more than most: only the run says how much.
    `again` is called before a repetition, which takes the same steps from the start."""
    fill = 1
    while True:
        got = _algos.call("interior", kernel, arrays, (*numbers, fill), functions)
        if type(got) is not int or got != _FILL:
            return got
        lengths = [0 if a is None else a.size for a in arrays]
        try:
            _algos.room("interior", kernel, lengths, (*numbers, 4 * fill))
            fill *= 4
        except MemoryError:
            fill *= 2
            _algos.room("interior", kernel, lengths, (*numbers, fill))
        again()


def _numbers(v):
    """an array as the kernels take it"""
    return np.ascontiguousarray(np.asarray(v, dtype=np.float64).reshape(-1))


def _whole(v):
    return np.ascontiguousarray(np.asarray(v).reshape(-1).astype(np.uint32))


# ------------------------------------------------------------------ scipy.optimize.minimize(method='trust-constr')

_MESSAGES = {
    0: "The maximum number of function evaluations is exceeded.",
    1: "`gtol` termination condition is satisfied.",
    2: "`xtol` termination condition is satisfied.",
    3: "`callback` raised `StopIteration`.",
    4: "Constraint violation exceeds 'gtol'",
}
_FD = ("2-point", "3-point", "cs")


def _sparse(a):
    return hasattr(a, "tocsr")


def _full(a, n):
    """a matrix that may be sparse or an operator, as an array"""
    if _sparse(a):
        return _dense(a)
    if not isinstance(a, np.ndarray) and hasattr(a, "matvec"):
        return np.asarray(a.dot(np.eye(n)))
    return np.asarray(a, dtype=np.float64)


class _Wider(Exception):
    """a sparse derivative has an entry where it had none before"""


class _Places:
    """The places of a sparse matrix's entries, as row * n + column in ascending order."""

    def __init__(self, n):
        self.n, self.keys = n, np.zeros(0, dtype=np.int64)

    def add(self, m):
        m = m.tocoo()
        self.keys = np.union1d(self.keys, np.asarray(m.row, dtype=np.int64) * self.n + np.asarray(m.col, dtype=np.int64))

    def values(self, m):
        """the entries of m in these places"""
        m = m.tocoo()
        keys = np.asarray(m.row, dtype=np.int64) * self.n + np.asarray(m.col, dtype=np.int64)
        at = np.searchsorted(self.keys, keys)
        if keys.size and (at.max() >= self.keys.size or not np.array_equal(self.keys[at], keys)):
            self.add(m)
            raise _Wider
        return np.bincount(at, np.asarray(m.data, dtype=np.float64), minlength=self.keys.size)


class _Constraint:
    """One constraint of the list: its values, and its Jacobian's entries row by row."""

    def __init__(self, con, x0, sparse_jacobian, fd_bounds, workers):
        from scipy import optimize as so
        n = x0.size
        self.con, self.n, self.nfev, self.njev, self.nhev = con, n, 0, 0, 0
        self.fd_bounds, self.workers = fd_bounds, workers
        self.x = self.jx = None
        self.linear = isinstance(con, so.LinearConstraint)
        self.places = None  # (None: every entry)
        # (whether the kernel takes the differences)
        self.plain = False
        if self.linear:
            A = con.A if sparse_jacobian or _sparse(con.A) else np.atleast_2d(np.asarray(con.A))
            if _sparse(A):
                # (a CSR matrix may have a place twice, which tocsr() leaves so, and a COO one of one row times x has no dimension)
                # (as float64 first: 100 + 100 is -56 in int8)
                A = A.astype(np.float64).tocsr(copy=True)
                A.sum_duplicates()
            self.sparse = bool(sparse_jacobian or sparse_jacobian is None and _sparse(A))
            self.J = A
            self.f = np.asarray(A.dot(x0), dtype=np.float64)
            self.m = A.shape[0]
            if _sparse(A):
                coo = A.tocoo()
                self.rows, self.cols, self.vals = np.asarray(coo.row), np.asarray(coo.col), np.asarray(coo.data, dtype=np.float64)
            else:
                self.rows, self.cols = np.nonzero(A)
                self.vals = A[self.rows, self.cols]
        elif isinstance(con, so.NonlinearConstraint):
            if not callable(con.jac) and con.jac not in _FD:
                raise ValueError(f"`jac` must be either callable or one of {_FD}.")
            if not (callable(con.hess) or con.hess in _FD or isinstance(con.hess, so.HessianUpdateStrategy)):
                raise ValueError(f"`hess` must be either callable,HessianUpdateStrategy or one of {_FD}.")
            if con.jac in _FD and con.hess in _FD:
                raise ValueError("Whenever the Jacobian is estimated via finite-differences, we require the Hessian to "
                                 "be estimated using one of the quasi-Newton strategies.")
            self.m = None
            self.f = self.values(x0)
            self.m = self.f.size
            self.plain = not callable(con.jac) and con.jac != "cs" and con.finite_diff_rel_step is None and workers is None
            self.sparse = bool(sparse_jacobian)
            if callable(con.jac):
                J = self.jacobian(x0)
                self.sparse = bool(sparse_jacobian or sparse_jacobian is None and _sparse(J))
                if _sparse(J):
                    self.places = _Places(n)
                    self.places.add(J)
            elif con.finite_diff_jac_sparsity is not None:
                from scipy.sparse import coo_array
                S = con.finite_diff_jac_sparsity
                S = coo_array(S if _sparse(S) else np.atleast_2d(np.asarray(S)))
                if S.shape != (self.m, n):
                    raise ValueError(f"`finite_diff_jac_sparsity` must have the shape {(self.m, n)} of the Jacobian, not {S.shape}")
                self.sparse = sparse_jacobian is None or self.sparse
                self.places = _Places(n)
                self.places.add(S)
        else:
            raise ValueError("`constraint` of an unknown type is passed.")
        self.lb, self.ub, keep = (np.broadcast_to(np.asarray(v, dtype=t), self.m)
                                  for v, t in ((con.lb, float), (con.ub, float), (con.keep_feasible, bool)))
        self.kept = kept = keep & (self.lb != self.ub)
        if np.any(self.f[kept] < self.lb[kept]) or np.any(self.f[kept] > self.ub[kept]):
            raise ValueError("`x0` is infeasible with respect to some inequality constraint with `keep_feasible` "
                             "set to True.")

    def values(self, x):
        if self.linear:
            return np.asarray(self.J.dot(x), dtype=np.float64)
        if self.x is None or not np.array_equal(self.x, x):
            self.nfev += 1
            f = np.atleast_1d(np.asarray(self.con.fun(np.copy(x)), dtype=np.float64))
            if f.ndim > 1:
                raise ValueError("`f0` passed has more than 1 dimension.")
            if self.m is not None and f.size != self.m:
                raise ValueError(f"a constraint function returned {f.size} values, and {self.m} at x0")
            self.x, self.f = np.copy(x), f
        return self.f

    def jacobian(self, x):
        if self.linear:
            return self.J
        if self.jx is None or not np.array_equal(self.jx, x):
            con = self.con
            if callable(con.jac):
                self.njev += 1
                J = con.jac(np.copy(x))
                if not _sparse(J):
                    J = np.atleast_2d(_full(J, self.n))
            else:
                J = _difference(con.fun, con.jac, con.finite_diff_rel_step, x, self.values(x), self.fd_bounds, self.workers, self)
                J = np.atleast_2d(J)
            if J.shape != (self.m, self.n):
                raise ValueError(f"the Jacobian of a constraint must have shape {(self.m, self.n)}, not {J.shape}")
            self.jx, self.J = np.copy(x), J
        return self.J

    def pattern(self):
        if self.linear:
            return self.rows, self.cols
        if self.places is None:
            return divmod(np.arange(self.m * self.n), self.n)
        return divmod(self.places.keys, self.n)

    def entries(self, x):
        """the Jacobian's entries in the pattern's order; _Wider if there is one that the pattern didn't have, and now has"""
        if self.linear:
            return self.vals
        J = self.jacobian(x)
        if self.places is None:
            return _full(J, self.n).reshape(-1)
        if not _sparse(J):
            if not callable(self.con.jac):
                return J[self.pattern()]
            from scipy.sparse import coo_array
            J = coo_array(J)  # (sparse at x0, and now it isn't)
        return self.places.values(J)

    def all_entries(self, x):
        """The same outside a call of the kernel, which was given the pattern: rows, columns and entries that belong together."""
        try:
            v = self.entries(x)
        except _Wider:
            v = self.entries(x)
        return *self.pattern(), v

    def matrix(self, vals):
        """the Jacobian as SciPy gives it back"""
        if self.linear and self.sparse == _sparse(self.J):
            return self.J.copy()
        r, c = self.pattern()
        if self.sparse:
            from scipy.sparse import csr_array
            return csr_array((vals, (r, c)), shape=(self.m, self.n))
        J = np.zeros((self.m, self.n))
        J[r, c] = vals
        return J


def _difference(fun, method, rel_step, x, f0, bounds, workers, count):
    from scipy.optimize import approx_derivative
    if rel_step is None and method == "2-point":
        method = "3-point"  # (what the kernel's own differences are: twice the digits)
    d, info = approx_derivative(fun, x, method=method, rel_step=rel_step, f0=f0, bounds=bounds, workers=workers, full_output=True)
    count.nfev += info["nfev"]
    # (by a variable that kept bounds fix there is no difference to take: 0, as in SciPy)
    stuck = np.broadcast_to(np.asarray(bounds[0]) == np.asarray(bounds[1]), x.shape)
    if stuck.any():
        d[..., stuck] = 0
    return d


class _Objective:
    def __init__(self, fun, x0, args, grad, hess, hessp, rel_step, fd_bounds, workers):
        self.fun, self.args, self.grad, self.hess, self.hessp = fun, args, grad, hess, hessp
        self.rel_step, self.fd_bounds, self.workers = rel_step, fd_bounds, workers
        self.nfev = self.njev = self.nhev = 0
        self.plain = not callable(grad) and grad != "cs" and rel_step is None and workers is None
        self.n, self.x, self.f = x0.size, None, None
        # (the values since the last iteration, for its callback)
        self.seen = None

    def raw(self, x, real=True):
        v = self.fun(np.copy(x), *self.args)
        if not np.isscalar(v):
            try:
                v = np.asarray(v).item()
            except (TypeError, ValueError) as e:
                raise ValueError("The user-provided objective function must return a scalar value.") from e
        if v is None:
            return np.nan
        if isinstance(v, (complex, np.complexfloating)) and not real:
            return complex(v)  # (at a complex x, for the differences of jac='cs')
        if isinstance(v, (str, bytes, complex, np.complexfloating)):
            raise TypeError(f"the objective function must return a real number, not {type(v).__name__}")
        return float(v)

    def value(self, x):
        if self.x is None or not np.array_equal(self.x, x):
            self.nfev += 1
            f = self.raw(x)
            self.x, self.f = np.copy(x), f
        if self.seen is not None:
            self.seen[x.tobytes()] = self.f
        return self.f

    def gradient(self, x):
        if callable(self.grad):
            self.njev += 1
            g = np.atleast_1d(np.asarray(_dense(self.grad(np.copy(x), *self.args)), dtype=np.float64)).reshape(-1)
        else:
            g = _difference(lambda x: self.raw(x, not np.iscomplexobj(x)), self.grad, self.rel_step, x, self.value(x), self.fd_bounds, self.workers, self)
        if g.size != self.n:
            raise ValueError(f"the gradient must have {self.n} entries, not {g.size}")
        return _numbers(g)

    def hessian(self, x):
        self.nhev += 1
        if callable(self.hess):
            H = self.hess(np.copy(x), *self.args)
            H = H if _sparse(H) else _full(H, self.n)
        else:
            H = np.array([np.asarray(self.hessp(np.copy(x), e, *self.args), dtype=np.float64).reshape(-1) for e in np.eye(self.n)])
        if H.shape != (self.n, self.n):
            H = np.atleast_2d(H)
            if H.shape != (self.n, self.n):
                raise ValueError(f"the Hessian must have shape {(self.n, self.n)}, not {H.shape}")
        return H


def _dense(a):
    return a.astype(np.float64).toarray() if _sparse(a) else a


class _Hessian:
    """The Hessian of sigma f + sum w c, one triangle: its places, and its entries."""

    def __init__(self, objective, nonlinear, offsets, x0):
        self.objective, self.nonlinear, self.offsets, self.n = objective, nonlinear, offsets, x0.size
        parts = self.parts(x0, 1.0, np.ones(offsets[-1]))
        self.places = None
        if all(_sparse(p) for _, p in parts):
            from scipy.sparse import tril
            self.places = _Places(self.n)
            for _, p in parts:
                self.places.add(tril(p))

    def parts(self, x, sigma, w):
        out = [(sigma, self.objective.hessian(x))]
        for i, c in self.nonlinear:
            v = np.copy(w[self.offsets[i]:self.offsets[i + 1]])
            c.nhev += 1
            H = c.con.hess(np.copy(x), v)
            H = H if _sparse(H) else _full(H, self.n)
            if H.shape != (self.n, self.n):
                raise ValueError(f"the Hessian of a constraint must have shape {(self.n, self.n)}, not {H.shape}")
            out.append((1.0, H))
        return out

    def pattern(self):
        if self.places is None:
            r, c = np.tril_indices(self.n)
            return r, c
        return divmod(self.places.keys, self.n)

    def __call__(self, X):
        x, sigma, w = X[0, :self.n], float(X[0, self.n]), X[0, self.n + 1:]
        parts = self.parts(x, sigma, w)
        if self.places is not None:
            if all(_sparse(p) for _, p in parts):
                from scipy.sparse import tril
                return _numbers(sum(s * self.places.values(tril(p)) for s, p in parts))
            self.places.add(_everywhere(self.n))
            raise _Wider
        H = sum(s * _dense(p) for s, p in parts)
        return _numbers(H[np.tril_indices(self.n)])


def _everywhere(n):
    from scipy.sparse import csr_array
    return csr_array(np.tril(np.ones((n, n))))


def _side(values, lower):
    """a finite bound so far out that the kernel couldn't square it is none"""
    v = np.array(values, dtype=np.float64)
    far = v <= -_HUGE if lower else v >= _HUGE
    v[far] = -np.inf if lower else np.inf
    return v


def _one(lower, upper):
    """where two sides are one to the kernel"""
    return upper - lower <= 1e-12 * np.maximum(1, np.where(np.isfinite(lower), np.abs(lower), 0))


def _minimize_trustregion_constr(fun, x0, args, grad, hess, hessp, bounds, constraints, xtol=1e-8, gtol=1e-8,
                                 barrier_tol=1e-8, sparse_jacobian=None, callback=None, maxiter=1000, verbose=0,
                                 finite_diff_rel_step=None, initial_constr_penalty=1.0, initial_tr_radius=1.0,
                                 initial_barrier_parameter=0.1, initial_barrier_tolerance=0.1,
                                 factorization_method=None, disp=False, workers=None):
    """minimize(method='trust-constr').  Where it is not SciPy's: the method (an interior point method with a filter line
    search), so the iterates and all counts; bounds are kept throughout, whatever `keep_feasible` says, and the start is
    moved inside them; a constraint with `keep_feasible` holds at every iterate, and the objective is asked nowhere else but for
    its differences (the constraint itself may be computed beyond, as in SciPy); where bounds and such constraints leave no room
    inside, the linear ones among them are met as equations, up to rounding, and a curved one to half of `gtol`; no point worse
    than a feasible x0 is returned, and an x0 that isn't allowed is no answer;
    differences are of three points; the start's radius, penalty and barrier tolerance and `factorization_method` have no meaning
    and are ignored, and the result's `tr_radius`, `constr_penalty` and `barrier_tolerance` are NaN.  While the method is on its
    way back to the constraints it has no multipliers: a callback's state then holds the last ones it had.
    `finite_diff_jac_sparsity` must have the Jacobian's shape (m, n)."""
    from scipy import optimize as so
    x0 = np.atleast_1d(x0).astype(float)
    n = x0.size
    if disp and verbose == 0:
        verbose = 1
    if hess is None:
        hess = None if callable(hessp) else so.BFGS()
    if not callable(grad) and grad not in _FD:
        raise ValueError(f"`grad` must be either callable or one of {_FD}.")
    if hess is not None and not (callable(hess) or hess in _FD or isinstance(hess, so.HessianUpdateStrategy)):
        raise ValueError(f"`hess` must be either callable, HessianUpdateStrategy or one of {_FD}.")
    if grad in _FD and hess in _FD:
        raise ValueError("Whenever the gradient is estimated via finite-differences, we require the Hessian to be "
                         "estimated using one of the quasi-Newton strategies.")
    keep = np.zeros(n, dtype=bool)
    if bounds is None:
        lb, ub, fd_bounds = np.full(n, -np.inf), np.full(n, np.inf), (-np.inf, np.inf)
    else:
        lb, ub = (np.array(b, dtype=float) for b in (bounds.lb, bounds.ub))
        keep = np.resize(bounds.keep_feasible, n)
        fd_bounds = np.where(keep, lb, -np.inf), np.where(keep, ub, np.inf)
        if not callable(grad) and np.any((x0 < fd_bounds[0]) | (x0 > fd_bounds[1])):
            raise ValueError("`x0` violates bound constraints.")
        kept = keep & (lb != ub)
        if np.any(x0[kept] < lb[kept]) or np.any(x0[kept] > ub[kept]):
            raise ValueError("`x0` is infeasible with respect to some inequality constraint with `keep_feasible` "
                             "set to True.")
    if np.any(np.isnan(lb)) or np.any(np.isnan(ub)):
        raise ValueError("trust-constr: a bound is NaN")
    if workers is not None and not callable(workers) and workers in (1, False):
        workers = None
    objective = _Objective(fun, x0, args, grad, hess, hessp, finite_diff_rel_step, fd_bounds, workers)
    first = objective.value(x0)
    cons = [_Constraint(c, x0, sparse_jacobian, fd_bounds, workers) for c in constraints]
    many = sum(c.sparse for c in cons)
    if 0 < many < len(cons):
        raise ValueError("All constraints must have the same kind of the Jacobian --- either all sparse or all dense. "
                         "You can set the sparsity globally by setting `sparse_jacobian` to either True of False.")
    if cons:
        sparse_jacobian = many > 0
    offsets = np.concatenate([[0], np.cumsum([c.m for c in cons])]).astype(int)
    cl = np.concatenate([np.zeros(0)] + [c.lb for c in cons])
    cu = np.concatenate([np.zeros(0)] + [c.ub for c in cons])
    if np.any(np.isnan(cl)) or np.any(np.isnan(cu)):
        raise ValueError("trust-constr: a constraint's bound is NaN")
    lo, hi, clo, chi = _side(lb, True), _side(ub, False), _side(cl, True), _side(cu, False)
    sides = lo, hi, clo, chi  # (as they were given: `face` may put others in their place for the kernel)
    nonlinear = [(i, c) for i, c in enumerate(cons) if not c.linear]
    inequalities = bool(np.any(cl != cu)) or bounds is not None and bool(np.any(lb != ub))

    # how the Hessian is had: a function for every part, or first derivatives for every part, or their changes along the way
    rough = [hess] + [c.con.hess for _, c in nonlinear]
    exact = (callable(hess) or hess is None) and all(callable(h) for h in rough[1:])
    if exact:
        mode, H = _EXACT, _Hessian(objective, nonlinear, offsets, x0)
    else:
        given = callable(grad) and all(callable(c.con.jac) for _, c in nonlinear)
        updated = any(isinstance(h, so.HessianUpdateStrategy) for h in rough)
        mode, H = (_DIFFERENCES if given and not updated else _BFGS), None
    # (the rows with keep_feasible, but not those whose sides are one to the kernel)
    hard = np.concatenate([c.kept for c in cons]) & ~_one(clo, chi) if any(c.kept.any() for c in cons) else None
    if hard is not None and not hard.any():
        hard = None
    # (the kernel takes the differences of all constraints or of none; where none is a function there are none to take, and it
    # wants the Jacobian that is known)
    by_kernel = bool(nonlinear) and all(c.plain for _, c in nonlinear) and hard is None

    start = time.time()
    enough, go_on = np.ones(1), np.zeros(1)
    told, count, kept = 0, 0, (np.zeros(offsets[-1]), np.zeros(n))
    last_nit, before = 0, 0  # (before: the iterations of a first run, where there is a second one)
    if callback is not None or verbose >= 2:
        objective.seen = {}
    if verbose >= 2:
        _row(("niter", "f evals", "CG iter", "obj func", "tr radius", "opt", "c viol"), _WIDTHS)
        _row(["-" * w for w in _WIDTHS], _WIDTHS)

    def violation(x):
        v = [np.maximum(lb - x, x - ub)]
        for c in cons:
            f = c.values(x)
            v.append(np.maximum(c.lb - f, f - c.ub))
        # (NaN if one of them is)
        return np.float64(np.max(np.concatenate(v), initial=0))

    def counts(nit):
        return dict(nit=nit, nfev=objective.nfev, njev=objective.njev, nhev=objective.nhev, cg_niter=0, cg_stop_cond=0,
                    constr_nfev=[c.nfev for c in cons] + [0] * (bounds is not None),
                    constr_njev=[c.njev for c in cons] + [0] * (bounds is not None),
                    constr_nhev=[c.nhev for c in cons] + [0] * (bounds is not None),
                    method="interior_point_filter", tr_radius=np.nan, constr_penalty=np.nan, niter=nit)

    def watch(X):
        nonlocal told, count, last_nit, kept
        count += 1
        if count <= told:
            return go_on  # (a run made again with more room: this step was told before)
        x, (it, error, mu), rest = X[0, :n].copy(), X[0, n:n + 3].tolist(), X[0, n + 3:].copy()
        if callback is not None and not rest.size:
            vals = np.concatenate([np.zeros(0)] + [c.entries(x) for c in cons])  # (_Wider: the run is made again, and this step told then)
        told = count
        f = objective.seen.get(x.tobytes())
        if f is None:
            f = objective.value(x)
        objective.seen = {x.tobytes(): f}
        last_nit = before + int(it) + 1
        state = so.OptimizeResult(counts(last_nit), x=x, fun=np.float64(f), optimality=np.float64(error),
                                  constr=[np.copy(c.values(x)) for c in cons] + [np.copy(x)] * (bounds is not None),
                                  constr_violation=violation(x), execution_time=time.time() - start, status=None)
        if inequalities:
            state.barrier_parameter, state.barrier_tolerance = mu, np.nan
        if verbose >= 2:
            _row((last_nit, objective.nfev, 0, f"{f:+.4e}", "nan", f"{error:.2e}", f"{state.constr_violation:.2e}"), _WIDTHS)
        if callback is None:
            return go_on
        if rest.size:
            y, z, g, vals = np.split(rest, np.cumsum([offsets[-1], n, n]))
            mend(x, y, z, g, vals)
            kept = y, z
        else:
            # (on the way back to the constraints the method has no multipliers of the problem: the last ones it had)
            (y, z), g = kept, objective.gradient(x)
        state.update(slopes(y, z, g, vals))
        state.optimality = np.float64(np.max(np.abs(state.lagrangian_grad), initial=0))
        try:
            return enough if callback(state) else go_on
        except StopIteration:
            return enough

    functions = (lambda X: np.array([objective.value(X[0])]),
                 lambda X: objective.gradient(X[0]),
                 lambda X: _numbers(np.concatenate([c.values(X[0]) for c in cons])),
                 lambda X: _numbers(np.concatenate([c.entries(X[0]) for c in cons])),
                 H, watch)

    def again():
        nonlocal count
        count = 0

    def inside(near):
        """A point strictly within the bounds and the rows of `hard`, from which the kernel starts then: x0 moved off the bounds, by
        1e-2 of their size where `near` is 1.  If that isn't well within the rows, linear programs give the way into both, each within a
        region that grows and shrinks with their success (sequential linear programming: Nocedal and Wright, Numerical Optimization,
        2006, section 18.5).  None if there is no such point (or none is found, where the rows aren't linear).
        After `face` the way starts at its point and stays in its equations."""
        loose = ~_one(lo, hi)
        with np.errstate(invalid="ignore"):
            off = [np.where(np.isfinite(side), 1e-2 * np.minimum(np.maximum(1, np.abs(side)), hi - lo), 0) for side in (lo, hi)]
        rows = lambda x: np.concatenate([c.values(x) for c in cons])[hard]
        gap = lambda v: np.minimum(v - clo[hard], chi[hard] - v)
        x = np.where(loose, np.clip(x0, lo, hi), lo) if flat is None else flat[0]

        def slopes_at(x):
            r, k, v = entries_at(x)
            use = hard[r]
            return (np.cumsum(hard) - 1)[r[use]], k[use], v[use]
        r, k, v = slopes_at(x)
        size = np.minimum(np.bincount(r, np.abs(v) * np.maximum(1, np.abs(x[k])), minlength=int(hard.sum())), chi[hard] - clo[hard])
        if flat is None:
            start = np.where(loose, np.clip(x, lo + near * off[0], hi - near * off[1]), lo)
            if np.all(gap(rows(start)) >= 1e-6 * near * size) and np.all(gap(rows(start)) > 0):
                return start
        from scipy.sparse import coo_array
        # (a curved row may be level at x only)
        size = np.where((size == 0) & ~np.concatenate([np.full(c.m, c.linear) for c in cons])[hard], np.minimum(1, chi[hard] - clo[hard]), size)
        some = size > 0
        up, down = (np.nonzero(b & some)[0] for b in (np.isfinite(chi[hard]), np.isfinite(clo[hard])))
        low, high = (np.nonzero(np.isfinite(side) & loose)[0] for side in (lo, hi))
        total, bounded = up.size + down.size, low.size + high.size
        at_up, at_down = np.full(size.size, -1), np.full(size.size, -1)
        at_up[up], at_down[down] = np.arange(up.size), up.size + np.arange(down.size)
        shares = np.concatenate([1e-2 * size[up], 1e-2 * size[down], off[0][low], off[1][high]])

        def gaps(x):
            now = rows(x)
            return np.concatenate([chi[hard][up] - now[up], now[down] - clo[hard][down], x[low] - lo[low], hi[high] - x[high]])

        def least(x):
            """the smallest gap in its share: what the way is to raise above 0"""
            v = np.min(gaps(x) / shares, initial=1.0)
            return v if v == v else -np.inf
        flat_rows = {} if flat is None or not flat[1].shape[0] else dict(
            A_eq=coo_array((flat[1].data, (flat[1].row, flat[1].col)), shape=(flat[1].shape[0], n + 1)).tocsr(), b_eq=np.zeros(flat[1].shape[0]))
        reach = 0.1
        while reach > 1e-9:
            # the most s with each row and each bound at least s times its share away, within `reach` of x's size; s < 0 is still outside
            a, b = at_up[r] >= 0, at_down[r] >= 0
            A = coo_array((np.concatenate([v[a], -v[b], -np.ones(low.size), np.ones(high.size), shares]),
                           (np.concatenate([at_up[r[a]], at_down[r[b]], np.arange(total, total + bounded), np.arange(total + bounded)]),
                            np.concatenate([k[a], k[b], low, high, np.full(total + bounded, n)]))),
                          shape=(total + bounded, n + 1)).tocsr()
            room = np.where(loose, reach * np.maximum(1, np.abs(x)), 0)
            down_to, up_to = np.maximum(-room, np.where(loose, lo - x, 0)), np.minimum(room, np.where(loose, hi - x, 0))
            now = least(x)
            if now == -np.inf:
                return None
            way = so.linprog(np.append(np.zeros(n), -1.0), A, gaps(x), bounds=np.stack([np.append(down_to, -np.inf), np.append(up_to, 1)], 1), **flat_rows)
            if way.x is None:
                return None
            d, s = way.x[:n], way.x[n]
            if s > 0:
                for t in [near * 0.5 ** e for e in range(40)] + ([1.0] if near < 1 else []):
                    y = np.where(loose, x + t * d, lo)
                    g = gap(rows(y))
                    if np.all(((lo < y) & (y < hi))[loose]) and np.all(g > 0) and np.all(g > 1e-3 * t * s * 1e-2 * size):
                        return y
            if not s > now + 1e-9 * max(1.0, abs(now)):
                return None  # (as far inside as the slopes at x lead)
            y = np.where(loose, np.clip(x + d, lo, hi), lo)
            if least(y) > now + 0.1 * (s - now):
                x, reach = y, 4 * reach
                r, k, v = slopes_at(x)
            else:
                reach /= 4
        return None

    def entries_at(x):
        """the Jacobian: its rows, columns and entries"""
        parts = [c.all_entries(x) for c in cons]
        return tuple(np.concatenate([np.zeros(0, t)] + p) for t, p in ((int, [r + offsets[i] for i, (r, _, _) in enumerate(parts)]),
                                                                       (int, [k for _, k, _ in parts]), (float, [v for _, _, v in parts])))

    def face():
        """For bounds and linear rows with keep_feasible that leave no point strictly inside: x >= 1 and x <= 1, or x + y <= 0 with both
        from 0.  Some of these sides are then met with equality by every point allowed.  One linear program finds all of them (Freund,
        Roundy and Todd, Identifying the set of always-active constraints in a system of linear inequalities by a single linear program,
        MIT Sloan working paper 1674-85, 1985): the most sum of t with a x + t <= b h, 0 <= t <= 1 and h >= 1, where t = 0 says
        "always equal", and x / h is a point with all others strictly inside.  Such a bound fixes its variable for the kernel, and such a
        row becomes an equation, met from the start on.  True if there are some, None if no point is allowed at all."""
        nonlocal lo, hi, clo, chi, hard, flat
        from scipy.sparse import coo_array
        straight = np.concatenate([np.full(c.m, c.linear) for c in cons]) & hard
        loose = ~_one(lo, hi)
        x = np.where(loose, np.clip(x0, lo, hi), lo)
        r, k, v = entries_at(x)
        use = straight[r] & (v != 0)
        r, k, v = r[use], k[use], v[use]
        now = np.concatenate([c.values(x) for c in cons])
        size = np.bincount(r, np.abs(v) * np.maximum(1, np.abs(x[k])), minlength=now.size)
        size[size == 0] = 1
        up, down = np.nonzero(straight & np.isfinite(chi))[0], np.nonzero(straight & np.isfinite(clo))[0]
        low, high = np.nonzero(loose & np.isfinite(lo))[0], np.nonzero(loose & np.isfinite(hi))[0]
        ends = np.cumsum([up.size, down.size, low.size, high.size])
        many = int(ends[-1])
        at_up, at_down = np.full(now.size, -1), np.full(now.size, -1)
        at_up[up], at_down[down] = np.arange(up.size), up.size + np.arange(down.size)
        a, b = (at_up[r] >= 0) & loose[k], (at_down[r] >= 0) & loose[k]
        gaps = np.concatenate([chi[up] - now[up], now[down] - clo[down], x[low] - lo[low], hi[high] - x[high]])
        shares = np.concatenate([size[up], size[down], np.maximum(1, np.abs(lo[low])), np.maximum(1, np.abs(hi[high]))])
        every = np.arange(many)
        # (the unknowns: the way d from x, h, and t; each row in its share)
        A = coo_array((np.concatenate([v[a], -v[b], -np.ones(low.size), np.ones(high.size), -gaps, shares]) / shares[np.concatenate([at_up[r[a]], at_down[r[b]], every[ends[1]:], every, every])],
                       (np.concatenate([at_up[r[a]], at_down[r[b]], every[ends[1]:], every, every]),
                        np.concatenate([k[a], k[b], low, high, np.full(many, n), n + 1 + every]))), shape=(many, n + 1 + many)).tocsr()
        free = np.where(loose, np.inf, 0)
        got = so.linprog(np.concatenate([np.zeros(n + 1), -np.ones(many)]), A, np.zeros(many),
                         bounds=np.stack([np.concatenate([-free, [1], np.zeros(many)]), np.concatenate([free, [1e6], np.ones(many)])], 1))
        if got.x is None:
            return None if got.status == 2 else False
        always = got.x[n + 1:] <= 1e-3
        if not always.any():
            return False
        y = x + got.x[:n] / got.x[n]
        in_up, in_down, in_low, in_high = np.split(always, ends[:-1])
        lo, hi, clo, chi, hard = (np.copy(w) for w in (lo, hi, clo, chi, hard))
        hi[low[in_low]] = lo[low[in_low]]
        lo[high[in_high]] = hi[high[in_high]]
        clo[up[in_up]] = chi[up[in_up]]
        chi[down[in_down]] = clo[down[in_down]]
        equal = np.zeros(now.size, bool)
        equal[up[in_up]] = equal[down[in_down]] = True
        hard &= ~equal
        loose = ~_one(lo, hi)
        y = np.where(loose, np.clip(y, lo, hi), lo)
        # the equations that aren't consequences of others: those are left out, as the ones that have fixed variables only
        numbers, base = [], np.zeros((0, n))
        E = np.zeros((int(equal.sum()), n))
        E[(np.cumsum(equal) - 1)[r[equal[r]]], k[equal[r]]] = v[equal[r]]
        E[:, ~loose] = 0
        for i, e in zip(np.nonzero(equal)[0].tolist(), E):
            long = np.sqrt(e @ e)
            if long:
                e = e / long
                for _ in range(2):
                    e = e - (base @ e) @ base
            if not long or np.sqrt(e @ e) <= 1e-10:
                clo[i], chi[i] = -np.inf, np.inf
                continue
            base = np.vstack([base, e / np.sqrt(e @ e)])
            numbers.append(i)
        if numbers:
            # (the linear program's rounding off: the nearest point of the equations)
            M = E[np.searchsorted(np.nonzero(equal)[0], numbers)]
            for _ in range(2):
                off = clo[numbers] - np.concatenate([c.values(y) for c in cons])[numbers]
                y = np.where(loose, np.clip(y + np.linalg.lstsq(M, off, rcond=None)[0], lo, hi), lo)
        else:
            M = np.zeros((0, n))
        flat = y, coo_array(M)
        if not hard.any():
            hard = None
        return True

    def solve(x0, mu, push, most):
        rows, cols, known, vals, at = [], [], [], [], 0
        for i, c in enumerate(cons):
            r, k = c.pattern()
            rows.append(r + offsets[i])
            cols.append(k)
            if c.linear:
                known.append(np.arange(at, at + r.size))
                vals.append(c.vals)
            at += r.size
        join = lambda parts: np.concatenate(parts) if parts else np.zeros(0)
        hr, hc = (None, None) if H is None else map(_whole, H.pattern())
        # (a tolerance of 0 can't be met: as small as rounding lets it be)
        tight, near = max(float(gtol), 1e-16), max(float(barrier_tol), 1e-16)
        return _run("interior_filter",
                    (_numbers(x0), lo, hi, clo, chi, _whole(join(rows)), _whole(join(cols)), _whole(join(known)),
                     _numbers(join(vals)), hr, hc, None if hard is None else _whole(hard)),
                    (min(tight, near), tight, tight, near, max(0, most), max(0.0, float(xtol)), mu, push, mode, not objective.plain, bool(cons) and not by_kernel,
                     objective.seen is not None),
                    functions, again)

    def mend(x, y, z, g, vals):
        """The derivatives, in place, by a variable that its bounds fix: the kernel, which stays within them, takes no differences there.
        With keep_feasible no function may be asked outside either: they are given as 0, as SciPy does."""
        if not (np.any(np.isnan(z)) or np.any(np.isnan(g)) or np.any(np.isnan(vals))):
            return
        for j in np.nonzero(lo == hi)[0]:
            if keep[j]:
                g[j] = 0 if np.isnan(g[j]) else g[j]
                at = 0
                for i, c in enumerate(cons):
                    rows, cols = c.pattern()
                    here = at + np.nonzero(cols == j)[0]
                    vals[here[np.isnan(vals[here])]] = 0
                    at += rows.size
                z[j] = g[j] - pull(j, y, vals)
                continue
            h = 6e-6 * max(1.0, abs(x[j]))
            a, b = np.copy(x), np.copy(x)
            a[j], b[j] = x[j] - h, x[j] + h
            if objective.plain:
                g[j] = (objective.raw(b) - objective.raw(a)) / (b[j] - a[j])
                objective.nfev += 2
            at = 0
            for c in cons:
                rows, cols = c.pattern()
                if not c.linear and by_kernel:
                    d = (c.values(b) - c.values(a)) / (b[j] - a[j])
                    here = np.nonzero(cols == j)[0]
                    vals[at + here] = d[rows[here]]
                at += rows.size
            z[j] = g[j] - pull(j, y, vals)

    def pull(j, y, vals):
        """the constraints' part of the Lagrangian's derivative by x_j"""
        total, at = 0.0, 0
        for i, c in enumerate(cons):
            rows, cols = c.pattern()
            here = cols == j
            total += np.dot(vals[at:at + rows.size][here], y[offsets[i] + rows[here]])
            at += rows.size
        return total

    def slopes(y, z, g, vals):
        """the derivatives at a point, with the multipliers in SciPy's signs"""
        v, J, at = [], [], 0
        for i, c in enumerate(cons):
            k = c.pattern()[0].size
            J.append(c.matrix(vals[at:at + k]))
            v.append(0.0 - y[offsets[i]:offsets[i + 1]])
            at += k
        lagrangian = np.copy(g)
        for a, b in zip(J, v):
            lagrangian += a.T.dot(b)
        if bounds is not None:
            v.append(0.0 - z)
            lagrangian += v[-1]
            if sparse_jacobian is None or sparse_jacobian:
                from scipy.sparse import eye_array
                J.append(eye_array(n, format="csr"))
            else:
                J.append(np.eye(n))
        return dict(grad=g, lagrangian_grad=lagrangian, jac=J, v=v)

    def ended(x, f, status, message, nit, g, vals, y, z, mu):
        """the result"""
        d = slopes(y, z, g, vals)
        r = so.OptimizeResult(counts(nit), fun=np.float64(f), grad=g, lagrangian_grad=d["lagrangian_grad"],
                              constr=[np.copy(c.values(x)) for c in cons] + [np.copy(x)] * (bounds is not None), jac=d["jac"], v=d["v"], x=x,
                              optimality=np.float64(np.max(np.abs(d["lagrangian_grad"]), initial=0)), constr_violation=violation(x),
                              execution_time=time.time() - start)
        r.update(counts(nit))
        if status in (1, 2) and not r.constr_violation <= max(float(gtol), 1e-16):
            status, message = 4, None  # (no success outside, whatever led here)
        if inequalities:
            r.barrier_parameter, r.barrier_tolerance = mu, np.nan
        r.status, r.success, r.message = status, status in (1, 2) and message is None, message or _MESSAGES[status]
        if verbose >= 2:
            print()
        if verbose >= 1:
            print(r.message)
            print(f"Number of iterations: {r.nit}, function evaluations: {r.nfev}, CG iterations: {r.cg_niter}, "
                  f"optimality: {r.optimality:.2e}, constraint violation: {r.constr_violation:.2e}, "
                  f"execution time: {r.execution_time:4.2} s.")
        return r

    def nothing(status, message):
        """no step was made"""
        g = np.full(n, np.nan)
        total = sum(c.pattern()[0].size for c in cons)
        return ended(np.copy(x0), first, status, message, 0, g, np.full(total, np.nan), np.zeros(offsets[-1]), np.zeros(n),
                     float(initial_barrier_parameter))

    if np.any(cl > cu) or np.any(cl == np.inf) or np.any(cu == -np.inf) or np.any(lb == np.inf) or np.any(ub == -np.inf):
        return nothing(4, _MESSAGES[4] + ": no point is within a constraint's bounds")
    if not np.all(np.isfinite(x0)):
        return nothing(0, "x0 is not finite.")
    def attempt(mu, near, most):
        """the kernel's answer, or the result where there is none, or None if it has nowhere to start"""
        begin = inside(near) if hard is not None else x0 if flat is None else flat[0]
        if begin is None:
            return None
        push = 1e-2 * near
        if flat is not None:
            # (the kernel's own way off the bounds would leave the equations)
            loose = ~_one(lo, hi)
            for side, away in ((lo, begin - lo), (hi, hi - begin)):
                use = loose & np.isfinite(side)
                push = min(push, 0.5 * float(np.min(away[use] / np.minimum(np.maximum(1, np.abs(side)), hi - lo)[use], initial=1)))
        while True:
            try:
                got = solve(begin, mu, push, most)
                break
            except _Wider:
                again()
        if type(got) is int:
            if got == _BAD_INPUT:
                raise ValueError("trust-constr: a bound or an option is out of range")
            what = {-12: "objective function", -13: "constraint", -14: "gradient", -15: "Jacobian of the constraints"}[got]
            return nothing(0, f"The {what} is not finite at the start.")
        return got

    flat = None  # (what `face` finds: a point, and the equations it is to stay in)

    def worse(got):
        """whether x0 is feasible and better.  (An x0 a little outside, by v0, may have a smaller f for that)"""
        x, _, y, z, _, _, numbers = got
        if numbers[0] == 0 and numbers[1] <= first:
            return False
        v0 = violation(x0)
        if not (v0 <= gtol and first == first):
            return False
        return not violation(x) <= max(gtol, v0) or not numbers[1] <= first + v0 * float(np.sum(np.abs(y)) + np.nansum(np.abs(z)))

    def conditions(x, f, y, g, vals):
        """Whether multipliers exist with which the first-order conditions hold at x: the slopes to gtol and each multiplier times the
        distance from its side to barrier_tol (1), or both nearly, beside the gradient and f (2), or not (0); and the multipliers.
        Those of the kernel, `y`, may be of no use: where a single point is allowed they grow without end."""
        lo, hi, clo, chi = sides
        if not (np.all(np.isfinite(g)) and np.all(np.isfinite(vals))):
            return 0, y, None
        parts = [c.pattern() for c in cons]
        rows = np.concatenate([np.zeros(0, int)] + [p[0] + offsets[i] for i, p in enumerate(parts)])
        cols = np.concatenate([np.zeros(0, int)] + [p[1] for p in parts])
        c, big = np.concatenate([np.zeros(0)] + [c.values(x) for c in cons]), float(np.max(np.abs(g), initial=0))

        def most(e, v, lower, upper):
            """the least and the largest multiplier with product at most e"""
            with np.errstate(divide="ignore", over="ignore"):
                low, high = (np.where(d <= 0, np.inf, e / np.maximum(d, 0)) for d in (upper - v, v - lower))
            both = _one(lower, upper)
            return np.where(both, -np.inf, -low), np.where(both, np.inf, high)
        loose = max(1e-6, float(xtol))
        for level, slope, product in ((1, float(gtol), float(barrier_tol)), (2, loose * max(1.0, big), loose * max(1.0, abs(f)))):
            (ylo, yhi), (zlo, zhi) = most(product, c, clo, chi), most(product, x, lo, hi)
            for way in (lambda: y, lambda: 0 * y, lambda: multipliers(rows, cols, vals, g / (big or 1), ylo / (big or 1), yhi / (big or 1), zlo / (big or 1), zhi / (big or 1)) * big):
                w = np.clip(way(), ylo, yhi)
                rest = g - np.bincount(cols, vals * w[rows], minlength=n)
                z = np.clip(rest, zlo, zhi)
                if np.all(np.abs(rest - z) <= slope):
                    return level, w, z
        return 0, y, None

    def multipliers(rows, cols, vals, g, ylo, yhi, zlo, zhi):
        """y within its limits with the least s where zlo - s <= g - J'y <= zhi + s: a linear program"""
        from scipy.sparse import coo_array
        m = ylo.size
        a, b = np.isfinite(zhi), np.isfinite(zlo)
        if not m or not (a.any() or b.any()):
            return np.zeros(m)
        in_a, in_b = a[cols], b[cols]
        at_a, at_b = np.cumsum(a) - 1, a.sum() + np.cumsum(b) - 1
        total = int(a.sum() + b.sum())
        A = coo_array((np.concatenate([-vals[in_a], vals[in_b], -np.ones(total)]),
                       (np.concatenate([at_a[cols[in_a]], at_b[cols[in_b]], np.arange(total)]),
                        np.concatenate([rows[in_a], rows[in_b], np.full(total, m)]))), shape=(total, m + 1)).tocsr()
        # (after `face` a row and its negative may both be there, whose multipliers count by their difference only: small ones then)
        small = np.zeros(m) if flat is None else 1e-6 * np.where(np.isfinite(ylo), 1.0, np.where(np.isfinite(yhi), -1.0, 0.0))
        small = np.where(np.abs(ylo) > np.abs(yhi), -np.abs(small), small)
        got = so.linprog(np.append(small, 1.0), A, np.concatenate([(zhi - g)[a], (g - zlo)[b]]),
                         bounds=np.stack([np.append(ylo, 0), np.append(yhi, np.inf)], 1))
        return np.zeros(m) if got.x is None else got.x[:m]

    def instead(got):
        """the answer with x0 in its place, and which conditions hold there: none where x0 isn't allowed itself"""
        g, vals = objective.gradient(x0), entries_at(x0)[2]
        level, y, z = conditions(x0, first, got[2], g, vals) if violation(x0) <= gtol else (0, None, None)
        if not level:
            y, z = np.zeros(offsets[-1]), np.zeros(n)
        numbers = np.copy(got[6])
        numbers[1] = first
        return (np.copy(x0), None, y, z, g, vals, numbers), level

    message, level = None, 0
    got = attempt(float(initial_barrier_parameter), 1.0, maxiter - 1)
    if got is None:
        # (x0 is the only point, or nearly: it may well be the answer)
        at, level = instead((None, None, np.zeros(offsets[-1]), None, None, None, np.array([7, first, 0, 0, 0, float(initial_barrier_parameter), 0, -1])))
        if not level:
            found = face()
            if found is None:
                return nothing(4, _MESSAGES[4] + ": no point is within the bounds and the constraints with `keep_feasible`")
            got = attempt(float(initial_barrier_parameter), 1.0, maxiter - 1) if found else None
            if got is None and hard is not None and violation(x0) > gtol:
                # (a curved row that leaves one point, x^2 <= 1 beside x >= 1: with half the tolerance as room)
                clo, chi = clo - 0.5 * gtol * hard, chi + 0.5 * gtol * hard
                got = attempt(float(initial_barrier_parameter), 1.0, maxiter - 1)
    if got is not None and not isinstance(got, tuple):
        return got
    if got is None:
        got = at
        if not level:
            message = "No point strictly within the bounds and the constraints with `keep_feasible` was found."
    elif worse(got):
        # (an exact minimum as start; or the way led to another minimum, or nowhere: then once more, and closer to x0)
        at, level = instead(got)
        left = maxiter - 1 - int(got[6][7])
        if not level and got[6][0] != 6 and left > 0:
            before, told = last_nit if objective.seen is not None else int(got[6][7]) + 1, 0
            again()
            second = attempt(min(1e-6, float(initial_barrier_parameter)), 1e-6, left)
            if isinstance(second, tuple):
                got = second
            if worse(got):
                at, level = instead(got)
        if level or worse(got):
            got = at
            if not level and got[6][0] not in (4, 5, 6):
                message = "x0 is returned: no better point was found, and the first-order conditions don't hold there to the tolerance."
    x, _, y, z, g, vals, numbers = got
    how, f, _, _, _, mu, _, iterations = numbers.tolist()
    if how != 6:
        last_nit = before + int(iterations) + 1

    if vals.size != sum(c.pattern()[0].size for c in cons):
        vals = entries_at(x)[2]  # (a sparse Jacobian has got an entry since then)
    mend(x, y, z, g, vals)
    if how == 6:
        status, message = 3, None
    elif level:
        status = level
    elif message is not None:
        status = 0
    elif how == 0:
        status = 1
    elif how in (4, 5):
        status = 0
    elif how in (2, 3):
        status, message = 0, "The iterates or the objective function run to infinity: the problem looks unbounded."
    elif not violation(x) <= gtol:
        status = 4
    else:
        # (as far as rounding and xtol let it come: a success only where the first-order conditions hold, at least nearly)
        level, w, v = conditions(x, f, y, g, vals) if how == 7 else (0, y, None)
        if level:
            status, y, z = level, w, v
        else:
            status, message = 2, "No further progress is possible, and the first-order conditions don't hold to the tolerance."
    if flat is not None and not level and status == 1:
        # (the multipliers beside the sides that were given)
        level, w, v = conditions(x, f, y, g, vals)
        if level:
            y, z = w, v
    return ended(x, f, status, message, last_nit, g, vals, y, z, mu)


_WIDTHS = (7, 7, 7, 13, 10, 10, 10)


def _row(cells, widths):
    print("|" + "|".join(f"{c:^{w}}" for c, w in zip(cells, widths)) + "|")
