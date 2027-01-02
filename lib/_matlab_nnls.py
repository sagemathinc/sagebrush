"""Nonnegative least squares, for lib/_matlab_funfun.py's lsqnonneg.

Written from public sources:
  [LH]         Lawson and Hanson's active-set method, as restated with its
               termination argument in https://arxiv.org/pdf/2108.05345
               (section 2.1 and the proof of theorem 3).  Their book, Solving
               Least Squares Problems, 1974, chapter 23, was not consulted.
  [lsqnonneg]  https://www.mathworks.com/help/matlab/ref/lsqnonneg.html
The exact division in _solve_integers and the changed data in _noise are shown in
their own docstrings.  "Own rule" marks a choice of Sagebrush that no page or paper prescribes.
"""
import math
from dataclasses import dataclass
from fractions import Fraction

import numpy as np

EPS = 2.0 ** -52                    # spacing of doubles at 1
REALMAX = math.ldexp(2.0 - EPS, 1023)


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


def _ldexp(a, e):
    """a * 2**e for an array a and a whole number, or a vector of them, |e| < 3000, rounded
    once.  (Sagebrush's numpy has no ldexp.)  Of the three factors only the last can round:
    where an earlier one underflows, the result is 0.
    """
    e = np.asarray(e)
    last = np.clip(e, -1022, 1023)
    middle = np.clip(e - last, -1022, 1023)
    for k in (e - last - middle, middle, last):
        if np.any(k):
            a = a * np.array([math.ldexp(1.0, int(v)) for v in k.reshape(-1)]).reshape(k.shape)
    return a


def default_nonneg_tolerance(C):
    """10*eps*norm(C,1)*length(C) [lsqnonneg]; length is the larger dimension, 0 if empty.

    The norm is taken of C divided by a power of two, so that it can't overflow.
    """
    C = np.asarray(C, dtype=float)
    if C.size == 0:
        return 0.0
    e = _exponent(C)
    norm1 = float(np.max(np.sum(np.abs(_ldexp(C, -e)), axis=0)))
    return _shift(10 * EPS * norm1 * max(C.shape), e)


def _exponent(a):
    """e with max|a| in [2^(e-1), 2^e); 0 for zeros."""
    return math.frexp(float(np.max(np.abs(a), initial=0.0)))[1]


def _shift(v, e):
    """v * 2^e, infinite if it is too large."""
    try:
        return math.ldexp(v, e)
    except OverflowError:
        return math.copysign(math.inf, v)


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
    c = np.linalg._solve_rounded(R, first)
    noise = size + float(np.abs(c) @ np.linalg.norm(C[:, P], axis=0))
    return float(np.linalg.norm(rest)) > 10 * max(C.shape) * EPS * noise


def _fit(C, d, P):
    """Unconstrained least squares on the independent columns P (sorted list)."""
    Q, R = np.linalg.qr(C[:, P])
    return np.linalg._solve_rounded(R, Q.T @ d)


