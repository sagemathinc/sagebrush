# csv's writer and operator's functions as CPython 3.14's (an audit's findings): the writer pulls a row's iterator
# with next(), writes a str subclass's characters whatever its truth, and tells numbers by their type's own slots;
# attrgetter splits names as str does; iconcat uses a builtin sequence's own slots; list += and bytearray += as
# CPython's (the right operand's __radd__, a list subclass by its iterator, a bytearray in place); attribute names
# may be str subclasses; the getters' repr inside itself; _operator's getter classes; index by the real type.
# Values and exception types compared with CPython line for line by csv-operator.test.ts
import csv
import io
import operator
import _operator


def show(label, f):
    try:
        r = f()
        r = f"{type(r).__name__} {r!r}"
    except BaseException as e:
        r = "!! " + type(e).__name__
    print(f"{label} | {r}")


def write(row, **kw):
    out = io.StringIO()
    csv.writer(out, **kw).writerow(row)
    return out.getvalue()


# the writer: a falsy str subclass's text, a row iterated once, numbers by their own slots
class Falsy(str):
    def __bool__(self):
        return False


class FieldF:
    def __str__(self):
        return Falsy("x")


show("a falsy str subclass from __str__", lambda: write([FieldF()]))
show("a falsy str subclass field", lambda: write([Falsy("y")]))


class Twice:
    def __init__(self):
        self.calls = 0

    def __iter__(self):
        self.calls += 1
        return self if self.calls == 1 else iter(["replacement"])

    def __next__(self):
        if getattr(self, "done", False):
            raise StopIteration
        self.done = True
        return "original"


show("a row iterated once", lambda: write(Twice()))


class HideInt(type):
    def __getattribute__(cls, name):
        if name == "__int__":
            raise AttributeError(name)
        return super().__getattribute__(name)


class Three(metaclass=HideInt):
    def __int__(self):
        return 3

    def __str__(self):
        return "3"


class MetaInt(type):
    def __int__(cls):
        return 4


class NotANumber(metaclass=MetaInt):
    def __str__(self):
        return "4"


for v in (Three(), NotANumber(), 1, 1.5, 2j, True, "s", None, b"b"):
    show(f"QUOTE_NONNUMERIC {type(v).__name__}", lambda: write([v], quoting=csv.QUOTE_NONNUMERIC))

# attrgetter splits names as str does
class Split(str):
    def split(self, *a):
        return ["y"]


class Obj:
    x = 1
    y = 2

    class inner:
        z = 3


show("attrgetter(str subclass)", lambda: operator.attrgetter(Split("x"))(Obj))
show("attrgetter(dotted subclass)", lambda: operator.attrgetter(Split("inner.z"))(Obj))
show("attrgetter('x', 'y')", lambda: operator.attrgetter("x", "y")(Obj))

# iconcat: a builtin sequence's own slots
class LI(list):
    def __iadd__(self, other):
        self.append("inplace")
        return self


class LA(list):
    def __add__(self, other):
        return "added"


a = LI([1])
show("iconcat(list subclass with __iadd__)", lambda: (operator.iconcat(a, [2]), a, type(operator.iconcat(LI([1]), [2])).__name__))
b = LA([1])
show("iconcat(list subclass with __add__)", lambda: (operator.iconcat(b, [2]), b))
c = [1]
show("iconcat(list)", lambda: (operator.iconcat(c, (2, 3)), c))
show("iconcat(tuple)", lambda: operator.iconcat((1,), (2,)))
show("iconcat(str)", lambda: operator.iconcat("a", "b"))
show("iconcat(1, [2])", lambda: operator.iconcat(1, [2]))
ba = bytearray(b"a")
show("iconcat(bytearray)", lambda: (operator.iconcat(ba, b"b"), ba))

# list += and bytearray += as CPython's
class LIter(list):
    def __iter__(self):
        return iter([2])


class Radd:
    def __radd__(self, other):
        return [9]


show("iadd([], list subclass with __iter__)", lambda: operator.iadd([], LIter([1])))
show("iadd([], an object with __radd__)", lambda: operator.iadd([], Radd()))
x = []
x += LIter([1])
show("[] += list subclass", lambda: x)
y = [1]
y += y
show("y += y", lambda: y)
show("[] += 1", lambda: operator.iadd([], 1))
z = []
z += (1, 2)
show("[] += tuple", lambda: z)
s = bytearray(b"a")
r = operator.iadd(s, b"b")
show("iadd(bytearray, bytes)", lambda: (bytes(s), r is s))
t = u = bytearray()
t += b"x"
show("bytearray += aliases", lambda: (bytes(t), bytes(u), t is u))
v = bytearray(b"q")
v += memoryview(b"rs")
show("bytearray += memoryview", lambda: v)
show("bytearray += str", lambda: operator.iadd(bytearray(), "s"))
show("bytearray += int", lambda: operator.iadd(bytearray(), 1))

# attribute names may be str subclasses
class S(str):
    pass


class Holder:
    upper = 1


show("getattr with a str subclass name", lambda: getattr(Holder, S("upper")))
show("hasattr with a str subclass name", lambda: hasattr(Holder, S("upper")))
h = Holder()
setattr(h, S("z"), 3)
show("setattr with a str subclass name", lambda: h.z)
delattr(h, S("z"))
show("delattr with a str subclass name", lambda: hasattr(h, "z"))
show("methodcaller(S('upper'))", lambda: operator.methodcaller(S("upper"))("x"))
show("getattr with 1", lambda: getattr(Holder, 1))

# the getters' repr inside itself
class Loop:
    def __repr__(self):
        return repr(f)


f = operator.itemgetter(Loop())
show("itemgetter repr inside itself", lambda: repr(f))
f = operator.attrgetter("a")
show("attrgetter repr", lambda: repr(f))
g = operator.methodcaller("m", 1, k=2)
show("methodcaller repr", lambda: repr(g))

# _operator's getter classes
show("_operator getters", lambda: (hasattr(_operator, "itemgetter"), hasattr(_operator, "attrgetter"), hasattr(_operator, "methodcaller")))
show("_operator.itemgetter is operator.itemgetter", lambda: _operator.itemgetter is operator.itemgetter)

# index by the real type
class Advertised:
    @property
    def __class__(self):
        return int

    def __index__(self):
        return 16


class Marked:
    _pyjs_not_an_index = "sentinel"

    def __index__(self):
        return 17


show("index of an advertised int", lambda: operator.index(Advertised()))
show("index of a class with the marker name", lambda: operator.index(Marked()))
show("index(True)", lambda: operator.index(True))
show("index(1.5)", lambda: operator.index(1.5))
