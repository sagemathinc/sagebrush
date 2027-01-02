"""Matrices over SR: the methods of Matrix for them, on _sage_symbolic_linalg's
algorithms.  Reached only from Matrix's SR branches in _sage_matrix (never
imported at the top of a module), so that Sage mode can load it lazily.

The entries stay as they are computed, not simplified.  A pivot is an entry
known not to be zero (_Entries.is_zero); where it is needed and can't be
decided, the work is refused.  Every output is admitted before it is built
(_shape), and the entries of a workspace together are bounded
(_SR_MAX_CHARS).  Matrices of polynomials take the same paths over their ring
or its field of fractions.
"""

import math as _math
from fractions import Fraction as _F

from _sage_matrix import (_is_symbolic_function, Matrix, Vector, _shape, _sa, _norm, _bounded_list, _sr_rational, _symbolic_entry,
                          _loose_matrix, _POLYNOMIALS)

# the most rows or columns of a matrix whose eigenvalues are looked for
_SR_MAX = 16
# the most characters of engine strings a workspace may hold after a row
# operation (expression swell is not bounded by the number of operations)
_SR_MAX_CHARS = 4 << 20
# the tries of _Entries._by_decimals, and those with other floats (_Entries._steady)
_TRIES = 8
_FLOAT_TRIES = 4
# the choices of signs tried for the variables in functions with branches: all of them for up to 10 variables
_SIGNS = 1024


def _memory_error(what, need, limit):
    import _memguard
    return _memguard.memory_guard(what, need, limit, "one symbolic matrix", fixed=True)


def _sr_guard(r, w):
    """A symbolic r x w workspace: at most _SR_MAX rows and columns."""
    if max(r, w) > _SR_MAX:
        raise _memory_error("A symbolic %d x %d workspace" % (r, w), max(r, w), _SR_MAX)


def _chars(x):
    """The size of an entry: its engine string's length (a number's digits)."""
    s = getattr(x, "_s", None)
    return len(s) if s is not None else len(repr(x))


def _sr(x):
    return _sa().SR(x)


def _la():
    import _sage_symbolic_linalg
    return _sage_symbolic_linalg


def _entry(x):
    """x in SR; an algebraic number that SR doesn't take as it is.

    TESTS::

        sage: s = AA(3).sqrt(); A = matrix(SR, [[s, 0], [3, s]]); (A + matrix(RR, [[0, 1], [0, 0]])).det(), A.rank()
        (0.000000000000000, 2)
    """
    return _symbolic_entry(x)


_sage_sr = _entry


def _fractions(a, what=None):
    """The field of fractions F of the ring of a matrix of polynomials a
    (Matrix._poly), None for another matrix. what: an operation that is only
    done over SR, refused where SR would lose the coefficients' ring (a
    number field, a finite field)."""
    P = getattr(a, "_poly", None)
    if P is None:
        return None
    if what is not None:
        B = P.ring().base_ring() if type(P).__name__ == "_FractionField" else P.base_ring()
        if B is not _sa().ZZ and B is not _sa().QQ:
            raise NotImplementedError("%s of a matrix over %r is not available in sagebrush yet" % (what, P))
        return None
    if type(P).__name__ == "_FractionField":
        return P
    if not hasattr(P, "fraction_field"):
        raise NotImplementedError("the elimination of a matrix over %r is not available in sagebrush yet" % (P,))
    return P.fraction_field()


def _field_echelon(rows, ncols, F):
    """(the reduced row echelon form, the pivot columns) of rows over the
    field F, by Gauss-Jordan elimination."""
    rows, piv, r = [[F(x) for x in row] for row in rows], [], 0
    for j in range(ncols):
        p = next((i for i in range(r, len(rows)) if rows[i][j] != 0), None)
        if p is None:
            continue
        rows[r], rows[p] = rows[p], rows[r]
        c = rows[r][j]
        rows[r] = [x / c for x in rows[r]]
        for i in range(len(rows)):
            if i != r and rows[i][j] != 0:
                c = rows[i][j]
                rows[i] = [x - c * y for x, y in zip(rows[i], rows[r])]
        piv.append(j)
        r += 1
    return rows, piv


def _sr_matrix(rows, ncols):
    return Matrix(_sa().SR, rows, ncols)


# ---- the entries, as _sage_symbolic_linalg asks for them

# (functions without a branch: one of them that isn't zero everywhere is no
# zero divisor)
_MEROMORPHIC = frozenset(("sin", "cos", "tan", "cot", "sec", "csc", "sinh", "cosh", "tanh", "coth", "sech", "csch", "exp", "gamma", "erf"))


def _is_expression(e):
    return type(e).__name__ == "Expression"


def _nodes(entries):
    """The distinct subexpressions of the entries."""
    seen, todo = set(), [e for e in entries if _is_expression(e)]
    while todo:
        e = todo.pop()
        if e._s not in seen:
            seen.add(e._s)
            yield e
            todo.extend(e.operands())


def _point(name, turn):
    """An integer between 507 and 1515 for the variable name: names in a
    pattern, as a11, a12, a21, should not give values in one."""
    h = 7 + 389 * turn
    for c in [ord(c) for c in name] + [1, 2, 3]:
        h = (h * h + 31 * c + 17) % 1000003
    return 507 + h % 1009


class _Number:
    """A real number: a fraction, and the kinds of floats it came from."""

    def __init__(self, v, kinds=frozenset()):
        self.v, self.kinds = v, kinds if v else frozenset()

    def __add__(self, o):
        return _Number(self.v + o.v, self.kinds | o.kinds)

    def __mul__(self, o):
        return _Number(self.v * o.v, self.kinds | o.kinds)

    def __neg__(self):
        return _Number(-self.v, self.kinds)


def _factors(e):
    return e.operands() if e._op()[0] == "mul" else [e]


def _sum_power(t):
    """(s, n) for the factor t = s^n, s a sum and n an integer, else None."""
    n = 1
    if t._op()[0] == "pow":
        t, n = t.operands()
        n = _sr_rational(n)
    return (t, n) if isinstance(n, int) and t._op()[0] == "add" else None


def _turnable(f):
    """Whether the sum f has no term as I*x, with a complex coefficient: Sage leaves (I*x + 1)*(-I*x - 1)."""
    return not any(u._op()[0] == "complex" for t in f.operands() if t._op()[0] == "mul" for u in t.operands())


def _joined(e):
    """e, where a sum and its negative that are both factors in it are one factor: (x + 1)*(-x - 1) is -(x + 1)^2."""
    known, seen, todo, twice = {}, set(), [e], False
    while todo:
        t = todo.pop()
        if t._s in seen:
            continue
        seen.add(t._s)
        op = t._op()[0]
        if op == "add":
            todo.extend(t.operands())
        elif op in ("mul", "pow"):
            sums = [p[0] for p in map(_sum_power, _factors(t)) if p]
            here = {f._s: f for f in sums}
            # (-((x + 1)*(-x - 1)) prints as (x + 1)*(x + 1))
            twice = twice or len(here) < len(sums)
            known.update(here)
            todo.extend(sums)
    turned = {k for k, f in known.items() if str(f)[:1] == "-" and (-f)._s in known and _turnable(f)}
    if not turned and not twice:
        return e
    done = {}

    def build(t):
        r = done.get(t._s)
        if r is not None:
            return r
        op, r = t._op()[0], t
        if op == "add":
            r = _sr(0)
            for u in t.operands():
                r = r + build(u)
        elif op in ("mul", "pow"):
            # (the number last, as -1*(x + 1) is -x - 1)
            r, c = _sr(1), _sr(1)
            for u in _factors(t):
                p = _sum_power(u)
                if p:
                    f, n = p
                    if f._s in turned:
                        f, c = -f, -c if n % 2 else c
                    u = build(f) ** n
                elif u.is_numeric():
                    c = c * u
                    continue
                r = r * u
            r = r * c
        done[t._s] = r
        return r

    return build(e)


