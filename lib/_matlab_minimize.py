"""Root finding, one-dimensional and simplex minimization for fzero, fminbnd and fminsearch (lib/_matlab_funfun.py).

Written from public sources:
  [B4], [B5]  R. P. Brent, Algorithms for Minimization Without Derivatives,
              Prentice-Hall 1973, chapters 4 and 5 (the author's scan)
  [LRWW]      Lagarias, Reeds, Wright, Wright, Convergence properties of the Nelder-Mead simplex
              method in low dimensions, SIAM J. Optim. 9 (1998) 112-147
  [fzero], [fminbnd], [fminsearch]  these functions' pages in MathWorks' documentation
              (https://www.mathworks.com/help/matlab/ref/fzero.html and so on)
  [nonlin], [display], [outfun], [options], [roots]  its pages "Optimizing Nonlinear Functions", "Iterative
              Display", "Output Functions", "Setting Options" and "Roots of Scalar Functions"
  Not consulted: the Fortran fmin and zeroin of Forsythe, Malcolm and Moler.
"Own rule" marks a choice of Sagebrush that no page or paper prescribes (design/matlab.md lists them).

Callback: out(state, info) with state 'init', 'iter' or 'done' [outfun].  info is a dict
with x, fval, iteration, funccount and procedure.  A true return value from 'init' or
'iter' stops the solver with exitflag -1; 'done' comes exactly once, also after a stop,
and its return value is ignored.
"""

import math
from dataclasses import dataclass, field

import numpy as np

EPS = 2.0 ** -52                    # spacing of doubles at 1
REALMAX = math.ldexp(2.0 - EPS, 1023)
TINY = math.ldexp(1.0, -1022)       # smallest normal double


class Refusal(ValueError):
    """The input is an error by the pages, or its result isn't settled by them."""


@dataclass
class Result:
    x: object
    fval: object
    exitflag: int
    iterations: int
    funccount: int
    reason: str
    intervaliterations: int = 0
    algorithm: str = ''


@dataclass
class Bracket:
    """exitflag 1: f(a) and f(b) differ in sign, or a == b is an exact zero."""
    a: float
    b: float
    fa: float
    fb: float
    exitflag: int
    intervaliterations: int
    funccount: int
    reason: str
    history: list = field(default_factory=list)     # every (x, f(x)) evaluated


# ---------------------------------------------------------------- shared helpers

def _scalar(value):
    """One value of f as a float, or as a complex if it has an imaginary part."""
    v = np.asarray(value)
    if v.size != 1:
        raise Refusal('the function must return one number, not %d' % v.size)
    v = v.reshape(-1)[0]
    if isinstance(v, (complex, np.complexfloating)):
        return float(v.real) if v.imag == 0 else complex(v)
    return float(v)


def _ordered(value, where):
    """A value that can be compared: real and not NaN (Inf is allowed)."""
    v = _scalar(value)
    if isinstance(v, complex):
        raise Refusal('the function returned a complex value at %s' % (where,))
    if v != v:
        raise Refusal('the function returned NaN at %s' % (where,))
    return v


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


def _say(out, state, x, fval, iteration, funccount, procedure, **more):
    if out is None:
        return False
    info = dict(x=x, fval=fval, iteration=iteration, funccount=funccount,
                procedure=procedure, **more)
    return bool(out(state, info)) and state != 'done'


def _differ(u, v):
    """Opposite strict signs; no product, so nothing under- or overflows."""
    return (u < 0 < v) or (v < 0 < u)


# ---------------------------------------------------------------- 1. zeros

def _growth():
    """1/16, 1/8, ..., 1024 (doubling), then exponents growing by 2, 3, 4, ...  Own rule."""
    e, step = -4, 1
    while e <= 2200:                # past the ratio of any two doubles
        yield e
        if e >= 10:
            step += 1
        e += step


def _scaled(x, e):
    try:
        return math.ldexp(x, e)
    except OverflowError:
        return math.copysign(REALMAX, x)


def _outward(x0):
    """Points beyond x0, away from zero: x0 + 2**e |x0|, ending at realmax."""
    for e in _growth():
        p = x0 + _scaled(x0, e)
        if not abs(p) <= REALMAX:
            p = math.copysign(REALMAX, x0)
        yield p


def _inward(x0):
    """From x0 toward zero, x0 / (1 + 2**e) up to x0/17, then the other sign."""
    for e in range(-4, 5):
        yield x0 / (1.0 + 2.0 ** e)
    for e in _growth():
        yield _scaled(-x0, e)


