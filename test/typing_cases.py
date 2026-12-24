# typing (CPython 3.14.10's, its PEP 695 lines rewritten), _typing, the union, and annotationlib's ForwardRef, as CPython
# 3.14.10 prints them (test/typing.test.ts; the .out is CPython's, python3 -I).
import typing, sys, collections.abc, dataclasses
from typing import (Any, Optional, Union, List, Dict, Tuple, Set, FrozenSet, Callable, Iterable, Iterator, Sequence,
    Mapping, MutableMapping, TypeVar, Generic, Protocol, runtime_checkable, NamedTuple, TypedDict, Literal, Final,
    ClassVar, Annotated, NewType, cast, overload, get_overloads, get_type_hints, get_origin, get_args, NoReturn, Never,
    Self, ParamSpec, Concatenate, TypeVarTuple, Unpack, Required, NotRequired, TypeGuard, TypeIs, LiteralString,
    AnyStr, SupportsInt, SupportsAbs, IO, TextIO, Type, DefaultDict, Counter, Deque, OrderedDict, ChainMap, Awaitable,
    final, no_type_check, assert_never, assert_type, TYPE_CHECKING, ForwardRef, is_typeddict, Text)

print(List[int], Dict[str, List[int]], Tuple[int, ...], Tuple[()], Set[str], FrozenSet[int], Type[int])
print(Optional[int], Union[int, str], Union[int, None, str], Union[int, int], Union[int], int | None)
print(Optional[int] == Union[int, None], Union[int, str] == Union[str, int], hash(Union[int, str]) == hash(Union[str, int]))
print(Callable[[int, str], bool], Callable[..., int], Iterable[int], Mapping[str, int], Sequence)
print(get_origin(List[int]), get_args(Dict[str, int]), get_origin(Optional[int]) is Union, get_args(Optional[int]))
print(get_origin(Callable[[int], str]), get_args(Callable[[int], str]), get_origin(int), get_args(int))
print(get_origin(Annotated[int, "m"]), get_args(Annotated[int, "m", 3]), get_origin(Literal[1, "a"]), get_args(Literal[1, "a"]))
print(list[int] == List[int], List[int] == List[int], List[int] is List[int], isinstance([], List), issubclass(list, Iterable))
print(Any, Literal[1, 2], Literal[True] == Literal[1], Final[int], ClassVar[int], Annotated[int, "x"], NoReturn, Never, Self)
try:
    isinstance([], List[int])
except TypeError as e:
    print("TypeError", e)
try:
    Union[int]()
except TypeError as e:
    print("TypeError", type(e).__name__)

T = TypeVar("T")
N = TypeVar("N", int, float)
B = TypeVar("B", bound=collections.abc.Sized)
C = TypeVar("C", covariant=True)
print(T, N, B, C, N.__constraints__, B.__bound__, C.__covariant__, T.__name__, T.has_default())
D = TypeVar("D", default=int)
print(D, D.__default__, D.has_default())
try:
    TypeVar("X", int)
except TypeError as e:
    print("TypeError", e)

class Stack(Generic[T]):
    def __init__(self) -> None:
        self.items: list[T] = []
    def push(self, item: T) -> None:
        self.items.append(item)
    def pop(self) -> T:
        return self.items.pop()
s = Stack[int]()
s.push(3)
print(Stack[int], Stack.__parameters__, s.pop(), Stack[int]().__class__, Stack.__orig_bases__, Stack[str].__origin__ is Stack)
class Pair(Generic[T, N]):
    pass
print(Pair[str, int], Pair[str, int].__args__, Pair.__mro__[1:])
try:
    Pair[int]
except TypeError as e:
    print("TypeError", e)
class IntStack(Stack[int]):
    pass
print(IntStack.__orig_bases__, IntStack.__parameters__, IntStack.__mro__)
class MyDict(dict[str, T], Generic[T]):
    pass
print(MyDict[int], MyDict.__parameters__)

@runtime_checkable
class Closeable(Protocol):
    def close(self) -> None: ...
class F:
    def close(self): pass
print(isinstance(F(), Closeable), isinstance(3, Closeable), isinstance(3, SupportsInt), isinstance("x", SupportsInt), isinstance(-2, SupportsAbs))
class P(Protocol):
    x: int
