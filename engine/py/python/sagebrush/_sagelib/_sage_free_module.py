"""Free modules, vector spaces and their elements, loaded on first use."""

from fractions import Fraction as _F
from _sage_matrix import (
    Matrix, Vector, _BasisVector, _EigenSpace, identity_matrix, vector, _SLOT_BYTES, _admit_plain_vector,
    _allocation_allowance, _is_sr, _bounded_list, _bounded_rows, _dim, _ffmat, _in_ring,
    _is_ffvector, _norm, _read_rows, _sa, _shape, _sr_rational, _vector_dim, _vector_ring,
)
from _sage_module_ops import ModuleOps


def VectorSpace(base, n):
    """The vector space base^n over a supported field.

    EXAMPLES::

        sage: VectorSpace(GF(2), 8)
        Vector space of dimension 8 over Finite Field of size 2
    """
    import _sage_ffmat
    n = _rank(n)
    if _sage_ffmat._is_ff(base):
        return _sage_ffmat.VectorSpace(base, n)
    if base is _sa().QQ:
        return VectorSpace_QQ(n)
    from _sage_frac import _FractionField
    if isinstance(base, _FractionField):
        return _FractionFieldSpace(base, _vector_dim(n))
    raise NotImplementedError("VectorSpace over %r is not available in sagebrush yet" % (base,))


def _rank(n):
    """n, or the integer that a number of another kind is (2.0 is 2, as in Sage)."""
    if hasattr(n, "__index__") or not isinstance(n, (int, float, _F, str)) and not hasattr(n, "parent"):
        return n
    try:
        return _sa().ZZ(n)
    except (TypeError, ValueError, ArithmeticError):
        return n  # (refused in words by _vector_dim)


def _rational(x):
    """x as an element of QQ: a decimal is the simple fraction that Sage
    reads (0.1 is 1/10), not the binary fraction that its double is."""
    return _norm(x if type(x) is int else _sa().QQ(x))


def _rational_or_as_is(x):
    try:
        return _rational(x)
    except (TypeError, ValueError):
        return _norm(x)  # (a constant of a ring that QQ doesn't read: m.solve_left decides)


def _integer_residues(R):
    """Whether R is ZZ/nZ, or polynomials over it (no extension of GF(p))."""
    if type(R).__name__ in ("PolynomialRing_ff_", "MPolynomialRing_"):
        R = R.base_ring()
    if type(R).__name__ == "_FractionField" or not hasattr(R, "characteristic") or not R.characteristic():
        return False
    return R.order() == R.characteristic()


def _wrong_length(space, v):
    """Whether v is a vector (no list) of another length than the space's."""
    return isinstance(v, (Vector, _ffmat().FFVector)) and len(v) != space.degree()


def _is_zero_scalar(v):
    """Whether v is a number equal to 0, which stands for the zero vector."""
    if isinstance(v, (int, float, _F)):
        return v == 0
    if hasattr(v, "__len__") or hasattr(v, "__iter__") or not hasattr(v, "parent") or v is None:
        return False
    try:
        return bool(v == 0)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return False


def _polynomials_over(R):
    """(B, names of the variables) when R is a ring of polynomials over B, ZZ,
    QQ, a number field, a finite field or integers mod n, or of their
    fractions; None for any other ring."""
    P = _ffmat()._numerators(R)
    if type(P).__name__ not in ("PolynomialRing_", "PolynomialRing_nf_", "PolynomialRing_ff_", "MPolynomialRing_"):
        return None
    B = P.base_ring()
    return (B, tuple(P.variable_names())) if B in (_sa().ZZ, _sa().QQ) or _ffmat()._nf_ring(B) or _ffmat()._characteristic(B) else None


def _goes_into(S, R):
    """Whether vectors over S come into a space over R, a ring of polynomials
    or of their fractions, entry by entry, as Sage has it: ZZ, GF(p) and
    polynomials over them go into every such ring of characteristic p, QQ
    only into the fractions, polynomials over QQ into none, number fields
    into none of characteristic p > 2; polynomials in quite other variables
    into no ring.  None where that isn't known."""
    ff, sa = _ffmat(), _sa()
    (B, names), q = _polynomials_over(R), _polynomials_over(S)
    C = q[0] if q else S
    p, n = ff._characteristic(R), ff._characteristic(C)
    if q and not set(q[1]) & set(names) or p and q and C is sa.QQ or p > 2 and ff._nf_ring(C):
        return False
    if not p and n:
        return None if B is sa.ZZ else False
    if p and (n % p or not n and not q and (S in (sa.SR, sa.AA, sa.QQbar) or ff._num_kind(S) is not None)):
        return False
    if q and q[1] != names:
        return None
    if not p:
        return C in (sa.ZZ, sa.QQ, B) or None
    if C is sa.QQ:
        return R.is_field()
    return C is sa.ZZ or C == B or type(C).__name__ == "IntegerModRing_" or None


def _member(space, v):
    """v in space, for a space over ZZ or QQ, as Sage has it: a vector whose
    entries are those of an element, or the integer (or double) 0 for the
    zero vector; no list or tuple, and no other scalar."""
    if isinstance(v, (int, float)) and not hasattr(v, "parent") or isinstance(v, int):
        return v == 0
    if not isinstance(v, (Vector, _ffmat().FFVector)) or len(v) != space.degree():
        return False
    R, over_ZZ = v.base_ring(), space.base_ring() is _sa().ZZ
    if type(v) is not _ffmat().FFVector and (R is _sa().ZZ or R is _sa().QQ):
        return space._contains_entries(list(v))
    # (_AmbientZZ first: its basis would be a matrix of n^2 entries)
    ambient = isinstance(space, _AmbientZZ) or space._basis is None
    kind = type(R).__name__
    if R.characteristic() if hasattr(R, "characteristic") else 0:
        # Residues, and constant polynomials over them, are read as
        # integers; by a proper submodule those of a prime field only.
        if not over_ZZ or kind == "_FractionField":
            return False
        try:
            entries = [int(_sa().ZZ(x)) for x in v]
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            return False
        if ambient:
            return True
        return (_integer_residues(R) and kind != "MPolynomialRing_" and _sa().is_prime(R.characteristic())
                and space._contains_entries(entries))
    if kind in ("ComplexField_", "ComplexDoubleField_"):
        return False
    if not ambient and (kind == "MPolynomialRing_" or kind == "PolynomialRing_" and over_ZZ and R.base_ring() is _sa().ZZ):
        # (as Sage: no ring holds these entries and the submodule's)
        return False
    try:
        if not ambient and not over_ZZ and getattr(R, "_numeric", False):
            return _real_member(space, v)
        return space._contains_entries([_rational(x) for x in v])
    except (TypeError, ValueError, ArithmeticError):
        return False


def _real_member(space, v):
    """Whether the real vector v is in a subspace of QQ^n: exactly, or in the
    arithmetic of v's field, where the coordinates in the space's basis,
    found from v's entries at the pivots, give v again. So (1/3, 1) is in the
    span of (1, 3), and (0.1, 0.3) isn't: 3*0.1 isn't 0.3 there."""
    if space._contains_entries([_F(*x.as_integer_ratio()) if isinstance(x, float) else _F(x.exact_rational()) for x in v]):
        return True
    if not space._basis:
        return False
    B, R = Matrix(_sa().QQ, space._basis), v.base_ring()
    pivots = B.pivots()
    # (v's entries at the pivots are c*B there)
    T = Matrix(_sa().QQ, [[r[p] for p in pivots] for r in B._rows]).inverse()
    n, one = len(B._rows), [v[p] for p in pivots]
    c = [sum((x * R(T[i, k]) for i, x in enumerate(one)), R(0)) for k in range(n)]
    return all(sum((c[k] * R(B[k, j]) for k in range(n)), R(0)) == v[j] for j in range(len(v)))


