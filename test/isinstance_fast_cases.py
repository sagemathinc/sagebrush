"""isinstance()/issubclass() and obj.f(...) calls of a function in an
object's own dict (a module's above all), where the runtime takes a fast path:
isinstance skips x.__class__ when it cannot differ from type(x), a call site
keeps a module's functions.  Each line is printed by CPython 3.14 and by
Sagebrush alike (test/isinstance-fast.test.ts)."""
import abc
import collections.abc
import numbers
import sys
import types


def show(label, f):
    try:
        r = f()
        print(label, "->", repr(r) if type(r) in (bool, int, str, tuple, type(None)) else "<" + type(r).__name__ + ">")
    except Exception as e:
        print(label, "-> raises", type(e).__name__, str(e))


class A:
    pass


class B(A):
    pass


class C:
    pass


a, b, c = A(), B(), C()

print("== plain classes, hits and misses")
show("b in A", lambda: isinstance(b, A))
show("a in B", lambda: isinstance(a, B))
show("c in (A, B)", lambda: isinstance(c, (A, B)))
show("c in (A, (B, (C,)))", lambda: isinstance(c, (A, (B, (C,)))))
show("c in ()", lambda: isinstance(c, ()))
show("c in ((), ((),))", lambda: isinstance(c, ((), ((),))))
show("c in object", lambda: isinstance(c, object))
show("1 in (int, float, complex)", lambda: isinstance(1, (int, float, complex)))
show("1.5 in (int, float, complex)", lambda: isinstance(1.5, (int, float, complex)))
show("'s' in (int, float, complex)", lambda: isinstance("s", (int, float, complex)))
show("True in int", lambda: isinstance(True, int))
show("None in (int, A)", lambda: isinstance(None, (int, A)))
show("[] in (tuple, dict)", lambda: isinstance([], (tuple, dict)))
show("A in type", lambda: isinstance(A, type))
show("A in (int, A)", lambda: isinstance(A, (int, A)))
show("type in type", lambda: isinstance(type, type))


class Tup(tuple):
    pass


show("b in Tup((C, A))", lambda: isinstance(b, Tup((C, A))))
show("c in [C]", lambda: isinstance(c, [C]))
show("c in (A, [C])", lambda: isinstance(c, (A, [C])))
show("c in (C, [C])", lambda: isinstance(c, (C, [C])))
show("c in (A, 3)", lambda: isinstance(c, (A, 3)))
show("c in 3", lambda: isinstance(c, 3))
show("issubclass B (C, (A,))", lambda: issubclass(B, (C, (A,))))
show("issubclass B [A]", lambda: issubclass(B, [A]))
show("issubclass B ()", lambda: issubclass(B, ()))
show("issubclass 3 A", lambda: issubclass(3, A))

print("== union types")
show("1 in int | str", lambda: isinstance(1, int | str))
show("b'' in int | str", lambda: isinstance(b"", int | str))
show("None in A | None", lambda: isinstance(None, A | None))
show("b in (C, int | A)", lambda: isinstance(b, (C, int | A)))
show("b in (A | C) | int", lambda: isinstance(b, (A | C) | int))
show("b in C | int", lambda: isinstance(b, C | int))
show("b in (C, (int | str, A | None))", lambda: isinstance(b, (C, (int | str, A | None))))
show("1 in int | list[int]", lambda: isinstance(1, int | list[int]))
show("issubclass B C | A", lambda: issubclass(B, C | A))

print("== metaclass __instancecheck__ / __subclasscheck__")
calls = []


class Meta(type):
    def __instancecheck__(cls, x):
        calls.append(("inst", cls.__name__))
        return cls.__name__ == "Yes"

    def __subclasscheck__(cls, s):
        calls.append(("sub", cls.__name__))
        return cls.__name__ == "Yes"


class Yes(metaclass=Meta):
    pass


class No(metaclass=Meta):
    pass


