"""Linear programs in exact arithmetic (engine/algo-certify-certify): is a solver's answer right, and the simplex steps that
decide a program from any basis.

The program is: minimize c'x subject to rl <= A x <= ru and xl <= x <= xu.  Its numbers are ints, Fractions or floats, and a
float is exactly the double it is (0.1 isn't 1/10); None or an infinity of the right sign is a missing bound.  Every
verdict is a theorem about these numbers: nothing is compared with a tolerance.
"""

from fractions import Fraction
from math import isinf, isnan
from operator import index
from types import SimpleNamespace

import numpy as np
import _algos

BASIC, LOWER, UPPER, FREE = 0, 1, 2, 3  # a column's or row's status in a basis: basic, or at which bound (FREE: at 0)


def _number(x, what):
    if type(x) is int or type(x) is Fraction:
        return x
    if isinstance(x, np.generic):
        x = x.item()
    if isinstance(x, (int, Fraction)):
        return x
    if isinstance(x, float):
        if isinf(x) or isnan(x):
            raise ValueError(f"{what} must be finite")
        return Fraction(x)
    try:
        return Fraction(int(x.numerator), int(x.denominator))
    except (AttributeError, TypeError):
        raise TypeError(f"{what} must be made of real numbers, not {type(x).__name__}") from None


def _numbers(v, what, length=None):
    v = [_number(x, what) for x in v]
    if length is not None and len(v) != length:
        raise ValueError(f"{what} must have {length} numbers, not {len(v)}")
    return v


def _bounds(v, what, length, none):
    if v is None:
        return [None] * length
    v = [None if x is None or isinstance(x, (float, np.floating)) and x == none else _number(x, what) for x in v]
    if len(v) != length:
        raise ValueError(f"{what} must have {length} numbers, not {len(v)}")
    return v


def _pack(numbers):
    """rationals (None: no bound) as the limbs and sizes of their numerators and denominators"""
    limbs, sizes = [], []
    for q in numbers:
        for x in (0, 0) if q is None else (q.numerator, q.denominator):
            x = int(x)
            a = -x if x < 0 else x
            n = (a.bit_length() + 31) // 32
            sizes.append(2 * n + (x < 0))
            if n == 1:
                limbs.append(a)
            elif n:
                limbs.extend(np.frombuffer(a.to_bytes(4 * n, "little"), dtype=np.uint32).tolist())
    return limbs, sizes


class _Reader:
    """the numbers of an answer, in their order"""

    def __init__(self, limbs, sizes):
        self._limbs, self._sizes, self._at = limbs, iter(sizes.tolist()), 0

    def int(self):
        s = next(self._sizes)
        a = self._limbs[self._at:self._at + (s >> 1)]
        self._at += s >> 1
        x = int(a[0]) if s >> 1 == 1 else int.from_bytes(a.tobytes(), "little")
        return -x if s & 1 else x

    def q(self):
        return Fraction(self.int(), self.int())

    def qs(self, n):
        return [self.q() for _ in range(n)]

    def vector(self, n):
        d = self.int()
        return [Fraction(self.int(), d) for _ in range(n)]


