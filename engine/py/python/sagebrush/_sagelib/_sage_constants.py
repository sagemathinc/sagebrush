"""Integers from exact symbolic constants, loaded when Integer() meets one:
Integer(log(243)/log(3)) is 5, by proof and never by rounding.

A constant is read as a quotient of two sums of monomials with rational
coefficients.  The factors of a monomial are atoms with rational exponents:

    ("z",)        exp(I*pi), so I is z^(1/2)
    ("e",)        exp(1)
    ("ei",)       exp(I)
    ("p", n)      the positive integer n
    ("pi",)       pi
    ("l", n)      log(n) for an integer n > 1
    ("lp",)       log(pi)
    ("x", m)      exp(m) for a monomial m
    ("r", key)    the principal power of the sum with that key
    ("f", name, key, ...)   a function of constants with those keys

Each rewriting step is an identity of the principal functions, so equal
forms are equal numbers.  Forms in e, ei, z^(1/2) and roots of distinct
primes that differ are different numbers (Lindemann-Weierstrass, and the
independence of radicals), so a refusal there needs no further work.
"""

from fractions import Fraction
import cmath
import math

from _sage_expr import Expression, _call, _expr, _has_inexact, _log_form, _py_number, _rat_s

# Bounds: work units of one conversion (about 15 microseconds each, counted
# and never timed), nodes and characters of the expression, bits of a power
# and of an evaluation.
_WORK, _NODES, _CHARS, _POWER_BITS, _EVAL_BITS = 60000, 3000, 4000, 1 << 24, 8192
_ONE = {(): Fraction(1)}
_HALF = Fraction(1, 2)
_NOT_NUMBERS = ("c+", "c-", "cu", "c?")
_TINY = Fraction(1, 1 << 20)
_FAR = Fraction(1, 1 << 320)
_VALUED = frozenset(("zeta", "psi", "beta", "gamma", "log_gamma", "erf", "erfc"))
# (ImportError: a function whose evaluation needs mpmath, under a Python without it: not decided)
_ERRORS = (TypeError, ValueError, ArithmeticError, NotImplementedError, LookupError, AttributeError, RecursionError, ImportError)


class _Stop(Exception):
    """Out of work, or an inexact number: not decided here."""


def _exact_integer(x, reader=None):
    """The integer the constant x is, or None: not one, or not proved to be.

    EXAMPLES::

        sage: Integer(log(243)/log(3)), Integer(4*sinh(log(2))), Integer(floor(log(243)/log(3)))
        (5, 3, 5)
        sage: Integer(log(3^40 + 1)/log(3))
        Traceback (most recent call last):
        ...
        TypeError: unable to convert log(12157665459056928802)/log(3) to an integer
    """
    if x.is_relational() or x.variables():
        return None
    try:
        r = _log_ratio(x)
        if r is not None:
            return _log_ratio_integer(*r)
        if len(x._s) > _CHARS:
            return None
        return (reader or _Reader()).integer(x)
    except (_Stop,) + _ERRORS:
        return None


def _truncated(x):
    """int(x) for a real constant x, or None when it is not decided."""
    reader = _Reader()
    n = _exact_integer(x, reader)
    if n is not None:
        return n
    reader.work = 0
    if x.is_relational() or x.variables() or len(x._s) > _CHARS or _has_inexact(x._s):
        return None
    try:
        x = reader.readable(x)
        s = reader.sign(x)
        n = reader.floor(x if s != -1 else -x)
        return None if s is None or n is None else n * (s or 1)
    except (_Stop,) + _ERRORS:
        return None


def _whole(x, which):
    """floor(x) or ceil(x) of a real constant x, or None when it is not decided."""
    reader = _Reader()
    n = _exact_integer(x, reader)
    reader.work = 0
    if n is not None or len(x._s) > _CHARS or x.is_relational() or x.variables() or _has_inexact(x._s):
        return n
    try:
        return reader.whole(reader.readable(x), _floor_of if which == "floor" else _ceil_of)
    except (_Stop,) + _ERRORS:
        return None


_INTEGRAL = frozenset("fun:" + t for t in "abs max min factorial binomial real_part conjugate".split())


def _integral(x, reader):
    """Whether x is an integer by its form (if it is a number): a power only
    with an exponent that is not negative, or the base 1 or -1, for the
    reader."""
    tag, ops = x._op()[0], x.operands()
    if tag in ("fun:floor", "fun:ceil", "fun:sgn", "fun:sign"):
        return True
    if tag == "pow":
        if not all(_integral(o, reader) for o in ops):
            return False
        n = _py_number(ops[1]._s)
        if n is None:
            n = _read_rational(ops[1], reader)
        return n is not None and n >= 0 or _read_rational(ops[0], reader) in (1, -1)
    if tag in ("add", "mul") or tag in _INTEGRAL:
        return bool(ops) and all(_integral(o, reader) for o in ops)
    return isinstance(_py_number(x._s), int)


def _read_rational(x, reader):
    try:
        return _rational(reader.read(x)[0])
    except (_Stop,) + _ERRORS:
        return None


def _from_double(x, strict=False):
    """The integer a constant x that no proof decides is by a double, or
    None: x with each undecided floor, ceil and sgn taken from the double of
    its argument; an integer by its form, at any size; a constant with a float
    in it, next to an integer.  Nothing else is one without a proof.  strict
    (Integer(x), where int(x) has to answer) refuses what rounding can have
    changed: a floor so close to a jump, and a constant with a float; and the
    floor of a part without a closed form, as Sage."""
    inexact, n, reader = _has_inexact(x._s), None, _DoubleReader()
    if strict and (inexact or x._op()[0] in ("fun:floor", "fun:ceil") and ("F9:real_part" in x._s or "F9:imag_part" in x._s)):
        return None
    if not inexact and any(t in x._s for t in ("floor", "ceil", "sgn", "sign", "heaviside")):
        n = _exact_integer(x, reader)
        if n is not None and not reader.near_jump:
            return n
    reader.work = 0
    whole = _integral(x, reader)
    near = reader.near_jump
    if not inexact and not whole and (n is None or not near):
        return None
    try:
        v = float(x)
    except _ERRORS:
        return None
    if not math.isfinite(v):
        return None
    if near:
        # (a rounding error can decide one of them: int(float(x)), as before)
        return None if strict else int(v)
    if whole:
        return None if strict and (abs(v) >= 2.0 ** 53 or _jumps(round, v, x)) else round(v)
    # (a double keeps no record of its rounding error: imag_part(e^(7 + 7*pi*I))
    # is 9.4e-13.  One just above an integer is that integer, as int() had it)
    n = int(v)
    return n if abs(v - n) <= min(0.25, max(2.0 ** -20, 2.0 ** -40 * abs(n))) else None


def _real_throughout(x):
    """Whether no part of x is known to be a number that is not real: Sage
    leaves floor(cos(sqrt(-2))) as it is."""
    reader, todo = _Reader(), [x]
    try:
        while todo:
            e = todo.pop()
            v = reader.enclosure(e, 64)
            if v is not None and v != "base" and v[2] != (0, 0):
                return False
            if e._op()[0] != "fun:arg":
                todo.extend(e.operands())
    except (_Stop,) + _ERRORS:
        return False
    return True


def _rounded(x):
    """The nearest integer to a real constant x (the even one of two), or None."""
    n = _exact_integer(2 * x)
    if n is not None:
        return round(Fraction(n, 2))
    return _whole(x + Expression("n1/2;"), "floor")


