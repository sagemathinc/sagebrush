"""Archimedean embeddings, places and roots of unity of number fields."""

from _sage_nf import _NumberFieldMap
from fractions import Fraction as _F
from _parents import ConstructionFunctor


def _image_text(z):
    s = str(z)
    return s[:-1] + "1*I" if s in ("I", "-I") else s


def _upper(z):
    # The isolating disks of nonreal roots are disjoint from the real axis.
    return z._gen is not None and z._gen.z[1] > 0


def _evaluate(c, image, target):
    from _sage_nf import _q
    value = target(0)
    for a in reversed(c):
        value = value * image + target(_q(a))
    return value


class _EmbeddingSet:
    def __init__(self, K, target):
        self._K, self._target = K, target

    def domain(self):
        return self._K

    def codomain(self):
        return self._target

    def __repr__(self):
        return "Set of field embeddings from %s to %s" % (self._K, self._target)

    def __iter__(self):
        return iter(self._K.embeddings(self._target))

    def __eq__(self, other):
        return isinstance(other, _EmbeddingSet) and self._K == other._K and self._target == other._target


class _FieldEmbedding(_NumberFieldMap):
    """The map determined by the image of the power basis generator."""

    def __init__(self, K, target, root):
        self._domain = K
        self._target = target
        self._root = root

    def parent(self):
        return _EmbeddingSet(self._domain, self._target)

    def domain(self):
        return self._domain

    def codomain(self):
        return self._target

    def im_gens(self):
        return [self(self._domain.gen())]

    def __repr__(self):
        return ("Ring morphism:\n  From: %s\n  To:   %s\n  Defn: %s |--> %s" %
                (self._domain, self._target, self._domain.gen(), _image_text(self.im_gens()[0])))

    def is_injective(self):
        return True

    def __call__(self, x):
        import _sage_qqbar as q
        x = self._argument(x)
        c = self._domain._to_user(x._c)
        if not isinstance(self._root, q.AlgebraicNumber):
            return _evaluate(c, self._root, self._target)
        z = q._embed_nf(c, self._root)
        if self._target is q.QQbar or self._target is q.AA:
            return self._target(z)
        return self._target(z.n(self._target.precision()))


# rewritten from public sources: Sage 10.10 printed answers, Lang, Algebra V §§1–2
class _SpecifiedEmbedding(_FieldEmbedding):
    def __repr__(self):
        return ("Generic morphism:\n  From: %s\n  To:   %s\n  Defn: %s -> %s" %
                (self._domain, self._target, self._domain.gen(), _image_text(self._root)))


class AlgebraicExtensionFunctor(ConstructionFunctor):
    rank = 3

    def __init__(self, field):
        self._field = field
        self.names = list(field.variable_names())
        self.polys = [field.relative_polynomial()]
        if not field.is_absolute():
            self.polys.append(field.base_field().polynomial())

    def _key(self):
        return type(self), self._field

    def __call__(self, base):
        from _sage_nf import _sa
        if base is not _sa().QQ:
            raise NotImplementedError("this extension is defined over the rational field")
        return self._field


def _in_power_basis(x, alpha, rows=None):
    from _sage_nf_relative import _power_relation, _reduce_coordinates
    if rows is None:
        _, rows = _power_relation(alpha, True)
    c = [_F(0)] * len(rows)
    if any(_reduce_coordinates(list(x._c), c, rows)):
        raise ValueError("the element is outside this power basis")
    return [-a for a in c]


def _transport(K, f, name, image):
    """Give the new generator the value of image at the original place."""
    from _sage_nf import NumberField_absolute, _unique
    L = NumberField_absolute(f, name, irreducible=True)
    place = K.specified_complex_embedding()
    if place is not None:
        _set_embedding(L, place(image))
        if K._embedding_key and K._embedding_key[0] in ("AlgebraicReal", "AlgebraicNumber", "rational"):
            L._embedding_key = (K._embedding_key[0], L._embedding_key[1])
    return _unique(L)


