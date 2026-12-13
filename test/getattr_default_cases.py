"""hasattr(x, name) and getattr(x, name, default): which exceptions mean
absent (AttributeError and its subclasses, from anywhere in the lookup) and
which propagate, for instances, classes, metaclasses, builtins, super(),
modules with a PEP 562 __getattr__ and NumPy arrays.  Each line is printed
by CPython 3.14 and by Sagebrush alike (test/getattr-default.test.ts)."""
import sys
import types

D = object()


def show(label, f):
    try:
        r = f()
        if r is D:
            text = "<default>"
        elif type(r) in (str, int, float, bool, type(None)):
            text = repr(r)
        elif callable(r) and not isinstance(r, type):
            # (a function or method: its repr carries an address)
            text = "<callable>"
        else:
            # (an object's repr carries its address: its type's name instead)
            text = "<" + type(r).__name__ + ">"
        print(label, "->", text)
    except Exception as e:
        print(label, "-> raises", type(e).__name__, str(e))


def probe(label, obj, name):
    show(label + " hasattr", lambda: hasattr(obj, name))
    show(label + " getattr", lambda: getattr(obj, name, D))


class Plain:
    cls_attr = 1

    def __init__(self):
        self.x = 2

    def meth(self):
        return 3


p = Plain()
probe("plain hit instance", p, "x")
probe("plain hit class attr", p, "cls_attr")
probe("plain miss", p, "nope")
show("plain method", lambda: getattr(p, "meth", D)())
probe("class hit", Plain, "cls_attr")
probe("class miss", Plain, "nope")
probe("class method is function", Plain, "meth")
probe("class instance-only attr", Plain, "x")
show("getattr None default", lambda: getattr(p, "nope", None))
show("getattr no default", lambda: getattr(p, "nope"))
show("hasattr non-str", lambda: hasattr(p, 1))
show("getattr non-str", lambda: getattr(p, 1, D))
show("getattr non-str no default", lambda: getattr(p, None))


class SubAttrError(AttributeError):
    pass


class Props:
    @property
    def raises_attr(self):
        raise AttributeError("from property")

    @property
    def raises_sub(self):
        raise SubAttrError("subclass")

    @property
    def raises_value(self):
        raise ValueError("not an attribute error")

    @property
    def raises_key(self):
        raise KeyError("k")

    @property
    def ok(self):
        return "fine"


q = Props()
probe("property ok", q, "ok")
probe("property AttributeError", q, "raises_attr")
probe("property AttributeError subclass", q, "raises_sub")
probe("property ValueError", q, "raises_value")
probe("property KeyError", q, "raises_key")
probe("property on class", Props, "raises_value")


class NonDataDesc:
    def __get__(self, obj, owner=None):
        if obj is None:
            return self
        raise AttributeError("non-data")


class DataDesc:
    def __get__(self, obj, owner=None):
        raise AttributeError("data")

    def __set__(self, obj, value):
        pass


class WithDesc:
    nd = NonDataDesc()
    dd = DataDesc()


w = WithDesc()
probe("non-data descriptor raising", w, "nd")
probe("data descriptor raising", w, "dd")
show("non-data descriptor on class", lambda: type(getattr(WithDesc, "nd", D)).__name__)
probe("data descriptor on class", WithDesc, "dd")


class GA:
    calls = 0

    def __getattr__(self, name):
        GA.calls += 1
        if name == "dyn":
            return "dynamic"
        if name == "boom":
            raise RuntimeError("boom from __getattr__")
        if name == "sub":
            raise SubAttrError("sub from __getattr__")
        raise AttributeError(name)

    @property
    def prop_fallback(self):
        raise AttributeError("falls back to __getattr__")


g = GA()
probe("__getattr__ hit", g, "dyn")
probe("__getattr__ miss", g, "nope")
probe("__getattr__ RuntimeError", g, "boom")
probe("__getattr__ subclass error", g, "sub")
probe("property falling back to __getattr__", g, "prop_fallback")
print("__getattr__ calls", GA.calls)
probe("__getattr__ not used for class", GA, "dyn")


class GABad:
    def __getattr__(self, name):
        return 1 / 0


probe("__getattr__ ZeroDivisionError", GABad(), "x")


