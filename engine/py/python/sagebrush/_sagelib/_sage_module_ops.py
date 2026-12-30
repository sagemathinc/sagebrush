"""Index, saturation, intersection and sum of modules over ZZ and spaces over QQ.

Two independent bases P and Q: the pairs (c, d) of integer vectors with
c P + d Q = 0 are a saturated lattice, the integer vectors of a rational
kernel, and (c, d) -> c P maps it one to one onto the meeting of the two
lattices (c P = 0 gives c = 0, then d Q = 0 gives d = 0). In the same way
the vectors c P in a space V are those with c P K = 0, where K's columns are
a basis of the relations that define V."""

from fractions import Fraction as _F
from math import lcm as _lcm
from _sage_matrix import Matrix, _norm, _sa, _shape


def _exact(M):
    """Refuse a module that isn't over ZZ or QQ (the symbolic ring's)."""
    if M.base_ring() is not _sa().ZZ and M.base_ring() is not _sa().QQ:
        raise NotImplementedError("this operation on modules over %s is not available in sagebrush yet" % (M.base_ring(),))
    return M


def _is_module(M):
    from _sage_free_module import FreeModule_, _BasedModule
    return isinstance(M, (FreeModule_, _BasedModule))


def _rows(M):
    """The basis of M as rows; an ambient module's are made here."""
    n = M.degree()
    if _whole(M):
        _shape(n, n)
        return [[int(i == j) for j in range(n)] for i in range(n)]
    return [list(r) for r in M._basis]


def _whole(M):
    """Whether M is ZZ^n or QQ^n itself, by its kind (its basis isn't made)."""
    from _sage_free_module import _AmbientZZ
    return isinstance(M, _AmbientZZ) or M._basis is None


def _integral(rows):
    """(integer rows, d) with rows = integer rows / d."""
    d = _lcm(*(_F(x).denominator for r in rows for x in r))
    return [[int(_F(x) * d) for x in r] for r in rows], d


def _echelon(rows, over_zz):
    """The Hermite basis (over QQ: the reduced echelon basis) of the span."""
    from _sagebrush_lib import linalg, nf
    rows = [r for r in rows if any(r)]
    if not rows:
        return []
    if not over_zz:
        return [[_norm(x) for x in r] for r in linalg.rref(rows)[0] if any(r)]
    rows, d = _integral(rows)
    return [[_norm(_F(x, d)) for x in r] for r in nf.hermite_form(rows)]


def _made(M, rows, over_zz):
    """The module of M's degree with this echelon basis."""
    from _sage_free_module import _BasedModule, _BasedSpace
    sa = _sa()
    return (_BasedModule if over_zz else _BasedSpace)(sa.ZZ if over_zz else sa.QQ, M.degree(), rows)


def _relations(rows, over_zz):
    """A basis of the c with c * rows = 0; over ZZ of the integer ones."""
    from _sagebrush_lib import linalg
    n = len(rows)
    if not rows or not rows[0]:
        return [[int(i == j) for j in range(n)] for i in range(n)]
    _shape(len(rows[0]), n)
    K = [list(r) for r in linalg.kernel([list(c) for c in zip(*rows)])]
    return _saturated(K) if K and over_zz else K


def _combine(C, rows):
    return [[sum(c * r[j] for c, r in zip(cs, rows) if c) for j in range(len(rows[0]))] for cs in C]


def _meet_space(P, V, n):
    """The Hermite basis of the vectors of the lattice with the (independent)
    basis P that lie in the QQ-span of the rows V."""
    from _sagebrush_lib import linalg
    K = linalg.kernel(V) if V else [[int(i == j) for j in range(n)] for i in range(n)]
    left = [[sum(x * y for x, y in zip(p, k) if x and y) for k in K] for p in P]
    return _echelon(_combine(_relations(left, True), P), True)