def _change_generator(K, alpha, name):
    from _sage_nf import NumberField_absolute, _sa, _unique
    from _sage_nf_relative import _Embedding, _power_relation
    relation, rows = _power_relation(alpha, True)
    if len(rows) != K.degree():
        raise ValueError("the proposed generator has degree %s, expected %s" % (len(rows), K.degree()))
    f = _sa().QQ["x"](relation)
    if K.specified_complex_embedding() is None:
        L = NumberField_absolute(f, name, irreducible=True)
        # (a chain of changes keeps the map into its first field)
        first = alpha if K._into_field is None else K.coerce_embedding()(alpha)
        L._into_field = first._K, tuple(first._c)
        L = _unique(L)
    else:
        L = _transport(K, f, name, alpha)
    beta = L(_in_power_basis(K.gen(), alpha, rows))
    if L._into_field is None:
        K.__dict__.setdefault("_images", {})[L] = alpha
        L.__dict__.setdefault("_images", {})[K] = beta
    return L, _Embedding(L, K, alpha), _Embedding(K, L, beta)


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
    """Select a root of the given polynomial, before interning the field: the
    one nearest to the number embedding (_nearest), among the real roots for
    a number of a real field.  A number of SR must be a root."""
    import _sage_qqbar as q
    import _sage_real
    from _sage_nf import NumberFieldElement, _more, _nf_embedded, _repr_poly, _sa
    if isinstance(embedding, bool):
        raise AttributeError("expected an embedding into a field")
    roots = K._algebraic_roots()

    def chosen(real, i, text=None):
        K._embedding_key = ("real" if real else "complex", i)
        K._emb = text or _image_text(roots[i])

    if isinstance(embedding, _sage_real.RealIntervalElement):
        inside = [i for i, z in enumerate(roots) if z._is_real() and _sa().AA(z) in embedding]
        if len(inside) != 1:
            raise ValueError("%d roots of the defining polynomial in the interval" % len(inside))
        return chosen(True, inside[0])
    z = embedding
    symbolic = hasattr(z, "_s")
    if isinstance(z, NumberFieldElement):
        if not _nf_embedded(z._K):
            raise TypeError("the field of %r has no embedding" % (z,))
        real, z = _more()._nf_real(z._K), q._convert(z)
    elif symbolic:
        try:
            z = q.QQbar(z)
        except (TypeError, ValueError, ArithmeticError):
            z = None
    else:
        real = isinstance(z, q.AlgebraicReal)
    if symbolic or isinstance(z, q.AlgebraicNumber):
        i = next((i for i, root in enumerate(roots) if z is not None and root == z), None)
        if i is not None:
            return chosen(z._is_real() if symbolic else real, i, str(embedding))
        if symbolic:
            raise ValueError("%s is not a root of %s" % (embedding, _repr_poly(K._uf, K._var)))
        return chosen(real, _nearest(K, roots, z, real))

    def coordinate(x):
        a = q._exact_of_inexact(x)
        if a is False:
            raise ValueError("nonfinite embedding")
        return _F(x) if a is None else a._q()
    if type(z).__name__.endswith("Infinity"):
        raise ValueError("nonfinite embedding")
    real = not (isinstance(z, complex) or type(z).__name__.startswith("Complex"))
    if not real:
        re, im = z.real, z.imag
        t = coordinate(re() if callable(re) else re), coordinate(im() if callable(im) else im)
    elif isinstance(z, str) or not isinstance(z, (int, float, _F)) and q._exact_of_inexact(z) is None:
        raise TypeError("the embedding must be a number, not %r" % (z,))
    else:
        t = coordinate(z), _F(0)
    chosen(real, _nearest(K, roots, t, real))


def _nearest(K, roots, t, real):
    """The index of the root nearest to t, an algebraic number or the pair of
    its rational parts, among the real roots when real is true.  At equal
    distances the first one, the real roots before the others, each by real
    part, then by imaginary part.

    Distances that enclosures do not separate are proved equal, by a symmetry
    of the roots or by _tie_bits, or enclosed more narrowly.

    EXAMPLES::

        sage: QuadraticField(2, embedding=1/10^300).gen() > 0, QuadraticField(2, embedding=-1/10^300).gen() > 0
        (True, False)
        sage: x = polygen(QQ, 'x'); NumberField(x^4 - 2, 'a', embedding=CC(1, 1)).gen().n()
        1.18920711500272
    """
    near = sorted((i for i, r in enumerate(roots) if not real or r._is_real()), key=lambda i: (not roots[i]._is_real(), i))
    if not near:
        raise ValueError("no real root for this embedding")
    if len(near) == 1:
        return near[0]
    if not isinstance(t, tuple):
        # (a rational or Gaussian rational number by its two parts)
        c = [t._q(), _F(0)] if t._gen is None else t._gaussian_coords()
        t = t if c is None else tuple(c)
    exact = isinstance(t, tuple)
    needed, digits = None, 40
    while True:
        cx, cy, ce = (*t, _F(0)) if exact else t._ball(digits)
        bounds = []
        for i in near:
            x, y, e = roots[i]._ball(digits)
            a, b, e = abs(x - cx), abs(y - cy), e + ce
            bounds.append((max(0, a - e)**2 + max(0, b - e)**2, (a + e)**2 + (b + e)**2, i))
        cutoff = min(b[1] for b in bounds)
        bounds = [b for b in bounds if b[0] <= cutoff]
        near = [b[2] for b in bounds]
        if len(near) == 1:
            return near[0]
        if needed is None:
            if set(near) <= _symmetric(roots, K._uf, near[0], t, t[1] == 0 if exact else t._is_real()):
                return near[0]
            needed = _tie_bits(K, roots, t)
        if all(hi - lo < _F(1, 2 ** (needed + 1)) for lo, hi, i in bounds):
            return near[0]
        digits *= 4


