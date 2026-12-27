"""scipy.differentiate: numerical first and second derivatives (lib/_packs/approx_taylor_diff.py)."""

__all__ = ["derivative", "jacobian", "hessian"]


def derivative(f, x, *, args=(), kwargs=None, tolerances=None, maxiter=10, order=8, initial_step=0.5, step_factor=2.0,
               step_direction=0, preserve_shape=False, callback=None):
    """The derivative of f at each element of x, by finite differences whose step shrinks until the estimate settles.

    f takes an array and returns one of the same shape.  step_direction 0 is a
    central difference, 1 and -1 use only points above or below x.  Returns an
    object with success, status, df, error (an estimate, not a bound), nit,
    nfev and x, each with x's shape.  tolerances is a dict with atol and rtol."""
    from _packs import approx_taylor_diff
    return approx_taylor_diff.derivative(
        f, x, args=args, kwargs=kwargs, tolerances=tolerances, maxiter=maxiter, order=order, initial_step=initial_step,
        step_factor=step_factor, step_direction=step_direction, preserve_shape=preserve_shape, callback=callback)


def jacobian(f, x, *, tolerances=None, maxiter=10, order=8, initial_step=0.5, step_factor=2.0, step_direction=0):
    """The Jacobian matrix of f at x: df[i, j] is the derivative of f's i-th component by x[j].

    f takes an array of shape (m, ...) and returns one of shape (k, ...).  The
    result has derivative's fields; those of a point have the shape (k, m)."""
    from _packs import approx_taylor_diff
    return approx_taylor_diff.jacobian(f, x, tolerances=tolerances, maxiter=maxiter, order=order,
                                       initial_step=initial_step, step_factor=step_factor, step_direction=step_direction)


def hessian(f, x, *, tolerances=None, maxiter=10, order=8, initial_step=0.5, step_factor=2.0):
    """The Hessian matrix of a function of m variables at x: ddf[i, j] is its second derivative by x[i] and x[j].

    f takes an array of shape (m, ...) and returns one of shape (...)."""
    from _packs import approx_taylor_diff
    return approx_taylor_diff.hessian(f, x, tolerances=tolerances, maxiter=maxiter, order=order,
                                      initial_step=initial_step, step_factor=step_factor)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
