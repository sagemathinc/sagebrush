"""round, signif, complex division and powers, %% and %/%.

The letters in the comments are the rows of rill-tests/basis/rounding/BASIS.md.  joined.py says how Rill calls these
functions.
"""
import math
import re
import unicodedata

from ... import elementwise
from ...adapt import dbl, deparse, has_class, int_, is_df, is_factor, reserve
from ...eval import NotSupported, RError
from ...values import NULL, PartNA, RList, RVector, cplx_of, cplx_parts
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


def _round_count(digits):
    """The whole number of places; the same rule beyond both ends."""
    return nearest_whole(min(max(digits, -400.0), 1100.0))


def _rounder(digits):
    """The rule of round() for one value of digits (a float, None or NaN)."""
    if digits is None or digits != digits:
        return _missing_digits(digits)
    rule = _places_rule(_round_count(digits))
    return lambda x: x if x is None else rule(x)


# ---------------------------------------------------------------- signif

FROM = [float(f'1e{p}') for p in range(-23, 24)]        # where each count of figures begins; S35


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


def _signif_count(digits):
    """1 to 22.  S2"""
    return nearest_whole(min(max(digits, 1.0), 22.0))


def _at_place(x, places):
    """The shortest decimal of a finite x to a number of places, a tie to the even figure, rounded once.  S33, S34"""
    a = abs(x)
    if a == 0:
        return x
    text, low = _decimal_digits(a)
    if low + places >= 0:                               # it has no figure behind that place
        return x
    beyond = -low - places
    if beyond > len(text):                              # less than a tenth of the place
        return math.copysign(0.0, x)
    unit = 10 ** beyond
    k, rest = divmod(int(text), unit)
    if 2 * rest > unit or 2 * rest == unit and k % 2:
        k += 1
    result = float(f'{k}e{-places}')
    return math.copysign(result if result < INF else float(f'{k - 1}e{-places}'), x)        # S4


def _signifier(digits):
    """The rule of signif() for one value of digits.  S33"""
    if digits is None or digits != digits:
        return _missing_digits(digits)
    if digits >= 16.5:                                  # S8: no shortest decimal has more than 17 figures
        return lambda x: x
    last = _signif_count(digits) - 1
    floor, log10, copysign = math.floor, math.log10, math.copysign

    def rule(x):
        if x is None or x == 0 or x - x != 0:
            return x
        a = abs(x)
        if 1e-22 <= a < 1e22:                           # S35
            first = floor(log10(a))
            if a < FROM[first + 23]:
                first -= 1
            elif a >= FROM[first + 24]:
                first += 1
            places = last - first
            if -22 <= places <= 22:
                unit = TENS[abs(places)]
                y = a * unit if places > 0 else a / unit
                if y < 562949953421312.0:               # 2^49
                    k = floor(y)
                    off = y - k - 0.5
                    if abs(off) > y * 8.9e-16 + 8.9e-16:
                        if off > 0:
                            k += 1
                        return copysign(k / unit if places > 0 else k * unit, x)
        text, low = _decimal_digits(a)
        return _at_place(x, last + 1 - len(text) - low)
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
    """Both parts at the place where the larger one has its last figure wanted.  S11, S34"""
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
    return complex(*[_at_place(p, places) if p - p == 0 else p for p in (z.real, z.imag)])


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


RULE_BYTES = 1000                                       # one rule with its place in the list of them, at the most


def _digits_function(name, start, single, single_complex, count):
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
        # (the rules are kept by their number of figures, of which there are few: not one for each of the digits)
        different = {d if d is None else 'NaN' if d != d else count(d) for d in wanted} if m > 1 and kind != 'complex' else ()
        with reserve(size, kind, extra_bytes=RULE_BYTES * len(different)):
            if kind == 'complex':
                if any(type(z) is PartNA and not _plain_na(z, False) for z in x.data):
                    raise NotSupported(f'{name}() of a complex number with one missing part')
                data = [single_complex(z, d) if type(z) is not PartNA else None if d is None and name == 'round' else z             # P25
                        for z, d in ((x.data[i % n], wanted[i % m]) for i in range(size))]
            else:
                values = x.data if x.type == 'double' else _as_floats(x)
                if m == 1:
                    rule = single(wanted[0])
                    data = [rule(e) for e in values]
                else:
                    rules, data = {}, []
                    for i in range(size):
                        d = wanted[i % m]
                        figures = d if d is None else 'NaN' if d != d else count(d)
                        if figures not in rules:
                            rules[figures] = single(d)
                        data.append(rules[figures](values[i % n]))
        return RVector(kind, data, attrs)
    return function