class _Entries:
    """Entries in SR.  is_zero(e) is False when e has a nonzero value at a
    point, certified by an enclosure, so that e isn't zero identically; with
    roots, logarithms, absolute values and the like at points near 0 with
    every choice of signs of the variables in them, as sqrt(x^2) - x is 0 on
    one side only (of more than 10 variables 1024 choices; further away e may
    still vanish, as abs(x - 5) - x + 5 does for x > 5).  An
    undefined function u(x) stands for a number of its own.  A function
    without an enclosure (erf, zeta) is taken by its decimal value, where
    rounding can't have decided it (_by_decimals).  Floating-point numbers are
    the exact numbers they store, and e counts as nonzero only if small
    changes of them change it little (_steady).

    EXAMPLES::

        sage: var('y'); u = function('u')
        y
        sage: matrix(SR, [[sqrt(x) - 1, 1], [1, u(x)]]).rank(), matrix(SR, [[sin(2*x) - 2*sin(x)*cos(x), 1], [0, y]]).rank()
        (2, 1)
        sage: matrix(SR, [[sqrt(x^2) - x]]).rank()
        Traceback (most recent call last):
        ...
        NotImplementedError: cannot decide whether an entry in column 0 is zero; the rank is at least 0
    """

    def __init__(self, entries):
        import _sage_expr
        self.x, self.zero, self.one = _sage_expr, _sr(0), _sr(1)
        self.calls = any(self._undefined(e) for e in _nodes(entries))
        self.branches = bool(self._branched(entries))

    def _branched(self, entries):
        """The names of the variables in roots, logarithms, absolute values
        and other functions with branches."""
        names = set()
        for e in _nodes(entries):
            kind = e._op()[0]
            if kind == "pow":
                b, n = e.operands()
                if not isinstance(_sr_rational(n), int):
                    names.update(b._names())
            elif kind.startswith("fun:") and kind[4:] not in _MEROMORPHIC and not self._undefined(e):
                names.update(e._names())
        return names

    @staticmethod
    def _undefined(e):
        kind = e._op()[0]
        return e._s[:1] == "D" or kind.startswith("fun:") and kind not in ("fun:abs", "fun:factorial") and type(e.operator()).__name__ == "NewSymbolicFunction"

    def expand(self, e):
        return e.expand() if _is_expression(e) else e

    def is_plain_zero(self, e):
        return _is_expression(e) and e.is_trivial_zero()

    def joined(self, e):
        """The determinant e, where a sum and its negative are one factor: only once it is whole, as a term
        with t^2 cancels t*t, but not (-t)*(-t).

        EXAMPLES::

            sage: matrix(SR, [[0, x + 1], [-x - 1, 0]]).det(), matrix(SR, [[0, 1/(x + 1)], [-x - 1, 0]]).det()
            ((x + 1)^2, 1)
            sage: t = 1 - x; matrix(SR, [[t, t^2 - 1], [1, t]]).det()
            1
        """
        return _joined(e) if _is_expression(e) else e

    def size(self, e):
        return _chars(e)

    def grew(self, total):
        if total > _SR_MAX_CHARS:
            raise _memory_error("The entries of a symbolic elimination", total, _SR_MAX_CHARS)

    def inexact(self, e):
        return _is_expression(e) and self.x._FLOAT_TOKEN.search(e._s) is not None

    def unrounded(self, rows):
        """The expanded rows with v*s for each floating-point coefficient, v
        the exact number it stores and s a symbol; their context; and the
        function that makes floats of the coefficients with an s again.
        Real numbers alone become _Numbers."""
        def one(c, v):
            c = c.real_part() if v[0] else c.imag_part()
            return c / c   # (1.0 with the precision of c)

        values = [[self.value(_sr(e)) for e in r] for r in rows]
        if all(v is not None and v[1] == 0 for r in values for v in r):
            kinds = {}

            def number(e, v):
                if not v[0] or not self.inexact(e):
                    return _Number(v[0])
                o = one(e, v)
                kinds[o._s] = o
                return _Number(v[0], frozenset((o._s,)))

            def back(e):
                return _math.prod((kinds[s] for s in sorted(e.kinds)), start=self._number((e.v, 0)))
            return [[number(e, v) for e, v in zip(r, w)] for r, w in zip(rows, values)], _RingEntries(_Number), back

        names, symbols = {n for r in rows for e in r if _is_expression(e) for n in e._names()}, {}

        def terms(e):
            e = _sr(e).expand()
            return [t.operands() if t._op()[0] == "mul" else [t] for t in (e.operands() if e._op()[0] == "add" else [e])]

        def exact(c):
            v = self.value(c) if self.inexact(c) else None
            if v is None:
                return c
            if v == (0, 0):
                return self.zero
            o = one(c, v)
            if o._s not in symbols:
                name = "sbFloat%d" % len(symbols)
                while name in names:
                    name += "_"
                symbols[o._s] = _sa().SR.var(name), o
            return self._number(v) * symbols[o._s][0]

        def rounded(e):
            ones, parts = {s._s: o for s, o in symbols.values()}, {}
            for t in terms(e):
                c, rest, used = self.one, self.one, set()
                for f in t:
                    base = f.operands()[0] if f._op()[0] == "pow" else f
                    if base._s in ones:
                        used.add(base._s)
                    elif f.is_numeric():
                        c = c * f
                    else:
                        rest = rest * f
                p = parts.setdefault(rest._s, [rest, self.zero, set()])
                p[1] = p[1] + c
                p[2] |= used
            total = self.zero
            for rest, c, used in parts.values():
                if not c.is_trivial_zero():
                    for s in sorted(used):
                        c = c * ones[s]
                    total = total + c * rest
            return total

        return [[sum((_math.prod(map(exact, t), start=self.one) for t in terms(e)), self.zero) for e in r] for r in rows], self, rounded

    @staticmethod
    def _number(v):
        QQ = _sa().QQ
        return _sr(QQ(v[0])) + (_sr(QQ(v[1])) * _sa().I if v[1] else 0)

    def value(self, e):
        """The real and the imaginary part of a plain number, floats as the
        exact numbers they are; None for anything else."""
        if not _is_expression(e) or not e.is_numeric():
            return None
        e = self.x._exact_values(e)
        if e is None:
            return None
        parts = [getattr(p, "_s", "") for p in (e.real_part(), e.imag_part())]
        return tuple(_F(s[1:-1]) for s in parts) if all(s[:1] == "n" for s in parts) else None

    def is_zero(self, e):
        if not _is_expression(e):
            return bool(e == 0)
        if e.is_trivial_zero():
            return True
        if e._s in ("c+", "c-", "cu") or self.x._is_directed(e._s):
            return None
        if not e._names() and not self.calls:
            points = [(e, 128), (e, 1024)]
        elif self.branches:
            c = self._without_calls(e)
            names = [] if c is None else sorted(self._branched([c]))
            n = 2 ** len(names)
            # (more than 10 variables: a part of the choices, the first and the last among them)
            tries = range(n) if n <= _SIGNS else [0, n - 1] + [int(_math.sqrt(k) % 1 * 2 ** 40) * 0x9E3779B1 % n for k in range(2, _SIGNS)]
            if c is not None and all(self._nonzero_at(c, {v: 1 - 2 * (k >> j & 1) for j, v in enumerate(names)}, 0, 256) for k in tries):
                return False
            points = []
        else:
            points = [(e, 128), (e, 1024)]
        if any(self._nonzero_at(e, None, turn, bits) for turn, (e, bits) in enumerate(points)):
            return False
        try:
            z = e._zero_status()
            if z is not None and (z or not self.branches):
                return z
            return True if e.is_zero() or self.size(e) < 10000 and e.simplify_trig().is_trivial_zero() else None
        except (NotImplementedError, ValueError, ArithmeticError):
            return None

    def _nonzero_at(self, e, signs, turn, bits):
        """Whether e has a certified nonzero value at a point: a rational
        number between 1/2 and 3/2 for each variable, times its sign."""
        try:
            if self.calls:
                e = self._without_calls(e)
                if e is None:
                    return False
            at = {v: _sr((signs or {}).get(str(v), 1)) * _sr(_sa().QQ((_point(str(v), turn), 1013))) for v in e.variables()}
            if self.inexact(e):
                return self._steady(e, at, bits)
            if at:
                e = e.subs(at)
            b = self.x._ball(e, bits)
            if b == "base":
                return self._by_decimals(e)
            return b is not None and any(lo[0] > 0 or hi[0] < 0 for lo, hi in b)
        except (NotImplementedError, ValueError, ArithmeticError, TypeError):
            return False

    def _steady(self, e, at, bits):
        """Whether e, with floating-point numbers, has a nonzero value at the
        point that changes little when they change in the 13th digit: so
        sin(1.0*x) - sin(x) and sin(0.1*x) - sin(x/10) don't."""
        first = None
        for t in range(_FLOAT_TRIES + 1):
            c = self._exact(e, t, [0])
            if c is None:
                return False
            c = c.subs(at) if at else c
            b = self.x._ball(c, bits)
            if b == "base":
                v = self._values(c, {}, 0)
                if v is None:
                    return False
                v = _F(v[0].real), _F(v[0].imag)
            elif b is None or any(abs(k) > 5000 for part in b for _, k in part):
                return False
            else:
                v = tuple((_F(lo[0]) * _F(2) ** lo[1] + _F(hi[0]) * _F(2) ** hi[1]) / 2 for lo, hi in b)
                if not any(lo[0] > 0 or hi[0] < 0 for lo, hi in b):
                    return False
            first = first or v
            if v == (0, 0) or max(abs(v[0] - first[0]), abs(v[1] - first[1])) * 1000 > max(map(abs, first)):
                return False
        return True

    def _exact(self, e, t, count):
        """e with the exact numbers that its floats store, for t > 0 changed
        by a factor near 1; None if there is none."""
        if not self.inexact(e):
            return e
        v = self.value(e)
        if v is not None:
            if t:
                for i in (0, 1):
                    count[0] += 1
                    v = v[:i] + (v[i] * (1 + _F(self._waves(count[0])[t]) / 10 ** 13),) + v[i + 1:]
            return self._number(v)
        parts = [self._exact(p, t, count) for p in e.operands()]
        if not parts or any(p is None for p in parts):
            return None
        op = e._op()[0]
        if op == "add":
            return sum(parts[1:], parts[0])
        return _sr(_math.prod(parts[1:], start=parts[0]) if op == "mul" else parts[0] ** parts[1] if op == "pow" else e.operator()(*parts))

    def _without_calls(self, e):
        """e with a symbol for each outermost call of an undefined function;
        None when two calls of one function may have the same arguments."""
        calls, todo, heads = {}, [e], {}
        while todo:
            t = todo.pop()
            if self._undefined(t):
                if t._s not in calls:
                    calls[t._s] = t
                    heads.setdefault(t._s.split("{")[0], []).append(t.operands())
            else:
                todo.extend(t.operands())
        for args in heads.values():
            for i, a in enumerate(args):
                for b in args[:i]:
                    if not any(self._nonzero_at(_sr(p) - _sr(q), None, 0, 128) for p, q in zip(a, b)):
                        return None
        if not calls:
            return e
        used, name = set(e._names()), "sbCall"
        while any(v.startswith(name) for v in used):
            name += "_"
        return e.subs({c: _sa().SR.var("%s%d" % (name, i)) for i, c in enumerate(calls.values())})

    def _by_decimals(self, e):
        """Whether e isn't zero, where a function in it has no enclosure: the
        parts that aren't exact doubles are varied in the 13th digit
        together, _TRIES times, and neither e nor a part of it that has such
        a function may change much; no proof, but rounding can't pass."""
        v = self._values(e, {}, 0)
        return v is not None and v[0] != 0

    def _values(self, e, known, depth):
        """The values of the constant e as complex doubles, one for each try;
        None where they vary too much or can't be had."""
        if e._s in known:
            return known[e._s]
        known[e._s] = None
        b = None if depth > 50 else self.x._ball(e, 256)
        if b is None:
            return None
        if b != "base":
            ends = [[_F(m) * _F(2) ** k for m, k in part] for part in b]
            v = complex(*(float((lo + hi) / 2) for lo, hi in ends))
            width = float(max(hi - lo for lo, hi in ends))
            if width == 0 and (v.real, v.imag) == (ends[0][0], ends[1][0]):
                error = 0
            else:
                error = 1e-13 * abs(v) + width
            values = [v + error * w for w in self._waves(len(known))]
        else:
            kind, parts = e._op()[0], [self._values(t, known, depth + 1) for t in e.operands()]
            if not parts or None in parts:
                return None
            if kind == "add":
                values = [sum(p) for p in zip(*parts)]
            elif kind == "mul":
                values = [_math.prod(p) for p in zip(*parts)]
            elif kind == "pow":
                values = [a ** b for a, b in zip(*parts)]
            else:
                f, number = e.operator(), lambda z: _sr(z.real if z.imag == 0 else _sa().CDF(z))
                values = [complex(_sr(f(*map(number, p))).n()) * (1 + 1e-13 * w) for p, w in zip(zip(*parts), self._waves(len(known)))]
        least = min(map(abs, values))
        if not max(map(abs, values)) < float("inf") or max(abs(v - values[0]) for v in values) > 1e-3 * least:
            return None
        known[e._s] = values
        return values

    @staticmethod
    def _waves(k):
        """_TRIES numbers in [-1, 1] for the k-th part."""
        return [_point("%d,%d" % (k, t), 0) / 504 - 2.006 for t in range(_TRIES)]


class _RingEntries:
    """Entries in the ring P of polynomials or their fractions."""

    def joined(self, e):
        return e

    def __init__(self, P):
        self.zero, self.one = P(0), P(1)

    def expand(self, e):
        return e

    def is_zero(self, e):
        return bool(e == 0)

    is_plain_zero = is_zero

    def size(self, e):
        return 0

    def grew(self, total):
        pass

    def inexact(self, e):
        return False


