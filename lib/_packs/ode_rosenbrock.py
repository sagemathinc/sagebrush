"""The steps of MATLAB's ode23s, for lib/_matlab_ode_stiff.py, over the kernel of engine/algo-ode-rosenbrock.

Beside the formulas and the error test that MATLAB documents, it doesn't step over an exponential growth that the ends of the step
show, which the error test alone doesn't see to where the growth starts far below AbsTol (engine/algo-ode-rosenbrock/SPEC.md,
"Growth", also for what this doesn't give: what falls far below AbsTol on the way can still lose its sign)."""

import numpy as np
import _algos

_SINGULAR, _START, _JACOBIAN = -12, -13, -14


def _numbers(t0, tf, rtol, maxstep, most, jac, check):
    nan = float("nan")
    return (t0, tf, rtol, nan if maxstep is None else maxstep, nan if most is None else most, jac is not None, check)


def ready(n, mass, jac):
    """Load the kernel and see that a system of n equations has room, before a function of the caller's is called: an ImportError,
    a RuntimeError or a MemoryError if not."""
    _algos.room("ode", "rosenbrock", (n, n, 0 if mass is None else n * n), _numbers(0, 1, 1e-3, None, None, jac, True))


def run(fun, jac, each, t0, tf, y0, rtol, atol, mass, maxstep, most, doubt):
    """Integrate M y' = fun(t, y) from t0 to tf.  jac(t, y): the Jacobian, or None; each(t, y, t1, y1, (t, h, y, y1, k1, k2)) after each step,
    True to stop there; mass: None for the identity; maxstep, most (the longest first step): None for the kernel's own; doubt() is told that jac contradicts fun.
    Gives whether the steps became too short, and the counts of steps, failed ones, Jacobians, eliminations and solutions and of the steps in doubt; or None for a singular M."""
    n = y0.size
    lost, go_on, stop = [None], np.zeros(1), np.ones(1)

    def value(X):
        return fun(float(X[0, 0]), X[0, 1:])

    def trial(X):
        # (away from the solution, where fun may have no value, such as the root of an amount that is 0 at the start)
        try:
            return fun(float(X[0, 0]), X[0, 1:])
        except MemoryError:
            raise
        except Exception as e:
            lost[0] = e
            return np.full(n, np.nan)

    def slopes(X):
        return np.ascontiguousarray(jac(float(X[0, 0]), X[0, 1:]))

    def step(X):
        t, t1 = X[0, :2].tolist()
        y, y1, k1, more = X[0, 2:].reshape((4, n)).copy()
        lost[0] = None
        return stop if each(t, y, t1, y1, (t, t1 - t, y, y1, k1, k1 + more)) else go_on

    # (no tolerance at all: larger than any error.  The kernel takes finite ones)
    atol = np.minimum(atol, 1e200)
    check = True
    while True:
        # arrays, numbers, functions and results: ODE23S in engine/algos-ode/src/rosenbrock.rs
        got = _algos.call("ode", "rosenbrock", (y0, atol, None if mass is None else np.ascontiguousarray(mass)),
                          _numbers(t0, tf, rtol, maxstep, most, jac, check), (value, trial, slopes, step))
        if type(got) is not int:
            break
        if got == _SINGULAR:
            return None
        if got == _JACOBIAN:
            # (at the start, before any step.  Such a Jacobian can hold the solution still without an error; the differences
            # that contradict each other are those of a function with a jump or a kink there)
            if jac is not None:
                doubt()
                jac = None
            else:
                check = False
            continue
        if got == _START:
            if lost[0] is not None:
                raise lost[0]
            return True, 0, 0, 1, 0, 0, 0
        raise ValueError("ode23s: the kernel refused the problem")
    _, why, steps, failed, jacobians, eliminations, solutions, unsure, mixed = got[0].tolist()
    if why == 3 and lost[0] is not None:
        raise lost[0]
    return why != 0, int(steps), int(failed), int(jacobians), int(eliminations), int(solutions), int(unsure or mixed)
