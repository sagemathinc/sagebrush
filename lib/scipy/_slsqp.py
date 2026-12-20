"""Dense SLSQP. Port of SciPy 1.18.1 _slsqp_py.py and src/slsqp.c,
including the dual least-distance subproblem from src/nnls.c (BSD-3,
see NOTICE.md). Keep the order of evaluations across reverse-communication
returns, in particular the gradient at a line-search exit.
"""
import warnings
import numpy as np
from math import sqrt
from scipy import linalg
from scipy.optimize import (OptimizeResult, _admit, _unsupported, _epsilon,
                            _check_unknown_options, _prepare_scalar_function,
                            _call_callback_maybe_halt, approx_derivative,
                            old_bound_to_new, _lb_dnrm2, _check_reduction)


def _check_clip_x(x, bounds):
    if (x < bounds[0]).any() or (x > bounds[1]).any():
        warnings.warn("Values in x were outside bounds during a "
                      "minimize step, clipping to bounds",
                      RuntimeWarning, stacklevel=3)
        x = np.clip(x, bounds[0], bounds[1])
        return x

    return x


def _minimize_slsqp(func, x0, args=(), jac=None, bounds=None,
                    constraints=(),
                    maxiter=100, ftol=1.0E-6, iprint=1, disp=False,
                    eps=_epsilon, callback=None, finite_diff_rel_step=None,
                    workers=None, **unknown_options):
    _check_unknown_options(unknown_options)
    acc = ftol
    epsilon = eps

    if not disp:
        iprint = 0

    x = x0.astype(float).reshape(-1)
    if np.issubdtype(x0.dtype, np.floating) and x0.dtype != np.float64:
        _unsupported("SLSQP with non-float64 x0")

    if bounds is None or len(bounds) == 0:
        new_bounds = (-np.inf, np.inf)
    else:
        new_bounds = old_bound_to_new(bounds)

    x = np.clip(x, new_bounds[0], new_bounds[1])

    if isinstance(constraints, dict):
        constraints = (constraints, )

    cons = {'eq': (), 'ineq': ()}
    for ic, con in enumerate(constraints):
        try:
            ctype = con['type'].lower()
        except KeyError as e:
            raise KeyError(f'Constraint {ic} has no type defined.') from e
        except TypeError as e:
            raise TypeError('Constraints must be defined using a '
                            'dictionary.') from e
        except AttributeError as e:
            raise TypeError("Constraint's type must be a string.") from e
        else:
            if ctype not in ['eq', 'ineq']:
                raise ValueError(f"Unknown constraint type '{con['type']}'.")

        if 'fun' not in con:
            raise ValueError(f'Constraint {ic} has no function defined.')

        cjac = con.get('jac')
        if cjac is None:
            def cjac_factory(fun):
                def cjac(x, *args):
                    x = _check_clip_x(x, new_bounds)

                    if jac in ['2-point', '3-point', 'cs']:
                        return approx_derivative(fun, x, method=jac, args=args,
                                                 rel_step=finite_diff_rel_step,
                                                 bounds=new_bounds)
                    else:
                        return approx_derivative(fun, x, method='2-point',
                                                 abs_step=epsilon, args=args,
                                                 bounds=new_bounds)

                return cjac
            cjac = cjac_factory(con['fun'])

        cons[ctype] += ({'fun': con['fun'],
                         'jac': cjac,
                         'args': con.get('args', ())}, )

    exit_modes = {-1: "Gradient evaluation required (g & a)",
                   0: "Optimization terminated successfully",
                   1: "Function evaluation required (f & c)",
                   2: "More equality constraints than independent variables",
                   3: "More than 3*n iterations in LSQ subproblem",
                   4: "Inequality constraints incompatible",
                   5: "Singular matrix E in LSQ subproblem",
                   6: "Singular matrix C in LSQ subproblem",
                   7: "Rank-deficient equality constraint subproblem HFTI",
                   8: "Positive directional derivative for linesearch",
                   9: "Iteration limit reached"}

    meq = sum(map(len, [np.atleast_1d(c['fun'](x, *c['args']))
              for c in cons['eq']]))
    mieq = sum(map(len, [np.atleast_1d(c['fun'](x, *c['args']))
               for c in cons['ineq']]))
    m = meq + mieq
    n = len(x)

    _admit(8 * (16*n*n + 10*m*n + 64*n + 32*m), "SLSQP")
    xl = np.broadcast_to(np.asarray(new_bounds[0]), (n,))
    xu = np.broadcast_to(np.asarray(new_bounds[1]), (n,))

    sf = _prepare_scalar_function(func, x, jac=jac, args=args, epsilon=eps,
                                  finite_diff_rel_step=finite_diff_rel_step,
                                  bounds=new_bounds, workers=workers)
    if iprint >= 2:
        print(f"{'NIT':>5} {'FC':>5} {'OBJFUN':>16} {'GNORM':>16}")

    fx = sf.fun(x)
    g = sf.grad(x)
    mult = np.zeros(m)
    C = np.zeros((m, n))
    d = np.zeros(m)
    _eval_con_normals(C, x, cons, m, meq)
    _eval_constraint(d, x, cons, m, meq)

    iter_prev = 0

    solver = _slsqp(x, mult, xl, xu, meq, C, d, abs(acc), int(maxiter))
    next(solver)
    while True:
        mode, iteration = solver.send((fx, g))
        if mode == 1:  # objective and constraint evaluation required
            fx = sf.fun(x)
            _eval_constraint(d, x, cons, m, meq)

        if mode == -1:  # gradient evaluation required
            g = sf.grad(x)
            _eval_con_normals(C, x, cons, m, meq)

        if iteration > iter_prev:
            if callback is not None:
                intermediate_result = OptimizeResult(
                    x=np.copy(x),
                    fun=fx
                )
                if _call_callback_maybe_halt(callback, intermediate_result):
                    break

            if iprint >= 2:
                print(f"{iteration:5d} {sf.nfev:5d} "
                      f"{fx:16.6E} {_lb_dnrm2(n, g):16.6E}")

        if abs(mode) != 1:
            break

        iter_prev = iteration

    if iprint >= 1:
        print(
            exit_modes[mode] + f"    (Exit mode {mode})"
        )
        print("            Current function value:", fx)
        print("            Iterations:", iteration)
        print("            Function evaluations:", sf.nfev)
        print("            Gradient evaluations:", sf.ngev)

    return OptimizeResult(
        x=x, fun=fx, jac=g, nit=iteration, nfev=sf.nfev, njev=sf.ngev,
        status=mode, message=exit_modes[mode],
        success=(mode == 0), multipliers=mult[:m]
    )


