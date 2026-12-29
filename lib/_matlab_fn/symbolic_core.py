"""Symbolic values, class sym: what MATLAB's units of measurement stand on (symbolic_units.py), and no more of the
Symbolic Math Toolbox than that (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

An element of a Sym is an Expression of the symbolic engine (lib/_sage_expr.py), or a Rel, two of them with ==, <...
between.  A unit is a symbol whose name is in brackets, "[km]", which no variable's can be; so units go through +, *, ^,
subs and solve as every other symbol does.  The rules are those of MathWorks' pages of these functions; where the pages
leave something open, this file refuses."""

import itertools
from fractions import Fraction
from math import frexp, ldexp

import numpy as np

import _matlab as _m
import _sage_expr as _x
from _matlab import Cell, Char, NOVAL, Str, StrArr, Struct, ValueObj, _err, _istext, _text
from _matlab_fn import FRESH, bi, bs, overload

Expression = _x.Expression
_SYMBOLS = {"plus": "+", "minus": "-", "times": ".*", "mtimes": "*", "rdivide": "./", "mrdivide": "/", "ldivide": ".\\",
            "mldivide": "\\", "power": ".^", "mpower": "^", "uminus": "-", "colon": ":", "and": "&", "or": "|", "not": "~"}
_RELATIONS = {"eq": "==", "ne": "~=", "lt": "<", "le": "<=", "gt": ">", "ge": ">="}
_digits = [32]
FRESH.append(lambda: _digits.__setitem__(0, 32))


def refused(what):
    return _err("%s is not supported in Sagebrush." % what)


# ------------------------------------------------------------------ elements


class Rel:
    """an equation or inequality: l op r"""
    __slots__ = ("op", "l", "r")

    def __init__(self, op, l, r):
        self.op, self.l, self.r = op, l, r


def each(f, e):
    """f of an expression, or of both sides of a relation"""
    return Rel(e.op, f(e.l), f(e.r)) if type(e) is Rel else f(e)


def same(a, b):
    """whether two elements are the same expression"""
    if type(a) is Rel or type(b) is Rel:
        return type(a) is type(b) and a.op == b.op and same(a.l, b.l) and same(a.r, b.r)
    return a._s == b._s


def number(q):
    return _x._expr(q)


ZERO, ONE, HALF = number(0), number(1), number(Fraction(1, 2))


def symbol(name):
    return Expression(_x._sym_s(name))


def name_of(e):
    """the name of a symbol, or None"""
    return str(e) if type(e) is not Rel and e.is_symbol() else None


def is_unit_name(n):
    return n is not None and n[:1] == "["


def names_in(e):
    """the names of the symbols in an element, units among them"""
    if type(e) is Rel:
        return names_in(e.l) | names_in(e.r)
    return {str(v) for v in e.variables()}


def units_in(e):
    return {n[1:-1] for n in names_in(e) if is_unit_name(n)}


def rational(e):
    """an expression that is a rational number as a Fraction, or None"""
    s = e._s
    if s[:1] == "n" and s[-1:] == ";" and "{" not in s:
        return Fraction(s[1:-1])
    return None


def parts(e):
    """(what e is, its operands): "sum", "product", "power", a function's name, "symbol", or "number" (constants too)"""
    op = e.operator()
    if op is None:
        return ("symbol" if e.is_symbol() else "number"), []
    k = {"A": "sum", "M": "product", "P": "power"}.get(e._s[:1])
    if k is None:
        name = getattr(op, "name", None)
        k = name() if callable(name) else getattr(op, "__name__", str(op))
    return k, e.operands()


def total(es):
    s = ZERO
    for e in es:
        s = s + e
    return s


def product(es):
    p = ONE
    for e in es:
        p = p * e
    return p


# ------------------------------------------------------------------ numbers into symbolic numbers


def exact(x):
    """sym(x) of a double: a whole number; p/q, p/q*10^k, p*pi/q or sqrt(p) of modest whole numbers that x is to
    rounding; else exactly the double (sym's page, flag "r")"""
    if x != x:
        raise refused("sym(NaN)")
    if x in (float("inf"), float("-inf")):
        return _x.oo if x > 0 else -_x.oo
    f = Fraction(x)
    if f.denominator == 1:
        return number(f)
    most = 10 ** 6
    ulp = ldexp(1.0, frexp(x)[1] - 53)

    def close(y):
        return abs(y - x) <= 2 * ulp
    q = f.limit_denominator(most)
    if abs(q.numerator) <= most and close(q.numerator / q.denominator):
        return number(q)
    d = Fraction(repr(x))
    p = abs(d.numerator)
    while p % 10 == 0:
        p //= 10
    if p <= most and len(repr(x).split("e")[0].replace(".", "").strip("-0")) <= 6:
        return number(d)
    q = Fraction(x / 3.141592653589793).limit_denominator(1000)
    if q and abs(q.numerator) <= 1000 and close(q.numerator * 3.141592653589793 / q.denominator):
        return number(q) * _x.pi
    n = round(x * x) if abs(x) < 1000 else 0
    if 1 < n <= most and close(n ** 0.5 if x > 0 else -n ** 0.5):
        r = number(n) ** HALF
        return r if x > 0 else -r
    return number(f)


def _bits(x):
    """sym(x, "f"): exactly the double, or both parts of a complex one"""
    if type(x) is complex:
        return _bits(x.real) + _bits(x.imag) * _x.I
    return number(Fraction(x)) if x - x == 0 else exact(x)


