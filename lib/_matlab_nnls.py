"""Nonnegative least squares, for lib/_matlab_funfun.py's lsqnonneg.

Written from public sources:
  [LH]         Lawson and Hanson's active-set method, as restated with its
               termination argument in https://arxiv.org/pdf/2108.05345
               (section 2.1 and the proof of theorem 3).  Their book, Solving
               Least Squares Problems, 1974, chapter 23, was not consulted.
  [lsqnonneg]  https://www.mathworks.com/help/matlab/ref/lsqnonneg.html
"Own rule" marks a choice of Sagebrush that no page or paper prescribes.
"""
import math
from dataclasses import dataclass

import numpy as np

EPS = 2.0 ** -52                    # spacing of doubles at 1


class Refusal(ValueError):
    """The input is an error by the pages, or its result isn't settled by them."""


@dataclass
class LeastSquares:
    x: np.ndarray
    resnorm: float
    residual: np.ndarray
    exitflag: int
    iterations: int
    lambda_: np.ndarray
    reason: str
    blocked: tuple = ()             # columns with lambda > tolx that rounding made useless
    algorithm: str = 'active-set'


def _scalar(value):
    """One value of f as a float, or as a complex if it has an imaginary part."""
    v = np.asarray(value)
    if v.size != 1:
        raise Refusal('the function must return one number, not %d' % v.size)
    v = v.reshape(-1)[0]
    if isinstance(v, (complex, np.complexfloating)):
        return float(v.real) if v.imag == 0 else complex(v)
    return float(v)


def _finite(value, name):
    v = _scalar(value)
    if isinstance(v, complex) or not math.isfinite(v):
        raise Refusal('%s must be a finite real number' % name)
    return v


def _tolerance(value, name):
    v = _finite(value, name)
    if v <= 0:
        raise Refusal('%s must be a positive scalar' % name)
    return v


def _limit(value, name):
    if value is None:
        return math.inf
    v = _scalar(value)
    if isinstance(v, complex) or v != v or v <= 0:
        raise Refusal('%s must be a positive integer' % name)
    return v


def default_nonneg_tolerance(C):
    """10*eps*norm(C,1)*length(C) [lsqnonneg]; length is the larger dimension, 0 if empty."""
    if C.size == 0:
        return 0.0
    return 10 * EPS * float(np.max(np.sum(np.abs(C), axis=0))) * max(C.shape)


def _independent(C, P, j):
    """Own rule: column j is new if more than rounding is left of it beside the columns P.

    With a_j ~ sum c_i a_i, relative errors eps in the entries of C change the remainder
    by up to eps (|a_j| + sum |c_i| |a_i|).  A remainder within 10 max(m, n) times that
    can't be told from dependence.
    """
    a = C[:, j]
    size = float(np.linalg.norm(a))
    if size == 0 or len(P) >= C.shape[0]:
        return False
    if not P:
        return True
    Q, R = np.linalg.qr(C[:, P])
    first = Q.T @ a
    rest = a - Q @ first
    rest = rest - Q @ (Q.T @ rest)                  # again: rounding of the first pass
    c = np.linalg.solve(R, first)
    noise = size + float(np.abs(c) @ np.linalg.norm(C[:, P], axis=0))
    return float(np.linalg.norm(rest)) > 10 * max(C.shape) * EPS * noise


def _fit(C, d, P):
    """Unconstrained least squares on the independent columns P (sorted list)."""
    Q, R = np.linalg.qr(C[:, P])
    return np.linalg.solve(R, Q.T @ d)


def nonneg(C, d, tolx=None, maxiter=None):
    """min ||C x - d|| subject to x >= 0, by the active-set method of [LH, chapter 23].

    Returns x, resnorm = ||C x - d||^2, residual = d - C x, exitflag (1; 0 for maxiter),
    iterations (accepted outer steps) and lambda_ = C'(d - C x), which is <= 0 up to
    tolx where x is 0 and about 0 where x is positive [lsqnonneg].

    Termination: in exact arithmetic ||d - C x|| falls strictly at every outer step and
    depends on the set P alone, so no P comes twice [LH].  Rounding can break that, so
    our own guard states it directly: a step that leads to a set P seen before is refused.
    There are at most 2^n sets.  A refused column is blocked until the next accepted step,
    so there are at most n refusals in between.
    """
    if np.iscomplexobj(C) or np.iscomplexobj(d):
        raise Refusal('C and d must be real')
    C = np.array(C, dtype=float)
    d = np.array(d, dtype=float)
    if C.ndim != 2:
        raise Refusal('C must be a matrix')
    if d.ndim > 1 and max(d.shape) != d.size:
        raise Refusal('d must be a vector')
    d = d.reshape(-1)
    m, n = C.shape
    if d.size != m:
        raise Refusal('the length of d must be the number of rows of C')
    if not (np.all(np.isfinite(C)) and np.all(np.isfinite(d))):
        raise Refusal('C and d must be finite')
    tol = default_nonneg_tolerance(C) if tolx is None else _tolerance(tolx, 'tolx')
    maxiter = _limit(maxiter, 'maxiter')

    x = np.zeros(n)
    P = []
    w = C.T @ d
    blocked = set()
    seen = {()}
    iterations = 0
    flag, reason = 1, 'the optimality conditions hold'
    while True:
        free = [j for j in range(n) if j not in P and j not in blocked and w[j] > tol]
        if not free:
            break
        if iterations >= maxiter:
            flag, reason = 0, 'iteration limit reached'
            break
        j = max(free, key=lambda i: w[i])           # the lowest index among equals
        trial = None
        if _independent(C, P, j):
            trial = _outer_step(C, d, x, P, j)
        if trial is None or tuple(trial[1]) in seen:
            blocked.add(j)
            continue
        x, P = trial
        seen.add(tuple(P))
        w = C.T @ _remainder(C, d, P)
        blocked.clear()
        iterations += 1
    r = d - C @ x
    return LeastSquares(x, float(r @ r), r, flag, iterations, w, reason,
                        tuple(sorted(j for j in blocked if j not in P)))


def _remainder(C, d, P):
    """d minus its projection on the columns P: the residual d - C x of their fit.

    Own rule: computed from Q, not from x.  When the columns are nearly dependent x is
    large and d - C x carries an error eps |C| |x|; this one carries eps |d|.
    """
    if not P:
        return d.copy()
    Q = np.linalg.qr(C[:, P])[0]
    r = d - Q @ (Q.T @ d)
    return r - Q @ (Q.T @ r)


def _outer_step(C, d, x, P, j):
    """Add column j, then shorten the step and drop columns until the fit is positive."""
    x = x.copy()
    P = sorted(P + [j])
    y = _fit(C, d, P)
    if not y[P.index(j)] > 0:                       # Lemma 23.17 of [LH] lost to rounding
        return None
    while P and not np.all(y > 0):
        xp = x[P]
        low = np.flatnonzero(~(y > 0))
        ratios = xp[low] / np.where(xp[low] == y[low], 1.0, xp[low] - y[low])
        k = int(np.argmin(ratios))
        xp = xp + ratios[k] * (y - xp)
        xp[low[k]] = 0.0                            # at least one column leaves each time
        x[P] = np.maximum(xp, 0.0)
        P = [i for i in P if x[i] > 0]
        y = _fit(C, d, P) if P else np.zeros(0)
    x = np.zeros_like(x)
    x[P] = y
    return x, P