def _symmetric(roots, f, i, t, real):
    """Indices of roots at the same distance as roots[i] from t: its images under symmetries of the set of roots
    that keep t.  These are the conjugation for a real t and, where the set goes to itself by the rotation of
    2 pi/k about the rational point s (f(x + s) is a polynomial in x^k), the reflection in the line through s and
    t if (t - s)^k is real, that is, the reflection maps z to s + w (z - s)' with w = (t - s)/(t - s)' a k-th root
    of unity; all of them for t = s.  Roots of unity of order k count with s = 0."""
    import math
    from _sage_qqbar import _unity_disk
    exact = isinstance(t, tuple)
    f = [_F(c) for c in f]
    n = len(f) - 1
    phase = roots[0]._gen.phase if roots[0]._gen is not None else None
    if phase is not None:
        s, k = _F(0), phase.denominator
    else:
        s = -f[n - 1] / (n * f[n])
        for j in range(n):
            for k in range(n - 1, j - 1, -1):
                f[k] += s * f[k + 1]
        k = math.gcd(*[j for j in range(1, n + 1) if f[j]])
    balls = [r._ball(40) for r in roots]
    maps = [lambda x, y: (x, -y)] if real else []
    if k > 1:
        if t == (s, 0):
            if phase is not None:
                return set(range(n))
            p, q, _ = _unity_disk(_F(1, k), 40)
            maps.append(lambda x, y: (s + p * (x - s) - q * y, q * (x - s) + p * y))
        else:
            if exact:
                a, b = t[0] - s, t[1]
                u, v = _F(1), _F(0)
                for _ in range(k):
                    u, v = u * a - v * b, u * b + v * a
                on_line = v == 0
            else:
                d = t - s
                on_line = (d ** k)._is_real()
                a, b, _ = d._ball(80)
            if on_line:
                m = a * a + b * b
                p, q = (a * a - b * b) / m, 2 * a * b / m
                maps.append(lambda x, y: (s + p * (x - s) + q * y, q * (x - s) - p * y))
    orbit, new = {i}, [i]
    while new:
        x, y, e = balls[new.pop()]
        for m in maps:
            a, b = m(x, y)
            r = 2 * e + (abs(x) + abs(y) + abs(s)) / _F(10) ** 30
            # (the image is a root, or for roots of unity another one: the root whose disk it can only be in)
            hits = [j for j, (p, q, c) in enumerate(balls) if (p - a)**2 + (q - b)**2 <= (r + c)**2]
            if len(hits) == 1 and hits[0] not in orbit:
                orbit.add(hits[0])
                new.append(hits[0])
    return orbit


