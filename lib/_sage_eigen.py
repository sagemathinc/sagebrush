"""Eigenvalues, eigenvectors and diagonalization of matrices over exact
fields, and over RealField(p) and ComplexField(p).

Rewritten from public sources: Cohen, A Course in Computational Algebraic
Number Theory, GTM 138 (characteristic polynomial, factorization, kernels,
norms); Golub and Van Loan, Matrix Computations, 4th ed.; prose, examples and
printed answers of Sage 10.10.

The characteristic polynomial is factored over the field K of the entries.  A
linear factor gives an eigenvalue in K.  For a factor f of higher degree the
eigenspace is computed once over L = K[t]/(f), and t sent to each root of f
in QQbar: a reduced echelon basis goes to the reduced echelon basis.
"""
import functools as _ft
import math as _m
from fractions import Fraction as _F


def _sa():
    import sage_all
    return sage_all


# ------------------------------------------------------------------ rings

def _is_rational_field(K):
    return K is _sa().QQ or K is _sa().ZZ


def _is_closed(K):
    """Whether K is QQbar or AA."""
    from _sage_qqbar import AA, QQbar
    return K is QQbar or K is AA


def _is_number_field(K):
    from _sage_ffmat import _nf_base, _rel_base
    return bool(_nf_base(K) or _rel_base(K))


def _is_finite_field(K):
    from _sage_ff import _is_finite_field as finite
    return bool(finite(K))


def _is_float(K):
    from _sage_realmat import is_mpfr_field
    return is_mpfr_field(K)


def _characteristic(K):
    return int(K.characteristic())


# ------------------------------------------------------------------ the order of eigenvalues

def _coordinates(x):
    """The coefficients of a field element on the powers of its field's
    generator, constant first and without leading zeros; None for a field
    without a generator."""
    p = getattr(x, "polynomial", None)
    cs = list(p().list()) if p is not None and _is_finite_field(x.parent()) else list(x.list()) if hasattr(x, "list") else None
    while cs and not cs[-1]:
        cs.pop()
    return cs


def element_key(x):
    """The key of our own order of a field's elements: rational numbers by
    value, GF(p) by the representative from 0 to p - 1, and in an extension
    by the degree in the generator, then the coefficients from the highest
    power down.  Number fields that _by_value names: by value; a relative
    number field by the powers of one generator over QQ.

    EXAMPLES::

        sage: from _sage_eigen import element_key  # sagebrush only
        sage: K.<w> = GF(9); sorted([w + 1, K(2), 2*w, w, K(0)], key=element_key)  # sagebrush only
        [0, 2, w, w + 1, 2*w]
        sage: K.<s> = QuadraticField(3); sorted([s, 5 + 0*s, -s, s - 1], key=element_key)  # sagebrush only
        [-s, s - 1, s, 5]
    """
    if isinstance(x, (int, _F)):
        return _F(x)
    from _sage_ff import IntegerModRing_
    if isinstance(x.parent(), IntegerModRing_):
        return int(x)
    if _by_value(x.parent()):
        return _VALUE_KEY(x)
    if _relative(x.parent()):
        cs = _absolute_coordinates(x)
        return max(len(cs) - 1, 0), tuple(reversed(cs)) or (0,)
    cs = _coordinates(x)
    if cs is None:
        return ()
    if not cs:
        return 0, (0,)
    return len(cs) - 1, tuple(element_key(c) for c in reversed(cs))


def _value_order(x, y):
    # (`<` of the elements compares the values under the field's embedding; a cyclotomic field without one has no `<`)
    K = getattr(x, "_K", None)
    if K is not None and getattr(K, "_cyclotomic_order", None) and K._emb is None:
        from _sage_nfpoly import _element_key
        return _element_key(K)(x, y)
    return 0 if x == y else -1 if x < y else 1


_VALUE_KEY = _ft.cmp_to_key(_value_order)


def _powers(K, cs, m):
    """The powers 0 to D of t + m a in K[t]/(f), f monic with the coefficients
    cs over the absolute number field K = QQ(a), D the degree over QQ: each as
    its rational coordinates on the products a^i t^j."""
    k, d, a = int(K.degree()), len(cs) - 1, K.gen()
    v, out = [K.one()] + [K.zero()] * (d - 1), []
    for _ in range(k * d + 1):
        out.append(_flat(v, k))
        top = v[-1]
        v = [(v[j - 1] if j else 0) - top * cs[j] + (m * a * v[j] if m else 0) for j in range(d)]
    return out


def _flat(v, k):
    """The coordinates over QQ of a list of elements of a number field of degree k."""
    out = []
    for c in v:
        t = [_plain(y) for y in c.list()]
        out += t + [0] * (k - len(t))
    return out


def _generator(K, cs):
    """(m, inverse, p): t + m a (see _powers) generates K[t]/(f) over QQ, m
    the first such of 0, -1, 1, -2, 2, ...; coordinates times the inverse
    are the coefficients on its powers, and p, constant first, is its minimal
    polynomial."""
    from _sagebrush_lib import linalg
    n = 0
    while True:
        m = (n + 1) // 2 * (-1 if n % 2 else 1)
        rows = _powers(K, cs, m)
        M = rows[:-1]
        if linalg.rank(M) == len(M):
            inverse = linalg.inverse(M)
            return m, inverse, [-c for c in _times(rows[-1], inverse)] + [1]
        n += 1


def _times(v, M):
    """The row v times the matrix M, leaving zero entries of v out."""
    out = [0] * len(M[0])
    for x, r in zip(v, M):
        if x:
            out = [y + x * z for y, z in zip(out, r)]
    return out


# (the relative number field asked for last, its _generator())
_LAST_RELATIVE = [None, None]


def _absolute_coordinates(x):
    """The coefficients, constant first, of an element of a relative number
    field L = K(u) on the powers of u, or if that doesn't generate L over QQ
    of u - a, ..., a the generator of K.  By the printed answers this decides
    Sage 10.10's order."""
    L = x.parent()
    K = L.base_field()
    if _LAST_RELATIVE[0] is not L:
        f = [K(c) for c in L.relative_polynomial().list()]
        _LAST_RELATIVE[:] = L, _generator(K, [c / f[-1] for c in f])
    v = [K(c) for c in x.lift().list()]
    d = int(L.relative_degree())
    out = _times(_flat(v + [K.zero()] * (d - len(v)), int(K.degree())), _LAST_RELATIVE[1][1])
    while out and not out[-1]:
        out.pop()
    return [_F(c) for c in out]


def _closed_order(s, t):
    """The order of the linear factors x - z over QQbar and AA, of pairs (z,
    multiplicity): by multiplicity, then -z by real and imaginary part."""
    from _sage_qqbar import _root_cmp
    (x, d), (y, e) = s, t
    if d != e:
        return -1 if d < e else 1
    a, b = x._is_real(), y._is_real()
    if a == b:
        return -_root_cmp(x, y)
    u, v = x.real(), y.real()
    if u != v:
        return 1 if u < v else -1
    return 1 if (y if a else x).imag() > 0 and a or b and x.imag() < 0 else -1


