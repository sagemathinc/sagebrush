"""Helpers for a board question's `check` (web/board-format.md, "Teaching"):
each compares the reader's answer with the expected one and returns a
Verdict, right, wrong or can't decide, with a short reason a hint can show.

    close(answer, pi, rel=1e-9)
    same_set(answer, [1, 2, 3])
    same_sequence(answer, [1, 1, 2, 3, 5], ordered=True)
    same_group(answer, SymmetricGroup(3))
    symbolic_equal(answer, (x + 1)^2)        (Sage)

A Verdict as a check's value: the board's check runtime (lib/_sb_check.py)
calls its __sagebrush_verdict__, which gives True (right), the reason (wrong)
or {"undecided": reason} (not an attempt, no hint). v.verdict() gives True or
the reason and raises CannotDecide when it can't decide; bool(v) is True only
when right, and raises CannotDecide too: never a guess. The module imports
nothing of Sage until a helper that needs it is called.
What a helper can't handle (a type it doesn't know, a missing tolerance)
raises: the check then decides nothing.
"""

import itertools
import math
import sys
from fractions import Fraction

__all__ = ["Verdict", "CannotDecide", "close", "same_set", "same_multiset", "same_sequence",
           "same_group", "same_permutation", "symbolic_equal", "parse_number", "parse_list", "parse_expression"]

# the most items read from an answer or an expected collection
MAX_ITEMS = 100000
# items named in a reason
SHOWN = 3


class CannotDecide(Exception):
    """A check that can't decide: not an attempt, and the reason is shown.

    EXAMPLES::

        sage: from board_checks import *
        sage: str(CannotDecide("too hard"))
        'too hard'
    """


class Verdict:
    """What a helper decided: ok is True (right), False (wrong) or None
    (can't decide), with a short reason (Markdown).

    EXAMPLES::

        sage: from board_checks import *
        sage: v = same_set([1, 2], [2, 1]); v.ok, v.verdict(), bool(v)
        (True, True, True)
        sage: w = same_set([1], [1, 2]); w.ok, w.verdict()
        (False, 'it is missing $2$')
    """

    __slots__ = ("ok", "reason")

    def __init__(self, ok, reason=""):
        if ok not in (True, False, None):
            raise TypeError("a Verdict is True, False or None")
        self.ok = ok
        self.reason = str(reason)

    def verdict(self):
        """The check's value: True, the reason (wrong), or CannotDecide raised."""
        if self.ok is None:
            raise CannotDecide(self.reason or "the check could not decide")
        if self.ok:
            return True
        return self.reason or "not right"

    def __sagebrush_verdict__(self):
        """The board's check runtime's value: True, the reason, or
        {"undecided": reason}."""
        if self.ok is None:
            return {"undecided": self.reason or "the check could not decide"}
        return True if self.ok else (self.reason or "not right")

    def __bool__(self):
        if self.ok is None:
            raise CannotDecide(self.reason or "the check could not decide")
        return self.ok

    def __repr__(self):
        return "Verdict(%r, %r)" % (self.ok, self.reason)


def _right(reason=""):
    return Verdict(True, reason)


def _wrong(reason):
    return Verdict(False, reason)


def _items(xs, what):
    """xs as a list, at most MAX_ITEMS of them (an endless iterable refused);
    a string is read by parse_list."""
    if isinstance(xs, str):
        return parse_list(xs)
    if isinstance(xs, bytes):
        raise TypeError("%s: give a collection, not bytes" % what)
    try:
        it = iter(xs)
    except TypeError:
        raise TypeError("%s: %s is not a collection" % (what, type(xs).__name__))
    out = list(itertools.islice(it, MAX_ITEMS + 1))
    if len(out) > MAX_ITEMS:
        raise ValueError("%s: more than %d items" % (what, MAX_ITEMS))
    return out


def _tex(v):
    """v for a reason, as math: its LaTeX if it has one, else str."""
    f = getattr(v, "_latex_", None)
    s = None
    if callable(f):
        try:
            s = str(f())
        except Exception:
            s = None
    if s is None:
        s = str(v)
    if len(s) > 80:
        s = s[:77] + "..."
    return "$" + s.replace("$", "\\$") + "$"


def _list(vs):
    vs = list(vs)
    shown = ", ".join(_tex(v) for v in vs[:SHOWN])
    return shown + (" and %d more" % (len(vs) - SHOWN) if len(vs) > SHOWN else "")


# --------------------------------------------------------------- parsing
# A text answer (an input of kind text) is a string: these read one without
# evaluating it as code, within bounds; the helpers call them on a string.
MAX_TEXT = 100000
_NUM = None


def parse_number(s):
    """A number written as text: an integer, a decimal (also 1e-3), or a
    fraction p/q, read exactly (int or Fraction; a decimal is its exact
    decimal value). Anything else is a ValueError; nothing is evaluated.

    EXAMPLES::

        sage: from board_checks import *
        sage: parse_number(' -12 '), parse_number('3.25'), parse_number('2/6'), parse_number('1e-3')
        (-12, Fraction(13, 4), Fraction(1, 3), Fraction(1, 1000))
        sage: parse_number('2**10')
        Traceback (most recent call last):
        ...
        ValueError: not a number: '2**10'
    """
    import re
    from fractions import Fraction
    global _NUM
    if not isinstance(s, str):
        raise TypeError("parse_number: give a string")
    t = s.strip().replace("\u2212", "-")
    if len(t) > 200:
        raise ValueError("not a number: more than 200 characters")
    if _NUM is None:
        _NUM = re.compile(r"^([+-]?)(?:(\d+)/(\d+)|(\d+(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d{1,4}))?)$")
    m = _NUM.match(t)
    if m is None:
        raise ValueError("not a number: %r" % s[:60])
    sign = -1 if m.group(1) == "-" else 1
    if m.group(2) is not None:
        q = int(m.group(3))
        if q == 0:
            raise ValueError("not a number: a fraction over 0")
        return sign * Fraction(int(m.group(2)), q)
    if m.group(5) is not None and builtins_abs(int(m.group(5))) > 1000:
        raise ValueError("not a number: an exponent beyond 1000")
    v = Fraction(m.group(4)) * (Fraction(10) ** int(m.group(5) or 0))
    v = sign * v
    return int(v) if v.denominator == 1 and "." not in m.group(4) and m.group(5) is None else v


