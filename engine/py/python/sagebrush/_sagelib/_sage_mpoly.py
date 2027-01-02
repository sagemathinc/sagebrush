"""Multivariate polynomial rings over QQ, ZZ and finite fields, as in Sage:
R.<x,y> = QQ[], PolynomialRing(QQ, 3, 'x', order='lex'), GF(5)['x,y'];
arithmetic, evaluation and substitution, gcd and factorization, ideals and
reduced Groebner bases (Buchberger's algorithm with the Gebauer-Moeller
criteria), membership, elimination, dimension and varieties of
zero-dimensional ideals; printed as Sage prints them.

A polynomial is a dict {exponent tuple: coefficient}; coefficients are
Fractions over QQ and ZZ, integers mod p over GF(p), field elements over
GF(q).  Over QQ and ZZ the arithmetic (+, -, *, ^, ==) is done by the Rust
engine (engine/mpoly): such a polynomial may hold only the engine's bytes,
and its dict is made when something asks for it."""

import _parents
from fractions import Fraction as _F
from _parents import FactorizationOrder as _FactorizationOrder
import math

try:  # the CPython package
    from _sagebrush_lib._native import mpoly_call as _mp_raw
except ImportError:
    try:  # pyjs: the engine is linked into the runtime
        import _sbengine
        _mp_raw = _sbengine.mp
    except (ImportError, AttributeError):
        _mp_raw = None


def _mp(op, *args):
    """One engine/mpoly call: the results, as bytes."""
    parts = [len(op).to_bytes(4, "little"), op.encode(), len(args).to_bytes(4, "little")]
    for a in args:
        if isinstance(a, str):
            a = a.encode()
        parts.append(len(a).to_bytes(4, "little"))
        parts.append(a)
    r = _mp_raw(b"".join(parts))
    if r[:2] != b"ok":
        said = bytes(r[2:]).decode()
        raise (MemoryError if said.startswith("the power is too large") else ValueError)(said)
    k = int.from_bytes(r[2:6], "little")
    out, i = [], 6
    for _ in range(k):
        m = int.from_bytes(r[i:i + 4], "little")
        out.append(r[i + 4:i + 4 + m])
        i += 4 + m
    return out


def _sa():
    import sage_all
    return sage_all


def _frac_more():
    # (loaded on first use, not at Sage's start)
    import _sage_frac_more
    return _sage_frac_more


# ------------------------------------------------------------------ term orders

_ORDER_NAMES = {
    "degrevlex": "degrevlex", "dp": "degrevlex", "grevlex": "degrevlex",
    "lex": "lex", "lp": "lex",
    "deglex": "deglex", "Dp": "deglex",
    "invlex": "invlex", "rp": "invlex",
    "neglex": "neglex", "ls": "neglex",
    "negdegrevlex": "negdegrevlex", "ds": "negdegrevlex",
    "negdeglex": "negdeglex", "Ds": "negdeglex",
    "wdegrevlex": "degrevlex",
}

_ORDER_REPR = {
    "degrevlex": "Degree reverse lexicographic term order",
    "lex": "Lexicographic term order",
    "deglex": "Degree lexicographic term order",
    "invlex": "Inverse lexicographic term order",
    "neglex": "Negative lexicographic term order",
    "negdegrevlex": "Negative degree reverse lexicographic term order",
    "negdeglex": "Negative degree lexicographic term order",
}


def _flat_key(name):
    """A key that is a flat tuple of integers (so it can be negated for a
    min-heap), with key(a) > key(b) when the monomial a is bigger."""
    if name == "lex":
        return lambda e: e
    if name == "degrevlex":
        return lambda e: (sum(e),) + tuple(-x for x in reversed(e))
    if name == "deglex":
        return lambda e: (sum(e),) + e
    if name == "invlex":
        return lambda e: tuple(reversed(e))
    if name == "neglex":
        return lambda e: tuple(-x for x in e)
    if name == "negdegrevlex":
        return lambda e: (-sum(e),) + tuple(-x for x in reversed(e))
    if name == "negdeglex":
        return lambda e: (-sum(e),) + e
    if name == "homogenized negdegrevlex":  # (only _local_standard makes it: a global order)
        return lambda e: (sum(e), e[0]) + tuple(-x for x in reversed(e))
    raise ValueError("unknown term order %r" % name)


def _order_key(name):
    """A key with key(a) > key(b) when the monomial a is bigger."""
    if name == "lex":
        return lambda e: e
    if name == "degrevlex":
        return lambda e: (sum(e), tuple(-x for x in reversed(e)))
    if name == "deglex":
        return lambda e: (sum(e), e)
    if name == "invlex":
        return lambda e: tuple(reversed(e))
    if name == "neglex":
        return lambda e: tuple(-x for x in e)
    if name == "negdegrevlex":
        return lambda e: (-sum(e), tuple(-x for x in reversed(e)))
    if name == "negdeglex":
        return lambda e: (-sum(e), e)
    raise ValueError("unknown term order %r" % name)


class TermOrder:
    """A monomial order (Sage's TermOrder).

    EXAMPLES::

        sage: TermOrder('lex')
        Lexicographic term order
        sage: PolynomialRing(QQ, 'x,y').term_order()
        Degree reverse lexicographic term order
    """

    def __init__(self, name="degrevlex", n=0):
        if isinstance(name, TermOrder):
            self._weights = name._weights
            name = name._name
        name = str(name)
        if name not in _ORDER_NAMES:
            raise ValueError("unknown term order %r" % name)
        if name == "wdegrevlex":
            # weights are not implemented: refused, not dropped (x^2 + y with
            # weights (1, 10) led with x^2: the systematic review's MUL-F5)
            w = list(n) if isinstance(n, (list, tuple)) else None
            if w is None or any(int(t) != 1 for t in w):
                raise NotImplementedError("weighted term orders are not implemented")
            self._weights = tuple(int(t) for t in w)
        self._given = name
        self._name = _ORDER_NAMES[name]
        self.key = _order_key(self._name)
        self.flat = _flat_key(self._name)

    _weights = None  # (of a weighted order: all 1 here)

    def __repr__(self):
        if self._weights is not None:
            return "Weighted degree reverse lexicographic term order with weights %r" % (self._weights,)
        return _ORDER_REPR[self._name]

    def name(self):
        """The name of the order.

        EXAMPLES::

            sage: TermOrder('lp').name(), TermOrder('lex').name()
            ('lp', 'lex')
        """
        return self._given

    def __eq__(self, o):
        return isinstance(o, TermOrder) and o._name == self._name and o._weights == self._weights

    def __hash__(self):
        return hash(self._name)

    def is_global(self):
        """Whether 1 is smaller than every variable.

        EXAMPLES::

            sage: TermOrder('lex').is_global(), TermOrder('ds').is_global()
            (True, False)
        """
        return not self._name.startswith("neg")


# ------------------------------------------------------------------ coefficient domains

def _is_number_field(K):
    try:
        import _sage_nf
    except ImportError:
        return False
    return isinstance(K, _sage_nf.NumberField_absolute)


def _nf_repr(c):
    """A number field element as Sage prints it in a multivariate
    polynomial: rationals bare, the generator bare, else in parentheses
    ((a^2), (-a), (1/3*a), (a - 1))."""
    v = c._c
    if not any(v[1:]):
        x = v[0] if v else _F(0)
        return str(x.numerator) if x.denominator == 1 else "%d/%d" % (x.numerator, x.denominator)
    s = repr(c)
    if s == c.parent()._name:
        return s
    return "(" + s + ")"


def _ext_repr(c):
    """An element of GF(p^k) as Sage prints it in a multivariate polynomial:
    balanced coefficients, in parentheses except for integers and the
    generator itself ((2*a), (-a), (a + 1), a, (a^2), -3)."""
    F = c.parent()
    p, name = F._p, F._name
    v = [x - p if x > p // 2 else x for x in c._c]
    terms = []
    for j in range(len(v) - 1, -1, -1):
        x = v[j]
        if not x:
            continue
        mono = "" if j == 0 else name if j == 1 else "%s^%d" % (name, j)
        if not mono:
            t = str(abs(x))
        elif abs(x) == 1:
            t = mono
        else:
            t = "%d*%s" % (abs(x), mono)
        terms.append((x < 0, t))
    if not terms:
        return "0"
    s = ("-" if terms[0][0] else "") + terms[0][1]
    for neg, t in terms[1:]:
        s += (" - " if neg else " + ") + t
    if not any(v[1:]):
        return s
    if s == name:
        return s
    return "(" + s + ")"


def _is_prime_field(base):
    import _sage_ff
    return isinstance(base, _sage_ff.IntegerModRing_) and base.is_field()


class _Dom:
    """Arithmetic on the raw coefficients of a base ring."""

    def __init__(self, base):
        sa = _sa()
        self.base = base
        self.p = None
        self.generic = False
        self.balanced = True
        self.half = None
        if base is sa.QQ or base is sa.ZZ:
            self.zero, self.one = _F(0), _F(1)
        elif _is_prime_field(base):
            self.p = int(base.characteristic())
            # Sage 10.10 switches representation beyond 29-bit primes.
            # Larger primes use nonnegative residues and no head weighting.
            self.balanced = self.p.bit_length() <= 29
            # (and prints residues modulo p with signs over GF(p) only, not
            # over Zmod(p): x + 5 over Zmod(7), x - 2 over GF(7))
            self.signed = self.balanced and str(base).startswith("Finite")
            self.zero, self.one = 0, 1
        else:
            self.generic = True
            self.zero, self.one = base(0), base(1)
            # Z/2^k up to k = 64 has signs too: -x over Zmod(4), 5*x over
            # Zmod(6).  (Sage prints 2^63 modulo 2^64 as -2^63.)
            if _ring_kind(base) == "mod":
                n = int(base.characteristic())
                if 1 < n <= 1 << 64 and not n & (n - 1):
                    self.half = n // 2 - (n == 1 << 64)

    def _conv(self, x):
        """A raw coefficient from a base ring element (or int/rational)."""
        if not self.generic and type(x).__name__ == "FiniteFieldElement" and not any(x._c[1:]):
            x = int(x._c[0])  # (in the prime field)
        if self.p is not None:
            if type(x).__name__ in ("AlgebraicReal", "AlgebraicNumber", "NumberFieldElement"):
                x = _sa().QQ(x)  # (AA(1/2) was 0 in GF(7)[x, y])
            if isinstance(x, _F) or type(x).__name__ == "Rational":
                x = _F(x)
                if not x.denominator % self.p:
                    raise ZeroDivisionError("inverse of Mod(0, %d) does not exist" % self.p)
                return (x.numerator * pow(x.denominator, -1, self.p)) % self.p
            if type(x) is int:
                return x % self.p
            if isinstance(x, float) or _inexact_number(x):
                # a real number only by its integer (0.5 was 0 in GF(7)[x, y])
                try:
                    n = int(x)
                except (TypeError, ValueError, OverflowError):
                    raise TypeError(_NO_MAPPING) from None
                if n != x:
                    raise TypeError(_NO_MAPPING)
                return n % self.p
            return int(x) % self.p
        if self.generic:
            return self.base(x)
        if isinstance(x, _F):
            return x
        if type(x).__name__ in ("AlgebraicReal", "AlgebraicNumber") and x._gen is None:
            return _F(x._q())
        if self.base is not _sa().ZZ and (type(x) is float or hasattr(x, "exact_rational") or type(x).__name__ == "RealDoubleElement"):
            q = _sa()._short_rational(x)
            return _F(_sa().QQ(x)) if q is None else _F(*q)  # (0.1 is 1/10 in QQ[x, y], as in QQ)
        try:
            return _F(x)
        except (TypeError, ValueError):
            pass
        if _number_parent(x) is not None:
            # (residues lift, and algebraic numbers that are rational convert)
            try:
                return _F(self.base(x))
            except (TypeError, ValueError, ArithmeticError):
                pass
        raise TypeError("unable to convert %r to an element of %r" % (x, self.base))

    def _out(self, c):
        """A raw coefficient as a base ring element."""
        if self.p is not None:
            return self.base(c)
        if self.generic:
            return c
        if self.base is _sa().ZZ:
            return _sa().Integer(c.numerator)
        return _sa().Rational._from_coprime_ints(c.numerator, c.denominator)

    def _add(self, a, b):
        return (a + b) % self.p if self.p is not None else a + b

    def _sub(self, a, b):
        return (a - b) % self.p if self.p is not None else a - b

    def _mul(self, a, b):
        return (a * b) % self.p if self.p is not None else a * b

    def _neg(self, a):
        return (-a) % self.p if self.p is not None else -a

    def _inv(self, a):
        if self.p is not None:
            return pow(a, -1, self.p)
        return 1 / a if self.generic else _F(1) / a

    def _div(self, a, b):
        return self._mul(a, self._inv(b))

    def _repr(self, c):
        # Sage's multivariate polynomials over finite fields (Singular)
        # print coefficients as balanced residues: 6 -> -1 over GF(7)
        if self.p is not None:
            return str(c - self.p if self.signed and c > self.p // 2 else c)
        if self.generic:
            if self._ext():
                return _ext_repr(c)
            if _is_number_field(self.base):
                return _nf_repr(c)
            return repr(c)
        return str(c.numerator) if c.denominator == 1 else "%d/%d" % (c.numerator, c.denominator)

    def _is_negative(self, c):
        if self.p is not None:
            return self.signed and c > self.p // 2
        if self.generic and self._ext():
            # an element of the prime field prints as an integer
            v = c._c
            return not any(v[1:]) and v[0] > self.base._p // 2
        if self.half is not None:
            return int(c) > self.half
        if self.generic and _is_number_field(self.base):
            v = c._c
            return not any(v[1:]) and v[0] < 0
        if self.generic and _ring_kind(self.base) == "real":
            return c < 0
        if self.generic and type(c).__name__ in ("AlgebraicNumber", "AlgebraicReal"):
            return c._is_real() and c.real() < 0
        if self.generic:
            return _ring_kind(self.base) == "real" and c < 0
        return c < 0

    def _ext(self):
        import _sage_ff
        return isinstance(self.base, _sage_ff.FiniteField_ext)


# ------------------------------------------------------------------ rings

_RINGS = {}


def _normalize_names(n, names):
    if isinstance(names, (list, tuple)):
        return [str(x) for x in names]
    s = str(names)
    if "," in s:
        return [t.strip() for t in s.split(",") if t.strip()]
    if n is None or n == 1:
        return [s]
    if len(s) == n and n > 1 and s.isalpha() and len(set(s)) == n:
        # (one letter per variable only for distinct letters, as Sage:
        # PolynomialRing(QQ, 2, 'a1') is in a10, a11)
        return list(s)
    # Generated names, the duplicate check's set, and the list and
    # tuple of references all coexist during ring construction.
    import _capacity
    need = n * (160 + 4 * (len(s) + len(str(n))))
    allowance = _capacity.heap_figure() // 4
    if need > allowance:
        import _memguard
        raise _memguard.memory_guard("Generating polynomial variable names", need, allowance, "one polynomial ring")
    return [s + str(i) for i in range(n)]


def MPolynomialRing(base, n=None, names=None, order="degrevlex"):
    """The multivariate polynomial ring (cached by base, names and order).

    EXAMPLES::

        sage: from _sage_mpoly import MPolynomialRing  # sagebrush only
        sage: MPolynomialRing(QQ, 2, 'ab')  # sagebrush only
        Multivariate Polynomial Ring in a, b over Rational Field
    """
    names = tuple(_normalize_names(n, names))
    if n is not None and len(names) != n:
        raise IndexError("the number of names must equal the number of generators")
    o = TermOrder(order)
    key = (id(base), names, o._name, o._weights)
    if key not in _RINGS:
        _RINGS[key] = MPolynomialRing_(base, names, o)
    return _RINGS[key]


from _parents import ParentMethods as _ParentMethods, fraction_member as _fraction_member, member as _member, polynomial_member as _polynomial_member  # Sage's generic parent methods (defaults)
class MPolynomialRing_(_ParentMethods):
    """A multivariate polynomial ring.

    EXAMPLES::

        sage: R.<x,y> = QQ[]; R
        Multivariate Polynomial Ring in x, y over Rational Field
        sage: (x + y)^2
        x^2 + 2*x*y + y^2
        sage: PolynomialRing(GF(5), 3, 'z')
        Multivariate Polynomial Ring in z0, z1, z2 over Finite Field of size 5
    """

    def __init__(self, base, names, order):
        self._base = base
        self._names = tuple(names)
        self._n = len(names)
        self._order = order
        self._key = order.key
        self._flat = order.flat
        self._dom = _Dom(base)
        sa = _sa()
        # the engine's coefficients: "q" (QQ, ZZ), "p" (GF(p)), "ext"
        # (GF(p^k) as GF(p)[a]/(m), a one more variable), or none
        self._engine = None
        if _mp_raw is not None and self._n >= 1:
            import _sage_ff
            if base is sa.QQ or base is sa.ZZ:
                self._engine = "q"
            elif self._dom.p is not None and self._dom.p < 1 << 62:
                self._engine = "p"
            elif isinstance(base, _sage_ff.FiniteField_ext) and base._p < 1 << 62:
                self._engine = "ext"
                self._mstr = ",".join(str(int(c) % base._p) for c in base._f)
            elif _is_number_field(base):
                self._engine = "nf"
                self._mstr = ",".join(str(int(c)) for c in base._f)

    def __repr__(self):
        return "Multivariate Polynomial Ring in %s over %r" % (", ".join(self._names) or "no variables", self._base)

    def _latex_(self):
        return "%s[%s]" % (getattr(self._base, "_latex_", lambda: repr(self._base))(), ", ".join(self._names))

    def __eq__(self, o):
        return isinstance(o, MPolynomialRing_) and o._base == self._base and o._names == self._names and o._order == self._order

    def __hash__(self):
        return hash((repr(self._base), self._names, self._order._name))

    # ---- structure
    def base_ring(self):
        """The base ring.

        EXAMPLES::

            sage: QQ['x,y'].base_ring()
            Rational Field
        """
        return self._base

    base = base_ring

    def ngens(self):
        """The number of variables.

        EXAMPLES::

            sage: QQ['x,y,z'].ngens()
            3
        """
        return _sa().Integer(self._n)

    def gen(self, i=0):
        """The i-th variable.

        EXAMPLES::

            sage: QQ['x,y'].gen(1)
            y
        """
        i = int(i)
        if not 0 <= i < self._n:
            raise ValueError("generator not defined")
        e = [0] * self._n
        e[i] = 1
        return MPolynomial(self, {tuple(e): self._dom.one})

    def gens(self):
        """The variables.

        EXAMPLES::

            sage: QQ['x,y'].gens()
            (x, y)
        """
        return tuple(self.gen(i) for i in range(self._n))

    def _first_ngens(self, k):
        return self.gens()[:k]

    def objgens(self):
        """(self, the variables).

        EXAMPLES::

            sage: R, (x, y) = PolynomialRing(QQ, 2, 'xy').objgens(); R, x + y
            (Multivariate Polynomial Ring in x, y over Rational Field, x + y)
        """
        return self, self.gens()

    def gens_dict(self):
        """{name: variable}.

        EXAMPLES::

            sage: QQ['x,y'].gens_dict()
            {'x': x, 'y': y}
        """
        return {n: g for n, g in zip(self._names, self.gens())}

    def variable_names(self):
        """The names of the variables.

        EXAMPLES::

            sage: QQ['x,y'].variable_names()
            ('x', 'y')
        """
        return self._names

    def variable_name(self):
        """The name of the first variable.

        EXAMPLES::

            sage: QQ['x,y'].variable_name()
            'x'
        """
        return self._names[0]

    def term_order(self):
        """The monomial order.

        EXAMPLES::

            sage: PolynomialRing(QQ, 'x,y', order='lex').term_order()
            Lexicographic term order
        """
        return self._order

    def characteristic(self):
        """The characteristic of the base ring.

        EXAMPLES::

            sage: GF(7)['x,y'].characteristic()
            7
        """
        if self._dom.generic and not hasattr(self._base, "characteristic"):
            from _parents import _ring_characteristic
            return _sa().Integer(_ring_characteristic(self._base))  # (intervals, p-adic polynomials)
        return _sa().Integer(self._dom.p or 0) if not self._dom.generic else self._base.characteristic()

    def is_field(self, proof=True):
        """False, unless there are no variables (then the ring is its base).

        EXAMPLES::

            sage: QQ['x,y'].is_field(), PolynomialRing(QQ, []).is_field()
            (False, True)
        """
        if self._n:
            return False
        try:
            return self._base.is_field(proof=proof)
        except TypeError:
            return self._base.is_field()

    def is_integral_domain(self, proof=None):
        """Whether the coefficient ring is an integral domain.

        EXAMPLES::

            sage: QQ['x,y'].is_integral_domain(), PolynomialRing(Integers(4), 2, 'x,y').is_integral_domain()
            (True, False)
        """
        import _sage_frac
        return _sage_frac._base_is_domain(self._base, proof)

    def is_commutative(self):
        """True.

        EXAMPLES::

            sage: QQ['x,y'].is_commutative(), QQ['x,y'].is_noetherian()
            (True, True)
        """
        return True

    def is_noetherian(self):
        """True (Hilbert's basis theorem).

        EXAMPLES::

            sage: GF(2)['x,y'].is_noetherian()
            True
        """
        return True

    def krull_dimension(self):
        """The Krull dimension: the number of variables over a field, and
        that of the base ring more over ZZ and rings of polynomials.

        EXAMPLES::

            sage: QQ['x,y,z'].krull_dimension(), QQ['s']['x,y'].krull_dimension(), ZZ['s,t']['x,y'].krull_dimension()
            (3, 3, 5)
        """
        return _sa().Integer(len(_tower_names(self)) + (0 if _root_ring(self) is not _sa().ZZ else 1))

    def zero(self):
        """0.

        EXAMPLES::

            sage: QQ['x,y'].zero()
            0
        """
        return MPolynomial(self, {})

    def one(self):
        """1.

        EXAMPLES::

            sage: QQ['x,y'].one()
            1
        """
        return MPolynomial(self, {(0,) * self._n: self._dom.one})

    def monomial(self, *exponents):
        """The monomial with the given exponents.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.monomial(2, 1)
            x^2*y
            sage: R.monomial(-1, 0)
            Traceback (most recent call last):
            ...
            OverflowError: can't convert negative value to unsigned long
        """
        from _sage_poly import _dict_int
        if len(exponents) != self._n:
            raise TypeError("tuple key must have same length as ngens")
        e = tuple(t if type(t) is int else _dict_int(t) for t in exponents)
        if any(t < 0 for t in e):
            raise OverflowError("can't convert negative value to unsigned long")
        return MPolynomial(self, {e: self._dom.one})

    def change_ring(self, base_ring=None, names=None, order=None):
        """The ring with another base ring, names or order.

        EXAMPLES::

            sage: QQ['x,y'].change_ring(GF(3))
            Multivariate Polynomial Ring in x, y over Finite Field of size 3
        """
        return MPolynomialRing(base_ring if base_ring is not None else self._base, None,
                               names if names is not None else self._names,
                               order if order is not None else self._order)

    def random_element(self, degree=2, terms=5, choose_degree=False, *args, **kwds):
        """A random polynomial of at most the given degree.

        EXAMPLES::

            sage: QQ['x,y'].random_element().parent()
            Multivariate Polynomial Ring in x, y over Rational Field
        """
        import random as _r
        d = {}
        for _ in range(int(terms)):
            e = [0] * self._n
            for _ in range(_r.randint(0, int(degree))):
                e[_r.randrange(self._n)] += 1
            c = self._dom._conv(_r.randint(-2, 2)) if not self._dom.generic else self._base.random_element()
            d[tuple(e)] = c
        return MPolynomial(self, d)

    def quo(self, I, names=None):
        """The quotient ring R/I, its elements in normal form modulo I (by
        the reduced Groebner basis), the variables named xbar, ybar, ...
        unless names are given (the sagebook, p. 209).

        EXAMPLES::

            sage: R.<x,y> = PolynomialRing(QQ, order='lex')
            sage: Q = R.quo(R.ideal(x*y + x + y^2 + 1, x^2*y + x*y^2 + 1)); Q
            Quotient of Multivariate Polynomial Ring in x, y over Rational Field by the ideal (x*y + x + y^2 + 1, x^2*y + x*y^2 + 1)
            sage: Q((x + y)^5)
            17/2*ybar^3 - 12*ybar^2 + 4*ybar - 49/2
            sage: a, b = Q.gens(); a*b + a^3, (a*b)^2 == Q((x*y)^2)
            (1/2*ybar^3 - 2*ybar^2 - 7/2, True)
        """
        if isinstance(I, MPolynomialIdeal):
            if I._ring is not self:
                I = MPolynomialIdeal(self, [self(g) for g in I._gens])
        elif isinstance(I, (list, tuple)):
            I = self.ideal(list(I))
        else:
            I = self.ideal(I)
        if all(not g._d for g in I._gens):
            # (R/(0) is R itself, as Sage returns it, whatever the names)
            return self
        return QuotientRing_(self, I, names)

    quotient = quo

    def ideal(self, *gens, **kwds):
        """The ideal generated by gens.

        EXAMPLES::

            sage: R.<x,y> = QQ[]
            sage: R.ideal(x^2, y)
            Ideal (x^2, y) of Multivariate Polynomial Ring in x, y over Rational Field
            sage: ((3*x + 1)*R).gens(), (R*(x, y)).gens()
            ([3*x + 1], [x, y])
            sage: (QQ['x'].gen()*R).gens(), (R.ideal(x,y)*R.ideal(0)).gens()
            ([x], [0])
        """
        if len(gens) == 1 and isinstance(gens[0], (list, tuple)):
            gens = gens[0]
        return MPolynomialIdeal(self, [self(g) for g in gens])

    def __rmul__(self, gens):
        # f*R and (f, g)*R, on either side
        import _sage_ff
        import _sage_poly
        if self._base is _sa().QQ and isinstance(gens, _sage_ff.IntegerMod):
            return self.ideal(int(gens))
        if isinstance(gens, (MPolynomial, _sage_poly.Polynomial, _sage_ff.Polynomial_ff,
                             _sage_ff.IntegerMod, _sage_ff.FiniteFieldElement, list, tuple, int, _F)):
            return self.ideal(gens)
        return NotImplemented

    __mul__ = __rmul__

    def __contains__(self, x):
        """Whether x equals an element of this ring: its conversion there.

        EXAMPLES::

            sage: R.<x,y> = GF(7)[]; S = QQ['x']
            sage: S.gen() in QQ['x,y'], x in QQ['x,y'], x + 10 in ZZ['x,y'], 1/2 in R, 3 in R, GF(7)(3) in QQ['x,y']
            (True, False, True, False, True, False)
        """
        return _polynomial_member(self, x)

    def _inverse(self, c):
        """The constant 1/c, for a raw coefficient c that is not 0; Sage's
        TypeError for a non-unit of Z/nZ."""
        try:
            c = self._dom._inv(c)
        except ZeroDivisionError:
            if self.is_integral_domain():
                raise
            raise TypeError("self must be an integral domain")
        return MPolynomial(self, {(0,) * self._n: c})

    def __getitem__(self, names):
        """The polynomial ring over this ring, and with double brackets the power series ring.

        EXAMPLES::

            sage: QQ['a,b'][['y']]
            Power Series Ring in y over Multivariate Polynomial Ring in a, b over Rational Field
        """
        import _sage_poly
        return _sage_poly._bracket_ring(self, names)

    def fraction_field(self):
        """The field of fractions.

        EXAMPLES::

            sage: QQ['x,y'].fraction_field()
            Fraction Field of Multivariate Polynomial Ring in x, y over Rational Field
        """
        if not self.is_integral_domain():
            raise TypeError("self must be an integral domain")
        return _FractionField(self)

    # ---- conversion
    def has_coerce_map_from(self, S):
        """Whether S coerces into this ring: the ring itself, what coerces
        into the base ring, and polynomial rings whose variables are among
        this ring's, over a base that coerces; NotImplementedError where
        that is not known here (never a guessed False).

        EXAMPLES::

            sage: R1.<x,y> = ZZ[]
            sage: ZZ['y', 'x'].has_coerce_map_from(R1), ZZ['z', 'x'].has_coerce_map_from(R1)
            (True, False)
            sage: R1.has_coerce_map_from(ZZ), R1.has_coerce_map_from(QQ), R1.has_coerce_map_from(ZZ['x'])
            (True, False, True)
            sage: K = QuadraticField(2, 'a'); K['x', 'y'].has_coerce_map_from(QQ['x', 'y']), QQ['x', 'y'].has_coerce_map_from(int)
            (True, True)
            sage: GF(9, 'b')['x', 'y'].has_coerce_map_from(GF(3)), Zmod(4)['x', 'y'].has_coerce_map_from(Zmod(12)['x', 'y'])
            (True, True)
        """
        return _coerces_into(S, self)

    def coerce(self, x):
        """x in this ring by its canonical coercion; TypeError when there is
        none (ZZ['z', 'x'].coerce(y) for y in ZZ['x', 'y']).

        EXAMPLES::

            sage: R1.<x,y> = ZZ[]
            sage: ZZ['y', 'x'].coerce(y), R1.coerce(3)
            (y, 3)
        """
        P = _sa().parent(x)
        try:
            known = _coerces_into(P, self)
        except NotImplementedError:
            t = _operands(self.zero(), x, True)
            if t is None:
                raise
            known = t and t[0]._ring == self
        if not known:
            raise TypeError("no canonical coercion from %s to %s" % (P, self))
        return self(x)

    def __iter__(self):
        raise NotImplementedError("object does not support iteration")

    def __call__(self, x=0, *args):
        """Convert a number, polynomial, string or dict {exponents: coeff}.

        EXAMPLES::

            sage: R.<x,y> = QQ[]
            sage: R(3), R('x^2 + y'), R({(1, 2): 5}), R(0.1)
            (3, x^2 + y, 5*x*y^2, 1/10)
            sage: ZZ['z', 'x'](x + 2*y), ZZ['y', 'x', 'w'](x*y)
            (z + 2*x, y*x)
            sage: R(GF(5)['x,y,z'].gen()-1), R(GF(5)['x,y'].gen()-1)
            (x - 1, x + 4)
            sage: A.<s,u> = QQ[]; B.<z,w> = A[]
            sage: B(s), B(s*u), B(s) == s, z + B(s) - s
            (s, s*u, True, z)
            sage: A(B(s)), A['s','z'](s).degree()
            (s, 0)
            sage: t = QQ[['y']].gen(); R = QQ['x,y']; R(t^2/2 + 1), R(1 + O(t^2) - O(t^2) == 1)
            (1/2*y^2 + 1, 1)

        In a ring over SR a polynomial over another ring becomes a constant, as in Sage: SR['x,y'](x*y + 1) has degree 0,
        while (x*y + 1).change_ring(SR) keeps the variables::

            sage: S = SR['x,y']; x, y = ZZ['x,y'].gens(); S(x*y + 1), S(x*y + 1).degree(), (x*y + 1).change_ring(SR).degree()
            (x*y + 1, 0, 2)
            sage: x == S.gen(0), x + S.gen(0)
            (False, x + x)

        ::

            sage: f = PolynomialRing(ZZ, 2, 'x,y')({(i, 0): 1 for i in range(1000)})
            sage: PolynomialRing(ZZ, 1100, 'z')(f)  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: converting 1000 terms into a ring of 1100 generators exceeds sagebrush's limit of 1048576 exponent entries
        """
        dom = self._dom
        if type(getattr(x, "_num", x)).__name__ == "_SeriesPolynomial" and getattr(x, "_den", 1) == 1:
            return getattr(x, "_num", x)._flatten(self)
        if type(x).__name__ == "_TowerPolynomial":
            if x._ring == self._base:
                return MPolynomial(self, {(0,) * self._n: x} if x else {})
            return x._flatten(self)
        if isinstance(x, MPolynomial):
            if x._ring is self:
                return x
        if _nested(self._base) and callable(getattr(x, "parent", None)):
            t = _over_base(self.zero(), x)  # (an element of the base ring, before any conversion by position)
            if t is not None and t[0]._ring is self:
                return t[1]
        if isinstance(x, MPolynomial):
            if x._ring._base == self and x.is_constant():
                return self(x.constant_coefficient())
            return _map_vars(x, self, convert=True)
        if isinstance(x, dict):
            from _sage_poly import _dict_coefficient, _dict_int
            from _sage_rpoly import is_inexact_field
            inexact = is_inexact_field(self._base)
            d = {}
            for e, c in x.items():
                c = _dict_coefficient(self._base, c)
                # Exact rings discard zero terms before reading the key.
                # Inexact rings convert every component, even beyond ngens.
                if not inexact and not c:
                    continue
                if not isinstance(e, tuple) or (not inexact and len(e) != self._n):
                    raise TypeError("tuple key must have same length as ngens")
                e = tuple(_dict_int(t) for t in e)
                given = e
                if inexact and len(e) != self._n:
                    if not c:
                        # (it still replaces an earlier coefficient of its key)
                        e = e[:self._n] + (0,) * (self._n - len(e))
                        if given in d.get(e, ()):
                            d[e][given] = c
                        continue
                    if any(e[self._n:]):
                        raise IndexError("tuple index out of range")
                    e = e[:self._n] + (0,) * (self._n - len(e))
                if c and any(t < 0 for t in e):
                    raise OverflowError("can't convert negative value to unsigned long")
                # In exact rings, terms coinciding after truncation drop
                # out in pairs, irrespective of their nonzero coefficients.
                c = c if dom.generic else dom._conv(c)
                if inexact:
                    # (a later key equal to an earlier one once truncated, as
                    # (3/2, 0) and (1, 0), replaces it; keys of different
                    # lengths, (1,) and (1, 0), name one monomial, whose
                    # coefficient is their sum)
                    d.setdefault(e, {})[given] = c
                elif e not in d:
                    d[e] = c
                else:
                    del d[e]
            if inexact:
                d = {e: sum(list(t.values())[1:], next(iter(t.values()))) for e, t in d.items()}
            return MPolynomial(self, d)
        if isinstance(x, str):
            return _eval_string(self, x)
        import _sage_poly
        if isinstance(x, _sage_poly.Polynomial):
            name = x._ring._name
            if name in self._names:
                i = self._names.index(name)
                d = {}
                for k, c in enumerate(x._c):
                    if c:
                        e = [0] * self._n
                        e[i] = k
                        d[tuple(e)] = dom._conv(c)
                return MPolynomial(self, _integral(self, d))
            if x.degree() <= 0:
                return self(x[0] if x._c else 0)
            raise TypeError("cannot convert %r into %r" % (x, self))
        if callable(getattr(x, "variable_name", None)) and callable(getattr(x, "list", None)) and not isinstance(x, MPolynomial):
            # another univariate polynomial class (over GF(q): its
            # coefficient list was read as an element of the field)
            name = str(x.variable_name())
            cs = list(x.list())
            if self._base is _sa().QQ and hasattr(x, "base_ring"):
                base = x.base_ring()
                if _is_prime_field(base) or _ring_kind(base) == "ff":
                    _admit_conversion(len(cs), self)
                    terms = (((k,), c) for k, c in enumerate(cs) if c)
                    return _lift_named(self, (name,), base, terms, False)
            if name in self._names:
                _admit_conversion(len(cs), self)
                i = self._names.index(name)
                d = {}
                for k, c in enumerate(cs):
                    c = dom._conv(c)
                    if (c if dom.generic else c != 0):
                        e = [0] * self._n
                        e[i] = k
                        d[tuple(e)] = c
                return MPolynomial(self, _integral(self, d))
            if len(cs) <= 1:
                return self(cs[0] if cs else 0)
            raise TypeError("cannot convert %r into %r" % (x, self))
        if type(x).__name__ == "Series":
            # (an exact series is a polynomial in its variable, or a constant; over a ring with variables of its own a
            # coefficient first, and over other fields refused, as in Sage)
            if x.parent() == self._base:
                return MPolynomial(self, {(0,) * self._n: x} if x else {})
        if type(x).__name__ == "Series" and _ring_kind(self._base) in ("ZZ", "QQ", "mod", "ff"):
            if x._prec is not None or x._v < 0 and any(x._c):
                raise TypeError("unable to convert %r to an element of %r" % (x, self))
            if not any(x._c):
                return self.zero()
            B = x.parent().base_ring()
            if _ring_kind(B) in ("real", "complex", "float") or type(B).__name__.startswith("pAdic"):
                raise TypeError("unable to convert %r to an element of %r" % (x, self))
            cs = list(x._c)
            if self.characteristic() and not B.characteristic():
                # (an integer is taken modulo p, and a fraction refused)
                if any(c not in _sa().ZZ for c in cs):
                    raise TypeError("unable to convert %r to an element of %r" % (x, self))
                B, cs = _sa().ZZ, [_sa().ZZ(c) for c in cs]
            if x._v == 0 and len(cs) == 1:
                return self(cs[0])
            _admit_conversion(x._v + len(x._c), self)
            return self(_sage_poly.PolynomialRing(B, x._R._name)([0] * x._v + cs))
        if hasattr(x, "_s") and hasattr(x, "_op"):
            if self._base is _sa().SR:
                # (the symbol t is a constant of SR['t, u'], not its variable)
                return MPolynomial(self, {(0,) * self._n: x})
            nf = _parents._modules.get("_sage_nf")
            if _ring_kind(self._base) in ("nf", "real") or nf is not None and nf._is_tower_field(self._base):
                return _expression_polynomial(self, x)
            # a symbolic expression in the variables
            return _eval_string(self, repr(x), True)
        if isinstance(x, MFraction):
            if x._den.is_constant():
                # (the quotient first, then its conversion, which refuses a coefficient this ring has not)
                n = x._num if x._den == 1 else x._num * (1 / x._den.constant_coefficient())
                if not n.is_constant() and not set(n._ring._names) <= set(self._names):
                    raise TypeError(_NO_MAPPING)  # (by name only)
                try:
                    return self(n)
                except ValueError as e:
                    raise TypeError(*e.args)
            if not x._num and not dom.generic and x._num._ring._dom.generic:
                return MPolynomial(self, {})  # (0/x over RR, which keeps its denominator)
            raise TypeError("fraction must have unit denominator")
        if self._base is _sa().QQ and type(x) is not int and _sa()._real_kind(x) is not None:
            # (the simplest fraction, as QQ reads it: 0.1 is 1/10)
            if x != x or x in (float("inf"), float("-inf")):
                raise TypeError("unable to convert %s to an element of %r" % (x, self))
            import _sage_matrix
            x = _sage_matrix._decimal_in_qq(x)
        if _parents._is_a(x, _parents._SERIES) and _is_number_field(self._base):
            x = _parents._series_value(x)
        if _parents._is_a(x, _parents._INTERVAL) and _is_number_field(self._base):
            if x._lo != x._hi or x._lo.denominator != 1:
                raise TypeError("expected a single integer coefficient")
            x = x._lo
        try:
            c = dom._conv(x)
        except ValueError as err:
            if _is_number_field(self._base):
                raise TypeError("no image in the coefficient field") from err
            raise
        if (dom.p is not None and c == 0) or (dom.p is None and not dom.generic and c == 0) or (dom.generic and not c):
            return MPolynomial(self, {})
        if self._base is _sa().ZZ and _F(c).denominator != 1:
            raise TypeError("no conversion of this rational to integer")
        return MPolynomial(self, {(0,) * self._n: c})


def _ring_kind(R):
    """The kind of a base ring, for deciding coercions between them: "ZZ",
    "QQ", "mod" (Zmod(n), GF(p)), "ff" (GF(p^k), k > 1), "nf", "real",
    "complex", "float", or None (not known here)."""
    sa = _sa()
    if R is sa.ZZ or R is int:
        return "ZZ"
    if R is sa.QQ:
        return "QQ"
    if R is float:
        return "float"
    t = type(R).__name__
    if t == "IntegerModRing_":
        return "mod"
    if t == "FiniteField_ext":
        return "ff"
    if t == "NumberField_absolute":
        return "nf"
    if t in ("_RealField", "RealField_", "RealDoubleField_"):
        return "real"
    if t in ("ComplexField_", "ComplexDoubleField_"):
        return "complex"
    return None


_ALGEBRAIC = ("_AlgebraicField", "_AlgebraicRealField")


def _numbers_beside_symbols(A, B):
    """Whether one of the base rings is SR and the other a real or complex field, AA or QQbar.  Polynomials in the same
    variables over them are equal when their coefficients are, as in Sage; over ZZ, QQ or a number field the polynomial
    beside one over SR is a constant there (_map_vars).

    EXAMPLES::

        sage: X = SR['x,y'].gen(0); [B['x,y'].gen(0) == X for B in (RR, CC, AA, QQbar, ZZ, QQ, QuadraticField(2, 'b'))]
        [True, True, True, True, False, False, False]
    """
    if getattr(A, "_symbolic_ring", False):
        A, B = B, A
    return bool(getattr(B, "_symbolic_ring", False)) and (_ring_kind(A) in ("real", "complex") or type(A).__name__ in _ALGEBRAIC)


def _varies_over_symbols(f, g):
    """Whether one of f and g is over SR and has a variable, and the other is over a ring where it would be a constant of
    SR (_map_vars): they aren't equal, which needs no conversion.

    EXAMPLES::

        sage: x = ZZ['x,y'].gen(0); S = SR['x,y']; X = S.gen(0); x == X, X == x, x == S(x), x - x == X - X
        (False, False, True, True)
    """
    F, G = (getattr(p._ring._base, "_symbolic_ring", False) for p in (f, g))
    return bool(F) != bool(G) and not (f if F else g).is_constant()


def _base_coerces(S, B):
    """Whether the ring S coerces into the base ring B: True or False where
    that is known (ZZ into every ring; QQ into the fields of characteristic
    0, not into ZZ or a ring of characteristic p; Zmod(m) into Zmod(n) or
    GF(p^k) when n or p divides m; nothing of characteristic p into
    characteristic 0 or another p), else NotImplementedError rather than a
    wrong False (the review's CORR-0FE-5: int, QQ into a number field and
    GF(3) into GF(9) were denied)."""
    if S is B or S == B:
        return True
    ks, kb = _ring_kind(S), _ring_kind(B)
    if ks == "ZZ":
        return True
    if ks is not None and kb == "ZZ":
        return False
    char0 = ("QQ", "nf", "real", "complex")
    if ks == "QQ":
        if kb in char0 or type(B).__name__ in _ALGEBRAIC:
            return True
        if kb in ("mod", "ff"):
            return False
    if ks in ("mod", "ff") and kb is not None:
        if kb not in ("mod", "ff"):
            return False  # characteristic p into characteristic 0
        m, n = int(S.characteristic()), int(B.characteristic())
        if m % n:
            return False
        if ks == "mod" and kb == "mod":
            return m % n == 0
        if ks == "mod" and kb == "ff":
            return True  # through Zmod(p), its prime subfield
        if ks == "ff" and kb == "mod":
            return False
    if ks in ("nf", "real", "complex", "float") and kb in ("mod", "ff"):
        return False
    if ks == "nf" and kb == "QQ":
        return False
    if ks in ("real", "complex", "float") and kb in ("QQ", "nf"):
        return False
    if ks in ("real", "complex") and _kind(B) == "RIF" or kb in ("real", "complex") and _kind(S) == "RIF":
        return False  # (an interval is no number, nor the other way round)
    if _nested(B):
        return _nested_base(B, S) == B
    # (AA and QQbar know their maps, and the other fields theirs from them; real and complex fields each other's)
    ts, tb = type(S).__name__, type(B).__name__
    if (ts, tb) == _ALGEBRAIC:
        return False
    if tb in _ALGEBRAIC and ts != "_SymbolicRing" or kb is not None and (ts in _ALGEBRAIC or ks in ("real", "complex")):
        return bool(B.has_coerce_map_from(S))
    raise NotImplementedError("whether %s coerces into %s is not known in sagebrush yet" % (S, B))


def _relative_field(K):
    """Whether K is a relative number field."""
    nf = _parents._modules.get("_sage_nf")
    return nf is not None and nf._is_tower_field(K)


def _coerces_into(S, R):
    """Whether S coerces into the polynomial ring R (multivariate or not)."""
    if S is R or S == R:
        return True
    B = R.base_ring()
    if S is B or S == B:
        return True
    names = list(R._names) if hasattr(R, "_names") else [R._name]
    # An iterated polynomial ring flattens canonically only when its
    # variables appear in the target in the same order, inner first.
    if hasattr(S, "_coefficient_names") and S._coefficient_names():
        source = S._coefficient_names() + (S._name,)
        it = iter(names)
        if all(n in it for n in source):
            return _base_coerces(S.base_ring().base_ring(), B)
        if not (_nested(B) and S._name in names):
            return False
        # (A[t][x] and A[t][x,y]: by its base ring, below)
    # a power or Laurent series ring: its elements are not polynomials, whatever its variable
    if callable(getattr(S, "default_prec", None)) and hasattr(S, "_laurent"):
        return False
    if hasattr(S, "_names") and hasattr(S, "_dom"):
        snames = list(S._names)
    # (a ring in a variable, polynomial or series, not a field whose named generator is algebraic:
    # GF(9, 'a'), QuadraticField(2, 'a'); nor a quotient ring, whose generator may have a variable's name)
    elif type(S).__name__ == "QuotientRing_" and type(B).__name__ != "QuotientRing_":
        return False
    elif any(k.__name__ == "QuotientRing_" for k in type(S).__mro__):
        return _base_coerces(S, B)
    elif _ring_kind(S) is None and hasattr(S, "_name") and callable(getattr(S, "base_ring", None)) and callable(getattr(S, "gen", None)):
        snames = [S._name]
    else:
        return _base_coerces(S, B)
    if not all(n in names for n in snames):
        # a variable that is not R's: no coercion, unless the base ring
        # (itself perhaps polynomial) takes S
        if _nested(B):
            return _base_coerces(S, B)
        if _kind(B) in (None, "adic") and not _relative_field(B):
            raise NotImplementedError("whether %s coerces into %s is not known in sagebrush yet" % (S, R))
        return False
    return _base_coerces(S.base_ring(), B)


def _integral(R, d):
    """d, refused if R is over ZZ and a coefficient is not an integer (every
    conversion path checks: Z(Q.gen()/2) had parent ZZ[x, y] and coefficient
    1/2, the systematic review's R2-MUL-F1)."""
    if R._base is _sa().ZZ and any(_F(c).denominator != 1 for c in d.values()):
        raise TypeError("no conversion of this rational to integer")
    return d


# The most exponent entries (terms times the target's generators) a
# conversion between polynomial rings writes: each term becomes a tuple of
# the target's arity (4000 terms into 4000 generators exhausted the heap,
# the review's HARD-0FE-1).
_MAX_CONVERT_ENTRIES = 1 << 20


def _admit_conversion(nterms, R, n0=1):
    """Refuse, before anything is allocated, a conversion of nterms terms
    with n0 exponents each into R that grows them past
    _MAX_CONVERT_ENTRIES exponent entries (into as many generators or fewer
    it writes no more than the source holds)."""
    if R._n > n0 and nterms * R._n > _MAX_CONVERT_ENTRIES:
        raise NotImplementedError("converting %d terms into a ring of %d generators exceeds sagebrush's limit of %d exponent entries" % (nterms, R._n, _MAX_CONVERT_ENTRIES))


def _zero_meets_all(B):
    """Whether the zero of the polynomials in several variables over B is equal, on the left of ==, to the zero of any
    ring of polynomials or fractions, without a ring that has both, as Sage prints it: over the real and complex
    fields, AA, QQbar and over polynomials.  Over ZZ, QQ, a finite or a number field or a field of fractions, and with
    that zero on the right, two such zeros are unequal.

    EXAMPLES::

        sage: L = QQ['s']['y,z'](0); F = Frac(QQ['s']['x'])(0); L == F, L != F, F == L
        (True, False, False)
        sage: [B['y,z'](0) == F for B in (RR, CC, AA, QQ['s','t'], QQ, GF(5), Frac(QQ['s']))]
        [True, True, True, True, False, False, False]
    """
    return _ring_kind(B) in ("real", "complex") or type(B).__name__ in _ALGEBRAIC or _is_poly_ring(B)


def _is_poly_ring(B):
    """Whether B is a ring of polynomials: no field, and Sage divides in it
    with remainders (its fraction field and the number fields are fields)."""
    return _kind(B) is None and type(B).__name__.startswith(("PolynomialRing", "MPolynomialRing", "_TowerRing")) and not B.is_field()


def _root_ring(B):
    """The ring under the polynomial rings of the tower B."""
    while _is_poly_ring(B):
        B = B.base_ring()
    return B


def _tower_names(R):
    """The variables of the tower of polynomial rings R, the outer first."""
    names = []
    while _is_poly_ring(R):
        names += R._names if isinstance(R, MPolynomialRing_) else [R._name]
        R = R.base_ring()
    return names


def _by_name(R, f):
    """f in the ring R, a polynomial of another ring by variable name: what
    arithmetic, ideals and monomial lookups use (R(f) converts by position
    when the names differ, which only an explicit conversion may do)."""
    if isinstance(f, MPolynomial):
        return f if f._ring is R else _map_vars(f, R)
    return R(f)


def _inexact_number(x):
    """Whether x is a real or complex number of some precision (a decimal of
    16 digits is no Python float).

    EXAMPLES::

        sage: R = GF(7)['x,y']; R(3.0), R(RealField(100)(9))
        (3, 2)
        sage: for c in (0.5, 0.3333333333333333, 3.141592653589793, RealField(100)(1/2), CC(1/2)):
        ....:     try: print(R(c))
        ....:     except TypeError: print('TypeError')
        TypeError
        TypeError
        TypeError
        TypeError
        TypeError
    """
    from _sage_matrix import _inexact_parent
    return _inexact_parent(x) is not None


# Sage's words for Groebner bases and normal forms over a ring of polynomials
# (computed over its fraction field they said that x is in (s*x)).
_FIELDS_ONLY = "Can only reduce polynomials over fields."

_NO_MAPPING = "Could not find a mapping of the passed element to this ring."


def _lift_named(R, names, base, terms, balanced):
    """Lift a finite-field polynomial by name, including an extension
    generator if it too occurs among the target variables."""
    pos = {name: i for i, name in enumerate(R._names)}
    indices = [pos.get(name) for name in names]
    extension = _ring_kind(base) == "ff"
    gen = pos.get(base._name) if extension else None
    p = int(base.characteristic())
    d = {}
    for e, c in terms:
        t = [0] * R._n
        for i, k in zip(indices, e):
            if k:
                if i is None:
                    raise TypeError(_NO_MAPPING)
                t[i] = k
        for power, v in enumerate(c._c if extension else (int(c),)):
            if not v:
                continue
            if power:
                if gen is None:
                    raise TypeError(_NO_MAPPING)
                t[gen] += power
            key = tuple(t)
            if power:
                t[gen] -= power
            if balanced and 2 * v > p:
                v -= p
            d[key] = R._dom._add(d.get(key, R._dom.zero), R._dom._conv(v))
    return MPolynomial(R, d)


def _map_vars(f, R, convert=False):
    """f in the ring R, matching variables by name.  convert (R(f), a
    conversion, not a coercion): by position instead when not all of f's
    ring's names are R's and it has no more generators (ZZ['z', 'x'](x) is
    z, as in Sage; arithmetic and == still match names)."""
    S = f._ring
    if getattr(R._base, "_symbolic_ring", False) and not getattr(S._base, "_symbolic_ring", False):
        if S.characteristic():
            raise TypeError("no conversion of a polynomial over %s to one over the Symbolic Ring" % S._base)
        return R(R._base(f))  # (through SR, as Sage: a constant, whose x isn't R's variable x)
    _admit_conversion(len(f._d), R, S._n)
    # the target's names by position, once: linear in the two arities (a
    # list search per name was quadratic: adding zero ideals over rings of
    # 24000 variables took 11 s, the review's HARD-38C-1)
    pos = {n: i for i, n in enumerate(R._names)}
    # An explicit conversion can lift prime-field residues to ZZ, QQ or
    # another characteristic. Mixed arithmetic (convert=False) must not
    # acquire that coercion.
    coeff = S._dom._out
    ext = False
    if convert and (S._dom.p is not None or S._dom._ext()) and not R._dom._ext() and R.characteristic() != S.characteristic():
        if S._n > R._n:
            # Contraction is by name if the first target variable occurs
            # in the source ring. Otherwise only scalars can lift.
            if R._names and R._names[0] in S._names:
                return _lift_named(R, S._names, S._base, f._d.items(), S._dom.balanced)
            if not f.is_constant() or S._dom._ext():
                raise TypeError(_NO_MAPPING)
        elif S._dom._ext() and f._d:
            if not R.characteristic():
                raise TypeError("unable to convert %s to a rational" % f._leading()[1])
            ext = True
        if not ext:
            coeff = int
    if R._base is not S._base and (_is_number_field(S._base) or _ring_kind(R._base) in ("real", "complex")):
        # (through the embedding, and between floating-point fields by value)
        coeff = lambda c: _into_base(R._base, S._dom._out(c))
    if convert and not all(n in pos for n in S._names) and S._n <= R._n:
        d = {}
        for e, c in f._d.items():
            t = tuple(e) + (0,) * (R._n - S._n)
            d[t] = R._dom._add(d.get(t, R._dom.zero), R._dom._conv(coeff(c)))
        return MPolynomial(R, _integral(R, d))
    idx = []
    for k, name in enumerate(S._names):
        if name not in pos:
            if any(e[k] for e in f._d):
                g = _by_groups(R, f)
                if g is not None:
                    return g
                raise TypeError("cannot convert %r into %r: no variable %s" % (f, R, name))
            idx.append(None)
        else:
            idx.append(pos[name])
    if S._base is not R._base and _nested(S._base):
        g = _by_groups(R, f)
        if g is not None:
            return g
    d = {}
    for e, c in f._d.items():
        t = [0] * R._n
        for k, v in enumerate(e):
            if v:
                t[idx[k]] += v
        d[tuple(t)] = R._dom._add(d.get(tuple(t), R._dom.zero), R._dom._conv(coeff(c)))
    return MPolynomial(R, _integral(R, d))


def _expression_polynomial(R, x):
    # rewritten from public sources: Sage 10.10 printed answers, Lang, Algebra V §1
    from _sage_expr import Expression, _integral, _in_base
    if not x._names():
        try:
            return R(_in_base(R._base, x))
        except ValueError as err:
            if getattr(x, "_gaussian", False):
                raise TypeError("no image of this Gaussian coefficient") from err
            raise
    tag, *args = x._op()
    if tag == "symbol" and str(x) in R._names:
        return R.gen(R._names.index(str(x)))
    if tag in ("mul", "add"):
        # Keep the entire coefficient together. A product can belong to
        # the field even when its individual factors do not.
        import operator
        combine = operator.mul if tag == "mul" else operator.add
        identity = 1 if tag == "mul" else 0
        constant = _sa().SR(identity)
        value = R(identity)
        for a in args:
            term = Expression(a)
            if term._names():
                value = combine(value, _expression_polynomial(R, term))
            else:
                constant = combine(constant, term)
        return combine(value, R(_in_base(R._base, constant)))
    if tag == "neg":
        return -_expression_polynomial(R, Expression(args[0]))
    if tag == "pow":
        n = _integral(Expression(args[1]))
        if n is not None and n >= 0:
            return _expression_polynomial(R, Expression(args[0])) ** n
    raise TypeError("expected a polynomial in the specified variables")


def _plain_terms(R, s):
    """The polynomial over ZZ or QQ of a string like 2/3*x^2*y - x/2 + 1, a sum of products of numbers and powers of
    the variables; None for any other string.

    EXAMPLES::

        sage: R = QQ['x,y']; R('-2/3*x^2*y - x/2 + 3*4*x/6 + 1'), R('x - x'), R('2^3*x'), R('x**2*x')
        (-2/3*x^2*y + 3/2*x + 1, 0, 8*x, x^3)
    """
    import re
    if re.search(r"[^\w\s*^/+-]|\w\s+\w|\*\s+\*|[*^/+-]\s*[+-]|[*^/+-]\s*$", s) or not s.strip():
        return None
    d, zero = {}, (0,) * R._n
    for t in re.findall(r"[+-]?[^+-]+", re.sub(r"\s", "", s).replace("**", "^")):
        c, e, q = 1, list(zero), 1
        if t[0] in "+-":
            c, t = -1 if t[0] == "-" else 1, t[1:]
        for f in t.split("*"):
            m = re.fullmatch(r"(?:([0-9]+)|([^\W0-9]\w*)(?:\^([0-9]{1,4}))?)(?:/([0-9]+))?", f)
            if m is None or m[2] and m[2] not in R._names or m[4] and not int(m[4]):
                return None
            if m[1]:
                c *= int(m[1])
            else:
                e[R._names.index(m[2])] += int(m[3] or 1)
            q *= int(m[4] or 1)
        c, e = _F(c, q), tuple(e)
        d[e] = d[e] + c if e in d else c
    if R._base is _sa().ZZ and any(c.denominator != 1 for c in d.values()):
        return None
    return MPolynomial(R, d)


_DECIMAL_QUOTIENT = __import__("re").compile(r"/\s*[\d_]*\.|\.[\d_]*\s*/\s*\d").search


def _eval_string(R, s, expression=False, F=None):
    """The polynomial a string writes, its integers constants of R: 1/3 is
    exact, and in x^2/2 the power comes before the quotient.  The generators
    of the base ring have their names too.  A decimal is read over real and
    complex fields, over SR and in an expression.  With F, the field of
    fractions of R, the string is computed there.

    EXAMPLES::

        sage: R = QQ['x,y']; R('x^2/2'), R('x + 1 / 3').parent() is R, R('3/4^2 - y^2^2/2')
        (1/2*x^2, True, -1/2*y^4 + 3/16)
        sage: QQ['s']['x,y']('s^2/2*x + 0.5*y'), GF(9, 'b')['x,y']('b*x/2')
        (1/2*s^2*x + 1/2*y, (-b)*x)
        sage: for S, s in ((R, '0.5*x'), (ZZ['x,y'], 'x/2')):
        ....:     try: S(s)
        ....:     except TypeError: print('TypeError')
        TypeError
        TypeError
        sage: R('1_000*x + 0x10'), SR['x,y']('0.5*x'), Frac(ZZ['x,y'])('x/2 + 1/y')
        (1000*x + 16, 0.500000000000000*x, (x*y + 2)/(2*y))
    """
    if F is None and (R._base is _sa().ZZ or R._base is _sa().QQ):
        f = _plain_terms(R, s)
        if f is not None:
            return f
    from _sage_ff import _eval_str
    B, kind = R._base, _ring_kind(R._base)
    nested = _nested(B)
    if F is not None and B is _sa().ZZ and _DECIMAL_QUOTIENT(s):
        raise TypeError("unable to convert %r into %r" % (s, F))  # (1/3.0 is no integer, as Sage)
    if nested:
        names = {n: R(g) for n, g in zip(_own_names(nested[0]), B.gens())}
    elif kind in ("nf", "ff"):
        names = {B.variable_name(): R(B.gen())}
    else:
        names = {}
    names.update(zip(R._names, R.gens()))
    decimals = "exact" if kind in ("real", "complex") else "real" if B is _sa().SR else expression or bool(nested) and not nested[1]
    T, const = R if F is None else F, R if F is None else lambda c: F(R(c))
    if F is not None:
        names, decimals = {n: F(g) for n, g in names.items()}, decimals or B is _sa().ZZ or B is _sa().QQ
    try:
        return T(_eval_str(s, R._names[0], T(R.gen(0)), const, names, decimals=decimals, python=True if F is None else "/"))
    except (MemoryError, ZeroDivisionError):
        raise
    except Exception:
        raise TypeError("unable to convert %r into %r" % (s, T)) from None


# ------------------------------------------------------------------ common parents

# The univariate polynomial rings (and their subclasses), by class name: most
# are in modules not loaded until used.
_UNIVARIATE_RINGS = frozenset(("PolynomialRing_", "PolynomialRing_ff_", "PolynomialRing_nf_", "PolynomialRingInexact", "PolynomialRing_padic_"))


def _univariate_ring(o):
    """The ring of a univariate polynomial o, else None."""
    par = getattr(o, "parent", None)
    if not callable(par) or not hasattr(o, "variable_name"):
        return None
    S = par()
    return S if any(k.__name__ in _UNIVARIATE_RINGS for k in type(S).__mro__) else None


def _number_parent(o):
    """The ring a number coerces from (Python's too: an int is in ZZ, a float
    in RDF), else None.  A string, a list, a dict or None is no number:
    R('x') and R({(1, 0): 2}) convert them, arithmetic does not; nor is a
    vector or a matrix (vector(GF(7), [1, 2]) read as 1 + 2*a in GF(49))."""
    sa = _sa()
    if isinstance(o, (list, tuple, dict, str)) or hasattr(o, "nrows") or hasattr(o, "dot_product") or getattr(o, "_is_ffvector", False):
        return None
    if type(o) is not bool and callable(getattr(o, "parent", None)) and not isinstance(o, type):
        # rewritten from public sources: Sage's reference manual, Coercion
        # (Basic Arithmetic Rules; the pushout page, QuotientFunctor) and
        # Quotient Rings; Wikipedia, Quotient ring, Properties; printed answers
        # Whether the ring meets another is for _common_base to say. (The field
        # of an element of an order; SR; None for a point or a permutation.)
        P = _parent_of(o)
        return sa.SR if P is None and o.parent() is sa.SR else P
    if isinstance(o, int):
        return sa.ZZ
    if isinstance(o, _F):
        return sa.QQ
    if isinstance(o, float):
        return sa.RDF
    if isinstance(o, complex):
        return sa.CDF
    if hasattr(type(o), "__index__") and type(o).__module__ == "numpy":
        return sa.ZZ
    return None


def _common_base(B, P):
    """The ring where elements of B and P meet by coercion: QQ for ZZ and QQ,
    GF(7) for ZZ and GF(7), or for Z/14 and GF(7); None where there is none
    (QQ and GF(7), GF(5) and GF(7)); NotImplementedError where that is not
    known here."""
    if P is B:
        return B
    if type(B).__name__ == "FiniteField_ext" == type(P).__name__:
        from _sage_ff import _ff_common
        return _ff_common(B, P)
    if _nested(B) or _nested(P):
        return _nested_base(B, P)
    a, b = _kind(B), _kind(P)
    if a != b and "nf" in (a, b) and {a, b} & {"real", "complex", "AA", "QQbar"}:
        return _join(B, P)  # (by the field's embedding)
    import _sage_ffmat
    try:
        return _sage_ffmat._vector_pushout(B, P)
    except NotImplementedError:
        pass
    try:
        c, d = int(B.characteristic()), int(P.characteristic())
    except Exception:
        raise NotImplementedError("where %s and %s meet is not known in sagebrush yet" % (B, P))
    if c and d:
        if math.gcd(c, d) == 1:
            return None
    elif c != d:
        # only a ring built on ZZ maps to characteristic p
        import _parents
        if not _parents._on_zz_(P if c else B):
            return None
    J = _join(B, P)
    if J is not None:
        return J
    raise NotImplementedError("where %s and %s meet is not known in sagebrush yet" % (B, P))


def _nested(B):
    """(D, fractions) for a ring B with variables of its own: the ring D of
    polynomials, and whether B is its field of fractions; None for a ring
    of numbers."""
    fractions = type(B).__name__ == "_FractionField"
    D = B.ring() if fractions else B
    return (D, fractions) if isinstance(D, MPolynomialRing_) or any(k.__name__ in _UNIVARIATE_RINGS for k in type(D).__mro__) else None


def _has_variables(B):
    """Whether the elements of the ring B are printed in variables of their own: polynomials, fractions, series, classes."""
    return type(B).__name__ in ("QuotientRing_", "SeriesRing_") or _nested(B) is not None


def _own_names(D):
    return tuple(D._names) if isinstance(D, MPolynomialRing_) else (str(D.variable_name()),)


def _name_order(f):
    """The names of the variables of the ring of the polynomial or fraction f in their order, its coefficients' first.

    EXAMPLES::

        sage: from _sage_mpoly import _name_order
        sage: _name_order(QQ['s']['y,z'](2)), _name_order(Frac(RR['x'])(2))
        (('s', 'y', 'z'), ('x',))
    """
    f = getattr(f, "_num", f)
    names, q = (), (f._ring if isinstance(f, MPolynomial) else f.parent(), False)
    while q:
        names = _own_names(q[0]) + names
        q = _nested(q[0].base_ring())
    return names


def _names_meet(o, f):
    """Whether o is a number, or a polynomial or fraction of f's characteristic whose variables and f's have one order.

    EXAMPLES::

        sage: from _sage_mpoly import _names_meet
        sage: f = Frac(QQ['s']['y,z'])(2); _names_meet(2, f), _names_meet(RDF['y'](2), f), _names_meet(RR['z,w'](2), f)
        (True, True, True)
        sage: _names_meet(QQ['x'](2), f), _names_meet(RR['z,y'](2), f), _names_meet(GF(5)['y'](2), f), _names_meet(SR['x'](2), f)
        (False, False, False, True)
    """
    if not _parents._is_a(o, _parents._OF_POLYNOMIALS):
        return True
    if o.parent().characteristic() != f.parent().characteristic():
        return False
    names, B = _name_order(o), getattr(o, "_num", o).parent().base_ring()
    while _nested(B):
        B = _nested(B)[0].base_ring()
    if B is _sa().SR:
        return True  # (f is an element of SR there, whatever its variables are)
    if _ring_kind(B) == "nf" and _nested(f._num._ring._base)[1] and set(names) == set(f._num._ring._names):
        return True  # (both are in the field of the fractions over K(s), in any order)
    return _frac_more()._merge_names(_name_order(f), names) is not None


def _nested_base(B, P):
    """_common_base where B or P has variables of its own: QQ[t] for ZZ[t] and
    1/2, or for ZZ[t] and QQ[t]; the field of fractions if one of them is one.

    EXAMPLES::

        sage: R.<x,y> = ZZ['t'][]; t = R.base_ring().gen(); t*x + t, (x + y)(t, 1)
        (t*x + t, t + 1)
        sage: (x/2).parent().base_ring(), (x*(1/QQ['t'].gen())).parent().base_ring()
        (Univariate Polynomial Ring in t over Rational Field, Fraction Field of Univariate Polynomial Ring in t over Rational Field)
    """
    if B == P:
        return B
    a, p = _nested(B), _nested(P)
    if a is None:
        a, p, B, P = p, a, P, B
    D, fractions = a
    if type(P).__name__ == "QuotientRing_":
        return None
    if p is None:
        k = D.base_ring()
        C = k if fractions and P is _sa().QQ else _common_base(k, P)
        if C is None:
            return None
        if C == k:
            return B
        T = D.change_ring(C)
    else:
        E = p[0]
        fractions = fractions or p[1]
        m, n = _own_names(D), _own_names(E)
        if set(m) < set(n):
            D, E, m, n = E, D, n, m
        if D == E:
            T = D
        elif m == n and not isinstance(D, MPolynomialRing_):
            C = _common_base(D.base_ring(), E.base_ring())
            T = None if C is None else D if C == D.base_ring() else E if C == E.base_ring() else D.change_ring(C)
        elif isinstance(D, MPolynomialRing_) and set(n) <= set(m) and not _nested(E.base_ring()):
            T = _common_ring(D, E)
        elif not set(m) & set(n) and _nested(D.base_ring()):
            # (t of ZZ[t] in ZZ[t][s])
            C = _nested_base(D.base_ring(), P)
            T = None if C is None else D if C == D.base_ring() else D.change_ring(C)
            fractions = a[1]
        else:
            T = None
        if T is None:
            return None
    T = T.fraction_field() if fractions else T
    return B if T == B else P if T == P else T


def _over_base(f, o):
    """_operands where the base ring A of f's ring R has variables of its own
    and o meets A: o is then a constant of the ring in R's variables over the
    ring where they meet.  None if o does not meet A (its variables are then
    read as R's)."""
    R, P = f._ring, o.parent()
    A = R._base
    if P == A:
        return f, MPolynomial(R, {(0,) * R._n: R._dom._conv(o)} if o else {})
    p = _nested(P)
    if p is None:
        return None
    n, D = _own_names(p[0]), _nested(A)[0]
    if n[0] in R._names:
        if type(o).__name__ != "_TowerPolynomial":
            return None
        # (x of ZZ[t][x] is the x of ZZ[t][x, y])
        C = _nested_base(A, P.base_ring())
        if C is None:
            return None
        T, i = R if C == A else R.change_ring(C), R._names.index(n[0])
        return f if T is R else _map_vars(f, T), T({tuple(k if j == i else 0 for j in range(T._n)): T._base(c) for k, c in enumerate(o.list())})
    if p[1] and set(n) & set(R._names):
        return None  # (1/s of Frac(QQ[s, x, y]) beside QQ[s][x, y]: its x is R's, for _regrouped_ring)
    # (a ring in more variables than the base's: Sage joins all of them in one ring)
    if not p[1] and not set(n) <= set(_own_names(D)) and not _nested(D.base_ring()):
        return None
    J = _nested_base(A, P)
    if J is None:
        return None
    T = R if J == A else R.change_ring(J)
    return f if T is R else _map_vars(f, T), T({(0,) * T._n: T._base(o)})


def _regrouped(f, o):
    """_operands for f and o, one over a ring with variables of its own and the other in some of these beside the
    first one's: s*x of QQ[s, x, y] is that of QQ[s][x, y].  None for others, False where they have no common ring
    (s must come before x and y).

    As in Sage the ring is that of the left one if it holds all the variables, else the nested one, over one base;
    over a larger base, or with more variables, it is the flat one.

    EXAMPLES::

        sage: X = QQ['s']['x,y'].gen(); s, x, y = QQ['s,x,y'].gens(); u = ZZ['s,x,y'].gen()
        sage: X - x, s*X - x*s, X.parent()(X.base_ring().gen()) - s
        (0, 0, 0)
        sage: (s^2 + X).degree(), (s^2 + X)(2, 3, 4), (X + s^2).parent() is X.parent(), (u + X).parent() is X.parent()
        (2, 7, True, True)
        sage: (ZZ['s']['x,y'].gen() + s).parent() is s.parent(), X == QQ['x,s'].gen()
        (True, False)
    """
    T = _regrouped_ring(f._ring, o._ring)
    return (_regroup(T, f), _regroup(T, o)) if T else T


def _regrouped_ring(L, S, kind=""):
    """The ring of _regrouped for the rings L on the left and S on the right; for fractions the ring of the numerators:
    kind "FF" for two (the left one's ring counts), "FP" for a fraction from L and a polynomial from S in either order
    (the fraction's ring counts).  Where the one ring has more variables, after those of the other, a fraction may be
    a constant for them: the ring is then QQ(s, x, y)[z].

    EXAMPLES::

        sage: s, x, y = QQ['s,x,y'].gens(); X = QQ['s']['x,y'].gen(); z = QQ['s,x,y,z'].gen(3)
        sage: (1/s + 1/X).denominator().degree(), (1/X + 1/s).denominator().degree(), (1/s + 1/X)(2, 3, 4)
        (2, 1, 5/6)
        sage: (X + 1/s).parent() == (1/s).parent(), (1/X + s).parent() == (1/X).parent(), (z + 1/X).parent()
        (True, True, Univariate Polynomial Ring in z over Fraction Field of Multivariate Polynomial Ring in s, x, y over Rational Field)
    """
    R, flat = (L, S) if _nested(L._base) else (S, L)
    p = _nested(R._base)
    if not p or _nested(flat._base) or _nested(p[0].base_ring()):
        return None
    D, own, names = p[0], [n for n in _own_names(p[0]) if n not in R._names], flat._names
    places = [names.index(n) for n in own if n in names]
    more = set(names) - set(own) - set(R._names)
    if not places or more and not set(R._names) <= set(names):
        return None
    C = _common_base(D.base_ring(), flat._base)
    if C is None:
        return None
    if any(n in names and names.index(n) < max(places) for n in R._names) or places != sorted(places) and not (
            C == D.base_ring() == flat._base and set(own) | set(R._names) == set(names)):
        return False
    J = D if C == D.base_ring() else D.change_ring(C)
    J = J.fraction_field() if p[1] else J
    if kind:
        # (for a nested ring over QQ(s) the variables of both without s, over it; else all of them)
        a, b = [n for n in names if not p[1] or n not in own], ([] if p[1] else own) + list(R._names)
        if p[1] and kind == "FP" and L is flat and [n for n in a if n in b] != [n for n in b if n in a]:
            return False
        if p[1] or len(own) == len(_own_names(D)):
            T = _fraction_ring(a, b, J if p[1] else C, J != R._base, p[1] or C != flat._base, L is flat, kind)
            if T is not None:
                return flat if T == flat else R if T == R else T
    whole = set(own) | set(R._names) <= set(names)
    if not p[1] and len(own) == len(_own_names(D)) and (C != D.base_ring() or more or whole and C == flat._base and L is flat):
        if whole:
            return flat if C == flat._base else flat.change_ring(C)
        return _sa().PolynomialRing(C, own + list(R._names) + [n for n in names if n in more])
    if more:
        return _sa().PolynomialRing(J, [n for n in names if n not in own]) if p[1] else None
    return R if J == R._base else R.change_ring(J)


def _fraction_ring(names, inner, C, a, b, left, kind):
    """_regrouped_ring for fractions, None where it is that for polynomials: over C, in the variables names of the flat
    ring and inner of the nested one; a and b are whether C is more than the base of the nested, the flat ring, left
    whether the fraction (of two, the left one) is over the flat one."""
    PR, few, many = _sa().PolynomialRing, names, names
    if kind == "FP":
        few, many = (names, inner) if left else (inner, names)
    elif a and set(names) < set(inner):
        many = inner
    elif b and set(inner) < set(names):
        few = inner
    if few and len(few) < len(many) and many[:len(few)] == few:
        k = len(few)
        return PR(PR(C, few if k > 1 else few[0]).fraction_field(), many[k:] if len(many) > k + 1 else many[k])
    if kind == "FP" and left:
        return PR(C, names if set(inner) <= set(names) else inner)
    return None


def _over_fraction_field(T, L, S):
    """Whether the _regrouped_ring T of L and S is one like QQ(s, x, y)[z]."""
    p = _nested(T.base_ring())
    if not p or not set(_own_names(p[0])) & set((L if _nested(L._base) else S)._names):
        return False
    if set(_own_names(p[0])) & set(_own_names(T)):
        raise TypeError("the names of the variables of %r don't tell them apart" % (T,))
    return p[1]


def _cleared(G, f):
    """(g, h) in the ring G of all the variables with f = g/h, for a polynomial f grouped as it may be: (z, x) for
    1/x*z over QQ(x)."""
    p = _nested(f._ring._base)
    if not p or not any(_is_fraction(c) for c in f._d.values()):
        return _regroup(G, f), G.one()
    S, D, h, rows = f._ring.change_ring(p[0]), p[0], p[0](1), []
    for e, c in f._d.items():
        c, d = (D(c.numerator()), D(c.denominator())) if _is_fraction(c) else (D(c), D(1))
        # (over h*d, or h if that is d: rounded coefficients don't cancel)
        if d != h:
            rows, c, h = [(t, a * d) for t, a in rows], c * h, h * d
        rows.append((e, c))
    return _regroup(G, S(dict(rows))), _regroup(G, S(h))


def _over_fractions(T, n, d, fraction):
    """n/d in the ring T over the field of fractions of a ring A, or a fraction over T, for polynomials n and d
    in variables of A and T, grouped as they may be."""
    K = T.base_ring()
    A, x = K.ring(), T.gens()
    k = A.ngens()
    G, r = _sa().PolynomialRing(A.base_ring(), [str(g) for g in A.gens() + x]), []
    (n, a), (d, b) = _cleared(G, n), _cleared(G, d)
    for f in (n * b, d * a):
        t = {}
        for e, c in f.dict().items():
            t.setdefault(tuple(e[k:]), {})[tuple(e[:k]) if k > 1 else e[0]] = c
        r.append({e: K(A(c)) for e, c in t.items()})
    zero = (0,) * len(x)
    if set(r[1]) == {zero}:
        r = [{e: c / r[1][zero] for e, c in r[0].items()}, {zero: K(1)}]
    else:
        fraction = True
    n, d = (sum((T(c) * math.prod(g ** i for g, i in zip(x, e)) for e, c in f.items()), T(0)) for f in r)
    return T.fraction_field()(n, d) if fraction else n


def _by_groups(R, f):
    """f in the ring R if one of the two rings is nested and the other has all its variables (s*x of QQ[s, x, y] in
    QQ[s][x, y] and the reverse), else None.

    EXAMPLES::

        sage: F = QQ['s,x,y']; N = QQ['s']['x,y']; s, x, y = F.gens(); X = N.gen()
        sage: N(s*x + 1), F(N(s)*X).degree(), Frac(N)(s/x), matrix([[X, s]]), vector([X, s])
        (s*x + 1, 2, s/x, [x s], (x, s))
    """
    S, p, q = f._ring, _nested(R._base), _nested(f._ring._base)
    if bool(p) == bool(q) or not set(_own_names((p or q)[0])) | set((R if p else S)._names) <= set((S if p else R)._names):
        return None
    try:
        return _regroup(R, f) if _regrouped_ring(R, S) == R else None
    except NotImplementedError:
        return None


def _regroup(T, f):
    """f in the ring T of _regrouped, by the names of the variables."""
    p, q = _nested(f._ring._base), _nested(T._base)
    if f._ring is T or bool(p) == bool(q):
        return f if f._ring is T else _map_vars(f, T)
    d = {}
    if q:
        J, S = T._base, f._ring
        gens = dict(zip(_own_names(q[0]), J.gens()))
        for e, c in f._d.items():
            c, e = J(S._dom._out(c)), dict(zip(S._names, e))
            t = tuple(e.pop(n, 0) for n in T._names)
            for n, k in e.items():
                if k:
                    c *= gens[n] ** k
            d[t] = d[t] + c if t in d else c
        return T(d)
    own, at = _own_names(p[0]), [T._names.index(n) for n in f._ring._names]
    for e, c in f._d.items():
        for k, a in c.dict().items() if hasattr(c, "dict") else ((k, a) for k, a in enumerate(c.list()) if a):
            t = [0] * T._n
            for i, v in zip(at, e):
                t[i] = v
            for n, v in zip(own, k if hasattr(k, "__len__") else (k,)):
                t[T._names.index(n)] += v
            t = tuple(t)
            d[t] = d[t] + a if t in d else a
    return T(d)


def _float_base(A, B, C, a=(), b=()):
    """C, the common ring of A and B, as Sage chooses between RDF and RR (or CDF and CC): for polynomials
    over A in the variables a and over B in the variables b (none: a number of B), it is RDF or CDF if
    the ring that holds the variables of both has such a base (if they have the same ones, the ring that
    the other maps to).

    EXAMPLES::

        sage: x = RR['x,y'].gen(); z = RDF['x,y,z'].gen(2); u = RDF['x,y'].gen()
        sage: (x + RDF(1)).base_ring(), (u + RR(1)).base_ring()
        (Real Field with 53 bits of precision, Real Double Field)
        sage: (x + z).base_ring(), (x + u).base_ring(), (u + x).base_ring()
        (Real Double Field, Real Field with 53 bits of precision, Real Double Field)
        sage: x = RealField(30, rnd='RNDD')['x,y'].gen(); (x + RR(1)/3), (x + RR(1)).base_ring()
        (x + 0.33333333, Real Field with 30 bits of precision and rounding RNDD)
    """
    double = lambda K: "Double" in type(K).__name__
    if C is not None and _ring_kind(A) == _ring_kind(B) == "real":
        from _sage_rpoly import _coarser, _info, _meet_scalar, _rounding
        if _rounding(A) != "RNDN" or _rounding(B) != "RNDN":
            # (with its rounding: as with a number where the one ring holds the other's variables)
            a, b = set(a), set(b)
            return C if a == b else _meet_scalar(A, _info(B), B) if b < a else _meet_scalar(B, _info(A), A) if a < b else _coarser(A, B)
    if C is None or double(A) == double(B) or not {_ring_kind(A), _ring_kind(B)} <= {"real", "complex"}:
        return C
    a, b = set(a), set(b)
    K = (A if a != b or _may_coerce(B, A) or not _may_coerce(A, B) else B) if b <= a else B if a <= b else None
    from _sage_rpoly import _field, _info
    cplx, prec = _info(C)[1:]
    return _field(K is not None and double(K) and prec == 53 and _info(K)[1] == cplx, cplx, prec)


def _common_ring(R, S):
    """The polynomial ring where the ring R and the polynomial ring S (in one
    variable or several) meet, as Sage's coercion finds it, or None:

    - one of them, where the other coerces into it: its variables are among
      this one's, and its base ring maps to this one's (R, if both do);
    - else the ring over the base rings' common ring, in the variables of both
      in the one order that both fix, for two rings with the same term order
      (_merge_names).

    EXAMPLES::

        sage: R.<x,y> = ZZ[]; S.<y,z> = QQ[]; u = GF(7)['x'].gen()
        sage: (x + S.gen(0)/2).parent(), (x + u).parent()
        (Multivariate Polynomial Ring in x, y, z over Rational Field, Multivariate Polynomial Ring in x, y over Finite Field of size 7)
    """
    meets = R.__dict__.setdefault("_meets", {})
    hit = meets.get(id(S))
    if hit is not None and hit[0] is S:
        return hit[1]
    A, B = R._base, S.base_ring()
    multi = isinstance(S, MPolynomialRing_)
    a, b = tuple(R._names), tuple(S._names) if multi else (str(S.variable_name()),)
    C = _float_base(A, B, _common_base(A, B), a, b if multi else ())
    SR = _sa().SR
    if C is None or C is SR and A is not SR and B is not SR:
        T = None
    elif C == A and set(b) <= set(a):
        T = R
    elif multi and C == B and set(a) <= set(b):
        T = S
    elif not multi:
        T = None if b[0] not in a else _sa().PolynomialRing(C, b[0]) if len(a) == 1 else MPolynomialRing(C, None, a)
    elif R._order != S._order:
        T = None
    elif a == b:
        T = R.change_ring(C)
    else:
        m = _frac_more()._merge_names(a, b)
        T = None if m is None else MPolynomialRing(C, None, m)
    while len(meets) >= _MEETS_CACHE:
        del meets[next(iter(meets))]
    meets[id(S)] = (S, T)
    return T


_MEETS_CACHE = 8


def _into(T, f):
    """The polynomial f in the ring T, by variable name (its base ring maps
    to T's); TypeError if f has a variable that T does not."""
    if not isinstance(T, MPolynomialRing_):
        return f.univariate_polynomial(T) if isinstance(f, MPolynomial) else T(f)
    if isinstance(f, MPolynomial):
        return f if f._ring is T else _map_vars(f, T)
    P = _univariate_ring(f)
    if P is not None and not _is_fraction(f) and _is_number_field(P.base_ring()) and not _is_number_field(T._base):
        i = T._names.index(str(P.gen()))  # (by the field's embedding)
        return T({tuple(k if j == i else 0 for j in range(T._n)): _into_base(T._base, c) for k, c in enumerate(f.list())})
    return T(f)


def _floor(f, g):
    """f // g in their common ring: the quotient, in a fraction field.

    EXAMPLES::

        sage: A.<s> = QQ[]; B.<x,y> = A[]; f = (s^2 + 1)*x + s*y*x; f//(s*x), f.quo_rem(s*x)
        (y, (y + s, x))
        sage: (15/4*x^2 + s*y)//1.1, (7*x)//CC(1, 1)
        (3.40909090909091*x^2 + 0.909090909090909*s*y, (3.50000000000000 - 3.50000000000000*I)*x)
    """
    if isinstance(f, MPolynomial) and not f and g:
        return f
    if isinstance(g, MPolynomial) and len(g._d) == 1 and _is_poly_ring(g._ring._base):
        # (as Sage: by a single term only the terms it divides exactly count)
        return _quotient_term(f, g)
    return f / g if not hasattr(f, "quo_rem") else f.quo_rem(g)[0]


def _remainder(f, g):
    """f % g in their common ring; a fraction field has no %, as in Sage."""
    if _is_fraction(f):
        P = _parent_text(f)
        raise TypeError("unsupported operand parent(s) for %%: '%s' and '%s'" % (P, P))
    return f.quo_rem(g)[1]


def _no_divmod(f, g):
    return TypeError("unsupported operand parent(s) for divmod: '%s' and '%s'" % (_parent_text(f), _parent_text(g)))


def _divmod(f, g, o):
    """divmod in the common ring of polynomials, o being the operand as given: Sage has none over SR, nor
    between a number and a polynomial over an inexact ring."""
    if isinstance(f, MPolynomial):
        A, polynomials = f._ring._base, isinstance(o, MPolynomial) or _univariate_ring(o) is not None
        if A is _sa().SR or type(o).__name__ == "Expression" or not (polynomials or A.is_exact()):
            raise _no_divmod(f, g)
    return _floor(f, g), _remainder(f, g)


def _ordered(f, op, g):
    """f op g (one of <, <=, >, >=) in their common parent; fractions by the
    products of numerator and denominator, as in Sage.

    EXAMPLES::

        sage: R.<x,y> = QQ[]; -x < x, x - y < x, x^2 > -3*x, -x/y < x < x/(y + 1)*y^2
        (True, True, True, True)
        sage: R.<x,y> = GF(7)[]; sorted([x, 2*x, 3*x, 4*x, 6*x, R(0)])
        [0, x, 2*x, 3*x, -3*x, -x]
    """
    if isinstance(f, MFraction):
        f, g = f._num * g._den, g._num * f._den
    if isinstance(f, MPolynomial):
        f, g = _frac_more()._compare(f, g), 0
    return f < g if op == "<" else f <= g if op == "<=" else f > g if op == ">" else f >= g


def _twice(f):
    """Whether the ring of f has a variable among its coefficients too: x of QQ[s][x, y] is that of QQ[s, x][y, z], not
    another one beside it."""
    n = f._num if _is_fraction(f) else f
    R = n._ring if isinstance(n, MPolynomial) else _univariate_ring(n)
    p = R is not None and _nested(R.base_ring())
    if not p:
        return False
    names = list(_own_names(R))
    while p:
        names += _own_names(p[0])
        p = _nested(p[0].base_ring())
    return len(set(names)) < len(names)


def _met(f, o, op, reflected):
    """_by_names, for operands that have no common ring by the rules here; None if there is none."""
    from _sage_frac import _met
    return _met(f, o, op, reflected)


def _operands(f, o, strict=False):
    """(a, b): the polynomial f and o (a polynomial or a number) in their
    common parent; False if they have none, None if o is something else or
    that is not known here.  This is coercion, not R(o): a conversion also
    reduces 1/2 modulo 7, lifts 3 in GF(7) to 3 in QQ and parses strings.
    strict (for ==): in the ring that Sage finds only."""
    R = f._ring
    if isinstance(o, int) and type(o) is not int:
        o = int(o)  # (Sage's Integer beside Python's int)
    if type(o) is not int and not (isinstance(o, MPolynomial) and o._ring is R) and _nested(R._base) and callable(getattr(o, "parent", None)):
        t = _over_base(f, o)
        if t is not None:
            return t
    if type(o).__name__ == "QuotientElement" and o.parent() != R._base:
        return None  # (its own arithmetic: x of QQ[x, y] is w in QQ[x]/(x^2 + 1), and y nothing there)
    if isinstance(o, MPolynomial):
        if o._ring is not R and _nested(o._ring._base):
            t = _over_base(o, f)
            if t is not None:
                return t[1], t[0]
        S = o._ring
        if S is R:
            return f, o
        if S == R:
            return f, MPolynomial(R, o._d)
        try:
            t = _regrouped(f, o)
        except NotImplementedError:
            t = None
        if t is not None:
            return t
    elif type(o) is int:
        return f, R(o)
    else:
        from _sage_frac import _tower
        if _tower(o):
            return None  # (its own arithmetic, in the outer ring)
        S = _univariate_ring(o)
    if _is_fraction(o):
        if isinstance(o, MFraction):
            # (in the fraction's ring if f's maps to it)
            t = _fraction_operands(o, f, strict)
            return (t[1], t[0]) if t else t
        return _fraction_operands(MFraction(f, R.one(), False), o, strict)
    try:
        if S is None:
            return _with_number(f, o, strict)
        T = _common_ring(R, S)
        if T is not None:
            return _into(T, f), _into(T, o)
        return False
    except NotImplementedError:
        return None


def _is_fraction(o):
    return isinstance(o, MFraction) or type(o).__name__ == "FractionFieldElement"


def _fraction_operands(F, o, strict=False):
    """_operands for a fraction F: (F, o) in the field of fractions of the
    ring where the numerators meet: over K beside every number of a field K
    (Sage converts K(2) to QQ, and refuses u/v + a)."""
    from _sage_frac import _tower
    if _tower(o):
        return None
    R = F._num._ring
    S = o._num._ring if isinstance(o, MFraction) else None
    if S is R:
        return F, o
    if _nested(R._base) and callable(getattr(o, "parent", None)):
        # (o a coefficient of F, or a fraction of them)
        t = [_over_base(F._num, c) for c in ((o.numerator(), o.denominator()) if _is_fraction(o) else (o,))]
        if t[0] is not None:
            T = t[0][0]._ring
            if not T.is_integral_domain():
                return False
            return F if T is R else MFraction(t[0][0], _map_vars(F._den, T)), MFraction(t[0][1], t[-1][1] if len(t) > 1 else T.one(), len(t) > 1)
    if S is not None:
        n, d = o._num, o._den
    elif type(o).__name__ == "FractionFieldElement":
        n, d = o.numerator(), o.denominator()
        S = n.parent()
    elif isinstance(o, QuotientRingElement) or type(o).__name__ == "QuotientElement":
        return False
    else:
        S, n, d = o._ring if isinstance(o, MPolynomial) else _univariate_ring(o), o, None
    if S is not None and isinstance(S, MPolynomialRing_) and bool(_nested(R._base)) != bool(_nested(S._base)):
        swap = d is not None and _nested(S._base)
        try:
            T = None if swap and not set(R._names) & set(S._names) else _regrouped_ring(R, S, "FP" if d is None else "FF")
        except NotImplementedError:
            T = None
        if T is False:
            return False
        if T is not None:
            if _over_fraction_field(T, R, S):
                one = R.one()
                return _over_fractions(T, F._num, F._den, d is not None), _over_fractions(T, n, one if d is None else d, d is not None)
            return (F if T is R else MFraction(_regroup(T, F._num), _regroup(T, F._den))), MFraction(
                _regroup(T, n), T.one() if d is None else _regroup(T, d), d is not None)
        if swap:
            t = _fraction_operands(o, F, strict)
            return (t[1], t[0]) if t else t
    if S is None:
        P = _number_parent(o)
        if P is None:
            return None
        if P is _sa().QQ:
            # QQ maps to every field that ZZ maps to (over ZZ the sum stays
            # there, (2*x + y)/(2*y); over GF(7) 1/2 is 4)
            q = _F(o)
            return F, MFraction(R(q.numerator), R(q.denominator))
        try:
            t = _with_number(F._num, o)
        except NotImplementedError:
            t = None
        if not t:
            return t
        T = t[0]._ring
        if T is not R and not T.is_integral_domain():
            return False
        return (F if T is R else MFraction(t[0], _into(T, F._den))), MFraction(t[1], T.one(), False)
    try:
        T = _common_ring(R, S)
        if T is None:
            return False
        elif not isinstance(T, MPolynomialRing_):
            T = R.change_ring(T.base_ring())
        elif isinstance(o, MPolynomial) and T != R and R._n > 1 and R._base is not _sa().ZZ and (
                R._order != S._order or tuple(n for n in S._names if n in R._names) != tuple(n for n in R._names if n in S._names)):
            # (Frac(QQ[y,x]) and K[x,y] do not meet, though the polynomials do)
            return False
    except NotImplementedError:
        return None
    if not T.is_integral_domain():
        return False
    try:
        a = F if T is R else MFraction(_into(T, F._num), _into(T, F._den))
        return a, MFraction(_into(T, n), T.one() if d is None else _into(T, d), T is not S)
    except TypeError:
        return False


_ARITHMETIC = ("+", "-", "*", "/")


def _symbolic(f, o):
    """(f, o) in the symbolic ring, for a polynomial or a fraction f and an expression o; None where f
    has no image there (characteristic p).  Over SR the expression is a constant of f's ring.

    EXAMPLES::

        sage: T, U = SR['t, u'].gens(); a = SR.var('a')
        sage: (a*T).parent() is T.parent(), (a/T).parent(), (a*T + 1).subs(t=U)
        (True, Fraction Field of Multivariate Polynomial Ring in t, u over Symbolic Ring, a*u + 1)
    """
    SR = _sa().SR
    R = f._num._ring if isinstance(f, MFraction) else f._ring
    if R._base is SR:
        c = MPolynomial(R, {(0,) * R._n: o})
        return f, c if isinstance(f, MPolynomial) else MFraction(c, R.one(), False)
    if getattr(o, "_gaussian", False) and type(R._base).__name__ == "NumberField_absolute":
        # (I is the field's square root of -1 where it has one, as Sage)
        from _sage_ffmat_nf import _i_scalar
        o = _i_scalar(R._base, o)
        if type(o).__name__ == "NumberFieldElement":
            c = MPolynomial(R, {(0,) * R._n: o} if o else {})
            return f, c if isinstance(f, MPolynomial) else MFraction(c, R.one(), False)
    try:
        if isinstance(f, MFraction):
            return (None if f._num._ring.characteristic() else (SR(f._num) / SR(f._den), o))
        return None if f._ring.characteristic() else (SR(f), o)
    except (TypeError, NotImplementedError):
        return None


def _relation(f, o, op, left=False):
    """The symbolic relation f op o (o op f if left) of a polynomial or a fraction f and an expression o, as Sage writes
    it; None for another o, the number I among them, over SR, and where f has no image in SR (characteristic p).
    An equation is no expression to compare with: it differs from f, and neither is less.

    EXAMPLES::

        sage: x, y = QQ['x,y'].gens(); z = var('z')
        sage: x == z, x/y != z/2, 1/x < z, bool(1/x == 1/SR.var('x')), GF(7)['x,y'].gen() == z
        (x == z, x/y != 1/2*z, (1/x) < z, True, False)
        sage: z < x, (z == 1/x).lhs(), x == I, x == (z == 1), (z == 1) != x
        (z < x, z, False, False, True)
    """
    if type(o).__name__ != "Expression" or getattr(o, "_gaussian", False):
        return None
    R = (f._num if isinstance(f, MFraction) else f)._ring
    if R._base is _sa().SR or R.characteristic():
        return None
    if o._s[:1] == "R":
        return op == "!="
    t = _symbolic(f, o)
    return None if t is None else t[1]._rel(op, t[0]) if left else t[0]._rel(op, t[1])


def _with_number(f, o, strict=False):
    """_operands for a number o."""
    R, o = f._ring, _of_field(o)
    P = _number_parent(o)
    if P is None:
        return None
    if callable(getattr(P, "default_prec", None)):
        # a power or Laurent series ring has its own arithmetic
        return False if strict and _common_base(R._base, P.base_ring()) is None else None
    if P is _sa().SR:
        if R.characteristic():
            return False
        # an expression that is a polynomial (Sage computes in SR)
        for T in (R, R.change_ring(_sa().QQ)) if R._base is _sa().ZZ else (R,):
            try:
                return _into(T, f), T(o)
            except (TypeError, ValueError, ArithmeticError):
                pass
        return None
    C = _float_base(R._base, P, _common_base(R._base, P), R._names or ("",))
    if C is not None and C is not R._base and C != R._base and P.characteristic() == 1 and R._base is not _sa().ZZ:
        return False  # (Z/1 acts on nothing else, though Z/1[x] meets Z/6[x])
    if C is None:
        return False
    c = _into_base(C, o) if _is_number_field(P) else o if C is R._base or C == R._base else C(o)
    if C is R._base or C == R._base:
        return f, R(c)
    T = R.change_ring(C)
    return _map_vars(f, T), T(c)


def _parent_text(o):
    return "%s" % (_sa().parent(o),)


def _coerced(R, x):
    """x in the ring R by coercion, for the methods that work in one given
    ring (reduce, ideals); Sage's TypeError if there is none.  An x of a
    larger ring with the same base that equals an element of R is that
    element (x + 1 in QQ[x,y,z], for R = QQ[x,y])."""
    if isinstance(x, MPolynomial) and x._ring is R:
        return x
    try:
        if not isinstance(x, MPolynomial) and _univariate_ring(x) is None and _number_parent(x) is not None:
            _common_base(R._base, _number_parent(x))  # (refuse what is not known: 3 + O(7^5) and QQ)
        t = _operands(R.zero(), x)
    except NotImplementedError:
        t = None
    if t:
        T = t[0]._ring
        if T == R:
            return t[1] if t[1]._ring is R else MPolynomial(R, t[1]._d)
        if T._base == R._base:
            try:
                return _into(R, t[1])
            except (TypeError, ValueError, ArithmeticError, NotImplementedError):
                pass
    raise TypeError("no canonical coercion from %s to %s" % (_parent_text(x), R))


def _operands_ring(R, S):
    """The ring where R and S meet (None: nowhere)."""
    t = _operands(R.zero(), S.zero())
    return t[0]._ring if t else None


def _is_residue(c):
    from _sage_ff import IntegerMod
    return isinstance(c, IntegerMod)


def _maps_to(R, S):
    """Whether the ring R maps to S."""
    return _operands_ring(S, R) == S


def _foreign(R, S):
    """Whether the polynomial ring S does not map to R (or to a ring over a
    larger ring of the same characteristic): its variables are not R's even
    when their names are."""
    if S is R:
        return False
    try:
        C = _common_base(R._base, S.base_ring())
    except NotImplementedError:
        return False
    return C is None or C.characteristic() != R.characteristic()


# ------------------------------------------------------------------ elements

class MPolynomial:
    """A polynomial in several variables.

    EXAMPLES::

        sage: R.<x,y> = QQ[]
        sage: f = 3*x^2*y - y + 1/2; f
        3*x^2*y - y + 1/2
        sage: f(2, 1), f.degree(), f.lm(), f.lc()
        (23/2, 3, x^2*y, 3)
    """

    __slots__ = ("_ring", "_dd", "_lt", "_b")

    _sb_ring_element = True  # (an entry of a matrix, never one of its rows)

    def __init__(self, ring, d):
        dom = ring._dom
        if dom.generic:
            self._dd = {e: c for e, c in d.items() if c}
        else:
            self._dd = {e: c for e, c in d.items() if c != 0}
        self._ring = ring
        self._lt = None
        self._b = None

    # ---- the engine (QQ and ZZ): bytes, and the dict made on demand
    @property
    def _d(self):
        if self._dd is None:
            self._dd = _dict_of(self._ring, self._b)
        return self._dd

    def _bytes(self):
        if self._b is None:
            R = self._ring
            if R._engine == "q":
                self._b = _mp("new", str(R._n), ";".join(
                    "%s:%s" % (",".join(map(str, e)), c) for e, c in self._dd.items()))[0]
            elif R._engine == "p":
                self._b = _mp("newp", str(R._n), str(R._dom.p), ";".join(
                    "%s:%d" % (",".join(map(str, e)), c) for e, c in self._dd.items()))[0]
            elif R._engine == "nf":
                es = ",".join
                self._b = _mp("new", str(R._n + 1), ";".join(
                    "%s,%d:%s" % (es(map(str, e)), j, cj) for e, c in self._dd.items() for j, cj in enumerate(c._c) if cj))[0]
            else:
                es = ",".join
                self._b = _mp("newp", str(R._n + 1), str(R._base._p), ";".join(
                    "%s,%d:%d" % (es(map(str, e)), j, cj) for e, c in self._dd.items() for j, cj in enumerate(c._c) if cj))[0]
        return self._b

    def _fast(self, o, big=0):
        """Whether to compute self op o in the engine: over QQ or ZZ, when
        either already lives there or the work is at least big."""
        R = self._ring
        if not R._engine:
            return False
        if self._b is not None or o._b is not None:
            return True
        return len(self._dd) * len(o._dd) >= big if big else False

    # ---- data
    __float__, __int__, __complex__ = _parents._constant_float, _parents._constant_int, _parents._constant_complex

    def parent(self):
        """The polynomial ring.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x*y).parent()
            Multivariate Polynomial Ring in x, y over Rational Field
        """
        return self._ring

    def base_ring(self):
        """The coefficient ring.

        EXAMPLES::

            sage: R.<x,y> = GF(3)[]; (x + y).base_ring()
            Finite Field of size 3
        """
        return self._ring._base

    def _terms(self):
        """[(exponent, raw coefficient)], largest monomial first."""
        k = self._ring._key
        return sorted(self._d.items(), key=lambda t: k(t[0]), reverse=True)

    def _leading(self):
        if self._lt is None:
            if not self._d:
                raise ArithmeticError("the zero polynomial has no leading term")
            k = self._ring._key
            e = max(self._d, key=k)
            self._lt = (e, self._d[e])
        return self._lt

    def _new(self, d):
        return MPolynomial(self._ring, d)

    def _mono(self, e):
        return MPolynomial(self._ring, {e: self._ring._dom.one})

    def dict(self):
        """{exponents: coefficient}.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (2*x*y + 1).dict()
            {(0, 0): 1, (1, 1): 2}
        """
        out = self._ring._dom._out
        return {e: out(c) for e, c in self._terms()}

    def exponents(self, as_ETuples=True):
        """The exponent tuples, largest monomial first.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x^2 + x*y^3).exponents()
            [(1, 3), (2, 0)]
        """
        return [e for e, _ in self._terms()]

    def monomials(self):
        """The monomials, largest first.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (2*x^2 + 3*x*y + 1).monomials()
            [x^2, x*y, 1]
        """
        return [self._mono(e) for e, _ in self._terms()]

    def coefficients(self):
        """The coefficients, in the order of monomials().

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (2*x^2 + 3*x*y + 1).coefficients()
            [2, 3, 1]
        """
        out = self._ring._dom._out
        return [out(c) for _, c in self._terms()]

    def number_of_terms(self):
        """The number of nonzero terms.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x + y + 1).number_of_terms()
            3
        """
        return _sa().Integer(len(self))

    hamming_weight = number_of_terms

    def __iter__(self):
        out = self._ring._dom._out
        return iter([(out(c), self._mono(e)) for e, c in self._terms()])

    def __len__(self):
        if self._dd is None and self._ring._engine not in ("ext", "nf"):
            return int(bytes(_mp("len", self._b)[0]))
        return len(self._d)

    def degree(self, x=None, std_grading=False):
        """The total degree, or the degree in the variable x.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; f = x^3*y + y^2
            sage: f.degree(), f.degree(y), R(0).degree()
            (4, 2, -1)
        """
        if not self._d:
            return _sa().Integer(-1)
        if x is None:
            return _sa().Integer(max(sum(e) for e in self._d))
        i = self._ring._var_index(x, TypeError("argument is not coercible to the parent"))
        return _sa().Integer(max(e[i] for e in self._d))

    def total_degree(self):
        """The total degree.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x^3*y + y^2).total_degree()
            4
        """
        return self.degree()

    def degrees(self):
        """The degree in each variable.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x^3*y + y^2).degrees()
            (3, 2)
        """
        if not self._d:
            return (0,) * self._ring._n
        return tuple(_sa().Integer(max(e[i] for e in self._d)) for i in range(self._ring._n))

    def lm(self):
        """The leading monomial (for the ring's term order).

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x*y^2 + 3*x^2).lm()
            x*y^2
            sage: R(0).lm()
            0
        """
        if not self._d:
            return self._new({})
        return self._mono(self._leading()[0])

    def leading_monomial(self):
        """The leading monomial (lm); the zero polynomial has none.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x*y^2 + 3*x^2).leading_monomial()
            x*y^2
            sage: R(0).leading_monomial()
            Traceback (most recent call last):
            ...
            ValueError: max() iterable argument is empty
        """
        if not self._d:
            raise ValueError("max() iterable argument is empty")
        return self.lm()

    def lc(self):
        """The leading coefficient.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (2*x*y^2 + 3*x^2).lc()
            2
            sage: R(0).lc()
            0
        """
        if not self._d:
            return self._ring._dom._out(self._ring._dom.zero)
        return self._ring._dom._out(self._leading()[1])

    def leading_coefficient(self):
        """The leading coefficient (lc); the zero polynomial has none.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (2*x*y^2 + 3*x^2).leading_coefficient()
            2
            sage: R(0).leading_coefficient()
            Traceback (most recent call last):
            ...
            ValueError: max() iterable argument is empty
        """
        if not self._d:
            raise ValueError("max() iterable argument is empty")
        return self.lc()

    def lt(self):
        """The leading term.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (2*x*y^2 + 3*x^2).lt()
            2*x*y^2
            sage: R(0).lt()
            0
        """
        if not self._d:
            return self._new({})
        e, c = self._leading()
        return self._new({e: c})

    def leading_term(self):
        """The leading term (lt); the zero polynomial has none.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (2*x*y^2 + 3*x^2).leading_term()
            2*x*y^2
            sage: R(0).leading_term()
            Traceback (most recent call last):
            ...
            ValueError: max() iterable argument is empty
        """
        if not self._d:
            raise ValueError("max() iterable argument is empty")
        return self.lt()

    def constant_coefficient(self):
        """The constant term.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x + y + 7).constant_coefficient()
            7
        """
        dom = self._ring._dom
        return self._ring._dom._out(self._d.get((0,) * self._ring._n, dom.zero))

    def is_square(self, root=False):
        """Whether the polynomial is a square in its ring; with root=True also a square root, or None.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x^2 + 2*x*y + y^2).is_square(root=True), (x*y).is_square()
            ((True, x + y), False)
        """
        import _sage_nt_more
        return _sage_nt_more.polynomial_is_square(self, root)

    def is_unit(self):
        """Whether the polynomial has an inverse in its ring.

        EXAMPLES::

            sage: R.<x,y> = ZZ[]; R(-1).is_unit(), R(2).is_unit(), (2*x + 1).is_unit(), (x/2 + 1 - x/2).is_unit(), (2*Zmod(4)['x,y'].gen(0) + 1).is_unit()
            (True, False, False, True, True)
        """
        from _sage_polyops import _is_unit
        return _is_unit(self)

    def is_constant(self):
        """Whether the polynomial is a constant.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R(3).is_constant(), x.is_constant()
            (True, False)
        """
        return all(not any(e) for e in self._d)

    def is_zero(self):
        """Whether the polynomial is 0.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R(0).is_zero()
            True
        """
        return len(self) == 0

    def is_one(self):
        """Whether the polynomial is 1.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R(1).is_one(), x.is_one()
            (True, False)
        """
        return self == 1

    def is_monomial(self):
        """Whether the polynomial is a single monomial with coefficient 1.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x*y).is_monomial(), (2*x).is_monomial()
            (True, False)
        """
        return len(self._d) == 1 and self._leading()[1] == self._ring._dom.one

    def is_term(self):
        """Whether the polynomial has exactly one term.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (3*x*y).is_term(), (x + y).is_term()
            (True, False)
        """
        return len(self._d) == 1

    def is_homogeneous(self):
        """Whether all terms have the same degree.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x^2 + x*y).is_homogeneous(), (x^2 + y).is_homogeneous()
            (True, False)
        """
        return len({sum(e) for e in self._d}) <= 1

    def is_univariate(self):
        """Whether at most one variable occurs.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x^2 + 1).is_univariate()
            True
        """
        return sum(1 for i in range(self._ring._n) if any(e[i] for e in self._d)) <= 1

    def variables(self):
        """The variables that occur, largest first.

        EXAMPLES::

            sage: R.<x,y,z> = QQ[]; (x*z + 1).variables()
            (x, z)
        """
        R = self._ring
        return tuple(R.gen(i) for i in range(R._n) if any(e[i] for e in self._d))

    def variable(self, i=0):
        """The i-th variable actually occurring, in generator order.

        EXAMPLES::

            sage: R.<a,b,c> = QQ[]
            sage: (c + b).variable(0)
            b
        """
        return self.variables()[i]

    def polynomial(self, var):
        """Collect powers of var over the ring of all other generators.

        EXAMPLES::

            sage: R.<a,b,c> = QQ[]
            sage: (a*b + c*b + c).polynomial(b)
            (a + c)*b + c
        """
        R = self._ring
        if isinstance(var, MPolynomial) and var._ring != R and var in R.gens():
            raise TypeError("The input degrees must be a dictionary of variables to exponents.")
        if (not isinstance(var, MPolynomial) or var._ring != R or len(var._d) != 1
                or sum(var._leading()[0]) != 1 or var._leading()[1] != R._dom.one):
            raise ValueError("var must be one of the generators of the parent polynomial ring")
        i = R._var_index(var)
        from _sage_poly import PolynomialRing, _admit_terms
        names = R._names[:i] + R._names[i+1:]
        d = max((e[i] for e in self._d), default=-1)
        _admit_terms(d + 1, "Collecting powers of %s" % var)
        if not names:
            return PolynomialRing(R._base, R._names[i])([R._dom._out(self._d.get((k,), R._dom.zero)) for k in range(d+1)])
        from _sage_poly import PolynomialRing
        B = PolynomialRing(R._base, names)
        S = PolynomialRing(B, R._names[i])
        blocks = {}
        for e, c in self._d.items():
            m = e[:i] + e[i+1:]
            blocks.setdefault(e[i], {})[m if len(names) > 1 else m[0]] = R._dom._out(c)
        return S([B(blocks[k]) if k in blocks else B(0) for k in range(d+1)])

    def nvariables(self):
        """The number of variables that occur.

        EXAMPLES::

            sage: R.<x,y,z> = QQ[]; (x*z + 1).nvariables()
            2
        """
        return _sa().Integer(len(self.variables()))

    def coefficient(self, degrees):
        """The coefficient of a monomial, as a polynomial in the other
        variables: degrees a monomial, or a dict {variable: exponent}.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; f = 2*x^2*y + 3*x^2 + x*y
            sage: f.coefficient(x^2), f.coefficient({x: 1, y: 1}), f.coefficient({x: 2})
            (2*y + 3, 1, 2*y + 3)
        """
        R = self._ring
        if isinstance(degrees, MPolynomial):
            e = _exponents_in(R, degrees, "The input degrees must be a dictionary of variables to exponents.")
            fixed = {i: e[i] for i in range(R._n) if e[i]}
        elif isinstance(degrees, dict):
            # (as in Sage, a variable of an unrelated ring is not looked at)
            fixed = {R._var_index(k): int(v) for k, v in degrees.items()
                     if not isinstance(k, MPolynomial) or k in R.gens() or not _foreign(R, k._ring) and str(k) in R._names}
        else:
            fixed = {i: int(v) for i, v in enumerate(degrees) if v is not None}
        d = {}
        for e, c in self._d.items():
            if all(e[i] == v for i, v in fixed.items()):
                t = list(e)
                for i in fixed:
                    t[i] = 0
                d[tuple(t)] = c
        return self._new(d)

    def monomial_coefficient(self, mon):
        """The coefficient (in the base ring) of the monomial mon.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (2*x^2*y + 3*x^2).monomial_coefficient(x^2)
            3
        """
        dom = self._ring._dom
        if not isinstance(mon, MPolynomial):
            raise TypeError("Argument 'mon' has incorrect type (expected a multivariate polynomial, got %s)" % type(mon).__name__)
        # a monomial of another parent is refused, as in Sage (only
        # coefficient() reads one by variable name: R2-MUL-F6)
        if mon._ring != self._ring:
            raise TypeError("mon must have same parent as self.")
        if not mon._d:
            raise ValueError("mon must not be equal to 0")
        return self._ring._dom._out(self._d.get(mon._leading()[0], dom.zero))

    # ---- printing
    def __repr__(self):
        if not self._d:
            return "0"
        R = self._ring
        dom = R._dom
        names = R._names
        if dom.generic and _has_variables(R._base):
            return _frac_more()._nested_text(R._base, [("*".join(names[i] + ("^%d" % k if k > 1 else "") for i, k in enumerate(e) if k), c) for e, c in self._terms()])
        cx = dom.generic and (_kind(R._base) in ("complex", "QQbar", "CIF", "adic") or R._base is _sa().SR)
        out = []
        signed = dom.generic and (_ring_kind(dom.base) in ("real", "complex") or type(dom.base).__name__ in ("_AlgebraicField", "_AlgebraicRealField"))
        complexes = signed and (_ring_kind(dom.base) == "complex" or type(dom.base).__name__ == "_AlgebraicField")
        for e, c in self._terms():
            mono = "*".join(names[i] + ("^%d" % k if k > 1 else "") for i, k in enumerate(e) if k)
            if signed:
                # a leading minus sign joins the terms: x - 0.5; before a
                # variable only a real field's (3.0 - 2.0*x), or that of -1
                cs = repr(c)
                neg = cs.startswith("-")
                if not mono:
                    t = cs[neg:]
                elif c == dom.one or neg and c == -dom.one:
                    t = mono
                elif " " in cs or neg and complexes:
                    neg = False
                    t = "(" + cs + ")*" + mono
                else:
                    t = cs[neg:] + "*" + mono
                out.append((neg, t))
                continue
            neg = dom._is_negative(c)
            a = dom._neg(c) if neg else c
            cs = dom._repr(a)
            if cx:
                # (a complex, algebraic or symbolic constant term bare, with its sign)
                if not mono and not neg and cs.startswith("-"):
                    neg, cs = True, cs[1:]
                elif mono and c == -dom.one:
                    neg, a = True, dom.one
                elif mono and (" + " in cs or " - " in cs or cs.startswith("-")):
                    cs = "(" + cs + ")"
            elif (dom.generic and not dom._ext() and not _is_number_field(dom.base)
                  and (mono or type(c).__name__ != "_TowerElement") and (" + " in cs or " - " in cs[1:])):
                cs = "(" + cs + ")"
            if not mono:
                t = cs
            elif a == dom.one:
                t = mono
            else:
                t = cs + "*" + mono
            out.append((neg, t))
        s = ("-" if out[0][0] else "") + out[0][1]
        for neg, t in out[1:]:
            s += (" - " if neg else " + ") + t
        return s

    __str__ = __repr__

    def _latex_(self):
        """
        EXAMPLES::

            sage: R.<x,ybar,a1> = QQ[]; latex(-x^2/2 + 3*x*ybar - x*a1^3 - 1/3)
            -x a_{1}^{3} - \\frac{1}{2} x^{2} + 3 x \\mathit{ybar} - \\frac{1}{3}
        """
        import re
        dom = self._ring._dom
        if dom.generic and self._d and _has_variables(self._ring._base):
            from _sage_poly import _latex_variable_name
            names = [_latex_variable_name(n) for n in self._ring._names]
            return _frac_more()._nested_text(self._ring._base, [(" ".join(names[i] + ("^{%d}" % k if k > 1 else "") for i, k in enumerate(e) if k), c) for e, c in self._terms()], True)
        if dom.generic:
            s = repr(self).replace("*", " ")
            return re.sub(r"\^(\d+)", r"^{\1}", s)
        if not self._d:
            return "0"
        from _sage_poly import _latex_variable_name
        names = [_latex_variable_name(n) for n in self._ring._names]
        out = []
        for e, c in self._terms():
            mono = " ".join(names[i] + ("^{%d}" % k if k > 1 else "") for i, k in enumerate(e) if k)
            if dom.p is not None:
                # (Sage's LaTeX over GF(p) writes the residues 0..p-1, but
                # -1 before a monomial as a minus sign: -u - v + 6 over GF(7))
                r = int(c) % dom.p
                neg = bool(mono) and dom.p > 2 and r == dom.p - 1
                a = dom.one if neg else r
                cs = str(r)
            else:
                neg = dom._is_negative(c)
                a = dom._neg(c) if neg else c
            if isinstance(a, _F) and a.denominator != 1:
                cs = "\\frac{%d}{%d}" % (a.numerator, a.denominator)
            elif dom.p is None:
                cs = dom._repr(a)
            t = cs if not mono else mono if a == dom.one else cs + " " + mono
            out.append((neg, t))
        s = ("-" if out[0][0] else "") + out[0][1]
        for neg, t in out[1:]:
            s += (" - " if neg else " + ") + t
        return s

    # ---- arithmetic
    def _pair(self, o, op, reflected=False):
        """self and o in their common parent (_operands), for the operator op;
        None if o is not a number or a polynomial.  No common parent is Sage's
        TypeError, except that == is then False.

        EXAMPLES::

            sage: R.<x,y> = GF(7)[]
            sage: x + 10, (x + ZZ['x'].gen() + 10).parent() is R, x + GF(49, 'a').gen()
            (x + 3, True, x + a)
            sage: R(4) == 1/2, x == QQ['x,y'].gen(), x == ZZ['x,y'].gen()
            (False, False, True)
            sage: x + 1/2
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand parent(s) for +: 'Multivariate Polynomial Ring in x, y over Finite Field of size 7' and 'Rational Field'
            sage: Zmod(6)(5) * x
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand parent(s) for *: 'Ring of integers modulo 6' and 'Multivariate Polynomial Ring in x, y over Finite Field of size 7'
        """
        t = None
        if op in _ARITHMETIC and type(o).__name__ == "Expression":
            t = _symbolic(self, o)
        elif op == "*" or op == "/" and not reflected:
            if type(self._ring._base).__name__ == "NumberField_absolute":
                from _sage_nf_more import _residue_action
                action = _residue_action(self._ring._base, o, op == "/")
                if action is not None:
                    Q, scale = action
                    T = self._ring.change_ring(Q)
                    return T({e: scale(c) for e, c in self._d.items()}), T.one()
            t = _frac_more()._scaled(self, o)
        if op in ("//", "%") and getattr(o, "_gaussian", False) and self._ring._base is not _sa().SR and self._ring._base.is_exact():
            o = _sa().QuadraticField(-1, "I")(o._gaussian_value().list())  # (in QQ(I), as Sage)
        if t is None:
            try:
                t = _operands(self, o, op == "==")
            except (TypeError, ValueError, ArithmeticError):
                if op != "==":
                    t = _met(self, o, op, reflected)
                    if t is None:
                        raise
                    return t
                t = False  # (no comparison raises)
        if t and t[0] is not self and _twice(t[0]) or not t and (t is False or reflected or type(o) is MPolynomial or op == "=="):
            t = _met(self, o, op, reflected) or t
        if t is False and op != "==":
            P, Q = "%s" % (self._ring,), _parent_text(o)
            if reflected:
                P, Q = Q, P
            raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, P, Q))
        return t

    def _common(self, o):
        """self and o in their common parent, for the methods (gcd, resultant,
        ...) where Sage coerces both; TypeError if there is none.

        EXAMPLES::

            sage: R.<x,y> = ZZ[]; (x + 3).gcd(GF(7)['x'].gen() + 3)
            x + 3
            sage: QQ['x,y'].gen().gcd(GF(7)['x,y'].gen())
            Traceback (most recent call last):
            ...
            TypeError: no common canonical parent for objects with parents: 'Multivariate Polynomial Ring in x, y over Rational Field' and 'Multivariate Polynomial Ring in x, y over Finite Field of size 7'
        """
        t = _operands(self, o)
        if t is None and type(o).__name__ == "_TowerPolynomial":
            a, b = _frac_more()._tower_meet(o, self)
            t = isinstance(a, MPolynomial) and (b, a)
        if not t:
            raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (self._ring, _parent_text(o)))
        return t

    def _over_finite(self, o, divisor=True):
        """(self, o) over GF(q), for self over QQ and o in GF(q), which acts
        on it (x*GF(7)(2) is 2*x, x + GF(7)(2) a TypeError), or a divisor in
        GF(q)[x], or a fraction of its elements, x the first variable of
        self's ring; None otherwise.  Sage divides them (and only divides:
        x + o and x*o are TypeErrors) though QQ does not coerce into GF(q);
        1/7 has no image in GF(7): ZeroDivisionError."""
        R = self._ring
        if R._base is not _sa().QQ or isinstance(o, MPolynomial):
            return None
        P = _parent_of(o)
        scalar = _ring_kind(P) in ("mod", "ff")
        if not scalar and (divisor is False or type(o).__name__ not in ("Polynomial_ff", "FractionFieldElement")):
            return None
        K = P if scalar else P.base_ring()
        if _kind(K) not in ("mod", "ff") or not K.is_field() or not scalar and str(P.gen()) != R._names[0]:
            return None
        S = R.change_ring(K)
        try:
            num = S(self)
        except (ValueError, ZeroDivisionError):
            raise ZeroDivisionError("inverse of Mod(0, %d) does not exist" % int(K.characteristic())) from None
        if type(o).__name__ == "FractionFieldElement":
            return num * S(o.denominator()), S(o.numerator())
        return num, S(o)

    def __add__(self, o):
        if not (isinstance(o, MPolynomial) and o._ring is self._ring):
            t = self._pair(o, "+")
            if t is None:
                return NotImplemented
            if t[0] is not self:
                return t[0] + t[1]
            o = t[1]
        if self._fast(o):
            r = _engine_op(self._ring, "add", self, o)
            if r is not None:
                return r
        dom = self._ring._dom
        d = dict(self._d)
        for e, c in o._d.items():
            d[e] = dom._add(d[e], c) if e in d else c
        return self._new(d)

    def __radd__(self, o):
        t = self._pair(o, "+", True)
        return NotImplemented if t is None else t[1] + t[0]

    def __neg__(self):
        if self._b is not None and self._ring._engine:
            r = _engine_op(self._ring, "neg", self)
            if r is not None:
                return r
        dom = self._ring._dom
        return self._new({e: dom._neg(c) for e, c in self._d.items()})

    def __pos__(self):
        return self

    def __sub__(self, o):
        if not (isinstance(o, MPolynomial) and o._ring is self._ring):
            t = self._pair(o, "-")
            if t is None:
                return NotImplemented
            if t[0] is not self:
                return t[0] - t[1]
            o = t[1]
        if self._fast(o):
            r = _engine_op(self._ring, "sub", self, o)
            if r is not None:
                return r
        return self + (-o)

    def __rsub__(self, o):
        t = self._pair(o, "-", True)
        return NotImplemented if t is None else t[1] - t[0]

    def __mul__(self, o):
        if isinstance(o, (MPolynomialIdeal, MPolynomialRing_)):
            return NotImplemented
        if not (isinstance(o, MPolynomial) and o._ring is self._ring):
            t = self._pair(o, "*")
            if t is None:
                return NotImplemented
            if t[0] is not self:
                return t[0] * t[1]
            o = t[1]
        if self._fast(o, 64):
            if self._ring._engine in ("ext", "nf"):
                r = _engine_op(self._ring, "mulred", self, o, self._ring._mstr)
            else:
                r = _engine_op(self._ring, "mul", self, o)
            if r is not None:
                return r
        return self._new(_mul(self._d, o._d, self._ring._dom))

    def __rmul__(self, o):
        if isinstance(o, (MPolynomialIdeal, MPolynomialRing_)):
            return NotImplemented
        t = self._pair(o, "*", True)
        return NotImplemented if t is None else t[1] * t[0]

    def __pow__(self, n, mod=None):
        if mod is not None:
            # (it was silently ignored: pow(x, 3, x + 1) gave x^3, the second
            # review's R2-MUL-F5; Sage refuses it too)
            raise NotImplementedError("pow() with a modulus is not implemented for this ring")
        n, k = _exponent(self._ring, n)
        if k != 1:
            return self.nth_root(k) ** n
        if n < 0:
            if self.is_constant() and self._ring.is_integral_domain():
                # (a constant stays a polynomial, over QQ for ZZ)
                return self._ring.one() / self ** -n
            return self._ring.fraction_field()(self) ** n
        if self._ring._engine and n > 1 and (self._b is not None or len(self._dd) > 1):
            if self._ring._engine in ("ext", "nf"):
                r = _engine_op(self._ring, "powred", self, str(n), self._ring._mstr)
            else:
                r = _engine_op(self._ring, "pow", self, str(n))
            if r is not None:
                return r
        r = self._ring.one()
        b = self
        while n:
            if n & 1:
                r = r * b
            n >>= 1
            if n:
                b = b * b
        return r


    def __truediv__(self, o):
        R = self._ring
        p = self._over_finite(o)
        if p is not None:
            return p[0] / p[1]
        scalar = not isinstance(o, MPolynomial)
        if scalar or o._ring is not R:
            scalar = scalar and _univariate_ring(o) is None and not _is_fraction(o)
            t = self._pair(o, "/")
            if t is None:
                return NotImplemented
            N = isinstance(t[1], MPolynomial) and t[1]._d and t[1].is_constant() and _nested(t[1]._ring._base)
            if N and not N[1]:
                # (by a number or by t in ZZ[t][x, y]: over the ring that has its inverse, QQ[t], Frac(ZZ[t]))
                k = N[0].base_ring()
                if isinstance(o, MPolynomial) and not _nested(k):
                    return t[0] * (1 / t[1].constant_coefficient())
                return self * (1 / o if _number_parent(o) is not _sa().ZZ else k(o) ** -1 if k.characteristic() else _sa().QQ(1) / o)
            if scalar and isinstance(t[0], MPolynomial) and _ring_kind(t[0]._ring._base) in ("real", "complex"):
                from _sage_rpoly import _reciprocal
                c = _reciprocal(o)
                if c is not None:
                    return t[0] * t[0]._ring(t[0]._ring._base(c))
            N = _nested((o._num if isinstance(o, MFraction) else o)._ring._base) if isinstance(o, (MFraction, MPolynomial)) else 0
            if (N is None or N and N[1]) and bool(N) != bool(_nested(R._base)):
                # (o is a constant of QQ(s, x)[y], also as a polynomial)
                if isinstance(o, MPolynomial) and o._d:
                    try:
                        T = _regrouped_ring(o._ring, R, "FP")
                    except NotImplementedError:
                        T = None
                    if T and _over_fraction_field(T, o._ring, R):
                        t = _over_fractions(T, self, R.one(), False), _over_fractions(T, o, R.one(), False)
                if not isinstance(t[0], MPolynomial) and _univariate_ring(t[0]) is not None:
                    return t[0] * t[0].parent()(1 / t[1].constant_coefficient())
            if t[0] is not self:
                return t[0] / (t[1].constant_coefficient() if scalar and isinstance(t[1], MPolynomial) else t[1])
            o = t[1]
        if not o._d:
            # (Sage's message is empty here, x/0 is a rational division)
            if scalar and R._dom.p is not None:
                raise ZeroDivisionError("inverse of Mod(0, %d) does not exist" % R._dom.p)
            raise ZeroDivisionError("rational division by zero") if scalar else ZeroDivisionError()
        if not o.is_constant():
            return R.fraction_field()(self, o)
        if _nested(R._base) and not _nested(R._base)[1]:
            return self * (1 / o.constant_coefficient())
        dom = R._dom
        c = o._d[(0,) * R._n]
        if R._base is _sa().ZZ:
            # over ZZ, division by a constant gives a polynomial over QQ
            S = R.change_ring(_sa().QQ)
            return MPolynomial(S, {e: v / c for e, v in self._d.items()})
        if dom.p is not None:
            ic = dom._inv(c)
            return self._new({e: dom._mul(v, ic) for e, v in self._d.items()})
        return self * R._inverse(c)

    def __rtruediv__(self, o):
        t = self._pair(o, "/", True)
        if t is None:
            return NotImplemented
        f, o = t
        if not f:
            raise ZeroDivisionError()
        if isinstance(f, MPolynomial) and f.is_constant() and not f._ring.is_integral_domain():
            return o * f._ring._inverse(f._d[(0,) * f._ring._n])
        if isinstance(f, MPolynomial) and f.is_constant() and isinstance(o, MPolynomial) and o._ring is f._ring and (
                f._ring._base.is_field() or f._ring._base is _sa().ZZ):
            return o / f  # (2/R(3) is in R, over QQ for R over ZZ)
        return (f.parent().fraction_field()(o, f) if isinstance(f, MPolynomial) or _univariate_ring(f) is not None
                else o / f)

    def __floordiv__(self, o):
        t = self._pair(o, "//")
        return NotImplemented if t is None else _floor(t[0], t[1])

    def __rfloordiv__(self, o):
        t = self._pair(o, "//", True)
        return NotImplemented if t is None else _floor(t[1], t[0])

    def __divmod__(self, o):
        t = self._pair(o, "//")
        return NotImplemented if t is None else _divmod(t[0], t[1], o)

    def __rdivmod__(self, o):
        """divmod(o, self): as Sage, only an integer and a polynomial divide with remainder here.  A real number and
        an element of a finite ring give the quotient, and other numbers divide by a constant alone.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; divmod(3, x), divmod(1/2, R(2))
            ((0, 3), (1/4, 0))
            sage: divmod(GF(5)(1), GF(5)['x,y'].gen()), divmod(RR(1), x)
            ((1/x, 0), (1.00000000000000/x, 0.000000000000000))
            sage: divmod(Zmod(6)(2), GF(9, 'g')['x,y'].gen())
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand parent(s) for divmod: 'Ring of integers modulo 6' and 'Multivariate Polynomial Ring in x, y over Finite Field in g of size 3^2'
            sage: divmod(1/2, x)
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand parent(s) for divmod: 'Rational Field' and 'Multivariate Polynomial Ring in x, y over Rational Field'
        """
        P = _parent_of(o)
        remainder = isinstance(o, int) or _univariate_ring(o) is not None
        quotient = P is not None and (P is _sa().RR or type(P).__name__ == "RealField_" or _ring_kind(P) in ("mod", "ff"))
        if not (remainder or quotient) and P is not None and type(o) is not float and type(o).__name__ != "Expression" and self.is_constant():
            nf = _parents._modules.get("_sage_nf")
            if nf is not None and _parents._characteristic(self):
                B = P.base_ring() if _parents._is_a(o, _parents._POLYNOMIALS_SERIES) else P
                if _is_number_field(B) or nf._is_tower_field(B):
                    return NotImplemented
            return o / P(self.constant_coefficient()), 0
        t = self._pair(o, "//", True)
        if t is None:
            return NotImplemented
        if remainder:
            return _divmod(t[1], t[0], o)
        A = self._ring._base
        # (with Z/n, n composite: a constant alone, and no element of another ring by a polynomial over Z/n)
        if quotient and (P.is_field() or self.is_constant()) and (P == A or _ring_kind(A) != "mod" or A.is_field()):
            return t[1] / t[0], P(0)
        raise _no_divmod(o, self)

    def __mod__(self, o):
        if isinstance(o, MPolynomialIdeal):
            return o.reduce(self)
        t = self._pair(o, "%")
        return NotImplemented if t is None else _remainder(t[0], t[1])

    def __rmod__(self, o):
        t = self._pair(o, "%", True)
        return NotImplemented if t is None else _remainder(t[1], t[0])

    def quo_rem(self, g):
        """(q, r) with self = q g + r. Over a field the terms are divided in
        the inverse lexicographic order, whatever the ring's (the last
        variable first); over ZZ in the ring's term order, coefficients to a
        remainder.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x^2*y + x + 1).quo_rem(x*y)
            (x, x + 1)
            sage: (x^2 + 2*y).quo_rem(x - y)
            (-2, x^2 + 2*x)
            sage: S.<u,v> = ZZ[]; (7*u*v + u).quo_rem(2*u), (7*u*v).quo_rem(4*v + 1)
            ((3*v, u*v + u), (2*u, -u*v - 2*u))

        Over a ring of polynomials the coefficients are divided there, with
        remainders::

            sage: A.<s> = QQ[]; B.<x,y> = A[]
            sage: (x + 1).quo_rem(s*x), ((s^2 + 1)*x).quo_rem(s*x), ((s^2 + 1)*x)//(s*x)
            ((0, x + 1), (s, x), 0)
            sage: D.<t> = ZZ[]; E.<p,q> = D[]; (q^2).quo_rem(2*q + 1) == (-1, q^2 + 2*q + 1), (q^2)//(p + q) == q - p
            (True, True)
        """
        f, g = self._common(g)
        if not isinstance(f, MPolynomial):
            return f.quo_rem(g)
        R = f._ring
        if not g._d:
            raise ZeroDivisionError()
        if not R.is_integral_domain() and not g.is_monomial():
            raise NotImplementedError("Division of multivariate polynomials over non fields by non-monomials not implemented.")
        if R._base is _sa().ZZ:
            q = _quotient_zz(f, g)
        elif _is_poly_ring(R._base):
            if _root_ring(R._base) is _sa().ZZ:
                # (as Sage: over ZZ in all the variables together, those of the coefficients first)
                P, n = _flat_ring(R), R._n
                turn = lambda h, k: MPolynomial(P, {e[k:] + e[:k]: c for e, c in h._d.items()})
                q = _quotient_zz(*(turn(_flat_element(h, P), n) for h in (f, g)))
                q = _unflat_element(turn(q, P._n - n), R)
            else:
                q = _divide_coefficients(f, g)
        elif R._dom.generic and not R._dom._ext() and not _is_number_field(R._base):
            # (over QQbar, AA and the inexact fields: in the term order)
            q = _divide(f, [g])[0][0]
        elif len(g._d) == 1:
            e = _engine_try(R, "divrem", "invlex", f, g)
            if e is not None:
                return e[0], e[1]
            m, = g._d
            return _quotient_term(f, g), f._new({e: c for e, c in f._d.items() if not _divides_e(m, e)})
        else:
            return _divide_inverse_lex(f, g)
        return q, f - q * g

    def divides(self, other):
        """Whether self divides other.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x + y).divides(x^2 - y^2)
            True
            sage: S.<x,y> = Zmod(4)[]; (2*x).divides(2*x*y), (2*x).divides(x)
            (True, False)
            sage: A.<s> = QQ[]; B.<x,y> = A[]; (s*x).divides(x), (s*x).divides(s^2*x*y)
            (False, True)
        """
        f, g = self._common(other)
        if not isinstance(f, MPolynomial):
            return f.divides(g)
        if not f._d:
            return not g._d
        if f._ring._dom.generic and _ring_kind(f._ring._base) == "mod":
            import _sage_mpoly_more
            return _sage_mpoly_more.divides(f, g)
        return _exact_div(g, f) is not None

    def __eq__(self, o):
        if not self._d and _parents._is_a(o, _parents._OF_POLYNOMIALS) and _zero_meets_all(self._ring._base) and not o:
            return True
        return self._equals(o)

    def _equals(self, o):
        """self == o in a ring that has both, or by the rules for elements without one; not the rule for a zero on the
        left, which _parents.left_of_several leaves out."""
        if isinstance(o, MPolynomial) and o._ring is self._ring:
            o2 = o
        elif type(o) in (float, complex) and (_ring_kind(self._ring._base) in ("mod", "ff") or type(self._ring._base).__name__ == "RingExtension_ff"):
            # (a Python float or complex is in no ring with these polynomials: only the zeros are equal, as in Sage)
            return o == 0 and not self
        elif isinstance(o, MPolynomial) and o._ring._names == self._ring._names and _numbers_beside_symbols(self._ring._base, o._ring._base):
            SR = _sa().SR
            return self.change_ring(SR) == o.change_ring(SR)
        elif isinstance(o, MPolynomial) and _varies_over_symbols(self, o):
            return False
        elif type(o).__name__ == "FractionFieldElement" and type(o._num).__name__ == "_TowerPolynomial" and not o._num._ring._symbolic:
            return o.__eq__(self)  # (as for a fraction, below)
        elif getattr(type(o), "_no_scalar", False):
            return NotImplemented
        else:
            t = type(o)
            if self._ring._engine == "q" and t is not MPolynomial and t is not int:
                # (a real or complex number, or one of GF(p): over its parent)
                import _sage_rpoly
                if self._ring._base is _sa().ZZ or not _sage_rpoly._known(t, _sage_rpoly._FINITE):
                    r = _sage_rpoly.equals_number(self._constant_first(), o, univariate=False)
                    if r is not None:
                        return r
            r = _relation(self, o, "==")
            if r is not None:
                return r
            t = self._pair(o, "==")
            if not t:
                if type(o) is MFraction and _nested(o._num._ring._base) and not _nested(self._ring._base):
                    return o.__eq__(self)  # (2 of RR['z,w'] and of the fractions over QQ['s']['y,z']: as from the other side)
                return NotImplemented if t is None else False
            if t[0] is not self:
                return t[0] == t[1]
            o2 = t[1]
        if self._fast(o2):
            r = _engine_op(self._ring, "eq", self, o2)
            if r is not None:
                return r
        return self._d == o2._d

    def _constant_first(self):
        zero = (0,)*self._ring._n
        yield self._d.get(zero, 0)
        for e, c in self._d.items():
            if e != zero:
                yield c

    def __ne__(self, o):
        r = _relation(self, o, "!=")
        if r is not None:
            return r
        r = self.__eq__(o)
        return r if r is NotImplemented else not r

    def __hash__(self):
        # the canonical polynomial hash (R2-API-F1: equal to a univariate or
        # symbolic polynomial, with a different hash)
        from _sage_poly import poly_hash
        names, out = self._ring._names, self._ring._dom._out
        # (each monomial's variables sorted by name: QQ['x,y'] and QQ['y,x']
        # list them in different orders, R2-API-F1)
        return poly_hash({tuple(sorted((names[i], e) for i, e in enumerate(m) if e)): out(c) for m, c in self._d.items()})

    def __bool__(self):
        return len(self) > 0

    def _cmp_key(self):
        k = self._ring._key
        dom = self._ring._dom
        return [(k(e), dom._out(c)) for e, c in self._terms()]

    def __lt__(self, o):
        if hasattr(o, "_up"):
            return NotImplemented  # (an ideal of a quotient ring)
        r = _relation(self, o, "<")
        if r is not None:
            return r
        t = self._pair(o, "<")
        return NotImplemented if t is None else _ordered(t[0], "<", t[1])

    def __le__(self, o):
        if hasattr(o, "_up"):
            return NotImplemented  # (an ideal of a quotient ring)
        r = _relation(self, o, "<=")
        if r is not None:
            return r
        t = self._pair(o, "<=")
        return NotImplemented if t is None else _ordered(t[0], "<=", t[1])

    def __gt__(self, o):
        if hasattr(o, "_up"):
            return NotImplemented  # (an ideal of a quotient ring)
        r = _relation(self, o, ">")
        if r is not None:
            return r
        t = self._pair(o, ">")
        return NotImplemented if t is None else _ordered(t[0], ">", t[1])

    def __ge__(self, o):
        if hasattr(o, "_up"):
            return NotImplemented  # (an ideal of a quotient ring)
        r = _relation(self, o, ">=")
        if r is not None:
            return r
        t = self._pair(o, ">=")
        return NotImplemented if t is None else _ordered(t[0], ">=", t[1])

    # ---- evaluation
    def __call__(self, *args, **kwds):
        """Evaluate at a point, or substitute (keywords, a dict).

        EXAMPLES::

            sage: R.<x0,x1,x2> = QQ[]; f = x0 + x1 - 2*x1*x2
            sage: f(1, 2, 0), f(1, 2, 5), f(x1=1)
            (3, -17, x0 - 2*x2 + 1)
            sage: R(3)(x0, 1, 1).parent() is R, ZZ['x,y']('x + 10*y')(GF(7)(1), 1/1 + 1)
            Traceback (most recent call last):
            ...
            TypeError: no common canonical parent for objects with parents: 'Finite Field of size 7' and 'Rational Field'
        """
        R = self._ring
        if len(args) == 1 and isinstance(args[0], (list, tuple)):
            args = tuple(args[0])
        if len(args) == 1 and isinstance(args[0], dict) and not kwds:
            return self.subs(args[0])
        if kwds and not args:
            return self.subs(**kwds)
        if len(args) != R._n:
            raise TypeError("number of arguments does not match number of variables in parent")
        return _evaluate_at(self, list(args))

    def subs(self, fixed=None, **kwds):
        """Substitute values (numbers or polynomials) for some variables.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; f = x^2 + x*y
            sage: f.subs(x=1), f.subs({y: x}), f.subs(x=y + 1)
            (y + 1, 2*x^2, 2*y^2 + 3*y + 1)
            sage: ((2^53+1)*y)(x=CDF(1))(1,1) - 2^53
            1
            sage: (x+y).subs(x=CDF(1), y=QQ['s,t'].gen())
            s + 1.0
            sage: R(2).subs(x=CDF(1)).parent()
            Rational Field
            sage: x.subs({x: y}, x=1), (x + y).subs({x: 2}, x=3, y=1), (x + y).subs({x: y}, y=x)
            (1, 3, x + y)
            sage: x.subs(y=GF(7)(1)), (x + y).subs(y=GF(7)(1))
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand parent(s) for *: 'Rational Field' and 'Finite Field of size 7'
        """
        R = self._ring
        from _sage_poly import _zero_matrix
        new = {R._var_index(k): v for k, v in kwds.items()}
        if fixed and not _zero_matrix(fixed):
            new.update(_fixed_values(R, fixed))
        # (over the other rings the result is where the values and the coefficients meet, as in Sage)
        F = _nested(R._base)
        own = _ring_kind(R._base) in ("ZZ", "QQ", "mod", "ff", "nf") or F is not None and F[1] and F[0].base_ring() is not _sa().ZZ
        inside = lambda v: type(v) is int or isinstance(v, MPolynomial) and v._ring is R or _maps_into(R, v)
        if fixed and kwds:
            # (a keyword wins over the dictionary, except over a constant there when all values are in R, as in Sage)
            named = {R._var_index(k): v for k, v in kwds.items()}
            constants = own and all(inside(v) for v in (*new.values(), *named.values()))
            for i, v in named.items():
                if not (constants and R(new[i]).is_constant()):
                    new[i] = v
        if not self._d:
            # zero: in the common parent of the coefficients and the values
            vals = list(new.values())
            if fixed and kwds:
                vals = list(_fixed_values(R, fixed).values()) + list(kwds.values())  # (both, as Sage)
            if any(_number_parent(v) is _sa().SR for v in vals):
                return _sa().SR(0)
            _frac_more()._check_values(R._base, vals)
            if all(isinstance(v, MPolynomial) and v._ring is R for v in vals):
                return self
            if fixed and kwds and own and all(inside(v) for v in vals) and any(isinstance(v, MPolynomial) for v in vals):
                return self
            return _evaluate_at(self, vals + [_sa().Integer(0)] * (R._n - len(vals)))
        if self.is_constant():
            # Substitution within R preserves the polynomial. In a
            # foreign parent no variable participates, leaving just
            # the coefficient, including integral elements of QQ.
            c = self.constant_coefficient()
            if own:
                return self if all(inside(v) for v in new.values()) else R._base(c)
            _frac_more()._check_values(R._base, list(new.values()))
            T = _common_parent(R._base, list(new.values()))
            return R._base(c) if T is None else T(c)
        vals = list(R.gens())
        for i, v in new.items():
            vals[i] = v
            S = v._ring if isinstance(v, MPolynomial) else _univariate_ring(v)
            if own and F is not None and S is not None and _own_names(S)[0] in R._names and inside(v):
                vals[i] = R(v)
            elif S is not None and S is not R and any(e[i] for e in self._d):
                # (1/2*u^2 has no meaning over GF(7); 2*x is 2*x there, for 2 in GF(7), as in _scaled)
                if R._base is _sa().QQ and S.base_ring().characteristic():
                    _frac_more()._check_values(R._base, [v], "*")
                if S.base_ring() is _sa().QQ and R.characteristic():
                    if not R._base.is_field() or any(e[i] and any(k and j != i and isinstance(new.get(j, R.zero()), MPolynomial) and new.get(j, R.zero())._ring is R
                                        for j, k in enumerate(e)) for e in self._d):
                        # (a coefficient reduces u + 1/2, but y*(u + 1/2) has no parent)
                        raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (R, _parent_text(v)))
                    if isinstance(v, MPolynomial):
                        vals[i] = (_frac_more()._scaled(v, R._base.one()) or (v,))[0]
                    else:
                        vals[i] = _sa().PolynomialRing(R._base, v.variable_name())(v.list())
            if type(v) is not int and not isinstance(v, MPolynomial) and _univariate_ring(v) is None and any(e[i] for e in self._d) and not (
                    _is_matrix(v) and v.base_ring() is _sa().QQ and _ring_kind(R._base) in ("mod", "ff") and R._base.is_field()):
                _frac_more()._check_values(R._base, [v], "*")
                if R._base.characteristic():
                    T = _common_parent(R._base, [v])
                    vals[i] = v if T is None else T(v)
        out = _evaluate(self, vals)
        # (values that R takes leave the result in R, also a constant one)
        return out if not own or isinstance(out, MPolynomial) and out._ring is R or not all(inside(v) for v in new.values()) else R(out)

    substitute = subs

    # ---- calculus
    def derivative(self, *args):
        """The partial derivative in a variable (repeated: diff(x, y, ...)).

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x^3*y + y^2).derivative(x), (x^3*y + y^2).derivative(y, 2)
            (3*x^2*y, 2)
            sage: (x*y).derivative(QQ['x,y,z'].gen(1))
            Traceback (most recent call last):
            ...
            TypeError: provided variable is not in same ring as self
            sage: X = QQ['s']['x,y'].gen(); s = X.base_ring().gen(); (s^2*X).derivative(s), (s*X).derivative(X, s)
            (2*s*x, 1)
        """
        f = self
        R = self._ring
        seq = []
        pending = False  # a variable just given, its count not yet
        for a in args:
            if isinstance(a, int) and not isinstance(a, bool):
                # an order for the variable just before it, which is then
                # taken that many times in all (order 0 undoes it; a
                # negative order is refused: R2-MUL-F7); an order with no
                # variable before it is refused (x, 2, 3), as in Sage, and a
                # trailing 0 then changes nothing (x, 2, 0 is x, 2)
                k = int(a)
                if k < 0:
                    raise ValueError("derivative counts must be nonnegative")
                if not seq:
                    if R._n != 1:
                        raise ValueError("must specify which variable to differentiate with respect to")
                    seq, pending = [R.gen()], True
                if not pending:
                    if k == 0:
                        continue
                    raise ValueError("a derivative count must follow a variable")
                seq += [seq[-1]] * (k - 1) if k else []
                if k == 0:
                    seq.pop()
                pending = False
            else:
                seq.append(a)
                pending = True
        if not seq:
            if not args and R._n == 1:
                seq = [R.gen()]
            elif not args:
                raise ValueError("must specify which variable to differentiate with respect to")
            else:
                return self
        for v in seq:
            if _nested(R._base) and getattr(v, "parent", bool)() == R._base:
                # (a generator of the base ring: s in QQ[s][x, y])
                f = R({e: c.derivative(v) for e, c in f._d.items()})
                continue
            if R._dom.generic and not R._dom._ext() and not _is_number_field(R._base):
                # (over RR and the like, x of QQ[x, y] or QQ[x] too, as Sage)
                v = _coerced(R, v)
            if not isinstance(v, MPolynomial) or v._ring != R:
                raise TypeError("provided variable is not in same ring as self")
            f = _partial_derivative(f, _leading_variable(v))
        return f

    diff = differentiate = derivative

    def gradient(self):
        """The list of partial derivatives.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x^2*y).gradient()
            [2*x*y, x^2]
        """
        return [self.derivative(g) for g in self._ring.gens()]

    def homogenize(self, var="h"):
        """The homogenization by a variable: a name (a new variable, unless
        the ring has it), a generator, or the index of one. A polynomial
        that is already homogeneous comes back in its own ring.

        Homogenizing by a variable that occurs can merge terms.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x^2 + y).homogenize()
            x^2 + y*h
            sage: (x^2 + y).homogenize(y), (x^2 + y).homogenize(0)
            (x^2 + y^2, x^2 + x*y)
            sage: (x^2 + x).homogenize(x), (x + y).homogenize().parent() is R
            (2*x^2, True)
            sage: (x^2 + y).homogenize(2)
            Traceback (most recent call last):
            ...
            TypeError: Variable index 2 must be < parent(self).ngens().
        """
        R = self._ring
        if self.is_homogeneous():
            return self
        if isinstance(var, str):
            i = R._names.index(var) if var in R._names else None
        elif isinstance(var, MPolynomial):
            i = next((i for i, g in enumerate(R.gens()) if var._ring == R and var._d == g._d), None)
            if i is None:
                raise TypeError("Parameter var must be either a variable, a string or an integer.")
        elif isinstance(var, int):
            i = int(var)
            if not 0 <= i < R._n:
                raise TypeError("Variable index %d must be < parent(self).ngens()." % i)
        else:
            raise TypeError("Parameter var must be either a variable, a string or an integer.")
        D = self.total_degree()
        if i is None:
            if not var:
                raise ValueError("variable name must be nonempty")
            if not var.replace("_", "").isalnum():
                raise ValueError("variable name %r is not alphanumeric" % var)
            if not var[0].isalpha():
                raise ValueError("variable name %r does not start with a letter" % var)
            S = MPolynomialRing(R._base, None, R._names + (var,), R._order)
            return MPolynomial(S, {e + (D - sum(e),): c for e, c in self._d.items()})
        dom = R._dom
        d = {}
        for e, c in self._d.items():
            t = e[:i] + (e[i] + D - sum(e),) + e[i + 1:]
            d[t] = dom._add(d[t], c) if t in d else c
        return self._new(d)

    # ---- gcd and factoring
    def gcd(self, other):
        """The greatest common divisor (over QQ integral and primitive, with
        a positive leading coefficient; over a number field primitive, with
        one coefficient a positive integer; monic over other fields).

        EXAMPLES::

            sage: R.<x,y> = QQ[]
            sage: f = (x^3 + 2*y^2*x)^2; f.gcd(x^2*y^2)
            x^2
            sage: (3*x^2*(x + y)).gcd(9*x*(y^2 - x^2))
            x^2 + x*y
            sage: ((2*x - 3)*x).gcd((3 - 2*x)*y), R(0).gcd(-2*x)
            (2*x - 3, -2*x)
            sage: S.<u,v> = QuadraticField(2, 'd')[]; f = 2*u + 3*v; f.gcd(f*u), f.lcm(f)
            (2*u + 3*v, 2*u + 3*v)
            sage: A.<s> = QQ[]; B.<x,y> = A[]; (s*x).gcd(s*y), B(s).gcd(s^2*x), (s*x)/(s*y)
            (s, s, x/y)
        """
        f, g = self._common(other)
        if not isinstance(f, MPolynomial):
            if hasattr(f, "gcd"):
                return f.gcd(g)
            R = self._ring.change_ring(f.parent().base_ring())
            f, g = R(f), R(g)
        if not f._d or not g._d:
            # (gcd(f, 0) is f itself, not normalized)
            return f if f._d else g
        return _gcd_shown(f, g)

    def lcm(self, other):
        """The least common multiple.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x*y).lcm(x^2), (2*x).lcm(-3*y)
            (x^2*y, -6*x*y)
            sage: S.<u,v> = GF(7)[]; a = S({(2^64, 0): 1}); a.lcm(S(0)), S(0).lcm(a)  # sagebrush only (Sage cannot build a)
            (0, 0)
        """
        f, h = self._common(other)
        if not isinstance(f, MPolynomial):
            return f.lcm(h)
        R = f._ring
        if not f._d or not h._d:
            return R.zero()
        dom = R._dom
        # f h / gcd(f, h), so not monic: it keeps both leading coefficients
        c = dom._mul(f._leading()[1], h._leading()[1])
        if dom.p is not None and R._n:
            r = _prime_gcd_lcm("lcmp", f, h)
            if r is not None:
                return r if c == dom.one else r._new({e: dom._mul(v, c) for e, v in r._d.items()})
        g = _gcd_shown(f, h)
        if not _is_rounded(_root_ring(R._base)):
            return _exact_div(f * h, g)
        q = _exact_div(h, g)  # (f*h may be rounded)
        if q is None:
            raise _NoQuotient("the lcm of polynomials with rounded coefficients over %s" % (R._base,))
        return f * q

    def factor(self, proof=None):
        """The factorization into irreducibles.

        EXAMPLES::

            sage: R.<x,y> = QQ[]
            sage: (x^2 - y^2).factor()
            (x - y) * (x + y)
            sage: f = 9*y^6 - 9*x^2*y^5 - 18*x^3*y^4 - 9*x^5*y^4 + 9*x^6*y^2 + 9*x^7*y^3 + 18*x^8*y^2 - 9*x^11
            sage: f.factor()
            (9) * (-x^5 + y^2) * (x^6 - 2*x^3*y^2 - x^2*y^3 + y^4)

        Over QQ the engine factors (Wang's EEZ: leading coefficients
        distributed, Hensel lifting modulo a large prime)::

            sage: R.<x,y,z> = QQ[]
            sage: f = (1 + x + y + z)^10
            sage: F = (f*(f + 1)).factor(); sorted((g.degree(), e) for g, e in F)
            [(1, 10), (2, 1), (8, 1)]
            sage: g = (x^2*y + 3*x - z^3)*(2*x*y*z - 7*y^2 + 1)^2*(x - y)
            sage: g.factor()
            (-x + y) * (-x^2*y + z^3 - 3*x) * (2*x*y*z - 7*y^2 + 1)^2
            sage: gcd(g, (x - y)^3*(x^2*y + 3*x - z^3))
            x^3*y - x^2*y^2 - x*z^3 + y*z^3 + 3*x^2 - 3*x*y



        Over a ring of polynomials, whose elements are no units::

            sage: A.<s> = QQ[]; B.<x,y> = A[]
            sage: (s*x*y).factor(), (s^2*x - s*y).factor().value() == s^2*x - s*y, B(s).factor()
            (s * y * x, True, s)

        Over number fields (Trager's norm method)::

            sage: K.<r> = NumberField(polygen(QQ)^2 - 2); P.<u,v> = K[]
            sage: (u^4 - 4*v^4).factor()
            (u + (-r)*v) * (u + r*v) * (u^2 + 2*v^2)
            sage: ((u - r*v)^3 * (u + 1)^2).factor()
            (u + 1)^2 * (u + (-r)*v)^3
        """
        F = _factor(self)
        if _ring_kind(self._ring._base) in ("real", "complex"):
            return F  # (up to rounding)
        # the product is the polynomial (a factorization of another one came
        # back over GF(4): the systematic review's MUL-F7)
        try:
            ok = F.value() == self
        except (TypeError, ValueError, ArithmeticError):
            ok = True  # (no exact product available to compare)
        if not ok:
            raise RuntimeError("factor: the factors do not multiply back to the polynomial")
        return F

    def is_irreducible(self):
        """Whether the polynomial is irreducible.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x^2 + y).is_irreducible(), (x^2 - y^2).is_irreducible()  # sagebrush only (Sage's libsingular polynomials have no is_irreducible)
            (True, False)
        """
        if _is_poly_ring(self._ring._base):
            return _flat_element(self, _flat_ring(self._ring)).is_irreducible()
        F = self.factor()
        if self.is_constant() and self._ring._base.is_field():
            return False
        return len(F) == 1 and F[0][1] == 1

    def is_squarefree(self):
        """Whether no factor occurs twice, including the content over ZZ.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; ((x + y)^2).is_squarefree()
            False
            sage: PolynomialRing(Zmod(4), 'x,y')(1).is_squarefree()  # sagebrush only (Sage raises AttributeError)
            True
            sage: PolynomialRing(GF(3), [])(1).is_squarefree()  # sagebrush only (Sage raises AttributeError)
            True
            sage: S.<u,v> = Frac(GF(3)['t'])[]; t = S.base_ring().gen(); (u^3 + t).is_squarefree(), (u^3 + t*v^3).is_squarefree(), (u^3 + v^3).is_squarefree()
            (True, True, False)
        """
        R = self._ring
        sa = _sa()
        if _is_poly_ring(R._base):
            return _flat_element(self, _flat_ring(R)).is_squarefree()
        if R._base is sa.ZZ:
            content = _int_content(self)
            if not content:
                raise ArithmeticError("factorization of 0 is not defined")
            if content != 1 and not sa.is_squarefree(content):
                return False
        elif R._dom.generic and not R._base.is_field():
            # (no gcd route over other rings: the factorization decides)
            return all(e == 1 for _, e in self.factor())
        elif R._dom.generic and R.characteristic() and type(R._base).__name__ == "_FractionField" and not self.is_constant():
            # (not a perfect field: x^p - t is irreducible)
            import _sage_nthroot
            return all(e == 1 for _, e in _sage_nthroot._layers(self))
        S, active = _squarefree_ring(self)
        if S is not None:
            return _squarefree_project(self, S, active).is_squarefree()
        result = _squarefree_engine(self, "is_squarefree")
        if result is not None:
            flag = bytes(result[0])
            if flag == b"z":
                raise ArithmeticError("factorization of 0 is not defined")
            if flag != b"c":
                return flag == b"1"
        terms = len(self)
        if not terms:
            raise ArithmeticError("factorization of 0 is not defined")
        if terms == 1:
            e, c = self._leading()
            if R._base is sa.QQ and not any(e):
                return c.denominator == 1 and sa.is_squarefree(c.numerator)
            return max(e, default=0) <= 1
        f = _squarefree_field_poly(self)
        return _squarefree_gcd(f).is_constant()

    def squarefree_decomposition(self):
        """Return the squarefree factors grouped by increasing multiplicity.

        Over QQ and ZZ the factors are primitive and their last-variable-first
        lexicographic leading coefficients are positive. Over GF(p) they are
        monic in that order. The unit carries the remaining scalar.

        Sagebrush only: Sage 10.10's multivariate polynomials have no
        ``squarefree_decomposition``; this method extends the univariate one.

        EXAMPLES::

            sage: R.<x,y> = GF(3)[]
            sage: ((x + y)^3 * (x + 1)^2).squarefree_decomposition()  # sagebrush only
            (x + 1)^2 * (x + y)^3
            sage: PolynomialRing(GF(3), [])(1).squarefree_decomposition()  # sagebrush only
            1
        """
        R = self._ring
        dom = R._dom
        if dom.generic:
            raise NotImplementedError("squarefree decomposition requires ZZ, QQ or GF(p)")
        S, active = _squarefree_ring(self)
        if S is not None:
            F = _squarefree_project(self, S, active).squarefree_decomposition()
            return MPolyFactorization([(_squarefree_lift(h, R, active), m) for h, m in F],
                                      _squarefree_lift(F.unit(), R, active), R)
        result = _squarefree_engine(self, "squarefree")
        if result is not None:
            unit = _from_bytes(R, result[0])
            items = [(_from_bytes(R, h), int(bytes(m))) for h, m in zip(result[1::2], result[2::2])]
            return MPolyFactorization(items, unit, R)
        if self.is_constant():
            return MPolyFactorization([], self, R)
        return _squarefree_decomposition(self)

    def radical(self):
        """The product of the distinct irreducible factors.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (3*x^2*(x + y)^3).radical(), R(0).radical(), radical(R(1))
            (x^2 + x*y, 0, 1)
            sage: S.<u,v> = Frac(GF(3)['t'])[]; t = S.base_ring().gen(); (u^2*(t*u + v)^3).radical(), (u^3 + t).radical()
            (t*u^2 + u*v, u^3 + t)
        """
        return _sa().radical(self)

    def nth_root(self, n):
        """The n-th root, a ValueError where there is none.  Its lowest
        coefficient (exponents compared from the last variable on) is 1 when self's is, else the root that
        the ring of coefficients gives.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; ((2*x*y - y^3)^4).nth_root(4), ((x - 3)^2).nth_root(2)
            (-y^3 + 2*x*y, -x + 3)
        """
        import _sage_nthroot
        return _sage_nthroot.mpoly_root(self, n)

    def content(self):
        """The gcd of the coefficients (over a finite field, 1 or 0).

        EXAMPLES::

            sage: R.<x,y> = ZZ[]; (6*x + 4*y).content()
            2
        """
        if not self._d:
            return _sa().Integer(0)
        if self._ring._dom.p is not None:
            return self._ring._base(1)
        if self._ring._dom.generic:
            return self._generic_content()
        g = _F(0)
        for c in self._d.values():
            g = _F(math.gcd(g.numerator * c.denominator, c.numerator * g.denominator), g.denominator * c.denominator)
        return self._ring._dom._out(g)

    def _generic_content(self):
        # over other fields 1, but the gcd of integers written in RR, RDF,
        # AA or QQbar
        B = self._ring._base
        cs = list(self._d.values())
        if _kind(B) in ("real", "AA", "QQbar"):
            try:
                zs = [_sa().ZZ(c) for c in cs]
            except (TypeError, ValueError, OverflowError):
                return B(1)
            return B(math.gcd(*[int(z) for z in zs]))
        if not B.is_field():
            raise NotImplementedError("the content over %s is not available in sagebrush yet" % (B,))
        return B(1)

    def mod(self, I):
        """Normal form modulo the ideal generated by I.

        EXAMPLES::

            sage: R.<a,b> = QQ[]
            sage: (a^3 + 1).mod(a - b)
            b^3 + 1
        """
        if not isinstance(I, MPolynomialIdeal):
            I = self._ring.ideal(I)
        if I.ring() == self._ring and self._ring._base is _sa().ZZ:
            return _lift(self, list(I.gens()), remainder=True)
        if I.ring() != self._ring:
            # (its generators are converted, not coerced, into this ring, as Sage)
            I = self._ring.ideal([self._ring(g) for g in I.gens()])
        return I.reduce(self)

    def lift(self, I):
        """Return cofactors in the original generator order.

        EXAMPLES::

            sage: R.<a,b> = QQ[]
            sage: (a^2 + b).lift(R.ideal(a,b))
            [a, 1]
            sage: x,y = ZZ['x,y'].gens()
            sage: (x+y).lift([x,y]), (x+y).mod([x,y])
            ([1, 1], 0)
            sage: (x*y).lift([2*x,3*y])
            [-y, x]
        """
        if isinstance(I, MPolynomial):
            raise TypeError("object of type 'sage.rings.polynomial.multi_polynomial_libsingular.MPolynomial_libsingular' has no len()")
        if not isinstance(I, MPolynomialIdeal):
            gens = list(I)
            if not gens:
                return _lift(self, [])
            I = self._ring.ideal([self._ring.coerce(g) for g in gens])
        return _lift(self, [self._ring.coerce(g) for g in I.gens()])

    def reduce(self, I):
        """The normal form modulo an ideal, or a possibly order-dependent
        remainder for a list of divisors.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; I = R.ideal(x^2 - y, y^2 - 1)
            sage: (x^4 + x).reduce(I)
            x + 1
            sage: x.reduce([x+1, x+2]), x.reduce([x+2, x+1])
            (-2, -1)
            sage: (x^2).reduce([x+1, 2*x+1]), x.reduce(R.ideal(x+1, x+2).gens())
            (1/2, -2)
            sage: a = ZZ['a,b'].gen(); (a^2).reduce([a+1, a^2])
            1
            sage: x.reduce(R.ideal(x+y, x^2, x+2).gens())
            -y
            sage: (a+1).reduce([a+1, a^2, a-2]), (5*a).reduce([3*a+1])
            (0, -a - 2)
            sage: K = GF(9); z = K.gen(); u,v = K['u,v'].gens()
            sage: (u+v).reduce([u+v, u+z*v]), u.reduce([z*u+z*v, u+z*v])
            (0, -v)
        """
        R = self._ring
        if _is_poly_ring(R._base):
            raise TypeError(_FIELDS_ONLY)
        if isinstance(I, MPolynomialIdeal):
            if I._ring is not R and I._ring != R and (I._ring._base != R._base or I._ring._names != R._names):
                # (rings with two term orders: the normal form of I's)
                if I._ring._base != R._base and not _maps_to(I._ring, R):
                    raise TypeError("no canonical coercion from %s to %s" % (I._ring, R))
                I = MPolynomialIdeal(R, [_coerced(R, g) for g in I._gens])
            return I.reduce(self)
        if isinstance(I, MPolynomial) or _univariate_ring(I) is not None:
            raise TypeError("the argument of reduce must be an ideal or a list of polynomials, not %s" % (I,))
        # (over an inexact field Sage converts the numbers of the list)
        G = [R(g) if not R._base.is_exact() and _is_residue(g) else _coerced(R, g) for g in I]
        G = [g for g in G if g._d]
        # Generator sequences and plain lists follow the same rules.
        # AA and QQbar use the supplied order throughout.
        if R._dom.generic and not R._dom._ext():
            return _divide(self, G, False)[1]
        G = _ordered_divisors(G, R)
        if R._base is _sa().ZZ:
            return _divide(self, G, False, centered=True)[1]
        if len(G) < 2 or not R._dom.balanced:
            return _divide(self, G, False)[1]
        if R._dom._ext():
            head = sorted(range(len(G)), key=lambda j: _extension_weight(G[j]))
        else:
            head = sorted(range(len(G)), key=lambda j: len(G[j]._d))
        # QQ counts a fractional coefficient twice once a divisor
        # has been made monic by a head reduction.
        defer = {}
        if R._base is _sa().QQ:
            for j, g in enumerate(G):
                lc = g._leading()[1]
                extra = sum((c / lc).denominator != 1 for c in g._d.values())
                if extra:
                    defer[j] = extra
        if not defer and all(i == j for i, j in enumerate(head)):
            head = None
        return _divide(self, G, False, head, defer)[1]

    def change_ring(self, R):
        """The polynomial in another ring (a base ring, or a polynomial ring).

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x + 6*y).change_ring(GF(5))
            x + y
        """
        if isinstance(R, MPolynomialRing_):
            return R(self)
        S = self._ring.change_ring(R)
        out = self._ring._dom._out
        return S({e: out(c) for e, c in self._d.items()})

    def map_coefficients(self, f, new_base_ring=None):
        """Apply f to every coefficient.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (2*x + 3*y).map_coefficients(lambda c: c^2)
            4*x + 9*y
        """
        if new_base_ring is None and callable(getattr(f, "codomain", None)):
            new_base_ring = f.codomain()  # (a homomorphism of the coefficients)
        R = self._ring
        S = R if new_base_ring is None else R.change_ring(new_base_ring)
        return S({e: f(R._base(R._dom._out(c))) for e, c in self._d.items()})

    def numerator(self):
        """The polynomial times its denominator (over ZZ for one over QQ).

        EXAMPLES::

            sage: R.<x,y> = QQ[]; f = (x/2 + y/3).numerator(); f, f.parent()
            (3*x + 2*y, Multivariate Polynomial Ring in x, y over Integer Ring)
        """
        if self._ring._base is _sa().SR:
            from _sage_frac_more import symbolic_denominators
            d, cofactors = symbolic_denominators(self._d.values())
            if not cofactors:
                return self
            def clear(c):
                den = c.denominator()
                value = c.numerator() * cofactors.get(den._s, d)
                # Keep a quotient of sums visible, but evaluate the exact
                # cofactor even at a removable singularity.
                if not value.is_numeric() and d._s.startswith("A") and den._s.startswith("A") and d._s != den._s:
                    value._repr = str(c * d)
                return value
            return self._new({e: clear(c) for e, c in self._d.items()})
        d = self.denominator()
        if self._ring._base is _sa().QQ:
            R = self._ring.change_ring(_sa().ZZ)
            d = int(d)
            if d == 1:
                return MPolynomial(R, self._d)
            return MPolynomial(R, {e: _F(c.numerator * (d // c.denominator)) for e, c in self._d.items()})
        return self if d == 1 else self * d

    def denominator(self):
        """The least common denominator of the coefficients: an integer over
        QQ, ZZ and number fields, a common denominator over SR.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x + y).denominator(), (x/2 + y/3).denominator()
            (1, 6)
            sage: A.<s> = QQ[]; B.<x,y> = A[]; (x/2 + s/3).denominator(), (x/s + 1/(s + 1)).denominator()
            (6, s^2 + s)
            sage: P.<w,z> = QQ[]; G = Frac(P); L.<m,n> = G[]; (m/G(2*w) + n/G(4*w)).denominator()
            16*w
        """
        R = self._ring
        if not R._dom.generic and R._dom.p is None or _is_number_field(R._base):
            d = 1
            for c in self._d.values():
                for v in c._c if R._dom.generic else (c,):
                    k = int(v.denominator)
                    d = d * k // math.gcd(d, k)
            return _sa().Integer(d)
        if R._base is _sa().SR:
            from _sage_frac_more import symbolic_denominators
            return symbolic_denominators(self._d.values())[0]
        if _is_poly_ring(R._base) and _root_ring(R._base) in (_sa().QQ, _sa().ZZ):
            return _flat_element(self, _flat_ring(R)).denominator()
        if type(R._base).__name__ == "_FractionField":
            # (as Sage: d*b/gcd(d, b) by the terms, from the first one's own; its constant factors multiply)
            ds = [c.denominator() for _, c in self._terms()]
            d = ds[0] if ds else R._base.ring().one()
            for b in ds:
                d = d.lcm(b)
            return d
        return R._base(1)

    def univariate_polynomial(self, R=None):
        """The polynomial in its only variable, as a univariate polynomial.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (y^2 + 1).univariate_polynomial()
            y^2 + 1

        A constant has no variable: its ring's is x, whatever R's are::

            sage: R.<u,v> = QQ[]; R(3).univariate_polynomial().parent()
            Univariate Polynomial Ring in x over Rational Field
        """
        vs = self.variables()
        if len(vs) > 1:
            raise TypeError("polynomial must involve at most one variable")
        S = self._ring
        i = S._var_index(vs[0]) if vs else 0
        n = max([e[i] for e in self._d] or [0])
        cs = [S._dom.zero] * (n + 1)
        for e, c in self._d.items():
            cs[e[i]] = c
        if R is None:
            from _sage_poly import PolynomialRing
            R = PolynomialRing(S._base, S._names[i] if vs else "x", _internal=True)
        return R([S._dom._out(c) for c in cs])

    def resultant(self, other, variable=None):
        """The resultant with respect to a variable (default: the ring's first).

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x^2 + y).resultant(x - y, x)
            y^2 + y
            sage: (x^2 + y).resultant(x - y), (y + 2).resultant(y + 5), (y + 2).resultant(y + 5, y)
            (y^2 + y, 1, 3)
            sage: (x^2 + y).resultant(x + 1, QQ['x'].gen())
            Traceback (most recent call last):
            ...
            TypeError: second parameter needs to be an element of self.parent() or None
        """
        f, g = self._common(other)
        if not isinstance(f, MPolynomial):
            return f.resultant(g)
        R, given = f._ring, variable is not None
        if isinstance(variable, MPolynomial) and variable._ring != R and _ring_kind(R._base) in ("real", "complex"):
            # (a variable of the ring before a float entered)
            variable = _into(R, variable)
        if variable is None and given or variable is not None and variable.parent() != R:
            raise TypeError("second parameter needs to be an element of self.parent() or None")
        if not (f._d and g._d) and _ring_kind(R._base) == "mod":
            return R.zero()
        if not R.is_integral_domain():
            raise NotImplementedError("Resultants require base fields or integer base ring.")
        if not (f._d and g._d) and _ring_kind(R._base) in ("real", "complex"):
            raise ValueError("The Sylvester matrix is not defined for zero polynomials")
        i = _leading_variable(variable) if variable is not None else 0
        return _resultant(f, g, i)

    def discriminant(self, variable):
        """Discriminant in one variable, retaining the multivariate parent.

        EXAMPLES::

            sage: a, b = QQ['a,b'].gens()
            sage: (a^2 + b*a + 1).discriminant(a)
            b^2 - 4
        """
        R = self._ring
        i = R._var_index(variable)
        n = _deg(self, i)
        if n <= 0:
            return R.zero()
        g = _partial_derivative(self, i)
        if not g:
            return R.zero()
        d = _resultant(self, g, i)
        lc = _content_split(self, i)[n]
        k = n - 2 - _deg(g, i)
        d = _exact_div(d, lc) if k < 0 else d * lc**k
        if d is None:
            raise ArithmeticError("inexact discriminant division")
        return -d if n % 4 in (2, 3) else d

    def inverse_of_unit(self):
        """The inverse of a nonzero constant.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R(4).inverse_of_unit()
            1/4
        """
        if not self.is_constant() or not self._d:
            raise ArithmeticError("element is not a unit")
        if self._ring._base is _sa().ZZ and self not in (1, -1):
            raise ArithmeticError("Element is not a unit.")
        return self._ring(self._ring.one() / self)

    def __invert__(self):
        return 1 / self


def _parent_of(o):
    """o's parent when it is a ring (RDF and CDF for Python's numbers), or None."""
    sa = _sa()
    if type(o) is float:
        return sa.RDF
    if type(o) is complex:
        return sa.CDF
    A = o._K if type(o).__name__ == "NumberFieldElement" else sa.parent(o)  # (the field of an element of an order)
    return A if hasattr(A, "characteristic") else None


def _of_field(o):
    """An element of an order of a number field in the field; o otherwise."""
    K = getattr(o, "_K", None)
    return K(o) if K is not None and _is_number_field(K) and _sa().parent(o) is not K else o


def _kind(A):
    """_ring_kind, and also "AA", "QQbar", "adic", "RIF" and "CIF"."""
    k = _ring_kind(A)
    if k is None and A is not None:
        t = type(A).__name__
        if t == "_AlgebraicField":
            return "QQbar"
        if t == "_AlgebraicRealField":
            return "AA"
        if t.startswith("pAdic"):
            return "adic"
        if t.startswith("RealIntervalField"):
            return "RIF"
        if t.startswith("ComplexIntervalField"):
            return "CIF"
    return k


def _may_coerce(A, B):
    """Whether A coerces into the base ring B. What is not known is no: the
    conversion would take 1/2 in QQbar to 0 in GF(7)."""
    if A is B:
        return True
    J = _join(B, A)
    return J is not None and (J is B or J == B)


def _join(B, A, scalar=False):
    """The base ring where the coefficients of a polynomial over B meet A's
    (for scalar, an element of A), as in Sage; None if there is none (or
    none is known): B if A coerces into it, else A or a third ring."""
    if A is B or A == B:
        return B
    a, b = _kind(A), _kind(B)
    if a is None or b is None:
        return B if _coerces_deep(A, B) else A if not scalar and _coerces_deep(B, A) else None
    if a == "ZZ":
        return B
    if b == "ZZ":
        return A
    finite, inexact = ("mod", "ff"), ("real", "complex")
    if a in finite and b in finite:
        m, n = int(A.characteristic()), int(B.characteristic())
        if a == b == "mod":
            g = math.gcd(m, n)
            # (Zmod(7) meets GF(7) in the field)
            return None if g == 1 else B if g == n and (m != n or not getattr(A, "_is_gf", False)) else A if g == m else _sa().Zmod(g)
        if a == b:
            return None
        return (B if b == "ff" else A) if (m % n if b == "ff" else n % m) == 0 else None
    if a in finite or b in finite:
        return None
    if a == "adic" or b == "adic":
        if a == b:
            from _sage_padic import _series_pushout
            return _series_pushout(B, A) if B.prime() == A.prime() else None
        X, other = (A, b) if a == "adic" else (B, a)
        return None if other != "QQ" else X if X.is_field() else X.fraction_field()
    if a == "QQ":
        return B
    if b == "QQ":
        return A
    if a in ("RIF", "CIF") or b in ("RIF", "CIF"):
        # (floating-point numbers do not coerce into intervals)
        if a in inexact or b in inexact or a == b:
            return None
        (X, x), other = ((A, a), b) if a in ("RIF", "CIF") else ((B, b), a)
        return X if other == "AA" or x == "CIF" and other in ("RIF", "QQbar") else None
    if a in inexact and b in inexact:
        from _sage_rpoly import _field, _info, _meet_rings
        J = _meet_rings(B, A)
        if scalar and _info(J)[0] and not _info(B)[0]:
            # (an element of RDF meets RR[x, y] over RR, one of CDF over CC)
            J = _field(False, _info(J)[1], _info(J)[2])
        return J
    if a in inexact or b in inexact:
        from _sage_rpoly import _field, _info
        F, E = (A, B) if a in inexact else (B, A)
        if _kind(E) == "nf" and not _has_place(E):
            return None
        double, cplx, prec = _info(F)
        if cplx or _kind(E) == "AA" or _kind(E) == "nf" and _sa().AA.has_coerce_map_from(E):
            return F
        return _field(double, True, prec)
    if a == "nf" and b == "nf":
        return B if _nf_image(A, B) is not None else A if _nf_image(B, A) is not None else None
    if a == "nf" or b == "nf":
        X, K = (A, B) if b == "nf" else (B, A)
        return X if _has_place(K) and X.has_coerce_map_from(K) else None
    return A if a == "QQbar" else B


def _coerces_deep(A, B):
    """Whether A coerces into B, a ring of polynomials, series or fractions
    (through B's coefficients, or for polynomials in B's variables): False
    where that is not known."""
    if A is B or A == B or _kind(A) == "ZZ":
        return True
    if _kind(B) is not None:
        return False
    if type(B).__name__ == "_FractionField":
        return _coerces_deep(A._R if type(A) is type(B) else A, B._R)
    base, names = getattr(B, "base_ring", None), _names_of(B)
    if not callable(base) or not names:
        return False
    base = base()
    if base is B:
        return False
    if _may_coerce(A, base):
        return True
    if _names_of(A) and _names_of(A) <= names and type(A).__name__.startswith(("PolynomialRing", "MPolynomialRing")):
        return _may_coerce(A.base_ring(), base)
    return False


def _names_of(R):
    """The set of a ring's variables."""
    if _kind(R) is not None:
        return set()
    return set(getattr(R, "_names", None) or [getattr(R, "_name", None)]) - {None}


def _is_algebraic(B):
    return _kind(B) in ("AA", "QQbar")


def _has_place(K):
    """Whether the number field K has an embedding in the complex numbers
    (quadratic and cyclotomic fields, and those made with embedding=)."""
    from _sage_nf import _nf_embedded
    return _nf_embedded(K)


def _quadratic(K):
    """(a, b, D, s) for the quadratic field K of a*x^2 + b*x + c with an
    embedding: its generator is (-b + s*sqrt(D))/(2*a) there, for the
    square root of D that is positive or a positive multiple of I."""
    c, b, a = K.polynomial().list()
    D = b * b - 4 * a * c
    r = 2 * a * K._chosen_root() + b
    return a, b, D, 1 if (r if D > 0 else r.imag()) > 0 else -1


def _sqrt_in(d, L):
    """The square root of the rational number d (positive, or a positive
    multiple of I) in L, a quadratic or a cyclotomic field with its
    embedding, or None."""
    sa = _sa()
    d, n = sa.QQ(d), getattr(L, "_cyclotomic_order", None)
    if n is None:
        a, b, D, s = _quadratic(L)
        r = d / D
        return s * r.sqrt() * (2 * a * L.gen() + b) if r > 0 and r.is_square() else None
    D = int(sa.ZZ(d.numerator() * d.denominator()).squarefree_part())
    D = D if D % 4 == 1 else 4 * D
    if n % abs(D):
        return None
    # the quadratic Gauss sum: the square root of the discriminant D
    from _sage_nf import _cyclo_power
    w = L.gen() ** (int(n) // abs(D) * pow(_cyclo_power(L), -1, int(n)) % int(n))
    g = sum((int(sa.kronecker(D, a)) * w ** a for a in range(1, abs(D))), L(0))
    return g * (d / D).sqrt()


def _nf_image(K, L):
    """The image of the generator of K in L, for quadratic and cyclotomic
    fields with their embeddings; None if K is not in L or not of these."""
    m, n = getattr(K, "_cyclotomic_order", None), getattr(L, "_cyclotomic_order", None)
    if any(not _has_place(F) or (o is None and F.degree() != 2) for F, o in ((K, m), (L, n))):
        return None
    if m is None:
        a, b, D, s = _quadratic(K)
        r = _sqrt_in(D, L)
        return None if r is None else (s * r - b) / (2 * a)
    from _sage_series_coerce import _generator_image
    return _generator_image(K, L)


def _into_base(B, c):
    """c, of a ring that coerces into B or meets it there, in B."""
    P = _parent_of(c)
    if P is None or P is B:
        return c
    N = _nested(B)
    if N and not _nested(P):
        return B(N[0](_into_base(N[0].base_ring(), c)))
    if _is_number_field(P) and not isinstance(c, (int, _F)):
        v = c.list()
        if not any(v[1:]):
            return B(_sa().QQ(v[0]))
        if _is_number_field(B):
            r = _nf_image(P, B)
        else:
            r = None
            if _has_place(P):
                r = _sa().QQbar(c)
                return r if _kind(B) == "QQbar" else B(r)
        if r is None:
            raise TypeError("no canonical coercion from %s to %s" % (P, B))
        return sum((x * r ** i for i, x in enumerate(v)), B(0))
    if _ring_kind(P) in ("real", "complex") and _ring_kind(B) in ("real", "complex"):
        from _sage_rpoly import _conv
        return _conv(B, c)
    return B(c)


def _exponent(R, n):
    """The exponent n of a power in R as (numerator, denominator)."""
    if isinstance(n, int):
        return int(n), 1
    if not isinstance(n, (_F, float, str, type(None))):
        # (what counts as an integer: x^GF(5)(2), x^QQbar(2), x^R(2))
        if isinstance(n, MFraction) and n._den == 1:
            n = n._num
        if isinstance(n, MPolynomial) and n.is_constant():
            n = n._ring._dom._out(n.constant_coefficient())
        if _ring_kind(_sa().parent(n)) == "complex" or type(n).__name__ == "FractionFieldElement" or _parents._is_a(_parents._layer(n)[1], _parents._OF_POLYNOMIALS):
            raise TypeError("%s is neither an integer nor a rational" % (n,))
        try:
            return int(n if _ring_kind(_sa().parent(n)) in ("mod", "ff") else _sa().ZZ(n)), 1
        except (TypeError, ValueError, ArithmeticError):
            if type(n).__name__ in ("AlgebraicNumber", "AlgebraicReal"):
                raise
    try:
        q = _F(0) if n is None else _sa().QQ(n)
        q = _F(q.numerator, q.denominator)
    except (TypeError, ValueError, ArithmeticError, AttributeError):
        raise TypeError("%s is neither an integer nor a rational" % (n,)) from None
    if q.denominator != 1 and R._dom.generic and not R._dom._ext() and R._base.is_field() and not _is_number_field(R._base):
        raise TypeError("fractional powers of polynomials over %r are not defined" % (R._base,))
    return q.numerator, q.denominator


def _generic_layers(f):
    """The squarefree layers of f over GF(q) or a number field."""
    S, active = _squarefree_ring(f)
    if S is not None:
        return [(_squarefree_lift(h, f._ring, active), m) for h, m in _generic_layers(_squarefree_project(f, S, active))]
    return list(_squarefree_layers(f, int(f._ring.characteristic())))


def _dict_of(R, b):
    """The dict of a polynomial from the engine's bytes."""
    return _dict_of_text(R, bytes(_mp("text", b)[0]).decode())


def _dict_of_text(R, t):
    """The dict of a polynomial from the engine's text ("e1,...,en:c;...")."""
    out = {}
    if not t:
        return out
    if R._engine == "p":
        for term in t.split(";"):
            e, c = term.split(":")
            out[tuple(int(x) for x in e.split(","))] = int(c)
        return out
    if R._engine == "nf":
        K = R._base
        k = len(K._f) - 1
        parts = {}
        for term in t.split(";"):
            e, c = term.split(":")
            ex = [int(x) for x in e.split(",")]
            if "/" in c:
                u, v = c.split("/")
                c = _F(int(u), int(v))
            else:
                c = _F(int(c))
            parts.setdefault(tuple(ex[:-1]), [_F(0)] * k)[ex[-1]] = c
        return {e: K._element_class(K, c) for e, c in parts.items()}
    if R._engine == "ext":
        F, k = R._base, R._base._n
        parts = {}
        for term in t.split(";"):
            e, c = term.split(":")
            ex = [int(x) for x in e.split(",")]
            parts.setdefault(tuple(ex[:-1]), [0] * k)[ex[-1]] = int(c)
        return {e: F._make(c) for e, c in parts.items()}
    for term in t.split(";"):
        e, c = term.split(":")
        if "/" in c:
            p, q = c.split("/")
            c = _F(int(p), int(q))
        else:
            c = _F(int(c))
        out[tuple(int(x) for x in e.split(","))] = c
    return out


def _engine_op(R, op, *args):
    """op on polynomials (and text) in the engine, or None if it cannot
    (exponents too large to pack in a word): the caller uses dicts."""
    try:
        r = _mp(op, *[a if isinstance(a, str) else a._bytes() for a in args])[0]
    except ValueError as e:
        if "too large to pack" in str(e):
            for a in args:
                if not isinstance(a, str):
                    a._d  # the dict, for the fallback
            return None
        raise
    if op == "eq":
        return bytes(r) == b"1"
    return _from_bytes(R, r)


def _from_bytes(R, b):
    p = MPolynomial.__new__(MPolynomial)
    p._ring, p._dd, p._lt, p._b = R, None, None, b
    return p


def _unique_names(R):
    return len(set(R._names)) == len(R._names)


def _exponents_in(R, m, msg):
    """The exponent tuple, in R's variables, of m's leading monomial.  A
    monomial of another ring is read by variable name, never by position
    (R2-MUL-F6: in QQ['y,x'], x is coordinate 1, but it is R's x); one with
    a variable R does not have raises TypeError(msg)."""
    e = m._leading()[0]
    S = m._ring
    if _foreign(R, S):
        raise TypeError(msg)
    if S is R or S._names == R._names:
        return e
    if not (_unique_names(S) and _unique_names(R)):
        # a name that occurs twice cannot say which variable it is
        # (CORR-F61-1: a^2*b^3 in QQ['x,x'] read as x^3)
        raise TypeError(msg)
    t = [0] * R._n
    for i, k in enumerate(e):
        if k:
            if S._names[i] not in R._names:
                raise TypeError(msg)
            t[R._names.index(S._names[i])] = k
    return tuple(t)


def _leading_variable(v):
    """The single variable in the leading monomial of a calculus argument."""
    if v._d:
        indices = [i for i, k in enumerate(v._leading()[0]) if k]
        if len(indices) == 1:
            return indices[0]
    raise TypeError("provided variable is not univariate")


def _var_index(R, v, refuse=None):
    """The index of the variable v of R: a generator, a name or an index.  A
    variable of another ring is read by its name if that ring maps to R;
    otherwise refuse (an exception) is raised."""
    if refuse is not None:
        S = v._ring if isinstance(v, MPolynomial) else _univariate_ring(v)
        if S is not None and _foreign(R, S):
            raise refuse
    if isinstance(v, MPolynomial):
        if len(v._d) == 1:
            e, c = next(iter(v._d.items()))
            if sum(e) == 1 and v._ring._dom._out(c) == 1:
                i = e.index(1)
                if v._ring is R or v._ring._names == R._names:
                    return i
                # a variable of another parent: by its name (the second
                # review's R2-MUL-F6: y, x's x read as R's coordinate 1),
                # unless a name occurs twice in either ring (CORR-F61-1)
                name = v._ring._names[i]
                if name in R._names and _unique_names(R) and _unique_names(v._ring):
                    return R._names.index(name)
                raise refuse or ValueError("%r is not a variable of %r" % (v, R))
        raise ValueError("%r is not a variable" % (v,))
    if isinstance(v, str):
        return R._names.index(v)
    s = repr(v)
    if s in R._names:
        return R._names.index(s)
    if isinstance(v, int):
        return int(v)
    raise ValueError("%r is not a variable of %r" % (v, R))


MPolynomialRing_._var_index = _var_index


def _mul(a, b, dom):
    d = {}
    if dom.p is not None:
        p = dom.p
        for e1, c1 in a.items():
            for e2, c2 in b.items():
                e = tuple(x + y for x, y in zip(e1, e2))
                d[e] = (d.get(e, 0) + c1 * c2) % p
        return d
    for e1, c1 in a.items():
        for e2, c2 in b.items():
            e = tuple(x + y for x, y in zip(e1, e2))
            if e in d:
                d[e] = d[e] + c1 * c2
            else:
                d[e] = c1 * c2
    return d


def _maps_into(R, v):
    """Whether the parent of the value v maps to the ring R."""
    try:
        return bool(R.has_coerce_map_from(_sa().parent(v)))
    except (NotImplementedError, TypeError, AttributeError):
        return False


def _coefficient_ring(v):
    """The ring of coefficients of a value: that of a polynomial, a fraction,
    an element of a quotient ring or a matrix; the parent of a number; None
    if it has none known here."""
    S = v._ring if isinstance(v, MPolynomial) else _univariate_ring(v)
    if S is None:
        if _is_fraction(v):
            S = v.numerator().parent()
        elif isinstance(v, QuotientRingElement) or type(v).__name__ == "QuotientElement":
            S = v.parent()
        elif hasattr(v, "nrows") and callable(getattr(v, "base_ring", None)):
            S = v.base_ring()
            S = S.ring() if type(S).__name__ == "_FractionField" else S
            if not isinstance(S, MPolynomialRing_) and not any(k.__name__ in _UNIVARIATE_RINGS for k in type(S).__mro__):
                return S
        else:
            P = _number_parent(v)
            return None if P is not None and callable(getattr(P, "default_prec", None)) else P
    return S.base_ring()


def _to_parent(T, v):
    """The value v in the common parent T (_common_parent)."""
    if type(v) is int or _sa().parent(v) is T:
        return v
    if not isinstance(T, MPolynomialRing_) and _univariate_ring(v) is not None:
        # (coefficient by coefficient: the x of QQ[x] is no element of a
        # number field)
        B = T.base_ring()
        return T([B(c) for c in v.list()])
    return T(v)


def _common_parent(B, vals):
    """The common parent of the numbers of B and the values, an exact ring or
    a ring of polynomials (in Sage the value at a point is there, whatever
    the polynomial); None if that is not known here."""
    T = B
    fractions = any(_is_fraction(v) for v in vals)
    if fractions and B is _sa().QQ and all(_is_fraction(v) or type(v) is int for v in vals):
        T = _sa().ZZ  # (QQ is in every field of fractions, 1/2 is 4 in Frac(GF(7)[x, y]))
    for v in vals:
        if type(v) in (float, complex, _F):
            return None
        if _is_fraction(v):
            v = v.numerator()
        S = v._ring if isinstance(v, MPolynomial) else _univariate_ring(v)
        poly = isinstance(T, MPolynomialRing_) or T is not B and hasattr(T, "variable_name") and T.base_ring() is not T and any(
            k.__name__ in _UNIVARIATE_RINGS for k in type(T).__mro__)
        try:
            if S is None:
                P = _number_parent(v)
                if P is None or callable(getattr(P, "default_prec", None)) or P is _sa().SR or isinstance(
                        v, QuotientRingElement) or type(v).__name__ == "QuotientElement":
                    return None
                C = _common_base(T.base_ring() if poly else T, P)
                if C is None:
                    return None
                T = T if poly and C == T.base_ring() else T.change_ring(C) if poly else C
            elif S == T:
                continue
            elif not poly and _nested(T) and not _nested(S.base_ring()):
                T = _nested_base(T, S)
                if T is None:
                    return None
            elif not poly:
                C = _common_base(T, S.base_ring())
                if C is None:
                    return None
                T = S if C == S.base_ring() else S.change_ring(C)
            elif T is not S:
                if isinstance(S, MPolynomialRing_):
                    T = _operands_ring(S, T)
                elif isinstance(T, MPolynomialRing_):
                    T = _operands_ring(T, S)
                elif T != S:
                    C = _common_base(T.base_ring(), S.base_ring())
                    if C is None or str(S.variable_name()) != str(T.variable_name()):
                        return None
                    T = T if C == T.base_ring() else T.change_ring(C)
                if T is None:
                    return None
        except (NotImplementedError, AttributeError, TypeError):
            return None
    if fractions:
        # (the polynomials over RR or CC have no is_integral_domain: they are one)
        domain = getattr(T, "is_integral_domain", None)
        return T.fraction_field() if (domain is None or domain()) and T is not _sa().ZZ and hasattr(T, "fraction_field") else None
    return T


def _value_over(B, x):
    """(x, zero) in the common parent of the ring B of the coefficients of a
    polynomial in one variable and the point x (TypeError: there is none);
    (x, None) if that is not known here."""
    P = getattr(x, "parent", None)
    if type(x) is int or callable(P) and P() is B:
        return x, None
    _frac_more()._check_values(B, [x])
    T = _common_parent(B, [x])
    if T is not None:
        try:
            return _to_parent(T, x), T(0)
        except (TypeError, ValueError, NotImplementedError):
            pass
    return x, None


def _number_of(f):
    """The number that a constant polynomial or fraction is, through all the
    rings of polynomials below, or None: 3 of Frac(QQ[s])[x,y]."""
    if hasattr(f, "_num"):
        n, d = _number_of(f._num), _number_of(f._den)
        return None if n is None or d is None else n / d
    if not hasattr(f, "is_constant"):
        return f
    return _number_of(f.constant_coefficient()) if f.is_constant() else None


def _equals_double(f, z):
    """Whether f, a polynomial or a fraction, is the CDF number z.  Over ZZ
    and QQ as f == z; over other rings only for the numbers that are written
    exactly: Sage rounds sqrt(2) and 1/3 in QQbar down, and here both would be
    the CDF(2).sqrt() that they are not in Sage."""
    R = (f._num if isinstance(f, MFraction) else f)._ring
    z = complex(z)
    exact = _ring_kind(R._base) in ("ZZ", "QQ", "real", "complex") or all(math.isfinite(v) and math.ldexp(v, 32).is_integer() for v in (z.real, z.imag))
    if _is_poly_ring(R._base) or type(R._base).__name__ == "_FractionField":
        c = _number_of(f)
        return c is not None and (exact or isinstance(c, (int, _F))) and bool(c == _sa().CDF(z))
    if not exact:
        return False
    # (asked of f alone: z == f would come back here)
    return type(f).__eq__(f, _sa().CDF(z)) is True


def _at_matrices(out, B, vals):
    """out, the value of a polynomial over B at vals with matrices among
    them, where all of these meet: 3 is 3 times the identity, also when the
    variable at a matrix does not occur."""
    if any(_sa().parent(v) in (_sa().SR, _sa().parent(_sa().infinity)) for v in vals):
        return out  # (I is no number of QQbar here)
    sizes = {(v.nrows(), v.ncols()) for v in vals if hasattr(v, "nrows")}
    n, k = min(sizes)
    if len(sizes) > 1 or n != k:
        raise TypeError("no common parent of the matrices")
    value = hasattr(out, "nrows")
    try:
        one = _sa().identity_matrix(_sa().ZZ, n)
        t = out if value else out * one
        for z in [B(0)] + [v.parent()(0) if callable(getattr(v, "parent", None)) else type(v)(0) for v in vals]:
            t = t + (z if hasattr(z, "nrows") else z * one)
        return t
    except (TypeError, ValueError, NotImplementedError):
        if value:
            return out  # (the matrix is right, if not in the ring where all meet)
        raise


def _evaluate_at(f, vals):
    """f(vals), in the common parent of f's coefficients and all the values."""
    B = f._ring._base
    if any(_is_matrix(v) for v in vals):
        from _sage_matrix import _own_number
        vals = [_own_number(v) for v in vals]  # (a NumPy number would make the matrix an array)
    if all(type(v) is int for v in vals):
        out = _evaluate(f, vals)
        return B(out) if B is _sa().QQ else out
    if f._d and _nested(B):
        # (over a base ring with variables of its own, only the values of variables that occur count, as in Sage)
        vals = [v if any(e[i] for e in f._d) else 0 for i, v in enumerate(vals)]
    _frac_more()._check_values(B, vals)
    T = _common_parent(B, vals)
    if T is not None and (B.characteristic() or _ring_kind(B) == "nf"):
        # (x + 3 of ZZ[x] in a polynomial over GF(7), 3 in Z/14 in one over
        # GF(49): the terms alone might not meet)
        vals = [_to_parent(T, v) for v in vals]
    out = _evaluate(f, vals)
    if _ring_kind(B) in ("ZZ", "QQ", "mod", "ff", "nf") and any(hasattr(v, "nrows") for v in vals):
        return _at_matrices(out, B, vals)
    if T is None or _sa().parent(out) is T:
        return out
    try:
        return T(out)
    except (TypeError, ValueError, NotImplementedError):
        return out


def _fixed_values(R, fixed):
    """The substitutions {variable or its index: value} of f.subs(fixed), by
    index: the first of two keys for one variable counts, as in Sage."""
    generic = _ring_kind(R._base) in ("real", "complex")
    if generic and not isinstance(fixed, dict):
        # Generic multivariates look up each generator and index
        # by membership, including in a sequence of coefficients.
        if type(fixed).__name__ == "NumberFieldElement":
            fixed = fixed.list()
        elif (isinstance(fixed, (_F, MPolynomial)) or callable(getattr(fixed, "nrows", None))
              or _ring_kind(_sa().parent(fixed)) == "complex"):
            fixed = {}
        fixed = {i: fixed[i] for i in range(R._n) if i in fixed}
    mismatch = TypeError("keys do not match self's parent")
    if isinstance(fixed, MPolynomial) or callable(getattr(fixed, "nrows", None)):
        raise mismatch
    new = {}
    for k, v in fixed.items():
        if generic and isinstance(k, str):
            continue
        i = R._var_index(k, mismatch)
        if i >= R._n:
            raise IndexError("list index out of range")
        if i not in new or generic and isinstance(k, MPolynomial):
            new[i] = v
    return new


def _is_matrix(x):
    return callable(getattr(x, "nrows", None)) and callable(getattr(x, "ncols", None))


def _with_matrices(f, vals):
    """The values, some of them matrices, over one ring of coefficients: a
    matrix has polynomial entries if a variable or a polynomial remains, in
    the ring where all the polynomials meet, those in the matrices too.
    Values with a fraction, a symbolic one or a
    polynomial over polynomials among them are left as they are."""
    from _sage_ffmat import FFMatrix
    B = f._ring._base
    used = [i for i in range(len(vals)) if any(e[i] for e in f._d)]
    if B is _sa().SR or any(_as_it_is(vals[i]) or _fraction_or_symbolic(vals[i]) for i in used):
        return vals
    if any(type(vals[i]).__name__ == "_TowerPolynomial" for i in used):
        return _beside_tower(vals, used)
    if not any(isinstance(vals[i], MPolynomial) for i in used):
        # (matrices and numbers: their own arithmetic, but 1/2 is 3 modulo 5)
        reduces = lambda v: _is_matrix(v) and v.base_ring() is _sa().QQ and _ring_kind(B) in ("mod", "ff") and B.is_field()
        return [v.change_ring(B) if i in used and reduces(v) else v for i, v in enumerate(vals)]
    inexact = [P for P in [B] + [_coefficient_ring(vals[i]) for i in used] if _ring_kind(P) in ("real", "complex")]
    if len({"Double" in type(P).__name__ for P in inexact}) > 1:
        return vals  # (doubles beside RR: the operations tell which of them the entries are over)
    S = None
    for i in used:
        v = vals[i]
        Q = _polynomial_ring_of(v)
        if Q is not None:
            T = Q if S is None or S is Q else _common_ring(S, Q) if isinstance(S, MPolynomialRing_) else _common_ring(Q, S)
            if T is None:
                raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (S, _parent_text(v)))
            S = T
        P = Q.base_ring() if Q is not None else v.base_ring() if _is_matrix(v) else _number_parent(v)
        if P is None:
            return vals  # (no number: the operations tell)
        if P is B or type(v) in (int, bool):
            continue
        if _is_matrix(v) and P is _sa().QQ and B is f._ring._base and _ring_kind(B) in ("mod", "ff") and B.is_field():
            continue  # (1/2 is 3 modulo 5: a coefficient acts on the matrix)
        if _is_matrix(v) and _ring_kind(P) in ("real", "complex") and _ring_kind(B) in ("real", "complex"):
            # (polynomial entries use a double field only when both do)
            from _sage_rpoly import _field, _info
            (ad, ac, ap), (bd, bc, bp) = _info(P), _info(B)
            C = _field(ad and bd, ac or bc, min(ap, bp))
        else:
            C = _common_base(B, P)
        if C is None and _is_matrix(v) and P is _sa().QQ and _ring_kind(B) in ("mod", "ff"):
            return vals  # (as above, for the coefficients of a value: the operations tell)
        if C is None:
            raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (B, _parent_text(v)))
        B = C
    S = S if S.base_ring() is B else S.change_ring(B)
    out = list(vals)
    try:
        for i in used:
            v = vals[i]
            if _is_matrix(v):
                _admit_conversion(v.nrows() * v.ncols(), S)
                if _polynomial_ring_of(v) is None:
                    v = v if v.base_ring() is B else v.change_ring(B)
                out[i] = FFMatrix(S, [[_into(S, a) if _univariate_ring(a) is not None or isinstance(a, MPolynomial) else S(a) for a in r] for r in v.rows()], v.ncols())
            elif isinstance(v, MPolynomial) or _polynomial_ring_of(v) is not None:
                out[i] = _into(S, v)
    except TypeError:
        return vals  # (y of GF(7)['y']['z'] beside GF(7)['z,t,x']: the operations find the ring)
    return out


def _beside_tower(vals, used):
    """The values, matrices beside polynomials of which one is over polynomials, with the polynomials in the ring where
    they meet: t*M for t in GF(7)['z,t,x'] meets no y in GF(7)['y']['z'], but t*y does.  Numbers are left as they
    are: 0.1*M*t is over RR, while 0.1 + t is a polynomial over QQ."""
    out, zero = list(vals), 0
    used = [i for i in used if not _is_matrix(vals[i]) and _polynomial_ring_of(vals[i]) is not None]
    try:
        for i in used:
            zero = zero + 0 * vals[i]
        for i in used:
            out[i] = vals[i] + zero
    except (TypeError, NotImplementedError):
        return vals
    return out


def _as_it_is(v):
    """Whether v is a Python float or complex, or an infinity or NaN: beside a matrix the product with its zeros tells
    (they are NaN then), and the last digit of a complex one is the operations' own."""
    if type(v) in (float, complex):
        return True
    return (isinstance(v, (float, complex)) or _ring_kind(_number_parent(v)) in ("real", "complex")) and not v - v == 0


def _fraction_or_symbolic(v):
    """Whether v, or an entry of the matrix v, is a fraction of polynomials or an element of SR."""
    if _is_matrix(v):
        return any(_fraction_or_symbolic(a) for r in v.rows() for a in r) or _polynomial_ring_of(v) is None and v.base_ring() is _sa().SR
    return _is_fraction(v) or type(v).__name__ == "Expression"


def _polynomial_ring_of(v):
    """The ring of the polynomial v, or of the entries of a matrix of polynomials; None for anything else."""
    if _is_matrix(v):
        if not any(isinstance(a, MPolynomial) or _univariate_ring(a) is not None for r in v.rows() for a in r):
            return None
        from _sage_ffmat import _entry_ring
        P = _entry_ring(v)
        return P if isinstance(P, MPolynomialRing_) or callable(getattr(P, "variable_name", None)) else None
    return v._ring if isinstance(v, MPolynomial) else None if _is_fraction(v) else _univariate_ring(v)


def _evaluate(f, vals):
    """f(vals): by powers, in the ring the values live in."""
    R = f._ring
    dom = R._dom
    # Only active substitutions participate in coercion. Extend polynomial
    # values in their own variables, leaving the input coefficients exact
    # until a term actually meets an inexact value.
    if R._base is _sa().QQ or R._base is _sa().ZZ:
        doubles = [i for i, v in enumerate(vals) if type(v).__name__ == "ComplexDoubleElement"]
        if doubles and (not f._d or any(e[i] for e in f._d for i in doubles)):
            import _sage_poly
            vals = [v.parent().change_ring(_sa().CDF)(v) if isinstance(v, (MPolynomial, _sage_poly.Polynomial))
                    else v for v in vals]
            if not f._d:
                for v in vals:
                    if isinstance(v, MPolynomial) or type(v).__name__ == "PolynomialInexact":
                        return v.parent()(0)
                return _sa().CDF(0)
    if any(_is_matrix(v) for v in vals):
        vals = _with_matrices(f, vals)
    pw = [dict() for _ in vals]

    def power(i, k):
        if k not in pw[i]:
            v = vals[i]
            # Keep real CDF substitutions on the real axis. Complex
            # logarithms introduce an imaginary part even for (-2)^2.
            if type(v).__name__ == "ComplexDoubleElement" and not v.imag():
                pw[i][k] = _sa().CDF(float(v.real()) ** k)
            else:
                pw[i][k] = v ** k if k else 1
        return pw[i][k]
    total = None
    for e, c in f._terms():
        t = dom._out(c)
        for i, k in enumerate(e):
            if k:
                t = t * power(i, k)
        total = t if total is None else total + t
    if total is None:
        return R.zero() if all(isinstance(v, MPolynomial) for v in vals) else dom._out(dom.zero)
    return total


def _extension_weight(g):
    """Head reduction counts each coefficient of the monic divisor by
    (degree + 1) times the number of nonzero terms in the power basis."""
    inv = g._ring._dom._inv(g._leading()[1])
    weight = 0
    for c in g._d.values():
        terms = [i for i, v in enumerate((c * inv)._c) if v]
        weight += (terms[-1] + 1) * len(terms)
    return weight


def _ordered_divisors(G, R):
    # Insert by increasing leading monomial. A tie for the current
    # maximum goes just before the last divisor. For other ties the
    # earlier divisor stays first if its leading coefficient divides.
    zz = R._base is _sa().ZZ
    ranked = []
    for g in G:
        e, c = g._leading()
        key = R._key(e)
        i = len(ranked)
        if i and key <= ranked[-1][0]:
            lo, i = 0, i - 1
            while lo < i:
                mid = (lo + i) // 2
                k, d, _ = ranked[mid]
                if k < key or (k == key and (not zz or int(c) % int(d) == 0)):
                    lo = mid + 1
                else:
                    i = mid
        ranked.insert(i, (key, c, g))
    return [g for _, _, g in ranked]


def _integer_reducer(e, c, lead):
    """Prefer exact division, else minimize the absolute remainder."""
    best = abs(c)
    choice = None
    for j, (le, lc) in enumerate(lead):
        if not _divides_e(le, e):
            continue
        d = abs(int(lc))
        rem = c % d
        if 2 * rem > d:
            rem -= d
        if abs(rem) < best:
            best = abs(rem)
            choice = j, (c - rem) // int(lc)
            if not rem:
                break
    return choice


def _divide(f, G, quotients=True, head=None, defer=None, centered=False, charge=None, balanced=False):
    """(quotients, remainder): the division of f by the list G (the
    largest remaining term from a heap). An optional permutation head
    sets divisor priority until the first irreducible term."""
    import heapq
    R = f._ring
    G = [g for g in G]
    if not R._order.is_global():
        # (1 is the leading monomial of 1 - x in neglex: the reduction of 1
        # never ends; the systematic review's MUL-F4)
        raise NotImplementedError("division in a local term order is not implemented")
    # ZZ list reduction permits a centered coefficient remainder. Ordinary
    # polynomial division (including divides) still requires exact division.
    zz = R._base is _sa().ZZ
    if charge is None and head is None and not zz and G and all(isinstance(g, MPolynomial) and g._ring is R and g._d for g in G):
        # the engine (the same rule: the first divisor dividing the term)
        e = _engine_try(R, "divrem", R._order._name, f, *G)
        if e is not None:
            return (e[:-1] if quotients else None), e[-1]
    dom = R._dom
    flat = R._flat
    neg = lambda e: tuple(-x for x in flat(e))
    lead = [g._leading() for g in G]
    rounded = _is_rounded(R._base)  # (c*(1/49) isn't c/49 in floating point)
    inv = [None if zz or rounded else dom._inv(c) for _, c in lead]
    gterms = [list(g._d.items()) for g in G]
    weights = [len(g) for g in gterms] if defer else None
    qs = [dict() for _ in G] if quotients else None
    p = dict(f._d)
    heap = [(neg(e), e) for e in p]
    heapq.heapify(heap)
    r = {}
    generic = dom.generic
    zero = dom.zero
    while heap:
        _, e = heapq.heappop(heap)
        c = p.get(e)
        if c is None:
            continue
        if charge is not None:
            charge()
        if centered:
            choice = _integer_reducer(e, int(c), lead)
            if choice is None:
                r[e] = p.pop(e)
                continue
            j, q = choice
            le = lead[j][0]
        else:
            # Once a term enters the remainder, only the tail remains.
            for j in (head if head is not None and not r else range(len(lead))):
                le, lc = lead[j]
                if not _divides_e(le, e):
                    continue
                if zz:
                    q, rem = divmod(int(c), int(lc))
                    if rem:
                        if not balanced or abs(2*c) <= lc:
                            continue
                        # Strong integer bases have positive pivots.
                        # Reduce to a nearest residue, keeping either tie.
                        q += 2*rem > lc
                        heapq.heappush(heap, (neg(e), e))
                else:
                    q = c / lc if rounded else dom._mul(c, inv[j])
                break
            else:
                r[e] = p.pop(e)
                continue
        m = tuple(x - y for x, y in zip(e, le))
        if not r and defer and j in defer:
            weights[j] += defer.pop(j)
            head.sort(key=lambda i: (weights[i], i))
        if quotients:
            qs[j][m] = dom._add(qs[j].get(m, zero), q)
        for ge, gc in gterms[j]:
            t = tuple(x + y for x, y in zip(ge, m))
            old = p.get(t)
            v = dom._sub(old if old is not None else zero, dom._mul(q, gc))
            if (v if generic else v != 0):
                if old is None:
                    heapq.heappush(heap, (neg(t), t))
                p[t] = v
            elif old is not None:
                del p[t]
        if centered and e in p:
            # Its magnitude is already minimal among all eligible divisors.
            r[e] = p.pop(e)
    return ([MPolynomial(R, q) for q in qs] if quotients else None), MPolynomial(R, r)


def _sqf_part(g, R, i):
    """The squarefree part of g, a polynomial in the variable i alone, over a
    perfect field: g / gcd(g, g') holds the factors of multiplicity prime to
    the characteristic p; what is left of the gcd after removing them is a
    p-th power r(x)^p, whose part is r's (x^2 in characteristic 2 has
    derivative 0, and g / gcd(g, g') = 1 made the radical of (x^2, y) the
    unit ideal: the systematic review's GB-F3)."""
    x = R.gen(i)
    p = int(R.characteristic())
    d = g.derivative(x)
    if d._d:
        c = _gcd(g, d)
        w = _exact_div(g, c)
        if p == 0:
            return w
        while True:
            y = _gcd(c, w)
            if y.is_constant():
                break
            c = _exact_div(c, y)
        if c.is_constant():
            return w
        return w * _sqf_part(_pth_root(c, R, i, p), R, i)
    if p == 0:
        return g
    return _sqf_part(_pth_root(g, R, i, p), R, i)


def _pth_root(g, R, i, p):
    """r with r(x)^p = g (g a polynomial in x^p, the variable i alone, over
    a finite field of order q: coefficients to the power q/p)."""
    try:
        q = int(R._base.order())
    except (AttributeError, TypeError, ValueError):
        q = p
    if q % p:
        raise NotImplementedError("p-th roots over %r" % (R._base,))
    d = {}
    for e, c in g._d.items():
        if e[i] % p:
            raise ArithmeticError("not a p-th power")
        t = list(e)
        t[i] //= p
        d[tuple(t)] = c if q == p else c ** (q // p)
    return MPolynomial(R, d)


def _exact_coefficient(c, b):
    """c/b in their ring of polynomials, or None (0) if b does not divide c."""
    q = c // b
    return q if q * b == c else None


def _divide_coefficients(f, g, exact=False):
    """The quotient of f by g, not 0, over a ring of polynomials B: where g's
    leading monomial divides a term, their coefficients are divided in B and
    what is left over stays in the remainder.  exact: f/g, or None if g does
    not divide f.

    The last variable is the main one, as over a field."""
    import heapq
    R = f._ring
    B = R._base
    k = _root_ring(B)
    if _kind(k) in ("QQ", "mod", "ff", "nf"):
        key = lambda e: tuple(-i for i in reversed(e))
    elif k is _sa().ZZ or not R._order.is_global():
        key = lambda e: (-sum(e),) + tuple(reversed(e))
    else:
        key = lambda e: tuple(-i for i in R._flat(e))
    m = min(g._d, key=key)
    lc = g._d[m]
    tail = [(e, c) for e, c in g._d.items() if e != m]
    p, q = dict(f._d), {}
    heap = [(key(e), e) for e in p]
    heapq.heapify(heap)
    while heap:
        _, e = heapq.heappop(heap)
        c = p.pop(e, None)
        if not c:
            continue
        a = None
        if _divides_e(m, e):
            a = _exact_coefficient(c, lc) if exact else c // lc
        if not a:
            if exact:
                return None
            continue
        t = tuple(i - j for i, j in zip(e, m))
        q[t] = a
        for h, b in tail:
            i = tuple(u + v for u, v in zip(h, t))
            if i not in p:
                heapq.heappush(heap, (key(i), i))
                p[i] = -(a * b)
            else:
                p[i] = p[i] - a * b
    return f._new(q)


def _real_number(c, B):
    """The number that c is in the ring B of polynomials over real or complex numbers, or None."""
    from _parents import _layer
    while _is_poly_ring(B):
        kind, v = _layer(c)
        if kind == "other":
            return None
        c, B = v if kind else c, B.base_ring()  # (c may be a quotient of two numbers, 1.0/-1.0)
    return c if _ring_kind(B) in ("real", "complex", "float") else None


def _quotient_term(f, g):
    """The quotient of f by the single term g: its terms g divides."""
    dom = f._ring._dom
    m, c = g._leading()
    if _is_poly_ring(f._ring._base):
        k = _real_number(c, f._ring._base)
        if k is not None:
            # (by a real or complex number every coefficient is divided, as in Sage: whether its product with the
            # rounded quotient is the coefficient again says nothing)
            d = {tuple(a - b for a, b in zip(e, m)): v * (1 / k) for e, v in f._d.items() if _divides_e(m, e)}
            return f._new({e: v for e, v in d.items() if v})
        d = {tuple(a - b for a, b in zip(e, m)): _exact_coefficient(v, c) for e, v in f._d.items() if _divides_e(m, e)}
        return f._new({e: v for e, v in d.items() if v})
    c = None if c == dom.one else dom._inv(c)
    return f._new({tuple(a - b for a, b in zip(e, m)): v if c is None else dom._mul(v, c)
                   for e, v in f._d.items() if _divides_e(m, e)})


def _divide_inverse_lex(f, g):
    """(q, r) over a field: division by the leading term of g for the inverse
    lexicographic order."""
    e = _engine_try(f._ring, "divrem", "invlex", f, g)
    if e is not None:
        return e[0], e[1]
    import heapq
    dom = f._ring._dom
    m = max(g._d, key=lambda e: e[::-1])
    inv = dom._inv(g._d[m])
    tail = [(e, dom._mul(c, inv)) for e, c in g._d.items() if e != m]
    p, q, r = dict(f._d), {}, {}
    neg = lambda e: tuple(-k for k in reversed(e))
    heap = [(neg(e), e) for e in p]
    heapq.heapify(heap)
    while heap:
        _, e = heapq.heappop(heap)
        c = p.pop(e, None)
        if c is None or not c:
            continue
        if not _divides_e(m, e):
            r[e] = c
            continue
        t = tuple(a - b for a, b in zip(e, m))
        q[t] = dom._mul(c, inv)
        for h, b in tail:
            k = tuple(a + b for a, b in zip(h, t))
            old = p.get(k)
            if old is None:
                heapq.heappush(heap, (neg(k), k))
                old = dom.zero
            p[k] = dom._sub(old, dom._mul(c, b))
    return f._new(q), f._new(r)


def _quotient_zz(f, g):
    """The quotient over ZZ. By a single term coefficients divide toward
    zero, or toward minus infinity if all quotients would be 0. By a
    polynomial they divide to the least absolute remainder, unless that
    quotient is 0 (as Sage 10.10)."""
    R = f._ring
    m, lc = g._leading()
    lc = int(lc)
    if len(g._d) == 1:
        terms = {tuple(a - b for a, b in zip(e, m)): int(c) for e, c in f._d.items() if _divides_e(m, e)}
        q = {e: -(-c // lc) if (c < 0) != (lc < 0) else c // lc for e, c in terms.items()}
        if not any(q.values()):
            q = {e: c // lc for e, c in terms.items()}
        return MPolynomial(R, {e: _F(c) for e, c in q.items()})
    exact = _exact_div(f, g)
    if exact is not None:
        return exact
    if not R._order.is_global():
        return _divide(f, [g])[0][0]  # (refused there)
    import heapq
    neg = lambda e: tuple(-x for x in R._flat(e))
    p = {e: int(c) for e, c in f._d.items()}
    tail = [(e, int(c)) for e, c in g._d.items() if e != m]
    heap = [(neg(e), e) for e in p]
    heapq.heapify(heap)
    q = {}
    while heap:
        _, e = heapq.heappop(heap)
        c = p.pop(e, 0)
        if not c or 2 * abs(c) <= abs(lc) or not _divides_e(m, e):
            continue
        r = c % abs(lc)
        if 2 * r > abs(lc):
            r -= abs(lc)
        t = tuple(a - b for a, b in zip(e, m))
        v = (c - r) // lc
        q[t] = _F(v)
        for h, b in tail:
            k = tuple(x + y for x, y in zip(h, t))
            if k not in p:
                heapq.heappush(heap, (neg(k), k))
            p[k] = p.get(k, 0) - v * b
    if not q:
        # then the quotient over QQ, its coefficients rounded down
        S = R.change_ring(_sa().QQ)
        h = _divide_inverse_lex(MPolynomial(S, f._d), MPolynomial(S, g._d))[0]
        q = {e: _F(c.numerator // c.denominator) for e, c in h._d.items() if c >= 1 or c < 0}
    return MPolynomial(R, q)


def _exact_div(f, g):
    """f / g when g divides f, else None."""
    if not g:
        return None
    r = _engine_try(f._ring, "divexact", f, g)
    if r is not None:
        q = r[0] if r else None
        # over ZZ only an integral quotient divides (the engine divides
        # over QQ)
        if q is not None and f._ring._base is _sa().ZZ and any(_F(c).denominator != 1 for c in q._d.values()):
            return None
        return q
    if not f._d:
        return f._ring.zero()
    if _is_poly_ring(f._ring._base):
        return _divide_coefficients(f, g, True)
    (q,), r = _divide(f, [g])
    return q if not r._d else None


# ------------------------------------------------------------------ gcd

def _partial_derivative(f, i):
    dom = f._ring._dom
    d = {}
    for e, c in f._d.items():
        if e[i]:
            t = e[:i] + (e[i] - 1,) + e[i + 1:]
            d[t] = dom._mul(dom._conv(e[i]), c)
    return f._new(d)


def _content_split(f, i):
    """f as a polynomial in variable i: {degree: coefficient polynomial}."""
    R = f._ring
    out = {}
    for e, c in f._d.items():
        t = list(e)
        k = t[i]
        t[i] = 0
        out.setdefault(k, {})[tuple(t)] = c
    return {k: MPolynomial(R, d) for k, d in out.items()}


def _engine_try(R, op, *args):
    """An engine call for polynomials over QQ, ZZ or GF(p): the result
    polynomials, or None when the engine cannot do it (the caller uses the
    dict code)."""
    if R._engine not in ("q", "p"):
        return None
    try:
        r = _mp(op, *[a if isinstance(a, str) else a._bytes() for a in args])
    except ValueError as e:
        m = str(e)
        # The dense FGLM rows may not fit even for a sparse basis.
        # Let the caller try Buchberger just as for a packing failure.
        if m.startswith("FGLM:") and "do not fit" in m:
            return None
        if "too large to pack" in m or "not in the engine" in m or "unsupported term order" in m or "no lucky" in m:
            return None
        raise
    # (polynomials whose exponents do not pack in a word come as text)
    return [MPolynomial(R, _dict_of_text(R, bytes(b[3:]).decode())) if bytes(b[:3]) == b"TXT" else _from_bytes(R, b) for b in r]


def _prime_gcd_lcm(op, f, g):
    """The gcd or lcm over a prime field in the engine, or None where the
    engine declines (its modulus or its exponent packing): the caller then
    takes the general route."""
    R = f._ring
    if R._engine != "p":
        return None
    # Zero and single terms are answered from the exponents, without the
    # engine's dense arithmetic: gcd(c x^a, g) is x^b with b the least
    # exponents of x^a and g's terms, and the lcm is g x^(a - b), monic.
    if not f._d or not g._d:
        return R.zero() if op == "lcmp" else _normalize_unit(f if f._d else g)
    if len(f._d) == 1 or len(g._d) == 1:
        if len(f._d) != 1:
            f, g = g, f
        (a,) = f._d
        b = tuple(min([a[i]] + [e[i] for e in g._d]) for i in range(R._n))
        if op == "gcd":
            return f._mono(b)
        shift = [x - y for x, y in zip(a, b)]
        return _normalize_unit(MPolynomial(R, {tuple(k + s for k, s in zip(e, shift)): c for e, c in g._d.items()}))
    order = R._order._name
    try:
        h = _from_bytes(R, _mp(op, f._bytes(), g._bytes(), order)[0])
    except ValueError as e:
        if "too large to pack" not in str(e):
            if str(e).startswith("polynomial gcd:") and "do not fit" in str(e):
                raise MemoryError(str(e)) from None
            raise
        return _prime_gcd_lcm_compact(op, f, g)
    return _normalize_unit(h) if order.startswith("neg") else h


def _prime_gcd_lcm_compact(op, f, g):
    """Remove monomial contents and unused coordinates before retrying."""
    R = f._ring
    if not f._d or not g._d:
        return R.zero() if op == "lcmp" else _normalize_unit(f if f._d else g)
    a = tuple(map(min, zip(*f._d)))
    b = tuple(map(min, zip(*g._d)))
    active = [i for i, (u, v) in enumerate(zip(a, b))
              if any(e[i] != u for e in f._d) or any(e[i] != v for e in g._d)]
    combine = max if op == "lcmp" else min
    shift = tuple(map(combine, a, b))
    if not active:
        return f._mono(shift)
    if len(active) == R._n and not (any(a) or any(b)):
        return None
    S = MPolynomialRing(R._base, None, tuple(R._names[i] for i in active), R._order)

    def project(h, content):
        return MPolynomial(S, {tuple(e[i] - content[i] for i in active): c for e, c in h._d.items()})

    h = _prime_gcd_lcm(op, project(f, a), project(g, b))
    if h is None:
        return None
    terms = {}
    for e, c in h._d.items():
        lifted = list(shift)
        for i, d in zip(active, e):
            lifted[i] += d
        terms[tuple(lifted)] = c
    return MPolynomial(R, terms)


def _gcd(f, g):
    if _is_poly_ring(f._ring._base):
        P = _flat_ring(f._ring)
        return _unflat_element(_gcd(_flat_element(f, P), _flat_element(g, P)), f._ring)
    R = f._ring
    if R._dom.p is not None and R._n:
        r = _prime_gcd_lcm("gcd", f, g)
        if r is not None:
            return r
    r = _engine_try(R, "gcd", f, g)
    if r is not None:
        return _normalize_unit(r[0])
    if not f._d:
        return _normalize_unit(g)
    if not g._d:
        return _normalize_unit(f)
    dom = R._dom
    if R._base is _sa().ZZ:
        S = R.change_ring(_sa().QQ)
        h = _gcd(MPolynomial(S, f._d), MPolynomial(S, g._d))
        # the integer content gcd times the primitive part
        cf, cg = _int_content(f), _int_content(g)
        c = math.gcd(cf, cg)
        ph = _primitive_int(h)
        return MPolynomial(R, {e: v * c for e, v in ph._d.items()})
    rounded = _is_rounded(R._base)
    if rounded:
        try:
            return _gcd_of_short(f, g)
        except _NoQuotient:
            pass
    r = _gcd_kronecker(f, g)
    if r is None:
        try:
            r = _gcd_field(f, g)
        except _NoQuotient:
            r = _gcd_of_short(f, g)
    r = _normalize_unit(r)
    if rounded and not r.is_constant() and (_exact_div(f, r) is None or _exact_div(g, r) is None):
        raise _NoQuotient("the gcd of polynomials with rounded coefficients over %s" % (R._base,))
    return r


# rounded coefficients leave no gcd: a fraction isn't reduced then, and a person reads a NotImplementedError
_NoQuotient = type("NotImplementedError", (NotImplementedError,), {"__module__": "builtins"})


def _is_rounded(K):
    """Whether K is a field of floating-point numbers."""
    return _ring_kind(K) in ("real", "complex")


def _rational(h):
    """h, with real floating-point coefficients that are all short, over QQ. Coefficients that fill their precision
    may have been rounded: refused."""
    R, QQ = h._ring, _sa().QQ
    d = {}
    for e, c in h._d.items():
        try:
            z = complex(c)
            q = _F(z.real)
            if z.imag or R._base(QQ(q)) != c or abs(q.numerator).bit_length() > 26 or q.denominator.bit_length() > 26:
                raise ValueError
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            raise _NoQuotient("the gcd of polynomials with rounded coefficients over %s" % (R._base,)) from None
        d[e] = QQ(q)
    return R.change_ring(QQ)(d)


def _unrational(h, R):
    """h, over QQ, in the ring R over floating-point numbers, if none of its coefficients is rounded there."""
    d = {e: R._base(c) for e, c in h._d.items()}
    if any(_F(complex(d[e]).real) != _F(c) for e, c in h._d.items()):
        raise _NoQuotient("the gcd of polynomials with rounded coefficients over %s" % (R._base,))
    return R(d)


def _gcd_of_short(f, g):
    """The gcd of f and g with real floating-point coefficients that are all short, as the rational numbers they are:
    the primitive one times the gcd of the contents, so nothing in it or in its cofactors is rounded.

    EXAMPLES::

        sage: x, y = RR['x,y'].gens(); p = x*y*(5*x + 3); p.gcd(y^2), (y^2).gcd(p), p.gcd(x + y)
        (y, y, 1.00000000000000)
        sage: c = 11*x + 15; (c*(y + 1)).gcd(c*(y - 1))
        11.0000000000000*x + 15.0000000000000
        sage: x, y, z = RR['x,y,z'].gens(); (x^2/7 + x*y/3 - x*z).gcd(x*z/7 + y*z/3)
        Traceback (most recent call last):
        ...
        NotImplementedError: the gcd of polynomials with rounded coefficients over Real Field with 53 bits of precision
    """
    R = f._ring
    a, b = _rational(f), _rational(g)
    h = _gcd(a, b)
    if h.is_constant():
        return R.one()
    cs = [_F(c) for p in (a, b) for c in p._d.values()]
    den = math.lcm(*(c.denominator for c in cs))
    content = _F(math.gcd(*(int(c * den) for c in cs)), den)
    h = _primitive_int(h)
    h = MPolynomial(h._ring, {e: _F(c) * content for e, c in h._d.items()})
    for p in (a, b):
        _unrational(_exact_div(p, h), R)
    return _unrational(h, R)


def _kron_data(fs):
    R = fs[0]._ring
    vs = [i for i in range(R._n) if any(e[i] for f in fs for e in f._d)]
    D = max([_deg(f, i) for f in fs for i in vs] or [0]) + 1
    return vs, D


def _to_univariate(f, vs, D):
    """The Kronecker image f(t, t^D, t^(D^2), ...) as a univariate
    polynomial over the base ring."""
    R = f._ring
    dom = R._dom
    deg = 0
    terms = {}
    for e, c in f._d.items():
        k = 0
        for j, i in enumerate(vs):
            k += e[i] * D ** j
        terms[k] = c
        deg = max(deg, k)
    cs = [dom.zero] * (deg + 1)
    for k, c in terms.items():
        cs[k] = c
    from _sage_poly import PolynomialRing
    U = PolynomialRing(R._base, "_t", _internal=True)
    return U([dom._out(c) for c in cs])


def _from_univariate(u, vs, D, R):
    dom = R._dom
    d = {}
    for k, c in enumerate(u.list()):
        if c:
            e = [0] * R._n
            s = k
            for i in vs:
                e[i] = s % D
                s //= D
            if s:
                return None
            d[tuple(e)] = dom._conv(c)
    return MPolynomial(R, d)


def _gcd_kronecker(f, g):
    """gcd by Kronecker substitution: the image of the gcd divides the gcd
    of the images; a candidate dividing f and g is the gcd."""
    R = f._ring
    vs, D = _kron_data([f, g])
    if not vs:
        return R.one()
    if D ** len(vs) > 200000:
        return None
    try:
        h = _to_univariate(f, vs, D).gcd(_to_univariate(g, vs, D))
    except (NotImplementedError, TypeError, AttributeError):
        return None
    c = _from_univariate(h, vs, D, R)
    if c is None or not c._d:
        return None
    if _exact_div(f, c) is not None and _exact_div(g, c) is not None:
        return c
    return None


def _gcd_shown(f, g):
    """The gcd in the normal form results have: over QQ integral and
    primitive with a positive leading coefficient, over a number field
    _primitive_nf's, else as _gcd's."""
    if _is_poly_ring(f._ring._base):
        P = _flat_ring(f._ring)
        return _unflat_element(_gcd_shown(_flat_element(f, P), _flat_element(g, P)), f._ring)
    h = _gcd(f, g)
    if _is_number_field(f._ring._base):
        return _primitive_nf(h, f, g)
    return _primitive_int(h) if f._ring._base is _sa().QQ else h


def _primitive_nf(h, f, g):
    """h = gcd(f, g) over a number field as Sage scales it: the coordinates
    of its coefficients in the powers of the generator are integers without a
    common factor, and one coefficient is a positive integer, that of the
    lexicographically largest monomial for the variables in the order of
    their degrees in f and g (the larger of the two; the least first, of
    equal ones the last variable first).  (Fitted on Sage 10.10: 718 of 720
    random pairs in 2, 3 and 4 variables over 3 fields; the other two differ
    by the sign.)"""
    n = h._ring._n
    order = sorted(range(n), key=lambda i: (max(_deg(f, i), _deg(g, i)), -i))
    c = h._d[max(h._d, key=lambda e: tuple(e[i] for i in order))]
    d = {e: v / c for e, v in h._d.items()}
    den = 1
    for v in d.values():
        for q in v.list():
            den = math.lcm(den, _F(q).denominator)
    num = 0
    for v in d.values():
        for q in v.list():
            num = math.gcd(num, int(_F(q) * den))
    s = _sa().QQ(_F(den, num))
    # (when the coefficients of f have, as polynomials in the generator a, the
    # gcd a^i, and those of g a^j, the lesser power stays: gcd(d*u + d*v,
    # d*u + d*v) = d*u + d*v; but gcd(d*u, d*u) = u, for a monomial f or g,
    # and gcd(d*u, d*v) = 1)
    if len(f._d) > 1 and len(g._d) > 1 and any(map(any, d)):
        k = min(_generator_power(f), _generator_power(g))
        if k:
            s = h._ring._base.gen() ** k * s
    return MPolynomial(h._ring, {e: v * s for e, v in d.items()})


def _generator_power(f):
    """k when the gcd of f's coefficients, as polynomials in the generator of
    the number field, is its k-th power; 0 otherwise."""
    from _sage_poly import PolynomialRing
    P = PolynomialRing(_sa().QQ, "t", _internal=True)
    c = P(0)
    for v in f._d.values():
        c = c.gcd(P(v.list()))
        if c.degree() == 0:
            return 0
    return 0 if any(list(c)[:-1]) else int(c.degree())


def _int_content(f):
    g = 0
    for c in f._d.values():
        g = math.gcd(g, int(c))
    return g


def _primitive_int(h, key=None):
    """h (over QQ) scaled to integer coefficients with content 1 and a
    positive leading coefficient in the given order (default: the parent's)."""
    d = 1
    for c in h._d.values():
        d = d * c.denominator // math.gcd(d, c.denominator)
    cs = {e: int(c * d) for e, c in h._d.items()}
    g = 0
    for c in cs.values():
        g = math.gcd(g, c)
    lc = cs[h._leading()[0] if key is None else max(cs, key=key)]
    s = -1 if lc < 0 else 1
    return MPolynomial(h._ring, {e: _F(s * c // g) for e, c in cs.items()})


def _primitive_rational(h):
    """h over QQbar or AA, scaled as over QQ if its coefficients are
    rational."""
    R = h._ring
    try:
        d = {e: _F(_sa().QQ(c)) for e, c in h._d.items()}
    except (TypeError, ValueError):
        return h
    return MPolynomial(R, {e: R._base(int(c)) for e, c in _primitive_int(MPolynomial(R.change_ring(_sa().QQ), d))._d.items()})


def _gcd_field(f, g):
    """gcd over a field, recursively: as polynomials in one variable with
    coefficients in the others, by contents and primitive remainder
    sequences (pseudo-division).  _NoQuotient where rounded coefficients
    leave no exact quotient by a content."""
    R = f._ring
    vs = [i for i in range(R._n) if any(e[i] for e in f._d) or any(e[i] for e in g._d)]
    if not vs:
        return R.one()
    if f.is_constant() or g.is_constant():
        return R.one()
    # a variable occurring in both
    both = [i for i in vs if any(e[i] for e in f._d) and any(e[i] for e in g._d)]
    if not both:
        # the gcd involves only variables common... none in common: gcd of contents
        i = vs[0]
        if any(e[i] for e in f._d):
            return _gcd_field(_content(f, i), g)
        return _gcd_field(f, _content(g, i))
    i = both[-1]
    cf, cg = _content(f, i), _content(g, i)
    c = _gcd_field(cf, cg)
    pf, pg = _exact_div(f, cf), _exact_div(g, cg)
    if pf is None or pg is None:
        raise _NoQuotient
    # primitive PRS in variable i
    a, b = pf, pg
    if _deg(a, i) < _deg(b, i):
        a, b = b, a
    while b._d and _deg(b, i) > 0:
        r = _prem(a, b, i)
        if not r._d:
            a = b
            b = r
            break
        a, b = b, _primitive_part(r, i)
        if b is None:
            raise _NoQuotient
    if b._d and _deg(b, i) == 0:
        h = R.one()
    else:
        h = _primitive_part(a, i)
    if h is None:
        raise _NoQuotient
    return _normalize_unit(c * h)


def _deg(f, i):
    return max((e[i] for e in f._d), default=-1)


def _content(f, i):
    """The gcd of the coefficients of f as a polynomial in variable i."""
    parts = list(_content_split(f, i).values())
    c = parts[0]
    for p in parts[1:]:
        if c.is_constant():
            break
        c = _gcd_field(c, p)
    if c.is_constant():
        return f._ring.one()
    return _normalize_unit(c)


def _primitive_part(f, i):
    c = _content(f, i)
    return _exact_div(f, c) if not c.is_constant() else f


def _prem(a, b, i):
    """The pseudo-remainder of a by b in variable i."""
    R = a._ring
    db = _deg(b, i)
    lb = _content_split(b, i)[db]
    xi = [0] * R._n
    r = a
    while r._d and _deg(r, i) >= db:
        dr = _deg(r, i)
        lr = _content_split(r, i)[dr]
        t = list(xi)
        t[i] = dr - db
        m = MPolynomial(R, {tuple(t): R._dom.one})
        r = r * lb - lr * m * b
    return r


def _normalize_unit(f):
    """f monic (over a field), with a positive leading coefficient (ZZ)."""
    if not f._d:
        return f
    R = f._ring
    dom = R._dom
    e, c = f._leading()
    if R._base is _sa().ZZ:
        return -f if c < 0 else f
    ic = dom._inv(c)
    return MPolynomial(R, {k: dom._mul(v, ic) for k, v in f._d.items()})


def _resultant(f, g, i):
    """The resultant in variable i: the determinant of the Sylvester matrix,
    by fraction-free elimination over the ring of the other variables."""
    R = f._ring
    m, n = _deg(f, i), _deg(g, i)
    if m < 0 or n < 0:
        return R.zero()
    cf, cg = _content_split(f, i), _content_split(g, i)
    a = [cf.get(k, R.zero()) for k in range(m, -1, -1)]
    b = [cg.get(k, R.zero()) for k in range(n, -1, -1)]
    return _sylvester(a, b, R, _exact_div)


def _sylvester(a, b, R, divide):
    """Resultant from descending coefficient lists over R."""
    from _sage_matrix import _shape
    m, n = len(a) - 1, len(b) - 1
    N = m + n
    if N == 0:
        return R(1)
    _shape(N, N)
    zero = R(0)
    M = []
    for r in range(n):
        M.append([zero] * r + a + [zero] * (N - r - len(a)))
    for r in range(m):
        M.append([zero] * r + b + [zero] * (N - r - len(b)))
    return _bareiss_det(M, R, divide)


def _bareiss_det(M, R, divide):
    """Fraction-free elimination in place on a fresh Sylvester matrix."""
    n = len(M)
    sign = 1
    prev = R(1)
    for k in range(n - 1):
        if not M[k][k]:
            p = next((i for i in range(k + 1, n) if M[i][k]), None)
            if p is None:
                return R(0)
            M[k], M[p] = M[p], M[k]
            sign = -sign
        for i in range(k + 1, n):
            for j in range(k + 1, n):
                M[i][j] = divide(M[i][j] * M[k][k] - M[i][k] * M[k][j], prev)
        prev = M[k][k]
    d = M[n - 1][n - 1]
    return d if sign > 0 else -d


# ------------------------------------------------------------------ factoring

def _squarefree_ring(f):
    """(S, active): a ring of f's active variables in a global order, where
    the squarefree computation runs, or (None, None) when f's own ring is
    one. The answers do not depend on the term order (the layers are
    normalized in last-variable-first lexicographic order), and variables
    that do not occur only enlarge the gcds' work."""
    R = f._ring
    if not R._n:
        return None, None
    active = [i for i in range(R._n) if any(e[i] for e in f._d)] or [0]
    if len(active) == R._n and R._order.is_global():
        return None, None
    return MPolynomialRing(R._base, None, tuple(R._names[i] for i in active), "degrevlex"), active


def _squarefree_project(f, S, active):
    return MPolynomial(S, {tuple(e[i] for i in active): c for e, c in f._d.items()})


def _squarefree_lift(h, R, active):
    d = {}
    for e, c in h._d.items():
        x = [0] * R._n
        for i, k in zip(active, e):
            x[i] = k
        d[tuple(x)] = c
    return MPolynomial(R, d)


def _squarefree_engine(f, op):
    if f._ring._engine in ("q", "p"):
        try:
            return _mp(op, f._bytes())
        except ValueError as e:
            m = str(e)
            if m != "bad exponent" and "unknown polynomial operation" not in m and "too large to pack" not in m and "no lucky" not in m:
                raise
    return None


def _squarefree_field_poly(f):
    R = f._ring
    sa = _sa()
    if R._base is sa.ZZ:
        return MPolynomial(R.change_ring(sa.QQ), f._d)
    return f


def _squarefree_gcd(f):
    """The gcd of f and its partial derivatives over a field."""
    g = f
    for i in range(f._ring._n):
        d = _partial_derivative(f, i)
        if not d:
            continue
        if d.is_constant():
            return f._ring.one()
        g = _gcd(g, d)
        if g.is_constant():
            break
    return g


def _squarefree_layers(f, p):
    """The squarefree layers by multiplicity, using Yun's gcd recurrence.

    In characteristic p, factors of multiplicity divisible by p are left in
    the residual after the loop. All its partial derivatives vanish.
    """
    scale = 1
    while not f.is_constant():
        c = _squarefree_gcd(f)
        if c.is_constant():
            yield f, scale
            return
        if c is not f:
            w = _exact_div(f, c)
            i = 1
            while not w.is_constant():
                y = _gcd(w, c) if not c.is_constant() else c
                if y.is_constant():
                    yield w, i * scale
                    break
                if y._d != w._d:
                    z = _exact_div(w, y)
                    if not z.is_constant():
                        yield z, i * scale
                w, c = y, _exact_div(c, y)
                i += 1
        if c.is_constant():
            return
        # The Frobenius map fixes the coefficients over GF(p).
        if not p or any(k % p for e in c._d for k in e):
            raise ArithmeticError("squarefree decomposition: residual is not a Frobenius power")
        dom = f._ring._dom
        # (the coefficients' p-th roots too, over GF(p^k))
        root = (lambda a: a ** p ** (dom.base._n - 1)) if dom.generic and dom._ext() else lambda a: a
        f = f._new({tuple(k // p for k in e): root(a) for e, a in c._d.items()})
        scale *= p


def _squarefree_decomposition(f):
    R = f._ring
    dom = R._dom
    p = dom.p
    g = _squarefree_field_poly(f)
    S = g._ring
    parts = {}
    # Strip monomial factors first. Their multiplicities are available
    # directly, even when the exponents are too large for repeated gcds.
    mins = tuple(min(e[i] for e in g._d) for i in range(S._n))
    for i, m in enumerate(mins):
        if m:
            parts[m] = parts[m] * S.gen(i) if m in parts else S.gen(i)
    if parts:
        g = g._new({tuple(k - m for k, m in zip(e, mins)): a for e, a in g._d.items()})
    for h, m in _squarefree_layers(g, p):
        parts[m] = parts[m] * h if m in parts else h

    unit = f._d[max(f._d, key=lambda e: e[::-1])]
    if p is None:
        # The product of primitive factors is primitive (Gauss's lemma).
        unit = f.content() if unit > 0 else -f.content()
    items = []
    for m, h in sorted(parts.items()):
        if p is None:
            h = _primitive_int(h)
        revlead = max(h._d, key=lambda e: e[::-1])
        c = h._d[revlead]
        if p is not None:
            if c != 1:
                inv = dom._inv(c)
                h = h._new({e: dom._mul(a, inv) for e, a in h._d.items()})
        else:
            if c < 0:
                h = -h
        items.append((h if S is R else MPolynomial(R, h._d), m))
    return MPolyFactorization(items, R(unit), R)


class MPolyFactorization(_FactorizationOrder, list):
    """[(factor, exponent)] with a unit, printed as Sage prints the
    factorization of a multivariate polynomial.

    EXAMPLES::

        sage: R.<x,y> = QQ[]; F = (-2*x^2*y + 2*y^3).factor(); F
        (-2) * y * (x - y) * (x + y)
        sage: list(F), F.unit()
        ([(y, 1), (x - y, 1), (x + y, 1)], -2)
    """

    def __init__(self, items, unit, ring):
        super().__init__(items)
        self._unit = unit
        self._ring = ring

    def unit(self):
        """The unit.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (2*x*y).factor().unit()
            2
        """
        return self._unit

    def prod(self):
        """The product of the factorization: value() (as Sage's prod(F)).

        EXAMPLES::

            sage: R.<x,y> = QQ[]; f = 2*x*y - 2*x; f.factor().prod(), prod(f.factor())
            (2*x*y - 2*x, 2*x*y - 2*x)
        """
        return self.value()

    def value(self):
        """The product.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (2*x*y - 2*x).factor().value()
            2*x*y - 2*x
        """
        if list.__len__(self) and all(isinstance(f, int) for f, _ in self):
            # (a constant's: a number)
            v = _F(self._unit)
            for f, e in self:
                v *= _F(f) ** e
            return _sa().Integer(v.numerator) if v.denominator == 1 else _sa().QQ(v)
        v = self._ring(self._unit)
        p = self._ring._dom.p
        for f, e in self:
            if p and e and e % p == 0:
                scale = 1
                while e % p == 0:
                    scale *= p
                    e //= p
                f = f._new({tuple(k * scale for k in a): c for a, c in f._d.items()})
            v = v * f ** e
        return v

    expand = value

    def __repr__(self):
        parts = []
        u = self._unit
        if u != 1 or not list.__len__(self):
            # (beside polynomials the unit prints as a constant of the ring,
            # -1 for 2 in GF(9); beside numbers, or alone, bare)
            parts.append("(%r)" % (self._ring(u),) if any(not isinstance(f, int) and not f.is_constant() for f, _ in self) else repr(u))
        alone = len(parts) == 0 and list.__len__(self) == 1 and self[0][1] == 1
        for f, e in self:
            s = repr(f)
            # (an integer prime prints bare: 2 * x^2 over ZZ)
            if not alone and not isinstance(f, int) and (
                    len(f._d) > 1 or (f._d and not f.is_constant() and next(iter(f._d.values())) != f._ring._dom.one)):
                s = "(" + s + ")"
            parts.append(s + ("^%d" % e if e != 1 else ""))
        return " * ".join(parts)

    def _latex_(self):
        """LaTeX, as Sage writes it.

        EXAMPLES::

            sage: R.<u,v> = GF(7)[]; latex((u^10*v^15).factor()), latex((3*(u + v)^2*u).factor())
            (u^{10} \\cdot v^{15}, \\left(3\\right) \\cdot u \\cdot (u + v)^{2})
        """
        from _sage_poly import _latex_factorization
        from _sage_expr import latex
        if not list.__len__(self):
            return str(latex(self._unit))
        return _latex_factorization([(str(latex(f)), e) for f, e in self],
                                    None if self._unit == 1 else str(latex(self._unit)))


def _factor(f):
    if f._d and _is_poly_ring(f._ring._base):
        # (its constants are no units: s of QQ[s][x, y] is a factor of s*x, but as Sage a constant is not factored)
        R = f._ring
        if f.is_constant():
            return MPolyFactorization([], f.constant_coefficient(), R)
        F = _factor(_flat_element(f, _flat_ring(R)))
        back = lambda g: _unflat_element(g, R) if isinstance(g, MPolynomial) else g
        return MPolyFactorization([(back(g), e) for g, e in F], back(F.unit()), R)
    R = f._ring
    sa = _sa()
    dom = R._dom
    if not f._d:
        raise ArithmeticError("factorization of 0 is not defined")
    if _ring_kind(R._base) in ("real", "complex"):
        # (as Sage: in one variable only)
        vs = [i for i in range(R._n) if any(e[i] for e in f._d)]
        if len(vs) > 1:
            raise NotImplementedError("Cannot factor a multivariate polynomial over %r. Use an exact coefficient ring such as QQ for rational data." % (R._base,))
        if not vs:
            return MPolyFactorization([], f._leading()[1], R)
        x, lc = R.gen(vs[0]), f._leading()[1]
        k = min(e[vs[0]] for e in f._d)
        out = [(x, k)] if k else []
        g = f.univariate_polynomial().shift(-k)
        if g.degree() == 1:
            out.append((x + g[0] / g[1], 1))
        elif g.degree() > 1 and _ring_kind(R._base) == "real":
            from _sage_mpoly_more import _factor_real
            out += _factor_real(f._new({e[:vs[0]] + (e[vs[0]] - k,) + e[vs[0] + 1:]: c for e, c in f._d.items()}), vs[0])
        elif g.degree() > 1:
            roots = [(r, int(e)) for r, e in g.roots()]
            if sum(e for _, e in roots) != g.degree():
                raise NotImplementedError("the factorization of %s over %r is not available in sagebrush yet" % (f, R._base))
            out += [(x - r, e) for r, e in roots]
        out.sort(key=_inexact_factor_key)
        return MPolyFactorization(out, lc, R)
    if _is_number_field(R._base):
        return _factor_nf(f)
    if dom.p is not None or dom.generic:
        return _factor_ff(f)
    if f.is_constant():
        # (a number's factorization, as Sage: 2^2 * 3, whose unit is 1 or -1)
        from _sage_poly import PolyFactorization
        c = dom._out(next(iter(f._d.values())))
        F = sa.factor(abs(c))
        return PolyFactorization(F, -1 if c < 0 else 1, constant=F, constant_value=1)
    S = R if R._base is sa.QQ else R.change_ring(sa.QQ)
    g = MPolynomial(S, f._d)
    # integral primitive part
    den = 1
    for c in g._d.values():
        den = den * c.denominator // math.gcd(den, c.denominator)
    ints = {e: int(c * den) for e, c in g._d.items()}
    cont = 0
    for c in ints.values():
        cont = math.gcd(cont, c)
    prim = MPolynomial(S, {e: _F(c // cont) for e, c in ints.items()})
    unit = _F(cont, den)
    items = _factor_engine(prim)
    if items is None:
        items = list(_factor_primitive(prim))
    # Sage's normalization (Singular's, fitted on 213 factors): the
    # coefficient of the leading monomial for the inverse lexicographic
    # order (last variable most significant) is positive; the unit takes
    # the rest.  Factors by increasing degree.
    out = []
    inv = lambda e: tuple(reversed(e))
    # (homogeneous polynomials without monomial factors: the lexicographic
    # leading coefficient positive, as x^2 - y^2 = (x - y) * (x + y))
    # (fitted on 140 factorizations in two variables: homogeneous
    # polynomials whose monomial part has the first variable to a power at
    # most that of the last use the lexicographic order instead)
    pw = [0] * R._n
    for h, m in items:
        if h.is_monomial():
            e = h._leading()[0]
            pw = [a + m * b for a, b in zip(pw, e)]
    homog = g.is_homogeneous() and pw[0] <= pw[-1]
    for h, e in items:
        lead = max(h._d) if homog else max(h._d, key=inv)
        if h._d[lead] < 0:
            h = -h
        out.append((MPolynomial(R, h._d) if R is not S else h, e))
    prod = S(1)
    for h, e in out:
        prod = prod * MPolynomial(S, h._d) ** e
    lcf = g._leading()[1]
    unit = lcf / prod._leading()[1]
    # by degree, exponent, then Sage's comparison: f < g when the leading
    # coefficient of f - g is negative
    import functools

    def cmp(a, b):
        ka, kb = (a[0].degree(), a[1]), (b[0].degree(), b[1])
        if ka != kb:
            return -1 if ka < kb else 1
        d = a[0] - b[0]
        if not d._d:
            return 0
        return -1 if d._leading()[1] < 0 else 1
    out.sort(key=functools.cmp_to_key(cmp))
    if R._base is sa.ZZ:
        u = int(unit)
        if abs(u) > 1:
            # (beside prime numbers: in the order of the polynomials)
            out = sorted([(sa.Integer(int(p)), int(k)) for p, k in sa.factor(abs(u))] + out, key=lambda t: R(t[0]))
        return MPolyFactorization(out, sa.Integer(1 if u > 0 else -1), R)
    return MPolyFactorization(out, R(dom._out(unit)), R)


def _inexact_factor_key(t):
    """The order of the factors (g, e) over an inexact field: by degree,
    then exponent, x itself first, then by the coefficients."""
    g, e = t
    c = [complex(v) for m, v in g._terms()[1:]]
    low = [m for m in g._d if not any(m)]
    return (g.degree(), e, bool(low), len(g._d) == 3 and c[0].real or 0.0, c[-1].real if low else 0.0, c[-1].imag if low else 0.0)


def _factor_nf(f):
    """The factorization of f over a number field K = QQ(a): Trager's norm
    method (B. M. Trager, "Algebraic factoring and rational function
    integration", SYMSAC 1976; Cohen, GTM 138, 3.6.2), multivariate.

    The radical r = f / gcd(f, its partial derivatives) (characteristic 0) is
    shifted, x_j -> x_j - s_j a, until its norm N = Res_t(m(t), r(x - s t))
    over QQ is squarefree; each irreducible factor N_i of N over QQ gives the
    irreducible factor gcd(N_i(x + s a), r) of r over K, and a factor's
    multiplicity in f comes from dividing f by it.  The factors are monic for
    the ring's order, the unit takes the rest.
    """
    import functools
    R = f._ring
    K = R._base
    sa = _sa()
    n = R._n
    vs = [i for i in range(n) if any(e[i] for e in f._d)]
    if not vs:
        return MPolyFactorization([], R._dom._out(next(iter(f._d.values()))), R)
    gens = R.gens()
    # (the radical: in characteristic 0, gcd(f, df/dx_1, ..., df/dx_n) is the
    # product of p^(e - 1) over the irreducible factors p^e of f)
    g = f
    for i in vs:
        g = g.gcd(f.derivative(gens[i]))
    rad = _exact_div(f, g) if not g.is_constant() else f
    names = list(R.variable_names())
    tn = "nf_t"
    while tn in names:
        tn += "_"
    S = sa.PolynomialRing(sa.QQ, names + [tn])
    T = sa.PolynomialRing(sa.QQ, n, names)  # (n: one variable too makes a multivariate ring, with exponent tuples)
    Sg = S.gens()
    t = Sg[n]
    m = sum(sa.QQ(c) * t ** k for k, c in enumerate(K.polynomial().list()))

    def lift(h):
        # h over K as a polynomial over QQ in the variables and t
        d = {}
        for e, c in h._d.items():
            for k, q in enumerate(c.list()):
                if q:
                    key = tuple(e) + (k,)
                    d[key] = d.get(key, _F(0)) + q
        return S({k: v for k, v in d.items() if v})

    rS = lift(rad)
    a = K.gen()
    # (the shift direction varies with k, s_j = k^(j+1) for the j-th active
    # variable: a fixed direction leaves a polynomial in a linear form
    # orthogonal to it, as 2x - y to (1, 2), invariant, with the same norm for
    # every k.  For each linear form c, c.s(k) is a nonzero polynomial in k,
    # and only finitely many shifts leave the norm non-squarefree (Trager's
    # lemma), so the search ends)
    def tries():
        yield 0
        k = 1
        while True:
            yield k
            yield -k
            k += 1
    N = None
    for k in tries():
        shift = [k ** (vs.index(j) + 1) if j in vs else 0 for j in range(n)]
        G = rS(*([Sg[j] - shift[j] * t for j in range(n)] + [t]))
        Nk = m.resultant(G, t)
        Nt = T({e[:n]: c for e, c in Nk.dict().items()})
        if not Nt.is_constant() and Nt.is_squarefree():
            N = Nt
            break
    back = [gens[j] + shift[j] * a for j in range(n)]
    irr = []
    for h, _ in N.factor():
        hk = R({e: K(c) for e, c in h.dict().items()})(*back)
        q = rad.gcd(hk)
        if not q.is_constant():
            irr.append(q)
    rest = f
    items = []
    key = R._key
    for h in irr:
        lead = max(h._d, key=key)
        c = h._d[lead]
        h = MPolynomial(R, {e: v / c for e, v in h._d.items()})
        e = 0
        while True:
            qr = _exact_div_or_none(rest, h)
            if qr is None:
                break
            rest, e = qr, e + 1
        if e:
            items.append((h, e))
    if not rest.is_constant():
        raise RuntimeError("factor: the factors over %s do not divide the polynomial" % K)
    unit = next(iter(rest._d.values()))
    # (Sage orders the coefficients of a multivariate polynomial over a
    # number field by their representation, not numerically: the degree in
    # the generator, then the coordinates from the top; fitted on 17
    # factorizations over QQ(sqrt2), QQ(i), QQ(2^(1/3)) and QQ(zeta5))
    def ekey(c):
        co = list(c.list())
        while co and co[-1] == 0:
            co.pop()
        return (len(co) - 1, list(reversed(co)))

    def ecmp(c1, c2):
        k1, k2 = ekey(c1), ekey(c2)
        return (k1 > k2) - (k1 < k2)

    def pcmp(s, u):
        (p1, e1), (p2, e2) = s, u
        if p1.degree() != p2.degree():
            return -1 if p1.degree() < p2.degree() else 1
        if e1 != e2:
            return -1 if e1 < e2 else 1
        t1 = sorted(p1._d.items(), key=lambda z: key(z[0]), reverse=True)
        t2 = sorted(p2._d.items(), key=lambda z: key(z[0]), reverse=True)
        for (m1, c1), (m2, c2) in zip(t1, t2):
            if m1 != m2:
                return 1 if key(m1) > key(m2) else -1
            r = ecmp(c1, c2)
            if r:
                return r
        return (len(t1) > len(t2)) - (len(t1) < len(t2))
    items.sort(key=functools.cmp_to_key(pcmp))
    return MPolyFactorization(items, R._dom._out(unit), R)


def _exact_div_or_none(a, b):
    """a / b when b divides a exactly, else None."""
    q = a // b
    return q if q * b == a else None


def _cmp_key_rev(self):
    k = self._ring._key
    return [(k(e), self._ring._dom._out(c)) for e, c in sorted(self._d.items(), key=lambda t: k(t[0]))]


MPolynomial._cmp_key_rev = _cmp_key_rev


def _factor_engine(f):
    """The engine's factorization (Wang's EEZ) of a primitive integral f
    over QQ: [(h, e)], or None when the engine cannot do it."""
    if f._ring._engine != "q":
        return None
    try:
        r = _mp("factor", f._bytes())
    except ValueError as e:
        m = str(e)
        if "too large to pack" in m or "not in the engine" in m or "no good evaluation" in m:
            return None
        raise
    R = f._ring
    return [(_from_bytes(R, r[i]), int(r[i + 1])) for i in range(1, len(r), 2)]


def _factor_primitive(f):
    """The irreducible factors (with multiplicity) of a primitive integral
    polynomial over QQ: squarefree decomposition by gcds with derivatives,
    then each squarefree part by Kronecker substitution."""
    R = f._ring
    out = []
    # split off monomial factors x_i^k
    mins = [min(e[i] for e in f._d) for i in range(R._n)]
    if any(mins):
        f = MPolynomial(R, {tuple(x - m for x, m in zip(e, mins)): c for e, c in f._d.items()})
        for i, m in enumerate(mins):
            if m:
                out.append((R.gen(i), m))
    if f.is_constant():
        return out
    # Kronecker substitution on the whole polynomial (repeated factors
    # are found repeatedly), then group equal factors
    found = []
    for g in _factor_sqfree(f):
        g = _primitive_int(g)
        for k, (h, m) in enumerate(found):
            if h == g:
                found[k] = (h, m + 1)
                break
        else:
            found.append((g, 1))
    return out + found


def _squarefree(f):
    """[(g, e)]: f = prod g^e, g squarefree and coprime (Yun, over QQ, in
    each variable in turn)."""
    R = f._ring
    vs = [i for i in range(R._n) if any(e[i] for e in f._d)]
    parts = [(f, 1)]
    for i in vs:
        new = []
        for h, m in parts:
            if _deg(h, i) <= 0:
                new.append((h, m))
                continue
            d = h.derivative(R.gen(i))
            a = _gcd(h, d)
            if a.is_constant():
                new.append((h, m))
                continue
            b = _exact_div(h, a)
            c = _exact_div(d, a)
            k = 1
            while True:
                bd = b.derivative(R.gen(i))
                dd = c - bd
                if not dd._d:
                    if not b.is_constant():
                        new.append((b, m * k))
                    break
                a2 = _gcd(b, dd)
                if not a2.is_constant():
                    new.append((a2, m * k))
                b = _exact_div(b, a2)
                c = _exact_div(dd, a2)
                k += 1
                if b.is_constant():
                    break
        parts = new
    # merge equal parts
    return [(h, m) for h, m in parts if not h.is_constant()]


def _factor_sqfree(f):
    """The irreducible factors of a squarefree primitive polynomial over QQ."""
    R = f._ring
    vs = [i for i in range(R._n) if any(e[i] for e in f._d)]
    if len(vs) <= 1:
        return _factor_univariate(f, vs[0] if vs else 0)
    # Kronecker substitution x_i -> t^(D^k)
    D = max(_deg(f, i) for i in vs) + 1
    def kron(e):
        s = 0
        for k, i in enumerate(vs):
            s += e[i] * D ** k
        return s
    den = 1
    for c in f._d.values():
        den = den * c.denominator // math.gcd(den, c.denominator)
    deg = max(kron(e) for e in f._d)
    if deg > 4000:
        raise NotImplementedError("multivariate factorization of this size is not available in sagebrush yet")
    coeffs = [0] * (deg + 1)
    for e, c in f._d.items():
        coeffs[kron(e)] += int(c * den)
    from _sagebrush_lib import poly
    _, fs = poly.factor(coeffs)
    ufs = []
    for g, m in fs:
        ufs += [g] * m
    remaining = f
    found = []
    idx = list(range(len(ufs)))
    size = 1
    from itertools import combinations
    while idx and size <= len(idx) // 2 + 1 and not remaining.is_constant():
        hit = False
        for S in combinations(idx, size):
            prod = [1]
            for j in S:
                prod = _upmul(prod, ufs[j])
            for cand in (prod, [-c for c in prod]):
                g = _unkron(cand, vs, D, R)
                if g is None or g.is_constant():
                    continue
                q = _exact_div(remaining, g)
                if q is not None:
                    found.append(g)
                    remaining = q
                    idx = [j for j in idx if j not in S]
                    hit = True
                    break
            if hit:
                break
        if not hit:
            size += 1
    if not remaining.is_constant():
        found.append(remaining)
    return found


def _upmul(a, b):
    r = [0] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        if x:
            for j, y in enumerate(b):
                r[i + j] += x * y
    return r


def _unkron(c, vs, D, R):
    d = {}
    for k, v in enumerate(c):
        if v:
            e = [0] * R._n
            s = k
            for i in vs:
                e[i] = s % D
                s //= D
            d[tuple(e)] = _F(v)
    if not d:
        return None
    return MPolynomial(R, d)


def _factor_univariate(f, i):
    R = f._ring
    n = _deg(f, i)
    den = 1
    for c in f._d.values():
        den = den * c.denominator // math.gcd(den, c.denominator)
    cs = [0] * (n + 1)
    for e, c in f._d.items():
        cs[e[i]] = int(c * den)
    from _sagebrush_lib import poly
    _, fs = poly.factor(cs)
    out = []
    for g, m in fs:
        h = {}
        for k, v in enumerate(g):
            if v:
                e = [0] * R._n
                e[i] = k
                h[tuple(e)] = _F(v)
        out += [MPolynomial(R, h)] * m
    return out


def _factor_ff(f):
    """Factor by mixed-radix substitution and exact division back in R."""
    R = f._ring
    K, dom = R._base, R._dom
    if f.is_constant():
        return MPolyFactorization([], dom._out(next(iter(f._d.values()))), R)
    algebraic = type(K).__name__ in _ALGEBRAIC
    if not (algebraic or dom.p or dom._ext()):
        raise NotImplementedError("Cannot split polynomials over %s. Choose a finite field as the coefficient ring." % K)
    minima = [min(e[i] for e in f._d) for i in range(R._n)]
    items = [(R.gen(i), m) for i, m in enumerate(minima) if m]
    g = f._new({tuple(x - m for x, m in zip(e, minima)): c for e, c in f._d.items()})
    axes = [i for i in range(R._n) if _deg(g, i)]
    if len(axes) == 1:
        factors = g.univariate_polynomial().factor()
        items.extend((R(h), int(e)) for h, e in factors)
        unit = factors.unit()
    elif not axes:
        unit = dom._out(g._leading()[1])
    elif algebraic and any(sum(e[i] for e in g._d) == 1 and
                           any(e[i] and sum(e) == 1 for e in g._d) for i in axes):
        # A unit leading coefficient in a variable of degree one.
        unit = dom._out(g._leading()[1])
        items.append((_monic(g), 1))
    else:
        if algebraic:
            axes.reverse()
        elif dom.p and f.is_homogeneous():
            if len(axes) == 2 and minima[axes[0]] <= minima[axes[-1]]:
                axes.reverse()
            elif len(axes) == 3:
                # Dehomogenize at the last available pure power.
                for i in reversed(axes):
                    if _deg(g, i) == g.degree():
                        axes.remove(i)
                        axes.insert(0, i)
                        break
        if len(axes) == 2 and g.is_homogeneous():
            lo, hi = axes
            from _sage_poly import _admit_terms
            _admit_terms(_deg(g, hi) + 1, "Dehomogenizing a polynomial")
            coeffs = {e[hi]: dom._out(c) for e, c in g._d.items()}
            factors = K["t"](coeffs).factor()
            unit = factors.unit()
            for h, m in factors:
                terms = {}
                for i, c in enumerate(h.list()):
                    if not c:
                        continue
                    e = [0] * R._n
                    e[hi], e[lo] = i, h.degree() - i
                    terms[tuple(e)] = dom._conv(c)
                items.append((g._new(terms), int(m)))
        elif algebraic:
            # Check for an exact product in disjoint variables.
            for i in axes:
                row = g._new({e: c for e, c in g._d.items() if not e[i]})
                index, pivot = row._leading()
                col = {}
                for e, c in g._d.items():
                    if e[:i] == index[:i] and e[i+1:] == index[i+1:]:
                        key = tuple(k if j == i else 0 for j, k in enumerate(e))
                        col[key] = dom._conv(dom._out(c) / dom._out(pivot))
                if len(row._d) * len(col) != len(g._d):
                    continue
                side = g._new(col)
                if row * side == g:
                    left, right = row.factor(), side.factor()
                    items.extend(left)
                    items.extend(right)
                    unit = left.unit() * right.unit()
                    break
            else:
                raise NotImplementedError("Cannot split this multivariate polynomial over %s. Use a number field containing its coefficients." % K)
        else:
            extra, unit = _split_prime(g, axes) or _split_finite(g, axes)
            # In a comparison cycle the starting order affects the result.
            if items:
                extra.sort(key=lambda t: tuple(_deg(t[0], i) for i in reversed(axes)), reverse=True)
            items = extra + items
    items.sort(key=lambda t: (t[0].degree(), t[1], t[0]))
    return MPolyFactorization(items, R(unit), R)


def _split_prime(g, axes):
    """The factors over a prime field from the engine, or None where it can't pack or split g."""
    R = g._ring
    if R._engine != "p":
        return None
    try:
        parts = _mp("factor", g._bytes())
    except ValueError as e:
        if "not in the engine" in str(e) or "too large to pack" in str(e):
            return None
        raise
    dom = R._dom

    def place(e):
        return tuple(e[i] for i in reversed(axes))

    # Each factor is monic at its last term in the order of the substitution, and so the unit is g's coefficient there.
    found = []
    for i in range(1, len(parts), 2):
        h = _from_bytes(R, parts[i])
        inverse = dom._inv(h._d[max(h._d, key=place)])
        found.append((h._new({e: dom._mul(c, inverse) for e, c in h._d.items()}), int(parts[i + 1])))
    found.sort(key=lambda t: sorted(map(place, t[0]._d), reverse=True))
    return found, dom._out(g._d[max(g._d, key=place)])


def _split_finite(g, axes):
    """A divisor's degree in each variable cannot exceed that of g."""
    import _capacity
    import _memguard
    import _sage_ffsub as work
    R = g._ring
    K, dom = R._base, R._dom
    budget = [work.WORK]
    def exhausted():
        return NotImplementedError("Factoring this polynomial exceeds the finite field work budget. Try fewer variables or a lower degree.")
    weights = []
    size = 1
    for i in axes:
        weights.append(size)
        size *= _deg(g, i) + 1
        need = size * (64 + 8 * R._n)
        allowance = _capacity.heap_figure() // 4
        if need > allowance:
            raise _memguard.memory_guard("Factoring a multivariate polynomial", need, allowance, "one substitution")

    def encode(e):
        return sum(e[i] * w for i, w in zip(axes, weights))

    positions = list(zip(axes, weights))[::-1]

    def exponent(k):
        e = [0] * R._n
        for i, w in positions:
            e[i], k = divmod(k, w)
        return tuple(e)

    def decode(p):
        return g._new({exponent(k): dom._conv(v) for k, v in enumerate(p.list()) if v})

    n = max(map(encode, g._d))
    work.charge(budget, work.factor_cost(n, K), exhausted)
    coeffs = [0] * (n + 1)
    for e, c in g._d.items():
        coeffs[encode(e)] = dom._out(c)
    U = K["t"]
    factors = U(coeffs).factor()
    remaining = list(factors)
    unit = factors.unit()
    found = {}

    def choices(count):
        # Bounded compositions, in nondecreasing total multiplicity.
        stack = [(0, count, ())]
        while stack:
            i, left, used = stack.pop()
            if not left:
                yield used
            elif i < len(remaining):
                work.charge(budget, len(remaining), exhausted)
                for m in range(min(remaining[i][1], left) + 1):
                    stack.append((i + 1, left - m, used + (m,)))

    def divisor():
        low, high = min(g._d, key=encode), max(g._d, key=encode)
        def divides(k, e):
            return all(a <= b for a, b in zip(exponent(k), e))
        # Either a divisor or its complement uses at most half the factors.
        for count in range(1, sum(m for h, m in remaining) // 2 + 1):
            for choice in choices(count):
                work.charge(budget, n * n * work.m(K), exhausted)
                powers = [(h, j) for (h, m), j in zip(remaining, choice) if j]
                if not divides(sum(h.degree() * j for h, j in powers), high):
                    continue
                if not divides(sum(h.valuation() * j for h, j in powers), low):
                    continue
                product = U(1)
                for h, j in powers:
                    product *= h ** j
                h = decode(product)
                q = _exact_div_or_none(g, h)
                if q is not None:
                    return h, q, choice
        return None

    while remaining:
        result = divisor()
        if result is None:
            h = g * R(unit ** -1)
            found[h] = found.get(h, 0) + 1
            break
        h, g, choice = result
        found[h] = found.get(h, 0) + 1
        for i in reversed(range(len(choice))):
            p, m = remaining[i]
            if choice[i] == m:
                remaining.pop(i)
            else:
                remaining[i] = p, m - choice[i]
    return list(found.items()), unit


# ------------------------------------------------------------------ fractions

class _FractionField:
    """The fraction field of a multivariate polynomial ring."""

    def __init__(self, R):
        self._R = R

    def __repr__(self):
        return "Fraction Field of %r" % (self._R,)

    def __contains__(self, x):
        """Whether x equals an element of this field.

        EXAMPLES::

            sage: R.<x,y> = GF(7)[]; F = R.fraction_field()
            sage: x/y in F, 3 in F, QQ['x'].gen() in F, 1/ZZ['x,y'].gen() in F
            (True, True, False, True)
        """
        return _fraction_member(self, x)

    def __eq__(self, o):
        return isinstance(o, _FractionField) and o._R == self._R

    def __hash__(self):
        return hash(("Frac", self._R))

    def __getitem__(self, names):
        """The polynomial ring over this ring, and with double brackets the power series ring.

        EXAMPLES::

            sage: Frac(QQ['a,b'])[['y']]
            Power Series Ring in y over Fraction Field of Multivariate Polynomial Ring in a, b over Rational Field
        """
        import _sage_poly
        return _sage_poly._bracket_ring(self, names)

    def is_field(self, proof=True):
        return True

    def ngens(self):
        """Number of generators.

        EXAMPLES::

            sage: Frac(QQ['x,y']).ngens()
            2
        """
        return self._R.ngens()

    def characteristic(self):
        """Characteristic of the coefficient ring.

        EXAMPLES::

            sage: Frac(QQ['x,y']).characteristic()
            0
        """
        return self._R.characteristic()

    def __call__(self, num, den=None):
        """The fraction num/den.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.fraction_field()(x, x*y)
            1/y
            sage: R.fraction_field()(1/QQ['y,z'].gen()), R.fraction_field()(1/QQ['p,q'].gen())
            (1/y, 1/x)
        """
        R = self._R
        if den is not None and (_is_fraction(num) or _is_fraction(den)):
            return self(num) / self(den)
        named = False
        if type(num) is str and den is None:
            if "%" in num or "//" in num:
                # (x//2 and x%2 are the polynomials' where the string is one: x/2 is none over ZZ)
                import re
                read = lambda *F: self(_eval_string(R, num, F=F[0] if F else None))
                try:
                    f = read()
                except TypeError:
                    f = None
                if f is not None and not (R._base is _sa().ZZ and "/" in num.replace("//", "")):
                    return f
                if re.search(r"\d[eE]|\.", num) is None:
                    try:
                        return read(self)
                    except TypeError:
                        pass
                if f is not None:
                    return f
                raise TypeError("unable to convert %r into %r" % (num, self))
            return _eval_string(R, num, F=self)
        if den is None and _is_fraction(num):
            # (converted from another field: 1/(5*x) has no image over GF(5))
            if num.parent() == self and isinstance(num, MFraction):
                return num
            # (by name if the two rings share one: 1/y of Frac(QQ['y, z']) is not 1/x in Frac(QQ['x, y']))
            named = isinstance(num, MFraction)
            from _sage_frac import _number_in
            c = _number_in(num)
            num, den = (num.numerator(), num.denominator()) if c is None else (c, None)  # (1.5*y/y of RR['z']['y'])
        # an explicit conversion, as R(f): F(x, z) is z/z for x in ZZ[x, y]
        # and F = Frac(QQ[z, x]), as in Sage (a polynomial of another ring
        # was kept with its exponents unconverted; arithmetic, x/z, converts
        # by name before it gets here)
        conv = lambda f: f if isinstance(f, MPolynomial) and f._ring is R else R(f)
        if named and (num._ring.characteristic() == R.characteristic() or num._ring._base is _sa().ZZ) and set(num._ring._names) & set(R._names):
            conv = lambda f: _map_vars(f, R)
        if R._base is _sa().ZZ:
            # (rational coefficients: their denominators are cleared)
            m = 1
            for f in (num, den):
                if isinstance(f, _F):
                    m = math.lcm(m, _F(f).denominator)
                elif f is not None and not isinstance(f, (int, str, dict, tuple, list)) and (
                        isinstance(f, MPolynomial) and f._ring._base is _sa().QQ or getattr(_univariate_ring(f), "_base", None) is _sa().QQ):
                    m = math.lcm(m, *(_F(c).denominator for c in (f.coefficients() if isinstance(f, MPolynomial) else f.list())))
            if m != 1:
                num, den = num * m, m if den is None else den * m
        num = conv(num)
        den = R.one() if den is None else conv(den)
        try:
            return MFraction(num, den)
        except ZeroDivisionError:
            if den._d and not R.is_integral_domain():
                raise TypeError("self must be an integral domain")
            raise

    def ring(self):
        """The polynomial ring.

        EXAMPLES::

            sage: QQ['x,y'].fraction_field().ring()
            Multivariate Polynomial Ring in x, y over Rational Field
        """
        return self._R

    def base_ring(self):
        """The base ring.

        EXAMPLES::

            sage: QQ['x,y'].fraction_field().base_ring()
            Rational Field
        """
        return self._R._base

    def gens(self):
        """The variables.

        EXAMPLES::

            sage: QQ['x,y'].fraction_field().gens()
            (x, y)
        """
        return tuple(self(g) for g in self._R.gens())

    def gen(self, i=0):
        """The i-th variable.

        EXAMPLES::

            sage: F = QQ['x,y'].fraction_field(); F.gen(0), F.gen(1), 1/F.gen(1)
            (x, y, 1/y)
        """
        return self(self._R.gen(i))


def _quotient(a, b):
    """a / b for the values of a numerator and a denominator: exact for
    integers and rationals, else by the two values' own division (1/2 at
    RR(2) is in RR)."""
    if isinstance(b, MPolynomial) and b.is_constant() and isinstance(a, MPolynomial):
        return a / b.constant_coefficient()
    if type(a).__name__ == "_TowerPolynomial" and _over_symbols(a) and type(b).__name__ not in ("FractionFieldElement", "MFraction"):
        # (a value keeps its denominator, as Sage: t/2 in the fractions over SR[t], where the operation t/2 gives 1/2*t)
        return a.parent().fraction_field()(a, b)
    if not (isinstance(a, (int, _F)) and isinstance(b, (int, _F))):
        return a / b
    return _sa().QQ(_F(a) / _F(b))


def _over_symbols(o):
    """Whether o is in SR[x] or its fraction field."""
    p = o._num if type(o).__name__ == "FractionFieldElement" else o
    return type(p).__name__ == "_TowerPolynomial" and p.parent()._symbolic


class MFraction:
    """A quotient of multivariate polynomials, unreduced over SR.

    EXAMPLES::

        sage: R.<x0,x1,x2> = QQ[]
        sage: h = (x0 + x1 - 2*x1*x2) / (x1 + x2); h
        (-2*x1*x2 + x0 + x1)/(x1 + x2)
        sage: h(1, 2, 3)
        -9/5

    Over a real or complex field nothing is cancelled, as in Sage::

        sage: x, y = RR['x,y'].gens(); (x/3 + y)/(x/7 + 1), (x*y)/(2*x), (x^2 - y^2)/(x - y)
        ((0.333333333333333*x + y)/(0.142857142857143*x + 1.00000000000000), x*y/(2.00000000000000*x), (x^2 - y^2)/(x - y))
        sage: q = y/(2*x); q + 1/x, q - q + x, (q*x).parent() == q.parent()
        ((x*y + 2.00000000000000*x)/(2.00000000000000*x^2), x, True)
    """

    __slots__ = ("_num", "_den")

    def __init__(self, num, den, reduce=True):
        if not den._d:
            raise ZeroDivisionError("fraction field element division by zero")
        if num._ring is not den._ring:
            num, den = num._common(den)
        if reduce:
            # (Sage's normal form, in _sage_frac_more: loaded on first use)
            import _sage_frac_more
            num, den = _sage_frac_more.mfraction_reduce(num, den)
        self._num, self._den = num, den

    def numerator(self):
        """The numerator.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x/y).numerator()
            x
        """
        return self._num

    def denominator(self):
        """The denominator.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x/y).denominator()
            y
        """
        return self._den

    __float__, __int__, __complex__ = _parents._constant_float, _parents._constant_int, _parents._constant_complex

    def parent(self):
        """The fraction field.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x/y).parent()
            Fraction Field of Multivariate Polynomial Ring in x, y over Rational Field
        """
        return _FractionField(self._num._ring)

    def __bool__(self):
        return bool(self._num)

    def __repr__(self):
        if self._den == 1 or not self._num._d:
            return repr(self._num)
        # as Sage: parentheses unless atomic (a numerator without + or -,
        # a denominator without + - * /)
        n, d = repr(self._num), repr(self._den)
        if "+" in n or "-" in n:
            n = "(" + n + ")"
        if any(c in d for c in "+-*/"):
            d = "(" + d + ")"
        return n + "/" + d

    def _latex_(self):
        """LaTeX, as Sage writes it: \\frac{numerator}{denominator}.

        EXAMPLES::

            sage: R.<u,v> = QQ[]; latex(u^10/v^15), latex((u + 1)/(u*v^10)), latex(-u/v)
            (\\frac{u^{10}}{v^{15}}, \\frac{u + 1}{u v^{10}}, \\frac{-u}{v})
        """
        from _sage_expr import latex
        if self._den == 1 or not self._num._d:
            return str(latex(self._num))
        return "\\frac{%s}{%s}" % (latex(self._num), latex(self._den))

    def _pair(self, o, op, reflected=False):
        """self and o as fractions over their common ring, for the operator
        op; None if o is nothing a fraction meets.

        EXAMPLES::

            sage: R.<x,y> = ZZ[]; f = x/(y + 2); u = GF(7)['x,y'].gen(); q = QQ['x'].gen()
            sage: f + 1/2, (f + u).parent(), (f/(q + 1)).parent().base_ring()
            ((2*x + y + 2)/(2*y + 4), Fraction Field of Multivariate Polynomial Ring in x, y over Finite Field of size 7, Rational Field)
            sage: S = QQ['x,y']; S.gen(0)/S.gen(1) + u
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand parent(s) for +: 'Fraction Field of Multivariate Polynomial Ring in x, y over Rational Field' and 'Multivariate Polynomial Ring in x, y over Finite Field of size 7'
        """
        t = None
        if op in _ARITHMETIC and type(o).__name__ == "Expression":
            t = _symbolic(self, o)
        elif isinstance(o, MPolynomial) and _nested(o._ring._base):
            t = _over_base(o, self)  # (a coefficient of o)
            t = t and (t[1], t[0])
        if t is None:
            try:
                t = _fraction_operands(self, o, op == "==")
            except TypeError:
                t = _met(self, o, op, reflected)
                if t is None:
                    raise
        if t and t[0] is not self and _twice(t[0]) or not t and (t is False or reflected or type(o) is MFraction or op == "=="):
            t = _met(self, o, op, reflected) or t
        if t is False and op != "==":
            P, Q = "%s" % (self.parent(),), _parent_text(o)
            if reflected:
                P, Q = Q, P
            raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, P, Q))
        return t

    def __add__(self, o):
        t = self._pair(o, "+")
        if t is None:
            return NotImplemented
        a, b = t
        if not isinstance(a, MFraction):
            return a + b
        if not (a._num._d and b._num._d):
            return a if a._num._d else b
        return MFraction(a._num * b._den + b._num * a._den, a._den * b._den)

    def __radd__(self, o):
        t = self._pair(o, "+", True)
        return NotImplemented if t is None else t[1] + t[0]

    def __neg__(self):
        return MFraction(-self._num, self._den, False)

    def __sub__(self, o):
        t = self._pair(o, "-")
        return NotImplemented if t is None else t[0] + (-t[1])

    def __rsub__(self, o):
        t = self._pair(o, "-", True)
        return NotImplemented if t is None else t[1] + (-t[0])

    def __mul__(self, o):
        t = self._pair(o, "*")
        if t is None:
            return NotImplemented
        a, b = t
        if not isinstance(a, MFraction):
            return a * b
        if not a or not b:
            return a.parent()(0)
        return MFraction(a._num * b._num, a._den * b._den)

    def __rmul__(self, o):
        t = self._pair(o, "*", True)
        return NotImplemented if t is None else t[1] * t[0]

    def __truediv__(self, o):
        t = self._pair(o, "/")
        if t is None:
            return NotImplemented
        a, b = t
        if not isinstance(a, MFraction):
            return a / b
        if not a and b:
            return a.parent()(0)
        return MFraction(a._num * b._den, a._den * b._num)

    def __rtruediv__(self, o):
        t = self._pair(o, "/", True)
        return NotImplemented if t is None else t[1] / t[0]

    def inverse(self):
        """1 over the fraction.

        EXAMPLES::

            sage: x, y = QQ['x,y'].gens(); (x/y).inverse(), (x/y).is_unit(), (x/y - x/y).is_unit()
            (y/x, True, False)
        """
        return self ** -1

    def __invert__(self):
        """
        EXAMPLES::

            sage: R.<x,y> = QQ[]; ~(x/y), ~(2*x/y)
            (y/x, y/(2*x))
        """
        return self ** -1

    def is_unit(self):
        """Whether it has an inverse: unless it is 0."""
        return bool(self._num)

    def __floordiv__(self, o):
        if isinstance(o, MPolynomial):
            t = self._pair(o, "//")
            if t and not isinstance(t[0], MFraction):
                return t[0] // t[1]  # (in QQ(s, x, y)[z])
        return self / o  # (in a field, as Sage)

    def __pos__(self):
        return self

    __rfloordiv__ = __rtruediv__

    def nth_root(self, n):
        """The n-th root, that of the numerator over that of the denominator.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (4*x^2/(y - 1)^2).nth_root(2), (x^3/y^6)^(2/3)
            (2*x/(-y + 1), x^2/y^4)
        """
        import _sage_nthroot
        return _sage_nthroot.fraction_root(self, n)

    def __pow__(self, n):
        """The power; an exponent that is a constant polynomial or fraction over GF(p) is read as the integer nearest
        to 0 with that residue.

        EXAMPLES::

            sage: R = GF(5)['x,y']; f = R.gen(0)/1; f^R(-1), f^R(2), (1/R.gen(0))^R(4), f^GF(5)(-1)
            (1/x, x^2, x, x^4)
        """
        if n is None or isinstance(n, (str, bytes)):
            raise TypeError("%r is neither an integer nor a rational" % (n,))
        S = n._num._ring if isinstance(n, MFraction) else n._ring if isinstance(n, MPolynomial) else None
        n, k = _exponent(self._num._ring, n)
        if S is not None and getattr(S._base, "_is_gf", False) and _ring_kind(S._base) == "mod":
            p = int(S.characteristic())
            n = n - p if p > 2 and 2 * n > p else n
        if k != 1:
            import _sage_nthroot
            return _sage_nthroot._fraction_root(self, k) ** n
        if n < 0:
            if not self._num:
                raise ZeroDivisionError("fraction field element division by zero")
            return MFraction(self._den ** (-n), self._num ** (-n), False)
        return MFraction(self._num ** n, self._den ** n, False)

    def __eq__(self, o):
        if _over_symbols(o):
            return _frac_more()._symbolic_compared(self, o)
        if type(o).__name__ == "ComplexDoubleElement" and _nested(self._num._ring._base):
            return _equals_double(self, o)
        if type(o).__name__ == "FractionFieldElement" and type(o._num).__name__ == "_TowerPolynomial":
            return o.__eq__(self)  # (not o == self: without a common ring that asks here again)
        if type(o).__name__ == "_TowerPolynomial" and o.parent()._inner != self._num.parent():
            return o == self
        r = _relation(self, o, "==")
        if r is not None:
            return r
        try:
            t = self._pair(o, "==")
        except (TypeError, NotImplementedError) as e:
            if not _nested(self._num._ring._base) or isinstance(e, NotImplementedError) and _number_parent(o) is None:
                raise
            # (3 over QQ[s] beside a number that has no ring with the coefficients)
            c = _number_of(self) if _names_meet(o, self) else None
            return c is not None and bool(c == o)
        if t is None:
            return NotImplemented
        if not t:
            if type(o) is MFraction and _nested(o._num._ring._base) and not _nested(self._num._ring._base):
                return o.__eq__(self)  # (as from the other side)
            # (a number that has no ring with the coefficients; a constant of a ring whose variables have no order with this one's is no equal)
            c = _number_of(self) if _nested(self._num._ring._base) and _number_parent(o) is not None and _names_meet(o, self) else None
            return c is not None and bool(c == o)
        a, b = t
        if not isinstance(a, MFraction):
            return a == b
        return a._num * b._den == b._num * a._den

    def __ne__(self, o):
        if _over_symbols(o):
            return _frac_more()._symbolic_compared(self, o, ne=True)
        r = _relation(self, o, "!=")
        if r is not None:
            return r
        r = self.__eq__(o)
        return r if r is NotImplemented else not r

    def __lt__(self, o):
        r = _relation(self, o, "<")
        if r is not None:
            return r
        t = self._pair(o, "<")
        return NotImplemented if t is None else _ordered(t[0], "<", t[1])

    def __le__(self, o):
        r = _relation(self, o, "<=")
        if r is not None:
            return r
        t = self._pair(o, "<=")
        return NotImplemented if t is None else _ordered(t[0], "<=", t[1])

    def __gt__(self, o):
        r = _relation(self, o, ">")
        if r is not None:
            return r
        t = self._pair(o, ">")
        return NotImplemented if t is None else _ordered(t[0], ">", t[1])

    def __ge__(self, o):
        r = _relation(self, o, ">=")
        if r is not None:
            return r
        t = self._pair(o, ">=")
        return NotImplemented if t is None else _ordered(t[0], ">=", t[1])

    def __hash__(self):
        # (in _sage_frac_more, loaded on first use: not at Sage's start)
        import _sage_frac_more
        return _sage_frac_more.mfraction_hash(self)

    def __call__(self, *args, **kwds):
        """Evaluate (or substitute).

        EXAMPLES::

            sage: R.<x,y> = QQ[]; ((x + 1)/y)(1, 4), ((x + 1)/y)(y=2)
            (1/2, 1/2*x + 1/2)
        """
        a, b = self._num(*args, **kwds), self._den(*args, **kwds)
        return _quotient(a, b)

    def subs(self, *args, **kwds):
        """Substitute values for some variables.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x/y).subs(x=y^2)
            y
        """
        return _quotient(self._num.subs(*args, **kwds), self._den.subs(*args, **kwds))

    def derivative(self, v):
        """The derivative in a variable.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (1/x).derivative(x)
            (-1)/x^2
            sage: F = R.fraction_field(); (1/F(x*y)).derivative(F(x))
            (-1)/(x^2*y)
        """
        if isinstance(v, MFraction) and v._den == 1:
            v = v._num
        n, d = self._num, self._den
        if not n:
            return self.parent()(0)
        return MFraction(n.derivative(v) * d - n * d.derivative(v), d * d)

    diff = derivative

    # ---- as elements of a field that is built on a ring with gcds
    def _common(self, o):
        t = _fraction_operands(self, o)
        if not t:
            raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (self.parent(), _parent_text(o)))
        return t

    def gcd(self, other):
        """The greatest common divisor of the numerators over the least common multiple of the
        denominators.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x/y).gcd(1/y), x.gcd(1/(2*y)), (x/y).gcd(R(0))
            (1/y, 1/(2*y), x/y)
        """
        a, b = self._common(other)
        # (not lcm(), which is monic: the product of the gcd and the lcm is self*other)
        return MFraction(a._num.gcd(b._num), _exact_div(a._den * b._den, a._den.gcd(b._den)))

    def lcm(self, other):
        """The least common multiple of the numerators over the greatest common divisor of the
        denominators.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x/y).lcm(1/y), x.lcm(1/y), (1/y).lcm(3)
            (x/y, x, 3)
        """
        a, b = self._common(other)
        if not a._num._d or not b._num._d:
            return MFraction(a._num._ring.zero(), a._num._ring.one(), False)
        return MFraction(_exact_div(a._num * b._num, a._num.gcd(b._num)), a._den.gcd(b._den))

    def quo_rem(self, other):
        """(self/other, 0): the division in a field.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; x.quo_rem(1/y), (x/y).quo_rem(x)
            ((x*y, 0), (1/y, 0))
        """
        a, b = self._common(other)
        q = a / b
        return q, MFraction(q._num._ring.zero(), q._num._ring.one(), False)

    def divides(self, other):
        """Whether self divides other: always, unless only self is 0.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; (x/y).divides(1/y), R(0).divides(1/y)
            (True, False)
        """
        a, b = self._common(other)
        return bool(a._num._d) or not b._num._d


# ------------------------------------------------------------------ Groebner bases

def _monic(f):
    return _normalize_unit(f) if f._ring._base is not _sa().ZZ else f


def _lift(f, gens, remainder=False):
    """Buchberger with a change-of-generators matrix. Every row represents
    its basis element as a linear combination of the input generators.
    Apply the same S-pair, division and scaling operations to both.
    """
    R = f._ring
    import _limits
    remaining = _limits.finalize()["poly.work"]

    def charge():
        nonlocal remaining
        if remaining < 1:
            raise NotImplementedError("polynomial ideal reduction exceeds poly.work")
        remaining -= 1

    def divide(h, divisors):
        return _divide(h, divisors, charge=charge)

    zz = R._base is _sa().ZZ
    # Exact division by a single generator needs no normalization.
    if zz and not remainder and len(gens) == 1 and gens[0]:
        qs, rem = divide(f, gens)
        if rem:
            raise ValueError("polynomial is not in the ideal")
        return PolynomialSequence(R, qs)
    basis, rows, pairs = [], [], []
    zero = R.zero()

    def combine(row, multipliers):
        # Sparse rows keep a large generating set from requiring a dense
        # square matrix, even for the initial identity transformation.
        for q, source in zip(multipliers, rows):
            if q:
                for i, c in source.items():
                    row[i] = row.get(i, zero) + q*c
        return {i: c for i, c in row.items() if c}

    def insert(h, row):
        qs, r = divide(h, basis)
        if not r:
            return
        row = combine(row, (-q for q in qs))
        e, c = r._leading()
        # Over ZZ normalize only the sign. Dividing out the content
        # would change the ideal.
        scale = R(1 if c > 0 else -1) if zz else R(R._dom._out(R._dom._inv(c)))
        for j, g in enumerate(basis):
            m = g._leading()[0]
            charge()
            if not _is_coprime(m, e) or (zz and abs(c) > 1 and g._leading()[1] > 1):
                pairs.append((_lcm_e(m, e), j, len(basis)))
        basis.append(r * scale)
        rows.append({i: a * scale for i, a in row.items()})

    # Smaller leading terms first make linear substitutions before
    # reducing higher-degree generators. Prefer the last duplicate.
    indices = [i for i in reversed(range(len(gens))) if gens[i]]
    for i in sorted(indices, key=lambda i: R._key(gens[i]._leading()[0])):
        insert(gens[i], {i: R.one()})
    while pairs and not any(g.is_one() for g in basis):
        k = min(range(len(pairs)), key=lambda k: R._key(pairs[k][0]))
        charge()
        lcm, i, j = pairs.pop(k)
        u, v = [f._mono(tuple(a - b for a, b in zip(lcm, basis[t]._leading()[0]))) for t in (i, j)]
        factors = [(1, -1)]
        if zz:
            # The S-polynomial cancels the leading terms at their
            # coefficient lcm. A gcd pair supplies a strong divisor at
            # the same monomial even for relatively prime monomials.
            a, b = int(basis[i]._leading()[1]), int(basis[j]._leading()[1])
            d, s, t = _sa().xgcd(a, b)
            factors = [(b // d, -a // d)]
            if d < min(a, b):
                factors.append((s, t))
                charge()
        for left, right in factors:
            p, q = u*left, v*right
            h = p*basis[i] + q*basis[j]
            if h:
                row = {k: p*c for k, c in rows[i].items()}
                for k, c in rows[j].items():
                    row[k] = row.get(k, zero) + q*c
                insert(h, row)

    # Interreduce in ascending leading order, including the tails.
    order = sorted(range(len(basis)), key=lambda i: R._key(basis[i]._leading()[0]))
    if zz:
        order.sort(key=lambda i: (R._key(basis[i]._leading()[0]), basis[i]._leading()[1]))
    old_basis, old_rows = basis, rows
    basis, rows = [], []
    for i in order:
        qs, r = divide(old_basis[i], basis)
        if r:
            rows.append(combine(old_rows[i], (-q for q in qs)))
            basis.append(r)
    if zz:
        # Try the smallest coefficient first, including gcd pairs.
        order = sorted(range(len(basis)), key=lambda i: basis[i]._leading()[1])
        basis, rows = [basis[i] for i in order], [rows[i] for i in order]
    qs, rem = _divide(f, basis, charge=charge, balanced=zz and remainder)
    if remainder:
        return rem
    if rem:
        raise ValueError("polynomial is not in the ideal")
    row = combine({}, qs)
    return PolynomialSequence(R, [row.get(i, zero) for i in range(len(gens))])


def _spoly(f, g):
    R = f._ring
    dom = R._dom
    (ef, cf), (eg, cg) = f._leading(), g._leading()
    l = tuple(max(a, b) for a, b in zip(ef, eg))
    mf = tuple(a - b for a, b in zip(l, ef))
    mg = tuple(a - b for a, b in zip(l, eg))
    d = {}
    icf, icg = dom._inv(cf), dom._inv(cg)
    for e, c in f._d.items():
        t = tuple(a + b for a, b in zip(e, mf))
        d[t] = dom._mul(c, icf)
    for e, c in g._d.items():
        t = tuple(a + b for a, b in zip(e, mg))
        v = dom._sub(d.get(t, dom.zero), dom._mul(c, icg))
        d[t] = v
    return MPolynomial(R, d)


def _lcm_e(a, b):
    return tuple(max(x, y) for x, y in zip(a, b))


def _divides_e(a, b):
    return all(x <= y for x, y in zip(a, b))


def _int_primitive(d):
    """A dict of integer coefficients divided by its content, with a
    positive leading coefficient left to the caller."""
    g = 0
    for c in d.values():
        g = math.gcd(g, c)
        if g == 1:
            return d
    if g > 1:
        return {e: c // g for e, c in d.items()}
    return d


def _int_reduce(f, G, lead, flat):
    """The fraction-free normal form of the integer dict f by the integer
    dicts G (leading terms lead): primitive, up to a rational factor."""
    import heapq
    neg = lambda e: tuple(-x for x in flat(e))
    p = dict(f)
    heap = [(neg(e), e) for e in p]
    heapq.heapify(heap)
    r = {}
    steps = 0
    while heap:
        _, e = heapq.heappop(heap)
        c = p.get(e)
        if c is None:
            continue
        for j, (le, lc) in enumerate(lead):
            if all(x >= y for x, y in zip(e, le)):
                m = tuple(x - y for x, y in zip(e, le))
                gg = math.gcd(lc, c)
                a, b = lc // gg, c // gg
                if a != 1:
                    if a == -1:
                        p = {t: -v for t, v in p.items()}
                        r = {t: -v for t, v in r.items()}
                    else:
                        p = {t: a * v for t, v in p.items()}
                        r = {t: a * v for t, v in r.items()}
                for ge, gc in G[j].items():
                    t = tuple(x + y for x, y in zip(ge, m))
                    old = p.get(t)
                    v = (old or 0) - b * gc
                    if v:
                        if old is None:
                            heapq.heappush(heap, (neg(t), t))
                        p[t] = v
                    elif old is not None:
                        del p[t]
                steps += 1
                if steps % 16 == 0:
                    # keep the coefficients small
                    g = 0
                    for v in p.values():
                        g = math.gcd(g, v)
                    for v in r.values():
                        g = math.gcd(g, v)
                    if g > 1:
                        p = {t: v // g for t, v in p.items()}
                        r = {t: v // g for t, v in r.items()}
                break
        else:
            r[e] = c
            del p[e]
    return _int_primitive(r)


def _groebner_int(F, R):
    """Buchberger over QQ with integer (fraction-free) polynomials."""
    key = R._key
    flat = R._flat
    G, lead, sugar = [], [], []
    P = []

    def lt(d):
        e = max(d, key=key)
        return e, d[e]

    def update(h, sh):
        nonlocal P
        eh, ch = lt(h)
        if ch < 0:
            h = {t: -v for t, v in h.items()}
            ch = -ch
        lms = [l[0] for l in lead]
        C = list(range(len(G)))
        D = []
        while C:
            i = C.pop(0)
            li = _lcm_e(lms[i], eh)
            if _is_coprime(lms[i], eh) or not any(_divides_e(_lcm_e(lms[j], eh), li) for j in C + D):
                D.append(i)
        k = len(G)
        newp = []
        for i in D:
            if _is_coprime(lms[i], eh):
                continue
            l = _lcm_e(lms[i], eh)
            newp.append((max(sugar[i] + sum(l) - sum(lms[i]), sh + sum(l) - sum(eh)), l, i, k))
        P = [t for t in P if not (_divides_e(eh, t[1]) and _lcm_e(lms[t[2]], eh) != t[1] and _lcm_e(lms[t[3]], eh) != t[1])] + newp
        G.append(h)
        lead.append((eh, ch))
        sugar.append(sh)

    for f in F:
        if not f._d:
            continue
        den = 1
        for c in f._d.values():
            den = den * c.denominator // math.gcd(den, c.denominator)
        d = _int_primitive({e: int(c * den) for e, c in f._d.items()})
        r = _int_reduce(d, G, lead, flat) if G else d
        if r:
            update(r, max(sum(e) for e in r))
    while P:
        best = min(range(len(P)), key=lambda t: (P[t][0], flat(P[t][1])))
        s_, l, i, j = P.pop(best)
        (ei, ci), (ej, cj) = lead[i], lead[j]
        g = math.gcd(ci, cj)
        a, b = cj // g, ci // g
        mi = tuple(x - y for x, y in zip(l, ei))
        mj = tuple(x - y for x, y in zip(l, ej))
        sp = {}
        for e, c in G[i].items():
            sp[tuple(x + y for x, y in zip(e, mi))] = a * c
        for e, c in G[j].items():
            t = tuple(x + y for x, y in zip(e, mj))
            v = sp.get(t, 0) - b * c
            if v:
                sp[t] = v
            elif t in sp:
                del sp[t]
        if not sp:
            continue
        r = _int_reduce(sp, G, lead, flat)
        if r:
            update(r, max(s_, max(sum(e) for e in r)))
    return _reduce_basis([MPolynomial(R, {e: _F(c) for e, c in g.items()}) for g in G], R)


def groebner_basis(F, R):
    """A reduced Groebner basis of the ideal generated by F (over a field):
    Buchberger's algorithm, normal selection strategy, the Gebauer-Moeller
    criteria to discard useless pairs.

    EXAMPLES::

        sage: from _sage_mpoly import groebner_basis  # sagebrush only
        sage: R.<x,y> = QQ[]; groebner_basis([x^2 - y, x*y - 1], R)  # sagebrush only
        [x^2 - y, x*y - 1, y^2 - x]
    """
    F = [R(f) if not isinstance(f, MPolynomial) else f for f in F]
    F = [f for f in F if f._d]
    if not F:
        return []
    if not R._order.is_global():
        return _local_basis(F, R)
    if len(F) > 1 and R._order.is_global():
        # (pairwise coprime leading monomials: a Groebner basis already, by
        # Buchberger's product criterion; only its tails are to be reduced)
        lms = [f._leading()[0] for f in F]
        used = [i for e in lms for i, k in enumerate(e) if k]
        if all(map(any, lms)) and len(used) == len(set(used)):
            return _reduce_basis(F, R)
    # over QQ the engine checks its basis exactly unless proof.polynomial()
    # is off (Sage's proof flags)
    from _sage_lang import proof
    spec = R._order._name if proof.polynomial() else R._order._name + "/noproof"
    r = _engine_try(R, "groebner", spec, *F)
    if r is not None:
        return r
    if R._dom.p is None and not R._dom.generic:
        return _groebner_int(F, R)
    key = R._key
    G = []
    P = []  # pairs (sugar, lcm, i, j)

    sugar = []

    def update(h, sh):
        # Gebauer-Moeller: of the new pairs (g_i, h) keep one per minimal
        # lcm, then drop those with coprime leading monomials (Buchberger's
        # product criterion); drop old pairs (g_i, g_j) whose lcm is a
        # multiple of lm(h) with lcm(g_i, h), lcm(g_j, h) both different
        nonlocal P
        eh = h._leading()[0]
        lms = [g._leading()[0] for g in G]
        C = list(range(len(G)))
        D = []
        while C:
            i = C.pop(0)
            li = _lcm_e(lms[i], eh)
            if _is_coprime(lms[i], eh) or not any(_divides_e(_lcm_e(lms[j], eh), li) for j in C + D):
                D.append(i)
        k = len(G)
        newp = []
        for i in D:
            if _is_coprime(lms[i], eh):
                continue
            l = _lcm_e(lms[i], eh)
            # the sugar of the S-polynomial
            s_ = max(sugar[i] + sum(l) - sum(lms[i]), sh + sum(l) - sum(eh))
            newp.append((s_, l, i, k))
        kept = []
        for t in P:
            s_, l, i, j = t
            if _divides_e(eh, l) and _lcm_e(lms[i], eh) != l and _lcm_e(lms[j], eh) != l:
                continue
            kept.append(t)
        P = kept + newp
        G.append(h)
        sugar.append(sh)

    for f in F:
        f = R(f) if not isinstance(f, MPolynomial) else f
        if not f._d:
            continue
        r = _divide(f, G, False)[1] if G else f
        if r._d:
            update(_monic(r), max(sum(e) for e in r._d))
    import heapq
    flat = R._flat
    while P:
        # the normal strategy refined by the sugar degree
        best = min(range(len(P)), key=lambda t: (P[t][0], flat(P[t][1])))
        s_, l, i, j = P.pop(best)
        sp = _spoly(G[i], G[j])
        if not sp._d:
            continue
        r = _divide(sp, G, False)[1]
        if r._d:
            update(_monic(r), max(s_, max(sum(e) for e in r._d)))
    return _reduce_basis(G, R)


def _exact_scalar(K, c):
    """The element of K (QQ, or QQ(i)) that the RR, RDF, CC or CDF element c is exactly."""
    q = lambda v: _F(v.exact_rational()) if hasattr(v, "exact_rational") else _F(float(v))
    if K is _sa().QQ:
        return q(c.real() if hasattr(c, "real") and callable(c.real) else c)
    return K(_sa().QQ(q(c.real()))) + K.gen() * _sa().QQ(q(c.imag()))


def _exact_copy(F, R):
    """(S, the polynomials F in S): S is R itself over an exact field; over RR, RDF, CC and CDF its copy over QQ,
    or over QQ(i) when a coefficient is not real, because a basis computed with rounded arithmetic decides wrongly
    which coefficients are zero."""
    sa = _sa()
    if getattr(R._base, "is_exact", lambda: True)():
        return R, F
    from _sage_matrix import _numeric_field_kind
    if not (R._base is sa.CDF or R._base is sa.RDF or _numeric_field_kind(R._base)):
        raise NotImplementedError("a standard basis in a local term order over %s is not available in sagebrush yet" % (R._base,))
    real = all(not (hasattr(c, "imag") and callable(c.imag) and c.imag()) for f in F for c in f._d.values())
    K = sa.QQ if real else sa.QuadraticField(-1, "i")
    S = MPolynomialRing(K, None, R._names, R._order._given)
    return S, [MPolynomial(S, {e: S._dom._conv(_exact_scalar(K, c)) for e, c in f._d.items()}) for f in F]


def _local_standard(F, R):
    """A minimal standard basis of the ideal the nonzero polynomials F generate in the localization of R at the
    origin (R over an exact field, in a local term order), by increasing leading monomial.

    Division in a local order need not end (x divided by x - x^2 gives x^2, x^3, ...), so the generators are made
    homogeneous with a new variable h and the basis is computed in a global order which, between monomials of one
    degree, compares their other variables by the local order.  With h = 1 that basis is a standard basis."""
    n = R._n
    if n == 0 or any(not any(f._leading()[0]) for f in F):
        return [R(1)]
    h = "h"
    while h in R._names:
        h += "h"
    # between monomials of one degree neglex is degrevlex with the variables reversed, and negdeglex is deglex
    flip = R._order._name == "neglex"
    names = (h,) + (tuple(reversed(R._names)) if flip else R._names)
    T = MPolynomialRing(R._base, None, names, "deglex" if R._order._name == "negdeglex" else "degrevlex")
    if R._order._name == "negdegrevlex":
        o = TermOrder("deglex")
        o._name = "homogenized negdegrevlex"
        o.key = o.flat = _flat_key(o._name)
        T = MPolynomialRing_(R._base, names, o)
    turn = (lambda e: tuple(reversed(e))) if flip else (lambda e: tuple(e))
    H = []
    for f in F:
        d = max(sum(e) for e in f._d)
        H.append(MPolynomial(T, {(d - sum(e),) + turn(e): c for e, c in f._d.items()}))
    G = [MPolynomial(R, {turn(e[1:]): c for e, c in g._d.items()}) for g in groebner_basis(H, T)]
    out = []
    for g in sorted(G, key=lambda g: sum(g._leading()[0])):
        if not any(_divides_e(m._leading()[0], g._leading()[0]) for m in out):
            out += _monic_principal(g)  # (x^2 + x^3 is x^2 times a unit)
    return out


def _count_standard(lms, n):
    """The number of exponents that no exponent in lms divides, None if they are infinitely many: counted in slices
    of the last variable, not listed (x^10000, y^10000 leave 10^8)."""
    for i in range(n):
        if not any(e[i] == sum(e) for e in lms):
            return None
    known = {}

    def count(L):
        # (L: exponents, none of which divides another, with a power of each variable)
        if not any(L[0]):
            return 0
        if len(L[0]) == 1:
            return L[0][0]
        if L not in known:
            total, last, seen = 0, 0, []
            for k, rest in sorted((e[-1], e[:-1]) for e in L):
                if k > last:
                    total += (k - last) * count(tuple(sorted(seen)))
                    last = k
                seen = [e for e in seen if not _divides_e(rest, e)] + [rest]
            known[L] = total
        return known[L]
    least = [e for e in set(map(tuple, lms))]
    least = [e for e in least if not any(m != e and _divides_e(m, e) for m in least)]
    return count(tuple(sorted(least))) if n else 0


def _local_normal_form(f, G, degree):
    """The remainder of f, with no term divisible by a leading monomial of the standard basis G of a zero-dimensional
    ideal whose quotient has dimension degree: it contains every monomial of that degree, and those are dropped, so
    the division ends."""
    import heapq
    R = f._ring
    dom, flat = R._dom, R._flat
    keep = lambda e: sum(e) < degree
    lead = [g._leading()[0] for g in G]
    p = {e: c for e, c in f._d.items() if keep(e)}
    heap = [(tuple(-x for x in flat(e)), e) for e in p]
    heapq.heapify(heap)
    r = {}
    while heap:
        _, e = heapq.heappop(heap)
        c = p.pop(e, None)
        if c is None:
            continue
        for le, g in zip(lead, G):
            if _divides_e(le, e):
                break
        else:
            r[e] = c
            continue
        for t, b in g._d.items():
            if t == le:
                continue
            t = tuple(x + y - z for x, y, z in zip(e, t, le))
            if not keep(t):
                continue
            old = p.get(t)
            v = dom._sub(old if old is not None else dom.zero, dom._mul(c, b))
            if v == dom.zero:
                p.pop(t, None)
            else:
                if old is None:
                    heapq.heappush(heap, (tuple(-x for x in flat(t)), t))
                p[t] = v
    return MPolynomial(R, r)


def _local_basis(F, R, standard=None):
    """The reduced standard basis of the ideal the nonzero polynomials F generate, in a local term order.  A
    generator of a principal ideal is kept (monic), except that a unit multiple of a monomial is that monomial.
    standard() is their minimal standard basis over the exact field, if the caller keeps one."""
    if not R._base.is_field():
        return _local_basis_ring(F, R)
    S, F = _exact_copy(F, R)
    if S is not R:
        QQ = _sa().QQ
        back = (lambda c: R._base(c)) if S._base is QQ else (lambda c: R._base(*[QQ(v) for v in (list(c._c) + [0, 0])[:2]]))
        return [MPolynomial(R, {e: R._dom._conv(back(S._dom._out(c))) for e, c in g._d.items()}) for g in _local_basis(F, S, standard)]
    G = _monic_principal(F[0]) if len(F) == 1 else standard() if standard is not None else _local_standard(F, R)
    if len(G) > 1:
        count = _count_standard([g._leading()[0] for g in G], R._n)
        out = []
        for g in G:
            e, c = g._leading()
            tail = MPolynomial(R, {t: b for t, b in g._d.items() if t != e})
            if count is None:
                # (the division may not end, and a basis with a reducible tail is one of many)
                if any(_divides_e(h._leading()[0], t) for t in tail._d for h in G):
                    raise NotImplementedError("the reduced standard basis of this ideal of positive dimension in the order %s is not available in sagebrush yet (dimension(), equality and membership are)" % R._order._given)
                r = tail
            else:
                r = _local_normal_form(tail, G, count)
            d = dict(r._d)
            d[e] = c
            out.append(MPolynomial(R, d))
        G = out
    elif G and len(F) > 1:
        G = _monic_principal(G[0])
    return sorted(G, key=lambda g: R._key(g._leading()[0]), reverse=True)


def _monic_principal(f):
    R = f._ring
    m = f._leading()[0]
    if all(_divides_e(m, e) for e in f._d):
        return [f._mono(m)]
    return [_monic(f)]


def _local_basis_ring(F, R):
    """The basis over a base ring that is not a field (2 is not a unit of ZZ, nor 2 + x of its localization): for one
    generator, for generators c m with m monomials, and for coprime leading monomials.  Others are refused."""
    base = R._base
    refuse = NotImplementedError("the basis of this ideal in a local term order over %s is not available in sagebrush yet" % (base,))
    zz = base is _sa().ZZ
    if not zz and type(base).__name__ != "IntegerModRing_":
        if any(not any(f._leading()[0]) and f._leading()[1] in (R._dom.one, -R._dom.one) for f in F):
            return [R(1)]
        raise refuse
    N = 0 if zz else int(base.order())
    as_int = lambda c: int(c.lift()) if hasattr(c, "lift") else int(c)
    conv = lambda c: R._dom._conv(base(c))
    unit = lambda c: math.gcd(c, N) == 1
    H = []  # (leading exponent, its coefficient, {exponent: coefficient}), coefficients as int
    for f in F:
        d = {e: as_int(c) for e, c in f._d.items()}
        m, lc = f._leading()[0], as_int(f._leading()[1])
        g = N
        for c in d.values():
            g = math.gcd(g, c)
        if all(_divides_e(m, e) for e in d) and math.gcd(lc, N) == g:
            d = {m: g}  # (a unit times g m)
        elif unit(lc):
            u = lc if zz else pow(lc, -1, N)
            d = {e: c * u if zz else c * u % N for e, c in d.items()}
        elif not zz:
            raise refuse  # (zero divisors: N/gcd(lc, N) times f has a new leading monomial)
        elif lc < 0:
            d = {e: -c for e, c in d.items()}
        H.append((m, d[m], d))
    if any(not any(m) and unit(c) for m, c, d in H):
        return [R(1)]
    out = []
    H.sort(key=lambda t: (sum(t[0]), t[1], len(t[2])))
    for m, c, d in H:
        if not (any(d == g[2] for g in out) or len(d) == 1 and any(len(g[2]) == 1 and _divides_e(g[0], m) and c % g[1] == 0 for g in out)):
            out.append((m, c, d))
    for i, (m, c, d) in enumerate(out):
        for k, b, g in out[:i]:
            if not (len(d) == len(g) == 1 and (c % b == 0 or b % c == 0) or _is_coprime(m, k) and (unit(c) or unit(b))):
                raise refuse
        if len(out) > 1 and any(_divides_e(k, e) for e in d if e != m for k, b, g in out):
            # (except by a coefficient that divides nothing: 2 + x is reduced though 1 divides x)
            if not zz or any(_divides_e(k, e) and abs(d[e]) >= b for e in d if e != m for k, b, g in out):
                raise refuse
    out.sort(key=lambda t: R._key(t[0]), reverse=True)
    return [MPolynomial(R, {e: conv(c) for e, c in d.items()}) for m, c, d in out]


def _weighted_homogeneous(F, n):
    """Whether positive weights of the n variables make every polynomial in F homogeneous."""
    # the weights orthogonal to all differences of exponents: a basis of that space by elimination
    rows = []
    for f in F:
        es = list(f._d)
        for e in es[1:]:
            v = [_F(a - b) for a, b in zip(e, es[0])]
            for p, r in rows:
                if v[p]:
                    v = [a - v[p] * b for a, b in zip(v, r)]
            p = next((i for i, a in enumerate(v) if a), None)
            if p is not None:
                v = [a / v[p] for a in v]
                rows = [(q, [a - r[p] * b for a, b in zip(r, v)]) for q, r in rows] + [(p, v)]
    pivots = dict(rows)
    free = [i for i in range(n) if i not in pivots]
    # w_i > 0 as inequalities in the free weights, each eliminated in turn (Fourier and Motzkin)
    ineq = {tuple(-pivots[i][j] if i in pivots else _F(int(i == j)) for j in free) for i in range(n)}
    for k in range(len(free)):
        up, down = [v for v in ineq if v[k] > 0], [v for v in ineq if v[k] < 0]
        ineq = {v for v in ineq if v[k] == 0}
        for u in up:
            for d in down:
                v = [a / u[k] - b / d[k] for a, b in zip(u, d)]
                m = max(map(abs, v))
                ineq.add(tuple(a / m for a in v) if m else tuple(v))
        if len(ineq) > 1000:
            return False  # (not decided)
    return not ineq


def _origin_part(F, R):
    """Generators of the polynomials that the nonzero polynomials F generate in the localization at the origin: of
    the ideal without its components that miss the origin.  R is over an exact field; None where it is not found.

    Weighted homogeneous generators have no such component (it would be a cone with its vertex at the origin); nor
    has the principal ideal of a product of polynomials that vanish there.  A factor that doesn't vanish there is a
    unit and is dropped.  If the quotient has finite dimension D, the ideal contains every monomial of degree D, and
    the powers x_i^D leave the origin alone.  A common factor is taken out, and a generator v - h without v in h is
    solved for v."""
    seen = set()
    solved = []
    F = [f for f in F if f._d]
    zero = (0,) * R._n
    T = MPolynomialRing(R._base, None, R._names, "degrevlex")
    while True:
        if any(len(f._d) == 1 and zero in f._d for f in F):
            return [R.one()]
        if _weighted_homogeneous(F, R._n):
            return solved + F
        if not solved:
            L = MPolynomialRing(R._base, None, R._names, "neglex")
            lms = [g._leading()[0] for g in _local_standard([MPolynomial(L, f._d) for f in F], L)]
            D = _count_standard(lms, R._n)
            if D is not None:
                return [R.one()] if D == 0 else F + [MPolynomial(R, {tuple(D * int(i == j) for j in range(R._n)): R._dom.one}) for i in range(R._n)]
        out = []
        for f in F:
            if len(f._d) > 1:
                keep = R.one()
                for g, e in f.factor():
                    if zero not in g._d:
                        keep = keep * g ** e
                f = keep
            out.append(f)
        if len(out) == 1 or _weighted_homogeneous(out, R._n):
            return solved + out
        d = out[0]
        for f in out[1:]:
            d = _gcd(d, f)
        if not d.is_constant():
            # (the common factor vanishes at the origin in each of its factors: it stays whole)
            part = _origin_part([_exact_div(f, d) for f in out], R)
            return None if part is None else solved + [d * f for f in part]
        G = [MPolynomial(R, g._d) for g in groebner_basis([MPolynomial(T, f._d) for f in out], T)]
        key = frozenset(frozenset(g._d.items()) for g in G)
        if key not in seen:
            seen.add(key)
            F = G
            continue
        for g in G:
            v = next((i for e in g._d if sum(e) == 1 for i in range(R._n) if e[i] and sum(1 for t in g._d if t[i]) == 1), None)
            if v is not None:
                break
        else:
            return None
        e = tuple(int(i == v) for i in range(R._n))
        h = MPolynomial(R, {t: R._dom._neg(R._dom._mul(c, R._dom._inv(g._d[e]))) for t, c in g._d.items() if t != e})
        solved.append(g)
        F = [f for f in (_replaced(f, v, h) for f in G if f is not g) if f._d]


def _replaced(f, v, h):
    """f with h for its variable number v."""
    R = f._ring
    parts = {}
    for e, c in f._d.items():
        parts.setdefault(e[v], {})[e[:v] + (0,) + e[v + 1:]] = c
    r = R.zero()
    for k in range(max(parts, default=0), -1, -1):
        r = r * h + MPolynomial(R, parts.get(k, {}))
    return r


def _is_coprime(a, b):
    return all(x == 0 or y == 0 for x, y in zip(a, b))


def _reduce_basis(G, R):
    """The reduced Groebner basis from a Groebner basis."""
    key = R._key
    G = sorted(G, key=lambda g: key(g._leading()[0]))
    minimal = []
    for g in G:
        e = g._leading()[0]
        if not any(_divides_e(h._leading()[0], e) for h in minimal):
            minimal = [h for h in minimal if not _divides_e(e, h._leading()[0])]
            minimal.append(g)
    out = []
    for k, g in enumerate(minimal):
        others = minimal[:k] + minimal[k + 1:]
        lt = g._leading()
        rest = MPolynomial(R, {e: c for e, c in g._d.items() if e != lt[0]})
        r = _divide(rest, others, False)[1] if others else rest
        d = dict(r._d)
        d[lt[0]] = lt[1]
        out.append(_monic(MPolynomial(R, d)))
    # Sage lists the basis by decreasing leading monomial
    out.sort(key=lambda g: key(g._leading()[0]), reverse=True)
    return out


# The names groebner_basis takes: the reduced basis is unique, so each gives
# the one computed here.
_GB_ALGORITHMS = frozenset((
    None, "", "libsingular", "toy", "singular", "singular:std", "singular:stdhilb", "singular:stdfglm", "singular:slimgb", "singular:groebner",
    "libsingular:std", "libsingular:slimgb", "libsingular:stdhilb", "libsingular:stdfglm", "libsingular:groebner",
    "toy:buchberger", "toy:buchberger2", "toy:d_basis", "macaulay2", "macaulay2:gb", "macaulay2:f4", "macaulay2:mgb",
    "magma", "magma:GroebnerBasis", "giac", "giac:gbasis", "msolve", "mathematica", "ginv", "ginv:TQ", "ginv:TQBlockHigh"))
def _least_cover(sets):
    """The size of a smallest set that meets every one of the sets: branch
    on the elements of a smallest set not yet met, keeping the best size."""
    best = [len(frozenset().union(*sets))]

    def go(sets, size):
        sets = sorted(set(sets), key=len)
        least, free, met = [], 0, frozenset()
        for t in sets:
            # (a set that contains another is met with it)
            if not any(u <= t for u in least):
                least.append(t)
                if not t & met:
                    met |= t
                    free += 1  # (disjoint sets need an element each)
        if size + free >= best[0]:
            return
        if not least:
            best[0] = size
            return
        if free == len(least):
            best[0] = size + free
            return
        first = next(t for t in least if any(t & u for u in least if u is not t))
        gone = frozenset()
        for x in sorted(first):
            # (x taken, and none of the elements tried before it)
            go([t - gone for t in least if x not in t], size + 1)
            gone |= {x}
    go(sets, 0)
    return best[0]


class PolynomialSequence(list):
    """An immutable sequence of polynomials (Sage's PolynomialSequence),
    e.g. a Groebner basis.

    EXAMPLES::

        sage: R.<x,y> = QQ[]; B = R.ideal(x^2 - y, x*y).groebner_basis(); B
        [x^2 - y, x*y, y^2]
        sage: B.universe()
        Multivariate Polynomial Ring in x, y over Rational Field
    """
    _latex_container = True  # (latex() writes it as Sage's plain list: it stands in for one)

    def __init__(self, ring, items):
        super().__init__(items)
        self._ring = ring

    def __repr__(self):
        """The list, or its size from 20 polynomials on.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(0).normal_basis(3), R.ideal(0).normal_basis(19)
            ([y^3, x*y^2, x^2*y, x^3], Polynomial Sequence with 20 Polynomials in 2 Variables)
        """
        if len(self) < 20:
            return super().__repr__()
        used = {i for f in self for e in f._d for i, k in enumerate(e) if k}
        return "Polynomial Sequence with %d Polynomials in %d Variables" % (len(self), len(used))

    def universe(self):
        """The ring of the polynomials.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(x).groebner_basis().universe()
            Multivariate Polynomial Ring in x, y over Rational Field
        """
        return self._ring

    ring = universe

    def _immutable(self, *args, **kwds):
        raise ValueError("object is immutable; please change a copy instead.")

    # every list mutator (a cached Groebner basis changed by B.append(1)
    # made 1 a member of <x>: the systematic review's ASR finding)
    __setitem__ = __delitem__ = __iadd__ = __imul__ = _immutable
    append = extend = insert = remove = pop = clear = sort = reverse = _immutable

    def ideal(self):
        """The ideal they generate.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(x, y).groebner_basis().ideal()
            Ideal (x, y) of Multivariate Polynomial Ring in x, y over Rational Field
        """
        return MPolynomialIdeal(self._ring, list(self))

    def is_groebner(self):
        """True: a Groebner basis.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(x^2, x*y).groebner_basis().is_groebner()
            True
        """
        return True


# ------------------------------------------------------------------ ideals

def _flat_ring(R):
    """The ring with a variable for each of the tower R's, for the use here
    (named anew: two levels may share a name)."""
    return MPolynomialRing(_root_ring(R), None, ["v%d" % i for i in range(len(_tower_names(R)))])


def _coefficient_list(c):
    """The coefficients of c, in one variable, or a fraction that is a polynomial."""
    return (c if hasattr(c, "list") else c.numerator() / c.denominator().constant_coefficient()).list()


def _flat_element(f, P):
    """f, over a tower of polynomial rings, in the ring P with a variable for
    each of the tower's: the outer ones first."""
    d = {}

    def rec(c, B, e):
        if not _is_poly_ring(B):
            d[e] = P._dom._conv(c)
        elif isinstance(c, MPolynomial):
            for m, v in c._d.items():
                rec(c._ring._dom._out(v), B.base_ring(), e + m)
        else:
            for i, v in enumerate(_coefficient_list(c)):
                if v:
                    rec(v, B.base_ring(), e + (i,))
    rec(f, f._ring, ())
    return MPolynomial(P, d)


def _unflat_element(f, R):
    """The element of the tower R that _flat_element takes to f."""
    def build(d, S):
        if not _is_poly_ring(S):
            return S(f._ring._dom._out(d[()]))
        k = S._n if isinstance(S, MPolynomialRing_) else 1
        parts = {}
        for e, c in d.items():
            parts.setdefault(e[:k], {})[e[k:]] = c
        parts = {e: build(c, S.base_ring()) for e, c in parts.items()}
        return S(parts if isinstance(S, MPolynomialRing_) else {e: c for (e,), c in parts.items()})
    return build(f._d, R)


class MPolynomialIdeal:
    """An ideal of a multivariate polynomial ring.

    EXAMPLES::

        sage: R.<x,y> = QQ[]
        sage: f = (x^3 + 2*y^2*x)^2; g = x^2*y^2
        sage: I = (f, g)*R; I
        Ideal (x^6 + 4*x^4*y^2 + 4*x^2*y^4, x^2*y^2) of Multivariate Polynomial Ring in x, y over Rational Field
        sage: I.groebner_basis(), x^2 in I
        ([x^6, x^2*y^2], False)
    """

    def __init__(self, ring, gens):
        self._ring = ring
        # An empty basis represents (0), but its generator list is [0].
        self._gens = list(gens) or [ring.zero()]
        self._gb = None
        self._gb_proven = False
        self._flattened = None
        self._std = self._lms = None

    def __repr__(self):
        return "Ideal (%s) of %r" % (", ".join(repr(g) for g in self._gens), self._ring)

    def _latex_(self):
        return "\\left(%s\\right)" % ", ".join(g._latex_() for g in self._gens)

    def ring(self):
        """The ambient ring.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(x).ring()
            Multivariate Polynomial Ring in x, y over Rational Field
        """
        return self._ring

    def gens(self):
        """The generators.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(x, y^2).gens()
            [x, y^2]
        """
        return PolynomialSequence(self._ring, self._gens)

    def gen(self, i):
        """The i-th generator.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(x, y^2).gen(1)
            y^2
        """
        return self._gens[i]

    def ngens(self):
        """The number of generators.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(x, y^2).ngens()
            2
        """
        return _sa().Integer(len(self._gens))

    def _field_ring(self):
        R = self._ring
        if R._base is _sa().ZZ:
            return R.change_ring(_sa().QQ)
        return R

    def groebner_basis(self, algorithm=None, deg_bound=None, mult_bound=None, prot=False, *args, **kwds):
        """The reduced Groebner basis (over ZZ the strong one, _sage_mpoly_more.int_basis), by
        decreasing leading monomial as Sage lists it.

        EXAMPLES::

            sage: R = PolynomialRing(QQ, 2, 'ab', order='lp'); a, b = R.gens()
            sage: I = (a^2 - b^2 - 3, a - 2*b)*R
            sage: I.groebner_basis()
            [a - 2*b, b^2 - 1]

        The engine computes it (F4; over QQ in degree orders one F4 run over
        QQ whose matrices are reduced modulo primes and reconstructed, then
        checked exactly), e.g. cyclic-4 and a lex basis::

            sage: R.<a,b,c,d> = QQ[]
            sage: I = R.ideal(a+b+c+d, a*b+b*c+c*d+d*a, a*b*c+b*c*d+c*d*a+d*a*b, a*b*c*d-1)
            sage: B = I.groebner_basis(); len(B), B[0]
            (7, c^2*d^4 + b*c - b*d + c*d - 2*d^2)

        With ``proof.polynomial(False)`` (Sage's proof flags) the exact check
        is skipped, often most of the time over QQ; the basis is then wrong
        only if some reconstruction was accepted too early (each is accepted
        with two primes to spare)::

            sage: with proof.WithProof('polynomial', False):
            ....:     J = R.ideal(a+b+c+d, a*b+b*c+c*d+d*a, a*b*c+b*c*d+c*d*a+d*a*b, a*b*c*d-1)
            ....:     print(J.groebner_basis() == B)
            True
            sage: S.<x,y,z> = PolynomialRing(QQ, order='lex')
            sage: J = S.ideal(x^2 + y*z - 2, y^2 - x*z + 1, z^2 - x*y - 3)
            sage: J.groebner_basis()[-1]
            z^8 - 15/2*z^6 + 83/4*z^4 - 113/4*z^2 + 121/8

        Lex bases of zero-dimensional ideals come from the degrevlex basis by
        FGLM (over QQ modulo primes, then reconstructed and checked); their
        degrees can far exceed the generators'::

            sage: P = PolynomialRing(GF(32003), 'x', 7, order='lex')
            sage: B = sage.rings.ideal.Katsura(P).groebner_basis()
            sage: len(B), B[-1].degree(), B[0].lm()
            (7, 64, x0)

        In a local term order the basis is one of the ideal in the
        localization at the origin, the reduced one if the quotient is
        finite-dimensional (Sage 10.10 gives y^3 - x*y for the first element
        below, though x*y is a leading monomial)::

            sage: R.<x,y> = PolynomialRing(QQ, order='neglex')
            sage: R.ideal(x - x^2, x^2).groebner_basis(), R.ideal(x^2 - y^3, x*y - y^4).groebner_basis()
            ([x], [y^3 - x^2, x*y, x^3])
            sage: R.ideal(y^3 + x^2, x*y - y^3).groebner_basis()  # sagebrush only
            [y^3 + x^2, x*y + x^2, x^3]
        """
        # (a system's name in any case, one of its algorithms only as it is)
        if algorithm not in _GB_ALGORITHMS and not (isinstance(algorithm, str) and ":" not in algorithm and algorithm.lower() in _GB_ALGORITHMS):
            raise NameError("Algorithm '%s' unknown." % (algorithm,))
        if deg_bound is not None or mult_bound is not None:
            raise NotImplementedError("groebner_basis with deg_bound or mult_bound (a truncated basis) is not available in sagebrush yet")
        G = self._groebner()
        # (the zero ideal's basis is [0], as Sage's)
        return G if len(G) else PolynomialSequence(self._ring, [self._ring.zero()])

    def _groebner(self):
        # the reduced basis, empty for the zero ideal (for the methods here)
        # (cached with the proof flag it was computed under: one computed
        # without proof is not returned when proof is on, the systematic
        # review's G2; a proven one serves both)
        if _is_poly_ring(self._ring._base):
            raise TypeError(_FIELDS_ONLY)
        from _sage_lang import proof
        if not self._ring._order.is_global():
            if self._gb is None or (proof.polynomial() and not self._gb_proven):
                import _sage_mpoly_more
                F, R = [g for g in self._gens if g._d], self._ring
                try:
                    # (over the base ring itself: over ZZ the basis over QQ makes 2 a unit)
                    G = _local_basis(F, R, self._local_standard) if F else []
                except NotImplementedError:
                    # (by S-polynomials: the tails may keep multiples of leading monomials)
                    G = _sage_mpoly_more.int_basis(F, R) if R._base is _sa().ZZ else _sage_mpoly_more.standard_basis(F, R)
                self._gb = PolynomialSequence(R, G)
                self._gb_proven = bool(proof.polynomial())
            return self._gb
        if self._gb is None or (proof.polynomial() and not self._gb_proven):
            if self._ring._base is _sa().ZZ:
                import _sage_mpoly_more
                G = _sage_mpoly_more.int_basis(self._gens, self._ring)
            else:
                G = groebner_basis(self._gens, self._ring)
            self._gb = PolynomialSequence(self._ring, G)
            self._gb_proven = bool(proof.polynomial())
        return self._gb

    def basis_is_groebner(self):
        """Whether the generators are a Groebner basis.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(x, y).basis_is_groebner()
            True
        """
        if _is_poly_ring(self._ring._base):
            self._over_field("basis_is_groebner")
        if self._ring._base is _sa().ZZ:
            # (the leading coefficients too: 2*x, 3*y miss x*y)
            mine = [g._leading() for g in self._gens if g._d]
            return all(any(_divides_e(m, e) and c % b == 0 for m, b in mine) for e, c in (g._leading() for g in self._groebner()))
        if not self._ring._base.is_field():
            raise ValueError("basis_is_groebner needs a coefficient field, not %s" % (self._ring._base,))
        lms = self._leading_exponents()
        mine = [g._leading()[0] for g in self._gens if g._d]
        return all(any(_divides_e(m, e) for m in mine) for e in lms)

    def reduce(self, f):
        """The normal form of f modulo the ideal (by the reduced Groebner
        basis).

        EXAMPLES::

            sage: R.<x,y> = QQ[]; I = R.ideal(x^2 - y)
            sage: I.reduce(x^3 + x)
            x*y + x
            sage: I.reduce(ZZ['x,y'].gen()^2), GF(7)['x,y'].gen()^2 in I
            (y, False)
            sage: I.reduce(GF(7)['x,y'].gen()^2)
            Traceback (most recent call last):
            ...
            TypeError: no canonical coercion from Multivariate Polynomial Ring in x, y over Finite Field of size 7 to Multivariate Polynomial Ring in x, y over Rational Field
        """
        R = self._ring
        f = _coerced(R, f)
        self._over_field("reduce")
        if R._base is not _sa().ZZ and not R._order.is_global():
            return self._local_reduce(f)
        G = self._groebner()
        if R._base is _sa().ZZ:
            if not R._order.is_global():
                return self._residue(f)
            # (as f.reduce(G): a coefficient within half the leading one
            # stays, -x modulo 2*x too; _residue has the unique remainder)
            return f.reduce(G)
        return _divide(f, list(G))[1]

    def _residue(self, f):
        """The normal form of f, an element of the ring: the same one for
        every element of a residue class."""
        G = self._groebner()
        if self._ring._base is _sa().ZZ:
            import _sage_mpoly_more
            return _sage_mpoly_more.int_normal_form(f, G)
        return _divide(f, list(G))[1]

    def _local_reduce(self, f):
        R = self._ring
        G = self._local_standard()
        lms = [g._leading()[0] for g in G]
        if not any(_divides_e(m, e) for e in f._d for m in lms):
            return f
        count = _count_standard(lms, R._n)
        if count is None:
            if all(len(g._d) == 1 for g in G):
                return MPolynomial(R, {e: c for e, c in f._d.items() if not any(_divides_e(m, e) for m in lms)})
            if self._local_contains(f):
                return R.zero()
            raise NotImplementedError("the normal form modulo an ideal of positive dimension in the local term order %s is not available in sagebrush yet" % R._order._given)
        S = G[0]._ring
        if S is not R:
            raise NotImplementedError("the normal form in a local term order over %s is not available in sagebrush yet" % (R._base,))
        return _local_normal_form(f, G, count)

    def _local_standard(self):
        # (a minimal standard basis at the origin, over an exact field)
        if self._std is None:
            S, F = _exact_copy([g for g in self._gens if g._d], self._ring)
            self._std = _local_standard(F, S) if F else []
        return self._std

    def _local_contains(self, f):
        """Whether f is in the localized ideal: only then f adds no leading monomial."""
        if not f._d:
            return True
        return set(MPolynomialIdeal(self._ring, self._gens + [f])._local_exponents()) == set(self._local_exponents())

    def _local_exponents(self):
        """The leading exponents of a minimal standard basis in the order neglex, whatever the ring's local order is:
        enough for the dimension, equality and membership, and the fastest (a homogeneous degrevlex basis, which
        the engine computes)."""
        if self._lms is None:
            if self._ring._order._name == "neglex":
                G = self._local_standard()
            else:
                S, F = _exact_copy([g for g in self._gens if g._d], self._ring)
                S = MPolynomialRing(S._base, None, S._names, "neglex")
                G = _local_standard([MPolynomial(S, g._d) for g in F], S) if F else []
            self._lms = [g._leading()[0] for g in G]
        return self._lms

    def _leading_exponents(self):
        """The leading exponents of a minimal (standard) basis, over a field."""
        if self._ring._order.is_global():
            return [g._leading()[0] for g in self._groebner()]
        return [g._leading()[0] for g in self._local_standard()]

    def change_ring(self, base):
        """The ideal generated by the same polynomials in another ring: a
        polynomial ring (its variables, base ring and term order, as Sage),
        or another coefficient ring.

        EXAMPLES::

            sage: R.<x,y> = ZZ[]; R.ideal(2*x, y).change_ring(QQ)
            Ideal (2*x, y) of Multivariate Polynomial Ring in x, y over Rational Field
            sage: R = PolynomialRing(QQ, 'x,y', order='lex'); x, y = R.gens()
            sage: S = PolynomialRing(QQ, 'x,y', order='degrevlex')
            sage: K = R.ideal([x*y - 1, y^2 - x]).change_ring(S)
            sage: K.ring() == S, K.groebner_basis()
            (True, [x^2 - y, x*y - 1, y^2 - x])
        """
        if isinstance(base, MPolynomialRing_):
            # the target ring itself (it was taken as the coefficient ring:
            # a nested ring in the old term order; the correctness review's HUNT-E4A-1)
            return MPolynomialIdeal(base, [base(g) for g in self._gens])
        if "PolynomialRing" in type(base).__name__ or "olynomial" in str(base):
            raise NotImplementedError("change_ring of an ideal to %s is not available in sagebrush yet" % (base,))
        S = self._ring.change_ring(base)
        return MPolynomialIdeal(S, [MPolynomial(S, {e: S._dom._conv(c) for e, c in _integral(S, g._d).items()}) for g in self._gens])

    def _over_field(self, what):
        """Dimension, elimination and the like are written for a coefficient
        field: over ZZ and rings of polynomials they are refused."""
        R = self._ring
        if _is_poly_ring(R._base):
            if what in ("elimination_ideal", "intersection", "quotient", "reduce"):
                raise TypeError(_FIELDS_ONLY)
            raise ValueError("Coefficient ring must be a field for function '%s'." % what)
        if R._base is _sa().ZZ:
            if what in ("reduce", "membership"):
                return
            raise NotImplementedError("%s for an ideal over ZZ (change_ring(QQ) gives the ideal over QQ)" % what)
        if not R._order.is_global() and not R._base.is_field():
            raise NotImplementedError("%s for an ideal over %s in a local term order is not available in sagebrush yet" % (what, R._base))

    normal_form = reduce

    def _flat(self):
        """The ideal over a ring of polynomials A as one of k[A's variables,
        the ring's] for the ring k under A: x is not in (s*x), in QQ[s][x]."""
        R = self._ring
        if not R._order.is_global():
            raise TypeError(_FIELDS_ONLY)
        if self._flattened is None:
            P = _flat_ring(R)
            self._flattened = MPolynomialIdeal(P, [_flat_element(g, P) for g in self._gens])
        return self._flattened

    def _in_order(self, R):
        """The ideal in the ring R, the same but for its term order."""
        return self if self._ring is R else MPolynomialIdeal(R, [MPolynomial(R, g._d) for g in self._gens])

    def __contains__(self, f):
        if type(f) is not int and self._ring._base is _sa().ZZ:
            # (no ring maps from characteristic p to this one, and R(f) lifts the residues)
            c = getattr(_sa().parent(f), "characteristic", None)
            if c is not None and c():
                return not f
        try:
            f = self._ring(f)
        except (TypeError, ValueError):
            return False
        R = self._ring
        if _is_poly_ring(R._base):
            if not R._order.is_global():
                # (0 is in every ideal and alone in (0); all is in one with a unit)
                if not f or self.is_zero():
                    return not f
                if self._has_unit() or f in self._gens:
                    return True
            I = self._flat()
            return _flat_element(f, I._ring) in I
        if R._base is not _sa().ZZ and not R._order.is_global():
            if R._base.is_field():
                return self._local_contains(f)
            import _sage_mpoly_more
            G, D = list(self._groebner()), None
            if not all(R._base(g._leading()[1]).is_unit() for g in G):
                # (2*x reduces no x: with y in the ideal too, x was called an element)
                raise NotImplementedError("membership in this ideal in a local term order over %s is not available in sagebrush yet" % (R._base,))
            if R._order._name in _sage_mpoly_more._DEGREE_FIRST:
                D = _sage_mpoly_more._high_degree([g._leading()[0] for g in G], R)
            return not _sage_mpoly_more.normal_form(f, G, D)._d
        if self._ring._base is _sa().ZZ:
            import _sage_mpoly_more
            return _sage_mpoly_more.int_contains(f, self._groebner())
        return not self._residue(f)._d

    def __eq__(self, o):
        """Equality of ideals, by their reduced Groebner bases.  An element
        f of the ring (or a scalar of its base ring) is compared as the
        ideal (f), as Sage compares it; anything else is unequal.  The term
        order of the ring does not matter, if it is a global one.

        EXAMPLES::

            sage: R.<x,y> = PolynomialRing(QQ, order='lex'); I = R.ideal(x^2 - y, y^2 - x)
            sage: R.<x,y> = QQ[]; J = R.ideal(y^2 - x, x^2 - y); I == J, I != J, hash(I) == hash(J)
            (True, False, True)
            sage: R.ideal(x) == 2*x, R.ideal(x, x^2) == x, R.ideal(x, y) == x, R.ideal(x*y) == x
            (True, True, False, False)
        """
        if type(o).__name__ == "FieldIdeal":
            return NotImplemented
        if not isinstance(o, MPolynomialIdeal):
            # (built by the ring's own ideal(), as R.ideal(f) is, then
            # compared as ideals: no work R.ideal(f) == I would not do)
            import _sage_frac
            S = o._ring if isinstance(o, MPolynomial) else _univariate_ring(o)
            if S is None or S is self._ring:
                f = _sage_frac._ideal_operand(self._ring, o)
                if f is None:
                    return False
            else:
                # (an element of a ring that maps to this one)
                if self._ring._base.is_exact() and not S.base_ring().is_exact():
                    return False
                if _foreign(self._ring, S) or getattr(_operands_ring(self._ring, S), "_base", None) != self._ring._base:
                    return False
                try:
                    f = _coerced(self._ring, o)
                except TypeError:
                    return False
            o = self._ring.ideal(f)
        if o._ring != self._ring:
            if o._ring._base != self._ring._base or o._ring._names != self._ring._names:
                return False
            if o._ring._order.is_global() != self._ring._order.is_global():
                return False  # (an ideal of the polynomials and one of their localization, from either side)
            o = o.change_ring(self._ring)  # (another term order)
        if _is_poly_ring(self._ring._base):
            if self._gens == o._gens:
                return True
            if not self._ring._order.is_global() and (self.is_zero() or o.is_zero()):
                return self.is_zero() and o.is_zero()
            return self._flat() == o._flat()
        if self._ring._base is _sa().ZZ:
            if self._gens == o._gens:
                return True
            # (different over QQ: different)
            if self.change_ring(_sa().QQ) != o.change_ring(_sa().QQ):
                return False
        if not self._ring._order.is_global():
            if not self._ring._base.is_field():
                return self._equal_over_ring(o)
            a, b = set(self._local_exponents()), set(o._local_exponents())
            return a == b and a == set(MPolynomialIdeal(self._ring, self._gens + o._gens)._local_exponents())
        return list(self._groebner()) == list(o._groebner())

    def __hash__(self):
        if _is_poly_ring(self._ring._base):
            return hash(self._flat())
        if not self._ring._order.is_global():
            return hash(frozenset(self._over_a_field()._local_exponents()))
        # (equal ideals of rings with different term orders have one hash)
        R = self._ring
        return hash(tuple(self._in_order(MPolynomialRing(R._base, None, R._names))._groebner()))

    def _over_a_field(self, p=None):
        """The localized ideal over the base field; over ZZ its image over QQ, over Z/n over GF(p) for the least
        prime divisor p of n, or over GF(p) for the prime p given."""
        R = self._ring
        if R._base.is_field():
            return self
        if p is None and R._base is not _sa().ZZ:
            p = _sa().ZZ(int(R._base.order())).factor()[0][0]
        S = MPolynomialRing(_sa().QQ if p is None else _sa().GF(p), None, R._names, "neglex")
        lift = lambda c: int(c.lift()) if hasattr(c, "lift") else int(c)
        return S.ideal([S({e: S._base(lift(c)) for e, c in f._d.items()}) for f in self._gens])

    def _equal_over_ring(self, o):
        """Whether two localized ideals over ZZ or Z/n are equal, where that is decided: by their images over QQ or
        GF(p); for one generator each over ZZ, by whether the quotients by their gcd are units; by equal bases."""
        sa = _sa()
        ZZ, base = sa.ZZ, self._ring._base
        A, B = ([f for f in I._gens if f._d] for I in (self, o))
        if not A or not B:
            return not A and not B
        if A == B:
            return True
        refuse = NotImplementedError("ideal equality over %s in a local term order is not available in sagebrush yet for these ideals" % (base,))
        if base is not ZZ and type(base).__name__ != "IntegerModRing_":
            raise refuse
        if base is ZZ and self._over_a_field() != o._over_a_field():
            return False
        if base is ZZ and len(A) == len(B) == 1:
            d = _gcd(A[0], B[0])
            zero = (0,) * self._ring._n
            return all(abs(int(_exact_div(f, d)._d.get(zero, 0))) == 1 for f in (A[0], B[0]))
        try:
            G, H = list(self._groebner()), list(o._groebner())
        except (NotImplementedError, ZeroDivisionError):
            G, H = [], None
        if G == H:
            return True
        if H is not None and all(len(g._d) == 1 for g in G + H):
            return False  # (multiples of monomials: the basis is unique)
        lift = lambda c: int(c.lift()) if hasattr(c, "lift") else int(c)
        n = math.prod(abs(lift(f._leading()[1])) for f in A + B) if base is ZZ else int(base.order())
        for p, _ in ZZ(n).factor():
            if self._over_a_field(p) != o._over_a_field(p):
                return False
        if len(A) == len(B) == 1 and base is not ZZ:
            # Divided by g with a unit as its leading coefficient, up to some degree k, a multiple of g leaves 0:
            # leading monomials multiply, and those of degree k or more are dropped on both sides.
            S = MPolynomialRing(base, None, self._ring._names, "negdegrevlex")
            f, g = (MPolynomial(S, h._d) for h in (A[0], B[0]))
            k = 2 + max(sum(e) for h in (f, g) for e in h._d)
            for f, g in ((f, g), (g, f)):
                c = g._leading()[1]
                if math.gcd(lift(c), n) == 1:
                    u = S._dom._conv(base(pow(lift(c), -1, n)))
                    g = MPolynomial(S, {e: S._dom._mul(u, b) for e, b in g._d.items()})
                    if _local_normal_form(f, [g], k)._d:
                        return False
        try:
            return all(g in o for g in A) and all(g in self for g in B)
        except (NotImplementedError, ZeroDivisionError):
            raise refuse from None

    def __le__(self, o):
        if hasattr(o, "_up"):
            return NotImplemented  # (an ideal of a quotient of the ring)
        if not isinstance(o, MPolynomialIdeal):
            if type(o).__name__ == "FieldIdeal":
                return NotImplemented
            if not callable(getattr(o, "ring", None)) or o.ring().base_ring() != self._ring._base:
                raise TypeError("no common canonical parent for the ideals %s and %s" % (self, o))
            return all(g in o for g in self._gens)
        A, B = self._ring, o._ring
        if A._base != B._base or tuple(A._names) != tuple(B._names):
            # (as Sage: ideals over ZZ and QQ don't compare, either way; (2*x) and (x) are equal over QQ and
            # not over ZZ, so an answer would depend on the presentation.  Nor do those of QQ['x,y'] and
            # QQ['y,x'].  Global term orders among themselves don't matter)
            raise TypeError("ideals of %r and %r are not compared by inclusion" % (A, B))
        if A._order.is_global() != B._order.is_global():
            # (an ideal of the polynomials and one of their localization: compared as the ideals their
            # generators make among the polynomials, as Sage; whatever was computed before.  (x, y) is in
            # (x + y^2, y + x^2) in the localization, not among the polynomials, which vanish at (-1, -1) too)
            P = MPolynomialRing(B._base, None, tuple(B._names), "degrevlex")
            o = MPolynomialIdeal(P, [MPolynomial(P, g._d) for g in o._gens])
        return all(g in o for g in o._here(self, "the ideals are of different rings"))

    def _here(self, J, refuse):
        """The generators of the ideal J as elements of this ring (coerced,
        by variable name, as in arithmetic: the exponent tuples of another
        parent were copied positionally, so QQ['y,x']'s x acted as y, the
        second review's R2-GB-F2).  If J's ring does not map to this one,
        TypeError(refuse)."""
        if J._ring is self._ring:
            return list(J._gens)
        if J._ring._base != self._ring._base:
            raise TypeError(refuse)  # (as Sage: ZZ[x, y]'s ideals are none of QQ[x, y])
        try:
            return [_coerced(self._ring, g) for g in J._gens]
        except TypeError:
            raise TypeError(refuse) from None

    def __add__(self, o):
        """The sum; both ideals must be of one ring.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; I = R.ideal(x)
            sage: I + R.ideal(y)
            Ideal (x, y) of Multivariate Polynomial Ring in x, y over Rational Field
            sage: I + ZZ['x,y'].ideal(y)
            Traceback (most recent call last):
            ...
            TypeError: right must be a system over same ring as self.
        """
        if isinstance(o, MPolynomialIdeal):
            return MPolynomialIdeal(self._ring, self._gens + self._here(o, "right must be a system over same ring as self."))
        return NotImplemented

    def __mul__(self, o):
        """The product, in the common ring of the two.

        EXAMPLES::

            sage: I = ZZ['x,y'].ideal('x + 10'); I*GF(7)['x,y'].ideal('y')
            Ideal (x*y + 3*y) of Multivariate Polynomial Ring in x, y over Finite Field of size 7
            sage: I.change_ring(QQ)*GF(7)['x,y'].ideal('y')
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand parent(s) for *: 'Multivariate Polynomial Ring in x, y over Rational Field' and 'Multivariate Polynomial Ring in x, y over Finite Field of size 7'
        """
        if isinstance(o, MPolynomialIdeal):
            R, left, right = self._ring, self._gens, o._gens
            if o._ring is not R:
                # (in the variables and the order of the left one, exactly
                # if it is exact)
                try:
                    C = _common_base(R._base, o._ring._base)
                except NotImplementedError:
                    C = R._base
                T = R if C is None or C == R._base or R._base.is_exact() and not C.is_exact() else R.change_ring(C)
                try:
                    if C is None:
                        raise TypeError
                    left, right = [_into(T, g) for g in left], [_into(T, g) for g in right]
                except (TypeError, ValueError):
                    raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (R, o._ring)) from None
                R = T
            return MPolynomialIdeal(R, [a * b for a in left if a._d for b in right if b._d])
        return NotImplemented

    def __pow__(self, n):
        # ordinary powers only: I^-1 and I^(1/2) were the unit ideal (the
        # second review's R2-GB-F3); Sage refuses them too
        if isinstance(n, bool) or not isinstance(n, int):
            if isinstance(n, _F) and n.denominator == 1:
                n = int(n)
            else:
                raise TypeError("unsupported operand type(s) for ** or pow(): an ideal and %r" % (n,))
        n = int(n)
        if n < 0:
            raise TypeError("unsupported operand type(s) for ** or pow(): an ideal and a negative integer")
        r = MPolynomialIdeal(self._ring, [self._ring.one()])
        for _ in range(n):
            r = r * self
        return r

    def is_zero(self):
        """Whether this is the zero ideal.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(R(0)).is_zero(), R.ideal(x).is_zero()
            (True, False)
        """
        return all(not g._d for g in self._gens)

    def is_one(self):
        """Whether this is the unit ideal.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(x, x + 1).is_one()
            True
        """
        if not self._ring._order.is_global():
            if self._ring._base.is_field():
                return any(not any(e) for e in self._local_exponents())
            if _is_poly_ring(self._ring._base):
                return 1 in self
            return list(self._groebner()) == [self._ring.one()]
        return 1 in self

    def _has_unit(self):
        """Whether a generator is a unit of the ring of polynomials that has the coefficients."""
        for g in self._gens:
            if g._d and g.is_constant():
                c = g.constant_coefficient()
                if c.degree() == 0 and (self._ring._base.base_ring().is_field() or c in (1, -1)):
                    return True
        return False

    def dimension(self, singular=None):
        """The Krull dimension of R/I: the largest set of variables with no
        leading monomial of the Groebner basis in them alone.

        EXAMPLES::

            sage: R.<x,y,z> = QQ[]
            sage: R.ideal(x*y, z).dimension(), R.ideal(x - 1, y - 2, z).dimension()
            (1, 0)

        In a local term order the ring is the localization at the origin, and
        a component that misses the origin doesn't count::

            sage: R.<x,y> = PolynomialRing(QQ, order='neglex')
            sage: R.ideal(x - 1, y).dimension(), R.ideal(x*(y - 1), y*(x - 1)).dimension()
            (-1, 0)

        A polynomial that doesn't vanish at the origin is a unit there, so it
        generates the whole ring (Sage 10.10 gives 1 for the one generator,
        and -1 for the same ideal as R.ideal(f, 0))::

            sage: R.ideal((x - 1)*(y - 1)).dimension()  # sagebrush only
            -1
        """
        R = self._ring
        if not R._base.is_field():
            if _is_poly_ring(R._base):
                self._over_field("dimension")
            raise ValueError("the dimension needs a coefficient field, not %s" % (R._base,))
        lms = self._leading_exponents() if R._order.is_global() else self._local_exponents()
        if any(not any(e) for e in lms):
            return _sa().Integer(-1)
        return _sa().Integer(R._n - _least_cover([frozenset(i for i, k in enumerate(e) if k) for e in lms]))

    krull_dimension = dimension

    def vector_space_dimension(self):
        """The dimension of R/I over the base field (zero-dimensional I).

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(x^2 - 1, y^3 - x).vector_space_dimension()
            6
        """
        if not self._ring._base.is_field():
            if _is_poly_ring(self._ring._base):
                self._over_field("vector_space_dimension")
            raise ValueError("the dimension needs a coefficient field, not %s" % (self._ring._base,))
        d = self.dimension()
        if d != 0:
            # (the unit ideal; an ideal of positive dimension)
            return _sa().Integer(0) if d < 0 else _sa().infinity
        if not self._ring._order.is_global():
            return _sa().Integer(_count_standard(self._local_exponents(), self._ring._n))
        return _sa().Integer(len(self.normal_basis()))

    def normal_basis(self, degree=None, algorithm="singular", singular=None, _limit=None):
        """The standard monomials (those not divisible by a leading monomial
        of the Groebner basis), for a zero-dimensional ideal, or those of the
        given degree, for any ideal.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(x^2, y^2).normal_basis()
            [x*y, y, x, 1]
            sage: R.<x,y,z> = QQ[]; R.ideal(x^2, y^2, z^2, x*y*z).normal_basis()
            [y*z, x*z, z, x*y, y, x, 1]
            sage: R.ideal(x^2, y^2, z^2).normal_basis(2), R.ideal(x*y, z).normal_basis(degree=2)
            ([y*z, x*z, x*y], [y^2, x^2])
        """
        if _limit is not None:
            # (an integer: a polynomial has an order with one too, and would be no limit at all)
            _limit = _parents.coefficient_index(_limit)
        self._over_field("normal_basis")
        R = self._ring
        if R._base is not _sa().ZZ and not R._base.is_field():
            raise ValueError("Coefficient ring must be a field for function 'normal_basis'.")
        lms = self._leading_exponents()
        if degree is not None:
            degree = int(_sa().ZZ(degree))
            if degree >= 0:
                return PolynomialSequence(R, self._standard_monomials(lms, degree))
        d = self.dimension()
        if d < 0:
            return PolynomialSequence(R, [])
        if d != 0:
            raise ValueError("the ideal is not zero-dimensional")
        n = R._n
        bounds = []
        for i in range(n):
            b = min(e[i] for e in lms if sum(1 for t in e if t) == 1 and e[i])
            bounds.append(b)
        out = []

        def rec(i, e):
            if i == n:
                out.append(tuple(e))
                if _limit is not None and len(out) > _limit:
                    raise NotImplementedError("more than %d standard monomials" % _limit)
                return
            for k in range(bounds[i]):
                # (the standard monomials are an order ideal: once e with k
                # here, and zeros after, is divisible by a leading monomial,
                # so is every larger k; this visits only standard monomials
                # and their n immediate neighbours, not the whole box)
                t = tuple(e + [k] + [0] * (n - i - 1))
                if any(_divides_e(m, t) for m in lms):
                    break
                rec(i + 1, e + [k])
        rec(0, [])
        # as Singular's kbase: the last variable most significant, decreasing
        out.sort(key=lambda e: tuple(reversed(e)), reverse=True)
        return PolynomialSequence(R, [MPolynomial(R, {e: R._dom.one}) for e in out])

    def _standard_monomials(self, lms, degree):
        """The monomials of the given degree that no monomial of lms divides,
        in normal_basis's order."""
        R = self._ring
        out = []

        def rec(i, e, left):
            # (e: the exponents from the variable i on)
            if any(_divides_e(m, (0,) * i + e) for m in lms):
                return
            if i == 0:
                if not left:
                    out.append(e)
                return
            for k in ([left] if i == 1 else range(left, -1, -1)):
                rec(i - 1, (k,) + e, left - k)
        rec(R._n, (), degree)
        return [MPolynomial(R, {e: R._dom.one}) for e in out]

    def _basis_ideal(self, basis):
        # Computed generators are listed by increasing leading monomial.
        # Keep the monic basis itself and user-supplied generators intact.
        gens = reversed(basis)
        if self._ring._base is _sa().QQ:
            gens = (_primitive_int(g) for g in gens)
        elif _is_algebraic(self._ring._base):
            gens = (_primitive_rational(g) for g in gens)
        return MPolynomialIdeal(self._ring, gens)

    def elimination_ideal(self, variables):
        """The ideal intersected with the polynomials in the other variables
        (by a Groebner basis for an elimination order).

        EXAMPLES::

            sage: R.<x,y,z> = QQ[]; I = R.ideal(x - y^2, y - z)
            sage: I.elimination_ideal([y])
            Ideal (z^2 - x) of Multivariate Polynomial Ring in x, y, z over Rational Field
            sage: J = R.ideal(3*x - 2, y).elimination_ideal(y)
            sage: J.gens(), J.groebner_basis(), J.elimination_ideal(x).gens()
            ([3*x - 2], [x - 2/3], [0])

        In a local term order: of the ideal in the localization at the origin,
        where x - 1 is a unit (Sage 10.10 gives [0] for the second)::

            sage: R.<x,y,z> = PolynomialRing(QQ, order='neglex')
            sage: R.ideal((x - 1)*y).elimination_ideal(x).gens()
            [y]
            sage: R.ideal((x - 1)*(y - z)).elimination_ideal(x).gens()  # sagebrush only
            [z - y]
        """
        self._over_field("elimination_ideal")
        R = self._ring
        if not isinstance(variables, (list, tuple)):
            variables = [variables]
        el = [R._var_index(v, ValueError("not a ring variable: %s" % (v,))) for v in variables]
        gens = self._gens
        if not R._order.is_global():
            # (the localized ideal can hold more polynomials in the other variables than the ideal does: y - 1 is a unit)
            gens = [g for g in gens if g._d]
            if getattr(R._base, "is_exact", lambda: True)():
                gens = _origin_part(gens, R)
            elif any(not any(e) for e in self._local_exponents()):
                gens = [R.one()]
            elif not _weighted_homogeneous(gens, R._n):
                gens = None
            if gens is None:
                raise NotImplementedError("elimination_ideal in a local term order is not available in sagebrush yet for this ideal")
        rest = [i for i in range(R._n) if i not in el]
        perm = el + rest
        S = MPolynomialRing(self._field_ring()._base, None, tuple(R._names[i] for i in perm), "lex")
        def to_S(f):
            return MPolynomial(S, {tuple(e[i] for i in perm): c for e, c in f._d.items()})
        def from_S(f):
            d = {}
            for e, c in f._d.items():
                t = [0] * R._n
                for k, i in enumerate(perm):
                    t[i] = e[k]
                d[tuple(t)] = c
            return MPolynomial(R, d)
        G = groebner_basis([to_S(g) for g in gens], S)
        keep = [from_S(g) for g in G if all(e[k] == 0 for e in g._d for k in range(len(el)))]
        keep = groebner_basis(keep, R) if keep else []
        return self._basis_ideal(keep)

    def intersection(self, *others):
        """The intersection with other ideals.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(x).intersection(R.ideal(y))
            Ideal (x*y) of Multivariate Polynomial Ring in x, y over Rational Field
        """
        self._over_field("intersection")
        R = self._ring
        cur = self
        for J in others:
            # Intersection and radical return generators computed in
            # degree reverse lexicographic order, even in a lex ring.
            T = MPolynomialRing(R._base, None, ("_t",) + R._names, "degrevlex")
            t = T.gen(0)
            lift = lambda f: MPolynomial(T, {(0,) + e: c for e, c in f._d.items()})
            gens = [t * lift(f) for f in cur._gens] + [(1 - t) * lift(g) for g in self._here(J, "Intersection is only available for ideals of the same ring.")]
            E = MPolynomialIdeal(T, gens).elimination_ideal([t])
            cur = MPolynomialIdeal(R, [MPolynomial(R, {e[1:]: c for e, c in g._d.items()}) for g in E._gens])
        return cur

    def radical(self):
        """The radical, over QQ or a finite field: its generators are a
        reduced Groebner basis for the order degrevlex.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(x^3, (x + y - 1)^2).radical()
            Ideal (y - 1, x) of Multivariate Polynomial Ring in x, y over Rational Field
        """
        import _sage_nthroot
        return _sage_nthroot.ideal_radical(self)

    def quotient(self, J):
        """The colon ideal (self : J).

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.ideal(x*y, x^2).quotient(R.ideal(x))
            Ideal (y, x) of Multivariate Polynomial Ring in x, y over Rational Field
            sage: R.<x,y,z> = QQ[]; R.ideal(x^2*y, x*z^2).quotient(R.ideal(x))
            Ideal (z^2, x*y) of Multivariate Polynomial Ring in x, y, z over Rational Field
        """
        self._over_field("quotient")
        R = self._ring
        res = None
        for g in self._here(J, "base rings do not match"):
            if not g._d:
                continue
            K = self.intersection(MPolynomialIdeal(R, [g]))
            Q = MPolynomialIdeal(R, [_exact_div(h, g) for h in K._gens])
            res = Q if res is None else res.intersection(Q)
        if res is None:
            return MPolynomialIdeal(R, [R.one()])
        return self._basis_ideal(res._groebner())

    def saturation(self, other):
        """Return (self : other^infinity, least stabilizing exponent).

        EXAMPLES::

            sage: R.<u,v> = QQ[]
            sage: R.ideal(u^2*(3*v + 1)).saturation(R.ideal(u))
            (Ideal (3*v + 1) of Multivariate Polynomial Ring in u, v over Rational Field, 2)
            sage: R.ideal(u).saturation(QQ['a,b'].gen())
            Traceback (most recent call last):
            ...
            ValueError: Rings do not match up.
        """
        for g in other if isinstance(other, (list, tuple)) else (other,):
            if isinstance(g, (MPolynomial, MPolynomialIdeal)) and g._ring != self._ring:
                raise ValueError("Rings do not match up.")
            if not isinstance(g, MPolynomial) and hasattr(g, "variable_name"):
                raise TypeError("expected a multivariate polynomial or ideal")
        if isinstance(other, (list, tuple)):
            raise RuntimeError("saturation expects an ideal, not a list")
        if not isinstance(other, MPolynomialIdeal):
            other = self._ring.ideal(other)
        # The colons form an ascending chain. Return the computed form
        # even when the original ideal was already saturated.
        cur = self
        n = 0
        while True:
            step = cur.quotient(other)
            if step == cur:
                return step, _sa().Integer(n)
            cur = step
            n += 1


    def triangular_decomposition(self, algorithm=None):
        """Triangular lex systems covering the zero-dimensional variety.

        EXAMPLES::

            sage: R.<a,b> = QQ[]
            sage: [J.gens() for J in R.ideal(a*b, a^2+b^2-4).triangular_decomposition()]
            [[b, a^2 - 4], [b^2 - 4, a]]
            sage: S.<x,y,z> = QQ[]
            sage: I = S.ideal(x^2,y^2,z^2,x*y,y*z)
            sage: [J.gens() for J in I.triangular_decomposition('singular:triangM')]
            [[z, y, x], [z^2, y, x^2]]
            sage: len(S.ideal(x^2+y*z,y^2+x*z,z^2+x*y).triangular_decomposition())
            12
        """
        from _sage_ideal import triangular
        return triangular(self, algorithm)

    def transformed_basis(self, algorithm="gwalk", other_ring=None):
        """Convert to lex, or to other_ring for explicit FGLM.

        EXAMPLES::

            sage: R.<a,b> = QQ[]
            sage: R.ideal(a*b-1, a-b^2).transformed_basis()
            [b^3 - 1, -b^2 + a]
            sage: R.ideal(a^2-b,2*a*b-b).transformed_basis()
            [a^2 - b, a*b - 1/2*b, b^2 - 1/4*b]
            sage: T = PolynomialRing(QQ, 'b,a', order='lex')
            sage: R.ideal(a-1,b-2).transformed_basis('fglm', T)
            [b - 2, a - 1]
        """
        from _sage_ideal import transformed
        return transformed(self, algorithm, other_ring)

    def primary_decomposition(self, algorithm="sy"):
        """Primary components over QQ or a prime field.

        EXAMPLES::

            sage: R.<a,b> = QQ[]
            sage: [J.gens() for J in R.ideal(a^3, a*b).primary_decomposition()]
            [[a], [b, a^3]]
        """
        from _sage_ideal import primary
        return [q for q, p in primary(self, algorithm, "primary_decomposition")]

    def associated_primes(self, algorithm="sy"):
        """The radicals of the primary components, including embedded primes.

        EXAMPLES::

            sage: R.<a,b> = GF(7)[]
            sage: [J.gens() for J in R.ideal(a^3, a*b).associated_primes()]
            [[a], [b, a]]
        """
        from _sage_ideal import primary
        return [p for q, p in primary(self, algorithm, "associated_primes")]

    def plot(self, *args, **kwds):
        """Implicit plot of a principal plane ideal's real zero set.

        EXAMPLES::

            sage: R.<a,b> = QQ[]
            sage: R.ideal(a^2+b^2-9).plot(plot_points=30)
            Graphics object consisting of 1 graphics primitive
            sage: R.ideal(0).plot((a,-5,5),(b,-2,2),plot_points=11)
            Graphics object consisting of 1 graphics primitive
        """
        from _sage_ideal import plot_ideal
        return plot_ideal(self, args, kwds)

    def groebner_fan(self, *args, **kwds):
        """Enumeration of the Groebner fan is not implemented.

        EXAMPLES::

            sage: R.<a,b> = QQ[]
            sage: R.ideal(a*b-1).groebner_fan()  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: groebner_fan is not implemented in sagebrush
        """
        raise NotImplementedError("groebner_fan is not implemented in sagebrush")

    def variety(self, ring=None):
        """The points of a zero-dimensional ideal over the base field (or
        ring), as a list of dicts {variable: value}.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; I = R.ideal(x^2 - 1, y - x)
            sage: I.variety()
            [{y: 1, x: 1}, {y: -1, x: -1}]
            sage: T.<a,b> = QQ[]; T.ideal((a-2)*(a+3)*(a-5), b*(b-1)).variety()
            [{b: 1, a: 5}, {b: 1, a: 2}, {b: 1, a: -3}, {b: 0, a: 5}, {b: 0, a: 2}, {b: 0, a: -3}]

        Within each triangular branch the last variable varies slowest.
        Rational roots follow the order of the primitive linear factors,
        by denominator then by decreasing numerator::

            sage: R.ideal(x-y, (y+4)*(3*y-1)*(2*y+1)).variety()
            [{y: -4, x: -4}, {y: -1/2, x: -1/2}, {y: 1/3, x: 1/3}]

        Over AA, QQbar and the real and complex fields the points are
        computed exactly before conversion to the requested precision:

            sage: S.<a,b,c> = QQ[]; I = S.ideal(a^2 - 2, b^2 - a, c - a*b)
            sage: I.variety(RR)
            [{c: -1.68179283050743, b: -1.18920711500272, a: 1.41421356237310}, {c: 1.68179283050743, b: 1.18920711500272, a: 1.41421356237310}]
            sage: x, y = RR['x,y'].gens(); len(ideal(x^2 + y^2 - 4, x*y - 1).variety()), ideal(x, y^2 - 2).variety()
            (4, [{y: -1.41421356237310, x: 0.000000000000000}, {y: 1.41421356237310, x: 0.000000000000000}])
            sage: len(I.variety(CC)), I.variety(CC)[1]
            (4, {c: 1.68179283050743, b: 1.18920711500272, a: 1.41421356237310})

        An ill-conditioned system (the sagebook, p. 212). Its three real
        points are the ones AA gives, each rounded to 51 bits. Sage 10.10's
        own answer at this precision is the single point
        ``[{y: 396340.890166545, x: -35.0231212211684}]``, where both
        generators have residual about 6.46e10, so it is not a solution;
        Sage 10.10 over AA also finds three points. This is a documented
        divergence: Sagebrush keeps the certified points.

            sage: R.<x,y> = QQ[]; J = ideal([x^7 - (100*x - 1)^2, y - x^7 + 1])
            sage: J.variety(RealField(51))
            [{y: -0.999999999999990, x: 0.00999999900000035}, {y: -0.999999999999990, x: 0.0100000010000003}, {y: 396340.890166545, x: 6.30556899864138}]

        Rational input over AA and QQbar also uses the exact solver::

            sage: S = AA['u,v']; u,v = S.gens()
            sage: S.ideal(u-3, v).variety()[0][u]
            3
            sage: [p[u] for p in S.ideal(u^2-1, v).variety()]
            [1, -1]
            sage: S.ideal(1).variety()
            []
            sage: S.ideal(u-AA(2).sqrt(), v).variety()  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: variety with nonrational algebraic coefficients is not implemented

        Over a number field only roots in that field are lifted::

            sage: K.<a> = QuadraticField(3)
            sage: R.ideal(x-y, (y^2-3)*(y^2-5)).variety(K)
            [{y: a, x: a}, {y: -a, x: -a}]
            sage: p = R.ideal(x-y, y^2-3).variety(K)[0]
            sage: p['x'], sum(k*c for k,c in p.items())
            (a, a*x + a*y)
            sage: [p[x] == p[y] for p in R.ideal((x-y)*(x+y-1), y^2-2).variety(AA)]
            [True, False, False, True]

        Ties requiring the native factorization order are refused::

            sage: S.<u,v> = K[]
            sage: S.ideal(u-v, (v-a)*(v-a-1)).variety()  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: variety order for tied number field factors is not implemented
        """
        R = self._ring
        if not R._base.is_field():
            raise ValueError("the variety needs a coefficient field, not %s" % (R._base,))
        if not R._order.is_global():
            dim = self.dimension()
            if dim > 0:
                raise ValueError("The dimension of the ideal is %d, but it should be 0" % dim)
            if dim == 0:
                # (the points are those of the localization at the origin, not the ideal's: refused, as Sage does)
                raise TypeError("the variety needs a global term order such as 'degrevlex', not %s" % (R._order,))
            return []
        if R._base is _sa().CDF or _ring_kind(R._base) in ("real", "complex"):
            # Solve over the exact binary rationals before rounding points.
            # Intersecting rounded root sets can discard every solution.
            S = R.change_ring(_sa().QQ)
            part = lambda c: _F(c) if isinstance(c, float) else _F(c.exact_rational()) if hasattr(c, "exact_rational") else _F(float(c))
            if _ring_kind(R._base) == "real":
                I = S.ideal([MPolynomial(S, {e: part(c) for e, c in g._d.items()}) for g in self._gens])
                return [{R(k): v for k, v in pt.items()} for pt in I.variety(R._base if ring is None else ring)]
            if any(c.imag() for g in self._gens for c in g._d.values()):
                if ring is not None and ring is not R._base:
                    raise NotImplementedError("variety with nonreal coefficients is not implemented")
                # Adjoin a coordinate for i over QQ. Both embeddings
                # occur in the solution set, so keep only the +i branch.
                name = "imag"
                while name in R._names:
                    name += "_"
                T = MPolynomialRing(_sa().QQ, None, (name,) + R._names)
                z = T.gen()
                equations = [z**2 + 1]
                for g in self._gens:
                    d = {}
                    for e, c in g._d.items():
                        if c.real():
                            d[(0,) + e] = part(c.real())
                        if c.imag():
                            d[(1,) + e] = part(c.imag())
                    equations.append(MPolynomial(T, d))
                points = T.ideal(equations).variety(R._base)
                pairs = list(zip(R.gens(), T.gens()[1:]))
                return [{k: pt[t] for k, t in pairs} for pt in points if pt[z].imag() > 0]
            I = S.ideal([MPolynomial(S, {e: part(c.real()) for e, c in g._d.items()}) for g in self._gens])
            points = I.variety(R._base if ring is None else ring)
            return [{R(k): v for k, v in pt.items()} for pt in points]
        dim = self.dimension()
        if dim == -1:
            return []
        if dim != 0:
            raise ValueError("The dimension of the ideal is %d, but it should be 0" % dim)
        import _sage_qqbar as qb
        if R._base is qb.AA or R._base is qb.QQbar:
            # The exact point solver takes rational input. Descend only
            # when every coefficient is rational, then restore the keys.
            if not all(c._is_rational() for g in self._gens for c in g._d.values()):
                raise NotImplementedError("variety with nonrational algebraic coefficients is not implemented")
            S = R.change_ring(_sa().QQ)
            I = S.ideal([MPolynomial(S, {e: c._q() for e, c in g._d.items()}) for g in self._gens])
            return I.variety(R._base if ring is None else ring)
        if ring is not None and _algebraic_target(ring):
            # (numerical fields gave wrong points: the floating values of one
            # variable substituted and intersected as sets, so J.variety(RR)
            # lost points or gave none; the sagebook, p. 212)
            return self._variety_algebraic(ring)
        L = MPolynomialRing(self._field_ring()._base, None, R._names, "lex")
        G = groebner_basis([MPolynomial(L, g._d) for g in self._gens], L)
        target = R._base if ring is None else ring
        nf = _is_number_field(target)
        rational_basis = None
        if nf and target is not L._base:
            if L._base is not _sa().QQ:
                raise NotImplementedError("variety over %s from %s is not available" % (target, L._base))
            # Compute the basis over QQ, but substitute in the extension.
            rational_basis = G
            L = L.change_ring(target)
            G = [L(g) for g in G]
        n = R._n
        sols = [dict()]
        for i in range(n - 1, -1, -1):
            new = []
            for s in sols:
                # polynomials in variables i..n-1 only, with variable i
                vals = list(L.gens())
                for j, v in s.items():
                    vals[j] = v
                cands = None
                for g in G:
                    if any(any(e[k] for k in range(i)) for e in g._d):
                        continue
                    h = _evaluate(g, vals) if s else g
                    if not isinstance(h, MPolynomial):
                        if h != 0:
                            cands = []
                            break
                        continue
                    if not h._d:
                        continue
                    if h.is_constant():
                        cands = []
                        break
                    rts = _roots_in(h, i, target, native=nf and rational_basis is None)
                    if cands is None:
                        cands = rts
                    else:
                        allowed = set(rts)
                        cands = [r for r in cands if r in allowed]
                    if not cands:
                        break
                for r in cands or []:
                    t = dict(s)
                    t[i] = r
                    new.append(t)
            sols = new
        gens = R.change_ring(target).gens() if nf else R.gens()
        out = [_VarietyPoint({gens[i]: s[i] for i in range(n - 1, -1, -1)}) for s in sols]
        if rational_basis is not None:
            return _order_branches(rational_basis, gens, out)
        if target is _sa().QQ:
            def key(v):
                q = _F(v)
                return q.denominator, -q.numerator
            out.sort(key=lambda d: [key(d[g]) for g in reversed(gens)])
        elif not nf:
            out.sort(key=lambda d: [_sortkey(d[g]) for g in reversed(gens)], reverse=True)
        return out

    def _variety_algebraic(self, ring):
        """The points in AA, QQbar or a real or complex field, computed
        exactly: a rational univariate representation of the radical (a
        separating linear form t whose powers 1, ..., t^(D-1) are a basis of
        R/rad(I), D the number of points), each variable a polynomial in t
        with rational coefficients, and t's minimal polynomial factored over
        QQ. A point's coordinates are algebraic numbers, converted to the ring
        (a real ring keeps the real points)."""
        import _sage_qqbar as qb
        sa = _sa()
        R = self._ring
        if R._base is not sa.QQ and R._base is not sa.ZZ:
            raise NotImplementedError("variety over %r of an ideal over %r is not available in sagebrush yet" % (ring, R._base))
        I = self if R._base is sa.QQ else MPolynomialIdeal(self._field_ring(), [self._field_ring()(g) for g in self._gens])
        # (each cap is checked before the work it bounds: the hardening review's
        # HARD-11A-1, where ideal([x^1000000 - 1, y]).variety(RR) took 8 s and
        # 1 GB before the point count was read)
        refuse = "variety over %r of an ideal with more than %d points is not available in sagebrush yet" % (ring, _VARIETY_MAX_POINTS)
        if I.dimension() != 0:
            raise ValueError("The dimension of the ideal is %d, but it should be 0" % I.dimension())
        R2 = I._ring
        G = None
        if ring is qb.QQbar or ring is qb.AA:
            L = R2.change_ring(order="lex")
            G = groebner_basis([MPolynomial(L, g._d) for g in I._gens], L)
            shape = _lex_shape(G, L)
            if shape is not None:
                chi, lifts = shape
                return self._lift_points(ring, chi, lifts, lex=True)
        gens = list(I._gens)
        for i in range(R2._n):
            others = [R2.gen(j) for j in range(R2._n) if j != i]
            for g in I.elimination_ideal(others)._gens:
                if not g._d or g.is_constant():
                    continue
                if g.degree(R2.gen(i)) > _VARIETY_MAX_ELIMINANT:
                    raise NotImplementedError(refuse)
                h = _sqf_part(g, R2, i)
                # (more distinct values of one coordinate than points allowed)
                if h.degree(R2.gen(i)) > _VARIETY_MAX_POINTS:
                    raise NotImplementedError(refuse)
                gens.append(h)
        I = MPolynomialIdeal(R2, list(reversed(MPolynomialIdeal(R2, gens)._groebner())))
        try:
            B = I.normal_basis(_limit=_VARIETY_MAX_POINTS)
        except NotImplementedError:
            raise NotImplementedError(refuse) from None
        D = len(B)
        if D == 0:
            return []
        Q = I._ring
        index = {next(iter(b._d)): k for k, b in enumerate(B)}

        def coords(f):
            v = [_F(0)] * D
            for e, c in I.reduce(f)._d.items():
                v[index[e]] = _F(c)
            return v
        n = Q._n
        xs = [coords(Q.gen(i)) for i in range(n)]
        one = coords(Q(1))

        def project(t):
            M = [coords(t * b) for b in B]  # column j: t * B[j]
            P = [one]
            for _ in range(D):
                v = P[-1]
                P.append([sum(M[j][r] * v[j] for j in range(D)) for r in range(D)])
            V = [[P[k][r] for k in range(D)] for r in range(D)]
            return _solve_columns(V, [P[D]] + xs)

        # Try the last coordinate separately to keep roots of unity in
        # their cyclotomic field. If it fails, keep all finite projections:
        # each pair of points collides for at most n-1 values of c.
        sol = project(Q.gen(n - 1)) if ring is qb.QQbar else None
        if sol is None:
            for c in range(1, min((n - 1) * D * (D - 1) // 2 + 2, _VARIETY_MAX_TRIES + 1)):
                sol = project(sum((c ** i) * Q.gen(i) for i in range(n)))
                if sol is not None:
                    break
        if sol is None:
            if (n - 1) * D * (D - 1) // 2 + 1 > _VARIETY_MAX_TRIES:
                raise NotImplementedError("variety over %r: no separating linear form among the first %d tried" % (ring, _VARIETY_MAX_TRIES))
            raise RuntimeError("internal error: no separating linear form found")
        chi = [-a for a in sol[0]] + [_F(1)]  # t^D - sum a_k t^k
        return self._lift_points(ring, chi, sol[1:], lex=False, basis=G)

    def _lift_points(self, ring, chi, coords, lex, basis=None):
        """Lift each distinct root, keeping all coordinates in its field."""
        import _sage_qqbar as qb
        from _sage_matrix import _numeric_field_kind
        kind = _numeric_field_kind(ring)
        gens = self._ring.change_ring(ring).gens()
        n = len(gens)
        out = []
        factors = qb._factor(qb._primitive(chi))
        if lex:
            # Primitive integral factors, then the roots of each factor.
            factors.sort(key=lambda t: (len(t[0]), list(reversed(t[0]))))
        for gc, _ in factors:
            rems = [_poly_rem(r, gc) for r in coords]
            if kind is not None:
                for pt in _numeric_points(gc, rems, ring, kind):
                    out.append(_VarietyPoint({gens[i]: pt[i] for i in range(n - 1, -1, -1)}))
                continue
            try:
                for z in qb._roots_of(gc, digits=60):
                    if ring is qb.AA and not z._is_real_gen():
                        continue
                    pt = _VarietyPoint()
                    for i in range(n - 1, -1, -1):
                        r = rems[i]
                        # A linear factor has constant remainders. For a
                        # higher degree factor share the isolating disk.
                        v = z if r == [0, 1] else qb.AlgebraicNumber(z._gen, r)
                        pt[gens[i]] = ring(_clean_algebraic(v))
                    out.append(pt)
            except ArithmeticError:
                # (QQbar's isolation of a generator with large coefficients)
                raise NotImplementedError("variety over %r of this ideal (the generators of its points could not be isolated) is not available in sagebrush yet" % (ring,)) from None
        if lex:
            return out
        try:
            if basis is not None:
                # The roots of each successive equation, real first. A
                # complex lift does not move its real parent to the end.
                out.sort(key=lambda p: [(not p[g]._is_real(), p[g]) for g in reversed(gens)])
                return _order_branches(basis, gens, out)

            def key(d):
                k = []
                for g in reversed(gens):
                    z = complex(d[g])
                    k += [z.real, z.imag]
                return any(k[1::2]), k
            out.sort(key=key)
        except ArithmeticError:
            raise NotImplementedError("variety over %r of this ideal (its points could not be compared) is not available in sagebrush yet" % (ring,)) from None
        return out


class _VarietyPoint(dict):
    """A point indexed by polynomial generators or their names. A key is
    converted to the points' ring first, as in Sage, whose hashes differ
    between QQ[x] and AA[x]."""
    _latex_container = True

    def __init__(self, *args):
        dict.__init__(self, *args)
        self._ring = next(iter(self)).parent() if self else None

    def _key(self, key):
        R = self._ring
        if R is None:
            return key
        if not isinstance(key, str):
            try:
                return R(key)
            except (TypeError, ValueError, AttributeError, RuntimeError):
                pass
        for g in R.gens():
            if str(g) == key if isinstance(key, str) else g == key:
                return g
        return key

    def __getitem__(self, key):
        return dict.__getitem__(self, self._key(key))

    def __contains__(self, key):
        return dict.__contains__(self, self._key(key))

    def __setitem__(self, key, value):
        if self._ring is None and not isinstance(key, str):
            self._ring = key.parent()
        dict.__setitem__(self, self._key(key), value)

    def __delitem__(self, key):
        dict.__delitem__(self, self._key(key))

    def pop(self, key, *default):
        return dict.pop(self, self._key(key), *default)

    def setdefault(self, key, default=None):
        return dict.setdefault(self, self._key(key), default)

    def update(self, *args, **kwds):
        for k, v in dict(*args, **kwds).items():
            self[k] = v


def _order_branches(G, gens, points):
    """Group whole points by the successive rational factors of a lex
    basis. A factor choice applies to all its conjugates. Reduce the next
    equation modulo that choice before factoring: e.g. x^2-x+y-y^2
    becomes x^2-x+y-2 over y^2-2, a single branch over QQ.
    """
    from functools import cmp_to_key

    def compare(f, g):
        d = f - g
        return (1 if d._leading()[1] > 0 else -1) if d._d else 0

    def order(basis, rows, i):
        if len(rows) < 2:
            return rows
        # Zero-dimensionality gives a pure leading power of each variable.
        powers = {}
        for h in basis:
            e = h._leading()[0]
            if sum(e) == max(e):
                powers[e.index(max(e))] = h
        for j in range(i, -1, -1):
            f = powers[j]
            if f._leading()[0][j] == 1:
                continue
            factors = list(f.factor())
            if len(factors) == 1 and factors[0][1] == 1:
                continue
            result = []
            for h in sorted((h for h, _ in factors), key=cmp_to_key(compare)):
                group, rest = [], []
                for p in rows:
                    if _evaluate(h, [p[g] for g in gens]):
                        rest.append(p)
                    else:
                        group.append(p)
                if j and len(group) > 1:
                    group = order(groebner_basis(basis + [h], f._ring), group, j - 1)
                result.extend(group)
                rows = rest
                if not rows:
                    break
            if rows:
                raise ArithmeticError("variety point does not satisfy a branch factor")
            return result
        return rows

    return order(G, points, len(gens) - 1)


def _lex_shape(G, L):
    """Read a reduced lex basis x_i - h_i(t), f(t), t the last variable.
    In this case t already separates the points, even if f has multiple
    roots. Other bases use the general rational univariate representation.
    """
    n = L._n
    if not n or len(G) != n:
        return None
    for i, g in enumerate(G[:-1]):
        e, _ = g._leading()
        if e[i] != 1 or sum(e) != 1:
            return None
    f = G[-1]
    d = f._leading()[0][-1]
    if not d or d > _VARIETY_MAX_POINTS:
        return None
    # Reducedness leaves only powers of t of degree below d in each tail.
    coords = []
    for g in G[:-1]:
        lead, lc = g._leading()
        h = [_F(0)] * d
        for e, c in g._d.items():
            if e != lead:
                h[e[-1]] = -c / lc
        coords.append(h)
    return f.univariate_polynomial().list(), coords + [[0, 1]]


def _clean_algebraic(v):
    """v with a part that is exactly 0 dropped, and a part that is exactly a
    small rational replaced by it (tested exactly), so that a coordinate
    prints as Sage's does: -1.414213562373095? and -1*I, not
    -1.414213562373095? + 0.?e-18*I and 0.?e-18 - 1.000000000000000?*I. Left
    as it is when an exact test fails."""
    import _sage_qqbar as qb

    # Computing an exact real or imaginary part can require a compositum.
    # Neither part needs cleaning when both intervals already exclude zero.
    if v._is_real_gen() or all(iv.lo > 0 or iv.hi < 0 for iv in (v._civ.re, v._civ.im)):
        return v

    def rat(a):
        try:
            q = _F(float(a)).limit_denominator(10 ** 9)
        except (OverflowError, ValueError):
            return a
        return qb.QQbar(q) if a == q else a
    try:
        # Neither component can vanish if its disk misses both axes.
        x, y, err = v._ball(20)
        if abs(x) > err and abs(y) > err:
            return v
        im = v.imag()
        if im == 0:
            return qb.QQbar(rat(v.real()))
        re = v.real()
        if re == 0:
            z = qb.QQbar.gen() * rat(im)
            z._explicit_unit = True
            return z
        return v
    except ArithmeticError:
        return v


_VARIETY_MAX_POINTS = 100
# (an eliminant's degree before its squarefree part is taken, and the tries
# for a separating linear form)
_VARIETY_MAX_ELIMINANT = 4096
_VARIETY_MAX_TRIES = 32


def _algebraic_target(ring):
    """Whether variety(ring) goes through the exact algebraic points: AA,
    QQbar and the real and complex fields (RR, RealField(p), RDF, CC,
    ComplexField(p), CDF)."""
    import _sage_qqbar
    if ring is _sage_qqbar.AA or ring is _sage_qqbar.QQbar:
        return True
    from _sage_matrix import _numeric_field_kind
    return _numeric_field_kind(ring) is not None


def _poly_rem(c, g):
    """c modulo g (rational coefficient lists, constant first)."""
    c = [_F(x) for x in c]
    g = [_F(x) for x in g]
    while len(g) > 1 and g[-1] == 0:
        g.pop()
    d = len(g) - 1
    while len(c) - 1 >= d and c:
        if c[-1] == 0:
            c.pop()
            continue
        q = c[-1] / g[-1]
        k = len(c) - 1 - d
        for j in range(d + 1):
            c[k + j] -= q * g[j]
        c.pop()
    return c or [_F(0)]


def _numeric_points(g, rems, ring, kind):
    """For each root theta of the irreducible g (rational coefficients) that
    the ring keeps (real roots for a real field), the coordinates
    rems[i](theta) in the ring, correctly rounded. A coordinate that is
    rational (a constant remainder, 0 included) is exact. The others are
    evaluated exactly at a decimal approximation of theta (certified to its
    digits), with digits doubled until the derivative bound puts the error
    below 2^-(p+10) of the value and both ends of the certified interval
    round to the same number of the ring (Ziv's test: the 1-ulp guarantee
    alone could round a value just above a midpoint down, astra's
    DOC-6D8-1). An irrational coordinate is never a midpoint, so this ends;
    a real or imaginary part that is rational is computed exactly instead.
    Refused beyond 20000 digits."""
    import _sage_qqbar as qb
    from _sagebrush_lib import nf
    sa = _sa()
    gi = [int(x) for x in qb._primitive(g)]
    prec = int(ring.prec()) if hasattr(ring, "prec") else 53
    # (checked before 2^-(prec+10) is built: the hardening review's HARD-11A-2)
    if prec * 30103 // 100000 + 20 > 20000:
        raise NotImplementedError("variety over %r: the points could not be evaluated to its precision within 20000 digits" % (ring,))
    eps = _F(1, 2 ** (prec + 10))
    complex_ring = kind == "complex"
    R = sa.RealField(prec) if complex_ring and type(ring).__name__ != "ComplexDoubleField_" else None

    def conv(re, im):
        if not complex_ring:
            return ring(re)
        if R is None:
            return ring(float(re), float(im))
        return ring(R(re), R(im))

    def rnd(v):
        """v (a rational) rounded to the precision of the ring's parts."""
        if not complex_ring:
            return ring(v)
        return float(v) if R is None else R(v)
    alg = []  # the exact roots of g (qqbar), computed when first needed

    def exact_part(tr, ti, r, part):
        """The real (part 0) or imaginary (part 1) part of r(theta), theta
        the root of g nearest (tr, ti), if it is rational (0 included);
        None if it is not, or if qqbar cannot tell."""
        try:
            if not alg:
                alg.extend(qb._roots_of(gi, qb.AlgebraicNumber))
            z = min(alg, key=lambda z: abs(z._gen.z[0] - tr) + abs(z._gen.z[1] - ti))
            v = qb.AlgebraicNumber(z._gen, r)
            w = v.real() if part == 0 else v.imag()
            if w == 0:
                return _F(0)
            m = w._minpoly_coeffs()
            return _F(-m[0], m[1]) if len(m) == 2 else None
        except ArithmeticError:
            return None
    digits = max(30, prec * 30103 // 100000 + 20)
    while True:
        if digits > 20000:
            raise NotImplementedError("variety over %r: the points could not be evaluated to its precision within 20000 digits" % (ring,))
        rts = nf.complex_roots(gi, digits)
        pts, ok = [], True
        for re_s, im_s, _ in rts:
            real_root = im_s == "0"
            if not complex_ring and not real_root:
                continue
            tr, ti = _F(re_s), _F(im_s)
            mod = abs(tr) + abs(ti)
            delta = mod * _F(10) ** (1 - digits) + _F(10) ** (-digits)
            pt = []
            for r in rems:
                if len(r) == 1:
                    pt.append(conv(r[0], _F(0)))
                    continue
                vr, vi = _F(0), _F(0)
                for cf in reversed(r):  # Horner, exact
                    vr, vi = vr * tr - vi * ti + cf, vr * ti + vi * tr
                bound = sum(k * abs(cf) * (mod + delta) ** (k - 1) for k, cf in enumerate(r) if k) * delta
                # each part to 2^-(p+10) of itself: a real root's coordinates
                # are real (and nonzero: r is not 0 modulo the minimal g); a
                # part too small to certify is tested exactly
                comps = [vr] if real_root else [vr, vi]
                vals = []
                for part, c in enumerate(comps):
                    if bound <= eps * abs(c) and rnd(c - bound) == rnd(c + bound):
                        vals.append(c)
                        continue
                    q = exact_part(tr, ti, r, part) if not real_root else None
                    if q is not None:
                        vals.append(q)
                    else:
                        ok = False
                        break
                if not ok:
                    break
                pt.append(conv(vals[0], vals[1] if len(vals) > 1 else _F(0)))
            if not ok:
                break
            pts.append(pt)
        if ok:
            return pts
        digits *= 2


def _solve_columns(V, rhs):
    """Solutions x of V x = b for each column b in rhs (exact rationals,
    V square), or None if V is singular."""
    n = len(V)
    A = [list(V[i]) + [b[i] for b in rhs] for i in range(n)]
    for col in range(n):
        piv = next((r for r in range(col, n) if A[r][col] != 0), None)
        if piv is None:
            return None
        A[col], A[piv] = A[piv], A[col]
        pv = A[col][col]
        A[col] = [x / pv for x in A[col]]
        for r in range(n):
            if r != col and A[r][col] != 0:
                f = A[r][col]
                A[r] = [x - f * y for x, y in zip(A[r], A[col])]
    return [[A[i][n + k] for i in range(n)] for k in range(len(rhs))]


def _sortkey(v):
    try:
        return (0, float(v), 0)
    except (TypeError, ValueError):
        try:
            z = complex(v)
            return (1, z.real, z.imag)
        except (TypeError, ValueError):
            return (2, repr(v), 0)


def _roots_in(h, i, ring, native=False):
    """The roots in ring of the univariate polynomial h in variable i."""
    from _sage_poly import _admit_terms
    _admit_terms(max(e[i] for e in h._d) + 1, "Converting a variety eliminant to a dense polynomial")
    U = h.univariate_polynomial()
    roots = U.roots(ring)
    if native:
        # In a number-field ideal, linear factors are ordered by the
        # degree and leading coefficient of the root in the power basis.
        # Multiplicity breaks ties, largest first. Further ties depend
        # on the factorization order, which the field embedding cannot
        # recover (even for a and a+1).
        def key(pair):
            r, m = pair
            c = r.list()
            while len(c) > 1 and not c[-1]:
                c.pop()
            return len(c), -c[-1], -m
        roots.sort(key=key)
        if any(key(a) == key(b) for a, b in zip(roots, roots[1:])):
            raise NotImplementedError("variety order for tied number field factors is not implemented")
    roots = [r for r, _ in roots]
    if not native and _is_number_field(ring) and getattr(ring, "_exact_root", None) is not None:
        def key(r):
            value = 0
            for c in reversed(r.list()):
                value = value * ring._exact_root + c
            return value
        roots.sort(key=key, reverse=True)
    return roots


def ideal(*gens):
    """The ideal generated by the given polynomials.

    EXAMPLES::

        sage: R.<a,b,c> = QQ[]
        sage: ideal(a, b^2, b^3 + c^3)
        Ideal (a, b^2, b^3 + c^3) of Multivariate Polynomial Ring in a, b, c over Rational Field

    Generators of several rings are taken to their common ring::

        sage: ideal(a, ZZ['a'].gen() + 10, 1/2).ring() is R, ideal(1, a).gens(), ideal(a, a/b).gens()
        (True, [1, a], (1,))
        sage: ideal(a, GF(7)['a'].gen())
        Traceback (most recent call last):
        ...
        TypeError: R must be a commutative ring
    """
    if len(gens) == 1 and isinstance(gens[0], (list, tuple)):
        gens = gens[0]
    gens = list(gens)
    if len(gens) > 1:
        # (the ring where all of them meet: 0 + 0 + ... of their parents' zeros)
        try:
            z = None
            for g in gens:
                z = g - g if z is None else z + (g - g)
            P = _sa().parent(z)
            gens = [z + g for g in gens]
        except (TypeError, NotImplementedError):
            raise TypeError("R must be a commutative ring") from None
        if isinstance(P, type):
            P = _sa().ZZ
        if _is_fraction(z) or P is _sa().QQ or _ring_kind(P) in ("mod", "ff") and P.is_field():
            return _frac_more()._field_ideal(P, gens)
        if hasattr(P, "ideal"):
            return P.ideal(*gens)
    for g in gens:
        P = _number_parent(g)
        if _is_fraction(g) or P is _sa().QQ or P is not None and _ring_kind(P) in ("mod", "ff") and P.is_field():
            return _frac_more()._field_ideal(g.parent(), gens)
        if isinstance(g, MPolynomial):
            z = g._ring.zero()
            for h in gens:
                if isinstance(h, MPolynomial) and h._ring is z._ring:
                    continue
                t = _operands(z, h)
                if t:
                    z = t[0]
                elif t is not None or isinstance(h, MPolynomial):
                    raise TypeError("R must be a commutative ring")
            return z._ring.ideal([_into(z._ring, h) if isinstance(h, MPolynomial) else h for h in gens])
        if hasattr(g, "parent") and hasattr(g.parent(), "ideal"):
            return g.parent().ideal(*gens)
    raise TypeError("cannot make an ideal of %r" % (gens,))


Ideal = ideal


# ------------------------------------------- affine plane curves over QQ

def _affine_dimension(n):
    """A dimension must be an index and coerce to a Sage integer."""
    from _parents import _numpy_kind
    from _sage_ff import IntegerMod
    if not hasattr(type(n), "__index__"):
        name = type(n).__name__
        kind = _sa()._real_kind(n)
        if kind == "rr":
            name = "sage.rings.real_mpfr." + ("RealLiteral" if name.startswith("_RealLiteral") else "RealNumber")
        elif kind == "rdf":
            name = "sage.rings.real_double_element_gsl.RealDoubleElement_gsl"
        elif _numpy_kind(type(n)):
            name = "numpy." + name
        raise TypeError("'%s' object cannot be interpreted as an integer" % name)
    index = n if isinstance(n, int) else n.__index__()
    if not isinstance(index, int):
        raise TypeError("__index__ returned non-int (type %s)" % type(index).__name__)
    if n < 0:
        raise ValueError("n (=%s) must be nonnegative" % n)
    if not (isinstance(n, (int, _F, IntegerMod)) or _numpy_kind(type(n)) == "int" or hasattr(n, "_integer_")):
        raise TypeError("unable to coerce %s to an integer" % type(n))
    return index


def AffineSpace(n, R=None, names="x", **kwds):
    """The affine plane over QQ with the given coordinate names."""
    from _sage_poly import ring_names
    if n is _sa().QQ:
        # The reversed (base, dimension) form dispatches on integer types.
        if not isinstance(R, int):
            raise TypeError("'RationalField_with_category' object cannot be interpreted as an integer")
        n, R = R, n
    if R is _sa().QQ:
        n = _affine_dimension(n)
    if R is not _sa().QQ or n != 2 or kwds:
        raise NotImplementedError("AffineSpace is available only for the affine plane over QQ")
    ring = MPolynomialRing(R, 2, ring_names("x" if names is None else names, 2))
    return _AffinePlane._from_ring(ring, update=False)


class _CoordinateSpace:
    _spaces = {}

    @classmethod
    def _from_ring(cls, ring, update=True):
        # Term order belongs to the coordinate ring, not the space. A
        # polynomial supplies a new ring even for an existing space, but
        # looking up the space by name must leave its current ring alone.
        key = (cls, ring.ngens(), ring.base_ring(), ring.variable_names())
        if key not in cls._spaces:
            cls._spaces[key] = cls(ring)
        elif update:
            cls._spaces[key]._ring = ring
        return cls._spaces[key]

    def __init__(self, ring):
        self._ring = ring

    def __eq__(self, other):
        return (type(self) is type(other) and self.base_ring() == other.base_ring()
                and self._ring.variable_names() == other._ring.variable_names())

    def __hash__(self):
        return hash((self.base_ring(), self._ring.variable_names()))

    def base_ring(self):
        return self._ring.base_ring()

    def coordinate_ring(self):
        return self._ring

    def variable_names(self):
        return self._ring.variable_names()

    def dimension_relative(self):
        return self.dimension()

    def gens(self):
        return self._ring.gens()

    def _first_ngens(self, k):
        return self.gens()[:k]


class _AffinePlane(_CoordinateSpace):
    def __repr__(self):
        return "Affine Space of dimension 2 over %r" % self.base_ring()

    def dimension(self):
        return self._ring.ngens()


class _ProjectiveSpace(_CoordinateSpace):
    def __repr__(self):
        return "Projective Space of dimension 1 over %r" % self.base_ring()

    def dimension(self):
        return self._ring.ngens() - 1


class _ProjectiveLine:
    """The whole projective line, cut out by zero homogeneous equations."""
    def __init__(self, I):
        self._ideal = I
        self._ambient = _ProjectiveSpace._from_ring(I.ring())

    def __repr__(self):
        return "Projective Line over %r" % self.base_ring()

    def __eq__(self, other):
        return isinstance(other, _ProjectiveLine) and self._ambient == other._ambient

    def __hash__(self):
        return hash(self._ambient)

    def dimension(self):
        return self._ambient.dimension()

    def base_ring(self):
        return self._ambient.base_ring()

    def ambient_space(self):
        return self._ambient

    def coordinate_ring(self):
        return self._ideal.ring()

    def defining_ideal(self):
        return self._ideal

    def defining_polynomial(self):
        return self._ideal.gen(0)

    def defining_polynomials(self):
        return tuple(self._ideal.gens())


def Curve(F, A=None):
    """A plane curve over QQ, or the projective line for zero homogeneous equations."""
    equations = F if isinstance(F, (tuple, list)) else [F]
    # Check every input before building an ideal or updating a named space.
    if ((isinstance(A, _CoordinateSpace) and not A.coordinate_ring().term_order().is_global())
            or any(isinstance(g, MPolynomial) and not g.parent().term_order().is_global() for g in equations)):
        raise NotImplementedError("curves require a global term order")
    if A is not None:
        if not isinstance(A, (_AffinePlane, _ProjectiveSpace)):
            raise TypeError("ambient space must be either an affine or projective space")
        if any(isinstance(g, (int, _F)) or g.parent() != A.coordinate_ring() for g in equations):
            raise TypeError("need a list of polynomials of the coordinate ring of %s" % A)
        if isinstance(A, _ProjectiveSpace):
            if any(equations):
                raise TypeError("%s does not define a curve in one-dimensional projective space" % (equations,))
            return _ProjectiveLine(A.coordinate_ring().ideal(equations))
    elif isinstance(F, (tuple, list)):
        if not any(isinstance(g, MPolynomial) for g in F):
            raise TypeError("universe of F must be a multivariate polynomial ring")
        if all(g.is_homogeneous() and g.parent().ngens() == 2 for g in F):
            R = F[0].parent()
            if R.base_ring() is _sa().QQ and not any(F):
                if any(g.parent().base_ring() is not R.base_ring()
                       or g.parent().variable_names() != R.variable_names() for g in F):
                    raise TypeError("universe of F must be a multivariate polynomial ring")
                return _ProjectiveLine(R.ideal(F))
            raise TypeError("%s does not define a curve in one-dimensional projective space" % (F,))
    if len(equations) != 1:
        raise TypeError("need a single nonconstant polynomial to define a plane curve")
    f = equations[0]
    if not isinstance(f, MPolynomial):
        raise TypeError("F (=%s) must be a multivariate polynomial" % (f,))
    R = f.parent() if A is None else A.coordinate_ring()
    if R.ngens() != 2 or R.base_ring() is not _sa().QQ:
        raise NotImplementedError("Curve is available only for affine plane curves over QQ")
    if A is None:
        if not f:
            raise ValueError("defining polynomial of curve must be nonzero")
        A = _AffinePlane._from_ring(R)
    if f.is_constant():
        raise TypeError("need a single nonconstant polynomial to define a plane curve")
    return _PlaneCurve(R.ideal(f), A)


class _PlaneSubscheme:
    def __init__(self, I, ambient):
        self._ideal = I
        self._ambient = ambient

    def _comparison_ideal(self):
        # Term order affects the basis, but is not part of the affine space.
        R = self._ideal.ring()
        S = R.change_ring(order="degrevlex")
        return self._ideal if R == S else self._ideal.change_ring(S)

    def __eq__(self, other):
        return isinstance(other, _PlaneSubscheme) and self._comparison_ideal() == other._comparison_ideal()

    def __hash__(self):
        return hash(self._comparison_ideal())

    def dimension(self):
        return self._ideal.dimension()

    def base_ring(self):
        return self._ambient.base_ring()

    def ambient_space(self):
        return self._ambient

    def defining_ideal(self):
        return self._ideal

    def __repr__(self):
        return "Closed subscheme of %r defined by:\n  %s" % (
            self.ambient_space(), ",\n  ".join(map(repr, self._ideal.gens())))

    def irreducible_components(self):
        """The reduced components over QQ, in order of their defining equations."""
        from functools import cmp_to_key
        from _sage_matrix import _Sequence
        I = self._ideal
        R = I.ring()
        gens = I.gens()
        # Sage also reports the closed points of the residual ideal,
        # including embedded points on the common curve components.
        h = gens[0]
        for g in gens[1:]:
            h = h.gcd(g)
        parts = [[_primitive_int(p)] for p, _ in h.factor()]
        if len(gens) > 1:
            J = R.ideal([_exact_div(g, h) for g in gens])
            for P in _closed_points(J):
                parts.append([_primitive_int(g) for g in reversed(P.groebner_basis())])

        def compare(a, b):
            # Compare polynomials by the leading coefficient of the difference.
            for f, g in zip(a, b):
                d = f - g
                if d:
                    return -1 if d._leading()[1] < 0 else 1
            return len(a) - len(b)

        # Keep the normalization from the original ideal, but construct and
        # order the components in the plane's current coordinate ring.
        S = self._ambient.coordinate_ring()
        if S is not R:
            parts = [[S(g) for g in part] for part in parts]
        parts.sort(key=cmp_to_key(compare))
        return _Sequence([_PlaneSubscheme(S.ideal(part), self._ambient) for part in parts])


class _PlaneCurve(_PlaneSubscheme):
    def defining_polynomial(self):
        return self._ideal.gen(0)

    def __repr__(self):
        return "Affine Plane Curve over %r defined by %r" % (
            self._ideal.ring().base_ring(), self.defining_polynomial())

    def _check_plane(self, other, ring_error):
        if not isinstance(other, _PlaneCurve):
            raise NotImplementedError("curve operations require the same affine plane over QQ")
        if self._ambient != other._ambient:
            raise ValueError("other (=%s) must be in the same ambient space as self" % other)
        if self._ideal.ring() != other._ideal.ring():
            raise TypeError(ring_error)

    def __add__(self, other):
        self._check_plane(other, "Intersection is only available for ideals of the same ring.")
        # Choose the sign in degree reverse lexicographic order even when
        # the result is displayed in a lexicographic coordinate ring.
        f = self.defining_polynomial().lcm(other.defining_polynomial())
        R = self._ambient.coordinate_ring()
        return Curve(R(_primitive_int(f, key=_order_key("degrevlex"))), self._ambient)

    def intersection(self, other):
        self._check_plane(other, "right must be a system over same ring as self.")
        R = self._ambient.coordinate_ring()
        I = R.ideal(self.defining_polynomial(), other.defining_polynomial())
        return _PlaneSubscheme(I, self._ambient)


def _closed_points(I):
    """Maximal ideals of a finite plane scheme over QQ, by the shape lemma."""
    if I.is_one():
        return
    R = I.ring()
    x, y = R.gens()
    L = R.change_ring(order="lex")
    u, v = L.gens()
    J = I.radical()
    # For a separating coordinate v = y + c*x the reduced lex basis is
    # [u - a(v), b(v)]. Each pair of geometric points excludes at most one
    # c, so successive integers must reach this shape. Each irreducible
    # factor of b cuts out one closed point in the original coordinates.
    c = 0
    while True:
        K = J.change_ring(L) if not c else L.ideal([g(u, v - c*u) for g in J.gens()])
        G = K.groebner_basis()
        if len(G) == 2 and G[0].lm() == u and G[1].degree(u) == 0:
            for p, _ in G[1].factor():
                yield J + R.ideal(p(x, y + c*x))
            return
        c += 1


# ------------------------------------------- benchmark families (sage.rings.ideal)

def _homog_last(f, k):
    """f homogenized with the variable k (each term times x_k to the
    missing degree)."""
    R = f._ring
    if not f._d:
        return f
    D = max(sum(e) for e in f._d)
    dom = R._dom
    out = {}
    for e, c in f._d.items():
        t = list(e)
        t[k] += D - sum(e)
        t = tuple(t)
        out[t] = dom._add(out[t], c) if t in out else c
    return MPolynomial(R, {e: c for e, c in out.items() if c})


def Cyclic(R, n=None, homog=False, singular=None):
    """The cyclic n-roots ideal in the first n variables of R: the
    elementary-like cyclic sums sum_i x_i x_(i+1) ... x_(i+k-1), k < n, and
    x_0 ... x_(n-1) - 1 (homogenized with the n-th variable if homog).

    EXAMPLES::

        sage: P.<a,b,c> = PolynomialRing(QQ, 3, order='lex')
        sage: sage.rings.ideal.Cyclic(P)
        Ideal (a + b + c, a*b + a*c + b*c, a*b*c - 1) of Multivariate Polynomial Ring in a, b, c over Rational Field
        sage: S.<x,y,z,h> = QQ[]
        sage: sage.rings.ideal.Cyclic(S, 3, homog=True)
        Ideal (x + y + z, x*y + x*z + y*z, x*y*z - z^3) of Multivariate Polynomial Ring in x, y, z, h over Rational Field
        sage: T = PolynomialRing(GF(32003), 'x', 6)
        sage: len(sage.rings.ideal.Cyclic(T).groebner_basis())
        45
    """
    n = R.ngens() if n is None else int(n)
    if n > R.ngens():
        raise ArithmeticError("n must be <= R.ngens()")
    v = R.gens()[:n]
    F = []
    for k in range(1, n):
        s = R.zero()
        for i in range(n):
            m = R.one()
            for j in range(k):
                m = m * v[(i + j) % n]
            s = s + m
        F.append(s)
    m = R.one()
    for x in v:
        m = m * x
    F.append(m - 1)
    if homog:
        F = [_homog_last(f, n - 1) for f in F]
    return R.ideal(F)


def Katsura(R, n=None, homog=False, singular=None):
    """The Katsura ideal in the first n variables u_0 ... u_(n-1) of R:
    u_0 + 2 (u_1 + ... + u_(n-1)) - 1 and sum_l u_|l| u_|m-l| - u_m for
    m < n - 1 (u_k = 0 for k >= n), homogenized with the n-th variable if
    homog.

    EXAMPLES::

        sage: R.<x,y,z,w> = QQ[]
        sage: sage.rings.ideal.Katsura(R)
        Ideal (x + 2*y + 2*z + 2*w - 1, x^2 + 2*y^2 + 2*z^2 + 2*w^2 - x, 2*x*y + 2*y*z + 2*z*w - y, y^2 + 2*x*z + 2*y*w - z) of Multivariate Polynomial Ring in x, y, z, w over Rational Field
        sage: sage.rings.ideal.Katsura(R, 3, homog=True)
        Ideal (x + 2*y + z, x^2 + 2*y^2 - x*z + 2*z^2, 2*x*y + y*z) of Multivariate Polynomial Ring in x, y, z, w over Rational Field
        sage: K = PolynomialRing(GF(32003), 'x', 8)
        sage: len(sage.rings.ideal.Katsura(K).groebner_basis())
        74
    """
    n = R.ngens() if n is None else int(n)
    if n > R.ngens():
        raise ArithmeticError("n must be <= R.ngens()")
    v = R.gens()[:n]

    def u(i):
        i = abs(i)
        return v[i] if i < n else R.zero()
    F = [v[0] + 2 * sum((v[i] for i in range(1, n)), R.zero()) - 1]
    for m in range(n - 1):
        s = R.zero()
        for l in range(-(n - 1), n):
            s = s + u(l) * u(m - l)
        F.append(s - u(m))
    if homog:
        F = [_homog_last(f, n - 1) for f in F]
    return R.ideal(F)


def FieldIdeal(R):
    """The ideal (x^q - x for x in the variables) of R over GF(q), whose
    variety is every point.

    EXAMPLES::

        sage: sage.rings.ideal.FieldIdeal(PolynomialRing(GF(3), 'u,v'))
        Ideal (u^3 - u, v^3 - v) of Multivariate Polynomial Ring in u, v over Finite Field of size 3
    """
    q = R.base_ring().order()
    return R.ideal([x ** q - x for x in R.gens()])


# The most sum quotients R/(I + J) a quotient ring keeps for reuse
_PUSHOUT_CACHE = 8


class QuotientRing_:
    """R/I for a multivariate polynomial ring R over a field and an ideal I:
    an element is its normal form modulo I. (Operands, division and ideals
    are in _sage_quotient, loaded on first use.)"""

    def __getitem__(self, names):
        """A ring over this one: S['w'] and S[['w']].

        EXAMPLES::

            sage: R.<x,y> = QQ[]; R.quotient(x^2 - y)[['w']]
            Power Series Ring in w over Quotient of Multivariate Polynomial Ring in x, y over Rational Field by the ideal (x^2 - y)
        """
        import _sage_poly
        return _sage_poly._bracket_ring(self, names)

    def __init__(self, R, I, names=None):
        self._R, self._I = R, I
        if names is None:
            names = [n + "bar" for n in R._names]
        elif isinstance(names, str):
            names = [n.strip() for n in names.split(",")]
        names = list(names)
        if len(names) != R._n:
            raise ValueError("the number of names must equal the number of generators")
        # (the elements are printed as polynomials in these names)
        self._show = MPolynomialRing_(R._base, names, R._order)
        if not _is_poly_ring(R._base):
            I.groebner_basis()

    def __repr__(self):
        return "Quotient of %r by the ideal (%s)" % (self._R, ", ".join(repr(g) for g in self._I._gens))

    def __contains__(self, x):
        return x._Q is self or _member(self, x) if isinstance(x, QuotientRingElement) else _polynomial_member(self._R, x)

    def __call__(self, x=0):
        if _is_poly_ring(self._R._base):
            raise TypeError(_FIELDS_ONLY)
        if isinstance(x, QuotientRingElement):
            if x._Q is self:
                return x
            # (an explicit conversion lifts the representative, as Sage's
            # A(b) does; arithmetic goes through _common instead)
            x = x._f
        if x is None:
            x = 0
        elif isinstance(x, float) and self._R._base.characteristic() and not x.is_integer():
            # (NaN and the infinities too)
            raise TypeError("Could not find a mapping of the passed element to this ring.")
        elif self._R._base.characteristic() and getattr(x, "parent", None) and x.parent() is _sa().QQ \
                and x.denominator() % self._R._base.characteristic() == 0:
            raise ZeroDivisionError("%s has no image in %r" % (x, self._R._base))
        return QuotientRingElement(self, self._I._residue(self._R(x)))

    def _named(self, o):
        """Whether o is no polynomial in several variables, or one whose ring maps here by name."""
        if not isinstance(o, MPolynomial):
            return True
        from _sage_quotient import _named_in
        return _named_in(self, o._ring._names)

    def _symbolic(self):
        """Whether the coefficients are expressions, or polynomials over them."""
        B = self._R._base
        while _nested(B):
            B = _nested(B)[0].base_ring()
        return B is _sa().SR

    def _to_base(self, C):
        """This quotient over the ring C, which its coefficients map to."""
        return self if self._R._base == C else self._over_field(C)

    def ideal(self, *gens):
        """The ideal generated by the elements."""
        from _sage_quotient import QuotientIdeal
        if len(gens) == 1 and isinstance(gens[0], (list, tuple)):
            gens = gens[0]
        return QuotientIdeal(self, gens)

    def _over_field(self, K):
        """This quotient with its coefficients in the larger field K, kept."""
        cache = self.__dict__.setdefault("_extensions", {})
        if K not in cache:
            if len(cache) >= _PUSHOUT_CACHE:
                del cache[next(iter(cache))]
            T = self._R.change_ring(K)
            cache[K] = QuotientRing_(T, MPolynomialIdeal(T, [_into(T, g) for g in self._I._gens]), list(self._show._names))
        return cache[K]

    def __eq__(self, o):
        # (the names the elements are printed in don't count, as in Sage)
        if self is o:
            return True
        return isinstance(o, QuotientRing_) and self._R == o._R and self._I == o._I

    def __hash__(self):
        return hash((tuple(self._R._names), self._I))

    def _cover_compatible(self, Q):
        """Whether polynomials of this quotient's cover have a canonical
        image in Q's: the same variables, in any order (they are matched by
        name), and the same base ring or a map to Q's."""
        R, S = self._R, Q._R
        if sorted(R._names) != sorted(S._names):
            return False
        if R._base == S._base:
            return True
        from _sage_quotient import _coerces
        if _coerces(R._base, S._base):
            return True
        # (GF(4) in GF(16) too)
        try:
            C = _common_base(R._base, S._base)
        except NotImplementedError:
            return False
        return C is not None and C == S._base and C.is_exact() and C.is_field()

    def _take(self, f):
        """The polynomial f of a compatible cover, in this one's."""
        if f._ring._names == self._R._names and f._ring._base == self._R._base:
            return MPolynomial(self._R, f._d)
        return _by_name(self._R, f)

    def _maps_to(self, Q):
        """Whether the canonical map R/I -> R/J exists: I inside J."""
        J = Q._I
        return self._cover_compatible(Q) and all(not J._residue(Q._take(g))._d for g in self._I._gens)

    def _common(self, Q):
        """The parent where an element of self and one of Q meet, through
        the canonical quotient maps, or None, as Sage: the quotient by the
        larger ideal when one contains the other (self's when they are
        equal: Sage picks the left operand's); otherwise, for quotients
        over the same field with the same variable names in the same order,
        the quotient by the sum I + J, unless that is the unit ideal (the
        zero ring)."""
        if Q is self:
            return self
        if Q._maps_to(self):
            return self
        if self._maps_to(Q):
            return Q
        if not (self._R._base == Q._R._base and tuple(self._R._names) == tuple(Q._R._names)
                and tuple(self._show._names) == tuple(Q._show._names)):
            return None
        # (a small cache on self only: at most _PUSHOUT_CACHE pairs, oldest
        # dropped first; an unbounded one on both parents kept every peer
        # and every pushout alive, the hardening review's HARD-ACE-1)
        cache = self.__dict__.setdefault("_pushouts", {})
        hit = cache.get(id(Q))
        if hit is not None and hit[0] is Q:
            return hit[1]
        R = self._R
        gens = list(self._I._gens) + [self._take(g) for g in Q._I._gens]
        # (Sage lists the sum's generators largest first: by degree, then
        # the last variable most significant)
        key = lambda g: max((sum(e), tuple(reversed(e))) for e in g._d) if g._d else (-1, ())
        J = MPolynomialIdeal(R, sorted(gens, key=key, reverse=True))
        if not J._residue(R(1))._d:
            P = None
        else:
            # (with the names both quotients share: R/(x^2) and R/(y^2) named
            # u, v meet in R/(x^2, y^2) named u, v, the correctness review's CORR-3D3-1)
            P = QuotientRing_(R, J, list(self._show._names))
        while len(cache) >= _PUSHOUT_CACHE:
            del cache[next(iter(cache))]
        cache[id(Q)] = (Q, P)
        return P

    def _image(self, a):
        """The image of a (an element of a quotient that maps to this
        one) under the canonical map."""
        if a._Q is self:
            return a
        return QuotientRingElement(self, self._I._residue(self._take(a._f)))

    def gens(self):
        return tuple(self(g) for g in self._R.gens())

    def gen(self, i=0):
        return self.gens()[i]

    def ngens(self):
        return self._R._n

    def cover_ring(self):
        return self._R

    def defining_ideal(self):
        return self._I

    def base_ring(self):
        return self._R._base

    def zero(self):
        return self(0)

    def one(self):
        return self(1)


class _QuadraticQuotient(QuotientRing_):
    def modulus(self):
        return self._I.gen(0).univariate_polynomial()

    def __repr__(self):
        return "Univariate Quotient Polynomial Ring in %s over %r with modulus %s" % (
            self._show._names[0], self.base_ring(), self._I.gen(0))


def _quadratic_quotient_root(base, value, name):
    """The root of x^2 - value in its monic quotient over a residue ring."""
    R = MPolynomialRing_(base, ("x",), TermOrder("degrevlex", 1))
    I = R.ideal(R.gen() ** 2 - R(value))
    # A single monic polynomial is already a Groebner basis for its ideal,
    # also when coefficients lie in a composite residue ring.
    I._gb = I.gens()
    I._gb_proven = True
    Q = _QuadraticQuotient(R, I, (name,))
    # Sage builds this ring on a univariate one, whose text has nonnegative
    # residues (5*sqrt3 + 7 modulo 8, not -3*sqrt3 - 1).
    R._dom.half = Q._show._dom.half = None
    return Q.gen()


class QuotientRingElement:
    """An element of R/I, kept in normal form modulo I.

    EXAMPLES::

        sage: R.<x,y> = QQ[]; q = R.quotient(x^2 - y)(x); I + q, q*(2*I + 1)
        (xbar + I, (2*I + 1)*xbar)
        sage: I^2 + q, I^2*q, q == q + I^2 + 1
        (xbar - 1, -xbar, True)
        sage: SR.var('x') + q
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: 'Symbolic Ring' and 'Quotient of Multivariate Polynomial Ring in x, y over Rational Field by the ideal (x^2 - y)'
    """

    def __init__(self, Q, f):
        self._Q, self._f = Q, f

    def parent(self):
        return self._Q

    def lift(self):
        return self._f

    def _shown(self):
        return MPolynomial(self._Q._show, self._f._d)

    def __repr__(self):
        return repr(self._shown())

    def _latex_(self):
        return self._shown()._latex_()

    def _pair(self, o, op, reflected=False):
        """(parent, a, b): self and o in a common parent.  An element of
        another quotient meets self through the canonical quotient map
        (astra's CORR-3E3-1: it was converted into self's parent, so
        a + b and b + a differed); a number or a polynomial meets it by
        coercion, over the common ring of the coefficients if self's does
        not hold it.  With no such map, Sage's TypeError."""
        t = False
        symbolic = type(o).__name__ == "Expression" and not self._Q._symbolic()
        if symbolic:
            # (No expression meets a quotient but over SR. I, 2*I + 1 and I^2
            # are expressions here, but in Sage elements of QQ(I), which do;
            # so SR(-1), the same expression as I^2, is taken too. Not 1.0*I.)
            try:
                if o._s[:1] in ("n", "z"):
                    o, symbolic = _sa().QuadraticField(-1, "I")(o), False
            except (TypeError, ValueError, ArithmeticError, NotImplementedError):
                pass
        # (an element of the ring of coefficients is a constant here)
        if symbolic:
            pass
        elif isinstance(o, QuotientRingElement) and o._Q != self._Q._R._base:
            if o._Q is self._Q:
                return self._Q, self, o
            P = self._Q._common(o._Q)
            if P is not None:
                return P, P._image(self), P._image(o)
        elif hasattr(o, "_up"):
            return None  # (an ideal)
        elif not _is_fraction(o) and self._Q._named(o):
            t = _operands(self._f, o, op == "==")
            if t is None:
                return None
            if t:
                T, R = t[0].parent(), self._Q._R
                if T == R:
                    return self._Q, self, self._Q(t[1])
                if isinstance(T, MPolynomialRing_) and _ring_kind(T._base) in ("QQ", "mod", "ff", "nf"):
                    # (y in QQ[x,y,z] too, if not z, which Sage takes to a
                    # ring of polynomials in z)
                    if T._names != R._names:
                        T = R if T._base == R._base else R.change_ring(T._base)
                    try:
                        a, b = _into(T, t[0]), _into(T, t[1])
                    except TypeError:
                        a = None
                    if a is not None:
                        P = self._Q if T is R else self._Q._to_base(T._base)
                        return P, P(a), P(b)
        P, Q = "%r" % (self._Q,), _parent_text(o)
        if reflected:
            P, Q = Q, P
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, P, Q))

    def __add__(self, o):
        t = self._pair(o, "+")
        return NotImplemented if t is None else t[0](t[1]._f + t[2]._f)

    def __radd__(self, o):
        t = self._pair(o, "+", True)
        return NotImplemented if t is None else t[0](t[2]._f + t[1]._f)

    def __sub__(self, o):
        t = self._pair(o, "-")
        return NotImplemented if t is None else t[0](t[1]._f - t[2]._f)

    def __rsub__(self, o):
        t = self._pair(o, "-", True)
        return NotImplemented if t is None else t[0](t[2]._f - t[1]._f)

    def __mul__(self, o):
        t = self._pair(o, "*")
        return NotImplemented if t is None else t[0](t[1]._f * t[2]._f)

    def __rmul__(self, o):
        t = self._pair(o, "*", True)
        return NotImplemented if t is None else t[0](t[2]._f * t[1]._f)

    def __neg__(self):
        return self._Q(-self._f)

    def __pow__(self, n):
        if not isinstance(n, int):
            raise TypeError("the exponent must be an integer")
        if n < 0:
            from _sage_quotient import inverse
            return inverse(self) ** -n
        # square and multiply, reducing each product (the powers of the
        # normal form, not of the representative's expansion)
        out, b = self._Q(1), self
        while n:
            if n & 1:
                out = out * b
            n >>= 1
            if n:
                b = b * b
        return out

    def __truediv__(self, o):
        t = self._pair(o, "/")
        if t is None:
            return NotImplemented
        from _sage_quotient import divide
        return divide(t[1], t[2])

    def __rtruediv__(self, o):
        t = self._pair(o, "/", True)
        if t is None:
            return NotImplemented
        from _sage_quotient import divide
        return divide(t[2], t[1])

    def __invert__(self):
        from _sage_quotient import inverse
        return inverse(self)

    inverse_of_unit = __invert__

    def is_unit(self):
        from _sage_quotient import is_unit
        return is_unit(self)

    def __pos__(self):
        return self

    def __eq__(self, o):
        # (symmetric: through the canonical map when there is one, and
        # never equal when the quotients do not meet, as Sage)
        try:
            t = self._pair(o, "==")
        except TypeError:
            return False
        if t is None:
            return NotImplemented if hasattr(o, "_up") else False  # (an ideal of the ring: (self) == o)
        return not (t[1]._f - t[2]._f)._d

    def __ne__(self, o):
        return not self == o

    def __hash__(self):
        return hash(self._f)

    def __bool__(self):
        return bool(self._f._d)

    def is_zero(self):
        return not self._f._d


_INFINITE_RINGS = {}


def InfinitePolynomialRing(base, names=('x',), order='lex'):
    """A polynomial ring with indexed families of variables.

    EXAMPLES::

        sage: S.<a,b> = InfinitePolynomialRing(ZZ, order='lex')
        sage: a[2] + a[5]*b[7]
        a_5*b_7 + a_2
    """
    if base not in (_sa().ZZ, _sa().QQ, _sa().RR) and not _is_prime_field(base):
        raise NotImplementedError("indexed polynomials require ZZ, QQ, RR or a prime field")
    if order not in ("lex", "deglex", "degrevlex"):
        raise NotImplementedError("unknown order for indexed polynomials")
    names = tuple(names)
    if not names:
        raise ValueError("Infinite Polynomial Rings must have at least one generator")
    for name in names:
        if not isinstance(name, str) or not name.isalnum() or not name[0].isalpha():
            raise ValueError("generator names must be alphanumeric strings not starting with a digit, but %s is not" % name)
    if len(set(names)) != len(names):
        raise ValueError("the variable names must be distinct")
    key = (base, names, order)
    if key not in _INFINITE_RINGS:
        _INFINITE_RINGS[key] = _InfiniteRing(base, names, order)
    return _INFINITE_RINGS[key]


class _InfiniteRing:
    def __init__(self, base, names, order):
        self._base, self._names, self._order = base, names, order
        self._gens = tuple(_IndexedVariable(self, name) for name in names)
        self._max_index = -1

    def __repr__(self):
        return "Infinite polynomial ring in %s over %s" % (", ".join(self._names), self._base)

    def gen(self, i=0):
        return self._gens[i]

    def gens(self):
        return self._gens

    def ngens(self):
        return len(self._gens)

    def variable_names(self):
        return self._names

    def characteristic(self):
        return self._base.characteristic()

    def is_field(self):
        return False

    def _first_ngens(self, k):
        return self.gens()[:k]

    def base_ring(self):
        return self._base

    def _finite(self, names):
        # Only variables in use, ordered by family, then decreasing
        # numeric index. Do not cache every intermediate finite ring.
        def key(s):
            family, index = s.rsplit('_', 1)
            return self._names.index(family), -int(index)
        return MPolynomialRing_(self._base, sorted(names, key=key), TermOrder(self._order))

    def __call__(self, x=0):
        if isinstance(x, _InfinitePolynomial):
            if x.parent() is self:
                return x
            x = x._poly
        from _sage_poly import Polynomial
        if isinstance(x, str) and "_" in x:
            family, index = x.rsplit("_", 1)
            if family in self._names and index.isdigit():
                return self.gen(self._names.index(family))[int(index)]
            # Resolve only indexed variables and polynomial operators
            # before passing an expression to the finite ring.
            import re
            x = re.sub(r"([a-zA-Z][a-zA-Z0-9]*)_0+([0-9]+)", r"\1_\2", x)
            names = set(re.findall(r"[a-zA-Z][a-zA-Z0-9]*_[0-9]+", x))
            rest = re.sub(r"[a-zA-Z][a-zA-Z0-9]*_[0-9]+", "0", x)
            if (names and all(n.rsplit("_", 1)[0] in self._names for n in names)
                    and not re.search(r"[^0-9+*^()\s-]", rest)):
                return _InfinitePolynomial(self, self._finite(names)(x))
        try:
            if isinstance(x, (MPolynomial, Polynomial)):
                names = x.parent().variable_names()
                for n in names:
                    family, index = n.rsplit("_", 1)
                    if family not in self._names or not index.isdigit() or str(int(index)) != index:
                        raise ValueError
                return _InfinitePolynomial(self, self._finite(names)(x))
            return _InfinitePolynomial(self, self._finite(())(self._base(x)))
        except (TypeError, ValueError):
            raise ValueError("cannot convert %s into an element of %s" % (x, self)) from None


class _IndexedVariable:
    def __init__(self, ring, name):
        self._ring, self._name = ring, name
        self._variables = {}

    def __repr__(self):
        return self._name + "_*"

    def __str__(self):
        return "Generator for the %s's in %s" % (self._name, self._ring)

    def __getitem__(self, i):
        try:
            if int(i) != i:
                raise ValueError
        except (ValueError, TypeError):
            raise ValueError("the index (= %s) must be an integer" % i) from None
        i = int(i)
        if i < 0:
            raise ValueError("the index (= %d) must be nonnegative" % i)
        # A generator lookup extends the ambient dense index range.
        # Keep only this bound, without materializing intervening names.
        self._ring._max_index = max(i, self._ring._max_index)
        if i not in self._variables:
            R = self._ring._finite(("%s_%d" % (self._name, i),))
            self._variables[i] = _InfinitePolynomial(self._ring, R.gen())
        self._variables[i]._max_index = self._ring._max_index
        return self._variables[i]


class _InfinitePolynomial:
    def __init__(self, ring, poly):
        self._ring, self._poly = ring, poly
        self._max_index = ring._max_index if poly._ring._names else -1

    def parent(self):
        return self._ring

    def __repr__(self):
        return repr(self._poly)

    def __bool__(self):
        return bool(self._poly)

    def __neg__(self):
        return _InfinitePolynomial(self._ring, -self._poly)

    def base_ring(self):
        return self._ring.base_ring()

    def variables(self):
        return tuple(self._ring(str(x)) for x in self._poly.variables())

    def degree(self, x=None):
        if x is None:
            return self._poly.degree()
        if not isinstance(x, _InfinitePolynomial) or x._ring is not self._ring:
            raise TypeError("argument is not coercible to the parent")
        if len(x._poly) != 1 or x._poly.degree() != 1 or x._poly._leading()[1] != 1:
            raise TypeError("argument is not a generator")
        name = str(x)
        if name not in self._poly._ring._names:
            if int(name.rsplit("_", 1)[1]) > self._max_index:
                raise TypeError("argument is not coercible to the parent")
            return _sa().Integer(0 if self else -1)
        return self._poly.degree(name)

    def is_constant(self):
        return self._poly.is_constant()

    def is_zero(self):
        return not self

    def is_one(self):
        return self == 1

    def is_unit(self):
        return self.is_constant() and bool(self) and (self.base_ring().is_field() or self in (1, -1))

    def __hash__(self):
        return hash(self._poly)

    def __pow__(self, n):
        if n < 0:
            raise TypeError("Could not find a mapping of the passed element to this ring.")
        if n != int(n):
            q = _sa().QQ(n)
            d = int(q.denominator())
            if len(self._poly) == 1:
                e, c = self._poly._leading()
                if any(k % d for k in e):
                    raise ValueError("not a 2nd power" if d == 2 else "not a perfect power")
                if c == 1:
                    root = self._poly._mono(tuple(k // d for k in e))
                    return _InfinitePolynomial(self._ring, root ** int(q.numerator()))
            raise NotImplementedError("fractional powers of indexed polynomials")
        return _InfinitePolynomial(self._ring, self._poly ** int(n))

    def _pair(self, other):
        # Coerce coefficients before merging the finite variable sets.
        from _sage_ff import IntegerMod
        S = self._ring
        if isinstance(other, _InfinitePolynomial):
            T, B = other._ring, other.base_ring()
            # An inclusion must preserve the order of the families.
            if len(T._names) > len(S._names):
                S, T = T, S
            it = iter(S._names)
            if S._order != T._order or not all(name in it for name in T._names):
                raise TypeError("different infinite polynomial rings")
            b = other._poly
        else:
            if isinstance(other, str):
                raise TypeError("strings require explicit conversion to an indexed polynomial")
            if isinstance(other, (IntegerMod, _sa().RealNumber)):
                B = other.parent()
            else:
                B = _sa().QQ if isinstance(other, _F) else _sa().ZZ
            b = None
        A = self.base_ring()
        if b is None and B is _sa().QQ and _is_prime_field(A):
            other, B = A(other), A
        if _base_coerces(A, B):
            base = B
        elif _base_coerces(B, A):
            base = A
        else:
            raise TypeError("incompatible coefficient rings")
        if base is not S._base:
            S = InfinitePolynomialRing(base, S._names, S._order)
        a = self._poly
        if b is None:
            if isinstance(other, (int, _F, IntegerMod, _sa().RealNumber)):
                R = a._ring if base is A else S._finite(a._ring._names)
                return S, _map_vars(a, R) if R is not a._ring else a, R(other)
            b = S(other)._poly
        R = S._finite(set(a._ring._names) | set(b._ring._names))
        return S, _map_vars(a, R), _map_vars(b, R)

    def __add__(self, other):
        S, a, b = self._pair(other)
        return _InfinitePolynomial(S, a + b)

    __radd__ = __add__

    def __sub__(self, other):
        return self + (-other)

    def __rsub__(self, other):
        return -self + other

    def __mul__(self, other):
        S, a, b = self._pair(other)
        return _InfinitePolynomial(S, a * b)

    __rmul__ = __mul__

    def __truediv__(self, other):
        S, a, b = self._pair(other)
        if not b:
            raise ZeroDivisionError("division by zero")
        if not b.is_constant():
            raise NotImplementedError("division by a nonconstant indexed polynomial")
        B = S._base if S._base.is_field() else S._base.fraction_field()
        return self * (B(1) / B(b.constant_coefficient()))

    def __eq__(self, other):
        try:
            _, a, b = self._pair(other)
        except (TypeError, ValueError):
            return False
        return a == b

    def _sign(self, other):
        # At the first unequal monomial compare the two coefficients
        # directly. A missing term sorts between negative and positive
        # terms (using balanced representatives over a prime field).
        _, a, b = self._pair(other)
        dom = a._ring._dom
        for e in sorted(a._d.keys() | b._d.keys(), key=a._ring._key, reverse=True):
            x, y = a._d.get(e), b._d.get(e)
            if x is None:
                return 1 if dom._is_negative(y) else -1
            if y is None:
                return -1 if dom._is_negative(x) else 1
            if x != y:
                return 1 if x > y else -1
        return 0

    def __lt__(self, other):
        return self._sign(other) < 0

    def __le__(self, other):
        return self._sign(other) <= 0

    def __gt__(self, other):
        return self._sign(other) > 0

    def __ge__(self, other):
        return self._sign(other) >= 0
