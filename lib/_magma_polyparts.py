"""Evaluate, and the parts of a polynomial, in Magma mode: terms and content, roots, support, squarefree part,
divisibility and interpolation; the characteristic and the minimal polynomial of a matrix.  Loaded on first use.

Rewritten from public sources: Magma 2.18's printed answers.  The algorithms are derived beside the code."""

import _magma as _m
import _magma_ratfun as _rf
from _magma import (MRange, MReal, MSeq, MTuple, MagmaError, Parent, _Fraction, _MFFMat, _MFFPoly,
                    _MFinField, _MFunRat, _MFunRatElt, _MMatrix, _MModMat, _NFElt, _MResElt, _QQ, _UNDEF, _ZZ,
                    _bad_types, _ff_into, _ffpoly_ring, _ffwrap, _fun_field, _incompatible, _int,
                    _is_ff, _located, _m_num, _multi, _num, _poly_admit, _qelt, _sa, _smat, _sp, _zq_poly, _zq_ring)


def _bad(name, args):
    return _bad_types(name, args, _located(name))


def _is_poly(f):
    """A polynomial in one variable over the integers, the rationals or a finite field."""
    return isinstance(f, _MFFPoly) or _zq_poly(f)


def _coefs(f):
    return f.p._c if isinstance(f, _MFFPoly) else f._c


def _with(f, cs):
    """The polynomial of f's ring with the coefficients cs, elements of its coefficient ring."""
    return _MFFPoly(f.R, f.R.P(cs)) if isinstance(f, _MFFPoly) else f.parent()(cs)


def _coefficient(f, c):
    """The coefficient c of f as Magma's element of its coefficient ring."""
    return c if isinstance(f, _MFFPoly) else _qelt(c) if f._ring._base is _sp.QQ else int(c)


def _nonzero(name, f):
    if not _coefs(f):
        raise MagmaError("Argument 1 is not non-zero", "'%s'" % name, True, _located(name))


# ------------------------------------------------------------------ Evaluate

_WHERE = "'Evaluate'"


def _rings():
    return MagmaError("Incompatible rings", _WHERE, True, _located("Evaluate"))


def _no_field():
    return MagmaError("Field of fractions for result does not exist", _WHERE, True, _located("Evaluate"))


def _no_inverse():
    return MagmaError("Evaluated denominator is not invertible", _WHERE, True, _located("Evaluate"))


def evaluate(args):
    if not 2 <= len(args) <= 3:
        raise _bad("Evaluate", args)
    f = args[0]
    if isinstance(f, _m._MMPoly):
        return _evaluate_many(args)
    if len(args) == 3:
        raise _bad("Evaluate", args)
    x = args[1]
    if isinstance(f, _MFunRatElt):
        return evaluate_quotient(f, x)
    if not _is_poly(f):
        if isinstance(f, _m._MCoeffPoly):
            raise MagmaError("Evaluate of this polynomial is not supported yet", _WHERE, True)
        raise _bad("Evaluate", args)
    _check_point(f, x)
    return _value_at(f, x)


def _check_point(f, x):
    """Refuse an x that is no element of a ring (a matrix is one if it is square)."""
    if isinstance(x, bool) or not (
            _num(x) or _is_ff(x) or isinstance(x, (MReal, _MResElt, _NFElt, _MFunRatElt, _m._MMPoly, _m._MCoeffPoly, _m._MAnalytic, _MFFPoly, _sp.Polynomial))
            or isinstance(x, _smat.Matrix) and x.nrows() == x.ncols() and not isinstance(x, _MModMat)
            or isinstance(x, _MFFMat) and x.is_square() and not x.mod):
        if isinstance(x, (_m._MADE)) if _m._MADE else False:
            raise MagmaError("evaluating a polynomial at a %s is not supported yet" % _m._type_of(x), _WHERE, True)
        raise _bad("Evaluate", (f, x))


def _value_at(f, x):
    """f(x) in the ring of x, extended by the ring of f's coefficients."""
    if isinstance(f, _MFFPoly):
        return _finite_at(f, x)
    over_q = f._ring._base is _sp.QQ
    if _num(x):
        r = _at_number(f, x)
        return _qelt(r) if over_q or isinstance(x, _Fraction) else int(r)
    if _zq_poly(x):
        if over_q and x._ring._base is _sp.ZZ:
            raise _rings()
        return _compose(f, x)
    if _is_ff(x):
        if over_q:
            raise _rings()
        F = _ffwrap(x.parent())
        return _m._ffp_eval(_reduce(f, F), x, _WHERE)
    if isinstance(x, _MFFPoly):
        if over_q:
            raise _rings()
        return _m._ffp_eval(_reduce(f, x.R.F), x, _WHERE)
    if isinstance(x, _MFFMat):
        if over_q:
            raise _rings()
        return _m._ffp_eval(_reduce(f, x.F), x, _WHERE)
    if isinstance(x, _MFunRatElt):
        if over_q and x.F._char:
            raise _rings()
        F = x.F
        return _MFunRatElt(F, _at_fraction(F, _constants(F, f), x.v, max(len(f._c) - 1, 0)))
    if isinstance(x, _smat.Matrix):
        return _at_matrix(f, x, over_q)
    if isinstance(x, _MResElt):
        if over_q:
            raise _rings()
        r = 0
        for c in reversed(f._c):
            r = (r * int(x.v) + int(c)) % x.R.m
        return x.R._magma_coerce(r)
    if isinstance(x, _m._MMPoly) and over_q and x.R.base is not _QQ:
        raise _rings()
    return _horner(f, x)


