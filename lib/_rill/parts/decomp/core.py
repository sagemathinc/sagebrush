"""Dense matrix decompositions on plain lists of floats; products of large matrices are the engine's.

A matrix is a list of columns.  Nothing here knows about R values; the row
numbers in the comments are those of rill-tests/basis/decomp/BASIS.md.
"""
import math
import operator
import random

from ...adapt import matmul

EPS = 2.0 ** -52
TINY, BOOST = 2.0 ** -960, 2.0 ** 200
LARGE = 40                                      # from this order on products are the engine's (row 142)
dot = math.sumprod
length = math.hypot


class NoConvergence(ArithmeticError):
    """An iteration did not settle within its limit."""


def dot_safe(a, b):
    """dot() for data that may hold infinities or overflow."""
    try:
        s = dot(a, b)
    except (OverflowError, ValueError):
        s = math.nan
    if math.isfinite(s):
        return s
    s = 0.0
    for x, y in zip(a, b):
        s += x * y
    return s


def turned(cols, m):
    """Rows of a matrix with m rows, as lists (its transpose)."""
    return [list(r) for r in zip(*cols)] if cols else [[] for _ in range(m)]


def unit(n, count=None):
    out = []
    for j in range(n if count is None else count):
        c = [0.0] * n
        c[j] = 1.0
        out.append(c)
    return out


def scale_exponent(cols):
    big = max((abs(x) for c in cols for x in c), default=0.0)
    return math.frexp(big)[1] if big else 0


def scaled(cols, e):
    return [[math.ldexp(x, -e) for x in c] for c in cols] if e else [c[:] for c in cols]


# ---------------------------------------------------------------- sign and phase

def leader(sizes):
    """Place of the first entry as large as the largest, but for 1e-8 of it (row 109)."""
    least = max(sizes) * (1.0 - 1e-8)
    return next(i for i, t in enumerate(sizes) if t >= least)


def opposite(v):
    return [-x if x else 0.0 for x in v]        # row 111


def leads_below_zero(v):
    return v[leader([abs(x) for x in v])] < 0


def in_phase(a, b):
    """The vector a + ib with length 1 and its leader real and positive (row 110)."""
    sizes = [length(x, y) for x, y in zip(a, b)]
    s, j = length(*sizes), leader(sizes)
    c, d = a[j] / sizes[j], b[j] / sizes[j]
    re = [(x * c + y * d) / s + 0.0 for x, y in zip(a, b)]
    im = [(y * c - x * d) / s + 0.0 for x, y in zip(a, b)]
    im[j] = 0.0
    return re, im


# ---------------------------------------------------------------- reflectors

class Reflector:
    """H = I - v v' / v[0], acting on the entries from `at` on."""
    __slots__ = ("at", "v")

    def __init__(self, at, v):
        self.at = at
        self.v = v

    def act(self, c):
        """c := H c, in place; c."""
        k, v = self.at, self.v
        part = c[k:k + len(v)]
        f = dot(v, part) / v[0]
        if f:
            c[k:k + len(v)] = [x - f * y for x, y in zip(part, v)]
        return c


def reflect(x, at, keep_if_done):
    """(Reflector or None, new first entry) taking x to a multiple of e1 (row 1)."""
    r = length(*x)
    if r == 0.0 or (keep_if_done and not any(x[1:])):
        return None, x[0]
    s = r if x[0] >= 0 else -r
    if r < TINY:                                # row 76
        x = [t * BOOST for t in x]
        v = [t / math.copysign(length(*x), s) for t in x]
    else:
        v = [t / s for t in x]
    v[0] += 1.0
    return Reflector(at, v), -s


def forth(refl, c):
    """Q' c for Q = H1 H2 ..."""
    for h in refl:
        if h:
            h.act(c)
    return c


def forth_plain(refl, c):
    """forth() for a column with infinities or NaN (row 73)."""
    for h in refl:
        if h:
            part = c[h.at:h.at + len(h.v)]
            t = sum(map(operator.mul, h.v, part)) / h.v[0]
            c[h.at:h.at + len(h.v)] = [x - y * t for x, y in zip(part, h.v)]
    return c


def back(refl, c):
    """Q c"""
    for h in reversed(refl):
        if h:
            h.act(c)
    return c


# ---------------------------------------------------------------- QR

class Factored:
    """A[, order] = Q R.  cols[j] holds R's entries in its first rows."""

    def __init__(self, m, cols, refl, order, rank, rest):
        self.m, self.cols, self.refl = m, cols, refl
        self.order, self.rank, self.rest = order, rank, rest


def factor(cols, m, tol=None):
    """Householder QR.  tol given: weak columns move to the end (row 5);
    tol None: the longest remaining column comes next (row 6)."""
    cols = [c[:] for c in cols]
    p = len(cols)
    order = list(range(p))
    refl = []
    if tol is not None:
        first = [length(*c) for c in cols]
        good, weak = [], []
        for j in range(p):
            k = len(good)
            c = cols[j]
            forth(refl, c)
            if k >= m:                          # no rows left: nothing to test
                good.append(j)
                continue
            if length(*c[k:]) < tol * (first[j] or 1.0):   # row 71
                weak.append(j)
                continue
            good.append(j)
            if k < m - 1:                       # row 3: the last row stays
                h, c[k] = reflect(c[k:], k, False)
                if h:
                    c[k + 1:] = [0.0] * (m - k - 1)
                refl.append(h)
        rank = min(len(good), m)
        # a weak column met early has not seen the later reflectors
        for j in weak:
            c = cols[j][:]
            start = sum(1 for g in good if g < j)
            forth(refl[start:], c)
            cols[j] = c
        order = good + weak
        cols = [cols[j] for j in order]
        for k in range(len(good), min(m - 1, p)):   # row 67: weak columns go on
            h, cols[k][k] = reflect(cols[k][k:], k, False)
            refl.append(h)
            if h:
                cols[k][k + 1:] = [0.0] * (m - k - 1)
                for c in cols[k + 1:]:
                    h.act(c)
        rest = [length(*c[min(j, m - 1):]) if m else 0.0 for j, c in enumerate(cols)]
        return Factored(m, cols, refl, order, rank, rest)
    for k in range(min(m, p)):
        sizes = [length(*c[k:]) for c in cols[k:]]
        j = k + max(range(p - k), key=sizes.__getitem__)
        cols[k], cols[j] = cols[j], cols[k]
        order[k], order[j] = order[j], order[k]
        h, cols[k][k] = reflect(cols[k][k:], k, True)
        if h:
            cols[k][k + 1:] = [0.0] * (m - k - 1)
            for c in cols[k + 1:]:
                h.act(c)
        refl.append(h)
    return Factored(m, cols, refl, order, min(m, p), None)