class Program:
    """min c'x subject to rl <= A x <= ru, xl <= x <= xu.  A is its rows, or a dictionary {(row, column): number}."""

    def __init__(self, c, A, rl=None, ru=None, xl=None, xu=None):
        c = _numbers(c, "c")
        n = len(c)
        sides = [None if v is None else list(v) for v in (rl, ru)]
        if isinstance(A, dict):
            m = next((len(v) for v in sides if v is not None), None)
            if m is None:
                raise ValueError("a program with a dictionary for A needs rl or ru")
            places, values = [(index(i), index(j)) for i, j in A], _numbers(A.values(), "A")
            for i, j in places:
                if not (0 <= i < m and 0 <= j < n):
                    raise ValueError(f"A has an entry at ({i}, {j}), outside {m} rows and {n} columns")
        else:
            rows = [_numbers(row, "A", n) for row in A]
            m = len(rows)
            places = [(i, j) for i, row in enumerate(rows) for j, x in enumerate(row) if x]
            values = [rows[i][j] for i, j in places]
        rl, ru = (_bounds(v, what, m, none) for v, what, none in zip(sides, ("rl", "ru"), (-np.inf, np.inf)))
        xl, xu = _bounds(xl, "xl", n, -np.inf), _bounds(xu, "xu", n, np.inf)
        self.columns, self.rows = n, m
        self._limbs, self._sizes = _pack(c + values + rl + ru + xl + xu)
        self._i, self._j = (np.array([p[k] for p in places], dtype=np.uint32) for k in (0, 1))

    def _ask(self, question, vectors=(), basis=None, floats=None, steps=-1, bland=20):
        limbs, sizes = _pack(vectors)
        limbs, sizes = (np.array(v, dtype=np.uint32) for v in (self._limbs + limbs, self._sizes + sizes))
        # The answer's length isn't known before it is there.  So each structure of the computation gets a budget, which
        # is what the kernel asks memory for, and if that is too small, four times as much, until there is no more memory.
        bits = 2 ** 20 + 256 * len(limbs)
        while True:
            got = _algos.call("certify", "certify", (limbs, sizes, self._i, self._j, basis, floats),
                              (question, self.columns, self.rows, bits, steps, bland))
            if got != -10:
                break
            bits *= 4
        if type(got) is int:
            raise ValueError(_ERRORS[got]) if got in _ERRORS else RuntimeError("the exact answer failed its own check")
        limbs, sizes, statuses, info = got
        info = info.tolist()
        return int(info[0]), info[1:], _Reader(limbs, sizes), statuses

    def _basis(self, columns, rows):
        columns, rows = ([index(s) for s in v] for v in (columns, rows))
        for v, n, what in ((columns, self.columns, "columns"), (rows, self.rows, "rows")):
            if len(v) != n:
                raise ValueError(f"the basis needs {n} statuses of {what}, not {len(v)}")
        if any(not 0 <= s <= 3 for s in columns + rows):
            raise ValueError("a status is 0 (basic), 1 (at the lower bound), 2 (at the upper bound) or 3 (free, at 0)")
        return np.array(columns + rows, dtype=np.uint8)


_ERRORS = {-11: "a basis has as many basic columns and rows together as the program has rows",
           -12: "the basis has a column or row at a bound that is infinite",
           -13: "A has two entries at one place",
           -14: "the numbers of a program must be finite"}


def _place(info):
    return ("row" if info[0] else "column"), int(info[1])


def _outside(info, numbers):
    return SimpleNamespace(at=_place(info), side="upper" if info[2] else "lower", amount=numbers.q())


def _multiplier(info, numbers):
    return SimpleNamespace(at=_place(info), multiplier=numbers.q())


def check_basis(p, columns, rows):
    """Whether a basis is optimal.  status: "optimal" (objective, x, y), "infeasible point" (outside: the first bound its
    point violates), "wrong multiplier" (multiplier: the first of a sign its value doesn't allow; the point is feasible) or "singular" (null: a vector
    on the basic columns that A takes to 0 in the nonbasic rows)."""
    verdict, info, numbers, _ = p._ask(0, basis=p._basis(columns, rows))
    if verdict == 0:
        return SimpleNamespace(status="optimal", objective=numbers.q(), x=numbers.vector(p.columns), y=numbers.vector(p.rows))
    if verdict == 1:
        return SimpleNamespace(status="infeasible point", outside=_outside(info, numbers),
                               multiplier=_multiplier(info[3:], numbers) if info[3:] else None)
    if verdict == 2:
        return SimpleNamespace(status="wrong multiplier", multiplier=_multiplier(info, numbers))
    return SimpleNamespace(status="singular", null=numbers.qs(p.columns))


def basic_solution(p, columns, rows):
    """The point x and the multipliers y of a basis, without a verdict on them (status "regular"), or "singular" and null."""
    verdict, _, numbers, _ = p._ask(1, basis=p._basis(columns, rows))
    if verdict == 0:
        return SimpleNamespace(status="regular", x=numbers.vector(p.columns), y=numbers.vector(p.rows))
    return SimpleNamespace(status="singular", null=numbers.qs(p.columns))


def check_pair(p, x, y):
    """Whether x and y prove each other optimal.  status: "optimal" (objective), "infeasible point" (outside), "no bound"
    (multiplier: y needs a bound that is infinite) or "gap" (the optimum is between dual and primal)."""
    x, y = _numbers(x, "x", p.columns), _numbers(y, "y", p.rows)
    verdict, info, numbers, _ = p._ask(2, x + y)
    if verdict == 0:
        return SimpleNamespace(status="optimal", objective=numbers.q())
    if verdict == 1:
        return SimpleNamespace(status="infeasible point", outside=_outside(info, numbers))
    if verdict == 2:
        return SimpleNamespace(status="no bound", multiplier=_multiplier(info, numbers))
    return SimpleNamespace(status="gap", primal=numbers.q(), dual=numbers.q())