class _ModuleVector(Vector):
    """A fixed-length vector with an explicit parent, possibly a submodule."""

    def __init__(self, module, entries, immutable=False):
        super().__init__(entries)
        self._space, self._ring = module, module.base_ring()
        self._entry_ring = getattr(module, "_entry_ring", self._ring)
        self._immutable = immutable

    def is_immutable(self):
        return self._immutable

    def __copy__(self):
        return _ModuleVector(self._space, self)

    def _check_mutable(self):
        if self._immutable:
            raise ValueError("vector is immutable; please change a copy instead (use copy())")

    def __getitem__(self, i):
        if isinstance(i, slice):
            entries = list.__getitem__(self, i)
            R = self._entry_ring
            if R is _sa().ZZ or R is _sa().QQ:
                return _ModuleVector(FreeModule(R, len(entries)), entries)
            return vector(R, entries)
        return super().__getitem__(i)

    def __setitem__(self, i, value):
        self._check_mutable()
        R = self._entry_ring
        if isinstance(i, slice):
            n = len(range(*i.indices(len(self))))
            try:
                value = _bounded_list(_module_entries(value), n)
            except ValueError:
                raise IndexError("slice assignment would change dimension")
            if len(value) != n:
                raise IndexError("slice assignment would change dimension")
            value = [R(x) for x in value]
        else:
            value = R(value)
        list.__setitem__(self, i, value)

    def _linear_result(self, v, other=None):
        if type(v) is not Vector:
            return v
        P = self._space
        if isinstance(other, Vector):
            Q = other.parent()
            if self._ring in (_sa().ZZ, _sa().QQ) or other.base_ring() is not self._ring:
                # (_joined has been asked, but for vectors of one space)
                P = v._space
                return v if P is None else _ModuleVector(P, v)
            if P != Q:
                return v
        elif v.base_ring() is not self._ring:
            # The entries of a fractional lattice live in QQ even when
            # negation or an integer multiple preserves the ZZ-module.
            if self._entry_ring is self._ring or not isinstance(other, int):
                return v
        return _ModuleVector(P, v)

    def __add__(self, other):
        if isinstance(other, int) and other == 0:
            return self.__copy__()
        return self._linear_result(super().__add__(other), other)

    def __radd__(self, other):
        if isinstance(other, int) and other == 0:
            return self.__copy__()
        if type(other) is Vector and other.base_ring() is self._ring and self._ring in (_sa().ZZ, _sa().QQ):
            P = FreeModule(self._ring, len(other)) if other._space is None else other._space
            return _ModuleVector(P, other) + self
        if type(other) is Vector and {other.base_ring(), self._ring} == {_sa().ZZ, _sa().QQ}:
            return _ModuleVector(other.parent(), other) + self
        return super().__radd__(other)  # (raises for a list)

    def __sub__(self, other):
        if isinstance(other, int) and other == 0:
            return self.__copy__()
        if isinstance(other, Vector):
            return self + (-other)
        return super().__sub__(other)

    def __rsub__(self, other):
        if isinstance(other, int) and other == 0:
            return -self
        if type(other) is Vector:
            return (-self).__radd__(other)
        return NotImplemented

    def __neg__(self):
        return _ModuleVector(self._space, super().__neg__())

    def __mul__(self, other):
        v = super().__mul__(other)
        if isinstance(other, (int, _F)):
            return self._linear_result(v, other)
        return v

    def __rmul__(self, other):
        return self._linear_result(super().__rmul__(other), other)

    def __truediv__(self, other):
        v = super().__truediv__(other)
        if isinstance(other, (int, _F)):
            return self._linear_result(v)
        return v

    # Augmented assignments rebind, even for an immutable generator.
    __iadd__ = __add__
    __isub__ = __sub__
    __imul__ = __mul__


def _matrix_args(v, kwds):
    """Normalize matrix(v, ...) for a module element before matrix dispatch."""
    ring = kwds.pop("ring", None)
    if ring is None:
        # (len: a zero vector is false)
        ring = v._entry_ring if len(v) else _sa().ZZ
    nr, nc = kwds.pop("nrows", None), kwds.pop("ncols", None)
    if nr is None and nc is None:
        return (ring, [v] if len(v) else [])
    else:
        if nr is not None:
            nr = _dim(nr)
        if nc is not None:
            nc = _dim(nc, "columns")
        if nr is None:
            nr = len(v) // nc if nc else 0
        if nc is None:
            nc = len(v) // nr if nr else 0
        if nr * nc != len(v):
            raise ValueError("entries do not fill a matrix with the specified dimensions")
        return (ring, nr, nc, list(v))


# Sage 10.10 makes ambient SR conversion available to subspaces when
# symbolic linear algebra first constructs a space. Each target remembers
# the result of its first coercion lookup, including a failed lookup.
_symbolic_space_ready = False


def _hashed(rows):
    """Rows of entries as a key: a Rational has another hash than the Fraction it equals."""
    return tuple([tuple([(x._numerator, x._denominator) if isinstance(x, _F) and x._denominator != 1 else x for x in r]) for r in rows])


