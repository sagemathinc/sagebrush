"""round, signif, complex division and powers, %% and %/%.

The letters in the comments are the rows of rill-tests/basis/rounding/BASIS.md.  joined.py says how Rill calls these
functions.
"""
import math
import re
import unicodedata

from ...adapt import dbl, deparse, has_class, int_, is_df, is_factor, reserve
from ...eval import NotSupported, RError
from ...values import NULL, PartNA, RList, RVector, cplx_of
from ..arithmetic import vector_ops

INF, NAN = math.inf, math.nan
TWO63 = 9223372036854775808.0
COUNTED = ('logical', 'integer', 'double')
DATED = ('Date', 'POSIXct', 'POSIXlt', 'POSIXt')


# ---------------------------------------------------------------- exact helpers

def quotient(n, d):
    """The double nearest to n/d for whole numbers, d > 0."""
    try:
        return n / d
    except OverflowError:
        return INF if n > 0 else -INF


def whole_to_double(n):
    try:
        return float(n)
    except OverflowError:
        return INF if n > 0 else -INF


def nearest_whole(d):
    """The whole number nearest to a finite d, a half upwards.  R50"""
    n, half = d.as_integer_ratio()
    return (2 * n + half) // (2 * half)


def _missing_digits(digits):
    """The rule for one value when digits is None or NaN.  R23"""
    def rule(x):
        return None if x is None or digits is None else NAN
    return rule


# ---------------------------------------------------------------- round

TENS = [10.0 ** k for k in range(23)]          # all exact, as 5^22 < 2^53


def _by_definition(x, places):
    """The nearer of the two decimals around a finite x > 0, places not 0."""
    n, d = x.as_integer_ratio()
    unit = 10 ** abs(places)
    if places < 0:                                      # R48: multiples of unit, compared as they are
        k, rest = divmod(n, d * unit)
        above = 2 * rest - d * unit
        if above > 0 or above == 0 and k % 2:
            higher = whole_to_double((k + 1) * unit)
            if higher < INF:                            # R6
                return higher
        return whole_to_double(k * unit)
    k = n * unit // d                                   # R47: doubles nearest to the decimals
    if places <= 22 and k < 9007199254740992:
        low, high = k / TENS[places], (k + 1) / TENS[places]
    else:
        low, high = quotient(k, unit), quotient(k + 1, unit)
    if x <= 2 * low and high <= 2 * x:                  # R55: both differences are exact
        below, over = x - low, high - x
        return high if below > over or below == over and k % 2 else low
    if high == INF:
        return low
    import fractions
    here = fractions.Fraction(n, d)
    above = (here - fractions.Fraction(low)) - (fractions.Fraction(high) - here)
    return high if above > 0 or above == 0 and k % 2 else low


def _whole_places(x):
    if x != x or abs(x) >= 4503599627370496.0:          # from 2^52 on every double is whole
        return x
    return math.copysign(float(round(x)), x)            # half to even, exact


def _places_rule(places):
    """A function rounding one double to a whole number of places."""
    if places == 0:
        return _whole_places
    if places >= 1074:                                  # R4
        return lambda x: x
    if places < -308:                                   # R48, R49: half of 10^309 is beyond every double
        return lambda x: x if x - x != 0 else math.copysign(0.0, x)
    small = abs(places) <= 22
    unit = TENS[abs(places)] if small else 0.0
    up = places > 0
    reach = 10.0 ** min(places, 308) if up else 0.0
    floor, copysign = math.floor, math.copysign

    def rule(x):
        if x == 0 or x - x != 0:                        # zero, NaN, Inf
            return x
        a = abs(x)
        if small:
            y = a * unit if up else a / unit
            if y < 562949953421312.0:                   # 2^49; R3
                k = floor(y)
                off = y - k - 0.5
                if abs(off) > y * 8.9e-16 + 8.9e-16:
                    if off > 0:
                        k += 1
                    return copysign(k / unit if up else k * unit, x)
        if up and a * reach >= 72057594037927936.0:     # 2^56; R4
            return x
        if 0 < places <= 308 and a * reach < 0.25:      # R56
            return copysign(0.0, x)
        return copysign(_by_definition(a, places), x)   # R8, R49
    return rule


def _rounder(digits):
    """The rule of round() for one value of digits (a float, None or NaN)."""
    if digits is None or digits != digits:
        return _missing_digits(digits)
    rule = _places_rule(nearest_whole(min(max(digits, -400.0), 1100.0)))        # the same rule beyond both ends
    return lambda x: x if x is None else rule(x)


# ---------------------------------------------------------------- signif

def _decimal_digits(a):
    """Shortest decimal of a finite double a > 0: digits as text, and the power of ten of the last."""
    body, _, power = repr(a).partition('e')
    whole, _, part = body.partition('.')
    if part == '0':
        part = ''
    text = (whole + part).lstrip('0')
    low = int(power or 0) - len(part)
    short = text.rstrip('0')
    return short, low + len(text) - len(short)


def _keep_digits(x, count):
    """For finite x != 0.  S23"""
    a = abs(x)
    text, low = _decimal_digits(a)
    drop = len(text) - count
    if drop <= 0:
        return x
    places = -low - drop
    k, tail = int(text[:count]), text[count:]
    half = '5' + '0' * (drop - 1)
    if tail > half or tail == half and k % 2:
        k += 1
    result = float(f'{k}e{-places}')
    if result == INF:                                   # S4
        result = float(f'{k - 1}e{-places}')
    return math.copysign(result, x)


def _signif_count(digits):
    """1 to 22.  S24"""
    return nearest_whole(min(max(digits, 1.0), 22.0))


def _signifier(digits):
    if digits is None or digits != digits:
        return _missing_digits(digits)
    count = _signif_count(digits)
    if count >= 17:                    # S8: no shortest decimal has more than 17
        return lambda x: x
    top, log10, floor = TENS[count] if count <= 12 else 0.0, math.log10, math.floor

    def rule(x):
        if x is None or x == 0 or x - x != 0:
            return x
        if top:
            # a in units of the last digit kept, off by less than 1e-3: away from the middle between two whole
            # numbers it says which of them S23's shortest decimal is nearer to; one exact step gives the double
            a = x if x > 0 else -x
            places = count - 1 - floor(log10(a))
            if -23 < places < 23:
                y = a * TENS[places] if places >= 0 else a / TENS[-places]
                k = floor(y)
                off = y - k - 0.5
                if top <= y * 10 and y < top and (off > 1e-3 or off < -1e-3):
                    if off > 0:
                        k += 1
                    a = k / TENS[places] if places >= 0 else k * TENS[-places]
                    return a if x > 0 else -a
        return _keep_digits(x, count)
    return rule


# ---------------------------------------------------------------- complex round and signif

def rounded_complex(z, digits):
    """round() of one complex number, part by part.  R20"""
    try:
        z = None if z is None else complex(z)
        digits = None if digits is None else float(digits)
    except (TypeError, ValueError, OverflowError):
        raise NotSupported('rounded_complex() needs a complex number and a number of digits') from None
    if z is None or digits is None:
        return None                                     # R23
    rule = _rounder(digits)
    return complex(rule(z.real), rule(z.imag))


def _signif_complex(z, digits):
    """S11, S25"""
    if z is None or digits is None:
        return None
    if digits != digits:
        return complex(NAN, NAN)
    size = max((abs(p) for p in (z.real, z.imag) if p - p == 0), default=0.0)
    if size == 0:
        return z
    count = _signif_count(digits)
    text, low = _decimal_digits(size)
    places = count - (len(text) + low)
    rule = _places_rule(places)
    return complex(rule(z.real), rule(z.imag))


