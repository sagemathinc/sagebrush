# abc, isinstance and issubclass as CPython 3.14's (an audit's findings): an abstract class not instantiated;
# abstract classmethods, properties and staticmethods counted; abstractness seen during class creation; the C _abc's
# registry, caches and real-MRO check; a plain class's __subclasshook__ never asked; only tuples (and unions) as
# classinfo; NotImplemented with no truth value; buffers, arrays and async generators registered; GenericAlias
# keeping its args tuple; the Sequence/Mapping marks for match statements; class-like objects by __bases__; check
# hooks bound as special methods and asked before the subject is checked.  Values and exception types compared with
# CPython line for line by abc-isinstance.test.ts
import sys


# the builtins match a sequence or mapping pattern by their own marks, nothing imported (run first, before any match)
def builtin_patterns():
    out = []
    for x in ([], (), ""):
        match x:
            case [*_]:
                out.append(True)
            case _:
                out.append(False)
    match {}:
        case {}:
            out.append(True)
        case _:
            out.append(False)
    return out


_saved = sys.modules.get("collections.abc", sys)
sys.modules["collections.abc"] = None
try:
    print("builtin patterns with collections.abc unimportable |", builtin_patterns())
except BaseException as e:
    print("builtin patterns with collections.abc unimportable | !!", type(e).__name__)
if _saved is sys:
    del sys.modules["collections.abc"]
else:
    sys.modules["collections.abc"] = _saved

import abc
import inspect
import collections.abc as cabc
import types
from array import array


def show(label, f):
    try:
        r = f()
        r = f"{type(r).__name__} {r!r}"
    except BaseException as e:
        r = "!! " + type(e).__name__
    print(f"{label} | {r}")


# an abstract class is not instantiated
class A(abc.ABC):
    @abc.abstractmethod
    def f(self):
        pass


class A2(abc.ABC):
    @abc.abstractmethod
    def f(self):
        pass

    @abc.abstractmethod
    def g(self):
        pass


class Concrete(A):
    def f(self):
        return 1


class StillAbstract(A):
    pass


for c in (A, A2, Concrete, StillAbstract):
    show(f"{c.__name__}()", lambda: type(c()).__name__)
    show(f"{c.__name__}.__abstractmethods__", lambda: sorted(c.__abstractmethods__))
show("object.__new__(A)", lambda: object.__new__(A))


class NoInit(abc.ABC):
    @abc.abstractmethod
    def f(self):
        pass

    def __init__(self, x):
        self.x = x


show("NoInit(1)", lambda: NoInit(1))


class PlainAbs:
    pass


PlainAbs.__abstractmethods__ = frozenset({"x"})
show("a plain class with __abstractmethods__ set", lambda: PlainAbs())
PlainAbs.__abstractmethods__ = frozenset()
show("then emptied", lambda: type(PlainAbs()).__name__)
PlainAbs.__abstractmethods__ = frozenset({"y"})
del PlainAbs.__abstractmethods__
show("then deleted", lambda: type(PlainAbs()).__name__)
show("type.__abstractmethods__", lambda: type.__abstractmethods__)
show("int.__abstractmethods__", lambda: int.__abstractmethods__)
show("Concrete.__abstractmethods__ own", lambda: "__abstractmethods__" in Concrete.__dict__)


class Sub(Concrete):
    pass


show("a plain subclass's __abstractmethods__ (ABCMeta sets it)", lambda: Sub.__abstractmethods__)


class PlainChild(PlainAbs):
    pass


show("a plain class's subclass __abstractmethods__", lambda: PlainChild.__abstractmethods__)


# abstract descriptors counted
def af(self):
    pass


af = abc.abstractmethod(af)


class D(abc.ABC):
    c = classmethod(af)
    p = property(af)
    s = staticmethod(af)
    q = property(lambda self: 1, abc.abstractmethod(lambda self, v: None))


show("D.__abstractmethods__", lambda: sorted(D.__abstractmethods__))
show("classmethod(af).__isabstractmethod__", lambda: classmethod(af).__isabstractmethod__)
show("staticmethod(len).__isabstractmethod__", lambda: staticmethod(len).__isabstractmethod__)
show("property().__isabstractmethod__", lambda: property().__isabstractmethod__)
show("D()", lambda: D())