def _finite(prec):
    return callable(prec) and str(prec()) != "+Infinity"


def _interval(e):
    return callable(getattr(e, "contains_zero", None))


def _coefficients(e):
    """(the coefficients of a series or a polynomial, its constant one first, whether there are no others);
    None for an element of another ring."""
    from _sage_poly import PolynomialRing_
    from _sage_series import Series, _poly_elt
    if isinstance(e, Series):
        if not e._R._laurent and e._v:
            return [0, *e._c], e._prec is None
        return list(e._c) or [0], e._prec is None
    if not _poly_elt(e) and not isinstance(getattr(e, "_ring", None), PolynomialRing_):   # (S[y] over series S)
        return None
    if type(e).__name__.startswith("MPoly"):
        d = {tuple(m): c for m, c in e.dict().items()}
        one = (0,) * e.parent().ngens()
        return [d.pop(one, 0), *d.values()], True
    return list(e.list()) or [0], True


def _uncertain(e):
    """Whether e is known to a precision only: a series with a precision, or
    one with such a coefficient at any depth (O(q^2) as a constant of
    QQ[['q']][['t']], whose precision in t is infinite)."""
    return _finite(getattr(e, "prec", None)) or _uncertain_coefficient(e)


def _uncertain_coefficient(e):
    cs = _coefficients(e)
    return cs is not None and any(
        _finite(getattr(c, "precision_absolute", None)) or _interval(c) or _uncertain_coefficient(c) for c in cs[0])


def _null(e):
    """Whether e is 0: True or False where that is certain, None for O(q^2), a p-adic O(5^3) or an interval
    that contains 0 and other numbers, and for a series or a polynomial with such coefficients and no other."""
    cs = _coefficients(e)
    if cs is not None:
        zeros = [_null(c) for c in cs[0]]
        return False if False in zeros else None if None in zeros or not cs[1] else True
    if _interval(e):
        return None if e.contains_zero() and not e == 0 else bool(e == 0)
    if e == 0:
        return None if _finite(getattr(e, "precision_absolute", None)) else True
    return False if e != 0 else None


class _LooseEntries(_RingEntries):
    """Entries of a ring sagebrush doesn't record: an entry is skipped as
    zero only if it is exactly 0; one that compares equal to 0 with a finite
    precision (O(q^3) == 0 for a power series) carries that precision."""

    def is_plain_zero(self, e):
        return _null(e) is True

    def is_zero(self, e):
        """True only for an exact 0; None for an entry that is zero only to
        its precision (O(q^n), which compares equal to 0 but isn't a certain
        zero) or an interval that contains 0 and other numbers; False for one
        that is certainly not zero.  An undecided entry stops the elimination
        in words, rather than be taken as a zero or as a pivot."""
        return _null(e)


def _symbolic_rows(rows):
    """(the rows with entries in SR, their context)."""
    rows = [[_entry(x) for x in r] for r in rows]
    return rows, _Entries([x for r in rows for x in r])


def _loose_rows(rows):
    """(the rows with the integers as elements of the ring of the others,
    their context), for entries of a ring sagebrush doesn't record."""
    e = next(x for r in rows for x in r if not isinstance(x, (int, _F)))
    R = e.parent() if hasattr(e, "parent") else None
    ring = R if callable(R) else lambda n: e * 0 + n
    # (an exact 0 of the ring: a plain 0 times O(q^2) is O(q^2))
    ctx = _LooseEntries(ring)
    ctx.parent, is_field = R, getattr(R, "is_field", None)
    ctx.field = is_field() if callable(is_field) else None
    return [[ring(x) if type(x) is int else x for x in r] for r in rows], ctx


def _entry_rows(rows, ncols):
    """The rows of a matrix that isn't one of polynomials, and their context:
    over SR, or as they are where sagebrush doesn't record their ring
    (elements of a tower or of a field of rational functions, power series,
    intervals, functions f(x) = x^2: _ffmat_loose)."""
    M = Matrix(_sa().SR, [], ncols)
    M._rows = rows
    return _loose_rows(rows) if _ffmat_loose(M) else _symbolic_rows(rows)


def _ring_rows(rows, P):
    return [[P(x) for x in r] for r in rows], _RingEntries(P)


def _over(rows, k, F):
    """The matrix of the rows, with k columns, over SR or the ring F."""
    from _sage_matrix import _in_ring
    A = _sr_matrix([[_norm(x) for x in r] for r in rows] if F is None else rows, k)
    return A if F is None else _in_ring(F, A)


# ---- the Matrix methods' SR paths

def echelon_form(a, fractions=False):
    """The reduced echelon form; the pivots are entries known not to be zero.
    fractions: over the field of fractions of the entries' ring (rref).

    EXAMPLES::

        sage: E = matrix([[x, 1], [1, x]]).echelon_form(); E, E.is_immutable()
        (
        [1 0]
        [0 1], True
        )
        sage: matrix([[x, 1, 2], [x^2, x, 3]]).echelon_form()
        [  1 1/x   0]
        [  0   0   1]
    """
    P = getattr(a, "_poly", None)
    if P is not None:
        if type(P).__name__ != "_FractionField":
            raise NotImplementedError("the echelon form of a matrix over %r is not available in sagebrush yet; rref() gives the one over its field of fractions" % (P,))
        return field_echelon_form(a)
    rows, ctx = _entry_rows(a._rows, a.ncols())
    E = _over((_la().Elimination if fractions else _ring_elimination)(rows, a.ncols(), ctx).run().M, a.ncols(), None)
    E.set_immutable()   # (as Sage's: a change needs a copy)
    return E


def pivots(a):
    F = _fractions(a)
    if F is not None:
        return tuple(_field_echelon(a._rows, a.ncols(), F)[1])
    rows, ctx = _entry_rows(a._rows, a.ncols())
    return tuple(_la().Elimination(rows, a.ncols(), ctx).run().pivots)


def rank(a):
    F = _fractions(a)
    if F is not None:
        return len(_field_echelon(a._rows, a.ncols(), F)[1])
    rows, ctx = _entry_rows(a._rows, a.ncols())
    return _la().rank(rows, a.nrows(), a.ncols(), ctx)


def _ring_elimination(rows, ncols, ctx):
    """The elimination for an echelon form over the entries' ring: where it
    is no field (power series), a pivot that isn't a unit is refused (Sage's
    form over such a ring keeps it, matrix([[q]]) stays [q])."""
    la = _la()
    if not (isinstance(ctx, _LooseEntries) and ctx.field is False):
        return la.Elimination(rows, ncols, ctx)

    class Units(la.Elimination):
        def scale(self, r, j):
            if not self.M[r][j].is_unit():
                raise NotImplementedError("the echelon form of a matrix over %s with a pivot that isn't a unit is not available in sagebrush yet; rref() gives the one over its field of fractions" % (ctx.parent,))
            la.Elimination.scale(self, r, j)
    return Units(rows, ncols, ctx)


def _ffmat_loose(a):
    """Whether a's entries stay as they are: their ring isn't recorded
    (_sage_ffmat._unrecorded), or they are functions f(x) = x^2 and numbers,
    with no symbolic expression among them.  A join takes those for symbolic;
    here they stay functions.

    EXAMPLES::

        sage: f(x) = x^2; matrix([[f, 1], [1, f]]).det()
        x |--> x^4 - 1
    """
    from _sage_ffmat import _unrecorded
    if _unrecorded(a):
        return True
    if getattr(a, "_is_ffmatrix", False) or a._base is not _sa().SR:
        return False
    from _sage_expr import Expression
    from _sage_lang import SymbolicFunction
    kinds = {type(x) for r in a._rows for x in r}
    if not any(issubclass(t, SymbolicFunction) for t in kinds) or any(issubclass(t, Expression) for t in kinds):
        return False
    # (nor an equation, as a function x |--> x == 1)
    return not any(isinstance(x, SymbolicFunction) and not x._vec and x._expr.is_relational() for r in a._rows for x in r)


def _square_rows(a):
    """(the rows, their context, the ring of polynomials or None)."""
    P = getattr(a, "_poly", None)
    return (*(_entry_rows(a._rows, a.ncols()) if P is None else _ring_rows(a._rows, P)), P)


def det(a):
    """The determinant, without a division.

    EXAMPLES::

        sage: var('a b')
        (a, b)
        sage: matrix([[a, b], [b, a]]).det(), matrix(SR, 4, 4, lambda i, j: x if i == j else i - j).det()
        (a^2 - b^2, x^4 + 20*x^2)
    """
    if a.nrows() == 1 and getattr(a, "_poly", None) is None and _ffmat_loose(a):
        return a._rows[0][0]   # (an entry of any ring, even one without its 0 and 1)
    rows, ctx, P = _square_rows(a)
    d = _la().determinant(rows, a.nrows(), ctx)
    return _sr(d) if P is None and isinstance(ctx, _Entries) else d


def is_singular(a):
    """Whether the determinant is 0; refused where that isn't proved, as for
    a determinant O(q^2) or an interval that contains 0 and other numbers.

    EXAMPLES::

        sage: R.<q> = PowerSeriesRing(QQ)
        sage: matrix([[1, q], [q, q^2]]).is_singular(), matrix([[1, 1], [1, 2 + O(q^2)]]).is_singular()
        (True, False)
        sage: matrix(SR, [[2.0, 1], [1, 3]]).is_singular(), matrix(SR, [[1/2, 1], [1, 2]]).is_singular()
        (False, True)
        sage: matrix(SR, [[sqrt(x^2) - x]]).is_singular()  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: cannot decide whether an entry in column 0 is zero; the rank is at least 0
    """
    d = det(a)
    if not _ffmat_loose(a):
        if not _is_expression(d) or d.is_relational():
            return bool(d == 0)
        z = _square_rows(a)[1].is_zero(d)
        return rank(a) < a.nrows() if z is None else z  # (the rank decides, or says what it can't decide)
    z = _null(d)
    if z is None:
        raise NotImplementedError("whether this matrix is singular can't be determined: its determinant is zero to the precision of its entries")
    return z


def _entries_ring(a):
    """The ring in which the entries of a loose matrix meet, that of their sum; None where they don't add."""
    try:
        # (their zeros are enough, and short: w^(2^60) + 1 is not)
        rings = []
        for x in (x for r in a._rows for x in r):
            P = x.parent() if hasattr(x, "parent") else None
            if P is not None and not any(P is Q for Q in rings):
                rings.append(P)
        t = sum(P(0) for P in rings)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):  # (or not here: intervals in ZZ[['q']][['t']])
        return None
    R = t.parent() if hasattr(t, "parent") else None
    return R if callable(R) else None


