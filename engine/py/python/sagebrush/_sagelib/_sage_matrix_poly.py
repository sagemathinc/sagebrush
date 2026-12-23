"""Matrices and vectors of polynomials and of their fractions, in Sage mode:
the ring where their entries meet, arithmetic beside another ring, values and
substitution. Loaded on first use by _sage_matrix, _sage_matrix_sr and
_sage_ffmat."""
import functools as _ft
from _sage_matrix import (Matrix, SeriesVector, Vector, _F, _POLYNOMIALS, _ffmat, _inexact_parent, _is_ffvector, _is_sr_scalar, _loose_matrix,
                          _poly_base, _poly_scalar, _polynomials_ring, _sa, _scalar_field)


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
    if any(_is_sr_scalar(x) for x in es):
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
    return P, [[P(x) for x in r] for r in rows]


def _symbolic_polynomial(x):
    """x as an entry beside symbolic ones: a polynomial, a fraction of them
    or an element of an embedded number field in SR, as Sage; TypeError for
    polynomials SR doesn't take (over a finite field)."""
    if type(x).__name__ not in _POLYNOMIALS:
        return _ffmat()._sr_entry(x)
    SR = _sa().SR
    try:
        return SR(x._num) / SR(x._den) if hasattr(x, "_den") else SR(x)
    except TypeError:
        raise TypeError("unable to find a common ring for all elements")


def _in_ring(P, r):
    """The matrix or vector r over the ring of polynomials P; any other r
    as it is."""
    if isinstance(r, Matrix):
        if r._poly is not P:
            r = _loose_matrix([[P(x) for x in row] for row in r._rows], r.ncols())
            r._poly = P
    elif isinstance(r, Vector) and r._ring is not P:
        r = Vector([P(x) for x in r])
        r._ring = P
    return r


def _finite_scale(R, S):
    """The ring of a matrix over R, polynomials over QQ or QQ itself, times
    a scalar of S, a finite field or polynomials over one: Sage reads the
    rationals there (z*identity_matrix(QQ, 2), z over GF(7)); else None."""
    sa, f = _sa(), _ffmat()
    if R is sa.QQ:
        return S if f._poly_ring(S) and hasattr(S, "variable_name") and f._is_ff(S.base_ring()) else None
    if f._is_ff(S) and getattr(R, "base_ring", lambda: None)() is sa.QQ:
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
            R, S = self.base_ring(), b.base_ring()
            if not (R is S or R is _sa().SR or S is _sa().SR):
                P = _ffmat()._meet_ring(R, S)
                if P is None:
                    raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (self.parent(), b.parent()))
                self, b = (_in_ring(P, _plain_over(A)) for A in (self, b))
                return type(self).solve_right.__wrapped__(self, b, check, extend=extend)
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
        if isinstance(self, SeriesVector) or isinstance(o, (SeriesVector, str)) or type(o) in (float, complex) or o is None or whole and op == "/" or not whole and isinstance(o, (list, tuple)):
            return f(self, o)
        sa, m = _sa(), _ffmat()
        R = R or self.base_ring()
        S = o.base_ring() if whole else sa.ZZ if isinstance(o, int) else sa.QQ if isinstance(o, _F) else m._scalar_parent(o)
        if S is None or R is sa.SR or S is sa.SR or any(m._tower(X) or m._tower(getattr(X, "base_ring", int)()) for X in (R, S)):
            return f(self, o)
        if op == "/":
            # (times the inverse in its own ring, as Sage; an integer's in the finite field or Z/n of the matrix's polynomials)
            B = getattr(R, "base_ring", lambda: None)()
            if S is sa.ZZ and B is not None and m._is_ff(B):
                o, S = B(o), B
        if op == "/":
            o = sa.QQ(1) / sa.QQ(o) if S is sa.ZZ or S is sa.QQ else 1 / o
            S = m._scalar_parent(o)
        P = m._meet_ring(R, S)
        if P is None and not whole and op in "*/":
            P = _finite_scale(R, S)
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
        c = P(o)
        if not isinstance(self, Matrix) and not getattr(self, "_is_ffmatrix", False):
            return _in_ring(P, Vector([P(x) * c for x in self])) if op in "*/" else f(self, o)
        rows = self._rows
        if op in "*/":
            rows = [[P(x) * c for x in r] for r in rows]
        else:
            if c and self.nrows() != self.ncols():
                raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % ((op, S, self.parent()) if left else (op, self.parent(), S)))
            sign, c = (-1, c) if left and op == "-" else (1, -c if op == "-" else c)
            rows = [[P(x) * sign + c if i == j else P(x) * sign for j, x in enumerate(r)] for i, r in enumerate(rows)]
        M = _loose_matrix(rows, self.ncols())
        M._poly = P
        return M
    return g