def _eval_constraint(d, x, cons: dict, m: int, meq: int):
    if m == 0:
        return

    if meq > 0:
        row = 0
        for con in cons['eq']:
            temp = np.atleast_1d(con['fun'](x, *con['args'])).ravel()
            d[row:row + len(temp)] = temp
            row += len(temp)

    if m > meq:
        row = meq
        for con in cons['ineq']:
            temp = np.atleast_1d(con['fun'](x, *con['args'])).ravel()
            d[row:row + len(temp)] = temp
            row += len(temp)

    return


def _eval_con_normals(C, x, cons: dict, m: int, meq: int):
    if m == 0:
        return

    if meq > 0:
        row = 0
        for con in cons['eq']:
            temp = np.atleast_2d(con['jac'](x, *con['args']))
            C[row:row + temp.shape[0], :] = temp
            row += temp.shape[0]

    if m > meq:
        row = meq
        for con in cons['ineq']:
            temp = np.atleast_2d(con['jac'](x, *con['args']))
            C[row:row + temp.shape[0], :] = temp
            row += temp.shape[0]

    return


def _ldl_update(a, z, sigma):
    # The diagonal holds D, the strict lower triangle holds unit lower L.
    if sigma == 0.0:
        return
    n = len(z)
    t = 1.0 / sigma
    if sigma < 0.0:
        w = z.copy()
        for i in range(n):
            v = w[i]
            t += v*v/a[i, i]
            w[i+1:] -= v*a[i+1:, i]
        if t >= 0.0:
            t = 2.220446049250313e-16 / sigma
        for i in range(n-1, -1, -1):
            u = w[i]
            w[i] = t
            t -= u*u/a[i, i]
    for i in range(n):
        v = z[i]
        delta = v / a[i, i]
        tp = w[i] if sigma < 0.0 else t + delta*v
        alpha = tp / t
        a[i, i] *= alpha
        if i == n-1:
            return
        beta = delta / tp
        col = a[i+1:, i]
        if alpha <= 4.0:
            z[i+1:] -= v*col
            col += beta*z[i+1:]
        else:
            u = col.copy()
            col[:] = (t/tp)*u + beta*z[i+1:]
            z[i+1:] -= v*u
        t = tp


