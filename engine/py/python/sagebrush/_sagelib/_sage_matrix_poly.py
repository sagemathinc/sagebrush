"""Matrices and vectors of polynomials and of their fractions, in Sage mode:
the ring where their entries meet, arithmetic beside another ring, values and
substitution. Loaded on first use by _sage_matrix, _sage_matrix_sr and
_sage_ffmat."""
import functools as _ft
from _sage_matrix import (Matrix, SeriesVector, Vector, _F, _POLYNOMIALS, _bounded_list, _ffmat, _inexact_parent, _is_ffvector, _is_sr_scalar, _loose_matrix,
                          _poly_base, _poly_scalar, _polynomials_ring, _sa, _scalar_field, _series_entry, _shape, _vector_dim)


def _poly_action(v, scalar, divide=False):
    # Extend the coefficient ring before scaling, including for empty
    # vectors. In particular a vector never supplies polynomial coefficients.
    from _sage_frac import FractionFieldElement, _FractionField
    frac = isinstance(scalar, FractionFieldElement)
    R = scalar._num.parent() if frac else scalar.parent()
    B = v.base_ring()
    field = isinstance(B, _FractionField)
    if _poly_base(B):
        S = B.ring() if field else B
        if S.variable_name() != R.variable_name():
            return NotImplemented
        B = S.base_ring()
    C = R.base_ring()
    if (B is _sa().QQ and C is _sa().ZZ) or (_ffmat()._nf_base(B) and C in (_sa().ZZ, _sa().QQ)):
        R = B[R.variable_name()]
        scalar = FractionFieldElement(R(scalar._num), R(scalar._den)) if frac else R(scalar)
    elif B not in (_sa().ZZ, _sa().QQ, C):
        return NotImplemented
    if divide:
        scalar = 1 / scalar
    if field and not isinstance(scalar, FractionFieldElement):
        scalar = R.fraction_field()(scalar)
    return scalar


def _scale_poly_vector(v, c, divide=False):
    """v*c, or v/c, for a vector v over a ring of polynomials (or fractions)
    and a scalar c: over the ring where the two meet, as Sage; None when v
    or c is something else, or the rings' meeting isn't modelled."""
    if not _poly_base(v._ring) or _poly_scalar(c):
        return None
    sa = _sa()
    S = _scalar_field(c) or _ffmat()._scalar_parent(c)
    if S is None or S is sa.SR:
        return None
    if divide:
        if not c:
            raise ZeroDivisionError("division by zero")
        S = sa.QQ if S is sa.ZZ else S
        c = S(1) / S(c)
    from _sage_frac import _FractionField
    if isinstance(v._ring, _FractionField):
        # (a rational number is in the ring already, over ZZ too)
        if S is not sa.ZZ and S is not sa.QQ:
            return None
        P, c = v._ring, _F(c)
        c = P(c.numerator) / P(c.denominator)
    else:
        try:
            P = _ffmat()._vector_pushout(v._ring, S)
        except NotImplementedError:
            return None
        if P is None or P is sa.SR:
            return None
        c = P(c)
    w = Vector(P(a) * c for a in v)
    w._ring = P
    return w


def _over_sr(x):
    """Whether x is a polynomial over SR, or a fraction of them."""
    return type(x).__name__ in ("MPolynomial", "MFraction", "FractionFieldElement", "_TowerPolynomial") and _ffmat()._symbolic_several(x.parent())


def _meets_polynomials(es):
    return any(_over_sr(x) for x in es) or any(type(x).__name__ in _POLYNOMIALS for x in es) and not any(_is_sr_scalar(x) for x in es)


def _one_ring(rows):
    """(P, rows over P) for rows that hold a polynomial or a fraction of
    polynomials: every entry in the ring P where all of them meet, as
    Sage's matrices and vectors (the field of an element beside a
    polynomial is then not lost by an entry, a trace or a product that
    doesn't show it); TypeError where they don't meet. (None, rows) for
    any others and beside symbolic entries."""
    es = [x for r in rows for x in r]
    if not any(type(x).__name__ in _POLYNOMIALS for x in es):
        return None, rows
    if any(_is_sr_scalar(x) for x in es) and not any(_over_sr(x) for x in es):
        # (over SR)
        return None, [[_symbolic_polynomial(x) for x in r] for r in rows]
    sa, f = _sa(), _ffmat()
    P = None
    for x in es:
        R = sa.ZZ if isinstance(x, int) else sa.QQ if isinstance(x, _F) else f._scalar_parent(x)
        if R is None:
            raise TypeError("unable to find a common ring for all elements")
        if P is None or R is P:
            P = R
            continue
        P = f._meet_ring(P, R)
        if P is None:
            raise TypeError("unable to find a common ring for all elements")
    return P, [[_into(P, x) for x in r] for r in rows]


def _into(P, x):
    """x in the ring P of polynomials (or fractions); beside inexact numbers
    an irrational element of a number field is refused in one variable (its
    rounding isn't modelled) and goes by its embedding in several.

    EXAMPLES::

        sage: v0, v1 = QuadraticField(2)['v0, v1'].gens(); w = vector([v0, v1])*0.5; w, w.base_ring()
        ((0.500000000000000*v0, 0.500000000000000*v1), Multivariate Polynomial Ring in v0, v1 over Real Field with 53 bits of precision)
        sage: t = RR['t'].gen(); vector([t, 1])*QuadraticField(2)(3)
        (3.00000000000000*t, 3.00000000000000)
        sage: t = SR['t'].gen(); T, U = SR['t, u'].gens(); vector([T, U]) + vector([t, t^2 + 1])
        (2*t, t^2 + u + 1)
    """
    N = _ffmat()._numerators(P)
    if _ffmat()._symbolic_several(N) and hasattr(x, "parent") and x.parent() not in (N, P):
        if _over_sr(x):
            if hasattr(x, "_den") or type(x).__name__ != "_TowerPolynomial":
                return P(_into(N, x._num)) / P(_into(N, x._den)) if hasattr(x, "_den") else P(x)
            i = list(map(str, N.gens())).index(x.variable_name())
            return P(type(N.gen(0))(N, {tuple(k if j == i else 0 for j in range(N.ngens())): c for k, c in x.dict().items()}))
        # (a constant, also with the name of a variable, as Sage's X + X)
        if type(N).__name__ == "_TowerRing":
            return P(N([_sa().SR(_symbolic_polynomial(x))]))
        c = _sa().SR(_symbolic_polynomial(x))
        return P(type(N.gen(0))(N, {(0,) * N.ngens(): c} if c != 0 else {}))
    try:
        return P(x)
    except TypeError:
        K = x.parent() if hasattr(x, "parent") else None
        if K is None or _ffmat()._num_kind(getattr(N, "base_ring", lambda: None)()) is None:
            raise
        C = K if _ffmat()._ring_class(K) == "nf" else getattr(_ffmat()._numerators(K), "base_ring", lambda: None)()
        if _ffmat()._ring_class(C) != "nf":
            raise
        if C is K and type(N).__name__ == "MPolynomialRing_":
            return P(N.change_ring(K)(x))
        raise NotImplementedError("an irrational element of %r in %r is not available in sagebrush yet" % (C, P))


