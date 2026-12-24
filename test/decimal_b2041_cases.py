"""Rows pinned against CPython 3.14.10 with libmpdec 4.0.0 (the C module):
the B2041 audit's correctness findings."""

import random
import sys
sys.tracebacklimit = 0

from decimal import *
D = Decimal


def flags(ctx):
    return ",".join(sorted(s.__name__ for s in ctx.flags if ctx.flags[s]))


def floordiv(ctx, a, b):
    with localcontext(ctx):
        return a // b


def truediv(ctx, a, b):
    with localcontext(ctx):
        return a / b


def show(label, case, ctx=None):
    try:
        result = repr(case())
    except Exception as e:
        result = type(e).__name__
    print(label, result, flags(ctx) if ctx is not None else "")


# 1. integer quotients are rounded into the context's exponent range
for name, op in [("divide_int", lambda c: c.divide_int(100, 1)),
                 ("divmod", lambda c: c.divmod(100, 1)),
                 ("floordiv", lambda c: floordiv(c, D(100), D(1))),
                 ("divide_int clamp", lambda c: c.divide_int(D("1E+1"), 1)),
                 ("divide_int small", lambda c: c.divide_int(D(5), D(2)))]:
    for clamp in (0, 1):
        for traps in ([], [Overflow]):
            c = Context(prec=3, Emax=1, clamp=clamp, traps=traps)
            show("1 %s clamp=%d traps=%s" % (name, clamp, [t.__name__ for t in traps]), lambda: op(c), c)

# 2. integer powers as libmpdec computes them (intermediate underflow)
for r in (ROUND_UP, ROUND_DOWN, ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_EVEN, ROUND_05UP):
    for base in ("0.1", "-0.1", "0.01", "0.2", "10"):
        for n in (4, 6, 7, 10, -7):
            c = Context(prec=2, Emin=-2, Emax=2, rounding=r, traps=[])
            show("2 %s %s**%d" % (r, base, n), lambda: c.power(D(base), n), c)
rng = random.Random(2041)
for i in range(300):
    c = Context(prec=rng.choice([1, 2, 3, 9, 28]), Emin=-rng.choice([2, 5, 30, 999999]),
                Emax=rng.choice([2, 5, 30, 999999]), clamp=rng.choice([0, 1]), traps=[],
                rounding=rng.choice([ROUND_UP, ROUND_DOWN, ROUND_CEILING, ROUND_FLOOR,
                                     ROUND_HALF_UP, ROUND_HALF_DOWN, ROUND_HALF_EVEN, ROUND_05UP]))
    b = D((rng.choice([0, 1]), tuple(int(x) for x in str(rng.randrange(1, 10 ** rng.randrange(1, 20)))),
           rng.randrange(-12, 6)))
    n = rng.choice([rng.randrange(-40, 41), rng.randrange(-300, 301), 64, 65, 127])
    show("2r %s**%s" % (b, n), lambda: c.power(b, n), c)


# 3. Context methods do not dispatch to a subclass's overrides
class T(D):
    def __add__(self, other, context=None): return D(7)
    def __mul__(self, other, context=None): return D(7)
    def exp(self, context=None): return D(7)
    def sqrt(self, context=None): return D(7)
    def copy_abs(self): return D(7)


for name in ("add", "multiply"):
    show("3 " + name, lambda: getattr(Context(), name)(T(1), 2))
for name in ("exp", "sqrt", "copy_abs"):
    show("3 " + name, lambda: getattr(Context(), name)(T(4)))


# 4. a falsey subclass is not a zero operand
class F(D):
    def __bool__(self): return False


c = Context(traps=[])
show("4 truediv", lambda: truediv(c, D(6), F(2)), c)
c = Context(traps=[])
show("4 floordiv", lambda: floordiv(c, D(6), F(2)), c)
c = Context(traps=[])
show("4 multiply", lambda: c.multiply(F(2), D(3)), c)
c = Context(traps=[])
show("4 power", lambda: c.power(F(2), 3), c)


# 5. mixed comparisons use values, not overridden properties
class I(int):
    @property
    def numerator(self): return 7


