"""MATLAB's ode23tb for lib/_matlab_ode_stiff.py, over the kernel of engine/algo-ode-sdirk: M y' = f(t, y), M constant, by
TR-BDF2, an implicit Runge-Kutta formula of order 2 with a trapezoidal stage and a BDF2 stage, with an error estimate of
order 3 and cubic Hermite interpolation between the steps.

The front end reads the arguments, calls Solver.run and makes the outputs from the steps.  An unknown far below its
AbsTol can lose its size and its sign, as with any such solver: engine/algo-ode-sdirk/SPEC.md, "Not claimed".
"""

import numpy as np
import _algos
from _matlab import _err

_NAN = float("nan")
_PAIRS = {"ode23tb": 0}


def interp(step, s):
    """the solution and its derivative at the fractions s of a step (an array), from what the step kept"""
    t0, h, y0, y1, p = step
    s = np.asarray(s, dtype=float)
    y, yp = np.zeros((y0.size, s.size)), np.zeros((y0.size, s.size))
    for k in range(len(p), 0, -1):
        yp = yp * s + k * p[k - 1][:, None]
        y = (y + p[k - 1][:, None]) * s
    # (at the step's end its value, not the polynomial's rounding of it)
    return np.where(s == 1, y1[:, None], y0[:, None] + y), yp / h


class Solver:
    """a run of the kernel.  fun(t, y) and jac(t, y) give float64 arrays, of n and of n by n numbers; jac and M may be None"""

    def __init__(self, solver, fun, jac, M, rtol, atol):
        self.solver, self.fun, self.jac, self.M = solver, fun, jac, M
        # (MATLAB's error test: |e| <= max(RelTol |y|, AbsTol).  The kernel's bound is a sum, so each gets half: then a step
        # that passes here passes there.  A tolerance larger than the kernel's numbers go is the largest there is)
        self.rtol, self.atol = min(rtol / 2, 1.0), np.minimum(atol / 2, 1e200)
        self.nsteps = self.nfailed = self.npds = self.nlu = self.nsolve = 0

    def run(self, t0, tf, y0, first, maxstep, took):
        """steps from t0 to tf, each given to took(its end, y there, what interp needs), which ends the run with True.
        None, or why it ended before tf: "small", "index", "start" """
        n = y0.size
        if n == 0:
            took(tf, y0, (t0, tf - t0, y0, y0, np.zeros((3, 0))))
            return None
        last = [y0]

        def f(row):
            return self.fun(float(row[0, 0]), row[0, 1:])

        def jac(row):
            return np.ascontiguousarray(self.jac(float(row[0, 0]), row[0, 1:]))

        def step(row):
            row = row[0]
            start, end, y = float(row[0]), float(row[1]), row[2:2 + n]
            data = (start, end - start, last[0], y, row[2 + n:].reshape((-1, n)))
            last[0] = y
            return np.array([float(took(end, y, data))])

        r = _algos.call("ode", "sdirk", [np.ascontiguousarray(y0), self.atol, None if self.M is None else np.ascontiguousarray(self.M)],
                        [n, _PAIRS[self.solver], t0, tf, self.rtol, _NAN if first is None else first, maxstep, self.jac is not None],
                        [f, jac, step])
        if isinstance(r, int):
            # (what the front end lets through to here)
            raise _err("%s: %s" % (self.solver, {-11: "the mass matrix must be finite.", -12: "the times of tspan are too far apart."}
                                   .get(r, "the kernel refused its arguments (%d)." % r)))
        how, _, steps, rejected, failed, _, self.npds, self.nlu, self.nsolve = r[0].tolist()
        self.nsteps, self.nfailed = steps, rejected + failed
        return {0: None, 4: "start", 5: "index", 6: None}.get(int(how), "small")
