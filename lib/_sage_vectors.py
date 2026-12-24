"""Vectors over power and Laurent series rings and over fraction fields of
polynomial rings, loaded with the first one (a Vector knows them by
_over_ring, so that no test for them loads this module)."""

from _sage_matrix import Matrix, Vector, _F, _bounded_list, _inexact_parent, _is_ffvector, _is_sr_scalar, _sa, _sr_operand, _symbolic_over


def _series_entry(R, x, convert=False):
    """x as an element of the power series ring R, or TypeError. convert: x is an entry given for
    R (vector(R, [q, 1])), so a symbolic q converts, as R(q) does; a factor or a summand must be
    equal to its element of R, which a symbolic variable is not."""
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
    import _sage_series
    if not (y == x if not isinstance(x, (list, tuple)) and not (convert and _sage_series._is_symbolic(x)) else True):
        raise TypeError("unable to convert %s to an element of %r" % (x, R))
    return y


def _join(R, *others):
    """The ring where R, a series ring or a fraction field, meets the other
    rings: the parent of the sum of their zeros; TypeError without one."""
    from _sage_ffmat import _characteristic
    sa = _sa()
    z = R(0)
    for S in others:
        if bool(_characteristic(R)) != bool(_characteristic(S)):
            # (of the rings of characteristic 0 only ZZ, or one over ZZ, maps to GF(5)[[t]], and QQ to GF(5)(t), as Sage)
            k = S if _characteristic(R) else R
            if not (k is sa.QQ and type(R).__name__ == "_FractionField") and (k.ring() if hasattr(k, "ring") else k).base_ring() is not sa.ZZ:
                raise TypeError("no common ring for %s and %s" % (R, S))
        if type(z).__name__ == "Series" and z._R._base in (sa.ZZ, sa.QQ) and type(S).__name__.startswith("NumberField"):
            z = z._over(S)
        elif type(S).__name__ == "SeriesRing_" and _characteristic(S) and not _characteristic(R):
            # (ZZ[[t]] maps to GF(5)[[t]])
            z = S(0) + z
        elif S is sa.QQ:
            z = z + _F(1, 2) - _F(1, 2)
        elif S is not sa.ZZ and S != R:
            z = z + S(0)
    return z.parent()


def _rings(v):
    """The rings in which v is met: its base ring, or its entries' own for a vector or matrix of polynomials that
    records none (it says SR)."""
    sa = _sa()
    if v.base_ring() is not sa.SR or _sr_operand(v):
        return [v.base_ring()]  # (before the entries: a vector over a finite field or RDF isn't a list)
    entries = [x for row in v.rows() for x in row] if isinstance(v, Matrix) else list(v)
    if not entries:
        return [sa.SR]
    out = []
    for x in entries:
        P = sa.parent(x)
        if not any(P is Q for Q in out):
            out.append(P)
    return out


def _base_zero(R):
    """The zero of the coefficients of R, a series ring, a polynomial ring or its fractions."""
    if hasattr(R, "ring"):
        R = R.ring()
    while type(R).__name__ != "SymbolicRing" and hasattr(R, "base_ring") and R.base_ring() is not R and hasattr(R, "variable_name"):
        R = R.base_ring()
    return R(0)


def _keep_digits(ring, x):
    """Refuse a real or complex number x beside a ring with exact coefficients, where it would become a fraction
    that rounds to it (Sage's ring is over the reals or the complexes)."""
    P = _inexact_parent(x) or (float if isinstance(x, float) else None)
    if P is not None:
        zero = _base_zero(ring)
        if _inexact_parent(zero) is None and _sa().parent(zero) is not _sa().SR:
            if (_sa().parent(zero).characteristic() if hasattr(_sa().parent(zero), "characteristic") else 0) != 0:
                raise TypeError("no common parent for %s and %s" % (ring, P))
            raise NotImplementedError("a vector over %s with an entry of %s is not available in sagebrush yet" % (ring, P))