def parse_list(s):
    """A list written as text, '1, 2, 3', '[1, 2, 3]', '{1, 2}' or '(1, 2)':
    its items, each a number (parse_number) if it reads as one, else the
    item's text. One level: no lists inside lists. Nothing is evaluated.

    EXAMPLES::

        sage: from board_checks import *
        sage: parse_list('{1, 2, 3/4}')
        [1, 2, Fraction(3, 4)]
        sage: parse_list('[a, b , 3]'), parse_list(''), parse_list('[]')
        (['a', 'b', 3], [], [])
    """
    if not isinstance(s, str):
        raise TypeError("parse_list: give a string")
    if len(s) > MAX_TEXT:
        raise ValueError("parse_list: more than %d characters" % MAX_TEXT)
    t = s.strip()
    if len(t) >= 2 and (t[0], t[-1]) in (("[", "]"), ("{", "}"), ("(", ")")):
        t = t[1:-1].strip()
    if not t:
        return []
    # (brackets left inside, or a comma inside parentheses, "((1,2),3)", are a list inside a list; parentheses
    # within one item, "red (dark)", are text, B1320)
    depth = 0
    for c in t:
        depth += (c == "(") - (c == ")")
        if c in "[]{}" or (c == "," and depth > 0):
            raise ValueError("parse_list: a list inside a list is not read")
    items = t.split(",")
    # (one comma after the last item ends the list, as Python's and Sage's '(1,)', '[1,]' and '1,'; an empty item
    # anywhere else stays text, B1931)
    if len(items) > 1 and not items[-1].strip():
        items.pop()
    out = []
    for item in items:
        item = item.strip()
        try:
            out.append(parse_number(item))
        except ValueError:
            out.append(item)
        if len(out) > MAX_ITEMS:
            raise ValueError("parse_list: more than %d items" % MAX_ITEMS)
    return out


# (a text expression's functions and constants; any other name is a variable)
_FUNCTIONS = ("sin", "cos", "tan", "cot", "sec", "csc", "asin", "acos", "atan", "arcsin", "arccos", "arctan",
              "sinh", "cosh", "tanh", "exp", "log", "ln", "sqrt", "abs")
_CONSTANTS = ("pi", "e", "I", "i")
MAX_EXPRESSION = 1000
MAX_POWER = 1000


def parse_expression(s):
    """A Sage expression written as text, read by a small parser, never
    evaluated as code: numbers, names (variables, or pi, e, I), + - * / ^ **,
    parentheses, the functions sin cos tan ... exp log ln sqrt abs, and a
    number or ) followed by a name or ( (2x, 2(x+1), (x+1)(x-1)) as a
    product. At most 1000 characters, 100 levels of parentheses, and a
    number to a numeric power above 1000 refused. Sage boards only.

    EXAMPLES::

        sage: from board_checks import *
        sage: parse_expression('2x^2 + 3(x - 1)')
        2*x^2 + 3*x - 3
        sage: parse_expression('sin(x)^2 + cos(x)^2').simplify_full()
        1
        sage: parse_expression('__import__("os")')
        Traceback (most recent call last):
        ...
        ValueError: parse_expression: unexpected '"' at 11
    """
    try:
        import sage_all as S
    except ImportError:
        raise NotImplementedError("parse_expression needs a Sage board")
    if not isinstance(s, str):
        raise TypeError("parse_expression: give a string")
    if len(s) > MAX_EXPRESSION:
        raise ValueError("parse_expression: more than %d characters" % MAX_EXPRESSION)
    return _Parser(s, S).parse()


class _Parser:
    def __init__(self, s, S):
        import re
        self.S = S
        self.src = s
        self.toks = []
        # (a numeric minus sign reads as "-", as parse_number reads it, B1320)
        s = s.replace("\u2212", "-")
        pos = 0
        # (a number as parse_number reads it, scientific too: 1e-3 is 1/1000,
        # never 1*e - 3; "2e" alone, or 2e followed by a name, is 2*e)
        tok = re.compile(r"\s*(?:((?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+(?![A-Za-z_0-9.]))?)|([A-Za-z_][A-Za-z_0-9]*)|(\*\*|[-+*/^(),]))", re.ASCII)
        while pos < len(s):
            if s[pos:].strip() == "":
                break
            m = tok.match(s, pos)
            if m is None:
                c = s[pos:].lstrip()[:1]
                raise ValueError("parse_expression: unexpected %r at %d" % (c, len(s) - len(s[pos:].lstrip())))
            num, name, op = m.groups()
            # (2e3x: 2000x or 2*e3x? refused rather than read either way, decided at the number token itself:
            # a.2e3x too; a name holding such letters and digits, a1e1a, is a name token, B1320)
            if num and not re.search(r"[eE]", num) and re.match(r"[eE][+-]?[0-9]+[^0-9+\-*/^(),\s]", s[m.end():], re.ASCII):
                raise ValueError("parse_expression: a number in scientific notation followed by a name: write 2e3*x or 2*e3x")
            self.toks.append(("num", num) if num else ("name", name) if name else ("op", "^" if op == "**" else op))
            pos = m.end()
        self.k = 0
        self.depth = 0

    def peek(self):
        return self.toks[self.k] if self.k < len(self.toks) else (None, None)

    def take(self, op=None):
        t = self.peek()
        if op is not None and t != ("op", op):
            raise ValueError("parse_expression: expected %r" % op)
        self.k += 1
        return t

    def parse(self):
        if not self.toks:
            raise ValueError("parse_expression: empty")
        v = self.sum()
        if self.k != len(self.toks):
            raise ValueError("parse_expression: unexpected %r" % (self.peek()[1],))
        return v

    def sum(self):
        v = self.product()
        while self.peek() in (("op", "+"), ("op", "-")):
            op = self.take()[1]
            w = self.product()
            v = v + w if op == "+" else v - w
        return v

    def product(self):
        v = self.unary()
        while True:
            t = self.peek()
            if t in (("op", "*"), ("op", "/")):
                self.take()
                w = self.unary()
                if t[1] == "/" and w == 0:
                    raise ValueError("parse_expression: division by 0")
                v = v * w if t[1] == "*" else v / w
            elif t[0] in ("num", "name") or t == ("op", "("):
                # (two numerals side by side, "2 3", are an error, as Sage's: never read as 2*3, B1320)
                if t[0] == "num" and self.k > 0 and self.toks[self.k - 1][0] == "num":
                    raise ValueError("parse_expression: two numbers side by side: write 2*3")
                v = v * self.power()  # (2x, 2(x+1), (x+1)(x-1))
            else:
                return v

    def unary(self):
        if self.peek() == ("op", "-"):
            self.take()
            return -self.unary()
        if self.peek() == ("op", "+"):
            self.take()
            return self.unary()
        return self.power()

    def power(self):
        b = self.atom()
        if self.peek() == ("op", "^"):
            self.take()
            ex = self.unary()
            try:
                big = ex.is_constant() and b.is_constant() and abs(ex.n()) > MAX_POWER
            except Exception:
                big = False
            if big:
                raise ValueError("parse_expression: a power above %d" % MAX_POWER)
            return b ** ex
        return b

    def atom(self):
        S = self.S
        kind, v = self.take()
        if kind == "num":
            # (30 digits in the mantissa, the exponent aside, HARD-502-1)
            if sum(c.isdigit() for c in v.split("e")[0].split("E")[0]) > 30:
                raise ValueError("parse_expression: a number of more than 30 digits")
            q = parse_number(v)
            return S.SR(S.Integer(q) if isinstance(q, int) else S.QQ(q.numerator) / S.QQ(q.denominator))
        if kind == "name":
            if v in _FUNCTIONS:
                self.take("(")
                self.enter()
                arg = self.sum()
                self.take(")")
                self.depth -= 1
                if v == "abs":
                    return abs(arg)  # (Python's abs: Sage's |x| of an expression, B1320)
                f = {"ln": "log", "arcsin": "asin", "arccos": "acos", "arctan": "atan"}.get(v, v)
                return getattr(S, f)(arg)
            if v in _CONSTANTS:
                return {"pi": S.pi, "e": S.e, "I": S.I, "i": S.I}[v]
            return S.var(v)
        if (kind, v) == ("op", "("):
            self.enter()
            x = self.sum()
            self.take(")")
            self.depth -= 1
            return x
        raise ValueError("parse_expression: unexpected %r" % (v,))

    def enter(self):
        self.depth += 1
        if self.depth > 100:
            raise ValueError("parse_expression: more than 100 levels of parentheses")