def _converted(P, x):
    """x as an entry of a matrix or vector over the ring of polynomials P;
    over SR anything that SR takes is a constant.

    EXAMPLES::

        sage: X = SR['X, Y'].gen(0); m = matrix([[X, 1]]); m[0, 1] = SR.var('a'); m
        [X a]
    """
    if type(P).__name__ == "SeriesRing_":
        # (a number among Laurent series: as vector(P, [x]) converts it, 1/2 over GF(5) too)
        return P(x) if P._laurent and isinstance(x, (int, _F)) else _series_entry(P, x, True)
    f = _ffmat()
    if f._symbolic_several(P) and f._meet_ring(P, f._scalar_parent(x) or P) == P:
        return _into(P, x)
    return P(x)


def _vector_arguments(args):
    """vector's arguments with a degree after the ring, or with a dict of
    entries, as (ring, entries) or (entries,).

    EXAMPLES::

        sage: vector(GF(2), 5, {2: 1}), vector(QQ, 2, [1, 2])
        ((0, 0, 1, 0, 0), (1, 2))
        sage: vector(QQ, 3, [1, 2])
        Traceback (most recent call last):
        ...
        ValueError: incompatible degrees in vector constructor
    """
    rest, entries, n = list(args[:-1]), args[-1], None
    if len(rest) == 2 and isinstance(rest[1], int):
        n = _vector_dim(rest.pop())
    if len(rest) > 1 or rest and isinstance(rest[0], (int, list, tuple, dict)):
        raise TypeError("vector() takes a ring, a degree and the entries")
    if isinstance(entries, dict):
        entries = _dict_entries(entries, n)
    elif n is not None:
        entries = _bounded_list(entries)
        if len(entries) != n:
            raise ValueError("incompatible degrees in vector constructor")
    return (*rest, entries)


def _dict_entries(d, degree=None):
    """The entries of vector(d) for a dict d of the nonzero ones by position.

    EXAMPLES::

        sage: vector({0: 1/2, 3: 2}), vector(ZZ, {1: 7}), vector({})
        ((1/2, 0, 0, 2), (0, 7), ())
    """
    n = max([_vector_dim(i) for i in d], default=-1) + 1
    if degree is not None:
        if n > degree:
            raise ValueError("incompatible degrees in vector constructor")
        n = degree
    _shape(1, n)
    return [d.get(i, 0) for i in range(n)]


def _series_ring(v):
    """The ring where the entries of v, one of them a power series, meet, or
    None.

    EXAMPLES::

        sage: t = PowerSeriesRing(ZZ, 't').gen()
        sage: vector([t, 1/2]).parent(), vector([1, t]).parent() == vector([t, t]).parent()
        (Ambient free module of rank 2 over the principal ideal domain Power Series Ring in t over Rational Field, True)
        sage: (2*vector([t, 1/2])).base_ring(), -vector([PowerSeriesRing(GF(5), 't').gen(), 1])
        (Power Series Ring in t over Rational Field, (4*t, 4))
    """
    try:
        R = _sa().parent(sum(v))
        for x in v:
            R(x)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return None
    return R if type(R).__name__ == "SeriesRing_" else None


def _symbolic_polynomial(x):
    """x as an entry beside symbolic ones: a polynomial, a fraction of them
    or an element of an embedded number field in SR, as Sage; TypeError for
    polynomials SR doesn't take (over a finite field)."""
    if type(x).__name__ not in _POLYNOMIALS:
        return _ffmat()._sr_entry(x)
    SR = _sa().SR
    if not x:
        return SR(0)  # (not 0.000000000000000)
    try:
        return SR(x._num) / SR(x._den) if hasattr(x, "_den") else SR(x)
    except TypeError:
        raise TypeError("unable to find a common ring for all elements")


def _symbolic(A):
    """The matrix or vector A over SR."""
    if _polynomials_ring(A) is None:
        return A
    if isinstance(A, Matrix):
        return Matrix(_sa().SR, [[_symbolic_polynomial(x) for x in r] for r in A._rows], A.ncols())
    return Vector([_symbolic_polynomial(x) for x in A])


def _in_ring(P, r):
    """The matrix or vector r over the ring of polynomials P; any other r
    as it is."""
    if isinstance(r, Matrix):
        if r._poly is not P:
            r = _loose_matrix([[_into(P, x) for x in row] for row in r._rows], r.ncols())
            r._poly = P
    elif isinstance(r, Vector) and r._ring is not P:
        r = Vector([_into(P, x) for x in r])
        r._ring = P
    return r


def _matrix_over(R, args, kwds):
    """matrix(R, ...) for a ring R of polynomials in several variables, or its field of fractions: each entry is taken
    into R, and the rest is matrix(...).

    EXAMPLES::

        sage: S.<u,v> = ZZ[]; M = matrix(S, [[0, v, u - v], [u, 2*v, 2*u - v], [v, u - v, -u + 3*v]])
        sage: M.det(), M.charpoly('z')
        (u^3 - u^2*v - 2*u*v^2 + v^3, z^3 + (u - 5*v)*z^2 + (-2*u^2 - u*v + 6*v^2)*z - u^3 + u^2*v + 2*u*v^2 - v^3)
        sage: matrix(S, 2, [1, 2, 3, 4]).base_ring() is S, matrix(S, 2, 2, u)*v, matrix(S.fraction_field(), 1, [u/v, 1/2])
        (
              [u*v   0]
        True, [  0 u*v], [u/v 1/2]
        )
        sage: K = S.fraction_field(); identity_matrix(K, 2), matrix(K, 2, u/v), matrix(S, 2, 2, K(u))
        (
        [1 0]  [u/v   0]  [u 0]
        [0 1], [  0 u/v], [0 u]
        )
        sage: matrix(K, 2, 3, 1)
        Traceback (most recent call last):
        ...
        TypeError: nonzero scalar matrix must be square
    """
    from _sage_matrix import _dimensions, _is_matrix_row, _shape, matrix

    def taken(x):
        return R(0) if x is None else _into(R, x)

    def entries(e):
        if isinstance(e, dict):
            # (of two keys for one place, (1, 1) and (-1, -1), the later one's value counts, and only it is converted
            # with sparse=False; without it every value is converted, as matrix(...) has it)
            if kwds.get("sparse") is not None and not kwds["sparse"] and len(args) in (2, 3) and all(isinstance(d, int) for d in args[:-1]):
                e = {tuple(k + d if isinstance(k, int) and -d <= k < 0 else k for k, d in zip(at, (args[0], args[-2]))) if type(at) is tuple and len(at) == 2 else at: x
                     for at, x in e.items()}
            return {k: taken(x) for k, x in e.items()}
        if isinstance(e, (str, int)) or getattr(e, "_sb_ring_element", False):
            return taken(e)
        if isinstance(e, Matrix) or getattr(e, "_is_ffmatrix", False):
            return [[taken(x) for x in r] for r in e.rows()]
        if any(c.__name__ == "GenericGraph" for c in type(e).__mro__):
            return e
        # (before a function of the place: a fraction and a symbolic function can be called, and are scalars)
        if hasattr(e, "parent") and not isinstance(e, Vector) and not _is_ffvector(e):
            return taken(e)
        if callable(e) and not hasattr(e, "__iter__"):
            return lambda i, j: taken(e(i, j))
        if not hasattr(e, "__iter__"):
            return taken(e)
        e = _bounded_list(e)
        return [[taken(x) for x in _bounded_list(r)] if _is_matrix_row(r) else taken(r) for r in e]
    if args:
        last = args[-1]
        if len(args) == 1 and (isinstance(last, Matrix) or getattr(last, "_is_ffmatrix", False)) and not (last.nrows() and last.ncols()):
            return _in_ring(R, matrix(last.nrows(), last.ncols(), []))
        if len(args) == 3 or not isinstance(last, int):
            last = entries(last)
            if len(args) > 1 and not isinstance(last, (list, dict)) and getattr(last, "parent", lambda: None)() == R:
                m, n = _dimensions(args[0], args[-2])
                if last and m != n:
                    raise TypeError("nonzero scalar matrix must be square")
                _shape(m, n)
                args, last = (m, n, None), [[last if i == j else R(0) for j in range(n)] for i in range(m)]
            args = (*args[:-1], last)
    return _in_ring(R, matrix(*args, **kwds))


