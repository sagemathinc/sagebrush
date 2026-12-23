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
    roots = K._algebraic_roots()
    symbolic = hasattr(embedding, "_s")
    if symbolic or isinstance(embedding, q.AlgebraicNumber):
        target = q.QQbar(embedding)
        for i, root in enumerate(roots):
            if root == target:
                K._emb = str(embedding)
                K._embedding_key = (type(embedding).__name__, i)
                return
        raise ValueError("the image must be a root of the defining polynomial")

    # For an approximate image, choose the nearest root in the indicated
    # codomain. Compare exact squared distances only when the separating
    # disks do not already decide the comparison.
    complex_target = isinstance(embedding, complex) or type(embedding).__name__ in q._INEXACT_COMPLEX
    def coordinate(x):
        a = q._exact_of_inexact(x)
        if a is False:
            raise ValueError("nonfinite embedding")
        return _F(x) if a is None else a._q()
    if complex_target:
        re, im = embedding.real, embedding.imag
        u, v = coordinate(re() if callable(re) else re), coordinate(im() if callable(im) else im)
    else:
        u, v = coordinate(embedding), _F(0)
    bounds = []
    for i, z in enumerate(roots):
        if not complex_target and not z._is_real():
            continue
        x, y, e = z._ball(40)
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
            return (z.real() - u)**2 + (z.imag() - v)**2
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


# ------------------------------------------------------------------ meeting other rings
#
# A field with an embedding (QuadraticField, CyclotomicField, embedding=...)
# coerces by it into QQbar, SR and the numerical fields, and into AA and the
# real ones when it is real; two embedded fields meet where one lies in the
# other as a subfield of QQbar, two cyclotomic fields in the cyclotomic
# field of the lcm of their orders.

def _is_embedded(K):
    from _sage_nf import _is_embedded
    return _is_embedded(K)


def _is_real(K):
    n = getattr(K, "_cyclotomic_order", None)
    return n <= 2 if n is not None else K._real_embedding()


def _generator_image(K):
    """The image of the generator in QQbar."""
    n = getattr(K, "_cyclotomic_order", None)
    if n is None:
        return K._chosen_root()
    import _sage_qqbar as q
    return q._root_of_unity(n)


def _exact_image(x):
    """x in QQbar, by its field's embedding; TypeError without one."""
    import _sage_qqbar as q
    K = x._K
    if not any(x._c[1:]):
        return (q.AlgebraicReal if _is_embedded(K) and _is_real(K) else q.AlgebraicNumber)(None, [_F(x._c[0])], None)
    if not _is_embedded(K):
        raise ValueError("need a real or complex embedding to convert a non rational element of a number field into an algebraic number")
    z = q._embed_nf(K._to_user(x._c), _generator_image(K))
    return q.AlgebraicReal(z._gen, z._c, z._civ) if _is_real(K) else z


