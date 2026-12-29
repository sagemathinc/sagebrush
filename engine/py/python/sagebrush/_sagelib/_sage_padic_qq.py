"""Unramified extensions of Qp and Zp: Sage's Qq(p^f, prec, names='t'),
Zq, and Qp(p).extension(f, names='t') for a monic f that is irreducible
modulo p.  Loaded on first use (Qq, Zq, or an unramified modulus).

An element is p^v (u_0 + u_1 t + ... + u_(f-1) t^(f-1)) + O(p^(v + r)), the
unit part known modulo p^r: its integer coefficients are kept modulo p^r,
not all divisible by p.  Arithmetic is that of integer polynomials modulo
the defining polynomial F and p^r; units are inverted by Newton's iteration
from their inverse in the residue field F_q (u^(q - 2) there).  Frobenius
sends t to the root of F congruent to t^p (Hensel's lemma), the trace and
norm are those of the matrix of multiplication, and the Teichmuller lift of
x is the limit of x^(q^n).  Sage serves only as a black-box oracle.
"""

import sys as _sys
from fractions import Fraction as _F

from _padic import PrecisionError
from _sage_padic import _prec_arg


def _sa():
    import sage_all
    return sage_all


def _vp(n, p):
    """v_p of a nonzero integer or Fraction."""
    n = _F(n)
    a, b, v = n.numerator, n.denominator, 0
    while a % p == 0:
        a //= p
        v += 1
    while b % p == 0:
        b //= p
        v -= 1
    return v


# ------------------------------------------------------------------ polynomials modulo F and p^k

def _mulmod(A, B, F, m):
    """A*B modulo the monic F (degree f) and m, for lists of length f."""
    f = len(F) - 1
    prod = [0] * (2 * f - 1)
    for i, a in enumerate(A):
        if a:
            for j, b in enumerate(B):
                prod[i + j] += a * b
    for k in range(2 * f - 2, f - 1, -1):
        c = prod[k] % m
        if c:
            for i in range(f):
                prod[k - f + i] -= c * F[i]
    return [x % m for x in prod[:f]]


def _powmod(A, n, F, m):
    r = [1] + [0] * (len(F) - 2)
    while n:
        if n & 1:
            r = _mulmod(r, A, F, m)
        n >>= 1
        if n:
            A = _mulmod(A, A, F, m)
    return r


def _inverse(U, F, p, r):
    """The inverse of the unit U modulo F and p^r."""
    q = p ** (len(F) - 1)
    y = _powmod([x % p for x in U], q - 2, F, p)
    k = 1
    while k < r:
        k = min(2 * k, r)
        m = p ** k
        e = _mulmod(U, y, F, m)
        e = [(2 if i == 0 else 0) - x for i, x in enumerate(e)]
        y = _mulmod(y, e, F, m)
    return y


def _mult_matrix(U, F):
    """The matrix (rows: coordinates of U t^j) of multiplication by U."""
    f = len(F) - 1
    rows, cur = [], list(U)
    for j in range(f):
        rows.append(cur)
        # cur * t modulo F
        top = cur[-1]
        cur = [0] + cur[:-1]
        cur = [c - top * F[i] for i, c in enumerate(cur)]
    return rows


def _det(M):
    """The determinant of an integer matrix (Bareiss)."""
    M = [list(r) for r in M]
    n, sign, prev = len(M), 1, 1
    for k in range(n - 1):
        if M[k][k] == 0:
            for i in range(k + 1, n):
                if M[i][k]:
                    M[k], M[i] = M[i], M[k]
                    sign = -sign
                    break
            else:
                return 0
        for i in range(k + 1, n):
            for j in range(k + 1, n):
                M[i][j] = (M[i][j] * M[k][k] - M[i][k] * M[k][j]) // prev
        prev = M[k][k]
    return sign * M[n - 1][n - 1]


# ------------------------------------------------------------------ values

class _V:
    """p^v U + O(p^(v + r)); r = 0: the inexact zero O(p^v); r = None: 0."""

    __slots__ = ("v", "U", "r")

    def __init__(self, v, U, r):
        self.v, self.U, self.r = v, U, r

    def is_exact_zero(self):
        return self.r is None

    def is_zero(self):
        return self.r is None or self.r == 0

    def absprec(self):
        return None if self.r is None else self.v + self.r


def _make(P, W, v, N):
    """p^v W (W: integers or Fractions) known to absolute precision N
    (None: exact, then capped at P's relative precision)."""
    p, cap, f = P._p, P._prec, P._f
    W = [_F(x) for x in W] + [_F(0)] * (f - len(W))
    nz = [x for x in W if x]
    if not nz:
        return _V(None, None, None) if N is None else _V(N, None, 0)
    w = min(_vp(x, p) for x in nz)
    v += w
    if N is not None and v >= N:
        return _V(N, None, 0)
    r = cap if N is None else min(cap, N - v)
    m = p ** r
    s = _F(p) ** w
    U = [0 if not x else (lambda y: y.numerator * pow(y.denominator, -1, m) % m)(x / s) for x in W]
    return _V(v, U, r)


# ------------------------------------------------------------------ parents

_PARENTS = {}


def _parent(p, E, prec, name, field, mode, varname="x"):
    """The one parent for this data (E: the exact coefficients of the
    modulus, varname: its variable), so parents compare by identity."""
    key = (p, tuple(E), prec, name, field, mode, varname)
    if key not in _PARENTS:
        _PARENTS[key] = (UnramifiedExtensionField if field else UnramifiedExtensionRing)(*key)
    return _PARENTS[key]


def _conway(p, f):
    import _sage_ff
    return [int(c) for c in _sage_ff.conway_polynomial(p, f).list()]