def _by_value(K):
    """Whether the elements of K are ordered by their value: those of a
    quadratic number field (by the real, then the imaginary part) and of a
    number field that is given with a real embedding.  This is the order in
    which Sage 10.10 prints eigenvalues over such fields."""
    from _sage_ffmat import _nf_base
    if not _nf_base(K):
        return False
    if K.degree() == 2:
        return True
    e = K.gen_embedding()
    return e is not None and not _sa().CC(e).imag()


class _Factor:
    """A monic irreducible factor of the characteristic polynomial over K:
    its coefficients (constant first), its degree and its multiplicity."""

    def __init__(self, K, cs, e):
        lead = cs[-1]
        self.cs = cs if lead == 1 else [c / lead for c in cs]
        self.degree, self.e = len(cs) - 1, int(e)
        self.root = -self.cs[0] if self.degree == 1 else None

    @property
    def key(self):
        return self.degree, self.e, tuple(element_key(c) for c in reversed(self.cs))


def _plain(x):
    """A rational number, perhaps as an element of a number field, as an int
    or a Fraction."""
    x = _F(x if isinstance(x, (int, _F)) else x._rational_())
    return x.numerator if x.denominator == 1 else x


def _aa():
    from _sage_qqbar import AA
    return AA


class _Costly(Exception):
    pass


