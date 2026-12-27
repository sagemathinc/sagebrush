"""scipy.optimize.milp and MATLAB's intlinprog for Sagebrush, over the kernel of engine/algo-mip-mip-branch-bound.

milp's arguments, their checks and messages and the result are those of SciPy 1.18.1's scipy/optimize/_milp.py (BSD 3-Clause,
see NOTICE.md); intlinprog is written from its documentation page.  The solver behind both is our own branch and bound, not
HiGHS: it has no cutting planes, so it gives the same optimum, but another of several optimal points and other node counts,
and hard problems take it much longer (engine/algo-mip-mip-branch-bound/RESULTS.md).
"""

import time
import warnings
from copy import copy
from fractions import Fraction
from math import ceil, floor, gcd, lcm
from operator import index

import numpy as np
import _algos

_INF = np.inf
# (the kernel's row in engine/algos-mip/src/mip_branch_bound.rs has the numbers of its statuses and errors)
_OPTIMAL, _INFEASIBLE, _RAY, _NEAR_RAY, _UNPROVED, _NODES, _TIME, _MEMORY = range(8)
_EMPTY = (-11, -12, -13)  # crossed bounds, crossed rows, no integer between the bounds
_NEAR = 1e-7  # (the solver's tolerance for a row)
_MB = 1 << 20


def _room(lengths, enough):
    """The bytes for the tree and the most for a whole call: as much as there is room for.

    With all that the kernel can need at most (an infinite second number) no call is refused on its way.  For a few
    thousand rows that is far more than nearly every problem takes, so where it is refused the call gets what there is, and
    ends with a MemoryError if that really runs out.  The tree gets no more than `enough`."""
    sizes = [s * _MB for s in (384, 256, 128, 64, 32, 16, 8, 4, 2, 1, 0.5, 0.25, 0.125)]
    tries = [(min(t, enough), _INF) for t in sizes if t < 2 * enough]
    tries += [(s * 0.7 * _MB / 16, s * 0.7 * _MB) for s in (5800, 4096, 2896, 2048, 1448, 1024, 724, 512, 362, 256, 181, 128, 64, 32, 16)]
    for tree, most in tries:
        try:
            _algos.room("mip", "mip_branch_bound", lengths, (0, 0, 0, -1, tree, most, 0))
            return tree, most
        except MemoryError:
            pass
    return _MB, _INF  # (the call says what is missing)