try:
    isinstance(F(), P)
except TypeError as e:
    print("TypeError", e)
try:
    Closeable()
except TypeError as e:
    print("TypeError", e)

class Point(NamedTuple):
    x: int
    y: int = 0
    def norm(self) -> int:
        return self.x + self.y
p = Point(1)
print(p, p.norm(), Point._fields, Point._field_defaults, Point.__annotations__, p._replace(y=5), p._asdict(), isinstance(p, tuple))
Emp = NamedTuple("Emp", [("name", str), ("id", int)])
print(Emp("a", 1), Emp.__annotations__)

class Movie(TypedDict):
    title: str
    year: int
class Movie2(Movie, total=False):
    rating: float
m: Movie = {"title": "x", "year": 1}
print(m, sorted(Movie.__required_keys__), sorted(Movie2.__required_keys__), sorted(Movie2.__optional_keys__), Movie2.__total__, is_typeddict(Movie), is_typeddict(dict))
class Opt(TypedDict):
    a: Required[int]
    b: NotRequired[str]
print(sorted(Opt.__required_keys__), sorted(Opt.__optional_keys__), get_type_hints(Opt))
Alt = TypedDict("Alt", {"k": int, "v": str})
print(Alt(k=1, v="a"), Alt.__annotations__)
try:
    isinstance({}, Movie)
except TypeError as e:
    print("TypeError", e)

UserId = NewType("UserId", int)
print(UserId(5), UserId, UserId.__supertype__, type(UserId(5)), UserId.__name__)

@overload
def f(x: int) -> int: ...
@overload
def f(x: str) -> str: ...
def f(x):
    return x
print(f(3), len(get_overloads(f)))
try:
    @overload
    def g(x: int) -> int: ...
    g(1)
except NotImplementedError as e:
    print("NotImplementedError", e)

class Node:
    def __init__(self, nxt: "Optional[Node]" = None, val: int = 0) -> None:
        self.nxt = nxt
    def link(self, other: "Node") -> "Node":
        return self
print(get_type_hints(Node.__init__), get_type_hints(Node.link))
def h(a: Annotated[int, "meta"], b: "List[str]") -> None: pass
print(get_type_hints(h), get_type_hints(h, include_extras=True))
print(cast(int, "3"), cast("str", 3), ForwardRef("int"), TYPE_CHECKING)

P_ = ParamSpec("P_")
def deco(fn: Callable[P_, T]) -> Callable[P_, T]:
    return fn
print(P_, P_.args, P_.kwargs, Callable[P_, int], Callable[Concatenate[int, P_], int])
Ts = TypeVarTuple("Ts")
class Arr(Generic[Unpack[Ts]]):
    pass
print(Ts, Arr[int, str], tuple[int, *Ts], Unpack[Ts])

def guard(x: object) -> TypeGuard[int]:
    return isinstance(x, int)
def tis(x: object) -> TypeIs[int]:
    return isinstance(x, int)
print(get_type_hints(guard), get_type_hints(tis), LiteralString, AnyStr, AnyStr.__constraints__)

@final
class Leaf:
    @final
    def m(self): pass
print(Leaf.__final__, Leaf.m.__final__)
@no_type_check
def nt(a: "undefined thing") -> 1: return a
print(nt.__no_type_check__, get_type_hints(nt))
def never(x: Never) -> NoReturn:
    assert_never(x)
try:
    never(3)
except AssertionError as e:
    print("AssertionError", e)
print(assert_type(3, int))

@dataclasses.dataclass
class Cfg:
    count: ClassVar[int] = 0
    name: str = "n"
    hidden: typing.ClassVar[str] = "h"
    later: "ClassVar[int]" = 5
    rest: list[int] = dataclasses.field(default_factory=list)
print([fl.name for fl in dataclasses.fields(Cfg)], Cfg.count, Cfg())

print(DefaultDict[str, int], Counter[str], Deque[int], OrderedDict[str, int], ChainMap[str, int], Awaitable[int], IO[str], TextIO, Text)
print(typing.Iterator[int], typing.Generator[int, None, None], typing.AsyncIterator[int], typing.Pattern, typing.Match[str])
print(sorted(n for n in typing.__all__ if n[0].isupper())[:12], len(typing.__all__) > 100)

