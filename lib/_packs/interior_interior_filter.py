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
        """the Jacobian's entries in the pattern's order"""
        if self.linear:
            return self.vals
        J = self.jacobian(x)
        if self.places is None:
            return _full(J, self.n).reshape(-1)
        if not _sparse(J):
            return J[self.pattern()]
        return self.places.values(J)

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


def _minimize_trustregion_constr(fun, x0, args, grad, hess, hessp, bounds, constraints, xtol=1e-8, gtol=1e-8,
                                 barrier_tol=1e-8, sparse_jacobian=None, callback=None, maxiter=1000, verbose=0,
                                 finite_diff_rel_step=None, initial_constr_penalty=1.0, initial_tr_radius=1.0,
                                 initial_barrier_parameter=0.1, initial_barrier_tolerance=0.1,
                                 factorization_method=None, disp=False, workers=None):
    """minimize(method='trust-constr').  Where it is not SciPy's: the method (an interior point method with a filter line
    search), so the iterates and all counts; bounds are kept throughout, whatever `keep_feasible` says, and the start is
    moved inside them; a constraint with `keep_feasible` holds at every iterate (it may be computed beyond, as in SciPy);
    differences are of three points; the start's radius, penalty and barrier tolerance and
    `factorization_method` have no meaning and are ignored, and the result's `tr_radius`, `constr_penalty` and
    `barrier_tolerance` are NaN.  success is True only at a point that meets the first-order conditions.  While the method
    is on its way back to the constraints it has no multipliers: a callback's state then holds the last ones it had.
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
    # The rows with keep_feasible: a point that breaks one is none to go to.  Its values are NaN for the kernel, which then takes a
    # shorter step.  So the differences, which may look beyond, are taken here, and the sides are a little inside: the
    # kernel itself allows 1e-10.
    hard = np.concatenate([c.kept for c in cons]) if any(c.kept.any() for c in cons) else None
    if hard is not None:
        inside = np.where(hard, 2e-10 * np.maximum(1, np.maximum(np.where(np.isfinite(clo), np.abs(clo), 0), np.where(np.isfinite(chi), np.abs(chi), 0))), 0)
        inside[chi - clo <= 8 * inside] = 0
        clo, chi = clo + inside, chi - inside
    begun = False

    def constrained(X):
        nonlocal begun
        v = np.concatenate([c.values(X[0]) for c in cons])
        if hard is not None and begun:
            v[hard & ((v < cl) | (v > cu))] = np.nan
        begun = True
        return _numbers(v)
    # (the kernel takes the differences of all constraints or of none)
    by_kernel = all(c.plain for _, c in nonlinear) and hard is None

    start = time.time()
    enough, go_on = np.ones(1), np.zeros(1)
    told, count, kept = 0, 0, (np.zeros(offsets[-1]), np.zeros(n))
    last_nit = 0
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
        told = count
        x, (it, error, mu), rest = X[0, :n].copy(), X[0, n:n + 3].tolist(), X[0, n + 3:].copy()
        f = objective.seen.get(x.tobytes())
        if f is None:
            f = objective.value(x)
        objective.seen = {x.tobytes(): f}
        last_nit = int(it) + 1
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
            vals = np.concatenate([np.zeros(0)] + [c.entries(x) for c in cons])
        state.update(slopes(y, z, g, vals))
        state.optimality = np.float64(np.max(np.abs(state.lagrangian_grad), initial=0))
        try:
            return enough if callback(state) else go_on
        except StopIteration:
            return enough

    functions = (lambda X: np.array([objective.value(X[0])]),
                 lambda X: objective.gradient(X[0]),
                 constrained,
                 lambda X: _numbers(np.concatenate([c.entries(X[0]) for c in cons])),
                 H, watch)

    def again():
        nonlocal count, begun
        count, begun = 0, False

    def solve():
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
                     _numbers(join(vals)), hr, hc),
                    (min(tight, near), tight, tight, near, max(0, maxiter - 1), max(0.0, float(xtol)),
                     float(initial_barrier_parameter), mode, not objective.plain, bool(cons) and not by_kernel,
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
    while True:
        try:
            got = solve()
            break
        except _Wider:
            again()
    if type(got) is int:
        if got == _BAD_INPUT:
            raise ValueError("trust-constr: a bound or an option is out of range")
        what = {-12: "objective function", -13: "constraint", -14: "gradient", -15: "Jacobian of the constraints"}[got]
        return nothing(0, f"The {what} is not finite at the start.")
    x, _, y, z, g, vals, numbers = got
    how, f, _, dual, compl, mu, step, iterations = numbers.tolist()
    if how != 6:
        last_nit = int(iterations) + 1

    mend(x, y, z, g, vals)
    message = None
    if how == 0:
        status = 1
    elif how in (4, 5):
        status = 0
    elif how == 6:
        status = 3
    elif how in (2, 3):
        status, message = 0, "The iterates or the objective function run to infinity: the problem looks unbounded."
    elif not violation(x) <= gtol:
        status = 4
    else:
        # (as far as rounding and xtol let it come: a success only where the first-order conditions hold nearly)
        loose = max(1e-6, float(xtol)) * max(1.0, float(np.max(np.abs(g), initial=0)))
        status = 2
        if not (how == 7 and dual <= loose and compl <= loose):
            message = "No further progress is possible, and the first-order conditions don't hold to the tolerance."
    return ended(x, f, status, message, last_nit, g, vals, y, z, mu)


_WIDTHS = (7, 7, 7, 13, 10, 10, 10)


def _row(cells, widths):
    print("|" + "|".join(f"{c:^{w}}" for c, w in zip(cells, widths)) + "|")
