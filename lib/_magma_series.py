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


class SeriesRing(_m._MAnalyticRing):
    def __init__(self, base, prec, laurent):
        if base is _QQ or base is _ZZ:
            B = _m._sa.QQ if base is _QQ else _m._sa.ZZ
        elif isinstance(base, _m._MFinField) and base.n == 1:
            B = base.K
        else:
            _refuse("a series over this base ring")
        if prec is not None:
            if not _int(prec) or prec <= 0:
                _refuse("this series precision")
            _admit(prec)
        self.base, self.prec, self.laurent = base, prec, laurent
        self.category = "RngSerLaur" if laurent else "RngSerPow"
        self.ring = _ss.SeriesRing_(B, None, prec, laurent)

    def _magma_names(self, names):
        if len(names) != 1:
            _refuse("a series ring with several generators")
        self.ring._name = names[0]

    def _magma_gen(self, i):
        if not _int(i) or i != 1:
            _refuse("this series generator")
        return Series(self, self.ring.gen())

    def __repr__(self):
        if not self.ring._name or self.base is not _QQ or self.prec is not None:
            _refuse("printing this series ring")
        kind = "Laurent series field" if self.laurent else "Power series ring"
        return "%s in %s over Rational Field" % (kind, self.ring._name)

    def sequence_element(self, x):
        if isinstance(x, Series) and x.R is not self:
            # An exact constant can enter a sequence over a different
            # coefficient ring. Never discard higher or unknown terms.
            f = x.value
            if (x.R.base is _QQ or x.R.base is _ZZ) and f._prec is None and not f._v and len(f._c) <= 1:
                x = f._coef(0)
        return self._magma_coerce(x)

    def _magma_coerce(self, x):
        if isinstance(x, Series) and x.R is self:
            return x
        if isinstance(self.base, _m._MFinField) and (_m._num(x) or (_m._is_ff(x) and x.parent() is self.base.K)):
            x = self.base._magma_coerce(x)
        elif not (_int(x) or (self.base is _QQ and _m._num(x))):
            _refuse("this series coercion")
        return Series(self, self.ring(x))

    def admit(self, paid, n, f, g=None, power=1, products=None):
        n = max(1, n)
        _admit(n)
        if isinstance(self.base, _m._MFinField):
            # One ff.work allowance per operation, including the inverse
            # and subsequent products in a quotient or negative power.
            work = (n if products is None else 2 * products) * _ffsub.w(self.base.p)
            _ffsub.charge(paid, work, lambda: MagmaError("series arithmetic beyond the configured field work is not supported yet"))
            bits = self.base.p.bit_length()
        else:
            bits = power * (_height(f) + n.bit_length() + 1)
            if g is not None:
                bits += _height(g)
        _admit(n, bits)
        # ff.work can be unlimited. Budget the intermediate coefficient
        # products against the same heap share even in that case.
        if products is not None:
            _admit(products, bits if isinstance(self.base, _m._MFinField) else 1)

    def inverse(self, f, paid):
        if not f._c or (not self.laurent and f._v) or (self.base is _ZZ and abs(f._c[0]) != 1):
            _refuse("inversion of this series")
        if f._prec is None and len(f._c) != 1:
            _refuse("series inversion without a precision")
        if f._prec is None:
            self.admit(paid, 1, f, products=1)
            return f.inverse()
        n = f._prec - f._v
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
        if not _int(e):
            _refuse("a nonintegral series power")
        if e < 0:
            f, e = self.inverse(f, paid), -e
        if e == 1:
            return f
        if self.prec is not None and f._v * e >= self.prec:
            return self.ring(0).add_bigoh(self.prec)
        # A monomial stays a monomial even at high precision.
        n = 1 + e * max(0, len(f._c) - 1)
        if f._prec is not None:
            n = min(n, f._prec - f._v)
        self.admit(paid, n, f, power=e, products=2 * n * n * e.bit_length())
        return f ** e

    def binary(self, op, a, b):
        paid = [_ffsub.WORK]
        f = self._magma_coerce(a).value
        if op == "^":
            return Series(self, self.power(f, b, paid))
        g = self._magma_coerce(b).value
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
        if op == "/":
            if not self.laurent and g._v and g._c:
                if self.base is not _QQ:
                    _refuse("division by a nonunit over this series base")
                L = _m.LaurentSeriesRing(self.base)

                def lift(h):
                    return Series(L, _ss.Series(L.ring, h._v, h._c, h._prec))

                return L.binary("/", lift(f), lift(g))
            g = self.inverse(g, paid)
            # Multiplication shifts the numerator's precision by the
            # inverse's valuation. Skip it only if no terms are lost.
            if f._v == 0 and f._c == [1] and (f._prec is None or
                    (g._prec is not None and f._prec + g._v >= g._prec)):
                return Series(self, g)
        self.admit(paid, len(f._c) + len(g._c), f, g, products=len(f._c) * len(g._c))
        return Series(self, f * g)


class Series(_m._MAnalytic):
    def __init__(self, R, f):
        self.R = R
        self.category = R.category + "Elt"
        self.value = f if R.prec is None else f.add_bigoh(R.prec)

    def __repr__(self):
        f = self.value
        if not self.R.ring._name or (f._prec is not None and f._prec < 2):
            _refuse("printing this series")
        _admit(len(f._c), 8 * len(self.R.ring._name))
        return repr(f)

    def bigoh(self):
        f = self.value
        if not f._c and f._prec is not None:
            return self
        if len(f._c) != 1 or f._c[0] != 1:
            _refuse("O of a series other than a generator power")
        _admit(abs(f._v))
        return Series(self.R, self.R.ring(0).add_bigoh(f._v))

    def coefficient(self, i):
        f = self.value
        if not _int(i):
            _refuse("Coefficient at this series index")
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
        if not self.value._c and self.value._prec is None:
            _refuse("Valuation of a series without a known nonzero term")
        return self.value._v

    def exp(self):
        f = self.value
        n = f._prec
        if n is None or f._v <= 0:
            _refuse("Exp without a series of positive valuation and finite precision")
        if not f._c:
            return Series(self.R, self.R.ring(1).add_bigoh(n))
        if isinstance(self.R.base, _m._MFinField) and self.R.base.p * f._v < n:
            raise MagmaError("Exp of series has noninvertible denom", "'Exp'")
        self.R.admit([_ffsub.WORK], n, f, power=n, products=n * n + n)
        try:
            return Series(self.R, f._exp_impl())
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


_m._MSeries, _m._MSeriesRing = Series, SeriesRing
_m._MComplex, _m._MComplexField = Complex, ComplexField