def _field_cost(e):
    """Work units of a zero test in the number field of the radicals of e,
    from the field's degree (measured)."""
    degree, not_real, seen, todo = 1, False, set(), [e]
    while todo:
        v = todo.pop()
        if v._s in seen:
            continue
        seen.add(v._s)
        ops = v.operands()
        todo.extend(ops)
        if v._s.startswith("z"):
            not_real = True
        elif v._op()[0] == "pow":
            q = _py_number(ops[1]._s)
            if isinstance(q, Fraction) and q.denominator > 1:
                degree *= q.denominator
                b = _py_number(ops[0]._s)
                if isinstance(b, (int, Fraction)) and b < 0:
                    not_real = True
                    degree *= max(1, q.denominator // 2)
    degree *= 2 if not_real else 1
    return degree * degree * (300 if not_real else 60)


def _small(d):
    # Whether the engine's simplification, which has no budget, is quick:
    # it expands powers, and multiples of an argument of exp, sin or cos.
    weight, todo = 0, [(d, False)]
    while todo:
        e, inside = todo.pop()
        weight += 1
        tag = e._op()[0]
        if tag == "rational" and inside:
            q = Fraction(_py_number(e._s))
            weight += abs(q.numerator) + q.denominator
        if weight > 60:
            return False
        todo.extend((v, tag == "pow" or tag.startswith("fun:")) for v in e.operands())
    return True


# --- sums of monomials ------------------------------------------------------

def _mono(items, coefficient=Fraction(1)):
    """(monomial, coefficient) with the exponents of z and integers folded."""
    m = []
    for a, k in sorted(items.items()):
        if a[0] == "z":
            k %= 2
            if k >= 1:
                k, coefficient = k - 1, -coefficient
        elif a[0] == "p":
            f = math.floor(k)
            if f:
                if abs(f) * a[1].bit_length() > 1 << 17:
                    raise _Stop("work")
                coefficient *= Fraction(a[1]) ** f
                k -= f
        if k:
            m.append((a, k))
    return tuple(m), coefficient


def _rational(form):
    """The rational a form is, or None: num = c*den as sums."""
    num, den = form
    if not num:
        return Fraction(0)
    if len(num) != len(den):
        return None
    m = next(iter(den))
    c = num.get(m)
    if c is None:
        return None
    c = c / den[m]
    return c if all(num.get(k) == c * v for k, v in den.items()) else None


def _settled(form):
    """Whether a form that is not a rational number is proved to be none, or
    has only atoms no test here relates."""
    for part in form:
        for m in part:
            for a, k in m:
                if a[0] == "z" and k != _HALF or a[0] in ("r", "f", "x"):
                    return False
                if a[0] in ("p", "l") and a[1] >= _PRIME_PROVED:
                    return False
    return True


def _is_product(part):
    """Whether a sum is one monomial in atoms that are never 0."""
    return len(part) == 1 and all(a[0] not in ("r", "f") or a[:2] == ("f", "gamma") for m in part for a, k in m)


def _roots_reduced(part):
    """A sum with its roots of unity written in the power basis of their
    cyclotomic field, so that it is 0 exactly when it is empty (for sums whose
    other atoms are independent of the roots); None for a large field."""
    order = 1
    for m in part:
        for a, k in m:
            if a[0] == "z":
                order = math.lcm(order, 2 * k.denominator)
    if order > 1200:
        return None
    rows = {}
    for m, c in part.items():
        k = sum(k for a, k in m if a[0] == "z")
        rest = tuple(t for t in m if t[0][0] != "z")
        row = rows.setdefault(rest, [Fraction(0)] * order)
        row[int(k * order / 2)] += c
    phi = _cyclotomic(order)
    n, r = len(phi) - 1, {}
    for rest, row in rows.items():
        for i in range(order - 1, n - 1, -1):
            c = row[i]
            if c:
                for j, t in enumerate(phi):
                    if t:
                        row[i - n + j] -= c * t
        for i in range(n):
            if row[i]:
                r[rest, i] = row[i]
    return r


def _cyclotomic(n):
    # prod (x^d - 1)^mu(n/d), as lists from the constant term
    top, bottom, primes = [], [], [p for p in _factor(n)]
    for bits in range(1 << len(primes)):
        d = n
        for i, p in enumerate(primes):
            if bits >> i & 1:
                d //= p
        (bottom if bin(bits).count("1") & 1 else top).append(d)
    f = [1]
    for d in top:
        g = [0] * d + f
        for i, c in enumerate(f):
            g[i] -= c
        f = g
    for d in bottom:
        q = [0] * (len(f) - d)
        for i in range(len(f) - 1, d - 1, -1):
            q[i - d] = f[i]
            f[i - d] += f[i]
        f = q
    return f


def _bits(c):
    # (a power of 1 or -1 is as small)
    return 0 if abs(c) == 1 else max(c.numerator.bit_length(), c.denominator.bit_length())


def _key(form):
    num, den = form
    return tuple(sorted(num.items())), tuple(sorted(den.items()))


_PRIMES = []
_PRIME_PROVED = 7919 ** 2


def _factor(n):
    """n > 0 as {q: k}: primes below 7920, and what remains as a power."""
    if n.bit_length() > 1 << 16:
        raise _Stop("work")
    if not _PRIMES:
        sieve = bytearray([1]) * 7920
        for i in range(2, 7920):
            if sieve[i]:
                _PRIMES.append(i)
                for j in range(i * i, 7920, i):
                    sieve[j] = 0
    r = {}
    for p in _PRIMES:
        if p * p > n:
            break
        if n % p:
            continue
        # (by squaring: the exponent may be in the thousands)
        powers = [p]
        while n % (powers[-1] ** 2) == 0:
            powers.append(powers[-1] ** 2)
        k = 0
        for i in range(len(powers) - 1, -1, -1):
            while n % powers[i] == 0:
                n //= powers[i]
                k += 1 << i
        r[p] = k
    if n > 1:
        k = 1
        if n >= _PRIME_PROVED:
            q = 2
            while q * 12 < n.bit_length():
                s = _root(n, q)
                if s ** q == n:
                    n, k = s, k * q
                else:
                    q += 1
        r[n] = r.get(n, 0) + k
    return r


def _root(n, k):
    x = 1 << -(-n.bit_length() // k)
    while True:
        y = ((k - 1) * x + n // x ** (k - 1)) // k
        if y >= x:
            return x
        x = y


def _mono_sum(terms):
    # sum of c*z^k for (k, c) in terms
    r = {}
    for k, c in terms:
        m, c = _mono({("z",): k}, Fraction(c))
        r[m] = r.get(m, 0) + c
    return {m: c for m, c in r.items() if c}


_ZERO_FORM = ({}, _ONE)
_ONE_FORM = (_ONE, _ONE)
_I = (((("z",), _HALF),))
_I_SUM = {_I: Fraction(1)}


def _const(c):
    return ({(): Fraction(c)}, _ONE) if c else _ZERO_FORM


def _atom(a, k=1, c=1):
    m, c = _mono({a: Fraction(k)}, Fraction(c))
    return {m: c}, _ONE


_POSITIVE = ("p", "e", "pi", "l", "lp")


class _Reader:
    def __init__(self):
        self.work = 0
        self.limit = _WORK
        self.nodes = 0
        self.memo = {}
        self.forms = {}   # key: form, for the atoms "r" and "f"
        self.signs = {}
        self.atoms = {}   # atom "f": an expression with its value
        self.doubt = False   # a denominator not proved to be nonzero was cancelled

    def integer(self, x):
        try:
            form, y = self.read(x)
            c = _rational(form)
            if c is not None:
                if c.denominator != 1 or self.doubt and self.near(x) != c:
                    return None
                return c.numerator
            if _settled(form):
                return None
        except _Stop as e:
            if e.args[0] in ("inexact", "work"):
                return None
            form, y = None, x
        except _ERRORS:
            form, y = None, x
        n = self.near(y)
        if n is None:
            return None
        if form is not None and any(a[0] == "z" and k != _HALF for part in form for m in part for a, k in m):
            d = self.sub((form[0], _ONE), self.mul((form[1], _ONE), _const(n)))
            if d[1] is _ONE:
                self.spend(4000)
                if _roots_reduced(d[0]) == {} or _roots_reduced(self.square_roots(d[0])) == {}:
                    return n if not self.doubt or self.near(x) == n else None
        if form is not None and form[1] is _ONE and self.is_period(self.sub(form, _const(n))[0]):
            return n if not self.doubt or self.near(x) == n else None
        d = y - Expression(_rat_s(n))
        self.spend(_field_cost(d))
        z = _log_form(d)
        if z is None:
            from _sage_expr_more import _exact_sign
            s = _exact_sign(d)
            z = None if s is None else s == 0
        if z is None and _small(d):
            z = _call("is_zero", d._s)[0] == "1"
        return n if z else None

    def square_roots(self, part):
        """A sum with the square roots of small primes written by roots of
        unity: Gauss's sums (Ireland and Rosen, chapter 6)."""
        for p in (2, 3, 5, 7, 11, 13, 17, 19, 23):
            a = (("p", p), _HALF)
            if not any(a in m for m in part):
                continue
            if p == 2:
                g = _mono_sum([(Fraction(1, 4), 1), (Fraction(-1, 4), 1)])
            else:
                turn = Fraction(0 if p % 4 == 1 else -1, 2)
                g = _mono_sum([(Fraction(2 * k, p) + turn, 1 if pow(k, (p - 1) // 2, p) == 1 else -1) for k in range(1, p)])
            r = {}
            for m, c in part.items():
                t = {tuple(v for v in m if v != a): c}
                r = self.add_sums(r, self.mul_sums(t, g)[0] if a in m else t)
            part = r
        return part

    def rational_sum(self, part):
        """The rational a sum of roots of unity and square roots is, or None."""
        if not any(a[0] == "z" and k != _HALF for m in part for a, k in m) or any(
                a[0] != "z" and (a[0] != "p" or k != _HALF) for m in part for a, k in m):
            return None
        self.spend(200)
        r = _roots_reduced(self.square_roots(part))
        return None if r is None or any(m != ((), 0) for m in r) else r.get(((), 0), Fraction(0))

    def is_period(self, part):
        """Whether a sum t with |t| < 2^-20 is 0, by exp(k*t/g) = 1 for
        g = 1, 1/pi, I, I/pi and an integer k < 2^15: then k*t/g is a
        multiple of 2*pi*I smaller than 2*pi."""
        logs = [m for m in part if any(a[:2] == ("f", "log") for a, k in m)]
        if not logs:
            return False
        k = math.lcm(*(c.denominator for c in part.values()))
        if k >= 1 << 15 or k * sum(map(abs, part.values())) > 256:
            return False
        over_pi = {((("pi",), Fraction(1)),): Fraction(1)}
        for g in ({(): Fraction(k)}, self.scale((over_pi, _ONE), k)[0]):
            t = self.mul_sums(part, g)[0]
            if all(len(m) < 2 or len(m) == 2 and m[-1] == (("z",), _HALF) for m in t):
                for u in (t, self.mul_sums(t, _I_SUM)[0]):
                    try:
                        if _rational(self.sub(self.exp((u, _ONE)), _ONE_FORM)) == 0:
                            return True
                    except _Stop:
                        if self.work > _WORK:
                            raise
        return False

    def near(self, x):
        """The only integer the constant x can be, or None."""
        n, prec = None, 128
        while prec <= _EVAL_BITS:
            v = self.enclosure(x, prec)
            if v == "base":
                b = self.bounds(x, prec)
                if b is not None and _floor_of(b) is not None and _floor_of(b) != _ceil_of(b):
                    return None   # strictly between two integers
                return self.near_uncertified(x)
            if v is not None:
                lo, hi, im = v
                if not im[0] <= 0 <= im[1]:
                    return None
                n = round((lo[0] + hi[0]) / 2)
                if not lo[0] <= n <= hi[0] or n == lo[0] and lo[1] or n == hi[0] and hi[1]:
                    return None
                # (a second look, at 512 bits, before any algebra)
                if hi[0] - lo[0] < _TINY and prec >= 512:
                    return n
            prec = 512 if prec == 128 else 2 * prec
        return n if n is not None and hi[0] - lo[0] < _TINY else None

    def near_uncertified(self, x):
        # (a function without an enclosure: a value that only proposes n)
        self.spend(25000)
        try:
            v = _parts(x.n(128))
            if v is None or abs(v[1]) > _TINY:
                return None
            v = v[0]
        except _ERRORS:
            try:
                v = float(x)
            except _ERRORS:
                return None
            if not math.isfinite(v):
                return None
            v = Fraction(v)
        n = round(v)
        return n if abs(v) < 1 << 40 and abs(v - n) <= _TINY else None

    def spend(self, n):
        self.work += n
        if self.work > self.limit:
            raise _Stop("work")

    # -- arithmetic

    def add_sums(self, a, b, c=1):
        self.spend(len(a) + len(b))
        r = dict(a)
        for m, v in b.items():
            v = r.get(m, 0) + c * v
            if v:
                r[m] = v
            else:
                r.pop(m, None)
        return r

    def mul_sums(self, a, b):
        """The product as a form: a root's integral power is its sum again."""
        if a is _ONE:
            return b, None
        if b is _ONE:
            return a, None
        r, extra = {}, None
        for m, v in a.items():
            for n, w in b.items():
                self.spend(4 + len(m) + len(n) + (v.numerator.bit_length() + w.numerator.bit_length()
                                                 + v.denominator.bit_length() + w.denominator.bit_length()) // 256)
                if not m or not n:
                    t, c = m or n, v * w
                else:
                    d = dict(m)
                    for q, k in n:
                        d[q] = d.get(q, 0) + k
                    t, c = _mono(d, v * w)
                    whole = [(q, math.floor(k)) for q, k in t if q[0] == "r" and not 0 < k < 1]
                    if whole:
                        d = dict(t)
                        f = _const(c)
                        for q, k in whole:
                            d[q] -= k
                            f = self.mul(f, self.power(self.forms[q[1]], k))
                        t, c = _mono(d)
                        f = self.mul(f, ({t: c}, _ONE))
                        extra = f if extra is None else self.add(extra, f)
                        continue
                c += r.get(t, 0)
                if c:
                    r[t] = c
                else:
                    r.pop(t, None)
        return r, extra

    def quotient(self, num, den):
        """num/den, with a monomial moved into the numerator."""
        if not den:
            raise _Stop("a zero denominator")
        if den is not _ONE and not _settled((den,)) and not _is_product(den):
            self.doubt = True
        if not num:
            return _ZERO_FORM
        c = _rational((num, den))
        if c is not None:
            return _const(c)
        if den is _ONE:
            return num, den
        if len(num) == len(den):
            # (a monomial multiple of the denominator)
            m, n = max(num), max(den)
            t, c = _mono(self._over(dict(m), n), num[m] / den[n])
            if not any(a[0] == "r" for a, k in t):
                p, extra = self.mul_sums({t: c}, den)
                if extra is None and p == num:
                    return {t: c}, _ONE
        if len(den) == 1:
            (n, w), = den.items()
            if not any(a[0] == "r" for a, k in n):
                inverse, c = _mono({a: -k for a, k in n}, 1 / w)
                p, extra = self.mul_sums(num, {inverse: c})
                if extra is None:
                    return p, _ONE
        return num, den

    @staticmethod
    def _over(d, n):
        for a, k in n:
            d[a] = d.get(a, 0) - k
        return d

    def mul(self, f, g):
        num, x = self.mul_sums(f[0], g[0])
        den, y = self.mul_sums(f[1], g[1])
        if x is None and y is None:
            return self.quotient(num, den)
        top = self.quotient(num, _ONE) if x is None else self.add((num, _ONE) if num else _ZERO_FORM, x)
        bottom = (den, _ONE) if y is None else self.add((den, _ONE) if den else _ZERO_FORM, y)
        return self.mul(top, self.invert(bottom))

    def invert(self, f):
        return self.quotient(f[1], f[0])

    def add(self, f, g, c=1):
        if f[1] == g[1]:
            return self.quotient(self.add_sums(f[0], g[0], c), f[1])
        a, b = self.mul((f[0], _ONE), (g[1], _ONE)), self.mul((g[0], _ONE), (f[1], _ONE))
        if a[1] is not _ONE or b[1] is not _ONE:
            raise _Stop("nested roots")
        d = self.mul((f[1], _ONE), (g[1], _ONE))
        return self.mul(self.quotient(self.add_sums(a[0], b[0], c), _ONE), self.invert(d))

    def sub(self, f, g):
        return self.add(f, g, -1)

    def is_positive(self, m):
        # (log(n) > 0 for n > 1, and log(pi) > 0)
        return all(a[0] in _POSITIVE or a[0] == "x" and self.is_positive(a[1]) or a[0] == "f" and self.positive_value(a)
                   for a, k in m)

    def positive_value(self, a):
        if a[1] == "gamma" and len(a) == 3:
            c = _rational(self.forms[a[2]])
            if c is not None:
                return c > 0
        return a in self.atoms and self.sign(self.atoms[a]) == 1

    def scale(self, f, c):
        return ({m: v * c for m, v in f[0].items()}, f[1]) if c else _ZERO_FORM

    # -- powers, exp and log (principal values)

    def power(self, f, q):
        q = Fraction(q)
        c = _rational(f)
        if c is not None:
            if q.denominator == 1:
                if c == 0:
                    if q <= 0:
                        raise _Stop("a power of zero")
                    return _ZERO_FORM
                if abs(q) * _bits(c) > 1 << 17:
                    raise _Stop("work")
                return _const(c ** q.numerator)
            if c == 0:
                if q < 0:
                    raise _Stop("a power of zero")
                return _ZERO_FORM
        if f[1] is _ONE and len(f[0]) == 1:
            (m, c), = f[0].items()
            if q.denominator == 1 and not any(a[0] == "r" for a, k in m):
                if abs(q) * _bits(c) > 1 << 17:
                    raise _Stop("work")
                t, c = _mono({a: k * q for a, k in m}, c ** q.numerator)
                return {t: c}, _ONE
            turn = sum((k for a, k in m if a[0] == "z"), Fraction(c < 0))   # the argument is turn*pi
            m = tuple(t for t in m if t[0][0] != "z")
            if self.is_positive(m):
                d = {a: k * q for a, k in m}
                for n, sign in ((abs(c.numerator), 1), (c.denominator, -1)):
                    for p, k in _factor(n).items():
                        d[("p", p)] = d.get(("p", p), 0) + sign * k * q
                if turn:
                    d[("z",)] = (turn if turn <= 1 else turn - 2) * q
                t, c = _mono(d)
                return {t: c}, _ONE
        if q.denominator == 1:
            n = abs(q.numerator)
            r, b = _ONE_FORM, f
            while n:
                if n & 1:
                    r = self.mul(r, b)
                n >>= 1
                if n:
                    b = self.mul(b, b)
            return r if q > 0 else self.invert(r)
        k = _key(f)
        self.forms[k] = f
        whole = math.floor(q)
        r = {((("r", k), q - whole),): Fraction(1)}, _ONE
        return self.mul(r, self.power(f, whole)) if whole else r

    def exp(self, f):
        if f[1] is not _ONE:
            return self.function("exp", f)
        r = _ONE_FORM
        for m, c in f[0].items():
            if not m:
                t = _atom(("e",), c)
            elif m == _I:
                t = _atom(("ei",), c)
            elif m == ((("pi",), 1), (("z",), _HALF)):
                t = _atom(("z",), c)
            elif len(m) == 1 and m[0][1] == 1 and m[0][0][0] == "l":
                t = self.power(_const(m[0][0][1]), c)
            elif m == ((("lp",), 1),):
                t = _atom(("pi",), c)
            elif len(m) == 1 and m[0][1] == 1 and m[0][0][:2] == ("f", "log"):
                t = self.power(self.forms[m[0][0][2]], c)
            else:
                t = _atom(("x", m), c)
            r = self.mul(r, t)
        return r

    def log(self, f):
        if not f[0]:
            raise _Stop("log(0)")
        if f[1] is _ONE and len(f[0]) == 1:
            (m, c), = f[0].items()
            turn = Fraction(0 if c > 0 else 1)   # the argument is turn*pi + angle
            angle, rest = Fraction(0), []
            for a, k in m:
                if a[0] == "z":
                    turn += k
                elif a[0] == "ei":
                    angle += k
                else:
                    rest.append((a, k))
            if self.is_positive(rest):
                terms = {}
                for n, sign in ((abs(c.numerator), 1), (c.denominator, -1)):
                    for p, k in _factor(n).items() if n > 1 else ():
                        terms[((("l", p), 1),)] = Fraction(sign * k)
                r = ({k: v for k, v in terms.items()}, _ONE) if terms else _ZERO_FORM
                for a, k in rest:
                    if a[0] == "p":
                        t = {((("l", p), 1),): Fraction(j) for p, j in _factor(a[1]).items()}
                    elif a[0] == "e":
                        t = _ONE
                    elif a[0] == "pi":
                        t = {((("lp",), 1),): Fraction(1)}
                    elif a[0] == "x":
                        t = {a[1]: Fraction(1)}
                    else:
                        t = self.function("log", _atom(a))[0]
                    r = self.add(r, (t, _ONE), k)
                turn -= 2 * _turns(turn, angle)
                r = self.add(r, _atom(("z",), _HALF, angle) if angle else _ZERO_FORM)
                if turn:
                    r = self.add(r, ({((("pi",), 1), (("z",), _HALF)): turn}, _ONE))
                return r
        return self.function("log", f)

    def function(self, name, *args):
        keys = []
        for f in args:
            k = _key(f)
            self.forms[k] = f
            keys.append(k)
        return {((("f", name) + tuple(keys), Fraction(1)),): Fraction(1)}, _ONE

    def conjugate(self, f):
        """The conjugate, or None when an atom's is not known."""
        parts = []
        for part in f:
            if part is _ONE:
                parts.append(part)
                continue
            r = {}
            for m, c in part.items():
                d = {}
                for a, k in m:
                    turn = (("z",), _HALF)
                    if a[0] in ("z", "ei") or a[0] == "x" and turn in a[1] and self.is_positive([t for t in a[1] if t != turn]):
                        k = -k   # (of modulus 1, as e^(I*r) for a real r)
                    elif not self.is_positive(((a, k),)):
                        return None
                    d[a] = k
                t, c = _mono(d, c)
                r[t] = r.get(t, 0) + c
            parts.append({t: c for t, c in r.items() if c})
        return self.quotient(*parts)

    # -- certified values

    def enclosure(self, e, prec):
        """((lo, open), (hi, open), (im lo, im hi)) from one evaluation with
        prec bits; "base" when a function in e has no enclosure, None when
        this precision is not enough.  N() is not used here: it repeats an
        evaluation with up to 64 times the bits to round it."""
        key = e._s, prec
        if key in self.signs:
            return self.signs[key]
        s = e._s
        count = s.count("F") + s.count("P{") + 8 * s.count("cg")
        self.spend(30 + count * (10 + prec * prec // 6000))
        r = None
        for proof in ("", "proof"):
            try:
                box = _call("enclose_ball", s, str(prec), proof)
            except _ERRORS:
                box = ["base"]
            if box[0] in ("base", "complex_nan", "inf", "-inf", "nan"):
                r = "base" if box[0] == "base" else None
                break
            if box[0] == "retry":
                r = None
                break
            ends = [(int(box[i], 16), int(box[i + 1])) for i in range(0, 8, 2)]
            if any(m and k + abs(m).bit_length() > _HUGE for m, k in ends):
                r = None
                break
            lo, hi = _end(ends[0], 0), _end(ends[1], 1)
            r = lo, hi, (_end(ends[2], 0)[0], _end(ends[3], 1)[0])
            if not r[2][0] < 0 < r[2][1]:
                break
            self.spend(count * (prec * prec // 6000))
        self.signs[key] = r
        return r

    def bounds(self, e, prec):
        """((lo, open), (hi, open)) for a real constant, or None.  The
        functions that come within 2^-prec of a limit without reaching it are
        bounded by their limit, as an open end."""
        r, t = self.enclosure(e, prec), None
        saturating = any(f in e._s for f in _SATURATING)
        if r == "base":
            # (erf and erfc have their own bounds, too slow for a long sum)
            if 0 < e._s.count("F3:erf1") + e._s.count("F4:erfc1") <= 20:
                t = self.limits(e, prec)
            r = self.two_values(e) if t is None else None
        elif r is not None:
            r = None if r[2] != (0, 0) else r[:2]
        if r is not None and math.floor(r[0][0]) == math.ceil(r[1][0]) - 1 and r[0][0].denominator > 1 < r[1][0].denominator:
            return r   # (strictly between two integers)
        if saturating and t is None:
            t = self.limits(e, prec)
        if r is None or t is None:
            return r or t
        return max(r[0], t[0]), min(r[1], t[1], key=lambda h: (h[0], not h[1]))

    def two_values(self, e):
        """Bounds of a real constant with a function that has no enclosure:
        its values with 384 and 768 bits must agree to 320, and only what is
        true within that distance is used.  No integer is proved by this."""
        key = e._s, "values"
        if key not in self.signs:
            self.signs[key] = None
            cost = 3000 * (e._s.count("F") + 1)
            if 2 * cost < _WORK - self.work and self.has_value(e):
                self.spend(cost)
                try:
                    v, w = _parts(e.n(384)), _parts(e.n(768))
                except _ERRORS:
                    return None
                if v is None or w is None or v[1] or w[1]:
                    return None
                d = max(1, abs(w[0])) * _FAR
                if abs(v[0] - w[0]) <= d:
                    self.signs[key] = (w[0] - d, False), (w[0] + d, False)
        return self.signs[key]

    def has_value(self, e):
        """Whether N() of a real constant is quick: every part is real (it
        looks for a part that is 0 with up to 64 times the bits)."""
        v = self.enclosure(e, 128)
        if v != "base":
            return v is not None and v[2] == (0, 0)
        tag = e._op()[0]
        return (tag in ("add", "mul", "pow") or tag[4:] in _VALUED) and all(self.has_value(o) for o in e.operands())

    def limits(self, e, prec):
        key = e._s, prec, "limits"
        if key not in self.signs:
            self.spend(20)
            self.signs[key] = None
            self.signs[key] = self._limits(e, prec)
        return self.signs[key]

    def _limits(self, e, prec):
        tag = e._op()[0]
        ops = e.operands()
        if not ops:
            return None
        if tag in ("add", "mul"):
            r = None
            for v in ops:
                b = self.bounds(v, prec)
                if b is None:
                    return None
                r = b if r is None else (_add_bounds if tag == "add" else _mul_bounds)(r, b)
            return r
        if tag == "pow" and ops[0]._s != "ce":
            k = _py_number(ops[1]._s)
            t = ops[0]._op()[0]
            if t in ("fun:cosh", "fun:sinh") and isinstance(k, int) and k < 0:
                b, k = self._limits(_fun("sech" if t == "fun:cosh" else "csch", ops[0].operands()[0]), prec), -k
            else:
                b = self.bounds(ops[0], prec)
            if b is None or not isinstance(k, (int, Fraction)) or abs(k) > 64:
                return None
            if Fraction(k).denominator != 1:
                # (monotone: the integer below or above bounds x^k near 1)
                if b[0][0] < 1 or b[1][0] > 2:
                    return None
                n = math.ceil(abs(k))
                b = (Fraction(1), b[0][1] or b[0][0] > 1), (b[1][0] ** n, b[1][1])
                return b if k > 0 else _inverse_bounds(b)
            r = (Fraction(1), False), (Fraction(1), False)
            for i in range(abs(int(k))):
                r = _mul_bounds(r, b)
            return r if k >= 0 else _inverse_bounds(r)
        if len(ops) > 1 and tag != "pow":
            return None
        name = "exp" if tag == "pow" else tag[4:]
        u = self.bounds(ops[-1], prec)
        if u is None:
            return None
        if name in ("floor", "ceil"):
            a, b = _floor_of(u), _ceil_of(u)
            c = a if name == "floor" else b
            return None if c is None else ((Fraction(c), False), (Fraction(c), False))
        zero, one = Fraction(0), Fraction(1)
        if name == "log":
            # (log(1 + t) is between 0 and t)
            return ((zero, u[0][1] or u[0][0] > 1), (u[1][0] - 1, True)) if 1 <= u[0][0] and u[1][0] < 2 and u[1][0] > 1 else None
        if name == "exp":
            # (e^-u < 2^-u, and 1 + u < e^u < 1 + 2*u for 0 < u < 1)
            if u[1][0] <= -1:
                return (zero, True), (_power_of_half(-u[1][0]), True)
            if u[0][0] >= 0 and u[1][0] < 1 and u[1][0] > 0:
                return (one + u[0][0], u[0][1] or u[0][0] > 0), (one + 2 * u[1][0], True)
            if u[1][0] <= 0 and u[0][0] > -1 and u[0][0] < 0:
                return (one + u[0][0], True), (one, u[1][1] or u[1][0] < 0)
            return None
        if name == "zeta":
            # (the sum of n^-s for n > 1 is between 2^-s and 2^-s*(1 + 2/(s - 1)))
            return ((one, True), (one + 3 * _power_of_half(u[0][0]), True)) if u[0][0] >= 2 else None
        if name not in ("tanh", "coth", "sech", "csch", "erf", "erfc"):
            return None
        negative = u[1][0] < 0
        if negative:
            u = (-u[1][0], u[1][1]), (-u[0][0], u[0][1])
        a = u[0][0]
        if a < 1:
            return self.erf_bounds(name, u, negative, prec) if name.startswith("erf") else None
        if name.startswith("erf"):
            # (0 < erfc(a) < e^(-a^2) < 2^(-a^2) for a > 0)
            t = _power_of_half(a * a)
            if t > Fraction(1, 1 << 40) or prec >= 256 and u[1][0] < 30:
                return self.erf_bounds(name, u, negative, prec)
            r = ((zero, True), (t, True)) if name == "erfc" else ((one - t, True), (one, True))
            if negative:
                r = ((2 - t, True), (Fraction(2), True)) if name == "erfc" else _negated(r)
            return r
        # (t = e^(-2*a) < 2^(-2*a): tanh = (1 - t)/(1 + t), sech and csch < 4*2^-a)
        if name in ("sech", "csch"):
            r = (zero, True), (4 * _power_of_half(a), True)
        else:
            t = 2 * _power_of_half(2 * a)
            r = ((one - t, True), (one, True)) if name == "tanh" else ((one, True), (one + 2 * t, True))
        return _negated(r) if negative and name != "sech" else r

    def erf_bounds(self, name, u, negative, prec):
        """erf or erfc on [a, b], 0 <= a <= b < 30, by erf's series with
        positive terms: 2/sqrt(pi)*e^(-x^2)*sum of 2^n*x^(2n+1)/(2n+1)!!."""
        ends = []
        for i, (x, _) in enumerate(u):
            if not 0 <= x < 30:
                return None
            if x.denominator.bit_length() > prec:
                # (outward to a point with prec bits)
                x = Fraction(math.floor(x * 2 ** prec) + i, 2 ** prec)
            bits = prec + 64 + 2 * math.ceil(x * x)
            self.spend(200 + bits * bits // 200)
            scale = 1 << bits
            p, q = (2 * x * x).as_integer_ratio()
            # (each term rounded down in one sum and up in the other)
            t = low = math.floor(x * scale)
            u = high = math.ceil(x * scale)
            n = 1
            while u > 1 << 40 or p > n * q:
                t = t * p // (q * (2 * n + 1))
                u = -(-u * p // (q * (2 * n + 1)))
                low += t
                high += u
                n += 1
            # (from here each term is under half the one before)
            low, high = Fraction(low, scale), Fraction(high + u, scale)
            f = 2 * _expr(1) / Expression("P{cp}{n1/2;}") * Expression("P{ce}{%s}" % _rat_s(*(-x * x).as_integer_ratio()))
            c = self.enclosure(f, bits)
            if c is None or c == "base":
                return None
            ends.append((low * c[0][0], high * c[1][0]))
        lo, hi = ends[0][0], ends[1][1]
        if negative:
            lo, hi = -hi, -lo
        if name == "erfc":
            lo, hi = 1 - hi, 1 - lo
        return (lo, False), (hi, False)

    def sign(self, e):
        for prec in (64, 256, 1024):
            b = self.bounds(e, prec)
            if b is not None:
                (lo, lo_open), (hi, hi_open) = b
                if lo > 0 or lo == 0 and lo_open:
                    return 1
                if hi < 0 or hi == 0 and hi_open:
                    return -1
                if lo == hi == 0:
                    return 0
        return None

    def whole(self, e, f):
        """f (_floor_of or _ceil_of) of a real constant, or None."""
        prec = 128
        while prec <= _EVAL_BITS:
            b = self.bounds(e, prec)
            if b is not None:
                n = f(b)
                if n is not None:
                    return n
            else:
                v = self.signs.get((e._s, prec))
                if v == "base" or v is not None and not v[2][0] <= 0 <= v[2][1]:
                    return None
            prec *= 2
        return None

    def floor(self, e):
        return self.whole(e, _floor_of)

    # -- expressions

    def readable(self, e):
        """e with its decided parts as numbers, and without arg and parts."""
        try:
            return self.read(e)[1]
        except _Stop as stop:
            if stop.args[0] == "work" and self.work > _WORK:
                raise
            return e

    def read(self, e):
        """(form, e with its decided parts written as numbers)."""
        r = self.memo.get(e._s)
        if r is None:
            self.nodes += 1
            if self.nodes > _NODES:
                raise _Stop("work")
            form, y = self._read(e)
            c = _rational(form)
            if c is None and form[1] is _ONE:
                c = self.rational_sum(form[0])
            if c is not None:
                form, y = _const(c), Expression(_rat_s(c.numerator, c.denominator))
            r = self.memo[e._s] = form, y
        return r

    def part(self, e):
        """read(e) for a term or factor e, as an integer when it is proved to
        be one by itself, for a quarter of the work that is left."""
        r = self.read(e)
        if _rational(r[0]) is not None or not e.operands():
            return r
        v = self.enclosure(e, 128)
        if v is None or v == "base" or not v[2][0] <= 0 <= v[2][1] or math.floor(v[1][0]) < math.ceil(v[0][0]):
            return r
        limit, self.limit = self.limit, self.work + (self.limit - self.work) // 4
        try:
            n = self.integer(r[1])
        except _Stop:
            n = None
        finally:
            self.limit = limit
        if n is not None:
            r = self.memo[e._s] = _const(n), Expression(_rat_s(n))
        return r

    def _read(self, e):
        s = e._s
        tag = e._op()[0]
        if tag == "rational":
            return _const(Fraction(_py_number(s))), e
        if tag == "complex":
            re, im = (Fraction(t) for t in s[1:].split(";")[:2])
            return self.add(_const(re), _atom(("z",), _HALF, im)), e
        if s == "cp":
            return _atom(("pi",)), e
        if s == "ce":
            return _atom(("e",)), e
        ops = e.operands()
        if not ops:
            if tag == "constant" and s not in _NOT_NUMBERS:
                return self.function(s), e
            raise _Stop("inexact")
        if tag == "pow" and ops[0]._s == "ce" and ops[1]._s == "c-":
            return _ZERO_FORM, e
        parts = [self.part(v) if tag in ("add", "mul") else self.read(v) for v in ops]
        forms = [p[0] for p in parts]
        xs = [p[1] for p in parts]
        y = e if all(v._s == o._s for v, o in zip(xs, ops)) else _build(e, tag, xs)
        if y.operands() == [] and y._op()[0] not in ("rational", "complex", "constant"):
            # (the engine made a double of it: 3^(1/3))
            y = e
        if tag == "add":
            r = _ZERO_FORM
            for f in forms:
                r = self.add(r, f)
            return r, y
        if tag == "mul":
            r = _ONE_FORM
            for f in forms:
                r = self.mul(r, f)
            return r, y
        if tag == "pow":
            q = _rational(forms[1])
            if q is not None:
                return self.power(forms[0], q), y
            return self.exp(self.mul(forms[1], self.log(forms[0]))), y
        if not tag.startswith("fun:"):
            raise _Stop("a node of another kind")
        name = tag[4:]
        f = getattr(self, "_" + name, None) if name in _FUNCTIONS else None
        self.chosen = None
        r = f(forms, xs) if f else None
        if self.chosen is not None:
            y = self.chosen
        if r is None and name in _TRIGONOMETRIC and len(forms) == 1:
            r = self.trigonometric(name, forms[0], ops[0])
        if r is None and name in _INVERSE and len(forms) == 1:
            r = self.inverse(name, forms[0], xs[0])
        if r is None:
            r = self.function(name, *forms)
            self.atoms.setdefault(next(iter(r[0]))[0][0], y)
        return r, y

    def _log(self, forms, xs):
        r = self.log_of_power(xs[0]) or self.log(forms[0])
        return r if len(forms) == 1 else self.mul(r, self.invert(self.log(forms[1])))

    def log_of_power(self, e):
        """log(u^n) = n*log(u) - 2*k*pi*I, the integer k by an enclosure of
        the angle of u; None for another constant."""
        ops = e.operands()
        n = _py_number(ops[1]._s) if e._op()[0] == "pow" else None
        if not isinstance(n, int) or not 1 < abs(n) <= 64:
            return None
        f = self.read(ops[0])[0]
        if f[1] is _ONE and len(f[0]) == 1:
            return None
        r = self.log(f)
        v = self.enclosure(_fun("log", ops[0]), 64)
        if v is None or v == "base":
            return None
        ends = {math.ceil((n * a / p - 1) / 2) for a in v[2] for p in _PI}
        if len(ends) != 1:
            return None
        k = ends.pop()
        return self.sub(self.scale(r, Fraction(n)), ({((("pi",), 1), (("z",), _HALF)): Fraction(2 * k)}, _ONE) if k else _ZERO_FORM)

    def _exp(self, forms, xs):
        return self.exp(forms[0])

    def _sqrt(self, forms, xs):
        return self.power(forms[0], _HALF)

    def _floor(self, forms, xs):
        c = _rational(forms[0])
        c = math.floor(c) if c is not None else self.floor(xs[0])
        return None if c is None else _const(c)

    def _ceil(self, forms, xs):
        c = _rational(forms[0])
        if c is not None:
            return _const(math.ceil(c))
        c = self.whole(xs[0], _ceil_of)
        return None if c is None else _const(c)

    def _abs(self, forms, xs):
        f = forms[0]
        c = _rational(f)
        if c is not None:
            return _const(abs(c))
        s = self.sign(xs[0])
        if s:
            self.chosen = xs[0] if s > 0 else -xs[0]
            return self.scale(f, s)
        if self.integer(xs[0]) == 0:
            return _ZERO_FORM
        g = self.conjugate(f)
        return None if g is None else self.power(self.mul(f, g), _HALF)

    def _sgn(self, forms, xs):
        c = _rational(forms[0])
        s = (c > 0) - (c < 0) if c is not None else self.sign(xs[0])
        return None if s is None else _const(s)

    _sign = _sgn

    def _heaviside(self, forms, xs):
        r = self._sgn(forms, xs)
        c = None if r is None else _rational(r)
        return _const((c + 1) / 2) if c else None

    def extreme(self, forms, xs, s):
        best = 0
        for i in range(1, len(xs)):
            c = _rational(self.sub(forms[i], forms[best]))
            t = (c > 0) - (c < 0) if c is not None else self.sign(xs[i] - xs[best])
            if t is None:
                return None
            if t == s:
                best = i
        self.chosen = xs[best]
        return forms[best]

    def _max(self, forms, xs):
        return self.extreme(forms, xs, 1)

    def _min(self, forms, xs):
        return self.extreme(forms, xs, -1)

    def _conjugate(self, forms, xs):
        return self.conjugate(forms[0])

    def split(self, x, k):
        # (the parts of x as expressions, for the enclosures)
        parts = _split(x, self)
        if parts is not None:
            self.chosen = parts[k]

    def _real_part(self, forms, xs):
        self.split(xs[0], 0)
        g = self.conjugate(forms[0])
        return None if g is None else self.scale(self.add(forms[0], g), _HALF)

    def _imag_part(self, forms, xs):
        self.split(xs[0], 1)
        g = self.conjugate(forms[0])
        return None if g is None else self.mul(self.sub(forms[0], g), _atom(("z",), _HALF, -_HALF))

    def _factorial(self, forms, xs):
        return self.gamma_of(self.add(forms[0], _ONE_FORM))

    def _gamma(self, forms, xs):
        return self.gamma_of(forms[0]) if len(forms) == 1 else None

    def gamma_of(self, f):
        """gamma(x + n) = x*(x + 1)*...*(x + n - 1)*gamma(x), and
        gamma(x)*gamma(1 - x) = pi/sin(pi*x)."""
        c = _rational(f)
        if c is None:
            if f[1] is not _ONE:
                return None
            n = math.floor(f[0].get((), 0))
            if not 0 < abs(n) <= 20:
                return None
            g = self.sub(f, _const(n))
            r = self.function("gamma", g)
            for i in range(abs(n)):
                r = self.mul(r, self.add(g, _const(i))) if n > 0 else self.mul(r, self.invert(self.sub(g, _const(i + 1))))
            return r
        if not abs(c) <= 1000 or c.denominator == 1 and c <= 0:
            return None
        if c.denominator == 1:
            return _const(math.factorial(int(c) - 1))
        if c.numerator.bit_length() > 200:
            return None
        n = math.floor(c)
        x = c - n
        r = Fraction(1)
        for i in range(abs(n)):
            r = r * (x + i) if n > 0 else r / (x - i - 1)
        if x == _HALF:
            return _atom(("pi",), _HALF, r)
        if x < _HALF:
            return self.scale(self.function("gamma", _const(x)), r)
        s = self.read(_sin_pi(x))[0]
        g = self.mul(s, self.function("gamma", _const(1 - x)))
        return self.scale(self.mul(_atom(("pi",)), self.invert(g)), r)

    def _beta(self, forms, xs):
        """gamma(a)*gamma(b)/gamma(a + b)."""
        a, b = forms
        s = self.add(a, b)
        if any(c is not None and c.denominator == 1 and c <= 0 for c in map(_rational, (a, b, s))):
            return None
        self.chosen = _fun("gamma", xs[0]) * _fun("gamma", xs[1]) / _fun("gamma", xs[0] + xs[1])
        g = [r if r is not None else self.function("gamma", f) for f, r in ((f, self.gamma_of(f)) for f in (a, b, s))]
        return self.mul(self.mul(g[0], g[1]), self.invert(g[2]))

    def _log_gamma(self, forms, xs):
        c = _rational(forms[0])
        if c is None or not 0 < c <= 1000:
            return None
        g = self.gamma_of(forms[0])
        self.chosen = _fun("log", _fun("gamma", xs[0]))
        return self.log(g if g is not None else self.function("gamma", forms[0]))

    def _erf(self, forms, xs):
        f = forms[0]
        if f[0] and f[0][max(f[0])] < 0:
            return self.scale(self.function("erf", self.scale(f, Fraction(-1))), Fraction(-1))
        return None if f[0] else _ZERO_FORM

    def _erfc(self, forms, xs):
        r = self._erf(forms, xs)
        return self.sub(_ONE_FORM, r if r is not None else self.function("erf", forms[0]))

    def _arg(self, forms, xs):
        s = self.sign(xs[0])
        if s:
            return _ZERO_FORM if s > 0 else _atom(("pi",))
        parts = _split(xs[0], self)
        if parts is not None:
            self.chosen = _angle(*parts, self)
        f = self.log(forms[0])
        g = self.conjugate(f)
        if g is None or any(a[0] == "f" for m in f[0] for a, k in m):
            return None
        return self.mul(self.sub(f, g), _atom(("z",), _HALF, -_HALF))

    def _arctan2(self, forms, xs):
        """The angle of (x, y), when it is a multiple of pi/60 (proved:
        y*cos(t) = x*sin(t), and the value is near t)."""
        y, x = (self.bounds(e, 64) for e in xs)
        if x is None or y is None:
            return None
        t = math.atan2(float(y[0][0]), float(x[0][0])) / math.pi
        q = Fraction(round(60 * t), 60)
        if abs(t - q) > 1e-9:
            return None
        s, c = self.read(_sin_pi(q))[0], self.read(_sin_pi(q + _HALF))[0]
        d = self.sub(self.mul(forms[0], c), self.mul(forms[1], s))
        return _atom(("pi",), 1, q) if q and q > -1 and not d[0] else None

    def _binomial(self, forms, xs):
        n, k = _rational(forms[0]), _rational(forms[1])
        if n is None or k is None or k.denominator != 1 or not 0 <= k <= 200 or n.numerator.bit_length() > 200:
            return None
        r = Fraction(1)
        for i in range(int(k)):
            r = r * (n - i) / (i + 1)
        return _const(r)

    def within(self, name, e):
        """Whether e is real, where the real inverse function is defined."""
        c = _py_number(e._s)
        if not isinstance(c, (int, Fraction)):
            c = self.bounds(e, 64)
            if c is None:
                return False
            c = (c[0][0] + c[1][0]) / 2 if c[1][0] - c[0][0] < Fraction(1, 1 << 42) else c[0][0]
            if name.startswith("arct") or name == "arcsinh":
                return name != "arctanh" or abs(c) < 1 - Fraction(1, 1 << 40)
            return c > 1 + Fraction(1, 1 << 40) if name == "arccosh" else abs(c) < 1 - Fraction(1, 1 << 40)
        if name in ("arctan", "arcsinh"):
            return True
        return abs(c) < 1 if name == "arctanh" else c >= 1 if name == "arccosh" else abs(c) <= 1

    def inverse(self, name, u, e):
        """An inverse function by its logarithm."""
        if not self.within(name, e):
            return None
        i = _atom(("z",), _HALF)
        if name == "arcsinh":
            return self.log(self.add(u, self.power(self.add(self.mul(u, u), _ONE_FORM), _HALF)))
        if name == "arccosh":
            a, b = self.sub(u, _ONE_FORM), self.add(u, _ONE_FORM)
            return self.log(self.add(u, self.mul(self.power(a, _HALF), self.power(b, _HALF))))
        if name in ("arctanh", "arctan"):
            v = u if name == "arctanh" else self.mul(i, u)
            r = self.scale(self.sub(self.log(self.add(_ONE_FORM, v)), self.log(self.sub(_ONE_FORM, v))), _HALF)
            return r if name == "arctanh" else self.scale(self.mul(i, r), Fraction(-1))
        w = self.add(self.mul(i, u), self.power(self.sub(_ONE_FORM, self.mul(u, u)), _HALF))
        r = self.scale(self.mul(i, self.log(w)), Fraction(-1))   # arcsin
        return r if name == "arcsin" else self.sub(_atom(("pi",), 1, _HALF), r)

    def sine_cosine(self, f, e, hyperbolic):
        """(sin, cos) or (sinh, cosh) of a constant."""
        tag = e._op()[0]
        h = "h" if hyperbolic else ""
        if tag in ("fun:arcsin" + h, "fun:arccos" + h, "fun:arctan" + h):
            u, x = self.read(e.operands()[0])
            real = self.within(tag[4:], x)

            def root(sign, c=_ONE_FORM):   # sqrt(c + sign*u^2)
                return self.power(self.add(c, self.scale(self.mul(u, u), Fraction(sign))), _HALF)

            if real and tag in ("fun:arctan", "fun:arctanh"):
                r = self.invert(root(-1 if hyperbolic else 1))
                return self.mul(u, r), r
            if real:
                if tag == "fun:arccosh":
                    return root(1, _const(-1)), u
                r = root(1 if hyperbolic else -1)
                return (u, r) if tag.startswith("fun:arcsin") else (r, u)
        if hyperbolic:
            a = self.exp(f)
            b = self.invert(a)
            return self.scale(self.sub(a, b), _HALF), self.scale(self.add(a, b), _HALF)
        a = self.exp(self.mul(_atom(("z",), _HALF), f))
        b = self.invert(a)
        return self.mul(self.sub(a, b), _atom(("z",), _HALF, -_HALF)), self.scale(self.add(a, b), _HALF)

    def trigonometric(self, name, f, e):
        hyperbolic = name.endswith("h")
        name = name.rstrip("h") if hyperbolic else name
        i = _atom(("z",), _HALF)
        if name in ("tan", "cot") and e._op()[0] in ("fun:arctan", "fun:arctanh"):
            if e._op()[0].endswith("h") == hyperbolic:
                u = self.read(e.operands()[0])[0]
                return u if name == "tan" else self.invert(u)
        if e._op()[0] == "fun:arc" + name + ("h" if hyperbolic else ""):
            return self.read(e.operands()[0])[0]
        s, c = self.sine_cosine(f, e, hyperbolic)
        if name in ("sin", "cos"):
            return s if name == "sin" else c
        if name in ("sec", "csc"):
            return self.invert(c if name == "sec" else s)
        return self.mul(s, self.invert(c)) if name == "tan" else self.mul(c, self.invert(s))


def _jumps(f, v, x):
    """Whether f (floor, ceil or the sign) of the double v of the constant x
    changes within the error of v, or that error has no bound here."""
    try:
        w, d, _ = _with_error(x, {})
        d += abs(v - w.real)
        return not math.isfinite(d) or f(v - d) != f(v) or f(v + d) != f(v)
    except _ERRORS:
        return True


# Errors of one evaluation, in units of 2^-53 of its value (of at least 1 for
# a special function, which has zeros).  The largest in 18,720 values against
# 60 digits were 43, for arctanh near 1, and 178, for gamma of complex numbers.
_UNIT, _UNITS, _SPECIAL_UNITS = 2.0 ** -53, 256, 4096
# What an operation can lose besides, when its value or its error underflows.
_LEAST = 2.0 ** -1022


def _with_error(e, memo):
    """(z, a, b): the constant e in double arithmetic, operation by
    operation, and bounds of the errors of its real and imaginary parts.  An
    error goes through a function as the change of its double between the ends
    of the argument's error."""
    if e._s in memo:
        return memo[e._s]
    tag, ops = e._op()[0], e.operands()
    parts = [_with_error(o, memo) for o in ops]
    if not ops:
        z = complex(e)
        q = _py_number(e._s)
        exact = isinstance(q, (int, Fraction)) and Fraction(z.real) == q
        real = q is None or isinstance(q, (int, Fraction, float))
        r = z, 0.0 if exact else _UNIT * abs(z.real) + _LEAST, 0.0 if real and not z.imag else _UNIT * abs(z.imag) + _LEAST
        if q is None and e._s[:1] == "z":
            # (1 + I/10^10: each part by itself)
            r = z, *(0.0 if Fraction(t) == _py_number(p._s) else _UNIT * abs(t) + _LEAST for t, p in ((z.real, e.real()), (z.imag, e.imag())))
    elif tag == "add":
        z = sum(p[0] for p in parts)
        u = len(parts) * _UNIT
        r = (z, sum(p[1] + u * abs(p[0].real) for p in parts), sum(p[2] + u * abs(p[0].imag) for p in parts))
    elif tag == "mul":
        r = parts[0]
        for p in parts[1:]:
            r = _times_with_error(r, p)
    else:
        def value(zs):
            return complex(_build(e, tag, [_expr(z.real if z.imag == 0 else z) for z in zs]))

        zs = [p[0] for p in parts]
        v, a, b = value(zs), 0.0, 0.0
        for i, (z, da, db) in enumerate(parts):
            steps = [t for t in (max(da, 2 * math.ulp(z.real)) if da else 0, 1j * max(db, 2 * math.ulp(z.imag)) if db else 0) if t]
            ends = [value(zs[:i] + [z + t] + zs[i + 1:]) - v for s in steps for t in (s, -s)]
            if steps and tag not in _STEPS:
                _check_ends(tag, parts, i, v, ends)
            a += 2 * max((abs(t.real) for t in ends), default=0.0)
            b += 2 * max((abs(t.imag) for t in ends), default=0.0)
        if tag not in ("fun:floor", "fun:ceil", "fun:sgn", "fun:sign", "fun:heaviside"):
            basic = tag == "pow" or tag[4:] in _TRIGONOMETRIC or tag[4:] in _INVERSE or tag[4:] in _BASIC
            d = _UNIT * (_UNITS * abs(v) if basic else _SPECIAL_UNITS * max(1, abs(v))) + _LEAST
            a += d
            if v.imag or b or any(p[2] or p[0].imag for p in parts):
                b += d
        r = v, a, b
    memo[e._s] = r
    return r


_BASIC = frozenset(("log", "exp", "sqrt", "abs", "max", "min", "conjugate", "real_part", "imag_part", "arg", "arctan2"))


# (monotone or without a slope above 1: the ends bound the change, over any error)
_STEPS = frozenset("fun:" + t for t in ("floor", "ceil", "sgn", "sign", "heaviside", "abs", "max", "min", "conjugate", "real_part", "imag_part"))
# (no period and no pole for a positive argument)
_GROWING = frozenset("fun:" + t for t in ("log_gamma", "psi"))


def _check_ends(tag, parts, i, v, ends):
    """Refuse (ArithmeticError) where the values of a function at the ends of
    the error of its i-th operand don't bound its change between them: a
    period or a pole can lie there.  sin(10^20*Ei(2)) can be any number, and
    its double at both ends near its double in the middle."""
    z, da, db = parts[i]
    d = da + db
    if tag == "pow":
        # (z^w = e^(w*log(z)): the error of the phase)
        (b, _, be), (w, _, we) = parts
        turns = b.imag or w.imag or be or we or b.real <= 0
        phase = d * (abs(w / b) if i == 0 else abs(cmath.log(b))) if turns else 0.0
        if not (b.imag or w.imag or be or we) and i == 0 and w.real == math.floor(w.real) and abs(w.real) < 2.0 ** 53:
            phase = 0.0
    elif tag == "fun:exp":
        phase = db
    elif tag[4:] in _INVERSE or tag in ("fun:log", "fun:sqrt", "fun:erf", "fun:erfc", "fun:arg", "fun:arctan2") or tag in _GROWING and z.real > 0:
        phase = 0.0
    else:
        phase = d
    if not phase <= 0.5:
        raise ArithmeticError("the argument's error is too large")
    # (close to linear between the ends: not so around a pole, a logarithm's 0 or a branch cut)
    for a, b in zip(ends[::2], ends[1::2]):
        if not abs(a + b) <= max(abs(a - b) / 4, 2.0 ** -20 * abs(v)):
            raise ArithmeticError("the argument's error is too large")


def _times_with_error(x, y):
    (p, a, b), (q, c, d) = x, y
    pr, pi, qr, qi = abs(p.real), abs(p.imag), abs(q.real), abs(q.imag)
    u = 4 * _UNIT
    return (p * q, pr * c + qr * a + a * c + pi * d + qi * b + b * d + u * (pr * qr + pi * qi) + _LEAST,
            pr * d + qi * a + a * d + pi * c + qr * b + b * c + u * (pr * qi + pi * qr) + (_LEAST if pi or qi or b or d else 0.0))


def _signum(v):
    return (v > 0) - (v < 0)


def _sign_by_factors(x):
    """The sign of a real constant x from the doubles of its factors, or None
    where the error of one of them could change it: Ei(2)/10^400 is positive,
    and its double 0."""
    v, (tag, ops) = _py_number(x._s), (x._op()[0], x.operands())
    if isinstance(v, (int, Fraction)):
        return _signum(v)
    if tag == "mul":
        r = 1
        for o in ops:
            s = _sign_by_factors(o)
            if s is None:
                return None
            r *= s
        return r
    if tag == "pow":
        s, n = _sign_by_factors(ops[0]), _py_number(ops[1]._s)
        if s and isinstance(n, int):
            return s if n % 2 else 1
        return 1 if s == 1 and isinstance(n, Fraction) else None
    v = float(x)
    return _signum(v) if math.isfinite(v) and not _jumps(_signum, v, x) else None


class _DoubleReader(_Reader):
    """A reader that takes an undecided floor, ceil or sgn of a real constant
    from its double, as int(float(x)) did.  near_jump: the rounding error of
    one of these doubles could change what was taken from it."""

    near_jump = False

    def read(self, e):
        try:
            return super().read(e)
        except _Stop:
            # (the work went into the argument: decide it by itself)
            name = e._op()[0][4:]
            if name not in ("floor", "ceil", "sgn", "sign"):
                raise
            self.work, x = 0, e.operands()[0]
            n = _whole(x, name) if name in ("floor", "ceil") else None
            f = {"floor": math.floor, "ceil": math.ceil}.get(name, _signum)
            form = _const(n) if n is not None else self.by_double(None, x, f)
            if form is None:
                raise
            c = _rational(form)
            r = self.memo[e._s] = form, Expression(_rat_s(c.numerator))
            return r

    def by_double(self, r, x, f):
        if r is not None:
            return r
        try:
            v = float(x)
            if math.isfinite(v) and not _jumps(f, v, x):
                return _const(f(v))
            try:
                s = _sign_by_factors(x)
            except _ERRORS:
                s = None
            if s is not None and f is _signum:
                return _const(s)
            self.near_jump |= s is None
            if not math.isfinite(v):
                return None
            if s is not None and not _jumps(lambda t: abs(t) < 0.5, v, x) and abs(v) < 0.5:
                return _const(f(s / 2))
            self.near_jump = True
            return _const(f(v))
        except _ERRORS:
            # (not real by its double: nothing is taken from it)
            self.near_jump = True
            return None

    def _floor(self, forms, xs):
        return self.by_double(super()._floor(forms, xs), xs[0], math.floor)

    def _ceil(self, forms, xs):
        return self.by_double(super()._ceil(forms, xs), xs[0], math.ceil)

    def _sgn(self, forms, xs):
        return self.by_double(super()._sgn(forms, xs), xs[0], _signum)

    _sign = _sgn


_FUNCTIONS = frozenset(("log", "exp", "sqrt", "floor", "ceil", "abs", "sgn", "sign", "heaviside", "max", "min", "conjugate",
                        "real_part", "imag_part", "factorial", "gamma", "binomial", "beta", "log_gamma", "erf", "erfc", "arg", "arctan2"))
_TRIGONOMETRIC = frozenset(t + h for t in ("sin", "cos", "tan", "cot", "sec", "csc") for h in ("", "h"))
_INVERSE = frozenset("arc" + t + h for t in ("sin", "cos", "tan") for h in ("", "h"))


_SATURATING = ("P{ce}", "F4:tanh1", "F4:coth1", "F4:sech1", "F4:csch1", "F4:cosh1", "F4:sinh1", "F3:erf1", "F4:erfc1", "F4:zeta1")
_HUGE = 40000


def _end(end, upper):
    # A dyadic end of an enclosure; one nearer 0 than 2^-_HUGE is moved out.
    m, k = end
    if not m:
        return Fraction(0), False
    if k + abs(m).bit_length() < -_HUGE:
        if upper == (m > 0):
            return Fraction(1 if m > 0 else -1, 1 << _HUGE), True
        return Fraction(0), True
    return Fraction(m) * Fraction(2) ** k, False


def _power_of_half(u):
    # at least 2^-u, for u > 0
    return Fraction(1, 1 << min(math.floor(u), _HUGE))


def _negated(b):
    return (-b[1][0], b[1][1]), (-b[0][0], b[0][1])


def _add_bounds(a, b):
    return tuple((x + y, p or q) for (x, p), (y, q) in zip(a, b))


def _mul_bounds(a, b):
    ends = [(x * y, p and (y != 0 or q) or q and (x != 0 or p)) for x, p in a for y, q in b]
    lo, hi = min(t[0] for t in ends), max(t[0] for t in ends)
    return (lo, all(t[1] for t in ends if t[0] == lo)), (hi, all(t[1] for t in ends if t[0] == hi))


def _inverse_bounds(b):
    (lo, p), (hi, q) = b
    if not (lo > 0 or hi < 0):
        return None
    return (1 / hi, q), (1 / lo, p)


def _floor_of(b):
    (lo, _), (hi, is_open) = b
    n = math.floor(lo)
    return n if hi < n + 1 or hi == n + 1 and is_open else None


def _ceil_of(b):
    n = _floor_of(_negated(b))
    return None if n is None else -n


_PI = tuple(Fraction(3141592653589793238462643383279502884197 + i, 10 ** 39) for i in (0, 1))


def _turns(turn, angle):
    """The integer t with turn*pi + angle - 2*pi*t in (-pi, pi]."""
    if not angle:
        return math.ceil((turn - 1) / 2)
    if angle.numerator.bit_length() + angle.denominator.bit_length() > 60:
        raise _Stop("work")
    # (angle/pi is irrational; these bounds of pi decide unless t is a boundary)
    ends = {math.ceil((turn + angle / p - 1) / 2) for p in _PI}
    if len(ends) != 1:
        raise _Stop("work")
    return ends.pop()


def _sin_pi(q):
    # sin(q*pi), as the symbolic ring writes it: with radicals where it can
    from sage_all import pi, sin
    return _expr(sin(Expression(_rat_s(q.numerator, q.denominator)) * pi))


def _build(e, tag, xs):
    """e with the operands xs."""
    if tag == "add":
        return sum(xs[1:], xs[0])
    if tag == "mul":
        r = xs[0]
        for v in xs[1:]:
            r = r * v
        return r
    if tag == "pow":
        return xs[0] ** xs[1]
    return _expr(e.operator()(*xs))


_REAL_ON_REALS = frozenset(("sin", "cos", "tan", "cot", "sec", "csc", "sinh", "cosh", "tanh", "coth", "sech", "csch",
                            "arctan", "arccot", "arcsinh", "arccsch", "erf", "erfc", "floor", "ceil", "max", "min",
                            "gamma", "factorial", "zeta", "sgn", "sign", "heaviside", "arctan2"))
_ZERO, _ONE_E = Expression("n0/1;"), Expression("n1/1;")


def _is_zero_s(e):
    return e._s == "n0/1;"


def _split(e, reader):
    reader.spend(20)
    tag = e._op()[0]
    if tag == "rational":
        return e, _ZERO
    if tag == "complex":
        re, im = (Fraction(t) for t in e._s[1:].split(";")[:2])
        return tuple(Expression(_rat_s(*c.as_integer_ratio())) for c in (re, im))
    ops = e.operands()
    if not ops:
        return (e, _ZERO) if tag == "constant" else None
    if tag in ("fun:abs", "fun:real_part", "fun:imag_part", "fun:arg"):
        return e, _ZERO
    parts = [_split(v, reader) for v in ops]
    if any(p is None for p in parts):
        return None
    real = all(_is_zero_s(p[1]) for p in parts)
    if tag == "add":
        return (e, _ZERO) if real else (sum((p[0] for p in parts), _ZERO), sum((p[1] for p in parts), _ZERO))
    if tag == "mul":
        if real:
            return e, _ZERO
        r = _ONE_E, _ZERO
        for p in parts:
            r = _times(r, p)
        return r
    if tag == "pow":
        return _split_power(e, parts[0], parts[1], reader)
    name = tag[4:]
    if name == "conjugate":
        return parts[0][0], -parts[0][1]
    if real and name in _REAL_ON_REALS:
        return e, _ZERO
    if len(parts) != 1:
        return None
    a, b = parts[0]
    if name == "exp":
        return _polar(a, b)
    if name == "sqrt":
        return _split_power(e, parts[0], (_ONE_E / 2, _ZERO), reader)
    if name == "log":
        if real and reader.sign(a) == 1:
            return e, _ZERO
        t = _angle(a, b, reader)
        return None if t is None else (_modulus(a, b, reader).log(), t)
    if real and name in ("arcsin", "arccos", "arccosh", "arctanh") and reader.within(name, a):
        return e, _ZERO
    if real or name not in _TRIGONOMETRIC:
        return None
    return _split_trigonometric(name, a, b)


def _times(p, q):
    (a, b), (c, d) = p, q
    if _is_zero_s(b) and _is_zero_s(d):
        return a * c, _ZERO
    return a * c - b * d, a * d + b * c


def _polar(a, b):
    # e^(a + b*I)
    r = a.exp()
    return (r, _ZERO) if _is_zero_s(b) else (r * _fun("cos", b), r * _fun("sin", b))


def _fun(name, *xs):
    return Expression(_call("fun", name, *[x._s for x in xs])[0])


def _modulus(a, b, reader):
    if _is_zero_s(b):
        return a if reader.sign(a) == 1 else -a
    if _is_zero_s(a):
        return b if reader.sign(b) == 1 else -b
    return (a * a + b * b).sqrt()


def _angle(a, b, reader):
    """The argument of a + b*I in (-pi, pi], or None when a sign is not known."""
    pi = Expression("cp")
    s = 0 if _is_zero_s(b) else reader.sign(b)
    t = 0 if _is_zero_s(a) else reader.sign(a)
    if s is None or t is None or s == t == 0:
        return None
    if s == 0:
        return _ZERO if t > 0 else pi
    if t == 0:
        return s * pi / 2
    r = _fun("arctan", b / a)
    return r if t > 0 else r + s * pi


def _split_power(e, base, exponent, reader):
    (a, b), (c, d) = base, exponent
    n = _py_number(c._s) if _is_zero_s(d) else None
    if isinstance(n, (int, Fraction)) and Fraction(n).denominator == 1:
        n = int(n)
        if _is_zero_s(b):
            return e, _ZERO
        if abs(n) > 64:
            return None
        re = im = _ZERO
        for k in range(abs(n) + 1):
            t = math.comb(abs(n), k) * a ** (abs(n) - k) * b ** k * (-1) ** (k // 2)
            if k & 1:
                im = im + t
            else:
                re = re + t
        if n < 0:
            m = (a * a + b * b) ** abs(n)
            re, im = re / m, -im / m
        return re, im
    if _is_zero_s(b) and reader.sign(a) == 1:
        if _is_zero_s(d):
            return e, _ZERO
        t = d * a.log()
        r = a ** c
        return r * _fun("cos", t), r * _fun("sin", t)
    t = _angle(a, b, reader)
    if t is None:
        return None
    m = _modulus(a, b, reader)
    if _is_zero_s(d):
        r, t = m ** c, c * t
        return r * _fun("cos", t), r * _fun("sin", t)
    return _polar(c * m.log() - d * t, c * t + d * m.log())


def _split_trigonometric(name, a, b):
    if name.endswith("h"):
        # (sinh(z) = -I*sin(I*z), cosh(z) = cos(I*z), and so the others)
        p, q = _split_trigonometric(name[:-1], -b, a)
        if name in ("cosh", "sech"):
            return p, q
        return (q, -p) if name in ("sinh", "tanh") else (-q, p)
    if name in ("sin", "csc"):
        re, im = _fun("sin", a) * _fun("cosh", b), _fun("cos", a) * _fun("sinh", b)
    elif name in ("cos", "sec"):
        re, im = _fun("cos", a) * _fun("cosh", b), -_fun("sin", a) * _fun("sinh", b)
    else:
        s, t = _fun("sin", 2 * a), _fun("sinh", 2 * b)
        m = _fun("cosh", 2 * b) + _fun("cos", 2 * a) if name == "tan" else _fun("cosh", 2 * b) - _fun("cos", 2 * a)
        return s / m, (t if name == "tan" else -t) / m
    if name in ("sin", "cos"):
        return re, im
    m = re * re + im * im
    return re / m, -im / m


def _parts(v):
    """The exact parts of a multiprecision number, or None."""
    if v is None:
        return None
    if type(v).__name__ == "ComplexNumberMP":
        parts = v.real(), v.imag()
    else:
        parts = (v,)
    r = []
    for p in parts:
        if p != 0 and not -_EVAL_BITS * 4 < p.abs().log2().floor() < _EVAL_BITS * 4:
            return None
        q = p.exact_rational()
        r.append(Fraction(int(q.numerator()), int(q.denominator())))
    return r[0], r[1] if len(r) > 1 else Fraction(0)


def _log_ratio(x):
    """(c, a, b) when x is c*log(a)/log(b) with c, a, b rational, else None."""
    if x._op()[0] != "mul" or x._s.count("F3:log") != 2:
        return None
    c, a, b = Fraction(1), None, None

    def rational(v):
        v = _py_number(v._s)
        return Fraction(v) if isinstance(v, (int, Fraction)) else None

    for f in x.operands():
        tag = f._op()[0]
        if tag == "fun:log" and a is None:
            a = rational(f.operands()[0])
            if a is None or a <= 0:
                return None
        elif tag == "pow" and b is None:
            g, k = f.operands()
            if k._s != "n-1/1;" or g._op()[0] != "fun:log":
                return None
            b = rational(g.operands()[0])
            if b is None or b <= 0 or b == 1:
                return None
        else:
            v = rational(f)
            if v is None:
                return None
            c *= v
    return None if a is None or b is None else (c, a, b)


def _log_ratio_integer(c, a, b):
    # c*log(a)/log(b) = n means a^p = b^(n*q) for c = p/q.  The positive
    # rationals with one multiplicative root r are a = r^i, b = r^j; the
    # ratio is rational exactly then, and i/j follows from the bit lengths'
    # estimate, confirmed by the exact powers.

    def log2(v):
        # (a double, also beyond their range, or a fraction for a v next to 1)
        def lg(m):
            k = max(m.bit_length() - 64, 0)
            return math.log2(m >> k) + k
        n, d = v.numerator, v.denominator
        if abs(v - 1) < Fraction(1, 1 << 60):
            return (v - 1) * Fraction(1 / math.log(2))
        if abs(n.bit_length() - d.bit_length()) < 2:
            return math.log1p(float((v - 1))) / math.log(2)
        return lg(n) - lg(d)

    def bits(v):
        return max(v.numerator.bit_length(), v.denominator.bit_length())

    if a == 1 or c == 0:
        return 0
    t = Fraction(log2(a)) / Fraction(log2(b))
    if not abs(t) <= 2.0 ** 40:
        return None
    # i/j in lowest terms: j is at most the bits of b (b = r^j, r != 1)
    q = t.limit_denominator(bits(b))
    i, j = q.numerator, q.denominator
    if j * bits(a) > _POWER_BITS or abs(i) * bits(b) > _POWER_BITS + 2 * j * bits(a):
        return None
    if a ** j != b ** i:
        return None
    n = c * q
    return n.numerator if n.denominator == 1 else None