# --------------------------------------------------------------- numbers
def _number(v, what):
    """v as a Python complex or float, for comparing; what can't be refused."""
    if isinstance(v, bool):
        raise TypeError("%s: a bool is not a number here" % what)
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, complex):
        return v
    for conv in (float, complex):
        try:
            return conv(v)
        except OverflowError:
            raise
        except Exception:
            continue
    raise TypeError("%s: %s is not a number" % (what, type(v).__name__))


def close(answer, expected, rel=None, abs=None):
    """Right when |answer - expected| <= max(rel * |expected|, abs). Give
    at least one tolerance. Real or complex numbers (ints, floats,
    fractions, Sage numbers and exact constants with a numeric value); nan
    is never close, an infinity only to itself.

    EXAMPLES::

        sage: from board_checks import *
        sage: close(3.14159, pi, rel=1e-5).ok, close(3.14, pi, rel=1e-5).verdict()
        (True, 'off by about $0.00159$, more than the tolerance')
        sage: close(1, 1.05, abs=0.1).ok
        True
        sage: close(1, 2)
        Traceback (most recent call last):
        ...
        ValueError: close: give a tolerance, rel= or abs=
    """
    if rel is None and abs is None:
        raise ValueError("close: give a tolerance, rel= or abs=")
    # (each tolerance exact, its sign checked as it is, before anything
    # else: a tiny negative one must not round to -0.0, CORR-230-2)
    tols = []
    for t in (rel, abs):
        if t is None:
            tols.append(Fraction(0))
            continue
        q = _exact_complex(t)
        if q is None or q[1] != 0 or isinstance(t, bool):
            raise ValueError("close: a tolerance is a finite real number (an int, a fraction, a float or a Sage real), at least 0")
        if q[0] < 0:
            raise ValueError("close: a tolerance is a finite number, at least 0")
        tols.append(q[0])
    qr, qb = tols
    if isinstance(answer, str):
        answer = parse_number(answer)
    if isinstance(expected, str):
        expected = parse_number(expected)
    # (nan and infinities: only values that are one, never a finite number
    # a float could not hold, CORR-502-2)
    if _nan(answer):
        return _wrong("it is not a number")
    if _nan(expected):
        return Verdict(None, "the expected value is not a number")
    # (something not a number is refused before an infinity decides anything: close([], oo) is no attempt, B1320)
    for v, what in ((answer, "the answer"), (expected, "the expected value")):
        if not _infinite(v) and _exact_complex(v) is None:
            try:
                _number(v, "close: " + what)
            except OverflowError:
                pass
    ia, ie = _infinite(answer), _infinite(expected)
    if ia or ie:
        if ia and ie:
            # (part by part, exactly: an infinite part is its sign, a finite one its exact value, never rounded to a
            # float, so C(oo, 1) and C(oo, 1 + 2^-53) differ, B1320)
            pa, pe = _infinite_parts(answer), _infinite_parts(expected)
            if pa is None or pe is None:
                return Verdict(None, "the check could not compare these infinities")
            if pa == pe:
                return _right()
            try:
                return _wrong("it is %s, not %s" % (_inf(complex(answer)), _inf(complex(expected))))
            except Exception:
                return _wrong("it is a different infinity")
        return _wrong("it is %s, not %s" % ("infinite" if ia else "finite", "finite" if ia else "infinite"))
    # (exactly, when both are numbers with rational parts, complex ones too,
    # Sage reals as the dyadic rationals they are: |d|^2 <= max(rel^2 |e|^2,
    # abs^2), nothing rounded, CORR-230-1, CORR-502-1)
    qa, qe = _exact_complex(answer), _exact_complex(expected)
    if qa is not None and qe is not None:
        dr, di = qa[0] - qe[0], qa[1] - qe[1]
        d2, e2 = dr * dr + di * di, qe[0] * qe[0] + qe[1] * qe[1]
        if d2 <= max(qr * qr * e2, qb * qb):
            return _right()
        return _wrong("off by %s%s, more than the tolerance" % (
            _sci_exact(d2, root=True), " (relative %s)" % _sci_exact(d2 / e2, root=True) if e2 else ""))
    # (something not a number is refused, as before: the check decides nothing)
    for v, what in ((answer, "the answer"), (expected, "the expected value")):
        if _exact_complex(v) is None:
            try:
                _number(v, "close: " + what)
            except OverflowError:
                pass
    # (exact constants, I or 1 + I: their difference's real and imaginary parts as exact rationals, B1320)
    try:
        import sage_all
        g = _exact_gauss(_sr_exact(answer, sage_all) - _sr_exact(expected, sage_all), None, sage_all.QQ)
    except Exception:
        g = None
    if g is not None:
        d2 = Fraction(int(g[0].numerator()), int(g[0].denominator())) ** 2 + Fraction(int(g[1].numerator()), int(g[1].denominator())) ** 2
        # (within abs= is right whatever |e| is; with no rel=, |e| never enters, B1320)
        if d2 <= qb * qb:
            return _right()
        e2 = Fraction(0) if qr == 0 else None
        if e2 is None:
            try:
                ge = _exact_gauss(_sr_exact(expected, sage_all), None, sage_all.QQ)
                e2 = Fraction(int(ge[0].numerator()), int(ge[0].denominator())) ** 2 + Fraction(int(ge[1].numerator()), int(ge[1].denominator())) ** 2 if ge else None
            except Exception:
                e2 = None
        if e2 is not None:
            if d2 <= max(qr * qr * e2, qb * qb):
                return _right()
            return _wrong("off by %s, more than the tolerance" % _sci_exact(d2, root=True))
    # (an irrational real, pi or sqrt(2): a certified enclosure, right only
    # if all of |d| is within the tolerance, wrong only if all of it is
    # beyond; else undecided)
    for prec in (128, 1024):
        got = _by_intervals(answer, expected, qr, qb, prec)
        if got is not None:
            return got
    return Verdict(None, "the check could not decide whether these are close")