def _at_number(f, x):
    """f(x) for a number x, exactly.  Horner's rule on halves: f = g + x^k h keeps the factors of one size."""
    if len(f._c) < 2:
        return f._c[0] if f._c else 0
    x = _Fraction(x)
    p, q = int(x.numerator), int(x.denominator)
    n = len(f._c) - 1
    if q == 1 and abs(p) <= 1:
        return sum(f._c) if p == 1 else f._c[0] if p == 0 else sum(-c if i & 1 else c for i, c in enumerate(f._c))
    size = max(abs(p).bit_length(), q.bit_length())
    if n * size > 1 << 20:
        _poly_admit(4 * n * (size + 8) // 8 * max(1, n.bit_length()), "Evaluating a polynomial of degree %d" % n)
    # over one common denominator L: L*q^n*f(p/q) = sum of (L c_i) p^i q^(n-i)
    L = 1
    for c in f._c:
        d = int(c.denominator)
        if L % d:
            L = L // _m._math.gcd(L, d) * d
    cs = [int(c.numerator) * (L // int(c.denominator)) for c in f._c]
    # (pairs: c0*q + c1*p with (p, q) squared at each level)
    n += 1
    top = 0  # (the power of q that the last block lacks)
    a, b, span = p, q, 1
    while len(cs) > 1:
        cs = [cs[i] * b + cs[i + 1] * a if i + 1 < len(cs) else cs[i] * b for i in range(0, len(cs), 2)]
        a, b, span = a * a, b * b, span * 2
    return _Fraction(cs[0], L * q ** (span - 1)) if q > 1 or L > 1 else cs[0]


def _reduce(f, F):
    """f, over the integers, as a polynomial over the finite field F."""
    R = _ffpoly_ring(F)
    return _MFFPoly(R, R.P([F.K(int(c)) for c in f._c]))


def _constants(F, f):
    """f's coefficients as constants of the ring behind the function field F."""
    if F._char:
        return [F._ground.K(int(c)) if not _is_ff(c) else c for c in _coefs(f)]
    return [_m._Rational(c) for c in f._c]


def _at_fraction(F, cs, v, m):
    """The sum of cs[i] n^i d^(m-i) over d^m, for v = n/d in the function field F and m >= the degree: in lowest terms
    when cs[m] isn't 0, for n^m is prime to d."""
    n, d = v._num, v._den
    return _rf._Frac(_homogeneous(F, cs, n, d, m), d ** m if m else F._one)


def _homogeneous(F, cs, n, d, m):
    """The sum of cs[i] n^i d^(m-i), len(cs) <= m + 1, by halves."""
    B = F._backend_ring
    cs = [B([c]) if c else B([]) for c in cs]
    degree = m * max(len(n._c), len(d._c), 1)
    bits = 1 if F._char else m * max([1] + [abs(int(c.numerator)).bit_length() + int(c.denominator).bit_length() for p in (n, d) for c in p._c])
    _poly_admit(32 * (degree + 1) * (8 + bits // 8), "A rational function of degree %d" % degree)
    if not cs:
        return B([])
    k, a, b = m + 1, n, d
    # (level by level: blocks of 2^j coefficients, a block of w of them a form of degree w - 1; the last one is raised
    # to the full degree m with a power of d)
    blocks = [(c, 1) for c in cs]
    while len(blocks) > 1:
        out = []
        for i in range(0, len(blocks), 2):
            if i + 1 == len(blocks):
                out.append(blocks[i])
                continue
            (g, u), (h, w) = blocks[i], blocks[i + 1]
            # g + (n/d)^u h, over d^(u+w-1)
            out.append((g * d ** w + h * a, u + w))
        blocks, a = out, a * a if len(out) > 1 else a
    g, w = blocks[0]
    return g * d ** (k - w) if k > w else g


def _compose(f, x):
    """f(x) for polynomials over the integers or the rationals, x's ring kept: by halves, f = g + X^k h."""
    R = x.parent()
    if len(f._c) < 2 or len(x._c) < 2:
        c = _at_number(f, x._c[0] if x._c else 0) if len(f._c) > 1 else f._c[0] if f._c else 0
        return R([c])
    n = len(f._c) - 1
    e = len(x._c) - 1
    bits = lambda p: max(abs(int(c.numerator)).bit_length() + int(c.denominator).bit_length() for c in p._c)
    size = bits(f) + n * (bits(x) + e.bit_length() + 1 if any(x._c[:-1]) or x._c[-1] != 1 else 0)
    _poly_admit(32 * (n * e + 1) * (8 + size // 8), "A polynomial of degree %d" % (n * e))
    if not any(x._c[:-1]):
        # (c X^e: the powers of c beside the coefficients)
        c, p, out = x._c[-1], 1, [0] * (n * e + 1)
        for i, a in enumerate(f._c):
            out[i * e] = a * p
            p = p * c
        return R(out)
    blocks = [R([a]) for a in f._c]
    p = x
    while len(blocks) > 1:
        blocks = [blocks[i] + blocks[i + 1] * p if i + 1 < len(blocks) and blocks[i + 1] else blocks[i] for i in range(0, len(blocks), 2)]
        if len(blocks) > 1:
            p = p * p
    return blocks[0]


def _horner(f, x):
    """f(x) by Horner's rule with Magma mode's own + and *, in x's parent."""
    P = Parent(x)
    into = lambda c: _m._coerce(P, _m_num(c) if f._ring._base is _sp.ZZ else _qelt(c))
    cs = f._c
    if len(cs) < 2:
        return into(cs[0] if cs else 0)
    r = into(cs[-1])
    for c in reversed(cs[:-1]):
        r = _m._mul(r, x)
        if c:
            r = _m._add(r, into(c))
    return r


def _at_matrix(f, M, over_q):
    """f(M) for a square matrix M over a ring of characteristic 0 or a function field."""
    B, n = _rf.matrix_ring(M) or M._base, M.nrows()
    if over_q and B is _sa.ZZ:
        M = _MMatrix(_sa.QQ, [[_sa.QQ(x) for x in row] for row in M._rows], n)
        B = _sa.QQ
    into = _entry_ring(B)
    if into is None:
        raise MagmaError("evaluating a polynomial at a matrix over this ring is not supported yet", _WHERE, True)
    try:
        cs = [into(c) for c in f._c]
    except _NoPlace:
        raise _rings()
    d = len(cs) - 1
    if B in (_sa.ZZ, _sa.QQ):
        # (an entry of f(M): below (d + 1) |f| (n |M|)^d, over the d-th power of a common denominator)
        size = lambda xs: max([1] + [abs(int(x.numerator)).bit_length() + int(x.denominator).bit_length() for x in xs])
        _poly_admit(n * n * (64 + (size(cs or [0]) + max(d, 1) * (size([x for r in M._rows for x in r]) + n.bit_length() + 1)) // 8), "Evaluating a polynomial at a matrix")
    zero = into(0)
    _made = lambda rows: _MMatrix(B if B in (_sa.ZZ, _sa.QQ) else _sa.SR, rows, n)
    scalar = lambda c: [[c if i == j else zero for j in range(n)] for i in range(n)]
    if d < 1 or not n:
        return _made(scalar(cs[0] if cs else zero))
    rows = [list(r) for r in _scaled(M._rows, cs[-1])]
    for k in range(d - 1, -1, -1):
        for i in range(n):
            rows[i][i] = rows[i][i] + cs[k]
        if k:
            rows = [list(r) for r in _m._mul(_made(rows), M)._rows]
    return _made(rows)


class _NoPlace(Exception):
    pass


def _scaled(rows, c):
    return rows if c == 1 else [[c * x for x in r] for r in rows]


def _entry_ring(B):
    """The map that takes a number into the matrix ring's base B, or None for a base not known here."""
    if B is _sa.ZZ:
        return int
    if B is _sa.QQ:
        return lambda c: _sa.QQ(_Fraction(c))
    if isinstance(B, _MFunRat):
        def into(c):
            v = _rf.meet_value(B, c)
            if v is None:
                raise _NoPlace
            return _MFunRatElt(B, v)
        return into
    if isinstance(B, _sp.PolynomialRing_):
        def into(c):
            if B._base is _sp.ZZ and _Fraction(c).denominator != 1:
                raise _NoPlace
            return B([c])
        return into
    return None


def _finite_at(f, x):
    """f(x), f over a finite field: x an integer, an element or a polynomial of its characteristic, a matrix over the
    integers or over a field of it, an element of the function field over its prime field."""
    F = f.R.F
    if _int(x) or _is_ff(x):
        if _is_ff(x) and _ffwrap(x.parent()).p != F.p:
            raise _rings()
        return _m._ffp_eval(f, x, _WHERE)
    if isinstance(x, _MFFPoly):
        if x.R.F.p != F.p:
            raise _rings()
        if x.R is not f.R:
            if x.R.F.n % F.n:
                raise _rings()
            f = _into_ring(f, x.R)
        return _m._ffp_eval(f, x, _WHERE)
    if isinstance(x, _MFFMat):
        if x.F is not F:
            if x.F.p != F.p or x.F.n % F.n:
                raise _rings()
            f = _into_ring(f, _ffpoly_ring(x.F))
        return _m._ffp_eval(f, x, _WHERE)
    if isinstance(x, _smat.Matrix) and x._base is _sa.ZZ:
        rows = [[F.K(int(c)) for c in r] for r in x._rows]
        return _m._ffp_eval(f, _MFFMat(F, _m._sffmat.FFMatrix(F.K, rows)), _WHERE)
    if isinstance(x, _MFunRatElt) and x.F._ground is F:
        return _MFunRatElt(x.F, _at_fraction(x.F, list(f.p._c), x.v, max(len(f.p._c) - 1, 0)))
    if isinstance(x, _m._MMPoly) and x.R.base is F:
        r = x.R._magma_coerce(0)
        for c in reversed(f.p._c):
            r = _m._add(_m._mul(r, x), x.R._magma_coerce(c))
        return r
    raise _rings()


def _into_ring(f, R):
    """f in the polynomial ring R over a larger finite field."""
    paid = []
    cs = [_ff_into(R.F, c, paid, _WHERE) for c in f.p._c]
    if None in cs:
        raise _rings()
    return _MFFPoly(R, R.P(cs))


def evaluate_quotient(f, x):
    """f(x) for a rational function f, in the field of fractions of the ring of x."""
    _check_point(f, x)
    F = f.F
    n, d = F._parts(f.v)
    if isinstance(x, _MFunRatElt) or _is_poly(x):
        return _quotient_at_function(f, n, d, x)
    matrix = isinstance(x, (_smat.Matrix, _MFFMat))
    if matrix or isinstance(x, _MResElt):
        # (is there a common ring?  The matrices have no field of fractions, nor a ring with zero divisors.)
        K = x.F if isinstance(x, _MFFMat) else x._base if matrix else x.R
        if F._ground is not _ZZ and not (K is F._ground if isinstance(K, _MFinField) else matrix and (
                K is _sa.ZZ or not F._char and not (isinstance(K, _MFunRat) and K._ground is not F._ground))):
            raise _rings()
        raise _no_field()
    if isinstance(x, _m._MMPoly):
        raise MagmaError("a rational function in several variables is not supported yet", _WHERE, True)
    u, v = _value_at(n, x), _value_at(d, x)
    if not v if not isinstance(v, MReal) else v.m == 0:
        raise _no_inverse()
    if _num(u) and _num(v):
        return _qelt(_Fraction(u) / _Fraction(v))
    return _m._div(u, v)


def _quotient_at_function(f, n, d, x):
    if isinstance(x, _MFunRatElt):
        G, v = x.F, x.v
    else:
        ground = _rf._ground_of(x)
        if ground is None:
            if f.F._ground is _QQ or f.F._char not in (0, x.R.F.p):
                raise _rings()
            raise MagmaError("a quotient of polynomials over %s is not supported yet" % _m._gf_name(x.R.F), _WHERE, True)
        G = _fun_field(ground)
        v = _rf._poly_value(G, x)
    k = f.F._ground
    # (x's field takes f's coefficients: those over the integers go anywhere, those over the rationals into a field
    # over the integers too, but a polynomial over the integers doesn't)
    if k is _QQ and (G._char or _zq_poly(x) and x._ring._base is _sp.ZZ) or f.F._char and G._ground is not k:
        raise _rings()
    if G._char and not f.F._char:
        n, d = _reduce(n, G._ground), _reduce(d, G._ground)
        if not d.p._c:
            raise _no_inverse()
    cn, cd = _constants(G, n), _constants(G, d)
    m = max(len(cn), len(cd), 1) - 1
    den = _homogeneous(G, cd, v._num, v._den, m)
    if not den:
        raise _no_inverse()
    return _MFunRatElt(G, _rf._Frac(_homogeneous(G, cn, v._num, v._den, m), den))


def _evaluate_many(args):
    """Evaluate(f, [x, y, ..]), Evaluate(f, <x, y, ..>) and Evaluate(f, v, x) for f in several variables."""
    f, R = args[0], args[0].R
    if len(args) == 3:
        v, x = args[1:]
        i = _variable("Evaluate", f, v, args)
        try:
            y = R._magma_coerce(x)
        except MagmaError:
            y = None
            if isinstance(R.base, _MFinField) and isinstance(x, _Fraction) and x.denominator % R.base.p:
                y = R._magma_coerce(R.base._magma_coerce(x))
        if y is None:
            raise MagmaError("Argument 3 not coercible into coefficient ring", _WHERE, True, _located("Evaluate"))
        return _substitute(f, i, y)
    xs = args[1]
    if not isinstance(xs, (MSeq, MRange, MTuple)):
        raise _bad("Evaluate", args)
    if _m._more().size(xs) != R.n if isinstance(xs, MRange) else len(xs) != R.n:
        raise MagmaError("Argument 2 must have length %d" % R.n, _WHERE, True, _located("Evaluate"))
    xs = list(xs)
    if any(x is _UNDEF for x in xs):
        raise MagmaError("Undefined sequence element", _WHERE, True, _located("Evaluate"))
    for k, x in enumerate(xs):
        if isinstance(x, (bool, str)) or not (_num(x) or _is_ff(x) or isinstance(x, (
                MReal, _MResElt, _NFElt, _MFunRatElt, _m._MMPoly, _m._MCoeffPoly, _m._MAnalytic, _MFFPoly, _sp.Polynomial))):
            if isinstance(args[1], MTuple):
                raise MagmaError("Tuple entry %d is not a ring element" % (k + 1), _WHERE, True, _located("Evaluate"))
            raise _bad("Evaluate", args)
    base = R.base
    one = base.K(1) if isinstance(base, _MFinField) else _qelt(1) if base is _QQ else 1

    def together(items):
        # the items in their common universe, or None where they have none
        try:
            return list(_m._seq(items))
        except MagmaError as e:
            if "not supported yet" in str(e):
                raise
            return None
    if isinstance(args[1], MTuple):
        for k in range(len(xs)):
            if together([one] + xs[:k + 1]) is None:
                raise MagmaError("Tuple entry %d is not compatible" % (k + 1), _WHERE, True, _located("Evaluate"))
    # (the ring of the value is the universe of the point and of the coefficient ring; where these two don't meet, a
    # sequence's own universe, into which the coefficients go by value)
    other = next((x.R for x in xs if isinstance(x, _m._MMPoly) and x.R.base is not base), None)
    if other is not None:
        # (a ring in several variables over another coefficient ring: the coefficients go there by value)
        pool = together(xs + [other._magma_coerce(1)])
    else:
        pool = together(xs + [one])
    forced = pool is None
    if forced:
        if isinstance(args[1], MTuple):
            raise _rings()
        one = xs[0]
    else:
        xs, one = pool[:-1], pool[-1]
    U = Parent(one)

    def scalar(c):
        c = _coefficient_of(base, c)
        try:
            if other is not None and U is other:
                c = _by_value(other.base, c)
            if isinstance(base, _MFinField) and not _takes(U, base.p):
                raise ValueError
            return _m._coerce(U, c)
        except (MagmaError, TypeError, ValueError, ZeroDivisionError) as e:
            if "not supported yet" in str(e):
                raise
            raise MagmaError("Illegal coercion", _WHERE, True, _located("Evaluate"))
    if all(_num(x) for x in xs) and not forced and not isinstance(base, _MFinField):
        return _numbers_at(f, xs, U)
    powers = [{0: None} for _ in xs]

    def power(i, e):
        known = powers[i]
        if e not in known:
            known[e] = _m._pow(xs[i], e)
        return known[e]
    total = _m._coerce(U, 0)
    for e, c in f.p._terms():
        t = scalar(c)
        for i, k in enumerate(e):
            if k:
                t = _m._mul(t, power(i, k))
        total = _m._add(total, t)
    return total


def _by_value(ground, c):
    """The number or finite field element c in ground, the integers, the rationals or a prime field; ValueError if it has
    no place there (an element of a finite field has none among the rationals)."""
    if _is_ff(c):
        if ground is _QQ or isinstance(ground, _MFinField) and ground.p != _ffwrap(c.parent()).p:
            raise ValueError
        return c if isinstance(ground, _MFinField) else int(c)
    c = _Fraction(int(c.numerator), int(c.denominator))
    if isinstance(ground, _MFinField):
        return ground.K(c.numerator) / ground.K(c.denominator)
    if ground is _ZZ:
        if c.denominator != 1:
            raise ValueError
        return int(c)
    return _qelt(c)


def _takes(U, p):
    """Whether Magma puts an element of GF(p) into the ring U by its value: into rings over the integers, where it is the
    integer it lifts to, and those of characteristic p; the rings over the rationals or the reals take none."""
    ground = U.base if isinstance(U, _m._MMRing) else U.F if isinstance(U, _m._MFFPolyRing) else U._ground if isinstance(U, _MFunRat) else U
    if isinstance(ground, _sp.PolynomialRing_):
        return ground._base is _sp.ZZ
    if isinstance(ground, _m._MResRing):
        return ground.m % p == 0
    return ground is _ZZ or isinstance(ground, _MFinField) and ground.p == p


def _numbers_at(f, xs, U):
    """f at numbers, exactly."""
    bits = max(int(x.numerator).bit_length() + int(x.denominator).bit_length() for x in xs) * max(0, f._magma_degree())
    _poly_admit(max(64, len(f.p) * (32 * len(xs) + bits // 4)), "A multivariate polynomial computation")
    known = {}
    total = 0
    for e, c in f.p._terms():
        t = c
        for i, k in enumerate(e):
            if k:
                if (i, k) not in known:
                    known[i, k] = xs[i] ** k
                t = t * known[i, k]
        total = total + t
    return _qelt(total) if U is _QQ else int(total)


def _coefficient_of(base, c):
    return int(c) if base is _ZZ else _qelt(c) if base is _QQ else base.K(int(c)) if type(c) is int else c


def _variable(name, f, v, args):
    """The place (from 0) of the variable v of f's ring: a variable itself, or its number."""
    R = f.R
    if _int(v):
        if not 1 <= v <= R.n:
            raise MagmaError("Value for variable number (%d) should be in the range [1..%d]" % (v, R.n), "'%s'" % name, True, _located(name))
        return int(v) - 1
    if not isinstance(v, _m._MMPoly):
        raise _bad(name, args)
    if v.R is not R:
        raise MagmaError("Arguments are not compatible", "'%s'" % name, True, _located(name))
    if not (v.p.is_monomial() and v.p.degree() == 1):
        raise MagmaError("Argument 2 is not a variable", "'%s'" % name, True, _located(name))
    return next(i for e, c in v.p._terms() for i, k in enumerate(e) if k)


def _substitute(f, i, y):
    """f with y, a polynomial of its ring, for the variable i: Horner's rule in that variable."""
    R = f.R
    parts = {}
    for e, c in f.p._terms():
        parts.setdefault(e[i], {})[e[:i] + (0,) + e[i + 1:]] = c
    if not parts:
        return f
    r, at = None, 0
    for k in sorted(parts, reverse=True):
        g = _m._MMPoly(R, f.p._new(parts[k]))
        r = g if r is None else _m._add(_m._mul(r, _m._pow(y, at - k)), g)
        at = k
    return _m._mul(r, _m._pow(y, at)) if at else r


# ------------------------------------------------------------------ negative powers over the integers and the rationals

def negative_power(f, n, op, pos):
    """f^n and f ^:= n for n < 0: only ^:= has a value, for a unit of the ring."""
    if op != "^:=":
        raise MagmaError("Argument 2 (%d) should be >= 0" % n, "'%s'" % op, True, pos)
    cs = f._c
    if len(cs) != 1 or f._ring._base is _sp.ZZ and cs[0] not in (1, -1):
        raise MagmaError("Argument 1 is not invertible", "'^:='", True, pos)
    g = f if f._ring._base is _sp.ZZ else f.parent()([1 / _sa.QQ(cs[0])])
    return _m._zq_power(g, -n, op, pos)


# ------------------------------------------------------------------ terms and content

def terms(name, f):
    if isinstance(f, _m._MMPoly):
        return f.terms()
    if not _is_poly(f):
        raise _bad(name, (f,))
    zero = f.R.F.K(0) if isinstance(f, _MFFPoly) else 0
    cs = _coefs(f)
    _admit_list(sum(i + 1 for i, c in enumerate(cs) if c), name)
    return MSeq([_with(f, [zero] * i + [c]) for i, c in enumerate(cs) if c], Parent(f))


def monomials(name, f):
    if isinstance(f, _m._MMPoly):
        return f.monomials()
    if not _is_poly(f):
        raise _bad(name, (f,))
    zero, one = (f.R.F.K(0), f.R.F.K(1)) if isinstance(f, _MFFPoly) else (0, 1)
    n = len(_coefs(f))
    _admit_list(n * (n + 1) // 2, name)
    return MSeq([_with(f, [zero] * i + [one]) for i in range(n)], Parent(f))


def _admit_list(slots, name):
    if slots > 1 << 16:
        _poly_admit(24 * slots, "%s of this polynomial" % name)


def leading_monomial(f):
    if not isinstance(f, _m._MMPoly):
        raise _bad("LeadingMonomial", (f,))
    if not f.p:
        raise MagmaError("Argument 1 is not non-zero", "'LeadingMonomial'", True, _located("LeadingMonomial"))
    e, _ = next(iter(f.p._terms()))
    return _m._MMPoly(f.R, f.p._new({e: _unit(f)}))


def _unit(f):
    """1 as f, a polynomial in several variables, keeps it among its coefficients: over GF(p) these are integers."""
    base = f.R.base
    return _sa.QQ(1) if base is _QQ else 1


def content(name, f):
    """The content of f and what is left of it: over the integers the greatest common divisor of the coefficients; over a
    field 1, and 0 for 0."""
    many = isinstance(f, _m._MMPoly)
    if not many and not _is_poly(f):
        raise _bad(name, (f,))
    base = f.R.base if many else f.R.F if isinstance(f, _MFFPoly) else _ZZ if f._ring._base is _sp.ZZ else _QQ
    cs = list(f.p._d.values()) if many else _coefs(f)
    if base is not _ZZ:
        c = base.K(1 if len(cs) else 0) if isinstance(base, _MFinField) else _qelt(1 if len(cs) else 0)
        return c, f
    g = 0
    for c in cs:
        g = _m._math.gcd(g, int(c))
        if g == 1:
            break
    if g < 2:
        return g, f
    if many:
        return g, _m._MMPoly(f.R, f.p._new({e: int(c) // g for e, c in f.p._terms()}))
    return g, _with(f, [int(c) // g for c in cs])


def one(name, args):
    """The intrinsic `name` of one argument."""
    if len(args) == 2 and isinstance(args[0], _m._MMPoly) and isinstance(args[1], _m._MMPoly) and name in (
            "Terms", "Content", "PrimitivePart", "Reductum", "TrailingTerm", "TrailingCoefficient") or (
            name in ("Content", "Support") and args and isinstance(args[0], (_smat.Matrix, _MFFMat))):
        raise MagmaError("%s with these arguments is not supported yet" % name, "'%s'" % name, True)
    if len(args) != 1:
        raise _bad(name, args)
    f = args[0]
    if name in ("ContentAndPrimitivePart", "Contpp"):
        return _multi(list(content(name, f)))
    if name in ("Content", "PrimitivePart"):
        return content(name, f)[name == "PrimitivePart"]
    if name in ("Terms", "Monomials"):
        return (terms if name == "Terms" else monomials)(name, f)
    if name in ("TrailingTerm", "TrailingCoefficient"):
        return trailing(name, f, name == "TrailingTerm")
    return {"LeadingMonomial": leading_monomial, "IsMonic": is_monic, "Reductum": reductum, "Exponents": exponents,
            "Support": support, "SquarefreePart": squarefree_part}[name](f)


# ------------------------------------------------------------------ parts

def has_root(args):
    """HasRoot(f) and HasRoot(f, R): whether f has a root in R, and one: 0 if it is a root; else over the integers
    and the rationals the least, over a finite field the first that Roots lists."""
    name = "HasRoot"
    if not 1 <= len(args) <= 2 or not _is_poly(args[0]) or len(args) == 2 and not _m._is_ring(args[1]):
        raise _bad(name, args)
    f = args[0]
    own = f.R.F if isinstance(f, _MFFPoly) else _ZZ if f._ring._base is _sp.ZZ else _QQ
    R = args[1] if len(args) == 2 else own
    apart = MagmaError("Argument 1 cannot be changed to be over argument 2", "'HasRoot'", True, _located(name))
    if R is not own:
        f = _over(f, R, apart)
    cs = _coefs(f)
    if not cs:
        return _multi([True, _m._coerce(R, 0)])
    if len(cs) == 1:
        return _multi([False, _m._NOVAL])
    if not cs[0]:
        return _multi([True, _m._coerce(R, 0)])
    rs = _m._roots(f)
    if not len(rs):
        return _multi([False, _m._NOVAL])
    return _multi([True, rs[0][0]])


def _over(f, R, apart):
    """f as a polynomial over R, the integers, the rationals or a finite field; `apart` where it has no place there."""
    if R is not _ZZ and R is not _QQ and not isinstance(R, _MFinField):
        raise MagmaError("HasRoot over this ring is not supported yet", "'HasRoot'", True)
    cs = _coefs(f)
    if isinstance(f, _MFFPoly):
        if isinstance(R, _MFinField):
            if not cs:
                return _ffpoly_ring(R)._magma_coerce(0)
            if R.p != f.R.F.p:
                raise apart
            out, paid = [], []
            for c in cs:
                y = _ff_into(R, c, paid, "'HasRoot'")
                if y is None:
                    raise apart
                out.append(y)
            P = _ffpoly_ring(R)
            return _MFFPoly(P, P.P(out))
        if not cs:
            return _zq_ring(_sp.ZZ if R is _ZZ else _sp.QQ)([])
        lifts = [_m._ffsub.prime_value(c) for c in cs]
        if R is _QQ or None in lifts:
            raise apart
        return _zq_ring(_sp.ZZ)([int(c) for c in lifts])
    if isinstance(R, _MFinField):
        if any(int(c.denominator) % R.p == 0 for c in cs):
            raise apart
        P = _ffpoly_ring(R)
        return _MFFPoly(P, P.P([R.K(int(c.numerator)) / R.K(int(c.denominator)) for c in cs]))
    if R is _ZZ and any(int(c.denominator) != 1 for c in cs):
        raise apart
    return _zq_ring(_sp.ZZ if R is _ZZ else _sp.QQ)([int(c) for c in cs] if R is _ZZ else list(cs))


def is_monic(f):
    if not _is_poly(f):
        raise _bad("IsMonic", (f,))
    if not _coefs(f):
        raise MagmaError("IsMonic of the zero polynomial is not supported yet", "'IsMonic'", True)
    return bool(_coefs(f)[-1] == 1)


def reductum(f):
    if isinstance(f, _m._MMPoly):
        if not f.p:
            return f
        rest = dict(f.p._terms())
        rest.pop(next(iter(f.p._terms()))[0])
        return _m._MMPoly(f.R, f.p._new(rest))
    if not _is_poly(f):
        raise _bad("Reductum", (f,))
    _nonzero("Reductum", f)
    cs = list(_coefs(f)[:-1])
    while cs and not cs[-1]:
        cs.pop()
    return _with(f, cs)


def _last(f):
    """The last term of f in several variables, not 0: its exponents and coefficient."""
    for e, c in f.p._terms():
        pass
    return e, c


def trailing(name, f, term):
    if isinstance(f, _m._MMPoly):
        if not f.p:
            return f if term else _coefficient_of(f.R.base, _m._coerce(f.R.base, 0))
        e, c = _last(f)
        return _m._MMPoly(f.R, f.p._new({e: c})) if term else _coefficient_of(f.R.base, c)
    if not _is_poly(f):
        raise _bad(name, (f,))
    _nonzero(name, f)
    cs = _coefs(f)
    i = next(i for i, c in enumerate(cs) if c)
    return _with(f, list(cs[:i + 1])) if term else _coefficient(f, cs[i])


def _the_term(name, f):
    it = list(f.p._terms()) if len(f.p) == 1 else []
    if not it:
        raise MagmaError("Argument must be a term (polynomial with one term)", "'%s'" % name, True, _located(name))
    return it[0][0]


def exponents(f):
    if isinstance(f, _m._MMPoly):
        return MSeq([int(k) for k in _the_term("Exponents", f)], _ZZ)
    if not _is_poly(f):
        raise _bad("Exponents", (f,))
    cs = _coefs(f)
    if not cs:
        return MSeq([], _ZZ)
    i = next(i for i, c in enumerate(cs) if c)
    return MRange(i, len(cs) - 1) if i < len(cs) - 1 else MSeq([i], _ZZ)


def support(f):
    if isinstance(f, _m._MMPoly):
        return MSeq([i + 1 for i, k in enumerate(_the_term("Support", f)) if k], _ZZ)
    if not _is_poly(f):
        raise _bad("Support", (f,))
    return MSeq([i for i, c in enumerate(_coefs(f)) if c], _ZZ)


def squarefree_part(f):
    """f itself if it is squarefree, else the product of its different irreducible factors, monic over a field, primitive
    with a positive leading coefficient over the integers: f / gcd(f, f') in characteristic 0.  Over a finite field f
    of degree at least 2 always gives the monic product."""
    name = "SquarefreePart"
    if isinstance(f, _m._MMPoly):
        return _squarefree_term(f)
    if not _is_poly(f):
        raise _bad(name, (f,))
    cs = _coefs(f)
    if len(cs) < 3:
        return f
    if isinstance(f, _MFFPoly):
        r = _MFFPoly(f.R, f.R.P([f.R.F.K(1)]))
        for g, _ in _m._ffp_factor(f, name):
            r = _m._mul(r, _MFFPoly(f.R, g))
        return r
    Q = _zq_ring(_sp.QQ)
    g = Q(list(cs))
    d = g.gcd(g.derivative())
    if d.degree() < 1:
        return f
    h = (g // d).monic()
    if f._ring._base is _sp.QQ:
        return h
    L = 1
    for c in h._c:
        L = L * int(c.denominator) // _m._math.gcd(L, int(c.denominator))
    return f.parent()([int(c * L) for c in h._c])


def _squarefree_term(f):
    if not f.p:
        raise MagmaError("Argument 1 is not non-zero", "'SquarefreePart'", True, _located("SquarefreePart"))
    ts = list(f.p._terms())
    if len(ts) > 1:
        raise MagmaError("SquarefreePart of a polynomial in several variables with more than one term is not supported yet", "'SquarefreePart'", True)
    e, c = ts[0]
    base = f.R.base
    c = c if base is _QQ else (1 if c > 0 else -1) if base is _ZZ else 1
    return _m._MMPoly(f.R, f.p._new({tuple(min(k, 1) for k in e): c}))


def _zero(x):
    return not _coefs(x) if _is_poly(x) else not x.p if isinstance(x, _m._MMPoly) else not x.v if isinstance(x, _MFunRatElt) else x.m == 0 if isinstance(x, MReal) else x == 0


def is_divisible(a, b):
    """IsDivisibleBy(a, b): whether b divides a in the ring where they meet, and the quotient."""
    name = "IsDivisibleBy"
    pos = _located(name)
    ring = lambda x: _num(x) or _is_ff(x) or _is_poly(x) or isinstance(x, (_m._MMPoly, _MFunRatElt, MReal))
    if isinstance(a, _MResElt) or isinstance(b, _MResElt):
        raise MagmaError("IsDivisibleBy of residues is not supported yet", "'IsDivisibleBy'", True)
    if not (ring(a) and ring(b)):
        raise _bad(name, (a, b))
    apart = _apart_rings()
    no = _multi([False, _m._NOVAL], show=1)
    # (the quotient is printed beside true, but for two integers)
    yes = lambda q: _multi([True, q], show=1 if _int(a) and _int(b) and not isinstance(a, _Fraction) and not isinstance(b, _Fraction) else 2)
    over_zero = MagmaError("Division by zero", "'IsDivisibleBy'", True, pos)
    if isinstance(a, _m._MMPoly) or isinstance(b, _m._MMPoly):
        return _divide_many(a, b, no, over_zero)
    if _is_poly(a) or _is_poly(b):
        if isinstance(a, (_MFunRatElt, MReal)) or isinstance(b, (_MFunRatElt, MReal)):
            if isinstance(a, MReal) or isinstance(b, MReal):
                raise MagmaError("IsDivisibleBy of a real number and a polynomial is not supported yet", "'IsDivisibleBy'", True)
        else:
            return _divide_polys(a, b, no, over_zero)
    if isinstance(a, _MFunRatElt) or isinstance(b, _MFunRatElt):
        F = _rf.parent_from(a, b)
        u, v = _rf.meet_value(F, a), _rf.meet_value(F, b)
        over_q = any(isinstance(x, _Fraction) or isinstance(x, _MFunRatElt) and x.F._ground is _QQ for x in (a, b))
        if u is None or v is None or F._char and over_q:
            raise apart
        if not v:
            raise over_zero
        return yes(_MFunRatElt(F, u / v))
    if _is_ff(a) or _is_ff(b):
        for x, y in ((a, b), (b, a)):
            if _is_ff(x) and not (_int(y) or _is_ff(y) and _ffwrap(y.parent()).p == _ffwrap(x.parent()).p):
                raise apart
        K = a.parent() if _is_ff(a) else b.parent()
        if b == 0 or _int(b) and K(b) == 0:
            raise over_zero
        return yes(_m._div(K(a) if _int(a) else a, K(b) if _int(b) else b))
    if _zero(b):
        raise over_zero
    if type(a) is int and type(b) is int:
        q, r = divmod(a, b)
        return no if r else yes(q)
    return yes(_m._div(a, b) if isinstance(a, MReal) or isinstance(b, MReal) else _qelt(_Fraction(a) / _Fraction(b)))


def _apart_rings():
    """IsDivisibleBy's error for two elements of rings that don't meet: Magma doesn't give the types."""
    return MagmaError("Bad argument types", "'IsDivisibleBy'", True, _located("IsDivisibleBy"))


def _field_goes_into(K, F):
    """Whether the finite field K is F or a subfield of it: a field made by a polynomial isn't one of GF(q)'s."""
    return K is F or K.p == F.p and F.n % K.n == 0 and not _m._ff_unrelated(K, F)


def _divide_polys(a, b, no, over_zero):
    args = (a, b)
    if isinstance(a, _MFFPoly) or isinstance(b, _MFFPoly):
        R = (a if isinstance(a, _MFFPoly) else b).R
        for x in args:
            if isinstance(x, _MFFPoly) and x.R.F.n > R.F.n:
                R = x.R
        for x in args:
            if isinstance(x, _MFFPoly):
                fits = x.R is R or _field_goes_into(x.R.F, R.F)
            else:
                fits = _int(x) or _zq_poly(x) and x._ring._base is _sp.ZZ or _is_ff(x) and _field_goes_into(_ffwrap(x.parent()), R.F)
            if not fits:
                raise _apart_rings()
        f, g = (_MFFPoly(R, _m._ffp_bring(R, x, "'IsDivisibleBy'")) for x in args)
        if not g.p._c:
            raise over_zero
        if not f.p._c:
            return _multi([True, f])
        if len(f.p._c) < len(g.p._c) or _m._ffpoly_op("mod", f, g, None).p._c:
            return no
        return _multi([True, _m._ffpoly_op("div", f, g, None)])
    if any(_is_ff(x) for x in args) or any(isinstance(x, _Fraction) for x in args) and any(_zq_poly(x) and x._ring._base is _sp.ZZ for x in args):
        raise _apart_rings()
    over_z = all(type(x) is int or _zq_poly(x) and x._ring._base is _sp.ZZ for x in args)
    P = _zq_ring(_sp.ZZ if over_z else _sp.QQ)
    f, g = (P(list(x._c)) if _zq_poly(x) else P([x] if x else []) for x in args)
    if not g._c:
        raise over_zero
    if not f._c:
        return _multi([True, f])
    if len(f._c) < len(g._c):
        return no
    Q = _zq_ring(_sp.QQ)
    q, r = Q(list(f._c)).quo_rem(Q(list(g._c)))
    if r or over_z and any(int(c.denominator) != 1 for c in q._c):
        return no
    return _multi([True, P([int(c) for c in q._c] if over_z else list(q._c))])


def _divide_many(a, b, no, over_zero):
    """Division in several variables: the leading term of what is left is divided by b's leading term, step by step; the
    order of the monomials is kept by multiplication, so a multiple of b leaves nothing."""
    args = (a, b)
    R = (a if isinstance(a, _m._MMPoly) else b).R
    if isinstance(a, _m._MMPoly) and isinstance(b, _m._MMPoly) and a.R is not b.R:
        raise _incompatible("C", "IsDivisibleBy", a, b, _located("IsDivisibleBy"))
    fs = []
    for x in args:
        if not isinstance(x, _m._MMPoly):
            if _is_poly(x) or not (_int(x) or _num(x) and R.base is _QQ or _is_ff(x) and isinstance(R.base, _MFinField) and x.parent() is R.base.K):
                raise _apart_rings()
            x = R._magma_coerce(x)
        fs.append(x)
    f, g = fs
    if not g.p:
        raise over_zero
    if not f.p:
        return _multi([True, f])
    lead = lambda p: next(iter(p._terms()))
    eg, cg = lead(g.p)
    left, quo = f.p, {}
    under = pow(int(cg), -1, R.base.p) if isinstance(R.base, _MFinField) else None
    while left:
        e, c = lead(left)
        if any(i < j for i, j in zip(e, eg)):
            return no
        if R.base is _ZZ:
            c, r = divmod(int(c), int(cg))
            if r:
                return no
        else:
            c = c / cg if R.base is _QQ else int(c) * under % R.base.p
        e = tuple(i - j for i, j in zip(e, eg))
        quo[e] = c
        left = left - left._new({e: c}) * g.p
    return _multi([True, _m._MMPoly(R, f.p._new(quo))])


# ------------------------------------------------------------------ interpolation

def interpolation(args):
    """The polynomial of degree less than #I with the value V[i] at I[i]."""
    name = "Interpolation"
    if len(args) != 2 or not all(isinstance(s, (MSeq, MRange)) for s in args):
        raise _bad(name, args)
    I, V = args
    fail = lambda words: MagmaError(words, "'Interpolation'", True, _located(name))
    U, W = _m._coefficient_ring(I), _m._coefficient_ring(V)
    if U is None or W is None:
        # (a null sequence has no universe)
        raise _bad(name, args)
    size = lambda t: _m._more().size(t) if isinstance(t, MRange) else len(t)
    n = size(I)
    if n != size(V):
        raise fail("Arguments have different lengths")
    if U is _ZZ:
        raise fail("Ring is not a field")
    field = lambda R: R is _QQ or isinstance(R, _MFinField)
    if not field(U):
        raise MagmaError("Interpolation over this ring is not supported yet", "'Interpolation'", True)
    if any(x is _UNDEF for s in args for x in s):
        raise fail("Undefined sequence element")
    ff = isinstance(U, _MFinField)
    into = (lambda c: _m._coerce(U, c)) if ff else (lambda c: _sa.QQ(_Fraction(c)))
    xs = [into(x) for x in I]
    if len(set(xs)) != n:
        raise fail("Elements of argument 1 are not distinct")
    if U is not W:
        raise fail("Arguments have different rings")
    c = [into(y) for y in V]
    if not ff:
        return _zq_ring(_sp.QQ)(_interpolated(xs, c))
    # Newton's divided differences: c_j = f[x_1, .., x_j] and f = c_1 + (x - x_1)(c_2 + (x - x_2)(c_3 + ..)), with
    # f[x_i, .., x_j] = (f[x_(i+1), .., x_j] - f[x_i, .., x_(j-1)]) / (x_j - x_i)
    for j in range(1, n):
        for i in range(n - 1, j - 1, -1):
            c[i] = (c[i] - c[i - 1]) / (xs[i] - xs[i - j])
    out = []
    for k in range(n - 1, -1, -1):
        # out := out * (X - x_k) + c_k
        x = xs[k]
        new = [c[k]] + out
        for i, a in enumerate(out):
            new[i] = new[i] - a * x
        out = new
    while out and not out[-1]:
        out.pop()
    P = _ffpoly_ring(U)
    return _MFFPoly(P, P.P(out))


def _interpolated(xs, ys):
    """The coefficients for rational points, in integers.  With x_i = a_i/D and W(X) = prod (X - a_i), the polynomial
    sum y_i / W'(a_i) * W(X)/(X - a_i) has the value y_i at a_i; f(X) is its value at D X."""
    if not xs:
        return []
    math = _m._math
    D = math.lcm(*(int(x.denominator) for x in xs))
    a = [int(x * D) for x in xs]
    W = [1]
    for x in a:
        # (from the top: times X - x)
        W = [p - x * q for p, q in zip(W + [0], [0] + W)]
    ws = []
    for x, y in zip(a, ys):
        w = math.prod(x - z for z in a if z != x) * int(y.denominator)
        g = math.gcd(w, int(y.numerator))
        ws.append((int(y.numerator) // g, w // g))
    L = math.lcm(*(w for _, w in ws))
    out = [0] * len(a)
    for x, (y, w) in zip(a, ws):
        if y:
            t, c = L // w * y, 0
            for i in range(len(a)):
                # (W/(X - x) from the top, by Horner's rule)
                c = c * x + W[i]
                out[i] += t * c
    power, cs = 1, []
    for c in reversed(out):
        cs.append(_sa.QQ(_Fraction(c * power, L)))
        power *= D
    while cs and not cs[-1]:
        cs.pop()
    return cs


# ------------------------------------------------------------------ the polynomials of a matrix

def _matrix_arg(name, args):
    A = args[0]
    if name == "CharacteristicPolynomial" and isinstance(A, MSeq):
        raise MagmaError("CharacteristicPolynomial of a sequence is not supported yet", "'CharacteristicPolynomial'", True)
    if len(args) != 1 or not isinstance(A, (_smat.Matrix, _MFFMat)):
        raise _bad(name, args)
    if isinstance(A, _MFFMat):
        _m._ffm_square(A, name)
        return A
    if A.nrows() != A.ncols():
        raise MagmaError("Argument 1 is not square", "'%s'" % name, True, _located(name))
    if A._base not in (_sa.ZZ, _sa.QQ):
        raise MagmaError("%s of a matrix over this ring is not supported yet" % name, "'%s'" % name, True)
    return A


def _admit_charpoly(A, name):
    """The memory of the characteristic polynomial: n + 1 coefficients, each at most the product of the rows' lengths
    (Hadamard's bound on the principal minors, 2^n of them at most)."""
    n, bits = A.nrows(), 0
    for r in A._rows:
        bits += max([1] + [abs(int(x.numerator)).bit_length() + int(x.denominator).bit_length() for x in r]) + n.bit_length() + 1
    _poly_admit(32 * (n + 1) * (8 + bits // 8), "%s of a matrix of %d rows" % (name, n))


def characteristic_polynomial(args):
    A = _matrix_arg("CharacteristicPolynomial", args)
    P = _zq_ring(A._base)
    if not A.nrows():
        return P([1])
    _admit_charpoly(A, "CharacteristicPolynomial")
    f = A.charpoly()
    return P([int(c) for c in f.list()] if A._base is _sa.ZZ else f.list())


def minimal_polynomial(args):
    """The monic polynomial of least degree that has the matrix as a root."""
    name = "MinimalPolynomial"
    A = _matrix_arg(name, args)
    n = A.nrows()
    if isinstance(A, _MFFMat):
        R = _ffpoly_ring(A.F)
        if not n:
            return _MFFPoly(R, R.P([A.F.K(1)]))
        return _MFFPoly(R, _minimal_finite(A, R))
    P = _zq_ring(A._base)
    if not n:
        return P([1])
    _admit_charpoly(A, name)
    return P(_minimal_rational(A))


# The minimal polynomial over a field divides the characteristic polynomial f and has the same irreducible factors.  With
# f = prod g_i^(e_i) it is prod g_i^(k_i), k_i the least k with rank g_i(A)^k = n - e_i deg g_i: the kernel of g_i(A)^k is
# then the whole primary part of g_i, whose dimension is e_i deg g_i.  A factor with e_i = 1 has k_i = 1.

def _least_power(G, want):
    """The least k with rank G^k = want."""
    H, k = G, 1
    while H.rank() != want:
        H, k = H * G, k + 1
    return k


def _minimal_finite(A, R):
    n, M = A.nrows(), A.M
    out = R.P([A.F.K(1)])
    for g, e in _m._ffp_factor(_m.CharacteristicPolynomial(A), "MinimalPolynomial"):
        k = int(e)
        if k > 1:
            # (g is monic: Horner's rule from A plus its second coefficient)
            G = M + g._c[-2]
            for c in reversed(g._c[:-2]):
                G = G * M + c
            k = _least_power(G, n - k * g.degree())
        out = out * g ** k
    return out


def _minimal_rational(A):
    """The coefficients of the minimal polynomial of A over the integers or the rationals."""
    n = A.nrows()
    f = characteristic_polynomial((A,))
    Z = _zq_ring(_sp.ZZ)
    # (clear the denominators of A: with B = d A, the minimal polynomial of A is that of B with X -> d X, made monic)
    d = 1
    for r in A._rows:
        for x in r:
            q = int(x.denominator)
            d = d * q // _m._math.gcd(d, q)
    B = [[int(x * d) for x in r] for r in A._rows]
    fb = f if d == 1 else Z([int(c * d ** (n - i)) for i, c in enumerate(f.list())])
    if f._ring._base is not _sp.ZZ:
        fb = Z([int(c) for c in fb.list()])
    out = Z([1])
    for g, e in fb.factor():
        if not isinstance(g, _sp.Polynomial) or g.degree() < 1:
            continue
        if g._c[-1] < 0:
            g = -g
        g, e, k = Z([int(c) for c in g.list()]), int(e), 1
        if e > 1:
            G = _at_matrix(g, _MMatrix(_sa.ZZ, B, n), False)
            k = _least_power(G, n - e * g.degree())
        out = out * g ** k
    cs = [int(c) for c in out.list()]
    if d == 1:
        return cs if A._base is _sa.ZZ else [_sa.QQ(c) for c in cs]
    m = len(cs) - 1
    return [_sa.QQ(_Fraction(c, d ** (m - i))) for i, c in enumerate(cs)]


# ------------------------------------------------------------------ BaseRing

def base_ring(name, x):
    """The coefficient ring of a polynomial ring in one or several variables, and of a polynomial in one."""
    if isinstance(x, _m._MMPoly):
        raise _bad(name, (x,))
    if isinstance(x, (_m._MCoeffPolyRing, _m._MMRing)):
        return x.base
    if isinstance(x, _m._MCoeffPoly):
        return x.R.base
    if isinstance(x, (_m._MFFPolyRing, _MFFPoly)):
        return (x if isinstance(x, _m._MFFPolyRing) else x.R).F
    R = x if isinstance(x, _sp.PolynomialRing_) else x._ring
    return _ZZ if R._base is _sp.ZZ else _QQ if R._base is _sp.QQ else None


def degree_in(f, v):
    """Degree(f, v): the degree of f in the variable v, or in the v-th; -1 for 0."""
    i = _variable("Degree", f, v, (f, v))
    return max((int(e[i]) for e, _ in f.p._terms()), default=-1)