def _transposed_product(column, vector):
    # A single-column transpose product in the SLSQP subproblem uses
    # Haswell GEMV-T. NumPy dispatches a lone row to DDOT instead. Give
    # the existing GEMV loop a broadcast row so the tail stays fused.
    return np.broadcast_to(column, (2, len(column))).dot(vector)[0]


def _positive_pivot(col):
    from _nplinalg import scipy_nrm2
    # NNLS uses DLARFGP. For a single column GEQP3 supplies the same
    # pivot magnitude and, for a nonpositive alpha, the same reflector.
    if col[0] == 0:
        col[0] = -0.0
    (packed, taus), R, _ = linalg.qr(col[:, None], mode='raw', pivoting=True)
    pivot = abs(R[0, 0])
    tau = taus[0]
    v = packed[:, 0]
    v[0] = 1.0
    tail = scipy_nrm2(col[1:])
    if tail <= abs(col[0])*1.1102230246251565e-16:
        _unsupported("SLSQP nearly dependent inequality reflector")
    if col[0] > 0:
        # Change the sign convention without subtracting nearly equal
        # numbers: beta - alpha = ||tail||**2 / (beta + alpha).
        delta = tail * (tail / (col[0] + pivot))
        tau = delta / pivot
        if tau:
            v[1:] = col[1:] * (-1.0 / delta)
    if pivot <= 0 or tau == 0:
        _unsupported("SLSQP degenerate inequality reflector")
    return pivot, tau, v


def _ldp(G, h):
    # NNLS on columns [G[i], h[i]], RHS [0,...,0,1]. Keep the active
    # columns in pivot order, storing each as a row for unit stride.
    m, n = G.shape
    y = np.zeros(m)
    if not np.any(h > 0):
        return np.zeros(n), y
    a = np.column_stack((G, h))
    b = np.zeros(n+1)
    b[n] = 1.0
    order = list(range(m))
    k = 0
    while k < min(n+1, m):
        _check_reduction(b[k:], "SLSQP inequality dual")
        best = 0.0
        for i in range(k, m):
            dual = a[order[i], k:].dot(b[k:])
            if dual > best:
                best, entering = dual, i
        if best == 0.0:
            break
        j = order[entering]
        pivot, tau, v = _positive_pivot(a[j, k:].copy())
        size = _lb_dnrm2(k, a[j])
        if pivot <= 100*(np.nextafter(size, 2*size) - size):
            _unsupported("SLSQP nearly dependent inequality reflector")
        b[k:] -= (tau*_transposed_product(b[k:], v))*v
        if b[k] / pivot <= 0:
            _unsupported("SLSQP rejected inequality reflector")
        order[k], order[entering] = j, order[k]
        a[j, k] = pivot
        for i in order[k+1:]:
            other = a[i, k:]
            other -= (tau*_transposed_product(other, v))*v

        k += 1
        z = b[:k].copy()
        for i in range(k-1, -1, -1):
            j = order[i]
            z[i] /= a[j, i]
            z[:i] -= a[j, :i]*z[i]
            if z[i] <= 0:
                _unsupported("SLSQP active-set deletion (NNLS rotations)")
            y[j] = z[i]
    _check_reduction(y, "SLSQP inequality multipliers")
    fac = 1.0 - h.dot(y)
    if not (1.0 + fac) - 1.0 > 0 or _lb_dnrm2(n+1-k, b[k:]) <= 0.0:
        _unsupported("SLSQP inconsistent linearization (augmented LSQ)")
    fac = 1.0 / fac
    # GEMV-T scales complete groups of four after reduction and the
    # remaining inputs before it. A lone row also needs the fused tail.
    end = m - m % 4
    step = fac*G[:end].T.copy().dot(y[:end])
    if m > end:
        tail = fac*y[end:]
        if n == 1:
            step[0] += _transposed_product(G[end:, 0], tail)
        else:
            step += G[end:].T.copy().dot(tail)
    return step, fac*y


