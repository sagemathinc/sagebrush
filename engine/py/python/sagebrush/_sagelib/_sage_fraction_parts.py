"""Numerator and denominator of an expression of SR, loaded when a quotient is first taken apart.

_fraction_parts(e) is (n, d) with e = n/d: one denominator for a sum, in lowest terms; _Images tells by the images of
polynomials modulo a prime which of them can have a factor in common.
"""

import math as _m
import re as _re
from fractions import Fraction as _Fraction

from _sage_expr import (Expression, _FLOAT_TOKEN, _call, _expr, _negative_multiple, _one, _py_number, _sym_s,
                        _whole_floats)


# (a prime p below 2^26: the products of two numbers below it are exact in doubles too)
_IMAGE_PRIME = 67108859


class _Images:
    """Which polynomials may have a factor in common: their images modulo p, with a random number for each variable but
    one, tell that most have none, which their greatest common divisor takes long to tell.  Everything that isn't a
    sum, a product, a power or a rational number counts as a variable of its own, sin(x), x^y, sqrt(2) and I too."""

    def __init__(self):
        import random
        self._random, self._at, self._made = random.Random(1), {}, {}

    def kernels(self, s):
        """The variables of the polynomial s."""
        key = "", s
        if key not in self._made:
            op = _call("operator", s)
            if s[:1] == "n":
                r = frozenset()
            elif s[:1] == "z":
                r = frozenset(("I",))
            elif op[0] in ("add", "mul"):
                r = frozenset().union(*[self.kernels(t) for t in op[1:]])
            elif op[0] == "pow" and _re.match(r"n\d+/1;$", op[2]):
                r = self.kernels(op[1])
            else:
                r = frozenset((s,))
            self._made[key] = r
        return self._made[key]

    def _value(self, v, k):
        if v == k:
            return [0, 1]
        if k not in self._at:
            self._at[k] = self._random.randrange(1, _IMAGE_PRIME)
        return [self._at[k]]

    def of(self, s, v):
        """The image of s as the list of its coefficients in v."""
        key = v, s
        if key not in self._made:
            P, op = _IMAGE_PRIME, _call("operator", s)
            if s[:1] in "nz":
                qs = [_Fraction(q) for q in _re.findall(r"-?\d+/\d+", s)]
                r = [q.numerator * pow(q.denominator, -1, P) % P for q in qs]
                r = r[:1] if s[:1] == "n" else self.plus(r[:1], self.times(r[1:], self._value(v, "I")))
            elif op[0] == "add":
                r = []
                for t in op[1:]:
                    r = self.plus(r, self.of(t, v))
            elif op[0] == "mul":
                r = [1]
                for t in op[1:]:
                    r = self.times(r, self.of(t, v))
            elif op[0] == "pow" and _re.match(r"n\d+/1;$", op[2]):
                r = self.power(self.of(op[1], v), int(_py_number(op[2])))
            else:
                r = self._value(v, s)
            self._made[key] = r
        return self._made[key]

    def plus(self, a, b):
        if len(a) < len(b):
            a, b = b, a
        r = [(x + y) % _IMAGE_PRIME for x, y in zip(a, b)] + a[len(b):]
        while r and not r[-1]:
            r.pop()
        return r

    def times(self, a, b):
        if not a or not b:
            return []
        if len(a) + len(b) > 5000:
            raise OverflowError
        r = [0] * (len(a) + len(b) - 1)
        for i, x in enumerate(a):
            if x:
                for j, y in enumerate(b):
                    r[i + j] = (r[i + j] + x * y) % _IMAGE_PRIME
        while r and not r[-1]:
            r.pop()
        return r

    def power(self, a, k):
        if len(a) == 1:
            return [pow(a[0], k, _IMAGE_PRIME)]
        if k * len(a) > 5000:
            raise OverflowError
        r = [1]
        for _ in range(k):
            r = self.times(r, a)
        return r

    def share(self, f, image):
        """Whether f and the polynomial whose image in v is image(v) may have a common factor."""
        P = _IMAGE_PRIME
        try:
            for v in sorted(self.kernels(f)):
                a, b = self.of(f, v), image(v)
                while b:
                    # (a mod b)
                    a, c = list(a), pow(b[-1], -1, P)
                    while len(a) >= len(b):
                        q, k = a[-1] * c % P, len(a) - len(b)
                        if q:
                            for i, y in enumerate(b):
                                a[k + i] = (a[k + i] - q * y) % P
                        a.pop()
                    while a and not a[-1]:
                        a.pop()
                    a, b = b, a
                if len(a) > 1:
                    return True
        except (OverflowError, ValueError):
            return True
        return False