def _nan(v):
    if isinstance(v, float):
        return v != v
    if isinstance(v, complex):
        return v.real != v.real or v.imag != v.imag
    f = getattr(v, "is_NaN", None)
    try:
        return bool(f()) if callable(f) else False
    except Exception:
        return False


def _by_intervals(answer, expected, qr, qb, prec):
    """close's verdict from enclosures at prec bits (Sage), or None when they
    are too wide to decide (or there are none)."""
    try:
        import sage_all as S
        RIF = S.RealIntervalField(prec)
        a = RIF(answer if _exact_complex(answer) is None else _qq(S, _exact_complex(answer)))
        e = RIF(expected if _exact_complex(expected) is None else _qq(S, _exact_complex(expected)))
        d = a - e
        dl, dh = _iv(d)
        el, eh = _iv(e)
    except Exception:
        return None
    # |d| and |e| as exact intervals
    ad = (Fraction(0) if dl <= 0 <= dh else min(builtins_abs(dl), builtins_abs(dh)), max(builtins_abs(dl), builtins_abs(dh)))
    ae = (Fraction(0) if el <= 0 <= eh else min(builtins_abs(el), builtins_abs(eh)), max(builtins_abs(el), builtins_abs(eh)))
    tlo, thi = max(qr * ae[0], qb), max(qr * ae[1], qb)
    if ad[1] <= tlo:
        return _right()
    if ad[0] > thi:
        mid = (ad[0] + ad[1]) / 2
        return _wrong("off by about %s, more than the tolerance" % _sci_exact(mid, rounded=True))
    return None


def _qq(S, q):
    if q[1] != 0:
        raise TypeError("complex")
    return S.QQ(q[0].numerator) / S.QQ(q[0].denominator)


def _iv(x):
    """an interval's endpoints as exact Fractions"""
    lo, hi = x.lower(), x.upper()
    return _rational(lo.exact_rational()), _rational(hi.exact_rational())


def _exact_complex(v):
    """v as exact (real, imaginary) Fractions: an int, Fraction, finite
    float, complex of finite parts, Sage rational, or a finite Sage real or
    complex number (exactly the dyadic rational it is); else None."""
    if isinstance(v, complex):
        if not (math.isfinite(v.real) and math.isfinite(v.imag)):
            return None
        return (Fraction(v.real), Fraction(v.imag))
    q = _rational(v)
    if q is not None:
        return (q, Fraction(0))
    # (a Sage real is a float subclass; one past a float's range, RR(2^1024), is still the finite dyadic rational it
    # is, read below by exact_rational, B1320)
    if isinstance(v, (int, str, bool)) or type(v) is float:
        return None
    re_im = None
    if callable(getattr(v, "exact_rational", None)):
        re_im = (v, None)
    elif callable(getattr(v, "real", None)) and callable(getattr(v, "imag", None)) and type(v).__name__.startswith("Complex"):
        try:
            re_im = (v.real(), v.imag())
        except Exception:
            return None
    if re_im is None:
        return None
    out = []
    for part in re_im:
        if part is None:
            out.append(Fraction(0))
            continue
        if _infinite(part) or getattr(part, "is_NaN", lambda: False)():
            return None
        try:
            r = _rational(part.exact_rational())
        except Exception:
            return None
        if r is None:
            return None
        out.append(r)
    return tuple(out)


def _infinite(v):
    """whether v is an infinity itself (not a finite number a float can't hold)"""
    # (a Sage real asked first: RR's elements are floats, and one past a float's range, RR(2**1024), is a float
    # infinity while being a finite real, B1320)
    if type(v) not in (float, complex):
        f = getattr(v, "is_infinity", None)
        if callable(f):
            try:
                return bool(f())
            except Exception:
                return False
    if isinstance(v, (float, complex)):
        return math.isinf(v.real) or math.isinf(v.imag) if isinstance(v, complex) else math.isinf(v)
    f = getattr(v, "is_infinity", None)
    if callable(f):
        try:
            return bool(f())
        except Exception:
            return False
    return str(v) in ("+Infinity", "-Infinity", "Infinity")


def _infinite_parts(v):
    """an infinite value's (real, imaginary) parts, each ("inf", sign) or ("fin", exact value: an odd mantissa and
    binary exponent for a dyadic rational, else a Fraction); None if a part can't be read exactly"""
    def dyadic(m, e):
        if m == 0:
            return (0, 0)
        # (m's trailing zero bits, counted at once: at ComplexField(1048576) a bit at a time ran out of time, B1320)
        z = (m & -m).bit_length() - 1
        return (m >> z, e + z)

    def part(p):
        if p is None:
            return ("fin", (0, 0))
        if _infinite(p):
            try:
                return ("inf", 1 if float(p) > 0 else -1)
            except Exception:
                return None
        # (a Sage real past 2^(2^20), whose exact rational sagebrush can't form, by its mantissa and exponent:
        # C(oo, 2^1048680) is itself, B1320)
        m, e = getattr(p, "_m", None), getattr(p, "_e", None)
        if isinstance(m, int) and isinstance(e, int) and not getattr(p, "_special", None):
            return ("fin", dyadic(m, e))
        q = _exact_complex(p)
        if q is None or q[1] != 0:
            return None
        q = q[0]
        d = q.denominator
        if d & (d - 1) == 0:
            return ("fin", dyadic(q.numerator, -(d.bit_length() - 1)))
        return ("fin", q)
    if isinstance(v, complex):
        parts = (v.real, v.imag)
    elif isinstance(v, float):
        parts = (v, None)
    elif callable(getattr(v, "real", None)) and callable(getattr(v, "imag", None)) and type(v).__name__.startswith("Complex"):
        try:
            parts = (v.real(), v.imag())
        except Exception:
            return None
    else:
        parts = (v, None)
    out = tuple(part(p) for p in parts)
    return None if None in out else out


