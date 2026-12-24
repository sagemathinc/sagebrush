"""Linear algebra of matrices over SR, as Sage computes it (lane 4b).

Reached only from Matrix's SR branches in _sage_matrix (never imported at
the top of a module), so that Sage mode can load it lazily.  Sage's own
algorithms; the entries are never simplified (only the zero test's proof
stage reduces a copy, for the test):

- echelon form: classical Gauss-Jordan.  The pivot is the first entry at or
  below the current row that is nonzero (_nonzero: bool(e), then for an
  entry with a sine, cosine, sinh or cosh one trig_reduce proof stage;
  undecided counting as nonzero); its row is scaled by the pivot's inverse
  from the pivot column, swapped into place, and every other row with a
  nonzero entry in that column has -entry times the pivot row added;
- inverse: the echelon form of [A | I], ZeroDivisionError unless its left
  half is the identity;
- det: Sage's expansions for n <= 3 (along the first column); larger symbolic
  determinants (Sage's division-free algorithm) are not available yet.

Every workspace and output is admitted before it is built: _shape (the
entry cap) for each, then _sr_guard (at most _SR_MAX rows and columns in a
symbolic workspace), and the total size of the working expressions is
checked after each row operation (_SR_MAX_CHARS).
"""

from fractions import Fraction

from _sage_matrix import _ffmat, _other_ring, Matrix, FreeModule_, Vector, _shape, _sa, _norm, _bounded_list, _symbolic_entry

# the most rows or columns of a workspace the symbolic paths admit (the
# augmented width included: inverse admits n <= 8, its n x 2n workspace)
_SR_MAX = 16
# the most characters of engine strings a workspace may hold after a row
# operation (expression swell is not bounded by the number of operations)
_SR_MAX_CHARS = 4 << 20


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


def _size_check(rows):
    """The working rows after a row operation: refused past _SR_MAX_CHARS."""
    n = sum(_chars(x) for r in rows for x in r)
    if n > _SR_MAX_CHARS:
        raise _memory_error("The entries of a symbolic elimination", n, _SR_MAX_CHARS)


def _sr(x):
    return _sa().SR(x)


def _entry(x):
    """x in SR; an algebraic number that SR doesn't take as it is.

    TESTS::

        sage: s = AA(3).sqrt(); A = matrix(SR, [[s, 0], [3, s]]); (A + matrix(RR, [[0, 1], [0, 0]])).det(), A.rank()
        (0.000000000000000, 2)
    """
    return _symbolic_entry(x)


_sage_sr = _entry


# (enclosures and algebraic numbers, taken as they are; an infinity is an Expression)
_ENCLOSING = "RealIntervalField_"
_KEPT = ("AlgebraicNumber", "AlgebraicReal", "RealIntervalElement", "ComplexIntervalElement", "RealBall", "ComplexBall")


def _characteristic(R):
    """The characteristic of the ring R (0 for one that has none to tell)."""
    f = getattr(R, "characteristic", None)
    try:
        return f() if f is not None else 0
    except (NotImplementedError, TypeError, ArithmeticError):
        return 0


def _scalar(c, M, op, left=False):
    """The scalar c in SR, for M*c, M/c or M + c (c*M, ... if left) with a
    vector or matrix M over SR; an integer, a rational and what is no element
    of a ring as they are.  TypeError for a ring that has no map to SR.

    EXAMPLES::

        sage: v = vector(SR, [x, 2]); t = QQ['t'].gen(); v/3, v*RR(1/2), v/t, (1/t)*v
        ((1/3*x, 2/3), (0.500000000000000*x, 1.00000000000000), (x/t, 2/t), (x/t, 2/t))
        sage: v*GF(5)(2)
        Traceback (most recent call last):
        ...
        TypeError: positive characteristic not allowed in symbolic computations
        sage: QQ[['t']].gen()*v
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for *: 'Power Series Ring in t over Rational Field' and 'Vector space of dimension 2 over Symbolic Ring'
        sage: matrix(SR, [[x, 1], [2, 3]]) + t
        [t + x     1]
        [    2 t + 3]
    """
    if type(c).__name__ == "Expression":
        return c
    if isinstance(c, bool):
        return int(c)
    if type(c) is float or type(c) is complex:
        return _sr(c)
    P = getattr(c, "parent", None)
    if not callable(P) or isinstance(c, (int, Fraction, list, Matrix)) or type(c).__name__ in _KEPT or not hasattr(P(), "characteristic"):
        return c
    P = P()
    if type(c).__name__ == "Series":
        a, b = (P, M.parent()) if left else (M.parent(), P)
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, a, b))
    if _characteristic(P):
        raise TypeError("positive characteristic not allowed in symbolic computations")
    return _symbolic_entry(c)


# ------------------------------------------------------------------ vectors that remember their ring
#
# vector(R, entries) for polynomials, fractions and enclosures keeps R in _ring and its entries in R. Such a vector
# meets another vector, a matrix or a scalar in the ring where the two rings meet (_meet); where they have none the
# result is a TypeError, constant entries or not. Where the meeting isn't modelled the entries meet one by one.

_POLY_KINDS = ("_TowerPolynomial", "MPolynomial", "FractionFieldElement", "MFraction")


def _polylike(x):
    """Whether x is a polynomial or a fraction of polynomials."""
    kind = type(x).__name__
    return kind in _POLY_KINDS or kind.startswith("Polynomial")


def _plain(x):
    """x, a rational number of denominator 1 as an int (a number in a precision stays one, unlike by _norm)."""
    return _norm(x) if isinstance(x, (int, Fraction)) else x


def _over(a, b):
    """a/b for numbers a and b, a rational number for two of ZZ or QQ and a number in b's precision for one of those."""
    q = _sa().QQ(a) / b if isinstance(a, (int, Fraction)) else a / b
    return _norm(q) if isinstance(b, (int, Fraction)) and isinstance(q, Fraction) else q


def _constant(x):
    """x as a number of its coefficient ring when it is a constant polynomial or fraction, or an interval of
    one rational number; else x.

    EXAMPLES::

        sage: from _sage_matrix_sr import _constant
        sage: [_constant(c) for c in (GF(5)['t'](7), ZZ['t'](3)/2, RIF(2), RIF(1/3), QQ['t'].gen())]
        [2, 3/2, 2, 0.3333333333333334?, t]
    """
    if isinstance(x, (int, Fraction)):
        return x
    kind = type(x).__name__
    if kind == "RealIntervalElement":
        a, b = x.endpoints()
        if a == b and a.is_finite() if hasattr(a, "is_finite") else a == b and abs(a) != float("inf"):
            return _norm(_sa().QQ(a.exact_rational() if hasattr(a, "exact_rational") else a))
        return x
    if kind == "MPolynomial":
        return _constant(x.constant_coefficient()) if x.degree() <= 0 else x
    if kind in ("FractionFieldElement", "MFraction"):
        a, b = _constant(x._num), _constant(x._den)
        return x if _polylike(a) or _polylike(b) else _over(a, b)
    if _polylike(x):
        return _constant(x[0]) if x.degree() <= 0 else x
    return x


def _demoted(v):
    """The vector v of enclosures with those of one rational number as that number."""
    old = list(list.__iter__(v))
    new = [_constant(x) for x in old]
    return v if all(a is b for a, b in zip(old, new)) else _sa().vector(new)


