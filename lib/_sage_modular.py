"""Sage's modular forms and elliptic curves over Sagebrush's engines.

ModularSymbols, CuspForms, ModularForms, Gamma0 and
EllipticCurve, with Sage's names and printed forms, computed by the Rust
engines (sagebrush.modsym, .mf, .ap; WebAssembly in the browser).  Hecke
polynomials are exact and proven (the engine checks a coefficient bound).
"""

import re as _re
import sys as _sys
from _sagebrush_lib import mf as _mf, ap as _ap
from _sagebrush_lib._engine import call as _call
from _sage_poly import _poly_repr


def _gcd(a, b):
    while b:
        a, b = b, a % b
    return abs(a)


def _lcm(a, b):
    return a // _gcd(a, b) * b if a and b else 0


def _factor(n):
    if n > 10 ** 6:  # (trial division would take seconds, then years)
        from _sage_ff import _factor_int
        return _factor_int(n)
    f, p = [], 2
    while p * p <= n:
        if n % p == 0:
            e = 0
            while n % p == 0:
                n //= p
                e += 1
            f.append((p, e))
        p += 1 if p == 2 else 2
    if n > 1:
        f.append((n, 1))
    return f


def _phi(n):
    r = n
    for p, _ in _factor(n):
        r = r // p * (p - 1)
    return r


# ------------------------------------------------------------------ printing

def _check_list(n, count, what):
    """_sage_ff._check_residue_list, not loaded for a list of a few pages."""
    if count > 4096:
        from _sage_ff import _check_residue_list
        _check_residue_list(n, count, what)


def _cyclotomic(m):
    """The coefficients of the m-th cyclotomic polynomial (constant first)."""
    def mul(a, b):
        r = [0] * (len(a) + len(b) - 1)
        for i, x in enumerate(a):
            if x:
                for j, y in enumerate(b):
                    r[i + j] += x * y
        return r

    def div(a, b):  # exact division by a monic b
        a = list(a)
        q = [0] * (len(a) - len(b) + 1)
        for i in range(len(q) - 1, -1, -1):
            q[i] = a[i + len(b) - 1]
            for j, y in enumerate(b):
                a[i + j] -= q[i] * y
        return q

    f = [-1] + [0] * (m - 1) + [1]
    for d in range(1, m):
        if m % d == 0:
            f = div(f, _cyclotomic(d))
    return f


def _qfrac(t):
    """t as an exact Fraction (Sage's numerator() methods, or Python's
    numerator attributes: plain ints failed, the systematic review's
    EC-F4)."""
    from fractions import Fraction
    n = getattr(t, "numerator", None)
    if callable(n):
        n, d = n(), t.denominator()
        # (int() truncates a symbolic constant: pi was read as 3)
        if int(n) != n or int(d) != d:
            raise TypeError("%s is not a rational number" % (t,))
        return Fraction(int(n), int(d))
    return Fraction(t)


def _coordinate(c):
    """A coordinate over QQ: a real number is the rational number Sage makes
    of it as an element of its field, not as a literal (0.1 is 1/10, not its
    binary fraction).  Text, pairs and cusps are no coordinates.  What QQ
    refuses comes back as it is, for the space to judge."""
    if isinstance(c, (int, _Fr)):
        return c
    if c is None or isinstance(c, (str, tuple, list)) or type(c).__name__ in ("_Cusp", "Decimal"):
        raise TypeError("unable to convert %r to a rational" % (c,))
    if getattr(c, "_lit", None) is not None:
        c = _plain_real(c)
    try:
        return _to_qq(c)
    except TypeError:
        return c


def _plain_real(x):
    """The real number x without its decimal digits, in its own field: what
    x + 0 is in Sage."""
    if hasattr(x, "_same"):
        return x._same()  # (more than 53 bits)
    if hasattr(x, "_mp"):
        from _sage_lang import _rr_from_mp
        return _rr_from_mp(x._mp)  # (in RR, past the doubles)
    from sage_all import RR
    return RR(float(x))


def _to_qq(x):
    """QQ(x), also for a symbolic constant, SR(0.1), and for a decimal after
    x + 0 or x * 1.  QQ refuses that one: Sage keeps the literal if the 0 or
    1 is a Python int, and has a plain real number if it is an Integer, which
    are one type here.  A 0 or 1 that a person typed is an Integer, so the
    plain number is taken (1.23456789 * 1 is 123456789/100000000)."""
    from sage_all import QQ
    if hasattr(x, "pyobject"):
        x = x.pyobject()
    if getattr(x, "_lit_ambiguous", None) is not None:
        x = _plain_real(x)
    return QQ(x)


def _exact_int(x, what):
    """x as an int, refusing a non-integer instead of truncating it; text
    is read as int() reads it ('5', not '5.0', '10/2' or '_5')."""
    if isinstance(x, str):
        try:
            return int(x)
        except ValueError:
            raise TypeError("unable to convert %r to an integer" % (x,)) from None
    q = _qfrac(x)
    if q.denominator != 1:
        raise TypeError("%s must be an integer, not %s" % (what, x))
    return int(q.numerator)


def _zz_int(x, what):
    """_exact_int, with text read as ZZ reads it ('_5' and '0x5' too)."""
    if isinstance(x, (str, bytes)):
        from _sage_ec_ff import _zz_text
        n = _zz_text(x)
        if n is None:
            raise TypeError("unable to convert %r to an integer" % (x,))
        return n
    return _exact_int(x, what)


def _pari_text(x):
    """Text as Sage's ap and an, which go through PARI, take it: up to a
    NUL, without an underscore or the prefix 0o."""
    s = (x.decode("latin-1") if isinstance(x, bytes) else x).split("\0")[0]
    if "_" in s or "o" in s.lower():
        raise TypeError("unable to convert %r to an integer" % (x,))
    return s


def _exact_index(x, what):
    """_exact_int for an argument that must be an exact integer: 5.0 is
    refused, as in Sage's ap and an."""
    from fractions import Fraction
    if isinstance(x, (str, bytes)):
        return _zz_int(_pari_text(x), what)
    n = _exact_int(x, what)
    y = x.pyobject() if hasattr(x, "pyobject") else x
    if not (isinstance(y, Fraction) or hasattr(y, "__index__")):
        raise TypeError("%s must be an exact integer, not %s" % (what, x))
    return n