def _from_text(s):
    """sym of text: a number, exactly, or a variable's name"""
    t = s.strip()
    body = t[1:] if t[:1] in ("+", "-") else t
    if body[:1].isdigit() or body[:1] == "." and body[1:2].isdigit():
        try:
            return number(Fraction(t.replace(" ", "")))
        except (ValueError, ZeroDivisionError):
            raise _err("sym: '%s' is not a number that can be read." % s)
    if not _valid_name(t):
        raise _err("sym: '%s' is neither a valid variable name nor a number. For an expression, make its variables with syms and write it as code." % s)
    return symbol(t)


def _valid_name(t):
    return t.isascii() and t[:1].isalpha() and all(c.isalnum() or c == "_" for c in t)


def elements(v, name="sym"):
    """(the elements, the size) of a value in symbolic arithmetic: numbers are converted exactly"""
    if type(v) is Sym:
        return list(v.a), v.shape
    if _istext(v) or type(v) in (StrArr, Cell, Struct) or isinstance(v, ValueObj):
        raise _err("%s: a value of class %s can't be converted to sym here." % (name, _m.class_(v)))
    if type(v) is float:
        return [exact(v)], (1, 1)
    if not _m._isnumlike(v):
        raise _err("%s: a value of class %s can't be converted to sym." % (name, _m.class_(v)))
    shape = tuple(_m._dims(v))
    single = _m.class_(v) == "single"
    out = []
    for x in _m._farr(v).reshape(-1).tolist():
        if type(x) is complex:
            out.append(exact(x.real) + exact(x.imag) * _x.I)
        else:
            out.append(number(Fraction(x)) if single and x == x and abs(x) != float("inf") else exact(float(x)))
    return out, shape


def one(v, name, what="the argument"):
    """the one element of a scalar"""
    e, shape = elements(v, name)
    if len(e) != 1:
        raise _err("%s: %s must be a scalar." % (name, what))
    return e[0]


# ------------------------------------------------------------------ writing

_FUNCTIONS = {"arcsin": "asin", "arccos": "acos", "arctan": "atan", "arccot": "acot", "arcsec": "asec", "arccsc": "acsc", "arcsinh": "asinh",
              "arccosh": "acosh", "arctanh": "atanh", "arctan2": "atan2", "conjugate": "conj", "real_part": "real", "imag_part": "imag"}


def _decimal(s):
    """a number with a decimal point as vpa's page shows it: 2.0, 1.9685, no zeros at the end; the point is moved for
    numbers down to 1e-20"""
    head, _, exp = s.partition("e")
    sign, head = ("-", head[1:]) if head[:1] == "-" else ("", head)
    whole, _, frac = head.partition(".")
    if not (whole + frac).isdigit():
        return s
    k = int(exp or 0)
    ds, point = (whole + frac), len(whole) + k
    lead = len(ds) - len(ds.lstrip("0"))
    ds, point = ds[lead:], point - lead
    ds = ds.rstrip("0")
    if not ds:
        return "0"
    if -20 <= point <= 0:
        return sign + "0." + "0" * -point + ds
    if 0 < point <= max(_digits[0], 32):
        ds = ds.ljust(point, "0")
        return sign + ds[:point] + "." + (ds[point:] or "0")
    return "%s%s.%se%+d" % (sign, ds[0], ds[1:] or "0", point - 1)


def _number_text(e):
    q = rational(e)
    if q is not None:
        return str(q)
    s = str(e)
    if e._s[:1] in ("f", "m") and s not in ("NaN", "Infinity", "-Infinity"):
        return _decimal(s)
    return {"+Infinity": "Inf", "Infinity": "Inf", "-Infinity": "-Inf", "euler_gamma": "eulergamma"}.get(s) or (_complex_text(e) if "I" in s else s)


def _complex_text(e):
    """2 + 3i, 1i/2 (not 1/2i, which reads as another number)"""
    re, im = e.real_part(), e.imag_part()
    q = rational(im)
    if q is None:
        t = _number_text(im) + "i"
    else:
        t = "%di" % q.numerator + ("/%d" % q.denominator if q.denominator > 1 else "")
    if rational(re) == 0:
        return t
    return _number_text(re) + (" - " + t[1:] if t[:1] == "-" else " + " + t)


def _wrapped(s, tight):
    """s in parentheses unless it is one name, number or call: tight, as the base of a power"""
    depth = 0
    for i, c in enumerate(s):
        if c in "([":
            depth += 1
        elif c in ")]":
            depth -= 1
        elif not depth and (c in "+-*/ " or tight and c == "^"):
            return "(%s)" % s
    return s


def power_text(b, e):
    if e == 1:
        return b
    return "%s^%s" % (b, e if e.denominator == 1 and e > 0 else "(%s)" % e)


def units_text(units):
    """a product of powers of units, a list of (name, exponent), as the pages show it: [N]*[m], [m]/[s]^2, ([kg]*[m])/[s]^2"""
    up = [power_text("[%s]" % n, e) for n, e in units if e > 0]
    down = [power_text("[%s]" % n, -e) for n, e in units if e < 0]
    if not down:
        return "*".join(up)
    u = "1" if not up else up[0] if len(up) == 1 else "(%s)" % "*".join(up)
    return "%s/%s" % (u, down[0] if len(down) == 1 else "(%s)" % "*".join(down))