def _both_demoted(u, v):
    """The vectors u and v for one more try with the numbers in them, where one is of enclosures and their rings'
    meeting isn't modelled; u and v themselves for other rings."""
    R, S = _ring_of(u), _ring_of(v)
    closed = [type(P).__name__ == _ENCLOSING for P in (R, S)]
    if not any(closed) or _characteristic(R) or _characteristic(S):
        return u, v
    return tuple(_sa().vector([_constant(x) for x in w]) if _tracked(w) and not c else _demoted(w) if c else w
                 for w, c in zip((u, v), closed))


def _tracked(v):
    """Whether v is a vector that remembers a ring other than ZZ, QQ and SR."""
    return type(v) is Vector and _other_ring(v._ring)


def _ring_of(v):
    """The base ring of the vector v; for one of polynomials that remembers none, where its entries meet."""
    if type(v) is not Vector or v._ring is not None:
        return v.base_ring()
    return _common_ring(v) or _sa().SR


def _common_ring(entries):
    """The ring where the rings of the entries meet, None when there is none or an entry is no scalar."""
    P = _sa().ZZ
    for x in entries:
        S = _ffmat()._scalar_parent(x)
        if S is not P:
            try:
                P = None if S is None else _meet(P, S)
            except NotImplementedError:
                return None
            if P is None:
                return None
    return P


def _parts(R):
    """(whether R is a field of fractions, the ring of polynomials, its variables' names, its coefficients) for a
    ring of polynomials or fractions; (False, R, (), None) for any other ring."""
    frac = type(R).__name__ == "_FractionField"
    A = R.ring() if frac else R
    if type(A).__name__ == "MPolynomialRing_":
        return frac, A, tuple(A._names), A.base_ring()
    if type(A).__name__ == "PolynomialRingInexact" or _ffmat()._poly_ring(A):
        return frac, A, (A.variable_name(),), A.base_ring()
    return False, R, (), None


def _names(R):
    """The names of the variables of R and of its coefficients' rings."""
    out = []
    while True:
        _, _, names, base = _parts(R)
        if not names:
            return out
        out += names
        R = base


def _root(R):
    """The ring of numbers (or SR) under the polynomial ring R."""
    while _parts(R)[2]:
        R = _parts(R)[3]
    return R


def _fractions(A):
    """The field of fractions of the ring A of polynomials, None when it has none."""
    try:
        return A.fraction_field()
    except TypeError:
        if _characteristic(A):
            return None
        raise NotImplementedError("the fractions of %s are not available in sagebrush yet" % (A,)) from None


def _over_names(A, B):
    """The ring of polynomials over B in the variables of A."""
    names = _parts(A)[2]
    if not hasattr(type(B), "__getitem__"):
        raise NotImplementedError("polynomials over %s are not available in sagebrush yet" % (B,))
    return B[names[0]] if len(names) == 1 and type(A).__name__ != "MPolynomialRing_" else B[",".join(names)]


def _meet(R, S, action=False, empty=False):
    """The ring where the rings R and S meet, or None when there is none; NotImplementedError when it isn't known.
    action: for a matrix on a vector and outer products, which Sage takes further than sums; "scalar" for a scalar on
    a vector over R, further still. empty: for vectors without entries, whose rings Sage lets meet in SR in every characteristic.

    EXAMPLES::

        sage: from _sage_matrix_sr import _meet
        sage: [_meet(R, S) for R, S in ((GF(5), ZZ['t']), (QQ['t'], SR), (GF(5), SR), (RIF, QQ), (QQ['t'], GF(5)))]
        [Univariate Polynomial Ring in t over Finite Field of size 5, Symbolic Ring, None, Real Interval Field with 53 bits of precision, None]
        sage: _meet(QQ['t'], SR['s']), _meet(SR['s'], SR['x']), _meet(ZZ['t'], QQ['u']), _meet(ZZ['u'], QQ['u,v'])
        (Univariate Polynomial Ring in s over Symbolic Ring, None, None, Multivariate Polynomial Ring in u, v over Rational Field)
        sage: _meet(Frac(QQ['t']), QQ['t']['w'])
        Univariate Polynomial Ring in w over Fraction Field of Univariate Polynomial Ring in t over Rational Field
        sage: _meet(QQ['x,y'], ZZ['y,z']), _meet(ZZ['y,z'], Frac(QQ['x,y']))
        (Multivariate Polynomial Ring in x, y, z over Rational Field, Univariate Polynomial Ring in z over Fraction Field of Multivariate Polynomial Ring in x, y over Rational Field)
        sage: _meet(QQ['x']['y'], QQ['x,y']), _meet(QQ['x']['y'], QQ['y,x'])
        (Multivariate Polynomial Ring in x, y over Rational Field, None)
        sage: _meet(QQ['t'], GF(5), action="scalar")
        Univariate Polynomial Ring in t over Finite Field of size 5
    """
    if R is S or R == S:
        return R
    sr, sa = _sa().SR, _sa()
    if any(type(A).__name__ == "SeriesRing_" for A in (R, S)):
        if R is sr or S is sr:
            return None
        raise NotImplementedError("vectors over %s and %s are not available together in sagebrush yet" % (R, S))
    (f, A, a, B), (g, C, c, D) = _parts(R), _parts(S)
    if not a and not c:
        return _meet_numbers(R, S, action, empty)
    r, s = _root(R), _root(S)
    if _never(r, s, action):
        return None
    if r is sr or s is sr:
        if not empty and (_characteristic(r) or _characteristic(s)):
            return None
        if r is not sr or s is not sr:
            # (an expression is a constant of SR['t'], and so is a polynomial over other numbers: QQ['t'] goes through SR,
            # where its t is the variable t and not SR['t']'s generator)
            return R if r is sr else S
        if not a or not c:
            return S if c else R
    if not c:
        R, S, f, A, a, B, g, C, c, D, r, s = S, R, g, C, c, D, f, A, a, B, s, r
        swapped = True
    else:
        swapped = False
    if not a:
        # (numbers R beside polynomials S)
        ring_class = _ffmat()._ring_class
        if (not action or action == "scalar" and not swapped) and ring_class(R) == "AA":
            return None
        if g and R is sa.QQ and s is not R:
            if s is sa.ZZ:
                return _fractions(_over_names(C, _meet(D, R))) if action == "scalar" and not swapped else S
            if ring_class(s) == "mod" and _prime(s):
                return S  # (QQ maps into a field of fractions)
        if action == "scalar" and not swapped and R is sa.QQ and _characteristic(s):
            R = sa.ZZ
        elif action == "scalar" and swapped and s is sa.QQ and _characteristic(R):
            return _meet(_with_root(S, sa.ZZ), R)
        P = _meet(R, D, bool(action))
        if P is None:
            return None
        P = _over_names(C, P)
        return _fractions(P) if g else P
    if swapped:
        R, S, f, A, a, B, g, C, c, D, r, s = S, R, g, C, c, D, f, A, a, B, s, r
    if action == "scalar" and r is sa.QQ and _characteristic(s):
        if not _prime(s) or set(a) == set(c) and a != c:
            return None
        return _meet(_with_root(R, sa.ZZ), S)
    for (h, X, x, Y), k, T in (((f, A, a, B), g, S), ((g, C, c, D), f, R)):
        names = _tower_names(T)
        if names and type(X).__name__ == "MPolynomialRing_" and not _names(Y) and tuple(x[:len(names)]) == names:
            P = _meet(Y, _root(T))
            return None if P is None else _fractions(_over_names(X, P)) if h or k else _over_names(X, P)
        rest = [n for n in x if n not in _names(T)]
        if k and 0 < len(rest) < len(x) and not _names(Y) and (not h or T is R and not set(_names(T)) <= set(x)):
            # (ZZ['y,z'] beside the fractions of QQ['x,y']: polynomials in z over those)
            P = _meet(Y, T)
            return None if P is None else _fractions(P[",".join(rest)]) if h else P[",".join(rest)]
    if set(a) == set(c) or set(c) < set(a) or set(a) < set(c):
        big, P = (A, _meet(B, D)) if len(a) >= len(c) else (C, _meet(B, D))
        if P is None or _names(P) and set(_names(P)) & set(_parts(big)[2]):
            return None
        P = _over_names(big, P)
        return _fractions(P) if f or g else P
    if not f and not g:
        # (QQ['x,y'] and ZZ['y,z'] meet in QQ['x,y,z'], where the end of one's variables starts the other's)
        for x, z in ((a, c), (c, a)):
            for k in range(min(len(x), len(z)) - 1, 0, -1):
                if x[-k:] == z[:k] and not set(x) & set(z[k:]):
                    P = _meet(B, D)
                    return None if P is None or set(_names(P)) & set(x + z) else P[",".join(x + z[k:])]
    for (h, X, x, Y), k, T in (((f, A, a, B), g, S), ((g, C, c, D), f, R)):
        # (T beside the coefficients of X: QQ['t'] beside QQ['t']['w'])
        if set(_names(T)) <= set(_names(Y)):
            if h:
                P = _meet(X, _parts(T)[1])
                return None if P is None else _fractions(P)
            P = _meet(Y, T)
            return None if P is None else _over_names(X, P)
    return None


