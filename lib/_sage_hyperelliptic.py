"""Smooth odd-degree hyperelliptic models over finite fields of odd characteristic.

See Kurlberg and Rudnick, The fluctuations in the number of points on a
hyperelliptic curve over a finite field, p. 1. For any leading coefficient
the chart t = 1/x, v = y*t^(g+1) has v^2 = t*(a_d + ...), so there is
one smooth rational point over infinity.
"""


def HyperellipticCurve(f, h=None):
    """The smooth completion of y^2 = f(x) for squarefree odd-degree f
    over a finite field of odd characteristic. Points are triples in
    weighted projective coordinates, with weights (1, g+1, 1).

    EXAMPLES::

        sage: R.<x> = GF(5)[]
        sage: C = HyperellipticCurve(x^5 - x + 1)
        sage: C.genus(), C.cardinality()
        (2, 11)
    """
    from _sage_ff import FiniteField_ext, IntegerModRing_, Polynomial_ff
    if h is not None:
        raise NotImplementedError("Only y^2 = f(x) is supported here. Omit the h polynomial.")
    if (not isinstance(f, Polynomial_ff) or not isinstance(f.base_ring(), (IntegerModRing_, FiniteField_ext))
            or not f.base_ring().is_field()):
        raise NotImplementedError("Use a univariate polynomial over a finite field of odd characteristic.")
    if f.base_ring().characteristic() == 2:
        raise NotImplementedError("Characteristic two is unsupported. Use a field of odd characteristic.")
    if f.degree() < 3 or f.degree() % 2 == 0:
        raise NotImplementedError("Use a squarefree polynomial of odd degree at least three.")
    if not f.is_squarefree():
        raise ValueError("A repeated root makes this curve singular. Use a squarefree polynomial.")
    return _OddModel(f)


class _OddModel:
    def __init__(self, f):
        self._f = f

    def __eq__(self, other):
        return (isinstance(other, _OddModel) and self.base_ring() == other.base_ring()
                and self._f == other._f)

    def __hash__(self):
        return hash((self.base_ring(), self._f))

    def __repr__(self):
        return "Hyperelliptic Curve over %s defined by y^2 = %s" % (self.base_ring(), self._f)

    def base_ring(self):
        return self._f.base_ring()

    def genus(self):
        """The genus of the smooth projective curve."""
        return (self._f.degree() - 1) // 2

    def _points(self):
        K = self.base_ring()
        yield (K(1), K(0), K(0))
        for x in K:
            for y in self._f(x).sqrt(extend=False, all=True):
                yield (x, y, K(1))

    def rational_points(self):
        """Weighted projective triples over the base field."""
        return list(self._points())

    points = rational_points

    def cardinality(self):
        """The number of points over the base field, including infinity."""
        return sum(1 for _ in self._points())