def _factors(e):
    """a product or power as (number, [(base, exponent)], [(unit, exponent)])"""
    k, ops = parts(e)
    q, rest, units = Fraction(1), [], []
    for f in ops if k == "product" else [e]:
        r = rational(f)
        if r is not None:
            q *= r
            continue
        kind, two = parts(f)
        if kind == "number" and "I" in str(f) and rational(f.real_part()) == 0 and rational(f.imag_part()) is not None:
            q *= rational(f.imag_part())
            rest.append((_x.I, Fraction(1)))
            continue
        base, x = (two[0], rational(two[1])) if kind == "power" else (f, Fraction(1))
        if x is None:
            base, x = f, Fraction(1)
        n = name_of(base)
        if is_unit_name(n):
            units.append((n[1:-1], x))
        else:
            rest.append((base, x))
    return q, rest, sorted(units)


def _base_text(b, x):
    k, ops = parts(b)
    if k == "power" and str(ops[0]) == "e" and x == 1:
        return "exp(%s)" % text(ops[1])
    t = text(b)
    if x == 1:
        return "(%s)" % t if k == "sum" or k == "number" and " " in t else t
    return power_text(_wrapped(t, True), x)


def text(e):
    """an element as the Command Window writes it"""
    if type(e) is Rel:
        return "%s %s %s" % (text(e.l), e.op, text(e.r))
    k, ops = parts(e)
    if k == "number":
        return _number_text(e)
    if k == "symbol":
        return str(e)
    if k == "sum":
        terms = sorted(((_order(t), text(t)) for t in ops))
        out = terms[0][1]
        for _, t in terms[1:]:
            out += " - " + t[1:] if t[:1] == "-" else " + " + t
        return out
    if k == "power":
        x = rational(ops[1])
        if str(ops[0]) == "e":
            return "exp(%s)" % text(ops[1])
        if x is None:
            return "%s^%s" % (_wrapped(text(ops[0]), True), _wrapped(text(ops[1]), True))
    if k in ("product", "power"):
        return _product_text(*_factors(e))
    return "%s(%s)" % (_FUNCTIONS.get(k, k), ", ".join(text(o) for o in ops))


def _product_text(q, rest, units):
    sign, q = ("-", -q) if q < 0 else ("", q)
    up = [_base_text(b, x) for b, x in rest if x > 0 or parts(b)[0] == "number" and rational(b) is None and x == 1]
    down = [_base_text(b, -x) for b, x in rest if x < 0]
    for i, t in enumerate(up):
        if t[:1] == "-":    # (a negative decimal)
            sign, up[i] = ("" if sign else "-"), t[1:]
            break
    if up:
        up.sort(key=lambda t: not t[:1].isdigit())
    if q.numerator != 1:
        up.insert(0, str(q.numerator))
    if q.denominator != 1:
        down.insert(0, str(q.denominator))
    c = "*".join(up)
    if down:
        c = "%s/%s" % ("(%s)" % c if len(up) > 1 else c or "1", down[0] if len(down) == 1 else "(%s)" % "*".join(down))
    if not units:
        return sign + (c or "1")
    u = units_text(units)
    if "/" in u:
        if not c and u[:2] != "1/":
            c = "1"
        if c:
            u = "(%s)" % u
    if not c:
        return sign + u
    return "%s%s*%s" % (sign, "(%s)" % c if down else c, u)


def _order(t):
    """where a term stands in a sum: by its units, then by falling degree, numbers last"""
    if rational(t) is not None or parts(t)[0] == "number":
        return "", 1, ""
    _, rest, units = _factors(t)
    deg = sum((x for b, x in rest if name_of(b) is not None), Fraction(0))
    return units_text(units), -deg, "*".join(sorted(text(b) for b, _ in rest))


# ------------------------------------------------------------------ the class


class Sym(ValueObj):
    """a symbolic array: a, its elements"""
    __slots__ = ("a", "shape")
    mclass = "sym"

    def __init__(self, items, shape=(1, 1)):
        self.a = np.empty(len(items), dtype=object)
        for k, e in enumerate(items):
            self.a[k] = e
        self.shape = _m._canon_dims(shape)

    def _like(self, items, shape):
        return Sym(list(items), shape)

    def copy(self):
        return Sym(list(self.a), self.shape)

    @property
    def fill(self):
        return ZERO

    def convert(self, v):
        return Sym(*elements(v))

    def texts(self, fmt=None):
        if fmt is not None:
            raise _err("A symbolic array has no format to convert it with.")
        return [text(e) for e in self.a]

    def elem_text(self):
        return text(self.a[0])

    def brief(self, in_cell):
        s = self.elem_text() if len(self.a) == 1 else "%s sym" % _m._dimstr(self.shape)
        return "[%s]" % s if in_cell or len(self.a) != 1 else s

    def blocks(self):
        d = self.shape
        if not len(self.a):
            return [], ["Empty sym: %s" % "-by-".join("%d" % k for k in d)], False
        ts = self.texts()
        if len(ts) == 1:
            return [], [ts[0]], False
        rows, cols = d
        w = [max(len(t) for t in ts[j * rows:(j + 1) * rows]) for j in range(cols)]
        return [], ["\n".join("[%s]" % ", ".join(ts[j * rows + i].rjust(w[j]) for j in range(cols)) for i in range(rows))], False

    def getprop(self, name):
        raise _err("Dot indexing is not supported for variables of this type.")

    def setprop(self, name, v):
        raise _err("Unable to perform assignment because dot indexing is not supported for variables of this type.")

    def equal(self, other, nan_equal):
        if type(other) is not Sym:
            if _istext(other) or not _m._isnumlike(other):
                return False
            other = Sym(*elements(other))
        return self.shape == other.shape and all(same(a, b) for a, b in zip(self.a, other.a))

    def operator(self, name, a, b):
        return operate(name, a, b)

    def conjugated(self):
        """for A': the conjugate of each element"""
        return Sym([conjugate(e) for e in self.a], self.shape)