def _from_zero(sign):
    for e in _growth():
        yield _scaled(sign, e)


def _search_sides(x0):
    if x0 == 0:
        return _from_zero(1.0), _from_zero(-1.0)
    return _outward(x0), _inward(x0)


def find_bracket(f, x0, maxfev=None, out=None):
    """Search on both sides of x0 for a sign change.  The sequence is our own rule.

    x0 != 0: one side runs x0(1 + r), the other x0/(1 + r) down to x0/17 and then through
    the other sign, -r|x0|; r = 1/16, 1/8, ..., 1024 and then ever faster to realmax.
    x0 = 0: r and -r.  Each step tries one point on each side.  The bracket is the last
    pair of neighbours on the side where the sign changed, not the whole searched range.

    Flags [fzero]: -3 NaN or Inf met, -4 complex met, -6 no sign change up to realmax,
    -1 stopped by out.  0 for maxfev is our own (the page has no such limit).
    """
    x0 = _finite(x0, 'x0')
    maxfev = _limit(maxfev, 'maxfev')
    history = []
    steps = 0

    def bad(v):
        if isinstance(v, complex):
            return -4, 'complex function value during the search'
        if not math.isfinite(v):
            return -3, 'NaN or Inf function value during the search'
        return None

    def result(a, b, fa, fb, flag, reason):
        return Bracket(a, b, fa, fb, flag, steps, len(history), reason, history)

    f0 = _scalar(f(x0))
    history.append((x0, f0))
    trouble = bad(f0)
    if trouble:
        return result(x0, x0, f0, f0, *trouble)
    if _say(out, 'init', x0, f0, 0, 1, 'initial', phase='search', a=x0, fa=f0, b=x0, fb=f0,
            intervaliteration=0):
        return result(x0, x0, f0, f0, -1, 'stopped by the output function')
    if f0 == 0:
        return result(x0, x0, f0, f0, 1, 'x0 is a zero')

    sides = _search_sides(x0)
    ends = [(x0, f0), (x0, f0)]
    alive = [True, True]
    while any(alive):
        steps += 1
        found = None
        moved = False
        for s in (0, 1):
            old = ends[s]
            p = next((q for q in sides[s] if q != old[0]), None)    # skip repeats
            if p is None:
                alive[s] = False
                continue
            if len(history) >= maxfev:
                steps -= not moved
                return result(ends[0][0], ends[1][0], ends[0][1], ends[1][1], 0,
                              'evaluation limit reached during the search')
            v = _scalar(f(p))
            history.append((p, v))
            moved = True
            trouble = bad(v)
            if trouble:
                return result(old[0], p, old[1], v, *trouble)
            ends[s] = (p, v)
            if v == 0:
                found = (ends[s], ends[s], 'exact zero met')
            elif _differ(f0, v):
                found = (old, ends[s], 'sign change found')
            if found:
                break
        if not moved:
            steps -= 1
            break
        # The display page lists the two ends of the searched range in this phase.
        stop = _say(out, 'iter', ends[s][0], ends[s][1], 0, len(history), 'search',
                    phase='search', a=ends[0][0], fa=ends[0][1], b=ends[1][0],
                    fb=ends[1][1], intervaliteration=steps)
        if stop:
            return result(ends[0][0], ends[1][0], ends[0][1], ends[1][1], -1,
                          'stopped by the output function')
        if found:
            (a, fa), (b, fb), why = found
            return result(a, b, fa, fb, 1, why)
    return result(ends[0][0], ends[1][0], ends[0][1], ends[1][1], -6,
                  'no sign change detected')


def _looks_singular(history, b, c):
    """Own rule for flag -5: the largest |f| seen sits at the sign change itself.

    Near a zero of a continuous function |f| is small there; near a pole it is
    larger than everywhere else that was looked at.
    """
    others = [abs(v) for p, v in history if p != b and p != c]
    ends = [abs(v) for p, v in history if p == b or p == c]
    return bool(others) and max(ends) > max(others)


