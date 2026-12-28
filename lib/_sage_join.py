# rewritten from public sources: the Sage reference manual, Matrices, "Base class for matrices, part 1",
# the entries augment and stack (prose and examples); printed answers of Sage 10.10
"""Matrices beside and below each other: A.augment(B) and A.stack(B).

The ring of the result is the parent of a + b for a in A's ring and b in B's,
for both methods alike; each entry is converted into it by itself.  Loaded at
the first join."""

import functools as _ft
import sys as _sys

import _sage_matrix as _sm


# (R, S) by their ids -> (R, S, their common ring): both are held, so that
# their ids stay theirs; emptied when it is full
_COMMON = {}
_COMMON_SIZE = 256

_FAILS = (TypeError, ValueError, ArithmeticError, AttributeError, NotImplementedError)


# ------------------------------------------------------------------ operands

def _operand(M, how):
    """(ring, rows, number of columns, whether M is a vector, whether its
    entries are known to be elements of ring) of a matrix or vector M; rows
    are M's own stored entries, not to be changed.  ring is None when only
    the entries tell it."""
    if getattr(M, "_is_ffmatrix", False):
        return M._base, None, M._ncols, False, True
    if isinstance(M, _sm.Matrix):
        R = M._poly if M._over is None else M._over
        if R is not None:
            return R, M._rows, M.ncols(), False, True
        R = M._base
        if R is _sm._sa().SR and _sm._ffmat()._unrecorded(M):
            R = None
        return R, M._rows, M.ncols(), False, False
    if _sm._is_symbolic_function(M) and M._vec:
        # (a vector of callable expressions)
        R, e = _sm._sa().SR, list(list.__iter__(M))
    elif isinstance(M, _sm.Vector):
        R = M._ring if M._ring is not None else M.base_ring()
        e = list(list.__iter__(M))
        if R is _sm._sa().SR and _odd(e):
            R = None
    elif type(M).__name__ == "FFVector" and _sm._is_ffvector(M):
        R, e = M._base, list(M._e)
    elif type(M).__name__ == "PadicMatrix":
        return M._base, M._rows, M._ncols, False, True
    else:
        what = "None" if M is None else type(M).__name__
        raise TypeError("%s needs a matrix or a vector, not %s" % (how, what))
    if how == "augment":
        return R, [[x] for x in e], 1, True, False
    return R, [e], len(e), True, False


def _odd(entries):
    """Whether entries said to be over SR are elements of some other ring,
    series or intervals, and numbers."""
    kinds = {t for t in set(map(type, entries)) if not issubclass(t, (int, float, complex, _sm._F))}
    names = {t.__name__ for t in kinds}
    return "Expression" not in names and bool(names - {"AlgebraicReal", "AlgebraicNumber"})


def _entries_ring(rows):
    """(the ring where the entries of a matrix that records none meet, whether
    each is an element of it)."""
    sa, P, seen = _sm._sa(), None, {}
    for r in rows:
        for x in r:
            S = sa.ZZ if isinstance(x, int) else sa.QQ if isinstance(x, _sm._F) else x.parent()
            if id(S) in seen:
                continue
            seen[id(S)] = S
            P = S if P is None else _common(P, S)
    return P, len(seen) == 1


# ------------------------------------------------------------------ the ring

def _common(R, S):
    """The ring of the matrix that joins one over R and one over S, R's given
    first; TypeError when there is none."""
    if R is S:
        return R
    sa = _sm._sa()
    ZZ, QQ = sa.ZZ, sa.QQ
    if S is ZZ or S is QQ and R is ZZ:
        return R if S is ZZ else S
    if R is ZZ:
        return S
    key = id(R), id(S)
    got = _COMMON.get(key)
    if got is not None:
        return got[2]
    T = _find_common(R, S)
    if T is None:
        if _beyond(R, S) or _beyond(S, R):
            raise NotImplementedError("the common base ring of %s and %s isn't available" % (R, S))
        raise TypeError("no common base ring for %s and %s" % (R, S))
    if len(_COMMON) >= _COMMON_SIZE:
        _COMMON.clear()
    _COMMON[key] = R, S, T
    return T