# (reshape, permute and the like move its elements)
_m._DATE_CLASSES.append("sym")


def scalar(e):
    return Sym([e])


def _positive_units(es):
    """expressions with positive variables in the place of their units, which the engine then knows to be real; the way
    back; and those variables, to be forgotten after use"""
    unit = [symbol(n) for n in sorted({n for e in es for n in names_in(e) if is_unit_name(n)})]
    stand = [_x.SR.var("sagebrush_unit_%d" % i) for i in range(len(unit))]
    for v in stand:
        _x.assume(v > 0)
    there, back = dict(zip(unit, stand)), dict(zip(stand, unit))
    return [e.subs(there) if unit else e for e in es], (lambda e: e.subs(back) if unit else e), stand


def _of_complex(method, e):
    """conjugate, real_part or imag_part of an expression: a unit is real, and so is a variable assumed real; of
    another variable x it is conj(x), real(x) or imag(x)"""
    (f,), back, stand = _positive_units([e])
    try:
        return back(getattr(f, method)())
    finally:
        for v in stand:
            _x.forget(v)


def conjugate(e):
    if type(e) is Rel:
        r = Rel(e.op, conjugate(e.l), conjugate(e.r))
        if e.op not in ("==", "~=") and not same(r, e):
            raise refused("The complex conjugate of an inequality")
        return r
    return _of_complex("conjugate", e)


def settled(e):
    """an expression in which units have come into conj, real, imag or abs (subs), with these taken again: conj([m]) is [m]"""
    if type(e) is Rel:
        return each(settled, e)
    k, ops = parts(e)
    if not ops or not units_in(e):
        return e
    new = [settled(o) for o in ops]
    if k in ("conjugate", "real_part", "imag_part"):
        return _of_complex(k, new[0])
    if k == "abs":
        import _matlab_fn.symbolic_units as u
        return u.size_of(new[0])
    if all(a._s == b._s for a, b in zip(new, ops)):
        return e
    if k in ("sum", "product"):
        return (total if k == "sum" else product)(new)
    return new[0] ** new[1] if k == "power" else e.operator()(*new)


def _pow(a, b):
    if type(a) is Rel or type(b) is Rel:
        raise _err("An equation can't be raised to a power.")
    if units_in(b):
        raise _err("The exponent %s has a unit: an exponent must be a number." % text(b))
    try:
        return a ** b
    except ZeroDivisionError:
        raise _err("Division by zero.")


def _divide(a, b):
    try:
        return a / b
    except ZeroDivisionError:
        raise _err("Division by zero.")


_ARITHMETIC = {"plus": lambda a, b: a + b, "minus": lambda a, b: a - b, "times": lambda a, b: a * b, "rdivide": _divide,
               "ldivide": lambda a, b: _divide(b, a), "power": _pow}


def _combined(name, x, y):
    """an operator on two elements; on an equation and a number, or two equations, side by side"""
    f = _ARITHMETIC[name]
    if type(x) is not Rel and type(y) is not Rel:
        try:
            return f(x, y)
        except RuntimeError:
            raise refused("Arithmetic with Inf and a symbolic value")
    if name == "power":
        return f(x, y)
    a, b = [(e.op, e.l, e.r) if type(e) is Rel else (None, e, e) for e in (x, y)]
    ops = {a[0], b[0]} - {None}
    if ops != {"=="} and not (len(ops) == 1 and name == "plus"):
        raise refused("Arithmetic with an inequality, but for adding to both sides,")
    return Rel(ops.pop(), f(a[1], b[1]), f(a[2], b[2]))


def operate(name, a, b):
    if name in ("uminus", "uplus"):
        if name == "uplus":
            return a.copy()
        return Sym([_combined("times", number(-1), e) for e in a.a], a.shape)
    if name == "colon":
        raise refused("A range of symbolic values")
    if name in ("and", "or", "not", "xor"):
        raise refused("The operator %s for symbolic values" % _SYMBOLS.get(name, name))
    for v in (a, b):
        if type(v) is not Sym and (_istext(v) or not _m._isnumlike(v)):
            raise _err("Operator '%s' is not supported for operands of type '%s' and '%s'." % (_SYMBOLS.get(name) or _RELATIONS.get(name, name), _m.class_(a), _m.class_(b)))
    A, da = elements(a)
    B, db = elements(b)
    if name in _RELATIONS:
        if any(type(e) is Rel for e in A + B):
            raise _err("An equation can't be compared with another value: use isequal to compare two equations.")
        pairs, d = _m._str_pairs(A, da, B, db)
        return Sym([Rel(_RELATIONS[name], x, y) for x, y in pairs], d)
    if name == "mtimes":
        if len(A) == 1 or len(B) == 1:
            name = "times"
        else:
            return _matrix_product(A, da, B, db)
    elif name == "mrdivide":
        if len(B) != 1:
            raise refused("Division by a symbolic matrix")
        name = "rdivide"
    elif name == "mldivide":
        if len(A) != 1:
            raise refused("Solving a linear system with \\ and symbolic values")
        name = "ldivide"
    elif name == "mpower":
        if len(A) == len(B) == 1:
            name = "power"
        else:
            n = rational(B[0]) if len(B) == 1 else None
            if n is None or n.denominator != 1 or n < 1 or len(da) != 2 or da[0] != da[1]:
                raise refused("A power of a symbolic matrix, but for a positive whole one of a square matrix,")
            r = p = Sym(A, da)
            for bit in bin(int(n))[3:]:
                r = _matrix_product(list(r.a), da, list(r.a), da)
                if bit == "1":
                    r = _matrix_product(list(r.a), da, list(p.a), da)
            return r
    if name not in _ARITHMETIC:
        raise refused("The operator %s for symbolic values" % name)
    pairs, d = _m._str_pairs(A, da, B, db)
    return Sym([_combined(name, x, y) for x, y in pairs], d)