class FreeModule_(ModuleOps):
    """A kernel: a subspace of QQ^n or a saturated sublattice of ZZ^n,
    printed as Sage prints it.

    EXAMPLES::

        sage: V = matrix(QQ, [[1, 2, 3], [2, 4, 6]]).right_kernel(); V
        Vector space of degree 3 and dimension 2 over Rational Field
        Basis matrix:
        [   1    0 -1/3]
        [   0    1 -2/3]
        sage: V.dimension(), V.basis()
        (2, [(1, 0, -1/3), (0, 1, -2/3)])
    """
    # (the ring of the vectors of a kernel of polynomials, or of a space over their fractions, whose _base is SR: _over_ring)
    _ring = None

    def __init__(self, base, degree, basis):
        global _symbolic_space_ready
        self._base, self._degree, self._basis = base, degree, basis
        if _is_sr(base):
            _symbolic_space_ready = True

    def __repr__(self):
        ZZ = _sa().ZZ
        if self._base is ZZ:
            head = "Free module of degree %d and rank %d over Integer Ring\nEchelon basis matrix:" % (self._degree, len(self._basis))
        else:
            head = "Vector space of degree %d and dimension %d over %s\nBasis matrix:" % (self._degree, len(self._basis), self.base_ring())
        return head + "\n" + repr(self.basis_matrix())

    def basis_matrix(self):
        """The matrix whose rows are the basis.

        EXAMPLES::

            sage: matrix(QQ, [[1, 2, 3], [2, 4, 6]]).right_kernel().basis_matrix()
            [   1    0 -1/3]
            [   0    1 -2/3]
        """
        M = Matrix(self._base, self._basis, self._degree)
        return M if self.base_ring() is self._base else _in_ring(self._ring, M)

    def basis(self):
        """The echelonized basis.

        EXAMPLES::

            sage: matrix(QQ, [[1, 2, 3], [2, 4, 6]]).right_kernel().basis()
            [(1, 0, -1/3), (0, 1, -2/3)]
            sage: v = zero_matrix(QQ, 2).right_kernel().basis()[0]; v.base_ring(), v[0]//3
            (Rational Field, 1/3)
        """
        return _ffmat()._Basis(self.gens(), self)

    def _over_base(self, entries, ring=None):
        v = Vector(entries)
        v._ring = self.base_ring() if ring is None else ring
        return v

    def __call__(self, x=0):
        """The vector with entries x, which must be in the space.

        EXAMPLES::

            sage: V = matrix(QQ, [[1, 0]]).right_kernel(); V([0, 2]), V(0), V.gen(0)
            ((0, 2), (0, 0), (0, 1))
            sage: V([1, 2])
            Traceback (most recent call last):
            ...
            TypeError: element [1, 2] is not in free module
            sage: V = matrix(SR, [[1, 2]]).right_kernel(); v = V([2, -1]); v, v.base_ring(), (v + v).parent() == V
            ((2, -1), Symbolic Ring, True)
        """
        if _is_zero_scalar(x) or x is None and self._ring is not None:
            _admit_plain_vector(self._degree)
            x = [0] * self._degree
        x = _module_entries(x)
        if hasattr(x, "__len__") and len(x) != self._degree:
            raise TypeError("entries must be a list of length %d" % self._degree)
        _admit_plain_vector(self._degree)
        symbolic = _is_sr(self._base)
        own = None if self._ring is None else self._own(x)
        into = self._ring or self._base
        x = list(own) if own is not None else [into(t) if symbolic else _norm(_sa().QQ(t)) for t in _bounded_list(x, self._degree)]
        if len(x) != self._degree:
            raise TypeError("entries must be a list of length %d" % self._degree)
        if not (self._contains_symbolic(x) if symbolic else self._contains_entries(x)):
            raise TypeError("element %r is not in free module" % (x,))
        v = self._over_base(x)
        v._space = self
        return v

    def zero(self):
        return _ffmat()._frozen(self(0))

    def gens(self):
        """The generators as a tuple of immutable vectors."""
        return tuple(_BasisVector(self.base_ring(), r, self) for r in self._basis)

    def dimension(self):
        """The dimension (rank).

        EXAMPLES::

            sage: matrix(QQ, [[1, 2, 3], [2, 4, 6]]).right_kernel().dimension()
            2
        """
        return len(self._basis)

    rank = dimension

    def degree(self):
        """The dimension of the ambient space.

        EXAMPLES::

            sage: matrix(QQ, [[1, 2, 3], [2, 4, 6]]).right_kernel().degree()
            3
        """
        return self._degree

    def base_ring(self):
        """The base ring.

        EXAMPLES::

            sage: matrix(QQ, [[1, 2, 3], [2, 4, 6]]).right_kernel().base_ring()
            Rational Field
        """
        return self._ring if self._ring is not None and self._ring.is_field() else self._base

    def coordinate_vector(self, v):
        """The coordinates of v in the echelon basis.

        EXAMPLES::

            sage: V = matrix(QQ, 2, 3, [[1, 2, 3], [2, 4, 6]]).right_kernel()
            sage: V.coordinate_vector([1, 4, -3])
            (1, 4)
            sage: identity_matrix(QQ, 2).right_kernel().coordinate_vector(vector(QQ, [1, 0]))
            Traceback (most recent call last):
            ...
            ArithmeticError: vector is not in free module

        TESTS::

            sage: x = GF(5)['x'].fraction_field().gen(); V = matrix([[x, 2*x]]).row_space()
            sage: V.coordinates(vector([5, 10])), V.coordinate_vector(vector([-1, -2])), V.coordinates(vector([3, 1])), V.coordinates([1/x, 2/x])
            ([0], (4), [3], [1/x])
            sage: V.coordinates(vector([1, 1]))
            Traceback (most recent call last):
            ...
            ArithmeticError: vector is not in free module
            sage: V.coordinates(vector(GF(7), [1, 2]))
            Traceback (most recent call last):
            ...
            TypeError: a vector over Finite Field of size 7 has no coordinates in a space over Fraction Field of Univariate Polynomial Ring in x over Finite Field of size 5
            sage: W = matrix([[polygen(QQ), 1]]).right_kernel(); W.coordinates(W.basis()[0]), W.coordinates([0, 0])
            ([1], [0])
        """
        if self._ring is not None:
            return self._ring_coordinates(v)
        if _wrong_length(self, v) or not self._basis and _is_ffvector(v) and v.base_ring().characteristic():
            raise ArithmeticError(_NOT_IN_MODULE)
        if _is_ffvector(v) and v.base_ring().characteristic():
            raise TypeError("a vector over %r has no coordinates in %r" % (v.base_ring(), self))
        v = [0] * self._degree if _is_zero_scalar(v) else _module_entries(v)
        if not self._basis:
            # (converted to QQ first: '0' and None are 0, and a symbol is a TypeError)
            v = _bounded_list(v, self._degree)
            if len(v) != self._degree:
                raise TypeError("entries must be a list of length %d" % self._degree)
            if any(_sa().QQ(0 if x is None else x) != 0 for x in v):
                raise ArithmeticError("vector is not in free module")
            return self._over_base([])
        m = Matrix(_sa().QQ, self._basis)
        if not isinstance(v, Vector) and hasattr(v, "__len__") and len(v) != self._degree:
            raise TypeError("entries must be a list of length %d" % self._degree)
        try:
            return m.solve_left(Vector(_rational_or_as_is(x) for x in _bounded_list(v, self._degree)))
        except ValueError:
            raise ArithmeticError("vector is not in free module")

    def coordinates(self, v):
        return list(self.coordinate_vector(v))

    def _first_ngens(self, n):
        """The first n generators: V.<a,b> = QQ^2 in a file asks for them.

        EXAMPLES::

            sage: (QQ^3)._first_ngens(2)
            ((1, 0, 0), (0, 1, 0))
        """
        return tuple(self.gens()[:n])

    def _fractions(self):
        """The field of a space of polynomials or of their fractions."""
        return self._ring if self._ring.is_field() else self._ring.fraction_field()

    def _ring_entries(self, v):
        """The entries of v, a vector, a list or 0, converted into the field of _fractions."""
        F = self._fractions()
        zero = F(0)
        if v is None or _is_zero_scalar(v):
            _admit_plain_vector(self._degree)
            return [zero] * self._degree
        v = _bounded_list(_module_entries(v), self._degree)
        if len(v) != self._degree:
            raise TypeError("entries must be a list of length %d" % self._degree)
        return [zero if x is None or type(x) is int and x == 0 else F(x) for x in v]

    def _ring_coordinates(self, v):
        """coordinate_vector of a space with a _ring: the entries come into
        its field first, those of a vector only where its ring goes into it.
        The basis of a kernel over polynomials isn't Sage's, so in one that
        isn't the whole space only 0 and the basis vectors have coordinates.
        """
        own = self._own(v)
        F = self._fractions()
        if own is not None:
            return self._over_base([F(int(b is own)) for b in self._basis], F)
        if isinstance(v, Vector) or _is_ffvector(v):
            if len(v) != self._degree or not self._basis and any(x != 0 for x in v):
                raise ArithmeticError(_NOT_IN_MODULE)
            S = getattr(getattr(v, "_space", None), "_ring", None) or v.base_ring()
            goes = None if _polynomials_over(F) is None else _goes_into(S, F)
            if not self._basis and (goes is not False or self._ring.is_field()):
                return self._over_base([], F)
            if goes is None:
                raise NotImplementedError("the coordinates of a vector over %r in a space over %r are not available in sagebrush yet" % (S, self._ring))
            if not goes:
                raise TypeError("a vector over %r has no coordinates in a space over %r" % (S, self._ring))
        v = self._ring_entries(v)
        if all(x == 0 for x in v):
            return self._over_base([F(0)] * len(self._basis), F)
        if not self._contains_symbolic(v):
            raise ArithmeticError("vector is not in free module")
        pivots = self._pivots()
        if pivots is None or not self._ring.is_field() and len(pivots) != self._degree:
            raise NotImplementedError("coordinates in the basis of this space over %r are not available in sagebrush yet" % (self._ring,))
        return self._over_base([v[p] for p in pivots], F)

    def _ring_span(self, gens, within):
        """The span of gens over the field of a space with a _ring; within:
        they must be in this space."""
        R = self._ring
        if not R.is_field():
            raise NotImplementedError("the span of vectors over %r is not available in sagebrush yet" % (R,))
        from _sage_matrix_sr import _field_echelon
        if isinstance(gens, (_BasedModule, FreeModule_)):
            gens = gens.basis()
        # (0 is the zero vector, which spans nothing)
        rows = [self._ring_entries(r) for r in _bounded_rows(_module_entries(g) for g in gens if g is not None and not _is_zero_scalar(g))]
        if within and not all(map(self._contains_symbolic, rows)):
            raise ArithmeticError("argument gens (= %s) does not generate a submodule of self" % (gens,))
        rows = _field_echelon(rows, self._degree, R)[0] if rows else []
        V = FreeModule_(self._base, self._degree, [[R(x) for x in r] for r in rows if any(x != 0 for x in r)])
        V._ring = R
        return V

    def gen(self, i=0):
        """The i-th generator, also written V.i."""
        from operator import index
        return _generator(self, index(i))

    def _pivots(self):
        """For each basis vector a place where it has 1 and the others have
        0, as in a reduced basis; None when one has none."""
        B, pivots = self._basis, []
        for i, b in enumerate(B):
            p = next((j for j in range(self._degree) if b[j] == 1 and all(c[j] == 0 for k, c in enumerate(B) if k != i)), None)
            if p is None:
                return None
            pivots.append(p)
        return pivots

    def _contains_symbolic(self, v):
        """Whether the vector with the entries v is in this subspace over SR.

        EXAMPLES::

            sage: V = matrix(SR, [[1, x], [2, 2*x]]).right_kernel(); v = V.basis()[0]
            sage: v in V, vector(SR, [1, x]) in V, (v/x).parent() == V, vector(SR, [-2*x, 2]) in V
            (True, False, True, True)
        """
        SR = _sa().SR if self._ring is None else self._fractions()
        try:
            v = [SR(x) for x in v]
        except (TypeError, ValueError, ArithmeticError):
            return False
        # (the coefficient of a basis vector is v's entry at its pivot)
        B, pivots = self._basis, self._pivots()
        if pivots is None:
            return Matrix(SR, [list(b) for b in B] + [v], self._degree).rank() == len(B)
        return all(bool(v[j] - sum((v[p] * SR(b[j]) for p, b in zip(pivots, B)), SR(0)) == 0) for j in range(self._degree))

    def _own(self, v):
        """The basis vector that v is, one of basis() or a copy of it: these
        are over SR when the space is one of polynomials, and may have
        fractions; else None."""
        SR = _sa().SR
        if self.base_ring() is not SR or not isinstance(v, Vector) or v.base_ring() is not SR or len(v) != self._degree:
            return None
        return next((b for b in self._basis if all(bool(SR(x) == SR(y)) for x, y in zip(v, b))), None)

    def _over_ring(self, v):
        """Whether the vector v is in this space, for the ring R of its
        vectors (_ring): fractions of polynomials, or polynomials, where a
        kernel has the vectors with entries in R.  Known for the vectors over
        the rings of _goes_into; refused for others, and for a combination of
        the basis with fractions in a kernel over R, but for the basis
        vectors themselves.

        TESTS::

            sage: R = QQ['x']; x = R.gen(); V = matrix([[1, 1/x]]).right_kernel(); W = matrix([[x, 1]]).right_kernel(); V.base_ring()
            Fraction Field of Univariate Polynomial Ring in x over Rational Field
            sage: vector([-1/x, 1]) in V, vector([x, -x^2]) in V, vector([1, x]) in V, vector(QQ, [0, 0]) in V, V([1, -x])
            (True, True, False, True, (1, -x))
            sage: vector([-1, x]) in W, vector([1, 2]) in W, vector([1/x, 1]) in W, vector(ZZ, [0, 0]) in W, vector(GF(5), [0, 0]) in W
            (True, False, False, True, False)
            sage: U = matrix([[1, x, 0]]).right_kernel(); b = U.basis()[0]; b in U, vector(b) in U, b[:] in U, U(b) in U, b in W
            (True, True, True, True, False)
            sage: F = GF(5)['x'].fraction_field(); x = F.gen(); V = matrix([[x, 2*x], [1, 2]]).row_space(); z = ZZ['x'].gen()
            sage: vector([1, 2]) in V, vector([1, 1]) in V, vector([0, 5]) in V, vector(QQ, [1/2, 1]) in V, vector([z, 7*z]) in V, vector(GF(3), [0, 0]) in V
            (True, False, True, True, True, False)
            sage: vector(RR, [0, 0]) in W  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: whether a vector over Real Field with 53 bits of precision is in a space over Univariate Polynomial Ring in x over Rational Field isn't known in sagebrush yet
        """
        R = self._ring
        if isinstance(v, int):
            return v == 0
        if not (isinstance(v, Vector) or _is_ffvector(v)) or len(v) != self._degree:
            return False
        if self._own(v) is not None:
            return True
        of = getattr(v, "_space", None)
        S = getattr(of, "_ring", None) or v.base_ring()
        goes = None if _polynomials_over(R) is None else _goes_into(S, R)
        if goes and _ffmat()._characteristic(R):
            F = R if R.is_field() else R.fraction_field()
            try:
                v = [F(x) for x in v]
            except ZeroDivisionError:
                return False  # (1/p)
            except (TypeError, ValueError, ArithmeticError):
                goes = None
        if goes is None:
            raise NotImplementedError("whether a vector over %r is in a space over %r isn't known in sagebrush yet" % (S, R))
        if not goes:
            return False
        if not self._contains_symbolic(v):
            return False
        try:
            return all(R(x) == x for x in v)
        except (TypeError, ValueError, ArithmeticError):
            # (a combination of this basis, which has fractions; Sage's has none)
            raise NotImplementedError("the basis of polynomials of a kernel over %r is not available in sagebrush yet" % (R,)) from None

    def subspace(self, gens):
        """The subspace spanned by gens (over QQ).

        EXAMPLES::

            sage: VectorSpace(QQ, 3).subspace([[1, 2, 3], [2, 4, 7]])
            Vector space of degree 3 and dimension 2 over Rational Field
            Basis matrix:
            [1 2 0]
            [0 0 1]
            sage: x = GF(5)['x'].fraction_field().gen(); V = matrix([[x, 2*x]]).row_space()
            sage: V.subspace([vector([6, 7])]) == V, V.span([[5, 10]]).dimension(), V.span([[x, 1]]).basis()
            (True, 0, [(1, 1/x)])
        """
        if self._ring is not None:
            return self._ring_span(gens, True)
        from _sagebrush_lib import linalg
        rows = [[_F(_rational(x)) for x in g] for g in _bounded_rows(_module_rows(gens, self._degree))]
        if not rows:
            return FreeModule_(self._base, self._degree, [])
        R, _ = linalg.rref(rows)
        return FreeModule_(self._base, self._degree, [r for r in R if any(x != 0 for x in r)])

    def span(self, gens):
        if self._ring is not None:
            return self._ring_span(gens, False)
        if self._base is _sa().ZZ:
            return FreeModule(self._base, self._degree).span(gens)
        return self.subspace(gens)

    def __eq__(self, other):
        if isinstance(other, (_BasedModule, _EigenSpace)):
            return other == self
        return isinstance(other, FreeModule_) and (self is other or (self._base, self._ring, self._degree, self.dimension()) == (
            other._base, other._ring, other._degree, other.dimension()) and self._echelon_basis() == other._echelon_basis())

    def _echelon_basis(self):
        return self._basis

    def __hash__(self):
        if self._base is _sa().QQ and len(self._basis) == self._degree:
            return hash(("QQ^n", self._degree))  # (equal to the ambient space)
        if self._base is _sa().ZZ and len(self._basis) == self._degree:
            return hash(("ZZ^n", self._degree))
        if _is_sr(self._base):
            # (equal spaces can have bases written in different ways)
            return hash(("SR", self._degree, len(self._basis)))
        return hash((repr(self._base), self._degree, _hashed(self._echelon_basis() or ())))

    def __contains__(self, v):
        if isinstance(v, dict):
            return False
        if self._ring is not None:
            return self._over_ring(v)
        if isinstance(v, _ModuleVector) and _is_sr(self._base):
            # A change of scalars into a symbolic kernel requires
            # containment of the source module, not just this vector.
            source = v.parent()
            if source is self:
                return True
            if source.degree() != self._degree:
                return False
            if source._basis is None:
                return self.dimension() == self._degree
            try:
                self.basis_matrix().solve_left(source.basis_matrix())
                return True
            except ValueError:
                return False
        if _is_sr(self._base):
            if isinstance(v, int):
                return v == 0
            if not (isinstance(v, Vector) or _is_ffvector(v)) or len(v) != self._degree:
                return False  # (no list)
            # (where the parents have a coercion between them, as Sage: over SR, a vector of a subspace over QQ, and
            # into the whole space any vector of characteristic 0; not vector(ZZ, [2, -1]) into a proper subspace)
            R = v.base_ring()
            if R is not self._base and (hasattr(R, "characteristic") and R.characteristic()
                                        or getattr(v, "_space", None) is None and len(self._basis) != self._degree):
                return False
            return self._contains_symbolic(v)
        if isinstance(v, Vector) and _is_sr(v.base_ring()):
            if not self._basis:
                return len(v) == self._degree and all(bool(x == 0) for x in v)
            if len(v) != self._degree or not _symbolic_conversion(self, v):
                return False
            return self._contains_entries(_symbolic_entries(v))
        return _member(self, v)

    def _contains_entries(self, v):
        """Whether the vector with these rational entries is in the space."""
        if len(v) != self._degree:
            return False
        if not self._basis:
            return all(x == 0 for x in v)
        from _sagebrush_lib import linalg
        if linalg.rank(self._basis + [v]) != len(self._basis):
            return False
        if self._base is _sa().ZZ:
            # (in the lattice: the coordinates on the basis, unique as the basis is independent, all integers; an
            # integral vector of the span need not be in it, (1, 0) in the span of (2, 0), (0, 1))
            c = Matrix(_sa().QQ, self._basis, self._degree).solve_left(Vector(_F(x) for x in v))
            return all(_F(x).denominator == 1 for x in c)
        return True