def _finite_scale(R, S):
    """The ring of a matrix over R, polynomials over QQ or QQ itself, times
    a scalar of S, a finite field or polynomials over one: Sage reads the
    rationals there (z*identity_matrix(QQ, 2), z over GF(7)); else None."""
    sa, f = _sa(), _ffmat()
    if R is sa.QQ:
        return S if (f._poly_ring(S) and hasattr(S, "variable_name") or type(S).__name__ == "MPolynomialRing_") and f._is_ff(S.base_ring()) and S.base_ring().is_field() else None
    if f._is_ff(S) and S.is_field() and getattr(R, "base_ring", lambda: None)() is sa.QQ:
        return R.change_ring(S) if type(R).__name__ == "MPolynomialRing_" else S[R.variable_name()] if hasattr(R, "variable_name") else None
    return None


def _solve_over_one(f, op=None, left=False):
    """solve_right that first takes a matrix and a right-hand side to the
    ring where they meet when either has polynomials, as _over_one.

    EXAMPLES::

        sage: x = polygen(QQ); K.<s> = QuadraticField(2); I = identity_matrix(K, 2)
        sage: I.solve_right(vector([x, 1])), I.solve_right(vector([QQ['g, h'].gen(0), s]))
        ((x, 1), (g, s))
    """
    @_ft.wraps(f)
    def g(self, b, check=True, *, extend=True):
        whole = isinstance(b, (Vector, Matrix)) and not isinstance(b, SeriesVector) or _is_ffvector(b) or getattr(b, "_is_ffmatrix", False)
        if whole and (_polynomials_ring(self) is not None or _polynomials_ring(b) is not None):
            x = _ffmat()._nf()._solve_poly_side(self, b, check, extend)
            if x is not None:
                return x
            R, S = self.base_ring(), b.base_ring()
            if not (R is S or R is _sa().SR or S is _sa().SR):
                P = _ffmat()._meet_ring(R, S)
                if P is None:
                    raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (R, S))
                self, b = (_in_ring(P, _plain_over(A)) for A in (self, b))
                if not extend and type(P).__name__ != "_FractionField":
                    import _sage_matrix_more
                    return _sage_matrix_more.solve_in_polynomials(self, b, P)
                return type(self).solve_right.__wrapped__(self, b, check, extend=extend)
            if not extend and R is S and type(R).__name__ != "_FractionField" and R is not _sa().SR:
                import _sage_matrix_more
                return _sage_matrix_more.solve_in_polynomials(self, b, R)
        return f(self, b, check, extend=extend)
    return g


def _cross_over_one(f, op=None, left=False):
    """cross_product in the ring where two vectors meet when either has
    polynomials (_over_one).

    EXAMPLES::

        sage: x = polygen(QQ); vector([x, 1, 0]).cross_product(vector(RR, [0, 0, 1])).parent().base_ring()
        Univariate Polynomial Ring in x over Real Field with 53 bits of precision
    """
    @_ft.wraps(f)
    def g(self, o):
        if (isinstance(o, Vector) and not isinstance(o, SeriesVector) or _is_ffvector(o)) and not isinstance(self, SeriesVector) and len(self) == len(o) \
                and (_polynomials_ring(self) is not None or _polynomials_ring(o) is not None):
            R, S = self.base_ring(), o.base_ring()
            if not (R is S or _sa().SR in (R, S)):
                P = _ffmat()._meet_ring(R, S)
                if P is None:
                    raise TypeError("unsupported operand parent(s) for *: '%r' and '%r'" % (R, S))
                self, o = (_in_ring(P, _plain_over(A)) for A in (self, o))
                return _in_ring(P, Vector.cross_product.__wrapped__(self, o))
        return f(self, o)
    return g


def _dot_over_one(f, op=None, left=False):
    """dot_product as the product in the ring where two vectors meet when
    either has polynomials (_over_one).

    EXAMPLES::

        sage: vector([polygen(QQ), 1]).dot_product(vector([1, 1.5]))
        x + 1.50000000000000
    """
    @_ft.wraps(f)
    def g(self, o):
        if (isinstance(o, Vector) and not isinstance(o, SeriesVector) or _is_ffvector(o)) and not isinstance(self, SeriesVector) and len(self) == len(o) \
                and (_polynomials_ring(self) is not None or _polynomials_ring(o) is not None):
            return self * o
        return f(self, o)
    return g