def _in_fractions(rows, a):
    """The rows of an inverse or of a solution, computed from the entries of a, in the field of fractions of their ring
    of series: 1 + q in the inverse of a matrix over QQ[['q']] is a Laurent series, and so are products with it.

    EXAMPLES::

        sage: q = QQ[['q']].gen(); A = matrix([[1 + q, 0], [0, 1]]); B = matrix([[q, 0], [0, 1]])
        sage: (~A)[0, 0].parent(), B.is_invertible(), (~A*B).is_invertible(), A.solve_right(B).is_invertible()
        (Laurent Series Ring in q over Rational Field, False, True, True)
    """
    from _sage_series import _frac, _series_base
    R = _entries_ring(a) if _ffmat_loose(a) else None
    F = _frac(R) if R is not None and _series_base(R) else R
    return rows if F is R else [[F(x) for x in r] for r in rows]


def _domain(B):
    """Whether B has no zero divisors, asked of the ring at its bottom: series and polynomials over a domain are one."""
    from _sage_series import _is_domain, _is_padic, _poly_base, _series_base
    while _series_base(B) or _poly_base(B):
        B = B.base_ring()
    return _is_padic(B) or _is_domain(B)


def _nilpotent(e, B):
    """Whether a power of the element e of B is 0; None where the terms that are known don't tell."""
    if _domain(B):
        return _null(e)
    cs = _coefficients(e)
    if cs is not None:
        known = [_nilpotent(c, B.base_ring()) for c in cs[0]]
        return False if False in known else None if None in known or not cs[1] else True
    n = int(B.characteristic())   # (Zmod(n): a power not less than every exponent in n)
    return bool(B(e) ** max(1, n.bit_length()) == 0) if n else None


def _unit(e, R=None):
    """Whether e is a unit of its ring R: True, False, or None where the terms
    that are known don't tell.  A power series is one if its constant term
    is, a polynomial if its constant term is and the others are nilpotent, a
    Laurent series if its first coefficient that isn't 0 is (over a domain).

    EXAMPLES::

        sage: from _sage_matrix_sr import _unit
        sage: P.<a> = Zmod(4)[]; _unit(1 + 2*a), _unit(1 + a), _unit(2 + a)
        (True, False, False)
        sage: S.<q> = QQ[[]]; L.<u> = LaurentSeriesRing(Qp(5)); _unit(O(q)), _unit(O(q^0)), _unit(L([O(5^3)]))
        (False, None, None)
        sage: Y.<y> = S[]; _unit(y), _unit(Y(q)), _unit(Y(1 + q)), _unit(1 + O(q^2)*y)
        (False, False, True, None)
    """
    from _sage_series import Series, _is_padic, _is_unit
    if R is None:
        R = e.parent() if hasattr(e, "parent") else None
    cs = _coefficients(e)
    if cs is None:
        z = _null(e)
        if z is None:   # (of the p-adic integers, O(5^3) is no unit)
            return False if R is not None and _is_padic(R) and not R._field and e.precision_absolute() > 0 else None
        return not z and (R is None or bool(_is_unit(e, R)))
    B, (cs, exact) = R.base_ring(), cs
    if not isinstance(e, Series):
        parts = [_unit(B(cs[0]), B)] + [_nilpotent(c, B) for c in cs[1:]]
        return False if False in parts else None if None in parts else True
    if not R._laurent:
        return _unit(B(cs[0]), B) if exact or e._prec > 0 else None
    zeros = [_null(c) for c in cs]
    if B.is_field():
        return True if False in zeros else None if None in zeros or not exact else False
    for c, z in zip(cs, zeros):
        if z is not True:
            u = None if z is None else _unit(B(c), B)
            return None if u is False and not _domain(B) else u
    return False if exact else None


def is_invertible(a):
    """Whether the determinant is a unit of the entries' ring; refused where
    what is known of the entries doesn't tell.

    EXAMPLES::

        sage: R.<q> = PowerSeriesRing(QQ)
        sage: [matrix([[f, 0], [0, 1]]).is_invertible() for f in (q, 1 + q, O(q^2), 1 + O(q^2))]
        [False, True, False, True]
        sage: P.<t> = QQ[]
        sage: matrix([[t, 1], [1, 0]]).is_invertible(), matrix([[t, 1], [1, 1]]).is_invertible()
        (True, False)
        sage: matrix([[q, 1/q], [0, 1]]).is_invertible(), matrix([[ZZ[['q']](2), q], [0, 1]]).is_invertible()
        (True, True)
        sage: s = QQ['z'].quotient(polygen(QQ, 'z')^2, 's').gen(); [matrix([[f, 7], [0, 1]]).is_invertible() for f in (s, 1 + s)]
        [False, True]
    """
    d = det(a)
    R = a._held()
    if type(R).__name__ in ("QuotientRing_", "_QuadraticQuotient"):
        # (not every element but 0 is a unit of a quotient ring)
        try:
            return bool(R(d) != 0 and 1 / R(d) != 0)
        except ArithmeticError:
            return False
    if not _ffmat_loose(a):
        return bool(d != 0)
    # (matrix([[q, 1/q], [0, 1]]) is one over Laurent series, though its determinant q is a power series)
    R = _entries_ring(a)
    if R is None:
        # (rings that don't add here, such as ZZ[['q']] and RIF: beside intervals 2 + q is
        # the unit that it is over QQ; otherwise a non-unit of one ring may be a unit where they meet)
        from _sage_series import _rational_base
        P = [x.parent() for r in a._rows for x in r if hasattr(x, "parent")]
        if any(type(K).__name__ == "RealIntervalField_" for K in P):
            d = _rational_base(d.parent())(d) if hasattr(d, "parent") else d
        elif not _unit(d):
            raise NotImplementedError("whether this matrix is invertible can't be determined: its entries have no common ring in sagebrush yet")
    u = _unit(d if R is None else R(d))
    if u is None:
        raise NotImplementedError("whether this matrix is invertible can't be determined: its determinant is known to the precision of its entries only")
    return u


def charpoly(a, var):
    """The characteristic polynomial, over SR.

    EXAMPLES::

        sage: matrix(SR, [[1, x], [x, 1]]).charpoly('t')
        t^2 - 2*t - x^2 + 1
        sage: t = GF(5)[['t']].gen(); f = matrix([[1, t], [7, 4]]).charpoly(); f, f[0].parent()
        (x^2 + 4 + 3*t, Power Series Ring in t over Finite Field of size 5)
    """
    from _sage_poly import PolynomialRing
    from _sage_ffmat import _unrecorded
    if a._rows and _unrecorded(a):
        # (power series, intervals, ... typed in: over the ring that a join records)
        from _sage_join import join
        M = join(a, Matrix(_sa().ZZ, [[]] * a.nrows(), 0), "augment")
        if isinstance(M, Matrix) and M.base_ring() is not _sa().SR:
            import _sage_matrix_poly
            return _sage_matrix_poly._charpoly(M, var)
    rows, ctx = _entry_rows(a._rows, a.ncols())
    R = a._held()
    if R is not None:
        # (without a division: in GF(5)[['t']] too)
        return PolynomialRing(R, var)([R(c) for c in _la()._berkowitz(rows, a.nrows(), ctx)[::-1]])
    R = PolynomialRing(_sa().SR, var)
    # (made without R's conversion, which takes a function for its expression)
    return type(R(0))(R, [c if _is_symbolic_function(c) else _sr(c) for c in _la().charpoly(rows, a.nrows(), ctx)])


def over_constants(a, R):
    """The matrix a over R (series, a quotient ring) over QQ or the prime
    field when each entry is one of its numbers, exactly; else None."""
    sa = _sa()
    from _sage_ffmat import _characteristic
    p = _characteristic(R)
    F = sa.GF(p) if p else sa.QQ
    rows = []
    for r in a._rows:
        row = []
        for x in r:
            if _finite(getattr(x, "precision_absolute", None)):
                return None
            try:
                c = _constant(x)
                if c is None or R(c) != x:
                    return None
                row.append(F(c))
            except (TypeError, ValueError, ArithmeticError, NotImplementedError):
                return None
        rows.append(row)
    return sa.matrix(F, a.nrows(), a.ncols(), [x for r in rows for x in r])


def _constant(x):
    """The constant term of a series or of a class's representative."""
    if type(x).__name__ == "Series":
        return x[0]
    f = x.lift()
    return f.constant_coefficient() if hasattr(f, "constant_coefficient") else f


def minpoly(a, var):
    """The minimal polynomial over a ring of series or a quotient ring: that
    of the matrix over QQ or GF(p), for one of numbers.

    TESTS::

        sage: matrix(QQ, [[2, 0], [0, 2]]).change_ring(LaurentSeriesRing(QQ, 't')).minpoly()
        x - 2
        sage: f = matrix(GF(5)[['t']], [[1, 2], [3, 4]]).minpoly(); f, f.base_ring()
        (x^2 + 3, Power Series Ring in t over Finite Field of size 5)
        sage: matrix([[QQ[['t']].gen()]]).minpoly()
        Traceback (most recent call last):
        ...
        NotImplementedError: the minimal polynomial of a matrix over Power Series Ring in t over Rational Field is not available in sagebrush yet
    """
    from _sage_poly import PolynomialRing
    R = a._held()
    A = over_constants(a, R) if type(R).__name__ != "RealIntervalField_" else None
    if A is None:
        raise NotImplementedError("the minimal polynomial of a matrix over %r is not available in sagebrush yet" % (R,))
    return PolynomialRing(R, var)([R(c) for c in A.minpoly().list()])


def adjugate(a):
    """The adjugate.  With floating-point entries by the minors, up to 6 x 6:
    another way loses entries by cancellation.

    EXAMPLES::

        sage: matrix(SR, [[10.0^20, 0], [0, 1]]).adjugate()[0, 0]  # sagebrush only
        1
    """
    rows, ctx, P = _square_rows(a)
    if not rows:
        raise TypeError("the adjugate of a 0 x 0 matrix is not defined")
    n = a.nrows()
    if isinstance(ctx, _LooseEntries):
        return _over(_cofactor_adjugate(rows, n, ctx), n, P)
    return _over(_la().adjugate(rows, n, ctx), a.ncols(), P)


def _cofactor_adjugate(rows, n, ctx):
    """The adjugate of a loose matrix, each entry a cofactor computed as a
    determinant of its own: the characteristic polynomial's way subtracts
    terms known to a precision only (O(q^2) from q^4) and claims coefficients
    that aren't known.  No division, so the precision is exact."""
    la = _la()
    H = [[la.determinant([[e for l, e in enumerate(r) if l != i] for k, r in enumerate(rows) if k != j], n - 1, ctx) for j in range(n)] for i in range(n)]
    return [[-e if (i + j) % 2 else e for j, e in enumerate(r)] for i, r in enumerate(H)]


def _series_inexact(a):
    """Whether a loose matrix has an entry known only to a finite precision
    (a truncated series, O(q^n)).  Its inverse and its solutions are found by
    the adjugate and the determinant, which don't divide: the elimination
    would cut a quotient at the ring's default precision and so take an entry
    that is zero only to its precision for an exact zero, or claim a
    coefficient that isn't known (the m1740 ruling)."""
    if getattr(a, "_poly", None) is not None or not _ffmat_loose(a):
        return False
    return any(_uncertain(x) for r in a._rows for x in r)