# abstractness seen during class creation
seen = []


class Base(abc.ABC):
    def __init_subclass__(cls, **kw):
        super().__init_subclass__(**kw)
        seen.append((cls.__name__, inspect.isabstract(cls)))


class Child(Base):
    @abc.abstractmethod
    def m(self):
        pass


class Child2(Child):
    def m(self):
        pass


show("isabstract in __init_subclass__", lambda: seen)
show("isabstract after", lambda: (inspect.isabstract(Child), inspect.isabstract(Child2), inspect.isabstract(Base), inspect.isabstract(int), inspect.isabstract(1)))


# the registry and caches as C _abc's
class R(abc.ABC):
    pass


class B:
    pass


class BChild(B):
    pass


R.register(B)
show("issubclass(B, R)", lambda: issubclass(B, R))
show("issubclass(BChild, R)", lambda: issubclass(BChild, R))
R._abc_registry_clear()
show("after clearing the registry: B", lambda: issubclass(B, R))
show("after clearing the registry: BChild (cached)", lambda: issubclass(BChild, R))
R._abc_caches_clear()
show("after clearing the caches: BChild", lambda: issubclass(BChild, R))
show("register a non-class", lambda: R.register(1))
show("register a cycle", lambda: R.register(abc.ABC))
show("register returns the class", lambda: R.register(B) is B)


# the nominal check reads the real MRO
class HideMro(abc.ABCMeta):
    @property
    def __mro__(cls):
        return ()


class HA(metaclass=HideMro):
    pass


class HB(HA):
    pass


show("issubclass(HB, HA) with a hidden __mro__", lambda: issubclass(HB, HA))
show("isinstance(HB(), HA)", lambda: isinstance(HB(), HA))


# a plain class's __subclasshook__ is never asked
class Hook:
    @classmethod
    def __subclasshook__(cls, C):
        return True


show("isinstance(1, Hook)", lambda: isinstance(1, Hook))
show("issubclass(int, Hook)", lambda: issubclass(int, Hook))


class AbcHook(abc.ABC):
    @classmethod
    def __subclasshook__(cls, C):
        return True


show("isinstance(1, AbcHook)", lambda: isinstance(1, AbcHook))


class BadHook(abc.ABC):
    @classmethod
    def __subclasshook__(cls, C):
        return 1


show("a hook returning 1", lambda: issubclass(int, BadHook))

# classinfo: tuples and unions only
for spec in ([int], (int,), (str, (int,)), int | str, (), [], {int}, (1,), 1, ((int,),)):
    show(f"isinstance(1, {spec!r})", lambda: isinstance(1, spec))
    show(f"issubclass(int, {spec!r})", lambda: issubclass(int, spec))


# NotImplemented has no truth value
class NIMeta(type):
    def __instancecheck__(cls, x):
        return NotImplemented

    def __subclasscheck__(cls, x):
        return NotImplemented


class NIC(metaclass=NIMeta):
    pass


show("isinstance(1, NIC)", lambda: isinstance(1, NIC))
show("issubclass(int, NIC)", lambda: issubclass(int, NIC))
show("bool(NotImplemented)", lambda: bool(NotImplemented))
show("not NotImplemented", lambda: not NotImplemented)
show("NotImplemented if", lambda: 1 if NotImplemented else 2)

# buffers, arrays, async generators
for x in (b"", bytearray(), memoryview(b""), array("i"), "", [], 1):
    show(f"isinstance({type(x).__name__}, Buffer)", lambda: isinstance(x, cabc.Buffer))
show("isinstance(array('i'), MutableSequence)", lambda: isinstance(array("i"), cabc.MutableSequence))
show("issubclass(array, Sequence)", lambda: issubclass(array, cabc.Sequence))
show("issubclass(AsyncGeneratorType, AsyncGenerator)", lambda: issubclass(types.AsyncGeneratorType, cabc.AsyncGenerator))
show("issubclass(AsyncGeneratorType, AsyncIterator)", lambda: issubclass(types.AsyncGeneratorType, cabc.AsyncIterator))

# GenericAlias keeps its args tuple
args = (int,)
show("GenericAlias(list, args).__args__ is args", lambda: types.GenericAlias(list, args).__args__ is args)
show("GenericAlias(list, int).__args__", lambda: types.GenericAlias(list, int).__args__)
show("list[int].__args__", lambda: list[int].__args__)


