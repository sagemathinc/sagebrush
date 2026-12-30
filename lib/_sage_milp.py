"""Mixed integer linear programming, as Sage's MixedIntegerLinearProgram:
variables indexed by arbitrary keys, linear functions and constraints
(also chained, 1 <= x + y <= 4), objectives, and an exact solver: a
two-phase simplex method over the rationals (Bland's rule) for the linear
relaxations, and branch and bound for the integer and binary variables.
A program that takes the tableau long is handed to a kernel (engine/algo-certify-certify),
which is as exact: the same optimum, and where several points have it perhaps another one.
Values are floats by default and exact rationals for PPL.

EXAMPLES::

    sage: g = graphs.PetersenGraph(); p = MixedIntegerLinearProgram()
    sage: m = p.new_variable(binary=True)
    sage: p.set_objective(p.sum(m[e] for e in g.edges(sort=False, labels=False)))
    sage: for v in g:
    ....:     p.add_constraint(p.sum(m[e] for e in g.edges_incident(v, labels=False)) <= 1)
    sage: p.solve()
    5.0
"""

from fractions import Fraction as _F
from functools import lru_cache as _lru_cache
from heapq import heappop as _heappop, heappush as _heappush
from math import gcd, isfinite as _isfinite, isqrt as _isqrt, lcm


def _sa():
    import sage_all
    return sage_all


class MIPSolverException(RuntimeError):
    """Raised when a program has no solution (infeasible or unbounded).

    EXAMPLES::

        sage: from sage.numerical.mip import MIPSolverException
        sage: p = MixedIntegerLinearProgram(); x = p.new_variable(nonnegative=True)
        sage: p.add_constraint(x[0] >= 2); p.add_constraint(x[0] <= 1); p.set_objective(x[0])
        sage: try:
        ....:     p.solve()
        ....: except MIPSolverException as e:
        ....:     print(e)
        HiGHS: Problem is infeasible
    """


def _frac(c):
    """The exact value of c as a Fraction: of a double the binary fraction it
    is, not the number it may stand for (_read).

    EXAMPLES::

        sage: from _sage_milp import _frac; from fractions import Fraction  # sagebrush only
        sage: _frac(float(0.1)) == Fraction(float(0.1)), _frac(float(0.1)) == Fraction(int(1), int(10))  # sagebrush only
        (True, False)
    """
    if isinstance(c, _F):
        return c
    if isinstance(c, float):
        return _F(float(c))
    if hasattr(c, "_rational_"):
        return _F(c._rational_())
    return _F(c)


def _read(c):
    """A number of a linear program (in a row, a bound or the objective, all
    alike) for the rational simplex: exact numbers as they are, a double as
    the simple number it stands for (0.1 is 1/10, as exact numbers may stand
    beside it), or as itself if there is none.

    EXAMPLES::

        sage: from _sage_milp import _frac, _read  # sagebrush only
        sage: [str(_read(float(c))) for c in (0.1, 3*0.3, 1/3, 2.5)]  # sagebrush only
        ['1/10', '9/10', '1/3', '5/2']
        sage: _read(float(pi)) == 2*_read(float(pi/2)) == _frac(float(pi))  # sagebrush only
        True
    """
    return _simple(float(c)) if isinstance(c, float) else _frac(c)


@_lru_cache(maxsize=1024)
def _simple(f):
    """The rational that the double f stands for: a decimal of at most 9
    digits or a fraction with a small denominator, if one is within 2^-48 of
    f (relatively; the noise of a few operations: 3*0.3 is 9/10), else f
    itself, so that pi is twice pi/2. Two such numbers differ by 10^-14 at
    least, so there is one at most, and the order of doubles is kept."""
    q = _F(f)
    if q.denominator == 1 or abs(q) >= 2**47:
        return q
    largest = min(10**5, _isqrt(int(10**13 / abs(q))))
    for s in (_F("%.9g" % f), q.limit_denominator(max(1, largest))):
        if abs(s - q) <= abs(q) / 2**48:
            return s
    return q


def _read_bound(c):
    """A bound of one variable, as _read but within 10^-9: 99999999999999.75
    is not 10^14. (For a coefficient the difference doesn't matter: what it
    stands for doesn't depend on its size.)"""
    q, given = _read(c), _frac(c)
    return q if abs(q - given) <= _F(1, 10**9) else given


def _norm(c, exact=False):
    if isinstance(c, (int, _F)):
        return c
    if exact:
        # Coerce each scalar before arithmetic. Once rounded to a float,
        # a sum or a shifted bound need not convert to the same rational.
        return _sa().QQ(c)
    # Combine floating coefficients in the same precision as scalar
    # expressions on the other side of the comparison.
    return float(c)


def _infinite(c):
    """Is c a double without an exact value (infinite or NaN)?"""
    return isinstance(c, float) and not _isfinite(c)


def _is_zero(c):
    try:
        return _norm(c) == 0
    except Exception:
        return False


def _vector(x):
    from _sage_matrix import Vector
    from _sage_ffmat import FFVector
    return isinstance(x, (Vector, FFVector))


def _vector_bound(b):
    return b is None or isinstance(b, (tuple, list)) or _vector(b) or _is_zero(b)


def _number(c, exact):
    return _sa().QQ(c) if exact else float(c)


def _num_repr(c, exact):
    """A coefficient as Sage prints it in a linear function (3, 0.5, 2/3)."""
    if isinstance(c, float) and c.is_integer():
        return str(int(c))
    if isinstance(c, _F):
        return str(c.numerator) if c.denominator == 1 else str(_number(c, exact))
    return repr(c)


# ----------------------------------------------------------- linear functions

_CHAIN = [None]   # the last comparison evaluated as a bool (a <= b <= c)


class LinearFunction:
    """A linear function of the variables of a program: a constant plus a
    combination of the variables x_i.

    EXAMPLES::

        sage: p = MixedIntegerLinearProgram(); x = p.new_variable()
        sage: 3 + x[0] + 2*x[1]
        3 + x_0 + 2*x_1
    """

    def __init__(self, coeffs, const=0, *, _exact=False):
        # Keep explicit zeros for redundancy checks until the row is submitted.
        self._exact = _exact
        self._c = {i: _norm(c, _exact) for i, c in coeffs.items()}
        self._k = _norm(const, _exact)
        # Tensor display distinguishes an explicit zero from no constant.
        self._has_constant = not coeffs or bool(self._k)

    def __deepcopy__(self, memo):
        # never changed, and a program knows its variables by identity
        return self

    def dict(self):
        """The coefficients: index -> coefficient (index -1 is the constant).

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable()
            sage: (2*x[0] - x[1] + 5).dict()
            {-1: 5.0, 0: 2.0, 1: -1.0}
        """
        d = {}
        if not _is_zero(self._k):
            d[-1] = _number(self._k, self._exact)
        d.update((i, _number(c, self._exact)) for i, c in sorted(self._c.items()))
        return d

    def __repr__(self):
        parts = []
        if not _is_zero(self._k):
            parts.append(_num_repr(self._k, self._exact))
        for i, c in sorted(self._c.items()):
            if not c:
                continue
            if not parts:
                parts.append("x_%d" % i if c == 1 else "%s*x_%d" % (_num_repr(c, self._exact), i))
                continue
            neg = c < 0
            a = -c if neg else c
            t = "x_%d" % i if a == 1 else "%s*x_%d" % (_num_repr(a, self._exact), i)
            parts.append(("- " if neg else "+ ") + t)
        return " ".join(parts) or "0"

    @staticmethod
    def _of(x, exact=False):
        if isinstance(x, LinearFunction):
            return x
        return LinearFunction({}, x, _exact=exact)

    def __add__(self, o):
        if not isinstance(o, LinearFunction):
            try:
                o = LinearFunction({}, o, _exact=self._exact)
            except Exception:
                return NotImplemented
        d = dict(self._c)
        for i, c in o._c.items():
            d[i] = d.get(i, 0) + c
        result = LinearFunction(d, self._k + o._k, _exact=self._exact or o._exact)
        result._has_constant = self._has_constant or o._has_constant
        return result

    __radd__ = __add__

    def __neg__(self):
        return self * -1

    def __sub__(self, o):
        if isinstance(o, _LinearVector):
            return NotImplemented
        return self + (-LinearFunction._of(o, self._exact))

    def __rsub__(self, o):
        return LinearFunction._of(o, self._exact) + (-self)

    def __mul__(self, o):
        if isinstance(o, LinearFunction):
            if not any(o._c.values()):
                o = o._k
            elif not any(self._c.values()):
                return o * self._k
            else:
                raise TypeError("the product of two linear functions is not linear")
        if _vector(o):
            return self._milp_vector_product(o)
        o = _norm(o, self._exact)
        result = LinearFunction({i: c * o for i, c in self._c.items()}, self._k * o, _exact=self._exact)
        result._has_constant = self._has_constant
        return result

    __rmul__ = __mul__

    def _milp_vector_product(self, v):
        if self._exact and not _sa().QQ.has_coerce_map_from(v.base_ring()):
            raise TypeError("Base extension of self (over '%s') to ring 'Rational Field' not defined."
                            % v.base_ring())
        return _LinearVector(self * a for a in v)

    def __truediv__(self, o):
        return self * (_F(1) / _norm(o, self._exact))

    def _cmp(self, other, op):
        prev = _CHAIN[0]
        _CHAIN[0] = None
        if isinstance(other, _LinearVector):
            raise TypeError("cannot compare a linear function to a linear tensor")
        a, b = (other, self) if op == ">=" else (self, other)
        op = "==" if op == "==" else "<="
        terms = [a, b]
        if prev is not None:
            # Python reuses the middle operand. After a repeated operand
            # the last comparison's endpoints may be interior to the chain.
            left, right = prev._last
            ts = prev._terms
            if left is a or right is a or left is b or right is b:
                if prev._op != op:
                    raise ValueError("cannot mix equations and inequalities")
                if op == "==":
                    # With a scalar on the left, Python calls the right
                    # linear function's reflected equality. Orient the
                    # first link once, then append at the shared end.
                    if len(ts) == 2 and left is a:
                        terms = ts[::-1] + [b]
                    elif ts[-1] is a:
                        terms = ts + [b]
                    elif ts[-1] is b:
                        terms = ts + [a]
                    else:
                        terms = ts + [b if a is left or a is right else a]
                elif right is a:
                    terms = ts + [b]
                elif left is b:
                    terms = [a] + ts
                else:
                    raise ValueError("incorrectly chained inequality")
        result = LinearConstraint(terms, op)
        result._last = a, b
        return result

    def __le__(self, o):
        return self._cmp(o, "<=")

    def __ge__(self, o):
        return self._cmp(o, ">=")

    def __eq__(self, o):
        return self._cmp(o, "==")

    def __ne__(self, o):
        _CHAIN[0] = None
        raise ValueError("inequality != is not allowed, use one of <=, ==, >=")

    def __hash__(self):
        return id(self)

    def _key(self):
        return (tuple(sorted(self._c.items())), self._k)

    def is_zero(self):
        """Whether the function is 0.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable()
            sage: (x[0] - x[0]).is_zero(), x[0].is_zero()
            (True, False)
        """
        return not any(self._c.values()) and _is_zero(self._k)