show("c in Yes", lambda: isinstance(c, Yes))
show("c in No", lambda: isinstance(c, No))
show("No() in No (exact type first)", lambda: isinstance(No(), No))
show("c in (No, Yes, No)", lambda: isinstance(c, (No, Yes, No)))
show("c in (No, C, Yes)", lambda: isinstance(c, (No, C, Yes)))
show("issubclass C (No, Yes)", lambda: issubclass(C, (No, Yes)))
show("issubclass No No", lambda: issubclass(No, No))
print("calls", calls)
calls.clear()
# (the metaclass's method replaced after first use)
Meta.__instancecheck__ = lambda cls, x: True
show("c in No, the metaclass changed", lambda: isinstance(c, No))
del Meta.__instancecheck__
show("c in No, its __instancecheck__ deleted", lambda: isinstance(c, No))
show("Yes() in No", lambda: isinstance(Yes(), No))
print("calls", calls)

# (a tuple's elements each see type(x) as it is then: an earlier element's
# __instancecheck__ may set x.__class__)
class Moved:
    pass


class ToA(type):
    def __instancecheck__(cls, x):
        x.__class__ = A
        return False


class SetsA(metaclass=ToA):
    pass


class SetsAObj:
    def __instancecheck__(self, x):
        x.__class__ = A
        return False


def moved(spec):
    m = Moved()
    return isinstance(m, spec), type(m).__name__


show("Moved() in (SetsA, A)", lambda: moved((SetsA, A)))
show("Moved() in (SetsA, Moved)", lambda: moved((SetsA, Moved)))
show("Moved() in (SetsA, (A,))", lambda: moved((SetsA, (A,))))
show("Moved() in ((SetsA,), A)", lambda: moved(((SetsA,), A)))
show("Moved() in (SetsA, object)", lambda: moved((SetsA, object)))
show("Moved() in (SetsAObj(), A)", lambda: moved((SetsAObj(), A)))
show("Moved() in (SetsA | int, A)", lambda: moved((SetsA | int, A)))
show("Moved() in SetsA | A", lambda: moved(SetsA | A))
show("Moved() in SetsA | Moved", lambda: moved(SetsA | Moved))
show("Moved() in SetsA", lambda: moved(SetsA))

print("== ABCs")


class Abc(abc.ABC):
    pass


class Reg:
    pass


Abc.register(Reg)


class Sized:
    def __len__(self):
        return 0


show("Reg() in Abc", lambda: isinstance(Reg(), Abc))
show("c in Abc", lambda: isinstance(c, Abc))
show("Sized() in collections.abc.Sized", lambda: isinstance(Sized(), collections.abc.Sized))
show("c in collections.abc.Sized", lambda: isinstance(c, collections.abc.Sized))
show("[] in (collections.abc.Mapping, collections.abc.Sequence)", lambda: isinstance([], (collections.abc.Mapping, collections.abc.Sequence)))
show("1.5 in numbers.Real", lambda: isinstance(1.5, numbers.Real))
show("1j in numbers.Real", lambda: isinstance(1j, numbers.Real))
show("issubclass Reg Abc", lambda: issubclass(Reg, Abc))
Abc.register(C)
show("c in Abc after register", lambda: isinstance(c, Abc))

print("== typing objects (generic aliases)")
show("[] in list[int]", lambda: isinstance([], list[int]))
show("[] in (int, list[int])", lambda: isinstance([], (int, list[int])))
show("[] in (list, list[int])", lambda: isinstance([], (list, list[int])))
show("{} in dict[str, int]", lambda: isinstance({}, dict[str, int]))
show("issubclass list list[int]", lambda: issubclass(list, list[int]))
show("list[int] in types.GenericAlias", lambda: isinstance(list[int], types.GenericAlias))
show("int | str in types.UnionType", lambda: isinstance(int | str, types.UnionType))


class Proto(abc.ABC):
    @classmethod
    def __subclasshook__(cls, other):
        return True if hasattr(other, "__len__") else NotImplemented


show("Sized() in Proto", lambda: isinstance(Sized(), Proto))
show("c in Proto", lambda: isinstance(c, Proto))
show("c in (int, Proto, C)", lambda: isinstance(c, (int, Proto, C)))

print("== __class__ that differs from type(x)")
seen = []


class Liar:
    @property
    def __class__(self):
        seen.append("Liar")
        return A


show("Liar() in A", lambda: isinstance(Liar(), A))
show("Liar() in (C, int, A)", lambda: isinstance(Liar(), (C, int, A)))
show("Liar() in (C, int)", lambda: isinstance(Liar(), (C, int)))
show("Liar() in Liar", lambda: isinstance(Liar(), Liar))
show("Liar() in (Liar, C)", lambda: isinstance(Liar(), (Liar, C)))
print("__class__ reads", len(seen))