def _names(names):
    if names is None:
        raise TypeError("You must specify the name of the generator.")
    if isinstance(names, (tuple, list)):
        if len(names) != 1:
            raise ValueError("expected one generator name, not %d" % len(names))
        names = names[0]
    return str(names)


def _prec(n):
    """A parent's precision, a positive integer (never truncated)."""
    n = _prec_arg(n)
    n = 20 if n is None else n
    if n < 0:
        raise ValueError("the precision must be positive, not %d" % n)
    if n == 0:
        raise PrecisionError("the precision must be positive")
    return n


def _qq(q, prec, field, modulus, names, print_mode, kwds):
    sa = _sa()
    q = sa.ZZ(q)
    if q == 0:
        raise ArithmeticError("factorization of 0 is not defined")
    p, f = (int(c) for c in sa.is_prime_power(q, get_data=True))
    if f == 0:
        raise ValueError("q must be a prime power")
    prec = _prec(prec)
    if f == 1:
        return (sa.Qp if field else sa.Zp)(p, prec, print_mode=print_mode)
    name = _names(names)
    if kwds:
        raise NotImplementedError("Qq options %s are not available in sagebrush yet" % ", ".join(sorted(kwds)))
    mode = print_mode or "series"
    if mode not in ("series", "terse", "val-unit"):
        if mode == "digits":
            raise ValueError("digits printing mode only usable for totally ramified extensions with p at most the length of the alphabet (default 62).  Try using print_mode = 'bars' instead.")
        raise NotImplementedError("the print mode %r of unramified extensions is not available in sagebrush yet" % (mode,))
    E, varname = (_conway(p, f), "x") if modulus is None else _modulus_list(modulus, p, f)
    return _parent(p, E, prec, name, field, mode, varname)


def Qq(q, prec=None, type="capped-rel", modulus=None, names=None, print_mode=None, **kwds):
    """The unramified extension of Qp of degree f, q = p^f (Qp itself for
    f = 1), by the Conway polynomial by default.

    EXAMPLES::

        sage: K.<t> = Qq(25, 5); K
        5-adic Unramified Extension Field in t defined by x^2 + 4*x + 2
        sage: t^2, 1/t, t + 1/5
        ((t + 3) + (4*t + 4)*5 + (4*t + 4)*5^2 + (4*t + 4)*5^3 + (4*t + 4)*5^4 + O(5^5), (2*t + 3) + (2*t + 4)*5 + (2*t + 4)*5^2 + (2*t + 4)*5^3 + (2*t + 4)*5^4 + O(5^5), 5^-1 + t + O(5^4))
        sage: Qq(5, 3)
        5-adic Field with capped relative precision 3
    """
    if type != "capped-rel":
        raise NotImplementedError("Qq of type %r is not available in sagebrush yet" % (type,))
    return _qq(q, prec, True, modulus, names, print_mode, kwds)


def Zq(q, prec=None, type="capped-rel", modulus=None, names=None, print_mode=None, **kwds):
    """The unramified extension of Zp of degree f, q = p^f.

    EXAMPLES::

        sage: Z.<s> = Zq(25, 4); Z
        5-adic Unramified Extension Ring in s defined by x^2 + 4*x + 2
        sage: s + 5, (5*s)^-1
        (s + 5 + O(5^4), (2*s + 3)*5^-1 + (2*s + 4) + (2*s + 4)*5 + (2*s + 4)*5^2 + O(5^3))
    """
    if type != "capped-rel":
        raise NotImplementedError("Zq of type %r is not available in sagebrush yet" % (type,))
    return _qq(q, prec, False, modulus, names, print_mode, kwds)


def _modulus_list(modulus, p, f):
    """The coefficients and the variable of a p-integral modulus of degree f
    irreducible mod p (its leading coefficient a unit).

    EXAMPLES::

        sage: R.<y> = QQ[]
        sage: Qq(25, 4, modulus=y^2 - 1/2, names='w')
        5-adic Unramified Extension Field in w defined by y^2 - 1/2
        sage: Qq(25, 4, modulus=y^2 - 1, names='w')
        Traceback (most recent call last):
        ...
        ValueError: the modulus must be 5-integral, with a unit leading coefficient, and irreducible modulo 5
        sage: Qq(25, 4, modulus=y^3 + y + 1, names='w')
        Traceback (most recent call last):
        ...
        ValueError: the modulus must have degree 2

    The coefficients of a p-adic polynomial are the simplest rationals within
    their own precision, as for Qp(p).extension::

        sage: P = Qp(3, 4); x = P['x'].gen()
        sage: Qq(9, 4, names='t', modulus=x^2 - P(1/2, 2)).modulus(exact=True)
        x^2 - 1/2
        sage: Qq(9, 4, names='t', modulus=x^2 + 1 + x^3 - x^3).modulus(exact=True)
        x^2 + 1
    """
    from _sage_padic_ext import _poly_coefficients
    cs, varname, k = _poly_coefficients(modulus, p)
    if len(cs) - 1 != f:
        raise ValueError("the modulus must have degree %d" % f)
    if k is not None:
        cs = simplest(modulus._c[:len(cs)], p)
    if not is_unramified(cs, p):
        raise ValueError("the modulus must be %d-integral, with a unit leading coefficient, and irreducible modulo %d" % (p, p))
    return _exact(cs), varname


def _exact(cs):
    return [int(c) if _F(c).denominator == 1 else _F(c) for c in cs]


def is_unramified(coeffs, p):
    """Whether the rational coefficients give a p-integral polynomial of
    degree >= 2 irreducible modulo p, its leading coefficient a unit."""
    if len(coeffs) < 3 or any(_F(c).denominator % p == 0 for c in coeffs) or _F(coeffs[-1]).numerator % p == 0:
        return False
    g = _sa().GF(p)["x"]([_F(c).numerator * pow(_F(c).denominator, -1, p) % p for c in coeffs])
    return g.is_irreducible()


