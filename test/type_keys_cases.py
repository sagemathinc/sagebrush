# type(name, bases, dict) with keys that are strs of a subclass, and the classmethods of a metaclass: run by CPython and
# by Sagebrush, the same lines from both (test/type-keys.test.ts)
import abc
import enum
import warnings


class S(str):
    pass


class Field(str, enum.Enum):
    WIDTH = "width"
    HEIGHT = "height"


class Never(str):  # hashes as its value, equal to nothing
    def __eq__(self, other):
        return False

    __hash__ = str.__hash__


class Elsewhere(str):  # equal to its value, another hash
    def __hash__(self):
        return 11

    __eq__ = str.__eq__


class Fold(str):  # one key for every spelling: found by the lower-case one
    def __hash__(self):
        return hash(self.lower())

    def __eq__(self, other):
        return str.lower(self) == str.lower(other)


def show(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "|", type(e).__name__, e)


def own(c):
    return [(type(k).__name__, str.__str__(k)) for k in vars(c) if not str(k).startswith("__")]


C = type("C", (), {S("a"): 1, Field.WIDTH: 2, "plain": 3})
show("look-up", lambda: (C.a, C.width, C().a, C().width, getattr(C, S("a")), hasattr(C, "height")))
show("dir", lambda: [n for n in dir(C) if not n.startswith("__")])
show("dir of an instance", lambda: [n for n in dir(C()) if not n.startswith("__")])
show("vars", lambda: own(C))
show("vars look-up", lambda: ("a" in vars(C), S("a") in vars(C), vars(C)["width"], vars(C)[Field.WIDTH], vars(C).get("height")))
show("vars views", lambda: ([v for k, v in vars(C).items() if k in ("a", "width")], list(dict(vars(C)))[1] is Field.WIDTH))


class Below(C):
    a = 10


show("subclass", lambda: (Below.a, Below.width, super(Below, Below).a, [type(n).__name__ for n in dir(Below) if n in ("a", "width")]))

D = type("D", (), {Never("x"): 1, Elsewhere("y"): 2, Fold("Zed"): 3, Fold("low"): 4, "z": 5})
for n in ("x", "y", "Zed", "zed", "low", "LOW", "z"):
    show("own __eq__ or __hash__, " + n, lambda: (hasattr(D, n), n in vars(D), hasattr(D(), n)))
show("found by hash", lambda: (D.zed, D().zed, D.low, vars(D)[Fold("ZED")]))
show("their keys", lambda: own(D))
show("their dir", lambda: [n for n in dir(D) if not n.startswith("__")])


def redo(c, n, v):
    setattr(c, n, v)
    got = getattr(c, n), own(c)
    delattr(c, n)
    return got, hasattr(c, n), own(c)


show("set and deleted", lambda: redo(D, "zed", 9))
show("set and deleted, a", lambda: redo(type("E", (), {S("a"): 1, "b": 2}), "a", 9))


def again():
    c = type("E", (), {S("a"): 1})
    del c.a
    c.a = 2
    return own(c), c.a


show("deleted and set", again)


class Named:
    def __set_name__(self, owner, name):
        print("  __set_name__", owner.__name__, type(name).__name__, str.__str__(name))


show("__set_name__", lambda: own(type("F", (), {S("p"): Named(), Field.HEIGHT: Named(), "q": Named(), Never("n"): Named()})))


def slotted(*names, key=S("__slots__"), **more):
    c = type("G", (), {key: names, **more})
    return hasattr(c(), "__dict__"), own(c), len(c.__slots__)


show("__slots__", lambda: slotted("p", S("q"), Field.WIDTH))
show("__slots__ with a value", lambda: type("G", (), {"__slots__": ("p",), S("p"): 1}))
show("__slots__ under a key of its own", lambda: slotted("p", key=Never("__slots__"))[0])
show("__annotations__", lambda: type("H", (), {S("__annotations__"): {"a": int}}).__annotations__)
show("__qualname__", lambda: (lambda c: (c.__qualname__, "__qualname__" in vars(c), repr(c)))(type("H", (), {S("__qualname__"): "Out.H"})))
show("__qualname__ no str", lambda: type("H", (), {S("__qualname__"): 3}))
show("__module__", lambda: (lambda c: (c.__module__, repr(c)))(type("H", (), {S("__module__"): "there"})))
show("__doc__", lambda: type("H", (), {S("__doc__"): "words"}).__doc__)
Hook = type("Hook", (), {S("__init_subclass__"): lambda cls, **kw: print("  __init_subclass__", cls.__name__, kw)})
show("__init_subclass__", lambda: (type("I", (Hook,), {}, z=1).__name__, type(vars(Hook)["__init_subclass__"]).__name__))
show("__class_getitem__", lambda: type("J", (), {S("__class_getitem__"): lambda cls, i: (cls.__name__, i)})[3])
show("__new__", lambda: type("J", (), {S("__new__"): lambda cls: 5})())
show("special methods", lambda: (lambda o: (o(2), len(o), o.m(), o == 1))(type("J", (), {S("__call__"): lambda s, x: x + 1, S("__len__"): lambda s: 4, Field.WIDTH: 1, S("m"): lambda s: "m", S("__eq__"): lambda s, o: True})()))
show("__eq__ without __hash__", lambda: type("J", (), {S("__eq__"): lambda s, o: True}).__hash__)