_integer_modules = {}


def FreeModule(base, rank, **kwds):
    """The ambient free module of the given rank over ZZ or QQ.

    EXAMPLES::

        sage: FreeModule(ZZ, 2).gens()
        ((1, 0), (0, 1))

    Equal spaces have equal hashes, whichever way they were made::

        sage: K = matrix(QQ, [[1, 2]]).right_kernel(); U = (QQ^2).span_of_basis([[4, -2]]); Z = FreeModule(ZZ, 2)
        sage: U == K, len({U, K}), len({Z, vector([1, 2]).parent(), Z.span([[1, 0], [0, 1]])})
        (True, 1, 1)
    """
    rank = _rank(rank)
    if not kwds:
        if base is _sa().ZZ:
            from weakref import ref
            n = _vector_dim(rank)
            saved = _integer_modules.get(n)
            module = saved() if saved is not None else None
            if module is None:
                def forget(dead):
                    if _integer_modules.get(n) is dead:
                        del _integer_modules[n]

                module = _BasedModule(base, n, None)
                _integer_modules[n] = ref(module, forget)
            return module
        if base is _sa().QQ:
            return VectorSpace_QQ(rank)
        if _ffmat()._nf_ring(base):
            return VectorSpace(base, rank)
    raise NotImplementedError("FreeModule over %r with options %s is not available in sagebrush yet" % (base, sorted(kwds)))


_NOT_IN_MODULE = "The given vector does not belong to this free module"


def _generator(module, i):
    if not 0 <= i < module.dimension():
        raise ValueError("Generator %s not defined." % i)
    if module._basis is None:
        # A single generator needs only one row of the identity.
        _admit_plain_vector(module._degree)
        entries = (int(i == j) for j in range(module._degree))
    else:
        entries = (_norm(x) for x in module._basis[i])
    return _ModuleVector(module, entries, immutable=True)


def _module_entries(v):
    if isinstance(v, dict):
        raise TypeError("can't initialize vector from nonzero non-list")
    return v


def _module_rows(gens, degree):
    from itertools import repeat
    if isinstance(gens, (_BasedModule, FreeModule_)):
        gens = gens.basis()
    for row in _module_entries(gens):
        if isinstance(row, int) and row == 0:
            yield repeat(0, degree)
        else:
            yield _module_entries(row)