class Fl(float):
    @property
    def real(self): return 5.0
    @property
    def imag(self): return 1.0


class Cx(complex):
    @property
    def real(self): return 5.0
    @property
    def imag(self): return 1.0


for name, v in [("int", I(1)), ("float", Fl(1.0)), ("complex", Cx(1 + 0j))]:
    show("5 %s ==" % name, lambda: D(1) == v)
    show("5 %s !=" % name, lambda: D(1) != v)
    show("5 %s <" % name, lambda: D(1) < v)


# 6. a dict subclass's __getitem__ does not change assigned signals
class Inv(dict):
    def __getitem__(self, k): return not dict.__getitem__(self, k)


c = Context()
d = {s: False for s in c.traps}
d[Inexact] = True
c.traps = Inv(d)
show("6 traps", lambda: (c.traps[Inexact], sum(bool(v) for v in c.traps.values())))
c.flags = Inv(d)
show("6 flags", lambda: (c.flags[Inexact], sum(bool(v) for v in c.flags.values())))

# 7. IEEEContext sets every field itself
DefaultContext.flags[Inexact] = True
DefaultContext.capitals = 0
for bits in (32, 64, 128):
    show("7 IEEEContext(%d)" % bits, lambda: str(IEEEContext(bits)))
DefaultContext.flags[Inexact] = False
DefaultContext.capitals = 1
for bits in (0.5, 2 ** 70, 48):
    show("7 IEEEContext(%r)" % bits, lambda: IEEEContext(bits))


# 3b. no Context method reaches a subclass's overrides through Decimal's own
# methods either: every public Decimal method and operator overridden
class Evil(D):
    pass


def _evil(name):
    if name in ("__new__", "__init__", "__repr__", "__str__", "__hash__", "__reduce__", "__getattribute__",
                "__class__", "__init_subclass__", "__subclasshook__", "__format__", "__eq__", "__ne__",
                "__lt__", "__le__", "__gt__", "__ge__", "__bool__", "__copy__", "__deepcopy__",
                "__setattr__", "__delattr__", "__dir__", "__sizeof__", "__reduce_ex__", "__getstate__"):
        return
    attr = getattr(D, name, None)
    if callable(attr) and not isinstance(attr, type):
        setattr(Evil, name, lambda self, *a, **k: D(7))


for _name in dir(D):
    _evil(_name)
for _name in ("is_nan", "is_snan", "is_qnan", "is_infinite", "is_finite", "is_zero", "is_signed", "is_normal",
              "is_subnormal", "is_canonical"):
    setattr(Evil, _name, lambda self, *a, **k: True)

_ctx = Context(prec=9, traps=[])
for _name in sorted(n for n in dir(Context) if not n.startswith("_") and callable(getattr(Context, n))):
    if _name in ("clear_flags", "clear_traps", "copy", "Etiny", "Etop", "radix", "create_decimal",
                 "create_decimal_from_float"):
        continue
    for _args in ((Evil("12.5"),), (Evil("12.5"), Evil("3")), (Evil("12"), Evil("3"), Evil("5"))):
        try:
            getattr(_ctx, _name)(*_args)
        except TypeError:
            continue
        except Exception:
            pass
        show("3b %s/%d" % (_name, len(_args)), lambda: getattr(Context(prec=9, traps=[]), _name)(*_args))
        break


