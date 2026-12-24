"""Arithmetic of sage_all.py loaded on first use, outside Sage's start: gcd
and lcm over an inexact field, factor's options, powers and inverses modulo
a polynomial or a real number, and the products of factorizations."""

from sage_all import (Factorization, Integer, QQ, RR, RealNumber, _Fraction, _Polynomial, _inexact_number, _int_arg,
                      _int_value, _integer_exactly, _poly_like, _real_kind, _sage_ff_mod, _simplest_rational, _xgcd_int,
                      factor, inverse_mod as _int_inverse, is_prime, lcm)


def _rdf_number(x):
    """x, a Python float as the RDF number Sage takes it for."""
    if type(x) is float:
        from _sage_rdf import RDF
        return RDF(x)
    return x


def real_bezout(a, b):
    """(g, s, t) with g = s*a + t*b for a real a or b, in the field where
    they meet: the integers' when both are integral, else that of a field,
    where any nonzero element generates the unit ideal: (1, 1/a, 0), or
    (1, 0, 1/b) for a = 0 (Sage's choice)."""
    a, b = _rdf_number(a), _rdf_number(b)
    s = a + b
    F = s.parent()
    try:
        u, v = _int_value(a), _int_value(b)
    except (TypeError, ValueError, OverflowError):
        if s != s:
            raise ValueError("gcd of NaN is not defined") from None
        a, b = F(a), F(b)
        return (F(1), 1 / a, F(0)) if a else (F(1), F(0), 1 / b)
    return tuple(F(x) for x in _xgcd_int(u, v))


def real_gcd(args):
    """gcd of args, one of them in an inexact field."""
    args = [_rdf_number(a) for a in args]
    r = args[0]
    for a in args[1:] or (0,):
        r = real_bezout(r, a)[0]
    return r


def real_lcm(args, listed):
    """lcm of args, one of them in an inexact field."""
    if listed:
        # (Sage folds a list from the integer 1, each entry first: lcm([0.5, 2, 3]) is 6.0)
        r = Integer(1)
        for a in args:
            r = lcm(_rdf_number(a), r)
        return r
    if len(args) == 2 and (type(args[0]) is float or type(args[1]) is float and (
            isinstance(args[0], _Fraction) or hasattr(args[0], "prec") and args[0].prec() > 53)):
        # (no parent takes a Python float in here, as in Sage: integers, or no lcm)
        try:
            return lcm(*(_int_arg(a) for a in args))
        except (TypeError, ValueError):
            raise TypeError("unable to find lcm of %s and %s" % args) from None
    args = [_rdf_number(a) for a in args]
    r = args[0]
    for a in args[1:] or (1,):
        if any(type(x).__name__ == "Expression" for x in (r, a)) and r and a:
            # (in SR, where 4.0 and s have no common factor)
            r = r * a
            continue
        g = real_bezout(r, a)[0]
        u, v = r / g if g else r, a
        try:
            r = g * 0 + abs(_int_value(u) * _int_value(v))
        except (TypeError, ValueError, OverflowError):
            r = g if r and a else g * 0
    return r


def readings_agree(x, lit):
    """The rational that x + 0 or x * 1 converts to when its reading as the
    decimal literal lit and its reading as a plain RR number agree; None
    when they differ or either is refused."""
    try:
        q = _simplest_rational(RealNumber(str(lit).lstrip("+")), literal=True)
        return q if q == _simplest_rational(RR(float(x)), literal=True) else None
    except (TypeError, ValueError, NotImplementedError):
        return None


def _factor_limited(n, limit):
    """factor(n, limit=limit): trial division by the primes <= limit, and
    the cofactor as a last factor."""
    if isinstance(limit, str):
        raise TypeError("an integer is required")
    limit = int(limit)
    if limit <= 0:
        raise ValueError("bound must be positive")
    if n == 0:
        raise ArithmeticError("factorization of 0 is not defined")
    out, m, d = [], abs(n), 2
    prime = is_prime(m)
    while d <= limit and d * d <= m and not prime:
        if m % d == 0:
            e = 0
            while m % d == 0:
                m //= d
                e += 1
            out.append((d, e))
            # (a prime cofactor ends it: no division past it finds anything)
            prime = is_prime(m)
        d += 1 if d == 2 else 2
    # (m has no prime factor <= limit here, or is itself prime or 1)
    if m > 1:
        out.append((m, 1))
    return Factorization(out, -1 if n < 0 else 1)