def _generators(module, gens, check=False, user_basis=False):
    rows = _read_rows(_module_rows(gens, module.degree()))
    if any(len(r) != module.degree() for r in rows):
        raise TypeError("each element of basis must be in the ambient vector space")
    if module.base_ring() is _sa().QQ:
        rows = [[_rational(x) for x in r] for r in rows]
    # A span reads rational entries (including strings) over QQ. Require
    # integral ZZ generators before testing containment in a submodule.
    m = None
    if module.base_ring() is _sa().ZZ and not user_basis:
        m = Matrix(_sa().QQ, rows, module.degree())
        if check or all(_F(x).denominator == 1 for r in m._rows for x in r):
            m = Matrix(_sa().ZZ, m._rows, module.degree())
    if check and any(not module._contains_entries(r) for r in rows):
        raise ArithmeticError("argument gens (= %s) does not generate a submodule of self" % gens)
    return m if m is not None else Matrix(module.base_ring(), rows, module.degree())


def _span_of_basis(module, basis):
    """Span with the specified ordered basis, without echelonizing it."""
    m = _generators(module, basis, user_basis=True)
    if m.rank() != m.nrows():
        raise ValueError("the given basis vectors must be linearly independent")
    cls = _BasedSpace if module.base_ring() is _sa().QQ else _BasedModule
    return cls(module.base_ring(), module.degree(), m._rows, user_basis=True)


def _sum_parent(P, Q):
    """Sum of two distinct submodules over the same ring."""
    R, n = P.base_ring(), P.degree()
    if isinstance(P, _AmbientZZ) or isinstance(Q, _AmbientZZ) or P._basis is None or Q._basis is None:
        for T in (P, Q):
            if getattr(T, "_entry_ring", R) is not R:
                if T._contains_ambient():
                    return T
                raise TypeError("cannot add a fractional lattice element to an ambient integer vector")
        return FreeModule(R, n)
    from itertools import chain
    cls = _BasedSpace if R is _sa().QQ else _BasedModule
    T = cls(R, n, []).span(chain(P._basis, Q._basis))
    # A containing module keeps its basis.
    for S in (P, Q):
        if S.dimension() == T.dimension() and (R is _sa().QQ or S == T):
            return S
    T._user_basis = True  # (Sage's label, though the basis is an echelon form)
    return T


def _rational_sum(Z, Q):
    """The space of the sum of a vector of Z, a module over ZZ, and one of
    Q over QQ: Q with its own basis when it holds Z."""
    n = Q.degree()
    if Q.dimension() == n:
        return Q
    # (_AmbientZZ first: its basis would be a matrix of n^2 entries)
    if isinstance(Z, _AmbientZZ) or Z._basis is None:
        return VectorSpace_QQ(n)
    if not Q._basis and Z._basis:
        return _BasedSpace(_sa().QQ, n, Z._basis, user_basis=True)
    from itertools import chain
    T = _BasedSpace(_sa().QQ, n, []).span(chain(Z._basis, Q._basis))
    if T.dimension() == Q.dimension():
        return Q
    T._user_basis = True
    return T


def _join(P, Q):
    """The parent of the sum of a vector of P and one of Q, spaces over ZZ or QQ."""
    if P is Q:
        return P
    if P.base_ring() is Q.base_ring():
        return P if P == Q else _sum_parent(P, Q)
    return _rational_sum(P, Q) if P.base_ring() is _sa().ZZ else _rational_sum(Q, P)


def _joined(r, a, b):
    """The vector r = a + b or a - b, where a or b is in a space of its own,
    as an element of the sum of the two spaces."""
    ZZ, QQ = _sa().ZZ, _sa().QQ
    if a.base_ring() not in (ZZ, QQ) or b.base_ring() not in (ZZ, QQ):
        return r
    P, Q = a.parent(), b.parent()
    if not isinstance(P, (FreeModule_, _BasedModule)) or not isinstance(Q, (FreeModule_, _BasedModule)):
        return r
    # Adding up vectors of two spaces asks for the same sum again and again.
    known = Q.__dict__.setdefault("_sums", {})
    held = known.get(id(P))
    if held is not None and held[0]() is P:
        T = held[1]
    else:
        from weakref import ref
        T = _join(P, Q)
        if len(known) > 8:
            known.clear()
        known[id(P)] = ref(P), T
    return r if isinstance(T, (_AmbientZZ, VectorSpace_QQ)) else _ModuleVector(T, r)


class _BasedModule(ModuleOps):
    """An ambient integer module (basis None), lattice or ordered span.

    Keep these parents separate from ordinary vector spaces and kernels.
    A lattice tests integrality of coordinates, not just linear dependence.
    """

    def __init__(self, base, degree, basis, user_basis=False):
        self._base, self._degree, self._basis = base, degree, basis
        self._user_basis = user_basis
        self._entry_ring = base
        if base is _sa().ZZ and basis and any(not isinstance(x, int) for r in basis for x in r):
            self._entry_ring = _sa().QQ
        self._gens = {}
        self._family = self._zero = None

    def __repr__(self):
        if self._basis is None:
            return "Ambient free module of rank %d over the principal ideal domain Integer Ring" % self._degree
        if self._base is _sa().ZZ:
            head = "Free module of degree %d and rank %d over Integer Ring" % (self._degree, len(self._basis))
            label = "Echelon basis matrix:"
        else:
            head = "Vector space of degree %d and dimension %d over %s" % (self._degree, len(self._basis), self._base)
            label = "Basis matrix:"
        if self._user_basis:
            label = "User basis matrix:"
        return head + "\n" + label + "\n" + repr(self.basis_matrix())

    def degree(self):
        return self._degree

    def base_ring(self):
        return self._base

    def dimension(self):
        return self._degree if self._basis is None else len(self._basis)

    rank = dimension

    def basis_matrix(self):
        if self._basis is None:
            return identity_matrix(self._base, self._degree)
        return Matrix(self._entry_ring, self._basis, self._degree)

    def gen(self, i=0):
        from operator import index
        i = index(i)
        if i not in self._gens:
            self._gens[i] = _generator(self, i)
        return self._gens[i]

    def basis(self):
        if self._family is None:
            _shape(self.dimension(), self._degree)
            self._family = _ffmat()._Basis([self.gen(i) for i in range(self.dimension())], self)
        return self._family

    def gens(self):
        return tuple(self.basis())

    def zero(self):
        if self._zero is None:
            _admit_plain_vector(self._degree)
            self._zero = _ModuleVector(self, [0] * self._degree, immutable=True)
        return self._zero

    def _entries(self, v):
        _admit_plain_vector(self._degree)
        if _is_zero_scalar(v):
            return [0] * self._degree
        try:
            entries = _bounded_list(_module_entries(v), self._degree)
        except ValueError:
            entries = None
        if entries is None or len(entries) != self._degree:
            raise TypeError("x must be a list of the right length" if self._basis is None else "entries must be a list of length %d" % self._degree)
        return entries

    def coordinate_vector(self, v):
        """Coordinates over the fraction field, even for an integer lattice."""
        try:
            w = VectorSpace_QQ(self._degree)(self._entries(v))
        except (TypeError, ValueError):
            if self._basis is not None and not _wrong_length(self, v):
                raise
            w = VectorSpace_QQ(self._degree).coordinate_vector(v)
        if self._basis is None:
            if not all(x in self._base for x in w):
                raise ArithmeticError(_NOT_IN_MODULE)
            return w
        if not self._basis:
            if any(w):
                raise ArithmeticError("vector is not in free module")
            return vector(_sa().QQ, [])
        try:
            return Matrix(_sa().QQ, self._basis).solve_left(w)
        except ValueError:
            raise ArithmeticError("vector is not in free module")

    def coordinates(self, v):
        return list(self.coordinate_vector(v))

    def __call__(self, v=0):
        if isinstance(v, _ModuleVector) and v.parent() is self:
            return v
        entries = self._entries(v)
        if self._basis is not None and not self._contains_entries(entries):
            raise TypeError("element %s is not in free module" % entries)
        return _ModuleVector(self, (self._entry_ring(x) for x in entries))

    def _contains_ambient(self):
        # For a fractional lattice these are the coordinates of the
        # standard generators. Each must have integral coordinates.
        return self.dimension() == self._degree and all(
            x in self._base for x in self.basis_matrix().inverse().list())

    def _contains_entries(self, v):
        try:
            if self._basis is None:
                return all(self._base(x) == x for x in v)
            c = self.coordinate_vector(v)
        except (ArithmeticError, TypeError, ValueError):
            return False
        return self._base is not _sa().ZZ or all(x in self._base for x in c)

    def __contains__(self, v):
        if isinstance(v, _ModuleVector) and v.parent() is self:
            return True
        if not isinstance(v, Vector) or len(v) != self._degree:
            return _member(self, v)
        if self._base is _sa().ZZ and v.base_ring() is self._base:
            # Comparison with an ambient ZZ-vector requires a common
            # parent, even when this one vector has integral coordinates.
            if self._entry_ring is not self._base and (not isinstance(v, _ModuleVector) or v.parent()._basis is None):
                if not self._contains_ambient():
                    return False
            if self._basis is None and getattr(v, "_entry_ring", self._base) is not self._base:
                if not v.parent()._contains_ambient():
                    return False
        if _is_sr(v.base_ring()):
            if not _symbolic_conversion(self, v):
                return False
            return self._contains_entries(_symbolic_entries(v))
        return _member(self, v)

    span_of_basis = _span_of_basis

    def submodule(self, gens):
        """The span of generators in this module."""
        return self._span(gens, check=True)

    def span(self, gens):
        """Span in the ambient module, even for generators outside self."""
        return self._span(gens, check=False)

    def _span(self, gens, check):
        m = _generators(self, gens, check)
        if self._base is _sa().ZZ and m.base_ring() is not self._base:
            from _sage_module_ops import _echelon
            rows = _echelon(m._rows, True)
        else:
            rows = m.row_space()._basis if m.nrows() and m.ncols() else []
        return type(self)(self._base, self._degree, rows)

    def _echelon_basis(self):
        if not self._user_basis or not self._basis:
            return self._basis
        if self._entry_ring is not self._base:
            # (a lattice with fractions: its row space over QQ is larger)
            from _sage_module_ops import _echelon
            return _echelon(self._basis, True)
        return self.basis_matrix().row_space()._basis

    def __eq__(self, other):
        if isinstance(other, _EigenSpace):
            return other == self
        if not isinstance(other, (_BasedModule, FreeModule_)) or self._base is not other._base or self._degree != other._degree:
            return False
        if self is other:
            return True
        if self.dimension() != other.dimension():
            return False  # (before any echelon form)
        if self._base is _sa().QQ and isinstance(other, VectorSpace_QQ):
            return True
        if isinstance(other, _AmbientZZ):
            rows = None
        else:
            rows = other._echelon_basis() if isinstance(other, _BasedModule) else other._basis
        if self._basis is None or rows is None:
            basis = rows if self._basis is None else self._echelon_basis()
            return basis is None or (len(basis) == self._degree and all(
                x == int(i == j) for i, r in enumerate(basis) for j, x in enumerate(r)))
        return self._echelon_basis() == rows

    def __hash__(self):
        # (as an equal space of FreeModule_, an ambient one too)
        if self.dimension() == self._degree:
            return hash(("ZZ^n" if self._base is _sa().ZZ else "QQ^n", self._degree))
        return hash((repr(self._base), self._degree, _hashed(self._echelon_basis())))