# (terms of a numerator that are multiplied out, and characters of a polynomial that a common factor is looked for in)
_MAX_NUMERATOR, _MAX_COMMON = 30000, 60000


def _fraction_parts(e, top=True):
    """(n, d) with e = n/d: the terms of a sum over one denominator, and no fractions among the coefficients of n and
    d, factor by factor; what isn't a sum, a product or an integer power counts as one symbol, I too.  With top=False,
    n is None where d is known without it."""
    one = _expr(1)
    images = _Images()

    def product(fs):
        out = one
        for f in fs:
            out = out * f
        # (2*(x + 1) is written 2*x + 2, as Sage's)
        ops = out.operands() if out._s[:1] == "M" else ()
        if len(ops) == 2 and any(_py_number(t._s) is not None for t in ops) and any(t._s[:1] == "A" for t in ops):
            return out.expand()
        return out

    def ratio(a, b):
        # (a, b) without the common factor of their numbers
        p, q = (abs(int(_Fraction(_leading(t)))) for t in (a, b))
        g = _m.gcd(p, q)
        return (a, b) if g in (0, 1) else (divided(a, g), divided(b, g))

    def divided(a, g):
        # a/g for a g that divides the numbers of a, which are taken out of its factors: -3*(4*x + 3)*(2*x - 1)
        number, out = _expr(_Fraction(1, g)), []
        for t in a.operands() if a._s[:1] == "M" else [a]:
            op = t._op()
            u, k = (Expression(op[1]), int(_py_number(op[2]))) if op[0] == "pow" and _re.match(r"n\d+/1;$", op[2]) else (t, 1)
            h = int(_leading(u)) if u._s[:1] == "A" else 1
            if t._s[:1] in "nz":
                number = number * t
            elif h > 1:
                number = number * _expr(h ** k)
                out.append((u * _expr(_Fraction(1, h))).expand() ** k)
            else:
                out.append(t)
        return product(out + [number])

    def primitive(f):
        # (g, h) with f = g*h for an integer g: no common factor in the numbers of h, and the first of them positive
        g = int(_leading(f))
        if f._s[:1] == "A" and _re.match(r"\s*-(?!I\b)", str(f)):
            g = -g  # (1 - x is -1 times x - 1)
        return (1, f) if g in (0, 1) else (g, (f * _expr(_Fraction(1, g))).expand())

    def factors(d):
        # (the integer c, {f: k}) with d = c times the product of the f^k
        c, fs = 1, {}
        for f in d.operands() if d._s[:1] == "M" else [d]:
            k, op = 1, f._op()
            if op[0] == "pow" and _re.match(r"n\d+/1;$", op[2]):
                f, k = Expression(op[1]), int(_py_number(op[2]))
            g, f = primitive(f)
            c *= g ** k
            if f._s != one._s:
                fs[f._s] = fs.get(f._s, 0) + k
        return c, fs

    def joined(parts, times, plus):
        # the sum of the fractions (n, {f: k}), two at a time: n over the product of the f^k
        while len(parts) > 1:
            two = zip(parts[0::2], parts[1::2])
            rest = parts[len(parts) - 1:] if len(parts) % 2 else []
            parts = []
            for (n, a), (m, b) in two:
                fs = dict(a)
                for f, k in b.items():
                    fs[f] = max(k, fs.get(f, 0))
                n, m = (times(t, [(f, k - own.get(f, 0)) for f, k in fs.items() if k > own.get(f, 0)]) for t, own in ((n, a), (m, b)))
                parts.append((plus(n, m), fs))
            parts += rest
        return parts[0]

    def size(e):
        return len(e.operands()) if e._s[:1] == "A" else 1

    def multiplied(n, fs):
        out = one
        for f, k in fs:
            f = Expression(f)
            f, terms = f ** k, _m.comb(k + size(f) - 1, k)
            out = out * f if size(out) * terms > _MAX_NUMERATOR else (out * f.expand()).expand()
        return n * out if size(n) * size(out) > _MAX_NUMERATOR else (n * out).expand()

    def one_fraction(both, top):
        # the sum of the fractions n/d over one denominator, in lowest terms: what n has in common with the
        # denominator is looked for in one factor at a time, and only in those that may have something
        # (x + 1.0 is x + 1 where that is a denominator too)
        written = {_whole_floats(Expression(f))._s: f for _, d in both for f in factors(d)[1] if not _FLOAT_TOKEN.search(f)}
        known = []
        for n, d in both:
            c, fs = factors(d)
            out = {}
            for f, k in fs.items():
                f = written.get(_whole_floats(Expression(f))._s, f) if _FLOAT_TOKEN.search(f) else f
                out[f] = out.get(f, 0) + k
            known.append((n, c, out))
        c = _m.lcm(*[t[1] for t in known])
        whole = {}

        def image(v):
            if v not in whole:
                def times(n, fs):
                    for f, k in fs:
                        n = images.times(n, images.power(images.of(f, v), k))
                    return n
                parts = [(images.times(images.of(n._s, v), [c // own % _IMAGE_PRIME]), fs) for n, own, fs in known]
                whole[v] = joined(parts, times, images.plus)[0]
            return whole[v]

        fs = {}
        for _, _, own in known:
            for f, k in own.items():
                fs[f] = max(k, fs.get(f, 0))
        alone = {f for f in fs if not images.share(f, image)}
        if c == 1 and not top and len(alone) == len(fs):
            return None, denominator([], c, fs)
        n, _ = joined([((n * _expr(c // own)).expand(), fs) for n, own, fs in known], multiplied, lambda a, b: a + b)
        return lowest(n, c, fs, alone)

    def denominator(out, c, fs):
        # (the number last: 30*(x + 1) alone would become 30*x + 30)
        return product(out + [Expression(f) ** k for f, k in ordered(fs)] + [_expr(c)])

    def ordered(fs):
        return sorted(fs.items(), key=lambda t: len(t[0]))

    def over_symbols(s, table):
        # the polynomial s with a symbol for each of its variables
        op = _call("operator", s)
        if s[:1] == "n":
            return Expression(s)
        if s[:1] == "z":
            re, im = (Expression("n%s;" % q) for q in s[1:].split(";")[:2])
            return re + im * table.setdefault("z0/1;1/1;", Expression(_sym_s("_i")))
        if op[0] in ("add", "mul"):
            out = _expr(op[0] == "mul")
            for t in op[1:]:
                t = over_symbols(t, table)
                out = out + t if op[0] == "add" else out * t
            return out
        if op[0] == "pow" and _re.match(r"n\d+/1;$", op[2]):
            return over_symbols(op[1], table) ** Expression(op[2])
        return table.setdefault(s, Expression(_sym_s("_t%d" % len(table))))

    def weight(s):
        # the sum of the degrees of the polynomial s (of its images) in its variables
        return sum(max(len(images.of(s, v)) - 1, 0) for v in sorted(images.kernels(s)))

    def cancelled(t, f):
        # (p, q) with t/f = p/q and q of a smaller weight than f, or None if nothing cancels
        table = {}
        a, b = over_symbols(t._s, table), over_symbols(f._s, table)
        (g, h), (k, l) = primitive(a.expand()), primitive(b.expand())
        if h._s == l._s and k in (1, -1):
            return _expr(g * k), one
        r = (a / b).simplify_rational()
        if r._op()[0] == "add":
            r = _one("numerator", r._s) / _one("denominator", r._s)
        p, q = parts(r, False)
        back = [u for s, w in table.items() for u in (w._s, s)]
        p, q = (_one("subs", w._s, *back) if back else w for w in (p, q))
        try:
            return (p, q) if weight(q._s) < weight(f._s) else None
        except OverflowError:
            return None

    def lowest(n, c, fs, alone=()):
        # n over c times the product of the f^k, without what a factor of n and an f have in common; alone are the f
        # that have nothing in common with n
        if n._s == _expr(0)._s:
            return n, one
        if c < 0:
            n, c = product([n, _expr(-1)]), -c
        above = []
        for t in n.operands() if n._s[:1] == "M" else [n]:
            op = t._op()
            above.append([Expression(op[1]), int(_py_number(op[2]))] if op[0] == "pow" and _re.match(r"n\d+/1;$", op[2]) else [t, 1])
        # (this ends: each step takes a copy of an f away, and at most puts one of smaller weight in its place)
        below = [[Expression(f), k] for f, k in reversed(ordered(fs))]
        out = []
        while below:
            f, k = below.pop()
            for t in above if f._names() and f._s not in alone else ():
                while k and t[1] and t[0]._names() and len(t[0]._s) < _MAX_COMMON:
                    if t[0]._s == f._s or _FLOAT_TOKEN.search(t[0]._s + f._s) and _whole_floats(t[0])._s == _whole_floats(f)._s:
                        m = min(k, t[1])
                        t[1], k = t[1] - m, k - m
                        break
                    if _FLOAT_TOKEN.search(f._s) and (t[0] + f)._s in ("n0/1;", "f0;"):
                        r = _expr(-1), one  # ((x - 0.5)/(0.5 - x))
                    else:
                        r = cancelled(t[0], f) if images.share(f._s, lambda v: images.of(t[0]._s, v)) else None
                    if r is None:
                        break
                    p, q = r
                    m = min(k, t[1]) if q._s == one._s else 1
                    t[1], k = t[1] - m, k - m
                    if t[1]:
                        above.append([p, m])
                    else:
                        t[:] = p, m
                    if q._s != one._s:
                        below.append([q, 1])
            if k:
                out.append(f ** k)
        return ratio(product([t ** k for t, k in above if k]), denominator(out, c, {}))

    def parts(e, cancel=True, top=True):
        s = e._s
        if s[:1] in "nz":
            m = _m.lcm(*[int(q) for q in _re.findall(r"/(\d+);", s)])
            return (e, one) if m == 1 else (e * m, _expr(m))
        op = e._op()
        if op[0] == "mul":
            both = [parts(t) for t in e.operands()]
            n, d = product([n for n, _ in both]), product([d for _, d in both])
            return lowest(n, *factors(d)) if cancel and d._names() else ratio(n, d)
        if op[0] == "pow" and _re.match(r"n-?\d+/1;$", op[2]):
            k = _py_number(op[2])
            n, d = parts(Expression(op[1]))
            if k > 0:
                return n ** k, d ** k
            return lowest(d ** -k, *factors(n ** -k)) if cancel and n._names() else (d ** -k, n ** -k)
        if op[0] == "pow" and op[1] != "ce" and (op[2][:2] == "n-" or _negative_multiple(Expression(op[2]))):
            return one, Expression(op[1]) ** -Expression(op[2])
        if op[0] != "add":
            return e, one
        both = [parts(t) for t in e.operands()]
        if any(d._names() or _py_number(d._s) is None for _, d in both):
            return one_fraction(both, top)
        m = _m.lcm(*[int(_py_number(d._s)) for _, d in both])
        if m == 1 and all(n._s == t._s for (n, _), t in zip(both, e.operands())):
            return e, one
        out = _expr(0)
        for n, d in both:
            out = out + product([n, _expr(m // int(_py_number(d._s)))])
        return out, _expr(m)

    if not _re.search(r"n-|z|/(?!1;)", e._s):
        return e, one  # (no fraction in it, and nothing to a negative power)
    return parts(e, True, top)


def _leading(e):
    """The greatest integer that divides the coefficients of e, as a rational number, 1 if they aren't all integers."""
    if e._s[:1] == "M":
        r = 1
        for t in e.operands():
            r *= _leading(t)
        return r
    if e._s[:1] in "nz":
        qs = [_Fraction(q) for q in _re.findall(r"-?\d+/\d+", e._s)]
        return _m.gcd(*[q.numerator for q in qs]) if all(q.denominator == 1 for q in qs) else 1
    if e._s[:1] == "A":
        return _m.gcd(*[int(_leading(t)) for t in e.operands()])
    if e._s[:1] == "P":
        op = e._op()
        return _leading(Expression(op[1])) ** int(_py_number(op[2])) if _re.match(r"n\d+/1;$", op[2]) else 1
    return 1