def upper_solve(cols, y, n):
    """R x = y for the leading n x n upper triangle."""
    y = y[:n]
    for j in range(n - 1, -1, -1):
        t = y[j] = y[j] / cols[j][j]
        c = cols[j]
        for i in range(j):
            y[i] -= t * c[i]
    return y


# ---------------------------------------------------------------- symmetric

def rotation(a, b):
    """c, s, r with [c s; -s c] (a, b)' = (r, 0)'"""
    if b == 0.0:
        return 1.0, 0.0, a
    r = length(a, b)
    return a / r, b / r, r


def turn(p, q, c, s):
    return [c * x + s * y for x, y in zip(p, q)], [c * y - s * x for x, y in zip(p, q)]


def tridiagonal(a):
    """Q'AQ = T from the lower triangle: reflectors, diagonal, next diagonal."""
    n = len(a)
    a = [[a[j][i] if i >= j else a[i][j] for i in range(n)] for j in range(n)]
    refl, d, e = [], [], []
    for k in range(n - 2):
        col = a[0]
        d.append(col[0])
        h, b = reflect(col[1:], k + 1, True)
        e.append(b)
        rest = [c[1:] for c in a[1:]]
        if h:
            v, v1 = h.v, h.v[0]
            p = [dot(c, v) / v1 for c in rest]
            f = dot(p, v) / (2.0 * v1)
            w = [x - f * y for x, y in zip(p, v)]
            rest = [[x - y * wj - z * vj for x, y, z in zip(c, v, w)]
                    for c, vj, wj in zip(rest, v, w)]
        refl.append(h)
        a = rest
    if n > 1:
        d += [a[0][0], a[1][1]]
        e.append(a[0][1])
    else:
        d.append(a[0][0])
    return refl, d, e


def negligible(x, a, b, whole):
    """Rows 60 and 87."""
    return abs(x) <= EPS * 0.5 * (abs(a) + abs(b)) or abs(x) <= EPS * EPS * whole


def secular_root(d, w, k):
    """Root k of 1 + sum w_i/(d_i - x) (rows 24, 130): distances d_i - x, x."""
    n = len(d)
    last = k == n - 1
    width = math.fsum(w) if last else d[k + 1] - d[k]

    def look(gap):
        """value, slope below and above k, sum of sizes"""
        q = [a / g for a, g in zip(w, gap)]
        left, right = math.fsum(q[:k + 1]), math.fsum(q[k + 1:])
        dl = math.fsum(a / g for a, g in zip(q[:k + 1], gap))
        dr = math.fsum(a / g for a, g in zip(q[k + 1:], gap[k + 1:]))
        return 1.0 + left + right, dl, dr, 1.0 + right - left

    base = d[k]
    lo, hi = 0.0, width
    t = width / 2.0
    away = [x - base for x in d]
    if not last:
        f = look([x - t for x in away])[0]
        if f < 0:                               # nearer to the upper pole
            base = d[k + 1]
            away = [x - base for x in d]
            lo, hi, t = -width / 2.0, 0.0, -width / 2.0
        else:
            hi = t
    for _ in range(200):
        gap = [x - t for x in away]
        if 0.0 in gap:
            break
        f, dl, dr, size = look(gap)
        if abs(f) <= 4.0 * EPS * size:
            break
        if f < 0:
            lo = t
        else:
            hi = t
        a = gap[k]
        if last:
            c = f - a * dl
            step = a + a * a * dl / c if c > 0 else math.nan
        else:
            b = gap[k + 1]
            c = f - a * dl - b * dr
            q = (a + b) * f - a * b * (dl + dr)
            r = a * b * f
            disc = math.sqrt(max(q * q - 4.0 * c * r, 0.0))
            step = 2.0 * r / (q + disc) if q > 0 else (
                (q - disc) / (2.0 * c) if c else math.nan)
        new = t + step
        if not lo < new < hi:
            new = lo + (hi - lo) / 2.0
        if new == t or new == lo or new == hi:
            break
        t = new
    return [x - t for x in away], base + t


def without_smallest(g, loss):
    """Places of the couplings that stay when as many of the smallest as fit into
    `loss` are taken for 0 together (row 128)."""
    room = loss / (2.0 * length(*g)) if any(g) else math.inf
    by_size = sorted(range(len(g)), key=lambda i: abs(g[i]))
    gone, k = 0.0, 0
    while k < len(g) and (more := length(gone, g[by_size[k]])) <= room:
        gone, k = more, k + 1
    return sorted(by_size[k:])


def groups_of(d, places, loss):
    """`places` cut into runs whose values lie within `loss` of the first (row 129)."""
    runs = []
    for i in places:
        if runs and d[i] - d[runs[-1][0]] <= loss:
            runs[-1].append(i)
        else:
            runs.append([i])
    return runs


