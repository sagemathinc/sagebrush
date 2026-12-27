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
"Own rule" marks a choice of Sagebrush that no page or paper prescribes (design/matlab.md lists them): the points of the
search and the parabola's point, what a 0 on a stretch means, the growth test of exitflag -5, single precision, the floor
of a tolerance, and the order finite, Inf, NaN of the two minimizers.

Callback: out(state, info) with state 'init', 'iter' or 'done' [outfun].  info is a dict
with x, fval, iteration, funccount and procedure.  A true return value from 'init' or
'iter' stops the solver with exitflag -1; 'done' comes exactly once, also after a stop,
and its return value is ignored.
"""

import heapq
import math
import struct
from dataclasses import dataclass, field

import numpy as np

EPS = 2.0 ** -52                    # spacing of doubles at 1
REALMAX = math.ldexp(2.0 - EPS, 1023)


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


def _real(value, where):
    """What the function returned, as a float: Inf and NaN stay what they are."""
    v = _scalar(value)
    if isinstance(v, complex):
        raise Refusal('the function returned a complex value at %s' % (where,))
    return v


def _rank(v):
    """Own rule for minima: Inf is worse than every finite value, NaN worse than Inf."""
    return (math.inf, 1) if v != v else (v, 0)


# ---------------------------------------------------------------- 1. zeros

class _Format:
    """The caller's floating-point format: points are rounded to it before f sees them."""

    def __init__(self, single):
        self.single = bool(single)
        self.largest = math.ldexp(2.0 - 2.0 ** -23, 127) if single else REALMAX
        self.eps = 2.0 ** -23 if single else EPS
        self.tiny = 2.0 ** -126 if single else 2.0 ** -1022     # smallest normal number

    def point(self, p):
        """p in the format; beyond the largest number, the largest number."""
        if not abs(p) < self.largest:
            return math.copysign(self.largest, p)
        return float(np.float32(p)) if self.single else p

    def spacing(self, p):
        """Distance from |p| to the next number of the format."""
        if self.single:
            return float(np.spacing(np.float32(min(abs(p), self.largest / 2))))
        return math.ulp(p)

    def rank(self, p):
        """The number of p when all numbers of the format are counted upward from 0."""
        form = '<fi' if self.single else '<dq'
        n, = struct.unpack('<' + form[2], struct.pack(form[:2], p))
        top = 1 << (31 if self.single else 63)
        return n if n >= 0 else -(n + top)

    def ranked(self, n):
        form = '<fi' if self.single else '<dq'
        v, = struct.unpack(form[:2], struct.pack('<' + form[2], abs(n)))
        return v if n >= 0 else -v

    def start(self, value, name):
        v = _finite(value, name)
        if abs(v) > self.largest:
            raise Refusal('%s is not finite in single precision' % name)
        return self.point(v)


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
        return math.copysign(math.inf, x)


def _outward(x0):
    """Points beyond x0, away from zero: x0 + 2**e |x0|."""
    for e in _growth():
        yield x0 + _scaled(x0, e)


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


def _foreseen(x0, f0, one, other, eps):
    """Own rule: where the parabola through three points says that f changes its sign.

    one = (p, f(p)) and other are two further points.  Returns a point a quarter of the
    way beyond the nearest zero of the parabola, but no further than halfway to its second
    zero, so two close zeros are parted.  If it has no zero, the point where its |value| is
    least.  None if there is none, if it is further off than |x0| (1 if x0 = 0), or if it
    lies across 0 from x0.
    """
    h = abs(one[0] - x0)
    top = max(abs(f0), abs(one[1]), abs(other[1]))
    y0 = f0 / top
    s, t = (one[0] - x0) / h, (other[0] - x0) / h
    ds, dt = (one[1] / top - y0) / s, (other[1] / top - y0) / t
    a = (ds - dt) / (s - t)
    b = ds - a * s
    if abs(a) <= 8 * eps:                           # only rounding of the values
        if b == 0:
            return None
        near, far = -y0 / b, math.inf
    else:
        disc = b * b - 4 * a * y0
        if disc > 0:
            q = -0.5 * (b + math.copysign(math.sqrt(disc), b))
            near, far = sorted((q / a, y0 / q), key=abs)
        else:
            near = far = -0.5 * b / a
    if not abs(near) * h <= (abs(x0) or 1.0):
        return None
    extra = 0.25 * abs(near)
    if near * far > 0:
        extra = min(extra, 0.5 * abs(far - near))
    root = x0 + near * h
    p = x0 + (near + math.copysign(extra, near)) * h
    if x0 != 0:
        if not root * math.copysign(1.0, x0) > 0:
            return None
        if not p * math.copysign(1.0, x0) > 0:      # f may be undefined there (log, sqrt)
            p = 0.5 * root
    return p