def _find_common(R, S):
    ff = _sm._ffmat()
    if R == S:
        return R
    P, Q = ff._order_field(R), ff._order_field(S)
    if P is not R or Q is not S:
        return _common(P, Q)
    if ff._mod_ring(R) and ff._mod_ring(S):
        T = ff._mod_pushout(R, S)
        if T is None and all(isinstance(X, ff._ff.FiniteField_ext) for X in (R, S)):
            # (GF(4) and GF(8) in GF(64); a NotImplementedError where that is too large for the sum)
            try:
                T = (R.gen() + S.gen()).parent()
            except TypeError:
                pass
        return T
    if type(R).__name__ == type(S).__name__ == "RealIntervalField_":
        # (the lower precision: an interval of the higher one lies in one of it, not the other way)
        return R if R.precision() <= S.precision() else S
    if ff._num_kind(R) is not None and ff._num_kind(S) is not None:
        return ff._num_pushout(R, S)
    for T in _candidates(R, S, ff):
        if T is not None and _goes(R, T, ff) and _goes(S, T, ff):
            return T
    return None


def _beyond(R, S):
    """Whether R (intervals or p-adic numbers) and S have a common ring that
    can't be made here: polynomials or series over R, complex intervals, and
    symbolic expressions with intervals."""
    ff, sa = _sm._ffmat(), _sm._sa()
    real = type(R).__name__ == "RealIntervalField_"
    if not real and not _padic(R):
        return False
    if type(S).__name__ in _OVER_A_RING:
        return _goes(ff._numerators(S).base_ring(), R, ff) or not real and ff._numerators(S).base_ring() is sa.QQ
    return real and (S is sa.SR or S is sa.QQbar or ff._ring_class(S) == "nf" and ff._embedded(S))


def _element(R):
    """An element of R that tells R from the rings below it: its generator
    where it has one, else 1."""
    try:
        return R.gen()
    except _FAILS:
        return R(1)


def _candidates(R, S, ff):
    """The parents of a + b for a in R, b in S, and the ring where matrices
    over R and over S meet in arithmetic."""
    try:
        yield (_element(R) + _element(S)).parent()
    except _FAILS:
        pass
    try:
        yield ff._meet_ring(R, S)
    except _FAILS:
        pass
    for P, B in ((R, S), (S, R)):
        if type(P).__name__ == "PolynomialRing_padic_":
            # (1/5 beside x of Zp(5)['x']: over Qp(5))
            yield P.base_ring().fraction_field()[P.variable_name()]


def _goes(R, T, ff):
    """Whether R has a canonical map into T.  Asked of T; where T can't tell,
    by what is known of the two rings."""
    if R is T or R is _sm._sa().ZZ:
        return True
    if R == T:
        return True
    SR = _sm._sa().SR
    if T is SR:
        # (our expressions hold no intervals)
        return ff._characteristic(R) == 0 and type(R).__name__ != "RealIntervalField_" and (ff._ring_class(R) != "nf" or ff._embedded(R))
    kind, num = type(T).__name__, ff._num_kind(R)
    if kind == "RealIntervalField_":
        # (an inexact number has no canonical interval)
        return num is None and (R is _sm._sa().QQ or R is _sm._sa().AA or ff._ring_class(R) == "nf" and ff._embedded(R))
    if type(R).__name__ == "RealIntervalField_" and ff._num_kind(T) is not None:
        return False
    try:
        if T.has_coerce_map_from(R):
            return True
    except _FAILS:
        pass
    if kind in _OVER_A_RING:
        return _goes_over(R, T, ff)
    if kind in _QUOTIENTS:
        Q = T.cover_ring()
        if type(R).__name__ not in _QUOTIENTS:
            return _goes(R, Q, ff)
        # (x to x, whatever the names of the classes, when what is 0 in R is 0 in T)
        ideal = [hasattr(X, "defining_ideal") for X in (R, T)]
        return ideal[0] == ideal[1] and _goes(R.cover_ring(), Q, ff) and all(
            T(Q(f)) == 0 for f in (R.defining_ideal().gens() if ideal[0] else [R.modulus()]))
    if _padic(T):
        return R is _sm._sa().QQ and T._field or _padic(R) and R._p == T._p and (T._field or not R._field)
    return False


