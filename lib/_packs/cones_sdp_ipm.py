"""The semidefinite programs of _sage_sdp.SemidefiniteProgram, solved by the kernel of engine/algo-cones-sdp-ipm.

The program is: maximize b'y where each M_r(y) = K_r - sum_k y_k A_rk is positive semidefinite.  That is the kernel's
dual problem, and the dual variables are its X.  Three things are done here first, since the kernel takes independent A_k and
needs an interior: equations (M_r = 0) are solved and put in, vectors that all matrices of a block map to 0 (1, -1 for a multiple
of [1 1; 1 1]) are split off, and variables that the constraints don't determine are left out.
"""

from collections import namedtuple

import numpy as np
import _algos

# Pivots below this, relative to rows and columns of size 1, are rounding.
_RANK = 1e-10
# What an equation, or the objective along a direction without constraint, may be off by, relative to its terms.
_ROUNDING = 1e-9
# An objective along a direction in which the constraints say nothing: 0 up to the first, relative to its terms, and beyond the
# second one that is not 0.  Between the two nobody can tell a bounded program from an unbounded one.
_ZERO, _SLOPE = 2e-15, _ROUNDING
# A stalled run counts as solved, with a warning, if all its errors are below this (CVXOPT stops at a gap of 1e-6).
_NEAR = 1e-6
# Rows of a matrix are brought to one size if they are further apart than this.
_UNEVEN = 1e4

Solution = namedtuple("Solution", "y dual slack error iterations doubt")

_NONE = "the constraints have no solution"
_UNBOUNDED = "the objective is unbounded, or the constraints have no solution"
_UNSURE = ("rounding hides whether the objective is bounded: along a direction that the constraints leave free it is 0 but for the last digits "
           "of the numbers")
_DOUBT = ("the solution meets the constraints to the solver's tolerance, but its value could not be confirmed (usual where the "
          "solutions of the constraints, or of the dual problem, have no interior)")


def _reduced(M, c):
    """Eliminate in the equations M y = c, with complete pivoting: the pivots' rows and columns, the other columns, and M and c
    after it, where each pivot's row has a 1 in its column and gives that variable by the others."""
    M, c = M.copy(), c.copy()
    rows, columns = [], []
    left, free = np.ones(M.shape[0]), np.ones(M.shape[1])
    for _ in range(min(M.shape)):
        size = np.abs(M) * left[:, None] * free
        i, j = divmod(int(np.argmax(size)), M.shape[1])
        if not size[i, j] > _RANK:
            break
        c[i] /= M[i, j]
        M[i] /= M[i, j]
        others = np.flatnonzero(M[:, j])
        others = others[others != i]
        c[others] -= M[others, j] * c[i]
        M[others] -= M[others, j][:, None] * M[i]
        M[others, j] = 0
        left[i] = free[j] = 0
        rows.append(i)
        columns.append(j)
    return rows, columns, np.flatnonzero(free), M, c


def _size(M, axis):
    s = np.abs(M).max(axis=axis, initial=0)
    return np.where(s > 0, s, 1.0)


