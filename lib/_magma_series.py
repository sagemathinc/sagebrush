"""Magma's univariate series and complex fields. The underlying values
belong to the shared series and multiprecision arithmetic backends."""

import _capacity
import _magma as _m
import _sage_ffsub as _ffsub
import _sage_series as _ss
from _magma import MagmaError, _int, _QQ, _ZZ


def _refuse(what):
    raise _m._AnalyticRefusal(what + " is not supported yet")


def _cost(n, bits):
    return n * (1024 + 32 * ((bits + 7) // 8))


def _admit(n, bits=1):
    """Reserve the dense span, coefficients and working copies before the
    backend can pad an interval or form a large power. Use the same heap
    share as _sage_series._admit_slots, including room for the host objects."""
    need = _cost(n, bits)
    available = _capacity.heap_figure() // 4
    if need > available:
        raise _m._memguard.memory_guard("series arithmetic", need, available, "one series")
    if need >= _m._HEAP_CHECK_BYTES:
        _m._heap_admit(need, "series arithmetic")


def _height(f):
    # Clearing all denominators costs at most the sum of their bit lengths.
    # Allow for summing len(c) products at each convolution too.
    bits = len(f._c).bit_length() + 1
    top = 1
    for c in f._c:
        if isinstance(c, _m._Fraction):
            if c._denominator != 1:
                bits += int(c._denominator).bit_length()
            c = c._numerator
        top = max(top, abs(int(c)).bit_length())
    return bits + top


# (Magma 2.18-5 takes this many terms where an exact series has an infinite answer)
_TERMS = 20


def _terms(f):
    """How many terms an infinite answer made from the exact series f has: 20, or as many as f's."""
    return max(_TERMS, len(f._c))


def _error(name, words):
    return MagmaError(words, "'%s'" % name, True, _m._call_pos(name))


def series_ring(base, prec, laurent):
    """The ring of series over base: one per session, whatever its variable is called, as Magma's."""
    if prec is not None and (not _int(prec) or prec <= 0):
        _refuse("this series precision")
    key = (base.p if isinstance(base, _m._MFinField) and base.n == 1 else base, prec, laurent)
    try:
        return _m._laurent_fields[key]
    except KeyError:
        R = _m._laurent_fields[key] = SeriesRing(base, prec, laurent)
        return R
    except TypeError:
        _refuse("a series over this base ring")


class SeriesRing(_m._MAnalyticRing):
    def __init__(self, base, prec, laurent):
        if base is _QQ or base is _ZZ:
            B = _m._sa.QQ if base is _QQ else _m._sa.ZZ
        elif isinstance(base, _m._MFinField) and base.n == 1:
            B = base.K
        else:
            _refuse("a series over this base ring")
        if prec is not None:
            _admit(prec)
        self.base, self.prec, self.laurent = base, prec, laurent
        self.p = base.p if isinstance(base, _m._MFinField) else 0
        self.category = "RngSerLaur" if laurent else "RngSerPow"
        self.ring = _ss.SeriesRing_(B, None, prec, laurent)

    def _magma_names(self, names):
        if len(names) != 1:
            _refuse("a series ring with several generators")
        self.ring._name = names[0]

    @property
    def variable(self):
        return self.ring._name or "$.1"

    def _magma_gen(self, i):
        if not _int(i) or i != 1:
            _refuse("this series generator")
        return Series(self, self.ring.gen())

    def __repr__(self):
        base = "Rational Field" if self.base is _QQ else "Integer Ring" if self.base is _ZZ else "GF(%d)" % self.p
        kind = "Laurent series field" if self.laurent else "Power series ring"
        end = "" if self.prec is None else " with fixed %s precision %d" % ("relative" if self.laurent else "absolute", self.prec)
        return "%s in %s over %s%s" % (kind, self.variable, base, end)

    def over_fractions(self, laurent):
        """The ring that quotients of this one's elements are in."""
        return series_ring(_QQ if self.base is _ZZ else self.base, self.prec, laurent)

    def common(self, S):
        """The ring that sums and products of elements of self and S are in."""
        if S is self:
            return self
        if self.p and S.p and self.p != S.p:
            return None
        base = self.base if self.p else S.base if S.p else _QQ if _QQ in (self.base, S.base) else _ZZ
        prec = None if None in (self.prec, S.prec) else max(self.prec, S.prec)
        laurent = self.laurent or S.laurent
        for R in (self, S):
            if (R.base is base or R.p and R.p == getattr(base, "p", None)) and R.prec == prec and R.laurent == laurent:
                return R
        return series_ring(base, prec, laurent)

    def coefficient(self, c):
        """The number c as a coefficient of this ring, None where it has no image."""
        if isinstance(c, bool):
            return None
        if self.p:
            if _m._is_ff(c):
                if c.parent() is self.base.K:
                    return c
                if c.parent().characteristic() != self.p:
                    return None
                return self.base._magma_coerce(c)
            if isinstance(c, _m._Fraction):
                d = int(c.denominator)
                return self.base.K(int(c.numerator)) / self.base.K(d) if d % self.p else None
            return self.base.K(int(c)) if _int(c) else None
        if _m._is_ff(c):
            # (an element of a prime field is its residue among the integers, and has no image among the rationals)
            return int(c) if self.base is _ZZ and c.parent().degree() == 1 else None
        if isinstance(c, _m._Fraction):
            if self.base is _ZZ:
                return int(c.numerator) if c.denominator == 1 else None
            return _m._qelt(c)
        return (c if self.base is _ZZ else _m._qelt(c)) if _int(c) else None

    def of(self, v, c, prec=None):
        """The series with the coefficients c (of this ring's base) from exponent v on."""
        B = self.ring._base
        return Series(self, _ss.Series(self.ring, v, [B(x) for x in c], prec))

    def into(self, f):
        """The series f in this ring, None where a term has no place in it."""
        if f.R is self:
            return f
        g = f.value
        if not self.laurent and g._v < 0:
            return None
        cs = [self.coefficient(c) for c in _items(g)]
        return None if None in cs else self.of(g._v, cs, g._prec)

    def sequence_element(self, x):
        if isinstance(x, Series) and x.R is not self:
            # An exact constant can enter a sequence over a different
            # coefficient ring. Never discard higher or unknown terms.
            f = x.value
            if (x.R.base is _QQ or x.R.base is _ZZ) and f._prec is None and not f._v and len(f._c) <= 1:
                x = f._coef(0)
        return self._magma_coerce(x)

    def _magma_contains(self, x):
        if isinstance(x, Series):
            return x.R is self or x.R.p == self.p and self.into(x) is not None
        if _m._num(x) or _m._is_ff(x):
            return self.coefficient(x) is not None
        return _m._MAnalyticRing._magma_contains(self, x)

    def _magma_coerce(self, x):
        y = self._image(x)
        if y is None:
            raise MagmaError("This value has no image in the series ring", "'!'", True)
        return y

    def _image(self, x):
        if isinstance(x, Series):
            return self.into(x)
        if isinstance(x, (_m.MSeq, _m.MRange)):
            _admit(len(x))
            cs = [_m._val(c) if c is _m._UNDEF else c for c in x]
        elif _m._zq_poly(x):
            cs = [_m._qelt(c) if isinstance(c, _m._Fraction) else int(c) for c in x.list()]
        elif isinstance(x, _m._MFFPoly):
            cs = list(x.p._c)
        else:
            if not (_m._num(x) or _m._is_ff(x)):
                _refuse("this series coercion")
            cs = [x]
        cs = [self.coefficient(c) for c in cs]
        return None if None in cs else self.of(0, cs)

    def _own_element(self, name):
        return Series._own_intrinsics[name]

    def admit(self, paid, n, f, g=None, power=1, products=None):
        n = max(1, n)
        _admit(n)
        if self.p:
            # One ff.work allowance per operation, including the inverse
            # and subsequent products in a quotient or negative power.
            work = (n if products is None else 2 * products) * _ffsub.w(self.p)
            _ffsub.charge(paid, work, lambda: MagmaError("series arithmetic beyond the configured field work is not supported yet"))
            bits = self.p.bit_length()
        else:
            bits = power * (_height(f) + n.bit_length() + 1)
            if g is not None:
                bits += _height(g)
        _admit(n, bits)
        # ff.work can be unlimited. Budget the intermediate coefficient
        # products against the same heap share even in that case.
        if products is not None:
            _admit(products, bits if self.p else 1)

    def inverse(self, f, paid, name="/", terms=None):
        """1/f: a unit of this ring; terms is how many of an infinite answer are needed."""
        if not f._c:
            if f._prec is None:
                raise MagmaError("Division by zero", "'%s'" % name, True)
            raise MagmaError("The divisor may be zero beyond its precision", "'%s'" % name, True)
        if (not self.laurent and f._v) or (self.base is _ZZ and abs(f._c[0]) != 1):
            raise MagmaError("This series has no inverse in its ring", "'%s'" % name, True)
        if f._prec is None and len(f._c) == 1:
            self.admit(paid, 1, f, products=1)
            return _ss.Series(self.ring, -f._v, [self.ring._div(1, f._c[0])], None)
        n = f._prec - f._v if f._prec is not None else max(terms or 0, _terms(f))
        # For a polynomial denominator, b[k] depends only on the previous
        # degree-many coefficients. Never pad the denominator out to n.
        a = f._c
        self.admit(paid, n, f, power=n, products=n * len(a))
        inv = self.ring._div(1, a[0])
        if len(a) == 2 and a[1] == -a[0]:
            b = [inv] * n
        else:
            b = [inv]
            for k in range(1, n):
                s = self.ring._zero()
                for j in range(1, min(k + 1, len(a))):
                    s += a[j] * b[k - j]
                b.append(-s * inv)
        return _ss.Series(self.ring, -f._v, b, n - f._v)

    def power(self, f, e, paid):
        if isinstance(e, _m._Fraction) and e.denominator != 1:
            return self._root(f, e, "^")
        if not _int(e) and not isinstance(e, _m._Fraction):
            _refuse("a nonintegral series power")
        e = int(e)
        if e == 0:
            return self.ring(1)
        if e < 0:
            f, e = self.inverse(f, paid, "^"), -e
        if self.prec is not None and not self.laurent and f._v * e >= self.prec:
            return self.ring(0).add_bigoh(self.prec)
        q = 1
        while self.p and e % self.p == 0:
            e, q = e // self.p, q * self.p
        if e > 1:
            # A monomial stays a monomial even at high precision.
            n = 1 + e * max(0, len(f._c) - 1)
            if f._prec is not None:
                n = min(n, f._prec - f._v)
            self.admit(paid, n, f, power=e, products=2 * n * n * e.bit_length())
            f = f ** e
        if q > 1:
            # (the p-th power of a sum is the sum of the p-th powers)
            _admit(abs(f._v) * q + len(f._c) * q)
            c = [self.ring._zero()] * (q * max(0, len(f._c) - 1) + 1)
            for k, x in enumerate(f._c):
                c[q * k] = x
            f = _ss.Series(self.ring, q * f._v, c, None if f._prec is None else q * f._prec)
        return f

    def _root(self, f, a, name):
        """f^a for a fraction a: the one that begins with 1 as f does."""
        a = _m._qelt(a)
        k = int(a.denominator)
        if not f._c:
            if f._prec is None and a > 0:
                return f
            raise MagmaError("A root of a series needs a known nonzero term", "'%s'" % name, True)
        if f._v % k:
            raise MagmaError("The exponent of the first term is not divisible by %d" % k, "'%s'" % name, True)
        if f._c[0] != 1:
            _refuse("a root of a series whose first coefficient is not 1")
        v = f._v // k * int(a.numerator)
        if f._prec is None and len(f._c) == 1:
            return _ss.Series(self.ring, v, [1], None)
        h = _tail(f)
        n = f._prec - f._v if f._prec is not None else _terms(f) + (0 if self.p else h[0])
        if self.p:
            if k % self.p == 0:
                raise MagmaError("This root needs a coefficient field that contains the rationals", "'%s'" % name, True)
        elif self.base is _ZZ:
            raise MagmaError("This root needs a coefficient field that contains the rationals", "'%s'" % name, True)
        if self.prec is not None and not self.laurent:
            n = min(n, self.prec)
        self.admit([_ffsub.WORK], n, f, power=n, products=n * n)
        return _ss.Series(self.ring, v, _binomial(self, h, a, n), v + n)

    def _quotient(self, f, g, paid):
        """f/g, as a series: in this ring, or in the Laurent series over the fractions."""
        b = g.value
        if not b._c:
            self.inverse(b, paid)
        R = self
        if not self.laurent and b._v or self.base is _ZZ and abs(b._c[0]) != 1:
            R = self.over_fractions(True)
            f, g = R.into(f), R.into(g)
        f = f.value
        b = R.inverse(g.value, paid, "/", len(f._c) if f._prec is None else f._prec - f._v)
        # Multiplication shifts the numerator's precision by the
        # inverse's valuation. Skip it only if no terms are lost.
        if f._v == 0 and f._c == [1] and (f._prec is None or
                (b._prec is not None and f._prec + b._v >= b._prec)):
            return Series(R, b)
        R.admit(paid, len(f._c) + len(b._c), f, b, products=len(f._c) * len(b._c))
        return Series(R, f * b)

    def _exact_quotient(self, f, g, paid):
        """f div g in a ring of power series."""
        if self.laurent:
            raise MagmaError("Bad argument types", "'div'", True)
        a, b = f.value, g.value
        if not b._c:
            self.inverse(b, paid, "div")
        if not a._c and a._prec is None or a._v < b._v:
            if not a._c and a._prec is None:
                return f
            raise MagmaError("The quotient is not in the series ring", "'div'", True)
        if self.base is _ZZ and abs(b._c[0]) != 1:
            if len(b._c) != 1 or b._prec is not None or any(c % b._c[0] for c in a._c):
                _refuse("div of these series over the integers")
            return self.of(a._v - b._v, [c // b._c[0] for c in a._c], None if a._prec is None else a._prec - b._v)
        L = series_ring(self.base, None, True)
        h = L._quotient(L.into(f), L.into(g), paid).value
        return self.of(h._v, h._c, h._prec)

    def binary(self, op, a, b):
        paid = [_ffsub.WORK]
        if op == "^":
            if not isinstance(a, Series):
                _refuse("a power with a series as its exponent")
            return Series(self, self.power(a.value, b, paid))
        R, f, g = self._operands(op, a, b)
        if R is not self:
            return R.binary(op, f, g)
        if op == "/":
            return self._quotient(f, g, paid)
        if op == "div":
            return self._exact_quotient(f, g, paid)
        f, g = f.value, g.value
        if op == "eq":
            # The normalized coefficients and the absolute precision both
            # belong to the value. Scalars already have the parent's precision.
            if f._prec != g._prec or f._v != g._v:
                return False
            self.admit(paid, max(len(f._c), len(g._c)), f, g)
            return f._c == g._c
        if op in ("+", "-"):
            # Include the gap to an O-term, even when its list is empty.
            n = max(f._v + len(f._c), g._v + len(g._c)) - min(f._v, g._v)
            self.admit(paid, n, f, g)
            return Series(self, f + g if op == "+" else f - g)
        if not f._c and f._prec is None or not g._c and g._prec is None:
            return self.of(0, [])
        self.admit(paid, len(f._c) + len(g._c), f, g, products=len(f._c) * len(g._c))
        return Series(self, f * g)

    def _operands(self, op, a, b):
        """The ring that the operation takes place in, and both operands in it."""
        R = self
        if isinstance(a, Series) and isinstance(b, Series):
            R = a.R.common(b.R)
        else:
            x = b if isinstance(a, Series) else a
            if not (_m._num(x) or _m._is_ff(x)) or isinstance(x, bool):
                raise _m._bad_types(op, (a, b))
            if self.coefficient(x) is None and self.base is _ZZ:
                # (1/2 + z: over the rationals, a ring without a name)
                R = SeriesRing(_QQ, self.prec, self.laurent)
        if R is None:
            raise _m._bad_types(op, (a, b))
        f, g = (x if isinstance(x, Series) and x.R is R else R._image(x) for x in (a, b))
        if f is None or g is None:
            if op == "eq":
                return self, self.of(0, [1]), self.of(0, [])
            raise _m._bad_types(op, (a, b))
        return R, f, g


def _items(f):
    """The coefficients of f as Magma's numbers."""
    c = [f._coef(f._v + i) for i in range(len(f._c))]
    return [_m._qelt(x) for x in c] if f._R._base is _m._sa.QQ else c


def _tail(f):
    """h in f = c*t^v*(1 + h): its first exponent, and its coefficients by exponent."""
    inv = f._R._div(1, f._c[0])
    h = {i: c * inv for i, c in enumerate(f._c) if i and c != 0}
    return min(h, default=0), h


def _binomial(R, h, a, n):
    """The first n coefficients of (1 + h)^a."""
    h, a = h[1], _m._Fraction(int(a.numerator), int(a.denominator))
    if R.p:
        # (the coefficients of (1 + h)^a have no p in their denominators: made with lifts of h's, and reduced)
        h = {i: int(c) for i, c in h.items()}
    else:
        h = {i: _m._Fraction(int(c.numerator), int(c.denominator)) for i, c in h.items()}
    y = [_m._Fraction(1)]
    for k in range(1, n):
        s = _m._Fraction(0)
        for i, c in h.items():
            if i <= k:
                s += (a * i - (k - i)) * c * y[k - i]
        y.append(s / k)
    if not R.p:
        return y
    K = R.base.K
    return [K(c.numerator % R.p) / K(c.denominator % R.p) for c in y]


def constant(f):
    """The number that the series f is, None where it isn't one or isn't known to be."""
    g = f.value
    return None if g._prec is not None or g._v or len(g._c) > 1 else _items(g)[0] if g._c else 0


def universe_of(items):
    """The ring that a collection of series and numbers is over: _NOCOERCE where it has none."""
    R = None
    for x in items:
        if isinstance(x, Series) and x.R is not R:
            R = x.R if R is None else R.common(x.R)
            if R is None:
                return _m._NOCOERCE
    for x in items:
        if x is not _m._UNDEF and not isinstance(x, Series):
            if not (_m._num(x) or _m._is_ff(x)) or isinstance(x, bool):
                return _m._NOCOERCE
            if R.coefficient(x) is None:
                if R.base is not _ZZ:
                    return _m._NOCOERCE
                R = SeriesRing(_QQ, R.prec, R.laurent)
    return R


class Series(_m._MAnalytic):
    _own_intrinsics = {}

    def __init__(self, R, f):
        self.R = R
        self.category = R.category + "Elt"
        if R.prec is not None and (f._c or not R.laurent):
            f = f.add_bigoh(R.prec + f._v if R.laurent else R.prec)
        self.value = f

    def __hash__(self):
        # (equal series of two rings, and a constant and its number, have one hash)
        f = self.value
        if not f._v and len(f._c) <= 1:
            return hash(_items(f)[0] if f._c else 0)
        return hash((f._v, tuple(str(c) for c in _items(f))))

    def __repr__(self):
        f, t = self.value, self.R.variable
        _admit(len(f._c), 8 * len(t))

        def power(k):
            return t if k == 1 else "%s^%d" % (t, k)

        out = []
        for i, c in enumerate(_items(f)):
            if c == 0:
                continue
            k, c = f._v + i, str(c)
            sign = "-" if c[0] == "-" else ""
            c = c[len(sign):]
            out.append((sign, c if not k else power(k) if c == "1" else "%s*%s" % (c, power(k))))
        if f._prec is not None:
            out.append(("", "O(%s)" % power(f._prec)))
        if not out:
            # (the zero of a ring with a relative precision is exact, and written as Magma 2.18-5 writes it)
            return "0" if self.R.prec is None else "O(%s)" % power(self.R.prec)
        return out[0][0] + out[0][1] + "".join(" %s %s" % (s or "+", x) for s, x in out[1:])

    def made(self, v, c, prec=None):
        return self.R.of(v, c, prec)

    def _numbers(self, name):
        """Refuses what needs the rationals among the coefficients."""
        if self.R.base is not _QQ:
            raise _error(name, "%s needs a coefficient field that contains the rationals" % name)

    def _end(self):
        """The precision that an infinite answer gets: this series' own, or _TERMS terms."""
        f = self.value
        return f._v + _terms(f) if f._prec is None else f._prec

    def bigoh(self):
        f = self.value
        if not f._c and f._prec is not None:
            return self
        _admit(abs(f._v))
        return self.made(f._v, [], f._v)

    def coefficient(self, i):
        f = self.value
        if not _int(i):
            _refuse("Coefficient at this series index")
        if i < 0 and not self.R.laurent:
            raise _error("Coefficient", "A power series has no terms with a negative exponent")
        if f._prec is not None and i >= f._prec:
            msg = "Coefficient %d is not known (beyond precision %d/1)" % (i, f._prec)
            raise MagmaError(msg, "'Coefficient'", True, _m._located("Coefficient"))
        c = f._coef(i)
        return _m._qelt(c) if self.R.base is _QQ else c

    def is_unit(self):
        f = self.value
        if not f._c:
            if f._prec is not None and (self.R.laurent or f._prec <= 0):
                _refuse("IsUnit at this series precision")
            return False
        return (self.R.laurent or f._v == 0) and (self.R.base is not _ZZ or abs(f._c[0]) == 1)

    def valuation(self):
        if not self.value._c and (self.value._prec is None or self.R.prec is not None and not self.R.laurent and self.value._prec >= self.R.prec):
            _refuse("Valuation of a series without a known nonzero term")
        return self.value._v

    def exp(self):
        f = self.value
        if not f._c and f._prec is None:
            return self.made(0, [1])
        if f._v <= 0:
            raise _error("Exp", "The first exponent of the series must be positive")
        if self.R.base is _ZZ:
            self._numbers("Exp")
        n = self._end()
        if self.R.prec is not None and not self.R.laurent:
            n = min(n, self.R.prec)
        if not f._c:
            return self.made(0, [1], n)
        if self.R.p and self.R.p * f._v < n:
            raise MagmaError("Exp of series has noninvertible denom", "'Exp'")
        self.R.admit([_ffsub.WORK], n, f, power=n, products=n * n + n)
        try:
            return Series(self.R, f.add_bigoh(n)._exp_impl())
        except (ArithmeticError, ValueError):
            _refuse("Exp over this coefficient ring at this precision")


class ComplexField(_m._MAnalyticRing):
    category = "FldCom"

    def __init__(self, prec):
        import _sage_real
        if prec <= 0:
            _refuse("this complex precision")
        self.prec, self.name, self.held = prec, None, False
        self.field = _sage_real._complex_mp_field(_m._bits(prec))

    def __repr__(self):
        return "Complex field of precision %d" % self.prec

    def _magma_names(self, names):
        if len(names) != 1:
            _refuse("this complex generator list")
        self.name = names[0]

    def _magma_assigned(self, name):
        self.held = True

    def _magma_contains(self, x):
        return _int(x) or super()._magma_contains(x)

    def _magma_gen(self, i):
        if not _int(i) or i != 1:
            _refuse("this complex generator")
        return Complex(self, self.field(0, 1))

    def _magma_coerce(self, x):
        if isinstance(x, Complex):
            if x.R is self:
                return x
            return Complex(self, self.field(*(_m.MReal.of(x.part(v), self.prec).frac() for v in (x.value.real(), x.value.imag()))))
        if not _m._real_ok(x):
            _refuse("this complex coercion")
        return Complex(self, self.field(_m.MReal.of(x, self.prec).frac()))

    def binary(self, op, a, b):
        # (two numbers meet at the lower precision, as Magma's, a real one too)
        low = min(x.R.prec if isinstance(x, Complex) else x.prec if isinstance(x, _m.MReal) else self.prec for x in (a, b))
        if low < self.prec:
            return _m.ComplexField(low).binary(op, a, b)
        z = self._magma_coerce(a).value
        if op == "^":
            if not _int(b):
                _refuse("this complex power")
            # Even for a unit, repeated squaring shifts the whole exponent
            # and takes up to two complex products (eight real products)
            # per bit. Budget their temporaries before the first square.
            steps = abs(b).bit_length()
            need = _cost(8 * steps, steps + _m._bits(self.prec))
            if need > _capacity.heap_figure() // 4:
                _refuse("this complex exponent")
            if need >= _m._HEAP_CHECK_BYTES:
                _m._heap_admit(need, "complex exponentiation")
            if b < 0 and not z:
                _refuse("a negative power of complex zero")
            return Complex(self, z ** b)
        w = self._magma_coerce(b).value
        if op == "eq":
            return z == w
        if op == "/" and not w:
            _refuse("division by complex zero")
        if op in ("+", "-"):
            return Complex(self, z + w if op == "+" else z - w)
        return Complex(self, z * w if op == "*" else z / w)


class Complex(_m._MAnalytic):
    category = "FldComElt"

    def __init__(self, R, z):
        self.R, self.value = R, z
        # Backend operations keep a bounded mantissa and a separate
        # exponent. Check the latter before MReal can expand it for display.
        for x in (z.real(), z.imag()):
            if x._special or abs(x._e) > _m._REAL_EXP_BITS:
                _refuse("this complex exponent")

    def part(self, x):
        return _m.MReal(x._m, x._e, self.R.prec)

    def __abs__(self):
        return self.part(abs(self.value))

    def __repr__(self):
        # (a part that is zero is left out, as Magma 2.18-5's; a generator without a name prints by its field's name,
        # D.1: refused, or $.1 for a field without one)
        a, b = self.value.real(), self.value.imag()
        if b.is_zero():
            return str(self.part(a))
        if not self.R.name and self.R.held:
            _refuse("printing this complex value")
        i = self.R.name or "$.1"
        if a.is_zero():
            return "%s*%s" % (self.part(b), i)
        return "%s %s %s*%s" % (self.part(a), "-" if b < 0 else "+", self.part(abs(b)), i)


# ------------------------------------------------------------------ the intrinsics that take a series first

def _nonzero(f, name):
    if not f.value._c:
        raise _error(name, "The series has no known nonzero term")
    return f.value


def _leading_coefficient(f):
    return _items(_nonzero(f, "LeadingCoefficient"))[0]


def _leading_term(f):
    g = _nonzero(f, "LeadingTerm")
    return f.made(g._v, g._c[:1])


def _degree(f):
    g = _nonzero(f, "Degree")
    return g._v + len(g._c) - 1


def _coefficients(f):
    g = f.value
    return _m._multi([_m.MSeq(_items(g), f.R.base), g._v, 1])


def _derivative(f, k=1):
    if not _int(k):
        raise _m._bad_types("Derivative", (f, k))
    if k < 0:
        raise _error("Derivative", "The number of derivatives must not be negative")
    g = f.value
    if not k:
        return f
    c, v, n = list(g._c), g._v, g._prec
    f.R.admit([_ffsub.WORK], len(c), g, power=1, products=len(c) * min(k, g._v + len(c) + 1 if f.R.laurent is False else k))
    for _ in range(k):
        if not any(c) and n is None:
            return f.made(0, [])
        c, v = [(v + i) * x for i, x in enumerate(c)], v - 1
        if n is not None:
            n = n - 1 if f.R.laurent and (n or any(c)) else max(0, n - 1)
    while c and v < 0 and not f.R.laurent:
        c, v = c[1:], v + 1
    return f.made(v, c, n)


def _integral(f):
    g = f.value
    if g._prec is not None and g._prec < 0:
        raise _error("Integral", "The unknown part of the series may have a term with exponent -1")
    c = []
    for i, x in enumerate(_items(g)):
        k = g._v + i + 1
        if x == 0:
            c.append(0)
        elif not k:
            raise _error("Integral", "The coefficient with exponent -1 is not zero")
        elif f.R.p:
            if not k % f.R.p:
                raise _error("Integral", "A term of this series has no integral in characteristic %d" % f.R.p)
            c.append(x / f.R.base.K(k))
        elif f.R.base is _ZZ:
            if x % k:
                raise _error("Integral", "The integral has fractions for coefficients, which are not in this ring")
            c.append(x // k)
        else:
            c.append(_m._qelt(x / k))
    return f.made(g._v + 1, c, None if g._prec is None else g._prec + 1)


def _truncate(f):
    if f.R.prec is not None:
        raise _error("Truncate", "Each series of this ring has a fixed precision")
    return f.made(f.value._v, f.value._c)


def _absolute(f):
    if f.value._prec is None:
        raise _error("AbsolutePrecision", "the precision of an exact series, Infinity, is not supported yet")
    return f.value._prec


def _relative(f):
    if f.value._prec is None:
        raise _error("RelativePrecision", "the precision of an exact series, Infinity, is not supported yet")
    return f.value._prec - f.value._v


def _change_precision(f, n):
    if not _int(n):
        raise _m._bad_types("ChangePrecision", (f, n))
    if n < 0 and not f.R.laurent:
        raise _error("ChangePrecision", "The precision of a power series must not be negative")
    if f.R.prec is not None and n > f.R.prec:
        _refuse("a precision beyond the one that the ring has")
    g = f.value
    _admit(abs(n - min(g._v, n)))
    return f.made(g._v, g._c, n) if g._v < n else f.made(n, [], n)


def _weakly_zero(f):
    return not f.value._c


def _weakly_equal(f, g):
    return not f.R.binary("-", f, g).value._c


def _identical(f, g):
    if not isinstance(g, Series) or g.R is not f.R:
        raise _m._bad_types("IsIdentical", (f, g))
    return f.R.binary("eq", f, g)


def _is_square(f):
    g = f.value
    if not g._c and g._prec is None:
        return _m._multi([True, f])
    if not g._c:
        raise _error("IsSquare", "The series has no known nonzero term")
    if g._v % 2:
        return _m._no_root()
    if f.R.base is not _QQ:
        _refuse("IsSquare of a series over this coefficient ring")
    q = _items(g)[0]
    if q < 0 or any(_m._math.isqrt(int(x)) ** 2 != x for x in (q.numerator, q.denominator)):
        return _m._no_root()
    return _m._multi([True, _sqrt(f)])


def _sqrt(f):
    g = f.value
    if not g._c and g._prec is None:
        return f
    _nonzero(f, "Sqrt")
    if g._v % 2:
        raise _error("Sqrt", "The first exponent of the series must be even")
    f._numbers("Sqrt")
    q = _items(g)[0]
    a, b = (_m._math.isqrt(abs(int(x))) for x in (q.numerator, q.denominator))
    if q < 0 or a * a != q.numerator or b * b != q.denominator:
        raise _error("Sqrt", "The first coefficient of the series has no rational square root")
    n = g._prec - g._v if g._prec is not None else _terms(g)
    h = _tail(g)
    f.R.admit([_ffsub.WORK], n, g, power=n, products=n * n)
    r = _m._Fraction(a, b)
    return f.made(g._v // 2, [r * x for x in _binomial(f.R, h, _m._Fraction(1, 2), n)], g._v // 2 + n)


def _root(f, k):
    if not _int(k) or k < 1:
        raise _m._bad_types("Root", (f, k)) if not _int(k) else _error("Root", "The exponent of a root must be positive")
    return f if k == 1 else Series(f.R, f.R._root(f.value, _m._Fraction(1, k), "Root"))


def _solve(f, name, rule, more=0, terms=0):
    """The n first coefficients of functions of f, a series without a constant term, by rule(h, n), h its derivative's
    coefficients by exponent (h[k] of t^(k-1)); more is what the precision gains."""
    g = f.value
    if not g._c and g._prec is None:
        return None
    if g._v <= 0:
        raise _error(name, "The first exponent of the series must be positive")
    f._numbers(name)
    n = max(f._end(), g._v + terms) if g._prec is None else g._prec
    if f.R.prec is not None and not f.R.laurent:
        n = min(n, f.R.prec)
    top = n + more * g._v
    f.R.admit([_ffsub.WORK], top, g, power=top, products=4 * top * top)
    h = [_m._Fraction(0)] * (top + 1)
    for i, c in enumerate(_items(g)):
        if g._v + i <= top:
            h[g._v + i] = (g._v + i) * _m._Fraction(int(c.numerator), int(c.denominator))
    return n, top, rule(h, top)


def _product_from(a, b, k):
    """The coefficient k of the product of the lists a and b."""
    return sum((a[i] * b[k - i] for i in range(k + 1) if a[i]), _m._Fraction(0))


def _circular(sign):
    """sin and cos (sign -1) or sinh and cosh (sign 1): s' = h'*c, c' = sign*h'*s."""
    def rule(h, n):
        d, s, c = h[1:], [_m._Fraction(0)], [_m._Fraction(1)]
        for k in range(1, n):
            s.append(_product_from(d, c, k - 1) / k)
            c.append(sign * _product_from(d, s, k - 1) / k)
        return s, c
    return rule


def _sine(name, sign, which):
    def f(x):
        # (the cosine loses the unknown part's square only, as Magma 2.18-5 says it; its hyperbolic one says less)
        r = _solve(x, name, _circular(sign), 1 if name == "Cos" else 0)
        if r is None:
            return x.made(0, [which])
        return x.made(0, r[2][which], r[1])
    return f


def _sincos(x):
    return _m._multi([_sine("Sin", -1, 0)(x), _sine("Cos", -1, 1)(x)])


def _tangent(name, sign):
    """tan (1) or tanh (-1): y' = h'*(1 + sign*y^2)."""
    def rule(h, n):
        d, y, w = h[1:], [_m._Fraction(0)], [_m._Fraction(1)]
        for k in range(1, n):
            y.append(_product_from(d, w, k - 1) / k)
            w.append(sign * _product_from(y, y, k))
        return y

    def f(x):
        r = _solve(x, name, rule)
        return x if r is None else x.made(0, r[2], r[0])
    return f


def _inverse_function(name, sign, power):
    """The integral of h'*(1 + sign*h^2)^power."""
    def rule(h, n):
        x = [c / i if i else c for i, c in enumerate(h[:n])]
        q = {k: sign * _product_from(x, x, k) for k in range(1, n)}
        q = {k: c for k, c in q.items() if c}
        w = [_m._Fraction(1)]
        for k in range(1, n):
            w.append(sum(((power * i - (k - i)) * c * w[k - i] for i, c in q.items() if i <= k), _m._Fraction(0)) / k)
        return [_m._Fraction(0)] + [_product_from(h[1:], w, k - 1) / k for k in range(1, n)]

    def f(x):
        r = _solve(x, name, rule)
        return x if r is None else x.made(0, r[2], r[0])
    return f


def _log(f):
    g = f.value
    if not g._c or g._v:
        raise _error("Log", "The series must begin with a constant term")
    f._numbers("Log")
    if g._c[0] != 1:
        raise _error("Log", "The constant term of the series must be 1")
    h = f.made(1, g._c[1:], g._prec)

    def rule(d, n):
        x = {i: c / i for i, c in enumerate(d[:n]) if i and c}
        y = [_m._Fraction(0)]
        for k in range(1, n):
            y.append((d[k] - sum((c * (k - i) * y[k - i] for i, c in x.items() if i < k), _m._Fraction(0))) / k)
        return y

    r = _solve(h, "Log", rule, terms=len(g._c))
    return h if r is None else f.made(0, r[2], r[0])


def _horner(R, c, g, paid):
    """The polynomial with the coefficients c at the series g of R."""
    out = R.of(0, c[-1:])
    for x in reversed(c[:-1]):
        out = R.binary("+", R.binary("*", out, g), R.of(0, [x]))
    return out


def _inner(name, f, x):
    """f and x in the ring of f(x)."""
    R = f.R.common(x.R)
    a, b = (None, None) if R is None else (R.into(f), R.into(x))
    if a is None or b is None:
        raise _error(name, "The two series have no common ring")
    return R, a, b


def _substitute(R, a, b, end, terms):
    """a(b): a's known terms at b, known up to t^end; terms, of an infinite inverse of b."""
    paid = [_ffsub.WORK]
    f, g = a.value, b.value
    if not f._c:
        r = R.of(0, [])
    else:
        r = _horner(R, f._c, b, paid)
        if f._v > 0:
            r = R.binary("*", r, R.binary("^", b, f._v))
        elif f._v:
            r = R.binary("*", r, Series(R, R.power(R.inverse(g, paid, "Evaluate", terms), -f._v, paid)))
    return r if end is None else R.binary("+", r, R.of(end, [], end))


def _evaluate(f, x):
    g = f.value
    if isinstance(x, Series):
        R, a, b = _inner("Evaluate", f, x)
        f, g = a.value, b.value
        if not f._c and f._prec is None:
            return a
        if not g._c and g._prec is None:
            return _evaluate(a, 0) if f._v >= 0 else _evaluate(a, b.R.coefficient(0))
        end = None
        if f._prec is not None:
            if g._v <= 0:
                raise _error("Evaluate", "A series with an unknown part has no value at a series with a constant term")
            # (no more than what is known, where Magma 2.18-5 says more)
            end = min(f._v * g._v + f._prec - min(0, f._v), f._prec * g._v)
        return _substitute(R, a, b, end, None)
    if not (_m._num(x) or _m._is_ff(x)) or isinstance(x, bool):
        raise _m._bad_types("Evaluate", (f, x))
    if x == 0:
        if g._v < 0:
            raise _error("Evaluate", "The series has a pole at 0")
        if g._prec is not None and g._prec <= 0:
            raise _error("Evaluate", "The precision of the series does not reach its constant term")
        return _m._qelt(g._coef(0)) if f.R.base is _QQ else g._coef(0)
    if g._prec is not None:
        raise _error("Evaluate", "the value of a series with an unknown part at a number is not supported yet")
    if f.R.p or _m._is_ff(x):
        if not f.R.p and _m._is_ff(x):
            raise _error("Evaluate", "The series and the point have no common ring")
        if not _m._is_ff(x):
            x = f.R.coefficient(x)
            if x is None:
                raise _error("Evaluate", "The series and the point have no common ring")
        elif x.parent().characteristic() != f.R.p:
            raise _error("Evaluate", "The series and the point have no common ring")
        elif x.parent().degree() > 1:
            _refuse("the value of a series in a larger field")
    f.R.admit([_ffsub.WORK], len(g._c) + 1, g, power=len(g._c) + abs(g._v) + 1)
    out = 0
    for c in reversed(_items(g)):
        out = out * x + c
    if g._v:
        out = out * x ** g._v if g._v > 0 or f.R.p else out / _m._Fraction(int(x.numerator), int(x.denominator)) ** -g._v
    return out if f.R.p else _m._qelt(out) if f.R.base is _QQ or isinstance(out, _m._Fraction) else out


def _composition(f, x):
    if not isinstance(x, Series):
        raise _m._bad_types("Composition", (f, x))
    R, a, b = _inner("Composition", f, x)
    f, g = a.value, b.value
    if not f._c and f._prec is None:
        return a
    if not g._c and g._prec is None and f._v >= 0:
        return R.of(0, [f._coef(0)])
    if g._v <= 0 or not g._c and f._v < 0:
        raise _error("Composition", "The first exponent of the second series must be positive")
    if f._prec is not None:
        return _substitute(R, a, b, f._prec * g._v, None)
    n = (f._v + _terms(f)) * g._v
    return _substitute(R, a, b, n if f._v >= 0 else (f._v - 1) * g._v + n, None if f._v >= 0 else n - g._v)


def _reversion(f):
    g = f.value
    name = "Reversion"
    if not g._c or g._v != 1:
        raise _error(name, "The first exponent of the series must be 1")
    R = f.R
    if R.base is _ZZ:
        raise _error(name, "The coefficient ring of the series must be a field")
    n = f._end()
    if R.prec is not None and not R.laurent:
        n = min(n, R.prec)
    R.admit([_ffsub.WORK], n, g, power=2 * n, products=4 * n * n * n)
    # Newton's iteration for f(r) = t: each step knows twice as many coefficients.
    S = series_ring(R.base, None, False)
    a, t = S.of(g._v, g._c), S.of(1, [1])
    d = _derivative(a)
    r, k = S.of(1, [S.ring._div(1, g._c[0])]), 2
    while k < n:
        k = min(n, 2 * k)
        r = S.of(r.value._v, r.value._c, k)
        e = S.binary("-", _horner(S, [0] + list(g._c), r, None), t)
        r = S.binary("-", r, S.binary("/", e, _horner(S, _dense(d.value), r, None)))
    return R.of(r.value._v, r.value._c, n)


def _dense(g):
    return [0] * g._v + list(g._c) if g._c else [0]


def _laplace(f):
    g = f.value
    if g._v < 0:
        raise _error("Laplace", "The series must have no term with a negative exponent")
    n = g._v + len(g._c)
    f.R.admit([_ffsub.WORK], n, g, power=n.bit_length() + 1)
    c, k = [], _m._math.factorial(g._v)
    for i, x in enumerate(_items(g)):
        if i:
            k *= g._v + i
        c.append(f.R.coefficient(k) * x if f.R.p else k * x)
    return f.made(g._v, c, g._prec)


def _convolution(f, x):
    if not isinstance(x, Series):
        raise _m._bad_types("Convolution", (f, x))
    R, a, b = _inner("Convolution", f, x)
    f, g = a.value, b.value
    n = min((p for p in (f._prec, g._prec) if p is not None), default=None)
    v, end = max(f._v, g._v), min(f._v + len(f._c), g._v + len(g._c))
    return R.of(v, [f._c[i - f._v] * g._c[i - g._v] for i in range(v, end)], n)


SeriesRing._own_intrinsics = {"Zero": lambda R: R.of(0, []), "Identity": lambda R: R.of(0, [1])}
Series._own_intrinsics = {
    "LeadingCoefficient": _leading_coefficient, "LeadingTerm": _leading_term, "Degree": _degree,
    "Coefficients": _coefficients, "Eltseq": _coefficients, "ElementToSequence": _coefficients,
    "Derivative": _derivative, "Integral": _integral, "Truncate": _truncate,
    "AbsolutePrecision": _absolute, "RelativePrecision": _relative, "ChangePrecision": _change_precision,
    "IsWeaklyZero": _weakly_zero, "IsWeaklyEqual": _weakly_equal, "IsIdentical": _identical,
    "IsSquare": _is_square, "Sqrt": _sqrt, "SquareRoot": _sqrt, "Root": _root, "Log": _log,
    "Sin": _sine("Sin", -1, 0), "Cos": _sine("Cos", -1, 1), "Sincos": _sincos, "Sinh": _sine("Sinh", 1, 0), "Cosh": _sine("Cosh", 1, 1),
    "Tan": _tangent("Tan", 1), "Tanh": _tangent("Tanh", -1),
    "Arctan": _inverse_function("Arctan", 1, -1), "Argtanh": _inverse_function("Argtanh", -1, -1),
    "Arcsin": _inverse_function("Arcsin", -1, _m._Fraction(-1, 2)), "Argsinh": _inverse_function("Argsinh", 1, _m._Fraction(-1, 2)),
    "Evaluate": _evaluate, "Composition": _composition, "Reversion": _reversion, "Reverse": _reversion,
    "Laplace": _laplace, "Convolution": _convolution, "IsMinusOne": lambda f: f.R.binary("eq", f, -1),
}


_m._MSeries, _m._MSeriesRing = Series, SeriesRing
_m._MComplex, _m._MComplexField = Complex, ComplexField