# (R[x]/(f), and those of polynomials in several variables by an ideal: two classes of one name)
_QUOTIENTS = frozenset(("QuotientRing_", "_QuadraticQuotient"))

# (rings of polynomials, their fractions, and series: each over a ring of coefficients)
_OVER_A_RING = frozenset(("PolynomialRing_", "PolynomialRing_nf_", "PolynomialRing_ff_", "PolynomialRingInexact", "PolynomialRing_padic_", "MPolynomialRing_",
                          "_FractionField", "_TowerRing", "_SeriesPolynomialRing", "SeriesRing_"))


def _goes_over(R, T, ff):
    """Whether R maps into T, polynomials or series over a ring B, or
    fractions of polynomials: when it maps into B, or when it is of T's sort,
    in some of T's variables, over a ring that maps into B."""
    N = ff._numerators(T)
    B = N.base_ring()
    if _goes(R, B, ff):
        return True
    if type(R).__name__ not in _OVER_A_RING or N is T and ff._numerators(R) is not R:
        return False
    U = ff._numerators(R)
    if type(U).__name__ == "SeriesRing_" and type(N).__name__ != "SeriesRing_" or getattr(U, "_laurent", False) and not getattr(N, "_laurent", False):
        return False
    return _names(U) <= _names(N) and _goes(U.base_ring(), B, ff)


def _names(R):
    return {str(g) for g in R.gens()} if hasattr(R, "gens") else {R.variable_name()}


def _padic(R):
    m = _sys.modules.get("_sage_padic")
    return m is not None and m._is_padic_ring(R)


# ------------------------------------------------------------------ the entries

def _converter(S, T):
    """The function that takes a stored entry of a matrix over S into T, None
    when the entries stay as they are."""
    sa = _sm._sa()
    if T is sa.QQ:
        return None  # (from ZZ: an integer of QQ is stored as an int)
    if T is sa.SR:
        ff = _sm._ffmat()
        if ff._ring_class(S) is not None:
            return _sm._sr_entry
        if type(S).__name__ == "_FractionField":
            zero = sa.SR(0)
            return lambda x: zero + x
        return _sm._symbolic_entry
    ff = _sm._ffmat()
    if type(S).__name__ == "IntegerModRing_" and ff._mod_ring(T):
        return lambda x: T(int(x))
    if S is sa.ZZ or S is sa.QQ:
        # (a complex field takes no integer beyond the largest double: by way of the real line)
        if T is sa.CDF:
            return lambda x: T(sa.RDF(x))
        if type(T).__name__ == "ComplexField_":
            line = sa.RealField(T.precision())
            return lambda x: T(line(x))
    if type(T).__name__ == "RealIntervalField_" and ff._ring_class(S) == "nf":
        return lambda x: T(_rational_or_self(x))
    if type(T).__name__ == "SeriesRing_" and type(S).__name__ == "_FractionField":
        return lambda x: _added(x, T)
    return T


def _added(x, T):
    """The fraction x of polynomials in the ring T of series, as a sum in T
    takes it: T(1/x) itself is refused for x of ZZ['x'] and T over QQ, as in Sage.

    TESTS::

        sage: matrix([[1/ZZ['x'].gen()]]).stack(matrix([[QQ[['x']].gen()]])).list()  # sagebrush only
        [x^-1, x]
    """
    y = T(0) + x
    return y if y.parent() is T else T(y)


def _rational_or_self(x):
    try:
        return _sm._nf_rational(x)
    except TypeError:
        return x


def _elements(rows, T):
    """rows, the entries of a matrix or vector over T, every one an element of
    T: one that was given by its entries still holds a number, or an element
    of a smaller ring, as it came (7 beside t of GF(5)[[t]], whose class is 2)."""
    number = (int, _sm._F)
    if T is _sm._sa().SR:
        f = lambda x: _sm._symbolic_entry(x) if isinstance(x, number) else x
        plain = lambda r: any(issubclass(t, number) for t in set(map(type, r)))
    else:
        f = lambda x: x if not isinstance(x, number) and (x.parent() is T or x.parent() == T) else T(x)
        plain = lambda r: any(isinstance(x, number) or x.parent() is not T for x in r)
    return [[f(x) for x in r] for r in rows] if any(map(plain, rows)) else rows


