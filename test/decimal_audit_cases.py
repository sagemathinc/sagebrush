# decimal: from_number, as_integer_ratio, number_class, compare_total and logical_and/or/xor read Decimal's and
# Context's stored fields, as CPython's C implementation does; a subclass's overrides are not consulted.
# test/decimal-audit.test.ts; the .out is CPython 3.14.10's.
import decimal
from decimal import Decimal as D, Context

def show(label, f):
    try:
        print(label, repr(f()))
    except Exception as e:
        print(label, type(e).__name__, e)

class Sub(D):
    def __new__(cls, v="0"):
        return D.__new__(cls, 2 if isinstance(v, D) else 3)
show("from_number int", lambda: Sub.from_number(1))
show("from_number Decimal", lambda: Sub.from_number(D(7)))
show("from_number float", lambda: Sub.from_number(0.5))
show("from_number plain", lambda: (D.from_number(0.5), D.from_number(True), D.from_number(D("1.50"))))
ctx = decimal.getcontext()
ctx.traps[decimal.FloatOperation] = True
show("from_number trapped", lambda: Sub.from_number(0.5))
show("from_number trapped plain", lambda: D.from_number(0.5))
show("from_float trapped", lambda: D.from_float(0.5))
ctx.traps[decimal.FloatOperation] = False
ctx.clear_flags()
show("from_number flag", lambda: (D.from_number(0.25), ctx.flags[decimal.FloatOperation]))
ctx.clear_flags()

class Bad:
    def __repr__(self): raise ValueError("repr")
    def __str__(self): raise ValueError("str")
for v in ("1", 1j, None, Bad()):
    show("from_number unsupported", lambda: D.from_number(v))
    show("compare_total unsupported", lambda: D(0).compare_total(v))
    show("logical_and unsupported", lambda: D(0).logical_and(v))
show("from_number keyword", lambda: D.from_number(number=0))
show("from_number none", lambda: D.from_number())
show("from_number two", lambda: D.from_number(1, 2))

class Falsy(D):
    def __bool__(self): return False
    def is_nan(self): return False
    def is_zero(self): return True
    def is_snan(self): return True
    def is_qnan(self): return True
    def is_subnormal(self, context=None): return True
    def __lt__(self, o): return False
    def __gt__(self, o): return True
    def compare_total(self, o, context=None): return D(9)
    def number_class(self, context=None): return "x"
    def logical_and(self, o, context=None): return D(9)
    def logical_or(self, o, context=None): return D(9)
    def logical_xor(self, o, context=None): return D(9)
show("as_integer_ratio", lambda: Falsy(1).as_integer_ratio())
show("as_integer_ratio nan", lambda: Falsy("NaN").as_integer_ratio())
show("as_integer_ratio inf", lambda: Falsy("-Inf").as_integer_ratio())
# (a TypeError, as CPython's; its wording is the runtime's for any positional-only parameter)
try:
    D.as_integer_ratio(self=D(0))
except TypeError:
    print("as_integer_ratio keyword TypeError")
show("as_integer_ratio receiver", lambda: D.as_integer_ratio(0))
for v in ("1", "0", "-0", "1E-999999", "NaN", "sNaN", "-Inf", "Inf"):
    show("number_class " + v, lambda: D.number_class(Falsy(v)))
show("compare_total", lambda: (D.compare_total(Falsy(1), 2), D.compare_total(Falsy(2), 1), D.compare_total(Falsy("1.0"), D("1"))))
show("Context companions", lambda: (Context().compare_total(Falsy(1), 2), Context().number_class(Falsy(1)),
                                     Context().logical_and(Falsy(1), 1), Context().logical_or(Falsy(10), 1),
                                     Context().logical_xor(Falsy(11), 1)))

class Fixed(Context):
    def __getattribute__(self, name):
        return {"prec": 1, "Emin": 0}.get(name) or object.__getattribute__(self, name)
class Props(Context):
    prec = property(lambda self: 1)
    Emin = property(lambda self: 0)
for C in (Fixed, Props):
    c = C(prec=2, Emin=-2)
    show(C.__name__ + " logical", lambda: (c.prec, D("11").logical_or(0, context=c), D("11").logical_and(11, context=c),
                                           D("10").logical_xor(1, context=c), c.logical_or(D("11"), 0)))
    show(C.__name__ + " number_class", lambda: (D("0.1").number_class(context=c), c.number_class(D("0.1")),
                                                D("0.001").number_class(context=c)))

for name, call in [("number_class", lambda c: D(0).number_class(context=c)),
                   ("compare_total", lambda c: D(0).compare_total(0, context=c)),
                   ("logical_and", lambda c: D(0).logical_and(0, context=c)),
                   ("logical_or", lambda c: D(0).logical_or(0, context=c)),
                   ("logical_xor", lambda c: D(0).logical_xor(0, context=c))]:
    show("context=0 " + name, lambda: call(0))
show("logical prec", lambda: (D("111").logical_and(D("101"), context=Context(prec=2)), D(1).logical_or(10)))