def _never(r, s, action):
    """Whether the numbers r and s, one a field of enclosures, meet in no ring: mod n, and with numbers in a precision,
    but for an enclosure as a scalar on a vector of those."""
    if type(s).__name__ == _ENCLOSING and type(r).__name__ != _ENCLOSING:
        return _characteristic(r) != 0 or action != "scalar" and _ffmat()._ring_class(r) == "num"
    return type(r).__name__ == _ENCLOSING and type(s).__name__ != _ENCLOSING and (_characteristic(s) != 0 or _ffmat()._ring_class(s) == "num")


def _prime(R):
    f = getattr(R, "is_field", None)
    return f is not None and bool(f())


def _with_root(R, Z):
    """The ring R of polynomials or fractions over the numbers Z in the place of its own."""
    f, A, names, B = _parts(R)
    if not names:
        return Z
    P = _over_names(A, _with_root(B, Z))
    return P.fraction_field() if f else P


def _meet_numbers(R, S, action, empty):
    """_meet for rings that aren't of polynomials."""
    sr, ff = _sa().SR, _ffmat()
    if not action and _ENCLOSING not in (type(R).__name__, type(S).__name__) and (ff._ring_class(R) == "AA" and ff._ring_class(S) is None or ff._ring_class(S) == "AA" and ff._ring_class(R) is None):
        return None
    if R is sr or S is sr:
        T = S if R is sr else R
        return None if _characteristic(T) and not empty else sr
    if action == "scalar" and R is _sa().QQ and ff._ring_class(S) == "mod":
        return S  # (a vector over QQ times an element of GF(5): its entries converted)
    if _never(R, S, action):
        return None
    if type(S).__name__ == _ENCLOSING:
        R, S = S, R
    if type(R).__name__ == _ENCLOSING and hasattr(S, "_real_embedding"):
        return R if S._emb is not None and S._real_embedding() else None
    try:
        P = ff._meet_ring(R, S)
    except (TypeError, AttributeError):
        P = None
    except NotImplementedError:
        if type(R).__name__ != _ENCLOSING:
            raise
        P = None
    if P is None and any(ff._ring_class(A) is None or ff._ring_class(A) == "rel" for A in (R, S)):
        # (enclosures, towers of number fields: where 1 or a generator of one and of the other add)
        try:
            a, b = [A.gen() if hasattr(A, "variable_name") else A(1) for A in (R, S)]
            P = (b + a if ff._ring_class(R) is not None else a + b).parent()
        except (TypeError, ValueError, AttributeError, NotImplementedError):
            return None
        if P is sr:
            return None
    return P


def _into(P, x):
    """The element x of a ring that meets P in P, there.

    EXAMPLES::

        sage: from _sage_matrix_sr import _into
        sage: X = SR['x'].gen(); [(b, b == X) for b in [_into(SR['x'], a) for a in (x, X, QQ['x'].gen(), QQ['t'].gen()/2)]]
        [(x, False), (x, True), (x, False), (1/2*t, False)]
        sage: _into(Frac(QQ['t']['w']), 1/ZZ['t'].gen())
        1/t
    """
    sr = _sa().SR
    S = _ffmat()._scalar_parent(x)
    if S is P or S == P:
        return x
    if P is sr:
        return _symbolic_entry(_constant(x))
    f, A, names, B = _parts(P)
    if not names:
        if type(P).__name__ == _ENCLOSING and hasattr(getattr(x, "_K", None), "_real_embedding"):
            x = _sa().AA(x)
        return P(_constant(x) if _polylike(x) else x)
    g, C, c, D = _parts(S)
    if c and (_root(P) is not sr or _root(S) is sr):
        if not f and not set(c) & set(names):
            return A(_into(B, x))
        if g:
            n, d = _into(A, x._num), _into(A, x._den)
            if _ffmat()._ring_class(_root(P)) == "num" and not _polylike(_constant(d)):
                return P(n * _into(A, 1 / _root(P)(_constant(d))))  # (nothing cancels a number in a precision)
            return P(n) / P(d)
        if f:
            return P(_into(A, x))
        gens = _generators(A, set(c) <= set(names))
        coefficient = (lambda k: _into(A, _coefficient(D, k))) if _names(D) else lambda k: A(_into(B, _coefficient(D, k)))
        out = A(0)
        if type(x).__name__ == "MPolynomial":
            for e, k in x._d.items():
                term = coefficient(k)
                for n, i in zip(c, e):
                    if i:
                        term = term * gens[n] ** int(i)
                out = out + term
            return out
        for k in reversed(x.list()):
            out = out * gens[c[0]] + coefficient(k)
        return out
    if f and S is _sa().QQ and _root(P) is _sa().ZZ:
        q = Fraction(x) if isinstance(x, (int, Fraction)) else Fraction(int(x.numerator), int(x.denominator))
        return P(_into(A, q.numerator)) / P(_into(A, q.denominator))
    y = _into(B, _symbolic_entry(_constant(x)) if _root(P) is sr else x)
    return P(A(y)) if f else A(y)


def _generators(R, own=False):
    """The variables of the ring R and of its coefficients (own: not of those), {name: element of R}."""
    f, A, names, B = _parts(R)
    out = {n: A(x) for n, x in _generators(B).items()} if not own and _names(B) else {}
    out.update(zip(names, A.gens() if type(A).__name__ == "MPolynomialRing_" else [A.gen()]))
    return {n: R(x) for n, x in out.items()} if f else out