def _rational(c, m):
    """The rational n/d congruent to c modulo m with |n| and d at most
    sqrt(m/2) (at most one is), or else c's residue in [0, m)."""
    from math import gcd, isqrt
    c = _F(c)
    c = c.numerator * pow(c.denominator, -1, m) % m
    b = isqrt(m // 2)
    (r0, t0), (r1, t1) = (m, 0), (c, 1)
    while r1 > b:
        q = r0 // r1
        (r0, t0), (r1, t1) = (r1, t1), (r0 - q * r1, t0 - q * t1)
    if t1 and abs(t1) <= b and gcd(r1, t1) == 1 and gcd(t1, m) == 1:
        return _F(r1, t1)
    return _F(c)


def simplest(cs, p):
    """The simplest rationals for the p-adic coefficients cs, each within its
    own precision: p^v times the unit part's (_rational)."""
    out = []
    for c in cs:
        if c is None or c.is_zero():
            out.append(0)
            continue
        v = int(c.valuation())
        out.append(_rational(_F(c.lift()) / _F(p) ** v, p ** (int(c.precision_absolute()) - v)) * _F(p) ** v)
    return out


def extension(base, coeffs, name, varname, k):
    """base.extension(f) for f p-integral, irreducible modulo p.

    EXAMPLES::

        sage: R.<y> = QQ[]; E.<w> = Qp(5, 4).extension(y^2 - 1/2); E
        5-adic Unramified Extension Field in w defined by y^2 - 1/2
        sage: w.norm(), w.trace(), w^2 == 1/2
        (2 + 2*5 + 2*5^2 + 2*5^3 + O(5^4), O(5^4), True)

    The coefficients of a p-adic polynomial are read as the simplest
    rationals within their own precision, the least of which caps the
    extension's::

        sage: Q = Qp(5, 4); z = Q['z'].gen(); E.<w> = Q.extension(z^2 - Q(1/2, 3)); E, w^2
        (5-adic Unramified Extension Field in w defined by z^2 - 1/2, 3 + 2*5 + 2*5^2 + O(5^3))
        sage: Q.extension(z^2 - 25*z - 2, names='a').modulus(exact=True)
        z^2 - 25*z - 2
    """
    prec = int(base.precision_cap())
    if k is not None:
        if coeffs[-1] != 1:
            raise NotImplementedError("unramified extensions by a polynomial with inexact coefficients that is not monic are not available in sagebrush yet")
        if k < 1:
            raise PrecisionError("not enough precision on the coefficients to define an unramified extension")
        prec = min(prec, k)
    p = int(base.prime())
    mode = base._mode if hasattr(base, "_mode") else "series"
    mode = mode if mode in ("series", "terse", "val-unit") else "series"
    return _parent(p, _exact(_F(c) / coeffs[-1] for c in coeffs), prec, name, base.is_field(), mode, varname)


class UnramifiedExtensionGeneric:
    """Qq(p^f) or Zq(p^f): Qp or Zp adjoined a root t of a monic F of
    degree f irreducible modulo p, capped relative precision.  _E is the
    given modulus; _F is the monic one modulo p^prec, in integers, which
    determines every unit part (they are known modulo p^prec at most)."""

    def __init__(self, p, E, prec, name, field, mode, varname):
        self._key = (p, E, prec, name, field, mode, varname)
        self._p, self._E, self._f = p, E, len(E) - 1
        m = p ** prec
        self._F = [c if isinstance(c, int) else c.numerator * pow(c.denominator, -1, m) % m for c in _exact(_F(c) / E[-1] for c in E)]
        self._prec, self._name, self._field, self._mode = prec, name, field, mode
        self._varname = varname
        self._frob = None

    def __repr__(self):
        return "%d-adic Unramified Extension %s in %s defined by %s" % (
            self._p, "Field" if self._field else "Ring", self._name, self._exact_modulus())

    def _exact_modulus(self):
        sa = _sa()
        R = sa.ZZ if all(isinstance(c, int) for c in self._E) else sa.QQ
        return sa.PolynomialRing(R, self._varname)([R(c) for c in self._E])

    def _latex_(self):
        from _sage_poly import _latex_variable_name
        return "%s[%s]" % (self.ground_ring()._latex_(), _latex_variable_name(self._name))

    def __reduce__(self):
        return _parent, self._key

    def __hash__(self):
        return hash(("Qq", self._key))

    def __eq__(self, o):
        return self is o

    def __ne__(self, o):
        return self is not o

    # ------------------------------------------------------------ queries
    def prime(self):
        """p.

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); K.prime(), K.degree(), K.e(), K.f(), K.precision_cap()
            (5, 2, 1, 2, 5)
        """
        return _sa().Integer(self._p)

    residue_characteristic = prime

    def precision_cap(self):
        return _sa().Integer(self._prec)

    def degree(self):
        return _sa().Integer(self._f)

    absolute_degree = relative_degree = f = inertia_degree = absolute_f = degree

    def e(self):
        return _sa().Integer(1)

    absolute_e = ramification_index = e

    def is_field(self, proof=True):
        return self._field

    def is_exact(self):
        return False

    def characteristic(self):
        return _sa().Integer(0)

    def ground_ring(self):
        """Qp or Zp, with the same precision cap.

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); K.ground_ring()
            5-adic Field with capped relative precision 5
        """
        sa = _sa()
        mode = None if self._mode == "series" else self._mode
        return (sa.Qp if self._field else sa.Zp)(self._p, self._prec, print_mode=mode)

    base_ring = base = ground_ring

    def _with(self, field):
        return self if self._field == field else _parent(*self._key[:4], field, *self._key[5:])

    def fraction_field(self):
        return self._with(True)

    def integer_ring(self):
        return self._with(False)

    def residue_field(self):
        """F_q, generated by the residue of t (named t0).

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); K.residue_field()
            Finite Field in t0 of size 5^2
        """
        return _sa().GF(self._p ** self._f, self._name + "0", modulus=[c % self._p for c in self._F])

    residue_class_field = residue_field

    def defining_polynomial(self, exact=False):
        """F, over ZZ (exact=True) or over the ground ring to precision cap.

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); K.modulus()
            (1 + O(5^5))*x^2 + (4 + O(5^5))*x + 2 + O(5^5)
        """
        if exact:
            return self._exact_modulus()
        import _sage_padic_ext
        B = self.ground_ring()
        R = _sage_padic_ext.PolynomialRing_padic(B, self._varname)
        return R([B(c, self._prec) for c in self._E])

    modulus = defining_polynomial

    def gen(self, n=0):
        if n != 0:
            raise IndexError("only one generator")
        return self._element(_make(self, [0, 1], 0, None))

    def gens(self):
        return (self.gen(),)

    def ngens(self):
        return 1

    def _first_ngens(self, k):
        return self.gens()[:k]

    def uniformizer(self):
        return self(self._p)

    def uniformizer_pow(self, n):
        """p^n (0 for n = +Infinity).

        EXAMPLES::

            sage: K.<t> = Qq(9, 2); K.uniformizer_pow(2), K.uniformizer_pow(Infinity)
            (3^2 + O(3^4), 0)
        """
        if n == _sa().infinity:
            return self.zero()
        return self(_sa().Integer(self._p) ** n)

    def zero(self):
        return self._element(_V(None, None, None))

    def one(self):
        return self(1)

    def random_element(self):
        import random
        m = self._p ** self._prec
        return self._element(_make(self, [random.randrange(m) for _ in range(self._f)], 0, None))

    def teichmuller(self, x, prec=None):
        """The Teichmuller lift of the residue of x: the root of unity (or
        0) congruent to x, the limit of x^(q^n).

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); K.teichmuller(t)
            t + (2*t + 3)*5 + (4*t + 4)*5^2 + 2*5^3 + (4*t + 4)*5^4 + O(5^5)
            sage: K.teichmuller(2)
            2 + 5 + 2*5^2 + 5^3 + 3*5^4 + O(5^5)
            sage: K.teichmuller(t.residue(), 2), K.teichmuller(5, 2), K.teichmuller(5)
            (t + (2*t + 3)*5 + O(5^2), O(5^2), 0)
        """
        x = self(x)._x
        prec = _prec_arg(prec)
        if not x.is_exact_zero() and (x.v < 0 or x.r == 0 and x.v < 1):
            raise ValueError("the Teichmuller lift needs an element whose residue is known")
        if prec is not None and prec <= 0:
            raise ValueError("the precision of a Teichmuller lift must be positive")
        if x.is_exact_zero() or x.v > 0:
            return self.zero() if prec is None else self._element(_V(prec, None, 0))
        n = self._prec if prec is None else prec
        if n > self._prec:
            raise PrecisionError("the precision of a Teichmuller lift is at most the parent's, %d" % self._prec)
        p, q, m = self._p, self._p ** self._f, self._p ** n
        y = [c % p for c in x.U]
        for _ in range(n):
            y = _powmod(y, q, self._F, m)
        return self._element(_make(self, y, 0, n))

    def __getitem__(self, names):
        raise NotImplementedError("polynomial rings over unramified extensions are not available in sagebrush yet")

    def _element(self, x):
        return UnramifiedExtensionElement(self, x)

    # --------------------------------------------------------- conversion
    def __call__(self, x=0, absprec=None, relprec=None):
        """An integer, rational, element of Qp or Zp, or of an unramified
        extension by the same polynomial; a list gives the coefficients
        of the powers of the generator.

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); K(3), K(1/5), K(Qp(5, 3)(7)), K([1, 2])
            (3 + O(5^5), 5^-1 + O(5^4), 2 + 5 + O(5^3), (2*t + 1) + O(5^5))

        A negative precision is kept, as by Zp::

            sage: Z.<u> = Zq(9, 3); Z(1, -1), Z(1, -1) + 1, Zp(3, 3)(1, -1)
            (O(3^-1), O(3^-1), O(3^-1))
        """
        absprec, relprec = _prec_arg(absprec), _prec_arg(relprec)
        v = self._convert(x)
        # (before any truncation: 1/5 to no digits is still not integral;
        # the ring's own O(p^-1) = self(1, -1) stays)
        if not self._field and not v.is_exact_zero() and v.v < 0 and getattr(x, "_parent", None) is not self:
            raise ValueError("element has negative valuation")
        if relprec is not None and not v.is_zero():
            n = v.v + int(relprec)
            absprec = n if absprec is None else min(int(absprec), n)
        if absprec is not None:
            v = _add_bigoh(self, v, int(absprec))
        return self._element(v)

    def _convert(self, x):
        sa = _sa()
        if isinstance(x, UnramifiedExtensionElement):
            P = x._parent
            if (P._p, P._E) != (self._p, self._E):
                raise TypeError("no conversion between %r and %r" % (P, self))
            y = x._x
            if y.is_zero() or y.r <= self._prec:
                return y
            return _V(y.v, [c % self._p ** self._prec for c in y.U], self._prec)
        if type(x).__name__ == "pAdicCappedRelativeElement":
            if int(x.parent().prime()) != self._p:
                raise TypeError("no conversion between %r and %r" % (x.parent(), self))
            if x._x.is_exact_zero():
                return _V(None, None, None)
            return _make(self, [_F(x._x.lift())], 0, int(x.precision_absolute()))
        if isinstance(x, (list, tuple)):
            if len(x) > self._f:
                raise ValueError("a list of at most %d coefficients is needed, not %d" % (self._f, len(x)))
            out = _V(None, None, None)
            g = self.gen()._x
            pw = _make(self, [1], 0, None)
            for c in x:
                out = _add(self, out, _mul(self, self._convert(c), pw))
                pw = _mul(self, pw, g)
            return out
        if type(x).__name__.startswith("IntegerMod"):
            from _sage_padic import _prime_power_exponent
            n = _prime_power_exponent(x.modulus(), self._p)
            return _make(self, [int(x.lift())], 0, n)
        ff = _sys.modules.get("_sage_ff")
        if ff is not None and isinstance(x, ff.FiniteFieldElement):
            return self._lift_residue(x)
        if isinstance(x, (int, _F)):
            return _make(self, [x], 0, None)
        try:
            # (a real number is read as Qp reads it: 0.2 is 1/5)
            y = self.ground_ring().fraction_field()(x)._x
        except TypeError:
            raise TypeError("cannot convert %r to %r" % (x, self))
        if y.is_exact_zero():
            return _V(None, None, None)
        return _make(self, [_F(y.lift())], 0, y.v + y.r)

    def _lift_residue(self, x):
        """The element x of the residue field (or of F_p), known modulo p."""
        k = x.parent()
        if int(k.characteristic()) != self._p:
            raise TypeError("no conversion between %r and %r" % (k, self))
        if int(k.degree()) == 1:
            return _make(self, [int(x)], 0, 1)
        if k != self.residue_field():
            raise NotImplementedError("conversion from %r, not the residue field of %r" % (k, self))
        return _make(self, [int(c) for c in x.polynomial().list()], 0, 1)

    def __contains__(self, x):
        try:
            return bool(self(x) == x)
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            return False


class UnramifiedExtensionField(UnramifiedExtensionGeneric):
    pass


class UnramifiedExtensionRing(UnramifiedExtensionGeneric):
    pass


# ------------------------------------------------------------------ arithmetic on values

def _add_bigoh(P, x, n):
    if x.is_exact_zero():
        return _V(n, None, 0)
    if x.absprec() <= n:
        return x
    if x.v >= n:
        return _V(n, None, 0)
    r = n - x.v
    return _V(x.v, [c % P._p ** r for c in x.U], r)


def _add(P, x, y):
    if x.is_exact_zero():
        return y
    if y.is_exact_zero():
        return x
    N = min(x.absprec(), y.absprec())
    if x.is_zero() or y.is_zero():
        z = y if x.is_zero() else x
        return _add_bigoh(P, z, N)
    v = min(x.v, y.v)
    p = P._p
    W = [a * p ** (x.v - v) + b * p ** (y.v - v) for a, b in zip(x.U, y.U)]
    return _make(P, W, v, N)


def _neg(P, x):
    if x.is_zero():
        return x
    m = P._p ** x.r
    return _V(x.v, [(-c) % m for c in x.U], x.r)


def _mul(P, x, y):
    if x.is_exact_zero() or y.is_exact_zero():
        return _V(None, None, None)
    if x.is_zero() or y.is_zero():
        v = (x.v if x.is_zero() else x.v) + (y.v if y.is_zero() else y.v)
        return _V(v, None, 0)
    r = min(x.r, y.r)
    return _V(x.v + y.v, _mulmod(x.U, y.U, P._F, P._p ** r), r)


def _inv(P, x):
    if x.is_exact_zero():
        raise ZeroDivisionError("cannot divide by zero")
    if x.is_zero():
        raise PrecisionError("cannot divide by an element indistinguishable from zero")
    return _V(-x.v, _inverse(x.U, P._F, P._p, x.r), x.r)


# ------------------------------------------------------------------ elements

class UnramifiedExtensionElement:
    """p^v (unit) + O(p^N) in an unramified extension.

    EXAMPLES::

        sage: K.<t> = Qq(25, 5); a = (1 + 2*t + 5*t^2)/(3 + 5*t); a
        (4*t + 2) + t*5 + 5^2 + O(5^5)
        sage: a.valuation(), a.residue(), a.frobenius()
        (0, 4*t0 + 2, (t + 1) + (3*t + 3)*5 + (4*t + 4)*5^2 + (4*t + 4)*5^3 + (4*t + 4)*5^4 + O(5^5))
        sage: a.trace(), a.norm()
        (3 + 3*5 + O(5^5), 4 + 3*5 + 5^2 + 4*5^3 + 4*5^4 + O(5^5))
    """

    _sb_ring_element = True

    def __init__(self, parent, x):
        self._parent, self._x = parent, x

    def parent(self):
        return self._parent

    # ------------------------------------------------------------ printing
    def __repr__(self):
        return self._repr_()

    def __str__(self):
        return self._repr_()

    def _repr_(self, latex=False):
        P, x = self._parent, self._x
        p = P._p
        if x.is_exact_zero():
            return "0"
        big = _bigoh(p, x.absprec(), latex)
        if x.r == 0:
            return big
        mode = P._mode
        if mode == "series":
            s = _series(P, x, latex)
        elif mode == "terse":
            s = _terse(P, x, latex)
        else:
            s = _val_unit(P, x, latex)
        return s + " + " + big

    def _latex_(self):
        return self._repr_(latex=True)

    # ------------------------------------------------------------ queries
    def valuation(self, p=None):
        """The p-adic valuation (+Infinity for 0, the absolute precision for
        an inexact zero).

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); (5*t).valuation(), K(0, 3).valuation(), (t/25).ordp()
            (1, 3, -2)
        """
        if p is not None and p != self._parent._p:
            raise ValueError("the valuation is the one at %d, not at %r" % (self._parent._p, p))
        x = self._x
        if x.is_exact_zero():
            return _sa().Infinity
        return _sa().Integer(x.v)

    ordp = valuation

    def precision_absolute(self):
        x = self._x
        return _sa().Infinity if x.is_exact_zero() else _sa().Integer(x.absprec())

    def precision_relative(self):
        x = self._x
        return _sa().Integer(0 if x.r is None else x.r)

    def unit_part(self):
        """The element over p^valuation.

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); (25*t + 125).unit_part()
            t + 5 + O(5^5)
        """
        x = self._x
        if x.is_exact_zero():
            raise ValueError("unit part of 0 not defined")
        if x.is_zero():
            return self._parent._element(_V(0, None, 0))
        return self._parent._element(_V(0, list(x.U), x.r))

    def is_zero(self, absprec=None):
        """Whether the element is 0 to its precision, or modulo p^absprec
        (PrecisionError when its precision doesn't tell).

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); K(0, 2).is_zero(), K(0, 2).is_zero(2), K(5).is_zero(1), K(5).is_zero(2)
            (True, True, True, False)
            sage: K(0, 2).is_zero(3)
            Traceback (most recent call last):
            ...
            _padic.PrecisionError: not enough precision to determine whether the element is 0 modulo 5^3
        """
        x = self._x
        if absprec is None or x.is_exact_zero():
            return x.is_zero()
        n = _prec_arg(absprec)
        if n is None:
            return False
        if x.r == 0 and x.v < n:
            raise PrecisionError("not enough precision to determine whether the element is 0 modulo %d^%d" % (self._parent._p, n))
        return x.v >= n

    def __bool__(self):
        return not self._x.is_zero()

    def is_unit(self):
        x = self._x
        if self._parent._field:
            return not x.is_zero()
        return not x.is_zero() and x.v == 0

    def add_bigoh(self, n):
        """self + O(p^n), in the field for n < 0.

        EXAMPLES::

            sage: Z.<u> = Zq(9, 3); a = Z(1).add_bigoh(-1); a, a.parent().is_field(), a + 1
            (O(3^-1), True, O(3^-1))
        """
        n = _prec_arg(n)
        if n is None:
            return self
        P = self._parent if n >= 0 else self._parent.fraction_field()
        return P._element(_add_bigoh(P, self._x, n))

    def residue(self, absprec=1, field=None, check_prec=True):
        """The image in the residue field F_q.

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); ((1 + 2*t + 5*t^2)/(3 + 5*t)).residue(), (5*t).residue()
            (4*t0 + 2, 0)
        """
        if absprec != 1:
            raise NotImplementedError("residue() with absprec > 1 for unramified extensions is not available (as in Sage)")
        x, P = self._x, self._parent
        k = P.residue_field()
        if x.is_zero():
            if x.r == 0 and x.v < 0:
                raise ValueError("element must have non-negative valuation in order to compute residue.")
            if x.r == 0 and x.v < 1:
                raise PrecisionError("not enough precision known in order to compute residue.")
            return k(0)
        if x.v < 0:
            raise ValueError("element must have non-negative valuation in order to compute residue.")
        if x.v > 0:
            return k(0)
        return k([c % P._p for c in x.U])

    def polynomial(self, var="x"):
        """The polynomial over the ground ring whose value at the generator
        is this element.

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); ((1 + 2*t + 5*t^2)/(3 + 5*t)).polynomial()
            (4 + 5 + O(5^5))*x + 2 + 5^2 + O(5^5)
        """
        import _sage_padic_ext
        P, x = self._parent, self._x
        B = P.ground_ring()
        R = _sage_padic_ext.PolynomialRing_padic(B, var)
        if x.is_zero():
            return R.zero()
        U = list(x.U)
        while not U[-1]:
            U.pop()
        return R([B(_F(c) * _F(P._p) ** x.v, x.absprec()) for c in U])

    def frobenius(self, arithmetic=True):
        """The image under the Frobenius automorphism (arithmetic: the lift
        of y -> y^p; otherwise its inverse).

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); t.frobenius()
            (4*t + 1) + (4*t + 4)*5 + (4*t + 4)*5^2 + (4*t + 4)*5^3 + (4*t + 4)*5^4 + O(5^5)
            sage: t.frobenius().frobenius() == t
            True

        Frobenius is an isometry, so the image is known to the same
        precision::

            sage: K(5, 3).frobenius()
            5 + O(5^3)
        """
        P, x = self._parent, self._x
        if x.is_zero():
            return self
        theta = _frobenius_image(P, x.r)
        if not arithmetic:
            k = P._f - 1
        else:
            k = 1
        U = list(x.U)
        m = P._p ** x.r
        for _ in range(k):
            out, pw = [0] * P._f, [1] + [0] * (P._f - 1)
            for c in U:
                out = [(a + c * b) % m for a, b in zip(out, pw)]
                pw = _mulmod(pw, theta, P._F, m)
            U = out
        return P._element(_V(x.v, U, x.r))

    def trace(self, base=None):
        """The trace to the ground field (base: that field, or the extension itself).

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); t.trace(), (5*t).trace()
            (1 + 4*5 + 4*5^2 + 4*5^3 + 4*5^4 + O(5^5), 5 + 4*5^2 + 4*5^3 + 4*5^4 + 4*5^5 + O(5^6))
        """
        P, x = self._parent, self._x
        if base is P:
            return self
        B = P.ground_ring()
        if base is not None and base != B:
            raise NotImplementedError("only the trace and norm to %r are available" % (B,))
        if x.is_exact_zero():
            return B(0)
        if x.is_zero():
            return B(0, x.v)
        M = _mult_matrix(x.U, P._F)
        tr = sum(M[i][i] for i in range(P._f))
        return B(_F(tr) * _F(P._p) ** x.v, x.absprec())

    def norm(self, base=None):
        """The norm to the ground field (base: that field, or the extension itself).

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); t.norm(), (5*t).norm()
            (2 + O(5^5), 2*5^2 + O(5^7))

        An element known to be divisible by p^n has norm divisible by
        p^(f n)::

            sage: K(0, 3).norm()
            O(5^6)
            sage: t.norm(K) == t == t.trace(K), t.norm(Qp(5, 5))  # sagebrush only
            (True, 2 + O(5^5))
        """
        P, x = self._parent, self._x
        if base is P:
            return self
        B = P.ground_ring()
        if base is not None and base != B:
            raise NotImplementedError("only the trace and norm to %r are available" % (B,))
        if x.is_exact_zero():
            return B(0)
        if x.is_zero():
            return B(0, x.v * P._f)
        d = _det(_mult_matrix(x.U, P._F))
        v = x.v * P._f
        return B(_F(d) * _F(P._p) ** v, v + x.r)

    def _ground(self):
        """The element of the ground ring equal to this one, to its precision, or
        None: every coordinate but the first is 0 to the precision.

        EXAMPLES::

            sage: K.<t> = Qq(9, 2); B = K.ground_ring()
            sage: K(1) in B, t in B, B(K(5)), Zp(3)(K(5)), (t - t) in B
            (True, False, 2 + 3 + O(3^2), 2 + 3 + O(3^2), True)
            sage: B(t - t)  # sagebrush only
            O(3^2)
        """
        P, x = self._parent, self._x
        B = P.ground_ring()
        if x.is_exact_zero():
            return B(0)
        if x.is_zero():
            return B(0, x.v)
        if any(x.U[1:]):
            return None
        return B(_F(x.U[0]) * _F(P._p) ** x.v, x.absprec())

    # ------------------------------------------------------------ arithmetic
    def _coerce(self, o):
        P = self._parent
        if isinstance(o, UnramifiedExtensionElement):
            Q = o._parent
            # (the one coercion is that of the ring of integers into its field:
            # another name, precision cap or print mode is another parent)
            if Q._with(True) is not P._with(True):
                raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (P, Q))
            R = P if P._field else Q
            return R, R(self), R(o)
        if type(o).__name__ == "pAdicCappedRelativeElement":
            if int(o.parent().prime()) != P._p:
                raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (P, o.parent()))
            R = P.fraction_field() if o.parent().is_field() else P
            # (o's parent must coerce into the ground ring: a field of a larger
            # cap, or a ring of one into a ring, does not, as in Sage)
            if R._field == o.parent()._field and o.parent()._prec > R._prec:
                raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (P, o.parent()))
            return R, R(self), R(o)
        if not isinstance(o, (int, _F)):
            return None  # (real numbers convert, they don't coerce)
        R = P if isinstance(o, int) else P.fraction_field()
        return R, R(self), R(o)

    def _binop(self, o, op, swap=False):
        t = self._coerce(o)
        if t is None:
            return NotImplemented
        R, a, b = t
        if swap:
            a, b = b, a
        return R._element(op(R, a._x, b._x))

    def __add__(self, o):
        return self._binop(o, _add)

    __radd__ = __add__

    def __neg__(self):
        return self._parent._element(_neg(self._parent, self._x))

    def __pos__(self):
        return self

    def __sub__(self, o):
        return self._binop(o, lambda R, a, b: _add(R, a, _neg(R, b)))

    def __rsub__(self, o):
        return self._binop(o, lambda R, a, b: _add(R, a, _neg(R, b)), swap=True)

    def __mul__(self, o):
        return self._binop(o, _mul)

    __rmul__ = __mul__

    def __truediv__(self, o):
        t = self._coerce(o)
        if t is None:
            return NotImplemented
        R, a, b = t
        R = R.fraction_field()
        return R._element(_mul(R, R(a)._x, _inv(R, R(b)._x)))

    def __rtruediv__(self, o):
        t = self._coerce(o)
        if t is None:
            return NotImplemented
        R, a, b = t
        R = R.fraction_field()
        return R._element(_mul(R, R(b)._x, _inv(R, R(a)._x)))

    def __invert__(self):
        R = self._parent.fraction_field()
        return R._element(_inv(R, self._x))

    def __pow__(self, n):
        """The power, to every digit that the precision determines: if u is
        known modulo p^r (r >= 1), u^n is known modulo p^(r + v_p(n)).

        EXAMPLES::

            sage: K.<t> = Qq(25, 5); K(1, 1)^5, K(5, 2)^5, K(0, 2)^3, t.add_bigoh(2)^-5
            (1 + O(5^2), 5^5 + O(5^7), O(5^6), 3*t + (4*t + 4)*5 + (2*t + 1)*5^2 + O(5^3))
        """
        if isinstance(n, _F) and _F(n).denominator != 1:
            raise NotImplementedError("non-integral powers of p-adic extension elements")
        from _sage_padic import _int_exponent
        n = int(n) if isinstance(n, _F) else _int_exponent(n)
        P, x = self._parent, self._x
        if n == 0:
            return P.one()
        if n < 0:
            P = P.fraction_field()
            if x.is_zero():
                _inv(P, x)  # (raises)
        if x.is_exact_zero():
            return self
        if x.is_zero():
            return P._element(_V(x.v * n, None, 0))
        # (any lift of the unit will do: (u + p^r w)^n = u^n + n p^r w u^(n-1)
        # + ..., and v_p(C(n, i)) + i r >= v_p(n) + r for i >= 1)
        r = min(P._prec, x.r + _vp(n, P._p))
        U = x.U if n > 0 else _inverse(x.U, P._F, P._p, r)
        return P._element(_V(x.v * n, _powmod(U, abs(n), P._F, P._p ** r), r))

    def __eq__(self, o):
        """Equality to the common precision, where the parents have a common
        one; a constant polynomial over the ground ring, ZZ or QQ is its value.

        EXAMPLES::

            sage: K.<t> = Qq(9, 2); R.<x> = K.ground_ring()[]
            sage: K(1) == R(1), R(1) == K(1), R(1) in K, t == x, K(R(1))
            (True, True, True, False, 1 + O(3^2))
            sage: K(1) == Qp(3, 3)(1), Qp(3, 3)(1) in K, K(1) == Qp(3, 1)(1)
            (False, False, True)
        """
        if type(o).__name__ in ("Polynomial", "Polynomial_padic", "MPolynomial"):
            from _sage_padic_ext import constant_value
            o = constant_value(o, self._parent)
        if type(o).__name__ == "Series":
            return NotImplemented  # (its own comparison decides)
        if type(o).__name__ == "pAdicCappedRelativeElement" and o._x.is_zero() and not o._x.is_exact_zero() and o._x.v < 0:
            o = o.parent().fraction_field()(o)  # (Zp's own O(p^-1))
        try:
            t = self._coerce(o)
        except TypeError:
            return False
        if t is None:
            return False
        R, a, b = t
        return _add(R, a._x, _neg(R, b._x)).is_zero()

    def __ne__(self, o):
        r = self.__eq__(o)
        return r if r is NotImplemented else not r

    def __hash__(self):
        # (as Sage's elements of unramified extensions: unhashable)
        raise TypeError("unhashable type: '%s'" % type(self).__name__)

    def __reduce__(self):
        x = self._x
        return _unpickle, (self._parent, x.v, None if x.U is None else tuple(x.U), x.r)


