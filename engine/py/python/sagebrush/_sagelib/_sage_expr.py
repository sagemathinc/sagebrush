"""Sage's symbolic ring: x = var('x'); diff(sin(x^2)/x, x).

An Expression is a handle on an expression of the Rust symbolic engine
(engine/sym): it holds the engine's canonical serialization, so equal
expressions have equal strings, and every operation is one stateless call
into the engine (simplification, printing, calculus, solving all happen
there).  This module only translates between Python values and the engine
and gives the results Sage's methods and printing.
"""

import math as _m
import re as _re
import struct as _struct
import weakref as _weakref
from itertools import count as _count
import types as _types
from fractions import Fraction as _Fraction
import sys as _sys
import _parents
from _parents import value_member as _member
import _display_budget
from _display_budget import _charge

try:  # the CPython package
    from _sagebrush_lib._native import sym_call as _raw
except ImportError:  # pyjs: the engine is linked into the runtime
    import _sbengine
    _raw = _sbengine.sym

_SEP = "\x1f"
_ERRORS = {"ZeroDivisionError": ZeroDivisionError, "ValueError": ValueError,
           "NotImplementedError": NotImplementedError, "TypeError": TypeError,
           "OverflowError": OverflowError, "MemoryError": MemoryError}


def _is_symbolic_function(v):
    """Whether v is a callable expression f(x) = ... (_sage_lang's
    SymbolicFunction, whose type shows as Sage's Expression)."""
    import _sage_lang
    return isinstance(v, _sage_lang.SymbolicFunction)


def _uncalled(v):
    """v, a callable expression as its expression (the relation of f > 0)."""
    return v._expr if _is_symbolic_function(v) else v


def _call(op, *args):
    q = _SEP.join((op,) + args)
    if "@aa:" in q and any(isinstance(t, _AlgebraicWire) for t in args):
        return _atoms()._algebraic_call(op, args)
    return _engine_result(q, len(args))


def _atoms():
    """The arithmetic of exact algebraic constants, outside Sage mode's start (by __import__, since _call runs at
    import too, and sage_names.py would count an import statement here as one of the start's)."""
    return __import__("_sage_expr_atoms")


def _engine(op, *args):
    return _engine_result(_SEP.join((op,) + args), len(args))


def _engine_result(q, count):
    if q.count(_SEP) != count:
        # (it would end the argument there, the rest of it dropped, #22454)
        raise ValueError("a name or text in a symbolic expression can't have the character U+001F")
    r = _raw(q).split(_SEP)
    if r[0] == "ok":
        return r[1:]
    raise _ERRORS.get(r[1], RuntimeError)(r[2] if len(r) > 2 else "symbolic engine error")


# Private engine names distinguish built-ins from calls made by function().
_BESSEL_I = "sage:bessel_I"


def _one(op, *args):
    return Expression(_call(op, *args)[0])


# ------------------------------------------------------------------ conversion

# rewritten from public sources: Sage 10.10 printed answers, DECISIONS-7, SPEC-6
class _AlgebraicWire(str):
    """Keep exact coefficients local to the expression. The engine sees
    functions of a fixed integer, so differentiation treats them as constants."""
    def __new__(cls, s, atoms):
        obj = str.__new__(cls, s)
        obj.atoms = atoms
        return obj

    def __reduce__(self):
        return _named_again, (str(self), self.atoms)

    def image(self, partly=False):
        """With radicals for the coefficients; partly: a number that has none stays."""
        rules, kept = [], {}
        for key, value in self.atoms.items():
            t = value._symbolic_()
            try:
                rules.extend((key, (_atoms()._coefficient_image(value) if t is None else _expr(t))._s))
            except NotImplementedError:
                if not partly:
                    raise
                kept[key] = value
        s = _call("subs", str(self), *rules)[0] if rules else str(self)
        return _atoms()._with_atoms(s, kept) if kept else s


def _named_again(s, atoms):
    """The wire s of another session, or a copy: its numbers under the names they have here."""
    rules = [t for key, value in atoms.items() for t in (key, _atom_s(value))]
    return _atoms()._combine("subs", _AlgebraicWire(s, atoms), *rules)


class _AtomName:
    """The private name of an algebraic number: equal numbers of one parent have the same, however they were made.

    It begins with 32 hexadecimal digits, from the nearest doubles, that put a larger real part first, then a larger
    imaginary part: the engine orders terms by the names in them, and this is Sage's order of cos(a) + cos(b)."""
    __slots__ = ("key", "number", "__weakref__")

    def __init__(self, place, value):
        self.key = "@aa:%s%x:" % (place, next(_ATOM_COUNT))
        self.key = "F%d:%s1{n1/1;}" % (len(self.key), self.key)
        self.number = type(value)(value._gen, value._c, gauss=value._gauss)  # (not value, which holds its name)

    def __reduce__(self):
        return _atom_name, (self.number,)  # (the name it has in the session that reads it)


_ATOM_COUNT = _count(1)
_ATOM_NAMES = {}   # (type, 32 digits) -> weak references to the names of the numbers with these doubles


def _atom_name(value):
    place = ""
    z = value._complex()
    for d in (z.real, z.imag):
        bits = _struct.unpack(">Q", _struct.pack(">d", d or 0.0))[0]
        place += "%016x" % (bits if bits >> 63 else (1 << 63) - 1 - bits)
    at = type(value), place
    alive = [w for w in _ATOM_NAMES.get(at, ()) if w() is not None]
    for w in alive:
        name = w()
        if name is not None and name.number._equal_value(value):
            return name
    name = _AtomName(place, value)
    if at not in _ATOM_NAMES and len(_ATOM_NAMES) >= 1000 and not len(_ATOM_NAMES) & len(_ATOM_NAMES) - 1:
        # (each time the table has doubled: without the names no expression has any more)
        for k in [k for k, ws in _ATOM_NAMES.items() if all(w() is None for w in ws)]:
            del _ATOM_NAMES[k]
    _ATOM_NAMES[at] = alive + [_weakref.ref(name)]
    return name


def _atom_s(value):
    try:
        name = value._sr_name
    except AttributeError:
        name = value._sr_name = _atom_name(value)
    return _AlgebraicWire(name.key, {name.key: value})


def _atom(s):
    return s.atoms.get(s) if isinstance(s, _AlgebraicWire) else None


def _is_poly(v):
    return hasattr(v, "_c") and hasattr(v, "variable_name") and hasattr(v, "_ring")


_SYM_NAMES = set()   # every symbol name the session made (solve(True)'s constants avoid them)


def _sym_s(name):
    _SYM_NAMES.add(name)
    return "s%d:%s" % (len(name.encode()), name)


def _float_s(v):
    return _call("float", repr(float(v)))[0]


def _bits(v):
    """The IEEE bits of the double v, in hex (the engine's float serialization)."""
    import struct
    return "%x" % struct.unpack("<Q", struct.pack("<d", float(v)))[0]


def _double_s(v):
    """An element of RDF (d) or CDF (h) as an engine number of that parent: Sage keeps it,
    printed as RDF prints (1.5*x, not RR's 1.50000000000000*x)."""
    if isinstance(v, float):
        return "d%s;" % _bits(v)
    z = complex(v)
    return "h%s,%s;" % (_bits(z.real), _bits(z.imag))


def _value_hash(v):
    """hash(v), but for an exact rational number, of whatever parent, the
    hash of the float of its value: 1/2, SR(1/2), AA(1/2) and 0.5 alike; for
    a + b*I with rational a and b, that of the complex number."""
    h = v._value_hash() if type(v).__name__ in ("RealNumberMP", "_RealLiteralMP", "ComplexNumberMP") else hash(v)
    if isinstance(v, Expression):
        v = v._h[2]
    if _algebraic(v):
        if v._gen is None:
            v = v._q()
        elif (ab := v._gaussian_coords()) is not None:
            from _sage_real import _complex_hash
            return _complex_hash(hash(_Fraction(ab[0])), hash(_Fraction(ab[1])))
    return hash(_Fraction(v)) if isinstance(v, _Fraction) else h


def _hash_form(s):
    """The serialization s with each float as its value only, for hashing: the
    parent (f RR, d RDF, g CC, h CDF) is not part of the value, so sin(x + RR(1.5))
    and sin(x + RDF(1.5)), which are equal, hash alike, as in Sage.  -0.0 is 0.0,
    and a complex float with imaginary part 0 is the real one (x + RR(1.5) ==
    x + CC(1.5)).  Names (s, F, D) are skipped by their length, which the engine
    writes in UTF-8 bytes: the walk is over bytes (a 3-byte name such as var('\\u53d8')
    was misread, the daybreak3 HASH-2)."""
    b = s.encode("utf-8")
    out, i, n, expect = [], 0, len(b), True

    def bits(t):
        return b"0" if t == b"8000000000000000" else t

    while i < n:
        c = b[i:i + 1]
        if not expect:
            out.append(c)
            expect = c == b"{"
            i += 1
            continue
        expect = False
        if c in (b"f", b"d", b"g", b"h"):
            j = b.index(b";", i)
            parts = b[i + 1:j].split(b",")
            if len(parts) == 2 and bits(parts[1]) != b"0":
                out.append(b"g" + bits(parts[0]) + b"," + parts[1] + b";")
            else:
                out.append(b"f" + bits(parts[0]) + b";")
            i = j + 1
        elif c == b"n":
            j = b.index(b";", i) + 1
            out.append(b[i:j])
            i = j
        elif c == b"m":
            # (a real of RealField(p) by its value: the precision dropped, the
            # mantissa odd, as the engine compares them)
            j = b.index(b";", i)
            out.append(b"m" + _mp_value_key(b[b.index(b":", i) + 1:j]) + b";")
            i = j + 1
        elif c == b"w":
            # (a number of ComplexField(p) by its parts' values, as "m")
            j = b.index(b";", i)
            re, im = b[i + 1:j].split(b"|")
            out.append(b"w" + _mp_value_key(re.split(b":")[1]) + b"|" + _mp_value_key(im.split(b":")[1]) + b";")
            i = j + 1
        elif c == b"z":
            j = b.index(b";", b.index(b";", i) + 1) + 1
            out.append(b[i:j])
            i = j
        elif c in (b"s", b"F", b"D"):
            k = b.index(b":", i)
            j = k + 1 + int(b[i + 1:k])
            out.append(b[i:j])
            i = j
        elif c in (b"c", b"R"):
            out.append(b[i:i + 2])
            i += 2
            expect = False
        else:
            # A or M and their count, or P: what follows is copied up to '{'
            out.append(c)
            i += 1
    return b"".join(out)

def _mp_value_key(body):
    """The value of a real's wire body (bytes) without its precision."""
    if body[:1] in (b"+", b"n") or body in (b"0", b"-0", b"-inf"):
        return body
    mh, eh = body.split(b"p")
    m, e = int(mh, 16), int(eh)
    t = (abs(m) & -abs(m)).bit_length() - 1
    return b"%xp%d" % (m >> t, e + t) if m > 0 else b"-%xp%d" % (-m >> t, e + t)


# The largest integer an expression may hold (the engine's MAX_INT_BITS):
# expressions cross into the engine as decimal text, so a larger one is
# refused before it is formatted, as CPython refuses int-to-str past its
# digit limit.
_MAX_INT_BITS = 1 << 21


def _rat_s(p, q=1):
    """The engine serialization of the rational p/q (q > 0, exact ints)."""
    bits = max(p.bit_length(), q.bit_length())
    if bits > _MAX_INT_BITS:
        raise NotImplementedError(
            "an integer of %d bits in a symbolic expression: sagebrush's "
            "symbolic ring holds integers of at most %d bits" % (bits, _MAX_INT_BITS))
    return "n%d/%d;" % (p, q)


# The elements of RR, RDF, RealField(p), CC, CDF and ComplexField(p) (by
# their classes' names, as _to_s reads RDF's); a Python float is not one
_FIELD_ELEMENTS = frozenset(("RealNumber", "RealNumberMP", "RealDoubleElement", "ComplexNumber",
                             "ComplexNumberMP", "ComplexDoubleElement"))


def _exp_in_own_field(v):
    """Whether e^v is v.exp(), an element of v's own field."""
    return any(c.__name__ in _FIELD_ELEMENTS for c in type(v).__mro__)


# The bound of the exponents t of the reals of RealField(p) an expression
# holds, 2^(t-1) <= |x| < 2^t (the engine's mpnum::MAX_EXP)
_MP_MAX_EXP = 4096


def _mp_s(v):
    """The engine serialization of an element of RealField(p): its own tag
    m (p != 53), as a double for 53 bits; NotImplementedError where the
    engine has no form for it."""
    R = v._R
    if R._rnd != "RNDN":
        raise NotImplementedError("an element of %s in a symbolic expression is not available in sagebrush yet "
                                  "(only rounding to nearest)" % (R,))
    if R._prec == 53:
        # (53 bits to nearest is RR: a double when it is one)
        f = float(v)
        from _sage_real import RealField_
        if v._special is None and RealField_(53, "RNDN")(f) != v:
            raise NotImplementedError("%s, an element of RR past the double range, has no symbolic form in sagebrush yet" % (v,))
        return _float_s(f)
    if v._special is not None:
        body = {"+inf": "+inf", "-inf": "-inf", "nan": "nan"}[v._special]
    elif not v._m:
        body = "-0" if v._neg else "0"
    else:
        if abs(v._e + abs(v._m).bit_length()) > _MP_MAX_EXP:
            raise NotImplementedError("%s: a real number of absolute value at least 2^%d or less than 2^-%d in a "
                                      "symbolic expression is not available in sagebrush yet" % (v, _MP_MAX_EXP, _MP_MAX_EXP + 1))
        body = ("-%xp%d" if v._m < 0 else "%xp%d") % (abs(v._m), v._e)
    return "m%d:%s;" % (R._prec, body)


def _mp_value(w):
    """The element of RealField(p) of a wire form "p:body" (the engine's)."""
    from _sage_real import RealField, RealNumberMP
    p, body = w.split(":")
    R = RealField(int(p))
    if body in ("+inf", "-inf", "nan"):
        return RealNumberMP(R, 0, 0, body)
    if body in ("0", "-0"):
        return RealNumberMP(R, 0, 0, None, body == "-0")
    mh, eh = body.split("p")
    return RealNumberMP(R, int(mh, 16), int(eh))


def _mpc_s(v):
    """The engine serialization of an element of ComplexField(p): its own
    tag w (p != 53), the parts' bodies as _mp_s writes them; a complex of CC
    for 53 bits."""
    C = v.parent()
    if C._prec == 53:
        z = complex(float(v.real()), float(v.imag()))
        for x, y in ((v.real(), z.real), (v.imag(), z.imag)):
            if x._special is None and float(y) in (float("inf"), float("-inf")):
                raise NotImplementedError("%s, an element of CC past the double range, has no symbolic form in sagebrush yet" % (v,))
        return "g%s,%s;" % (_bits(z.real), _bits(z.imag))
    return "w%s|%s;" % (_mp_s(v.real())[1:-1], _mp_s(v.imag())[1:-1])


def _mpc_value(w):
    """The element of ComplexField(p) of a wire form "p:body|p:body"."""
    from _sage_real import ComplexField, ComplexNumberMP
    a, b = w.split("|")
    re, im = _mp_value(a), _mp_value(b)
    return ComplexNumberMP(ComplexField(re._R._prec), re, im)


def _inexact(v):
    """Whether a value of _py_number is a floating-point number."""
    return isinstance(v, (float, complex)) or type(v).__name__ in ("RealNumberMP", "ComplexNumberMP")


def _to_s(v):
    """The engine serialization of a Python value, or None."""
    if isinstance(v, Expression):
        return v._s
    if isinstance(v, int):
        return _rat_s(int(v))
    if isinstance(v, _Fraction):
        # exact ints first: formatting an int subclass must not round it
        return _rat_s(int(v.numerator), int(v.denominator))
    if type(v).__name__ in ("RealDoubleElement", "ComplexDoubleElement"):
        return _double_s(v)
    if type(v).__name__ == "RealNumberMP":
        return _mp_s(v)
    if type(v).__name__ == "ComplexNumberMP":
        return _mpc_s(v)
    if type(v).__name__ == "_WideComplex":
        # (the engine's complex numbers of 53 bits are pairs of doubles)
        raise NotImplementedError("%s, an element of CC past the double range, has no symbolic form in sagebrush yet" % (v,))
    if isinstance(v, float):
        if _rr_args((v,)) == 2:
            # (the engine's real numbers are doubles)
            raise NotImplementedError("%s, an element of RR past the double range, has no symbolic form in sagebrush yet" % (v,))
        return _float_s(v)
    if isinstance(v, complex):
        # (an element of CC stays one with imaginary part 0: it meets RDF as CC)
        return "g%s,%s;" % (_bits(v.real), _bits(v.imag))
    if type(v).__name__ == "_SeriesPolynomial":
        return None
    if type(v).__name__ == "FractionFieldElement":
        R = v._num.parent()
        if R.characteristic() or R.base_ring() is SR_parent or type(v._num).__name__ == "_SeriesPolynomial":
            return None  # (no symbolic form; over SR the ring's variable is not the symbol)
        return (_expr(v._num) / _expr(v._den))._s
    if _is_poly(v):
        if (type(v).__name__ == "Polynomial_ff" and v._over_residues()
                or type(v).__name__ == "_TowerPolynomial" and v.parent().characteristic()):
            return None  # (positive characteristic has no symbolic form)
        t, r = Expression(_sym_s(v.variable_name())), Expression("n0/1;")
        for i, c in enumerate(v._c):
            if c != 0:
                k = type(c).__name__
                r = r + (SR_parent(c._num) / SR_parent(c._den) if k == "MFraction" else SR_parent(c) if k == "MPolynomial" else _expr(c)) * t ** i
        return r._s
    sr = getattr(v, "_symbolic_", None)
    if sr is not None:
        return _to_s(sr())
    if _is_symbolic_function(v):
        return None  # (pi*d for d(x) = 2 is d's: x |--> 2*pi)
    if hasattr(v, "numerator") and hasattr(v, "denominator"):
        if type(v).__name__ == "_Cusp":
            return None  # (a point of P^1(QQ), no number: oo == Cusp(1/2) is False)
        try:
            p, q = v.numerator, v.denominator
            p, q = (p() if callable(p) else p), (q() if callable(q) else q)
            return _rat_s(int(p), int(q)) if int(q) > 0 else None
        except (TypeError, ValueError):
            return None
    return None


# Sage's named constants that the engine has no symbol for: its string parser reads them as constants
_NAMED_CONSTANTS = frozenset(("golden_ratio", "catalan", "khinchin", "glaisher", "twinprime", "mertens"))


def _named_constants(e):
    """A parsed e with Sage's named constants as their exact values, or
    refused by name where there is no closed form here; never as free
    variables.  A name the user declared, var('catalan'), is their variable.

    EXAMPLES::

        sage: SR('golden_ratio')  # sagebrush only
        1/2*sqrt(5) + 1/2
        sage: SR('khinchin')  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: the constant khinchin is not available in sagebrush yet (var('khinchin') makes a variable of that name)
    """
    found = _NAMED_CONSTANTS.intersection(e._names()).difference(_DECLARED_SYMBOLS)
    for n in sorted(found):
        if n == "golden_ratio":
            value = (1 + Expression(_call("parse", "sqrt(5)")[0])) / 2
        else:
            raise NotImplementedError("the constant %s is not available in sagebrush yet (var('%s') makes a variable of that name)" % (n, n))
        e = e.subs({Expression(_sym_s(n)): value})
    return e


def _expr(v):
    """v as an Expression (SR(v)); TypeError if it has no symbolic form."""
    if isinstance(v, Expression):
        return v
    if isinstance(v, str):
        # (Python's whitespace is a space here, as in Sage: U+001C-U+001F and U+00A0 too)
        e = Expression(_call("parse", v if v.isprintable() else "".join([" " if c.isspace() else c for c in v]))[0])
        if "@bessel_I" in e._s:
            # An explicit function('bessel_I') binding shadows the built-in.
            main = _sys.modules.get("__main__")
            if getattr(main, "bessel_I", bessel_I) is bessel_I:
                e = _reduce_calls(e, "@bessel_I", {"fun:bessel_I": _rebuild_bessel})
        e = _named_constants(e)
        _SYM_NAMES.update(e._names())
        return e
    if _is_symbolic_function(v) and not v._vec:
        return v._expr
    s = _to_s(v)
    if s is None:
        raise TypeError("cannot convert %r to a symbolic expression" % (v,))
    return Expression(s)


def _algebraic(v):
    """Whether v is an element of QQbar or AA (none exists before
    _sage_qqbar is loaded)."""
    m = _sys.modules.get("_sage_qqbar")
    return m is not None and isinstance(v, m.AlgebraicNumber)


def _sum_with_i(e):
    """Whether the expression e is a sum of constants with a term a + b*I (sqrt(2) + I, pi + I)."""
    if not e._s.startswith("A") or e.variables():
        return False
    terms = e.operands()
    return (any(t._s.startswith("z") for t in terms)
            and all(t._s.startswith("z") or _finite_real(t) for t in terms))


def _operand(v):
    """v as an argument of a symbolic function: _expr(v), and an element of QQbar or AA as itself (exp(QQbar(2).sqrt())
    is e^1.414213562373095?)."""
    return SR_parent(v) if _algebraic(v) else _expr(v)


def _nonreal_algebraic(e):
    """Whether the expression e is a constant algebraic number that is not
    real (I, 3 + I/2), as QQbar reads it."""
    import _sage_qqbar
    try:
        return not _sage_qqbar._convert(e)._is_real()
    except (TypeError, ValueError, NotImplementedError, ArithmeticError):
        return False


SR = _expr


def _py_number(s):
    """The Python value of an exact rational or a real float expression, or None: also for a number with an
    imaginary part of its own kind (I, 1.0*I), which _any_number() reads."""
    return None if s[:1] in ("z", "g", "h") else _any_number(s)


def _any_number(s):
    """The Python value of any numeric expression, or None."""
    if _atom(s) is not None:
        return _atom(s)
    tag = s[:1]
    if tag == "z":
        from sage_all import QuadraticField
        return QuadraticField(-1, "I")([_Fraction(t) for t in s[1:-1].split(";")])
    if tag not in ("n", "f", "d", "g", "h", "m", "w"):
        return None
    import sage_all as sa
    body = s[1:-1]
    if tag == "n":
        a, b = body.split("/")
        return sa.Integer(int(a)) if b == "1" else sa._intdiv(int(a), int(b))
    if tag == "m":
        return _mp_value(body)
    if tag == "w":
        return _mpc_value(body)
    import struct

    def unpack(t):
        return struct.unpack("<d", struct.pack("<Q", int(t, 16)))[0]

    if tag in ("f", "d"):
        return (sa.RR if tag == "f" else sa.RDF)(unpack(body))
    a, b = body.split(",")
    return (sa.CC if tag == "g" else sa.CDF)(unpack(a), unpack(b))


_INFINITIES = {"+Infinity": 1, "-Infinity": -1, "Infinity": 0}


_FINITE_REAL_FUNS = frozenset("fun:" + f for f in ("sin", "cos", "exp", "sinh", "cosh", "tanh", "arctan", "arcsinh", "sech", "abs"))


def _finite_real(c, real_symbols=False):
    """Whether c is proved a finite real number under the assumptions: a
    symbol assumed real, a constant with a certified real sign, and sums,
    products, powers with a nonnegative integer exponent and functions
    finite on the reals (sin, cos, exp, sinh, cosh, tanh, arctan, arcsinh,
    sech, abs) of such.  Infinities, reciprocals (poles), log, tan and
    unknown functions are undecided. For relation arithmetic, also admit
    positive bases with finite real exponents and logs of positive values."""
    op = c._op()
    k = op[0]
    if not c.variables():
        if any(t in c._s for t in ("c+", "c-", "c~", "c?")):
            return False
        try:
            sg = _call("const_sign", c._s)[0]
            if sg == "":
                sg = _exact_sign(c)
        except (ValueError, ArithmeticError, TypeError, NotImplementedError):
            return False
        # (gamma(1/3), e^1000 and zeta(3): the enclosures know them)
        return sg not in (None, "c") or real_symbols and _sign_const(c) is not None
    if k == "symbol":
        n = c._names()
        return len(n) == 1 and (real_symbols or _assumed_real(n[0]))
    if k in ("add", "mul"):
        return all(_finite_real(Expression(t), real_symbols) for t in op[1:])
    if k == "pow":
        base, exponent = Expression(op[1]), Expression(op[2])
        if not _finite_real(base, real_symbols):
            return False
        if _re.match(r"^n[0-9]+/1;$", op[2]):
            return True
        # (exp(y) is real for every real y)
        return real_symbols and _is_positive(base) and _finite_real(exponent, real_symbols)
    if real_symbols and k == "fun:log":
        arg = Expression(op[1])
        return _finite_real(arg) and _is_positive(arg)
    if k in _FINITE_REAL_FUNS and len(op) == 2:
        return _finite_real(Expression(op[1]), real_symbols)
    return False


def _is_directed(s):
    """Whether s is the wire form of an infinity off the real line, (I)*Infinity."""
    return s[:3] == "M2{" and s[-5:] == "}{cu}"


def _infinite_relation(kind, a, b):
    """bool(a <kind> b) when a or b is an infinity (a - b is then an
    infinity or NaN, which decides nothing); None otherwise.  A signed
    infinity is ordered against a constant only when the constant has a
    certified real sign; anything else undecided is False, as in Sage.  An
    expression proved finite and real under the assumptions (_finite_real)
    lies strictly between -oo and +oo, where Sage 10.10 decides nothing and
    gives False (a deviation where Sage's answer is false; examples in
    assume()).
    """
    if _is_directed(a._s) or _is_directed(b._s):
        return (a._s == b._s) == (kind == "==") if kind in ("==", "!=") else False
    ra, rb = repr(a), repr(b)
    ia, ib = _INFINITIES.get(ra), _INFINITIES.get(rb)
    if ia is None and ib is None:
        return None
    if ia is not None and ib is not None:
        if kind in ("==", "!="):
            return (ra == rb) == (kind == "==")
        if ia == 0 or ib == 0:
            return False
        return {"<": ia < ib, "<=": ia <= ib, ">": ia > ib, ">=": ia >= ib}[kind]
    c = b if ia is not None else a
    if c.variables() and kind not in ("==", "!=") and repr(c) != "NaN" and _ASSUMPTIONS and _finite_real(c):
        # an expression real by the assumptions is a finite real number, so
        # strictly between -oo and +oo: assume(x < 1); bool(x < oo) is True
        # (it was False, as in Sage 10.10, which decides nothing against an
        # infinity with variables)
        s = ia if ia is not None else ib
        if s == 0:
            return False
        sa, sb = (s, 0) if ia is not None else (0, s)
        return {"<": sa < sb, "<=": sa < sb, ">": sa > sb, ">=": sa > sb}[kind]
    if c.variables() or repr(c) == "NaN":
        return None if kind in ("==", "!=") else False
    if kind in ("==", "!="):
        return kind == "!="
    s = ia if ia is not None else ib
    if s == 0 or _const_sign(c) is None and not (c._s.startswith(("F9:real_part", "F9:imag_part")) and not c._names()):
        return False
    # a finite real constant lies strictly between -oo and +oo
    sa, sb = (s, 0) if ia is not None else (0, s)
    return {"<": sa < sb, "<=": sa < sb, ">": sa > sb, ">=": sa > sb}[kind]


def _struct_sign(s, _limit=200):
    """The sign class of the constant s, by its structure alone: "+" or "-"
    (a positive or negative real), "I+" or "I-" (a positive or negative
    real times I), "nz" (nonzero, direction unknown), "0", or None
    (undecided).  Rationals, floats and complex rationals exactly; pi and e
    positive; a positive real to a real power positive; e^w nonzero;
    products by their factors; a sum when its real terms share a sign (the
    rest imaginary) or all its terms are one class.  No sign test, no
    simplification, no expansion: one step a node, at most _limit nodes,
    so it ends quickly whatever the constant (the review's hangs:
    (y + pi)^2000, (...)^20 - 1, sums of reciprocals)."""
    left = [_limit]

    def cls(s):
        left[0] -= 1
        if left[0] < 0:
            return None
        if s[:1] == "n":
            p = s[1:].split("/")[0]
            return "0" if p in ("0", "-0") else ("-" if p.startswith("-") else "+")
        if s[:1] == "f":
            import struct
            try:
                f = struct.unpack(">d", struct.pack(">Q", int(s[1:].rstrip(";"), 16)))[0]
            except Exception:
                return None
            return None if f != f else ("0" if f == 0 else ("+" if f > 0 else "-"))
        if s[:1] == "z":
            re_, im = s[1:].split(";")[:2]
            rz, iz = re_.split("/")[0] in ("0", "-0"), im.split("/")[0] in ("0", "-0")
            if rz and iz:
                return "0"
            if rz:
                return "I-" if im.startswith("-") else "I+"
            if iz:
                return "-" if re_.startswith("-") else "+"
            return "nz"
        if s in ("cp", "ce"):
            return "+"
        op = _call("operator", s)
        kids = [t for t in op[1:] if isinstance(t, str) and t]
        if op[0] == "pow" and len(kids) == 2:
            b, k = kids
            if b == "ce":
                return None if any(t in k for t in ("c+", "c-", "c?", "cz")) else "nz"   # (e^w, w finite: never 0)
            cb, ck = cls(b), cls(k)
            if cb is None or ck is None:
                return None
            m = _re.match(r"^n(-?[0-9]+)/1;$", k)
            if cb == "0":
                return "0" if m and int(m.group(1)) > 0 else None
            if cb == "+" and ck in ("+", "-", "0"):
                return "+"
            if m and cb == "-":
                return "+" if int(m.group(1)) % 2 == 0 else "-"
            if m:
                return "nz"   # (a nonzero base to an integer power)
            return None
        if op[0] == "mul":
            cs = [cls(t) for t in kids]
            if None in cs:
                return "0" if "0" in cs else None
            if "0" in cs:
                return "0"
            if "nz" in cs:
                return "nz"
            neg = sum(c.endswith("-") for c in cs)
            ims = sum(c.startswith("I") for c in cs)
            neg += ims // 2   # (I*I = -1)
            sign = "-" if neg % 2 else "+"
            return ("I" + sign) if ims % 2 else sign
        if op[0] == "add":
            cs = [c for c in (cls(t) for t in kids) if c != "0"]
            if None in cs or "nz" in cs:
                return None
            if not cs:
                return "0"
            reals = {c for c in cs if c in ("+", "-")}
            imags = {c for c in cs if c.startswith("I")}
            if len(reals) == 1 and not imags:
                return reals.pop()
            if not reals and len(imags) == 1:
                return imags.pop()
            if len(reals) == 1:
                return "nz"   # (its real part a sum of one sign: not 0)
            return None
        if op[0] == "fun:abs" and len(kids) == 1:
            c = cls(kids[0])
            return None if c is None else ("0" if c == "0" else "+")
        return None   # (any other function, a symbol: undecided)

    return cls(s)


def _negative_multiple(x):
    """Whether x is a product with a negative rational factor (-y, -y/2)."""
    op = x._op()
    return op[0] == "mul" and any(a[:2] == "n-" for a in op[1:])


def _outer_first(e, rules):
    """e with rules replaced for whole expressions: one that has another rule's expression inside goes first (the values
    are made that way, from the innermost out)."""
    return _one("subs", e._s, *[t for k, v in rules.items() for t in (k._s, _expr(v)._s)]) if rules else e


def _by_operands(pairs):
    """Whether the rules of a substitution can act on one another: x -> y makes x^2 the y^2 of another rule, or changes
    the x^2 of one."""
    if all(k[:1] == "s" for k in pairs[0::2]):
        return False
    rules = list(zip(pairs[0::2], pairs[1::2]))
    names = {k: set(Expression(k)._names()) for k, _ in rules}
    made = {k: set(Expression(v)._names()) for k, v in rules}
    return any(k[:1] != "s" and (made[t] & names[k] or t != k and (t in k or not made[t])) for k, _ in rules for t, _ in rules)


def _operands_first(s, pairs):
    """The substitution of such rules in the expression s, as Sage does it: in the operands first; what they make is
    looked up in the rules once more where it is a power or a function, a sum or a product only if nothing in it has
    changed: with x -> y, x^2 becomes y^2 and then what a rule for y^2 says, x + y isn't looked up again.  A rule is
    used only where its expression is met: 1/x -> 9 beside x -> 0 is no division by zero in x + 1."""
    rules = dict(zip(pairs[0::2], pairs[1::2]))
    keys, done = tuple(rules), {}

    def visit(t):
        if t in done:
            return done[t]
        r = t
        if any(k in t for k in keys):
            tag, *args = Expression(t)._op()
            if tag == "symbol" or not args:
                r = rules.get(t, t)
            elif tag == "fun:integrate" and len(args) == 4:
                # (its variable is bound)
                r = rules[t] if t in rules else _one("subs", t, *pairs)._s
            else:
                new = [visit(a) for a in args]
                if new == args:
                    r = rules.get(t, t)
                else:
                    r = _one("subs", t, *[u for a, b in zip(args, new) for u in (a, b)])._s
                    if tag not in ("add", "mul") and Expression(r)._op()[0] == tag:
                        r = rules.get(r, r)
        done[t] = r
        return r

    return Expression(visit(s))


def _whole_keys(e, pairs):
    """The pairs of a substitution in e with, for a key such as x^2, the same
    key as e writes it, x^2.0, and the other way round."""
    want = {}
    for k, v in zip(pairs[0::2], pairs[1::2]):
        want.setdefault(_whole_floats(Expression(k))._s, []).append((k, v))
    if all(k[:1] in "sn" for k in want):
        return pairs
    more, seen, todo = [], set(pairs[0::2]), [e]
    done = set()
    while todo:
        t = todo.pop()
        if t._s in done or len(done) > 2000:
            continue
        done.add(t._s)
        for k, v in want.get(_whole_floats(t)._s, ()):
            if t._s not in seen:
                seen.add(t._s)
                more.extend((t._s, v))
        todo.extend(t.operands())
    return pairs + more


def _nonzero_proved(v):
    """Whether v is proved nonzero, without expanding it: a power with a
    positive integer exponent of a nonzero base, a constant by its
    structure (_struct_sign: bounded by construction, no sign test that
    could expand it), an expression with variables by a proved nonzero
    value of the whole at one of two rational points (so it is not zero
    identically; a product's factors are not witnessed separately,
    (abs(y) - y)*(abs(y) + y) is 0); False when zero or undecided."""
    if len(v._s) > 4000:
        return False   # (a large value: undecided, as Sage leaves it)
    op = v._op()
    if op[0] == "pow" and _re.match(r"^n[0-9]+/1;$", op[2]) and op[2] != "n0/1;":
        return _nonzero_proved(Expression(op[1]))
    if not v.variables():
        return _struct_sign(v._s) not in (None, "0")
    from fractions import Fraction as _F
    for pt in ((_F(1, 3), _F(2, 7), _F(5, 11)), (_F(3, 2), _F(-4, 5), _F(7, 3))):
        try:
            e = v.subs({w: pt[j % 3] + j for j, w in enumerate(v.variables())})
        except (ValueError, ZeroDivisionError, ArithmeticError):
            continue
        if _atom(e._s) is not None and _atom(e._s):
            return True
        if not e.variables() and _struct_sign(e._s) not in (None, "0"):
            return True
    return False


def _log_form(e, hashing=False):
    s = e._s
    if hashing and isinstance(s, _AlgebraicWire):
        try:
            return hash(Expression(s.image()))
        except NotImplementedError:
            if _atom(s) is not None:
                return hash(_atom(s))
            raise
    logs = "F3:log" in s or "cp" in s or "P{ce}" in s
    if hashing and s == "ce":
        return hash(_hash_form(s))  # exp(1)
    # Even a radical far from zero can equal a reduced constant. Only
    # the zero test can take the cheap separation shortcut.
    if not logs and not (hashing and s.startswith("z")):
        if "P{" not in s or "F" in s:
            return None
    if e.is_relational() or e.variables() or (not hashing and not logs and _call("const_sign", s)[0]):
        return None
    import _sage_logforms
    return _sage_logforms.decide(e, hashing=hashing)


def _exact_sign(d):
    """The exact sign of a constant relation's difference, for when the
    engine and the double enclosure cannot decide it: 0, 1, -1, "c" (not
    real) or None (undecided).  The work is in the lazy _sage_expr_more."""
    import _sage_expr_more
    return _sage_expr_more._exact_sign(d)


# (the engine's evaluation recurses: it runs out of its stack, a trap and not an error, between 1000 and 2000 levels)
_ENGINE_DEPTH = 1000


def _deeper(s, limit):
    """Whether the expression with the wire form s is nested deeper than limit levels (each operand is in braces)."""
    if s.count("{") <= limit:
        return False
    depth = -1
    for part in s.split("{"):
        depth += 1
        if depth > limit:
            return True
        depth -= part.count("}")
    return False


def _ball(e, bits):
    """The engine's enclosure of the constant e, computed with that many bits: its real and its imaginary part, each
    as the two ends of an interval, an end (m, x) being m*2^x.  None where these bits don't suffice, "base" where a
    function has no enclosure (zeta, erf, gamma of a complex number) or e is nested too deeply."""
    if _deeper(e._s, _ENGINE_DEPTH):
        return "base"
    try:
        r = _call("enclose_ball", e._s, str(bits), "")
    except (NotImplementedError, MemoryError, ValueError, ArithmeticError):
        return None
    if len(r) != 8:
        return None if r[0] == "retry" else "base"
    ends = [(int(r[i], 16), int(r[i + 1])) for i in range(0, 8, 2)]
    return ends[:2], ends[2:]


def _ball_signs(e, bits):
    """The signs of the real and of the imaginary part of the constant e by _ball: 1, -1, 0 where the part is exactly
    0, None where the enclosure holds 0 and more."""
    b = _ball(e, bits)
    if b is None or b == "base":
        return None, None
    return tuple(1 if lo[0] > 0 else -1 if hi[0] < 0 else 0 if lo[0] == hi[0] == 0 else None for lo, hi in b)


def _quick_signs(e):
    """_ball_signs, by the enclosure in doubles first (there is one for real constants only)."""
    r = _call("enclose", e._s)
    if len(r) == 2:
        if float(r[0]) > 0:
            return 1, 0
        if float(r[1]) < 0:
            return -1, 0
    return _ball_signs(e, 128)


def _const_sign(e):
    """The certified sign of a constant expression: -1, 0, 1, or None when undecided or not real."""
    if ":arcsec1{" in e._s or ":arccsc1{" in e._s:
        import _sage_identities
        e = _sage_identities.secants_out(e)
    if not e.is_numeric():
        # (enclosures first: the engine's const_sign and _exact_sign expand what they can't decide, which took a
        # minute for (pi - 2)^1000 against the double beside it)
        re, im = _quick_signs(e)
        if im:
            return None
        if re is not None and im == 0:
            return re
    sg = _call("const_sign", e._s)[0]
    if sg == "":
        sg = _exact_sign(e)
        if sg is None:
            # (cos(10^-50) - 1 and other close values that aren't algebraic)
            for bits in (512, 2048):
                re, im = _ball_signs(e, bits)
                if im == 0 and re is not None:
                    return re
        if sg is None and not e.variables() and _ball(e, 128) == "base":
            # (a function with no enclosure: zeta(3) > 1)
            import _sage_expr_const
            return _sage_expr_const.order_sign(e)
        if sg is None or sg == "c":
            return None
    return int(sg)


def _not_real(e):
    """Whether the constant e is certified not to be a real number."""
    if _call("const_sign", e._s)[0] == "c" or any(_ball_signs(e, bits)[1] in (1, -1) for bits in (128, 512)):
        return True
    args, op = e.operands(), e._op()[0]
    if op in ("add", "mul"):
        # (one term not real and the others real: zeta(3)*I, zeta(3) + I)
        rest = [a for a in args if _const_sign(a) not in ((1, -1) if op == "mul" else (1, 0, -1))]
        return len(rest) == 1 and _not_real(rest[0])
    if not op.startswith("fun:") or not args or not all(_call("number", a._s)[0] in ("q", "z") for a in args):
        return False
    # (a function without an enclosure at exact numbers, gamma(I): its value in doubles is good to a few units in
    # the last place)
    try:
        z = complex(e)
    except (ValueError, TypeError, ArithmeticError, NotImplementedError):
        return False
    return abs(z.imag) > 1e-9 * abs(z)


def _difference(a, b):
    """a - b for constants; a double (or a real of RealField(p)) against an expression counts as the exact number it
    is: sqrt(5)/4 - 1/4 - v rounded -1/4 - v, so that a value beside a double wasn't told from it."""
    if a.is_numeric() != b.is_numeric():
        if a.is_numeric():
            a = _exact_values(a) or a
        else:
            b = _exact_values(b) or b
    return a - b


def _unequal(a, b):
    """Whether the constants a and b are certified different by an enclosure of a - b (False: undecided).  With
    floating-point numbers only for a number against an exact constant: elsewhere == allows for their rounding."""
    d = _difference(a, b)
    if d.is_numeric() or d._names() or d.is_relational():
        return False
    if not any(_quick_signs(d)):
        return False
    return not any(_has_float(t) for t in ((b,) if a.is_numeric() else (a,) if b.is_numeric() else (a, b)))


def _equal_algebraic(a, b):
    """Whether two constants are the same algebraic number, exactly, or None (undecided); in the lazy _sage_expr_more."""
    import _sage_expr_more
    return _sage_expr_more._equal_algebraic(a, b)


def _has_float(e):
    return e._op()[0] in ("float", "mp", "mpc") or any(_has_float(t) for t in e.operands())


def _positive_form(kind, a, b):
    """A relation a kind b (<, <=, >, >=) as (e, strict): e > 0 when strict, else e >= 0."""
    return (a - b, kind == ">") if kind in (">", ">=") else (b - a, kind == "<")


def _exact_values(e, depth=0, whole=False):
    """e with each floating-point number replaced by the exact rational it is (a double, or a RealField(p) element,
    is a dyadic rational; a complex one is a + b*I), or None when one is not finite.  With whole, only a number
    equal to an integer is replaced: x^2.0 is x^2 and x^0.5 stays."""
    r = _call("number", e._s)
    if r[0] in ("q", "z"):
        return e
    if r[0]:
        try:
            if r[0] in ("f", "g"):
                from fractions import Fraction
                parts = [Fraction(float(r[1])), Fraction(float(r[2]))]
            else:
                from fractions import Fraction
                parts = [Fraction(int(v.numerator()), int(v.denominator()))
                         for v in (_mp_value(t).exact_rational() for t in r[1].split("|"))]
            if whole and any(v.denominator != 1 for v in parts):
                return e
            v = Expression(_rat_s(parts[0].numerator, parts[0].denominator))
            if any(parts[1:]):
                v = v + Expression(_rat_s(parts[1].numerator, parts[1].denominator))*I
            return v
        except (ValueError, TypeError, ArithmeticError, OverflowError, AttributeError, NotImplementedError):
            return None
    ops = e.operands()
    if not ops:
        return e
    if depth > 64:
        return None
    xs = [_exact_values(o, depth + 1, whole) for o in ops]
    if any(v is None for v in xs):
        return None
    if all(v._s == o._s for v, o in zip(xs, ops)):
        return e
    import operator as o
    try:
        op = e.operator()
        if op in (o.add, o.mul):
            v = xs[0]
            for w in xs[1:]:
                v = op(v, w)
            return v
        return op(*xs)
    except (ValueError, TypeError, ArithmeticError, NotImplementedError):
        return None


_FLOAT_TOKEN = _re.compile(r"(?:^|[{;])[fdghmw][0-9a-f]")


def _zero_at_exact_floats(e):
    """Whether e, with variables, is zero once each floating-point number in
    it is the exact rational it is: x^0.5 - sqrt(x) is, as 0.5 = 1/2, and
    x^0.1 - x^(1/10) is not, as the double 0.1 is not 1/10."""
    if not _FLOAT_TOKEN.search(e._s) or not e.variables():
        return False
    v = _exact_values(e)
    if v is None or v._s == e._s:
        return False
    if v._s == "n0/1;":
        return True
    import _sage_logforms
    return not _sage_logforms.clearly_nonzero(v) and _call("is_zero", v._s)[0] == "1"


def _zero_over_logs(e):
    """Whether e is zero because its logarithms cancel: products, quotients
    and multiples of them, which the linear forms above do not cover."""
    if "F3:log" not in e._s or e.is_relational():
        return False
    import _sage_logforms
    return _sage_logforms.zero_over_logs(e)


def _same_relation(a, b):
    """Whether two relations say the same: the same kind with equal sides, or
    one written from the other side (x == 3 and 3 == x, x < 3 and 3 > x), as
    Sage compares them."""
    ka, kb = _relop(a._op()[0][4:]), _relop(b._op()[0][4:])
    (al, ar), (bl, br) = (a.lhs(), a.rhs()), (b.lhs(), b.rhs())

    al, ar, bl, br = map(_side_key, (al, ar, bl, br))
    return ka == kb and (al, ar) == (bl, br) or _FLIPPED[ka] == kb and (al, ar) == (br, bl)


def _side_key(u):
    """A relation's side as relations are compared and hashed by it: as it is
    written, a number by its value (x == 3 and x == 3.0 are equal, x*(x + 1)
    == 0 and x^2 + x == 0 are not, as in Sage), x^2.0 as x^2 and log(8) as
    3*log(2).

    EXAMPLES::

        sage: (x^2.0 == 5) == (x^2 == 5), (x == log(8)/log(2)) == (x == 3)
        (True, True)
        sage: {x^2.0: 7}.get(x^2), {x^0.5: 7}.get(sqrt(x))
        (7, None)
        sage: (x == 0.1) == (x == 1/10)  # sagebrush only (Sage: True)
        False
    """
    if _atom(u._s) is not None:
        return _atom(u._s)
    v = _exact_values(u, whole=not _call("number", u._s)[0]) if _FLOAT_TOKEN.search(u._s) else None
    v = u if v is None else v
    if "F3:log" in v._s:
        import _sage_logforms
        v = _sage_logforms.log_key(v, powers=True)
    # (RR(1.5) and RDF(1.5) are one number, as in every hash)
    return _hash_form(v._s)


def _whole_floats(e):
    """e with each floating-point number equal to an integer written as it."""
    v = _exact_values(e, whole=True) if _FLOAT_TOKEN.search(e._s) else None
    return e if v is None else v


_FLIPPED = {"==": "==", "!=": "!=", "<": ">", ">": "<", "<=": ">=", ">=": "<="}


def _implied_offset(e, strict, offset=True):
    """Whether e > 0 (strict) or e >= 0 follows from one stored assumption f > 0 (or f >= 0): when e = c*f + k for
    constants c > 0 and k, with k > 0, or k = 0 and the assumption at least as strict.  So assume(x > 1) gives
    x > 0, x >= 1, 2*x > 1 and -x < 0, assume(x > y) gives x - y > 0, and assume(x >= 1) does not give x > 1.  It is
    sound, not complete: what needs two assumptions at once, or a nonlinear step (x^2 > 1 from x > 1), stays False,
    as an undecided relation is in Sage.  With offset=False (several variables), k must be 0 unless e's own
    coefficient is irrational, as Sage decides them: x > y gives pi*x > pi*y and pi*(x - y) + 1 > 0, not
    x + 1 > y.  Floating-point numbers count as the exact rationals they are, so no rounding or underflow in the
    computation makes or loses an implication."""
    e0, e = e, _exact_values(e)
    if e is None:
        return False
    for r in _facts():
        if not isinstance(r, Expression) or not r.is_relational():
            continue
        kind = _relop(r._op()[0][4:])
        if kind in ("==", "!="):
            continue
        f, strict_f = _positive_form(kind, r.lhs(), r.rhs())
        f = _exact_values(f)
        if f is None:
            continue
        vs = f.variables()
        if not vs:
            continue
        try:
            df = f.diff(vs[0])
            if df.variables():
                continue
            c = (e.diff(vs[0]) / df).expand()
            if c.variables() or _const_sign(c) != 1:
                continue
            k = (e - c * f).expand()
            if k.variables():
                continue
            sk = _const_sign(k)
        except (ValueError, TypeError, ArithmeticError, NotImplementedError):
            continue
        # (an offset counts in several variables only when the relation's own coefficient is irrational, as
        # Sage decides: pi*(x - y) + 1 > 0 from x > y or from pi*(x - y) > 0, not 2*(x - y) + 1 > 0 nor
        # x - y + 1 > 0; a floating-point coefficient counts, as on master: the exact values keep it sound)
        off = offset or _call("number", e0.diff(vs[0])._s)[0] != "q"
        if sk is not None and ((off and sk > 0) or (sk == 0 and (strict_f or not strict))):
            return True
    return False


def _relop(sym):
    return {"Eq": "==", "Ne": "!=", "Lt": "<", "Le": "<=", "Gt": ">", "Ge": ">="}[sym]


_DUNDER_REL = {"__eq__": "==", "__ne__": "!=", "__lt__": "<", "__le__": "<=", "__gt__": ">", "__ge__": ">="}
_REL_FLIP = {"Lt": "Gt", "Le": "Ge", "Gt": "Lt", "Ge": "Le"}
_REL_NEG = {"<": ">=", "<=": ">", ">": "<=", ">=": "<", "==": "!=", "!=": "=="}
_REL_OPS = {"add": "+", "sub": "-", "mul": "*", "div": "/", "pow": "^"}


def _need_rel(e):
    if e._s[:1] != "R":
        raise TypeError("%s is not a relation" % e)


def _rel_sides(e):
    """(tag, lhs, rhs) of a relation (tag Eq, Ne, Lt, ...), or None."""
    if e._s[:1] != "R":
        return None
    op = e._op()
    return op[0][4:], Expression(op[1]), Expression(op[2])


def _rel_mirror(e):
    """The relation e read from the right: x == 2 of 2 == x, x > 2 of 2 < x."""
    tag, a, b = _rel_sides(e)
    return _one("rel", _relop(_REL_FLIP.get(tag, tag)), b._s, a._s)


def _is_mirror(a, b):
    """Whether the relation a is b with its two sides exchanged, compared
    exactly as they are written, for the assumptions (== and the hash also
    take x^2.0 as x^2, _same_relation): not by their difference (y == x^2 +
    2*x + 1 and (x + 1)^2 == y are different, as in Sage), nor by the printed
    digits."""
    return a._s[:1] == b._s[:1] == "R" and _hash_form(a._s) == _hash_form(_rel_mirror(b)._s)


def _assumed_relation(r, a):
    """Whether the assumption r is the relation a, read from either side, so
    that a is true: assume(2 < x) is x > 2.  Not by the printed text: RR(2)
    and RR(2) + 2^(-51) print alike.  (assume and forget: _same_assumption.)"""
    return isinstance(r, Expression) and isinstance(a, Expression) and (
        _hash_form(r._s) == _hash_form(a._s) or _is_mirror(r, a))


def _rel_combine(a, b):
    """The relation of two relations combined side by side, as Sage: == with
    == is ==, != with != is !=, == with an inequality is the inequality, two
    inequalities of one direction are one (strict if either is); others are
    a TypeError, as in Sage ((x < 3) + (x > 1), (x == 3) + (x != 1))."""
    if a == b:
        return a
    if "Ne" in (a, b):
        return None
    if a == "Eq" or b == "Eq":
        return b if a == "Eq" else a
    if a[0] != b[0]:
        return None
    return a[0] + "t"


def _sign_const(c):
    """Certified sign of a finite real constant, or None."""
    if c.variables() or c._s in ("c+", "c-", "cu", "c?") or _is_directed(c._s):
        return None
    try:
        return _const_sign(c)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return None


_INFINITE = ("c+", "c-")


def _side(op, a, b):
    """a op b for the side of a relation, with Sage's errors: an
    indeterminate infinity (oo - oo, 0*oo) raises RuntimeError, as Sage's
    relation arithmetic (it was NaN == NaN)."""
    r = _one(op, a._s, b._s)
    if r._s == "c?" and a._s != "c?" and b._s != "c?":
        raise RuntimeError("indeterminate expression: %s %s %s" % (a, _REL_OPS[op], b))
    return r


_DIRECTION = "The direction of the inequality is not determined."


def _rel_exact(c):
    """c with its floating-point numbers as the exact numbers they are, for deciding a direction (the result keeps
    the floats)."""
    if _FLOAT_TOKEN.search(c._s):
        c = _exact_values(c)
        if c is None:
            raise ValueError(_DIRECTION)
    return c


_DOUBLE_TOKEN = _re.compile(r"(?:^|[{;])[fd]([0-9a-f]{16})")


def _rel_rounded(op, result, *sides):
    """result, unless a double in it left the range of doubles (Sage's have larger exponents: 1e-200*x times 1e-200
    would be 0): the relation would no longer say the same."""
    def outside(e):
        # (a double that is 0, a subnormal number, an infinity or NaN)
        return any(int(t, 16) >> 52 & 0x7ff in (0, 0x7ff) for t in _DOUBLE_TOKEN.findall(e._s))

    if op in ("mul", "div", "pow") and any(_FLOAT_TOKEN.search(c._s) for c in sides) and not any(map(outside, sides)):
        (_, l, r), (a, b, c, d) = _rel_sides(result), sides
        for new, old, by in ((l, a, c), (r, b, d)):
            lost = _is_zero_expr(new) and not (_is_zero_expr(old) or _is_zero_expr(by))
            if lost or outside(new) or len(_terms_of(new)) < len(_terms_of(_side(op, _rel_exact(old), _rel_exact(by)))):
                raise ValueError("A floating-point number in the relation leaves the range of doubles.")
    return result


def _terms_of(e):
    return e.operands() if e._op()[0] == "add" else [e]


def _kept_power(a, b):
    # The interval operand has no scalar encoding. Keep its endpoints
    # through the power and retain the original order of the operands.
    expr, number = a._sides
    k = _py_number(_whole_floats(b)._s)
    if a._symbol == "==":
        if not isinstance(k, int):
            raise ValueError("An interval equation needs an integer exponent.")
        if k == 0:
            if expr._s in ("c+", "c-", "cu") or _is_directed(expr._s):
                raise ValueError("Infinity to power zero is undefined.")
            return _expr(1) == 1
    elif (not isinstance(k, int) or k <= 0 or _sign_const(expr) != 1
          or (_algebraic(number) and not number._is_real()) or not number > 0):
        raise ValueError(_DIRECTION)
    if k > 1 and isinstance(a, _atoms()._IntervalRelation):
        # A power of a p-bit dyadic needs at most k*p significant bits.
        # Outward rounding at p bits can cross a strict bound.
        from _sage_real import RealIntervalField
        number = RealIntervalField(k * number.parent().precision())(number)
    side = expr ** k
    _rel_exact(side)  # (finite)
    result = type(a)(side, number ** k, a._symbol, a._reverse)
    if a._symbol != "==" and _FLOAT_TOKEN.search(side._s) and bool(a) and not bool(result):
        raise ValueError(_DIRECTION)  # (a float rounded across a strict bound)
    return result


def _interval_scalar(op, a, b, rev):
    import operator
    expr, box = a._sides
    if b.is_relational() or op == "div" and rev:
        raise ValueError(_DIRECTION)
    scalar = _py_number(_rel_exact(b)._s)
    if not isinstance(scalar, (int, _Fraction)):
        raise ValueError(_DIRECTION)
    if op == "div" and scalar == 0:
        raise ZeroDivisionError("symbolic division by zero")
    if op == "mul" and scalar == 0:
        if a._symbol == "==":
            return _expr(0) == 0
        raise ValueError(_DIRECTION)
    flip = op == "sub" and rev or op in ("mul", "div") and scalar < 0
    symbol = _FLIPPED[a._symbol] if flip else a._symbol
    f = {"add": operator.add, "sub": operator.sub, "mul": operator.mul, "div": operator.truediv}[op]

    def apply(v):
        return f(scalar, v) if rev else f(v, scalar)

    image = apply(box)
    # (the expression's side keeps a float: 2.5*x)
    side = _side(op, b, expr) if rev else _side(op, expr, b)
    _rel_exact(side)  # (finite)
    result = type(a)(side, image, symbol, a._reverse)
    if symbol != "==" and _FLOAT_TOKEN.search(side._s) and not expr.variables() and bool(a) and not bool(result):
        raise ValueError(_DIRECTION)  # (a float rounded across a strict bound)
    if symbol != "==" and sorted((apply(box._lo), apply(box._hi))) != [image._lo, image._hi]:
        if expr.variables() or not result:
            raise ValueError(_DIRECTION)
    return result


def _finite_complex(c):
    """Whether c is a finite number for all finite real values of its variables."""
    if c._s.startswith("z") or _finite_real(c, real_symbols=True):
        return True
    op = c._op()
    if op[0] in ("mul", "add"):
        return all(_finite_complex(Expression(t)) for t in op[1:])
    return op[:2] == ["pow", "ce"] and _finite_complex(Expression(op[2]))


def _nonzero_scale(c):
    op = c._op()
    if op[0] == "mul":
        return all(_nonzero_scale(t) for t in c.operands())
    if op[0] == "pow" and (op[1] == "ce" or not Expression(op[1]).variables() and _nonzero_proved(Expression(op[1]))):
        # (e^u, 2^u and pi^u are never 0)
        return _finite_complex(Expression(op[2]))
    return not c.variables() and _nonzero_proved(c)


def _never_added(c):
    """Whether c can't be added to the sides of an inequality: an infinity or NaN, or shown never to be real (I, y + I).

    Anything else can, as in Sage: adding needs no sign.  Where the added term is real the new relation is true
    exactly when the old one is (sqrt(x), log(x), 1/x, exp(y)); elsewhere neither of its sides is a real number."""
    if any(t in c._s for t in ("c+", "c-", "cu", "c~", "c?")):
        return True
    if not c.variables():
        return not _finite_real(c, real_symbols=True) and _not_real(c)
    if c._op()[0] != "add":
        return False
    terms = c.operands()
    fixed = [t for t in terms if not t.variables()]
    return (bool(fixed) and all(_finite_real(t, real_symbols=True) for t in terms if t.variables())
            and _never_added(sum(fixed[1:], fixed[0])))


def _rel_scale(c):
    sign = _sign_const(c)
    if sign is None and c.variables() and _finite_real(c, real_symbols=True):
        if _is_positive(c):
            return 1
        if _is_positive(-c):
            return -1
    return sign


def _rel_arith(op, a, b, rev):
    if rev:
        a, b = b, a
    left = _rel_sides(a)
    right = None if op == "pow" else _rel_sides(b)
    if not left and not right:
        return None
    two_orders = left and right and left[0] != "Eq" and right[0] != "Eq"
    if left and right:
        if two_orders and (op != "add" or left[0] == right[0] == "Ne"):
            raise ValueError(_DIRECTION)
        tag = _rel_combine(left[0], right[0])
        if tag is None:
            raise TypeError("incompatible relations")
    else:
        tag = (left or right)[0]
    u, v = left[1:] if left else (a, a)
    s, t = right[1:] if right else (b, b)
    if op == "pow":
        if tag == "Ne":
            # Positive odd powers are injective on the reals.
            k = _py_number(_whole_floats(b)._s)
            if _algebraic(k) and k._is_rational() and k._q().denominator == 1:
                k = int(k._q())
            if not (isinstance(k, int) and k > 0 and k % 2 and
                    all(_finite_real(_rel_exact(c), real_symbols=True) for c in (u, v))):
                raise ValueError(_DIRECTION)
        elif tag != "Eq":
            raise ValueError(_DIRECTION)
        if b._s in ("c+", "c-", "cu") or _is_directed(b._s):
            raise ValueError("An infinite exponent is undefined for an equation.")
        if _is_zero_expr(b):
            if any(c._s in ("c+", "c-", "cu") or _is_directed(c._s) for c in (u, v)):
                raise ValueError("Infinity to power zero is undefined.")
            s = t = _expr(0)
    elif tag != "Eq":
        # (the floats stay in the result; the direction is that of the exact numbers they are)
        reverse = not left or left[0] == "Eq"
        common = () if two_orders else tuple(map(_rel_exact, (u, v) if reverse else (s, t)))
        flip = op == "sub" and reverse
        if op == "div" and reverse:
            raise ValueError(_DIRECTION)
        if tag == "Ne" and not two_orders and _finite_complex(common[0]) and (
                op in ("add", "sub") or _nonzero_scale(common[0])):
            pass
        elif op in ("mul", "div"):
            sign = next((sg for sg in map(_rel_scale, common) if sg is not None), None)
            if op == "div" and sign == 0:
                raise ZeroDivisionError("symbolic division by zero")
            if not sign:
                raise ValueError(_DIRECTION)
            flip = sign < 0
        elif not two_orders:
            if any(map(_never_added, common)):
                raise ValueError(_DIRECTION)
        if flip and tag in _REL_FLIP:
            tag = _REL_FLIP[tag]
    result = _one("rel", _relop(tag), _side(op, u, s)._s, _side(op, v, t)._s)
    if tag != "Eq":
        _rel_rounded(op, result, u, v, s, t)
    if op == "pow" and _atom(s._s) is not None and isinstance(result._s, _AlgebraicWire):
        # Display the original algebraic exponent on both sides.
        result._repr = _atoms()._placed(_engine("str", result._s)[0], result._s, "str")
    return result


# ------------------------------------------------------------------ Expression

def _ring_poly(f, x, ring):
    """The polynomial expression f in x evaluated in ring[x] as written: each subexpression free of x
    as a number of the ring, then sums, products and powers there, as Sage does, so (x - sqrt(3))^2
    has the constant term RR(sqrt(3))^2 (rounded), not 3 (Codex round-2 review of #13442).  None
    for a form other than sums, products and integer powers."""
    import sage_all as sa
    import operator as o
    R = sa.PolynomialRing(ring, "x")
    n = x._names()[0]

    def ev(e):
        if n not in e._names():
            return R(ring(e))
        if e.is_symbol():
            return R.gen()
        op, args = e.operator(), e.operands()
        if op is o.add or op is o.mul:
            out = ev(args[0])
            for a in args[1:]:
                out = out + ev(a) if op is o.add else out * ev(a)
            return out
        if op is o.pow and args[1].is_constant() and args[1].is_integer() and int(args[1]) >= 0:
            return ev(args[0]) ** int(args[1])
        raise LookupError

    try:
        return ev(f)
    except LookupError:
        return None


_ALGEBRAIC_TRIG = ("sin", "cos", "tan")


def _rational_pi(e):
    """Whether e is pi times a rational (pi, 1/7*pi)."""
    import operator as o
    if e._s == "cp":
        return True
    if e.operator() is o.mul:
        a = e.operands()
        return len(a) == 2 and sorted(x._s == "cp" for x in a) == [False, True] and \
            any(x._s.startswith("n") for x in a)
    return False


def _algebraic_constant(c):
    """Whether the constant c is provably an algebraic number: a rational or Gaussian rational, a sum or
    product of algebraic numbers, an algebraic number to a rational power, or sin, cos or tan of a
    rational multiple of pi.  Anything else (log(2), sin(1), e, pi, a float) is not taken as algebraic,
    so roots over QQbar refuse it as Sage does (Codex round-4 review of #13442: a list of transcendental
    constants missed log and sin)."""
    import operator as o
    t = c._s
    if t.startswith("n") or t.startswith("z"):
        return True
    op, a = c.operator(), c.operands()
    if op is o.add or op is o.mul:
        return all(_algebraic_constant(x) for x in a)
    if op is o.pow:
        return _algebraic_constant(a[0]) and a[1]._s.startswith("n")
    if getattr(op, "__name__", None) in _ALGEBRAIC_TRIG and len(a) == 1:
        return _rational_pi(a[0])
    return False


def _ring_roots(f, x, ring):
    """The roots of the polynomial expression f in x in RR, CC or QQbar, or None when they can't be
    computed there (the symbolic solve is used then)."""
    import sage_all as sa
    from _sage_qqbar import _polynomial_roots
    coeffs = f.list(x)
    try:
        q = [sa.QQbar(c) for c in coeffs]
    except (TypeError, ValueError, NotImplementedError, ArithmeticError):
        if ring is sa.QQbar:
            # (pi or RR(0.5) is not algebraic: Sage's TypeError, or its ValueError for e, not the
            # symbolic root (Codex round-2 review of #13442); a coefficient that is provably algebraic
            # but isn't convertible here, cos(pi/7), keeps the symbolic solve (Codex round-3 review),
            # anything else is refused (log(2), sin(1): Codex round-4 review))
            if not all(_algebraic_constant(c) for c in coeffs):
                raise
            return None
        q = None
    if q is not None:
        re, im = [c.real() for c in q], [c.imag() for c in q]
        if ring is sa.RR and any(im):
            raise TypeError("unable to convert a non-real coefficient to a real number")
        if all(c._is_rational() for c in re + im):
            re, im = [c._q() for c in re], [c._q() for c in im]
            if ring is sa.QQbar:
                return _polynomial_roots(re, ring, im)
            from _sage_matrix import numeric_roots
            return numeric_roots(re, ring, im if any(im) else ())
    if ring is sa.QQbar:
        # (algebraic coefficients, sqrt(2): the exact roots of a linear or quadratic polynomial by the
        # symbolic solve, as elements of QQbar; a higher degree keeps the symbolic solve, as before
        # (Codex round-3 review: sqrt(2)*s^3 has the root 0 of multiplicity 3))
        if len(coeffs) > 3:
            return None
        out = f.roots(x, multiplicities=True)
        if sum(m for _, m in out) != len(coeffs) - 1:
            raise NotImplementedError("roots in QQbar of a polynomial with non-rational algebraic "
                                      "coefficients that the symbolic solve doesn't find")
        try:
            return [(sa.QQbar(r), m) for r, m in out]
        except (TypeError, ValueError, NotImplementedError, ArithmeticError):
            return None
    # (other numeric coefficients, sqrt(2), pi, RR(0.5): as numbers of the field, as Sage)
    try:
        p = _ring_poly(f, x, ring)
        if p is None:
            p = sa.PolynomialRing(ring, "x")([ring(c) for c in coeffs])
    except (TypeError, ValueError, NotImplementedError, ArithmeticError):
        if ring is sa.RR:
            raise TypeError("unable to convert a coefficient to a real number") from None
        return None
    return p.roots()


class Expression:
    """An element of Sage's symbolic ring.

    EXAMPLES::

        sage: f = x^2 + 2*x + 1; f
        x^2 + 2*x + 1
        sage: f.factor(), f.diff(x), f.integrate(x), f(x=3)
        ((x + 1)^2, 2*x + 2, 1/3*x^3 + x^2 + x, 16)
    """

    __slots__ = ("_s", "_repr", "_fast", "_h", "_sides", "_gaussian", "_gaussian_number", "_sr_infinity", "__weakref__")
    _keeps_operand = False   # (true for the relations of _sage_expr_atoms)

    def __init__(self, s):
        # I and its field arithmetic have the same engine representation
        # as symbolic Gaussian values, but a different coercion to RR + I.
        self._gaussian = False
        if _SPECIAL_RE.search(s):
            if _FLOAT_RE.search(s):
                s = _complete_special(s)
            if "F4:zeta1{n-" in s:
                s = _trivial_zeros(s)
        if _MP_RE.search(s):
            s = _complete_mp(s)
        self._s, self._repr, self._fast, self._h = s, None, None, None

    def __reduce__(self):
        return (_gaussian_expr if getattr(self, "_gaussian", False) else Expression, (self._s,))

    def parent(self):
        """The symbolic ring SR, or the Gaussian field for the built-in I.

        EXAMPLES::

            sage: x.parent()
            Symbolic Ring
            sage: I.parent(), (I*2.5).parent()
            (Number Field in I with defining polynomial x^2 + 1 with I = 1*I, Complex Field with 53 bits of precision)
        """
        if self is I:
            from _sage_nf import QuadraticField
            return QuadraticField(-1, "I")
        return SR_parent

    # --- arithmetic
    def _bin(self, op, other, rev=False):
        if op != "pow":
            if getattr(self, "_gaussian", False) and type(other).__name__ == "NumberFieldElement":
                from _sage_nf import _cyclo_order, QuadraticField
                K = other._K
                if _cyclo_order(K) or tuple(K._f) == (1, 0, 1):
                    # I belongs to the Gaussian field. Explicit SR(I) has no such marker.
                    g = QuadraticField(-1, "I")(self._gaussian_value().list())
                    a, b = (other, g) if rev else (g, other)
                    if op == "add":
                        return a + b
                    if op == "sub":
                        return a - b
                    if op == "mul":
                        return a * b
                    if op == "div":
                        return a / b
            if getattr(self, "_gaussian", False) and op in ("add", "sub", "mul", "div") and type(other).__name__ in (
                    "Polynomial_nf", "MPolynomial", "FractionFieldElement", "MFraction"):
                # (over a number field with a square root of -1, I is that one, as Sage)
                K = other.parent().base_ring()
                if type(K).__name__ == "NumberField_absolute":
                    from _sage_ffmat_nf import _i_scalar
                    c = _i_scalar(K, self)
                    if type(c).__name__ == "NumberFieldElement":
                        a, b = (other, c) if rev else (c, other)
                        return a + b if op == "add" else a - b if op == "sub" else a * b if op == "mul" else a / b
            if self._keeps_operand and isinstance(self, _atoms()._IntervalRelation):
                return _interval_scalar(op, self, _expr(other), rev)
            if isinstance(other, Expression) and other._keeps_operand and isinstance(other, _atoms()._IntervalRelation):
                return _interval_scalar(op, other, self, not rev)
        if type(other).__name__ == "_TowerPolynomial" and other.base_ring() is SR_parent or type(other).__name__ == "FractionFieldElement" and other._num.base_ring() is SR_parent:
            # (over SR[x] this expression is a constant)
            return NotImplemented
        if self is I and op in ("add", "sub", "mul", "div"):
            import sage_all as sa
            if sa._real_kind(other) in ("rr", "rdf"):
                from _sage_rpoly import _field, _info
                double, _, p = _info(other.parent())
                z = _field(double, True, p)(0, 1)
                a, b = (other, z) if rev else (z, other)
                return a + b if op == "add" else a - b if op == "sub" else a * b if op == "mul" else a / b
        if type(other).__name__ == "PolynomialInexact" and self._s == "z0/1;1/1;":
            # (I with a polynomial over an inexact field is over its complex field:
            # I*t in RR[t] is in CC[t], as Sage)
            return NotImplemented
        if self._s[:1] == "z" and op != "pow" and _algebraic(other):
            # (I + QQbar(3) is in QQbar, as QQbar(3) + I)
            return NotImplemented
        if self._s[:1] == "z" and type(other).__name__ in ("ComplexNumber", "_WideComplex"):
            # (I*CC(1, 2) is in CC, computed there; a power too)
            return NotImplemented
        o = _atom_s(other) if _algebraic(other) else _to_s(other)
        if o is None:
            return NotImplemented
        if self._s[:1] == "R" or o[:1] == "R":
            # arithmetic on a relation acts on both sides, as Sage (eq - 1 was
            # (x + 1 == 3) - 1, a relation inside a sum)
            r = _rel_arith(op, self, Expression(o), rev)
            if r is not None:
                return r
        r = _one(op, o, self._s) if rev else _one(op, self._s, o)
        if getattr(self, "_gaussian", False) and r._s.startswith(("n", "z")):
            r._gaussian = isinstance(other, (int, _Fraction)) or getattr(other, "_gaussian", False)
        if r._s == "c?" and op in _SIGN_ERRORS and ("c+" in (o, self._s) or "c-" in (o, self._s)):
            # oo*0, oo - oo: Sage's infinity raises (SignError), where the
            # engine's arithmetic gives NaN
            raise SignError(_SIGN_ERRORS[op])
        return r

    def __add__(self, o): return self._bin("add", o)
    def __radd__(self, o): return self._bin("add", o, True)
    def __sub__(self, o): return self._bin("sub", o)
    def __rsub__(self, o): return self._bin("sub", o, True)
    def __mul__(self, o): return self._bin("mul", o)
    def __rmul__(self, o): return self._bin("mul", o, True)
    def __truediv__(self, o): return self._bin("div", o)
    def __rtruediv__(self, o): return self._bin("div", o, True)
    def __pow__(self, o, mod=None):
        if mod is not None:
            # (the modulus was ignored: pow(SR(2), 3/2, 5) was 2*sqrt(2)), as Sage
            raise TypeError("the 3-argument version of pow() is not supported")
        if self._keeps_operand and (self._symbol != "==" or isinstance(self, _atoms()._IntervalRelation)):
            return _kept_power(self, _expr(o))
        if self._s == "ce" and _exp_in_own_field(o):
            # e^x for an element x of a real or complex field is x.exp() in
            # x's field, as Sage: e^727.95 is past the doubles, 1.39...e316
            h = getattr(o, "exp", None)
            if h is not None:
                return h()
            import sage_all
            return sage_all.exp(o)
        return self._bin("pow", o)
    def __rpow__(self, o, mod=None):
        if mod is not None and isinstance(o, int):
            import sage_all
            return sage_all._power_of_index(o, self, mod)
        return self._bin("pow", o, True)
    def __rlshift__(self, n):
        # (n << self for an integer n: a whole number counts, a negative one the other way, as Sage's Integer)
        if not isinstance(n, int) or isinstance(n, bool):
            return NotImplemented
        import sage_all
        k = self.__index__()
        return sage_all.Integer(n << k if k >= 0 else n >> -k)
    def __rrshift__(self, n):
        if not isinstance(n, int) or isinstance(n, bool):
            return NotImplemented
        import sage_all
        k = self.__index__()
        return sage_all.Integer(n >> k if k >= 0 else n << -k)
    def __xor__(self, o): raise RuntimeError("Use ** for exponentiation, not '^', which means xor\nin Python, and has the wrong precedence.")
    __rxor__ = __xor__
    def __neg__(self):
        if self._keeps_operand:
            return self * -1
        if self._s[:1] == "R":
            return _rel_arith("mul", self, Expression(_to_s(-1)), False)
        r = _one("neg", self._s)
        if getattr(self, "_sr_infinity", False):
            r._sr_infinity = True
        r._gaussian = getattr(self, "_gaussian", False)
        return r
    def __pos__(self): return self
    def __abs__(self):
        if self._s in ("c+", "c-"):
            return Expression("c+")
        if self._s.startswith("M"):
            factors = self.operands()
            if any(v._s.startswith("z") for v in factors) and self.is_constant():
                return _m.prod(abs(v) for v in factors)
        if self._s.startswith("P"):
            base, exponent = self.operands()
            if _positive_base_complex_power(base, exponent):
                return base ** exponent.real()
            if base._s.startswith("z") and exponent._s == "n1/2;":
                return abs(base).sqrt()
        if self._s.startswith(("P", "M", "F")) and self.is_constant():
            if self._op()[0] in ("pow", "mul", "fun:cosh", "fun:sinh", "fun:tanh", "fun:log") and self.is_real() and _is_positive(self, sage=True):
                return self
        r = _one("fun", "abs", self._s)
        if r._s[:9] == "F3:abs1{M":
            import _sage_identities
            v = _sage_identities.size(self)
            if v is not None:
                r = v
        if _ASSUMPTIONS and r._op()[0] == "fun:abs":
            sg = _sign_of(self)
            if sg is not None:
                return self if sg >= 0 else -self
        return r

    # --- relations: x == 2 is an equation; bool() decides it
    def _gaussian_value(self):
        """Exact rational coordinates in the standard Gaussian field."""
        if not hasattr(self, "_gaussian_number"):
            from sage_all import QuadraticField
            K = QuadraticField(-1, 'i')
            coords = [_Fraction(q) for q in self._s[1:-1].split(";")]
            self._gaussian_number = K(coords if len(coords) == 2 else coords[0])
        return self._gaussian_number

    def _rel(self, op, other, left=False):
        """The relation self op other (other op self if left)."""
        if type(other).__name__ == "Series" and op in ("==", "!=") and getattr(self, "_gaussian", False):
            return (other == self) == (op == "==")  # (as an element of Q(I): I^2 == R(-1) is True)
        if self is I and op in ("==", "!=") and type(other).__name__ in ("NumberFieldElement", "_RelativeElement"):
            return (other == self) == (op == "==")  # (two number field elements: True or False)
        if type(other).__name__ == "Expression" and _is_symbolic_function(other):
            # (of a callable expression: with its arguments, the sides as typed)
            from _sage_order import _relations
            return other._binop(self, _relations[op], not left)
        if type(other) is _Fraction:
            from _sage_order import incompatible, _relations
            if self._s in ("c+", "c-"):
                sign = 1 if self._s == "c+" else -1
                return _relations[op](-sign if left else sign, 0)
            return incompatible(self, other, _relations[op])
        if type(other).__name__ == "RealIntervalElement":
            if self._s.startswith(("g", "h", "w")):
                if other._lo or other._hi:
                    raise TypeError("Use a real constant when comparing with a real interval.")
                other = 0
            elif other._lo != other._hi and not (self._s.startswith("z") or getattr(self, "_gaussian", False)
                                                 or self._s in ("c+", "c-") and not getattr(self, "_sr_infinity", False)):
                return _atoms()._IntervalRelation(self, other, op, left)
            elif type(other._lo) is float and (self._s == ("c-" if other._lo > 0 else "c+")
                                               and getattr(self, "_sr_infinity", False) or not self.variables() and _finite_real(self)):
                return _atoms()._IntervalRelation(self, other, op, left)  # (RIF(oo) > pi, RIF(oo) > SR(-oo))
        if self._s[:1] == "R" and (_is_poly(other) and not getattr(other._ring, "_symbolic", False) and other._ring.base_ring() is not SR_parent
                                   or type(other).__name__ == "FractionFieldElement") and not other.parent().characteristic():
            return op == "!="  # (an equation is no expression to compare with)
        if (self._s[:1] in ("z", "R", "g", "h", "w") or getattr(self, "_gaussian", False)
                or self._s in ("c+", "c-") or isinstance(other, Expression)
                and (other._s.startswith(("z", "g", "h", "w")) or getattr(other, "_gaussian", False))):
            from _sage_order import expression_order
            result = expression_order(self, other, op, left)
            if result is not None:
                return result
        if (_algebraic(other) and _sum_with_i(self)
                and (type(other).__name__ == "AlgebraicReal" or not _algebraic_constant(self))):
            o = _atom_s(other)
            return _one("rel", op, o, self._s) if left else _one("rel", op, self._s, o)
        if type(other).__name__ == "RealIntervalElement" and other._lo == other._hi:
            other = other._lo
        if op in ("==", "!=") and type(other).__name__ == "Polynomial_ff" and other._over_residues():
            return op == "!="
        if type(other).__name__ in ("MPolynomial", "MFraction"):
            from _sage_mpoly import _relation
            r = _relation(other, self, op, left=not left)
            if r is not None:
                return r
        if type(other).__name__ == "FractionFieldElement" and other._num.base_ring() is SR_parent:
            return NotImplemented  # (as in _bin)
        if (type(other).__name__ == "NumberFieldElement" and other._K._n > 2
                and not other._is_rational() and not self.variables() and _finite_real(self)):
            from _sage_nf import _nf_embedded
            from _sage_nf_more import _algebraic as image
            if _nf_embedded(other._K) and image(other)._is_real():
                return _atoms()._AlgebraicRelation(self, other, op, left)
        try:
            o = _to_s(other)
        except NotImplementedError:
            # A finite complex component can exceed the symbolic wire range.
            if op in ("==", "!=") and type(other).__name__ == "ComplexNumberMP":
                equal = self._mp_log_equal(other)
                if equal is not None:
                    return equal == (op == "==")
            if type(other).__name__ == "NumberFieldElement" and not self.variables():
                if self._s.startswith("z"):
                    return _atoms()._AlgebraicRelation(self, other, op, left)
                return NotImplemented  # (no form in radicals: compared as real or algebraic numbers there)
            raise
        except TypeError:
            # An element of a number field without an embedding is not in SR, nor a polynomial or a
            # fraction over it.
            if op in ("==", "!=") and (hasattr(other, "_K") or _is_poly(other) or type(other).__name__ == "FractionFieldElement"):
                return op == "!="
            if op in ("==", "!=") and type(other).__name__ == "FractionFieldElement":
                return NotImplemented  # (over AA, QQbar or GF(7): the fraction compares, a constant one as a number)
            raise
        if _algebraic(other) and not other._is_real() and (o is None or self._s in ("c+", "c-")):
            return _atoms()._AlgebraicRelation(self, other, op, left)
        if o is None and _algebraic(other) and other._is_real():
            coeffs = other._minpoly_coeffs()
            if not any(coeffs[1:-1]):
                q = -_Fraction(coeffs[0]) / coeffs[-1]
                root = _expr(abs(q)) ** _Fraction(1, len(coeffs) - 1)
                o = _to_s(root if other._cmp(0) > 0 else -root)
            elif len(coeffs) == 3:
                c, b, a = map(_Fraction, coeffs)
                mid = -b / (2 * a)
                radius = _expr(mid * mid - c / a) ** _Fraction(1, 2)
                o = _to_s(_expr(mid) + (radius if other._cmp(mid) > 0 else -radius))
        if o is None:
            if _algebraic(other):
                return _atoms()._AlgebraicRelation(self, other, op, left)
            return NotImplemented
        relation = _one("rel", op, o, self._s) if left else _one("rel", op, self._s, o)
        if op in ("==", "!="):
            # Keep the actual keys, including any cached hash from before
            # a change in the available number-field budget.
            relation._sides = self, other
        return relation

    def _sage_rel_from_left_(self, other, op):
        """The relation other op self, for a comparison typed with a number on
        the left: its sides stay as typed, as in Sage.  The interpreter calls
        this in place of the mirrored method; a Python float, complex or bool
        keeps Python's order (NotImplemented), as it does in Sage.

        EXAMPLES::

            sage: x = var('x')
            sage: 2 == x, 1/2 < x, RR(1.5) <= x
            (2 == x, (1/2) < x, 1.50000000000000 <= x)
            sage: (2 == x).lhs(), (2 == x).rhs(), 1.5r == x
            (2, x, x == 1.5)
        """
        if type(other) in (float, complex, bool):
            return NotImplemented
        return self._rel(_DUNDER_REL[op], other, left=True)

    def __eq__(self, o):
        if self._s[:1] == "R" and isinstance(o, Expression) and o._s[:1] == "R":
            # (two relations compare as Sage's: True or False)
            return _same_relation(self, o)
        return self._rel("==", o)
    def __ne__(self, o):
        if self._s[:1] == "R" and isinstance(o, Expression) and o._s[:1] == "R":
            return not _same_relation(self, o)
        return self._rel("!=", o)
    def __lt__(self, o): return self._rel("<", o)
    def __le__(self, o): return self._rel("<=", o)
    def __gt__(self, o): return self._rel(">", o)
    def __ge__(self, o): return self._rel(">=", o)

    def _log2_value(self):
        # Keep the named atom through subs and diff. For decisions and
        # simplification substitute its exact value, even inside a relation.
        if self._s == "cl" or "{cl}" in self._s:
            return _one("subs", self._s, "cl", log(2)._s)
        return self

    def __hash__(self):
        # an exact number hashes as that number (SR(1) == 1 with different
        # hashes broke dictionaries and sets: the systematic review's API-F2),
        # and a polynomial with rational coefficients as the polynomial does
        # (t == SR(t): R2-API-F1); cached
        if self._h is not None:
            return self._h[0]
        s = self._s
        h = value = None
        e = self
        if s[:1] == "R":
            # (x == 3 and 3 == x are equal, and x < 3 and 3 > x)
            kind, a, b = _relop(self._op()[0][4:]), hash(_side_key(self.lhs())), hash(_side_key(self.rhs()))
            if kind[0] == ">" or kind in ("==", "!=") and b < a:
                kind, a, b = _FLIPPED[kind], b, a
            h = hash((kind, a, b))
        if s.startswith("n") and s.endswith(";") and "/" in s:
            try:
                num, den = s[1:-1].split("/")
                value = _Fraction(int(num), int(den))
                h = hash(value)
            except ValueError:
                pass
        if h is None:
            h = _log_form(self, hashing=True)
            if isinstance(h, tuple):
                h, value = h
        # Both literal rationals and certified scalar reductions use
        # Fraction internally. Their keys must hash like Sage rationals.
        if isinstance(value, _Fraction) and value.denominator != 1:
            from sage_all import Rational
            h = hash(Rational(value))
        certified = h is not None
        if h is None and _FLOAT_TOKEN.search(s):
            # (x^2.0 is one key with x^2; x + 1.5 and x + 3/2 are two, equal
            # as they are, as in Sage)
            v = _whole_floats(self)
            if v._s != s:
                h = hash(v)
        if h is None and "F3:log" in s:
            # (log(2)*log(4) == 2*log(2)^2: one form over the primes)
            import _sage_logforms
            e = _sage_logforms.log_key(self)
            if e._s != s:
                h = _log_form(e, hashing=True)
                h = h[0] if isinstance(h, tuple) else h
        if h is None and not self.is_relational():
            terms = _sr_poly_terms(e, sorted(e._names()))
            if terms is not None:
                from _sage_poly import poly_hash
                h = poly_hash(terms)
        if h is None:
            h = hash(_hash_form(e._s))
        # value is an exact scalar or a certified linear representative,
        # never an approximation or the grid coordinates.
        self._h = h, certified, value
        return h

    def _compatible_keys(self, a, b):
        # Subtracting can cancel unsupported or over-budget subtrees.
        # A certificate for the difference alone therefore cannot justify
        # a new dictionary equality. Require each SR key's own reduction
        # (cached with its hash, including refusals) and compare the actual
        # hashes, also for non-SR numbers. A collision never proves equality.
        # A rational that is not an integer hashes as Sage's rationals do,
        # unlike the equal float: here it counts with the hash that equal
        # numbers of every type share (log(2)/log(4) == CC(0.5)).
        def key(v):
            h = hash(v)
            q = v._h[2] if isinstance(v, Expression) else v
            return _Fraction.__hash__(q) if isinstance(q, _Fraction) else h

        left, right = getattr(self, "_sides", (a, b))
        try:
            same = _value_hash(left) == _value_hash(right)
        except TypeError:
            return None
        if all(not isinstance(v, Expression) or v._h[1] for v in (left, right)):
            return same

    def _mp_log_equal(self, z):
        # The field normally rounds its other operand. Only a certified
        # logarithm can override that comparison, in either order.
        if ("F3:log" in self._s or "cp" in self._s or "P{ce}" in self._s) and not self.is_relational():
            return self._log_equal(self, z)

    def _log_equal(self, a, b):
        # Use the values certified independently for the actual keys.
        # A pair of quotients may have no *linear* common denominator.
        left, right = getattr(self, "_sides", (a, b))
        compatible = self._compatible_keys(a, b)
        if compatible is None:
            return None
        # Reject a different hash before expanding a possibly huge dyadic.
        if not compatible and type(right).__name__ == "ComplexNumberMP":
            if not right.real()._special and not right.imag()._special:
                return False

        def value(v):
            if isinstance(v, Expression):
                return v._h[2] if v._h[2] is not None else v
            if isinstance(v, (int, _Fraction)):
                return v
            if _algebraic(v):
                return v._q() if v._is_rational() else v  # (a Fraction equals no element of AA)
            if isinstance(v, complex) or type(v).__name__ in ("ComplexDoubleElement", "ComplexNumberMP"):
                # Only reached after the SR operand's own log certificate
                # was checked. Ordinary algebraic comparisons keep their
                # field's coercions in both operand orders.
                import _sage_logforms
                return _sage_logforms._complex_value(v)
            import _sage_qqbar
            if isinstance(v, float) or type(v).__name__ in _sage_qqbar._INEXACT_REAL:
                q = _sage_qqbar._exact_of_inexact(v)
                if q is not None and q is not False:
                    return q._q()

        x, y = value(left), value(right)
        if x is None or y is None:
            return None
        if not compatible:
            return False
        if not isinstance(x, Expression) and not isinstance(y, Expression):
            return x == y
        if isinstance(x, Expression) and isinstance(y, Expression):
            d = x - y
            return d.is_trivial_zero() or _log_form(d)
        if isinstance(b, Expression):
            return _log_form(a - b)
        return None

    def __bool__(self):
        """Whether a relation holds (False when it cannot be decided), or
        whether an expression is nonzero.

        EXAMPLES::

            sage: bool(x^2 - 1 == (x - 1)*(x + 1)), bool(x < x + 1), bool(x == 1)
            (True, True, False)

        A relation with an infinity: see _infinite_relation.
        """
        if isinstance(self._s, _AlgebraicWire):
            if _atom(self._s) is not None:
                return bool(_atom(self._s))
            if self.is_relational():
                a, b = self.lhs(), self.rhs()
                if a.is_relational() and b.is_relational():
                    import operator
                    op = self.operator()
                    return op in (operator.eq, operator.ne) and op(_same_relation(a, b), True)
                for t, other in ((a, b), (b, a)):
                    v = _atom(t._s)
                    if type(v).__name__ == "AlgebraicReal" and v and _sum_with_i(other):
                        raise TypeError("Cannot compare a real algebraic number with this complex sum.")
                if a.is_numeric() and b.is_numeric() and not (a._s.startswith("z") or b._s.startswith("z")):
                    return self.operator()(a.pyobject(), b.pyobject())
                if a._s == b._s or _atoms()._signs_out((a - b)._s, True) == "n0/1;":
                    return self.operator()(0, 0)
                if not (a - b).variables():
                    # (one of the two may have another name, or none: r^SR(3/4) beside r^(3/4), or 2^(3/8))
                    equal = _equal_algebraic(a, b)
                    if equal or equal is False and _relop(self._op()[0][4:]) in ("==", "!="):
                        return self.operator()(0, 0 if equal else 1)
            elif _atoms()._signs_out(self._s, True) == "n0/1;":
                return False
            elif not self.variables() and _equal_algebraic(self, Expression("n0/1;")):
                return False
            try:
                return bool(Expression(self._s.image()))
            except NotImplementedError:
                if self.variables():
                    if not self.is_relational() and _nonzero_proved(self):
                        return True
                    raise
                d = a - b if self.is_relational() else self
                re, im = _quick_signs(d)
                if not self.is_relational():
                    if re or im:
                        return True
                elif im:
                    return _relop(self._op()[0][4:]) == "!="
                elif im == 0 and re is not None:
                    return self.operator()(re, 0)
                raise
        self = self._log2_value()
        op = self._op()
        if op[0].startswith("rel:"):
            kind = _relop(op[0][4:])
            a, b = Expression(op[1]), Expression(op[2])
            if _HELD and a._s != b._s:
                # (the values of held integrals)
                u, v = _release(a, True), _release(b, True)
                if (u._s, v._s) != (a._s, b._s):
                    self, a, b = _one("rel", kind, u._s, v._s), u, v
                    if not self.is_relational():
                        return bool(self)
            inf = _infinite_relation(kind, a, b)
            if inf is not None:
                return inf
            if (kind not in ("==", "!=") and a.is_numeric() and b.is_numeric()
                    and (a._s[0] in "zghw" or b._s[0] in "zghw")):
                from _sage_order import _relations
                def scalar(v):
                    return v._gaussian_value() if v._s.startswith("z") else v.pyobject()
                return _relations[kind](scalar(a), scalar(b))
            if a._s[:1] == "R" or b._s[:1] == "R":
                # relations compared as expressions: the engine's difference
                # (a - b of two relations is a relation, 0 == 0: the
                # equality of x == RR(1.5) and x == RDF(1.5) was False).
                # Mirror images are equal, as in Sage: 2 == x and x == 2,
                # 2 < x and x > 2 (solve(x - 2, x) has 2 == x)
                if kind not in ("==", "!="):
                    return False
                z = a._s[:1] == b._s[:1] and _same_relation(a, b)
                return z if kind == "==" else not z
            if kind in ("==", "!="):
                expr, number = getattr(self, "_sides", (None, None))
                if (isinstance(expr, Expression) and expr._s.startswith("P{ce}")
                        and (type(number).__name__ == "NumberFieldElement" or _algebraic(number))):
                    from _sage_qqbar import _convert, _turns
                    if _turns(expr) is not None:
                        return (_convert(number) == _convert(expr)) == (kind == "==")
                if _unequal(a, b):
                    return kind == "!="
                if "F3:log" in self._s or "cp" in self._s or "P{ce}" in self._s:
                    equal = self._log_equal(a, b)
                else:
                    equal = _log_form(a - b)
                    if equal is True and not self._compatible_keys(a, b):
                        equal = None
                if equal is not None:
                    return equal if kind == "==" else not equal
                z = _call("is_zero", (a - b)._s)[0] == "1"
                # (a constant the enclosure cannot separate from 0: exactly,
                # when it is algebraic)
                xs = _exact_sign(a - b) if not z and not (a - b).variables() and _call("const_sign", (a - b)._s)[0] == "" else None
                if xs is not None:
                    z = xs == 0
                elif not z and not (a - b).variables():
                    z = bool(_equal_algebraic(a, b))
                if not z and _ASSUMPTIONS and (a - b).variables() and _implied("==", a - b) is True:
                    # (the assumptions pin a - b to 0: x >= 0 and x <= 0)
                    z = True
                if not z and _ASSUMPTIONS and (a - b).variables():
                    # the rewritten difference tested directly: bool() of
                    # (rewrite == 0) came back here and rewrote again,
                    # without end when the rewrite changed nothing (any
                    # comparison under assume(x > 0): the review's SOLVE2-F6)
                    z = _call("is_zero", _assume_rewrite(a - b).expand()._s)[0] == "1"
                if not z:
                    z = _zero_at_exact_floats(a - b) or _zero_over_logs(a - b)
                if not z and ("_part1{" in self._s or "F9:conjugate" in self._s):
                    z = _equal_by_parts(a - b)
                if not z and len(self._s) < 20000 and _HAS_CALLS.search(self._s):
                    import _sage_identities
                    z = _sage_identities.equal(a - b)
                return z if kind == "==" else not z
            if (a - b).variables():
                if kind in ("<=", ">=") and (a - b).is_zero():
                    # (equal sides: x^0.5 <= sqrt(x))
                    return True
                if "F3:abs" in self._s or "_part1{" in self._s:
                    # (abs(x) >= 0 for every number x, by the form of the difference)
                    d, strict = _positive_form(kind, a, b)
                    d = _exact_values(d)
                    if d is not None and (_is_positive if strict else _is_nonneg)(d):
                        return True
                if _ASSUMPTIONS:
                    for r in _ASSUMPTIONS:
                        if _assumed_relation(r, self):
                            return True
                    # (what the assumptions imply: assume(x > 1) gives x > 0)
                    # (the interval bounds first; then a positive multiple of one assumption, in one variable
                    # with a constant offset too, which also decides irrational constants: assume(x > pi) gives
                    # x > 3, assume(x > y) gives pi*x > pi*y; no offset in several, where Maxima doesn't:
                    # x >= y + 1 doesn't give x > y in Sage)
                    return _implied(kind, a - b) is True or _implied_offset(*_positive_form(kind, a, b), offset=len((a - b).variables()) == 1)
                return False
            # constants: only a certified sign of a - b decides (exact for
            # rationals and algebraic numbers); undecided and not real are False, as in Sage
            sg = _const_sign(_difference(a, b))
            if sg is None and (_equal_algebraic(a, b) or _log_form(a - b) or _zero_over_logs(a - b)):
                sg = 0  # (log(8)/log(2) <= 3: proved equal, as == is)
            return sg is not None and {"<": sg < 0, "<=": sg <= 0, ">": sg > 0, ">=": sg >= 0}[kind]
        return not self.is_zero()

    def add_to_both_sides(self, x):
        """The relation with x added to both sides (self + x).

        EXAMPLES::

            sage: (x - 1 == 3).add_to_both_sides(1), (x < 3).add_to_both_sides(x)
            (x == 4, 2*x < x + 3)
        """
        _need_rel(self)
        return self + x

    def subtract_from_both_sides(self, x):
        """The relation with x subtracted from both sides (self - x).

        EXAMPLES::

            sage: (x + 1 == 3).subtract_from_both_sides(1)
            x == 2
        """
        _need_rel(self)
        return self - x

    def multiply_both_sides(self, x):
        """Both sides multiplied by x (self*x).  An inequality flips for a
        negative constant x, where Sage keeps its direction, and a factor of
        unknown sign raises ValueError.

        EXAMPLES::

            sage: (x + 1 == 3).multiply_both_sides(2), (x < 3).multiply_both_sides(2)
            (2*x + 2 == 6, 2*x < 6)
            sage: (x < 3).multiply_both_sides(-2)  # sagebrush only
            -2*x > -6

        Where Sage keeps an inequality's direction although the result is
        false, Sagebrush flips it or refuses::

            sage: var('y')
            y
            sage: -(x < 3), 2 - (x < 3), (x == 3) - (x < 1)  # sagebrush only
            (-x > -3, -x + 2 > -1, 0 > 2)
            sage: (x < 3)*(y == -2)  # sagebrush only
            x*y > -6
            sage: (x < 3).multiply_both_sides(y)  # sagebrush only
            Traceback (most recent call last):
            ...
            ValueError: The direction of the inequality is not determined.
            sage: (x < 3)^2  # sagebrush only
            Traceback (most recent call last):
            ...
            ValueError: The direction of the inequality is not determined.
            sage: (x < 3) - (x < 1)  # sagebrush only
            Traceback (most recent call last):
            ...
            ValueError: The direction of the inequality is not determined.
        """
        _need_rel(self)
        return self * x

    def divide_both_sides(self, x):
        """Both sides divided by x (self/x), as multiply_both_sides.

        EXAMPLES::

            sage: (2*x == 6).divide_both_sides(2), (x == 3).divide_both_sides(x)
            (x == 3, 1 == 3/x)
        """
        _need_rel(self)
        return self / x

    def lhs(self):
        """The left-hand side of an equation (also left()).

        EXAMPLES::

            sage: (x^2 == 4).lhs(), (x < 1).left_hand_side()
            (x^2, x)
        """
        op = self._op()
        if not op[0].startswith("rel:"):
            raise AttributeError("lhs: not a relation")
        return Expression(op[1])

    def rhs(self):
        """The right-hand side of an equation (also right()).

        EXAMPLES::

            sage: (x^2 == 4).rhs(), (x < 1).right()
            (4, 1)
        """
        op = self._op()
        if not op[0].startswith("rel:"):
            raise AttributeError("rhs: not a relation")
        return Expression(op[2])

    left = left_hand_side = lhs
    right = right_hand_side = rhs

    def negation(self):
        """The complementary relation, with the same operands."""
        _need_rel(self)
        tag, a, b = _rel_sides(self)
        return _one("rel", _REL_NEG[_relop(tag)], a._s, b._s)

    # --- printing
    def __repr__(self):
        if self._repr is None:
            self._repr = _call("str", self._s)[0].replace(_BESSEL_I, "bessel_I")
        return self._repr

    __str__ = __repr__

    def _latex_(self):
        t = _call("latex", self._s)[0].replace(_BESSEL_I, "bessel_I")
        if "{\\rm " in t and "F9:" in self._s:
            t = _latex_parts(t)
        if not _LATEX_NAMES:
            return t
        new = {}
        for n, l in _LATEX_NAMES.items():
            # (the symbol alone, as written or as rendered: _y is _{y})
            if n not in _LATEX_SYM:
                _LATEX_SYM[n] = _call("latex", _sym_s(n))[0]
            if t == n or t == _LATEX_SYM[n]:
                return l
            new["\\mathit{%s}" % n] = l
            if "_{" in _LATEX_SYM[n]:
                # (an indexed symbol is written so inside an expression too: a_{0}, \\mathit{al}_{0})
                new[_LATEX_SYM[n]] = l
        # (every name in one pass, the longest first: a latex_name is never read again, though it may look like
        # another variable: var('u', latex_name='m_{0}') beside var('m_0', latex_name='M'))
        return _re.sub(r"(?<![A-Za-z\\])(?:%s)|%s" % (
            "|".join(_re.escape(k) for k in sorted(new, key=len, reverse=True)),
            "|".join(_re.escape(k) for k in sorted(new, key=len, reverse=True) if k.startswith("\\"))), lambda m: new[m.group()], t)

    def __format__(self, spec):
        if spec:
            r = _call("number", self._s)
            if r[0] == "f" and r[3:4] in (["CC"], ["CDF"]):
                # (1.5 + 2.0*I, an element of CC in Sage, formats as one)
                return format(self.pyobject(), spec)
            if "." in spec:
                # (as Sage; the first three letters of pi + 1 are no precision)
                raise TypeError("unsupported format string passed to sage.symbolic.expression.Expression.__format__")
        return format(str(self), spec)

    # --- structure
    def _op(self):
        return _call("operator", self._s)

    def variables(self):
        """The variables, sorted.

        EXAMPLES::

            sage: var('y z')
            (y, z)
            sage: (x + z*y).variables()
            (x, y, z)
        """
        return tuple(Expression(_sym_s(n)) for n in _call("variables", self._s) if n)

    arguments = args = variables

    def _names(self):
        return [n for n in _call("variables", self._s) if n]

    def operator(self):
        """The top-level operation.

        EXAMPLES::

            sage: (x^2).operator(), (x + 1).operator()  # sagebrush only
            (<built-in function pow>, <built-in function add>)
            sage: f = function('f'); d = (f(x^2).diff(x)/(2*x)).operator(); d, d(x), d.function()
            (D[0](f), diff(f(x), x), f)
        """
        import operator as o
        tag = self._op()[0]
        if tag == "add":
            return o.add
        if tag == "mul":
            return o.mul
        if tag == "pow":
            return o.pow
        if tag.startswith("rel:"):
            return {"Eq": o.eq, "Ne": o.ne, "Lt": o.lt, "Le": o.le, "Gt": o.gt, "Ge": o.ge}[tag[4:]]
        if tag.startswith("fun:"):
            f = _OPERATORS.get(tag[4:]) or _functions.get(tag[4:]) or NewSymbolicFunction(tag[4:])
            if self._s[:1] != "D":
                return f
            # (D<bytes>:<name><m>,<i>,...,: the derivative by those arguments)
            n, _, rest = self._s[1:].encode().partition(b":")
            m, *idx = rest[int(n):].split(b",", int(rest[int(n):].partition(b",")[0]) + 1)[:-1]
            return FDerivativeOperator(f, [int(i) for i in idx])
        return None

    def operands(self):
        """The operands of the top-level operation.

        EXAMPLES::

            sage: (x^2 + 3*x).operands()
            [x^2, 3*x]
        """
        return [Expression(s) for s in self._op()[1:]]

    def number_of_operands(self):
        """The number of operands (also nops()).

        EXAMPLES::

            sage: (x + 1).number_of_operands(), (x^2).nops()
            (2, 2)
        """
        return len(self._op()) - 1

    nops = number_of_operands

    def is_symbol(self):
        """Whether the expression is a single variable.

        EXAMPLES::

            sage: x.is_symbol(), (x + 1).is_symbol()
            (True, False)
        """
        return self._s.startswith("s")

    def is_numeric(self):
        """Whether the expression is a number.

        EXAMPLES::

            sage: SR(2/3).is_numeric(), pi.is_numeric()
            (True, False)
        """
        return self._s[0] in "nzfgdhmw" or _atom(self._s) is not None

    def is_constant(self):
        """Whether the expression has no variables.

        EXAMPLES::

            sage: pi.is_constant(), x.is_constant()
            (True, False)
        """
        return not self._names()

    def is_relational(self):
        """Whether the expression is an equation or inequality.

        EXAMPLES::

            sage: (x == 1).is_relational(), (x + 1).is_relational()
            (True, False)
        """
        return self._s.startswith("R")

    def truncate(self):
        """The expression itself: only a series has an O-term to leave out.

        EXAMPLES::

            sage: (x + 1).truncate()
            x + 1
        """
        return self

    def is_zero(self):
        """Whether the expression is zero (after simplification).

        EXAMPLES::

            sage: (x - x).is_zero(), (sin(x)^2 + cos(x)^2 - 1).is_zero()
            (True, True)

        A floating-point number counts as the exact number it is, and
        logarithms of products as sums::

            sage: (x^0.5 - sqrt(x)).is_zero(), (x^0.1 - x^(1/10)).is_zero()
            (True, False)
            sage: (log(2)*log(4) - 2*log(2)^2).is_zero(), (x*(log(6) - log(2) - log(3))).is_zero()
            (True, True)
            sage: (sin(x^0.5) - sin(sqrt(x))).is_zero(), (log(10)^3 - (log(2) + log(5))^3).is_zero()  # sagebrush only (Sage: False)
            (True, True)
            sage: bool(log(6) <= log(2) + log(3))  # sagebrush only (Sage: False)
            True
            sage: (sin(2*x) - 2*sin(x)*cos(x)).is_zero(), bool(cos(2*x) == cos(x)^2 - sin(x)^2)
            (True, True)
        """
        if self.is_relational():
            return not bool(self)
        self = _release(self, True)._log2_value()
        proved = _log_form(self)
        if proved is not None:
            return proved
        return (_call("is_zero", self._s)[0] == "1" or _zero_at_exact_floats(self) or _zero_over_logs(self)
                or not self.variables() and bool(_equal_algebraic(self, Expression("n0/1;"))))

    def _zero_status(self):
        """True when the expression is proved identically zero, False when it is proved not to be (it takes a nonzero
        value somewhere), None when neither is proved, or when the expression has floating-point numbers.  is_zero() is
        True in the first case, and also where simplify_full() gives 0.

        EXAMPLES::

            sage: (sin(2*x) - 2*sin(x)*cos(x))._zero_status(), sin(x)._zero_status()
            (True, False)
        """
        proved = _log_form(self)
        if proved is not None:
            return proved
        return {"1": True, "0": False}.get(_call("zero_status", self._s)[0])

    def is_trivial_zero(self):
        """Whether the expression is literally 0.

        EXAMPLES::

            sage: SR(0).is_trivial_zero(), (x - x).is_trivial_zero()
            (True, True)
        """
        return self._s == "n0/1;"

    def is_integer(self):
        """Whether the expression is an integer.

        EXAMPLES::

            sage: SR(3).is_integer(), (x + 1).is_integer()
            (True, False)
            sage: (log(4)/log(2)).is_integer(), (log(3)/log(2)).is_integer()
            (True, False)
            sage: w = SR.var('w', domain='integer'); w.is_integer(), (w^2 + 1).is_integer(), (w/2).is_integer()
            (True, True, False)
        """
        v = _py_number(self._s)
        if _algebraic(v):
            return v.is_integer()
        if isinstance(v, int) and not isinstance(v, float):
            return True
        # a symbol declared or assumed integer or even (not 'odd', as Sage), a solution family's integer
        # variable z<k>, or sums, products, natural powers, abs and factorial of such ((w + 1).is_integer()
        # was False)
        if self._s[:1] == "s":
            n = str(self)
            if n in _FAMILY_INTEGERS:
                return True
            return any(isinstance(r, _Feature) and str(r._v) == n and r._kind in ("integer", "even") for r in _ASSUMPTIONS)
        if self.is_numeric() or self.is_relational():
            return False
        op = self._op()
        if "F3:log" in self._s and not self._names():
            # (a constant that the logarithms' rules prove to be a rational number: log(4)/log(2))
            q = _log_form(self, hashing=True)
            if isinstance(q, tuple):
                return isinstance(q[1], (int, _Fraction)) and _Fraction(q[1]).denominator == 1
            # ((log(4)/log(2))^2: a value beside an integer, and proved equal to it)
            b = _ball(self, 128)
            if b not in (None, "base"):
                (m, t), _ = b[0]
                near = round(_Fraction(m) * _Fraction(2) ** t) if abs(t) < 1000 else 0
                if near and bool(self == near):
                    return True
        if op[0] == "pow":
            k = _py_number(op[2])
            return isinstance(k, int) and k >= 0 and Expression(op[1]).is_integer()
        return op[0] in ("add", "mul", "fun:abs", "fun:factorial") and all(Expression(t).is_integer() for t in op[1:])

    def is_positive(self):
        """Whether this expression is known to be real and positive.  With a variable, False means "not known to be
        positive for every value"; a constant whose sign can't be proven is a ValueError.

        EXAMPLES::

            sage: gamma(1/3).is_positive(), (e^-1000).is_positive(), (-pi).is_positive(), sqrt(SR(-2)).is_positive()
            (True, True, False, False)
            sage: x.is_positive(), (x^2).is_positive(), exp(x).is_positive()
            (False, False, False)
            sage: zeta(3).is_positive()  # sagebrush only (Sage: False)
            True
        """
        if self._s.startswith(("f", "d", "m")):
            return bool(_py_number(self._s) > 0)
        if self._s.startswith(("g", "h", "w")):
            z = _any_number(self._s)
            return bool(z.imag() == 0 and z.real() > 0)
        if self._names() or self._s[:1] == "R":
            return _is_positive(self, sage="signs")
        if self._s == "c+":
            return True
        if self._s in ("c-", "cu", "c?") or _is_directed(self._s):
            return False
        sg = _const_sign(self)
        if sg is None and not _not_real(self):
            if _is_positive(self, sage="signs"):
                return True
            if _log_form(self) or _zero_over_logs(self):
                return False
            raise ValueError("The sign of %s is not determined." % self)
        return sg == 1

    def is_real(self):
        """Whether the expression is known to be real: real constants,
        symbols declared or assumed real (or integer, positive, ...), and
        sums, products, integer powers and real functions of such.

        EXAMPLES::

            sage: u = var('u', domain='real')
            sage: u.is_real(), x.is_real(), SR(2).is_real(), sqrt(-1).is_real()
            (True, False, True, False)
            sage: (u^2 + 1).is_real(), (x^2).is_real(), sqrt(u).is_real(), sin(u).is_real()
            (True, False, False, True)
            sage: arcsin(1/3).is_real(), arccosh(2).is_real(), arcsin(2).is_real()  # sagebrush only
            (True, True, False)
            sage: forget()
        """
        return _is_real(self, sage=True)

    def is_rational_expression(self):
        """Whether the expression is a rational function: a quotient of
        polynomials in its variables, with any constants.

        EXAMPLES::

            sage: (1/(x + 1)).is_rational_expression(), sin(x).is_rational_expression()
            (True, False)
            sage: (x^2 + 1/x).is_rational_expression(), SR(pi).is_rational_expression()
            (True, True)
            sage: (1/(1 + sqrt(x)) + 1/(1 - sqrt(x))).is_rational_expression()
            False
        """
        # (by its form: sums, products and integer powers of variables and constants)
        if self.is_relational():
            return False
        if not self.variables():
            return True
        op = self._op()
        if op[0] == "pow":
            n = _py_number(op[2])
            return isinstance(n, int) and Expression(op[1]).is_rational_expression()
        if op[0] in ("add", "mul"):
            return all(Expression(t).is_rational_expression() for t in op[1:])
        return self._s[:1] == "s"

    def is_polynomial(self, var):
        """Whether the expression is a polynomial in x.

        EXAMPLES::

            sage: (x^2 + 1).is_polynomial(x), (1/x).is_polynomial(x)
            (True, False)
        """
        try:
            self.coefficients(var)
            return True
        except ValueError:
            return False

    # --- substitution and evaluation
    def subs(self, *args, **kw):
        """subs(x=2), subs({x: 2}), subs(x == 2), subs([x == 1, y == 2]).

        EXAMPLES::

            sage: f = x^2 + 1
            sage: f.subs(x=2), f.subs({x: x + 1}), f.subs(x == 3)
            (5, (x + 1)^2 + 1, 10)

        A power is replaced in a denominator too, where it is the
        reciprocal power (Sage 10.10 leaves it, 43/x^2)::

            sage: ((1 + x^2)/x^2).subs({x^2: 42}), (1/sqrt(x)).subs({sqrt(x): 2})  # sagebrush only
            (43/42, 1/2)

        Not for a value that is or may be 0, nor where the reciprocal has
        its own rule, nor where it doesn't occur::

            sage: v = sqrt(3 + 2*sqrt(2)) - 1 - sqrt(2)
            sage: (1/x^2).subs({x^2: v}), (1/x^2).subs({x^2: 0}), (1/x^2).subs({x^2: 4, 1/x^2: 3})
            (x^(-2), x^(-2), 3)
            sage: var('y'); y.subs({x^2: 1.0e308}), (x^2).subs({x^2: 1.0e308})
            y
            (y, 1.00000000000000e308)
            sage: ((1 + x^2)/x^2).subs({x^2: (y + 1)^2000})  # sagebrush only
            ((y + 1)^2000 + 1)/(y + 1)^2000
            sage: v = (abs(y) - y)*(abs(y) + y); (1/x^2).subs({x^2: v})
            x^(-2)

        Nor where the value's structure doesn't prove it nonzero (left
        undecided, as Sage leaves it; the proof takes a step a node, never a
        sign test that could expand the value)::

            sage: ((1 + x^2)/x^2).subs({x^2: 1 + (y + pi)^2000})  # sagebrush only (proved positive by its structure; Sage leaves 1/x^2)
            ((pi + y)^2000 + 2)/((pi + y)^2000 + 1)
            sage: var('z'); (1/x^2).subs({x^2: (1 + cos(y) + I*sin(y) + cos(z) + I*sin(z))^20 - 1})
            z
            x^(-2)
            sage: w = 1 + cos(y) + sin(y) + cos(2*y) + sin(2*y) + cos(3*y) + I*sin(3*y)
            sage: (1/x^2).subs({x^2: w^12 - 1}), (1/x^2).subs({x^2: (1 + cos(y) + I*sin(y))^12*(1 + cos(z) + I*sin(z))^12 - 1})
            (x^(-2), x^(-2))
            sage: v = sum(1/(1 + sqrt(2 - 2*y) + cos(k*y))^3 for k in range(1, 9)); (1/x^2).subs({x^2: v})
            x^(-2)
            sage: (1/x^2).subs({x^2: (1 + 1/cos(y) + I/sin(y) + 1/cos(z) + I/sin(z))^20 - 1})
            x^(-2)

        A rule for a part of an expression comes before one for the whole::

            sage: (x^2).subs({x: 2, x^2: 9}), sin(x).subs({sin(x): 5, x: 0}), (x^2).subs({x^2: 9})
            (4, 0, 9)
            sage: (x^2).subs({x: pi, x^2: 5, pi^2: 7}), (x + 1).subs({x: 0, 1/x: 2})
            (7, 1)

        One name takes one value; the same value twice is accepted::

            sage: (x + y).subs({x: 1}, x=2)
            Traceback (most recent call last):
            ...
            ValueError: duplicate substitution for x, got values 1 and 2
            sage: (x + y).subs({x: 1}, x=1)  # sagebrush only (Sage: ValueError)
            y + 1

        A symbolic power's reciprocal, however it is written::

            sage: (1/x^y).subs({x^y: 5}), (1/x^(1 - y)).subs({x^(1 - y): 5})
            (1/5, 1/5)
            sage: (x^(y - 1)).subs({x^(1 - y): 5})  # sagebrush only (Sage: x^(y - 1))
            1/5
        """
        pairs = []

        def replacement(v):
            return _atom_s(v) if _algebraic(v) else _expr(v)._s

        def add(a):
            a = _uncalled(a)
            if isinstance(a, dict):
                for k, v in a.items():
                    pairs.extend((replacement(k), replacement(v)))
            elif isinstance(a, (list, tuple)):
                for r in a:
                    add(r)
            elif isinstance(a, Expression) and a.is_relational():
                pairs.extend((a.lhs()._s, a.rhs()._s))
            else:
                raise TypeError("subs: expected a relation or a dictionary, got %r" % (a,))
        for a in args:
            add(a)
        for k, v in kw.items():
            pairs.extend((_sym_s(k), replacement(v)))
        numbers = any(k[:1] in _NUMBER_WIRES for k in pairs[::2])
        if numbers and any(k[:1] == "P" for k in pairs[::2]):
            # (0, 1 and -1 are never replaced)
            pairs = [t for k, v in zip(pairs[::2], pairs[1::2]) if k not in ("n0/1;", "n1/1;", "n-1/1;") for t in (k, v)]
        if not pairs:
            return self
        # (one expression with two values: Sage's error; the first value won,
        # and f.subs(solve(...)) with two roots gave f at the first)
        # (x^2.0 is x^2 here)
        if _FLOAT_TOKEN.search(self._s) or any(_FLOAT_TOKEN.search(k) for k in pairs[0::2]):
            pairs = _whole_keys(self, pairs)
        seen = {}
        for k, v in zip(pairs[0::2], pairs[1::2]):
            k = _whole_floats(Expression(k))._s
            if _whole_floats(Expression(seen.get(k, v)))._s != _whole_floats(Expression(v))._s:
                raise ValueError("duplicate substitution for %s, got values %s and %s"
                                 % (Expression(k), Expression(seen[k]), Expression(v)))
            seen[k] = v
        # a power's reciprocal too: x^2 -> 42 also replaces x^(-2) by 1/42, the
        # form a denominator x^2 takes ((1 + x^2)/x^2 gave 43/x^2, as Sage
        # 10.10, which is the issue's wrong answer; it is 43/42)
        # (only a reciprocal that occurs in the expression and has no rule of
        # its own, and only a value proved nonzero: the inverse isn't built
        # otherwise, so y.subs({x^2: 1e308}) and a huge replacement stay as
        # cheap as before, and an exact zero isn't inverted)
        keys = set(pairs[0::2])
        extra = []
        for i in range(0, len(pairs), 2):
            k = Expression(pairs[i])
            op = k._op()
            if op[0] != "pow":
                continue
            x = Expression(op[2])
            symbolic = x._op()[0] != "rational"
            if symbolic and (op[1] == "ce" or _call("number", x._s)[0] or _negative_multiple(x)):
                # (a symbolic exponent too: x^y -> 5 makes 1/x^y 1/5; not
                # e^x or x^(-y), as Sage)
                continue
            if symbolic and any(_to_s(_expr(w)) in keys for w in k.variables()):
                # (x or y has a value of its own, which 1/x^y takes, as in Sage)
                continue
            rk = _one("pow", op[1], _to_s(-Expression(op[2])))
            if rk._s in keys or rk._op()[0] != "pow" or rk._s not in self._s:
                continue
            v = Expression(pairs[i + 1])
            if symbolic and (v._s == "n0/1;" or not v.variables() and len(v._s) < 4000 and v.is_zero()):
                raise ValueError("power::eval(): division by zero")
            if symbolic or _nonzero_proved(v):
                keys.add(rk._s)
                extra.extend((rk._s, _one("pow", pairs[i + 1], _to_s(-1))._s))
        if isinstance(self._s, _AlgebraicWire) or any(isinstance(k, _AlgebraicWire) for k in pairs[::2]):
            pairs = _atoms()._atom_substitutions(self._s, pairs)
            result = _one("subs", self._s, *(pairs + extra))
        elif numbers and not any(k[:1] == "P" for k in pairs[::2]):
            import _sage_identities
            result = _sage_identities.with_numbers(self, dict(zip(pairs[0::2], pairs[1::2])))
        elif _by_operands(pairs):
            result = _operands_first(self._s, pairs + extra)
        else:
            result = _one("subs", self._s, *(pairs + extra))
        if self._keeps_operand and result._s == self._s:
            return self
        if isinstance(result._s, _AlgebraicWire):
            result = Expression(_atoms()._signs_out(result._s))
        if "sage:" in result._s:
            result = _reduce_calls(result, "sage:", _BUILTIN_CALLS)
        if "F9:factorial1{" in result._s and _re.search(r"F9:factorial1\{[gh]", result._s):
            # (factorial(x) at x = 1.0*I)
            result = _reduce_calls(result, "F9:factorial", {"fun:factorial": _complex_factorial_call})
        if "F8:binomial" in result._s:
            from sage_all import binomial
            def choose(args):
                if all(t.is_numeric() for t in args):
                    return binomial(*args)
                return _one("fun", "binomial", *(t._s for t in args))
            result = _reduce_calls(result, "F8:binomial", {"fun:binomial": choose})
        for name, part in _PART_CALLS.items():
            # (real_part(x) at x = 1 + I is 1)
            if name in result._s and result._s != self._s:
                result = _reduce_calls(result, name, {"fun:" + name.split(":")[1]: part})
        if "F4:@max" in result._s:
            result = _reduce_calls(result, "F4:@max", {"fun:max": _symbolic_max})
        if result._s != self._s and _LEFT_CALLS.search(result._s) and _FOR_REVISION.search(result._s):
            import _sage_identities
            result = _sage_identities.revised(result, self)
        return result

    substitute = subs

    def __call__(self, *args, **kw):
        """f(2), f(x=2): substitute (positionally, in the order of variables()).

        EXAMPLES::

            sage: var('y')
            y
            sage: f = x^2 + y
            sage: f(2, 3), f(x=1), f(y=x)  # sagebrush only
            (7, y + 1, x^2 + x)
        """
        names = self._names()
        if len(args) > len(names):
            raise ValueError("the number of arguments must be less than or equal to %d" % len(names))
        d = {Expression(_sym_s(n)): a for n, a in zip(names, args)}
        return self.subs(d, **kw)

    def function(self, *args):
        """The callable expression args |--> self (what f(x) = ... makes).

        EXAMPLES::

            sage: (x^2 + 1).function(x)
            x |--> x^2 + 1
            sage: (x^2 + 1).function(x)(3)
            10
        """
        from _sage_lang import SymbolicFunction
        return SymbolicFunction(self, args)

    def n(self, prec=None, digits=None):
        """The numerical value: an element of RR, or of CC if it is complex
        (or of RealField(prec), ComplexField(prec)).

        More digits of an unevaluated integral are an estimate, not a proof: two quadratures with other nodes and at
        another precision agree on them. If they don't, an error says so.

        EXAMPLES::

            sage: pi.n(), sqrt(2).n(), (1 + I).n(), exp(1).N()  # sagebrush only
            (3.14159265358979, 1.41421356237310, 1.00000000000000 + 1.00000000000000*I, 2.71828182845905)
            sage: erf(1).n(prec=53, digits=3)
            0.842700792949715
            sage: m = integrate(exp(-x^2)*log(x), x, 4, 5)
            sage: m.n()  # sagebrush only
            1.93316636034285e-8
            sage: m.n(100)  # sagebrush only
            1.9331663603428459630826807839e-8
            sage: integrate(exp(-x)*log(x), x, 0, oo, hold=True).n(150)  # sagebrush only
            -0.57721566490153286060651209008240243104215934
            sage: integrate(abs(x - 1/3), x, 0, 1, hold=True).n(100)  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: cannot evaluate integrate(abs(x - 1/3), x, 0, 1) at 100 bits...
            sage: t = var('t'); (t + pi).n(100), (pi/t^2).n()  # sagebrush only
            (t + 3.1415926535897932384626433833, 3.14159265358979/t^2)
        """
        if prec is not None:
            digits = None  # (prec counts, as in Sage)
        if self.is_relational():
            return _one("rel", _relop(self._op()[0][4:]), _expr(self.lhs().n(prec, digits))._s, _expr(self.rhs().n(prec, digits))._s)
        if _atom(self._s) is not None:
            return _atom(self._s).n(prec, digits)
        if _has_closed_sum(self):
            raise TypeError("cannot evaluate symbolic expression numerically")
        if "F9:integrate4{" in self._s:
            from _sage_real import _asked_prec
            bits = _asked_prec(prec, digits)
            if bits == 54 and not _free_names(self):
                # (15 digits are 54 bits by Sage's count, and a double has them)
                v = self.n()
                return float(v) if isinstance(v, float) else v
            if self._s.startswith("F9:integrate4{"):
                if _same(*self.operands()[2:]) or _closed(self):
                    return _integral_value(*self.operands(), bits)
            else:
                if bits is not None and bits > 54:
                    return self._n_partial(prec, digits) if _free_names(self) else _integrals_inside(self, bits)
                reduced = _evaluate_integrals(self, bits)
                if reduced._s != self._s:
                    return reduced.n(prec, digits)
        if self._names():
            return self._n_partial(prec, digits)
        if isinstance(self._s, _AlgebraicWire):
            r = _atoms()._function_value(self, prec, digits)
            if r is not None:
                return r
        if _HELD_CALLS:
            self = _release(self, True)
        if _is_directed(self._s):
            raise TypeError("Python infinity cannot have complex phase.")
        if self._s.startswith("F4:@max") and self._op()[0] == "fun:max":
            return max(t.n(prec, digits) for t in self.operands())
        import _sage_real
        # Modified Bessel calls use the MP evaluator even at 53 bits.
        if digits is not None or (prec is not None and int(prec) != 53) or _BESSEL_I in self._s:
            return _sage_real.N(self, prec, digits)
        v = _sage_real._certified_n(self, 53)
        if v is not None:
            return v
        # A function without an enclosure selects the original evaluator
        # for the whole expression, including its range checks.
        self = self._base_conjugates()
        re, im = _call("n", _lower_special(self._s))
        re, im = float(re), float(im)
        if re != re or im != im:
            # NaN from the doubles can be an overflow inside the expression
            # (n(10^400*pi): inf*pi is taken as complex): the 53-bit MP
            # evaluation decides; where it fails too, the doubles' NaN stays
            import _sage_real
            import _sage_lang
            try:
                v = _sage_real.evaluate(self, 53, _sage_lang._rr_mp())
            except (NotImplementedError, TypeError, ValueError, ArithmeticError):
                v = None
            if isinstance(v, _sage_real.RealNumberMP) and v._special != "nan":
                from sage_all import RR
                return RR(v)
            if isinstance(v, _sage_real.ComplexNumberMP) and "nan" not in (v.real()._special, v.imag()._special):
                # (CC's numbers are doubles: an error, not NaN)
                raise NotImplementedError("the value %s is past the range of CC's numbers, which are doubles in Sagebrush" % (v,))
        if im == 0:
            from _sage_lang import RealNumber
            if re == re and not _NORMAL_MIN < abs(re) < _INF:
                # an infinity, a zero or a subnormal double: RR's value may
                # be past the doubles (n(exp(1000))), so the expression is
                # evaluated in the 53-bit MP field, operation by operation as
                # Sage evaluates it in RR (n(pi^-700) is RR(pi)^-700); where
                # that is not available, an error rather than a wrong value
                import _sage_real
                import _sage_lang
                from sage_all import RR
                try:
                    # (in RR's own MP field, whose arithmetic stays MP)
                    v = _sage_real.evaluate(self, 53, _sage_lang._rr_mp())
                except NotImplementedError as err:
                    if _re.search(r"(?:^|\{)z", self._s):
                        # (with a complex number in it, the expression is
                        # CC's, whose numbers are doubles: as before)
                        return RealNumber(re)
                    raise NotImplementedError("the value of %s in RR (the doubles give %r): %s" % (self, re, err))
                if not isinstance(v, _sage_real.RealNumberMP):
                    raise NotImplementedError("the value of %s in RR: the doubles give %r, the MP evaluation %s" % (self, re, v))
                return RR(v)
            return RealNumber(re)
        from _sage_matrix import ComplexNumber
        return ComplexNumber(re, im)

    def _base_conjugates(self):
        # The original evaluator formed constant conjugates from the two
        # parts before approximation, even at higher requested precision.
        if "F9:conjugate1{" not in self._s:
            return self
        op = self._op()
        if op[0] == "fun:conjugate":
            # (the two parts as doubles: only where 53 bits are asked for)
            x = Expression(op[1])._base_conjugates()
            c = complex(x)
            return _expr(c.real) - Expression(_call("const", "I")[0]) * _expr(c.imag)
        rules = []
        for s in op[1:]:
            if "F9:conjugate1{" in s:
                rules.extend((s, Expression(s)._base_conjugates()._s))
        return _one("subs", self._s, *rules)

    def _n_partial(self, prec, digits):
        # numerical approximation of the constants of an expression with variables
        ops = self._op()
        tag = ops[0]
        if tag in ("symbol",):
            return self
        if tag in ("rational", "complex", "float", "constant"):
            return _expr(self.n(prec, digits))
        kids = [Expression(s) for s in ops[1:]]
        if tag == "pow" and isinstance(_py_number(kids[1]._s), int):
            # (a whole exponent is no approximate number: 3.14159265358979*meter/second^2)
            return kids[0]._n_partial(prec, digits) ** kids[1]
        if tag in ("add", "mul") and "F9:integrate4{" in self._s:
            # (the constants together: one by one, those that cancel lose their digits)
            constants = [k for k in kids if not _free_names(k)]
            if len(constants) > 1:
                whole = constants[0]
                for k in constants[1:]:
                    whole = whole + k if tag == "add" else whole * k
                kids = [k for k in kids if _free_names(k)] + [whole]
        kids = [k._n_partial(prec, digits) if _free_names(k) else _expr(k.n(prec, digits)) for k in kids]
        if tag == "add":
            r = kids[0]
            for k in kids[1:]:
                r = r + k
            return r
        if tag == "mul":
            r = kids[0]
            for k in kids[1:]:
                r = r * k
            return r
        if tag == "pow":
            return kids[0] ** kids[1]
        if self._s.startswith("D"):
            # (a formal derivative keeps its indices: they stand before the arguments)
            head = self._s[:len(self._s) - sum(len(t) + 2 for t in ops[1:])]
            return Expression(head + "".join("{%s}" % k._s for k in kids))
        if tag.startswith("fun:"):
            if tag == "fun:integrate":
                return _integral_again(kids)
            return _one("fun", tag[4:], *[k._s for k in kids])
        return self

    numerical_approx = N = n

    def _mpmath_(self, prec, rounding):
        from mpmath import mpf
        value = _py_number(self._s)
        if value is None:
            if self._names():
                raise TypeError("cannot evaluate symbolic expression numerically")
            from _sage_real import evaluate, RealNumberMP
            value = evaluate(self, prec)
            if not isinstance(value, RealNumberMP):
                raise TypeError("cannot create mpf from %s" % self)
        if isinstance(value, _Fraction):
            from mpmath.libmp import from_rational
            value = from_rational(int(value.numerator), int(value.denominator), prec, rounding)
        return mpf(value, prec=prec, rounding=rounding)

    def __float__(self):
        if self._names() or _is_directed(self._s):
            raise TypeError("unable to simplify to float approximation")
        if _BESSEL_I in self._s:
            return float(self.n())
        re, im = _call("n", _lower_special(self._s))
        if float(im) != 0:
            raise TypeError("unable to simplify to float approximation")
        return float(re)

    def __complex__(self):
        if self._names() or _is_directed(self._s):
            raise TypeError("unable to simplify to complex approximation")
        re, im = _call("n", _lower_special(self._s))
        return complex(float(re), float(im))

    def __int__(self):
        v = _py_number(self._s)
        if v is None:
            # (decided by an enclosure, or as before from the double)
            from _sage_constants import _from_double, _truncated
            v = _truncated(self)
            if v is None:
                v = _from_double(self)
            if v is None:
                v = float(self)
        return int(v)

    def __trunc__(self):
        return int(self)

    # (math.floor and math.ceil: a Python int, as in Sage)
    def __floor__(self):
        return int(self._whole_number("floor"))

    def __ceil__(self):
        return int(self._whole_number("ceil"))

    def __round__(self, ndigits=None):
        # (a precision that is 0 gives an Integer, any other a float, as Sage;
        # an integer of another type counts, 1/2, 1.0 and "1" do not)
        if not ndigits:
            return self.round()
        import operator
        from sage_all import Integer, RDF
        if isinstance(ndigits, (_Fraction, Expression)):
            ndigits = Integer(ndigits)
        return RDF(round(float(self), operator.index(ndigits)))

    def round(self):
        """The nearest integer to a real constant, the even one of two.

        EXAMPLES::

            sage: (log(SR(243))/log(SR(3))).round(), (-sqrt(2)).round()
            (5, -1)
            sage: (SR(5)/2).round(), round(SR(7)/2), round(pi, 2)
            (2, 4, 3.14)
        """
        return self._whole_number("round")

    def _whole_number(self, which):
        import math
        from _sage_constants import _rounded, _whole
        from sage_all import Integer
        v = _py_number(self._s)
        if which == "round" and self._names():
            raise ValueError("could not convert %s to a real number" % self)
        if which == "round" and _has_inexact(self._s):
            # (its error is not known: real_part(gamma(1 + I)) is a double here)
            raise TypeError("the integer nearest to the inexact %s is not available in sagebrush yet" % self)
        if not isinstance(v, (int, _Fraction, float)):
            v = _rounded(self) if which == "round" else _whole(self, which)
            if v is None:
                v = float(self)
                if which == "round":
                    raise ValueError("cannot decide the integer nearest to %s" % self)
        return Integer(round(v) if which == "round" else getattr(math, which)(v))

    def _integer_(self, ZZ=None):
        from _sage_constants import _exact_integer
        v = _py_number(self._s)
        if v is None:
            v = _exact_integer(self)
        if v is None and self._names():
            r = self.simplify_rational()  # ((5*x + 5)/(x + 1))
            if not r._names():
                return r._integer_()
        if isinstance(v, int):
            from sage_all import Integer
            return Integer(v)  # (ZZ(x) is this: under CPython an int has no parent())
        # (a float too: floor(imag_part(z)) is the floor of a rounded part)
        raise TypeError("unable to convert %s to an integer" % self)

    def __index__(self):
        """An expression that is a whole number as an index or a count, as in Sage; TypeError otherwise.

        EXAMPLES::

            sage: f = 3*x^2 + x + 5
            sage: range(f.degree(x) + 1), [10, 20, 30][f.degree(x)], 'a'*f.degree(x)
            (range(0, 3), 30, 'aa')
            sage: range(x)
            Traceback (most recent call last):
            ...
            TypeError: unable to convert x to an integer
        """
        return int(self._integer_())

    def _rational_(self):
        v = _py_number(self._s)
        if v is not None and not _inexact(v):
            return v
        if v is not None and not isinstance(v, complex) and _is_real_element(v):
            from sage_all import QQ
            return QQ(self.pyobject())  # (SR(0.1) is 1/10, as QQ(0.1))
        if v is None and not self.is_relational():
            if self._names():
                r = self.simplify_rational()  # ((5*x + 5)/(x + 1))
                if not r._names():
                    return r._rational_()
            elif "F3:log" in self._s:
                q = _log_form(self, hashing=True)  # (log(8)/log(4))
                if isinstance(q, tuple) and isinstance(q[1], (int, _Fraction)):
                    return q[1]
        raise TypeError("unable to convert %s to a rational" % self)

    def pyobject(self):
        """The Python number the (numeric) expression is.

        EXAMPLES::

            sage: SR(5).pyobject(), SR(2/3).pyobject()
            (5, 2/3)
        """
        v = _py_number(self._s)
        if v is None:
            r = _call("number", self._s)
            if r[0] == "f" and r[3:4] in (["CC"], ["CDF"]):
                # (a complex float as an element of its parent, as Sage)
                import sage_all as sa
                return (sa.CDF if r[3] == "CDF" else sa.CC)(float(r[1]), float(r[2]))
            raise TypeError("self must be a numeric expression")
        return v

    def _fast_callable(self, names=None):
        """A Python function of the variables (in sorted order) computing this
        expression in floating point (for plots)."""
        names = list(names) if names is not None else (self._names() or ["x"])  # a constant: f(x) = c
        if isinstance(self._s, _AlgebraicWire):
            return _numeric_callable(self, names, float)
        if self._s.startswith("F4:@max") and self._op()[0] == "fun:max":
            functions = [t._fast_callable(names) for t in self.operands()]
            return lambda *args: max(g(*args) for g in functions)
        if "F4:@max" in self._s:
            return _compose_fast(self, names, "F4:@max")
        if self._fast is None or self._fast[0] != names:
            past = _re.search(r"\binf\b", _call("pysrc", self._s)[0])
            f = self
            if "_part1{" in self._s:
                # (real_part(gamma(I + 1)): a number)
                parts = [t for k in ("fun:real_part", "fun:imag_part") for t in _subexpressions(self, k) if not t._names()]
                f = _outer_first(self, {t: _expr(float(t)) for t in parts}) if parts else self
            self._fast = (names, _exact_callable(f, names) if past else f._compile_numeric(names, _FAST_GLOBALS))
        return self._fast[1]

    def _compile_numeric(self, names, env):
        body = _call("pysrc", self._s)[0]
        if env["_m"] is _cmath:
            body = _complex_arithmetic(body)
        src = "lambda %s: %s" % (", ".join("_v_" + n for n in names), body)
        return eval(src, env)

    def _complex_callable(self):
        # A separate namespace: a complex plot must not change the real
        # functions in the expression's cached evaluator.
        names = self._names() or ["z"]
        if len(names) != 1:
            raise TypeError("complex_plot requires a function of one complex variable")
        env = dict(_FAST_GLOBALS, _m=_cmath, abs=lambda z: complex(abs(z)), _ipow=_complex_ipow)
        # The real evaluator has no phase operation. Compile each argument
        # once and pass its phase as an extra input, inside out for nesting.
        phases, rules = [], {}
        for node in reversed(list(_subexpressions(self, "fun:arg"))):
            if node in rules:
                continue
            operand = _outer_first(node.operands()[0], rules)
            phases.append(operand._compile_numeric(names, env))
            name = "_phase%d" % len(phases)
            while name in names:
                name += "_"
            rules[node] = Expression(_sym_s(name))
            names.append(name)
        if not phases:
            return self._compile_numeric(names, env)
        evaluate = _outer_first(self, rules)._compile_numeric(names, env)

        def with_phases(z):
            values = [z]
            for operand in phases:
                w = operand(*values)
                values.append(complex(_cmath.phase(w)) if w else 0j)
            return evaluate(*values)

        return with_phases

    # --- calculus
    def diff(self, *args):
        """diff(x), diff(x, 2), diff(x, y), diff(x, 2, y, 3); with no
        argument, in the only variable.

        EXAMPLES::

            sage: (x^3).diff(x), sin(x^2).diff(x), (x^4).diff(x, 2), (x^2*x).derivative(x)
            (3*x^2, 2*x*cos(x^2), 12*x^2, 3*x^2)
            sage: y = var('y'); (x^2*y).diff([x, y]), (x^2).diff([])
            (2*x, x^2)
            sage: (1 + x^2/2).diff(x, 0), diff(x^2*y^3, x, y, 0), diff(x^2, 0)
            (1/2*x^2 + 1, 2*x*y^3, x^2)
        """
        # a list alone is the list of variables, and an empty one means no
        # differentiation, as in Sage (diff(x^2, []) was 2*x); a tuple, or a
        # list among other arguments, is Sage's TypeError
        if len(args) == 1 and isinstance(args[0], list):
            if not args[0]:
                return self
            args = tuple(args[0])
        for a in args:
            if isinstance(a, (list, tuple)):
                raise TypeError("no canonical coercion from %s to Symbolic Ring" % type(a))
        if not args:
            names = self._names()
            if len(names) != 1:
                raise ValueError("No differentiation variable specified.")
            args = (Expression(_sym_s(names[0])),)
        # (a count k after a variable: k derivatives in it, 0 none, as
        # Sage: diff(f, x, 0) is f; a 0 with no variable before it is
        # skipped, any other count there is Sage's ValueError)
        r, last, before = self, None, self
        for a in args:
            if isinstance(a, int) and not isinstance(a, bool):
                if a < 0:
                    raise ValueError("derivative counts must be nonnegative")
                # (Sage's: a count past a C long, then past a C int)
                if a > 2**63 - 1:
                    raise OverflowError("Python int too large to convert to C long")
                if a > 2**31 - 1:
                    raise OverflowError("value too large to convert to int")
                if last is None:
                    if a == 0:
                        continue
                    names = r._names()
                    if len(names) != 1:
                        raise ValueError("No differentiation variable specified.")
                    # (in the only variable: diff(1 + x^2/2, 2) is 1)
                    r = _diff_steps(r, names[0], a)
                    continue
                if a == 0:
                    r = before
                elif a > 1:
                    r = _diff_steps(r, last, a - 1)
                last = None
                continue
            last = _var_name(a)
            before = r
            r = _diff_steps(r, last, 1)
        return r

    derivative = differentiate = diff

    def sum(self, *args, **kw):
        """The symbolic sum over a variable: f.sum(k, a, b).

        EXAMPLES::

            sage: var('k n'); (k^2).sum(k, 1, n)
            (k, n)
            1/3*n^3 + 1/2*n^2 + 1/6*n
        """
        return symbolic_sum(self, *args, **kw)

    def gradient(self, variables=None):
        """The gradient (in the variables, or the given ones).

        EXAMPLES::

            sage: var('y')
            y
            sage: (x^2*y).gradient()
            (2*x*y, x^2)
            sage: g = (x^2 + y^3).gradient([]); g, g.parent()
            ((), Ambient free module of rank 0 over the principal ideal domain Integer Ring)
            sage: (x^2 + y^3).gradient([y]), SR(5).gradient()
            ((3*y^2), ())
            sage: (x^2 + y^3).gradient(v for v in [y, x])
            (3*y^2, 2*x)
            sage: (x^2 + y^3).gradient(variables=[y])
            (3*y^2)
        """
        from _sage_matrix import vector
        # (only None means all the variables: an empty list asks for no derivatives, a vector of rank 0 over ZZ)
        vs = self.variables() if variables is None else list(variables)
        if not len(vs):
            from _sage_poly import ZZ
            return vector(ZZ, [])
        return vector([self.diff(v) for v in vs])

    def hessian(self):
        """The Hessian matrix.

        EXAMPLES::

            sage: var('y')
            y
            sage: (x^2*y).hessian()
            [2*y 2*x]
            [2*x   0]
        """
        from _sage_matrix import matrix
        vs = self.variables()
        return matrix([[self.diff(u).diff(v) for v in vs] for u in vs])

    def taylor(self, *args):
        """taylor(x, a, n), at a = oo in powers of 1/x, or
        taylor((x, a), (y, b), n), to total degree n.

        EXAMPLES::

            sage: exp(x).taylor(x, 0, 4), sin(x).taylor(x, pi, 3)
            (1/24*x^4 + 1/6*x^3 + 1/2*x^2 + x + 1, pi + 1/6*(-pi + x)^3 - x)
            sage: (1/(x + 1)).taylor(x, oo, 2), x.taylor(x, 0, 0)
            (1/x - 1/x^2, 0)
            sage: y = var('y'); f = cos(x + y).taylor((x, 0), (y, 0), 2); bool(f == 1 - (x + y)^2/2)
            True
            sage: exp(x).taylor(x, 0, 3/2)
            Traceback (most recent call last):
            ...
            NotImplementedError: Wrong arguments passed to taylor. See taylor? for more details.
        """
        if len(args) == 3 and not isinstance(args[0], (tuple, list)):
            points, n = [(args[0], args[1])], args[2]
        elif len(args) >= 2 and all(isinstance(p, (tuple, list)) and len(p) == 2 for p in args[:-1]):
            points, n = [tuple(p) for p in args[:-1]], args[-1]
        else:
            raise ValueError("taylor(x, a, n): expected a variable, a point and an order")
        q = n if isinstance(n, int) else _py_number(_expr(n)._s)
        if q is None or isinstance(q, complex) or q != q or q in (_INF, -_INF) or q != int(q):
            # (an order that isn't an integer was cut to one)
            raise NotImplementedError("Wrong arguments passed to taylor. See taylor? for more details.")
        n = int(q)
        points = [(_var_name(v), _expr(a)) for v, a in points]
        for v, _ in points:
            if any(v in a._names() for _, a in points):
                # (the shifts by the points aren't independent then: x*y at
                # x = y, y = 0 was y^2)
                raise TypeError("taylor: attempt to expand %s at a point depending on %s" % (self, v))
        if len(points) == 1 and _INFINITIES.get(repr(points[0][1])) is None:
            v, a = points[0]
            t = _one("taylor", self._s, v, a._s, str(n))
            if n < 0 or n == 0 and v in t._names():
                # (the engine keeps x itself at order 0, and a constant term
                # at a negative order)
                t = _below_order(t, Expression(_sym_s(v)), a, n + 1)
            return t
        import _sage_expr_more
        return _sage_expr_more._taylor_beyond(self, points, n)

    def series(self, v, n):
        """The series to order n (in x - a for v = (x == a)), with an O-term.

        EXAMPLES::

            sage: sin(x).series(x, 6), (1/(1 - x)).series(x, 4)
            (1*x + (-1/6)*x^3 + 1/120*x^5 + Order(x^6), 1 + 1*x + 1*x^2 + 1*x^3 + Order(x^4))
        """
        if isinstance(v, Expression) and v.is_relational():
            var, a = v.lhs(), v.rhs()
        else:
            var, a = v, 0
        t = self.taylor(var, a, int(n) - 1)
        s = _SeriesExpr(t, _expr(var), _expr(a), int(n))
        # (only the terms below the order: x.series(x, 0) is Order(1), its
        # truncation 0, as Sage; a Puiseux body is kept as it is)
        try:
            N, cs = s._laurent()
        except ValueError:
            return s
        if all(i - N < int(n) for i, c in enumerate(cs) if not c.is_trivial_zero()):
            return s
        v, a = s._var, s._at
        keep = sum((c * (v - a) ** (i - N) for i, c in enumerate(cs) if i - N < int(n) and not c.is_trivial_zero()), _expr(0))
        return _SeriesExpr(keep, v, a, int(n))

    def limit(self, *args, dir=None, **kw):
        """limit(x=a), limit(x=a, dir='+'), limit(x == a).

        EXAMPLES::

            sage: (sin(x)/x).limit(x=0), (1/x).limit(x=0, dir='+'), ((1 + 1/x)^x).limit(x=oo)
            (1, +Infinity, e)
        """
        if kw:
            if len(kw) != 1:
                raise ValueError("call the limit function like this, e.g. limit(expr, x=2).")
            (v, a), = kw.items()
        elif len(args) == 1 and isinstance(args[0], Expression) and args[0].is_relational():
            v, a = _var_name(args[0].lhs()), args[0].rhs()
        elif len(args) == 2:
            v, a = _var_name(args[0]), args[1]
        else:
            raise ValueError("call the limit function like this, e.g. limit(expr, x=2).")
        d = {None: "", "+": "+", "plus": "+", "right": "+", "above": "+",
             "-": "-", "minus": "-", "left": "-", "below": "-"}.get(dir)
        self = _release(self, True)
        if d is None:
            raise ValueError("dir must be one of None, 'plus', '+', 'above', 'right', 'minus', '-', 'below', 'left'")
        if _ASSUMPTIONS:
            eqs = _assumed_values(v)
            if eqs:
                import _sage_expr_more
                return _sage_expr_more._limit_assumed(self, v, _expr(a), d, eqs)
        try:
            return _limit_of(self, v, _expr(a)._s, d)
        except (ValueError, NotImplementedError):
            if _ASSUMPTIONS and repr(_expr(a)) in ("+Infinity", "-Infinity") and "P{" in self._s:
                import _sage_expr_more
                r = _sage_expr_more._limit_exponentials(self, v, _expr(a))
                if r is not None:
                    return r
            raise

    limit_ = limit

    def solve(self, v, **kw):
        """The solutions of the equation (or of expression == 0).

        EXAMPLES::

            sage: (x^2 - 4).solve(x), (x^2 == 2).solve(x)
            ([x == -2, x == 2], [x == -sqrt(2), x == sqrt(2)])
        """
        if not kw:
            implicit = _implicit_radical(self, v)
            if implicit is not None:
                return implicit
        return solve(self, v, **kw)

    def _maxima_(self):
        return _LogArc(self)

    def roots(self, x=None, ring=None, multiplicities=True):
        """The roots of a polynomial equation with multiplicities, [(root, m), ...].

        EXAMPLES::

            sage: (x^2 - 1).roots(), ((x - 1)^2*(x + 2)).roots()
            ([(-1, 1), (1, 1)], [(-2, 1), (1, 2)])
        """
        if isinstance(self._s, _AlgebraicWire):
            self = Expression(self._s.image())
        x = x if x is not None else self.variables()[0]
        if isinstance(x, str):
            # (the variable by name, roots('s', ring=RR): its symbol (Codex round-3 review of #13442))
            x = next((v for v in self.variables() if str(v) == x), None) or Expression(_sym_s(x))
        f = self.lhs() - self.rhs() if self.is_relational() else self
        if _call("is_zero", f._s)[0] == "1":
            # (the multiplicity loop differentiated 0 forever: CSOL-F12)
            raise ValueError("every value is a root of 0")
        if ring is not None and f.is_polynomial(x):
            import sage_all as sa
            if ring is sa.RR or ring is sa.CC or ring is sa.QQbar:
                # (a polynomial expression in the target ring, as Sage: RR and CC take the
                # coefficients rounded to the field, so (x + I/10)^2 has two distinct CC roots, and
                # sqrt(2) or pi as numbers; QQbar takes Gaussian rational coefficients exactly.
                # Anything else keeps the symbolic solve below, as before (Codex review of #13442))
                out = _ring_roots(f, x, ring)
                if out is not None:
                    return out if multiplicities else [r for r, _ in out]
        out = []
        sols = _solve_full(f == 0, x)
        # roots are values: a family or a solution valid only under
        # conditions is not one (sin(x).roots() gave []: CSOL-F11); for a
        # polynomial in x, the roots over the field of its parameters (the
        # coefficient-nonzero ones; its a == 0 branches are other polynomials)
        poly = f.is_polynomial(x)
        if any(isinstance(s, Solution) and (s._params or (s._conds and not poly)) for s in sols):
            raise NotImplementedError("roots: the solutions of %s == 0 are families or conditional (see solve())" % f)
        for s in sols:
            # an unresolved 0 == f is no root (x^5 + x + 3 gave (x^5 + x + 3,
            # 1): the systematic review's R2-SYMALG-F3)
            if str(s.lhs()) != str(x):
                raise RuntimeError("no explicit roots found")
            # the roots of the polynomial over the field of its parameters,
            # where a nonzero coefficient is nonzero: those valid while the
            # leading coefficient is nonzero, not the special cases a == 0
            conds = s.conditions() if isinstance(s, Solution) else []
            if any(c._op()[0] != "rel:Ne" for c in conds) or (isinstance(s, Solution) and s._params):
                continue
            r, m = s.rhs(), 0
            g = f
            while True:
                g2 = g.diff(x) if m else g
                if not bool(g2.subs({x: r}) == 0):
                    break
                g, m = g2, m + 1
            out.append((r, max(m, 1)))
        if not multiplicities:
            return [r for r, _ in out]
        return out

    def nintegral(self, x, a, b, desired_relative_error='1e-8', maximum_num_subintervals=200):
        """Numerical integration with an evaluation count and status.

        EXAMPLES::

            sage: x.nintegral(x, 0, 1, 1e-15)
            (0.0, 0.0, 0, 6)
        """
        return nintegral(self, x, a, b, desired_relative_error, maximum_num_subintervals)

    nintegrate = nintegral

    def find_root(self, a, b, var=None, xtol=1e-12, rtol=8.881784197001252e-16, maxiter=100, full_output=False,
                  imaginary_tolerance=1e-8):
        """A numerical root in [a, b] (Brent's method).

        EXAMPLES::

            sage: (x^2 - 2).find_root(0, 2)
            1.4142135623731364
        """
        return _find_root(self, a, b, xtol, rtol, maxiter, full_output, imaginary_tolerance)

    def integrate(self, *args, **kw):
        """The integral: integrate(x), or the definite integral integrate(x, a, b).

        EXAMPLES::

            sage: (x^2).integrate(x), (x^2).integrate(x, 0, 1), exp(-x^2).integral(x, -oo, oo)
            (1/3*x^3, 1/3, sqrt(pi))
        """
        return integrate(self, *args, **kw)

    integral = integrate

    def plot(self, *args, **kw):
        """A plot of the expression (as plot(f, ...)).

        EXAMPLES::

            sage: sin(x).plot((x, 0, 2*pi))  # random
        """
        from sage_plot import plot
        return plot(self, *args, **kw)

    # --- algebra
    def convert(self, target=None):
        """A quantity with units (units.length.meter, ...) in the units of target, or in SI base units.

        EXAMPLES::

            sage: v = 60*units.length.mile/units.time.hour; v.convert(units.length.foot/units.time.second)
            88*(foot/second)
            sage: v.convert(), (68*units.temperature.fahrenheit).convert(units.temperature.celsius)
            (16764/625*meter/second, 20*celsius)
        """
        import _sage_units
        return _sage_units.convert(self, target)

    def expand(self):
        """The expansion of products and powers.

        EXAMPLES::

            sage: ((x + 1)^3).expand()
            x^3 + 3*x^2 + 3*x + 1
        """
        if self.is_relational():
            return self._map_rel("expand")
        return _one("expand", self._s)

    def _map_rel(self, op):
        tag = _relop(self._op()[0][4:])
        return _one("rel", tag, _call(op, self.lhs()._s)[0], _call(op, self.rhs()._s)[0])

    def factor(self):
        """The factorization (over QQ).

        EXAMPLES::

            sage: (x^4 - 1).factor(), (x^2 - 2).factor()
            ((x^2 + 1)*(x + 1)*(x - 1), x^2 - 2)
        """
        return _minus_one(_one("factor", self._s))

    def simplify(self):
        """Simplify.

        EXAMPLES::

            sage: (x + x).simplify(), (x^2/x).simplify()
            (2*x, x)
            sage: assume(x > 0); sqrt(x^2).simplify(), sqrt(x^3).simplify(); forget()
            (x, x^(3/2))
        """
        if isinstance(self._s, _AlgebraicWire):
            self = Expression(self._s.image(True))
        self = _release(self)._log2_value()
        if _log_form(self) is True:
            return _expr(0)
        # (Sage's simplify() only applies Maxima's simplification, which uses
        # the assumptions: sqrt(x^2) is x under assume(x > 0))
        return _assume_simplify(self) if _ASSUMPTIONS else self

    def minpoly(self, var="x", algorithm=None, bits=None, degree=None, epsilon=0):
        """The minimal polynomial over QQ of an algebraic number given exactly
        (through QQbar), as Sage's; an expression with variables, or a number
        that isn't algebraic, is Sage's TypeError.

        EXAMPLES::

            sage: (sqrt(2) + sqrt(3)).minpoly()
            x^4 - 10*x^2 + 1
            sage: (1 + sqrt(5)).minpoly(var='t'), I.minpoly(), (sqrt(2) + 1/2).minpoly()
            (t^2 - 2*t - 4, x^2 + 1, x^2 - x - 7/4)
            sage: pi.minpoly()
            Traceback (most recent call last):
            ...
            TypeError: Illegal initializer for algebraic number
        """
        if self.variables():
            raise TypeError("cannot evaluate symbolic expression numerically")
        import _sage_qqbar
        try:
            a = _sage_qqbar.QQbar(self)
        except (TypeError, ValueError):
            raise TypeError("Illegal initializer for algebraic number")
        return a.minpoly(var)

    def simplify_full(self):
        """Full simplification (also full_simplify).

        EXAMPLES::

            sage: (sin(x)^2 + cos(x)^2).simplify_full()
            1

        ``arg(x)`` stays as it is: Sage's ``arctan2(0, x)`` is ``arg(x)`` only for
        real ``x`` (at ``x = 1 + I`` it is 0, not ``pi/4``)::

            sage: arg(x).simplify_full()  # sagebrush only
            arg(x)
        """
        self = _release(self)._log2_value()
        # (a relation too: its sides through the assumption pass, which
        # (sqrt(x^2) == y).simplify_full() skipped: the correctness review's REVISE 349ff797)
        if self.is_relational():
            r = self._map_rel("simplify_full")
        else:
            r = _expr(0) if _log_form(self) is True else _minus_one(_one("simplify_full", self._s))
        return _assume_simplify(r) if _ASSUMPTIONS else r

    full_simplify = simplify_full

    def simplify_rational(self):
        """Simplify as a rational function (also rational_simplify).

        EXAMPLES::

            sage: ((x^2 - 1)/(x + 1)).simplify_rational()
            x - 1
        """
        return _minus_one(_one("simplify_rational", _release(self)._s))

    rational_simplify = simplify_rational

    def simplify_trig(self):
        """Simplify trigonometric expressions (also trig_simplify).

        EXAMPLES::

            sage: (sin(x)^2 + cos(x)^2).simplify_trig(), (2*sin(x)*cos(x)).trig_simplify()
            (1, 2*cos(x)*sin(x))
        """
        return _one("simplify_trig", _release(self)._s)

    trig_simplify = simplify_trig

    def expand_trig(self, full=False, half_angles=False, plus=True, times=True):
        """sin, cos, tan (and sinh, cosh, tanh) of sums and of integer
        multiples by the addition and multiple-angle formulas (also
        trig_expand).  One level, as Sage; full=True repeats it.

        EXAMPLES::

            sage: var('y')
            y
            sage: sin(2*x).expand_trig(), cos(x + y).expand_trig()
            (2*cos(x)*sin(x), cos(x)*cos(y) - sin(x)*sin(y))
            sage: sin(2*x + y).expand_trig()
            cos(y)*sin(2*x) + cos(2*x)*sin(y)
            sage: sin(2*x + y).expand_trig(full=True)
            2*cos(x)*cos(y)*sin(x) + (cos(x)^2 - sin(x)^2)*sin(y)
        """
        if half_angles or not plus or not times:
            raise NotImplementedError("expand_trig with half_angles, plus=False or times=False is not implemented in sagebrush yet")
        r = _one("expand_trig", self._s)
        if full:
            for _ in range(50):
                s = _one("expand_trig", r._s)
                if s._s == r._s:
                    break
                r = s
        if "arc" in r._s:
            import _sage_identities
            r = _sage_identities.revised(r, _expr(0))
        return r

    trig_expand = expand_trig

    def unhold(self, exclude=None):
        """The expression with the calls that hold=True left as they are evaluated.

        EXAMPLES::

            sage: f = log(1, hold=True) + x; f, f.unhold(), gamma(3, hold=True).unhold()
            (x + log(1), x, 2)
            sage: sin(-AA(2).sqrt(), hold=True).unhold(), (sin(x) + 1).unhold()
            (-sin(1.414213562373095?), sin(x) + 1)
        """
        if exclude is not None:
            raise NotImplementedError("unhold with exclude= is not available in Sagebrush yet")
        return _atoms()._released(self)

    def reduce_trig(self, var=None):
        """Products and powers of sin and cos (and sinh, cosh) as sums of
        sines and cosines of combined arguments (also trig_reduce).

        EXAMPLES::

            sage: (sin(x)^2).reduce_trig(), (cos(x)^2).reduce_trig()
            (-1/2*cos(2*x) + 1/2, 1/2*cos(2*x) + 1/2)
            sage: (sin(x)^2 + cos(x)^2).reduce_trig(), (sin(x)*cos(x)).trig_reduce()
            (1, 1/2*sin(2*x))
        """
        if var is not None:
            raise NotImplementedError("reduce_trig(var) is not implemented in sagebrush yet")
        return _one("reduce_trig", self._s)

    trig_reduce = reduce_trig

    def expand_log(self, algorithm="products"):
        """log of a product as a sum of logs and log(b^p) as p*log(b)
        (algorithm='powers': only the latter; also log_expand).

        EXAMPLES::

            sage: var('y')
            y
            sage: log(x*y).expand_log(), log(x^10).expand_log(), log(x/y).log_expand()
            (log(x) + log(y), 10*log(x), log(x) - log(y))
            sage: log(x^2*y).expand_log(algorithm='powers')
            log(x^2*y)
        """
        if algorithm == "nothing":
            return self
        if algorithm not in ("products", "powers", "all"):
            raise ValueError("algorithm must be 'nothing', 'powers', 'products' or 'all'")
        return _one("expand_log", self._s, "powers" if algorithm == "powers" else "products")

    log_expand = expand_log

    def simplify_log(self, algorithm=None):
        """Sums of logs with integer coefficients as one log (also
        log_simplify).

        EXAMPLES::

            sage: var('y')
            y
            sage: (log(x) + log(y)).simplify_log(), (log(x) - 2*log(y)).log_simplify()
            (log(x*y), log(x/y^2))
            sage: (3*log(2)).simplify_log(), (2*log(x)).simplify_log()
            (3*log(2), log(x^2))
        """
        if algorithm not in (None, "one"):
            raise NotImplementedError("simplify_log(algorithm=%r) is not implemented in sagebrush yet" % (algorithm,))
        return _one("simplify_log", _release(self)._s)

    log_simplify = simplify_log

    def canonicalize_radical(self):
        """Radicals and logs in one canonical form.  The branch is the principal one where the signs of constants and
        of assume() settle every step; anywhere else the answer is as without assumptions, where what nothing is known
        of counts as positive, as in Sage (sqrt(x^2) is x: not right for every x).

        EXAMPLES::

            sage: var('y')
            y
            sage: sqrt(x^2*y^2).canonicalize_radical(), sqrt(8*x^3).canonicalize_radical()
            (x*y, 2*sqrt(2)*x^(3/2))
            sage: sqrt(x^2 + 2*x + 1).canonicalize_radical(), log(x*y).canonicalize_radical()
            (x + 1, log(x) + log(y))
            sage: sqrt((1 - sqrt(2))^2).canonicalize_radical(), sqrt(-4*x).canonicalize_radical()
            (sqrt(2) - 1, 2*sqrt(-x))
            sage: assume(x < 0); sqrt(x^2*y).canonicalize_radical(); forget()
            -x*sqrt(y)
            sage: assume(x, 'real'); sqrt(x^2).canonicalize_radical(); forget()
            abs(x)

        Sage ignores the assumptions in the last two, whose values it takes for x > 0::

            sage: assume(x < 0); log(x^2).canonicalize_radical(), (x^3)^(1/2) - sqrt(x^3).canonicalize_radical(); forget()  # sagebrush only
            (2*log(-x), -I*(-x)^(3/2) + sqrt(x^3))
        """
        s, told = _release(self)._s, []
        while True:
            r = _call("canonicalize_radical", s, *told)
            if len(r) == 1 or not _ASSUMPTIONS:
                return Expression(r[0])
            # (the bases it met without a sign: what the assumptions give of them)
            for b in r[1:]:
                told += [b, _known_sign(Expression(b))]

    def simplify_factorial(self):
        """Factorials and gammas whose arguments differ by integers combined
        (also factorial_simplify).

        EXAMPLES::

            sage: var('n')
            n
            sage: (factorial(n + 1)/factorial(n)).simplify_factorial()
            n + 1
            sage: (gamma(n + 1)/gamma(n)).factorial_simplify()
            n
        """
        return _one("simplify_factorial", _release(self)._s)

    factorial_simplify = simplify_factorial

    def partial_fraction(self, var=None):
        """The partial fraction decomposition in var, a rational function
        with rational coefficients.

        EXAMPLES::

            sage: (1/(x^2 - 1)).partial_fraction()
            -1/2/(x + 1) + 1/2/(x - 1)
            sage: (1/(x^2 + 1)).partial_fraction(x)
            1/(x^2 + 1)
        """
        name = self._default_var() if var is None else _expr(var)._names()[0] if not isinstance(var, str) else var
        return _one("partial_fraction", self._s, name)

    def collect(self, s):
        """The expanded expression with its terms grouped by the power of s.

        EXAMPLES::

            sage: var('a b')
            (a, b)
            sage: (x^2 + a*x^2 + b*x + x + 1).collect(x)
            (a + 1)*x^2 + (b + 1)*x + 1
            sage: (a*sin(x) + b*sin(x)).collect(sin(x))
            (a + b)*sin(x)
        """
        s = _expr(s)
        if not s.is_symbol():
            # a subexpression: through a fresh symbol
            names = set(self._names()) | set(s._names())
            k = 0
            while "_collect%d" % k in names:
                k += 1
            t = Expression(_sym_s("_collect%d" % k))
            return self.subs({s: t}).collect(t).subs({t: s})
        e = self.expand()
        terms = e.operands() if e._op()[0] == "add" else [e]
        groups, order = {}, []
        for t in terms:
            # the term's factor s^k (k an integer, else 0); the rest is its
            # coefficient, whatever else it contains (x*sin(x): sin(x))
            fs = t.operands() if t._op()[0] == "mul" else [t]
            k, cs = 0, []
            for f in fs:
                if f._s == s._s:
                    k += 1
                    continue
                if f._op()[0] == "pow":
                    b, p = f.operands()
                    if b._s == s._s and p.is_integer():
                        k += int(p)
                        continue
                cs.append(f)
            c = Expression("n1/1;")
            for f in cs:
                c = c * f
            if k not in groups:
                groups[k] = []
                order.append(k)
            groups[k].append(c)
        r = Expression("n0/1;")
        for k in order:
            c = Expression("n0/1;")
            for u in groups[k]:
                c = c + u
            r = r + c * s ** k
        return r

    def combine(self):
        """Combine the terms of a sum that have the same denominator (Sage's
        combine(); together() puts everything over one denominator).

        EXAMPLES::

            sage: (1/x + 1/(x + 1)).combine()
            1/(x + 1) + 1/x
        """
        if self._op()[0] != "add":
            return self
        groups = {}
        order = []
        for t in self.operands():
            n, d = t.numerator_denominator(normalize=False)
            k = repr(d)
            if k not in groups:
                groups[k] = [d, []]
                order.append(k)
            groups[k][1].append(n)
        out = 0
        for k in order:
            d, ns = groups[k]
            num = ns[0]
            for n in ns[1:]:
                num = num + n
            out = out + (num if repr(d) == "1" else num / d)
        return out

    def numerator(self, normalize=True):
        """The numerator, over one denominator (normalize=False: of the expression as it is written).

        EXAMPLES::

            sage: ((x + 1)/(x - 1)).numerator(), SR(I/2).numerator()
            (x + 1, I)
        """
        return self.numerator_denominator(normalize)[0]

    def denominator(self, normalize=True):
        """The denominator, a sum's terms put over one (normalize=False: of the expression as it is written).

        EXAMPLES::

            sage: ((x + 1)/(x - 1)).denominator(), SR(I/2).denominator()
            (x - 1, 2)
        """
        return self._quotient(normalize, False)[1]

    def numerator_denominator(self, normalize=True):
        """(numerator, denominator).

        EXAMPLES::

            sage: ((x + 1)/(x - 1)).numerator_denominator()
            (x + 1, x - 1)
            sage: var('y'); (1/x + 1/y).numerator_denominator(), (x/2 + 1/3).numerator_denominator()
            y
            ((x + y, x*y), (3*x + 2, 6))
        """
        return self._quotient(normalize)

    def _quotient(self, normalize, top=True):
        # (with top=False the numerator is None where the denominator doesn't need it)
        if not normalize or not self._names() and self.is_numeric() and self._s[:1] not in "nz" or self.is_relational():
            return _one("numerator", self._s), _one("denominator", self._s)
        from _sage_fraction_parts import _fraction_parts
        return _fraction_parts(self, top)

    def degree(self, x):
        """The degree in x.

        EXAMPLES::

            sage: (x^5 + x).degree(x)
            5
        """
        terms = self._algebraic_terms(x)
        if terms is not None:
            return terms[-1][1] if terms else _expr(0)
        return int(_call("degree", self._s, _var_name(x))[0])

    def _algebraic_terms(self, x):
        if not isinstance(self._s, _AlgebraicWire) or "P{" not in self._s:
            return None
        from _sage_poly import hash_key
        name = _sym_s(_var_name(x))
        terms = {}
        held = False
        for term in self.operands() if self._s.startswith("A") else [self]:
            c, n = _expr(1), _expr(0)
            for f in term.operands() if term._s.startswith("M") else [term]:
                if f._s == name:
                    n = _expr(1)
                elif f._s.startswith("P") and f._op()[1] == name:
                    n = f.operands()[1]
                    held |= _atom(n._s) is not None
                    if not n.is_numeric():
                        return None
                elif name in f._s:
                    return None
                else:
                    c *= f
            k = n.pyobject()
            if _algebraic(k) and k._gen is None:
                k = hash_key(k._q())  # (QQbar(2) and 2 are one exponent, with two hashes)
            if k in terms:
                c += terms[k][0]
            terms[k] = [c, n]
        if held:
            return [terms[k] for k in sorted(terms) if not terms[k][0].is_trivial_zero()]

    def coefficient(self, x, n=1):
        """The coefficient of x^n.

        EXAMPLES::

            sage: f = 3*x^2 + 2*x + 1
            sage: f.coefficient(x, 2), f.coefficient(x), f.coeff(x, 0)  # sagebrush only
            (3, 2, 1)
            sage: (x*sin(x) + 3*x).coefficient(x), (1/x + x).coefficient(x, -1), (3*sin(x)^2).coefficient(sin(x)^2)
            (sin(x) + 3, 1, 3)
        """
        terms = self._algebraic_terms(x)
        if terms is not None:
            return next((c for c, k in terms if k.pyobject() == n), _expr(0))
        if self.is_relational():
            raise ValueError("a relation has no coefficients; take those of its sides")
        k = _expr(n)
        if (isinstance(x, str) or _expr(x).is_symbol()) and k._s[:1] == "n" and k.is_integer():
            try:
                return _one("coefficient", self._s, _var_name(x), str(int(k)))
            except ValueError:
                pass   # (no polynomial in x: x*sin(x), 1/x)
        x = Expression(_sym_s(x)) if isinstance(x, str) else _expr(x)
        if not x.is_symbol() and k._s != "n1/1;":
            raise TypeError("the coefficient of %s: the power is part of the expression, write coefficient((%s)^%s)" % (x, x, k))
        if x.is_numeric():
            return _expr(0)
        return _cofactor(self.expand(), x, k)

    coeff = coefficient

    def list(self, x=None):
        """The coefficients of a polynomial in x, constant term first.

        EXAMPLES::

            sage: (3*x^2 + 1).list(x)
            [1, 0, 3]
        """
        x = _var_name(x if x is not None else self._default_var())
        return [Expression(s) for s in _call("coefficients", self._s, x)]

    def coefficients(self, x=None, sparse=True):
        """[[c, n], ...] for the nonzero terms c*x^n (sparse=False: list()).

        EXAMPLES::

            sage: (3*x^2 + 1).coefficients()
            [[1, 0], [3, 2]]
        """
        if sparse:
            terms = self._algebraic_terms(x if x is not None else self._default_var())
            if terms is not None:
                return terms
        cs = self.list(x)
        if not sparse:
            return cs
        return [[c, i] for i, c in enumerate(cs) if not c.is_trivial_zero()]

    def _default_var(self):
        names = self._names()
        if not names:
            return "x"
        return names[0]

    def polynomial(self, base_ring=None, ring=None):
        """This expression as a polynomial (Sage's f.polynomial(QQ)).

        EXAMPLES::

            sage: (x^2 + 3*x + 1).polynomial(QQ), (x^2 + 3*x + 1).polynomial(QQ).parent()
            (x^2 + 3*x + 1, Univariate Polynomial Ring in x over Rational Field)
            sage: (x^2/pi + sqrt(2)).polynomial(RR)
            0.318309886183791*x^2 + 1.41421356237310
        """
        import sage_all as sa
        names = self._names()
        if len(names) > 1:
            raise NotImplementedError("polynomials in several variables")
        if ring is None:
            ring = sa.PolynomialRing(base_ring if base_ring is not None else sa.QQ, names[0] if names else "x")
        terms = self._algebraic_terms(names[0] if names else "x")
        if terms is not None and any(n.pyobject() < 0 for c, n in terms):
            raise TypeError("Negative exponents do not define a polynomial.")
        cs = []
        for c in self.list(names[0] if names else "x"):
            v = _py_number(c._s)
            if v is None or _inexact(v):
                if ring.base_ring().is_exact():
                    raise TypeError("%s is not a polynomial with exact coefficients" % self)
                v = ring.base_ring()(c)
            cs.append(v)
        t, r = ring.gen(), ring(0)
        for i, c in enumerate(cs):
            if c:
                r = r + ring(c) * t ** i
        return r

    def power_series(self, base_ring=None):
        """The expression as a power series (its Taylor series).

        EXAMPLES::

            sage: exp(x).series(x, 5)
            1 + 1*x + 1/2*x^2 + 1/6*x^3 + 1/24*x^4 + Order(x^5)
        """
        raise NotImplementedError("power_series")

    def real(self):
        """The real part.

        EXAMPLES::

            sage: (3 + 4*I).real(), (3 + 4*I).real_part()
            (3, 3)
            sage: (x + 2*I).real(), (I*x).real(), exp(x).real()
            (real_part(x), -imag_part(x), cos(imag_part(x))*e^real_part(x))
            sage: assume(x, 'real'); (x + 2*I).real(), ((x + I)^2).real(); forget()
            (x, x^2 - 1)
        """
        return _real_imag(self, 0)

    def imag(self):
        """The imaginary part.

        EXAMPLES::

            sage: (3 + 4*I).imag(), (3 + 4*I).imag_part()
            (4, 4)
        """
        return _real_imag(self, 1)

    real_part, imag_part = real, imag

    def conjugate(self):
        """The complex conjugate.

        EXAMPLES::

            sage: (1 + I).conjugate(), (2 - 3*I).conjugate()
            (-I + 1, 3*I + 2)
        """
        value = _atom(self._s)
        if value is not None:
            return Expression(_atom_s(value.conjugate()))
        if self._s.startswith(("g", "h", "w")):
            return _expr(_any_number(self._s).conjugate())
        if self._s.startswith("P"):
            base, exponent = self.operands()
            if _positive_base_complex_power(base, exponent):
                return base ** exponent.conjugate()
        if not self.is_numeric() and self.is_constant():
            op = self._op()
            if op[0] == "fun:log" and len(op) == 2 and op[1].startswith("z"):
                return log(Expression(op[1]).conjugate())
            if self._s.startswith(("A", "M")) and any(s.startswith("z") for s in _leaves(self._s)):
                parts = [v.conjugate() for v in self.operands()]
                return sum(parts) if self._s.startswith("A") else _m.prod(parts)
            # Keep the operation symbolic even when the first rectangle
            # straddles a cut. Conjugate the result of each refinement.
            # (a constant that is real by its form is its own)
            return self if _is_real(self) else _one("fun", "conjugate", self._s)
        if self._names():
            if _is_real(self):
                return self
            if self._op()[0] in ("add", "mul"):
                out = None
                for t in self.operands():
                    t = t.conjugate()
                    out = t if out is None else out + t if self._op()[0] == "add" else out * t
                return out
            op = self._op()
            if op[0] == "fun:conjugate":
                return Expression(op[1])
            if op[0] == "pow" and (op[1] == "ce" or _re.match(r"n-?\d+/1;$", op[2])):
                return Expression(op[1]).conjugate() ** Expression(op[2]).conjugate()
            if len(op) == 2 and op[0] in ("fun:sin", "fun:cos", "fun:tan", "fun:sinh", "fun:cosh", "fun:tanh", "fun:gamma"):
                # (real at the real numbers, and no cuts)
                return _one("fun", op[0][4:], Expression(op[1]).conjugate()._s)
            return _one("fun", "conjugate", self._s)
        r = self.real() - Expression(_call("const", "I")[0]) * self.imag()
        if getattr(self, "_gaussian", False) and r._s.startswith(("n", "z")):
            # (the conjugate of a Gaussian value is Gaussian: a sequence of
            # z and z.conjugate() stays in Sage's complex field)
            r._gaussian = True
        return r

    def abs(self):
        """The absolute value.

        EXAMPLES::

            sage: abs(-x), (-3*x).abs()
            (abs(x), 3*abs(x))
        """
        return abs(self)

    def sqrt(self):
        """The square root.

        EXAMPLES::

            sage: (x^2).sqrt(), SR(4).sqrt()
            (sqrt(x^2), 2)
        """
        if self._s[:1] == "R" and not isinstance(self, Solution):
            # (of a relation, as Sage: sqrt(x == 4) stays, where (x == 4)^(1/2)
            # is sqrt(x) == 2; a Solution's goes through its own power, which
            # keeps the family's conditions)
            return _one("pow", self._s, _to_s(_Fraction(1, 2)))
        return self ** _Fraction(1, 2)

    def exp(self):
        """e to the expression.

        EXAMPLES::

            sage: x.exp(), (0*x).exp()
            (e^x, 1)
        """
        return _one("fun", "exp", self._s)

    def log(self, b=None):
        """The natural logarithm.

        EXAMPLES::

            sage: x.log(), e.log()
            (log(x), 1)
        """
        r = _one("fun", "log", self._s)
        return r if b is None else r / _one("fun", "log", _expr(b)._s)

    def show(self):
        """Show the expression typeset (LaTeX in a notebook).

        EXAMPLES::

            sage: (x^2/2).show()  # random
        """
        show_typeset(self)


Expression.__module__ = "sage.symbolic.expression"
_parents._EXPRESSION = (Expression,) + _parents._EXPRESSION  # (_parents._is_expression)
Expression._defined_in = "_sage_expr"

_NUMBER_WIRES = frozenset("nzfdghmw")


def _cofactor(e, x, k):
    """The sum of the c with a term c*x^k in the expanded sum e, where x is any expression; c may have x inside a
    function, as sin(x) in x*sin(x)."""
    zero, out = _expr(0), _expr(0)
    want = [t._s for t in x.operands()] if x._s[:1] == "M" and k._s == "n1/1;" else None
    if want is not None and any(t[:1] in _NUMBER_WIRES for t in want):
        # (2*x in 2*x*y or in 2*x: 0, as Sage; the number isn't a factor by itself)
        return zero
    for t in e.operands() if e._s[:1] == "A" else [e]:
        fs = t.operands() if t._s[:1] == "M" else [t]
        if want is not None:
            # (the coefficient of x*y in 2*x*y*z: its factors, each once)
            rest = [f for f in fs if f._s not in want]
            if len(rest) == len(fs) - len(want):
                out = out + _product_of(rest)
            continue
        power, rest = zero, []
        for f in fs:
            op = f._op()
            if f._s == x._s:
                power = power + 1
            elif op[0] == "pow" and op[1] == x._s:
                power = power + Expression(op[2])
            else:
                rest.append(f)
        if (power - k).is_trivial_zero():
            out = out + _product_of(rest)
    return out


def _product_of(fs):
    out = _expr(1)
    for f in fs:
        out = out * f
    return out


def _known_sign(b):
    """What the assumptions give of the base b of a power: "+", "-", "*" (real) or "?"."""
    if _is_nonneg(b) or bool(b >= 0):
        return "+"
    if _is_nonneg(-b) or bool(b <= 0):
        return "-"
    return "*" if _is_real(b) else "?"


def _positive_base_complex_power(base, exponent):
    """A positive finite base raised to a nonreal Gaussian rational."""
    return exponent._s.startswith("z") and base._s != "c+" and _is_positive(base, sage=True)


def _exact_part(e, k):
    """The real (k = 0) or the imaginary part (k = 1) of e, but real_part(c) for an exact constant c whose part is known
    as a double only: gamma(I + 1) in a sum with variables."""
    if e._names():
        return _real_imag(e, k)
    if e._s in ("c+", "c-"):
        return _expr(0) if k else e
    r = _real_imag(e, k)
    if r.is_numeric() and _has_float(r) and not _has_float(e):
        numbers = [t for t in e.operands() if t._s[:1] == "n"] if e._s[:1] == "M" else []
        if numbers:
            return numbers[0] * _exact_part(e / numbers[0], k)
        return _one("fun", ("real_part", "imag_part")[k], e._s)
    return r


def _written_conjugate(e):
    """The conjugate of e, that of a constant written out where its functions allow it."""
    if not e._names() and not e.is_numeric():
        from _sage_sumrange import _mirrored
        r = _mirrored(e)
        if r is not None:
            return r
    return e.conjugate()


def _complex_factorial_call(args):
    v = args[0]
    if v._s[:1] in "gh" and v.is_numeric():
        from sage_all import factorial
        return _expr(factorial(v.pyobject()))
    return _one("fun", "factorial", v._s)


_PART_CALLS = {"F9:real_part": lambda a: _exact_part(a[0], 0), "F9:imag_part": lambda a: _exact_part(a[0], 1),
               "F9:conjugate": lambda a: _written_conjugate(a[0])}


def _equal_by_parts(d):
    """Whether d is 0 since u = real_part(u) + I*imag_part(u) and conjugate(u) = real_part(u) - I*imag_part(u)."""
    unit = Expression("z0/1;1/1;")
    parts = {}
    for f in ("fun:real_part", "fun:imag_part", "fun:conjugate"):
        for t in _subexpressions(d, f):
            u = Expression(t._op()[1])
            if not u.is_symbol():
                return False
            re, im = (_one("fun", f, u._s) for f in ("real_part", "imag_part"))
            parts[u] = re + unit * im
            parts[t] = re - unit * im if f == "fun:conjugate" else t
    for t in _subexpressions(d, "pow") if parts else ():
        op = t._op()
        k, u = _py_number(op[2]), Expression(op[1])._op()
        if u[0] == "fun:abs" and Expression(u[1]) in parts and isinstance(k, int) and k > 0 and k % 2 == 0:
            re, im = (_one("fun", f, u[1]) for f in ("real_part", "imag_part"))
            parts[t] = (re ** 2 + im ** 2) ** (k // 2)
    return bool(parts) and _call("is_zero", _outer_first(d, parts).expand()._s)[0] == "1"


def _real_imag(e, k):
    """The real part (k = 0) or the imaginary part (k = 1) of the constant e: in closed form where that serves as well
    as a double (lib/_sage_parts.py), else real_part(e) or imag_part(e)."""
    if e._s in ("c+", "c-"):
        return _expr(0) if k else e
    if e._s.startswith("P"):
        base, exponent = e.operands()
        if _positive_base_complex_power(base, exponent):
            y = exponent.imag()
            angle = abs(y) * log(base)
            part = (sin if k else cos)(angle)
            return base ** exponent.real() * (-part if k and _py_number(y._s) < 0 else part)
    if e._names():
        if e.is_relational():
            raise TypeError("a relation has no real or imaginary part; take those of its sides")
        from _sage_parts import symbolic_parts
        return symbolic_parts(e)[k]
    if _is_directed(e._s):
        return _one("fun", ("real_part", "imag_part")[k], e._s)
    v = _atom(e._s)
    if v is not None:
        return Expression(_atom_s(v.imag() if k else v.real()))
    r = _number_parts(e)
    if r is not None:
        return r[k]
    from _sage_parts import constant_part
    return constant_part(e, k)


def _number_parts(e):
    """The parts of a number of SR, each in its own real field; None for another expression."""
    if not e.is_numeric():
        return None
    zero = Expression("n0/1;")
    r = _call("number", e._s)
    if r[0] in ("q", "m") or e._s.startswith("d"):
        # (a rational, or a real of RealField(p): itself and an exact 0, as Sage)
        return e, zero
    if r[0] == "z":
        return tuple(Expression("n%s;" % q) for q in r[1:3])
    if r[0] == "w":
        # (a part of an element of ComplexField(p) is one of RealField(p);
        # with a zero imaginary part it is real, as Sage's numeric: itself
        # and the exact 0)
        parts = r[1].split("|")
        if parts[1].split(":")[1] in ("0", "-0"):
            return e, zero
        return tuple(Expression("m%s;" % q) for q in parts[:2])
    if r[0] == "f" and r[3:4] in (["RDF"], ["CDF"]):
        # (a part of an element of RDF or CDF is one of RDF: SR(CDF(1, 2)).real_part() is 1.0)
        if not float(r[2]):
            return e, zero
        return tuple(Expression("d%s;" % _bits(float(q))) for q in r[1:3])
    c = complex(e)
    return _expr(c.real), _expr(c.imag) if c.imag else zero


def _has_inexact(s):
    return any(_call("number", v)[0] in ("f", "m", "w") for v in _leaves(s))


def _leaves(s):
    todo, r = [Expression(s)], []
    while todo:
        v = todo.pop()
        ops = v.operands()
        todo.extend(ops)
        if not ops:
            r.append(v._s)
    return r


class Typeset:
    """What show(...) displays: typeset math where the page or Jupyter
    can render LaTeX, the text form elsewhere (several objects separated
    by spaces).  (Values print as text, as in Sage.)

    EXAMPLES::

        sage: from _sage_expr import show_typeset  # sagebrush only
        sage: show_typeset(x^2)  # random  # sagebrush only
        x^2
        sage: from _sage_expr import Typeset  # sagebrush only
        sage: Typeset(1, 2/3)._repr_mimebundle_()["text/latex"]  # sagebrush only
        '$$1 \\\\ \\\\frac{2}{3}$$'
    """

    def __init__(self, *objs):
        self._objs = objs

    def __repr__(self):
        return self._plain()

    def _repr_latex_(self):
        refused = getattr(self, "_bundle_refused", None)
        if refused is not None:
            # (the bundle was refused at the display's limit: its refusal
            # again, so the value is shown by its text alone, as any value
            # whose formatter raised, never its LaTeX in a budget of its own,
            # which would pass the limit together with the text)
            raise refused
        with _display_budget.display():
            parts = [latex(o) for o in self._objs]
            # (the $$ around it and each " \\ " between, 3 characters: their
            # exact length)
            _charge(1, 4 + 3 * max(0, len(parts) - 1), "a _latex_")
            return "$$" + " \\ ".join(parts) + "$$"

    def _plain(self):
        # (each piece charged before it is joined: _repr_charged)
        with _display_budget.display():
            parts = []
            for o in self._objs:
                parts.append(_repr_charged(o, ()))
            # (the spaces between the parts)
            _charge(1, max(0, len(parts) - 1))
            return " ".join(parts)

    def _repr_mimebundle_(self, include=None, exclude=None):
        # the marker: the notebook typesets what show() asked for, and
        # leaves other values with a LaTeX form (2/3) as text, as Sage.
        # One display: both forms built within one budget (LIMIT-SHOW87-2)
        # (each display's own attempt: a refusal is kept only until the next
        # display of the same value)
        self._bundle_refused = None
        try:
            with _display_budget.display():
                return {"text/latex": self._repr_latex_(), "text/plain": self._plain(),
                        "application/vnd.sagebrush.typeset": "1"}
        except MemoryError as e:
            # (a copy, made without a traceback: the frames of the refused
            # render, and the partial text they hold, are not kept, whatever
            # the raise below attaches to e itself; made by MemoryError's own
            # __new__, never a subclass's, whose signature may differ, and
            # e itself if even that fails, as the refusal must be kept)
            try:
                kept = MemoryError.__new__(type(e))
                kept.args = e.args
                kept.__dict__.update(e.__dict__)
            except Exception:
                kept = e.with_traceback(None)
            self._bundle_refused = kept
            raise


def show_typeset(*objs):
    """Show objs typeset with LaTeX: one display (its text form where the
    host cannot typeset).

    EXAMPLES::

        sage: from _sage_expr import show_typeset  # sagebrush only
        sage: show_typeset(sqrt(x)/2)  # random  # sagebrush only
        1/2*sqrt(x)
    """
    import builtins
    t = Typeset(*objs)
    d = getattr(builtins, "__pyjs_display__", None)
    if d is not None:
        d(t)  # (it prints the text form itself without a notebook)
        return
    from _graphics import host_display
    if not host_display(t):
        print(repr(t))


def _min_order(a, b):
    """The smaller of two series orders, None meaning exact."""
    return b if a is None else a if b is None else min(a, b)


def _diff_steps(r, name, k):
    """The k-th derivative of r in the variable name.  A variable assumed real
    is its own conjugate, put back after each step: abs(x)'s second derivative
    kept the derivative of conjugate(x)."""
    s = _call("diff", r._s, name, str(k))[0]
    if not _ASSUMPTIONS or "conjugate" not in s:
        return Expression(s)
    for _ in range(k):
        if r.is_trivial_zero():
            break
        r = _diff_real(r, name)
    return r


def _latex_parts(t):
    """The LaTeX t with real parts, imaginary parts and conjugates in their usual signs."""
    signs = {"real_part": "\\Re \\left( %s \\right)", "imag_part": "\\Im \\left( %s \\right)", "conjugate": "\\overline{%s}"}
    while True:
        # (the last one first: nothing of its kind is inside it)
        found = [m for m in _re.finditer(r"\{\\rm (real_part|imag_part|conjugate)\}\\left\(", t)]
        if not found:
            return t
        m = found[-1]
        depth, i = 1, m.end()
        for e in _re.finditer(r"\\left(?![a-z])|\\right(?![a-z])", t[i:]):
            depth += 1 if e[0] == "\\left" else -1
            if depth == 0:
                break
        else:
            return t
        t = t[:m.start()] + signs[m[1]] % t[i:i + e.start()] + t[i + e.end() + 1:]


def _even_part(t, w, u, odd):
    """The power t of w = abs(u) with u in place of w in its even part, an odd power only if odd is true."""
    op = t._op()
    k = _py_number(op[2]) if op[0] == "pow" and op[1] == w._s else None
    if not isinstance(k, int) or abs(k) < 2 or k % 2 and not odd:
        return t
    one = k % 2 if k > 0 else -(k % 2)
    return u ** (k - one) * w ** one


def _diff_real(r, name):
    """The derivative of r in the variable name, where abs(u) has the derivative u*u'/abs(u) and conjugate(u) is u for
    each u that is known to be real."""
    rules, back, inner = {}, {}, []
    for t in [t for f in ("fun:abs", "fun:conjugate") for t in _subexpressions(r, f)]:
        u = Expression(t._op()[1])
        if name not in u._names():
            continue
        if not (_is_real(u) or u.is_symbol() and _assumed_real(str(u))):
            if t._op()[0] == "fun:conjugate" and "conjugate" not in u.conjugate()._s:
                r = _outer_first(r, {t: u.conjugate()})   # (x - I for x + I, with a real x)
            continue
        if t._op()[0] == "fun:conjugate":
            r = _outer_first(r, {t: u})
        elif not any(t._s in o._s for o in rules):   # (inside another one: its turn comes with that one's u)
            w = "_abs%d" % len(rules)
            while w in r._s:
                w += "_"
            w = Expression(_sym_s(w))
            rules[t], back[w] = w, t
            inner.append((w, u))
    r = r.subs(rules) if rules else r
    out = _one("diff", r._s, name, "1")
    for w, u in inner:
        out = out + _one("diff", r._s, str(w), "1") * u * _diff_real(u, name) / w
    for w, u in inner:
        # (abs(u)^2 is u^2; an odd power stays, x/abs(x)^3, unless it stands beside a power of u: x^2/abs(x)^3)
        for t in _subexpressions(out, "mul"):
            fs = t.operands()
            if any(f._op()[0] == "pow" and f._op()[1] == u._s for f in fs):
                new = _product_of([_even_part(f, w, u, True) for f in fs])
                out = _outer_first(out, {t: new}) if new._s != t._s else out
        for t in _subexpressions(out, "pow"):
            out = _outer_first(out, {t: _even_part(t, w, u, False)})
    out = _outer_first(out, back) if back else out
    for t in list(_subexpressions(out, "fun:conjugate")) if "9:conjugate" in out._s else ():
        u = Expression(t._op()[1]).conjugate()
        if "conjugate" not in u._s:
            out = _outer_first(out, {t: u})   # (abs(x + I)'s derivative has conjugate(x + I))
    return out


def _limit_of(f, v, a, d):
    """The engine's limit, with the powers of 0 in f put in first: 0^g is 0
    where g > 0 near the point (it was read as exp(g*log(0)), 0^x -> 1)."""
    s = f._s
    if "P{n0/1;}{" in s:
        import _sage_expr_more
        s = _sage_expr_more._zero_powers(f, v, a, d)._s
    if a in ("n0/1;", "c+", "c-"):
        changed = _limit_in_power(s, v, a, d)
        if changed != (s, a, d):
            try:
                l = _limit_at(changed[0], v, changed[1], changed[2])
                if v not in l._names():
                    return l
            except (ValueError, NotImplementedError):
                pass
            # (not found with v^g as the variable: the answer, or the refusal,
            # is the one for f itself, never one that shows the other limit)
    return _limit_at(s, v, a, d)


def _limit_at(s, v, a, d):
    """The engine's limit of the expression string s, by way of 1/v where
    exponentials meet negative powers at 0."""
    if a == "n0/1;" and "{n-" in s and "P{ce}{" in s:
        import _sage_expr_more
        return _sage_expr_more._limit_essential(s, v, d)
    return _one("limit", s, v, a, d)


def _limit_in_power(s, v, a, d):
    """(s, a, d) of the same limit at 0 or +-oo with v^g as the variable, when
    v occurs only in powers v^(g*k), g > 1: sin(x^256)/x^256 needs the series
    of sin(x)/x, not 256 orders of one in x."""
    x = _sym_s(v)
    power = _re.compile(r"P\{%s\}\{n(-?\d+)/1;\}" % _re.escape(x))
    ks = [int(k) for k in power.findall(s)]
    g = _m.gcd(*ks) if ks else 1
    if g < 2 or len(ks) != s.count("{%s}" % x) or len(ks) != len(_re.findall(r"(?<!\w)%s(?!\w)" % _re.escape(x), s)):
        return s, a, d
    t = Expression(power.sub(lambda m: x if int(m[1]) == g else "P{%s}{n%d/1;}" % (x, int(m[1]) // g), s)) + 0
    if g % 2 == 0:
        # (v^g goes to its limit from the right, or to +oo)
        a, d = (a, "+") if a == "n0/1;" else ("c+", d)
    return t._s, a, d


def _below_order(t, v, a, order):
    """The terms of t, a Laurent polynomial in v - a, of degree below order
    (t itself when it is not one)."""
    try:
        N, cs = _SeriesExpr(t, v, a, order)._laurent()
    except ValueError:
        return t
    return sum((c * (v - a) ** (i - N) for i, c in enumerate(cs) if i - N < order and not c.is_trivial_zero()), _expr(0))


def _assumed_values(v):
    """{symbol: expression} of the assumed equalities symbol == expression,
    for symbols other than the one named v."""
    out = {}
    for r in _ASSUMPTIONS:
        if isinstance(r, Expression) and r._op()[0] == "rel:Eq":
            for s, e in ((r.lhs(), r.rhs()), (r.rhs(), r.lhs())):
                n = str(s)
                if s.is_symbol() and n != v and n not in e._names() and v not in e._names() \
                        and not any(n in x._names() or str(k) in e._names() for k, x in out.items()) and s not in out:
                    out[s] = e
                    break
    return out


class _SeriesExpr(Expression):
    """A truncated series: prints the polynomial part plus O(x^n)."""

    __slots__ = ("_var", "_at", "_order")

    def __init__(self, t, var, at, order):
        Expression.__init__(self, t._s)
        self._var, self._at, self._order = var, at, order

    def _laurent(self):
        """(N, [c_0, c_1, ...]): the body is sum c_i (x - a)^(i - N)."""
        v, a = self._var, self._at
        body = Expression(self._s).subs({v: v + a}).expand()
        try:
            return 0, body.list(v)
        except ValueError:
            pass
        # (N from the terms' own powers of v: multiplying by v again and again
        # never made y*e^y a polynomial, and took all the memory)
        N, name = 0, str(v)
        for t in body.operands() if body._op()[0] == "add" else [body]:
            for u in t.operands() if t._op()[0] == "mul" else [t]:
                if name not in u._names():
                    continue
                b, k = u.operands() if u._op()[0] == "pow" else (u, 1)
                k = int(k) if isinstance(k, int) or k.is_integer() else None
                if k is None or str(b) != name:
                    raise ValueError("not a Laurent polynomial")
                N = max(N, -k)
        return N, (body * v ** N).expand().list(v)

    def _valuation(self):
        N, cs = self._laurent()
        for i, c in enumerate(cs):
            if not c.is_trivial_zero():
                return i - N
        return self._order if self._order is not None else 10**9

    def _same(self, o):
        if isinstance(o, _SeriesExpr):
            if str(o._var) != str(self._var) or str(o._at) != str(self._at):
                raise ValueError("series in different variables or at different points")
            return o
        o = _expr(o)
        if str(self._var) not in o._names():
            return None  # a constant: exact
        a = self._at
        try:
            # a polynomial in (x - a): exact, with no O-term of its own
            o.subs({self._var: self._var + a}).expand().list(self._var)
            return _SeriesExpr(o, self._var, a, None)
        except ValueError:
            return o.series(self._var == a if not a.is_trivial_zero() else self._var, self._order)

    def _make(self, body, order):
        v, a = self._var, self._at
        # keep only the terms below the order
        t = _SeriesExpr(_expr(body), v, a, order)
        N, cs = t._laurent()
        if order is None:
            return _expr(body)
        keep = sum((c * (v - a) ** (i - N) for i, c in enumerate(cs) if i - N < order and not c.is_trivial_zero()), _expr(0))
        return _SeriesExpr(keep, v, a, order)

    # arithmetic keeps the O-term (a truncated series determines its
    # products only to the lower precision)
    def __add__(self, o):
        t = self._same(o)
        if t is None:
            return self._make(Expression(self._s) + _expr(o), self._order)
        return self._make(Expression(self._s) + Expression(t._s), _min_order(self._order, t._order))

    __radd__ = __add__

    def __neg__(self):
        return _SeriesExpr(-Expression(self._s), self._var, self._at, self._order)

    def __sub__(self, o):
        return self + (-(self._same(o) if self._same(o) is not None else _expr(o)))

    def __rsub__(self, o):
        return (-self) + o

    def __mul__(self, o):
        t = self._same(o)
        if t is None:
            c = _expr(o)
            if c.is_trivial_zero():
                return c
            return self._make(Expression(self._s) * c, self._order)
        order = _min_order(None if self._order is None else self._order + t._valuation(),
                           None if t._order is None else t._order + self._valuation())
        return self._make((Expression(self._s) * Expression(t._s)).expand(), order)

    __rmul__ = __mul__

    def expand(self):
        """The series itself (expanded, with its O-term)."""
        return self

    # (the systematic review's R2-SYMALG-F8: s^(3/2) was s, 1/s, diff(s),
    # s.subs(...), s.simplify_full() dropped the O-term, and dividing by
    # 1 + O(x) kept O(x^5))
    def __pow__(self, k):
        from fractions import Fraction
        kq = _py_number(_expr(k)._s)
        if kq is None or _inexact(kq):
            raise NotImplementedError("series: only rational powers")
        kq = Fraction(kq)
        if kq.denominator == 1 and kq >= 1:
            r = self
            for _ in range(int(kq) - 1):
                r = r * self
            return r
        if kq == 0:
            return _expr(1)
        if self._order is None:
            return _expr(Expression(self._s) ** _expr(k))
        # (t^v u)^k with u known to t^(n - v): t^(v k) u^k, known to as many
        # terms; v k must be an integer, and u's constant term not 0
        v = self._valuation()
        if v >= self._order:
            raise ZeroDivisionError("series: a power of a series that is O(x^%d)" % self._order) if kq < 0 else NotImplementedError("series: a power of O(x^n)")
        vk = v * kq
        if vk.denominator != 1:
            raise NotImplementedError("series: the power is not a Laurent series (Puiseux)")
        order = int(vk) + (self._order - v)
        body = Expression(self._s) ** _expr(k)
        at = self._at
        s2 = body.series(self._var == at if not at.is_trivial_zero() else self._var, order)
        return _SeriesExpr(s2, self._var, at, order) if not isinstance(s2, _SeriesExpr) else _SeriesExpr(Expression(s2._s), self._var, at, order)

    def __truediv__(self, o):
        if isinstance(o, _SeriesExpr):
            return self * (self._same(o) ** -1)
        o = _expr(o)
        if str(self._var) in o._names():
            t = self._same(o)
            return self * (t ** -1) if isinstance(t, _SeriesExpr) else self._make(Expression(self._s) / o, self._order)
        return self._make(Expression(self._s) / o, self._order)

    def __rtruediv__(self, o):
        return _expr(o) * (self ** -1) if not isinstance(o, _SeriesExpr) else o * (self ** -1)

    def diff(self, *args):
        """The derivative: one order less for each differentiation in the
        series variable (SERIES-0AF-1: diff([x]) kept O(x^5)).

        EXAMPLES::

            sage: s = exp(x).series(x, 5); s.diff(), s.diff([x]), s.diff(x, 2), s.diff(x, x)
            (1 + 1*x + 1/2*x^2 + 1/6*x^3 + Order(x^4), 1 + 1*x + 1/2*x^2 + 1/6*x^3 + Order(x^4), 1 + 1*x + 1/2*x^2 + Order(x^3), 1 + 1*x + 1/2*x^2 + Order(x^3))
        """
        if len(args) == 1 and isinstance(args[0], (list, tuple)):
            if not args[0]:
                return self  # (no variables: no differentiation, as Sage)
            args = tuple(args[0])
        if not args:
            args = (self._var,)
        # (variable, count) pairs: a count after a variable repeats it
        steps = []
        for a in args:
            if isinstance(a, int) or (isinstance(a, Expression) and a.is_numeric() and not a._names()):
                q = _py_number(_expr(a)._s) if isinstance(a, Expression) else a
                if not isinstance(q, int) or isinstance(q, bool):
                    # a fractional count is not a count (it was truncated:
                    # CORR-EC3-2); Sage's error
                    raise TypeError("argument symb must be a symbol")
                if not steps:
                    raise ValueError("a derivative count needs a variable before it")
                steps[-1] = (steps[-1][0], steps[-1][1] + q - 1)
            else:
                steps.append((a, 1))
        body, order = Expression(self._s), self._order
        for v, n in steps:
            if n < 0:
                raise ValueError("the number of derivatives must be nonnegative")
            if not n:
                continue
            if str(v) == str(self._var):
                # one call with the count (the engine's own), not n calls
                body = body.diff(v, n) if n > 1 else body.diff(v)
                if order is not None:
                    order -= n
            else:
                # another variable: each coefficient is differentiated, the
                # coordinate (x - a) held fixed, as Sage does, and the order
                # kept (the chain rule on x - a gave O((x - a)^3) for a
                # series known to O((x - a)^2): CORR-EC3-3)
                body = self._coeff_diff(body, v, n)
        return self._make(body, order)

    def _coeff_diff(self, body, v, n):
        var, a = self._var, self._at
        N, cs = _SeriesExpr(_expr(body), var, a, self._order)._laurent()
        t = var - a
        return sum((c.diff(v, n) * t ** (i - N) for i, c in enumerate(cs) if not c.is_trivial_zero()), _expr(0))

    derivative = diff

    def subs(self, *args, **kw):
        """Substitution in the coefficients; the series variable only by
        another symbol (else the O-term has no meaning: truncate() first).
        By one that the coefficients then hold, the result is no series in
        it: the expression without an O-term, as Sage's.

        EXAMPLES::

            sage: y = var('y'); (x + y).series(x, 3).subs({x: y})
            2*y
        """
        d = dict(args[0]) if args and isinstance(args[0], dict) else {}
        for a in args:
            if not isinstance(a, dict) and isinstance(a, Expression) and a.is_relational():
                d[a.lhs()] = a.rhs()
        for k, val in kw.items():
            d[_expr(SR.var(k))] = val
        newvar = self._var
        for k, val in list(d.items()):
            if str(k) == str(self._var):
                val = _expr(val)
                if val._op()[0] != "symbol":
                    raise NotImplementedError("subs: substituting %s for the series variable loses the O-term; use truncate() first" % val)
                newvar = val
        if str(newvar) != str(self._var):
            # (the coefficients after the substitution, all at once, the series
            # variable set apart)
            t = "_series_u"
            while t in self._names() or any(t in _expr(e)._names() for e in d.values()):
                t += "_"
            apart = {k: Expression(_sym_s(t)) if str(k) == str(self._var) else e for k, e in d.items()}
            if str(newvar) in Expression(self._s).subs(apart)._names() or str(newvar) in _expr(self._at).subs(apart)._names():
                return Expression(self._s).subs(d)
        body = Expression(self._s).subs(d)
        return _SeriesExpr(body, newvar, _expr(self._at).subs(d), self._order)

    substitute = subs

    def simplify(self):
        return _SeriesExpr(Expression(self._s).simplify(), self._var, self._at, self._order)

    def simplify_full(self):
        return _SeriesExpr(Expression(self._s).simplify_full(), self._var, self._at, self._order)

    def simplify_rational(self):
        return _SeriesExpr(Expression(self._s).simplify_rational(), self._var, self._at, self._order)

    def _terms(self, latex):
        # Sage's form: ascending powers of (x - a), numeric coefficients
        # written out (1*x) and parenthesized unless positive: (-1/6)*x^3
        v, a = self._var, self._at
        base = v - a
        N, coeffs = self._laurent()
        out = []
        for i, c in enumerate(coeffs):
            i -= N
            if c.is_trivial_zero():
                continue
            cs = c._latex_() if latex else str(c)
            if not (c.is_numeric() and bool(c > 0)):
                cs = ("\\left(%s\\right)" if latex else "(%s)") % cs
            if i == 0:
                out.append(cs)
                continue
            p = base if i == 1 else base ** i
            ps = p._latex_() if latex else str(p)
            if i < 0:
                b = base._latex_() if latex else str(base)
                if not base.is_symbol():
                    b = "(%s)" % b
                ps = ("%s^{%d}" if latex else "%s^(%d)") % (b, i)
            if i == 1 and not base.is_symbol():
                ps = ("\\left(%s\\right)" if latex else "(%s)") % ps
            out.append(cs + (" " if latex else "*") + ps)
        h = base ** self._order
        hs = h._latex_() if latex else str(h)
        out.append(("\\mathcal{O}\\left(%s\\right)" if latex else "Order(%s)") % hs)
        return " + ".join(out)

    def __repr__(self):
        return self._terms(False)

    __str__ = __repr__

    def _latex_(self):
        return self._terms(True)

    def truncate(self):
        """The series without its O(x^n) term.

        EXAMPLES::

            sage: sin(x).series(x, 6).truncate()
            1/120*x^5 - 1/6*x^3 + x
        """
        return Expression(self._s)


class _ObjectExpression(Expression):
    """An SR entry whose Python object cannot round-trip through the scalar engine."""

    __slots__ = ("_value",)

    def __init__(self, value):
        self._value = value
        self._fast = self._h = None

    def __getattr__(self, name):
        # Only serialize a scalar when an engine operation needs it.
        if name != "_s":
            raise AttributeError(name)
        if not isinstance(self._value, (float, complex)):
            raise TypeError("a matrix-valued expression is not a symbolic scalar")
        self._s = _to_s(self._value)
        return self._s

    def _bin(self, op, other, rev=False):
        # Arithmetic on the object itself keeps (1+0j)*2 complex and
        # multiplies a matrix by 2 without flattening it into a scalar.
        import operator
        a = self._value
        b = other._value if isinstance(other, _ObjectExpression) else other
        # (an infinite float too: inf*2 is inf, as Sage's matrix entry)
        if (not isinstance(a, float) or a - a != 0) and (isinstance(b, int) or type(b) is type(a)):
            f = {"add": operator.add, "sub": operator.sub, "mul": operator.mul,
                 "div": operator.truediv, "pow": operator.pow}[op]
            return _ObjectExpression(f(b, a) if rev else f(a, b))
        return super()._bin(op, other, rev)

    def __pow__(self, other, mod=None):
        if mod is None and isinstance(other, int):
            return self._bin("pow", other)
        return super().__pow__(other, mod)

    def __reduce__(self):
        return (_ObjectExpression, (self._value,))

    def pyobject(self):
        return self._value

    def subs(self, *args, **kw):
        # (a matrix in SR has no variables, whatever its entries, as in Sage)
        return self if hasattr(self._value, "nrows") else super().subs(*args, **kw)

    def __call__(self, *args, **kw):
        return self if hasattr(self._value, "nrows") else super().__call__(*args, **kw)

    def __repr__(self):
        return repr(self._value)

    __str__ = __repr__


_ObjectExpression.__name__ = "Expression"


class _SymbolicRing:
    """The symbolic ring, SR: expressions in variables and constants (pi, e,
    sqrt(2), sin(x), ...), kept exact and simplified on request.

    SR(v) makes a symbolic expression from a number or a string; SR.var('t')
    makes a variable without binding a name.  x is predefined; var('y')
    declares more.

    EXAMPLES::

        sage: SR
        Symbolic Ring
        sage: SR(1)/3 + x, sin(x).parent()
        (x + 1/3, Symbolic Ring)
        sage: SR(pi).n(digits=10), sqrt(SR(8))
        (3.141592654, 2*sqrt(2))
        sage: t = SR.var('t'); (t^2 - 1).factor()
        (t + 1)*(t - 1)
    """

    _symbolic_ring = True

    def __repr__(self):
        return "Symbolic Ring"

    def __contains__(self, x):
        return _member(self, x)

    def is_integral_domain(self, proof=True):
        """Whether SR is a domain.

        EXAMPLES::

            sage: SR.is_integral_domain(), Frac(SR)
            (True, Symbolic Ring)
        """
        return True

    def is_field(self, proof=True):
        """Whether SR is a field.

        EXAMPLES::

            sage: a = SR.var('a'); q = SR[['q']].gen(); N = matrix([[1 + a*q + O(q^3), q^0], [0*q, q^0]])^-1
            sage: SR.is_field(), N.det(), N.rank(), (N*matrix([[q, 0], [0, 1]])).is_invertible()
            (True, 1 - a*q + a^2*q^2 + O(q^3), 2, True)
        """
        return True

    def characteristic(self):
        """The characteristic, 0.

        EXAMPLES::

            sage: SR.characteristic(), SR['t, u'].characteristic()
            (0, 0)
        """
        import sage_all
        return sage_all.Integer(0)

    def __getitem__(self, names):
        """The polynomial ring over this ring, and with double brackets the power series ring.

        EXAMPLES::

            sage: SR['y'], SR[['y']]
            (Univariate Polynomial Ring in y over Symbolic Ring, Power Series Ring in y over Symbolic Ring)
        """
        import _sage_poly
        return _sage_poly._bracket_ring(self, names)

    def __reduce__(self):
        # (one SR: a pickle or a copy of it is SR itself, as in Sage)
        return "SR_parent"

    def __call__(self, v):
        """Convert v into a symbolic expression.

        EXAMPLES::

            sage: SR(3/4), SR(pi)
            (3/4, pi)
            sage: u, v = QQ['u,v'].gens(); SR(3*u*v + 1).parent()
            Symbolic Ring
            sage: SR(AA(2).sqrt()*AA['a,b'].gen())
            1.414213562373095?*a
        """
        if isinstance(v, Expression) and v._s in ("c+", "c-"):
            r = Expression(v._s)
            r._sr_infinity = True
            return r
        if isinstance(v, Expression) and getattr(v, "_gaussian", False):
            return Expression(v._s)
        if type(v).__name__ == "NumberFieldElement" and getattr(v._K, "_cyclotomic_order", None) == 4 and v._K._emb is None:
            return _expr(v._c[0]) + _expr(v._c[1]) * I
        # A decimal literal keeps its digits for subsequent conversion to QQ.
        if type(v) is complex or (isinstance(v, float) and type(v).__name__ == "_RealLiteral"):
            return _ObjectExpression(v)
        if isinstance(v, str):
            # SR allows an implicit product before a name. Consume whole
            # identifiers and numeric exponents so x2y and 2e3 stay intact.
            def product(m):
                word, space = m.groups()
                # Only a complete i denotes the imaginary unit (2i, but 2ix).
                if word == "i" and "i" not in _DECLARED_SYMBOLS:
                    word = "I"
                c = v[m.end():m.end() + 1]
                if c == "(" and word in ("I", "pi", "e"):
                    raise TypeError("%s is not callable" % word)
                return word + space + ("*" if c.isalpha() or c == "_" else "")
            token = r"([a-zA-Z_]\w*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d*)?|\))(\s*)"
            s = _re.sub(token, product, v)
            try:
                return _expr(s)
            except ValueError as e:
                raise TypeError(str(e)) from None
        if type(v).__name__ == "MPolynomial":
            # Evaluate in symbolic variables, including for a constant
            # polynomial (where evaluation returns a scalar).
            xs = [self.var(n) for n in v.parent().variable_names()]
            if v._d and _algebraic(next(iter(v._d.values()))):
                return _atoms()._algebraic_polynomial(xs, v._terms())
            import sage_all
            if len(v._d) > 1 and v.parent().base_ring() in (sage_all.ZZ, sage_all.QQ):
                return _exact_mpoly(v, xs)
            return _expr(v(*xs))
        if _is_poly(v) and v._c and _algebraic(v._c[0]):
            terms = (((k,), c) for k, c in enumerate(v._c) if c)
            return _atoms()._algebraic_polynomial([self.var(v.variable_name())], terms)
        if _algebraic(v):
            # (1 + I from any generator, QQbar(2*I).sqrt(), is written as such)
            g = v._gaussian_value()
            if g is not None:
                K = v.parent()
                v = K(g[0]) + K(g[1]) * K(I)
            return Expression(_atom_s(v))
        return _expr(v)

    def var(self, *names, **kw):
        """Symbolic variables: SR.var('t') (not injected into the globals).

        EXAMPLES::

            sage: t = SR.var('t'); t^2
            t^2
            sage: u = SR.var('u', domain='real'); assumptions()
            [u is real]
            sage: forget()
        """
        names, many = _var_names(names, kw)
        _check_var_names(names)
        _DECLARED_SYMBOLS.update(names)
        vs = tuple(Expression(_sym_s(n)) for n in names)
        if kw.get("latex_name") is not None:
            _set_latex_names(names, kw)
        if kw.get("domain") in ("positive", "integer", "real", "complex"):
            for v in vs:
                assume(v, kw["domain"])
        return vs if many else vs[0]

    def _latex_(self):
        return "\\text{SR}"


def _exact_mpoly(f, xs):
    """The polynomial f over ZZ or QQ at the symbols xs.  Its terms are added in pairs, then those sums in pairs: one
    after the other each addition would go over the whole sum so far.

    EXAMPLES::

        sage: x, y = ZZ['x,y'].gens(); SR(x^2*y - 3*y + 5), SR((x + y)^40) == (SR(x) + SR(y))^40
        (x^2*y - 3*y + 5, (x + y)^40 == (x + y)^40)
    """
    terms = []
    for exponents, c in f.dict().items():
        t = SR(c)
        for x, k in zip(xs, exponents):
            if k:
                t = t * x**k
        terms.append(t)
    while len(terms) > 1:
        terms = [terms[i] + terms[i + 1] if i + 1 < len(terms) else terms[i] for i in range(0, len(terms), 2)]
    return terms[0]


SR_parent = _SymbolicRing()
SR = SR_parent


def _var_name(v):
    if isinstance(v, str):
        return v
    if isinstance(v, Expression) and v.is_symbol():
        return _call("str", v._s)[0]
    if _is_poly(v):
        return v.variable_name()
    raise TypeError("%s is not a valid variable." % (v,))


# ------------------------------------------------------------------ special functions
#
# The numerical values of the special functions (gamma, erf, psi, zeta,
# ...) come from lib/_special.py, the numerical core that MATLAB mode and
# scipy.special share; the engine knows their exact values, canonical
# forms and derivatives (engine/sym special.rs) and leaves a call with
# float arguments as a call, which _complete_special evaluates here.

import re as _re
import cmath as _cmath


class _LazySpecial:
    """lib/_special.py, imported when first used: it needs numpy, which the
    CPython package (sagebrush.sage) does not require for the rest of the
    Sage layer."""
    _mod = None

    def __getattr__(self, name):
        m = _LazySpecial._mod
        if m is None:
            try:
                import _special as m
            except ImportError as e:
                raise NotImplementedError("numerical values of special functions need numpy (%s)" % e)
            _LazySpecial._mod = m
        return getattr(m, name)


_sf = _LazySpecial()

_SPECIAL_NAMES = ("gamma", "erf", "psi", "log_gamma", "zeta", "zetaderiv", "hurwitz_zeta", "beta", "erfc", "erfi",
                  "erfinv", "exp_integral_e1", "Ei", "dilog", "polylog", "lambert_w", "elliptic_kc", "elliptic_ec")
_SPECIAL_RE = _re.compile(r"F\d+:(?:%s)\d+\{" % "|".join(_SPECIAL_NAMES))
_FLOAT_RE = _re.compile(r"\{[fg][0-9a-f]")
# (a real of RealField(p) as an argument; a name holding the pattern only
# costs a call)
_MP_RE = _re.compile(r"(?:^|[{;])[mw]\d+:")


class _Keep(Exception):
    """Sage leaves this call unevaluated (no value, or one Sagebrush does not
    compute yet)."""


def _int_param(v, what):
    if isinstance(v, complex):
        if v.imag != 0:
            raise _Keep
        v = v.real
    if v != int(v):
        raise _sf.NotCovered("a non-integer %s is not available in sagebrush yet" % what)
    return int(v)


def _below_cut(z):
    """A real z > 1 as z - 0i: on the cut (1, oo) of polylog, Sage gives the
    limit from below (dilog(2.0) = 2.467... - 2.177...*I)."""
    return complex(z, -0.0) if isinstance(z, float) and z > 1 else z


def _bernoulli_even(J):
    """B_2, B_4, ..., B_2J as Fractions."""
    from fractions import Fraction
    from math import comb
    b = [Fraction(1)]
    for m in range(1, 2 * J + 1):
        b.append(-sum(comb(m + 1, k) * b[k] for k in range(m)) / (m + 1))
    return [b[2 * j] for j in range(1, J + 1)]


_EM_B = None


def _expm1(z):
    """e^z - 1 without cancellation for small z, real or complex."""
    if not isinstance(z, complex):
        return _m.expm1(z)
    if abs(z) < 1e-3:
        return z * (1 + z / 2 * (1 + z / 3 * (1 + z / 4 * (1 + z / 5))))
    return _cmath.exp(z) - 1


def _zeta_near0(s):
    """zeta(s) for |s| < 1e-3 (real or complex), by Euler-Maclaurin summation
    (DLMF 25.2.9) with N = 10 and 12 Bernoulli corrections, at s itself:
    _special's reflection through zeta(1 - s) loses s when |s| is tiny
    (1 - s rounds to 1; its error is about eps/|s|, harmless above 1e-3,
    as compared with mpmath).  With k^(-s) = 1 + expm1(-s log k), the integer
    parts of the sum, of N^(1-s)/(s - 1) and of N^(-s)/2 add up to exactly
    -1/2, and every other term is O(s): no cancellation.  The first
    neglected correction, about 2 |s| 24! / ((2 pi)^26 N^25), is below
    1e-22."""
    global _EM_B
    if _EM_B is None:
        _EM_B = [float(x) for x in _bernoulli_even(12)]
    N = 10
    e = [0.0] + [_expm1(-s * _m.log(k)) for k in range(1, N + 1)]
    # sum_(k<N) k^-s + N^(1-s)/(s-1) + N^-s/2 + 1/2
    t = sum(e[1:N]) - N * s / (1 - s) - N * e[N] / (1 - s) + e[N] / 2
    # B_2j/(2j)! s (s + 1) ... (s + 2j - 2) N^(-s-2j+1)
    poch, fact = s, 2.0
    for j, b in enumerate(_EM_B, 1):
        t += b / fact * poch * (1 + e[N]) / N ** (2 * j - 1)
        poch *= (s + 2 * j - 1) * (s + 2 * j)
        fact *= (2 * j + 1) * (2 * j + 2)
    return t - 0.5


def _is_npi(z):
    """Whether z (float or complex) is a nonpositive integer."""
    if isinstance(z, complex):
        if z.imag != 0:
            return False
        z = z.real
    return z <= 0 and z == int(z)


def _beta_complex(a, b):
    """B(a, b) = Gamma(a) (Gamma(b)/Gamma(a + b)) for complex a, b (DLMF
    5.12.1): 0 where only Gamma(a + b) has a pole (it is not divided by),
    and the quotient first, so B(1e-200(1 + i), 1e-200(1 - i)) = 1e200
    does not overflow on the way.  Where a gamma value itself overflows
    (B(90 + i, 90 - i)), NotImplementedError: exp of a sum of log Gammas
    would lose digits in proportion to their size (2e-13 there)."""
    if _is_npi(a) or _is_npi(b):
        raise _sf.PoleError("beta has a pole there")
    if _is_npi(a + b):
        return 0.0
    def g(z):
        # Gamma(z) = Gamma(1 + z)/z near 0, where exp(log Gamma(z)) would
        # turn log Gamma's absolute error (log Gamma is about -log z) into a
        # relative one (3.5e-14 at z = 1e-200(1 + i))
        return _sf.gamma(z + 1) / z if abs(z) < 0.5 else _sf.gamma(z)
    try:
        ga, gb, gs = g(a), g(b), g(a + b)
        r = ga * (gb / gs)
    except (OverflowError, _sf.NotCovered):
        # (_special's complex gamma refuses with NotCovered where |Gamma| leaves the doubles)
        ga = r = float("inf")
        gb = gs = 1.0
    if not all(_cmath.isfinite(v) and v != 0 for v in (ga, gb, gs, r)):
        raise _sf.NotCovered("beta%r: its gamma values leave the double range; not available in sagebrush yet" % ((a, b),))
    return r


def _special_raw(name, a):
    """name(*a) for Python floats or complexes, from _special."""
    if name == "gamma":
        return _sf.gamma(a[0])
    if name == "erf":
        return _sf.erf(a[0])
    if name == "psi":
        return _sf.psi(a[0]) if len(a) == 1 else _sf.polygamma(_int_param(a[0], "n"), a[1])
    if name == "log_gamma":
        if isinstance(a[0], float) and _m.isfinite(a[0]) and a[0] > 0:
            # (correctly rounded, in the MP field: the double formula lost every
            # digit near the zeros 1 and 2, log_gamma(1 - 2^-51) < 0)
            import sage_all
            return float(sage_all.RR(a[0]).log_gamma())
        if isinstance(a[0], float) and _m.isfinite(a[0]) and a[0] < 0 and a[0] != _m.floor(a[0]):
            # (a negative real: RR's own principal branch, correctly rounded as
            # Sage's, where the double formula lost several units)
            import sage_all
            return complex(sage_all.RR(float(a[0])).log_gamma())
        return _sf.loggamma(a[0])
    if name == "zeta":
        if abs(a[0]) < 1e-3:
            return _zeta_near0(a[0])
        return _sf.zeta(a[0])
    if name == "hurwitz_zeta":
        if isinstance(a[1], complex):
            raise _sf.NotCovered("hurwitz_zeta at a complex a is not available in sagebrush yet")
        return _sf.hurwitz_zeta(a[0], a[1])
    if name == "beta":
        if any(isinstance(t, complex) for t in a):
            return _beta_complex(a[0], a[1])
        return _sf.beta(a[0], a[1])
    if name in ("erfc", "erfi", "exp_integral_e1"):
        return getattr(_sf, name)(a[0])
    if name == "dilog":
        return _sf.dilog(_below_cut(a[0]))
    if name == "erfinv":
        if isinstance(a[0], complex):
            raise _sf.NotCovered("erfinv at a complex argument is not available in sagebrush yet")
        v = _sf.erfinv(a[0])
        if v != v:
            raise _Keep     # no real value: Sage keeps erfinv(1.5)
        return v
    if name == "Ei":
        if isinstance(a[0], complex):
            raise _sf.NotCovered("Ei at a complex argument is not available in sagebrush yet")
        return _sf.exp_integral_ei(a[0])
    if name == "polylog":
        return _sf.polylog(_int_param(a[0], "s"), _below_cut(a[1]))
    if name == "lambert_w":
        return _sf.lambert_w(a[0]) if len(a) == 1 else _sf.lambert_w(a[1], _int_param(a[0], "k"))
    if name in ("elliptic_kc", "elliptic_ec"):
        m = a[0]
        if isinstance(m, complex) or m > 1:
            raise _sf.NotCovered("%s(m) for m > 1 or complex m is not available in sagebrush yet" % name)
        return (_sf.ellipk if name == "elliptic_kc" else _sf.ellipe)(m)
    raise _sf.NotCovered("%s is not evaluated numerically in sagebrush yet" % name)


class _UnsignedInfinity:
    """Sage's unsigned infinity (gamma at a pole given as a complex number)."""


class _AmbiguousPole(NotImplementedError):
    """A pole whose value in Sage depends on whether the argument is a real or
    a complex number, reached through a symbolic expression, where the
    engine keeps -1.0 + 0.0*I as the real -1.0: refused rather than guessed
    (Sage: gamma(-1.0 + 0.0*I) is Infinity, gamma(SR(-1.0)) NaN)."""


# the functions whose value at a pole, reached through a symbolic
# expression, Sage gives differently for real and complex arguments
# (gamma(SR(-1.0)) NaN, gamma(-1.0 + 0.0*I) Infinity; beta NaN or NaN + NaN*I);
# zeta's (Infinity), log_gamma's (NaN + NaN*I) and hurwitz_zeta's (+infinity)
# are the same both ways there
_KIND_POLES = ("gamma", "beta")


def _is_pole(name, a):
    """Whether the arguments a are a pole of name: _special's PoleError there
    is the function's own, not one met inside a transformation (zeta's
    reflection through zeta(1 - s) at a tiny s, say)."""
    x = a[-1]
    if name in ("gamma", "log_gamma") or name == "psi" and len(a) == 1:
        return _is_npi(x)
    if name == "beta":
        return _is_npi(a[0]) or _is_npi(a[1])
    if name in ("zeta", "hurwitz_zeta"):
        return a[0] == 1
    if name in ("exp_integral_e1", "Ei"):
        return x == 0
    if name in ("polylog", "elliptic_kc"):
        return x == 1
    return False


def _pole_value(name, a, cx):
    """What Sage gives at a pole of name (arguments a, cx: whether each was
    given as a complex number, None when that is unknown: through the
    engine), or _Keep."""
    if not _is_pole(name, a):
        raise _sf.NotCovered("%s%r: _special met a pole of an intermediate step; this point is not available in sagebrush yet" % (name, tuple(a)))
    x = a[-1]
    inf, nan = float("inf"), float("nan")
    if cx is None:
        if name in _KIND_POLES:
            raise _AmbiguousPole("%s(%s) is a pole where Sage's value depends on whether the argument is real or complex, which this expression no longer tells; evaluate %s at a RealNumber or ComplexNumber" % (name, ", ".join(map(repr, a)), name))
        # through an expression Sage gives these as for complex arguments
        cx = [name in ("zeta", "log_gamma")] * len(a)
    if name == "gamma":
        if cx[-1]:
            return _UnsignedInfinity
        return _m.copysign(inf, x) if x == 0 else nan
    if name == "zeta" and cx[0]:
        return _UnsignedInfinity
    if name == "beta":
        return complex(nan, nan) if any(cx) else nan
    if name == "psi" and len(a) == 1:
        return nan
    if name == "log_gamma":
        return inf if x == 0 and not cx[-1] else complex(nan, nan)
    if name in ("zeta", "hurwitz_zeta", "exp_integral_e1", "elliptic_kc"):
        return inf
    if name == "Ei":
        return -inf
    if name == "polylog":
        return complex(nan, nan)
    raise _Keep


def _special_value(name, a, kinds=True):
    """name(*a) at Python floats or complexes as Sage evaluates it: a float
    or complex (Sage's NaN or infinity at a pole); _Keep where Sage keeps
    the call; NotImplementedError (_special.NotCovered) where Sage has a
    value that Sagebrush does not compute.  kinds=False: the arguments come
    from the engine, which does not tell -1.0 + 0.0*I from -1.0, so a pole
    whose value depends on that raises _AmbiguousPole."""
    cx = [isinstance(t, complex) for t in a] if kinds else None
    a = [t.real if isinstance(t, complex) and t.imag == 0 else t for t in a]
    try:
        v = _special_raw(name, a)
        if name in ("gamma", "erf", "erfc", "erfi") and (any(cx) if cx is not None else isinstance(a[0], complex)):
            # (CC's own range is wider than the doubles: a value past it was
            # an infinity, a zero or a subnormal, given as if it were the answer)
            m = abs(v)
            if _m.isinf(m) and _cmath.isfinite(a[0]) or name in ("gamma", "erfc") and m < _NORMAL_MIN:
                raise _sf.NotCovered("%s(%s): the value in CC, past the double range, is not available in sagebrush yet" % (name, a[0]))
        return v
    except _sf.PoleError:
        return _pole_value(name, a, cx)
    except _sf.NotCovered:
        raise
    except (ValueError, TypeError, OverflowError):
        raise _Keep


def _sp(name, *args):
    """name(*args) for compiled expressions (fast_callable, plots): a float
    or complex, NaN where there is no value."""
    try:
        v = _special_value(name, [complex(t) if isinstance(t, complex) else float(t) for t in args])
    except (_Keep, NotImplementedError):
        return float("nan")
    return float("inf") if v is _UnsignedInfinity else v


def _gamma(x):
    return _sp("gamma", x)


def _num_pair(s):
    """(re, im) of a numeric serialized expression, from the engine."""
    re, im = _call("n", s)
    return float(re), float(im)


def _py_val(re, im):
    return complex(re, im) if im != 0 else re


def _encode_value(v):
    if v is _UnsignedInfinity:
        return "cu"
    if isinstance(v, complex):
        return _call("complex", repr(v.real), repr(v.imag))[0]
    return _call("float", repr(float(v)))[0]


def _check_special_range(name, args, vals, v):
    """Refuse v = name(*vals), a special function's double value at engine
    numbers args of RR or CC, where Sage's value is past the doubles: an
    overflowed infinity or an underflowed 0 is not it (#1949).  RDF's and
    CDF's values are doubles in Sage too.

    EXAMPLES::

        sage: gamma(SR(RR(200)))  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: gamma(200.000000000000): the value in RR, past the double range, is not available in sagebrush yet
        sage: x = var('x')
        sage: erfc(x).subs(x=30.0)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: erfc(30.0000000000000): the value in RR, past the double range, is not available in sagebrush yet
        sage: log_gamma(SR(1.0)), zeta(SR(-2.0)), erfc(SR(2.0)), polylog(-2, -1.0)
        (0.000000000000000, 0.000000000000000, 0.00467773498104727, 0.000000000000000)
    """
    if not isinstance(v, (float, complex)) or any(t[:1] in ("d", "h") for t in args):
        return
    if isinstance(v, complex):
        size = max(abs(v.real), abs(v.imag))
        if v != v or _NORMAL_MIN < size < _INF:
            return
    else:
        size = v
    if not _rr_special_exact(name, size, vals):
        raise NotImplementedError("%s(%s): the value in %s, past the double range, is not available in sagebrush yet"
                                  % (name, ", ".join(_call("str", t)[0] for t in args),
                                     "CC" if any(isinstance(t, complex) for t in vals) else "RR"))


def _complete_special(s):
    """s with each call of a special function at float arguments that Sage
    evaluates at once (gamma(2.5), zeta(2.5 + 1.0*I)) replaced by its value,
    repeatedly, so a call whose argument became a float that way is
    evaluated too (psi(gamma(2.5)))."""
    for _ in range(64):
        rules = []
        for c in _call("special_calls", s, "float"):
            op = _call("operator", c)
            name, args = op[0][4:], op[1:]
            vals = [_py_val(*_num_pair(t)) for t in args]
            try:
                v = _special_value(name, vals, kinds=False)
            except _AmbiguousPole:
                raise
            except (_Keep, NotImplementedError):
                continue
            _check_special_range(name, args, vals, v)
            rules += [c, _encode_value(v)]
        if not rules:
            break
        s = _call("subs", s, *rules)[0]
    return s


_TRIVIAL_ZERO = _re.compile(r"F4:zeta1\{n-\d*[02468]/1;\}")


def _trivial_zeros(s):
    """s with zeta's trivial zeros, zeta(-2), zeta(-4), ..., put in: the engine
    leaves those beyond |s| = 600."""
    calls = set(_TRIVIAL_ZERO.findall(s))
    while calls:
        s = _call("subs", s, *(t for c in calls for t in (c, "n0/1;")))[0]
        calls = set(_TRIVIAL_ZERO.findall(s)) - calls
    return s


def _bare(s):
    """The Expression of the serialization s as it is (no call completed:
    for reading the operator of a call _complete_mp evaluates)."""
    e = Expression.__new__(Expression)
    e._s, e._repr, e._fast, e._h = s, None, None, None
    return e


def _complete_mp(s):
    """s with each call and power of numbers with a real of RealField(p)
    among them (sin(a), sqrt(a), 2^a, e^a) replaced by its value, as Sage's
    symbolic ring computes it at once; innermost first, until none is left
    (each round takes one level of nesting)."""
    import _sage_real
    while True:
        calls = _call("mp_calls", s)
        if not calls:
            return s
        rules = []
        for c in calls:
            rules += [c, _mp_call_value(c, _sage_real)]
        t = _call("subs", s, *rules)[0]
        if t == s:
            raise NotImplementedError("the value of %s is not available in sagebrush yet" % _call("str", calls[0])[0])
        s = t


def _mp_call_value(c, sr):
    """The serialization of the value Sage gives a call or power c of numbers
    with a real of RealField(p) or a number of ComplexField(p) among them,
    or NotImplementedError."""
    op = _call("operator", c)
    args = [t for t in op[1:] if t != "ce"]
    tags = [_call("operator", t)[0] for t in args]
    name = op[0][4:] if op[0].startswith("fun:") else "a power"
    if len(args) == 1 and name in _MP_AT_ZERO and tags[0] in ("mp", "mpc"):
        z = _py_number(args[0])
        parts = (z,) if tags[0] == "mp" else (z.real(), z.imag())
        if all(t._special is None and not t._m for t in parts):
            # (a zero of RealField(p) or ComplexField(p): Sage's symbolic
            # identities at 0, exact, unsigned infinity for a pole, and log's
            # complex NaN)
            v = _MP_AT_ZERO[name]
            return v if v is not None else _mpc_s(sr.ComplexField(z.prec())(float("nan"), float("nan")))
        if name in ("arctanh", "arccosh") and (any(t._special for t in parts) and not (name == "arctanh" and parts[0] == 0)
                                               or name == "arctanh" and abs(parts[0]) == 1 and not any(parts[1:])):
            # (an infinity, and arctanh's poles: undefined, as in Sage)
            return _mpc_s(sr.ComplexField(z.prec())(float("nan"), float("nan")))
    if "mpc" in tags or ("complex" in tags and "float" not in tags):
        return _mpc_call_value(op, args, tags, name, sr)
    if "float" in tags or "complex" in tags:
        raise NotImplementedError("%s of a real number of RealField(p) with a double or a complex number "
                                  "in a symbolic expression is not available in sagebrush yet" % name)
    vals = [_py_number(t) for t in args]
    mps = [v for v, g in zip(vals, tags) if g == "mp"]
    # (a power is computed in the base's field, or the exponent's for a rational
    # base or e; anything else in the coarsest one's)
    prec = vals[0].prec() if op[0] == "pow" and op[1] != "ce" and tags[0] == "mp" else min(v.prec() for v in mps)
    unavailable = NotImplementedError("%s of a real number of RealField(%d) in a symbolic expression is not "
                                      "available in sagebrush yet" % (name, prec))
    if name == "arg" and len(vals) == 1 and mps and vals[0]._special in ("+inf", "-inf"):
        # (Sage's symbolic arg of a RealField(p) infinity: the exact 0 at +oo, pi in the field at -oo)
        return "n0/1;" if vals[0]._special == "+inf" else _mp_s(vals[0].parent().pi())
    if any(v._special in ("+inf", "-inf") for v in mps):
        # (Sage's values at an infinity are its symbolic ones, +Infinity,
        # NaN + NaN*I, or errors)
        raise unavailable
    try:
        if op[0] == "pow":
            # (as Sage: in the base's field, the exponent at its own
            # precision, b^y = b**y; a rational base takes the exponent's
            # field, e^y is y.exp(); a zero exponent of such a real is the
            # exact 1, as Sage's 2^0.0 and e^0.0)
            if tags[-1] == "mp" and vals[-1] == 0:
                return "n1/1;"
            if op[1] == "ce":
                v = vals[0].exp()
            elif tags[0] == "mp":
                b, y = vals
                v = b ** (y if tags[1] == "mp" else b.parent()(y))
            else:
                b, y = vals
                v = y.parent()(b) ** y
        elif name in _MP_EXACT and len(args) == 1:
            # (Sage's exact values: sgn, floor, ceil and heaviside are integers,
            # arg is 0 or pi in the field, factorial is gamma(x + 1) there)
            x = vals[0]
            if name == "arg" and x._special is not None:
                # (Sage's symbolic arg of a RealField(p) special: arg(-oo) pi in the field, arg(+oo) the exact 0)
                if x._special == "nan":
                    # (its NaN, as before: an unevaluated arg(NaN) would cancel against arg(NaN + 1), which the
                    # engine folds to the same term; Sage's printed arg(NaN) is a known difference, #18399)
                    return _mp_s(x)
                return _mp_s(x.parent().pi()) if x._special == "-inf" else "n0/1;"
            if x._special is not None or (name == "heaviside" and x == 0):
                raise unavailable
            return _MP_EXACT[name](x, x.parent())
        elif name in _MP_HYPERBOLIC and len(args) == 1:
            # (Sage's symbolic ring computes these from e = e^x and f = e^-x in
            # the field, each operation rounded once: tanh(x) is (e - f)/(e + f),
            # coth(x) 1/tanh(x); sinh and tanh are the exact 0 when e - f is 0)
            x = vals[0]
            e, f = x.exp(), (-x).exp()
            v = _MP_HYPERBOLIC[name](e, f)
            if v is None:
                return "n0/1;"
        elif name in _MP_SYMBOLIC and len(args) == 1:
            # (Sage's symbolic ring evaluates these through their identities:
            # cot(x) is 1/tan(x), a correctly rounded reciprocal)
            return _MP_SYMBOLIC[name](Expression(args[0]))._s
        elif name == "log" and len(args) == 1 and vals[0]._special is None and vals[0] < 0:
            # (a negative real's logarithm: Sage's symbolic ring evaluates it
            # as a complex one, each part correctly rounded: log|x| + pi*I)
            x = vals[0]
            return _mpc_s(sr.ComplexField(prec)(x).log())
        elif name == "log_gamma" and vals[0]._special is None and vals[0] < 0:
            # (the principal branch, complex; NaN + NaN*I at a pole)
            return _mpc_s(vals[0].log_gamma())
        elif name in ("arctanh", "arccosh") and len(args) == 1 and vals[0]._special is None and (
                abs(vals[0]) > 1 if name == "arctanh" else vals[0] < 1):
            # (off the real domain: the complex field's value, as Sage)
            return _mpc_s(getattr(sr.ComplexField(prec)(vals[0]), name)())
        else:
            R = sr.RealField(prec)
            v = sr._ev(c, R, prec)
    except (TypeError, ValueError, ArithmeticError):
        raise unavailable
    real_power = op[0] == "pow" and op[1] != "ce" and tags[0] == "mp"
    if real_power and isinstance(v, sr.ComplexNumberMP):
        # (a negative real to a real power that is no integer: Sage's complex
        # power, exp(log(x) y) in ComplexField(p), RealNumber.__pow__'s)
        if any(t._special for t in (v.real(), v.imag())):
            raise NotImplementedError("%s of a real number of RealField(%d) with an infinite or undefined complex value "
                                      "in a symbolic expression is not available in sagebrush yet" % (name, prec))
        return _mpc_s(v)
    if not isinstance(v, sr.RealNumberMP) or (v._special in ("+inf", "-inf") and not real_power) or (
            v._special == "nan" and all(m._special is None for m in mps)) or (
            # (a function's value underflowing to 0: Sage's is RR's 0, exp(-2^70);
            # log's and arccosh's 0 is that of 1, exactly)
            not real_power and name != "log" and not (name == "arccosh" and vals[0] == 1) and v == 0 and v._special is None and all(m != 0 for m in mps)):
        # (an infinity of a function, a pole, or NaN of finite numbers: Sage's
        # value is off the real line or symbolic, arcsin(RealField(100)(2)) in
        # ComplexField(100), log(RealField(100)(0)) NaN + NaN*I, exp of a huge
        # number +Infinity; a power of such a real overflows to its field's
        # +infinity, as RealNumber's)
        raise NotImplementedError("%s of a real number of RealField(%d) with a complex, infinite, undefined "
                                  "or underflowing value in a symbolic expression is not available in sagebrush yet" % (name, prec))
    return _mp_s(v)


def _mpc_arg(t, tag, C):
    """The argument serialized t (of tag `tag`) as an element of C."""
    if tag == "complex":
        r = _call("number", t)
        re, im = (_Fraction(*map(int, x.split("/"))) for x in r[1:3])
        return C(C._R(re), C._R(im))
    v = _py_number(t)
    if tag == "mpc":
        R = C._R
        return type(v)(C, R(v.real()), R(v.imag()))
    return C(v)


def _mpc_call_value(op, args, tags, name, sr):
    """The serialization of the value Sage's symbolic ring gives a call or
    power of numbers with a number of ComplexField(p) among them (or a real
    of RealField(p) with an exact complex one), or NotImplementedError.
    Sage's rules (pynac's numeric functions):
    - a function is ComplexField(p)'s method, each part rounded once;
    - a power b^y (sqrt is y = 1/2) is the coarser field's; e^y is exp(y)."""
    precs = []
    for t, g in zip(args, tags):
        if g in ("mp", "mpc"):
            precs.append(_py_number(t).prec())
    prec = min(precs)
    unavailable = NotImplementedError("%s of a complex number of ComplexField(%d) in a symbolic expression is not "
                                      "available in sagebrush yet" % (name, prec))
    C = sr.ComplexField(prec)
    vals = [_mpc_arg(t, g, C) if g in ("mp", "mpc", "complex") else _py_number(t) for t, g in zip(args, tags)]
    if any(v is None for v in vals):
        raise unavailable
    zs = [v for v in vals if isinstance(v, sr.ComplexNumberMP)]
    if any(x._special for z in zs for x in (z.real(), z.imag())):
        # (Sage's values at an infinite or undefined part are its symbolic or
        # complex NaN ones)
        raise unavailable
    try:
        if op[0] == "pow":
            if op[1] == "ce":
                if not vals[0]:
                    # (e^0, the exact 1, as Sage's exp at a numeric zero)
                    return "n1/1;"
                v = vals[0].exp()
            else:
                # (each in its own field: the base's logarithm there, then the
                # product and exp in the coarser one, as ComplexNumber.__pow__;
                # a real base meets the exponent first, RealNumber's, and a
                # rational one takes the exponent's field)
                if "complex" in tags:
                    raise unavailable
                b, y = (_py_number(t) for t in args)
                if isinstance(y, sr.ComplexNumberMP) and not y:
                    # (a zero exponent: the exact 1, as Sage's z^0)
                    return "n1/1;"
                if tags[0] not in ("mp", "mpc"):
                    b = y.parent()(b)
                v = b ** y
        elif len(vals) != 1:
            raise unavailable
        else:
            z = vals[0]
            if name == "log":
                if not z:
                    raise unavailable
                if z._im == 0:
                    z = C(z.real())  # (an imaginary part -0 counts as 0 in Sage's symbolic ring)
            if name == "arg" and z._im == 0 and z._re > 0:
                # (a positive real in ComplexField(p): Sage's symbolic arg is the exact 0)
                return "n0/1;"
            if name in _MPC_METHODS:
                v = getattr(z, name)()
            elif name == "sqrt":
                v = z ** _Fraction(1, 2)
            else:
                raise unavailable
    except (TypeError, ValueError, ArithmeticError):
        raise unavailable
    if isinstance(v, sr.RealNumberMP):
        if v._special:
            raise unavailable
        return _mp_s(v)
    if not isinstance(v, sr.ComplexNumberMP) or v.real()._special or v.imag()._special:
        # (an infinite or undefined value of finite numbers: a pole, an
        # overflow; Sage's are its symbolic or complex NaN ones)
        raise NotImplementedError("%s of a complex number of ComplexField(%d) with an infinite or undefined value in a "
                                  "symbolic expression is not available in sagebrush yet" % (name, prec))
    return _mpc_s(v)


# Sage's symbolic values of these functions at a numeric zero, even an
# inexact one (sin(SR(RealField(100)(0))) is the exact 0); None: log's
# NaN + NaN*I in the zero's complex field
_MP_AT_ZERO = {"exp": "n1/1;", "sin": "n0/1;", "cos": "n1/1;", "tan": "n0/1;", "sinh": "n0/1;", "cosh": "n1/1;",
               "tanh": "n0/1;", "sech": "n1/1;", "sec": "n1/1;", "cot": "cu", "csc": "cu", "coth": "cu", "csch": "cu",
               "arcsinh": "n0/1;", "arctanh": "n0/1;", "arccosh": "M2{z0/1;1/2;}{cp}", "log": None}


_MPC_METHODS = frozenset(("exp", "log", "abs", "arg", "sin", "cos", "tan", "cot", "sec", "csc", "sinh", "cosh", "tanh",
                          "coth", "sech", "csch", "arctanh", "arccosh"))


def _mp_fun(name, V):
    return Expression(_call("fun", name, V._s)[0])


_MP_EXACT = {
    "sgn": lambda x, R: _rat_s((x > 0) - (x < 0)),
    "floor": lambda x, R: _rat_s(int(x.floor())),
    "ceil": lambda x, R: _rat_s(int(x.ceil())),
    "heaviside": lambda x, R: _rat_s(1 if x > 0 else 0),
    # (Sage's symbolic arg in RealField(p): the exact 0 for a positive x, pi for a negative sign, -0.0 included, and
    # a +0 zero in the field)
    "arg": lambda x, R: "n0/1;" if x > 0 else _mp_s(R.pi() if x._signbit() else R(0)),
    "factorial": lambda x, R: _mp_s((x + 1).gamma()),
}

def _mp_ratio(d, s):
    """d / s, or None for the exact 0 (d is 0: Sage's sinh and tanh of a
    number whose e^x and e^-x are equal in the field)."""
    return None if d == 0 else d / s


_MP_HYPERBOLIC = {
    "sinh": lambda e, f: _mp_ratio(e - f, 2),
    "cosh": lambda e, f: (e + f) / 2,
    "tanh": lambda e, f: _mp_ratio(e - f, e + f),
    "coth": lambda e, f: 1 / ((e - f) / (e + f)),
    "sech": lambda e, f: 1 / ((e + f) / 2),
    "csch": lambda e, f: 1 / ((e - f) / 2),
}

_MP_SYMBOLIC = {
    "cot": lambda V: 1 / _mp_fun("tan", V),
    "sec": lambda V: 1 / _mp_fun("cos", V),
    "csc": lambda V: 1 / _mp_fun("sin", V),
    "arccot": lambda V: _mp_fun("arctan", 1 / V),
}


def _by_a_pole(s, x):
    """gamma or zeta (the call s) of an exact constant with the approximate value x next to a pole, where x keeps few
    bits of the distance or none (gamma(-1 + 1/10^20)): proved to 53 bits, as a float or complex; else None."""
    z = complex(x)
    if abs(z.imag) > 1e-2 or not abs(z.real) < 1e6 or abs(z.real - round(z.real)) > 1e-2 or (round(z.real) != 1 if ":zeta" in s else round(z.real) > 0):
        return None
    from _sage_expr_const import proved
    try:
        v = proved(Expression(s), 53)
    except NotImplementedError:
        return None
    return None if v is None else complex(v) if hasattr(v, "_im") else float(v)


def _lower_special(s):
    """s with every special-function call without symbols replaced by its
    numerical value (for n(): the engine's own numerics stop at them)."""
    if not _SPECIAL_RE.search(s):
        return s
    rules = []
    for c in _call("special_calls", s, "const"):
        op = _call("operator", c)
        name, args = op[0][4:], op[1:]
        vals = [_py_val(*_num_pair(_lower_special(t))) for t in args]
        try:
            v = _by_a_pole(c, vals[0]) if name in ("gamma", "zeta") and len(args) == 1 else None
            v = _special_value(name, vals, kinds=False) if v is None else v
        except _Keep:
            raise ValueError("cannot evaluate %s numerically" % _call("str", c)[0])
        rules += [c, _encode_value(v)]
    return _call("subs", s, *rules)[0] if rules else s


class _Math:
    pass


_M = _Math()
for _k in dir(_m):
    if not _k.startswith("_"):
        setattr(_M, _k, getattr(_m, _k))


def _sgn(v):
    return (v > 0) - (v < 0)


def _undefined(name):
    raise ValueError("cannot evaluate %s numerically" % name)


def _complex_ipow(z, n):
    # Positive integer powers. Starting the product at 1+0i would lose a
    # negative imaginary zero on the real axis, e.g. (-1+0i) squared.
    if n == 2:
        return z * z
    result = z
    for bit in bin(n)[3:]:
        result *= result
        if bit == "1":
            result *= z
    return result


def _complex_arithmetic(src):
    # In complex plots each real summand contributes +0i. Mixed Python
    # arithmetic instead preserves the other summand's imaginary sign.
    # Negation, unlike multiplication by a complex coefficient, flips both
    # signs. These distinctions select the branch of arg, sqrt and log.
    import ast

    class ComplexOps(ast.NodeTransformer):
        def visit_BinOp(self, node):
            mul = isinstance(node.op, ast.Mult)
            if mul and isinstance(node.left, ast.BinOp) and isinstance(node.left.op, ast.Mult):
                # A coefficient of a longer product is a complex factor.
                node.left.factor = True
            self.generic_visit(node)
            a, b = node.left, node.right
            if isinstance(node.op, ast.Pow) and isinstance(b, ast.Constant) and b.value > 0 and b.value.is_integer():
                return ast.Call(ast.Name("_ipow", ast.Load()), [a, ast.Constant(int(b.value))], [])
            if mul and not getattr(node, "factor", False) and isinstance(a, ast.UnaryOp):
                if isinstance(a.op, ast.USub) and isinstance(a.operand, ast.Constant) and a.operand.value == 1:
                    return ast.UnaryOp(ast.USub(), b)
            if mul or isinstance(node.op, ast.Add):
                for side in ("left", "right"):
                    term = getattr(node, side)
                    if isinstance(term, (ast.Constant, ast.UnaryOp, ast.Attribute)):
                        setattr(node, side, ast.Call(ast.Name("complex", ast.Load()), [term], []))
            return node

    return ast.unparse(ComplexOps().visit(ast.parse(src, mode="eval")))


_FAST_GLOBALS = {"_m": _M, "_gamma": _gamma, "_sp": _sp, "_sgn": _sgn, "_undefined": _undefined,
                 "__builtins__": {"abs": abs, "complex": complex, "float": float}}


# ------------------------------------------------------------------ constructors

_LATEX_NAMES = {}   # symbol name -> LaTeX (var('th', latex_name=r'\theta'))


def _set_latex_names(names, kw):
    """Record var's latex_name; with n=, each variable's has its own index, as Sage's."""
    l = str(kw["latex_name"])
    for k, n in enumerate(names):
        # (in braces, as Sage writes it: one group for an exponent after it)
        _LATEX_NAMES[n] = "{%s}" % l if kw.get("n") is None else "{%s}_{%d}" % (l, k)


_LATEX_SYM = {}     # symbol name -> its LaTeX without a latex_name


# ---------------------------------------------------------------- assumptions

_ASSUMPTIONS = []   # relations (x > 0) and _Feature(n, 'integer')


class _Feature:
    """An assumption 'n is integer' made by assume(n, 'integer')."""

    def __init__(self, v, kind):
        self._v, self._kind = v, kind

    def __repr__(self):
        return "%s is %s" % (self._v, self._kind)

    def __eq__(self, o):
        return isinstance(o, _Feature) and str(o._v) == str(self._v) and o._kind == self._kind

    def __hash__(self):
        return hash((str(self._v), self._kind))


# ---- what the assumptions imply (bool() of a relation, assume()'s consistency)
#
# An interval (lo, lo_open, hi, hi_open), the bounds exact Fractions or
# +-inf; an open end is excluded.  The assumptions bound each variable they
# fix in one variable (a*v + b op c, a feature: positive, negative, integer),
# and an expression's interval follows by interval arithmetic; a relation in
# several variables (x > y) decides a difference that is a constant multiple
# of it, or it plus a constant.  Anything else is undecided (None), and bool()
# keeps its answer: a variable with no assumption may be complex, so nothing
# is concluded from it.

_INF = float("inf")
_FLIP = {"<": ">", "<=": ">=", ">": "<", ">=": "<=", "==": "==", "!=": "!="}
_NEGATE = {"<": ">=", "<=": ">", ">": "<=", ">=": "<", "==": "!=", "!=": "=="}


def _iv_of_kind(kind):
    """The interval of d when d kind 0 holds."""
    return {">": (0, True, _INF, True), ">=": (0, False, _INF, True), "<": (-_INF, True, 0, True),
            "<=": (-_INF, True, 0, False), "==": (0, False, 0, False)}.get(kind)


def _iv_meet(a, b):
    lo, lo_o = max((a[0], a[1]), (b[0], b[1]), key=lambda t: (t[0], t[1]))
    hi, hi_o = min((a[2], not a[3]), (b[2], not b[3]), key=lambda t: (t[0], t[1]))
    return (lo, lo_o, hi, not hi_o)


def _iv_empty(i):
    lo, lo_o, hi, hi_o = i
    return lo > hi or (lo == hi and (lo_o or hi_o))


def _iv_add(a, b):
    return (a[0] + b[0], a[1] or b[1], a[2] + b[2], a[3] or b[3])


def _iv_mulend(p, po, q, qo):
    if p == 0 and not po or q == 0 and not qo:
        return 0, False
    if p in (_INF, -_INF) or q in (_INF, -_INF):
        if p == 0 or q == 0:
            return 0, True
        return (_INF if (p > 0) == (q > 0) else -_INF), True
    # (attained only where both ends are: a closed 0 was taken above)
    return p * q, po or qo


def _iv_mul(a, b):
    ends = [_iv_mulend(a[i], a[i + 1], b[j], b[j + 1]) for i in (0, 2) for j in (0, 2)]
    lo = min(ends, key=lambda t: (t[0], t[1]))
    hi = max(ends, key=lambda t: (t[0], not t[1]))
    return (lo[0], lo[1], hi[0], hi[1])


def _iv_pow(a, n):
    """a^n, n a positive integer."""
    lo, lo_o, hi, hi_o = a
    if n % 2 == 1 or lo > 0 or lo == 0:
        f = lambda v: v ** n if v not in (_INF, -_INF) else (v if n % 2 else _INF)
        if n % 2 == 1 or lo >= 0:
            return (f(lo), lo_o, f(hi), hi_o)
    if hi < 0 or hi == 0:
        f = lambda v: v ** n if v not in (_INF, -_INF) else _INF
        return (f(hi), hi_o, f(lo), lo_o)
    # (0 inside: the smallest value is 0, attained)
    up = max((abs(lo), lo_o), (abs(hi), hi_o), key=lambda t: (t[0], not t[1]))
    return (0, False, up[0] ** n if up[0] != _INF else _INF, up[1])


def _iv_abs(a):
    """The sizes of the numbers of a."""
    lo, lo_o, hi, hi_o = a
    if lo >= 0:
        return a
    if hi <= 0:
        return (-hi, hi_o, -lo, lo_o)
    up = max((-lo, not lo_o), (hi, not hi_o))
    return (0, False, up[0], not up[1])


def _iv_reciprocal(a):
    """1/a for the numbers of a other than 0, None if they lie on both sides of 0."""
    lo, lo_o, hi, hi_o = a
    if lo < 0 < hi:
        return None
    if hi <= 0 and lo < 0:
        w = _iv_reciprocal((-hi, hi_o, -lo, lo_o))
        return (-w[2], w[3], -w[0], w[1])
    if hi == 0:
        return None   # (only 0)
    low = (0, True) if hi == _INF else (1 / _Fraction(hi), hi_o)
    return low + ((_INF, True) if lo == 0 else (1 / _Fraction(lo), lo_o))


def _size_bound(r):
    """(u, kind, c) when the relation r says abs(u) kind c with a constant c (3*abs(x) - 6 < 0 is (x, "<", 2)), else
    None."""
    if not isinstance(r, Expression) or "F3:abs" not in r._s or r._s[:1] != "R":
        return None
    op = r._op()
    kind, d = _relop(op[0][4:]), (Expression(op[1]) - Expression(op[2])).expand()
    for t in d.operands() if d._op()[0] == "add" else [d]:
        for f in t.operands() if t._op()[0] == "mul" else [t]:
            if f._op()[0] != "fun:abs":
                continue
            w = Expression(_sym_s("_size"))
            g = d.subs({f: w})
            a = g.diff(w)
            c = -g.subs({w: 0}) / a if not a.variables() and not a.is_trivial_zero() else None
            if c is None or c.variables():
                return None
            sign = _const_sign(a)
            return None if not sign else (Expression(f._op()[1]), kind if sign > 0 else _FLIP[kind], c)
    return None


_KEPT = [[], {}]


def _kept(name, make):
    """make(), worked out once for the present assumptions."""
    if len(_KEPT[0]) != len(_ASSUMPTIONS) or any(a is not b for a, b in zip(_KEPT[0], _ASSUMPTIONS)):
        _KEPT[:] = [list(_ASSUMPTIONS), {}]
    known = _KEPT[1]
    if name not in known:
        known[name] = make()
    return known[name]


def _facts():
    """The assumptions, and what those about abs(u) say of u: abs(u) < c is u < c and u > -c, and abs(u) > c is u > c
    where u is known to be positive.  They bound u where it is real, and don't tell that it is: _implied_bounds.  A u
    with a variable assumed imaginary or complex has none."""
    if not any(isinstance(r, Expression) and "F3:abs" in r._s for r in _ASSUMPTIONS):
        return _ASSUMPTIONS
    return _kept("facts", _facts_of_sizes)


def _facts_of_sizes():
    out, boxes = list(_ASSUMPTIONS), None
    for r in _ASSUMPTIONS:
        t = _size_bound(r)
        if t is None:
            continue
        u, kind, c = t
        if any(_features(n_) & {"imaginary", "complex"} for n_ in u._names()):
            continue
        if kind in ("<", "<=", "=="):
            kind = "<=" if kind == "==" else kind
            out += [_one("rel", kind, u._s, c._s), _one("rel", _FLIP[kind], u._s, (-c)._s)]
        elif kind in (">", ">="):
            boxes = _var_boxes(_ASSUMPTIONS) if boxes is None else boxes
            i = _interval(u, boxes)
            if i is not None and i[0] >= 0:
                out.append(_one("rel", kind, u._s, c._s))
            elif i is not None and i[2] <= 0:
                out.append(_one("rel", _FLIP[kind], u._s, (-c)._s))
    return out


def _var_boxes(facts=None):
    """_boxes_of the assumptions with what follows from those about abs(u), or of the assumptions alone."""
    return dict(_kept(facts is None, lambda: _boxes_of(_facts() if facts is None else facts)))


def _boxes_of(facts):
    """{variable name: interval} from the assumptions in one variable and
    the features (integrality isn't used, as Sage's backend doesn't: assume(n,
    'integer'), assume(n > 1/2) leave n >= 1 undecided in Sage); the bounds of
    an assumed abs(u) stand under "|" and the text of u."""
    boxes = {}
    for r in facts:
        if isinstance(r, _Feature):
            v = str(r._v)
            i = {"positive": (0, True, _INF, True), "negative": (-_INF, True, 0, True)}.get(r._kind)
            if r._kind in ("real", "integer", "rational", "even", "odd", "positive", "negative"):
                boxes[v] = _iv_meet(boxes.get(v, (-_INF, True, _INF, True)), i or (-_INF, True, _INF, True))
            continue
        if not isinstance(r, Expression):
            continue
        op = r._op()
        if not op[0].startswith("rel:"):
            continue
        kind = _relop(op[0][4:])
        if kind == "!=":
            continue
        t = _size_bound(r)
        if t is not None:
            c = _py_number(t[2]._s)
            if isinstance(c, (int, _Fraction)):
                key, i = "|" + t[0]._s, _iv_of_kind(t[1])
                boxes[key] = _iv_meet(boxes.get(key, (0, False, _INF, True)), (i[0] + c, i[1], i[2] + c, i[3]))
            continue
        d = (Expression(op[1]) - Expression(op[2])).expand()
        names = d._names()
        if len(names) != 1:
            continue
        v = Expression(_sym_s(names[0]))
        a = _py_number(d.diff(v)._s)
        b = _py_number(d.subs({v: 0})._s)
        if not isinstance(a, (int, _Fraction)) or not isinstance(b, (int, _Fraction)) or a == 0:
            continue
        # a*v + b kind 0: v kind' -b/a
        k = kind if a > 0 else _FLIP[kind]
        c = _Fraction(-b) / a
        i = _iv_of_kind(k)
        boxes[names[0]] = _iv_meet(boxes.get(names[0], (-_INF, True, _INF, True)), (i[0] + c, i[1], i[2] + c, i[3]))
    return boxes


def _names_outside_parts(e):
    """The variables of e outside abs(...), real_part(...) and imag_part(...), which are real whatever is in them."""
    op = e._op()
    if op[0] in ("fun:abs", "fun:real_part", "fun:imag_part"):
        return set()
    if op[0] == "symbol":
        return set(e._names())
    return set().union(*[_names_outside_parts(Expression(s)) for s in op[1:]])


def _interval(e, boxes, depth=0):
    """e's interval over the boxes, or None.  boxes[""] are the variables that nothing is assumed of: x^2 >= 0 counts
    them as real, as Sage does, but no bound of a function or of a reciprocal is taken from them."""
    if depth > 64:
        return None

    def known(t):
        free = boxes.get("")
        return not free or not free.intersection(t._names()) or not free.intersection(_names_outside_parts(t))

    op = e._op()
    k = op[0]
    if k == "rational":
        q = _py_number(e._s)
        if isinstance(q, (int, _Fraction)):
            q = _Fraction(q)
            return (q, False, q, False)
        return None
    if k == "symbol":
        return boxes.get(str(e))
    if k == "add" or k == "mul":
        acc = None
        for c in op[1:]:
            i = _interval(Expression(c), boxes, depth + 1)
            if i is None:
                return None
            acc = i if acc is None else (_iv_add(acc, i) if k == "add" else _iv_mul(acc, i))
        return acc
    if k == "pow":
        b = Expression(op[1])
        if not b.variables() and _const_sign(b) == 1:
            # (a positive constant to a real power: e^x > 0)
            return None if _interval(Expression(op[2]), boxes, depth + 1) is None else (0, True, _INF, True)
        n = _py_number(op[2])
        if isinstance(n, int) and n != 0:
            i = _interval(b, boxes, depth + 1)
            if i is None or n > 0:
                return None if i is None else _iv_pow(i, n)
            # (where 1/b^k has a value; an even power of a real number is positive on both sides of 0)
            if not known(b):
                return None
            w = _iv_reciprocal(_iv_pow(i, -n))
            return w if w is not None or n % 2 else (0, True, _INF, True)
        if isinstance(n, (int, _Fraction)):
            # (another exponent: only the sign, from a positive base)
            i = _interval(Expression(op[1]), boxes, depth + 1)
            if i is not None and (i[0] > 0 or i[0] == 0 and i[1]):
                return (0, True, _INF, True)
        return None
    if k == "fun:exp":
        i = _interval(Expression(op[1]), boxes, depth + 1)
        return None if i is None else (0, True, _INF, True)
    if k in ("fun:abs", "fun:log", "fun:sin", "fun:cos", "fun:cosh", "fun:tanh") and len(op) == 2:
        u = Expression(op[1])
        i = _interval(u, boxes, depth + 1) if known(u) else None
        size = boxes.get("|" + op[1]) if k == "fun:abs" else None
        if size is not None:
            return size if i is None else _iv_meet(_iv_abs(i), size)
        if i is None:
            return (0, False, _INF, True) if k == "fun:abs" else None
        if k == "fun:log":
            # (real for a positive number only, and above or below 0 as that is above or below 1)
            if i[0] >= 1:
                return (0, i[0] > 1 or i[1], _INF, True)
            return (-_INF, True, 0, i[2] < 1 or i[3]) if i[2] <= 1 and (i[0] > 0 or i[0] == 0 and i[1]) else None
        return {"fun:abs": _iv_abs(i), "fun:cosh": (1, False, _INF, True), "fun:tanh": (-1, True, 1, True)}.get(k, (-1, False, 1, False))
    return None


def _iv_decides(i, kind):
    """True when every value of the interval satisfies (value kind 0), False
    when none does, else None."""
    if i is None or _iv_empty(i):
        return None
    lo, lo_o, hi, hi_o = i
    pos = lo > 0 or lo == 0 and lo_o
    nonneg = lo >= 0
    neg = hi < 0 or hi == 0 and hi_o
    nonpos = hi <= 0
    zero = lo == hi == 0
    t = {">": pos, ">=": nonneg, "<": neg, "<=": nonpos, "==": zero, "!=": pos or neg}[kind]
    f = {">": nonpos, ">=": neg, "<": nonneg, "<=": pos, "==": pos or neg, "!=": zero}[kind]
    return True if t else False if f else None


def _implied(kind, d, always=False):
    """Whether the assumptions imply d kind 0 (True), its negation (False),
    or neither (None).  Bounds that can't be computed (assume(1/x > 0): a division by zero; an integer past the
    floats) decide nothing: None.  With always, also without assumptions: of real variables."""
    try:
        return _implied_bounds(kind, d, always)
    except (ArithmeticError, ValueError, OverflowError):
        return None


def _implied_bounds(kind, d, always=False):
    if not _ASSUMPTIONS and not always:
        return None
    boxes = _var_boxes()
    # (while assumptions are active every variable is real, as Maxima's
    # domain is: assume(x > y) gives x^2 >= 0; but not one that is assumed
    # to be imaginary or complex: cos(2*I) is above 1)
    # (abs(x) < 1 bounds x, and doesn't tell that it is real)
    boxes[""] = set()
    real = _var_boxes(_ASSUMPTIONS)
    for n_ in d._names():
        if n_ not in real and not _assumed_real(n_):
            boxes[""].add(n_)
        if n_ not in boxes and not _features(n_) & {"imaginary", "complex"}:
            boxes[n_] = (-_INF, True, _INF, True)
    # the expression as it is first: sound on its tree, and it decides
    # (x + 1)^N > 0 without building the expansion; expanded only when that
    # is undecided (x - x, a fact's multiple)
    v = _iv_decides(_interval(d, boxes), kind)
    if v is not None:
        return v
    d = d.expand()
    v = _iv_decides(_interval(d, boxes), kind)
    if v is not None:
        return v
    # a relation in several variables: d = c*d_f + b (c a nonzero rational)
    for r in _facts():
        if not isinstance(r, Expression):
            continue
        op = r._op()
        if not op[0].startswith("rel:"):
            continue
        fk = _relop(op[0][4:])
        df = (Expression(op[1]) - Expression(op[2])).expand()
        if len(df._names()) < 2 or not set(df._names()) >= set(d._names()):
            continue
        fi = _iv_of_kind(fk)
        if fi is None:
            continue
        # (a constant multiple of it only, as Maxima decides: x >= y + 1
        # doesn't give x > y in Sage)
        # (the multiple from one variable's coefficients, then checked)
        ratio = None
        for nm in df._names():
            w = Expression(_sym_s(nm))
            a, b = _py_number(d.diff(w)._s), _py_number(df.diff(w)._s)
            if isinstance(a, (int, _Fraction)) and isinstance(b, (int, _Fraction)) and b != 0:
                ratio = _Fraction(a) / b
                if _call("is_zero", (d - ratio * df).expand()._s)[0] != "1":
                    ratio = None
                break
        if ratio is not None and ratio != 0:
            v = _iv_decides(_iv_mul((_Fraction(ratio), False, _Fraction(ratio), False), fi), kind)
            if v is not None:
                return v
    return None


def _inexact_parts(s):
    """(precision, real part, imaginary part) of a serialized inexact number, None if it isn't finite or is too large to compare."""
    def dyadic(t):
        m, _, e = t.partition("p")
        e = int(e or 0)
        if abs(e) > 20000:
            raise OverflowError
        return _Fraction(int(m, 16)) * _Fraction(2) ** e

    def double(h):
        import struct
        return _Fraction(struct.unpack(">d", bytes.fromhex(h.zfill(16)))[0])
    t = s[1:-1]
    try:
        if s[0] in "fd":
            return 53, double(t), _Fraction(0)
        if s[0] == "g":
            re, im = t.split(",")
            return 53, double(re), double(im)
        re, _, im = t.partition("|")
        p, _, v = re.partition(":")
        return int(p), dyadic(v), dyadic(im.partition(":")[2]) if im else _Fraction(0)
    except (ValueError, OverflowError):
        return None


def _to_precision(v, p):
    """The dyadic fraction v rounded to p bits, half to even."""
    m = abs(v.numerator)
    k = m.bit_length() - p
    if k <= 0:
        return v
    q, r = divmod(m, 1 << k)
    h = 1 << (k - 1)
    if r > h or (r == h and q & 1):
        q += 1
    return _Fraction((q << k) * (1 if v > 0 else -1), v.denominator)


def _same_number(a, b):
    """Whether two serialized numbers are one in an assumption: 1 and 1.0
    are, 1/2 and 0.5 aren't, two inexact ones are if they agree at the lower
    precision (measured in Sage 10.10)."""
    if a[0] == "n" and b[0] == "n":
        return a == b
    if b[0] == "n":
        a, b = b, a
    y = _inexact_parts(b)
    if y is None:
        return False
    if a[0] == "n":
        n, _, d = a[1:-1].partition("/")
        return d in ("", "1") and y[1:] == (int(n), 0)
    x = _inexact_parts(a)
    if x is None:
        return False
    p = min(x[0], y[0])
    return all(_to_precision(u, p) == _to_precision(v, p) for u, v in zip(x[1:], y[1:]))


def _same_side(a, b):
    """Whether two serialized expressions are equal term by term, their numbers by _same_number."""
    if a == b:
        return True
    p, q = _call("operator", a), _call("operator", b)
    numbers = ("rational", "float", "mp")
    if p[0] in numbers and q[0] in numbers:
        return _same_number(a, b)
    if p[0] != q[0] or len(p) != len(q) or len(p) == 1:
        return False
    if p[0] not in ("add", "mul"):
        return all(map(_same_side, p[1:], q[1:]))
    rest = list(q[1:])
    for u in p[1:]:
        for i, v in enumerate(rest):
            if _same_side(u, v):
                del rest[i]
                break
        else:
            return False
    return True


def _same_assumption(a, b):
    """Whether two assumptions are the same one to assume(), forget() and the
    end of a with assuming(...) block, as in Sage: x > y is y < x, and x > 1
    is x > 1.0, but x > 1/2 isn't x > 0.5, nor is it 2*x > 1."""
    if isinstance(a, _Feature) or isinstance(b, _Feature):
        return a == b
    if not (isinstance(a, Expression) and isinstance(b, Expression)
            and a.is_relational() and b.is_relational()):
        return False
    sides = []
    for r in (a, b):
        op, lhs, rhs = r._op()
        op = _relop(op[4:])
        sides.append((_FLIP[op], rhs, lhs) if op in ("<", "<=") else (op, lhs, rhs))
    (o, l, r), (o2, l2, r2) = sides
    if o != o2:
        return False
    return (_same_side(l, l2) and _same_side(r, r2)
            or o in ("==", "!=") and _same_side(l, r2) and _same_side(r, l2))


def assume(*args):
    """Assume relations (x > 0) or properties (assume(n, 'integer');
    'integer', 'real', 'positive', 'even', 'odd', ...); used by abs,
    sqrt simplification, bool of relations, sin(n*pi) and solve.

    EXAMPLES::

        sage: assume(x > 0); bool(sqrt(x^2) == x), abs(x)
        (True, x)
        sage: assumptions()
        [x > 0]
        sage: forget()

    bool() of a relation uses what follows from an assumption by a positive multiple and a constant offset::

        sage: assume(x > 1); bool(x > 0), bool(2*x >= 2), bool(-x < 0), bool(x > 2)
        (True, True, True, False)
        sage: forget(); var('y'); assume(x > y); bool(x - y > 0), bool(x + 1 > y)
        y
        (True, False)
        sage: forget()

    An expression proved finite and real is strictly between -oo and +oo
    (Sage 10.10 gives False for all of these)::

        sage: assume(x < 1)
        sage: bool(x < oo), bool(2*x + 1 > -oo), bool(sin(x) < oo), bool(x > oo)  # sagebrush only
        (True, True, True, False)
        sage: bool(1/x < oo), bool(log(x) > -oo), bool(x + I*exp(-1000) < oo)
        (False, False, False)
        sage: forget()

    A bound on abs(x) bounds x::

        sage: assume(abs(x) < 1); bool(x < 1), bool(x > -1), bool(x^2 < 1), bool(x > 0)
        (True, True, True, False)
        sage: assume(x > 1)
        Traceback (most recent call last):
        ...
        ValueError: Assumption is inconsistent
        sage: forget()
    """
    args = list(args)
    i = 0
    while i < len(args):
        a = _uncalled(args[i])
        if isinstance(a, (list, tuple)):
            assume(*a)
        elif i + 1 < len(args) and isinstance(args[i + 1], str):
            f = _Feature(a, args[i + 1])
            if f not in _ASSUMPTIONS:
                _ASSUMPTIONS.append(f)
            i += 1
        elif isinstance(a, Expression) and a.is_relational():
            if not any(_same_assumption(r, a) for r in _ASSUMPTIONS):
                op = a._op()
                kind = _relop(op[0][4:])
                if _implied(kind, Expression(op[1]) - Expression(op[2]), kind not in ("==", "!=")) is False:
                    # (its negation follows from the others: Sage's refusal)
                    raise ValueError("Assumption is inconsistent")
                _ASSUMPTIONS.append(a)
        elif a is True or a is False:
            pass
        else:
            raise TypeError("assume(relation) or assume(variable, property)")
        i += 1


def forget(*args):
    """Forget the given assumptions, or all of them.

    EXAMPLES::

        sage: assume(x > 0); forget(x > 0); assumptions()
        []
    """
    if not args:
        del _ASSUMPTIONS[:]
        _KEPT[:] = [[], {}]
        return
    args = list(args)
    i = 0
    while i < len(args):
        a = _uncalled(args[i])
        if i + 1 < len(args) and isinstance(args[i + 1], str):
            f = _Feature(a, args[i + 1])
            if f in _ASSUMPTIONS:
                _ASSUMPTIONS.remove(f)
            i += 1
        else:
            # (not list.remove, whose == takes y > x^2 + 2*x + 1 for y > (x + 1)^2)
            _ASSUMPTIONS[:] = [r for r in _ASSUMPTIONS if not _same_assumption(r, a)]
        i += 1


def assumptions(*args):
    """The current assumptions (about the given variables).

    EXAMPLES::

        sage: assume(x > 0, x < 1); assumptions()
        [x > 0, x < 1]
        sage: forget()
    """
    if not args:
        return list(_ASSUMPTIONS)
    names = {str(a) for a in args}
    out = []
    for r in _ASSUMPTIONS:
        vs = {str(r._v)} if isinstance(r, _Feature) else set(r._names())
        if vs & names:
            out.append(r)
    return out


class assuming:
    """A context in which some assumptions hold: with assuming(x > 0): ...

    EXAMPLES::

        sage: with assuming(x > 0):
        ....:     abs(x)
        x
        sage: assumptions()
        []
    """

    def __init__(self, *args, **kw):
        self._args = args
        self._replace = kw.get("replace", False)

    def __enter__(self):
        self._saved = list(_ASSUMPTIONS)
        if self._replace:
            del _ASSUMPTIONS[:]
        assume(*self._args)
        self._added = [a for a in _ASSUMPTIONS if not any(a is b for b in self._saved)]

    def __exit__(self, *exc):
        if self._replace:
            _ASSUMPTIONS[:] = self._saved
        else:
            # Only this block's own assumptions end with it: another one made
            # inside stays, and one forgotten inside stays forgotten.
            # (An assumption made again after a forget() is the block's too.)
            _ASSUMPTIONS[:] = [a for a in _ASSUMPTIONS if not any(_same_assumption(a, b) for b in self._added)]
        return False


def _assume_on(sol, names):
    """A family (or a solution with conditions) under the assumptions on
    the solved variable: each becomes a condition on the solution's value
    (assume(x > 0); sin(x) == 0: x == pi*n1 if pi*n1 > 0); 'integer' and
    the like on such a solution are refused (the review of solve's
    CSOL-F9: the whole family came back).  None if a condition fails."""
    if len(sol) != 1 or not isinstance(sol[0], Solution):
        return sol
    s = sol[0]
    try:
        if s.lhs()._op()[0] != "symbol":
            return sol
    except Exception:
        return sol
    x, v = str(s.lhs()), s.rhs()
    # a numerical value is checked by _satisfies; a symbolic one (x == a,
    # x == r1, a family) gets the assumptions as conditions (CSOL-F9)
    if not v.variables():
        return sol
    extra = []
    for r in _ASSUMPTIONS:
        if isinstance(r, _Feature):
            if str(r._v) != x:
                continue
            if r._kind == "real":
                extra.append(_one("fun", "imag_part", v._s) == 0)
            elif r._kind == "positive":
                extra.append(v > 0)
            elif r._kind == "negative":
                extra.append(v < 0)
            else:
                raise NotImplementedError("solve: the assumption that %s is %s on the symbolic solution %s" % (x, r._kind, s))
        elif isinstance(r, Expression) and x in r._names():
            extra.append(r.subs({s.lhs(): v}))
    if not extra:
        return sol
    keep = list(s._conds)
    for c in extra:
        if not c.variables():
            verdict = _decide(c)
            if verdict is True:
                continue
            if verdict is False:
                return None
        keep.append(c)
    return [Solution(s._s, keep, s._params)]


def _satisfies(sol):
    """Whether a solution [x == a, ...] is compatible with the assumptions
    (the relations that become numerical after substituting it)."""
    sub = {}
    for eq in sol:
        try:
            if eq.lhs()._op()[0] != "symbol":
                continue  # 0 == f: a factor whose roots were not found
            sub[eq.lhs()] = eq.rhs()
        except Exception:
            return True
    for r in _ASSUMPTIONS:
        if isinstance(r, _Feature):
            v = next((w for k, w in sub.items() if str(k) == str(r._v)), None)
            if v is None or v.variables():
                continue
            if r._kind in ("real", "integer", "rational", "even", "odd", "positive", "negative"):
                im = v.imag()
                if _call("is_zero", im._s)[0] != "1" and _const_sign(im) not in (None, 0):
                    return False  # certainly not real
            if r._kind in ("integer", "even", "odd"):
                fl = _floor_sym(v)
                if fl.is_numeric() and _const_sign(v - fl) == 1:
                    return False  # certainly not an integer
                q = _py_number(v._s)
                if r._kind in ("even", "odd") and isinstance(q, int):
                    if (q % 2 == 0) != (r._kind == "even"):
                        return False  # the wrong parity (the systematic review's R2-SYMALG-F2)
            if r._kind in ("positive", "negative"):
                sg = _const_sign(v)
                if sg is not None and sg != (1 if r._kind == "positive" else -1):
                    return False
            if r._kind in ("rational", "integer", "even", "odd") and not _is_rational_number(v):
                if _certainly_irrational(v):
                    return False
            continue
        if not isinstance(r, Expression):
            continue
        rr = r.subs(sub)
        if rr.variables():
            continue
        # decided by the engine (bool() of a relation is no proof, and it
        # raised in pyjs, so assume(x > 0) kept x == -1 there)
        if _decide(rr) is False:
            return False
    return True


def _system_assume(sols, names):
    """The solutions [x == ..., y == ..., conditions...] of a system under
    the assumptions, with the whole assignment substituted into each (x > y
    is decided by x and y together, which neither one-variable step can do:
    assume(x > y); [x^2 == 1, y == -x] kept x == -1, y == 1, the review's
    SOLVE2-F6): dropped where one is false, undecided ones kept as
    conditions; a feature (x positive) of a symbolic value becomes a
    condition as for one equation."""
    out = []
    for sol in sols:
        n = len(names)
        assign, extra = list(sol[:n]), list(sol[n:])
        sub = {}
        for s in assign:
            if s._op()[0] == "rel:Eq" and s.lhs()._op()[0] == "symbol":
                sub[str(s.lhs())] = s.rhs()
        if not _satisfies(assign):
            continue
        conds = []
        for r in _ASSUMPTIONS:
            if isinstance(r, _Feature):
                v = sub.get(str(r._v))
                if v is None or not v.variables():
                    continue  # numerical values: _satisfies
                if r._kind == "real":
                    conds.append(_one("fun", "imag_part", v._s) == 0)
                elif r._kind == "positive":
                    conds.append(v > 0)
                elif r._kind == "negative":
                    conds.append(v < 0)
                else:
                    raise NotImplementedError("solve: the assumption that %s is %s on the symbolic solution %s == %s" % (r._v, r._kind, r._v, v))
            elif isinstance(r, Expression) and set(r._names()) & set(sub):
                conds.append(r.subs({Expression(_sym_s(k)): w for k, w in sub.items()}))
        keep, ok = [], True
        for c in conds:
            if not c.variables():
                verdict = _decide(c)
                if verdict is True:
                    continue
                if verdict is False:
                    ok = False
                    break
            if not any(str(c) == str(e) for e in keep + extra):
                keep.append(c)
        if ok:
            out.append(assign + extra + keep)
    return out


def _is_rational_number(v):
    q = _py_number(v._s)
    return q is not None and not _inexact(q)


def _certainly_irrational(v):
    """Whether the constant v is an algebraic number of degree > 1 (sqrt(2)):
    exactly, through QQbar; False when that is not established."""
    try:
        import _sage_qqbar
        a = _sage_qqbar._from_expr(v)
        return a is not None and a._gen is not None and a.degree() > 1
    except Exception:
        return False


def _integer_multiple_of_pi(arg):
    """k when arg = k*pi with k an integer combination of products of
    integer-assumed symbols, else None."""
    q = (arg / pi).expand()
    names = q._names()
    ints = {n for n in names if _features(n) & {"integer", "even", "odd"}}
    if not names or set(names) != ints:
        return None
    for t in (q.operands() if q._op()[0] == "add" else [q]):
        for f in (t.operands() if t._op()[0] == "mul" else [t]):
            tag = f._op()[0]
            if tag == "symbol":
                continue
            if tag == "pow" and f.operands()[0]._op()[0] == "symbol":
                try:
                    if int(f.operands()[1]) > 0:
                        continue
                except (TypeError, ValueError):
                    pass
                return None
            v = _py_number(f._s)
            if v is None or _inexact(v) or getattr(v, "denominator", 1) != 1:
                return None
    return q


def _features(v):
    return {r._kind for r in _ASSUMPTIONS if isinstance(r, _Feature) and str(r._v) == str(v)}


def _sign_of(e):
    """+1 (or 0 allowed) / -1 when the assumptions make e positive /
    negative (e a symbol, or a product/power of such), else None."""
    if not _ASSUMPTIONS:
        return None
    t = e._op()[0]
    if t == "symbol":
        name = str(e)
        if "positive" in _features(name):
            return 1
        for r in _ASSUMPTIONS:
            if not isinstance(r, Expression):
                continue
            k = r._op()[0][4:]
            a, b = r.lhs(), r.rhs()
            sym_a, sym_b = str(a) == name, str(b) == name
            # the bound's certified sign (float(-10^-400) is -0.0, which is
            # >= 0: x > -10^-400 made x positive, the systematic review's
            # R2-SYMALG-F2)
            try:
                if sym_a and b.is_numeric():
                    c = _const_sign(b)
                    if k in ("Gt", "Ge") and c in (0, 1):
                        return 1
                    if k in ("Lt", "Le") and c in (0, -1):
                        return -1
                if sym_b and a.is_numeric():
                    c = _const_sign(a)
                    if k in ("Lt", "Le") and c in (0, 1):
                        return 1
                    if k in ("Gt", "Ge") and c in (0, -1):
                        return -1
            except (TypeError, ValueError):
                pass
        return None
    if t == "mul":
        sg = 1
        for f in e.operands():
            if f.is_numeric():
                c = _const_sign(f)
                if c is None or c == 0:
                    return None
                sg *= c
                continue
            s1 = _sign_of(f)
            if s1 is None:
                return None
            sg *= s1
        return sg
    if t == "pow":
        b, x = e.operands()
        sb = _sign_of(b)
        if sb is None:
            return None
        if sb > 0:
            # b^x > 0 needs a real exponent (x^I has modulus 1, not x^I)
            return 1 if _is_real(x) else None
        # a negative base: only an integer exponent has a sign (int(1/2) is
        # 0: sqrt(x) for x < 0 counted as positive, abs(sqrt(-1)) was I)
        k = _py_number(x._s)
        if isinstance(k, int) or (getattr(k, "denominator", None) == 1 and not _inexact(k)):
            return 1 if int(k) % 2 == 0 else -1
        return None
    if e.is_numeric():
        c = _const_sign(e)
        if c is not None:
            return 1 if c >= 0 else -1
    return None


def _abs_assumed(u):
    """|u| as the assumptions give it: u or -u when u's sign is known, abs(u)
    when u is a symbol assumed real, else None (|u| is not decided)."""
    sg = _sign_of(u)
    if sg is not None:
        return u if sg >= 0 else -u
    if u.is_symbol() and _assumed_real(str(u)):
        return _one("fun", "abs", u._s)
    return None


def _assume_simplify(e):
    """The assumptions' simplifications, applied through e (Maxima's simplify
    under assume(), as Sage's simplify() and simplify_full() do):
    sqrt(u^n) for even n is |u|^(n/2), with |u| = u or -u when u's sign is
    known and abs(u) when u is only known to be real; sqrt(u^n) for odd n
    with u > 0 is u^(n/2); abs(u) is u or -u when u's sign is known.
    sqrt(x^2).simplify() was sqrt(x^2) under assume(x > 0): a wrong answer
    beside Sage's x (the kernel lane's first item, Nov 1)."""
    op = e._op()
    tag = op[0]
    if tag in ("symbol",) or len(op) == 1 or e.is_numeric():
        return e
    kids = [_assume_simplify(Expression(t)) for t in op[1:]]
    if tag == "pow" and str(kids[1]) == "1/2" and kids[0]._op()[0] == "pow":
        u, n = kids[0].operands()
        if str(n).isdigit():
            n = int(str(n))
            if n % 2 == 0:
                a = _abs_assumed(u)
                if a is not None:
                    return a ** (n // 2)
            elif _sign_of(u) == 1:
                return u ** (kids[1] * n)
    if tag == "add":
        out = kids[0]
        for k in kids[1:]:
            out = out + k
        return out
    if tag == "mul":
        out = kids[0]
        for k in kids[1:]:
            out = out * k
        return out
    if tag == "pow":
        return kids[0] ** kids[1]
    if tag == "fun:abs":
        return abs(kids[0])
    if tag.startswith("rel:"):
        return e.operator()(kids[0], kids[1])
    if tag.startswith("fun:"):
        return e.operator()(*kids)
    return e


# functions real at a real argument (where they are defined), as Sage's
# is_real() decides them (Sage, as a black box: arcsin(u), floor(u) and erf(u)
# are not known real there).  Only names Sagebrush evaluates as built-ins: an
# undefined function('real_part') or function('max_symbolic') is not real.
_REAL_AT_REAL = frozenset("sin cos tan cot sec csc sinh cosh tanh coth sech csch arctan arccot arcsinh zeta factorial".split())

# functions real on a part of the real numbers: known for a constant argument only
_REAL_IN_DOMAIN = frozenset("arcsin arccos arccosh arctanh".split())


def _is_integer_expr(e):
    """Whether e is certainly an integer: an integer, a symbol assumed
    integer (or even, odd), or sums, products, abs, factorial and
    nonnegative integer powers of such (n^2, abs(n); not 2^n)."""
    if e.is_numeric():
        v = _py_number(e._s)
        return isinstance(v, int) and not isinstance(v, bool)
    t = e._op()[0]
    if t == "symbol":
        return bool(_features(str(e)) & {"integer", "even", "odd"})
    if t in ("add", "mul"):
        return all(_is_integer_expr(a) for a in e.operands())
    if t == "pow":
        b, x = e.operands()
        k = _py_number(x._s) if x.is_numeric() else None
        return isinstance(k, int) and not isinstance(k, bool) and k >= 0 and _is_integer_expr(b)
    if t in ("fun:abs", "fun:factorial"):
        return _is_integer_expr(e.operands()[0])
    return False


def _is_even_expr(e):
    """Whether e is certainly an even integer (2, 2*n, a symbol assumed
    even)."""
    if e.is_numeric():
        v = _py_number(e._s)
        return isinstance(v, int) and not isinstance(v, bool) and v % 2 == 0
    t = e._op()[0]
    if t == "symbol":
        return "even" in _features(str(e))
    if t == "mul":
        ops = e.operands()
        return all(_is_integer_expr(a) for a in ops) and any(_is_even_expr(a) for a in ops)
    return False


def _sym_bound(name, strict_zero):
    """+1 / -1 when an assumption bounds the symbol name above 0 / below 0
    (strictly), else None.  With strict_zero, only x > 0 and x < 0 count, as
    in Sage's is_real() (assume(x >= 0) or assume(x > pi) leaves x not known
    real there); otherwise any constant bound of the right sign does."""
    for r in _ASSUMPTIONS:
        if not isinstance(r, Expression):
            continue
        k = r._op()[0][4:]
        if k not in ("Lt", "Le", "Gt", "Ge"):
            continue
        a, b = r.lhs(), r.rhs()
        if str(b) == name:
            a, b, k = b, a, {"Lt": "Gt", "Le": "Ge", "Gt": "Lt", "Ge": "Le"}[k]
        if str(a) != name or b.variables():
            continue
        if strict_zero:
            # (0 or 0.0: Sage's assume(x > 0.0) makes x real too)
            if k in ("Gt", "Lt") and b.is_numeric() and _py_number(b._s) == 0:
                return 1 if k == "Gt" else -1
            continue
        try:
            c = _const_sign(b)
        except (TypeError, ValueError):
            continue
        if (k == "Gt" and c in (0, 1)) or (k == "Ge" and c == 1):
            return 1
        if (k == "Lt" and c in (0, -1)) or (k == "Le" and c == -1):
            return -1
    return None


_REAL_MEMO = None


def _memo_real(f):
    """f(e, sage) remembered for each subexpression during one outer call:
    _is_real, _is_positive and _is_nonneg ask each other about the same
    operands, which without it is exponential in the nesting ((b + u^2)^u
    18 deep took a minute in abs(p^b))."""
    def g(e, sage=False):
        global _REAL_MEMO
        top = _REAL_MEMO is None
        if top:
            _REAL_MEMO = {}
        try:
            k = (f.__name__, e._s, sage)
            if k not in _REAL_MEMO:
                _REAL_MEMO[k] = f(e, sage)
            return _REAL_MEMO[k]
        finally:
            if top:
                _REAL_MEMO = None
    g.__name__ = f.__name__
    g.__doc__ = f.__doc__
    return g


@_memo_real
def _is_positive(e, sage=False):
    """Whether e is certainly real and > 0: a positive constant, a symbol
    assumed positive, and sums of nonnegatives with a positive term, products
    of positives, real powers of positives (p^u, e^u, u^2 + 1, cosh(u)).
    With sage="signs", symbols are as in Sage's is_real() and constants by
    their certified sign."""
    t = e._op()[0]
    if not e._names():
        if e._s == "c+":
            return True
        if not sage:
            return _const_sign(e) == 1
        if sage is True:
            # (as Sage answers is_real(), its weaker sign: the engine's alone, not
            # the exact check that _const_sign falls back to, #16801)
            # (the engine's has no arcsin, arccos, arccosh and arctanh: log(pi + arcsin(1/3)) is real)
            return _call("const_sign", e._s)[0] == "1" or any(f in e._s for f in _REAL_IN_DOMAIN) and _ball_signs(e, 128) == (1, 0)
        sg = _const_sign(e)
        if sg is not None:
            return sg == 1
        # (by its form, for a value past every enclosure: e^(10^320))
    if t == "symbol":
        return "positive" in _features(str(e)) or _sym_bound(str(e), sage) == 1
    if t == "add":
        ops = e.operands()
        return all(_is_nonneg(a, sage) for a in ops) and any(_is_positive(a, sage) for a in ops)
    if t == "mul":
        return all(_is_positive(a, sage) for a in e.operands())
    if t == "pow":
        b, x = e.operands()
        return _is_positive(b, sage) and _is_real(x, sage)
    if t == "fun:cosh":
        return _is_real(e.operands()[0], sage)
    return False


@_memo_real
def _is_nonneg(e, sage=False):
    """Whether e is certainly real and >= 0: a positive, an even power of a
    real, abs, and sums and products of such."""
    if _is_positive(e, sage):
        return True
    t = e._op()[0]
    if t in ("add", "mul"):
        return all(_is_nonneg(a, sage) for a in e.operands())
    if t == "pow":
        b, x = e.operands()
        # (and an even root of such: 1 + sqrt(u^2) is positive)
        return (_is_even_expr(x) and _is_real(b, sage)) or _even_root_real(b, x, sage) or not sage and x._s[:1] == "n" and x._s[:2] != "n-" and _is_nonneg(b, sage)
    return t == "fun:abs"


def _even_root_real(b, x, sage):
    """b^x real for a rational x by its factors: each positive, or c^k with c
    real, k even and k*x an integer (sqrt(u^2) = abs(u), sqrt(p*u^2); not
    (u^2)^(1/3) or sqrt(u^(2*n)))."""
    q = _py_number(x._s) if x.is_numeric() else None
    if not isinstance(q, (int, _Fraction)):
        return False
    for f in (b.operands() if b._op()[0] == "mul" else [b]):
        if _is_positive(f, sage):
            continue
        if f._op()[0] != "pow":
            return False
        c, k = f.operands()
        if not (_is_even_expr(k) and k.is_numeric() and _is_real(c, sage)):
            return False
        if getattr(_py_number(k._s) * q, "denominator", 1) != 1:
            return False
    return True


@_memo_real
def _is_real(e, sage=False):
    """Whether e is certainly real: a real constant, a symbol assumed real
    (or integer, positive, ..., or bounded by a relation), or built from such
    by sums, products, powers with an integer exponent or a positive base,
    and functions real on the reals (sin(u), log of a positive).  Sound, not
    complete: x*conjugate(x) is real, and not known so (nor in Sage).  With
    sage, a symbol is real as in Sage's is_real(): declared or assumed real,
    integer or even, or assumed > 0 or < 0."""
    if _atom(e._s) is not None:
        return _atom(e._s)._is_real()
    if e.is_numeric():
        q = _any_number(e._s)
        if e._s.startswith(("g", "h", "w")):
            return bool(q.imag() == 0)
        if e._s.startswith("d"):
            return True
        if q is not None and q != q:
            return False  # NaN
        try:
            return _call("is_zero", e.imag()._s)[0] == "1"
        except Exception:
            return False
    t = e._op()[0]
    if t == "constant":
        # pi, e, euler_gamma, log2 and +-oo; not unsigned infinity or undefined
        return e._s in ("cp", "ce", "cg", "cl", "c+", "c-")
    if t in ("add", "mul"):
        return all(_is_real(a, sage) for a in e.operands())
    if t == "pow":
        b, x = e.operands()
        return (_is_real(b, sage) and _is_integer_expr(x)) or (_is_real(x, sage) and _is_positive(b, sage)) or _even_root_real(b, x, sage)
    if t.startswith("fun:"):
        f, args = t[4:], e.operands()
        if f in ("abs", "real_part", "imag_part"):
            return True
        if f in _REAL_AT_REAL:
            return all(_is_real(a, sage) for a in args)
        if f == "arctan2":
            # arctan2(y, x) is real for x > 0, or x < 0 and y != 0 (Sage
            # evaluates arctan2(p, -p) to 3/4*pi; arctan2(0, u) and
            # arctan2(0, 0) are not known real)
            if len(args) != 2:
                return False
            y, x = args
            return (_is_real(y, sage) and _is_positive(x, sage)) or (_is_positive(-x, sage) and (_is_positive(y, sage) or _is_positive(-y, sage)))
        if f in ("log", "gamma"):
            return len(args) == 1 and _is_positive(args[0], sage)
        if f in _REAL_IN_DOMAIN and not e._names():
            # (arcsin(1/3) and arccosh(2) are real, arcsin(2) isn't)
            return _ball_signs(e, 128)[1] == 0
        return False
    if t == "symbol":
        name = str(e)
        if sage:
            return bool(_features(name) & {"real", "integer", "even", "positive", "negative"}) or _sym_bound(name, True) is not None
        if _features(name) & {"real", "integer", "rational", "even", "odd", "positive", "negative"}:
            return True
        # a relation makes real its two sides, not each symbol in them (a + b
        # > 0 says nothing of a alone)
        def real_side(r):
            if not (isinstance(r, Expression) and r._op()[0][4:] in ("Lt", "Le", "Gt", "Ge")):
                return False
            lhs, rhs = r.lhs(), r.rhs()
            return (str(lhs) == name and not rhs.variables() and _is_real(rhs)) or (str(rhs) == name and not lhs.variables() and _is_real(lhs))
        return any(real_side(r) for r in _ASSUMPTIONS)
    return False


def _assume_rewrite(e):
    """e simplified with the assumptions: sqrt(x^2) = x and abs(x) = x for
    x > 0 (products and powers of such too)."""
    t = e._op()[0]
    if t in ("symbol", "rational", "integer", "constant") or not e.operands():
        return e
    ops = [_assume_rewrite(a) for a in e.operands()]
    if t == "add":
        return sum(ops, Expression(_call("parse", "0")[0]))
    if t == "mul":
        r = _expr(1)
        for a in ops:
            r = r * a
        return r
    if t == "pow":
        b, x = ops
        try:
            k = _py_number(x._s)
        except Exception:
            k = None
        if k is not None and not _inexact(k) and getattr(k, "denominator", 1) == 2:
            # (b)^(m/2): b = c^2 with c of known sign
            bt = b._op()[0]
            if bt == "pow":
                c, y = b.operands()
                try:
                    yk = int(y)
                except (TypeError, ValueError):
                    yk = None
                if yk is not None and yk % 2 == 0 and _sign_of(c) == 1:
                    return c ** (yk // 2 * 2 * k)
        return b ** x
    if t == "fun:abs":
        sg = _sign_of(ops[0])
        if sg is not None:
            return ops[0] if sg >= 0 else -ops[0]
    return e


_PY_KEYWORDS = frozenset("False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield".split())


def _check_var_names(names):
    """Sage's refusals of a variable name: none at all, or one that is not a
    Python identifier (a keyword, 1a, a{b): var('for') is a ValueError."""
    if not names:
        raise ValueError("You need to specify the name of the new variable.")
    for n in names:
        if not (isinstance(n, str) and n.isidentifier()) or n in _PY_KEYWORDS:
            raise ValueError("The name \"%s\" is not a valid Python identifier." % n)


# (names of symbolic variables made in this session. Sage's string parser
# reads a declared i as that variable rather than the imaginary unit, and
# keeps doing so after reset('i'))
_DECLARED_SYMBOLS = set()


def _var_names(names, kw):
    """The names var(*names, **kw) declares, and whether it gives a tuple: for a list or tuple of names, or a string
    with a comma, of one name too, as Sage's."""
    many = len(names) != 1
    if len(names) == 1 and isinstance(names[0], (list, tuple)):
        names, many = tuple(names[0]), True
    elif len(names) == 1 and isinstance(names[0], str):
        many = "," in names[0]
        names = tuple(names[0].replace(",", " ").split())
    if not names:
        raise ValueError("You need to specify the name of the new variable.")
    many = many or len(names) != 1
    for option in ("n", "latex_name"):
        if many and kw.get(option) is not None:
            raise ValueError("cannot specify %s for multiple symbol names" % option)
    if kw.get("n") is not None:
        # (var('x', n=3) is the tuple x0, x1, x2, as Sage's; x itself is not
        # declared. Checked before anything is bound.)
        import operator as _operator
        count = _operator.index(kw["n"])
        if count <= 0:
            raise ValueError("the number of variables should be a positive integer")
        names, many = tuple("%s%d" % (names[0], k) for k in range(count)), True
    return names, many


def var(*names, **kw):
    """var('x y') or var('x', 'y'): symbolic variables, also defined in __main__.

    EXAMPLES::

        sage: var('a b c')
        (a, b, c)
        sage: a + b + c
        a + b + c
    """
    names, many = _var_names(names, kw)
    _check_var_names(names)
    _DECLARED_SYMBOLS.update(names)
    vs = tuple(Expression(_sym_s(n)) for n in names)
    # (a symbol the user makes is not a solve family's integer, even with its
    # name: var('z1') after a solve that used z1)
    _FAMILY_INTEGERS.difference_update(names)
    if kw.get("latex_name") is not None:
        _set_latex_names(names, kw)
    if kw.get("domain") in ("positive", "integer", "real", "complex"):
        for v in vs:
            assume(v, kw["domain"])
    _bind_main(names, vs)
    return vs if many else vs[0]


# (a reactive Sage cell's _ names are its own: `_x` is the global `_cell_<key>_x`. A var() or function() called there
# with such a name binds that: src/dataflow.ts, privateVars, calls it through _cell_func)
_private = None


def _cell_func(prefix, f):
    """f as called in the cell whose _ names are kept with `prefix`; an f that isn't ours, as it is."""
    if f is not var and f is not function:
        return f

    def call(*args, **kw):
        global _private
        was = _private
        try:
            _private = prefix
            return f(*args, **kw)
        finally:
            _private = was
    return call


def _bind_main(names, values):
    import sys
    main = sys.modules.get("__main__")
    if main is not None:
        for n, v in zip(names, values):
            if _private is not None and (n == "__" or n[:1] == "_" and n[:2] != "__"):
                n = _private + n
            setattr(main, n, v)


def _numeric_arg(a):
    return isinstance(a, float) or (isinstance(a, complex) and not isinstance(a, bool))


_RealNumber = _RealBig = None


def _rr_args(args):
    """0 when no argument is an element of RR (a RealNumber) or one is
    complex, 2 when one is past the doubles (an _RealBig), else 1 (a loop,
    with isinstance tests only: the normal path of every function call goes
    through here)."""
    global _RealNumber, _RealBig
    if _RealNumber is None:
        from _sage_lang import RealNumber as _RealNumber, _RealBig
    k = 0
    for a in args:
        if isinstance(a, _RealNumber):
            if isinstance(a, _RealBig):
                k = 2
            elif k == 0:
                k = 1
        elif isinstance(a, complex):
            return 0
    return k


def _rr_exact(r, fl):
    """Whether the double r = f(*fl) is RR's value: r is a normal double or
    NaN, or an argument is a zero, an infinity or NaN (where the functions
    are exact).  Otherwise (an overflow, an underflow, a subnormal value)
    RR's value is past the doubles."""
    return r != r or _NORMAL_MIN < abs(r) < _INF or any(t == 0 or t != t or t in (_INF, -_INF) for t in fl)


_NORMAL_MIN, _INF = 2.2250738585072014e-308, float("inf")
_RR_WIDE = None


def _rr_wide(v):
    """v in a 117-bit real field: an identity (arccot(x) = arctan(1/x)) is
    evaluated there and rounded once to 53 bits."""
    global _RR_WIDE
    if _RR_WIDE is None:
        import _sage_real
        _RR_WIDE = _sage_real.RealField_(117, "RNDN")
    return _RR_WIDE(v)


# RR's functions past the doubles, in the 53-bit MP field (lib/_sage_real.py:
# correctly rounded), or by an identity at 117 bits rounded once
_RR_MP_FUNCTIONS = {n: (lambda v, n=n: getattr(v, n)()) for n in (
    "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh",
    "arcsinh", "arccosh", "arctanh", "exp", "log")}
_RR_MP_FUNCTIONS.update({
    "arccot": lambda v: (1 / _rr_wide(v)).arctan(),
    "arcsec": lambda v: (1 / _rr_wide(v)).arccos(),
    "arccsc": lambda v: (1 / _rr_wide(v)).arcsin(),
    "coth": lambda v: 1 / _rr_wide(v).tanh(),
    "sech": lambda v: 1 / _rr_wide(v).cosh(),
    "csch": lambda v: 1 / _rr_wide(v).sinh()})


def _rr_function(name, args, numeric):
    """name(*args) in RR where the double result is not RR's value (an
    argument or the value is past the doubles): computed in the MP field,
    or NotImplementedError, never a double's infinity or zero."""
    import _sage_lang
    if len(args) == 1:
        x = args[0]
        if name in ("sgn", "heaviside"):
            return numeric(x)  # (comparisons only, exact)
        if name in ("floor", "ceil"):
            return getattr(x, name)()
        if name == "arg" and x == x:
            # (exact: pi for a negative sign, -0.0 included, else 0, in x's
            # field, as Sage's arg(2.5) and arg(RR(-0.0)))
            R = x.parent()
            return R.pi() if (x < 0 or (x == 0 and _m.copysign(1.0, float(x)) < 0)) else R(0)
        if name == "log" and x < 0:
            # log|x| + pi I: log|x| is a double for every element of RR
            from _sage_matrix import ComplexNumber
            return ComplexNumber(float(_sage_lang._rr_from_mp(_sage_lang._rr_operand(-x).log())), _m.pi)
        g = _RR_MP_FUNCTIONS.get(name)
        if g is not None and x == x:
            v = g(_sage_lang._rr_operand(x))
            # (outside the real domain the value is complex, as in Sage)
            if v._special != "nan":
                return _sage_lang._rr_from_mp(v)
    raise NotImplementedError("%s(%s): the value in RR, past the double range, is not available in sagebrush yet"
                              % (name, ", ".join(map(str, args))))


# the keywords of Sage's BuiltinFunction.__call__
_CALL_KEYWORDS = frozenset(("hold", "coerce", "dont_call_method_on_arg"))


def _check_keywords(kw):
    for k in kw:
        if k not in _CALL_KEYWORDS:
            raise TypeError("__call__() got an unexpected keyword argument '%s'" % k)


def _held_call(name, args, kw):
    """The call as it is written with hold=True, sin(0) and gamma(3), else None."""
    global _HELD, _HELD_CALLS
    if not kw.get("hold"):
        return None
    ss = [_operand(a)._s for a in args]
    if any(isinstance(s, _AlgebraicWire) for s in ss):
        ss = [_atoms()._function_argument(s) for s in ss]
    if any(isinstance(s, _AlgebraicWire) for s in ss):
        return Expression(_atoms()._held(name, ss))
    if name == "exp" and ss[0] == "n1/1;":
        return Expression("ce")
    _HELD = _HELD_CALLS = True
    return Expression("P{ce}{%s}" % ss[0] if name == "exp" else "F%d:%s%d{%s}" % (len(name), name, len(ss), "}{".join(ss)))


def _nargs(name):
    return 2 if name == "arctan2" else 1


def _check_call(name, args, kw):
    """Sage's TypeError for an unknown keyword or a wrong number of arguments
    (sin(1, 2), exp(1, 2), sin(1, foo=True) are refused, as in Sage)."""
    _check_keywords(kw)
    n = _nargs(name)
    if len(args) != n:
        raise TypeError("Symbolic function %s takes exactly %d arguments (%d given)" % (name, n, len(args)))


def _floor_ceil_bind(which, args, kw):
    """The argument of floor or ceil as Sage's Function_floor.__call__(self, x,
    **kwds) binds it: x by position or by keyword, any other keyword taken,
    Python's TypeError for a clash or a wrong count (floor(x=3/2) is 1,
    floor(3, x=2) is refused), the same through floor(x).operator()."""
    pre = "Function_%s.__call__()" % which
    given = len(args) + 1
    for k in kw:
        if k == "self" or (k == "x" and given >= 2):
            raise TypeError("%s got multiple values for argument '%s'" % (pre, k))
    if given > 2:
        raise TypeError("%s takes 2 positional arguments but %d were given" % (pre, given))
    if args:
        return args[0]
    if "x" in kw:
        return kw["x"]
    raise TypeError("%s missing 1 required positional argument: 'x'" % pre)


def _arc_hyp_point(name, x):
    """arcsinh, arccosh or arctanh of a number at 0, at an infinity and at arctanh's poles, in the number's own field
    as in Sage (arctanh(1.0) is +infinity, arctanh(CDF(1)) is +infinity - pi/2*I); None where the usual ways give
    Sage's value."""
    if not (isinstance(x, complex) or type(x).__name__ == "ComplexDoubleElement"):
        if name == "arctanh" and abs(x) in (1, _INF) or name == "arccosh" and x == -_INF:
            return type(x)(_m.copysign(_INF, x) if abs(x) == 1 else float("nan"))
        return None
    z = complex(x)
    re, im = z.real, z.imag
    if type(x).__name__ == "ComplexNumber" or re != re or im != im or im and _INF not in (abs(re), abs(im)):
        return None
    if not z:
        v = complex(0, _m.pi / 2) if name == "arccosh" else z
    elif name == "arctanh" and im:
        # (the limit: Sage has NaN + pi/2*I or 3/8*pi*I off the axes, design/sage-deviations.md)
        v = complex(0, _m.copysign(_m.pi / 2, im))
    elif name == "arctanh" and abs(re) in (1, _INF):
        v = complex(_m.copysign(_INF, re) if abs(re) == 1 else 0, _m.copysign(_m.pi / 2, -re))
    elif name == "arccosh" and _INF in (abs(re), abs(im)):
        # (the angle of x, and none to tell where both parts are infinite)
        t = float("nan") if abs(re) == abs(im) else _m.pi / 2 if abs(im) == _INF else _m.pi if re < 0 else 0.0
        v = complex(_INF, _m.copysign(t, im) if im else t)
    else:
        return None
    return type(x)(v.real, v.imag)


# rewritten from public sources: Sage 10.10 printed answers, Euler's formula
_IMAGINARY_AXIS = {"sin": "sinh", "cos": "cosh", "tan": "tanh",
                   "sinh": "sin", "cosh": "cos", "tanh": "tan"}


def _lifted(fn, args, kw={}):
    """fn(*args, **kw) for callable expressions among args: the callable expression of its value, over their arguments
    (sin(f) is x |--> sin(a*x) for f(x) = a*x, so sin(f)(3) is sin(3*a)); None without one.

    EXAMPLES::

        sage: var('a y'); f(x) = a*x; g(y) = y; exp(f)(3), gamma(f), binomial(f, 2)(a=1), floor(f)(1/2)  # sagebrush only
        (a, y)
        (e^(3*a), x |--> gamma(a*x), 1/2*(x - 1)*x, floor(1/2*a))
        sage: arctan2(f, g), max_symbolic(f, g, 1), erf(f)(0), matrix([[f, 1]]).apply_map(sin)  # sagebrush only
        ((x, y) |--> arctan2(a*x, y), (x, y) |--> max(a*x, y, 1), 0, [x |--> sin(a*x)          sin(1)])
    """
    for a in args:
        if _is_symbolic_function(a) and not a._vec:
            from _sage_lang import SymbolicFunction, _arguments, _plain
            return SymbolicFunction(fn(*map(_plain, args), **kw), _arguments(args))


# (arguments at which lib/_sage_identities.py may have a value: an inverse function, a multiple of pi or I, e^c and 0)
_FOR_IDENTITIES = _re.compile(r"F\d+:arc|\bcp\b|\bz-?\d|^n0/1;$|^P\{ce\}")
# (and calls that a substitution can have made one of these)
_LEFT_CALLS = _re.compile(r"F\d+:(?:abs|sgn|heaviside)1\{|F\d+:(?:arctan2|(?:sin|cos|tan|cot|sec|csc)h?|log)[12]\{|P\{ce\}")


_HAS_CALLS = _re.compile(r"F\d+:(?:arc|erf|(?:sin|cos|tan|cot|sec|csc)h?1\{)|P\{ce\}\{.*\bcp\b")
_FOR_REVISION = _re.compile(r"F\d+:(?:arc|abs|sgn|heaviside)|\bcp\b|\bz-?\d|1\{n0/1;\}|\{P\{ce\}")


def _function(name, numeric=None, cnumeric=None):
    """A Sage function: numerical on floats, exact or symbolic otherwise
    (sin(0) = 0, sin(pi/6) = 1/2, sin(1) stays sin(1))."""
    def f(*args, **kw):
        if name in ("floor", "ceil"):
            args, kw = (_floor_ceil_bind(name, args, kw),), {}
        else:
            _check_call(name, args, kw)
            _no_strings(args)
        r = _lifted(f, args, kw)
        r = _held_call(name, args, kw) if r is None else r   # (a callable with the value 0 is false)
        if r is not None:
            return r
        if len(args) == 1 and not kw and type(args[0]).__name__ in ("ComplexNumber", "_WideComplex"):
            # (an element of CC: the value in CC, however real)
            import _sage_cc
            v = _sage_cc._function(name, args[0])
            if v is not None:
                return v
        if name in ("arcsinh", "arccosh", "arctanh") and len(args) == 1 and (
                _numeric_arg(args[0]) or type(args[0]).__name__ == "ComplexDoubleElement"):
            v = _arc_hyp_point(name, args[0])
            if v is not None:
                return v
        if args and all(_numeric_arg(a) or isinstance(a, int) for a in args) and any(_numeric_arg(a) for a in args):
            if numeric is not None and not any(isinstance(a, complex) for a in args):
                # RR's elements past the doubles (an _RealBig), and values
                # past them, are computed in the MP field
                rr = _rr_args(args)
                if rr == 2:
                    return _rr_function(name, args, numeric)
                fl = [float(a) for a in args]
                try:
                    r = numeric(*fl)
                except OverflowError:
                    if rr:
                        return _rr_function(name, args, numeric)
                except ValueError:
                    pass
                else:
                    if not isinstance(r, float):
                        return r
                    if rr and not _rr_exact(r, fl) and name not in ("sgn", "heaviside"):
                        return _rr_function(name, args, numeric)
                    return _RealNumber(r)
            if name == "arctanh" and not isinstance(args[0], complex) and 1 < abs(args[0]) < _INF:
                # (a real number off [-1, 1], where Sage's real fields give
                # NaN: the value of arctanh(2).n(), design/sage-deviations.md;
                # an element of CC or SR has the field's, its conjugate)
                return _one("fun", name, _rat_s(*float(args[0]).as_integer_ratio())).n()
            return _one("fun", name, *[_to_s(a) for a in args]).n()
        if len(args) == 1 and not kw and type(args[0]).__name__ in ("RealNumberMP", "ComplexNumberMP"):
            # an element of RealField(p) alone: its own method, in its field
            # or its complex field, as Sage (log(RealField(100)(-2)) is
            # ComplexField(100)'s), not the symbolic ring's
            h = getattr(args[0], name, None)
            if h is not None:
                return h()
            if name in ("arccot", "arcsec", "arccsc") and (
                    type(args[0]).__name__ == "ComplexNumberMP" or args[0].parent().rounding_mode() == "RNDN"):
                # (a real value of a real number stays in the real field)
                from _sage_real import ComplexField
                v = ComplexField(args[0].prec())(args[0])._apply(name)
                return v.real() if v.imag() == 0 and type(args[0]).__name__ == "RealNumberMP" else v
        if name in ("floor", "ceil") and len(args) == 1 and _algebraic(args[0]) and args[0]._is_real():
            from _sage_qqbar import AA
            return getattr(AA(args[0]), name)()  # (exact; a real element of QQbar has no such method, as in Sage)
        try:
            ss = [_expr(a)._s for a in args]
        except TypeError:
            h = getattr(args[0], name, None) if args else None
            if h is not None:
                return h()
            if name in ("sgn", "heaviside", "dirac_delta") and _algebraic(args[0]):
                return _atoms()._sign_function(name, args[0])
            ss = [_operand(a)._s for a in args]
        if name in _IMAGINARY_AXIS and ss[0].startswith("z0/1;"):
            y = Expression(ss[0]).imag()
            v = _one("fun", _IMAGINARY_AXIS[name], y._s)
            return v if name in ("cos", "cosh") else I * v
        if name == "sgn":
            s = ss[0]
            if s in ("c+", "c-"):
                return _expr(1 if s == "c+" else -1)
            if s.startswith(("f", "d", "m", "g", "h", "w")):
                q = _any_number(s)
                if s.startswith(("g", "h", "w")):
                    if q.imag() != 0:
                        return _one("fun", "@sgn", s)
                    q = q.real()
                if q != q:
                    raise ValueError("NaN has no sign")
                return _expr(_sgn(q))
        r = Expression(_call("fun", name, *ss)[0])
        if r._s[:1] in "FP" and (name == "arctan2" or _FOR_IDENTITIES.search(ss[0])):
            import _sage_identities
            v = _sage_identities.value(name, [Expression(s) for s in ss])
            if v is not None:
                r = v
        if _ASSUMPTIONS and name in ("sin", "cos", "tan") and len(args) == 1 and r._op()[0] == "fun:" + name:
            k = _integer_multiple_of_pi(_operand(args[0]))
            if k is not None:
                return _expr(0) if name != "cos" else (-1) ** k
        if name in ("sgn", "heaviside") and len(args) == 1 and not r.is_numeric() and not r._names():
            # (sgn(log(2)) is 1, as Sage's)
            sg = _const_sign(_expr(args[0]))
            if sg:
                return _expr(sg if name == "sgn" else max(sg, 0))
        if all(not isinstance(a, Expression) and not _is_poly(a) for a in args):
            v = _py_number(r._s)
            if v is not None:
                return v
        return r
    f.__name__ = name
    return f


def _rr_special_exact(name, v, fl):
    """Whether the double v = name(*fl) is RR's value: v is a normal double
    or NaN, an argument is a zero, an infinity or NaN, v is the infinity of
    a pole, or a trivial zero of zeta.  Otherwise (an overflow, an
    underflow, a subnormal value) RR's value is past the doubles."""
    if _rr_exact(v, fl):
        return True
    if v in (_INF, -_INF):
        return _is_pole(name, fl) or (name == "erfinv" and abs(fl[0]) == 1)
    if v != 0 or any(isinstance(t, complex) for t in fl):
        return False
    if name in ("zeta", "hurwitz_zeta"):
        return fl[0] < 0 and fl[0] % 2 == 0 and (name == "zeta" or fl[1] == 1)
    # (the other exact zeros: log_gamma(1), beta(1/2, -1/2), polylog(-2, -1))
    return name == "log_gamma" and fl[0] in (1, 2) or name == "beta" and _is_npi(fl[0] + fl[1]) \
        or name == "polylog" and fl[1] == -1


def _rr_special(name, args):
    """name(*args) in RR past the doubles: gamma and log_gamma in the MP
    field; the other special functions raise NotImplementedError (never a
    double's overflowed infinity or underflowed zero)."""
    import _sage_lang
    if name in ("gamma", "log_gamma") and len(args) == 1:
        v = getattr(_sage_lang._rr_operand(args[0]), name)()
        if name == "log_gamma" and args[0] < 0:
            # (the principal branch, in CC: refused where a part leaves the doubles)
            z = complex(v)
            if _m.isfinite(z.real) and _m.isfinite(z.imag):
                return v
        else:
            return _sage_lang._rr_from_mp(v)
    raise NotImplementedError("%s(%s): the value in RR, past the double range, is not available in sagebrush yet"
                              % (name, ", ".join(map(str, args))))


def _no_strings(args):
    """Sage's refusal of a string as a function's argument (it was read as an
    expression)."""
    if any(isinstance(a, str) for a in args):
        raise TypeError("cannot coerce arguments: no canonical coercion from <class 'str'> to Symbolic Ring")


def _special_function(name, nargs=(1,)):
    """A Sage special function (engine/sym special.rs for exact values and
    derivatives, lib/_special.py for numerical ones): a number at Python
    floats and complexes where Sage evaluates there, else an expression
    (whose float calls the engine leaves to _complete_special)."""
    def f(*args, **kw):
        _check_keywords(kw)
        if len(args) not in nargs:
            raise TypeError("%s() takes %s arguments (%d given)" % (name, " or ".join(map(str, nargs)), len(args)))
        _no_strings(args)
        r = _lifted(f, args, kw)
        r = _held_call(name, args, kw) if r is None else r   # (a callable with the value 0 is false)
        if r is not None:
            return r
        if name == "zeta" and type(args[0]) is not bool and isinstance(args[0], int) and args[0] < 0 and args[0] % 2 == 0:
            import sage_all
            return sage_all.Integer(0)   # (the trivial zeros, however large)
        if name == "zeta" and _is_mp_real(args[0]) or name == "log_gamma" and type(args[0]).__name__ == "RealNumberMP":
            return getattr(args[0], name)()
        if all(_numeric_arg(a) or isinstance(a, int) for a in args) and any(_numeric_arg(a) for a in args) \
                and not (name == "psi" and len(args) == 2) and name != "zetaderiv":
            rr = _rr_args(args)
            if rr == 2:
                return _rr_special(name, args)
            fl = [complex(a) if isinstance(a, complex) else float(a) for a in args]
            try:
                v = _special_value(name, fl)
            except _Keep:
                v = None
            if rr and type(v) is float and not _NORMAL_MIN < abs(v) < _INF and not _rr_special_exact(name, v, fl):
                return _rr_special(name, args)
            if type(v) is complex and v == v and (rr or any(type(a).__name__ == "ComplexNumber" for a in args)) \
                    and all(type(a).__name__ not in ("RealDoubleElement", "ComplexDoubleElement") for a in args):
                size = max(abs(v.real), abs(v.imag))
                if not _NORMAL_MIN < size < _INF and not _rr_special_exact(name, size, fl):
                    raise NotImplementedError("%s(%s): the value in CC, past the double range, is not available in sagebrush yet"
                                              % (name, ", ".join(map(str, args))))
            if v is _UnsignedInfinity:
                return Expression("cu")
            if v is not None:
                if isinstance(v, complex):
                    from _sage_matrix import ComplexNumber
                    return ComplexNumber(v.real, v.imag)
                from _sage_lang import RealNumber
                return RealNumber(v)
        r = Expression(_call("fun", name, *[_operand(a)._s for a in args])[0])
        if all(not isinstance(a, Expression) and not _is_poly(a) for a in args):
            v = _py_number(r._s)
            if v is not None:
                return v
        return r
    f.__name__ = name
    return f

# The docstrings of the elementary functions (made by one factory, so they
# have no def to hold them); their examples are doctests like any others.
_FUNCTION_DOCS = {
    'sin': """The sine.

    EXAMPLES::

        sage: sin(pi/6)
        1/2
        sage: sin(x).diff(x)
        cos(x)
        sage: sin(1.0)
        0.841470984807897""",
    'cos': """The cosine.

    EXAMPLES::

        sage: cos(pi/3)
        1/2
        sage: cos(x).integrate(x)
        sin(x)
        sage: cos(0)
        1""",
    'tan': """The tangent.

    EXAMPLES::

        sage: tan(pi/4)
        1
        sage: tan(x).diff(x)
        tan(x)^2 + 1""",
    'cot': """The cotangent.

    EXAMPLES::

        sage: cot(pi/4)
        1
        sage: cot(x).diff(x)
        -cot(x)^2 - 1""",
    'sec': """The secant.

    EXAMPLES::

        sage: sec(pi/3)
        2
        sage: sec(x).diff(x)
        sec(x)*tan(x)""",
    'csc': """The cosecant.

    EXAMPLES::

        sage: csc(pi/6)
        2
        sage: csc(x).diff(x)
        -cot(x)*csc(x)""",
    'arcsin': """The inverse sine (also asin).

    EXAMPLES::

        sage: arcsin(1/2)
        1/6*pi
        sage: arcsin(x).diff(x)
        1/sqrt(-x^2 + 1)""",
    'arccos': """The inverse cosine (also acos).

    EXAMPLES::

        sage: arccos(1/2)
        1/3*pi
        sage: arccos(x).diff(x)
        -1/sqrt(-x^2 + 1)""",
    'arctan': """The inverse tangent (also atan).

    EXAMPLES::

        sage: arctan(1)
        1/4*pi
        sage: arctan(x).diff(x)
        1/(x^2 + 1)""",
    'arccot': """The inverse cotangent (also acot).

    EXAMPLES::

        sage: arccot(1)
        1/4*pi
        sage: arccot(x).diff(x)
        -1/(x^2 + 1)""",
    'arcsec': """The inverse secant (also asec).

    EXAMPLES::

        sage: arcsec(2)
        arcsec(2)
        sage: arcsec(x).diff(x)  # sagebrush only (Sage's 1/(sqrt(x^2 - 1)*x) has the wrong sign for x < -1)
        1/(x^2*sqrt(-1/x^2 + 1))""",
    'arccsc': """The inverse cosecant (also acsc).

    EXAMPLES::

        sage: arccsc(2)
        arccsc(2)
        sage: arccsc(x).diff(x)  # sagebrush only (Sage's -1/(sqrt(x^2 - 1)*x) has the wrong sign for x < -1)
        -1/(x^2*sqrt(-1/x^2 + 1))""",
    'arctan2': """arctan2(y, x): the angle of the point (x, y) (also atan2).

    EXAMPLES::

        sage: arctan2(1, 1)
        1/4*pi
        sage: arctan2(1.0, 2.0)
        0.463647609000806""",
    'sinh': """The hyperbolic sine.

    EXAMPLES::

        sage: sinh(0)
        0
        sage: sinh(x).diff(x)
        cosh(x)""",
    'cosh': """The hyperbolic cosine.

    EXAMPLES::

        sage: cosh(0)
        1
        sage: cosh(x).diff(x)
        sinh(x)""",
    'tanh': """The hyperbolic tangent.

    EXAMPLES::

        sage: tanh(0)
        0
        sage: tanh(x).diff(x)
        -tanh(x)^2 + 1""",
    'coth': """The hyperbolic cotangent.

    EXAMPLES::

        sage: coth(1.0)
        1.31303528549933
        sage: coth(x).diff(x)
        -1/sinh(x)^2""",
    'sech': """The hyperbolic secant.

    EXAMPLES::

        sage: sech(0)
        1
        sage: sech(x).diff(x)
        -sech(x)*tanh(x)""",
    'csch': """The hyperbolic cosecant.

    EXAMPLES::

        sage: csch(1.0)
        0.850918128239322
        sage: csch(x).diff(x)
        -coth(x)*csch(x)""",
    'arcsinh': """The inverse hyperbolic sine (also asinh).

    EXAMPLES::

        sage: arcsinh(0)
        0
        sage: arcsinh(x).diff(x)
        1/sqrt(x^2 + 1)""",
    'arccosh': """The inverse hyperbolic cosine (also acosh).

    EXAMPLES::

        sage: arccosh(1)
        0
        sage: arccosh(x).diff(x)
        1/(sqrt(x + 1)*sqrt(x - 1))

    Below 1 its value is Sage's: -arccosh(-x) + pi*I for x <= -1, and
    arccos(x)*I between -1 and 1. Known differences from Sage, under the
    correctness rule (audit B1901): Sage's arccosh(1/2).n() is NaN (and
    arccosh(-1/2).n() is NaN + pi*I), though its arccosh(0).n() is pi/2*I;
    and its 53-bit arccosh(1 + 2^-53).n() is 0, the argument rounded to 1,
    where its .n(100) is 1.49e-8::

        sage: arccosh(-2).n(100), arccosh(1/2).n()
        (-1.3169578969248167086250463473 + 3.1415926535897932384626433833*I, 1.04719755119660*I)
        sage: arccosh(1 + 2^-53).n()
        1.49011611938477e-8

    A number of a complex field, or a float in a symbolic expression, has the
    principal value there, log(x + sqrt(x + 1)*sqrt(x - 1)), as in Sage::

        sage: arccosh(CC(-2)), arccosh(-oo)
        (1.31695789692482 + 3.14159265358979*I, +Infinity)""",
    'arctanh': """The inverse hyperbolic tangent (also atanh).

    EXAMPLES::

        sage: arctanh(0)
        0
        sage: arctanh(x).diff(x)
        -1/(x^2 - 1)

    Off (-1, 1) its value is log((x + 1)/(x - 1))/2 + sign(x)*pi/2*I, as
    Sage's, an exact argument taken exactly (Sage's arctanh(1 + 2^-53) is
    finite too). Known difference from Sage, under the correctness rule
    (audit B1901): Sage's arctanh(2^1024) is purely imaginary, dropping the
    real part, about 1/x; it is kept here::

        sage: arctanh(2).n(100), arctanh(1 + 2^-53).n()
        (0.54930614433405484569762261846 + 1.5707963267948966192313216916*I, 18.7149738751185 + 1.57079632679490*I)
        sage: arctanh(2^1024).n()
        5.56268464626800e-309 + 1.57079632679490*I

    A number of a complex field, or a float in a symbolic expression, has the
    value of (log(1 + x) - log(1 - x))/2, the conjugate of that one, as in
    Sage, and so have the infinities::

        sage: arctanh(CC(2)), arctanh(oo), arctanh(1), arctanh(-1)
        (0.549306144334055 - 1.57079632679490*I, -1/2*I*pi, +Infinity, -Infinity)""",
    'exp': """The exponential function.

    EXAMPLES::

        sage: exp(0)
        1
        sage: exp(1)
        e
        sage: exp(x).diff(x)
        e^x
        sage: exp(1.0)
        2.71828182845905""",
    'log': """The natural logarithm (also ln); log(x, b) = log(x)/log(b).

    EXAMPLES::

        sage: log(1)
        0
        sage: log(e)
        1
        sage: log(x).diff(x)
        1/x
        sage: log(8, 2)
        3
        sage: log(2.0)
        0.693147180559945""",
    'floor': """The floor (the largest integer at most x).

    EXAMPLES::

        sage: floor(7/2)
        3
        sage: floor(-2.5)
        -3
        sage: floor(pi)
        3""",
    'ceil': """The ceiling (the least integer at least x; also ceiling).

    EXAMPLES::

        sage: ceil(7/2)
        4
        sage: ceil(-2.5)
        -2
        sage: ceil(pi)
        4""",
    'gamma': """The gamma function: exact at integers and half-integers,
    numerical at floats (real or complex; lib/_special.py), NaN or an
    infinity at its poles as in Sage.

    EXAMPLES::

        sage: gamma(5), gamma(1/2), gamma(0)
        (24, sqrt(pi), Infinity)
        sage: gamma(2.5), gamma(-1.0)
        (1.32934038817914, NaN)
        sage: gamma(x).diff(x)
        gamma(x)*psi(x)
        sage: gamma(CC(-1)), gamma(RR(-1))
        (Infinity, NaN)
        sage: gamma(-1.0 + 0.0*I)
        Infinity""",
    'erf': """The error function (numerical values from lib/_special.py, real
    or complex).

    EXAMPLES::

        sage: erf(0), erf(oo)
        (0, 1)
        sage: erf(1.0)
        0.842700792949715
        sage: erf(x).diff(x)
        2*e^(-x^2)/sqrt(pi)""",
    'psi': """psi(x), the digamma function Gamma'(x)/Gamma(x), and psi(n, x), its
    n-th derivative (the polygamma function): exact at integers and
    half-integers, numerical (lib/_special.py) at floats for psi(x) and
    by n() for psi(n, x), as in Sage.

    EXAMPLES::

        sage: psi(1), psi(5), psi(1/3)
        (-euler_gamma, -euler_gamma + 25/12, psi(1/3))
        sage: psi(1, 1), psi(2, 1), psi(3, 1/2)
        (1/6*pi^2, -2*zeta(3), pi^4)
        sage: psi(2.5), psi(1, 2.5).n()
        (0.703156640645243, 0.490357756100235)
        sage: psi(x).diff(x), psi(1, x).diff(x)
        (psi(1, x), psi(2, x))
        sage: psi((-2^64 + 1)/2)  # not computed beyond |x| = 600  # sagebrush only
        psi(-18446744073709551615/2)""",
    'log_gamma': """The principal branch of log Gamma(x) (as Sage's log_gamma: complex
    for negative x).

    EXAMPLES::

        sage: log_gamma(1), log_gamma(5), log_gamma(0)
        (0, log(24), +Infinity)
        sage: log_gamma(10.0)
        12.8018274800815
        sage: log_gamma(x).diff(x)
        psi(x)
        sage: log_gamma(-3/2).n(100)
        0.86004701537648101451093268167 - 6.2831853071795864769252867666*I""",
    'zeta': """The Riemann zeta function: exact at even positive and nonpositive
    integers, numerical (lib/_special.py) at floats, real or complex.

    EXAMPLES::

        sage: zeta(2), zeta(4), zeta(0), zeta(-1), zeta(3)
        (1/6*pi^2, 1/90*pi^4, -1/2, -1/12, zeta(3))
        sage: zeta(3).n()
        1.20205690315959
        sage: zeta(x).diff(x)
        zetaderiv(1, x)
        sage: zeta(-2^63)  # sagebrush only
        0
        sage: zeta(-2^63 - 1)  # not computed beyond |s| = 600  # sagebrush only
        zeta(-9223372036854775809)""",
    'zetaderiv': """zetaderiv(n, s), the n-th derivative of the Riemann zeta function
    (symbolic only: its numerical values are not available in sagebrush yet).

    EXAMPLES::

        sage: zeta(2*x).diff(x)
        2*zetaderiv(1, 2*x)""",
    'hurwitz_zeta': """The Hurwitz zeta function zeta(s, a) = sum_(k >= 0) (k + a)^(-s): exact
    at integers s >= 2 for integer and half-integer a, and at integers
    s <= 0 (Bernoulli polynomials); numerical for real a > 0.

    EXAMPLES::

        sage: hurwitz_zeta(2, 1/2), hurwitz_zeta(3, 2), hurwitz_zeta(-1, 2)
        (1/2*pi^2, zeta(3) - 1, -13/12)
        sage: hurwitz_zeta(2.0, 0.5)
        4.93480220054468
        sage: hurwitz_zeta(-2^63, 1/3)  # sagebrush only
        hurwitz_zeta(-9223372036854775808, 1/3)""",
    'beta': """The beta function B(a, b) = Gamma(a) Gamma(b)/Gamma(a + b).

    EXAMPLES::

        sage: beta(2, 3), beta(1, x)
        (1/12, 1/x)
        sage: beta(2.5, 1.5)
        0.196349540849362
        sage: y = var('y'); beta(x, y).diff(x)
        -(psi(x + y) - psi(x))*beta(x, y)
        sage: beta(CC(90, 1), CC(90, -1))  # sagebrush only
        Traceback (most recent call last):
        ...
        _special.NotCovered: beta((90+1j), (90-1j)): its gamma values leave the double range; not available in sagebrush yet""",
    'erfc': """The complementary error function 1 - erf(x).

    EXAMPLES::

        sage: erfc(0), erfc(oo)
        (1, 0)
        sage: erfc(1.0)
        0.157299207050285
        sage: erfc(x).diff(x)
        -2*e^(-x^2)/sqrt(pi)""",
    'erfi': """The imaginary error function -i erf(i x).

    EXAMPLES::

        sage: erfi(0), erfi(1.0)
        (0, 1.65042575879754)
        sage: erfi(x).diff(x)
        2*e^(x^2)/sqrt(pi)""",
    'erfinv': """The inverse error function (real arguments in [-1, 1]).

    EXAMPLES::

        sage: erfinv(0), erfinv(0.5)
        (0, 0.476936276204470)
        sage: erfinv(x).diff(x)
        1/2*sqrt(pi)*e^(erfinv(x)^2)""",
    'exp_integral_e1': """The exponential integral E1(x) = int_x^oo e^(-t)/t dt (principal
    branch: complex for negative x).

    EXAMPLES::

        sage: exp_integral_e1(1.0)  # abs tol 1e-14
        0.219383934395520
        sage: exp_integral_e1(x).diff(x)
        -e^(-x)/x""",
    'Ei': """The exponential integral Ei(x) (also exp_integral_ei; real
    arguments).

    EXAMPLES::

        sage: Ei(1.0), Ei(-1.0)  # abs tol 1e-14
        (1.89511781635594, -0.219383934395520)
        sage: Ei(x).diff(x)
        e^x/x""",
    'dilog': """The dilogarithm Li_2(x) (polylog(2, x)); on its cut x > 1 Sage's
    value, the limit from below.

    EXAMPLES::

        sage: dilog(1), dilog(-1), dilog(0.5)
        (1/6*pi^2, -1/12*pi^2, 0.582240526465012)
        sage: dilog(x).diff(x)
        -log(-x + 1)/x""",
    'polylog': """The polylogarithm Li_s(x) = sum_(k >= 1) x^k/k^s (numerical values
    for integer orders s).

    EXAMPLES::

        sage: polylog(2, x), polylog(1, x), polylog(3, 1)
        (dilog(x), -log(-x + 1), zeta(3))
        sage: polylog(3, 0.5)
        0.537213193608040
        sage: polylog(3, x).diff(x)
        dilog(x)/x""",
    'lambert_w': """The Lambert W function: lambert_w(x), the principal branch, or
    lambert_w(k, x), the branch k.

    EXAMPLES::

        sage: lambert_w(0), lambert_w(e), lambert_w(1)
        (0, 1, lambert_w(1))
        sage: lambert_w(1.0), lambert_w(-1, -0.1)
        (0.567143290409784, -3.57715206395730)
        sage: lambert_w(x).diff(x)
        lambert_w(x)/(x*lambert_w(x) + x)""",
    'elliptic_kc': """The complete elliptic integral of the first kind K(m) (parameter m;
    numerical values for m < 1).

    EXAMPLES::

        sage: elliptic_kc(0), elliptic_kc(0.5)
        (1/2*pi, 1.85407467730137)""",
    'elliptic_ec': """The complete elliptic integral of the second kind E(m) (parameter
    m; numerical values for m <= 1).

    EXAMPLES::

        sage: elliptic_ec(0), elliptic_ec(1), elliptic_ec(0.5)
        (1/2*pi, 1, 1.35064388104768)
        sage: elliptic_ec(x).diff(x)
        1/2*(elliptic_ec(x) - elliptic_kc(x))/x""",
    'sgn': """The sign: -1, 0 or 1 (also sign).

    EXAMPLES::

        sage: sgn(-3)
        -1
        sage: sgn(0)
        0
        sage: sgn(2.5)
        1""",
    'heaviside': """The Heaviside step function: 1 for x > 0, 0 for x < 0.

    EXAMPLES::

        sage: heaviside(2)
        1
        sage: heaviside(-1)
        0""",
    'arg': """The argument of a complex number, in (-pi, pi]: exact for an exact number
    the engine decides, symbolic otherwise, a real number for a real one.

    EXAMPLES::

        sage: arg(-2), arg(3), arg(1 + I), arg(-I), arg(-2.5)
        (pi, 0, 1/4*pi, -1/2*pi, 3.14159265358979)
        sage: var('a'); arg(a), arg(pi), n(arg(1 + 2*I)), (arg(a)*x).subs(a=-3)
        a
        (arg(a), arg(pi), 1.10714871779409, pi*x)""",
    'dirac_delta': """Dirac's delta: 0 away from 0; the derivative of heaviside(x), and half that of sgn(x).

    EXAMPLES::

        sage: dirac_delta(1), dirac_delta(pi), dirac_delta(0)
        (0, 0, dirac_delta(0))
        sage: diff(sgn(x), x), diff(heaviside(2*x + 1), x), diff(floor(x), x)
        (2*dirac_delta(x), 2*dirac_delta(2*x + 1), diff(floor(x), x))
        sage: integrate(dirac_delta(2*x + 1), x), integrate(diff(sgn(x), x), x, -1, 1)
        (1/2*heaviside(2*x + 1), 2)""",
}


_functions = {}


def _register(names, numeric=None):
    f = _function(names[0], numeric)
    f.__doc__ = _FUNCTION_DOCS.get(names[0])
    for n in names:
        _functions[n] = f
    return f


sin = _register(["sin"], _m.sin)
cos = _register(["cos"], _m.cos)
tan = _register(["tan"], _m.tan)
cot = _register(["cot"], lambda t: 1 / _m.tan(t))
sec = _register(["sec"], lambda t: 1 / _m.cos(t))
csc = _register(["csc"], lambda t: 1 / _m.sin(t))
asin = arcsin = _register(["arcsin", "asin"], _m.asin)
acos = arccos = _register(["arccos", "acos"], _m.acos)
atan = arctan = _register(["arctan", "atan"], _m.atan)
acot = arccot = _register(["arccot", "acot"], lambda t: _m.atan(1 / t))
asec = arcsec = _register(["arcsec", "asec"], lambda t: _m.acos(1 / t))
acsc = arccsc = _register(["arccsc", "acsc"], lambda t: _m.asin(1 / t))
atan2 = arctan2 = _register(["arctan2", "atan2"], _m.atan2)
sinh = _register(["sinh"], _m.sinh)
cosh = _register(["cosh"], _m.cosh)
tanh = _register(["tanh"], _m.tanh)
coth = _register(["coth"], lambda t: 1 / _m.tanh(t))
sech = _register(["sech"], lambda t: 1 / _m.cosh(t))
csch = _register(["csch"], lambda t: 1 / _m.sinh(t))
asinh = arcsinh = _register(["arcsinh", "asinh"], _m.asinh)
acosh = arccosh = _register(["arccosh", "acosh"], _m.acosh)
atanh = arctanh = _register(["arctanh", "atanh"], _m.atanh)
exp = _register(["exp"], _m.exp)
_log1 = _register(["log", "ln"], _m.log)
_floor_sym = _register(["floor"], _m.floor)
_ceil_sym = _register(["ceil", "ceiling"], _m.ceil)


def _minus_one(r):
    """r, or -1 if r is (x - y)/(y - x)."""
    if r._s.startswith("M2{P{A"):
        a, b = r.operands()
        if (1 / a + b)._s in ("n0/1;", "f0;"):
            return _expr(-1)
    return r


def _integer_if_constant(r, which):
    # Sage's floor/ceil of an exact constant is an Integer (floor(sqrt(1073)) is 32 in ZZ, so
    # range() takes it); a symbolic argument stays symbolic (floor(y))
    if _is_symbolic_function(r):
        c = _integer_if_constant(r._expr, which)
        return r._wrap(c)
    if not isinstance(r, Expression):
        return r
    if r.is_integer():
        return r.pyobject()
    ops = r.operands()
    if len(ops) != 1 or r.variables() or not isinstance(ops[0], Expression):
        return r
    # a constant the engine left unevaluated (floor(sqrt(2)*10^20)): refine an interval until
    # both of its ends give the same floor (ceil), as Sage does.  Within 2^-200 of an integer
    # try a proof before more bits: floor(log(1000)/log(10)) is 3, floor(tanh(60)) 0
    from sage_all import Integer, RealIntervalField
    from _sage_constants import _real_throughout, _whole
    c = ops[0]

    def refined(*precisions):
        for bits in precisions:
            try:
                iv = RealIntervalField(bits)(c)
            except (TypeError, ValueError, ArithmeticError, NotImplementedError, MemoryError):
                # (a function without an interval, one too large for the memory, exp(-10^20), or a
                # non-real constant: floor(4*I + 3) stays symbolic, as in Sage)
                return None
            lo, hi = iv.lower(), iv.upper()
            a, b = (lo.floor(), hi.floor()) if which == "floor" else (lo.ceil(), hi.ceil())
            if a == b:
                return a

    n = refined(64, 256)
    if n is None:
        n = _whole(c, which) if _real_throughout(c) else None
        n = refined(1024, 4096, 16384) if n is None else Integer(n)
    return r if n is None else n


def floor(*args, **kwds):
    """The floor: an Integer for a number or an exact constant, else the symbolic floor(x).

    EXAMPLES::

        sage: floor(sqrt(1073)), floor(pi), floor(-7/2), floor(1.5), floor(log(10^6, 2))
        (32, 3, -4, 1, 19)
        sage: floor(sqrt(2) * 10^20), floor(sqrt(10^40 + 1))
        (141421356237309504880, 100000000000000000000)
        sage: floor(sqrt(1073)).parent(), list(range(1, floor(sqrt(10)) + 1))
        (Integer Ring, [1, 2, 3])
        sage: var('y'); floor(y)
        y
        floor(y)
    """
    # (*args, **kwds: the signature the Core API recorded for the registered function; the
    # arguments bind as Sage's Function_floor.__call__(x, **kwds): _floor_ceil_bind)
    if len(args) == 1 and not kwds and type(args[0]).__name__ == "NumberFieldElement":
        return args[0].floor()
    if len(args) == 1 and not kwds and _on_real_axis(args[0]):
        return args[0].real().floor()
    return _integer_if_constant(_floor_sym(*args, **kwds), "floor")


def _on_real_axis(z):
    """Whether z is a finite number of CC or ComplexField(p) with the imaginary part 0."""
    return type(z).__name__ in ("ComplexNumber", "_WideComplex", "ComplexNumberMP") and z.imag() == 0 and z.real() - z.real() == 0


def ceil(*args, **kwds):
    """The ceiling: an Integer for a number or an exact constant, else the symbolic ceil(x).

    EXAMPLES::

        sage: ceil(sqrt(2 * 1073)) - 1, ceil(pi), ceil(-sqrt(2)), ceil(1.5)
        (46, 4, -1, 2)
        sage: var('y'); ceil(y + 1)
        y
        ceil(y + 1)
    """
    # (*args, **kwds: the signature the Core API recorded for the registered function; the
    # arguments bind as Sage's Function_ceil.__call__(x, **kwds): _floor_ceil_bind)
    if len(args) == 1 and not kwds and type(args[0]).__name__ == "NumberFieldElement" and args[0]._K._n > 2 and args[0]._K._real_embedding():
        return args[0].ceil()  # (by the field's embedding, NumberField(f, 'a', embedding=z))
    if len(args) == 1 and not kwds and _on_real_axis(args[0]):
        return args[0].real().ceil()
    return _integer_if_constant(_ceil_sym(*args, **kwds), "ceil")


ceiling = ceil
def _register_special(names, nargs=(1,)):
    f = _special_function(names[0], nargs)
    f.__doc__ = _FUNCTION_DOCS.get(names[0])
    for n in names:
        _functions[n] = f
    return f


gamma = _register_special(["gamma"])
erf = _register_special(["erf"])
psi = _register_special(["psi"], (1, 2))
log_gamma = _register_special(["log_gamma"])
zeta = _register_special(["zeta"])
zetaderiv = _register_special(["zetaderiv"], (2,))
hurwitz_zeta = _register_special(["hurwitz_zeta"], (2,))
beta = _register_special(["beta"], (2,))
erfc = _register_special(["erfc"])
erfi = _register_special(["erfi"])
erfinv = _register_special(["erfinv"])
exp_integral_e1 = _register_special(["exp_integral_e1"])
Ei = exp_integral_ei = _register_special(["Ei", "exp_integral_ei"])
dilog = _register_special(["dilog"])
polylog = _register_special(["polylog"], (2,))
lambert_w = _register_special(["lambert_w"], (1, 2))
elliptic_kc = _register_special(["elliptic_kc"])
elliptic_ec = _register_special(["elliptic_ec"])
sgn = sign = _register(["sgn", "sign"], _sgn)
heaviside = _register(["heaviside"], lambda t: 1.0 if t > 0 else 0.0)


def _arg_float(t):
    import cmath
    return cmath.phase(t)


# (not in _functions: function('arg') stays a new undefined function, as in
# Sage and before arg was defined)
_arg_sym = _function("arg", _arg_float)
_arg_sym.__doc__ = _FUNCTION_DOCS.get("arg")


def arg(*args, **kwds):
    # (*args, **kwds: the signature the Core API recorded for the registered function; an
    # element of RDF answers in RDF by its sign, -0.0 giving 0.0, as Sage's RDF(-0.0).arg())
    if len(args) == 1 and not kwds:
        z = args[0]
        # (an element of RDF or CDF exists only once _sage_rdf is loaded: not imported
        # here, so a plain arg(x) doesn't fetch that module)
        rdf = _sys.modules.get("_sage_rdf")
        if rdf is not None and isinstance(z, rdf.RealDoubleElement) and z == z:
            return z.parent()(_m.pi if z < 0 else 0.0)
        if rdf is not None and isinstance(z, rdf.ComplexDoubleElement):
            return z.arg()
        if type(z) is complex and z == 0:
            # (a Python complex zero's argument is 0.0 whatever its signs, as Sage's)
            return 0.0
        if type(z).__name__ == "RealNumberMP":
            # (an element of RealField(p): pi for a negative sign, -0.0 and -oo included,
            # else 0, in its field; NaN's is NaN; as Sage's)
            P = z._R
            return z if z._special == "nan" else (P.pi() if z._signbit() else P(0))
    return _arg_sym(*args, **kwds)


arg.__doc__ = _arg_sym.__doc__


# (the built-in functions that operator() returns but function(name) does not:
# arg(x).operator() is arg, so terms match by their operator, while
# function('arg') stays a new undefined function, as in Sage)
_OPERATORS = {"arg": arg}


def _dirac_float(t):
    if t == 0:
        raise ValueError("dirac_delta(0)")
    return 0.0


dirac_delta = _register(["dirac_delta"], _dirac_float)


def _small_int(v):
    """v as a Python int if it is an exact integer (int, Integer or an
    integer expression), else None."""
    if isinstance(v, bool) or isinstance(v, (float, complex)):
        return None
    if isinstance(v, int):
        return int(v)
    try:
        e = _expr(v)
    except TypeError:
        return None
    w = _py_number(e._s)
    if w is not None and not _inexact(w) and w == int(w):
        return int(w)
    return None


def _chebyshev_value(k, x, second, one):
    # Degree doubling keeps the argument intact and avoids cancellation
    # between large monomials. Only adjacent degrees at each level are needed.
    values = {0: one, 1: 2 * x if second else x}

    def value(j):
        if j not in values:
            h = j // 2
            a = value(h)
            if second:
                b = value(h - 1)
                values[j] = 2 * a * (x * a - b) if j % 2 else a * a - b * b
            else:
                values[j] = 2 * a * value(h + 1) - x if j % 2 else 2 * a * a - 1
        return values[j]

    return value(k)


def _chebyshev_sum(k, x, second):
    """The sum of the powers of x, or of 2*x for an x with decimals, as Sage; for a degree k of at least 1."""
    decimals = _has_float(x)
    t, c, total = 2 * x if decimals else x, _Fraction(1) if second else _Fraction(1, 2), 0
    for j in range(k // 2 + 1):
        # (T_k: k/(2(k - j)) binomial(k - j, j); U_k: binomial(k - j, j); with alternating signs)
        d = k - 2*j
        total = total + (c * (1 if decimals else 2**d)) * (t**d if d else 1)
        c = -c * d * (d - 1) / ((j + 1) * ((k - j) if second else (k - j - 1) or 1))
    return total


def _chebyshev(n, x, second):
    name = "chebyshev_U" if second else "chebyshev_T"
    if _is_symbolic_function(n):
        n = n._expr  # (a number: its arguments are not the value's)
    r = _lifted(_chebyshev, (n, x, second))
    if r is not None:
        return r
    k = _small_int(n)
    exact = isinstance(x, (int, _Fraction)) and not isinstance(x, bool)
    if k is None or k < 0 or not (exact or isinstance(x, Expression) or _is_poly(x)):
        raise NotImplementedError("%s needs a nonnegative integer degree and a polynomial, exact or symbolic argument" % name)
    from _sage_poly import _admit_terms
    _admit_terms(k * (max(0, x.degree()) if _is_poly(x) else 1) + 1, name)
    a = x.parent()(1) if hasattr(x, "parent") else 1
    if not k:
        return a
    if isinstance(x, Expression) and _py_number(x._s) is None and k < 32:
        return _chebyshev_sum(k, x, second)
    if not _is_poly(x):
        # (from degree 32 on Sage keeps a symbolic result in this form too, which stays accurate at a decimal number)
        return _chebyshev_value(k, x, second, a)
    b = 2 * x if second else x
    for _ in range(1, k):
        a, b = b, 2 * x * b - a
    return b


def chebyshev_T(n, x):
    """The Chebyshev polynomial of the first kind, T_0 = 1, T_1 = x."""
    return _chebyshev(n, x, False)


def chebyshev_U(n, x):
    """The Chebyshev polynomial of the second kind, U_0 = 1, U_1 = 2*x."""
    return _chebyshev(n, x, True)


def bessel_I(n, x):
    """Modified Bessel function of the first kind, symbolic at exact arguments."""
    from _sage_real import RealNumberMP
    from _sage_rdf import RDF, RealDoubleElement
    symbolic = isinstance(n, Expression) or isinstance(x, Expression)
    if isinstance(x, Expression):
        x = _py_number(x._s)
    double_order = isinstance(n, RealDoubleElement) and n.is_integer()
    k = int(n) if double_order else _small_int(n)
    if k is None or not isinstance(x, (int, _Fraction, float, RealNumberMP)):
        raise NotImplementedError("bessel_I needs an integer order and a real number")
    if x == 0 and ((symbolic and k != 0) or (not _inexact(x) and not double_order)):
        from sage_all import Integer
        return _expr(int(k == 0)) if symbolic else Integer(int(k == 0))
    value = _one("fun", _BESSEL_I, _expr(k)._s, _expr(x)._s)
    if _inexact(x) or double_order:
        # Keep an exact argument through evaluation. Only round the result.
        prec = x.prec() if isinstance(x, RealNumberMP) else 53
        if isinstance(x, RealDoubleElement) or (double_order and prec >= 53):
            value = RDF(value.n(53))
        elif type(x) is float:
            value = (RDF if symbolic else float)(value.n(53))
        else:
            value = value.n(prec)
    return _expr(value) if symbolic else value


def _rebuild_bessel(args):
    if len(args) != 2:
        raise TypeError("bessel_I takes two arguments")
    n, x = args
    if n._names() or x._names():
        return _one("fun", _BESSEL_I, n._s, x._s)
    return bessel_I(n, x)


_OPERATORS[_BESSEL_I] = bessel_I
_BUILTIN_CALLS = {"fun:" + _BESSEL_I: _rebuild_bessel}


def _legendre_poly(k, t):
    """P_k(t), by (j + 1) P_(j+1) = (2j + 1) t P_j - j P_(j-1)."""
    p0, p1 = _expr(1), t
    if k == 0:
        return p0
    for j in range(1, k):
        p0, p1 = p1, (((2 * j + 1) * t * p1 - j * p0) / (j + 1)).expand()
    return p1


def legendre_P(n, x):
    """The Legendre polynomial P_n(x) (DLMF 18.3): a polynomial for an
    integer n (P_(-n-1) = P_n), a number at a number x, the unevaluated
    legendre_P(n, x) for a symbolic n.  Floats from lib/_special.py.

    EXAMPLES::

        sage: legendre_P(4, x)
        35/8*x^4 - 15/4*x^2 + 3/8
        sage: legendre_P(5, 1/2), legendre_P(3, 2.0)
        (23/256, 17.0000000000000)
        sage: legendre_P(3, x).diff(x)
        15/2*x^2 - 3/2
    """
    r = _lifted(legendre_P, (n, x))
    if r is not None:
        return r
    k = _small_int(n)
    if k is None:
        if _numeric_arg(n) and _numeric_arg(x):
            raise NotImplementedError("legendre_P of a non-integer degree is not available in sagebrush yet")
        return _one("fun", "legendre_P", _expr(n)._s, _expr(x)._s)
    if k < 0:
        k = -k - 1
    if _numeric_arg(x):
        v = _sf.legendre_p(k, complex(x) if isinstance(x, complex) else float(x))
        if isinstance(v, complex):
            from _sage_matrix import ComplexNumber
            return ComplexNumber(v.real, v.imag)
        from _sage_lang import RealNumber
        return RealNumber(v)
    r = _legendre_poly(k, _expr(x))
    if not isinstance(x, Expression) and not _is_poly(x):
        v = _py_number(r._s)
        if v is not None:
            return v
    return r


def _legendre_neg_order(k, mu, x):
    """P_k^(-mu)(x) for an integer mu > k >= 0, where it is not 0: DLMF 14.3.1,
    ((1 - x)/(1 + x))^(mu/2) / mu! F(k + 1, -k; mu + 1; (1 - x)/2), whose
    hypergeometric series ends at the term (1 - x)^k (P_0^(-1)(x) =
    sqrt((1 - x)/(1 + x)))."""
    import math
    from fractions import Fraction
    if isinstance(x, (float, complex)):
        if isinstance(x, complex) or not -1 < x <= 1:
            raise NotImplementedError("gen_legendre_P(%d, %d, x) at a number x outside (-1, 1] is not available in sagebrush yet" % (k, -mu))
        if k > 2000:
            raise NotImplementedError("gen_legendre_P of degree above 2000 at a number is not available in sagebrush yet")
        # The series alternates and cancels (gen_legendre_P(30, -31, -0.99)
        # is 2.6e-16 from terms near 1), so it is summed exactly, at the
        # exact rational the float x is.  q = w^floor(mu/2) F / mu! is split
        # exactly as Q 2^e with 1/2 <= |Q| < 2; Q (and for an odd mu
        # Q sqrt(w)) is rounded in the normal range, and the scaling by 2^e
        # comes last, so a subnormal result is rounded once there instead
        # of losing digits in a subnormal q (gen_legendre_P(0, -883,
        # -0.9999) = 1.666e-321 was 1.398e-321): within a few units in the
        # last place.
        X = Fraction(x)
        t = (1 - X) / 2
        f, term = Fraction(0), Fraction(1)
        for i in range(k + 1):
            f += term
            term = term * (k + 1 + i) * (-k + i) / ((mu + 1 + i) * (i + 1)) * t
        w = (1 - X) / (1 + X)
        q = w ** (mu // 2) * f / math.factorial(mu)
        from _sage_lang import RealNumber
        if q == 0:
            return RealNumber(0.0)
        e = abs(q.numerator).bit_length() - q.denominator.bit_length()
        Q = q / 2 ** e if e >= 0 else q * 2 ** -e
        v = float(Q)
        if mu % 2:
            v *= math.sqrt(float(w))
        # v 2^e with one rounding, in steps of 2^-1000 that keep v normal
        # (and exact) until the last (the browser runtime's math.ldexp
        # rounds subnormal results to 0: ldexp(128.0, -1080) gave 0.0)
        while e < -1000 and v != 0:
            v, e = v * 2.0 ** -1000, e + 1000
        while e > 1000 and math.isfinite(v):
            v, e = v * 2.0 ** 1000, e - 1000
        try:
            v = v * 2.0 ** e
        except OverflowError:
            # 2.0 ** e itself overflows when a step above already made v
            # infinite and left e > 1023
            v = math.inf
        if v == 0 or not math.isfinite(v):
            raise NotImplementedError("gen_legendre_P(%d, %d, %r) is outside the double range" % (k, -mu, float(x)))
        return RealNumber(v)
    X = _expr(x)
    t = (1 - X) / 2
    f = _expr(0)
    for i in range(k + 1):
        c = Fraction(math.prod(range(k + 1, k + 1 + i)) * math.prod(range(-k, -k + i)), math.prod(range(mu + 1, mu + 1 + i)) * math.factorial(i))
        f = f + _expr(c) * t ** i
    r = ((1 - X) / (1 + X)) ** (_expr(mu) / 2) / math.factorial(mu) * f.expand()
    if not isinstance(x, Expression) and not _is_poly(x):
        v = _py_number(r._s)
        if v is not None:
            return v
    return r


def gen_legendre_P(n, m, x):
    """The associated Legendre function P_n^m(x) = (-1)^m (1 - x^2)^(m/2)
    d^m P_n(x)/dx^m (DLMF 14.7.8, with the Condon-Shortley phase (-1)^m,
    as Sage's gen_legendre_P) for integers n and m, and P_n^(-m) =
    (-1)^m (n - m)!/(n + m)! P_n^m; the unevaluated gen_legendre_P(n, m, x)
    for symbolic n or m.  Floats in [-1, 1] from lib/_special.py.

    EXAMPLES::

        sage: gen_legendre_P(2, 2, x)
        -3*x^2 + 3
        sage: gen_legendre_P(3, 3, x)
        -15*(-x^2 + 1)^(3/2)
        sage: gen_legendre_P(4, 2, 0.3)
        -2.52525000000000
        sage: gen_legendre_P(0, -101, RR(-0.9999999999999999))  # beyond the double range  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: gen_legendre_P(0, -101, -0.9999999999999999) is outside the double range
    """
    r = _lifted(gen_legendre_P, (n, m, x))
    if r is not None:
        return r
    k, j = _small_int(n), _small_int(m)
    if k is None or j is None:
        if all(_numeric_arg(a) or isinstance(a, int) for a in (n, m, x)):
            raise NotImplementedError("gen_legendre_P of a non-integer degree or order is not available in sagebrush yet")
        return _one("fun", "gen_legendre_P", _expr(n)._s, _expr(m)._s, _expr(x)._s)
    if k < 0:
        k = -k - 1
    if j < -k:
        return _legendre_neg_order(k, -j, x)
    if j > k:
        if isinstance(x, float):
            from _sage_lang import RealNumber
            return RealNumber(0.0)
        return _expr(0)
    if isinstance(x, float) and -1 <= x <= 1:
        from _sage_lang import RealNumber
        return RealNumber(_sf.assoc_legendre_p(k, j, float(x)))
    t = Expression(_sym_s("_t_legendre"))
    a = abs(j)
    d = _legendre_poly(k, t)
    for _ in range(a):
        d = d.diff(t)
    d = d.factor()
    # written as Sage writes it: -(x^2 - 1) for (1 - x^2) at even orders
    if a % 2 == 0:
        r = (-1) ** (a // 2 + a) * (t ** 2 - 1) ** (a // 2) * d
    else:
        r = (-1) ** a * (1 - t ** 2) ** (_expr(a) / 2) * d
    if j < 0:
        import math
        r = (-1) ** a * _expr(math.factorial(k - a)) / math.factorial(k + a) * r
    r = r.subs({t: _expr(x)})
    if isinstance(x, (float, complex)):
        return r.n()
    return r


def _log_of(v):
    # (the engine's logarithm of a negative real number has +I*pi, whatever the sign of its zero imaginary part, as
    # Sage's symbolic one; an element of CC or CDF and a Python complex read that sign: log(CC(-2).conjugate()) has -I*pi)
    r = _log1(v)
    if type(v).__name__ in ("ComplexNumber", "ComplexDoubleElement", "complex"):
        z = complex(v)
        if z.real < 0 and z.imag == 0 and _m.copysign(1, z.imag) < 0 and complex(r).imag > 0:
            # (log(CC(-1).conjugate()) comes from the field, with its sign)
            return r.conjugate()
    return r


def log(v, b=None, base=None, hold=False):
    """log(x), the natural logarithm; log(x, b) = log(x, base=b) = log(x)/log(b).

    EXAMPLES::

        sage: log(1), log(e), log(8, 2), log(x).diff(x), log(8, base=2)
        (0, 1, 3, 1/x, 3)

    An element of a finite field or of Z/nZ has its discrete logarithm::

        sage: log(GF(7)(2), GF(7)(4)), log(Mod(3, 7), 5)
        (2, 5)
    """
    if base is not None:
        if b is not None:
            raise TypeError("log() got both b and base")
        b = base
    if hold and b is None:
        return _functions["log"](v, hold=True)
    ff = _sys.modules.get("_sage_ff")
    if ff is not None and isinstance(v, (ff.IntegerMod, ff.FiniteFieldElement)):
        return v.log() if b is None else v.log(b)
    if b is None:
        return _log_of(v)
    if isinstance(v, int) and isinstance(b, int) and v > 0 and b > 1:
        # exact when v is a power of b (Sage: log(8, 2) = 3)
        k, t = 0, 1
        while t < v:
            t, k = t * b, k + 1
        if t == v:
            return k
    elif isinstance(v, _Fraction) and v._denominator == 1 or isinstance(b, _Fraction) and b._denominator == 1:
        # (a whole rational, as the norm of an ideal, is an integer here)
        return log(*(a._numerator if isinstance(a, _Fraction) and a._denominator == 1 else a for a in (v, b)))
    if _is_mp_real(v) and v < 0:
        return _negative_field_log(v, b)
    if type(v).__name__ == "RealDoubleElement" and v < 0:
        return _expr(v.log()) / _log1(b) if isinstance(b, Expression) and b.variables() else v.log(b)
    if type(v) is float and v < 0:
        return _negative_float_log(v, b)
    if isinstance(v, (int, _Fraction)) and v < 0:
        denominator = _negative_symbolic_log(b) if isinstance(b, (int, _Fraction)) and b < 0 else _log1(b)
        return _negative_symbolic_log(v) / denominator
    if _exp_in_own_field(v) and _is_real_element(v) and v > 0 and _numeric_base(b):
        # log(x, b) for a positive element x of RR, RDF or RealField(p) is
        # x.log(b), in x's field as Sage: log(RR(2), 10) is 0.301029995663981
        if _is_mp_real(v) and _is_mp_real(b) and b.prec() > v.prec():
            from _sage_real import _log_of_two_fields
            return _log_of_two_fields(v, b)
        return v.log(b)
    if _is_mp_real(v) and _zero_base(b):
        # log(x, 0) for x in RR or RealField(p) is log(x)/log(0) =
        # log(x)/(-infinity) as Sage: a signed zero in x's field for x > 0
        # (log(RR(2), 0) is -0.000000000000000), in its complex field for
        # x < 0, and NaN for x = 0
        return -(_log_of(v) * 0)
    if _exp_in_own_field(v) and _is_real_element(v) and (v == 0 or v != v) and _numeric_base(b):
        return v.log(b)  # (-+infinity or NaN, not -infinity/log(2))
    if not isinstance(b, bool) and not (_zero_base(b) or not isinstance(b, Expression) and b == 1):
        r = _complex_log_quotient(v, b)
        if r is not None:
            return r
    lv = _log1(v)
    if type(lv) is not int and isinstance(lv, float) and lv == -_INF and _numeric_base(b) and not _zero_base(b):
        # (log(0.0, 2) is -infinity, log(0.0, 1/2) +infinity)
        c = complex(_log1(b))
        if c.real and not c.imag:
            return lv if c.real > 0 else -lv
    if type(lv).__name__ in ("ComplexNumber", "ComplexDoubleElement") and _numeric_base(b):
        # (a complex logarithm in CC or CDF: log(b) in that field too, as Sage's
        # log(RR(-2), 10) is 0.301029995663981 + 1.36437635384184*I, not over log(10))
        return lv / lv.parent()(_log1(b))
    return lv / _upper_log(b)


def _complex_log_quotient(v, b):
    """log(v, b) for v in CDF, CC or ComplexField(p), or one Python complex
    over another, as Sage takes it; None for any other v.  In CDF it is the
    quotient of the field's two logarithms, which read the sign of a zero
    imaginary part; so it is in CC when b is a positive real number.  Any
    other base makes it the quotient of symbolic logarithms, where a negative
    number has +I*pi."""
    kind = type(v).__name__
    if kind == "complex" and isinstance(b, complex) and b not in (0, 1):
        # (two Python complex numbers: Python's logarithms)
        import cmath
        return cmath.log(v) / cmath.log(b)
    if kind not in ("ComplexNumber", "_WideComplex", "ComplexNumberMP", "ComplexDoubleElement"):
        return None
    if isinstance(b, Expression) and (_call("number", b._s)[0] and "z" not in b._s and "/1;" in b._s or _FLOAT_TOKEN.match(b._s)):
        b = b.pyobject()
    if kind == "ComplexDoubleElement":
        if isinstance(b, Expression) and b.variables():
            return _expr(_upper_log(v)) / _log1(b)
        from _sage_rdf import ComplexDoubleElement, _cdiv
        c = _exact_pair(b)
        if c is not None and v and _m.isfinite(v._z.real) and _m.isfinite(v._z.imag):
            import _sage_cc53
            return ComplexDoubleElement._of(complex(*_sage_cc53.cdf_log_base((v._z.real, v._z.imag), c)))
        w = _negative_symbolic_log(b) if isinstance(b, (int, _Fraction)) and b < 0 else _log_of(b)
        if not v and not complex(w).imag and complex(w).real:
            # (log(CDF(0), 2) is -infinity, no NaN beside it)
            return ComplexDoubleElement._of(complex(_m.copysign(_INF, -complex(w).real), 0))
        return ComplexDoubleElement._of(_cdiv(complex(_log_of(v)), complex(w)))
    if isinstance(b, complex) and not b.imag:
        b = b.real if b.real > 0 else b
    elif type(b).__name__ in ("ComplexNumber", "_WideComplex", "ComplexNumberMP", "ComplexDoubleElement") and b.imag() == 0 and b.real() > 0:
        b = b.real()
    if not isinstance(b, (Expression, complex)) and _is_real_element(b) and b > 0:
        if _is_mp_real(b) and b.prec() > v.prec():
            from _sage_real import _log_of_two_fields
            return _log_of_two_fields(v, b, below=True)
        return v.log(b)
    if not isinstance(b, (Expression, complex)) and _exp_in_own_field(b) and _is_real_element(b) and b < 0:
        from sage_all import CC, CDF, ComplexField
        if type(b).__name__ == "RealDoubleElement" and v.prec() > 53:
            # (more bits meet RDF in CDF)
            return CDF(_complex_log_quotient(v, CC(b)))
        b = ComplexField(b.parent().precision())(b)
    if type(b).__name__ in ("ComplexNumber", "_WideComplex", "ComplexNumberMP") and b and v:
        if v.prec() != b.prec():
            from _sage_real import _log_of_two_fields
            return _log_of_two_fields(v, b)
        # (a negative number of either sign of zero has the logarithm above the cut)
        v, b = (z.parent()(z.real()) if z.imag() == 0 else z for z in (v, b))
        return v.log(b)
    r = _upper_log(v)
    return (_expr(r) if isinstance(b, (int, _Fraction, Expression)) else r) / _upper_log(b)


def _exact_pair(b):
    """The two parts of an integer, fraction or finite pair of doubles b, not 0 or 1, for _sage_cc53.py: floats, or
    (sign, m, e) for sign*m*2^e; None for any other b. A fraction is taken to 320 bits, and next to 1 its distance from 1 is."""
    if isinstance(b, bool) or b == 0 or b == 1:
        return None
    if isinstance(b, (int, _Fraction)):
        n, d = abs(b.numerator), b.denominator
        k = 0 if d == 1 else max(0, 320 + d.bit_length() - n.bit_length() + max(0, d.bit_length() - abs(n - d).bit_length()))
        return (1 if b > 0 else -1, (n << k) // d, -k), 0.0
    if type(b).__name__ in ("RealDoubleElement", "ComplexDoubleElement", "RealNumber", "ComplexNumber", "float", "complex"):
        b = complex(b)
        return (b.real, b.imag) if _m.isfinite(b.real) and _m.isfinite(b.imag) else None
    return None


def _upper_log(w):
    """log(w) with +I*pi for a negative number w whatever the sign of its zero
    imaginary part, as in Sage's symbolic ring."""
    r = _log_of(w)
    if type(w).__name__ in ("ComplexNumber", "ComplexNumberMP", "ComplexDoubleElement", "complex"):
        re, im = (w.real, w.imag) if isinstance(w, complex) else (w.real(), w.imag())
        if im == 0 and re < 0 and complex(r).imag < 0:
            return r.conjugate()
    return r


def _negative_symbolic_log(v):
    return I * pi + _log1(-v)


def _negative_float_log(v, b):
    import cmath
    from _sage_lang import _rr_mp
    from _sage_matrix import ComplexNumber
    from _sage_rdf import ComplexDoubleElement, RDF
    from _sage_real import ComplexNumberMP, RealNumberMP, _negative_real_log

    if isinstance(b, ComplexDoubleElement):
        return RDF(v).log(b)
    if isinstance(b, (ComplexNumber, ComplexNumberMP)):
        return _negative_real_log(_rr_mp()(v)) / _upper_log(b)
    if isinstance(b, RealNumberMP) and b._R._prec < 53:
        return _negative_real_log(b._R(v), b)
    if b == 1:
        raise ValueError("power::eval(): division by zero")
    z = cmath.log(complex(v))
    if isinstance(b, (float, complex, RealNumberMP)):
        c = complex(b)
        if c == 0:
            return complex(float("nan"), float("nan"))
        return z * (1 / cmath.log(c))
    if isinstance(b, (int, _Fraction)) and b == 0:
        return 0
    denominator = _negative_symbolic_log(b) if isinstance(b, (int, _Fraction)) and b < 0 else _log1(b)
    return _expr(z) / denominator


def _negative_field_log(v, b):
    from _sage_lang import RealNumber, _rr_mp
    from _sage_matrix import ComplexNumber
    from _sage_rdf import ComplexDoubleElement
    from _sage_real import ComplexNumberMP, _negative_real_log

    x = _rr_mp()(v) if isinstance(v, RealNumber) else v
    if isinstance(b, Expression) or (isinstance(b, (int, _Fraction)) and b < 0):
        if isinstance(b, Expression):
            # (log(x, b) tries Sage's x.log(b) first: a numeric base it takes,
            # _sage_real._symbolic_log_base, gives the field's logarithm)
            try:
                return _negative_real_log(x, b)
            except TypeError:
                pass
        if x._R._prec != 53:
            raise NotImplementedError("symbolic logarithms of negative RealField elements at this precision are not available")
        denominator = _log1(b) if isinstance(b, Expression) else _negative_symbolic_log(b)
        return _expr(_negative_real_log(x)) / denominator
    if isinstance(b, (complex, ComplexNumberMP, ComplexDoubleElement)):
        re, im = (b.real, b.imag) if isinstance(b, complex) else (b.real(), b.imag())
        if im == 0 and not re < 0:
            b = re
        else:
            b = b if isinstance(b, (ComplexNumber, ComplexNumberMP)) else ComplexNumber(re, im)
            return _negative_real_log(x) / _upper_log(b)
    if (_is_mp_real(b) or isinstance(b, float)) and -_INF < b < 0:
        y = _rr_mp()(b) if isinstance(b, float) else b
        return _negative_real_log(x) / _negative_real_log(y)
    return _negative_real_log(x, b)


def _is_real_element(v):
    return not any(c.__name__ in ("ComplexNumber", "ComplexNumberMP", "ComplexDoubleElement") for c in type(v).__mro__)


def _numeric_base(b):
    """Whether the base b of log(x, b) is a positive number other than 1: an
    int, a rational or an element of a real field, or the constant e (a base
    1 or negative keeps log(x)/log(b), as before)."""
    if isinstance(b, Expression):
        return b._s == "ce"
    return (isinstance(b, (int, _Fraction)) or (_exp_in_own_field(b) and _is_real_element(b))) and b > 0 and b != 1


def _is_mp_real(v):
    return any(c.__name__ in ("RealNumber", "RealNumberMP") for c in type(v).__mro__)


def _zero_base(b):
    """Whether the base b of log(x, b) is zero: an int, a rational or an
    element of a real field."""
    return (isinstance(b, (int, _Fraction)) or (_exp_in_own_field(b) and _is_real_element(b))) and b == 0


ln = log


_MARK = "\x1d"   # (engine/sym's MARK)


class NewSymbolicFunction:
    """The undefined function function(name) makes, called on its arguments.

    It is a function of its own even when its name is a built-in's, as in
    Sage, and so is one with another latex_name or nargs::

        sage: f = function('sin'); f(0), sin(f(0)), f == function('sin')
        (sin(0), sin(sin(0)), True)
    """

    def __init__(self, key):
        # (key: the name the engine carries, "f", "@sin", "f<mark>2", "f<mark>0<mark>F"; no
        # __name__, as in Sage: code here takes one for a built-in's)
        self._key = key
        name, nargs, latex = (key.split(_MARK, 2) + [None, None])[:3]
        self._nargs, self._latex_name = int(nargs or 0), latex
        self._name = name[1:] if name.startswith("@") else name

    def __call__(self, *args, **kw):
        _check_keywords(kw)
        if self._nargs and len(args) != self._nargs:
            raise TypeError("Symbolic function %s takes exactly %d arguments (%d given)" % (self, self._nargs, len(args)))
        r = _lifted(self, args)
        if r is None and self._key == "integrate" and len(args) in (2, 4):
            return _integral_again(args)
        return _one("fun", self._key, *[_argument(a)._s for a in args]) if r is None else r

    def name(self):
        """The name.

        EXAMPLES::

            sage: function('foo').name()
            'foo'
        """
        return self._name

    def number_of_arguments(self):
        """The number of arguments function() was given as nargs, 0 for any.

        EXAMPLES::

            sage: function('foo', nargs=2).number_of_arguments()
            2
        """
        return self._nargs

    def _latex_(self):
        return self._latex_name or self._name

    def __repr__(self):
        return self._name

    def __eq__(self, other):
        return isinstance(other, NewSymbolicFunction) and other._key == self._key

    def __hash__(self):
        return hash(self._key)


def _argument(v):
    """An argument of a formal function as an Expression: no text and no containers, as in Sage."""
    if not isinstance(v, (str, bytes)):
        try:
            return _operand(v)
        except TypeError:
            pass
    of = getattr(v, "parent", None)
    raise TypeError("cannot coerce arguments: no canonical coercion from %s to Symbolic Ring" % (of() if callable(of) else type(v),))


class FDerivativeOperator:
    """The operator of a formal derivative: f(x).diff(x).operator() is D[0](f)."""

    def __init__(self, function, parameter_set):
        self._f, self._parameter_set = function, [int(i) for i in parameter_set]

    def __call__(self, *args):
        """The derivative at args.

        EXAMPLES::

            sage: y = var('y'); d = function('f')(x, y).diff(y).operator(); d(x, 2), d(y, x)
            (D[1](f)(x, 2), diff(f(y, x), x))
        """
        nargs = self._f.number_of_arguments() if isinstance(self._f, NewSymbolicFunction) else 0
        if max(self._parameter_set) >= len(args):
            raise IndexError("tuple index out of range")
        if nargs and nargs != len(args):
            raise TypeError("Symbolic function %s takes exactly %d arguments (%d given)" % (self._f, nargs, len(args)))
        name = self._f._key if isinstance(self._f, NewSymbolicFunction) else self._f.name()
        idx = "".join(["%d," % i for i in self._parameter_set])
        ss = [_argument(a)._s for a in args]
        made = any(isinstance(s, _AlgebraicWire) for s in ss)
        if made:
            ss = [_atoms()._function_argument(s) for s in ss]
        text = "D%d:%s%d,%s%d%s" % (len(name.encode()), name, len(self._parameter_set), idx, len(args), "".join(["{%s}" % s for s in ss]))
        return Expression(_atoms()._with_atoms(text, _atoms()._atoms_in(ss)) if made else text)

    def __repr__(self):
        return "D[%s](%s)" % (", ".join(map(str, self._parameter_set)), self._f)

    def function(self):
        """The function that is differentiated.

        EXAMPLES::

            sage: function('f')(x).diff(x).operator().function()
            f
        """
        return self._f

    def change_function(self, new):
        """The same derivative of another function.

        EXAMPLES::

            sage: d = function('f')(x).diff(x, 2).operator(); d.change_function(function('g'))
            D[0, 0](g)
        """
        return FDerivativeOperator(new, self._parameter_set)

    def parameter_set(self):
        """The positions of the arguments it differentiates by, one for each derivative.

        EXAMPLES::

            sage: y = var('y'); function('f')(x, y).diff(x, y, y).operator().parameter_set()
            [0, 1, 1]
        """
        return self._parameter_set


def _formal_key(name):
    """The name the engine carries for function(name): marked where the plain
    name would be a built-in's (there or in this module)."""
    key = _call("formal_name", name)[0]
    ours = name in _functions or name in _OPERATORS or name in ("legendre_P", "gen_legendre_P")
    return "@" + key if key == name and ours else key


def _c_int(n):
    """n as the C int Sage takes it for, with its errors."""
    if isinstance(n, (str, bytes)) or not hasattr(n, "__int__") or isinstance(n, Expression) and n._s in _INFINITE:
        raise TypeError("an integer is required")
    n = int(n)
    if not -2 ** 31 <= n < 2 ** 31:
        raise OverflowError("value too large to convert to int")
    return n


def function(name, *, nargs=0, latex_name=None, **kwds):
    """function('f'): an undefined symbolic function f(x), also defined in __main__, as var() defines its
    variables; function('f g') gives a tuple of them.

    EXAMPLES::

        sage: f = function('f'); f(x)
        f(x)
        sage: f(x).diff(x)
        diff(f(x), x)
        sage: a, b = function('foo bar'); foo(2), bar(1)
        (foo(2), bar(1))

    It is never evaluated, whatever its name, and latex_name is how LaTeX
    writes it::

        sage: sin(0), function('sin')(0)
        (0, sin(0))
        sage: P = function('P', latex_name=r'\\Phi'); latex(P(x) + P(x).diff(x))
        \\Phi\\left(x\\right) + \\frac{\\partial}{\\partial x}\\Phi\\left(x\\right)

    Its options (nargs, latex_name, ...) are keywords only, as in Sage::

        sage: function('foo', 1, 'bar')
        Traceback (most recent call last):
        ...
        TypeError: ...
    """
    if not isinstance(name, str):
        raise TypeError("expect string as first argument")
    if latex_name is not None and not isinstance(latex_name, str):
        raise TypeError("Expected str, got %s" % type(latex_name).__name__)
    if latex_name and any(c in latex_name for c in "\x1d\x1e\x1f"):
        raise ValueError("latex_name contains a control character")
    names = name.replace(",", " ").split()
    nargs = _c_int(nargs)
    mark = "%s%d%s%s" % (_MARK, nargs, _MARK, latex_name) if latex_name is not None else "%s%d" % (_MARK, nargs) if nargs else ""
    out = [NewSymbolicFunction(_formal_key(n) + mark) for n in names]
    # (bound in __main__ only when the notebook's own code calls it, as Sage's interactive function() does: the
    # library's own calls (an unevaluated laplace(), an operator()) bind nothing there)
    import sys
    if _private is not None or sys._getframe(1).f_globals.get("__name__") == "__main__":
        bound = [(n, f) for n, f in zip(names, out) if isinstance(n, str) and n.isidentifier()]
        _bind_main([n for n, _ in bound], [f for _, f in bound])
    return out[0] if len(out) == 1 else tuple(out)


def _gaussian_expr(s):
    r = Expression(s)
    r._gaussian = True
    return r


pi = Expression("cp")
e = Expression("ce")
I = _gaussian_expr(_call("const", "I")[0])
i = I
oo = infinity = Infinity = Expression("c+")
euler_gamma = Expression("cg")
log2 = Expression("cl")
x = Expression(_sym_s("x"))


# ------------------------------------------------------------------ top-level calculus

class _Piecewise:
    """An expression on each of a collection of disjoint open intervals."""

    def __init__(self, parts, variable):
        self._parts = parts
        self._var = variable

    def __repr__(self):
        parts = ["%s|-->%s on (%s, %s)" % (self._var, f, a, b) for a, b, f in self._parts]
        return "piecewise(%s; %s)" % (", ".join(parts), self._var)

    def _piece(self, t):
        for a, b, f in self._parts:
            if a < t < b:
                return f
        raise ValueError("point %s is not in the domain" % t)

    def __call__(self, t=None, /, **kw):
        value = kw.pop(str(self._var), None)
        if t is None:
            t = value
        if t is None:
            return _Piecewise([(a, b, f.subs(**kw)) for a, b, f in self._parts], self._var)
        return self._piece(t).subs({self._var: t}, **kw)

    def integral(self, v, a, b):
        """Definite integral between two points of the open domain."""
        if _var_name(v) != str(self._var):
            raise NotImplementedError("piecewise integration requires the piecewise variable")
        self._piece(b)
        self._piece(a)
        if b < a:
            return -self.integral(v, b, a)
        return sum((integrate(f, v, max(a, lo), min(b, hi))
                    for lo, hi, f in self._parts if a < hi and lo < b), _expr(0))

    integrate = integral

    def fourier_series_partial_sum(self, N, L=None):
        """The real Fourier series through harmonic N, with period 2*L."""
        v = self._var
        width = max(b for a, b, f in self._parts) - min(a for a, b, f in self._parts)
        L = _expr(L) if L else width / 2
        periods = _py_number((width / (2 * L))._s)
        if periods is None or periods <= 0 or periods != int(periods):
            raise ValueError("the width of the domain of %s is not a multiple of the given period" % self)

        def coefficient(basis):
            total = _expr(0)
            for a, b, f in self._parts:
                term = f * basis
                value = integrate(term, v, a, b)
                if value._op()[0] == "fun:integrate":
                    # Reduce products and powers to single harmonics.
                    value = integrate(term.reduce_trig(), v, a, b)
                if value._op()[0] == "fun:integrate":
                    raise NotImplementedError("cannot evaluate this Fourier coefficient")
                total += value
            return total / width

        # Average over the whole domain, including all complete periods.
        total = coefficient(1)
        for k in range(1, int(N) + 1):
            angle = k * pi * v / L
            # Use the integral harmonic number for the quadrature so
            # exact bounds stay exact even when L was given as a float.
            harmonic = 2 * k * int(periods) * pi * v / width
            for trig in (cos, sin):
                total += 2 * coefficient(trig(harmonic)) * trig(angle)
        return total


def piecewise(function_pieces, var=None):
    """A piecewise function given by pairs ((left, right), expression).

    EXAMPLES::

        sage: h = piecewise([((-pi, 0), -1), ((0, pi), 1)], var=x)
        sage: h.fourier_series_partial_sum(2, pi)
        4*sin(x)/pi
    """
    parts = []
    for interval, f in function_pieces:
        if not isinstance(interval, tuple) or len(interval) != 2:
            raise NotImplementedError("piecewise supports open intervals given as pairs")
        a, b = map(_expr, interval)
        if not a < b or any(a < hi and lo < b for lo, hi, _ in parts):
            raise ValueError("piecewise needs disjoint intervals of positive length")
        if _is_symbolic_function(f):
            if var is None:
                var = f._args[0]
            f = f(var)
        elif callable(f) and not isinstance(f, Expression):
            if var is None:
                var = x
            f = f(var)
        f = _expr(f)
        if var is None and f.variables():
            var = f.variables()[0]
        parts.append((a, b, f))
    return _Piecewise(parts, x if var is None else var)


def symbolic_sum(f, v, a, b, algorithm=None, hold=False):
    """The sum of f for v from a to b (b may be oo): closed forms for
    polynomials (Faulhaber), geometric terms, binomial coefficients,
    1/k^s (zeta), x^k/k! (exponential); a direct sum for small numeric
    ranges; otherwise the sum stays unevaluated.  sum(f, v, a, b) calls
    it.  (In Sage symbolic_sum is not a global name: import it from
    sage.calculus.calculus, or call sum(f, v, a, b).)

    EXAMPLES::

        sage: from sage.calculus.calculus import symbolic_sum
        sage: var('k n')
        (k, n)
        sage: symbolic_sum(k, k, 1, n), symbolic_sum(k^2, k, 1, n)
        (1/2*n^2 + 1/2*n, 1/3*n^3 + 1/2*n^2 + 1/6*n)
        sage: symbolic_sum((1/3)^k, k, 0, oo), symbolic_sum(binomial(n, k), k, 0, n)
        (3/2, 2^n)
        sage: y = var('y'); symbolic_sum(binomial(n, k)*x^k*y^(n-k), k, 0, n)
        (x + y)^n
        sage: symbolic_sum(1/k^2, k, 1, oo), symbolic_sum(x^k/factorial(k), k, 0, oo)
        (1/6*pi^2, e^x)
        sage: symbolic_sum((-1)^k/(2*k + 1), k, 0, oo), symbolic_sum((-1)^(k + 1)/k, k, 1, oo)
        (1/4*pi, log(2))
        sage: symbolic_sum(1/(k*(k + 1)), k, 1, oo), symbolic_sum((-1)^k*x^(2*k + 1)/factorial(2*k + 1), k, 0, oo)
        (1, sin(x))
        sage: symbolic_sum(1/k, k, 1, oo)
        Traceback (most recent call last):
        ...
        ValueError: Sum is divergent.
        sage: symbolic_sum(1/(k + 2001)^2, k, 1, oo)  # sagebrush only
        sum(1/(k + 2001)^2, k, 1, +Infinity)
        sage: symbolic_sum(1/(k + 1500)^2 + 1/(k + 1500)^3, k, 1, oo)  # sagebrush only
        sum(1/(k + 1500)^2 + 1/(k + 1500)^3, k, 1, +Infinity)
        sage: symbolic_sum(1/(k - 3)^2, k, 1, oo)  # sagebrush only
        sum(1/(k - 3)^2, k, 1, +Infinity)
        sage: symbolic_sum(1/(k + 10^12)^2, k, 1, oo)  # sagebrush only
        sum(1/(k + 1000000000000)^2, k, 1, +Infinity)
        sage: symbolic_sum((-1)^k/k^2, k, 10^12, oo)  # sagebrush only
        sum((-1)^k/k^2, k, 1000000000000, +Infinity)

    An alternating sum with a polynomial part is not available yet (Sage
    10.10 gives und for this one, ind for (-1)^k*k^3 and "Sum is divergent."
    for (-1)^k*(k + 1))::

        sage: symbolic_sum((-1)^k*k^2/(k + 1), k, 1, oo)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: the sum of an alternating series with a polynomial part is not available in sagebrush yet
        sage: symbolic_sum((-1)^k*k, k, 1, oo)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: the sum of an alternating series with a polynomial part is not available in sagebrush yet

    So is an addition whose terms all alternate, with a polynomial part
    (Sage 10.10 answers `und`, undefined, for both)::

        sage: symbolic_sum((-1)^k*k + (-1)^k/k, k, 1, oo)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: the sum of an alternating series with a polynomial part is not available in sagebrush yet
        sage: symbolic_sum((-1)^k + (-1)^k/k, k, 1, oo)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: the sum of an alternating series with a polynomial part is not available in sagebrush yet

    An alternating constant diverges, however it is written; an addition
    whose terms don't all alternate is summed as usual (divergent here, or
    left unevaluated)::

        sage: symbolic_sum((-1)^k*(k + 1) - (-1)^k*k, k, 1, oo)
        Traceback (most recent call last):
        ...
        ValueError: Sum is divergent.
        sage: symbolic_sum((-1)^k*(k + 1) - (-1)^k*k - (-1)^k, k, 1, oo)
        0
        sage: symbolic_sum(k + 1/k, k, 1, oo)
        Traceback (most recent call last):
        ...
        ValueError: Sum is divergent.
        sage: r = symbolic_sum((-1)^k*k + k, k, 1, oo)
        sage: r.operands()[1:], bool(r.operands()[0] == (-1)^k*k + k)
        ([k, 1, +Infinity], True)

    The sum is over a, a + 1, and so on up to b. It is 0 when there is no
    such point, and a point where the summand has no value is an error::

        sage: symbolic_sum(k, k, 5, 1), symbolic_sum(k, k, 1/2, 5/2), symbolic_sum(k, k, 1, pi)
        (0, 9/2, 6)
        sage: symbolic_sum(k, k, n, n + 3/2), symbolic_sum(abs(k), k, -3, 3), symbolic_sum(1, k, 1, 10^100)
        (2*n + 1, 12, 10000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000)
        sage: symbolic_sum(1/k, k, -3, 3)  # sagebrush only
        Traceback (most recent call last):
        ...
        ValueError: the summand has no value at k = 0, which lies in the range

    With a float as the start, or in the summand, the terms are doubles,
    added from the first to the last; a float as the end only counts for the
    number of terms::

        sage: symbolic_sum(k, k, 0.5, 2.5), symbolic_sum(k, k, 1, 2.5)
        (4.5, 3)
        sage: symbolic_sum(k, k, 0.2, 1.2), symbolic_sum(0.1*k, k, 1, 10)
        (1.4, 5.500000000000001)
        sage: symbolic_sum(pi*k, k, 1.0, 3)
        6.0*pi

    From 2^61 terms on, a sum with a float end is the closed form in
    floats, as Sage's::

        sage: symbolic_sum(1, k, 0, 1e20), symbolic_sum(1, k, 1, 1e17)  # sagebrush only
        (1e+20, 100000000000000000)

    A sum from -oo is turned round, if it is known to converge::

        sage: symbolic_sum(2^k, k, -oo, 0)  # sagebrush only
        2
    """
    from _sage_sumrange import finished
    return finished(_symbolic_sum(f, v, a, b, algorithm, hold))


def _long_float_range(a, b):
    """Whether a and b, one of them a float, are a whole number of steps apart, 2^61 terms or more: Sage gives those sums
    by the closed form in floats, sum(1, k, 0, 1e20) is 1e+20."""
    if a._names() or b._names() or not any(t._s[:1] in "fdh" for t in (a, b)):
        return False
    import sage_all as _sa
    try:
        q = [_sa.QQ(_Fraction(float(t))) if t._s[:1] in "fdh" else _sa.QQ(t) for t in (a, b)]
    except (TypeError, ValueError, OverflowError):
        return False
    d = q[1] - q[0]
    return d.denominator() == 1 and d >= 2 ** 61 - 1


def _symbolic_sum(f, v, a, b, algorithm=None, hold=False):
    from _sage_sumrange import _doubles, check, sum_range
    f, v, a, b = _expr(f), _expr(v), _expr(a), _expr(b)
    check(v, a, b)
    if str(a) == str(b) and str(a) in ("+Infinity", "-Infinity"):
        # (one term, at an infinity: the summand's value there, as Maxima's, sum(k^2, k, -oo, -oo) is +Infinity,
        # sum(2^k, k, -oo, -oo) 0, sum(1, k, oo, oo) 1)
        vn = _var_name(v)
        r = f.limit(**{vn: a})
        if r._names() and "Infinity" in str(r):
            # (an infinite multiple of the other variables, as Sage refuses it: sum(x*k, k, -oo, -oo))
            raise RuntimeError("indeterminate expression: infinity * f(x) encountered.")
        return r
    if _long_float_range(a, b):
        r = _sum_closed(f, v, a, b) if _var_name(v) in f._names() else f * (b - a + 1)
        if r is not None:
            return r
    # The range is _sage_sumrange's: it answers empty and short sums, and
    # gives the rest as a sum from a to a last point b, or to oo.
    def closes(f):
        if f.is_polynomial(v):
            return True
        q = _geom_ratio(f, v)
        return q is not None and not (q - 1).is_trivial_zero()
    known, *found = sum_range(f, v, a, b, closes)
    if known == "value":
        return found[0]
    held = _doubles(f), v, _doubles(a), _doubles(b)
    if known == "held":
        return function("sum")(*held)
    f, a, b, finish = found
    r = _sum_closed(f, v, a, b)
    # (what has no closed form stays as it was given)
    return function("sum")(*held) if r is None else finish(r)


def _sum_closed(f, v, a, b):
    """A closed form of the sum of f over v = a, a + 1, ..., b, where b may be
    +Infinity (and a then -Infinity), or None."""
    vn = _var_name(v)
    inf = str(b) == "+Infinity"
    # binomial coefficients: sum binomial(n, k) x^k = (x + 1)^n
    r = _sum_binomial(f, v, a, b)
    if r is not None:
        return r
    # polynomials in v: Faulhaber
    if f.is_polynomial(v) and not inf:
        cs = f.list(v)
        tot = _expr(0)
        for j, c in enumerate(cs):
            if not c.is_trivial_zero():
                tot = tot + c * (_faulhaber(j, b) - _faulhaber(j, a - 1))
        return tot.expand()
    # geometric terms: f(v+1)/f(v) free of v
    q = _geom_ratio(f, v)
    if q is not None:
        fa = f.subs({v: a})
        if inf:
            # (a ratio with variables: as Sage under assume(abs(q) < 1), unless the assumptions show it to be 1 or
            # more, which _sage_sumrange has refused by now)
            if not q._names():
                from _sage_sumrange import size_against_one
                side = size_against_one(q)
                if side is None:
                    size = abs(complex(q.n()))
                    if abs(size - 1) < 1e-9:
                        return None   # (too close to 1 to tell: the sum stays as it is)
                    side = 1 if size > 1 else -1
                if side >= 0:
                    raise ValueError("Sum is divergent.")
            return (fa / (1 - q)).simplify_rational() if q._names() else fa / (1 - q)
        return ((fa * (q ** (b - a + 1) - 1)) / (q - 1)).simplify_rational()
    if inf and str(a) in ("0", "1"):
        r = _sum_special(f, v, a)
        if r is not None:
            return r
    if inf and a.is_integer():
        r = _sum_signed_rational(f, v, int(a))
        if r is None and str(a) == "0":
            r = _sum_trig_series(f, v)
        if r is not None:
            return r
    return None


def _geom_ratio(f, v, allow_factorial=False):
    """r when f = c*prod(b_i^(e_i)) with the b_i free of v and the e_i of
    degree 1 in v, so f(v+1) = r*f(v); with allow_factorial, a factor
    1/factorial(v) contributes 1/(v + 1).  None otherwise."""
    vn = _var_name(v)
    fs = f.operands() if f._op()[0] == "mul" else [f]
    r = _expr(1)
    for t in fs:
        if vn not in t._names():
            continue
        tag = t._op()[0]
        if tag == "pow":
            b, ex = t.operands()
            if allow_factorial and str(b) == "factorial(%s)" % vn and str(ex) == "-1":
                r = r / (v + 1)
                continue
            if vn in b._names() or not ex.is_polynomial(v) or ex.degree(v) != 1:
                return None
            r = r * b ** ex.coefficient(v, 1)
            continue
        return None
    return r


def _faulhaber(j, n):
    """sum_{k=1}^{n} k^j as a polynomial in n (Bernoulli numbers, B_1 = 1/2)."""
    import sage_all as _sa
    n = _expr(n)
    if j == 0:
        return n
    tot = _expr(0)
    for i in range(j + 1):
        B = _sa.bernoulli(i)
        if i == 1:
            B = -B
        tot = tot + _sa.binomial(j + 1, i) * B * n ** (j + 1 - i)
    return tot / (j + 1)


def _sum_binomial(f, v, a, b):
    """sum_{k=0}^{n} binomial(n, k) x^k (and its k-free multiples)."""
    t = f._op()
    s = str(f)
    if "binomial(" not in s or str(a) != "0":
        return None
    n = b
    from _sage_expr import _call
    import sage_all as _sa
    bk = _sa.binomial(n, v)
    q = (f / bk).simplify_rational()
    vn = _var_name(v)
    if vn not in q._names():
        return (q * 2 ** n)
    # q = c * A^k * B^(n-k), the ratio r = A/B: the sum is c*(A + B)^n.
    # Writing it as q(0)*(r + 1)^n would divide by B, which may vanish
    # where every term is defined (y = 0 in x^k*y^(n-k)).
    r = _geom_ratio(q, v)
    r = (q.subs({v: v + 1}) / q if r is None else r).simplify_rational()
    if vn not in r._names():
        A, B = r.numerator(normalize=False), r.denominator(normalize=False)
        q0 = q.subs({v: 0})
        if not B._names():
            return q0 * (r + 1) ** n
        c = (q0 / B ** n).simplify_rational()
        if not (set(n._names()) & set(c._names())):
            return c * (A + B) ** n
        # B^n is not a factor of q0: keep (r + 1)^n only when the k = 1
        # term already divides by B (x^k/y^k), so no domain is lost
        q1 = q.subs({v: 1}).simplify_rational()
        t = (q1.denominator(normalize=False) / B).simplify_rational()
        if not t.denominator(normalize=False)._names():
            return q0 * ((A + B) / B) ** n
    return None


def _sum_special(f, v, a):
    """1/k^s (k >= 1) and x^k/k! (k >= 0)."""
    import sage_all as _sa
    vn = _var_name(v)
    divergent = False
    # 1/k^s
    if str(a) == "1":
        lg = (f.subs({v: _sa.e}) if False else None)
        try:
            s_ = -(f.log().diff(v) * v).simplify_rational()
            if vn not in s_._names() and bool((f * v ** s_ - 1).simplify_rational() == 0):
                if s_.is_integer() and int(s_) <= 1:
                    # (1/k and k^2 gave zeta(1) = Infinity and zeta(-2) = 0;
                    # 1/sqrt(k) stays unevaluated, as in Sage)
                    divergent = True
                elif s_.is_numeric() and not bool(s_ > 1):
                    return None
                elif s_._names() and _at_most_one(s_):
                    # (assume(x == 2); sum(k^x, k, 1, oo) was zeta(-x), 0 there)
                    divergent = True
                else:
                    return _sa.zeta(s_)
        except Exception:
            pass
        if divergent:
            raise ValueError("Sum is divergent.")
    # c*x^k/k!: the ratio is x/(k+1)
    if str(a) == "0" and "factorial(" in str(f):
        q = _geom_ratio(f, v, allow_factorial=True)
        if q is not None:
            xk = (q * (v + 1)).simplify_rational()
            if vn not in xk._names():
                return f.subs({v: 0}) * _sa.exp(xk)
    return None


def _at_most_one(s):
    """Whether the assumptions show that s is a real number <= 1, where the sum of 1/k^s diverges."""
    equations = [(r.lhs(), r.rhs()) for r in _ASSUMPTIONS if isinstance(r, Expression) and r._op()[0] == "rel:Eq"]
    if equations:
        try:
            values = [s.subs(w) for w in _solved_assumptions(equations, "") if w]
            if values and all(not t._names() and _const_sign(t - 1) in (-1, 0) for t in values):
                return True
        except (ArithmeticError, RuntimeError, TypeError, ValueError, NotImplementedError):
            pass
    # (abs(x)^2 is real, and not negative, whatever x is)
    if "F9:conjugate" in s._s:
        # (x*conjugate(x) is abs(x)^2)
        xs = [Expression(_sym_s(n)) for n in s._names()]
        s = s.subs({_one("fun", "conjugate", x._s): abs(x) ** 2 / x for x in xs})
    names = _names_outside_parts(s)
    return all(_assumed_real(n) for n in names) and _implied("<=", s - 1, not names) is True


def _sign_power(f, v, other_powers=False):
    """(s, c, r) with f = c * s^v * r: s = 1 or -1 from a factor (-1)^(p v + q)
    (p, q integers), c = +-1, r the other factors; None if a factor is
    another power with v in its exponent (unless other_powers: then it is
    one of r's)."""
    vn = _var_name(v)
    s, c, rest = 1, 1, []
    for t in (f.operands() if f._op()[0] == "mul" else [f]):
        if t._op()[0] == "pow" and vn in t.operands()[1]._names():
            b, ex = t.operands()
            if str(b) != "-1" and other_powers:
                rest.append(t)
                continue
            if str(b) != "-1" or not ex.is_polynomial(v) or ex.degree(v) != 1:
                return None
            p, q = ex.coefficient(v, 1), ex.subs({v: 0})
            if not (p.is_integer() and q.is_integer()):
                return None
            s, c = s * (-1) ** (int(p) % 2), c * (-1) ** (int(q) % 2)
        else:
            rest.append(t)
    r = _expr(1)
    for t in rest:
        r = r * t
    return s, c, r


# the closed forms of _sum_signed_rational take at most this many prefix
# terms (their shifts) in all, symbolic_sum's direct-sum bound: past it the
# exact sum stays unevaluated (a strategy's reach, not an error)
_SUM_SHIFT_LIMIT = 2000  # work limit of the shifted closed forms


def _sum_signed_rational(f, v, a):
    """sum_{v >= a} s^v r(v), s = 1 or -1 and r a rational function whose
    poles are at integers or half-integers (as Sage 10.10 gives them).

    Each partial fraction A/(c v + d)^m is a shifted sum_{i >= 0} s^i/(i +
    delta)^m with delta 1 or 1/2: zeta(m), (2^m - 1) zeta(m), eta(m) =
    (1 - 2^(1-m)) zeta(m) (log(2) for m = 1) or 2 beta(1) = pi/2, 2^3
    beta(3) = pi^3/4.  For s = 1 the 1/(v + g) terms diverge one by one; their
    coefficients must cancel, and then sum -A psi(g) (psi(1/2) - psi(1) =
    -2 log(2)) telescopes.  None when a pole, a degree or a constant falls
    outside these cases (the sum stays unevaluated).
    """
    import sage_all as _sa
    vn = _var_name(v)
    sp = _sign_power(f, v)
    if f._op()[0] == "add":
        # (-1)^k*k + (-1)^k/k is (-1)^k*(k + 1/k): every term alternating,
        # with a polynomial part, is refused as below (other such sums stay
        # unevaluated: their closed forms print in another order than Sage's)
        tps = [_sign_power(t, v) for t in f.operands()]
        if all(tp is not None and tp[0] == -1 for tp in tps):
            rt = sum((tc * tr for _, tc, tr in tps), _expr(0)).simplify_rational()
            if vn not in rt._names():
                # ((-1)^k*(k + 1) - (-1)^k*k: (-1)^k times a constant, as Sage)
                if rt.is_trivial_zero():
                    return _expr(0)
                raise ValueError("Sum is divergent.")
            num, den = rt.numerator(normalize=False), rt.denominator(normalize=False)
            if num.is_polynomial(v) and den.is_polynomial(v) and num.degree(v) >= den.degree(v):
                raise NotImplementedError("the sum of an alternating series with a polynomial part is not available in sagebrush yet")
    if sp is None:
        return None
    s, c, r = sp
    # (over a common denominator: a sum such as 1/k + 1/(k*(k + 1)) is its
    # own numerator, with no denominator, and left this path: XE16)
    rt = r.simplify_rational()
    num, den = rt.numerator(normalize=False), rt.denominator(normalize=False)
    if not (num.is_polynomial(v) and den.is_polynomial(v)):
        return None
    if vn not in den._names() and (s == 1 or vn not in num._names()):
        return None
    if num.degree(v) >= den.degree(v):
        # a polynomial part: its terms don't tend to 0, so the sum diverges,
        # as Sage says; for an alternating one Sage's answer depends on the
        # polynomial (ind, und or "Sum is divergent."), so it is refused
        if s == 1:
            raise ValueError("Sum is divergent.")
        raise NotImplementedError("the sum of an alternating series with a polynomial part is not available in sagebrush yet")
    terms = []  # (A, gamma, m): A/(v + gamma)^m
    pf = r.partial_fraction(v)
    for t in (pf.operands() if pf._op()[0] == "add" else [pf]):
        A, base, m = _expr(1), None, 0
        for u in (t.operands() if t._op()[0] == "mul" else [t]):
            if vn not in u._names():
                A = A * u
            elif u._op()[0] == "pow" and u.operands()[1].is_integer() and int(u.operands()[1]) < 0 and base is None:
                base, m = u.operands()[0], -int(u.operands()[1])
            else:
                return None
        if base is None or not base.is_polynomial(v) or base.degree(v) != 1:
            return None
        cv, dv = base.coefficient(v, 1), base.subs({v: 0})
        g = dv / cv
        if not (g.is_numeric() and (2 * g).is_integer()):
            return None
        terms.append((A / cv ** m, g + a, m))
    half = _sa.QQ(1) / 2
    # the shifts n (each sum is its base sum less its first n terms), all
    # admitted before any term is built: their total within the bound of a
    # direct finite sum (symbolic_sum's 2000), or the sum stays unevaluated
    # (a shift or a lower end of 10^12 reached range(10^12): the review's
    # SUM-2)
    shifts = []
    for A, g, m in terms:
        delta = 1 if g.is_integer() else half
        n = int(g - delta)
        if n < 0:
            return None  # a pole at a summed v
        shifts.append((A, delta, n, m))
    if sum(n for _, _, n, _ in shifts) > _SUM_SHIFT_LIMIT:  # past the work limit: unevaluated
        return None
    total, divergent = _expr(0), []
    for A, delta, n, m in shifts:
        head = sum(_expr(s) ** i / (i + delta) ** m for i in range(n))
        if s == 1 and m == 1:
            divergent.append((A, delta, head))
            continue
        if s == 1:
            T = _sa.zeta(m) if delta == 1 else (2 ** m - 1) * _sa.zeta(m)
        elif delta == 1:
            T = _sa.log(2) if m == 1 else (1 - _expr(2) ** (1 - m)) * _sa.zeta(m)
        elif m == 1:
            T = _sa.pi / 2
        elif m == 3:
            T = _sa.pi ** 3 / 4
        else:
            return None  # (Catalan's constant and the like)
        # sum_{j >= 0} s^j/(j + delta + n)^m = s^-n (T - sum_{i < n} s^i/(i + delta)^m)
        total = total + A * _expr(s) ** n * (T - head)
    if divergent:
        if not bool(sum(A for A, _, _ in divergent).simplify_rational() == 0):
            raise ValueError("Sum is divergent.")
        # sum_j sum_t A_t/(j + g_t) = -sum_t A_t psi(g_t); psi(n + delta) =
        # psi(delta) + sum_{i < n} 1/(i + delta), and psi(1) cancels
        for A, delta, head in divergent:
            total = total - A * ((0 if delta == 1 else -2 * _sa.log(2)) + head)
    # (s^v = s^a s^j for v = a + j)
    return (c * _expr(s) ** a * total).expand()


def _sum_trig_series(f, v):
    """sum_{v >= 0} C s^v x^(2 v + q + j)/(2 v + q)!, s = 1 or -1, q = 0 or 1,
    j >= 0: C x^j times cosh, sinh, cos or sin (x^k/k! is _sum_special's)."""
    import sage_all as _sa
    vn = _var_name(v)
    sp = _sign_power(f, v, other_powers=True)
    if sp is None:
        return None
    s, c, r = sp
    C, x, e_pow, e_fact = _expr(1), None, None, None
    for u in (r.operands() if r._op()[0] == "mul" else [r]):
        if vn not in u._names():
            C = C * u
            continue
        if u._op()[0] != "pow":
            return None
        b, ex = u.operands()
        if str(ex) == "-1" and b._op()[0] == "fun:factorial" and e_fact is None:
            e_fact = b.operands()[0]
        elif vn not in b._names() and e_pow is None:
            x, e_pow = b, ex
        else:
            return None
    if e_fact is None or e_pow is None:
        return None
    j = (e_pow - e_fact).expand()
    if not (j.is_integer() and int(j) >= 0) or not e_fact.is_polynomial(v) or e_fact.degree(v) != 1:
        return None
    C = C * x ** j
    p, q = e_fact.coefficient(v, 1), e_fact.subs({v: 0})
    if not (p.is_integer() and q.is_integer()):
        return None
    p, q = int(p), int(q)
    if p == 2 and q in (0, 1):
        fn = {(1, 0): _sa.cosh, (1, 1): _sa.sinh, (-1, 0): _sa.cos, (-1, 1): _sa.sin}[(s, q)]
        return c * C * fn(x)
    return None


def _poly_or(f):
    return _expr(f) if _is_poly(f) else f


def diff(f, *args):
    """diff(f, x), diff(f, x, 2), diff(f, x, y).

    EXAMPLES::

        sage: diff(x^3, x), diff(sin(x), x, 3), diff(x^2*x, x)
        (3*x^2, -cos(x), 3*x^2)
    """
    if _callable(f):
        return f.diff(*args)
    if _is_poly(f) and hasattr(f, "derivative"):
        # (in its own ring, as Sage: diff(m^3, m) is in QQ[m]; a symbolic
        # variable it does not know goes the symbolic way)
        try:
            return f.derivative(*args)
        except TypeError:
            pass
    f = _poly_or(f)
    if not isinstance(f, Expression):
        if hasattr(f, "derivative"):
            return f.derivative(*args)
        try:
            # (no differentiation asked for, a count of 0: the number itself)
            return f if args and bool(_expr(f).diff(*args) == f) else 0
        except (TypeError, ValueError):
            return 0
    return f.diff(*args)


def _callable(f):
    """Whether f is a callable symbolic expression (f(x) = ...)."""
    return _is_symbolic_function(f)


derivative = diff


def expand(f):
    """The expansion of f.

    EXAMPLES::

        sage: expand((x + 2)^2)
        x^2 + 4*x + 4
    """
    f = _poly_or(f) if not hasattr(f, "expand") or isinstance(f, Expression) else f
    return f.expand() if hasattr(f, "expand") else f


def simplify(f):
    """Simplify f.

    EXAMPLES::

        sage: simplify(x + x - 1)
        2*x - 1
    """
    return f.simplify() if hasattr(f, "simplify") else f


def taylor(f, *args):
    """The Taylor polynomial: taylor(f, x, a, n).

    EXAMPLES::

        sage: taylor(1/(1 - x), x, 0, 4), taylor(cos(x), x, 0, 6)
        (x^4 + x^3 + x^2 + x + 1, -1/720*x^6 + 1/24*x^4 - 1/2*x^2 + 1)
    """
    if _callable(f):
        return f.taylor(*args)
    return _expr(f).taylor(*args)


def limit(f, *args, dir=None, **kw):
    """The limit: limit(f, x=a), dir='+' or '-' for one side (also lim).

    EXAMPLES::

        sage: limit(sin(x)/x, x=0), limit(1/x, x=0, dir='-'), lim((x^2 - 1)/(x - 1), x=1)
        (1, -Infinity, 2)
    """
    if _callable(f):
        return f.limit(*args, dir=dir, **kw)
    return _expr(f).limit(*args, dir=dir, **kw)


lim = limit


def _decide(c):
    """True or False when the engine proves the constant relation c, else None.
    I beside a plain number is compared at once: c is True or False then."""
    if isinstance(c, bool):
        return c
    r = _call("decide", c._s)[0]
    return True if r == "1" else False if r == "0" else None


def _written_terms(e):
    """(terms, d) for an expression written as a sum of rational multiples of
    monomials, terms as _sr_poly_terms gives them, or None for another
    expression; d bounds the integer exponents in it, nested ones by their
    product."""
    out, top = {}, 1

    def monomial(t):
        # [coefficient, {name: exponent}, whether t is a monomial, degree]
        tag, *args = t._op()
        if tag == "rational":
            v = _py_number(t._s)
            return [v, {}, True, 1]
        if t.is_symbol():
            return [1, {str(t): 1}, True, 1]
        parts = [monomial(Expression(a)) for a in args if a[:1] in "ncsPMAF"] if tag in ("add", "mul", "pow") else []
        d = max((p[3] for p in parts), default=1)
        if tag == "pow":
            k = Expression(args[1])
            k = _py_number(k._s) if k._op()[0] == "rational" else None
            if isinstance(k, int):
                return [1, {n: i*k for n, i in parts[0][1].items()} if parts else {}, k > 0 and Expression(args[0]).is_symbol(), d*abs(k)]
            return [1, {}, False, d]
        if tag == "mul" and len(parts) == len(args) and all(p[2] for p in parts):
            v, m = 1, {}
            for c, q, _, _ in parts:
                v = v*c
                for n, i in q.items():
                    m[n] = m.get(n, 0) + i
            return [v, m, True, d]
        return [1, {}, False, d]
    good = True
    try:
        for t in e.operands() if e._op()[0] == "add" else [e]:
            c, m, ok, d = monomial(t)
            good, top = good and ok, max(top, d)
            if good:
                k = tuple(sorted(m.items()))
                out[k] = out.get(k, 0) + c
    except RecursionError:
        return None, top
    return (out if good else None), top


def _sr_poly_terms(e, names):
    """{monomial: rational coefficient} if e is a polynomial in names with
    exact rational coefficients, else None."""
    if not names:
        v = _py_number(e._s)
        if v is None or _inexact(v):
            return None
        return {(): v}
    # (a sum of monomials is read as it is written, and nothing of degree
    # above 10^5 is expanded: the list of x^(10^9)'s coefficients took all
    # the memory there was)
    out, degree = _written_terms(e)
    if out is not None:
        # (a variable that is not in names makes e no polynomial in them)
        return out if all(v in names for m in out for v, _ in m) else None
    if degree > 10**5:
        return None
    x = names[0]
    if x not in e._names():
        return _sr_poly_terms(e, names[1:])
    try:
        cs = e.list(x)
    except Exception:
        return None
    out = {}
    for i, c in enumerate(cs):
        sub = _sr_poly_terms(c, names[1:])
        if sub is None:
            return None
        for m, v in sub.items():
            out[tuple(sorted(m + (((x, i),) if i else ())))] = v
    return out


def _ring_fraction(P, x):
    """(n, d), the elements of P (a polynomial ring in one variable) whose quotient is the symbolic x: its
    variables have to be those of P and of its coefficients, by name, for a symbol is not the variable of
    every ring; d is 1 for a polynomial.  The base's own errors pass (1/5 in GF(5))."""
    import sage_all as sa
    tower = type(P).__name__ == "_TowerRing"
    names = (P._inner.variable_names() if tower else ()) + (P.variable_name(),)
    if not set(x._names()) <= set(names) and "{n-" in x._s:
        x = x.simplify_rational()  # (a variable that cancels: (5*x + 5)/(x + 1) is 5)
    for v in x._names():
        if v not in names:
            raise TypeError("%s is not a variable of %r" % (v, P))
    refused = "unable to convert %s to an element of %r" % (x, P)
    if x.is_relational():
        raise TypeError(refused)
    whole = (P._inner if tower else P).base_ring() is sa.ZZ

    def multiplier(cs):
        # (1/2*t + 1/3 is (3*t + 2)/6 over ZZ)
        return _m.lcm(*[int(c.denominator) for c in cs]) if whole else 1

    def element(e):
        """(f, m), e = f/m with m an integer; None if e is not a polynomial."""
        if tower:
            terms = _sr_poly_terms(e, names)
            if terms is None:
                return None
            terms = {k: _Fraction(c) for k, c in terms.items()}
            m = multiplier(terms.values())
            return P._from_terms({k: c * m for k, c in terms.items()}, names), m
        try:
            cs = e.list(names[0])
        except ValueError:
            return None
        # (an exact rational coefficient as the number, which every base takes; another, sqrt(2), is for
        # the base to convert or refuse)
        ns = [_py_number(c._s) for c in cs]
        ns = [None if v is None or _inexact(v) else _Fraction(v) for v in ns]
        try:
            if None in ns:
                return P([P.base_ring()(c) if v is None else v for c, v in zip(cs, ns)]), 1
            m = multiplier(ns)
            return P([v * m if v.denominator != 1 else int(v) * m for v in ns]), m
        except TypeError as err:
            raise TypeError("%s: %s" % (refused, err)) from err
    f = element(x)
    if f is not None:
        return f[0], P(f[1])
    if type(P).__name__ == "PolynomialRing_padic_" or P.characteristic() and not P.is_integral_domain():
        raise TypeError(refused)  # (over Z/nZ and the p-adics nothing cancels, as in Sage)
    x = x.simplify_rational()  # (t + 1/t^2 over one denominator, (t^2 - 1)/(t - 1) a polynomial)
    n, d = element(x.numerator(normalize=False)), element(x.denominator(normalize=False))
    if n is None or d is None:
        if P.base_ring() in (sa.AA, sa.QQbar):
            raise ValueError(refused)  # (sin(t) is not algebraic)
        raise TypeError(refused)
    if not d[0]:
        raise ZeroDivisionError("the denominator of %s is zero in %r" % (x, P))
    return n[0] * d[1], d[0] * n[1]


def _ring_element(P, x):
    """P(x) for a symbolic x (_ring_fraction)."""
    n, d = _ring_fraction(P, x)
    if d == 1:
        return n
    q = P.fraction_field()(n, d)
    if q.denominator() != 1:
        k = P.base_ring()
        if k.characteristic() > 2 and k.order() == k.characteristic():
            raise ValueError("fraction must have unit denominator")  # (Sage's error over GF(p))
        raise TypeError("fraction must have unit denominator")
    return q.numerator()


def _in_ring(e, ring):
    """The expression e evaluated in the univariate polynomial ring: every number in e in its base, and e's sums,
    products, integer powers and quotients there, as Sage (not e expanded first: sqrt(2) is not in QQ, so
    (x + sqrt(2))*(x - sqrt(2)) is not in QQ[x], and x^2 + 4 over x - 1 is x + 1 over GF(5) only)."""
    if e.is_relational():
        if e._op()[0] != "rel:Eq":
            raise ValueError("%s is not a polynomial" % e)
        # (Sage reads x == 1 as x - 1)
        return _in_ring(e.lhs(), ring) - _in_ring(e.rhs(), ring)
    import _sage_poly
    B, name = ring.base_ring(), ring.variable_name()
    kind = type(B).__name__
    algebraic = kind.startswith(("NumberField", "_Algebraic"))
    # (a ValueError: a number outside an embedded number field)
    refused = (TypeError, ValueError) if kind.startswith("NumberField") else TypeError

    def guard(d):
        _sage_poly._admit_terms(d + 1, "Converting an expression of degree %d to a dense polynomial" % d)

    def monomial(e):
        """(c, k) for e = c*x^k with an integer k >= 0 and a number c in B, else None."""
        op = e._op()
        if op[0] == "symbol" and str(e) == name:
            return B(1), 1
        if op[0] == "pow":
            n = _integral(Expression(op[2]))
            if n is not None and n >= 0 and Expression(op[1])._op()[0] == "symbol" and str(Expression(op[1])) == name:
                return B(1), n
        if op[0] == "mul":
            c, k = B(1), 0
            for t in op[1:]:
                try:
                    m = monomial(Expression(t))
                except refused:
                    if not algebraic:
                        raise
                    return None  # (fraction may take the numbers as one)
                if m is None:
                    return None
                c, k = c * m[0], k + m[1]
            return c, k
        return (_in_base(B, e), 0) if e.is_numeric() else None

    def fraction(e):
        """(numerator, denominator) of e, in the ring."""
        op = e._op()
        tag, args = op[0], [Expression(t) for t in op[1:]] if op[0] in ("add", "mul", "pow", "neg") else []
        m = monomial(e)
        if m is not None:
            guard(m[1])
            return ring([0] * m[1] + [m[0]]), one
        if tag == "add":
            coeffs, u, v = {}, ring(0), one
            for t in args:
                m = monomial(t)
                if m is not None:
                    guard(m[1])
                    coeffs[m[1]] = coeffs[m[1]] + m[0] if m[1] in coeffs else m[0]
                    continue
                a, b = fraction(t)
                if b is v or b == v:
                    u = u + a
                    continue
                guard(max(u.degree() + b.degree(), a.degree() + v.degree(), v.degree() + b.degree()))
                u, v = u * b + a * v, v * b
            if coeffs:
                a = ring([coeffs.get(i, 0) for i in range(max(coeffs) + 1)])
                guard(a.degree() + v.degree())
                u = u + (a if v is one else a * v)
            return u, v
        if tag == "mul":
            u, v = one, one
            numbers = [t for t in args if not t._names()] if algebraic else []
            if len(numbers) > 1:
                try:
                    for t in numbers:
                        _in_base(B, t)
                except refused:
                    # (a whole number is converted as one, as in Sage; so is 2*sqrt(-2), which is one number times
                    # one root there and 2*I times sqrt(2) here, neither of them in QQ[sqrt(-2)].  Two roots are two
                    # numbers in Sage as well: sqrt(-2)*sqrt(3)*x is not in QQ[sqrt(-6)][x], and is refused below)
                    whole = len(numbers) == len(args)
                    if whole or (len(numbers) == 2 and any(t.is_numeric() and t.imag_part() != 0 for t in numbers)
                                 and any(t._op()[0] == "pow" for t in numbers)):
                        c = numbers[0]
                        for t in numbers[1:]:
                            c = c * t
                        try:
                            u, args = ring([_in_base(B, c)]), [t for t in args if t._names()]
                        except refused:
                            if whole:
                                raise
            for t in args:
                try:
                    a, b = fraction(t)
                except ValueError:
                    if refused is TypeError or all(n.is_numeric() for n in numbers):
                        raise
                    # (I beside a root, as in sqrt(-3)*x: the root is refused in Sage, with a TypeError)
                    c = numbers[0]
                    for n in numbers[1:]:
                        c = c * n
                    raise TypeError("unable to convert %s to %r" % (c, B)) from None
                guard(max(u.degree() + a.degree(), v.degree() + b.degree()))
                u, v = u * a, v if b is one else v * b
            return u, v
        if tag == "neg":
            a, b = fraction(args[0])
            return -a, b
        if tag == "pow":
            n = _integral(args[1])
            if n is not None:
                a, b = fraction(args[0])
                guard(abs(n) * max(a.degree(), b.degree()))
                if n < 0:
                    a, b, n = b, a, -n
                    if b == 0:
                        raise ZeroDivisionError("division by zero")
                return a ** n, b if b is one else b ** n
        names = e._names()
        if not names:
            return ring([_in_base(B, e)]), one
        if any(n != name for n in names):
            raise (NotImplementedError if algebraic else TypeError)("%s is not a variable of %r" % (foreign[0], ring))
        raise (ValueError if kind.startswith("_Algebraic") and tag != "pow" else TypeError)("%s is not a polynomial in %s" % (e, name))

    if not e._names():
        return ring([_in_base(B, e)])
    one = ring(1)
    foreign = [str(u) for u in e.variables() if str(u) != name]  # (the first of these is named, as in Sage)
    if foreign and algebraic and kind.startswith("NumberField"):
        # (before any of its numbers is converted, as in Sage)
        raise NotImplementedError("%s is not a variable of %r" % (foreign[0], ring))
    try:
        u, v = fraction(e)
    except (TypeError, ZeroDivisionError):
        # (4*(x + 1/2)*(x - 1/2) is 4*x^2 - 1 over ZZ and Z/6 too)
        from sage_all import QQ, ZZ
        if B is not ZZ and (not B.characteristic() or _MP_RE.search(e._s)) or _FLOAT_RE.search(e._s) or e._s[:1] in "fg":
            raise  # (a decimal is no element of GF(5), though 1/2 is: 3)
        if B is ZZ and e._op()[0] == "add":
            _check_integral_terms(QQ[name], e)
        try:
            q = _in_ring(e, QQ[name])
        except Exception:
            q = None
        if q is None:
            raise
        return ring(q)
    if v is one:
        return u
    from sage_all import QQ, ZZ
    if B is ZZ and e._op()[0] == "add":
        _check_integral_terms(QQ[name], e)
    if kind.startswith("pAdic"):
        # (exact in Q(x): O(5^0) can't tell whether 7 is left over)
        try:
            return ring(_in_ring(e, QQ[name]))
        except (TypeError, ValueError):
            raise TypeError("%s is not a polynomial over %r" % (e, B)) from None
    if v == 0:
        raise ZeroDivisionError("division by zero")
    try:
        q, r = u.quo_rem(v) if hasattr(u, "quo_rem") else _long_division(u, v)
    except NotImplementedError:
        q, r = _long_division(u, v)
    except (TypeError, ValueError, ArithmeticError):
        q = r = None
    if r is None or r != 0:
        p = B.characteristic()
        raise (ValueError if p > 2 and B.is_field() and B.degree() == 1 else TypeError)("%s is not a polynomial over %r" % (e, B))
    return q


def _check_integral_terms(Q, x):
    """ZZ checks rational factors before combining a sum of fractions.
    Strip the content of both polynomials even when the denominator is
    not monic. A common rational factor cancels within the term."""
    from sage_all import ZZ

    def content(p):
        d, cs = Q(p)._integral()
        g = 0
        for c in cs:
            g = _m.gcd(g, c)
        return _Fraction(g, d)

    for term in x.operands():
        n, d = term.numerator_denominator()
        if d.variables():
            ZZ(content(n) / content(d))


def _long_division(u, v):
    """Quotient and remainder of two polynomials over an inexact field (the remainder None when v's leading
    coefficient has no inverse)."""
    ring, a, b = u.parent(), u.list(), v.list()
    q = [0] * max(len(a) - len(b) + 1, 0)
    for i in reversed(range(len(q))):
        try:
            c = q[i] = a[i + len(b) - 1] / b[-1]
        except (TypeError, ValueError, ArithmeticError):
            return None, None
        for j, d in enumerate(b[:-1]):
            a[i + j] = a[i + j] - c * d
        a.pop()
    return ring(q), 0 if all(c == 0 for c in a) else ring(a)


def _integral(e):
    """The exponent e as an int, when it is an integer or a float with an integer value; else None."""
    n = _py_number(e._s) if e.is_numeric() else None
    return int(n) if n is not None and not isinstance(n, complex) and n == n and abs(n) != float("inf") and n == int(n) else None


def _in_base(B, c):
    """The constant expression c in the ring B, a float by its value; a variable is refused with Sage's error."""
    if type(B).__name__.startswith(("NumberField", "_Algebraic")) and c._names():
        raise NotImplementedError("%s is not in %r" % (c, B))
    if type(B).__name__ == "NumberField_absolute" and c._op()[0] == "complex":
        return B(c._gaussian_value())
    v = _py_number(c._s)
    return B(c if v is None else v)


def _negate(c):
    """The negation of a relation (a < b: a >= b)."""
    op = c._op()[0]
    l, r = c.lhs(), c.rhs()
    return {"rel:Eq": lambda: l != r, "rel:Ne": lambda: l == r, "rel:Lt": lambda: l >= r,
            "rel:Le": lambda: l > r, "rel:Gt": lambda: l <= r, "rel:Ge": lambda: l < r}[op]()


class _SolutionDict(dict):
    """{x: value} with the conditions and integer parameters of its Solution."""
    _latex_container = True  # (latex() writes it as Sage's plain dict: it stands in for one)

    def __init__(self, d, conds=(), params=()):
        dict.__init__(self, d)
        self._conds, self._params = list(conds), list(params)

    def conditions(self):
        return list(self._conds)

    def parameters(self):
        return [Expression(_sym_s(n)) for n in self._params]

    def __repr__(self):
        t = dict.__repr__(self)
        if self._params:
            t += " for integer " + ", ".join(self._params)
        if self._conds:
            t += " if " + " and ".join(Solution._cond_text(self, str))
        return t


class Solution(Expression):
    """A solution x == value of one equation, with the conditions on the
    parameters under which it is one (conditions(), a list of relations
    that must all hold) and the integer parameters of a family of solutions
    (parameters()).  It is the relation itself: lhs(), rhs(), subs() work
    as on any relation.

    EXAMPLES::

        sage: a = var('a')
        sage: s = solve(sqrt(x) == a, x, conditions=True)[0]; s  # sagebrush only
        x == a^2 if -1/2*pi < arg(a) <= 1/2*pi
        sage: s.rhs(), s.conditions()  # sagebrush only
        (a^2, [arg(a) > -1/2*pi, arg(a) <= 1/2*pi])
    """

    __slots__ = ("_conds", "_params")

    # transformations keep the conditions (simplify_full() of the relation
    # is the same solution); subs() also substitutes in them and decides
    # them.  (Both returned plain relations, so the conditions were lost:
    # the review of solve's CSOL-F7.)
    _PLAIN = frozenset(("lhs", "rhs", "conditions", "parameters", "subs", "substitute", "is_relational", "variables", "operator"))

    def __init__(self, s, conds=(), params=()):
        Expression.__init__(self, s)
        # (conditions as Expressions also when rebuilt from __reduce__'s
        # strings: CSOL-F8)
        self._conds = [Expression(c) if isinstance(c, str) else c for c in conds]
        self._params = list(params)

    def __getattribute__(self, name):
        attr = object.__getattribute__(self, name)
        if name.startswith("_") or name in Solution._PLAIN or not callable(attr):
            return attr

        def keep(*args, **kw):
            r = attr(*args, **kw)
            if isinstance(r, Expression) and not isinstance(r, Solution) and r.is_relational():
                return Solution(r._s, object.__getattribute__(self, "_conds"), object.__getattribute__(self, "_params"))
            return r
        return keep

    def subs(self, *args, **kw):
        """The substitution in the solution and its conditions.  Conditions
        that become decided are dropped when true; one that becomes false
        raises ValueError (it is no solution there), and so does a value of
        an integer parameter that is not an integer.

        EXAMPLES::

            sage: a = var('a')
            sage: s = solve(sqrt(x) == a, x, conditions=True)[0]  # sagebrush only
            sage: s.subs(a=2)  # sagebrush only
            x == 4
            sage: s.subs(a=-1)  # sagebrush only
            Traceback (most recent call last):
            ...
            ValueError: not a solution there: -1/2*pi < pi <= 1/2*pi fails
        """
        names = {}
        for a in args:
            for k, v in (a.items() if isinstance(a, dict) else ([(a.lhs(), a.rhs())] if isinstance(a, Expression) else [(r.lhs(), r.rhs()) for r in a])):
                names[str(k)] = v
        for k, v in kw.items():
            names[k] = v
        params = list(self._params)
        for p in self._params:
            if p in names:
                v = _expr(names[p])
                if not (v.is_numeric() if hasattr(v, "is_numeric") else False) or _call("is_zero", (v - _floor_sym(v))._s)[0] != "1":
                    raise ValueError("%s is an integer parameter of the family, not %s" % (p, v))
                params.remove(p)
        # the conditions first: where one fails the value may be undefined
        # (1/a at a = 0 raised ZeroDivisionError, not "no solution")
        keep, shown = [], []
        failed = False
        for c in self._conds:
            try:
                c2 = Expression.subs(c, *args, **kw)
            except ZeroDivisionError:
                shown.append(c)
                continue
            shown.append(c2)
            if c2.variables():
                keep.append(c2)
                continue
            # decided by the engine (exactly or by enclosures), else kept:
            # bool() of a relation is no proof (asin's range at pi/2 - 10^-10
            # was rejected: CSOL-F7)
            verdict = _decide(c2)
            if verdict is True:
                continue
            if verdict is False:
                failed = True
                continue
            keep.append(c2)
        if failed:
            raise ValueError("not a solution there: %s fails" % " and ".join(Solution(self._s, shown)._cond_text(str)))
        try:
            rel = Expression.subs(self, *args, **kw)
        except ZeroDivisionError:
            raise ValueError("not a solution there: %s is undefined" % Expression.rhs(self))
        return Solution(rel._s, keep, params)

    substitute = subs

    def __reduce__(self):
        return (Solution, (self._s, [c._s for c in self._conds], list(self._params)))

    def conditions(self):
        """The relations on the parameters under which this is a solution
        (all must hold; [] if it always is)."""
        return list(self._conds)

    def parameters(self):
        """The integer parameters n1, n2, ... of a family of solutions (each
        integer value gives one)."""
        return [Expression(_sym_s(n)) for n in self._params]

    def _cond_text(self, show, latex=False):
        cs = self._conds
        out = []
        i = 0
        while i < len(cs):
            c = cs[i]
            # lo < X and X <= hi, shown as lo < X <= hi
            if i + 1 < len(cs):
                o1, o2 = c._op()[0], cs[i + 1]._op()[0]
                if o1 == "rel:Gt" and o2 == "rel:Le" and str(c.lhs()) == str(cs[i + 1].lhs()):
                    lt, le = ("<", "\\leq") if latex else ("<", "<=")
                    out.append("%s %s %s %s %s" % (show(c.rhs()), lt, show(c.lhs()), le, show(cs[i + 1].rhs())))
                    i += 2
                    continue
            out.append(show(c))
            i += 1
        return out

    def __repr__(self):
        t = Expression.__repr__(self)
        if self._params:
            t += " for integer " + ", ".join(self._params)
        if self._conds:
            t += " if " + " and ".join(self._cond_text(str))
        return t

    __str__ = __repr__

    def _latex_(self):
        t = Expression._latex_(self)
        if self._params:
            t += r" \quad (%s \in \mathbb{Z})" % ", ".join(self._params)
        if self._conds:
            t += r" \quad \text{if } " + r" \text{ and } ".join(self._cond_text(lambda e: e._latex_(), True))
        return t


def _keep_conditions(name):
    """Solution's version of an operator: the result, if still a relation,
    keeps the conditions (s + 0, -(-s), s*1 dropped them: CSOL-F7)."""
    base = getattr(Expression, name)

    def op(self, *args):
        # applied to both sides, as Sage does for a relation (the engine's
        # -(x == a) was not a relation at all); with another relation, both
        # operands' conditions and integer parameters (renamed apart when
        # the names collide): CSOL-F7
        l, r = Expression.lhs(self), Expression.rhs(self)
        conds = list(object.__getattribute__(self, "_conds"))
        params = list(object.__getattribute__(self, "_params"))
        if args and not isinstance(args[0], Expression):
            # (a polynomial or another coercible operand: its symbolic form,
            # so that its names are reserved too: CSOL-F7)
            try:
                args = (_expr(args[0]),) + tuple(args[1:])
            except Exception:
                pass
        if args and isinstance(args[0], Expression) and not args[0].is_relational() and params:
            # a scalar operand's free names are not the family's parameters
            # (s + n1 bound the free n1: CSOL-F7): rename the family's apart
            theirs = set(args[0]._names())
            if theirs & set(params):
                used = theirs | set(self._names()) | set(params)
                for c in conds:
                    used |= set(c._names())
                ren = {}
                for p in params:
                    if p in theirs:
                        i = 1
                        while "n%d" % i in used:
                            i += 1
                        used.add("n%d" % i)
                        ren[p] = "n%d" % i
                sub = {Expression(_sym_s(p)): Expression(_sym_s(q)) for p, q in ren.items()}
                rel = Expression.subs(self, sub)
                l, r = Expression.lhs(rel), Expression.rhs(rel)
                conds = [Expression.subs(c, sub) for c in conds]
                params = [ren.get(p, p) for p in params]
        if args and isinstance(args[0], Expression) and args[0].is_relational():
            o = args[0]
            if not isinstance(o, Solution):
                o = Solution(o._s)
            # rename bound integer parameters apart from every name on the
            # other side, free or bound, conditions included (u + s captured
            # u's free n1 in s's family: CSOL-F7)
            def names(sol):
                out = set(sol._names()) | set(sol._params)
                for c in sol._conds:
                    out |= set(c._names())
                return out
            me = Solution(self._s, conds, params)
            used = names(me) | names(o)

            def apart(sol, other_names):
                ren = {}
                for p in sol._params:
                    if p in other_names:
                        i = 1
                        while "n%d" % i in used:
                            i += 1
                        used.add("n%d" % i)
                        ren[p] = "n%d" % i
                if not ren:
                    return sol
                sub = {Expression(_sym_s(p)): Expression(_sym_s(q)) for p, q in ren.items()}
                return Solution(Expression.subs(sol, sub)._s, [Expression.subs(c, sub) for c in sol._conds], [ren.get(p, p) for p in sol._params])
            me = apart(me, names(o))
            o = apart(o, names(me))
            l, r = Expression.lhs(me), Expression.rhs(me)
            conds, params = list(me._conds), list(me._params)
            conds += [c for c in o._conds if str(c) not in {str(d) for d in conds}]
            params += [p for p in o._params if p not in params]
            nl, nr = base(l, o.lhs()), base(r, o.rhs())
            # the kind of the result as for plain relations (+ (y < 3) is
            # an inequality, + (y != 3) a TypeError, as Sage; it was always
            # an equation)
            kind = _SOLUTION_OPS.get(name)
            if kind is not None and (o._op()[0] != "rel:Eq" or self._op()[0] != "rel:Eq"):
                plain = _rel_arith(kind[0], Expression(self._s), Expression(o._s), kind[1])
                if plain is None:
                    return base(Expression(self._s), Expression(o._s))
                return Solution(_one("rel", _relop(plain._op()[0][4:]), nl._s, nr._s)._s, conds, params)
        elif self._op()[0] != "rel:Eq":
            # an inequality (a solution plus y < 3) stays one through any
            # later operation, flipped or refused as a plain relation's is
            # (t - 2 was rebuilt as an equation: Codex round 2 of #17378)
            mine = Expression(_one("rel", _relop(self._op()[0][4:]), l._s, r._s)._s)
            plain = base(mine, *args)
            if not (isinstance(plain, Expression) and plain.is_relational()):
                return plain
            return Solution(plain._s, conds, params)
        else:
            nl, nr = base(l, *args), base(r, *args)
        rel = nl == nr
        return Solution(rel._s, conds, params)
    op.__name__ = name
    return op


_SOLUTION_OPS = {"__add__": ("add", False), "__radd__": ("add", True), "__sub__": ("sub", False), "__rsub__": ("sub", True),
                 "__mul__": ("mul", False), "__rmul__": ("mul", True), "__truediv__": ("div", False),
                 "__rtruediv__": ("div", True), "__pow__": ("pow", False), "__rpow__": ("pow", True)}


for _name in ("__add__", "__radd__", "__sub__", "__rsub__", "__mul__", "__rmul__", "__truediv__", "__rtruediv__",
              "__neg__", "__pos__", "__pow__", "__rpow__"):
    if hasattr(Expression, _name):
        setattr(Solution, _name, _keep_conditions(_name))


def _put_back(r, back):
    if isinstance(r, Expression):
        return r.subs(back)
    if isinstance(r, dict):
        items = {_put_back(k, back): _put_back(v, back) for k, v in r.items()}
        if isinstance(r, _SolutionDict):
            return _SolutionDict(items, _put_back(r._conds, back), r._params)
        return items
    if isinstance(r, (list, tuple)):
        return type(r)(_put_back(v, back) for v in r)
    return r


_ARBITRARY = [0]   # the last arbitrary constant c<k> solve(True, ...) made


def _excludes_infinity(a, x, c):
    """Whether the assumption a, x > k or x < k, rules out x == c, an infinity."""
    if not isinstance(a, Expression) or not a.is_relational():
        return False
    kind, l, r = _relop(a._op()[0][4:]), a.lhs(), a.rhs()
    if l._s != x._s:
        kind, l, r = _FLIPPED[kind], r, l
    return l._s == x._s and str(x) not in r._names() and kind[0] == ("<" if str(c) == "+Infinity" else ">")


def solve(f, *args, **kw):
    """solve(x^2 == 4, x) -> [x == -2, x == 2]; solve([eqs], x, y) ->
    [[x == ..., y == ...], ...]; solution_dict=True for dictionaries.

    One equation in one variable gives all its solutions, in the form of
    Sage's solve(..., conditions=True): a periodic equation's families
    in new integer variables z1, z2, ... (is_integer() is True for them),
    sin(x) == 1/2: [x == 1/6*pi + 2*pi*z1, x == 5/6*pi + 2*pi*z2], where
    Sage's default gives the principal solution x == 1/6*pi only; and an
    equation with parameters its generic solutions, without conditions, as
    Sage's: x*y + 3 == 7 in y is [y == 4/x].  (Ruling Dec 16 2026.)

    Options:
    - algorithm='maxima': Sage's default answer, principal solutions (the
      equation as a polynomial in one sin(u), exp(u), b^u, ... of x, each
      root inverted by arcsin, log, ...), and the equation itself where
      Sage leaves it unsolved.
    - conditions=True (Sagebrush): each solution as a Solution with the
      conditions under which it is one, and the special cases of the
      parameters (a*x^2 + x - 1 == 0 also has x == 1 if a == 0); families
      in integer parameters n1, n2, ... (see _solve_full).
    - explicit_solutions=True: without what stays unsolved, so
      solve(x^5 - x + 1 == 0, x, explicit_solutions=True) is [].
    - to_poly_solve='force': the complete answer, also with
      algorithm='maxima' (as in Sage); to_poly_solve=True is accepted.

    The order of several solutions may differ from Sage's, which follows
    Maxima's factoring.

    EXAMPLES::

        sage: solve(x^2 == 4, x)
        [x == -2, x == 2]
        sage: solve([x^2 - 2*x - 2 == 0], x), solve([x^2 - 2*x - 2 == 0], x, solution_dict=True)
        ([x == -sqrt(3) + 1, x == sqrt(3) + 1], [{x: -sqrt(3) + 1}, {x: sqrt(3) + 1}])
        sage: g = function('g')(x); solve(g^2 == 4, g), solve((x - 1)^2 == 8, x)
        ([g(x) == -2, g(x) == 2], [x == -2*sqrt(2) + 1, x == 2*sqrt(2) + 1])
        sage: var('y')
        y
        sage: solve([x + y == 3, x - y == 1], x, y)
        [[x == 2, y == 1]]
        sage: solve(x*y + 3 == 7, y)
        [y == 4/x]
        sage: solve(sin(x) == 1/2, x, algorithm='maxima'), solve(sin(x) == cos(x), x, algorithm='maxima')
        ([x == 1/6*pi], [sin(x) == cos(x)])
        sage: solve(sin(x) == 1/2, x)  # sagebrush only
        [x == 1/6*pi + 2*pi*z1, x == 5/6*pi + 2*pi*z2]
        sage: solve(x^5 - x + 1 == 0, x, explicit_solutions=True)
        []
        sage: len(solve(sin(x) == cos(x), x, explicit_solutions=True))  # sagebrush only (Sage: 0)
        1
        sage: s = solve(sin(x) == 0, x); s[0].rhs().variables()[0].is_integer()  # sagebrush only
        True
        sage: z1 = 42; s = solve(cos(x) == 0, x); z1
        42
        sage: s = solve(sin(x)/(x - 2*pi) == 0, x); z = s[0].rhs().variables()[0]  # sagebrush only
        sage: bool(s[0].rhs() == pi*z), s[0].conditions() == [z != 2]  # sagebrush only
        (True, True)
        sage: solve(x*y + 3 == 7, y, conditions=True)  # sagebrush only
        [y == 4/x if x != 0]

    A special case of the parameters is kept with its exact condition (it
    is never decided by sampling), a pole stays excluded in a dictionary,
    and the assumptions hold on every path;
    where a family's realness or multiplicity isn't proved, the equation
    stays unsolved (Codex round 2)::

        sage: var('a'); solve(x*sin(a) == 0, x), solve(sin(a)*x^2 + x == 1, x)  # sagebrush only (Sage: [x == 0] and the two generic roots)
        a
        ([x == 0, x == r1 if sin(a) == 0], [x == -1/2*sqrt(4*sin(a) + 1)/sin(a) - 1/2/sin(a), x == 1/2*sqrt(4*sin(a) + 1)/sin(a) - 1/2/sin(a), x == 1 if sin(a) == 0])
        sage: d = solve(sin(x)/(x - 2*pi) == 0, x, solution_dict=True)[0]  # sagebrush only
        sage: z = d[x].variables()[0]; bool(d[x] == pi*z), d.conditions() == [z != 2]  # sagebrush only
        (True, True)
        sage: assume(x > 0); solve(arctan(x) == 0, x, algorithm='maxima'), solve(arcsin(x) == 0, x, algorithm='maxima'); forget()
        ([], [])
        sage: assume(x, 'real'); solve(exp(2*x) + exp(x) == 0, x); forget()  # sagebrush only
        [0 == e^(2*x) + e^x]
        sage: solve(abs(x)/sqrt(x) == 0, x, explicit_solutions=True, multiplicities=True)  # sagebrush only (no value at 0)
        ([], [])
        sage: solve((exp(x) - 1)^2 == 0, x, multiplicities=True)  # sagebrush only
        ([0 == e^(2*x) - 2*e^x + 1], [1])
        sage: solve((a*x - 1)^2 == 0, x, multiplicities=True)  # proved: 2*a^2 != 0, as a != 0 for the root
        ([x == (1/a)], [2])
        sage: solve(x^2 + a*x == 0, x, multiplicities=True)  # proved by counting: x^2 + a*x == (x + a)*x exactly
        ([x == -a, x == 0], [1, 1])
        sage: solve(sin(x)^2 == 0, x, multiplicities=True)  # sagebrush only (Sage: ([x == 0], [2]))
        ([0 == sin(x)^2], [1])
        sage: assume(x, 'real'); assume(a > 0); solve(x^2 == a, x), solve(x^2 == a, x, algorithm='maxima'), solve(x == pi*a, x); forget()
        ([x == -sqrt(a), x == sqrt(a)], [x == -sqrt(a), x == sqrt(a)], [x == pi*a])

    Every root is checked against the assumptions on the variable: kept
    when they hold, dropped when they fail, the condition kept when it is
    undecided, never filtered by a guess (the coordinator's HOLD)::

        sage: assume(x, 'real'); assume(a > 0); assume(x > 0); solve(x^2 == a, x), solve(x == -pi*a, x); forget()
        ([x == sqrt(a)], [])
        sage: solve(SR('x*real_part(a)') == 0, x)  # sagebrush only (Sage: [x == 0])
        [x == 0, x == r1 if real_part(a) == 0]
        sage: assume(x, 'real'); assume(a > 0); solve(sqrt(x) == -pi*a, x); forget()  # sagebrush only (Sage: unsolved)
        []
        sage: assume(x, 'real'); assume(a < 0); solve(x^2 == a, x); forget()  # sagebrush only (Sage: both imaginary roots)
        []
        sage: assume(x, 'real'); assume(a > 0); solve(x^3 == a, x); forget()  # sagebrush only (Sage: the complex roots too)
        [x == a^(1/3)]
        sage: assume(x > 0); s = solve(sin(x) == 0, x)[0]; z = s.rhs().variables()[0]; bool(s.rhs() == pi*z), s.conditions() == [pi*z > 0]; forget()  # sagebrush only (Sage: [])
        (True, True)
    """
    if isinstance(f, Expression) and isinstance(f._s, _AlgebraicWire):
        f = Expression(f._s.image())
    import _sage_expr_more   # (the kernel method, lazily: it is outside Sage mode's start)
    from _sage_expr_more import (_about, _assumed, _checked_roots, _generic, _kernel_families, _mults_by_count,
                                 _root_mult)
    if kw.pop("explicit_solutions", False):
        # (only the solutions x == value: an equation left unsolved is no
        # solution, solve(x^5 - x + 1 == 0, x) is [])
        from _sage_expr_more import _explicit_solutions
        return _explicit_solutions(f, args, kw)
    members = kw.pop("_members", False)   # (each family x == a + b*I*z1 as its real member, if x is assumed real)
    alg = kw.pop("algorithm", None)
    if kw.pop("to_poly_solve", None) == "force":
        alg = None
    explicit = kw.pop("explicit_solutions", False)
    if _HELD:
        f = [_release(e, True) if isinstance(e, Expression) else e for e in f] if type(f) in (list, tuple) else _release(f, True) if isinstance(f, Expression) else f
    if kw.pop("conditions", False) or kw.get("_raw"):
        return _solve_full(f, *args, **kw)
    if alg not in (None, "maxima"):
        raise NotImplementedError("solve: algorithm=%r is not available in Sagebrush (None or 'maxima')" % (alg,))
    if isinstance(f, (list, tuple)) and len(f) == 1 and not isinstance(f[0], bool):
        # (one equation in a list: as one equation, as Sage)
        vs1 = [w for a in args for w in (a if isinstance(a, (list, tuple)) else [a])]
        if len(vs1) <= 1:
            f = f[0]
    if isinstance(f, (list, tuple, bool)):
        return _solve_full(f, *args, **kw)
    vs = [w for a in args for w in (a if isinstance(a, (list, tuple)) else [a])]
    eq = _expr(f)
    eq = eq if eq.is_relational() else eq == 0
    if len(vs) > 1 or eq._op()[0] != "rel:Eq" or (not vs and len(eq.variables()) != 1):
        return _solve_full(f, *args, **kw)
    x = vs[0] if vs else eq.variables()[0]
    if not isinstance(x, str) and not _expr(x).is_symbol():
        # a function value as the unknown (g = function('g')(x)): solved for
        # a new symbol in its place, then put back
        taken = set(eq._names()) | _SYM_NAMES | set(_expr(x)._names())
        name = "_solve_fv"
        while name in taken:
            name += "_"
        t = Expression(_sym_s(name))
        r = solve(eq.subs({x: t}), t, **dict(kw, algorithm=alg))
        return _put_back(r, {t: x})
    if "F3:abs" in eq._s and not kw.get("multiplicities"):
        # (|u| == 0 only where u == 0, for complex numbers too)
        z = _sage_expr_more._without_abs(eq)
        if z is not None:
            # (where the equation has a value: abs(x)/sqrt(x) has none at 0)
            return [s for s in solve(z == 0, x, **dict(kw, algorithm=alg, _members=members))
                    if _sage_expr_more._has_value_at(eq, x, s)]
    if not kw.get("_raw"):
        for u, c in ((eq.lhs(), eq.rhs()), (eq.rhs(), eq.lhs())):
            if str(u) == str(x) and str(c) in ("+Infinity", "-Infinity"):
                # (as Sage; the difference of the sides is infinite, and lost x)
                r = [] if any(_excludes_infinity(a, u, c) for a in _ASSUMPTIONS) else \
                    [{u: c}] if kw.get("solution_dict") else [_one("rel", "==", u._s, c._s)]
                return (r, [1]*len(r)) if kw.get("multiplicities") else r
    sd, mu = kw.pop("solution_dict", False), kw.pop("multiplicities", False)
    # (the assumptions on x are set aside while solving and every root is
    # then checked against them: decided, or its condition kept exactly,
    # never filtered by a guess; the coordinator's HOLD on the solve PR)
    mine = [r for r in _ASSUMPTIONS if _about(r, str(x))]
    saved = list(_ASSUMPTIONS)
    if mine:
        _ASSUMPTIONS[:] = [r for r in saved if not any(r is q for q in mine)]
    try:
        if mu:
            try:
                out, mults = _solve_full(f, *args, **dict(kw, multiplicities=True))
            except NotImplementedError:
                # (a multiplicity not proved for the complete answer, a
                # family: each final root gets its own below, proved or refused)
                out = _solve_full(f, *args, **kw)
                mults = [None] * len(out)
        else:
            out = _solve_full(f, *args, **kw)
            mults = [1] * len(out)
        if mine and any(not (s.is_relational() and s.lhs()._op()[0] == "symbol" and str(s.lhs()) == str(x)) for s in out):
            # (unresolved without the assumptions on x, abs(x) == 2: solved
            # with them, if every root comes back explicit and unconditioned;
            # the roots are checked against them below all the same)
            _ASSUMPTIONS[:] = saved
            try:
                again = _solve_full(f, *args, **(dict(kw, multiplicities=True) if mu else kw))
            except NotImplementedError:
                again = ([], []) if mu else []
            finally:
                _ASSUMPTIONS[:] = [r for r in saved if not any(r is q for q in mine)]
            sols2 = again[0] if mu else again   # (unchanged: a refusal raised above is caught below)
            if sols2 and all(_plain(s) and str(s.lhs()) == str(x) and not (isinstance(s, Solution) and s._conds) for s in sols2):
                out, mults = (again[0], again[1]) if mu else (again, [1] * len(again))
        kf = []
        if out and alg != "maxima" and not all(_plain(s) and str(s.lhs()) == str(x) for s in out) \
                and any(str(s.lhs()) != str(x) for s in out):
            kf = _kernel_families(eq, x, mu)   # (computed once: each call takes new family names)
        if not out:
            # [] says there is no solution: refused when the kernel method finds
            # one that checks (the engine's [] for sin(sqrt(x)) == 1/2 was
            # wrong): the principal ones for 'maxima', else the equation unsolved
            found, maybe = _sage_expr_more._verified(eq, x, _sage_expr_more._sage_kernel(eq, _expr(x)) or [])
            # (roots the assumptions rule out stay out: assume(x > 0);
            # arctan(x) == 0 is [], as Sage)
            found = _assumed(found, x)
            if alg == "maxima" and found and not maybe:
                new = [(s, _root_mult(eq, x, s) if mu else 1) for s in found]
            elif found or maybe:
                # (a root proved or not ruled out: the [] is refused, the equation
                # stays unsolved)
                new = [(eq, 1)]
            else:
                new = []
        elif all(_plain(s) and str(s.lhs()) == str(x) for s in out):
            new = [(s, m) for s, m in zip(out, mults)]
        elif kf:
            # unresolved, but a polynomial in b^x: every branch of the logarithm,
            # when each family is proved under the assumptions (and no family's
            # multiplicity is asked for: (exp(x) - 1)^2 == 0 has double roots,
            # not proved per member); else the equation stays unsolved, as before
            new = [(s, 1) for s in kf]
        elif alg == "maxima":
            # (a multiplicity is counted only at a root where the equation has a value: abs(x)/sqrt(x) has none at 0)
            new = [(s, _root_mult(eq, x, s) if mu else 1) for s in _sage_expr_more._sage_principal(eq, x, out)
                   if not mu or _sage_expr_more._has_value_at(eq, x, s)]
        else:
            new = _generic(out, eq, mults)
        if alg is None and not mu and len(new) == 1 and str(new[0][0].lhs()) != str(x):
            # (a product that the solver left: by its factors, x*(e^x - 1) == 0)
            parts = _factor_roots(eq, x)
            if parts is not None:
                new = [(s, 1) for s in parts]
    finally:
        _ASSUMPTIONS[:] = saved
    if mine:
        if members and _assumed_real(str(x)):
            new = _sage_expr_more._real_members(new, x)
        new = _checked_roots(new, eq, x, mine)
    if mu and any(isinstance(s, Expression) and set(s._names()) & _FAMILY_INTEGERS for s, _ in new):
        # (a family's multiplicity is per member and isn't proved: refused,
        # the equation unsolved; sin(x)^2 == 0 has double roots: round 4)
        new = [(_one("rel", "==", _to_s(0), (eq.lhs() - eq.rhs())._s), 1)]
    if mu:
        if any(m is None for _, m in new):
            counted = _mults_by_count(eq.lhs() - eq.rhs(), _expr(x), [s for s, _ in new])
            if counted is not None:
                new = [(s, k) for (s, _), k in zip(new, counted)]
        new = [(s, _root_mult(eq, x, s) if m is None else m) for s, m in new]
    if explicit:
        # (only the solutions x == value with no x in the value)
        new = [(s, m) for s, m in new if str(s.lhs()) == str(x) and str(x) not in s.rhs()._names()]
    sols = [s for s, _ in new]
    if sd:
        bad = [s for s in sols if str(s.lhs()) != str(x)]
        if bad:
            raise NotImplementedError("solve: no explicit solution for %s (solution_dict needs one)" % ", ".join(str(s) for s in bad))
        # (a solution's conditions stay with its dictionary: {x: pi*z1} if
        # z1 != 2 kept the pole out; a plain dict dropped it)
        sols = [_SolutionDict({s.lhs(): s.rhs()}, s._conds, []) if isinstance(s, Solution) and s._conds
                else {s.lhs(): s.rhs()} for s in sols]
    if mu:
        return sols, [m for _, m in new]
    return sols


_FAMILY = [0]   # the last integer variable z<k> a solution family took
_FAMILY_INTEGERS = set()   # the names of those variables, integers (is_integer)


_ENTIRE = frozenset("fun:" + f for f in ("sin", "cos", "sinh", "cosh"))


def _factor_roots(eq, x):
    """The solutions of eq from those of its factors, where one of them can be solved; else None.  Only for a side that
    is a polynomial in x and in exp, sin, cos, sinh and cosh of polynomials in x: it is defined everywhere, so each
    solution of a factor is one of eq, and there are no others."""
    d, kernels = eq.lhs() - eq.rhs(), {}
    if len(d._s) > 5000:
        return None

    def visit(e):
        # (e^x, log(x) and the like as variables of a polynomial)
        op = e._op()
        if op[0] in ("add", "mul"):
            for t in e.operands():
                visit(t)
        elif op[0] == "pow" and (_small_int(Expression(op[2])) or 0) > 0:
            visit(Expression(op[1]))
        elif op[0] != "symbol" and str(x) in e._names():
            if op[0] not in _ENTIRE and op[1] != "ce" or not Expression(op[-1]).is_polynomial(x):
                raise ValueError("not defined everywhere")
            kernels.setdefault(e, Expression(_sym_s("_solve_k%d" % len(kernels))))

    try:
        visit(d)
        p = _outer_first(d, dict(sorted(kernels.items(), key=lambda kv: -len(kv[0]._s)))).factor()
        back = {v: k for k, v in kernels.items()}
        factors = []
        for f in p.operands() if p._op()[0] == "mul" else [p]:
            if f._op()[0] == "pow" and (_small_int(f.operands()[1]) or 0) > 0:
                f = f.operands()[0]
            f = _outer_first(f, back)
            if str(x) in f._names():
                factors.append(f)
    except (ValueError, TypeError, ArithmeticError, NotImplementedError):
        return None
    if len(factors) < 2:
        return None
    out, seen = [], set()
    for f in factors:
        for s in solve(f == 0, x):
            # (cos(x) == 1 and e^(I*x) == 1 have the same family)
            key = s.subs({v: Expression(_sym_s("_solve_z")) for v in s.variables() if str(v) in _FAMILY_INTEGERS})._s
            if key not in seen:
                seen.add(key)
                out.append(s)
    return out if any(str(s.lhs()) == str(x) for s in out) else None


def _solve_full(*args, **kwds):
    """The complete solver, lazily (in _sage_expr_more: outside Sage mode's start)."""
    import _sage_expr_more
    return _sage_expr_more._solve_full(*args, **kwds)

def _plain(s):
    """Whether a solution is a plain equation: no conditions, no families."""
    return not isinstance(s, Solution) or (not s._params and not s._conds)


def _solution_dicts(sols, nvars):
    """Each solution [x == ..., y == ..., conditions...] as a _SolutionDict
    keeping its conditions and integer parameters (a system's dictionaries
    were plain, without them: the review's SOLVE2-F3)."""
    out = []
    for sol in sols:
        assign, extra = sol[:nvars], sol[nvars:]
        # an unresolved 0 == f is no solution to put in a dictionary ({0: f}
        # read as a root: R2-SYMALG-F3)
        bad = [s for s in assign if s._op()[0] != "rel:Eq" or s.lhs()._op()[0] != "symbol"]
        if bad:
            raise NotImplementedError("solve: no explicit solution for %s (solution_dict needs one)" % ", ".join(str(s) for s in bad))
        conds = [c for s in assign if isinstance(s, Solution) for c in s.conditions()] + list(extra)
        params = []
        for s in assign:
            if isinstance(s, Solution):
                params += [p for p in s._params if p not in params]
        out.append(_SolutionDict({s.lhs(): s.rhs() for s in assign}, conds, params))
    return out


def _assumed_real(x):
    """Whether the assumptions make x real: a feature such as 'real' or
    'positive', or an inequality with a side c*x + d, c != 0 and d real
    constants (an inequality relates real sides; one mentioning x, as
    x*x < 0 or I*x > 0, does not make x real: the review's ABS-F1)."""
    v = Expression(_sym_s(x))
    for r in _ASSUMPTIONS:
        if isinstance(r, _Feature):
            if str(r._v) == x and r._kind in ("real", "positive", "negative", "integer", "rational", "even", "odd"):
                return True
        elif isinstance(r, Expression) and r._op()[0] in ("rel:Lt", "rel:Le", "rel:Gt", "rel:Ge") and x in r._names():
            for side in (r.lhs(), r.rhs()):
                # (the engine's derivative, not diff: that puts a variable for its conjugate where it is real, and
                # asked here again, without end, for abs(x), #24668)
                c = _one("diff", side._s, x, "1")
                d = side - c * v
                if x in d._names() or c.variables() or d.variables():
                    continue
                # (c proved nonzero, not merely not shown zero: log(2) +
                # log(3) - log(6) is 0, and c*x > -1 no restriction on x)
                if _decide(c != 0) is True and _call("is_zero", c.imag_part()._s)[0] == "1" and _call("is_zero", d.imag_part()._s)[0] == "1":
                    return True
    return False


def _find_abs(e, x):
    """The argument u of some abs(u) in e with u depending on x, or None."""
    op = e._op()
    if op[0] == "fun:abs" and len(op) == 2:
        u = Expression(op[1])
        if x in u._names():
            return u
    for c in op[1:]:
        r = _find_abs(Expression(c), x)
        if r is not None:
            return r
    return None


# (real for real arguments; floor and ceil too, #18018)
_REAL_FUNS = frozenset(("fun:" + f for f in ("abs", "sin", "cos", "tan", "sinh", "cosh", "tanh", "arctan", "exp", "floor", "ceil")))


def _real_given(u, x):
    """Whether u is shown real for real x (and the other symbols assumed
    real): built from them and real constants by +, *, integer powers, powers
    of a positive constant, and functions real on the reals.  False when not
    shown (abs(x + I) and abs(sqrt(x)) were split as if real: ABS-F1)."""
    op = u._op()
    k = op[0]
    if not u.variables():
        return _call("is_zero", u.imag_part()._s)[0] == "1"
    if k == "symbol":
        n = u._names()
        return len(n) == 1 and (n[0] == x or _assumed_real(n[0]))
    if k in ("add", "mul"):
        return all(_real_given(Expression(c), x) for c in op[1:])
    if k == "pow":
        b, e = Expression(op[1]), Expression(op[2])
        if e.variables():
            # b^e with b a positive constant (2^x, e^x)
            return not b.variables() and _decide(b > 0) is True and _real_given(e, x)
        return _re.match(r"^n-?[0-9]+/1;$", op[2]) is not None and _real_given(b, x)
    if k == "fun:abs":
        return True
    if k in _REAL_FUNS and len(op) == 2:
        return _real_given(Expression(op[1]), x)
    return False


def _solve_abs(eq, u, x):
    """eq in a real x with abs(u), u real for real x: the solutions of eq
    with abs(u) = u where u >= 0 and with abs(u) = -u where u < 0 (Sage's
    solve(abs(x) == 2, x) is [x == -2, x == 2] for every x, though |x| = 2 is
    a circle in the complex plane; Sagebrush gives that answer where x is
    assumed real).  A branch's unresolved equation keeps the branch's
    condition (0 == -2*x - e^x + e + 2 came from abs(x) = -x and holds at
    x = 1, no solution: ABS-F2)."""
    v = Expression(_sym_s(x))
    # (built, not parsed from its printed form: names of any script)
    a = _one("fun", "abs", u._s)
    out = []
    for rep, cond in ((u, u >= 0), (-u, u < 0)):
        for t in _solve_full(eq.subs({a: rep}), v):
            if not isinstance(t, Solution) or t.lhs()._op()[0] != "symbol":
                conds = list(t._conds) if isinstance(t, Solution) else []
                params = list(t._params) if isinstance(t, Solution) else []
                out.append(Solution(t._s, conds + [cond], params))
                continue
            c = cond.subs({v: t.rhs()})
            keep = list(t._conds)
            if not c.variables():
                verdict = _decide(c)
                if verdict is False:
                    continue
                if verdict is None:
                    keep.append(c)
            else:
                keep.append(c)
            s2 = Solution(t._s, keep, t._params)
            if not any(str(s2) == str(o) for o in out):
                out.append(s2)
    return out


def _with_inequalities(sols, ineqs, eqs=(), names=()):
    """Each solution with the inequalities substituted: dropped if one is
    false, the true ones omitted, the undecided ones kept (as conditions of a
    Solution, or as relations beside a system's solution).  The solution's
    new symbols (r1, n1: names not in the equations) are first renamed apart
    from the inequalities' names (SOLVE2-F4); the requested variables are
    never new (x in solve([y == 1, x > 0], x, y) became x1)."""
    theirs = set(n for q in ineqs for n in q._names())
    mine = set(n for g in eqs for n in g._names()) | set(names)
    out = []
    for sol in sols:
        sol = _rename_new_apart(sol, theirs, mine)
        sub = {}
        for s in sol:
            try:
                if s.lhs()._op()[0] == "symbol":
                    sub[s.lhs()] = s.rhs()
            except Exception:
                pass
        keep, ok = [], True
        for q in ineqs:
            c = q.subs(sub)
            if not c.variables():
                v = _decide(c)
                if v is True:
                    continue
                if v is False:
                    ok = False
                    break
            keep.append(c)
        if not ok:
            continue
        if len(sol) == 1 and isinstance(sol[0], Solution):
            s0 = sol[0]
            out.append([Solution(s0._s, s0._conds + keep, s0._params)])
        else:
            out.append(list(sol) + keep)
    return out


def _rename_new_apart(sol, theirs, mine):
    """sol with its new symbols (names in neither the equations nor theirs's
    owner) that collide with theirs renamed to unused ones."""
    def names(s):
        out = set(s._names())
        if isinstance(s, Solution):
            out |= set(s._params)
            for c in s._conds:
                out |= set(c._names())
        return out
    have = set()
    for s in sol:
        have |= names(s)
    clash = sorted((have - mine) & theirs)
    if not clash:
        return sol
    used = have | mine | theirs
    ren = {}
    for n in clash:
        stem = n.rstrip("0123456789") or "r"
        i = 1
        while "%s%d" % (stem, i) in used:
            i += 1
        used.add("%s%d" % (stem, i))
        ren[n] = "%s%d" % (stem, i)
    sub = {Expression(_sym_s(a)): Expression(_sym_s(b)) for a, b in ren.items()}
    out = []
    for s in sol:
        if isinstance(s, Solution):
            out.append(Solution(Expression.subs(s, sub)._s, [Expression.subs(c, sub) for c in s._conds], [ren.get(p, p) for p in s._params]))
        else:
            out.append(s.subs(sub))
    return out


def _system_out(sols, names, kw):
    if kw.get("multiplicities"):
        raise NotImplementedError("solve: multiplicities=True for one equation in one variable")
    if kw.get("solution_dict"):
        return _solution_dicts(sols, len(names))
    return [list(sol) for sol in sols]


def _solve_system(zs, names, reserved=()):
    """The solutions of the equations zs == 0 (several equations, or one in
    several variables) that are not linear, as lists [x == ..., y == ...,
    (undecided conditions)], or None.  Polynomial systems over QQ with
    finitely many solutions: a lex Groebner basis and back substitution.
    Otherwise substitution: an equation solved for one variable, substituted
    into the others, recursively; equality conditions of those solutions
    become equations, and variables left free become new symbols r1, r2, ...
    (recurring complaints about Sage's solve: [sqrt(x) == 1, x == y] gave
    [], x*y == 0 in x, y lost the solution y == 0, nonlinear systems)."""
    used = set(names) | set(reserved)
    for z in zs:
        used |= set(z._names())

    def fresh(prefix="r"):
        i = 0
        while True:
            i += 1
            n = "%s%d" % (prefix, i)
            if n not in used:
                used.add(n)
                return n

    res = _solve_poly_system(zs, names)
    if res is not None:
        res = [(d, conds, []) for d, conds in res]
    else:
        try:
            res = _solve_subst(zs, names, fresh)
        except _SearchBudget:
            res = None
    if res is None:
        return None
    out = []
    for d, conds, params in res:
        d = dict(d)
        for v in names:
            if v not in d:
                d[v] = Expression(_sym_s(fresh()))
        # values in terms of later-solved variables: substitute until fixed
        for _ in range(len(names)):
            subs = {Expression(_sym_s(k)): w for k, w in d.items()}
            d = {k: w.subs(subs) for k, w in d.items()}
        keep, ok = [], True
        subs = {Expression(_sym_s(k)): w for k, w in d.items()}
        for c in conds:
            c = c.subs(subs)
            if not c.variables():
                v = _decide(c)
                if v is True:
                    continue
                if v is False:
                    ok = False
                    break
            keep.append(c)
        if ok:
            # each value a Solution with the integer parameters in it, so
            # that they stay integers (pi*r1 for sin(x) == 0 allowed r1 =
            # 1/2: the review's SOLVE2-F2); one only in the conditions goes
            # with the first
            sol = []
            for v in names:
                ps = [p for p in params if p in d[v]._names()]
                sol.append(Solution((Expression(_sym_s(v)) == d[v])._s, [], ps))
            loose = [p for p in params if not any(p in s._params for s in sol)]
            if loose:
                sol[0] = Solution(sol[0]._s, [], sol[0]._params + loose)
            sol += keep
            if not any(_same_solution(sol, o) for o in out):
                out.append(sol)
    return out


def _same_solution(a, b):
    return len(a) == len(b) and all(str(s) == str(t) for s, t in zip(a, b))


def _is_zero_expr(z):
    return _call("is_zero", z._s)[0] == "1"


class _SearchBudget(Exception):
    pass


def _solve_subst(zs, names, fresh, depth=0, budget=None):
    """[(assignment dict name -> value, conditions, integer parameters)] or
    None (see _solve_system).  Each step removes a variable, so the depth is
    at most their number; the orderings tried are bounded by a budget of
    steps, past which the whole search stops (a depth cap made every
    ordering of a 13-variable chain fail at its last step and the search
    retry them all: the review's SOLVE2-F7)."""
    if budget is None:
        budget = [400]
    budget[0] -= 1
    if budget[0] < 0:
        raise _SearchBudget()
    rest, pconds = [], []
    for z in zs:
        if _is_zero_expr(z):
            continue
        if not set(z._names()) & set(names):
            c = (z == 0)
            if not z.variables():
                v = _decide(c)
                if v is False:
                    return []
                if v is True:
                    continue
            # an equation in the parameters alone: a condition on them
            # (ask.sagemath 10028: c + d == 0 beside a + b == 1, a == b)
            pconds.append(c)
            continue
        rest.append(z)
    if not rest:
        return [({}, pconds, [])]
    if pconds:
        r = _solve_subst(rest, names, fresh, depth, budget)
        return None if r is None else [(d, pconds + cs, ps) for d, cs, ps in r]
    order = sorted(rest, key=lambda z: (len(set(z._names()) & set(names)), len(str(z))))
    for z in order:
        for v in [n for n in names if n in z._names()]:
            try:
                sols = solve(z == 0, Expression(_sym_s(v)), _raw=True)
            except Exception:
                continue
            if not sols or any(not isinstance(t, Solution) or t.lhs()._op()[0] != "symbol" for t in sols):
                continue
            others = [n for n in names if n != v]
            out = []
            fail = False
            for t in sols:
                val = t.rhs()
                # the solve's own new symbols (r1, n1) renamed apart, its
                # integer parameters kept as such (SOLVE2-F2)
                ren, ints = {}, []
                for nm in set(val._names()) | {nm for c in t.conditions() for nm in c._names()} | set(t._params):
                    if nm not in set(z._names()) and nm not in names and (nm in t._params or nm[0] == "r"):
                        new = fresh("n") if nm in t._params else fresh()
                        ren[Expression(_sym_s(nm))] = Expression(_sym_s(new))
                        if nm in t._params:
                            ints.append(new)
                if ren:
                    val = val.subs(ren)
                conds = [c.subs(ren) for c in t.conditions()]
                eqc = [c for c in conds if c._op()[0] == "rel:Eq" and set(c._names()) & set(others)]
                # (by identity: `in` compares relations through bool(), which
                # recursed under assumptions: SOLVE2-F6)
                other = [c for c in conds if not any(c is e for e in eqc)]
                sub = {Expression(_sym_s(v)): val}
                nxt = [w.subs(sub) for w in rest if w is not z] + [c.lhs() - c.rhs() for c in eqc]
                r = _solve_subst(nxt, others, fresh, depth + 1, budget)
                if r is None:
                    fail = True
                    break
                for d, cs, ps in r:
                    d2 = dict(d)
                    d2[v] = val
                    out.append((d2, other + cs, ints + ps))
            if not fail:
                return out
    return None


def _solve_poly_system(zs, names):
    """For polynomials over QQ in names with finitely many common zeros: the
    zeros through a lex Groebner basis (triangular: the last variable's
    polynomial alone, then the others in turn); None otherwise."""
    try:
        import sage_all as _sa
        R = _sa.PolynomialRing(_sa.QQ, names, order="lex")
        polys = [R(z) for z in zs]
    except Exception:
        return None
    if any(set(z._names()) - set(names) for z in zs):
        return None
    try:
        I = R.ideal(polys)
        dim = I.dimension()
    except Exception:
        return None
    if dim == -1:
        return []
    if dim != 0:
        return None
    G = [Expression(_expr(str(g))._s) for g in I.groebner_basis()]
    partial = [({}, [])]
    for k in range(len(names) - 1, -1, -1):
        v = names[k]
        later = set(names[k:])
        ps = [g for g in G if v in g._names() and set(g._names()) <= later]
        nxt = []
        for d, conds in partial:
            sub = {Expression(_sym_s(n)): w for n, w in d.items()}
            es = [g.subs(sub) for g in ps]
            es = [e for e in es if not _is_zero_expr(e)]
            if not es:
                return None
            e0 = min(es, key=lambda e: (len(str(e))))
            try:
                sols = solve(e0 == 0, Expression(_sym_s(v)), _raw=True)
            except Exception:
                return None
            for t in sols:
                if not isinstance(t, Solution) or t.lhs()._op()[0] != "symbol" or t._conds or t._params:
                    return None  # not explicit: not this way
                w = t.rhs()
                # the other polynomials must vanish there too
                good = True
                for e in es:
                    if e is e0:
                        continue
                    c = e.subs({Expression(_sym_s(v)): w}) == 0
                    dv = _decide(c)
                    if dv is False:
                        good = False
                        break
                    if dv is None:
                        try:
                            if abs(complex(e.subs({Expression(_sym_s(v)): w}))) > 1e-9:
                                good = False
                                break
                        except Exception:
                            return None
                if good:
                    d2 = dict(d)
                    d2[v] = w
                    nxt.append((d2, conds))
        partial = nxt
    return partial


_INT_ALGORITHMS = ("maxima", "sympy", "giac", "libgiac", "fricas", "mathematica_free")


def _int_options(args, kw):
    """The arguments of integrate() after the integrand, in Sage's order:
    the variable, the endpoints, algorithm and hold. Any other is refused,
    and so are bounds without a variable."""
    def integrate(v=None, a=None, b=None, algorithm=None, hold=False):
        return v, a, b, algorithm, hold
    try:
        v, a, b, algorithm, hold = integrate(*args, **kw)
    except TypeError as err:
        raise TypeError(str(err).replace("_int_options.<locals>.", "")) from None
    if (a is None) != (b is None):
        raise TypeError("only one endpoint was given!")
    if v is None and (args or a is not None):
        raise TypeError("no variable of integration: None")
    return v, a, b, algorithm, hold


def _int_algorithm(name, args, kw):
    """Check the algorithm of integrate(). All of them are Sagebrush's own
    integrator. The two that need another program are taken where they
    always were, by keyword and beside bounds by position."""
    if name is None:
        return
    hash(name)
    if name not in _INT_ALGORITHMS:
        raise ValueError("Unknown algorithm: %s" % (name,))
    if name in ("fricas", "mathematica_free") and (len(args) > 3 or kw.get("a") is not None or kw.get("b") is not None):
        raise TypeError("the algorithm %s is not available" % name)


def _int_args(f, v, a, b):
    """(f, variable name, a, b) from Sage's ways to ask: integrate(f, x),
    integrate(f, x, a, b), integrate(f, (x, a, b)), integrate(f)."""
    f = _expr(f)
    if isinstance(v, (tuple, list)):
        if a is not None:
            raise TypeError("the endpoints are given twice, or the variable is missing: %s" % repr(v))
        if len(v) == 1:
            v = v[0]
        elif len(v) == 3:
            v, a, b = v
        else:
            raise TypeError("invalid input %s - please use variable, with or without two endpoints" % repr(v))
        if v is None:
            raise TypeError("no variable of integration: None")
        if (a is None) != (b is None):
            raise TypeError("only one endpoint was given!")
    if v is None:
        names = f._names()
        if len(names) != 1:
            raise ValueError("specify the variable of integration")
        v = names[0]
    return f, _var_name(v), a, b


def _linear_value(e, sides, v):
    """(symbol, value) from the equation e = lhs - rhs == 0, linear in the
    symbol with a coefficient that is not 0: a number, or c in a*c == 1 or
    a*c == c^2 + 1, where 0 is no solution. None without such a symbol."""
    names = [n for n in e._names() if n != v]
    alone = [str(t) for t in sides]
    names.sort(key=lambda n: alone.index(n) if n in alone else 2)
    other = None
    for n in names:
        u = Expression(_sym_s(n))
        slope = e.diff(u).expand()
        if n in slope._names() or slope.is_zero():
            continue
        rest = e.subs({u: 0})
        if slope._names():
            # (rest where the coefficient, a multiple of one symbol, is 0)
            zero = slope._names()
            left = rest
            if len(zero) == 1 and rest._names() and not (slope / Expression(_sym_s(zero[0])))._names():
                left = rest.subs({Expression(_sym_s(zero[0])): 0})
            if other is None and not left._names() and not left.is_zero():
                other = u, -rest / slope
            continue
        value = sides[1 - alone.index(n)] if n in alone else None
        if value is None or n in value._names():
            value = (-rest / slope).expand()
        return u, value
    return other


def _split_equation(e):
    """Expressions one of which is 0 when e is: the factors of its numerator,
    or a - r for the roots r of a polynomial in the one symbol a."""
    parts = []
    whole = e.simplify_rational().factor()
    for t in whole.operands() if whole._op()[0] == "mul" else [whole]:
        op = t._op()
        if op[0] == "pow":
            power = Expression(op[2])
            if not power._names() and power < 0:
                continue
            t = Expression(op[1])
        if t._names():
            parts.append(t)
    if len(parts) != 1:
        return parts
    e, names = parts[0], parts[0]._names()
    if len(names) == 1:
        u = Expression(_sym_s(names[0]))
        if e.is_polynomial(u) and e.degree(u) > 1:
            try:
                return [u - r for r, _ in e.roots(u)]
            except RuntimeError:
                pass   # (no explicit roots)
    return parts


def _term_value(e):
    """(term, value) from e == 0, for a term that is no symbol, as sin(a) or
    a^2 in a^2 + b^2 - 1: the equation as a rule for that term."""
    e = e.expand()
    for t in e.operands() if e._op()[0] == "add" else [e]:
        factors = t.operands() if t._op()[0] == "mul" else [t]
        c, u = _expr(1), _expr(1)
        for g in factors:
            c, u = (c, u * g) if g._names() else (c * g, u)
        if u._names() and u._op()[0] != "symbol":
            return u, ((c * u - e) / c).expand()
    return None


def _solved_assumptions(equations, v):
    """The solutions of the equations lhs == rhs taken together, each a dict
    {symbol or term: value} in which no value names a solved symbol: several
    for a^2 == 1, none for a contradiction. An equation in the variable v is
    left out, and so is one that nothing here can use."""
    found, steps = [], 0
    todo = [({}, list(equations))]
    while todo:
        steps += 1
        out, pending = todo.pop()
        left, rule, consistent = [], None, True
        for sides in pending:
            try:
                sides = [t.subs(out) for t in sides] if out else sides
                e = (sides[0] - sides[1]).expand()
                if not e._names():
                    if not e.is_zero() and abs(e.n()) > 1e-9:
                        consistent = False
                        break
                    continue
            except (ArithmeticError, RuntimeError, TypeError, ValueError):
                continue
            if v not in e._names():
                left.append((e, sides))
        if not consistent:
            continue
        # The linear equations first, then one splits into cases, then one
        # serves as a rule for a term.
        for way in ("linear", "split", "term"):
            for k, (e, sides) in enumerate(left):
                rest = [q for _, q in left[:k] + left[k + 1:]]
                try:
                    if way == "split":
                        parts = _split_equation(e) if steps < 100 else [e]
                        if len(parts) != 1 or (parts[0] - e).expand()._names():
                            rule = [(out, rest + [[t, _expr(0)]]) for t in parts]
                            break
                        continue
                    pair = _linear_value(e, sides, v) if way == "linear" else _term_value(e)
                    if pair is None:
                        continue
                    u, value = pair
                    if not value._names() and "." in str(value) and float(value).is_integer():
                        value = _expr(int(float(value)))   # (-1.0 is -1, as in Sage)
                    now = {}
                    for t, w in out.items():
                        if way == "linear" and t._op()[0] != "symbol" and str(u) in t._names():
                            rest.append([t, w])   # (a rule for a term in u: used again)
                        else:
                            now[t] = w.subs({u: value})
                    now[u] = value
                    rule = [(now, rest)]
                    break
                except (ArithmeticError, RuntimeError, TypeError, ValueError):
                    continue
            if rule is not None:
                break
        if rule is None:
            found.append(out)
        else:
            todo.extend(reversed(rule))
    if len(found) > 1:
        found = [out for out in found if _admitted(out)]
    return found


def _admitted(values):
    """Whether the assumed inequalities allow the values: a < 0 leaves -1 of
    the roots of a^2 == 1."""
    for q in _ASSUMPTIONS:
        if isinstance(q, Expression) and q._op()[0].startswith("rel:") and q._op()[0] != "rel:Eq":
            try:
                q = q.subs(values)
                if not isinstance(q, Expression) or not q._names():
                    if not bool(q):
                        return False
            except (ArithmeticError, RuntimeError, TypeError, ValueError):
                continue
    return True


def _divides_by_zero(e):
    """Whether e has a denominator that is 0, written out or not:
    1/((1 + sqrt(2))^2 - 2*sqrt(2) - 3)."""
    todo, seen = [e], set()
    while todo:
        t = todo.pop()
        if t._s in seen:
            continue
        seen.add(t._s)
        op = t._op()
        if op[0] == "symbol" or len(op) < 2:
            continue
        parts = t.operands()
        if op[0] == "pow" and not parts[1]._names() and parts[1].n().real() < 0:
            base = parts[0].expand()
            if base.is_trivial_zero() or (base.simplify_rational().is_trivial_zero() if base._names() else base.is_zero()):
                return True
        todo.extend(parts)
    return False


def _at_values(t, values):
    """t at the given values, those of symbols first. A term as a^2 is only
    found in what that gives once it is expanded."""
    terms = {u: w for u, w in values.items() if u._op()[0] != "symbol"}
    if not terms:
        return t.subs(values)
    t = t.subs({u: w for u, w in values.items() if u not in terms})
    return _outer_first(t if len(terms) == len(values) else t.expand(), terms)


def _reduced_powers(e):
    """e with each exponent that is a number, once its fractions cancel,
    written as that number: x^(b/(b + c) + c/(b + c) - 2) is x^(-1)."""
    todo, rules = [e], {}
    while todo:
        t = todo.pop()
        op = t._op()
        if op[0] == "symbol" or len(op) < 2:
            continue
        parts = t.operands()
        if op[0] == "pow" and parts[1]._names():
            # (its value at one point, if the difference is 0 everywhere)
            point = {Expression(_sym_s(n)): _expr(97 + 10*k*k) for k, n in enumerate(parts[1]._names())}
            power = parts[1].subs(point)
            if (parts[1] - power).simplify_rational().is_trivial_zero():
                rules[t] = parts[0]**power
                continue
        todo.extend(parts)
    return _outer_first(e, rules)


def _no_value(r, values):
    """Whether the integral r has no value at the given values of its
    parameters: x^(a + 1)/(a + 1) at a = -1."""
    try:
        r = _at_values(r, values)
    except (ArithmeticError, ValueError):
        return True
    except (RuntimeError, TypeError):
        return False   # (not shown to have none)
    try:
        return r._s in ("cu", "co") or _divides_by_zero(r)
    except (ArithmeticError, RuntimeError, TypeError, ValueError):
        return False


def _integrate_assumed(r, f, v, ends):
    """The integral r of f, computed again at the assumed values of the
    parameters when it has none there: x^(a + 1)/(a + 1) under a == -1. An
    unevaluated definite integral is computed again when the antiderivative
    has none there; at other values it keeps its parameters. Where the
    equalities leave a choice (a^2 == 1), r stands while one of the values
    suits it, as it does with no assumption."""
    equations = [[Expression(t) for t in q._op()[1:]] for q in _ASSUMPTIONS
                 if isinstance(q, Expression) and q._op()[0] == "rel:Eq"]
    while equations:
        # (those that reach the integrand's names, through others or at once)
        names = set(f._names()).union(*[e._names() for e in ends])
        linked, size = names - {v}, -1
        named = [(q, set(q[0]._names()).union(q[1]._names())) for q in equations]
        while size != len(linked):
            size = len(linked)
            linked = linked.union(*[u for _, u in named if u & linked])
        equations = [q for q, u in named if u & linked]
        general = r
        if ends and "integrate" in r._s:
            general = _integral_of(f, v, [])

        def missing(some):
            # the solutions of some equations, if general has a value at none
            cases = _solved_assumptions(some, v)
            hit = any(names.intersection(u._names()) for values in cases for u in values)
            return cases if hit and all(_no_value(general, values) for values in cases) else None

        # (only the equations it takes: the other parameters keep their names)
        cases = None
        for q in reversed(equations):
            cases = cases or missing([q])
        if cases is None and len(equations) > 1:
            cases, need = missing(equations), list(equations)
            for q in equations if cases else ():
                rest = [t for t in need if t is not q]
                fewer = missing(rest)
                if fewer:
                    need, cases = rest, fewer
        if cases is None:
            return r
        settled = {}
        for values in cases:
            try:
                parts = [_reduced_powers(_at_values(t, values)) for t in [f] + ends]
                if _divides_by_zero(parts[0]):
                    continue
            except (ArithmeticError, ValueError):
                continue   # (f itself has no value there)
            settled["|".join(t._s for t in parts)] = parts
        if not settled or "|".join(t._s for t in [f] + ends) in settled:
            return r
        if len(settled) > 1:
            # (one answer for all the cases, or none)
            answers = {}
            for g, *bounds in settled.values():
                t = _integrate_assumed(_integral_at(g, v, bounds), g, v, bounds)
                answers[t._s] = t
            return t if len(answers) == 1 else _held_integral(f, v, ends)
        [(f, *ends)] = settled.values()
        r = _integral_at(f, v, ends)
    return r


def _integral_at(f, v, ends):
    """The integral of f at values of its parameters just put in."""
    # (a constant factor c in front: the engine leaves c/x between bounds)
    c, g = _expr(1), f
    if ends and f._op()[0] == "mul":
        c, g = _expr(1), _expr(1)
        for t in f.operands():
            c, g = (c, g * t) if v in t._names() else (c * t, g)
    try:
        r = c * _integral_of(g, v, ends)
        if _divides_by_zero(r):
            # (an exponent or coefficient that is only a number once expanded)
            r = c * _integral_of(g.expand(), v, ends)
        return _held_integral(f, v, ends) if _divides_by_zero(r) else r
    except ValueError:
        if not set(g._names()) - {v} and not any(t._names() for t in ends):
            raise   # (divergent)
        return _held_integral(f, v, ends)


def _integral_of(f, v, ends):
    """The integral of f, over v or between the two ends."""
    if not ends:
        return _one("integrate", f._s, v)
    a, b = ends
    # The two Fresnel half-line integrals are equal by rotation of the
    # Gaussian integral. A finite quadrature on a mapped tail aliases them.
    side = {"c-": -1, "n0/1;": 0, "c+": 1}
    if a._s in side and b._s in side and f._op()[0] in ("fun:sin", "fun:cos"):
        rate = Expression(f._op()[1]) / Expression(_sym_s(v))**2
        if rate._s.startswith("n") and rate > 0:
            return (side[b._s] - side[a._s]) * (pi / (8 * rate)).sqrt()
    return _one("integrate", f._s, v, a._s, b._s)


def integrate(f, *args, **kw):
    """The antiderivative integrate(sin(x)^2, x) = 1/2*x - 1/4*sin(2*x), or
    the definite integral integrate(f, x, a, b) (bounds may be oo).  Found
    by Sagebrush's own integrator (tables, substitution, parts, partial
    fractions, ...); every antiderivative is checked by differentiating
    it.  Without one, the integral stays unevaluated, as in Sage.

    EXAMPLES::

        sage: integrate(x^2, x), integrate(1/x, x), integrate(x*exp(x), x)
        (1/3*x^3, log(x), (x - 1)*e^x)
        sage: integrate(sin(x), x, 0, pi), integral(exp(-x), x, 0, oo)
        (2, 1)
        sage: integrate(1/x^2, x, 1, oo), integrate(1/(x^2 + x), x, 1, oo)
        (1, log(2))
        sage: N(integrate(cos(x^2), x, 0, oo))
        0.626657068657750
        sage: integrate(1/x, x, 1, oo)
        Traceback (most recent call last):
        ...
        ValueError: Integral is divergent.

    The bounds may be given by keyword, both of them::

        sage: integrate(x^2, x, a=0, b=1), integrate(x^2, x, 0, b=1)
        (1/3, 1/3)
        sage: integrate(x^2, x, a=0)
        Traceback (most recent call last):
        ...
        TypeError: only one endpoint was given!

    An assumed value of a parameter is used where the general answer has none::

        sage: var('a'); assume(a == -1); integrate(x^a, x); forget()
        a
        log(x)

    Several assumed equalities are solved together; at other values, and
    after forget(), the general answer stands::

        sage: var('a b'); assume(a + b == 1, a == b)
        (a, b)
        sage: integrate(x^(a - b - 1), x)
        log(x)
        sage: integrate(1/x^(2*a), x), integrate(1/x^(2*a), x, 1, 2)  # sagebrush only
        (log(x), log(2))
        sage: forget(); integrate(x^(a - b - 1), x)  # sagebrush only
        x^(a - b)/(a - b)

    Without a closed form, N finds a narrow peak far from 0, of area
    pi/sqrt(2)/(1 + log(1000)) here::

        sage: v = N(integrate(1/(1 + (x - 1000)^4)/(1 + log(x)), x, 1, oo))  # sagebrush only
        sage: abs(v - 0.280919371725) < 1e-9  # sagebrush only
        True

    A derivative by a parameter goes under the integral sign::

        sage: var('y'); integrate(sqrt(1 + y*x^4 + x^7), x).diff(y)
        y
        1/2*integrate(x^4/sqrt(x^7 + x^4*y + 1), x)
    """
    if _callable(f) or isinstance(f, _Piecewise):
        return f.integral(*args, **kw)
    from _sage_matrix import Vector
    if isinstance(f, Vector):
        return Vector(integrate(e, *args, **kw) for e in f)
    v, a, b, algorithm, hold = _int_options(args, kw)
    if a is not None:   # (Sage's order of the errors)
        _int_algorithm(algorithm, args, kw)
    f, v, a, b = _int_args(f, v, a, b)
    _int_algorithm(algorithm, args, kw)
    ends = [] if a is None else [_expr(a), _expr(b)]
    if hold and algorithm not in ("maxima", "sympy"):
        return _held_integral(f, v, ends)
    try:
        r = _integral_of(f, v, ends)
        return _integrate_assumed(r, f, v, ends) if _ASSUMPTIONS else r
    except ValueError:
        # (Sage: hold has no effect beside these algorithms. SymPy's answer
        # for a divergent integral is not an error.)
        if hold and algorithm == "sympy":
            return _held_integral(f, v, ends)
        raise


def _held_integral(f, v, ends):
    """The call itself, as the engine writes an integral it can't do."""
    global _HELD
    _HELD = True
    parts = [f._s, _sym_s(v)] + [e._s for e in ends]
    return Expression("F9:integrate%d%s" % (len(parts), "".join("{%s}" % p for p in parts)))


integral = integrate


_HELD = False   # (True once integrate(hold=True) has made an integral)
_HELD_CALLS = False   # (and once hold=True has made a call)


def _release(e, quiet=False):
    """e with its integrals worked out, for the simplifications and the
    comparisons: one that integrate(hold=True) made is evaluated there, as in
    Sage.  With quiet, e itself where that fails (a divergent integral)."""
    if quiet:
        try:
            return _release(e)
        except (ValueError, TypeError, ArithmeticError, NotImplementedError):
            return e
    if _HELD_CALLS:
        e = _atoms()._released(e)
    if not _HELD or ":integrate" not in e._s:
        return e
    op = e._op()
    if op[0] == "fun:integrate":
        f, x, *ends = [_release(Expression(t)) for t in op[1:]]
        return integrate(f, x, *ends)
    rules = []
    for t in e.operands():
        if ":integrate" in t._s:
            rules += [t._s, _release(t)._s]
    return _one("subs", e._s, *rules) if rules else e


class IntegrationSteps:
    """How an antiderivative was found: integrate_steps(x*cos(x), x).

    EXAMPLES::

        sage: s = integrate_steps(x*cos(x^2), x)  # sagebrush only
        sage: s.result()  # sagebrush only
        1/2*sin(x^2)
    """

    def __init__(self, rows, f, v):
        self._rows, self._f, self._v = rows, f, v

    def result(self):
        """The antiderivative.

        EXAMPLES::

            sage: integrate_steps(x*exp(x), x).result()  # sagebrush only
            (x - 1)*e^x
        """
        return self._rows[0][4] if self._rows else integrate(self._f, self._v)

    def __repr__(self):
        if not self._rows:
            return "integrate(%s, %s): no elementary antiderivative found" % (self._f, self._v)
        out = []
        for depth, rule, var, f, r in self._rows:
            out.append("%sintegral of %s d%s = %s   [%s]" % ("  " * depth, f, var, r, rule))
        return "\n".join(out)

    __str__ = __repr__

    def _latex_(self):
        lines = []
        for depth, rule, var, f, r in self._rows:
            lines.append("%s\\int %s \\, d%s &= %s && %s" % ("\\quad " * depth, f._latex_(), var, r._latex_(), _rule_latex(rule)))
        return "\\begin{aligned}" + " \\\\ ".join(lines) + "\\end{aligned}"

    def show(self):
        """Show the steps typeset.

        EXAMPLES::

            sage: integrate_steps(x*cos(x^2), x).show()  # random  # sagebrush only
        """
        show_typeset(self)


def _rule_latex(rule):
    """A rule's name for LaTeX: "substitute u = x^2" with its math typeset."""
    def text(t):
        for a, b in (("\\", "\\textbackslash{}"), ("{", "\\{"), ("}", "\\}"), ("^", "\\textasciicircum{}"),
                     ("_", "\\_"), ("&", "\\&"), ("#", "\\#"), ("%", "\\%"), ("$", "\\$")):
            t = t.replace(a, b)
        return "\\text{%s}" % t
    if rule.startswith("substitute ") and " = " in rule:
        lhs, rhs = rule[len("substitute "):].split(" = ", 1)
        try:
            return text("substitute ") + lhs + " = " + _expr(rhs)._latex_()
        except Exception:
            pass
    return text(rule)


def integrate_steps(f, *args):
    """The steps of an antiderivative (rule by rule, with the integrals each
    rule needed), for teaching: integrate_steps(x*exp(x), x).

    EXAMPLES::

        sage: integrate_steps(x*cos(x^2), x).result()  # sagebrush only
        1/2*sin(x^2)
    """
    f, v, a, b = _int_args(f, *_int_options(args, {})[:3])
    rows = []
    rename = {}
    nice = ["u", "w", "t", "s", "r", "p", "q"]
    for line in _call("integrate_steps", f._s, v):
        if not line:
            continue
        depth, rule, var, fi, ri = line.split("\x1e")
        fe, re_ = Expression(fi), Expression(ri)
        # substitution variables (_u0, ...) get short names
        for n in set(fe._names()) | set(re_._names()) | ({var} if var.startswith("_u") else set()):
            if n.startswith("_u") and n not in rename:
                rename[n] = nice[len(rename) % len(nice)]
        sub_ = {Expression(_sym_s(k)): Expression(_sym_s(w)) for k, w in rename.items()}
        rows.append((int(depth), rule.replace("_u0", rename.get("_u0", "u")), rename.get(var, var),
                     fe.subs(sub_) if sub_ else fe, re_.subs(sub_) if sub_ else re_))
    return IntegrationSteps(rows, f, v)


def max_symbolic(*args):
    """Return the maximum, leaving comparisons with free variables symbolic.

    EXAMPLES::

        sage: max_symbolic(x, 3)
        max(x, 3)
        sage: max_symbolic([1, 2]).diff(x)
        0
    """
    if not args:
        raise ValueError("number of arguments must be > 0")
    if len(args) == 1:
        args = tuple(args[0])
        if not args:
            raise NotImplementedError("symbolic maximum of an empty iterator")
        if len(args) == 1:
            if isinstance(args[0], Expression):
                raise TypeError("'sage.symbolic.expression.Expression' object is not iterable")
            return args[0]
        r = _lifted(max_symbolic, args)
        return _symbolic_max([_operand(v) for v in args]) if r is None else r
    r = _lifted(max_symbolic, args)
    if r is not None:
        return r
    if all(isinstance(v, (int, _Fraction)) for v in args):
        return max(args)
    return _symbolic_max([_operand(v) for v in args])


def _symbolic_max(terms):
    # Only numeric atoms participate in the comparison. Constants such
    # as pi and sqrt(2) remain symbolic. Preserve argument order unless
    # at least two numbers collapse to their maximum.
    symbolic = []
    best = key = None
    for t in terms:
        v = _py_number(t._s)
        if t._op()[0] == "complex" or _algebraic(v) and not v._is_real():
            k = tuple(_py_number(_real_imag(t, i)._s) for i in (0, 1))
        elif v is not None:
            k = (v, 0)
        else:
            symbolic.append(t)
            continue
        if best is None or k > key:
            key, best = k, t
    if not symbolic:
        return best
    if len(symbolic) + 1 < len(terms):
        terms = symbolic + [best]
    return _one("fun", "max", *[v._s for v in terms])


def _reduce_calls(expr, marker, handlers):
    """Rebuild marked calls from the inside out, including calls in sums."""
    op = expr._op()
    args = [Expression(s) for s in op[1:]]
    rules = []
    for i, t in enumerate(args):
        if marker in t._s:
            args[i] = _reduce_calls(t, marker, handlers)
            rules.extend((t._s, args[i]._s))
    if op[0] in handlers and expr._s.startswith("F"):
        return handlers[op[0]](args)
    return _one("subs", expr._s, *rules) if rules else expr


_OPERATORS["max"] = max_symbolic


def _evaluate_integrals(expr, bits):
    # Reduce closed definite integrals before looking for free variables.
    # The integration variable is bound only inside the integral.
    if expr._s.startswith("F9:integrate4{"):
        return _expr(_integral_value(*expr.operands(), bits)) if _same(*expr.operands()[2:]) or _closed(expr) else expr
    rules = []
    for t in expr.operands():
        if "F9:integrate4{" in t._s:
            rules.extend((t._s, _evaluate_integrals(t, bits)._s))
    return _one("subs", expr._s, *rules) if rules else expr


def _integral_again(args):
    # (rebuilt from its operands: by its name it would be an unknown function to the engine)
    return Expression("F9:integrate%d%s" % (len(args), "".join("{%s}" % _argument(a)._s for a in args)))


def _free_names(expr):
    """The names of expr's free variables: an unevaluated integral or sum binds its own."""
    if "F9:integrate4{" not in expr._s and "F4:@sum4{" not in expr._s:
        return set(expr._names())
    parts = [_free_names(t) for t in expr.operands()]
    if expr._s.startswith(("F9:integrate4{", "F4:@sum4{")):
        parts[0].discard(str(expr.operands()[1]))
        del parts[1]
    return set().union(*parts)


def _closed(expr):
    """Whether an unevaluated integral or sum has no free variables."""
    return not _free_names(expr)


def _same(a, b):
    """Whether the ends of an integral are one number, also 2 and 2.0: its value is 0 then for any integrand."""
    if isinstance(a, float) or a._s == b._s:
        return a == b if isinstance(a, float) else True

    def exact(v):
        v = _py_number(v._s)
        if hasattr(v, "exact_rational"):
            return v.exact_rational() if _m.isfinite(v) else None
        return None if v is None or isinstance(v, float) and not _m.isfinite(v) else _Fraction(v)
    try:
        p, q = exact(a), exact(b)
        if p is not None and q is not None:
            return p == q
        # (log(4)/log(2) and 2: proved, not only near)
        return not (a._names() or b._names()) and abs(float(a) - float(b)) <= 1e-9 * abs(float(a)) and bool(a == b)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return False


def _has_closed_sum(expr):
    # (such a sum has a value, but none is computed)
    return "F4:@sum4{" in expr._s and (expr._s.startswith("F4:@sum4{") and _closed(expr) or any(map(_has_closed_sum, expr.operands())))


def _exact_floats(expr):
    """expr with each floating-point number as the rational number that it is: beside a double a sum would be one."""
    rules, todo = {}, [expr]
    while todo:
        t = todo.pop()
        op = t._op()
        if op[0] in ("float", "mp", "mpc"):
            v = _any_number(t._s)
            parts = [v.real(), v.imag()] if t._s[0] in "ghw" else [v]
            if all(map(_m.isfinite, parts)):
                parts = [_expr(_Fraction(u.exact_rational() if hasattr(u, "exact_rational") else float(u))) for u in parts]
                rules[t._s] = (parts[0] if len(parts) == 1 else parts[0] + I * parts[1])._s
        elif op[0] not in ("symbol", "rational", "complex", "constant"):
            todo.extend(Expression(s) for s in op[1:])
    return _one("subs", expr._s, *[u for rule in rules.items() for u in rule]) if rules else expr


def _integral_value(f, x, a, b, bits):
    """Machine evaluation of a held definite integral.

    Two quadratic kernels have special-function primitives. Evaluate
    these before the quadrature fallback, since a rapidly oscillating
    transformed tail can require many subdivisions.
    """
    if _same(a, b):
        from _sage_real import RealField
        return RealField(bits)(0) if bits is not None and bits > 54 else _real(0.0)
    # (15 digits are 54 bits by Sage's count, and a double has them)
    if bits is not None and bits > 54:
        return _many_digits(f, x, a, b, bits)
    ends = a, b
    a, b = float(a), float(b)
    if a == b:
        raise NotImplementedError("cannot evaluate integrate(%s, %s, %s, %s): in double precision its ends are one number" % (f, x, *ends))
    if a > b:
        return -_integral_value(f, x, *ends[::-1], None)
    if a > 0 and f._op()[0] == "mul":
        factors = f.operands()
        constants = [t for t in factors if not t._names()]
        terms = [t for t in factors if t._names()]
        if len(terms) == 2 and not any("complex(" in _call("pysrc", c._s)[0] for c in constants):
            scale = 1.0
            for c in constants:
                scale *= float(c)
            for term, weight in (terms, terms[::-1]):
                op = term._op()
                if op[:2] == ["pow", "ce"] and weight._s == log(x)._s and _m.isfinite(b):
                    rate = -Expression(op[2]) / x**2
                    if not rate._names() and float(rate) > 0:
                        v = _log_gaussian(rate, *(_exact_floats(_expr(t)) for t in ends), scale)
                        if v is None:
                            raise NotImplementedError("cannot evaluate integrate(%s, %s, %s, %s) in double precision: its parts "
                                                      "below and above 1 cancel" % (f, x, *ends))
                        return _real(v)
                if op[0] in ("fun:sin", "fun:cos") and weight._s == (x**-2)._s:
                    rate = Expression(op[1]) / x**2
                    if not rate._names() and float(rate) > 0:
                        from sage_all import CC
                        z = scale * _quadratic_tail(float(rate), a, b, op[0] == "fun:sin")
                        return CC(z) if z.imag else _real(z.real)
    # A machine float, as Sage's N gives. Unlike numerical_integral, it has no error channel for a failed run.
    return _held_quadrature(f, x, a, b)


def _many_digits(f, x, a, b, bits, unsure=None):
    """The held integral to more digits than a double has: an estimate that two runs and the double agree on, else an error."""
    from _sage_tanh_sinh import _NoValue, _definite
    f, a, b = map(_exact_floats, (f, a, b))
    if float(a) > float(b):
        return -_many_digits(f, x, b, a, bits, unsure)
    first = _in_doubles(f, x, a, b)
    try:
        return _definite(f, x, a, b, bits, first, _special_points(f, x, True), unsure)
    except _NoValue as err:
        why = str(err)
    if first is not None:
        why += ". Its .n() gives the value in double precision, and numerical_integral an estimate of the error too"
    raise NotImplementedError("cannot evaluate integrate(%s, %s, %s, %s) at %s bits: %s" % (f, x, a, b, bits, why))


def _in_doubles(f, x, a, b):
    """The integral as .n() gives it, or None: also if the ends, as doubles, have lost their distance."""
    try:
        p, q = float(a), float(b)
        if _m.isfinite(p) and _m.isfinite(q) and abs(q - p - float(_expr(b) - _expr(a))) > 1e-14 * abs(q - p):
            return None
        return complex(_integral_value(f, x, a, b, 53))
    except (ValueError, ArithmeticError, NotImplementedError):
        return None


def _closed_integrals(expr):
    """The strings of the integrals without free variables in expr, the outermost ones."""
    if "F9:integrate4{" not in expr._s:
        return set()
    if expr._s.startswith("F9:integrate4{") and (_same(*expr.operands()[2:]) or _closed(expr)):
        return {expr._s}
    return set().union(*map(_closed_integrals, expr.operands()))


def _integrals_inside(expr, bits):
    """The value of an expression with unevaluated integrals in it, to more digits than a double has.

    The integrals are put in as rational numbers, right to w bits, and the rest is certified. The answer is given if it stays
    the same when the last bits of each integral change: what the operations around them lose shows there."""
    from _sage_real import ComplexField, ComplexNumberMP, RealField, _certified_n, evaluate
    expr = _exact_floats(expr)
    held = {t: Expression(t).operands() for t in _closed_integrals(expr)}
    zero = [t for t, (f, x, a, b) in held.items() if _same(a, b)]
    if zero:
        expr = _one("subs", expr._s, *[u for t in zero for u in (t, "n0/1;")])
        return expr.n(bits)
    extra = 32
    while extra <= 3 * bits + 256:
        w = bits + extra
        values = {}
        for t, args in held.items():
            unsure = set()
            v = _many_digits(*args, w, unsure)
            parts = [_Fraction(u.exact_rational()) for u in ((v.real(), v.imag()) if isinstance(v, ComplexNumberMP) else (v, RealField(w)(0)))]
            # (what each part may be off by: a part that may be 0 or not can have either sign)
            size = max(map(abs, parts))
            values[t] = [(p, (size if k in unsure else p) / (1 << (w - 8))) for k, p in enumerate(parts)]
        found = []
        # (one part of one integral at a time: together, their changes may cancel as in 2*A - 3*B = 0)
        nudges = [(None, 0, 0)] + [(t, k, sign) for t, parts in values.items() for k in (0, 1) if parts[k][1] for sign in (1, -1)]
        for one, which, sign in nudges:
            rules = []
            for t, parts in values.items():
                re, im = (p + (sign * off if t == one and k == which else 0) for k, (p, off) in enumerate(parts))
                rules.extend((t, (_expr(re) + (I * _expr(im) if im else 0))._s))
            e = _one("subs", expr._s, *rules)
            try:
                v = _certified_n(e, bits + 16)
            except NotImplementedError:
                break  # (0, or as good as 0)
            found.append(evaluate(e, w) if v is None else v)
        if len(found) == len(nudges) and found[0] and all(abs(v - found[0]) <= abs(found[0]) >> (bits + 6) for v in found[1:]):
            v = found[0]
            return (ComplexField if isinstance(v, ComplexNumberMP) else RealField)(bits)(v)
        extra *= 3
    raise NotImplementedError(
        "cannot evaluate %s at %s bits: the value is 0 or too close to it for a number of correct digits" % (expr, bits))


def _held_quadrature(f, x, a, b, exact=False):
    """N(integral(f, x, a, b, hold=True)). exact: samples that rounding can spoil are computed exactly. This is slow, so
    it is done only where a bound of their errors isn't enough."""
    from _sage_quadrature import _integrate, _in_parts, _confirmed
    notes = {"exact": exact}
    finite = _m.isfinite(a) and _m.isfinite(b)
    points = [0.0, 0.5 * (a + b)] if finite else [0.0]
    try:
        g = _integrand(f, None, notes)
        if not callable(g):
            v = g * (b - a)
            return _real(v) if v != v else v   # (0 on an unbounded interval is NaN)
        ends = []
        try:
            v = _integrate(g, a, b, 1e-6, 1e-6, 87, 6, "qag", checked=True, ends=ends)
            if ("overflow" in notes or "hidden" in notes) and finite:
                # (1/cosh(x) on [0, 10^6] is 0 at every sample: look at each scale)
                v = _in_parts(g, a, b, points + [t * 8.0 ** k for k in range(20) for t in (-1, 1)])
        except ValueError as err:
            if "converge" not in str(err):
                raise
            # A singular point at 0 or in the middle is an endpoint of each part, never a sample.
            v = _in_parts(g, a, b, points)
        overflow = "overflow" in notes

        def noise(lo, hi):
            rough = notes.get("rough", {})
            return _rough_total(sorted(t for t in rough if lo <= t <= hi), rough, lo, hi)
        v = _confirmed(g, a, b, v, _special_points(f, x), ends, lambda: "watched" in notes, noise)
        if overflow and abs(v) < 1e-6:
            raise ValueError("numerical integration did not converge")  # (or a peak that no sample met)
        if "rough" in notes:
            # (samples with a bound of the error alone: together they must not matter)
            total = _rough_total(sorted(set(notes["seen"])), notes["rough"], a, b)
            if abs(v) <= total < 1e-20:
                return 0.0
            if "skipped" in notes and total > 1e-6 * abs(v) or total > (1e-4 * abs(v) or 1e-20):
                raise ValueError("numerical integration did not converge")
        return v
    except (TypeError, ValueError) as err:
        if "skipped" in notes and not exact:
            return _held_quadrature(f, x, a, b, True)
        # a complex value: exp(I*x), or x^(1/3) and log(x) left of 0
        names, values = [x._names()[0]], {}
        fast, hidden = _ieee(f, names, True), _infinite_divisor(f, names, True)

        def at(t):
            if t not in values:
                try:
                    v = complex(fast(t))
                    if not (_m.isfinite(v.real) and _m.isfinite(v.imag)) or hidden(t):
                        try:
                            v = complex(f.subs({x: _expr(_Fraction(float(t)))}).n())
                        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
                            pass
                    values[t] = v
                except (TypeError, NotImplementedError, AttributeError):
                    values[t] = complex(f.subs({x: _real(t)}))
            return values[t]
        try:
            if isinstance(err, ValueError) and not any(_m.isfinite(at(t).imag) and at(t).imag for t in notes.get("domain", ())):
                raise err
            parts = []
            for g in (lambda t: at(t).real, lambda t: at(t).imag):
                try:
                    if not finite and a < 0 < b:
                        raise ValueError  # (each tail by itself: those of 1/(x + I) cancel, and it diverges)
                    parts.append(_integrate(g, a, b, 1e-6, 1e-6, 87, 6, "qag", checked=True))
                except ValueError:
                    parts.append(_in_parts(g, a, b, points))
        except (TypeError, NotImplementedError):
            raise err from None
        from sage_all import CC
        return CC(*parts)


def _rough_total(at, rough, a, b):
    """A bound of the error of an integral from a to b that was sampled at the sorted points at. rough[t] is a bound of
    the error of the sample at t, and whether it is as large as the sample. Where that is so from some T to oo, the
    integrand is hidden by its rounding, and falls further when the integral converges: what is past 4*T doesn't count."""
    def edge(points):
        last = _INF
        for t in points:
            if not rough.get(t, (0, False))[1]:
                break
            last = max(abs(t), 1.0)
        return 4 * last

    left = edge(at) if _m.isinf(a) else _INF
    right = edge(reversed(at)) if _m.isinf(b) else _INF
    total = 0.0
    for i, t in enumerate(at):
        if t in rough and -left <= t <= right:
            low = at[i - 1] if i else a if _m.isfinite(a) else 2 * t
            high = at[i + 1] if i + 1 < len(at) else b if _m.isfinite(b) else 2 * t
            total += rough[t][0] * abs(high - low) / 2
    return total


def _held_sample(f, names, fast, notes):
    """The integrand of a held integral, for N: fast where no part of f is past the doubles, else computed with an
    exponent that has no bound. notes receives an "overflow", or "hidden" where only a divisor by a special function is
    past the doubles, and the points outside the "domain"."""
    hidden, wide = _infinite_divisor(f, names, False), None

    try:
        watch = _watch(f, names)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError, SyntaxError):
        watch = None

    misses, ball, last = 0, None, (None, None)

    def bounded(t):
        nonlocal ball, last
        if ball is None:
            ball = _ball_callable(f, names)
        if last[0] != t:
            last = t, ball(t)
        return last[1]

    def known(c, r):
        return c == c and (r < -1100 or c != 0 and r < _m.log2(abs(c)) - 40)

    def doubtful(c, r, w):
        """Whether the bound doesn't confirm the value w."""
        if c != c or not _m.isfinite(w):
            return c != c and not w and r == 0  # (0/0 of two parts that are too small)
        return r > (_m.log2(abs(w)) if w else -1000) - 20 or abs(c - w) > 2.0 ** r + 1e-9 * abs(w)

    def counted(c, r, most):
        """Count the values c whose bound 2^r matters: a quadrature that goes for ever finer digits must end."""
        if r > (_m.log2(abs(c)) if c else -_INF) - 30:
            notes["blurred"] = notes.get("blurred", 0) + 1
            if notes["blurred"] > most:
                raise ValueError("numerical integration did not converge")  # (_held_quadrature tries exact samples)

    def agree(c, v):
        """Whether the doubles' value v is c: noise would differ (1/x^2, beside a difference that is 0 in both)."""
        return c != 0 and abs(c - v) <= 1e-3 * abs(c)

    def skipped(t, c, r, v):
        """The doubles' value v at t, or the value c within 2^r where v isn't: notes receive the bound."""
        counted(c, r, 30000)
        notes.setdefault("skipped", 0)
        far = 2.0 ** r
        if agree(c, v):
            pass
        elif abs(v) <= far and abs(c) <= 16 * far:
            v, far = 0.0, far + abs(c)  # (both are mostly noise, for which a quadrature would subdivide)
        elif abs(c) <= far:
            c, far = 0.0, far + abs(c)  # (as here)
            v = 0.0
        notes.setdefault("rough", {})[t] = far, abs(c) <= far
        return v if abs(c - v) <= far else c

    def tried(t):
        nonlocal misses
        exact = _exact_sample(f, names, t) if misses < 12 else _m.nan
        misses = 0 if exact == exact else misses + 1
        return exact

    def exactly(t, w, v=_m.nan):
        """The value at t from exact arithmetic, or w: not tried again after 12 points in a row without one. Before
        that (unless notes ask for exact values), and where w is NaN too, a value with a bound of its error, which notes
        receive: _held_quadrature adds them up. v is the doubles' value."""
        c, r = bounded(t)
        rough = notes.setdefault("rough", {})
        if known(c, r):
            if not c:
                rough[t] = 0.0, True
            return c
        if c == c and r < -20 and not notes["exact"]:
            return skipped(t, c, r, w)
        exact = _m.nan if notes["exact"] else tried(t)
        if exact == exact:
            return exact
        if c == c and r < -20:
            if notes["exact"]:
                counted(c, r, 5000)
            far = 2.0 ** r
            blurred = abs(c) <= far
            if blurred and not agree(c, w) and not agree(c, v):
                c, far = 0.0, far + abs(c)  # (noise, which would add up over a long range)
            rough[t] = far, blurred
            return c
        return _m.nan if w == w and doubtful(c, r, w) else w

    def absorbed(t, v, gone):
        nonlocal wide
        notes["watched"] = True
        if notes["exact"]:
            # (first: it is faster than the bound, and has no noise that a quadrature would subdivide for. But
            # 1 + 3^(-t^2) has millions of digits at t = 2000, and no part of them matters)
            c, r = bounded(t) if gone else (_m.nan, _INF)
            if c and c == c and r < _m.log2(abs(c)) - 53:
                return c
            w = tried(t)
            if w == w:
                return w
        c, r = bounded(t)
        if known(c, r):
            if not c:
                notes.setdefault("rough", {})[t] = 0.0, True
            return c
        if c == c and r < -20 and not notes["exact"]:
            return skipped(t, c, r, v)
        if wide is None:
            wide = _wide_callable(f, names)
        w, rough = wide(t)
        if w != w or rough or doubtful(c, r, w):
            w = exactly(t, w, v)
        elif not w:
            notes.setdefault("rough", {})[t] = 0.0, True
        if w != w:
            return w  # (no evaluation decides: v may be anything)
        if not _m.isfinite(w) or abs(w - v) <= 1e-9 * abs(w):
            return v
        # (v differs from w by the rounding of its sums alone)
        return v if c == c and v and r < _m.log2(abs(v)) - 20 and abs(c - v) <= 2.0 ** r else w

    seen = notes.setdefault("seen", []).append

    def sample(t):
        nonlocal wide
        seen(t)
        past, special = True, False
        try:
            v = fast(_IntegrationPoint(t))
            if _m.isfinite(v):
                kind = hidden(t)
                if not kind:
                    part = watch is not None and watch(t)
                    return absorbed(t, v, part == "gone") if part else v
                special = kind == "special"
        except ZeroDivisionError:
            past, v = False, _INF
        except OverflowError:
            v = _INF
        except ValueError as err:
            if "cannot evaluate" in str(err) or "converge" in str(err):
                raise
            notes.setdefault("domain", []).append(t)
            return _m.nan
        if wide is None:
            wide = _wide_callable(f, names)
        w, rough = wide(t)
        if past or _m.isfinite(w):
            e = tried(t) if notes["exact"] else _m.nan
            c, r = (e, -_INF) if e == e else bounded(t)
            if e == e:
                w = e
            elif c and known(c, r):
                w = c
            elif w != w or rough or doubtful(c, r, w):
                w = exactly(t, w)
        if past:
            # (the tail of x^4/gamma(x) is no sign of a peak that no sample met)
            notes["hidden" if special else "overflow"] = t
        return w if past or _m.isfinite(w) else v
    return sample


# functions whose values pass the doubles, or are 0 only because they are so small
_GROWING = {"exp", "sinh", "cosh", "gamma", "factorial", "erfc", "Ei", "beta", "binomial"}


def _watch(f, names):
    """A function of t: whether a part of f is infinite at t or below the normal doubles, or one is tiny and another
    huge, so that doubles can give a wrong finite value: gamma(x)*exp(x)*x^(-x) is 0 at x = 150, where x^(-x) is, and
    so is exp(-x)^(1/x) at x = 750. Or whether the rounding of a sum matters more than its size: the sum cancels,
    (1 + s) - 1, or a function or a large power of it does, log(1 + s) or (1 + s)^(1/s). None for an f whose parts
    stay among the doubles."""
    parts, sums, near, powers, seen, todo, grows = [], [], [], [], set(), [f], False
    while todo:
        t = todo.pop()
        if t._s in seen or not t._names():
            continue
        seen.add(t._s)
        op = t._op()
        if op[0] == "symbol":
            continue
        args = [Expression(s) for s in op[1:]]
        todo.extend(args)
        if op[0] == "add":
            sums.append("(%s,)" % ", ".join(_call("pysrc", a._s)[0] for a in args))
        elif op[0] == "pow" and args[1]._names() and _has_sum(args[0]):
            powers.append("(%s, %s)" % tuple(_call("pysrc", a._s)[0] for a in args))
        elif op[0].startswith("fun:") and len(args) == 1 and _has_sum(args[0]):
            near.append("(%s, %s)" % (_call("pysrc", t._s)[0], _call("pysrc", args[0]._s)[0]))
        if op[0].startswith("fun:"):
            grows = grows or op[0][4:] in _GROWING
        elif op[0] == "pow":
            grows = grows or bool(args[1]._names()) or abs(complex(args[1])) > 20
        elif op[0] != "mul":
            continue
        parts.append(_call("pysrc", t._s)[0])
    # (or a constant past the doubles: gamma(200))
    if not grows and not _re.search(r"\binf\b", _call("pysrc", f._s)[0]):
        return None
    values, *others = (eval("lambda _v_%s: (%s)" % (names[0], "".join(p + ", " for p in ps)), dict(_FAST_GLOBALS, inf=_INF))
                       for ps in (parts, sums, near, powers))

    def loses(t):
        sums, near, powers = (g(t) for g in others)
        return (any(abs(sum(s)) < 1e-9 * max(map(abs, s)) for s in sums) or any(abs(v) < 1e-9 * min(abs(a), 1.0) for v, a in near)
                or any(abs(n) > 1e6 for a, n in powers))

    def watch(t):
        try:
            sizes = [abs(v) for v in values(t)]
        except OverflowError:
            return "gone"
        except (ArithmeticError, ValueError, TypeError, NotImplementedError):
            return False
        low, high = min(sizes), max(sizes)
        if not low or high == _INF:
            return "gone"
        if low < 2.0 ** -1022 or low < 1e-100 and high > 1e100:
            return True
        try:
            return loses(t)
        except (ArithmeticError, ValueError, TypeError, NotImplementedError):
            return False
    return watch


def _has_sum(f):
    """Whether a sum with a variable is part of f."""
    op = f._op()
    return bool(f._names()) and op[0] != "symbol" and (op[0] == "add" or any(_has_sum(Expression(s)) for s in op[1:]))


def _exact_callable(f, names):
    """f as a function of doubles where a constant in it is past them (x*gamma(200) - gamma(201)): from exact values."""
    symbols = [Expression(_sym_s(n)) for n in names]

    def at(*args):
        if not all(map(_m.isfinite, args)):
            raise ValueError("math domain error")
        v = f.subs({s: _expr(_Fraction(float(t))) for s, t in zip(symbols, args)}).n()
        try:
            return float(v)
        except TypeError:
            raise ValueError("math domain error") from None
    return at


def _exact_sample(f, names, t):
    """f at the double t, from its exact value there; NaN when it has none."""
    try:
        return float(f.subs({Expression(_sym_s(names[0])): _expr(_Fraction(float(t)))}).n())
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return _m.nan


def _infinite_divisor(f, names, principal):
    """A function of t: whether a divisor in f is infinite at t ("special" when all of those are special functions).
    A product past the doubles raises no error, and 1/oo is 0: e^x/(3 + e^x*(1 + x)) would be 0 at x = 705."""
    body = _call("pysrc", f._s)[0]
    bases, i = [], body.find(" ** (-")
    while i >= 0:
        # the base ends here: a name, or (...) or _m.f(...)
        j, depth = i, 0
        while j > 0 and (depth or body[j - 1] not in "( "):
            j -= 1
            depth += (body[j] == ")") - (body[j] == "(")
        if any(t in body[j:i] for t in ("_m.", "**", "_sp(", "_gamma(")):
            bases.append(body[j:i])
        i = body.find(" ** (-", i + 1)
    if not bases:
        return lambda t: False
    special = ["_m." not in b and "**" not in b for b in bases]
    values = _ieee_source("(%s,)" % ", ".join(bases), names, principal)

    def hidden(t):
        found = False
        for v, kind in zip(values(t), special):
            if _m.isinf(abs(getattr(v, "v", v))):
                if not kind:
                    return True
                found = "special"
        return found
    return hidden


def _wide_callable(f, names):
    from _sage_quadrature import _wide, _Wide, _WideMath
    m = _WideMath(_M)
    env = dict(_FAST_GLOBALS, inf=_Wide(_m.nan), _m=m, _gamma=m.of(_gamma, "gamma"),
               _sp=lambda name, *v: m.of(lambda *w: _sp(name, *w), name if name in ("gamma", "erf", "erfc", "Ei") and len(v) == 1 else None)(*v),
               _sgn=m.of(_sgn), __builtins__={"abs": abs, "float": float, "complex": m.number})
    fast = eval("lambda _v_%s: %s" % (names[0], _call("pysrc", f._s)[0]), env)

    def at(t):
        # (the value, and whether its last digits are noise, which a quadrature would subdivide for)
        v = _wide(fast(_Wide(t, exact=True)))
        w = float(v) if v.err < 1e-11 else _m.nan
        if w != w and _m.isfinite(v.m) and v._top() < -1000:
            # (few digits are known, but it is tiny: Ei(-740))
            return _m.ldexp(v.m, max(v.e, -1100)), False
        if not w and v.m:
            return _m.copysign(5e-324, v.m), False  # (tiny, not a difference that was lost)
        return w, v.err > 2e-14 and w != 0
    return at


def _ball_callable(f, names):
    """f as a function of a double: its value and log2 of a bound of that value's error, NaN when none is found."""
    from _sage_quadrature import _Ball, _BallMath, _ball, _ball_value
    m = _BallMath(_M)

    def number(re, im=0.0):
        raise TypeError("must be real number, not complex")

    env = dict(_FAST_GLOBALS, _literal=_ball, inf=_Ball(_m.nan), _m=m, _gamma=m.of(_gamma, "gamma"),
               _sp=lambda name, *v: m.of(lambda *w: _sp(name, *w), name if name in ("gamma", "erf", "erfc", "Ei") and len(v) == 1 else None)(*v),
               _sgn=m.of(_sgn), __builtins__={"abs": abs, "float": float, "complex": number})
    # (2.0 ** 0.8 would be a rounded double)
    source = _re.sub(r"(?<![\w\]])\((-?[\d.]+(?:e[-+]?\d+)?)\)", r"_literal(\1)", _call("pysrc", f._s)[0])
    fast = eval("lambda _v_%s: %s" % (names[0], source), env)
    return lambda t: _ball_value(fast, t)


def _ieee(f, names, principal):
    """f's value at floats by the rules of C's doubles: past them is infinite, so 1/cosh(1000) is 0; outside the
    domain is NaN or, with principal, the complex principal value."""
    fast = _ieee_source(_call("pysrc", f._s)[0], names, principal)
    return lambda *args: getattr(v := fast(*args), "v", v)


def _ieee_source(body, names, principal):
    from _sage_quadrature import _Double, _DoubleMath
    m = _DoubleMath(_M, principal)
    env = dict(_FAST_GLOBALS, inf=_INF, _m=m, _gamma=m.of(_gamma), _sp=lambda name, *v: m.of(lambda *w: _sp(name, *w))(*v),
               _sgn=m.of(_sgn), __builtins__={"abs": abs, "float": float, "complex": m.number})
    fast = eval("lambda %s: %s" % (", ".join("_v_" + n for n in names), body), env)
    return lambda *args: fast(*(_Double(float(t), principal) for t in args))


def _special_points(f, x, roots=False):
    """Where f may have a narrow peak or a kink: the zeros of its linear
    subexpressions and the vertices of its quadratic ones, as doubles; with roots, the zeros of those too."""
    points, seen, todo = set(), set(), [f]
    while todo:
        t = todo.pop()
        if t._s in seen or not t._names():
            continue
        seen.add(t._s)
        op = t._op()
        if op[0] == "symbol":
            points.add(0.0)
            continue
        todo.extend(Expression(s) for s in op[1:])
        if op[0] not in ("add", "mul", "pow"):
            continue
        d, q = t.diff(x), t
        if d._names():
            t, d = d, d.diff(x)
        if not d._names() and not d.is_trivial_zero():
            try:
                points.add(float(-t.subs({x: 0}) / d))
                if roots and q is not t:
                    p = float(-t.subs({x: 0}) / d)
                    square = -2 * float(q.subs({x: p})) / float(d)
                    if square > 0:
                        points.update((p - _m.sqrt(square), p + _m.sqrt(square)))
            except (ArithmeticError, TypeError, ValueError):
                pass
    return sorted(p for p in points if _m.isfinite(p))


def _quadratic_tail(rate, a, b, sine):
    # Substitute u = rate*x^2 and split sine or cosine into exponentials.
    # The two upper incomplete gamma terms are complex conjugates.
    import mpmath as mp
    root = _m.sqrt(2 * rate)

    def tail(t):
        if _m.isinf(t):
            return 0j
        with mp.workprec(53):
            z = complex(mp.gammainc(-0.5, complex(0, rate*t*t)))
        if sine:
            return ((-1+1j) * root * z - (1+1j) * z.conjugate() * root) / 8
        return ((1+1j) * root * z + (1-1j) * z.conjugate() * root) / 8

    return tail(a) - tail(b)


def _log_gaussian(rate, a, b, scale):
    """scale times the integral of exp(-rate*x^2)*log(x) from a to b, exact numbers with 0 < a < b; None if it cancels."""
    # Integration by parts gives sqrt(pi)/2 erf(u) log(x) - u H(u),
    # divided by sqrt(rate), with u = sqrt(rate)*x and H a 2F2.
    import mpmath as mp
    from _sage_quadrature import _integrate
    r, p, q = float(rate), float(a), float(b)
    root, half_gamma = _m.sqrt(r), _m.sqrt(_m.pi) / 2

    def primitive(t):
        u = root * t
        erf_u = _m.erf(u)
        if erf_u == 1:
            # The complementary tail is below roundoff. Use the limiting
            # logarithmic moment, psi(1/2) = -EulerGamma - 2 log(2).
            h = (half_gamma / u) * (_m.log(u) + float(mp.euler) / 2 + _m.log(2))
        else:
            h = float(mp.hyper([0.5, 0.5], [1.5, 1.5], -u*u))
        return half_gamma * erf_u * _m.log(t) - u * h

    with mp.workprec(53):
        left, right = primitive(p), primitive(q)
    if abs(right - left) > 0.125 * max(abs(left), abs(right)):
        return scale * ((right - left) / root)

    # The two values cancel. Every width and distance from 1 below is a difference of the exact ends, rounded once.
    def power(c, v):
        # (an exponent of -10^6 needs more digits than a double has)
        return mp.exp(-mp.mpf(str((rate * c**2).n(90)))) * v

    def part(c, d):
        # From c to d, on one side of 1. With u = root*(x - c), what exp(-rate*c^2) leaves is smooth and dies out by u = end.
        low, beyond = root * float(c), float(c - 1)
        end = min(root * float(d - c), 42 / (low + _m.sqrt(low * low + 42)))
        log = (lambda h: _m.log1p(beyond + h)) if abs(beyond) <= 0.5 else lambda h: _m.log(float(c) + h)
        return power(c, _integrate(lambda u: _m.exp(-u * (2 * low + u)) * log(u / root), 0.0, end, 0.0, 5e-14, 87, 6, "qag")[0] / root)

    one, below, above = _expr(1), float(1 - a), float(b - 1)
    m = min(below, above)
    with mp.workprec(80):
        if m <= 0:
            parts = [part(a, b)]
        elif m > 0.5 or r * m > 20:
            parts = [part(a, one), part(one, b)]
        else:
            # The values at 1 - u and 1 + u together: each of the two terms is negative.
            both = _integrate(lambda u: _m.exp(-r * u * u) * (_m.cosh(2 * r * u) * _m.log1p(-u * u) - 2 * _m.sinh(2 * r * u) * _m.atanh(u)),
                              0.0, m, 0.0, 5e-14, 87, 6, "qag")[0]
            parts, more = [power(one, both)], float(a + b - 2)
            if more:
                parts.append(part(2 - a, b) if more > 0 else part(a, 2 - b))
        total = sum(parts)
        if abs(total) < max(map(abs, parts)) / 256:
            return None
        return scale * total


class _IntegrationPoint(float):
    # Integer powers in a compiled symbolic integrand use binary powering.
    def __pow__(self, n):
        if _m.isfinite(n) and int(n) == n:
            from _sage_rdf import _ipow
            return _ipow(float(self), int(n))
        if n == -0.5:
            return 1 / _m.sqrt(self)
        return float(self) ** n


class _NIntegralPoint(float):
    # The two interfaces round fractional powers differently. This can
    # change the extrapolation error and hence the evaluation count.
    def __pow__(self, n):
        if n == -0.5:
            return 1 / _m.sqrt(self)
        if self > 0 and n % 1:
            return _m.exp(n * _m.log(self))
        return float(self) ** n


# rewritten from public sources: Sage 10.10 printed answers, DECISIONS-8, SPEC-7
def _numeric_callable(expr, names, domain):
    def evaluate(*values):
        if len(values) != len(names):
            raise TypeError("Supply one value per variable.")
        # Avoid rounding a coefficient to the precision of the sample.
        if isinstance(expr._s, _AlgebraicWire):
            values = [_exact_values(_expr(v)) if _inexact(v) or type(v).__name__ == "ComplexDoubleElement"
                      else v for v in values]
            if any(v is None for v in values):
                raise ValueError("Supply finite numerical arguments.")
        result = expr.subs(dict(zip(names, values)))
        try:
            return domain(result)
        except TypeError as err:
            raise ValueError("Cannot evaluate this expression in the requested field.") from err
    return evaluate


# rewritten from public sources: Sage 10.10 printed answers, DECISIONS-10 §14, SPEC-7
def fast_callable(expr, vars, domain=None):
    """Evaluate a symbolic expression with inputs and constants in domain."""
    import sage_all as sa
    from _sage_real import RealField_, ComplexField_, RealIntervalField_
    interval = isinstance(domain, RealIntervalField_)
    floating = isinstance(domain, (RealField_, ComplexField_)) or domain in (sa.RR, sa.RDF, sa.CC, sa.CDF)
    if not (interval or floating or domain in (None, sa.ZZ, sa.QQ)):
        raise NotImplementedError("Choose ZZ, QQ, a floating field or a real interval field.")
    expr = _expr(expr)
    names = [_var_name(x) for x in vars]

    def convert(v):
        if domain is None:
            return v
        if interval and isinstance(v, Expression) and v._s.startswith("z"):
            raise ValueError("A nonreal value has no real interval.")
        return domain(v)

    def compile_term(t):
        if t._s.startswith("s"):
            index = names.index(_var_name(t))
            return lambda values: values[index]
        if not t.variables():
            v = _py_number(t._s)
            if domain is not None and _algebraic(v) and v._is_rational():
                v = v._q()
            constant = convert(t if v is None else v)
            return lambda values: constant
        tag, *args = t._op()
        op = t.operator()
        if tag == "pow" and args[1].startswith("n") and args[1].endswith("/1;"):
            power = _py_number(args[1])
            base = compile_term(Expression(args[0]))
            if domain is None and power < 0:
                def reciprocal(values):
                    v = base(values)
                    return (sa.QQ(v) if isinstance(v, int) else v) ** power
                return reciprocal
            if domain is sa.CDF:
                from _sage_rdf import _ipow
                return lambda values: convert(_ipow(base(values), power))
            return lambda values: convert(base(values) ** power)
        if tag == "pow" and args[0] == "ce":
            tag, args, op = "fun:exp", args[1:], exp
        if tag == "pow" and args[1] == "n1/2;":
            tag, args, op = "fun:sqrt", args[:1], sa.sqrt
        children = [compile_term(Expression(a)) for a in args]

        def apply(values):
            operands = [child(values) for child in children]
            if tag in ("add", "mul"):
                result = operands[0]
                for v in operands[1:]:
                    result = op(result, v)
                return result
            if interval and tag == "pow":
                a, b = operands
                if a._lo <= 0:
                    raise NotImplementedError("Use a positive interval for a nonintegral power.")
                lo, hi = (domain(log(_expr(t))) for t in (a._lo, a._hi))
                return (domain(lo._lo, hi._hi) * b).exp()
            if interval and tag in ("fun:sin", "fun:cos"):
                a, = operands
                m = (a._lo + a._hi) / 2
                return domain(op(_expr(m))) + domain(a._lo - m, a._hi - m)
            return convert(op(*operands))
        return apply

    if (floating and isinstance(expr._s, _AlgebraicWire)
            and any(not v._is_real() for v in expr._s.atoms.values())):
        certified = _numeric_callable(expr, names, domain)
        operation = lambda values: certified(*values)
    else:
        operation = compile_term(expr)

    def evaluate(*values):
        if len(values) != len(names):
            raise TypeError("Supply one value per variable.")
        return operation([convert(v) for v in values])
    return evaluate


def _compose_fast(expr, names, marker):
    # Compile children unsupported by the scalar code generator separately,
    # then pass their values as extra positional arguments to the parent.
    if marker not in expr._s:
        return expr._fast_callable(names)
    if marker in ("P{", "n-1/2;") and expr._op()[0] == "pow":
        # Preserve the respective rounding conventions on compound bases
        # too. The scalar generator already emits sqrt for positive halves.
        base, exponent = expr.operands()
        if exponent._s.startswith("n") and exponent._s != "n1/2;":
            power = float(exponent)
            inner = _compose_fast(base, names, marker)
            point = _NIntegralPoint if marker == "P{" else _IntegrationPoint
            return lambda *args: point(inner(*args)) ** power
    if marker == "F3:log" and expr._op()[0] == "fun:log":
        inner = _compose_fast(expr.operands()[0], names, marker)

        def logarithm(*args):
            value = inner(*args)
            return -_INF if value == 0 else _m.log(value)
        return logarithm
    if marker == "F4:@max" and expr._op()[0] == "fun:max":
        return expr._fast_callable(names)
    rules, functions = [], []
    inputs = list(names)
    for t in expr.operands():
        if marker in t._s and t._s not in rules:
            name = "_arg%d" % len(inputs)
            while name in inputs:
                name += "_"
            inputs.append(name)
            rules.extend((t._s, _sym_s(name)))
            functions.append(_compose_fast(t, names, marker))
    if not rules:
        return expr._fast_callable(names)
    outer = _one("subs", expr._s, *rules)._fast_callable(inputs)
    return lambda *args: outer(*args, *(g(*args) for g in functions))


def _integrand(f, params, notes=None):
    if _is_symbolic_function(f):
        names = [str(v) for v in f.arguments()]
        f = f.expression()
    elif isinstance(f, Expression):
        names = f._names()
    if isinstance(f, Expression):
        if not names:
            return float(f)
        args = () if params is None or len(names) == 1 else tuple(map(float, params))
        if len(names) != 1 + len(args):
            raise ValueError("The function to be integrated depends on %d variables (%s), and so cannot be "
                             "integrated in one dimension. Please fix additional variables with the 'params' argument"
                             % (len(names), ", ".join(names)))
        fast = _compose_fast(f, names, "n-1/2;")
        if notes is not None:
            return _held_sample(f, names, fast, notes)

        def sample(t):
            try:
                return fast(_IntegrationPoint(t), *args)
            except ZeroDivisionError:
                return _INF
            except OverflowError:
                # (a part is past the doubles, not always the value: x/(e^x - 1) at x = 1000)
                return _ieee(f, names, False)(t, *args)
            except ValueError as err:
                if "cannot evaluate" in str(err):
                    raise
                return _m.nan
        return sample
    if hasattr(f, "_fast_callable"):
        return f._fast_callable()
    if not callable(f):
        if isinstance(f, (str, bytes)):
            raise TypeError("must be real number, not %s" % type(f).__name__)
        return float(f)
    name = getattr(f, "__name__", None)
    if _functions.get(name) is f:
        raise TypeError("must be real number, not Function_%s" % name)
    if params:
        return lambda t: f(t, params)
    code = getattr(f, "__code__", None)
    if code and code.co_argcount > (2 if getattr(f, "__self__", None) is not None else 1):
        raise ValueError("Integrand has parameters but no parameters specified")
    return f


def _quadrature_integer(value):
    if value is None or isinstance(value, (str, bytes)):
        raise TypeError("an integer is required")
    return int(value)


def numerical_integral(func, a, b=None, algorithm="qag", max_points=87, params=None, eps_abs=1e-6, eps_rel=1e-6, rule=6):
    """Return the integral and its absolute error estimate.

    QAG bisects the interval of greatest estimated error, up to
    max_points intervals. Rules 1 through 6 use 15, 21, 31, 41, 51 and
    61 points. QAGS extrapolates the adaptive 21-point rule.
    QNG uses successive 21, 43 and 87 point Patterson rules
    without subdivision. All return the final estimate even when the
    requested tolerance is unmet.

    EXAMPLES::

        sage: numerical_integral(x, [0, 1])
        (0.5, 5.551115123125783e-15)
        sage: numerical_integral(sqrt(x), 0, 1, max_points=1)
        (0.6666668625761593, 4.0514966681224663e-05)
    """
    from _sage_quadrature import _integrate
    if b is None or isinstance(a, (tuple, list)):
        a, b = a[0], a[1]
    float_infinite = any(type(t) is float and _m.isinf(t) for t in (a, b))
    a, b = float(a), float(b)
    if a == b:
        return 0.0, 0.0
    g = _integrand(func, params)
    if not callable(g):
        return g * (b - a), 0.0
    limit = _quadrature_integer(max_points)
    if limit < 0:
        raise OverflowError("can't convert negative value to size_t")
    if limit > 2 * _sys.maxsize + 1:
        raise OverflowError("Python int too large to convert to C unsigned long")
    if not limit:
        raise ValueError("max_points must be positive")
    if algorithm not in ("qag", "qags", "qng"):
        raise TypeError("invalid integration algorithm")
    for tol in (eps_abs, eps_rel):
        if isinstance(tol, (str, bytes)):
            raise TypeError("must be real number, not %s" % type(tol).__name__)
    if float_infinite or a == _INF or b == -_INF:
        return _m.nan, _m.nan
    if algorithm == "qag" and _m.isfinite(a) and _m.isfinite(b):
        rule = _quadrature_integer(rule)
        if not -_sys.maxsize - 1 <= rule <= _sys.maxsize:
            raise OverflowError("Python int too large to convert to C long")
        if not -(1 << 31) <= rule < 1 << 31:
            raise OverflowError("value too large to convert to int")
        rule = min(6, max(1, rule))
    return _integrate(g, a, b, float(eps_abs), float(eps_rel), limit, rule, algorithm)


integral_numerical = numerical_integral


def nintegral(ex, x, a, b, desired_relative_error='1e-8', maximum_num_subintervals=200):
    """Return value, absolute error, evaluation count and QUADPACK status.

    EXAMPLES::

        sage: from sage.calculus.calculus import nintegral
        sage: nintegral(x, x, 0, 1, 1e-15)
        (0.0, 0.0, 0, 6)
    """
    from _sage_quadrature import _adaptive, _GK21, _NINTEGRAL_EPS
    if isinstance(desired_relative_error, str) and "/" in desired_relative_error:
        desired_relative_error = _Fraction(desired_relative_error)
    rel, limit = float(desired_relative_error), int(maximum_num_subintervals)
    if not isinstance(maximum_num_subintervals, (int, str)) or limit < 0:
        raise TypeError("maximum_num_subintervals must be a nonnegative integer")
    if rel < 50 * _NINTEGRAL_EPS or limit == 0:
        return 0.0, 0.0, 0, 6
    a, b = float(a), float(b)
    if not (_m.isfinite(a) and _m.isfinite(b)):
        raise ValueError("Maxima (via quadpack) cannot compute the integral")
    f = _expr(ex)
    if isinstance(x, str) or set(f._names()) - {_var_name(x)}:
        raise ValueError("Maxima (via quadpack) cannot compute the integral")
    fast = _compose_fast(f, [_var_name(x)], "P{")

    def g(t):
        return fast(_NIntegralPoint(t))

    try:
        return _adaptive(g, a, b, 0.0, rel, limit, _GK21, True, _NINTEGRAL_EPS)
    except (ZeroDivisionError, ValueError, TypeError, OverflowError):
        raise ValueError("Maxima (via quadpack) cannot compute the integral") from None


nintegrate = nintegral


def _dvar(dvar, ivar=None):
    """(function name, variable name) from y = function('y')(x)."""
    dvar = _expr(dvar)
    tag = dvar._op()
    if not tag[0].startswith("fun:"):
        raise TypeError("the dependent variable must be a function, e.g. y = function('y')(x)")
    args = dvar.operands()
    if ivar is None:
        if len(args) != 1:
            raise ValueError("specify the independent variable (ivar=...)")
        ivar = args[0]
    return tag[0][4:], _var_name(ivar)


def _lin_in(f, v):
    """(a, b) with f == a*v + b, or None."""
    f = _expr(f)
    if v not in f._names():
        return _expr(0), f
    if not f.is_polynomial(v) or f.degree(v) != 1:
        return None
    return f.coefficient(v, 1), f.coefficient(v, 0)


def _known_real(c):
    """Whether c is a number known to be real (never a guess)."""
    c = _expr(c)
    return c.is_numeric() and str(c.imag()) == "0"


def _known_nonneg(c):
    """Whether c is known to be real and >= 0: a real number, or positive
    under assume()."""
    c = _expr(c)
    if _known_real(c):
        return bool(c >= 0)
    return _sign_of(c) == 1


def _prod(fs):
    r = _expr(1)
    for f in fs:
        r = r * f
    return r


def _laplace(f, t, s):
    f = _expr(f)
    T = Expression(_sym_s(t)); S = Expression(_sym_s(s))
    if t not in f._names():
        return f / S
    op = f._op(); tag = op[0]
    if tag == "add":
        return sum((_laplace(k, t, s) for k in f.operands()), _expr(0))
    if tag == "symbol":
        return 1 / S**2
    if tag == "mul":
        ks = f.operands()
        g = [k for k in ks if t in k._names()]
        if len(g) < len(ks):
            return _prod(k for k in ks if t not in k._names()) * _laplace(_prod(g), t, s)
        for i, k in enumerate(g):
            rest = _prod(g[:i] + g[i + 1:])
            kop = k._op()
            if kop[0] == "pow" and str(k.operands()[0]) == "e":
                ab = _lin_in(k.operands()[1], t)
                if ab is not None:
                    G = _laplace(rest, t, s)
                    if str(ab[0]) != "0":
                        # (Sage's form: the shifted transform over its expanded denominator)
                        G = G.subs({S: S - ab[0]})
                        G = G.numerator(normalize=False) / G.denominator(normalize=False).expand()
                    return e**ab[1] * G
            if kop[0] == "fun:heaviside":
                ab = _lin_in(k.operands()[0], t)
                if ab is not None and str(ab[0]) == "1" and _known_nonneg(-ab[1]):
                    c = -ab[1]
                    return e**(-c * S) * _laplace(rest.subs({T: T + c}), t, s)
                if ab is not None and str(ab[0]) == "1" and _known_real(-ab[1]):
                    # heaviside(t - c) with c < 0 is 1 for t >= 0
                    return _laplace(rest, t, s)
        for i, k in enumerate(g):
            rest = _prod(g[:i] + g[i + 1:])
            n = 1 if k.is_symbol() else None
            if k._op()[0] == "pow" and k.operands()[0].is_symbol() and str(k.operands()[1]).isdigit():
                n = int(str(k.operands()[1]))
            if n is not None:
                return (-1)**n * _laplace(rest, t, s).diff(S, n)
        raise NotImplementedError("laplace: no transform known for %s" % f)
    if tag == "pow":
        b, x = f.operands()
        if str(b) == "e":
            ab = _lin_in(x, t)
            if ab is not None:
                return e**ab[1] / (S - ab[0])
        if b.is_symbol() and t not in x._names() and x.is_numeric() and x > -1:
            if str(x).isdigit():
                return _m.factorial(int(str(x))) / S**(x + 1)
            return gamma(x + 1) / S**(x + 1)
        if str(x).isdigit():
            g = f.expand()
            if str(g) != str(f):
                return _laplace(g, t, s)
    if tag.startswith("fun:"):
        name = tag[4:]
        ab = _lin_in(f.operands()[0], t)
        if ab is not None:
            a, b = ab
            if name in ("sin", "cos", "sinh", "cosh") and str(b) != "0":
                # the addition formulas
                fa, fb = {"sin": (sin, cos), "cos": (cos, sin), "sinh": (sinh, cosh), "cosh": (cosh, sinh)}[name]
                sg = -1 if name == "cos" else 1
                return fa(b) * _laplace(fb(a * T) if name in ("sin", "sinh") else fa(a * T), t, s) + \
                    sg * fb(b) * _laplace(fa(a * T) if name in ("sin", "sinh") else fb(a * T), t, s)
            if name == "sin":
                return a / (S**2 + a**2)
            if name == "cos":
                return S / (S**2 + a**2)
            if name == "sinh":
                return a / (S**2 - a**2)
            if name == "cosh":
                return S / (S**2 - a**2)
            if name == "exp":
                return e**b / (S - a)
            if name == "heaviside" and str(a) == "1" and (_known_real(-b) or _known_nonneg(-b)):
                return e**(b * S) / S if _known_nonneg(-b) else 1 / S
    raise NotImplementedError("laplace: no transform known for %s" % f)


def laplace(f, t, s):
    """The Laplace transform of f(t), as a function of s, from a table:
    t^n, e^(a*t), sin, cos, sinh, cosh of a*t + b, heaviside(t - c), sums
    and constant multiples, the shifts e^(a*t)*g and heaviside(t - c)*g,
    and t^n*g; anything else stays unevaluated, laplace(f, t, s), as in Sage.

    EXAMPLES::

        sage: t, s = var('t s')
        sage: laplace(t^2, t, s), laplace(sin(2*t), t, s)
        (2/s^3, 2/(s^2 + 4))
        sage: laplace(t^3*exp(-t), t, s)
        6/(s^4 + 4*s^3 + 6*s^2 + 4*s + 1)
    """
    try:
        return _laplace(f, _var_name(t), _var_name(s))
    except NotImplementedError:
        return function("laplace")(_expr(f), _expr(t), _expr(s))


def _ilt_term(F, s, t):
    """The inverse transform of one partial-fraction term."""
    S = Expression(_sym_s(s)); T = Expression(_sym_s(t))
    ks = F.operands() if F._op()[0] == "mul" else [F]
    c, num, den, k = _expr(1), _expr(1), None, 1
    for f in ks:
        if s not in f._names():
            c = c * f
        elif f._op()[0] == "pow" and str(f.operands()[1]).startswith("-") and f.operands()[1].is_numeric():
            nu = -f.operands()[1]
            if f.operands()[0].is_symbol() and not str(nu).isdigit() and len(ks) == 1 + sum(1 for g in ks if s not in g._names()):
                # c/s^nu, nu > 0 not an integer
                return _prod(g for g in ks if s not in g._names()) * T**(nu - 1) / gamma(nu)
            if den is not None or not str(nu).isdigit():
                raise NotImplementedError("inverse_laplace: no inverse known for %s" % F)
            den, k = f.operands()[0], int(str(-f.operands()[1]))
        else:
            num = num * f
    if den is None or not num.is_polynomial(S) or not den.is_polynomial(S):
        raise NotImplementedError("inverse_laplace: no inverse known for %s" % F)
    d = den.degree(S)
    if d == 1 and s not in num._names():
        b1, b0 = den.coefficient(S, 1), den.coefficient(S, 0)
        a = -b0 / b1
        return c * num / b1**k * T**(k - 1) * e**(a * T) / _m.factorial(k - 1)
    if d == 2 and k == 1 and num.degree(S) <= 1:
        lc = den.coefficient(S, 2)
        beta, gam = den.coefficient(S, 1) / lc, den.coefficient(S, 0) / lc
        p, q = num.coefficient(S, 1) / lc, num.coefficient(S, 0) / lc
        h = beta / 2; w2 = gam - h**2; r = q - p * h
        if str(w2) == "0":
            # (p*s + q)/(s + h)^2
            return c * e**(-h * T) * (p + r * T)
        if w2.is_numeric() and w2 < 0:
            w = _expr(-w2).sqrt(); cs, sn = cosh, sinh
        else:
            w = _expr(w2).sqrt(); cs, sn = cos, sin
        return c * e**(-h * T) * (p * cs(w * T) + r / w * sn(w * T))
    raise NotImplementedError("inverse_laplace: no inverse known for %s" % F)


def inverse_laplace(F, s, t):
    """The inverse Laplace transform of F(s), as a function of t: rational
    functions of s through their partial fractions (c/(s - a)^k and
    (p*s + q)/(s^2 + b*s + c)), with e^(-c*s) giving the delay
    heaviside(t - c)*f(t - c); anything else stays unevaluated,
    ilt(F, s, t), as in Sage.

    EXAMPLES::

        sage: t, s = var('t s')
        sage: inverse_laplace(1/(s - 3), s, t), inverse_laplace(1/(s^2 + 1), s, t)
        (e^(3*t), sin(t))
        sage: inverse_laplace(2/s^3, s, t)
        t^2
    """
    try:
        return _inverse_laplace(_expr(F), _var_name(s), _var_name(t))
    except NotImplementedError:
        return function("ilt")(_expr(F), _expr(s), _expr(t))


def _inverse_laplace(F, s, t):
    S = Expression(_sym_s(s)); T = Expression(_sym_s(t))
    F = F.expand()
    groups = {}
    for G in (F.operands() if F._op()[0] == "add" else [F]):
        delay, rest = _expr(0), []
        for k in (G.operands() if G._op()[0] == "mul" else [G]):
            ab = _lin_in(k.operands()[1], s) if k._op()[0] == "pow" and str(k.operands()[0]) == "e" else None
            if ab is not None and str(ab[1]) == "0":
                delay = delay - ab[0]
            else:
                rest.append(k)
        d, H = groups.get(str(delay), (delay, _expr(0)))
        groups[str(delay)] = (d, H + _prod(rest))
    r = _expr(0)
    for delay, H in groups.values():
        try:
            P = H.partial_fraction(s)
            g = sum((_ilt_term(Q, s, t) for Q in (P.operands() if P._op()[0] == "add" else [P])), _expr(0))
        except (NotImplementedError, ValueError, TypeError):
            # symbolic coefficients: term by term
            H = H.expand()
            g = sum((_ilt_term(Q, s, t) for Q in (H.operands() if H._op()[0] == "add" else [H])), _expr(0))
        if str(delay) != "0":
            # the delay rule holds for a known real delay c >= 0 only
            if not _known_nonneg(delay):
                raise NotImplementedError("inverse_laplace: delay %s not known to be nonnegative" % delay)
            g = heaviside(T - delay) * g.subs({T: T - delay})
        r = r + g
    return r


def _subexpressions(e, tag):
    todo = [e]
    while todo:
        node = todo.pop()
        op = node._op()
        if op[0] == tag:
            yield node
        todo.extend(Expression(s) for s in op[1:])


def _ode_rationals(expr):
    # Inexact initial values: rationalize the resulting coefficients, after
    # subtraction at the initial point (a tiny nonzero can survive it).
    # Take the first convergent within double-precision rounding noise.
    import sage_all
    rules = {}
    for coefficient in _subexpressions(expr, "float"):
        value = float(coefficient)
        if _m.isfinite(value):
            for q in sage_all.continued_fraction(_Fraction(value)).convergents():
                if abs(float(q) - value) <= 2e-15 * abs(value):
                    rules[coefficient] = q
                    break
    return expr.subs(rules) if rules else expr


def _ode_rescale(de, x):
    """Extract x from square roots of sums divisible by x^2, for x > 0.
    This exposes separable equations after a change of dependent variable."""
    if not _is_positive(x):
        return de
    rules = {}
    square = (x ** 2)._s
    for power in _subexpressions(de, "pow"):
        base, exponent = power.operands()
        if exponent._s != "n1/2;" or base._op()[0] != "add":
            continue
        if all(t._s == square or (t._op()[0] == "mul" and square in t._op()[1:])
               for t in base.operands()):
            rules[power] = x * sum(t / x ** 2 for t in base.operands()).sqrt()
    return _outer_first(de, rules)


class _LogArc:
    """Native support for the logarc transformation of inverse hyperbolic sine."""

    def __init__(self, expr):
        self._expr = expr

    def ev(self, logarc=False):
        if not logarc:
            return self
        rules = {}
        # Substitute the innermost arguments first. A simultaneous
        # substitution does not revisit the right hand sides.
        for arc in reversed(list(_subexpressions(self._expr, "fun:arcsinh"))):
            u = _outer_first(arc.operands()[0], rules)
            rules[arc] = log(u + (1 + u ** 2).sqrt())
        if not rules:
            raise NotImplementedError("logarc currently supports arcsinh")
        return _LogArc(_outer_first(self._expr, rules))

    def sage(self):
        return self._expr


def _implicit_radical(eq, v):
    """Keep a radical containing the unknown on the right, as in Sage's
    implicit solution. For a = b*(v + sqrt(...)), a > 0 rules out b = 0."""
    if not isinstance(v, Expression) or eq._op()[0] != "rel:Eq" or not v._op()[0].startswith("fun:"):
        return None
    a, rhs = eq.lhs(), eq.rhs()
    if not _is_positive(a):
        return None
    factors = rhs.operands() if rhs._op()[0] == "mul" else [rhs]
    for term in factors:
        if term._op()[0] != "add" or v._s not in term._op()[1:]:
            continue
        rest = term - v
        if rest._op()[0] != "pow" or rest._op()[2] != "n1/2;":
            continue
        b = rhs / term

        def contains_v(expr):
            return any(node._s == v._s for node in _subexpressions(expr, v._op()[0]))

        if contains_v(rest) and not contains_v(b) and not contains_v(a):
            return [v == -(b * rest - a) / b]
    return None


def desolve(de, dvar, ics=None, ivar=None, show_method=False, contrib_ode=False, algorithm="maxima"):
    """Solve an ordinary differential equation for y = function('y')(x):
    desolve(diff(y, x) + y == x, y) = (_C + (x - 1)*e^x)*e^(-x).  First
    order: linear, separable, exact, homogeneous, Bernoulli; second order:
    linear with constant coefficients, or Cauchy-Euler.  ics=[x0, y0] or
    [x0, y0, dy0] for initial conditions. The pair [y, x] can also be
    passed in place of y to specify the independent variable.

    EXAMPLES::

        sage: y = function('y')(x)
        sage: desolve(diff(y, x) == y, y)
        _C*e^x
        sage: desolve(diff(y, x, 2) + y == 0, y)
        _K2*cos(x) + _K1*sin(x)
    """
    if isinstance(dvar, list):
        dvar, ivar = dvar
    elif isinstance(dvar, tuple):
        raise AttributeError("'tuple' object has no attribute 'operator'")
    f, v = _dvar(dvar, ivar)
    ics = [] if ics is None else list(ics)
    de = _expr(de)
    initial = [_expr(c)._s for c in ics]
    try:
        r = _one("desolve", de._s, f, v, *initial)
    except NotImplementedError:
        independent = Expression(_sym_s(v))
        scaled = _ode_rescale(de, independent)
        if scaled is de:
            raise
        r = _one("desolve", scaled._s, f, v, *initial)
        # In the separated integral F(y) = log(x) + C, absorb exp(-C)
        # into the arbitrary constant when returning to the original scale.
        if not initial and r._op()[0] == "rel:Eq":
            constant = r.rhs() - log(independent)
            if constant.is_symbol() and str(constant) not in de._names():
                r = independent == constant * exp(r.lhs())
    if any(isinstance(c, float) for c in ics) and not _FLOAT_RE.search(de._s):
        r = _ode_rationals(r)
    if show_method:
        return [r, "sagebrush"]
    return r


def desolve_rk4(de, dvar, ics=None, ivar=None, end_points=None, step=0.1, output="list", **kw):
    """Numerical solution of y' = f(x, y) (de is f, or an equation in
    y' and y) by the classical Runge-Kutta method: [[x0, y0], [x1, y1], ...]
    from ics=[x0, y0] to end_points (a number, or [a, b]); output='plot' or
    'slope_field' draws it.

    EXAMPLES::

        sage: y = var('y')
        sage: desolve_rk4(x + y, y, ics=[0, 1], end_points=1, step=0.5)  # abs tol 1e-8
        [[0, 1], [0.5, 1.796875], [1.0, 3.4346923828125]]
    """
    ysym, dsym = Expression(_sym_s("_rk_y")), Expression(_sym_s("_rk_dy"))
    if _expr(dvar).is_symbol():
        # dvar a variable y: de is f(x, y) in y' = f(x, y), ivar the other variable
        y = _expr(dvar)
        if ivar is None:
            others = [w for w in _expr(de).variables() if repr(w) != repr(y)]
            ivar = others[0] if others else var("x")
        v = _var_name(ivar)
        rhs = _expr(de).subs({y: ysym})
    else:
        f, v = _dvar(dvar, ivar)
        yx = _expr(dvar)
        de = _expr(de)
        if de.is_relational():
            g = (de.lhs() - de.rhs()).subs({yx.diff(_var_name(v)): dsym})
            sols = _solve_full(g == 0, dsym)
            if not sols:
                raise ValueError("cannot solve the equation for the derivative")
            rhs = sols[0].rhs()
        else:
            rhs = de
        rhs = rhs.subs({yx: ysym})
    F = rhs._fast_callable([v, "_rk_y"])
    ics = list(ics or [0, 0])
    x0, y0 = (float(t) for t in ics)
    if end_points is None:
        a, b = x0, x0 + 10
    elif isinstance(end_points, (list, tuple)):
        a, b = (float(t) for t in end_points)
    else:
        a, b = x0, float(end_points)
    h = float(step)

    def march(x, y, until, h):
        pts = []
        n = int(round(abs(until - x) / h))
        h = (until - x) / n if n else 0
        for _ in range(n):
            k1 = F(x, y)
            k2 = F(x + h / 2, y + h * k1 / 2)
            k3 = F(x + h / 2, y + h * k2 / 2)
            k4 = F(x + h, y + h * k3)
            y = y + h * (k1 + 2 * k2 + 2 * k3 + k4) / 6
            x = x + h
            pts.append([x, y])
        return pts
    back = march(x0, y0, a, h) if a < x0 else []
    # as Sage: Python floats, the initial point as given
    pts = [[t, u] for t, u in reversed(back)] + [ics[:2]] + march(x0, y0, b, h)
    if output == "plot":
        from sage_plot import line
        return line(pts, **kw)
    if output == "slope_field":
        from sage_plot import line
        from sage_plot_fields import plot_slope_field
        ys = [q for _, q in pts]
        g = plot_slope_field(rhs.subs({ysym: Expression(_sym_s("_rk_y"))}), (Expression(_sym_s(v)), a, b), (Expression(_sym_s("_rk_y")), min(ys), max(ys)), **kw)
        return g + line(pts, thickness=2, color="red")
    return pts


def find_root(f, a, b, xtol=1e-12, rtol=8.881784197001252e-16, maxiter=100, full_output=False):
    """A root of f in [a, b] (Brent's method), a Python float as in Sage.
    If f has the same sign at both ends, as in Sage a local minimum (both
    positive) or maximum (both negative) in [a, b] is found first, and the
    root is sought between it and b. With full_output=True also return
    the Brent solver's convergence information and evaluation counts.

    EXAMPLES::

        sage: find_root(1/(x^2 - 2), 0, 3)
        Traceback (most recent call last):
        ...
        NotImplementedError: Brent's method failed to find a zero for f on the interval
        sage: find_root(x^2 - 2, 0, 2)  # abs tol 1e-12
        1.41421356237314
        sage: find_root(cos(x) - x, 0, 1)  # abs tol 1e-12
        0.739085133215156
        sage: find_root(x^2 - 16*sin(x), -5, 5)  # abs tol 1e-12
        2.677132750957597
    """
    return _find_root(f, a, b, xtol, rtol, maxiter, full_output, 1e-8)


def _fminbound(g, a, b, xtol=1.48e-8, maxfun=500):
    """(fmin, xmin): a local minimum of g on [a, b] by Brent's bounded method
    (golden section with parabolic steps, as scipy's fminbound)."""
    sqrt_eps = _m.sqrt(2.2e-16)
    golden = 0.5 * (3.0 - 5.0 ** 0.5)
    fulc = a + golden * (b - a)
    nfc, xf = fulc, fulc
    rat = e = 0.0
    x = xf
    fx = g(x)
    fu = fx
    fnfc = ffulc = fx
    xm = 0.5 * (a + b)
    tol1 = sqrt_eps * abs(xf) + xtol / 3.0
    tol2 = 2.0 * tol1
    num = 1
    while abs(xf - xm) > (tol2 - 0.5 * (b - a)) and num < maxfun:
        golden_step = True
        if abs(e) > tol1:
            golden_step = False
            r = (xf - nfc) * (fx - ffulc)
            q = (xf - fulc) * (fx - fnfc)
            p = (xf - fulc) * q - (xf - nfc) * r
            q = 2.0 * (q - r)
            if q > 0.0:
                p = -p
            q = abs(q)
            r = e
            e = rat
            if abs(p) < abs(0.5 * q * r) and p > q * (a - xf) and p < q * (b - xf):
                rat = (p + 0.0) / q
                x = xf + rat
                if (x - a) < tol2 or (b - x) < tol2:
                    si = 1.0 if xm - xf >= 0 else -1.0
                    rat = tol1 * si
            else:
                golden_step = True
        if golden_step:
            e = (a - xf) if xf >= xm else (b - xf)
            rat = golden * e
        si = 1.0 if rat >= 0 else -1.0
        x = xf + si * max(abs(rat), tol1)
        fu = g(x)
        num += 1
        if fu <= fx:
            if x >= xf:
                a = xf
            else:
                b = xf
            fulc, ffulc = nfc, fnfc
            nfc, fnfc = xf, fx
            xf, fx = x, fu
        else:
            if x < xf:
                a = x
            else:
                b = x
            if fu <= fnfc or nfc == xf:
                fulc, ffulc = nfc, fnfc
                nfc, fnfc = x, fu
            elif fu <= ffulc or fulc == xf or fulc == nfc:
                fulc, ffulc = x, fu
        xm = 0.5 * (a + b)
        tol1 = sqrt_eps * abs(xf) + xtol / 3.0
        tol2 = 2.0 * tol1
    return fx, xf


def _callable_1(f, var=None):
    f = _expr(f)
    if f.is_relational():
        f = f.lhs() - f.rhs()
    names = [_var_name(var)] if var is not None else f._names()
    if len(names) != 1:
        raise ValueError("give exactly one variable")
    return f._fast_callable(names)


def find_local_minimum(f, a, b, tol=1.48e-08, maxfun=500):
    """(f(x), x) at a local minimum x of f on [a, b] (Brent's method, as
    Sage's, which uses scipy's fminbound).

    EXAMPLES::

        sage: find_local_minimum((x - 1)^2 + 3, -5, 5)  # abs tol 1e-8
        (3.0, 1.0)
    """
    g = _callable_1(f)
    a, b = float(a), float(b)
    if a > b:
        a, b = b, a
    v, s = _fminbound(g, a, b, tol, maxfun)
    return float(v), float(s)


def find_local_maximum(f, a, b, tol=1.48e-08, maxfun=500):
    """(f(x), x) at a local maximum x of f on [a, b].

    EXAMPLES::

        sage: find_local_maximum(-(x - 2)^2 + 1, 0, 5)  # abs tol 1e-8
        (1.0, 2.0)
    """
    g = _callable_1(f)
    a, b = float(a), float(b)
    if a > b:
        a, b = b, a
    v, s = _fminbound(lambda t: -g(t), a, b, tol, maxfun)
    return -float(v), float(s)


def _find_root(f, a, b, xtol, rtol, maxiter, full_output, imaginary_tolerance):
    if isinstance(f, Expression) or _is_symbolic_function(f):
        f = _expr(f)
        equation = f.is_relational()
        if equation:
            if f._op()[0] != "rel:Eq":
                raise ValueError("Symbolic equation must be an equality.")
            f = f.lhs() - f.rhs()
        names = f._names()
        if not names and not equation:
            if f == 0:
                return a
            raise RuntimeError("no zero in the interval, since constant expression is not 0.")
        if len(names) > 1:
            raise NotImplementedError("root finding currently only implemented in 1 dimension.")
        fast = _compose_fast(f, names or ["x"], "F3:log")

        def g(t):
            try:
                v = fast(t)
            except ZeroDivisionError:
                return _m.nan
            if isinstance(v, complex) or imaginary_tolerance <= 0:
                if abs(v.imag) >= imaginary_tolerance:
                    from sage_all import CDF
                    raise ValueError("complex fast-callable function result %s for arguments %s" % (CDF(v), (t,)))
                v = v.real
            return float(v)
    else:
        def g(t):
            return float(f(t))
    a, b = sorted((float(a), float(b)))
    fa, fb = g(a), g(b)
    if _m.isnan(fa) or _m.isnan(fb):
        # Try to bracket a zero inside the domain of a partial function.
        fa, lo = _fminbound(g, a, b)
        neg, hi = _fminbound(lambda t: -g(t), a, b)
        fb = -neg
        if not fa <= 0 <= fb:
            raise RuntimeError("f appears to have no zero on the interval")
        a, b = lo, hi
    elif fa > 0 and fb > 0 or fa < 0 and fb < 0:
        # Search from a local extremum to the right endpoint. Compare
        # signs directly, since multiplying tiny values can give zero.
        sign = 1 if fa > 0 else -1
        v, a = _fminbound(lambda t: sign * g(t), a, b)
        if 0 < v < 1e-15:
            return (float(a), "No extra data") if full_output else float(a)
        if not v <= 0:
            raise RuntimeError("f appears to have no zero on the interval")
        fa = sign * v
    if a == b and fa == 0:
        raise ZeroDivisionError("division by zero")
    from operator import index
    maxiter = index(maxiter)
    if xtol <= 0:
        raise ValueError("xtol too small (%g <= 0)" % xtol)
    if rtol < 4 * _sys.float_info.epsilon:
        raise ValueError("rtol too small (%g < %g)" % (rtol, 4 * _sys.float_info.epsilon))
    xtol, rtol = float(xtol), float(rtol)
    if not -(1 << 31) <= maxiter < 1 << 31:
        raise RuntimeError("Unable to parse arguments")
    if maxiter < 0:
        raise ValueError("maxiter must be >= 0")

    def finish(root, iterations, calls):
        # A narrow sign-changing bracket can contain a jump or a pole.
        # This separate residual check isn't counted by the solver.
        if not abs(g(root)) <= 1e-6:
            raise NotImplementedError("Brent's method failed to find a zero for f on the interval")
        if full_output:
            from scipy.optimize import RootResults
            return float(root), RootResults(float(root), iterations, calls, 0, "brentq")
        return float(root)

    # Run the same Brent iteration with or without diagnostics. The scalar
    # path stays usable without SciPy in the Python package.
    fa, fb = g(a), g(b)
    if (fa > 0 and fb > 0) or (fa < 0 and fb < 0):
        raise ValueError("f(a) and f(b) must have different signs")
    if fa == 0 or fb == 0:
        return finish(a if fa == 0 else b, 0, 2)
    c, fc, d = a, fa, b - a
    e_ = d
    for iteration in range(1, maxiter + 1):
        if (fb > 0) == (fc > 0):
            c, fc, d = a, fa, b - a
            e_ = d
        if abs(fc) < abs(fb):
            a, b, c = b, c, b
            fa, fb, fc = fb, fc, fb
        tol = (rtol * abs(b) + xtol) / 2
        m = (c - b) / 2
        if abs(m) < tol or fb == 0:
            return finish(b, iteration, iteration + 1)
        step = previous = m
        if abs(e_) > tol and abs(fa) > abs(fb):
            # Preserve the rounding of the secant and inverse quadratic
            # steps even for functions with very small values.
            if a == c:
                trial = -fb * (b - a) / (fb - fa)
            else:
                da, dc = (fa - fb) / (a - b), (fc - fb) / (c - b)
                den = dc * da * (fc - fa)
                trial = -fb * (fc * dc - fa * da) / den if den else m
            if 2 * abs(trial) < min(3 * abs(m) - tol, abs(e_)):
                step, previous = trial, d
        e_, d = previous, step
        a, fa = b, fb
        b += d if abs(d) > tol else (tol if m > 0 else -tol)
        fb = g(b)
        if _m.isnan(fb):
            raise ValueError("The function value at x=%s is NaN; solver cannot continue." % b)
    raise RuntimeError("Failed to converge after %d iterations." % maxiter)


def _real(v):
    from _sage_lang import RealNumber
    return RealNumber(v)


# Sage's escapes in latex(a string): {\char`\X} for TeX's special characters
_TEXT_ESC = {c: "{\\char`\\%s}" % c for c in "^_$%{}\\~#&"}
_TEXT_ESC[" "] = "{ }"
_TEXT_ESC["-"] = "{-}"


def _latex_text(s, prepaid=0):
    """latex() of a string, as Sage writes it: \\text{\\texttt{...}}, one
    line per row of an array when it has several.  The whole result is
    charged to the display's budget at its exact length (escapes, wrappers,
    the array and its separators) by one scan of s, before any of it, or
    any line of s, is made (LIMIT-SHOW87-2/3); less `prepaid` characters
    when s was itself charged as it was made (a repr walked piece by
    piece)."""
    if not s:
        _charge(1, 0)
        return ""
    lines, chars, nonempty, cur = 1, 0, 0, 0
    for c in s:
        if c == "\n":
            lines += 1
            nonempty += cur > 0
            cur = 0
        else:
            n = len(_TEXT_ESC.get(c, c))
            chars += n
            cur += n
    nonempty += cur > 0
    # each nonempty line \text{\texttt{...}} (16 around it); several lines
    # an array: \begin{array}{l} and a newline (17), \\ and a newline
    # between lines (3), a newline and \end{array} (12)
    total = chars + 16 * nonempty + (0 if lines == 1 else 29 + 3 * (lines - 1))
    _charge(lines, max(0, total - prepaid))
    if lines == 1:
        return _texttt(s)
    return "\\begin{array}{l}\n" + "\\\\\n".join(_texttt(l) if l else "" for l in s.split("\n")) + "\n\\end{array}"


def _texttt(s):
    # (one line of text, already charged by _latex_text)
    return "\\text{\\texttt{%s}}" % "".join(_TEXT_ESC.get(c, c) for c in s)


def _plain_repr_base(v):
    """list, tuple or dict when v is one whose text is that type's own repr
    (the type itself, or a subclass overriding neither __repr__ nor
    __str__); else None."""
    t = type(v)
    for b in (list, tuple, dict):
        if isinstance(v, b):
            return b if t is b or (t.__repr__ is b.__repr__ and t.__str__ is b.__str__) else None
    return None


def _repr_charged(v, path):
    """repr(v), with a list, tuple or dict (those types, or a subclass that
    keeps their repr) walked here piece by piece, each piece charged to the
    display's budget before it is added (LIMIT-SHOW87-2); a container
    inside itself is [...], {...} or (...), as repr writes it."""
    if type(v) in (set, frozenset):
        from sage_all import _pretty
        return _charged(_pretty(v, len(path)))
    t = _plain_repr_base(v)
    if t is None:
        return _charged(repr(v))
    if id(v) in path:
        return _charged("[...]" if t is list else "{...}" if t is dict else "(...)")
    if len(path) > _sys.getrecursionlimit() // 4:
        raise RecursionError("maximum recursion depth exceeded while getting the repr of an object")
    path = path + (id(v),)
    parts = []
    # (the brackets, then each ", " and ": " before its piece: the exact
    # length, so a display is refused at its limit, never past it)
    _charge(1, 2)
    if t is dict:
        for k, x in dict.items(v):
            _charge(1, 4 if parts else 2)
            parts.append(_repr_charged(k, path) + ": " + _repr_charged(x, path))
        return "{" + ", ".join(parts) + "}"
    # (by iteration, as repr: a __repr__ that adds to the list is followed,
    # each entry charged, so endless growth meets the budget; a subclass's
    # entries as its repr reads them, not through an __iter__ of its own)
    for x in (v if type(v) is t else t.__iter__(v)):
        _charge(1, 2 if parts else 0)
        parts.append(_repr_charged(x, path))
    if t is tuple:
        if len(parts) == 1:
            _charge(1, 1)
            return "(" + parts[0] + ",)"
        return "(" + ", ".join(parts) + ")"
    return "[" + ", ".join(parts) + "]"


def _charged(t, by="a __repr__"):
    """t, charged to the display's budget (one step, its characters)."""
    _charge(1, len(t), by)
    return t


def _delim(d, side):
    return "\\" + side + d


def _latex_matrix(rows, ncols):
    """A matrix's LaTeX, as Sage writes it (one row per line, the entries'
    LaTeX, the delimiters of latex.matrix_delimiters())."""
    if not rows or not ncols:
        return "()"
    l, r = latex._matrix_delims
    body = " \\\\\n".join(" & ".join(latex(x) for x in row) for row in rows)
    return "%s\\begin{array}{%s}\n%s\n\\end{array}%s" % (_delim(l, "left"), "r" * ncols, body, _delim(r, "right"))


def _latex_vector(entries):
    """A vector's LaTeX, as Sage writes it: \\left(1,\\,2\\right)."""
    l, r = latex._vector_delims
    return "%s%s%s" % (_delim(l, "left"), ",\\,".join(latex(x) for x in entries), _delim(r, "right"))


# ([display depth, characters] of each _latex_ being run: what latex() made
# for it at its own depth)
_latex_frames = []


class _Latex:
    """latex(x): the LaTeX form of x (a LatexExpr string), and the settings
    of Sage's latex object (delimiters, macros, preamble, engine).  The
    settings change what latex() writes (delimiters) or are recorded for a
    LaTeX document (macros, preamble): sagebrush typesets with MathJax or
    KaTeX, not a TeX installation.

    EXAMPLES::

        sage: latex(x^2/2), latex(sqrt(x)), latex(1/2)
        (\\frac{1}{2} \\, x^{2}, \\sqrt{x}, \\frac{1}{2})
        sage: latex(QQ), latex('a string'), latex(latex(1/2))
        (\\Bold{Q}, \\text{\\texttt{a{ }string}}, \\frac{1}{2})
        sage: latex.matrix_delimiters(left='[', right=']'); latex(matrix(ZZ, 2, 2, range(4)))
        \\left[\\begin{array}{rr}
        0 & 1 \\\\
        2 & 3
        \\end{array}\\right]
        sage: latex.matrix_delimiters('(', ')'); latex.matrix_delimiters()
        ['(', ')']
    """

    def __init__(self):
        self._matrix_delims = ["(", ")"]
        self._vector_delims = ["(", ")"]
        self._bb = False
        self._macros = ""
        self._preamble = ""
        self._engine = "latex"

    def __call__(self, v):
        # (one display's budget, shared with the text of the value and with
        # nested displays: steps and characters charged as the LaTeX is
        # built, each piece before it is added (_display_budget,
        # LIMIT-SHOW87-1/2); a container inside itself or nested past the
        # recursion depth raises RecursionError, as Sage's latex())
        with _display_budget.display():
            r = _LatexExpr(self._of(v, ()))
        if _latex_frames and _latex_frames[-1][0] == _display_budget._depth[0]:
            # (called by a _latex_ itself, not within a display of its own:
            # its text is that _latex_'s part)
            _latex_frames[-1][1] += len(r)
        return r

    def _of(self, v, path):
        # LaTeX already, and the _latex_ protocol (also of a str subclass),
        # before a string is escaped as text
        if isinstance(v, _LatexExpr):
            return _charged(str(v))
        if hasattr(v, "_latex_"):
            # (its result as text, as before: a _latex_ may return 7; the
            # text its own latex() calls made was charged, and is not charged
            # again, so a vector's LaTeX costs its exact length; a display it
            # shows meanwhile is charged as well)
            frame = [_display_budget._depth[0], 0]
            _latex_frames.append(frame)
            try:
                t = str(v._latex_())
            finally:
                _latex_frames.pop()
            _charge(1, max(0, len(t) - frame[1]), "a _latex_")
            return t
        if isinstance(v, str):
            return _latex_text(v)
        if isinstance(v, _Fraction):
            return _charged(_expr(v)._latex_())
        # (a list, tuple or dict of exactly that type, as Sage dispatches,
        # or a sagebrush stand-in for one of Sage's (_latex_container); a
        # subclass of the user's is its text, below)
        if type(v) in (list, tuple, dict) or (isinstance(v, (list, tuple, dict)) and getattr(type(v), "_latex_container", False)):
            if id(v) in path or len(path) > _sys.getrecursionlimit() // 4:
                raise RecursionError("maximum recursion depth exceeded")
            path = path + (id(v),)
            parts = []
            if isinstance(v, dict):
                # (the dict's own iterator: a _latex_ that changes its keys
                # meets its RuntimeError)
                for k, t in v.items():
                    # (" : ", and the ", " before it)
                    _charge(1, 5 if parts else 3, "a _latex_")
                    parts.append("%s : %s" % (self._of(k, path), self._of(t, path)))
                o, c = "\\left\\{", "\\right\\}"
            else:
                # (by iteration, as before (a subclass's __iter__ is used): a
                # _latex_ that adds to the list is followed, each entry
                # charged, so endless growth meets the budget)
                for x in v:
                    _charge(1, 2 if parts else 0, "a _latex_")
                    parts.append(self._of(x, path))
                o, c = ("\\left[", "\\right]") if isinstance(v, list) else ("\\left(", "\\right)")
            # (the delimiters' exact length: 15 for a dict's, 13 otherwise)
            _charge(1, len(o) + len(c), "a _latex_")
            return o + ", ".join(parts) + c
        # Python's own values as Sage writes them: None and booleans upright,
        # numbers as they print, anything else as its text (\\texttt), never
        # its bare str as math
        if v is None or isinstance(v, bool):
            return _charged("\\mathrm{%s}" % v)
        if isinstance(v, float):
            # (as Sage: RDF's specials, an exponent as a power of ten)
            import _sage_real
            if v != v:
                return _charged("NaN")
            if v in (float("inf"), float("-inf")):
                return _charged("+infinity" if v > 0 else "-infinity")
            return _charged(_sage_real._sci_latex(repr(v)))
        if isinstance(v, int):
            return _charged(str(v))
        if _plain_repr_base(v) is not None:
            # (a subclass keeping list's, tuple's or dict's repr: that text,
            # walked and charged piece by piece first, then as text)
            s = _repr_charged(v, path)
            return _latex_text(s, len(s))
        return _latex_text(str(v))

    def __repr__(self):
        return "LaTeX definitions"

    def matrix_delimiters(self, left=None, right=None):
        """The delimiters of matrices: set them, or (no arguments) get them."""
        if left is None and right is None:
            return list(self._matrix_delims)
        if left is not None:
            self._matrix_delims[0] = left
        if right is not None:
            self._matrix_delims[1] = right

    def vector_delimiters(self, left=None, right=None):
        """The delimiters of vectors: set them, or (no arguments) get them."""
        if left is None and right is None:
            return list(self._vector_delims)
        if left is not None:
            self._vector_delims[0] = left
        if right is not None:
            self._vector_delims[1] = right

    def blackboard_bold(self, t=None):
        """Whether \\Bold is blackboard bold (\\mathbb) when typeset; latex()
        itself writes \\Bold{Q} either way, as Sage's does."""
        if t is None:
            return self._bb
        self._bb = bool(t)

    def add_macro(self, macro):
        """Add a macro definition (\\newcommand...) to extra_macros()."""
        if macro not in self._macros:
            self._macros += macro

    def extra_macros(self, macros=None):
        """The extra macros (a string): set them, or (no argument) get them."""
        if macros is None:
            return self._macros
        self._macros = macros

    def add_to_preamble(self, s):
        """Add s to the extra LaTeX preamble, unless it is there already (a
        notebook cell run again adds nothing).

        EXAMPLES::

            sage: latex.extra_preamble('')
            sage: latex.add_to_preamble('P'); latex.add_to_preamble('P'); latex.extra_preamble()
            'P'
            sage: latex.extra_preamble('')
        """
        if s not in self._preamble:
            self._preamble += s

    def extra_preamble(self, s=None):
        """The extra preamble (a string): set it, or (no argument) get it."""
        if s is None:
            return self._preamble
        self._preamble = s

    def add_package_to_preamble_if_available(self, package):
        """Adds nothing here: there is no TeX installation to find the
        package in (Sage, without the package, also adds nothing)."""
        return None

    def engine(self, e=None):
        """The TeX engine's name: set it, or (no argument) get it."""
        if e is None:
            return self._engine
        if e not in ("latex", "pdflatex", "xelatex", "lualatex"):
            raise ValueError("%r is not a supported LaTeX engine. Use latex, pdflatex, xelatex, or lualatex" % (e,))
        self._engine = e


latex = _Latex()


# Sage's standard LaTeX macros (sage.misc.latex_macros), as latex_extra_preamble() lists them before \Bold
_LATEX_MACROS = (
    '\\newcommand{\\ZZ}{\\Bold{Z}}',
    '\\newcommand{\\NN}{\\Bold{N}}',
    '\\newcommand{\\RR}{\\Bold{R}}',
    '\\newcommand{\\CC}{\\Bold{C}}',
    '\\newcommand{\\QQ}{\\Bold{Q}}',
    '\\newcommand{\\QQbar}{\\overline{\\QQ}}',
    '\\newcommand{\\GF}[1]{\\Bold{F}_{#1}}',
    '\\newcommand{\\Zp}[1]{\\Bold{Z}_{#1}}',
    '\\newcommand{\\Qp}[1]{\\Bold{Q}_{#1}}',
    '\\newcommand{\\Zmod}[1]{\\ZZ/#1\\ZZ}',
    '\\newcommand{\\CDF}{\\Bold{C}}',
    '\\newcommand{\\CIF}{\\Bold{C}}',
    '\\newcommand{\\CLF}{\\Bold{C}}',
    '\\newcommand{\\RDF}{\\Bold{R}}',
    '\\newcommand{\\RIF}{\\Bold{I} \\Bold{R}}',
    '\\newcommand{\\RLF}{\\Bold{R}}',
    '\\newcommand{\\SL}{\\mathrm{SL}}',
    '\\newcommand{\\PSL}{\\mathrm{PSL}}',
    '\\newcommand{\\lcm}{\\mathop{\\operatorname{lcm}}}',
    '\\newcommand{\\dist}{\\mathrm{dist}}',
)


def _bold_macro():
    return r"\newcommand{\Bold}[1]{\%s{#1}}" % ("mathbb" if latex._bb else "mathbf")


def latex_extra_preamble():
    """The LaTeX that a document typesetting Sage's LaTeX needs before its
    body: the extra preamble, Sage's standard macros (\\ZZ, \\QQ, ...),
    \\Bold, then the extra macros (sage.misc.latex.latex_extra_preamble).

    EXAMPLES::

        sage: from sage.misc.latex import latex_extra_preamble
        sage: latex_extra_preamble().splitlines()[1:3]
        ['\\\\newcommand{\\\\ZZ}{\\\\Bold{Z}}', '\\\\newcommand{\\\\NN}{\\\\Bold{N}}']
    """
    return "\n".join([latex._preamble] + list(_LATEX_MACROS) + [_bold_macro(), latex._macros])


class MathJaxExpr:
    def __init__(self, y):
        self._text = str(y)

    def __repr__(self):
        return self._text

    __str__ = __repr__

    def __add__(self, other):
        if not isinstance(other, (str, MathJaxExpr)):
            return self._text + other
        return MathJaxExpr(self._text + str(other))

    def __radd__(self, other):
        if not isinstance(other, (str, MathJaxExpr)):
            return other + self._text
        return MathJaxExpr(str(other) + self._text)


def _verb(s):
    """A string as MathJax shows it: \\verb pieces, one per run of spaces
    or of other characters (trailing spaces dropped), all between two of the
    first of | " ' ` # that the whole string doesn't contain."""
    import re
    d = next((c for c in "|\"'`#" if c not in s), "!")
    return "".join("\\verb%s%s%s" % (d, run, d) for run in re.findall(r" +|[^ ]+", s.rstrip()))


_TEXTTT = "\\text{\\texttt{"
_CHAR_ESC = "{\\char`\\"


def _texttt_text(body, k):
    """The text of the \\text{\\texttt{...}} whose contents start at body[k],
    with latex()'s escapes undone ({ }, {-}, {\\char`\\c}), and the index
    after its closing braces; None when they don't close."""
    chars = []
    while k < len(body):
        c = body[k]
        if c == "}":
            return ("".join(chars), k + 2) if body.startswith("}}", k) else None
        if body.startswith(_CHAR_ESC, k) and body.startswith("}", k + 9):
            chars.append(body[k + 8])
            k += 10
        elif body.startswith("{ }", k) or body.startswith("{-}", k):
            chars.append(body[k + 1])
            k += 3
        else:
            chars.append(c)
            k += 1
    return None


def _verb_texts(body):
    """body with each string latex() wrote in it (\\text{\\texttt{...}}, one
    per line of a string, in a list, a tuple or a dict or alone) as \\verb
    pieces, as MathJax shows strings; an empty one as nothing."""
    out, i = [], 0
    while True:
        j = body.find(_TEXTTT, i)
        if j < 0:
            out.append(body[i:])
            return "".join(out)
        got = _texttt_text(body, j + len(_TEXTTT))
        if got is None:
            out.append(body[i:j + len(_TEXTTT)])
            i = j + len(_TEXTTT)
            continue
        out.append(body[i:j])
        out.append(_verb(got[0]) if got[0] else "")
        i = got[1]


def _mathjax_body(x):
    if isinstance(x, MathJaxExpr):
        x = str(x)
    return _verb_texts(str(latex(x)))


def _mathjax_macros(body):
    """The macro definitions MathJax puts before body: each of Sage's standard
    macros that body or the extra macros use (and those they use in turn), in
    their order, then \\Bold if anything uses it, then the extra macros.  A
    macro counts as used when its name occurs in the text, as Sage tests it."""
    import re
    user = latex._macros
    names = [re.match(r"\\newcommand\{(\\[A-Za-z]+)\}", m).group(1) for m in _LATEX_MACROS]
    used = [False] * len(names)
    text = body + user
    changed = True
    while changed:
        changed = False
        for i, n in enumerate(names):
            if not used[i] and n in text:
                used[i] = changed = True
                text += _LATEX_MACROS[i]
    pre = "".join(m for m, u in zip(_LATEX_MACROS, used) if u)
    if "\\Bold" in text:
        pre += _bold_macro()
    return pre + user


_MATHJAX_MODES = {"display": "<html>\\[%s\\]</html>", "inline": "<html>\\(%s\\)</html>",
                  "display_left": "<html>\\(\\displaystyle %s\\)</html>", "plain": "%s"}


class MathJax:
    def __call__(self, x, combine_all=False):
        return self.eval(x, combine_all=combine_all)

    def eval(self, x, globals=None, locals=None, mode="display", combine_all=False):
        if mode not in _MATHJAX_MODES:
            raise ValueError("mode must be either 'display', 'inline', 'display_left' or 'plain'")
        parts = x if combine_all and isinstance(x, tuple) else (x,)
        body = " ".join(_mathjax_body(item) for item in parts)
        text = _MATHJAX_MODES[mode] % (_mathjax_macros(body) + body).replace("<", "&lt;")
        return text if mode == "plain" else MathJaxExpr(text)


class _LatexExample:
    """One of latex_examples' objects: its text is what to try, its LaTeX the
    example (sage.misc.latex.LatexExamples)."""

    def __init__(self, name, text, tex):
        self._name, self._text, self._tex = name, text, tex

    def __repr__(self):
        return self._text

    def _latex_(self):
        return self._tex


class LatexExamples:
    """Examples of LaTeX that needs a TeX package beyond plain LaTeX:
    diagram() and knot() (xy-pic), graph() (tkz-graph, on TikZ/pgf) and
    pstricks() (sage.misc.latex.latex_examples).  Each one's text says which
    package to add to the preamble; latex() of it is a small example for that
    package.  Sagebrush shows the LaTeX; it does not typeset it (no TeX
    installation), so these are for a LaTeX document of your own.

    EXAMPLES::

        sage: from sage.misc.latex import latex_examples
        sage: print(latex(latex_examples.diagram()).splitlines()[0])
        \\xymatrix{
    """

    class diagram(_LatexExample):
        def __init__(self):
            _LatexExample.__init__(self, "diagram", (
            "An example of LaTeX for a commutative diagram, drawn with the xy-pic package.\n"
            "\n"
            "Viewing it fails until xy-pic is in the preamble: run\n"
            "'latex.add_to_preamble(\"\\\\usepackage[matrix,arrow,curve,cmtip]{xy}\")'\n"
            "and view it again (in a LaTeX document: Sagebrush does not typeset it)."),
            "\\xymatrix{\n"
            "A \\ar[r]^{f} \\ar[d]_{g} & B \\ar[d]^{h} \\\\\n"
            "C \\ar[r]_{k} & D\n"
            "}")

    class graph(_LatexExample):
        def __init__(self):
            _LatexExample.__init__(self, "graph", (
            "An example of LaTeX for a graph, drawn with the tkz-graph package.\n"
            "\n"
            "Viewing it fails until tkz-graph is in the preamble: it needs a recent pgf\n"
            "and the LaTeX package tkz-graph; run\n"
            "'latex.add_to_preamble(\"\\\\usepackage{tkz-graph}\")'\n"
            "and view it again (in a LaTeX document: Sagebrush does not typeset it)."),
            "\\begin{tikzpicture}\n"
            "  \\GraphInit[vstyle=Normal]\n"
            "  \\Vertex{P}\n"
            "  \\EA(P){Q}\n"
            "  \\SO(P){R}\n"
            "  \\Edge(P)(Q)\n"
            "  \\Edge(Q)(R)\n"
            "  \\Edge(R)(P)\n"
            "\\end{tikzpicture}")

    class pstricks(_LatexExample):
        def __init__(self):
            _LatexExample.__init__(self, "pstricks", (
            "An example of LaTeX drawn with the pstricks package (a pendulum and the\n"
            "forces on its mass).\n"
            "\n"
            "Viewing it fails until pstricks is in the preamble: run\n"
            "'latex.add_to_preamble(\"\\\\usepackage{pstricks}\")'\n"
            "and view it again with engine='latex' (pstricks does not work with lualatex);\n"
            "in a LaTeX document: Sagebrush does not typeset it."),
            "\\begin{pspicture}(0,-3)(2,0)\n"
            "  \\psline{-}(0,0)(1,-2.5)\n"
            "  \\qdisk(1,-2.5){3pt}\n"
            "  \\psline{->}(1,-2.5)(1,-3)\n"
            "\\end{pspicture}")

    class knot(_LatexExample):
        def __init__(self):
            _LatexExample.__init__(self, "knot", (
            "An example of LaTeX for a knot, drawn with the xy-pic package.\n"
            "\n"
            "Viewing it fails until xy-pic's knot features are in the preamble: run\n"
            "'latex.add_to_preamble(\"\\\\usepackage[graph,knot,poly,curve]{xypic}\")'\n"
            "and view it again (in a LaTeX document: Sagebrush does not typeset it)."),
            "\\xygraph{\n"
            "!{0;/r2pc/:}\n"
            "[u] !{\\vover} [r] !{\\vunder} [l] !{\\vover}\n"
            "}")


latex_examples = LatexExamples()


class SignError(ArithmeticError, RuntimeError):
    """oo*0, oo - oo: arithmetic of infinity without a value (as Sage's
    sage.rings.infinity.SignError).

    EXAMPLES::

        sage: oo * 0  # sagebrush only
        Traceback (most recent call last):
        ...
        _sage_expr.SignError: cannot multiply infinity by zero
    """


_SIGN_ERRORS = {"mul": "cannot multiply infinity by zero", "div": "cannot multiply infinity by zero",
                "add": "cannot add infinity to minus infinity", "sub": "cannot add infinity to minus infinity"}


def _latex_join(a, b):
    # (a LatexExpr added to anything: the two texts, a space between them
    # unless one is empty or a space already meets the join, as Sage does)
    if not a or not b or a.endswith(" ") or b.startswith(" "):
        return _LatexExpr(a + b)
    return _LatexExpr(a + " " + b)


class LatexExpr(str):
    # (a string that is LaTeX already: latex() and MathJax keep it as it is)
    def __repr__(self):
        return str(self)

    def __add__(self, other):
        return _latex_join(str(self), str(other))

    def __radd__(self, other):
        return _latex_join(str(other), str(self))


_LatexExpr = LatexExpr