def join(d1, z1, d2, z2, b, ends):
    """Eigenpairs of diag(d1, d2) + gg' with the vectors z1 above and z2 below
    (rows 23, 127 to 130).  ends: the vectors stand for their first and last entry
    only, in and out (row 116)."""
    root = math.sqrt(abs(b))
    g = [root * z[-1] for z in z1] + [math.copysign(root, b) * z[0] for z in z2]
    if ends:
        z1, z2 = [z[:1] for z in z1], [z[-1:] for z in z2]
    n1, n2 = len(z1[0]), len(z2[0])
    d = d1 + d2
    q = [z + [0.0] * n2 for z in z1] + [[0.0] * n1 + z for z in z2]
    up = [True] * len(d1) + [False] * len(d2)   # which half of a vector isn't 0
    low = [not t for t in up]
    order = sorted(range(len(d)), key=d.__getitem__)
    d, g, q, up, low = ([v[i] for i in order] for v in (d, g, q, up, low))

    loss = EPS * max(max(-d[0], d[-1], 0.0) + dot(g, g), 2.0 ** -800)
    heads = []                                  # places that stay coupled
    for run in groups_of(d, without_smallest(g, loss), loss):
        first = run[0]
        heads.append(first)
        if len(run) > 1:
            h, g[first] = reflect([g[i] for i in run], 0, False)
            for i, column in zip(run, turned([h.act(list(r)) for r in zip(*(q[i] for i in run))], len(run))):
                q[i] = column
            both = any(up[i] for i in run), any(low[i] for i in run)
            for i in run:
                up[i], low[i] = both

    if heads:
        poles, weights = [d[i] for i in heads], [g[i] ** 2 for i in heads]
        zeros = [secular_root(poles, weights, k) for k in range(len(heads))]
        away = turned([gap for gap, _ in zeros], len(heads))    # away[i][k] = pole i - zero k
        fresh = []
        for i, p in enumerate(poles):           # couplings that have exactly these zeros
            square = -away[i][i]
            for k, other in enumerate(poles):
                if k != i:
                    square *= -away[i][k] / (other - p)
            fresh.append(math.copysign(math.sqrt(abs(square)), g[heads[i]]))
        above = [k for k, i in enumerate(heads) if up[i]]
        below = [k for k, i in enumerate(heads) if low[i]]
        above_rows = turned([q[heads[k]][:n1] for k in above], n1)
        below_rows = turned([q[heads[k]][n1:] for k in below], n2)
        mixed = []
        for i, (gap, x) in zip(heads, zeros):
            u = [a / t for a, t in zip(fresh, gap)]
            size = length(*u)
            u = [t / size for t in u]
            d[i] = x
            mixed.append(([u[k] for k in above], [u[k] for k in below]))
        if len(heads) < LARGE or ends:
            for i, (ua, ub) in zip(heads, mixed):
                q[i] = [dot(r, ua) for r in above_rows] + [dot(r, ub) for r in below_rows]
        else:
            tops = matmul(turned(above_rows, len(above)), [ua for ua, _ in mixed], True)
            lows = matmul(turned(below_rows, len(below)), [ub for _, ub in mixed], True)
            for i, top, low_ in zip(heads, tops, lows):
                q[i] = top + low_
    order = sorted(range(len(d)), key=d.__getitem__)
    return [d[i] for i in order], [q[i] for i in order]


def tri_eigen(d, e, vectors=True):
    """Ascending eigenvalues of a tridiagonal matrix, and vectors or (row 116) their
    first and last entries.  Torn down to pieces of size 1 (row 115)."""
    n = len(d)
    if n == 1:
        return d[:], [[1.0]] if vectors else [[1.0, 1.0]]
    m = n // 2
    b = e[m - 1]
    d1, d2 = d[:m], d[m:]
    d1[-1] -= abs(b)
    d2[0] -= abs(b)
    return join(*tri_eigen(d1, e[:m - 1], vectors), *tri_eigen(d2, e[m:], vectors),
                b, not vectors)


def diagonal_order(d):
    """Places of the values d in descending order; of equal ones the later place comes first."""
    return sorted(range(len(d)), key=d.__getitem__)[::-1]


def diagonal_eigen(d):
    order = diagonal_order(d)
    vecs = []
    for i in order:
        c = [0.0] * len(d)
        c[i] = 1.0
        vecs.append(c)
    return [d[i] for i in order], vecs


def sym_eigen(a, vectors=True):
    """Descending eigenvalues and vectors; only the lower triangle is read."""
    n = len(a)
    if not any(any(a[j][j + 1:]) for j in range(n)):
        return diagonal_eigen([a[j][j] for j in range(n)])
    low = [[a[j][i] if i >= j else 0.0 for i in range(n)] for j in range(n)]
    ex = scale_exponent(low)
    refl, d, e = tridiagonal(scaled(low, ex))
    vals, vecs = tri_eigen(d, e, vectors)
    vals = [math.ldexp(x, ex) for x in reversed(vals)]
    if not vectors:
        return vals, None
    out = []
    for z in reversed(vecs):
        v = back(refl, z)
        out.append(opposite(v) if leads_below_zero(v) else v)   # row 109
    return vals, out