def _converted(rows, S, T, own):
    """rows, entries of a matrix or vector over S, in T; own: they are known
    to be elements of S."""
    if S is T:
        return rows if own else _elements(rows, T)
    f = _converter(S, T)
    if f is None:
        return rows
    try:
        return [[f(x) for x in r] for r in rows]
    except (TypeError, ValueError, ArithmeticError) as e:
        raise TypeError("an entry over %s can't be converted to %s" % (S, T)) from e


# ------------------------------------------------------------------ the result

def _made(T, rows, m, n):
    """The m x n matrix over T that holds rows, whose entries are T's."""
    sa = _sm._sa()
    if T is sa.ZZ or T is sa.QQ or T is sa.SR:
        poly, base = None, T
    else:
        ff = _sm._ffmat()
        if ff._is_ff(T) or ff._nf_ring(T):
            return _made_ff(T, rows, n, ff)
        if _padic(T):
            return sa.matrix(T, m, n, [x for r in rows for x in r])
        if type(T(0)).__name__ not in _sm._POLYNOMIALS:
            return _joined(T, rows, n)
        poly, base = T, sa.SR
    return _filled(_sm.Matrix.__new__(_sm.Matrix), base, poly, _sm._one_arguments(rows) if T is sa.SR else rows, n)


def rows_over(T, rows):
    """rows with every entry converted by the ring T; TypeError where one
    can't be, or isn't an element of T then (1/q, which a ring of power
    series makes a Laurent series)."""
    def into(x):
        try:
            y = T(x)
        except TypeError as e:
            raise TypeError("no conversion of %s to %s" % (x, T)) from e
        if y.parent() is not T and y.parent() != T:
            raise TypeError("no conversion of %s to %s" % (x, T))
        return y
    return [list(map(into, r)) for r in rows]


def met(A):
    """The matrix A; one that tells no ring, with every entry in the ring
    where they meet, as change_ring needs them: 5 beside q of GF(5)[[q]] is 0,
    and goes to ZZ[[q]] as 0.  TypeError when they meet nowhere."""
    if A._base is not _sm._sa().SR or not _sm._ffmat()._unrecorded(A) or A._poly is not None:
        return A
    rows = _elements(A._rows, _entries_ring(A._rows)[0])
    return A if rows is A._rows else _filled(_sm.Matrix.__new__(_sm.Matrix), A._base, None, rows, A._nc, A._subdiv)


def over(T, A):
    """The matrix A over the ring T, which it records; its size is admitted
    before an entry is converted."""
    _sm._ffmat()._admit_size(T, A.nrows(), A.ncols())
    M = _made(T, rows_over(T, A._rows), A.nrows(), A.ncols())
    M._subdiv = A._subdiv
    return M


def _filled(M, base, poly, rows, n, subdiv=None):
    M._base, M._poly, M._rows, M._nc = base, poly, rows, n
    M._subdiv, M._immutable = subdiv, False
    return M


def _joined(T, rows, n, subdiv=None):
    M = _filled(Matrix.__new__(Matrix), _sm._sa().SR, None, rows, n, subdiv)
    M._over = T
    return M


