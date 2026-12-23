"""QR decomposition by Householder reflections with limited column pivoting,
in the compact form that R's qr() shows ($qr, $qraux, $rank, $pivot).

Sources: [G] R. A. van de Geijn, "Notes on Householder QR Factorization",
University of Texas at Austin: sections 2.1, 2.2, Figure 2 (one reflection)
Figure 4 (the sweep over the columns), sections 3 and 5 with Figure 7 (the
order of the reflections in Q and t(Q) y).  [H] R's help page of qr: tol =
1e-07, columns of near-zero 2-norm go to the right edge.  Names in quotes are
recorded programs, lm-qr-* in rill-tests/lm/test_6.R.

The reflection, derived from [G] 2.1.  For x != 0 let s = ||x|| with the sign
of x[0], and v = x + s e1; then H = I - v v'/tau, tau = v'v/2, maps x to
-s e1.  Any multiple of v gives the same H.  Take u = v/s = x/s + e1.  Then
    u'u/2 = (x'x/s^2 + 2 x[0]/s + 1)/2 = 1 + x[0]/s = u[0],
so that H = I - u u'/u[0]: the one number u[0] (between 1 and 2) is both the
first element of u and the divisor.  It is kept in qraux, the rest of u below
the diagonal, -s on the diagonal.  R shows this normalisation: for the
one column 3 0 4 qraux is 1.6 = 1 + 3/5, below it 4/5, on the diagonal -5.
"""

import math

from .eval import NotSupported

# Safe range for a column's norm, derived.  |u| <= 2, so by Cauchy and Schwarz
# every partial sum of u'y is at most 2 |y| and every element of y + t u at
# most 3 |y|: no overflow below HIGH.  Above LOW, the roundings that matter
# (2**-53 of the norm) are above 2**-1022, so that nothing is lost to underflow.
# Inside it nothing is scaled: a column (1e-100, 1e240) keeps its small element
# ('wide-response', 'wide-columns', 'wide-lead').
_LOW = math.ldexp(1.0, -960)
_HIGH = math.ldexp(1.0, 1020)


class QR:
    __slots__ = ("cols", "qraux", "rank", "pivot", "n", "vs")

    def __init__(self, cols, qraux, rank, pivot, n, vs):
        self.cols = cols
        self.vs = vs  # the reflections, (tau, v) or None
        self.qraux = qraux
        self.rank = rank
        self.pivot = pivot
        self.n = n


def _norm(x):
    """(s, e, z) with x = z * 2**e and s = ||z||; e = 0 and z = x if safe."""
    s = math.hypot(*x)
    if _LOW < s < _HIGH:
        return s, 0, x
    big = max(map(abs, x), default=0.0)
    if big == 0.0:
        return 0.0, 0, x
    # A power of two scales exactly; only elements below about 2**-970 of the
    # largest can lose digits, far below the last bit of the norm.  They could
    # matter only for a tol as small as that; lm() has 1e-7.
    e = math.frexp(big)[1]
    z = [math.ldexp(a, -e) for a in x]
    return math.hypot(*z), e, z


def _unscale(x, e):
    if e == 0:
        return x
    try:
        return [math.ldexp(a, e) for a in x]
    except OverflowError:
        # (a norm beyond the largest double: the diagonal can't be shown)
        raise NotSupported("a result beyond double precision") from None


# The arrangement of the arithmetic is our own and plain: sums of products by
# math.sumprod (Python's documentation: "extended precision"), so that a zero
# in exact arithmetic is mostly 0 here too; back substitution by columns, each
# product and each sum rounded.  So last bits differ from R's, where they
# depend on the processor too: the residual that is 0 in exact arithmetic of
# lm(y ~ x), y = 1 3 2 5 4 and x = 0, is 2.220446e-16, 1.180569e-16 or 0 with
# one R 4.5.3 on three of them.
def _add(t, u, y):
    """y + t u."""
    return [b + t * a for a, b in zip(u, y)]