def _tower_names(R):
    """The names of the variables of a ring of polynomials over polynomials, the innermost first: QQ['x']['y'] is
    QQ['x,y'] to Sage beside that ring. None for another ring, and one over fractions."""
    _, _, names, B = _parts(R)
    if not _parts(B)[2] if B is not None else True:
        return None
    while B is not None and _parts(B)[2]:
        if _parts(B)[0]:
            return None
        names, B = tuple(_parts(B)[2]) + tuple(names), _parts(B)[3]
    return names


def _coefficient(D, k):
    """The coefficient k of a polynomial over D as an element of D (integers and rational numbers as they are)."""
    return k if isinstance(k, (int, Fraction)) or hasattr(k, "parent") else D(k)


def _converted(P, xs):
    """The entries xs in the ring P."""
    return [_into(P, x) for x in xs]


def _in_ring(P, entries):
    """The vector over P with the entries, elements of P."""
    sa = _sa()
    if P is sa.ZZ or P is sa.QQ:
        return sa.vector(P, entries)
    if P is sa.SR or _ffmat()._is_ff(P):
        return _ffmat()._over(P, entries)
    w = Vector(entries)
    w._ring = P
    return w


def _met(R, S, xs, ys, action=False):
    """(P, xs in P, ys in P) for the ring P where R and S meet, or None when there is none; NotImplementedError when
    it isn't known."""
    P = _meet(R, S, action, not len(xs) and not len(ys))
    if P is None:
        return None
    try:
        return P, _converted(P, xs), _converted(P, ys)
    except (TypeError, ValueError, AttributeError):
        return None


def _refused(op, P, Q):
    """Sage's TypeError for x op y with x in P and y in Q ("dot" and "cross" are products)."""
    return TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % ("*" if op in ("dot", "cross") else op, P, Q))


def _ring_op(u, v, op):
    """u op v for vectors u and v, one of them _tracked: "+", "-", "*" (the dot product), "dot" or "cross".

    EXAMPLES::

        sage: Rt = QQ['t']; t = Rt.gen(); v = vector(QQ, [1/2, 3]) + vector(ZZ['t'], [1, 2]); v, v.base_ring()
        ((3/2, 5), Univariate Polynomial Ring in t over Rational Field)
        sage: (vector(SR, [x, 2]) + vector(Rt, [t, 2])).base_ring()
        Symbolic Ring
        sage: vector(GF(5), [1, 2]) + vector(GF(5)['t'], [1, 4]), vector(Rt, [t, 2])*vector(RIF, [1, 3])
        ((2, 1), t + 6)
        sage: vector(GF(5), [1, 2]) + vector(Rt, [1, 2])
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: 'Vector space of dimension 2 over Finite Field of size 5' and 'Ambient free module of rank 2 over the principal ideal domain Univariate Polynomial Ring in t over Rational Field'
    """
    if op == "dot" and len(u) != len(v):
        raise ArithmeticError("degrees (%d and %d) must be the same" % (len(u), len(v)))
    if op == "cross" and not (len(u) == len(v) and len(u) in (3, 7)):
        raise TypeError("Cross product only defined for vectors of length three or seven, not (%d and %d)" % (len(u), len(v)))
    if len(u) != len(v):
        raise _refused(op, u.parent(), v.parent())
    R, S = _ring_of(u), _ring_of(v)
    if op == "dot":
        # (its products are of the entries: one mod p times a polynomial over QQ is one mod p)
        R, S = _reduced(R, S), _reduced(S, R)
    try:
        m = _met(R, S, u, v)
    except NotImplementedError:
        a, b = _both_demoted(u, v)
        if a is not u or b is not v:
            return (a.dot_product(b) if op == "dot" else a.cross_product(b) if op == "cross" else
                    a + b if op == "+" else a - b if op == "-" else a * b)
        m = None, list(u), list(v)
    if m is None:
        raise _refused(op, u.parent(), v.parent())
    P, a, b = m
    done = _in_ring if P is not None else lambda P, xs: Vector(_plain(x) for x in xs)
    if op == "+":
        return done(P, [x + y for x, y in zip(a, b)])
    if op == "-":
        return done(P, [x - y for x, y in zip(a, b)])
    if op == "cross":
        return done(P, _ffmat()._cross(a, b))
    return _dot(P, a, b)


def _reduced(R, S):
    """The ring R of polynomials over QQ, over ZZ for a ring S mod p with fewer variables; R itself for other rings."""
    f, _, names, _ = _parts(R)
    if f or not set(_parts(S)[2]) < set(names) or _root(R) is not _sa().QQ or not _characteristic(S) or not _prime(_root(S)):
        return R
    return _with_root(R, _sa().ZZ)


def _dot(P, a, b):
    """The sum of the products of the entries a and b, elements of P."""
    s, closed = None, type(P).__name__ == _ENCLOSING
    for x, y in zip(a, b):
        if closed or x and y:
            s = x * y if s is None else s + x * y
    return (0 if P is None else P(0)) if s is None else s


def _ring_eq(u, v):
    """u == v for vectors u and v, one of them _tracked: where their rings meet.

    EXAMPLES::

        sage: vector(GF(5), [1, 2]) == vector(GF(5)['t'], [1, 2]), vector(GF(5), [1, 2]) == vector(ZZ['t'], [6, 7])
        (True, True)
        sage: vector(QQ['t'], [1, 2]) == vector(GF(5), [1, 2]), vector([x, SR['x'].gen()]) == vector([x, x])
        (False, False)
    """
    if len(u) != len(v):
        return False
    try:
        m = _met(_ring_of(u), _ring_of(v), u, v)
    except NotImplementedError:
        a, b = _both_demoted(u, v)
        if a is not u or b is not v:
            return bool(a == b)
        m = None, u, v
    return m is not None and all(bool(x == y) for x, y in zip(m[1], m[2]))


def _inverse(c, S):
    """(1/c, its ring) for c in S: a rational number for an integer, a fraction for a polynomial. None when S has
    no fractions."""
    sa = _sa()
    if S is sa.ZZ or S is sa.QQ:
        return sa.QQ(1) / sa.QQ(c), sa.QQ
    f, A, names, B = _parts(S)
    if names:
        k = _constant(c)
        if not f and not _polylike(k) and (_root(S) is sa.SR or _root(S).is_field()):
            # (a constant's inverse is one: over fields nothing is left to reduce, and Sage's polynomials in several
            # variables stay in their ring)
            d = _into(A, _inverse(k, _root(S))[0])
            return (d, A) if type(A).__name__ == "MPolynomialRing_" else (_fractions(A)(d), _fractions(A))
        F = S if f else _fractions(A)
        return None if F is None else (1 / F(c), F)
    d = 1 / c
    return d, _ffmat()._scalar_parent(d) or S


def _meets_scalar(R, S):
    """Whether a vector over R times an element of S has a ring, or may have one (_meet)."""
    try:
        return _meet(R, S, "scalar") is not None
    except NotImplementedError:
        return True