def check_farkas(p, y):
    """Whether y proves that no point satisfies the constraints.  status: "infeasible" (value > 0), "not positive" (value)
    or "no bound" (multiplier)."""
    verdict, info, numbers, _ = p._ask(3, _numbers(y, "y", p.rows))
    if verdict == 2:
        return SimpleNamespace(status="no bound", multiplier=_multiplier(info, numbers))
    return SimpleNamespace(status="not positive" if verdict else "infeasible", value=numbers.q())


def check_ray(p, x, d):
    """Whether the point x and the direction d prove that the objective has no lower bound.  status: "unbounded" (slope),
    "infeasible point" (outside), "leaves" (at, value: d moves this towards a finite bound) or "not descending" (slope)."""
    x, d = _numbers(x, "x", p.columns), _numbers(d, "d", p.columns)
    verdict, info, numbers, _ = p._ask(4, x + d)
    if verdict == 1:
        return SimpleNamespace(status="infeasible point", outside=_outside(info, numbers))
    if verdict == 2:
        return SimpleNamespace(status="leaves", at=_place(info), value=numbers.q())
    return SimpleNamespace(status="not descending" if verdict else "unbounded", slope=numbers.q())


def exact_bound(p, y):
    """The lower bound of the objective that y gives, exactly; None where it is minus infinity."""
    verdict, _, numbers, _ = p._ask(5, _numbers(y, "y", p.rows))
    return None if verdict else numbers.q()


def safe_bound(p, y):
    """A float that is a proved lower bound of the objective, from any float y (a solver's multipliers): lower.  It is -inf
    where the column `missing` (column, side) needs a bound it doesn't have.  projected: the numbers of y taken as 0."""
    y = np.array([float(v) for v in y], dtype=np.float64)
    if len(y) != p.rows:
        raise ValueError(f"y must have {p.rows} numbers, not {len(y)}")
    if not np.all(np.isfinite(y)):
        raise ValueError("y must be finite")
    _, (lower, column, upper, projected, _), _, _ = p._ask(6, floats=y)
    return SimpleNamespace(lower=lower, projected=int(projected),
                           missing=None if column < 0 else (int(column), "upper" if upper else "lower"))


def solve(p, columns=None, rows=None, max_steps=None, bland_after=20):
    """Exact simplex steps from a basis (none given: all rows basic) until the program is decided, with the proof.

    status: "optimal" (objective, x, y, columns, rows), "infeasible" (y, for check_farkas), "unbounded" (x and ray, for
    check_ray), "crossed bounds" (at: its lower bound is above its upper one) or, only with max_steps, "stopped" (columns,
    rows).  steps, degenerate: the steps, and those of them that didn't move the point."""
    if (columns is None) != (rows is None):
        raise ValueError("a basis has the statuses of columns and rows")
    if columns is None:
        basis = np.array([LOWER] * p.columns + [BASIC] * p.rows, dtype=np.uint8)
    else:
        basis = p._basis(columns, rows)
    if max_steps is not None and index(max_steps) < 0 or index(bland_after) < 0:
        raise ValueError("max_steps and bland_after must not be negative")
    verdict, info, numbers, statuses = p._ask(7, basis=basis, steps=-1 if max_steps is None else index(max_steps), bland=index(bland_after))
    r = SimpleNamespace(status=("optimal", "infeasible", "unbounded", "crossed bounds", "stopped")[verdict],
                        steps=int(info[-2]), degenerate=int(info[-1]))
    if verdict == 0:
        r.objective, r.x, r.y = numbers.q(), numbers.vector(p.columns), numbers.vector(p.rows)
    elif verdict == 1:
        r.y = numbers.qs(p.rows)
    elif verdict == 2:
        r.x, r.ray = numbers.qs(p.columns), numbers.qs(p.columns)
    elif verdict == 3:
        r.at = _place(info)
    if verdict in (0, 4):
        s = statuses.tolist()
        r.columns, r.rows = s[:p.columns], s[p.columns:]
    return r


def maximize(c, rows, lo, hi, start=None):
    """For _sage_milp: the greatest c.x with l <= a.x <= u for the rows (a, l, u) and lo <= x <= hi, as solve's result (its
    objective is that of -c), from the basis of an earlier result for as many rows and columns, if one is given."""
    p = Program([-v for v in c], [a for a, _, _ in rows], [l for _, l, _ in rows], [u for _, _, u in rows], lo, hi)
    return solve(p, *start) if start else solve(p)