class SubLiar(Liar):
    pass


show("SubLiar() in A", lambda: isinstance(SubLiar(), A))


class NotAType:
    @property
    def __class__(self):
        return 42


show("NotAType() in A", lambda: isinstance(NotAType(), A))


class RaisesAttr:
    @property
    def __class__(self):
        raise AttributeError("no class")


class RaisesValue:
    @property
    def __class__(self):
        raise ValueError("bad class")


show("RaisesAttr() in A", lambda: isinstance(RaisesAttr(), A))
show("RaisesValue() in A", lambda: isinstance(RaisesValue(), A))
show("RaisesValue() in RaisesValue", lambda: isinstance(RaisesValue(), RaisesValue))
show("RaisesValue() in (C, RaisesValue)", lambda: isinstance(RaisesValue(), (C, RaisesValue)))


class GetAttribute:
    def __getattribute__(self, name):
        if name == "__class__":
            return B
        return object.__getattribute__(self, name)


show("GetAttribute() in A", lambda: isinstance(GetAttribute(), A))
show("GetAttribute() in C", lambda: isinstance(GetAttribute(), C))


class GetAttr:
    def __getattr__(self, name):
        return B


show("GetAttr() (only __getattr__) in A", lambda: isinstance(GetAttr(), A))
d = C()
d.__dict__["__class__"] = A
show("instance dict __class__ in A", lambda: isinstance(d, A))
show("type(instance dict one) is C", lambda: type(d) is C)


class MockLike:
    """as unittest.mock's NonCallableMock: __class__ a property giving the spec's class, else its own type"""

    def __init__(self, spec=None):
        self._spec_class = spec

    @property
    def __class__(self):
        if self._spec_class is None:
            return type(self)
        return self._spec_class

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        return MockLike()


m = MockLike(spec=A)
show("MockLike(spec=A) in A", lambda: isinstance(m, A))
show("MockLike(spec=A) in (C, A)", lambda: isinstance(m, (C, A)))
show("MockLike(spec=A) in C", lambda: isinstance(m, C))
show("MockLike(spec=A) in MockLike", lambda: isinstance(m, MockLike))
show("MockLike() in A", lambda: isinstance(MockLike(), A))
show("MockLike().child in MockLike", lambda: isinstance(m.child, MockLike))


class LiarMeta(type):
    @property
    def __class__(cls):
        return C


class WithLiarMeta(metaclass=LiarMeta):
    pass


show("WithLiarMeta in C", lambda: isinstance(WithLiarMeta, C))
show("WithLiarMeta in type", lambda: isinstance(WithLiarMeta, type))
show("super(B, b) in A", lambda: isinstance(super(B, b), A))
show("super(B, b) in super", lambda: isinstance(super(B, b), super))

print("== class-like objects: a tuple __bases__, not a type (the abstract protocol)")


class Target:
    pass


class Spec:
    __bases__ = (Target,)


class ClassLike:
    def __init__(self, *bases):
        self.__bases__ = bases


class ClassOf:
    def __init__(self, cls):
        self.cls = cls

    @property
    def __class__(self):
        return self.cls


class NoClassAttr:
    @property
    def __class__(self):
        raise AttributeError("no __class__")


class BadClassAttr:
    @property
    def __class__(self):
        raise ValueError("bad __class__")


class ListBases:
    __bases__ = [Target]


class NoBases:
    @property
    def __bases__(self):
        raise AttributeError("no __bases__")


class BadBases:
    @property
    def __bases__(self):
        raise ValueError("bad __bases__")


class AnyMeta(type):
    def __subclasscheck__(cls, c):
        return True


class AnyClass(metaclass=AnyMeta):
    pass