def _sci_exact(q, root=False, rounded=False):
    """a non-negative Fraction (its square root, with root) for a reason, to
    3 significant digits (truncated, or with rounded the nearest, half up),
    however small or large: integer arithmetic, no underflow to 0, no
    overflow."""
    n, d = q.numerator, q.denominator
    if n == 0:
        return "$0$"
    # (k with 100 <= v * 10^k < 1000, v the value: from the digit counts,
    # then corrected)
    est = (len(str(n)) - len(str(d))) // (2 if root else 1)
    k = 2 - est
    for _ in range(8):
        if root:
            v = math.isqrt(n * 10 ** (2 * k) // d) if k >= 0 else math.isqrt(n // (d * 10 ** (-2 * k)))
        else:
            v = n * 10 ** k // d if k >= 0 else n // (d * 10 ** (-k))
        if v < 100:
            k += 1
        elif v >= 1000:
            k -= 1
        else:
            break
    if rounded and not root:
        # (the remainder past the third digit: half or more rounds up)
        den = d if k >= 0 else d * 10 ** (-k)
        r = (n * 10 ** k if k >= 0 else n) - v * den
        if 2 * r >= den:
            v += 1
            if v == 1000:
                v, k = 100, k - 1
    exp = 2 - k
    digits = str(v).rstrip("0") or "0"
    mant = digits[0] + ("." + digits[1:] if len(digits) > 1 else "")
    if -4 <= exp < 6:
        f = Fraction(v, 10 ** k) if k >= 0 else Fraction(v * 10 ** (-k))
        whole, frac = divmod(f.numerator, f.denominator)
        if frac == 0:
            return "$%d$" % whole
        places = max(k, 0)
        return "$%s$" % ("%d.%s" % (whole, str(frac * 10 ** places // f.denominator).rjust(places, "0").rstrip("0")))
    return "$%s \\times 10^{%d}$" % (mant, exp)


import builtins as _b
builtins_abs = _b.abs


def _rational(v):
    """v as an exact Fraction if it is an int, a Fraction, a float or a Sage
    rational number, else None."""
    from fractions import Fraction
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, Fraction)):
        return Fraction(v)
    if isinstance(v, float):
        return Fraction(v) if math.isfinite(v) else None
    num, den = getattr(v, "numerator", None), getattr(v, "denominator", None)
    if callable(num) and callable(den) and type(v).__name__ in ("Integer", "Rational"):
        try:
            return Fraction(int(num()), int(den()))
        except Exception:
            return None
    return None


def _inf(z):
    """an infinite or finite number for a reason: $\\infty$, $-\\infty$, or finite"""
    if isinstance(z, complex):
        return "a complex infinity" if math.isinf(z.real) or math.isinf(z.imag) else "finite"
    return ("$\\infty$" if z > 0 else "$-\\infty$") if math.isinf(z) else "finite"


def _sci(v):
    s = "%.3g" % v
    if "e" in s:
        m, ex = s.split("e")
        return "$%s \\times 10^{%d}$" % (m, int(ex))
    return "$%s$" % s


# ------------------------------------------------------------ collections
def _key(v):
    """What v is matched by in a set or multiset: a number with rational
    parts by its exact value, whatever its type, so that an answer 0.5 or
    "1/2" is the expected 1/2 (Sage's hashes differ there, and a set of them
    has two elements), and RR(1/3) isn't 1/3; a tuple, set, polynomial,
    series, matrix or vector by its entries' keys; else v itself. (A text is
    never a number.)"""
    if type(v) is int or isinstance(v, (str, bool)):
        return v
    if isinstance(v, tuple):
        return tuple([_key(x) for x in v]) if type(v).__eq__ is tuple.__eq__ else v
    if isinstance(v, frozenset):
        return frozenset([_key(x) for x in v])
    t = type(v).__name__
    try:
        if t.startswith("Set_object"):
            return frozenset([_key(x) for x in v])
        if t.startswith(("Polynomial", "MPolynomial")) and callable(getattr(v, "list" if t[0] == "P" else "dict", None)):
            return _polynomial_key(v)
        if t == "Expression" and (v.operands() or v.is_symbol()):
            k = _expression_key(v)
            if k is not None:
                return k
            if v._names():
                return v
        if t in ("Matrix", "FFMatrix"):
            return (_key, "matrix", int(v.nrows()), int(v.ncols()), tuple([_key(x) for x in v.list()]))
        if t in ("Vector", "FFVector"):
            return (_key, "vector", tuple([_key(x) for x in v]))
        if t == "Series":
            cs, n, o = tuple([_key(x) for x in v.list()]), v.valuation(), str(v.prec())
            if o == "+Infinity" and (not cs or n == 0 and len(cs) == 1):
                return cs[0] if cs else 0
            return (_key, "series", str(v.parent().gen()), o, str(n), cs)
        if t in ("FractionFieldElement", "MFraction"):
            a, b = _reduced(_key(v.numerator()), _key(v.denominator()))
            return a if type(b) is not tuple and b == 1 else (_key, "fraction", a, b)
    except (AttributeError, RuntimeError):  # (an entry not available)
        return v
    return _number_key(v)


def _expression_key(v):
    """The key of a symbolic expression that is, expanded, a polynomial with
    rational coefficients: that polynomial's (they hash alike too: x + 1 is
    x + 1 in QQ[x]); else None."""
    todo = [v]
    while todo:
        u = todo.pop()
        if u.operands():
            if getattr(u.operator(), "__name__", None) not in ("add", "mul", "pow"):
                return None  # (a function or a relation: nothing to expand)
            todo.extend(u.operands())
    terms = sys.modules["_sage_expr"]._sr_poly_terms(v, sorted(v._names()))
    if terms is None:
        return None
    return _terms_key([(frozenset(m), _key(c)) for m, c in terms.items() if c != 0])


def _reduced(a, b):
    """The keys of a numerator and denominator over QQ or a finite field,
    both divided by one coefficient of the denominator: 2*u/(2*v) is u/v."""
    terms = [list(k[2]) if type(k) is tuple and k[:2] == (_key, "polynomial") else [(frozenset(), k)] for k in (a, b)]
    qs = []
    for t in terms:
        cs = [c if type(c).__name__.startswith(("IntegerMod", "FiniteField")) else _rational(c) for _, c in t]
        if any(q is None or type(c) is float for q, (_, c) in zip(cs, t)):
            return a, b
        qs.append([(m, c) for (m, _), c in zip(t, cs)])
    lead = max(qs[1], key=lambda t: sorted(t[0]))[1]
    S = sys.modules.get("sage_all")
    try:
        return tuple([_terms_key([(m, _plain(S, c / lead) if type(c / lead) is Fraction else c / lead) for m, c in q if c != 0])
                      for q in qs])
    except (TypeError, ZeroDivisionError):  # (no field)
        return a, b


def _polynomial_key(f):
    names = f.parent().variable_names()
    d = f.dict() if callable(getattr(f, "dict", None)) else dict(enumerate(f.list()))
    terms = []
    for e, c in d.items():
        if c == 0:
            continue
        e = e if isinstance(e, tuple) else (e,)
        terms.append((frozenset([(x, int(n)) for x, n in zip(names, e) if n]), _key(c)))
    return _terms_key(terms)


def _terms_key(terms):
    if not terms:
        return 0
    if len(terms) == 1 and not terms[0][0]:
        return terms[0][1]
    return (_key, "polynomial", frozenset(terms))


def _number_key(v):
    S = sys.modules.get("sage_all")
    t = type(v).__name__
    w = v
    try:
        if t == "Expression":
            # (I, 1 + I and (-1 + sqrt(3)*I)/2 as the numbers of QQbar they equal; a real one hashes as its own already)
            w = S.QQbar(v) if _has_i(v, S) else v.pyobject()
        u = type(w).__name__
        if u.startswith("Algebraic"):
            q = (S.QQ(w.real()), S.QQ(w.imag()))
            w = q
        elif u == "NumberFieldElement":
            w = S.QQ(w)
        elif u in ("RealDoubleElement", "ComplexDoubleElement"):
            w = complex(w)
        elif u == "Decimal":
            w = Fraction(w)
        elif u == "mpf":
            sign, man, ex, _ = w._mpf_
            if man:
                w = (-1) ** sign * int(man) * Fraction(2) ** int(ex)
    except Exception:
        # (not a constant, or its parts aren't rational)
        return w if t == "Expression" and type(w).__name__.startswith("Algebraic") else v
    q = tuple([_rational(x) for x in w]) if type(w) is tuple else _exact_complex(w)
    if q is None:
        return v
    if q[1] != 0:
        return (_key, "complex", _plain(S, q[0]), _plain(S, q[1]))
    if q[0].denominator == 1:
        # (an inexact one as a float, where that is exact: GF(5)(1) == 1, but not 1.0)
        n = q[0].numerator
        return float(n) if (isinstance(v, (float, complex)) or t.startswith(("Real", "Complex"))) and -2**53 <= n <= 2**53 else n
    return _plain(S, q[0])


def _has_i(v, S):
    """Whether the imaginary unit occurs in a symbolic expression."""
    todo = [v]
    while todo:
        u = todo.pop()
        ops = u.operands()
        if not ops and not u.is_symbol() and bool(u.imag() != 0):
            return True
        todo.extend(ops)
    return False


def _plain(S, q):
    return q.numerator if q.denominator == 1 else q if S is None else _qq(S, (q, 0))


def _settled(k):
    """Whether a key holds only exact numbers and texts, so that it says by
    itself whether two values are equal."""
    if isinstance(k, (tuple, frozenset)):
        return all(_settled(x) for x in k)
    return k is _key or isinstance(k, (int, str, bool, float)) and k == k or type(k).__name__ in ("Fraction", "Rational") or _exact_complex(k) is not None


def _counted(xs):
    """The items by _key, each as [how often, the first one as given]."""
    out = {}
    for x in xs:
        if type(x) is not int and not isinstance(x, str):
            {x}  # (its TypeError, if it has no hash)
        out.setdefault(_key(x), [0, x])[0] += 1
    return out


def _scalar(k):
    """The key of c where k is that of a square matrix c*identity, 0 where
    it is that of a zero matrix of any size, else None."""
    if type(k) is tuple and k[:2] == (_key, "matrix") and k[4]:
        c = k[4][0]
        if (k[2] == k[3] or c == 0) and all(x == (c if i % (k[3] + 1) == 0 else 0) for i, x in enumerate(k[4])):
            return c
    return None


def _paired(a, b):
    """Two results of _counted, with a scalar matrix counted as its scalar
    where that number is an item too (identity_matrix(2) == 1, as in Sage),
    unless scalar matrices of two sizes would then be one item."""
    sizes = {}
    for k in {**a, **b}:
        c = _scalar(k)
        if c is not None:
            sizes.setdefault(c, []).append(k)
    for c, ks in sizes.items():
        if len(ks) == 1 and (c in a or c in b):
            for d in (a, b):
                if ks[0] in d:
                    n, x = d.pop(ks[0])
                    d.setdefault(c, [0, x])[0] += n
    return a, b


def same_set(answer, expected):
    """Right when they are equal as sets (order and repeats aside).

    EXAMPLES::

        sage: from board_checks import *
        sage: same_set({3, 1, 2}, [1, 2, 3, 3]).ok
        True
        sage: same_set([0.5, 2.0], [1/2, 2]).ok, same_set('1/2, 2', [1/2, 2]).ok
        (True, True)
        sage: same_set([1, 5], [1, 2]).verdict()
        'it is missing $2$; $5$ is not in it'
    """
    a = _items(answer, "same_set: the answer")
    e = _items(expected, "same_set: the expected set")
    try:
        sa, se = _paired(_counted(a), _counted(e))
    except TypeError as err:
        raise TypeError("same_set: items must be hashable (%s)" % err)
    if sa.keys() == se.keys():
        return _right()
    return _wrong(_diff([se[k][1] for k in se if k not in sa], [sa[k][1] for k in sa if k not in se]))


def _diff(missing, extra):
    parts = []
    if missing:
        parts.append("it is missing %s" % _list(_sorted(missing)))
    if extra:
        parts.append("%s %s not in it" % (_list(_sorted(extra)), "is" if len(extra) == 1 else "are"))
    return "; ".join(parts)


def _sorted(vs):
    # (Sage's sets are compared by inclusion, no order to sort by, and ZZ would be listed for it)
    if any(type(v).__name__.startswith("Set_object") for v in vs):
        return sorted(vs, key=repr)
    try:
        return sorted(vs)
    except Exception:  # (no order, or one that fails between two rings)
        return sorted(vs, key=repr)


def same_multiset(answer, expected):
    """Right when they are equal with their repeats (order aside).

    EXAMPLES::

        sage: from board_checks import *
        sage: same_multiset([2, 1, 2], [1, 2, 2]).ok
        True
        sage: same_multiset([1, 2], [1, 2, 2]).verdict()
        '$2$ appears 1 time, not 2'
    """
    a = _items(answer, "same_multiset: the answer")
    e = _items(expected, "same_multiset: the expected multiset")
    try:
        ca, ce = _paired(_counted(a), _counted(e))
    except TypeError as err:
        raise TypeError("same_multiset: items must be hashable (%s)" % err)
    count = lambda c, k: c[k][0] if k in c else 0
    bad = [(k, (ca.get(k) or ce[k])[1]) for k in {**ca, **ce} if count(ca, k) != count(ce, k)]
    if not bad:
        return _right()
    v = _sorted([x for _, x in bad])[0]
    k = next(k for k, x in bad if x is v)
    times = lambda n: "%d time%s" % (n, "" if n == 1 else "s")
    reason = "%s appears %s, not %d" % (_tex(v), times(count(ca, k)), count(ce, k))
    if len(bad) > 1:
        reason += " (and %d more differ%s)" % (len(bad) - 1, "s" if len(bad) == 2 else "")
    return _wrong(reason)


def same_sequence(answer, expected, ordered=True):
    """Right when they are equal item by item (ordered=False: as multisets).

    EXAMPLES::

        sage: from board_checks import *
        sage: same_sequence([1, 1, 2, 3], (1, 1, 2, 3)).ok
        True
        sage: same_sequence([1, 2, 4], [1, 2, 3]).verdict()
        'item 3 is $4$, not $3$'
        sage: same_sequence([3, 1, 2], [1, 2, 3], ordered=False).ok
        True
    """
    if not ordered:
        return same_multiset(answer, expected)
    a = _items(answer, "same_sequence: the answer")
    e = _items(expected, "same_sequence: the expected sequence")
    for i, (x, y) in enumerate(zip(a, e)):
        if not _eq(x, y):
            return _wrong("item %d is %s, not %s" % (i + 1, _tex(x), _tex(y)))
    if len(a) != len(e):
        return _wrong("it has %d item%s, not %d" % (len(a), "" if len(a) == 1 else "s", len(e)))
    return _right()


def _eq(x, y):
    # (numbers of equal value are equal, a text only to a text, a list, set or dict by what it holds: its own == looks
    # its items up by hash, and Sage's hashes of equal numbers differ)
    if isinstance(x, str) != isinstance(y, str):
        return False
    if type(x) is type(y) and type(x) in (list, tuple):
        return len(x) == len(y) and all(_eq(v, w) for v, w in zip(x, y))
    if isinstance(x, (set, frozenset)) and isinstance(y, (set, frozenset)):
        return _counted(x).keys() == _counted(y).keys()
    if isinstance(x, dict) and isinstance(y, dict):
        a, b = {}, {}
        for d, out in ((x, a), (y, b)):
            for k, v in d.items():
                out.setdefault(_key(k), []).append(v)
        # (1/2 and 0.5 are one item here: with two values they equal no single one)
        return a.keys() == b.keys() and all(_eq(v, w) for k in a for v in a[k] for w in b[k])
    try:
        a, b = _key(x), _key(y)
        exact = _settled(a) and _settled(b)
    except Exception:
        exact = False
    if (exact or type(a).__name__.startswith("Algebraic") and type(a) is type(b)) and a == b:
        return True
    if exact and (_scalar(a) is not None and _scalar(a) == b or _scalar(b) is not None and _scalar(b) == a):
        return True
    # (else Sage's ==: 0.1 == 1/10, rounded to the decimal's precision)
    try:
        r = x == y
    except Exception:
        if exact:
            return False
        raise
    if r is True or r is False:
        return r
    # (a Sage relation, an array: decided, or refused)
    try:
        return bool(r)
    except Exception:
        raise TypeError("cannot compare %s with %s" % (type(x).__name__, type(y).__name__))


# ------------------------------------------------------------ permutations
def _perm(v, n, what):
    from sage_permgroup import PermutationGroupElement, SymmetricGroup
    if isinstance(v, PermutationGroupElement):
        g = v
    else:
        try:
            g = PermutationGroupElement(v)
        except Exception as err:
            raise TypeError("%s: %r is not a permutation (%s)" % (what, v, err))
    return g


def same_permutation(answer, expected):
    """Right when they are the same permutation; cycle strings ('(1,2,3)'),
    tuples of cycles, lists of images and group elements are read.

    EXAMPLES::

        sage: from board_checks import *
        sage: same_permutation('(1,2,3)', PermutationGroupElement([(1,2,3)])).ok
        True
        sage: same_permutation('(1,3,2)', '(1,2,3)').verdict()
        'it sends $1$ to $3$, not to $2$'
    """
    a = _perm(answer, None, "same_permutation: the answer")
    e = _perm(expected, None, "same_permutation: the expected permutation")
    n = max(_degree(a), _degree(e))
    ia, ie = _images(a, n), _images(e, n)
    for i in range(1, n + 1):
        if ia[i] != ie[i]:
            return _wrong("it sends %s to %s, not to %s" % (_tex(i), _tex(ia[i]), _tex(ie[i])))
    return _right()


def _degree(g):
    d = getattr(g, "_im", None)
    if d is not None:
        return len(d)
    return max([1] + [x for c in g.cycle_tuples() for x in c])


def _images(g, n):
    return {i: g(i) if i <= _degree(g) else i for i in range(1, n + 1)}


def same_group(answer, expected):
    """Right when they are the same permutation group (the same elements);
    a list of generators is read as the group they generate.

    EXAMPLES::

        sage: from board_checks import *
        sage: same_group(PermutationGroup(['(1,2)', '(1,2,3)']), SymmetricGroup(3)).ok
        True
        sage: same_group(['(1,2,3)'], SymmetricGroup(3)).verdict()
        'it has order $3$, not $6$'
    """
    from sage_permgroup import PermutationGroup
    a = answer if isinstance(answer, PermutationGroup) else _group(answer, "same_group: the answer")
    e = expected if isinstance(expected, PermutationGroup) else _group(expected, "same_group: the expected group")
    oa, oe = a.order(), e.order()
    if oa != oe:
        return _wrong("it has order %s, not %s" % (_tex(oa), _tex(oe)))
    for g in a.gens():
        if g not in e:
            return _wrong("%s is in it, but not in the expected group" % _tex(g))
    return _right()


def _group(gens, what):
    from sage_permgroup import PermutationGroup
    gs = _items(gens, what)
    try:
        return PermutationGroup(gs)
    except Exception as err:
        raise TypeError("%s: not a group or a list of generators (%s)" % (what, err))


# ------------------------------------------------------------ symbolic
# the exact points tried, for a difference that does not simplify to 0
_POINTS = [(1, 2), (2, 3), (3, 5), (5, 7), (7, 3)]


def symbolic_equal(answer, expected):
    """Equality as expressions: right when answer - expected simplifies to
    exactly 0, so cancellation counts (x^2/x equals x, though x^2/x is not
    defined at 0): an algebraic equality, not equality of functions on a
    domain. Wrong only with a proof: a point with positive rational
    coordinates where each side, on its own, evaluates to an exact rational
    and the two differ; or, where they don't (sin, e^x), where the difference
    evaluated in rigorous intervals (RIF) has an enclosure without 0. Else it
    can't decide; sampling never makes it right.
    With assumptions in force (assume()), it only simplifies: a point might
    break them. A string is read by parse_expression. Sage boards only.

    EXAMPLES::

        sage: from board_checks import *
        sage: symbolic_equal((x + 1)^2, x^2 + 2*x + 1).ok
        True
        sage: symbolic_equal('x^2 + 2*x', x^2 + 2*x + 1).verdict()
        'they differ at $x = 1/2$'
        sage: symbolic_equal(sin(x)^2, 1 - cos(x)^2).ok
        True

    A wrong answer with sin or e^x is proven wrong by an interval enclosure of
    the difference that excludes 0 (agent simulation run 3)::

        sage: symbolic_equal(2*x*sin(x) + x*cos(x), diff(x^2*sin(x), x)).verdict()
        'they differ at $x = 1/2$'
        sage: symbolic_equal(e^x, 1 + x + x^2/2).ok
        False
    """
    try:
        import sage_all
    except ImportError:
        raise NotImplementedError("symbolic_equal needs a Sage board")
    SR = sage_all.SR
    a = _sym(answer, sage_all, "symbolic_equal: the answer")
    e = _sym(expected, sage_all, "symbolic_equal: the expected expression")
    d = a - e
    try:
        if d.is_zero():
            return _right()
    except Exception:
        pass
    # (a difference that simplifies to 0 is proved equal: simplify_full (which reads the assumptions in force,
    # sqrt(x^2) with x > 0), and the trigonometric expansions (sin(2x) = 2 sin(x) cos(x)), B1320)
    # (only a result of bounded size is tested: sin(1000 x) expands to 500 terms, B1320)
    if _simplifies_to_zero(d, ("simplify_full",)):
        return _right()
    vs = _sorted(set(a.variables()) | set(e.variables()), )
    try:
        assumed = bool(sage_all.assumptions())
    except Exception:
        assumed = False
    # (the trigonometric expansions only where their size is bounded beforehand: sin of a sum of 16 names expands
    # to 2^15 terms, so it is never built; and only after the points below found no difference, B1320)
    trig = ("trig_expand", "simplify_trig") if _trig_bounded(d) else ()
    # (with no variables, the exact values below need no point, so assumptions can't be broken, B1320)
    if assumed and vs:
        if _simplifies_to_zero(d, trig):
            return _right()
        return Verdict(None, "the check could not decide whether these are equal (with assumptions in force)")
    QQ = sage_all.QQ
    for k in range(len(_POINTS)):
        at = {v: QQ(_POINTS[(k + j) % len(_POINTS)][0]) / QQ(_POINTS[(k + j) % len(_POINTS)][1]) for j, v in enumerate(vs)}
        try:
            va = _exact(a, at, QQ)
            ve = _exact(e, at, QQ)
        except Exception:
            va = ve = None
        where = ", ".join("%s = %s" % (v, at[v]) for v in vs)
        if va is None or ve is None:
            # (exact complex values, I and -I: their real and imaginary parts as exact rationals, B1320)
            ga, ge = _exact_gauss(a, at, QQ), _exact_gauss(e, at, QQ)
            if ga is not None and ge is not None:
                if ga != ge:
                    return _wrong("they differ at $%s$" % where if vs else "they are different numbers")
                continue
        if va is not None and ve is not None:
            if va != ve:
                return _wrong("they differ at $%s$" % where if vs else "they are different numbers")
            continue
        # (not both exact rationals, as with sin or e^x: each side on its own
        # in rigorous intervals (RIF); disjoint enclosures prove they differ,
        # overlapping ones decide nothing. A point where a side isn't defined
        # (a pole, a log of 0) is skipped: the simplified difference, which
        # may be defined there, is never what is evaluated.)
        try:
            ra = sage_all.RIF(a.subs(at))
            re_ = sage_all.RIF(e.subs(at))
            ends = [float(t) for t in (ra.lower(), ra.upper(), re_.lower(), re_.upper())]
        except Exception:
            continue
        if not all(math.isfinite(t) for t in ends):
            continue
        if ends[1] < ends[2] or ends[3] < ends[0]:
            return _wrong("they differ at $%s$" % where if vs else "they are different numbers")
    if _simplifies_to_zero(d, trig):
        return _right()
    return Verdict(None, "the check could not decide whether these are equal")


def _sym(v, S, what):
    if isinstance(v, str):
        return parse_expression(v)
    try:
        return S.SR(v)
    except Exception as err:
        raise TypeError("%s: %s is not an expression (%s)" % (what, type(v).__name__, err))


_SIMPLIFIED_SIZE = 200
# (a trigonometric function's argument a trig expansion may take: at most this many terms in a sum, and integer
# multiples at most this large; past either the expansion's size grows exponentially or linearly without use)
_TRIG_TERMS = 4
_TRIG_MULTIPLE = 24
_TRIG_NAMES = ("sin", "cos", "tan", "cot", "sec", "csc", "sinh", "cosh", "tanh", "coth", "sech", "csch")


def _simplifies_to_zero(d, hows):
    """True when one of the simplifications `hows` takes d to 0, its result of bounded size."""
    for how in hows:
        try:
            r = getattr(d, how)()
            if _size_at_most(r, _SIMPLIFIED_SIZE) and r.is_zero():
                return True
        except Exception:
            pass
    return False


def _trig_bounded(expr):
    """True when every trigonometric function's argument in expr is small enough for trig_expand: a sum of at
    most _TRIG_TERMS terms, each at most _TRIG_MULTIPLE times a term; and expr itself of bounded size."""
    todo, seen = [expr], 0
    while todo:
        seen += 1
        if seen > _SIMPLIFIED_SIZE:
            return False
        t = todo.pop()
        try:
            ops = t.operands()
            f = t.operator()
        except Exception:
            continue
        name = getattr(f, "__name__", None) or str(f)
        if name in _TRIG_NAMES and ops:
            g = ops[0]
            try:
                terms = g.operands() if "add" in str(g.operator()) else [g]
            except Exception:
                terms = [g]
            if len(terms) > _TRIG_TERMS:
                return False
            for u in terms:
                try:
                    num = [w for w in (u.operands() if "mul" in str(u.operator()) else []) if w.is_numeric()]
                except Exception:
                    num = []
                for w in num:
                    try:
                        if abs(w) > _TRIG_MULTIPLE:
                            return False
                    except Exception:
                        return False
        todo.extend(ops)
    return True


def _size_at_most(expr, n):
    """True when expr has at most n nodes (counted without walking further)."""
    todo, seen = [expr], 0
    while todo:
        seen += 1
        if seen > n:
            return False
        try:
            todo.extend(todo.pop().operands())
        except Exception:
            pass
    return True


def _sr_exact(v, S):
    """v in SR, a Python or Sage complex with exact parts as the rationals they are (1.0 + 2.0j is 1 + 2*I)."""
    q = _exact_complex(v)
    if q is None:
        return S.SR(v)
    QQ = S.QQ
    return S.SR(QQ(q[0].numerator) / QQ(q[0].denominator)) + S.SR(QQ(q[1].numerator) / QQ(q[1].denominator)) * S.I


def _exact_gauss(expr, at, QQ):
    """expr at the point, as exact rational (real, imaginary) parts, or None if it isn't one."""
    try:
        # (a point where a side isn't defined, a pole, gives None: skipped, as _exact's callers skip it)
        v = expr.subs(at) if at else expr
        re_, im = v.real_part().simplify_full(), v.imag_part().simplify_full()
        return None if _decimal(re_) or _decimal(im) else (QQ(re_), QQ(im))
    except Exception:
        return None


def _decimal(v):
    """Whether v is an expression that is a floating-point number, which QQ() takes for the fraction nearest by."""
    p = v.pyobject() if getattr(v, "is_numeric", bool)() else v
    return isinstance(p, float) or callable(getattr(p, "exact_rational", None))


def _exact(expr, at, QQ):
    """expr at the point, as an exact rational, or None if it isn't one."""
    v = expr.subs(at) if at else expr
    try:
        v = v.simplify_full()
    except Exception:
        pass
    try:
        q = None if _decimal(v) else QQ(v)
    except Exception:
        return None
    return q