def _ring_scaled(v, c, op):
    """v*c (op "*") or v/c (op "/", v times 1/c) for a vector v and a scalar c; None when c is no scalar, or where
    the meeting of the rings isn't known.

    EXAMPLES::

        sage: T.<t> = GF(5)[]; v = vector(T, [t, 2]); v*ZZ['t'].gen(), v/t, (v/GF(5)(2)).base_ring() is T
        ((t^2, 2*t), (1, 2/t), True)
        sage: vector(RIF, [1/3, 2])/3, vector(RIF, [1, 3])/x, RIF(1/2)*vector([1, 2])
        ((0.1111111111111111?, 0.6666666666666667?), (1/x, 3/x), (0.50000000000000000?, 1))
        sage: Z = ZZ['t']; (vector(Z, [2, 4])/2).base_ring(), (vector(Z, [2, 4])/Z(2)).base_ring()
        (Univariate Polynomial Ring in t over Rational Field, Fraction Field of Univariate Polynomial Ring in t over Integer Ring)
        sage: vector(QQ['t'], [1, 2])*GF(5)(3)
        (3, 1)
        sage: v/2
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for *: 'Ambient free module of rank 2 over the principal ideal domain Univariate Polynomial Ring in t over Finite Field of size 5' and 'Rational Field'
    """
    if isinstance(c, (list, Matrix)) or getattr(c, "_is_ffmatrix", False) or type(c).__name__ == "Series":
        return None
    S = _ffmat()._scalar_parent(c)
    if S is None or _polylike(c) and not _parts(S)[2] or type(S).__name__ != _ENCLOSING and not hasattr(S, "characteristic") and S is not _sa().SR:
        return None
    R = _ring_of(v)
    try:
        if op == "/":
            if not c:
                raise ZeroDivisionError("division by zero")
            m = _inverse(c, S) if _meets_scalar(R, S) else None
            if m is None:
                raise _refused(op, v.parent(), S)
            c, S = m
        m = _met(R, S, v, [c], "scalar")
    except NotImplementedError:
        if type(c) in (float, complex):
            raise
        if _tracked(v) and type(v._ring).__name__ == _ENCLOSING:
            w, d = _demoted(v), c
        else:
            w, d = v, _constant(c)
        if w is v and d is c or _characteristic(R):
            return None
        return w * d
    if m is None:
        raise _refused("*", v.parent(), S)
    P, a, (d,) = m
    return _in_ring(P, [x * d for x in a])


def _ring_quotient(u, v):
    """u/v for vectors: the number q with u == q*v, in the fractions of the ring where the two meet.

    EXAMPLES::

        sage: T = GF(5)['t']; w = T.gen(); vector(T, [1, 2])/vector(GF(5), [1, 2]), vector([2, 4])/vector([1, 2])
        (1, 2)
        sage: vector(T, [w, 2])/vector(GF(5), [1, 2])
        Traceback (most recent call last):
        ...
        ArithmeticError: vector is not in free module
    """
    R, S = _ring_of(u), _ring_of(v)
    if not any(v):
        raise ZeroDivisionError("division by zero vector")
    m = _met(R, S, u, v) if len(u) == len(v) and (_characteristic(S) or not _characteristic(R) or _parts(S)[2]) else None
    if m is None:
        if len(u) != len(v):
            raise ArithmeticError("vector is not in free module")
        raise _refused("/", u.parent(), v.parent())
    P, a, b = m
    k = next(i for i, y in enumerate(b) if y)
    if any(bool(x * b[k] != a[k] * y) for x, y in zip(a, b)):
        raise ArithmeticError("vector is not in free module")
    m = _inverse(b[k], P)
    if m is None:
        raise _refused("/", u.parent(), v.parent())
    q = _into(m[1], a[k]) * m[0]
    if _parts(R)[2] and S is not _sa().SR and not set(_names(R)) <= set(_names(S)):
        # (a number of the divisor's field, where it is one)
        F = _fractions(S) if _parts(S)[2] else _inverse(S(1), S)[1]
        try:
            d = F(_constant(q))
            if _into(m[1], d) == q:
                return d
        except (TypeError, ValueError, NotImplementedError):
            pass
    return q


def _ring_matvec(M, v, left):
    """M*v, or v*M when left, for a matrix M and a _tracked vector v, or a matrix of polynomials and any vector (None
    where the ring of its entries isn't known).

    EXAMPLES::

        sage: matrix(GF(5), [[1, 1], [1, 2]])*vector(GF(5)['t'], [1, 2]), vector(RIF, [1, 3])*matrix(QQbar, 2, 2, 1)
        ((3, 0), (1, 3))
    """
    def refused():
        return _refused("*", *((v.parent(), M.parent()) if left else (M.parent(), v.parent())))
    if len(v) != (M.nrows() if left else M.ncols()):
        raise refused()
    rows = [list(r) for r in (M.columns() if left else M.rows())]
    entries = [x for r in rows for x in r]
    R = _common_ring(entries) if _ffmat()._loose(M) else M.base_ring()
    if R is None:
        if not _tracked(v):
            return None
        raise refused()
    try:
        m = _met(R, _ring_of(v), entries, v, True)
    except NotImplementedError:
        w = _demoted(v) if _tracked(v) and type(v._ring).__name__ == _ENCLOSING else v
        if w is not v:
            return w * M if left else M * w
        m = None, entries, list(v)
    if m is None:
        raise refused()
    P, a, b = m
    n = len(b)
    out = [_dot(P, a[i * n:(i + 1) * n], b) for i in range(len(rows))]
    return _in_ring(P, out) if P is not None else Vector(_plain(x) for x in out)


def _evaluated(a, values):
    """The polynomial or fraction a with the values, {name: value}, for its variables; a itself without any of them."""
    if not _polylike(a):
        return a
    if hasattr(a, "_num"):
        n, d = _evaluated(a._num, values), _evaluated(a._den, values)
        return a if n is a._num and d is a._den else _over(n, d)
    R = a.parent()
    _, _, names, B = _parts(R)
    if type(a).__name__ == "MPolynomial":
        terms = [(e, _coefficient(B, k)) for e, k in a._d.items()]
        gens = R.gens()
    else:
        terms = [((i,), _coefficient(B, k)) for i, k in enumerate(a.list())]
        gens = [R.gen()]
    new = [_evaluated(k, values) for _, k in terms]
    if not any(n in values for n in names) and all(x is y for x, (_, y) in zip(new, terms)):
        return a
    out = 0
    for (e, _), k in zip(terms, new):
        for n, g, i in zip(names, gens, e):
            if i:
                k = k * values.get(n, g) ** int(i)
        out = out + k
    return out


def _ring_call(v, values, keep):
    """The _tracked vector v with the values for the variables, {name: value}: over its ring again (keep, for subs),
    or where the values lie.

    EXAMPLES::

        sage: T.<t> = GF(5)[]; v = vector(T, [t, 1]); v(t=2), v(t=2).base_ring(), v.subs(t=2).base_ring() is T
        ((2, 1), Finite Field of size 5, True)
        sage: R.<u, w> = QQ[]; vector(R, [u*w, 1/2])(u=3)
        (3*w, 1/2)
    """
    R = v._ring
    new = [_evaluated(a, values) for a in v]
    if not new and not keep:
        return _in_ring(_sa().ZZ, new)
    f, A, names, B = _parts(R)
    if keep:
        P = R
    elif type(A).__name__ == "MPolynomialRing_" and all(_common_ring([A(1), x]) == A for x in values.values()):
        P = A
    elif not set(names) <= set(values):
        P = R
    else:
        P = _inverse(B(1), B)[1] if f else B
    for x in new:
        S = _ffmat()._scalar_parent(x)
        P = None if S is None or P is None else _meet(P, S)
    return _sa().vector([_plain(x) for x in new]) if P is None else _in_ring(P, _converted(P, new))