def _inverse_by_adjugate(a, n):
    """The inverse of a loose matrix with inexact entries, as adjugate/det.
    ZeroDivisionError when the determinant is an exact 0 or no unit (singular
    over the ring); refused when it is zero only to its precision, so that
    invertibility can't be told (as Sage and master refuse these)."""
    rows, ctx, P = _square_rows(a)
    la = _la()
    d = la.determinant(rows, n, ctx)
    z = ctx.is_zero(d)
    if z:
        raise ZeroDivisionError("input matrix must be nonsingular")
    if z is None:
        raise NotImplementedError("the inverse of this matrix is not available in sagebrush yet: its determinant is zero to the precision of its entries, so invertibility can't be determined")
    adj = _cofactor_adjugate(rows, n, ctx)
    try:
        X = [[adj[i][j] / d for j in range(n)] for i in range(n)]
    except (ZeroDivisionError, ValueError, ArithmeticError):
        raise ZeroDivisionError("input matrix must be nonsingular")
    return _over(X if P is not None else _in_fractions(X, a), n, P)


def inverse(a):
    """The inverse; ZeroDivisionError for a singular matrix.

    EXAMPLES::

        sage: ~matrix([[x, 1], [0, 2]])
        [   1/x -1/2/x]
        [     0    1/2]
    """
    n, F = a.nrows(), _fractions(a)
    _shape(n, 2 * n)
    if F is None and _series_inexact(a):
        return _inverse_by_adjugate(a, n)
    rows, ctx = _entry_rows(a._rows, a.ncols()) if F is None else _ring_rows(a._rows, F)
    X = _la().inverse(rows, n, ctx)
    if X is None:
        raise ZeroDivisionError("input matrix must be nonsingular")
    return _over(X if F is not None else _in_fractions(X, a), n, F)


def solve_right(a, B, check=True):
    """X with a X = B, for a matrix or a vector B; the free unknowns are 0.

    EXAMPLES::

        sage: matrix([[x, 1], [1, x]]).solve_right(vector([1, 0]))
        (1/x + 1/((x - 1/x)*x^2), -1/((x - 1/x)*x))
        sage: matrix(SR, [[1, x], [2, 2*x]]).solve_right(vector([1, 3]))
        Traceback (most recent call last):
        ...
        ValueError: matrix equation has no solutions
    """
    from _sage_matrix import _polynomials_ring
    m, n, is_vec = a.nrows(), a.ncols(), not isinstance(B, Matrix)
    k = 1 if is_vec else B.ncols()
    if (len(B) if is_vec else B.nrows()) != m:
        raise ValueError("number of rows of self must equal %s of right-hand side" % ("degree" if is_vec else "number of rows"))
    _shape(m, n + k)
    _shape(n, k)
    rhs = [[x] for x in _bounded_list(B, m)] if is_vec else B._rows
    joined = [list(r) + list(s) for r, s in zip(a._rows, rhs)]
    # (over the field of fractions where the polynomials of a and B meet)
    F = None if a._poly is None and _polynomials_ring(B) is None else _fractions(_loose_matrix(joined, n + k))
    if F is None and m == n and _series_inexact(a):
        # a square matrix of inexact entries: the unique solution is inv(a)*B,
        # by the adjugate and determinant (the elimination would claim terms
        # that aren't known; the m1740 ruling)
        inv = _inverse_by_adjugate(a, n)._rows
        X = _over([[sum(inv[i][l] * rhs[l][j] for l in range(n)) for j in range(k)] for i in range(n)], k, None)
        X = _over(_in_fractions(X._rows, _loose_matrix(joined, n + k)), k, None)
    else:
        rows, ctx = _entry_rows(joined, n + k) if F is None else _ring_rows(joined, F)
        X = _la().solutions([r[:n] for r in rows], m, n, [r[n:] for r in rows], k, ctx, check)
        if X is None:
            raise ValueError("matrix equation has no solutions")
        X = _over(X if F is not None else _in_fractions(X, _loose_matrix(joined, n + k)), k, F)
    if not is_vec:
        return X
    w = Vector(r[0] for r in X._rows)
    w._ring = F if F is not None else None if _ffmat_loose(X) else _sa().SR
    return w


def right_kernel(a, basis="echelon"):
    """The space of the vectors v with a v = 0, over SR.

    EXAMPLES::

        sage: matrix([[x, x^2, 0]]).right_kernel()
        Vector space of degree 3 and dimension 2 over Symbolic Ring
        Basis matrix:
        [   1 -1/x    0]
        [   0    0    1]
    """
    from _sage_matrix import _kernel_format
    from _sage_free_module import FreeModule_
    m, n = a.nrows(), a.ncols()
    basis = _kernel_format(basis, _sa().SR)
    _fractions(a, "the kernel")
    if n == 0:
        return _space_of(a, 0, [], FreeModule_)
    if m == 0:
        _shape(n, n)
    rows, ctx = _entry_rows(a._rows, a.ncols())
    B = [[_norm(x) for x in r] for r in _la().kernel_basis(rows, m, n, ctx, basis, _shape)]
    if _in_a_field(a):
        return _space_over(a, B, n)
    return _space_of(a, n, B, FreeModule_ if basis == "echelon" else _user_space())


def _space_of(a, n, rows, C):
    """The space, of the class C, of vectors of degree n with the basis rows,
    computed from the matrix a: over fractions of polynomials with a's ring,
    over polynomials knowing it (FreeModule_._over_ring)."""
    R = a._poly if a._poly is not None else a._held()
    if a._poly is not None and R.is_field():
        rows = [[R(x) for x in r] for r in rows]
    V = C(_sa().SR, n, rows)
    V._ring = R
    return V


def row_space(a):
    """The span of the rows of a matrix of fractions of polynomials.

    TESTS::

        sage: F = QQ['x'].fraction_field(); x = F.gen(); M = matrix([[1/x, 2], [1, 2*x]]); M.row_space()
        Vector space of degree 2 and dimension 1 over Fraction Field of Univariate Polynomial Ring in x over Rational Field
        Basis matrix:
        [  1 2*x]
        sage: vector([x, 2*x^2]) in M.row_space(), vector([1, 2]) in M.row_space(), vector([1, x]) in M.column_space()
        (True, False, True)
        sage: matrix([[polygen(QQ), 1]]).row_space()  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: the row space of a matrix over Univariate Polynomial Ring in x over Rational Field is not available in sagebrush yet
    """
    if a._poly is None or not a._poly.is_field():
        raise NotImplementedError("the row space of a matrix over %s is not available in sagebrush yet" % (a.base_ring(),))
    from _sage_free_module import FreeModule_
    return _space_of(a, a.ncols(), [r for r in field_echelon_form(a)._rows if any(x != 0 for x in r)], FreeModule_)


def _in_a_field(a):
    """Whether a's ring is a field that isn't SR but whose elements a holds."""
    R = a._held()
    return R is not None and bool(R.is_field())


def _space_over(a, rows, n):
    """The space of vectors of degree n with the basis rows, computed from
    the matrix a, over a's ring (_in_a_field).

    TESTS::

        sage: Q = QQ['z'].quotient(polygen(QQ)^2 + 1, 'w'); A = matrix(QQ, [[1, 2]])
        sage: K = A.change_ring(Q).right_kernel(); K.base_ring() is Q, K.basis()[0][0].parent() is Q, A.change_ring(RIF).row_space().base_ring()
        (True, True, Real Interval Field with 53 bits of precision)
        sage: matrix([[QQ[['t']].gen(), 1]]).row_space()
        Traceback (most recent call last):
        ...
        NotImplementedError: the row space of a matrix over Power Series Ring in t over Rational Field is not available in sagebrush yet
        sage: M = matrix(Q, [[2, 1/2]]).change_ring(QQ['x', 'y']); M, M.base_ring()
        ([  2 1/2], Multivariate Polynomial Ring in x, y over Rational Field)
    """
    import _sage_entries
    from _sage_padic import EntrySpace
    R = a._held()
    return EntrySpace(R, n, [[_sage_entries.assigned(R, x) for x in r] for r in rows])


_UserSpace = None


def _user_space():
    """The class of a space over SR with another basis than the echelon one,
    which it finds when it is compared."""
    global _UserSpace
    if _UserSpace is None:
        from _sage_free_module import FreeModule_

        class _UserSpace(FreeModule_):
            _echelon = None

            def __repr__(self):
                return super().__repr__().replace("Basis matrix:", "User basis matrix:", 1)

            def _echelon_basis(self):
                if self._echelon is None:
                    rows, ctx = _entry_rows(self._basis, self._degree)
                    self._echelon = [[_norm(x) for x in r] for r in _la().Elimination(rows, self._degree, ctx).run().M]
                return self._echelon

            def __reduce__(self):
                return _new_user_space, (self._degree, self._basis, self._ring)
        _UserSpace.__name__ = _UserSpace.__qualname__ = "FreeModule_"
    return _UserSpace


def _new_user_space(degree, basis, ring=None):
    V = _user_space()(_sa().SR, degree, basis)
    V._ring = ring
    return V


def left_kernel(a, basis="echelon"):
    """The space of the vectors v with v a = 0, over SR."""
    if a.nrows() == 0:
        from _sage_free_module import FreeModule_
        return _space_of(a, 0, [], FreeModule_)
    if a.ncols() == 0:
        _shape(a.nrows(), a.nrows())
    return right_kernel(a.transpose(), basis)


def field_echelon_form(a):
    """The reduced echelon form of a matrix of polynomials over the field of
    their fractions."""
    from _sage_matrix import _in_ring
    F = _fractions(a)
    E = _in_ring(F, _sr_matrix(_field_echelon(a._rows, a.ncols(), F)[0], a.ncols()))
    E.set_immutable()   # (as Sage's: a change needs a copy)
    return E