def _cyclotomic_parts(x, R):
    """The real and imaginary parts of an element x of a cyclotomic field,
    correctly rounded in the real field R.

    zeta_n in fixed point, w bits, and Horner's rule on x's integer numerators
    c (their absolute values' sum S): a step's error is at most 3 S sqrt(2) + 2
    units in the last place, the earlier ones grow by less than 2 in all, so
    the sum is off by at most len(c) (10 S + 4) units.  w doubles until both
    ends round to the same number, which happens unless a part is rational;
    that is decided in the field first: Re x is when x + conj(x) is, and
    Im x when x is real or i lies in the field and (x - conj(x))/(2i) is
    rational (a rational Im x other than 0 puts i in the field).

    TESTS::

        sage: z = CyclotomicField(101).gen(); CC(z), RealField(20)(z + 1/z)
        (0.998065597133594 + 0.0621696374314805*I, 1.9961)
        sage: z = CyclotomicField(12).gen(); CC(z), CC(z^4 + z^3/2), CC(z^3) == I
        (0.866025403784439 + 0.500000000000000*I, -0.500000000000000 + 1.36602540378444*I, True)
        sage: z = CyclotomicField(5).gen(); K = ComplexField(200)
        sage: abs(K(z) - exp(2*K.pi()*K.gen()/5)) < 2^-198
        True
    """
    from math import lcm
    from _sage_nf import _q, _sa
    K = x._K
    n = K._cyclotomic_order
    bar = _conjugate(x)
    t, d = x + bar, x - bar
    re = _F(t._c[0]) / 2 if not any(t._c[1:]) else None
    im = None
    if not d:
        im = _F(0)
    elif n % 4 == 0:
        i = d / (2 * K.gen() ** (n // 4))
        if not any(i._c[1:]):
            im = _F(i._c[0])
    c = [_F(a) for a in x._c]
    q = lcm(*(a.denominator for a in c))
    c = [a.numerator * (q // a.denominator) for a in c]
    S = sum(abs(a) for a in c)
    E = len(c) * (10 * S + 4)
    w = R.precision() + E.bit_length() + 16
    while re is None or im is None:
        z = _numerical_zeta(n, _sa().ComplexField(w + 8))
        u, v = (_floor_scaled(t.exact_rational(), w) for t in (z.real(), z.imag()))
        a = b = 0
        for k in reversed(c):
            a, b = ((a * u - b * v) >> w) + (k << w), (a * v + b * u) >> w
        for j, m in enumerate((a, b)):
            if (re, im)[j] is None:
                lo, hi = R(_q(_F(m - E, q << w))), R(_q(_F(m + E, q << w)))
                if lo == hi:
                    re, im = (lo, im) if j == 0 else (re, hi)
        w *= 2
    return tuple(R(_q(t)) if type(t) is _F else t for t in (re, im))


def _floor_scaled(t, w):
    t = _F(t)
    return (t.numerator << w) // t.denominator


def _python_number(x, real):
    """float(x) or complex(x): the image correctly rounded."""
    if not any(x._c[1:]):
        return float(_F(x._c[0])) if real else complex(float(_F(x._c[0])))
    if not _is_embedded(x._K):
        raise TypeError("Unable to coerce %s to a rational" % (x,) if real else "unable to coerce to a ComplexNumber: %r" % (x,))
    if hasattr(x._K, "_cyclotomic_order"):
        from _sage_nf import _sa
        a, b = _cyclotomic_parts(x, _sa().RealField(53))
        if real and b:
            raise TypeError("unable to coerce to a real number")
        return float(a) if real else complex(float(a), float(b))
    z = _exact_image(x)
    if real and not z._is_real():
        raise TypeError("unable to coerce to a real number")
    return float(z) if real else complex(z)


def _real_image(x, R):
    """x in the real field R (RealField(p)), correctly rounded."""
    if not any(x._c[1:]):
        from _sage_nf import _q
        return R(_q(x._c[0]))
    if not _is_embedded(x._K):
        raise TypeError("Unable to coerce %s to a rational" % (x,))
    if hasattr(x._K, "_cyclotomic_order"):
        a, b = _cyclotomic_parts(x, R)
        if b:
            raise TypeError("unable to convert %r to a real number" % (x,))
        return a
    z = _exact_image(x)
    if not z._is_real():
        raise TypeError("unable to convert %r to a real number" % (z,))
    return R(z)


def _quadratic(x):
    """(u, v, d) with x = u + v sqrt(d), d squarefree, for x in a quadratic
    field: sqrt(d) positive or in the upper half plane under the field's
    embedding; without one the generator is the larger (or the upper) root,
    the other one when the leading coefficient given is negative, as Sage.

    TESTS::

        sage: x = polygen(QQ); e = NumberField(2 - x^2, 'e').gen(); e.floor(), e.ceil(), e.sign()
        (-2, -1, -1)
        sage: NumberField(-3 - x^2, 'd').gen().imag()
        -sqrt3
    """
    K = x._K
    b, a, lead = (_F(t) for t in K._uf)
    b, a = a / lead, b / lead
    r, d = _square_part(b * b - 4 * a)
    s = 1 if lead > 0 or hasattr(K, "_cyclotomic_order") else -1
    if K._emb is not None:
        z = _generator_image(K)
        s = 1 if (z > -b / 2 if d > 0 else _upper(z)) else -1
    c = K._to_user(x._c)
    return _F(c[0]) - _F(c[1]) * b / 2, _F(c[1]) * s * r / 2, d


def _floor(x):
    from math import floor, isqrt
    from _sage_nf import _sa
    K = x._K
    if not any(x._c[1:]):
        return _sa().Integer(floor(_F(x._c[0])))
    if K._n == 2:
        u, v, d = _quadratic(x)
        if d < 0:
            raise ValueError("floor is not defined for complex quadratic number field")
        # x = (p + s sqrt(q)) / m with integers p, q > 0 no square, m > 0
        m = u.denominator * v.denominator
        p, w = u.numerator * v.denominator, v.numerator * u.denominator
        k = isqrt(w * w * d)
        return _sa().Integer((p + k if w > 0 else p - k - 1) // m)
    if not K._real_embedding():
        raise TypeError("floor not uniquely defined since no real embedding is specified")
    return _exact_image(x).floor()


def _conjugate(x):
    K = x._K
    n = getattr(K, "_cyclotomic_order", None)
    if K._n == 2:
        u, v, d = _quadratic(x)
        # (the trace less x)
        return x if d > 0 else K(2 * u) - x
    if n is not None:
        return _into_field_by(x, K, K.gen() ** (n - 1))
    if not any(x._c[1:]) or K._real_embedding() or K.is_totally_real():
        return x
    raise ValueError("Complex conjugation is only well-defined for fields contained in CM fields.")


def _square_roots(x):
    """The square roots of x in its field: [] or [r, -r], r the principal
    one under the field's embedding (or that of _quadratic)."""
    from _sage_nf import _q, _sa
    K = x._K
    if not x:
        return [x]
    if K._n == 2:
        # (r = s + t sqrt(d): N(x) = n^2 and s^2 = (u +- n)/2, or s = 0 and t^2 = u/d)
        u, v, d = _quadratic(x)
        N = _q(u * u - d * v * v)
        if N < 0 or not N.is_square():
            return []
        n = _F(N.sqrt())
        g = (2 * K.gen() - _q(_quadratic(2 * K.gen())[0])) / _q(_quadratic(2 * K.gen())[1])  # sqrt(d)
        r = None
        for m in (n, -n):
            t = _q((u + m) / 2)
            if t > 0 and t.is_square():
                s = _F(t.sqrt())
                r = K(_q(s)) + g * _q(v / (2 * s))
                break
            t = _q((u + m) / (2 * d))
            if v == 0 and t > 0 and t.is_square():
                r = g * _q(_F(t.sqrt()))
                break
        if r is None:
            return []
    else:
        R = K["t"]
        rs = (R.gen() ** 2 - x).roots(multiplicities=False)
        if not rs:
            return []
        r = rs[0]
    if r * r != x:
        raise ArithmeticError("the square root failed its check")
    if K._n == 2:
        u, v, d = _quadratic(r)
        up = r._compare(0) > 0 if d > 0 else u > 0 or (u == 0 and v > 0)
    elif _is_embedded(K):
        z = _exact_image(r)
        if z._is_real():
            up = z > 0
        else:
            a = z.real()
            up = a > 0 or (a == 0 and z.imag() > 0)
    else:
        up = True
    return [r, -r] if up else [-r, r]


def _symbolic_image(x):
    """x in SR, by radicals or exponentials of its field's generator; None
    (no conversion) without an embedding unless x is rational."""
    from _sage_nf import _q, _sa
    SR = _sa().SR
    K = x._K
    if not any(x._c[1:]):
        return SR(_q(x._c[0]))
    if not _is_embedded(K):
        return None
    n = getattr(K, "_cyclotomic_order", None)
    c = K._to_user(x._c)
    if K._n == 2:
        u, v, d = _quadratic(x)
        return SR(_q(u)) + SR(_q(v)) * _sa().sqrt(SR(d))
    if n is not None:
        g = (2 * _sa().pi * _sa().I / n).exp()
    else:
        lead = _F(K._uf[-1])
        r = -_F(K._uf[0]) / lead
        z = _generator_image(K)
        if any(K._uf[1:-1]) or not z._is_real():
            raise NotImplementedError("%r has no symbolic form in sagebrush yet: the generator of %r is no real root of a rational number" % (x, K))
        g = SR(_q(abs(r))) ** _q(_F(1, K._n))
        if z < 0:
            g = -g
    v = SR(0)
    for i, t in enumerate(c):
        if t:
            v = v + SR(_q(_F(t))) * g ** i
    return v


def _square_part(D):
    """(r, d) with D = r^2 d for a rational D, d a squarefree integer."""
    from _sage_nf import _sa
    m = D.numerator * D.denominator
    d = int(_sa().squarefree_part(_sa().ZZ(m)))
    from math import isqrt
    return _F(isqrt(m // d), D.denominator), d


def _gauss_sum(D, L, n):
    """sqrt(D), positive or in the upper half plane, in the field L of the
    n-th roots of unity, for a fundamental discriminant D that divides n."""
    from _sage_nf import _sa
    m = abs(D)
    z = L.gen() ** (n // m)
    v, w = L(0), L(1)
    for k in range(m):
        s = int(_sa().kronecker(D, k))
        if s:
            v = v + w if s > 0 else v - w
        w = w * z
    return v


def _image_of_generator(K, L):
    """The element of the embedded field L with the image of K's generator,
    or None when it doesn't lie in L."""
    if L._n % K._n:
        return None
    n = getattr(L, "_cyclotomic_order", None)
    if K._n == 1:
        return L(K.gen()._c[0])
    if K._n == 2 and n is not None:
        D = int(K.discriminant())
        m = n // 2 if n % 4 == 2 else n
        if m % D:
            return None
        a, b, lead = (_F(t) for t in K._uf)
        b, a = b / lead, a / lead
        r, d = _square_part(b * b - 4 * a)
        # (r sqrt(d) = r' sqrt(D), D = d or 4 d)
        r = r if D == d else r / 2
        if n % 4 == 2:
            # (the odd half's field: its root of unity is the square)
            from _sage_nf import CyclotomicField
            M = CyclotomicField(m)
            s = L(0)
            t, g = L(1), L.gen() ** 2
            for c in _gauss_sum(D, M, m)._c:
                s, t = s + t * c, t * g
        else:
            s = _gauss_sum(D, L, n)
        z = None if hasattr(K, "_cyclotomic_order") else _generator_image(K)
        up = z is None or (z > -b / 2 if D > 0 else _upper(z))
        return L(-b / 2) + s * (r / 2 if up else -r / 2)
    if K._n * L._n > 64:
        raise NotImplementedError("whether %r lies in %r is not decided in sagebrush yet" % (K, L))
    from _sage_nf_relative import _images
    z = _generator_image(K)
    for r in _images(K, L):
        if _exact_image(r) == z:
            return r
    return None


def _common_field(K, L):
    """(M, f, g): the number field where K and L meet, by their embeddings,
    and the images of their generators in it; None when they don't."""
    memo = K.__dict__.setdefault("_meets", {})
    got = memo.get(id(L))
    if got is None or got[0] is not L:
        got = memo[id(L)] = (L, _find_common_field(K, L))
        if len(memo) > 64:
            memo.pop(next(iter(memo)))
    return got[1]


def _find_common_field(K, L):
    if not _is_embedded(K) or not _is_embedded(L):
        return None
    m, n = getattr(K, "_cyclotomic_order", None), getattr(L, "_cyclotomic_order", None)
    if m is not None and n is not None:
        # (for odd m the 2m-th roots of unity are in the field of the m-th:
        # Sage takes K when L lies in it, then L, then the lcm's field)
        from math import lcm
        from _sage_nf import CyclotomicField

        def holds(a, b):
            return (a if a % 2 == 0 else 2 * a) % b == 0
        M = K if holds(m, n) else L if holds(n, m) else CyclotomicField(lcm(m, n))
        k = M._cyclotomic_order

        def root(j):
            # (zeta_j; zeta_2k = -zeta_k^((k + 1)/2) for odd k)
            return M.gen() ** (k // j) if k % j == 0 else -M.gen() ** ((k + 1) // 2 * (2 * k // j) % k)
        return M, root(m), root(n)
    # (an equal degree leaves the first field: L's generator goes there)
    r = _image_of_generator(L, K)
    if r is not None:
        return K, K.gen(), r
    r = _image_of_generator(K, L)
    return None if r is None else (L, r, L.gen())


def _into_field(x, M, g):
    """x's image in the number field M, where its generator goes to g."""
    if x._K is M:
        return x if x.parent() is M else M._from_model(x._c)
    return _into_field_by(x, M, g)


def _into_field_by(x, M, g):
    v = M(0)
    for a in reversed(x._K._to_user(x._c)):
        v = v * g + a
    return v


def _convert(x, M):
    """The element of the number field M equal to x of another field by the
    two embeddings, ValueError when M has none; None when the fields don't meet.

    TESTS::

        sage: CyclotomicField(5)(CyclotomicField(15).gen()^3)
        zeta5
        sage: CyclotomicField(5)(CyclotomicField(15).gen())
        Traceback (most recent call last):
        ...
        ValueError: zeta15 is not in Cyclotomic Field of order 5 and degree 4
    """
    from _sage_nf import _sa
    common = _common_field(M, x._K)
    if common is None:
        return None
    C, f, g = common
    was, x = x, _into_field(x, C, g)
    if C is M:
        return x
    # (x = the sum of c_i f^i, f the image of M's generator: linear equations over QQ)
    powers = [C(1)]
    while len(powers) < int(M.degree()):
        powers.append(powers[-1] * f)
    sa = _sa()
    A = sa.matrix(sa.QQ, [p.list() for p in powers])
    try:
        c = A.solve_left(sa.vector(sa.QQ, x.list()))
    except ValueError:
        raise ValueError("%s is not in %s" % (was, M)) from None
    return M(list(c))


def _meeting_ring(K, P):
    """The ring where the number field K meets the ring P (SR, AA, QQbar, a
    numerical or another number field); None when they don't."""
    from _sage_nf import NumberField_absolute, _sa
    import _sage_qqbar as q
    if isinstance(P, NumberField_absolute):
        common = _common_field(K, P)
        return common and common[0]
    if not _is_embedded(K):
        return None
    if P is _sa().SR or P is q.QQbar:
        return P
    if P is q.AA:
        return P if _is_real(K) else None
    from _sage_ffmat import _complexified, _num_kind
    if _num_kind(P) is None and not callable(getattr(P, "precision", None)):
        return None
    return P if _is_real(K) else _complexified(P)


def _meet(x, o):
    """The images of the number field element x and of o where they meet, or
    None: o an element of another number field, of SR, AA, QQbar or a
    numerical field, or a Python float or complex."""
    from _sage_nf import NumberFieldElement, _sa
    if isinstance(o, NumberFieldElement):
        common = _common_field(x._K, o._K)
        return common and (_into_field(x, common[0], common[1]), _into_field(o, common[0], common[2]))
    sa = _sa()
    if type(o) in (float, complex):
        P = sa.RDF if type(o) is float else sa.CDF
    else:
        P = sa.SR if hasattr(o, "_s") else o.parent()
    M = _meeting_ring(x._K, P)
    return None if M is None else (M(x), o if M is P and type(o) not in (float, complex) else M(o))


# Keep the original pickle paths. The doctest collector uses _defined_in.
_FieldEmbedding.__module__ = "_sage_nf"
_FieldEmbedding._defined_in = __name__