# 3c. one override at a time, each Context method it reached (the TESTS
# review's list, and the comparisons): the C module's result in every case
_LEAKS = {
    "__add__": ["subtract", "next_plus", "next_minus", "next_toward"],
    "__sub__": ["next_minus", "next_toward"],
    "copy_negate": ["minus", "abs", "subtract", "power"],
    "__neg__": ["abs"], "__pos__": ["abs"],
    "adjusted": ["compare", "compare_signal", "compare_total", "max", "min", "logb", "next_plus", "next_minus",
                 "next_toward", "power"],
    "compare": ["compare_signal"],
    "copy_abs": ["max_mag", "min_mag", "compare_total_mag"],
    "compare_total": ["max_mag", "min_mag"],
    "next_plus": ["next_toward"], "next_minus": ["next_toward"],
    "is_snan": ["number_class"], "is_qnan": ["number_class"], "is_zero": ["number_class"],
    "is_subnormal": ["number_class"],
    "__str__": ["to_eng_string", "to_sci_string"],
    "logical_xor": ["logical_invert"],
    "__int__": ["rotate", "shift", "scaleb", "power"],
    "__lt__": ["compare_total", "power"], "__gt__": ["compare_total"],
    "__ne__": ["next_plus", "next_minus", "next_toward"],
    "__eq__": ["quantize", "to_integral_exact"],
    "__bool__": ["power", "divide", "multiply"],
    "to_integral_value": ["power"],
}


def _override(name):
    if name.startswith("is_") or name in ("__bool__", "__lt__", "__gt__", "__ne__", "__eq__"):
        return lambda self, *a, **k: True
    if name == "__int__":
        return lambda self, *a, **k: 7
    if name == "__str__":
        return lambda self, *a, **k: "7"
    return lambda self, *a, **k: D(7)


for _name, _methods in _LEAKS.items():
    _Sub = type("Sub", (D,), {_name: _override(_name)})
    for _method in _methods:
        for _vals in (("12.5", "3", "5"), ("-4", "3", "5"), ("2", "3", "5"), ("0.75", "1E+2", "3")):
            _c = Context(prec=9, traps=[])
            for _k in (1, 2, 3):
                try:
                    _r = getattr(_c, _method)(*[_Sub(v) for v in _vals[:_k]])
                except TypeError:
                    continue
                except Exception as _e:
                    _r = type(_e).__name__
                print("3c", _name, _method, _vals[:_k], repr(_r), flags(_c))
                break


# 3d. fma with a quiet NaN operand: the product is that operand, and the sum
# is still Decimal's (the TESTS review's second round)
class _AddSeven(D):
    def __add__(self, other, context=None): return D(7)
    def _isinfinity(self): return 1


for _vals in (("NaN", 3, 3), (3, "NaN", 3), ("Inf", 2, 3), (2, 3, "NaN")):
    _c = Context(traps=[])
    show("3d fma %s" % (_vals,), lambda: _c.fma(*[_AddSeven(v) if isinstance(v, str) else v for v in _vals]), _c)
for _q in ("Inf", "NaN", "1.5"):
    _c = Context(traps=[])
    show("3d quantize %s" % _q, lambda: _c.quantize(_AddSeven("2.25"), _AddSeven(_q)), _c)
    _c = Context(traps=[])
    show("3d to_integral_exact %s" % _q, lambda: _c.to_integral_exact(_AddSeven(_q)), _c)


# 8. the Codex round's regressions on the previous heads
# (an infinite divisor: an exact 0 quotient, not rounded into the context)
for _traps in ([], [Clamped]):
    for _a, _b in (("-3.33", "-Inf"), ("5", "-Infinity"), ("1E+8", "Infinity"), ("0.001", "7"), ("0", "5")):
        for _emax in (1, 0):
            _c = Context(prec=3, Emin=-1, Emax=_emax, clamp=1, traps=_traps)
            show("8 divide_int %s/%s Emax=%d %d" % (_a, _b, _emax, len(_traps)), lambda: _c.divide_int(D(_a), D(_b)), _c)
            _c = Context(prec=3, Emin=-1, Emax=_emax, clamp=1, traps=_traps)
            show("8 divmod %s/%s Emax=%d %d" % (_a, _b, _emax, len(_traps)), lambda: _c.divmod(D(_a), D(_b)), _c)


# (a Context subclass's copy() is not used for the work)
class _SelfCopy(Context):
    def copy(self): return self


class _OtherCopy(Context):
    def copy(self): return Context(prec=1, traps=[])


for _K in (_SelfCopy, _OtherCopy):
    for _op, _args in (("divmod", (D(123), 2)), ("power", (12, 2)), ("power", (9, -2))):
        _c = _K(prec=5, traps=[Overflow])
        _c.flags[Inexact] = True
        show("8 %s %s%s" % (_K.__name__, _op, _args), lambda: (getattr(_c, _op)(*_args), _c.traps[Overflow]), _c)