def _over_one(f, op, left=False):
    """The method f of a matrix or vector, for op, that first takes the two
    operands to the ring where they meet when either has polynomials (or
    is one): the result is then over that ring, as in Sage, also where its
    entries don't show it.

    EXAMPLES::

        sage: K.<s> = QuadraticField(2); x = polygen(QQ); I = identity_matrix(QQ, 2)
        sage: v = matrix(K, I)*vector([x, 1]); v, v.base_ring() is K['x']
        ((x, 1), True)
        sage: (1/x*matrix(K, I)).base_ring() == K['x'].fraction_field()
        True
        sage: matrix(RR, I)*vector([x, 1])
        (x, 1.00000000000000)
        sage: g = QQ['g, h'].gen(0); g*vector(K, [1, 2])
        (g, 2*g)
        sage: vector([x, 1])*GF(7)(3)
        (3*x, 3)
    """
    @_ft.wraps(f)
    def g(self, o):
        R = _polynomials_ring(self)
        whole = isinstance(o, (Vector, Matrix)) or _is_ffvector(o) or getattr(o, "_is_ffmatrix", False)
        if R is None and (_polynomials_ring(o) is None if whole else type(o).__name__ not in _POLYNOMIALS):
            return f(self, o)
        if isinstance(self, SeriesVector) or isinstance(o, (SeriesVector, str)) or isinstance(self, Vector) and type(o).__name__ == "Series" or o is None or whole and op == "/" or not whole and isinstance(o, (list, tuple)):
            return f(self, o)
        sa, m = _sa(), _ffmat()
        if not whole and op == "/" and not o and type(o) not in (float, complex) and m._num_kind(m._scalar_parent(o)) is None:
            # (a zero of RR or RDF divides to infinities, as Sage)
            raise ZeroDivisionError("division by zero")
        R = R or self.base_ring()
        if type(o) in (float, complex):
            o = m._scalar_parent(o)(o)
        if _is_sr_scalar(o) and m._num_kind(getattr(R, "base_ring", lambda: None)()) is not None:
            from _sage_matrix import _cc_of_nonreal_number
            c = _cc_of_nonreal_number(o)
            if c is not None:
                # (I is in QQ[I] in Sage, which meets RR in CC)
                o = m._complexified(R.base_ring())(c)
        S = o.base_ring() if whole else sa.ZZ if isinstance(o, int) else sa.QQ if isinstance(o, _F) else m._scalar_parent(o)
        if whole and op != "/" and (R is sa.SR) != (S is sa.SR) and not m._symbolic_several(R) and not m._symbolic_several(S):
            # (over SR, as Sage)
            try:
                A, B = (_symbolic(x) for x in (self, o))
            except TypeError:
                return f(self, o)
            A, B = (B, A) if left else (A, B)
            return A + B if op == "+" else A - B if op == "-" else A * B
        if R is sa.SR and not whole and op in "*/" and not m._symbolic_several(S) and type(o).__name__ in _POLYNOMIALS:
            # (over SR also where every entry is 0)
            try:
                return f(self, _symbolic_polynomial(o))
            except TypeError:
                return f(self, o)
        inside = S is sa.SR and not whole and getattr(m._numerators(R), "base_ring", lambda: None)() is sa.SR  # (a constant of SR[x])
        if S is sa.SR and not whole and not inside and _polynomials_ring(self) is not None:
            # (over SR, as Sage)
            try:
                self = _symbolic(self)
            except TypeError:
                pass
            return f(self, o)
        both = m._symbolic_several(R) or m._symbolic_several(S)
        if S is None or (R is sa.SR or S is sa.SR) and not inside and not both or any(m._tower(X) or m._tower(getattr(X, "base_ring", int)()) for X in (R, S)):
            return f(self, o)
        if op == "/":
            # (times the inverse in its own ring, as Sage; an integer's in the finite field or Z/n of the matrix's polynomials)
            B = getattr(R, "base_ring", lambda: None)()
            if S is sa.ZZ and B is not None and m._is_ff(B):
                o, S = B(o), B
        if op == "/":
            o = sa.QQ(1) / sa.QQ(o) if S is sa.ZZ or S is sa.QQ else 1 / o
            S = m._scalar_parent(o)
        P = R if inside else m._meet_ring(R, S)
        if P is None and not whole and op in "*/":
            P = _finite_scale(R, S)
        elif not whole and P == S and P != R and type(R).__name__ == type(S).__name__ == "_FractionField" and type(S.ring()).__name__ == "_TowerRing" and not m._symbolic_several(S):
            # (Sage: the field of polynomials in y over the entries' field, when a scalar brings y)
            P = R[S.ring().variable_name()].fraction_field()
        elif R is sa.QQ and P == S and not whole and op in "*/" and type(S).__name__ == "_FractionField" and S.ring().base_ring() is sa.ZZ:
            # (a rational vector or matrix times a fraction of ZZ[x] is over the fractions of QQ[x], as Sage, though QQ lies in ZZ[x]'s)
            N = S.ring()
            P = (N.change_ring(sa.QQ) if type(N).__name__ == "MPolynomialRing_" else sa.QQ[N.variable_name()]).fraction_field()
        if P is None:
            a, b = self.parent(), o.parent() if whole else S
            raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % ((op, b, a) if left else ("*" if op == "/" else op, a, b)))
        if whole:
            if P is R and P is S and isinstance(self, (Vector, Matrix)) and isinstance(o, (Vector, Matrix)):
                return _in_ring(P, f(self, o))
            A, B = (_in_ring(P, _plain_over(x)) for x in (self, o))
            A, B = (B, A) if left else (A, B)
            return A + B if op == "+" else A - B if op == "-" else A * B
        c = _into(P, o)
        if not isinstance(self, Matrix) and not getattr(self, "_is_ffmatrix", False):
            return _in_ring(P, Vector([_into(P, x) * c for x in self])) if op in "*/" else f(self, o)
        rows = self._rows
        if op in "*/":
            rows = [[_into(P, x) * c for x in r] for r in rows]
        else:
            if (o or S is not sa.ZZ) and self.nrows() != self.ncols():
                raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % ((op, S, self.parent()) if left else (op, self.parent(), S)))
            sign, c = (-1, c) if left and op == "-" else (1, -c if op == "-" else c)
            rows = [[_into(P, x) * sign + c if i == j else _into(P, x) * sign for j, x in enumerate(r)] for i, r in enumerate(rows)]
        M = _loose_matrix(rows, self.ncols())
        M._poly = P
        return M
    return g


def _equal_beside_symbolic(u, v):
    """u == v for a polynomial over SR and an element of another ring: when
    it is that constant."""
    if _over_sr(v):
        u, v = v, u
    c = _coefficient(u)
    try:
        return c is not None and _ffmat()._symbolic_equal(c, _symbolic_polynomial(v))
    except TypeError:
        return False


def _equal_over_symbolic(R, S, pairs):
    """Whether each u over R equals its v over S, rings of polynomials over
    SR: in the ring where they meet, fractions by their cross products.

    EXAMPLES::

        sage: t = SR['t'].gen(); T, U = SR['t, u'].gens(); X = SR['X, Y'].gen(0)
        sage: vector([T, 1]) == vector([t, 1]), vector([T, 1]) == vector([1/t, 1]), matrix([[T]]) == t, matrix([[t]]) == X
        (True, False, True, False)
    """
    m = _ffmat()
    P = m._meet_ring(m._numerators(R), m._numerators(S))
    if P is None:
        return False
    parts = lambda x: (_into(P, x._num), _into(P, x._den)) if hasattr(x, "_den") else (_into(P, x), P(1))
    return all(a * d == c * b for (a, b), (c, d) in ((parts(u), parts(v)) for u, v in pairs))


def _entries_of(A):
    return (x for r in A._rows for x in r) if hasattr(A, "nrows") else list.__iter__(A) if isinstance(A, Vector) else iter(A)