class GAttribute:
    def __getattribute__(self, name):
        if name == "special":
            return "via __getattribute__"
        if name == "bad":
            raise TypeError("bad from __getattribute__")
        return object.__getattribute__(self, name)

    def __getattr__(self, name):
        if name == "late":
            return "via __getattr__"
        raise AttributeError(name)


ga = GAttribute()
probe("__getattribute__ hit", ga, "special")
probe("__getattribute__ to __getattr__", ga, "late")
probe("__getattribute__ miss", ga, "nope")
probe("__getattribute__ TypeError", ga, "bad")


class OnlyGetattribute:
    def __getattribute__(self, name):
        raise AttributeError("never " + name)


probe("__getattribute__ always raising", OnlyGetattribute(), "anything")


# A __getattr__ or __getattribute__ that is not a plain function: bound through its type's __get__ (a classmethod to
# the class, a staticmethod's function as it is), or called with the name alone (a callable instance), on a plain
# miss, a descriptor's miss (a getterless property, an unset slot) and attribute syntax (#4340)
class GACls:
    x = property()
    __getattr__ = classmethod(lambda cls, name: cls.__name__ + " hook " + name)


class GAStatic:
    __slots__ = ("x",)
    __getattr__ = staticmethod(lambda name: "static hook " + name)


class GACallable:
    def __call__(self, name):
        if name == "absent":
            raise AttributeError(name)
        return "callable hook " + name


class GAInst:
    x = property()
    __getattr__ = GACallable()


class GAStaticRaising:
    __getattr__ = staticmethod(lambda name: {}["k"] if name == "key" else getattr(object(), name))


class GANotCallable:
    __getattr__ = 5


class GAttrStatic:
    __getattribute__ = staticmethod(lambda name: "static ga " + name)


class GAttrCls:
    @classmethod
    def __getattribute__(cls, name):
        if name == "late":
            raise AttributeError(name)
        return cls.__name__ + " ga " + name

    __getattr__ = staticmethod(lambda name: "then hook " + name)


for o in (GACls(), GAStatic(), GAInst(), GAStaticRaising(), GANotCallable(), GAttrStatic(), GAttrCls()):
    for name in ("x", "y", "absent", "key", "late"):
        label = type(o).__name__ + "." + name
        probe(label, o, name)
        show(label + " attribute", lambda: getattr(o, name))


# A classmethod wrapping a callable instance (bound to the class as a method over that object), as __getattr__,
# __getattribute__ and a plain class attribute; a classmethod of a non-callable is its TypeError at the call
class ClsHook:
    def __call__(self, cls, name):
        return cls.__name__ + " clshook " + name


class GAClsCallable:
    x = property()
    __getattr__ = classmethod(ClsHook())
    m = classmethod(ClsHook())


class GAttrClsCallable:
    __getattribute__ = classmethod(ClsHook())


class GAClsNotCallable:
    __getattr__ = classmethod(5)


for o in (GAClsCallable(), GAttrClsCallable(), GAClsNotCallable()):
    for name in ("x", "y"):
        label = type(o).__name__ + "." + name
        probe(label, o, name)
        show(label + " attribute", lambda: getattr(o, name))
show("GAClsCallable.m('q')", lambda: GAClsCallable.m("q"))
show("GAClsCallable().m(name='kw')", lambda: GAClsCallable().m(name="kw"))
show("GAClsCallable.m.__func__", lambda: type(GAClsCallable.m.__func__).__name__)

# Dotted attribute syntax (o.x, not getattr) on each kind of hook
show("GACls().x dotted", lambda: GACls().x)
show("GACls().y dotted", lambda: GACls().y)
show("GAStatic().x dotted", lambda: GAStatic().x)
show("GAStatic().y dotted", lambda: GAStatic().y)
show("GAInst().x dotted", lambda: GAInst().x)
show("GAInst().absent dotted", lambda: GAInst().absent)
show("GAStaticRaising().key dotted", lambda: GAStaticRaising().key)
show("GANotCallable().x dotted", lambda: GANotCallable().x)
show("GAttrStatic().x dotted", lambda: GAttrStatic().x)
show("GAttrCls().late dotted", lambda: GAttrCls().late)
show("GAClsCallable().x dotted", lambda: GAClsCallable().x)
show("GAClsCallable().y dotted", lambda: GAClsCallable().y)
show("GAttrClsCallable().x dotted", lambda: GAttrClsCallable().x)
show("GAClsNotCallable().x dotted", lambda: GAClsNotCallable().x)