def nonneg(C, d, tolx=None, maxiter=None):
    """min ||C x - d|| subject to x >= 0, by the active-set method of [LH, chapter 23].

    Returns x, resnorm = ||C x - d||^2, residual = d - C x, exitflag, iterations
    (accepted outer steps) and lambda_ = C'(d - C x) of the fit, which is <= 0 up to the
    tolerance where x is 0 and about 0 where x is positive [lsqnonneg].

    Tolerance on lambda_[j] (own rule): tolx if given; else the page's default formula with
    column j in place of C, times min(1, ||d||).  That is never above the page's value and
    doesn't let a large column hide a small one.

    Every column and d are divided by a power of two first, which changes no digit.  Where
    double precision can't decide (a column refused, a sign within its error) the exact
    method _exact_nonneg decides.  exitflag 1: the conditions hold to the tolerance, or, if
    reason says "up to rounding", within _noise; 0: maxiter reached, or
    the conditions fail or can't be met in double precision (see reason).

    Termination: in exact arithmetic ||d - C x|| falls strictly at every outer step and
    depends on the set P alone, so no P comes twice [LH].  In rounded arithmetic our own
    guard refuses a step that leads to a set P seen before.  A refused column is blocked
    until the next accepted step, so there are at most n refusals in between.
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
    if tolx is not None:
        tolx = _tolerance(tolx, 'tolx')
    maxiter = _limit(maxiter, 'maxiter')

    # S = C 2^-ec, t = d 2^-ed, y = x 2^(ec-ed), lambda = w 2^(ec+ed)
    ec = np.array([_exponent(C[:, j]) for j in range(n)], dtype=int)
    ed = _exponent(d)
    S = _ldexp(C, -ec)
    t = _ldexp(d, -ed)
    size = np.linalg.norm(S, axis=0)
    size_t = float(np.linalg.norm(t))
    # The tolerance of column j is base[j] 2^power[j], and tol[j] in the scaled units.
    if tolx is not None:
        base, power = np.full(n, tolx), np.zeros(n, dtype=int)
    else:
        base, power = 10 * EPS * max(m, n) * np.sum(np.abs(S), axis=0), ec.copy()
        if _shift(size_t, ed) < 1:
            base, power = base * size_t, power + ed
    tol = np.array([_shift(float(base[j]), int(power[j] - ec[j] - ed)) for j in range(n)])

    def steepness(j):                               # orders by lambda itself, no overflow
        mantissa, e = math.frexp(w[j])
        return e + int(ec[j]), mantissa

    y = np.zeros(n)
    P = []
    w = S.T @ t
    blocked = set()
    seen = {()}
    iterations = 0
    limited = False
    while True:
        free = [j for j in range(n) if j not in P and j not in blocked and w[j] > tol[j]]
        if not free:
            break
        if iterations >= maxiter:
            limited = True
            break
        if _solved(S, t, y, _remainder(S, t, P)):   # only rounding is left to fit
            blocked.update(free)
            break
        j = max(free, key=steepness)                # the lowest index among equals
        trial = _outer_step(S, t, y, P, j) if _independent(S, P, j) else None
        if trial is None or tuple(trial[1]) in seen:
            blocked.add(j)
            continue
        y, P = trial
        seen.add(tuple(P))
        w = S.T @ _remainder(S, t, P)
        blocked.clear()
        iterations += 1

    x = _unscaled(y, ed - ec)
    lam = np.array([_shift(float(w[j]), int(ec[j] + ed)) for j in range(n)])
    refused = tuple(sorted(blocked))
    if limited:
        return _answer(C, d, x, lam, 0, iterations, 'iteration limit reached', refused)
    if not refused and not _doubtful(S, P, y, w, tol, size, size_t):
        return _answer(C, d, x, lam, 1, iterations, 'the optimality conditions hold')

    limits = [Fraction(float(base[j])) * Fraction(2) ** int(power[j]) for j in range(n)]
    try:
        exact = _exact_nonneg(C, d, P, limits, maxiter - iterations, S, ec, ed)
    except _TooLarge:
        noise = _noise(S, t, y, _remainder(S, t, P))
        if all(w[j] <= noise[j] for j in refused):
            return _answer(C, d, x, lam, 1, iterations,
                           'the optimality conditions hold up to rounding', refused)
        return _answer(C, d, x, lam, 0, iterations, 'a column with a positive multiplier '
                       'could not be used in double precision', refused)
    best, candidate = exact
    unit = Fraction(2) ** ed

    def misfit(z):
        return math.sqrt(sum((v / unit) ** 2 for v in _exact_residual(C, d, z)))

    def answer(state, flag, reason):
        z, wq, more, _ = state
        z = np.array([_rounded(v) for v in z])
        if not np.all(np.isfinite(z)):
            raise Refusal('the solution is larger than the largest double')
        return _answer(C, d, z, np.array([_rounded(v) for v in wq]), flag,
                       iterations + more, reason, exact=True)

    # Own rules.  Rounding x to doubles may spoil the fit if x is huge: x is usable if the
    # residual norm grows by at most eps^(1/4) ||d||.  A candidate that is optimal up to
    # _noise stays if the exact solution fits no better than by sqrt(eps) ||d||, or if it
    # isn't usable and, rounded, loses more than a tenth of its gain: then no better x can be
    # given in doubles.  If it loses less, the candidate is returned, not as a success.
    rounding = 'the optimality conditions hold up to rounding'
    if best is None:
        return answer(candidate, 1, rounding)
    if best[3]:
        return answer(best, 0, 'iteration limit reached')
    ideal = misfit(best[0])
    if candidate and misfit(candidate[0]) - ideal <= math.sqrt(EPS) * size_t:
        return answer(candidate, 1, rounding)
    got = misfit([_rounded(v) for v in best[0]]) if max(best[0]) <= REALMAX else math.inf
    if got - ideal <= EPS ** 0.25 * size_t:
        return answer(best, 1, 'the optimality conditions hold')
    if candidate and got - ideal > 0.1 * (misfit(candidate[0]) - ideal):
        return answer(candidate, 1, rounding)
    return answer(candidate or best, 0,
                  'the solution is too large to be given accurately in double precision')


def _solved(S, t, y, r):
    """Condition (b) of _noise."""
    u = 10 * max(S.shape) * EPS
    return bool(np.all(np.abs(r) <= u * (np.abs(t) + np.abs(S) @ y)))


def _noise(S, t, y, r):
    """Multipliers up to this can't be told from rounding of the data.  Own rule.

    u = 10 max(m, n) eps.  (a) Let column j be sum_p g_p c_p + rest over the used columns p.
    Relative changes u in the entries of C move lambda_j = c_j' r by up to
    u sum_i (|c_ij| + sum_p |c_ip| |g_p|) |r_i|, to first order in the change of the
    columns that r is orthogonal to.  (b) |r_i| <= u (|d_i| +
    sum_j |c_ij| x_j) = u s_i in every row: with t = r_i / s_i, |t| <= u, and x >= 0, the
    data c_ij + t |c_ij| and d_i - t |d_i| have the residual r_i - t s_i = 0.  So x solves
    C x = d exactly for data changed by u relatively; then no multiplier counts.  Both look at each entry's own size, so a small entry beside a
    large one keeps its meaning.
    """
    u = 10 * max(S.shape) * EPS
    if _solved(S, t, y, r):
        return np.full(S.shape[1], math.inf)
    weight = np.abs(S)
    P = np.flatnonzero(y > 0)
    if P.size:
        g = np.linalg.lstsq(S[:, P], S, rcond=None)[0]
        weight = weight + np.abs(S[:, P]) @ np.abs(g)
    return u * (weight.T @ np.abs(r))


def _unscaled(y, e):
    with np.errstate(over='ignore', under='ignore'):
        x = _ldexp(y, e)
    if not np.all(np.isfinite(x)):
        raise Refusal('the solution is larger than the largest double')
    return x


def _answer(C, d, x, lam, flag, iterations, reason, blocked=(), exact=False):
    """The result for x; the residual is that of the returned x, computed without overflow."""
    n = x.size
    ec = np.array([_exponent(C[:, j]) for j in range(n)], dtype=int)
    ed = _exponent(d)
    with np.errstate(over='ignore', under='ignore'):
        r = _ldexp(_ldexp(d, -ed) - _ldexp(C, -ec) @ _ldexp(x, ec - ed), ed)
        if exact:
            r = np.array([_rounded(v) for v in _exact_residual(C, d, x)])
        resnorm = float(r @ r)
    return LeastSquares(x, resnorm, r, flag, iterations, lam, reason, blocked)


def _doubtful(S, P, y, w, tol, size, size_t):
    """Own rule: could rounding have changed a decision?

    Our own measure for the rounding is eps * cond(columns P); it only decides when the
    exact method is run.  Doubt: a multiplier within that of its tolerance, or a positive y
    within that of 0.
    """
    cond = float(np.linalg.cond(S[:, P])) if P else 1.0
    err = 4 * EPS * cond
    outside = np.ones(len(w), dtype=bool)
    outside[P] = False
    near = w > tol - err * size * size_t
    near &= (w > 0) | (err * size * size_t > tol)
    return bool(np.any(near & outside)
                or (P and np.min(y[P]) <= err * np.linalg.norm(y[P])))


# Exact arithmetic: every double is an integer times a power of two.

EXACT_WORK = 400000         # integer multiplications; own limit, a few seconds at worst


class _TooLarge(Exception):
    pass


def _rounded(q):
    try:
        return float(q)
    except OverflowError:
        return math.inf if q > 0 else -math.inf


def _exact_residual(C, d, x):
    x = [(j, Fraction(v)) for j, v in enumerate(x) if v != 0]
    return [Fraction(float(d[i])) - sum(Fraction(float(C[i, j])) * v for j, v in x)
            for i in range(len(d))]


def _integers(v):
    """(list of integers k, e) with v = k 2^e exactly."""
    parts = [float(u).as_integer_ratio() for u in v]
    q = max((den for _, den in parts), default=1)           # powers of two
    k = [num * (q // den) for num, den in parts]
    g = math.gcd(*k) or 1
    low = (g & -g).bit_length() - 1
    return [u >> low for u in k], low - (q.bit_length() - 1)


def _solve_integers(A):
    """Solve A[:, :-1] z = A[:, -1] by elimination without fractions; None if singular.

    Every division below is exact.  Let D = last, the determinant of the leading c rows
    and columns, and M(i, q) the determinant of those bordered by row i and column q: an
    integer, the entry here.  Plain elimination has M(i, q) / D in its place.  Its next step is
    M(i, q) / D - M(i, c) M(c, q) / (M(c, c) D); times the new leading determinant M(c, c)
    that is (M(c, c) M(i, q) - M(i, c) M(c, q)) / D, again a bordered determinant, so an
    integer.  Exchanging rows changes signs only.
    """
    k = len(A)
    last = 1
    for c in range(k):
        p = next((i for i in range(c, k) if A[i][c]), None)
        if p is None:
            return None
        A[c], A[p] = A[p], A[c]
        top, pivot = A[c], A[c][c]
        for i in range(c + 1, k):
            row, h = A[i], A[i][c]
            A[i] = [0] * (c + 1) + [(pivot * row[q] - h * top[q]) // last
                                    for q in range(c + 1, k + 1)]
        last = pivot
    z = [Fraction(0)] * k
    for i in reversed(range(k)):
        z[i] = (A[i][k] - sum(A[i][q] * z[q] for q in range(i + 1, k))) / Fraction(A[i][i])
    return z


def _exact_nonneg(C, d, P, limits, maxiter, S, ec, ed2):
    """The method of [LH] in rational arithmetic, started from the columns P.

    Here its proof holds literally: w[j] > 0 makes column j independent of P (the residual
    is orthogonal to P) and its new coefficient positive, and the norm falls strictly.
    Returns two states (x, lambda, steps, stopped by maxiter): the end, where each
    multiplier is within limits[j] (None if the work limit came first), and the first one
    on the way where all others were within _noise (None if there was none).
    """
    m, n = C.shape
    work = m * n * (n + 3) // 2
    if work > EXACT_WORK:
        raise _TooLarge
    cols, ex = zip(*(_integers(C[:, j]) for j in range(n)))
    rhs, ed = _integers(d)
    G = [[0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i, n):
            G[i][j] = G[j][i] = sum(map(int.__mul__, cols[i], cols[j]))
    g = [sum(map(int.__mul__, c, rhs)) for c in cols]

    def fit(P):
        nonlocal work
        work += len(P) ** 3
        if work > EXACT_WORK:
            raise _TooLarge
        return _solve_integers([[G[i][j] for j in P] + [g[i]] for i in P])

    def advance(P, z):
        z = list(z)
        y = fit(P)
        while any(v <= 0 for v in y):
            step = min(z[i] / (z[i] - v) for i, v in zip(P, y) if v <= 0)
            for i, v in zip(P, y):
                z[i] += step * (v - z[i])
            P = [i for i in P if z[i] > 0]
            y = fit(P)
        z = [Fraction(0)] * n
        for i, v in zip(P, y):
            z[i] = v
        return z

    P = list(P)
    z = [Fraction(0)] * n
    y = fit(P)
    if y is None:
        P, y = [], []
    while any(v <= 0 for v in y):                   # any positive fit is a valid start
        P = [i for i, v in zip(P, y) if v > 0]
        y = fit(P)
    for i, v in zip(P, y):
        z[i] = v
    steps = 0
    candidate = None

    def state(limited):
        return [z[j] * Fraction(2) ** (ed - ex[j]) for j in range(n)], w, steps, limited

    t = _ldexp(d, -ed2)
    while True:
        w = [(g[j] - sum(G[j][i] * z[i] for i in P)) * Fraction(2) ** (ex[j] + ed)
             for j in range(n)]
        above = [j for j in range(n) if j not in P and w[j] > limits[j]]
        if not above:
            return state(False), candidate
        free = above
        if candidate is None:
            work += m * (len(P) + 1)
            unit = Fraction(2) ** (ed - ed2)
            r = np.array([float((rhs[i] - sum(cols[j][i] * z[j] for j in P)) * unit)
                          for i in range(m)])
            ys = np.array([_rounded(z[j] * Fraction(2) ** (int(ec[j]) - ex[j]) * unit)
                           for j in range(n)])
            noise = _noise(S, t, ys, r)
            free = [j for j in above if noise[j] < math.inf
                    and w[j] > Fraction(float(noise[j])) * Fraction(2) ** int(ec[j] + ed2)]
            if not free:
                candidate = state(False)
                free = above
        if steps >= maxiter:
            return state(True), candidate
        P = sorted(P + [max(free, key=w.__getitem__)])
        try:
            z = advance(P, z)
        except _TooLarge:
            if candidate is None:
                raise
            return None, candidate
        P = [i for i in range(n) if z[i] > 0]
        steps += 1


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