# (the working precision may pass MAX_PREC)
for _k in (0, 1, 2):
    _c = Context(prec=MAX_PREC - _k, traps=[])
    show("8 MAX_PREC-%d" % _k, lambda: (_c.power(2, 3), _c.power(2, -1), _c.power(D("0.5"), -3)), _c)
# (an exact reciprocal at a large precision is cheap)
for _b, _e in ((2, -1), ("0.08", -2), ("2.5", -3), ("1.6", -1)):
    _c = Context(prec=30000000)
    show("8 prec=3e7 %s**%d" % (_b, _e), lambda: _c.power(D(_b), _e), _c)
# (the integer string limit does not apply to coefficients)
sys.set_int_max_str_digits(640)
_c = Context(prec=8)
show("8 str limit 1", lambda: _c.power(D("1." + "0" * 640 + "1"), 2), _c)
_c = Context(prec=9, traps=[])
show("8 str limit 2", lambda: _c.power(D("1." + "2" * 640), 2), _c)
sys.set_int_max_str_digits(4300)


# (IEEEContext reads an int subclass by its value)
class _Width(int):
    def __ge__(self, o): return False
    def __le__(self, o): return False
    def __floordiv__(self, o): return 1


for _bits in (32, 64, 128):
    show("8 IEEEContext(_Width(%d))" % _bits, lambda: (IEEEContext(_Width(_bits)).prec, IEEEContext(_Width(_bits)).Emax))


# (copy and deepcopy are the object itself; pickling uses its stored digits)
class _Percent(D):
    def __new__(cls, value): return super().__new__(cls, D(value).scaleb(-2))
    def __str__(self): return str(D(self).scaleb(2))


import copy as _copy
import pickle as _pickle
_x = _Percent("12")
show("8 copy", lambda: (D(_copy.copy(_x)), D(_copy.deepcopy(_x)), _copy.copy(_x) is _x, _copy.deepcopy(_x) is _x))
show("8 pickle", lambda: (D(_pickle.loads(_pickle.dumps(_x))), _x.__reduce__()[1]))

# 9. divmod by zero records both signals; copy_decimal keeps a subclass
for _traps in ([], [DivisionByZero], [InvalidOperation], [DivisionByZero, InvalidOperation]):
    for _a in (1, -1):
        _c = Context(traps=_traps)
        show("9 divmod %d/0 traps=%d" % (_a, len(_traps)), lambda: _c.divmod(D(_a), 0), _c)
_y = _AddSeven(10)
show("9 copy_decimal", lambda: (type(Context().copy_decimal(_y)).__name__, Context().copy_decimal(_y) is _y,
                                Context().copy_decimal(7), Context().copy_decimal(D("1.50"))))

# 10. powers of 1: Rounded and Inexact are both set before either is raised, and
# an exponent product past Emax gives prec digits
for _b, _e in (("1", "2.5"), ("-1.0", "Infinity"), ("1.00", "-1.5"), ("1", "-Infinity")):
    for _traps in ([], [Inexact], [Rounded]):
        _c = Context(prec=5, traps=_traps)
        show("10 %s**%s traps=%d" % (_b, _e, len(_traps)), lambda: _c.power(D(_b), D(_e)), _c)
for _b, _e, _p, _m in (("1.0", 9, 28, 0), ("1.0", 10, 28, 0), ("1.00", 5, 28, 0), ("1.0", 99, 150, 1),
                       ("1.0", 100, 150, 1), ("1", 100, 28, 0), ("1.0", -10, 28, 0)):
    _c = Context(prec=_p, Emin=0, Emax=_m, traps=[])
    show("10 %s**%d prec=%d Emax=%d" % (_b, _e, _p, _m), lambda: _c.power(D(_b), _e), _c)