def _symbolic_conversion(target, v):
    if not isinstance(v, _ModuleVector):
        if isinstance(target, _AmbientZZ) or target._basis is None:
            return True
        if not hasattr(target, "_ambient_sr"):
            target._ambient_sr = _symbolic_space_ready
        return target._ambient_sr
    source = v.parent()
    # Conversion out of a symbolic kernel requires the target space
    # (extended to SR) to lie in that kernel, even for a shared vector.
    if source.degree() != target.degree():
        return False
    if source.dimension() == source.degree():
        return True
    if isinstance(target, _AmbientZZ) or target.dimension() > source.dimension():
        return False
    if not target.dimension():
        return True
    basis = Matrix(_sa().QQ, (_symbolic_entries(r) for r in source._basis))
    try:
        basis.solve_left(target.basis_matrix())
        return True
    except ValueError:
        return False


def _symbolic_entries(v):
    entries = [_sr_rational(x) for x in v]
    if not all(isinstance(x, (int, _F)) or type(x).__name__ == "Rational" for x in entries):
        raise NotImplementedError("symbolic submodule membership requires exact rational entries")
    return entries


class _BasedSpace(_BasedModule):
    subspace = _BasedModule.submodule


class VectorSpace_QQ(FreeModule_):
    """QQ^n.

    EXAMPLES::

        sage: V = VectorSpace(QQ, 3); V
        Vector space of dimension 3 over Rational Field
        sage: V([1, 2, 3]), V.dimension(), V.zero()
        ((1, 2, 3), 3, (0, 0, 0))
    """

    def __init__(self, n):
        self._base, self._degree = _sa().QQ, _vector_dim(n)
        self._basis = None

    def __repr__(self):
        return "Vector space of dimension %d over Rational Field" % self._degree

    def __call__(self, x=0):
        """The vector with entries x (0: the zero vector).

        EXAMPLES::

            sage: VectorSpace(QQ, 3)([1, 2, 3/4])
            (1, 2, 3/4)
        """
        if _is_zero_scalar(x):
            return self.zero().__copy__()
        _admit_plain_vector(self._degree)
        if hasattr(x, "__len__") and len(x) != self._degree:
            raise TypeError("entries must be a list of length %d" % self._degree)
        v = _bounded_list(_module_entries(x), self._degree)
        if len(v) != self._degree:
            raise TypeError("entries must be a list of length %d" % self._degree)
        w = Vector(_rational(t) for t in v)
        w._ring = _sa().QQ
        return w

    def basis(self):
        """The standard basis.

        EXAMPLES::

            sage: VectorSpace(QQ, 2).basis()
            [(1, 0), (0, 1)]
        """
        import _sage_ffmat
        n, _ = _shape(self._degree, self._degree)
        return _sage_ffmat._Basis([_sage_ffmat._frozen(self._qq_vector(int(i == j) for j in range(n))) for i in range(n)], self)

    @staticmethod
    def _qq_vector(entries):
        w = Vector(entries)
        w._ring = _sa().QQ
        return w

    gens = basis

    def dimension(self):
        """The dimension.

        EXAMPLES::

            sage: VectorSpace(QQ, 4).dimension()
            4
        """
        return _sa().Integer(self._degree)

    rank = dimension

    def zero(self):
        """The zero vector.

        EXAMPLES::

            sage: VectorSpace(QQ, 2).zero()
            (0, 0)
        """
        _admit_plain_vector(self._degree)
        w = Vector([0] * self._degree)
        w._ring = _sa().QQ
        return _ffmat()._frozen(w)

    def basis_matrix(self):
        """The identity matrix.

        EXAMPLES::

            sage: VectorSpace(QQ, 2).basis_matrix()
            [1 0]
            [0 1]
        """
        return identity_matrix(_sa().QQ, self._degree)

    def coordinate_vector(self, v):
        """The coordinates of v: v itself.

        EXAMPLES::

            sage: VectorSpace(QQ, 2).coordinate_vector([1, 2])
            (1, 2)
        """
        try:
            return self(v)
        except (TypeError, ValueError):
            try:
                if isinstance(v, (Vector, _ffmat().FFVector)) and _integer_residues(v.base_ring()):
                    return self([_sa().ZZ(x) for x in v])
            except (TypeError, ValueError, ArithmeticError):
                pass
            raise ArithmeticError(_NOT_IN_MODULE) from None

    span_of_basis = _span_of_basis

    def coordinates(self, v):
        return list(self.coordinate_vector(v))

    def random_element(self):
        """A random vector.

        EXAMPLES::

            sage: len(VectorSpace(QQ, 3).random_element())
            3
        """
        import random as _r
        _admit_plain_vector(self._degree)
        return Vector(_norm(_F(_r.randint(-2, 2), _r.randint(1, 2))) for _ in range(self._degree))

    def __contains__(self, v):
        """Whether v is a vector of rational entries of this length (or 0);
        a list is not.

        EXAMPLES::

            sage: 0 in QQ^2, [1, 2] in QQ^2, vector([1, 2]) in QQ^2, vector([1, 2, 3]) in QQ^2
            (True, False, True, False)
        """
        if isinstance(v, _ModuleVector) and _is_sr(v.base_ring()):
            return _symbolic_conversion(self, v) and self._contains_entries(_symbolic_entries(v))
        return _member(self, v)

    def _contains_entries(self, v):
        return len(v) == self._degree

    def __eq__(self, o):
        if isinstance(o, _EigenSpace):
            return o == self
        # (a subspace of full dimension is the space itself)
        return (isinstance(o, (_BasedSpace, FreeModule_)) and o._base is self._base
                and o._degree == self._degree and o.dimension() == self._degree)

    def __hash__(self):
        return hash(("QQ^n", self._degree))


class _AmbientZZ(FreeModule_):
    """ZZ^n."""

    def __init__(self, n):
        self._base, self._degree = _sa().ZZ, n

    def __eq__(self, other):
        if isinstance(other, _AmbientZZ):
            return self._degree == other._degree
        return super().__eq__(other)

    @property
    def _basis(self):
        # (built when asked for: vector(range(10^6)).parent() would build
        # a 10^6 x 10^6 identity)
        n, _ = _shape(self._degree, self._degree)
        return [[int(i == j) for j in range(n)] for i in range(n)]

    def __hash__(self):
        return hash(("ZZ^n", self._degree))

    def __repr__(self):
        return "Ambient free module of rank %d over the principal ideal domain Integer Ring" % self._degree

    def __call__(self, x):
        """The vector with entries x.

        EXAMPLES::

            sage: vector([1, 2]).parent()([3, 4])
            (3, 4)
        """
        if isinstance(x, int) and x == 0:
            _admit_plain_vector(self._degree)
            x = [0] * self._degree
        x = _module_entries(x)
        if hasattr(x, "__len__") and len(x) != self._degree:
            raise TypeError("x must be a list of the right length")
        _admit_plain_vector(self._degree)
        entries = _bounded_list(x, self._degree)
        if len(entries) != self._degree:
            raise TypeError("x must be a list of the right length")
        w = Vector(self._base(t) for t in entries)
        w._ring = self._base
        return w