class TS(tuple):
    pass


ts = TS((int, str))
show("GenericAlias(dict, a tuple subclass).__args__", lambda: (types.GenericAlias(dict, ts).__args__ is ts, type(types.GenericAlias(dict, ts).__args__).__name__))


# the Sequence and Mapping marks stay when the registry is cleared
class S:
    def __len__(self):
        return 0

    def __getitem__(self, i):
        raise IndexError


class M:
    pass


def matches(x):
    match x:
        case [*_]:
            return "sequence"
        case {}:
            return "mapping"
        case _:
            return "neither"


show("S before", lambda: (issubclass(S, cabc.Sequence), matches(S())))
cabc.Sequence.register(S)
show("S registered", lambda: (issubclass(S, cabc.Sequence), matches(S())))
cabc.Sequence._abc_registry_clear()
cabc.Sequence._abc_caches_clear()
show("S after clearing", lambda: (issubclass(S, cabc.Sequence), matches(S())))


class SChild(S):
    pass


show("a subclass made after", lambda: matches(SChild()))
cabc.Mapping.register(M)
show("M registered", lambda: matches(M()))


class MySeq(cabc.Sequence):
    def __len__(self):
        return 0

    def __getitem__(self, i):
        raise IndexError


show("a Sequence subclass", lambda: (matches(MySeq()), "__abc_tpflags__" in cabc.Sequence.__dict__))
show("str, bytes, dict, deque", lambda: [matches(x) for x in ("ab", b"ab", {}, __import__("collections").deque())])


# class-like objects by __bases__; check hooks asked first
class Proxy:
    __bases__ = (int,)


class ProxyNoBases:
    pass


show("issubclass(Proxy(), int)", lambda: issubclass(Proxy(), int))
show("issubclass(ProxyNoBases(), int)", lambda: issubclass(ProxyNoBases(), int))


class Unavailable:
    @property
    def __class__(self):
        raise AttributeError("unavailable")


show("isinstance with __class__ raising AttributeError", lambda: isinstance(Unavailable(), int))
# (the ABC case, isinstance(Unavailable(), R), changed within 3.14 (gh-153772): it is pinned to 3.14.10 in
# abc_isinstance_pinned_cases.py rather than compared with whichever 3.14 is here)


class StaticMeta(type):
    __instancecheck__ = staticmethod(lambda x: True)
    __subclasscheck__ = staticmethod(lambda x: x == 1)


class SC(metaclass=StaticMeta):
    pass


show("isinstance(1, SC) with a static hook", lambda: isinstance(1, SC))
show("issubclass(1, SC) with a static hook", lambda: issubclass(1, SC))
show("issubclass(1, int)", lambda: issubclass(1, int))
show("issubclass(int, 1)", lambda: issubclass(int, 1))
show("isinstance(1, 1)", lambda: isinstance(1, 1))


# abstract names read from the class's __dict__ after __init_subclass__
class AddsAbstract(abc.ABC):
    def __init_subclass__(cls, **kw):
        super().__init_subclass__(**kw)
        cls.f = abc.abstractmethod(lambda self: None)


class GetsAbstract(AddsAbstract):
    pass


show("abstract added by __init_subclass__", lambda: sorted(GetsAbstract.__abstractmethods__))
show("abstract added by __init_subclass__, constructed", lambda: type(GetsAbstract()).__name__)


class ReplacesAbstract(abc.ABC):
    def __init_subclass__(cls, **kw):
        super().__init_subclass__(**kw)
        cls.f = lambda self: 1


class GetsConcrete(ReplacesAbstract):
    @abc.abstractmethod
    def f(self):
        pass


show("abstract replaced by __init_subclass__", lambda: sorted(GetsConcrete.__abstractmethods__))
show("abstract replaced by __init_subclass__, constructed", lambda: type(GetsConcrete()).__name__)


# a builtin base's allocator doesn't refuse an abstract class (only object.__new__ does)
class ListABC(list, abc.ABC):
    @abc.abstractmethod
    def foo(self):
        pass


class DictABC(dict, abc.ABC):
    @abc.abstractmethod
    def foo(self):
        pass


