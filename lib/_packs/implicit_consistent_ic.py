"""MATLAB's decic, and the consistent start of its ode15s and ode23s, over the kernel of engine/algo-implicit-consistent-ic.

decic's arguments and results are those of its documentation page (R2026b).  Written from that page alone."""

from types import SimpleNamespace

import numpy as np
import _algos


def consistent(f, t0, y0, keep_y, yp0, keep_yp, rtol, atol, fy=None, fyp=None):
    """y and y' near y0 and yp0 with f(y, y') = 0 at t0, and what the kernel says of them.  The components of
    keep_y and keep_yp (bool; at most n in all) are returned bit for bit.  atol: one for each y.  fy, fyp: the
    partial Jacobians, n by n, as functions of y and y', or None: by differences.  All arrays float64.

    problem: None; "start": f isn't finite at the guess; "jacobian": a Jacobian isn't, or f nowhere near the guess;
    "residual": |f| stays above the tolerances, and y and yp are the last point."""
    n = y0.size

    def split(z):
        z = z.reshape(-1)
        return z[:n].copy(), z[n:].copy()

    def given(jac):
        return lambda z: np.ascontiguousarray(jac(*split(z)), dtype=np.float64)

    # arrays, numbers and results: the row CONSISTENT in engine/algos-implicit/src/consistent_ic.rs
    known = 0 if fy is None and fyp is None else 1 if fy is not None and fyp is not None else 2 if fyp is None else 3
    got = _algos.call("implicit", "consistent-ic",
                      (np.ascontiguousarray(y0), np.ascontiguousarray(yp0),
                       np.concatenate([keep_y, keep_yp]).astype(np.uint8), np.ascontiguousarray(atol)),
                      (t0, rtol, known), (given(f), given(fy), given(fyp)))
    if type(got) is int:
        return SimpleNamespace(problem="start" if got == -10 else "jacobian")
    y, yp, numbers = got
    resnorm, ratio, steps, calls, rank, index, failed = numbers.tolist()
    return SimpleNamespace(problem="residual" if failed else None, y=y, yp=yp, resnorm=resnorm, ratio=ratio,
                           steps=int(steps), calls=int(calls), rank=int(rank), index=None if index == 3 else int(index))


def start(fun, jac, M, t0, y0, atol, rtol):
    """y near y0 from which M y' = fun(t0, y) can start, M singular: the y_j whose derivatives M holds stay as they are, the
    others solve the equations.  None if there is no such y nearby, or if the index isn't at most 1.
    jac(t, y, fun(t, y)): the Jacobian, or None."""
    held = np.any(M != 0, axis=0)
    # (M y' must say each of these y_j': else other components are the differential ones)
    if held.all() or np.linalg.matrix_rank(M[:, held]) < np.count_nonzero(held):
        return None
    n = y0.size
    fy = None if jac is None else lambda y, yp: -jac(t0, y, None)
    got = consistent(lambda y, yp: M @ yp - fun(t0, y), t0, y0, held, np.zeros(n), np.zeros(n, bool), rtol, atol,
                     fy, lambda y, yp: M)
    return got.y if got.problem is None and got.index in (0, 1) else None