def _equals_scalar(R, rows, y, S):
    """Whether the square matrix over the ring of polynomials R with these
    rows is the scalar y of S times the identity, in the ring where R and S
    meet; False where there is none.

    EXAMPLES::

        sage: t = QuadraticField(2)['t'].gen(); m = matrix([[t, 1], [t, t]])
        sage: m == 0.5, 0.5 in [m], m == t, matrix([[t, 0], [0, t]]) == t, m^0 == 1.0
        (False, False, False, True, True)
        sage: X = SR['X, Y'].gen(0); matrix([[X, 1], [X, X]]) == QQbar(2).sqrt()
        False
    """
    sa, m = _sa(), _ffmat()
    entries = lambda: ((i == j, x) for i, r in enumerate(rows) for j, x in enumerate(r))
    if m._symbolic_several(S):
        if not m._symbolic_several(R):
            return all(_equal_beside_symbolic(x, y if d else S(0)) for d, x in entries())
        if "_TowerRing" in (type(m._numerators(R)).__name__, type(m._numerators(S)).__name__):
            return _equal_over_symbolic(R, S, ((x, y if d else S(0)) for d, x in entries()))
    char = m._characteristic(S)
    if S is sa.SR and char == m._characteristic(R) and not m._symbolic_several(R):
        # (the symbol x is the x of QQ['x'])
        return all(m._symbolic_equal(_symbolic_polynomial(x), y if d else 0) for d, x in entries())
    if char == m._characteristic(R) and type(y).__name__ not in _POLYNOMIALS:
        # (the rings go into the one where they meet, one to one: the entries off the diagonal are 0 and those on it constants)
        c = [(d, _coefficient(x)) for d, x in entries()]
        if any(x is None and d for d, x in c) or any(x is None or x for d, x in c if not d):
            return False
        if char == 0:
            c, B = [x for d, x in c if d], getattr(R, "base_ring", lambda: None)()
            if sa.SR in (S, B):
                return all(m._symbolic_equal(x, y) for x in c)
            if {m._ring_class(S), m._ring_class(B)} == {"nf", "num"}:
                eq = m._nf()._nf_num_eq(B, S)
                return eq is not None and m._nf()._unequal([(x, y) for x in c], eq)
    P, field = m._compare_over(R, S)
    if P is None:
        return False
    zero = 0
    if P is sa.SR:
        return all(m._symbolic_equal(x, y if d else zero) for d, x in entries())
    if field:
        return all(m._fractions_equal(P, x, y if d else zero) for d, x in entries())
    c = _into(P, y)
    return all(bool(_into(P, x) == (c if d else P(0))) for d, x in entries())


def _plain_over(A):
    """The matrix or vector A as one that can hold polynomials."""
    if isinstance(A, (Matrix, Vector)):
        return A
    if getattr(A, "_is_ffmatrix", False):
        return _loose_matrix(A._rows, A.ncols())
    return Vector(list(A))


def _evaluated(P, xs, args, kw):
    """(Q, values): the elements xs of the ring of polynomials (or their
    fractions) P with values for its variables, given by position, as a dict
    {variable: value} or by name, and the ring Q of all the values, zeros
    included.  Q comes from P and from what is given, not from the entries,
    as in Sage: the coefficients meet the values, and P stays where nothing,
    or only symbols of its coefficients, is given.  A name that isn't a
    variable changes nothing.

    EXAMPLES::

        sage: x = QQ['x'].gen(); y = QQ['x']['y'].gen(); m = matrix([[y, 0], [x, 1]])
        sage: m(y=2, x=3).base_ring(), m(y=2).base_ring(), m(x=3).base_ring() is m.base_ring(), m(x=1/2, y=1.5).base_ring()
        (Rational Field, Univariate Polynomial Ring in x over Rational Field, True, Real Field with 53 bits of precision)
        sage: t = SR['t'].gen(); v = vector([t, SR.var('a')]); w = v.subs(a=SR.var('b')); w, w[0] == t, w.subs(t=2)
        ((t, b), True, (2, b))
        sage: X, Y = QQ['X, Y'].gens(); matrix([[X + Y]])(X=2, Y=3).base_ring(), vector([X, Y])(2, 3).base_ring()
        (Multivariate Polynomial Ring in X, Y over Rational Field, Rational Field)
    """
    N = _ffmat()._numerators(P)
    if type(N).__name__ == "MPolynomialRing_":
        return _evaluated_several(P, N, xs, args, kw)
    name, B = N.variable_name(), N.base_ring()
    values = _given(args, kw)
    if type(N).__name__ == "_SeriesPolynomialRing":
        # (a value of the series' variable leaves the ring)
        import _sage_series_poly
        values = _sage_series_poly._values((name, B.variable_name()), *((args, kw) if values is None else ((), values)))
        Q = _parent_of(P.gen()(**values)) if name in values else P
        _ffmat()._admit_vector(Q, len(xs))
        return Q, [Q(x(**values)) for x in xs]
    if values is None:
        # (more values go to the variables of the coefficients, as Sage's f(y, x) over QQ['x']['y'])
        names = [name] + (list(map(str, _ffmat()._numerators(B).gens())) if type(N).__name__ == "_TowerRing" and B is not _sa().SR else [])
        if len(args) > len(names) or 1 < len(args) != len(names):
            raise TypeError("expected at most 1 value for %s, got %d" % (name, len(args)))
        values = dict(zip(names, args), **kw)
    inner = {k: v for k, v in values.items() if k != name and _is_inner_name(B, k)}
    if name not in values:
        return (P, list(xs)) if not inner else _inner_values(P, N, xs, inner)
    a, sa, f = values[name], _sa(), _ffmat()
    if inner:
        B, _ = _evaluated(B, (), (), inner) if B is not sa.SR else (B, None)
    S = _parent_of(a)
    try:
        Q = _meet_values(B, (a,))
    except NotImplementedError:
        if f._ring_class(S) != "num" or inner:
            raise
        # (an embedded number field at a decimal: each coefficient by its decimal value)
        return S, [_at(x, S, a) for x in xs]
    if P is not N:
        Q = _fractions_of(Q)
    if Q is sa.SR or inner:
        return Q, [_to(Q, _value(x, (), dict(inner, **{name: a})) if inner else _value(x, (a,))) for x in xs]
    if P is N and Q is not B:
        return Q, [_at(x, Q, a) for x in xs]
    return Q, [_to(Q, _value(x, (a,))) for x in xs]


def _is_inner_name(B, name):
    """Whether name is a variable of the coefficients B of a ring of
    polynomials: of QQ['x'] in QQ['x']['y'], any of SR.

    EXAMPLES::

        sage: t = SR['t'].gen(); a = SR.var('a'); m = matrix([[a*t + 1]]); m.subs(t=2, a=3), m.subs(a=3), m.subs(b=3), vector([t, a])(t=2, a=3)
        ([7], [3*t + 1], [a*t + 1], (2, 3))
        sage: x = QQ['x'].gen(); y = QQ['x']['y'].gen(); matrix([[x*y + 1]]).subs(x=2, y=3), vector([x*y, x]).subs(x=2)
        ([7], (2*y, 2))
    """
    if B is _sa().SR:
        return True
    N = _ffmat()._numerators(B)
    return type(N).__name__ in _ffmat()._POLYNOMIAL_RINGS and (name in map(str, N.gens()) or _is_inner_name(N.base_ring(), name))


def _value(x, args, kw={}):
    """The polynomial or fraction of polynomials x at args or names, a quotient
    of integers in QQ (1/t at t = 3 was the float 1/3)."""
    if not hasattr(x, "_den"):
        return x(*args, **kw)
    a, b = x._num(*args, **kw), x._den(*args, **kw)
    return _sa().QQ(a) / b if isinstance(a, int) and isinstance(b, int) else a / b


def _given(args, kw):
    """The values by name of a dict {variable: value} and names; None when
    they are given by position."""
    if args and not isinstance(args[0], dict):
        return None
    return dict({str(k): v for k, v in args[0].items()} if args else {}, **kw)


def _parent_of(a):
    """The ring of a value; TypeError when it has none."""
    sa = _sa()
    S = sa.SR if _is_sr_scalar(a) else sa.ZZ if isinstance(a, int) else sa.QQ if isinstance(a, _F) else _ffmat()._scalar_parent(a)
    if S is None:
        raise TypeError("no common ring of the coefficients and %s" % (sa._str_preview(a, quote=False),))
    return S