def _lsq(L, grad, C, d, meq, lower, upper, mult, first):
    n = len(grad)
    if meq > n:
        return 2, None
    # Form the least squares objective from the LDL factors.
    A = np.zeros((n, n))
    b = np.asarray(grad, dtype=float).copy()
    for j in range(n):
        diag = sqrt(L[j, j])
        A[j, j] = diag
        A[j, j+1:] = L[j+1:, j]*diag
        b[j+1:] -= b[j]*L[j+1:, j]
        b[j] /= -diag
    eye = np.eye(n)
    lo, hi = np.isfinite(lower), np.isfinite(upper)
    G = np.vstack((C[meq:], eye[lo], -eye[hi]))
    h = np.hstack((-d[meq:], lower[lo], -upper[hi]))
    mg = len(h)
    x = np.zeros(n)
    y = np.zeros(mg)
    k = n - meq
    eps = 2.220446049250313e-16
    if meq:
        # DGERQ2 stores R at the right. Apply the packed reflectors
        # in DORMR2 order; explicit products by Q round differently.
        E, tau = linalg.rq(C[:meq], mode=linalg._packed_rq)
        for i in range(meq-1, -1, -1):
            j = k + i
            if not abs(E[i, j]) >= eps:
                if k == 0:
                    _unsupported("SLSQP inconsistent linearization (augmented LSQ)")
                return 6, None
            if tau[i]:
                v = E[i, :j+1].copy()
                v[-1] = 1.
                for M in (A, G):
                    if len(M):
                        block = M[:, :j+1]
                        block -= (block.T.copy().T.dot(v))[:, None] * (tau[i]*v)
        x[k:] = -d[:meq]
        for i in range(meq-1, -1, -1):
            x[k+i] /= E[i, k+i]
            x[k:k+i] -= x[k+i]*E[:i, k+i]

    if k:
        wb = b.copy()
        if meq:
            wb -= A[:, k:].T.copy().T.dot(x[k:])
            h -= G[:, k:].T.copy().T.dot(x[k:])
        # GELSY reuses its pivot workspace. After the first call all
        # entries are nonzero, marking all columns fixed for GEQP3.
        if mg or not first:
            (packed, t), R = linalg.qr(A[:, :k], mode=linalg._fixed_raw)
        else:
            (packed, t), R, piv = linalg.qr(A[:, :k], mode='raw', pivoting=True)
        for i in range(k):
            if t[i]:
                w = packed[i:, i].copy()
                w[0] = 1.0
                wb[i:] -= (t[i]*_transposed_product(wb[i:], w))*w
            if not abs(R[i, i]) >= eps:
                return (5 if mg else 7), None
        if mg:
            # Right solve by R, then the dual least-distance problem.
            # Haswell's leading triangular panel uses successive
            # subtractions. The trailing column of a 2+1 solve gets
            # a single product sum with the second term fused.
            panel = 0
            while panel < k:
                width = min(8, 1 << ((k-panel).bit_length() - 1))
                for j in range(panel, panel+width):
                    if panel and np.any(R[:panel, j]):
                        if panel == 2 and width == 1 and mg == 1:
                            G[0, j] -= _transposed_product(G[0, :panel][::-1], R[:panel, j][::-1])
                        else:
                            _unsupported("SLSQP coupled triangular panels in inequality solve")
                    for i in range(panel, j):
                        G[:, j] -= R[i, j]*G[:, i]
                    G[:, j] *= 1.0 / R[j, j]
                panel += width
            h -= G[:, :k].T.copy().T.dot(wb[:k])
            step, y = _ldp(G[:, :k], h)
            x[:k] = step + wb[:k]
        else:
            x[:k] = wb[:k]
        for j in range(k-1, -1, -1):
            if mg:
                x[j] /= R[j, j]
            else:
                x[j] *= 1.0 / R[j, j]
            x[:j] -= x[j]*R[:j, j]
        if not mg and first:
            x[piv] = x[:k].copy()
    if meq:
        residual = A.T.copy().T.dot(x) - b
        if meq == 1:
            f = np.array([_transposed_product(A[:, k], residual)])
        else:
            f = A[:, k:].T.copy().dot(residual)
        if mg:
            f = _lagrangian_gradient(f, G[:, k:], y)
        for i in range(meq):
            j = k + i
            if tau[i]:
                v = E[i, :j+1].copy()
                v[-1] = 1.
                x[:j+1] -= (tau[i]*_transposed_product(x[:j+1], v))*v
            mult[i] = (f[i] - E[:i, j].dot(mult[:i])) / E[i, j]
    mult[meq:] = y[:len(d) - meq]
    return 1, np.clip(x, lower, upper)


