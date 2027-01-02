"""Matrices over ZZ and QQ as in Sage: matrix(ZZ, rows), arithmetic,
determinants, echelon and Hermite forms, characteristic polynomials,
kernels, solving, elementary divisors, Smith form and LLL, printed as Sage
prints them.  The exact linear algebra is the Rust engine's (sagebrush.linalg:
multimodular and p-adic, certified; sagebrush.nf for the lattice algorithms).
Dense; entries are Python ints or Sage Rationals."""

import cmath as _cmath
import functools as _ft
import math as _math
import operator as _operator
import sys as _sys
from fractions import Fraction as _F


def _is_symbolic_function(v):
    """Whether v is a callable expression f(x) = ... (_sage_lang's
    SymbolicFunction, whose type shows as Sage's Expression)."""
    import _sage_lang
    return isinstance(v, _sage_lang.SymbolicFunction)


def _call_of(M):
    """The first entry of the matrix M when it is a callable expression (all are then, with its arguments), else None."""
    e = M._rows[0][0] if M._rows and M._rows[0] else None
    return e if _is_symbolic_function(e) else None


def _uncalled(M):
    """The matrix M of callable expressions, of their expressions."""
    return M if _call_of(M) is None else Matrix(M._base, [[_plain(e) for e in r] for r in M._rows], M.ncols())


def _common_arguments(calls):
    """The arguments of a matrix with these entries or blocks: those of the first that has all of them, else all joined.

    EXAMPLES::

        sage: p(x) = x; q(y) = y; g(y, x) = 10*y + x; M = matrix([[p, q], [1, g]]); M[1, 1](2, 3), M.det()(2, 3)
        (23, 67)
        sage: vector([p, q, g])[2](2, 3), block_matrix([[p, q], [1, g]])[1, 1](2, 3)
        (32, 23)
    """
    calls = [f for f in calls if _has_calls(f)]
    own = [_arguments((f,)) for f in calls]
    for a in own:
        if all(set(b) <= set(a) for b in own):
            return a
    return _arguments(calls)


def _sa():
    import sage_all
    return sage_all


def _loaded(module, name):
    """The class `name` of a module that is loaded, for isinstance; () when it isn't: no object can be of a class whose
    module hasn't loaded, and a matrix over ZZ must not load the finite fields', the p-adic numbers' or the symbolic
    ring's module (1.3 MB of source) for the question."""
    return getattr(_sys.modules.get(module), name, ())


def _is_sr(R):
    """Whether R is SR (sa.SR would load its module: _loaded)."""
    return R is not None and R is getattr(_sys.modules.get("_sage_expr"), "SR", None)


def _is_ff(R):
    """_sage_ffmat._is_ff(R), without loading that module: whether R is a finite field, Z/nZ or another exact field
    whose matrices are _sage_ffmat's."""
    return isinstance(R, _loaded("_sage_ff", "IntegerModRing_")) or isinstance(R, _loaded("_sage_ff", "FiniteField_ext")) or getattr(R, "_is_generic_field", False)


def _numbers_only(rows):
    """Whether every entry of rows is an integer or a rational number: they meet in ZZ or QQ, and no other ring is asked."""
    return all(type(x) in (int, bool, _F) or type(x).__name__ in ("Integer", "Rational") for r in rows for x in r)


def _plain_number(x):
    return type(x) is int or type(x).__name__ in ("Integer", "Rational")


def _numbers_equal(a, b):
    """a == b, entry by entry, for a matrix or vector a over ZZ or QQ and a b that is another one or a number, as
    _sage_ffmat._coerced_eq says it, without loading that module; None for any other b.

    TESTS::

        sage: A = matrix(ZZ, [[2, 0], [0, 2]]); Z = matrix(QQ, 2, 3); v = vector(ZZ, [0, 0]); w = vector(QQ, [1/2, 1])
        sage: A == matrix(QQ, A), A == 2, A == 1/2, 2 == A, A == 0, matrix(ZZ, 0, 0) == 5
        (True, True, False, True, False, True)
        sage: Z == 0, Z == QQ(0), Z == 1, Z == matrix(ZZ, 2, 3), Z == matrix(QQ, 3, 2), matrix(ZZ, 0, 3) == matrix(ZZ, 0, 2)
        (True, False, False, True, False, False)
        sage: v == 0, v == QQ(0), v == vector(QQ, 2), v == vector(ZZ, 3), w == 2*w/2, w == vector([1, 1]), w == 1
        (True, False, True, False, True, False, False)
    """
    sa = _sa()

    def numbers(o):
        R = o._base if isinstance(o, Matrix) else o._ring if type(o) is Vector else None
        return R is not None and (R is sa.ZZ or R is sa.QQ)
    if not numbers(a) or not _plain_number(b) and not numbers(b):
        return None
    A = a._rows if isinstance(a, Matrix) else [a]
    if not _plain_number(b):
        if isinstance(a, Matrix) != isinstance(b, Matrix):
            return False
        B = b._rows if isinstance(b, Matrix) else [b]
        same = a.dimensions() == b.dimensions() if isinstance(a, Matrix) else len(a) == len(b)
        return same and all(u == v for r, t in zip(A, B) for u, v in zip(list.__iter__(r), list.__iter__(t)))
    if isinstance(a, Matrix) and a.nrows() == a.ncols():
        return all(x == (b if i == j else 0) for i, r in enumerate(A) for j, x in enumerate(r))
    # (a vector, and a matrix that isn't square, equals no number but the integer 0)
    return type(b).__name__ != "Rational" and b == 0 and not any(x for r in A for x in list.__iter__(r))


def _frozen(v):
    """v made immutable: the vectors Sage hands out so (a matrix's rows() and columns() and M[i], a space's basis and
    zero), which go into sets."""
    v._immutable = True
    return v


def _norm(c):
    if isinstance(c, int):
        return int(c)
    try:
        f = _F(c)
    except (TypeError, ValueError):
        if _parents.in_no_ring(c):
            raise TypeError("unable to find a common ring for all elements")
        return c  # a symbolic expression or other ring element: as it is
    if f.denominator == 1:
        return int(f.numerator)
    return _sa().Rational._from_coprime_ints(f.numerator, f.denominator)


def _exact_entry(base, x):
    """x as an entry of a matrix or vector over base (ZZ or QQ), for the
    entries a constructor converts itself: a string as QQ(s) or ZZ(s) read
    it (their TypeError if not), None as 0, a polynomial that is a constant."""
    if x is None:
        return 0
    if isinstance(x, str):
        return base(x)
    return _mp()._rational_constant(base, x) if type(x).__name__ in _POLYNOMIALS else x


def _decimal_in_qq(x):
    """QQ(x) for an inexact number x: the simplest fraction, 1/10 for 0.1. A
    decimal literal times 1 or plus 0, which QQ refuses, is taken where its two
    readings agree (0.1*i in matrix(QQ, 2, 2, lambda i, j: 0.1*i))."""
    try:
        return _sa().QQ(x)
    except NotImplementedError:
        if getattr(x, "_lit_ambiguous", None) is None:
            raise
        import _sage_nf
        return _sa().QQ(_sage_nf._real_to_q(x))


def _exact_rows(base, rows):
    """rows with each entry in base, ZZ or QQ: converted as one that is
    assigned (_exact_in), or refused. Their types are looked at first.

    TESTS::

        sage: matrix(QQ, [[0.1, SR(3)]]), matrix(QQ, 1, 1, lambda i, j: 0.1), vector(QQ, [0.1])
        ([1/10    3], [1/10], (1/10))
        sage: matrix(ZZ, 1, 1, lambda i, j: Qp(5, 6)(-1)), matrix(ZZ, [[Qp(5, 6)(-1)]])
        ([15624], [15624])
        sage: matrix(QQ, [[pi]])
        Traceback (most recent call last):
        ...
        TypeError: unable to convert pi to a rational
    """
    types = set()
    for r in rows:
        types.update(map(type, r))
    if all(issubclass(t, (int, _F)) or t.__name__ == "Rational" for t in types):
        return rows
    known = {}  # (type, x): 0.1 is converted once

    def entry(x):
        if isinstance(x, int) or _is_rational(x):
            return x
        if type(x).__name__ in ("float", "RealDoubleElement"):
            k = type(x), x
            if k not in known:
                known[k] = _exact_in(base, x)
            return known[k]
        # (an element of Magma mode's own fields stays what it is: Q*i + Q, whose
        # sum is made over QQ)
        if x is None or isinstance(x, str) or type(x).__name__ in _POLYNOMIALS or type(x).__module__.startswith("_magma"):
            return _exact_entry(base, x)
        return _exact_in(base, x)
    return [[entry(x) for x in r] for r in rows]


def _one_arguments(rows):
    """rows of entries over SR; where one is a callable expression
    f(x) = ..., all of them callable, with the arguments of all."""
    if not any(SymbolicFunction in map(type, r) for r in rows):
        return rows
    args = _common_arguments(x for r in rows for x in r)
    return [[SymbolicFunction(x, args) for x in r] for r in rows]


def _expression_of(x):
    """x, or for a function f(x) = x^2 its expression x^2: what it is in SR."""
    return x._expr if type(x).__name__ == "Expression" and _is_symbolic_function(x) and not x._vec else x


def _symbolic_entry(x):
    """x as an entry over SR (a number field's element by its embedding, a
    polynomial as an expression in its variable). An irrational algebraic
    number SR doesn't take stays as it is, as Sage prints it."""
    if type(x).__name__ == "Expression":
        return x
    try:
        if type(x).__name__ == "FractionFieldElement":
            return _sa().SR(x.numerator()) / _sa().SR(x.denominator())
        return _sa().SR(x)
    except NotImplementedError:
        return x


def _symbolic_equal(u, v):
    """u == v in SR; an algebraic number that SR doesn't take and an inexact
    one compare in the inexact one's field, as Sage's.

    TESTS::

        sage: s = AA(3).sqrt(); A = matrix(SR, [[s]])
        sage: A == RR(s), A == matrix(RR, [[s]]), A == matrix(RR, [[2]]), vector(SR, [s]) == vector(RR, [s])
        (True, True, False, True)
    """
    if type(u) is type(v):
        return bool(u == v)
    try:
        u, v = _symbolic_entry(u), _symbolic_entry(v)
    except TypeError:
        # (an element of a tower, which has no symbolic form)
        try:
            return bool(u == v)
        except TypeError:
            return False
    a, b = type(u).__name__ == "Expression", type(v).__name__ == "Expression"
    if a != b:
        e, x = (u, v) if a else (v, u)
        try:
            e = e.pyobject()
        except TypeError:
            return bool(u == v)
        P = _inexact_parent(e)
        if P is not None:
            P = _ffmat()._meet_ring(x.parent(), P)
            return bool(P(x) == P(e))
    return bool(u == v)


def _nf_rational(x):
    """x, or the rational number it is when x is an element of a number field
    or a cusp (its TypeError when it is no rational number): vector(QQ, [K(1), 2])."""
    return _norm(x._rational_()) if type(x).__name__ in ("NumberFieldElement", "_RelativeElement", "_TowerElement", "_Cusp") else x


def _sr_rational(x):
    """x, or the int or Rational it is when x is an exact rational of SR
    (SR(2), SR(3)/4: the engine's n<p>/<q>; encoding)."""
    if type(x).__name__ == "Expression" and getattr(x, "_s", "").startswith("n"):
        return _norm(x.pyobject())
    return x


def _is_sr_scalar(x):
    """A symbolic expression (not a relation): a scalar of M + c, c - M."""
    return type(x).__name__ == "Expression" and hasattr(x, "_s") and not x.is_relational()


def _is_rational(x):
    """Whether x is an element of QQ (a Rational, integral ones too, or a
    Fraction), not of ZZ: a vector or matrix with one is over QQ."""
    return (isinstance(x, _F) or type(x).__name__ == "Rational") and not isinstance(x, bool)


def _meeting_ring(sources):
    """The ring of series where the elements, vectors, matrices and rings of sources meet; None without series, or
    where their rings don't add here."""
    sa, base = _sa(), _sys.modules["_sage_series"]._series_base
    rings = {}

    def add(R):
        if R is not None and not _is_sr(R) and callable(R) and not isinstance(R, type):
            rings[id(R)] = R
    for o in sources:
        if isinstance(o, SeriesVector):
            add(o._ring)
        elif isinstance(o, (Vector, Matrix)) or _is_ffvector(o) or getattr(o, "_is_ffmatrix", False):
            R = o._base if isinstance(o, Matrix) else o._ring if isinstance(o, Vector) else o.base_ring()
            add(R if R is not None and R is not sa.ZZ else None)
            if isinstance(o, Matrix) and _is_sr(R) or isinstance(o, Vector) and R is None:
                for r in o._rows if isinstance(o, Matrix) else [list.__iter__(o)]:
                    for x in r:
                        add(_ring_beside_series(x))
        elif base(o) or o is sa.QQ:
            add(o)
        else:
            add(_ring_beside_series(o))
    if not any(map(base, rings.values())):
        return None
    if len(rings) == 1:
        return next(iter(rings.values()))
    if any(type(P).__name__ == "RealIntervalField_" for P in rings.values()):
        # (intervals don't add to series over ZZ or QQ here: over QQ the same series are units as over the intervals)
        rings = {id(sa.QQ): sa.QQ, **{k: P for k, P in rings.items() if type(P).__name__ != "RealIntervalField_"}}
    from _sage_series import _bottom, _variables
    for S in rings.values():
        # (SR[['q']], whose sum with q in ZZ[['q']] is over ZZ here)
        if base(S) and _bottom(S) is sa.SR:
            numbers = all(_bottom(P) in (sa.ZZ, sa.QQ, sa.SR) and _variables(P) <= _variables(S) and (S._laurent or not base(P) or not P._laurent) for P in rings.values())
            return S if numbers else None
    try:
        R = sum(P(0) for P in rings.values()).parent()   # (from zeros: a sum with w^(2^60) is as long as that)
    except (TypeError, ValueError, ArithmeticError, AttributeError):
        return None
    return R if base(R) else None


def _ring_beside_series(x):
    """The ring of an entry, None for an integer and for what has none."""
    if isinstance(x, int) or isinstance(x, _SEQUENCES):
        return None
    if _is_rational(x):
        return _sa().QQ
    return x.parent() if callable(getattr(x, "parent", None)) else None


def _in_one_series_ring(rows, *sources):
    """The rows of a matrix with its series in the ring where they meet the other entries, and sources: what the rows
    were computed from, or a ring.  Entries are kept in the rings that they came in, and rational numbers as integers
    where they are; so 2 + q in ZZ[['q']] beside QQ(1) or 1 + q in QQ[['q']] would not be the unit that it is there.

    EXAMPLES::

        sage: q = ZZ[['q']].gen(); Q = QQ[['q']].gen(); A = matrix([[2 + q, QQ(1)], [0, 1]]); A[0, 0].parent(), A.is_invertible()
        (Power Series Ring in q over Rational Field, True)
        sage: B = matrix([[2 + q, 0], [0, 1]]); B.is_invertible(), (B + matrix(QQ, 2)).is_invertible(), (B*QQ(1)).is_invertible()
        (False, True, True)
        sage: matrix([[1 + Q, 0], [0, 2 + q]])[1, 1].parent(), (vector([2 + q, 0]) + vector([0, Q]))[0].parent()
        (Power Series Ring in q over Rational Field, Power Series Ring in q over Rational Field)
    """
    series = _sys.modules.get("_sage_series")
    if series is None or not any(isinstance(x, series.Series) for r in rows for x in r):
        return rows
    R = _meeting_ring([*sources, *(x for r in rows for x in r)])
    if R is None or all(x._R is R for r in rows for x in r if isinstance(x, series.Series)):
        return rows
    return [[R(x) if isinstance(x, series.Series) else x for x in r] for r in rows]


def _lift_vector(v, *operands):
    """The vector v computed from operands: its series in the ring where all of them meet.

    EXAMPLES::

        sage: q = ZZ[['q']].gen(); A = matrix([[2 + q, 0], [0, 1]]); v = vector(QQ, [1, 0])
        sage: {w.base_ring() for w in (vector([2 + q, QQ(0)]), A*v, v*A, vector([2 + q, 0]) + v, vector([q])*QQ(1))}
        {Power Series Ring in q over Rational Field}
    """
    if _sys.modules.get("_sage_series") is not None:
        old = [*list.__iter__(v)]
        new = _in_one_series_ring([old], *operands)[0]
        if new is not old:
            for i, x in enumerate(new):
                list.__setitem__(v, i, x)
    return v


def _entry_value(v):
    """A value of a matrix's entry function as an entry: taken as it is
    returned, so a callback that returns one mutable object keeps each
    value.  An element with a parent, a float, complex, rational, string or
    None stays itself (the ring is then the one the list of the same values
    gives: lambda i, j: QQ(i + j) is over QQ, 1.0/(i + j + 1) over RR; they
    were made exact integers or rationals); an int is an int, anything else
    its exact value as before."""
    if isinstance(v, int):
        return int(v)
    if v is None or isinstance(v, (str, float, complex, _F)) or type(v).__name__ in ("Rational", "Expression") or callable(getattr(v, "parent", None)):
        return v
    return _norm(v)


def _vector_kind(data):
    """0, 1 or 2 when data, a matrix constructor's data, is a vector over
    ZZ, QQ or SR or a sequence holding such vectors (the largest), else 0:
    the ring of a matrix of such rows is at least theirs, though their
    entries be integers (matrix([vector(QQ, [1, 0])]) was over ZZ)."""
    # (a vector with no entries sets none: matrix([vector(QQ, [])]) is over ZZ, as Sage)
    rank = lambda v: (1 if v._ring is _sa().QQ else 2 if _is_sr(v._ring) else 0) if isinstance(v, Vector) and not isinstance(v, SeriesVector) and list.__len__(v) else 0
    if isinstance(data, Vector):
        return rank(data)
    if _is_rational(data):
        # (a scalar entry in QQ: matrix(0, 2, QQ(0)) is over QQ, with no entries)
        return 1
    if isinstance(data, (list, tuple)):
        return max([rank(r) for r in data] or [0])
    return 0


def _in_numbers(R):
    """Whether R is AA, QQbar or a numerical field (no module is loaded for
    the question: a matrix over GF(p) needs none of theirs)."""
    return _ffmat()._algebraic(R) or _ffmat()._num_kind(R) is not None


def _symbolic_pair(a, b):
    """The operands a and b over SR when one is symbolic (a matrix or vector
    over SR, a symbolic expression) and the other a matrix or vector over AA,
    QQbar or a numerical field, as they meet in Sage; else None.

    TESTS::

        sage: s = AA(2).sqrt(); A = matrix(SR, [[s]]); C = matrix([[s]])
        sage: A == C, C == A, [M.base_ring() for M in (A*C, C*A, A + C, C - A, C*pi/pi)] == 5*[SR]
        (True, True, True)
        sage: (vector([s])*A).base_ring(), A*matrix(RR, [[2]]), pi*matrix(QQbar, [[I]])
        (Symbolic Ring, [2.82842712474619], [I*pi])
    """
    first = getattr(a, "_is_ffmatrix", False) or _is_ffvector(a)
    if not first and not (getattr(b, "_is_ffmatrix", False) or _is_ffvector(b)):
        return None
    F, S = (a, b) if first else (b, a)
    if not (_sr_operand(S) or _is_sr_scalar(S)) or not _in_numbers(F._base):
        return None
    F = _symbolic_over(F)
    return (F, S) if first else (S, F)


def _symbolic_over(M):
    """The matrix or vector M over SR."""
    into = _symbolic_entry
    if _is_ffvector(M) or isinstance(M, Vector):
        w = Vector(into(x) for x in (M._e if _is_ffvector(M) else list.__iter__(M)))
        w._ring = _sa().SR
        return w
    return Matrix(_sa().SR, [[into(x) for x in r] for r in M._rows], M.ncols())


def _symbolic_and_number(M, c):
    """The symbolic matrix or vector M and the scalar c of AA, QQbar or a
    numerical field, both over SR; else None.

    TESTS::

        sage: s = AA(2).sqrt(); A = matrix(SR, [[s]]); A + RR(1), 1/2 - A/s, A == s
        ([2.41421356237309], [-1/2], True)
    """
    if not isinstance(M, (Matrix, Vector)) or isinstance(c, (int, _F, Matrix, Vector)) or type(c).__name__ in ("Expression", "Rational"):
        return None
    if type(c) is float or type(c) is complex:
        c = _inexact_parent(c)(c)
    P = getattr(c, "parent", None)
    if not callable(P) or getattr(c, "_is_ffmatrix", False) or _is_ffvector(c):
        return None
    if not _sr_operand(M) or not _in_numbers(P()):
        return None
    return M, _symbolic_entry(c)


def _meet_symbolic(cls):
    """cls with its arithmetic taking _symbolic_pair's or _symbolic_and_number's
    operands where they are not None (a quotient only by a scalar)."""
    def wrap(f, op, reflected):
        @_ft.wraps(f)
        def method(self, other):
            if not reflected and _of_numpy(other):
                return _with_numpy(self, op, other)
            if not reflected and _no_dimensions(other):
                return NotImplemented  # (NumPy's operation with each entry)
            p = _symbolic_pair(self, other)
            if p is None:
                p = _symbolic_and_number(self, other)
                if p is None:
                    return f(self, other)
                M, c = p
                if op is _operator.mul:
                    return f(M, c)
                if isinstance(M, Vector) or M.nrows() != M.ncols():
                    return NotImplemented
                p = M, M._scalar_matrix(c, "+" if op is _operator.add else "-")
            return op(p[1], p[0]) if reflected else op(*p)
        return method
    for name in ("add", "sub", "mul"):
        for r in ("", "r"):
            key = "__%s%s__" % (r, name)
            f = cls.__dict__.get(key)
            if f is not None:
                setattr(cls, key, wrap(f, getattr(_operator, name), bool(r)))
    divide = cls.__truediv__

    @_ft.wraps(divide)
    def __truediv__(self, other):
        if _of_numpy(other):
            kind, R = _parents._numpy_kind(type(other)), self.base_ring()
            if not other and kind == "complex" and not _is_sr(R) and not R.characteristic():
                nan = float("nan")
                return self * _sa().CDF(nan, nan)
            if other or hasattr(self, "nrows") or kind in ("int", "bool"):
                return _with_numpy(self, _operator.truediv, other)
            if R is _sa().ZZ or R is _sa().QQ:
                return _sa().vector(_sa().RDF, list(self)) / other
        elif _no_dimensions(other) and hasattr(self, "nrows"):
            return NotImplemented
        p = _symbolic_pair(self, other) if _is_sr_scalar(other) else None
        if p is not None:
            return p[0] / other
        p = _symbolic_and_number(self, other)
        return divide(self, other) if p is None else p[0] * (1 / p[1])
    cls.__truediv__ = __truediv__
    return cls


def _is_scalar(x):
    """An integer, a rational, an inexact real or complex number or a symbolic
    expression: a number that c/M and c/v read as a scalar (a Python float
    or complex is not: Sage refuses 1.5r/M)."""
    if type(x) is float or type(x) is complex:
        return False
    return not isinstance(x, bool) and (isinstance(x, (int, _F)) or _inexact_parent(x) is not None or _is_sr_scalar(x))


def _qq_entry(x):
    """x as an element of QQ when it is an integer: an integral entry of a
    QQ container is stored as an int (_norm), but Sage hands it out with
    parent QQ, as the Rational it is."""
    # (Rational's own constructor: QQ(x) parses its argument, 15 times slower)
    return _sa().Rational._from_coprime_ints(x, 1) if isinstance(x, int) and not isinstance(x, bool) else x


def _zz_entry(x):
    """x as an element of ZZ, for a user's function or in an array: in CPython
    a plain int isn't one (1/2 is 0.5). What a method returns, the package
    converts by itself (sagebrush/_integers.py)."""
    I = _sa()._Integer
    return int.__new__(I, x) if type(x) is int and I is not None else x


def _sr_out(x):
    """x as an element of SR when it is a rational number: a container over SR
    stores one as it is (for its arithmetic), but Sage hands it out in SR."""
    # (the name I is an element of QQ[I])
    return _sa().SR(x) if isinstance(x, (int, _F)) or type(x).__name__ == "Rational" or x is _sa().I else x


def _raw_entries(v):
    """A vector's entries as stored, an integral one as an int (for
    computing: a QQ vector holds elements of QQ)."""
    return [_norm(x) for x in list.__iter__(v)]


def _inexact_parent(o):
    """The field of o when o is an inexact real or complex number (RR, RDF, CC, CDF, RealField(p),
    ComplexField(p), a float literal), else None: a matrix or vector over ZZ or QQ meeting one
    moves to that field, as in Sage (RR(1.5)*M is over RR, not the exact 3/2 over QQ)."""
    if type(o) is float or type(o) is complex:
        # (a Python float or complex: RDF or CDF, as Sage, 1.5r*M over RDF)
        return _sa().RDF if type(o) is float else _sa().CDF
    if isinstance(o, (bool, Matrix, Vector)) or not hasattr(o, "parent"):
        return None
    try:
        P = o.parent()
    except Exception:
        return None
    return P if type(P).__name__ in ("_RealField", "RealField_", "RealDoubleField_", "ComplexField_", "ComplexDoubleField_") else None


def _poly_scalar(o):
    poly = _sys.modules.get("_sage_poly")
    nfp = _sys.modules.get("_sage_nfpoly")
    frac = _sys.modules.get("_sage_frac")
    return ((poly is not None and type(o) is poly.Polynomial) or
            (nfp is not None and isinstance(o, nfp.Polynomial_nf)) or
            (frac is not None and isinstance(o, frac.FractionFieldElement)))


def _poly_base(B):
    poly = _sys.modules.get("_sage_poly")
    nfp = _sys.modules.get("_sage_nfpoly")
    frac = _sys.modules.get("_sage_frac")
    return ((poly is not None and isinstance(B, poly.PolynomialRing_)) or
            (nfp is not None and isinstance(B, nfp.PolynomialRing_nf_)) or
            (frac is not None and isinstance(B, frac._FractionField)))


def _entries():
    """lib/_sage_entries.py, loaded on first use: rows of series, classes of
    a quotient ring, intervals and the like."""
    import _sage_entries
    return _sage_entries


def _mp():
    """lib/_sage_matrix_poly.py, loaded on first use: matrices and vectors
    of polynomials and of their fractions."""
    import _sage_matrix_poly
    return _sage_matrix_poly


def _scale_poly_vector(v, c, divide=False):
    """v*c or v/c for a vector v of polynomials and a scalar c, else None
    (_sage_matrix_poly)."""
    return _mp()._scale_poly_vector(v, c, divide) if _poly_base(v._ring) and not _poly_scalar(c) else None


def _scalar_field(o):
    """A scalar extension of ZZ or QQ for matrix and vector operations: a
    number field (for an element of one of its orders too) or a tower."""
    nf = _sys.modules.get("_sage_nf")
    if nf is not None and (isinstance(o, nf.NumberFieldElement) or nf._is_tower_element(o)):
        return o._K if isinstance(o, nf.NumberFieldElement) else o.parent()
    return _inexact_parent(o)


def _over_residues(M, c, op, left=False):
    """The matrix or vector M over ZZ or QQ, over the ring of c when c is an element of a finite field or
    Z/n: Sage coerces ZZ into it for every operation, QQ into a field only for M*c, c*M and M/c.  None
    when c is something else.

    TESTS::

        sage: M = GF(11)(3)*matrix(2, [1, 2, 3, 4]); M, M.base_ring(), M.det()
        (
        [3 6]
        [9 1], Finite Field of size 11, 4
        )
        sage: vector([1, 2])*Zmod(9)(5), vector(QQ, [1/2, 3])/GF(11)(3)
        ((5, 1), (2, 1))
        sage: matrix(QQ, [[1/2]]) + GF(11)(3)
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: 'Full MatrixSpace of 1 by 1 dense matrices over Rational Field' and 'Finite Field of size 11'
    """
    ff = _sys.modules.get("_sage_ff")
    if ff is None or not isinstance(c, (ff.IntegerMod, ff.FiniteFieldElement)):
        return None
    F = c.parent()
    if (type(F).__name__ == "ResidueField" or  # (of a prime of a number field: Sage has no common parent with ZZ^n)
            op in "+-" and M.nrows() != M.ncols() or
            M.base_ring() is _sa().QQ and (op in "+-" or (op == "/" and left) or not F.is_field())):
        P, Q = (F, M.parent()) if left else (M.parent(), F)
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, P, Q))
    return _sa().vector(F, list(M)) if isinstance(M, Vector) else M.change_ring(F)


def _residue_divide(M, c, left=False):
    """M/c, or c/M when left, for the matrix M over the ring of c, a residue.  Over Z/n for n not a prime c stands for
    c times the identity, and the quotient X solves X*c = M (X*M = c), as Sage: 2/2 is 1 over Z/4, no inverse asked.

    TESTS::

        sage: c = Zmod(4)(2); matrix([[2]])/c, c/matrix([[2]])
        ([1], [1])
        sage: matrix([[1]])/c
        Traceback (most recent call last):
        ...
        ValueError: matrix equation has no solutions
    """
    if c.parent().is_field() or M.nrows() != M.ncols():
        return c / M if left else M / c
    C = _sa().matrix(M.base_ring(), M.nrows(), M.nrows(), lambda i, j: c if i == j else 0)
    return M.solve_left(C) if left else C.solve_left(M)


def _no_vector(v, o, op):
    """What v op o is ("+" or "-", either side) for an o that is no vector: v's copy for the integer 0, as in
    sum([v, w]), Sage's TypeError for another number, a list or a string; None when o may know better."""
    if isinstance(o, int) and not o:
        return v.__copy__()
    if isinstance(o, (int, _F)):
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, v.parent(), _sa().parent(o)))
    if isinstance(o, _SEQUENCES):
        raise TypeError("unsupported operand type(s) for %s: '%s' and '%s'" % (op, type(v).__name__, type(o).__name__))
    return None


def _of_numpy(x):
    """Whether x is a NumPy scalar."""
    T = type(x)
    return T.__module__ == "numpy" and T.__name__ != "ndarray" and _parents._numpy_kind(T) is not None


def _no_dimensions(x):
    """Whether x is a NumPy array of shape ()."""
    return type(x).__name__ == "ndarray" and type(x).__module__ == "numpy" and x.shape == ()


_FLOATING = {"_RealField": "f", "RealField_": "f", "RealDoubleField_": "f", "ComplexField_": "c", "ComplexDoubleField_": "c"}


def _numpy_array(v, dtype=None):
    """NumPy's array of a matrix or a vector, as NumPy reads the entries: of int64 for integers, float64 for other rational
    numbers and for real ones of at most 53 bits, complex128 for such complex ones, else (an integer past int64 too) of the
    entries themselves; of the type dtype, each entry converted by itself, if it is given.

    EXAMPLES::

        sage: import numpy as np
        sage: np.array(matrix([[1, 2], [3, 4]])).tolist(), np.array(matrix(QQ, [[1/2, 2]])).dtype, np.array(vector(RR, [1, 2]))
        ([[1, 2], [3, 4]], dtype('float64'), array([1., 2.]))
        sage: np.int64(3) * vector([1, 2]), np.int64(1) + identity_matrix(2), vector([1, 2]) == np.int64(1)
        (array([3, 6]), array([[2, 1],
               [1, 2]]), array([ True, False]))
        sage: np.array(matrix(QQ, [[1/2, 2^50 + 1]]), dtype=int)
        array([[               0, 1125899906842625]])
        sage: np.array(vector([300]), dtype="uint8")
        Traceback (most recent call last):
        ...
        OverflowError: Python integer 300 out of bounds for uint8
    """
    import numpy
    grid = hasattr(v, "nrows")
    xs, shape = (v.list(), (v.nrows(), v.ncols())) if grid else (list(v), (len(v),))
    R = v.base_ring()
    if dtype is None:
        if all(isinstance(x, (int, _F)) for x in xs):
            whole = [int(x) for x in xs if x.denominator == 1]
            if not all(-2 ** 63 <= x < 2 ** 63 for x in whole):
                kind = "O"
            elif len(whole) < len(xs) or not xs:
                kind = "f"
            else:
                kind = "i"
        else:
            kind = _FLOATING.get(type(R).__name__, "O") if getattr(R, "precision", int)() <= 53 else "O"
        dtype = {"i": "int64", "f": "float64", "c": "complex128", "O": object}[kind]
    else:
        dtype = numpy.dtype(dtype)
        kind = dtype.kind
    if kind in "iu" and xs and _FLOATING.get(type(R).__name__) == "c":
        raise TypeError("can't convert complex to int; use int(abs(z))")
    if kind == "f" and _FLOATING.get(type(R).__name__) == "c":
        if any(x.imag() for x in xs):
            raise ValueError("a complex entry has no value as a %s" % dtype)
        xs = [x.real() for x in xs]
    to = {"i": int, "u": int, "f": float, "c": complex, "b": bool}.get(kind)
    if to is not None:
        a = numpy.array([to(x) for x in xs], dtype=dtype)
    elif kind == "O":
        a = numpy.empty(len(xs), dtype=object)
        for i, x in enumerate(xs):
            a[i] = _zz_entry(x)
    else:
        real = _FLOATING.get(type(R).__name__) if getattr(R, "precision", int)() <= 53 else None
        if xs and (real == "c" or R is _sa().QQ):
            raise ValueError("setting an array element with a sequence: an entry of %s as a %s" % (R, dtype))
        # (NumPy makes no string of an element of ZZ of the CPython package)
        a = numpy.array([int(x) if isinstance(x, int) else x for x in xs], dtype=dtype)
        if xs and not dtype.itemsize and kind in "US":
            # (at least as wide as the strings of int64 or float64)
            n = 21 if all(isinstance(x, int) for x in xs) else 32 if real else 0
            if a.dtype.itemsize < numpy.dtype("%s%d" % (kind, n)).itemsize:
                a = a.astype("%s%d" % (kind, n))
    return a.reshape(shape)


_COMPARISONS = (_operator.eq, _operator.ne, _operator.lt, _operator.le, _operator.gt, _operator.ge)


def _float_remainder(e, y):
    """The remainder of NumPy's float64: NaN by 0."""
    return float(e) % y if y else float("nan")


class _ToNumPy:
    """The methods of matrices and vectors that give NumPy's array."""

    _meets_numpy = True  # (on the right of a NumPy number: lib/numpy's _binop)

    def __array__(self, dtype=None, copy=None):
        if copy is False and not hasattr(self, "nrows"):
            raise ValueError("Unable to avoid copy while creating an array as requested.")
        return _numpy_array(self, dtype)

    if _sys.implementation.name == "cpython":
        _array = __array__

        @property
        def __array__(self):
            # (NumPy reads a real vector's own entries, whose strings have all their digits, and one without entries)
            if not hasattr(self, "nrows") and (not len(self) or _FLOATING.get(type(self.base_ring()).__name__) == "f" and self.base_ring() is not _sa().RDF):
                raise AttributeError("__array__")
            return self._array

    def _with_numpy_number(self, op, x, reflected=False):
        """op(self, x), or op(x, self), for a NumPy scalar x: the array of the entries' results."""
        import numpy
        a = _numpy_array(self)
        if a.dtype.kind != "O":
            return op(x, a) if reflected else op(a, x)
        R, kind = self.base_ring(), _parents._numpy_kind(type(x))
        if op is _operator.floordiv:
            self._check_floors(x)
        if _is_sr(R) and op in _COMPARISONS[2:] and a.size and (kind == "complex" and x or abs(x) == float("inf")):
            self._no_operation("<", x)
        if not x and op not in (*_COMPARISONS[:2], _operator.pow) and R.characteristic() and (kind != "complex" or op is not _operator.floordiv):
            x = 0  # (a zero of any type is the ring's)
        else:
            x = x.item() if op in _COMPARISONS or not x else _own_number(x)
        xs = a.reshape(-1).tolist()
        if kind == "float" and x and op in (_operator.floordiv, _operator.mod) and (R is _sa().ZZ or type(R).__name__ in _FLOATING and _FLOATING[type(R).__name__] == "f"):
            x, xs = float(x), [float(e) for e in xs]  # (rounded down as floats are)
        r = [op(x, e) if reflected else op(e, x) for e in xs]
        b = numpy.empty(len(r), dtype="bool" if op in _COMPARISONS else object)
        for i, e in enumerate(r):
            b[i] = e
        return b.reshape(a.shape)

    def _no_operation(self, op, x):
        raise TypeError("unsupported operand type(s) for %s: entries of %s and '%s'" % (op, self.base_ring(), type(x).__name__))

    def __mod__(self, x):
        """The remainders of the entries by an integer or a NumPy number, in the same ring.

        EXAMPLES::

            sage: import numpy as np
            sage: vector([5, 7]) % np.int64(3), matrix(QQ, [[1/2, 5]]) % 3, vector(RDF, [3, 5]) % np.int64(2)
            ((2, 1), [2 2], (1.0, 1.0))
            sage: matrix([[1, 2]]) % np.array([1, 2])
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand type(s) for %: entries of Integer Ring and 'ndarray'
        """
        sa, R, grid, name, y = _sa(), self.base_ring(), hasattr(self, "nrows"), type(x).__name__, x
        xs = self.list() if grid else list(self)
        if not xs:
            return self.__copy__()
        kind, array = _parents._numpy_kind(type(x)) or ("int" if isinstance(x, int) else None), False
        if kind is None:
            if type(x).__module__ != "numpy":
                return NotImplemented
            array = True
            if _no_dimensions(x):
                y, kind = x.item(), {"i": "int", "u": "int", "f": "float", "b": "bool"}.get(x.dtype.kind)
            elif name == "longdouble" and R is not sa.ZZ and (float(x) == x or x != x):
                y, kind, array = float(x), "float", False
        c = sa.Integer(int(y)) if kind == "int" else None
        real = kind in ("int", "float", "bool")
        r = None
        if R is sa.ZZ:
            small = all(-2 ** 63 <= e < 2 ** 63 for e in xs)
            if c is not None:
                r = [e % c for e in xs]
            elif kind == "bool":
                r = [0 if small else e % int(y) for e in xs]
            elif real and small:
                r = [_float_remainder(e, float(y)) for e in xs]
                if all(e - e != 0 or e == int(e) for e in r):
                    r = [int(e) for e in r]
                else:
                    r = None
        elif R is sa.QQ or any(T.__name__ == "IntegerMod" for T in type(xs[0]).__mro__):
            if name == "float64" and (y - y != 0 or y == int(y)):
                c = int(y)
            if c is not None and not array:
                if not grid and R.characteristic() == 2 and abs(c) == 1:
                    raise ArithmeticError("reduction modulo %s not defined" % c)
                r = [R(R(e) % sa.Integer(c)) for e in xs]
        elif R is sa.RDF:
            if real and (array or name == "longdouble" or _of_numpy(x)):
                r = [_float_remainder(e, float(y)) for e in xs]
        elif _FLOATING.get(type(R).__name__) == "f":
            if c is not None and not array:
                r = [e % c for e in xs]
            elif name.startswith("float") and grid and R.precision() < 53:
                r = [e % R(float(y)) for e in xs]
            elif real and (not grid or R.precision() == 53 and (array or name in ("float64", "longdouble", "bool", "bool_"))):
                # (a vector has NumPy's numbers as entries then, in Sage: the same numbers, in R here)
                own = not array and R.precision() < 53 if kind == "float" else R.precision() > 53
                if array and kind == "float" and not y and R.precision() > 53:
                    raise ZeroDivisionError("division by zero")
                # (NumPy's rule: by a float32 or a float16 in that type)
                short = name in ("float32", "float16") and y and not own
                r = [e % R(float(y)) if own else float(float(e) % x) if short else _float_remainder(e, float(y)) for e in xs]
        if r is None:
            self._no_operation("%", x)
        return self.parent()([R(e) for e in r])

    def _check_floors(self, x):
        # (no floors of quotients in SR or in a field GF(q) that isn't prime. By a float in AA or a number field: what Sage gives
        # is the floor for a float near the entry, another integer where the quotient is one)
        xs = self.list()
        T, whole = type(xs[0]).__name__ if xs else "", _parents._numpy_kind(type(x)) in ("int", "bool")
        if type(x).__name__ == "ndarray" and type(x).__module__ == "numpy" and T == "NumberFieldElement":
            whole = x.dtype.kind in "iub"
        if xs and _is_sr(self.base_ring()) or T == "FiniteFieldElement" or T in ("AlgebraicReal", "NumberFieldElement") and not whole:
            self._no_operation("//", x)

    def __floordiv__(self, x):
        self._check_floors(x)
        return NotImplemented  # (NumPy's array of the quotients)

    def numpy(self, dtype=Ellipsis):
        """The entries as NumPy's array: a matrix's as NumPy reads them, a vector's as they are.

        EXAMPLES::

            sage: matrix([[1, 2], [3, 4]]).numpy()
            array([[1, 2],
                   [3, 4]])
            sage: vector(QQ, [1/2, 2]).numpy(), vector(RDF, [1/2, 2]).numpy()
            (array([1/2, 2], dtype=object), array([0.5, 2. ]))
        """
        if dtype is Ellipsis:
            dtype = None if hasattr(self, "nrows") or self.base_ring() in (_sa().RDF, _sa().CDF) else object
        if dtype is None and self.base_ring() is _sa().CDF:
            dtype = complex  # (without entries too)
        return _numpy_array(self, dtype)


def _own_number(x):
    """A NumPy scalar as Sage's number, an element of ZZ, RDF or CDF; another x as it is."""
    if not _of_numpy(x):
        return x
    kind = _parents._numpy_kind(type(x))
    return _sa().Integer(int(x)) if kind in ("int", "bool") else _sa().RDF(float(x)) if kind == "float" else _sa().CDF(complex(x))


def _with_numpy(m, op, x):
    """op(m, x) for a matrix or vector m and a NumPy scalar x: Sage's with the number of ZZ, RDF or CDF that x is, but
    NumPy's array where x is a truth value or, in a sum, no element of m's space (0 is its zero)."""
    kind, grid = _parents._numpy_kind(type(x)), hasattr(m, "nrows")
    if kind == "bool":
        if op is _operator.truediv and not grid:
            raise TypeError("unsupported operand type(s) for /: '%s' and 'numpy.bool'" % type(m).__name__)
        return m._with_numpy_number(op, x)
    if op is _operator.truediv:
        if not x and kind == "int":
            raise ZeroDivisionError("division by zero")
    elif op is _operator.mul:
        if grid and not x and kind != "int" and m.base_ring().characteristic():
            return m * 0 if m.nrows() == m.ncols() else m._with_numpy_number(op, x)
    else:
        square = grid and m.nrows() == m.ncols()
        if not x and (not square or m.base_ring().characteristic()):
            return m.__copy__()
        if not square:
            return m._with_numpy_number(op, x)
    return op(m, _own_number(x))


def _not_equal(r):
    """x != y for r = (x == y): True, False, NotImplemented or NumPy's array."""
    return r if r is NotImplemented else ~r if type(r).__name__ == "ndarray" else not r


_SEQUENCES = (list, tuple, str, bytes, range, dict, set, frozenset)


def _adds_in_place():
    """Whether the operation that called __radd__ is a +=: in `items += v` for a list items, which takes v's entries,
    CPython asks v.__radd__ first (Sagebrush's own Python asks the list)."""
    if _sys.implementation.name != "cpython":
        return False
    import dis
    frame = _sys._getframe(1)
    while frame.f_code.co_name == "__radd__" and frame.f_back is not None:
        frame = frame.f_back
    code, i = frame.f_code.co_code, frame.f_lasti
    name = dis.opname[code[i]] if 0 <= i < len(code) - 1 else ""
    if name == "BINARY_OP":
        return dis._nb_ops[code[i + 1]][0] == "NB_INPLACE_ADD"
    # (or a call of operator.iadd: Python 3.11 makes one that has run a few times at its PRECALL)
    return name == "INPLACE_ADD" or name.startswith(("CALL", "PRECALL")) and any(n in ("iadd", "__iadd__") for n in frame.f_code.co_names)


def _exact_in(base, x):
    """x converted into base, ZZ or QQ, as an entry that is assigned: in QQ 1.5 is 3/2, in ZZ 2.0 is 2 and 1/2 and 1.5
    are TypeErrors, as a string that is no number, and a symbolic x, are in both."""
    sa = _sa()
    if isinstance(x, str):
        return _norm(base(x))
    if base is sa.QQ and type(x) is list and len(x) == 1 and x[0] is not None:
        return _exact_in(base, x[0])
    if type(x).__name__ == "pAdicCappedRelativeElement":
        return _norm(base(x))  # (the number its digits give: -1 in Zp(5, 6) is 15624 in ZZ)
    refused = lambda: TypeError("unable to convert %r to %s" % (x, "a rational" if base is sa.QQ else "an integer"))
    if _is_expression(x):
        # Recover the real before QQ chooses a rational or ZZ checks integrality.
        try:
            x = x.pyobject()
        except TypeError:
            raise refused() from None  # (pi)
    if any(c.__name__ == "IntegerMod" for c in type(x).__mro__):
        x = int(x.lift())  # (GF(5)(2) is 2 here, as in Sage)
    try:
        if base is sa.ZZ and not isinstance(x, int):
            if type(x).__name__ == "_ContinuedFraction":
                raise TypeError  # (as Sage: [2] neither)
            # (ZZ(x) truncates a real: float(1.5) became 1, a wrong
            # entry; only an integral value is an integer, as in
            # Sage: the correctness review's CORR-552-1)
            if sa._real_kind(x) is not None:
                # (exactly, without QQ's precision limit: the correctness review's
                # CORR-28E-2)
                return sa._integral_real(x)
            q = sa.QQ(x)
            if q.denominator != 1:
                raise TypeError
            return int(q.numerator)
        return _norm(base(x) if base is sa.ZZ or isinstance(x, (int, _F)) or _inexact_parent(x) is None else _decimal_in_qq(x))
    except (TypeError, ValueError):
        raise refused() from None


def _vector_of(cls, entries, state):
    v = cls.__new__(cls)
    list.__init__(v, entries)
    v.__dict__.update(state)
    return v


class _FixedLength(list):
    """The list of a vector's entries without what a vector doesn't have: it has a base ring, a fixed length and maybe
    no changes at all.  (Sagebrush's own code reads the entries as a list's.)

    EXAMPLES::

        sage: v = vector([1, 2, 3]); hasattr(v, "append"), hasattr(v, "sort")
        (False, False)
        sage: del v[0]
        Traceback (most recent call last):
        ...
        NotImplementedError: Subscript deletion not supported by Vector
        sage: [0] + v
        Traceback (most recent call last):
        ...
        TypeError: can only concatenate list (not "Vector") to list
        sage: v + 0, sum([v, v])
        ((1, 2, 3), (2, 4, 6))
    """

    _immutable = False
    _is_vector = True

    def _absent(name):
        def get(self):
            raise AttributeError("'%s' object has no attribute '%s'" % (type(self).__name__, name))
        return property(get)

    append, clear, copy, count, extend, index = map(_absent, ("append", "clear", "copy", "count", "extend", "index"))
    insert, pop, remove, reverse, sort = map(_absent, ("insert", "pop", "remove", "reverse", "sort"))
    del _absent

    def __dir__(self):
        return sorted(n for n in object.__dir__(self) if hasattr(self, n))

    def __delitem__(self, i):
        raise NotImplementedError("Subscript deletion not supported by %s" % type(self).__name__)

    def __setitem__(self, i, x):
        """Set an entry, converted into the base ring, or a slice, which keeps the length.

        EXAMPLES::

            sage: v = vector([1, 2, 3]); v[0] = 4/2; v[1:] = [5, 6]; v
            (2, 5, 6)
            sage: v[0] = 1/2
            Traceback (most recent call last):
            ...
            TypeError: unable to convert 1/2 to an integer
            sage: v[:2] = [7]
            Traceback (most recent call last):
            ...
            IndexError: slice assignment would change dimension
            sage: x = polygen(QQ); v = vector([x, 1]); v[1] = 2; v[1].parent() is x.parent()
            True
            sage: v[1] = QuadraticField(2).gen()
            Traceback (most recent call last):
            ...
            TypeError: Unable to coerce a to a rational
        """
        if self._immutable:
            raise ValueError("vector is immutable; please change a copy instead (use copy())")
        n = len(self)
        if isinstance(i, slice):
            at = range(*i.indices(n))
            if not hasattr(x, "__iter__") and not hasattr(x, "__getitem__"):
                raise TypeError("'%s' object is not iterable" % type(x).__name__)
            import itertools
            x = list(x) if hasattr(x, "__len__") else list(itertools.islice(x, len(at) + 1))
            if len(x) != len(at):
                raise IndexError("slice assignment would change dimension")
        else:
            if isinstance(i, _F):
                if i.denominator != 1:
                    raise TypeError("unable to convert rational %s to an integer" % (i,))
                i = i.numerator
            i = _operator.index(i)
            if not -n <= i < n:
                raise IndexError("vector index out of range")
            at, x = (i,), (x,)
        # (all converted before any is stored)
        cpython = _sys.implementation.name == "cpython"
        for k, y in zip(at, self._converted(x)):
            # (CPython's int has no Sage methods, and 1/3 of two is a float: Sage's Integer, as vector() keeps)
            list.__setitem__(self, k, _sa().Integer(y) if cpython and type(y) is int else y)

    def __radd__(self, o):
        if isinstance(o, list):
            if isinstance(o, Vector) or _adds_in_place():
                return NotImplemented
            raise TypeError('can only concatenate list (not "%s") to list' % type(self).__name__)
        r = _no_vector(self, o, "+")
        return NotImplemented if r is None else r

    def __rsub__(self, o):
        return -self if isinstance(o, int) and not o else NotImplemented

    def set_immutable(self):
        """Prevent changes to the entries of this vector, which makes it hashable.

        EXAMPLES::

            sage: v = vector([1, 2]); v.set_immutable(); len({v, v}), v.is_immutable()
            (1, True)
            sage: w = copy(v); w[0] = 5; v, w, w.is_mutable()
            ((1, 2), (5, 2), True)
        """
        self._immutable = True

    def is_immutable(self):
        """Whether changes to this vector's entries are prohibited."""
        return self._immutable

    def is_mutable(self):
        """Whether this vector's entries can be changed."""
        return not self._immutable

    def __hash__(self):
        # (of an immutable vector only, as Sage)
        if not self._immutable:
            raise TypeError("mutable vectors are unhashable")
        return hash(tuple(self))

    def __copy__(self):
        v = _vector_of(type(self), list.__iter__(self), self.__dict__)
        v._immutable = False
        return v

    def __deepcopy__(self, memo):
        # (as Sage: a deep copy keeps the immutability, a copy does not)
        return _vector_of(type(self), list.__iter__(self), self.__dict__)

    def __reduce_ex__(self, protocol):
        return _vector_of, (type(self), list(list.__iter__(self)), dict(self.__dict__))


def _integer_order(x, scalar, op):
    """Compare in row order against an integral multiple of the identity."""
    shape = _ffmat()._shape(x)
    if shape is None:
        return NotImplemented
    kind, base, rows, ncols = shape
    if scalar and (kind == "vector" or len(rows) != ncols):
        return NotImplemented
    zero = base(0)
    diagonal = base(scalar) if scalar else zero
    for i, row in enumerate(rows):
        for j, value in enumerate(list.__iter__(row)):
            target = diagonal if i == j else zero
            if value != target:
                result = op(value, target)
                return result if kind == "vector" else bool(result)
    return op(0, 0)


def _integer_orders():
    def method(op, name):
        def compare(self, other):
            if type(other) in (int, bool):
                return _integer_order(self, int(other), op)
            if _of_numpy(other) and _parents._numpy_kind(type(other)) != "bool" and (hasattr(self, "nrows") or not other):
                c = _own_number(other) if other else 0
                if other and _is_sr(self.base_ring()) and _parents._numpy_kind(type(other)) == "complex":
                    self._no_operation("<", other)
                if not isinstance(c, int) and self.base_ring().characteristic():
                    raise TypeError("no order of a matrix over %s and %s" % (self.base_ring(), other))
                return _integer_order(self if isinstance(c, int) else self.change_ring(c.parent()), c, op)
            if isinstance(self, list):
                if isinstance(other, Vector) and len(other) != len(self):
                    return NotImplemented  # (no order between vectors of two degrees)
                return getattr(list, name)(self, other)
            if isinstance(other, Matrix) and isinstance(self, Matrix) and self.dimensions() == other.dimensions() \
                    and all(m._base is _sa().ZZ or m._base is _sa().QQ for m in (self, other)):
                return op(self._rows, other._rows)  # (row by row, the first two entries that differ)
            return NotImplemented
        return compare
    return tuple(method(getattr(_operator, op), "__%s__" % op) for op in ("lt", "le", "gt", "ge"))


def _zero_over(v):
    """An integer 0 over the vector v, as Sage: 0 in the fraction field of v's ring, if v isn't zero."""
    if not any(v):
        raise IndexError("list index out of range")
    R = v.base_ring()
    if R is _sa().ZZ or R is _sa().SR or R.is_field():
        return _sa().QQ(0) if R is _sa().ZZ else R(0)
    return R.fraction_field()(0)


@_meet_symbolic
class Vector(_FixedLength, _ToNumPy):
    """A row of a matrix, printed as Sage prints vectors: (1, 2, 3).

    EXAMPLES::

        sage: v = vector([1, 2, 3]); v
        (1, 2, 3)
        sage: v + v, 2*v, v * v
        ((2, 4, 6), (2, 4, 6), 14)
    """

    def _latex_(self):
        import _sage_expr
        return _sage_expr._latex_vector(self)

    # the ring when known (ZZ, QQ or SR; a series ring for a SeriesVector):
    # over QQ an integral entry stays stored as an int and is handed out
    # as an element of QQ when read (no copy of the vector)
    _ring = None
    # the subspace it was made in, a basis vector of a kernel; see parent()
    _space = None

    def __init__(self, entries=()):
        # (read boundedly: a Vector is built from any iterable)
        entries = _bounded_list(entries)
        P, rows = _one_ring((entries,))
        entries = rows[0]
        if P is not None:
            self._ring = P
        list.__init__(self, entries)

    __lt__, __le__, __gt__, __ge__ = _integer_orders()

    def __eq__(self, o):
        """Equality through coercion, as Sage (_sage_ffmat._coerced_eq): a
        vector of another ring in the common parent; a scalar only when it
        is an integral zero and the vector is zero.  A list or tuple is not
        a vector, so it is unequal (compare v.list() with a list instead).

        EXAMPLES::

            sage: v = vector(ZZ, [0, 0]); v == 0, 0 == v, v != 0, v == QQ(0), vector([1, 0]) == 1
            (True, True, False, False, False)
            sage: v == [0, 0], [0, 0] == v, v.list() == [0, 0]
            (False, False, True)
        """
        r = _numbers_equal(self, o)
        if r is not None:
            return r
        import _sage_ffmat
        r = _sage_ffmat._coerced_eq(self, o)
        if r is NotImplemented:
            # (a vector _coerced_eq leaves alone, a SeriesVector: entry by
            # entry, as before; a list or tuple that is no vector: unequal)
            if isinstance(o, Vector):
                return _ffmat()._beside_polynomials(self.base_ring(), o.base_ring()) is not None and list.__eq__(self, o)
            if _sage_ffmat._integral_zero(o):
                return self.is_zero()
            return False if isinstance(o, (list, tuple)) else NotImplemented
        return r

    def __ne__(self, o):
        return _not_equal(self.__eq__(o))

    __hash__ = _FixedLength.__hash__

    def _converted(self, xs):
        """The entries xs in the base ring.  When only the entries tell the ring (_ring is None), it is the one where
        they meet, and a rational number may come beside integers."""
        P = _polynomials_ring(self) if type(self) is Vector else None
        if P is not None:
            return [_mp()._converted(P, 0 if x is None else x) for x in xs]
        sa, R = _sa(), self._ring
        if R is None:
            R = self.base_ring()
            if R is sa.ZZ or R is sa.QQ or _is_sr(R) and not self._is_symbolic():
                if not all(isinstance(x, (int, _F)) for x in list.__iter__(self)):
                    R = _ffmat()._entries_meet(list.__iter__(self)) or R
                elif all(isinstance(x, (int, _F)) for x in xs):
                    R = sa.QQ
        if R is sa.ZZ or R is sa.QQ:
            return [0 if x is None else _exact_in(R, x) for x in xs]
        if _is_sr(R):
            return [_norm(self._in_symbols(x)) for x in xs]
        if _takes_entries(R):
            import _sage_entries
            return [_sage_entries.assigned(R, x) for x in xs]
        return [R(0) if x is None else R(x) for x in xs]

    def _in_symbols(self, x):
        if x is None or isinstance(x, _SEQUENCES) or _ffmat()._is_residue(x):
            if not isinstance(x, str):
                raise TypeError("positive characteristic not allowed in symbolic computations" if _ffmat()._is_residue(x) else
                                "unable to convert %s to a symbolic expression" % (x,))
            return _sa().SR(x)
        if isinstance(x, (Matrix, _ffmat().FFMatrix)):
            return Matrix(_sa().SR, [])._entry(x)  # (a matrix as an entry, as in a matrix over SR)
        if type(x) is float or type(x) is complex:
            x = _sa().RDF(x) if type(x) is float else _sa().CDF(x)
        y = _symbolic_entry(x)
        if y is x and _ffmat()._scalar_parent(x) is None:
            raise TypeError("unable to convert %s to a symbolic expression" % (x,))
        return y

    def __getitem__(self, i):
        x = list.__getitem__(self, i)
        if isinstance(i, slice):
            if type(self) not in (Vector, _BasisVector):
                return _vector_of(type(self), x, {"_ring": self._ring})
            # (a slice is a vector over the same ring, as in Sage)
            w = Vector(x)
            if self._ring is not None:
                w._ring = self._ring
            elif self._is_symbolic():
                w._ring = _sa().SR  # (the slice may keep no symbolic entry)
            return w
        # (an integral entry of a QQ vector is stored as an int: Sage hands
        # it out with parent QQ)
        sa, R = _sa(), self._ring
        return x if R is None else _qq_entry(x) if R is sa.QQ else _sr_out(x) if _is_sr(R) else x

    def __iter__(self):
        if self._ring is _sa().QQ:
            return map(_qq_entry, list.__iter__(self))
        if _is_sr(self._ring):
            return map(_sr_out, list.__iter__(self))
        return list.__iter__(self)

    def __reversed__(self):
        """The entries of the loop forward, backwards.

        TESTS::

            sage: [c.parent() for c in reversed(vector([pi, 2]))]
            [Symbolic Ring, Symbolic Ring]
        """
        if self._ring is _sa().QQ:
            return map(_qq_entry, list.__reversed__(self))
        if _is_sr(self._ring):
            return map(_sr_out, list.__reversed__(self))
        return list.__reversed__(self)

    def dict(self):
        """The nonzero entries, by position.

        EXAMPLES::

            sage: vector(QQ, [1, 0, 3]).dict()
            {0: 1, 2: 3}
        """
        return {i: x for i, x in enumerate(self) if x != 0}

    def __repr__(self):
        return "(" + ", ".join(repr(x) for x in self) + ")"

    __str__ = __repr__

    def __bool__(self):
        # (true when nonzero, as Sage: a list is true when it has entries)
        return not self.is_zero()

    def is_zero(self):
        """Whether every entry is zero.

        EXAMPLES::

            sage: vector(ZZ, [0, 0]).is_zero(), bool(vector(QQ, [0, 0])), bool(vector([0, 1]))
            (True, False, True)
        """
        return all(x == 0 for x in list.__iter__(self))

    # vector arithmetic, as in Sage (a list would concatenate); with a
    # vector over another field (an FFVector), in the ring where the two
    # meet (_sage_ffmat._vector_op); over QQ when either vector is over QQ.
    # A list or tuple is no vector: Sage's TypeError (it was added entry by
    # entry, or multiplied as a dot product)
    def _linear(self, entries, *others):
        # A linear combination in a shared subspace stays in it. An
        # ambient operand or a change of base ring loses that parent.
        return _over_qq(Vector(entries), self, *others)  # (_in_space)

    # (as in Sage a new vector)
    def __isub__(self, other):
        return self - other

    def __add__(self, other):
        if not isinstance(other, Vector):
            r = _no_vector(self, other, "+")
            if r is not None:
                return r
        if _poly_scalar(other):
            return NotImplemented
        if getattr(type(other), "_milp_vector", False) or type(other).__name__ == "ndarray":
            return NotImplemented
        if _is_ffvector(other):
            return _ffmat()._vector_op(self, other, "+")
        if not isinstance(other, Vector):
            # (a polynomial or other ring element is no vector: it was zipped as one)
            return NotImplemented
        if len(other) != len(self):
            _different_degrees(self, other, "+")
        r = self._linear((_norm(a + b) for a, b in zip(self, other)), other)
        if r._space is None and (self._space is not None or other._space is not None):
            from _sage_free_module import _joined
            return _joined(r, self, other)
        return r

    def __iadd__(self, other):
        """v += w is v = v + w, a new vector (a list's += appended w's
        entries, to every name of v).

        EXAMPLES::

            sage: v = vector([1, 2]); w = v; v += vector([3, 4]); v *= 2; v, w
            ((8, 12), (1, 2))
        """
        return self + other

    def __imul__(self, other):
        return self * other

    def __sub__(self, other):
        if not isinstance(other, Vector):
            r = _no_vector(self, other, "-")
            if r is not None:
                return r
        if _poly_scalar(other):
            return NotImplemented
        if getattr(type(other), "_milp_vector", False) or type(other).__name__ == "ndarray":
            return NotImplemented
        if _is_ffvector(other):
            return _ffmat()._vector_op(self, other, "-")
        if not isinstance(other, Vector):
            return NotImplemented
        if len(other) != len(self):
            _different_degrees(self, other, "-")
        r = self._linear((_norm(a - b) for a, b in zip(self, other)), other)
        if r._space is None and (self._space is not None or other._space is not None):
            from _sage_free_module import _joined
            return _joined(r, self, other)
        return r

    def __neg__(self):
        r = self._hazy_multiple(-1)
        return self._linear(-a for a in self) if r is None else r

    def _scalar_lift(self, other, op="*"):
        """Extend a rational matrix or vector to the scalar's field.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2)
            sage: w = a*vector([1, 2]); w, w.base_ring() is K, w.parent() == vector(K, [a, 2*a]).parent()
            ((a, 2*a), True, True)
            sage: (vector(QQ, [1/2, 2])/a).base_ring() is K
            True
        """
        if self.base_ring() not in (_sa().ZZ, _sa().QQ):
            return None
        F = _scalar_field(other)
        if F is None and op != "+" and self.base_ring() is _sa().QQ:
            # (Sage reduces a vector over QQ times a polynomial over GF(p),
            # and only that: 1/2 times one is a TypeError)
            P = other._ring if type(other).__name__ == "MPolynomial" else other.parent() if type(other).__name__ == "QuotientElement" else None
            if P is not None and _sa().is_prime(P.characteristic()):
                return Vector(map(P, list.__iter__(self)))
        if F is None:
            return _over_residues(self, other, op)
        return _sa().vector(F, list(self))

    def _series_multiple(self, s, left):
        from _sage_series import _series_multiple
        return _series_multiple(self, s, left)

    def _hazy_multiple(self, c, left=False, divide=False):
        # (series over unramified extensions of Qp)
        if len(self) and type(self[0]).__name__ == "Series":
            s = _sys.modules["_sage_series"]
            if s._padic_extension(self.base_ring()._base):
                return s._hazy_vector(self, c, left, divide)
        return None

    def __mul__(self, other):
        if type(other).__name__ == "Series" and not isinstance(self, SeriesVector):
            return self._series_multiple(other, False)
        r = self._hazy_multiple(other)
        if r is not None:
            return r
        if _is_symbolic_function(other):
            return NotImplemented  # (a callable vector, by its __rmul__)
        # A vector times a linear function gives a componentwise MILP
        # expression. Keep its comparison operators for vector constraints.
        if hasattr(type(other), "_milp_vector_product"):
            return other._milp_vector_product(self)
        if type(other).__name__ == "ndarray":
            return NotImplemented
        # (over SR, as a vector of polynomials is: entry by entry)
        poly = _poly_scalar(other) and not _is_sr(self.base_ring())
        if poly:
            other = _mp()._poly_action(self, other)
            if other is NotImplemented:
                return NotImplemented
        if _is_sr(getattr(self, "_ring", None)):
            other = _ffmat()._sr_entry(other)
        L = None if poly else self._scalar_lift(other)
        if L is not None:
            return L * other
        R = _strict_scalar_ring(self.base_ring(), other, self)
        if R is not None:
            return _sa().vector(R, list(self)) * other
        if _is_ffvector(other):
            return _ffmat()._vector_op(self, other, "*")
        if getattr(other, "_is_ffmatrix", False):
            # (the vector-matrix product over a finite or other field; it
            # was a scalar product, a vector of matrices)
            return other._vecmat(self)
        if isinstance(other, Matrix):
            # the vector-matrix product
            if len(self) != other.nrows():
                raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (self.parent(), other.parent()))
            if not len(self) and (R := _entries().empty_product_ring(self, other)) is not None:
                _ffmat()._admit_size(R, 1, other.ncols())
                return _sa().vector(R, [0] * other.ncols())
            held = _any_held(self, other)
            if held:
                _entries().meets_rationals(self, other)
            sv = _raw_entries(self)
            w = _lift_vector(Vector(_norm(sum((a * b for a, b in zip(sv, c)), 0)) for c in other._raw_columns()), self, other)
            # (over QQ when either factor is, integral entries too, as in
            # Sage: the correctness review's CORR-DE2-2)
            if held and (R := _entries().ring_beside_numbers(self, other, w)) is not None:
                return _sa().vector(R, w)
            if other._poly is not None or w._ring is not None or _is_sr(other._base) and _ffmat()._unrecorded(other):
                return _with_calls(_over_qq(w, self, other))
            if _is_sr(other._base) or _is_sr(self.base_ring()):
                w._ring = _sa().SR
            elif other._base is _sa().QQ or self.base_ring() is _sa().QQ:
                w._ring = _sa().QQ
            elif other._base is _sa().ZZ and self._ring is _sa().ZZ:
                w._ring = _sa().ZZ
            if _sr_operand(self) or _sr_operand(other):
                w._ring = _sa().SR
            return _with_calls(w)
        _no_sequence(self, other, "*")
        if isinstance(other, _SEQUENCES) and not isinstance(other, Vector):
            raise TypeError("unsupported operand type(s) for *: '%s' and '%s'" % (type(self).__name__, type(other).__name__))
        if isinstance(other, Vector):
            # the dot product
            if len(other) != len(self):
                _different_degrees(self, other, "*")
            if not len(self) and (R := _entries().empty_product_ring(self, other)) is not None:
                return R(0)
            return _qq_scalar(_norm(sum(a * b for a, b in zip(self, other))), self, other)
        w = None if poly else _scale_poly_vector(self, other)
        if w is not None:
            return w
        if poly:
            w = Vector(_norm(a * other) for a in self)
            w._ring = other.parent()
            return w
        return self._linear((_norm(a * other) for a in self), other)

    def __rmul__(self, other):
        if type(other).__name__ == "Series" and not isinstance(self, SeriesVector):
            return self._series_multiple(other, True)
        r = self._hazy_multiple(other, True)
        if r is not None:
            return r
        # A subclass on the right can receive the product first.
        if isinstance(other, Vector) or _is_ffvector(other):
            return other.__mul__(self)
        if _poly_scalar(other):
            return self * other
        if _is_sr(self._ring):
            other = _ffmat()._sr_entry(other)
        L = self._scalar_lift(other)
        if L is not None:
            return other * L
        # (list * vector: the list repeated by each entry; Sage's TypeError)
        _no_sequence(other, self, "*")
        R = _strict_scalar_ring(self.base_ring(), other, self)
        if R is not None:
            return other * _sa().vector(R, list(self))
        w = _scale_poly_vector(self, other)
        if w is not None:
            return w
        if isinstance(other, _SEQUENCES):
            raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (type(other), self.parent()))
        return self._linear((_norm(other * a) for a in self), other)

    def __truediv__(self, other):
        if type(other).__name__ == "Series":
            # (times the inverse, over the Laurent series ring when it is no power series, as Sage)
            return self._series_multiple(~other, False)
        r = self._hazy_multiple(other, divide=True)
        if r is not None:
            return r
        if type(other).__name__ == "ndarray":
            raise TypeError("unsupported operand parent(s) for /: '%s' and '%s'" % (self.parent(), type(other)))
        if isinstance(other, Matrix) or isinstance(other, _loaded("_sage_ffmat", "FFMatrix")):
            r = _ffmat()._nf_divide(self, other)
            if r is not None:
                return r
            # (by a matrix: X with X*other = self, as Sage)
            from _sage_ffmat_more import _matrix_divide
            return _matrix_divide(self, other)
        if _poly_scalar(other):
            if _is_sr(self.base_ring()):
                return self * (1 / other)
            scalar = _mp()._poly_action(self, other, divide=True)
            return NotImplemented if scalar is NotImplemented else Vector.__mul__(self, scalar)
        nf = _sys.modules.get("_sage_nf")
        if nf is not None and isinstance(other, nf.NumberFieldElement) and not other:
            raise ZeroDivisionError("division by zero")
        L = self._scalar_lift(other)
        if L is not None:
            # (by the inverse, as Sage: v/CDF(1, 2) is v times 1/CDF(1, 2))
            F = _scalar_field(other)
            return L / other if F is None else L * (F(1) / other)
        if _is_sr(getattr(self, "_ring", None)):
            other = _ffmat()._sr_entry(other)
        R = _strict_scalar_ring(self.base_ring(), other, self)
        if R is not None:
            return _sa().vector(R, list(self)) / other
        if isinstance(other, (int, _F)) and not isinstance(other, bool) and other == 0:
            raise ZeroDivisionError("rational division by zero")
        w = _scale_poly_vector(self, other, divide=True)
        if w is not None:
            return w
        try:
            w = Vector(_norm(_F(a) / _F(other)) for a in self)
        except (TypeError, ValueError):
            w = None
        if w is not None:
            # (a quotient of rationals is a vector over QQ, integral entries
            # too: vector([2, 4]) / 2 is (1, 2) over QQ, the correctness review's CORR-DE2-2)
            w._ring = _sa().SR if _sr_operand(self) else _sa().QQ
            return _in_space(w, (self, other))
        else:
            if _is_symbolic_function(other):
                return NotImplemented
            w = Vector(_norm(a / other) for a in self)
            # (over the fractions of the ring, though other be 1)
            w = _lift_vector(w, _sa().QQ(1)) if isinstance(other, (int, _F)) or _is_rational(other) else w
            return _over_qq(w, self, other) if _poly_base(self._ring) else _over_qq(w, self)

    def __rtruediv__(self, other):
        if isinstance(other, int) and other == 0:
            return _zero_over(self)
        if _is_scalar(other):
            # (Sage's coercion error, by the two parents)
            raise TypeError("unsupported operand parent(s) for /: '%s' and '%s'" % (_sa().parent(other), self.parent()))
        return NotImplemented

    def __rpow__(self, b):
        if _is_scalar(b):
            raise TypeError("unsupported operand parent(s) for ^: '%s' and '%s'" % (_sa().parent(b), self.parent()))
        return NotImplemented

    # ---- symbolic entries
    def _is_symbolic(self):
        return any(_is_expression(a) for a in self)

    def __call__(self, *args, **kw):
        """Substitute in the (symbolic) entries.

        EXAMPLES::

            sage: var('t'); r = vector((2*t, t^2, t^3/4)); r(t=5)
            t
            (10, 25, 125/4)
        """
        from _sage_expr import _expr
        if self._ring is not None and (args or kw) and _polynomials_ring(self) is not None:
            return _mp()._called(self, args, kw)
        if args and not kw and len(args) == 1 and isinstance(args[0], dict):
            kw = {str(k): v for k, v in args[0].items()}
            args = ()
        if args:
            names = sorted({n for a in self for n in _expr(a)._names()})
            if len(args) != len(names):
                raise ValueError("the number of arguments must be %d" % len(names))
            kw = dict(zip(names, args))
        return Vector(_norm(_expr(a).subs(**kw)) for a in self)

    def subs(self, *args, **kw):
        """Substitution in each entry (also substitute); for a vector of
        polynomials in its own ring, as Sage.

        EXAMPLES::

            sage: x = polygen(QQ); v = vector([x, x^2 + 1]); v.subs(x=2), v.subs(x=2).base_ring() is v.base_ring(), v(2).base_ring()
            ((2, 5), True, Rational Field)
            sage: v(polygen(QQ, 'y')), v(0.5)
            ((y, y^2 + 1), (0.500000000000000, 1.25000000000000))
            sage: v.subs(x=QuadraticField(2).gen())
            Traceback (most recent call last):
            ...
            TypeError: Unable to coerce a to a rational
        """
        P = self._ring
        if P is None or not any(type(x).__name__ in _POLYNOMIALS for x in self):
            return self(*args, **kw)
        return _mp()._vector_subs(P, self, args, kw)

    substitute = subs

    def diff(self, *args):
        """The derivative of the entries.

        EXAMPLES::

            sage: var('t'); vector((2*t, t^2, t^3/4)).diff(t)
            t
            (2, 2*t, 3/4*t^2)
        """
        from _sage_expr import _expr
        return Vector(_norm(_expr(a).diff(*args)) for a in self)

    derivative = differentiate = diff

    def integral(self, *args, **kw):
        """The integral of the entries.

        EXAMPLES::

            sage: var('t'); vector((1, 2*t)).integral(t)
            t
            (t, t^2)
        """
        from _sage_expr import integrate
        return Vector(_norm(integrate(a, *args, **kw)) for a in self)

    integrate = integral

    def n(self, prec=None, digits=None):
        """The numerical values of the entries.

        EXAMPLES::

            sage: vector((1/3, sqrt(2))).n()
            (0.333333333333333, 1.41421356237310)
        """
        sa = _sa()
        return Vector(sa.n(a, prec=prec, digits=digits) for a in self)

    numerical_approx = N = n

    def simplify_full(self):
        """Simplify the entries.

        EXAMPLES::

            sage: vector((sin(x)^2 + cos(x)^2, x)).simplify_full()
            (1, x)
        """
        from _sage_expr import _expr
        return Vector(_norm(_expr(a).simplify_full()) for a in self)

    simplify = simplify_full

    def expand(self):
        """Expand the entries.

        EXAMPLES::

            sage: vector(((x + 1)^2, x)).expand()  # sagebrush only
            (x^2 + 2*x + 1, x)
        """
        from _sage_expr import _expr
        return Vector(_norm(_expr(a).expand()) for a in self)

    def function(self, *args):
        """The callable vector of the entries.

        EXAMPLES::

            sage: var('t'); vector((cos(t), sin(t))).function(t)
            t
            t |--> (cos(t), sin(t))
        """
        return SymbolicFunction(self, args)

    def cross_product(self, other):
        """The cross product of vectors of length 3.

        EXAMPLES::

            sage: vector([1, 0, 0]).cross_product(vector([0, 1, 0]))
            (0, 0, 1)
        """
        if _is_ffvector(other):
            return _ffmat()._vector_op(self, other, "cross")
        if _is_symbolic_function(other):
            return other._wrap(self.cross_product(_plain(other)))
        if not isinstance(other, Vector):
            # (a list, tuple or other iterable is no vector: Sage's TypeError)
            raise TypeError("Cross product only defined for vectors, not %s" % (type(other),))
        a, b = self, other
        if not (len(a) == len(b) and len(a) in (3, 7)):
            raise TypeError("Cross product only defined for vectors of length three or seven, not (%d and %d)" % (len(a), len(b)))
        r = _over_qq(Vector(_norm(x) for x in _ffmat()._cross(a, b)), self, other)
        r._space = None  # (not in the subspace that holds self and other)
        return r

    def base_ring(self):
        """ZZ, QQ or QQbar, from the entries.

        EXAMPLES::

            sage: vector([1, 2]).base_ring(), vector([1/2, 2]).base_ring()
            (Integer Ring, Rational Field)
        """
        sa = _sa()
        r = getattr(self, "_ring", None)
        if r is not None:
            return r
        import _sage_qqbar
        r = _held_ring((self,))
        if r is not None:
            return r
        if any(isinstance(x, _sage_qqbar.AlgebraicNumber) for x in self):
            return _sage_qqbar.QQbar
        if all(isinstance(x, int) for x in self):
            return sa.ZZ
        try:
            [_F(x) for x in self]
            return sa.QQ
        except (TypeError, ValueError):
            # (the one ring of the entries, integers beside them: an interval field, a quotient ring)
            P = [_ffmat()._scalar_parent(x) for x in self if not isinstance(x, int)]
            return P[0] if P[0] is not None and all(R is P[0] for R in P) else sa.SR

    def parent(self):
        """The ambient space.

        EXAMPLES::

            sage: vector([1, 2, 3]).parent()
            Ambient free module of rank 3 over the principal ideal domain Integer Ring
            sage: vector(QQ, [1, 2, 3]).parent()
            Vector space of dimension 3 over Rational Field

        A basis vector of a subspace, its multiples and their sums are in the
        subspace::

            sage: V = matrix(QQ, [[1, 0]]).right_kernel(); v = V.basis()[0]
            sage: v.parent() is V, (v/2 - 3*v).parent() == V, (v + vector(QQ, [1, 1])).parent() == V
            (True, True, False)
        """
        if self._space is not None:
            return self._space
        from _sage_free_module import _AmbientZZ, _AmbientOther, VectorSpace_QQ
        sa = _sa()
        R = self.base_ring()
        if R is sa.ZZ:
            return _AmbientZZ(len(self))
        if R is sa.QQ:
            return VectorSpace_QQ(len(self))
        if type(R).__name__ == "SeriesRing_" and not R._laurent:
            return SeriesModule(R, len(self))
        # (SR also stands for a ring that isn't recorded)
        return _AmbientOther(R, len(self), not _is_sr(R) or self._ring is not None or any(type(x).__name__ == "Expression" for x in self))

    def degree(self):
        """The number of entries.

        EXAMPLES::

            sage: vector([1, 2, 3]).degree()
            3
        """
        return _sa().Integer(len(self))

    def list(self):
        """The entries.

        EXAMPLES::

            sage: vector([1, 2]).list()
            [1, 2]
        """
        return list(self)

    def dot_product(self, other):
        """The dot product.

        EXAMPLES::

            sage: vector([1, 2, 3]).dot_product(vector([4, 5, 6]))
            32
        """
        if _is_ffvector(other):
            return _ffmat()._vector_op(self, other, "dot")
        if _is_symbolic_function(other):
            return other._wrap(self.dot_product(_plain(other)))
        if not isinstance(other, Vector):
            # (a list or tuple is no vector: Sage's TypeError; it was summed as one)
            raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (self.parent(), type(other)))
        if len(other) != len(self):
            raise ArithmeticError("degrees (%d and %d) must be the same" % (len(self), len(other)))
        # (over QQ when either vector is: Vector(other) drops other's ring)
        return _qq_scalar(self * Vector(other), self, other)

    def norm(self, p=2):
        """The p-norm: for p = 2 the Euclidean norm, exact (in QQ when it is
        rational, else symbolic); over ZZ and QQ also p = Infinity (the
        largest absolute value) and any integer p >= 1 whose norm is
        rational.

        EXAMPLES::

            sage: vector([3, 4]).norm(), vector([3, 4]).norm().parent()
            (5, Rational Field)
            sage: vector([3, -4]).norm(1), vector([3, -4]).norm(Infinity)
            (7, 4)
            sage: vector([3, 4]).norm(3)  # sagebrush only (Sage: 91^(1/3))
            Traceback (most recent call last):
            ...
            NotImplementedError: the 3-norm of this vector is not rational: symbolic roots other than square roots are not available in sagebrush yet
            sage: vector([3, 4]).norm(10^9)  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: the 1000000000-norm of this vector has p-th powers of more than 4194304 bits: not available in sagebrush yet
        """
        if p != 2 or not self._is_symbolic():
            return self._rational_norm(p)
        if self._is_symbolic():
            # Sage's norm over SR: sqrt(sum |a|^2)
            sa = _sa()
            import _sage_matrix_more
            from _sage_expr import _expr
            return sa.sqrt(sum(_norm(abs(_expr(a))) ** 2 for a in self)).simplify_rational() if False else \
                _sage_matrix_more._sqrt_content(sum(abs(_expr(a)) ** 2 for a in self))
        return _sa().sqrt(sum(a * a for a in self))

    def _rational_norm(self, p):
        """The p-norm of a vector over ZZ or QQ, as Sage: the largest
        absolute value, in the vector's ring, for p = Infinity; else in QQ
        when it is rational (the p-th root of the sum of the p-th powers),
        sqrt(sum) for p = 2; NotImplementedError otherwise."""
        sa = _sa()
        R = self.base_ring()
        ff = _ffmat()
        if not list.__len__(self):
            # (Sage's identities for an empty vector: 0 in QQ, before any
            # ring's own norm; vector(SR, []).norm() is 0 in QQ)
            return ff._p_norm([], p, None)
        if (R is not sa.ZZ and R is not sa.QQ) or not all(isinstance(a, int) or type(a).__name__ == "Rational" for a in self):
            if _is_padic(R):
                # (from the p-adic absolute values)
                return sa.vector(sa.QQ, [a.abs() for a in self]).norm(p)
            if p == 2:
                r = sa.sqrt(sum(a * a for a in self))
                return sa.SR(r) if _is_sr(R) else r
            raise NotImplementedError("the %s-norm of a vector over %r is not available in sagebrush yet" % (p, R))

        def root(s, q):
            if not (isinstance(q, int) or type(q).__name__ == "Integer"):
                raise NotImplementedError("the %s-norm of a vector over %r is not available in sagebrush yet" % (q, R))
            f, q = _F(s), int(q)
            a, b = _exact_root(f.numerator, q), _exact_root(f.denominator, q)
            if a is not None and b is not None:
                return sa.QQ(_F(a, b))
            if q == 2:
                return sa.sqrt(_norm(f))
            raise NotImplementedError("the %d-norm of this vector is not rational: symbolic roots other than square roots are not available in sagebrush yet" % q)
        vals = [abs(a) for a in self]
        if ff._inf_sign(p) > 0:
            m = max(vals)
            return sa.QQ(m) if R is sa.QQ else sa.Integer(m)

        def check(vals, q):
            # (the p-th powers' size, from bit lengths, before any is made)
            if isinstance(q, int) or type(q).__name__ == "Integer":
                bits = max(_F(a).numerator.bit_length() + _F(a).denominator.bit_length() for a in vals)
                if int(q) * bits > ff._EXACT_NORM_BITS:
                    raise NotImplementedError("the %d-norm of this vector has p-th powers of more than %d bits: not available in sagebrush yet" % (int(q), ff._EXACT_NORM_BITS))
        return ff._p_norm(vals, p, root, check)


def _exact_root(n, k):
    """The integer r >= 0 with r^k = n >= 0, else None."""
    if n < 2:
        return n
    r = 1 << -(-n.bit_length() // k)  # >= the root
    while True:
        t = ((k - 1) * r + n // r ** (k - 1)) // k
        if t >= r:
            break
        r = t
    return r if r ** k == n else None


def _no_sequence(u, v, op):
    """Sage's TypeError for u op v when either is a list or tuple that is no
    vector (Python's list arithmetic ran instead, or entry-by-entry sums), or
    an element of an additive group, which only integers multiply."""
    if any(isinstance(x, (list, tuple)) and not isinstance(x, Vector) or getattr(type(x), "_no_scalar", False) for x in (u, v)):
        P = lambda x: type(x) if isinstance(x, (list, tuple)) and not isinstance(x, Vector) else x.parent()
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, P(u), P(v)))


def _polynomial_scalar(c):
    """Whether c is a scalar of a ring whose matrices keep their entries as
    they are (a polynomial, a rational function)."""
    if isinstance(c, (int, _F, float, complex, str, list, Matrix)) or c is None or type(c).__name__ in ("Rational", "Expression"):
        return False
    if getattr(type(c), "_is_vector", False):
        return False  # (a vector's space has gen() and base_ring() too)
    P = getattr(c, "parent", None)
    return callable(P) and hasattr(P(), "gen") and hasattr(P(), "base_ring") and _ffmat()._ring_class(P()) is None


def _strict_scalar_ring(base, s, holder=None):
    """The ring where a vector or matrix over ZZ or QQ (base) meets the
    scalar s when s is an element of GF(q), Z/n, a number field, AA or
    QQbar: Sage's coercion (_sage_ffmat._vector_pushout), so that
    vector(ZZ, [1, 0]) * GF(5)(2) is over GF(5) (it was over SR, and a
    matrix was over QQ); None for any other operand."""
    sa = _sa()
    if (base is not sa.ZZ and base is not sa.QQ and not _is_sr(base)) or isinstance(s, (int, _F, list, tuple, Matrix)) or type(s).__name__ in ("Rational", "Expression"):
        return None
    f = _ffmat()
    P = f._scalar_parent(s)
    if type(P).__name__ == "RealIntervalField_" and not _is_sr(base):
        return P
    if P is None or f._ring_class(P) not in ("mod", "nf", "AA", "QQbar"):
        return None
    if _is_sr(base) and holder is not None and f._nf()._loose(holder):
        # (its entries' ring isn't recorded: polynomials times GF(7)(3))
        return None
    if _is_sr(base):
        # (SR meets no GF(q) or Z/n, nor a number field without an
        # embedding, in Sage: TypeError; the entries were multiplied in SR)
        if f._ring_class(P) == "mod" or f._ring_class(P) == "nf" and not _sys.modules["_sage_nf"]._nf_embedded(P):
            raise TypeError("unsupported operand parent(s): '%s' and '%s'" % (base, P))
        return None
    # (None where they do not meet, QQ and GF(q): the operation's own rules,
    # as before; Sage converts there, M / GF(7)(3) over QQ is over GF(7))
    return f._vector_pushout(base, P)


def _different_degrees(u, v, op):
    """Sage's error for vectors of different degrees: TypeError naming
    their parents (ArithmeticError, as before, with a list)."""
    if isinstance(v, Vector) and not isinstance(v, SeriesVector) and not isinstance(u, SeriesVector):
        raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (op, u.parent(), v.parent()))
    raise ArithmeticError("vectors of different lengths")


def _is_ffvector(v):
    return type(v).__name__ == "FFVector"


def _ffmat():
    import _sage_ffmat
    return _sage_ffmat


# (engine-bypass audit #1: the multiply-adds from which a QQ product takes the
# engine's integer product, the report's crossovers)
_QQ_MATMUL_MIN, _QQ_MATVEC_MIN = 512, 64


def _qq_engine_product(M, rows, work, threshold, other_base):
    """M's rows times `rows` by sagebrush.linalg.matmul_qq, when M is over QQ
    or ZZ, the other operand's ring (other_base: None for a vector whose
    ring its entries decide) is QQ, ZZ or None, every entry is an int or a
    rational, some entry is not an integer (ZZ by ZZ keeps its own route),
    the product has at least `threshold` multiply-adds and its text fits a
    quarter of the heap figure; else None, and the caller multiplies entry by
    entry."""
    sa = _sa()
    if work < threshold or M._base not in (sa.QQ, sa.ZZ) or other_base not in (sa.QQ, sa.ZZ, None):
        return None
    from _sagebrush_lib import linalg
    kind, frac = linalg._kind, False
    for r in (M._rows, rows):
        for row in r:
            for x in row:
                k = kind(type(x))
                if k == 2:
                    return None
                frac = frac or k == 1
    if not frac:
        return None
    import _capacity
    return linalg.matmul_qq(M._rows, rows, _capacity.heap_figure() // 4)


def _with_calls(v):
    """The vector v; a callable vector when it has a callable expression."""
    return SymbolicFunction(v, _arguments(list.__iter__(v))) if SymbolicFunction in map(type, list.__iter__(v)) else v


def _over_qq(r, *operands):
    """The vector r, with QQ as its ring when an operand is a vector over
    QQ or a rational number and r's entries are rational (Sage keeps QQ:
    vector(QQ, [1, 2]) + vector(QQ, [1, 2]) is over QQ, not ZZ); with SR
    when an operand is a vector over SR."""
    sa = _sa()
    if r._ring is not None and _ffmat()._poly_ring(r._ring):
        return r  # (over the ring where the operands met, _over_one)
    _lift_vector(r, *operands)
    if any(_sr_operand(o) for o in operands):
        r._ring = sa.SR
        return _in_space(r, operands)
    if isinstance(operands[0], Vector) and _poly_base(operands[0]._ring):
        r._ring = operands[0]._ring
    if len(operands) > 1 and isinstance(operands[1], Vector) and _poly_base(operands[1]._ring):
        r._ring = operands[1]._ring if r._ring is None else _ffmat()._vector_pushout(r._ring, operands[1]._ring)
    elif len(operands) > 1 and r._ring is not None and not _is_sr(r._ring) and len(r):
        # (a scalar whose ring _scale_poly_vector doesn't know: the entries tell)
        E = _ffmat()._scalar_parent(list.__getitem__(r, 0))
        if E is not None and E is not sa.ZZ and E is not sa.QQ:
            r._ring = E
    if r._ring is not None:
        return _in_space(r, operands)
    if any(_sr_operand(o) for o in operands):
        r._ring = sa.SR
    elif any(_qq_operand(o) for o in operands) and all(isinstance(x, int) or type(x).__name__ == "Rational" for x in r):
        r._ring = sa.QQ
    elif all(o._ring is sa.ZZ if isinstance(o, Vector) else isinstance(o, int) for o in operands) and all(isinstance(x, int) for x in list.__iter__(r)):
        # (known, not told by the entries: an assigned 1/2 is refused)
        r._ring = sa.ZZ
    return _in_space(r, operands)


def _in_space(r, operands):
    vectors = [x for x in operands if isinstance(x, Vector)]
    if vectors:
        S = vectors[0]._space
        if S is not None and all(x._space == S for x in vectors) and r.base_ring() is S.base_ring():
            r._space = S
    return r


def _qq_operand(o):
    sa = _sa()
    if isinstance(o, Vector):
        return not isinstance(o, SeriesVector) and o.base_ring() is sa.QQ
    return isinstance(o, _F) or type(o).__name__ == "Rational"


def _entry_product(a, b):
    """The product of two entries: a matrix with series among its entries has their ring's exact 0 for the
    number 0, so that 0 times O(t) is 0, as in Sage, where the number 0 times O(t) is O(t).

    EXAMPLES::

        sage: R.<t> = QQ[[]]; M = matrix(2, [1 + O(t), 0, 0, t + O(t^5)]); M^2, M*M == M^2
        (
        [   1 + O(t)           0]
        [          0 t^2 + O(t^6)], True
        )
    """
    if type(b).__name__ == "Series" and isinstance(a, (int, _F)) and not a:
        return b.parent()(0)
    if type(a).__name__ == "Series" and isinstance(b, (int, _F)) and not b:
        return a.parent()(0)
    return a * b


def _sr_operand(o):
    # (a vector or matrix over SR; not a matrix of polynomials, whose SR
    # stands for a ring that isn't recorded)
    if isinstance(o, Matrix):
        return _is_sr(o._base) and not _ffmat()._unrecorded(o)
    if not isinstance(o, Vector) or isinstance(o, SeriesVector):
        return False
    R = getattr(o, "_ring", None)
    return _is_sr(R) or R is None and any(type(x).__name__ == "Expression" for x in list.__iter__(o))


def _qq_scalar(x, *operands):
    """x, in QQ when it is rational and either vector is over QQ; in SR
    when either is over SR.

    TESTS::

        sage: v = vector([1, 2]); (v*v)/2, v.dot_product(v)/2  # (a float in CPython)
        (5/2, 5/2)
    """
    if any(_sr_operand(o) for o in operands):
        return _symbolic_entry(x)
    if type(x).__name__ == "Series":
        x = _in_one_series_ring([[x]], *operands)[0][0]
    if (isinstance(x, int) or type(x).__name__ == "Rational") and any(_qq_operand(o) for o in operands if isinstance(o, Vector)):
        return _sa().QQ(x)
    return x


# (a power's entries and all of them together, in bits: HARD-CA8-1)
_POW_ENTRY_BITS = 1 << 21
_POW_TOTAL_BITS = 1 << 23


def _base_extend(obj, R):
    # SR accepts ring elements but does not implement the parent map API.
    from _sage_ffmat_more import _coerces
    S = obj.base_ring()
    if R is S or R == S:
        return obj
    if _is_sr(R):
        if isinstance(obj, (Matrix, _ffmat().FFMatrix)) and getattr(S, "characteristic", lambda: 0)():
            m, n = obj.dimensions()
            if m and n:
                raise TypeError("positive characteristic not allowed in symbolic computations")
            return Matrix(R, [[] for _ in range(m)], n)
    else:
        target = R.base_ring() if _ffmat()._poly_ring(R) else R
        if target is _sa().ZZ and S is _sa().QQ:
            raise TypeError("no base extension defined")
        if not (target == S or _coerces(S, R) or _coerces(S, target)):
            raise TypeError("no base extension defined")
    return obj.change_ring(R)


def _empty_space_list(space):
    # Only enumerated matrix spaces expose list(), even in dimension zero.
    R = space.base_ring()
    if R is _sa().ZZ or getattr(R, "is_finite", lambda: False)():
        return [space(0)]
    raise AttributeError("'MatrixSpace_with_category' object has no attribute 'list'")


class MatrixSpace_:
    """The space of m x n matrices over a ring.

    EXAMPLES::

        sage: M = MatrixSpace(QQ, 2); M
        Full MatrixSpace of 2 by 2 dense matrices over Rational Field
        sage: M([1, 2, 3, 4])
        [1 2]
        [3 4]
    """
    _sparse = False  # (sparse=True changes only how a dict is read)

    def __init__(self, base, nrows, ncols):
        nrows, ncols = _dimensions(nrows, ncols)
        self._base, self._nrows, self._ncols = base, nrows, ncols

    def __repr__(self):
        # the base ring as it is (every other ring printed as the
        # Rational Field: MatrixSpace(GF(5)['x'], 3) in the sagebook, p. 98)
        return "Full MatrixSpace of %d by %d dense matrices over %r" % (self._nrows, self._ncols, self._base)

    def __contains__(self, x):
        return _matrix_member(self, x)

    def __call__(self, entries=0):
        """A matrix of the space from a list of entries (or rows).

        EXAMPLES::

            sage: MatrixSpace(ZZ, 2, 3)([1, 2, 3, 4, 5, 6])
            [1 2 3]
            [4 5 6]
            sage: MatrixSpace(ZZ, 2)({(1, 0): 1, (-1, 0): 0}).is_zero()  # the last entry given for a position
            True
        """
        if isinstance(entries, dict):
            return matrix(self._base, self._nrows, self._ncols, entries, sparse=self._sparse)
        return matrix(self._base, self._nrows, self._ncols, entries)

    def base_extend(self, R):
        """Change the base along a canonical map to R."""
        return _entries().base_extend(self, R)

    def change_ring(self, R):
        """The same dimensions over R."""
        return _sa().MatrixSpace(R, self._nrows, self._ncols)

    def list(self):
        if not self._nrows or not self._ncols:
            return _empty_space_list(self)
        raise NotImplementedError("cannot list an infinite set")

    def basis(self):
        """The matrices with one entry 1, a family indexed by (i, j).

        EXAMPLES::

            sage: B = MatrixSpace(QQ, 3).basis(); len(B)
            9
            sage: B[0, 1]
            [0 1 0]
            [0 0 0]
            [0 0 0]
        """
        return _MatrixBasis(self)

    def zero(self):
        """The zero matrix.

        EXAMPLES::

            sage: MatrixSpace(QQ, 2, 3).zero()
            [0 0 0]
            [0 0 0]
            sage: MatrixSpace(QQ, 2, 3).zero().is_immutable()
            True
        """
        m = matrix(self._base, self._nrows, self._ncols, 0)
        m.set_immutable()
        return m

    zero_matrix = zero

    def nrows(self):
        """The number of rows.

        EXAMPLES::

            sage: MatrixSpace(QQ, 2, 3).nrows(), MatrixSpace(QQ, 2, 3).ncols()
            (2, 3)
        """
        return self._nrows

    def ncols(self):
        """The number of columns.

        EXAMPLES::

            sage: MatrixSpace(QQ, 2, 3).ncols()
            3
        """
        return self._ncols

    def dims(self):
        """(nrows, ncols).

        EXAMPLES::

            sage: MatrixSpace(QQ, 2, 3).dims()
            (2, 3)
        """
        return (self._nrows, self._ncols)

    def base_ring(self):
        """The base ring.

        EXAMPLES::

            sage: MatrixSpace(QQ, 2).base_ring()
            Rational Field
        """
        return self._base

    def dimension(self):
        """nrows * ncols.

        EXAMPLES::

            sage: MatrixSpace(QQ, 2, 3).dimension()
            6
        """
        return _sa().Integer(self._nrows * self._ncols)

    def random_element(self, density=None, num_bound=None, den_bound=None, x=None, y=None, **kwds):
        """A random matrix, with random_matrix()'s options.

        EXAMPLES::

            sage: MatrixSpace(QQ, 3).random_element().parent()
            Full MatrixSpace of 3 by 3 dense matrices over Rational Field
        """
        return random_matrix(self._base, self._nrows, self._ncols, density=density, num_bound=num_bound, den_bound=den_bound, x=x, y=y, **kwds)

    def __eq__(self, o):
        return isinstance(o, MatrixSpace_) and (o._base, o._nrows, o._ncols) == (self._base, self._nrows, self._ncols)

    def __hash__(self):
        return hash((repr(self._base), self._nrows, self._ncols))

    def identity_matrix(self):
        """The identity matrix.

        EXAMPLES::

            sage: MatrixSpace(QQ, 3).identity_matrix()
            [1 0 0]
            [0 1 0]
            [0 0 1]
            sage: MatrixSpace(ZZ, 2, 3).identity_matrix()
            Traceback (most recent call last):
            ...
            TypeError: identity matrix must be square
        """
        if self._nrows != self._ncols:
            raise TypeError("identity matrix must be square")
        return identity_matrix(self._base, self._nrows)

    def one(self):
        """The identity matrix, immutable (a square space's one).

        EXAMPLES::

            sage: MS = MatrixSpace(ZZ, 2); MS.one(), MS.one().is_mutable(), MS.one() == 1
            (
            [1 0]
            [0 1], False, True
            )
        """
        m = self.identity_matrix()
        if hasattr(m, "set_immutable"):  # (GF(p) matrices have none yet)
            m.set_immutable()
        return m


class _MatrixBasis:
    """The standard basis of a matrix space, indexed by (i, j) (Sage's
    FiniteFamily)."""

    def __init__(self, space):
        self._space = space
        self._keys = [(i, j) for i in range(space._nrows) for j in range(space._ncols)]

    def __len__(self):
        return len(self._keys)

    def __getitem__(self, ij):
        S = self._space
        # (a key is one that is equal to a pair of indices: QQ(1) is, 1/2 and -1 aren't)
        if not isinstance(ij, tuple) or len(ij) != 2:
            raise KeyError(ij)
        i, j = (next((k for k in range(n) if k == t), None) for t, n in zip(ij, (S._nrows, S._ncols)))
        if i is None or j is None:
            raise KeyError(ij)
        m = matrix(S._base, [[int((a, b) == (i, j)) for b in range(S._ncols)] for a in range(S._nrows)])
        m.set_immutable()
        return m

    def __iter__(self):
        return (self[k] for k in self._keys)

    def keys(self):
        """The indices (i, j).

        EXAMPLES::

            sage: MatrixSpace(QQ, 1, 2).basis().keys()
            [(0, 0), (0, 1)]
        """
        return list(self._keys)

    def __repr__(self):
        return "Finite family {" + ", ".join("%r: %r" % (k, self[k]) for k in self._keys) + "}"


def MatrixSpace(base, nrows, ncols=None, sparse=False):
    """The space of nrows x ncols matrices over base (square if ncols is None).

    EXAMPLES::

        sage: MatrixSpace(ZZ, 2, 3)
        Full MatrixSpace of 2 by 3 dense matrices over Integer Ring
        sage: d = {(0, 0): 1, (-1, 0): 0}; MatrixSpace(GF(5), 1)(d), MatrixSpace(GF(5), 1, sparse=True)(d)
        ([0], [1])
    """
    if _is_ff(base):
        return _ffmat().MatrixSpace(base, nrows, ncols, sparse)
    if _is_padic(base):
        import _sage_padic
        M = _sage_padic.PadicMatrixSpace(base, nrows, nrows if ncols is None else ncols)
    else:
        M = MatrixSpace_(base, nrows, nrows if ncols is None else ncols)
    M._sparse = bool(sparse)
    return M


def _count(k, n):
    """How many rows (or columns) of n an index k selects, without checking
    it: so that a block's shape is bounded before its indices are read."""
    if isinstance(k, slice):
        return len(range(n)[k])
    if isinstance(k, (list, tuple, range)):
        return len(k)
    return 1


def _read_key(k):
    """Matrix retrieval truncates scalar Sage rationals toward zero."""
    if isinstance(k, _F) and isinstance(k, _sa().Rational):
        t = int(k)
        # (Sage reads the truncated index as a C long, then a C int: its two OverflowErrors)
        if not -2 ** 63 <= t < 2 ** 63:
            raise OverflowError("Python int too large to convert to C long")
        if not -2 ** 31 <= t < 2 ** 31:
            raise OverflowError("value too large to convert to int")
        return t
    return k


def _select(k, n, err="matrix index out of range", count=None):
    """The rows (or columns) of n that an index k selects, and whether k
    was a single index: an integer (negative from the end), a slice, or a
    list or tuple of integers."""
    import operator
    # Vector inherits list here, but it is a value, not a list of indices.
    if isinstance(k, Vector):
        raise TypeError("index must be an integer")
    if isinstance(k, slice):
        return range(n)[k], False

    def one(i):
        # (a bool is the integer 0 or 1, as in Sage: CORR-552-2)
        if not isinstance(i, int) and not (hasattr(i, "__index__") and not isinstance(i, float)):
            raise TypeError("index must be an integer")
        i = operator.index(i)
        if i < -n or i >= n:
            raise IndexError(err)
        return i % n if n else i
    if isinstance(k, (list, tuple, range)):
        if count is None and type(k) in (list, tuple, range):
            return [one(i) for i in k], False
        # a subclass's len() may not be its length: read at most len(k) + 1
        # items, the length the block's shape was checked with, and refuse
        # a list that yields more or fewer (the hardening review's HARD-552-1: one that
        # claimed 1 and yielded 4.3 million indices passed the shape check)
        import itertools
        m = len(k) if count is None else count
        out = [one(i) for i in itertools.islice(iter(k), m + 1)]
        if len(out) != m:
            raise ValueError("an index list yielded %s items but has length %d" % ("more" if len(out) > m else len(out), m))
        return out, False
    return [one(k)], True


def _set_matrix_entries(M, ij, v, entry):
    """M[ij] = v, the entries converted by entry and written one after the
    other, row by row: as in Sage one that doesn't convert leaves those before
    it written.  The shapes are checked before, and v's entries are read
    before the first is written: M[::-1] = M reverses the rows.

    EXAMPLES::

        sage: A = matrix(QQ, 2, 2, range(4)); A[::-1] = A; A
        [2 3]
        [0 1]
        sage: try: A[0] = [7, 'x']
        ....: except TypeError: A
        [7 3]
        [0 1]
    """
    if M.is_immutable():
        raise ValueError("matrix is immutable; please change a copy instead (i.e., use copy(M) to change a copy of M).")
    pair = isinstance(ij, tuple)
    if pair and len(ij) != 2:
        raise IndexError("index can't have more than two components")
    i, j = ij if pair else (ij, slice(None))
    m, n = M.nrows(), M.ncols()
    if isinstance(i, int) and isinstance(j, int):
        if not (-m <= i < m and -n <= j < n):
            raise IndexError("index out of range")
        x = entry(v)
        M._rows[i][j] = x
        return

    h, w = _count(i, m), _count(j, n)
    _shape(h, w)
    _admit_plain_vector(w)
    # (where the module of the other matrices isn't loaded, neither M nor v is one of them)
    ff = _sys.modules.get("_sage_ffmat")
    other = ff is not None and isinstance(M, ff.FFMatrix)
    if other:
        ff._admit_size(M._base, h, w)
    rs, one_row = _select(i, m, "index out of range", h)
    cs, one_col = _select(j, n, "index out of range", w)
    if len(rs) != h or len(cs) != w:
        raise ValueError("selection changed size during assignment")
    if not h or not w:
        return
    if one_row and one_col:
        M._rows[rs[0]][cs[0]] = entry(v)
        return

    def check(size, expected, axis):
        if size != expected:
            raise IndexError("value does not have the right number of " + axis)

    if isinstance(v, Matrix) or ff is not None and isinstance(v, ff.FFMatrix):
        check(v.nrows(), h, "rows")
        check(v.ncols(), w, "columns")
        values = v._rows
    elif isinstance(v, Vector) or ff is not None and isinstance(v, ff.FFVector):
        if one_row:
            check(len(v), w, "columns")
            values = [v]
        elif one_col:
            check(len(v), h, "rows")
            values = [[v[k]] for k in range(h)]
        else:
            raise IndexError("value does not have the right dimensions")
    elif isinstance(v, (list, tuple)):
        values = [v] if not pair and one_row else v
        check(len(values), h, "rows")
        for k in range(h):
            check(len(values[k]), w, "columns")
    else:
        x = entry(v)
        values = None

    if values is not None:
        charge = ff._entry_charge(M._base) if other else None
        values = [[values[a][b] for b in range(w)] for a in range(h)]
    rows = M._rows
    for a, r in enumerate(rs):
        row = rows[r]
        for b, c in enumerate(cs):
            row[c] = x if values is None else entry(values[a][b])
        if values is not None and charge is not None:
            charge.row([row[c] for c in cs])


def _extract_block(M, rows, columns):
    def indices(items, size, axis):
        result = _bounded_list(items, what=axis + " indices")
        for k, index in enumerate(result):
            i = _operator.index(index)
            if i < 0 or i >= size:
                raise IndexError(axis + " index out of range")
            result[k] = i
        return result

    rs = indices(rows, M.nrows(), "row")
    cs = indices(columns, M.ncols(), "column")
    _shape(len(rs), len(cs))
    if not isinstance(M, Matrix):
        _ffmat()._admit_size(M._base, len(rs), len(cs))
    data = M._rows
    block = [[data[i][j] for j in cs] for i in rs]
    if isinstance(M, Matrix):
        return _as_held(M, Matrix(M._base, block, len(cs)))
    return _ffmat().FFMatrix(M._base, block, len(cs))


def _no_generalized(m, other):
    # A v = lambda B v: Sage solves it only over RDF and CDF (an exact
    # matrix's eigenmatrix_right(B) ignored B and gave a wrong answer); the
    # refusal in _sage_matrix_more, loaded on first use
    if other is not None:
        from _sage_matrix_more import refuse_generalized
        refuse_generalized(m)


def _set_column(M, j, values):
    if len(values) != M.nrows():
        raise ValueError("list of new entries must be of length %d (not %d)" % (M.nrows(), len(values)))
    if not 0 <= j < M.ncols():
        raise ValueError("column number must be between 0 and %d (inclusive), not %s" % (M.ncols() - 1, j))
    for i in range(M.nrows()):
        try:
            M[i, j] = values[i]
        except TypeError:
            from sage_all import parent
            raise TypeError("Cannot set column with %s elements over %s, use change_ring first."
                            % (parent(values[i]), M.base_ring())) from None


@_meet_symbolic
class Matrix(_ToNumPy):
    """A dense matrix over ZZ or QQ.

    EXAMPLES::

        sage: A = matrix(QQ, [[1, 2], [3, 4]]); A
        [1 2]
        [3 4]
        sage: A^-1, A.det(), A * A
        (
        [  -2    1]      [ 7 10]
        [ 3/2 -1/2], -2, [15 22]
        )

    Shapes must agree, and powers must be integral, as in Sage::

        sage: A + matrix(QQ, 3, 3, range(9))
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: 'Full MatrixSpace of 2 by 2 dense matrices over Rational Field' and 'Full MatrixSpace of 3 by 3 dense matrices over Rational Field'
        sage: identity_matrix(QQ, 2) * vector(QQ, [1, 2, 3])
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for *: 'Full MatrixSpace of 2 by 2 dense matrices over Rational Field' and 'Vector space of dimension 3 over Rational Field'
        sage: vector(QQ, [1, 2, 3]) * identity_matrix(QQ, 2)
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for *: 'Vector space of dimension 3 over Rational Field' and 'Full MatrixSpace of 2 by 2 dense matrices over Rational Field'
        sage: A * [1, 2]
        Traceback (most recent call last):
        ...
        TypeError: can't multiply sequence by non-int of type 'sage.matrix.matrix_rational_dense.Matrix_rational_dense'
        sage: A^(4/2) == A^2
        True
        sage: A^(1/2)
        Traceback (most recent call last):
        ...
        NotImplementedError: non-integral exponents not supported
        sage: A^2.0
        Traceback (most recent call last):
        ...
        NotImplementedError: non-integral exponents not supported
        sage: matrix(ZZ, [[1, 2], [3, 4]])^(1/2)
        Traceback (most recent call last):
        ...
        NotImplementedError: the given exponent is not supported

    Entries convert into the base ring, strings as QQ(s) and ZZ(s) read them::

        sage: matrix(QQ, [[1, "1/2"], [" 3 ", None]])
        [  1 1/2]
        [  3   0]
        sage: matrix(QQ, [[1, "a"]])
        Traceback (most recent call last):
        ...
        TypeError: unable to convert 'a' to a rational
        sage: matrix(QQ, [[1, "0.5"]])
        Traceback (most recent call last):
        ...
        TypeError: unable to convert '0.5' to a rational
        sage: matrix(ZZ, [[1, "3/1"]])
        Traceback (most recent call last):
        ...
        TypeError: unable to convert '3/1' to an integer
        sage: matrix([[1, "a"]])
        Traceback (most recent call last):
        ...
        TypeError: no common canonical parent for objects with parents: 'Integer Ring' and '<class 'str'>'
    """
    # (_poly: the ring of the entries of a matrix of polynomials, whose _base is SR)
    __slots__ = ("_base", "_rows", "_subdiv", "_nc", "_immutable", "_poly")
    # (the ring that a matrix made by a join records, _sage_join.Matrix; None
    # for every other one, Magma's subclasses too)
    _over = None

    def __init__(self, base, rows, ncols=None):
        # read boundedly and check the shape before converting anything
        rows = _read_rows(rows)
        width = ncols if ncols is not None else (len(rows[0]) if rows else 0)
        _shape(len(rows), width)
        # rows of one length (a ragged [[1, 2], [3]] lost the 2 on
        # transposing: the systematic review's API-F6), checked before
        # any entry is converted
        if any(len(r) != width for r in rows):
            raise ValueError("the rows of a matrix must have the same length")
        if base is _sa().QQ or base is _sa().ZZ:
            # (a string entry converts as QQ(s) or ZZ(s) do, '1/2' in QQ, and
            # an unconvertible one is Sage's TypeError; it was kept as a
            # string entry.  None is 0, as in Sage)
            rows = _exact_rows(base, rows)
        self._poly, rows = _one_ring(_in_one_series_ring(rows)) if _is_sr(base) else (None, rows)
        if self._poly is not None or _is_sr(base) and _held_ring(rows) is not None:
            self._rows = [list(r) for r in rows]
        elif _is_sr(base):
            # (an inexact number is SR's inexact number, as Sage: matrix(SR,
            # [[1.0/3]]) is 0.333333333333333, not the exact binary fraction)
            # (a number in SR as Sage converts it, never kept as it is: a
            # Python float stays one, SR(0.1r); an inexact number is SR's; an
            # algebraic number its exact form, or NotImplementedError)
            I = _sa().I  # (the name I is an element of QQ[I])
            number = lambda x: type(x) in (float, complex) or _inexact_parent(x) is not None or _algebraic_element(x)
            self._rows = _one_arguments([[_sa().SR(x) if x is I else _sr_entry(x) if number(x) else _norm(x) for x in r] for r in rows])
        else:
            self._rows = [[_norm(x) for x in r] for r in rows]
        if base is _sa().QQ or base is _sa().ZZ:
            # (entries in QQ: SR(2) is 2 there, as Sage converts it; kept
            # as SR it reached sagebrush.linalg, whose Fraction() refused it)
            self._rows = [[_sr_rational(x) for x in r] for r in self._rows]
        self._immutable = False
        # the number of columns, kept when there are no rows (a 0 x 3
        # matrix was 0 x 0: the systematic review's LIN-F4)
        self._nc = width
        if base is _sa().ZZ and any(not isinstance(x, int) for r in self._rows for x in r):
            raise TypeError("no conversion of this rational to integer")
        self._base = base
        self._subdiv = None

    def __call__(self, *args, **kw):
        """Evaluate the (callable or symbolic) entries.

        EXAMPLES::

            sage: var('y')
            y
            sage: f(x, y) = x^2*y
            sage: H = f.hessian(); H(1, 2)
            [4 2]
            [2 0]
        """
        import _sage_matrix_more
        return _sage_matrix_more.called(self, args, kw)

    # ---- data
    def base_ring(self):
        """The ring of the entries.

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2], [3, 4]]).base_ring()
            Integer Ring
            sage: K.<s> = QuadraticField(2); x = polygen(QQ); m = matrix([[x^2, s], [s, -2]])
            sage: m.base_ring() is K['x'], m.trace().is_irreducible()
            (True, False)
        """
        if self._poly is not None:
            return self._poly
        f = _call_of(self) if _is_sr(self._base) else None
        return f._ring_of_calls() if f is not None else self._held() or self._base

    def _held(self):
        """The ring of a matrix over neither its _base, SR, nor a ring of
        polynomials: of series, of intervals, ... (_held_ring), else None."""
        return _held_ring(self._rows) if _is_sr(self._base) and self._poly is None else None

    def parent(self):
        """The matrix space.

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2], [3, 4]]).parent()
            Full MatrixSpace of 2 by 2 dense matrices over Integer Ring
        """
        return MatrixSpace(self.base_ring(), self.nrows(), self.ncols())

    def nrows(self):
        """The number of rows.

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2, 3], [4, 5, 6]]).nrows()
            2
        """
        return len(self._rows)

    def ncols(self):
        """The number of columns.

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2, 3], [4, 5, 6]]).ncols()
            3
        """
        return len(self._rows[0]) if self._rows else getattr(self, "_nc", 0)

    def dimensions(self):
        """(nrows, ncols).

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2, 3], [4, 5, 6]]).dimensions()
            (2, 3)
        """
        return (self.nrows(), self.ncols())

    def rows(self):
        """The rows, as vectors.

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2], [3, 4]]).rows()
            [(1, 2), (3, 4)]
        """
        return [_frozen(self._vector(r)) for r in self._rows]

    def _raw_columns(self):
        """The columns as tuples of stored entries (for computing: no
        wrapping)."""
        _shape(self.ncols(), self.nrows())
        return list(zip(*self._rows)) if self._rows else [() for _ in range(self.ncols())]

    def _vector(self, entries):
        """A row or column as a vector over this matrix's ring (QQ's
        entries are then handed out with parent QQ)."""
        v = Vector(entries)
        sa = _sa()
        if self._base is sa.QQ or self._base is sa.ZZ or not len(v) or _is_sr(self._base) and self._poly is None and not _kinds((v,)) & 2:
            v._ring = self._base
        return _with_calls(v) if self._poly is None else _in_ring(self._poly, v)

    def _out(self, x):
        """An entry as handed out: over QQ an element of QQ, over SR one of SR."""
        sa, B = _sa(), self._base
        return _qq_entry(x) if B is sa.QQ else _sr_out(x) if _is_sr(B) and type(x).__name__ != "Expression" and self._poly is None else x

    def row(self, i):
        """The row i, as a vector.

        EXAMPLES::

            sage: matrix(QQ, [[1, 2], [3, 4]]).row(1)
            (3, 4)
        """
        rs, one = _select(i, self.nrows(), "row index out of range")
        if not one:
            raise TypeError("a row index is an integer")
        return self._vector(self._rows[rs[0]])

    def column(self, j):
        """The column j, as a vector.

        EXAMPLES::

            sage: matrix(QQ, [[1, 2], [3, 4]]).column(1)
            (2, 4)
        """
        cs, one = _select(j, self.ncols(), "column index out of range")
        if not one:
            raise TypeError("a column index is an integer")
        return self._vector([r[cs[0]] for r in self._rows])

    def dict(self):
        """The nonzero entries, by (row, column).

        EXAMPLES::

            sage: matrix(QQ, [[1, 0], [0, 4]]).dict()
            {(0, 0): 1, (1, 1): 4}
        """
        return {(i, j): self._out(x) for i, r in enumerate(self._rows) for j, x in enumerate(r) if x != 0}

    def columns(self):
        """The columns, as vectors.

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2], [3, 4]]).columns()
            [(1, 3), (2, 4)]
        """
        return [_frozen(self._vector(c)) for c in self._raw_columns()]

    def list(self):
        """The entries, row by row.

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2], [3, 4]]).list()
            [1, 2, 3, 4]

        Over QQ the entries are elements of QQ, as in Sage::

            sage: matrix(QQ, [[1, 2]]).list()[0].parent()
            Rational Field
        """
        if self._base is _sa().QQ:
            return [_qq_entry(x) for r in self._rows for x in r]
        if _is_sr(self._base) and self._poly is None:
            types = set()
            for r in self._rows:
                types.update(map(type, r))
            if any(t.__name__ != "Expression" for t in types):
                return [_sr_out(x) for r in self._rows for x in r]
        return [x for r in self._rows for x in r]

    def is_square(self):
        """Whether the matrix is square.

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2], [3, 4]]).is_square(), matrix(ZZ, [[1, 2, 3]]).is_square()
            (True, False)
        """
        return self.nrows() == self.ncols()

    def __getitem__(self, ij):
        """M[i] (a row, as a vector), M[i, j] (an entry), and submatrices:
        rows and columns each selected by an index, a slice or a list of
        indices, as in Sage.

        EXAMPLES::

            sage: A = matrix(QQ, 3, 3, range(9)); A[1], A[1, 2], A[-1, -1]
            ((3, 4, 5), 5, 8)
            sage: A[::-1]
            [6 7 8]
            [3 4 5]
            [0 1 2]
            sage: A[1, :], A[[0, 2], 1:]
            (
                        [1 2]
            [3 4 5],    [7 8]
            )
            sage: A[3]
            Traceback (most recent call last):
            ...
            IndexError: matrix index out of range
            sage: try:
            ....:     A[[0] * 10^5, [0] * 10^5]
            ....: except MemoryError as e:
            ....:     print(str(e).splitlines()[1])
            A 100000 x 100000 matrix needs about 80 GB, but Sagebrush has a fixed limit of about 33 MB for one matrix.
        """
        if isinstance(ij, tuple):
            if len(ij) != 2:
                raise IndexError("a matrix index is a row and a column")
            # (lists may repeat indices: the block's shape is checked first)
            _shape(_count(ij[0], self.nrows()), _count(ij[1], self.ncols()))
            rs, r1 = _select(_read_key(ij[0]), self.nrows())
            cs, c1 = _select(_read_key(ij[1]), self.ncols())
            if r1 and c1:
                return self._out(self._rows[rs[0]][cs[0]])
            return _as_held(self, Matrix(self._base, [[self._rows[i][j] for j in cs] for i in rs], len(cs)))
        _shape(_count(ij, self.nrows()), self.ncols())
        rs, r1 = _select(_read_key(ij), self.nrows())
        if r1:
            return _frozen(self._vector(self._rows[rs[0]]))
        return _as_held(self, Matrix(self._base, [list(self._rows[i]) for i in rs], self.ncols()))

    def __iter__(self):
        """The rows, one after the other, as vectors that may be changed (M[i] and M.rows() are immutable).

        EXAMPLES::

            sage: M = matrix(ZZ, [[1, 2], [3, 4]])
            sage: for r in M: r[0] = 0; print(r)
            (0, 2)
            (0, 4)
        """
        return (self._vector(self._rows[i]) for i in range(len(self._rows)))

    def set_column(self, col, v):
        """Replace column col by the entries of v.

        EXAMPLES::

            sage: M = matrix(ZZ, 2); M.set_column(col=0, v=[4, -2]); M.column(0)
            (4, -2)
        """
        _set_column(self, col, v)

    def __setitem__(self, ij, v):
        """M[i, j] = x, M[i] = row, and a block: rows and columns selected
        as by M[...], given a matrix or list of rows of the block's shape,
        a vector for a row or column, or a scalar for every entry.
        Entries are converted to the base ring.

        EXAMPLES::

            sage: A = matrix(QQ, 3, 3, range(9)); A[:, 1] = vector([1, 1, 1]); A
            [0 1 2]
            [3 1 5]
            [6 1 8]
            sage: A[0:2, 0:2] = 0; A[2] = vector([7, 7, 7]); A[0, 2] = 1.5; A
            [  0   0 3/2]
            [  0   0   5]
            [  7   7   7]
            sage: A[:, 0] = vector([1, 2])
            Traceback (most recent call last):
            ...
            IndexError: value does not have the right number of rows
            sage: A = matrix(SR, [[1, 0]]); A[0, 1] = I; parent(A[0, 1])
            Symbolic Ring
        """
        _set_matrix_entries(self, ij, v, self._entry)

    def _entry(self, x):
        """x as an entry: in the ring of the matrix, for one of callable
        expressions a function of the same arguments."""
        if self._poly is not None:
            return self._poly(0) if x is None else _mp()._converted(self._poly, x)
        if _is_sr(self._base):
            # (the first entry tells whether they are in another ring: _held_ring)
            first = next(iter(self._rows[0]), None) if self._rows else None
            R = _held_ring(self._rows) if type(first).__name__ != "Expression" and _kind_of(first) == 2 else None
            if R is not None or "RealIntervalElement" in (type(x).__name__, type(first).__name__):
                return _entries().held_entry(self, R, first, x)
            f = _call_of(self)
            x = self._symbol(_plain(x))
            return x if f is None else type(f)(x, f._args)
        return self._exact(x)

    def _symbol(self, x):
        if _ffmat()._is_residue(x):
            raise TypeError("positive characteristic not allowed in symbolic computations")
        if isinstance(x, (Matrix, _ffmat().FFMatrix)):
            if getattr(x.base_ring(), "characteristic", lambda: 0)():
                raise TypeError("positive characteristic not allowed in symbolic computations")
            if x is self:
                raise ValueError("a symbolic matrix cannot contain itself")
            from _sage_expr import _ObjectExpression
            return _ObjectExpression(x)
        if x is None or isinstance(x, (list, tuple)) or _is_ffvector(x):
            raise TypeError("unable to convert %s to a symbolic expression" % (x,))
        # (the name I is an element of QQ[I])
        return _sr_entry(_sa().SR(x) if x is _sa().I else x)

    def _exact(self, x):
        if x is None:
            return 0
        if isinstance(x, int):
            return int(x)
        if self._base is _sa().ZZ:
            if isinstance(x, _F) and x.denominator != 1:
                raise TypeError("no conversion of this rational to integer")
            if type(x) is list:
                raise TypeError("unable to coerce <class 'list'> to an integer")
        return _exact_in(self._base, _exact_entry(self._base, x))

    __lt__, __le__, __gt__, __ge__ = _integer_orders()

    def __eq__(self, other):
        """Equality through coercion, as Sage: the images in the common
        parent of the two (MatrixSpace over the pushout of the base rings,
        where a scalar c is c times the identity of a square matrix; a
        non-square one equals only an integral zero), unequal where there
        is none (_sage_ffmat._coerced_eq).

        EXAMPLES::

            sage: a = matrix(QQ, 1, [1]); a == 1, 1 == a, a != 1, a == 1/2
            (True, True, False, False)
            sage: matrix(ZZ, [[2, 0], [0, 2]]) == GF(3)(2), matrix(ZZ, 2, 3) == 0, matrix(ZZ, 2, 3) == QQ(0)
            (True, True, False)
            sage: matrix(ZZ, [[4]]) == matrix(GF(3), [[1]]), matrix(QQ, [[1/2]]) == matrix(GF(3), [[2]])
            (True, False)
        """
        if type(other).__name__ == "PadicMatrix":
            return other == self
        r = _numbers_equal(self, other)
        if r is not None:
            return r
        if _has_calls(self) or _has_calls(other):
            self, other = _plain(self), _plain(other)
        return _ffmat()._coerced_eq(self, other)

    def __ne__(self, other):
        return _not_equal(self.__eq__(other))

    def set_immutable(self):
        """Make the matrix immutable (then it is hashable).

        EXAMPLES::

            sage: M = matrix(ZZ, [[1, 2], [3, 4]]); M.set_immutable(); hash(M) == hash(M)
            True
        """
        self._immutable = True

    def is_immutable(self):
        """Whether the matrix is immutable.

        EXAMPLES::

            sage: matrix(ZZ, [[1]]).is_immutable()
            False
        """
        return getattr(self, "_immutable", False)

    def is_mutable(self):
        """Whether the matrix can be changed.

        EXAMPLES::

            sage: matrix(ZZ, [[1]]).is_mutable()
            True
        """
        return not self.is_immutable()

    def __copy__(self):
        _shape(self.nrows(), self._nc)
        out = Matrix(self._base, [], self._nc)
        out._rows = [row[:] for row in self._rows]
        out._poly = self._poly
        if self._subdiv is not None:
            out._subdiv = self.subdivisions()
        return out

    def __deepcopy__(self, memo):
        # (as Sage: a deep copy keeps the immutability, a copy does not)
        out = self.__copy__()
        out._subdiv = None
        out._immutable = self.is_immutable()
        memo[id(self)] = out
        if _is_sr(self._base) and self._poly is None:
            from copy import deepcopy
            from _sage_expr import _ObjectExpression
            for r in out._rows:
                for j, x in enumerate(r):
                    if isinstance(x, _ObjectExpression) and isinstance(x.pyobject(), (Matrix, _ffmat().FFMatrix)):
                        r[j] = _ObjectExpression(deepcopy(x.pyobject(), memo))
        return out

    def __hash__(self):
        # (a mutable matrix's hash would change under it, as in Sage: the
        # systematic review's API-F4)
        if not getattr(self, "_immutable", False):
            raise TypeError("mutable matrices are unhashable")
        # (a zero matrix hashes as 0 and c times the identity as c, which
        # they equal, as in Sage; one pass, no copy: _matrix_hash)
        import _sage_ffmat
        return _sage_ffmat._matrix_hash(self._rows, self.ncols())

    def __repr__(self):
        if self.nrows() > 19 or self.ncols() > 49:
            return "%d x %d dense matrix over %r (use the '.str()' method to see the entries)" % (self.nrows(), self.ncols(), self._base)
        return self.str()

    def str(self, rep_mapping=None, zero=None, plus_one=None, minus_one=None):
        """The entries, as Sage prints a matrix (also for large matrices), with
        the arguments of a matrix over a field: a dictionary of texts or a
        function that writes an element, and the texts of 0, 1 and -1.

        EXAMPLES::

            sage: print(matrix(QQ, 2, 2, [1, 2, 3, 4]).str())
            [1 2]
            [3 4]
            sage: M = matrix(ZZ, [[1, 0], [2, -1]]); print(M.str(plus_one='+', minus_one='-', zero='.'))
            [+ .]
            [2 -]
            sage: matrix(ZZ, [[2]]).str(lambda x: str(x.is_prime()))
            '[True]'
        """
        return _ffmat().FFMatrix.str(self, rep_mapping, zero, plus_one, minus_one)

    def subdivide(self, row_lines=None, col_lines=None):
        """Divide the matrix into blocks (printed with | and -+- lines).

        EXAMPLES::

            sage: A = matrix(QQ, [[1, 2], [3, 4]]); A.subdivide([1], [1]); A
            [1|2]
            [-+-]
            [3|4]
            sage: A.subdivisions()
            ([1], [1])
        """
        def norm(x, n):
            if x is None:
                return []
            # (at most one line per row or column boundary, read boundedly)
            return sorted(int(t) for t in ([x] if isinstance(x, int) else _bounded_list(x, n + 1)))
        r, c = norm(row_lines, self.nrows()), norm(col_lines, self.ncols())
        self._subdiv = (r, c) if r or c else None

    def subdivisions(self):
        """(row lines, column lines) of the subdivision.

        EXAMPLES::

            sage: matrix(QQ, 2, 2).subdivisions()
            ([], [])
        """
        return tuple(list(x) for x in (self._subdiv or ([], [])))

    get_subdivisions = subdivisions

    def augment(self, right, subdivide=False):
        """The matrix with right, a matrix or a vector (as one column), on
        its right.  The base ring is the one where the two rings meet.  With
        subdivide=True a line is drawn between the two; the column lines of
        both are kept, the row lines where both have the same.

        EXAMPLES::

            sage: A = matrix(QQ, 2, [0, 2, 4, 6, 8, 10]); A.augment(vector(QQ, [100, 200]))
            [  0   2   4 100]
            [  6   8  10 200]
            sage: matrix(QQ, 3, range(12)).augment(matrix(QQ, 3, range(15)), subdivide=True)
            [ 0  1  2  3| 0  1  2  3  4]
            [ 4  5  6  7| 5  6  7  8  9]
            [ 8  9 10 11|10 11 12 13 14]
            sage: matrix(QQ, 2, [1, 2]).augment(matrix(RR, 2, [1/2, 3])).base_ring()
            Real Field with 53 bits of precision
        """
        import _sage_join
        return _sage_join.join(self, right, "augment", subdivide)

    def stack(self, bottom, subdivide=False):
        """The matrix with bottom, a matrix or a vector (as one row), below
        it.  The base ring is the one where the two rings meet.  With
        subdivide=True a line is drawn between the two; the row lines of both
        are kept, the column lines where both have the same.

        EXAMPLES::

            sage: A = matrix(QQ, 3, 2, [0, 2, 4, 6, 8, 10]); A.stack(vector(QQ, [100, 200]))
            [  0   2]
            [  4   6]
            [  8  10]
            [100 200]
            sage: matrix(ZZ, 1, 3, [1, 2, 3]).stack(matrix(GF(5), 1, 3, [4, 4, 6]), subdivide=True)
            [1 2 3]
            [-----]
            [4 4 1]
        """
        import _sage_join
        return _sage_join.join(self, bottom, "stack", subdivide)

    def _latex_(self):
        import _sage_expr
        return _sage_expr._latex_matrix(self._rows, self.ncols())

    def transpose(self):
        """The transpose (also .T).

        EXAMPLES::

            sage: A = matrix(ZZ, [[1, 2, 3], [4, 5, 6]])
            sage: A.transpose(), A.T == A.transpose()
            (
            [1 4]
            [2 5]
            [3 6], True
            )

        The lines of a subdivided matrix are kept::

            sage: A = identity_matrix(2); A.subdivide([1], []); A.transpose()
            [1|0]
            [0|1]
        """
        m = _as_held(self, Matrix(self._base, self._raw_columns(), self.nrows()))
        if self._subdiv is not None:
            m._subdiv = tuple(list(p) for p in reversed(self._subdiv))
        return m

    T = property(transpose)

    def base_extend(self, R):
        """Change the base along a canonical map to R."""
        return _entries().base_extend(self, R)

    def matrix_from_rows_and_columns(self, rows, columns):
        return _extract_block(self, rows, columns)

    def maxspin(self, v):
        """The independent initial segment of v, v A, v A^2, ...

        EXAMPLES::

            sage: matrix(ZZ, 3, [0, 1, 0, 0, 0, 1, 0, 1, 0]).maxspin(vector(ZZ, [1, 0, 0]))
            [(1, 0, 0), (0, 1, 0), (0, 0, 1)]
            sage: matrix(QQ, 2, [1/2, 0, 0, 1/2]).maxspin(vector(QQ, [1, 3]))
            [(1, 3)]
        """
        return _maxspin(self, v)

    def integer_kernel(self, ring=None):
        """The integer row vectors v with v self = 0.  Over ZZ and QQ the ring
        changes nothing, as in Sage; for symbolic entries and polynomials it is
        the ring of the kernel, ZZ by default.

        EXAMPLES::

            sage: matrix(QQ, 2, [1/2, 0, 0, 0]).integer_kernel()
            Free module of degree 2 and rank 1 over Integer Ring
            Echelon basis matrix:
            [0 1]
            sage: matrix(ZZ, [[1, 2], [2, 4]]).integer_kernel(ring=QQ).basis_matrix()
            [ 2 -1]
            sage: matrix(SR, [[1, 2], [2, 4]]).integer_kernel(ring=QQ).basis_matrix()
            [   1 -1/2]
        """
        if self._base is not _sa().ZZ and self._base is not _sa().QQ or self._poly is not None:
            return _mp()._integer_kernel(self, ring)
        if not self.nrows():
            # (without the transpose, which has a row for each column)
            from _sage_free_module import FreeModule_
            return FreeModule_(_sa().ZZ, 0, [])
        if self._base is _sa().ZZ:
            return self.left_kernel()
        d = self.denominator()
        return Matrix(_sa().ZZ, [[int(x * d) for x in row] for row in self._rows], self._nc).left_kernel()

    def change_ring(self, R):
        """The matrix with its entries converted to the ring R.

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2], [3, 4]]).change_ring(QQ).parent()
            Full MatrixSpace of 2 by 2 dense matrices over Rational Field
            sage: matrix(QQ, [[1, 1/2], [1/3, 1/4]]).change_ring(RDF)
            [               1.0                0.5]
            [0.3333333333333333               0.25]
            sage: q = ZZ[['q']].gen(); M = matrix([[5*q + 1, 7]]).change_ring(GF(5)[['q']]); M, M[0, 1].parent()
            ([1 2], Power Series Ring in q over Finite Field of size 5)
            sage: q = GF(5)[['q']].gen(); matrix([[5, 0], [0, q]]).change_ring(ZZ[['q']]).trace()
            q
            sage: M = matrix(QQ, [[2, -3]]).change_ring(QQ['s'].quotient(polygen(QQ, 's')^2)); M.change_ring(SR), M.change_ring(RR['x'])
            ([ 2 -3], [ 2.00000000000000 -3.00000000000000])
            sage: matrix(Qp(5, 6), [[2, 1/3]]).change_ring(QQ['x', 'y'])
            [  2 1/3]
        """
        if _is_sr(self._base) and self._poly is None:
            # (the numbers of a matrix that tells no ring first go to the ring of its entries, as in a join)
            import _sage_join
            self = _sage_join.met(self)
        if _is_sr(self._base) and type(self._held()).__name__ in ("SeriesRing_", "QuotientRing_") and (
                _is_sr(R) or _ffmat()._symbolic_several(R) or type(_ffmat()._numerators(R)).__name__ in ("_RealField", "RealField_", "ComplexField_", "RealIntervalField_", "MPolynomialRing_", "PolynomialRingInexact")):
            # (constants of series or of classes go into R as the rational numbers they are; QQ and RDF take none, as in Sage)
            import _sage_matrix_sr
            A = _sage_matrix_sr.over_constants(self, self._held())
            if A is not None and A.base_ring() is _sa().QQ and all(isinstance(_sage_matrix_sr._constant(x), (int, _F)) for r in self._rows for x in r):
                A = A.change_ring(R)
                A._subdiv = self._subdiv
                return A
        if getattr(R, "_is_generic_field", False) or _sa_ff_base(R):
            return matrix(R, self.nrows(), self.ncols(), [x if self._poly is None else R(_mp()._constant(x)) for r in self._rows for x in r])
        if R is _sa().ZZ or R is _sa().QQ:
            # (Matrix takes any entry as it is; a series, an interval, ... goes by its own conversion)
            if self._poly is not None or all(isinstance(x, (int, _F)) for r in self._rows for x in r):
                return Matrix(R, self._rows, self.ncols())
            import _sage_join
            return Matrix(R, _sage_join.rows_over(R, self._rows), self.ncols())
        if _is_sr(R):
            self = _uncalled(self)
            if self._poly is not None and _ffmat()._symbolic_several(self._poly):
                raise TypeError("no conversion of %r to %r" % (self._poly, R))
            return Matrix(R, _inferred_rows(R, self._rows), self.ncols())
        if _ffmat()._poly_ring(R) or type(R).__name__ in ("MPolynomialRing_", "_FractionField"):
            if _is_sr(self._base) and self._poly is None:
                self = _loose_matrix([[_sr_rational(x) for x in r] for r in self._rows], self.ncols())
            return _in_ring(R, Matrix(self._base, [list(r) for r in self._rows], self.ncols()) if self._poly is R else self)
        if _takes_entries(R):
            _ffmat()._admit_size(R, self.nrows(), self.ncols())
            M = _entries().over_held(R, self._rows, self.ncols())
            M._subdiv = self._subdiv
            return M
        if _is_padic(R):
            rows = [[_sr_rational(x) for x in r] for r in (self._rows if self._poly is None else _mp()._constants(self))]
            return matrix(R, self.nrows(), self.ncols(), [x for r in rows for x in r])
        # (series, quotient rings, intervals, ...: the matrix records the ring, as a join does)
        import _sage_join
        return _sage_join.over(R, self)

    # ---- arithmetic
    def _same(self, other, op="*"):
        sa = _sa()
        if _is_sr(self._base) or _is_sr(other._base):
            if _any_held(self, other):
                _entries().meets_rationals(self, other, op)
            return sa.SR
        base = self._base if self._base is other._base else sa.QQ
        return base

    def _empty(self, other, op, n):
        """self op other, with n columns, when it has no entries and self or
        other, a matrix or a scalar, is over a ring of series, of classes, ...
        that its entries don't tell; else None."""
        if self.nrows() and n or not (_takes_entries(self.base_ring()) or (_takes_entries(other.base_ring()) if isinstance(other, Matrix) else _kind_of(other) == 2)):
            return None
        return _entries().without_entries(self, other, op, self.nrows(), n)

    def _finite(self, other, op):
        """self as a matrix over the finite field (or Z/n) of other, an
        FFMatrix not over a generic field, when self is over ZZ, as Sage
        coerces ZZ into every ring; None for any other operand.  Over QQ or
        another ring, or of the wrong shape for op (self op other), Sage's
        TypeError (other was taken as a scalar, entry by entry)."""
        if type(other).__name__ != "FFMatrix" or getattr(other._base, "_is_generic_field", False):
            return None
        bad = self.ncols() != other.nrows() if op == "*" else self.dimensions() != other.dimensions()
        if bad or self._base is not _sa().ZZ:
            raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, self.parent(), other.parent()))
        import _sage_ffmat
        return _sage_ffmat.FFMatrix(other._base, self._rows, self.ncols())

    def _generic(self, other, op):
        """self and other (a matrix over a number field, AA or QQbar) over the
        ring where they meet, or None: over that field, or over SR when self
        is, as Sage.

        EXAMPLES::

            sage: x = SR.var('x'); a = CyclotomicField(3).gen()
            sage: A = matrix([[x, 1], [2, 3]]); B = matrix([[a, 1], [0, 2]]); (A + B)[0, 0] == x + SR(a), (A*B).base_ring()
            (True, Symbolic Ring)
        """
        base = getattr(other, "_base", None)
        if type(other).__name__ == "FFMatrix" and getattr(base, "_is_generic_field", False):
            if _is_sr(self._base):
                return _ffmat()._nf()._matrices_meet(self, other, op)
            return _ffmat().FFMatrix(base, self._rows, self.ncols()), other
        return _ffmat()._beside_loose(self, other) if _is_sr(self._base) else None

    def _scalar_lift(self, other, op="*", left=False):
        """Extend a rational matrix or vector to the scalar's field.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2)
            sage: M = a*matrix([[1, 2], [3, 4]]); M, M.base_ring() is K, M.det()
            (
            [  a 2*a]
            [3*a 4*a], True, -4
            )
        """
        if _is_sr(self._base) and _inexact_parent(other) is not None and (F := _scalar_field(other)) is not None:
            # (matrix([[a, 1]]) for a in a number field: over the field)
            M = _ffmat()._nf()._nf_view(self)
            if M is self:
                return None, other
            from _sage_nf_numeric import meeting_field
            P = meeting_field(M.base_ring(), F)
            return (M if P is None else M.change_ring(P)), other
        if self._base not in (_sa().ZZ, _sa().QQ):
            return None, other
        F = _scalar_field(other)
        if F is None:
            return _over_residues(self, other, op, left), other
        return self.change_ring(F), other

    def _sr_number(self, other):
        """other, a Python float or complex made symbolic when self is over SR
        (as Sage keeps it in SR: 1.5r*M is 1.5*x, not the exact 3/2); a matrix
        over a number field as a plain one beside a matrix of polynomials."""
        if getattr(other, "_is_ffmatrix", False) and _is_sr(self._base):
            p = other._beside(self)
            return other if p is None else p
        if (type(other) is float or type(other) is complex) and _is_sr(self._base) and _ffmat()._nf()._nf_view(self) is not self:
            return other  # (over a number field: _scalar_lift)
        return _sa().SR(other) if (type(other) is float or type(other) is complex) and _is_sr(self._base) else other

    def __truediv__(self, other):
        """Each entry over a number: an integer or a rational over QQ, a symbolic
        number over SR, an inexact one over its field (times its inverse).

        EXAMPLES::

            sage: M = matrix(ZZ, [[2, 4], [6, 8]]); M / 4, M / x
            (
            [1/2   1]  [2/x 4/x]
            [3/2   2], [6/x 8/x]
            )
        """
        if isinstance(other, Matrix) or isinstance(other, _loaded("_sage_ffmat", "FFMatrix")):
            r = _ffmat()._nf_divide(self, other)
            if r is not None:
                return r
            # (by a matrix: X with X*other = self, as Sage's other.solve_left(self))
            from _sage_ffmat_more import _matrix_divide
            return _matrix_divide(self, other)
        L, other = self._scalar_lift(other, "/")
        if L is not None:
            # (by the inverse, as Sage's M/RR(1.5))
            F = _scalar_field(other)
            return _residue_divide(L, other) if F is None else L * (F(1) / other)
        if _is_sr(self._base):
            other = _ffmat()._sr_entry(other)
        R = _strict_scalar_ring(self._base, other, self)
        if R is not None:
            return self.change_ring(R) / other
        if isinstance(other, bool):
            return NotImplemented
        if (type(other) is float or type(other) is complex):
            # (over SR: the symbolic entries times its inverse)
            return self * _sa().SR(1 / other) if _is_sr(self._base) else NotImplemented
        QQ = _sa().QQ
        if isinstance(other, (int, _F)):
            if other == 0:
                raise ZeroDivisionError("symbolic division by zero" if _is_sr(self._base) else "rational division by zero")
            if _is_sr(self._base) and self._poly is None and _ffmat()._unrecorded(self):
                import _sage_join
                r = _sage_join.over_whole(self, other)
                if r is not None:
                    return r
            if (r := self._empty(other, "/", self.ncols())) is not None:
                return r
            return self * (QQ(1) / QQ(other))
        if _is_sr_scalar(other):
            return self * (1 / other)
        m = _sys.modules.get("_sage_ff")
        if m is not None and m.is_exact_algebraic(other) and self._base in (_sa().ZZ, QQ):
            # (an element of a finite field: the matrix over its field, as Sage's M/GF(7)(3))
            return self.change_ring(other.parent()) / other
        return NotImplemented

    def __rtruediv__(self, other):
        """A number over a square matrix: X with X*M = c times the identity,
        as Sage solves it (c times the inverse, by its own field: over QQ
        for an integer, SR for a symbolic number, RR for RR(1.5)).

        EXAMPLES::

            sage: M = matrix(QQ, [[1, 2], [3, 4]]); 2/M, x/M
            (
            [-4  2]  [  -2*x      x]
            [ 3 -1], [ 3/2*x -1/2*x]
            )
        """
        F = _scalar_field(other)
        if F is not None and _ffmat()._nf_base(F) and self._base in (_sa().ZZ, _sa().QQ):
            L, other = self._scalar_lift(other)
            return other / L
        if F is None and self._base in (_sa().ZZ, _sa().QQ):
            L = _over_residues(self, other, "/", True)
            if L is not None:
                return _residue_divide(L, other, True)
        if not _is_scalar(other):
            return NotImplemented
        if F is not None and type(F).__name__ == "RealDoubleField_" and not _is_sr(self._base):
            # (solved in RDF, as Sage: numpy's solve on the transpose)
            return other / self.change_ring(F)
        n = self.nrows()
        if isinstance(other, (int, _F)) and other == 0:
            # (an exact 0: X = 0 solves X*M = 0, any shape, as Sage; n x n,
            # its size checked first: a tall matrix's is larger than itself)
            _shape(n, n)
            return Matrix(_sa().QQ if self._base is _sa().ZZ else self._base, [[0] * n for _ in range(n)], n)
        if not self.is_square():
            raise TypeError("unsupported operand parent(s) for /: '%s' and '%s'" % (_sa().parent(other), self.parent()))
        # (the inverse in this matrix's own ring, then the product: CC(1, 2)/M
        # is CC(1, 2) times M's exact inverse, moved to CC)
        try:
            inv = self.inverse()
        except ZeroDivisionError:
            if F is not None and type(F).__name__ == "ComplexDoubleField_":
                # (CDF solves numerically: numpy's error, as Sage, 0 too)
                from numpy.linalg import LinAlgError
                raise LinAlgError("Singular matrix") from None
            if other == 0:
                # (0 = X*M has the solution 0)
                Z = self if self._base is not _sa().ZZ else self.change_ring(_sa().QQ)
                return other * (Z - Z)
            raise ValueError("matrix equation has no solutions") from None
        return other * inv

    def _scaled(self, rows, c):
        """The matrix of rows, this one's times the scalar c: over this
        ring, QQ or SR; for a polynomial c its entries as they are (the
        product was labelled as over QQ, and x*identity_matrix(2) - A, A
        over a number field, read its x as the field's generator).

        TESTS::

            sage: K.<s> = QuadraticField(2); x = polygen(QQ); A = matrix([[s, 1], [2, 1/2]])
            sage: (x*identity_matrix(2) - A).det(), A*x, x - A
            (
                                             [  s*x     x]  [  x - s      -1]
            x^2 + (-s - 1/2)*x + 1/2*s - 2, [  2*x 1/2*x], [     -2 x - 1/2]
            )
        """
        if _polynomial_scalar(c):
            return _loose_matrix(_in_one_series_ring(rows, self, c), self.ncols())
        base = self._base if isinstance(c, int) else _sa().SR if _is_sr(self._base) or hasattr(c, "_s") else _sa().QQ
        return Matrix(base, _in_one_series_ring(rows, self, c), self.ncols())

    def _scalar_matrix(self, c, op):
        """c times the identity, for M + c, c - M and the like (Sage reads
        a scalar as that multiple of the identity of a square matrix; 0 is
        the zero matrix of any shape)."""
        n = self.nrows()
        # (c in QQ beside series: _in_one_series_ring)
        base = _sa().QQ if _is_rational(c) and self._poly is None and _is_sr(self._base) and _ffmat()._nf()._loose(self) else self._base
        if c == 0:
            return _as_held(self, Matrix(base, [[0] * self.ncols() for _ in range(n)], self.ncols()))
        if n != self.ncols():
            raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (op, self.parent(), _sa().parent(c) if hasattr(_sa(), "parent") else type(c)))
        I = Matrix(base, [[int(i == j) for j in range(n)] for i in range(n)])
        return I * c

    def _sage_class(self):
        """The class Sage gives this matrix, for its messages."""
        sa = _sa()
        kind = {id(sa.ZZ): "integer", id(sa.QQ): "rational", id(sa.SR): "symbolic"}.get(id(self._base))
        if kind is None:
            return "sage.matrix.matrix_generic_dense.Matrix_generic_dense"
        return "sage.matrix.matrix_%s_dense.Matrix_%s_dense" % (kind, kind)

    def _same_shape(self, other, op):
        """Sage's TypeError for the sum or difference of matrices of
        different shapes (they were zipped: a 2 x 2 plus a 3 x 3 matrix was
        a 2 x 2 matrix)."""
        if self.dimensions() != other.dimensions():
            raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, self.parent(), other.parent()))

    def __add__(self, other):
        """Entrywise sum; a scalar is that multiple of the identity.

        EXAMPLES::

            sage: M = matrix(QQ, [[1, 2], [3, 4]]); M + 1/2, 1 - M
            (
            [3/2   2]  [ 0 -2]
            [  3 9/2], [-3 -3]
            )
            sage: Z = matrix(QQ, 0, 3, []); (Z + 0).dimensions(), (0 - Z).dimensions(), (-Z).dimensions()
            ((0, 3), (0, 3), (0, 3))
        """
        if _is_ffvector(other):  # (no scalar: its sum with a matrix is Sage's TypeError)
            return NotImplemented
        other = self._sr_number(other)
        L, other = self._scalar_lift(other, "+")
        if L is not None:
            return L + other
        g = self._generic(other, "+")
        if g is not None:
            return g[0] + g[1]
        f = self._finite(other, "+")
        if f is not None:
            return f + other
        if isinstance(other, (int, _F)) or _is_sr_scalar(other) or _polynomial_scalar(other):
            return self + self._scalar_matrix(int(other) if isinstance(other, bool) else other, "+")
        if not isinstance(other, Matrix):
            return NotImplemented
        self._same_shape(other, "+")
        if (r := self._empty(other, "+", self.ncols())) is not None:
            return r
        return Matrix(self._same(other, "+"), _in_one_series_ring([[a + b for a, b in zip(r, s)] for r, s in zip(self._rows, other._rows)], self, other), self.ncols())

    def __radd__(self, other):
        if _is_ffvector(other):
            return NotImplemented
        other = self._sr_number(other)
        L, other = self._scalar_lift(other, "+", True)
        if L is not None:
            return other + L
        if isinstance(other, (int, _F)) or _is_sr_scalar(other) or _polynomial_scalar(other):
            return self._scalar_matrix(int(other) if isinstance(other, bool) else other, "+") + self
        return NotImplemented

    def __sub__(self, other):
        if _is_ffvector(other):
            return NotImplemented
        other = self._sr_number(other)
        L, other = self._scalar_lift(other, "-")
        if L is not None:
            return L - other
        g = self._generic(other, "-")
        if g is not None:
            return g[0] - g[1]
        f = self._finite(other, "-")
        if f is not None:
            return f - other
        if isinstance(other, (int, _F)) or _is_sr_scalar(other) or _polynomial_scalar(other):
            return self - self._scalar_matrix(int(other) if isinstance(other, bool) else other, "-")
        if not isinstance(other, Matrix):
            return NotImplemented
        self._same_shape(other, "-")
        if (r := self._empty(other, "-", self.ncols())) is not None:
            return r
        return Matrix(self._same(other, "-"), _in_one_series_ring([[a - b for a, b in zip(r, s)] for r, s in zip(self._rows, other._rows)], self, other), self.ncols())

    def __rsub__(self, other):
        if _is_ffvector(other):
            return NotImplemented
        other = self._sr_number(other)
        L, other = self._scalar_lift(other, "-", True)
        if L is not None:
            return other - L
        if isinstance(other, (int, _F)) or _is_sr_scalar(other) or _polynomial_scalar(other):
            return self._scalar_matrix(int(other) if isinstance(other, bool) else other, "-") - self
        return NotImplemented

    def __neg__(self):
        return _as_held(self, Matrix(self._base, [[-a for a in r] for r in self._rows], self.ncols()))

    def __mul__(self, other):
        if hasattr(type(other), "_sdp_matrix_product"):  # (a linear function of a SemidefiniteProgram)
            return other._sdp_matrix_product(self)
        if type(other).__name__ == "PadicMatrix":
            return NotImplemented  # (its product: over the p-adics)
        if _is_symbolic_function(other) and other._vec:
            return NotImplemented
        other = self._sr_number(other)
        L, other = self._scalar_lift(other)
        if L is not None:
            return L * other
        g = self._generic(other, "*")
        if g is not None:
            return g[0] * g[1]
        f = self._finite(other, "*")
        if f is not None:
            return f * other
        if isinstance(other, Matrix):
            if self.ncols() != other.nrows():
                raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (self.parent(), other.parent()))
            # the product's shape before it is built (4096 x 1 times
            # 1 x 4096 has 2^24 entries)
            _shape(self.nrows(), other.ncols())
            if not self.ncols() and (R := _entries().empty_product_ring(self, other)) is not None:
                return _entries().over_held(R, [[0] * other.ncols() for _ in range(self.nrows())], other.ncols())
            if (r := self._empty(other, "*", other.ncols())) is not None:
                return r
            if self._base is _sa().ZZ and other._base is _sa().ZZ and self.nrows() * self.ncols() * other.ncols() > 4096:
                from _sagebrush_lib import linalg
                return Matrix(_sa().ZZ, linalg.matmul(self._rows, other._rows))
            # (over QQ, from 512 multiply-adds: the engine's integer product
            # of the rows and columns with their denominators cleared, 7.7x at
            # 8 x 8 and 110x at 96 x 96, engine-bypass audit #1)
            c = _qq_engine_product(self, other._rows, self.nrows() * self.ncols() * other.ncols(), _QQ_MATMUL_MIN, other._base)
            if c is not None:
                return Matrix(self._same(other), c, other.ncols())
            cols = other._raw_columns()
            return _over_both(self, other, [[sum((_entry_product(a, b) for a, b in zip(r, c)), 0) for c in cols] for r in self._rows], other.ncols())
        if isinstance(other, SeriesVector):
            return other._matvec(self)
        if isinstance(other, _loaded("_sage_ffmat", "FFVector")):
            return _ffmat()._matrix_times_vector(self, other, False)
        if isinstance(other, Vector):
            if self.ncols() != len(other):
                # (the product was taken over the shorter of the two: Sage's TypeError)
                raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (self.parent(), other.parent()))
            if not self.ncols() and (R := _entries().empty_product_ring(self, other)) is not None:
                return _sa().vector(R, [0] * self.nrows())
            held = _any_held(self, other)
            if held:
                _entries().meets_rationals(self, other)
            ov = _raw_entries(other)
            # (over QQ, from 64 multiply-adds: the vector as a column, as the
            # matrix product above)
            c = _qq_engine_product(self, [[x] for x in ov], self.nrows() * self.ncols(), _QQ_MATVEC_MIN, other._ring)
            if c is not None:
                v = Vector(_norm(r[0]) for r in c)
            else:
                v = _lift_vector(Vector(_norm(sum((_entry_product(a, b) for a, b in zip(r, ov)), 0)) for r in self._rows), self, other)
            if held and (R := _entries().ring_beside_numbers(self, other, v)) is not None:
                return _sa().vector(R, v)
            if _sr_operand(self) or _sr_operand(other):
                v._ring = _sa().SR
                return _with_calls(v)
            if v._ring is not None:
                v = _over_qq(v, self, other)
            else:
                series = any(type(x).__name__ == "Series" for x in list.__iter__(v))
                v = _over_qq(v, other) if self._base is not _sa().QQ or series else self._vector(v)
            v._space = None  # (not in the subspace that holds other)
            return _with_calls(v)
        if isinstance(other, _parents.FactorizationOrder):
            return NotImplemented
        if isinstance(other, (list, tuple)):
            # (Sage multiplies no sequence by a matrix; this was a list
            # product, truncated to the shorter length)
            raise TypeError("can't multiply sequence by non-int of type '%s'" % self._sage_class())
        _no_sequence(self, other, "*")
        R = _strict_scalar_ring(self._base, other, self)
        if R is not None:
            # (over the ring where the two meet: M * GF(5)(3) was over QQ)
            return self.change_ring(R) * other
        if type(other).__name__ == "ndarray":
            return NotImplemented
        if (r := self._empty(other, "*", self.ncols())) is not None:
            return r
        return self._scaled([[a * other for a in r] for r in self._rows], other)

    def __rmul__(self, other):
        other = self._sr_number(other)
        L, other = self._scalar_lift(other)
        if L is not None:
            return other * L
        if isinstance(other, (list, tuple)):
            raise TypeError("can't multiply sequence by non-int of type '%s'" % self._sage_class())
        _no_sequence(other, self, "*")
        R = _strict_scalar_ring(self._base, other, self)
        if R is not None:
            return other * self.change_ring(R)
        if (r := self._empty(other, "*", self.ncols())) is not None:
            return r
        return self._scaled([[other * a for a in r] for r in self._rows], other)

    def __xor__(self, other):
        # plain Python (sagebrush.sage under CPython): ^ is xor, with the
        # wrong precedence; the Sage preparser (and pyjs) make it a power
        raise RuntimeError("Use ** for exponentiation, not '^', which means xor\nin Python, and has the wrong precedence.")

    def _pow_admit(self, e):
        """Refuse self ** e, over ZZ or QQ, before any squaring, when its
        entries could have more than _POW_ENTRY_BITS bits, or all of them
        together more than _POW_TOTAL_BITS: each entry of A^e has at most
        |e| (b + log2 d + 1) bits, b the largest entry's (numerator's or
        denominator's) and d the dimension; for e < 0, d times that for the
        inverse's entries first (HARD-CA8-1: repeated squaring bounds the
        number of products, not their size).  Finite fields and Z/mZ are
        bounded by their modulus and not here."""
        if e in (0, 1) or self._base not in (_sa().ZZ, _sa().QQ):
            return
        d = self.nrows()
        b = 1
        for r in self._rows:
            for x in r:
                try:
                    q = _F(x)
                except (TypeError, ValueError):
                    return  # (not a rational entry: not bounded here)
                b = max(b, abs(q.numerator).bit_length(), q.denominator.bit_length())
        per = b + d.bit_length() + 1
        if e < 0:
            per *= d
        bits = abs(e) * per
        if bits > _POW_ENTRY_BITS or bits * d * d > _POW_TOTAL_BITS:
            raise NotImplementedError("a power of a %d by %d matrix whose entries could have more than %d bits (%d in all)"
                                      % (d, d, _POW_ENTRY_BITS, _POW_TOTAL_BITS))

    def _integral_exponent(self, e):
        """e as an int, for a power: an exact integer, or a rational that is
        one (4/2); anything else is refused, as in Sage (int(e) made A^(1/2)
        the identity and A^2.5 the square)."""
        if isinstance(e, int):
            return int(e)
        if isinstance(e, _F) or type(e).__name__ in ("Rational", "Integer"):
            q = _F(e)
            if q.denominator == 1:
                return int(q.numerator)
        elif type(e).__name__ == "Expression":
            # (a symbolic exponent: as before, its integer value or its error)
            return int(e)
        if self._base is _sa().ZZ:
            # (over ZZ, Sage takes an integral real number: Z^2.0 is Z^2)
            try:
                if _sa()._real_kind(e) is not None and e == int(e):
                    return int(e)
            except (TypeError, ValueError, OverflowError):
                pass
            raise NotImplementedError("the given exponent is not supported")
        raise NotImplementedError("non-integral exponents not supported")

    def __pow__(self, e):
        # (an integral exponent; negative: a power of the inverse; examples in the class)
        nf = _sys.modules.get("_sage_nf")
        if nf is not None and isinstance(e, nf.NumberFieldElement):
            if not self.is_square():
                raise ArithmeticError("expected a square matrix")
            if not e:
                return identity_matrix(self._base, self.nrows())
            raise NotImplementedError("non-integral exponents not supported")
        e = self._integral_exponent(e)
        if not self.is_square():
            raise ArithmeticError("self must be a square matrix")
        self._pow_admit(e)
        if e < 0:
            return self.inverse() if e == -1 else self.inverse() ** (-e)
        r, held = identity_matrix(self._base, self.nrows()), self._held()
        if self._poly is not None:
            r = _as_held(self, _loose_matrix([[self._poly(x) for x in row] for row in r._rows], self.nrows()))
        elif held is not None:
            r = _entries().over_held(held, r._rows, self.nrows()) if not e else None
        b = self
        while e:
            if e & 1:
                r = Matrix(b._base, b._rows, b.ncols()) if r is None else r * b
            e >>= 1
            if e:
                b = b * b
        return r

    def __rpow__(self, b):
        # (a number to a matrix power: Sage's refusal, as its exponent is not an integer)
        if _is_scalar(b):
            raise NotImplementedError("non-integral exponents not supported")
        return NotImplemented

    def __invert__(self):
        return self.inverse()

    # ---- linear algebra (sagebrush.linalg)
    def determinant(self, **kwds):
        """The determinant (exact over ZZ and QQ). algorithm=, one of
        Sage's names, changes nothing.

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2], [3, 4]]).determinant(), matrix(QQ, [[1/2, 1], [1, 3]]).det()
            (-2, 1/2)
            sage: matrix(ZZ, [[1, 2], [3, 4]]).det(algorithm='padic')
            -2
        """
        if kwds:
            algorithm = kwds.pop("algorithm", "pari")
            if kwds:
                raise TypeError("determinant() got an unexpected keyword argument '%s'" % next(iter(kwds)))
            if self._base is _sa().ZZ:
                if algorithm == "linbox":
                    raise RuntimeError("det(algorithm='linbox') has no proof and is not available")
                if algorithm not in ("default", "flint", "ntl", "padic", "pari"):
                    raise TypeError("no algorithm '%s'" % (algorithm,))
            elif self._base is _sa().QQ and algorithm not in (None, "flint", "generic", "pari"):
                raise ValueError("no algorithm '%s'" % (algorithm,))
        if not self.is_square():
            raise ValueError("self must be a square matrix")
        if _is_sr(self._base):
            import _sage_matrix_sr
            return _sage_matrix_sr.det(self)
        from _sagebrush_lib import linalg
        return self._out(_norm(linalg.det(self._rows)))

    det = determinant

    def _rref(self):
        from _sagebrush_lib import linalg
        return linalg.rref(self._rows)

    def rank(self):
        """The rank.

        EXAMPLES::

            sage: matrix(QQ, [[1, 2, 3], [2, 4, 6], [1, 0, 1]]).rank()
            2
        """
        if not self._rows or not self._rows[0]:
            return 0
        if _is_sr(self._base):
            import _sage_matrix_sr
            return _sage_matrix_sr.rank(self)
        from _sagebrush_lib import linalg
        return linalg.rank(self._rows)

    def pivots(self):
        """The pivot columns of the echelon form.

        EXAMPLES::

            sage: matrix(QQ, [[1, 2, 3], [2, 4, 6], [1, 0, 1]]).pivots()
            (0, 1)
        """
        if _is_sr(self._base):
            import _sage_matrix_sr
            return _sage_matrix_sr.pivots(self)
        return tuple(self._rref()[1])

    def inverse(self):
        """The inverse (over the fraction field).

        EXAMPLES::

            sage: matrix(ZZ, [[2, 1], [1, 1]]).inverse(), matrix(QQ, [[1, 2], [3, 4]]).inverse()
            (
            [ 1 -1]  [  -2    1]
            [-1  2], [ 3/2 -1/2]
            )
        """
        if not self.is_square():
            raise ArithmeticError("self must be a square matrix")
        if _is_sr(self._base):
            import _sage_matrix_sr
            return _sage_matrix_sr.inverse(self)
        from _sagebrush_lib import linalg
        return Matrix(_sa().QQ, linalg.inverse(self._rows))

    def charpoly(self, var="x", algorithm=None):
        """The characteristic polynomial det(x I - self). The algorithm, one
        of Sage's names, changes nothing.

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2], [3, 4]]).charpoly(), matrix(ZZ, [[2, 0], [0, 3]]).characteristic_polynomial()
            (x^2 - 5*x - 2, x^2 - 5*x + 6)
        """
        if algorithm not in (None, "flint", "linbox", "generic", "hessenberg", "df"):
            raise ValueError("no algorithm '%s'" % (algorithm,))
        if not self.is_square():
            raise ValueError("matrix must be square")
        if _is_sr(self._base):
            import _sage_matrix_sr
            return _sage_matrix_sr.charpoly(self, var)
        from _sagebrush_lib import linalg
        from _sage_poly import PolynomialRing
        return PolynomialRing(self._base, var)(linalg.charpoly(self._rows))

    characteristic_polynomial = charpoly

    def minpoly(self, var="x"):
        """The minimal polynomial: the monic polynomial of least degree that
        self satisfies, over the base ring (ZZ[x] for an integer matrix, as
        Sage).  A squarefree characteristic polynomial is the minimal one;
        otherwise each repeated irreducible factor g^e keeps the least power
        g^k with dim ker g(self)^k = e deg(g).

        EXAMPLES::

            sage: matrix(QQ, [[2, 0], [0, 2]]).minpoly()
            x - 2
            sage: f = matrix(ZZ, [[2, 1, 0], [0, 2, 0], [0, 0, 2]]).minimal_polynomial('t'); f, f.parent()
            (t^2 - 4*t + 4, Univariate Polynomial Ring in t over Integer Ring)
            sage: matrix(QQ, 0, 0, []).minpoly(), matrix(QQ, [[1/2, 1], [0, 1/2]]).minpoly()
            (1, x^2 - x + 1/4)
            sage: matrix(ZZ, 2, 3, range(6)).minpoly()
            Traceback (most recent call last):
            ...
            ArithmeticError: only valid for square matrix
        """
        if not self.is_square():
            raise ArithmeticError("only valid for square matrix")
        from _sage_poly import PolynomialRing
        QQ = _sa().QQ
        if self._held() is not None:
            import _sage_matrix_sr
            return _sage_matrix_sr.minpoly(self, var)
        R = PolynomialRing(self._base, var)
        A = self.change_ring(QQ)
        f = A.charpoly(var)
        if f.degree() <= 0 or f.gcd(f.derivative()).degree() == 0:
            return R(f.list())
        n = self.nrows()
        one = identity_matrix(QQ, n)
        out = f.parent()(1)
        for g, e in f.factor():
            k = 1
            if e > 1:
                d = g.degree()
                # (g(self) by Horner: its entries are bounded as self^d's,
                # and each power of it is admitted before it is formed)
                A._pow_admit(d)
                G = Matrix(QQ, [[0] * n for _ in range(n)], n)
                for c in reversed(g.list()):
                    G = G * A + _F(c) * one
                Gk = G
                while k < e and Gk.rank() != n - d * e:
                    k += 1
                    G._pow_admit(k)
                    Gk = Gk * G
            out = out * g ** k
        return R(out.list())

    minimal_polynomial = minpoly

    def row_space(self):
        """The span of the rows: over QQ a vector space with the reduced
        echelon basis, over ZZ the lattice with its Hermite basis (Sage's
        image(), the row convention).

        EXAMPLES::

            sage: matrix(QQ, [[1, 2], [0, 0]]).image().basis_matrix().list()
            [1, 2]
            sage: matrix(ZZ, [[2, 4], [6, 8]]).image()
            Free module of degree 2 and rank 2 over Integer Ring
            Echelon basis matrix:
            [2 0]
            [0 4]
            sage: matrix(QQ, [[2, 4, 6], [3, 5, 7]]).row_space()
            Vector space of degree 3 and dimension 2 over Rational Field
            Basis matrix:
            [ 1  0 -1]
            [ 0  1  2]
        """
        if self._base is _sa().ZZ:
            rows = self.hermite_form()._rows
        elif self._held() is not None:
            import _sage_matrix_sr
            if not _sage_matrix_sr._in_a_field(self):
                raise NotImplementedError("the row space of a matrix over %r is not available in sagebrush yet" % (self._held(),))
            return _sage_matrix_sr._space_over(self, self.rref()._rows[:int(self.rank())], self.ncols())
        elif _is_sr(self._base):
            import _sage_matrix_sr
            return _sage_matrix_sr.row_space(self)
        else:
            rows = self._rref()[0]
        from _sage_free_module import FreeModule_
        return FreeModule_(self._base, self.ncols(), [list(r) for r in rows if any(x != 0 for x in r)])

    image = row_space

    def column_space(self):
        """The span of the columns (the row space of the transpose).

        EXAMPLES::

            sage: matrix(ZZ, [[2, 4, 6], [3, 5, 7]]).column_space()
            Free module of degree 2 and rank 2 over Integer Ring
            Echelon basis matrix:
            [2 0]
            [0 1]
        """
        return self.transpose().row_space()

    def left_kernel(self):
        """{v : v self = 0}: over QQ a vector space with the echelon basis,
        over ZZ the saturated lattice with its Hermite basis (as Sage).

        EXAMPLES::

            sage: matrix(QQ, [[1, 2], [2, 4], [0, 1]]).left_kernel()
            Vector space of degree 3 and dimension 1 over Rational Field
            Basis matrix:
            [   1 -1/2    0]
        """
        if _is_sr(self._base):
            import _sage_matrix_sr
            return _sage_matrix_sr.left_kernel(self)
        if self.ncols() == 0:
            n, _ = _shape(self.nrows(), self.nrows())
            from _sage_free_module import FreeModule_
            return FreeModule_(self._base, n, [[int(i == j) for j in range(n)] for i in range(n)])
        return _kernel(self.transpose(), self._base)

    kernel = left_kernel

    def right_kernel(self, basis="echelon"):
        """{v : self v = 0}, with its echelon basis.

        EXAMPLES::

            sage: matrix(QQ, [[1, 2, 3], [2, 4, 6]]).right_kernel()
            Vector space of degree 3 and dimension 2 over Rational Field
            Basis matrix:
            [   1    0 -1/3]
            [   0    1 -2/3]
        """
        if _is_sr(self._base):
            import _sage_matrix_sr
            return _sage_matrix_sr.right_kernel(self, basis)
        if _kernel_format(basis, self._base, self._base is _sa().ZZ) != "echelon":
            raise NotImplementedError("right_kernel(basis=%r) over %s is not available in sagebrush yet" % (basis, self._base))
        return _kernel(self, self._base)

    def right_kernel_matrix(self, basis=None):
        """A matrix whose rows are a basis of the right kernel: over QQ the
        echelon basis, as Sage's default, or with basis="pivot" the one that
        is the identity in the columns without a pivot; over ZZ the Hermite
        basis with basis="echelon", an LLL-reduced one with basis="LLL".

        EXAMPLES::

            sage: matrix(QQ, 2, 4, [1, 0, 2, -1, 0, 1, 1, 1]).right_kernel_matrix()
            [   1    0 -1/3  1/3]
            [   0    1 -1/3 -2/3]
            sage: matrix(QQ, [[1, 2, 3]]).right_kernel_matrix(basis="pivot")
            [-2  1  0]
            [-3  0  1]
            sage: matrix(ZZ, [[2, 4, 7]]).right_kernel_matrix(basis="echelon")
            [ 1  3 -2]
            [ 0  7 -4]
        """
        if self._base is not _sa().QQ:
            if self._base is not _sa().ZZ or basis is None or basis in ("default", "computed"):
                # (Sage's default basis over ZZ is not the Hermite one the kernel prints)
                raise NotImplementedError("right_kernel_matrix over %s is not available in sagebrush yet" % (self._base,))
            K = Matrix(self._base, [list(v) for v in _kernel(self, self._base).basis_matrix()._rows], self.ncols())
            return K.LLL() if _kernel_format(basis, self._base, True) == "LLL" else K
        if basis == "computed":
            raise NotImplementedError("right_kernel_matrix(basis='computed') over %s is not available in sagebrush yet" % (self._base,))
        if _kernel_format(basis, self._base) == "pivot":
            n = self.ncols()
            R, piv = self._rref() if self._rows and n else ([], [])
            at = {p: i for i, p in enumerate(piv)}
            _shape(n - len(at), n)
            return Matrix(self._base, [[-R[at[j]][f] if j in at else int(j == f) for j in range(n)]
                                       for f in range(n) if f not in at], n)
        return Matrix(self._base, [list(v) for v in _kernel(self, self._base).basis_matrix()._rows], self.ncols())

    def is_invertible(self):
        """Whether the matrix has an inverse over its base ring: square, with
        a determinant that is a unit there (nonzero over QQ, +-1 over ZZ).

        EXAMPLES::

            sage: matrix(ZZ, 2, [2, 1, 1, 1]).is_invertible(), matrix(ZZ, 2, [2, 0, 0, 1]).is_invertible()
            (True, False)
            sage: matrix(QQ, 2, [2, 0, 0, 1]).is_invertible(), matrix(QQ, 2, 3, range(6)).is_invertible()
            (True, False)
        """
        if not self.is_square():
            return False
        if _is_sr(self._base):
            import _sage_matrix_sr
            return _sage_matrix_sr.is_invertible(self)
        d = self.det()
        if self._base is _sa().ZZ:
            return d in (1, -1)
        return bool(d != 0)  # (over SR d != 0 is a relation)

    def is_symmetric(self):
        """Whether the matrix is square and equal to its transpose.

        EXAMPLES::

            sage: matrix(QQ, 2, [1, 2, 2, 1]).is_symmetric(), matrix(QQ, 2, [1, 2, 3, 1]).is_symmetric()
            (True, False)
        """
        n = self.nrows()
        return self.is_square() and all(self._rows[i][j] == self._rows[j][i] for i in range(n) for j in range(i + 1, n))

    def is_zero(self):
        """Whether every entry is zero.

        EXAMPLES::

            sage: zero_matrix(QQ, 2).is_zero(), identity_matrix(QQ, 2).is_zero()
            (True, False)
        """
        return all(x == 0 for r in self._rows for x in r)

    def __bool__(self):
        # (a matrix is true when nonzero, as Sage: the zero matrix was true)
        return not self.is_zero()

    def solve_right(self, B, check=True, *, extend=True):
        """X with self X = B (B a matrix or a vector); a particular solution
        (free variables zero) when there are many.  The solution is over the
        ring where self and B meet, a field: over ZZ itself with
        extend=False, when there is an integral one.  With check=False a
        system without a solution is solved in its first independent rows.

        EXAMPLES::

            sage: A = matrix(QQ, [[1, 2], [3, 4]])
            sage: A.solve_right(vector([5, 6]))
            (-4, 9/2)
            sage: matrix(ZZ, [[1, 2], [3, 4]]).solve_right(vector(GF(7), [5, 6]))
            (3, 1)
            sage: x = matrix(ZZ, [[4, 6]]).solve_right(vector(ZZ, [10]), extend=False); 4*x[0] + 6*x[1], x.base_ring()
            (10, Integer Ring)
            sage: matrix(ZZ, [[4, 6]]).solve_right(vector(ZZ, [5]), extend=False)
            Traceback (most recent call last):
            ...
            ValueError: matrix equation has no solutions
            sage: matrix(QQ, [[1], [1]]).solve_right(vector([2, 3]), check=False)
            (2)
        """
        if (_is_ffvector(B) or getattr(B, "_is_ffmatrix", False)) and (_ffmat()._nf_ring(B.base_ring()) or _ffmat()._ring_class(B.base_ring()) in ("AA", "QQbar")):
            return _ffmat()._nf()._solve_right(self, B, check)
        if _is_ffvector(B) or getattr(B, "_is_ffmatrix", False):
            import _sage_matrix_more
            return _sage_matrix_more.solve_over(self, B, check)
        if not isinstance(B, (Matrix, Vector)):
            # (as Sage: a list, tuple or generator is refused, not read)
            raise TypeError("the second argument must be a vector or a matrix")
        if _is_sr(self._base):
            import _sage_matrix_sr
            return _sage_matrix_sr.solve_right(self, B, check)
        is_vec = not isinstance(B, Matrix)
        if _is_sr(getattr(B, "_ring", None) if is_vec else B._base) or (is_vec and any(_is_sr_scalar(_sr_rational(x)) for x in B)):
            # a right-hand side over SR: the solution is over SR (Sage's
            # coercion), by the symbolic elimination
            import _sage_matrix_sr
            return _sage_matrix_sr.solve_right(Matrix(_sa().SR, self._rows, self._nc), B, check)
        Bm = Matrix(_sa().QQ, [[x] for x in _bounded_list(B, self.nrows())], 1) if is_vec else B
        if Bm.nrows() != self.nrows():
            raise ValueError("number of rows of self must equal number of rows of right-hand side")
        from _sagebrush_lib import linalg
        n = self.ncols()
        _shape(n, Bm.ncols())  # (the solution is n x k)
        ZZ = _sa().ZZ
        if not extend and self._base is ZZ and B.base_ring() is ZZ:
            import _sage_matrix_more
            xs = _sage_matrix_more.solve_integral(self, [[r[j] for r in Bm._rows] for j in range(Bm.ncols())])
            if is_vec:
                w = Vector(xs[0])
                w._ring = ZZ
                return w
            return Matrix(ZZ, [[x[i] for x in xs] for i in range(n)], Bm.ncols())
        if not Bm.ncols():
            return Matrix(_sa().QQ, [[] for _ in range(n)], 0)
        if self.is_square() and n and self.rank() == n:
            X = linalg.solve(self._rows, Bm._rows)
        else:
            aug = [list(r) + list(b) for r, b in zip(self._rows, Bm._rows)]
            R, piv = linalg.rref(aug)
            if any(p >= n for p in piv):
                if check:
                    raise ValueError("matrix equation has no solutions")
                # (unchecked: the first independent rows' solution)
                keep = linalg.rref([list(c) for c in zip(*self._rows)])[1] if n else []
                R, piv = linalg.rref([aug[i] for i in keep]) if keep else ([], [])
            X = [[0] * Bm.ncols() for _ in range(n)]
            for i, p in enumerate(piv):
                X[p] = R[i][n:]
        if is_vec:
            # (over QQ, integral entries too, as Sage's solution vector)
            w = Vector(_norm(r[0]) for r in X)
            w._ring = _sa().QQ
            return w
        return Matrix(_sa().QQ, X, Bm.ncols())

    def solve_left(self, B, check=True, *, extend=True):
        """X with X self = B (extend as solve_right's).

        EXAMPLES::

            sage: A = matrix(QQ, [[1, 2], [3, 4]])
            sage: A.solve_left(vector([5, 6]))
            (-1, 2)
        """
        if isinstance(B, Matrix) or getattr(B, "_is_ffmatrix", False):
            if B.ncols() != self.ncols():
                raise ValueError("number of columns of self must equal number of columns of right-hand side")
            return self.transpose().solve_right(B.transpose(), check, extend=extend).transpose()
        return self.transpose().solve_right(B, check, extend=extend)

    def echelon_form(self, transformation=False):
        """Over ZZ the Hermite form; over QQ the reduced row echelon form
        (an empty matrix keeps its shape: the review's SAGE-940-2).

        EXAMPLES::

            sage: matrix(QQ, [[1, 2, 3], [4, 5, 6]]).echelon_form()
            [ 1  0 -1]
            [ 0  1  2]
            sage: matrix(ZZ, [[2, 4], [3, 5]]).echelon_form()
            [1 1]
            [0 2]
        """
        if self._base is _sa().ZZ:
            return self.hermite_form(transformation=transformation)
        if _is_sr(self._base):
            import _sage_matrix_sr
            return _sage_matrix_sr.echelon_form(self)
        m, _ = self._rref()
        E = _as_held(self, Matrix(self._base, m, self._nc))
        E.set_immutable()   # (as Sage's: a change needs a copy)
        return E

    def rref(self):
        """The reduced row echelon form over the fraction field: over ZZ
        that is over QQ, not the Hermite form (the review's SAGE-940-3).

        EXAMPLES::

            sage: B = matrix(ZZ, [[2, 4], [3, 5]]).rref(); B.list(), B.base_ring()
            ([1, 0, 0, 1], Rational Field)
            sage: t = polygen(QQ, 't'); B = matrix([[t, t^2]]).rref(); B, B.base_ring()
            ([1 t], Fraction Field of Univariate Polynomial Ring in t over Rational Field)
            sage: matrix(ZZ, 0, 3, []).rref().dimensions()
            (0, 3)
        """
        if self._base is _sa().ZZ:
            return Matrix(_sa().QQ, self._rows, self._nc).echelon_form()
        if self._poly is not None:
            import _sage_matrix_sr
            return _sage_matrix_sr.field_echelon_form(self)
        if _is_sr(self._base):
            import _sage_matrix_sr
            return _sage_matrix_sr.echelon_form(self, fractions=True)
        return self.echelon_form()

    # ---- symbolic matrices (over SR: _sage_matrix_sr)
    def _symbolic(self, name):
        if not _is_sr(self._base):
            raise AttributeError("'Matrix' object has no attribute '%s'" % name)
        import _sage_matrix_sr
        return _sage_matrix_sr

    def adjugate(self):
        """The adjugate (the transposed cofactor matrix).

        EXAMPLES::

            sage: var('y')
            y
            sage: matrix([[x, 1], [1, y]]).adjugate()
            [ y -1]
            [-1  x]
        """
        if self._base is _sa().ZZ or self._base is _sa().QQ:
            if not self.is_square():
                raise ValueError("must be a square matrix")
            # Cayley-Hamilton, also valid for singular matrices.
            n = self.nrows()
            I = identity_matrix(self._base, n)
            if n < 2:
                return I
            c = self.charpoly().list()
            P = I
            for k in range(n - 1, 0, -1):
                P = P * self + I * c[k]
            return P if n % 2 else -P
        S = self._symbolic("adjugate")
        if not self.is_square():
            raise ValueError("self must be a square matrix")
        return S.adjugate(self)

    def denominator(self):
        """The least common denominator of the entries.

        EXAMPLES::

            sage: matrix(SR, [[1/(1/x - 1) + 1/(x - 1), 1/(x - 1)]]).denominator()
            x - 1
            sage: matrix(SR, [[exp(x)/(exp(-x) + 1)]]).denominator()
            e^(-x) + 1
            sage: matrix(SR, [[1/((x + I)*(x - I)), 1/(x^2 + 1)]]).denominator()
            x^2 + 1
        """
        if self._base is _sa().ZZ:
            return _sa().Integer(1)
        if _is_sr(self._base):
            import _sage_matrix_sr
            return _sage_matrix_sr.common_denominator([_sa().SR(x) for row in self._rows for x in row if not isinstance(x, int)])
        if self._base is not _sa().QQ:
            raise NotImplementedError("matrix denominator requires ZZ, QQ or SR")
        d = 1
        for row in self._rows:
            for x in row:
                d = _math.lcm(d, _F(x).denominator)
        return _sa().Integer(d)

    def subs(self, *args, **kw):
        """Substitution in each entry (also substitute).

        EXAMPLES::

            sage: var('y')
            y
            sage: matrix([[x, 1], [1, y]]).subs(x=2)
            [2 1]
            [1 y]
            sage: K.<s> = QuadraticField(2); t = polygen(QQ, 't')
            sage: m = matrix([[t^2, s], [s, -2]]).subs(t=2); m, m.base_ring() is K
            (
            [ 4  s]
            [ s -2], True
            )
        """
        if self._poly is not None:
            if not self.ncols() or not self._rows:
                return Matrix(_sa().ZZ, [[] for _ in self._rows], self.ncols())
            return _mp()._called(self, args, kw)
        return self._symbolic("subs").entrywise(self, lambda e: e.subs(*args, **kw))

    substitute = subs

    def derivative(self, *args):
        """The derivative of each entry (also diff).

        EXAMPLES::

            sage: var('y')
            y
            sage: matrix([[x^2, sin(x)], [1, x*y]]).derivative(x)
            [   2*x cos(x)]
            [     0      y]
        """
        return self._symbolic("derivative").entrywise(self, lambda e: e.diff(*args))

    diff = derivative

    def simplify_full(self):
        """simplify_full() of each entry.

        EXAMPLES::

            sage: matrix([[(x^2 - 1)/(x - 1), 1], [0, sin(x)^2 + cos(x)^2]]).simplify_full()
            [x + 1     1]
            [    0     1]
        """
        return self._symbolic("simplify_full").entrywise(self, lambda e: e.simplify_full())

    def simplify_rational(self):
        """simplify_rational() of each entry."""
        return self._symbolic("simplify_rational").entrywise(self, lambda e: e.simplify_rational())

    def simplify_trig(self):
        """simplify_trig() of each entry."""
        return self._symbolic("simplify_trig").entrywise(self, lambda e: e.simplify_trig())

    def expand(self):
        """expand() of each entry.

        EXAMPLES::

            sage: matrix([[(x + 1)^2, 1], [0, x]]).expand()
            [x^2 + 2*x + 1             1]
            [            0             x]
        """
        return self._symbolic("expand").entrywise(self, lambda e: e.expand())

    def factor(self):
        """factor() of each entry.

        EXAMPLES::

            sage: matrix([[x^2 - 1, 1], [0, x]]).factor()
            [(x + 1)*(x - 1)               1]
            [              0               x]
        """
        return self._symbolic("factor").entrywise(self, lambda e: e.factor())

    def apply_map(self, phi, R=None):
        """The matrix of phi(e) for each entry e, over R or the ring where the
        values meet.

        EXAMPLES::

            sage: var('y')
            y
            sage: matrix([[x, 1], [1, y]]).apply_map(lambda e: e^2)
            [x^2   1]
            [  1 y^2]
            sage: t = GF(5)[['t']].gen(); matrix([[t, 7]]).apply_map(lambda e: e + 4)
            [4 + t     1]
            sage: matrix(ZZ, [[1, 2]]).apply_map(lambda e: e/2)
            [1/2   1]
            sage: matrix(ZZ, [[2, 3]]).apply_map(lambda e: e/(e*e)), matrix(ZZ, 0, 2).apply_map(lambda e: e/2, QQ).base_ring()
            ([1/2 1/3], Integer Ring)
        """
        import _sage_matrix_more
        return _sage_matrix_more.apply_map(self, phi, R)

    def variables(self):
        """The variables of the entries, sorted.

        EXAMPLES::

            sage: var('y')
            y
            sage: matrix([[x, 1], [1, y]]).variables()
            (x, y)
        """
        return self._symbolic("variables").variables(self)

    def hermite_form(self, transformation=False):
        """The Hermite normal form (rows, zero rows at the bottom); over QQ,
        a field, Sage's form: forward elimination with neither pivot scaling
        nor elimination above a pivot, a row swap moving the lower row up and
        negating the other (it was the integer Hermite form of an integral QQ
        matrix: a wrong answer; Sage 10.9's outputs, VM2 oracle Nov 1).

        EXAMPLES::

            sage: matrix(ZZ, [[2, 4, 6], [3, 5, 7]]).hermite_form()
            [1 1 1]
            [0 2 4]
            sage: matrix(QQ, [[1, 2], [3, 4]]).hermite_form()
            [ 1  2]
            [ 0 -2]
            sage: H, U = matrix(QQ, [[0, 1], [1, 0]]).hermite_form(transformation=True); U * matrix(QQ, [[0, 1], [1, 0]]) == H
            True

        Over ZZ, with transformation=True, (H, U) with U unimodular and
        U self = H; U is Sage's when self has rank less than its number of
        columns, or is square (the right block of the Hermite form of
        [self | I]), and when it has one column (Sage's gcd steps, row by
        row)::

            sage: A = matrix(ZZ, [[2, 4], [6, 8]]); H, U = A.hermite_form(transformation=True); H.list(), U.list(), U * A == H
            ([2, 0, 0, 4], [-2, 1, 3, -1], True)
            sage: H, U = matrix(ZZ, [[1, 1], [1, 1], [1, 1]]).hermite_form(transformation=True); U
            [ 0  0  1]
            [ 1  0 -1]
            [ 0  1 -1]
            sage: matrix(ZZ, [[3], [5], [7]]).hermite_form(transformation=True)[1]
            [  2  -1   0]
            [ -5   3   0]
            [-14   7   1]

        This diverges from SageMath: for a matrix with more rows than
        columns, of full column rank and with two or more columns, U is one
        of the many unimodular transformations (Sage's own choice has not
        been inferred); H is Sage's.
        """
        if self._base is _sa().QQ:
            H, U = self._hermite_field(transformation)
            return (H, U) if transformation else H
        if transformation:
            return self._hermite_transform()
        from _sagebrush_lib import nf
        h = nf.hermite_form(self._integer_rows())
        h += [[0] * self.ncols() for _ in range(self.nrows() - len(h))]
        H = Matrix(_sa().ZZ, h, self._nc)
        H.set_immutable()
        return H

    def _hermite_field(self, transformation=False):
        # Sage's hermite_form over a field: for each column, the first row at
        # or below the current one with a nonzero entry is the pivot (a swap
        # takes (r_i, r_j) to (r_j, -r_i)), and each row below loses its
        # multiple of the pivot row; pivots aren't scaled, rows above aren't
        # touched, and a zero column is skipped
        K = self._base
        A = [list(r) for r in self._rows]
        m, n = len(A), self.ncols()
        U = None
        if transformation:
            # (U is m x m: checked before it is allocated, and only made when asked for)
            _shape(m, m)
            U = _identity_rows(K, m)
        r = 0
        for c in range(n):
            if r >= m:
                break
            p = next((i for i in range(r, m) if A[i][c] != 0), None)
            if p is None:
                continue
            if p != r:
                A[r], A[p] = A[p], [-x for x in A[r]]
                if U is not None:
                    U[r], U[p] = U[p], [-x for x in U[r]]
            for i in range(r + 1, m):
                if A[i][c] != 0:
                    q = K(A[i][c]) / K(A[r][c])
                    A[i] = [x - q * y for x, y in zip(A[i], A[r])]
                    if U is not None:
                        U[i] = [x - q * y for x, y in zip(U[i], U[r])]
            r += 1
        # (U self = A: the same row operations on the identity)
        return Matrix(K, A, n), (Matrix(K, U, m) if U is not None else None)

    def _hermite_transform(self):
        # (H, U) over ZZ with U self = H.  [self | I] has full row rank, so
        # its Hermite form is unique; its right block is Sage's U unless
        # self is tall of full column rank, where Sage's U follows its gcd
        # steps (_hnf_pairs: Sage's for one column)
        ZZ = _sa().ZZ
        a = self._integer_rows()
        m, n = self.nrows(), self.ncols()
        # (U is m x m and [self | I] m x (n + m): both checked before either is built)
        _shape(m, m)
        _shape(m, n + m)
        if m == n or self.rank() < n:
            from _sagebrush_lib import nf
            h = nf.hermite_form([r + [int(i == j) for j in range(m)] for i, r in enumerate(a)])
            H, U = [r[:n] for r in h], [r[n:] for r in h]
        else:
            H, U = _hnf_pairs(a, m, n)
        H, U = Matrix(ZZ, H, n), Matrix(ZZ, U, m)
        H.set_immutable()   # (as Sage's: a change needs a copy)
        U.set_immutable()
        return H, U

    def LU(self, pivot=None, format="plu"):
        """(P, L, U) with P a permutation matrix, L unit lower triangular, U
        upper triangular and P L U = self, over QQ (the fraction
        field, for an integer matrix), as Sage: pivot=None or 'partial' takes
        the first entry of largest absolute value in the column, 'nonzero'
        the first nonzero one; a zero column is passed over.  format='compact'
        is (the row permutation, L and U in one matrix).

        EXAMPLES::

            sage: A = matrix(QQ, [[0, 1], [1, 0]]); P, L, U = A.LU(pivot='nonzero'); P * L * U == A
            True
            sage: P, L, U = matrix(ZZ, [[1, 2], [3, 4]]).LU(); L
            [  1   0]
            [1/3   1]
            sage: U
            [  3   4]
            [  0 2/3]
            sage: perm, M = matrix(QQ, [[1, 2], [3, 4], [5, 6]]).LU(format='compact'); perm
            (2, 0, 1)
            sage: M
            [  5   6]
            [1/5 4/5]
            [3/5 1/2]
            sage: matrix(QQ, [[1]]).LU(pivot='full')
            Traceback (most recent call last):
            ...
            ValueError: pivot strategy must be None, 'partial' or 'nonzero', not full
        """
        if pivot not in (None, "partial", "nonzero"):
            raise ValueError("pivot strategy must be None, 'partial' or 'nonzero', not %s" % pivot)
        if format not in ("plu", "compact"):
            raise ValueError("format must be 'plu' or 'compact', not %s" % format)
        QQ = _sa().QQ
        m, n = self.nrows(), self.ncols()
        # (P and L are m x m: checked before they are built; the elimination
        # is m n min(m, n) operations on the entries, as hermite_form's over QQ)
        _shape(m, m)
        M = [[_F(x) for x in r] for r in self._rows]
        L = [[_F(int(i == j)) for j in range(m)] for i in range(m)]
        perm = list(range(m))
        # (as Sage: column k's pivot is sought in rows k and below, for k <
        # min(m, n); a column with none is passed over without moving down a
        # row, so U need not be in echelon form)
        for k in range(min(m, n)):
            p = None
            if pivot == "nonzero":
                p = next((i for i in range(k, m) if M[i][k] != 0), None)
            else:
                best = 0
                for i in range(k, m):
                    if abs(M[i][k]) > best:
                        best, p = abs(M[i][k]), i
            if p is None:
                continue
            if p != k:
                M[k], M[p] = M[p], M[k]
                perm[k], perm[p] = perm[p], perm[k]
                L[k][:k], L[p][:k] = L[p][:k], L[k][:k]
            for i in range(k + 1, m):
                if M[i][k] != 0:
                    q = M[i][k] / M[k][k]
                    M[i] = [x - q * y for x, y in zip(M[i], M[k])]
                    L[i][k] = q
        if format == "compact":
            return tuple(perm), Matrix(QQ, [[L[i][j] if j < i else M[i][j] for j in range(n)] for i in range(m)], n)
        P = [[int(perm[j] == i) for j in range(m)] for i in range(m)]
        return Matrix(QQ, P, m), Matrix(QQ, L, m), Matrix(QQ, M, n)

    def elementary_divisors(self, algorithm=None):
        """The elementary divisors, each dividing the next: over ZZ one for
        each row; over QQ a 1 for each unit of the rank, then zeros; over
        polynomials in one variable over a field each nonzero one has the
        leading coefficient 1, over ZZ a positive one.  The algorithm changes
        nothing.

        EXAMPLES::

            sage: matrix(ZZ, [[2, 4], [6, 8]]).elementary_divisors(), matrix(ZZ, 3, 2, range(6)).elementary_divisors()
            ([2, 4], [1, 2, 0])
            sage: t = QQ['t'].gen(); matrix([[t, 1], [0, t]]).elementary_divisors()
            [1, t^2]
            sage: t = ZZ['t'].gen(); matrix([[2*t, 0], [0, 4*t^2 + 2*t]]).elementary_divisors()
            [2*t, 4*t^2 + 2*t]
            sage: matrix(SR, 2).elementary_divisors()
            [0, 0]
        """
        m, n = self.dimensions()
        if not m or not n:
            return []
        if self._base is _sa().ZZ:
            from _sagebrush_lib import nf
            ds = nf.elementary_divisors(self._integer_rows())
            return [_sa().Integer(abs(d)) for d in ds] + [_sa().Integer(0)] * (m - len(ds))
        if self._poly is not None:
            from _sage_matrix_more import polynomial_divisors
            if m == n == 1:
                P = self._poly
                if type(P).__name__ == "_FractionField":
                    return [P(1 if self._rows[0][0] else 0)]
                if type(P).__name__ not in ("PolynomialRing_", "PolynomialRing_ff_", "PolynomialRing_nf_") or not (
                        P.base_ring() is _sa().ZZ or P.base_ring().is_field()):
                    # (diagonal as it is; no other entry was chosen for it)
                    return [self[0, 0]]
            return polynomial_divisors(self._rows, self._poly, n)
        if self._base is not _sa().QQ:
            if m == n == 1:
                # (diagonal as it is; no other entry was chosen for it)
                return [self[0, 0]]
            if not any(x != 0 for r in self._rows for x in r):
                return [self._base(0)] * min(m, n)
            raise TypeError("Smith form only defined over Noetherian integral domains")
        r = self.rank()
        return [self._base(1)] * r + [self._base(0)] * (min(m, n) - r)

    def smith_form(self, transformation=True):
        """(D, U, V) with U self V = D diagonal (the elementary divisors), only
        D with transformation=False;
        over QQ, a field, D has a 1 for each unit of the rank, as Sage (it
        was the integer Smith form of an integral QQ matrix: a wrong
        answer).  Over polynomials in one variable over a field D is that of
        elementary_divisors().

        EXAMPLES::

            sage: t = QQ['t'].gen(); A = matrix([[t, 1], [0, t]]); D, U, V = A.smith_form(); D
            [  1   0]
            [  0 t^2]
            sage: U * A * V == D, U.det().degree(), V.det().degree()
            (True, 0, 0)

            sage: D, U, V = matrix(ZZ, [[2, 4], [6, 8]]).smith_form(); D
            [2 0]
            [0 4]
            sage: U * matrix(ZZ, [[2, 4], [6, 8]]) * V == D
            True
            sage: A = matrix(QQ, [[1, 2], [3, 4]]); D, U, V = A.smith_form(); D
            [1 0]
            [0 1]
            sage: U * A * V == D
            True
            sage: A.smith_form(transformation=False) == D
            True
        """
        if not transformation:
            return _mp()._diagonal_form(self)
        if self._base is _sa().QQ:
            return self._smith_field()
        if self._base is not _sa().ZZ:
            # (over SR elementary_divisors() answers only where the matrix is diagonal as it is)
            return (_mp()._diagonal_form(self), *(identity_matrix(self._base, k) for k in self.dimensions()))
        return _smith_uv(self._integer_rows(), self._nc)

    def _smith_field(self):
        # over a field: U from the reduced echelon form of [self | I], then
        # V clears each non-pivot column with the pivot columns and puts
        # the pivot columns first, so U self V = diag(1, ..., 1, 0, ...)
        K = self._base
        m, n = self.nrows(), self.ncols()
        _smith_field_shapes(m, n)
        R, U = self._smith_field_reduce(K, m, n)
        piv = []
        for r in R:
            j = next((j for j, v in enumerate(r) if v != 0), None)
            if j is None:
                break
            piv.append(j)
        V = [[K(1) if i == j else K(0) for j in range(n)] for i in range(n)]
        for j in range(n):
            if j not in piv:
                for i, p in enumerate(piv):
                    V[p][j] = -R[i][j]
        order = piv + [j for j in range(n) if j not in piv]
        V = [[row[j] for j in order] for row in V]
        D = [[K(1) if i == j and i < len(piv) else K(0) for j in range(n)] for i in range(m)]
        return Matrix(K, D, n), Matrix(K, U, m), Matrix(K, V, n)

    def _smith_field_reduce(self, K, m, n):
        # the reduced echelon form of [self | I]: (R, U) with U self = R
        from _sagebrush_lib import linalg
        aug = [list(r) + [K(1) if i == j else K(0) for j in range(m)] for i, r in enumerate(self._rows)]
        rows, _ = linalg.rref(aug)
        return [list(r[:n]) for r in rows], [list(r[n:]) for r in rows]

    def LLL(self, delta=None, eta=None, algorithm=None, transformation=False, **options):
        """An LLL-reduced basis of the lattice spanned by the rows, over the
        ring of self (ZZ or QQ), zero rows first when they are dependent:
        (delta, eta)-reduced, |mu| <= eta and Lovasz's condition with delta,
        checked in exact arithmetic.  By default it is (0.99, 0.501)-reduced;
        1/4 < delta <= 1 and 1/2 <= eta < sqrt(delta).

        With transformation=True, (L, U) with U unimodular and U self = L.

        This diverges from SageMath: Sagebrush reduces with its own
        floating-point L^2 algorithm (an exact LLL as its fallback, and for a
        sharper delta or eta), whatever algorithm is named, and a lattice has
        many LLL-reduced bases, so the basis returned can differ from
        SageMath's for the same matrix. Both are reduced bases of the same
        lattice.

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2, 3], [4, 5, 6], [7, 8, 10]]).LLL()
            [ 0  0  1]
            [-1  1  0]
            [ 2  1  0]
            sage: matrix(ZZ, [[10, 1], [0, 10]]).LLL(delta=0.999)
            [ 0 10]
            [10  1]
            sage: A = matrix(ZZ, [[1, 2], [2, 4], [3, 7]]); L, U = A.LLL(transformation=True); U*A == L, U.det() in (1, -1), L[0]
            (True, True, (0, 0))
            sage: matrix(QQ, [[1/2, 1/3], [1/5, 3]]).LLL()
            [   1/2    1/3]
            [-13/10      2]
            sage: matrix(ZZ, [[101, 0], [51, 101]]).LLL(eta=0.501)
            [101   0]
            [-50 101]
            sage: matrix(ZZ, [[1]]).LLL(algorithm='bogus')
            Traceback (most recent call last):
            ...
            TypeError: algorithm bogus not supported
        """
        import _sage_matrix_more
        return _sage_matrix_more.lll(self, delta, eta, algorithm, transformation, options)

    def is_LLL_reduced(self, delta=None, eta=None):
        """Whether the rows are (delta, eta)-LLL-reduced (0.99 and 0.501 by
        default; zero rows first are allowed), decided exactly.

        EXAMPLES::

            sage: matrix(ZZ, [[10, 0], [5, 10]]).is_LLL_reduced(), matrix(ZZ, [[1000, 0], [502, 1000]]).is_LLL_reduced()
            (True, False)
        """
        import _sage_matrix_more
        return _sage_matrix_more.is_reduced(self, delta, eta)

    def LLL_gram(self):
        """For a symmetric positive definite Gram matrix G, a unimodular U
        with U^t G U LLL-reduced (one of many: Sage's can differ).

        EXAMPLES::

            sage: G = matrix(ZZ, [[5, 3], [3, 2]]); U = G.LLL_gram(); U.det() in (1, -1), U.transpose() * G * U
            (
                  [1 0]
            True, [0 1]
            )
        """
        import _sage_matrix_more
        return _sage_matrix_more.lll_gram(self)

    def kernel_dimension(self):
        """The dimension of the left kernel.

        EXAMPLES::

            sage: matrix(QQ, [[1, 2], [2, 4], [0, 1]]).kernel_dimension()  # sagebrush only
            1
        """
        return self.nrows() - self.rank()

    def is_singular(self):
        """Whether the (square) matrix is singular.

        EXAMPLES::

            sage: matrix(QQ, [[1, 2], [2, 4]]).is_singular(), matrix(QQ, [[1, 2], [3, 4]]).is_singular()
            (True, False)
        """
        if _is_sr(self._base) and self.is_square():
            import _sage_matrix_sr
            return _sage_matrix_sr.is_singular(self)
        return self.det() == 0

    def trace(self):
        """The trace.

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2], [3, 4]]).trace()
            5

        A nonsquare matrix has none, as in Sage::

            sage: matrix(ZZ, 2, 3, [1, 2, 3, 2, 4, 6]).trace()
            Traceback (most recent call last):
            ...
            ValueError: self must be a square matrix
        """
        if self.nrows() != self.ncols():
            raise ValueError("self must be a square matrix")
        return self._out(sum(self._rows[i][i] for i in range(self.nrows())))

    def norm(self, p=2):
        """The p-norm, in RDF, for p = 1, 2 (the largest singular value), Infinity or 'frob'.

        EXAMPLES::

            sage: A = matrix([[1, 2], [3, -4]]); [A.norm(p) for p in (1, Infinity, 'frob')], norm(matrix([[3, 4]]))
            ([6.0, 7.0, 5.477225575051661], 5.0)
            sage: matrix(SR, [[x, 1]]).norm()
            Traceback (most recent call last):
            ...
            TypeError: unable to convert x to a number
        """
        from _sage_rdf import _matrix_norm
        return _matrix_norm(self, p)

    # ---- eigenvalues and eigenvectors (exact: QQ and QQbar)
    def _eigen_factors(self):
        """[(g, e)]: the irreducible factors of the characteristic polynomial
        (primitive integer coefficients, constant first) in Sage's order."""
        if not self.is_square():
            raise ValueError("matrix must be square")
        from _sage_qqbar import _primitive
        out = []
        for g, e in self.change_ring(_sa().QQ).charpoly().factor():
            if hasattr(g, "list"):
                out.append((_primitive(g.list()), int(e)))
        return out

    def eigenvalues(self, extend=True, **kwds):
        """The eigenvalues with multiplicity, in QQbar where they aren't all
        rational; with extend=False the rational ones only. The algorithm
        can be 'sage'.

        EXAMPLES::

            sage: matrix(ZZ, 2, [1, 1, 1, 0]).eigenvalues(), matrix(ZZ, 2, [1, 1, 1, 0]).eigenvalues(extend=False)
            ([-0.618033988749895?, 1.618033988749895?], [])
        """
        algorithm = self._algorithm("eigenvalues", kwds)
        if _is_sr(self._base):
            return self._symbolic_eigen('eigenvalues')
        import _sage_eigen
        return _sage_eigen.eigenvalues(self, extend, algorithm)

    def _algorithm(self, name, kwds):
        """The algorithm= among the keywords; there is none over SR, as in Sage."""
        algorithm = kwds.pop("algorithm", None) if not _is_sr(self._base) else None
        if kwds:
            raise TypeError("%s() got an unexpected keyword argument '%s'" % (name, next(iter(kwds))))
        return algorithm

    def _symbolic_eigen(self, name, side=None, other=None):
        _no_generalized(self, other)
        import _sage_matrix_sr
        return getattr(_sage_matrix_sr, name)(self, *(() if side is None else (side,)))

    def _eigenvectors(self, side):
        if _is_sr(self._base):
            return self._symbolic_eigen('eigenvectors', side)
        import _sage_eigen
        return _sage_eigen.eigenvectors(self, side)

    def eigenvectors_right(self, other=None, *, extend=True):
        """[(value, basis, multiplicity)]: the eigenvalues with the reduced
        echelon bases of their right eigenspaces.

        EXAMPLES::

            sage: matrix(QQ, 2, [2, 0, 1, 5]).eigenvectors_right()
            [(5, [(0, 1)], 1), (2, [(1, -1/3)], 1)]
        """
        if _is_sr(self._base):
            return self._symbolic_eigen('eigenvectors', "right", other)
        import _sage_eigen
        return _sage_eigen.eigenvectors(self, "right", other, extend=extend)

    right_eigenvectors = eigenvectors_right

    def eigenvectors_left(self, other=None, *, extend=True, **kwds):
        """[(value, basis, multiplicity)]: the eigenvalues with the reduced
        echelon bases of their left eigenspaces.

        EXAMPLES::

            sage: matrix(QQ, 2, [2, 0, 1, 5]).eigenvectors_left()
            [(5, [(1, 3)], 1), (2, [(1, 0)], 1)]
        """
        algorithm = self._algorithm("eigenvectors_left", kwds)
        if _is_sr(self._base):
            return self._symbolic_eigen('eigenvectors', "left", other)
        import _sage_eigen
        return _sage_eigen.eigenvectors(self, "left", other, extend=extend, algorithm=algorithm)

    left_eigenvectors = eigenvectors_left

    def _eigenspaces(self, side, format, var, algebraic_multiplicity):
        import _sage_qqbar
        sa = _sa()
        out = _Sequence()
        n = self.nrows()
        if format not in (None, "all", "galois"):
            raise ValueError("format keyword must be None, 'all' or 'galois', not '%s'" % format)
        if _is_sr(self._base):
            from _sage_free_module import SymbolicSpace
            P = self._poly
            F = P if P is None or type(P).__name__ == "_FractionField" else P.fraction_field()
            pairs = self._eigenvectors(side) if format != "galois" or F is not None else []
            if F is not None:
                try:
                    from _sage_ffmat_more import _UserSubspace
                    for lam, vecs, e in pairs:
                        lam, sp = F(lam), _UserSubspace(F, n, vecs)
                        out.append((lam, sp, e) if algebraic_multiplicity else (lam, sp))
                    return out
                except (TypeError, ValueError, NotImplementedError):
                    out = _Sequence()  # (roots of polynomials: over SR)
            if format == "galois":
                # (the types are Sage's)
                raise (NotImplementedError if side == "right" else TypeError)("eigenspaces over %r with format='galois' are not available in sagebrush" % (self.base_ring(),))
            for lam, vecs, e in pairs:
                sp = SymbolicSpace(n, vecs, "User basis matrix")
                out.append((lam, sp, e) if algebraic_multiplicity else (lam, sp))
            return out
        if format in (None, "all"):
            for lam, vecs, e in self._eigenvectors(side):
                if isinstance(lam, _sage_qqbar.AlgebraicNumber):
                    sp = _ffmat().FFVectorSpace(_sage_qqbar.QQbar, n)._user_space([list(v) for v in vecs])
                else:
                    sp = _EigenSpace("Rational Field", n, vecs)
                out.append((lam, sp, e) if algebraic_multiplicity else (lam, sp))
            return out
        a = self if side == "right" else self.transpose()
        import _sage_nf
        from _sage_poly import PolynomialRing
        for g, e in self._eigen_factors():
            if len(g) == 2:
                lam = _norm(_F(-g[0], g[1]))
                k = _kernel(a - lam * identity_matrix(sa.QQ, n), sa.QQ)
                sp = _EigenSpace("Rational Field", n, [Vector(_norm(x) for x in r) for r in k._basis])
            else:
                name = "%s%d" % (var, len(out))
                K = _sage_nf.NumberField(PolynomialRing(sa.QQ, "x")([_F(c, g[-1]) for c in g]), name)
                kb = _sage_qqbar._nf_eigen_kernel(a._rows, g)
                lam = K.gen()
                sp = _ffmat().FFVectorSpace(K, n)._user_space([[K._from_model(K._from_user(c)) for c in v] for v in kb])
            out.append((lam, sp, e) if algebraic_multiplicity else (lam, sp))
        return out

    def eigenspaces_right(self, format="all", var="a", algebraic_multiplicity=False):
        """[(eigenvalue, eigenspace)]: the right eigenspaces, over QQ, QQbar or SR
        (format='all') or one per irreducible factor over its number field
        (format='galois').

        EXAMPLES::

            sage: matrix(QQ, [[1, 1, 0], [0, 2, 0], [0, 0, 3]]).eigenspaces_right()
            [(3, Vector space of degree 3 and dimension 1 over Rational Field
            User basis matrix:
            [0 0 1]), (2, Vector space of degree 3 and dimension 1 over Rational Field
            User basis matrix:
            [1 1 0]), (1, Vector space of degree 3 and dimension 1 over Rational Field
            User basis matrix:
            [1 0 0])]
            sage: matrix(QQ, [[1, -4], [1, -1]]).eigenspaces_left(format='galois')
            [(a0, Vector space of degree 2 and dimension 1 over Number Field in a0 with defining polynomial x^2 + 3
            User basis matrix:
            [     1 a0 - 1])]
        """
        return self._eigenspaces("right", format, var, algebraic_multiplicity)

    right_eigenspaces = eigenspaces_right

    def eigenspaces_left(self, format="all", var="a", algebraic_multiplicity=False):
        """[(eigenvalue, eigenspace)] for v self = lambda v.

        EXAMPLES::

            sage: matrix(QQ, [[1, -4], [1, -1]]).eigenspaces_left()
            [(-1.732050807568878?*I, Vector space of degree 2 and dimension 1 over Algebraic Field
            User basis matrix:
            [                        1 -1 - 1.732050807568878?*I]), (1.732050807568878?*I, Vector space of degree 2 and dimension 1 over Algebraic Field
            User basis matrix:
            [                        1 -1 + 1.732050807568878?*I])]
        """
        return self._eigenspaces("left", format, var, algebraic_multiplicity)

    left_eigenspaces = eigenspaces_left

    def _eigenmatrix(self, side):
        import _sage_qqbar
        import _sage_ffmat
        evs = self._eigenvectors(side)
        n = self.nrows()
        diag, vecs = [], []
        for lam, vs, e in evs:
            diag += [lam] * e
            vs = list(vs)
            vecs += vs + [[0] * n] * (e - len(vs))
        alg = any(isinstance(x, _sage_qqbar.AlgebraicNumber) for x in diag)
        D = [[diag[i] if i == j else 0 for j in range(n)] for i in range(n)]
        P = [list(v) for v in vecs]
        if side == "right":
            P = [list(r) for r in zip(*P)]
        if isinstance(self, _sage_ffmat.FFMatrix):
            F = _sage_qqbar.QQbar if alg and self._base is not _sage_qqbar.AA else self._base
            return _sage_ffmat.FFMatrix(F, D), _sage_ffmat.FFMatrix(F, P)
        if alg:
            Q = _sage_qqbar.QQbar
            return _sage_ffmat.FFMatrix(Q, D), _sage_ffmat.FFMatrix(Q, P)
        return Matrix(_sa().QQ, D), Matrix(_sa().QQ, P)

    def eigenmatrix_right(self, other=None):
        """(D, P) with D diagonal (the eigenvalues) and self P = P D; P's
        columns are eigenvectors (zero columns where self is not
        diagonalizable).

        EXAMPLES::

            sage: A = matrix(QQ, [[1, 1, 0], [0, 2, 0], [0, 0, 3]])
            sage: D, P = A.eigenmatrix_right(); P
            [0 1 1]
            [0 1 0]
            [1 0 0]
            sage: A*P == P*D
            True
            sage: A.eigenmatrix_right(2*identity_matrix(QQ, 3))
            Traceback (most recent call last):
            ...
            NotImplementedError: generalized eigenvector decomposition is implemented for RDF and CDF, but not for Rational Field
        """
        _no_generalized(self, other)
        return self._eigenmatrix("right")

    right_eigenmatrix = eigenmatrix_right

    def eigenmatrix_left(self, other=None):
        """(D, P) with D diagonal and P self = D P; P's rows are eigenvectors.

        EXAMPLES::

            sage: D, P = matrix(QQ, [[1, 2], [3, 4]]).eigenmatrix_left(); P
            [                   1 -0.4574271077563382?]
            [                   1   1.457427107756339?]
        """
        _no_generalized(self, other)
        return self._eigenmatrix("left")

    left_eigenmatrix = eigenmatrix_left

    def diagonal(self):
        """The diagonal entries.

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2], [3, 4]]).diagonal()
            [1, 4]
        """
        return [self._out(self._rows[i][i]) for i in range(min(self.nrows(), self.ncols()))]

    def nullity(self):
        """The left nullity: nrows - rank (Sage's nullity).

        EXAMPLES::

            sage: matrix(QQ, 3, 4, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).nullity()
            1
        """
        return int(self.nrows() - self.rank())

    left_nullity = nullity

    def right_nullity(self):
        """ncols - rank.

        EXAMPLES::

            sage: B = matrix(QQ, 3, 4, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]); (B.right_nullity(), B.left_nullity())
            (2, 1)
        """
        return int(self.ncols() - self.rank())


    def is_diagonalizable(self, base_field=None):
        """Whether the matrix is similar to a diagonal one over base_field
        (default: the field of its entries).

        EXAMPLES::

            sage: matrix(QQ, 2, [0, 3, 1, 0]).is_diagonalizable(), matrix(QQ, 2, [0, 3, 1, 0]).is_diagonalizable(QQbar)
            (False, True)
        """
        import _sage_eigen
        return _sage_eigen.is_diagonalizable(self, base_field)

    def diagonalization(self, base_field=None):
        """(D, P) with D diagonal and self P = P D, over base_field (default:
        the field of the entries).

        EXAMPLES::

            sage: matrix(QQ, 2, [0, 9, 1, 0]).diagonalization()
            (
            [ 3  0]  [   1    1]
            [ 0 -3], [ 1/3 -1/3]
            )
        """
        import _sage_eigen
        return _sage_eigen.diagonalization(self, base_field)

    def jordan_form(self, base_ring=None, sparse=False, subdivide=True, transformation=False, eigenvalues=None, check_input=True):
        """The Jordan form over QQ (an integer matrix's too), its blocks
        subdivided when there are several (subdivide=True); with
        transformation=True, (J, P) with self P = P J.  As Sage: the
        eigenvalues in the order of the characteristic polynomial's roots()
        (multiplicity, then the value descending), each eigenvalue's blocks
        largest first, each chain from the first vector of the echelon basis
        of ker (self - e)^s that is independent of ker (self - e)^(s-1) and
        the longer chains; an eigenvalue outside QQ is Sage's RuntimeError.
        A matrix of size 0 or 1 is its own Jordan form.

        EXAMPLES::

            sage: matrix(QQ, [[2, 1], [0, 2]]).jordan_form()
            [2 1]
            [0 2]
            sage: A = matrix(ZZ, [[1, 1, 0], [0, 1, 0], [0, 0, 2]]); J, P = A.jordan_form(transformation=True); J
            [2|0 0]
            [-+---]
            [0|1 1]
            [0|0 1]
            sage: P
            [0 1 0]
            [0 0 1]
            [1 0 0]
            sage: A * P == P * J
            True
            sage: matrix(QQ, [[2, 0], [0, 2]]).jordan_form(subdivide=False)
            [2 0]
            [0 2]
            sage: matrix(QQ, [[0, -1], [1, 0]]).jordan_form()
            Traceback (most recent call last):
            ...
            RuntimeError: Some eigenvalue does not exist in Rational Field.
        """
        sa = _sa()
        if not self.is_square():
            raise ValueError("Jordan normal form not implemented for non-square matrices.")
        n = self.nrows()
        if n <= 1:
            J = Matrix(self._base, self._rows, n)
            return (J, identity_matrix(self._base, n)) if transformation else J
        # (an explicit base_ring ZZ or QQ gives the form over QQ, as Sage's;
        # sparse=True gives the same entries, sagebrush's matrices being dense)
        if base_ring not in (None, sa.ZZ, sa.QQ) or eigenvalues is not None:
            raise NotImplementedError("jordan_form with a base ring other than ZZ or QQ, or given eigenvalues, is not implemented in sagebrush")
        from _sagebrush_lib import linalg
        QQ = sa.QQ
        A = self.change_ring(QQ)
        evals = sorted(A.charpoly().roots(), key=lambda t: (t[1], -t[0]))
        if sum(int(e) for _, e in evals) < n:
            raise RuntimeError("Some eigenvalue does not exist in Rational Field.")

        def apply(B, v, k=1):
            for _ in range(k):
                v = [_norm(sum((x * y for x, y in zip(row, v)), 0)) for row in B._rows]
            return v

        one = identity_matrix(QQ, n)
        blocks, cols = [], []
        for lam, mult in evals:
            mult = int(mult)
            B = A - _F(lam) * one
            # the echelon bases of ker B^i, until it is the generalized eigenspace
            K = [[]]
            Bi = B
            while len(K[-1]) < mult:
                if len(K) > 1:
                    # (each power admitted before it is formed)
                    B._pow_admit(len(K))
                    Bi = Bi * B
                K.append(_kernel(Bi, QQ)._basis)
            chains = []
            for s in range(len(K) - 1, 0, -1):
                W = [list(v) for v in K[s - 1]] + [apply(B, v, t - s) for t, v in chains]
                rank = linalg.rank(W) if W else 0
                for b in K[s]:
                    if linalg.rank(W + [list(b)]) > rank:
                        W.append(list(b))
                        rank += 1
                        chains.append((s, list(b)))
            for s, v in chains:
                blocks.append((lam, s))
                chain = [v]
                for _ in range(s - 1):
                    chain.append(apply(B, chain[-1]))
                cols += reversed(chain)
        J = [[0] * n for _ in range(n)]
        lines, at = [], 0
        for lam, s in blocks:
            for i in range(s):
                J[at + i][at + i] = _norm(_F(lam))
                if i:
                    J[at + i - 1][at + i] = 1
            at += s
            lines.append(at)
        J = Matrix(QQ, J, n)
        if subdivide and len(blocks) > 1:
            J.subdivide(lines[:-1], lines[:-1])
        if not transformation:
            return J
        return J, Matrix(QQ, [[c[i] for c in cols] for i in range(n)], n)

    def dense_matrix(self):
        """The matrix itself (matrices are dense).

        EXAMPLES::

            sage: matrix(ZZ, [[1, 2], [3, 4]]).dense_matrix()
            [1 2]
            [3 4]
        """
        return self

    def _integer_rows(self):
        if any(_F(x).denominator != 1 for r in self._rows for x in r):
            raise TypeError("the matrix must have integer entries")
        return [[int(x) for x in r] for r in self._rows]


class _BasisVector(Vector):
    """A vector of a space's basis: immutable.

    EXAMPLES::

        sage: b = matrix(QQ, [[1, 2, 3], [2, 4, 6]]).right_kernel().basis()[0]; v = b; v += b; v, b, v.is_immutable()
        ((2, 0, -2/3), (1, 0, -1/3), False)
    """
    _immutable = True

    def __init__(self, base, row, space=None):
        super().__init__(_norm(x) for x in row)
        self._ring, self._space = base, space

    def __reduce__(self):
        # Rebuild all entries at construction: appending later is forbidden.
        return type(self), (self._ring, list(self), self._space)

    def __copy__(self):
        v = Vector(self)
        v._ring, v._space = self._ring, self._space
        return v


class _Sequence(list):
    """A list whose repr (and print()) is a Sage Sequence's: one element per
    line, also inside a tuple's or list's repr; displayed as a list
    (sage_all._pretty_sequences), as Sage's display pretty-prints one."""
    _latex_container = True  # (latex() writes it as Sage's plain list: it stands in for one)
    _display_as_list = True

    def __repr__(self):
        return "[\n" + ",\n".join(repr(x) for x in self) + "\n]"

    __str__ = __repr__


def _matrix_str(rows):
    """Rows of entries printed as Sage prints a matrix: one width for all."""
    if not rows or not rows[0]:
        return "[]"
    cells = [[repr(x) for x in r] for r in rows]
    w = max(len(c) for r in cells for c in r)
    return "\n".join("[" + " ".join(c.rjust(w) for c in r) + "]" for r in cells)


class _EigenSpace:
    """An eigenspace, with the basis it was made with (printed as "User basis matrix").

    EXAMPLES::

        sage: matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
        Vector space of degree 2 and dimension 1 over Rational Field
        User basis matrix:
        [1 1]
    """

    def __init__(self, base, degree, basis):
        from _sage_free_module import FreeModule_
        _shape(len(basis), degree)
        if base == "Rational Field":
            self._base = _sa().QQ
            self._space = FreeModule_(self._base, degree, [[_norm(x) for x in row] for row in basis])
        else:
            from _sage_ffmat_more import _UserSubspace
            if base == "Algebraic Field":
                import _sage_qqbar
                self._base = _sage_qqbar.QQbar
            else:
                self._base = next(x.parent() for row in basis for x in row
                                  if hasattr(x, "parent") and repr(x.parent()) == base)
            self._space = _UserSubspace(self._base, degree, basis)
        self._degree = degree

    def __repr__(self):
        return "Vector space of degree %d and dimension %d over %r\nUser basis matrix:\n%s" % (
            self.degree(), self.dimension(), self.base_ring(), self.basis_matrix())

    def basis(self):
        """The basis, as vectors.

        EXAMPLES::

            sage: E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
            sage: E.basis()
            [(1, 1)]
        """
        return _ffmat()._Basis(self.gens(), self)

    def _element(self, entries):
        v = vector(self._base, entries)
        v._space = self
        return v

    def gens(self):
        """The basis vectors, in a tuple.

        EXAMPLES::

            sage: E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
            sage: E.gens()
            ((1, 1),)
        """
        return tuple(self.gen(i) for i in range(self.dimension()))

    def gen(self, i=0):
        """The i-th basis vector.

        EXAMPLES::

            sage: E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
            sage: E.gen(0)
            (1, 1)
        """
        return _ffmat()._frozen(self._element(self._space.gen(i)))

    def _over_qq(self):
        return self._base is _sa().QQ

    def _module(self):
        return self._space

    def __contains__(self, v):
        if isinstance(v, int):
            return v == 0
        return isinstance(v, (Vector, _ffmat().FFVector)) and v in self._space

    def __call__(self, v=0):
        """v as an element; TypeError when it is not in the space.

        EXAMPLES::

            sage: E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
            sage: E([2, 2]), E(0)
            ((2, 2), (0, 0))
        """
        return self._element(self._space(v))

    def __eq__(self, other):
        if isinstance(other, _EigenSpace):
            other = other._space
        return self._space == other

    def _span(self):
        return self._space

    def coordinate_vector(self, v):
        """The coordinates of v in the basis, a vector.

        EXAMPLES::

            sage: E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
            sage: E.coordinate_vector([3, 3])
            (3)
        """
        return self._space.coordinate_vector(v)

    def coordinates(self, v):
        """The coordinates of v in the basis, a list.

        EXAMPLES::

            sage: E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
            sage: E.coordinates([3, 3])
            [3]
        """
        return list(self.coordinate_vector(v))

    def subspace(self, gens):
        """The subspace that the vectors gens of the space generate.

        EXAMPLES::

            sage: E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
            sage: E.subspace([[2, 2]])
            Vector space of degree 2 and dimension 1 over Rational Field
            Basis matrix:
            [1 1]
        """
        from _sage_free_module import _module_rows
        rows = _bounded_rows(_module_rows(gens, self.degree()))
        if self._over_qq():
            for row in rows:
                try:
                    self._space.coordinate_vector(row)
                except ArithmeticError:
                    raise ArithmeticError("argument gens (= %r) does not generate a submodule of self" % (rows,)) from None
        return self._space.subspace(rows)

    def span(self, gens):
        """The subspace of the ambient space that the vectors gens generate,
        in this space or not, with its echelon basis.

        EXAMPLES::

            sage: E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
            sage: E.span([[1, 0]])
            Vector space of degree 2 and dimension 1 over Rational Field
            Basis matrix:
            [1 0]
            sage: E.span(E.basis()) == E, E.span([]).dimension()
            (True, 0)
        """
        from _sage_free_module import _module_rows
        rows = _bounded_rows(_module_rows(gens, self.degree()))
        if any(len(r) != self._degree for r in rows):
            raise TypeError("the vectors must have %d entries" % self._degree)
        return self.ambient_vector_space().span(rows)

    def zero(self):
        """The zero vector, which can't be changed.

        EXAMPLES::

            sage: E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
            sage: E.zero(), E.zero().is_immutable()
            ((0, 0), True)
        """
        return _ffmat()._frozen(self._element([0] * self._degree))

    def ambient_vector_space(self):
        """The space of all vectors of this degree.

        EXAMPLES::

            sage: E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
            sage: E.ambient_vector_space()
            Vector space of dimension 2 over Rational Field
        """
        return _sa().VectorSpace(self._base, self._degree)

    ambient_module = ambient_vector_space

    def __hash__(self):
        return hash(self._space)

    def dimension(self):
        """The number of basis vectors.

        EXAMPLES::

            sage: E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
            sage: E.dimension(), E.rank()
            (1, 1)
        """
        return self._space.dimension()

    rank = dimension

    def degree(self):
        """The number of entries of a vector.

        EXAMPLES::

            sage: E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
            sage: E.degree()
            2
        """
        return self._degree

    def base_ring(self):
        """The field.

        EXAMPLES::

            sage: E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
            sage: E.base_ring()
            Rational Field
        """
        return self._base

    def basis_matrix(self):
        """The matrix whose rows are the basis.

        EXAMPLES::

            sage: E = matrix(QQ, [[1, 2], [0, 3]]).eigenspaces_right()[0][1]
            sage: E.basis_matrix()
            [1 1]
        """
        M = self._space.basis_matrix()
        M.set_immutable()
        return M


def _poly_at(g, A):
    """g(A) for a polynomial g over ZZ or QQ and a square matrix A over QQ, by Horner's rule."""
    n = A.nrows()
    P = Matrix(_sa().QQ, [[0] * n for _ in range(n)], n)
    I = identity_matrix(_sa().QQ, n)
    for c in reversed(g.list()):
        P = P * A + _F(c) * I
    return P


def _kernel_format(basis, base, ring=False):
    """The basis format asked of a kernel over base: "echelon" (also the
    default) or "pivot" (also "computed"), or over a ring that isn't a field
    also "LLL"; Sage's ValueErrors for the others."""
    if basis is None or basis in ("default", "echelon"):
        return "echelon"
    if basis == "LLL":
        if ring:
            return basis
        raise ValueError("LLL-reduced basis only available over the integers, not over %s" % (base,))
    if basis in ("pivot", "computed"):
        if ring:
            raise ValueError("%s basis only available over a field, not over %s" % (basis, base))
        return "pivot"
    raise ValueError("matrix kernel basis format '%s' not recognized" % (basis,))


def _kernel(a, base):
    """The right kernel of the matrix a over base."""
    from _sage_free_module import FreeModule_
    from _sagebrush_lib import linalg
    n = a.ncols()
    if a.nrows() == 0:
        _shape(n, n)
        k = [[int(i == j) for j in range(n)] for i in range(n)]
    else:
        k = linalg.kernel(a._rows) if n else []
    if not k:
        return FreeModule_(base, n, [])
    if base is _sa().ZZ:
        # saturate: the rows of the Hermite form of [a^T | I] with zero
        # first part are the kernel's Hermite basis
        from _sagebrush_lib import nf
        m = a.nrows()
        rows = [[int(a._rows[i][j]) for i in range(m)] + [int(j == t) for t in range(n)] for j in range(n)]
        h = nf.hermite_form(rows)
        basis = [r[m:] for r in h if all(x == 0 for x in r[:m])]
        return FreeModule_(base, n, basis)
    R, _ = linalg.rref(k)
    return FreeModule_(base, n, [r for r in R if any(x != 0 for x in r)])


# The most entries a constructor reads from an input (a list, a generator,
# any object Python can iterate): never more, so an endless input is an
# error, not a hang (Python's sequence protocol iterates any __getitem__).
# A matrix is built from several copies of its entry references, plus the
# row lists themselves. Charge these even for a matrix with zero columns.
_SLOT_BYTES = 32
_ROW_BYTES = 64
# One matrix may use at most this share of the old generation the process
# can grow to (sys._sagebrush_heap_limit, from the host: --max-old-space-size
# when given; V8's heap_size_limit, which adds a young generation of a size
# that varies by Node version, gave GitHub's Node 24 half again the budget
# the VMs had, and its test admitted a matrix the VMs refused).  The admitted
# matrix, the operands of the operation that made it and that operation's
# working copies then fit together: a 512 x 512 matrix over AA ran V8 out
# of memory in a 96 MiB heap instead of being refused (the hardening review's
# HARD-F4E-1).
_HEAP_SHARE = 4


_HEAP_SHARE = 4  # (one matrix or list may take this share of the heap: _sage_ffmat)


def _allocation_allowance():
    # (_sage_ffmat._heap_limit's figure, _capacity's, without loading that module for it)
    import _capacity
    figure = getattr(_sys.modules.get("_sage_ffmat"), "_heap_limit", _capacity.heap_figure)
    return figure() // _HEAP_SHARE


def _check_allocation(what, need, allowance, allowance_for):
    if need > allowance:
        import _memguard
        raise _memguard.memory_guard(what, need, allowance, allowance_for)


def _admit_plain_vector(n):
    _check_allocation("A vector of %d entries" % n, n * _SLOT_BYTES,
                      _allocation_allowance(), "one vector")


def _bounded_list(obj, limit=None, what="entries", total=None):
    """list(obj), reading at most limit + 1 items."""
    allowance = _allocation_allowance() if limit is None else None
    if limit is None:
        limit = allowance // _SLOT_BYTES
    if total is None:
        total = limit

    def too_long():
        if allowance is not None:
            _check_allocation("A list of %s" % what, (limit + 1) * _SLOT_BYTES,
                              allowance, "one list")
        raise ValueError("more than %d %s" % (total, what))

    # (a subclass can override __iter__: use the bounded iterator for it)
    if type(obj) in (list, tuple, range):
        if len(obj) > limit:
            too_long()
        return list(obj)
    if isinstance(obj, (str, bytes)):
        raise TypeError("%r is not a list of %s" % (obj, what))
    import itertools
    out = list(itertools.islice(iter(obj), limit + 1))
    if len(out) > limit:
        too_long()
    return out


def _dim(v, what="rows", negative=ArithmeticError):
    """An exact non-negative integer dimension: a float is a TypeError and
    a negative number an ArithmeticError (a ValueError for a vector space),
    as in Sage."""
    import operator
    if isinstance(v, float):
        raise TypeError("the number of %s must be an integer, not %r" % (what, v))
    try:
        n = operator.index(v)
    except TypeError:
        raise TypeError("the number of %s must be an integer, not %r" % (what, v))
    if n < 0:
        raise negative("the number of %s must be non-negative, not %d" % (what, n))
    return n


def _vector_dim(n):
    """The degree of a vector space, which does not allocate entries."""
    return _dim(n, "entries", ValueError)


def _dimensions(m, n):
    m, n = _dim(m, "rows"), _dim(n, "columns")
    if max(m, n) > _sys.maxsize:
        raise OverflowError("matrix dimension does not fit in a signed machine integer")
    return m, n


def _shape(m, n):
    """Admit the row lists and entry references before building a matrix."""
    m, n = _dimensions(m, n)
    _check_allocation("A %d x %d matrix" % (m, n), m * (_ROW_BYTES + n * _SLOT_BYTES),
                      _allocation_allowance(), "one matrix")
    return m, n


def _matrix_rows_read(rows, limit, loose):
    allowance = _allocation_allowance() if limit is None else None
    if isinstance(rows, (str, bytes)):
        raise TypeError("%r is not a list of rows" % (rows,))
    if limit is not None:
        rows = _bounded_list(rows, limit, "rows")
    out, used = [], 0
    for r in rows:
        if loose and not _is_matrix_row(r):
            r = (r,)
        elif isinstance(r, str):
            raise TypeError("a row of a matrix must be a list, not a string")
        if allowance is None:
            r = _bounded_list(r, limit - used, total=limit)
            used += len(r)
        else:
            used += _ROW_BYTES
            _check_allocation("The rows of a matrix", used, allowance, "one matrix")
            left = (allowance - used) // _SLOT_BYTES
            try:
                r = _bounded_list(r, left)
            except ValueError as e:
                if str(e) != "more than %d entries" % left:
                    raise
                _check_allocation("The rows of a matrix", used + (left + 1) * _SLOT_BYTES,
                                  allowance, "one matrix")
            used += len(r) * _SLOT_BYTES
        out.append(r)
    return out


def _is_one_entry(x):
    """Whether x is one number or element of a ring, not a function."""
    P = _ffmat()._scalar_parent(x)
    if P is None or _is_symbolic_function(x) or type(x).__name__ == "Expression" and not _is_sr_scalar(x):
        return False
    return _ffmat()._ring_class(P) is not None or _takes_entries(P)


def _ring_scalar(e, base):
    """(e, zero) for the scalar matrix of a ring element e (a polynomial or
    series): converted into base when one is given (its refusal is the
    caller's error), else in e's own ring, whose exact zero fills the rest
    (e - e keeps a p-adic precision)."""
    if base is not None:
        return base(e), base(0)
    P = e.parent()
    return e, (P.zero() if hasattr(P, "zero") else P(0))


def _is_matrix_row(x):
    # (a ring element is an entry even when iterable: a polynomial or series, as in Sage)
    return (hasattr(x, "__iter__") and not isinstance(x, (str, bytes, Matrix)) and not getattr(x, "_sb_ring_element", getattr(x, "_is_ffmatrix", False))
            or type(x).__name__ == "FFVector")


def _read_rows(rows, limit=None):
    """Read iterable rows within the allocation budget."""
    return _matrix_rows_read(rows, limit, False)


def _bounded_rows(rows, limit=None):
    """Read rows within the allocation budget, letting a scalar be a row."""
    return _matrix_rows_read(rows, limit, True)


def _matrix_data(entries, m, n, admit):
    """Read rectangular data with explicit dimensions and validate its shape."""
    if type(entries) not in (list, tuple, range):
        # An iterator must fit before it is read. Read at most m rows or
        # m*n scalars, according to the first item.
        admit(m, n)
        if isinstance(entries, (str, bytes)):
            raise TypeError("matrix data must be a sequence of entries")
        from itertools import chain
        items = iter(entries)
        missing = object()
        first = next(items, missing)
        if first is missing:
            entries = []
        else:
            limit = m if _is_matrix_row(first) else max(m * n, m)
            entries = _bounded_list(chain((first,), items), limit)
    count = len(entries)
    if count and _is_matrix_row(entries[0]):
        if count != m:
            raise ValueError("entries do not fill a matrix with %d rows" % m)
        if all(type(row) in (list, tuple, range) for row in entries):
            if any(len(row) != n for row in entries):
                raise ValueError("the rows of a matrix must all have %d entries" % n)
        admit(m, n)
        rows = _read_rows(entries, max(m * n, m))
        if any(len(row) != n for row in rows):
            raise ValueError("the rows of a matrix must all have %d entries" % n)
        return rows
    if count != m * n:
        if count and count == m:
            raise TypeError("a row of a matrix must be iterable")
        raise ValueError("entries has the wrong length")
    admit(m, n)
    return [list(entries[i * n:(i + 1) * n]) for i in range(m)]


def _vector_ring(R):
    """A base for vectors. Most rings inherit ParentMethods. Older
    algebras have zero and one, unlike a group, a vector space or a
    callable vector (which also has base_ring)."""
    if not callable(R) or type(R) is Vector:
        return False
    if isinstance(R, _ParentMethods) or _ffmat()._order_field(R) is not R or type(R).__name__ == "WeightRing_":
        return True
    if callable(getattr(R, "is_field", None)) or callable(getattr(R, "characteristic", None)):
        return True
    if not callable(getattr(R, "zero", None)) or not callable(getattr(R, "base_ring", None)):
        return False
    if callable(getattr(R, "nrows", None)) and callable(getattr(R, "ncols", None)):
        return R.nrows() == R.ncols()
    return callable(getattr(R, "one", None))


def _vector_inputs(args):
    """Resolve the base before reading entries, even for a degree or dict."""
    if not 1 <= len(args) <= 3:
        raise TypeError("vector() takes a ring, a degree and the entries")
    if _vector_ring(args[0]):
        if len(args) == 1:
            raise TypeError("'NoneType' object is not iterable")
        if len(args) == 2 and isinstance(args[1], int):
            import itertools
            n = _vector_dim(args[1])
            _admit_plain_vector(n)
            return args[0], itertools.repeat(0, n)
        # Two rings: the second supplies entries. Never enumerate an
        # infinite ring or fall back to indexing a polynomial ring.
        R = args[-1]
        if _vector_ring(R):
            if _ffmat()._mod_ring(R):
                _admit_plain_vector(R.order())
            elif not hasattr(R, "__iter__") or R is _sa().QQ or R is _sa().ZZ:
                raise TypeError("a vector needs iterable entries")
    elif len(args) > 1:
        if _vector_ring(args[1]):
            # A trailing degree is ignored, even for a dictionary.
            args = args[1], args[0]
        elif len(args) == 2:
            if isinstance(args[1], int):
                raise TypeError("first argument must be base ring of zero vector")
            args = args[:1]
    entries = args[-1]
    if isinstance(entries, int) and len(args) < 3:
        name = type(entries).__name__
        if type(entries) is type(_sa().Integer(0)):
            name = "sage.rings.integer.Integer"
        raise TypeError("'%s' object is not iterable" % name)
    comb = _sys.modules.get("_sage_combinat")
    if isinstance(entries, _sa().Primes) or comb is not None and isinstance(entries, comb._AllOf):
        raise NotImplementedError("infinite set")
    if len(args) == 1 and comb is not None and isinstance(entries, comb.Partitions):
        raise TypeError("unable to find a common ring for all elements")
    if isinstance(entries, dict) or len(args) == 3:
        return _mp()._vector_arguments(args)
    return args


def vector(*args, **kwds):
    """vector([1, 2, 3]), vector(QQ, [1/2, 1]) or vector([1/2, 1], QQ).

    EXAMPLES::

        sage: vector([1, 2/3]), vector(QQ, [1, 2]), vector(QQ, ["1/2", 3])
        ((1, 2/3), (1, 2), (1/2, 3))
        sage: vector(QQ, [1, None]), vector(ZZ, [None, 2])
        ((1, 0), (0, 2))
        sage: vector(QQ, [1, "a"])
        Traceback (most recent call last):
        ...
        TypeError: unable to convert a to an element of Rational Field
        sage: vector([1, "a"])
        Traceback (most recent call last):
        ...
        TypeError: unable to find a common ring for all elements
    """
    if set(kwds) - {"sparse"}:
        # (sparse=True gives the same entries, sagebrush's vectors being dense)
        raise TypeError("vector() got an unexpected keyword argument %r" % min(set(kwds) - {"sparse"}))
    args = _vector_inputs(args)
    nf = _sys.modules.get("_sage_nf")
    if len(args) == 1 and nf is not None and (isinstance(args[0], nf.NumberFieldElement) or nf._is_tower_element(args[0])):
        return args[0].vector()
    if len(args) == 2 and _is_ff(args[0]):
        return _ffmat().vector(args[0], args[1])
    if len(args) == 1 and isinstance(args[0], _loaded("_sage_ffmat", "FFVector")):
        return _ffmat().vector(args[0].base_ring(), args[0])
    ring = None
    if len(args) == 2:
        ring, args = args[0], args[1:]
    if ring is None and args and isinstance(args[0], Vector) and not isinstance(args[0], SeriesVector):
        # (a vector's own ring, QQ or SR, though its entries be integers:
        # vector(vector(QQ, [1, 0])) was over ZZ)
        ring = args[0]._ring
    # read once, boundedly (a generator was read twice: by the finite-field
    # test, then empty)
    entries = _bounded_list(args[0])
    sa = _sa()
    if ring is sa.ZZ or ring is sa.QQ:
        # (vector(ZZ, [GF(2)(1), ...]): the residues lifted, as Sage's conversion of Z/nZ into ZZ or QQ)
        IntegerMod = _loaded("_sage_ff", "IntegerMod")
        entries = [x._v if isinstance(x, IntegerMod) else _exact_entry(ring, x) if type(x).__name__ in _POLYNOMIALS else _nf_rational(x) for x in entries]
        # (an exact algebraic number in QQ or ZZ is that number: vector(QQ, [AA(1/2)]) is (1/2))
        # (and a decimal the simplest fraction, as QQ reads it: 0.1 is 1/10)
        entries = [ring(x) if _algebraic_element(x) else _decimal_in_qq(x) if ring is sa.QQ and _inexact_parent(x) is not None
                   else _exact_in(ring, x) if type(x).__name__ == "_ContinuedFraction" else x for x in entries]
    if type(ring).__name__ == "Order" and hasattr(ring, "_K"):
        # (over an order: each entry must be in it, and the vector is over the order's field)
        return _ffmat().vector(ring._K, [ring(x) for x in entries])
    if type(ring).__name__ == "SeriesRing_" and not ring._laurent:
        # a vector of power series (the D_p-valued p-adic L-series): the
        # entries in the ring, the ring kept through arithmetic
        return SeriesVector(ring, entries)
    if any(isinstance(x, str) or x is None for x in entries):
        if ring is sa.QQ or ring is sa.ZZ:
            # (converted as QQ(s) and ZZ(s) do, None as 0, else Sage's
            # TypeError; a string or None was kept as an entry)
            conv = []
            for x in entries:
                try:
                    conv.append(_exact_entry(ring, x) if isinstance(x, str) or x is None else x)
                except TypeError:
                    raise TypeError("unable to convert %s to an element of %r"
                                    % (_sa()._str_preview(x, quote=False) if isinstance(x, str) else x, ring))
            entries = conv
        elif ring is None:
            raise TypeError("unable to find a common ring for all elements")
    if ring is None and any(map(_is_symbolic_function, entries)):
        return _sa().symbolic_expression(list(entries))  # (x |--> (1, a*x), a callable vector)
    if ring is None and (_kinds((entries,)) & 2 or _meets_polynomials(entries)):
        # (before a decimal beside a polynomial is taken for its exact value)
        if _kinds((entries,)) & 2:
            import _sage_entries
            P, (entries,) = _sage_entries.one_ring((entries,))
            if _ffmat()._tower(P):
                return _ffmat().vector(P, entries)
        return Vector(entries)
    if ring is None:
        ring = _inferred_field([entries], adapt=False)
        if _is_ff(ring):
            return _ffmat().vector(ring, _inferred_rows(ring, [entries])[0])
        if ring is None:
            K = _entries_number_field(entries)
            if K is not None:
                return _ffmat().vector(K, entries)
        if _is_sr(ring):
            v = Vector(_sr_entry(x, False) for x in entries)
            v._ring = ring
            return v
    if ring is not None and ring is not sa.ZZ and ring is not sa.QQ and not _is_sr(ring):
        # (every entry in the ring named, and the ring kept: vector(GF(2)['x,y'], [1, 0])
        # was over ZZ, its double (2, 0); a symbol is the ring's variable, or refused)
        import _sage_entries
        v = Vector([_sage_entries.assigned(ring, x) if _takes_entries(ring) else ring(x) for x in entries])
        v._ring = ring
        return v
    if _is_sr(ring):
        entries = [_sr_entry(x) for x in entries]
    elif ring is not None and any(type(x).__name__ == "Expression" for x in entries):
        # (converted, or refused, by the ring that was asked for: vector(QQ, [w]) kept the symbol)
        try:
            v = Vector(_norm(ring(x)) if ring is sa.QQ or ring is sa.ZZ else ring(x) for x in entries)
        except TypeError:
            raise TypeError("unable to convert the entries %r to elements of %r" % (entries, ring))
        v._ring = ring
        return v
    elif ring is None and any(_is_sr_scalar(x) for x in entries):
        # (an element of a number field, or a polynomial, beside symbolic entries: in SR, by the field's embedding)
        entries = [_mp()._symbolic_polynomial(x) for x in entries]
    if _is_sr(ring):
        # (a number in SR as Sage converts it, as a matrix over SR does: a
        # Python float or complex stays one; it was made an exact rational,
        # and a number field's element was kept unconverted)
        number = lambda x: type(x) in (float, complex) or _inexact_parent(x) is not None or _algebraic_element(x)
        v = Vector(_sr_entry(x) if number(x) else _norm(x) for x in entries)
    else:
        v = Vector(_norm(x) for x in (_in_one_series_ring([entries])[0] if ring is None else entries))
    sa = _sa()
    if ring is None and not _numbers_only([entries]) and _ffmat()._ring_class(v.base_ring()) is None:
        # (the numbers beside power series, intervals or residues of polynomials are in their ring)
        return Vector(map(v.base_ring(), v))
    if ring is None and v.base_ring() in (sa.QQ, sa.ZZ):
        # (vector([1/2, 2]) is over QQ by its entries: its 2 is in QQ; so are vector([4/2, 1]) and
        # vector([QQ(1), 2]), whose QQ(1) is in QQ, not ZZ)
        v._ring = sa.QQ if any(isinstance(x, _F) or _is_rational(x) for x in entries) else v.base_ring()
    elif ring is None and v._ring is None and _is_sr(v.base_ring()):
        v._ring = sa.SR
    if ring is sa.QQ or ring is sa.ZZ:
        for x in v:
            if not isinstance(x, int) and (ring is sa.ZZ or not _is_rational(x)):
                raise TypeError("unable to convert %s to an element of %r" % (x, ring))
        v._ring = ring
    elif _is_sr(ring):
        # (vector(SR, [1, 2]) is over SR, not ZZ by its entries)
        v._ring = ring
    return v


def _series_entry(R, x, convert=False):
    """x as an element of the power series ring R, or TypeError. convert: x is an entry given for
    R (vector(R, [q, 1])), so a symbolic q converts, as R(q) does; a factor or a summand must be
    equal to its element of R, which a symbolic variable is not."""
    if convert:
        import _sage_entries
        return _sage_entries.assigned(R, x)
    if isinstance(x, str):
        raise TypeError("unable to convert %s to an element of %r" % (x, R))
    import _sage_ff
    if isinstance(x, (_sage_ff.IntegerMod, _sage_ff.FiniteFieldElement)) and x.parent() is not R._base:
        # (a finite-field element is not in a series ring over another field)
        raise TypeError("unable to convert %s to an element of %r" % (x, R))
    try:
        y = R(x)
    except (TypeError, ValueError, ArithmeticError):
        raise TypeError("unable to convert %s to an element of %r" % (x, R))
    # (R's conversion must not have changed the value: 1/2 is not in ZZ[[s]])
    if not isinstance(x, (list, tuple)) and not y == x:
        raise TypeError("unable to convert %s to an element of %r" % (x, R))
    return y


def _is_vector(o):
    return isinstance(o, Vector) or _is_ffvector(o)


def _series_op(u, v, op):
    from _sage_series import _vector_series_op
    return _vector_series_op(u, v, op)


class SeriesVector(Vector):
    """A vector over a power series ring R: entries in R, kept in R by
    +, -, negation and scalar multiplication (as Sage's free module).

    EXAMPLES::

        sage: R = PowerSeriesRing(QQ, 'T'); T = R.gen(); v = vector(R, [T, 1])
        sage: v + v, -v, T*v, v.parent()
        ((2*T, 2), (-T, -1), (T^2, T), Ambient free module of rank 2 over the principal ideal domain Power Series Ring in T over Rational Field)
        sage: v += v; v *= T; v, matrix(ZZ, [[1, 2], [3, 4]]) * v
        ((2*T^2, 2*T), (4*T + 2*T^2, 8*T + 6*T^2))
        sage: v[0] = 1/2; v
        (1/2, 2*T)
        sage: w = vector(PowerSeriesRing(ZZ, 's'), [1, 2]); w[0] = 1/2  # sagebrush only
        Traceback (most recent call last):
        ...
        TypeError: unable to convert 1/2 to an element of Power Series Ring in s over Integer Ring
    """

    def __init__(self, R, entries):
        # (read boundedly, as Vector)
        list.__init__(self, [_series_entry(R, x, True) for x in _bounded_list(entries)])
        self._ring = R

    def _beside(self, other):
        """The vector over the ring where it meets other."""
        if isinstance(other, Matrix) and _is_sr(other._base) or not isinstance(other, (Vector, Matrix)) and _ring_beside_series(other) is None:
            return self
        R = _meeting_ring((self._ring, other))
        return self if R is None or R is self._ring else SeriesVector(R, self)

    def _converted(self, xs):
        R = self._ring
        out = []
        for x in xs:
            if type(x).__name__ in ("Polynomial", "MPolynomial") and x.degree() <= 0:
                x = x.constant_coefficient()  # (a constant of any polynomial ring)
            out.append(_series_entry(R, x, True))
        return out

    # (with another vector: in the ring where the two parents meet)
    def __add__(self, other):
        if _is_vector(other):
            return _series_op(self, other, "+")
        r = _no_vector(self, other, "+")
        return NotImplemented if r is None else r

    def __radd__(self, other):
        return _series_op(other, self, "+") if _is_vector(other) else _FixedLength.__radd__(self, other)

    def __sub__(self, other):
        if _is_vector(other):
            return _series_op(self, other, "-")
        r = _no_vector(self, other, "-")
        return NotImplemented if r is None else r

    def __rsub__(self, other):
        return _series_op(other, self, "-") if _is_vector(other) else _FixedLength.__rsub__(self, other)

    def __neg__(self):
        r = self._hazy_multiple(-1)
        return SeriesVector(self._ring, [-a for a in self]) if r is None else r

    def __mul__(self, other):
        if _is_vector(other):
            return _series_op(self, other, "*")
        if other is None or isinstance(other, _SEQUENCES):
            raise TypeError("unsupported operand type(s) for *: 'SeriesVector' and '%s'" % type(other).__name__)
        if isinstance(other, Matrix):
            # v M: entries of M converted into R (refused when they are not
            # in it), the result in R^ncols
            self = self._beside(other)
            if other.nrows() != len(self):
                raise TypeError("unsupported operand parent(s) for *: '%r' and '%r'" % (self.parent(), other.parent()))
            R = self._ring
            if not len(self):
                _ffmat()._admit_size(R, 1, other.ncols())
            rows = self._matrix_entries(other)
            out = []
            for j in range(other.ncols()):
                t = R(0)
                for i in range(len(self)):
                    t = t + self[i] * rows[i][j]
                out.append(t)
            return SeriesVector(R, out)
        if type(other).__name__ == "PadicMatrix":
            return other._vecmat(self)
        if type(other).__name__ == "FFMatrix":
            raise NotImplementedError("products of vectors over power series rings with %s are not available in sagebrush yet" % type(other).__name__)
        if (R := _apart_ring(other)) is not None:
            _entries().met(self, other, "*", False, R)
        return self._scaled(other, False)

    def _scaled(self, c, left, divide=False):
        from _sage_series import _vector_scaled
        r = self._hazy_multiple(c, left, divide)
        if r is None:
            r = _vector_scaled(self, c, left, divide)
        if r is None:
            self = self._beside(c)
            c = _series_entry(self._ring, 1 / c if divide else c)
            r = SeriesVector(self._ring, [c * a if left else a * c for a in self])
        return r

    def __rmul__(self, other):
        if isinstance(other, Vector):
            return self.dot_product(other)
        if type(other).__name__ == "FFMatrix":
            raise NotImplementedError("products of %s with vectors over power series rings are not available in sagebrush yet" % type(other).__name__)
        if _is_vector(other):
            return _series_op(other, self, "*")
        if other is None or isinstance(other, _SEQUENCES):
            raise TypeError("unsupported operand type(s) for *: '%s' and 'SeriesVector'" % type(other).__name__)
        if (R := _apart_ring(other)) is not None:
            _entries().met(self, other, "*", True, R)
        return self._scaled(other, True)

    def _matvec(self, M):
        """M v for a matrix M over ZZ or QQ: M's entries converted into R
        (refused when they are not in it), the result in R^nrows."""
        if M.ncols() != len(self):
            raise TypeError("unsupported operand parent(s) for *: '%r' and '%r'" % (M.parent(), self.parent()))
        self = self._beside(M)
        R = self._ring
        out = []
        for r in self._matrix_entries(M):
            t = R(0)
            for a, b in zip(r, self):
                t = t + a * b
            out.append(t)
        return SeriesVector(R, out)

    def _matrix_entries(self, M):
        """M's entries in R; a matrix over QQ with R's coefficients not in
        QQ would need a larger ring (Sage: QQ[[s]] for ZZ[[s]]): refused."""
        R = self._ring
        if M._base is not _sa().ZZ and R._base is not M._base and M.base_ring() is not R:
            raise NotImplementedError("products of a matrix over %r with a vector over %r are not available in sagebrush yet" % (M._base, R))
        return [[_series_entry(R, x) for x in r] for r in M._rows]

    # in place: the vector operations (a new vector, as Sage's v += w), never
    # list concatenation or repetition
    def __iadd__(self, other):
        return self + other

    def __isub__(self, other):
        return self - other

    def __imul__(self, other):
        return self * other

    def __truediv__(self, other):
        if _is_vector(other) or isinstance(other, (Matrix, *_SEQUENCES)) or getattr(other, "_is_ffmatrix", False):
            return NotImplemented
        return self._scaled(other, False, True)

    def dot_product(self, other):
        if not _is_vector(other):
            raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (self.parent(), type(other)))
        return _series_op(self, other, "dot")

    def base_ring(self):
        return self._ring

    def parent(self):
        return SeriesModule(self._ring, len(self))

    def list(self):
        return list(self)


class SeriesModule:
    """The free module R^n over a power series ring R.

    EXAMPLES::

        sage: M = vector(PowerSeriesRing(ZZ, 's'), [1, 2]).parent(); M
        Ambient free module of rank 2 over the integral domain Power Series Ring in s over Integer Ring
        sage: M.rank(), M([3, 4]), M.zero()
        (2, (3, 4), (0, 0))
    """

    def __init__(self, R, n):
        self._R, self._n = R, n

    def __repr__(self):
        if self._R._laurent and self._R._base.is_field():
            return "Vector space of dimension %d over %r" % (self._n, self._R)
        kind = "principal ideal domain" if self._R._base.is_field() else "integral domain"
        return "Ambient free module of rank %d over the %s %r" % (self._n, kind, self._R)

    def __eq__(self, o):
        return isinstance(o, SeriesModule) and o._R is self._R and o._n == self._n

    def __ne__(self, o):
        return not self.__eq__(o)

    def __hash__(self):
        return hash(("SeriesModule", id(self._R), self._n))

    def base_ring(self):
        return self._R

    def rank(self):
        return _sa().Integer(self._n)

    degree = dimension = rank

    def zero(self):
        return SeriesVector(self._R, [0] * self._n)

    def __call__(self, entries):
        v = SeriesVector(self._R, entries)
        if len(v) != self._n:
            raise TypeError("entries must be a list of length %d" % self._n)
        return v


def _row_rings(data):
    """The ring of each row of a matrix constructor's data that is a vector
    with entries, else None, row by row (data a vector: its one ring): they
    meet with the entries' parents, in order (a row over SR beside one over
    a number field: the rows' rings meet, not only their entries)."""
    FFVector = _loaded("_sage_ffmat", "FFVector")
    def ring(v):
        if isinstance(v, FFVector):
            return v._base if len(v) else None
        if isinstance(v, Vector) and not isinstance(v, SeriesVector) and list.__len__(v):
            return v._ring
        return None
    return [ring(data)] if isinstance(data, Vector) or isinstance(data, FFVector) else [ring(r) for r in data] if isinstance(data, (list, tuple)) else []


def _beside_polynomials(rows):
    """Whether rows hold elements of a number field, AA or QQbar and of a
    ring that no pushout here knows (polynomials), but no other element that
    meets one: their matrix keeps the entries as they are.

    EXAMPLES::

        sage: K.<s> = QuadraticField(2); x = polygen(QQ); y = polygen(K)
        sage: vector([x, s]), matrix([[y, s], [s, y]]).det(), matrix([[x, 1], [2, s]]).det()
        ((x, s), x^2 - 2, s*x - 2)
    """
    if _numbers_only(rows):
        return False
    f = _ffmat()
    if any(type(x).__name__ in _POLYNOMIALS for r in rows for x in r):
        return _meets_polynomials([x for r in rows for x in r])
    kinds = {f._ring_class(f._scalar_parent(x)) for r in rows for x in r if not isinstance(x, (int, _F, float, complex, str)) and x is not None}
    return None in kinds and bool(kinds & {"nf", "AA", "QQbar"}) and kinds <= {None, "nf", "AA", "QQbar", "ZZ", "QQ"}


def _inferred_field(rows, extra=(), adapt=True):
    """Resolve the common parent when entries include a modular or inexact
    scalar; extra: rings of the rows that meet it too (_row_rings).

    The rule, as Sage's matrix(): the rows' rings and the entries' parents
    meet in order, row by row, each row's ring before its entries, the first
    of two rings that coerce into each other kept (RR then RDF: RR; RDF then
    RR: RDF). A Python float or complex entry (adapt; not in vector(list),
    where it is RDF or CDF) meets as a parent of its own below RDF (CDF): a
    ring RDF (CDF) coerces into keeps it (RR, CC, RDF, CDF), any other meets
    it as RDF (CDF), and where they meet in RDF (CDF) itself it stays a
    Python float (complex) (ZZ, RealField(100)); left at the end it is RDF
    (CDF). So [0.1r, RR(1)] and [RR(1), 0.1r] are over RR, [complex(1, 2),
    RR(1), CC(1)] over CC, [RealField(100)(1), 0.1r, RR(1)] over RR,
    [0.1r, ComplexField(100)(1)] over CC."""
    if _numbers_only(rows):
        return None
    import _sage_ff
    import _sage_ffmat
    from itertools import chain

    if not any(isinstance(x, (_sage_ff.IntegerMod, _sage_ff.FiniteFieldElement, float, complex))
               or (not isinstance(x, (int, _F)) and _inexact_parent(x) is not None)
               or _algebraic_element(x) or type(x).__name__ == "_TowerElement"
               for x in chain.from_iterable(rows)):
        return None

    import _sage_rdf
    sa = _sa()
    if _kinds(rows) & 2 or _beside_polynomials(rows) or any(SymbolicFunction in map(type, r) for r in rows):
        return None

    py = lambda P: P is float or P is complex

    def meet(B, R):
        if py(B) or py(R):
            if py(B) and py(R):
                return complex if complex in (B, R) else float
            f, P = (B, R) if py(B) else (R, B)
            D = _sage_rdf.CDF if f is complex else _sage_rdf.RDF
            k = _sage_ffmat._num_kind(P)
            if k is not None and (k[0] or f is float) and k[2] <= 53:
                return P
            M = meet(D, P) if f is B else meet(P, D)
            return f if M is D else M
        # (SR meets a number field with an embedding in SR, one without none,
        # as Sage's matrix of such rows: TypeError)
        kinds = {_sage_ffmat._ring_class(B), _sage_ffmat._ring_class(R)}
        if kinds == {"SR", "nf"}:
            K = R if _is_sr(B) else B
            return sa.SR if _sys.modules["_sage_nf"]._nf_embedded(K) else None
        if kinds == {"nf"} and B is not R:
            # (two cyclotomic fields: the field of both, as Sage)
            K = _entries_number_field([B.gen(), R.gen()])
            if K is not None:
                return K
        return _sage_ffmat._vector_pushout(B, R)

    rows = list(rows)
    aligned = len(extra) == len(rows)
    base = sa.ZZ
    parents = ([R for R in extra if R is not None] if not aligned else [])
    for k, row in enumerate(rows):
        if aligned and extra[k] is not None:
            parents.append(extra[k])
        for x in row:
            parent = type(x) if adapt and type(x) in (float, complex) else _sage_ffmat._scalar_parent(x)
            if parent is None:
                raise TypeError("unable to find a common ring for all elements")
            parents.append(parent)
    for parent in parents:
        # (an element of an order counts in the order's number field)
        if type(parent).__name__ == "Order" and hasattr(parent, "_K"):
            parent = parent._K
        base = meet(base, parent)
        if base is None:
            raise TypeError("unable to find a common ring for all elements")
    return _sage_rdf.RDF if base is float else _sage_rdf.CDF if base is complex else base


def _meets_polynomials(es):
    """Whether the elements es, one of them a polynomial or a fraction of
    polynomials, meet in such a ring (and not in SR)."""
    return any(type(x).__name__ in _POLYNOMIALS for x in es) and _mp()._meets_polynomials(es)


# type of an entry -> 1 for a polynomial or a fraction of them, 2 for an entry
# whose ring neither _base nor _poly of a matrix says (a series, a class of a
# quotient ring, an interval, a p-adic number, an element of a tower of fields), 0 for others
_KINDS = {int: 0, _F: 0, bool: 0, float: 0, complex: 0, str: 0, type(None): 0}


def _kind_of(x):
    k = _KINDS.get(type(x))
    if k is None:
        name = type(x).__name__
        if name in _POLYNOMIALS:
            k = 1
        elif name in ("Expression", "Rational") or isinstance(x, (int, _F, Matrix, Vector)):
            k = 0  # (numbers here: no other module is loaded for the question)
        else:
            f = _ffmat()
            P = f._scalar_parent(x)
            if P is None:
                return 0
            k = 2 if _takes_entries(P) or _is_padic(P) else 0
        _KINDS[type(x)] = k
    return k


def _kinds(rows):
    """The kinds (_kind_of) of the entries of rows, as bits; the types are
    looked at, not each entry."""
    types, k = set(), 0
    for r in rows:
        types.update(map(type, r))
    for t in types:
        n = _KINDS.get(t)
        k |= _kind_of(next(x for r in rows for x in r if type(x) is t)) if n is None else n
    return k


def _one_ring(rows):
    """(P, rows over P) for rows with a polynomial or a fraction of
    polynomials, P the ring where all entries meet (_sage_matrix_poly);
    (None, rows) for any others, in one ring too where an entry is a series,
    a class of a quotient ring or the like (_sage_entries): the entries then
    tell it (_held_ring)."""
    k = _kinds(rows)
    if k & 2:
        P, rows = _entries().one_ring(rows)
        return P if P is not None and _poly_parent(P) else None, rows
    return _mp()._one_ring(rows) if k else (None, rows)


def _held_ring(rows, whole=True):
    """The ring of rows whose entries are of kind 2 (_kind_of), all of them
    in it since they were put there (_one_ring), so that the first tells it;
    None for any others. Only intervals may be beside symbolic entries (over
    SR): whole looks for one."""
    for r in rows:
        for x in list.__iter__(r) if isinstance(r, list) else r:
            if _kind_of(x) != 2 or whole and type(x).__name__ == "RealIntervalElement" and any("Expression" in {t.__name__ for t in map(type, q)} for q in rows):
                return None
            return _ffmat()._scalar_parent(x)
    return None


def _even(rows, ncols):
    """The number of columns of rows, ncols if given: a matrix of that shape
    is admitted, and the rows are of one length, as Matrix has them.

    TESTS::

        sage: x = QQ['x'].gen(); matrix([[x, 1], [1]])
        Traceback (most recent call last):
        ...
        ValueError: the rows of a matrix must have the same length
    """
    if ncols is None:
        ncols = len(rows[0]) if rows else 0
    _shape(len(rows), ncols)
    if any(len(r) != ncols for r in rows):
        raise ValueError("the rows of a matrix must have the same length")
    return ncols


def _takes_entries(R):
    """Whether R is a ring that _over_held takes: one of polynomials, their
    fractions, series, a quotient of them, intervals or a tower of fields."""
    # (_sage_ffmat._tower asks the same, but a matrix over ZZ or QQ must not load that module for the question)
    return type(R).__name__ in _HELD_RINGS or isinstance(R, _loaded("_sage_nf_relative", "NumberField_relative"))


def _any_held(A, B):
    return _takes_entries(A.base_ring()) or _takes_entries(B.base_ring())


_HELD_RINGS = frozenset(("PolynomialRing_", "PolynomialRing_nf_", "PolynomialRing_ff_", "PolynomialRingInexact", "MPolynomialRing_", "_FractionField",
                         "_TowerRing", "_SeriesPolynomialRing", "SeriesRing_", "QuotientRing_", "_QuadraticQuotient", "RealIntervalField_"))


def _polynomials_ring(A):
    """The ring of the matrix or vector A when it is one of polynomials or
    their fractions, else None."""
    if isinstance(A, Matrix):
        return A._poly
    R = A._ring if isinstance(A, Vector) else getattr(A, "_base", None)
    return R if R is not None and R is not _sa().ZZ and R is not _sa().QQ and (_ffmat()._poly_ring(R) or type(R).__name__ in ("MPolynomialRing_", "_FractionField", "PolynomialRingInexact")) else None


def _in_ring(P, r):
    return _mp()._in_ring(P, r)


def _typed(A):
    """A, or for a matrix made by a join that records its ring (series,
    intervals, a quotient ring) the matrix that its entries give when they are
    typed in: every operation works on that one (_sage_join.Matrix).

    EXAMPLES::

        sage: q = QQ[['q']].gen(); M = matrix([[q]]).stack(matrix([[1]])); matrix([[1/q]])*M[:1], M*(1/q), M == 3
        (
             [   1]
        [1], [q^-1], False
        )
    """
    return A._typed() if isinstance(A, Matrix) and A._over is not None else A


def _as_held(A, M):
    """M, entries of the matrix A, over A's ring of polynomials when it has
    one, also when M shows none (it is empty)."""
    return M if A._poly is None else _in_ring(A._poly, M)


_PADIC = frozenset(("PadicMatrix", "pAdicCappedRelativeElement", "pAdicRingCappedRelative", "pAdicFieldCappedRelative"))


def _is_padic_vector(v):
    # (the result of an operation has no _ring: its entries tell)
    return type(v._ring or _held_ring((v,))).__name__ in _PADIC


def _over_one(f, op, left=False):
    """The method f of a matrix or vector, for op, that first takes the two
    operands to the ring where they meet when either has polynomials or is
    one (_sage_matrix_poly._over_one)."""
    @_ft.wraps(f)
    def g(self, *args, **kw):
        o = args[0] if args else None
        if isinstance(o, Matrix) and o._over is not None:
            return o._beside(g, self, op, args[1:], kw)
        if type(o).__name__ in _PADIC or isinstance(o, Vector) and isinstance(self, Matrix) and _is_padic_vector(o):
            import _sage_padic
            r = _sage_padic.beside(self, o, op, left)
            if r is not None:
                return r
        elif isinstance(o, Matrix) and isinstance(self, Vector) and op == "*" and _is_padic_vector(self):
            import _sage_padic
            return _sage_padic.vector_times(self, o)
        if op in _ARITHMETIC and (_no_entries(self) or _no_entries(o)) and (r := _entries().beside_none(self, o, op, left)) is not None:
            return r
        if op in _ARITHMETIC and ((R := _apart_ring(self)) is not None or (R := _apart_ring(o)) is not None):
            kind = type(self)
            self, o = _entries().met(self, o, op, left, R)
            args = (o, *args[1:])
            if type(self) is not kind:
                # (a vector over a number field, in the intervals by now: their own method)
                return getattr(self, f.__name__)(*args, **kw)
        if _polynomials_ring(self) is None and type(o).__name__ not in _POLYNOMIALS and not (
                (isinstance(o, (Vector, Matrix)) or _is_ffvector(o) or getattr(o, "_is_ffmatrix", False)) and _polynomials_ring(o) is not None):
            return f(self, *args, **kw)
        return getattr(_mp(), {"solve": "_solve_over_one", "dot": "_dot_over_one", "cross": "_cross_over_one"}.get(op, "_over_one"))(f, op, left)(self, *args, **kw)
    return g


_ARITHMETIC = frozenset("+-*/")
_APART = frozenset(("QuotientRing_", "_QuadraticQuotient", "RealIntervalField_"))


def _no_entries(x):
    return (isinstance(x, Matrix) or getattr(x, "_is_ffmatrix", False)) and not (x.nrows() and x.ncols())


def _apart_ring(x):
    """The ring of a matrix or vector, or of a class, when it is a quotient
    ring or one of intervals, which few rings meet; else None."""
    R = x._held() if isinstance(x, Matrix) else x._ring or _held_ring((x,)) if isinstance(x, Vector) else x.parent() if type(x).__name__ in ("QuotientElement", "QuotientRingElement") else None
    return R if type(R).__name__ in _APART else None


def _meet_first(*classes):
    """Put _over_one before the arithmetic of the classes, and before their
    solve_right, dot_product and cross_product."""
    for C in classes:
        for name, op, left in (("__add__", "+", False), ("__radd__", "+", True), ("__sub__", "-", False), ("__rsub__", "-", True),
                               ("__mul__", "*", False), ("__rmul__", "*", True), ("__truediv__", "/", False),
                               ("solve_right", "solve", False), ("dot_product", "dot", False), ("cross_product", "cross", False)):
            if name in C.__dict__:
                setattr(C, name, _over_one(C.__dict__[name], op, left))


def _normal_form(f):
    """The method f of a matrix, for one of polynomials that of
    _sage_matrix_poly."""
    @_ft.wraps(f)
    def g(self, *args, **kw):
        return f(self, *args, **kw) if self._poly is None else _mp()._normal_form(f, self, args, kw)
    return g


def _from_constants(f, g):
    """g (_normal_form's), but over a quotient ring _sage_entries.from_constants."""
    @_ft.wraps(f)
    def h(self, *args, **kw):
        if type(self._held()).__name__ in ("QuotientRing_", "_QuadraticQuotient"):
            return _entries().from_constants(f, self, args, kw)
        return g(self, *args, **kw)
    return h


for _k, _f in list(Matrix.__dict__.items()):
    if getattr(_f, "__name__", "") in ("charpoly", "minpoly", "hermite_form", "echelon_form", "smith_form", "elementary_divisors", "LU", "jordan_form",
                                       "eigenvectors_right", "eigenvectors_left"):
        setattr(Matrix, _k, _from_constants(_f, _normal_form(_f)) if _f.__name__ in ("LU", "jordan_form", "elementary_divisors") else _normal_form(_f))


from _sage_lang import SymbolicFunction, _arguments, _plain  # (the callable expressions f(x) = ...)


def _has_calls(v):
    return _is_symbolic_function(v) or isinstance(v, Matrix) and _call_of(v) is not None


def _by_expressions(f):
    """The method f of a matrix, for one of callable expressions by the expressions, the result with the arguments."""
    @_ft.wraps(f)
    def g(self, *args, **kw):
        if not _is_sr(self._base) and not any(map(_has_calls, (*args, *kw.values()))):
            return f(self, *args, **kw)
        c = _arguments((self, *args, *kw.values()))
        if c is None:
            return f(self, *args, **kw)
        return SymbolicFunction(0, c)._wrap(f(_plain(self), *map(_plain, args), **{k: _plain(v) for k, v in kw.items()}))
    return g


for _k in ("determinant", "det", "inverse", "adjugate", "solve_right", "echelon_form", "augment", "stack"):
    setattr(Matrix, _k, _by_expressions(getattr(Matrix, _k)))
_POLYNOMIALS = frozenset(("Polynomial", "Polynomial_nf", "Polynomial_ff", "PolynomialInexact", "MPolynomial", "FractionFieldElement", "MFraction", "_TowerPolynomial", "_SeriesPolynomial"))
_meet_first(Vector, Matrix)


def _loose_matrix(rows, ncols):
    """The matrix that holds rows as they are, or over the ring of its
    polynomials (_one_ring), whose _base is SR."""
    ncols = _even(rows, ncols)
    M = Matrix(_sa().SR, [], ncols)
    M._poly, rows = _one_ring(_in_one_series_ring(rows))
    M._rows = _one_arguments([list(r) for r in rows])
    return M


def _over_both(A, B, rows, ncols):
    """The matrix of rows computed from the matrices A and B: over the ring
    of both, its entries as they are where A or B holds polynomials."""
    base = A._same(B)
    if _is_sr(base):
        rows = _in_one_series_ring(rows, A, B)
    if _is_sr(base) and any(map(_ffmat()._nf()._loose, (A, B))):
        return _loose_matrix(rows, ncols)
    return Matrix(base, rows, ncols)


def _algebraic_element(x):
    """Whether x is an element of a number field, AA or QQbar: a vector or
    matrix with one is over the ring where its entries meet (vector([a,
    1/2]) is over a's field, as Sage; it was over SR)."""
    if isinstance(x, (int, _F, str)) or x is None or type(x).__name__ in ("Rational", "Expression"):
        return False
    f = _ffmat()
    P = f._scalar_parent(x)
    return P is not None and f._ring_class(P) in ("nf", "AA", "QQbar")


def _sr_entry(x, keep=True):
    """x as an entry over SR, as Sage converts it (_sage_matrix_more)."""
    if type(x) is int:
        return _symbolic_entry(x)
    import _sage_matrix_more
    return _sage_matrix_more._sr_entry(x, keep)


# (the degree up to which cyclotomic entries are put in the field of all of them)
_CYCLO_COMPOSITUM_DEGREE = 1000


def _entries_number_field(entries):
    """The number field of entries that are all rational or in one number
    field (a relative one and its base fields; or cyclotomic fields: the one
    that holds the others, else Q(zeta_n) for the least common multiple n of
    their orders), at least one of them in the field; None otherwise.

    EXAMPLES::

        sage: K.<a> = QuadraticField(5); v = vector([a, 1]); v.base_ring() is K, v == vector(K, [a, 1])
        (True, True)
        sage: vector(QQ, [1, 2])*a + vector([a, a])
        (2*a, 3*a)
        sage: v = vector([K.ring_of_integers()(a), 1]); v*v, 2*v
        (6, (2*a, 2))
        sage: z3, z4, z12 = [CyclotomicField(i).gen() for i in (3, 4, 12)]
        sage: vector([z3, z4]), vector([z3, z4, z12]).base_ring(), vector([z12, z4, z3]).base_ring()
        ((zeta12^2 - 1, zeta12^3), Cyclotomic Field of order 12 and degree 4, Cyclotomic Field of order 12 and degree 4)
    """
    nf = _sys.modules.get("_sage_nf")  # (not loaded: no entry is in one)
    if nf is None:
        return None
    import _sage_ffmat, math
    rel = _sys.modules.get("_sage_nf_relative")
    fields, L = [], None
    for x in entries:
        if isinstance(x, nf.NumberFieldElement):
            F = x._K  # (the field, not parent(): an element of an order counts as one of its field)
            if not any(F is G for G in fields):
                fields.append(F)
        elif rel is not None and isinstance(x, rel._RelativeElement):
            F = x.parent()
            if L is None or F is not L and rel._below(F, L):
                L = F
            elif F is not L and not rel._below(L, F):
                return None
        elif not isinstance(x, (int, _F)):
            return None
    if L is not None:
        B = L.base_field()
        return L if all(rel._below(L, F) or not isinstance(B, rel.NumberField_relative) and nf._cyclo_maps(F, B) for F in fields) else None
    if len(fields) < 2:
        return fields[0] if fields else None
    if not all(nf._cyclo_order(F) and nf._nf_embedded(F) for F in fields):
        return None
    K = fields[0]
    for F in fields[1:]:
        if nf._cyclo_maps(F, K):
            continue
        if not nf._cyclo_maps(K, F):
            n = math.lcm(int(nf._cyclo_order(K)), int(nf._cyclo_order(F)))
            d = n
            for p in nf._prime_divisors(n):
                d = d // p * (p - 1)
            if d > _CYCLO_COMPOSITUM_DEGREE:
                return None
            F = nf.CyclotomicField(n)
        K = F
    return K


def _inferred_rows(base, rows):
    # A residue with modulus divisible by the characteristic maps through
    # the prime field before embedding in its extension.
    import _sage_ff
    if _is_sr(base):
        return [[_sr_entry(x) for x in row] for row in rows]
    if isinstance(base, _sage_ff.FiniteField_ext):
        return [[base._prime_field(x) if isinstance(x, _sage_ff.IntegerMod) else x
                 for x in row] for row in rows]
    return rows


def _gcd_coefficients(a, b):
    """(g, s, t), s a + t b = g = gcd(a, b), for a, b > 0 neither dividing
    the other, as Sage's integer Hermite transformation takes them: GMP's
    (|s| < b / 2g and |t| < a / 2g, or its stated exceptions), then the
    smaller operand's coefficient reduced modulo the larger operand (into
    [0, larger))."""
    import math
    g = math.gcd(a, b)
    if a == 2 * g:
        s, t = (g - b) // a, 1
    elif b == 2 * g:
        s, t = 1, (g - a) // b
    else:
        B = b // g
        s = pow(a // g, -1, B)
        if 2 * s > B:
            s -= B
        t = (g - s * a) // b
    if a < b:
        if s < 0:
            s, t = s + b, t - a
    elif t < 0:
        s, t = s - b, t + a
    return g, s, t


def _hnf_pair(a, b):
    """((s, t), (u, v)) for a pivot entry a and an entry b != 0 below it: the
    rows (s r + t r', u r + v r') take (a, b) to (g, 0)."""
    sb = 1 if b > 0 else -1
    if a == 0:
        return (0, sb), (1, 0)
    sa = 1 if a > 0 else -1
    A, B = abs(a), abs(b)
    if B % A == 0:
        g, s, t = A, 1, 0
    elif A % B == 0:
        g, s, t = B, 0, 1
    else:
        g, s, t = _gcd_coefficients(A, B)
    return (s * sa, t * sb), (sa * (-b // g), A // g)


def _hnf_row_bytes(row):
    # (a row's entries' bytes, as _hnf_pairs admits them: their bits, twice
    # for a step's new rows, and an object each)
    return sum(2 * (x.bit_length() // 8) + 32 for x in row)


class _HnfPairsAdmit:
    """The entries of _hnf_pairs' [A | I], admitted by the memory guard at
    every pairwise step: Sage's steps don't reduce the rows below until the
    end, and within one column whose gcd shrinks slowly every step grows the
    pivot row and the row it meets.  A running total of _hnf_row_bytes,
    updated by a step's two rows, against a quarter of the heap
    (_capacity.heap_figure, the guards' figure)."""

    def __init__(self, M, shape=None):
        import _capacity
        self.limit = _capacity.heap_figure() // 4
        self.shape = shape or (len(M), len(M[0]) - len(M) if M else 0)
        self.need = sum(_hnf_row_bytes(r) for r in M)
        self.check()

    def step(self, old, new):
        self.need += sum(_hnf_row_bytes(r) for r in new) - sum(_hnf_row_bytes(r) for r in old)
        self.check()

    def check(self):
        if self.need > self.limit:
            import _memguard
            raise _memguard.memory_guard("The Hermite form's transformation of a %d x %d integer matrix (its entries' growth)" % self.shape, self.need, self.limit, "one matrix")


def _hnf_pairs(a, m, n):
    """(H, U), U a = H in Hermite form, by Sage's steps for a tall integer
    matrix of full column rank: for each column, the pivot row meets each
    row below by _hnf_pair (a zero pivot first takes the last row with a
    nonzero entry, and goes to the bottom), the pivot is made positive, and
    the rows above are reduced into [0, pivot)."""
    M = [list(r) + [int(i == j) for j in range(m)] for i, r in enumerate(a)]
    admit = _HnfPairsAdmit(M)
    r = 0
    pivots = []
    for c in range(n):
        if r >= m:
            break
        if M[r][c] == 0:
            p = next((i for i in range(m - 1, r, -1) if M[i][c] != 0), None)
            if p is None:
                continue
            M[r:] = [M[p]] + [M[i] for i in range(r + 1, m) if i != p] + [M[r]]
        for i in range(r + 1, m):
            if M[i][c] != 0:
                (s, t), (u, v) = _hnf_pair(M[r][c], M[i][c])
                old = (M[r], M[i])
                M[r], M[i] = [s * x + t * y for x, y in zip(M[r], M[i])], [u * x + v * y for x, y in zip(M[r], M[i])]
                admit.step(old, (M[r], M[i]))
        if M[r][c] < 0:
            M[r] = [-x for x in M[r]]
        pivots.append((r, c))
        r += 1
    for r, c in pivots:
        for k in range(r):
            q = M[k][c] // M[r][c]
            if q:
                # (the U part grows by each pivot's reduction: admitted too)
                old = M[k]
                M[k] = [x - q * y for x, y in zip(M[k], M[r])]
                admit.step((old,), (M[k],))
    return [row[:n] for row in M], [row[n:] for row in M]


def _identity_rows(K, m):
    # the m x m identity's rows over K (allocates m^2 entries: callers check _shape(m, m) first)
    return [[K(1) if i == j else K(0) for j in range(m)] for i in range(m)]


def _maxspin(A, v):
    """The vectors v, v A, v A^2, ... up to the first one in the span of those before it.  v stays as it was
    given; the others and the span are over the ring where v and A meet or its field of fractions (Sage converts them
    down into v's, often a TypeError; of residues it counts the integers that stand for them); of rounded numbers the
    exact values count (_sage_matrix_more._RoundedSpan)."""
    if not isinstance(v, (Vector, _ffmat().FFVector)):
        raise TypeError("v must be a FreeModuleElement")
    if not any(x != 0 for x in v):
        return []
    n = A.nrows()
    if A.ncols() != n or len(v) != n:
        raise TypeError("maxspin needs a square matrix and a vector of its degree")
    from _sage_matrix_more import _span_for, _entry_bytes, _AlgebraicSpan
    _shape(n, 2 * n)
    w = v * A
    P = w.base_ring()
    if v.base_ring() is _sa().ZZ and _ffmat()._mod_ring(P) and not any(P(x) for x in v):
        return []
    span = _span_for(A, v, w)
    out, allowance, size = [], _allocation_allowance(), lambda u: sum(map(_entry_bytes, u))
    # (exact entries grow with each product: by at least an entry of A, and by as much as last time; a second and
    # a third copy are at work.  The span asks for the memory of its own rows)
    step, held, last = n * max(_entry_bytes(x) for r in A._rows for x in r), 0, None
    while span.add(v):
        out.append(v)
        if len(out) == n and isinstance(span, _AlgebraicSpan):
            break  # (the next product is the dearest, and depends on these)
        now = size(v)
        held += now
        _check_allocation("The next of the vectors v, v A, v A^2, ...", 3 * (held + now + max(step, now - (last or now))), allowance, "one list")
        last, v = now, w if len(out) == 1 else v * A
    return out


def _smith_field_shapes(m, n):
    """The field Smith form's allocations, checked before any is made (as
    _smith_uv's): the transforms, m x m and n x n, and the augmented
    [A | I], m x (n + m); beyond what _shape admits, the memory guard's
    SagebrushMemoryError (a 1 x 100000 matrix would ask for 10^10 entries
    of V).
    """
    _shape(m, m)
    _shape(n, n)
    _shape(m, n + m)


def _smith_uv(a, n=None):
    from _sage_matrix_more import smith_from_columns
    m = len(a)
    if n is None:
        n = len(a[0]) if m else 0
    _shape(m, n)
    _shape(m, m)
    _shape(n, n)
    Z = _sa().ZZ
    if not m or not n:
        return Matrix(Z, a, n), identity_matrix(Z, m), identity_matrix(Z, n)
    D, U, V = smith_from_columns(a)
    return Matrix(Z, D, n), Matrix(Z, U, m), Matrix(Z, V, n)


def _is_padic(R):
    """Whether R is Zp(p) or Qp(p) (lib/_sage_padic.py)."""
    return isinstance(R, _loaded("_sage_padic", "pAdicGeneric_"))


def _padic_base_of(rows):
    """The ring of a matrix with p-adic entries: Sage's pushout of the
    entries' parents (a field if one is,
    the larger cap), None when no entry is p-adic.  Different primes are a
    TypeError (as Sage); other entries than integers and rationals with
    p-adic ones are refused."""
    _sage_padic = _sys.modules.get("_sage_padic")
    if _sage_padic is None:
        return None  # (no p-adic number exists yet)
    from itertools import chain
    parents = [x.parent() for x in chain.from_iterable(rows)
               if isinstance(x, _sage_padic.pAdicCappedRelativeElement)]
    if not parents:
        return None
    P = parents[0]
    for Q in parents[1:]:
        if Q._p != P._p:
            raise TypeError("unable to find a common ring for all elements")
        P = _sage_padic._pushout(P, Q)
    for x in chain.from_iterable(rows):
        if not (isinstance(x, (_sage_padic.pAdicCappedRelativeElement, int, _F)) or type(x).__name__ in ("Integer", "Rational")):
            raise NotImplementedError("matrices of p-adic numbers and %r are not available in sagebrush yet" % (x,))
        if (isinstance(x, _F) or type(x).__name__ == "Rational") and not P._field:
            P = P.fraction_field()
    return P


def _plain_base(base):
    """Whether this module's Matrix holds matrices over base: ZZ, QQ and
    SR (finite fields, generic fields and p-adics have their own
    modules; other rings are refused)."""
    sa = _sa()
    return base is sa.ZZ or base is sa.QQ or _is_sr(base)


def _is_parent(R):
    """Whether R is a ring or other parent rather than a list of rows.  A
    number field or an order in one is recognised by its type: it has none
    of the methods above, and matrix(K, 0, 0, []) iterated K[0], K[1], ...
    until the heap ran out (astra's HARD-541-1).  (A callable object that
    iterates rows is row data, as in Sage: astra's CORR-260-1.)"""
    if callable(getattr(R, "is_field", None)) or callable(getattr(R, "characteristic", None)) or callable(getattr(R, "base_ring", None)) and not hasattr(R, "nrows"):
        return True
    nf = _sys.modules.get("_sage_nf")
    ideals = _sys.modules.get("_sage_nf_ideal")
    return ((nf is not None and isinstance(R, nf.NumberField_absolute))
            or (ideals is not None and isinstance(R, ideals.Order)))


def _int_dims(args):
    """args with each integral Rational and symbolic integer among the first three (a ring and
    two dimensions) as an int; a scalar entry there keeps its value (the
    third of matrix(2, 2, QQ(2)) is its entry, in QQ, no dimension)."""
    ring = 1 if args and not (isinstance(args[0], int) or type(args[0]).__name__ in ("Rational", "Expression")) else 0
    last = ring + 2 if len(args) - ring >= 3 else 3
    if ring and len(args) == 4 and type(args[3]).__name__ == "Expression" and not _is_sr(args[0]) and _is_parent(args[0]):
        args = args[:3] + (args[0](args[3]),)  # (the scalar in the ring)
    return tuple(_int_dim(a) if k < last else a for k, a in enumerate(args))


def _int_dim(a):
    """a, a whole number of QQ or SR as an int."""
    name = type(a).__name__
    if name == "Rational" and a.denominator == 1:
        return int(a)
    if name == "Expression":
        try:
            return a.__index__()
        except TypeError:
            pass
    return a


def _dict_index(v):
    """A row or column index of a matrix's dict of entries, as Sage converts
    it: an integer (an integral rational too), else Sage's TypeError."""
    import operator
    if isinstance(v, float):
        raise TypeError("'sage.rings.real_mpfr.RealLiteral' object cannot be interpreted as an integer")
    if type(v).__name__ == "Rational" or isinstance(v, _F):
        if v.denominator != 1:
            raise TypeError("unable to convert rational %s to an integer" % v)
        return int(v.numerator)
    try:
        return operator.index(v)
    except TypeError:
        raise TypeError("'%s' object cannot be interpreted as an integer" % type(v).__name__)


def _dict_key(k):
    """The (row, column) of a key of a matrix's dict of entries: a pair,
    each an integer, with Sage's errors for another key."""
    import itertools
    # (Python's iterator protocol: __iter__, or a sequence's __getitem__,
    # the correctness review's CORR-PR107-3; at most three items are taken)
    try:
        it = iter(k)
    except TypeError:
        raise TypeError("'%s' object is not iterable" % ("sage.rings.integer.Integer" if type(k) is int else type(k).__name__)) from None
    ij = list(itertools.islice(it, 3))
    if len(ij) < 2:
        raise ValueError("need more than %d value%s to unpack" % (len(ij), "" if len(ij) == 1 else "s"))
    if len(ij) > 2:
        raise ValueError("too many values to unpack (expected 2)")
    return _dict_index(ij[0]), _dict_index(ij[1])


def _none_is_zero(R):
    """Whether a dict's entry None is a 0 of a matrix over R: over every ring but the real fields, AA and
    QQbar (and SR, which refuses it itself), as in Sage."""
    import _sage_ffmat
    if not _sage_ffmat._is_ff(R):
        return _is_padic(R)
    k = _sage_ffmat._inexact_kind(R)
    return k[0] if k is not None else R is not _sa().AA and R is not _sa().QQbar


def _dict_entries(d, dims):
    """matrix(..., {(i, j): x, ...}): the dimensions and the row-major
    entries (zeros elsewhere), as Sage (black-box against Sage 10.9).
    dims is () (the dimensions from the largest indices), (n,) (n x n) or
    (r, c).  Every key is read, and checked, before any entry is placed or
    converted: given dimensions, all are made integers first, then each is
    range-checked (row first; a negative index counts from the end, as in
    Python); without them, each key in turn (no negative index).  A later
    key for the same position wins.  The size is admitted (_shape) after
    the keys and before the entries are allocated.  A dict of more keys than
    any admitted matrix has positions is refused before it is read, and a
    dict subclass is read as a dict (its own items() not called).
    Returns r, c, the (position, value) pairs in the dict's order, the
    overwritten ones too (Sage infers the ring from all of them, and its
    default, sparse constructor converts all of them), and whether a
    position was given twice (only possible with negative indices); the
    caller places them."""
    _check_allocation("The entries of a matrix", dict.__len__(d) * _ROW_BYTES,
                      _allocation_allowance(), "one matrix")
    items = dict.items(d)
    if dims:
        r, c = _dim(dims[0]), _dim(dims[-1], "columns")
        keys = [(_dict_key(k), v) for k, v in items]
        placed = []
        for (i, j), v in keys:
            if not -r <= i < r:
                raise IndexError("invalid row index %d" % i)
            if not -c <= j < c:
                raise IndexError("invalid column index %d" % j)
            placed.append((i % r, j % c, v))
    else:
        placed = []
        for k, v in items:
            i, j = _dict_key(k)
            if i < 0:
                raise IndexError("invalid row index %d" % i)
            if j < 0:
                raise IndexError("invalid column index %d" % j)
            placed.append((i, j, v))
        r = max((i for i, _, _ in placed), default=-1) + 1
        c = max((j for _, j, _ in placed), default=-1) + 1
    r, c = _shape(r, c)
    placed = [(i * c + j, v) for i, j, v in placed]
    return r, c, placed, len({p for p, _ in placed}) < len(placed)


def _dict_base(vals):
    """Infer a p-adic, exact rational or symbolic base from dict values."""
    sa = _sa()
    pb = _padic_base_of([vals]) if vals else None
    if pb is not None:
        return pb

    def kind(x):
        if _is_rational(x):
            return 1  # (QQ(1) is in QQ)
        try:
            return 0 if _F(x).denominator == 1 else 1
        except (TypeError, ValueError):
            return 2
    k = max([kind(x) for x in vals] or [0])
    return sa.SR if k == 2 else sa.QQ if k else sa.ZZ


def matrix(*args, **kwds):
    """matrix([[1, 2], [3, 4]]), matrix(ZZ, rows), matrix(QQ, 2, 2, entries),
    matrix(ZZ, 3, 3, range(9)); entries may be a dict {(i, j): x}.

    EXAMPLES::

        sage: matrix([[1, 2], [3, 4]])
        [1 2]
        [3 4]
        sage: matrix(QQ, 2, 3, [1, 2, 3, 4, 5, 6])
        [1 2 3]
        [4 5 6]
        sage: matrix(Graph([(0, 1), (1, 2)]))
        [0 1 0]
        [1 0 1]
        [0 1 0]
        sage: matrix(Graph([(0, 1)]), 2)
        Traceback (most recent call last):
        ...
        TypeError: too many arguments in matrix constructor
    """
    ncols = None  # (kept for a matrix with no rows)
    sa = _sa()
    # A module element can only exist once its module has loaded.
    modules = _sys.modules.get("_sage_free_module")
    if len(args) == 1 and modules is not None and isinstance(args[0], modules._ModuleVector):
        args = modules._matrix_args(args[0], kwds)
    # dimensions that are integral rationals, as Sage takes them, before any
    # dispatch (matrix(QQ, 4/2, 4/2, 1) failed once 4/2 was a Rational;
    # over Qp the column count became the scalar entry)
    if set(kwds) - {"sparse"}:
        # (nrows=, ncols= and immutable= as Sage takes them; any other
        # keyword is refused: each was ignored, matrix(v, nrows=2) a row)
        kwds = dict(kwds)
        immutable = kwds.pop("immutable", False)
        if "nrows" in kwds or "ncols" in kwds:
            import _sage_matrix_more
            args = _sage_matrix_more._kwd_dims(args, kwds.pop("nrows", None), kwds.pop("ncols", None))
        if set(kwds) - {"sparse"}:
            raise NotImplementedError("matrix(..., %s=...) is not available in sagebrush yet" % sorted(set(kwds) - {"sparse"})[0])
        M = matrix(*args, **kwds)
        if immutable:
            M.set_immutable()
        return M
    # (after the keywords: matrix(QQ(2), nrows=2) has the entry QQ(2), no dimension)
    args = _int_dims(args)
    if args and isinstance(args[-1], dict) and 1 <= len(args) <= 4:
        # matrix(D), matrix(R, D), matrix([R,] n, D), matrix([R,] r, c, D):
        # the entries of a dict of positions (its keys were read as a list
        # of entries: matrix(ZZ, 2, 2, {(0, 1): 3}) was [0 1] / [0 1])
        head = list(args[:-1])
        ring = head[:1] if head and not isinstance(head[0], int) else []
        dims = head[len(ring):]
        if len(dims) <= 2:
            r, c, placed, aliased = _dict_entries(args[-1], tuple(dims))
            vals = [v for _, v in placed]
            if ring:
                base = ring[0]
                if any(v is None for v in vals) and _none_is_zero(base):
                    placed = [(p, 0 if v is None else v) for p, v in placed]
                    vals = [v for _, v in placed]
            else:
                base = _inferred_field([vals])
                if base is None:
                    base = _dict_base(vals)
                else:
                    vals = _inferred_rows(base, [vals])[0]
                    placed = [(p, v) for (p, _), v in zip(placed, vals)]
            ent = [0] * (r * c)
            # (Sage's flag by truth value: None, or no flag, is a dict's
            # default, sparse; 0 is False; the correctness review's CORR-PR107-2)
            sparse = kwds.get("sparse")
            if aliased and (sparse is None or bool(sparse)):
                # a position given twice: Sage's default constructor for a
                # dict (sparse) converts every value in the dict's order,
                # the overwritten ones too (one that doesn't convert is its
                # error), and a value that is zero in the ring does not
                # overwrite; sparse=False places the values as given, the
                # last one winning, and converts the result (the correctness review's
                # CORR-PR107-2).  (The values are no more than the dict's
                # keys, converted as one row, which admits them.)
                conv = vals if _is_sr(base) else matrix(base, 1, len(vals), [vals]).list()
                for (p, _), x in zip(placed, conv):
                    if x != 0:
                        ent[p] = x
            else:
                for p, v in placed:
                    ent[p] = v
            # (as rows, so that an entry that is a list stays one entry)
            rows = [ent[i * c:(i + 1) * c] for i in range(r)] if c else ent
            if _is_sr(base):
                rows = rows if c else [[] for _ in range(r)]
                return Matrix(base, [[_sr_entry(x) for x in t] for t in rows] if ring else rows, c)
            return matrix(base, r, c, rows, **kwds)
    base = None
    is_graph = lambda a: any(c.__name__ == "GenericGraph" for c in type(a).__mro__)
    if any(is_graph(a) for a in args):
        # matrix(G), matrix(R, G), with dimensions before G if wanted: the
        # graph's adjacency matrix, as Sage (matrix(Graph([(0, 1)])) was the
        # 1 x 2 row [0 1]: the correctness review's hunt). A graph before other arguments
        # (matrix(G, 2), matrix(ZZ, G, 2)) is Sage's TypeError; it was
        # iterated as a list of entries (the correctness review's CORR-EA6-1).
        if not is_graph(args[-1]) or any(is_graph(a) for a in args[:-1]):
            raise TypeError("too many arguments in matrix constructor")
        if set(kwds) - {"sparse"}:
            raise NotImplementedError("matrix(..., graph, %s) is not available in sagebrush yet" % ", ".join(sorted(kwds)))
        rest = list(args[:-1])
        ring = rest.pop(0) if rest and not isinstance(rest[0], int) else None
        if len(rest) > 2 or not all(isinstance(d, int) and not isinstance(d, bool) for d in rest):
            raise TypeError("too many arguments in matrix constructor")
        # the dimensions and the n x n size are checked before the
        # adjacency matrix is built (matrix(Graph(10000)) reached 1 GB
        # before the entry cap: the hardening review's HARD-6B4-1)
        n = args[-1].order()
        if rest and (rest[0] != n or rest[-1] != n):
            raise ValueError("the dimensions %s do not match the graph's %d vertices" % (" x ".join(map(str, rest)), n))
        _shape(n, n)
        A = args[-1].adjacency_matrix()
        if ring is None:
            return A
        return matrix(ring, [list(r) for r in A.rows()])
    if args and _is_ff(args[0]):
        return _ffmat().matrix(*args, **kwds)
    if len(args) == 1 and isinstance(args[0], _loaded("_sage_ffmat", "FFVector")):
        # (one row, over the vector's ring)
        return _ffmat().FFMatrix(args[0].base_ring(), [args[0]._e])
    if len(args) == 1 and isinstance(args[0], _loaded("_sage_ffmat", "FFMatrix")):
        a = args[0]
        return _ffmat().FFMatrix(a.base_ring(), a._rows, a.ncols())
    if args and (_is_padic(args[0]) or type(args[0]).__name__ == "PadicMatrix" and len(args) == 1):
        import _sage_padic
        return _sage_padic.padic_matrix(*args) if _is_padic(args[0]) else args[0].copy()
    if args and (_is_sr(args[0]) or not isinstance(args[0], (Matrix, Vector)) and args[0] in (sa.ZZ, sa.QQ)):
        base, args = args[0], args[1:]
    if base is None and args and _takes_entries(args[0]):
        base, args = args[0], args[1:]
    if base is None and args and not isinstance(args[0], (list, tuple, range)) and _is_parent(args[0]):
        # a ring this function does not know: never iterated (Zp's K[0],
        # K[1], ... would build polynomial rings forever)
        raise NotImplementedError("matrices over %r are not available in sagebrush yet" % (args[0],))
    if len(args) >= 2 and isinstance(args[0], int) and isinstance(args[1], int):
        r, c = _dimensions(args[0], args[1])
        ent = args[2] if len(args) > 2 and args[2] is not None else 0
        ncols = c
        if base is None and not _is_matrix_row(ent) and not callable(ent):
            inferred = _inferred_field([[ent]])
            if _is_ff(inferred):
                return _ffmat().matrix(inferred, r, c, ent)
        if isinstance(ent, (int, _F)) or type(ent).__name__ in ("Rational", "Expression") or type(ent) not in (list, tuple, range, dict) and (_kind_of(ent) or _is_one_entry(ent)) or isinstance(ent, str) and base is not None or _is_symbolic_function(ent) and not ent._vec:
            if ent != 0 and r != c:
                # (matrix(QQ, 2, 3, 1) was a 2 x 3 "diagonal" matrix)
                raise TypeError("nonzero scalar matrix must be square")
            _shape(r, c)
            rows = [[ent if i == j else 0 for j in range(c)] for i in range(r)]
        elif getattr(ent, "_sb_ring_element", False):
            # (a polynomial or series is a scalar, not a list of entries: matrix(2, 2, p^3)
            # is p^3 times the identity, as Sage; its coefficients are never the entries)
            # (with an explicit ring, converted into it first: matrix(QQ, 2, 2, x) over GF(5) is
            # Sage's TypeError, never GF(5) entries under QQ)
            ent, zero = _ring_scalar(ent, base)
            if ent != zero and r != c:
                raise TypeError("nonzero scalar matrix must be square")
            _shape(r, c)
            rows = [[ent if i == j else zero for j in range(c)] for i in range(r)]
        elif callable(ent) and not hasattr(ent, "__iter__") and not hasattr(ent, "__len__") and not hasattr(ent, "__getitem__"):
            # matrix(QQ, 2, 2, lambda i, j: i + j): the entries f(i, j), as
            # Sage (the shape is checked above, before any call).  Each value
            # is converted as soon as it is returned, so a callback that
            # returns one mutable object keeps each value, and the first
            # value the base refuses stops the calls (the correctness review's CORR-C12-1)
            # (over ZZ and QQ strictly: a value that does not convert raises
            # its own error then, rather than being kept for a later
            # conversion, the correctness review's CORR-798-1)
            _shape(r, c)
            rows = []
            for i in range(r):
                row = []
                for j in range(c):
                    v = ent(i, j)
                    if base is sa.ZZ or base is sa.QQ:
                        # (a Fraction by itself: _norm would keep one that doesn't convert)
                        x = _norm(_F(v) if isinstance(v, _F) else _exact_rows(base, ((_nf_rational(v),),))[0][0])
                        if base is sa.ZZ and not isinstance(x, int):
                            raise TypeError("no conversion of this rational to integer")
                    else:
                        x = _entry_value(v)
                    row.append(x)
                rows.append(row)
        else:
            rows = _matrix_data(ent, r, c, _shape)
    elif len(args) == 2 and isinstance(args[0], int) and getattr(args[1], "_sb_ring_element", False):
        # matrix(n, p) with a polynomial or series p: p times the n x n identity, as Sage
        r = _dim(args[0])
        _shape(r, r)
        e, zero = _ring_scalar(args[1], base)
        rows = [[e if i == j else zero for j in range(r)] for i in range(r)]
    elif len(args) == 2 and isinstance(args[0], int) and not isinstance(args[1], int):
        # matrix(QQ, nrows, entries): the number of columns from the entries
        ent = _bounded_list(args[1])
        r = _dim(args[0])
        if ent and isinstance(ent[0], (list, tuple)):
            if len(ent) != r:
                raise ValueError("inconsistent number of rows: should be %d but got %d" % (r, len(ent)))
            rows = _bounded_rows(ent)
        else:
            if r == 0 or len(ent) % r:
                raise ValueError("entries do not fill a matrix with %d rows" % r)
            c = len(ent) // r
            _shape(r, c)  # (matrix(QQ, 10^9, []): 10^9 empty rows)
            rows = [ent[i * c:(i + 1) * c] for i in range(r)]
    elif len(args) == 1 and isinstance(args[0], int):
        n, _ = _shape(args[0], args[0])
        rows = [[0] * n for _ in range(n)]
    else:
        rows = _bounded_list(args[0] if args else [], what="rows")
        if not rows and args and getattr(args[0], "_is_ffmatrix", False):
            return Matrix(base, [], args[0].ncols()) if base is not None else args[0]
        if not rows and isinstance(args[0] if args else None, Matrix):
            # (a matrix without rows keeps its columns, and its ring)
            return Matrix(base, [], args[0].ncols()) if base is not None else _as_held(args[0], Matrix(args[0]._base, [], args[0].ncols()))
        if rows and not any(_is_matrix_row(r) for r in rows):
            rows = [rows]  # matrix([1, 2, 3]): one row
        rows = _bounded_rows(rows)
    vkind = _vector_kind(args[-1]) if args else 0
    pb = _padic_base_of(rows)
    if pb is not None:
        # p-adic entries: a matrix over their ring (matrix(2, 2, [K(1), ...]));
        # over ZZ or QQ, or polynomials over them, the numbers that the digits give, as Sage reads them
        import _sage_padic
        if base is None:
            return _sage_padic.padic_matrix(pb, rows)
        N = _ffmat()._numerators(base)
        if base is sa.ZZ or base is sa.QQ:
            into = lambda x: _exact_in(base, x)
        elif type(N).__name__ in ("PolynomialRing_", "MPolynomialRing_", "SeriesRing_") and N.base_ring() in (sa.ZZ, sa.QQ):
            into = base
        else:
            raise NotImplementedError("matrices over %r with p-adic entries are not available in sagebrush yet" % (base,))
        rows = [[into(x) if isinstance(x, _sage_padic.pAdicCappedRelativeElement) else x for x in r] for r in rows]
    if base is None:
        if _kinds(rows) & 2:
            # (each entry in the ring where all of them meet)
            import _sage_entries
            P, rows = _sage_entries.one_ring(_in_one_series_ring(rows, *([sa.QQ] if vkind == 1 else ())))
            return _entries().over_held(P, rows, ncols) if _ffmat()._tower(P) else _loose_matrix(rows, ncols)
        base = _inferred_field(rows, _row_rings(args[-1]) if args else ())
        if base is None and _beside_polynomials(rows) or type(base).__name__ == "SeriesRing_":
            return _loose_matrix(rows, ncols)
        if _is_ff(base):
            return _ffmat().FFMatrix(base, _inferred_rows(base, rows), ncols)
        if _is_sr(base):
            return Matrix(base, _inferred_rows(base, rows), ncols)
        for r in rows:
            for x in r:
                if x is None:
                    # (Sage's error: None was kept as an entry, over SR)
                    raise TypeError("NoneType takes no arguments")
                if isinstance(x, str):
                    # (Sage finds no common parent; the string was kept, over SR)
                    others = [y for rr in rows for y in rr if not isinstance(y, str)]
                    raise TypeError("no common canonical parent for objects with parents: '%s' and '<class 'str'>'"
                                    % (_sa().parent(others[0]) if others else "<class 'str'>"))
        def kind(x):
            # (an element of QQ is over QQ though it be integral: QQ(1), 4/2)
            if _is_rational(x):
                return 1
            try:
                return 0 if _F(x).denominator == 1 else 1
            except (TypeError, ValueError):
                if _parents.in_no_ring(x):
                    raise TypeError("no common canonical parent for objects with parents: %s" % (_sa().parent(x),))
                return 2
        k = max([kind(x) for r in rows for x in r] + [vkind])
        base = sa.SR if k == 2 else sa.QQ if k else sa.ZZ
    elif _is_sr(base):
        rows = [[_sr_entry(_expression_of(x)) for x in r] for r in rows]
    elif (base is sa.ZZ or base is sa.QQ) and (_sys.modules.get("_sage_nf") is not None or _sys.modules.get("_sage_modsym") is not None):
        rows = [[_nf_rational(x) for x in r] for r in rows]
    if _takes_entries(base):
        return _entries().over_held(base, rows, ncols)
    return Matrix(base, _in_one_series_ring(rows, sa.QQ) if vkind == 1 and _is_sr(base) else rows, ncols)


Matrix_ = matrix


class _CallableVector(SymbolicFunction, Vector):
    """A vector of callable expressions with the same arguments, itself callable: r(x) = (x, a*x), vector([f, g]).

    EXAMPLES::

        sage: a = var('a'); f(x) = a*x; w = vector([f, 1]); w, w(3), w.list(), w[0](3)
        (x |--> (a*x, 1), (3*a, 1), [x |--> a*x, x |--> 1], 3*a)
        sage: w.dot_product(w), vector([1, 2]).dot_product(w)(3), w.parent().dimension(), w.base_ring() == f.parent()
        (x |--> a^2*x^2 + 1, 3*a + 2, 2, True)
        sage: w[1] = 2*f; r(x) = (x, x^2); w, w + r, abs(r)(2), r.diff(x)
        (x |--> (a*x, 2*a*x), x |--> (a*x + x, 2*a*x + x^2), 2*sqrt(5), x |--> (1, 2*x))
    """

    _vec = True

    def __init__(self, entries, args):
        self._args = tuple(args)
        list.__init__(self, self._converted(_bounded_list(entries)))

    def _converted(self, xs):
        return [SymbolicFunction(0 if x is None else x, self._args) for x in xs]

    # (the vector of the expressions, by which it computes)
    _expr = property(lambda self: Vector(e._expr for e in list.__iter__(self)))

    def __getitem__(self, i):
        x = list.__getitem__(self, i)
        return SymbolicFunction(x, self._args) if isinstance(i, slice) else x

    __hash__, __bool__ = Vector.__hash__, Vector.__bool__

    def _sage_rel_from_left_(self, other, op):
        return NotImplemented  # (no relation)

    def __call__(self, *vals, **kw):
        return Vector(e(*vals, **kw) for e in list.__iter__(self))

    def __abs__(self):
        return _sa().sqrt(self * self)

    def variables(self):
        return tuple(sorted({v for e in list.__iter__(self) for v in e.variables()}, key=str))

    def base_ring(self):
        return self._ring_of_calls()

    def parent(self):
        from _sage_free_module import _AmbientOther
        return _AmbientOther(self.base_ring(), len(self))

    def diff(self, *args):
        n = args[0] if len(args) == 1 and isinstance(args[0], int) else 0 if args else 1
        if n == 1 or n > 1 and len(self._args) == 1:
            _shape(len(self), len(self._args))  # (the Jacobian's shape before its cells)
            return Matrix(_sa().SR, [[e.diff(v, n) for v in self._args] for e in list.__iter__(self)])
        if n:
            raise TypeError("the derivatives of order %s of a vector of functions of %s variables are no matrix" % (n, len(self._args)))
        return self if args == (0,) else SymbolicFunction([e.diff(*args) for e in list.__iter__(self)], self._args)

    derivative = differentiate = diff

    def gradient(self, *args, **kw):
        # (a callable vector has no gradient in Sage)
        raise AttributeError("'FreeModule_ambient_field_with_category.element_class' object has no attribute 'gradient'")

    def _by_expressions(name):
        def method(self, *args, **kw):
            return self._wrap(getattr(self._expr, name)(*map(_plain, args), **{k: _plain(v) for k, v in kw.items()}),
                              _arguments((self, *args, *kw.values())))
        method.__name__ = name
        return method

    cross_product, dot_product, norm = map(_by_expressions, ("cross_product", "dot_product", "norm"))
    expand, simplify, simplify_full = map(_by_expressions, ("expand", "simplify", "simplify_full"))
    n = N = numerical_approx = _by_expressions("n")
    subs = substitute = _by_expressions("subs")
    del _by_expressions


def _block(b, nrows, ncols, base):
    """A block of block_matrix: a matrix, or a scalar times the identity."""
    if isinstance(b, Matrix) or type(b).__name__ == "FFMatrix":
        return b
    if _is_sr(base) and isinstance(b, (float, complex)):
        # (a float stays one, not the rational it equals)
        b = base(b.real) + base(b.imag) * _sa().I if isinstance(b, complex) and b.imag else base(b.real)
    if _takes_entries(base):
        # (converted as an entry is: 0.1 is 1/10 in QQ[x], and no element of GF(5)[x])
        import _sage_entries
        b = _sage_entries.assigned(base, b)
        return _entries().over_held(base, [[b if i == j else 0 for j in range(ncols)] for i in range(nrows)], ncols)
    return Matrix(base, [[b if i == j else 0 for j in range(ncols)] for i in range(nrows)])


def _field_base(R):
    """Whether R is a base of FFMatrix (a finite field, Z/nZ, a number field
    or another exact field of its own elements)."""
    f = _ffmat()
    return not isinstance(R, (list, tuple, int)) and (f._is_ff(R) or f._alg_base(R))


class _FloatParent:
    """The parent Sage gives a Python float or complex in a coercion (RDF or
    CDF), by name only: it joins no field here, so a float beside a finite
    field block is refused as Sage refuses it."""

    def __init__(self, name):
        self._name = name

    def __str__(self):
        return self._name

    def characteristic(self):
        return 0


_PY_FLOAT_PARENTS = {float: _FloatParent("Real Double Field"), complex: _FloatParent("Complex Double Field")}


def _float_field(P):
    """Whether P is a floating-point field a Python float joins as itself:
    RDF, CDF, or a real or complex field of at most 53 bits (Sage's common
    parent with a float is P there; above 53 bits it is RDF, and intervals,
    p-adics and polynomial rings are not fields of floats)."""
    name = str(P)
    if name in ("Real Double Field", "Complex Double Field"):
        return True
    if name.startswith(("Real Field with ", "Complex Field with ")):
        prec = getattr(P, "precision", None) or getattr(P, "prec", None)
        return callable(prec) and int(prec()) <= 53
    return False


def _entry_parent(b):
    """The parent of a block_matrix entry: a matrix's base ring, a scalar's
    parent (ZZ for a Python int, RDF or CDF by name for a Python float or
    complex), or None for an entry without one."""
    if type(b).__name__ == "FFMatrix" or isinstance(b, Matrix):
        return b.base_ring()
    if isinstance(b, int):
        return _sa().ZZ
    if type(b) in _PY_FLOAT_PARENTS:
        return _PY_FLOAT_PARENTS[type(b)]
    f = getattr(b, "parent", None)
    if not callable(f):
        return _PY_FLOAT_PARENTS.get(float if isinstance(b, float) else complex if isinstance(b, complex) else None)
    try:
        return f()
    except Exception:
        return None


def _poly_parent(P):
    """Whether P is a ring of polynomials or of their fractions."""
    return _ffmat()._poly_ring(P) or type(P).__name__ in ("MPolynomialRing_", "_FractionField", "PolynomialRingInexact", "_TowerRing")


def _blocks_meet(parents):
    """The ring where the parents of the blocks of block_matrix meet, from the
    left; TypeError when two have none.

    EXAMPLES::

        sage: t = QQ['t'].gen(); A = matrix([[t]]); block_matrix([[A, 1/2]]).base_ring()
        Univariate Polynomial Ring in t over Rational Field
        sage: block_matrix([[A, 0], [0, A]]).is_invertible()
        False
    """
    base = None
    for P in parents:
        if isinstance(P, _FloatParent):
            P = _sa().CDF if str(P).startswith("Complex") else _sa().RDF
        if base is None:
            j = P
        elif any(_takes_entries(R) and not _poly_parent(R) for R in (base, P)):
            import _sage_entries
            j = _sage_entries.common(base, P)
        else:
            j = _ffmat()._meet_ring(base, P)
        if j is None:
            raise _no_common_parent(base, P)
        base = j
    return base


def _block_entry(b, given):
    """A block of block_matrix as given by the user: a matrix, a vector as
    the column it stands for in Sage, or a ring element, a NumPy scalar of any
    width as the Python number it is (longdouble rounded to a double, as Sage).
    Anything else (a permutation, a list, None, a function) is refused; a
    string is a number only when the ring is given."""
    if isinstance(b, Matrix) or type(b).__name__ == "FFMatrix":
        return b
    if isinstance(b, Vector) or type(b).__name__ == "FFVector":
        rows = [[x] for x in b]
        if _field_base(b.base_ring()):
            return _ffmat().FFMatrix(b.base_ring(), rows, 1)
        return Matrix(b.base_ring(), rows, 1)
    if _is_padic(getattr(b, "_base", None)) or _is_padic(_entry_parent(b)):
        raise NotImplementedError("block_matrix with p-adic blocks is not available in sagebrush yet")
    if isinstance(b, (int, float, complex)) and type(b).__module__.partition(".")[0] != "numpy":
        return b
    kinds = {c.__name__ for c in type(b).__mro__ if c.__module__.partition(".")[0] == "numpy"}
    for name, py in (("integer", int), ("floating", float), ("complexfloating", complex)):
        if name in kinds:
            return py(b)
    if isinstance(b, str) and given:
        return b
    if not kinds and not isinstance(b, type):
        if isinstance(b, _F):
            return b
        P = _entry_parent(b)
        if P is not None and (_is_sr(P) or callable(getattr(P, "characteristic", None)) or callable(getattr(P, "is_field", None))):
            return b
    raise ValueError("a block must be a matrix or a ring element, not %s" % (_sa()._str_preview(b) if isinstance(b, str) else "a " + type(b).__name__,))


def _no_common_parent(P, Q):
    return TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (P, Q))


def _other_block_ring(parents, others):
    """The ring of blocks and scalars that are neither all over fields of
    numbers nor over ZZ and QQ: the symbolic ring if one is symbolic, else the
    one ring besides ZZ and QQ.  TypeError when they have no common parent;
    a ring sagebrush has no matrices over is refused, as matrix() refuses it."""
    sa = _sa()
    P0 = next((P for P in parents if P is not sa.ZZ), sa.ZZ)
    name = lambda P: str(P)
    if any(name(P) == "Symbolic Ring" for P in others):
        for P in others:
            if name(P) == "Symbolic Ring":
                continue
            if "Series Ring" in name(P):
                raise _no_common_parent("Symbolic Ring", P)
            if int(getattr(P, "characteristic", int)()):
                raise TypeError("positive characteristic not allowed in symbolic computations")
        return sa.SR
    rings = [P for P in others if "Polynomial Ring" in name(P) or "Series Ring" in name(P)]
    if rings:
        # (GF(p) and GF(p)['t'] take integers and ZZ['t'], and nothing else of characteristic 0)
        first = None
        for P in parents:
            c = int(getattr(P, "characteristic", int)())
            if not c and (P is sa.ZZ or P in rings and _innermost_base(P) is sa.ZZ):
                continue
            if first is None:
                first = P, c
            elif c != first[1]:
                raise _no_common_parent(first[0], P)
        raise NotImplementedError("matrices over %s are not available in sagebrush yet" % (rings[0],))
    if any(P != others[0] for P in others):
        raise _no_common_parent(others[0], next(P for P in others if P != others[0]))
    floats = [P for P in parents if isinstance(P, _FloatParent)]
    if floats:
        raise _no_common_parent(P0, others[0] if isinstance(P0, _FloatParent) else floats[0])
    if not name(others[0]).startswith(("Real Interval Field", "Complex Interval Field", "Real Ball Field", "Complex Ball Field")):
        raise NotImplementedError("matrices over %s are not available in sagebrush yet" % (others[0],))
    return others[0]


def _innermost_base(P):
    while "olynomial Ring" in str(P) or "Series Ring" in str(P):
        P = P.base_ring()
    return P


def _join_parent(P, Q):
    """The common parent of P and Q as Sage's coercion finds it among ZZ, QQ,
    finite fields, Z/nZ, number fields, AA and QQbar, or None when there is
    none: ZZ goes into every ring, QQ into a field of characteristic 0, AA
    into QQbar, GF(p) and Z/pZ into GF(p^k) (Z/pZ with GF(p) is GF(p)); two
    extension fields of one characteristic have none (GF(5^2) with GF(5^4)),
    nor have a number field and AA or QQbar, as in Sage."""
    sa = _sa()
    if P == Q:
        return P
    if P is sa.ZZ or Q is sa.ZZ:
        return Q if P is sa.ZZ else P
    if not all(R is sa.QQ or _field_base(R) for R in (P, Q)):
        return None
    alg = _ffmat()._alg_base
    if alg(P) and alg(Q):
        return P if str(P) == "Algebraic Field" else Q
    cp, cq = int(P.characteristic()), int(Q.characteristic())
    if P is sa.QQ or Q is sa.QQ:
        return (Q if P is sa.QQ else P) if cp == cq == 0 else None
    if cp != cq or cp == 0:
        return None
    op, oq = int(P.order()), int(Q.order())
    if op == cp and oq == cq:
        return P if str(P).startswith("Finite Field") else Q
    if op == cp or oq == cq:
        return Q if op == cp else P
    return None


# Sage converts a rational matrix into Z/nZ with its modn matrices up to this
# modulus, which refuse a denominator that is not a unit with one TypeError;
# above it, and into an extension field, the entry's conversion refuses it.
_MODN_DENSE_MODULUS = 94906265


def _check_denominators(b, base):
    """Refuse a rational block whose entry has a denominator that is not a
    unit in base (of positive characteristic), with Sage's error."""
    n = int(base.characteristic())
    if not n:
        return
    for row in b._rows:
        for x in row:
            d = int(_F(x).denominator)
            if _math.gcd(d, n) == 1:
                continue
            if int(base.order()) != n:
                raise ZeroDivisionError("division by zero in finite field")
            if n <= _MODN_DENSE_MODULUS:
                raise TypeError("matrix denominator not coprime to modulus")
            raise ZeroDivisionError("inverse of Mod(%d, %d) does not exist" % (d % n, n))


def _ff_block_matrix(grid, heights, row_widths, ncols, base):
    """block_matrix over a finite or number field: the blocks' rows, a scalar
    block as that multiple of the identity, as an FFMatrix.
    row_widths[i][j] is the width of block j in block row i."""
    from _sage_ffmat import FFMatrix
    rows = []
    for i, r in enumerate(grid):
        bs = []
        for j, b in enumerate(r):
            if type(b).__name__ == "FFMatrix":
                # (a block over another field is converted into this one, as Sage converts it)
                bs.append(b._rows if b._base == base else [[base(x) for x in row] for row in b._rows])
            elif isinstance(b, Matrix) and (b._base is _sa().ZZ or b._base is _sa().QQ):
                # (an integer or rational block is converted entry by entry, a denominator that is
                # not a unit refused as Sage refuses it; a block over another ring is not converted:
                # base(b) below refuses it)
                _check_denominators(b, base)
                bs.append([[base(x) for x in row] for row in b._rows])
            else:
                c = base(b)
                w = row_widths[i][j]
                if c != 0 and heights[i] != w:
                    # (a nonzero scalar is a multiple of the identity: a square block)
                    raise ValueError("incompatible submatrix widths")
                bs.append([[c if p == q else base(0) for q in range(w)] for p in range(heights[i])])
        for t in range(heights[i]):
            rows.append([x for b in bs for x in b[t]])
    return FFMatrix(base, rows, ncols)


def _block_lines(m, heights, widths):
    """m subdivided between blocks of these heights and widths."""
    from itertools import accumulate
    m._subdiv = list(accumulate(heights[:-1])), list(accumulate(widths[:-1]))
    return m


def block_matrix(*args, **kwds):
    """The matrix made of blocks: block_matrix(nrows, ncols, blocks),
    block_matrix([[A, B], [C, D]]); 0 and other scalars stand for multiples
    of the identity.  Subdivided between the blocks unless subdivide=False.

    EXAMPLES::

        sage: F1 = matrix(QQ, 2, 2, [0, 1, 1, 0]); F2 = matrix(QQ, 2, 2, [1, 2, 3, 4]); F3 = matrix(QQ, 1, 2, [3, 1])
        sage: block_matrix(2, 2, [F1, F2, 0, F3])
        [0 1|1 2]
        [1 0|3 4]
        [---+---]
        [0 0|3 1]
        sage: block_matrix([[F1, 1], [1, F1]])
        [0 1|1 0]
        [1 0|0 1]
        [---+---]
        [1 0|0 1]
        [0 1|1 0]

    Python floats and blocks over floating-point fields meet as in Sage, from
    the left: at the lowest precision (a float is of RDF, and of RDF and RR
    the first counts), complex when one of them is.  A float beside a symbolic
    entry or an interval is refused (Sage builds the first over SR)::

        sage: D, R = matrix(RDF, [[1]]), matrix(RR, [[1]])
        sage: xR, A = PolynomialRing(RR, 'x').gen(), identity_matrix(ZZ, 2)
        sage: for g in [[R, matrix(RealField(10), [[1]]), float(1.0001)], [float(2), R], [matrix(RealField(100), [[1]]), float(2)]]:
        ....:     print(block_matrix([g], subdivide=False).base_ring())
        Real Field with 10 bits of precision
        Real Double Field
        Real Double Field
        sage: for g in [[D, float(2), SR(9007199254740993)], [matrix(ZZ, [[1]]), RIF(2), float(2.5)]]:  # sagebrush only
        ....:     try:
        ....:         m = block_matrix([g], subdivide=False); print(m.base_ring())
        ....:     except TypeError:
        ....:         print("refused")
        refused
        refused
        sage: block_matrix([[A, xR], [float(0.1), A]]).base_ring()
        Univariate Polynomial Ring in x over Real Field with 53 bits of precision

    A vector is the column it stands for; anything else that is no matrix and
    no ring element is refused, as are entries without a common parent and
    (here) entries of a polynomial ring::

        sage: block_matrix([[F1, vector([5, 6])]])
        [0 1|5]
        [1 0|6]
        sage: block_matrix([[F1, None]])
        Traceback (most recent call last):
        ...
        ValueError: a block must be a matrix or a ring element, not a NoneType
        sage: block_matrix([[F1, GF(3)['t'].gen()]])
        Traceback (most recent call last):
        ...
        TypeError: no common canonical parent for objects with parents: 'Rational Field' and 'Univariate Polynomial Ring in t over Finite Field of size 3'
        sage: block_matrix([[F1, QQ['t'].gen()]])
        [0 1|t 0]
        [1 0|0 t]
    """
    sa = _sa()
    args = list(args)
    base = None
    if args and (args[0] in (sa.ZZ, sa.QQ) or _field_base(args[0]) or _takes_entries(args[0])):
        base = args.pop(0)
    subdivide = kwds.get("subdivide", True)
    # (every input read boundedly; the grid and then the output's size are
    # checked before anything is built)
    if len(args) == 3:
        nr, nc = _shape(args[0], args[1])
        flat = _bounded_list(args[2], nr * nc)
        if len(flat) != nr * nc:
            raise ValueError("expected %d blocks, got %d" % (nr * nc, len(flat)))
        grid = [flat[i * nc:(i + 1) * nc] for i in range(nr)]
    elif len(args) == 2:
        nr, flat = _dim(args[0]), _bounded_list(args[1])
        if nr == 0 or len(flat) % nr:
            raise ValueError("the blocks do not fill %d rows" % nr)
        nc = len(flat) // nr
        _shape(nr, nc)  # (block_matrix(10^9, []): 10^9 empty grid rows)
        grid = [flat[i * nc:(i + 1) * nc] for i in range(nr)]
    else:
        L = _bounded_list(args[0], what="blocks")
        if L and isinstance(L[0], (list, tuple)):
            grid = _bounded_rows(L)
        elif "ncols" in kwds or "nrows" in kwds:
            nc = _dim(kwds["ncols"], "columns") if "ncols" in kwds else None
            nr = _dim(kwds["nrows"]) if "nrows" in kwds else None
            if nc == 0 or nr == 0:
                raise ValueError("block dimensions must be positive")
            if nc is None:
                nc = len(L) // nr
            if nr is None:
                nr = len(L) // nc
            if nr * nc != len(L):
                raise ValueError("invalid number of blocks")
            _shape(nr, nc)
            grid = [L[i * nc:(i + 1) * nc] for i in range(nr)]
        else:
            k = int(round(len(L) ** 0.5))
            if k * k != len(L):
                raise ValueError("must specify the number of rows or columns")
            grid = [L[i * k:(i + 1) * k] for i in range(k)]
    is_m = lambda b: isinstance(b, Matrix) or type(b).__name__ == "FFMatrix"
    if base is None and any(_has_calls(b) for r in grid for b in r):
        return SymbolicFunction(0, _common_arguments(b for r in grid for b in r))._wrap(block_matrix([list(map(_plain, r)) for r in grid], subdivide=subdivide))
    grid = [[_block_entry(b, base is not None) for b in r] for r in grid]
    heights = [next((b.nrows() for b in r if is_m(b)), None) for r in grid]
    ragged = any(len(r) != len(grid[0]) for r in grid)
    if ragged and subdivide:
        # (rows of different numbers of blocks have no common columns to subdivide)
        raise ValueError("list of rows is not valid (rows are wrong types or lengths)")
    # (Sage sizes the blocks by their block rows and columns: a row or column
    # with no matrix takes its size from a nonzero scalar in it, a square
    # block, across from a known size.  With subdivisions a failure there is
    # final; without them, Sage then builds each block row by itself, as for
    # rows of different lengths: [[A, 1], [1, 1]] with A 1 x 3 is 3 x 4)
    heights0, by_rows, row_widths = list(heights), ragged, None
    if not ragged:
        try:
            widths = [next((r[j].ncols() for r in grid if is_m(r[j])), None) for j in range(len(grid[0]) if grid else 0)]
            # (every matrix block must agree with its block column and row, checked before any size is inferred:
            # with subdivisions Sage refuses here, one wrong both ways reported as a width; without them the grid
            # is then built block row by block row, below)
            for i, r in enumerate(grid):
                for j, b in enumerate(r):
                    if is_m(b) and b.ncols() != widths[j]:
                        raise ValueError("incompatible submatrix widths")
                    if is_m(b) and heights[i] is not None and b.nrows() != heights[i]:
                        raise ValueError("incompatible submatrix heights")
            # (a nonzero scalar is a multiple of the identity, a square block: a
            # block row or column with no matrix takes its size from one, across
            # from a known size, as Sage sizes it; with none, Sage refuses)
            grown = True
            while grown:
                grown = False
                for i, r in enumerate(grid):
                    for j, b in enumerate(r):
                        if is_m(b) or b == 0 or (heights[i] is None) == (widths[j] is None):
                            continue
                        if heights[i] is None:
                            heights[i] = widths[j]
                        else:
                            widths[j] = heights[i]
                        grown = True
            if None in heights or None in widths:
                raise ValueError("insufficient information to determine dimensions.")
            bad = next(((i, j) for i, r in enumerate(grid) for j, b in enumerate(r)
                        if not is_m(b) and b != 0 and heights[i] != widths[j]), None)
            if bad is not None:
                # (a nonzero scalar so placed would not be square: Sage reports a height when the scalar's block
                # row has a matrix and a matrix sits above it in its block column, else a width)
                i, j = bad
                above = heights0[i] is not None and any(is_m(grid[k][j]) for k in range(i))
                raise ValueError("incompatible submatrix %s" % ("heights" if above else "widths"))
        except ValueError:
            if subdivide:
                raise
            # (without subdivisions: each block row by itself, from the matrices' sizes alone)
            by_rows, heights = True, heights0
    if by_rows:
        if any(is_m(b) and b.nrows() != heights[i] for i, r in enumerate(grid) for b in r):
            raise ValueError("incompatible submatrix heights")
        # Without subdivisions (as Sage) each block row is built by itself.
        # In a row of known height a nonzero scalar is c times the square
        # identity and the zeros fill the rest of its row's width, which the
        # rows made only of known widths decide (else, with every block column
        # sized, those columns' widths together).  The scalars of a
        # row of scalars alone are square blocks of one size, together as wide
        # as the other rows, and a zero among them leaves the size unknown (as
        # Sage, refused); an empty row is 0 high.
        row_widths = [[b.ncols() if is_m(b) else heights[i] if heights[i] is not None and b != 0 else None
                       for b in r] for i, r in enumerate(grid)]
        known = {sum(w) for w in row_widths if None not in w}
        if len(known) != 1:
            raise ValueError("incompatible submatrix widths" if known else "insufficient information to determine submatrix widths")
        total = known.pop()
        for i, w in enumerate(row_widths):
            if not w:
                heights[i] = 0
            elif heights[i] is None:
                if any(b == 0 for b in grid[i]):
                    # (a zero says nothing of its row's height: [[A, A], [0]] is refused, as Sage refuses it)
                    raise ValueError("insufficient information to determine submatrix heights")
                if total % len(w):
                    raise ValueError("incompatible submatrix widths")
                heights[i] = total // len(w)
                row_widths[i] = [heights[i] for _ in w]
            elif None in w:
                # (the zero blocks fill the rest of the row. Several are allowed only side by side, where the
                # split leaves the same entries; zeros apart are refused, as in Sage)
                unknown = [k for k, x in enumerate(w) if x is None]
                if len(unknown) > 1 and unknown[-1] - unknown[0] != len(unknown) - 1:
                    raise ValueError("insufficient information to determine submatrix widths")
                rest = total - sum(x for x in w if x is not None)
                if rest < 0:
                    raise ValueError("incompatible submatrix widths")
                for k, x in enumerate(w):
                    if x is None:
                        w[k], rest = rest, 0
        widths = [total]
    else:
        # (the sizes above come from the first matrix in each block row and
        # column.  As in Sage, even when the shared dimension is 0: every matrix
        # block has its row's height; with subdivide, every matrix block also
        # has its column's width (a block wrong both ways is reported as a
        # width), and without it the columns need not line up, only the block
        # rows' total widths must agree (checked after that row's heights).)
        # A scalar in a block row of height 0 adds no entries, so without
        # subdivide it takes whatever width fills the row, as in Sage: such a
        # row only needs its matrices to fit in the others' total.
        row_w = [sum(b.ncols() if is_m(b) else widths[j] for j, b in enumerate(r)) for r in grid]
        flex = [heights[i] == 0 and not all(is_m(b) for b in r) for i, r in enumerate(grid)]
        total = next((w for w, f in zip(row_w, flex) if not f), row_w[0] if grid else 0)
        for i, r in enumerate(grid):
            for j, b in enumerate(r):
                if is_m(b):
                    if subdivide and b.ncols() != widths[j]:
                        raise ValueError("incompatible submatrix widths")
                    if b.nrows() != heights[i]:
                        raise ValueError("incompatible submatrix heights")
            if not subdivide:
                if (sum(b.ncols() for b in r if is_m(b)) > total) if flex[i] else row_w[i] != total:
                    raise ValueError("incompatible submatrix widths")
        if subdivide:
            total = sum(widths)
    _shape(sum(heights), total)
    parents = [P for P in (_entry_parent(b) for r in grid for b in r) if P is not None]
    fields = [P for P in parents if _field_base(P)]
    # (a Python float or complex beside blocks or scalars over one floating-point field P (RR, RDF,
    # CC, CDF, RealField(10), ...), with only integers and rationals besides, P's entry first: Sage's
    # common parent is P, as before #19187.  Anything else, other fields, a symbolic entry, the
    # float first, a complex beside a real P, takes the search below, which refuses it)
    floats = [P for P in parents if isinstance(P, _FloatParent)]
    others = [P for P in parents if not isinstance(P, _FloatParent) and P is not _sa().ZZ and P is not _sa().QQ]
    one_float_field = bool(floats) and bool(others) and all(P == others[0] for P in others) and (
        _float_field(others[0])
        and next(P for P in parents if P is not _sa().ZZ and P is not _sa().QQ) == others[0]
        and (str(others[0]).startswith("Complex") or all(str(P) == "Real Double Field" for P in floats)))
    numeric = [(sa.CDF if str(P).startswith("Complex") else sa.RDF) if isinstance(P, _FloatParent) else P
               for P in parents if P is not sa.ZZ and P is not sa.QQ] if base is None and others and not one_float_field else []
    if numeric and all(_ffmat()._num_kind(P) is not None for P in numeric):
        # (floating-point fields and Python numbers, folded from the left as Sage's coercion does)
        base = numeric[0]
        for P in numeric[1:]:
            base = _ffmat()._num_pushout(base, P)
    if base is None and one_float_field:
        base = others[0]
    elif base is None and floats and not others:
        # (a Python float or complex with integers and rationals only: over RDF or CDF, as Sage; it was read as
        # an exact rational, #19635)
        base = sa.CDF if any(str(P).startswith("Complex") for P in floats) else sa.RDF
    elif base is None and any(_poly_parent(P) or _takes_entries(P) for P in others):
        # (the ring where all of them meet, the entries in it)
        base = _blocks_meet(parents)
        if not _is_sr(base):
            rows = []
            for i, r in enumerate(grid):
                bs = [_block(b, heights[i], (row_widths[i] if row_widths else widths)[j], base) for j, b in enumerate(r)]
                rows += [[x for b in bs for x in b._rows[t]] for t in range(heights[i])]
            m = _in_ring(base, _loose_matrix(rows, total)) if _poly_parent(base) else _entries().over_held(base, rows, total)
            return _block_lines(m, heights, widths) if subdivide else m
    elif base is None and any("Polynomial Ring" in str(P) or "Series Ring" in str(P) for P in others):
        base = _other_block_ring(parents, others)
    elif base is None and fields:
        # (blocks or scalars over a finite or number field: the entries' common parent, found
        # left to right as Sage's coercion finds it; none: TypeError naming the parent found
        # so far and the one that does not fit)
        positive = any(int(P.characteristic()) for P in fields)
        for P in parents:
            j = P if base is None else _join_parent(base, P)
            if j is None:
                if "Symbolic Ring" in (str(P), str(base)) and positive:
                    raise TypeError("positive characteristic not allowed in symbolic computations")
                raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (base, P))
            base = j
    elif base is None and others:
        base = _other_block_ring(parents, others)
    if base is None:
        # (an element of QQ is over QQ though it be integral, QQ(0))
        base = sa.QQ if any(P is sa.QQ for P in parents) or any(
            not is_m(b) and _F(b).denominator != 1 for r in grid for b in r) else sa.ZZ
    if _field_base(base):
        m = _ff_block_matrix(grid, heights, row_widths or [widths] * len(grid), total, base)
    else:
        rows = []
        for i, r in enumerate(grid):
            bs = [_block(b, heights[i], (row_widths[i] if row_widths else widths)[j], base) for j, b in enumerate(r)]
            for t in range(heights[i]):
                rows.append([x for b in bs for x in b._rows[t]])
        if _takes_entries(base):
            m = _entries().over_held(base, rows, total)
            return _block_lines(m, heights, widths) if subdivide else m
        if base is not sa.ZZ and base is not sa.QQ:
            # (every entry in the ring, not only the block that decided it)
            rows = [[base(x) for x in row] for row in rows]
        else:
            import _sage_ff
            rows = [[x if isinstance(x, int) or base is sa.QQ and isinstance(x, _F) else
                     x._v if isinstance(x, _sage_ff.IntegerMod) else base(x) for x in row] for row in rows]
        m = Matrix(base, rows, total)
    return _block_lines(m, heights, widths) if subdivide else m


def block_diagonal_matrix(*blocks, **kwds):
    """The block diagonal matrix with the given blocks.

    EXAMPLES::

        sage: block_diagonal_matrix([matrix(QQ, 2, 2, [0, 1, 1, 0]), matrix(QQ, 2, 2, [1, 2, 3, 4])])
        [0 1|0 0]
        [1 0|0 0]
        [---+---]
        [0 0|1 2]
        [0 0|3 4]
    """
    F = _ffmat().FFMatrix
    if len(blocks) == 1 and not isinstance(blocks[0], (Matrix, F)):
        blocks = blocks[0]
    blocks = _bounded_list(blocks, what="blocks")
    if not all(isinstance(b, (Matrix, F)) for b in blocks):
        raise NotImplementedError("block_diagonal_matrix of other than matrices over ZZ or QQ is not available in sagebrush yet")
    k = len(blocks)
    # the k^2 blocks and the output, before building them
    _shape(k, k)
    _shape(sum(b.nrows() for b in blocks), sum(b.ncols() for b in blocks))
    grid = [[blocks[i] if i == j else Matrix(_sa().ZZ, [[0] * blocks[j].ncols() for _ in range(blocks[i].nrows())], blocks[j].ncols()) for j in range(k)] for i in range(k)]
    return block_matrix(grid, subdivide=kwds.get("subdivide", True))


def column_matrix(*args):
    """The matrix with the given columns.

    EXAMPLES::

        sage: column_matrix(QQ, [[1, 2, 3], [4, 5, 6], [7, 8, 9]])
        [1 4 7]
        [2 5 8]
        [3 6 9]
    """
    return matrix(*args).transpose()


def transpose(x):
    """Return the transpose of x."""
    return x.transpose()


def kernel(A):
    """The (left) kernel of a matrix, A.kernel().

    EXAMPLES::

        sage: kernel(matrix([[1, 2, 3], [3, 2, 1], [1, 1, 1]]))
        Free module of degree 3 and rank 1 over Integer Ring
        Echelon basis matrix:
        [ 1  1 -4]
    """
    return A.kernel()


_RANDOM_ALGORITHMS = ("randomize", "echelon_form", "echelonizable", "subspaces", "unimodular", "diagonalizable", "unitary", "bistochastic")
_RANDOM_OPTIONS = ("density", "x", "y", "num_bound", "den_bound", "distribution", "min", "max", "rank", "num_pivots", "upper_bound", "max_tries",
                   "eigenvalues", "dimensions", "implementation")


def _refuse_random_options(base, algorithm, given, done=("randomize",)):
    """Refuse an algorithm that random_matrix() doesn't have over base, and
    every option in the dict given that nothing has read (each was ignored,
    and the matrix looked like the one asked for)."""
    if algorithm not in _RANDOM_ALGORITHMS:
        raise ValueError("random_matrix() has no algorithm %r; its names are %s" % (algorithm, ", ".join(_RANDOM_ALGORITHMS)))
    if algorithm not in done:
        raise NotImplementedError("random_matrix(..., algorithm=%r) over %r is not available in sagebrush yet" % (algorithm, base))
    for k in given:
        if k not in _RANDOM_OPTIONS:
            raise TypeError("random_matrix() got an unexpected keyword argument %r" % k)
    for k, v in given.items():
        if v is not None:
            raise NotImplementedError("random_matrix(..., %s=...) over %r%s is not available in sagebrush yet" % (
                k, base, "" if algorithm == "randomize" else " with algorithm=%r" % algorithm))


def random_matrix(base, nrows, ncols=None, algorithm="randomize", density=None, num_bound=None, den_bound=None, x=None, y=None, sparse=False, **kwds):
    """A random matrix, square if ncols is not given.

    Over ZZ the entries are from 0 to x - 1, or from x to y - 1; over QQ
    num_bound and den_bound bound the numerators and denominators.  With
    density=d each entry is drawn with probability d and is 0 otherwise.
    algorithm='unimodular' gives a square matrix over ZZ or QQ with
    determinant 1.  An option or algorithm that is not available is refused.
    sparse=True gives a dense matrix with the same entries: sagebrush's
    matrices are all dense.

    EXAMPLES::

        sage: random_matrix(QQ, 3, 3, num_bound=10, den_bound=4).parent()
        Full MatrixSpace of 3 by 3 dense matrices over Rational Field
        sage: random_matrix(QQ, 3, algorithm='unimodular').det()
        1
        sage: set(random_matrix(ZZ, 20, x=0, y=2).list()) == {0, 1}
        True
        sage: random_matrix(QQ, 3, 4, algorithm='echelonizable', rank=2)
        Traceback (most recent call last):
        ...
        NotImplementedError: random_matrix(..., algorithm='echelonizable') over Rational Field is not available in sagebrush yet
    """
    if _is_ff(base):
        given = {k: v for k, v in (("num_bound", num_bound), ("den_bound", den_bound), ("x", x), ("y", y)) if v is not None}
        return _ffmat().random_matrix(base, nrows, ncols, algorithm=algorithm, density=density, sparse=sparse, **given, **kwds)
    if _is_padic(base) or not _plain_base(base):
        # (other rings got integer entries labelled with the ring: a
        # "random matrix over GF(5)[x]" of small integers)
        raise NotImplementedError("random matrices over %r are not available in sagebrush yet" % (base,))
    import random as _r
    sa = _sa()
    nrows, n = _shape(nrows, nrows if ncols is None else ncols)
    given = dict(kwds)
    if algorithm == "unimodular":
        given.update(density=density, num_bound=num_bound, den_bound=den_bound, x=x, y=y)
    elif base is not sa.QQ or x is not None or y is not None:
        # (the bounds of a fraction, where the entries are integers)
        given.update(num_bound=num_bound, den_bound=den_bound)
    _refuse_random_options(base, algorithm, given, ("randomize", "unimodular"))
    if algorithm == "unimodular":
        if nrows != n:
            raise ValueError("a unimodular matrix is square, not %d x %d" % (nrows, n))
        # a product of random elementary matrices
        m = [[int(i == j) for j in range(n)] for i in range(nrows)]
        for _ in range(3 * n):
            i, j = _r.randrange(n), _r.randrange(n)
            if i != j:
                c = _r.choice([-2, -1, 1, 2])
                m[i] = [a + c * b for a, b in zip(m[i], m[j])]
        return Matrix(base, m, n)
    lo, hi = -2, 2
    if x is not None:
        lo, hi = (0, int(x) - 1) if y is None else (int(x), int(y) - 1)
        if lo > hi:
            raise TypeError("x must be < y" if y is not None else "x must be > 0")
    elif y is not None:
        raise TypeError("random_matrix(..., y=...) needs x too: the entries are from x to y - 1")

    def entry():
        if density is not None and _r.random() >= density:
            return 0
        if base is sa.QQ and x is None:
            nb = 2 if num_bound is None else int(num_bound)
            db = 2 if den_bound is None else int(den_bound)
            return _F(_r.randint(-nb, nb), _r.randint(1, max(db, 1)))
        return _r.randint(lo, hi)
    return Matrix(base, [[entry() for _ in range(n)] for _ in range(nrows)], n)


def _matrix_constructors():
    # matrix.zero(3), matrix.identity(2), ... as in Sage
    matrix.zero = zero_matrix
    matrix.identity = identity_matrix
    matrix.diagonal = diagonal_matrix
    matrix.block = block_matrix
    matrix.block_diagonal = block_diagonal_matrix
    matrix.column = column_matrix
    matrix.random = random_matrix


def identity_matrix(base, n=None):
    """The n x n identity matrix.

    EXAMPLES::

        sage: identity_matrix(3), identity_matrix(QQ, 2)
        (
        [1 0 0]
        [0 1 0]  [1 0]
        [0 0 1], [0 1]
        )
    """
    if n is None:
        base, n = _sa().ZZ, base
    if _is_ff(base):
        return _ffmat().identity_matrix(base, n)
    if _is_padic(base):
        import _sage_padic
        return _sage_padic.padic_matrix(base, n, n, 1)
    if _takes_entries(base):
        n, _ = _shape(n, n)
        return _entries().over_held(base, [[int(i == j) for j in range(n)] for i in range(n)], n)
    if not _plain_base(base):
        raise NotImplementedError("matrices over %r are not available in sagebrush yet" % (base,))
    n, _ = _shape(n, n)
    return Matrix(base, [[int(i == j) for j in range(n)] for i in range(n)])


def zero_matrix(base, nrows=None, ncols=None):
    """The zero matrix.

    EXAMPLES::

        sage: zero_matrix(2, 3), zero_matrix(QQ, 2)
        (
        [0 0 0]  [0 0]
        [0 0 0], [0 0]
        )
    """
    sa = _sa()
    if _is_ff(base):
        return _ffmat().matrix(base, nrows, nrows if ncols is None else ncols, 0)
    if _is_padic(base):
        import _sage_padic
        return _sage_padic.padic_matrix(base, nrows, nrows if ncols is None else ncols, 0)
    if _takes_entries(base):
        nrows, ncols = _shape(nrows, nrows if ncols is None else ncols)
        return _entries().over_held(base, [[0] * ncols for _ in range(nrows)], ncols)
    if base not in (sa.ZZ, sa.QQ) and not _is_sr(base):
        # zero_matrix(n) or zero_matrix(m, n)
        base, nrows, ncols = sa.ZZ, base, nrows
    nrows, ncols = _shape(nrows, nrows if ncols is None else ncols)
    return Matrix(base, [[0] * ncols for _ in range(nrows)], ncols)


def diagonal_matrix(*args):
    """The diagonal matrix with the given entries.

    EXAMPLES::

        sage: diagonal_matrix([1, 2, 3])
        [1 0 0]
        [0 2 0]
        [0 0 3]
    """
    sa = _sa()
    base = None
    # any ring first, not only ZZ and QQ: diagonal_matrix(K, [a, a]) read
    # K itself as the entries (K[0], K[1], ... until the heap ran out),
    # and diagonal_matrix(GF(7), [1, 2]) had the field's elements on the
    # diagonal
    if args and _is_parent(args[0]):
        base, args = args[0], args[1:]
    if len(args) != 1:
        raise NotImplementedError("diagonal_matrix with these arguments is not available in sagebrush yet")
    d = _bounded_list(args[0])
    if base is not None:
        d = [base(a) if _parents.in_no_ring(a) else a for a in d]  # (a cusp converts where that is asked for)
    _shape(len(d), len(d))
    rows = [[d[i] if i == j else 0 for j in range(len(d))] for i in range(len(d))]
    if base is None:
        return matrix(rows)
    if base is sa.ZZ or base is sa.QQ:
        return matrix(rows).change_ring(base)
    return matrix(base, len(d), len(d), rows)


def _sa_ff_base(R):
    return _is_ff(R)


def _CallableReal(x):
    from _sage_lang import RealNumber

    class _R(RealNumber):
        def __call__(self):
            return RealNumber(float(self))
    return _R(x)


def _cc_of_nonreal_number(o):
    """complex(o) for a symbolic number that Sage holds outside SR, else None.

    In Sage I is an element of QQ[I], not of SR, and the numbers made from it
    stay there (2*I, 1 + I), as 1.0*I is an element of CC: compared with an
    element of CC, they give True or False.  A symbolic number, pi, SR(1) or
    sqrt(-1), gives a relation instead.  Here I is symbolic, so a non-real
    Gaussian rational or complex float stands for those; a real one stays a
    relation (CC(1) == I^4 is True in Sage, a relation here, which bool()
    decides the same way)."""
    if o._s[:1] not in "zgh" or o.variables():
        return None
    # (its value directly: _cc_or_none refuses every symbolic expression, which arithmetic takes into SR; a part
    # past the doubles has no double to compare, 10^400*I is infinite as one, so that stays a relation, which bool()
    # decides; one that is 0 as a double is real here, and so a relation too)
    try:
        c = complex(o)
    except (TypeError, ValueError, OverflowError):
        return None
    if not _cmath.isfinite(c):
        return None
    return c if c.imag != 0 else None


def _cc_or_none(o):
    """complex(o), or None when o is no number (a series, a polynomial, a
    matrix: the operation is the other operand's, NotImplemented; an element of Zmod(n),
    a finite field or a number field, which refuses CC as Sage does)."""
    m = _sys.modules.get("_sage_ff")
    if m is not None and m.is_exact_algebraic(o):
        return None
    if type(o).__name__ == "Expression":
        # (a symbolic expression takes the number into SR, as Sage: CC(1, 2)*SR(0)
        # is the symbolic 0, not CC's; complex() of it gave CC)
        return None
    if type(o).__name__ in ("ComplexNumberMP", "RealNumberMP") and o.prec() < 53:
        # (a coarser field's number: the operation is in that field, its own
        # reflected one, as Sage's coercion: CC(1) + ComplexField(20)(1))
        return None
    if type(o).__name__ == "RealIntervalElement":
        # (no coercion between CC and an interval field, as Sage: complex() of an
        # interval is its midpoint, which loses the enclosure)
        return None
    try:
        return complex(o)
    except (TypeError, ValueError):
        return None


_NORMAL_MIN, _INF = 2.2250738585072014e-308, float("inf")
_isfinite = _cmath.isfinite
import _parents


from _sage_cc import Element as _Element


class ComplexNumber(_Element, complex):
    """A 53-bit complex number, printed as Sage prints elements of CC.

    EXAMPLES::

        sage: z = CC(1, 2); z
        1.00000000000000 + 2.00000000000000*I
        sage: z * z, z.abs(), z.real(), z.imag()
        (-3.00000000000000 + 4.00000000000000*I, 2.23606797749979, 1.00000000000000, 2.00000000000000)

    Each part of a result is the exact value rounded once. The exponents go
    far beyond a double's, as in Sage::

        sage: CC(2, 0)^-1075, CC(2^1023, 1) * 4
        (2.47032822920623e-324, 3.59538626972463e308 + 4.00000000000000*I)
        sage: exp(CC(1000, 1)), CC(2^400, 1)^3
        (1.06443396562763e434 + 1.65775768045351e434*I, 1.72184794563858e361 + 2.00040432986396e241*I)
        sage: CC(1/4, 2^-1074)^2
        0.0625000000000000 + 2.47032822920623e-324*I

    An element of CC keeps its field, however real its value::

        sage: exp(CC(1, 0)), parent(exp(CC(1, 0)))
        (2.71828182845905, Complex Field with 53 bits of precision)
    """
    _decline_fraction_comparison = True

    def __format__(self, spec):
        # (an empty format spec is str(self), as Python's rule and Sage's: f'{1j}' printed complex's 1j)
        if not spec:
            return str(self)
        from _sage_real import _complex_format
        return _complex_format(self, spec)

    def _parts(self):
        z = complex(self)
        return z.real, z.imag

    def prec(self):
        """The precision, in bits: 53, as for every element of CC.

        EXAMPLES::

            sage: CC(1, 2).prec(), ComplexNumber(0, '2').prec()
            (53, 53)
        """
        return 53

    def n(self, prec=None, digits=None):
        """Return this CC number at the requested precision.

        EXAMPLES::

            sage: CC(2, 3).n(10)
            2.0 + 3.0*I
        """
        from _sage_real import ComplexField, _approx_prec, digits_to_prec
        if prec is None and digits is not None:
            prec = digits_to_prec(digits)
        if prec is None:
            return self
        return ComplexField(_approx_prec(prec, 53))(self)

    numerical_approx = n

    def multiplicative_order(self):
        """The multiplicative order if known."""
        from _sage_real import _complex_order
        return _complex_order(self)

    def factor(self):
        """The factorization: a nonzero element of a field is a unit, so it has
        no prime factors and is its own unit, however integral its value.

        EXAMPLES::

            sage: CC(1, 2).factor(), list(CC(12).factor())
            (1.00000000000000 + 2.00000000000000*I, [])
        """
        return _sa()._unit_factorization(self)

    def _latex_(self):
        """As Sage's latex() of an element of CC: i for I, an exponent as a power of ten, an infinity \\infty.

        EXAMPLES::

            sage: latex(CC(1e20, 2e-7)), latex(CC(2, 0)), latex(CC(oo, 1))
            (1.00000000000000 \\times 10^{20} + 2.00000000000000 \\times 10^{-7}i, 2.00000000000000, +\\infty + 1.00000000000000i)
        """
        import _sage_real
        return _sage_real._sci_latex(repr(self).replace("*I", "i")).replace("infinity", "\\infty")

    @property
    def real(self):
        """The real part (callable, as in Sage: z.real()).

        EXAMPLES::

            sage: z = CC(1, 2)
            sage: z.real()
            1.00000000000000
            sage: z.real + 1  # sagebrush only
            2.00000000000000
        """
        return _CallableReal(complex(self).real)

    @property
    def imag(self):
        """The imaginary part (callable, as in Sage: z.imag()).

        EXAMPLES::

            sage: z = CC(1, 2)
            sage: z.imag()
            2.00000000000000
            sage: z.imag * 2  # sagebrush only
            4.00000000000000
        """
        return _CallableReal(complex(self).imag)

    def __repr__(self):
        RN = _sa().RealNumber
        re, im = self.real, self.imag
        if im == 0:
            return repr(RN(re))
        if re == 0:
            # (the imaginary part as it prints, its sign with it: -infinity*I, as Sage)
            return repr(RN(im)) + "*I"
        si = repr(RN(abs(im))) + "*I"
        return "%s %s %s" % (repr(RN(re)), "-" if im < 0 else "+", si)

    __str__ = __repr__

    def parent(self):
        """CC, the complex field with 53 bits of precision.

        EXAMPLES::

            sage: CC(1, 2).parent()
            Complex Field with 53 bits of precision
        """
        return CC

    def real_part(self):
        """The real part.

        EXAMPLES::

            sage: CC(1, 2).real_part()
            1.00000000000000
        """
        return _sa().RealNumber(self.real)

    real_ = real_part

    def imag_part(self):
        """The imaginary part.

        EXAMPLES::

            sage: CC(1, 2).imag_part()
            2.00000000000000
        """
        return _sa().RealNumber(self.imag)

    def __float__(self):
        # (as Sage: NaN for a NaN real part, the real part for a zero
        # imaginary part, else refused)
        z = complex(self)
        if z.real != z.real or z.imag == 0:
            return z.real
        raise TypeError("unable to convert %r to float; use abs() or real_part() as desired" % (self,))

    def __int__(self):
        raise TypeError("can't convert complex to int; use int(abs(z))")

    def _order(self, o, op):
        return _parents.complex_order(self, o, op)

    __lt__, __le__, __gt__, __ge__ = _parents.order_methods()

    def __eq__(self, o):
        # (doubles and the integers a double holds exactly: loops and matrices compare these all the time)
        # (an element of RR past the doubles is 0.0, a subnormal or an infinity as a float: the long way)
        if (type(o).__name__ in ("ComplexNumber", "complex", "_RealLiteral", "float") or isinstance(o, int) and -2**53 <= int(o) <= 2**53
                or isinstance(o, float) and 1e-300 < abs(float(o)) < 1e300):
            return complex.__eq__(self, o)
        if isinstance(o, _F) and complex.imag.__get__(self):
            return False
        if (_parents.is_exact_number(o) or isinstance(o, (complex, float))
                or type(o).__name__ in ("ComplexDoubleElement", "ComplexNumberMP", "RealNumberMP", "_WideComplex")):
            return _parents.complex_order(self, o, _parents._op.eq)
        # (an element of RR past the doubles compares by its value: its
        # own __eq__)
        from _sage_lang import _RealBig
        if isinstance(o, _RealBig):
            return NotImplemented
        if type(o).__name__ == "Expression":
            if o._s.startswith(("z", "g", "h", "w")) or getattr(o, "_gaussian", False):
                return o._rel("==", self, left=True)
            c = _cc_of_nonreal_number(o)
            if c is not None:
                return complex.__eq__(self, c)
            # (the relation in Sage's order, this number first: SR's reflected == would put o first)
            relation = _sa().SR(self) == o
            # Keep the original CC key for certified comparisons, as
            # Expression._rel does when the operands are reversed.
            relation._sides = self, o
            return relation
        return complex.__eq__(self, o)

    def __ne__(self, o):
        r = self.__eq__(o)
        if type(r).__name__ == "Expression":
            # (a relation: CC(2) != pi is 2.00000000000000 != pi)
            relation = _sa().SR(self) != o
            relation._sides = self, o
            return relation
        return r if r is NotImplemented else not r

    __hash__ = complex.__hash__


def _cc_predicates():
    """Sage's tests of an element of CC."""
    inf = float("inf")

    def is_real(self):
        """Whether the imaginary part is 0, as Sage's.

        EXAMPLES::

            sage: CC(1, 0).is_real(), CC(1, 2).is_real()
            (True, False)
        """
        return complex(self).imag == 0

    def is_imaginary(self):
        """Whether the real part is 0, as Sage's.

        EXAMPLES::

            sage: CC(0, 2).is_imaginary(), CC(1, 2).is_imaginary()
            (True, False)
        """
        return complex(self).real == 0

    def is_zero(self):
        """Whether self is 0.

        EXAMPLES::

            sage: CC(0, 0).is_zero(), CC(0, 1).is_zero()
            (True, False)
        """
        return complex(self) == 0

    def is_one(self):
        """Whether self is 1.

        EXAMPLES::

            sage: CC(1, 0).is_one(), CC(1, 2).is_one()
            (True, False)
        """
        return complex(self) == 1

    def is_NaN(self):
        """Whether a part is NaN, as Sage's.

        EXAMPLES::

            sage: CC(float("nan"), 0).is_NaN(), CC(0, float("nan")).is_NaN(), CC(1, 2).is_NaN()
            (True, True, False)
        """
        z = complex(self)
        return z.real != z.real or z.imag != z.imag

    def is_infinity(self):
        """Whether a part is infinite, as Sage's.

        EXAMPLES::

            sage: CC(1, oo).is_infinity(), CC(-oo, 0).is_infinity(), CC(1, 2).is_infinity()
            (True, True, False)
        """
        z = complex(self)
        return abs(z.real) == inf or abs(z.imag) == inf

    def is_positive_infinity(self):
        """Whether self is +infinity: the real part +infinity, the imaginary
        part 0, as Sage's.

        EXAMPLES::

            sage: CC(oo, 0).is_positive_infinity(), CC(oo, 1).is_positive_infinity()
            (True, False)
        """
        z = complex(self)
        return z.real == inf and z.imag == 0

    def is_negative_infinity(self):
        """Whether self is -infinity: the real part -infinity, the imaginary
        part 0, as Sage's.

        EXAMPLES::

            sage: CC(-oo, 0).is_negative_infinity(), CC(oo, 0).is_negative_infinity()
            (True, False)
        """
        z = complex(self)
        return z.real == -inf and z.imag == 0

    def prec(self):
        """The precision of CC, 53 bits.

        EXAMPLES::

            sage: CC(1, 2).prec()
            53
        """
        return 53

    for f in (is_real, is_imaginary, is_zero, is_one, is_NaN, is_infinity, is_positive_infinity,
              is_negative_infinity, prec):
        setattr(ComplexNumber, f.__name__, f)


_cc_predicates()



from _parents import ParentMethods as _ParentMethods, matrix_member as _matrix_member, _is_expression  # Sage's generic parent methods (defaults)
class ComplexField_(_ParentMethods):
    """The complex field CC (53 bits).

    EXAMPLES::

        sage: CC
        Complex Field with 53 bits of precision
        sage: CC(2), CC.gen()
        (2.00000000000000, 1.00000000000000*I)
    """
    _is_generic_field = True
    _numeric = True

    def __contains__(self, x):
        from _sage_real import _complex_contains
        return _complex_contains(self, x)

    def __getitem__(self, names):
        """The polynomial ring over this field in the given variable(s): RR['t'].

        EXAMPLES::

            sage: CC['t']
            Univariate Polynomial Ring in t over Complex Field with 53 bits of precision
        """
        import _sage_poly
        if isinstance(names, list):
            # [['t']]: power series
            import _sage_series
            return _sage_series._series_ring_from_list(self, names)
        return _sage_poly._bracket_ring(self, names)

    def __repr__(self):
        return "Complex Field with 53 bits of precision"

    def _latex_(self):
        return "\\Bold{C}"

    def zero(self):
        """0.

        EXAMPLES::

            sage: CC.zero()
            0.000000000000000
        """
        return ComplexNumber(0j)

    def one(self):
        """1.

        EXAMPLES::

            sage: CC.one()
            1.00000000000000
        """
        return ComplexNumber(1 + 0j)

    def __eq__(self, o):
        return isinstance(o, ComplexField_)

    def __hash__(self):
        return hash(("ComplexField", 53))

    def precision(self):
        """53.

        EXAMPLES::

            sage: CC.precision()
            53
        """
        return 53

    prec = precision

    def __call__(self, re=0, im=None):
        """A complex number from a number or real and imaginary parts.

        EXAMPLES::

            sage: CC(1/2), CC(1, -1)
            (0.500000000000000, 1.00000000000000 - 1.00000000000000*I)

        A complex number keeps its parts, a -0.0 too::

            sage: float(CC(CC(1, -0.0)).imag()), float(CC(complex(1, -0.0)).imag())
            (-0.0, -0.0)
            sage: CC('1e400'), CC('1e-400j'), CC(1, 10^-400)
            (1.00000000000000e400, 1.00000000000000e-400*I, 1.00000000000000 + 1.00000000000000e-400*I)

        A number of RealField(p) or ComplexField(p) is rounded to nearest,
        whatever its field's rounding mode::

            sage: float(CC(RealField(100, rnd='RNDD')('0.1')).real())
            0.1
            sage: CC(ComplexField(100)(3, RealField(100)('1e-320')))
            3.00000000000000 + 1.00000000000000e-320*I
        """
        if im is None and type(re).__name__ == "_WideComplex":
            from _sage_real import _WideComplex
            if type(re) is _WideComplex:
                return re
        one = im is None
        if one:
            im = 0
        if one and type(re).__name__ in ("NumberFieldElement", "_TowerElement") and not _parents._has_embedding(getattr(re, "_K", None)):
            import _sage_real as _sr
            return _sr._cc_from_mp(_sr._cc_mp()(re))
        for x in (re, im):
            if isinstance(x, str) and "_" in x:
                # (Python's complex() accepts digit separators, Sage does
                # not; '1_0e-400j' also slipped past the range check)
                raise ValueError("given string %r is not a complex number" % (x.replace("j", "I"),))
        import _sage_real
        # (numbers that a double may not hold)
        if any(isinstance(x, (_sage_real.RealNumberMP, _sage_real.ComplexNumberMP)) or _beyond_doubles(x)
               or isinstance(x, int) and x.bit_length() > 1023 or getattr(x, "_s", "")[:1] == "z" for x in (re, im)):
            import _sage_cc
            return _sage_cc.convert(re, None if one else im)
        # (re + im i by parts: complex(im) * 1j made a NaN or infinite
        # imaginary part NaN + NaN j, spoiling the real part)
        a, b = complex(re), complex(im)
        if one:
            # (one number: its own parts, a -0.0 imaginary part too; a plain
            # complex, not the argument itself when it is an element of CDF)
            z = complex(a.real, a.imag)
            s = getattr(re, "_s", "")
            p, q = abs(z.real), abs(z.imag)
            if s and s[0] in "AMPF" and (p - p or q - q or p < _MIN_NORMAL and (p or "z" in s or not z)
                                         or q < _MIN_NORMAL and (q or "z" in s or not z)):
                # (a constant with a part past the doubles: CC(log(-2^1024)) is 709.78... + pi*I, CC(exp(-1000)*I) not 0)
                import _sage_cc
                try:
                    return _sage_cc.convert(_sage_real.ComplexField(80)(re), None)
                except (ValueError, TypeError, ArithmeticError, NotImplementedError):
                    pass
        else:
            z = complex(a.real - b.imag if b.imag else a.real, a.imag + b.real if a.imag else b.real)
        return ComplexNumber(z)

    def zeta(self, n=2):
        """Principal primitive n-th root of unity in CC."""
        from _sage_real import ComplexField_
        return ComplexField_.zeta(self, n)

    def gen(self, i=0):
        """The imaginary unit I.

        EXAMPLES::

            sage: CC.gen(), CC.0
            (1.00000000000000*I, 1.00000000000000*I)
        """
        return ComplexNumber(1j)


CC = ComplexField_()


_MIN_NORMAL = 2.2250738585072014e-308


def _beyond_doubles(x):
    """Whether x (a string, a real or complex number of more range than a
    double, a rational) has a finite nonzero part that is infinite or 0 as a
    double, or, written in a string (an imaginary literal's part), subnormal
    and not exactly a double (a subnormal keeps fewer than 53 bits:
    CC('1e-320') was 9.99988867182683e-321; 2^-1074 is exact)."""
    if type(x) in (int, bool, float, complex) or x is None:
        return False  # (RR's numbers past the doubles are float subclasses)
    if isinstance(x, str):
        # (every number in the string, so the parts of '1e400+1e-400j' too:
        # one that is finite and nonzero exactly but 0 or infinite as a double)
        import re
        for t in re.findall(r"(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?", x):
            if re.search(r"[1-9]", re.split(r"[eE]", t)[0]) and (float(t) in (0.0, float("inf")) or (
                    float(t) < _MIN_NORMAL and _F(t) != _F(float(t)))):
                return True
        return False
    if type(x).__name__.startswith("Complex") and callable(getattr(x, "real", None)):
        return _beyond_doubles(x.real()) or _beyond_doubles(x.imag())
    if type(x).__name__ in ("AlgebraicNumber", "NumberFieldElement"):
        if x._is_rational():
            return _beyond_doubles(x._rational_())
        from _sage_qqbar import _convert, _double
        try:
            z = _convert(x)._rounded(_double, 53)
        except (TypeError, ValueError):
            return False  # (no embedding)
        # (each part a rational near it, 0 for a part that is exactly 0 only)
        return any(t and not _MIN_NORMAL <= abs(t) < 1.79e308 for t in z)
    try:
        f = float(x)
    except OverflowError:
        return True
    except (TypeError, ValueError):
        return False
    if f != 0 and f == f and abs(f) != float("inf"):
        # (in the double range; RR's 1e-320 and 1/10^320 aren't the subnormal
        # double next to them)
        from _sage_lang import _RealBig
        return isinstance(x, _RealBig) or isinstance(x, _F) and abs(f) < _MIN_NORMAL and _F(f) != x
    try:
        r = _sa().RR(x)
    except Exception:
        return False
    s = repr(r)
    return r != 0 and s not in ("+infinity", "-infinity", "NaN")


def _numeric_field_kind(ring):
    """'real' for RR, RealField(p) and RDF, 'complex' for CC,
    ComplexField(p) and CDF, None otherwise."""
    name = type(ring).__name__
    if ring is _sa().RR or name in ("_RealField", "RealField_", "RealDoubleField_"):
        return "real"
    if ring is CC or name in ("ComplexField_", "ComplexDoubleField_"):
        return "complex"
    return None


def numeric_roots(coeffs, ring, imaginary=()):
    """The roots in RR or CC, as Sage lists them: [(root, multiplicity)].
    Coefficients are rational, constant first, with optional imaginary parts.

    EXAMPLES::

        sage: from _sage_matrix import numeric_roots  # sagebrush only
        sage: numeric_roots([1, 0, 1], CC)  # sagebrush only
        [(-1.00000000000000*I, 1), (1.00000000000000*I, 1)]

    A known difference by the correctness rule (audit B1540): Sage 10.10
    rounds a tiny constant of a monic binomial to zero, so its root of
    x - 2^-125 is 0; the exact root is kept here::

        sage: x = polygen(QQ); (x - QQ(1)/2^125).roots(ring=RR)  # sagebrush only
        [(2.35098870164458e-38, 1)]
    """
    from _sage_lang import _rr_mp
    R = _rr_mp()
    # Convert the coefficients to 53 bits first. Rounding can split an
    # exact multiple root, or make distinct roots coincide.
    re = [R(c)._q() for c in coeffs]
    im = [R(c)._q() for c in imaginary]
    return _collect_roots(_root_coordinates(re, im, ring), ring)


def _root_coordinates(re, im, ring, quadratics=False):
    """Isolate from exact rational coordinates, rounding only the output.
    For a real factorization, return (real part, squared modulus, exponent)
    once per nonreal conjugate pair instead of both complex coordinates.
    """
    from _sage_rpoly import _info
    from _sage_lang import _rr_mp
    from _sage_real import RealField
    double, cplx, p = _info(ring)
    # Sage 10.10's roots round first to a whole number of 64-bit
    # words, even for linear factors (try 3*x - 1 at 63 bits). Certify
    # at that precision, then round once to p before merging roots.
    # Over RDF and CDF each root is the double nearest to the exact one:
    # it is rounded once, from an enclosure whose ends round alike
    # ((t^2 - 48*t - 43).factor(): two roundings miss it by one unit).
    W = RealField(p if double else 64 * ((p + 63) // 64))
    if not any(im):
        roots = _real_factors(re, W, cplx or quadratics, quadratics=quadratics)
    else:
        from _sage_qqbar import _gaussian_parts
        common, a, b = _gaussian_parts(re, im)
        roots = _real_factors(common.list(), W, cplx)
        if cplx:
            roots += _real_factors((a * a + b * b).list(), W, True, (a.list(), b.list()))
    R = _rr_mp() if p == 53 else RealField(p)
    return [(R(x), R(y), e) for x, y, e in roots]


def _collect_roots(roots, ring):
    """Sort and merge in the target precision, before exporting to RR or CC."""
    from _sage_lang import _rr_from_mp
    from _sage_real import _cc_mp, _cc_from_mp, ComplexNumberMP
    from _sage_rpoly import _info
    double, cplx, p = _info(ring)
    roots.sort(key=lambda t: (bool(t[1]), t[0], t[1]))
    out = []
    last = None
    for x, y, e in roots:
        if last == (x, y):
            out[-1] = (out[-1][0], out[-1][1] + e)
            continue
        last = (x, y)
        if ring is CC:
            v = _cc_from_mp(ComplexNumberMP(_cc_mp(), x, y))
        elif double:
            v = ring(float(x), float(y)) if cplx else ring(float(x))
        elif cplx:
            v = ComplexNumberMP(ring, x, y)
        else:
            # The coordinates already have p bits, including for directed
            # fields. Attach the requested parent without rounding again.
            v = _rr_from_mp(x) if ring is _sa().RR else ring(x)
        out.append((v, e))
    return out


def _rational_root_part(q, R):
    """Exact ties at the intermediate word precision round away from zero.
    The subsequent conversion to the target precision uses ties to even,
    as does the only rounding for RDF and CDF.
    """
    from _sage_real import RealNumberMP, _round_q
    n, d = q.numerator, q.denominator
    # A reduced dyadic is halfway iff its odd significand has p+1 bits.
    if R.prec() % 64 == 0 and n and (d & (d - 1)) == 0 and abs(n).bit_length() - (n & -n).bit_length() == R.prec():
        return RealNumberMP(R, *_round_q(n, d, int(R.prec()), "RNDA"))
    return R(q)


def _real_factors(coeffs, R, cplx, parts=None, quadratics=False):
    """Linear factors are exact. Isolate the rest once per factor."""
    from _sagebrush_lib import poly
    k = 0
    while k < len(coeffs) and not coeffs[k]:
        k += 1
    if k == len(coeffs):
        raise ValueError("every value is a root of 0")
    out = [(R(0), R(0), k)] if k else []
    if len(coeffs) == k + 1:
        return out
    _, f = poly.qclear(coeffs[k:])
    for g, e in ([(f, 1)] if len(f) == 2 else poly.factor(f)[1]):
        if len(g) == 2:
            out.append((_rational_root_part(_F(-g[0], g[1]), R), R(0), e))
        else:
            out.extend((x, y, e) for x, y in _factor_roots(g, R, cplx, parts, quadratics))
    return out


def _root_part(q, scale, bits, shift, R):
    """Round a decimal component only if its error interval rounds alike."""
    from _sage_real import _round_q, RealNumberMP
    n, d = q.numerator, q.denominator
    # One decimal ulp, plus the fixed-point isolation and truncation
    # error (complex_roots uses coefficient bits + 40 guard bits).
    err = 10 * abs(n) + (d >> bits) + 1
    work = int(R.prec())
    lo = _round_q(n * scale - err, d * scale, work, shift=shift)
    hi = _round_q(n * scale + err, d * scale, work, shift=shift)
    if lo == hi:
        return RealNumberMP(R, *lo)
    return None


def _quadratic_axis(parts, R):
    """Prove a shared coordinate for a Gaussian quadratic. In monic
    form (z - h)^2 - d, real d fixes either Re(h) or Im(h) exactly.
    A decimal enclosure cannot settle a rounding tie on that axis.
    """
    a, b = parts
    if max(len(a), len(b)) != 3:
        return None, None
    a = list(map(_F, a)) + [_F(0)] * (3 - len(a))
    b = list(map(_F, b)) + [_F(0)] * (3 - len(b))
    u, v = a[2], b[2]
    norm = u*u + v*v

    def monic(i):
        return (a[i]*u + b[i]*v) / norm, (b[i]*u - a[i]*v) / norm

    x, y = monic(1)
    x, y = -x/2, -y/2
    c, e = monic(0)
    if 2*x*y != e:
        return None, None
    if x*x - y*y < c:
        return _rational_root_part(x, R), None
    return None, _rational_root_part(y, R)


def _factor_roots(g, R, cplx, parts, quadratics):
    """Round the roots of one irreducible nonlinear factor, refining as needed."""
    from _sage_qqbar import _rational_sqrt
    from _sagebrush_lib import nf
    shift = 0
    if not any(g[1:-1]) and not parts:
        # Balance a binomial before the solver chooses its starting
        # values. Undo the power of two exactly in the final rounding.
        n = len(g) - 1
        shift = (abs(g[0]).bit_length() - abs(g[-1]).bit_length()) // n
        q = _F(g[0] << max(0, -n * shift), g[-1] << max(0, n * shift))
        g = [q.numerator] + g[1:-1] + [q.denominator]
    fixed_re, fixed_im = _quadratic_axis(parts, R) if parts and len(g) == 5 else (None, None)
    bits = max(abs(c).bit_length() for c in g)
    digits = int(R.prec()) * 30103 // 100000 + 10
    while True:
        rs = [(_F(x), _F(y)) for x, y, _ in nf.complex_roots(g, digits)
              if cplx or y == "0"]
        scale = 10**digits
        out = []
        for x, y in rs:
            if quadratics and y < 0:
                continue
            if parts:
                take = _norm_member(parts, x, y, scale)
                if take is None:
                    break
                if not take:
                    continue
            re = fixed_re if fixed_re is not None else _root_part(x, scale, bits, shift, R)
            im = fixed_im
            if im is None:
                im = _root_part(y, scale, bits, shift, R) if y else R(0)
            if y and len(g) == 3:
                # A rational coordinate can be exactly on a midpoint.
                c, b, a = g
                re = _rational_root_part(_F(-b, 2 * a), R)
                s = _rational_sqrt(_F(4 * a * c - b * b, 4 * a * a))
                if s is not None:
                    im = _rational_root_part((s if y > 0 else -s) * _F(2)**shift, R)
            elif re is None and y and not any(g[1::2]):
                # Reflection across the imaginary axis preserves an even
                # factor. A unique root near its reflection is on the axis.
                tol = 40 * max(1, abs(y)) / _F(scale)
                if abs(x) < tol and sum(abs(u) < 2 * tol and abs(v - y) < tol for u, v in rs) == 1:
                    re = R(0)
            if quadratics and y:
                # Bound |z|^2 before rounding either component.  Each
                # coordinate is within delta of its decimal enclosure.
                if len(g) == 3:
                    im = R(_F(g[0], g[2]) * _F(2)**(2 * shift))
                else:
                    delta = 20 * max(1, abs(x), abs(y)) / _F(scale)
                    norm = x*x + y*y
                    err = 2 * delta * (abs(x) + abs(y) + delta)
                    lo = R((norm - err) * _F(2)**(2 * shift))
                    hi = R((norm + err) * _F(2)**(2 * shift))
                    im = lo if lo == hi else None
            if re is None or im is None:
                break
            out.append((re, im))
        else:
            return out
        digits *= 2


def _norm_member(parts, x, y, scale):
    """Which of A + I*B and A - I*B vanishes? Exclude one by Horner's
    rule with an error bound, requesting more digits if inconclusive."""
    a, b = parts
    delta = 20 * max(1, abs(x), abs(y)) / _F(scale)
    radius = abs(x) + abs(y) + delta
    for sign in (1, -1):
        re = im = err = _F(0)
        for j in reversed(range(max(len(a), len(b)))):
            err = err * radius + (abs(re) + abs(im)) * delta
            re, im = (re * x - im * y + (a[j] if j < len(a) else 0),
                      re * y + im * x + (sign * b[j] if j < len(b) else 0))
        if abs(re) + abs(im) > err:
            return sign < 0
    return None


_matrix_constructors()
