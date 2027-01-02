"""The QR decomposition lm fits with (design/rill.md A3): LINPACK's Householder DQRDC with R's limited column
pivoting (R's help for qr: "dqrdc2"), in pure Python, behind a small interface (decompose, qty, coef, fitted)
that a QR on engine/nd can replace.

Each step l takes column l's Householder reflection, unless the column's norm below the diagonal has fallen
under tol times its original norm: then it is moved to the right-hand edge (the columns after it shift left),
the rank drops by one and pivot records the order, as R's qr() reports it (rank, pivot, qraux).  The norms are
recomputed at each step rather than downdated.

A matrix is a list of columns (lists of floats), n rows each.
"""

import math


class QR:
    """A decomposition: the columns of R (upper triangle) and of the Householder vectors (below it), qraux,
    rank and the 1-based pivot."""
    __slots__ = ("cols", "qraux", "rank", "pivot", "n")

    def __init__(self, cols, qraux, rank, pivot, n):
        self.cols, self.qraux, self.rank, self.pivot, self.n = cols, qraux, rank, pivot, n


def _norm(v, lo):
    s = 0.0
    scale = max((abs(a) for a in v[lo:]), default=0.0)
    if scale == 0:
        return 0.0
    for a in v[lo:]:
        s += (a / scale) ** 2
    return scale * math.sqrt(s)


def decompose(cols, n, tol=1e-7):
    """The QR decomposition of the n-row matrix whose columns are cols (copied)."""
    x = [list(c) for c in cols]
    p = len(x)
    pivot = list(range(1, p + 1))
    orig = [_norm(c, 0) for c in x]
    qraux = [0.0] * p
    k = p
    lup = min(n, p)
    l = 0
    while l < lup:
        # (limited pivoting: a column whose remaining norm is negligible against its original goes to the end, a
        # column of zeros too: R 4.5.3's lm(y ~ x) for x all 0 has rank 1 and an NA coefficient)
        while l < k and (orig[l] == 0 or _norm(x[l], l) < orig[l] * tol):
            x.append(x.pop(l))
            orig.append(orig.pop(l))
            pivot.append(pivot.pop(l))
            qraux.append(qraux.pop(l))
            k -= 1
        if l >= k:
            break
        if l < n - 1:
            _reflect(x, l, n, qraux)
        l += 1
    # (the dependent columns get reflections of their own, not counted in the rank, so that Q R is the whole matrix; a
    # column from the last row on has none, and qraux holds what stands there: rill-tests/basis/decomp/BASIS.md, rows 3
    # and 67, from what R 4.5.3 prints for qr())
    for l in range(k, min(n - 1, p)):
        _reflect(x, l, n, qraux)
    for l in range(n - 1, p):
        qraux[l] = abs(x[l][n - 1])
    return QR(x, qraux, min(k, lup), pivot, n)


def _reflect(x, l, n, qraux):
    """Column l's Householder reflection, applied to the columns after it."""
    col = x[l]
    nrmxl = _norm(col, l)
    if nrmxl != 0:
        if col[l] != 0:
            nrmxl = math.copysign(nrmxl, col[l])
        for i in range(l, n):
            col[i] /= nrmxl
        col[l] += 1.0
        for j in range(l + 1, len(x)):
            cj = x[j]
            t = 0.0
            for i in range(l, n):
                t -= col[i] * cj[i]
            t /= col[l]
            for i in range(l, n):
                cj[i] += t * col[i]
        qraux[l] = col[l]
        col[l] = -nrmxl


def qty(q, y):
    """t(Q) %*% y for a vector y (a new list)."""
    y = list(y)
    n = q.n
    for j in range(min(q.rank, n - 1)):
        if q.qraux[j] == 0:
            continue
        col = q.cols[j]
        diag = col[j]
        col[j] = q.qraux[j]
        t = 0.0
        for i in range(j, n):
            t -= col[i] * y[i]
        t /= col[j]
        for i in range(j, n):
            y[i] += t * col[i]
        col[j] = diag
    return y


def coef(q, effects):
    """The coefficients from t(Q) y, in pivoted order: the first rank solved from R, the rest None (R's NA)."""
    k = q.rank
    b = [0.0] * k
    for i in range(k - 1, -1, -1):
        s = effects[i]
        for j in range(i + 1, k):
            s -= q.cols[j][i] * b[j]
        b[i] = s / q.cols[i][i]
    return b + [None] * (len(q.cols) - k)


def fitted(q, effects):
    """Q %*% (the first rank effects, zeros below): the fitted values."""
    return _apply_q(q, list(effects[:q.rank]) + [0.0] * (q.n - q.rank))


def residuals(q, effects):
    """Q %*% (zeros, then the effects past rank): the residuals, as R computes them (not y minus the fit)."""
    return _apply_q(q, [0.0] * q.rank + list(effects[q.rank:q.n]))


def _apply_q(q, y):
    n = q.n
    for j in range(min(q.rank, n - 1) - 1, -1, -1):
        if q.qraux[j] == 0:
            continue
        col = q.cols[j]
        diag = col[j]
        col[j] = q.qraux[j]
        t = 0.0
        for i in range(j, n):
            t -= col[i] * y[i]
        t /= col[j]
        for i in range(j, n):
            y[i] += t * col[i]
        col[j] = diag
    return y