def _reflect(v, y, k):
    """y[k:] := (I - v v'/tau) y[k:], in place; v = (tau, elements)."""
    tau, v = v
    tail = y[k:]
    # The sum first, then the division, as in [G], Figure 4.
    t = -math.sumprod(v, tail) / tau
    if t != 0.0:
        y[k:] = _add(t, v, tail)


# How far an element can be from its exact value, derived; u = 2**-53, y the
# column before a reflection, |y| its norm.  One reflection adds at most
# 15 u |y| < _STEP |y|: v[0] is off by 3 u (hypot 2 u, the sum u), which turns
# v by 3 u and so moves the image by 6 u |y|; -v'y / tau is off by 3 u (each
# sumprod rounds once, and the division), and |t v| <= 2 |y|: 6 u |y|; the
# product 2 u |y|, the sum u |y|.  And where the column that gave the reflection
# was itself off by err, with s left of it: v is off by at most 2 err, |v| is at
# least sqrt(2) |s|, so v turns by sqrt(2) err/|s| and the image moves by twice
# that: _TURN err/|s| |y|.  (First order; no n, since sumprod rounds once.)
_STEP = 8 * math.ldexp(1.0, -52)
_TURN = 2 * math.sqrt(2.0)


def _error(col, k, turn):
    """Bound for the error of col[k:] after k reflections.  Reflections keep
    norms, so what the column was before the i-th is the norm of col[i:] now."""
    return math.fsum((_STEP + turn[i]) * math.hypot(*col[i:]) for i in range(k))


def decompose(cols, n, tol=1e-7):
    # R refuses a tol that is not finite.
    if not math.isfinite(tol):
        raise NotSupported("tol must be finite")
    p = len(cols)
    work, size, expo = [], [], []
    for c in cols:
        if len(c) != n:
            raise ValueError("each column must have n elements")
        # Each column gets its own power of two (nearly always 2**0).  This
        # changes neither the reflections nor the comparison below, in which
        # both sides belong to the same column.
        s, e, z = _norm(c)
        work.append(list(z))
        size.append(s)
        expo.append(e)
    pivot = list(range(1, p + 1))
    qraux = [0.0] * p
    vs = [None] * p
    turn = [0.0] * p  # how far reflection k can be turned by the error before it
    free = p  # columns from this place on have been moved to the right edge
    for k in range(min(n, p)):
        while True:
            # Our own choice: the norm of what is left is computed anew when
            # the column arrives at place k, not updated step by step.  Only
            # this column is tested ('lazy'), and its reflection needs the
            # norm anyway, so it costs one more pass per moved column only.
            s, e, x = _norm(work[k][k:])
            if k >= free:
                break  # moved columns are not tested again ('shift')
            left = math.ldexp(s, e)
            # Fixed by recordings of $pivot, $rank and $qraux: tol times the
            # column's OWN norm at the start ('ref-low', 'ref-high',
            # 'ref-small-first', 'ref-big', 'ref-small': not the largest, the
            # first, or a fixed size), not the norm at an earlier step
            # ('two-steps').  Equality keeps the column: R's qr(c(3, 0, 4),
            # tol = 1) has rank 1, with tol = 1 + 2^-52 rank 0.  Nothing left at all is
            # less than any tol > 0 times a norm, and a zero column is moved
            # too ('zero-column'), but not with tol = 0.
            if not (left < tol * size[k] or (left == 0.0 and tol > 0.0)):
                break
            # To the right edge ([H]); those behind it move up by one: fixed by
            # recordings of $pivot ('shift', 'lazy').
            for a in (work, size, expo, pivot):
                a.append(a.pop(k))
            free -= 1
        # The last row has nothing below it to remove: no reflection, the
        # sign stays.  Fixed by recordings of $qr and $qraux ('last-row',
        # 'last-row-sign', 'n1neg').
        if k == n - 1 or s == 0.0:
            continue
        # The sign of the first element, 0 and -0 as plus ('zero-lead',
        # 'negzero-lead'): no cancellation in u[0], [G] 2.1.  An element that
        # may be nothing but rounding error counts as 0 here, so that noise
        # doesn't choose the sign ('noise-zero'); its value stays.  Then u[0] is
        # 1 - |x[0]/s| with a tiny x[0]/s: nothing cancels in that either.
        left = math.ldexp(s, e)
        err = _error(work[k], k, turn)
        turn[k] = _TURN * err / left
        if math.ldexp(x[0], e) < -err:
            s = -s
        # The reflection itself is applied with v = x + s e1 and tau = v'v/2,
        # scaled by the power of two that brings |s| into 1/2...1: so whole
        # numbers with a whole norm stay exact, and what is 0 in exact
        # arithmetic is 0 ('exact-zero', 'exact-dependent').
        f = -math.frexp(s)[1]
        v = [math.ldexp(a, f) for a in x]
        v[0] += math.ldexp(s, f)
        vs[k] = 0.5 * math.sumprod(v, v), v
        u = [a / s for a in x]
        u[0] += 1.0
        qraux[k] = u[0]
        work[k][k:] = u
        work[k][k] = math.ldexp(-s, e)
        # All columns behind, the moved ones too ('moved').
        for j in range(k + 1, p):
            _reflect(vs[k], work[j], k)
    for j in range(p):
        top = min(j + 1, n)
        if expo[j]:
            work[j][:top] = _unscale(work[j][:top], expo[j])
        # Without a reflection qraux holds the size of what is left in the
        # last row ('last-row', 'n1neg').
        if n and j >= n - 1:
            qraux[j] = abs(work[j][n - 1])
    return QR(work, qraux, min(free, n), pivot, n, vs)