def _to(R, x, mapped=False):
    """The entry x converted to the ring R, as an explicit conversion: a constant polynomial as its number, a residue
    lifted, an expression as a fraction of polynomials. mapped: for a map's value.

    EXAMPLES::

        sage: from _sage_matrix_sr import _to
        sage: _to(GF(5), GF(5)['t'](2)), _to(RR, QQ['t'](2)), _to(Frac(QQ['x']), (x + 1)/x), _to(QQ, SR(0.5))
        (2, 2.00000000000000, (x + 1)/x, 1/2)
        sage: a = _to(SR['s'], QQ['t']['w'].gen()); a, a.degree(), _to(QQ['t'], SR['t'].gen()/2), _to(GF(5)['t'], Frac(QQ['t'])(QQ['t'].gen()))
        (w, 0, 1/2*t, t)
    """
    if _polylike(x) and _parts(R)[2]:
        y = _recast(R, x)
        if y is not None:
            return y
    try:
        return R(x)
    except (TypeError, ValueError) as e:
        error = e
    if type(x).__name__ == "FractionFieldElement" and _characteristic(x.parent()) and (R is _sa().QQ or R is _sa().ZZ and not mapped):
        raise error  # (a fraction mod p isn't lifted)
    y = _constant(x)
    if type(x).__name__ == "Expression":
        f, A, names, _ = _parts(R)
        if names:
            if not f:
                raise error
            try:
                return R(A(x.numerator())) / R(A(x.denominator()))
            except (TypeError, ValueError, AttributeError):
                raise error from None
        y = x.pyobject() if x.is_numeric() and hasattr(x, "pyobject") else x
    elif hasattr(y, "lift") and _root(R) is not _sa().SR and _ffmat()._ring_class(_ffmat()._scalar_parent(y)) == "mod":
        y = y.lift()
    if y is x or _polylike(y):
        raise error
    return R(y)


def _recast(R, x):
    """The polynomial or fraction x converted to the ring R of such, where the ring itself has no answer or a wrong
    one: into a ring over SR as a constant, from one over SR by its coefficients; else None."""
    S, sr = x.parent(), _sa().SR
    if S is R or S == R:
        return None
    f, A, names, B = _parts(R)
    g, C, c, _ = _parts(S)
    if _root(R) is sr and _root(S) is not sr:
        return None if _characteristic(S) else _into(R, x)
    refused = TypeError("no conversion of %s in %s to %s" % (x, S, R))
    if g:
        if _characteristic(S) and not _characteristic(R):
            return None
        if not f and type(C).__name__ == "MPolynomialRing_" and set(c) != set(names):
            raise refused
        n, d = _to(A, x._num), _to(A, x._den)
        return R(n) / R(d) if f else n if d == 1 else None
    if _root(S) is not sr:
        return None
    if f:
        return R(_to(A, x))
    many = type(x).__name__ == "MPolynomial"
    terms = list(x._d.items()) if many else [((i,), k) for i, k in enumerate(x.list()) if k]
    used = {n for e, _ in terms for n, i in zip(c, e) if i}
    gens = list(A.gens()) if type(A).__name__ == "MPolynomialRing_" else [A.gen()]
    if set(c) != set(names) and len(c) == len(names) and many == (type(A).__name__ == "MPolynomialRing_"):
        place = dict(zip(c, gens))  # (the other names' variables in their order)
    elif used <= set(names):
        place = dict(zip(names, gens))
    else:
        raise refused
    out = A(0)
    for e, k in terms:
        term = A(_to(B, k))
        for n, i in zip(c, e):
            if i:
                term = term * place[n] ** int(i)
        out = out + term
    return out


def _mapped(v, phi, R):
    """v.apply_map(phi, R) for a vector v with entries: over R, or where the values meet."""
    sa = _sa()
    if callable(getattr(phi, "characteristic", None)) and R is None:
        return sa.vector(phi, [_to(phi, a, True) for a in v] if v._ring is not None else v)  # (phi is a ring)
    e = [phi(a) for a in v]
    if R is not None:
        return sa.vector(R, e)
    P = _common_ring(e)
    return sa.vector(e) if P is None else _in_ring(P, _converted(P, e))


def _entry_in_SR(x, inferred):
    """x as an entry of a vector over SR; TypeError for one that has no map
    to SR (inferred: the ring wasn't given).

    EXAMPLES::

        sage: v = vector([x, 2, RR(1/2), 1/QQ['t'].gen()]); v, v[1].parent()
        ((x, 2, 0.500000000000000, 1/t), Symbolic Ring)
        sage: vector([x, GF(5)(1)])
        Traceback (most recent call last):
        ...
        TypeError: unable to find a common ring for all elements
        sage: vector(SR, [x, GF(5)(1)])
        Traceback (most recent call last):
        ...
        TypeError: positive characteristic not allowed in symbolic computations
    """
    P = getattr(x, "parent", None)
    if type(x).__name__ in _KEPT:
        return _symbolic_entry(x)
    if callable(P) and not isinstance(x, (int, Fraction)) and type(x).__name__ != "Expression":
        if type(x).__name__ == "Series" and inferred or type(x).__name__ != "Series" and _characteristic(P()):
            raise TypeError("unable to find a common ring for all elements" if inferred else "positive characteristic not allowed in symbolic computations")
    return _symbolic_entry(x)


def _vector_n(v, prec, digits):
    """v.n() for a vector v over ZZ, QQ or SR: over the real or complex field of its values.

    EXAMPLES::

        sage: v = vector(SR, [1, sqrt(2)]).n(); v, v.base_ring()
        ((1.00000000000000, 1.41421356237310), Real Field with 53 bits of precision)
        sage: vector([x, 2]).n()
        Traceback (most recent call last):
        ...
        TypeError: cannot evaluate symbolic expression numerically
    """
    sa = _sa()
    e = [sa.n(_constant(a), prec=prec, digits=digits) for a in v]
    if any(type(a).__name__ == "Expression" for a in e):
        raise TypeError("cannot evaluate symbolic expression numerically")
    if not e:
        return sa.vector(sa.ZZ, [])
    fields = [a.parent() for a in e]
    return sa.vector(next((F for F in fields if "Complex" in str(F)), fields[0]), e)


# the functions the zero-proof stage can rewrite
_WAVES = ("sin", "cos", "sinh", "cosh")


def _has_wave(s):
    """Whether the engine encoding s has a sine, cosine, sinh or cosh node.
    A structural scan of the encoding (engine/sym/src/api.rs enc): s<len>:name
    (a symbol), F<len>:name (a function; a user function's name is @name) and
    D<len>:name (a derivative) carry a name payload of len UTF-8 BYTES, which
    is skipped whole, so no part of a name is read as a tag (a function named
    F3:sin1{ is F9:@F3:sin1{); every other token (numbers, floats in hex,
    constants, relations, A, M, P, braces) has none of the letters s, F, D.
    One pass over s, every node at any depth, copying nothing but a name of
    at most 4 characters to compare."""
    i, n = 0, len(s)
    while i < n:
        c = s[i]
        if c == "s" or c == "F" or c == "D":
            j = i + 1
            while j < n and "0" <= s[j] <= "9":
                j += 1
            if j > i + 1 and j < n and s[j] == ":":
                need, k = int(s[i + 1:j]), j + 1
                while need > 0 and k < n:
                    o = ord(s[k])
                    need -= 1 if o < 0x80 else 2 if o < 0x800 else 3 if o < 0x10000 else 4
                    k += 1
                if c == "F" and k - j - 1 <= 4 and s[j + 1:k] in _WAVES:
                    return True
                i = k
                continue
        i += 1
    return False