def _meet_values(B, values):
    """The ring where B and the values meet; TypeError when there is none."""
    for a in values:
        Q = _ffmat()._meet_ring(B, _parent_of(a))
        if Q is None:
            raise TypeError("no common ring of the coefficients and %s" % (_sa()._str_preview(a, quote=False),))
        B = Q
    return B


def _fractions_of(Q):
    """The field of the values of fractions whose numerators have theirs in Q."""
    f = _ffmat()
    if Q is _sa().ZZ:
        return _sa().QQ
    if type(Q).__name__ == "_FractionField" or type(Q).__name__ not in f._POLYNOMIAL_RINGS:
        return Q
    try:
        return Q.fraction_field()
    except TypeError:
        raise NotImplementedError("fractions over %r are not available in sagebrush yet" % (Q,))


def _to(Q, x):
    """The value x in the ring Q."""
    if Q is _sa().SR:
        return Q(_symbolic_polynomial(x))
    if type(Q).__name__ in _ffmat()._POLYNOMIAL_RINGS:
        return _into(Q, x)
    if type(x).__name__ in _POLYNOMIALS:
        c = _coefficient(x)
        x = x if c is None else c
    return Q(x)


def _inner_values(P, N, xs, inner):
    """_evaluated where only variables of the coefficients are given: the
    polynomials with the values of their coefficients."""
    sa, B = _sa(), N.base_ring()
    if B is sa.SR:
        used = {n for x in xs for p in ((x._num, x._den) if hasattr(x, "_den") else (x,)) for c in p.list() for n in sa.SR(c)._names()}
        inner = {k: v for k, v in inner.items() if k in used}
        if any(type(v).__name__ in _POLYNOMIALS for v in inner.values()):
            raise NotImplementedError("a polynomial for a symbol of the coefficients in %r is not available in sagebrush yet" % (N,))
        Q, join, new = N, N, lambda c: sa.SR(c).subs(**inner)
    else:
        Q = join = _meet_values(N, inner.values())
        if type(Q).__name__ not in _ffmat()._POLYNOMIAL_RINGS:
            # (over SR, as Sage: a symbol for x takes QQ['x']['y'] there)
            return Q, [_to(Q, _value(x, (), inner)) for x in xs]
        C = Q.base_ring()
        if _ffmat()._meet_ring(C, _meet_values(B, inner.values())) != C:
            # (y itself for x)
            y = _into(Q, N.gen())
            C, join = Q, lambda cs: sum((c * y**i for i, c in enumerate(cs)), Q(0))
        new = lambda c: _to(C, _evaluated(B, (B(c),), (), inner)[1][0])
    S = Q if P is N else _fractions_of(Q)

    def one(x):
        if hasattr(x, "_den"):
            return one(x._num) / one(x._den)
        return join([new(c) for c in x.list()]) if x else Q(0)
    return S, [_into(S, one(x)) for x in xs]


def _evaluated_several(P, N, xs, args, kw):
    """_evaluated for polynomials in several variables or their fractions.
    Values by name that lie in the ring leave it as it is; beside others only
    a variable that still occurs does.  Fractions are over the field of
    fractions while a denominator has a variable.

    EXAMPLES::

        sage: X, Y = QQ['X, Y'].gens(); v = vector([X/Y, 0]); [v(X=2).base_ring() == v.base_ring(), v(X=2, Y=3).base_ring(), v(1/2, 3).base_ring()]
        [True, Multivariate Polynomial Ring in X, Y over Rational Field, Rational Field]
        sage: v = vector([X, 0]); v(X=1.5).base_ring(), v(X=SR.var('a')).base_ring(), vector([X, Y])(X=1.5).base_ring()
        (Real Field with 53 bits of precision, Symbolic Ring, Multivariate Polynomial Ring in X, Y over Real Field with 53 bits of precision)
    """
    sa, f, names = _sa(), _ffmat(), list(map(str, N.gens()))
    values, B = _given(args, kw), N.base_ring()
    named = values is not None
    if named:
        values = {k: v for k, v in values.items() if k in names}
        if not values:
            return P, list(xs)
    else:
        if len(args) == 1 and isinstance(args[0], (list, tuple)):
            args = tuple(args[0])
        if len(args) != len(names):
            raise TypeError("number of arguments does not match number of variables in parent")
        values = dict(zip(names, args))
    pairs = [(x._num, x._den) if hasattr(x, "_den") else (x, None) for x in xs]
    occurs = {n for i, n in enumerate(names) if any(k[i] for q in pairs for p in q if p is not None for k in p.dict())}
    at = lambda p: _value(p, (), values) if named else _value(p, args)
    new = [(at(a), None if b is None else at(b)) for a, b in pairs]
    # (0 is of the ring of all values, for an entry too that vanishes before the last variable has its value: X - 2 at X=2, Y=3, not Y - 3)
    early = named and set(names) <= set(values)
    zero = [not a or early and not v and _vanishes_early(a, [values[n] for n in names]) for (a, _), (v, _) in zip(pairs, new)]
    trivial = [b is None or b == 1 for _, b in pairs]
    ring = [v for n, v in values.items() if not named or n in occurs or any(zero)]
    if named and not all(z and t for z, t in zip(zero, trivial)) and B is not sa.SR and f._ring_class(B) != "num" and _inside(N, values.values()):
        Q = N
    else:
        Q = _meet_values(B, ring)
        if occurs - set(values):
            Q = _meet_values(N, ring)
    if P is not N:
        kind = type(Q).__name__
        one = kind in f._POLYNOMIAL_RINGS - {"MPolynomialRing_", "_FractionField"}
        constant = lambda b: type(b).__name__ not in _POLYNOMIALS or _coefficient(b) is not None
        # (by name, what was put into a denominator counts, also where it cancels: X - Y at X=x, Y=x + 1)
        under = [[values[n] for i, n in enumerate(names) if n in values and any(k[i] for k in b.dict())] for _, b in pairs if b is not None] if one and named else []
        field = not all(b is None or constant(b) for _, b in new) or one and (
            not named or Q.base_ring() is sa.SR or any(vs and type(_meet_values(B, vs)).__name__ in f._POLYNOMIAL_RINGS for vs in under))
        if Q is sa.ZZ:
            Q = sa.QQ
        elif (kind == "MPolynomialRing_" or one and named) and Q.base_ring() is sa.ZZ:
            # (fractions of ZZ[x] beside anything else of it are over QQ, as Sage)
            whole = not named or Q is N
            used = lambda a: any(any(k[i] for k in a.dict()) and type(_parent_of(values[n])).__name__ in f._POLYNOMIAL_RINGS for i, n in enumerate(names) if n in values)
            if not field or any((whole or z or used(a)) if t else not one and constant(b) and (whole or type(b).__name__ in _POLYNOMIALS) for (a, _), (_, b), t, z in zip(pairs, new, trivial, zero)):
                Q = Q.change_ring(sa.QQ)
        if field:
            Q = _fractions_of(Q)
    return Q, [_to(Q, a) if b is None else _quotient(Q, a, b) for a, b in new]