class Slotted:
    __slots__ = ("a", "b")

    def __init__(self):
        self.a = 1


s = Slotted()
probe("slot set", s, "a")
probe("slot unset", s, "b")
probe("slot not declared", s, "c")
probe("slot class", Slotted, "b")
show("slot unset plain getattr", lambda: getattr(Slotted(), "b"))
show("slot unset __getstate__", lambda: repr(Slotted().__getstate__()))
s2 = Slotted()
s2.b = 2
show("slots set __getstate__", lambda: repr(s2.__getstate__()))
del s2.a
probe("slot after del", s2, "a")
show("slot after del __getstate__", lambda: repr(s2.__getstate__()))


class SlottedHook:
    __slots__ = ("a",)

    def __getattr__(self, name):
        if name == "a":
            raise AttributeError("hook " + name)
        return "hook " + name


class SlottedHookHit(SlottedHook):
    __slots__ = ("b",)


probe("slot unset, __getattr__ raising", SlottedHook(), "a")
probe("slot unset, __getattr__ answering", SlottedHookHit(), "b")


class SlotPattern:
    __slots__ = ("x", "y")
    __match_args__ = ("x",)


def slot_match(o):
    match o:
        case SlotPattern(x=_, y=_):
            return "x and y"
        case SlotPattern(x=_):
            return "x"
        case SlotPattern(_):
            return "positional x"
        case SlotPattern():
            return "neither"


sp = SlotPattern()
show("class pattern, slots unset", lambda: slot_match(sp))
sp.x = 1
show("class pattern, x set", lambda: slot_match(sp))
sp.y = 2
show("class pattern, x and y set", lambda: slot_match(sp))
del sp.x
show("class pattern, x deleted", lambda: slot_match(sp))
probe("slot x deleted", sp, "x")


class NoGetter:
    x = property()
    named = property(None, lambda self, v: None)


class NoGetterSub(property):
    pass


class NoGetterHook:
    x = property()

    def __getattr__(self, name):
        return "hook " + name


class NoGetterSubclassed:
    x = NoGetterSub()


class GetterRaising:
    @property
    def x(self):
        raise AttributeError("from the getter")


probe("property() without getter", NoGetter(), "x")
show("property() without getter plain getattr", lambda: getattr(NoGetter(), "x"))
probe("property without getter, named by __set_name__", NoGetter(), "named")
show("property without getter, named, plain getattr", lambda: getattr(NoGetter(), "named"))
probe("property without getter, __getattr__", NoGetterHook(), "x")
probe("property subclass without getter", NoGetterSubclassed(), "x")
probe("property getter raising AttributeError", GetterRaising(), "x")
probe("property without getter on the class", NoGetter, "x")


# (a getterless property named by a str subclass: CPython builds the
# AttributeError's message, repr(name), before hasattr/getattr catch it)
class RaisingReprName(str):
    def __repr__(self):
        raise RuntimeError("repr of the name")


class CountingReprName(str):
    def __repr__(self):
        repr_calls.append(1)
        return str.__repr__(self)


repr_calls = []


class NoGetterRaisingName:
    pass


NoGetterRaisingName.x = property()
NoGetterRaisingName.x.__set_name__(NoGetterRaisingName, RaisingReprName("x"))


class NoGetterCountingName:
    def __getattr__(self, name):
        return len(repr_calls)


NoGetterCountingName.x = property()
NoGetterCountingName.x.__set_name__(NoGetterCountingName, CountingReprName("x"))

probe("property without getter, name's __repr__ raising", NoGetterRaisingName(), "x")
show("property without getter, name's __repr__ counted, then __getattr__", lambda: getattr(NoGetterCountingName(), "x", None))


class Meta(type):
    meta_attr = "from meta"

    def __getattr__(cls, name):
        if name == "virtual":
            return "meta __getattr__"
        if name == "metaboom":
            raise LookupError("meta lookup")
        raise AttributeError(name)


class WithMeta(metaclass=Meta):
    own = "own"