class _Model:
    """min c'x, bl <= Ax <= bu, lb <= x <= ub, x integer where `whole`; A by columns: ptr, rows, vals"""

    def __init__(self, c, A, bl, bu, lb, ub, whole):
        self.c, self.bl, self.bu, self.lb, self.ub = (np.array(v, dtype=np.float64) for v in (c, bl, bu, lb, ub))
        self.whole = np.array(whole, dtype=np.uint8)
        cols, rows, self.vals = A
        self.cols, self.rows = cols, rows.astype(np.uint32)
        self.ptr = np.concatenate([[0], np.cumsum(np.bincount(cols, minlength=self.c.size))]).astype(np.uint32)
        self._divide()
        self._whole_rows()
        self._without_free()

    def _without_free(self):
        """Leaves out the rows without sides, where there are integers: they allow every point, but the search takes far longer with them."""
        stay = np.isfinite(self.bl) | np.isfinite(self.bu)
        if stay.all() or not self.whole.any() or not self.finite():
            return
        use = stay[self.rows]
        self.rows, self.cols, self.vals = (np.cumsum(stay) - 1)[self.rows[use]].astype(np.uint32), self.cols[use], self.vals[use]
        self.ptr = np.concatenate([[0], np.cumsum(np.bincount(self.cols, minlength=self.c.size))]).astype(np.uint32)
        self.bl, self.bu = self.bl[stay], self.bu[stay]

    def _divide(self):
        """A row of integers over integer variables takes only multiples of their common divisor, so its sides move to
        such: 2x + 2y = 3 has no solution, and the search would look for one for ever where x and y have no bounds.
        (By 1e-7, the solver's tolerance, a side may be off a multiple.)"""
        m = self.bl.size
        if not self.vals.size:
            return
        odd = (self.whole[self.cols] == 0) | (self.vals != np.rint(self.vals)) | (np.abs(self.vals) >= 2.0**53)
        good = np.bincount(self.rows, minlength=m) > 0
        good[self.rows[odd]] = False
        use = good[self.rows]
        order = np.argsort(self.rows[use], kind="stable")
        r, v = self.rows[use][order], np.abs(self.vals[use][order]).astype(np.int64)
        if not r.size:
            return
        first = np.flatnonzero(np.concatenate([[True], r[1:] != r[:-1]]))
        # (most rows have a 1 among their entries)
        at, ones = r[first], np.bincount(r[v == 1], minlength=m)
        ends = np.append(first[1:], r.size)
        g = np.ones(at.size)
        for i in np.flatnonzero(ones[at] == 0).tolist():
            g[i] = gcd(*v[first[i]:ends[i]].tolist())
        for side, up, off in ((self.bl, np.ceil, -1e-7), (self.bu, np.floor, 1e-7)):
            now = side[at]
            fit = (np.abs(now) < 1e8) & (g > 0) & (g < 2.0**53)
            side[at[fit]] = up((now[fit] + off) / g[fit]) * g[fit] + 0.0

    def _whole_rows(self):
        """The same for rows of fractions, 0.5x - 0.5y = 0.25, whose sides are moved only if no multiple is between them; and
        `equal`: the equations in whole numbers, each as its variables, coefficients and right side, for `_no_whole_point`.

        A variable that isn't an integer, or one that its bounds or an equation fix, hides such an equation: 0.5x - 0.5y + z = 0.25
        with z = 0.  So the fixed ones become numbers first, and the others that are no integers are eliminated from the equations."""
        m, self.equal = self.bl.size, []
        if not self.vals.size or not self.whole.any():
            return
        # (rows with both sides, that have an integer variable or are part of the equations; of the plain ones with whole numbers the equations)
        filled = np.bincount(self.rows, minlength=m) > 0
        broken, mixed = np.zeros(m, bool), np.zeros(m, bool)
        broken[self.rows[self.vals != np.rint(self.vals)]] = True
        stuck = self.lb == self.ub
        mixed[self.rows[(self.whole[self.cols] == 0) | stuck[self.cols]]] = True
        fixed = {j: (float(self.lb[j]), 0.0) for j in np.flatnonzero(stuck).tolist()}
        # (for the search too: it finds a point of 50 <= -4x + 8y + 12z + 8w <= 56 at once, and none for long where these are two rows)
        self.bl, self.bu, made = self._joined({}, True)
        while True:
            bl, bu, joined = self._joined(fixed)
            both = filled & np.isfinite(bl) & np.isfinite(bu) & (bl - bu <= 2 * _NEAR)
            level = both & (bu - bl <= 2 * _NEAR)
            want = np.flatnonzero(both & (broken | mixed | level | made | joined))
            if not want.size:
                return
            # (lists from here on: most rows are short)
            entries = {i: {} for i in want.tolist()}
            for i, j, v in zip(self.rows.tolist(), self.cols.tolist(), self.vals.tolist()):
                if i in entries and v:
                    entries[i][j] = v
            known = len(fixed)
            if not self._put_in(entries, fixed, level, bl, bu):
                return
            # (what an equation has fixed may have hidden that two rows are one)
            half = filled & (np.isfinite(self.bl) != np.isfinite(self.bu))
            if len(fixed) == known or np.count_nonzero(half) < 2:
                break
        ratios = {}
        eliminate = []
        for i, (row, low, high) in entries.items():
            if not row or not level[i] and any(not self.whole[j] for j in row):
                continue
            vals = list(row.values())
            for least in (1.0, min(map(abs, vals))):
                # (the second: perhaps in the unit of the smallest one: 2^-30 (x - y))
                parts = []
                for v in vals:
                    v = abs(v) / least
                    if v not in ratios:
                        ratios[v] = _ratio(v)
                    if ratios[v] is None:
                        break
                    parts.append(ratios[v])
                if len(parts) == len(vals):
                    break
            else:
                continue
            if len(ratios) > 20000:
                return  # (numbers without a pattern)
            exact = {j: p if v > 0 else -p for (j, v), p in zip(row.items(), parts)}
            if any(not self.whole[j] for j in row):
                eliminate.append((exact, low / least, high / least, 1 / least, i))
            else:
                self._multiples(i, exact, low / least, high / least, _NEAR / least, max(1.0, 1 / least))
        for exact, low, high, near, i in _without(eliminate, self.whole):
            self._multiples(i, exact, low, high, _NEAR * near, 1.0)

    def _joined(self, fixed, only=False):
        """The rows' sides, where rows that are multiples of each other are one row with two sides: 0.5x - 0.5y <= 0.4 and
        -0.5x + 0.5y <= -0.1 say 0.1 <= 0.5x - 0.5y <= 0.4, which no integers meet, and neither of the two says so alone.  For
        a_i = t a_k is a_i x = t (a_k x), so each side of row k, times t, is one of row i, and of the other kind where t < 0; the
        points allowed stay the same.  `fixed` variables, {variable: (value, what it may be off by)}, count as numbers.
        Gives the sides, and which rows have got theirs from others: one for each set of such rows.  The others stay as they are, or,
        with `only`, get none: then the row with the largest numbers stands for all, so that the solver's tolerance holds for each."""
        bl, bu, joined = self.bl.copy(), self.bu.copy(), np.zeros(self.bl.size, bool)
        m, n = bl.size, self.c.size
        value, off, still = np.zeros(n), np.zeros(n), np.ones(n, bool)
        if fixed:
            at = np.fromiter(fixed, np.int64, len(fixed))
            still[at] = False
            value[at], off[at] = np.array(list(fixed.values())).T
        use = (self.vals != 0) & (np.isfinite(bl) | np.isfinite(bu))[self.rows]
        number = use & ~still[self.cols]
        r, c, v = self.rows[number], self.cols[number], self.vals[number]
        shift = np.bincount(r, v * value[c], minlength=m)
        loose = np.bincount(r, np.abs(v) * off[c] + 1e-16 * np.abs(v * value[c]), minlength=m)
        use &= still[self.cols]
        order = np.flatnonzero(use)[np.argsort(self.rows[use], kind="stable")]
        r, c, v = self.rows[order].astype(np.int64), self.cols[order], self.vals[order]
        if not r.size:
            return bl, bu, joined
        # each row's entries in the order of the columns, over the first of them
        first = np.flatnonzero(np.concatenate([[True], r[1:] != r[:-1]]))
        row, count, lead = r[first], np.diff(np.append(first, r.size)), v[first]
        part = v / np.repeat(lead, count)
        # rows of a kind get neighbours by a sum with fixed random weights, and are then compared entry by entry
        mark = np.bincount(np.repeat(np.arange(row.size), count), part * np.random.RandomState(1).uniform(1, 2, n)[c])
        order = np.lexsort((mark, count, c[first]))
        a, b = order[:-1], order[1:]
        near = np.flatnonzero((count[a] == count[b]) & (c[first[a]] == c[first[b]]) & (np.abs(mark[a] - mark[b]) <= 1e-9 * np.abs(mark[b])))
        if not near.size:
            return bl, bu, joined
        a, b, k = a[near], b[near], count[a[near]]
        step = np.arange(k.sum()) - np.repeat(np.cumsum(k) - k, k)
        one, two = np.repeat(first[a], k) + step, np.repeat(first[b], k) + step
        # (0.9 / 0.3 and 0.3 / 0.1 differ by rounding)
        differ = (c[one] != c[two]) | (np.abs(part[one] - part[two]) > 4 * 2.0 ** -52 * np.abs(part[two]))
        same = np.bincount(np.repeat(np.arange(k.size), k), differ, minlength=k.size) == 0
        link = np.zeros(row.size, bool)
        link[near[same] + 1] = True
        kind = np.cumsum(~link) - 1  # (of the rows in `order`)
        more = np.bincount(kind)[kind] > 1
        order, kind = order[more], kind[more]
        if not order.size:
            return bl, bu, joined
        # (else the one with the smallest: the tolerance of each other one is less than its own there)
        by = np.lexsort((np.abs(lead[order]) * (-1 if only else 1), kind))
        order, kind = order[by], kind[by]
        start = np.flatnonzero(np.concatenate([[True], kind[1:] != kind[:-1]]))
        sizes = np.diff(np.append(start, kind.size))
        head = np.repeat(order[start], sizes)
        t, k = lead[head] / lead[order], row[order]
        wide = np.abs(t) * loose[k]
        low, high = t * (bl[k] - shift[k]), t * (bu[k] - shift[k])
        low, high = np.where(t > 0, low, high) - wide, np.where(t > 0, high, low) + wide
        i = row[order[start]]
        low, high = low[np.lexsort((low, kind))[start + sizes - 1]] + shift[i], high[np.lexsort((high, kind))[start]] + shift[i]
        got = np.isfinite(low) & np.isfinite(high) & (high - low < bu[i] - bl[i])
        if only:
            # (sides that rounding has crossed are one; what is crossed by more is left for the solver to see)
            crossed = low > high
            got &= low - high <= 1e-9 * np.maximum(1, np.abs(low))
            low, high = np.where(crossed, 0.5 * low + 0.5 * high, low), np.where(crossed, 0.5 * low + 0.5 * high, high)
            others = np.repeat(got, sizes)
            others[start] = False
            bl[k[others]], bu[k[others]] = -_INF, _INF
        i = i[got]
        bl[i], bu[i], joined[i] = low[got], high[got], True
        return bl, bu, joined

    def _put_in(self, entries, fixed, level, bl, bu):
        """Puts the values of `fixed` variables into the rows, `entries`, with the sides bl and bu, which become (coefficients, low, high),
        and goes on with those that an equation with one variable left fixes, which go into `fixed`.  False if there is no point."""
        where = {}
        for i, row in entries.items():
            for j in row:
                where.setdefault(j, []).append(i)
        moved = dict.fromkeys(entries, 0.0)
        # (what the values may be off by, in the unit of the row)
        loose = dict.fromkeys(entries, 0.0)
        single = [i for i, row in entries.items() if level[i] and len(row) == 1]
        waiting = [(j, x, off) for j, (x, off) in fixed.items() if j in where]
        while waiting or single:
            if not waiting:
                i = single.pop()
                if len(entries[i]) != 1:
                    continue
                (j, v), = entries[i].items()
                x = (0.5 * float(bl[i]) + 0.5 * float(bu[i]) - moved[i]) / v
                off = (_NEAR + loose[i]) / abs(v)
                if self.whole[j]:
                    if off < 0.25:
                        if abs(x - round(x)) > 1.01 * off + 1e-15 * abs(x):
                            self.bl[i], self.bu[i] = 1.0, 0.0
                            return False
                        x, off = float(round(x)), 0.0
                    else:
                        continue
                waiting.append((j, x, off))
                fixed[j] = x, off
            j, x, off = waiting.pop()
            for i in where.pop(j, ()):
                v = entries[i].pop(j)
                moved[i] += v * x
                loose[i] += abs(v) * off + 1e-16 * abs(v * x)
                if level[i] and len(entries[i]) == 1:
                    single.append(i)
        for i, row in entries.items():
            entries[i] = row, float(bl[i]) - moved[i] - loose[i], float(bu[i]) - moved[i] + loose[i]
        return True

    def _multiples(self, i, row, low, high, near, size):
        """row i, or one that follows from it and others, over integers only, with fractions as coefficients: a contradiction if no value of
        it is between the sides, and an equation for `equal` if one is.  `near`: what the sides may be off by"""
        many = lcm(*(p.denominator for p in row.values()))
        whole = [int(p * many) for p in row.values()]
        d = gcd(*whole)
        # (the row takes the multiples of `unit`)
        unit = d / many
        if unit <= 4 * near or max(abs(low), abs(high)) > 1e8 * min(unit, size):
            return
        first, last = ceil((low - near) / unit), floor((high + near) / unit)
        if first > last:
            self.bl[i], self.bu[i] = 1.0, 0.0
        elif first == last:
            self.equal.append((list(row), [w // d for w in whole], first))

    def finite(self):
        """whether the numbers are ones a problem can have"""
        return (np.isfinite(self.vals).all() and not (np.isnan(self.bl) | np.isnan(self.bu) | (self.bl == _INF) | (self.bu == -_INF)).any()
                and not (np.isnan(self.lb) | np.isnan(self.ub) | (self.lb == _INF) | (self.ub == -_INF)).any())

    def spread(self):
        """by how many times the largest cost and the largest entry exceed the smallest"""
        s = 1.0
        for v in (np.abs(self.c), np.abs(self.vals)):
            v = v[v != 0]
            if v.size:
                s *= v.max() / v.min()
        return s


def _ratio(v):
    """the fraction with a small denominator that v is but for rounding, or None"""
    if not 1e-9 < v < 1e9:
        return Fraction(v) if v.is_integer() and v < 2.0 ** 53 else None
    f = Fraction(v).limit_denominator(1000000)
    return f if abs(float(f) - v) <= 4 * 2.0 ** -53 * v else None


def _without(rows, whole):
    """The equations that follow from these for the integer variables alone: each other variable is eliminated with a row that has it.
    rows: (coefficients as fractions, low, high, by how much a side's tolerance counts, the row's number)"""
    out, work = [], 0
    rows = [(dict(a), low, high, near, i) for a, low, high, near, i in rows]
    while rows:
        work += len(rows)
        k = min(range(len(rows)), key=lambda k: len(rows[k][0]))
        a, low, high, near, i = rows.pop(k)
        # (the largest coefficient, for the smallest factors)
        j = max((j for j in a if not whole[j]), key=lambda j: abs(a[j]), default=None)
        if j is None:
            if a:
                out.append((a, low, high, near, i))
            continue
        for k, (b, l, h, e, other) in enumerate(rows):
            if j not in b:
                continue
            f, fine = b[j] / a[j], True
            work += len(a)
            for q, v in a.items():
                w = b.get(q, 0) - f * v
                if w:
                    b[q] = w
                    fine = fine and w.denominator < 10**8
                else:
                    b.pop(q, None)
            g = float(f)
            l, h = (l - g * high, h - g * low) if g > 0 else (l - g * low, h - g * high)
            # (between multiples of 1e-8 no tolerance decides: such a row can say nothing more)
            rows[k] = (b, l, h, e + abs(g) * near, other) if fine else None
        rows = [row for row in rows if row]
        if work > 50_000:
            break  # (what has been found so far holds; the search goes on without the rest)
    return out


def _no_whole_point(equal):
    """Whether the equations in whole numbers have no solution in whole numbers at all, wherever the bounds are.  The search never
    learns that where variables have no bounds: x - y = 2z and x - y = 2w + 1 have no solution, and each branch has another
    fraction.  All solutions of the equations so far are x = start + sum z_k way_k with whole z; the next one gives one z_k, or
    shows that there is none (the Hermite normal form, row by row)."""
    if len(equal) < 2:
        return False  # (one alone has been looked at)
    used = sorted({j for cols, _, _ in equal for j in cols})
    if len(used) ** 2 * len(equal) > 2_000_000:
        return False
    start = {}
    ways = [{j: 1} for j in used]
    for cols, a, b in equal:
        row = dict(zip(cols, a))
        dot = lambda v: sum(row[j] * t for j, t in v.items() if j in row) if len(v) < len(row) else sum(t * v[j] for j, t in row.items() if j in v)
        b -= dot(start)
        some, rest = [], []
        for w in ways:
            c = dot(w)
            if c:
                some.append((c, w))
            else:
                rest.append(w)
        # Euclid's algorithm on the coefficients, until one is left
        while len(some) > 1:
            k = min(range(len(some)), key=lambda k: abs(some[k][0]))
            some[0], some[k] = some[k], some[0]
            c, w = some[0]
            left = [some[0]]
            for d, v in some[1:]:
                q = d // c
                v = dict(v)
                for j, t in w.items():
                    v[j] = v.get(j, 0) - q * t
                v = {j: t for j, t in v.items() if t}
                d -= q * c
                if d:
                    left.append((d, v))
                else:
                    rest.append(v)
            some = left
        if not some:
            if b:
                return True
            continue
        c, w = some[0]
        if b % c:
            return True
        for j, t in w.items():
            start[j] = start.get(j, 0) + b // c * t
        ways = rest
        if any(abs(t) > 1 << 200 for w in ways for t in w.values()):
            return False  # (the numbers grow without end)
    return False


class _Answer:
    def __init__(self, status, x=None, numbers=(_INF, 0.0, _INF, 1.0, 0.0, 0.0)):
        self.status, self.x = status, x if x is not None and x.size else None
        self.fun, self.violation, self.bound, proved, nodes, _ = numbers
        self.proved, self.nodes = proved != 0, int(nodes)
        if self.x is None:
            self.fun = _INF


def _run(p, rel, gap, nodes=-1, end=None, start=None, safe=False, c=None, whole=None, enough=8 * _MB):
    """One call of the kernel; `end` on the clock of time.monotonic.

    With a clock the kernel calls a function, and then its memory is made at once, which takes seconds for all there is.  So
    the tree gets a little first, and eight times as much whenever that is used up.  Without one, all from the start."""
    c = p.c if c is None else c
    whole = p.whole if whole is None else whole
    n, m, z = c.size, p.bl.size, p.vals.size
    tree, most = _room((n + 1, z, z, n, m, m, n, n, n, 0 if start is None else n), _INF if end is None else enough)
    functions = ()
    if end is not None:
        go_on, over = np.zeros(1), np.ones(1)
        functions = (lambda X: over if time.monotonic() >= end else go_on,)
    # arrays: A by columns, c, the rows' sides, the bounds, which are integers, a start; numbers: the gaps, 1 for proved bounds
    # only, the most nodes, bytes for the tree and in all, 1 with a clock; gives x and seven numbers
    got = _algos.call("mip", "mip_branch_bound", (p.ptr, p.rows, p.vals, c, p.bl, p.bu, p.lb, p.ub, whole, start),
                      (min(rel, 1 - 2.0**-53), gap, safe, nodes, tree, most, end is not None), functions)
    if type(got) is int:
        if got in _EMPTY:
            return _Answer(_INFEASIBLE)
        raise ValueError("integer programming: the solver doesn't take these numbers")
    x, numbers = got
    status, *numbers = numbers.tolist()
    if status == _MEMORY and end is not None and tree >= enough:
        return _run(p, rel, gap, nodes, end, x if x.size else start, safe, c, whole, 8 * enough)
    return _Answer(int(status), x, numbers)


def _near_point(p, nodes, end):
    """Without costs every point is an optimum, but the search can go away from all of them for ever along integers without a
    bound.  So these are looked for near 0 first, or near the one bound they have: within 30, then within 1000, each for a limited
    number of nodes (the search goes through the values of a variable one by one).  An _Answer: with x, a point that has been
    checked against the problem itself; without x it says nothing about the problem but that the caller's own limit of time (_TIME)
    or of nodes (all in `nodes`) has been reached."""
    none = _Answer(_NODES)
    wide = (p.whole != 0) & ~(np.isfinite(p.lb) & np.isfinite(p.ub))
    if p.c.any() or not wide.any():
        return none
    for reach, most in ((30, 1000), (1000, 5000)):
        left = most if nodes < 0 else min(nodes - none.nodes, most)
        if left <= 0:
            break
        q = copy(p)
        q.lb, q.ub = np.where(wide, np.maximum(p.lb, np.minimum(-reach, p.ub - reach)), p.lb), np.where(wide, np.minimum(p.ub, np.maximum(reach, p.lb + reach)), p.ub)
        a = _run(q, 0, 0, left, end)
        none.nodes += a.nodes
        if a.x is not None:
            terms = p.vals * a.x[p.cols]
            row, size = (np.bincount(p.rows, v, minlength=p.bl.size) for v in (terms, np.abs(terms)))
            off = _NEAR + 1e-15 * size
            if (np.all((p.bl - off <= row) & (row <= p.bu + off)) and np.all((p.lb <= a.x) & (a.x <= p.ub))
                    and np.all((a.x == np.rint(a.x)) | (p.whole == 0))):
                a.status, a.fun, a.bound, a.proved, a.nodes = _OPTIMAL, 0.0, 0.0, True, none.nodes
                return a
        if a.status == _TIME:
            none.status = _TIME
            break
    return none


def _solve(p, rel, gap, nodes=-1, end=None, start=None):
    """The optimum, or what is known when a limit is reached.

    The solver's answer may rest on the tolerances of its linear programs (`proved` is false).  Where costs and entries are
    of very different sizes that has given a wrong optimum, so there the search is done again with bounds that are theorems,
    and what these don't confirm is called unproved."""
    if _no_whole_point(p.equal):
        return _Answer(_INFEASIBLE)
    near = _near_point(p, nodes, end)
    if near.x is not None or near.status == _TIME or 0 < nodes <= near.nodes:
        return near
    a = _run(p, rel, gap, nodes if nodes < 0 else nodes - near.nodes, end, start)
    a.nodes += near.nodes
    if a.proved or a.status not in (_OPTIMAL, _INFEASIBLE) or p.spread() <= 1e10:
        return a
    again = max(1000, 10 * a.nodes)
    b = _run(p, rel, gap, again if nodes < 0 else min(again, nodes), end, a.x, True)
    if b.status in (_OPTIMAL, _INFEASIBLE):
        return b
    if a.x is not None and (b.x is None or a.fun < b.fun):
        b.x, b.fun, b.violation = a.x, a.fun, a.violation
    b.status = _UNPROVED
    return b


def _ray(p, end):
    """The status where the problem without the integers is unbounded.  So is the problem itself if any point is feasible, as
    the ray is rational; a search for one, without costs, tells."""
    b = _run(p, 0, 0, 10000, end, None, False, np.zeros(p.c.size))
    return _INFEASIBLE if b.status == _INFEASIBLE else _NEAR_RAY if b.x is None else _RAY


# ---------------------------------------------------------------------------------------------------------------- milp

_MESSAGES = {  # (SciPy's status, and its text: the numbers in brackets are HiGHS's, which callers may look for)
    _OPTIMAL: (0, "Optimization terminated successfully. (HiGHS Status 7: Optimal)"),
    _INFEASIBLE: (2, "The problem is infeasible. (HiGHS Status 8: model_status is Infeasible; primal_status is None)"),
    _RAY: (3, "The problem is unbounded. (HiGHS Status 10: model_status is Unbounded; primal_status is Feasible)"),
    _NEAR_RAY: (4, "The problem is unbounded or infeasible. (HiGHS Status 9: model_status is Primal infeasible or unbounded; "
                   "primal_status is None)"),
    _UNPROVED: (4, "No optimum could be proved: the numbers of the problem are of too different sizes. x, if given, is "
                   "feasible, and mip_dual_bound holds."),
    _NODES: (4, "The HiGHS status code was not recognized. (HiGHS Status 16: Solution limit reached)"),
    _TIME: (1, "Time limit reached. (HiGHS Status 13: Time limit reached)"),
    _MEMORY: (4, "Memory limit reached. x, if given, is feasible, and mip_dual_bound holds."),
}
_LIMITS = {_NODES: (4, "The HiGHS status code was not recognized. (HiGHS Status 16: model_status is Solution limit reached; "
                       "primal_status is None)"),
           _TIME: (1, "Time limit reached. (HiGHS Status 13: model_status is Time limit reached; primal_status is None)")}
_MODEL_ERROR = (2, "(HiGHS Status 2: Model error)")
_SOLVE_ERROR = (4, "(HiGHS Status 4: Solve error)")
_NO_BOUND = (4, "A semi-continuous or semi-integer variable needs a finite upper bound here: without one the optimum could "
                "not be told.")


def _entries(A):
    """a matrix as (columns, rows, values) in the order of the columns, no place twice"""
    if isinstance(A, np.ndarray):
        z = np.count_nonzero(A)
        if z > 1 << 20:
            # (a problem there is no room for is refused here: finding this many entries takes a long time)
            m, n = A.shape
            lengths = (n + 1, z, z, n, m, m, n, n, n, 0)
            _algos.room("mip", "mip_branch_bound", lengths, (0, 0, 0, -1, *_room(lengths, _INF), 0))
        cols, rows = np.nonzero(A.T)
        return cols, rows, A[rows, cols].astype(np.float64)
    # (as float64 first: 100 + 100 is -56 in int8)
    A = A.astype(np.float64).tocsc(copy=True)
    A.sum_duplicates()
    A = A.tocoo()
    return np.asarray(A.col), np.asarray(A.row), np.asarray(A.data).astype(np.float64)


def _constraints(constraints):
    from scipy.optimize import LinearConstraint
    message = ("`constraints` (or each element within `constraints`) must be "
               "convertible into an instance of "
               "`scipy.optimize.LinearConstraint`.")
    if isinstance(constraints, LinearConstraint):
        constraints = [constraints]
    else:
        try:
            iter(constraints)
        except TypeError as exc:
            raise ValueError(message) from exc
        if len(constraints) == 3:
            # (one constraint, given as (A, lb, ub), or three)
            try:
                constraints = [LinearConstraint(*constraints)]
            except (TypeError, ValueError, np.exceptions.VisibleDeprecationWarning):
                pass
    parts, lows, highs, m, n = [], [], [], 0, None
    for constraint in constraints:
        if not isinstance(constraint, LinearConstraint):
            try:
                constraint = LinearConstraint(*constraint)
            except (TypeError, ValueError) as exc:
                raise ValueError(message) from exc
        A = constraint.A
        if n is not None and A.shape[1] != n:
            raise ValueError(message)
        n = A.shape[1]
        cols, rows, vals = _entries(A)
        parts.append((cols, rows + m, vals))
        lows.append(np.atleast_1d(constraint.lb).astype(np.float64))
        highs.append(np.atleast_1d(constraint.ub).astype(np.float64))
        m += A.shape[0]
    cols, rows, vals = (np.concatenate(v) for v in zip(*parts))
    if len(parts) > 1:
        order = np.argsort(cols, kind="stable")
        cols, rows, vals = cols[order], rows[order], vals[order]
    return (cols, rows, vals), (m, n), np.concatenate(lows), np.concatenate(highs)


def _real(value, name):
    try:
        if isinstance(value, (str, bytes)):
            raise TypeError
        return float(value)
    except TypeError:
        raise TypeError(f"milp: the option {name} must be a real number, not {type(value).__name__}") from None


def _options(options):
    """(disp, the most nodes or -1, seconds or None, the relative gap)"""
    options = dict(options or {})
    unsupported = set(options).difference({"disp", "presolve", "time_limit", "node_limit", "mip_rel_gap"})
    from scipy.optimize import OptimizeWarning

    def warn(text, category=OptimizeWarning):
        warnings.warn(text, category, stacklevel=5)
    if unsupported:
        warn(f"Unrecognized options detected: {unsupported}. These will be passed to HiGHS verbatim.", RuntimeWarning)
        warn(f"Unrecognized options detected: { {k: v for k, v in options.items() if k in unsupported} }")
    presolve = options.get("presolve")
    if presolve is not None and not isinstance(presolve, (bool, np.bool_)):
        warn(f'Option f"presolve" is "{presolve}", but only True or False is allowed. Using default.')
    nodes, limit, rel = options.get("node_limit"), options.get("time_limit"), options.get("mip_rel_gap")
    if nodes is None:
        nodes = -1
    else:
        nodes = index(nodes)
        if nodes < 0:
            warn("Invalid option value.")
            nodes = -1
    limit = _INF if limit is None else _real(limit, "time_limit")
    rel = 1e-4 if rel is None else _real(rel, "mip_rel_gap")
    if limit < 0 or rel < 0:
        warn("Invalid option value.")
    return (bool(options.get("disp", False)), nodes, None if not 0 <= limit < _INF else limit,
            rel if rel >= 0 else 1e-4)


def _semi(c, A, bl, bu, lb, ub, kind, big):
    """The same problem without semi-continuous (2) and semi-integer (3) variables.  Those are 0 or within their bounds: a
    further variable z, 0 or 1, says which, with lb z <= x <= ub z.  An infinite ub is `big` meanwhile."""
    cols, rows, vals = A
    n, m = c.size, bl.size
    whole, lb, ub = (kind == 1) | (kind == 3), lb.copy(), ub.copy()
    three = kind == 3
    lb[three], ub[three] = np.ceil(lb[three]), np.floor(ub[three])
    zero = (kind > 1) & (lb > ub)  # (nothing between the bounds: 0 is left)
    lb[zero] = ub[zero] = 0.0
    js = np.flatnonzero((kind > 1) & (lb > 0))
    low, high = lb[js], ub[js]
    high = np.where(high == _INF, big, high)
    k = js.size
    z, r = n + np.arange(k), m + np.arange(k)
    one = np.ones(k)
    cols = np.concatenate([cols, js, js, z, z])
    rows = np.concatenate([rows, r, r + k, r, r + k])
    vals = np.concatenate([vals, one, one, -low, -high])
    order = np.argsort(cols, kind="stable")
    lb[js], ub[js] = 0.0, high
    zeros, none = np.zeros(k), np.full(k, _INF)
    return js, low, high, _Model(np.concatenate([c, zeros]), (cols[order], rows[order], vals[order]),
                                 np.concatenate([bl, zeros, -none]), np.concatenate([bu, none, zeros]),
                                 np.concatenate([lb, zeros]), np.concatenate([ub, one]), np.concatenate([whole, one > 0]))


def _solve_semi(c, A, bl, bu, lb, ub, kind, rel, nodes, end):
    """milp with semi-continuous or semi-integer variables: an _Answer, or a status with its message"""
    if (lb[kind > 1] < 0).any():
        return _SOLVE_ERROR
    relaxed = np.where(kind > 1, 0.0, lb)
    loose = np.flatnonzero((kind > 1) & (lb > 0) & (ub == _INF))
    big = max(1e5, 10.0 * float(lb[loose].max())) if loose.size else 0.0
    for _ in range(3):
        js, low, high, p = _semi(c, A, bl, bu, lb, ub, kind, big)
        if not p.finite():
            return _MODEL_ERROR
        a = _solve(p, rel, 1e-6, nodes, end)
        if a.status == _RAY:
            a.status = _ray(p, end)
        if a.x is not None:
            # (what the rows' tolerance left)
            on, x = a.x[c.size:], a.x[:c.size]
            x[js] = np.where(on > 0, np.minimum(np.maximum(x[js], low), high), 0.0)
            a.x, a.fun = x, float(c @ x)
        if a.status not in (_OPTIMAL, _INFEASIBLE):
            return a
        # Is there a better point beyond `big`?  Not if no linear program with one of these variables beyond it has a
        # smaller optimum.
        beyond = False
        for j in loose:
            far = relaxed.copy()
            far[j] = big
            b = _run(_Model(c, A, bl, bu, far, ub, np.zeros(c.size)), 1e-9, 1e-9, -1, end)
            if b.status == _INFEASIBLE or (b.status == _OPTIMAL and a.x is not None
                                           and b.bound >= a.fun - max(1e-6, rel * abs(a.fun))):
                continue
            if b.status == _TIME:
                a.status = _TIME
                return a
            beyond = True
            break
        if not beyond:
            return a
        big *= 1000.0
    return _NO_BOUND


def milp(c, integrality, bounds, constraints, options):
    from scipy.optimize import Bounds, LinearConstraint, OptimizeResult, _issparse
    if _issparse(c):
        raise ValueError("`c` must be a dense array.")
    c = np.atleast_1d(c).astype(np.float64)
    if c.ndim != 1 or c.size == 0 or not np.all(np.isfinite(c)):
        raise ValueError("`c` must be a one-dimensional array of finite numbers with at least one element.")
    if _issparse(integrality):
        raise ValueError("`integrality` must be a dense array.")
    message = "`integrality` must contain integers 0-3 and be broadcastable to `c.shape`."
    try:
        kind = np.broadcast_to(0 if integrality is None else integrality, c.shape)
        # (SciPy's cast to uint8 makes 256 a 0 and leaves NaN to the machine: here such a number is refused)
        if not np.all((kind > -1) & (kind < 4)):
            raise ValueError
        kind = kind.astype(np.uint8)
    except ValueError:
        raise ValueError(message) from None
    if bounds is None:
        bounds = Bounds(0, np.inf)
    elif not isinstance(bounds, Bounds):
        try:
            bounds = Bounds(*bounds)
        except TypeError as exc:
            raise ValueError("`bounds` must be convertible into an instance of `scipy.optimize.Bounds`.") from exc
    try:
        lb = np.broadcast_to(bounds.lb, c.shape).astype(np.float64)
        ub = np.broadcast_to(bounds.ub, c.shape).astype(np.float64)
    except (ValueError, TypeError) as exc:
        raise ValueError("`bounds.lb` and `bounds.ub` must contain reals and be broadcastable to `c.shape`.") from exc
    if not constraints:
        constraints = [LinearConstraint(np.empty((0, c.size)), np.empty((0,)), np.empty((0,)))]
    A, shape, bl, bu = _constraints(constraints)
    if shape != (bl.size, c.size):
        raise ValueError("The shape of `A` must be (len(b_l), len(c)).")
    disp, nodes, limit, rel = _options(options)
    end = None if limit is None else time.monotonic() + limit

    mixed = bool(kind.any())
    p = _Model(c, A, bl, bu, lb, ub, kind == 1)
    if not p.finite():
        a = _MODEL_ERROR
    elif (kind > 1).any():
        a = _solve_semi(c, A, bl, bu, lb, ub, kind, rel, nodes, end)
    else:
        # (a linear program has no gap: its optimum is a vertex, up to the solver's tolerances)
        a = _solve(p, rel if mixed else 1e-9, 1e-6 if mixed else 1e-9, nodes, end)
        if a.status == _UNPROVED and not mixed and a.x is not None and p.spread() <= 1e10:
            a.status = _OPTIMAL
        if a.status == _RAY and mixed:
            a.status = _ray(p, end)
    if not isinstance(a, _Answer):
        (status, text), a = a, _Answer(_UNPROVED)
    elif a.x is None:
        status, text = _LIMITS.get(a.status, _MESSAGES[a.status])
    else:
        status, text = _MESSAGES[a.status]
    res = dict(status=status, message=text, success=status == 0, x=a.x, fun=None, mip_node_count=None,
               mip_dual_bound=None, mip_gap=None)
    if a.x is not None:
        res["fun"] = a.fun
        if mixed:
            off = max(0.0, a.fun - a.bound)
            res.update(mip_node_count=a.nodes, mip_dual_bound=min(a.bound, a.fun) + 0.0,
                       mip_gap=off / abs(a.fun) if a.fun else _INF if off else 0.0)
    if disp:
        print(f"milp: {shape[0]} rows, {c.size} columns, {np.count_nonzero(kind)} of them integer or semi-continuous\n"
              f"{text}\nprimal bound {res['fun']}, dual bound {res['mip_dual_bound']}, nodes {res['mip_node_count']}")
    return OptimizeResult(res)


# ---------------------------------------------------------------------------------------------------------- intlinprog

def intlinprog(nargout, f, intcon, A, b, Aeq, beq, lb, ub, x0, options):
    import _matlab as _m
    import _matlab_optim as _o
    from _matlab import Char, _err, _istext, _text
    from _matlab_data import _md, _out

    def refuse(text):
        return _err("intlinprog: " + text)

    def empty(v):
        return v is None or (not _istext(v) and _m._isnumlike(v) and _m._numel(v) == 0)

    def numbers(v, what, infinite=False):
        """the elements, column by column, as MATLAB's v(:)"""
        if _istext(v) or not _m._isnumlike(v):
            raise refuse("%s must be numeric." % what)
        M = _md(v)
        if np.iscomplexobj(M):
            if np.any(M.imag != 0):
                raise refuse("%s must be real." % what)
            M = M.real
        M = M.astype(np.float64)
        if np.isnan(M).any() or not infinite and np.isinf(M).any():
            raise refuse("%s must not contain NaN%s." % (what, "" if infinite else " or Inf"))
        return M

    if type(f) is _m.Struct:
        raise refuse("the problem structure form is not supported in Sagebrush: pass f, intcon, A, b, ... as arguments.")
    given = [(None if empty(M) else numbers(M, what), None if empty(v) else numbers(v, side, side == "b").T.reshape(-1), what, side)
             for M, v, what, side in ((A, b, "A", "b"), (Aeq, beq, "Aeq", "beq"))]
    if empty(f):
        # (only a feasible point is asked for)
        n = next((M.shape[1] for M, *_ in given if M is not None), 0)
        if n == 0:
            raise refuse("f, A and Aeq are empty: the number of variables is not known.")
        c = np.zeros(n)
    else:
        c = numbers(f, "f").T.reshape(-1)
        n = c.size
    parts = []
    for M, v, what, side in given:
        if M is None:
            M = np.zeros((0, n))
        if v is None:
            v = np.zeros(0)
        if M.shape[1] != n:
            raise refuse("%s must have a column for each variable (%d), not %d." % (what, n, M.shape[1]))
        if v.size != M.shape[0]:
            raise refuse("%s must have an element for each row of %s (%d), not %d." % (side, what, M.shape[0], v.size))
        parts.append((M, v))
    (Ai, bi), (Ae, be) = parts
    whole = np.zeros(n, bool)
    if not empty(intcon):
        at = numbers(intcon, "intcon").reshape(-1)
        if np.any((at != np.rint(at)) | (at < 1) | (at > n)):
            raise refuse("intcon must be a vector of integers from 1 to the number of variables.")
        whole[at.astype(np.int64) - 1] = True
    ends = []
    for v, default, what in ((lb, -_INF, "lb"), (ub, _INF, "ub"), (x0, None, "x0")):
        if empty(v):
            ends.append(None if default is None else np.full(n, default))
            continue
        M = numbers(v, what, default is not None)
        v = M.T.reshape(-1) if default is None else _o._fill_bound(M.T.reshape(-1), n, default, what)
        if v.size != n:
            raise refuse("%s must have an element for each variable (%d), not %d." % (what, n, v.size))
        ends.append(v)
    lo, hi, start = ends

    d = _o._options(options, "intlinprog")
    display = _o._display(d)
    rel, gap, tol = (_o._num(d, k) for k in ("RelativeGapTolerance", "AbsoluteGapTolerance", "ConstraintTolerance"))
    if not (0 <= rel <= 1 and 0 <= gap < _INF and 1e-10 <= tol <= 1e-3):
        raise refuse("RelativeGapTolerance must be from 0 through 1, AbsoluteGapTolerance nonnegative and ConstraintTolerance "
                     "from 1e-10 through 1e-3.")
    # (its defaults for these two, 1e7 nodes and two hours, are not taken over: Stop ends a computation)
    nodes, limit = (_o._num(d, k) if _o._user_set(options, k) else _INF for k in ("MaxNodes", "MaxTime"))
    if not (nodes >= 1 and limit >= 0):
        raise refuse("MaxNodes must be a positive integer and MaxTime nonnegative.")
    end = None if limit == _INF else time.monotonic() + limit

    # (a right side of Inf is no constraint; one of -Inf, a lower bound of Inf and an upper bound of -Inf hold for no point)
    if np.any(bi == -_INF) or np.any(lo == _INF) or np.any(hi == -_INF):
        a = _Answer(_INFEASIBLE)
    else:
        rows = bi != _INF
        M = np.vstack([Ai[rows], Ae])
        p = _Model(c, _entries(M), np.concatenate([np.full(np.count_nonzero(rows), -_INF), be]),
                   np.concatenate([bi[rows], be]), lo, hi, whole)
        mixed = bool(whole.any())
        a = _solve(p, rel if mixed else 1e-9, gap if mixed else 1e-9, -1 if nodes == _INF else int(nodes), end, start)
        if a.status == _UNPROVED and not mixed and a.x is not None and p.spread() <= 1e10:
            a.status = _OPTIMAL
    if a.x is not None and a.violation > tol:
        raise refuse("the solver keeps to the constraints up to 1e-7, not to the ConstraintTolerance asked for.")

    found = a.x is not None
    flag = {_OPTIMAL: 1.0, _INFEASIBLE: -2.0, _RAY: -3.0, _NEAR_RAY: -3.0}.get(a.status, 2.0 if found else 0.0)
    why = {_UNPROVED: "it could not prove that a point is optimal", _NODES: "it reached the maximum number of nodes, options.MaxNodes",
           _TIME: "it exceeded the time limit, options.MaxTime", _MEMORY: "it exceeded its allocated memory"}.get(a.status)
    off = max(0.0, a.fun - a.bound) if found else _INF
    if flag == 1:
        text = "Optimal solution found.\n\n"
        if not whole.any():
            text += "No integer variables specified. This was a linear program."
        else:
            which = "AbsoluteGapTolerance = %g" % gap if off <= gap else "RelativeGapTolerance = %g" % rel
            text += ("Intlinprog stopped %sbecause the objective value is within a gap tolerance of the optimal value,\noptions.%s. "
                     "The intcon variables are\ninteger within tolerance, options.ConstraintTolerance = %g."
                     % ("at the root node " if a.nodes <= 1 else "", which, tol))
    elif flag == -2:
        text = "No feasible solution found.\n\nNo point satisfies the constraints with integers in x(intcon)."
    elif flag == -3:
        text = "Problem is unbounded.\n\nintlinprog stopped because the root LP problem is unbounded."
    else:
        text = ("Solver stopped prematurely. %s found.\n\nThe search ended because %s."
                % ("Integer feasible point" if found else "No integer feasible point", why))
    _o._say(display, "\n" + text + "\n\n")
    if nargout <= 1:
        return _out(a.x.reshape((-1, 1))) if found else _o._empty()
    size = np.abs(a.fun) if found else 0.0
    violation = 0.0
    if found:
        for v in (np.abs(Ae @ a.x - be), lo - a.x, a.x - hi, Ai @ a.x - bi):
            violation = max(violation, float(np.max(v))) if v.size else violation
    known = found and bool(whole.any())
    out = _o._struct([("relativegap", (float(off / size) if size else _INF if off else 0.0) if known else _o._empty()),
                      ("absolutegap", float(off) if known else _o._empty()),
                      # (not counted by the solver)
                      ("numfeaspoints", _o._empty()),
                      ("numnodes", float(a.nodes) if whole.any() else _o._empty()),
                      ("constrviolation", violation if found else _o._empty()), ("message", Char(text))])
    return [_out(a.x.reshape((-1, 1))) if found else _o._empty(), float(a.fun) if found else _o._empty(), flag, out][:nargout]