class _End(Exception):
    """The search is over: flag, reason, and the bracket."""

    def __init__(self, flag, reason, a=None, b=None):
        self.args = (flag, reason, a, b)


def find_bracket(f, x0, maxfev=None, out=None, single=False):
    """Search on both sides of x0 for a sign change.  The sequence is our own rule.

    Each step tries one point on each side: x0(1 + r), and x0/(1 + r) down to x0/17 and
    then through the other sign, -r|x0|; r = 1/16, 1/8, ..., 1024 and then ever faster to
    the largest number of the format.  x0 = 0: r and -r.  After the first step up to two
    single points are tried where a parabola through the values foresees a change of sign
    (_foreseen), so that a pair of zeros nearer than the first step isn't passed over.  f may
    be undefined at these two.  The bracket is a pair of neighbours among the points tried.

    A value 0 (own rules).  At x0 it is a zero: the caller gave the point.  Elsewhere it is
    one if f isn't 0 any more just beside it.  Else f is 0 on a stretch, or has only died
    out there, like exp(-1000): the edge of the stretch is closed in on and _died_out
    decides.  A true stretch gives its zero next to the edge; otherwise the search goes on.

    single: to be set if x0 or the values of f are single.  The points are rounded to single
    precision and stay finite in it, and its smallest numbers are the bottom of the values.

    Flags [fzero]: -3 NaN or Inf met, -4 complex met, -6 no sign change up to the largest
    number, -1 stopped by out.  0 for maxfev is our own (the page has no such limit).
    """
    fmt = _Format(single)
    x0 = fmt.start(x0, 'x0')
    maxfev = _limit(maxfev, 'maxfev')
    history = []
    steps = 0
    sides = _search_sides(x0)
    way = (1.0, -1.0) if x0 >= 0 else (-1.0, 1.0)   # direction of each side
    tried = ([], [])                                # (x, f(x)) of each side, outward
    start = None
    dead = [None, None]                             # last nonzero point before a died-out 0

    def look(p, s, optional=False):
        """f(p), kept in order of distance; None if f is undefined at an optional point."""
        if len(history) >= maxfev:
            raise _End(0, 'evaluation limit reached during the search')
        v = _scalar(f(p))
        history.append((p, v))
        bad = isinstance(v, complex) or not math.isfinite(v)
        if bad and optional:
            return None
        if bad:
            inner = tried[s][-1] if tried[s] else start
            if isinstance(v, complex):
                raise _End(-4, 'complex function value during the search', inner, (p, v))
            raise _End(-3, 'NaN or Inf function value during the search', inner, (p, v))
        tried[s].append((p, v))
        tried[s].sort(key=lambda q: way[s] * q[0])
        return v

    def judge(p, v, s):
        """Ends the search if f(p) = v shows a zero or a change of sign."""
        inside = [q for q in tried[s] if way[s] * q[0] < way[s] * p and q[1] != 0]
        inner = inside[-1] if inside else start
        if v != 0:
            if _differ(inner[1], v):
                raise _End(1, 'sign change found', inner, (p, v))
            return
        if dead[s] == inner[0]:                     # still in the stretch judged before
            return
        beside = fmt.point(p + way[s] * abs(0.5 * p - 0.5 * inner[0]) / 64)
        if beside != p and look(beside, s, optional=True) != 0:
            raise _End(1, 'exact zero met', (p, v), (p, v))
        # Halve between the nonzero and the 0 point, counting the numbers between them.
        low, high = fmt.rank(inner[0]), fmt.rank(p)
        edge, flat = inner, (p, v)
        while abs(high - low) > 1:
            mid = (low + high) // 2
            q = fmt.ranked(mid)
            u = look(q, s, optional=True)
            if u is None:                           # undefined there: nothing is shown
                dead[s] = edge[0]
                return
            if u == 0:
                high, flat = mid, (q, u)
            elif _differ(edge[1], u):
                raise _End(1, 'sign change found', edge, (q, u))
            else:
                low, edge = mid, (q, u)
        seen = [abs(u) for q, u in history if not isinstance(u, complex) and math.isfinite(u)]

        def off(k):
            """|f| at k numbers from the edge, away from the stretch."""
            n = low + k if low > high else low - k
            if abs(n - low) >= abs(fmt.rank(start[0]) - low):
                return abs(start[1])
            u = look(fmt.ranked(n), s, optional=True)
            return math.nan if u is None else abs(u)

        if _died_out(edge, off, max(seen), fmt):
            dead[s] = edge[0]
        else:
            raise _End(1, 'the function is 0 on a stretch that begins here', flat, flat)

    def report(p, v):
        ends = [side[-1] if side else start for side in tried]
        if _say(out, 'iter', p, v, 0, len(history), 'search', phase='search', a=ends[0][0],
                fa=ends[0][1], b=ends[1][0], fb=ends[1][1], intervaliteration=steps):
            raise _End(-1, 'stopped by the output function')

    def step(points):
        """One step of the search: [(side, point, optional), ...]."""
        nonlocal steps
        steps += 1
        last = start
        end = None
        for s, p, optional in points:
            try:
                v = look(p, s, optional)
                if v is None:
                    continue
                last = (p, v)
                judge(p, v, s)
            except _End as stop:
                if stop.args[0] != 1:
                    raise
                end = stop
                break
        report(*last)
        if end:
            raise end

    try:
        v = _scalar(f(x0))
        history.append((x0, v))
        start = (x0, v)
        if isinstance(v, complex):
            raise _End(-4, 'complex function value during the search')
        if not math.isfinite(v):
            raise _End(-3, 'NaN or Inf function value during the search')
        if _say(out, 'init', x0, v, 0, 1, 'initial', phase='search', a=x0, fa=v, b=x0,
                fb=v, intervaliteration=0):
            raise _End(-1, 'stopped by the output function')
        if v == 0:
            raise _End(1, 'x0 is a zero', start, start)
        first = True
        while True:
            points = []
            for s in (0, 1):
                known = [q[0] for q in tried[s]]
                for p in sides[s]:
                    p = fmt.point(p)
                    if way[s] * p > way[s] * x0 and p not in known:
                        points.append((s, p, False))
                        break
            if not points:
                break
            step(points)
            if first and len(points) == 2 and tried[0] and tried[1]:
                one, other = tried[0][0], tried[1][0]
                for _ in range(2):
                    p = _foreseen(x0, v, one, other, fmt.eps)
                    p = x0 if p is None else fmt.point(p)
                    s = 0 if way[0] * p > way[0] * x0 else 1
                    if p == x0 or p in (one[0], other[0]):
                        break
                    step([(s, p, True)])
                    found = [q for q in tried[s] if q[0] == p]
                    if not found:                   # undefined there
                        break
                    other = min(one, other, key=lambda q: abs(q[0] - p))
                    one = found[0]
            first = False
        raise _End(-6, 'no sign change detected')
    except _End as end:
        flag, reason, a, b = end.args
        ends = [side[-1] if side else start for side in tried]
        a, b = a or ends[0] or start, b or ends[1] or start
        return Bracket(a[0], b[0], a[1], b[1], flag, steps, len(history), reason, history)