class Shape:
    def set(self, w: int) -> Self:
        return self
print(get_type_hints(Shape.set))

# ---- a generic NamedTuple (its metaclass assigns __bases__)
class GP(NamedTuple, Generic[T]):
    item: T
print(GP(3), GP[int], GP.__bases__, GP.__mro__)

# ---- annotationlib's ForwardRef (CPython's)
import annotationlib
fr = annotationlib.ForwardRef("Undefined")
print(fr.evaluate(format=annotationlib.Format.FORWARDREF) is fr, annotationlib.ForwardRef("List[Undefined]").evaluate(format=annotationlib.Format.FORWARDREF))
print(annotationlib.ForwardRef("List[int]").evaluate(globals={"List": List}), annotationlib.ForwardRef("x", module="m", is_class=True))
try:
    fr.evaluate()
except NameError as e:
    print("NameError", e)
print(annotationlib.ForwardRef("int") == annotationlib.ForwardRef("int"), annotationlib.ForwardRef("int") | None)

# ---- substituting type variables: GenericAlias's and the union's __getitem__ (_typing._subs_parameters)
import collections.abc
S = TypeVar("S"); P = ParamSpec("P"); Ts = TypeVarTuple("Ts")
print(list[T][int], dict[str, T][int], dict[T, list[S]][str, int], tuple[T, ...][int], tuple[T, S][int, str])
print((T | None)[int], (T | S)[int, int], (T | list[S])[str, int], Optional[T][int], Union[T, int][str])
print(List[T][int], Dict[T, S][str, int], Callable[[T], S][int, str], Callable[P, T][[int, str], bool])
print(collections.abc.Callable[[T], S][int, str], collections.abc.Callable[P, T][[int], str], collections.abc.Callable[P, T][..., str])
print(tuple[*Ts][int, str], tuple[int, *Ts][()], tuple[T, *Ts][int, str, bytes], list[T][list[S]][int])
class Box(Generic[T]): pass
print(Box[T][int], list[Box[T]][str], dict[T, Box[S]][int, str])
for bad in ["list[int][str]", "list[T][int, str]", "dict[T, S][int]", "(int | str)[int]", "(T | None)[int, str]"]:
    try:
        print(eval(bad))
    except TypeError as e:
        print(bad, "->", e)
a = list[T][int]
print(type(a), a.__origin__, a.__args__, a.__parameters__, list[T].__parameters__, (T | S).__parameters__)

# ---- substitution: a list among an alias's args, *tuple[int, ...] as an item, a starred alias; and
# annotationlib.get_annotate_from_class_namespace's __annotate_func__ (a namespace made by hand)
import types
a = tuple[[T], T][int]
print(a, a.__args__, type(a.__args__[0]).__name__, tuple[(T, S), T][int, str].__args__)
print(tuple[*Ts][*tuple[int, ...]], tuple[*Ts][*tuple[int, str]], tuple[T, *Ts][int, *tuple[str, ...]])
st = (*tuple[T],)[0]
print(st, st[int], st[int].__unpacked__, getattr(st[int], "__typing_unpacked_tuple_args__", None))
f = lambda format: {"a": int}
print(annotationlib.get_annotate_from_class_namespace({"__annotate_func__": f}) is f, annotationlib.get_annotate_from_class_namespace({"__annotate__": f, "__annotate_func__": None}) is f, annotationlib.get_annotate_from_class_namespace({}))
def body(ns):
    ns["__annotate_func__"] = lambda format: {"k": int, "v": str}
TD = types.new_class("TD", (TypedDict,), {}, body)
print(TD.__annotations__, sorted(TD.__required_keys__))

# ---- review round 1: data protocols' isinstance, the union pickled, __type_params__ None, ParamSpec's bound,
# a tuple subclass's items, evaluators' formats, __module__ where the caller has none
import typing, pickle, types, inspect
from typing import Protocol, runtime_checkable, ParamSpec, TypeVar, TypeVarTuple, TypeAliasType
@runtime_checkable
class P(Protocol):
    x: int
class C:
    x = 1
print(isinstance(C(), P), isinstance(C(), P | int), isinstance(3, P))
try:
    issubclass(C, P)
except TypeError as e:
    print("TypeError", e)