# Assigning a field after construction goes through a subclass's property (its setter, or AttributeError without
# one), as the subclass's descriptor shadows the C type's own field; construction stores the fields directly.
class Late(Context):
    pass


late = Late(prec=3)
Late.prec = property(lambda self: 1)
show("late property no setter", lambda: setattr(late, "prec", 4))
show("late stored prec", lambda: (D("1111").logical_or(0, context=late), late.prec))


class Rejecting(Context):
    @property
    def prec(self):
        return 2

    @prec.setter
    def prec(self, v):
        raise RuntimeError("no prec for you")


rej = Rejecting(prec=4)
show("rejecting setter", lambda: setattr(rej, "prec", 5))
show("rejecting stored", lambda: (D("11111").logical_or(0, context=rej), rej.prec))


class Logged(Context):
    log = []

    @property
    def Emin(self):
        return -1

    @Emin.setter
    def Emin(self, v):
        Logged.log.append(v)


lg = Logged(Emin=-5)
lg.Emin = -7
show("setter called after init only", lambda: (Logged.log, D("0.001").number_class(context=lg), lg.Emin))


class Extra(Context):
    pass


ex = Extra()
ex.foo = 1
show("subclass extra attribute", lambda: ex.foo)
show("Context extra attribute", lambda: setattr(Context(), "foo", 1))
show("quantize rounding kept", lambda: (D("2.5").__round__(), D("2.5").quantize(D("1"), context=Rejecting()), rej.rounding))


# Context keeps its fields in slots of its own, as C _decimal's struct: a subclass's helper, __dict__, class
# attribute or __slots__ changes nothing it computes with, and its instances follow the generic attribute rules.
class Helper(Context):
    def _store_field(self, name, value):
        return (name, value)


h = Helper(prec=3)
h.prec = 4
show("subclass helper", lambda: (D("1111").logical_or(0, context=h), h.prec))


class NoneHelper(Context):
    _store_field = None
    _context_store = None


show("subclass helper None", lambda: NoneHelper(prec=3).prec)


class Plain(Context):
    pass


pl = Plain(prec=3)
pl.__dict__ = {"prec": 1}
show("__dict__ replaced", lambda: (D("1111").logical_or(0, context=pl), pl.prec, pl.__dict__))
pl.__dict__ = {"label": "new"}
show("__dict__ replaced 2", lambda: (pl.prec, pl.label))


class Slotted(Context):
    __slots__ = ("note",)


class Empty(Context):
    __slots__ = ()


for C in (Slotted, Empty):
    def assign(C=C):
        c = C()
        c.unknown = 5
        return c.unknown
    # (an AttributeError, as CPython's; its wording is the runtime's for any slotted object)
    try:
        assign()
        print("slotted", C.__name__, "accepted")
    except AttributeError:
        print("slotted", C.__name__, "AttributeError")
sl = Slotted(prec=5)
sl.note = "n"
show("slotted note", lambda: (sl.note, sl.prec))


class Unrelated:
    pass


def reclass():
    c = Plain(prec=3)
    c.__class__ = Unrelated
    return type(c).__name__


try:
    reclass()
    print("reclass accepted")
except TypeError:
    print("reclass TypeError")


class ClassAttr(Context):
    prec = 2


ca = ClassAttr(prec=3)
ca.prec = 4
show("non-data shadow", lambda: (D("1111").logical_or(0, context=ca), ca.prec, vars(ca)))


class LogSet(Context):
    log = []

    def __setattr__(self, name, value):
        LogSet.log.append(name)
        super().__setattr__(name, value)


LogSet(prec=3)
show("init setattr calls", lambda: LogSet.log)
pd = Plain()
pd.label = "old"
show("delete subclass attr", lambda: delattr(pd, "label"))
show("delete field", lambda: delattr(Context(), "prec"))
show("plain Context vars", lambda: vars(Context()))
show("repr", lambda: repr(Context(prec=7, Emin=-9)))
show("copy", lambda: (Context(prec=6).copy().prec, type(Plain(prec=6).copy()).__name__))


# No attribute name reaches Context's stored fields: a subclass's _prec, _Emin or _rounding is its own attribute.
class Meta(Context):
    pass


mc = Meta(prec=3, Emin=-2)
mc._prec = 1
mc._Emin = 0
mc._rounding = "x"
mc._flags = mc._traps = mc._ignored_flags = None
show("metadata names", lambda: (mc.prec, D("1111").logical_or(0, context=mc), D("0.1").number_class(context=mc),
                                D("2.5").quantize(D("1"), context=mc), mc._prec, sorted(vars(mc))))
show("plain _prec", lambda: setattr(Context(), "_prec", 1))
# A context's shallow copy (the one decimal's arithmetic uses internally) shares its flags.
ctx = Context(prec=3)
ctx.traps[decimal.Inexact] = False
show("copy flags", lambda: (ctx.divide(D(1), D(3)), ctx.flags[decimal.Inexact], ctx.copy().flags is ctx.flags, ctx.copy().prec))