def ring_vector(entries, ring=None):
    """The vector of the entries over ring, else over their common ring.

    EXAMPLES::

        sage: t = ZZ[['t']].gen(); v = vector([t, 1/2]); v, v.base_ring()
        ((t, 1/2), Power Series Ring in t over Rational Field)
        sage: v = vector([1/QQ['t'].gen(), 2]); v.base_ring()
        Fraction Field of Univariate Polynomial Ring in t over Rational Field
        sage: vector([RR(0.1), 1/RR['t'].gen()]).base_ring()
        Fraction Field of Univariate Polynomial Ring in t over Real Field with 53 bits of precision
        sage: vector([QuadraticField(2).gen(), RDF(0.1), 1/QQ['t'].gen()])  # sagebrush only (Sage: over RDF(t))
        Traceback (most recent call last):
        ...
        NotImplementedError: the coefficients of a series over Number Field in a with defining polynomial x^2 - 2 with a = 1.414213562373095? in Real Double Field are not available in sagebrush yet
    """
    entries = _bounded_list(entries)
    if ring is None:
        own = [x for x in entries if type(x).__name__ in ("FractionFieldElement", "Series")]
        ring = own[0].parent()
        for x in own[1:]:
            if x.parent() is not ring:
                ring = _join(ring, x.parent())
        for x in entries:
            if type(x).__name__ not in ("FractionFieldElement", "Series", "int"):
                ring = (ring(0) + x - x).parent()
        for x in entries:
            _keep_digits(ring, x)
    if type(ring).__name__ == "SeriesRing_":
        return SeriesVector(ring, entries)
    if type(ring).__name__ == "_FractionField":
        return FractionVector(ring, entries)
    return _sa().vector(ring, entries)


def _refuse(u, v, op):
    sa = _sa()
    raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, sa.parent(u), sa.parent(v)))


def vector_op(u, v, op):
    """u op v for two vectors, one of them over a series ring or a fraction
    field: "+", "-", "*" (the dot product), "dot" (dot_product), "cross" or
    "each" (pairwise_product), in the ring where their base rings meet.

    EXAMPLES::

        sage: t = ZZ[['t']].gen(); u = vector(ZZ, [1, 2]); v = t*vector(GF(5), [1, 2])
        sage: u*v, v*u, u + v, v[:1] + v[1:]
        (0, 0, (1 + t, 2 + 2*t), (3*t))
    """
    sym = "*" if op in ("dot", "cross", "each") else op
    if len(u) != len(v):
        if op == "dot":
            raise ArithmeticError("degrees (%d and %d) must be the same" % (len(u), len(v)))
        _refuse(u, v, sym)
    a, b = (u, v) if getattr(u, "_over_ring", False) else (v, u)
    if isinstance(a, FractionVector) and _sr_operand(b):
        w = a._over_sr()
        if w is not None:
            u, v = (w, b) if a is u else (b, w)
            return (u + v if op == "+" else u - v if op == "-" else u.cross_product(v) if op == "cross" else
                    _symbolic_over(Vector(x * y for x, y in zip(u, v))) if op == "each" else u * v)
    try:
        P = _join(a._ring, *_rings(b))
        if type(P).__name__ == "_FractionField":
            for S in _rings(b):
                _keep_digits(P, S(0))
        z = P(0)
        # (each entry in P: 0 + x is the coercion, where P's conversion reads a list as coefficients)
        x, y = ([z + e for e in w] for w in (u, v))
        if op in ("*", "dot"):
            return sum((s * t for s, t in zip(x, y)), z)
        if op == "cross":
            if len(x) not in (3, 7):
                raise TypeError("Cross product only defined for vectors of length three or seven, not (%d and %d)" % (len(u), len(v)))
            from _sage_ffmat import _cross
            return ring_vector(_cross(x, y), P)
        return ring_vector([s + t if op == "+" else s - t if op == "-" else s * t for s, t in zip(x, y)], P)
    except (TypeError, AttributeError) as e:
        if str(e).startswith("Cross"):
            raise
    _refuse(u, v, sym)


def times(c, v):
    """c*v for a power series c and a vector v over ZZ, QQ, GF(q), Z/n or a
    number field, over the series ring their product is in."""
    from _sage_ffmat import _characteristic
    B, k, QQ = v.base_ring(), c._R._base, _sa().QQ
    if B is QQ and _characteristic(k):
        # (Sage converts the rational entries, though it has no rational
        # scalar times a series over GF(5): a denominator 5 is an error)
        R = c.parent()
        return ring_vector([c * R(a) for a in v], R)
    if k is QQ and _characteristic(B):
        return NotImplemented
    if k in (_sa().ZZ, QQ) and type(B).__name__.startswith("NumberField"):
        c = c._over(B)
    # (in B's typed 1, for QQ 1/2: its integers are plain ints)
    z = c * (_F(1, 2) if B is QQ else B(1))
    if type(z).__name__ != "Series":
        return NotImplemented
    return _multiples(c, v, z.parent(), True)