def _eigen(a):
    """[(eigenvalue, multiplicity)] of a square matrix over SR.

    Exact rational entries: the QQ matrix's factors of the characteristic
    polynomial, in Sage's order, a factor of degree 2 or more by its roots
    in solve's order (radicals, as Sage gives them over SR, where QQ gives
    QQbar numbers).  Otherwise the roots of det(a - t I) (n <= 3), with
    their multiplicities, in solve's order.  (Sage's own order is its
    symbolic backend's solve order; where the two differ, the values and
    multiplicities still agree: sage-tests/test_matrix_sr_eigen.deviations.md.)"""
    import _sage_matrix
    n = a.nrows()
    if n != a.ncols():
        raise ValueError("matrix must be square")
    _fractions(a, "the eigenvalues")
    SR = _sa().SR
    # the characteristic polynomial's variable: a name no entry uses (a
    # fixed sbEigenT aliased an entry's own sbEigenT: diag(2*t, 2) gave
    # [0, 2], the review's EIGEN-1)
    used = {str(v) for r in a._rows for x in r for v in _sr(x).variables()}
    name, i = "sbEigenT", 0
    while name in used:
        i += 1
        name = "sbEigenT%d" % i
    t = SR.var(name)
    rows = [[_sage_matrix._sr_rational(x) for x in r] for r in a._rows]
    out = []
    if all(isinstance(x, int) or type(x).__name__ == "Rational" for r in rows for x in r):
        q = Matrix(_sa().QQ, rows, n)
        for g, e in q._eigen_factors():
            if len(g) == 2:
                out.append((_sr(g[0]) * -1 / g[1], e))
            else:
                p = sum(_sr(c) * t ** i for i, c in enumerate(g))
                roots = _explicit_roots(p, t, len(g) - 1)
                if roots is None:
                    raise ArithmeticError("could not determine eigenvalues exactly using symbolic matrices; try using a different type of matrix via self.change_ring(), if possible")
                out.extend((r, m * e) for r, m in roots)
        return out
    _sr_guard(n, n)
    cp = det(_sr_matrix([[_sr(x) - (t if i == j else 0) for j, x in enumerate(r)] for i, r in enumerate(a._rows)], n)).expand()
    out = _explicit_roots(cp, t, n)
    if out is None:
        raise NotImplementedError("the eigenvalues of this symbolic matrix are not available in sagebrush yet")
    return out


def _explicit_roots(p, t, degree):
    """[(root, multiplicity)] of the polynomial p in t, when solve's roots
    account for its whole degree; None otherwise.  (An implicit solution,
    0 == t^5 - t - 1, counts once against a degree of at least 2: taken as a
    root, it gave the eigenvalue t^5 - t - 1, the review's YS3/YS4.)"""
    sols, mults = _sa().solve(p == 0, t, multiplicities=True)
    if sum(int(m) for m in mults) != degree:
        return None
    return [(s.rhs(), int(m)) for s, m in zip(sols, mults)]


def eigenvalues(a):
    """The eigenvalues with multiplicity (_eigen).

    EXAMPLES::

        sage: var('a b')
        (a, b)
        sage: matrix(SR, [[a, b], [b, a]]).eigenvalues()
        [a - b, a + b]
        sage: matrix(SR, [[1, 2], [3, 4]]).eigenvalues()
        [-1/2*sqrt(33) + 5/2, 1/2*sqrt(33) + 5/2]
        sage: matrix(SR, [[SR(2), SR(1)], [SR(1), SR(2)]]).eigenvalues()
        [3, 1]

    A symbolic characteristic polynomial whose roots solve doesn't give
    explicitly is refused, not answered with implicit roots (Sage gives this
    cubic's roots by Cardano's formula)::

        sage: matrix(SR, [[a, 1, 0], [0, 0, 1], [1, 1, 0]]).eigenvalues()  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: the eigenvalues of this symbolic matrix are not available in sagebrush yet
    """
    return [v for v, m in _eigen(a) for _ in range(m)]


def eigenvectors(a, side):
    """[(eigenvalue, [eigenvectors], multiplicity)]: each eigenspace's echelon
    basis (right_kernel of a - lambda I, or of its transpose for the left).

    EXAMPLES::

        sage: var('a b')
        (a, b)
        sage: matrix(SR, [[a, b], [b, a]]).eigenvectors_right()
        [(a - b, [(1, -1)], 1), (a + b, [(1, 1)], 1)]
        sage: matrix(SR, [[1, 2], [3, 4]]).eigenvectors_right()
        [(-1/2*sqrt(33) + 5/2, [(1, -1/4*sqrt(33) + 3/4)], 1), (1/2*sqrt(33) + 5/2, [(1, 1/4*sqrt(33) + 3/4)], 1)]

    A matrix past the symbolic workspace bound is refused first, before any
    eigenvalue work (that of the companion matrix of x^17 - x - 1 would
    end in an ArithmeticError, as an irreducible factor has no exact
    roots)::

        sage: C = matrix(SR, 17, 17, lambda i, j: 1 if i == j + 1 or (j == 16 and i < 2) else 0)
        sage: try:  # sagebrush only
        ....:     C.eigenvectors_right()
        ....: except Exception as e:
        ....:     print(type(e).__name__)
        SagebrushMemoryError
    """
    n = a.nrows()
    # (each shifted matrix is a symbolic n x n workspace: admitted before
    # any is built, as right_kernel admits its own)
    _sr_guard(n, n)
    rows = a._rows if side == "right" else a._raw_columns()
    out = []
    for lam, m in _eigen(a):
        shifted = _sr_matrix([[_norm(_sr(x) - lam) if i == j else x for j, x in enumerate(r)] for i, r in enumerate(rows)], n)
        basis = []
        for r in right_kernel(shifted)._basis:
            # (a quotient of radicals the elimination left, 2*(1/4*sqrt(33) -
            # 3/4)/(1/2*sqrt(33) - 3/2), as the 1 it is: Sage's entries)
            v = Vector(_sr(x).simplify_rational() if _sr(x)._op()[0] in ("mul", "pow") else _sr(x) for x in r)
            v._ring = _sa().SR
            basis.append(v)
        out.append((lam, basis, m))
    return out


def entrywise(a, f):
    """The matrix of f(e) for each entry e (over SR; of a matrix of
    polynomials over the ring where the results meet)."""
    if a._poly is not None:
        return _sa().matrix([[f(e) for e in r] for r in a._rows]) if a.nrows() and a.ncols() else a
    return _sr_matrix([[_norm(f(e if _is_symbolic_function(e) else _sr(e))) for e in r] for r in a._rows], a.ncols())


def variables(a):
    vs = set()
    for r in a._rows:
        for e in r:
            vs.update(_sr(e).variables())
    return tuple(sorted(vs, key=str))


def _sequence(a):
    """Whether jacobian reads a as a sequence (of functions, or of
    variables) rather than as one: a list, tuple, vector or iterator, not a
    polynomial or a string, which can also be iterated."""
    return isinstance(a, (list, tuple, range)) or hasattr(a, "__next__")


def _common_args(calls):
    """The arguments of the callable ring that holds all the callables:
    those of one whose arguments include every other's (the first such),
    else None (Sage's matrix of them is then over SR)."""
    for c in calls:
        have = set(c._args)
        if all(set(d._args) <= have for d in calls):
            return c._args
    return None


def _function_ring(args):
    if args is None:
        return "Symbolic Ring"
    return "Callable function ring with argument%s" % (" %s" % args[0] if len(args) == 1 else "s (%s)" % ", ".join(map(str, args)))


def _jacobian_list(a):
    """The functions or the variables that jacobian is given, as a list."""
    return _bounded_list(a) if _sequence(a) else [a]


def _function_of(g):
    """g, unless it is a list or a vector itself."""
    if isinstance(g, Vector) or getattr(g, "_vec", False):
        raise TypeError("base_ring (=Vector space of dimension %d over %s) must be a ring or a semiring" % (len(getattr(g, "_expr", g)), _function_ring(getattr(g, "_args", None))))
    if isinstance(g, (list, tuple)):
        raise TypeError("unable to convert %r to a symbolic expression" % (g,))
    return g


def jacobian(f, v):
    """The matrix of the derivatives of the functions f (the rows) by the
    variables v (the columns), from the definition.

    EXAMPLES::

        sage: var('y')
        y
        sage: jacobian([x*y, sin(x)], (x, y)), jacobian(x^2, x)
        (
        [     y      x]
        [cos(x)      0], [2*x]
        )
        sage: f(x, y) = x^2*y; jacobian(f, [x, y])
        [(x, y) |--> 2*x*y   (x, y) |--> x^2]
        sage: jacobian([x, y], []).dimensions()
        (2, 0)
    """
    from _sage_lang import SymbolicFunction
    vector_args = None
    if isinstance(f, SymbolicFunction) and f._vec:
        vector_args = f._args
        fs = [SymbolicFunction(e, f._args) for e in f._expr]
    elif isinstance(f, Matrix):
        if 1 not in (f.nrows(), f.ncols()):
            raise TypeError("jacobian of a matrix with %d rows and %d columns: it must have one row or one column" % (f.nrows(), f.ncols()))
        fs = [x for r in f._rows for x in r]
    else:
        fs = _jacobian_list(f)
    vs = _jacobian_list(v)
    _shape(len(fs), len(vs))
    if not fs or not vs:
        return Matrix(_sa().ZZ, [[] for _ in fs], 0)
    fs = [_function_of(g) for g in fs]
    calls = [g for g in fs if isinstance(g, SymbolicFunction)]
    args = vector_args or (_common_args(calls) if calls else None)
    if any(isinstance(x, str) for x in vs):
        if not calls and all(type(g).__name__ in _POLYNOMIALS for g in fs):
            raise ValueError("cannot differentiate with respect to %s" % next(x for x in vs if isinstance(x, str)))
        raise TypeError("no canonical coercion from <class 'str'> to %s" % _function_ring(args))
    rows = [[_derivative(g, x) for x in vs] for g in fs]
    if not calls:
        return _sa().matrix(rows) if all(type(g).__name__ in _POLYNOMIALS for g in fs) else _sr_matrix([[_norm(_sr(e)) for e in r] for r in rows], len(vs))
    if args is None:
        return _sr_matrix([[_norm(_sr(e)) for e in r] for r in rows], len(vs))
    M = _sr_matrix(rows, len(vs))
    # (a polynomial's derivatives stay in its ring beside callable ones, as in Sage)
    M._rows = [r if type(g).__name__ in _POLYNOMIALS else [SymbolicFunction(e, args) for e in r] for g, r in zip(fs, rows)]
    return M


def _derivative(g, x):
    """dg/dx: an element of a ring of polynomials by its own derivative,
    anything else in SR."""
    if type(g).__name__ in _POLYNOMIALS:
        return g.derivative(x)
    g = getattr(g, "_expr", g) if type(g).__name__ == "SymbolicFunction" else g
    return _sr(g).diff(_sr(x) if type(x).__name__ in _POLYNOMIALS else x)


# ---- the denominator of a matrix