def _lagrangian_gradient(g, C, mult):
    # DGEMV-T with one remaining row fuses the product into the old gradient.
    # Use the same GEMV-T tail for two terms, the second multiplied by 1.
    if len(mult) % 4 == 1:
        if len(mult) > 1:
            g = g - C[:-1].T.copy().dot(mult[:-1])
        a = np.column_stack((C[-1], g))
        if len(g) == 1:
            return np.array([_transposed_product(a[0], np.array([-mult[-1], 1.]))])
        return a.dot(np.array([-mult[-1], 1.]))
    return g - C.T.copy().dot(mult)


def _slsqp(x, mult, xl, xu, meq, C, d, acc, maxiter):
    # Yield mode 1 to refresh f and constraints, -1 for their derivatives.
    fx, g = yield
    n, m = len(x), len(d)
    mu = np.zeros(m)
    iteration = resets = 0
    reset = True

    def violation(j):
        return max(-d[j], d[j] if j < meq else 0.0)

    def converged(tol):
        total = 0.0
        for j in range(m):
            total += violation(j)
        return ((abs(fx-f0) < tol or _lb_dnrm2(n, s) < tol)
                and total < tol and fx == fx)

    while True:
        if reset:
            resets += 1
            if resets > 5:
                yield (0 if converged(10*acc) else 8), iteration
                return
            L = np.eye(n)
            reset = False
        if iteration >= maxiter:
            yield 9, iteration
            return
        iteration += 1
        mode, s = _lsq(L, g, C, d, meq, xl-x, xu-x, mult, iteration == 1)
        if mode != 1:
            yield mode, iteration
            return
        v = _lagrangian_gradient(g, C, mult)
        f0 = fx
        x0 = x.copy()
        _check_reduction(s, "SLSQP step")
        gs = g.dot(s)
        h1, h2 = abs(gs), 0.0
        for j in range(m):
            h2 += violation(j)
            h3 = abs(mult[j])
            mu[j] = max(h3, (mu[j] + h3)/2.0)
            h1 += h3*abs(d[j])
        if h1 < acc and h2 < acc and fx == fx:
            yield 0, iteration
            return
        h1 = 0.0
        for j in range(m):
            h1 += mu[j]*violation(j)
        t0 = fx + h1
        h3 = gs - h1
        if h3 >= 0:
            reset = True
            continue
        alpha = 1.0
        line = 0
        while True:
            line += 1
            h3 *= alpha
            s *= alpha
            x[:] = x0 + s
            fx, g = yield 1, iteration
            t = fx
            for j in range(m):
                t += mu[j]*violation(j)
            h1 = t - t0
            if h1 <= h3/10.0 or line > 10:
                break
            alpha = max(h3/(2.0*(h3-h1)), 0.1)
        if converged(acc):
            yield 0, iteration
            return
        fx, g = yield -1, iteration
        u = (_lagrangian_gradient(g, C, mult)) - v
        v = s.copy()
        for i in range(n):
            v[i] += L[i+1:, i].dot(s[i+1:])
            v[i] *= L[i, i]
        for i in range(n-1, -1, -1):
            v[i+1:] += v[i]*L[i+1:, i]
        h1, h2 = s.dot(u), s.dot(v)
        h3 = 0.2*h2
        if h1 < h3:
            h4 = (h2-h3)/(h2-h1)
            h1 = h3
            u = h4*u + (1.0-h4)*v
        if h1 == 0.0 or h2 == 0.0:
            reset = True
            continue
        _ldl_update(L, u, 1.0/h1)
        _ldl_update(L, v, -1.0/h2)