class Matrix(_sm.Matrix):
    """A matrix that records the ring T of its entries, elements of T, where T
    is none of ZZ, QQ, SR and polynomials and the matrix typed in tells none:
    series, quotient rings, intervals.

    One rule: in every operation it is the matrix that its entries give when
    they are typed in (_typed).  The ring is only told (base_ring, parent, the
    rows handed out), used to convert an entry that is set, handed on to the
    sums, multiples, products and parts (_RINGS) that stay over it, and asked
    where the matrix typed in is refused an answer (_BY_RING).

    EXAMPLES::

        sage: q = QuadraticField(2, 's')[['q']].gen(); M = matrix([[q, 1]]).stack(matrix([[1, 2]]))
        sage: M/2, (M/2).base_ring() == M.base_ring(), M.change_ring(M.base_ring()) == M
        (
        [1/2*q   1/2]
        [  1/2     1], True, True
        )
    """
    __slots__ = ("_over",)

    def base_ring(self):
        return self._over

    def _typed(self):
        """The matrix typed in, with the same rows, not copied."""
        M = _filled(_sm.Matrix.__new__(_sm.Matrix), self._base, None, self._rows, self._nc, self._subdiv)
        M._immutable = self._immutable
        return M

    def _recorded(self):
        """The matrix over its ring as one of polynomials is over theirs."""
        M = self._typed()
        M._poly = self._over
        return M

    def _vector(self, entries):
        return _sm._in_ring(self._over, _sm.Vector(entries))

    def _entry(self, x):
        return _sm._mp()._converted(self._over, x)

    def __getitem__(self, ij):
        return self._with_ring(_sm.Matrix.__getitem__(self, ij))

    def _equal(self, o):
        """Whether self equals the matrix o in the ring where the two meet, or
        a scalar (_equal_scalar); None when o is anything else, or is over ZZ
        or QQ, or doesn't tell its ring."""
        sa, R = _sm._sa(), o.base_ring() if isinstance(o, _sm.Matrix) else None
        if R is None or R is sa.SR or R is sa.ZZ or R is sa.QQ:
            return _equal_scalar(self, self._over, o)
        if self.dimensions() != o.dimensions():
            return False
        try:
            T = _common(self._over, R)
            return all(bool(T(u) == T(v)) for r, s in zip(self._rows, o._rows) for u, v in zip(r, s))
        except _FAILS:
            return None

    def _beside(self, f, o, op, args, kw):
        """f(o, self, *args), f the method of a matrix or vector o for op."""
        try:
            r = f(o, self._typed(), *args, **kw)
        except _FAILS as e:
            if not _refusal(e, op == "solve"):
                raise
            return _by_ring(f, (o, self) + args, kw, e)
        return self._with_ring(r) if op in ("+", "-", "*") else r

    def _with_ring(self, r, *others):
        """r, computed from self (and others) with the typed matrices: when it
        is a matrix that tells no ring, over the one where its entries meet
        self's ring; anything else as it is."""
        if type(r) is not _sm.Matrix or r._poly is not None or r._base is not self._base:
            return r
        try:
            T = _common(self._over, _entries_ring(r._rows)[0] or _sm._sa().ZZ)
            for o in others:
                if type(o) is Matrix:
                    T = _common(T, o._over)
            if T is r._base or type(T(0)).__name__ in _sm._POLYNOMIALS:
                return r
            return _joined(T, _elements(r._rows, T), r.ncols(), r._subdiv)
        except _FAILS:
            return r


def _equal_scalar(A, R, o):
    """Whether A, a square matrix with entries of the ring R, is o times the
    identity for an element o of a ring that has no image in SR (series,
    quotient rings, positive characteristic); None for any other o.  R None:
    the ring that A's entries tell, asked for such an o only (Magma's real
    numbers have no parent)."""
    ff = _sm._ffmat()
    S = None if isinstance(o, (_sm.Matrix, _sm.Vector)) else ff._scalar_parent(o)
    if S is None or not A.is_square() or not ff._characteristic(S) and type(S).__name__ != "SeriesRing_" and type(S).__name__ not in _QUOTIENTS:
        return None
    try:
        T = _common(ff._entry_ring(A) if R is None else R, S)
        c, zero = T(o), T(0)
        return all(bool(T(e) == (c if i == j else zero)) for i, r in enumerate(A._rows) for j, e in enumerate(r))
    except _FAILS:
        return None


def over_whole(A, n):
    """The matrix A, which tells no ring, over the whole number n when its
    entries meet in a ring of positive characteristic, where 1/n is an element
    of that ring; the result records it.  None in characteristic 0, and for a
    rational number, which has no image in that ring."""
    R = _entries_ring(A._rows)[0] if isinstance(n, int) else None
    if R is None or not _sm._ffmat()._characteristic(R):
        return None
    c = R(1)/R(n)
    M = _made(R, [[R(x)*c for x in r] for r in A._rows], A.nrows(), A.ncols())
    M._subdiv = A._subdiv
    return M


