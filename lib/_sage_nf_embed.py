"""Archimedean embeddings, places and roots of unity of number fields."""

from _sage_nf import _NumberFieldMap
from fractions import Fraction as _F


def _image_text(z):
    s = str(z)
    return s[:-1] + "1*I" if s in ("I", "-I") else s


def _upper(z):
    # The isolating disks of nonreal roots are disjoint from the real axis.
    return z._gen is not None and z._gen.z[1] > 0


def _numerical_zeta(n, C):
    from _sage_nf import _sa
    R = _sa().RealField(C.precision())
    theta = 2 * R.pi() / n
    return C(theta.cos(), theta.sin())


def _evaluate(c, image, target):
    from _sage_nf import _q
    value = target(0)
    for a in reversed(c):
        value = value * image + target(_q(a))
    return value


class _FieldEmbedding(_NumberFieldMap):
    """The map determined by the image of the power basis generator."""

    def __init__(self, K, target, root):
        self._domain = K
        self._target = target
        self._root = root

    def domain(self):
        return self._domain

    def codomain(self):
        return self._target

    def im_gens(self):
        return [self(self._domain.gen())]

    def __repr__(self):
        return ("Ring morphism:\n  From: %s\n  To:   %s\n  Defn: %s |--> %s" %
                (self._domain, self._target, self._domain._name, self.im_gens()[0]))

    def __call__(self, x):
        import _sage_qqbar as q
        x = self._domain(x)
        c = self._domain._to_user(x._c)
        if not isinstance(self._root, q.AlgebraicNumber):
            return _evaluate(c, self._root, self._target)
        z = q._embed_nf(c, self._root)
        if self._target is q.QQbar or self._target is q.AA:
            return self._target(z)
        return self._target(z.n(self._target.precision()))


def _interval_approx(z, prec):
    from _sage_nf import _sa
    # A lazy embedding is evaluated at the midpoint of its enclosing
    # floating-point interval. Use directed rounding only if the entire
    # certified ball lies between the same two adjacent endpoints.
    import _sage_qqbar as q
    sa = _sa()
    R = sa.RealField(prec)
    def endpoints(a):
        return q._rnd(a, False, prec), q._rnd(a, True, prec)

    def midpoint(a):
        lo, hi = endpoints(a)
        return R((lo+hi)/2)

    x, y = z._rounded(endpoints, prec)
    if z._is_real():
        return midpoint(x)
    return sa.ComplexField(prec)(midpoint(x), midpoint(y))


def _set_embedding(K, embedding):
    """Select a root of the given polynomial, before interning the field."""
    import _sage_qqbar as q
    if isinstance(embedding, bool):
        raise AttributeError("expected an embedding into a field")
    from _sage_nf import NumberFieldElement, _more, _nf_embedded
    if isinstance(embedding, NumberFieldElement) and _nf_embedded(embedding._K):
        embedding = _more()._value(embedding)
    roots = K._algebraic_roots()
    near = None  # (an exact number near a root)
    if hasattr(embedding, "_s") or isinstance(embedding, q.AlgebraicNumber):
        no = ValueError("the image must be a root of the defining polynomial")
        try:
            target = q.QQbar(embedding)
        except TypeError:
            raise no from None  # (pi)
        for i, root in enumerate(roots):
            if root == target:
                K._emb = str(embedding)
                K._embedding_key = (type(embedding).__name__, i)
                return
        # (a number of AA or QQbar chooses the nearest root, and so do I and 2*I + 1, numbers of Q(i); another
        # symbolic expression names the root itself, as in Sage)
        if hasattr(embedding, "_s") and (target._is_real() or not (target.real()._is_rational() and target.imag()._is_rational())):
            raise no
        near = target

    # For an approximate image, choose the nearest root in the indicated
    # codomain. Compare exact squared distances only when the separating
    # disks do not already decide the comparison.
    complex_target = isinstance(embedding, complex) or type(embedding).__name__ in q._INEXACT_COMPLEX
    def coordinate(x):
        a = q._exact_of_inexact(x)
        if a is False:
            raise ValueError("nonfinite embedding")
        return _F(x) if a is None else a._q()
    slack = 0
    if near is not None:
        complex_target = getattr(embedding, "parent", lambda: None)() is not q.AA
        u, v, slack = near._ball(40)
    elif complex_target:
        re, im = embedding.real, embedding.imag
        u, v = coordinate(re() if callable(re) else re), coordinate(im() if callable(im) else im)
    else:
        u, v = coordinate(embedding), _F(0)
    bounds = []
    for i, z in enumerate(roots):
        if not complex_target and not z._is_real():
            continue
        x, y, e = z._ball(40)
        e += slack
        a, b = abs(x - u), abs(y - v)
        lo = max(0, a - e)**2 + max(0, b - e)**2
        hi = (a + e)**2 + (b + e)**2
        bounds.append((lo, hi, i))
    if not bounds:
        raise ValueError("no real root for this embedding")
    cutoff = min(t[1] for t in bounds)
    candidates = [i for lo, hi, i in bounds if lo <= cutoff]
    if len(candidates) > 1:
        def distance(i):
            z = roots[i]
            s, t = (u, v) if near is None else (near.real(), near.imag())
            return (z.real() - s)**2 + (z.imag() - t)**2
        candidates.sort(key=distance)
    i = candidates[0]
    K._embedding_key = ("complex" if complex_target else "real", i)
    K._emb = _image_text(roots[i])