cl_base = ClassLike()
cl_mid = ClassLike(cl_base)
cl_leaf = ClassLike(cl_mid, ClassLike())
show("Target() in Spec()", lambda: isinstance(Target(), Spec()))
show("1 in Spec()", lambda: isinstance(1, Spec()))
show("issubclass Target Spec()", lambda: issubclass(Target, Spec()))
show("leaf obj in base", lambda: isinstance(ClassOf(cl_leaf), cl_base))
show("leaf obj in mid", lambda: isinstance(ClassOf(cl_leaf), cl_mid))
show("leaf obj in leaf", lambda: isinstance(ClassOf(cl_leaf), cl_leaf))
show("mid obj in leaf", lambda: isinstance(ClassOf(cl_mid), cl_leaf))
show("leaf obj in (A, base)", lambda: isinstance(ClassOf(cl_leaf), (A, cl_base)))
show("A obj in ClassLike(A)", lambda: isinstance(ClassOf(A), ClassLike(A)))
show("ClassLike(A) obj in A", lambda: isinstance(ClassOf(ClassLike(A)), A))
show("b in ClassLike(A)", lambda: isinstance(b, ClassLike(A)))
show("int obj in base", lambda: isinstance(ClassOf(3), cl_base))
show("NoClassAttr() in base", lambda: isinstance(NoClassAttr(), cl_base))
show("BadClassAttr() in base", lambda: isinstance(BadClassAttr(), cl_base))
show("1 in ListBases()", lambda: isinstance(1, ListBases()))
show("1 in NoBases()", lambda: isinstance(1, NoBases()))
show("1 in BadBases()", lambda: isinstance(1, BadBases()))
show("issubclass leaf base", lambda: issubclass(cl_leaf, cl_base))
show("issubclass leaf leaf", lambda: issubclass(cl_leaf, cl_leaf))
show("issubclass base leaf", lambda: issubclass(cl_base, cl_leaf))
show("issubclass leaf (C, base)", lambda: issubclass(cl_leaf, (C, cl_base)))
show("issubclass ClassLike(B) A", lambda: issubclass(ClassLike(B), A))
show("issubclass ClassLike(B) (C, A)", lambda: issubclass(ClassLike(B), (C, A)))
show("issubclass ClassLike(C) A", lambda: issubclass(ClassLike(C), A))
show("issubclass ClassLike() object", lambda: issubclass(ClassLike(), object))
show("issubclass ClassLike(B) C | A", lambda: issubclass(ClassLike(B), C | A))
show("issubclass ClassLike(B) Abc", lambda: issubclass(ClassLike(B), Abc))
show("issubclass ClassLike(1, base) base", lambda: issubclass(ClassLike(1, cl_base), cl_base))
show("issubclass ClassLike(ListBases()) Spec()", lambda: issubclass(ClassLike(ListBases()), Spec()))
show("issubclass ClassLike(BadBases()) Spec()", lambda: issubclass(ClassLike(BadBases()), Spec()))
show("issubclass 1 Spec()", lambda: issubclass(1, Spec()))
show("issubclass ListBases() A", lambda: issubclass(ListBases(), A))
show("issubclass NoBases() A", lambda: issubclass(NoBases(), A))
show("issubclass BadBases() A", lambda: issubclass(BadBases(), A))
show("issubclass A ListBases()", lambda: issubclass(A, ListBases()))
show("issubclass A BadBases()", lambda: issubclass(A, BadBases()))
show("issubclass 1 AnyClass", lambda: issubclass(1, AnyClass))
show("issubclass ClassLike() AnyClass", lambda: issubclass(ClassLike(), AnyClass))
show("A.__subclasscheck__(ClassLike(B))", lambda: A.__subclasscheck__(ClassLike(B)))
show("type.__subclasscheck__(A, ClassLike(C))", lambda: type.__subclasscheck__(A, ClassLike(C)))
show("A.__subclasscheck__(1)", lambda: A.__subclasscheck__(1))
show("A.__instancecheck__(ClassLike(B) obj)", lambda: A.__instancecheck__(ClassOf(ClassLike(B))))


class NoneCheckMeta(type):
    __subclasscheck__ = None


class NoneCheck(metaclass=NoneCheckMeta):
    pass


class StaticCheckMeta(type):
    __subclasscheck__ = staticmethod(lambda x: x == 42)


class StaticCheck(metaclass=StaticCheckMeta):
    pass


class ListBasesMeta(type):
    @property
    def __bases__(cls):
        return []


class WithListBasesMeta(metaclass=ListBasesMeta):
    pass


class StaticHooks:
    __bases__ = ()
    __instancecheck__ = staticmethod(lambda x: x == 42)
    __subclasscheck__ = staticmethod(lambda x: x == 42)


cl_goal = ClassLike()
cl_miss = ClassLike()
cl_deep = cl_goal
for i in range(16000):
    cl_deep = ClassLike(cl_deep, cl_miss)