def _finite(z):
    return z.real - z.real == 0 and z.imag - z.imag == 0


# ---------------------------------------------------------------- the calls of round and signif

def _bind(args, formals, call):
    got, places = {}, list(formals)
    for name, value in args:
        if name in places:
            places.remove(name)
            got[name] = value
    for name, value in args:
        if name in formals:
            continue
        if name is not None or not places:
            raise RError('there is an argument this function has no use for', call)
        got[places.pop(0)] = value
    return got


def _as_floats(v):
    return [None if e is None else float(e) for e in v.data]


def _round_column(function, sess, call, column, wanted, rows):
    """One column of a data frame, digits running down it.  R26, R32, R34, R52"""
    if len(wanted) > (min(rows, len(column.data)) if rows or column.data else 1):  # (without rows one digit fits)
        raise NotSupported('rounding a data frame with more digits than it has rows')
    dim = _attribute(column, 'dim')
    labelled = dim is not None and len(dim.data) == 1
    bare = _without(column, 'names', *(('dimnames',) if labelled else ()))
    return function(sess, call, [('x', bare), ('digits', dbl(wanted))])


def _only_difftime(x):
    """A time difference whose only class is that, or anything else.  R53"""
    if has_class(x, 'difftime') and len(x.attrs['class'].data) > 1:
        raise NotSupported('a time difference that has a further class')
    return x


def _digits_function(name, start, single, single_complex):
    def function(sess, call, args):
        got = _bind(args, ('x', 'digits'), call)
        if 'x' not in got:
            raise RError('argument "x" is missing, with no default', call)
        x, digits = got['x'], got.get('digits', None)
        if name == 'round' and any(has_class(x, c) for c in DATED[1:]):            # R25, R40
            one = digits.data if isinstance(digits, RVector) and not is_factor(digits) else None
            if 'digits' in got and digits is not NULL and (one is None or len(one) != 1 or digits.type != 'character' and one[0] != 0):
                raise RError('round() of date-times needs the name of a unit', call)
            raise NotSupported('round() of date-times')
        if 'digits' not in got:
            wanted, extra = [start], None
        else:
            if digits is NULL or isinstance(digits, (RVector, RList)) and len(digits.data) == 0:
                raise RError('invalid second argument of length 0', call)          # R14
            if is_df(x) and any(getattr(column, 'type', '') == 'complex' for column in x.data) or getattr(x, 'type', '') == 'complex':
                if not isinstance(digits, RVector) or digits.type not in COUNTED or _attribute(digits, 'class') is not None:       # S26
                    raise NotSupported(f'{name}() of complex numbers with digits that are no plain numbers')
            elif is_factor(digits):
                raise RError('non-numeric argument to mathematical function', call)
            if not isinstance(digits, RVector) or digits.type not in COUNTED:
                raise RError('non-numeric argument to mathematical function', call)
            wanted, extra = _as_floats(digits), digits.attrs
        if is_df(x):                                                               # R18
            columns = []
            for column in x.data:
                plain = isinstance(column, RVector) and column.type in COUNTED + ('complex',)
                if not plain or is_factor(column) or any(has_class(column, c) for c in DATED + ('difftime',)):
                    if plain and column.type in ('logical', 'complex'):            # R37
                        raise NotSupported(f'{name}() of a data frame with dates or time differences that are no numbers')
                    raise RError(f'{name}() needs a data frame whose columns are all plain numbers', call)
            for column in x.data:
                kinds = _attribute(column, 'class')
                if kinds is not None and not set(kinds.data) <= {'AsIs', 'ts', 'mts', 'matrix', 'array', 'table', 'noquote'}:  # R32, R34, R38
                    raise NotSupported(f'{name}() of a data frame with a column that has a class')
                columns.append(_round_column(function, sess, call, column, wanted, _rows(x) or len(x.attrs['row.names'].data)))
            return RList(columns, x.attrs)
        if any(has_class(x, c) for c in DATED):                                    # R21, R25
            if name != 'round':
                raise RError(f'{name}() has no meaning for dates and date-times', call)
        if not isinstance(x, RVector) or x.type not in COUNTED + ('complex',):
            raise RError('non-numeric argument to mathematical function', call)    # R15
        if is_factor(x):
            raise RError(f'{name}() has no meaning for a factor', call)
        x = _only_difftime(x)
        n, m = len(x.data), len(wanted)
        if n == 0:
            return RVector('complex' if x.type == 'complex' else 'double', [], x.attrs)
        size = max(n, m)
        attrs = x.attrs if n >= m else extra                                       # R17
        if n < m and (has_class(x, 'Date') or has_class(x, 'difftime')):           # R53
            raise NotSupported(f'{name}() of dates or time differences with more digits than values')
        kind = 'complex' if x.type == 'complex' else 'double'
        with reserve(size, kind):
            if kind == 'complex':
                if any(type(z) is PartNA for z in x.data):
                    raise NotSupported(f'{name}() of a complex number with one missing part')
                data = [single_complex(x.data[i % n], wanted[i % m]) for i in range(size)]
            else:
                values = x.data if x.type == 'double' else _as_floats(x)
                rules = {}
                for d in wanted:
                    if d not in rules:
                        rules[d] = single(d)
                if m == 1:
                    rule = rules[wanted[0]]
                    data = [rule(e) for e in values]
                else:
                    line = [rules[d] for d in wanted]
                    data = [line[i % m](values[i % n]) for i in range(size)]
        return RVector(kind, data, attrs)
    return function


r_round = _digits_function('round', 0.0, _rounder, rounded_complex)
r_signif = _digits_function('signif', 6.0, _signifier, _signif_complex)


# ---------------------------------------------------------------- complex division