def factor_options(n, kwds):
    """factor(n, **kwds): Sage's errors for its options, and the answer by
    trial division if that is asked for, else None (the others change nothing)."""
    if isinstance(n, int):
        for k in kwds:
            if k not in ("limit", "algorithm", "int_", "verbose"):
                raise TypeError("factor() got an unexpected keyword argument '%s'" % k)
        if n == 0:
            raise ArithmeticError("factorization of 0 is not defined")
        if kwds.get("limit") is not None and kwds.get("algorithm") is not None:
            raise ValueError("trial division will always be used when limit is provided")
        if kwds.get("algorithm") not in (None, "pari", "flint", "kash", "magma", "qsieve", "ecm"):
            raise ValueError("algorithm is not known")
        if kwds.get("limit") is not None:
            if abs(n) != 1:
                return _factor_limited(int(n), kwds["limit"])
            _int_arg(kwds["limit"])
    elif isinstance(n, _Fraction):
        for k in kwds:
            if k not in ("algorithm", "int_", "verbose"):
                raise TypeError("factor() got an unexpected keyword argument '%s'" % k)
    elif isinstance(n, _Polynomial) or type(n).__name__ == "Polynomial_ff":
        if "limit" in kwds:
            raise TypeError("factor() got an unexpected keyword argument 'limit'")


def _modulus_poly(x):
    return _poly_like(x) or type(x).__name__ == "PolynomialInexact"


def inverse_mod(a, m):
    """sage_all's inverse_mod, a and m not both integers."""
    if not _modulus_poly(a) and (_modulus_poly(m) or type(m).__name__ == "Expression"):
        if isinstance(a, int) or _real_kind(a) in ("rr", "float"):
            # (an integer has its inverse modulo an integer, so a constant)
            m = _constant_modulus(m)
        elif isinstance(a, _Fraction) or hasattr(a, "parent") and type(a).__name__ != "NumberFieldElement":
            if not _modulus_poly(m):
                raise _no_remainder(a, m)
            if not a:
                raise ZeroDivisionError("inverse of Mod(%s, %s) does not exist" % (a, m))
            return a ** -1  # (a constant: its inverse in its own ring)
    a, m, P = _modular_operands(a, m)
    if P is not None:
        return P(inverse_mod(a, m)) if isinstance(m, int) else _poly_inverse_mod(a, m)
    if isinstance(a, int) and isinstance(m, int):
        return _int_inverse(a, m)
    return pow(a, -1, m)


def _modular_operands(a, m):
    """(a, m, P) for a modulo m, P the parent of the result: a rational or
    integral real a is read as an integer modulo the integer m, a residue as
    its lift (P = Z/m, which m must divide the modulus of), and P is a
    polynomial ring when a or m is a polynomial; P = None otherwise."""
    if type(a) is int and type(m) is int:
        return a, m, None
    if _modulus_poly(a) or _modulus_poly(m):
        if isinstance(a, str) or isinstance(m, str):
            raise TypeError("unable to convert %r to a polynomial" % (a if isinstance(a, str) else m,))
        P = (a if _modulus_poly(a) else m).parent()
        if _modulus_poly(a) and _modulus_poly(m):
            if m.parent() is not P:
                # (the rings' own sum, not the elements': constants of unrelated rings add)
                P = (P.gen(0) + m.parent().gen(0)).parent()
        elif not isinstance(a, int) and not isinstance(m, int):
            P = (a + m).parent()
        if not hasattr(P, "gen") or not _modulus_poly(P.gen(0)):
            raise _no_remainder(a, m)
        return P(a), P(m), P
    ff = _sage_ff_mod()
    if isinstance(a, ff.IntegerMod):
        m = _int_arg(m.real() if _inexact_number(m) and hasattr(m, "imag") and callable(m.imag) and not m.imag() else m)
        if m == 0 or int(a.modulus()) % m:
            raise ArithmeticError("reduction modulo %s not defined" % m)
        return int(a.lift()), m, a.parent() if abs(m) == int(a.modulus()) else ff.IntegerModRing(m)
    if isinstance(m, _Fraction):
        m = _int_arg(m)
    if isinstance(m, int):
        if _real_kind(a) is not None:
            a = _int_arg(a)
        elif isinstance(a, _Fraction):
            num, den = int(a.numerator), int(a.denominator)
            a = num if den == 1 else num * inverse_mod(den, m)
    return a, m, None


def _constant_modulus(m):
    """The integer that the polynomial or symbolic modulus m is, for a number
    that has to be reduced modulo it (Sage's TypeError where it is none)."""
    if _modulus_poly(m):
        if m.degree() > 0:
            raise TypeError("cannot convert nonconstant polynomial")
        m = m.constant_coefficient()
    return _int_arg(m)