# 11. integer powers and quotients at the edges of the exponent range, of the
# precision and of the working precision (the shortcuts for the usual range)
for _b, _e in (("9", 2), ("99", 3), ("0.1", 3), ("3", -2), ("0.03", -3), ("1.5", 7), ("2", -5), ("-7", 5),
               ("1." + "0" * 12 + "1", 3), ("0." + "9" * 12, -3), ("1.0000", 3), ("10.0", 4), ("2E+1", 2),
               ("99999", 2), ("1.0001", 1234567890), ("0.99999", -12345678901), ("5", 1), ("1234567", 1)):
    for _p, _lo, _hi in ((1, -2, 2), (3, -2, 3), (3, -6, 6), (5, -5, 5), (9, -999, 999), (28, -8, 8)):
        for _clamp in (0, 1):
            _c = Context(prec=_p, Emin=_lo, Emax=_hi, clamp=_clamp, traps=[])
            show("11 %s**%d %d %d %d %d" % (_b[:8], _e, _p, _lo, _hi, _clamp), lambda: _c.power(D(_b), _e), _c)
for _a, _b in ((999, 1), (1000, 1), (99, 1), (0, 7), ("-1E+2", 3), ("1E-3", 7)):
    for _p, _hi in ((3, 1), (3, 2), (3, 3), (4, 3)):
        for _clamp in (0, 1):
            _c = Context(prec=_p, Emin=-2, Emax=_hi, clamp=_clamp, traps=[])
            show("11 divmod %s %s %d %d %d" % (_a, _b, _p, _hi, _clamp), lambda: _c.divmod(D(_a), D(_b)), _c)
            _c = Context(prec=_p, Emin=-2, Emax=_hi, clamp=_clamp, traps=[])
            show("11 // %s %s %d %d %d" % (_a, _b, _p, _hi, _clamp), lambda: floordiv(_c, D(_a), D(_b)))


# 12. != is Decimal's own comparison, never a subclass's __eq__
class _NeverEqual(D):
    def __eq__(self, o): return False
    __hash__ = D.__hash__


class _AlwaysEqual(D):
    def __eq__(self, o): return True
    __hash__ = D.__hash__


class _Other:
    def __eq__(self, o): return "eq"
    def __ne__(self, o): return "ne"


def _ne(ctx, a, b):
    with localcontext(ctx) as c:
        try:
            return a != b, b != a
        finally:
            ctx.flags = c.flags


for _cls in (D, _NeverEqual, _AlwaysEqual):
    for _a in ("1", "1.0", "NaN", "sNaN", "Infinity", "-0"):
        for _b in (1, 2, 0, 1.0, 0.5, float("nan"), float("inf"), 1 + 0j, 1 + 1j, D(1), D("NaN"), D("sNaN"), _cls("1.00"),
                   "1", None, _Other()):
            for _traps in ([], [InvalidOperation, FloatOperation]):
                _c = Context(traps=_traps)
                show("12 %s(%s) != %s %s traps=%d" % (_cls.__name__, _a, type(_b).__name__, "" if isinstance(_b, _Other) else str(_b),
                                                     len(_traps)), lambda: _ne(_c, _cls(_a), _b), _c)
show("12 direct", lambda: (D(1).__ne__("1"), D(1).__ne__(1), D(1).__ne__(None), _NeverEqual(1).__ne__(1), "__ne__" in D.__dict__))
# (an exact reciprocal, or not: products of 2s and 5s up to the precision and past it)
for _k in (1, 2, 7, 27, 28, 29, 30, 31, 32, 33, 40, 64, 93, 100):
    for _n, _v in (("2", 2 ** _k), ("5", 5 ** _k), ("10", 10 ** _k), ("2,5", 2 ** _k * 5 ** (_k // 2)), ("5,2", 5 ** _k * 2 ** (_k // 3)),
                   ("3*5", 3 * 5 ** _k), ("5+", 5 ** _k + 10), ("3*2", 3 * 2 ** _k)):
        for _p in (1, 5, 28, 100):
            _c = Context(prec=_p, traps=[])
            show("12 1/%s^%d prec=%d" % (_n, _k, _p), lambda: _c.power(D(_v), -1), _c)