_SOLVES = ("solve_right", "solve_left")


def _refusal(e, solving):
    """Whether the exception e says that the entries as they are don't do;
    solving: also that one has no inverse in its ring (2 in that over ZZ)."""
    return isinstance(e, (TypeError, AttributeError, NotImplementedError)) or solving and isinstance(e, (ArithmeticError, ValueError))


def _in_common(A, B):
    """The matrix A and the matrix or vector B as typed in with their entries
    in the ring of the join of A and B; TypeError when both are over it."""
    a, b = _operand(A, "stack"), _operand(B, "stack")
    T, out = _common(a[0], b[0]), []
    if T is a[0] and T is b[0]:
        raise TypeError("the two have one ring")
    for X, (R, rows, n, vec, own) in ((A, a), (B, b)):
        rows = _converted(X._rows if rows is None else rows, R, T, own)
        out.append(_sm.Vector(rows[0]) if vec else _joined(T, rows, n)._typed())
    return out


def _by_ring(f, args, kw, refusal):
    """f(*args) with the ring that the joined matrices among args record.
    refusal: how the matrices typed in were refused, an exception or None for
    NotImplemented; it stands when this is refused too."""
    try:
        if f.__name__ in _SOLVES:
            return f(*_in_common(*args[:2]), *args[2:], **kw)
        r = f(*(x._recorded() if type(x) is Matrix else x for x in args), **kw)
    except _FAILS:
        r = NotImplemented
    if type(r) is _sm.Matrix and r._poly is not None and type(r._poly(0)).__name__ in _sm._POLYNOMIALS:
        r = NotImplemented  # (series taken for polynomials, without their O(q^n): M/GF(5)(2) over QQ[[q]])
    if r is NotImplemented:
        if refusal is None:
            return r
        raise refusal
    if type(r) is _sm.Matrix and r._poly is not None:
        return _joined(r._poly, r._rows, r.ncols(), r._subdiv)
    return r


# what works on the matrix itself: its shape, entries, lines and text
_OWN = frozenset(("parent", "nrows", "ncols", "dimensions", "is_square", "rows", "row", "columns", "column", "list", "dict", "set_column", "set_immutable",
                  "is_immutable", "is_mutable", "str", "subdivide", "subdivisions", "get_subdivisions", "augment", "stack",
                  "__init__", "__iter__", "__eq__", "__setitem__", "__copy__", "__deepcopy__", "__hash__", "__repr__"))
# what stays over the ring: these with a matrix, vector or number, and a power that isn't negative
_RINGS = frozenset(("__add__", "__radd__", "__sub__", "__rsub__", "__mul__", "__rmul__", "__neg__", "__truediv__", "__pow__", "__xor__", "transpose",
                    "matrix_from_rows_and_columns"))
# what the ring answers where the matrix typed in is refused
_BY_RING = _RINGS - {"__pow__", "__xor__"} | {"__call__", "subs", "apply_map", *_SOLVES}


def _on_typed(name, f):
    """The method f of a matrix for one that records its ring: run on the
    matrix typed in."""
    held, reflected = name in _RINGS, name in ("__radd__", "__rsub__", "__rmul__")
    @_ft.wraps(f)
    def g(self, *args, **kw):
        o = args[0] if args else None
        if reflected and isinstance(o, _sm.Matrix):
            return NotImplemented  # (o's own method comes first)
        A = self._typed()
        try:
            r = f(A, *map(_sm._typed, args), **kw)
        except _FAILS as e:
            if name not in _BY_RING or not _refusal(e, name in _SOLVES):
                raise
            return _by_ring(f, (self,) + args, kw, e)
        if r is NotImplemented:
            return _by_ring(f, (self,) + args, kw, None)
        if r is A:
            return self
        if not held or name in ("__pow__", "__xor__") and not (isinstance(o, int) and o >= 0) or name == "__truediv__" and hasattr(o, "nrows"):
            return r
        return self._with_ring(r, o)
    return g