class _LinearVector:
    """A vector of linear functions compared component by component."""
    _milp_vector = True

    def _cmp(self, other, op, reverse=False):
        # A tensor comparison starts a fresh componentwise constraint.
        _CHAIN[0] = None
        if not isinstance(other, _LinearVector):
            other = _LinearVector(LinearFunction._of(t, self._exact) for t in self._entries(other))
        terms = [other, self] if reverse or op == ">=" else [self, other]
        return LinearConstraint(terms, "==" if op == "==" else "<=")

    def _left_equality(self, v):
        if self._exact and not _sa().QQ.has_coerce_map_from(v.base_ring()):
            return False
        return self._cmp(v, "==", reverse=True)

    __le__ = LinearFunction.__le__
    __ge__ = LinearFunction.__ge__
    __eq__ = LinearFunction.__eq__
    __ne__ = LinearFunction.__ne__

    def __init__(self, entries):
        self._items = tuple(entries)
        self._exact = any(f._exact for f in self._items)

    def __iter__(self):
        return iter(self._items)

    def __len__(self):
        return len(self._items)

    def _format(self, exact):
        def column(values):
            return "(" + ", ".join(str(_number(v, exact)) for v in values) + ")"

        parts = []
        if any(f._has_constant for f in self):
            parts.append(column(f._k for f in self))
        for i in sorted({i for f in self for i in f._c}):
            values = [f._c.get(i, 0) for f in self]
            parts.append("%s*x_%d" % (column(values), i))
        return " + ".join(parts) or column(0 for f in self)

    def __repr__(self):
        return self._format(self._exact)

    def __mul__(self, other):
        if self._exact and _sa()._real_kind(other) is not None:
            raise TypeError("cannot scale a rational linear tensor by an inexact real")
        scalar = _norm(other)
        return _LinearVector(f * scalar for f in self)

    __rmul__ = __mul__

    def __neg__(self):
        return self * -1

    def _entries(self, other):
        if isinstance(other, (_LinearVector, tuple, list)) or _vector(other):
            if len(other) != len(self):
                raise ValueError("incompatible vector dimensions")
            return other
        return (other for _ in self)

    def _operands(self, other):
        if isinstance(other, (list, tuple)) and not _vector(other):
            raise TypeError("expected a vector or scalar")
        if self._exact and _vector(other) and not _sa().QQ.has_coerce_map_from(other.base_ring()):
            raise TypeError("cannot combine a rational linear tensor with a vector over %s" % other.base_ring())
        return self._entries(other)

    def __add__(self, other):
        return _LinearVector(a + b for a, b in zip(self, self._operands(other)))

    __radd__ = __add__

    def __sub__(self, other):
        return _LinearVector(a - b for a, b in zip(self, self._operands(other)))

    def __rsub__(self, other):
        return _LinearVector(b - a for a, b in zip(self, self._operands(other)))


class LinearConstraint:
    """A (chain of) linear (in)equalities: f_0 <= f_1 <= ... or f == g.

    EXAMPLES::

        sage: p = MixedIntegerLinearProgram(); x = p.new_variable()
        sage: x[0] + 2*x[1] <= 4
        x_0 + 2*x_1 <= 4
        sage: 1 <= x[0] + x[1] <= 4
        1 <= x_0 + x_1 <= 4
    """

    def __init__(self, terms, op):
        self._terms, self._op = [], op
        for t in terms:
            if isinstance(t, LinearConstraint):
                if t._op != op:
                    raise ValueError("cannot mix equations and inequalities")
                self._terms.extend(t._terms)
            else:
                self._terms.append(t)
        self._last = self._terms[0], self._terms[-1]

    def __repr__(self):
        sep = " %s " % self._op
        if isinstance(self._terms[0], _LinearVector):
            exact = any(f._exact for t in self._terms for f in t)
            return sep.join(t._format(exact) for t in self._terms)
        exact = any(isinstance(t, LinearFunction) and t._exact for t in self._terms)
        return sep.join(repr(LinearFunction._of(t, exact)) for t in self._terms)

    def __bool__(self):
        # Python evaluates a <= b <= c as (a <= b) and (b <= c): remember
        # this comparison, so that the next one extends it
        # Vector comparisons are componentwise and do not extend chains.
        _CHAIN[0] = None if any(isinstance(t, _LinearVector) for t in self._terms) else self
        return True

    def __le__(self, o):
        return LinearConstraint([self, o], "<=")

    def __ge__(self, o):
        return LinearConstraint([o, self], "<=")

    def __eq__(self, o):
        return LinearConstraint([self, o], "==")

    def is_equation(self):
        """Whether the constraint is an equality.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable()
            sage: (x[0] == 1).is_equation(), (x[0] <= 1).is_equation()
            (True, False)
        """
        return self._op == "=="

    def is_less_or_equal(self):
        """Whether the constraint is an inequality.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable()
            sage: (x[0] <= 1).is_less_or_equal()
            True
        """
        return self._op == "<="

    def __iter__(self):
        return iter(LinearFunction._of(t) for t in self._terms)


# ----------------------------------------------------------------- variables

class MIPVariable:
    """A family of variables of a program, indexed by arbitrary keys; each
    new key makes a new variable.

    EXAMPLES::

        sage: p = MixedIntegerLinearProgram(); x = p.new_variable(nonnegative=True)
        sage: x["a"], x[3, 2], x["a"]
        (x_0, x_1, x_0)
        sage: x
        MIPVariable with 2 real components, >= 0

    A kind or bound given to the family holds for the variables made later
    too::

        sage: y = p.new_variable(); p.set_max(y, 7/2); p.set_integer(y); p.set_objective(y[0]); p.solve(), y
        (3.0, MIPVariable with 1 integer component, <= 7/2)
    """

    def __init__(self, p, vtype, nonnegative, name):
        self._p, self._type, self._name = p, vtype, name
        self._dict = {}
        self._fixed = False
        # The bounds of the variables to come, as given. (Binary ones have 0
        # and 1, whatever these are, as in Sage.)
        self._lo = 0 if nonnegative or vtype == "binary" else None
        self._hi = 1 if vtype == "binary" else None

    def __getitem__(self, key):
        if key not in self._dict:
            if self._fixed:
                raise IndexError("%s does not index a component of %s" % (key, self))
            p, lo, hi = self._p, self._lo, self._hi
            if self._type == "binary":
                lo, hi = 0, 1
            lo = None if lo is None else p._bound(lo, True)
            hi = None if hi is None else p._bound(hi, False)
            i = p._new_var(self._type, lo, hi, ("%s[%s]" % (self._name, _keystr(key))) if self._name else None)
            self._dict[key] = LinearFunction({i: 1}, _exact=self._p._ppl)
            self._p._columns.append(self._dict[key])
        return self._dict[key]

    def __copy__(self):
        return self._copy_for(self._p)

    def __deepcopy__(self, memo):
        # its variables stay the program's own
        return self._copy_for(self._p)

    def _copy_for(self, p):
        v = MIPVariable(p, self._type, False, self._name)
        v._dict, v._fixed = dict(self._dict), self._fixed
        v._lo, v._hi = self._lo, self._hi
        return v

    def __repr__(self):
        kind = {"binary": "binary", "integer": "integer", "real": "real"}[self._type]
        s = "MIPVariable%s with %d %s component%s" % (" " + self._name if self._name else "", len(self._dict), kind, "" if len(self._dict) == 1 else "s")
        if self._type != "binary":
            for sign, b in ((">=", self._lo), ("<=", self._hi)):
                if b is not None:
                    s += ", %s %s" % (sign, b)
        return s

    def keys(self):
        """The keys used so far.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(); x[1], x[5]
            (x_0, x_1)
            sage: sorted(x.keys())
            [1, 5]
        """
        return self._dict.keys()

    def values(self):
        """The variables made so far.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(); x[1], x[5]
            (x_0, x_1)
            sage: sorted(x.values(), key=str)
            [x_0, x_1]
        """
        return self._dict.values()

    def items(self):
        """The (key, variable) pairs.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(); x['a']
            x_0
            sage: list(x.items())
            [('a', x_0)]
        """
        return self._dict.items()

    def __len__(self):
        return len(self._dict)

    def __iter__(self):
        return iter(self._dict)

    def __contains__(self, key):
        return key in self._dict

    def mip(self):
        """The program of the variables.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); p.new_variable().mip() is p
            True
        """
        return self._p


def _keystr(k):
    if isinstance(k, tuple):
        return ", ".join(str(x) for x in k)
    return str(k)


# ------------------------------------------------------------------ programs

# (Sage's solvers' names, in lower case: one solver of our own answers to all)
_SOLVERS = {"glpk", "glpk/exact", "coin", "cplex", "cvxopt", "cvxpy", "gurobi", "highs", "ppl", "interactivelp"}