def _gauss(z):
    """A finite complex z as (a, b, s): (a + bi) / 2^s with whole a, b."""
    a, p = z.real.as_integer_ratio()
    b, q = z.imag.as_integer_ratio()
    s = max(p, q)
    return a * (s // p), b * (s // q), s.bit_length() - 1


def _scaled(n, d, shift):
    """n/d * 2^shift, rounded once."""
    if n == 0:
        return 0.0                                      # D2
    return quotient(n << shift, d) if shift >= 0 else quotient(n, d << -shift)


def _real_ratio(x, y):
    """x/y of doubles, y a zero"""
    if x == 0 or x != x:
        return NAN
    return math.copysign(INF, x) * math.copysign(1.0, y)


def _sign(n):
    return (n > 0) - (n < 0)


def _corner(z):
    """Signs of the infinite parts, 0 for the others."""
    return [int(math.copysign(1, p)) if abs(p) == INF else 0 for p in (z.real, z.imag)]


def complex_quotient(z, w):
    if z is None or w is None:                          # D7
        return None
    if w == 0:                                          # D3, D8
        return complex(_real_ratio(z.real, w.real), _real_ratio(z.imag, w.real))
    if _finite(z) and _finite(w):                       # D1
        a, b, s = _gauss(z)
        c, d, t = _gauss(w)
        size = c * c + d * d
        return complex(_scaled(a * c + b * d, size, t - s), _scaled(b * c - a * d, size, t - s))
    if _finite(w):
        a, b = _corner(z)
        if not (a or b):
            return complex(NAN, NAN)
        c, d = _sign(w.real), _sign(w.imag)             # D4, D9

        def total(p, q):
            return p * INF if p == q or not q else q * INF if not p else NAN
        return complex(total(a * c, b * d), total(b * c, -a * d))
    c, d = _corner(w)
    if (c or d) and _finite(z):                         # D6
        import fractions
        a, b = fractions.Fraction(z.real), fractions.Fraction(z.imag)
        return complex(-0.0 if a * c + b * d < 0 else 0.0, -0.0 if b * c - a * d < 0 else 0.0)
    return complex(NAN, NAN)


# ---------------------------------------------------------------- complex powers

LARGEST = 2.0 ** 25                                     # P10
_pi_store = {}


def _pi(digits):
    """P5"""
    if digits not in _pi_store:
        import decimal
        one = 10 ** (digits + 10)

        def arc(n):
            total = term = one // n
            k, sign = 1, 1
            while term:
                term //= n * n
                k, sign = k + 2, -sign
                total += sign * (term // k)
            return total
        with decimal.localcontext() as c:
            c.prec = digits + 5
            _pi_store[digits] = decimal.Decimal(4 * (4 * arc(5) - arc(239))) / one
    return _pi_store[digits]


def _arc_tangent(t):
    """For 0 <= t <= 1 in the current precision."""
    import decimal
    turns = 0
    while t > decimal.Decimal('0.05'):
        t = t / (1 + (1 + t * t).sqrt())
        turns += 1
    square, total, power, k = t * t, t, t, 1
    while True:
        power = -power * square
        k += 2
        new = total + power / k
        if new == total:
            return total * 2 ** turns
        total = new


def _sine_cosine(r):
    """For |r| < 0.8 in the current precision."""
    import decimal
    square = r * r
    results = []
    for term, k in ((r, 1), (decimal.Decimal(1), 0)):
        total = term
        while True:
            term = -term * square / ((k + 1) * (k + 2))
            k += 2
            new = total + term
            if new == total:
                break
            total = new
        results.append(total)
    return results


def _repeated_squaring(a, b, k):
    """(a + bi)^k for whole a, b and k >= 1, exactly, from the highest bit down.  P2"""
    p, q = a, b
    for bit in bin(k)[3:]:
        p, q = (p - q) * (p + q), 2 * p * q
        if bit == '1':
            p, q = p * a - q * b, p * b + q * a
    return p, q


def _whole_power(a, b, s, k):
    """((a + bi) / 2^s)^k, each part rounded once."""
    p, q = _repeated_squaring(a, b, abs(k))
    if k > 0:
        return complex(_scaled(p, 1, -s * k), _scaled(q, 1, -s * k))
    size = p * p + q * q
    return complex(_scaled(p, size, -s * k), _scaled(-q, size, -s * k))


def _log_modulus(square):
    """Half the logarithm of the exact squared modulus, in the current precision.  P15"""
    import decimal
    import fractions
    def number(q):
        return decimal.Decimal(q.numerator) / decimal.Decimal(q.denominator)
    e = square - 1
    if abs(e) > fractions.Fraction(1, 8):
        return number(square).ln() / 2
    t = number(e / (2 + e))
    total, power, k = t, t, 1
    while t:
        power *= t * t
        k += 2
        new = total + power / k
        if new == total:
            break
        total = new
    return total


def _polar_power(z, a, b, w):
    """exp(w log z) with guard digits.  P3, P4"""
    import decimal
    import fractions
    D = decimal.Decimal
    u, v = fractions.Fraction(w.real), fractions.Fraction(w.imag)
    eighth = None                                       # angle of z in units of pi/4, if whole
    if b == 0:
        eighth = 0 if a > 0 else int(math.copysign(4, z.imag))
    elif a == 0:
        eighth = 2 if b > 0 else -2
    elif abs(a) == abs(b):
        eighth = (1 if a > 0 else 3) * (1 if b > 0 else -1)
    unit = abs(z.real) in (0, 1) and abs(z.imag) in (0, 1) and abs(z.real) + abs(z.imag) == 1
    size = max(abs(w.real), abs(w.imag))
    spent = max(0, math.frexp(size)[1] * 3 // 10)       # digits the exponent's size uses up
    guard = 50 + spent
    n, d = z.real.as_integer_ratio(), z.imag.as_integer_ratio()
    while guard < 2000:
        with decimal.localcontext(decimal.Context(prec=guard, Emax=decimal.MAX_EMAX, Emin=decimal.MIN_EMIN)):
            pi = _pi(guard)
            x, y = D(n[0]) / D(n[1]), D(d[0]) / D(d[1])
            square = fractions.Fraction(z.real) ** 2 + fractions.Fraction(z.imag) ** 2
            log = _log_modulus(square)
            if eighth is not None:
                angle = eighth * pi / 4
            else:
                low, high = sorted((abs(x), abs(y)))
                angle = _arc_tangent(low / high)
                if abs(y) > abs(x):
                    angle = pi / 2 - angle
                if x < 0:
                    angle = pi - angle
                if y < 0:
                    angle = -angle
            du, dv = D(u.numerator) / D(u.denominator), D(v.numerator) / D(v.denominator)
            growth = du * log - dv * angle
            if growth < -800:                           # below half the smallest double
                return 0j
            if size > LARGEST and not (unit and v == 0 and u.denominator == 1):
                raise NotSupported('a complex power with an exponent this large')
            exact = eighth is not None and v * (not unit) == 0
            if exact:
                quarters = u * eighth / 2               # the angle in units of pi/2
                turn = round(quarters)
                rest = quarters - turn
                r = D(rest.numerator) / D(rest.denominator) * pi / 2
            else:
                whole = du * angle + dv * log
                turn = int((whole / (pi / 2)).to_integral_value())
                r = whole - turn * (pi / 2)
                one_term = turn == 0 and (v == 0 or u == 0 or eighth == 0)
                if not one_term and abs(r) < D(10) ** (spent + 29 - guard):
                    guard *= 2                          # lost too much; again with more
                    continue
            sine, cosine = _sine_cosine(r)
            re_, im_ = ((cosine, sine), (-sine, cosine), (-cosine, -sine), (sine, -cosine))[turn % 4]
            scale = min(growth, D(100000)).exp()
            parts = [0.0 if p == 0 else float(p * scale) for p in (re_, im_)]
            return complex(*parts)
    raise NotSupported('a complex power whose angle is this close to an axis')


def _times(z, w):
    """The product as annex G has it: an infinite factor gives an infinite product.  P16"""
    a, b, c, d = z.real, z.imag, w.real, w.imag
    x, y = a * c - b * d, a * d + b * c
    if x == x or y == y or _infinite(z) + _infinite(w) == 0:
        return complex(x, y)

    def reduced(v):                                     # to the corners of a square around 0
        if _infinite(v):
            return [math.copysign(1.0 if abs(p) == INF else 0.0, p) for p in (v.real, v.imag)]
        return [math.copysign(0.0, p) if p != p else p for p in (v.real, v.imag)]
    (a, b), (c, d) = reduced(z), reduced(w)
    return complex(INF * (a * c - b * d), INF * (a * d + b * c))


def _infinite(z):
    return abs(z.real) == INF or abs(z.imag) == INF


def _logarithm(z):
    """log z as annex G has it.  P16; for finite z from the exact squared modulus, P22"""
    import decimal
    import fractions
    if _finite(z):
        with decimal.localcontext(decimal.Context(prec=40, Emax=decimal.MAX_EMAX, Emin=decimal.MIN_EMIN)):
            square = fractions.Fraction(z.real) ** 2 + fractions.Fraction(z.imag) ** 2
            size = float(_log_modulus(square)) or (square > 1) * 5e-324 - (square < 1) * 5e-324      # never 0 unless it is
    else:
        size = INF if _infinite(z) else NAN
    return complex(size, math.atan2(z.imag, z.real))


def _limit_power(z, w):
    """z^w for z != 0 and w != 0 if a part of either is infinite or NaN.  P16, P20, P21"""
    if w == 1:
        return z
    log = _logarithm(z)
    e = _times(w, log)
    if e.real == -INF:
        return 0j
    if e.imag - e.imag != 0:
        return complex(INF if e.real == INF else NAN, NAN)
    if e.real != e.real:
        return complex(NAN, 0.0 if e.imag == 0 else NAN)
    if e.real == INF:                                   # nothing else is left: a part of z or w isn't finite, so one of e isn't
        return complex(INF, 0.0) if e.imag == 0 else complex(INF * math.cos(e.imag), INF * math.sin(e.imag))
    raise NotSupported('this power of a complex number that is not finite')


def complex_power(z, w, real_exponent=False):
    """z^w; real_exponent tells that a missing w was a real NA made complex."""
    if w is not None and w == 0:                        # P1
        return 1 + 0j
    if w is None:                                       # P23
        return cplx_of(None, 0.0) if z is not None and z == 0 and real_exponent else complex(NAN, NAN)
    if z is None:
        whole = _finite(w) and w.imag == 0 and w.real == math.floor(w.real)
        return None if whole else complex(NAN, NAN)
    if z == 0:                                          # P6, P18
        if w.imag != 0:
            return complex(NAN, NAN)
        return complex(NAN, 0.0) if w.real != w.real else 0j if w.real > 0 else complex(INF, 0.0)
    if not (_finite(z) and _finite(w)):
        return _limit_power(z, w)
    if z == 1 and math.copysign(1, z.imag) > 0:         # P13
        return 1 + 0j
    a, b, s = _gauss(z)
    if w.imag == 0 and abs(w.real) <= 1024 and w.real == math.floor(w.real):
        k = int(w.real)
        both = a | b                                    # take out common powers of two
        twos = (both & -both).bit_length() - 1
        a, b, s = a >> twos, b >> twos, s - twos
        if max(abs(a), abs(b)).bit_length() * abs(k) <= 131072:
            return _whole_power(a, b, s, k)
    return _polar_power(z, a, b, w)


def _shows_parts(name, x, y, real_x):
    """Whether one missing part of an operand leaves the other part of the result defined, or NaN, in R: refused.  P24"""
    missing_x, missing_y = type(x) is PartNA, type(y) is PartNA
    if not (missing_x or missing_y or name == '/' and x is None and real_x):
        return False
    for v, missing in ((x, missing_x), (y, missing_y)):
        parts = [] if v is None else [v.imag if v.na == 'r' else v.real] if missing else [complex(v).real, complex(v).imag]
        if any(p != p or missing and abs(p) == INF for p in parts):
            return True
    if name == '/':
        if missing_y:
            return y.na == 'i' and y.real == 0
        return y is not None and y == 0
    if missing_x:
        return missing_y or y is not None and y == 1
    return x is not None and (x == 0 or _infinite(complex(x)))


# ---------------------------------------------------------------- %% and %/%


def _exact_floor(x, y):
    """The floor of the exact quotient of two finite doubles, y != 0, rounded once.  M98, M100"""
    q = x / y
    if q - q != 0:                                      # M101
        return q
    k = math.floor(q)
    if k != q and abs(q) < 4503599627370496.0:          # between two whole numbers that are doubles
        return float(k)
    a, b = x.as_integer_ratio()
    c, d = y.as_integer_ratio()
    if c < 0:
        a, c = -a, -c
    return whole_to_double(a * d // (b * c))


def _exact_remainder(x, y):
    """x - y*floor(x/y) of two finite doubles, y != 0, rounded once.  M98, M99"""
    if abs(x / y) == INF:                               # M101
        return NAN
    r = math.fmod(x, y)                                 # exact
    if r == 0:
        return 0.0
    return r if (r > 0) == (y > 0) else r + y


def floor_quotient(x, y):
    """x %/% y of two doubles"""
    if x is None or x != x:                             # M9
        return x
    if y is None or y != y:
        return y
    if y == 0:                                          # M8
        return _real_ratio(x, y)
    if x - x != 0:                                      # M7
        return NAN if abs(y) == INF else math.copysign(INF, x) * math.copysign(1, y)
    if abs(y) == INF:
        return 0.0 if x == 0 or (x > 0) == (y > 0) else -1.0
    return _exact_floor(x, y)


def floor_remainder(x, y):
    """(x %% y, whether to warn) of two doubles"""
    if y is not None and y == 0:
        return NAN, False
    if x is None or y is None:
        return None, False
    if x - x != 0 or y != y:
        return NAN, False
    if abs(y) == INF:
        return (x if x == 0 or (x > 0) == (y > 0) else y), False
    return _exact_remainder(x, y), TWO63 < abs(x / y) < INF                      # M4


# ---------------------------------------------------------------- calls of the operators

def _attribute(v, name):
    """None if absent; NULL is as good as absent.  M41"""
    value = (v.attrs or {}).get(name)
    return None if value is NULL else value


ONE_IN_AN_ARRAY = 'an array of one element beside a longer vector is taken as a vector'


def _beside_one(vector, texts):
    """Attributes of a longer vector beside an array of one element.  M28, M102"""
    if texts is IN_FRAME:
        return _without(vector, 'names').attrs
    if _attribute(vector, 'names') is not None:
        raise NotSupported('an operator on a vector with names and an array of one element')
    return vector.attrs


def _empty_shape(a, b):
    """Names of a result without elements: those of the first operand that has none.  M103"""
    names = _attribute(b if a.data else a, 'names')
    return {} if names is None else {'names': names}


def _shape(a, b, n, call, warn, texts):
    """Attributes of the result, of type kind, of a binary operator on plain operands.  M12, M28"""
    if not a.attrs and not b.attrs:
        return None
    da, db = _attribute(a, 'dim'), _attribute(b, 'dim')
    if da is not None and db is not None:
        if list(da.data) != list(db.data):
            raise RError('the two arrays have different dimensions', call)
    elif da is not None or db is not None:
        array, vector = (a, b) if da is not None else (b, a)
        if len(vector.data) > len(array.data) > 0:
            if len(array.data) > 1:
                raise RError('the vector is longer than the array beside it', call)
            warn(ONE_IN_AN_ARRAY)
            return _beside_one(vector, texts)
    out, boxed = {} if n else _empty_shape(a, b), []
    for v in (b, a):                                    # the first operand has the last word
        if len(v.data) != n:
            continue
        if _attribute(v, 'dim') is not None:
            boxed.append(v)
        if n:
            out.update((v.attrs or {}).items())
    for key in ('dim', 'dimnames') + (('names',) if boxed else ()):
        out.pop(key, None)
    for v in boxed:
        for key in ('dim', 'dimnames'):
            value = _attribute(v, key)
            if value is not None and value is not NULL:
                out[key] = value
    return out or None


def _without(v, *keys):
    return RVector(v.type, v.data, {k: w for k, w in (v.attrs or {}).items() if k not in keys} or None)


def _result_type(name, a, b):
    if 'complex' in (a.type, b.type):
        return 'complex'
    return 'integer' if name in ('%%', '%/%') and 'double' not in (a.type, b.type) else 'double'


def _values(name, call, sess, a, b):
    """(type, data) for two vectors taken together element by element"""
    na, nb = len(a.data), len(b.data)
    n = max(na, nb) if na and nb else 0
    kind = _result_type(name, a, b)
    several, whole, counted = kind == 'complex', kind == 'integer', name in ('%%', '%/%')
    if n == 0:
        return kind, []
    if n % na or n % nb:
        sess.warn('the longer operand is not a whole number of copies of the shorter', call)
    with reserve(n, kind):
        if whole and nb == 1 and b.data[0]:             # M10
            c = b.data[0]
            try:
                return kind, [x % c for x in a.data] if name == '%%' else [x // c for x in a.data]
            except TypeError:                           # an NA among them
                pass
        left = a.data if na == n else [a.data[i % na] for i in range(n)]
        right = b.data if nb == n else [b.data[i % nb] for i in range(n)]
        if several:
            real = b.type != 'complex'
            if any(_shows_parts(name, x, y, a.type != 'complex') for x, y in zip(left, right)):                     # P24
                raise NotSupported(f'the operator {name} for a complex number with one missing part and this other operand')
            left, right = _as_complex(RVector(a.type, left)), _as_complex(RVector(b.type, right))
            if name == '/':
                return kind, [complex_quotient(x, y) for x, y in zip(left, right)]
            return kind, [complex_power(x, y, real) for x, y in zip(left, right)]
        if not counted:
            made = vector_ops.binary(sess, call, name, RVector(a.type, left, None), RVector(b.type, right, None))
            return made.type, made.data
        if whole:                                       # M10
            return kind, [None if x is None or y is None or y == 0 else int(x % y if name == '%%' else x // y)
                          for x, y in zip(left, right)]
        left, right = _as_floats(RVector(a.type, left)), _as_floats(RVector(b.type, right))
        if name == '%/%':
            return kind, [floor_quotient(x, y) for x, y in zip(left, right)]
        data = []
        for x, y in zip(left, right):
            value, warn = floor_remainder(x, y)
            if warn:                                    # M4
                sess.warn('probable complete loss of accuracy in modulus', None)
            data.append(value)
        return kind, data


def _plain_pair(name, sess, call, a, b, texts=None):
    """Two operands whose classes, if any, are just attributes here"""
    a, b = [RVector('integer', [], None) if v is NULL else v for v in (a, b)]                              # M29
    for v in (a, b):
        if not isinstance(v, RVector) or v.type not in COUNTED + ('complex',):
            raise RError('an operand of this operator is not a number', call)
    na, nb = len(a.data), len(b.data)
    if name in ('%%', '%/%') and 'complex' in (a.type, b.type) and na and nb:                              # M16
        raise RError('unimplemented complex operation', None)

    attrs = _shape(a, b, max(na, nb) if na and nb else 0, call, lambda text: sess.warn(text, call), texts)
    kind, data = _values(name, call, sess, a, b)
    return RVector(kind, data, attrs)


def _method(v):
    """Which of the classes with rules of their own a value has"""
    if v is NULL or not isinstance(v, (RVector, RList)):
        return None
    if is_df(v):
        return 'frame'
    if is_factor(v):
        return 'ordered' if has_class(v, 'ordered') else 'factor'
    if has_class(v, 'Date'):
        return 'date'
    if any(has_class(v, c) for c in DATED):
        return 'time'
    if has_class(v, 'difftime'):
        return 'difftime'
    if has_class(v, 'ts') or _attribute(v, 'tsp') is not None:
        return 'series'
    return None


def _with_factor(name, sess, call, a, b, texts=None):
    """M30, M79"""
    sizes = [0 if v is NULL else len(v.data) if isinstance(v, (RVector, RList)) else None for v in (a, b)]
    if None in sizes:
        raise NotSupported('arithmetic on a factor and something that is no vector')
    for vector, one in ((a, b), (b, a)):                # M102
        if one is not NULL and _attribute(one, 'dim') is not None and len(one.data) == 1 < max(sizes) and _attribute(vector, 'names') is not None:
            if texts is not IN_FRAME:
                raise NotSupported('an operator on a vector with names and an array of one element')
    sess.warn('arithmetic has no meaning for a factor', call)
    return RVector('logical', [None] * max(sizes), None)


def _with_date(name, sess, call, a, b, texts=None):
    """M31"""
    raise RError(f'{name} has no meaning for dates and date-times', call)


def _with_difftime(name, sess, call, a, b, texts=None):
    """M32, R53"""
    if name != '/' or _method(b) == 'difftime':
        raise RError('a time difference can only be divided, and by plain numbers', call)
    result = _plain_pair(name, sess, call, _without(a, 'class', 'units'), b if b is NULL or not isinstance(b, RVector)
                         else _without(b, 'class', 'units'), texts)
    kept = {k: w for k, w in _only_difftime(a).attrs.items() if k in ('class', 'units')}
    return RVector(result.type, result.data, {**(result.attrs or {}), **kept})


def _with_series(name, sess, call, a, b, texts=None):
    """M33, M46"""
    if _method(a) == _method(b):
        return _two_series(name, sess, call, a, b, texts)
    series, other = (a, b) if _method(a) == 'series' else (b, a)
    size = 0 if other is NULL else len(getattr(other, 'data', ()))
    if size > len(series.data):
        raise RError('the time series is shorter than the vector beside it', call)
    if _attribute(series, 'dim') is None and size > 1 and _attribute(other, 'dim') is not None:
        if list(_attribute(other, 'dim').data)[:1] != [len(series.data)]:
            raise RError('the matrix doesn\'t have a row for each time of the series', call)
    result = _plain_pair(name, sess, call, a, b, texts)
    if not result.data:
        raise RError('a time series needs at least one observation', call)
    kept = {k: series.attrs[k] for k in ('class', 'tsp') if k in series.attrs}
    return RVector(result.type, result.data, {**(result.attrs or {}), **kept})


# May be set by Rill: a function of the call as the operator got it, giving its two operands as expressions for deparse(), or
# None.  Without it the text of the call is taken apart if both operands are simple.  M43, M90
CALL_OPERANDS = None
IN_FRAME = ('', '')                                     # in place of the operands' texts for a pair of columns

_NAME_OR_NUMBER = re.compile(r'(?:[A-Za-z]|\.(?![0-9]))[A-Za-z0-9._]*|[0-9][0-9.]*(?:e[+-]?[0-9]+)?L?')
_PARTNERS = {'(': ')', '[': ']'}


def _closing(text, i):
    """The place after the bracket that closes the one at i, or None"""
    waiting = []
    while i < len(text):
        sign = text[i]
        if sign in '\'"`':
            i += 1
            while i < len(text) and text[i] != sign:
                i += 2 if text[i] == '\\' else 1
        elif sign in _PARTNERS:
            waiting.append(_PARTNERS[sign])
        elif sign in ')]{}\n':
            if not waiting or sign != waiting.pop():
                return None
            if not waiting:
                return i + 1
        i += 1
    return None


def _simple_operand(text, i=0):
    """What stands at i: a name, a number or a bracket, and the calls, subscripts and $ behind it.
    (its end, its first word or "(", a list of what stands behind) or None"""
    if text[i:i + 1] == '(':
        end, head = _closing(text, i), '('
    else:
        found = _NAME_OR_NUMBER.match(text, i)
        end, head = (found.end(), found[0]) if found else (None, '')
    behind = []
    while end is not None and end < len(text) and text[end] in '([$':
        start = end
        if text[end] == '$':
            found = _NAME_OR_NUMBER.match(text, end + 1)
            end = found.end() if found else None
        else:
            end = _closing(text, end)
        behind.append(text[start:end] if end else '')
    return end and (end, head, behind)


_SIGN = re.compile(r' *(\^|:|%[^%]*%|[-+*/])')
_BINDING = {'^': 5, ':': 3, '*': 1, '/': 1, '+': 0, '-': 0}      # Syntax page; 4 is a sign before an operand, 2 is %any%


def _operations(text):
    """An expression without brackets around it, as (strength, place, sign) of every operator at the top; None if unknown"""
    found, i = [], 0
    while True:
        while text[i:i + 1] in ('-', '+'):
            found.append((4, i, text[i]))
            i += 1
        operand = _simple_operand(text, i)
        if not operand:
            return None
        if operand[0] == len(text):
            return found
        sign = _SIGN.match(text, operand[0])
        if not sign:
            return None
        found.append((_BINDING.get(sign[1], 2), sign.start(1), sign[1]))
        i = sign.end() + (text[sign.end():sign.end() + 1] == ' ')


def _last_done(text):
    """The operator that is applied last, as (place, sign, whether it stands between two operands), or None.  M90"""
    found = _operations(text)
    if not found:
        return None
    between = [part for part in found if part[0] != 4]
    weakest = min(between, default=(5, 0, ''))[0]
    if found[0][1] == 0 and weakest >= 4:               # a sign in front takes in all of a power
        return 0, found[0][2], False
    same = [part for part in between if part[0] == weakest]
    _, place, sign = same[0] if weakest == 5 else same[-1]
    return place, sign, True


def _two_operands(text, name):
    """The texts of both operands, if the operator with this name is the last one done in the text.  M90"""
    last = _last_done(text)
    if not last or not last[2] or last[1] != name:
        return None
    return text[:last[0]].rstrip(' '), text[last[0] + len(name):].lstrip(' ')


def _operand_texts(name, call):
    """M43, M90"""
    if CALL_OPERANDS:
        found = CALL_OPERANDS(call)
        return tuple(map(deparse, found)) if found else None
    text = deparse(call) if call is not None else None
    return _two_operands(text, name) if isinstance(text, str) else None


def _operand_text(texts, place):
    """M43"""
    text = texts[place] if texts else ''
    if not text or len(text) > 60 or '\n' in text or '{' in text:
        raise NotSupported('an operator on two time series that names its result after the text of the call')
    return text


TS_EPS = 1e-5                                           # ts and options pages: when times count as equal, unless options(ts.eps) says so


def _series_times(v, eps=TS_EPS):
    """(start, end, frequency), number of times, number of columns or None"""
    tsp = getattr(_attribute(v, 'tsp'), 'data', None)
    if not tsp or len(tsp) != 3 or not all(isinstance(t, (int, float)) and t - t == 0 for t in tsp) or tsp[2] <= 0:
        raise NotSupported('an operator on a time series without proper times')
    if not has_class(v, 'ts'):                          # M45
        raise NotSupported('an operator on a time series and an object that only has times')
    dim = _attribute(v, 'dim')
    size = [len(v.data)] if dim is None or len(dim.data) == 1 else _extents(dim)
    start, end, often = map(float, tsp)
    steps = (end - start) * often
    if steps - steps != 0 or abs(steps - round(steps)) > eps:                    # M113
        raise NotSupported('an operator on a time series whose start, end and frequency don\'t fit together')
    if len(size) > 2 or math.prod(size) != len(v.data) or size[0] != round(steps) + 1 or size[-1] == 0:
        raise NotSupported('an operator on a time series whose times don\'t fit its values')
    return (start, end, often), size[0], size[1] if len(size) == 2 else None


def _steps_ahead(p, q, call, eps=TS_EPS):
    """How many steps after the start of one series the other one starts, from the (start, end, frequency) of both."""
    if abs(p[2] - q[2]) > 2.0 ** -44 * p[2]:            # M111, M114
        if abs(p[2] - q[2]) < 2 * eps:
            raise NotSupported('an operator on time series with almost the same frequency')
        raise RError('the time series have different frequencies', call)
    ahead = (q[0] - p[0]) * p[2]
    blur = 2.0 ** -44 * max(map(abs, p[:2] + q[:2])) * p[2]                         # M112: what rounding can do to it
    if ahead - ahead != 0 or blur == INF:
        raise NotSupported('an operator on time series with times this large')
    off = abs(ahead - round(ahead))
    if off > max(eps, blur):
        raise RError('the times of the two series lie between each other', call)
    if off > min(1e-6, eps, blur):
        raise NotSupported('an operator on time series whose times almost agree')
    return round(ahead)


def _two_series(name, sess, call, a, b, texts=None):
    """M34, M42 to M45, M63, M104, M111 to M114"""
    p, long_a, wide_a = _series_times(a, sess.eps)
    q, long_b, wide_b = _series_times(b, sess.eps)
    steps = _steps_ahead(p, q, call, sess.eps)
    first, last = max(0, steps), min(long_a, steps + long_b)
    if first >= last:
        sess.warn('the time series have no time in common', call)
        if not (wide_a or wide_b):
            return NULL
        raise NotSupported('an operator on a matrix of time series and a series without a common time')      # M104
    if wide_a and wide_b and wide_a != wide_b:
        raise RError('the two time series have different numbers of columns', call)

    def common(v, length, wide, start):
        """the values at the common times, column after column"""
        data = [e for j in range(wide or 1) for e in v.data[j * length + start:j * length + start + last - first]]
        return RVector(v.type, data, None)
    made = _plain_pair(name, sess, call, common(a, long_a, wide_a, first), common(b, long_b, wide_b, first - steps))
    kinds, attrs = ['ts'], {}
    if wide_a or wide_b:                                # M43
        wide, source, place = (wide_a, a, 0) if wide_a else (wide_b, b, 1)
        if texts is IN_FRAME:
            raise NotSupported('an operator on two data frames with a matrix of time series in them')
        text = _operand_text(texts, place)
        labels = _attribute(source, 'dimnames')
        labels = labels.data[1] if isinstance(labels, RList) and len(labels.data) == 2 else NULL
        labels = labels.data if isinstance(labels, RVector) and len(labels.data) == wide else range(1, wide + 1)
        columns = [text] if wide == 1 else [f'{text}.{"NA" if e is None else e}' for e in labels]
        attrs = {'dim': int_([last - first, wide]), 'dimnames': RList([NULL, RVector('character', columns, None)], None)}
        if (wide_a or 1) > 1:
            kinds = ['mts', 'ts', 'matrix', 'array']
    elif last - first == 1 and texts is not IN_FRAME:
        attrs = {'names': RVector('character', [_operand_text(texts, 0)], None)}
    if max(p[0], q[0]) > min(p[1], q[1]):               # M56
        raise NotSupported('an operator on time series whose only common time differs in the last digits')
    attrs['tsp'] = dbl([max(p[0], q[0]), min(p[1], q[1]), p[2]])
    attrs['class'] = RVector('character', kinds, None)
    return RVector(made.type, made.data, attrs)


def _numbered(frame, rows):
    """Whether the row names are 1, 2, ..., or none are there.  M108"""
    row_names = _attribute(frame, 'row.names')
    return not isinstance(row_names, RVector) or list(row_names.data) == list(range(1, rows + 1))


def _no_columns(frame, rows):
    """The result of an operator on a data frame without columns or without names.  M69, M108"""
    if rows and _numbered(frame, rows):
        raise NotSupported('an operator on a data frame without columns or without names, with row names 1, 2, ...')
    row_names = _attribute(frame, 'row.names') if rows else int_([])
    return RList([], {'names': RVector('character', [], None), 'class': RVector('character', ['data.frame'], None), 'row.names': row_names})


def _with_frame(name, sess, call, a, b, texts=None):
    """M18, M35, M59, M61"""
    frame, other = (a, b) if is_df(a) else (b, a)
    width, rows = len(frame.data), _rows(frame)
    if is_df(other):
        if len(other.data) != width or _rows(other) != rows:
            raise RError('the two data frames have different sizes', call)
        beside = other.data
    labels = _attribute(frame, 'names')
    if not width or not isinstance(labels, RVector) or len(labels.data) != width:   # M69, M108
        if isinstance(other, RList) and not is_df(other) and (not other.data or len(other.data) not in (1, width)):
            raise RError('the list needs one element, or one for each column of the data frame', call)
        return _no_columns(frame, rows)
    if not is_df(other):
        beside = _beside_frame(sess, call, frame, other, width, rows)
    offer, heights, names, columns = None, [], [], []
    for label, own, partner in zip(labels.data, frame.data, beside):
        pair = (own, partner) if frame is a else (partner, own)
        if _method(own) == _method(partner) == 'series':
            made = _two_series(name, sess, call, *pair, IN_FRAME)
        else:
            made = _operate(name, sess, call, *pair, IN_FRAME)
        heights.append(_new_rows(made))
        if offer is None:                                                           # M75
            offered = _names_offered(made)
            offer = offered and (offered, heights[-1])
        for text, column in _unpacked(label, made):
            names.append(text)
            columns.append(column)
    height = max(heights)                                                           # M107
    if any(h != height and (not h or height % h) for h in heights):
        raise RError('the columns of the result have different lengths', call)
    columns = [_repeated(v, height, call) for v in columns]
    if offer and offer[1] < height:                                                 # M109
        sess.warn('the names inside a column that was repeated are left out', call)
    elif offer and None in offer[0]:
        raise RError('the first names inside a column of the data frame have a missing one among them', call)
    row_names = _attribute(frame, 'row.names')
    if not rows:                                                                    # M70, M108
        row_names = int_(range(1, height + 1))
    elif height != rows:
        if rows == 1 or _numbered(frame, rows):
            raise NotSupported('an operator on a data frame whose result has another number of rows')
        raise RError('a data frame with row names of its own can\'t get another number of rows', call)
    attrs = {'names': RVector('character', names, None), 'class': RVector('character', ['data.frame'], None)}
    if row_names is not None:
        attrs['row.names'] = row_names
    return RList(columns, attrs)


def _new_rows(made):
    """How many rows the columns made of one result have: its height, or one for each cell of a table.  M95, M107"""
    return len(made.data) if _is_table_of_cells(made) else _height(made) if isinstance(made, RVector) else 0


def _names_offered(made):
    """The names inside a new column that could name the rows, or None.  M75"""
    if _is_table_of_cells(made) or _is_plain_table(made):
        return None
    offered, size = _labels(made), _attribute(made, 'dim')
    if not offered or list(offered) == ['']:
        return None
    if size is not None and len(size.data) > 1:
        return [mark or '' for mark in offered]             # a missing one among the row names of a matrix is no fault
    return offered if len(set(offered)) == len(offered) else None


def _repeated(column, height, call):
    """A column of a new data frame with as many rows as the others have.  M107"""
    size = _height(column)
    if size == height:
        return column
    if column.attrs and not is_factor(column):
        raise RError('a column of the result has fewer rows than others and can\'t be repeated', call)
    return RVector(column.type, column.data * (height // size), column.attrs)


def _beside_frame(sess, call, frame, other, width, rows):
    """What each column of a data frame meets, if the other operand is no data frame.  M58, M62, M67, M89, M110"""
    if isinstance(other, RList):
        if _attribute(other, 'class') is not None:
            raise NotSupported('an operator on a data frame and a list with a class')
        if len(other.data) not in (1, width):                                       # M67
            raise RError('the list needs one element, or one for each column of the data frame', call)
        if any(v is not NULL and (not isinstance(v, RVector) or len(v.data) not in (0, 1, rows) and _height(v) != rows) for v in other.data):
            raise NotSupported('an operator on a data frame and a list of anything but columns')
        return other.data * width if len(other.data) == 1 else other.data
    if other is NULL:
        other = RVector('integer', [], None)
    if not isinstance(other, RVector) or other.type not in COUNTED + ('complex', 'character'):     # M89: each column looks at the type
        raise RError('an operand of this operator is not a number', call)
    m = len(other.data)                                                             # M50, M84
    if m == 0:
        size = _attribute(other, 'dim')                                             # M71, M110
        kept = {k: _attribute(other, k) for k in ('dim', 'dimnames') if _attribute(other, k) is not None}
        return [RVector(other.type, [], kept if size is not None else None)] * width
    if m == 1:
        return [other] * width
    if not rows:
        raise RError('the data frame has no rows for the values beside it', call)
    with reserve(rows * width, other.type):
        return [RVector(other.type, [other.data[(j * rows + i) % m] for i in range(rows)], None) for j in range(width)]


def _unpacked(label, made):
    """The columns, with their names, that the result for one column of a data frame becomes.
    M59, M60, M64, M65, M68, M72, M73, M87"""
    if not isinstance(made, RVector):
        raise NotSupported('an operator on data frames whose columns have nothing in common')
    dim, kinds = _attribute(made, 'dim'), _attribute(made, 'class')
    size = [len(made.data)] if dim is None else _extents(dim)
    kinds = [] if kinds is None else list(kinds.data)
    cells = _is_table_of_cells(made)
    if not size or math.prod(size) != len(made.data):
        raise NotSupported('an operator on a data frame with an array in it whose dim doesn\'t fit its values')

    def alone(column):
        if label == '':
            raise NotSupported('an operator on a data frame with a column whose name is empty')
        return [(label, column)]

    def several(texts, parts):
        before = '' if label == '' else 'NA.' if label is None else label + '.'
        return [(before + text, part) for text, part in zip(texts, parts)]

    if 'AsIs' in kinds:
        if dim is not None and 'table' in kinds[:kinds.index('AsIs')]:
            raise NotSupported('an operator on a data frame with a table under I() in it')
        return alone(made)
    if dim is None:
        return alone(_without(made, 'names'))
    if cells or _is_plain_table(made):
        return several(*_table_columns(made, size))
    if kinds == ['table']:                                  # M95: no cells
        kinds = []
    if kinds and not (len(size) == 2 and 'ts' in kinds):
        raise NotSupported('an operator on a data frame with a matrix or table in it that has a class')
    if len(size) == 1:
        return alone(RVector(made.type, made.data, None))
    height, wide = size[0], math.prod(size[1:])
    if len(size) > 2:
        return _deep_columns(label, made, size, alone, several)
    parts = [RVector(made.type, made.data[j * height:(j + 1) * height], None) for j in range(wide)]
    heads = _attribute(made, 'dimnames')
    heads = heads.data[1] if isinstance(heads, RList) and len(heads.data) == 2 else NULL
    if isinstance(heads, RVector) and len(heads.data) == wide:
        texts = ['NA' if h is None else h or f'V{j}' for j, h in enumerate(heads.data, 1)]
        return list(zip(texts, parts)) if wide == 1 else several(texts, parts)
    return alone(parts[0]) if wide == 1 else several(map(str, range(1, wide + 1)), parts)


def _deep_columns(label, made, size, alone, several):
    """M87"""
    height, wide = size[0], math.prod(size[1:])
    parts = [RVector(made.type, made.data[j * height:(j + 1) * height], None) for j in range(wide)]
    outer = _attribute(made, 'dimnames')
    if not isinstance(outer, RList) or len(outer.data) != len(size):
        return alone(parts[0]) if wide == 1 else several(map(str, range(1, wide + 1)), parts)
    texts = ['']
    for extent, given in zip(size[1:], outer.data[1:]):
        labels = given.data if isinstance(given, RVector) and len(given.data) == extent else list(map(str, range(1, extent + 1)))
        texts = [None if before is None or here is None else f'{before}.{here}' for here in labels for before in texts]
    texts = ['NA' if text is None else text[1:] for text in texts]
    return list(zip(texts, parts)) if wide == 1 else several(texts, parts)


# Reserved page
_RESERVED = {'if', 'else', 'repeat', 'while', 'function', 'for', 'next', 'break', 'TRUE', 'FALSE', 'NULL', 'Inf', 'NaN', 'NA',
             'NA_integer_', 'NA_real_', 'NA_complex_', 'NA_character_', 'in'}


def _in_a_name(sign):
    """Whether a character may stand in a name.  M94"""
    if sign < '\x80':
        return sign.isalnum() or sign in '._'
    kind = unicodedata.category(sign)
    if kind[0] == 'M' or kind in ('Cn', 'Co', 'Cs') or 0x24b6 <= ord(sign) <= 0x24e9 or 0x1f150 <= ord(sign) <= 0x1f169:    # circled letters
        raise NotSupported('a table whose dimension has a name with a combining mark or an unknown character')
    return kind[0] == 'L' or kind in ('Nl', 'Nd')


def _valid_name(text):
    """M94"""
    if text is None:
        return 'NA.'
    first, second = text[:1], text[1:2]
    starts = not ('0' <= second <= '9') if first == '.' else first not in '_0123456789' and _in_a_name(first)
    made = ('' if starts else 'X') + ''.join(sign if _in_a_name(sign) else '.' for sign in text)
    return made + '.' if made in _RESERVED else made


def _different_names(wanted):
    """Valid names without a repeated one; those that were valid already are served first.  M94"""
    valid = [_valid_name(text) for text in wanted]
    taken, given = set(valid), {}
    seen = set()
    for i in sorted(range(len(wanted)), key=lambda i: valid[i] != wanted[i]):       # keeps the order otherwise
        text, count = valid[i], 0
        if text in seen:
            while text in taken:
                count += 1
                text = f'{valid[i]}.{count}'
        seen.add(text)
        taken.add(text)
        given[i] = text
    return [given[i] for i in range(len(wanted))]


def _table_columns(made, size):
    """The names and the columns, labels of each dimension and values, of a table.  M72, M94, M95"""
    outer = _attribute(made, 'dimnames')
    given = outer.data if isinstance(outer, RList) and len(outer.data) == len(size) else [NULL] * len(size)
    titles = _attribute(outer, 'names') if isinstance(outer, RList) else None
    titles = titles.data if isinstance(titles, RVector) and titles.type == 'character' and len(titles.data) == len(size) else [''] * len(size)
    factors, below = [], 1                                  # below: how many cells the dimensions before have
    for extent, labels in zip(size, given):
        if isinstance(labels, RVector) and labels.type == 'character' and len(labels.data) == extent:
            texts = labels.data
        elif labels is NULL:
            texts = [chr(65 + i % 26) + (str(i // 26) if i >= 26 else '') for i in range(extent)]
        else:
            raise NotSupported('an operator on a data frame with a table in it whose labels don\'t fit')
        codes = {}
        for text in texts:
            if text is not None:
                codes.setdefault(text, len(codes) + 1)
        once = [code for code in map(codes.get, texts) for _ in range(below)]
        below *= extent
        factors.append(RVector('integer', once * (len(made.data) // below if below else 0),
                               {'levels': RVector('character', list(codes), None), 'class': RVector('character', ['factor'], None)}))
    names = _different_names([f'Var{i}' if text == '' else text for i, text in enumerate(titles, 1)] + ['Freq'])
    return names, (*factors, RVector(made.type, made.data, None))


def _labels(v):
    """The names of a vector's values, of an array's first dimension or of a matrix's rows; none: []"""
    if not isinstance(v, RVector):
        return []
    if _attribute(v, 'dim') is None:
        found = _attribute(v, 'names')
    else:
        found = _attribute(v, 'dimnames')
        found = found.data[0] if isinstance(found, RList) and found.data else None
    return found.data if isinstance(found, RVector) else []


def _is_plain_table(v):
    """Whether _table_columns() is for it.  M72"""
    size, kinds = _attribute(v, 'dim'), _attribute(v, 'class')
    return size is not None and len(size.data) == 1 and kinds is not None and list(kinds.data) == ['table']


def _is_table_of_cells(v):
    """Whether a value is a table of two dimensions or more, with cells, that becomes a row for each of them.  M95"""
    if not isinstance(v, RVector) or not v.data or len(getattr(_attribute(v, 'dim'), 'data', ())) < 2:
        return False
    kinds = _attribute(v, 'class')
    return kinds is not None and list(kinds.data) == ['table']


def _extents(dim):
    """A dim as a list, if it is one"""
    if not isinstance(dim, RVector) or not all(isinstance(k, (int, float)) and 0 <= k < INF and k % 1 == 0 for k in dim.data):
        raise NotSupported('an array whose dim holds something else than whole numbers')
    return [int(k) for k in dim.data]


def _height(column):
    dim = _attribute(column, 'dim')
    return len(column.data) if dim is None else (_extents(dim) or [len(column.data)])[0]


def _rows(frame):
    if frame.data and isinstance(frame.data[0], (RVector, RList)):
        return _height(frame.data[0])
    return len(getattr(_attribute(frame, 'row.names'), 'data', ()))


METHODS = {'factor': _with_factor, 'ordered': _with_factor, 'date': _with_date, 'time': _with_date, 'difftime': _with_difftime, 'series': _with_series,
           'frame': _with_frame, None: _plain_pair}


def _operate(name, sess, call, a, b, texts=None):
    of_a, of_b = _method(a), _method(b)
    if of_a and of_b and of_a != of_b:                  # M36, M106
        if 'frame' in (of_a, of_b) or isinstance(a, RList) or isinstance(b, RList):
            raise RError('these two kinds of object don\'t go together', call)
        raise NotSupported('an operator on two objects whose classes have different rules')
    if not {of_a, of_b} & {'frame', 'factor', 'ordered'} and (isinstance(a, RList) or isinstance(b, RList)):          # M40
        raise RError('a list is no operand of this operator', call)
    return METHODS[of_a or of_b](name, sess, call, a, b, texts)


class _Held:
    """Stands in for the session while an operator works: an error or a refusal comes without warnings.  M105"""

    def __init__(self, eps):
        self.warnings, self.eps = [], eps

    def warn(self, message, call=None):
        self.warnings.append((message, call))


def one_pair(name):
    """x %% y or x %/% y for two vectors without attributes, of one element each, if nothing but the operation is left to
    do; else None"""
    def function(a, b):
        x, y = a.data[0], b.data[0]
        if x is None or y is None:
            return None
        if a.type != 'double' and b.type != 'double':   # M10
            return RVector('integer', [x % y if name == '%%' else x // y]) if y else None
        if name == '%/%':
            return RVector('double', [floor_quotient(float(x), float(y))])
        value, warn = floor_remainder(float(x), float(y))
        return None if warn else RVector('double', [value])
    return function


def _operator(name):
    def function(sess, call, args):
        values = [value for _, value in args]
        if len(values) != 2:
            raise RError('this operator needs two operands', call)
        texts = _operand_texts(name, call) if any(getattr(v, 'attrs', None) for v in values) else None
        held = _Held(sess.options.get('ts.eps', TS_EPS))
        result = _operate(name, held, call, *values, texts)
        for message, its_call in held.warnings:
            sess.warn(message, its_call)
        return result
    return function


def _as_complex(v):
    if v.type == 'complex':
        return [None if e is None or type(e) is PartNA else complex(e) for e in v.data]
    return [None if e is None else complex(float(e), 0.0) for e in v.data]