print(pickle.loads(pickle.dumps(types.UnionType)) is types.UnionType)
print(type("C", (), {"__type_params__": None}).__type_params__)
print(repr(ParamSpec("P").__bound__), repr(ParamSpec("Q", bound="X").__bound__), repr(ParamSpec("Z", bound=5).__bound__))
T = TypeVar("T")
S = type("S", (tuple,), {"__iter__": lambda self: iter((str,))})
print(list[T][S((int,))], TypeAliasType("A", int, type_params=S((T,))).__parameters__)
f = TypeVar("T2", default=int).evaluate_default
class I:
    def __index__(self): return 4
print(f(I()), f(1), f(-1))
for bad in [2**80, 2**31, -2**31 - 1, "x", 1.5]:
    try:
        print(f(bad))
    except Exception as e:
        print(type(e).__name__, e)
ns = {}
exec("from typing import TypeVar, ParamSpec, TypeVarTuple\nT = TypeVar('T')\nP = ParamSpec('P')\nV = TypeVarTuple('V')", ns)
print([ns[k].__module__ for k in ("T", "P", "V")], TypeVar("Q").__module__)

# ---- the union: its hash as its members' frozenset's, each member hashed once, its errors, dir()
import typing
from typing import Union, Annotated
print(hash(int | str) == hash(frozenset((int, str))), (int | str) == (str | int), hash(int | str) == hash(str | int))
calls = [0]
class M(type):
    def __eq__(cls, other):
        return isinstance(other, M)
    def __hash__(cls):
        calls[0] += 1
        return cls.h
class N(type):
    def __hash__(cls):
        calls[0] += 1
        return cls.h
cls_ = []
for i in range(64):
    c = N("C%d" % i, (), {}); c.h = 1000 + i; cls_.append(c)
calls[0] = 0
u = Union[tuple(cls_)]
print(len(u.__args__), calls[0])
try:
    hash(Annotated[int, []] | str)
except TypeError as e:
    print("TypeError", e)
try:
    class C(Union): pass
except TypeError as e:
    print("TypeError", e)
print("__module__" in dir(int | str), (int | str).__module__, "__name__" in dir(int | str))
print(int | None | str, Union[int, Union[str, None]], typing.Optional[int] == (int | None))

# ---- FORWARDREF: a name not found joins with | into one reference, as CPython's stringifier
from annotationlib import ForwardRef, Format
import annotationlib
class Foo: pass
g = {'Foo': Foo}
for t in ['Unknown | int', 'int | Unknown', 'Unknown | Foo', 'Unknown[int, str]', 'dict[str, Unknown]', 'Unknown.attr[int]', 'list[Unknown] | None', 'Unknown | None', 'dict[str, Unknown | int]', 'list[Unknown] | Missing']:
    print(repr(t), '->', repr(ForwardRef(t).evaluate(globals=g, format=Format.FORWARDREF)))
def fsr(a: Missing | None, b: int | Missing, c: Missing[int], d: Missing.x, e: list[Missing2] | None, h: dict[str, M3 | int]): pass
r = annotationlib.get_annotations(fsr, format=Format.FORWARDREF)
print({k: (repr(v).split(', owner=')[0] if not isinstance(v, type) else v) for k, v in r.items()})
print(r['h'].__args__[1].__owner__ is fsr, getattr(r['a'], '__stringifier_dict__', None))

# ---- final round of review: pickling the union class and typing.Union; an explicit __type_params__ of None; a
# ParamSpec's bound (None, or a string kept); substitution by a tuple subclass with its own __iter__ (its items, not the
# iterator's); a TypeVar's __module__ made under exec with no __name__ (None), and in a module
import pickle
import types
print(pickle.loads(pickle.dumps(types.UnionType)) is types.UnionType, pickle.loads(pickle.dumps(typing.Union)) is typing.Union)
print(type("C", (), {"__type_params__": None}).__type_params__, type("C", (), {"__type_params__": (1,)}).__type_params__)
print(typing.ParamSpec("P").__bound__, typing.ParamSpec("Q", bound="X").__bound__)
T9 = typing.TypeVar("T9")
S9 = type("S9", (tuple,), {"__iter__": lambda self: iter((str,))})
print(list[T9][S9((int,))], dict[T9, int][S9((int,))])
ns9 = {}
exec("from typing import TypeVar, ParamSpec, TypeVarTuple\nT = TypeVar('T')\nP = ParamSpec('P')\nV = TypeVarTuple('V')", ns9)
print([ns9[k].__module__ for k in ("T", "P", "V")], [x.__module__ for x in (typing.TypeVar("A"), typing.ParamSpec("B"), typing.TypeVarTuple("C"))])