r_round = _digits_function('round', 0.0, _rounder, rounded_complex, _round_count)
r_signif = _digits_function('signif', 6.0, _signifier, _signif_complex, _signif_count)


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


def _halves(x):
    """x as the sum of two doubles whose products are exact (Dekker).  P26"""
    t = 134217729.0 * x
    t -= t - x
    return t, x - t


def _products(p, q, r, s):
    """p*q + r*s as (nearest double, what is missing, |p*q| + |r*s|), each of p, q, r, s given with its halves.  P26"""
    x, xh, xl = p
    y, yh, yl = q
    one = x * y
    rest = xl * yl - (((one - xh * yh) - xl * yh) - xh * yl)
    x, xh, xl = r
    y, yh, yl = s
    two = x * y
    rest += xl * yl - (((two - xh * yh) - xl * yh) - xh * yl)
    total = one + two
    back = total - one
    return total, ((one - (total - back)) + (two - back)) + rest, abs(one) + abs(two)


def _paired_quotient(z, w):
    """z/w by pairs of doubles, None if a part isn't sure or a number is very large or small.  P26"""
    p, q, r, t = z.real, z.imag, w.real, w.imag
    if not t:                                           # one division for each part
        return complex(p / r if p else 0.0, q / r if q else 0.0)
    if not r:
        return complex(q / t if q else 0.0, -p / t if p else 0.0)
    if (p and not 1e-70 < abs(p) < 1e70 or q and not 1e-70 < abs(q) < 1e70
            or not 1e-70 < abs(r) < 1e70 or not 1e-70 < abs(t) < 1e70):
        return None
    a, b, c, d = (p, *_halves(p)), (q, *_halves(q)), (r, *_halves(r)), (t, *_halves(t))
    size, low, _ = _products(c, c, d, d)
    sh, sl = _halves(size)
    out = []
    for n, rest, terms in (_products(a, c, b, d), _products(b, c, a, (-t, -d[1], -d[2]))):
        if not n and not rest:
            out.append(0.0)                             # D2
            continue
        q = n / size
        qh, ql = _halves(q)
        one = q * size
        left = (n - one) - (ql * sl - (((one - qh * sh) - ql * sh) - qh * sl))
        off = (left + (rest - q * low)) / size
        blur = terms / size * 1e-29
        part = q + (off - blur)
        if part != q + (off + blur):
            return None
        out.append(part)
    return complex(*out)


def _paired_square(z):
    """z^2 by pairs of doubles, None as above.  P26"""
    a, b = z.real, z.imag
    if a and not 1e-130 < abs(a) < 1e130 or b and not 1e-130 < abs(b) < 1e130:
        return None
    ah, al = _halves(a)
    bh, bl = _halves(b)
    n, rest, terms = _products((a, ah, al), (a, ah, al), (b, bh, bl), (-b, -bh, -bl))
    blur = terms * 1e-29
    part = n + (rest - blur)
    if part != n + (rest + blur):
        if n or rest:
            return None
        part = 0.0
    return complex(part, (a + a) * b)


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
        near = _paired_quotient(z, w)
        if near is not None:
            return near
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


_constants = {}


def _half_pi_and_log_2(places):
    """In units of 2^-places.  P5"""
    if places not in _constants:
        def series(n, sign):                            # of atan(1/n) with -1, of artanh(1/n) with 1
            total, term, k, turn = 0, (1 << places + 16) // n, 1, 1
            while term:
                total += turn * term // k
                term, k, turn = term // (n * n), k + 2, turn * sign
            return total
        _constants[places] = 8 * series(5, -1) - 2 * series(239, -1) >> 16, 2 * series(3, 1) >> 16
    return _constants[places]


def _exponential(x, y, places):
    """exp(x + iy) in units of 2^-places, as (real part, imaginary part, k), to be multiplied by 2^k.  P27"""
    half_pi, log_2 = _half_pi_and_log_2(places)
    k, turn = (2 * x + log_2) // (2 * log_2), (2 * y + half_pi) // (2 * half_pi)
    x, y = x - k * log_2 >> 7, y - turn * half_pi >> 7
    re_, im_, p, q, n = 1 << places, 0, 1 << places, 0, 0
    while not (-2 < p < 2 and -2 < q < 2):
        n += 1
        p, q = (p * x - q * y) // n >> places, (p * y + q * x) // n >> places
        re_ += p
        im_ += q
    for _ in range(7):
        re_, im_ = (re_ - im_) * (re_ + im_) >> places, re_ * im_ >> places - 1
    re_, im_ = ((re_, im_), (-im_, re_), (-re_, -im_), (im_, -re_))[turn % 4]
    return re_, im_, k