def _constant_power_mod(a, k, m):
    """a^k modulo the polynomial m for a constant polynomial a, whose powers
    are constants (0 where m is one too, a unit); None where a is not one, or
    k < 0 and it is not a unit of the coefficients."""
    if a.degree() > 0:
        return None
    P, c, u = a.parent(), a.constant_coefficient(), m.constant_coefficient() if m.degree() == 0 else 0
    field = P.base_ring().is_field()
    if u and (field or u == 1 or u == -1):
        return P(0)
    if u or k < 0 and not (c and field or c == 1 or c == -1):
        return None
    if isinstance(c, (int, _Fraction)):
        c = QQ(c)
    return P(c ** k)


def _poly_inverse_mod(a, m):
    """The inverse of the polynomial a modulo m, reduced modulo m."""
    if not m:
        raise ZeroDivisionError("modulus must be nonzero")
    x = _constant_power_mod(a, -1, m)
    if x is not None:
        return x
    g, s, _ = a.xgcd(m)
    try:
        if g.degree() != 0:
            raise TypeError
        c = g[0]
        u = a.parent()(QQ(1) / c if isinstance(c, (int, _Fraction)) else c ** -1)
    except (TypeError, ZeroDivisionError):
        raise ArithmeticError("element is non-invertible") from None
    return s * u % m


def _no_remainder(a, m):
    def name(x):
        return str(x.parent()) if hasattr(x, "parent") else type(x).__name__
    return TypeError("unsupported operand parent(s) for %%: '%s' and '%s'" % (name(a), name(m)))


def _real_power_mod(a, k, m):
    """power_mod(a, k, m) for numbers a and m, m nonzero, where one of them
    is not an integer or a rational; None where both are.  The rule is that
    of %: the elements of RR and of the RealFields have it, with each other
    and with rational numbers, and a Python float has Python's; RDF, the
    complex fields, SR and QQbar have none."""
    exact = [isinstance(x, (int, _Fraction)) for x in (a, m)]
    ka, km = _real_kind(a), _real_kind(m)
    if all(exact):
        return None
    if not exact[0] and ka in (None, "rdf") or not exact[1] and km is None:
        raise _no_remainder(a, m)
    if exact[0]:
        if isinstance(a, _Fraction):
            # (a residue modulo the integer that m is)
            n, d = _int_arg(m), a.denominator
            a = int(a.numerator) if d == 1 else int(a.numerator) * inverse_mod(int(d), n) % n
            if k in (-1, 0, 1):
                return power_mod(a, k, n)
        if km != "rr":
            raise _no_remainder(a, m)
        a = m.parent()(a)
    elif km == "rdf":
        if ka != "rr" or a.parent() is not RR:
            raise _no_remainder(a, m)
        m = RR(m)
    elif ka == "float":
        if isinstance(m, _Fraction):
            return power_mod(_int_arg(a), k, _int_arg(m))
        if km == "rr":
            a = m.parent()(a)
        elif k < 0 and m == 1:
            return 0.0
    elif km == "float":
        if a.parent() is RR:
            m = RR(m)
        else:
            a = float(a)
    elif km == "rr" and m.parent() is not a.parent():
        R = (a + m).parent()  # (the lower precision)
        a, m = R(a), R(m)
    ka = _real_kind(a)
    R = float if ka == "float" else a.parent()
    if k == 0 or m == 1:
        return R(0 if m == 1 else 1)
    if k < 0:
        x = inverse_mod(_int_arg(a), _int_arg(m))
        return x if k == -1 else power_mod(x, -k, m)
    # in a's field, by its %: in RR the absolutely smallest remainder
    try:
        n, q = _int_arg(a), _int_arg(m)
    except (TypeError, ValueError, OverflowError):
        n = None
    if n is not None and q.bit_length() * 2 > (R.precision() if ka == "rr" else 53):
        # (exactly, where the products would be rounded)
        x = pow(n, k, q)
        return R(x - q if ka == "rr" and 2 * abs(x) > abs(q) else x)
    m = R(m)
    return _power_by_squaring(a % m, k, m)


def _power_by_squaring(a, k, m):
    """a^k reduced by % m after each product, for k > 0 and a reduced."""
    r = None
    while True:
        if k & 1:
            r = a if r is None else r * a % m
        k >>= 1
        if not k:
            return r
        a = a * a % m