def _matrix_product(A, da, B, db):
    if len(da) != 2 or len(db) != 2 or da[1] != db[0]:
        raise _err("Incorrect dimensions for matrix multiplication. Check that the number of columns in the first matrix matches the number of rows in the second matrix. To operate on each element of the matrix individually, use TIMES (.*) for elementwise multiplication.", "MATLAB:innerdim")
    if any(type(e) is Rel for e in A + B):
        raise refused("A matrix product with equations")
    n, k, m = da[0], da[1], db[1]
    return Sym([total(A[l * n + i] * B[j * k + l] for l in range(k)) for j in range(m) for i in range(n)], (n, m))


# ------------------------------------------------------------------ making symbolic values

_SETS = ("real", "positive", "integer", "rational")


def _variable(name, sets):
    v = symbol(name)
    _x.forget(v)
    for s in sets:
        if s == "positive":
            _x.assume(v > 0)
        elif s != "clear":
            _x.assume(v, s)
    return v


@bs("sym")
def sym_(x, *rest):
    """sym(x): a symbolic variable for a name, a symbolic number for a number (0.1 is 1/10), or the text of one, exactly;
    sym(name, [m n]) names the elements of an array"""
    words = [_text(r).lower() for r in rest if _istext(r)]
    sizes = [r for r in rest if not _istext(r)]
    if type(x) is Sym:
        if rest:
            raise refused("sym of a symbolic value with options")
        return x.copy()
    if not _istext(x) and type(x) is not StrArr:
        if words not in ([], ["r"], ["f"]) or sizes:
            raise refused("sym with the flag '%s'" % (words + [""])[0])
        if words == ["f"]:
            if not _m._isnumlike(x):
                elements(x)     # (the error)
            return Sym([_bits(v) for v in _m._farr(x).reshape(-1).tolist()], _m._dims(x))
        return Sym(*elements(x))
    if type(x) is StrArr:
        return Sym([_from_text(s) for s in x.a], x.shape)
    if [w for w in words if w not in _SETS + ("clear",)]:
        raise _err("sym: the assumptions are 'real', 'positive', 'integer', 'rational' and 'clear'.")
    name = _text(x)
    if not sizes:
        if not words:
            return scalar(_from_text(name))
        if not _valid_name(name):
            raise _err("sym: '%s' is not a valid variable name." % name)
        return scalar(_variable(name, words))
    d = [int(v) for v in _m._farr(sizes[0]).reshape(-1).tolist()]
    d = d * 2 if len(d) == 1 else d
    if len(sizes) > 1 or len(d) != 2 or min(d) < 0:
        raise refused("sym(name, size) with a size that isn't n or [m n]")
    if not _valid_name(name.replace("%d", "")):
        raise _err("sym: '%s' is not a valid name for the elements of an array." % name)
    out = []
    for j in range(d[1]):
        for i in range(d[0]):
            k = ["%d" % (max(i, j) + 1)] if 1 in d else ["%d" % (i + 1), "%d" % (j + 1)]
            if "%d" in name:
                if name.count("%d") != len(k):
                    raise _err("sym: the name must have a %%d for each dimension of the array, %d here." % len(k))
                n = name
                for t in k:
                    n = n.replace("%d", t, 1)
            else:
                n = name + "_".join(k)
            out.append(_variable(n, words))
    return Sym(out, tuple(d))


@bi("syms")
def syms_(nargout, *names):
    """syms x y: symbolic variables, without assumptions, or with those named after them (real, positive, integer,
    rational)"""
    ws = [_text(n) for n in names]
    sets = []
    while ws and ws[-1] in _SETS + ("clear",):
        sets.append(ws.pop())
    if not ws:
        raise refused("syms without the names of variables")
    for w in ws:
        if "(" in w:
            raise refused("syms %s, a symbolic function," % w)
        if not _valid_name(w):
            raise _err("syms: '%s' is not a valid variable name." % w)
    if nargout != len(ws):
        raise refused("syms with names that aren't written as words")
    return [scalar(_variable(w, sets)) for w in ws]


@overload(Sym, "symvar")
def symvar_(nargout, x):
    """symvar(x): the symbolic variables in x, a row in alphabetical order (units are none)"""
    vs = sorted({n for e in elements(x, "symvar")[0] for n in names_in(e) if not is_unit_name(n)})
    return Sym([symbol(n) for n in vs], (1, len(vs)))