for _k, _f in list(_sm.Matrix.__dict__.items()):
    if _k in Matrix.__dict__ or _k in _OWN or _k[0] == "_" and _k[:2] != "__":
        continue
    if isinstance(_f, property):
        setattr(Matrix, _k, property(_on_typed(_f.fget.__name__, _f.fget)))
    elif callable(_f) and hasattr(_f, "__name__"):
        setattr(Matrix, _k, _on_typed(_f.__name__, _f))


def _made_ff(T, rows, n, ff):
    charge = None if type(T).__name__ == "IntegerModRing_" else ff._entry_charge(T)
    if charge is not None:
        for r in rows:
            charge.row(r)
    M = ff.FFMatrix.__new__(ff.FFMatrix)
    M._base, M._ncols, M._subdiv = T, n, None
    M._rows = rows
    M._held = False
    return M


def _words(A, B, across, m, n, ff):
    """The join of two matrices over one prime field that both hold their
    entries as words, held so too; None when one doesn't."""
    v, w = A._w, B._w
    if v is None or w is None or type(v) is ff._BitRows or type(w) is ff._BitRows:
        return None
    if not across:
        return ff._packed(A._base, m, n, v + w)
    a, b = A._ncols, B._ncols
    u = v[:0]
    for i in range(m):
        u.extend(v[i * a:(i + 1) * a])
        u.extend(w[i * b:(i + 1) * b])
    return ff._packed(A._base, m, n, u)


def join(A, B, how, subdivide=False):
    """A with B on its right (how "augment") or below it (how "stack"), B a
    matrix or a vector (a column on the right, a row below).

    EXAMPLES::

        sage: import _sage_join  # sagebrush only
        sage: _sage_join.join(matrix(ZZ, [[1, 2]]), vector([1/2]), "augment")  # sagebrush only
        [  1   2 1/2]
    """
    across = how == "augment"
    S, below, b, vec, own_b = _operand(B, how)
    R, rows, a, _, own_a = _operand(A, how)
    m = A.nrows()
    k = B.nrows() if not vec else len(below)
    if across and m != k or not across and a != b:
        side, x, y = ("rows", m, k) if across else ("columns", a, b)
        raise TypeError("%s: the matrix has %d %s and the %s %d%s; the numbers must be equal" % (
            how, x, side, "vector" if vec else "other", y, " entries" if vec else ""))
    lines = _lines(A, B, across, m, a, vec) if subdivide else None
    height, width = (m, a + b) if across else (m + k, a)

    if R is None:
        R, own_a = _entries_ring(rows)
    if S is None:
        S, own_b = _entries_ring(below)
    T, sa = _common(R, S), _sm._sa()
    M, plain = None, T is sa.ZZ or T is sa.QQ
    # (the whole result is admitted before a row of it is made)
    ff = None if plain else _sm._ffmat()
    if plain or not (ff._is_ff(T) or ff._nf_ring(T)):
        _sm._shape(height, width)
    else:
        ff._admit_size(T, height, width)
        if T is R and T is S and rows is None and below is None:
            M = _words(A, B, across, height, width, ff)
    if M is None:
        rows = A._rows if rows is None else rows
        below = B._rows if below is None else below
        if isinstance(B, _sm.Vector) and (S is sa.QQ or S is sa.ZZ):
            below = [[_sm._norm(x) for x in r] for r in below]
        if not plain:
            rows, below = _converted(rows, R, T, own_a), _converted(below, S, T, own_b)
        if across:
            rows = [[*r, *s] for r, s in zip(rows, below)]
        else:
            rows = [list(r) for r in rows]
            rows.extend(list(r) for r in below)
        M = _made(T, rows, height, width)
    if lines is not None:
        M._subdiv = lines
    return M


def _lines(A, B, across, m, a, vec):
    """The (row lines, column lines) of the join with a line between A and B:
    those along the join put together, those across it kept only when A and B
    have the same."""
    of = lambda M: getattr(M, "_subdiv", None) or ([], [])
    (r, c), (s, d) = of(A), ([], []) if vec else of(B)
    if across:
        return (list(r) if list(r) == list(s) else []), [*c, a, *(a + j for j in d)]
    return [*r, m, *(m + i for i in s)], (list(c) if list(c) == list(d) else [])