def hermitian_eigen(a, vectors=True):
    """The same for complex columns (row 96): unitary reflectors, then the phases
    of the second diagonal are moved into the vectors."""
    n = len(a)
    if not any(any(a[j][j + 1:]) for j in range(n)):
        vals, vecs = diagonal_eigen([a[j][j].real for j in range(n)])
        return vals, [[complex(x) for x in v] for v in vecs]
    ex = math.frexp(max(max(abs(x.real), abs(x.imag)) for j in range(n)
                        for x in a[j][j:]))[1]
    small = lambda x: complex(math.ldexp(x.real, -ex), math.ldexp(x.imag, -ex))
    low = [[small(x) for x in a[j][j:]] for j in range(n)]
    m = [[complex(low[j][0].real) if i == j else low[j][i - j] if i > j else
          low[i][j - i].conjugate() for i in range(n)] for j in range(n)]
    refl, d, e = [], [], []
    while m:
        x = m[0][1:]
        d.append(m[0][0].real)
        m = [c[1:] for c in m[1:]]
        if len(x) < 2 or not any(x[1:]):
            refl.append(None)
            e += x[:1]
            continue
        r = length(*(abs(t) for t in x))
        phase = x[0] / abs(x[0]) if x[0] else 1.0 + 0j
        v = [t / r / phase for t in x]
        v[0] = complex(v[0].real + 1.0)
        v1 = v[0].real
        e.append(-phase * r)
        p = [sum(c[i] * t for c, t in zip(m, v)) / v1 for i in range(len(v))]
        f = sum(t.conjugate() * y for t, y in zip(v, p)).real / (2.0 * v1)
        w = [y - f * t for y, t in zip(p, v)]
        m = [[y - s * wj.conjugate() - t * vj.conjugate() for y, s, t in zip(c, v, w)]
             for c, vj, wj in zip(m, v, w)]
        refl.append(v)
    phases = [1.0 + 0j]
    for t in e:
        phases.append(phases[-1] * (t / abs(t) if t else 1.0))
    vals, vecs = tri_eigen(d, [abs(t) for t in e], vectors)
    vals = [math.ldexp(x, ex) for x in reversed(vals)]
    if not vectors:
        return vals, None
    out = []
    for z in reversed(vecs):
        c = [x * y for x, y in zip(phases, z)]
        for k in range(len(refl) - 1, -1, -1):
            v = refl[k]
            if v:
                f = sum(t.conjugate() * y for t, y in zip(v, c[k + 1:])) / v[0].real
                c[k + 1:] = [y - f * t for y, t in zip(c[k + 1:], v)]
        re, im = in_phase([t.real for t in c], [t.imag for t in c])
        out.append([complex(x, y) for x, y in zip(re, im)])
    return vals, out


# ---------------------------------------------------------------- SVD


def factor_plain(cols, m):
    """QR without any exchange."""
    cols = [c[:] for c in cols]
    refl = []
    for k in range(min(m, len(cols))):
        h, cols[k][k] = reflect(cols[k][k:], k, True)
        if h:
            cols[k][k + 1:] = [0.0] * (m - k - 1)
            for c in cols[k + 1:]:
                h.act(c)
        refl.append(h)
    return Factored(m, cols, refl, list(range(len(cols))), min(m, len(cols)), None)


def orthogonal_columns(x, z):
    """Jacobi rotations on the columns x (and z along) until every pair is
    orthogonal relative to its lengths (row 16)."""
    n = len(x)
    limit = EPS * max(8.0, math.sqrt(len(x[0]) if x else 1.0))
    size = [length(*c) for c in x]
    big = n >= LARGE
    for sweep in range(60):
        moved = False
        if big:
            unitx = [[t / s for t in c] if s else c for c, s in zip(x, size)]
            cosines = matmul(turned(unitx, len(x[0])), unitx, True)
            pairs = [(i, j) for i in range(n - 1) for j in range(i + 1, n) if abs(cosines[i][j]) > limit]
        else:
            pairs = [(i, j) for i in range(n - 1) for j in range(i + 1, n)]
        for i, j in pairs:
            a, b = size[i], size[j]
            if a == 0.0 or b == 0.0:
                continue
            g = dot([t / a for t in x[i]], x[j]) / b    # cosine
            if abs(g) <= limit or min(a, b) < TINY:     # row 112
                continue
            moved = True
            q = (b / a - a / b) / (2.0 * g)
            t = math.copysign(1.0, q) / (abs(q) + length(1.0, q))
            c = 1.0 / math.sqrt(1.0 + t * t)
            s = -c * t
            x[i], x[j] = turn(x[i], x[j], c, s)
            z[i], z[j] = turn(z[i], z[j], c, s)
            size[i], size[j] = length(*x[i]), length(*x[j])
        if not moved:
            return size
    raise NoConvergence


def fill_basis(cols, n):
    """Orthonormal columns for the None entries of cols (length n)."""
    have = [c for c in cols if c is not None]
    if len(have) == len(cols):
        return cols
    f = factor_plain(have, n)
    spare = (back(f.refl, [float(i == j) for i in range(n)]) for j in range(len(have), n))
    return [next(spare) if c is None else c for c in cols]


def svd_values_vectors(cols, m):
    """A = U diag(d) V' for m >= n: d descending, U (m x n), V (n x n) (row 15)."""
    n = len(cols)
    ex = scale_exponent(cols)
    a = scaled(cols, ex)
    f = factor(a, m)
    x = [[f.cols[j][i] if j >= i else 0.0 for j in range(n)] for i in range(n)]  # R'
    if n >= LARGE:                              # row 17
        gram = matmul(turned(x, n), x, True)
        _, z = sym_eigen(gram)
        x = matmul(x, z, True)
    else:
        z = unit(n)
    size = orthogonal_columns(x, z)
    order = sorted(range(n), key=lambda i: -size[i])
    d = [size[i] for i in order]
    w = fill_basis([[t / size[i] for t in x[i]] if size[i] >= TINY else None
                    for i in order], n)
    for j, i in enumerate(order):               # row 112: a filled one leans to its column
        if size[i] < TINY and dot(w[j], [t * BOOST for t in x[i]]) < 0:
            w[j] = opposite(w[j])
    v = []
    for c in w:
        r = [0.0] * n
        for i, j in enumerate(f.order):
            r[j] = c[i]
        v.append(r)
    u = [back(f.refl, z[i] + [0.0] * (m - n)) for i in order]
    return [math.ldexp(t, ex) for t in d], u, v