show("issubclass 42 NoneCheck", lambda: issubclass(42, NoneCheck))
show("issubclass 42 StaticCheck", lambda: issubclass(42, StaticCheck))
show("issubclass 3 StaticCheck", lambda: issubclass(3, StaticCheck))
show("issubclass WithListBasesMeta base", lambda: issubclass(WithListBasesMeta, cl_base))
show("42 in StaticHooks()", lambda: isinstance(42, StaticHooks()))
show("issubclass 42 StaticHooks()", lambda: issubclass(42, StaticHooks()))
show("issubclass deep goal", lambda: issubclass(cl_deep, cl_goal))
show("deep obj in goal", lambda: isinstance(ClassOf(cl_deep), cl_goal))
show("issubclass deep ClassLike()", lambda: issubclass(cl_deep, ClassLike()))

print("== invalidation: __class__ assignment, a __class__ added after first use")
e = C()
show("e in A", lambda: isinstance(e, A))
e.__class__ = B
show("e in A after e.__class__ = B", lambda: isinstance(e, A))
show("e in C after e.__class__ = B", lambda: isinstance(e, C))


class Root:
    pass


class Later(Root):
    pass


class LaterSub(Later):
    pass


f, g = Later(), LaterSub()
for _ in range(3):
    show("Later() in A", lambda: isinstance(f, A))
    show("LaterSub() in (C, A)", lambda: isinstance(g, (C, A)))
# (a __getattribute__ giving another __class__, added after first use; a
# __class__ property can only come with the class body, so test/isinstance-fast.test.ts
# adds one to a class's dict from the runtime's side)
Later.__getattribute__ = lambda self, name: A if name == "__class__" else object.__getattribute__(self, name)
show("Later() in A, a __getattribute__ added", lambda: isinstance(f, A))
show("LaterSub() in A, a __getattribute__ added", lambda: isinstance(g, A))
show("LaterSub() in (C, A), a __getattribute__ added", lambda: isinstance(g, (C, A)))
del Later.__getattribute__
show("Later() in A, __getattribute__ deleted", lambda: isinstance(f, A))
show("LaterSub() in A, __getattribute__ deleted", lambda: isinstance(g, A))
Root.__getattribute__ = lambda self, name: B if name == "__class__" else object.__getattribute__(self, name)
show("LaterSub() in A, a __getattribute__ on the root", lambda: isinstance(g, A))
del Root.__getattribute__
show("LaterSub() in A, deleted again", lambda: isinstance(g, A))

print("== module functions called as mod.f(...)")


def one(x):
    return ("one", x)


def two(x):
    return ("two", x)


mod = types.ModuleType("mod")
mod.f = one
out = []
for i in range(6):
    out.append(mod.f(i))
    if i == 1:
        mod.f = two
    if i == 3:
        setattr(mod, "f", one)
print(out)
del mod.f
show("mod.f(1) deleted", lambda: mod.f(1))
mod.__dict__["f"] = two
show("mod.f(1) set through __dict__", lambda: mod.f(1))
mod.f = 3
show("mod.f(1) not callable", lambda: mod.f(1))
mod.f = A
show("mod.f() a class", lambda: type(mod.f()).__name__)


class Callable:
    def __call__(self, x):
        return ("callable", x)


mod.f = Callable()
show("mod.f(1) a callable instance", lambda: mod.f(1))
mod.f = lambda *a, **k: (a, sorted(k))
show("mod.f(1, 2, k=3)", lambda: mod.f(1, 2, k=3))
show("mod.f(*range(3))", lambda: mod.f(*range(3)))

print("== PEP 562 __getattr__")
lazy = types.ModuleType("lazy")
lazy.__getattr__ = lambda name: (lambda x: ("lazy", name, x))
lz = []
for i in range(3):
    lz.append(lazy.g(i))
    if i == 1:
        lazy.g = lambda x: ("now set", x)
print(lz)
del lazy.g
show("lazy.g(5) deleted, __getattr__ again", lambda: lazy.g(5))

print("== ModuleType subclasses")


class PropModule(types.ModuleType):
    @property
    def f(self):
        return lambda x: ("property", x)


pm = PropModule("pm")
pm.__dict__["f"] = one
show("pm.f(1) the property wins", lambda: pm.f(1))


