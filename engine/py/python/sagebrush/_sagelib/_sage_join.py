# rewritten from public sources: the Sage reference manual, Matrices, "Base class for matrices, part 1",
# the entries augment and stack (prose and examples); printed answers of Sage 10.10
"""Matrices beside and below each other: A.augment(B) and A.stack(B).

The ring of the result is the parent of a + b for a in A's ring and b in B's,
for both methods alike; each entry is converted into it by itself.  Loaded at
the first join."""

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
        R = M._poly
        if R is not None:
            return R, M._rows, M.ncols(), False, True
        R = M._base
        if R is _sm._sa().SR and _sm._ffmat()._unrecorded(M):
            R = None
        return R, M._rows, M.ncols(), False, False
    if isinstance(M, _sm.Vector):
        R = M._ring if M._ring is not None else M.base_ring()
        e = list(list.__iter__(M))
        if R is _sm._sa().SR and _odd(e):
            R = None
    elif type(M).__name__ == "FFVector" and _sm._is_ffvector(M):
        R, e = M._base, list(M._e)
    elif getattr(M, "_is_vector", False) is True and getattr(M, "_vec", None):
        # (a vector of callable expressions)
        R, e = _sm._sa().SR, list(M)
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
_OVER_A_RING = frozenset(("PolynomialRing_", "PolynomialRing_nf_", "PolynomialRing_ff_", "PolynomialRingInexact", "MPolynomialRing_",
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
    return T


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
        poly, base = T, sa.SR
    M = _sm.Matrix.__new__(_sm.Matrix)
    M._base, M._poly, M._rows, M._nc = base, poly, _sm._one_arguments(rows) if T is sa.SR else rows, n
    M._subdiv, M._immutable = None, False
    return M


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