probe("metaclass own", WithMeta, "own")
probe("metaclass attr", WithMeta, "meta_attr")
probe("metaclass __getattr__", WithMeta, "virtual")
probe("metaclass miss", WithMeta, "nope")
probe("metaclass LookupError", WithMeta, "metaboom")
probe("metaclass instance miss", WithMeta(), "virtual")


class MetaGA(type):
    def __getattribute__(cls, name):
        if name == "hidden":
            raise AttributeError("hidden")
        return type.__getattribute__(cls, name)


class WithMetaGA(metaclass=MetaGA):
    hidden = 1
    shown = 2


probe("metaclass __getattribute__ hiding", WithMetaGA, "hidden")
probe("metaclass __getattribute__ shown", WithMetaGA, "shown")


class Base:
    def bm(self):
        return "base"

    battr = "battr"


class Child(Base):
    def bm(self):
        return "child"


c = Child()
probe("super hit", super(Child, c), "bm")
probe("super class attr", super(Child, c), "battr")
probe("super miss", super(Child, c), "nope")
probe("super unbound miss", super(Child), "nope")

probe("int hit", 5, "real")
probe("int miss", 5, "nope")
probe("str hit", "s", "upper")
probe("str miss", "s", "nope")
probe("list miss", [], "nope")
probe("dict hit", {}, "keys")
probe("dict miss", {}, "nope")
probe("None miss", None, "nope")
probe("float miss", 1.5, "nope")
probe("tuple miss", (), "nope")
probe("type int hit", int, "from_bytes")
probe("type int miss", int, "nope")
probe("type type miss", type, "nope")
probe("object miss", object(), "nope")
probe("function hit", show, "__name__")
probe("function miss", show, "nope")
show("function attr set", lambda: (setattr(show, "tag", 7), getattr(show, "tag", D))[1])
probe("builtin function miss", len, "nope")
probe("dunder miss", p, "__nope__")
probe("dunder hit", p, "__dict__")
probe("dunder class", p, "__class__")
probe("slots dict", s, "__dict__")

m = types.ModuleType("m562")
m.present = "here"


def mod_getattr(name):
    if name == "lazy":
        return "lazy value"
    if name == "fail":
        raise ImportError("import failed in __getattr__")
    raise AttributeError(f"module 'm562' has no attribute {name!r}")


m.__getattr__ = mod_getattr
probe("module hit", m, "present")
probe("module __getattr__ hit", m, "lazy")
probe("module __getattr__ miss", m, "nope")
probe("module __getattr__ ImportError", m, "fail")
plain_mod = types.ModuleType("plainmod")
probe("module plain miss", plain_mod, "nope")
probe("module sys hit", sys, "version_info")
probe("module sys miss", sys, "nope")


class SubModule(types.ModuleType):
    def __getattr__(self, name):
        if name == "subhit":
            return "submodule __getattr__"
        raise AttributeError(name)


sm = SubModule("sm")
probe("module subclass __getattr__", sm, "subhit")
probe("module subclass miss", sm, "nope")

ex = ValueError("v")
probe("exception hit", ex, "args")
probe("exception miss", ex, "nope")

# (a default that is itself falsy or None is returned, not confused with a miss)
show("default 0", lambda: getattr(p, "nope", 0))
show("default False", lambda: getattr(p, "nope", False))
show("default empty", lambda: getattr(p, "nope", ""))

# (hasattr inside an except block keeps the handled exception)
try:
    raise KeyError("outer")
except KeyError:
    hasattr(p, "nope")
    getattr(p, "nope", None)
    print("exc_info kept", repr(sys.exc_info()[1]))

# (match on a class pattern probes attributes the same way)
match p:
    case Plain(nope=1):
        print("match nope matched")
    case Plain(x=2):
        print("match x matched")


class MA:
    __match_args__ = ("a",)

    def __init__(self):
        self.a = "A"


match MA():
    case MA(v):
        print("match_args", v)

try:
    match p:
        case Plain(v):
            print("no match_args matched", v)
except TypeError as e:
    print("no match_args", type(e).__name__, e)

import numpy as np

arr = np.arange(3)
probe("ndarray hit", arr, "shape")
probe("ndarray miss", arr, "nope")
probe("ndarray T", arr, "T")
probe("numpy module hit", np, "float64")
probe("numpy module miss", np, "definitely_not_there")
probe("numpy scalar miss", np.float64(1.0), "nope")