def decic(nargout, args):
    """the built-in decic: lib/_matlab_ode_stiff.py has its help"""
    import _matlab as _m
    import _matlab_ode as _ode
    from _matlab_ode_stiff import _real_matrix
    _err, call = _m._err, _m._call

    if len(args) < 6:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(args) > 7:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    f = _m._fn_arg(args[0])
    single = "single" in [_m.class_(args[i]) for i in (1, 2, 4)]

    def vector(v, what):
        if not _ode._real_vector(v) or max(_m._dims(v), default=0) != _m._numel(v) or not _m._numel(v):
            raise _err("decic: %s must be a real vector with at least one element." % what)
        a = np.array(_m._farr(v), dtype=float).reshape(-1)
        if not np.all(np.isfinite(a)):
            raise _err("decic: %s must be finite." % what)
        return a

    t0, y0, yp0 = vector(args[1], "t0"), vector(args[2], "y0"), vector(args[4], "yp0")
    if t0.size != 1:
        raise _err("decic: t0 must be a scalar.")
    t0, n = float(t0[0]), y0.size
    if yp0.size != n:
        raise _err("decic: y0 and yp0 must have the same length.")

    def mask(v, what):
        if _ode._is_empty(v):
            return np.zeros(n, bool)
        a = np.array(_m._farr(v)).reshape(-1) if _ode._real_vector(v) else None
        if a is None or a.size != n or not np.all((a == 0) | (a == 1)):
            raise _err("decic: %s must be [] or a vector of 1s and 0s of the length of y0." % what)
        return a == 1

    keep_y, keep_yp = mask(args[3], "fixed_y0"), mask(args[5], "fixed_yp0")
    if np.count_nonzero(keep_y) + np.count_nonzero(keep_yp) > n:
        raise _err("decic: you cannot fix more than length(y0) = %d components of y0 and yp0 together." % n)

    opts = args[6] if len(args) == 7 and not _ode._is_empty(args[6]) else None
    if opts is not None and (type(opts) is not _m.Struct or _m._numel(opts) != 1):
        raise _err("decic: options must be a structure made by odeset.")
    _ode._checked_options("decic", opts)
    r, a, jopt = (_ode._opt(opts, name) for name in ("RelTol", "AbsTol", "Jacobian"))
    rtol = 1e-3 if r is None else max(float(_m._scalar(r)), 100 * _ode._EPS)
    atol = np.array([1e-6]) if a is None else np.array(_m._farr(a), dtype=float).reshape(-1)
    if atol.size not in (1, n):
        raise _err("decic: AbsTol must be a scalar or have one value per solution component.")
    if not np.all(np.isfinite(atol)) or not np.isfinite(rtol):
        raise _err("decic: RelTol and AbsTol must be finite.")
    atol = np.resize(atol, n)

    def fun(y, yp):
        v = call(f, [t0, _m._unmat(y), _m._unmat(yp)])
        if not _m._isnumlike(v) or type(v) is _m.Char or _m._numel(v) != n:
            raise _err("decic: odefun must return a vector of length %d (as y0)." % n)
        v = np.array(_m._farr(v)).reshape(-1)
        if np.iscomplexobj(v):
            # (outside its domain a real function gives complex values: a shorter step is tried, as for NaN)
            v = np.where(v.imag == 0, v.real, np.nan)
        return v

    def parts(J):
        if len(J) != 2:
            raise _err("decic: the Jacobian option must be {dfdy, dfdyp} or a function that returns [dfdy, dfdyp].")
        J = [None if _ode._is_empty(v) else _real_matrix(v, "decic", "The Jacobian") for v in J]
        if any(v is not None and v.shape != (n, n) for v in J):
            raise _err("decic: dfdy and dfdyp must be %d by %d, or []." % (n, n))
        return J

    fy = fyp = None
    if jopt is not None and type(jopt) is not _m.Cell and not _m._iscallable(jopt):
        parts(())
    if jopt is not None:
        # (a function gives both at once, and the kernel asks for one after the other; which of them it gives is known
        # from its values at the guesses)
        if type(jopt) is _m.Cell:
            constant = parts(jopt.a)
            jacobians = lambda y, yp: constant
        else:
            last = [None, None]

            def jacobians(y, yp):
                at = y.tobytes() + yp.tobytes()
                if last[0] != at:
                    last[:] = at, parts(call(jopt, [t0, _m._unmat(y), _m._unmat(yp)], 2))
                return last[1]
        has = [v is not None for v in jacobians(y0, yp0)]

        def part(i):
            def of(y, yp):
                J = jacobians(y, yp)[i]
                if J is None:
                    raise _err("decic: the Jacobian function returned [] for a matrix that it returned before.")
                return J
            return of if has[i] else None
        fy, fyp = part(0), part(1)

    got = consistent(fun, t0, y0, keep_y, yp0, keep_yp, rtol, atol, fy, fyp)
    if got.problem == "start":
        raise _err("decic: odefun must return finite real values at the guesses y0 and yp0.")
    if got.problem == "jacobian":
        raise _err("decic: the partial derivatives of odefun are not finite near the guesses y0 and yp0.")
    if got.problem:
        # (who takes the norm of the residual is told by it, as in MATLAB; who doesn't must not take these for consistent)
        said = ("decic: no consistent initial conditions were found: the norm of the residual is still %g. "
                "Try other guesses, or fix other components." % got.resnorm)
        if nargout < 3:
            raise _err(said)
        _m.warning_(said)
    elif got.index == 2:
        _m.warning_("decic: odefun is zero at these values, but the problem seems to be of index 2 or more there: its hidden "
                    "constraints were not looked for, and the values may violate them.", "Sagebrush:decic:index")
    out = [_m._unmat(got.y), _m._unmat(got.yp), got.resnorm]
    if single:
        out = [_m._B["single"].f(1, v) for v in out]
    return out[:nargout] if nargout > 1 else out[0]