def svd(cols, m, nu, nv):
    """d, U (nu columns), V (nv columns); signs by row 109, for one row or column by row 79."""
    n = len(cols)
    if m >= n:
        d, u, v = svd_values_vectors(cols, m)
    else:
        d, v, u = svd_values_vectors(turned(cols, m), n)
    if not (nu or nv):
        return d, [], []
    if len(d) > 1:
        for j in range(len(d)):
            if leads_below_zero(u[j]):
                u[j], v[j] = opposite(u[j]), opposite(v[j])
        return (d, fill_basis(u[:nu] + [None] * (nu - len(u)), m),
                fill_basis(v[:nv] + [None] * (nv - len(v)), n))
    if n == 1 or not any(v[0][1:]):             # row 79: one column v = 1, one row u = -1 or 1
        s = v[0][0]
    else:
        s = u[0][0] if u[0][0] * v[0][0] < 0 else -u[0][0]
    if s < 0:
        u, v = [[-x for x in u[0]]], [[-x for x in v[0]]]
    return (d, fill_basis(u[:nu] + [None] * (nu - len(u)), m),
            fill_basis(v[:nv] + [None] * (nv - len(v)), n))


# ---------------------------------------------------------------- LU

def lu(cols):
    """Rows of L and U together, row order, sign; None sign if a pivot is 0."""
    n = len(cols)
    rows = turned(cols, n)
    order = list(range(n))
    sign, singular = 1.0, False
    for k in range(n):
        j = k
        for i in range(k + 1, n):
            if abs(rows[i][k]) > abs(rows[j][k]):
                j = i
        if j != k:
            rows[k], rows[j] = rows[j], rows[k]
            order[k], order[j] = order[j], order[k]
            sign = -sign
        top = rows[k]
        p = top[k]
        if p == 0.0:
            singular = True
            continue
        tail = top[k + 1:]
        for i in range(k + 1, n):
            r = rows[i]
            if r[k]:
                f = r[k] = r[k] / p
                r[k + 1:] = [x - f * y for x, y in zip(r[k + 1:], tail)]
    return rows, order, sign, singular


class LuSolver:
    """x -> A^-1 x and x -> A'^-1 x from one LU."""

    def __init__(self, cols):
        self.n = len(cols)
        self.rows, self.order, _, self.singular = lu(cols)
        self.cols = turned(self.rows, self.n)

    def solve(self, b):
        n, rows = self.n, self.rows
        x = [b[i] for i in self.order]
        for i in range(n):
            x[i] -= dot_safe(rows[i][:i], x[:i])
        for i in range(n - 1, -1, -1):
            x[i] = (x[i] - dot_safe(rows[i][i + 1:], x[i + 1:])) / rows[i][i]
        return x

    def solve_turned(self, b):
        n, cols = self.n, self.cols
        y = b[:]
        for i in range(n):
            y[i] = (y[i] - dot_safe(cols[i][:i], y[:i])) / cols[i][i]
        for i in range(n - 1, -1, -1):
            y[i] -= dot_safe(cols[i][i + 1:], y[i + 1:])
        x = [0.0] * n
        for i, j in enumerate(self.order):
            x[j] = y[i]
        return x


# ---------------------------------------------------------------- Cholesky

def cholesky(cols):
    """R with R'R = A from the upper triangle; or the order that fails (int)."""
    out = []
    n = len(cols)
    for j in range(n):
        a, r = cols[j], []
        for i in range(j):
            q = out[i]
            r.append((a[i] - dot_safe(q[:i], r)) / q[i])
        p = a[j] - dot_safe(r, r)
        if p <= 0:
            return j + 1
        r.append(math.sqrt(p))
        out.append(r)
    return [r + [0.0] * (n - len(r)) for r in out]


def cholesky_pivot(cols, tol):
    """R, order, rank for a semi-definite matrix (row 37); beyond the rank R is 0."""
    n = len(cols)
    a = [[cols[max(i, j)][min(i, j)] for i in range(n)] for j in range(n)]
    order = list(range(n))
    done = []                                   # finished rows of R, by input column
    spent = [0.0] * n
    limit = 0.0
    rank = n
    if n and tol < 0:
        tol = n * EPS / 2.0 * max(a[i][i] for i in range(n))
    for k in range(n):
        best, value = k, a[order[k]][order[k]] - spent[order[k]]
        for i in range(k + 1, n):
            j = order[i]
            t = a[j][j] - spent[j]
            if t > value:
                best, value = i, t
        if value <= limit:
            rank = k
            break
        order[k], order[best] = order[best], order[k]
        limit = max(tol, 0.0)
        o = order[k]
        root = math.sqrt(value)
        row = [0.0] * n
        for i in range(k + 1, n):
            j = order[i]
            t = a[o][j]
            for q in done:
                t -= q[o] * q[j]
            row[j] = t / root
            spent[j] += row[j] ** 2
        row[o] = root
        done.append(row)
    out = []
    for j in range(n):
        c = [done[i][order[j]] if i < rank else 0.0 for i in range(j + 1)]
        out.append(c + [0.0] * (n - j - 1))
    return out, order, rank


# ---------------------------------------------------------------- condition

def norm_one(cols):
    return max((math.fsum(map(abs, c)) for c in cols), default=0.0)