@bs("lhs")
def lhs_(eqn):
    """lhs(eqn): the left side of an equation"""
    return _side(eqn, "lhs", "l")


@bs("rhs")
def rhs_(eqn):
    """rhs(eqn): the right side of an equation"""
    return _side(eqn, "rhs", "r")


def _side(eqn, name, which):
    if type(eqn) is not Sym or any(type(e) is not Rel for e in eqn.a):
        raise _err("%s: the argument must be a symbolic equation." % name)
    return Sym([getattr(e, which) for e in eqn.a], eqn.shape)


# ------------------------------------------------------------------ numbers out of symbolic ones


def _refuse_names(e, name):
    if type(e) is Rel:
        raise _err("%s: an equation is not a number." % name)
    ns = names_in(e)
    us = sorted(n for n in ns if is_unit_name(n))
    if us:
        raise _err("%s: %s has the unit %s. Take the number out first, with separateUnits." % (name, text(e), us[0]))
    if ns:
        raise _err("%s: %s contains the symbolic variable %s, which has no value." % (name, text(e), sorted(ns)[0]))


def to_float(e, name="double"):
    _refuse_names(e, name)
    q = rational(e)
    if q is not None:
        try:
            return q.numerator / q.denominator
        except OverflowError:
            return float("inf") if q > 0 else float("-inf")
    try:
        return float(e.n(digits=25))
    except (TypeError, ValueError):
        return complex(e.n(digits=25))


@overload(Sym, "single")
def single_(nargout, x):
    """single(x): the numbers of a symbolic array, each the nearest one of single precision"""
    def nearest(v, q):
        # (v is q to double precision; halfway between two singles, the side q is on decides)
        s = np.float32(v)
        if q is not None and np.isfinite(s):
            for t in (np.nextafter(s, np.float32(-np.inf)), np.nextafter(s, np.float32(np.inf))):
                if np.isfinite(t) and abs(Fraction(float(t)) - q) < abs(Fraction(float(s)) - q):
                    s = t
        return s
    with np.errstate(over="ignore", under="ignore"):
        vs = [np.complex64(v) if type(v) is complex else nearest(v, rational(e)) for v, e in ((to_float(e, "single"), e) for e in x.a)]
    a = np.array(vs, dtype=np.complex64 if any(type(v) is np.complex64 for v in vs) else np.float32)
    return _m._box(a.reshape(_m._stored(x.shape)))


@overload(Sym, "double")
def double_(nargout, x):
    """double(x): the numbers of a symbolic array"""
    vs = [to_float(e) for e in x.a]
    a = np.array(vs, dtype=np.complex128 if any(type(v) is complex for v in vs) else np.float64)
    return _m._box(a.reshape(_m._stored(x.shape)))


@overload(Sym, "char")
def char_(nargout, x):
    """char(x): the text of a symbolic scalar"""
    if len(x.a) != 1:
        raise refused("char of a symbolic array")
    return Char(text(x.a[0]))


@overload(Sym, "string")
def string_(nargout, x):
    """string(x): the text of each element"""
    return _m._strarr(x.texts(), x.shape)


@bi("digits")
def digits_(nargout, d=None):
    """digits(d): vpa computes with d significant digits from now on (32 at first); digits shows how many"""
    if d is None:
        if nargout:
            return float(_digits[0])
        _m._write("\nDigits = %d\n\n" % _digits[0])
        return NOVAL
    old = _digits[0]
    _digits[0] = _count(d, "digits")
    return float(old) if nargout else NOVAL


def _count(d, name):
    n = to_float(d.a[0], name) if type(d) is Sym and len(d.a) == 1 else _m._scalar(d)
    if not (n == int(n) and 1 < n < 2 ** 29):
        raise _err("%s: the number of digits must be a whole number greater than 1." % name)
    return int(n)


def approximate(e, d):
    """e with its numbers to d digits; exponents that are whole stay so"""
    if not e.variables():
        return number(e.n(digits=d))
    k, ops = parts(e)
    if k == "symbol":
        return e
    if k == "sum":
        return total(approximate(o, d) for o in ops)
    if k == "product":
        return product(approximate(o, d) for o in ops)
    if k == "power":
        x = rational(ops[1])
        if str(ops[0]) == "e":
            return _x.exp(approximate(ops[1], d))
        return approximate(ops[0], d) ** (ops[1] if x is not None else approximate(ops[1], d))
    return e.operator()(*[approximate(o, d) for o in ops])


@bs("vpa")
def vpa_(x, d=None):
    """vpa(x, d): x with its numbers to d significant digits (those of digits, 32 at first)"""
    n = _digits[0] if d is None else _count(d, "vpa")
    es, shape = elements(x, "vpa")
    return Sym([each(lambda e: approximate(e, n), e) for e in es], shape)


# ------------------------------------------------------------------ functions of elements


def _of_elements(names):
    for name in names:
        f = (lambda e: e ** HALF) if name == "sqrt" else getattr(_x, {"asin": "arcsin", "acos": "arccos", "atan": "arctan", "asinh": "arcsinh", "acosh": "arccosh", "atanh": "arctanh"}.get(name, name))

        def g(nargout, x, *more, f=f, name=name):
            if more:
                raise refused("%s of a symbolic value with more arguments" % name)
            if any(type(e) is Rel for e in x.a):
                raise refused("%s of an equation" % name)
            return Sym([f(e) for e in x.a], x.shape)
        g.__doc__ = "%s of each element of a symbolic array" % name
        overload(Sym, name)(g)