show("ListABC()", lambda: ListABC())
show("ListABC([1])", lambda: ListABC([1]))
show("DictABC(a=1)", lambda: DictABC(a=1))


# the abstract marker's own exceptions propagate
class RaisingMarker:
    def __bool__(self):
        return True

    def __iter__(self):
        raise ValueError("iterating marker")


class Marked:
    pass


Marked.__abstractmethods__ = RaisingMarker()
show("a marker whose iteration raises", lambda: Marked())
Marked.__abstractmethods__ = [1, 2]
show("a marker of ints", lambda: Marked())
Marked.__abstractmethods__ = [1, "a"]
show("a marker of mixed names", lambda: Marked())
Marked.__abstractmethods__ = ["b", "a"]
show("a marker of names", lambda: Marked())

# inspect.isabstract reads the truth the marker had when assigned
marker = [1]
Marked.__abstractmethods__ = marker
marker.clear()
show("isabstract after the marker emptied", lambda: (inspect.isabstract(Marked), inspect.isabstract(Marked)))
show("constructed after the marker emptied", lambda: Marked())
Marked.__abstractmethods__ = marker
show("isabstract after an empty marker", lambda: inspect.isabstract(Marked))


# the nominal check by identity, not a metaclass's __eq__
class EqMeta(abc.ABCMeta):
    def __eq__(self, other):
        return True

    __hash__ = type.__hash__


class EqABC(metaclass=EqMeta):
    pass


class Unrelated:
    pass


show("issubclass(Unrelated, EqABC)", lambda: issubclass(Unrelated, EqABC))
show("isinstance(Unrelated(), EqABC)", lambda: isinstance(Unrelated(), EqABC))
show("issubclass(EqABC, Buffer)", lambda: issubclass(EqABC, cabc.Buffer))


# register() takes a class by its real type, never its __class__
class AlwaysMeta(abc.ABCMeta):
    def __subclasscheck__(cls, sub):
        return True


class AlwaysABC(metaclass=AlwaysMeta):
    pass


class PosingAsClass:
    __class__ = type


show("register(an instance posing as a class)", lambda: AlwaysABC.register(PosingAsClass()))


# a collection mark switched by a later registration
class Switched:
    def __len__(self):
        return 0

    def __getitem__(self, i):
        raise IndexError


class SwitchedChild(Switched):
    pass


cabc.Mapping.register(Switched)
show("registered with Mapping", lambda: (matches(Switched()), matches(SwitchedChild())))
cabc.Sequence.register(Switched)
show("then with Sequence", lambda: (matches(Switched()), matches(SwitchedChild())))
cabc.Mapping.register(Switched)
show("then with Mapping again", lambda: (matches(Switched()), matches(SwitchedChild())))

# a builtin generic's tuple of arguments kept as given
show("list[a tuple subclass].__args__ is it", lambda: (list[ts].__args__ is ts, dict[ts].__args__ is ts))
show("list[a tuple].__args__ is it", lambda: list[args].__args__ is args)



# object.__new__'s order: extra arguments refused before the abstract names are read
class ConsumedMarker:
    def __bool__(self):
        return True

    def __iter__(self):
        raise ValueError("marker consumed")


class Consumed:
    pass


class ConsumedInit:
    def __init__(self, *a):
        pass


Consumed.__abstractmethods__ = ConsumedMarker()
ConsumedInit.__abstractmethods__ = ConsumedMarker()
show("an abstract class called with an argument", lambda: Consumed(1))
show("an abstract class called with a keyword", lambda: Consumed(a=1))
show("object.__new__ of an abstract class with an argument", lambda: object.__new__(Consumed, 1))
show("an abstract class with __init__ called with an argument", lambda: ConsumedInit(1))
show("object.__new__ of an abstract class with __init__", lambda: object.__new__(ConsumedInit, 1))


# the abstract names copied as list() copies them, the length asked
class LengthMarker:
    def __bool__(self):
        return True

    def __iter__(self):
        yield "f"

    def __len__(self):
        raise ValueError("marker length")


class Lengthed:
    pass


Lengthed.__abstractmethods__ = LengthMarker()
show("a marker whose __len__ raises", lambda: Lengthed())