def zero(f, x0, tolx=EPS, maxiter=None, maxfev=None, out=None):
    """A zero of f by Brent's procedure `zero` [B4, sections 2 and 6].

    x0 is a start or a pair (a, b) with f(a), f(b) of opposite sign.  The final bracket
    is no longer than tolx + 2 eps|x| (2 delta, [B4] (2.9), with t = tolx/2).
    Flags [fzero]: 1, -1, -3, -4, -5, -6; 0 for maxiter/maxfev is our own.
    One iteration is one evaluation after the two of the bracket.
    """
    tolx = _tolerance(tolx, 'tolx')
    maxiter = _limit(maxiter, 'maxiter')
    maxfev = _limit(maxfev, 'maxfev')
    start = np.asarray(x0).reshape(-1)
    if start.size not in (1, 2):
        raise Refusal('x0 must have one or two elements')
    iterations = intervaliterations = 0
    history = []

    def finish(x, fx, flag, reason, procedure):
        _say(out, 'done', x, fx, iterations, len(history), procedure, phase='zero',
             intervaliteration=intervaliterations)
        return Result(x, fx, flag, iterations, len(history), reason, intervaliterations,
                      'bisection, interpolation')

    if start.size == 1:
        br = find_bracket(f, start[0], None if maxfev == math.inf else maxfev, out)
        history = br.history
        intervaliterations = br.intervaliterations
        if br.exitflag in (-1, 0):
            x, fx = min(history, key=lambda h: abs(h[1]))
            return finish(x, fx, br.exitflag, br.reason, 'search')
        if br.exitflag != 1:
            return finish(math.nan, math.nan, br.exitflag, br.reason, 'search')
        a, b, fa, fb = br.a, br.b, br.fa, br.fb
    else:
        a = _finite(start[0], 'the interval end')
        b = _finite(start[1], 'the interval end')
        fa = _ordered(f(a), a)
        history.append((a, fa))
        fb = _ordered(f(b), b)
        history.append((b, fb))
        x, fx = (a, fa) if abs(fa) < abs(fb) else (b, fb)
        if fa != 0 and fb != 0 and not _differ(fa, fb):
            raise Refusal('the function values at the interval endpoints must differ in sign')
        if _say(out, 'init', x, fx, 0, 2, 'initial', phase='zero', intervaliteration=0):
            return finish(x, fx, -1, 'stopped by the output function', 'initial')

    procedure = 'initial'
    c, fc = a, fa
    d = e = b - a
    while True:
        if (fb > 0) == (fc > 0) and fb != 0:        # label int: the zero is in [a, b]
            c, fc = a, fa
            d = e = b - a
        if abs(fc) < abs(fb):                       # label ext: b is the best point
            a, b, c = b, c, b
            fa, fb, fc = fb, fc, fb
        delta = EPS * abs(b) + max(0.5 * tolx, TINY)
        m = 0.5 * c - 0.5 * b
        if fb == 0:
            return finish(b, fb, 1, 'exact zero', procedure)
        if abs(m) <= delta:
            if _looks_singular(history, b, c):
                return finish(b, fb, -5, 'the values grow toward the sign change', procedure)
            return finish(b, fb, 1, 'the bracket meets the tolerance', procedure)
        if iterations >= maxiter or len(history) >= maxfev:
            return finish(b, fb, 0, 'iteration or evaluation limit reached', procedure)

        procedure = 'bisection'
        if abs(e) < delta or abs(fa) <= abs(fb):
            d = e = m
        else:
            s = fb / fa
            if a == c:                              # linear interpolation
                p = 2 * m * s
                q = 1 - s
            else:                                   # inverse quadratic interpolation
                q = fa / fc
                r = fb / fc
                p = s * (2 * m * q * (q - r) - (b - a) * (r - 1))
                q = (q - 1) * (r - 1) * (s - 1)
            if p > 0:
                q = -q
            else:
                p = -p
            s, e = e, d
            # Comparisons with a NaN (from infinite values) are false: bisection.
            if 2 * p < 3 * m * q - abs(delta * q) and p < abs(0.5 * s * q):
                d = p / q
                procedure = 'interpolation'
            else:
                d = e = m
        a, fa = b, fb
        b += d if abs(d) > delta else math.copysign(delta, m)
        fb = _ordered(f(b), b)
        history.append((b, fb))
        iterations += 1
        # The end across the sign change from b is c, or a once b has passed to c's side.
        x, fx = (a, fa) if (fb > 0) == (fc > 0) else (c, fc)
        if abs(fb) <= abs(fx):
            x, fx = b, fb
        if _say(out, 'iter', x, fx, iterations, len(history), procedure, phase='zero',
                intervaliteration=intervaliterations):
            return finish(x, fx, -1, 'stopped by the output function', procedure)


# ---------------------------------------------------------------- 2. minimum in an interval