def _sr_rational_form(x, names=None, replace=None, restore=None):
    """Return a rational function and substitutions to restore its powers.

    Entries reduced together share names (the variables of all of them),
    replace and restore, so that a power is the same symbol in each."""
    # Polynomial factoring cannot clear coefficients in e.g. sqrt(x)/2 + 1.
    # Replace nonintegral powers by independent symbols, keeping reciprocals
    # on the denominator side. In particular sqrt(x) and x are independent
    # during reduction, even though they combine when the symbols go back.
    names = set(x._names()) if names is None else names
    replace = {} if replace is None else replace
    restore = {} if restore is None else restore
    i = 0
    pending = [x]
    while pending:
        t = pending.pop()
        op = t._op()[0]
        if op in ("add", "mul"):
            pending.extend(t.operands())
            continue
        inverse = False
        if op.startswith("fun:"):
            atom = t
        elif op == "pow":
            b, p = t.operands()
            q = _sr_rational(p)
            if isinstance(q, int):
                pending.append(b)
                continue
            # (1/x)^r is x^(-r), including when r is fractional.
            if isinstance(q, _F) and b._op()[0] == "pow":
                base, exponent = b.operands()
                if _sr_rational(exponent) == -1:
                    b, p, q = base, -p, -q
            inverse = isinstance(q, _F) and q < 0 or p._op()[0] == "float" and float(p) < 0
            if p._op()[0] == "mul" and b._s != _sa().e._s:
                c = _sr_rational(p.operands()[0])
                if isinstance(c, (int, _F)) and c < 0:
                    raise NotImplementedError("matrix denominator with a negative symbolic exponent")
            atom = b ** (-p if inverse else p)
        else:
            continue
        if atom not in replace:
            while "_den%d" % i in names:
                i += 1
            symbol = _sa().SR.var("_den%d" % i)
            names.add("_den%d" % i)
            replace[atom] = symbol
            restore[symbol] = atom
        replace[t] = 1 / replace[atom] if inverse else replace[atom]
    from _sage_expr import _outer_first
    return _outer_first(x, replace), restore


class _SRFractions:
    """Rational forms as reduced fractions over one polynomial ring, over QQ
    or, where I occurs, over QQ(I).

    A value is (c, {p: n}): c * product of p^n, with c a constant, the p
    distinct irreducible polynomials (normalized, with integer coefficients)
    and the n nonzero integers. A common factor of a numerator and a
    denominator is one key, so nothing is left to cancel, and a least common
    multiple has the larger exponents."""

    def __init__(self, forms):
        atoms, pending, gaussian = {}, list(forms), False
        while pending:
            t = pending.pop()
            op = t._op()[0]
            if op in ("add", "mul"):
                pending.extend(t.operands())
            elif op == "pow" and isinstance(_sr_rational(t.operands()[1]), int):
                pending.append(t.operands()[0])
            elif op == "complex":
                gaussian = True
            elif not isinstance(_sr_rational(t), (int, _F)):
                atoms[t._s] = t
        self.atoms = [atoms[k] for k in sorted(atoms)]
        self.field = _sa().QuadraticField(-1, "I") if gaussian else _sa().QQ
        # (over QQ a constant is a Fraction: an int divided by an int is a float)
        self.number = self.field if gaussian else _F
        self.gaussian = gaussian
        # (over QQ(I) a multivariate ring in one variable can't factor yet)
        self.ring = _sa().PolynomialRing(self.field, max(len(atoms), 2), "g")
        self.gens = dict(zip([t._s for t in self.atoms], self.ring.gens()))
        self.sums = {}

    def covers(self, t):
        """Whether the rational form t can be read with these generators."""
        pending = [t]
        while pending:
            t = pending.pop()
            op = t._op()[0]
            if op in ("add", "mul"):
                pending.extend(t.operands())
            elif op == "pow" and isinstance(_sr_rational(t.operands()[1]), int):
                pending.append(t.operands()[0])
            elif op == "complex":
                if not self.gaussian:
                    return False
            elif t._s not in self.gens and not isinstance(_sr_rational(t), (int, _F)):
                return False
        return True

    def _parts(self, c):
        """The rational coefficients of a constant c (of 1, and of I)."""
        return [_F(q) for q in c.list()] if self.gaussian else [_F(c)]

    def _normalized(self, p):
        """(q, u) with p = u*q: q has integer coefficients without a common
        factor, and a positive integer as its leading one."""
        u = self.number(p.lc())
        p = p / u
        d = _math.lcm(*[q.denominator for c in p.dict().values() for q in self._parts(c)])
        return p * d, u / d

    def value(self, t, reduced=True):
        """The fraction of the rational form t. If not reduced, only its
        denominator is right: a sum's numerator isn't factored."""
        c = _sr_rational(t)
        if isinstance(c, (int, _F)):
            return self.number(_F(c)), {}
        if t._s in self.gens:
            return self.number(1), {self.gens[t._s]: 1}
        op = t._op()[0]
        if op == "complex":
            re, im = (_sa().QQ(_sr_rational(u)) for u in (t.real_part(), t.imag_part()))
            return self.field(re) + self.field(im) * self.field.gen(), {}
        if op == "pow":
            c, powers = self.value(t.operands()[0])
            n = _sr_rational(t.operands()[1])
            if c == 0 and n < 0:
                raise ZeroDivisionError("division by zero")
            return c ** n, {p: k * n for p, k in powers.items()}
        if op == "add":
            key = t._s, reduced
            if key not in self.sums:
                self.sums[key] = self._sum([self.value(u) for u in t.operands()], reduced)
            return self.sums[key]
        values = [self.value(u) for u in t.operands()]
        c, powers = self.number(1), {}
        for d, other in values:
            c *= d
            for p, n in other.items():
                powers[p] = powers.get(p, 0) + n
        return c, {p: n for p, n in powers.items() if n and c != 0}

    def _sum(self, values, reduced):
        # Take out the least power of each factor. A power that only one term
        # has can't cancel, so a denominator needs the sum only on a tie.
        values = [v for v in values if v[0] != 0]
        least = {p: min(v[1].get(p, 0) for v in values) for p in {p for v in values for p in v[1]}}
        if not reduced:
            tied = [p for p, n in least.items() if n < 0 and sum(v[1].get(p, 0) == n for v in values) > 1]
            if not tied and all(q.denominator == 1 for v in values for q in self._parts(v[0])):
                return self.number(1), {p: n for p, n in least.items() if n < 0}
        total = self.ring(0)
        for c, other in values:
            term = self.ring(c)
            for p, n in least.items():
                term *= p ** (other.get(p, 0) - n)
            total += term
        if total == 0:
            return self.number(0), {}
        powers = dict(least)
        if reduced:
            total, content = self._normalized(total)
            degree = max(sum(e) for e in total.dict())
            # (a polynomial of degree 1 is irreducible)
            for p, n in [(total, 1)][:degree] if degree < 2 else total.factor():
                p, u = self._normalized(p)
                powers[p] = powers.get(p, 0) + n
            # (the product of the normalized factors is normalized)
        else:
            for p in tied:
                while powers[p] < 0:
                    q, r = total.quo_rem(p)
                    if r != 0:
                        break
                    total = q
                    powers[p] += 1
            # (an integer times total has integer coefficients)
            parts = [q for c in total.dict().values() for q in self._parts(c)]
            content = self.number(1) / _math.lcm(*[q.denominator for q in parts])
        return content, {p: n for p, n in powers.items() if n}

    def denominator(self, form):
        """The denominator of a form: an integer and {p: n} with n > 0."""
        c, powers = self.value(form, reduced=False)
        content = _math.lcm(*[q.denominator for q in self._parts(c)])
        return content, {p: -n for p, n in powers.items() if n < 0}

    def expression(self, denominator, restore):
        """A denominator as an integer times a product of powers in SR."""
        content, powers = denominator
        d = _sa().SR(content)
        for p, n in powers.items():
            q = _sa().SR(0)
            for exponents, c in p.dict().items():
                parts = self._parts(c)
                term = _sa().SR(parts[0])
                if len(parts) > 1:
                    term += _sa().SR(parts[1]) * _sa().SR(_sa().I)
                for t, k in zip(self.atoms, exponents):
                    term *= t ** k
                q += term
            if n == 1 and content != 1 and len(powers) == 1:
                q = (q * content).expand()
                d = _sa().SR(1)
            d *= q.subs(restore) ** n
        return d


def _sr_ratio(a, b, known=None):
    """The rational coefficients of a/b (of 1, and of I) if it is a constant
    in QQ or QQ(I), else None.

    known: (fractions, replace), to use the factors already found there."""
    t = fractions = None
    if known is not None:
        t = (a / b).subs(known[1])
        if known[0].covers(t):
            fractions = known[0]
    if fractions is None:
        t = _sr_rational_form(a / b)[0]
        fractions = _SRFractions([t])
    c, powers = fractions.value(t)
    return None if powers else fractions._parts(c)


def _sr_associated(a, b, integral=False, known=None, strict=False):
    """Whether a/b is a constant in QQ or QQ(I). If integral, one that is
    rational, or rational times I, is also an integer (times I); if strict,
    every constant is one with integer parts."""
    if a._s == b._s:
        return True
    parts = _sr_ratio(a, b, known)
    if parts is None or not integral:
        return parts is not None
    if len(parts) == 2 and all(parts) and not strict:
        return True
    return all(q.denominator == 1 for q in parts)


def _sr_constants(x):
    """(whether I occurs in x, whether a root of a number does)"""
    gaussian = root = False
    pending = [x]
    while pending:
        t = pending.pop()
        op = t._op()[0]
        if op == "complex":
            gaussian = True
        elif op in ("add", "mul", "pow"):
            pending.extend(t.operands())
            if op == "pow" and not t.variables():
                root = True
    return gaussian, root


def _sr_coefficients(x):
    """The numbers (re, im) in front of the terms of the expanded x."""
    x = x.expand()
    out = []
    for t in x.operands() if x._op()[0] == "add" else [x]:
        c = _F(1), _F(0)
        for u in t.operands() if t._op()[0] == "mul" else [t]:
            q = _sr_rational(u)
            if isinstance(q, (int, _F)):
                c = c[0] * q, c[1] * q
            elif u._op()[0] == "complex":
                a, b = _F(_sr_rational(u.real_part())), _F(_sr_rational(u.imag_part()))
                c = c[0] * a - c[1] * b, c[0] * b + c[1] * a
        out.append(c)
    return out