def triangle_condition(r, n):
    """Estimate of the 1-norm condition of an upper triangle (row 45):
    R'y = d with d = +-1 chosen for growth, R x = y, |x|/|y|."""
    if any(r[j][j] == 0.0 for j in range(n)):
        return math.inf
    r = [r[j][:j + 1] for j in range(n)]
    r = scaled(r, scale_exponent(r))                                # row 78
    size = norm_one(r)
    y, p = [], [0.0] * n
    try:
        for j in range(n):
            piv = r[j][j]
            best = None
            for sg in (1.0, -1.0):
                t = (sg - p[j]) / piv
                q = [p[i] + r[i][j] * t for i in range(j + 1, n)]
                gain = abs(sg - p[j]) + math.fsum(map(abs, q))
                if best is None or gain > best[0]:
                    best = gain, t, q
            y.append(best[1])
            p[j + 1:] = best[2]
        y = scaled([y], scale_exponent([y]))[0]                     # row 92
        x = upper_solve(r, y, n)
        top, low = math.fsum(map(abs, x)), math.fsum(map(abs, y))
        k = size * (top / low)
    except (OverflowError, ZeroDivisionError, ValueError):
        return math.inf
    return math.inf if math.isnan(k) else k


def inverse_norm(n, solve, solve_turned):
    """Estimate of the 1-norm of the inverse (row 50)."""
    x, old, best = [1.0 / n] * n, None, 0.0
    for turn_no in range(5):
        y = solve(x)
        g = sum(map(abs, y))
        if not math.isfinite(g):                # row 114
            return math.inf
        if turn_no and g <= best:
            break
        best = max(best, g)
        signs = [1.0 if t >= 0 else -1.0 for t in y]
        if signs == old:
            break
        old = signs
        z = solve_turned(signs)
        if not all(map(math.isfinite, z)):
            return math.inf
        j = max(range(n), key=lambda i: abs(z[i]))
        if turn_no and abs(z[j]) <= dot_safe(z, x):
            break
        x = [0.0] * n
        x[j] = 1.0
    if n > 1:
        b = [(-1.0) ** i * (1.0 + i / (n - 1)) for i in range(n)]
        g = sum(map(abs, solve(b)))
        if not math.isfinite(g):
            return math.inf
        best = max(best, g / math.fsum(map(abs, b)))
    return best


def triangle_solver(cols, lower, turned_one):
    """b -> T^-1 b, or T'^-1 b, for the triangle as it stands (row 103)."""
    n = len(cols)
    lines = cols if turned_one else turned(cols, n)     # equations as lists
    down = lower != turned_one

    def solve(b):
        x = b[:]
        for i in range(n) if down else range(n - 1, -1, -1):
            known = slice(0, i) if down else slice(i + 1, n)
            x[i] = (x[i] - dot_safe(lines[i][known], x[known])) / lines[i][i]
        return x
    return solve


def reciprocal_condition(cols, row_sums=False, triangle=None):
    """1 / (|A| times the estimate of |A^-1|), in the 1-norm or, with row_sums, in
    the norm of the largest row sum (rows 50, 102, 103).  triangle: "U" or "L"."""
    n = len(cols)
    if n == 0:
        return math.inf
    a = scaled(cols, scale_exponent(cols))
    if triangle:
        if any(a[j][j] == 0.0 for j in range(n)):
            return 0.0
        pair = [triangle_solver(a, triangle == "L", t) for t in (False, True)]
    else:
        s = LuSolver(a)
        if s.singular:
            return 0.0
        pair = [s.solve, s.solve_turned]
    if row_sums:
        a, pair = turned(a, n), pair[::-1]
    try:
        k = norm_one(a) * inverse_norm(n, *pair)
    except (OverflowError, ZeroDivisionError, ValueError):
        return 0.0
    return 1.0 / k if k == k else 0.0


# ---------------------------------------------------------------- general eigen

def uneven(rows, i):
    """Exponent of the power of 2 nearest to sqrt(r / c), r and c the lengths of
    row and column i, diagonal included (row 80)."""
    r, c = length(*rows[i]), length(*(row[i] for row in rows))
    if r == 0.0 or c == 0.0:
        return 0
    return round((math.log2(r) - math.log2(c)) / 2.0)


def level(rows):
    """Exponents e with D^-1 A D even, D = diag(2^e); rows are changed in place.
    The most uneven index comes first in every round."""
    n = len(rows)
    total = [0] * n
    for _ in range(100):
        first = sorted(((-abs(uneven(rows, i)), i) for i in range(n)))
        if first[0][0] == 0:
            break
        for size, i in first:
            if size == 0:
                break
            e = uneven(rows, i)
            e = max(-400, min(400, total[i] + e)) - total[i]
            if e:
                total[i] += e
                up, down = 2.0 ** e, 2.0 ** -e
                rows[i] = [x * down for x in rows[i]]
                rows[i][i] *= up                # the diagonal stays
                for k, row in enumerate(rows):
                    if k != i:
                        row[i] *= up
    return total


def residual(rows, values, vectors):
    """Largest entry of A v - z v over all pairs, in units of n eps |A|, |A| the
    longest column (rows 81, 100)."""
    n, worst = len(rows), 0.0
    part = n * EPS * max(length(*c) for c in zip(*rows)) or 1.0
    for (re, im), (x, y) in zip(values, vectors):
        if im < 0:                              # the partner has been looked at
            continue
        for i, row in enumerate(rows):
            a = dot(row, x) - re * x[i] + im * y[i]
            b = dot(row, y) - re * y[i] - im * x[i] if im else 0.0
            t = length(a, b) / part
            if not t <= worst:
                worst = t if t == t else math.inf
    return worst


