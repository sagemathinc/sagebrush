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
import math

from _sage_expr import Expression, _call, _expr, _log_form, _py_number, _rat_s

# Bounds: work units of one conversion, nodes and characters of the
# expression, bits of a power and of an evaluation.
_WORK, _NODES, _CHARS, _POWER_BITS, _EVAL_BITS = 100000, 3000, 4000, 1 << 24, 8192
_ONE = {(): Fraction(1)}
_HALF = Fraction(1, 2)
_ERRORS = (TypeError, ValueError, ArithmeticError, NotImplementedError, AttributeError, RecursionError)


class _Stop(Exception):
    """Out of work, or an inexact number: not decided here."""


def _exact_integer(x):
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
    r = _log_ratio(x)
    if r is not None:
        return _log_ratio_integer(*r)
    if len(x._s) > _CHARS:
        return None
    reader = _Reader()
    try:
        form, y = reader.read(x)
        c = _rational(form)
        if c is not None:
            if c.denominator != 1 or reader.doubt and _near_integer(x) != c:
                return None
            return c.numerator
        if _settled(form):
            return None
    except _Stop as e:
        if e.args[0] == "inexact":
            return None
        y = x
    except _ERRORS:
        y = x
    n = _near_integer(y)
    if n is None:
        return None
    d = y - Expression(_rat_s(n))
    z = _log_form(d)
    if z is None:
        from _sage_expr_more import _exact_sign
        s = _exact_sign(d)
        z = None if s is None else s == 0
    if z is None and _small(d):
        z = _call("is_zero", d._s)[0] == "1"
    return n if z else None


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


_ZERO_FORM = ({}, _ONE)
_ONE_FORM = (_ONE, _ONE)
_I = (((("z",), _HALF),))


def _const(c):
    return ({(): Fraction(c)}, _ONE) if c else _ZERO_FORM


def _atom(a, k=1, c=1):
    m, c = _mono({a: Fraction(k)}, Fraction(c))
    return {m: c}, _ONE


_POSITIVE = ("p", "e", "pi", "l", "lp")


def _is_positive(m):
    # (log(n) > 0 for n > 1, and log(pi) > 0)
    return all(a[0] in _POSITIVE or a[0] == "x" and _is_real(a[1]) for a, k in m)


def _is_real(m):
    return _is_positive(m)