def _reduce_trig(x):
    """The zero-proof stage's one call (the engine's reduce_trig, which
    refuses floating arguments and products past 1024 projected terms with
    NotImplementedError, before expanding)."""
    return x.trig_reduce()


def _nonzero(e):
    """Sage's pivot test: nonzero unless it can be shown zero (Sage's shows
    sin(2*x) - 2*sin(x)*cos(x) zero: the counted oracle, out6 lines 93-94).

    First bool(e), the engine's zero test.  For an entry with a sine,
    cosine, sinh or cosh (detected structurally), one optional proof stage:
    bool(e.trig_reduce()), whose input is admitted and whose result is
    checked against _SR_MAX_CHARS before it is tested.  The entry itself is
    never changed.  Only the reducer's NotImplementedError is undecided,
    so nonzero (as in Sage); any other error propagates.  This bounds the
    size of what is tested, not the time or peak memory of the reduction:
    no such bound is claimed."""
    if not bool(e):
        return False
    s = getattr(e, "_s", None)
    if s is None or not _has_wave(s):
        return True
    if len(s) > _SR_MAX_CHARS:
        raise _memory_error("An entry to reduce", len(s), _SR_MAX_CHARS)
    try:
        r = _reduce_trig(e)
    except NotImplementedError:
        return True
    n = _chars(r)
    if n > _SR_MAX_CHARS:
        raise _memory_error("A reduced entry", n, _SR_MAX_CHARS)
    return bool(r)


def _identity_rows(n):
    return [[1 if i == j else 0 for j in range(n)] for i in range(n)]


def _echelon(rows, ncols):
    """Sage's classical Gauss-Jordan on a copy of rows (r x ncols, already
    admitted): (the reduced rows, the pivot columns)."""
    A = [list(r) for r in rows]
    nr = len(A)
    pivots = []
    start = 0
    for c in range(ncols):
        for r in range(start, nr):
            if _nonzero(A[r][c]):
                pivots.append(c)
                inv = 1 / _entry(A[r][c])
                A[r] = A[r][:c] + [_norm(x * inv) for x in A[r][c:]]
                A[r], A[start] = A[start], A[r]
                _size_check(A)
                for i in range(nr):
                    if i != start and _nonzero(A[i][c]):
                        mb = -A[i][c]
                        A[i] = A[i][:c] + [_norm(x + mb * y) for x, y in zip(A[i][c:], A[start][c:])]
                        _size_check(A)
                start += 1
                break
    return A, pivots


def _sr_matrix(rows, ncols):
    return Matrix(_sa().SR, rows, ncols)


# ---- the Matrix methods' SR paths

def echelon_form(a):
    """The reduced echelon form (Sage's classical Gauss-Jordan).

    EXAMPLES::

        sage: matrix([[x, 1], [x^2, x]]).echelon_form()
        [  1 1/x]
        [  0   0]
    """
    r, w = _shape(a.nrows(), a.ncols())
    _sr_guard(r, w)
    E = _sr_matrix(_echelon(a._rows, w)[0], w)
    E.set_immutable()   # (as Sage's: a change needs a copy)
    return E


def pivots(a):
    r, w = _shape(a.nrows(), a.ncols())
    _sr_guard(r, w)
    return tuple(_echelon(a._rows, w)[1])


def rank(a):
    """The number of pivots.

    EXAMPLES::

        sage: var('y')
        y
        sage: matrix([[x, 1], [1, y]]).rank(), matrix([[x, 1], [x^2, x]]).rank()
        (2, 1)
    """
    return len(pivots(a))


def det(a):
    """Sage's expansion (n <= 3).

    EXAMPLES::

        sage: var('a b y')
        (a, b, y)
        sage: matrix([[x, 1], [1, y]]).det(), matrix([[a, b], [b, a]]).det()
        (x*y - 1, a^2 - b^2)
        sage: matrix(SR, [[sqrt(2), 1], [1, sqrt(2)]]).det()
        1
    """
    from _sage_ffmat import _loose
    # (polynomials and elements of a tower stay what they are)
    _sr = (lambda t: t) if _loose(a) else _sage_sr
    n = a.nrows()
    if n >= 4:
        raise NotImplementedError("the determinant of a symbolic matrix larger than 3 x 3 is not available in sagebrush yet")
    g = a._rows
    if n == 0:
        return _sr(1)
    if n == 1:
        return _sr(g[0][0])
    if n == 2:
        return _sr(g[0][0] * g[1][1] - g[1][0] * g[0][1])
    # (along the first column, Sage's formula: the counted oracle, out6 line 10)
    return _sr(g[0][0] * (g[1][1] * g[2][2] - g[1][2] * g[2][1])
               - g[1][0] * (g[0][1] * g[2][2] - g[0][2] * g[2][1])
               + g[2][0] * (g[0][1] * g[1][2] - g[0][2] * g[1][1]))


def inverse(a):
    """The echelon form of [A | I]'s right half.

    EXAMPLES::

        sage: matrix(SR, [[1, 2], [3, 4]]).inverse()
        [  -2    1]
        [ 3/2 -1/2]
        sage: matrix(SR, [[sqrt(2), 1], [1, sqrt(2)]]).inverse()
        [sqrt(2)      -1]
        [     -1 sqrt(2)]
        sage: matrix([[x, 1], [x^2, x]]).inverse()
        Traceback (most recent call last):
        ...
        ZeroDivisionError: input matrix must be nonsingular
    """
    n = a.nrows()
    _shape(n, 2 * n)
    _sr_guard(n, 2 * n)
    I = _identity_rows(n)
    E, _ = _echelon([list(r) + i for r, i in zip(a._rows, I)], 2 * n)
    if any(bool(E[i][j] != (1 if i == j else 0)) for i in range(n) for j in range(n)):
        raise ZeroDivisionError("input matrix must be nonsingular")
    return _sr_matrix([row[n:] for row in E], n)


def solve_right(a, B, check=True):
    """X with a X = B (B a matrix or a vector): Sage's particular solution
    (free variables zero); no solution is a ValueError, or with check=False
    the solution of a's first independent rows."""
    is_vec = not isinstance(B, Matrix)
    m, n = a.nrows(), a.ncols()
    if is_vec:
        b = _bounded_list(B, m)
        if len(b) != m:
            raise ValueError("number of rows of self must equal number of rows of right-hand side")
        Brows, k = [[x] for x in b], 1
    else:
        if B.nrows() != m:
            raise ValueError("number of rows of self must equal number of rows of right-hand side")
        Brows, k = B._rows, B.ncols()
    _shape(m, n + k)
    _shape(n, k)
    _sr_guard(m, n + k)
    aug = [list(r) + list(s) for r, s in zip(a._rows, Brows)]
    E, piv = _echelon(aug, n + k)
    if any(p >= n for p in piv):
        if check:
            raise ValueError("matrix equation has no solutions")
        keep = _echelon([list(c) for c in zip(*a._rows)], m)[1] if n else []
        E, piv = _echelon([aug[i] for i in keep], n + k) if keep else ([], [])
    X = [[0] * k for _ in range(n)]
    for i, p in enumerate(piv):
        X[p] = E[i][n:]
    if is_vec:
        v = Vector(_entry(r[0]) for r in X)
        v._ring = _sa().SR
        return v
    return _sr_matrix(X, k)