def _apply(q, y, back):
    """t(Q) y, or Q y if back: the first `rank` reflections: 'effects'."""
    if len(y) != q.n:
        raise ValueError("y must have n elements")
    s, e, z = _norm(y)
    out = list(z)
    # Q = H1 H2 ... Hr ([G], section 3) and each H is symmetric (2.1), so t(Q)
    # applies H1 first (section 5, Figure 7) and Q applies it last.
    order = range(min(q.rank, q.n - 1))
    for k in reversed(order) if back else order:
        if q.vs[k] is not None:
            _reflect(q.vs[k], out, k)
    return _unscale(out, e)


def qty(q, y):
    return _apply(q, y, False)


def coef(q, effects):
    """Back substitution in the leading rank x rank triangle, by columns.

    A number is a pair (m, e) for m 2**e, m from frexp: doubles whose exponent
    has no limit.  Each product, quotient and sum is rounded as a double's, but
    nothing overflows or underflows on the way between columns of very
    different sizes ('coef-range')."""
    r = q.rank
    b = [math.frexp(a) for a in effects[:r]]
    for k in range(r - 1, -1, -1):
        c = [math.frexp(a) for a in q.cols[k][: k + 1]]
        m, e = c[k]
        if m == 0.0:
            # Only possible with tol <= 0.
            raise NotSupported("a kept column in which nothing is left")
        t, f = math.frexp(b[k][0] / m)
        f += b[k][1] - e
        b[k] = t, f
        if t:
            for i in range(k):
                b[i] = _minus(b[i], t * c[i][0], f + c[i][1])
    out = [_double(m, e) for m, e in b]
    return out + [None] * (len(q.cols) - r)


def _double(m, e):
    """m 2**e as a double: Inf where it is too large ('coef-inf')."""
    try:
        return math.ldexp(m, e)
    except OverflowError:
        return math.copysign(math.inf, m)


def _minus(a, m, e):
    """The pair a - m 2**e.  The smaller term is shifted: exact, but where it is
    below 2**-900 of the other, far below the last bit."""
    if m == 0.0:
        return a
    if a[0] == 0.0:
        d, f = -m, e
    elif a[1] >= e:
        d, f = a[0] - math.ldexp(m, e - a[1]), a[1]
    else:
        d, f = math.ldexp(a[0], a[1] - e) - m, e
    d, g = math.frexp(d)
    return d, f + g


def residuals(q, effects):
    """Q (0, ..., 0, effects behind the rank): not y minus the fit, which
    gives other last bits (cases lm-zero-column and lm-large-offset)."""
    r = q.rank
    return _apply(q, [0.0] * r + list(effects[r:]), True)