# ---- second review of the final round: a union keeps its members' hashes from when it was made, so hashing it,
# comparing it and finding it in a dict hash no member again; members with distinct hashes past 2**53 need no
# equality call; hash calls while it is made as CPython's (a new member three, one already there two)
def union_hashes():
    calls = [0]
    class HM(type):
        def __hash__(cls):
            calls[0] += 1; return cls.h
    A = HM("A", (), {"h": 11}); B = HM("B", (), {"h": 17})
    u = A | B; v = B | A
    calls[0] = 0; hash(u); a = calls[0]; calls[0] = 0; u == v; b = calls[0]
    d = {u: 123}; calls[0] = 0; d[v]; c = calls[0]; calls[0] = 0; hash(u); e = calls[0]
    print("r1", a, b, c, e, u == v, hash(u) == hash(frozenset((A, B))))
    eqs = [0]
    class EM(type):
        def __hash__(cls): return 2**60 + cls.offset
        def __eq__(cls, other):
            eqs[0] += 1; return cls is other
    cl = [EM("C%d" % i, (), {"offset": i}) for i in range(16)]
    eqs[0] = 0; u = cl[0]
    for c in cl[1:]: u = u | c
    print("r2", len(u.__args__), eqs[0])
    cnt = [0]
    class H2(type):
        def __hash__(cls):
            cnt[0] += 1; return id(cls) % 1000003
    cls64 = [H2("K%d" % i, (), {}) for i in range(64)]
    cnt[0] = 0; u = typing.Union[tuple(cls64)]; print("r3", len(u.__args__), cnt[0])
    print("r4", pickle.loads(pickle.dumps(int | str)) == (int | str), hash(int | str) == hash(frozenset((int, str))))


def union_hash_calls():
    cnt = [0]
    class H(type):
        def __hash__(cls):
            cnt[0] += 1; return 5
        def __eq__(cls, o):
            return cls is o
    A = H("A", (), {}); B = H("B", (), {})
    cnt[0] = 0; u = typing.Union[A, B, A, A]; print(len(u.__args__), cnt[0])
    cnt[0] = 0; u2 = A | B; print(cnt[0]); cnt[0] = 0; u3 = u2 | A; print(cnt[0], len(u3.__args__))


union_hashes()
union_hash_calls()


# (equality and construction compare members as CPython's set tables do: in table order, by probe, each member of an
# equal hash on the way, the same union at once, and two hashed unions of different hashes without a comparison)
def union_eq_calls():
    calls = []
    class M(type):
        def __hash__(cls): return cls.h
        def __eq__(cls, o):
            calls.append((cls.__name__, o.__name__)); return cls is o
    A, B, C, D, E = (M(n, (), {"h": h}) for n, h in zip("ABCDE", (7, 7, 13, 19, 7)))
    calls.clear(); u = A | B; print(calls)
    v, w = A | C, B | D
    for left, right in ((u, u), (v, w), (u, B | A), (A | B | E, E | B | A)):
        calls.clear(); r = left == right; print(r, calls)
    ms = [M("X%d" % i, (), {"h": 7 if i % 3 else 13 + i}) for i in range(12)]
    calls.clear(); big = typing.Union[tuple(ms)]; print(len(calls))
    calls.clear(); big2 = typing.Union[tuple(reversed(ms))]; print(len(calls))
    calls.clear(); print(big == big2, len(calls), calls[:4])
    hash(big); hash(big2); calls.clear(); print(big == big2, len(calls))
    u1, u2 = A | B, B | A; hash(u1); hash(u2); calls.clear(); print(u1 == u2, calls)
    hash(v); w2 = A | D; hash(w2); calls.clear(); print(v == w2, calls)


union_eq_calls()