def _multiples(c, v, P, left):
    """The vector of the c*a (a*c unless left) for the entries a of v, over P.

    In a series ring both factors are moved to P first, where a 0 is exact:
    0*(1 + O(t^3)) is O(t^3) for the number 0 and 0 for the series 0, and
    these are products of series, as in Sage.

    EXAMPLES::

        sage: R = PowerSeriesRing(QQ, 't'); t = R.gen(); s = 1 + t + O(t^3); v = vector(R, [s, t])
        sage: 0*v, v*0, vector(R, [t^4, 0]) + 0*v, s*vector(QQ, [0, 1])
        ((0, 0), (0, 0), (t^4, 0), (0, 1 + t + O(t^3)))
    """
    if type(P).__name__ == "SeriesRing_":
        z = P(0)
        c, v = z + c, [z + a for a in v]
    return ring_vector([c * a if left else a * c for a in v], P)


def _polynomial(x):
    """Whether x is an element of a polynomial ring."""
    from _sage_series import _poly_elt
    return _poly_elt(x)


class _RingVector(Vector):
    """What SeriesVector and FractionVector share: entries in one ring, kept
    by a slice and a copy, and moved to a larger one by the arithmetic."""

    _over_ring = True

    def _new(self, entries):
        w = type(self).__new__(type(self))
        list.__init__(w, entries)
        w._ring = self._ring
        return w

    def __getitem__(self, i):
        x = list.__getitem__(self, i)
        return self._new(x) if isinstance(i, slice) else x

    def __copy__(self):
        return self._new(list.__iter__(self))

    def __deepcopy__(self, memo):
        return self._new(list.__iter__(self))

    __pos__ = __copy__

    def is_zero(self):
        return not any(bool(a != 0) for a in list.__iter__(self))

    def __bool__(self):
        return not self.is_zero()

    def __eq__(self, o):
        if isinstance(o, int) and o == 0:
            return self.is_zero()
        if not isinstance(o, Vector) and not _is_ffvector(o):
            return False if isinstance(o, (list, tuple)) else NotImplemented
        if len(o) != len(self):
            return False
        if isinstance(self, FractionVector) and _sr_operand(o):
            v = self._over_sr()
            return False if v is None else v == o
        try:
            z = _join(self._ring, *_rings(o))(0)
            return all(bool(z + a == z + b) for a, b in zip(self, o))
        except (TypeError, AttributeError):
            return False

    def _with(self, other, op, swap=False):
        if isinstance(other, Vector) or _is_ffvector(other):
            return vector_op(other, self, op) if swap else vector_op(self, other, op)
        if isinstance(other, (list, tuple)):
            _refuse(*((other, self) if swap else (self, other)), op)
        return NotImplemented

    # (0 + v and v + 0 are v, as Sage: sum() starts at 0)
    def __add__(self, other):
        return +self if isinstance(other, int) and other == 0 else self._with(other, "+")

    def __radd__(self, other):
        return +self if isinstance(other, int) and other == 0 else self._with(other, "+", True)

    def __sub__(self, other):
        return +self if isinstance(other, int) and other == 0 else self._with(other, "-")

    def __rsub__(self, other):
        return -self if isinstance(other, int) and other == 0 else self._with(other, "-", True)

    def __neg__(self):
        return self._new([-a for a in self])

    def _by_matrix(self, M, lines, length, left):
        if length != len(self):
            _refuse(*((M, self) if left else (self, M)), "*")
        try:
            P = _join(self._ring, *_rings(M))
            if type(P).__name__ == "_FractionField":
                for S in _rings(M):
                    _keep_digits(P, S(0))
            z = P(0)
            v = [z + a for a in self]
            return ring_vector([sum(((z + b) * a if left else a * (z + b) for a, b in zip(v, r)), z) for r in lines()], P)
        except (TypeError, AttributeError):
            pass
        _refuse(*((M, self) if left else (self, M)), "*")

    def _matvec(self, M):
        return self._by_matrix(M, M.rows, M.ncols(), True)

    def _vecmat(self, M):
        return self._by_matrix(M, M.columns, M.nrows(), False)

    def _scaled(self, c, left):
        if isinstance(self, SeriesVector) and (isinstance(c, _F) and not isinstance(c, int) or type(c).__name__ == "Rational"):
            # (QQ has no map to GF(5)[[t]], as Sage)
            from _sage_ffmat import _characteristic
            if _characteristic(self._ring):
                _refuse(*((c, self) if left else (self, c)), "*")
        if isinstance(self, SeriesVector) and self._ring._base is _sa().QQ and hasattr(c, "parent"):
            from _sage_ffmat import _characteristic
            if _characteristic(c.parent()):
                # (Sage converts the entries to the ring where c meets ZZ[[t]],
                # though no such scalar times a series over QQ exists)
                R = self._ring
                P = _join(_sa().PowerSeriesRing(_sa().ZZ, R._name), c.parent())
                if not P._base.is_field():
                    _refuse(*((c, self) if left else (self, c)), "*")
                c, v = P(0) + c, [P(a) for a in self]
                return ring_vector([c * a for a in v], P)
        z = self._ring(0)
        if isinstance(self, FractionVector):
            _keep_digits(self._ring, c)
        z = (c * z if left else z * c)
        if type(z).__name__ not in ("FractionFieldElement", "Series"):
            _refuse(*((c, self) if left else (self, c)), "*")
        return _multiples(c, self, z.parent(), left)

    def __mul__(self, other):
        if isinstance(other, (list, tuple)) or _is_ffvector(other):
            return self._with(other, "*")
        if isinstance(other, Matrix) or getattr(other, "_is_ffmatrix", False):
            return self._vecmat(other)
        return self._scaled(other, False)

    def __rmul__(self, other):
        if isinstance(other, (list, tuple)) or _is_ffvector(other):
            return self._with(other, "*", True)
        if isinstance(other, Matrix) or getattr(other, "_is_ffmatrix", False):
            return self._matvec(other)
        return self._scaled(other, True)

    def __truediv__(self, other):
        if isinstance(other, (list, tuple)) or _is_ffvector(other):
            _refuse(self, other, "/")
        S = self._ring
        if isinstance(self, FractionVector):
            _keep_digits(S, other)
        poly = type(S).__name__ == "SeriesRing_" and _polynomial(other)
        if poly:
            from _sage_series import LaurentSeriesRing, _frac
            ZZ, k = _sa().ZZ, other.parent().base_ring()
            if not other and (k is ZZ or k.is_field()):
                raise ZeroDivisionError("division by zero")
            if k is ZZ and S._base is ZZ and S._laurent and other.parent().variable_names() == (S._name,):
                # (ZZ((t)) refuses 1/2)
                S = LaurentSeriesRing(_sa().QQ, S._name, S._dp)
        R = (S(1) / other).parent()
        if poly and type(R).__name__ == "SeriesRing_" and not (R._laurent and R._base.is_field()):
            # (by a polynomial, a constant one too: over the field of Laurent series, as Sage)
            R = LaurentSeriesRing(_frac(R._base), R._name, R._dp)
        return ring_vector([S(a) / other for a in self], R)

    # in place: the vector operations (a new vector, as Sage's v += w), never
    # list concatenation or repetition
    def __iadd__(self, other):
        return self + other

    def __isub__(self, other):
        return self - other

    def __imul__(self, other):
        return self * other

    def __setitem__(self, i, x):
        if isinstance(i, slice):
            raise NotImplementedError("slice assignment in vectors over %r is not available in sagebrush yet" % (self._ring,))
        list.__setitem__(self, i, type(self)(self._ring, [x])[0])

    def _fixed_length(self, *args, **kwds):
        raise TypeError("a vector has a fixed length")

    append = extend = insert = pop = remove = clear = __delitem__ = _fixed_length

    def dot_product(self, other):
        r = self._with(other, "dot")
        return _refuse(self, other, "*") if r is NotImplemented else r

    def cross_product(self, other):
        r = self._with(other, "cross")
        return _refuse(self, other, "*") if r is NotImplemented else r

    def pairwise_product(self, other):
        r = self._with(other, "each")
        return _refuse(self, other, "*") if r is NotImplemented else r

    def apply_map(self, f):
        return _sa().vector([f(a) for a in self])

    def change_ring(self, R):
        if type(R).__name__ in ("SeriesRing_", "_FractionField"):
            return ring_vector(self, R)
        if R is _sa().SR and isinstance(self, FractionVector) and (v := self._over_sr()) is not None:
            return v
        # (each entry through R's conversion: 1/t is not in QQ, a constant fraction is)
        return _sa().vector(R, [R(a.numerator()[0] if type(a).__name__ == "FractionFieldElement"
                                  and a.denominator() == 1 and a.numerator().degree() <= 0 else a) for a in self])

    def base_ring(self):
        return self._ring

    def list(self):
        return list(list.__iter__(self))

    def __hash__(self):
        raise TypeError("unhashable: a mutable vector")