class _Cyc:
    """An element of Q(zeta_m) in the power basis 1, zeta_m, ...,
    zeta_m^(phi(m)-1), printed as Sage prints it (zeta_m named 'zetam')."""

    def __init__(self, m, coeffs):
        self.m = m
        self.c = list(coeffs)

    @staticmethod
    def zeta_power(m, j):
        """zeta_m^j reduced modulo the m-th cyclotomic polynomial.

        EXAMPLES::

            sage: chi = DirichletGroup(5).gen()
            sage: chi(2)
            zeta4
            sage: chi(2)^4, chi(2)^-1, chi(2) * chi(3)
            (1, -zeta4, 1)
        """
        if m <= 2:
            return _Cyc(m, [(-1) ** (j % m) if m == 2 else 1])
        f = _cyclotomic(m)
        d = len(f) - 1
        c = [0] * max(d, (j % m) + 1)
        c[j % m] = 1
        for i in range(len(c) - 1, d - 1, -1):
            t = c[i]
            if t:
                for k in range(d + 1):
                    c[i - d + k] -= t * f[k]
        return _Cyc(m, c[:d])

    def to_field(self, n):
        """This element (of Q(zeta_m), m | n) in the power basis of Q(zeta_n).

        EXAMPLES::

            sage: chi = DirichletGroup(15).gen(1); chi(2) + chi(4)
            zeta4 - 1
        """
        out = [0] * max(1, _phi(n))
        for i, ci in enumerate(self.c):
            if ci:
                z = _Cyc.zeta_power(n, i * (n // self.m))
                for j, zj in enumerate(z.c):
                    out[j] += ci * zj
        return _Cyc(n, out)

    def __repr__(self):
        if self.m <= 2:
            return repr(self.c[0] if self.c else 0)
        return _poly_repr(self.c, "zeta%d" % self.m)

    # arithmetic in Q(zeta_m) (elements of different cyclotomic fields meet
    # in Q(zeta_lcm))
    @staticmethod
    def _reduce(m, c):
        if m <= 2:
            return _Cyc(m, [sum(x * (-1) ** i if m == 2 else x for i, x in enumerate(c))])
        f = _cyclotomic(m)
        d = len(f) - 1
        c = list(c) + [0] * max(0, d - len(c))
        for i in range(len(c) - 1, d - 1, -1):
            t = c[i]
            if t:
                for k in range(d + 1):
                    c[i - d + k] -= t * f[k]
        return _Cyc(m, c[:d])

    def _common(self, other):
        if not isinstance(other, _Cyc):
            return self, _Cyc(self.m, [other] + [0] * (len(self.c) - 1))
        if other.m == self.m:
            return self, other
        n = _lcm(max(self.m, 1), max(other.m, 1))
        return self.to_field(n), other.to_field(n)

    def __add__(self, other):
        a, b = self._common(other)
        n = max(len(a.c), len(b.c))
        return _Cyc(a.m, [(a.c[i] if i < len(a.c) else 0) + (b.c[i] if i < len(b.c) else 0) for i in range(n)])

    __radd__ = __add__

    def __neg__(self):
        return _Cyc(self.m, [-x for x in self.c])

    def __sub__(self, other):
        return self + (-other)

    def __rsub__(self, other):
        return (-self) + other

    def __mul__(self, other):
        if not isinstance(other, _Cyc):
            return _Cyc(self.m, [x * other for x in self.c])
        a, b = self._common(other)
        r = [0] * (len(a.c) + len(b.c) - 1)
        for i, x in enumerate(a.c):
            if x:
                for j, y in enumerate(b.c):
                    r[i + j] += x * y
        return _Cyc._reduce(a.m, r)

    __rmul__ = __mul__

    def __pow__(self, n):
        if n < 0:
            # values of characters are roots of unity: x^-1 = x^(k-1), x^k = 1
            x, k = self, 1
            while not (x == 1):
                x, k = x * self, k + 1
                if k > 2 * max(self.m, 2):
                    raise NotImplementedError("inverse of a cyclotomic number that is not a root of unity")
            return self ** ((k - 1) * -n)
        r, b = _Cyc(self.m, [1] + [0] * max(0, len(self.c) - 1)), self
        while n:
            if n & 1:
                r = r * b
            b, n = b * b, n >> 1
        return r

    def parent(self):
        """Q(zeta_m) (QQ for m <= 2).

        EXAMPLES::

            sage: DirichletGroup(5).gen()(2).parent()
            Cyclotomic Field of order 4 and degree 2
        """
        return _space_base_ring(self.m)

    def __eq__(self, other):
        if isinstance(other, _Cyc):
            a, b = self._common(other)
            n = max(len(a.c), len(b.c))
            return all((a.c[i] if i < len(a.c) else 0) == (b.c[i] if i < len(b.c) else 0) for i in range(n))
        return bool(self.c) and self.c[0] == other and all(x == 0 for x in self.c[1:]) or (not self.c and other == 0)

    def __hash__(self):
        c = list(self.c)
        while c and c[-1] == 0:
            c.pop()
        # (zero, all its coefficients popped, hashes as 0 does: it raised IndexError)
        return hash(c[0] if c else 0) if len(c) <= 1 else hash((self.m, tuple(c)))


def _ring_key(R):
    """A coefficient ring as a space's equality key: its description and its generator names, since equal
    cyclotomic fields with different generator names give distinct spaces, as Sage's."""
    names = ()
    for get in (lambda: tuple(R.variable_names()), lambda: (R.variable_name(),), lambda: (str(R.gen()),)):
        try:
            names = get()
            break
        except (AttributeError, TypeError, ValueError, NotImplementedError, IndexError):
            continue
    return (repr(R), names)


def _char_key(chi):
    """A character's values, for the equality of its spaces and forms: Sage's
    spaces of one character with values given in Q(zeta_4) and in Q(zeta_6)
    are equal, though the characters have no common parent."""
    return chi and chi._embedded_phases()


def _field_order(chi):
    """The cyclotomic field of a character's spaces, as Sage's
    minimize_base_ring picks it: the group's Q(zeta_lambda) if that is
    already Q(zeta_m), m = chi.order() (Q(zeta_3) = Q(zeta_6) is "of order 6"
    mod 7), else Q(zeta_m); 1 for QQ.  A group made with a root of unity of
    its own, zeta, keeps its field for the characters whose values generate a
    smaller field than zeta does."""
    m = chi.order() if chi is not None else 1
    if m == 1:
        return 1
    G = chi.parent()
    if G._explicit_root and _phi(m) != _phi(G._lam):
        return G._field()
    if m == 2:
        return 1
    n = G._field()
    return n if _phi(n) == _phi(m) else m


def _character_ring(chi):
    if chi is not None and chi.parent()._finite:
        # (as Sage's: the prime field if the values are in it, unless the group was made with a root of unity that isn't)
        G = chi.parent()
        F = G.base_ring()
        p = int(F.characteristic())
        if F.order() == p or (p - 1) % chi.order() or G._explicit_root and (p - 1) % G._lam:
            return F
        from sage_all import Zmod
        return Zmod(p)
    m = _field_order(chi)
    if m > 2 and (chi.parent()._custom_field() or m == chi.parent()._field()):
        return chi.parent().base_ring()
    return _space_base_ring(m)


def _space_character(chi):
    """A space's character, over the space's own base ring, as Sage's: equal
    spaces have equal characters, whatever field chi was given over."""
    R = _character_ring(chi)
    if chi is None or chi.parent().base_ring() == R:
        return chi
    from _sage_dirichlet import DirichletGroup
    return DirichletGroup(chi.modulus(), R)(chi)


def _space_base_ring(m):
    """QQ, or Q(zeta_m) for m > 2."""
    if m <= 2:
        from sage_all import QQ
        return QQ
    from sage_all import CyclotomicField
    return CyclotomicField(m)


def _is_finite_field(R):
    try:
        return bool(R.is_field() and R.is_finite())
    except (AttributeError, NotImplementedError):
        return False


def _check_base_ring(base_ring, chi):
    """Only the default coefficient field is supported: refuse any other
    base ring rather than compute over QQ and ignore it."""
    if base_ring is None or base_ring == _character_ring(chi):
        return
    if isinstance(base_ring, (int, str)):
        raise TypeError("base_ring (=%s) must be a commutative ring" % (base_ring,))
    if repr(base_ring) == "Rational Field":
        raise TypeError("the values of the character are not rational")
    raise NotImplementedError("base_ring %r is not supported (the spaces are over %s)" % (base_ring, _character_ring(chi)))


class Polynomial:
    """A univariate polynomial over ZZ or Z[zeta_m] (coefficients constant
    first), as the engines return Hecke polynomials.

    EXAMPLES::

        sage: f = ModularSymbols(11).hecke_polynomial(2); f
        x^3 + x^2 - 8*x - 12
        sage: type(f).__name__  # sagebrush only
        'Polynomial'
    """

    def __init__(self, coeffs, var="x", m=1, n=None):
        self._c = coeffs
        self._var = var
        self._m = m  # the coefficients are in Z[zeta_m] (power basis) ...
        self._n = n or m  # ... and printed in Q(zeta_n), m | n

    def __repr__(self):
        if self._m <= 2:
            return _poly_repr([c if isinstance(c, int) else c[0] for c in self._c], self._var)
        return _poly_repr([repr(_Cyc(self._m, c).to_field(self._n)) for c in self._c], self._var, atomic=False)

    def degree(self):
        """The degree.

        EXAMPLES::

            sage: ModularSymbols(23).hecke_polynomial(2).degree()
            5
        """
        return len(self._c) - 1

    def list(self):
        """The coefficients, constant term first.

        EXAMPLES::

            sage: ModularSymbols(23).hecke_polynomial(2).list()
            [-3, 7, 1, -7, -1, 1]
        """
        if self._m <= 2:
            return [c if isinstance(c, int) else c[0] for c in self._c]
        return [_Cyc(self._m, c).to_field(self._n) for c in self._c]

    def coefficients(self, sparse=True):
        """The nonzero coefficients, constant term first (all of them, as
        list(), with sparse=False), as Sage's.

        EXAMPLES::

            sage: P = ModularSymbols(DirichletGroup(32)[12], 2, sign=-1).hecke_polynomial(2)
            sage: P.coefficients(), P.coefficients(sparse=False)
            ([-zeta4 + 1, 1], [0, -zeta4 + 1, 1])
        """
        c = self.list()
        return [a for a in c if not a == 0] if sparse else c

    def base_ring(self):
        """The coefficients' field.

        EXAMPLES::

            sage: ModularSymbols(DirichletGroup(5).gen(), 3, sign=1).hecke_polynomial(2).base_ring()
            Cyclotomic Field of order 4 and degree 2
        """
        return _space_base_ring(self._n)

    def variable_name(self):
        """The variable's name.

        EXAMPLES::

            sage: ModularSymbols(DirichletGroup(5).gen(), 3, sign=1).hecke_polynomial(2, 'y').variable_name()
            'y'
        """
        return self._var

    def __eq__(self, other):
        # (polynomials in different variables lie in different rings, and differ: Sage's)
        if isinstance(other, Polynomial):
            return self._c == other._c and self._m == other._m and self._var == other._var
        return NotImplemented

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    def __hash__(self):
        return hash(repr(self))

    def __call__(self, x):
        """The value at x.

        EXAMPLES::

            sage: f = ModularSymbols(11).hecke_polynomial(2)
            sage: f(2), f(-2)
            (-16, 0)
        """
        if self._m > 2:
            raise NotImplementedError("evaluating polynomials over cyclotomic fields")
        r = 0
        for c in reversed(self.list()):
            r = r * x + c
        return r

    def factor(self):
        """The factorization over QQ (or over the base ring of a character).

        EXAMPLES::

            sage: ModularSymbols(23).hecke_polynomial(2).factor()
            (x - 3) * (x^2 + x - 1)^2
            sage: ModularSymbols(37).hecke_polynomial(2).factor()
            (x - 3) * x^2 * (x + 2)^2

        With a character, over its cyclotomic field::

            sage: e = DirichletGroup(13).0^2
            sage: ModularSymbols(e, 2).T(2).charpoly('x').factor()
            (x - zeta6 - 2) * (x - 2*zeta6 - 1) * (x + zeta6 + 1)^2
        """
        from sage_all import ZZ, PolynomialRing
        if self._m <= 2:
            return PolynomialRing(ZZ, self._var)(self.list()).factor()
        # (over the number field Q(zeta_n) itself: the coefficients' power
        # basis coordinates are the field's own)
        import _sage_nf
        K = _sage_nf.CyclotomicField(self._n)
        cs = [_sage_nf.NumberFieldElement(K, _Cyc(self._m, c).to_field(self._n).c) for c in self._c]
        return PolynomialRing(K, self._var)(cs).factor()


# ------------------------------------------------------------------ groups and characters

def _level(N):
    """A level as Sage takes it: an integer (QQ(11) and 11.0 are 11), positive."""
    from sage_all import ZZ
    N = ZZ(N)
    if N <= 0:
        raise ArithmeticError("Congruence groups only defined for positive levels.")
    return int(N)


def _gamma0_data(N, new=False):
    """The index, numbers of elliptic points of order 2 and 3, and cusps of
    Gamma0(N), and 1.  Each is multiplicative in N.  With new, their
    convolutions with mu * mu, which give the dimensions of new spaces
    (Atkin and Lehner: S_k(N) is the sum over M | N of sigma_0(N/M) copies
    of S_k^new(M)), again multiplicative."""
    def local(p, e):
        if e < 0:
            return (0,) * 5
        if e == 0:
            return (1,) * 5
        q = p ** (e // 2)
        return (p ** e + p ** (e - 1),
                (1 if e == 1 else 0) if p == 2 else 2 if p % 4 == 1 else 0,
                (1 if e == 1 else 0) if p == 3 else 2 if p % 3 == 1 else 0,
                2 * q if e % 2 else q + q // p, 1)
    out = [1] * 5
    for p, e in _factor(N):
        v = local(p, e)
        if new:
            v = [a - 2 * b + c for a, b, c in zip(v, local(p, e - 1), local(p, e - 2))]
        out = [a * b for a, b in zip(out, v)]
    return out


def _dims(N, k, chi=None):
    """The dimensions (cusp, eisenstein, modsym, new) at any integer weight
    k, as Sage's: none below weight 2 but the constants, M_0 = E_0 of
    dimension 1 for the trivial character (none at all for k < 0 or k = 1).
    For the trivial character, by the genus formulas; else the engine's,
    from k = 2^31 on, past the engine's weights, by their formulas' period:
    on k = k0 mod 12, k0 >= 14, each is affine in k."""
    k = int(k)
    if chi is None:
        if k < 2 or k % 2:
            return {"order": 1, "conductor": 1, "cusp": 0, "eisenstein": int(k == 0), "modsym": 0, "new": 0}

        def cusp(m, e2, e3, c, one):
            g = (12 * one + m - 3 * e2 - 4 * e3 - 6 * c) // 12  # (exact)
            return g if k == 2 else (k - 1) * (g - one) + k // 4 * e2 + k // 3 * e3 + (k // 2 - 1) * c
        data = _gamma0_data(N)
        S, E = cusp(*data), data[3] - (k == 2)
        return {"order": 1, "conductor": 1, "cusp": S, "eisenstein": E, "modsym": 2 * S + E, "new": cusp(*_gamma0_data(N, True))}
    if k == 1:
        # (weight 1 needs an odd character, and the engine's forms start at
        # weight 2)
        raise NotImplementedError("weight 1 with a character: not yet")
    if 2 <= k < 1 << 31:
        return _mf.dims(N, k, chi)
    d = dict(_mf.dims(N, 2, chi))
    if k < 2:
        d.update(cusp=0, eisenstein=0, modsym=0, new=0)
        return d
    k0 = 14 + (k - 14) % 12
    a, b = _mf.dims(N, k0, chi), _mf.dims(N, k0 + 12, chi)
    t = (k - k0) // 12
    for key in ("cusp", "eisenstein", "modsym", "new"):
        d[key] = a[key] + t * (b[key] - a[key])
    return d


def _group_name(N):
    return "Modular Group SL(2,Z)" if N == 1 else "Congruence Subgroup Gamma0(%d)" % N


def _gamma0(G):
    if isinstance(G, Gamma0):
        return G
    if isinstance(G, int) or hasattr(G, "__index__"):
        return Gamma0(int(G))
    raise NotImplementedError("dimension formulas for %r are not available in sagebrush yet (Gamma0 only)" % (G,))


def dimension_cusp_forms(X, k=2):
    """The dimension of S_k(X), X = Gamma0(N), Gamma1(N) or N.

    EXAMPLES::

        sage: from sage.modular.dims import dimension_cusp_forms  # sagebrush only
        sage: dimension_cusp_forms(Gamma0(11), 2), dimension_cusp_forms(Gamma0(1), 12), dimension_cusp_forms(11, 2)  # sagebrush only
        (1, 1, 1)
    """
    if isinstance(X, _Gamma1):
        return X.dimension_cusp_forms(k)
    return _gamma0(X).dimension_cusp_forms(k)


def dimension_modular_forms(X, k=2):
    """The dimension of M_k(X), X = Gamma0(N) or N.

    EXAMPLES::

        sage: from sage.modular.dims import dimension_modular_forms  # sagebrush only
        sage: dimension_modular_forms(Gamma0(11), 2)  # sagebrush only
        2
    """
    return _gamma0(X).dimension_modular_forms(k)


def dimension_eis(X, k=2):
    """The dimension of the Eisenstein subspace of M_k(X).

    EXAMPLES::

        sage: from sage.modular.dims import dimension_eis  # sagebrush only
        sage: dimension_eis(Gamma0(11), 2)  # sagebrush only
        1
    """
    return _gamma0(X).dimension_eis(k)


def dimension_new_cusp_forms(X, k=2, p=0):
    """The dimension of the new subspace of S_k(X), or p-new for p dividing the level.

    EXAMPLES::

        sage: from sage.modular.dims import dimension_new_cusp_forms  # sagebrush only
        sage: dimension_new_cusp_forms(Gamma0(33), 2)  # sagebrush only
        1
    """
    return _gamma0(X).dimension_new_cusp_forms(k, p=p)


def Gamma1(N):
    """The congruence subgroup Gamma1(N), equal to Gamma0(N) at levels 1 and 2."""
    N = _level(N)
    return Gamma0(N) if N <= 2 else _Gamma1(N)


class _Gamma1:
    def __init__(self, N):
        self._N = N

    def level(self):
        return self._N

    def __repr__(self):
        return "Congruence Subgroup Gamma1(%d)" % self._N

    def __eq__(self, other):
        return isinstance(other, _Gamma1) and self._N == other._N

    def __hash__(self):
        return hash(("Gamma1", self._N))

    def index(self):
        return _gamma0_index(self._N) * _phi(self._N)

    def ncusps(self):
        if self._N == 4:
            return 3
        return sum(_phi(d) * _phi(self._N // d) for d in _divisors(self._N)) // 2

    def genus(self):
        # No elliptic points from level 4 on. The projective index is
        # half the index in SL(2,Z), since -I is absent.
        if self._N == 3:
            return 0
        return 1 + (self.index() - 12 * self.ncusps()) // 24

    def dimension_cusp_forms(self, k=2):
        from sage_all import ZZ
        k = int(ZZ(k))
        if k == 2:
            return self.genus()
        if k < 1:
            return 0
        if k == 1:
            # A cusp form must vanish at every regular cusp. The valence
            # formula bounds the sum of the orders by the PSL index / 12.
            if self._N <= 4 or self.index() < 24 * self.ncusps():
                return 0
            raise NotImplementedError("Gamma1 cusp forms of weight one")
        if self._N <= 4:
            from _sage_dirichlet import DirichletGroup
            return sum(_dims(self._N, k, c)["cusp"] for c in DirichletGroup(self._N))
        # Riemann-Roch, all cusps regular for N >= 5.
        return (k - 1) * (self.genus() - 1) + (k - 2) * self.ncusps() // 2


class Gamma0:
    """The congruence subgroup Gamma0(N).

    EXAMPLES::

        sage: G = Gamma0(11); G
        Congruence Subgroup Gamma0(11)
        sage: G.level()
        11
        sage: Gamma0(0)
        Traceback (most recent call last):
        ...
        ArithmeticError: Congruence groups only defined for positive levels.
        sage: ModularForms(-5, 2)
        Traceback (most recent call last):
        ...
        ArithmeticError: Congruence groups only defined for positive levels.
    """
    def __init__(self, N):
        self._N = _level(N)

    def level(self):
        """The level N.

        EXAMPLES::

            sage: Gamma0(389).level()
            389
        """
        return self._N

    def __repr__(self):
        return _group_name(self._N)

    def __getattr__(self, name):
        if name in _MORE_GAMMA0 and _load_modsym():
            return getattr(self, name)
        raise AttributeError("'%s' object has no attribute '%s'" % (type(self).__name__, name))

    def __dir__(self):
        return sorted(set(object.__dir__(self)) | _MORE_GAMMA0)

    def __eq__(self, other):
        return isinstance(other, Gamma0) and other._N == self._N

    def __hash__(self):
        return hash(("Gamma0", self._N))

    def _dims(self, k):
        from sage_all import ZZ
        return _dims(self._N, ZZ(k))

    def dimension_cusp_forms(self, k=2):
        """The dimension of the space of cusp forms of weight k on Gamma0(N).

        EXAMPLES::

            sage: Gamma0(11).dimension_cusp_forms(2)
            1
            sage: Gamma0(1).dimension_cusp_forms(12)
            1
            sage: [Gamma0(N).dimension_cusp_forms(2) for N in range(1, 30)]
            [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 2, 2, 1, 0, 2, 1, 2, 2]
        """
        return self._dims(k)["cusp"]

    def dimension_eis(self, k=2):
        """The dimension of the Eisenstein subspace of weight k on Gamma0(N).

        EXAMPLES::

            sage: Gamma0(11).dimension_eis(2)
            1
            sage: Gamma0(1).dimension_eis(12)
            1
            sage: Gamma0(30).dimension_eis(4)
            8
        """
        return self._dims(k)["eisenstein"]

    def dimension_modular_forms(self, k=2):
        """The dimension of the space of modular forms of weight k on Gamma0(N).

        EXAMPLES::

            sage: Gamma0(1).dimension_modular_forms(12)
            2
            sage: Gamma0(11).dimension_modular_forms(2)
            2
            sage: Gamma0(30).dimension_modular_forms(4)
            22
        """
        d = self._dims(k)
        return d["cusp"] + d["eisenstein"]


    def dimension_new_cusp_forms(self, k=2, p=0):
        """The dimension of the new subspace of cusp forms of weight k on Gamma0(N).

        EXAMPLES::

            sage: Gamma0(22).dimension_new_cusp_forms(2)
            0
            sage: Gamma0(23).dimension_new_cusp_forms(2)
            2
            sage: Gamma0(100).dimension_new_cusp_forms(4)
            5

        With a prime p dividing N, the p-new subspace: the forms orthogonal
        to both lifts from level N/p.  (Sage 10.10's formula, dim S_k(N) -
        2 dim S_k^new(N/p), gives 4 for the first row; its subspace
        CuspForms(44).new_subspace(2) has dimension 1.)  A prime that does
        not divide N is refused (Sage gives the new dimension)::

            sage: Gamma0(44).dimension_new_cusp_forms(2, p=2)  # sagebrush only
            1
            sage: Gamma0(22).dimension_new_cusp_forms(4, p=11)
            7
            sage: Gamma0(44).dimension_new_cusp_forms(2, p=3)  # sagebrush only
            Traceback (most recent call last):
            ...
            ValueError: p must divide the level
        """
        from sage_all import QQ, ZZ
        p = int(ZZ(p))
        # (Sage: the integer 0 where there are no forms for the weight, else
        # a rational.  h.coefficients(d) reads 2 as a count, QQ(2) as an index)
        zero = int(ZZ(k)) < 2 or int(ZZ(k)) % 2
        if p:
            if self._N % p:
                raise ValueError("p must divide the level")
            from _sage_modforms import _p_new_dimension
            if zero:
                return ZZ(_p_new_dimension(self._N, int(ZZ(k)), p))
            return QQ(_p_new_dimension(self._N, int(ZZ(k)), p))
        return ZZ(self._dims(k)["new"]) if zero else QQ(self._dims(k)["new"])


# Gamma0's and ModularSymbols' methods that load on first use, from
# lib/_sage_modsym.py: a session that never calls them (Magma mode's, among
# others) does not hold them.  The first lookup of one of these names copies
# them onto the classes.
_MORE_GAMMA0 = frozenset([
    "index", "projective_index", "nu2", "nu3", "ncusps", "genus", "cusps", "cusp_width",
    "is_even", "is_odd", "is_congruence", "sturm_bound", "reduce_cusp", "are_equivalent", "is_regular_cusp",
])
_MORE_MODSYM = frozenset([
    "_exact", "hecke_matrix", "basis", "manin_symbols_basis", "sturm_bound", "_split", "_cuspidal_basis",
    "cuspidal_submodule", "eisenstein_submodule", "cuspidal_subspace", "eisenstein_subspace",
    "is_cuspidal", "is_eisenstein", "new_submodule", "old_submodule",
    "new_subspace", "old_subspace", "ambient", "ambient_module", "is_new",
    "star_involution", "boundary_map", "_manin_basis", "dual_hecke_matrix", "q_expansion_cuspforms", "manin_symbols", "modular_symbol",
    "boundary_space", "intersection", "decomposition", "simple_factors", "is_simple",
])


def _load_modsym():
    """Copy lib/_sage_modsym.py's methods onto Gamma0 and ModularSymbols
    (once); True when they are there.

    EXAMPLES::

        sage: import _sage_modular  # sagebrush only
        sage: _sage_modular._load_modsym(), _sage_modular._MORE_MODSYM <= set(dir(_sage_modular.ModularSymbols))  # sagebrush only
        (True, True)
    """
    if "hecke_matrix" not in ModularSymbols.__dict__:
        import _sage_modsym as m
        for cls, more, names in ((Gamma0, m.Gamma0Methods, _MORE_GAMMA0), (ModularSymbols, m.ModularSymbolsMethods, _MORE_MODSYM)):
            got = {k for k in vars(more) if not k.startswith("__")}
            if got != names:
                raise AssertionError("_sage_modsym and _MORE_* disagree: %s" % sorted(got ^ names))
            for k in names:
                setattr(cls, k, vars(more)[k])
    return True


class _CuspsSet:
    """The set P^1(Q) of all cusps, the parent of every cusp."""

    def __call__(self, a, b=None):
        return Cusp(a, b)

    def __contains__(self, x):
        # (exactly what equals a cusp: a conversion that is refused, or that Cusps(x) makes of a real number, is none)
        from _parents import _numpy_kind
        return _numpy_kind(type(x)) != "bool" and Cusp(0)._other(x) is not None

    def __eq__(self, other):
        return isinstance(other, _CuspsSet)

    def __hash__(self):
        return hash("P^1(QQ)")

    def __repr__(self):
        return "Set P^1(QQ) of all cusps"


Cusps = _CuspsSet()


def Cusp(a, b=None):
    """A cusp a/b of P^1(Q) (Infinity for b = 0).

    EXAMPLES::

        sage: Cusp(1, 2), Cusp(Infinity), Cusp(3/6), Cusp(4, 0)
        (1/2, Infinity, 1/2, Infinity)
        sage: Cusp(1/2, 2), Cusp(0.1, 2), Cusp((1, 2))
        (1/4, 1/20, 1/2)
        sage: sorted([Cusp(oo), Cusp(1), Cusp(-1/2)]), Cusps(1/2), 1/2 in Cusps
        ([-1/2, 1, Infinity], 1/2, True)
        sage: Gamma0(12).cusps()
        [0, 1/6, 1/4, 1/3, 1/2, Infinity]
        sage: Gamma0(12).cusps()[0].parent()
        Set P^1(QQ) of all cusps
    """
    import _sage_modsym
    return _sage_modsym._Cusp(a, b)


def _primitive_root(q, p):
    """The smallest generator of (Z/q)^*, q = p^e for an odd prime p."""
    phi = q // p * (p - 1)
    ps = [r for r, _ in _factor(phi)]
    g = 2
    while True:
        if _gcd(g, q) == 1 and all(pow(g, phi // r, q) != 1 for r in ps):
            return g
        g += 1


def _unit_gens(N):
    """Generators of (Z/N)^* as Sage's Integers(N).unit_gens(): one per
    cyclic factor (2-part first: -1, then 5), each 1 modulo the other prime
    powers; with their orders."""
    gens = []
    for p, e in _factor(N):
        q = p ** e
        if p == 2:
            local = [] if e == 1 else ([(q - 1, 2)] if e == 2 else [(q - 1, 2), (5, q // 4)])
        else:
            local = [(_primitive_root(q, p), q // p * (p - 1))]
        for g, order in local:
            # lift: g mod q, 1 mod N/q
            r = N // q
            x = (g * r * pow(r, -1, q) + q * pow(q, -1, r)) % N if r > 1 else g % N
            gens.append((x, order))
    return gens


# ------------------------------------------------------------------ spaces

def _positive_level(N):
    """N as a level: Sage's ArithmeticError for N <= 0 (an OverflowError
    from the engine, or a ValueError, leaked before)."""
    N = int(N)
    if N <= 0:
        raise ArithmeticError("Congruence groups only defined for positive levels.")
    return N


def _group_and_char(group, kind="forms"):
    """The level and the character (None if it is trivial) that a level,
    Gamma0(N) or a Dirichlet character stands for."""
    if group is None:  # (ZZ(None) is 0)
        raise NotImplementedError("computation of requested space not defined or implemented")
    if isinstance(group, Gamma0):
        return group.level(), None
    dirichlet = _sys.modules.get("_sage_dirichlet")  # (not loaded: there is no character yet)
    if dirichlet is not None and isinstance(group, dirichlet.DirichletCharacter):
        if kind == "forms" and group.parent()._finite and group.order() == 1:
            # (its forms are those mod p, and the level alone would give the ones over QQ)
            raise NotImplementedError("modular forms with a character over a finite field")
        return group.modulus(), group if group.order() > 1 else None
    if isinstance(group, _Gamma1):
        raise NotImplementedError("modular forms for Gamma1")
    if kind == "symbols" and not isinstance(group, int):
        raise NotImplementedError("computation of requested space of modular symbols not defined or implemented")
    return _level(group), None


def _trivial_character(N):
    """The trivial character mod N with rational values (so it equals the trivial character of every group mod N over a
    field of characteristic 0, as in Sage)."""
    from _sage_dirichlet import DirichletGroup
    from sage_all import QQ
    return DirichletGroup(N, QQ)[0]


def _char_part(chi):
    """Generator images in the coefficient field of the space."""
    m = _field_order(chi)
    return chi._values_repr(m if m > 2 else 2) if chi is not None else []


class ModularSymbols:
    """Modular symbols for Gamma_0(N) with optional character or Gamma_1(N),
    of weight k and sign 0, 1 or -1.

    In weight two with trivial character the Farey engine uses its own
    basis of Manin symbols in projective-line order. This default differs
    from Sage's basis, so coordinates and Hecke matrices can differ.
    Dimensions, characteristic polynomials, decompositions and q-expansions
    agree. Pass sagemath_basis=True for Sage's basis. Other weights,
    nontrivial characters and the elimination fallback retain their bases.
    Repeated calls share the parent and its boundary space. Pass
    use_cache=False to construct an independent space.

    EXAMPLES::

        sage: M = ModularSymbols(11); M
        Modular Symbols space of dimension 3 for Gamma_0(11) of weight 2 with sign 0 over Rational Field
        sage: M.dimension()
        3
        sage: ModularSymbols(Gamma0(23), 2, sign=1)
        Modular Symbols space of dimension 3 for Gamma_0(23) of weight 2 with sign 1 over Rational Field
        sage: ModularSymbols(DirichletGroup(13).gen()^2, 2)
        Modular Symbols space of dimension 4 and level 13, weight 2, character [zeta6], sign 0, over Cyclotomic Field of order 6 and degree 2
    """

    _parents = {}
    _use_cache = False  # (a space from a pickle made before spaces were cached)

    def __new__(cls, *args, **kwds):
        # Without arguments: a blank space, never a cached one. Pickles made
        # before spaces were cached call this and then fill in the state,
        # which would overwrite the cached space of level 1.
        return cls._make(*args, **kwds) if args or kwds else object.__new__(cls)

    def __init__(self, group=1, weight=2, sign=0, base_ring=None, *, sagemath_basis=False, use_cache=True):
        if "_N" not in self.__dict__:  # ModularSymbols()
            self._set(group, weight, sign, base_ring, sagemath_basis)

    def _set(self, group, weight, sign, base_ring, sagemath_basis):
        from sage_all import ZZ
        # The sign, the weight, the group, the base ring: the first wrong one is reported, as Sage does.
        # ZZ takes 2.0 and refuses 5/2.
        self._sign = int(ZZ(sign))
        if self._sign not in (0, 1, -1):
            raise ValueError("sign must be -1, 0, or 1")
        self._k = int(ZZ(weight))
        if self._k < 2:
            raise ValueError("the weight must be at least 2")
        self._gamma1 = group if isinstance(group, _Gamma1) else None
        self._N, self._chi = (group.level(), None) if self._gamma1 else _group_and_char(group, "symbols")
        if base_ring is not None:
            if not hasattr(base_ring, "is_field"):
                raise TypeError("base_ring (=%s) must be a commutative ring" % (base_ring,))
            if not base_ring.is_field():
                raise TypeError("(currently) base_ring (=%s) must be a field" % (base_ring,))
            _check_base_ring(base_ring, self._chi)
        self._sagemath_basis = bool(sagemath_basis)
        self._dim = None
        self._polys = {}

    @classmethod
    def _make(cls, group=1, weight=2, sign=0, base_ring=None, *, sagemath_basis=False, use_cache=True):
        from weakref import ref
        self = object.__new__(cls)
        self._set(group, weight, sign, base_ring, sagemath_basis)
        self._use_cache = use_cache
        if not use_cache:
            return self
        # Validate and normalize before looking up a parent. Keep the two
        # coordinate systems separate and let unused tables be collected.
        key = (cls, self._key())
        cached = cls._parents.get(key)
        if cached is not None:
            parent = cached()
            if parent is not None:
                return parent

        def discard(r):
            if cls._parents.get(key) is r:
                del cls._parents[key]
        cls._parents[key] = ref(self, discard)
        return self

    def __reduce__(self):
        # Rebuild from the constructor arguments, so that a cached space
        # is found again.
        group = self._gamma1 or (self._N if self._chi is None else self._chi)
        return _modsym_rebuild, (group, self._k, self._sign, self._sagemath_basis, self._use_cache)

    def __copy__(self):
        # A cached space is unique; an uncached copy is independent.
        return self if self._use_cache else _modsym_rebuild(*self.__reduce__()[1])

    def __deepcopy__(self, memo):
        return self.__copy__()

    def __add__(self, other):
        if isinstance(other, ModularSymbols):
            if other != self:
                raise ArithmeticError("sum only defined for submodules of a common ambient space")
            return self
        return NotImplemented

    def level(self):
        """The level.

        EXAMPLES::

            sage: ModularSymbols(37).level()
            37
        """
        return self._N

    def weight(self):
        """The weight.

        EXAMPLES::

            sage: ModularSymbols(11, 4).weight()
            4
        """
        return self._k

    def sign(self):
        """The sign: 0, 1 or -1.

        EXAMPLES::

            sage: ModularSymbols(11, sign=1).sign()
            1
        """
        return self._sign

    def character(self):
        """The character (the trivial character for Gamma0(N)).

        EXAMPLES::

            sage: ModularSymbols(11).character()
            Dirichlet character modulo 11 of conductor 1 mapping 2 |--> 1
        """
        if self._gamma1:
            return None
        return _space_character(self._chi) or _trivial_character(self._N)

    def _m(self):
        return self._chi.order() if self._chi is not None else 1

    def base_ring(self):
        """The base ring: QQ, or a cyclotomic field for a character.

        EXAMPLES::

            sage: ModularSymbols(11).base_ring()
            Rational Field
            sage: ModularSymbols(1).base_ring()(1), ModularSymbols(1).base_ring() is QQ
            (1, True)
            sage: ModularSymbols(DirichletGroup(5).gen(), 3, sign=1).base_ring()(1)
            1
        """
        return _character_ring(self._chi)

    def dimension(self):
        """The dimension of the space of modular symbols.

        EXAMPLES::

            sage: ModularSymbols(11).dimension()
            3
            sage: ModularSymbols(389, sign=1).dimension()
            33
        """
        if self._gamma1 and self._dim is None:
            if self._sign == 0 and self._k == 2:
                return 2 * self._gamma1.genus() + self._gamma1.ncusps() - 1
            return len(self._hecke(2)) - 1
        if self._dim is None and self._chi is None and self._k == 2:
            if getattr(self, "_space", None) is not None:
                self._dim = self._space.dimension()
            else:
                from _sagebrush_lib import modsym
                if hasattr(modsym, "farey_space"):
                    try:
                        self._dim = modsym.farey_space(self._N, self._sign)["dim"]
                    except NotImplementedError:
                        pass
        if self._dim is None:
            self._dim = len(self._hecke(2)) - 1
        return self._dim

    def rank(self):
        """The dimension (as Sage's rank()).

        EXAMPLES::

            sage: ModularSymbols(11).rank()
            3
        """
        return self.dimension()

    def _hecke(self, q):
        q = int(q)
        if q not in self._polys and self._gamma1:
            from _sage_modsym import _gamma1_hecke
            self._polys[q] = _gamma1_hecke(self, q)
        if q not in self._polys:
            from sage_all import is_prime
            # For prime level and weight two, the two signs have the
            # same cuspidal Hecke polynomial (Eichler-Shimura). The two
            # rational cusps give a single Eisenstein line, in the plus
            # space, with eigenvalue q+1 for a prime q away from the level. Use the
            # engine's proven plus quotient and divide out that line once.
            # Respect the input domain of the specialized engine.
            prime_level = (self._chi is None and self._k == 2 and self._N <= 1 << 31
                           and 1 < q < 1 << 30 and self._N % q and is_prime(q) and is_prime(self._N, proof=True))
            if prime_level:
                from _sagebrush_lib import modsym, poly
                r = modsym.charpoly_exact(self._N, q)
            else:
                r = _mf.charpoly(self._N, self._k, q, self._chi, self._sign)
            if r["status"] != "proven":
                raise ArithmeticError("the engine could not prove the charpoly of T_%d: %s" % (q, r["checks"]))
            if prime_level:
                plus = r["charpoly"]
                cusp = plus[1:]
                for j in range(len(cusp) - 1, 0, -1):
                    cusp[j - 1] += (q + 1) * cusp[j]
                if plus[0] + (q + 1) * cusp[0]:
                    raise ArithmeticError("missing Eisenstein factor in T_%d" % q)
                coeffs = plus if self._sign == 1 else cusp if self._sign == -1 else poly.mul(plus, cusp)
                self._polys[q] = [[a] for a in coeffs]
            else:
                self._polys[q] = r["coeffs"]
            self._dim = len(self._polys[q]) - 1
        return self._polys[q]

    def hecke_polynomial(self, n, var="x"):
        """The characteristic polynomial of the Hecke operator T_n, for any
        n >= 1 (U_p for a prime p that divides the level).  For prime n it
        comes from the engine with a proof; for composite n, from the
        matrices of the T_p.

        EXAMPLES::

            sage: M = ModularSymbols(11)
            sage: M.hecke_polynomial(2)
            x^3 + x^2 - 8*x - 12
            sage: M.hecke_polynomial(4), M.hecke_polynomial(12, 't')
            (x^3 - 11*x^2 + 32*x - 28, t^3 - 24*t^2 - 108*t - 112)
            sage: M.hecke_polynomial(1).factor()
            (x - 1)^3
            sage: ModularSymbols(DirichletGroup(13).gen()^2, 2).hecke_polynomial(2)
            x^4 + (-zeta6 - 1)*x^3 - 8*zeta6*x^2 + (10*zeta6 - 5)*x + 21*zeta6 - 21
            sage: M.hecke_polynomial(0)
            Traceback (most recent call last):
            ...
            IndexError: n must be positive.
        """
        from sage_all import PolynomialRing, ZZ, identity_matrix
        n = _positive_index(self.hecke_operator(n)._n)
        K = self.base_ring()
        if n == 1:
            return identity_matrix(K, self.dimension()).charpoly(var)
        if not ZZ(n).is_prime():
            if self._gamma1 or self._chi is not None:
                raise NotImplementedError("hecke_polynomial with a character or for Gamma1 is available for primes n")
            return _compose_hecke(n, self._k, self._N, lambda p: (self.hecke_matrix(p), 1))[0].charpoly(var)
        coeffs = self._hecke(n)  # (each a row over the powers of a root of unity)
        if self._m() <= 2:
            return PolynomialRing(K, var)([row[0] for row in coeffs])
        z = self._chi._space_root()
        if z == K.gen():
            return PolynomialRing(K, var)([K(row) for row in coeffs])
        powers = [z ** j for j in range(max(map(len, coeffs)))]
        return PolynomialRing(K, var)([sum((a * w for a, w in zip(row, powers) if a), K(0)) for row in coeffs])

    def hecke_operator(self, n):
        """The Hecke operator T_n on the space.  The index is an integer; a
        fraction is refused, never truncated.  (As in Sage, 2.0 stands for 2
        only once T_2 has been made.  Sage then takes 5/2 for 2 as well.)

        EXAMPLES::

            sage: M = ModularSymbols(37, sign=1)
            sage: T = M.hecke_operator(3); T
            Hecke operator T_3 on Modular Symbols space of dimension 3 for Gamma_0(37) of weight 2 with sign 1 over Rational Field
            sage: T.charpoly().factor()
            (x - 4) * (x - 1) * (x + 3)
            sage: M.T(3) is T, ModularSymbols(37, sign=1).T(3) == T
            (True, True)
            sage: CuspForms(37).hecke_operator(2).matrix()
            [ 0  0]
            [ 1 -2]
            sage: M.T(7/2)
            Traceback (most recent call last):
            ...
            TypeError: n must be an int
        """
        made = self.__dict__.setdefault("_hecke_ops", {})
        if n in made:
            return made[n]
        if not isinstance(n, int):
            raise TypeError("n must be an int")
        n = int(n)
        made[n] = HeckeOperator(self, n)
        return made[n]

    T = hecke_operator

    def _key(self):
        # (the coefficient field too: equal characters with values in different cyclotomic fields give distinct
        # spaces, as Sage's)
        return (self._N, _char_key(self._chi), self._k, self._sign, self._sagemath_basis, self._gamma1, _ring_key(self.base_ring()))

    def __eq__(self, other):
        if not isinstance(other, ModularSymbols):
            # A subspace can represent the whole ambient space.
            return NotImplemented
        return other._key() == self._key()

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    def __hash__(self):
        return hash(("ModularSymbols",) + self._key())

    def __getattr__(self, name):
        if name in _MORE_MODSYM and _load_modsym():
            return getattr(self, name)
        raise AttributeError("'%s' object has no attribute '%s'" % (type(self).__name__, name))

    def __dir__(self):
        return sorted(set(object.__dir__(self)) | _MORE_MODSYM)

    def __repr__(self):
        if self._chi is None:
            return "Modular Symbols space of dimension %d for Gamma_%d(%d) of weight %d with sign %d over Rational Field" % (
                self.dimension(), 1 if self._gamma1 else 0, self._N, self._k, self._sign)
        vals = _char_part(self._chi)
        return "Modular Symbols space of dimension %d and level %d, weight %d, character [%s], sign %d, over %s" % (
            self.dimension(), self._N, self._k, ", ".join(vals), self._sign, self.base_ring())


def _modsym_rebuild(group, weight, sign, sagemath_basis, use_cache):
    """Copies and pickles of ModularSymbols (its __reduce__)."""
    return ModularSymbols(group, weight, sign, sagemath_basis=sagemath_basis, use_cache=use_cache)


class _Printed(str):
    """A string shown without quotes (Kodaira symbols, q-expansions)."""

    def __repr__(self):
        return str(self)


class _HeckeAlgebra:
    """The full Hecke algebra acting on a space (its text, its space and
    equality only)."""

    def __init__(self, M):
        self._M = M

    def __eq__(self, other):
        return isinstance(other, _HeckeAlgebra) and self._M == other._M

    def __hash__(self):
        return hash(("HeckeAlgebra", self._M))

    def __repr__(self):
        return "Full Hecke algebra acting on %r" % (self._M,)

    def module(self):
        """The space the Hecke algebra acts on.

        EXAMPLES::

            sage: ModularSymbols(11).T(2).parent().module()
            Modular Symbols space of dimension 3 for Gamma_0(11) of weight 2 with sign 0 over Rational Field
        """
        return self._M


def _hecke_index(n):
    """n >= 1, from any value that is an integer (2, QQ(2), 2.0); 5/2 is refused."""
    from sage_all import ZZ
    if n is None:  # (ZZ(None) is 0)
        raise TypeError("n must be an integer")
    return _positive_index(int(ZZ(n)))


class HeckeOperator:
    """The Hecke operator T_n on a space of modular symbols or of modular forms.

    EXAMPLES::

        sage: ModularSymbols(23).T(5)
        Hecke operator T_5 on Modular Symbols space of dimension 5 for Gamma_0(23) of weight 2 with sign 0 over Rational Field
        sage: CuspForms(23).T(5)
        Hecke operator T_5 on Cuspidal subspace of dimension 2 of Modular Forms space of dimension 3 for Congruence Subgroup Gamma0(23) of weight 2 over Rational Field
    """

    def __init__(self, space, n):
        self._M, self._n = space, n

    def index(self):
        """The index n of T_n.

        EXAMPLES::

            sage: CuspForms(23).T(5).index()
            5
        """
        return self._n

    def parent(self):
        """The Hecke algebra of the space.

        EXAMPLES::

            sage: ModularSymbols(23).T(5).parent()
            Full Hecke algebra acting on Modular Symbols space of dimension 5 for Gamma_0(23) of weight 2 with sign 0 over Rational Field
        """
        return self._M.__dict__.setdefault("_hecke_algebra", _HeckeAlgebra(self._M))

    def matrix(self):
        """The matrix of T_n on the space's basis; its rows are the images of
        the basis elements.

        EXAMPLES::

            sage: CuspForms(23).T(5).matrix()
            [ 0  2]
            [ 2 -2]
        """
        return self._M.hecke_matrix(self._n)

    def charpoly(self, var="x"):
        """The characteristic polynomial of T_n.

        EXAMPLES::

            sage: CuspForms(23).T(5).charpoly()
            x^2 + 2*x - 4
            sage: ModularSymbols(23, sign=1).T(5).charpoly('t').factor()
            (t - 6) * (t^2 + 2*t - 4)
        """
        return self._M.hecke_polynomial(self._n, var)

    characteristic_polynomial = charpoly

    def fcp(self, var="x"):
        """The factored characteristic polynomial.

        EXAMPLES::

            sage: ModularSymbols(23, sign=1).T(5).fcp('t')
            (t - 6) * (t^2 + 2*t - 4)
        """
        return self.charpoly(var).factor()

    def trace(self):
        """The trace of T_n.

        EXAMPLES::

            sage: ModularSymbols(11).T(2).trace(), CuspForms(23).T(5).trace(), CuspForms(1).T(2).trace()
            (-1, -2, 0)
        """
        c, d = self.charpoly(), self._M.dimension()
        return -c[d - 1] if d else self._M.base_ring()(0)

    def det(self):
        """The determinant of T_n.

        EXAMPLES::

            sage: ModularSymbols(11).T(2).det(), CuspForms(23).T(5).det()
            (12, -4)
        """
        c = self.charpoly()[0]
        return -c if self._M.dimension() % 2 else c

    def __eq__(self, other):
        """Whether two operators on one space act alike; a number stands for
        its multiple of the identity.

        EXAMPLES::

            sage: M = CuspForms(11)
            sage: M.T(2) == M.T(9), M.T(2) == -2, M.T(2) == M.T(3)
            (True, True, False)

        So does a constant polynomial, and a square matrix c*I for c, whatever
        its size.  Any other matrix is unequal, the operator's own too
        (compare the two matrices instead).  A Python Fraction is in no ring::

            sage: M.T(2) == M.T(2).matrix(), M.T(2) == QQ['x'](-2), M.T(2) == matrix(QQ, 2, 2, -2)
            (True, True, True)
            sage: T = CuspForms(23).T(5); T == T.matrix(), T.matrix() == T, T.matrix() == T.matrix()
            (False, False, True)
            sage: from fractions import Fraction
            sage: M.T(2) == Fraction(-2)
            False
        """
        from sage_all import identity_matrix
        K, d = self._M.base_ring(), self._M.dimension()
        if isinstance(other, HeckeOperator):
            if self._M != other._M:
                return False
            if self._n == other._n:
                return True
            matrix, charpoly = other._action, other.charpoly
        else:
            c = _as_constant(K, other)
            if c is None:
                return False
            if not d or not c:
                return True
            c = c[0]
            if c is None:
                return False
            matrix, charpoly = lambda: c * identity_matrix(K, d), lambda: (self._M.hecke_polynomial(1).parent().gen() - c) ** d
        try:
            return self._action() == matrix()
        except NotImplementedError:  # (no matrix with a character: the polynomials can still tell them apart)
            if self.charpoly() != charpoly():
                return False
            raise

    __hash__ = None  # (as in Sage)
    _no_scalar = True  # (matrix == T asks T)

    def _action(self):
        from sage_all import identity_matrix
        # (T_1 is the identity on spaces whose other matrices are not available, too)
        return identity_matrix(self._M.base_ring(), self._M.dimension()) if self._n == 1 else self.matrix()

    def __repr__(self):
        return "Hecke operator T_%d on %s" % (self._n, self._M)


def _as_constant(K, x):
    """x read as a constant of K, as Sage's comparison of x with a Hecke
    operator over K reads it: None when x isn't of a ring whose constants
    map to K; else (c,), with c None when x isn't a constant; () when every
    constant equals x, as the matrix without entries and O(q^0).  Every
    coefficient and entry goes to K first, so 1 + 5*x is 1 over GF(5).

    EXAMPLES::

        sage: from _sage_modular import _as_constant
        sage: [_as_constant(QQ, x) for x in [2, 1/2, 2.0, GF(5)(2), 'a', matrix(QQ, 2, 2, 3), matrix(QQ, 0, 0), O(QQ[['q']].gen()^0)]]
        [(2,), (1/2,), None, None, None, (3,), (), ()]
        sage: R.<x> = ZZ[]; [_as_constant(GF(7), a) for a in [9, 1/2, R(9), x, QQ['x'](2), 7*x + 1, matrix([[1, 7], [0, 8]])]]
        [(2,), None, (2,), (None,), None, (1,), (1,)]
        sage: q = ZZ[['q']].gen(); [_as_constant(GF(5), a) for a in [1 + 5*q, ZZ[['q']]['x,y'](1 + 5*q), matrix([[1 + 5*q]]), 1 + 5*LaurentSeriesRing(ZZ, 'q').gen()]]
        [(1,), (1,), (1,), (1,)]
    """
    from sage_all import QQ, ZZ, Rational, parent
    import _parents
    kind = _parents._numpy_kind(type(x))
    if isinstance(x, int) or kind in ("int", "bool"):
        return (K(int(x)),)
    if kind or isinstance(x, _Fr) and not isinstance(x, Rational) or _parents.in_no_ring(x):
        return None  # (a Python Fraction is in no ring)
    from _sage_ffmat import _shape

    def scalars(x):
        """x's coefficient ring, its constants and what must be 0."""
        if _parents._is_a(x, _parents._SERIES):
            R, v = x.parent().base_ring(), x._v
            return R, [c for i, c in enumerate(x._c) if v + i == 0] or ([] if x._prec is not None and x._prec <= 0 else [R(0)]), [
                c for i, c in enumerate(x._c) if v + i]
        if _parents._is_a(x, _parents._POLYNOMIALS):
            R = x.base_ring()
            terms = x.dict().items() if type(x).__name__ == "MPolynomial" else enumerate(x.list())
            terms = [(any(e) if isinstance(e, tuple) else e, c) for e, c in terms]
            return R, [c for e, c in terms if not e] or [R(0)], [c for e, c in terms if e]
        s = _shape(x)
        if s is None or s[0] != "matrix":
            return None
        _, R, rows, n = s
        if len(rows) != n:
            return R, None, None
        rows = [list(list.__iter__(r)) for r in rows]
        if any(_parents._is_a(a, _parents._SERIES) for r in rows for a in r):
            R = next(parent(a) for r in rows for a in r if _parents._is_a(a, _parents._SERIES))  # (the matrix itself says SR)
        return R, [R(r[i]) for i, r in enumerate(rows)], [R(a) for i, r in enumerate(rows) for j, a in enumerate(r) if i != j]

    def constant(x, R):
        """None when x's ring doesn't map to K, else () or (c,)."""
        t = scalars(x)
        if t is None:
            if isinstance(R, type) or not (R is ZZ or R == K or R == QQ and not K.characteristic() or _maps_to(R, K)):
                return None
            return (K(x),)
        S, same, zero = t
        if same is None or constant(S(0), S) is None:
            return None
        cs = [c for c in (constant(e, S) for e in same) if c]
        if any(c and c != (0,) for c in (constant(e, S) for e in zero)) or any(c != cs[0] for c in cs):
            return (None,)
        return cs[0] if cs else ()

    return constant(x, parent(x))


def _maps_to(R, K):
    """Whether the ring R, not QQ or ZZ, maps to K, a finite or a cyclotomic
    field: only a ring of residues or finite field of K's characteristic
    does to the first, and a number field to the second."""
    from _sage_nf import NumberField_absolute
    p = K.characteristic()
    if not p:
        return isinstance(K, NumberField_absolute) and isinstance(R, NumberField_absolute) and K.has_coerce_map_from(R)
    if type(R).__name__ not in ("IntegerModRing_", "FiniteField_ext") and not _is_finite_field(R):
        return False
    return R.characteristic() % p == 0 and K.has_coerce_map_from(R)


def _positive_index(n):
    if n < 1:
        raise IndexError("n must be positive.")
    return n


# Two facts about T_n on level N, weight k and trivial character
# (W. Stein, Modular Forms, a Computational Approach, AMS 2007, called [S] below;
# F. Diamond and J. Shurman, A First Course in Modular Forms, chapter 5).

def _compose_hecke(n, k, N, matrix_at_prime):
    """T_n for n > 1 from the matrices of T_p, p | n, each given as (A, a)
    for A / a, as is the result (integer products are the fast ones):
    T_(ab) = T_a T_b for coprime a and b, and
    T_(p^r) = T_p T_(p^(r-1)) - p^(k-1) T_(p^(r-2)), without the last term
    where p | N ([S] Proposition 2.29 and Remark 9.11)."""
    from sage_all import ZZ
    result, den = None, 1
    for p, r in ZZ(n).factor():
        p, r = int(p), int(r)
        T, a = matrix_at_prime(p)
        prev, cur = T ** 0, T  # (T_(p^i) is the i-th of these over a^i)
        for _ in range(r - 1):
            prev, cur = cur, T * cur if N % p == 0 else T * cur - p ** (k - 1) * a ** 2 * prev
        result = cur if result is None else result * cur
        den *= a ** r
    return result, den


def _hecke_on_qexp(a, n, k, N, prec):
    """The coefficients b_0, ..., b_(prec-1) of T_n f, f = sum a_j q^j:
    b_m is the sum of d^(k-1) a_(mn/d^2) over the d that divide m and n and
    are prime to N ([S] (3.6.1)).  Needs a_j for j <= (prec - 1) n."""
    if len(a) <= (prec - 1) * n:
        raise ValueError("precision too small: T_%d to q^%d needs a_0, ..., a_%d" % (n, prec - 1, (prec - 1) * n))
    terms = [(d, d ** (k - 1)) for d in _divisors(n) if _gcd(d, N) == 1]
    return [_Fr(sum(c * a[m * n // (d * d)] for d, c in terms if m % d == 0)) for m in range(prec)]


# ------------------------------------------------------------------ q-expansion bases (trivial character)
#
# The bases of M_k(Gamma0(N)), its cuspidal and Eisenstein subspaces and their
# new parts, as q-expansions over QQ, in Sage's convention: each part (cusp
# forms, Eisenstein series) in reduced echelon form, the cusp forms first.
# Built from plus modular symbols or from the engine's newform orbits
# (sagebrush.mf: each orbit's trace form): an orbit's span over QQ is a simple module over the Hecke algebra
# and its trace form is not 0, so the Hecke translates T_m of the trace form
# span it; old forms are f(q^d); the Eisenstein series are the E_k^(chi,
# chibar)(q^t), split into their components over QQ(chi).  Every part's rank
# is checked against the engine's dimension formula at a precision past the
# Sturm bound: a mismatch is an internal error, never a returned basis.

from fractions import Fraction as _Fr

_NONTRIVIAL = "spaces with a nontrivial character need the engine's forms over Q(chi); not yet"


def _divisors(n):
    ds = [1]
    for p, e in _factor(n):
        ds = [d * p ** i for d in ds for i in range(e + 1)]
    return sorted(ds)


def _gamma0_index(N):
    m = N
    for p, _ in _factor(N):
        m = m // p * (p + 1)
    return m


def _sturm_bound(N, k):
    """Sage's Sturm bound for M_k(Gamma0(N)): ceil(k m / 12) + 1, m the index
    of Gamma0(N) in SL(2, Z); forms are determined by their q-expansions to
    this precision."""
    return -(-k * _gamma0_index(N) // 12) + 1


_BERNOULLI = [_Fr(1)]


def _bernoulli(n):
    """B_n (B_1 = -1/2), by the recurrence sum_{j<=m} C(m+1, j) B_j = 0."""
    while len(_BERNOULLI) <= n:
        m = len(_BERNOULLI)
        s, c = _Fr(0), 1  # c = C(m+1, j)
        for j in range(m):
            s += c * _BERNOULLI[j]
            c = c * (m + 1 - j) // (j + 1)
        _BERNOULLI.append(-s / (m + 1))
    return _BERNOULLI[n]


def _subs_qd(v, d, prec):
    """f(q^d) to precision prec, from f's coefficients v."""
    out = [_Fr(0)] * prec
    for n in range(0, (prec - 1) // d + 1):
        out[n * d] = v[n]
    return out


_WORD_PRIME = (1 << 62) - 57


class _ModpEchelon:
    """Integer rows kept in echelon form modulo a word prime: a row that
    raises the rank modulo p is independent over QQ too."""

    def __init__(self):
        self.rows, self.piv = [], []

    def add(self, v):
        """Add a row; True if it raised the rank modulo p."""
        p = _WORD_PRIME
        v = [x % p for x in v]
        for r, c in zip(self.rows, self.piv):
            f = v[c]
            if f:
                v = [(a - f * b) % p for a, b in zip(v, r)]
        c = next((i for i, x in enumerate(v) if x), None)
        if c is None:
            return False
        inv = pow(v[c], -1, p)
        self.rows.append([x * inv % p for x in v])
        self.piv.append(c)
        return True


def _rref_exact(rows):
    """The reduced row echelon form over QQ of rows (the engine's exact
    elimination), without its zero rows."""
    if not rows:
        return []
    from _sagebrush_lib import linalg
    R, piv = linalg.rref(rows)
    return [[_Fr(x) for x in R[i]] for i in range(len(piv))]


# The primes the engine's cusp_hecke_matrix takes (its domain: below 2^30);
# for a larger prime factor of n, hecke_matrix takes the q-expansion route.
_CUSP_HECKE_PRIME_BELOW = 2 ** 30


def _solve_rows(B, V):
    """X with X B = V exactly (B: independent rows), so X[j] are the
    coordinates of V[j] in B; ValueError if a row of V is not in B's span."""
    d = len(B)
    if d == 0:
        if any(any(v) for v in V):
            raise ValueError("not in the span")
        return [[] for _ in V]
    from _sagebrush_lib import linalg
    s = len(B[0])
    aug = [[B[i][c] for i in range(d)] + [v[c] for v in V] for c in range(s)]
    R, piv = linalg.rref(aug)
    if list(piv) != list(range(d)):
        raise ValueError("not in the span")
    return [[_Fr(R[i][d + j]) for i in range(d)] for j in range(len(V))]


def _mf_engine_dims(N, k):
    return _dims(N, k) if k >= 2 else {"cusp": 0, "eisenstein": 0, "new": 0}


_NEWROWS = {}
# Where the new space is not all of the cusp space, the symbol route
# needs a Galois orbit of at least this dimension (measured crossover:
# about 5x faster at r = 12, even at r = 8, slower below).
_SYMBOL_ORBIT = 9


def _cusp_echelon(rows):
    """Admit the rational result and the engine's row-scaled inputs.
    Clearing a row's denominators multiplies it by their LCM, so its
    entries take at most the largest numerator's bits plus the LCM's.
    By the determinant expansion a minor uses at most the sum of the
    resulting row bounds plus log2(d!) bits. RREF entries are ratios
    of two such minors. The engine meters its own working storage.
    """
    if not rows:
        return []
    import _sage_modsym as ms
    from math import lcm
    ch = ms._charge()
    d, n = len(rows), len(rows[0])
    bits = d * d.bit_length()
    for r in rows:
        bits += max(abs(x.numerator).bit_length() for x in r)
        bits += lcm(*(x.denominator for x in r)).bit_length()
    ms._reserve(ch, 3*d*n, 2*bits)
    return _rref_exact(rows)


def _new_cusp_rows(M, k, prec):
    """Echelon basis over QQ of S_k^new(Gamma0(M)) to precision prec."""
    import _sage_modsym as ms
    key = (M, k)
    have = _NEWROWS.get(key)
    if have is not None and have[0] >= prec:
        ms._charge().take(sum(ms._row_bytes(r) for r in have[1]))
        return [r[:prec] for r in have[1]]
    dims = _mf_engine_dims(M, k)
    dim = dims["new"]
    if not dim:
        return []
    # Merel's sum grows quadratically with precision. For long tails in
    # higher weight (polynomial action per matrix), use the trace route.
    # A one-dimensional new space already has its normalized trace form.
    ch = ms._charge()
    data = None
    symbols = dim > 1 and (k == 2 or prec <= _sturm_bound(M, k) * dim)
    if symbols and dim != dims["cusp"] and _SYMBOL_ORBIT > 1:
        # With old forms, isolating the new symbols costs more than the
        # traces unless an orbit is large: the translates of its trace
        # form need about 1.25 r times the precision in traces.
        taken = ms._reserve(ch, 2 * dim * prec, k * prec.bit_length() + dim.bit_length())
        data = _mf.newforms(M, k, None, bound=prec)
        orbits = data["newforms"] if isinstance(data, dict) else data
        symbols = max(int(o["dim"]) for o in orbits) >= _SYMBOL_ORBIT
        if symbols:
            data = None
            ms._settle_bytes(ch, taken, 0)
    if symbols:
        start = ch.used
        rows = ms._symbol_basis(M, k, prec, dim, dim != dims["cusp"])
        # Only the result survives into the next divisor's computation.
        ms._settle_bytes(ch, ch.used - start, sum(ms._row_bytes(r) for r in rows) if rows else 0)
        if rows is not None:
            _NEWROWS[key] = (prec, rows)
            return rows
    # |a_n| <= tau(n) n^((k-1)/2) for each normalized eigenform.
    # Allow for all conjugates in the traces, and for their translates.
    if data is None:
        ms._reserve(ch, 2 * dim * prec, k * prec.bit_length() + dim.bit_length())
        data = _mf.newforms(M, k, None, bound=prec)
    orbits = data["newforms"] if isinstance(data, dict) else data
    if dim == 1:
        rows = [[_Fr(0)] + [_Fr(x) for x in orbits[0]["traces"][:prec-1]]]
        if len(rows[0]) != prec or rows[0][1] != 1:
            raise ArithmeticError("incomplete normalized newform")
        _NEWROWS[key] = (prec, rows)
        return rows
    # (the translates T_1, ..., T_m of an orbit of dimension r reached rank r
    # by m = 1.3 r at most on levels 23, 37, 389, weights 2 and 4; the bound
    # doubles when they don't)
    r_max = max(int(o["dim"]) for o in orbits)
    bound = (prec - 1) * (r_max + r_max // 4 + 8) + 1
    while True:
        ms._reserve(ch, 3 * dim * bound, 2*k*bound.bit_length() + dim.bit_length())
        data = _mf.newforms(M, k, None, bound=bound)
        orbits = data["newforms"] if isinstance(data, dict) else data
        rows, short = [], False
        for o in orbits:
            r = int(o["dim"])
            t = [0] + [int(x) for x in o["traces"]]
            ech = _ModpEchelon()
            m = got = 0
            while got < r:
                m += 1
                if (prec - 1) * m >= len(t):
                    short = True
                    break
                if m > 64 * r + 64:
                    raise RuntimeError("internal error: the Hecke translates of orbit %s of level %d weight %d stopped at rank %d of %d"
                                       % (o.get("letter"), M, k, got, r))
                v = _hecke_on_qexp(t, m, k, M, prec)
                if ech.add([int(x) for x in v]):
                    rows.append(v)
                    got += 1
            if short:
                break
        if not short:
            break
        bound *= 2
    rows = _cusp_echelon(rows)
    if len(rows) != dim:
        raise ArithmeticError("unexpected dimension of the new cusp forms")
    _NEWROWS[key] = (prec, rows)
    return rows


def _char_table(L):
    """The characters mod L: (gens, orders, exps), exps[x] = the exponents of x
    in the generators of (Z/L)^* (None when gcd(x, L) > 1)."""
    gens = _unit_gens(L) if L > 2 else []
    orders = [o for _, o in gens]
    exps = [None] * L
    exps[1 % L] = tuple(0 for _ in gens)
    todo = [1 % L]
    while todo:
        x = todo.pop()
        for i, (g, o) in enumerate(gens):
            y = x * g % L
            if exps[y] is None:
                e = list(exps[x])
                e[i] = (e[i] + 1) % o
                exps[y] = tuple(e)
                todo.append(y)
    return gens, orders, exps


def _primitive_orbit_reps(L):
    """One primitive character mod L per Galois orbit, as (m, j): its order m
    and j[x] (the exponent of zeta_m in chi(x); None when gcd(x, L) > 1)."""
    if L <= 2:
        return []
    gens, orders, exps = _char_table(L)
    lam = 1
    for o in orders:
        lam = _lcm(lam, o)

    def tuples(i):
        if i == len(orders):
            yield ()
            return
        for a in range(orders[i]):
            for rest in tuples(i + 1):
                yield (a,) + rest

    seen, reps = set(), []
    for a in tuples(0):
        if a in seen:
            continue
        m = 1
        for ai, o in zip(a, orders):
            m = _lcm(m, o // _gcd(ai, o))
        orbit = set()
        for u in range(1, m):
            if _gcd(u, m) == 1:
                orbit.add(tuple(u * ai % o for ai, o in zip(a, orders)))
        orbit.add(a)
        seen |= orbit
        if m == 1:
            continue
        # chi(x) = zeta_lam^(sum a_i e_i lam/o_i) = zeta_m^(that / (lam/m))
        j = [None] * L
        for x in range(L):
            e = exps[x]
            if e is not None:
                s = sum(ai * ei * (lam // o) for ai, ei, o in zip(a, e, orders)) % lam
                j[x] = s // (lam // m)
        # primitive: not trivial on {x = 1 mod L/p} for each prime p | L
        if all(any(j[x] and x % (L // p) == 1 % (L // p) for x in range(L) if j[x] is not None) for p, _ in _factor(L)):
            reps.append((m, j))
    return reps


def _eis_components(m, j, L, k, prec):
    """E_k^(chi, chibar) to precision prec, split over the power basis of
    QQ(zeta_m): the phi(m) series over QQ spanning its Galois conjugates.
    a_n = sum over d | n of chibar(d) chi(n/d) d^(k-1); a_0 = 0 (chi is not trivial)."""
    phi_poly = _cyclotomic(m)
    deg = len(phi_poly) - 1
    # zeta^e in the power basis: x^e mod Phi_m
    powers = []
    cur = [1] + [0] * (deg - 1)
    for e in range(m):
        powers.append(cur)
        nxt = [0] + cur[:-1]
        top = cur[-1]
        if top:
            nxt = [a - top * b for a, b in zip(nxt, phi_poly[:deg])]
        cur = nxt
    comps = [[_Fr(0)] * prec for _ in range(deg)]
    for n in range(1, prec):
        acc = [0] * deg
        for d in _divisors(n):
            a, b = j[d % L], j[(n // d) % L]
            if a is None or b is None:
                continue
            w = d ** (k - 1)
            vec = powers[(b - a) % m]
            for c in range(deg):
                acc[c] += w * vec[c]
        for c in range(deg):
            comps[c][n] = _Fr(acc[c])
    return comps


def _eis_rows(N, k, prec, new=False, individual=False):
    """A basis over QQ of E_k(Gamma0(N)) (new=True: its new part) to precision prec."""
    if k % 2 or k < 2:
        return []
    rows = []
    # the trivial pair
    if k >= 4:
        base = [-_bernoulli(k) / (2 * k)] + [_Fr(sum(d ** (k - 1) for d in _divisors(n))) for n in range(1, prec)]
        ts = [1] if new and N == 1 else ([] if new else _divisors(N))
        rows += [_subs_qd(base, t, prec) for t in ts]
    else:
        e2 = [_Fr(-1, 24)] + [_Fr(sum(_divisors(n))) for n in range(1, prec)]
        if new:
            ts = [N] if N > 1 and _factor(N) == [(N, 1)] else []
        else:
            ts = [t for t in _divisors(N) if t > 1]
        rows += [[a - t * b for a, b in zip(e2, _subs_qd(e2, t, prec))] for t in ts]
    if individual:
        from _sage_modforms import _individual_rows
        return _individual_rows(N, k, prec, new) + rows
    for L, m, j, ts in _eis_pairs(N, new):
        comps = _eis_components(m, j, L, k, prec)
        for t in ts:
            rows += [_subs_qd(c, t, prec) for c in comps]
    return rows


def _eis_pairs(N, new):
    # the pairs (chi, chibar), chi primitive mod L > 1, L^2 t | N
    for L in _divisors(N):
        if L < 3 or N % (L * L):
            continue
        ts = [1] if new else _divisors(N // (L * L))
        if new and L * L != N:
            continue
        for m, j in _primitive_orbit_reps(L):
            yield L, m, j, ts


def _part_dim(N, k, part):
    """The dimension of a part of M_k(Gamma0(N)), from the dimension formulas."""
    d = _mf_engine_dims(N, k)
    if part == "cusp":
        return d["cusp"]
    if part == "eis":
        return d["eisenstein"]
    if part == "cusp_new":
        return d["new"]
    return ModularForms(N, k)._new_eisenstein_dim() if k % 2 == 0 and k >= 2 else 0


_QBASIS = {}


def _qbasis(N, k, which, prec, new_at=1):
    """The reduced echelon basis (rows of coefficients a_0..a_(prec-1)) of a
    part of M_k(Gamma0(N)): which is "cusp", "eis", "cusp_new" or "eis_new".
    For "cusp", require newness at each prime dividing new_at."""
    if which.startswith("cusp:"):
        which, new_at = "cusp", int(which[5:])
    if which == "cusp" and new_at == N:
        which, new_at = "cusp_new", 1
    key = (N, k, which, new_at)
    have = _QBASIS.get(key)
    if have is not None and have[0] >= prec:
        import _sage_modsym as ms
        ms._charge().take(len(have[1]) * (prec+1) * ms._SLOT)
        return [r[:prec] for r in have[1]]
    work = max(prec, _sturm_bound(N, k) + 2)
    d = _mf_engine_dims(N, k)
    if which in ("cusp", "cusp_new"):
        import _sage_modsym as ms
        with ms._Charging(ms._Charge("The cuspidal q-expansion basis")) as ch:
            want = d["cusp"] if which == "cusp" else d["new"]
            ms._reserve(ch, want * (work+1), k * work.bit_length())
            if want == d["new"]:
                basis = _new_cusp_rows(N, k, work)
            else:
                rows = []
                for M in _divisors(N):
                    # A lift from level M is p-new exactly when M
                    # contains the entire p-part of N.
                    if _gcd(N // M, new_at) != 1:
                        continue
                    new = _new_cusp_rows(M, k, work)
                    for t in _divisors(N // M):
                        rows += [_subs_qd(v, t, work) for v in new]
                if new_at != 1:
                    want = len(rows)
                basis = _cusp_echelon(rows)
    elif which in ("eis", "eis_new"):
        import _sage_modsym as ms
        want = d["eisenstein"] if which == "eis" else _part_dim(N, k, which)
        # (the series, and the echelon form of all of them)
        ms._reserve(ms._Charge("The Eisenstein q-expansion basis"), 2 * want * (work+1), k * work.bit_length())
        basis = _rref_exact(_eis_rows(N, k, work, new=which == "eis_new"))
    else:
        raise ValueError(which)
    if want is not None and len(basis) != want:
        raise RuntimeError("internal error: the q-expansion basis of %s of weight %d level %d has rank %d, the dimension is %d"
                           % (which, k, N, len(basis), want))
    _QBASIS[key] = (work, basis)
    return [r[:prec] for r in basis]


class _Basis(list):
    """A basis: a list, which print() shows as Sage does, a bracketed column."""

    def __repr__(self):
        return "[" + ", ".join(repr(x) for x in self) + "]"

    def __str__(self):
        return "[\n" + ",\n".join(repr(x) for x in self) + "\n]"


class _FormBasis(_Basis):
    """Form bases print as a column even inside other objects; the prompt
    shows them as lists, as Sage does (sage_all._pretty_sequences)."""

    _display_as_list = True
    __repr__ = _Basis.__str__

    def __getitem__(self, i):
        # (a slice of a Sage Sequence is a Sequence)
        x = list.__getitem__(self, i)
        return _FormBasis(x) if isinstance(i, slice) else x


def _series(coeffs, prec):
    from sage_all import QQ, Rational
    from _sage_series import PowerSeriesRing, Series
    v = next((i for i, x in enumerate(coeffs[:prec]) if x), prec)
    # The rows already consist of reduced Fractions.
    return Series(PowerSeriesRing(QQ, "q"), v,
                  [Rational._from_coprime_ints(x.numerator, x.denominator) for x in coeffs[v:prec]], prec)


def _prec_arg(prec):
    from sage_all import ZZ
    prec = int(ZZ(prec))
    if prec < 0:
        raise ValueError("prec (= %d) must be nonnegative" % prec)
    return prec


def eisenstein_series_qexp(k, prec=10, K=None, var="q", normalization="linear"):
    """Eisenstein series, including the quasimodular series of weight two.

    EXAMPLES::

        sage: eisenstein_series_qexp(4, 4)
        1/240 + q + 9*q^2 + 28*q^3 + O(q^4)
        sage: eisenstein_series_qexp(6, 3, normalization='constant')
        1 - 504*q - 16632*q^2 + O(q^3)
    """
    import _sage_modforms as forms
    return forms._eisenstein_series_qexp(k, prec, K, var, normalization)


def qexp_eta(ps_ring, prec):
    """Euler's product without the leading q^(1/24), modulo q^prec."""
    import _sage_modforms as forms
    return forms._qexp_eta(ps_ring, prec)


class EtaGroup:
    """The group of weight-zero eta products on X_0(level).

    EXAMPLES::

        sage: EtaGroup(11).one()
        Eta product of level 11 : 1
    """
    def __init__(self, level):
        self._N = _level(level)

    def __repr__(self):
        return "Group of eta products on X_0(%d)" % self._N

    def __eq__(self, other):
        return isinstance(other, EtaGroup) and self._N == other._N

    def __contains__(self, x):
        from _sage_modforms import _EtaProduct
        return isinstance(x, _EtaProduct) and x._N == self._N

    def level(self):
        from sage_all import ZZ
        return ZZ(self._N)

    def one(self):
        from _sage_modforms import _EtaProduct
        return _EtaProduct(self._N, {})

    def __call__(self, data):
        from _sage_modforms import _EtaProduct
        if isinstance(data, _EtaProduct):
            if data._N == self._N:
                return data
            data = data._r  # of any level; the divisors are checked again
        elif not isinstance(data, dict):
            if data == 1:
                return self.one()
            raise TypeError("expected a dictionary of eta exponents")
        return _EtaProduct(self._N, data)


def EtaProduct(level, dic):
    """A weight-zero eta quotient defining a function on X_0(level).

    EXAMPLES::

        sage: EtaProduct(2, {1:24, 2:-24}).qexp(4)
        q^-1 - 24 + 276*q - 2048*q^2 + O(q^3)
    """
    return EtaGroup(level)(dic)


def eta_poly_relations(eta_elements, degree, labels=("x1", "x2"), verbose=False):
    """Relation of two eta functions, of degree below degree in each variable."""
    import _sage_modforms as forms
    return forms._eta_poly_relations(eta_elements, degree, labels, verbose)


def delta_qexp(prec=10, var="q", K=None):
    """The weight twelve discriminant q times the 24th power of Euler's product.

    EXAMPLES::

        sage: delta_qexp(5)
        q - 24*q^2 + 252*q^3 - 1472*q^4 + O(q^5)
    """
    import _sage_modforms as forms
    return forms._delta_qexp(prec, var, K)


def victor_miller_basis(k, prec=10, cusp_only=False, var="q"):
    """Level-one integral echelon basis, ordered by vanishing at infinity.

    EXAMPLES::

        sage: victor_miller_basis(12, 4)
        [1 + 196560*q^2 + 16773120*q^3 + O(q^4), q - 24*q^2 + 252*q^3 + O(q^4)]
    """
    import _sage_modforms as forms
    return forms._victor_miller_basis(k, prec, cusp_only, var)


def EisensteinForms(group=1, weight=2, base_ring=None):
    """The Eisenstein subspace of ModularForms(group, weight, base_ring).

    EXAMPLES::

        sage: EisensteinForms(11, 2).dimension()
        1
    """
    return ModularForms(group, weight, base_ring).eisenstein_subspace()


def _rational_scalar(c):
    """c as a Fraction if its type is exact and rational, else None: a real
    number is not a scalar of a space over QQ, whatever its value."""
    if isinstance(c, (int, _Fr)) or type(c).__name__ in ("Integer", "Rational"):
        return _qfrac(c)
    return None


class ModularFormElement:
    """An element of a space of modular forms: its coordinates in the
    space's basis; its q-expansion to any precision.

    EXAMPLES::

        sage: f = CuspForms(11, 2).0; f
        q - 2*q^2 - q^3 + 2*q^4 + q^5 + O(q^6)
        sage: f.q_expansion(8)
        q - 2*q^2 - q^3 + 2*q^4 + q^5 + 2*q^6 - 2*q^7 + O(q^8)
        sage: f[7], f.coefficients(5)
        (-2, [1, -2, -1, 2, 1])
        sage: M = ModularForms(11, 2); f == M(f), M(f).parent() == M
        (True, True)
        sage: f / 2, bool(f), bool(f - f)
        (1/2*q - q^2 - 1/2*q^3 + q^4 + 1/2*q^5 + O(q^6), True, False)
        sage: hash(f)  # sagebrush only
        Traceback (most recent call last):
        ...
        TypeError: unhashable type: 'ModularFormElement'
    """

    def __init__(self, parent, coords):
        self._P = parent
        self._c = [_Fr(x) for x in coords]

    def parent(self):
        """The space this form is an element of.

        EXAMPLES::

            sage: CuspForms(11, 2).0.parent()
            Cuspidal subspace of dimension 1 of Modular Forms space of dimension 2 for Congruence Subgroup Gamma0(11) of weight 2 over Rational Field
        """
        return self._P

    def level(self):
        """The level.

        EXAMPLES::

            sage: CuspForms(11, 2).0.level()
            11
        """
        return self._P.level()

    def weight(self):
        """The weight.

        EXAMPLES::

            sage: CuspForms(11, 2).0.weight()
            2
        """
        return self._P.weight()

    def _coeffs(self, prec):
        rows = self._P._qrows(prec)
        out = [_Fr(0)] * prec
        for c, r in zip(self._c, rows):
            if c:
                for i in range(prec):
                    out[i] += c * r[i]
        return out

    def q_expansion(self, prec=None):
        """The q-expansion to precision prec (6 by default): a power series over QQ.

        EXAMPLES::

            sage: ModularForms(11, 2).basis()[1].q_expansion(4)
            1 + 12/5*q + 36/5*q^2 + 48/5*q^3 + O(q^4)
        """
        prec = 6 if prec is None else _prec_arg(prec)
        return _series(self._coeffs(prec), prec)

    qexp = q_expansion

    def __getitem__(self, n):
        """a_n; a slice omits trailing zeros, as Sage's."""
        if isinstance(n, slice):
            from _sage_modforms import _form_slice
            return _form_slice(self, n)
        return self.coefficients([n])[0]

    def coefficient(self, n):
        """The coefficient of q^n, including the constant term."""
        from sage_all import ZZ
        return self.coefficients([ZZ(n)])[0]

    def coefficients(self, X):
        """The coefficients a_1, ..., a_X (X an integer), or a_n for n in X (a list).

        EXAMPLES::

            sage: CuspForms(37, 2).basis()[1].coefficients(6)
            [0, 1, 2, -2, 1, -3]
        """
        import _sage_modforms as forms
        return forms._coefficients(self, X)

    def is_cuspidal(self):
        """Whether the form is a cusp form.

        EXAMPLES::

            sage: [f.is_cuspidal() for f in ModularForms(11, 2).basis()]
            [True, False]
        """
        return self._P._cusp_part(self._c)

    def _common(self, other):
        if not isinstance(other, ModularFormElement):
            # (0 is the zero form, so that sum() works, as in Sage)
            if _rational_scalar(other) != 0:
                raise TypeError("unsupported operand: a modular form and %r" % (other,))
            return self._P, self._c, [0] * len(self._c)
        if other._P is self._P or other._P == self._P:
            return self._P, self._c, other._c
        A = self._P.ambient() if not self._P.is_ambient() else self._P
        if (A.level(), A.weight()) != (other.level(), other.weight()):
            raise TypeError("the forms are in different spaces: %s and %s" % (self._P, other._P))
        return A, A._coords_of(self._coeffs), A._coords_of(other._coeffs)

    def __add__(self, other):
        P, a, b = self._common(other)
        return ModularFormElement(P, [x + y for x, y in zip(a, b)])

    __radd__ = __add__

    def __sub__(self, other):
        P, a, b = self._common(other)
        return ModularFormElement(P, [x - y for x, y in zip(a, b)])

    def __rsub__(self, other):
        return -self + other

    def __neg__(self):
        return ModularFormElement(self._P, [-x for x in self._c])

    def __mul__(self, c):
        if isinstance(c, ModularFormElement):
            raise NotImplementedError("products of modular forms: not yet")
        c = _rational_scalar(c)
        return NotImplemented if c is None else ModularFormElement(self._P, [c * x for x in self._c])

    __rmul__ = __mul__

    def __truediv__(self, c):
        c = _rational_scalar(c)
        if c is None:
            return NotImplemented
        if not c:
            raise ZeroDivisionError("rational division by zero")
        return ModularFormElement(self._P, [x / c for x in self._c])

    def __bool__(self):
        return any(self._c)

    def __eq__(self, other):
        if isinstance(other, Newform):
            # (equal forms: Newforms(11)[0] == CuspForms(11).0, both ways. As
            # for two forms, those of different levels are not equal, or
            # equality would not be transitive; and as Sage, never for a form
            # on Gamma1(N) or with a character)
            A = self._P._amb()
            if (not self or A._gamma1 or A._chi is not None or other._o._chi is not None
                    or (other.level(), other.weight()) != (A._N, A._k)):
                return False
            try:
                other = A(other)
            except (TypeError, ValueError):
                return False
        if not isinstance(other, ModularFormElement):
            if _rational_scalar(other) == 0:
                return not self
            return NotImplemented
        if self._P._amb()._key() != other._P._amb()._key():
            return False
        if not self or not other:
            return not self and not other  # (no basis is needed)
        try:
            P, a, b = self._common(other)
        except TypeError:
            return False
        return a == b

    # (unhashable, as Sage's own modular forms are: equality compares forms
    # across their spaces, f == M(f), so a hash of the coordinates in one
    # space would differ between equal forms)
    __hash__ = None

    def __repr__(self):
        if not any(self._c):
            return "0"
        return repr(self.q_expansion(6))


class _QSpace:
    """What every space of modular forms (the ambient space and its
    subspaces) has: its basis as q-expansions, Hecke matrices, the Sturm
    bound.  Subclasses give _parts(): which parts of the space, in order
    ("cusp", "eis", "cusp_new", "eis_new"), each in reduced echelon form."""

    def _amb(self):
        return self if self.is_ambient() else self._A

    def _check_trivial(self):
        A = self._amb()
        if A._F is not None:
            raise NotImplementedError("modular forms over %r: only dimensions and bounds" % (A._F,))
        if A._gamma1:
            raise NotImplementedError("bases of modular forms for Gamma1")
        if A._chi is not None and not A._chi.is_trivial():
            raise NotImplementedError(_NONTRIVIAL)

    def _qrows(self, prec):
        self._check_trivial()
        A = self._amb()
        rows = []
        for part in self._parts():
            rows += _qbasis(A._N, A._k, part, prec)
        return rows

    def _common_sturm_bound(self, M):
        if not isinstance(M, _QSpace):
            raise NotImplementedError("the Sturm bound of a space and %r" % (M,))
        A, B = self._amb(), M._amb()
        if A._key() == B._key():
            return self.sturm_bound()
        if A._k != B._k or any(S._gamma1 or S._chi is not None for S in (A, B)):
            raise NotImplementedError("one Sturm bound for spaces of different weights or characters")
        return _sturm_bound(_lcm(A._N, B._N), A._k)

    def _coords_of(self, coeffs):
        """The coordinates in this space's basis of the form whose q-expansion
        coefficients coeffs(prec) gives (ValueError if it is not in the space)."""
        prec = self.sturm_bound() + 2
        rows, v = self._qrows(prec), coeffs(prec)  # (an error here is not about membership)
        try:
            return _solve_rows(rows, [v])[0]
        except ValueError:
            raise ValueError("the form is not in %s" % self)

    def _part_dims(self):
        A = self._amb()
        d = A._dims()
        dims = {"cusp": lambda: d["cusp"], "eis": lambda: d["eisenstein"],
                # (of the space's own character)
                "cusp_new": lambda: d["new"], "eis_new": A._new_eisenstein_dim}
        return [(p, dims[p]() if p in dims else self.dimension()) for p in self._parts()]

    def _cusp_part(self, coords):
        i = 0
        for part, n in self._part_dims():
            if part.startswith("eis") and any(coords[i:i + n]):
                return False
            i += n
        return True

    def basis(self):
        """The basis: the cusp forms, then the Eisenstein series, each part in
        reduced echelon form over QQ (as Sage).

        EXAMPLES::

            sage: CuspForms(11, 2).basis()
            [q - 2*q^2 - q^3 + 2*q^4 + q^5 + O(q^6)]
            sage: CuspForms(37, 2).basis()
            [q + q^3 - 2*q^4 + O(q^6), q^2 + 2*q^3 - 2*q^4 + q^5 + O(q^6)]
            sage: print(ModularForms(11, 2).basis())
            [
            q - 2*q^2 - q^3 + 2*q^4 + q^5 + O(q^6),
            1 + 12/5*q + 36/5*q^2 + 48/5*q^3 + 84/5*q^4 + 72/5*q^5 + O(q^6)
            ]
            sage: [f.is_cuspidal() for f in ModularForms(37, 2).basis()]
            [True, True, False]
            sage: CuspForms(11, 3).basis(), ModularForms(11, 1).dimension()
            ([], 0)
            sage: CuspForms(DirichletGroup(13).0^2, 2).basis()  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: spaces with a nontrivial character need the engine's forms over Q(chi); not yet
        """
        # These are coordinate vectors. Only expanding an element needs
        # the actual q-series, at the precision requested there.
        self._check_trivial()
        n = self.dimension()
        if n:
            import _sage_modsym as ms
            ms._reserve(ms._charge(), n*(n+1), 1)
        return _FormBasis(ModularFormElement(self, [1 if j == i else 0 for j in range(n)]) for i in range(n))

    def gens(self):
        """The basis, as a tuple.

        EXAMPLES::

            sage: CuspForms(1, 12).gens()
            (q - 24*q^2 + 252*q^3 - 1472*q^4 + 4830*q^5 + O(q^6),)
        """
        return tuple(self.basis())

    def gen(self, i=0):
        """The i-th basis element (S.0 is S.gen(0)).

        EXAMPLES::

            sage: CuspForms(23, 2).gen(1)
            q^2 - 2*q^3 - q^4 + 2*q^5 + O(q^6)
        """
        from sage_all import ZZ
        b = self.basis()
        if i is None:  # (ZZ(None) is 0)
            raise TypeError("a generator's index must be an integer, not None")
        i = int(ZZ(i))  # (from the end if negative, as Sage's)
        if not -len(b) <= i < len(b):
            raise ValueError("generator %d not defined" % i)
        return b[i]

    def ngens(self):
        """The number of basis elements (the dimension).

        EXAMPLES::

            sage: ModularForms(37, 2).ngens()
            3
        """
        return self.dimension()

    def eisenstein_series(self):
        """The individual Eisenstein series before row reduction.

        EXAMPLES::

            sage: ModularForms(5, 4).eisenstein_series()[1].qexp(7)
            1/240 + q^5 + O(q^7)
        """
        import _sage_modforms as forms
        return forms._eisenstein_series(self)

    def q_expansion_basis(self, prec=None):
        """The q-expansions of the basis to precision prec.  By default, 6 or
        a little past the dimension d if that is more, d + d//5 + 3, and as
        many times d more as it takes to pass the last pivot, so that the
        series are independent: the precision Sage gives for a new space.
        (Sage's default grows as its cached basis does, after
        q_expansion_basis(20) for example; Sagebrush's depends only on the
        space.)

        EXAMPLES::

            sage: S = CuspForms(11); S.q_expansion_basis(9)[0].prec(), S.q_expansion_basis()[0].prec()  # sagebrush only
            (9, 6)
            sage: [ModularForms(N, k).q_expansion_basis()[0].prec() for N, k in [(1, 12), (4, 6), (6, 4), (15, 4)]]
            [6, 7, 9, 12]
            sage: EisensteinForms(42).q_expansion_basis()[0].prec(), ModularForms(66).q_expansion_basis()[0].prec()
            (18, 38)
            sage: print(CuspForms(37, 2).q_expansion_basis(10))
            [
            q + q^3 - 2*q^4 - q^7 - 2*q^9 + O(q^10),
            q^2 + 2*q^3 - 2*q^4 + q^5 - 3*q^6 - 4*q^9 + O(q^10)
            ]
            sage: CuspForms(11, 2).q_expansion_basis(1)
            [O(q^1)]
        """
        if prec is None:
            d = self.dimension()
            prec = max(6, d + d // 5 + 3)
            if d:
                rows = self._qrows(self.sturm_bound() + 2)
                last = max(next(i for i, x in enumerate(r) if x) for r in rows)
                prec += -(-max(0, last + 1 - prec) // d) * d
        prec = _prec_arg(prec)
        return _FormBasis(_series(r, prec) for r in self._qrows(max(prec, 1)))

    def sturm_bound(self, M=None):
        """Sage's Sturm bound: forms in the space are determined by their
        q-expansions to this precision.

        With a second space M of the same weight, both with trivial
        character: a form of either space and one of the other that agree to
        this precision are equal.  It is the bound at the least common
        multiple of the levels, which can be far more than either space's
        own.  Sage 10.10 has no answer with M.

        EXAMPLES::

            sage: CuspForms(11, 2).sturm_bound(), CuspForms(37, 2).sturm_bound(), ModularForms(1, 12).sturm_bound()
            (3, 8, 2)
            sage: CuspForms(11).sturm_bound(CuspForms(11)), CuspForms(11).sturm_bound(CuspForms(23))  # sagebrush only
            (3, 49)
        """
        if M is not None:
            return self._common_sturm_bound(M)
        A = self._amb()
        b = -(-A._k * A._gamma1.index() // 12) + 1 if A._gamma1 else _sturm_bound(A._N, A._k)
        return b

    def hecke_bound(self):
        """Sage's hecke_bound, its value and not a proven bound.

        With Eisenstein series in the space it is the Sturm bound of
        Gamma0(N) + 2 e + 4, e the dimension of E_k(Gamma0(N)), whatever the
        character; without, the space's Sturm bound.  The T_n up to it need
        not generate the Hecke algebra of a space with Eisenstein series: on
        M_4(Gamma0(17)) it is 15, and U_17 separates two Eisenstein series on
        which every T_n with n <= 15 is the same scalar.

        EXAMPLES::

            sage: ModularForms(11, 2).hecke_bound(), CuspForms(11, 2).hecke_bound()
            (9, 3)
            sage: ModularForms(DirichletGroup(4).0, 3).hecke_bound(), ModularForms(DirichletGroup(8).1, 3).hecke_bound()
            (7, 3)
        """
        import _sage_modforms as forms
        return forms._hecke_bound(self)

    def hecke_matrix(self, n):
        """The matrix of T_n on the basis: its rows are the images of the
        basis elements.  It is immutable, as in Sage.

        EXAMPLES::

            sage: CuspForms(43).hecke_matrix(2)
            [   0    2   -2]
            [   1 -1/2 -3/2]
            [   0 -1/2 -3/2]
            sage: H = ModularForms(43).hecke_matrix(6); H.charpoly().factor()
            (x - 12) * (x - 4) * (x + 2)^2
            sage: H == ModularForms(43).hecke_matrix(2) * ModularForms(43).hecke_matrix(3), H.is_immutable()
            (True, True)
            sage: CuspForms(43).hecke_matrix(0)
            Traceback (most recent call last):
            ...
            IndexError: n must be positive.
            sage: CuspForms(1, 1).hecke_matrix(4), CuspForms(1, 1).hecke_polynomial(4)
            ([], 1)
            sage: CuspForms(11, 1).hecke_polynomial(4)  # sagebrush only
            1

        A fraction is refused (Sage 10.10 truncates it: T_2 here)::

            sage: CuspForms(11).hecke_matrix(5/2)  # sagebrush only
            Traceback (most recent call last):
            ...
            TypeError: no conversion of this rational to integer
        """
        from sage_all import QQ, ZZ, identity_matrix, matrix
        n = _hecke_index(n)
        self._check_trivial()
        A, parts = self._amb(), self._parts()
        if n == 1 or not self.dimension():
            M = identity_matrix(QQ, self.dimension())
        elif parts in (["cusp"], ["cusp_new"]) and all(int(p) < _CUSP_HECKE_PRIME_BELOW for p, _ in ZZ(n).factor()):
            def at_prime(p):
                h = _mf.cusp_hecke_matrix(A._N, A._k, p, self.sturm_bound() + 1, new_only=parts == ["cusp_new"])
                return matrix(ZZ, h["dim"], h["dim"], [x for row in h["matrix"] for x in row]), int(h["den"])
            M, den = _compose_hecke(n, A._k, A._N, at_prime)
            M = M.change_ring(QQ) / den
        else:
            M = self._hecke_matrix_qexp(n)
        M.set_immutable()
        return M

    def _hecke_matrix_qexp(self, n):
        """T_n's matrix from the basis's q-expansions.  Two forms of weight k
        on Gamma0(N) that agree to the Sturm bound are equal ([S] Corollary
        9.20), so coordinates found and checked to that precision are proven."""
        from sage_all import QQ, matrix
        A, prec = self._amb(), self.sturm_bound() + 1
        forms = self._qrows((prec - 1) * n + 1)
        images = [_hecke_on_qexp(f, n, A._k, A._N, prec) for f in forms]
        try:
            rows = _solve_rows([f[:prec] for f in forms], images)
        except ValueError:
            raise RuntimeError("internal error: T_%d does not preserve %s" % (n, self))
        return matrix(QQ, len(rows), len(rows), [QQ(x) for row in rows for x in row])

    hecke_operator = T = ModularSymbols.hecke_operator

    def hecke_polynomial(self, n, var="x"):
        """The characteristic polynomial of T_n.

        EXAMPLES::

            sage: CuspForms(43).hecke_polynomial(2), ModularForms(43).hecke_polynomial(4, 't').factor()
            (x^3 + 2*x^2 - 2*x - 4, (t - 7) * (t - 2) * t^2)
        """
        return self.hecke_operator(n).matrix().charpoly(var)

    def group(self):
        """The congruence subgroup of the forms.

        EXAMPLES::

            sage: CuspForms(11, 2).group(), ModularForms(1, 12).group()
            (Congruence Subgroup Gamma0(11), Modular Group SL(2,Z))
        """
        A = self._amb()
        return A._gamma1 or (Gamma1(A._N) if A._chi is not None else Gamma0(A._N))

    def base_ring(self):
        """The base ring (the rational field, for Gamma0(N)).

        EXAMPLES::

            sage: CuspForms(11, 2).base_ring()
            Rational Field
        """
        return self._amb().base_ring()

    def is_cuspidal(self):
        """Whether the space consists of cusp forms.

        EXAMPLES::

            sage: CuspForms(11, 2).is_cuspidal(), ModularForms(11, 2).is_cuspidal()
            (True, False)
        """
        return all(n == 0 for p, n in self._part_dims() if p.startswith("eis"))

    def is_eisenstein(self):
        """Whether the space consists of Eisenstein series.

        EXAMPLES::

            sage: ModularForms(11, 2).eisenstein_subspace().is_eisenstein(), CuspForms(11, 2).is_eisenstein()
            (True, False)
        """
        return all(n == 0 for p, n in self._part_dims() if p.startswith("cusp"))

    def _content(self):
        """Which forms the space holds, the same for equal subspaces of one
        ambient space.  Parts are nested (new in p-new in all), so equal
        dimensions decide, but between p-new and q-new subspaces."""
        A = self._amb()
        d = A._dims()
        out = []
        for part, n in self._part_dims():
            if n == 0:
                continue
            kind = part.split("_")[0].split(":")[0]
            if n == d["cusp" if kind == "cusp" else "eisenstein"]:
                part = kind
            elif kind == "cusp" and n == d.get("new"):
                part = "cusp_new"
            elif ":" in part:
                from _sage_modforms import _p_new_levels
                part = tuple(M for M, _ in _p_new_levels(A._N, A._k, int(part[5:]), A._chi))
            out.append(part)
        return out

    def __eq__(self, other):
        # (spaces made apart are equal when their level, character, weight
        # and coefficient field are, and subspaces when they hold the same
        # forms: CuspForms(11) == CuspForms(11).new_subspace())
        if not isinstance(other, _QSpace) or self._amb()._key() != other._amb()._key():
            return False
        return self._parts() == other._parts() or self._content() == other._content()

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        # (of the ambient space: a subspace can equal it)
        return hash(("ModularForms",) + self._amb()._key())

    def __call__(self, x):
        """A form of the space (from a form in it, or 0).

        EXAMPLES::

            sage: S = CuspForms(37, 2); S(0)
            0
            sage: M = ModularForms(37, 2); S(M.basis()[1]) == S.1
            True
            sage: f = Newforms(37, 2, names='a')[1]; S(f), f in S, M.gen(2) in S
            (q + q^3 - 2*q^4 + O(q^6), True, False)
            sage: g = CuspForms(11, 2).0; CuspForms(22, 2)(g), g in CuspForms(22, 2)
            (q - 2*q^2 - q^3 + 2*q^4 + q^5 + O(q^6), False)
        """
        if isinstance(x, Newform):
            if x._o.dimension() > 1 or x._o._chi is not None:
                raise TypeError("%s does not have rational coefficients and trivial character" % x)
            return self._from_form(x, x._rational_coeffs)
        if isinstance(x, ModularFormElement):
            return self._from_form(x, x._coeffs)
        if type(x).__name__ == "Series" and x._prec is not None and x._prec < self.sturm_bound():
            # (O(q) equals 0, but does not determine a form)
            raise TypeError("q-expansion needed to at least precision %d" % self.sturm_bound())
        if not isinstance(x, (list, tuple)) and x == 0:
            return ModularFormElement(self, [0] * self.dimension())
        raise TypeError("cannot make an element of %s from %r (linear_combination_of_basis takes coordinates)" % (self, x))

    def _from_form(self, x, coeffs):
        """The form x of any level as an element of this space.  Forms of
        weight k on Gamma0(M) and Gamma0(N) are equal when they agree to the
        Sturm bound of Gamma0(lcm(M, N)), a level both
        have; nonzero forms of two weights are never equal."""
        if x.weight() != self.weight():
            if isinstance(x, ModularFormElement) and not x:
                return ModularFormElement(self, [0] * self.dimension())
            raise ValueError("the form is not in %s" % self)
        f = ModularFormElement(self, self._coords_of(coeffs))
        L = _lcm(x.level(), self.level())
        if L != self.level():
            prec = _sturm_bound(L, self.weight()) + 2
            if f._coeffs(prec) != [_Fr(c) for c in coeffs(prec)]:
                raise ValueError("the form is not in %s" % self)
        return f

    def __contains__(self, x):
        # (as Sage: a form of another level is not in the space, though the
        # space may hold an equal one, CuspForms(22)(CuspForms(11).0))
        if isinstance(x, (ModularFormElement, Newform)) and (x.level(), x.weight()) != (self.level(), self.weight()):
            return False
        try:
            self(x)
        except (TypeError, ValueError):
            return False
        return True

    def linear_combination_of_basis(self, v):
        """The form sum v[i] * basis()[i].

        EXAMPLES::

            sage: CuspForms(37, 2).linear_combination_of_basis([1, 1])
            q + q^2 + 3*q^3 - 4*q^4 + q^5 + O(q^6)
            sage: CuspForms(37, 2).linear_combination_of_basis([0.1, 0.5])[1]
            1/10
        """
        v = [_coordinate(c) for c in v]
        if len(v) != self.dimension():
            raise ValueError("%d coordinates for a space of dimension %d" % (len(v), self.dimension()))
        F = self._amb()._F
        if F is not None:
            # (the coordinates are in F: 5 is 0 over GF(5))
            if any(F(c) for c in v):
                self._check_trivial()
            v = [0] * len(v)
        return ModularFormElement(self, [_qfrac(c) for c in v])


class ModularForms(_QSpace):
    """M_k(Gamma_0(N), chi); its dimension and cuspidal and new subspaces.

    EXAMPLES::

        sage: M = ModularForms(1, 12); M
        Modular Forms space of dimension 2 for Modular Group SL(2,Z) of weight 12 over Rational Field
        sage: M.dimension()
        2
        sage: ModularForms(11, 2)
        Modular Forms space of dimension 2 for Congruence Subgroup Gamma0(11) of weight 2 over Rational Field

    Over a finite field, dimensions and bounds only::

        sage: ModularForms(11, 2, base_ring=GF(5))
        Modular Forms space of dimension 2 for Congruence Subgroup Gamma0(11) of weight 2 over Finite Field of size 5
        sage: ModularForms(11, 2, base_ring=GF(5)).basis()  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: modular forms over Finite Field of size 5: only dimensions and bounds
    """

    _F = None  # a finite coefficient field, else the character's

    def __init__(self, group=1, weight=2, base_ring=None):
        from sage_all import ZZ
        self._gamma1 = group if isinstance(group, _Gamma1) else None
        self._N, self._chi = (group.level(), None) if self._gamma1 else _group_and_char(group)
        self._k = int(ZZ(weight))  # (as Sage: 4.0 and '4' are 4, 4.5 is refused)
        if self._k < 1:
            raise NotImplementedError("weight must be at least 1")
        if base_ring is not None and self._chi is None and _is_finite_field(base_ring):
            self._F = base_ring
        else:
            _check_base_ring(base_ring, self._chi)
        self._d = None

    def _dims(self):
        if self._d is None:
            if self._gamma1:
                cusp = self._gamma1.dimension_cusp_forms(self._k)
                if self._k == 1:
                    # Half the regular cusps (one irregular cusp at level 4).
                    eis = self._gamma1.ncusps() // 2
                elif self._N <= 4:
                    from _sage_dirichlet import DirichletGroup
                    eis = sum(_dims(self._N, self._k, c)["eisenstein"] for c in DirichletGroup(self._N))
                else:
                    eis = self._gamma1.ncusps() - (self._k == 2)
                self._d = {"cusp": cusp, "eisenstein": eis}
            else:
                self._d = _dims(self._N, self._k, self._chi)
        return self._d

    def _parts(self):
        return ["cusp", "eis"]

    def is_ambient(self):
        """Whether the space is an ambient space (True).

        EXAMPLES::

            sage: ModularForms(11, 2).is_ambient(), CuspForms(11, 2).is_ambient()
            (True, False)
        """
        return True

    def ambient(self):
        """The ambient space: the space itself.

        EXAMPLES::

            sage: M = ModularForms(11, 2); M.ambient() is M
            True
        """
        return self

    def level(self):
        """The level.

        EXAMPLES::

            sage: ModularForms(11, 2).level()
            11
        """
        return self._N

    def weight(self):
        """The weight.

        EXAMPLES::

            sage: ModularForms(11, 2).weight()
            2
        """
        return self._k

    def character(self):
        """The character (the trivial character for Gamma0(N)).

        EXAMPLES::

            sage: ModularForms(11, 2).character()
            Dirichlet character modulo 11 of conductor 1 mapping 2 |--> 1
            sage: ModularForms(DirichletGroup(5).gen()^2, 2).character().parent()
            Group of Dirichlet characters modulo 5 with values in Rational Field
        """
        if self._gamma1:
            return None
        return _space_character(self._chi) or _trivial_character(self._N)

    def dimension(self):
        """The dimension of the space.

        EXAMPLES::

            sage: ModularForms(1, 12).dimension()
            2
            sage: ModularForms(37, 2).dimension()
            3
        """
        d = self._dims()
        return d["cusp"] + d["eisenstein"]

    degree = dimension

    def cuspidal_subspace(self):
        """The subspace of cusp forms.

        EXAMPLES::

            sage: ModularForms(37, 2).cuspidal_subspace()
            Cuspidal subspace of dimension 2 of Modular Forms space of dimension 3 for Congruence Subgroup Gamma0(37) of weight 2 over Rational Field
        """
        return _Subspace(self, "Cuspidal subspace", self._dims()["cusp"])

    def eisenstein_subspace(self):
        """The Eisenstein subspace.

        EXAMPLES::

            sage: ModularForms(37, 2).eisenstein_subspace()
            Eisenstein subspace of dimension 1 of Modular Forms space of dimension 3 for Congruence Subgroup Gamma0(37) of weight 2 over Rational Field

        A sum with a cusp form is in the whole space (Sage has a TypeError)::

            sage: M = ModularForms(11); (CuspForms(11).0 + M.eisenstein_subspace().gen(0)).parent() == M  # sagebrush only
            True
        """
        return _Subspace(self, "Eisenstein subspace", self._dims()["eisenstein"])

    def new_subspace(self, p=None):
        """The new subspace.

        EXAMPLES::

            sage: ModularForms(DirichletGroup(3).0, 3).new_subspace().dimension()
            2
            sage: ModularForms(22, 2).new_subspace()
            Modular Forms subspace of dimension 0 of Modular Forms space of dimension 5 for Congruence Subgroup Gamma0(22) of weight 2 over Rational Field
            sage: ModularForms(11, 2).new_subspace().dimension(), ModularForms(25, 4).new_subspace().dimension()
            (2, 6)

        At level one there are no lower levels, so every form is new (Sage
        10.10 refuses it)::

            sage: M = ModularForms(1, 24); M.new_subspace() == M, CuspForms(1, 24).new_subspace().dimension()  # sagebrush only
            (True, 2)
        """
        self._check_new()
        if p is not None:
            raise NotImplementedError("p-new subspaces of spaces with Eisenstein series")
        # the new cusp forms and the new Eisenstein series (the cusp forms'
        # dimension alone was used: ModularForms(11, 2) gave 1, the second
        # review's R2-MOD-F2)
        return _Subspace(self, "Modular Forms subspace", self._dims()["new"] + self._new_eisenstein_dim())

    def _check_new(self):
        if self._gamma1:
            raise NotImplementedError("newforms and new subspaces for Gamma1")
        if self._F is not None:
            raise NotImplementedError("newforms and new subspaces over %r" % (self._F,))

    def _new_eisenstein_dim(self):
        from _sage_modforms import _new_eisenstein_dim
        return _new_eisenstein_dim(self._N, self._k, self._chi)

    def newforms(self, names=None):
        """Normalized cuspidal newforms.

        EXAMPLES::

            sage: ModularForms(37, 2).newforms('a')
            [q - 2*q^2 - 3*q^3 + 2*q^4 - 2*q^5 + O(q^6), q + q^3 - 2*q^4 + O(q^6)]
        """
        if self._F is not None:
            raise ValueError("Space cannot be defined over %r" % (self._F,))
        self._check_new()
        return Newforms(self._chi or self._N, self._k, names=names)

    def newform_orbits(self, prec=100):
        """The Galois orbits of newforms in the space (Sagebrush).

        EXAMPLES::

            sage: ModularForms(37, 2).newform_orbits()  # sagebrush only
            [37.2.a.a (dimension 1): q - 2*q^2 - 3*q^3 + 2*q^4 - 2*q^5 + O(q^6), 37.2.a.b (dimension 1): q + q^3 - 2*q^4 + O(q^6)]
        """
        self._check_new()
        return newform_orbits(self._chi or self._N, self._k, prec)

    def base_ring(self):
        """The base ring: QQ, or a cyclotomic field for a character.

        EXAMPLES::

            sage: ModularForms(11, 2).base_ring() is QQ
            True
        """
        if self._chi is not None and self._chi.parent()._finite:
            raise NotImplementedError("modular forms with a character over a finite field")
        return self._F if self._F is not None else _character_ring(self._chi)

    def _key(self):
        # (the coefficient ring too: equal characters with values in different fields give distinct spaces)
        return (self._N, _char_key(self._chi), self._k, self._gamma1, _ring_key(self.base_ring()))

    def _ambient_repr(self):
        if self._chi is None:
            return "Modular Forms space of dimension %d for %s of weight %d over %s" % (
                self.dimension(), self.group(), self._k, self.base_ring())
        vals = _char_part(self._chi)
        return "Modular Forms space of dimension %d, character [%s] and weight %d over %s" % (
            self.dimension(), ", ".join(vals), self._k, self.base_ring())

    def __repr__(self):
        return self._ambient_repr()


class _Subspace(_QSpace):
    _new_at = None  # p, for the p-new subspace

    def __init__(self, ambient, kind, dim, part=None, new_at=None):
        self._A = ambient
        self._new_at = new_at
        self._kind = kind
        self._dim = dim
        # which part a new subspace lies in (printed as Sage prints it)
        self._part = part or kind

    def dimension(self):
        """The dimension of the subspace.

        EXAMPLES::

            sage: ModularForms(37, 2).cuspidal_subspace().dimension()
            2
        """
        return self._dim

    def _parts(self):
        if self._new_at is not None:
            return ["cusp:%d" % self._new_at]
        if self._kind == "Modular Forms subspace":  # (a new subspace)
            return {"Cuspidal subspace": ["cusp_new"], "Eisenstein subspace": ["eis_new"]}.get(self._part, ["cusp_new", "eis_new"])
        return {"Cuspidal subspace": ["cusp"], "Eisenstein subspace": ["eis"]}[self._part]

    def is_ambient(self):
        """Whether the space is an ambient space (False for a subspace).

        EXAMPLES::

            sage: ModularForms(37, 2).cuspidal_subspace().is_ambient()
            False
        """
        return False

    def level(self):
        """The level.

        EXAMPLES::

            sage: CuspForms(37, 2).level()
            37
        """
        return self._A.level()

    def weight(self):
        """The weight.

        EXAMPLES::

            sage: CuspForms(37, 4).weight()
            4
        """
        return self._A.weight()

    def character(self):
        """The character (the trivial character for Gamma0(N)).

        EXAMPLES::

            sage: CuspForms(11, 2).character()
            Dirichlet character modulo 11 of conductor 1 mapping 2 |--> 1
        """
        return self._A.character()

    def ambient(self):
        """The ambient space of modular forms.

        EXAMPLES::

            sage: ModularForms(37, 2).cuspidal_subspace().ambient()  # sagebrush only
            Modular Forms space of dimension 3 for Congruence Subgroup Gamma0(37) of weight 2 over Rational Field
        """
        return self._A

    def new_subspace(self, p=None):
        """The new subspace; with a prime p dividing the level N, the p-new
        cusp forms: those orthogonal to every form from level N/p.

        EXAMPLES::

            sage: CuspForms(22, 2).new_subspace().dimension()
            0
            sage: S = CuspForms(66, 2); [S.new_subspace(p).dimension() for p in (2, 3, 11)]
            [3, 5, 9]
            sage: S.new_subspace(2).basis()
            [q + q^4 + q^5 + O(q^6), q^2 - 2*q^5 + O(q^6), q^3 - 3*q^5 + O(q^6)]
            sage: S.new_subspace(5)
            Traceback (most recent call last):
            ...
            ValueError: p must divide the level
            sage: ModularForms(37, 2).eisenstein_subspace().new_subspace().dimension()
            1
        """
        self._A._check_new()
        if p is not None:
            from _sage_modforms import _p_new_subspace
            return _p_new_subspace(self, p)
        # within this subspace: an Eisenstein subspace's new part is
        # Eisenstein (it had the cusp forms' dimension, larger than its own:
        # the second review's R2-MOD-F2)
        if self._part == "Eisenstein subspace":
            return _Subspace(self._A, "Modular Forms subspace", self._A._new_eisenstein_dim(), "Eisenstein subspace")
        if self._part == "Cuspidal subspace":
            return _Subspace(self._A, "Modular Forms subspace", self._A._dims()["new"], "Cuspidal subspace")
        return _Subspace(self._A, "Modular Forms subspace", self._A._dims()["new"] + self._A._new_eisenstein_dim())

    def newforms(self, names=None):
        """Normalized newforms in the subspace.

        EXAMPLES::

            sage: CuspForms(23, 2).newforms('a')[0][2]
            a0
        """
        if self._part == "Eisenstein subspace":
            return []
        return self._A.newforms(names)

    def newform_orbits(self, prec=100):
        """The Galois orbits of newforms in the subspace (Sagebrush).

        EXAMPLES::

            sage: CuspForms(23, 2).newform_orbits()  # sagebrush only
            [23.2.a.a (dimension 2): 2*q - q^2 - q^4 - 2*q^5 + O(q^6)]
        """
        if self._part == "Eisenstein subspace":
            # newforms are cusp forms: S_k and E_k meet in 0
            return []
        return self._A.newform_orbits(prec)

    def __repr__(self):
        return "%s of dimension %d of %s" % (self._kind, self._dim, self._A._ambient_repr())


def CuspForms(group=1, weight=2, base_ring=None):
    """The space of cusp forms of the given weight on Gamma0(N) (or with a character).

    EXAMPLES::

        sage: S = CuspForms(11, 2); S
        Cuspidal subspace of dimension 1 of Modular Forms space of dimension 2 for Congruence Subgroup Gamma0(11) of weight 2 over Rational Field
        sage: S.dimension()
        1
        sage: CuspForms(1, 24).dimension()
        2
    """
    return ModularForms(group, weight, base_ring).cuspidal_subspace()


# ------------------------------------------------------------------ elliptic curves

_CREMONA = None


class CremonaDatabase:
    """Conductor lookups in the bundled table of rational elliptic curves."""

    def allcurves(self, N):
        """All models at conductor N, keyed by class letter and curve number."""
        N = _exact_int(N, "conductor")
        prefix = str(N)
        curves = {label[len(prefix):]: [list(a), r, t]
                  for label, (a, r, t) in _cremona()[0].items()
                  if label.startswith(prefix) and label[len(prefix)].isalpha()}
        if not curves and N >= 1000:
            raise NotImplementedError("Cremona database at conductor %d is not bundled" % N)
        return curves

    def curves(self, N):
        """The optimal model of each isogeny class at conductor N."""
        N = _exact_int(N, "conductor")
        # Sage 10.10 curves(): 990h is the sole exception to number 1
        # among the bundled classes. Keep allcurves() in label order.
        optimal = {"h": "h3"} if N == 990 else {}
        out = {}
        for key, data in self.allcurves(N).items():
            letter = key.rstrip("0123456789")
            if key == optimal.get(letter, letter + "1"):
                out[key] = data
        return out


# Additional complete conductors from Sage 10.10 CremonaDatabase.allcurves,
# in the same format as the bundled table (no integral point data).
_EXTRA_CURVES = "5077a1 0,0,1,-7,6 3 1"


def _cremona():
    """Bundled curves (label -> (ainvs, rank, torsion)) and the reverse map."""
    global _CREMONA
    if _CREMONA is None:
        from _cremona_small import DATA
        by_label, by_ainvs = {}, {}
        for line in DATA.splitlines() + _EXTRA_CURVES.splitlines():
            if not line:
                continue
            label, a, r, t = line.split(" ")
            ainvs = tuple(int(x) for x in a.split(","))
            by_label[label] = (ainvs, int(r), int(t))
            by_ainvs.setdefault(ainvs, label)
        _CREMONA = (by_label, by_ainvs)
    return _CREMONA


def _legendre(a, p):
    a %= p
    if a == 0:
        return 0
    return 1 if pow(a, (p - 1) // 2, p) == 1 else -1


def _minimal_by_gcd(a):
    """A sufficient test that an integral model is minimal, without loading
    the elliptic-curve module: a model that is not minimal at p scales by
    u = p to an integral model, so p^4 divides both c4 and c6.  When
    0 < |gcd(c4, c6)| < 16 no fourth power of a prime divides it, and the
    model is minimal at every prime.  The primes below 100 are divided out
    and checked; a cofactor below 100^4 has no fourth power of a larger
    prime in it.  False means "not decided here".

    EXAMPLES::

        sage: import _sage_modular  # sagebrush only
        sage: _sage_modular._minimal_by_gcd([0, 1, 1, -2, 0]), _sage_modular._minimal_by_gcd([0, 0, 1, -1, 0]), _sage_modular._minimal_by_gcd([0, 0, 0, -432*16, 0])  # sagebrush only
        (True, True, False)
    """
    try:
        a1, a2, a3, a4, a6 = (int(x) for x in a)
        if any(int(x) != x for x in a):
            return False
    except (TypeError, ValueError):
        return False
    b2, b4, b6 = a1 * a1 + 4 * a2, 2 * a4 + a1 * a3, a3 * a3 + 4 * a6
    c4 = b2 * b2 - 24 * b4
    c6 = -b2 ** 3 + 36 * b2 * b4 - 216 * b6
    g = abs(_gcd(c4, c6))
    if g == 0:
        return False
    for q in (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97):
        e = 0
        while g % q == 0:
            g //= q
            e += 1
        if e >= 4:
            return False
    return g < 100 ** 4


def _shown(c):
    """Projective coordinates scaled as Sage shows them: the last nonzero
    one is 1."""
    last = [t for t in c if t][-1]
    return "[%s]" % ", ".join(str(_Fr(t) / last) for t in c)


def _engine_ap(f, a, n):
    """f(a, n) for f the engine's ap or aplist; a model with coefficients
    past its fixed-width integers is reduced modulo each prime first."""
    try:
        return f(a, n)
    except (ValueError, OverflowError):
        import _sage_ec_local as _ec
        if f is _ap.ap:
            from sage_all import is_prime
            if not is_prime(n):
                raise ArithmeticError("p must be prime") from None
            if n >> 62 or not _ec.engine_model(a):
                return _ec.big_ap(a, n)
        elif not _ec.engine_model(a):
            return _ec.big_aplist(a, n)
        raise


# (what a proved rank may use, as descent_assumptions() names it; compared as fixed names: anything else is unproven)
_FINITE_SHA = "finite Sha"
_ACCEPTED_THEOREMS = ("GRH", _FINITE_SHA)
_SATURATED_TO_100 = "saturation at the primes up to 100 only"


def _points_missing(r, found, H):
    """The refusal of gens() where a search to naive height H found fewer independent points than the rank."""
    other = "one" if not found else "the other" if r - found == 1 else "the others"
    return "rank %d, %d independent point%s found; a larger search may find %s: gens(height_limit=...), here %g" % (r, found, "" if found == 1 else "s", other, H)


class EllipticCurve_rational_field:
    """y^2 + a1 xy + a3 y = x^3 + a2 x^2 + a4 x + a6 over QQ.  a_p at good
    primes comes from the engine; at bad primes a_p = p - #{affine points
    mod p} (1, -1 or 0 on a model minimal at p, as Cremona's are).

    EXAMPLES::

        sage: E = EllipticCurve([1, 2, 3, 4, 5]); E
        Elliptic Curve defined by y^2 + x*y + 3*y = x^3 + 2*x^2 + 4*x + 5 over Rational Field
        sage: type(E).__name__  # sagebrush only
        'EllipticCurve_rational_field'
    """

    def __init__(self, ainvs, label=None):
        a = tuple(_qfrac(x) for x in ainvs)
        self._integral = all(t.denominator == 1 for t in a)
        self._a = tuple(int(t) if t.denominator == 1 else t for t in a)
        self._label = label

    def a_invariants(self):
        """The a-invariants (a1, a2, a3, a4, a6).

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).a_invariants()
            (1, 2, 3, 4, 5)
        """
        from sage_all import QQ
        return tuple(map(QQ, self._a))

    ainvs = a_invariants

    def b_invariants(self):
        """The b-invariants (b2, b4, b6, b8).

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).b_invariants()
            (9, 11, 29, 35)
        """
        import _sage_ec as ec
        from sage_all import QQ
        return tuple(map(QQ, ec._b(self._a)))

    def c_invariants(self):
        """The c-invariants (c4, c6).

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).c_invariants()
            (-183, -3429)
        """
        import _sage_ec as ec
        from sage_all import QQ
        return tuple(map(QQ, ec._c(self._a)))

    def a1(self):
        """The coefficient a1.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).a1()
            1
        """
        return self.a_invariants()[0]

    def a2(self):
        """The coefficient a2.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).a2()
            2
        """
        return self.a_invariants()[1]

    def a3(self):
        """The coefficient a3.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).a3()
            3
        """
        return self.a_invariants()[2]

    def a4(self):
        """The coefficient a4.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).a4()
            4
        """
        return self.a_invariants()[3]

    def a6(self):
        """The coefficient a6.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).a6()
            5
        """
        return self.a_invariants()[4]

    def b2(self):
        """The invariant b2 = a1^2 + 4 a2.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).b2()
            9
        """
        return self.b_invariants()[0]

    def b4(self):
        """The invariant b4 = 2 a4 + a1 a3.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).b4()
            11
        """
        return self.b_invariants()[1]

    def b6(self):
        """The invariant b6 = a3^2 + 4 a6.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).b6()
            29
        """
        return self.b_invariants()[2]

    def b8(self):
        """The invariant b8.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).b8()
            35
        """
        return self.b_invariants()[3]

    def c4(self):
        """The invariant c4 = b2^2 - 24 b4.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).c4()
            -183
        """
        return self.c_invariants()[0]

    def c6(self):
        """The invariant c6.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).c6()
            -3429
        """
        return self.c_invariants()[1]

    def discriminant(self):
        """The discriminant of this model.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).discriminant()
            -10351
            sage: EllipticCurve('11a1').discriminant()
            -161051
        """
        import _sage_ec as ec
        from sage_all import QQ
        return QQ(ec._disc(self._a))

    def j_invariant(self):
        """The j-invariant c4^3 / Delta.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).j_invariant()
            6128487/10351
            sage: EllipticCurve([0, 1]).j_invariant()
            0
        """
        import _sage_ec as ec
        from sage_all import QQ
        return QQ(ec._c(self._a)[0] ** 3) / QQ(ec._disc(self._a))

    def change_weierstrass_model(self, u, r, s, t):
        """Substitute x = u^2 X + r, y = u^3 Y + s u^2 X + t.

        Silverman, The Arithmetic of Elliptic Curves, III.1.
        """
        import _sage_ec as ec
        u, r, s, t = map(_qfrac, (u, r, s, t))
        if not u:
            raise ValueError("u must be nonzero")
        a = ec._change(self._a, r, s, t)
        return EllipticCurve_rational_field([c / u**i for c, i in zip(a, (1, 2, 3, 4, 6))])

    def short_weierstrass_model(self, complete_cube=True):
        """Complete the square, then optionally remove the quadratic term."""
        import _sage_ec as ec
        a1, a2, a3, a4, a6 = self._a
        if not (a1 or a3 or (complete_cube and a2)):
            return self
        b2, b4, b6, _ = ec._b(self._a)
        if not complete_cube or not b2:
            return EllipticCurve_rational_field((0, b2, 0, 8*b4, 16*b6))
        c4, c6 = ec._c(self._a)
        return EllipticCurve_rational_field((0, 0, 0, -27*c4, -54*c6))

    def is_isomorphic(self, other):
        """Test equality of reduced global minimal equations over QQ."""
        return (isinstance(other, EllipticCurve_rational_field)
                and self.j_invariant() == other.j_invariant()
                and self.minimal_model() == other.minimal_model())

    def has_cm(self):
        """The thirteen rational singular moduli (orders of class number one)."""
        return self.j_invariant() in (0, 1728, -3375, 8000, -32768, 54000,
                                      287496, -884736, -12288000, 16581375,
                                      -884736000, -147197952000, -262537412640768000)

    def division_polynomial(self, m, x=None, two_torsion_multiplicity=2):
        """Evaluate the division recurrence at x or return the polynomial."""
        from _sage_ec_qq import division_polynomial
        return division_polynomial(self, m, x, two_torsion_multiplicity)

    def two_division_polynomial(self, x=None):
        return self.division_polynomial(2, x)

    def local_data(self, p=None):
        """Reduction data at p, or at all places of bad reduction."""
        from sage_all import is_prime
        if p is None:
            return [self.local_data(q) for q in self.bad_primes()]
        from _sage_ec_qq import _LocalData
        from _sage_frac import PrincipalIdeal
        from _sage_poly import ZZ
        if isinstance(p, PrincipalIdeal) and p.ring() is ZZ:
            p = p.gen()
        q = _qfrac(p)
        if q.denominator != 1:
            raise TypeError("The element %s is not prime" % p)
        p = int(q)
        if not is_prime(p):
            raise TypeError("The element %s is not prime" % p)
        return _LocalData(self, p)

    def has_good_reduction(self, p):
        return self.local_data(p).has_good_reduction()

    def reduction(self, p):
        """The reduction at a prime p of good reduction, a curve over GF(p):
        of this model when it is minimal at p, else of a minimal one.

        EXAMPLES::

            sage: EllipticCurve([-1, 0]).reduction(5), EllipticCurve([0, 0, 8, 0, 0]).reduction(2)
            (Elliptic Curve defined by y^2 = x^3 + 4*x over Finite Field of size 5, Elliptic Curve defined by y^2 + y = x^3 over Finite Field of size 2)
            sage: EllipticCurve('11a1').reduction(11)
            Traceback (most recent call last):
            ...
            AttributeError: The curve must have good reduction at p.
        """
        import _sage_ec_local as _ec
        from sage_all import GF, is_prime
        p = _zz_int(p, "p")
        if not is_prime(p):
            raise AttributeError("p must be prime.")
        for E in (self, self.minimal_model()):
            if any(c.denominator % p == 0 for c in E._a):
                continue
            if _ec._disc(E._a).numerator % p:
                return E.base_extend(GF(p))
        raise AttributeError("The curve must have good reduction at p.")

    def dimension(self):
        from sage_all import Integer
        return Integer(1)

    def isogeny_class(self):
        from _sage_ec_qq import isogeny_class
        return isogeny_class(self)

    def integral_points(self, mw_base=None, both_signs=False):
        from _sage_ec_qq import integral_points
        return integral_points(self, mw_base, both_signs)

    def _cremona_entry(self):
        if self._label is not None:
            return self._label
        if self._a in _cremona()[1]:
            return _cremona()[1][self._a]
        return None

    def cremona_label(self):
        """The Cremona label for a bundled curve.

        EXAMPLES::

            sage: EllipticCurve([0, 1, 1, -2, 0]).cremona_label()
            '389a1'
        """
        lab = self._cremona_entry() or self.minimal_model()._cremona_entry()
        if lab is None:
            raise LookupError("this curve is not in sagebrush's table (Cremona's curves of conductor < 1000)")
        self._label = lab
        return lab

    label = cremona_label

    # ---- local and global arithmetic (lib/_sage_ec.py)
    def _ld(self):
        if getattr(self, "_local", None) is None:
            import _sage_ec_local as _ec
            self._local = _ec.local_data(self.minimal_model()._a if not self._is_minimal() else self._a)
        return self._local

    def _is_minimal(self):
        # minimal: the discriminant is the minimal discriminant (up to sign);
        # a model that is not the reduced representative can still be minimal
        # ([1, 2, 3, 4, 5]: the systematic review's EC-F5)
        if getattr(self, "_minimal", None) is None:
            if not self._integral:
                self._minimal = False
                return False
            if _minimal_by_gcd(self._a):
                self._minimal = True
                return True
            import _sage_ec_local as _ec
            self._minimal = _ec._disc(self.minimal_model()._a) == _ec._disc(self._a)
        return self._minimal

    def minimal_model(self):
        """A global minimal model (reduced: a1, a3 in {0, 1}, a2 in {-1, 0, 1}).

        EXAMPLES::

            sage: EllipticCurve([0, 0, 0, -432*16, 0]).minimal_model()
            Elliptic Curve defined by y^2 = x^3 - 27*x over Rational Field
            sage: EllipticCurve([1, 2, 3, 4, 5]).minimal_model()
            Elliptic Curve defined by y^2 + x*y = x^3 - x^2 + 4*x + 3 over Rational Field
        """
        import _sage_ec_local as _ec
        if not hasattr(self, "_reduced"):
            a = self._a if self._integral else _ec.integral_scale(self._a)[1]
            m = _ec.minimal_model(a)
            self._reduced = self if m == self._a else EllipticCurve_rational_field(m)
            self._reduced._minimal = True
        return self._reduced

    global_minimal_model = minimal_model

    def is_minimal(self):
        """Whether this model is a global minimal model.

        EXAMPLES::

            sage: EllipticCurve([0, 0, 0, 16, 64]).is_minimal()
            False
            sage: EllipticCurve([0, 0, 0, 16, 64]).minimal_model().is_minimal()
            True
        """
        return self == self.minimal_model()

    def conductor(self):
        """The conductor, by Tate's algorithm at the primes dividing the discriminant.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).conductor()
            10351
            sage: EllipticCurve([0, 0, 0, -1, 0]).conductor()
            32
        """
        lab = self._cremona_entry()
        if lab is not None:
            return int(_re.match(r"\d+", lab).group(0))
        N = 1
        for p, (kod, f, c) in self._ld().items():
            N *= p ** f
        return N

    def bad_primes(self):
        """The primes of bad reduction.

        EXAMPLES::

            sage: EllipticCurve([1, 2, 3, 4, 5]).bad_primes()  # sagebrush only
            [11, 941]
        """
        return sorted(p for p, (kod, f, c) in self._ld().items() if f > 0)

    def kodaira_symbol(self, p):
        """The Kodaira symbol of the reduction at p ('I0', 'I5', 'I2*', 'IV*', ...).

        EXAMPLES::

            sage: E = EllipticCurve([0, 0, 0, -192, 512])
            sage: [(p, E.kodaira_symbol(p)) for p in [2, 3]]
            [(2, I0*), (3, II)]
            sage: EllipticCurve('11a1').kodaira_symbol(11)
            I5
        """
        return self.local_data(p).kodaira_symbol()

    def tamagawa_number(self, p):
        """The Tamagawa number c_p (Tate's algorithm).

        EXAMPLES::

            sage: EllipticCurve('11a1').tamagawa_number(11)
            5
            sage: EllipticCurve([0, 0, 0, -192, 512]).tamagawa_number(2)
            1
        """
        return self.local_data(p).tamagawa_number()

    def tamagawa_numbers(self):
        """The Tamagawa numbers at the bad primes.

        EXAMPLES::

            sage: EllipticCurve([1, 1, 0, -1154, -15345]).tamagawa_numbers()
            [2, 2]
        """
        return [self.tamagawa_number(p) for p in self.bad_primes()]

    def tamagawa_product(self):
        """The product of the Tamagawa numbers.

        EXAMPLES::

            sage: EllipticCurve([1, 1, 0, -1154, -15345]).tamagawa_product()
            4
        """
        r = 1
        for c in self.tamagawa_numbers():
            r *= c
        return r

    def minimal_discriminant(self):
        """The discriminant of a global minimal model.

        EXAMPLES::

            sage: EllipticCurve([0, 0, 0, 16, 64]).minimal_discriminant()  # sagebrush only
            -496
        """
        return self.minimal_model().discriminant()

    def real_components(self):
        """The number of components of E(R): 2 if Delta > 0, else 1.

        EXAMPLES::

            sage: EllipticCurve('37a1').real_components()
            2
            sage: EllipticCurve('11a1').real_components()
            1
        """
        return 2 if self.discriminant() > 0 else 1

    def period_lattice(self):
        """The period lattice, with a real basis and the full real volume.

        EXAMPLES::

            sage: L = EllipticCurve('37a1').period_lattice(); L
            Period lattice associated to Elliptic Curve defined by y^2 + y = x^3 - x over Rational Field
            sage: L.omega()  # abs tol 1e-12
            5.98691729246392
        """
        from _sage_ec_qq import _PeriodLattice
        return _PeriodLattice(self)

    def elliptic_exponential(self, z, embedding=None):
        """The point of the curve over RR that the real number z gives under
        C/Lambda -> E(C): period_lattice().elliptic_exponential(z).

        EXAMPLES::

            sage: E = EllipticCurve('37a1')
            sage: P = E.elliptic_exponential(0.3); P
            (11.1288314205419 : -37.4788700634901 : 1.00000000000000)
            sage: P.curve() == E.base_extend(RR), E.elliptic_exponential(0)
            (True, (0.000000000000000 : 1.00000000000000 : 0.000000000000000))
        """
        if embedding is not None:
            raise NotImplementedError("elliptic_exponential: embedding is not available in Sagebrush yet")
        return self.period_lattice().elliptic_exponential(z)

    def _ldata(self):
        if getattr(self, "_lseries_data", None) is None:
            import _sage_ec as _ec
            N = self.conductor()
            self._lseries_data = _ec._LData(self.minimal_model().anlist(_ec.terms_needed(N)), N)
        return self._lseries_data

    def root_number(self):
        """The global root number w (the sign of the functional equation), +1 or -1.

        EXAMPLES::

            sage: [EllipticCurve(lab).root_number() for lab in ['11a1', '37a1', '389a1']]
            [1, -1, 1]
        """
        import _sage_ec as _ec
        return _ec.root_number(self._ldata())

    def analytic_rank(self, algorithm="pari", leading_coefficient=False, *, proof=False):
        """The order of vanishing of L(E,s) at s = 1: the first r of the parity
        of the root number with L^(r)(E,1) numerically nonzero (as in Sage).

        INPUT:

        - ``algorithm`` -- (default: 'pari') one of Sage's names ('pari',
          'sympow', 'rubinstein', 'magma', 'zero_sum', 'all'); every one
          gives the same rank: the series below in doubles, and the
          enclosures of 'dokchitser' when the doubles rest on a threshold
          (r >= 2, where a lower derivative below 1e-6 was taken for a zero,
          or |L^(r)(E,1)| below 1e-4) or fail.  'dokchitser' (not in Sage):
          the enclosures always.
        - ``leading_coefficient`` -- (default: False) if True, return
          (r, L^(r)(E,1)), as Sage does.
        - ``proof`` -- (default: False; not in Sage, and by keyword only) if
          True, return only a proved order of vanishing, with no numerics in
          the way.  For 0 and 1 the root number and L(E,1) or L'(E,1) are
          enclosed on balls (engine/ap/src/lcert.rs: every exponential and
          E_1 enclosed, the tails bounded with |a_n| <= 2n), so a nonzero
          enclosure proves it.
          For r >= 2 it is the certified rank (see rank()): the order of
          vanishing of L(E,s) at s = 1 equals the rank of E(Q) for every
          E/Q, proved in the preprint cited in rank().  A numerically small
          L^(k)(E,1) is never taken to be 0; when the rank is not certified
          this raises NotImplementedError.

        ALGORITHM: L^(r)(E,1) = 2 r! sum_n a_n/n G_r(2 pi n / sqrt(N)) with
        generalized exponential integrals G_r (Buhler, Gross and Zagier), in
        doubles.  The enclosures: L^(k)(E,1) for k up to 12 on balls by
        Dokchitser's method (E.lseries().dokchitser(), engine/ap/src/lfun.rs);
        r is the first k of the root number's parity whose enclosure excludes
        0, the precision rising from 53 to 848 bits until one does, and every
        lower derivative of that parity is checked again at twice that
        precision.  Their enclosures containing 0 is evidence, not proof,
        that they vanish (proof=True is what certifies r).  Past order 12 it
        raises ArithmeticError.

        EXAMPLES::

            sage: [EllipticCurve(lab).analytic_rank() for lab in ['11a1', '37a1', '389a1']]
            [0, 1, 2]
            sage: EllipticCurve('389a1').analytic_rank(leading_coefficient=True)  # abs tol 1e-8
            (2, 1.51863300057685)
            sage: EllipticCurve('389a1').analytic_rank(algorithm='dokchitser', leading_coefficient=True)  # abs tol 1e-12
            (2, 1.51863300057685)
            sage: EllipticCurve('389a1').analytic_rank(algorithm='pari')  # Sage's default name
            2

        Tiny nonzero lower derivatives are not passed over: with a stand-in
        evaluator where L(E,1) = 2^-150, L''(E,1) = 2^-60 and L''''(E,1) = 5,
        the enclosures give order 4 at 53 bits, 2 at 106 and 0 at 212, and
        the answer is 0::

            sage: import _sage_ec as _ec  # sagebrush only
            sage: from fractions import Fraction as Fr  # sagebrush only
            sage: def stand_in(E, s, k=0, prec=53, check=False):  # sagebrush only
            ....:     vals, rad = {0: Fr(1, 2**150), 2: Fr(1, 2**60), 4: Fr(5)}, Fr(1, 2**prec)
            ....:     d = [vals.get(j, Fr(0)) for j in range(k + 1)]
            ....:     return {"eps": 1, "derivs": [(v - rad, v + rad, 0, 0, complex(float(v))) for v in d], "check": None}
            sage: real, _ec.lseries_values = _ec.lseries_values, stand_in  # sagebrush only
            sage: try:  # sagebrush only
            ....:     r = _ec.analytic_rank_balls(EllipticCurve('11a1'))
            ....: finally:
            ....:     _ec.lseries_values = real
            sage: r[0], r[1] == 2.0**-150, r[2]  # sagebrush only
            (0, True, 424)

        No order past the one asked for is looked at::

            sage: _ec.analytic_rank_balls(EllipticCurve('389a1'), max_rank=1)  # sagebrush only
            Traceback (most recent call last):
            ...
            ArithmeticError: L(E,s) seems to vanish to order > 1 at s = 1 (no derivative's enclosure excludes 0 at 848 bits)

        A root number that the functional equation left open, and that was
        taken from the doubles, is checked on every later evaluation, those
        of an equal curve included::

            sage: from _sagebrush_lib import ap as _ap  # sagebrush only
            sage: modes, engine = [], _ap.lfun  # sagebrush only
            sage: def undecided_once(*args, check=True):  # sagebrush only
            ....:     modes.append(check)
            ....:     if len(modes) == 1:
            ....:         raise ArithmeticError("RootNumberUndecided")
            ....:     return engine(*args, check=check)
            sage: _ap.lfun = undecided_once  # sagebrush only
            sage: try:  # sagebrush only
            ....:     r = [_ec.analytic_rank_balls(EllipticCurve('389a1'))[0] for _ in range(2)]
            ....: finally:
            ....:     _ap.lfun = engine
            ....:     _ec._guessed_signs.discard(389)
            sage: r, modes[0], set(modes[1:])  # sagebrush only
            ([2, 2], True, {'always'})
            sage: EllipticCurve('389a1').analytic_rank(algorithm='lcalc')
            Traceback (most recent call last):
            ...
            ValueError: algorithm lcalc not defined
            sage: EllipticCurve('37a1').analytic_rank(proof=True)  # sagebrush only
            1
            sage: EllipticCurve('389a1').analytic_rank(proof=True)  # sagebrush only
            2

        Analytic rank 4, for 234446a1 = [1, -1, 0, -79, 289], the curve of
        rank 4 with the smallest conductor, was out of reach before the rank
        part of BSD was proved: no L^(k)(E,1) = 0 had been shown for k >= 3
        beyond 5077a1 (Buhler, Gross and Zagier).  It is now the rank::

            sage: E = EllipticCurve([1, -1, 0, -79, 289])
            sage: E.conductor()
            234446
            sage: E.analytic_rank()    # numerical: proof=False is the default  # long time
            4
            sage: E.analytic_rank(proof=True)    # long time  # sagebrush only
            4
        """
        if not isinstance(algorithm, str) or algorithm not in ("pari", "sympow", "rubinstein", "magma", "zero_sum", "all", "dokchitser"):
            raise ValueError("algorithm %s not defined" % (algorithm,))
        import _sage_ec as _ec
        ld = self._ldata()
        if proof:
            # (proved, with no numerics in the way: 0 and 1 from the balls of
            # lcert.rs, r >= 2 the certified rank, which equals it)
            low = _ec.certified_low_rank(ld)
            if low is not None:
                r = low
            else:
                try:
                    r = self.rank(proof=True)
                except NotImplementedError as e:
                    raise NotImplementedError("the analytic rank is not proved here: L(E,1) and L'(E,1) do not "
                                              "decide it and the rank, equal to it, is not certified (%s); use "
                                              "proof=False" % (e,))
            if not leading_coefficient:
                return r
            from sage_all import RR
            v = _ec.lseries_values(self, 1.0, r, 53)["derivs"][r][4].real
            return r, RR(v)
        if algorithm == "dokchitser":
            r, v, _ = _ec.analytic_rank_balls(self)
        else:
            try:
                r, v = _ec.analytic_rank_numerical(ld, _ec.root_number(ld))
            except ArithmeticError:
                # (the doubles failed: their root number test, or an order past 10)
                r, v = None, 0.0
            if r is None or r >= 2 or abs(v) < 1e-4:
                # (the doubles took a lower derivative below 1e-6 for a zero, or
                # stopped at a small one: decide on the enclosures)
                r, v, _ = _ec.analytic_rank_balls(self)
        if leading_coefficient:
            from sage_all import RR
            return r, RR(v)
        return r

    def _proven_analytic_rank(self):
        """The analytic rank if it is 0 or 1, decided on balls (then equal to
        the rank, by Gross-Zagier and Kolyvagin), else None.  (Never through
        analytic_rank(proof=True), which for r >= 2 asks rank(), which asks
        this.)"""
        import _sage_ec as _ec
        return _ec.certified_low_rank(self._ldata())

    def lseries(self):
        """The L-series of E (value at s = 1 and L_ratio()).

        EXAMPLES::

            sage: L = EllipticCurve('11a1').lseries(); L
            Complex L-series of the Elliptic Curve defined by y^2 + y = x^3 - x^2 - 10*x - 20 over Rational Field
            sage: L(1)  # abs tol 1e-12
            0.253841860855911
            sage: L.L_ratio()
            1/5
        """
        return _LSeries(self)

    def padic_lseries(self, p, normalize=None, implementation="eclib", precision=None):
        """The p-adic L-series of E at a prime p of good ordinary or
        multiplicative reduction (supersingular primes: not yet), from the
        exact modular symbols; see lib/_sage_padic_lseries.py.

        EXAMPLES::

            sage: L = EllipticCurve('37a1').padic_lseries(5); L
            5-adic L-series of Elliptic Curve defined by y^2 + y = x^3 - x over Rational Field
            sage: L.series(3)
            O(5^5) + (1 + 4*5 + O(5^2))*T + (3 + O(5^2))*T^2 + (2 + 2*5 + O(5^2))*T^3 + (4 + 3*5 + O(5^2))*T^4 + O(T^5)
        """
        import _sage_padic_lseries
        return _sage_padic_lseries.padic_lseries(self, p, normalize=normalize, implementation=implementation, precision=precision)

    def quadratic_twist(self, D):
        """The quadratic twist by D, as a global minimal model.

        EXAMPLES::

            sage: E = EllipticCurve('11a1')
            sage: E.quadratic_twist(5)
            Elliptic Curve defined by y^2 + y = x^3 + x^2 - 258*x - 2981 over Rational Field
            sage: E.quadratic_twist(-4).conductor()
            176
            sage: E.quadratic_twist(1/2) == E.quadratic_twist(2)
            True
        """
        D = _qfrac(D)
        if D == 0:
            raise ValueError("twisting parameter D must be nonzero when characteristic is not 2")
        # (n/d and n d differ by the square d^2)
        D = int(D.numerator * D.denominator)
        if not self._integral:
            return self.minimal_model().quadratic_twist(D)
        c4, c6 = (int(c) for c in self.c_invariants())
        return EllipticCurve_rational_field([0, 0, 0, -27 * D * D * c4, -54 * D ** 3 * c6]).minimal_model()

    def modular_symbol(self, sign=1, normalize=None, implementation='eclib', nap=0):
        """The modular symbol map of E, sign +1 (the only sign so far), as
        Sage defines it: r -> lambda^+(r) / Omega^+, Omega^+ the least
        positive real period of E, with lambda^+(r) = -pi i (int_r^(i oo) f
        + int_(-r)^(i oo) f), f the newform of E; so its value at 0 is
        L(E,1)/Omega^+, which is L_ratio() times the number of components
        of E(R).  (Stein and Wuthrich's [r]^+ (Math. Comp. 82 (2013),
        section 3), used by the p-adic L-series, divides by Omega_E =
        E.period_lattice().omega() instead: it is this value divided by
        the number of components.)

        The map itself is exact: the newform's eigen-functional on Manin
        symbols, computed multimodularly, checked exactly, and checked to
        have E's a_q for every good prime up to the Sturm bound (engine
        modsym/ec_map.rs; values at cusps by continued fractions, after
        psage's modular_symbol_map, ported with William Stein's
        permission).  Its scale comes from L(E,1)/Omega_E; when that is 0,
        from the first quadratic twist by a fundamental D > 0 prime to N
        with L(E_D,1) != 0 (Birch's formula: sum_a (D/a) [a/D]^+ = sqrt(D)
        L(E_D,1)/Omega_E, with the exact period ratio sqrt(D)
        Omega_(E_D)/Omega_E = |u|/6, u from minimalizing the twist).  When
        no such twist is found with D < 2000 (always so when N is a square
        and the root number is -1) this raises NotImplementedError.  The
        exact L-ratios rest on the premise of L_ratio() (a bound on their
        denominators; see there).  The values agree with Sage's default
        implementation (eclib) on the 65 curves of conductor below 1000 in
        sage-tests/test_ec_modsym.sage (40 of them chosen with L(E,1) = 0).

        The arguments are Sage's: normalize None or 'L_ratio' (the
        normalization above; 'period' and 'none' raise
        NotImplementedError), implementation 'eclib' (the values are
        eclib's; 'sage' and 'num' raise NotImplementedError), and nap, which
        must be a number: eclib's count of a_p for finding the newform,
        which this exact map does not need (it uses every a_q up to the
        Sturm bound), so it does not change the result.

        EXAMPLES::

            sage: E = EllipticCurve('11a1'); f = E.modular_symbol(); f
            Modular symbol with sign 1 over Rational Field attached to Elliptic Curve defined by y^2 + y = x^3 - x^2 - 10*x - 20 over Rational Field
            sage: f(0), f(1/7), f(1/5), f(-3/7)
            (1/5, 7/10, 6/5, -9/5)
            sage: EllipticCurve('37a1').modular_symbol()(1/5)
            1
            sage: E.modular_symbol(normalize='L_ratio', implementation='eclib', nap=50)(1/7)
            7/10
            sage: E.modular_symbol(normalize='foo')
            Traceback (most recent call last):
            ...
            ValueError: normalize should be one of 'L_ratio', 'period' or 'none'
            sage: E.modular_symbol(implementation='num')  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: implementation='num' is not available in sagebrush yet (the values are eclib's: implementation='eclib')
            sage: EllipticCurve('121b1').modular_symbol()(0)  # N = 11^2, root number -1  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: no exact normalization for the modular symbol of ...
        """
        if sign not in (1, -1):
            raise ValueError("The sign of a modular symbol must be 1 or -1")
        if normalize is not None and not isinstance(normalize, str) or normalize not in (None, 'L_ratio', 'period', 'none'):
            raise ValueError("normalize should be one of 'L_ratio', 'period' or 'none'")
        if not isinstance(implementation, str) or implementation not in ('sage', 'num', 'eclib'):
            raise ValueError("Implementation should be one of 'sage', 'num' or 'eclib'")
        if isinstance(nap, (str, bytes)) or not hasattr(nap, '__int__'):
            raise TypeError("an integer is required")
        if sign != 1:
            raise NotImplementedError("modular symbols of sign %s are not available in sagebrush yet (sign=1 only)" % (sign,))
        if normalize in ('period', 'none'):
            raise NotImplementedError("normalize=%r is not available in sagebrush yet (only 'L_ratio')" % (normalize,))
        if implementation != 'eclib':
            raise NotImplementedError("implementation=%r is not available in sagebrush yet (the values are eclib's: implementation='eclib')" % (implementation,))
        return EllipticCurveModularSymbol(self)

    def sha(self):
        """The Tate-Shafarevich group (its analytic order: an()).

        EXAMPLES::

            sage: S = EllipticCurve('571a1').sha(); S
            Tate-Shafarevich group for the Elliptic Curve defined by y^2 + y = x^3 - x^2 - 929*x - 10595 over Rational Field
            sage: S.an()
            4
        """
        return _Sha(self)

    # ---- rational points (lib/_sage_ec.py)
    def __call__(self, *args):
        """E(0) is the identity; E(x, y), E([x, y]) or E([x, y, z]) a point.

        EXAMPLES::

            sage: E = EllipticCurve('37a1')
            sage: E(0)
            (0 : 1 : 0)
            sage: E([0, 0])
            (0 : 0 : 1)
            sage: E(0, -1)
            (0 : -1 : 1)
        """
        if len(args) == 1:
            point = args[0]
            if isinstance(point, EllipticCurvePoint):
                if tuple(point._E._a) == tuple(self._a):
                    # (a point of this curve, a torsion subgroup's element
                    # too: the point itself on this curve)
                    return EllipticCurvePoint(self, point._P)
                # (another curve's point by its projective coordinates,
                # never a torsion element's group coordinates)
                args = point._projective()
            elif not isinstance(point, (list, tuple)) and point == 0:
                return EllipticCurvePoint(self, None)
            elif isinstance(point, (int, float, _Fr)):
                raise TypeError("v (=(%s,)) must have 3 components" % (point,))
            else:
                from _sage_ec_ff import _is_ring
                if _is_ring(point):
                    # (E(QQ) and E(RR): the group of points over the field)
                    if _is_RR(point) or point is self.base_ring():
                        return self.base_extend(point)(0).parent()
                    raise ValueError("There must be a natural map S --> R, but S = Rational Field and R = %s" % (point,))
                args = tuple(point)
        if len(args) not in (2, 3):
            raise TypeError("v (=%s) must have 3 components" % (args,))
        fr = _qfrac
        if len(args) == 3:
            x, y, z = (fr(t) for t in args)
            if z == 0:
                # (x : y : 0) is the identity only as (0 : y : 0), y != 0
                # ((1 : 1 : 0) and (0 : 0 : 0) were accepted: the systematic
                # review's EC-F3)
                if x == 0 and y == 0:
                    raise ValueError("[0, 0, 0] does not define a valid projective point since all entries are zero")
                if x != 0:
                    raise TypeError("Coordinates %s do not define a point on %r" % (_shown((x, y, z)), self))
                return EllipticCurvePoint(self, None)
            args = (x / z, y / z)
        x, y = (fr(t) for t in args)
        import _sage_ec as _ec
        if not _ec.on_curve(self._a, (x, y)):
            raise TypeError("Coordinates %s do not define a point on %r" % (_shown((x, y, 1)), self))
        return EllipticCurvePoint(self, (x, y))

    def point(self, *args, check=True):
        """The same as E(...): the point is checked whatever ``check`` says.

        EXAMPLES::

            sage: EllipticCurve('37a1').point([1, 0, 1], check=False)
            (1 : 0 : 1)
        """
        if len(args) == 2 and (isinstance(args[0], (list, tuple, EllipticCurvePoint)) or isinstance(args[1], bool)):
            args = args[:1]  # (the second argument is Sage's check)
        return self(*args)

    def is_on_curve(self, x, y):
        """Whether (x, y) satisfies the equation.

        EXAMPLES::

            sage: E = EllipticCurve([-1, 0]); E.is_on_curve(1, 0), E.is_on_curve(1/2, 0)
            (True, False)
        """
        from _sage_ec_ring import is_on_curve
        return is_on_curve(self.base_ring(), self._a, x, y)

    def __contains__(self, P):
        """Whether P is a point of this curve, or its coordinates.

        EXAMPLES::

            sage: E = EllipticCurve([-1, 0]); (0, 0) in E, [1, 1] in E, [0, 1, 0] in E, E(1, 0) in E
            (True, False, True, True)
        """
        if isinstance(P, EllipticCurvePoint):
            return P._E == self
        from _sage_matrix import Vector
        if not isinstance(P, (list, tuple)) or isinstance(P, Vector):
            # (a number 0 is the identity; a vector is no point, as in Sage)
            return isinstance(P, (int, float, _Fr)) and P == 0
        try:
            self(P)
            return True
        except (TypeError, ValueError, ZeroDivisionError):
            return False

    def lift_x(self, x, all=False):
        """A point with the given x-coordinate (all=True: all of them).

        EXAMPLES::

            sage: E = EllipticCurve('37a1')
            sage: E.lift_x(1)
            (1 : -1 : 1)
            sage: E.lift_x(1, all=True)
            [(1 : -1 : 1), (1 : 0 : 1)]

        A real x (a float or an element of RR) gives the points over RR, as in
        Sage::

            sage: EllipticCurve([-1, 0]).lift_x(-0.5)
            (-0.500000000000000 : -0.612372435695794 : 1.00000000000000)
            sage: EllipticCurve([-1, 0]).lift_x(-1/2)
            Traceback (most recent call last):
            ...
            ValueError: No point with x-coordinate -1/2 on Elliptic Curve defined by y^2 = x^3 - x over Rational Field
        """
        if isinstance(x, float):
            return self.base_extend(_RR()).lift_x(x, all=all)
        import _sage_ec as _ec
        xf = _qfrac(x)
        pts = [EllipticCurvePoint(self, P) for P in _ec.lift_x(self._a, xf)]
        if all:
            return pts
        if not pts:
            raise ValueError("No point with x-coordinate %s on %r" % (x, self))
        return pts[0]

    def torsion_points(self):
        """The points of finite order (found by Nagell-Lutz-sized search).

        EXAMPLES::

            sage: EllipticCurve('11a1').torsion_points()
            [(0 : 1 : 0), (5 : -6 : 1), (5 : 5 : 1), (16 : -61 : 1), (16 : 60 : 1)]
            sage: EllipticCurve([0, 0, 0, -1, 0]).torsion_points()
            [(0 : 1 : 0), (-1 : 0 : 1), (0 : 0 : 1), (1 : 0 : 1)]
        """
        import _sage_ec as _ec
        if not self._integral:
            return [EllipticCurvePoint(self, self._to_min(P)) for P in self.minimal_model().torsion_points()]
        out = [EllipticCurvePoint(self, None)]
        # (all of them, exactly, by Nagell-Lutz on the short model: a search on
        # this model's own coordinates missed those of a translated model,
        # ECTORS-ENG-1)
        if self.torsion_order() > 1:
            out += [EllipticCurvePoint(self, P) for P in _ec.torsion_points(tuple(self._a))]
        return sorted(out, key=lambda Q: (Q._P is not None, Q._P or ()))

    def torsion_subgroup(self):
        """The torsion subgroup, as Sage gives it: its structure, and the
        generators PARI chooses (lib/_sage_ec_torsion.py, loaded on first use).

        EXAMPLES::

            sage: EllipticCurve('11a1').torsion_subgroup()
            Torsion Subgroup isomorphic to Z/5 associated to the Elliptic Curve defined by y^2 + y = x^3 - x^2 - 10*x - 20 over Rational Field
            sage: EllipticCurve('15a1').torsion_subgroup().invariants()
            (2, 4)
        """
        import _sage_ec_torsion
        return _sage_ec_torsion.torsion_subgroup(self)

    def point_search(self, height_limit, verbose=False):
        """Points with naive height log max(|r|, s^2) <= height_limit (x = r/s^2), as Sage.

        EXAMPLES::

            sage: EllipticCurve('37a1').point_search(2)  # sagebrush only
            [(-1 : -1 : 1), (-1 : 0 : 1), (0 : -1 : 1), (0 : 0 : 1), (1 : -1 : 1), (1 : 0 : 1), (2 : -3 : 1), (2 : 2 : 1), (6 : -15 : 1), (6 : 14 : 1), (1/4 : -5/8 : 1), (1/4 : -3/8 : 1)]
        """
        import _sage_ec as _ec
        if not self._integral:
            raise NotImplementedError("point_search requires an integral model")
        return [EllipticCurvePoint(self, P) for P in _ec.point_search(self._a, float(height_limit))]

    def _bad(self):
        import _sage_ec_local as _ec
        return [p for p, _ in _ec._factor_int(_ec._disc(self.minimal_model()._a))]

    def height_pairing_matrix(self, points=None, precision=None):
        """The matrix of canonical height pairings of the points, by default
        of the generators gens(). (Where Sage's gens() are another basis,
        its matrix is of that basis; the determinant is the same.) The
        precision is at most 4021 bits.

        EXAMPLES::

            sage: E = EllipticCurve('389a1')
            sage: E.height_pairing_matrix([E(-1, 1), E(0, 0)])  # abs tol 1e-12
            [ 0.686667083305587 -0.268478098806726]
            [-0.268478098806726  0.327000773651605]
            sage: EllipticCurve('37a1').height_pairing_matrix()  # abs tol 1e-12
            [0.0511114082399688]
            sage: EllipticCurve('11a1').height_pairing_matrix()
            []
            sage: EllipticCurve('37a1').height_pairing_matrix(precision=32), EllipticCurve('37a1').height_pairing_matrix(precision=100)
            ([0.0511114082], [0.051111408239968840235886099757])
        """
        import _sage_ec as _ec
        from fractions import Fraction
        from sage_all import RR, RealField, matrix
        F = RR if precision is None else RealField(precision)
        if points is None:
            points = self.gens()
        m, bad = self.minimal_model(), self._bad()
        a, p = m._a, int(F.precision())
        ps = [m._to_min(P) for P in points]
        heights, taken = {}, (lambda x: F(float(x))) if p == 53 else F

        def height(P, prec):
            if (P, prec) not in heights:
                heights[P, prec] = (0, 0) if _ec.point_order(a, P) else _ec.canonical_height_ball(a, P, bad, prec)
            return heights[P, prec]

        def pairing(P, Q):
            # (h(P + Q) - h(P) - h(Q))/2 from enclosures, until both ends are one number of the field
            if _ec.point_order(a, P) or _ec.point_order(a, Q):
                return F(0)
            for prec in (p + 75, 2 * p + 150, 4 * p + 300):
                if P == Q:
                    lo, hi = height(P, prec)
                else:
                    (sl, sh), (pl, ph), (ql, qh) = height(_ec.add(a, P, Q), prec), height(P, prec), height(Q, prec)
                    lo, hi = Fraction(sl - ph - qh) / 2, Fraction(sh - pl - ql) / 2
                x, y = taken(lo), taken(hi)
                if x == y:
                    return x
            raise ArithmeticError("height_pairing_matrix: %d bits don't settle how the pairing of two points rounds to %d" % (prec, p))
        r = len(ps)
        M = matrix(F, r, r)
        for i in range(r):
            for j in range(i, r):
                M[i, j] = M[j, i] = pairing(ps[i], ps[j])
        return M

    def regulator_of_points(self, points):
        """The determinant of the height pairing matrix of the points.

        EXAMPLES::

            sage: E = EllipticCurve('389a1')
            sage: E.regulator_of_points([E(-1, 1), E(0, 0)])  # abs tol 1e-12
            0.152460177943144
        """
        import _sage_ec as _ec
        from sage_all import RR
        m = self.minimal_model()
        return RR(_ec.regulator(m._a, [m._to_min(P) for P in points], self._bad()))

    def CPS_height_bound(self):
        """The Cremona-Prickett-Siksek bound: B with h(P) <= hhat(P) + B for
        every rational point P of the minimal model, where h(P) =
        log max(|num x(P)|, den x(P)) and hhat is the canonical height.

        The archimedean term is CPS's -log(eps_inf)/3.  At each bad prime
        Sagebrush adds the exact largest local correction over the
        components of the Neron model with rational points (e.g.
        i(m-i)/m log p on component i of a split I_m), which is often
        sharper than CPS's -log(eps_p)/3, so the bound can be smaller than
        Sage's.  ``gens()`` uses it to bound the index of the points found.

        EXAMPLES::

            sage: E = EllipticCurve('37a1')
            sage: E.CPS_height_bound()  # abs tol 1e-3
            0.16397076103046915

        A split I_5 at 11: the largest correction is 6/5 log 11 (Sage and
        Magma give 4/3 log 11 = 3.197), attained by the torsion point
        (16, 60), whose canonical height is 0::

            sage: E = EllipticCurve('11a1')
            sage: E.CPS_height_bound()  # abs tol 1e-3  # sagebrush only
            2.8778
            sage: log(16.0)  # abs tol 1e-12
            2.77258872223978
        """
        import _sage_ec as _ec
        from sage_all import RR
        return RR(_ec.cps_bound(self.minimal_model()._a))

    def _to_min(self, P):
        """The point P (on self or on a curve with the same c4, c6) moved to this model."""
        if isinstance(P, EllipticCurvePoint):
            if P._E._a == self._a:
                return P._P
            return P._E._move_to(P._P, self)
        return P

    def _move_to(self, P, other):
        """Move a point of self to the isomorphic model other: x = u^2 x' + r,
        y = u^3 y' + s u^2 x' + t, with u from the c-invariants."""
        if P is None:
            return None
        from fractions import Fraction as Fr
        import math
        import _sage_ec as _ec

        def root(q, k):
            """the exact positive k-th root of a positive Fraction"""
            def iroot(n):
                r = round(n ** (1.0 / k))
                for c in (r - 1, r, r + 1):
                    if c >= 0 and c ** k == n:
                        return c
                lo, hi = 0, 1
                while hi ** k <= n:
                    hi *= 2
                while hi - lo > 1:
                    mid = (lo + hi) // 2
                    if mid ** k <= n:
                        lo = mid
                    else:
                        hi = mid
                if lo ** k != n:
                    raise ArithmeticError("not an exact power")
                return lo
            return Fr(iroot(q.numerator), iroot(q.denominator))
        c4, c6 = _ec._c(self._a)
        d4, d6 = _ec._c(other._a)
        if c4 and c6:
            u2 = Fr(c6 * d4, c4 * d6)
        elif c6 == 0:
            u2 = root(Fr(c4, d4), 2)
        else:
            q = Fr(c6, d6)
            u2 = root(q, 3) if q > 0 else -root(-q, 3)
        u = root(u2, 2)
        a1, a2, a3, a4, a6 = self._a
        b1, b2_, b3, b4_, b6_ = other._a
        s_ = (u * b1 - a1) / 2
        r = (u * u * b2_ - a2 + s_ * a1 + s_ * s_) / 3
        t = (u ** 3 * b3 - a3 - r * a1) / 2
        x, y = P
        Q = ((x - r) / (u * u), (y - s_ * (x - r) - t) / u ** 3)
        if not _ec.on_curve(other._a, Q):
            raise ArithmeticError("could not move the point to the other model")
        return Q

    def gens(self, height_limit=None, proof=None, max_prime=None):
        """Generators of E(Q) modulo torsion.

        Their number is rank(proof=proof), and as many are returned: where
        the search finds fewer independent points, NotImplementedError says
        how many there are and how many were found.  The search goes to the
        naive height height_limit on the minimal model; by default to 9, and
        as long as points are missing to 12, 13 and 14, with the points of
        the 2-descent.

        Rank 1: the non-torsion point of least canonical height found.
        Rank >= 2: independent points, LLL-reduced for the height
        pairing and saturated at every prime up to a bound on their index
        (the Cremona-Prickett-Siksek height bound and an exhaustive search;
        see lib/_sage_ec.py), or up to max_prime if given (then generators of a
        subgroup of index prime to the primes up to max_prime).  The bound's
        canonical heights and regulator are doubles, not enclosures: it
        assumes their relative errors are below 10^-6.

        EXAMPLES::

            sage: EllipticCurve('37a1').gens()
            [(0 : -1 : 1)]
            sage: EllipticCurve('11a1').gens()
            []
            sage: EllipticCurve([0, 0, 0, -36, 0]).gens()
            [(-3 : -9 : 1)]
            sage: E = EllipticCurve('389a1'); G = E.gens(); len(G)
            2
            sage: E.regulator_of_points(G)  # abs tol 1e-10
            0.152460177943144

        The point here has naive height 13.4::

            sage: E = EllipticCurve([-162, -1701]); P = E.gens()[0]; P.height()  # abs tol 1e-10
            13.3107257804731
        """
        import _sage_ec as _ec
        before = getattr(self, "_answer_uses", (True, []))
        self._saturation = []
        try:
            r = self._proven_analytic_rank()
            if r is None:
                try:
                    r = int(self.rank(proof=proof))
                except NotImplementedError as e:
                    raise NotImplementedError("gens(): the rank is not known (%s)" % e)
                uses = self._answer_uses
            else:
                uses = (False, [])
            if r == 0:
                out = []
            elif r >= 2:
                out = self._gens_saturated(r, height_limit, max_prime, proof)
            else:
                out = self._gen_rank_one(height_limit, max_prime, proof)
        except Exception:
            self._answer_uses = before
            raise
        self._answer_uses = (uses[0], uses[1] + self._saturation)
        return out

    def _gen_rank_one(self, height_limit, max_prime, proof):
        import _sage_ec as _ec
        m = self.minimal_model()
        g, reached = None, None
        heights = [float(height_limit)] if height_limit is not None else [9.0, 12.0, 13.0]
        for H in heights:
            # (where the engine can't hold the coefficients, x by x: to 9, or as far as asked)
            points = _ec.engine_points(m._a, H) if height_limit is None and H > 9 else _ec.point_search(m._a, H)
            if points is None:
                break
            g, reached = _ec.search_generator(m._a, self._bad(), points), H
            if g is not None:
                break
        if g is None and self.torsion_order() % 2:
            # the points the 2-descent found, on the quartics and on the
            # 4-coverings above them (each checked on E there): a point of
            # infinite order (a multiple of a generator, saturated below)
            try:
                found = self._general_two_descent().get("points", [])
            except (NotImplementedError, ArithmeticError, ValueError):
                found = []
            for P in found:
                if _ec.on_curve(m._a, P) and _ec.point_order(m._a, P) == 0:
                    g = (P, _ec.canonical_height(m._a, P, m._bad()))
                    break
        if g is None and reached == 13.0 and height_limit is None:
            points = _ec.engine_points(m._a, 14.0)
            if points is not None:
                g, reached = _ec.search_generator(m._a, self._bad(), points), 14.0
        if g is None:
            raise NotImplementedError(_points_missing(1, 0, reached))
        # saturated: the point of least height found may be a multiple of a
        # generator outside the search (988b1: -2 P, a regulator 4 times
        # too large; the systematic review's EC-F7)
        bad = m._bad()
        tors = [m._to_min(T) if not T.is_zero() else None for T in self.torsion_points()]
        aps = _ap.aplist(m._a, 100000)
        try:
            gens, index, primes = _ec.saturated_generators(m._a, [g[0]], bad, aps, tors, max_prime)
        except NotImplementedError as e:
            if proof is not False:
                raise NotImplementedError("%s; gens(proof=False) saturates at the primes up to 100 only" % e)
            gens, index, primes = _ec.saturated_generators(m._a, [g[0]], bad, aps, tors, 100)
            self._saturation = [_SATURATED_TO_100]
        P = gens[0]
        if m is not self and m._a != self._a:
            P = m._move_to(P, self)
        return [EllipticCurvePoint(self, P)]

    def _gens_saturated(self, r, height_limit=None, max_prime=None, proof=None):
        import _sage_ec as _ec
        m = self.minimal_model()
        a = m._a
        bad = m._bad()
        aps = _ap.aplist(a, 100000)
        pts = self._independent_points(r, height_limit)
        tors = [m._to_min(T) if not T.is_zero() else None for T in self.torsion_points()]
        try:
            gens, index, primes = _ec.saturated_generators(a, pts, bad, aps, tors, max_prime)
        except NotImplementedError as e:
            if proof is not False:
                raise NotImplementedError("%s; gens(proof=False) saturates at the primes up to 100 only" % e)
            gens, index, primes = _ec.saturated_generators(a, pts, bad, aps, tors, 100)
            self._saturation = [_SATURATED_TO_100]
        out = []
        for P in gens:
            if m is not self and m._a != self._a:
                P = m._move_to(P, self)
            out.append(EllipticCurvePoint(self, P))
        return out

    def _independent_points(self, r, height_limit=None):
        """r independent points on the minimal model (from the 2-descent and a
        point search), or NotImplementedError."""
        import _sage_ec as _ec
        m = self.minimal_model()
        a = m._a
        bad = m._bad()
        cands = []
        if self.torsion_order() % 2:
            try:
                cands += list(self._general_two_descent()["points"])
            except NotImplementedError:
                pass
        chosen, reached = [], None
        heights = [float(height_limit)] if height_limit is not None else [9.0, 12.0, 13.0, 14.0]
        for H in heights:
            points = _ec.engine_points(a, H, 2000)
            if points is None and (height_limit is not None or H == 9):
                points = _ec.point_search(a, H)
            if points is None:
                break
            chosen, reached = self._independent_among(cands + points, r), H
            if len(chosen) == r:
                return chosen
        raise NotImplementedError(_points_missing(r, len(chosen), reached))

    def _independent_among(self, cands, r):
        """At most r independent points of infinite order among cands (points of the minimal model), the smallest heights
        first."""
        import _sage_ec as _ec
        m = self.minimal_model()
        a, bad = m._a, m._bad()
        seen, pool = set(), []
        for P in cands:
            if P is None or _ec.point_order(a, P) != 0:
                continue
            key = P[0]
            if key in seen:
                continue
            seen.add(key)
            pool.append((_ec.canonical_height(a, P, bad), P))
        pool.sort(key=lambda t: t[0])
        chosen = []
        for h, P in pool:
            trial = chosen + [P]
            G = [[_ec.height_pairing(a, X, Y, bad) for Y in trial] for X in trial]
            d = _RealMatrix(G).det()
            scale = 1.0
            for i in range(len(trial)):
                scale *= G[i][i]
            if d > 1e-7 * scale:
                chosen = trial
                if len(chosen) == r:
                    break
        return chosen

    def saturation(self, points, verbose=False, max_prime=-1, odd_primes_only=False):
        """(points', index, regulator): points' generate the saturation of the
        subgroup the (independent) points span, which has the given index over
        it; saturated at every prime up to a proved index bound
        (max_prime=-1), or up to max_prime.

        EXAMPLES::

            sage: E = EllipticCurve('37a1'); P = E(0, 0)
            sage: E.saturation([5*P])[1:]  # abs tol 1e-10  # sagebrush only
            (5, 0.0511114082399688)
        """
        import _sage_ec as _ec
        m = self.minimal_model()
        a = m._a
        bad = m._bad()
        pts = [m._to_min(P if isinstance(P, EllipticCurvePoint) else self(P)) for P in points]
        aps = _ap.aplist(a, 100000)
        tors = [m._to_min(T) if not T.is_zero() else None for T in self.torsion_points()]
        gens, index, primes = _ec.saturated_generators(a, pts, bad, aps, tors, None if max_prime == -1 else max_prime, odd_only=odd_primes_only)
        from sage_all import RR
        out = []
        for P in gens:
            if m is not self and m._a != self._a:
                P = m._move_to(P, self)
            out.append(EllipticCurvePoint(self, P))
        return out, index, RR(_ec.regulator(a, gens, bad))

    def regulator(self):
        """The regulator of E(Q) (for rank at most 1: from gens()).

        EXAMPLES::

            sage: EllipticCurve('37a1').regulator()  # abs tol 1e-12
            0.0511114082399688
            sage: EllipticCurve('11a1').regulator()
            1.00000000000000
        """
        gs = self.gens()
        from sage_all import RR
        return RR(1) if not gs else self.regulator_of_points(gs)

    def rank(self, only_use_mwrank=True, proof=None):
        """The rank of E(Q): from Cremona's table (conductor < 1000), else the
        analytic rank when it is 0 or 1 (certified on balls), else 2-descent
        (via 2-isogeny, or general) narrowed by parity, when the bounds meet.
        The general 2-descent's upper bound comes from the class group of a
        cubic field. A certificate relying only on GRH suffices. Only
        proof=False accepts further assumptions, including floating-point
        quartic classes without a cubic cross-check.  With proof=False, falls
        back to the numerical analytic rank when these do not decide.
        descent_assumptions() then names what the answer uses, GRH and the
        finiteness of Sha among it.

        Theorems used: the rank of E(Q) equals the order of vanishing of
        L(E,s) at s = 1, and Sha(E/Q) is finite, for every E/Q: "On the
        Birch and Swinnerton-Dyer Conjecture for elliptic curves over Q" and
        "Finiteness of Tate-Shafarevich groups of abelian varieties over
        number fields" (preprints, December 19 2026, in
        https://github.com/openai/math/tree/main/preprints; Lean
        formalizations in
        https://github.com/openai/math/tree/main/lean/OAI/NumberTheory/BSD).
        With Sha finite, the p-parity
        theorem of T. and V. Dokchitser gives rank = (1 - w)/2 mod 2 for the
        root number w, which is decided on balls (engine/ap/src/lcert.rs):
        a lower bound of the wrong parity goes up by one, an upper bound of
        the wrong parity down by one.

        EXAMPLES::

            sage: [EllipticCurve(lab).rank() for lab in ['11a1', '37a1', '389a1']]
            [0, 1, 2]
            sage: EllipticCurve([0, 0, 1, -7, 6]).rank(proof=True)
            3
            sage: EllipticCurve([0, 0, 0, -1681, 0]).rank()
            2
        """
        before = getattr(self, "_answer_uses", (True, []))
        try:
            return self._rank(proof)
        except Exception:
            self._answer_uses = before
            raise

    def _rank(self, proof):
        lab = self._cremona_entry()
        if lab is not None:
            self._answer_uses = (False, [])
            return _cremona()[0][lab][1]
        r = self._proven_analytic_rank()
        if r is not None:
            self._answer_uses = (False, [])
            return r
        try:
            before = self.rank_bounds()
        except NotImplementedError:
            before = 0, None
            self._answer_uses = (False, [])
        lo, hi = self._parity_bounds(*before)
        if (lo, hi) != before:
            self._answer_uses = (self._answer_uses[0], [_FINITE_SHA])
        if lo == hi:
            open_ = [a for a in self.descent_assumptions() if a not in _ACCEPTED_THEOREMS]
            if open_ and proof is not False:
                raise NotImplementedError("the rank is %d assuming %s (the 2-Selmer group); proof=False accepts it" % (lo, "; ".join(open_)))
            return lo
        if proof is False:
            r = self.analytic_rank(proof=False)
            if r >= lo and (hi is None or r <= hi):
                self._answer_uses = (False, ["the numerical analytic rank"])
                return r
        bounds = "rank bounds %d <= r <= %d" % (lo, hi) if hi is not None else "no rank bounds"
        raise NotImplementedError("%s: 2-descent does not decide (Sha[2] nontrivial, or generators too large); proof=False uses the analytic rank" % bounds)

    def descent_assumptions(self):
        """The theorems and hypotheses that the last answer of rank(),
        rank_bounds(), gens() or a 2-descent uses (a sagebrush extension);
        [] says that it uses none of them.

        - 'GRH': the upper bound comes from the class group of a cubic
          field, whose certificate rests on GRH (a theorem: lib/_erh.py).
        - 'finite Sha': parity narrowed the bounds.  It is a theorem for
          the p-primary part of a finite Sha(E/Q), and Sha(E/Q) is finite
          (the papers named in rank()).
        - anything else is unproven (an uncertified estimate, a probable
          prime, the numerical analytic rank, a saturation at the primes up
          to 100 only): rank() and gens() then give an answer with
          proof=False only.  A call that refuses changes nothing here.

        EXAMPLES::

            sage: E = EllipticCurve([-1375, -21875]); E.rank_bounds(), E.descent_assumptions()  # sagebrush only
            ((2, 2), ['GRH'])
            sage: E = EllipticCurve('37a1'); E.rank(), E.descent_assumptions()  # sagebrush only
            (1, [])
            sage: E = EllipticCurve('585f7'); len(E.gens(proof=False)), E.descent_assumptions()  # sagebrush only
            (1, ['saturation at the primes up to 100 only'])
        """
        descent, more = getattr(self, "_answer_uses", (True, []))
        d = getattr(self, "_two_descent", None) if descent else None
        return (list(d["assumes"]) + list(d.get("uses", [])) if d else []) + more

    def two_descent_by_two_isogeny(self, search_bound=60):
        """Descent via 2-isogeny (needs a rational 2-torsion point): (lower, upper)
        bounds for the rank, from the images found and the Selmer groups.

        EXAMPLES::

            sage: EllipticCurve([0, 0, 0, -1681, 0]).two_descent_by_two_isogeny()  # sagebrush only
            (2, 2)
            sage: EllipticCurve([0, 1, 0, -21504, -1220940]).two_descent_by_two_isogeny()  # sagebrush only
            (0, 2)
        """
        import _sage_ec as _ec
        d = _ec.two_isogeny_descent(self.minimal_model()._a, search_bound)
        if d is None:
            raise ValueError("descent by 2-isogeny needs a rational point of order 2")
        self._descent = d
        self._answer_uses = (False, [])
        return d["rank_bounds"]

    def rank_bounds(self):
        """(lower, upper) bounds for the rank from 2-descent, sharpened by
        4-descent: points found on the 4-coverings raise the lower bound, and
        a 2-Selmer class with no everywhere locally soluble 4-covering lowers
        the upper bound by 2 (only when both descents are proved).  Where
        the bounds still differ, independent points of naive height at most
        12 raise the lower one.  The bounds come from descents and points
        only: rank() may narrow them further by parity, the p-parity theorem
        of T. and V. Dokchitser with the finiteness of Sha(E/Q).  Where a
        quartic has a bad prime above 2048 there is no 4-descent, and the
        result is the 2-descent's bounds, as Sage's.  Sage's
        bounds come from 2-descent alone (571a1: (0, 2), Sha[2] of order 4;
        here (0, 0)).  With a
        rational point of order 2 the descent is via 2-isogeny, weaker than
        Sage's full 2-descent, and a certified analytic rank 0 or 1 gives
        the bounds instead, as Sage's descent finds them there.

        EXAMPLES::

            sage: EllipticCurve([0, 0, 0, -1681, 0]).rank_bounds()  # sagebrush only
            (2, 2)
            sage: EllipticCurve([0, 0, 1, -7, 6]).rank_bounds()  # sagebrush only
            (3, 3)
            sage: E = EllipticCurve('571a1'); E.rank_bounds(), E.rank()  # sagebrush only; Sage 10.10: ((0, 2), 0)
            ((0, 0), 0)

        A generator found on a 4-covering (its naive height is about 10^17)::

            sage: EllipticCurve([-877, 65]).rank_bounds()
            (1, 1)
            sage: [EllipticCurve([-n*n, 0]).rank_bounds() for n in [33, 79]]
            [(0, 0), (1, 1)]

        A known difference: 960d1 has a point of order 2 and Sha[2] of order
        4.  Sage's full 2-descent gives (0, 2); here the analytic rank 0
        gives (0, 0), also correct (sage-tests/test_ec_rank_ord.deviations.md)::

            sage: EllipticCurve('960d1').rank_bounds()  # sagebrush only; Sage 10.10: (0, 2)
            (0, 0)
        """
        if self.torsion_order() % 2 == 0:
            r = self._proven_analytic_rank()
            if r is not None:
                self._answer_uses = (False, [])
                return (r, r)
            lo, hi = self.two_descent_by_two_isogeny()
            return (self._searched_rank(lo, hi), hi)
        d = self._general_two_descent()
        lo, hi = d["rank_bounds"]
        # 4-descent: a 2-Selmer class with no everywhere locally soluble
        # 4-covering above it lies outside the image of the 4-Selmer group,
        # which is the kernel of the Cassels pairing on the 2-Selmer group;
        # the pairing is alternating, so the image has even codimension and
        # the rank is at most dim - 2.  Only when both the 2-Selmer count
        # and that 4-descent are proved (certified, nothing assumed).
        if lo < hi and d.get("certified") and not d.get("assumes"):
            if any(r.get("proved_empty") for r in d.get("four", ())):
                hi = max(lo, hi - 2)
        return (self._searched_rank(lo, hi), hi)

    def _searched_rank(self, lo, hi):
        """lo, or the number of independent points (at most hi) that searches to naive heights 10 and 12 find, if that is
        more: their regulator's enclosure is positive."""
        import _sage_ec as _ec
        m = self.minimal_model()
        for H in (10.0, 12.0):
            if lo >= hi:
                break
            points = _ec.engine_points(m._a, H, 2000)
            if points is None:
                break
            pts = self._independent_among(points, hi)
            if len(pts) > lo and _ec.regulator_ball(m._a, pts, m._bad())[0] > 0:
                lo = len(pts)
        return lo

    def _parity_bounds(self, lo, hi):
        """(lo, hi) narrowed by parity: rank = (1 - w)/2 mod 2 (Sha is finite,
        and the Dokchitsers' p-parity theorem), when the root number w is
        decided on balls; as they are when it is not."""
        import _sage_ec as _ec
        lv = _ec.l_value_ball(self._ldata())
        if lv is None:
            return lo, hi
        e = 0 if lv[0] == 1 else 1
        if (lo - e) % 2:
            lo += 1
        if hi is not None and (hi - e) % 2:
            hi -= 1
        if hi is not None and lo > hi:
            raise ArithmeticError("rank bounds %d <= r <= %d contradict the root number %d" % (lo, hi, lv[0]))
        return lo, hi

    def _general_two_descent(self, max_candidates=1e10, algorithm=None):
        if getattr(self, "_two_descent", None) is None or (algorithm is not None and self._two_descent.get("algorithm", "quartic") != algorithm):
            if self.torsion_order() % 2 == 0:
                raise NotImplementedError("general 2-descent with rational 2-torsion: use two_descent_by_two_isogeny()")
            import _sage_ec as _ec
            self._two_descent = _ec.two_descent(self.minimal_model()._a, max_candidates=max_candidates, algorithm=algorithm)
        self._answer_uses = (True, [])
        return self._two_descent

    def two_descent(self, verbose=False, selmer_only=False, max_candidates=1e10, algorithm=None):
        """General 2-descent (curves without rational 2-torsion).  Returns
        True if the rank was determined (the points found fill the 2-Selmer
        group). Requires a certified Selmer count.

        algorithm="quartic": integral binary quartics (Birch and
        Swinnerton-Dyer), found by a search that grows like |Delta|^(1/2)
        (about 1e10 candidates per few seconds), whose rational points give
        points of E of large height.  algorithm="cubic": the 2-Selmer group
        from the S-units of the cubic field Q[x]/(x^3 - 27 c4 x - 54 c6) and
        its local square classes, at a cost polynomial in log |Delta| (the
        class group computation dominates), with points from a search on E.
        By default the quartics, and the cubic field once the search would
        exceed max_candidates.

        EXAMPLES::

            sage: E = EllipticCurve([0, 0, 1, -7, 6])
            sage: E.two_descent()
            True
            sage: E.selmer_rank()
            3
            sage: EllipticCurve('571a1').two_descent()
            False

        Through the cubic field (Sha(571a1)[2] = (Z/2)^2 is in the 2-Selmer
        group too)::

            sage: E = EllipticCurve([0, 0, 1, -7, 6])
            sage: E.two_descent(algorithm="cubic")  # sagebrush only
            True
            sage: EllipticCurve('571a1').two_descent(algorithm="cubic")  # sagebrush only
            False
            sage: EllipticCurve('571a1').selmer_rank()
            2
        """
        lo, hi = self._general_two_descent(max_candidates, algorithm)["rank_bounds"]
        selmer = self.selmer_rank()
        if verbose:
            print("2-Selmer rank %d; rank bounds %d <= r <= %d" % (selmer, lo, hi))
        return lo == hi

    def selmer_rank(self):
        """The F_2-dimension of the 2-Selmer group (here for curves without
        rational 2-torsion, by general 2-descent). Requires a certified
        cubic count, even if the numerical quartic classes agree.

        EXAMPLES::

            sage: EllipticCurve('389a1').selmer_rank()
            2
            sage: EllipticCurve('571a1').selmer_rank()
            2
        """
        d = self._general_two_descent()
        if d["assumes"]:
            raise NotImplementedError("the 2-Selmer rank assumes %s" % "; ".join(d["assumes"]))
        return (d["selmer"] - 1).bit_length()


    def torsion_order(self):
        """#E(Q)_tors (bounded by #E(F_p), then found by Nagell-Lutz).

        EXAMPLES::

            sage: EllipticCurve('11a1').torsion_order()
            5
            sage: EllipticCurve([1, 0, 1, -19, 26]).torsion_order()
            12
        """
        if not self._integral:
            return self.minimal_model().torsion_order()
        if getattr(self, "_tors", None) is None:
            import _sage_ec_local as _ec
            # (the bound from the minimal model's a_p, which every model of the
            # curve shares: a translated model's coefficients can exceed the
            # engine's 64-bit integers, ECTORS-ENG-1)
            self._tors = _ec.torsion_order(self._a, _engine_ap(_ap.aplist, _ec.minimal_model(tuple(self._a)), 200))
        return self._tors

    def _ap_bad(self, p):
        if p > 3:
            # (on a model minimal at p: 0 if p | c4, else 1 or -1 as the
            # tangents at the node, whose slopes' discriminant is -c6 times
            # a square, are rational or not)
            c4, c6 = self.c_invariants()
            return _legendre(-int(c6), p) if int(c4) % p else 0
        a1, a2, a3, a4, a6 = self._a
        if p == 2:
            n = sum(1 for x in range(2) for y in range(2)
                    if (y * y + a1 * x * y + a3 * y - x ** 3 - a2 * x * x - a4 * x - a6) % 2 == 0)
            return p - n
        # (2y + a1 x + a3)^2 = 4(x^3 + a2 x^2 + a4 x + a6) + (a1 x + a3)^2
        n = 0
        for x in range(p):
            d = 4 * (x ** 3 + a2 * x * x + a4 * x + a6) + (a1 * x + a3) ** 2
            n += 1 + _legendre(d, p)
        return p - n

    def ap(self, p):
        """The trace of Frobenius a_p (for bad p: 0, 1 or -1).

        EXAMPLES::

            sage: E = EllipticCurve('11a1')
            sage: [E.ap(p) for p in [2, 3, 5, 7, 11, 13]]
            [-2, -1, 1, -2, 1, 4]
            sage: E.ap(5.0)  # sagebrush only
            Traceback (most recent call last):
            ...
            TypeError: p must be an exact integer, not 5.00000000000000
        """
        p = _exact_index(p, "p")
        # (from a minimal model: a model's own bad primes need not be the
        # curve's; 0 at 2 for a model of 37a1 scaled by 2: the systematic
        # review's EC-F2)
        if not self._is_minimal():
            return self.minimal_model().ap(p)
        r = _engine_ap(_ap.ap, self._a, p)
        return self._ap_bad(p) if r is None else r

    def aplist(self, n, python_ints=False):
        """[a_p for the primes p <= n], as Sage's aplist.

        EXAMPLES::

            sage: EllipticCurve('11a1').aplist(30)
            [-2, -1, 1, -2, 1, 4, -2, 0, -1, 0]
            sage: EllipticCurve('11a1').aplist(13)
            [-2, -1, 1, -2, 1, 4]
            sage: EllipticCurve('11a1').aplist(2)
            [-2]
        """
        n = _exact_int(n, "n")
        if not self._is_minimal():
            return self.minimal_model().aplist(n, python_ints)
        if n < 2:
            return []
        return [self._ap_bad(p) if a is None else a for p, a in _engine_ap(_ap.aplist, self._a, n)]

    def anlist(self, n):
        """[0, a_1, ..., a_n].

        EXAMPLES::

            sage: EllipticCurve('11a1').anlist(12)
            [0, 1, -2, -1, 2, 1, 2, -2, 0, -2, -2, 1, -2]
        """
        n = _exact_int(n, "n")
        if not self._is_minimal():
            return self.minimal_model().anlist(n)
        a = [0] * (max(n, 0) + 1)
        if n >= 1:
            a[1] = 1
        disc = int(self.discriminant())
        aps = {p: self._ap_bad(p) if t is None else t for p, t in _engine_ap(_ap.aplist, self._a, n)} if n >= 2 else {}
        for p, apv in aps.items():
            good = disc % p != 0
            # a_{p^k}
            pk, prev, cur = p, 1, apv
            while pk <= n:
                a[pk] = cur
                prev, cur = cur, (apv * cur - p * prev) if good else apv * cur
                pk *= p
        # multiplicativity
        for m in range(2, n + 1):
            if a[m] != 0 or m in aps:
                continue
            q, k = None, m
            for p in aps:
                if k % p == 0:
                    q = p
                    break
            if q is None:
                continue
            pk = 1
            while k % q == 0:
                k //= q
                pk *= q
            if k > 1:
                a[m] = a[pk] * a[k]
        return a

    def Np(self, p):
        """The number of points of the reduction mod the prime p, the singular one of a bad reduction among them:
        p + 1 - a_p.

        EXAMPLES::

            sage: E = EllipticCurve([-1, 1]); [E.Np(p) for p in [2, 23, 31, 10^9 + 7]]
            [3, 23, 35, 1000009476]
            sage: E.Np(4)
            Traceback (most recent call last):
            ...
            ArithmeticError: p must be prime
        """
        from sage_all import Integer, is_prime
        if not isinstance(p, int) or not is_prime(p):
            raise ArithmeticError("p must be prime")
        return Integer(p + 1 - int(self.ap(p)))

    def an(self, n):
        """The n-th coefficient of the L-series.

        EXAMPLES::

            sage: EllipticCurve('11a1').an(25)
            -4
            sage: EllipticCurve('11a1').an(2*(10^12 + 39)), EllipticCurve('11a1').an(AA(2))
            (-3478820, -2)
            sage: EllipticCurve('11a1').an(5/2)  # sagebrush only
            Traceback (most recent call last):
            ...
            TypeError: n must be an integer, not 5/2
        """
        if isinstance(n, (str, bytes)):
            n = _pari_text(n)
            if "/" in n:
                n = _qfrac(n)
        from _sage_real import _is_algebraic
        if _is_algebraic(n):
            from sage_all import ZZ
            n = ZZ(n)  # (Sage's an takes AA(2) and QQbar(2), its ap doesn't)
        n = _exact_index(n, "n")
        if n <= 0:
            return 0
        if not self._is_minimal():
            return self.minimal_model().an(n)
        # a_n is multiplicative, with a_{p^(k+1)} = a_p a_{p^k} - p a_{p^(k-1)}
        # at a good p, and a_p^k at a bad one
        from sage_all import factor
        disc = int(self.discriminant())
        r = 1
        for p, k in factor(n):
            ap = self.ap(p)
            prev, cur = 0, 1
            for _ in range(k):
                prev, cur = cur, ap * cur - (p * prev if disc % p else 0)
            r *= cur
        return r

    def sato_tate_moments(self, n, kmax=4):
        """(number of good primes p <= n, [mean (a_p^2/p)^k, k = 1..kmax]);
        a sagebrush extension (1, 2, 5, 14, ... for non-CM curves).

        EXAMPLES::

            sage: EllipticCurve('11a1').sato_tate_moments(10^4)  # sagebrush only
            (1228, [0.9914529326087385, 1.9367905170996187, 4.7107981374954235, 12.841340031077893])
        """
        if not self._integral:
            return self.minimal_model().sato_tate_moments(n, kmax)
        return _ap.moments(self._a, int(n), int(kmax))

    def base_extend(self, R):
        """The curve with the a-invariants mapped into R: QQ (or ZZ, which
        takes integral ones and gives a curve over QQ, as in Sage) or a prime field GF(p) / Zmod(p); a reduction
        that is singular is an ArithmeticError, as in Sage.

        EXAMPLES::

            sage: E = EllipticCurve('37a'); E.base_extend(GF(7))
            Elliptic Curve defined by y^2 + y = x^3 + 6*x over Finite Field of size 7
            sage: E.change_ring(GF(7)).order(), E.base_extend(QQ) == E
            (9, True)
            sage: E.base_extend(GF(37))
            Traceback (most recent call last):
            ...
            ArithmeticError: y^2 + y = x^3 + 36*x defines a singular curve
            sage: E.base_extend(RR)
            Elliptic Curve defined by y^2 + 1.00000000000000*y = x^3 - 1.00000000000000*x over Real Field with 53 bits of precision
            sage: E.base_extend(CC)  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: elliptic curves over Complex Field with 53 bits of precision are not available in Sagebrush yet
        """
        from _sage_poly import QQ, ZZ
        if R is QQ or R is ZZ:
            if R is ZZ and not self._integral:
                raise TypeError("no conversion of this rational to integer")
            return EllipticCurve_rational_field(list(self._a))
        if _is_RR(R):
            # (the curves over RR: a module of their own, loaded on first use)
            import _sage_ec_rr
            return _sage_ec_rr.elliptic_curve(self._a)
        import _sage_ec_ff
        if type(R).__name__ in ("FiniteField_ext", "NumberField_absolute"):
            return EllipticCurve(R, self.a_invariants())
        if not _sage_ec_ff._is_modp_ring(R):
            raise NotImplementedError("elliptic curves over %s are not available in Sagebrush yet" % (R,))
        a = self._a if self._integral else [R(c.numerator) / R(c.denominator) for c in self._a]
        return _sage_ec_ff.elliptic_curve(R, a)

    def change_ring(self, R):
        """The same as base_extend(R).

        EXAMPLES::

            sage: EllipticCurve('389a1').change_ring(GF(101)).a_invariants()
            (0, 1, 1, 99, 0)
        """
        return self.base_extend(R)

    def base_ring(self):
        """The field of definition, QQ (B26-F5).

        EXAMPLES::

            sage: EllipticCurve('37a1').base_ring(), EllipticCurve([1, 2]).base_field()
            (Rational Field, Rational Field)
        """
        from sage_all import QQ
        return QQ

    base_field = base_ring

    def plot(self, xmin=None, xmax=None, components='both', **args):
        """The real points, as Sage draws them: the bounded component (if
        any) as one closed line, the unbounded one from its vertex; the x
        range by Sage's rules (both components, the flex points, the
        horizontal tangents).  plot_points, adaptive_tolerance and
        adaptive_recursion are the sampling's; other options go to line().
        Sagebrush's samples are deterministic (Sage's randomize=True
        perturbs its own).

        EXAMPLES::

            sage: E = EllipticCurve([0, -1]); plot(E, rgbcolor=hue(0.7))
            Graphics object consisting of 1 graphics primitive
            sage: E = EllipticCurve('37a'); plot(E)
            Graphics object consisting of 2 graphics primitives
            sage: E.plot(components='bounded'), E.plot(components='unbounded')
            (Graphics object consisting of 1 graphics primitive, Graphics object consisting of 1 graphics primitive)
            sage: EllipticCurve('11a1').plot(components='bounded')
            Traceback (most recent call last):
            ...
            ValueError: no bounded component for this curve
        """
        # (in a module of its own, loaded on first use: the load heap)
        import _sage_ec_plot
        return _sage_ec_plot.plot(self, xmin, xmax, components, **args)

    def __eq__(self, other):
        return isinstance(other, EllipticCurve_rational_field) and other._a == self._a

    def __hash__(self):
        return hash(("EllipticCurve", self._a))

    def __repr__(self):
        return "Elliptic Curve defined by %s over Rational Field" % self._equation()

    def _equation(self):
        a1, a2, a3, a4, a6 = self._a

        def term(c, mono):
            if c == 0:
                return ""
            s = (" + " if c > 0 else " - ") + ("" if abs(c) == 1 else "%s*" % abs(c))
            return s + mono

        lhs = "y^2" + term(a1, "x*y") + term(a3, "y")
        rhs = _poly_repr([str(c) for c in (a6, a4, a2, 1)], "x")
        return "%s = %s" % (lhs, rhs)

    def _latex_(self):
        """The Weierstrass equation, as Sage's latex() writes it (with its
        trailing space).

        EXAMPLES::

            sage: latex(EllipticCurve([1, -1, 0, -79, 289]))
            y^2 + x y = x^{3} - x^{2} - 79 x + 289
            sage: latex(EllipticCurve([3, -2, -1, -5, -8]))
            y^2 + 3 x y - y = x^{3} - 2 x^{2} - 5 x - 8
        """
        a1, a2, a3, a4, a6 = self._a

        def term(c, mono):
            if c == 0:
                return ""
            sign = " + " if c > 0 else " - "
            if not mono:
                return sign + str(abs(c))
            return sign + ("" if abs(c) == 1 else "%s " % abs(c)) + mono

        lhs = "y^2" + term(a1, "x y") + term(a3, "y")
        rhs = "x^{3}" + term(a2, "x^{2}") + term(a4, "x") + term(a6, "")
        return "%s = %s " % (lhs, rhs)


def _iroot12(q):
    """The positive integer u with u^12 = q (a Fraction), or None."""
    if q.denominator != 1 or q <= 0:
        return None
    n = q.numerator
    # integer Newton's method from above (2^ceil(bits/12) > n^(1/12))
    # ends at the floor of the root
    u = 1 << -(-n.bit_length() // 12)
    while True:
        v = (11 * u + n // u ** 11) // 12
        if v >= u:
            break
        u = v
    return u if u ** 12 == n else None


def _kronecker(D, a):
    """The Kronecker symbol (D/a) for a > 0."""
    if a == 1:
        return 1
    r = 1
    while a % 2 == 0:
        a //= 2
        if D % 2 == 0:
            return 0
        if D % 8 in (3, 5):
            r = -r
    # the Jacobi symbol (D/a), a odd
    D %= a
    while D:
        while D % 2 == 0:
            D //= 2
            if a % 8 in (3, 5):
                r = -r
        D, a = a, D
        if D % 4 == 3 and a % 4 == 3:
            r = -r
        D %= a
    return r if a == 1 else 0


def _is_fundamental_discriminant(D):
    if D % 4 == 1:
        return all(D % (q * q) for q in range(3, int(abs(D) ** 0.5) + 2, 2))
    if D % 4 == 0:
        m = D // 4
        return m % 4 in (2, 3) and all(m % (q * q) for q in range(3, int(abs(m) ** 0.5) + 2, 2))
    return False


class EllipticCurveModularSymbol:
    """The modular symbol map r -> [r]^+ of an elliptic curve over Q (see
    EllipticCurve.modular_symbol).

    EXAMPLES::

        sage: f = EllipticCurve('11a1').modular_symbol(); f.sign(), f(2/5)
        (1, -13/10)
    """

    def __init__(self, E):
        self._E = E
        self._Em = E.minimal_model()
        self._N = int(E.conductor())
        self._aps = None
        self._scale = None
        self._zero = None

    def __repr__(self):
        return "Modular symbol with sign 1 over Rational Field attached to %r" % (self._E,)

    def sign(self):
        """1.

        EXAMPLES::

            sage: EllipticCurve('11a1').modular_symbol().sign()
            1
        """
        return 1

    def elliptic_curve(self):
        """The curve.

        EXAMPLES::

            sage: EllipticCurve('11a1').modular_symbol().elliptic_curve()
            Elliptic Curve defined by y^2 + y = x^3 - x^2 - 10*x - 20 over Rational Field
        """
        return self._E

    def base_ring(self):
        """QQ.

        EXAMPLES::

            sage: EllipticCurve('11a1').modular_symbol().base_ring()
            Rational Field
        """
        from sage_all import QQ
        return QQ

    def _raw(self, cusps):
        """X(0:1) and {0, a/b} in the exact map's units (engine)."""
        if self._aps is None:
            # a_q for the good primes up to the Sturm bound [SL2(Z) :
            # Gamma0(N)]/6, which the engine checks all of
            N = self._N
            idx = N
            for q in range(2, N + 1):
                if N % q == 0 and all(q % d for d in range(2, int(q ** 0.5) + 1)):
                    idx = idx // q * (q + 1)
            bound = max(100, -(-idx // 6))
            ps = [p for p in range(2, bound + 1) if all(p % d for d in range(2, int(p ** 0.5) + 1)) and N % p]
            self._aps = [[p, int(a)] for p, a in zip(ps, self._ap_values(ps))]
        r = _call("ec_modsym", n=self._N, aps=self._aps, cusps=[[str(a), str(b)] for a, b in cusps])
        # X(H_1(X_0(N), Z)) = cycles * Z (engine/modsym/src/cycles.rs)
        self._cycles = int(r["cycles"])
        return int(r["zero"]), [int(v) for v in r["values"]]

    def _ap_values(self, ps):
        """a_p for the primes ps (good for E), from one aplist."""
        if not ps:
            return []
        allp = self._Em.aplist(ps[-1])
        primes = [q for q in range(2, ps[-1] + 1) if all(q % d for d in range(2, int(q ** 0.5) + 1))]
        table = dict(zip(primes, allp))
        return [table[p] for p in ps]

    def _normalization(self):
        """(scale, X(0:1)) with Stein and Wuthrich's [a/b]^+ = lambda^+/Omega_E
        = scale ({0, a/b} - X(0:1)) (the symbol {0, a/b} and X in the exact
        map's units)."""
        if self._scale is not None:
            return self._scale, self._zero
        from fractions import Fraction
        zero, _ = self._raw([])
        if zero != 0:
            L = Fraction(self._Em.lseries().L_ratio())
            if L == 0:
                raise ArithmeticError("L(E,1) = 0 but the modular symbol {0, oo} is not: inconsistent data")
            scale = -L / zero
        else:
            scale = self._twist_scale()
        self._scale, self._zero = scale, zero
        return scale, zero

    def _twist_scale(self):
        """The scale from the first fundamental D > 0 prime to N with
        T = sum_a (D/a) {0, a/D} != 0.  Birch's formula sum_a (D/a) [a/D]^+
        = sqrt(D) L(E_D,1)/Omega_E makes scale T = L_ratio(E_D) u with
        u = sqrt(D) Omega_(E_D)/Omega_E, which is exact: E_D and E are
        isomorphic over R (D > 0), so they have the same number of real
        components, and E_D is the minimal model of W: y^2 = x^3 - 27 c4 D^2 x
        - 54 c6 D^3; x = D x', y = D^(3/2) y' takes W to E': y^2 = x^3 - 27 c4
        x - 54 c6, whose periods are Omega_E/6 (E' is E scaled by u = 1/6),
        so W's are Omega_E/(6 sqrt(D)); and minimalizing scales the periods
        by |u_W| = (Delta_W/Delta_(E_D))^(1/12).  So u = |u_W|/6."""
        from fractions import Fraction
        N = self._N
        c4, c6 = (int(c) for c in self._Em.c_invariants())
        for D in range(5, 2000):
            if not _is_fundamental_discriminant(D) or _gcd(D, N) != 1:
                continue
            cusps = [(a, D) for a in range(1, D) if _gcd(a, D) == 1]
            _, vals = self._raw(cusps)
            T = sum(_kronecker(D, a) * v for (a, _), v in zip(cusps, vals))
            if T == 0:
                continue
            ED = self._Em.quadratic_twist(D)
            LD = Fraction(ED.lseries().L_ratio())
            if LD == 0:
                raise ArithmeticError("the twist by %d has L(E_D,1) = 0 but a nonzero twisted modular symbol" % D)
            A, B = -27 * D * D * c4, -54 * D ** 3 * c6
            q = Fraction(-16 * (4 * A ** 3 + 27 * B ** 2), int(ED.discriminant()))
            uw = _iroot12(q)
            if uw is None:
                raise ArithmeticError("Delta_W/Delta_min = %s for the twist by %d is not a 12th power" % (q, D))
            return LD * Fraction(uw, 6) / T
        raise NotImplementedError(
            "no exact normalization for the modular symbol of %r: L(E,1) = 0 and no quadratic twist by a "
            "fundamental D in [5, 2000) prime to N has L(E_D,1) != 0 (this happens for every D when N is a "
            "square and the root number is -1)" % (self._E,))

    def __call__(self, r):
        """[r]^+ for a rational r.

        EXAMPLES::

            sage: f = EllipticCurve('11a1').modular_symbol(); f(1/2), f(3/11)
            (-4/5, 1/2)

        A decimal is the rational number it is written as (its binary
        fraction is another cusp, with another value); a cusp is taken too,
        and the symbol of Infinity is an integral over an empty path::

            sage: EllipticCurve('37a1').modular_symbol()(0.1), f(0.3), f(3/10)
            (0, 1/5, 1/5)
            sage: f(Cusp(1, 3)), f(Cusp(Infinity)), f(oo)
            (-3/10, 0, 0)

        The value at 1/q depends on q modulo the conductor only (Sage 10.10
        has 7/10 for the second)::

            sage: q = 10^18 + 9; f(1/(q % 11)), f(1/q)  # sagebrush only
            (1/5, 1/5)
        """
        from sage_all import QQ
        return QQ(self._plus(r) * self._components())

    def _components(self):
        if not hasattr(self, "_cinf"):
            self._cinf = int(self._Em.real_components())
        return self._cinf

    def _plus(self, r):
        """Stein and Wuthrich's [r]^+ = lambda^+(r) / Omega_E (a Fraction):
        this map's value divided by the number of components of E(R)."""
        from fractions import Fraction
        from _sage_modsym import _Cusp
        if isinstance(r, list) or isinstance(r, tuple) and len(r) == 2 and r[1] == 0:
            raise (TypeError if isinstance(r, list) else ValueError)("unable to convert %r to a cusp" % (r,))
        c = _Cusp(r)
        if c.is_infinity():
            return Fraction(0)
        scale, zero = self._normalization()
        # (x -> x + 1 is in Gamma0(N), so the value depends on c mod 1 only; the engine's cusps are 64-bit)
        _, vals = self._raw([(c._a % c._b, c._b)])
        return scale * (vals[0] - zero)


class _Dokchitser:
    """L(E, s), its derivatives and Dokchitser's check, on balls."""

    def __init__(self, E, prec=53):
        self._E = E
        self._prec = int(prec)
        if self._prec < 1:
            raise ValueError("prec (=%d) must be positive" % self._prec)
        if self._prec > 4096:
            # (the evaluator's limit: past it the digits would be wrong)
            raise NotImplementedError("dokchitser(prec=%d): more than 4096 bits are not available in sagebrush yet" % self._prec)

    def __repr__(self):
        return "Dokchitser L-function of the %r" % (self._E,)

    def _value(self, s, k):
        import _sage_ec as _ec
        return _ec.lseries_number(self._E, s, k, self._prec)

    def __call__(self, s):
        return self._value(s, 0)

    def derivative(self, s, k=1):
        """The k-th derivative L^(k)(E, s)."""
        if int(k) != k or k < 0:
            raise ValueError("k must be a non-negative integer")
        return self._value(s, int(k))

    def check_functional_equation(self):
        """An upper bound for |Lambda_1(s) - Lambda_2(s)| at s = 1/2 + i/5, where
        Lambda_t is the series split at t (t = 1 and t = 9/8): 0 in exact
        arithmetic, tiny when the conductor, root number and coefficients
        are right.  (A wrong one makes the evaluation raise ArithmeticError.)"""
        import _sage_ec as _ec
        from sage_all import RR
        return RR(float(_ec.lseries_values(self._E, complex(0.5, 0.2), 0, self._prec, check="always")["check"]))


class _LSeries:
    def __init__(self, E):
        self._E = E

    def __repr__(self):
        return "Complex L-series of the %r" % (self._E,)

    def __call__(self, s):
        """L(E, s) at any complex s: a real number for real s, else a complex
        one.  By Dokchitser's method on balls
        (engine/ap/src/lfun.rs): the value is enclosed, and the functional
        equation is checked at two splitting points, once for the same
        coefficients and precision.  s is read as dokchitser() reads it; the
        value has 53 bits (dokchitser(prec) gives more).

        EXAMPLES::

            sage: EllipticCurve('11a1').lseries()(1)  # abs tol 1e-12
            0.253841860855911
            sage: EllipticCurve('37a1').lseries()(1)  # abs tol 1e-12
            0.000000000000000
            sage: L = EllipticCurve('11a1').lseries()
            sage: abs(L(1.0) - 0.253841860855911) < 1e-14  # the ball route at s = 1.0
            True

        The completed L-function Lambda(s) = N^(s/2) (2 pi)^(-s) Gamma(s) L(E, s)
        satisfies Lambda(s) = w Lambda(2 - s)::

            sage: E = EllipticCurve('37a1'); L = E.lseries()
            sage: Lam = lambda s: (37**(s/2) * (2*pi)**(-s) * gamma(s) * L(s)).n()
            sage: abs(Lam(0.3 + 4*I) + Lam(1.7 - 4*I)) < 1e-12
            True
        """
        import _sage_ec as _ec
        return _ec.lseries_number(self._E, s)

    def dokchitser(self, prec=53):
        """The L-function as an object with values, derivatives and
        Dokchitser's functional-equation check (engine/ap/src/lfun.rs).

        INPUT:

        - ``prec`` -- (default: 53) the precision in bits, at most 4096.
          Above 53 the values are elements of RealField(prec), or of
          ComplexField(prec) for s not real.

        s is used exactly when it is an integer, a rational whose denominator
        is a power of 2, a float or complex, or an element of a real or
        complex field of any precision.  Any other s (1/3, sqrt(2), pi*I) is
        first rounded to 2 prec + 64 significant bits in each part, and the
        value is L at that rounded s.  A symbolic expression is evaluated
        twice at least, with more bits, until its digits settle; that is no
        proof that they are right, for it can cancel by more than those bits.
        At 53 bits an expression that cannot be evaluated above 53 bits
        (erf(1)) is taken with those.  A decimal literal, or a string
        ("1+2j"), is read by its digits (above 53 bits,
        0.3 is 3/10), except that at 53 bits a literal that is a double is
        that double, and a string's numbers are the nearest doubles;
        RR(3/10) is always its double.

        The error is about 2^-prec relative to |L(E, s)| (a complex value's
        smaller part can have fewer correct digits); where the value cannot
        be told from 0 at prec bits, it is about 2^-prec absolutely.  A tiny
        value that would need more than 4096 bits is a NotImplementedError.

        EXAMPLES::

            sage: L = EllipticCurve('389a1').lseries().dokchitser()
            sage: L.derivative(1, 2)  # abs tol 1e-12
            1.51863300057685
            sage: abs(L.derivative(1, 1)) < 1e-15
            True
            sage: L.check_functional_equation() < 1e-15  # sagebrush only
            True

        More precision, in the value and in s (L(E, -1) = 0)::

            sage: L = EllipticCurve('11a1').lseries().dokchitser(prec=128)
            sage: L(2)
            0.54604803621501351833412666043344433859
            sage: L(2).parent()
            Real Field with 128 bits of precision
            sage: L(-1), L(-1 + 1/2^70)  # sagebrush only
            (0.00000000000000000000000000000000000000, -9.8999150396300708355746345346789632182e-23)
            sage: L(1 + I).parent()
            Complex Field with 128 bits of precision

        The functional equation is checked again whenever the coefficients
        change (this notices most wrong ones, not those that satisfy it too
        or that change nothing at this precision)::

            sage: E = EllipticCurve('11a1'); L = E.lseries().dokchitser()
            sage: L(2)  # abs tol 1e-14
            0.546048036215014
            sage: E._ldata().an[2] = 5  # sagebrush only
            sage: L(2)  # sagebrush only
            Traceback (most recent call last):
            ...
            ArithmeticError: L-function evaluation: CheckFailed
        """
        return _Dokchitser(self._E, prec)

    def L_ratio_interval(self):
        """(lo, hi): exact Fractions with lo <= L(E,1)/Omega_E <= hi, proved
        (L(E,1) and Omega_E enclosed on balls, engine/ap); (0, 0) when the
        root number is -1.

        EXAMPLES::

            sage: lo, hi = EllipticCurve('11a1').lseries().L_ratio_interval()  # sagebrush only
            sage: lo <= 1/5 <= hi, float(hi - lo) < 1e-15  # sagebrush only
            (True, True)
        """
        import _sage_ec as _ec
        from fractions import Fraction
        E = self._E
        lv = _ec.l_value_ball(E._ldata())
        if lv is None:
            raise ArithmeticError("the root number of %r is not decided by the enclosures" % (E,))
        w, lo, hi = lv
        if w == -1:
            return Fraction(0), Fraction(0)  # the functional equation
        om = _ec.real_period_ball(E.minimal_model()._a)
        return _ec._iv_quotient(lo, hi, *om)

    def L_ratio(self, proof=False):
        """L(E,1)/Omega_E as an exact rational: the one multiple of 1/D,
        D = 2 #E(Q)_tors^2, in the proved interval L_ratio_interval() (no
        floating-point recognition, the systematic review's R2-EC-F2).

        PREMISE: the denominator divides D.  Classically this is not known
        for every curve: Manin-Drinfeld gives only rationality; for an
        optimal curve with Manin constant c the denominator divides
        2 c #E(Q)_tors (c is conjectured to be 1, proved in many cases), and
        another curve in the isogeny class can need a factor of an isogeny
        degree.  It follows for every E with L(E,1) != 0 from the full BSD
        formula in analytic rank 0 (L(E,1)/Omega = #Sha prod c_p / #T^2, so
        the denominator divides #T^2), which is claimed for analytic rank
        <= 1 in "Exact Birch-Swinnerton-Dyer Formula from Low Selmer
        Corank" (OpenAI, October 2026: unrefereed, not yet formalized;
        _BSD_RANK_LE_1).  Given the premise the answer is proved, 0 included.  With
        ``proof=True`` only premise-free answers are returned (0 when the
        root number is -1); others raise NotImplementedError.

        EXAMPLES::

            sage: EllipticCurve('11a1').lseries().L_ratio()
            1/5
            sage: EllipticCurve('37a1').lseries().L_ratio()
            0
            sage: EllipticCurve([1, 1, 0, -1154, -15345]).lseries().L_ratio()
            9/4
        """
        import math
        from sage_all import QQ
        E = self._E
        xlo, xhi = self.L_ratio_interval()
        if xlo == xhi == 0:
            return QQ(0)
        if proof:
            raise NotImplementedError("L_ratio(proof=True): the denominator bound 2 #E(Q)_tors^2 is a premise for this "
                                      "curve (it follows from %s); L_ratio_interval() is proved" % _BSD_RANK_LE_1)
        T = int(E.torsion_order())
        D = 2 * T * T
        ks = range(math.ceil(xlo * D), math.floor(xhi * D) + 1)
        if len(ks) == 0:
            raise ArithmeticError("L(E,1)/Omega in [%r, %r] is not a rational with denominator dividing %d" % (float(xlo), float(xhi), D))
        if len(ks) > 1:
            raise ArithmeticError("L(E,1)/Omega in [%r, %r]: the enclosure is too wide to identify it" % (float(xlo), float(xhi)))
        return QQ((ks[0], D))


class _Sha:
    def __init__(self, E):
        self._E = E

    def __repr__(self):
        return "Tate-Shafarevich group for the %r" % (self._E,)

    def an(self):
        """The analytic order of Sha, from the Birch and Swinnerton-Dyer
        formula, in analytic rank 0 or 1.

        What is proved and what is assumed: the BSD quotient's interval is
        proved (an_interval(); L(E,1) or L'(E,1), Omega_E and the height on
        balls).  Reading an integer off it assumes, in rank 0, the
        denominator premise of L_ratio(), and in rank 1 that E.gens()[0]
        generates E(Q)/tors and that the quotient is an integer; that it is
        the order of Sha is the BSD formula.  All of these except the
        generator follow from the full BSD formula in analytic rank <= 1
        claimed in "Exact Birch-Swinnerton-Dyer Formula from Low Selmer
        Corank" (OpenAI, October 2026: unrefereed, not yet formalized;
        _BSD_RANK_LE_1).

        EXAMPLES::

            sage: EllipticCurve('11a1').sha().an()
            1
            sage: EllipticCurve('571a1').sha().an()
            4
            sage: EllipticCurve('37a1').sha().an()
            1
            sage: EllipticCurve([1, 1, 0, -1154, -15345]).sha().an()
            9
        """
        import math
        from sage_all import QQ, Integer
        from fractions import Fraction
        E = self._E
        T = int(E.torsion_order())
        w, xlo, xhi = self._quotient()
        if w == -1:
            ks = range(max(1, math.ceil(xlo)), math.floor(xhi) + 1)
            if len(ks) != 1:
                raise ArithmeticError("Sha_an in [%r, %r] is not a unique positive integer: is E.gens()[0] a generator?" % (float(xlo), float(xhi)))
            return Integer(ks[0])
        q = E.lseries().L_ratio()
        if q == 0:
            raise NotImplementedError("Sha.an() in analytic rank >= 2 is not implemented")
        s = Fraction(int(q.numerator()), int(q.denominator())) * T * T / E.tamagawa_product()
        return Integer(s.numerator) if s.denominator == 1 else QQ((s.numerator, s.denominator))

    def an_interval(self):
        """(lo, hi): exact Fractions enclosing the BSD quotient
        L^(r)(E,1) #E(Q)_tors^2 / (r! Omega_E Reg prod c_p) for analytic rank
        r = 0 or 1 (Reg from E.gens()[0] in rank 1), proved given those
        points.

        EXAMPLES::

            sage: lo, hi = EllipticCurve('11a1').sha().an_interval()  # sagebrush only
            sage: lo <= 1 <= hi  # sagebrush only
            True
        """
        return self._quotient()[1:]

    def _quotient(self):
        import _sage_ec as _ec
        E = self._E
        T = int(E.torsion_order())
        c = int(E.tamagawa_product())
        lv = _ec.l_value_ball(E._ldata())
        if lv is None:
            raise ArithmeticError("the root number of %r is not decided by the enclosures" % (E,))
        w, lo, hi = lv
        if w == -1:
            if lo <= 0 <= hi:
                raise NotImplementedError("Sha.an(): L'(E,1) is not shown nonzero (analytic rank >= 3?)")
            # L'(E,1) = Omega Reg #Sha prod c_p / #E(Q)_tors^2, Reg the
            # height of E.gens()[0], everything on balls
            P = E.gens()[0]
            m = E.minimal_model()
            hlo, hhi = _ec.canonical_height_ball(m._a, m._to_min(P), E._bad())
            om = _ec.real_period_ball(m._a)
            return (-1,) + _ec._iv_quotient(lo * T * T, hi * T * T, om[0] * hlo * c, om[1] * hhi * c)
        xlo, xhi = E.lseries().L_ratio_interval()
        if xlo <= 0 <= xhi:
            raise NotImplementedError("Sha.an(): L(E,1) is not shown nonzero (analytic rank >= 2?)")
        return (1, xlo * T * T / c, xhi * T * T / c)


def _m_log(x):
    import math
    return math.log(x)


class _RealMatrix:
    """A small matrix of real numbers, printed as Sage prints matrices over RR."""

    def __init__(self, rows):
        self._rows = [list(map(float, r)) for r in rows]

    def __repr__(self):
        from sage_all import RR
        if not self._rows:
            return "[]"
        cells = [[repr(RR(x)) for x in r] for r in self._rows]
        w = [max(len(cells[i][j]) for i in range(len(cells))) for j in range(len(cells[0]))] if cells else []
        return "\n".join("[" + " ".join(c.rjust(w[j]) for j, c in enumerate(r)) + "]" for r in cells)

    def __getitem__(self, ij):
        from sage_all import RR
        i, j = ij
        return RR(self._rows[i][j])

    def nrows(self):
        """The number of rows.

        EXAMPLES::

            sage: E = EllipticCurve('389a1')
            sage: E.height_pairing_matrix([E(-1, 1), E(0, 0)]).nrows()
            2
        """
        return len(self._rows)

    def det(self):
        """The determinant.

        EXAMPLES::

            sage: E = EllipticCurve('389a1')
            sage: E.height_pairing_matrix([E(-1, 1), E(0, 0)]).det()  # abs tol 1e-12
            0.152460177943144
        """
        import _sage_ec as _ec
        from sage_all import RR
        M = [r[:] for r in self._rows]
        n = len(M)
        d = 1.0
        for i in range(n):
            piv = max(range(i, n), key=lambda k: abs(M[k][i]))
            if M[piv][i] == 0:
                return RR(0)
            if piv != i:
                M[i], M[piv] = M[piv], M[i]
                d = -d
            d *= M[i][i]
            for k in range(i + 1, n):
                f = M[k][i] / M[i][i]
                for j in range(i, n):
                    M[k][j] -= f * M[i][j]
        return RR(d)

    determinant = det


class EllipticCurvePoint:
    """A rational point on an elliptic curve over QQ (None = the point at infinity).

    EXAMPLES::

        sage: E = EllipticCurve('37a1')
        sage: P = E(0, 0); P
        (0 : 0 : 1)
        sage: P + P, 2*P, -P, P - P
        ((1 : 0 : 1), (1 : 0 : 1), (0 : -1 : 1), (0 : 1 : 0))
    """

    def __init__(self, E, P, group=None):
        self._E = E
        self._P = P
        # (a torsion subgroup's element has that group as its parent, as
        # in Sage; None: the curve's group of points)
        self._group = group

    def curve(self):
        """The curve the point is on (a torsion subgroup's element has
        none, as in Sage: element() is the point).

        EXAMPLES::

            sage: EllipticCurve('37a1')(0, 0).curve()
            Elliptic Curve defined by y^2 + y = x^3 - x over Rational Field
        """
        return self._E

    def parent(self):
        """The group of points of its curve (each curve its own, B26-F2), or
        the torsion subgroup an element belongs to.

        EXAMPLES::

            sage: E = EllipticCurve('37a1'); E(0, 0).parent()
            Abelian group of points on Elliptic Curve defined by y^2 + y = x^3 - x over Rational Field
            sage: E(0).parent() == EllipticCurve('11a1')(0).parent()
            False
            sage: E(0, 0).parent()(0)
            (0 : 1 : 0)
        """
        if self._group is not None:
            return self._group
        from _sage_ec_ff import point_set
        return point_set(self._E)

    def element(self):
        """The point itself, in the curve's group of points.

        EXAMPLES::

            sage: EllipticCurve('11a1').torsion_subgroup().gens()[0].element()
            (5 : 5 : 1)
        """
        return EllipticCurvePoint(self._E, self._P)

    def __bool__(self):
        """False only for the point at infinity, as in Sage (B26-F1).

        EXAMPLES::

            sage: E = EllipticCurve('37a1'); bool(E(0)), bool(E(0, 0))
            (False, True)
        """
        return self._P is not None

    def _new(self, P, other=None):
        # (within one torsion subgroup the result stays in it; with a point
        # of the curve's group it is a point of that group, as in Sage)
        g = self._group if other is None or other._group == self._group else None
        Q = EllipticCurvePoint(self._E, P)
        return Q if g is None else g._element(Q)

    def __add__(self, other):
        import _sage_ec as _ec
        from _sage_ec_ff import _zero_scalar
        if _zero_scalar(other):
            # (the integer 0 is the identity, as in Sage: P + 0, sum([P, Q]))
            return self
        if not isinstance(other, EllipticCurvePoint) or other._E._a != self._E._a:
            raise TypeError("points on different curves cannot be added")
        return self._new(_ec.add(self._E._a, self._P, other._P), other)

    def __radd__(self, other):
        from _sage_ec_ff import _zero_scalar
        if _zero_scalar(other):
            return self
        return NotImplemented

    def __neg__(self):
        import _sage_ec as _ec
        return self._new(_ec.neg(self._E._a, self._P))

    def __sub__(self, other):
        from _sage_ec_ff import _zero_scalar
        if _zero_scalar(other):
            return self
        return self + (-other)

    def __rsub__(self, other):
        from _sage_ec_ff import _zero_scalar
        if _zero_scalar(other):
            return -self
        return NotImplemented

    def _multiplier(self, n, left):
        # (a torsion subgroup's element takes integers only, as Sage's: a
        # rational, even 2/1, has no common parent with the group)
        from fractions import Fraction
        if self._group is not None and isinstance(n, Fraction) and not isinstance(n, int):
            names = ("'%r'" % (self._group,), "'Rational Field'")
            raise TypeError("unsupported operand parent(s) for *: %s and %s" % (names if left else names[::-1]))
        return _exact_int(n, "a multiplier")

    def __mul__(self, n):
        import _sage_ec as _ec
        return self._new(_ec.mul(self._E._a, self._multiplier(n, True), self._P))

    def __rmul__(self, n):
        import _sage_ec as _ec
        return self._new(_ec.mul(self._E._a, self._multiplier(n, False), self._P))

    def __eq__(self, other):
        if isinstance(other, (int, float)):
            from _sage_ec_ff import _zero_scalar
            return self._P is None and _zero_scalar(other)
        return isinstance(other, EllipticCurvePoint) and other._E == self._E and other._P == self._P

    def __hash__(self):
        return hash(("pt", self._E._a, self._P))

    def _same_curve(self, other, op):
        # (points on different curves are not ordered, as in Sage: ECTORS-ENG-2)
        if tuple(self._E._a) != tuple(other._E._a):
            raise TypeError("unsupported operand parent(s) for %s: 'Abelian group of points on %r' and 'Abelian group of points on %r'" % (op, self._E, other._E))

    def _keys(self, other):
        # Within one torsion subgroup use group coordinates. For curve
        # points the identity precedes affine points ordered by x then y.
        if self._group is not None and other._group == self._group:
            return self._coordinates, other._coordinates
        return (self._P is not None, self._P), (other._P is not None, other._P)

    def _projective(self):
        # (the projective coordinates (x, y, 1), or (0, 1, 0))
        from fractions import Fraction
        return (Fraction(0), Fraction(1), Fraction(0)) if self._P is None else (self._P[0], self._P[1], Fraction(1))

    def __lt__(self, other):
        """The identity first, then affine points by x and y.

        EXAMPLES::

            sage: sorted(EllipticCurve('14a1').torsion_subgroup().points())
            [(0 : 1 : 0), (1 : -1 : 1), (2 : -5 : 1), (2 : 2 : 1), (9 : -33 : 1), (9 : 23 : 1)]
        """
        if not isinstance(other, EllipticCurvePoint):
            return NotImplemented
        self._same_curve(other, "<")
        a, b = self._keys(other)
        return a < b

    def __le__(self, other):
        if not isinstance(other, EllipticCurvePoint):
            return NotImplemented
        self._same_curve(other, "<=")
        a, b = self._keys(other)
        return a <= b

    def __gt__(self, other):
        if not isinstance(other, EllipticCurvePoint):
            return NotImplemented
        self._same_curve(other, ">")
        a, b = self._keys(other)
        return a > b

    def __ge__(self, other):
        if not isinstance(other, EllipticCurvePoint):
            return NotImplemented
        self._same_curve(other, ">=")
        a, b = self._keys(other)
        return a >= b

    def is_zero(self):
        """Whether this is the point at infinity.

        EXAMPLES::

            sage: E = EllipticCurve('37a1')
            sage: E(0).is_zero(), E(0, 0).is_zero()
            (True, False)
        """
        return self._P is None

    def _coord(self, t):
        from sage_all import QQ
        return QQ((t.numerator, t.denominator))

    def xy(self):
        """The affine coordinates (x, y).

        EXAMPLES::

            sage: EllipticCurve('37a1')(0, 0).xy()
            (0, 0)
            sage: (3*EllipticCurve('37a1')(0, 0)).xy()
            (-1, -1)
        """
        return self._affine()

    def _affine(self):
        if self._P is None:
            raise ZeroDivisionError("the point at infinity has no affine coordinates")
        return (self._coord(self._P[0]), self._coord(self._P[1]))

    def _coords(self):
        # (a torsion element: its coordinates in the group's basis, as in
        # Sage's tuple(g); a point: projective (x : y : z))
        if self._group is not None:
            return self._coordinates
        if self._P is None:
            return (self._coord(0), self._coord(1), self._coord(0))
        return (self._coord(self._P[0]), self._coord(self._P[1]), self._coord(1))

    def __getitem__(self, i):
        return self._coords()[i]

    def __iter__(self):
        return iter(self._coords())

    def __len__(self):
        if self._group is not None:
            raise TypeError("object of type 'EllipticCurveTorsionSubgroup_with_category.element_class' has no len()")
        return 3

    def __repr__(self):
        if self._P is None:
            return "(0 : 1 : 0)"
        x, y = self._affine()
        return "(%s : %s : 1)" % (x, y)

    def order(self, algorithm=None):
        """The order of the point (+Infinity for a point of infinite order).
        ``algorithm`` is one of Sage's names (see the points over GF(p)).

        EXAMPLES::

            sage: EllipticCurve('11a1')(5, 5).order()
            5
            sage: EllipticCurve('37a1')(0, 0).order()
            +Infinity
        """
        import _sage_ec as _ec
        from _sage_ec_ff import _check_order_algorithm
        from sage_all import Integer
        _check_order_algorithm(algorithm)
        if self._P is None:
            return Integer(1)
        n = _ec.point_order(self._E._a, self._P)
        if n == 0:
            from sage_all import oo
            return oo
        return Integer(n)

    additive_order = order

    def has_finite_order(self):
        """Whether the point has finite order.

        EXAMPLES::

            sage: EllipticCurve('11a1')(5, 5).has_finite_order()
            True
            sage: EllipticCurve('37a1')(0, 0).has_finite_order()
            False
        """
        import _sage_ec as _ec
        return self._P is None or _ec.point_order(self._E._a, self._P) != 0

    def division_points(self, n):
        """Rational preimages under multiplication by n.

        One division point and the rational kernel give an entire fibre.
        Work one prime at a time on the minimal equation.
        """
        import _sage_ec as ec
        n = _exact_int(n, "n")
        E = self._E
        if not n:
            return [E(0)] if not self else []
        m = E.minimal_model()
        pts = [m._to_min(self if n > 0 else -self)]
        for p, e in ec._factor_int(abs(n)):
            kernel = [T._P for T in m.torsion_points() if not p*T]
            for _ in range(e):
                out = []
                for R in pts:
                    Q = ec.divide_point(m._a, R, p)
                    if Q is not None or R is None:
                        out.extend(ec.add(m._a, Q, T) for T in kernel)
                pts = out
        return sorted(EllipticCurvePoint(E, m._move_to(P, E) if m != E else P) for P in pts)

    def height(self):
        """The canonical (Neron-Tate) height, normalized as in Sage and Cremona's tables.

        EXAMPLES::

            sage: EllipticCurve('37a1')(0, 0).height()  # abs tol 1e-12
            0.0511114082399688
            sage: EllipticCurve('389a1')(-1, 1).height()  # abs tol 1e-12
            0.686667083305587
        """
        import _sage_ec as _ec
        from sage_all import RR
        m = self._E.minimal_model()
        P = m._to_min(self)
        if _ec.point_order(m._a, P):
            from sage_all import QQ
            return QQ(0)
        lo, hi = _ec.canonical_height_ball(m._a, P, self._E._bad())
        return RR(float((lo + hi) / 2))


def _RR():
    from _sage_lang import _RealField
    return _RealField()


def _is_RR(R):
    return type(R).__name__ == "_RealField"


def _coefficients(a):
    if len(a) == 2:
        return (0, 0, 0, a[0], a[1])
    if len(a) != 5:
        raise ValueError("sequence of coefficients must have length 2 or 5")
    return tuple(a)


def EllipticCurve_from_j(j, minimal_twist=True):
    """Construct an elliptic curve with the given j-invariant."""
    return EllipticCurve(j=j, minimal_twist=minimal_twist)


def EllipticCurve(x=None, y=None, j=None, minimal_twist=True):
    """Construct from two or five coefficients, a rational j-invariant,
    or a bundled Cremona label (conductor below 1000 or 5077). A coefficient
    list can be preceded by a base field. Extension-field point counts support
    fields of order at most 4096.

    EXAMPLES::

        sage: EllipticCurve([0, 0, 1, -1, 0])
        Elliptic Curve defined by y^2 + y = x^3 - x over Rational Field
        sage: EllipticCurve([-1, 0])
        Elliptic Curve defined by y^2 = x^3 - x over Rational Field
        sage: EllipticCurve('11a1')
        Elliptic Curve defined by y^2 + y = x^3 - x^2 - 10*x - 20 over Rational Field
        sage: EllipticCurve('37a')
        Elliptic Curve defined by y^2 + y = x^3 - x over Rational Field
        sage: EllipticCurve('99999a1')  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: Cremona label '99999a1': sagebrush's table has the curves of conductor < 1000; this one is not available in sagebrush yet
        sage: EllipticCurve('11z1')  # sagebrush only
        Traceback (most recent call last):
        ...
        ValueError: unknown Cremona label '11z1'
    """
    from _sage_ec_qq import construct
    return construct(x, y, j, minimal_twist)


# ------------------------------------------------------------------ newforms

# The theorem behind the default (conditional) answers of L_ratio() and
# Sha.an() in analytic rank <= 1; its status is stated in their docstrings
# and errors.  Change it here (and there) once the result is refereed or
# formalized.
_BSD_RANK_LE_1 = ('the full BSD formula in analytic rank <= 1, claimed in "Exact Birch-Swinnerton-Dyer '
                  'Formula from Low Selmer Corank" (OpenAI, October 2026: unrefereed, not yet formalized)')

# The rank part of BSD over Q (rank E(Q) = ord_{s=1} L(E,s)) and the finiteness
# of Sha, proved December 19 2026 (preprints in github.com/openai/math, with Lean
# formalizations in its lean/OAI/NumberTheory/BSD).  With the p-parity theorem of
# T. and V. Dokchitser (finite Sha gives rank = (1 - w)/2 mod 2), the rank of
# every E/Q is computable: see EllipticCurve_rational.rank().
_OPENAI_MATH = "https://github.com/openai/math/blob/main/preprints/"
_BSD_RANK_EQ_ORD = ('"On the Birch and Swinnerton-Dyer Conjecture for elliptic curves over Q" (December 19 2026, '
                    + _OPENAI_MATH + 'On-the-Birch-and-Swinnerton-Dyer-Conjecture-for-elliptic-curves-over-Q-December-19-2026/paper.pdf)')
_SHA_FINITE = ('"Finiteness of Tate-Shafarevich groups of abelian varieties over number fields" (December 19 2026, '
               + _OPENAI_MATH + 'Finiteness-of-Tate-Shafarevich-groups-of-abelian-varieties-over-number-fields-December-19-2026/paper.pdf)')
_BSD_LEAN = "https://github.com/openai/math/tree/main/lean/OAI/NumberTheory/BSD"


def _nonneg(n):
    """n as a nonnegative int index (IndexError otherwise, as in Sage)."""
    if isinstance(n, bool) or int(n) != n:
        raise TypeError("index must be an integer, not %r" % (n,))
    n = int(n)
    if n < 0:
        raise IndexError("coefficient index %d must be nonnegative" % n)
    return n


def _qexp(coeffs, prec):
    """sum coeffs[n-1] q^n + O(q^prec), as Sage prints a power series."""
    terms = []
    if prec - 1 > len(coeffs):
        raise ValueError("only %d coefficients are known" % len(coeffs))
    for n in range(1, prec):
        a = coeffs[n - 1]
        if a == 0:
            continue
        mono = "q" if n == 1 else "q^%d" % n
        coef = "" if abs(a) == 1 else "%d*" % abs(a)
        terms.append((a < 0, coef + mono))
    s = ""
    for i, (neg, t) in enumerate(terms):
        s += ("-" if neg else "") + t if i == 0 else (" - " if neg else " + ") + t
    return (s + " + " if s else "") + "O(q^%d)" % prec


class NewformOrbit:
    """A Galois orbit of newforms (LMFDB's newform orbit): its label,
    dimension over QQ, trace form and the characteristic polynomial over QQ
    of the Hecke operator T that separates the orbits (a sagebrush
    extension; Sage itself has no such object).

    EXAMPLES::

        sage: o = newform_orbits(23)[0]; o  # sagebrush only
        23.2.a.a (dimension 2): 2*q - q^2 - q^4 - 2*q^5 + O(q^6)
        sage: o.dimension(), o.charpoly()  # sagebrush only
        (2, x^2 + x - 1)
    """

    def __init__(self, N, k, chi, data, T):
        self._N, self._k, self._chi = N, k, chi
        self._letter = data["letter"]
        self._dim = data["dim"]
        self._traces = data["traces"]
        self._charpoly = data["charpoly"]
        self._T = T

    def _known(self, n):
        """The traces through a_n, computing more when needed (an unknown
        coefficient is never treated as zero)."""
        if n > len(self._traces):
            from _sage_modforms import _series_space
            _series_space("Newform coefficients", 2 * n, 1)
            more = newform_orbits(self._chi or self._N, self._k, prec=max(2 * n, 100))
            o = [m for m in more if m._letter == self._letter][0]
            self._traces = o._traces
        return self._traces

    def label(self):
        """LMFDB's label N.k.a.x (for the trivial character).

        EXAMPLES::

            sage: newform_orbits(23)[0].label()  # sagebrush only
            '23.2.a.a'
        """
        return "%d.%d.a.%s" % (self._N, self._k, self._letter) if self._chi is None else None

    def level(self):
        """The level.

        EXAMPLES::

            sage: newform_orbits(23)[0].level()  # sagebrush only
            23
        """
        return self._N

    def weight(self):
        """The weight.

        EXAMPLES::

            sage: newform_orbits(23)[0].weight()  # sagebrush only
            2
        """
        return self._k

    def dimension(self):
        """The dimension of the orbit (the degree of its coefficient field).

        EXAMPLES::

            sage: newform_orbits(23)[0].dimension()  # sagebrush only
            2
        """
        return self._dim

    def traces(self, n=None):
        """[tr a_1, ..., tr a_n] (traces down to QQ of the coefficients).

        EXAMPLES::

            sage: newform_orbits(23)[0].traces(10)  # sagebrush only
            [2, -1, 0, -1, -2, -5, 2, 0, 4, 6]
        """
        if n is None:
            return self._known(0)[: len(self._traces)]
        n = _nonneg(n)
        return self._known(n)[:n]

    def trace_form(self, prec=6):
        """The trace form: the sum of the conjugate newforms, as a q-expansion.

        EXAMPLES::

            sage: newform_orbits(23)[0].trace_form(8)  # sagebrush only
            '2*q - q^2 - q^4 - 2*q^5 - 5*q^6 + 2*q^7 + O(q^8)'
        """
        return _qexp(self._known(prec - 1), prec)

    def hecke_operator(self):
        """T as [(q, r)]: T = sum r T_q.

        EXAMPLES::

            sage: newform_orbits(23)[0].hecke_operator()  # sagebrush only
            [(2, 1), (3, 1)]
        """
        return list(self._T)

    def charpoly(self, var="x"):
        """The characteristic polynomial of T on this orbit (irreducible over QQ).

        EXAMPLES::

            sage: newform_orbits(23)[0].charpoly()  # sagebrush only
            x^2 + x - 1
        """
        from _sage_poly import PolynomialRing, ZZ
        return PolynomialRing(ZZ, var)(self._charpoly)

    def __repr__(self):
        name = self.label() or "Newform orbit %d.%d.%s" % (self._N, self._k, self._letter)
        return "%s (dimension %d): %s" % (name, self._dim, self.trace_form())


def newform_orbits(group=1, weight=2, prec=100):
    """The Galois orbits of newforms in S_k^new(N, [chi]), in LMFDB order
    (dimension, then trace form), with their trace forms to q^prec:
    computed (and proven) by the Sagebrush engine.

    EXAMPLES::

        sage: newform_orbits(23)  # sagebrush only
        [23.2.a.a (dimension 2): 2*q - q^2 - q^4 - 2*q^5 + O(q^6)]
        sage: [f.dimension() for f in newform_orbits(389)]  # sagebrush only
        [1, 2, 3, 6, 20]
    """
    from sage_all import ZZ
    N, chi = _group_and_char(group)
    weight = int(ZZ(weight))  # (2.5 was taken as 2)
    d = _mf.newforms(N, weight, chi=chi, bound=int(prec))
    return [NewformOrbit(N, weight, chi, o, d["T"]) for o in d["newforms"]]


class Newform:
    """A normalized newform over its Hecke eigenvalue field.

    EXAMPLES::

        sage: f = Newforms(11, names='a')[0]; f
        q - 2*q^2 - q^3 + 2*q^4 + q^5 + O(q^6)
        sage: f[2], f.coefficients(5)
        (-2, [1, -2, -1, 2, 1])
    """

    def __init__(self, orbit, name=None):
        from sage_all import QQ
        self._o = orbit
        if orbit.dimension() == 1:
            self._field, self._coords = QQ, None
        else:
            from _sage_modforms import _eigenbasis
            self._field, self._coords = _eigenbasis(orbit, name)
        self._coeffs = []

    def __setstate__(self, state):
        from _sage_modforms import _restore_newform
        _restore_newform(self, state)

    def _known(self, n):
        if self._coords is None:
            return self._o._known(n)
        import _sage_modforms as forms
        return forms._known(self, n)

    def level(self):
        """The level.

        EXAMPLES::

            sage: Newforms(11, names='a')[0].level()
            11
        """
        return self._o._N

    def weight(self):
        """The weight.

        EXAMPLES::

            sage: Newforms(11, names='a')[0].weight()
            2
        """
        return self._o._k

    def coefficients(self, X):
        """[a_1, ..., a_X] for an integer X; for any other X, the
        coefficients a_n for n in X (a rational number is one index).

        EXAMPLES::

            sage: f = Newforms(11, names='a')[0]
            sage: f.coefficients(10)
            [1, -2, -1, 2, 1, 2, -2, 0, -2, -2]
            sage: f.coefficients([1, 3]), f.coefficients(QQ(2))
            ([1, -1], [-2])
            sage: f.coefficients(QQ(-1))
            Traceback (most recent call last):
            ...
            IndexError: n must be a positive integer

        A fractional index is refused, as f[7/3] is (Sage 10.10 truncates it
        here: a_2)::

            sage: f.coefficients(QQ(7)/3)  # sagebrush only
            Traceback (most recent call last):
            ...
            TypeError: no conversion of this rational to integer
        """
        import _sage_modforms as forms
        return forms._newform_coefficients(self, X)

    def __getitem__(self, n):
        """a_n (0 for n = 0 or -1); a slice gives a list
        without trailing zeros, as Sage's.

        EXAMPLES::

            sage: f = Newforms(11, names='a')[0]
            sage: f[2], parent(f[2]), f[0], f[-1], f[1:4]
            (-2, Rational Field, 0, 0, [1, -2, -1])
        """
        from sage_all import ZZ
        if isinstance(n, slice):
            from _sage_modforms import _form_slice
            return _form_slice(self, n)
        from _sage_modforms import _index
        n = _index(n)  # (as Sage: QQ(2) and 2.0 are 2, 5/2 is refused)
        if n <= 0:
            _prec_arg(n + 1)
            return self._field(0)
        return self._field(self._known(n)[n - 1])

    def _key(self):
        return (self._o._N, self._o._k, _char_key(self._o._chi), self._o._letter, self._field)

    def __eq__(self, other):
        # (the same newform, however made: Newforms(11)[0] == Newforms(Gamma0(11))[0])
        if isinstance(other, ModularFormElement):
            return other == self
        return isinstance(other, Newform) and other._key() == self._key()

    def _rational_coeffs(self, prec):
        return [_Fr(0)] + [_Fr(int(a)) for a in self._known(prec - 1)[:prec - 1]]

    def __ne__(self, other):
        return not self == other

    __hash__ = None  # (unhashable, as Sage's)

    def q_expansion(self, prec=6):
        """The q-expansion to the given precision (6 for None): a series over the eigenvalue field.

        EXAMPLES::

            sage: f = Newforms(11, names='a')[0]; s = f.q_expansion(8); s
            q - 2*q^2 - q^3 + 2*q^4 + q^5 + 2*q^6 - 2*q^7 + O(q^8)
            sage: s.parent(), s.prec(), s[3]
            (Power Series Ring in q over Rational Field, 8, -1)
            sage: latex(f.q_expansion(4))
            q - 2 q^{2} -  q^{3} + O(q^{4})
        """
        from sage_all import ZZ
        from _sage_series import PowerSeriesRing, Series
        if prec is None:
            prec = 6  # (the default precision, as Sage's; it was O(q^0))
        prec = int(ZZ(prec))  # (as Sage: True is 1, "3" and 2.0 are 3 and 2; 2.5 and 1/2 are refused)
        if prec < 0:
            raise ValueError("prec (= %d) must be nonnegative" % prec)
        n = max(prec - 1, 0)
        coeffs = self._known(n)
        if n > len(coeffs):
            raise ValueError("only %d coefficients are known" % len(coeffs))
        return Series(PowerSeriesRing(self._field, "q"), 1, coeffs[:n], prec)

    qexp = q_expansion

    def coefficient(self, n):
        """The eigenvalue of T_n for positive n."""
        # (Sage takes a bytearray here, though not in a list)
        return self.coefficients([bytes(n) if isinstance(n, bytearray) else n])[0]

    def is_cuspidal(self):
        """A newform is a cusp form."""
        return True

    def hecke_eigenvalue_field(self):
        """The field generated by the Hecke eigenvalues.

        EXAMPLES::

            sage: Newforms(11, names='a')[0].hecke_eigenvalue_field()
            Rational Field
        """
        return self._field

    def label(self):
        """The LMFDB label of the newform's Galois orbit.

        EXAMPLES::

            sage: Newforms(11, names='a')[0].label()  # sagebrush only
            '11.2.a.a'
        """
        return self._o.label()

    def __repr__(self):
        return repr(self.q_expansion(6))


def Newforms(group, weight=2, base_ring=None, names=None):
    """The newforms of weight k, naming the eigenvalue fields with names.
    Non-rational fields require trivial character. Their generator is a_2
    if that generates the field; else it need not be Sage's.

    EXAMPLES::

        sage: Newforms(11, names='a')
        [q - 2*q^2 - q^3 + 2*q^4 + q^5 + O(q^6)]
        sage: Newforms(23, names='a')[0].coefficients(3)
        [1, a0, -2*a0 - 1]
    """
    if base_ring is not None and repr(base_ring) != "Rational Field":
        if _is_finite_field(base_ring):
            raise ValueError("Space cannot be defined over %r" % (base_ring,))
        raise NotImplementedError("Newforms: base_ring %r is not supported" % (base_ring,))
    orbits = newform_orbits(group, weight, prec=20)
    from _sage_modforms import _newforms
    return _newforms(orbits, names)


def __getattr__(name):
    # (characters were defined here: pickles made then name this module)
    if name in ("DirichletCharacter", "DirichletGroup"):
        import _sage_dirichlet
        return getattr(_sage_dirichlet, name)
    # (pickles of eta products look up the class here)
    if name == "_EtaProduct":
        from _sage_modforms import _EtaProduct
        return _EtaProduct
    raise AttributeError("module '_sage_modular' has no attribute '%s'" % name)