# (union equality's member count first: unions of different sizes, either way, never equal; a hashed pair of equal
# size and different hashes unequal without a comparison; members whose hashes differ only in high bits, so the
# probe's perturbation decides the order of comparisons)
def union_eq_sizes_and_probe():
    print(int | str == int | str | float, int | str | float == int | str, (int | str) != (int | str | float))
    print(int | str | None == str | None | int, (list[int] | int) == (int | list[int]))
    calls = []

    class M(type):
        def __hash__(cls): return cls.h

        def __eq__(cls, o):
            calls.append((cls.__name__, o.__name__)); return cls is o
    A, B, C = (M(n, (), {"h": 5 + (k << 40)}) for k, n in enumerate("ABC"))
    D, E = (M(n, (), {"h": 5 + (k << 40)}) for k, n in enumerate("DE", 3))
    u, v = A | B | C, C | B | A
    calls.clear(); print(u == v, calls)
    w = A | B | D
    hash(u); hash(w)
    calls.clear(); print(u == w, calls)
    calls.clear(); x = D | E | A | B; print(len(x.__args__), calls)
    P, Q, R, S, T = (M(n, (), {"h": h}) for n, h in zip("PQRST", (5, 5 + (1 << 40), 5, 5 + (1 << 41), 5)))
    calls.clear(); p1 = P | Q | R | S | T; print(len(p1.__args__), calls)
    calls.clear(); p2 = T | S | R | Q | P; print(p1 == p2, calls)
    big = [M("Y%d" % i, (), {"h": 9 + (i % 3 << 33)}) for i in range(7)]
    import typing
    calls.clear(); y1 = typing.Union[tuple(big)]; n1 = len(calls)
    calls.clear(); y2 = typing.Union[tuple(big[::-1])]; n2 = len(calls)
    calls.clear(); print(n1, n2, y1 == y2, len(calls))

    # (hashed unions whose hashes differ are unequal without an __eq__ call; members whose hashes differ only above
    # bit 32 meet in the probe's perturbed order; a seven-member union's set rebuilt after its table grows)
    class K(type):
        def __hash__(cls): return cls.h

        def __eq__(cls, o):
            calls.append((cls.__name__, o.__name__)); return cls.key == getattr(o, "key", None)
    A2, B2 = K("A", (), {"h": 1, "key": 0}), K("B", (), {"h": 1, "key": 0})
    X2, Y2 = K("X", (), {"h": 6, "key": 1}), K("Y", (), {"h": 7, "key": 2})
    s1, s2 = A2 | X2, B2 | Y2
    hash(s1); hash(s2)
    calls.clear(); print(s1 == s2, calls)
    four = [K(n, (), {"h": h, "key": n}) for n, h in zip("ABCD", (-11, -11 + 2**35, -11 + 2**36, -11))]
    f1 = typing.Union[tuple(four)]; f2 = typing.Union[tuple(four[::-1])]
    calls.clear(); print(f1 == f2, calls)
    seven = [K(n, (), {"h": h, "key": n}) for n, h in zip("ABCDEFG", (24, 24, 8, 16, 12, 20, 12))]
    g1 = typing.Union[tuple(seven)]; g2 = typing.Union[tuple(seven[::-1])]
    calls.clear(); print(g1 == g2, calls)


union_eq_sizes_and_probe()