def right_kernel(a):
    """{v : a v = 0}, with Sage's echelon basis.

    EXAMPLES::

        sage: matrix([[x, x^2], [1, x]]).right_kernel()
        Vector space of degree 2 and dimension 1 over Symbolic Ring
        Basis matrix:
        [   1 -1/x]
    """
    m, n = a.nrows(), a.ncols()
    SR = _sa().SR
    if n == 0:
        return FreeModule_(SR, 0, [])
    _shape(n, n)
    if m == 0:
        # (no elimination: the identity basis, admitted by _shape alone)
        return FreeModule_(SR, n, _identity_rows(n))
    _sr_guard(m, n)
    E, piv = _echelon(a._rows, n)
    free = [j for j in range(n) if j not in piv]
    basis = []
    for f in free:
        v = [0] * n
        v[f] = 1
        for i, p in enumerate(piv):
            v[p] = _norm(-E[i][f])
        basis.append(v)
    if not basis:
        return FreeModule_(SR, n, [])
    B, _ = _echelon(basis, n)
    return FreeModule_(SR, n, [r for r in B if any(_nonzero(x) for x in r)])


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


def left_kernel(a):
    """{v : v a = 0} (kernel() is this, as in Sage)."""
    m, n = a.nrows(), a.ncols()
    if m == 0:
        return FreeModule_(_sa().SR, 0, [])
    _shape(m, m)
    return right_kernel(Matrix(_sa().SR, a._raw_columns(), m))


def adjugate(a):
    n = a.nrows()
    _shape(n, n)
    if n >= 5:
        raise NotImplementedError("the adjugate of a symbolic matrix larger than 4 x 4 is not available in sagebrush yet")
    if n == 0:
        # (Sage's adjugate of a 0 x 0 matrix is a TypeError: the counted oracle, out6 line 82)
        raise TypeError("the adjugate of a 0 x 0 matrix is not defined")
    if n == 1:
        return _sr_matrix([[1]], 1)
    g = a._rows
    out = [[None] * n for _ in range(n)]
    for i in range(n):
        for j in range(n):
            minor = [[g[r][c] for c in range(n) if c != i] for r in range(n) if r != j]
            out[i][j] = _norm((-1) ** (i + j) * det(Matrix(_sa().SR, minor, n - 1)))
    return _sr_matrix(out, n)


def entrywise(a, f):
    """The matrix of f(e) for each entry e (over SR)."""
    return _sr_matrix([[_norm(f(_sr(e))) for e in r] for r in a._rows], a.ncols())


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


def _jacobian_entry(g, x):
    """The derivative of the function g in the variable x, as Sage's
    jacobian takes it: a callable's in its own ring, a ring element's
    (a polynomial's, a rational function's) in its ring, which refuses a
    variable that is not a generator, anything else's over SR; a vector
    is not a function, and a string is not a variable."""
    from _sage_lang import SymbolicFunction
    if isinstance(g, Vector) or isinstance(g, SymbolicFunction) and g._vec:
        raise TypeError("base_ring (=%s) must be a ring or a semiring" % (g.parent(),))
    if isinstance(g, Matrix):
        # (a matrix that is not a row or a column is no function: refused, as on Sage's
        # 0 x 0 matrix, not differentiated entrywise)
        raise TypeError("a %d x %d matrix is not a function of a Jacobian" % (g.nrows(), g.ncols()))
    if isinstance(g, SymbolicFunction):
        if isinstance(x, str):
            raise TypeError("no canonical coercion from <class 'str'> to %s" % (g.parent(),))
        return g.diff(x)
    if hasattr(g, "derivative") and not hasattr(g, "_s"):
        if isinstance(x, str):
            raise ValueError("cannot differentiate with respect to %s" % (x,))
        return g.derivative(x)
    if isinstance(x, str):
        raise TypeError("no canonical coercion from <class 'str'> to Symbolic Ring")
    return _norm(_sr(g).diff(x))


def _common_args(calls):
    """The arguments of the callable ring that holds all the callables:
    those of one whose arguments include every other's (the first such),
    else None (Sage's matrix of them is then over SR)."""
    for c in calls:
        have = set(c._args)
        if all(set(d._args) <= have for d in calls):
            return c._args
    return None


def jacobian(f, v):
    """The Jacobian matrix of the functions f (one function, a list, or a
    vector, a callable one too) in the variables v (one variable, or a
    list), as Sage's.

    The functions and variables are counted, and the size checked, before
    any derivative is taken. Callables give a matrix of callables in the
    arguments of the one whose arguments include all the others', and of
    plain expressions when there is none; a polynomial or a rational
    function is differentiated in its ring (a variable that is not a
    generator is refused), its derivative then an entry over SR (matrices
    over polynomial rings are not available yet); anything else over SR.
    No functions give the 0 x 0 matrix over ZZ, no variables a matrix of no
    columns over ZZ.

    EXAMPLES::

        sage: x, y = var('x y'); g = vector([x*y, x]).function(y, x)
        sage: jacobian(g, [x])
        [(y, x) |--> y]
        [(y, x) |--> 1]
        sage: jacobian(g, []).dimensions()
        (2, 0)
        sage: f = (x*y).function(y, x); jacobian([x.function(x), f], [y])(2, 3)
        [0]
        [3]
    """
    from _sage_lang import SymbolicFunction
    if isinstance(f, SymbolicFunction) and f._vec:
        # (a callable vector: its components, each callable in its arguments)
        fs = [SymbolicFunction(e, f._args) for e in f._expr]
    elif isinstance(f, Matrix) and (f.nrows() == 1 or f.ncols() == 1):
        # (a row or a column: its entries, as Sage's)
        fs = f.list()
    else:
        fs = _bounded_list(f) if _sequence(f) else [f]
    vs = _bounded_list(v) if _sequence(v) else [v]
    _shape(len(fs), len(vs))
    S = _sa()
    if not fs or not vs:
        return S.matrix(S.ZZ, len(fs), 0)
    rows = [[_jacobian_entry(g, x) for x in vs] for g in fs]
    calls = [e for r in rows for e in r if isinstance(e, SymbolicFunction)]
    if calls:
        args = _common_args(calls)
        out = []
        for r in rows:
            o = []
            for e in r:
                if isinstance(e, SymbolicFunction):
                    o.append(e._expr if args is None else SymbolicFunction(e._expr, args))
                elif hasattr(e, "_s") and args is not None:
                    o.append(SymbolicFunction(e, args))
                else:
                    # (a ring element's derivative is not made callable, but is
                    # an expression, as in Sage; one that can't be is its TypeError)
                    o.append(_norm(_sr(e)))
            out.append(o)
        return Matrix(S.SR, out) if args is not None else S.matrix(out)
    if all(hasattr(e, "_s") for r in rows for e in r):
        return _sr_matrix(rows, len(vs))
    if all(not hasattr(e, "_s") for r in rows for e in r):
        # (ring elements' derivatives only: the matrix's ring found from its entries)
        return S.matrix(rows)
    # (ring elements beside expressions: each one an expression, which a ring element of another
    # kind (GF(5)[x]'s) refuses with Sage's TypeError, rather than kept in a matrix over SR)
    return _sr_matrix([[_norm(_sr(e)) for e in r] for r in rows], len(vs))