def _least_degree(gens):
    """A divisor of the degree of the field that the algebraic numbers gens generate: the least common multiple of
    their degrees and of 2^r, r square roots among them being independent.  They are where the quadratic characters
    of their discriminants modulo some primes are, as vectors over GF(2)."""
    ds = [g[1] * g[1] - 4 * g[0] * g[2] for g in gens if len(g) == 3]
    ps = [p for p in range(3, 300, 2) if all(p % q for q in range(3, 18, 2) if q < p) and all(d % p for d in ds)]
    basis = []
    for d in ds:
        v = sum((pow(d, p // 2, p) != 1) << i for i, p in enumerate(ps))
        for b in basis:
            v = min(v, v ^ b)
        if v:
            basis.append(v)
    return _m.lcm(2 ** len(basis), *(len(g) - 1 for g in gens))


def _common_field(xs, most=None):
    """(L, values): an absolute number field with an embedding in QQbar that
    contains the algebraic numbers xs, and xs as its elements; (None, None)
    when they are all rational.

    The generators of their fields are adjoined one after the other: the
    minimal polynomial of the next one, y, is factored over the field L = Q(a)
    made so far.  Certified disks tell its factor with the root y; where that
    is linear y is in L, and else y + m a generates L(y) for a small integer m
    (Cohen, GTM 138, 4.5 and 3.6)."""
    from _sage_qqbar import QQbar, AlgebraicNumber
    sa = _sa()
    R = sa.PolynomialRing(sa.QQ, "x")
    if most is not None and _least_degree({tuple(x._gen.g) for x in xs if x._gen is not None}) > most:
        raise _Costly
    L, theta, found = None, None, []  # (found: a root and its value in L)
    for x in xs:
        if x._gen is None or any(x._gen is g for g, _, _ in found):
            continue
        y = AlgebraicNumber(x._gen, [0, 1])
        same = next((c for g, z, c in found if g.g == x._gen.g and z == y), None)
        if same is not None:
            found.append((x._gen, y, same))
            continue
        h = [_F(c, x._gen.g[-1]) for c in x._gen.g]
        if L is None:
            L, theta = sa.NumberField(R(h), "a", embedding=y), y
            found.append((x._gen, y, L.gen()))
            continue
        if most is not None and int(L.degree()) * (len(h) - 1) > 4 * most:
            raise _Costly  # (the factorization goes by a norm of this degree)
        parts = [[L(c) for c in g.list()] for g, _ in sa.PolynomialRing(L, "x")([L(c) for c in h]).factor()]
        digits = 40
        while len(parts) > 1:
            # (the factors are prime to each other: y is the root of one)
            kept = []
            for cs in parts:
                u, v, err = _ball_value([_value(c, theta) for c in cs], y, digits)
                if max(abs(u), abs(v)) <= err:
                    kept.append(cs)
            parts, digits = kept, 2 * digits
        cs = [c / parts[0][-1] for c in parts[0]]
        if len(cs) == 2:
            found.append((x._gen, y, -cs[0]))
            continue
        if most is not None and int(L.degree()) * (len(cs) - 1) > most:
            raise _Costly
        m, inverse, p = _generator(L, cs)
        k, d = int(L.degree()), len(cs) - 1
        theta = _nearest(p, [(y, m, theta)])[0]
        old, L = L, sa.NumberField(R(p), "a", embedding=theta)
        lift = lambda v: L(_times(_flat(v + [old.zero()] * (d - len(v)), k), inverse))
        found = [(g, z, lift([c])) for g, z, c in found]
        found.append((x._gen, y, lift([old.zero(), old.one()])))
    if L is None:
        return None, None
    out = []
    for x in xs:
        if x._gen is None:
            out.append(L(x._q()))
            continue
        z, v = next(c for g, _, c in found if g is x._gen), L.zero()
        for c in reversed(x._c):
            v = v * z + L(c)
        out.append(v)
    return L, out


def _value(x, theta):
    """The element x of an absolute number field at the generator's image theta."""
    from _sage_qqbar import AlgebraicNumber
    cs = [_F(_plain(c)) for c in x.list()]
    if theta._gen is None or not any(cs[1:]):
        return AlgebraicNumber(None, [cs[0] if cs else 0])
    return AlgebraicNumber(theta._gen, cs)


def closed_echelon(rows, base, ncols, want_rows=True):
    """_sage_ffmat._echelon of rows over QQbar or AA whose entries are given in
    different number fields; None inside of another such elimination.

    There are two ways.  Entry by entry each step finds the field of its own
    two numbers: fast where few entries meet, as in a diagonal matrix, but
    these fields can grow.  Or the elimination is done in one field that
    contains all entries: its steps are cheap, but to find it takes long where
    many entries are unrelated.  Which is better isn't known before.  So the
    first way is begun and its work counted, a step between fields whose
    degrees have the product m as m^3 + 2600 (up to m = 64 after it is done,
    for it may be the last one); at 200000 units, and whenever four times as
    many are reached, the common field is looked for, up to the
    degree (units/48)^(1/3), which takes less time than was spent already.
    If there is one, the elimination is done in it.

    EXAMPLES::

        sage: a, b = AA(2).sqrt(), AA(3).sqrt()
        sage: matrix(AA, 2, [a, b, 2, a*b]).rank()
        1
    """
    import _sage_qqbar
    from _sage_ffmat import _echelon
    QQbar, xs = _sage_qqbar.QQbar, [x for r in rows for x in r]
    if _sage_qqbar._meter is not None:
        return None
    spent, stop, box = 0, 200000, None

    def meter(m):
        nonlocal spent, stop, box
        cost = m ** 3 + 2600
        spent += cost
        if spent - (cost if m <= 64 else 0) < stop:
            return
        _sage_qqbar._meter = None
        try:
            box = _common_field(xs, int((stop / 48) ** (1 / 3)))
        except _Costly:
            stop *= 4
            _sage_qqbar._meter = meter
            return
        raise _Costly

    _sage_qqbar._meter = meter
    try:
        return _echelon(rows, base, ncols, want_rows)
    except _Costly:
        L, values = box
    finally:
        _sage_qqbar._meter = None
    m, pivots, d = _echelon([values[i * ncols:i * ncols + ncols] for i in range(len(rows))], L, ncols)
    back = lambda x: base(_shown(QQbar(x)))
    return [[back(x) for x in r] for r in m], pivots, back(d)


def _own_root(z):
    """The algebraic number z given as a root of its minimal polynomial
    (_root_cmp takes conjugate roots so), not in a larger field."""
    from _sage_qqbar import _from_root
    return z if z._gen is None or z._c == [0, 1] else _from_root(z._minpoly_coeffs(), z._ball)


def closed_roots(cs):
    """[(root, multiplicity)] in QQbar of the polynomial with the algebraic
    coefficients cs, constant first: the real ones ascending, then the others
    by real and imaginary part.

    EXAMPLES::

        sage: x = polygen(QQbar); (x^2 - 2*x - QQbar(2).sqrt()).roots()
        [(-0.5537739740300373?, 1), (2.553773974030038?, 1)]
        sage: x = polygen(AA); (x^3 - AA(2).sqrt()*x).roots(QQbar)
        [(-1.189207115002722?, 1), (0, 1), (1.189207115002722?, 1)]
    """
    from _sage_qqbar import QQbar, _root_cmp
    L, values = _common_field([QQbar(c) for c in cs])
    if L is None:
        return _sa().PolynomialRing(_sa().QQ, "x")([QQbar(c)._q() for c in cs]).roots(QQbar)
    out = []
    for g, e in _sa().PolynomialRing(L, "x")(values).factor():
        if len(g.list()) > 1:
            f = _Factor(L, [L(c) for c in g.list()], e)
            out += [(_shown(z), f.e) for z in ([_own_root(QQbar(f.root))] if f.degree == 1 else _closure_roots(L, f))]
    return sorted(out, key=_ft.cmp_to_key(lambda s, t: _root_cmp(_own_root(s[0]), _own_root(t[0]))))


def _closed_pairs(A, side=None):
    """[(value, basis of its eigenspace or None, multiplicity)] over QQbar, or
    AA's real ones, of a matrix over it that has irrational entries, computed
    over a number field that contains them; None if all entries are rational.
    The bases are computed for a side only.

    With n = 2, entries a, b, c, d in four independent quadratic fields, and b^2, c^2 rational: the values come from the
    field of the trace and the determinant, QQ(a, d, b c), half as large as that of the entries, and z has the one vector
    (1, (z - a)/b), from the left (1, (z - a)/c)."""
    from _sage_ffmat import FFMatrix
    from _sage_qqbar import QQbar
    n = A.nrows()
    entries = [QQbar(x) for r in A._rows for x in r]
    order = _ft.cmp_to_key(lambda s, t: _closed_order((_own_root(s[0]), s[2]), (_own_root(t[0]), t[2])))
    gens = {tuple(x._gen.g) for x in entries if x._gen is not None}
    if n == 2 and len(gens) == 4 and all(len(g) == 3 for g in gens) and _least_degree(gens) == 16 and not any(
            x._minpoly_coeffs()[1] for x in entries[1:3]):
        a, b, c, d = entries
        beside = c if side == "left" else b
        return sorted(((z, [[QQbar(1), _shown((z - a) / beside)]] if side else None, e)
                       for z, e in closed_roots([a * d - b * c, -a - d, QQbar(1)]) if A._base is QQbar or z._is_real()), key=order)
    L, values = _common_field(entries)
    if L is None:
        return None
    B = FFMatrix(L, [values[i * n:i * n + n] for i in range(n)], n)
    T = B if side != "left" else B.transpose()
    out = []
    for f in _factors(B):
        if f.degree > 1:
            some = _outside(T, f) if side else [(_shown(z), None) for z in _closure_roots(L, f)]
        else:
            some = [(_shown(_own_root(QQbar(f.root))), [[_shown(QQbar(x)) for x in v] for v in _kernel_rows(_shifted(T, f.root))] if side else None)]
        out += [(z, vs, f.e) for z, vs in some if A._base is QQbar or z._is_real()]
    out.sort(key=order)
    return out


def _factors(A):
    """The factors of the characteristic polynomial of A over its field K, in
    the order of the eigenvalues: by degree, multiplicity and coefficients."""
    K = A._base
    rational = _is_rational_field(K)
    if not A.nrows():
        return []
    if _is_closed(K):
        pairs = _closed_pairs(A)
        if pairs is not None:
            return [_Factor(K, [-K(z), K.one()], e) for z, _, e in pairs]
    f = (A.change_ring(_sa().QQ) if K is _sa().ZZ else A).charpoly()
    out = []
    if _is_closed(K):
        # (its polynomials have no factorization here, only roots)
        # (over AA the real ones only)
        roots = sorted(((r, int(e)) for r, e in f.roots()), key=_ft.cmp_to_key(_closed_order))
        return [_Factor(K, [-K(r), K.one()], e) for r, e in roots]
    try:
        factorization = f.factor()
    except NotImplementedError:
        # (a relative number field finds the roots of what descends to its base)
        if not hasattr(K, "_split_eigenvalues"):
            raise
        out = [_Factor(K, [-r, K(1)], e) for r, e in K._split_eigenvalues(f)]
        out.sort(key=lambda t: t.key)
        return out
    for g, e in factorization:
        if hasattr(g, "list") and len(g.list()) > 1:
            out.append(_Factor(K, [_plain(c) if rational else K(c) for c in g.list()], e))
    out.sort(key=lambda t: t.key)
    return out


# ------------------------------------------------------------------ matrices

def _square(A, text="not a square matrix"):
    if A.nrows() != A.ncols():
        raise TypeError(text)


def _over(A, F):
    """A with its entries converted into the field F."""
    from _sage_ffmat import FFMatrix
    from _sage_matrix import Matrix
    if A._base is F:
        return A
    n = A.nrows()
    entry = F
    if isinstance(A, Matrix) and _characteristic(F):
        def entry(x):
            x = _F(x)
            d = F(x.denominator)
            if not d:
                raise TypeError("%s does not convert to %s" % (x, F))
            return F(x.numerator) / d
    if F is _sa().QQ:
        return Matrix(F, [[F(x) for x in r] for r in A._rows], n)
    return FFMatrix(F, [[entry(x) for x in r] for r in A._rows], n)


def _shifted(A, lam):
    """A - lam."""
    from _sage_ffmat import FFMatrix
    from _sage_matrix import Matrix
    rows = [[x - lam if i == j else x for j, x in enumerate(r)] for i, r in enumerate(A._rows)]
    if isinstance(A, Matrix):
        return Matrix(_sa().QQ, rows, A.ncols())
    return FFMatrix(A._base, rows, A.ncols())


def _at(cs, A):
    """The polynomial with the coefficients cs (constant first) at A."""
    from _sage_ffmat import FFMatrix
    from _sage_matrix import Matrix
    n = A.nrows()
    rational = isinstance(A, Matrix)
    B = A if not rational or A._base is _sa().QQ else A.change_ring(_sa().QQ)
    zero = 0 if rational else A._base.zero()
    diagonal = lambda c: [[c if i == j else zero for j in range(n)] for i in range(n)]
    make = (lambda r: Matrix(_sa().QQ, r, n)) if rational else (lambda r: FFMatrix(A._base, r, n))
    P = make(diagonal(cs[-1]))
    for c in reversed(cs[:-1]):
        P = P * B + make(diagonal(c))
    return P


def _kernel_rows(A):
    """The reduced echelon basis of {v : A v = 0}, as lists."""
    from _sage_matrix import Matrix
    if isinstance(A, Matrix):
        return [list(v) for v in A.right_kernel()._basis]
    return [list(v) for v in A._kernel_basis()]


def _eigenspace(K, n, rows):
    """The eigenspace over K with the given basis."""
    if _is_rational_field(K):
        from _sage_matrix import _EigenSpace, _norm
        return _EigenSpace("Rational Field", n, [[_norm(x) for x in r] for r in rows])
    from _sage_ffmat_more import _UserSubspace
    return _UserSubspace(K, n, rows)


# ------------------------------------------------------------------ eigenvalues outside K

def _is_rational_element(x):
    return isinstance(x, (int, _F)) or x._is_rational()


def _all_rational(f):
    return all(_is_rational_element(c) for c in f.cs)


def _norm_polynomial(K, cs):
    """The norm to QQ of a monic polynomial over an absolute number field:
    the characteristic polynomial over QQ of its companion matrix, each entry
    written as the matrix of its multiplication on K."""
    from _sage_matrix import Matrix
    d, n = int(K.degree()), len(cs) - 1
    powers = [K.gen() ** i for i in range(d)]

    def block(c):
        cols = []
        for t in powers:
            v = [_plain(x) for x in (c * t).list()]
            cols.append(v + [0] * (d - len(v)))
        return [list(r) for r in zip(*cols)]
    rows = [[0] * (n * d) for _ in range(n * d)]
    for i in range(n):
        for u, r in enumerate(block(-cs[i])):
            rows[i * d + u][(n - 1) * d:] = r
        if i:
            for u in range(d):
                rows[i * d + u][(i - 1) * d + u] = 1
    return Matrix(_sa().QQ, rows, n * d).charpoly()


def _ball_value(cs, z, digits):
    """The polynomial with coefficients cs in QQbar at z in QQbar: re, im and
    a bound of the error, rationals."""
    x, y, r = z._ball(digits)
    a = b = err = _F(0)
    scale = 10 ** (digits + 5)
    cut = lambda t: _F(round(t * scale), scale)
    x, y, r = cut(x), cut(y), r + _F(2, scale)
    size = abs(x) + abs(y) + r
    for c in reversed(cs):
        u, v, s = c._ball(digits)
        err = err * size + (abs(a) + abs(b)) * r + s + _F(2, scale)
        a, b = cut(a * x - b * y + u), cut(a * y + b * x + v)
    return a, b, err


def _shown(z):
    """z, a computed element of Q(I) as one that prints like Sage's: "1*I",
    "-1*I" and "1 - 2*I", each on its own minimal polynomial."""
    if z._gen is not None and len(z._gen.g) == 3:
        c = z._gaussian_coords()
        if c is not None:
            from _sage_qqbar import _gaussian, _primitive, _roots_of
            a, b = c
            if a and b:
                return _roots_of(_primitive([a * a + b * b, -2 * a, 1]), digits=60)[int(b > 0)]
            if b in (1, -1):
                z = _gaussian(0, b)
                z._explicit_unit = True
    return z


def _closure_roots(K, f):
    """The roots of the factor f in QQbar: the real ones ascending, then the
    others by real part and imaginary part."""
    from _sage_qqbar import QQbar, _primitive, _root_cmp, _roots_of
    if _all_rational(f):
        return _roots_of(_primitive([_plain(c) for c in f.cs]), digits=60)
    cs = [QQbar(c) for c in f.cs]
    if not hasattr(K, "degree") or _relative(K):
        raise NotImplementedError("the eigenvalues in QQbar of a matrix over %r are not available in sagebrush yet" % (K,))
    # The roots of f are among those of its norm.  The others are excluded
    # by enclosures until as many as the degree remain.
    roots = []
    for g, _ in _norm_polynomial(K, f.cs).factor():
        if hasattr(g, "list") and len(g.list()) > 1:
            roots += _roots_of(_primitive(g.list()), digits=60)
    digits = 40
    while len(roots) > f.degree:
        if digits > 5000:
            raise NotImplementedError("the eigenvalues in QQbar are not separated at %d digits" % digits)
        kept = []
        for z in roots:
            a, b, err = _ball_value(cs, z, digits)
            if max(abs(a), abs(b)) <= err:
                kept.append(z)
        roots, digits = kept, 2 * digits
    return sorted(roots, key=_ft.cmp_to_key(_root_cmp))


def _relative(K):
    from _sage_ffmat import _rel_base
    return bool(_rel_base(K))


def _module_basis(A, f):
    """Over QQ: the reduced echelon basis of {v : A v = t v} over L =
    QQ[t]/(f), each entry as its coefficients on 1, t, t^2, ...

    For u in the kernel of f(A), Horner's scheme (f(x) - f(t))/(x - t) at x =
    A gives v = u t^(d-1) + ... with (A - t) v = f(A) u = 0.  The dimension
    over L is that of ker f(A) over QQ, divided by d."""
    from _sage_matrix import Matrix
    from _sagebrush_lib import linalg
    from operator import mul
    n, d, cs = A.nrows(), f.degree, f.cs
    if f.degree == n:
        # (f(A) = 0, Cayley-Hamilton)
        us = [[1] + [0] * (n - 1)]
        count = 1
    else:
        us = _kernel_rows(_at(cs, A))
        count = len(us) // d
    vs = []
    for u in us:
        table = [u]
        for i in range(d - 1, 0, -1):
            table.append([sum(map(mul, r, table[-1])) + cs[i] * x for r, x in zip(A._rows, u)])
        table.reverse()
        v = [[t[j] for t in table] for j in range(n)]
        if count == 1:
            j = next(j for j in range(n) if any(v[j]))
            # (x v_j = 1: with M the matrix of v_j's multiplication on L, the
            # quotients v_i/v_j solve M q = v_i)
            col, cols = v[j], []
            for _ in range(d):
                cols.append(col)
                col = [(col[i - 1] if i else 0) - col[-1] * cs[i] for i in range(d)]
            others = [i for i in range(j + 1, n) if any(v[i])]
            out = [[] for _ in range(n)]
            out[j] = [1]
            if others:
                M = [list(r) for r in zip(*cols)]
                X = linalg.solve(M, [[v[i][k] for i in others] for k in range(d)])
                for k, i in enumerate(others):
                    out[i] = [r[k] for r in X]
            return [out]
        vs.append(v)
        if len(vs) >= count:
            rows = _echelon_over(cs, vs)
            if len(rows) == count:
                return rows
            vs = [[[_plain(c) for c in x] for x in r] for r in rows]
    raise ArithmeticError("the eigenspace has too few vectors")


def _echelon_over(cs, vs):
    """The reduced echelon form of rows over QQ[t]/(f), zero rows left out."""
    from _sage_ffmat import FFMatrix
    sa = _sa()
    d = len(cs) - 1
    L = sa.NumberField(sa.PolynomialRing(sa.QQ, "x")(cs), "t")
    M = FFMatrix(L, [[L(list(x) + [0] * (d - len(x))) for x in r] for r in vs], len(vs[0]))
    return [[[_plain(c) for c in x.list()] for x in r] for r in M.echelon_form()._rows if any(r)]


def _outside(A, f):
    """[(value, vectors)] over QQbar for a factor f of degree > 1; the
    vectors are lists of elements of QQbar."""
    from _sage_qqbar import QQbar, AlgebraicNumber
    K = A._base
    roots = _closure_roots(K, f)
    if _is_rational_field(K):
        basis = _module_basis(A, f)
        # (c(z) for the generator z itself: no arithmetic in QQbar)
        return [(_shown(z), [[_shown(AlgebraicNumber(z._gen, list(c) or [0])) for c in v] for v in basis]) for z in roots]
    if _all_rational(f) and all(_is_rational_element(x) for r in A._rows for x in r):
        g = _Factor(_sa().QQ, [_plain(c) for c in f.cs], f.e)
        basis = _module_basis(_rational(A), g)
        return [(_shown(z), [[_shown(AlgebraicNumber(z._gen, list(c) or [0])) for c in v] for v in basis]) for z in roots]
    from _sage_ffmat import FFMatrix
    name = "t"
    while name == str(K.variable_name()):
        name += "t"
    L = K.extension(A.charpoly().parent()(f.cs), name)
    t, n = L.gen(), A.nrows()
    basis = FFMatrix(L, [[L(x) - t if i == j else L(x) for j, x in enumerate(r)] for i, r in enumerate(A._rows)], n)._kernel_basis()
    # Each entry as a polynomial over QQ in a generator t + m a of L, whose
    # value at a root z of f is z + m a: no arithmetic in QQbar.
    # (Rational coefficients need no generator, and no embedding of K.)
    basis = [[[K(c) for c in x.lift().list()] for x in v] for v in basis]
    if _all_rational(f) and all(_is_rational_element(c) for v in basis for cs in v for c in cs):
        return [(_shown(z), [[_shown(AlgebraicNumber(z._gen, [_plain(c) for c in cs] or [0])) for cs in v] for v in basis]) for z in roots]
    m, inverse, p = _generator(K, f.cs)
    k, d = int(K.degree()), f.degree
    parts = []
    for v in basis:
        entries = []
        for cs in v:
            entries.append(_times(_flat(cs + [K.zero()] * (d - len(cs)), k), inverse))
        parts.append(entries)
    if m:
        a = QQbar(K.gen())
        gens = _nearest(p, [(z, m, a) for z in roots])
    else:
        gens = roots
    return [(_shown(z), [[_shown(AlgebraicNumber(g._gen, c)) for c in v] for v in parts]) for z, g in zip(roots, gens)]


def _rational(A):
    """A matrix with rational entries over a number field, over QQ."""
    from _sage_matrix import Matrix
    return Matrix(_sa().QQ, [[_plain(x) for x in r] for r in A._rows], A.ncols())


def _nearest(p, sums):
    """For each (z, m, a) the root z + m a, in QQbar, of the irreducible
    polynomial p over QQ, found by enclosures."""
    from _sage_qqbar import _primitive, _roots_of
    roots, out = _roots_of(_primitive(p), digits=60), []
    for z, m, a in sums:
        left, digits = roots, 40
        while len(left) > 1:
            (x, y, r), (u, v, s) = z._ball(digits), a._ball(digits)
            x, y, r = x + m * u, y + m * v, r + abs(m) * s
            kept = []
            for g in left:
                u, v, s = g._ball(digits)
                if max(abs(u - x), abs(v - y)) <= r + s:
                    kept.append(g)
            left, digits = kept, 2 * digits
        out.append(left[0])
    return out


# ------------------------------------------------------------------ eigenvalues

def _known_algorithm(K, algorithm, names):
    """Refuse an algorithm that Sage doesn't have (names: those for real and
    complex fields only)."""
    if algorithm not in (None, "sage"):
        if algorithm not in names:
            raise ValueError("algorithm value not recognized")
        if not _is_float(K):
            raise NotImplementedError("eigenvalue algorithm '%s' is not available over %r" % (algorithm, K))


def eigenvalues(A, extend=True, algorithm=None):
    """The eigenvalues with multiplicity; with extend=False only those in the
    base field.  Over QQ and ZZ they are ordered by the degree of their
    minimal polynomial, then their multiplicity, then its coefficients.

    Over RealField(p) and ComplexField(p) they are the eigenvalues of the
    stored numbers, rounded to nearest in ComplexField(max(p, 64)), whatever
    the rounding mode of the field.  The algorithm, one of Sage's names,
    changes nothing there; over other fields it can only be "sage".

    EXAMPLES::

        sage: matrix(QQ, 3, [0, 5, 0, 1, 0, 0, 0, 0, 7]).eigenvalues()
        [7, -2.236067977499790?, 2.236067977499790?]
        sage: matrix(QQ, 3, [0, 5, 0, 1, 0, 0, 0, 0, 7]).eigenvalues(extend=False)
        [7]
        sage: matrix(RealField(90), 2, [2, 1, 1, 3]).eigenvalues()  # sagebrush only (Sage: 64 bits)
        [1.3819660112501051517954132, 3.6180339887498948482045868]
    """
    K, sa = A._base, _sa()
    _known_algorithm(K, algorithm, ("flint", "mpmath", "pari", "pari_charpoly"))
    if _is_float(K):
        return _float_eigenvalues(A, extend)
    if A.nrows() != A.ncols():
        if _is_rational_field(K):
            raise ArithmeticError("only valid for square matrix")
        raise _pari_error(A)
    factors = _factors(A)
    if extend and _roots_missing(A, factors):
        # (AA: the pairs of conjugates by multiplicity and the coefficients
        # of x^2 + b x + c, which is the order of the lower ones)
        from _sage_qqbar import QQbar
        low = [f for f in _factors(A.change_ring(QQbar)) if not f.root._is_real() and f.root.imag() < 0]
        out = [QQbar(f.root) for f in factors for _ in range(f.e)]
        for f in low:
            out += [_shown(f.root)] * f.e + [_shown(f.root.conjugate())] * f.e
        return sa.Sequence(out, QQbar)
    split = all(f.degree == 1 for f in factors)
    if not split:
        if not (_is_rational_field(K) or _is_number_field(K)):
            if extend:
                raise NotImplementedError("eigenvalues outside %r are not available in sagebrush yet" % (K,))
            return sa.Sequence([f.root for f in factors if f.degree == 1 for _ in range(f.e)])
    if not extend:
        F = A.base_ring()
        out = [F(f.root) for f in factors if f.degree == 1 for _ in range(f.e)]
        return sa.Sequence(out, F) if out else sa.Sequence([])
    out = []
    for f in factors:
        if f.degree == 1:
            out += [_shown(f.root) if _is_closed(K) else f.root] * f.e
        else:
            for z in _closure_roots(K, f):
                out += [_shown(z)] * f.e
    if not out:
        return sa.Sequence([])
    if split:
        F = sa.QQ if _is_rational_field(K) else K
        return sa.Sequence([F(x) for x in out], F)
    from _sage_qqbar import QQbar
    if _is_rational_field(K) or _embedded(K):
        return sa.Sequence([QQbar(x) for x in out], QQbar)
    return sa.Sequence(out, _objects(), check=False)


def _objects():
    from _sage_sequence import _objects as objects
    return objects


def _embedded(K):
    """Whether the elements of the number field K convert to QQbar."""
    from _sage_qqbar import QQbar
    try:
        QQbar(K.gen())
    except (TypeError, ValueError, NotImplementedError):
        return False
    return True


_OUTSIDE = "eigenvectors are not implemented for matrices with eigenvalues that are not in the fraction field of the base ring or in QQbar"


def _not_square(A, side):
    # (the matrix whose left eigenvectors are asked: for "right" the transpose)
    r, c = A.dimensions()
    return "matrix must be square, not %d x %d" % ((c, r) if side == "right" else (r, c))


def _pari_error(A):
    from _sage_numfun import PariError
    return PariError("the matrix has %d rows and %d columns, so it has no eigenvalues" % A.dimensions())


# ------------------------------------------------------------------ eigenvectors

def eigenvectors(A, side, other=None, *, extend=True, **kwds):
    """[(value, basis of its eigenspace, multiplicity)], in the order of
    eigenvalues(); side is "right" (A v = value v) or "left" (which alone has
    Sage's algorithm=, that changes nothing here).

    EXAMPLES::

        sage: A = matrix(QQ, 3, [1, 0, 2, 0, 1, 0, 0, 0, 4])
        sage: [(l, list(vs), e) for l, vs, e in A.eigenvectors_right()]
        [(4, [(1, 0, 3/2)], 1), (1, [(1, 0, 0), (0, 1, 0)], 2)]
        sage: matrix(QQ, 2, [0, 5, 1, 0]).eigenvectors_left()[0]
        (-2.236067977499790?, [(1, -2.236067977499790?)], 1)
        sage: matrix(RR, 2, [3, 0, 4, 5]).eigenvectors_right()  # sagebrush only (Sage scales otherwise)
        [(3.00000000000000, [(0.447213595499958, -0.894427190999916)], 1),
         (5.00000000000000, [(0.000000000000000, 1.00000000000000)], 1)]
    """
    if extend is not True and extend is not False:
        raise TypeError("extend must be True or False")
    algorithm = kwds.pop("algorithm", None) if side == "left" else None
    if kwds:
        raise TypeError("eigenvectors_%s() got an unexpected keyword argument '%s'" % (side, next(iter(kwds))))
    if other is not None:
        raise NotImplementedError("generalized eigenvector decomposition is implemented for RDF and CDF, but not for %s" % (A.base_ring(),))
    K = A._base
    _known_algorithm(K, algorithm, ("flint", "mpmath", "pari"))
    if _is_float(K):
        return _float_eigenvectors(A, side, extend)
    _square(A, _not_square(A, side))
    if hasattr(K, "is_field") and not K.is_field() and K is not _sa().ZZ:
        raise NotImplementedError("eigenvectors over %r are not available in sagebrush yet" % (K,))
    if not A.nrows():
        return []
    factors = _factors(A)
    if extend and any(f.degree > 1 for f in factors) and not (_is_rational_field(K) or _is_number_field(K)):
        raise NotImplementedError(_OUTSIDE)
    if extend and _roots_missing(A, factors):
        raise NotImplementedError(_OUTSIDE)
    return _pairs(A, factors, side, extend)


def _roots_missing(A, factors):
    """Whether the roots of a matrix over AA are not all real (_factors lists the real ones)."""
    return sum(f.degree * f.e for f in factors) < A.nrows()


def _pairs(A, factors, side, extend):
    from _sage_ffmat import FFVector
    from _sage_qqbar import QQbar
    sa, K, n = _sa(), A._base, A.nrows()
    F = sa.QQ if _is_rational_field(K) else K
    B = A if side == "right" else A.transpose()
    out = []
    pairs = _closed_pairs(A, side) if _is_closed(K) else None
    if pairs is not None:
        return [(K(z), [FFVector(K, [K(x) for x in v]) for v in vs], e) for z, vs, e in pairs]
    for f in factors:
        if f.degree == 1:
            space = _eigenspace(F, n, _kernel_rows(_shifted(B, f.root)))
            out.append((F(f.root), space.basis(), f.e))
        elif extend:
            for z, vs in _outside(B, f):
                out.append((z, [FFVector(QQbar, v) for v in vs], f.e))
    return out


# ------------------------------------------------------------------ diagonalization

def _target(A, base_field):
    """A over the field in which it is to be diagonalized."""
    _square(A)
    K, F = A._base, base_field
    if F is None:
        K = A.base_ring()
        if getattr(K, "_numeric", False) or not _exact(K):
            raise ValueError("base field must be exact, but %s is not" % (K,))
        if not _field(K):
            raise ValueError("matrix entries must be from a field")
        return A
    if not _ring(F):
        raise TypeError("%r is not a field" % (F,))
    if not _exact(F):
        raise ValueError("base field must be exact, but %s is not" % (F,))
    if not _field(F):
        raise ValueError("%s is not a field" % (F,))
    if _characteristic(K) and not _characteristic(F):
        raise ValueError("a matrix over %s has no diagonalization over %s, a field of characteristic 0" % (K, F))
    if A._base is _sa().SR:
        raise NotImplementedError("the diagonalization of a symbolic matrix over %s is not available in sagebrush yet" % (F,))
    if _is_closed(F) and (_is_rational_field(K) or _is_number_field(K)):
        if all(_is_rational_element(x) for r in A._rows for x in r):
            return A if _is_rational_field(K) else _rational(A)
        for r in A._rows:
            for x in r:
                F(x)
        return A
    if _is_float(K) and F is not _sa().QQ and not _is_number_field(F):
        raise TypeError("the entries of a matrix over %s do not convert to %s" % (K, F))
    return _over(A, F)


def _ring(F):
    return F is _sa().SR or not isinstance(F, (type, str, int, float)) and callable(F) and (hasattr(F, "is_field") or hasattr(F, "characteristic"))


def _exact(F):
    return F is not _sa().SR and (not hasattr(F, "is_exact") or bool(F.is_exact()))


def _field(F):
    return bool(F.is_field()) if hasattr(F, "is_field") else False


def is_diagonalizable(A, base_field=None):
    """Whether A = P D P^-1 for matrices D, diagonal, and P over the field
    base_field (default: that of A's entries).

    EXAMPLES::

        sage: A = matrix(QQ, 2, [0, 7, 1, 0])
        sage: A.is_diagonalizable(), A.is_diagonalizable(QuadraticField(7)), A.is_diagonalizable(AA)
        (False, True, True)
        sage: matrix(GF(7), 2, [0, 6, 1, 0]).is_diagonalizable(GF(49))
        True
    """
    B = _target(A, base_field)
    factors = _factors(B)
    closed = base_field is not None and _is_closed(base_field)
    if _roots_missing(B, factors):
        return False
    if closed:
        if not _is_whole(base_field):
            from _sage_qqbar import QQbar
            if any(not z._is_real() for f in factors for z in ([_own_root(QQbar(f.root))] if f.degree == 1 else _closure_roots(B._base, f))):
                return False
    elif any(f.degree > 1 for f in factors):
        return False
    if all(f.e == 1 for f in factors):
        return True
    if all(f.degree == 1 for f in factors):
        return all(len(_kernel_rows(_shifted(B, f.root))) == f.e for f in factors if f.e > 1)
    # (the squarefree part of the characteristic polynomial kills exactly
    # the diagonalizable matrices)
    P = None
    for f in factors:
        Q = _at(f.cs, B)
        P = Q if P is None else P * Q
    return P.is_zero()


def diagonalization(A, base_field=None):
    """(D, P) with A P = P D, D diagonal and P invertible over base_field
    (default: the field of A's entries).  D has the eigenvalues in the order
    of eigenvalues(), over QQbar and AA the real ones ascending and then the
    others; the columns of P are the bases of eigenvectors_right().

    EXAMPLES::

        sage: A = matrix(QQ, 2, [1, 4, 1, 1]); D, P = A.diagonalization(); D, P
        (
        [ 3  0]  [   1    1]
        [ 0 -1], [ 1/2 -1/2]
        )
        sage: A * P == P * D
        True
        sage: matrix(QQ, 2, [5, 1, 0, 5]).diagonalization()
        Traceback (most recent call last):
        ...
        ValueError: not diagonalizable
    """
    from _sage_ffmat import FFMatrix
    from _sage_matrix import Matrix
    B = _target(A, base_field)
    n = B.nrows()
    if not n:
        ZZ = _sa().ZZ
        return Matrix(ZZ, [], 0), Matrix(ZZ, [], 0)
    F = base_field if base_field is not None else B._base
    factors = _factors(B)
    closed = _is_closed(F)
    if not closed and any(f.degree > 1 for f in factors) or _roots_missing(B, factors):
        raise ValueError("not diagonalizable over %s" % (F,))
    if closed and not is_diagonalizable(A, F):
        if not _is_whole(F) and is_diagonalizable(A, _sa().QQbar):
            raise ValueError("not diagonalizable over %s" % (F,))
        raise ValueError("not diagonalizable")
    diagonal, vectors = [], []
    pairs = _pairs(B, factors, "right", closed)
    if closed:
        pairs = [(F(z), vs, e) for z, vs, e in pairs]
        pairs.sort(key=_ft.cmp_to_key(lambda s, t: _closed_cmp(s[0], t[0])))
    for z, vs, e in pairs:
        if len(vs) < e:
            raise ValueError("not diagonalizable")
        for v in vs:
            diagonal.append(z)
            vectors.append([F(x) for x in v] if closed else list(v))
    D = [[diagonal[i] if i == j else 0 for j in range(n)] for i in range(n)]
    P = [list(r) for r in zip(*vectors)]
    if _is_rational_field(F):
        return Matrix(F, D, n), Matrix(F, P, n)
    return FFMatrix(F, D, n), FFMatrix(F, P, n)


def eigenspaces(A, side, format="all", var="a", multiplicity=False):
    """[(value, eigenspace)], with multiplicity [(value, eigenspace,
    multiplicity)], of a matrix that isn't over ZZ, QQ or SR.  The format "all"
    (also None) takes the eigenvalues in the field of the entries, over a
    number field in QQbar; "galois" one for each irreducible factor of the
    characteristic polynomial, its root var0, var1, ... in the field it generates.

    Over real and complex numbers they are those of the exact stored numbers,
    rounded (_float_eigenspaces); Sage refuses the right ones and often has
    the space 0 on the left.

    EXAMPLES::

        sage: K.<s> = QuadraticField(2); A = matrix(K, 2, [0, 1, -1, 0])
        sage: A.eigenspaces_right(format='galois')[0][1]
        Vector space of degree 2 and dimension 1 over Number Field in a0 with defining polynomial x^2 + 1 over its base field
        User basis matrix:
        [ 1 a0]
        sage: matrix(RR, 2, [1, 2, 0, 3]).eigenspaces_left()[0][1]
        Vector space of degree 2 and dimension 1 over Real Field with 53 bits of precision
        User basis matrix:
        [0.000000000000000  1.00000000000000]
    """
    from _sage_ffmat_more import _Sequence, _UserSubspace
    from _sage_qqbar import QQbar
    K, n = A._base, A.nrows()
    A._square_for(side)
    numeric = bool(getattr(K, "_numeric", False))
    if format not in (None, "all", "galois"):
        raise ValueError("format keyword must be None, 'all' or 'galois', not %s" % format)
    var = str(var)
    if numeric:
        found = _float_eigenspaces(A, side)
    elif format == "galois" and not _is_closed(K):
        if not hasattr(K, "is_field") or not K.is_field():
            raise NotImplementedError("eigenspaces over %r are not available in sagebrush yet" % (K,))
        B, found = A if side == "right" else A.transpose(), []
        for i, f in enumerate(_factors(A)):
            if f.degree == 1:
                found.append((K, f.root, _kernel_rows(_shifted(B, f.root)), f.e))
                continue
            L = _factor_field(A, f, var + str(i))
            C = B.change_ring(L)
            found.append((L, L.gen(), C._kernel_basis() if not n else _kernel_rows(_shifted(C, L.gen())), f.e))
    else:
        found = [(QQbar if vs and vs[0].parent().base_ring() is QQbar else K, z, vs, e) for z, vs, e in eigenvectors(A, side)]
    out = _Sequence()
    for F, z, vs, e in found:
        space = _UserSubspace(F, n, [list(v) for v in vs])
        out.append((z, space, e) if multiplicity else (z, space))
    return out


def _factor_field(A, f, name):
    """The field that the irreducible factor f of A's characteristic
    polynomial generates over A's, its generator, a root of f, called name."""
    K = A._base
    g = A.charpoly().parent()(f.cs)
    if _is_number_field(K):
        return K.extension(g, name)
    if _is_finite_field(K) and K.is_prime_field():
        from _sage_ff import GF
        return GF(int(K.order()) ** f.degree, name, modulus=g)
    raise NotImplementedError("the eigenvalues that are roots of %s, in an extension of %r, are not available in sagebrush yet" % (g, K))


def _float_eigenspaces(A, side):
    """[(field, value, basis, multiplicity)] of the eigenspaces over real or
    complex numbers, by descending real and then imaginary part.

    Our rule: the stored numbers are rational, so the matrix has exact
    eigenvalues, multiplicities and eigenspaces; these are computed, each
    basis brought to its reduced echelon form and only then rounded.  So each
    eigenvalue has at least one vector and at most as many as its
    multiplicity, and no tolerance is chosen.  (With the rounded value z the
    kernel of A - z is mostly 0: z is no eigenvalue of A, and A - z has a
    singular value of the size of the rounding error instead; Golub and Van
    Loan 5.4, 7.2.)  Simple eigenvalues have their vectors from
    _sage_realmat.Eigen, repeated ones from an exact elimination."""
    from _sage_matrix import Matrix, _norm
    from _sage_matrix_more import _exact_parts
    from _sage_qqbar import QQbar
    from _sage_realmat import _Field
    sa, K, n = _sa(), A._base, A.nrows()
    if not n:
        return []
    whole = K is sa.CDF or _is_complex(K)
    if not (whole or K is sa.RDF or _is_float(K)):
        raise NotImplementedError("eigenspaces over %r are not available in sagebrush yet" % (K,))
    R = K if _is_float(K) else sa.CC if whole else sa.RR
    E = _float_problem(A if R is K else A.change_ring(R), ValueError(_not_square(A, side)))
    if not whole and not all(r.real for r, _ in E.roots):
        raise NotImplementedError("eigenvalues outside %r are not available for eigenspaces: change_ring to complex numbers gives them" % (K,))
    zero, out = K(0), []
    # (- (0 - z): an eigenvalue 0 prints as in Sage; + 0: no entry -0)
    put = lambda z, vs, e: out.append((K, -(zero - K(z)), [[K(x) + zero for x in v] for v in vs], e))
    own, single = _Field(R), [(r, e) for r, e in E.roots if e == 1]
    if len(single) < len(E.roots):
        if E.triangular is not None:
            raise NotImplementedError("eigenspaces of a repeated eigenvalue are not available for entries of so different sizes")
        parts = [[_exact_parts(x) for x in r] for r in A._rows]
        if any(y for r in parts for _, y in r):
            L = sa.QuadraticField(-1, "I")
            B = sa.matrix(L, n, n, [L(sa.QQ(x)) + L(sa.QQ(y)) * L.gen() for r in parts for x, y in r])
        else:
            B = Matrix(sa.QQ, [[_norm(x) for x, _ in r] for r in parts], n)
        B = B if side == "right" else B.transpose()
        for f in _factors(B):
            if f.e > 1:
                for z, vs in [(f.root, _kernel_rows(_shifted(B, f.root)))] if f.degree == 1 else _outside(B, f):
                    put(QQbar(z), [[QQbar(x) for x in v] for v in vs], f.e)
        E._char, E.blocks, E.roots = E.char, None, single
    fine = _Field((sa.ComplexField if whole else sa.RealField)(own.p + 64))
    for (r, e), v in zip(single, E.vectors(side == "left", fine) if single else ()):
        v = [fine.element(*t) for t in v]
        first = next(x for x in v if x)
        put(own.element(*r.rounded(own, E.e)), [[x / first for x in v]], e)
    out.sort(key=lambda t: (t[1].real(), t[1].imag()) if whole else t[1], reverse=True)
    if any(s[1] == t[1] for s, t in zip(out, out[1:])):
        raise NotImplementedError("two eigenvalues of this matrix differ by less than the precision of %r: their eigenspaces are not told apart" % (K,))
    return out


def _is_whole(F):
    """Whether F is QQbar, not AA."""
    return F is _sa().QQbar


def _closed_cmp(x, y):
    """Real numbers first, ascending; then by real part and imaginary part."""
    from _sage_qqbar import _root_cmp
    a, b = x._is_real(), y._is_real()
    if a != b:
        return -1 if a else 1
    if a:
        return -1 if x < y else 1 if y < x else 0
    return _root_cmp(x, y)


# ------------------------------------------------------------------ real and complex fields of a given precision

def _float_problem(A, error):
    from _sage_realmat import Eigen
    if A.nrows() != A.ncols():
        raise error
    return Eigen(A)


def _order(z):
    """Real numbers ascending, then the others by |imaginary part|, real part, imaginary part."""
    x, y = z.real(), z.imag()
    return (0, x, x, x) if not y else (1, abs(y), x, y)


def _eigenvalue_field(A):
    from _sage_realmat import _Field
    return _Field(_sa().ComplexField(max(64, int(A._base.precision()))))


def _is_complex(K):
    return type(K).__name__ == "ComplexField_"


def _float_eigenvalues(A, extend):
    E = _float_problem(A, _pari_error(A))
    F = _eigenvalue_field(A)
    out = []
    for r, e in E.roots:
        z = F.element(*r.rounded(F, E.e))
        if extend or _is_complex(A._base) or r.real:
            out += [z] * e
    out.sort(key=_order)
    return _sa().Sequence(out, F.base) if out else _sa().Sequence([])


def _float_eigenvectors(A, side, extend, own=False):
    """The pairs over the complex field, rounded to nearest; with own those of
    a real matrix whose eigenvalues are all real over its own field, in its
    rounding mode."""
    from _sage_ffmat import FFVector
    from _sage_realmat import _Field
    E = _float_problem(A, ValueError(_not_square(A, side)))
    if any(e > 1 for _, e in E.roots):
        raise ValueError("a repeated eigenvalue: its eigenvectors over %s are not determined by rounding" % (A._base,))
    order = _eigenvalue_field(A)
    F = _Field(A._base if own and all(r.real for r, _ in E.roots) else _sa().ComplexField(int(A._base.precision())))
    out = []
    for (r, _), v in zip(E.roots, E.vectors(side == "left", F)):
        if extend or _is_complex(A._base) or r.real:
            out.append((_order(order.element(*r.rounded(order, E.e))),
                        (F.element(*r.rounded(F, E.e)), [FFVector(F.base, [F.element(*t) for t in v])], 1)))
    out.sort(key=lambda t: t[0])
    return [t for _, t in out]


def eigenmatrix(A, side, other=None):
    """(D, P) from the eigenvectors of a matrix over RealField(p) or
    ComplexField(p): A P = P D (right) or P A = D P (left), up to rounding.
    For a real matrix with real eigenvalues both are over its own field, each
    entry rounded once in that field's rounding mode; otherwise over
    ComplexField(p), rounded to nearest.

    EXAMPLES::

        sage: D, P = matrix(RealField(90), 2, [0, 3, 3, 0]).eigenmatrix_left()
        sage: D.diagonal(), max(abs(t) for t in (P * P.transpose() - 1).list()) < 1e-25
        ([-3.0000000000000000000000000, 3.0000000000000000000000000], True)
    """
    from _sage_ffmat import FFMatrix
    if other is not None:
        raise NotImplementedError("generalized eigenvector decomposition is implemented for RDF and CDF, but not for %s" % (A.base_ring(),))
    pairs = [(z, vs[0]) for z, vs, _ in _float_eigenvectors(A, side, True, not _is_complex(A._base))]
    n = len(pairs)
    F = pairs[0][0].parent() if pairs else A._base
    D = [[pairs[i][0] if i == j else F(0) for j in range(n)] for i in range(n)]
    P = [list(v) for _, v in pairs]
    if side == "right":
        P = [list(t) for t in zip(*P)]
    return FFMatrix(F, D), FFMatrix(F, P)