# (the C types' descriptors, as CPython's: Py_READONLY members a member_descriptor, the other attributes a setter-less
# getset_descriptor, each named by the tp_name, "typing.TypeVar"; a member's store "readonly attribute", a getset's
# "... is not writable"; a wrong receiver refused (#6059))
def c_type_descriptors():
    import inspect
    P = ParamSpec("P")
    for cls in (TypeVar, ParamSpec, TypeVarTuple, typing.ParamSpecArgs, typing.ParamSpecKwargs, TypeAliasType):
        for k, v in cls.__dict__.items():
            if (not k.startswith("_") or k.startswith("__")) and k != "__module__":  # (TypeAliasType's: not yet its getset)
                if inspect.ismemberdescriptor(v) or inspect.isgetsetdescriptor(v):
                    print(cls.__name__, k, inspect.ismemberdescriptor(v), v, v.__qualname__, v.__objclass__ is cls, v.__doc__)
    T = TypeVar("T", bound=int, covariant=True)
    d = TypeVar.__dict__["__name__"]
    print(d.__get__(T), d.__get__(None, TypeVar) is d, T.__name__, T.__covariant__, P.args.__origin__ is P)
    for o, n in ((T, "__name__"), (T, "__covariant__"), (T, "__bound__"), (P, "__bound__"), (P, "args"), (P.args, "__origin__"),
                 (TypeVarTuple("Ts"), "__name__"), (TypeAliasType("A", int), "__name__"), (TypeAliasType("A", int), "__value__")):
        for f in (lambda: setattr(o, n, 1), lambda: delattr(o, n)):
            try:
                f(); print("no error")
            except AttributeError as e:
                print(type(o).__name__, n, e)
    for i in range(3):  # (a site read and stored again and again: its cache never takes the store)
        try:
            T.__name__ += "x"
        except AttributeError as e:
            print(i, e, T.__name__)
    print(T.__name__, T.__covariant__, T.__bound__)
    # (a wrong receiver named by its own tp_name, a runtime type's ("datetime.date") as a C type's)
    import datetime

    class S:
        __slots__ = ("x",)
    day, real, sx = datetime.date(2000, 1, 1), int.__dict__["real"], S.__dict__["x"]
    for f in (lambda: d.__get__(1), lambda: d.__set__(1, "x"), lambda: d.__set__(T, "x"), lambda: TypeVar.__dict__["__bound__"].__get__(1),
              lambda: real.__get__(day), lambda: real.__set__(day, 1), lambda: real.__delete__(day), lambda: sx.__get__(day),
              lambda: sx.__set__(day, 1), lambda: sx.__delete__(day), lambda: real.__get__(T), lambda: d.__get__(day)):
        try:
            f()
        except (TypeError, AttributeError) as e:
            print(type(e).__name__, e)


c_type_descriptors()


# (a member_descriptor copies, deep-copies and pickles as itself, getattr(its class, its name), as CPython's; a
# getset_descriptor refuses; a wrong receiver named by its tp_name, "typing.ParamSpec" (#10370's review))
class SlotsForCopy:
    __slots__ = ("x",)


def c_type_descriptor_copies_and_receivers():
    import copy
    S = SlotsForCopy
    for d in (TypeVar.__dict__["__covariant__"], typing.ParamSpecArgs.__dict__["__origin__"], S.x, TypeVar.__dict__["__bound__"], int.real):
        for f in (lambda: copy.copy(d) is d, lambda: copy.deepcopy(d) is d, lambda: pickle.loads(pickle.dumps(d)) is d, lambda: d.__reduce__()):
            try:
                print(d.__name__, f())
            except TypeError as e:
                print(d.__name__, e)
    P = ParamSpec("P")
    for f in (lambda: TypeVar.__dict__["__name__"].__get__(P), lambda: TypeVar.__dict__["__bound__"].__get__(P),
              lambda: TypeVar.__dict__["__bound__"].__set__(P, 1), lambda: S.x.__get__(P), lambda: int.real.__get__(P),
              lambda: TypeVar.__dict__["__name__"].__get__(S())):
        try:
            f()
        except TypeError as e:
            print(e)


c_type_descriptor_copies_and_receivers()


# (TypeVar, ParamSpec and TypeVarTuple: no __dict__ or __weakref__ attribute, as CPython's C types, while their
# instances still take their own attributes, __module__ among them: #6058)
def type_params_no_dict():
    for x in (TypeVar("T6058"), ParamSpec("P6058"), TypeVarTuple("Ts6058")):
        n = type(x).__name__
        print(n, hasattr(x, "__dict__"), hasattr(x, "__weakref__"), "__dict__" in type(x).__dict__, x.__module__)
        try:
            vars(x)
        except TypeError as e:
            print(n, "TypeError", e)
        try:
            x.__dict__
        except AttributeError:
            print(n, "AttributeError")
        x.foo = 1
        print(n, x.foo, getattr(x, "__name__"))
        del x.foo
        x.__module__ = "m6058"
        print(n, hasattr(x, "foo"), x.__module__, type(x).__module__)
        # ("__dict__" an ordinary attribute name, as CPython's: set, read by vars(), deleted)
        x.__dict__ = {"__module__": __name__}
        print(n, vars(x), x.__module__)
        del x.__dict__
        print(n, hasattr(x, "__dict__"), x.__module__)