class _AmbientOther:
    def __init__(self, R, n, known=True):
        # (known: whether R is the ring, not SR in the place of one that isn't recorded)
        self._R, self._n, self._known = R, n, known

    def __repr__(self):
        if repr(self._R) == "Symbolic Ring":
            return "Vector space of dimension %d over Symbolic Ring" % self._n
        several = type(self._R).__name__ == "MPolynomialRing_"
        if several or type(self._R).__name__ in ("PolynomialRingInexact", "PolynomialRing_padic_") or _ffmat()._poly_ring(self._R) and not hasattr(self._R, "ring"):
            field = getattr(self._R.base_ring(), "is_field", None)
            kind = "integral domain" if several or self._R.base_ring() is _sa().ZZ or not (field is None or field()) else "principal ideal domain"
            return "Ambient free module of rank %d over the %s %r" % (self._n, kind, self._R)
        if type(self._R).__name__ == "pAdicRingCappedRelative":
            return "Ambient free module of rank %d over the principal ideal domain %r" % (self._n, self._R)
        if _vector_ring(self._R) and not hasattr(self._R, "is_field"):
            return "Ambient free module of rank %d over %r" % (self._n, self._R)
        return "Vector space of dimension %d over %r" % (self._n, self._R)

    def base_ring(self):
        """The base ring.

        EXAMPLES::

            sage: vector([QQbar(2).sqrt(), 1]).parent().base_ring()
            Algebraic Field
        """
        return self._R

    def dimension(self):
        """The number of entries.

        EXAMPLES::

            sage: (Frac(QQ['t']).gen()*vector(QQ, [1, 2])).parent().dimension()
            2
        """
        return _sa().Integer(self._n)

    rank = degree = dimension

    def __eq__(self, other):
        """Whether the two spaces have the same base ring and dimension.

        EXAMPLES::

            sage: t = Frac(QQ['t']).gen(); V = [(t*vector(QQ, v)).parent() for v in ([1, 2], [3, 4], [1, 2, 3])]
            sage: V[0] == V[1], V[0] == V[2], len(set(V))
            (True, False, 2)
            sage: u = vector([PowerSeriesRing(QQ, 'x').gen(), 1]); u.parent() == vector([SR.var('S'), 1]).parent()
            False
        """
        return self is other or isinstance(other, _AmbientOther) and self._known and other._known and self._n == other._n and self._R == other._R

    def __hash__(self):
        return hash((self._R, self._n))


def _space_elements(*args, **kwds):
    raise NotImplementedError("the vectors of VectorSpace over a field of fractions are not available in sagebrush yet: use vector(field, entries)")


class _FractionFieldSpace(_AmbientOther):
    """VectorSpace(F, n) over a field F of fractions of polynomials: its ring
    and dimension, not its elements."""

    __call__ = __contains__ = __iter__ = _space_elements
    zero = zero_vector = gen = gens = gens_dict = _space_elements
    basis = basis_matrix = echelonized_basis = _space_elements
    coordinates = coordinate_vector = linear_combination_of_basis = _space_elements
    span = subspace = submodule = _space_elements
    an_element = random_element = _space_elements


class _VectorSpacesWithBasis:
    def __init__(self, finite):
        self._finite = finite

    def __repr__(self):
        dim = "finite dimensional " if self._finite else ""
        return "Category of %svector spaces with basis over Rational Field" % dim


_qq_with_basis = _VectorSpacesWithBasis(True)
_qq_with_basis_general = _VectorSpacesWithBasis(False)


def _scalar(c):
    QQ = _sa().QQ
    if not QQ.has_coerce_map_from(_sa().parent(c)):
        raise TypeError("a coefficient outside QQ is not available here: %s" % (c,))
    return QQ(c)


class CombinatorialFreeModule:
    """A finite free module over QQ with basis indexed by a finite set.

    EXAMPLES::

        sage: E = CombinatorialFreeModule(QQ, [1, 2, 3])
        sage: E.term(1) + 2*E.basis()[3]
        B[1] + 2*B[3]
    """

    _modules = {}

    def __new__(cls, base, basis_keys, **kwds):
        # Equal presentations share their parent and hence named Hom sets.
        from weakref import ref
        if base is not _sa().QQ or kwds:
            raise NotImplementedError("CombinatorialFreeModule supports finite bases over QQ with default options")
        keys = tuple(_bounded_list(iter(basis_keys)))
        saved = cls._modules.get(keys)
        self = saved() if saved is not None else None
        if self is not None:
            return self
        self = object.__new__(cls)
        self._keys = keys
        self._indices = set(keys)
        if len(self._indices) != len(self._keys):
            raise NotImplementedError("CombinatorialFreeModule requires distinct basis keys")
        self._homs = {}
        self._basis = _ModuleBasis(self)
        self._zero = _ModuleElement(self, {})

        def forget(dead):
            if cls._modules.get(keys) is dead:
                del cls._modules[keys]

        cls._modules[keys] = ref(self, forget)
        return self

    def dimension(self):
        return _sa().Integer(len(self._keys))

    def base_ring(self):
        return _sa().QQ

    def __repr__(self):
        return "Free module generated by {%s} over Rational Field" % ", ".join(map(repr, self._keys))

    def __eq__(self, other):
        return isinstance(other, CombinatorialFreeModule) and self._keys == other._keys

    def __hash__(self):
        return hash(tuple(self._keys))

    def category(self):
        return _qq_with_basis

    def basis(self):
        return self._basis

    def term(self, index, coeff=1):
        c = _scalar(1 if coeff is None else coeff)
        return _ModuleElement(self, {index: c} if c else {})

    def zero(self):
        return self._zero

    def __contains__(self, v):
        return isinstance(v, _ModuleElement) and v.parent() is self

    def _hom(self, target, category):
        if category is None:
            category = self.category()
        if not isinstance(target, CombinatorialFreeModule) or category not in (self.category(), _qq_with_basis_general):
            raise NotImplementedError("Hom requires finite combinatorial free modules over QQ with basis")
        key = (target._keys, category)
        if key not in self._homs:
            self._homs[key] = _ModuleHomset(self, target, category)
        return self._homs[key]

    def module_morphism(self, on_basis=None, *args, codomain=None, triangular=None, diagonal=None, category=None, **kwds):
        """Extend the images of basis vectors, or diagonal coefficients, linearly."""
        if args and (len(args) != 1 or args[0] is not None):
            if len(args) == 1 and on_basis is not None:
                raise ValueError("module_morphism() takes exactly one option out of `matrix`, `on_basis`, `function`, `diagonal`")
            raise TypeError("specify the codomain by keyword")
        if (kwds or triangular not in (None, "lower", "upper")
                or (on_basis is None) == (diagonal is None) or codomain is None):
            raise NotImplementedError("module_morphism requires on_basis or diagonal and a codomain")
        if diagonal is not None and not callable(diagonal):
            raise ValueError("argument diagonal (=%s) should be a function" % (diagonal,))
        if diagonal is not None and category is None:
            category = _qq_with_basis_general
        parent = self._hom(codomain, category)
        if diagonal is not None:
            if triangular is not None or codomain != self:
                raise NotImplementedError("diagonal module_morphism requires the same basis and no triangular option")
        # Triangularity describes the basis images. Forward application
        # uses the same linear extension for either orientation.
        return _ModuleMorphism(parent, on_basis, diagonal, triangular)


class _ModuleBasis:
    def __init__(self, module):
        self._module = module
        self._elements = {}

    def __len__(self):
        return len(self._module._keys)

    def __getitem__(self, key):
        if key not in self._module._indices:
            raise KeyError(key)
        if key not in self._elements:
            self._elements[key] = self._module.term(key)
        return self._elements[key]

    def __iter__(self):
        return (self[k] for k in self._module._keys)

    def __repr__(self):
        return "Finite family {%s}" % ", ".join("%r: %r" % (k, self[k]) for k in self._module._keys)