class MixedIntegerLinearProgram:
    """A (mixed integer) linear program.

    EXAMPLES::

        sage: p = MixedIntegerLinearProgram()
        sage: v = p.new_variable(real=True, nonnegative=True)
        sage: x, y, z = v['x'], v['y'], v['z']
        sage: p.set_objective(x + y + 3*z)
        sage: p.add_constraint(x + 2*y <= 4)
        sage: p.add_constraint(5*z - y <= 8)
        sage: p.solve()
        8.8
        sage: p.get_values(x), p.get_values(y), p.get_values(z)
        (4.0, 0.0, 1.6)

    Over QQ or ZZ, without a solver named, the arithmetic and the values are
    exact, as with ``solver='PPL'``::

        sage: p = MixedIntegerLinearProgram(base_ring=QQ); p.base_ring()
        Rational Field
        sage: p.add_constraint(3*p[0] <= 1); p.set_objective(p[0]); p.solve()
        1/3
    """

    def __init__(self, solver=None, maximization=True, constraint_generation=False, check_redundant=False, base_ring=None):
        self._max = bool(maximization)
        if solver is not None and not callable(solver) and str(solver).lower() not in _SOLVERS:
            raise ValueError("'solver' should be set to 'GLPK', 'GLPK/exact', 'Coin', 'CPLEX', 'CVXOPT', 'CVXPY', 'Gurobi', 'HiGHS', "
                             "'PPL', 'InteractiveLP', None, or a callable, not %r" % (solver,))
        if solver is None:
            sa = _sa()
            if base_ring is None or base_ring is sa.RDF:
                solver = "highs"
            elif base_ring is sa.QQ or base_ring is sa.ZZ:
                solver, base_ring = "ppl", sa.QQ
            else:
                raise NotImplementedError(
                    "linear programs over %s are not supported: use base_ring=QQ (exact) "
                    "or base_ring=RDF (floating point)" % (base_ring,))
        self._solver = str(solver).lower()
        self._highs = self._solver == "highs"
        self._ppl = self._solver == "ppl"
        if self._ppl and base_ring is not None and base_ring is not _sa().QQ:
            raise TypeError("The PPL backend only supports rational data.")
        self._columns = []
        self._default_variable = None
        self._row_keys = set() if check_redundant else None
        self._types, self._lo, self._hi, self._names = [], [], [], []
        self._rows = []          # (name, LinearFunction without constant, lower, upper)
        self._obj = None
        self._vector_cost_ring = None
        self._values = None
        self._objval = 0.0

    # -- structure
    def __copy__(self):
        """An independent copy: later changes to the bounds, constraints,
        objective or variables of one program do not reach the other. The
        variables made before the copy work in both.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); p.set_max(p['a'], 6); p.set_objective(p['a'])
            sage: q = copy(p); q.set_max(q['a'], 1); p.solve(), q.solve()
            (6.0, 1.0)
            sage: q['b']; p.number_of_variables(), q.number_of_variables()
            x_1
            (1, 2)
        """
        q = object.__new__(type(self))
        q.__dict__.update(self.__dict__)
        for name in ("_columns", "_types", "_lo", "_hi", "_names", "_rows"):
            setattr(q, name, list(getattr(self, name)))
        if self._row_keys is not None:
            q._row_keys = set(self._row_keys)
        if self._values is not None:
            q._values = list(self._values)
        if self._default_variable is not None:
            q._default_variable = self._default_variable._copy_for(q)
        return q

    def __deepcopy__(self, memo):
        # A program holds no other mutable data. Copying its variables would
        # detach them from the ones the caller has.
        return self.__copy__()

    def base_ring(self):
        """The ring of the values: RDF, or QQ for the exact solver.

        EXAMPLES::

            sage: MixedIntegerLinearProgram().base_ring(), MixedIntegerLinearProgram(solver='PPL').base_ring()
            (Real Double Field, Rational Field)
        """
        return _sa().QQ if self._ppl else _sa().RDF

    def _new_var(self, vtype, lo, hi, name):
        self._types.append(vtype)
        if self._highs:
            self._objval = 0.0
            if self._values is not None:
                self._values.append(_F(0))
        self._lo.append(lo)
        self._hi.append(hi)
        self._names.append(name)
        return len(self._types) - 1

    def __repr__(self):
        n = len(self._types)
        kinds = set(t == "real" for t in self._types)
        if n and kinds == {True}:
            kind = "Linear Program"
        elif n and all(self._kind(i) == "binary" for i in range(n)):
            kind = "Boolean Program"
        elif n and kinds == {False}:
            kind = "Integer Program"
        else:
            kind = "Mixed Integer Program"
        obj = "no objective" if self._obj is None else ("maximization" if self._max else "minimization")
        m = len(self._rows)
        return "%s (%s, %d variable%s, %d constraint%s)" % (kind, obj, n, "" if n == 1 else "s", m, "" if m == 1 else "s")

    def __getitem__(self, key):
        """Index the program's own family of unrestricted real variables.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram()
            sage: p['a'], p.new_variable()['a'], p['a']
            (x_0, x_1, x_0)
        """
        if self._default_variable is None:
            self._default_variable = self.new_variable()
        return self._default_variable[key]

    def new_variable(self, real=False, binary=False, integer=False, nonnegative=False, name="", indices=None):
        """A new family of variables (real by default, unbounded unless
        nonnegative=True; binary variables are 0 or 1).

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); p.new_variable(binary=True, name='taken')
            MIPVariable taken with 0 binary components
        """
        if sum(map(bool, (real, binary, integer))) > 1:
            raise ValueError("Exactly one of the available types has to be True")
        vtype = "binary" if binary else "integer" if integer else "real"
        v = MIPVariable(self, vtype, nonnegative, name or "")
        if indices is not None:
            for k in indices:
                v[k]
            v._fixed = True
        return v

    def number_of_variables(self):
        """The number of variables.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(); x[0] + x[1]
            x_0 + x_1
            sage: p.number_of_variables()
            2
        """
        return _sa().Integer(len(self._types))

    def number_of_constraints(self):
        """The number of constraints.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(); p.add_constraint(x[0] <= 1)
            sage: p.number_of_constraints()
            1
        """
        return _sa().Integer(len(self._rows))

    def sum(self, L):
        """The sum of linear functions (faster than sum()).

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable()
            sage: p.sum(x[i] for i in range(3))
            x_0 + x_1 + x_2
        """
        d, k = {}, 0
        for f in L:
            f = LinearFunction._of(f, self._ppl)
            for i, c in f._c.items():
                d[i] = d.get(i, 0) + c
            k = k + f._k
        return LinearFunction(d, k, _exact=self._ppl)

    def set_objective(self, obj):
        """The function to maximize (or minimize); None: no objective.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(nonnegative=True)
            sage: p.add_constraint(x[0] + x[1] <= 3); p.set_objective(x[0] + 2*x[1]); p.solve()
            6.0
        """
        # A vector sets costs for the columns present at submission.
        cost_ring = None
        if _vector(obj):
            if self._ppl:
                cost_ring = obj.base_ring()
            obj = LinearFunction({i: c for i, c in enumerate(obj) if i < len(self._types)},
                                 _exact=self._ppl)
        elif obj is not None and not isinstance(obj, LinearFunction):
            try:
                obj = LinearFunction({}, obj, _exact=self._ppl)
            except (TypeError, ValueError):
                obj = self._from_dict(obj.dict())
        old = 0 if self._obj is None else self._obj._k
        offset = 0 if obj is None else obj._k
        self._obj = obj
        self._vector_cost_ring = cost_ring
        if self._highs:
            # With columns, changing the costs clears the previous value
            # before the offset is applied. Otherwise offsets accumulate.
            self._objval = (0.0 if self._types else self._objval) + float(offset - old)
        elif self._ppl and self._values is not None:
            self._objval += _sa().QQ(offset - old)

    def add_constraint(self, linear_function, max=None, min=None, name=None, return_indices=False):
        """Add a constraint: a (chained) inequality or equality, or a linear
        function with bounds min and max. With return_indices=True,
        return the indices of the rows actually added.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(nonnegative=True)
            sage: p.add_constraint(x[0] + x[1], max=4, min=1); p.add_constraint(x[0] - x[1] == 1)
            sage: p.set_objective(x[0]); p.solve()
            2.5

        An infinite side is no bound, but only on the side where it holds::

            sage: p.add_constraint(x[0] + 0.1*x[1] <= oo); p.solve()
            2.5
            sage: p.add_constraint(x[0] + 0.1*x[1] >= oo)
            Traceback (most recent call last):
            ...
            _sage_milp.MIPSolverException: HiGHS: Failed to add constraint
        """
        _CHAIN[0] = None
        start = len(self._rows)
        c = linear_function
        if isinstance(c, LinearConstraint):
            if min is not None or max is not None:
                raise ValueError("min and max must not be specified for (in)equalities")
            for a, b in zip(c._terms, c._terms[1:]):
                if isinstance(a, _LinearVector):
                    pairs = zip(a, a._entries(b))
                elif isinstance(b, _LinearVector):
                    pairs = zip(b._entries(a), b)
                else:
                    pairs = [(a, b)]
                for lhs, rhs in pairs:
                    f = LinearFunction._of(lhs, self._ppl) - rhs
                    self._add_row(name, f, 0 if c.is_equation() else None, 0)
        else:
            if not isinstance(c, (LinearFunction, _LinearVector)):
                try:
                    if isinstance(c, bool):
                        raise TypeError
                    c = self._from_dict(c) if isinstance(c, dict) else LinearFunction({}, c, _exact=self._ppl)
                except (TypeError, ValueError):
                    raise ValueError("argument must be a linear function or constraint, got %s" % (c,)) from None
            if isinstance(linear_function, dict):
                for i in c._c:
                    if not 0 <= i < len(self._types):
                        raise ValueError("invalid variable index %s" % i)
            if min is None and max is None:
                raise ValueError('at least one of "max" or "min" must be set')
            if isinstance(c, _LinearVector):
                if any(not _vector_bound(b) for b in (min, max)):
                    raise ValueError("min and max arguments are required to be constants")
                for f, lower, upper in zip(c, c._entries(min), c._entries(max)):
                    self._add_row(name, f, lower, upper)
            else:
                self._add_row(name, c, min, max)
        if return_indices:
            return list(range(start, len(self._rows)))

    def _from_dict(self, data):
        d = {int(i): c for i, c in data.items()}
        k = d.pop(-1, 0)
        return LinearFunction(d, k, _exact=self._ppl)

    def _add_row(self, name, f, lo, hi):
        try:
            lo = None if lo is None else _norm(lo, self._ppl) - f._k
            hi = None if hi is None else _norm(hi, self._ppl) - f._k
        except (TypeError, ValueError):
            raise ValueError("min and max arguments are required to be constants") from None
        for i in f._c:
            if i >= len(self._types):
                raise ValueError("invalid variable index %s" % i)
        infinity = 1e20 if self._highs else float("inf")
        if lo is not None and lo <= -infinity:
            lo = None
        if hi is not None and hi >= infinity:
            hi = None
        if self._highs and ((lo is not None and not lo < infinity)
                            or (hi is not None and not hi > -infinity)
                            or (lo is not None and hi is not None and lo > hi)
                            or any(c and not 1e-9 < abs(c) < 1e15 for c in f._c.values())):
            raise MIPSolverException("HiGHS: Failed to add constraint")
        if _infinite(f._k) and lo is None and hi is None:
            f = LinearFunction(f._c)  # (f <= oo: no bound, and no use for the oo in f)
        row = (name, f, lo, hi)
        if self._row_keys is not None:
            key = self._row_key(*row)
            if key in self._row_keys:
                return
            self._row_keys.add(key)
        self._rows.append(row)
        if self._highs:
            self._objval = 0.0

    def _row_key(self, name, f, lo, hi):
        # Normalize in the backend's coefficient field. Zero entries affect
        # the submitted column order but cannot serve as the divisor.
        scale = next((c for c in f._c.values() if c), None)
        if scale is None:
            raise ValueError("min() iterable argument is empty")
        if scale < 0:
            lo, hi = hi, lo
        convert = _frac if self._ppl else float
        scale = convert(scale)
        return (tuple((i, convert(c) / scale) for i, c in f._c.items()),
                None if lo is None else convert(lo) / scale,
                None if hi is None else convert(hi) / scale)

    def remove_constraint(self, i):
        """Remove the i-th constraint.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(); p.add_constraint(x[0] <= 1)
            sage: p.remove_constraint(0); p.number_of_constraints()
            0
        """
        row = self._rows.pop(int(i))
        if self._highs:
            self._objval = 0.0
        if self._row_keys is not None:
            self._row_keys.remove(self._row_key(*row))

    def constraints(self, indices=None):
        """The constraints as (lower bound, (indices, coefficients), upper bound).

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(); p.add_constraint(x[0] + 2*x[1] <= 4)
            sage: p.constraints()
            [(None, ([0, 1], [1.0, 2.0]), 4.0)]
        """
        out = []
        rows = self._rows if indices is None else [self._rows[i] for i in ([indices] if isinstance(indices, int) else indices)]
        for name, f, lo, hi in rows:
            idx = [i for i, c in f._c.items() if c]
            if self._ppl:
                idx.sort()
            elif not self._highs:
                idx.reverse()
            out.append((None if lo is None else _number(lo, self._ppl),
                        (idx, [_number(f._c[i], self._ppl) for i in idx]),
                        None if hi is None else _number(hi, self._ppl)))
        return out

    # -- bounds and types
    def _index(self, v):
        if not isinstance(v, LinearFunction) or len(v._c) != 1:
            raise KeyError(v)
        i = next(iter(v._c))
        if not 0 <= i < len(self._columns) or self._columns[i] is not v:
            raise KeyError(v)
        return i

    def _set_bound(self, v, value, lower):
        # rewritten from public sources: Sage's reference manual, Mixed Integer
        # Linear Programming (set_min to is_real), and printed answers
        indices = self._indices_of(v)
        bound = None if value is None else self._bound(value, lower)
        for i in indices:
            (self._lo if lower else self._hi)[i] = bound
        if isinstance(v, MIPVariable) and v._p is self:
            # (for the variables made later, also with none made so far; a
            # copy of the program doesn't change the family of this one)
            if lower:
                v._lo = value
            else:
                v._hi = value
        self._changed(indices)

    def _bound(self, value, lower):
        """A number as a stored bound; None for the infinity that is no bound."""
        # (a residue or a p-adic number has no place on the real line, though
        # float or QQ may convert it, nor has a container: QQ((1, 2)) is 1/2.
        # A polynomial has a length too, and numpy.array(3.0) none.)
        P = _sa().parent(value)
        if not isinstance(P, type) and hasattr(P, "characteristic"):
            real = not P.characteristic() and not hasattr(P, "prime")
        else:
            real = not (hasattr(value, "__len__") or hasattr(value, "__iter__")) or getattr(value, "shape", None) == ()
        no = (TypeError, ValueError, ArithmeticError, NotImplementedError)
        if real and self._ppl:
            try:
                return _norm(value, True)
            except no:
                pass  # (infinite, not a number or irrational: told apart below)
        if real:
            try:
                f = float(value)
            except OverflowError:
                f = float("inf") if value > 0 else -float("inf")
            except no:
                try:
                    value = _sa().QQ(value)  # (a constant polynomial)
                    f = float(value)
                except no:
                    f = None
            # (HiGHS takes 1e20 for infinity)
            if self._ppl and _infinite(f):
                return _norm(value, True)  # (raises: PPL knows no infinity)
            infinite = f is not None and abs(f) >= (1e20 if self._highs else float("inf"))
            if f is not None and f != f or infinite and (f > 0) == lower:
                raise MIPSolverException(
                    "HiGHS: Failed to set variable %s bound" % ("lower" if lower else "upper") if self._highs
                    else "%s cannot be %s bound" % (value, "a lower" if lower else "an upper"))
            if infinite:
                return None
            if f is not None and not self._ppl:
                # (1/3 stays exact, as in a row; shown is its double)
                return _norm(value)
        raise TypeError("a bound must be a %s number or None, not %r" % ("rational" if self._ppl else "real", value))

    def _kind(self, i):
        """Binary is no kind of its own: an integer variable with the bounds
        0 and 1 as shown, however it got them."""
        if self._types[i] == "real":
            return "real"
        lo, hi = (None if b is None else _number(b, self._ppl) for b in (self._lo[i], self._hi[i]))
        return "binary" if lo == 0 and hi == 1 else "integer"

    def _changed(self, indices):
        if self._highs and indices:
            self._objval = 0.0

    def _set_kind(self, v, kind):
        """The indices of v, with the kind set; a family's later variables
        get it too, also those of the program that a copy was made from. (For
        a family the KeyError names the first variable that is not in this
        program.)"""
        family = isinstance(v, MIPVariable)
        try:
            indices = self._indices_of(v)
        except KeyError:
            if family:
                raise
            raise ValueError("expected a variable or a family of variables of this program, not %r" % (v,)) from None
        if family:
            v._type = kind
        for i in indices:
            self._types[i] = kind
        return indices

    def set_min(self, v, min):
        """Set the lower bound of a variable (None: no bound).

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(); p.set_min(x[0], 2); p.get_min(x[0])
            2.0
        """
        self._set_bound(v, min, True)

    def set_max(self, v, max):
        """Set the upper bound of a variable (None: no bound).

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(); p.set_max(x[0], 3); p.get_max(x[0])
            3.0
            sage: p.set_max(x[0], 1 + 1/10^20); p.get_max(x[0])
            1.0
            sage: b = p.new_variable(binary=True); p.set_max(x[0], 1/3); p.get_max(x[0])
            0.3333333333333333
            sage: p.add_constraint(b[0] <= 3*x[0]); p.set_objective(6*x[0] - b[0]); p.add_constraint(3*x[0] <= 2*b[0]); p.solve()
            1.0
            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(nonnegative=True); b = p.new_variable(binary=True); p.set_max(x[0], 1/10)
            sage: p.add_constraint(0.1*b[0] <= x[0]); p.add_constraint(x[0] <= 0.2*b[0]); p.set_objective(20*x[0] - b[0]); p.solve()
            1.0
            sage: p.set_max(x[0], (1, 2))
            Traceback (most recent call last):
            ...
            TypeError: a bound must be a real number or None, not (1, 2)
            sage: p.set_max(x[0], -oo)
            Traceback (most recent call last):
            ...
            _sage_milp.MIPSolverException: HiGHS: Failed to set variable upper bound
        """
        self._set_bound(v, max, False)

    def get_min(self, v):
        """The lower bound of a variable (None: none).

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(nonnegative=True); p.get_min(x[0])
            0.0

        Of a family, the bound given to it, for the variables made later::

            sage: p.set_min(x, 1/2); p.get_min(x), p.get_min(x[1])
            (1/2, 0.5)
        """
        if isinstance(v, MIPVariable):
            return v._lo
        b = self._lo[self._index(v)]
        return None if b is None else _number(b, self._ppl)

    def get_max(self, v):
        """The upper bound of a variable (None: none).

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(binary=True); p.get_max(x[0])
            1.0
            sage: p.get_max(x), p.get_max(p.new_variable())
            (1, None)
        """
        if isinstance(v, MIPVariable):
            return v._hi
        b = self._hi[self._index(v)]
        return None if b is None else _number(b, self._ppl)

    def set_binary(self, v):
        """Make a variable, or all of a family, binary: an integer from 0 to 1.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(); p.set_max(x[0], 5)
            sage: p.set_binary(x); p.is_binary(x[0]), p.get_max(x[0]), p.is_binary(x[1])
            (True, 1.0, True)
            sage: p.set_max(x[0], 5); p.is_binary(x[0]), p.is_integer(x[0])
            (False, True)
            sage: y = p.new_variable(); y[0]; q = copy(p); q.set_binary(y); p.is_real(y[0]), p.is_binary(y[1])
            x_2
            (True, True)
        """
        indices = self._set_kind(v, "binary")
        for i in indices:
            self._lo[i], self._hi[i] = 0, 1
        self._changed(indices)

    def set_integer(self, v):
        """Make a variable, or all of a family, integer; the bounds stay.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(); p.set_max(x[0], 5/2)
            sage: p.set_objective(x[0]); p.solve(); p.set_integer(x[0]); p.solve()
            2.5
            2.0
            sage: q = copy(p); x[1]; q.set_integer(x)
            Traceback (most recent call last):
            ...
            KeyError: x_1
        """
        self._set_kind(v, "integer")  # (HiGHS keeps the last value)

    def set_real(self, v):
        """Make a variable, or all of a family, real. As in Sage the lower
        bound becomes 0, whatever it was; the upper one stays.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(integer=True)
            sage: p.set_min(x[0], -3); p.set_real(x[0]); p.is_real(x[0]), p.get_min(x[0])
            (True, 0.0)
        """
        indices = self._set_kind(v, "real")
        for i in indices:
            self._lo[i] = 0
        self._changed(indices)

    def _indices_of(self, v):
        if isinstance(v, MIPVariable):
            return [self._index(f) for f in v.values()]
        return [self._index(v)]

    def is_binary(self, v):
        """Whether the variable is binary: integer, with the bounds 0 and 1.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(integer=True); p.is_binary(x[0])
            False
            sage: p.set_min(x[0], 0); p.set_max(x[0], 1); p.is_binary(x[0])
            True
        """
        return self._kind(self._index(v)) == "binary"

    def is_integer(self, v):
        """Whether the variable is integer. A binary one is with HiGHS, the
        default, and is not with the other solvers.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(binary=True); p.is_integer(x[0])
            True
            sage: p = MixedIntegerLinearProgram(solver='PPL'); x = p.new_variable(binary=True); p.is_integer(x[0])
            False
        """
        kind = self._kind(self._index(v))
        return kind == "integer" or self._highs and kind == "binary"

    def is_real(self, v):
        """Whether the variable is real (continuous).

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(); p.is_real(x[0])
            True
        """
        return self._types[self._index(v)] == "real"

    # -- display
    def show(self):
        """Print the program: objective, constraints and variables.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(nonnegative=True)
            sage: p.set_objective(x[0] + 3*x[1]); p.add_constraint(x[0] + 2*x[1] <= 4)
            sage: p.show()
            Maximization:
              x_0 + 3.0 x_1
            Constraints:
              constraint_0: x_0 + 2.0 x_1 <= 4.0
            Variables:
              x_0 is a continuous variable (min=0.0, max=+oo)
              x_1 is a continuous variable (min=0.0, max=+oo)

        A binary variable is called an integer one with HiGHS, as in Sage::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(binary=True); p.set_objective(x[0]); p.show()
            Maximization:
              x_0
            Constraints:
            Variables:
              x_0 is an integer variable (min=0.0, max=1.0)
        """
        print(self._show())

    def _vname(self, i):
        return self._names[i] or "x_%d" % i

    def _terms(self, f):
        out = []
        for i, c in sorted(f._c.items()):
            if not c:
                continue
            c = _number(c, self._ppl)
            n = self._vname(i)
            if not out:
                out.append(n if c == 1 else "- %s" % n if c == -1 else "%r %s" % (c, n))
            else:
                if c == 1:
                    out.append("+ %s" % n)
                elif c == -1:
                    out.append("- %s" % n)
                elif c < 0:
                    out.append("- %r %s" % (-c, n))
                else:
                    out.append("+ %r %s" % (c, n))
        return " ".join(out)

    def _show(self):
        lines = ["Maximization:" if self._max else "Minimization:"]
        obj = self._obj or LinearFunction({})
        s = self._terms(obj)
        k = _number(obj._k, self._ppl)
        if k != 0:
            s = (s + " " if s else "") + ("+ %r" % k if k > 0 and s else "- %r" % -k if s else "%r" % k)
        lines.append("  " + s)
        lines.append("Constraints:")
        for j, (name, f, lo, hi) in enumerate(self._rows):
            if (self._ppl or self._highs) and not name:
                name = "constraint_%d" % j
            body = self._terms(f)
            pre = "%s: " % name if name else ""
            if lo is not None and hi is not None:
                lines.append("  %s%r <= %s <= %r" % (pre, _number(lo, self._ppl), body, _number(hi, self._ppl)))
            elif hi is not None:
                lines.append("  %s%s <= %r" % (pre, body, _number(hi, self._ppl)))
            elif lo is not None:
                lines.append("  %s%s >= %r" % (pre, body, _number(lo, self._ppl)))
        lines.append("Variables:")
        for i in range(len(self._types)):
            what = {"real": "a continuous", "integer": "an integer",
                    "binary": "an integer" if self._highs else "a boolean"}[self._kind(i)]
            lo = "-oo" if self._lo[i] is None else repr(_number(self._lo[i], self._ppl))
            hi = "+oo" if self._hi[i] is None else repr(_number(self._hi[i], self._ppl))
            nm = ("%s = x_%d" % (self._names[i], i)) if self._names[i] else "x_%d" % i
            lines.append("  %s is %s variable (min=%s, max=%s)" % (nm, what, lo, hi))
        return "\n".join(lines)

    # -- solving
    def solve(self, log=None, objective_only=False):
        """Solve the program: the optimal value of the objective (0.0
        without an objective).

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(binary=True)
            sage: p.add_constraint(3*x[0] + 4*x[1] + 5*x[2] <= 8); p.set_objective(4*x[0] + 5*x[1] + 7*x[2])
            sage: p.solve(), p.get_values(x)
            (11.0, {0: 1.0, 1: 0.0, 2: 1.0})

        Rows of doubles that meet at a point do so whatever the last bits of
        the doubles, at every scale::

            sage: def meet(v, w):
            ....:     p = MixedIntegerLinearProgram(solver='GLPK')
            ....:     x = p.new_variable(nonnegative=True)[0]; n = p.new_variable(integer=True)[0]
            ....:     p.set_max(x, v); p.add_constraint(w*n <= x); p.set_objective(n); p.solve()
            ....:     return p.get_values(n), p.get_values(x) == v
            sage: v = float(3.14159265); meet(v, v/float(2)), meet(v*float(1e-12), v*float(1e-12)/float(7))
            ((2.0, True), (7.0, True))

        So do equations that repeat each other but for the last bits. (With
        integer variables a branch may use this slack.) PPL has none: it
        solves the rational rows that it shows::

            sage: p = MixedIntegerLinearProgram(solver='GLPK'); x = p.new_variable(nonnegative=True)
            sage: a, b = float(sqrt(2)), float(sqrt(3)); p.add_constraint(a*x[0] + b*x[1] == 6.0)
            sage: p.add_constraint(3.0*a*x[0] + 3.0*b*x[1] == 18.0); p.set_objective(x[1])
            sage: abs(p.solve() - 6/b) < 1e-14, p.get_values(x[0])
            (True, 0.0)
            sage: p = MixedIntegerLinearProgram(solver='PPL'); n = p.new_variable(integer=True)
            sage: p.add_constraint(0.1*n[0] <= 0.7 - 0.4); p.set_objective(n[0]); p.solve()
            2

        HiGHS's own tolerance on rows of integer variables is absolute::

            sage: def largest(a, b):
            ....:     p = MixedIntegerLinearProgram(solver='HiGHS'); x = p.new_variable(integer=True)[0]
            ....:     p.set_max(x, 5); p.set_objective(x); p.add_constraint(a*x <= b); return p.solve()
            sage: largest(2e-9, 0), largest(2e-7, 0)
            (5.0, 0.0)
        """
        n = len(self._types)
        if self._highs and not n:
            self._values, self._objval = [], 0.0
            return self._objval
        obj = self._obj or LinearFunction({})
        # Vector costs retain their input ring until the backend needs
        # denominators. Only submitted, nonzero columns participate.
        ring = self._vector_cost_ring
        if ring is not None and not ring.is_exact() and any(obj._c.values()):
            kind = ("sage.rings.real_double_element_gsl.RealDoubleElement_gsl"
                    if ring is _sa().RDF else "sage.rings.real_mpfr.RealNumber")
            raise AttributeError("'%s' object has no attribute 'denominator'" % kind)
        # An infinite side that is left here (GLPK) can't be met; other
        # numbers without an exact value are refused, before any is read.
        name = "HiGHS" if self._highs else "GLPK"
        for _, f, l, h in self._rows:
            if any(map(_infinite, f._c.values())) or l != l or h != h:
                raise MIPSolverException("%s: a constraint has an infinite coefficient or a NaN" % name)
            if _infinite(l) or _infinite(h):
                raise MIPSolverException("%s: Problem has no feasible solution" % name)
        if any(map(_infinite, obj._c.values())):
            raise MIPSolverException("%s: Solver run failed" % name)
        sign = _F(1) if self._max else _F(-1)
        c = [sign * _read(obj._c.get(i, 0)) for i in range(n)]
        rows = [([_read(f._c.get(i, 0)) for i in range(n)], None if lo is None else _read(lo), None if hi is None else _read(hi)) for _, f, lo, hi in self._rows]
        lo = [None if b is None else _read_bound(b) for b in self._lo]
        hi = [None if b is None else _read_bound(b) for b in self._hi]
        ints = [i for i, t in enumerate(self._types) if t != "real"]
        # The sizes of the bounds that are doubles, and for the rows with
        # doubles that of their constant (None: all exact), for the slack of
        # _lp_doubles. PPL has the rational rows it shows, no doubles.
        def size(b):
            return abs(_frac(b)) if isinstance(b, float) else None
        sizes = _Sizes(
            [abs(_frac(f._k)) if any(isinstance(b, float) for b in (f._k, l, h, *f._c.values())) else None
             for _, f, l, h in self._rows], [size(b) for b in self._lo], [size(b) for b in self._hi])
        if not self._ppl:
            self._whole_bounds(lo, hi, ints, sizes)
        # (a double as given, not as _read, divided as HiGHS does)
        if self._highs:
            quotients = {}
            for r, (_, f, l, h) in enumerate(self._rows):
                a = [abs(float(v)) for v in f._c.values() if v]
                if sizes.rows[r] is not None and len(a) == 1:
                    quotients[r] = [None if b is None else _F(float(b) / a[0]) for b in (l, h)]
            _presolve(rows, lo, hi, ints, sizes, quotients)
        work = _Work()
        try:
            best = _branch_and_bound(c, rows, lo, hi, ints, solver=self._solver, sizes=sizes, work=work)
        except _Unbounded:
            if self._highs:
                # An unbounded relaxation does not prove integer feasibility:
                # look for any integer point (zero objective).
                status = "unbounded"
                if ints:
                    point = _branch_and_bound([_F(0)] * n, rows, lo, hi, ints, sizes=sizes, work=work)
                    status = "infeasible" if point is None else "unbounded or infeasible"
                raise MIPSolverException("HiGHS: Problem is " + status) from None
            if self._ppl:
                # Over the rationals an unbounded relaxation with an integer
                # point is an unbounded program.
                status = "Solution is unbounded"
                if ints and _branch_and_bound([_F(0)] * n, rows, lo, hi, ints, solver="ppl", sizes=sizes, work=work) is None:
                    status = "There is no feasible solution"
                raise MIPSolverException("PPL : " + status) from None
            raise MIPSolverException("GLPK: The LP (relaxation) problem has no dual feasible solution") from None
        if best is None:
            if self._highs:
                raise MIPSolverException("HiGHS: Problem is infeasible")
            if self._ppl:
                raise MIPSolverException("PPL : There is no feasible solution")
            raise MIPSolverException("GLPK: Problem has no feasible solution")
        val, x = best
        self._values = x
        self._objval = float(obj._k) if _infinite(obj._k) else _number(sign * val + _read(obj._k), self._ppl)
        return self._objval

    def _whole_bounds(self, lo, hi, integral, sizes):
        """Round the bounds of integer variables that are doubles inward: the
        noise of doubles of this size (see _NOISE) would let n be 10^14 for
        n <= 99999999999999.75. HiGHS adds its tolerance first; GLPK's bounds
        hold as they are."""
        for i in integral:
            l, u = (None if b is None else _frac(b) for b in (self._lo[i], self._hi[i]))
            if self._highs:
                l, u = _integer_bounds(l, None, _F(1), _INT_TOL)[0], _integer_bounds(None, u, _F(1), _INT_TOL)[1]
            if sizes.lo[i] is not None:
                lo[i], sizes.lo[i] = -(-l // 1), None
            if sizes.hi[i] is not None:
                hi[i], sizes.hi[i] = u // 1, None

    def get_objective_value(self):
        """The optimal value found by the last solve().

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(nonnegative=True)
            sage: p.add_constraint(x[0] <= 2); p.set_objective(x[0]); p.solve(); p.get_objective_value()
            2.0
            2.0
        """
        if self._ppl and self._values is None:
            raise AttributeError("'NoneType' object has no attribute 'optimal_value'")
        return self._objval

    def get_values(self, *lists, convert=None, tolerance=None):
        """The values of variables in the last solution: a number for a
        variable, a dict for a MIPVariable, a list for a list.

        With convert=ZZ or bool, integers or booleans, for values within
        tolerance of one; with convert=True, integers for the integer and
        binary variables only.

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); x = p.new_variable(binary=True)
            sage: p.add_constraint(x[0] + x[1] <= 1); p.set_objective(x[0] + 2*x[1]); p.solve()
            2.0
            sage: p.get_values(x), p.get_values(x, convert=bool, tolerance=1e-3)
            ({0: 0.0, 1: 1.0}, {0: False, 1: True})
            sage: p.get_values(x[1], convert=True, tolerance=1e-3)
            1
        """
        ZZ = _sa().ZZ
        if tolerance is not None:
            if convert is None:
                raise TypeError("cannot use tolerance if convert is None")
            if self._ppl:
                if tolerance < 0:
                    raise ValueError("for an exact base_ring, tolerance must be nonnegative")
            elif not tolerance > 0:
                raise ValueError("for an inexact base_ring, tolerance must be positive")
        if not (convert is None or convert is ZZ or convert is bool or convert is True):
            raise ValueError("convert should be one of None, ZZ, boolean, True")

        def conv(o, i):
            if self._values is None:
                raise MIPSolverException("the program has not been solved")
            if i >= len(self._values):
                if self._ppl:
                    raise MIPSolverException("the program has not been solved since %s was added" % o)
                value = _F(0)
            else:
                value = self._values[i]
            v = _number(value, self._ppl)
            if convert is None:
                return v
            if convert is True and self._types[i] == "real":
                return v if self._ppl else _sa().RDF(v)
            if tolerance is None:
                raise TypeError("for converting to integers, a tolerance must be provided")
            exact = _frac(v)
            n = round(exact)
            try:
                far = abs(exact - n) > _frac(tolerance)
            except (TypeError, ValueError, OverflowError):  # infinity, or a symbolic constant
                far = bool(abs(v - n) > tolerance)
            if far:
                raise RuntimeError("variable %s exceeds integrality tolerance %s" % (o, tolerance))
            if convert is not bool:
                return _sa().Integer(n)
            if n not in (0, 1):
                raise RuntimeError("variable %s is %s but should be 0 or 1" % (o, n))
            return bool(n)

        def val(o):
            if isinstance(o, MIPVariable):
                if o._p is not self:
                    raise ValueError("Variable %s is a variable from a different problem" % o)
                return {k: val(v) for k, v in o.items()}
            if isinstance(o, list):
                return [val(v) for v in o]
            hash(o)
            try:
                i = self._index(o)
            except KeyError:
                raise TypeError("Not a MIPVariable: %r" % (o,)) from None
            return conv(o, i)

        out = [val(o) for o in lists]
        return out[0] if len(out) == 1 else out

    def get_backend(self):
        """The backend (here the program itself: an exact simplex method with
        branch and bound).

        EXAMPLES::

            sage: p = MixedIntegerLinearProgram(); p.get_backend() is p  # sagebrush only
            True
        """
        return self


# ------------------------------------------------------------------ solver

_GLPK_INT_TOL = _F(1, 100000)
_GLPK_PRIMAL_TOL = _F(1, 10000000)

# Measured at the HiGHS presolve boundary. Integer bounds round inward
# outside 1e-8, even when the LP would accept the residual.
_INT_TOL = _F(1e-8)
_PRIMAL_TOL = _F(1e-7)


# The slack of a row or bound with doubles, relative to the size of its
# numbers: the noise of a few operations, as in _simple. The solvers document
# such a tolerance on primal feasibility: GLPK 4.52 Reference Manual (draft,
# July 2013), page 43, tol_bnd, 1e-7; for HiGHS, SciPy's manual, linprog with
# method='highs', primal_feasibility_tolerance, 1e-07. This one is far
# smaller: with 1e-9 bounds would meet that GLPK keeps apart (2/3 and the
# same rounded to 30 bits).
_NOISE = _F(1, 2**48)


class _Sizes:
    """The sizes of the numbers in the rows (their constants; a term and a
    side of the row count for themselves) and in the bounds with doubles; None
    where all are exact."""

    def __init__(self, rows, lo, hi):
        self.rows, self.lo, self.hi = rows, lo, hi


def _noise(size, side=0):
    return 0 if size is None else (size + abs(side or 0)) * _NOISE


def _integer_bounds(lower, upper, step, tol, keep=(0, 0)):
    """Restrict a row to multiples of step, allowing for input roundoff. A
    side stays as it is if its own noise (keep) is above the tolerance: then
    _lp_doubles decides, and the other side is not touched by it."""
    def floor_bound(b):
        # HiGHS adds the tolerance in double precision. In particular
        # (1 - 1e-8) + 1e-8 rounds back to 1 at the inclusive boundary.
        # An exact b counts as it is, not as its double: float(10^9/3) is
        # below 10^9/3, and beyond 2^53 a double can be above b by one.
        # (as a plain fraction: a Rational's // doesn't round down)
        b, f = _F(b), float(b)
        shifted = b if abs(_F(f) - b) > tol else max(b, _F(f + float(tol)))
        return (shifted // step) * step

    if lower is not None and keep[0] <= tol:
        lower = -floor_bound(-lower)
    if upper is not None and keep[1] <= tol:
        upper = floor_bound(upper)
    if lower is not None and upper is not None and lower > upper + sum(keep):
        raise MIPSolverException("HiGHS: Problem is infeasible")
    return lower, upper


def _activity(a, cols, lo, hi, lower):
    """Minimum or maximum attainable row activity over the column box."""
    total = _F(0)
    for i in cols:
        b = lo[i] if (a[i] > 0) == lower else hi[i]
        if b is None:
            return None
        total += a[i] * b
    return total


def _implied(a, cols, bound, lo, hi, lower):
    """Does this side of an integer row hold throughout the variable box?"""
    if bound is None:
        return True
    total = _activity(a, cols, lo, hi, lower)
    if total is None:
        return False
    residual = bound - total if lower else total - bound
    return float(residual) <= float(_INT_TOL)


def _presolve(rows, lo, hi, ints, sizes, quotients):
    """Apply tolerances to the working copy, keeping simplex pivots exact.
    They are absolute, as Sage's answers with HiGHS show (2e-9*x <= 0 holds
    for x = 5); a side whose doubles are less exact than that is left to
    _lp_doubles (sizes is kept up to date). quotients: r -> the sides of the row r divided by the absolute
    value of its only coefficient, divided in doubles, as exact numbers."""
    integral = set(ints)
    for i in range(len(lo)):
        if i in integral:
            keep = _noise(sizes.lo[i]), _noise(sizes.hi[i])
            lo[i], hi[i] = _integer_bounds(lo[i], hi[i], _F(1), _INT_TOL, keep)
            sizes.lo[i], sizes.hi[i] = (None if k <= _INT_TOL else b for k, b in zip(keep, (sizes.lo[i], sizes.hi[i])))
        elif lo[i] is not None and hi[i] is not None and 0 < lo[i] - hi[i] <= _PRIMAL_TOL:
            hi[i] = lo[i]
    # Substitute fixed real columns before testing the integer lattice.
    # Keep the first equality if later ones differ only by roundoff.
    for r, (a, lower, upper) in enumerate(rows):
        if lower is None or lower != upper:
            continue
        cols = [i for i, c in enumerate(a) if c]
        if len(cols) == 1 and cols[0] not in integral:
            i = cols[0]
            if lo[i] is None or lo[i] != hi[i]:
                value = lower / a[i]
                size = None if sizes.rows[r] is None else (sizes.rows[r] + abs(lower)) / abs(a[i])
                tol = _PRIMAL_TOL / max(1, abs(a[i]))
                if (lo[i] is not None and value < lo[i] - tol) or (hi[i] is not None and value > hi[i] + tol):
                    if _noise(size) + _noise(sizes.lo[i]) + _noise(sizes.hi[i]) > tol:
                        continue  # (too large for this tolerance: _lp_doubles decides)
                    raise MIPSolverException("HiGHS: Problem is infeasible")
                lo[i] = hi[i] = value
                sizes.lo[i] = sizes.hi[i] = size
    fixed = [i for i in range(len(lo)) if lo[i] is not None and lo[i] == hi[i]]
    for r, (a, lower, upper) in enumerate(rows):
        for i in fixed:
            if a[i]:
                offset = a[i] * lo[i]
                if sizes.rows[r] is not None or sizes.lo[i] is not None:
                    sizes.rows[r] = (sizes.rows[r] or 0) + abs(offset)
                lower = None if lower is None else lower - offset
                upper = None if upper is None else upper - offset
                a[i] = _F(0)
        rows[r] = a, lower, upper
        cols = [i for i, c in enumerate(a) if c]
        if not cols:
            tol = _INT_TOL if ints else _PRIMAL_TOL
            if (lower is not None and lower > max(tol, _noise(sizes.rows[r], lower))) or (
                    upper is not None and upper < -max(tol, _noise(sizes.rows[r], upper))):
                raise MIPSolverException("HiGHS: Problem is infeasible")
            rows[r] = a, None, None
        elif all(i in integral for i in cols):
            # Even a very small coefficient can matter on a wide domain.
            if (_implied(a, cols, lower, lo, hi, True)
                    and _implied(a, cols, upper, lo, hi, False)):
                rows[r] = a, None, None
                continue
            # Integer combinations of rational coefficients are multiples
            # of gcd(numerators)/lcm(denominators). This also rejects e.g.
            # 2*x - 2*y == 1 before an unbounded relaxation can branch.
            num, den = 0, 1
            for i in cols:
                num = gcd(num, a[i].numerator)
                den = lcm(den, a[i].denominator)
            # A singleton also needs to pass the tolerance after division
            # by its coefficient. Multiple columns use the row residual.
            step = _F(num, den)
            scale = min(1, step) if len(cols) == 1 else 1
            tol = scale * _INT_TOL
            keep = _noise(sizes.rows[r], lower), _noise(sizes.rows[r], upper)
            if r in quotients:
                # What is compared with the tolerance is the quotient of the
                # doubles as given: Sage finds no x with 0.1*x == 3*0.1 + 1e-9,
                # but x = 3 for the double 0.300000001, a last bit smaller.
                lower, upper = _integer_bounds(*quotients[r], _F(1), tol / step, [k / step for k in keep])
                lower, upper = (None if b is None else b * step for b in (lower, upper))
            else:
                lower, upper = _integer_bounds(lower, upper, step, tol, keep)
            rows[r] = a, lower, upper

        if len(cols) == 1:
            # Intersect singleton rows before checking the remaining row
            # activities. Bounds can just cross even when both came from rows.
            i = cols[0]
            if a[i] < 0:
                lower, upper = upper, lower
            def size(b):
                return None if sizes.rows[r] is None else (sizes.rows[r] + abs(b)) / abs(a[i])
            if lower is not None and (lo[i] is None or lower / a[i] > lo[i]):
                lo[i], sizes.lo[i] = lower / a[i], size(lower)
            if upper is not None and (hi[i] is None or upper / a[i] < hi[i]):
                hi[i], sizes.hi[i] = upper / a[i], size(upper)
            rows[r] = a, None, None
            if (i not in integral and lo[i] is not None and hi[i] is not None
                    and 0 < lo[i] - hi[i] <= _PRIMAL_TOL / max(1, abs(a[i]))):
                lo[i] = hi[i]

    # A mixed row can just miss the attainable interval at a corner of
    # the box. Snap only the conflicting side, without relaxing the optimum
    # of a feasible row or the exact simplex's pivot tests.
    for r, (a, lower, upper) in enumerate(rows):
        if lower is None and upper is None:
            continue
        cols = [i for i, c in enumerate(a) if c]
        if all(i in integral for i in cols):
            continue
        tol = _INT_TOL if ints else _PRIMAL_TOL
        if lower is not None:
            largest = _activity(a, cols, lo, hi, False)
            if largest is not None and 0 < lower - largest <= tol:
                lower = largest
        if upper is not None:
            smallest = _activity(a, cols, lo, hi, True)
            if smallest is not None and 0 < smallest - upper <= tol:
                upper = smallest
        rows[r] = a, lower, upper


def _round_relaxation(x, frac, rows, lo, hi, glpk_costs=None):
    """Accept a near-integer mixed solution only if every row still holds."""
    tol = _GLPK_INT_TOL if glpk_costs else _INT_TOL
    rounded = list(x)
    for i in frac:
        rounded[i] = _F(round(x[i]))
        if abs(x[i] - rounded[i]) > tol:
            return None
        if (lo[i] is not None and rounded[i] < lo[i]) or (hi[i] is not None and rounded[i] > hi[i]):
            return None
    for a, lower, upper in rows:
        activity = sum(c * v for c, v in zip(a, rounded) if c)
        residual = max(lower - activity if lower is not None else 0,
                       activity - upper if upper is not None else 0)
        if residual <= 0:
            continue
        row_tol = tol
        if glpk_costs:
            # Only roundoff may be forgiven: GLPK's own integer tolerance can
            # accept a selection that breaks the row, depending on its basis.
            scale = max(abs(c) for c in a)
            size = sum(abs(c * v) for c, v in zip(a, rounded) if c)
            row_tol = max(_GLPK_PRIMAL_TOL * min(1, scale), size * _F(1, 2**50))
        if residual > row_tol:
            return None
    return rounded


def _step(a, ints):
    """The largest number of which a.x is a multiple for all x with integers
    at the places ints, 0 if there is none."""
    cols = [i for i, v in enumerate(a) if v]
    if not set(cols) <= set(ints):
        return _F(0)
    return _F(gcd(*(a[i].numerator for i in cols)), lcm(*(a[i].denominator for i in cols)))


def _whole_sides(rows, ints, sizes, solver):
    """The rows with their sides rounded inward to values that a.x has for
    integers x: 2*v + 2*w >= 5 is 2*v + 2*w >= 6. If the solver's tolerance
    or the noise of doubles lets the next value outward count, it is the side.
    None if a row has no value between its sides: no integers x meet it.

    EXAMPLES::

        sage: from _sage_milp import _whole_sides; from fractions import Fraction as F  # sagebrush only
        sage: two = [F(int(2)), F(int(2))]  # sagebrush only
        sage: [tuple(map(str, r[1:])) for r in _whole_sides([(two, F(int(5)), F(int(9)))], [0, 1], [None], "ppl")]  # sagebrush only
        [('6', '8')]
        sage: _whole_sides([(two, F(int(5)), F(int(5)))], [0, 1], [None], "ppl")  # sagebrush only
        sage: near = F(int(6)) + F(int(1), int(10)^12); [tuple(map(str, r[1:])) for r in _whole_sides([(two, near, near)], [0, 1], [None], "glpk")]  # sagebrush only
        [('6', '6')]
    """
    out = []
    for (a, lower, upper), size in zip(rows, sizes):
        step = _step(a, ints)
        if step:
            tol = 0 if solver == "ppl" else _INT_TOL if solver == "highs" else _GLPK_PRIMAL_TOL * min(1, max(map(abs, a)))

            def whole(b):
                b = _F(b)       # (a Rational's // doesn't round down)
                below, slack = b // step * step, max(tol, _noise(size, b))
                return b if below == b or slack >= step else below + step if below + step - b <= slack else below
            sides = None if lower is None else -whole(-lower), None if upper is None else whole(upper)
            if None not in sides and sides[0] > sides[1]:
                # (the sides as given can cross, too, by the noise of doubles)
                first = -(_F(-lower + max(tol, _noise(size, lower))) // step)
                if first > _F(upper + max(tol, _noise(size, upper))) // step:
                    return None
                sides = lower, upper
            lower, upper = sides
        out.append((a, lower, upper))
    return out


def _on_integers(heavy, real):
    """What rows (weight, integer coefficients) say on the other variables
    than real: these are eliminated, by the heaviest rows that have them. The
    result is a help and not needed, so a row whose numbers grow long is left
    out: k steps can make them k times as long as they were.

    EXAMPLES::

        sage: from _sage_milp import _on_integers  # sagebrush only
        sage: _on_integers([(int(9), [int(2), int(4), int(1)]), (int(5), [int(0), int(2), int(1)])], [2])  # sagebrush only
        [(5, [-1, -1, 0])]
    """
    def length(a):
        return max(v.bit_length() for v in a)
    most = 200 + 2 * max([0] + [length(a) for _, a in heavy])
    heavy, real = list(heavy), set(real)
    while real:
        # the variable in the fewest rows first: each of them gets a multiple
        # of the pivot's row, and so its other variables
        count = {i: sum(1 for _, a in heavy if a[i]) for i in real}
        i = min(real, key=lambda j: (count[j], j))
        real.remove(i)
        if not count[i]:
            continue
        at = min((r for r, (_, a) in enumerate(heavy) if a[i]),
                 key=lambda r: (-heavy[r][0], length(heavy[r][1]), sum(map(bool, heavy[r][1])), r))
        f, a = heavy.pop(at)
        rows = []
        for f2, a2 in heavy:
            if a2[i]:
                g = gcd(a[i], a2[i])
                p, q = a[i] // g, a2[i] // g
                a2 = [v * p - w * q for v, w in zip(a2, a)]
                g = gcd(*a2)
                if not g:
                    continue
                f2, a2 = min(f, f2), [v // g for v in a2]
                if length(a2) > most:
                    continue
            rows.append((f2, a2))
        heavy = rows
    return heavy


def _integer_forms(c, rows, lo, hi, ints, x, work=None):
    """Forms f_1, ..., f_k with integer coefficients, for the variables in
    ints, that are integers together exactly where these variables are, and
    for each the bounds of f.z that an optimal integer point z needs to be
    looked for in, x being an optimal point of the relaxation.

    The forms are those of an LLL-reduced basis of the lattice of the columns
    (Krishnamoorthy and Pataki, Column basis reduction and decomposable
    knapsack problems, Discrete Optimization 6 (2009)): the rows leave few
    values to the last ones, as to v + w in 2*v + 2*w >= 5, where v and w
    themselves have infinitely many. Equations weigh most, then the rows that
    hold with equality at all optimal points of the relaxation, both without
    the real variables, then rows with few values between their two sides, so
    the last forms are those that these rows fix. (The bounds hold for any
    basis.)

    The bounds are those of Cook, Gerards, Schrijver and Tardos, Sensitivity
    theorems in integer linear programming, Mathematical Programming 34
    (1986): let D bound the subdeterminants of the rows, made integral, with N
    variables. Take the cone of the u with a.u >= 0 for the rows a with a.x >=
    a.z, and a.u <= 0 for the others. x - z is in it, so it is a sum of at most
    N terms t*u, t >= 0, u integral with entries up to D. z plus floor(t)*u
    keeps every row, is not worse than z, and is within N*D of x. So the
    search ends, with an optimum or the proof that there is no integer point.

    EXAMPLES::

        sage: from _sage_milp import _integer_forms; from fractions import Fraction as F  # sagebrush only
        sage: x = [F(int(5), int(2)), F(int(0))]; two = [F(int(2)), F(int(2))]  # sagebrush only
        sage: f, b = _integer_forms(two, [(two, F(int(5)), None)], [None]*2, [None]*2, [0, 1], x)  # sagebrush only
        sage: [abs(int(t)) for t in f[1]], [int(t) for t in b[0]]  # sagebrush only
        ([1, 1], [0, 0])
    """
    n, k = len(x), len(ints)
    real = sorted(set(range(n)) - set(ints))
    whole, fixed = [], []
    face = rows + [(c, sum(v * w for v, w in zip(c, x)), None)]

    def slack(r, y):
        a, b, s = r
        return s * (b - sum(v * w for v, w in zip(a, y) if v))
    held = []           # the sides s*a.y <= s*b that hold with equality at x
    for a, l, h in rows + [([_F(j == i) for j in range(n)], lo[i], hi[i]) for i in range(n)]:
        if l is None and h is None:
            continue
        den = lcm(*(v.denominator for v in a))
        z = [int(v * den) for v in a]
        g = gcd(*z)
        if g:
            # (h can be below l by the noise of doubles)
            few = 0 if l is None or h is None else 2**10 // (1 + int(max(0, h - l) * den / g))
            if few and h <= l:
                few = 2**11
            elif any(b is not None and not slack((a, b, 1), x) for b in (l, h)):
                held.append((len(whole), (a, l, -1) if l is not None and not slack((a, l, -1), x) else (a, h, 1)))
            whole.append([v // g for v in z])
            fixed.append(few)
    # those that do at all optimal points: no such point gives them any slack
    # together (at most 1 is asked for, so there is always a largest)
    while held:
        a = [-sum(s * a[i] for _, (a, _, s) in held) for i in range(n)]
        b = -sum(s * b for _, (_, b, s) in held)
        val, y = _lp(a, face + [(a, None, b + 1)], lo, hi, work)
        if val == b:
            for r, _ in held:
                fixed[r] = 2**10
            break
        held = [r for r in held if val is not None and not slack(r[1], y)]
    ZZ, matrix = _sa().ZZ, _sa().matrix
    # what the rows with few values say on the integer variables alone
    light = [a for a, f in zip(whole, fixed) if not f or any(a[i] for i in real)]
    heavy = sorted(((f, a) for a, f in zip(whole, fixed) if f), key=lambda r: -r[0])
    heavy = _on_integers(heavy, real)
    # (the weights put the columns that sum to 0 first)
    weight = 2**(k + 10) * max([1] + [abs(v) for a in light + [a for _, a in heavy] for v in a])
    weights = [weight] * len(light) + [weight * (weight if f == 2**11 else f) for f, _ in heavy]
    basis = matrix(ZZ, [[ZZ(w * a[i]) for w, a in zip(weights, light + [a for _, a in heavy])] + [ZZ(int(j == i)) for j in ints] for i in ints]).LLL()
    U = [[int(v) for v in r[len(weights):]] for r in basis.rows()]      # ints = y*U
    inverse = matrix(ZZ, [[ZZ(v) for v in r] for r in U]).inverse()
    forms = []
    for j in range(k):
        f = [_F(0)] * n
        for i, row in zip(ints, inverse.rows()):
            f[i] = _F(int(row[j]))
        forms.append(f)
    columns = [[sum(u * a[i] for u, i in zip(r, ints) if u) for a in whole] for r in U]
    free = [not any(column) for column in columns]     # (y_j is in no row: 0 will do)
    columns = [column for column in columns if any(column)] + [[a[i] for a in whole] for i in real]
    size = 1
    for q in sorted((sum(v * v for v in row) for row in zip(*columns)), reverse=True)[:len(columns)]:
        size *= max(1, q)
    far = len(columns) * (_isqrt(size) + 1)            # (N times Hadamard's bound)
    box = []
    for f, skip in zip(forms, free):
        y = _F(sum(v * w for v, w in zip(f, x) if v))
        box.append((_F(0), _F(0)) if skip else (_F(-((far - y) // 1)), _F((y + far) // 1)))
    return forms, box


def _branch_and_bound(c, rows, lo, hi, ints, solver="highs", sizes=None, work=None):
    """Maximize c.x subject to the rows (a, lower, upper) and the bounds,
    x_i integral for i in ints: (value, x) or None if infeasible. Rows and
    bounds with doubles (sizes) hold up to the noise of doubles.

    Branching on variables without bounds need not end (2*v + 2*w >= 5 holds
    with v = 5/2 - w for every w). So if there are such variables, or some
    with very many values, a second search, which ends, joins the first after
    a while and has every third turn: it branches on the forms of
    _integer_forms. Either is complete when it has no node left."""
    best = None
    work = work or _Work()
    glpk_costs = {i: c[i] for i in ints} if solver == "glpk" else None
    if sizes is None:
        sizes = _Sizes([None] * len(rows), [None] * len(lo), [None] * len(hi))
    # the values of the objective are multiples of step, if that isn't 0; near:
    # what rounding to integers within the solver's tolerance can add
    step = _step(c, ints)
    near = 0 if solver == "ppl" else sum(map(abs, c)) * (_GLPK_INT_TOL if solver == "glpk" else _INT_TOL)

    def beaten(val):
        """No integer point whose relaxation has this value is better than best."""
        return best is not None and (val <= best[0] or bool(step) and _F(val + near) // step * step <= best[0])
    # a search: its open nodes, its rows, its forms (None: the variables) and
    # their box. A node: the bounds of the variables with their sizes, and
    # those of the forms. The first search goes into the depth. The second is
    # a heap: the node with the best bound comes first, of equal ones one near
    # the optimum of the relaxation (by powers of 2), of these the deepest.
    root = list(lo), list(hi), sizes.lo, sizes.hi, {}
    searches = [([root], rows, None, None)]
    start = 100 if any(lo[i] is None or hi[i] is None or hi[i] - lo[i] > 100 for i in ints) else None
    nodes = 0
    while all(search[0] for search in searches):
        nodes += 1
        if nodes == start:
            whole = _whole_sides(rows, ints, sizes.rows, solver)
            if whole is None:
                break
            val, x = _lp(c, whole, lo, hi, work)
            if val is None:
                val, x = _lp_doubles(c, whole, lo, hi, sizes, work)
            if val is None:
                break
            searches.append(([(-val, 0, 0, 0, root)], whole, *_integer_forms(c, whole, lo, hi, ints, x, work)))
        stack, held, forms, box = searches[-1 if nodes % 3 == 0 else 0]
        if forms is None:
            l, h, sl, sh, cut = stack.pop()
        else:
            bound, _, depth, _, (l, h, sl, sh, cut) = _heappop(stack)
            if beaten(-bound):
                continue
        val, x = _lp_doubles(c, held + [(forms[j], *b) for j, b in cut.items()], l, h,
                             _Sizes(sizes.rows + [None] * len(cut), sl, sh), work)
        if val is None or beaten(val):
            continue
        frac = [i for i in ints if x[i].denominator != 1]
        if not frac:
            best = (val, x)
            continue
        rounded = None
        if solver == "highs" and len(ints) < len(c):
            rounded = _round_relaxation(x, frac, held, l, h)
        elif solver == "glpk":
            rounded = _round_relaxation(x, frac, held, l, h, glpk_costs)
        if rounded is not None:
            value = sum(ci * xi for ci, xi in zip(c, rounded))
            if best is None or value > best[0]:
                best = (value, rounded)
            if value >= val:
                continue
            # Rounding lowered the objective, so this node may still hold
            # a better integer point: search on.
        if forms is not None:
            # the last form (the one with the fewest values) that isn't whole
            y = [sum(v * w for v, w in zip(f, x) if v) for f in forms]
            j = max(j for j, v in enumerate(y) if v.denominator != 1)
            fl = y[j].numerator // y[j].denominator
            (least, most), (low, high) = box[j], cut.get(j, (None, None))
            sides = []
            if fl >= least:
                sides.append((y[j] - fl, {**cut, j: (low, min(_F(fl), most))}))
            if fl + 1 <= most:
                sides.append((fl + 1 - y[j], {**cut, j: (max(_F(fl + 1), least), high)}))
            away = int(max(abs(v - sum(b) / 2) for v, b in zip(y, box))).bit_length()
            for i, (_, b) in enumerate(sorted(sides, key=lambda side: side[0])):
                _heappush(stack, (-val, away, depth - 1, 2 * nodes + i, (l, h, sl, sh, b)))
            continue
        # branch on the most fractional variable
        i = max(frac, key=lambda j: min(x[j] - (x[j].numerator // x[j].denominator), (x[j].numerator // x[j].denominator) + 1 - x[j]))
        fl = x[i].numerator // x[i].denominator
        # (the new bounds are exact)
        l1, h1, sh1 = list(l), list(h), list(sh)
        h1[i], sh1[i] = _F(fl), None
        l2, h2, sl2 = list(l), list(h), list(sl)
        l2[i], sl2[i] = _F(fl + 1), None
        # explore the side closer to the relaxation first (pushed last)
        if x[i] - fl >= _F(1, 2):
            stack.append((l1, h1, sl, sh1, cut))
            stack.append((l2, h2, sl2, sh, cut))
        else:
            stack.append((l2, h2, sl2, sh, cut))
            stack.append((l1, h1, sl, sh1, cut))
    return best


class _Unbounded(Exception):
    pass


def _sides(rows, lo, hi, sizes, x, known):
    """The sides s*a.x <= s*b of all rows and bounds as (a, b, s, a', b', is it
    double), a' and b' with the slack: 2^-48 of each term and of b. (Where the
    sign of x_j is not known the term's size is taken at the point x.)"""
    n, out = len(x), []
    for i in range(n):
        a = [_F(j == i) for j in range(n)]
        for b, s, size in ((lo[i], -1, sizes.lo[i]), (hi[i], 1, sizes.hi[i])):
            if b is not None:
                out.append((a, b, s, a, b + s * _noise(size), size is not None))
    sign = [0 if not known else 1 if lo[j] is not None and lo[j] >= 0 else -1 if hi[j] is not None and hi[j] <= 0 else 0
            for j in range(n)]
    for (a, l, u), size in zip(rows, sizes.rows):
        rest = 0 if size is None else size + sum(abs(v * w) for v, w, t in zip(a, x, sign) if not t)
        for b, s in ((l, -1), (u, 1)):
            if b is not None:
                a2 = a if size is None else [v - s * t * _noise(abs(v)) if v else v for v, t in zip(a, sign)]
                out.append((a, b, s, a2, b + s * _noise(None if size is None else rest, b), size is not None))
    return sorted(out, key=lambda side: side[5])


def _vertex(tight, x):
    """The point where the sides (a, b, is it double) meet, x where they leave
    it open, and whether one was left out: a multiple or sum of those before
    it, but for the noise of doubles."""
    n, pivots, repeated = len(x), [], False
    for v, double in dict((tuple(a) + (b,), double) for a, b, double in tight).items():
        size = [abs(t) for t in v]
        for w, k, d in pivots:
            f = v[k]
            if f:
                v = [t - f * u for t, u in zip(v, w)]
                size = [t + abs(f * u) for t, u in zip(size, w)]
                double = double or d
        if double:
            repeated = repeated or all(abs(t) <= z / 2**40 for t, z in zip(v[:n], size))
            v = [t if abs(t) > z / 2**40 else _F(0) for t, z in zip(v[:n], size)] + [v[n]]
        if any(v[:n]):
            k = max(range(n), key=lambda j: abs(v[j]))
            pivots.append(([t / v[k] for t in v], k, double))
    x = list(x)
    for w, k, _ in reversed(pivots):
        x[k] = w[n] - sum(w[j] * x[j] for j in range(n) if j != k and w[j])
    return x, repeated


def _lp_doubles(c, rows, lo, hi, sizes, work=None):
    """_lp where rows and bounds with doubles hold up to their noise: v and
    v/2 are rounded each for itself, so x <= v and y*(v/2) <= x may miss each
    other at y = 2 by a last bit, and a row and its double times 3.0 may cross
    in one point. The exact answer stands unless there is none or such rows
    make it; then the optimum with the slack of _sides counts, at the point
    where the sides themselves meet that hold it, so x is v, not v and a bit.
    (With integer variables a branch may use the slack.)"""
    work = work or _Work()
    val, x = _lp(c, rows, lo, hi, work)
    if all(s is None for s in sizes.rows + sizes.lo + sizes.hi):
        return val, x

    def dot(a, y):
        return sum(v * w for v, w in zip(a, y) if v)
    if val is not None and not _vertex([(a, b, d) for a, b, _, _, _, d in _sides(rows, lo, hi, sizes, x, True)
                                        if dot(a, x) == b], x)[1]:
        return val, x
    if x is None:
        x = _nearest(rows, lo, hi, work)
    for known in (True, False):
        sides = _sides(rows, lo, hi, sizes, x, known)
        try:
            top, y = _lp(c, [(a, None, b) if s > 0 else (a, b, None) for _, _, s, a, b, _ in sides],
                         [None if b is None else b - _noise(s) for b, s in zip(lo, sizes.lo)],
                         [None if b is None else b + _noise(s) for b, s in zip(hi, sizes.hi)], work)
        except _Unbounded:
            if known:
                continue
            raise
        break
    if top is None:
        return val, x
    tight = [(a, b, d) for a, b, _, a2, b2, d in sides if dot(a2, y) == b2]
    for _ in range(4):
        z = _vertex(tight, y)[0]
        broken = [(a, b, d) for a, b, s, a2, b2, d in sides if s * (dot(a2, z) - b2) > 0]
        if not broken:
            break
        tight = broken + tight
    else:
        z = y
    if val is not None and dot(c, z) - val <= sum(abs(v * w) for v, w in zip(c, z)) / 2**40:
        return val, x
    return dot(c, z), z


class _Work:
    """What the linear programs of one solve() have cost so far, in entries of
    the tableau (a long fraction counts for several), and the kernel that takes
    over from _PATIENCE on: loading it costs more than a small program does.
    Without its files the tableau goes on. (Work is counted, not time, so that
    a program always gives the same answer.)"""

    def __init__(self):
        self.spent, self.side, self.starts = 0, None, {}

    def add(self, entries):
        if self.spent is not None:
            self.spent += entries
            if self.spent > _PATIENCE:
                raise _Slow

    def load(self):
        self.spent = None
        try:
            from _packs import certify_certify as _side
        except (ImportError, RuntimeError):
            return
        self.side = _side

    def exactly(self, c, rows, lo, hi):
        """the kernel's result, or None if it isn't there or has no memory for this program"""
        if self.side is None:
            return None
        # (an earlier branch's basis is a few steps from this one's)
        shape = len(rows), len(c)
        try:
            r = self.side.maximize(c, rows, lo, hi, self.starts.get(shape))
        except (MemoryError, RuntimeError):
            self.side = None
            return None
        if r.status == "optimal":
            self.starts[shape] = r.columns, r.rows
        return r


class _Slow(Exception):
    pass


_PATIENCE = 1000000   # (several times what loading the kernel costs)


def _nearest(rows, lo, hi, work):
    """The point within the bounds that breaks the rows least, in all."""
    n, m = len(lo), len(rows)
    if any(l is not None and h is not None and l > h for l, h in zip(lo, hi)):
        return [l if l is not None else h if h is not None else _F(0) for l, h in zip(lo, hi)]
    # (each row may be off by one variable up and one down)
    off = [[_F((j == i) - (j == m + i)) for j in range(2 * m)] for i in range(m)]
    return _lp([_F(0)] * n + [_F(-1)] * (2 * m), [(list(a) + e, l, u) for (a, l, u), e in zip(rows, off)],
               list(lo) + [_F(0)] * (2 * m), list(hi) + [None] * (2 * m), work)[1][:n]


def _lp(c, rows, lo, hi, work=None):
    """Maximize c.x subject to lower <= a.x <= upper for the rows and
    lo <= x <= hi: (value, x) exactly; if infeasible (None, a point near by,
    or None for _nearest to find); raises _Unbounded if unbounded."""
    n = len(c)
    work = work or _Work()
    r = work.exactly(c, rows, lo, hi)
    if r is not None:
        if r.status == "unbounded":
            raise _Unbounded()
        return (-r.objective, r.x) if r.status == "optimal" else (None, None)
    if any(l is not None and h is not None and l > h for l, h in zip(lo, hi)):
        return None, [l if l is not None else h if h is not None else _F(0) for l, h in zip(lo, hi)]
    # substitute x_j = lo_j + y_j, x_j = hi_j - y_j, or y_j+ - y_j- (free)
    cols = []          # for each x_j: list of (y index, sign), and offset
    m = 0
    for j in range(n):
        if lo[j] is not None:
            cols.append(([(m, 1)], lo[j]))
            m += 1
        elif hi[j] is not None:
            cols.append(([(m, -1)], hi[j]))
            m += 1
        else:
            cols.append(([(m, 1), (m + 1, -1)], _F(0)))
            m += 2
    le, eq = [], []    # rows a.y <= b, a.y == b in y >= 0

    def tr(a):
        y = [_F(0)] * m
        off = _F(0)
        for j, aj in enumerate(a):
            if aj == 0:
                continue
            ys, o = cols[j]
            off += aj * o
            for k, s in ys:
                y[k] += s * aj
        return y, off

    for a, l, u in rows:
        y, off = tr(a)
        if l is not None and u is not None and l == u:
            eq.append((y, l - off))
            continue
        if u is not None:
            le.append((y, u - off))
        if l is not None:
            le.append(([-v for v in y], off - l))
    for j in range(n):
        if lo[j] is not None and hi[j] is not None:
            y = [_F(0)] * m
            y[cols[j][0][0][0]] = _F(1)
            le.append((y, hi[j] - lo[j]))
    cy = [_F(0)] * m
    const = _F(0)
    for j in range(n):
        ys, o = cols[j]
        const += c[j] * o
        for k, s in ys:
            cy[k] += s * c[j]
    try:
        val, y = _simplex(cy, le, eq, m, work)
    except _Slow:
        work.load()
        return _lp(c, rows, lo, hi, work)
    x = []
    for j in range(n):
        ys, o = cols[j]
        x.append(o + sum((s * y[k] for k, s in ys), _F(0)))
    if val is None:
        return None, x
    return val + const, x


def _simplex(c, le, eq, m, work):
    """Maximize c.y, y >= 0, subject to le (a.y <= b) and eq (a.y == b):
    two-phase simplex method with Bland's rule, exact: (value, y), or None
    and the y that breaks the rows least."""
    # rows: a.y + s = b (slack) for le with b >= 0; otherwise -a.y - s' + art = -b
    rows, basis = [], []
    nart = 0
    width = m + len(le)       # y, slacks
    art_cols = []
    for i, (a, b) in enumerate(le):
        row = list(a) + [_F(0)] * len(le)
        row[m + i] = _F(1)
        if b < 0:
            row = [-v for v in row]
            rows.append([row, -b, True])
        else:
            rows.append([row, b, False])
    for a, b in eq:
        row = list(a) + [_F(0)] * len(le)
        if b < 0:
            row, b = [-v for v in row], -b
        rows.append([row, b, True])
    # artificial columns for the rows that need them
    total = width + sum(1 for r in rows if r[2])
    T = []
    k = width
    for i, (r, b, art) in enumerate(rows):
        full = r + [_F(0)] * (total - width)
        if art:
            full[k] = _F(1)
            basis.append(k)
            art_cols.append(k)
            k += 1
        else:
            basis.append(m + i)     # the slack of an le row with b >= 0
        T.append(full + [b])
    nrows = len(T)

    def pivot(pr, pc):
        piv = T[pr][pc]
        T[pr] = [v / piv for v in T[pr]]
        for i in range(nrows):
            if i != pr and T[i][pc] != 0:
                f = T[i][pc]
                Ti, Tp = T[i], T[pr]
                T[i] = [a - f * b for a, b in zip(Ti, Tp)]
                work.add(total * (1 + (f.numerator.bit_length() + f.denominator.bit_length()) // 64))
        basis[pr] = pc

    def run(cost, allowed):
        # maximize cost.x; reduced costs computed from the basis
        while True:
            # z_j - c_j
            cb = [cost[basis[i]] for i in range(nrows)]
            enter = None
            for j in range(total):
                if j not in allowed or j in basis:
                    continue
                zj = sum((cb[i] * T[i][j] for i in range(nrows) if T[i][j] != 0), _F(0))
                work.add(nrows)
                if cost[j] - zj > 0:
                    enter = j
                    break
            if enter is None:
                return True
            best, br = None, None
            for i in range(nrows):
                if T[i][enter] > 0:
                    ratio = T[i][-1] / T[i][enter]
                    if best is None or ratio < best or (ratio == best and basis[i] < basis[br]):
                        best, br = ratio, i
            if br is None:
                raise _Unbounded()
            pivot(br, enter)

    def point():
        y = [_F(0)] * m
        for i in range(nrows):
            if basis[i] is not None and basis[i] < m:
                y[basis[i]] = T[i][-1]
        return y

    allowed = set(range(total))
    if art_cols:
        cost1 = [_F(0)] * total
        for j in art_cols:
            cost1[j] = _F(-1)
        run(cost1, allowed)
        if sum((T[i][-1] for i in range(nrows) if basis[i] in art_cols), _F(0)) != 0:
            return None, point()
        # drive the artificials out of the basis
        for i in range(nrows):
            if basis[i] in art_cols:
                for j in range(width):
                    if T[i][j] != 0:
                        pivot(i, j)
                        break
        allowed = set(range(width))
    cost2 = list(c) + [_F(0)] * (total - m)
    run(cost2, allowed)
    y = point()
    return sum((ci * yi for ci, yi in zip(c, y)), _F(0)), y