type_params_no_dict()


# ---- a tuple subclass with its own __bool__, __len__ and __getitem__ is its real items, as CPython's PyTuple_GET_SIZE
# and PyTuple_GET_ITEM (#6498): a type alias's type_params, an argument's __parameters__ (its own __iter__ too), and an
# unpacked argument's __typing_unpacked_tuple_args__
def falsey_tuple_subclasses():
    from typing import TypeAliasType, TypeVar
    T = TypeVar("T")
    S = type("S", (tuple,), {"__bool__": lambda self: False})
    A = TypeAliasType("A", list[T], type_params=S((T,)))
    print(A.__parameters__, A.__type_params__, A[int])
    W = type("W", (tuple,), {"__bool__": lambda self: False, "__len__": lambda self: 0, "__getitem__": lambda self, i: ...})
    I = type("I", (tuple,), {"__iter__": lambda self: iter(())})
    for C in (S, W):
        print(TypeAliasType("A", list[T], type_params=C((T,)))[int], TypeAliasType("B", int, type_params=C(())).__type_params__)
        try:
            TypeAliasType("D", int, type_params=C((TypeVar("E", default=int), T)))
        except TypeError as e:
            print("TypeError", e)

        class G:
            def __init__(self, p): self.__parameters__ = p
            def __getitem__(self, a): return ("G", a)
            def __repr__(self): return "G"
        print(dict[T, G(C((T,)))].__parameters__, dict[T, G(C((T,)))][int])

        class U:
            def __init__(self, a): self.__typing_unpacked_tuple_args__ = a
            def __repr__(self): return "U"
        print(list[T][U(C((int, ...)))], dict[T, int][U(C((str,)))], tuple[T, ...][U(C((str, ...)))])
    print(dict[T, G(I((T,)))][int])


falsey_tuple_subclasses()


# ---- review of #6498: an object whose __class__ only says tuple is no tuple (CPython's PyTuple_Check) for an
# argument's __parameters__, an unpacked argument's __typing_unpacked_tuple_args__ and TypeAliasType's type_params;
# a tuple subclass's real last item decides the ellipsis, then its own iterator gives the items
def tuple_proxies_and_iterators():
    from typing import TypeAliasType, TypeVar, Union
    T = TypeVar("T")

    class Proxy:
        __class__ = tuple
        def __init__(self, t): self._t = t
        def __len__(self): return len(self._t)
        def __getitem__(self, i): return self._t[i]
        def __iter__(self): return iter(self._t)

    class G:
        __parameters__ = Proxy(())
        def __getitem__(self, a): return ("G", a)
        def __repr__(self): return "G"

    class U:
        def __init__(self, a): self.__typing_unpacked_tuple_args__ = a
        def __repr__(self): return "U"
    print(dict[T, G()][int], Union[T, G()][int], list[T][U(Proxy((int, ...)))])
    u = U(None)
    M = type("M", (tuple,), {"__getitem__": lambda self, i: ..., "__iter__": lambda self: iter((u,))})
    u.__typing_unpacked_tuple_args__ = M((int,))
    r = list[T][u]
    I = type("I", (tuple,), {"__iter__": lambda self: iter((float,))})
    print(r, r.__args__[0] is u, list[T][U(I((int,)))], list[T][U(I((int, ...)))])
    for tp in (Proxy(()), type("P", (), {"__class__": tuple, "__len__": lambda self: 0})()):
        try:
            TypeAliasType("A", int, type_params=tp)
        except TypeError as e:
            print("TypeError", e)


tuple_proxies_and_iterators()


# ---- final review of #6498: the unpacked args' iterator is iterated through its own __next__, even when it is a list
def unpacked_iterator_that_is_a_list():
    from typing import TypeVar
    T = TypeVar("T")

    class I(list):
        def __iter__(self): return self
        def __next__(self): return next(self.types)

    class Args(tuple):
        def __iter__(self):
            it = I([42])
            it.types = map(type, list.__iter__(it))
            return it

    class U:
        __typing_unpacked_tuple_args__ = Args((int,))
    print(list[T][U()], dict[T, str][U()])


unpacked_iterator_that_is_a_list()