def _plain_over(A):
    """The matrix or vector A as one that can hold polynomials."""
    if isinstance(A, (Matrix, Vector)):
        return A
    if getattr(A, "_is_ffmatrix", False):
        return _loose_matrix(A._rows, A.ncols())
    return Vector(list(A))


def _substituted(P, xs, args, kw):
    """The elements xs of the ring of polynomials (or fractions) P with
    values for its variables: a dict {variable: value}, names, or a value
    for a single variable; one that isn't P's changes nothing."""
    R = P.ring() if type(P).__name__ == "_FractionField" and hasattr(P, "ring") else P
    values = {str(k): v for k, v in args[0].items()} if args and isinstance(args[0], dict) else {}
    if not hasattr(R, "variable_name") or type(R).__name__ == "MPolynomialRing_":
        return [x.subs(*args, **kw) for x in xs]
    name = R.variable_name()
    if args and not isinstance(args[0], dict):
        values[name] = args[0]
    values.update(kw)
    if name not in values:
        return list(xs)
    return [_value(x, (values[name],)) for x in xs]


def _value(x, args):
    """The polynomial or fraction of polynomials x at args, a quotient of
    integers in QQ (1/t at t = 3 was the float 1/3)."""
    if not hasattr(x, "_den"):
        return x(*args)
    a, b = x._num(*args), x._den(*args)
    return _sa().QQ(a) / b if isinstance(a, int) and isinstance(b, int) else a / b


def _exact_ring(P):
    """Whether the ring of polynomials (or fractions) P has exact coefficients."""
    R = P.ring() if type(P).__name__ == "_FractionField" else P
    return _ffmat()._ring_class(R.base_ring()) != "num"


def _values(P, xs, args):
    """The vector of the elements xs of P, polynomials or their fractions,
    at args: over the ring where the coefficients and args meet, as Sage
    (it was over P, where the values of another variable aren't)."""
    f, field = _ffmat(), type(P).__name__ == "_FractionField"
    if any(_is_sr_scalar(a) for a in args):
        return _sa().vector([_value(x, args) for x in xs])
    B = (P.ring() if field else P).base_ring()
    for a in args:
        S = f._scalar_parent(a)
        try:
            B = None if S is None else f._meet_ring(B, S)
        except NotImplementedError:
            if f._ring_class(S) != "num":
                raise
            # (an embedded number field at a decimal: each coefficient by its decimal value)
            return _sa().vector(S, [_at(x, S, a) for x in xs])
        if B is None:
            raise TypeError("no common ring of the coefficients and %s" % (_sa()._str_preview(a, quote=False),))
    if field:
        B = _sa().QQ if B is _sa().ZZ else B.fraction_field() if type(B).__name__ == "MPolynomialRing_" or f._poly_ring(B) and type(B).__name__ != "_FractionField" else B
    if not field and len(args) == 1 and hasattr(P, "variable_name") and type(P).__name__ != "MPolynomialRing_" and B is not P.base_ring():
        return _sa().vector(B, [_at(x, B, args[0]) for x in xs])
    return _sa().vector(B, [_value(x, args) for x in xs])


def _called(v, args, kw):
    """The vector v of polynomials at args, a dict {variable: value} or
    names; a name that isn't a variable changes nothing."""
    P = v._ring
    if args and isinstance(args[0], dict):
        args, kw = (), dict({str(k): c for k, c in args[0].items()}, **kw)
    if not kw:
        return _values(P, list(v), args) if args else v
    names = [str(g) for g in _ffmat()._numerators(P).gens()]
    given = [n for n in names if n in kw]
    if args or not given:
        return _values(P, list(v), args) if args else Vector(list(v))
    if len(names) == 1:
        return _values(P, list(v), (kw[names[0]],))
    return _sa().vector([x(**{n: kw[n] for n in given}) for x in v])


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
    w = Vector([P(x) if _inexact_parent(x) is None or not _exact_ring(P) else P(_sa().QQ(x)) for x in _substituted(P, list(v), args, kw)])
    w._ring = P
    return w