def _saturated(rows):
    """A basis of the vectors of ZZ^n in the QQ-span of these independent rows.

    Let A be the rows, cleared of denominators, and U A^T = [H; 0] with U
    unimodular and H square, the Hermite form. Then A^T = W H for the first
    columns W of U^-1, and the rows of W^T are part of a basis of ZZ^n, so
    they span a saturated lattice: it is W^T = H^-T A, found from the top."""
    from _sagebrush_lib import nf
    A, _ = _integral(rows)
    H = nf.hermite_form([list(c) for c in zip(*A)])
    X = []
    for i, row in enumerate(A):
        for j, x in enumerate(X):
            h = H[j][i]
            if h:
                row = [a - h * b for a, b in zip(row, x)]
        X.append([a // H[i][i] for a in row])
    return X


def _coordinates(M, N):
    """The matrix C with M's basis = C * N's basis over QQ, or None when M is
    not in the QQ-span of N."""
    if not M.dimension() or _whole(N):
        return _rows(M)
    if not N.dimension():
        return None
    QQ = _sa().QQ
    try:
        return Matrix(QQ, _rows(N), N.degree()).solve_left(Matrix(QQ, _rows(M), M.degree()))._rows
    except ValueError:
        return None


class ModuleOps:
    """What ZZ^n, QQ^n, their submodules, spans and kernels share."""

    def _other(self, other, message="other must be a free module"):
        if not _is_module(other):
            raise TypeError(message)
        _exact(self)
        return _exact(other)

    def index_in(self, other):
        """The lattice index [other : self]: the absolute determinant of
        self's basis in coordinates of other's. It is a rational number when
        self isn't inside other, and +Infinity when self has smaller rank.

        EXAMPLES::

            sage: M = (ZZ^2).span([[2, 0], [0, 3]]); M.index_in(ZZ^2), (ZZ^2).index_in(M)
            (6, 1/6)
            sage: (ZZ^2).span([[2, 0]]).index_in(ZZ^2)
            +Infinity
            sage: (ZZ^2).span([[2, 0]]).index_in((ZZ^2).span([[0, 1]]))
            Traceback (most recent call last):
            ...
            ArithmeticError: vector is not in free module
        """
        sa = _sa()
        self._other(other)
        if self.base_ring() is not other.base_ring():
            raise NotImplementedError("lattice index only defined for modules over the same base ring.")
        n = self.dimension()
        if self.degree() != other.degree():
            raise ArithmeticError("self and other must be embedded in the same ambient space.")
        if _whole(self) and _whole(other):
            return sa.QQ(1)
        C = _coordinates(self, other)
        if C is None:
            raise ArithmeticError("vector is not in free module")
        if n < other.dimension():
            return sa.infinity
        if self.base_ring() is sa.QQ or not n:
            return sa.QQ(1)
        return sa.QQ(abs(Matrix(sa.QQ, C, n).determinant()))

    def saturation(self):
        """The vectors of ZZ^n in the QQ-span of self; a space over QQ is its own.

        EXAMPLES::

            sage: (ZZ^3).span([[2, 4, 6], [0, 3, 3]]).saturation()
            Free module of degree 3 and rank 2 over Integer Ring
            Echelon basis matrix:
            [1 0 1]
            [0 1 1]
        """
        _exact(self)
        n = self.degree()
        if self.base_ring() is _sa().QQ or _whole(self):
            return self
        if self.dimension() in (0, n):
            return _made(self, _rows(_sa().ZZ ** n) if self.dimension() else [], True)
        return _made(self, _echelon(_saturated(_rows(self)), True), True)

    def index_in_saturation(self):
        """The index of self in its saturation: the product of the elementary
        divisors of an integral basis.

        EXAMPLES::

            sage: (ZZ^3).span([[2, 4, 6], [0, 3, 3]]).index_in_saturation()
            6
            sage: span([[1/2, 0], [0, 3]], ZZ).index_in_saturation()
            3/2
        """
        sa = _sa()
        _exact(self)
        if self.base_ring() is sa.QQ or _whole(self) or not self.dimension():
            return sa.ZZ(1)
        from math import prod
        from _sagebrush_lib import nf
        rows, d = _integral(_rows(self))
        return sa.QQ(_norm(_F(prod(nf.elementary_divisors(rows)), d ** len(rows))))

    def intersection(self, other):
        """The vectors in both self and other. Of a module over ZZ and a
        space over QQ it is a module over ZZ.

        EXAMPLES::

            sage: (ZZ^3).span([[1, 1, 0], [0, 1, 1]]).intersection((ZZ^3).span([[1, 0, 0], [0, 2, 0]]))
            Free module of degree 3 and rank 1 over Integer Ring
            Echelon basis matrix:
            [2 2 0]
            sage: (ZZ^2).span([[1/2, 1]]) & QQ^2
            Free module of degree 2 and rank 1 over Integer Ring
            Echelon basis matrix:
            [1/2   1]
        """
        self._other(other)
        n = self.degree()
        if n != other.degree():
            raise ArithmeticError("self and other must be embedded in the same ambient space.")
        ZZ = _sa().ZZ
        if other.is_submodule(self):
            return other
        if self.is_submodule(other):
            return self
        P, Q = _rows(self), _rows(other)
        if self.base_ring() is not other.base_ring():
            P, Q = (P, Q) if self.base_ring() is ZZ else (Q, P)
            return _made(self, _meet_space(P, Q, n), True)
        over_zz = self.base_ring() is ZZ
        return _made(self, _echelon(_combine(_relations(P + Q, over_zz), P), over_zz), over_zz)

    __and__ = intersection

    def __add__(self, other):
        """The sum: all v + w. With a space over QQ it is a space over QQ.

        EXAMPLES::

            sage: (ZZ^2).span([[2, 0]]) + (ZZ^2).span([[0, 3]])
            Free module of degree 2 and rank 2 over Integer Ring
            Echelon basis matrix:
            [2 0]
            [0 3]
        """
        self._other(other, "other (=%s) must be a free module" % (other,))
        if self.degree() != other.degree():
            raise TypeError("ambient vector spaces must be equal")
        ZZ = _sa().ZZ
        over_zz = self.base_ring() is ZZ and other.base_ring() is ZZ
        return _made(self, _echelon(_rows(self) + _rows(other), over_zz), over_zz)

    def is_submodule(self, other):
        """Whether every vector of self is in other, and self's scalars are other's.

        EXAMPLES::

            sage: M = (ZZ^2).span([[2, 0]]); M.is_submodule(ZZ^2), M.is_submodule(QQ^2), (ZZ^2).is_submodule(M), M <= ZZ^2
            (True, True, False, True)
        """
        if not _is_module(other):
            return False
        ZZ = _sa().ZZ
        _exact(self), _exact(other)
        if self.degree() != other.degree() or self.dimension() > other.dimension():
            return False
        if other.base_ring() is ZZ and self.base_ring() is not ZZ:
            return False
        if other.base_ring() is not ZZ and _whole(other) or _whole(self) and _whole(other):
            return True
        C = _coordinates(self, other)
        return C is not None and (other.base_ring() is not ZZ or all(_F(x).denominator == 1 for r in C for x in r))

    def __le__(self, other):
        return self.is_submodule(other) if _is_module(other) else NotImplemented

    def __ge__(self, other):
        return other.is_submodule(self) if _is_module(other) else NotImplemented

    def __lt__(self, other):
        return self.is_submodule(other) and self != other if _is_module(other) else NotImplemented

    def __gt__(self, other):
        return other.is_submodule(self) and self != other if _is_module(other) else NotImplemented

    def zero_submodule(self):
        """The module {0} in the same ambient space.

        EXAMPLES::

            sage: (ZZ^2).zero_submodule().dimension()
            0
        """
        return _made(_exact(self), [], self.base_ring() is _sa().ZZ)

    def is_full(self):
        """Whether the rank is the degree.

        EXAMPLES::

            sage: (ZZ^2).span([[2, 0], [0, 3]]).is_full(), (ZZ^2).span([[2, 0]]).is_full()
            (True, False)
        """
        return self.dimension() == self.degree()

    def echelonized_basis_matrix(self):
        """The Hermite basis (over QQ: the reduced echelon basis), as rows.

        EXAMPLES::

            sage: (ZZ^2).span_of_basis([[2, 1], [1, 3]]).echelonized_basis_matrix()
            [1 3]
            [0 5]
        """
        rows = _echelon(_rows(_exact(self)), self.base_ring() is _sa().ZZ)
        return Matrix(getattr(self, "_entry_ring", self.base_ring()), rows, self.degree())

    def gram_matrix(self):
        """The products of the basis vectors, B * B^T.

        EXAMPLES::

            sage: M = (ZZ^2).span_of_basis([[2, 1], [1, 3]]); M.gram_matrix(), M.discriminant()
            (
            [ 5  5]
            [ 5 10], 25
            )
        """
        _exact(self)
        B = self.basis_matrix()
        return B * B.transpose()

    def discriminant(self):
        """The determinant of the Gram matrix.

        EXAMPLES::

            sage: (ZZ^2).span([[1, 2]]).discriminant()
            5
        """
        return self.gram_matrix().determinant()


def span(gens, base_ring=None, check=True, already_echelonized=False):
    """The module over ZZ, or the space over a field, that the vectors gens
    span. The ring is the vectors' own when it isn't given; vectors with
    fractions span a module over ZZ with span(gens, ZZ).

    EXAMPLES::

        sage: span([[1, 2], [3, 4]], ZZ)
        Free module of degree 2 and rank 2 over Integer Ring
        Echelon basis matrix:
        [1 0]
        [0 2]
        sage: span([vector(QQ, [1, 2])])
        Vector space of degree 2 and dimension 1 over Rational Field
        Basis matrix:
        [1 2]
    """
    from _sage_free_module import FreeModule, _module_rows
    from _sage_matrix import _read_rows
    ZZ, QQ = _sa().ZZ, _sa().QQ
    if hasattr(gens, "characteristic") and not hasattr(base_ring, "characteristic"):
        gens, base_ring = base_ring, gens      # (span(ZZ, vectors))
    if _is_module(gens):
        base_ring = gens.base_ring() if base_ring is None else base_ring
        gens = gens.basis()
    if not hasattr(gens, "__iter__"):
        raise TypeError("generators must be given as an iterable structure")
    gens = list(gens)
    if base_ring is None:
        if not gens or not hasattr(gens[0], "base_ring"):
            raise AttributeError("span needs a base ring for plain lists: span(gens, ZZ) or span(gens, QQ)")
        base_ring = gens[0].base_ring()
    if not gens:
        return FreeModule(base_ring, 0)
    if any(not hasattr(g, "__len__") for g in gens):
        raise TypeError("generators must be lists of ring elements or free module elements!")
    n = len(gens[0])
    if any(len(g) != n for g in gens):
        raise ValueError("The elements of gens (= %s) must be defined over base_ring (= %s) or its field of fractions." % (gens, base_ring))
    if base_ring is not ZZ and base_ring is not QQ:
        return (base_ring ** n).span(gens)
    rows = [[_F(_norm(QQ(x))) for x in r] for r in _read_rows(_module_rows(gens, n))]
    return _made(FreeModule(base_ring, n), _echelon(rows, base_ring is ZZ), base_ring is ZZ)