def _unpickle(P, v, U, r):
    return P._element(_V(v, None if U is None else list(U), r))


def _frobenius_image(P, r):
    """sigma(t) modulo p^r: the root of F congruent to t^p (Newton)."""
    if P._frob is not None and P._frob[0] >= r:
        return [c % P._p ** r for c in P._frob[1]]
    p, F, f = P._p, P._F, P._f
    dF = [i * c for i, c in enumerate(F)][1:]
    theta = _powmod([0, 1] + [0] * (f - 2), p, F, p)
    k = 1
    while k < r:
        k = min(2 * k, r)
        m = p ** k
        # F(theta) and F'(theta) modulo F and m (Horner)
        def ev(cs):
            acc = [0] * f
            for c in reversed(cs):
                acc = _mulmod(acc, theta, F, m)
                acc[0] = (acc[0] + c) % m
            return acc
        y, dy = ev(F), ev(dF)
        theta = [(a - b) % m for a, b in zip(theta, _mulmod(y, _inverse(dy, F, p, k), F, m))]
    P._frob = (r, theta)
    return theta


# ------------------------------------------------------------------ printing

def _bigoh(p, n, latex):
    return "O(%s)" % _ppow(p, n, latex)


def _poly_str(cs, name, latex, descending=True):
    """Sage's form of a polynomial with integer (or rational string)
    coefficients cs in the generator."""
    mul = " \\cdot " if latex else "*"
    terms = []
    for i, c in enumerate(cs):
        if c == 0 or c == "0":
            continue
        mono = "" if i == 0 else name if i == 1 else ("%s^{%d}" % (name, i) if latex else "%s^%d" % (name, i))
        cstr = str(c)
        if not mono:
            terms.append(cstr)
        elif cstr == "1":
            terms.append(mono)
        else:
            terms.append(cstr + mul + mono)
    if descending:
        terms.reverse()
    return terms