class _ModuleElement:
    """Sparse coefficients, omitting zeros."""

    def __init__(self, module, terms):
        self._module, self._terms = module, terms

    def parent(self):
        return self._module

    def __repr__(self):
        from _sage_combinat import _key
        parts = []
        for k in sorted(self._terms, key=_key):
            c = self._terms[k]
            sign = (" - " if c < 0 else " + ") if parts else ("-" if c < 0 else "")
            parts.append(sign + ("" if abs(c) == 1 else "%s*" % abs(c)) + "B[%r]" % (k,))
        return "".join(parts) or "0"

    def __bool__(self):
        return bool(self._terms)

    def __eq__(self, other):
        if isinstance(other, _ModuleElement):
            return self._module == other._module and self._terms == other._terms
        return isinstance(other, int) and other == 0 and not self._terms

    def __add__(self, other):
        if not isinstance(other, _ModuleElement):
            return self if isinstance(other, int) and other == 0 else NotImplemented
        if self._module != other._module:
            return NotImplemented
        terms = self._terms.copy()
        for k, c in other._terms.items():
            terms[k] = terms.get(k, 0) + c
            if not terms[k]:
                del terms[k]
        return _ModuleElement(self._module, terms)

    __radd__ = __add__

    def __neg__(self):
        return self * -1

    def __sub__(self, other):
        return self + (-other)

    def __rsub__(self, other):
        return -self if isinstance(other, int) and other == 0 else NotImplemented

    def __truediv__(self, scalar):
        return self * (_sa().QQ(1) / _sa().QQ(scalar))

    def __mul__(self, scalar):
        c = _scalar(scalar)
        return _ModuleElement(self._module, {k: c*v for k, v in self._terms.items()} if c else {})

    __rmul__ = __mul__


class _ModuleHomset:
    def __init__(self, domain, codomain, category):
        self._domain, self._codomain = domain, codomain
        self._category = category
        self._name = None

    def domain(self):
        return self._domain

    def codomain(self):
        return self._codomain

    def homset_category(self):
        return self._category

    def rename(self, name):
        self._name = name

    def __hash__(self):
        return hash((self._domain, self._codomain))

    def __eq__(self, other):
        return (isinstance(other, _ModuleHomset) and self._domain == other._domain
                and self._codomain == other._codomain and self._category is other._category)

    def __contains__(self, f):
        return isinstance(f, _ModuleMorphism) and f.parent() == self

    def __repr__(self):
        if self._name is not None:
            return self._name
        return "Set of Morphisms from %r to %r in %s" % (self._domain, self._codomain, self._category)


class _ModuleMorphism:
    def __init__(self, parent, on_basis, diagonal, triangular):
        self._parent, self._on_basis = parent, on_basis
        self._diagonal, self._triangular = diagonal, triangular

    def domain(self):
        """The module that the morphism is defined on.

        EXAMPLES::

            sage: E = CombinatorialFreeModule(QQ, [1, 2]); F = CombinatorialFreeModule(QQ, ['a'])
            sage: f = E.module_morphism(lambda i: i*F.term('a'), codomain=F)
            sage: f.domain() is E, f.codomain() is F, f.on_basis()(2), f.parent().domain() is E
            (True, True, 2*B['a'], True)
        """
        return self._parent._domain

    def codomain(self):
        return self._parent._codomain

    def base_ring(self):
        return self.domain().base_ring()

    def on_basis(self):
        """The function that gives the image of the basis vector of an index."""
        if self._on_basis is None:
            self._on_diagonal = self.__dict__.get("_on_diagonal") or (lambda i: self.codomain().term(i, self._diagonal(i)))
            return self._on_diagonal
        return self._on_basis

    def __hash__(self):
        return hash(self._parent)

    def __eq__(self, other):
        return (isinstance(other, _ModuleMorphism) and self._parent == other._parent
                and self._on_basis == other._on_basis and self._diagonal == other._diagonal
                and self._triangular == other._triangular)

    def parent(self):
        return self._parent

    def __repr__(self):
        source, target = self._parent._domain, self._parent._codomain
        if source == target:
            return "Generic endomorphism of %r" % source
        return "Generic morphism:\n  From: %r\n  To:   %r" % (source, target)

    def __call__(self, v):
        if not isinstance(v, _ModuleElement) or v.parent() != self._parent._domain:
            raise NotImplementedError("module_morphism requires an element of its domain")
        out, on_basis = self._parent._codomain.zero(), self.on_basis()
        for i, c in v._terms.items():
            out += on_basis(i) * c
        return out


def _symbolic_elimination(rows, ncols):
    from _sage_matrix_sr import _entry_rows, _la
    if not rows:
        return _la().Elimination([], ncols, None)
    rows, ctx = _entry_rows(rows, ncols)
    return _la().Elimination(rows, ncols, ctx).run()


class SymbolicSpace(FreeModule_):
    """A space over SR whose questions (in, ==, coordinates, span) go to the
    symbolic elimination: it proves each entry zero or nonzero, or raises
    NotImplementedError where it can't.

    EXAMPLES::

        sage: E = matrix(SR, [[x, 1], [0, 1]]).eigenspaces_right()[0][1]; E  # sagebrush only (Sage refuses)
        Vector space of degree 2 and dimension 1 over Symbolic Ring
        User basis matrix:
        [     1 -x + 1]
    """

    def __init__(self, degree, basis, label="Basis matrix"):
        super().__init__(_sa().SR, degree, [list(v) for v in basis])
        self._label = label

    def __repr__(self):
        return super().__repr__().replace("Basis matrix", self._label, 1)

    def _rank(self, rows):
        return Matrix(_sa().SR, rows, self._degree).rank()

    def _contains_symbolic(self, v):
        return self._rank([*self._basis, [_sa().SR(x) for x in v]]) == len(self._basis)

    def __contains__(self, v):
        if isinstance(v, Vector) and _is_sr(v.base_ring()):
            return len(v) == self._degree and self._contains_symbolic(v)
        return super().__contains__(v)

    def __eq__(self, other):
        """Whether both spaces have the same vectors.

        EXAMPLES::

            sage: A = matrix(SR, [[x, 1], [0, 1]]); E = A.eigenspaces_right()[0][1]  # sagebrush only
            sage: E == (A - 1).right_kernel(), E == A.eigenspaces_right()[1][1]  # sagebrush only
            (True, False)
        """
        if self is other:
            return True
        if not isinstance(other, FreeModule_) or other._base is not self._base:
            return False
        n = len(self._basis)
        return (self._degree, n) == (other._degree, len(other._basis)) and self._rank([*self._basis, *other._basis]) == n

    __hash__ = FreeModule_.__hash__

    def coordinate_vector(self, v):
        """The coordinates of v in the basis.

        EXAMPLES::

            sage: E = matrix(SR, [[x, 1], [0, 1]]).eigenspaces_right()[0][1]  # sagebrush only
            sage: E.coordinate_vector([x, x - x^2]), E.coordinates([2, 2 - 2*x])  # sagebrush only
            ((x), [2])
        """
        SR = _sa().SR
        v = [0] * self._degree if _is_zero_scalar(v) else _bounded_list(_module_entries(v), self._degree)
        if len(v) != self._degree:
            raise TypeError("entries must be a list of length %d" % self._degree)
        v = [SR(x) for x in v]
        if not self._contains_symbolic(v):
            raise ArithmeticError("vector is not in free module")
        # (the basis is a reduced echelon form: v's entries at its leading ones)
        return self._over_base([v[p] for p in _symbolic_elimination(self._basis, self._degree).pivots])

    def subspace(self, gens):
        """The subspace that the vectors gens of the space generate.

        EXAMPLES::

            sage: E = matrix(SR, [[x, 1], [0, 1]]).eigenspaces_right()[0][1]  # sagebrush only
            sage: E.subspace([[2, 2 - 2*x]]) == E, E.subspace([]).dimension()  # sagebrush only
            (True, 0)
        """
        rows = _bounded_rows(_module_rows(gens, self._degree))
        if any(len(r) == self._degree and not self._contains_symbolic(r) for r in rows):
            raise ArithmeticError("argument gens (= %r) does not generate a submodule of self" % (rows,))
        return self.span(rows)

    def span(self, gens):
        """The space that the vectors gens generate, in this space or not,
        with its echelon basis.

        EXAMPLES::

            sage: E = matrix(SR, [[x, 1], [0, 1]]).eigenspaces_right()[0][1]  # sagebrush only
            sage: E.span([[x, x^2]])  # sagebrush only
            Vector space of degree 2 and dimension 1 over Symbolic Ring
            Basis matrix:
            [1 x]
        """
        SR = _sa().SR
        rows = [[SR(x) for x in r] for r in _bounded_rows(_module_rows(gens, self._degree))]
        if any(len(r) != self._degree for r in rows):
            raise TypeError("each element of basis must be in the ambient vector space")
        if not rows:
            return SymbolicSpace(self._degree, [])
        E = _symbolic_elimination(rows, self._degree)
        return SymbolicSpace(self._degree, [[_norm(x) for x in r] for r in E.M[:len(E.pivots)]])

    def ambient_vector_space(self):
        """The space of all vectors of this degree (refused as VectorSpace is over SR)."""
        return VectorSpace(self._base, self._degree)

    ambient_module = ambient_vector_space