def _died_out(edge, off, top, fmt):
    """Own rule: has f only died out to 0 beyond edge = (x, f(x)), its last nonzero point?

    off(k) is |f| at the k-th number of the format before the edge, top the largest |f| seen.
    (a) f runs into its 0 like a power of the distance, as max(x-1, 0) does: then |f| grows
    many times within the few numbers before the edge, whatever its scale.  A function that
    dies out hardly changes there.  At the bottom of the range the growth must also be that
    of a power, no faster: far from 0 the numbers are so wide apart that exp grows as well.
    (b) f hardly changes and drops to 0.  From the bottom of the range (subnormal, or a few
    times the smallest normal number) it has died out.  From an |f| at the rounding error of
    the numbers it was made of, it has died out too, as 1 - tanh(x), if it is small beside
    top or of the size of eps itself, the error of a difference of numbers near 1.  Any
    other drop is a jump, as in floor(x), and the 0 beyond it is true.
    """
    v = abs(edge[1])
    bits = 10 if fmt.single else 20
    bottom = v <= 4 * fmt.tiny
    far = off(1 << bits) / v
    if far >= 16:
        if not bottom:
            return False
        near = off(1 << (3 * bits // 4)) / v
        return not (near > 1 and math.log2(far) <= 8 * min(bits, math.log2(near)))
    if bottom:
        return True
    error = 4 * fmt.eps
    return (v <= error * max(top, abs(edge[0])) and v <= 0.01 * top) or error / 16 <= v <= error


def _looks_singular(look, seen, low, high, limits, fmt):
    """Own rule for flag -5: |f| grows without bound toward the change of sign.

    low, high = (x, f(x)) are the ends of the final bracket, seen the points the method
    tried itself (the values at the ends it was given say nothing here), limits the x that
    f may be asked at, look evaluates f.
    Without a new evaluation it is a zero if on one side a tried point further off has an
    |f| as large as the end's: f doesn't grow there.  Else f is looked at: inside the bracket by
    four halvings, or, if there is no room, at 8 times its width around it.  Near a pole of
    order k each halving of the distance multiplies |f| by 2^k; near a zero |f| falls; at a
    bounded jump it hardly changes.  Singular: every look shows growth, by 2 in all.
    """
    if not (math.isfinite(low[1]) and math.isfinite(high[1])):
        return True
    for end, side in ((low, [v for p, v in seen if p < low[0]]),
                      (high, [v for p, v in seen if p > high[0]])):
        if side and max(map(abs, side)) >= abs(end[1]):
            return False
    growth = 1.0
    width = high[0] - low[0]
    if width >= 32 * max(fmt.spacing(low[0]), fmt.spacing(high[0])):
        for _ in range(4):
            p = fmt.point(0.5 * low[0] + 0.5 * high[0])
            v = look(p)
            if not math.isfinite(v):
                return True
            end = low if (v > 0) == (low[1] > 0) else high
            if v == 0 or abs(v) <= abs(end[1]):
                return False
            growth *= abs(v) / abs(end[1])
            if end is low:
                low = (p, v)
            else:
                high = (p, v)
        return growth >= 2
    for end, p in ((low, low[0] - 8 * width), (high, high[0] + 8 * width)):
        if not limits[0] < p < limits[1]:
            continue
        v = look(fmt.point(p))
        if not abs(v) < abs(end[1]):
            return False
        growth *= abs(end[1]) / abs(v) if v else math.inf
    return growth >= 2


def zero(f, x0, tolx=EPS, maxiter=None, maxfev=None, out=None, single=False):
    """A zero of f by Brent's procedure `zero` [B4, sections 2 and 6].

    x0 is a start or a pair (a, b) with f(a), f(b) of opposite sign.  The final bracket
    is no longer than tolx + 2 eps|x| (2 delta, [B4] (2.9), with t = tolx/2), or than two
    or three neighbouring numbers if that is longer.
    Flags [fzero]: 1, -1, -3, -4, -5, -6; 0 for maxiter/maxfev is our own.
    One iteration is one evaluation after the two of the bracket; where the change of sign
    may be a pole, up to four more are made (_looks_singular).
    x0 or an interval end where f returns 0 is a zero of f, whatever f does elsewhere: the
    caller gave the point (own rule).  Otherwise an interval end where f is NaN, infinite
    or complex is refused.
    single: to be set if x0 or the values of f are single; the points are rounded to single
    precision and eps is 2^-23.
    """
    fmt = _Format(single)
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
        br = find_bracket(f, start[0], None if maxfev == math.inf else maxfev, out, single)
        history = br.history
        intervaliterations = br.intervaliterations
        if br.exitflag in (-1, 0):
            x, fx = min((h for h in history if not isinstance(h[1], complex)
                         and h[1] == h[1]), key=lambda h: abs(h[1]))
            return finish(x, fx, br.exitflag, br.reason, 'search')
        if br.exitflag != 1:
            return finish(math.nan, math.nan, br.exitflag, br.reason, 'search')
        a, b, fa, fb = br.a, br.b, br.fa, br.fb
        if a == b:
            return finish(a, fa, 1, br.reason, 'search')
    else:
        a = fmt.start(start[0], 'the interval end')
        b = fmt.start(start[1], 'the interval end')
        ends = []
        for p in (a, b):
            v = _scalar(f(p))
            history.append((p, v))
            ends.append(v)
        fa, fb = ends
        given = next(((p, v) for p, v in history if v == 0), None)
        if not given:
            for p, v in history:
                if not math.isfinite(_ordered(v, p)):
                    raise Refusal('the function is infinite at the interval end %r, so it '
                                  'has no sign there that tells of a zero' % p)
            if not _differ(fa, fb):
                raise Refusal('the function values at the interval endpoints must differ in '
                              'sign')
        x, fx = given or ((a, fa) if abs(fa) < abs(fb) else (b, fb))
        if _say(out, 'init', x, fx, 0, 2, 'initial', phase='zero', intervaliteration=0):
            return finish(x, fx, -1, 'stopped by the output function', 'initial')
        if given:
            return finish(x, fx, 1, 'an interval end is a zero', 'initial')

    def look(p):
        v = _scalar(f(p))
        history.append((p, v))
        return math.nan if isinstance(v, complex) else v

    limits = (min(a, b), max(a, b))
    known = len(history)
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
        delta = max(fmt.eps * abs(b) + 0.5 * tolx, fmt.spacing(b))
        m = 0.5 * (c - b)
        if not math.isfinite(m):
            m = 0.5 * c - 0.5 * b
        if fb == 0:
            return finish(b, fb, 1, 'exact zero', procedure)
        if abs(m) <= delta:
            low, high = sorted(((b, fb), (c, fc)))
            if _looks_singular(look, history[known:], low, high, limits, fmt):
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
        b = fmt.point(b + (d if abs(d) > delta else math.copysign(delta, m)))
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
    the quantity [fminbnd] prints.  It is never below the spacing of the doubles at x.
    Flags [fminbnd]: 1, 0, -1, -2 (a > b).

    Inf and NaN (own rule): they are worse than every finite value.  Where only such values
    were seen, nothing tells on which side the finite ones are.  So nothing is cut off, and
    the longest gap between the points tried is cut in golden section until a finite value
    appears; the method then starts there, between that point's two neighbours.  This
    goes on until maxiter or maxfev is reached, or no gap has a double inside that can be
    tried; the result is then a failure, flag 0.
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
    x = a + golden * (b - a)
    fx = _real(f(x), x)
    count, iterations = 1, 0
    d = e = 0.0
    procedure = 'initial'

    def finish(flag, reason):
        _say(out, 'done', x, fx, iterations, count, procedure)
        return Result(x, fx, flag, iterations, count, reason, algorithm=name)

    if _say(out, 'init', x, fx, 0, 1, procedure):
        return finish(-1, 'stopped by the output function')
    # The gaps as a heap: the longest first, the leftmost among equals.
    gaps = [(a - x, a, x), (x - b, x, b)]
    heapq.heapify(gaps)
    while not fx < math.inf:                        # Inf or NaN
        while gaps:
            minus, low, high = gaps[0]
            u = low - golden * minus
            if low < u < high:
                break
            heapq.heappop(gaps)                     # no double inside
        else:
            return finish(0, 'the function is NaN or Inf at every point tried, and no gap '
                          'between them can be divided any more')
        if iterations >= maxiter or count >= maxfev:
            return finish(0, 'iteration or evaluation limit reached; the function is NaN or '
                          'Inf at every point tried')
        fu = _real(f(u), u)
        count += 1
        iterations += 1
        procedure = 'golden'
        heapq.heapreplace(gaps, (low - u, low, u))
        heapq.heappush(gaps, (u - high, u, high))
        if _rank(fu) < _rank(fx):
            x, fx = u, fu
        if fx < math.inf:
            a, b = low, high
        if _say(out, 'iter', x, fx, iterations, count, procedure, trial=u, ftrial=fu):
            return finish(-1, 'stopped by the output function')
    w = v = x
    fw = fv = fx
    # Lengths are multiplied by a power of two in the parabola's products, which could
    # leave the range of the doubles; the factor cancels in p/q.
    unit = -math.frexp(b - a)[1]
    while True:
        left = x - a < b - x                        # x < m, the midpoint
        tol = max(root * abs(x) + tolx / 3, math.ulp(x))
        if max(x - a, b - x) <= 2 * tol:            # [B5] p. 74
            return finish(1, 'x is within the tolerance')
        if iterations >= maxiter or count >= maxfev:
            return finish(0, 'iteration or evaluation limit reached')
        p = q = r = 0.0
        if abs(e) > tol:                            # parabola through v, w, x
            xw = math.ldexp(x - w, unit)
            xv = math.ldexp(x - v, unit)
            r = xw * (fx - fv)
            q = xv * (fx - fw)
            p = xv * q - xw * r
            q = 2 * (q - r)
            if q > 0:
                p = -p
            else:
                q = -q
            r, e = e, d
        # Section 4: x + p/q must lie in (a, b).  (The listing prints "p < q(a - x)".)
        if (abs(p) < abs(0.5 * q * math.ldexp(r, unit))
                and q * math.ldexp(a - x, unit) < p < q * math.ldexp(b - x, unit)):
            procedure = 'parabolic'
            d = math.ldexp(p / q, -unit)
            u = x + d
            if u - a < 2 * tol or b - u < 2 * tol:
                d = tol if left else -tol
        else:
            procedure = 'golden'
            e = (b if left else a) - x
            d = golden * e
        u = x + (d if abs(d) >= tol else math.copysign(tol, d))
        fu = _real(f(u), u)
        ru = _rank(fu)                              # fx is finite, or -Inf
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
            if ru <= _rank(fw) or w == x:
                v, fv, w, fw = w, fw, u, fu
            elif ru <= _rank(fv) or v == x or v == w:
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
    Inf and NaN (own rule): every finite value is better than Inf, Inf better than NaN; the
    value given back is what f returned at x.  Where the best value isn't finite, the
    result is never a success.  A point beyond the largest double isn't tried; it counts
    as Inf.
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
        if not np.all(np.isfinite(p)):
            return math.inf
        count += 1
        return _real(f(p.copy()), p)

    def below(u, v):
        return _rank(u) < _rank(v)

    def finish(flag, reason):
        if flag == 0 and not math.isfinite(fs[0]):
            reason += '; no finite function value was found'
        _say(out, 'done', xs[0].copy(), fs[0], iterations, count, procedure)
        return Result(xs[0].copy(), fs[0], flag, iterations, count, reason,
                      algorithm='Nelder-Mead simplex direct search')

    def ranked(points, values):
        # sorted() is stable: among equals the earlier point keeps the lower index.
        order = sorted(range(len(values)), key=lambda i: _rank(values[i]))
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
        spread = fs[-1] - fs[0]                     # NaN or Inf: not converged
        if spread <= max(tolfun, 2 * EPS * abs(fs[0])) and math.isfinite(spread):
            # hypot neither under- nor overflows
            size = max(math.hypot(*(p - q)) for i, p in enumerate(xs) for q in xs[:i])
            if size <= max(tolx, 2 * EPS * math.hypot(*xs[0])):
                return finish(1, 'both tolerances are met')
        if iterations >= maxiter or count >= maxfev:
            return finish(0, 'iteration or evaluation limit reached')

        worst, fworst = xs[-1], fs[-1]
        with np.errstate(over='ignore', invalid='ignore'):
            mean = sum(xs[:-1]) / n
            if not np.all(np.isfinite(mean)):
                mean = sum(p / n for p in xs[:-1])
            r = 2 * mean - worst
            s = 3 * mean - 2 * worst
        fr = value(r)
        new = None
        if below(fr, fs[0]):
            fnew = value(s)
            if below(fnew, fr):
                new, procedure = s, 'expand'
            else:
                new, fnew, procedure = r, fr, 'reflect'
        elif below(fr, fs[-2]):                           # for n = 1, fs[-2] is fs[0]
            new, fnew, procedure = r, fr, 'reflect'
        elif below(fr, fworst):
            c = 1.5 * mean - 0.5 * worst
            fnew = value(c)
            if below(fnew, fr) or (fnew == fr and outside_tie == 'paper'):
                new, procedure = c, 'contract outside'
        else:
            c = 0.5 * mean + 0.5 * worst
            fnew = value(c)
            if below(fnew, fworst):
                new, procedure = c, 'contract inside'
        if new is None:
            procedure = 'shrink'
            xs = xs[:1] + [xs[0] + 0.5 * (p - xs[0]) for p in xs[1:]]
            xs, fs = ranked(xs, fs[:1] + [value(p) for p in xs[1:]])
        else:
            # Nonshrink ordering rule: the highest index that keeps the values sorted.
            k = n
            while k > 0 and below(fnew, fs[k - 1]):
                k -= 1
            xs = xs[:k] + [new] + xs[k:-1]
            fs = fs[:k] + [fnew] + fs[k:-1]
        iterations += 1