def mix_rows(h, k, v, start, stop):
    """Rows k.. of h := H times them, in the columns from `start` to before `stop`."""
    v1 = v[0]
    if len(v) == 3:
        a, b, c = v
        p, q, r = h[k], h[k + 1], h[k + 2]
        f = [(a * x + b * y + c * z) / v1 for x, y, z in zip(p[start:stop], q[start:stop], r[start:stop])]
        p[start:stop] = [x - a * t for x, t in zip(p[start:stop], f)]
        q[start:stop] = [x - b * t for x, t in zip(q[start:stop], f)]
        r[start:stop] = [x - c * t for x, t in zip(r[start:stop], f)]
    else:
        a, b = v
        p, q = h[k], h[k + 1]
        f = [(a * x + b * y) / v1 for x, y in zip(p[start:stop], q[start:stop])]
        p[start:stop] = [x - a * t for x, t in zip(p[start:stop], f)]
        q[start:stop] = [x - b * t for x, t in zip(q[start:stop], f)]


def mix_columns(h, k, v, stop, start=0):
    """Columns k.. of h := them times H, in the rows from `start` to before `stop`."""
    v1 = v[0]
    if len(v) == 3:
        a, b, c = v
        for row in h[start:stop]:
            x, y, z = row[k:k + 3]
            t = (a * x + b * y + c * z) / v1
            row[k:k + 3] = x - a * t, y - b * t, z - c * t
    else:
        a, b = v
        for row in h[start:stop]:
            x, y = row[k:k + 2]
            t = (a * x + b * y) / v1
            row[k:k + 2] = x - a * t, y - b * t


def hessenberg(h, z):
    n = len(h)
    for k in range(n - 2):
        r, b = reflect([h[i][k] for i in range(k + 1, n)], k + 1, True)
        if not r:
            continue
        v, v1, s = r.v, r.v[0], k + 1
        sums = [0.0] * (n - k)
        part = turned([row[k:] for row in h[s:]], n - k)
        sums = [dot(c, v) / v1 for c in part]
        for row, t in zip(h[s:], v):
            row[k:] = [x - t * y for x, y in zip(row[k:], sums)]
        for m in (h, z) if z is not None else (h,):
            for row in m:
                f = dot(row[s:], v) / v1
                if f:
                    row[s:] = [x - f * y for x, y in zip(row[s:], v)]
        h[s][k] = b
        for i in range(s + 1, n):
            h[i][k] = 0.0


def real_schur(h, z):
    """h to blocks of size 1 and 2 (pairs that are not real) by double shifts:
    the first column of (H - aI)(H - bI) starts a 3-entry bulge that
    reflectors push down and out (row 30)."""
    n = len(h)
    whole = max((abs(x) for r in h for x in r), default=0.0)
    noise = EPS * length(*(x for r in h for x in r))
    chance = random.Random(n)                   # own generator, fixed seed (row 82)
    hi, before = n - 1, 0
    tries, best, idle, slack = 0, math.inf, 0, 0.0
    while hi > 0:
        lo = hi
        while lo and abs(h[lo][lo - 1]) > slack and \
                not negligible(h[lo][lo - 1], h[lo - 1][lo - 1], h[lo][lo], whole):
            lo -= 1
        if lo:
            h[lo][lo - 1] = 0.0
        if lo != before:                        # something split off
            before, slack = lo, 0.0
        if lo >= hi - 1:
            if lo < hi:
                split_pair(h, z, lo)
            hi = lo - 1
            tries, best, idle, slack = 0, math.inf, 0, 0.0
            continue
        tries += 1
        if tries > 300:                          # row 83
            raise NoConvergence
        a, b, c, d = h[hi - 1][hi - 1], h[hi - 1][hi], h[hi][hi - 1], h[hi][hi]
        bc = b * c
        small = min(abs(h[hi][hi - 1]), abs(h[hi - 1][hi - 2]))
        if small <= best / 2.0:
            best, idle = small, 0
        else:
            idle += 1
            if idle == 10:                      # no headway: other shifts
                idle, best = 0, math.inf
                slack = min(2.0 * slack or noise, 16.0 * noise)     # row 98
                r = length(*h[hi][lo:hi + 1], *h[hi - 1][lo:hi + 1])
                x, y = chance.uniform(-r, r), chance.uniform(0.0, r)
                a = d = x                       # the pair x +- iy
                bc = -y * y
        p, q = h[lo][lo], h[lo + 1][lo]
        r, s = h[lo][lo + 1], h[lo + 1][lo + 1]
        # first column of (H - aI)(H - bI), by differences (row 107)
        x = [(p - a) * (p - d) - bc + r * q, q * ((p - a) + (s - d)), q * h[lo + 2][lo + 1]]
        for k in range(lo, hi):
            size = min(3, hi - k + 1)
            if k > lo:
                x = [h[i][k - 1] for i in range(k, k + size)]
            rf, b = reflect(x[:size], k, True)
            if not rf:
                continue
            left = k - 1 if k > lo else k
            if z is None:                       # row 106
                mix_rows(h, k, rf.v, left, hi + 1)
                mix_columns(h, k, rf.v, min(k + 4, hi + 1), lo)
            else:
                mix_rows(h, k, rf.v, left, n)
                mix_columns(h, k, rf.v, min(k + 4, hi + 1))
            if k > lo:
                h[k][k - 1] = b
                for i in range(k + 1, k + size):
                    h[i][k - 1] = 0.0
            if z is not None:
                mix_columns(z, k, rf.v, n)