def _tie_bits(K, roots, t):
    """b such that the squares of the distances of two roots from t are equal or differ by 2^-b at least.

    With a the leading coefficient of f and c that of t's polynomial, a^2 c times the difference
    r r' - s s' - t'(r - s) - t(r' - s') (' the conjugate) is an algebraic integer.  Its conjugates are at most
    a^2 c (2 R^2 + 4 R T), R and T bounds for the conjugates of r and t, and their product is 1 at least."""
    import math
    from _sage_qqbar import _primitive
    n = len(roots)
    lead = _primitive(K._uf)[-1]
    if isinstance(t, tuple):
        c, e = math.lcm(t[0].denominator, t[1].denominator), 2 if t[1] else 1
        T = abs(t[0]) + abs(t[1])
    else:
        g = _primitive(t.minpoly().list())
        c, T = abs(g[-1]), 1 + max(_F(abs(b), abs(g[-1])) for b in g[:-1])
        e = len(g) - 1
        e = e if t._is_real() else e * (e - 1)
    R = max(abs(x) + abs(y) + d for x, y, d in (r._ball(40) for r in roots))
    degree = e
    for k in range(4):
        degree *= max(1, n - k)
    size = lead ** 2 * c * (2 * R ** 2 + 4 * R * T + 2)
    return degree * (size.numerator // size.denominator).bit_length()


def _ordered_roots(K):
    """The images of K's generator by real part, then imaginary part, kept with the field.  sorted() proves two real
    parts equal in every comparison, which takes seconds in degree 12; here each conjugate pair is proved once."""
    done = K.__dict__.get("_ordered_root_cache")
    if done is not None:
        return done
    balls = sorted(((r._ball(60), r) for r in K._algebraic_roots()), key=lambda t: t[0][0])
    groups = []
    for t in balls:
        if groups and t[0][0] - groups[-1][-1][0][0] <= t[0][2] + groups[-1][-1][0][2]:
            groups[-1].append(t)
        else:
            groups.append([t])
    out = []
    for g in groups:
        first, *rest = [r for _, r in g if r._is_real() or _upper(r)] or [None]
        g.sort(key=lambda t: t[0][1])
        apart = all(b[0][1] - a[0][1] > a[0][2] + b[0][2] for a, b in zip(g, g[1:]))
        if len(g) == 1 or apart and first is not None and all(first.real() == r.real() for r in rest):
            out += [r for _, r in g]
        else:
            out += sorted(r for _, r in g)
    K._ordered_root_cache = out
    return out


def _embeddings(self, K):
    from _sage_nf_relative import _MapList
    return _MapList(_archimedean_maps(self, K))


def _archimedean_maps(self, K):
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
        # Evaluate at exact roots in counterclockwise order and round
        # only the image, including for numerical codomains.
        roots = sorted(self._algebraic_roots(), key=lambda r: r._gen.phase % 1)
    else:
        roots = [r for r in _ordered_roots(self) if not real or r._is_real()]
    return [_FieldEmbedding(self, K, r) for r in roots]


def _places(self, all_complex, prec):
    from _sage_nf import _sa
    sa = _sa()
    if prec is sa.Infinity:
        C = sa.QQbar
    else:
        C = sa.CDF if prec == 53 else sa.ComplexField(53 if prec is None else prec)
    roots = _ordered_roots(self)
    if all_complex:
        real = [_FieldEmbedding(self, C, z) for z in roots if z._is_real()]
    else:
        real = self.real_places(prec)
    return real + [_FieldEmbedding(self, C, z) for z in roots if _upper(z)]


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


def _mpmath_number(self, prec, rounding):
    """The element's value in its field's embedding as mpmath's number, rounded once; a TypeError without one."""
    import _sage_qqbar
    self = self._K(self)  # (an element of an order too)
    if not any(self._c[1:]):
        from _sage_nf import _q
        return _sage_qqbar._convert(_q(self._c[0]))._mpmath_(prec, rounding)
    if self._K._emb is None:
        self._K._chosen_root()  # (a TypeError: the element has no value)
    return _sage_qqbar._convert(self)._mpmath_(prec, rounding)


def _numerical_approx(self, prec, digits, algorithm):
    from _sage_nf import _cyclo_order, _q, _sa
    import _sage_qqbar, _sage_real
    sa = _sa()
    self = self._K(self)  # (an element of an order too)
    if prec is None:
        prec = 53 if digits is None else _sage_real.digits_to_prec(digits)
    p = _sage_real._prec_int(prec)
    K = self._K
    F = sa.RealField(p) if K._real_embedding() else sa.ComplexField(p)
    if any(self._c[1:]):
        if K._emb is None:
            K._chosen_root()  # (a TypeError: the element has no value)
        # each part correctly rounded, from certified balls
        return F(_sage_qqbar._convert(self))
    if K._emb is None and _cyclo_order(K) in (None, 1, 2):
        F = sa.RealField(p)
    return F(_q(self._c[0]))


# Keep the original pickle paths. The doctest collector uses _defined_in.
_FieldEmbedding.__module__ = "_sage_nf"
_FieldEmbedding._defined_in = __name__
