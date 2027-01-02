"""Complex powers a second way, with Python's decimal: exp(w log z) with guard digits, as the author of the part first wrote
it (rows P3, P4, P5, P15 of rill-tests/basis/rounding/BASIS.md).  test_joined.py and test_own.py compare edges.py with it."""
import math

INF = math.inf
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


def polar_power(z, a, b, w):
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
    raise ArithmeticError('an angle this close to an axis')