def _sr_written_denominator(x, den, roots=False):
    """The denominator den of x in the form that Sage prints when the terms
    of x have polynomial denominators. The caller compares the values.

    roots: whether a root occurs in any of several entries. The factors with
    I that are kept as written could then not be compared between entries."""
    fraction, restore = _sr_rational_form(x)
    gaussian, root = _sr_constants(x)
    gaussian = gaussian and not roots
    factored = fraction.factor().denominator(normalize=False)
    if _sr_associated(factored.subs(restore), den, integral=True, strict=roots):
        den = factored
    elif (gaussian or root) and den._op()[0] == "add":
        # A sum inside a power or product, such as 1/(sqrt(2)/x - 1).
        simplified = fraction.simplify_rational()
        factored = simplified.factor().denominator(normalize=False)
        if factored._op()[0] == "add" and str(factored).startswith("-"):
            factored = (-factored).expand()  # x - 1, not -x + 1
        ratio = _sr_ratio(factored.subs(restore), den)
        if ratio in ([1], [-1], [1, 0], [-1, 0]):
            den = factored
        elif gaussian and ratio is not None:
            # I cancels if it is in every term of the numerator and of the
            # denominator, and so does a common integer, but not against a
            # numerator of one term if the denominator has an I.
            above, below = _sr_coefficients(simplified.numerator(normalize=False)), _sr_coefficients(factored)
            if any(re for re, im in above + below):
                parts = [q for c in above + below for q in c]
                n = _math.gcd(*[q.numerator for q in parts]) if all(q.denominator == 1 for q in parts) else 1
                if n > 1 and (len(above) > 1 or not any(im for re, im in below)):
                    factored = (factored / n).expand()
                den = factored
    # Keep a common denominator in its original form, e.g. x^2 - 1.
    if fraction._op()[0] == "add":
        raw = _sa().SR(1)
        for term in fraction.operands():
            raw = _sr_lcm(raw, term.denominator(normalize=False), entry=True)
        scale = _sr_rational((raw / den).factor())
        if isinstance(scale, (int, _F)):
            if scale == 1 or scale == -1 and gaussian:
                den = raw
            else:
                if raw._op()[0] == "add":
                    den = raw / scale
                if isinstance(scale, int):
                    # An integer in a product does not cancel against a sum.
                    numerator = (fraction * raw).factor().expand()
                    if numerator._op()[0] == "add" and raw._op()[0] != "add":
                        den = raw
        elif gaussian and _sr_associated(raw.subs(restore), den.subs(restore), integral=True):
            den = raw  # (they differ by a factor with I)
    else:
        raw = fraction.denominator(normalize=False)
        if raw._s != den._s and raw._op()[0] == "add":
            # A numeric cancellation can change the content of a sum.
            scale = _sr_rational((raw / den).factor())
            if isinstance(scale, int):
                den = raw / scale
        elif raw._op()[0] == den._op()[0] == "mul" and raw.factor()._s == den._s:
            # Preserve products of sums unless factoring extracted content.
            if not isinstance(_sr_rational(den.operands()[0]), int):
                den = raw
    return den.subs(restore)


def _sr_den_factors(d, known=None):
    """Integer content and powers of the irreducible factors of d.

    known: a dict to keep the factors of each part of a product, which is
    factored part by part: together they were expanded, 2^n terms for n."""
    form, restore = _sr_rational_form(d)
    parts = [form]
    if form._op()[0] == "mul" and not any(_sr_constants(form)):
        parts = form.operands()
    known = {} if known is None else known
    content, powers = 1, {}
    for part in parts:
        key = part.subs(restore)._s
        if key not in known:
            known[key] = _sr_factors(part, restore)
        n, factors = known[key]
        content *= n
        for t, k in factors.items():
            powers[t] = powers.get(t, 0) + k
    if content.denominator == 1:
        content = int(content)
    else:
        content, powers = 1, {_sa().SR(_sa().QQ(content)): 1, **powers}
    return content, powers, {restore.get(v, v) for v in form.variables()}


def _sr_factors(form, restore):
    f = form.factor()
    content, powers = _F(1), {}
    for t in f.operands() if f._op()[0] == "mul" else [f]:
        t = t.subs(restore)
        n = _sr_rational(t)
        if isinstance(n, (int, _F)):
            content = _F(n)
            continue
        if t._op()[0] == "pow":
            base, p = t.operands()
            exponent = _sr_rational(p)
            if isinstance(exponent, (int, _F)):
                powers[base] = exponent
                continue
        powers[t] = 1
    return content, powers


def _sr_sum_content(d, factors, shared, common, entry, initial=None):
    """Content visible when taking a product's factors out of a sum."""
    # In Sage 10.10 probes the first shared variable in descending order
    # determines the coefficient comparison. Dividing a univariate sum
    # leaves a sum, whose scalar is invisible to the integer gcd.
    symbols = [v for v in d.variables() if v in shared]
    if not symbols:
        return common if shared else 1
    v = symbols[-1]
    if not any(t._op()[0] == "add" and set(t.variables()) - {v} for t in factors):
        # Preserve the product content of a previously accumulated
        # independent factor when the remaining sum is univariate.
        return common if initial is not None and len(symbols) > 1 else 1

    # An unexhausted power leaves a product with an exposed integer.
    # Exhausting a higher power leaves a sum. A linear factor instead
    # extracts the coefficient of the lowest power of the other variables.
    if factors[v] > shared[v]:
        return common
    if factors[v] != 1:
        return 1
    if entry:
        return common
    if initial is not None and any(t._op()[0] == "symbol" and t not in shared for t in factors):
        # An independent monomial in the leading entry carries its
        # product content through rescaling. A later expanded sum has
        # already absorbed that scalar.
        return common if isinstance(_sr_rational((d / initial).factor()), (int, _F)) else 1
    coeff = d.coefficient(v)
    for u in coeff.variables():
        terms = coeff.operands() if coeff._op()[0] == "add" else [coeff]
        coeff = coeff.coefficient(u, min(t.degree(u) for t in terms))
    c = _sr_rational(coeff)
    return abs(c) if isinstance(c, int) and c else common


def _sr_lcm(d, den, entry=False, initial=None, known=None):
    """Combine denominators, using polynomial cofactors within a sum."""
    one = _sa().SR(1)
    if d._s == one._s:
        return den
    if den._s == one._s or d._s == den._s:
        return d
    a, left, vars_d = _sr_den_factors(d, known)
    b, right, vars_den = _sr_den_factors(den, known)
    # An integer does not divide a sum in the symbolic gcd, even when
    # it divides every coefficient. Two sums in the same variables can
    # share content, and proportional sums keep the latter representative.
    add_d = d._op()[0] == "add"
    add_den = den._op()[0] == "add"
    gcd = one
    shared = {}
    for base in left.keys() & right.keys():
        m, n = left[base], right[base]
        # A bare base divides any power of itself, including a root.
        power = 1 if m == 1 or n == 1 else min(m, n)
        shared[base] = power
        gcd *= base ** power
    # Sage 10.10 is nondeterministic and sometimes inconsistent here.
    # Up to rational content the exact LCM D0 is d*den/gcd. Correctness
    # requires D*M polynomial and D/D0 a nonzero rational. Select the
    # modal shape from the input factors where the samples agree up to
    # constants, otherwise keep the canonical factored LCM.
    common = _math.gcd(a, b)
    if any(t._op()[0] != "symbol" for t in vars_d | vars_den):
        # The polynomial coefficient comparison does not apply to
        # restored roots or function calls. Keep their formal factors.
        if (add_d or add_den) and not shared and not (add_d and add_den and vars_d == vars_den):
            common = 1
    elif add_d and add_den:
        # Addition pairs terms symmetrically. In a matrix fold the
        # accumulated sum must already contain the new sum's variables.
        overlap = vars_d == vars_den if entry else vars_d >= vars_den
        if not shared and not overlap:
            common = 1
    elif add_d:
        # Raising a shared variable's power after a multivariate sum
        # can lose that power in the observed ordered fold. Take the
        # maximum multiplicity directly, retaining every other factor.
        if not entry and len(vars_d) > 1 and len(right) == 1 and shared:
            base, power = next(iter(right.items()))
            if base in vars_d and power > shared[base]:
                left[base] = power
                D0 = _sa().SR(_math.lcm(a, b))
                for t, n in left.items():
                    D0 *= t ** n
                return D0
        common = _sr_sum_content(d, left, shared, common, entry, initial)
    elif add_den:
        common = _sr_sum_content(den, right, shared, common, entry)
    elif shared and (not entry or (left != shared and right != shared)):
        # A lone sum left in a product absorbs its scalar. Addition
        # compares both cofactors of incomparable products symmetrically.
        # A matrix fold compares the longer product first (left on ties).
        other = right if len(left) >= len(right) else left
        for factors in (left, right) if entry else (other,):
            rest = [t for t, n in factors.items() if shared.get(t) != n]
            if len(rest) == 1 and rest[0]._op()[0] == "add" and factors[rest[0]] == 1:
                common = 1

    scalar = _sa().SR(a * b) / common
    if not entry:
        # When a sum divides the other expression, keep the original multiple.
        if add_d and left == shared and (add_den or right != shared):
            return den
        if add_den and right == shared:
            return d if add_d else _math.lcm(a, b) * (d / a)

    u, v = d / a, den / b
    if entry and shared and (add_d or add_den):
        # Sage 10.10 is nondeterministic here. Choose the most frequent
        # observed form, breaking ties by smallest integer content. For
        # a multivariate sum paired with a power of one shared variable
        # this keeps the expanded sum and uses the full integer gcd.
        if add_d != add_den:
            if add_den:
                u, v, vars_d, vars_den = v, u, vars_den, vars_d
            if len(vars_d) > 1 and len(vars_den) == 1 and next(iter(vars_den)) in shared:
                return _math.lcm(a, b) * (u * (v / gcd).factor())
        else:
            # Keep a divisible sum intact. For incomparable sums divide
            # the one with fewer variables first. Break remaining ties
            # by primitive form, in reverse order for univariate sums.
            if left == shared or right == shared:
                return scalar * (v if left == shared else u)
            if len(vars_d) != len(vars_den):
                divide_right = len(vars_den) < len(vars_d)
            elif len(vars_d) == 1:
                divide_right = v._s < u._s
            else:
                divide_right = v._s > u._s
            if divide_right:
                u, v, vars_d = v, u, vars_den
        cofactor = (u / gcd).factor()
        if len(vars_d) == 1:
            cofactor = cofactor.expand()
        return scalar * (cofactor * v)
    return scalar * (u * v / gcd)


def common_denominator(entries):
    """The least common denominator of symbolic entries.

    Its value is computed first: the reduced denominators over a polynomial
    ring and their least common multiple. A form read off the entries as they
    are written is printed when it has that value, up to a rational factor;
    otherwise the factored one is."""
    names = {n for x in entries for n in x._names()}
    replace, restore = {}, {}
    forms = [_sr_rational_form(x, names, replace, restore)[0] for x in entries]
    fractions = _SRFractions(forms)
    # sqrt(x) and x are independent generators, so the maximum of exponents
    # is not the least multiple of roots: they keep Sage's rule in _sr_lcm.
    roots = any(t._op()[0] == "pow" for t in restore.values())
    one = d = _sa().SR(1)
    initial = None
    content, powers = 1, {}
    known, parts = {}, {}
    several = roots and len({x._s for x in entries}) > 1
    values = fractions, dict(replace)
    for x, form in zip(entries, forms):
        if x._s not in known:
            n, factors = value = fractions.denominator(form)
            den = fractions.expression(value, restore)
            written = _sr_written_denominator(x, den, several) if factors else den
            if _sr_associated(written, den, integral=True, known=values, strict=several):
                den = written
            known[x._s] = n, factors, den
        n, factors, den = known[x._s]
        content = _math.lcm(content, n)
        for p, k in factors.items():
            powers[p] = max(k, powers.get(p, 0))
        written = _sr_lcm(d, den, initial=initial, known=parts)
        least = fractions.expression((content, powers), restore)
        d = written if roots or _sr_associated(written, least, known=values) else least
        if initial is None and d._s != one._s:
            initial = d
    if fractions.gaussian and not roots and d._op()[0] == "mul" and str(d).startswith("-"):
        d = -d
    return d