def minimum_in(f, a, b, tolx=1e-4, maxiter=500, maxfev=500, out=None):
    """A local minimum in (a, b) by Brent's `localmin` [B5, sections 4 and 8].

    tol = sqrt(eps)|x| + tolx/3, so Brent's error bound 3 tol is tolx + 3 sqrt(eps)|x|,
    the quantity [fminbnd] prints.  Flags [fminbnd]: 1, 0, -1, -2 (a > b).
    """
    a = _finite(a, 'the lower bound')
    b = _finite(b, 'the upper bound')
    tolx = _tolerance(tolx, 'tolx')
    maxiter = _limit(maxiter, 'maxiter')
    maxfev = _limit(maxfev, 'maxfev')
    name = 'golden section search, parabolic interpolation'
    if a > b:
        return Result(math.nan, math.nan, -2, 0, 0, 'the bounds are inconsistent',
                      algorithm=name)
    if not math.isfinite(b - a):
        raise Refusal('the interval is longer than the largest double')
    golden = (3 - math.sqrt(5)) / 2
    root = math.sqrt(EPS)
    x = w = v = a + golden * (b - a)
    fx = fw = fv = _ordered(f(x), x)
    count, iterations = 1, 0
    d = e = 0.0
    procedure = 'initial'

    def finish(flag, reason):
        _say(out, 'done', x, fx, iterations, count, procedure)
        return Result(x, fx, flag, iterations, count, reason, algorithm=name)

    if _say(out, 'init', x, fx, 0, 1, procedure):
        return finish(-1, 'stopped by the output function')
    while True:
        m = 0.5 * a + 0.5 * b
        tol = root * abs(x) + max(tolx / 3, TINY)
        if abs(x - m) <= 2 * tol - 0.5 * (b - a):
            return finish(1, 'x is within the tolerance')
        if iterations >= maxiter or count >= maxfev:
            return finish(0, 'iteration or evaluation limit reached')
        p = q = r = 0.0
        if abs(e) > tol:                            # parabola through v, w, x
            r = (x - w) * (fx - fv)
            q = (x - v) * (fx - fw)
            p = (x - v) * q - (x - w) * r
            q = 2 * (q - r)
            if q > 0:
                p = -p
            else:
                q = -q
            r, e = e, d
        # Section 4: x + p/q must lie in (a, b).  (The listing prints "p < q(a - x)".)
        if abs(p) < abs(0.5 * q * r) and q * (a - x) < p < q * (b - x):
            procedure = 'parabolic'
            d = p / q
            u = x + d
            if u - a < 2 * tol or b - u < 2 * tol:
                d = tol if x < m else -tol
        else:
            procedure = 'golden'
            e = (b if x < m else a) - x
            d = golden * e
        u = x + (d if abs(d) >= tol else math.copysign(tol, d))
        fu = _ordered(f(u), u)
        count += 1
        iterations += 1
        if fu <= fx:
            if u < x:
                b = x
            else:
                a = x
            v, fv, w, fw, x, fx = w, fw, x, fx, u, fu
        else:
            if u < x:
                a = u
            else:
                b = u
            if fu <= fw or w == x:
                v, fv, w, fw = w, fw, u, fu
            elif fu <= fv or v == x or v == w:
                v, fv = u, fu
        # [fminbnd]'s table shows the point just tried; x, fval here are the best so far.
        if _say(out, 'iter', x, fx, iterations, count, procedure, trial=u, ftrial=fu):
            return finish(-1, 'stopped by the output function')


# ---------------------------------------------------------------- 3. Nelder-Mead

def initial_simplex(x0):
    """x0 and n points, each with one component 5% larger, or 0.00025 if it is 0 [nonlin].

    Own rule: a component so small that 5% of it rounds away is treated as 0.
    """
    points = [x0.copy()]
    for i in range(x0.size):
        p = x0.copy()
        p[i] = x0[i] + 0.05 * x0[i]
        if p[i] == x0[i]:
            p[i] = 0.00025
        if not math.isfinite(p[i]):
            raise Refusal('x0 is too large for a simplex around it')
        points.append(p)
    return points