def split_pair(h, z, k):
    """A 2 x 2 block with real roots becomes a triangle."""
    a, b, c, d = h[k][k], h[k][k + 1], h[k + 1][k], h[k + 1][k + 1]
    p = (a - d) / 2.0
    q = p * p + b * c
    if q < 0:
        return
    t = p + math.copysign(math.sqrt(q), p)
    cs, sn, _ = rotation(t, c)
    h[k][k:], h[k + 1][k:] = turn(h[k][k:], h[k + 1][k:], cs, sn)
    for m, stop in ((h, k + 2), (z, len(h))):
        if m is not None:
            for row in m[:stop]:
                x, y = row[k], row[k + 1]
                row[k], row[k + 1] = cs * x + sn * y, cs * y - sn * x
    h[k + 1][k] = 0.0


def schur_values(h):
    n, k, out = len(h), 0, []
    while k < n:
        if k + 1 < n and h[k + 1][k] != 0.0:
            p = (h[k][k] - h[k + 1][k + 1]) / 2.0
            im = math.sqrt(max(-(p * p + h[k][k + 1] * h[k + 1][k]), 0.0))
            re = h[k + 1][k + 1] + p
            out += [(re, im, k), (re, -im, k)]
            k += 2
        else:
            out.append((h[k][k], 0.0, k))
            k += 1
    return out


def two_unknowns(a, b, c, d, r, s, floor):
    """a u + b v = r, c u + d v = s, the largest entry as first pivot (row 99)."""
    if max(abs(a), abs(b)) < max(abs(c), abs(d)):
        a, b, c, d, r, s = c, d, a, b, s, r
    if abs(a) < abs(b):
        v, u = two_unknowns(b, a, d, c, r, s, floor)
        return u, v
    if abs(a) < floor:
        a = complex(floor)
    f = c / a
    p = d - f * b
    if abs(p) < floor:
        p = complex(floor)
    v = (s - f * r) / p
    return (r - b * v) / a, v


def schur_vector(h, value, k, floor):
    """x with (T - value) x = 0, from the bottom up: real and imaginary part."""
    re, im = value
    lam = complex(re, im)
    n = len(h)
    xr, xi = [0.0] * n, [0.0] * n
    if im:
        a, b, c, d = h[k][k], h[k][k + 1], h[k + 1][k], h[k + 1][k + 1]
        if abs(b) >= abs(c):
            u, v = 1.0 + 0j, (lam - a) / b
        else:
            u, v = (lam - d) / c, 1.0 + 0j
        xr[k], xi[k], xr[k + 1], xi[k + 1] = u.real, u.imag, v.real, v.imag
        top = k + 2
    else:
        xr[k] = 1.0
        top = k + 1
    i = k - 1

    def side(i, frm):
        row = h[i][frm:top]
        return complex(-dot(row, xr[frm:top]), -dot(row, xi[frm:top]) if im else 0.0)

    while i >= 0:
        if i and h[i][i - 1] != 0.0:
            r1, r2 = side(i - 1, i + 1), side(i, i + 1)
            a, b, c, d = h[i - 1][i - 1] - lam, h[i - 1][i], h[i][i - 1], h[i][i] - lam
            u, v = two_unknowns(a, b, c, d, r1, r2, floor)
            xr[i - 1], xi[i - 1], xr[i], xi[i] = u.real, u.imag, v.real, v.imag
            grown = max(abs(u), abs(v))
            i -= 2
        else:
            p = h[i][i] - lam
            if abs(p) < floor:
                p = complex(floor)
            u = side(i, i + 1) / p
            xr[i], xi[i] = u.real, u.imag
            grown = abs(u)
            i -= 1
        if grown > 1e100:                       # row 89
            xr, xi = [t / grown for t in xr], [t / grown for t in xi]
    return xr[:top], xi[:top]


def real_eigen(cols, vectors=True):
    """Eigenpairs of a general real matrix, by descending modulus.
    values: list of (re, im); vectors: list of (re list, im list)."""
    n = len(cols)
    ex = scale_exponent(cols)
    rows = turned(scaled(cols, ex), n)
    h = [r[:] for r in rows]
    e = level(h)
    values, vecs = schur_pairs(h, e, vectors)
    if vectors:
        off = residual(rows, values, vecs)
        if off > 10.0 and any(e):
            again = schur_pairs([r[:] for r in rows], [0] * n, True)
            other = residual(rows, *again)
            if other < off:
                off, (values, vecs) = other, again
        if off > 1000.0:
            raise NoConvergence
    return [(math.ldexp(a, ex), math.ldexp(b, ex)) for a, b in values], vecs


def schur_pairs(h, e, vectors):
    """Eigenpairs of D h D^-1, D = diag(2^e); h is used up."""
    n = len(h)
    top = max(e)
    f = [2.0 ** (k - top) for k in e]
    ex = scale_exponent(h)                      # row 113
    h = scaled(h, ex)
    z = unit(n) if vectors else None
    hessenberg(h, z)
    real_schur(h, z)
    found = schur_values(h)
    found.sort(key=lambda t: -length(t[0], t[1]))
    values = [(math.ldexp(a, ex), math.ldexp(b, ex)) for a, b, _ in found]
    if not vectors:
        return values, None
    whole = max((abs(x) for r in h for x in r), default=0.0)
    floor = max(EPS * whole, 1e-290)
    out, last = [], None
    for re, im, k in found:
        if im < 0 and last is not None and last[0] == (re, -im, k):
            a, b = last[1]
            out.append((a, [-t for t in b]))
            continue
        xr, xi = schur_vector(h, (re, im), k, floor)
        t = len(xr)
        vr = [dot(r[:t], xr) * g for r, g in zip(z, f)]
        if im:
            vi = [dot(r[:t], xi) * g for r, g in zip(z, f)]
            pair = in_phase(vr, vi)
        else:
            s = length(*vr)
            vr = [t / s for t in vr]
            if leads_below_zero(vr):
                vr = opposite(vr)
            pair = vr, [0.0] * n
        last = (re, im, k), pair
        out.append(pair)
    return values, out