def _vanishes_early(p, values):
    """Whether the polynomial p in several variables is 0 before the last of
    them has its value.

    EXAMPLES::

        sage: X, Y = QQ['X, Y'].gens(); [matrix([[p]])(X=2, Y=3).base_ring() is QQ for p in (X - 2, X*Y - 2*Y, Y - 3, X*Y - 6)]
        [True, True, False, False]
    """
    parts = {}
    for k, c in p.dict().items():
        for v, e in zip(values, k[:-1]):
            c = c * v**e
        parts[k[-1]] = parts.get(k[-1], 0) + c
    return not any(bool(c) for c in parts.values())


def _inside(N, values):
    """Whether the values lie in the ring N."""
    try:
        return _meet_values(N, values) == N
    except (TypeError, NotImplementedError):
        return False


def _quotient(Q, a, b):
    """a/b in the ring Q."""
    a, c = _to(Q, a), _coefficient(b) if type(b).__name__ in _POLYNOMIALS else b
    if c is not None and not c:
        raise ZeroDivisionError("division by zero")
    if type(Q).__name__ not in _ffmat()._POLYNOMIAL_RINGS or type(Q).__name__ == "_FractionField":
        b = _to(Q, b)
        from _sage_mpoly import _over_symbols
        if _over_symbols(a) and hasattr(a, "_den") and a._den == 1 and b._den == 1:
            return Q(a._num, b._num)  # (a value keeps its denominator, t/2; the operation a/b makes it monic)
        return a / b
    B, d = Q.base_ring(), _coefficient(a)
    c = _to(B, c)
    return a * _to(Q, B(1) / c) if d is None else _to(Q, _to(B, d) / c)


def _exact_ring(P):
    """Whether the ring of polynomials (or fractions) P has exact coefficients."""
    B = _ffmat()._numerators(P).base_ring()
    return _exact_ring(B) if type(B).__name__ in _ffmat()._POLYNOMIAL_RINGS else _ffmat()._ring_class(B) != "num"


def _called(A, args, kw):
    """The matrix or vector A of polynomials at args, a dict {variable:
    value} or names, over the ring of the values (_evaluated)."""
    whole, sa = isinstance(A, Matrix), _sa()
    xs, n = [x for r in A._rows for x in r] if whole else list(A), A.ncols() if whole else 0
    Q, xs = _evaluated(A._poly if whole else A._ring, xs, args, kw)
    rows = [xs[i:i + n] for i in range(0, len(xs), n)] if whole else xs
    if type(Q).__name__ not in _ffmat()._POLYNOMIAL_RINGS:
        return sa.matrix(Q, rows) if whole else sa.vector(Q, rows)
    return _in_ring(Q, _loose_matrix(rows, n) if whole else Vector(rows))


def _at(x, B, a):
    """The polynomial x in one variable, or a fraction of them, at a with
    its coefficients taken into B first, by Horner's rule."""
    if hasattr(x, "_den"):
        return _at(x._num, B, a) / _at(x._den, B, a)
    v, a = B(0), B(a)
    decimal = _ffmat()._ring_class(B) == "num"
    for c in reversed(x.list()):
        v = v * a + B(c.n(B.precision()) if decimal and _ffmat()._nf_base(c.parent()) else c)
    return v


def _loose_matrix(rows, ncols):
    """The matrix that holds rows as they are, or over the ring of its
    polynomials (_one_ring), whose _base is SR."""
    M = Matrix(_sa().SR, [], ncols)
    M._poly, rows = _one_ring(rows)
    M._rows = [list(r) for r in rows]
    return M


def _vector_subs(P, v, args, kw):
    """Vector.subs of a vector v over P, in P; a decimal is read as QQ reads
    it (0.1 is 1/10)."""
    xs = _evaluated(P, list(v), args, kw)[1]
    w = Vector([_into(P, x) if _ffmat()._symbolic_several(P) else _exactly(P, x) if _exact_ring(P) else P(x) for x in xs])
    w._ring = P
    return w


def _exactly(P, x):
    """x in the ring P with exact coefficients, its decimals read by QQ; a
    value over a larger ring that lies in P is in it."""
    sa, N = _sa(), _ffmat()._numerators(P)
    if type(x).__name__ not in _POLYNOMIALS:
        x = x if _inexact_parent(x) is None else sa.QQ(x)
        try:
            return P(x)
        except TypeError:
            x = sa.QQ(x)
            if P is N:
                return P(x)
            # (2/3 in the fractions of ZZ['X, Y'])
            return P(int(x.numerator())) / P(int(x.denominator()))
    if _exact_ring(x.parent()):
        try:
            return P(x)
        except TypeError:
            if x.parent() == N:
                raise
    c, B = _coefficient(x), N.base_ring()
    if c is not None:
        return _exactly(P, c)
    if hasattr(x, "_den") and P is not N:
        return _exactly(P, x._num) / _exactly(P, x._den)
    if type(N).__name__ == "_TowerRing" and B is not sa.SR and not hasattr(x, "_den") and str(x.parent().gen()) != str(N.gen()):
        return P(_exactly(B, x))
    if (type(x).__name__ == "MPolynomial") != (type(N).__name__ == "MPolynomialRing_") or list(map(str, x.parent().gens())) != list(map(str, N.gens())):
        raise TypeError("%s is not in %r" % (x, P))
    if type(x).__name__ != "MPolynomial":
        if hasattr(x, "_den"):
            raise TypeError("%s is not in %r" % (x, P))
        return P(N([_exactly(B, c) for c in x.list()]))
    d, m = {k: sa.QQ(c) if _inexact_parent(c) is not None else c for k, c in x.dict().items()}, 1
    if B is sa.ZZ and P is not N:  # (a common denominator)
        d = {k: sa.QQ(c) for k, c in d.items()}
        for c in d.values():
            m *= int((c * m).denominator())
    return P(type(N.gen())(N, {k: B(c * m) for k, c in d.items()})) / (m if P is N else P(m))


def _coefficient(x):
    """The constant that the polynomial or fraction of polynomials x is, or
    None."""
    if hasattr(x, "_den"):
        a, b = _coefficient(x._num), _coefficient(x._den)
        if b is None and _over_sr(x):
            # (over SR a fraction isn't reduced: 2*t/t is the constant 2)
            a, b = (dict(p.dict()) for p in (x._num, x._den))
            k = next(iter(b))
            c = _sa().SR(a.get(k, 0)) / b[k]
            return c if all(_ffmat()._symbolic_equal(a.get(i, 0), c * b.get(i, 0)) for i in {*a, *b}) else None
        return None if a is None or b is None else a / b if not isinstance(b, int) else _sa().QQ(a) / b
    c = x.constant_coefficient()
    if type(x).__name__ == "MPolynomial":
        return c if x.total_degree() <= 0 else None  # (over SR there is no == to compare with)
    return c if x == c else None


def _constant(x):
    """The constant that x is, or x."""
    c = _coefficient(x)
    return x if c is None else c


def _rational_constant(base, x):
    """The polynomial or fraction x in base, ZZ or QQ: a constant that is
    in it (matrix(QQ, [[t]]) held t)."""
    c = _coefficient(x)
    if c is None:
        raise TypeError("%s is not a constant polynomial" % (x,))
    from _sage_ff import IntegerMod
    return base(c._v if isinstance(c, IntegerMod) else c)