# the ABC subclass check takes a class by its real type
class HookTrue(abc.ABC):
    @classmethod
    def __subclasshook__(cls, C):
        return True


show("issubclass(an instance posing as a class, an ABC)", lambda: issubclass(PosingAsClass(), HookTrue))


# a class's mark taken from its MRO when made
class ListBase(list):
    pass


class LeftList(ListBase):
    pass


class RightList(ListBase):
    pass


cabc.Mapping.register(RightList)


class DiamondList(LeftList, RightList):
    pass


show("a diamond of lists, one side a Mapping", lambda: (matches(RightList()), matches(DiamondList())))


class ListMeta(list, metaclass=abc.ABCMeta):
    pass


class RegisteredWithList:
    pass


ListMeta.register(RegisteredWithList)
show("registered with a list ABC", lambda: matches(RegisteredWithList()))


class SeqParent(cabc.Sequence):
    def __len__(self):
        return 0

    def __getitem__(self, i):
        raise IndexError


class InheritsSeq(SeqParent):
    pass


class InheritsSeqChild(InheritsSeq):
    pass


cabc.Mapping.register(InheritsSeqChild)


class OtherSeq(cabc.Sequence):
    pass


OtherSeq.register(InheritsSeq)
show("a sequence registered again, its child a Mapping", lambda: (matches(InheritsSeq()), matches(InheritsSeqChild())))


# __abc_tpflags__: an exact int, a C long, not both marks
def tpflags(flags):
    def make():
        class Flagged(metaclass=abc.ABCMeta):
            __abc_tpflags__ = flags

            def __len__(self):
                return 0

            def __getitem__(self, i):
                raise IndexError

        return (matches(Flagged()), "__abc_tpflags__" in Flagged.__dict__)

    return make


class AndMapping(int):
    def __and__(self, other):
        return 64


show("__abc_tpflags__ both marks", tpflags(32 | 64))
show("__abc_tpflags__ beyond a C long", tpflags((1 << 500) | 32))
show("__abc_tpflags__ 2**63", tpflags(1 << 63))
show("__abc_tpflags__ an int subclass", tpflags(AndMapping(0)))
show("__abc_tpflags__ True", tpflags(True))
show("__abc_tpflags__ -1", tpflags(-1))
show("__abc_tpflags__ 32", tpflags(32))
show("__abc_tpflags__ 64", tpflags(64))

# an ABC's checks through the original issubclass and isinstance, the builtins module's names rebound
import builtins


class HookTrueRebound(abc.ABC):
    @classmethod
    def __subclasshook__(cls, c):
        return True


class Candidate:
    pass


class RegisteredLater:
    pass


class RegisteredBase(abc.ABC):
    pass


_check, _inst, _type = issubclass, isinstance, type


def rebound(f):
    # (the builtins module's issubclass, isinstance and type rebound while f runs; the result shown after)
    def run():
        builtins.issubclass = builtins.isinstance = lambda *a: False
        builtins.type = lambda *a: int
        try:
            return f()
        finally:
            builtins.issubclass, builtins.isinstance, builtins.type = _check, _inst, _type

    return run


show("issubclass(Candidate, HookTrue), builtins rebound", rebound(lambda: _check(Candidate, HookTrueRebound)))
show("isinstance(Candidate(), HookTrue), builtins rebound", rebound(lambda: _inst(Candidate(), HookTrueRebound)))
show("register, builtins rebound", rebound(lambda: RegisteredBase.register(RegisteredLater) is RegisteredLater))
show("a registration, builtins rebound", rebound(lambda: (_check(RegisteredLater, RegisteredBase), _inst(RegisteredLater(), RegisteredBase))))
show("issubclass(a non-class, HookTrue), builtins rebound", rebound(lambda: _check(Candidate(), HookTrueRebound)))


# the builtin buffers are Buffers whatever becomes of the registry
class NotBuffer(bytes):
    __buffer__ = None


show("issubclass(NotBuffer, Buffer)", lambda: issubclass(NotBuffer, cabc.Buffer))
cabc.Buffer._abc_registry_clear()
cabc.Buffer._abc_caches_clear()
show("Buffers after the registry and caches cleared", lambda: [issubclass(t, cabc.Buffer) for t in (bytes, bytearray, memoryview, array, str, NotBuffer)])