def _ppow(p, e, latex):
    if e == 1:
        return str(p)
    return ("%d^{%d}" % (p, e)) if latex else ("%d^%d" % (p, e))


def _series(P, x, latex):
    p, mul = P._p, " \\cdot " if latex else "*"
    out = []
    for k in range(x.r):
        digits = [(c // p ** k) % p for c in x.U]
        terms = _poly_str(digits, P._name, latex)
        if not terms:
            continue
        D = " + ".join(terms)
        e = x.v + k
        if len(terms) > 1:
            D = "(%s)" % D
        if e == 0:
            out.append(D)
        elif D == "1":
            out.append(_ppow(p, e, latex))
        else:
            out.append(D + mul + _ppow(p, e, latex))
    return " + ".join(out)


def _terse_coeffs(P, x, latex):
    p = P._p
    out = []
    for c in x.U:
        q = _F(c) * _F(p) ** x.v
        if q == 0:
            out.append(0)
        elif q.denominator == 1:
            out.append(q.numerator)
        else:
            d = _vp(q.denominator, p)
            out.append(("\\frac{%d}{%s}" % (q.numerator, _ppow(p, d, True))) if latex else "%d/%s" % (q.numerator, _ppow(p, d, False)))
    return out


def _terse(P, x, latex):
    return " + ".join(_poly_str(_terse_coeffs(P, x, latex), P._name, latex, descending=False))


def _val_unit(P, x, latex):
    terms = _poly_str(x.U, P._name, latex, descending=False)
    s = " + ".join(terms)
    if x.v == 0:
        return s
    if len(terms) > 1:
        s = "(%s)" % s
    e = x.v
    pw = str(P._p) if e == 1 else (("%d^{%d}" % (P._p, e)) if latex else "%d^%d" % (P._p, e))
    return pw + (" \\cdot " if latex else " * ") + s