def _constants(A):
    """The rows of a matrix of polynomials that are all constant."""
    rows = [[_coefficient(x) for x in r] for r in A._rows]
    for r, s in zip(rows, A._rows):
        if None in r:
            raise TypeError("%s is not a constant polynomial" % (s[r.index(None)],))
    return rows


def _normal_form(f, A, args, kw):
    """The method f (charpoly, LU, ...) of a matrix A of polynomials.  The
    characteristic polynomial is that of any such matrix; the others are
    computed for a matrix of constants, over the field of the coefficients,
    and given over A's ring or the field of its fractions, as Sage.

    EXAMPLES::

        sage: t = QQ['t'].gen(); A = matrix([[2, 0], [0, 3]]).change_ring(QQ['t'])
        sage: A.charpoly(), A.charpoly().parent()
        (x^2 - 5*x + 6, Univariate Polynomial Ring in x over Univariate Polynomial Ring in t over Rational Field)
        sage: A.jordan_form().base_ring()
        Fraction Field of Univariate Polynomial Ring in t over Rational Field
        sage: matrix([[t, 1], [2, 3]]).charpoly()
        x^2 + (-t - 3)*x + 3*t - 2
    """
    name, P, sa = f.__name__, A._poly, _sa()
    if name == "charpoly":
        return _charpoly(A, *args, **kw)
    if name == "elementary_divisors" and A.dimensions() == (1, 1):
        return [A._rows[0][0]]
    if name == "jordan_form" and A.dimensions() == (1, 1):
        J = A.__copy__()
        return (J, _in_ring(P, sa.identity_matrix(sa.ZZ, 1))) if kw.get("transformation") else J
    field = type(P).__name__ == "_FractionField"
    R = P.ring() if field else P
    one, B = type(R).__name__ != "MPolynomialRing_", R.base_ring()
    rows = [[_coefficient(x) for x in r] for r in A._rows]
    if any(x is None for r in rows for x in r):
        if name in ("elementary_divisors", "echelon_form", "eigenvectors_right", "eigenvectors_left"):
            return f(A, *args, **kw)
        raise _not_available(name, P)
    exact = _exact_ring(P)
    if not exact and name != "minpoly":
        raise _not_available(name, P)
    K = sa.QQ if B is sa.ZZ or not exact else B
    if name in ("smith_form", "elementary_divisors") and B is sa.ZZ and not field:
        K = B
    C = sa.matrix(K, A.nrows(), A.ncols(), [sa.QQ(x) if not exact else x for r in rows for x in r])
    over = lambda S, M: _in_ring(S, Matrix(sa.QQ, M._rows, M.ncols()) if isinstance(M, Matrix) else _plain_over(M))
    if name == "minpoly":
        g = C.minpoly()
        from _sage_poly import PolynomialRing
        return PolynomialRing(P, *(args or (kw.get("var", "x"),)))([P(c) for c in g.list()])
    if name in ("hermite_form", "echelon_form"):
        if args or any(kw.values()):
            raise _not_available(name + " with a transformation", P)
        if (name == "hermite_form") == (one and not field) and (field or B is not sa.ZZ):
            H = C.echelon_form()
        else:
            H, U = Matrix._hermite_field(C, True)
            if B is sa.ZZ and not field and any(sa.QQ(x).denominator() != 1 for r in U._rows for x in r):
                raise _not_available(name, P)
        H = over(P, H)
        H.set_immutable()
        return H
    if name == "elementary_divisors":
        return [P(x) for x in C.elementary_divisors()[:min(A.dimensions())]]
    if name == "smith_form":
        if A.dimensions() == (1, 1):
            return A.__copy__(), over(P, sa.identity_matrix(K, 1)), over(P, sa.identity_matrix(K, 1))
        return tuple(over(P, M) for M in (C.smith_form() if K is sa.ZZ else _smith(C, K)))
    S = P if field else P.fraction_field()
    if name == "LU":
        r = C.LU(*args, **dict({} if args else {"pivot": "nonzero"}, **kw))
        return tuple(over(S, M) if hasattr(M, "nrows") else M for M in r)
    if name == "jordan_form":
        r = C.jordan_form(*args, **kw)
        out = []
        for M in r if isinstance(r, tuple) else (r,):
            J = over(S, M)
            J._subdiv = M._subdiv
            out.append(J)
        return tuple(out) if isinstance(r, tuple) else out[0]
    r = getattr(C, name)(*args, **kw)
    if kw.get("extend", True) and sum(e for c, _, e in r if c in K) < A.nrows():
        raise NotImplementedError("eigenvectors are not implemented for matrices with eigenvalues that are not in the fraction field of the base ring of self")
    return [(S(c), _ffmat()._Basis([_in_ring(S, Vector(list(v))) for v in vs]), e) for c, vs, e in r]


def _not_available(name, P):
    return NotImplementedError("%s of a matrix over %r is not available in sagebrush yet" % (name, P))


def _charpoly(A, var="x", algorithm=None):
    """det(x I - A) by Samuelson and Berkowitz: no division, so over any ring."""
    if not A.is_square():
        raise ValueError("matrix must be square")
    from _sage_poly import PolynomialRing
    P, M = A._poly, A._rows
    zero, v = P(0), [P(1)]
    for r in range(len(M)):
        # (the first column of the Toeplitz matrix: 1, -a, -R C, -R M C, ...)
        col, c = [P(1), -M[r][r]], [M[i][r] for i in range(r)]
        for k in range(r):
            col.append(-sum((x * y for x, y in zip(M[r], c)), zero))
            if k < r - 1:
                c = [sum((x * y for x, y in zip(M[i], c)), zero) for i in range(r)]
        v = [sum((col[i - j] * v[j] for j in range(min(i, r) + 1)), zero) for i in range(r + 2)]
    return PolynomialRing(P, var)(v[::-1])


def _smith(C, K):
    """(D, U, V), U C V = D of ones and zeros, for C over the field K: forward
    elimination, then the pivot columns clear the others, as Sage (up to the
    signs of a swap of columns)."""
    H, U = Matrix._hermite_field(C, True)
    H, U, n = [list(r) for r in H._rows], [list(r) for r in U._rows], C.ncols()
    piv = [next(j for j, x in enumerate(r) if x != 0) for r in H if any(x != 0 for x in r)]
    for i, j in enumerate(piv):
        q = K(1) / K(H[i][j])
        H[i], U[i] = [q * x for x in H[i]], [q * x for x in U[i]]
    V = [[K(int(i == j)) for j in range(n)] for i in range(n)]
    for i, p in enumerate(piv):
        for j in range(n):
            if j not in piv[:i + 1] and H[i][j] != 0:
                q = H[i][j]
                for X in (H, V):
                    for r in X:
                        r[j] = r[j] - q * r[p]
    order = piv + [j for j in range(n) if j not in piv]
    return tuple(_sa().matrix(K, len(X), m, [x for r in X for x in r]) for X, m in (([[r[j] for j in order] for r in H], n), (U, len(U)), ([[r[j] for j in order] for r in V], n)))