class Adds(type):
    def __new__(meta, name, bases, ns):
        return super().__new__(meta, name, bases, {**ns, S("extra"): 5, Field.HEIGHT: 6})


class K(metaclass=Adds):
    body = 1


show("from a metaclass", lambda: (K.body, K.extra, K.height, own(K)))


def later():
    ns = {S("a"): 1, Fold("Bee"): 2}
    c = type("L", (), ns)
    ns["a"] = 7
    ns["bee"] = 8
    ns["c"] = 9
    del c.bee
    return c.a, hasattr(c, "bee"), hasattr(c, "c"), [type(k).__name__ for k in ns], ns["bee"]


show("the dict stays the caller's", later)
show("one key twice", lambda: type("L", (), {S("a"): 1, "a": 2}).a)
with warnings.catch_warnings(record=True) as seen:
    warnings.simplefilter("always")
    N = type("N", (), {1: "one", (2, 3): "pair", None: "none", "b": 3})
    show("keys that are no strs", lambda: (N.b, vars(N)[1], vars(N)[2, 3], vars(N)[None], [k for k in vars(N) if not str(k).startswith("__")]))
    show("their warning", lambda: [(w.category.__name__, str(w.message)) for w in seen])
    show("dir with them", lambda: dir(N))


# ---- a metaclass's classmethods
class Meta(type):
    @classmethod
    def who(meta, *a, **kw):
        return meta.__name__, a, kw

    @classmethod
    def make(meta, name):
        return meta(name, (), {})

    @staticmethod
    def free(*a):
        return a


class Sub(Meta):
    @classmethod
    def who(meta, *a, **kw):
        return ("sub",) + super().who(*a, **kw)

    def via(cls):
        return super().who(1)


class A(metaclass=Meta):
    pass


class B(metaclass=Sub):
    pass


class BB(B):
    pass


for X in (A, B, BB, Meta, Sub):
    show(X.__name__, lambda: (X.who(1, k=2), X.who.__self__.__name__, X.free(3), type(X.make("Z")).__name__))
show("super()", lambda: (B.via(), BB.via(), super(Sub, B).who(3), super(Sub, Sub).who(3)))
show("__get__", lambda: (vars(Meta)["who"].__get__(A)(), vars(Meta)["who"].__get__(A, Meta)(), vars(Meta)["who"].__get__(None, A)(), vars(Meta)["free"].__get__(A)(4)))


class Special(type):
    @classmethod
    def __call__(meta, *a, **kw):
        return "call", meta.__name__, a, kw

    @classmethod
    def __len__(meta):
        return len(meta.__name__)

    @classmethod
    def __getitem__(meta, i):
        return meta.__name__, i

    @classmethod
    def __iter__(meta):
        return iter([meta.__name__])

    @classmethod
    def __contains__(meta, x):
        return meta.__name__ == x

    @classmethod
    def __bool__(meta):
        return meta.__name__ != "Special"

    @classmethod
    def __repr__(meta):
        return "<" + meta.__name__ + ">"

    @classmethod
    def __add__(meta, other):
        return meta.__name__, other

    @classmethod
    def __instancecheck__(meta, x):
        return meta.__name__ == x

    @classmethod
    def __getattr__(meta, name):
        return meta.__name__, name


class Q(metaclass=Special):
    pass


show("called", lambda: (Q(1, 2), Q(1, k=2)))
show("special methods of a class", lambda: (len(Q), Q[4], list(Q), "Special" in Q, "Q" in Q, bool(Q), repr(Q), Q + 1, isinstance("Special", Q), isinstance("Q", Q), Q.missing))


class Static(type):
    @staticmethod
    def __call__(*a, **kw):
        return "static", a, kw


class R(metaclass=Static):
    pass


show("a static __call__", lambda: (R(1), R(1, k=2)))


class Plain:
    @classmethod
    def __len__(cls):
        return len(cls.__name__)

    @classmethod
    def __call__(cls, x, y=0):
        return cls.__name__, x, y

    @classmethod
    def name(cls):
        return cls.__name__


class Plainer(Plain):
    pass


show("an ordinary class's", lambda: (len(Plain()), len(Plainer()), Plainer()(1), Plainer()(1, y=2), Plain.name(), Plainer.name(), Plainer().name(), super(Plainer, Plainer()).name()))


class Abstract(abc.ABCMeta):
    @classmethod
    def k(meta):
        return meta.__name__


class Enumerated(enum.EnumMeta):
    @classmethod
    def k(meta):
        return meta.__name__


class AC(metaclass=Abstract):
    pass


class EC(enum.Enum, metaclass=Enumerated):
    ONE = 1


show("abc and enum", lambda: (AC.k(), Abstract.k(), EC.k(), Enumerated.k(), len(EC), EC(1).name))