_of_elements(["sqrt", "exp", "log", "sin", "cos", "tan", "sinh", "cosh", "tanh", "asin", "acos", "atan", "asinh", "acosh", "atanh"])


def _not_symbolic(name, instead):
    def g(nargout, *args):
        raise refused("%s of a symbolic value%s" % (name, instead))
    g.__doc__ = "%s has no version for symbolic values yet: refused in words" % name
    overload(Sym, name)(g)


for _n in ("factor", "mod", "rem", "det", "inv", "rank", "trace", "norm", "cross", "dot", "max", "min", "sort", "round", "floor", "ceil", "fix", "mean"):
    _not_symbolic(_n, " (of its numbers: %s(double(x)))" % _n)
for _n in ("sprintf", "fprintf", "num2str"):
    _not_symbolic(_n, " (give it double(x), or char(x) for the text)")


# (their pages name numeric matrices only, so what they say of symbolic ones isn't known)
_not_symbolic("ishermitian", " (isequal(A, A') compares a matrix with its complex conjugate transpose)")
_not_symbolic("issymmetric", " (isequal(A, A.') compares a matrix with its transpose)")


def _parts_of_complex(name, method):
    def g(nargout, x):
        if any(type(e) is Rel for e in x.a):
            raise refused("%s of an equation" % name)
        return Sym([_of_complex(method, e) for e in x.a], x.shape)
    g.__doc__ = "%s of each element of a symbolic array; units are real" % name
    overload(Sym, name)(g)


for _n, _f in (("conj", "conjugate"), ("real", "real_part"), ("imag", "imag_part")):
    _parts_of_complex(_n, _f)


@overload(Sym, "abs")
def abs_(nargout, x):
    """abs(x): the sizes of quantities; a unit is positive"""
    import _matlab_fn.symbolic_units as u
    return Sym([u.size_of(e) for e in x.a], x.shape)


def _along(x, dim, f, name):
    if type(x) is not Sym or type(dim) is Sym:
        raise refused("%s with a symbolic value as the dimension" % name)
    if len(x.shape) != 2:
        raise refused("%s of a symbolic array with more than two dimensions" % name)
    if any(type(e) is Rel for e in x.a):
        raise refused("%s of equations" % name)
    m, n = x.shape
    dim = (2 if m == 1 else 1) if dim is None else _m._scalar(dim)
    if dim == 1:
        return Sym([f(x.a[j * m:(j + 1) * m]) for j in range(n)], (1, n))
    if dim == 2:
        return Sym([f(x.a[i::m]) for i in range(m)], (m, 1))
    raise refused("%s along that dimension of a symbolic array" % name)


@overload(Sym, "sum")
def sum_(nargout, x, dim=None):
    """sum(x, dim) of a symbolic array"""
    return _along(x, dim, total, "sum")


@overload(Sym, "prod")
def prod_(nargout, x, dim=None):
    """prod(x, dim) of a symbolic array"""
    return _along(x, dim, product, "prod")


def _the_variable(es, name):
    """the variable meant when none is named: the only one, or x"""
    vs = sorted({n for e in es for n in names_in(e) if not is_unit_name(n)})
    if len(vs) == 1 or "x" in vs:
        return "x" if "x" in vs else vs[0]
    raise _err("%s: %s. Name the variable." % (name, "there is no symbolic variable" if not vs else "there are several symbolic variables, " + ", ".join(vs)))


def _differentiable(e, vs):
    """refuse the derivative of conj, real, imag or abs of an expression with one of the variables vs that isn't
    assumed real: there is none"""
    k, ops = parts(e)
    if k in ("conjugate", "real_part", "imag_part", "abs"):
        for v in vs:
            if str(v) in names_in(e) and not (k == "abs" and v.is_real() and ops[0].is_real()):
                raise refused("diff of %s by %s" % (text(e), v) + (", which isn't assumed real (syms %s real)," % v if not v.is_real() else ""))
    for o in ops:
        _differentiable(o, vs)


@overload(Sym, "diff")
def diff_(nargout, f, *args):
    """diff(f, x, n): the derivative of a symbolic expression"""
    if type(f) is not Sym or any(type(e) is Rel for e in f.a):
        raise refused("diff of an equation, or of numbers by a symbolic variable,")
    n, vs = None, []
    for a in args:
        if type(a) is Sym and len(a.a) == 1 and rational(a.a[0]) is None:
            vs.append(name_of(a.a[0]))
            if vs[-1] is None or is_unit_name(vs[-1]):
                raise _err("diff: %s is not a symbolic variable." % text(a.a[0]))
        elif n is not None:
            raise refused("diff with two numbers")
        else:
            n = to_float(one(a, "diff"))
            if not (n >= 0 and n % 1 == 0):
                raise _err("diff: the order of the derivative must be a nonnegative integer.")
    if n is not None and len(vs) > 1:
        raise refused("diff with several variables and an order")
    vs = [symbol(v) for v in vs or [_the_variable(f.a, "diff")]]
    for e in f.a:
        _differentiable(e, vs)
    out = list(f.a)
    for v in vs if n is None else itertools.repeat(vs[0], int(n)):
        out = [e.diff(v) for e in out]
        if all(rational(e) == 0 for e in out):
            break
    return Sym(out, f.shape)


@bs("expand")
def expand_(x):
    """expand(x): products of sums multiplied out"""
    es, shape = elements(x, "expand")
    return Sym([each(lambda e: e.expand(), e) for e in es], shape)