def power_mod(a, k, m):
    """sage_all's power_mod, but for its plain integers."""
    ff = _sage_ff_mod()
    if isinstance(k, (ff.IntegerMod, ff.FiniteFieldElement)):
        raise ff._ring_exponent_error(k)
    k = _int_arg(k)
    if not m:
        raise ZeroDivisionError("modulus must be nonzero")
    if _modulus_poly(a) or _modulus_poly(m):
        if not _modulus_poly(a):
            if isinstance(a, ff.IntegerMod) and m.degree() <= 0:
                return power_mod(a, k, _constant_modulus(m))
            if type(a) in (float, bool, complex) or isinstance(a, str) or isinstance(a, _Fraction) and m.degree() > 0 or type(a).__name__ == "Expression":
                raise _no_remainder(a, m)
    elif not isinstance(a, ff.IntegerMod):
        x = _real_power_mod(a, k, m)
        if x is not None:
            return x
    a, m, P = _modular_operands(a, m)
    if isinstance(m, int) and isinstance(a, int):
        if m == 0:
            raise ZeroDivisionError("modulus must be nonzero")
        if m == 1:
            x = 0
        elif k == 0:
            x = 1
        elif k == -1:
            x = inverse_mod(a, m)
        else:
            x = pow(a, k, m) if k > 0 else pow(inverse_mod(a, m), -k, m)
        return x if P is None else P(x)
    if P is None:
        return pow(a, k, m)
    if not m:
        raise ZeroDivisionError("modulus must be nonzero")
    x = _constant_power_mod(a, k, m)
    if x is not None:
        return x
    if k <= 0:
        if k == 0:
            return P(0) if m == 1 else P(1)
        a, k = _poly_inverse_mod(a, m), -k
    if type(a).__name__ == "Polynomial_ff":
        return pow(a, k, m)  # (the engine's)
    return _power_by_squaring(a % m, k, m)


# ------------------------------------------------------------------ Factorization's methods (self is one)

def _exponents(self):
    """{prime: exponent}, the exponents of a repeated prime added up and
    those that are 0 left out."""
    d = {}
    for p, e in self:
        d[p] = d.get(p, 0) + e
    return {p: e for p, e in d.items() if e}


def _merged(self, other, op):
    """The primes of both, each with the exponent op(e, f), 0 where one of
    the two does not have it; without the unit."""
    a, b = _exponents(self), _exponents(other)
    primes = [*a, *(p for p in b if p not in a)]
    try:
        primes.sort()
    except (TypeError, ValueError, NotImplementedError):
        pass  # (primes without an order stay as they came)
    pairs = [(p, op(a.get(p, 0), b.get(p, 0))) for p in primes]
    return [(p, Integer(e)) for p, e in pairs if e]


def _unit_power(self, n):
    u = self._unit
    if isinstance(u, (int, _Fraction)):
        if u in (1, -1):
            return u if n % 2 else u * u
        u = QQ(u)  # (exactly, for a negative n)
    return u ** n


def radical(self):
    if any(e <= 0 for _, e in self):
        raise ValueError("all exponents in the factorization must be positive")
    return Factorization([(p, Integer(1)) for p in _exponents(self)])


def times(self, other):
    if isinstance(other, (int, _Fraction)):
        other = factor(other)
    if not isinstance(other, Factorization):
        return NotImplemented
    return Factorization(_merged(self, other, lambda e, f: e + f), self._unit * other._unit)


def over(self, other):
    if isinstance(other, (int, _Fraction)):
        other = factor(other)
    if not isinstance(other, Factorization):
        return NotImplemented
    return Factorization(_merged(self, other, lambda e, f: e - f), self._unit * _unit_power(other, -1))


def power(self, n):
    # (an integral real number too, as Sage: F^2.0)
    n = Integer(n) if _real_kind(n) is not None and n == int(n) else _integer_exactly(n)
    if not n:
        return Factorization([])
    return Factorization([(p, Integer(e * n)) for p, e in self], _unit_power(self, n), False, False)


def inverted(self):
    return Factorization([(p, -e) for p, e in _exponents(self).items()], _unit_power(self, -1))


def plus(self, other):
    if isinstance(other, Factorization):
        other = other.value()
    elif isinstance(other, list):
        return NotImplemented
    return self.value() + other


def rplus(self, other):
    return NotImplemented if isinstance(other, list) else other + self.value()


def minus(self, other):
    if isinstance(other, Factorization):
        other = other.value()
    elif isinstance(other, list):
        return NotImplemented
    return self.value() - other


def rminus(self, other):
    return NotImplemented if isinstance(other, list) else other - self.value()


def common(self, other):
    if not isinstance(other, Factorization):
        raise NotImplementedError("can't take gcd of factorization and non-factorization")
    a, b = _exponents(self), _exponents(other)
    return Factorization([(p, e) for p, e in _merged(self, other, min) if p in a and p in b])


def multiple(self, other):
    if not isinstance(other, Factorization):
        raise NotImplementedError("can't take lcm of factorization and non-factorization")
    return Factorization(_merged(self, other, max))