def _near_power(z, a, b, w, places):
    """exp(w log z) with this many places and a bound for the error, None if that leaves two doubles.  P3, P27"""
    one = 1 << places
    e = math.frexp(max(abs(z.real), abs(z.imag)))[1]
    x, y = ((n << places - e) // d if e < places else n // (d << e - places) for n, d in map(float.as_integer_ratio, (z.real, z.imag)))
    first = x / one, math.copysign(y / one, z.imag)
    log, angle = (int(v * 2.0 ** 60) << places - 60 for v in (math.log(math.hypot(*first)), math.atan2(first[1], first[0])))
    size = places
    while 3 * size > 2 * places + 10:                   # z / exp(log + i angle) is 1 + a tiny rest, whose cube is lost
        p, q, k = _exponential(-log, -angle, places)
        p, q = (x * p - y * q >> places - k) - one, x * q + y * p >> places - k
        log += p - ((p - q) * (p + q) >> places + 1)
        angle += q - (p * q >> places)
        size = max(abs(p), abs(q)).bit_length()
    unit = a * b == 0 and abs(z.real + z.imag) == 1
    log = 0 if unit else log + e * _half_pi_and_log_2(places)[1]
    (u, below), (v, under) = w.real.as_integer_ratio(), w.imag.as_integer_ratio()
    growth = u * log // below - v * angle // under
    if growth < -800 * one:                             # below half the smallest double
        return 0j
    turned = u * angle // below + v * log // under
    exact = False
    if (v == 0 or unit) and (a * b == 0 or abs(a) == abs(b)):                       # P4: one part may be exactly 0
        turn, rest = divmod(u * round(4 * math.atan2(z.imag, z.real) / math.pi), 2 * below)
        if rest == 0:
            turned, exact = turn * _half_pi_and_log_2(places)[0], True
    p, q, k = _exponential(min(growth, places + 1200 << places), turned, places)
    blur, parts = int(abs(w.real)) + int(abs(w.imag)) + 3 << 26, []
    for n in (p, q):
        if n == 0 and exact:
            parts.append(0.0)
            continue
        low, high = _scaled(n - blur, 1, k - places), _scaled(n + blur, 1, k - places)
        if abs(n) <= blur or low != high:
            return None
        parts.append(low)
    return complex(*parts)


def _polar_power(z, a, b, w):
    """z^w, with more places as long as two doubles are left.  P27"""
    places = 160 + max(0, math.frexp(max(abs(w.real), abs(w.imag)))[1] - 30)
    while places < 8000:
        found = _near_power(z, a, b, w, places)
        if found is not None:
            return found
        places *= 2
    raise NotSupported('a complex power this close to an axis or to the middle of two numbers')


def _logarithm(z):
    """log z as annex G has it; of a finite z's modulus the sign is enough beside an exponent that isn't finite.  P16, P22"""
    if _finite(z):
        a, b, s = _gauss(z)
        size = float(_sign(a * a + b * b - (1 << 2 * s)))
    else:
        size = INF if vector_ops.infinite(z) else NAN
    return complex(size, math.atan2(z.imag, z.real))


def _infinite_base(z, w):
    """z^w for a z with an infinite part and none that is NaN, and a finite real w != 0.  P30"""
    if w < 0:
        return 0j
    eighths = {(1, 0): 0, (1, 1): 1, (0, 1): 2, (-1, 1): 3, (-1, 0): 4}
    a, b = _corner(z)
    below = math.copysign(1.0, z.imag) < 0
    n, d = w.as_integer_ratio()
    turn = eighths[a, abs(b)] * (-n if below else n) % (8 * d)           # the direction of z^w, in units of an eighth turn / d
    return complex(*[NAN if (turn - e * d) % (4 * d) == 2 * d else INF if (turn - e * d + 2 * d) % (8 * d) < 4 * d else -INF
                     for e in (0, 2)])


def _limit_power(z, w):
    """z^w for z != 0 and w not 0 or 1 if a part of either is infinite or NaN.  P16, P21"""
    log = _logarithm(z)
    e = vector_ops.complex_product(w, log)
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
        whole = w.imag == 0 and abs(w.real) <= 65536 and w.real == math.floor(w.real)
        return None if whole else complex(NAN, NAN)
    if w == 1:                                          # P20, P29
        return z
    if z == 0:                                          # P6, P18
        if w.imag != 0:
            return complex(NAN, NAN)
        return complex(NAN, 0.0) if w.real != w.real else 0j if w.real > 0 else complex(INF, 0.0)
    if not (_finite(z) and _finite(w)):
        if w.imag == 0 and _finite(w) and z == z:
            return _infinite_base(z, w.real)
        return _limit_power(z, w)
    if z == 1 and math.copysign(1, z.imag) > 0:         # P13
        return 1 + 0j
    if w == 2 and (near := _paired_square(z)) is not None:
        return near
    whole = w.imag == 0 and w.real == math.floor(w.real)
    v = _finite_power(z, w, whole)
    return _on_its_side(z, int(w.real), v) if whole and (z.real == 0 or z.imag == 0) else v


def _on_its_side(z, k, v):
    """v = z^k for a z with one part 0: a part of v that is 0 gets the sign it has close to z on the side that the sign of
    z's zero tells.  P29"""
    real = z.imag == 0
    side = math.copysign(1.0, z.imag if real else z.real)
    if k < 0:
        side = -side
    if k % 2 == 0 and (z.real if real else z.imag) < 0:
        side = -side
    turn = 1 if real else (k - 1) % 4                   # the derivative k z^(k-1) lies on the axis i^turn
    if turn > 1:
        side = -side
    if turn % 2:
        return v if v.imag else complex(v.real, math.copysign(0.0, side))
    return v if v.real else complex(math.copysign(0.0, side), v.imag)


def _finite_power(z, w, whole):
    a, b, s = _gauss(z)
    if whole and abs(w.real) <= 1024:
        k = int(w.real)
        both = a | b                                    # take out common powers of two
        twos = (both & -both).bit_length() - 1
        a, b, s = a >> twos, b >> twos, s - twos
        if max(abs(a), abs(b)).bit_length() * abs(k) <= 131072:
            return _whole_power(a, b, s, k)
    return _polar_power(z, a, b, w)


def _shows_parts(name, x, y, real_x):
    """Whether one missing part of an operand leaves the other part of the result defined, or NaN, in R: refused, but for a
    plain NA.  P24"""
    missing_x, missing_y = type(x) is PartNA, type(y) is PartNA
    if not missing_y and y is not None and y == (0 if name == '/' else 1):          # D8, P29: part by part, or x itself
        return False
    if not (missing_x or missing_y or name == '/' and x is None and real_x):
        return False
    for v, missing in ((x, missing_x), (y, missing_y)):
        parts = [] if v is None else [v.imag if v.na == 'r' else v.real] if missing else [complex(v).real, complex(v).imag]
        if any(p != p or missing and abs(p) == INF for p in parts):
            return True
    if name == '/':
        if missing_y:
            return y.na == 'i' and y.real == 0
        return False
    if missing_x:
        return missing_y
    return x is not None and (x == 0 or vector_ops.infinite(complex(x)))


def _plain_na(v, real):
    """Whether v is an NA as one writes it, real or made complex: its imaginary part is 0"""
    return v is None and real or type(v) is PartNA and v.na == 'r' and v.imag == 0


def _beside_plain_na(name, x, y, real_x, real_y):
    """x / y or x ^ y if one is a plain NA and the other a complex number, a plain NA or missing altogether.  P25"""
    one, two = (None if v is None or type(v) is PartNA else complex(v) for v in (x, y))
    if name == '^':
        if two == 1:                                    # P29
            return cplx_of(None, 0.0) if x is None and real_x else x
        return complex_power(one, two, _plain_na(y, real_y))
    if one is None:
        if two == 0:                                    # D8
            return cplx_of(*[None if p is None else _real_ratio(p, two.real) for p in cplx_parts(cplx_of(None, 0.0) if x is None and real_x else x)])
        if two is None or not _plain_na(x, real_x):
            return None
        return cplx_of(NAN, None) if two != two or abs(two.real) == INF == abs(two.imag) else None
    return complex(NAN, NAN) if one.imag != one.imag else cplx_of(None, NAN) if one.real != one.real else None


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


def _beside_one(name, call, vector, single, first, texts):
    """Attributes of a longer vector beside an array of one element.  M28, M116"""
    if first and texts is not IN_FRAME and vector_ops.names_stay(name, call, vector, single):
        return vector.attrs
    return _without(vector, 'names').attrs


def _empty_shape(a, b):
    """Names of a result without elements: those of the first operand that has none.  M103"""
    names = _attribute(b if a.data else a, 'names')
    return {} if names is None else {'names': names}


def _shape(name, a, b, n, call, warn, texts):
    """Attributes of the result, of type kind, of a binary operator on plain operands.  M12, M28"""
    if not a.attrs and not b.attrs:
        return None
    da, db = _attribute(a, 'dim'), _attribute(b, 'dim')
    if da is not None and db is not None:
        if list(da.data) != list(db.data):
            raise RError(elementwise.OTHER_EXTENTS, call)
    elif da is not None or db is not None:
        array, vector = (a, b) if da is not None else (b, a)
        if len(vector.data) > len(array.data) > 0:
            if len(array.data) > 1:
                raise RError(elementwise.ARRAY_TOO_SHORT % (len(array.data), len(vector.data)))
            elementwise.warn_single(warn, array is a)
            return _beside_one(name, call, vector, array, vector is a, texts)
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
        sess.warn(elementwise.UNEVEN, call)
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
            real_a, real_b = a.type != 'complex', b.type != 'complex'
            f = complex_quotient if name == '/' else complex_power
            if not any(v is None or type(v) is PartNA for operand in (left, right) for v in operand):
                return kind, [f(complex(x), complex(y)) for x, y in zip(left, right)]
            data = []
            for x, y in zip(left, right):
                if x is not None and y is not None and type(x) is not PartNA and type(y) is not PartNA:
                    data.append(f(complex(x), complex(y)))
                    continue
                if not all(type(v) is not PartNA or _plain_na(v, False) for v in (x, y)) and _shows_parts(name, x, y, real_a):      # P24
                    raise NotSupported(f'the operator {name} for a complex number with one missing part and this other operand')
                data.append(_beside_plain_na(name, x, y, real_a, real_b))
            return kind, data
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
            raise RError(elementwise.NO_NUMBER, call)
    na, nb = len(a.data), len(b.data)
    if name in ('%%', '%/%') and 'complex' in (a.type, b.type) and na and nb:                              # M16
        raise RError('unimplemented complex operation', None)

    attrs = _shape(name, a, b, max(na, nb) if na and nb else 0, call, lambda text: sess.warn(text, call), texts)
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
    sess.warn('arithmetic has no meaning for a factor', call)
    return RVector('logical', [None] * max(sizes), None)


def _with_date(name, sess, call, a, b, texts=None):
    """M31"""
    raise RError(f'{name} has no meaning for dates and date-times', call)


def _with_difftime(name, sess, call, a, b, texts=None):
    """M32, R53"""
    if name != '/' or _method(b) == 'difftime':
        raise RError('a time difference can only be divided, and by plain numbers', call)
    gone = ('class', 'units')
    if isinstance(b, RVector) and _attribute(b, 'dim') is not None and len(b.data) == 1 < len(a.data) and b.type != 'complex':          # M116
        gone += ('names',)
    result = _plain_pair(name, sess, call, _without(a, *gone), b if b is NULL or not isinstance(b, RVector)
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
        raise RError(elementwise.SERIES_TOO_SHORT, call)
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
    pairs = [(own, partner) if frame is a else (partner, own) for own, partner in zip(frame.data, beside)]
    sizes = [[len(getattr(v, 'data', ())) for v in pair] for pair in pairs]
    more = sum(max(two) for two in sizes if min(two)) - sum(two[0 if frame is a else 1] for two in sizes)
    # (a partner with more rows or columns than the column: its results, and the columns cut from them)
    with reserve(max(more, 0), 'complex' if any(getattr(v, 'type', '') == 'complex' for pair in pairs for v in pair) else 'double',
                 (3 * max(more, 0), 'list')):
        return _frame_of(name, sess, call, frame, labels, pairs, rows)


def _frame_of(name, sess, call, frame, labels, pairs, rows):
    """The data frame of the results for each pair of columns.  M59 to M75, M95, M107 to M109"""
    offer, heights, names, columns = None, [], [], []
    for label, pair in zip(labels.data, pairs):
        if _method(pair[0]) == _method(pair[1]) == 'series':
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
    with reserve(0, 'list', (sum(height for v in columns if _height(v) != height), 'list')):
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
        raise RError(elementwise.NO_NUMBER, call)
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
        raise RError(elementwise.NO_NUMBER, call)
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