@bs("simplify")
def simplify_(x, *options):
    """simplify(x): a simpler form; terms whose units have the same dimension are joined in one unit, which Sagebrush
    chooses (unitConvert for a unit of your own)"""
    if options:
        raise refused("simplify with options")
    import _matlab_fn.symbolic_units as u
    es, shape = elements(x, "simplify")
    return Sym([u.simplified(e) for e in es], shape)


# ------------------------------------------------------------------ subs


def _listed(v, name):
    """the values of an argument of subs, one for each thing replaced: a symbolic or numeric array, or a cell array"""
    if type(v) is Cell:
        return [one(x, name) if not _istext(x) else _from_text(_text(x)) for x in v.a], v.shape
    if _istext(v):
        return [_from_text(_text(v))], (1, 1)
    return elements(v, name)


def replace(e, old, new):
    try:
        return settled(each(lambda t: t.subs(dict(zip(old, new))), e))
    except ZeroDivisionError:
        raise _err("subs: division by zero.")


@bs("subs")
def subs_(s, *args):
    """subs(s, old, new): s with new for old, all at the same time, units too; subs(s, new) for the only variable"""
    es, shape = elements(s, "subs")
    if not args or len(args) > 2:
        raise refused("subs without the new value")
    new, dn = _listed(args[-1], "subs")
    old = _listed(args[0], "subs")[0] if len(args) == 2 else [symbol(_the_variable(es, "subs"))]
    if any(type(e) is Rel for e in old + new):
        raise refused("subs of an equation for another value")
    if len(old) == len(new):
        return Sym([replace(e, old, new) for e in es], shape)
    if len(old) == 1 and len(es) == 1:
        return Sym([replace(es[0], old, [n]) for n in new], dn)
    if len(new) == 1:
        return Sym([replace(e, old, new * len(old)) for e in es], shape)
    raise _err("subs: %d values for %d things to replace." % (len(new), len(old)))


# ------------------------------------------------------------------ solve


def _solutions(eqs, names):
    """the solutions of equations l - r = 0 (expressions) for the names, as dicts; a unit is not 0"""
    vs = [symbol(n) for n in names]
    # (every unit is positive: a stand-in with that assumption, for this call)
    eqs, back, stand = _positive_units(eqs)
    try:
        fixed = [e for e in eqs if not names_in(e) & set(names)]
        if any(e._s != ZERO._s and (rational(e) is not None or not names_in(e) - {str(v) for v in stand}) for e in fixed):
            return []
        eqs = [e for e in eqs if e._s != ZERO._s]
        if not eqs:
            raise refused("solve for equations with infinitely many solutions")
        try:
            found = _x.solve([e == ZERO for e in eqs], vs)
        except NotImplementedError:
            raise refused("solve for these equations")
        out = []
        for f in found:
            f = f if isinstance(f, (list, tuple)) else [f]
            # (what holds only if a parameter has a special value isn't in solve's answer without ReturnConditions)
            conds = [c for r in f if isinstance(r, _x.Solution) for c in r.conditions()]
            if any(c._s[:2] == "R=" for c in conds):
                continue
            if conds:
                raise refused("solve for equations whose solution holds only under a condition on the other variables")
            d = {}
            for r in f:
                n = name_of(r.lhs()) if r.is_relational() else None
                if n not in names or n in d or set(names) & names_in(r.rhs()):
                    raise refused("solve for these equations, which have no solution in a formula,")
                d[n] = r.rhs()
            if len(d) != len(names):
                raise refused("solve for equations with infinitely many solutions")
            known = {n for e in eqs for n in names_in(e)}
            for v in d.values():
                if names_in(v) - known:
                    raise refused("solve for equations with infinitely many solutions")
            out.append({n: back(v) for n, v in d.items()})
        return out
    finally:
        for v in stand:
            _x.forget(v)


@bi("solve")
def solve_(nargout, eqns, *args):
    """solve(eqn, x): the solutions of an equation, a column; solve(eqns, vars): a structure of them, or an output for
    each variable.  Units in the equations are symbols that aren't 0"""
    import _matlab_fn.symbolic_units as u
    if any(_istext(a) for a in args):
        raise refused("solve with options")
    es = elements(eqns, "solve")[0]
    if any(type(e) is Rel and e.op != "==" for e in es):
        raise refused("solve of an inequality")
    given = [e for a in args for e in elements(a, "solve")[0]]
    names = [name_of(e) for e in given]
    for n, e in zip(names, given):
        if n is None or is_unit_name(n):
            raise _err("solve: %s is not a symbolic variable." % text(e))
    if not names:
        names = [_the_variable(es, "solve")] if len(es) == 1 else sorted({n for e in es for n in names_in(e) if not is_unit_name(n)})
    if not names or len(set(names)) != len(names):
        raise _err("solve: name the variables, each once.")
    sols = _solutions([u.one_sided(e) for e in es], names)
    cols = [Sym([d[n] for d in sols], (len(sols), 1)) for n in names]
    if nargout > 1:
        if nargout != len(names):
            raise _err("solve: %d outputs for %d variables." % (nargout, len(names)))
        return cols
    if len(names) == 1:
        return cols[0]
    order = sorted(range(len(names)), key=lambda i: names[i])
    return Struct([{names[i]: cols[i] for i in order}], (1, 1), [names[i] for i in order])