def simplex(f, x0, tolx=1e-4, tolfun=1e-4, maxiter=None, maxfev=None, out=None,
            outside_tie='page'):
    """Nelder-Mead minimisation, Algorithm NM of [LRWW, section 2].

    outside_tie: an outside contraction with f(c) == f(r) leads to a shrink by MathWorks'
    page [nonlin] ('page', "<", the default), and is accepted by the paper ('paper', "<=").
    Stops when both the diameter of the simplex is <= tolx and the spread of its values
    is <= tolfun (both measures defined in [LRWW]; both required by [fminsearch]).
    Iteration 1 is the evaluation of the initial simplex, as in [fminsearch]'s table.
    Flags [fminsearch]: 1, 0, -1.  No new iteration starts once a limit is reached.
    """
    if outside_tie not in ('paper', 'page'):
        raise Refusal("outside_tie must be 'paper' or 'page'")
    if np.iscomplexobj(x0):
        raise Refusal('x0 must be real')
    x0 = np.array(x0, dtype=float)
    if x0.ndim > 1 or x0.size == 0 or not np.all(np.isfinite(x0)):
        raise Refusal('x0 must be a nonempty 1-D array of finite real numbers')
    x0 = x0.reshape(-1)
    n = x0.size
    tolx = _tolerance(tolx, 'tolx')
    tolfun = _tolerance(tolfun, 'tolfun')
    maxiter = _limit(200 * n if maxiter is None else maxiter, 'maxiter')
    maxfev = _limit(200 * n if maxfev is None else maxfev, 'maxfev')
    count = iterations = 0
    procedure = ''

    def value(p):
        nonlocal count
        count += 1
        return _ordered(f(p.copy()), p)

    def finish(flag, reason):
        _say(out, 'done', xs[0].copy(), fs[0], iterations, count, procedure)
        return Result(xs[0].copy(), fs[0], flag, iterations, count, reason,
                      algorithm='Nelder-Mead simplex direct search')

    def ranked(points, values):
        # sorted() is stable: among equals the earlier point keeps the lower index.
        order = sorted(range(len(values)), key=values.__getitem__)
        return [points[i] for i in order], [values[i] for i in order]

    points = initial_simplex(x0)
    xs, fs = points[:1], [value(x0)]
    if _say(out, 'init', x0.copy(), fs[0], 0, count, procedure):
        return finish(-1, 'stopped by the output function')
    if count >= maxfev:
        return finish(0, 'iteration or evaluation limit reached')
    xs, fs = ranked(points, fs + [value(p) for p in points[1:]])
    iterations = 1
    procedure = 'initial simplex'

    while True:
        if _say(out, 'iter', xs[0].copy(), fs[0], iterations, count, procedure):
            return finish(-1, 'stopped by the output function')
        # Own rule: a tolerance below the rounding of x or f means that rounding.
        spread = fs[-1] - fs[0]                     # NaN if all are Inf: not converged
        if spread <= max(tolfun, 2 * EPS * abs(fs[0])) and math.isfinite(spread):
            size = max(float(np.linalg.norm(p - q)) for i, p in enumerate(xs) for q in xs[:i])
            if size <= max(tolx, 2 * EPS * float(np.linalg.norm(xs[0]))):
                return finish(1, 'both tolerances are met')
        if iterations >= maxiter or count >= maxfev:
            return finish(0, 'iteration or evaluation limit reached')

        worst, fworst = xs[-1], fs[-1]
        mean = sum(xs[:-1]) / n
        r = 2 * mean - worst
        fr = value(r)
        new = None
        if fr < fs[0]:
            s = 3 * mean - 2 * worst
            fnew = value(s)
            if fnew < fr:
                new, procedure = s, 'expand'
            else:
                new, fnew, procedure = r, fr, 'reflect'
        elif fr < fs[-2]:                           # for n = 1, fs[-2] is fs[0]
            new, fnew, procedure = r, fr, 'reflect'
        elif fr < fworst:
            c = 1.5 * mean - 0.5 * worst
            fnew = value(c)
            if fnew < fr or (fnew == fr and outside_tie == 'paper'):
                new, procedure = c, 'contract outside'
        else:
            c = 0.5 * mean + 0.5 * worst
            fnew = value(c)
            if fnew < fworst:
                new, procedure = c, 'contract inside'
        if new is None:
            procedure = 'shrink'
            xs = xs[:1] + [xs[0] + 0.5 * (p - xs[0]) for p in xs[1:]]
            xs, fs = ranked(xs, fs[:1] + [value(p) for p in xs[1:]])
        else:
            # Nonshrink ordering rule: the highest index that keeps the values sorted.
            k = n
            while k > 0 and fnew < fs[k - 1]:
                k -= 1
            xs = xs[:k] + [new] + xs[k:-1]
            fs = fs[:k] + [fnew] + fs[k:-1]
        iterations += 1