def _embeddings(self, K):
    from _sage_nf import _sa
    sa = _sa()
    from _sage_real import RealField_, ComplexField_
    real = K is sa.AA or K is sa.RR or K is sa.RDF or isinstance(K, RealField_)
    exact = K is sa.AA or K is sa.QQbar
    if not real and not exact and K is not sa.CC and K is not sa.CDF and not isinstance(K, ComplexField_):
        raise NotImplementedError("unsupported target for number field embeddings")
    n = getattr(self, "_cyclotomic_order", None)
    if n is not None and n > 2:
        if real:
            return []
        if not exact:
            import math
            z = _numerical_zeta(n, K)
            return [_FieldEmbedding(self, K, z**k) for k in range(1, n) if math.gcd(k, n) == 1]
        # Unit exponents in increasing order go counterclockwise
        # through the upper half-plane and then the lower half-plane.
        roots = self._algebraic_roots()
        upper = sorted((r for r in roots if _upper(r)), reverse=True)
        lower = sorted(r for r in roots if not _upper(r))
        roots = upper + lower
    else:
        roots = sorted(r for r in self._algebraic_roots() if not real or r._is_real())
    return [_FieldEmbedding(self, K, r) for r in roots]


def _places(self, all_complex, prec):
    from _sage_nf import _sa
    C = _sa().CDF if prec == 53 else _sa().ComplexField(53 if prec is None else prec)
    roots = sorted(r for r in self._algebraic_roots() if _upper(r))
    if all_complex:
        real = [_FieldEmbedding(self, C, C(_interval_approx(r, C.precision())))
                for r in self._algebraic_roots() if r._is_real()]
    else:
        real = self.real_places(prec)
    return real + [_FieldEmbedding(self, C, z) for z in roots]


def _primitive_root(self, w):
    from _sage_nf import _cyclotomic
    if w == 2:
        return self(-1)
    n = getattr(self, "_cyclotomic_order", None)
    if n is not None:
        return self.gen() if n == w else -(self.gen() ** ((n+1)//2))
    # The polynomial is over QQ. Its linear factors over K give
    # precisely the primitive w-th roots in K.
    roots = self["t"](_cyclotomic(w)).roots(multiplicities=False)
    if not roots:
        raise ArithmeticError("no primitive root of the certified order")
    if w == 6 and self._n == 2 and not self._f[1]:
        # In the pure quadratic presentation Sage takes (1-sqrt(-3))/2.
        return next(r for r in roots if r._c[1] < 0)
    return roots[0]


def _zeta(self, n, all):
    from _sage_nf import _DEFAULT_ORDER, _exact_int
    import math
    cyclotomic = hasattr(self, "_cyclotomic_order")
    if n is _DEFAULT_ORDER:
        n = None if cyclotomic else 2
    if n is None and not cyclotomic:
        raise ValueError("order must be positive")
    if n is not None:
        n = _exact_int(n, "order")
        if n == 0 and cyclotomic:
            raise ZeroDivisionError("zero cyclotomic order")
        if n < 0 and cyclotomic:
            z = ~self.zeta(-n)
            return [z] if all else z
        if n < 1:
            raise ValueError("order must be positive")
    if n in (1, 2):
        z = self(1 if n == 1 else -1)
        return [z] if all else z
    w = self.zeta_order()
    if n is None:
        n = w
    if w % n:
        if all and not cyclotomic:
            return []
        raise ValueError("no primitive root of this order")
    z = self._primitive_root(w) ** (w // n)
    if not all:
        return z
    self._check_root_list(n)
    return [z**k for k in range(1, n+1) if math.gcd(k, n) == 1]


def _check_root_list(self, n):
    import _capacity, _memguard
    # Every power has a dense vector of field coordinates.
    need = n * self._n * 8
    allowance = _capacity.heap_figure() // 4
    if need > allowance:
        raise _memguard.memory_guard("A list of roots of unity", need, allowance, "one list")


def _roots_of_unity(self):
    w = self.zeta_order()
    self._check_root_list(w)
    n = getattr(self, "_cyclotomic_order", None)
    z = self.gen() if n is not None else self._primitive_root(w)
    t = self.one() if n is not None else z
    roots = []
    for _ in range(n if n is not None else w):
        roots.append(t)
        t *= z
    if n is not None and n % 2:
        roots += [-r for r in roots]
    return roots


def _numerical_approx(self, prec, digits, algorithm):
    from _sage_nf import _q, _sa
    import _sage_real
    sa = _sa()
    if prec is None:
        prec = 53 if digits is None else _sage_real.digits_to_prec(digits)
    p = _sage_real._prec_int(prec)
    R = sa.RealField(p)
    K = self._K
    n = getattr(K, "_cyclotomic_order", None)
    if n is not None and n > 2:
        C = sa.ComplexField(p)
        return _evaluate(self._c, _numerical_zeta(n, C), C)
    if not any(self._c[1:]):
        if K._emb is not None and not K._real_embedding():
            return sa.ComplexField(p)(_q(self._c[0]))
        return R(_q(self._c[0]))
    z = K._chosen_root()
    image = _interval_approx(z, p)
    return _evaluate(K._to_user(self._c), image, R if K._real_embedding() else sa.ComplexField(p))


# Keep the original pickle paths. The doctest collector uses _defined_in.
_FieldEmbedding.__module__ = "_sage_nf"
_FieldEmbedding._defined_in = __name__