class _Reader:
    def __init__(self):
        self.work = 0
        self.nodes = 0
        self.memo = {}
        self.forms = {}   # key: form, for the atoms "r" and "f"
        self.signs = {}
        self.doubt = False   # a denominator not proved to be nonzero was cancelled

    def spend(self, n):
        self.work += n
        if self.work > _WORK:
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
                self.spend(1 + len(m) + len(n) + (v.numerator.bit_length() + w.numerator.bit_length()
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
        if den is not _ONE and not _settled((den,)):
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
                if abs(q) * max(c.numerator.bit_length(), c.denominator.bit_length()) > 1 << 17:
                    raise _Stop("work")
                return _const(c ** q.numerator)
            if c == 0:
                if q < 0:
                    raise _Stop("a power of zero")
                return _ZERO_FORM
        if f[1] is _ONE and len(f[0]) == 1:
            (m, c), = f[0].items()
            if q.denominator == 1 and not any(a[0] == "r" for a, k in m):
                if abs(q) * max(c.numerator.bit_length(), c.denominator.bit_length()) > 1 << 17:
                    raise _Stop("work")
                t, c = _mono({a: k * q for a, k in m}, c ** q.numerator)
                return {t: c}, _ONE
            if _is_positive(m):
                d = {a: k * q for a, k in m}
                for n, sign in ((abs(c.numerator), 1), (c.denominator, -1)):
                    for p, k in _factor(n).items():
                        d[("p", p)] = d.get(("p", p), 0) + sign * k * q
                if c < 0:
                    d[("z",)] = q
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
            if _is_positive(rest):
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
                    if a[0] in ("z", "ei"):
                        k = -k
                    elif not _is_positive(((a, k),)):
                        return None
                    d[a] = k
                t, c = _mono(d, c)
                r[t] = r.get(t, 0) + c
            parts.append({t: c for t, c in r.items() if c})
        return self.quotient(*parts)

    # -- certified values

    def value(self, e, prec=64):
        """(real part, imaginary part) of e, each within a unit in its last
        place of prec bits, or None."""
        k = e._s, prec
        if k not in self.signs:
            self.spend(4000)
            try:
                from _sage_real import _certified_n
                self.signs[k] = _parts(_certified_n(e, prec))
            except _ERRORS:
                self.signs[k] = None
        return self.signs[k]

    def sign(self, e):
        v = self.value(e)
        return None if v is None or v[1] else (v[0] > 0) - (v[0] < 0)

    def floor(self, e):
        """The floor of a constant that is no integer, or None."""
        prec = 128
        while prec <= _EVAL_BITS:
            v = self.value(e, prec)
            if v is None or v[1]:
                return None
            v = v[0]
            size = max(v.numerator.bit_length() - v.denominator.bit_length(), 0) + 1
            if size + 32 <= prec and abs(v - round(v)) > Fraction(4 << size, 1 << prec):
                return math.floor(v)
            prec = max(2 * prec, size + 64)
        return None

    # -- expressions

    def read(self, e):
        """(form, e with its decided parts written as numbers)."""
        r = self.memo.get(e._s)
        if r is None:
            self.nodes += 1
            if self.nodes > _NODES:
                raise _Stop("work")
            form, y = self._read(e)
            c = _rational(form)
            if c is not None:
                form, y = _const(c), Expression(_rat_s(c.numerator, c.denominator))
            r = self.memo[e._s] = form, y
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
            if tag == "constant":
                return self.function(s), e
            raise _Stop("inexact")
        parts = [self.read(v) for v in ops]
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
        return (r if r is not None else self.function(name, *forms)), y

    def _log(self, forms, xs):
        r = self.log(forms[0])
        return r if len(forms) == 1 else self.mul(r, self.invert(self.log(forms[1])))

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
        c = self.floor(xs[0])
        return None if c is None else _const(c + 1)

    def _abs(self, forms, xs):
        f = forms[0]
        c = _rational(f)
        if c is not None:
            return _const(abs(c))
        s = self.sign(xs[0])
        if s:
            self.chosen = xs[0] if s > 0 else -xs[0]
            return self.scale(f, s)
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

    def _real_part(self, forms, xs):
        g = self.conjugate(forms[0])
        return None if g is None else self.scale(self.add(forms[0], g), _HALF)

    def _imag_part(self, forms, xs):
        g = self.conjugate(forms[0])
        return None if g is None else self.mul(self.sub(forms[0], g), _atom(("z",), _HALF, -_HALF))

    def _factorial(self, forms, xs):
        return self._gamma([self.add(forms[0], _ONE_FORM)], xs)

    def _gamma(self, forms, xs):
        c = _rational(forms[0]) if len(forms) == 1 else None
        if c is None or c.denominator > 2 or not abs(c) <= 1000 or c.denominator == 1 and c <= 0:
            return None
        if c.denominator == 1:
            return _const(math.factorial(int(c) - 1))
        r = Fraction(1)
        while c > 1:
            c -= 1
            r *= c
        while c < 0:
            r /= c
            c += 1
        return _atom(("pi",), _HALF, r)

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
            c = self.value(e)
            if c is None or c[1]:
                return False
            c = c[0]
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


_FUNCTIONS = frozenset(("log", "exp", "sqrt", "floor", "ceil", "abs", "sgn", "sign", "heaviside", "max", "min", "conjugate",
                        "real_part", "imag_part", "factorial", "gamma", "binomial"))
_TRIGONOMETRIC = frozenset(t + h for t in ("sin", "cos", "tan", "cot", "sec", "csc") for h in ("", "h"))
_INVERSE = frozenset("arc" + t + h for t in ("sin", "cos", "tan") for h in ("", "h"))


def _turns(turn, angle):
    """The integer t with turn*pi + angle - 2*pi*t in (-pi, pi]."""
    if not angle:
        return math.ceil((turn - 1) / 2)
    if angle.numerator.bit_length() + angle.denominator.bit_length() > 60:
        raise _Stop("work")
    # (angle/pi is irrational; these bounds of pi decide unless t is a boundary)
    low = Fraction(3141592653589793238462643383279502884197, 10 ** 39)
    ends = {math.ceil((turn + angle / p - 1) / 2) for p in (low, low + Fraction(1, 10 ** 39))}
    if len(ends) != 1:
        raise _Stop("work")
    return ends.pop()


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


def _near_integer(x):
    """The integer within 2^-20 of the constant x's numerical value, or None."""
    prec, tiny = 128, Fraction(1, 1 << 20)
    try:
        while True:
            v = _parts(x.n(prec))
            if v is None or abs(v[1]) > tiny:
                return None
            v = v[0]
            need = v.numerator.bit_length() - v.denominator.bit_length() + 64
            if need <= prec:
                break
            if need > _EVAL_BITS:
                return None
            prec = need
    except _ERRORS:
        # (an exact zero has no certified digits)
        try:
            v = float(x)
        except _ERRORS:
            return None
        if not math.isfinite(v) or abs(v) > 2.0 ** 40:
            return None
        v = Fraction(v)
    n = round(v)
    return n if abs(v - n) <= tiny else None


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
        # (a double, also beyond their range)
        def lg(m):
            k = max(m.bit_length() - 64, 0)
            return math.log2(m >> k) + k
        n, d = v.numerator, v.denominator
        if abs(n.bit_length() - d.bit_length()) < 2:
            return math.log1p(float((v - 1))) / math.log(2)
        return lg(n) - lg(d)

    def bits(v):
        return max(v.numerator.bit_length(), v.denominator.bit_length())

    if a == 1 or c == 0:
        return 0
    t = log2(a) / log2(b)
    if not abs(t) <= 2.0 ** 40:
        return None
    # i/j in lowest terms: j is at most the bits of b (b = r^j, r != 1)
    q = Fraction(t).limit_denominator(bits(b))
    i, j = q.numerator, q.denominator
    if j * bits(a) > _POWER_BITS or abs(i) * bits(b) > _POWER_BITS + 2 * j * bits(a):
        return None
    if a ** j != b ** i:
        return None
    n = c * q
    return n.numerator if n.denominator == 1 else None