class SeriesVector(_RingVector):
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

    def parent(self):
        return SeriesModule(self._ring, len(self))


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

    # (the vectors of the module: another class's in FractionModule)
    def _vector(self, entries):
        return SeriesVector(self._R, entries)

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
        return self._vector([0] * self._n)

    def __call__(self, entries=0):
        if isinstance(entries, int) and entries == 0:
            return self.zero()
        v = self._vector(entries)
        if len(v) != self._n:
            raise TypeError("entries must be a list of length %d" % self._n)
        return v

    def __contains__(self, v):
        try:
            return (isinstance(v, Vector) or _is_ffvector(v)) and bool(self(v) == v)
        except (TypeError, ValueError):
            return False


class FractionVector(_RingVector):
    """A vector over the fraction field of a polynomial ring.

    EXAMPLES::

        sage: t = QQ['t'].gen(); v = (1/t)*vector(QQ, [1, 2]); v, v.parent()
        ((1/t, 2/t), Vector space of dimension 2 over Fraction Field of Univariate Polynomial Ring in t over Rational Field)
        sage: v + v, t*v, v/t, v.dot_product(vector(QQ, [1, 3])), v*v, vector([1/t, 1]) == v
        ((2/t, 4/t), (1, 2), (1/t^2, 2/t^2), 7/t, 5/t^2, False)
        sage: v*matrix(QQ, 2, [1, 2, 3, 4]), matrix(QQ, 2, [1, 2, 3, 4])*v
        ((7/t, 10/t), (5/t, 11/t))
    """

    def __init__(self, R, entries):
        # (an element of R itself, else 0 plus it: the coercion into R, not
        # R's conversion, which reads a list as coefficients)
        z = R(0)
        out = []
        for x in _bounded_list(entries):
            y = x if getattr(x, "parent", None) is not None and not isinstance(x, (int, _F)) and x.parent() == R else z + x
            if y.parent() != R:
                raise TypeError("unable to convert %s to an element of %r" % (x, R))
            out.append(y)
        list.__init__(self, out)
        self._ring = R

    # (beside a symbolic expression or matrix, and in vector_op a symbolic vector: over SR, as Sage)
    def _over_sr(self):
        """This vector over SR; None in positive characteristic, and over fractions with symbolic coefficients.

        EXAMPLES::

            sage: x = QQ['x'].gen(); v = vector([1/x, 1]); y = SR.var('y')
            sage: v + vector(SR, [y, 1]), y*v, v/y, v*vector(SR, [y, 1]), matrix(SR, [[y, 1]])*v
            ((y + 1/x, 2), (y/x, y), (1/(x*y), 1/y), y/x + 1, (y/x + 1))
        """
        from _sage_ffmat import _characteristic
        if _base_zero(self._ring).__class__.__name__ == "Expression":
            return None  # (Frac(SR[t]) holds SR already, and its t is not the symbol t)
        return None if _characteristic(self._ring) else _symbolic_over(self)

    def _by_matrix(self, M, lines, length, left):
        v = self._over_sr() if _sr_operand(M) else None
        if v is None:
            return super()._by_matrix(M, lines, length, left)
        return M * v if left else v * M

    def _scaled(self, c, left):
        v = self._over_sr() if _is_sr_scalar(c) else None
        if v is None:
            return super()._scaled(c, left)
        return c * v if left else v * c

    def __truediv__(self, other):
        v = self._over_sr() if _is_sr_scalar(other) else None
        return super().__truediv__(other) if v is None else v / other

    def denominator(self):
        """The least common multiple of the entries' denominators.

        EXAMPLES::

            sage: t = QQ['t'].gen(); vector([1/t, 1/(t + 1)]).denominator()
            t^2 + t
        """
        from sage_all import lcm
        return lcm([a.denominator() for a in self]) if len(self) else self._ring.ring()(1)

    def __call__(self, *args, **kw):
        """The entries at a point.

        EXAMPLES::

            sage: t = QQ['t'].gen(); v = vector([1/t, 2/t]); v(2), v.subs(t=2), v.subs({t: 4})
            ((1/2, 1), (1/2, 1), (1/4, 1/2))
        """
        if len(args) == 1 and isinstance(args[0], dict):
            kw = {str(k): x for k, x in args[0].items()}
            args = ()
        if not args:
            names = [str(g) for g in self._ring.ring().gens()]
            if not any(n in kw for n in names):
                return +self
            args = [kw.get(n, g) for n, g in zip(names, self._ring.ring().gens())]
        return _sa().vector([a(*args) for a in self])

    subs = substitute = __call__

    def parent(self):
        return FractionModule(self._ring, len(self))


class FractionModule(SeriesModule):
    """The vector space R^n over a fraction field R."""

    def __repr__(self):
        return "Vector space of dimension %d over %r" % (self._n, self._R)

    def __eq__(self, o):
        return isinstance(o, FractionModule) and o._R == self._R and o._n == self._n

    def __hash__(self):
        return hash(("FractionModule", self._n))

    def _vector(self, entries):
        return FractionVector(self._R, entries)