def _table(blocks, m):
    """The symmetric blocks K + sum_k y_k D_k as linear functions of y: a row for each place on or above the diagonal where
    something is.  The D_k by columns, the K, and 1 or 2, how often a place counts in an inner product."""
    parts = []
    for K, D in blocks:
        n = K.n
        at = np.unique(np.concatenate([K.at, *(a.at for a in D.values())]))
        at = at[at // n <= at % n]
        part = np.zeros((len(at), m + 2))
        for k, a in (*D.items(), (m, K)):
            keep = a.at // n <= a.at % n
            part[np.searchsorted(at, a.at[keep]), k] = a.v[keep]
        part[:, m + 1] = np.where(at // n == at % n, 1.0, 2.0)
        parts.append(part)
    T = np.concatenate(parts) if parts else np.zeros((0, m + 2))
    return T[:, :m], T[:, m], T[:, m + 1]


def _equations(blocks, m):
    """The solutions of the equations, as y0 + N z; None if there are none: each must hold beside its own terms, however large
    those of the others are."""
    D, K, _ = _table(blocks, m)
    scale = _size(D, 0)
    D = D / scale
    rows = _size(D, 1)
    # (an equation without variables: 0 = K)
    empty = ~D.any(axis=1)
    if (empty & (K != 0)).any():
        return None
    pivots, columns, free, R, c = _reduced(D / rows[:, None], -K / rows)
    y0, N = np.zeros(m), np.zeros((m, len(free)))
    N[free, np.arange(len(free))] = 1
    if pivots:
        y0[columns] = c[pivots]
        N[columns] = -R[pivots][:, free]

    def off(y):
        left = K + D @ y
        return left, np.abs(left) > _ROUNDING * (np.abs(K) + np.abs(D) @ np.abs(y))
    left, wrong = off(y0)
    for _ in range(3):
        if not wrong.any():
            break
        # (the elimination rounds beside the largest numbers: what is left over is solved for again)
        _, _, _, _, c = _reduced(D / rows[:, None], -left / rows)
        y0[columns] += c[pivots]
        left, wrong = off(y0)
    if wrong.any():
        # what is left may still be the rounding of a K that was computed: beside the largest values of the variables that hang
        # together with those of the row
        own, there = np.arange(m), D != 0
        while True:
            row = np.where(there, own, m).min(axis=1, initial=m)
            new = np.minimum(own, np.where(there, row[:, None], m).min(axis=0, initial=m))
            if (new == own).all():
                break
            own = new
        most = np.zeros(m + 1)
        np.maximum.at(most, own, np.abs(y0))
        if (np.abs(left) > 1e-15 * (10 + m) * np.abs(D).max(axis=1, initial=0) * most[row])[wrong].any():
            return None
    return y0 / scale, N / scale[:, None]


def _slopes(cost, size, count):
    """What the objective does along free directions, from its slopes and the sizes of their terms: 0 nothing, 1 it changes, None if
    rounding hides which.  count: of terms"""
    if (np.abs(cost) > _SLOPE * size).any():
        return 1
    return None if (np.abs(cost) > _ZERO * (10 + count) * size).any() else 0


def _put_in(block, y0, N):
    """The block as a function of z."""
    K, D = block
    out = {}
    for k, a in D.items():
        if y0[k]:
            K = K + a * float(y0[k])
        for z in np.flatnonzero(N[k]).tolist():
            t = a * float(N[k, z])
            out[z] = out[z] + t if z in out else t
    return K, {z: a for z, a in out.items() if len(a.at)}


def _least(a):
    return float(np.linalg.eigvalsh(a)[0]) if len(a) else np.inf


def _value(block, y):
    K, D = block
    v = K.dense()
    for k, a in D.items():
        v.ravel()[a.at] += a.v * y[k]
    return v


def _times(a, V):
    """A sparse matrix times a dense one."""
    out = np.zeros((a.n, V.shape[1]))
    np.add.at(out, a.at // a.n, a.v[:, None] * V[a.at % a.n])
    return out


def _core(block):
    """The block without the vectors that all its matrices map to 0, and Q: it is Q' M Q, and M is Q (Q' M Q) Q'.  Q is None if there
    are no such vectors, and the block None if there are no others."""
    K, D = block
    n, sparse, all_ = K.n, type(K), (K, *D.values())
    busy = np.zeros(n, bool)
    for a in all_:
        busy[a.at // n] = True
    kept = np.flatnonzero(busy)
    if not len(kept):
        return None, np.zeros((n, 0))
    Q = None
    if len(kept) < n:
        number, k = np.cumsum(busy) - 1, len(kept)
        less = lambda a: sparse(k, number[a.at // n] * k + number[a.at % n], a.v)
        K, D, Q = less(K), {i: less(a) for i, a in D.items()}, np.eye(n)[:, kept]
    n = K.n
    # a vector that a random combination maps to 0 is one for all of them, or there is no reason to look further
    mix, rng = np.zeros(n * n), np.random.default_rng(0)
    for a in (K, *D.values()):
        if len(a.at):
            mix[a.at] += rng.uniform(1, 2) / np.abs(a.v).max() * a.v
    if n == 1 or np.count_nonzero(mix) == np.count_nonzero(mix[::n + 1]):
        return (K, D), Q
    e, V = np.linalg.eigh(mix.reshape(n, n))
    null = np.abs(e) <= 1e-13 * np.abs(e).max()
    if not null.any() or any(np.abs(_times(a, V[:, null])).max() > 1e-13 * n * np.abs(a.v).max() for a in (K, *D.values()) if len(a.at)):
        return (K, D), Q
    P = V[:, ~null]
    k = P.shape[1]

    def small(a):
        m = P.T @ _times(a, P)
        m = ((m + m.T) / 2).ravel()
        # (what is only rounding goes)
        at = np.flatnonzero(np.abs(m) > 1e-15 * n * np.abs(a.v).max(initial=0))
        return sparse(k, at, m[at])

    return (small(K), {i: small(a) for i, a in D.items()}), P if Q is None else Q @ P


def _even(block):
    """The block as (E K E, E D_k E), and E's diagonal, powers of 2, where its rows are of very different sizes: the kernel measures
    errors beside the largest numbers, and 1 <= 0 is almost true beside 1e10.  The block and None where they aren't."""
    K, D = block
    n, sparse, all_ = K.n, type(K), (K, *D.values())
    at, v = np.concatenate([a.at for a in all_]), np.abs(np.concatenate([a.v for a in all_]))
    i, j = at // n, at % n

    def largest(e):
        size = np.zeros(n)
        np.maximum.at(size, i, v * e[i] * e[j])
        return np.where(size > 0, size, 1.0)
    e = np.ones(n)
    size = largest(e)
    if size.max() <= _UNEVEN * size.min():
        return block, None
    for _ in range(20):
        size = largest(e)
        if size.max() <= 16 * size.min():
            break
        e *= np.exp2(-np.round(np.log2(size) / 2))
    scaled = lambda a: sparse(n, a.at, a.v * e[a.at // n] * e[a.at % n])
    return (scaled(K), {k: scaled(a) for k, a in D.items()}), e


def _broken(K, D, y, tolerance):
    """Whether K + sum_k y_k D_k has a negative eigenvalue beyond the tolerance, each row beside its own terms."""
    n, S, T = K.n, np.zeros(K.n * K.n), np.zeros(K.n)
    for a, t in ((K, 1.0), *((a, y[k]) for k, a in D.items())):
        S[a.at] += a.v * t
        np.add.at(T, a.at // n, np.abs(a.v) * max(1.0, abs(t)))
    d = 1 / np.sqrt(np.where(T > 0, T, 1.0))
    return _least(S.reshape(n, n) * d[:, None] * d) < -tolerance


_CODES = {-13: "a nonzero number of the program is outside 1e-100 .. 1e100", -17: "a matrix is too large for the solver: more than 65536 rows"}


def _kernel(b, blocks, used, tolerance, most):
    """The kernel's answer for the variables `used`, with X and S as a matrix for each block."""
    number = {k: i for i, k in enumerate(used, 1)}
    # the diagonal blocks as one
    diagonal = [all((a.at % (a.n + 1) == 0).all() for a in (K, *D.values())) for K, D in blocks]
    sizes, place, together = [], [], 0
    for (K, _), d in zip(blocks, diagonal):
        if d:
            place.append(together)
            together += K.n
        else:
            place.append(len(sizes))
            sizes.append(K.n)
    dense = len(sizes)
    entries = []
    for (K, D), d, p in zip(blocks, diagonal, place):
        for k, a, sign in ((0, K, 1.0), *((number[k], a, -1.0) for k, a in D.items() if k in number)):
            i, j = a.at // a.n, a.at % a.n
            keep = i <= j
            i, j = i[keep], j[keep]
            entries.append((np.full(len(i), k), np.full(len(i), dense if d else p), i + p if d else i, j + p if d else j, sign * a.v[keep]))
    mat, block, row, col, value = (np.concatenate(e) for e in zip(*entries))
    order = np.lexsort((row, col, block, mat))
    if together:
        sizes.append(together)
    cells = [n if i == dense else n * n for i, n in enumerate(sizes)]
    whole = lambda a: np.ascontiguousarray(a, dtype=np.uint32)
    # arrays and numbers: those of SOLVE in engine/algos-cones/src/sdp_ipm.rs
    got = _algos.call("cones", "sdp-ipm",
                      (whole(sizes), whole([i == dense for i in range(len(sizes))]), np.ascontiguousarray(b[used]),
                       *(whole(a[order]) for a in (mat, block, row, col)), np.ascontiguousarray(value[order], dtype=np.float64)),
                      (len(used), sum(cells), max(cells), tolerance, -1 if most is None else most))
    if type(got) is int:
        raise ValueError("SemidefiniteProgram: " + _CODES.get(got, "the solver refused the program (%d)" % got))
    if len(got) == 1:
        return got[0], None, None, None
    starts = np.concatenate([[0], np.cumsum(cells)]).astype(int)

    def matrices(flat):
        out = []
        for (K, _), d, p in zip(blocks, diagonal, place):
            if d:
                out.append(np.diag(flat[starts[dense] + p:starts[dense] + p + K.n]))
            else:
                out.append(flat[starts[p]:starts[p + 1]].reshape(K.n, K.n))
        return out

    return got[0], got[1], matrices(got[2]), matrices(got[3])


def solve(b, rows, tolerance, most):
    """Maximize b'y where K + sum_k y_k D_k is positive semidefinite for each (K, D, twin) of `rows`, D a dictionary; a row and its
    twin are minus each other: an equation.  A Solution, with a dual variable and a slack for each row, or a text: why there is none."""
    m, b = len(b), np.array(b, dtype=float)
    if not np.isfinite(b).all():
        raise ValueError("SemidefiniteProgram: the objective must have finite coefficients")
    equal = [t for t, r in enumerate(rows) if r[2] is not None and r[2] > t]
    others = [t for t, r in enumerate(rows) if r[2] is None]
    # (a variable whose matrix is 0 there has no part in it)
    blocks = [(K, {k: a for k, a in D.items() if a.v.any()}) for K, D in (rows[t][:2] for t in others)]
    y0, N, cost, size = np.zeros(m), None, b, np.abs(b)
    if equal:
        found = _equations([rows[t][:2] for t in equal], m)
        if found is None:
            return _NONE + ": the equations contradict each other"
        y0, N = found
        blocks = [_put_in(block, y0, N) for block in blocks]
        cost, size = N.T @ b, np.abs(N).T @ np.abs(b)
    whole, cores = blocks, [_core(block) for block in blocks]
    evened = [(None, None) if block is None else _even(block) for block, _ in cores]
    blocks = [block for block, _ in evened if block is not None]
    count = len(cost)
    loose = np.ones(count, bool)
    for _, D in blocks:
        loose[list(D)] = False
    slope = _slopes(cost[loose], size[loose], m)
    if slope != 0:
        return _UNBOUNDED if slope else _UNSURE
    used = np.flatnonzero(~loose)
    z = np.zeros(count)
    dual, slack = [None] * len(rows), [None] * len(rows)
    error, iterations, doubt = 0.0, 0, None
    if not len(used):
        for t, (K, _) in zip(others, whole):
            slack[t], dual[t] = K.dense(), np.zeros((K.n, K.n))
            if _broken(*rows[t][:2], y0, tolerance):
                return _NONE
    else:
        info, y, X, S = _kernel(cost, blocks, used, tolerance, most)
        if info[0] == 6:
            # some D_k are combinations of others: these variables can stay 0, if the objective doesn't tell them apart
            T, _, _ = _table(blocks, count)
            T = T[:, used]
            scale = _size(T, 0)
            T = T / scale
            pivots, columns, free, R, _ = _reduced(T / _size(T, 1)[:, None], np.zeros(len(T)))
            c, w = cost[used] / scale, R[pivots][:, free]
            gap = np.abs(c[free] - c[columns] @ w)
            terms = np.abs(c[free]) + np.abs(c[columns]) @ np.abs(w) + size[used][free] / scale[free]
            slope = _slopes(gap, terms, len(used))
            if slope != 0:
                return _UNBOUNDED if slope else _UNSURE
            used = used[np.sort(columns)]
            info, y, X, S = _kernel(cost, blocks, used, tolerance, most)
            if info[0] == 6:
                return "no solution was found: the matrices of the variables are too close to linearly dependent"
        status, _, _, error, iterations, proved = info.tolist()
        shown = "" if proved else ", as far as the solver's tolerance shows"
        if status == 2:
            return _UNBOUNDED + shown
        if status == 3:
            return _NONE + shown
        if status == 1:
            # (without an objective there is no value to confirm)
            doubt = _DOUBT if cost.any() else None
        elif status:
            if not error <= _NEAR:
                return "no solution was found: the solver %s with a relative error of %.1e" % (
                    "made no further progress" if status == 4 else "reached maxiters", error)
            doubt = "the solver ended with a relative error of %.1e, above its tolerance: the value may be less accurate" % error
        z[used] = y
        done = iter(zip(X, S))
        for t, (block, Q), (_, e) in zip(others, cores, evened):
            x, s = next(done) if block is not None else (np.zeros((0, 0)),) * 2
            if e is not None:
                x, s = x * e[:, None] * e, s / e[:, None] / e
            dual[t], slack[t] = (x, s) if Q is None else (Q @ x @ Q.T, Q @ s @ Q.T)
    y = y0 + (z if N is None else N @ z)
    if any(_broken(*rows[t][:2], y, _NEAR) for t in others):
        return "no solution was found: a constraint holds only beside much larger numbers of the program"
    if equal:
        # W with sum over the equations of <D_k, W> = -b_k - sum over the others of <D_k, X>, the least one; it is any symmetric matrix,
        # and the two inequalities have its positive and negative parts
        D, _, twice = _table([rows[t][:2] for t in equal], m)
        want = -b
        for t in others:
            flat = dual[t].ravel()
            for k, a in rows[t][1].items():
                want[k] -= a.v @ flat[a.at]
        scale, root = _size(D, 0), np.sqrt(twice)
        w = np.linalg.lstsq((D / scale * root[:, None]).T, want / scale, rcond=_RANK)[0] / root if len(D) else np.zeros(0)
        start = 0
        for t in equal:
            K, block = rows[t][0], rows[t][1]
            n, twin = K.n, rows[t][2]
            at = np.unique(np.concatenate([K.at, *(a.at for a in block.values())]))
            at = at[at // n <= at % n]
            W = np.zeros((n, n))
            i, j = at // n, at % n
            W[i, j] = W[j, i] = w[start:start + len(at)]
            start += len(at)
            e, V = np.linalg.eigh(W)
            dual[t], dual[twin] = (V * np.maximum(e, 0)) @ V.T, (V * np.maximum(-e, 0)) @ V.T
            slack[t] = _value((K, block), y)
            slack[twin] = 0.0 - slack[t]
    return Solution(y.tolist(), dual, slack, error, int(iterations), doubt)