class PlainModule(types.ModuleType):
    pass


sm = PlainModule("sm")
sm.f = one
# (CPython 3.14's specialized LOAD_ATTR_MODULE keeps the dict's function
# for a ModuleType subclass whose class gains a data descriptor, or a module
# whose __class__ becomes one with it, at a site it has seen before; its
# generic lookup, and so each separate site here, gives the descriptor's.
# test/isinstance-fast.test.ts runs these through one site.)
show("sm.f(0)", lambda: sm.f(0))
show("sm.f(1)", lambda: sm.f(1))
PlainModule.f = property(lambda self: lambda x: ("added property", x))
show("sm.f(2) a property added on the class", lambda: sm.f(2))
del PlainModule.f
show("sm.f(1) the property deleted", lambda: sm.f(1))
PlainModule.f = lambda self, x: ("class function", x)
show("sm.f(1) a class function, the instance's wins", lambda: sm.f(1))


class GaModule(types.ModuleType):
    def __getattribute__(self, name):
        if name == "f":
            return lambda x: ("__getattribute__", x)
        return super().__getattribute__(name)


gm = GaModule("gm")
gm.f = one
show("gm.f(1)", lambda: gm.f(1))

print("== a module's __class__ assigned")
cm = types.ModuleType("cm")
cm.f = one
show("cm.f(0)", lambda: cm.f(0))
cm.__class__ = PropModule
show("cm.f(1) as PropModule", lambda: cm.f(1))
cm.__class__ = types.ModuleType
show("cm.f(9) back to ModuleType", lambda: cm.f(9))
cm.__class__ = GaModule
show("cm.f(9) as GaModule", lambda: cm.f(9))

print("== an instance's own functions")


class Holder:
    def __init__(self, cb):
        self.cb = cb

    def cb2(self, x):
        return ("method", x)


h = Holder(one)
hh = []
for i in range(4):
    hh.append(h.cb(i))
    if i == 1:
        h.cb = two
print(hh)
h.cb2 = one
show("h.cb2(1) the instance's function, not the method", lambda: h.cb2(1))
del h.cb2
show("h.cb2(1) the method again", lambda: h.cb2(1))
Holder.cb = property(lambda self: lambda x: ("Holder property", x))
show("h.cb(1) a property added on the class", lambda: h.cb(1))

print("== an instance's own function over a non-data descriptor that becomes a data descriptor")


def make_nondata():
    class D:
        def __get__(self, obj, owner):
            return lambda: "descriptor"

    class C:
        f = D()

    c = C()
    c.f = lambda: "own"
    return D, C, c


def call_f(obj):
    return obj.f()


D, C, c = make_nondata()
show("c.f() own over a non-data descriptor", lambda: tuple(call_f(c) for i in range(3)))
D.__set__ = lambda self, obj, value: None
show("c.f() after D gains __set__", lambda: tuple(call_f(c) for i in range(3)))
D, C, c = make_nondata()
show("c.f() own again (new D)", lambda: tuple(call_f(c) for i in range(3)))
D.__delete__ = lambda self, obj: None
show("c.f() after D gains __delete__", lambda: tuple(call_f(c) for i in range(3)))
D, C, c = make_nondata()


class DataD:
    def __get__(self, obj, owner):
        return lambda: "data descriptor"

    def __set__(self, obj, value):
        pass


show("c.f() own again (another new D)", lambda: tuple(call_f(c) for i in range(3)))
C.__dict__["f"].__class__ = DataD
show("c.f() after the descriptor's __class__ becomes a data descriptor's", lambda: tuple(call_f(c) for i in range(3)))


class WithMethod:
    def f(self):
        return "method"


w = WithMethod()
w.f = lambda: "own over a method"
show("w.f() own over a plain function", lambda: tuple(call_f(w) for i in range(3)))
del w.f
show("w.f() the method again", lambda: tuple(call_f(w) for i in range(3)))


def loop(m, n):
    s = 0
    for i in range(n):
        s += m.sqrt(i)
    return s


import math

show("loop(math)", lambda: int(loop(math, 100)))
fake = types.ModuleType("fake")
fake.sqrt = lambda x: 1
show("loop(fake)", lambda: loop(fake, 100))
show("loop(math) again", lambda: int(loop(math, 100)))
sys.stdout.flush()
