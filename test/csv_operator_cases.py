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

# (the review's holds) iconcat: builtin sequences' own concat and its errors; the operands' types, not instance
# attributes; a list target extended through the right operand's iterator, item by item
show("iconcat(bytes, bytes)", lambda: operator.iconcat(b"a", b"b"))
show("iconcat(bytes, memoryview)", lambda: operator.iconcat(b"a", memoryview(b"bc")))
show("iconcat(bytes, str)", lambda: operator.iconcat(b"a", "b"))
show("iconcat(tuple, list)", lambda: operator.iconcat((1,), [2]))
show("iconcat(str, list)", lambda: operator.iconcat("a", [2]))
show("iconcat(dict, dict)", lambda: operator.iconcat({}, {}))


class HideItem(list):
    def __getattribute__(self, name):
        if name == "__getitem__":
            raise AttributeError(name)
        return object.__getattribute__(self, name)


show("iconcat(list subclass hiding __getitem__)", lambda: operator.iconcat(HideItem([1]), [2]))


class InstanceItem:
    def __init__(self):
        self.__getitem__ = lambda i: i

    def __iadd__(self, other):
        return "fake"


show("iconcat(instance __getitem__ only)", lambda: operator.iconcat(InstanceItem(), [2]))


class Yields9(list):
    def __iter__(self):
        return iter([9])


class YieldsThenFails(list):
    def __iter__(self):
        yield 2
        raise ValueError("midway")


t1 = [1]
show("iconcat([1], list subclass yielding 9)", lambda: (operator.iconcat(t1, Yields9([2])), t1))
t2 = [1]
show("iconcat([1], fails midway)", lambda: operator.iconcat(t2, YieldsThenFails([2])))
show("target after the failure", lambda: t2)
t3 = [1, 2]
show("iconcat(l, l)", lambda: operator.iconcat(t3, t3))


# list += takes the length hint's errors first
class BadLen:
    def __iter__(self):
        return iter([2])

    def __len__(self):
        raise ValueError("bad length")


class NegHint:
    def __iter__(self):
        return iter([2])

    def __length_hint__(self):
        return -1


for rhs in (BadLen, NegHint):
    tgt = [1]

    def go():
        global tgt
        tgt += rhs()

    show(f"[1] += {rhs.__name__}()", go)
    show(f"target after {rhs.__name__}", lambda: tgt)
    t4 = [1]
    show(f"iconcat([1], {rhs.__name__}())", lambda: operator.iconcat(t4, rhs()))
    show(f"iconcat target after {rhs.__name__}", lambda: t4)


# bytearray +=: the right operand's __radd__ first; buffers as CPython's; itself
class RaddRef:
    def __radd__(self, other):
        return "reflected"


class Exporter:
    def __buffer__(self, flags):
        return memoryview(b"buf")


def iadd_ba(rhs, start=b"a"):
    a = bytearray(start)
    a += rhs
    return a


show("bytearray += __radd__", lambda: iadd_ba(RaddRef()))
show("bytearray.__iadd__(__radd__)", lambda: bytearray(b"a").__iadd__(RaddRef()))
show("bytearray += strided memoryview", lambda: iadd_ba(memoryview(b"abcd")[::2]))
show("bytearray += __buffer__ exporter", lambda: iadd_ba(Exporter()))
show("bytearray += array", lambda: iadd_ba(__import__("array").array("b", [104, 105])))


def self_add(start):
    a = bytearray(start)
    a += a
    return a


show("bytearray += itself", lambda: self_add(b"a"))
show("empty bytearray += itself", lambda: self_add(b""))
show("iconcat(bytearray, strided)", lambda: operator.iconcat(bytearray(b"a"), memoryview(b"abcd")[::2]))


# index never reads a metaclass's attributes
class RaisingModuleMeta(type):
    def __getattribute__(cls, name):
        if name == "__module__":
            raise RuntimeError("module lookup")
        return super().__getattribute__(name)


class IndexedByMeta(metaclass=RaisingModuleMeta):
    def __index__(self):
        return 17


show("index with a metaclass raising on __module__", lambda: operator.index(IndexedByMeta()))


class PlainSeq:
    def __getitem__(self, i):
        raise IndexError

    def __iadd__(self, other):
        return "added"


show("iconcat(a sequence, a sequence)", lambda: operator.iconcat(PlainSeq(), PlainSeq()))
show("iconcat(a sequence, 1)", lambda: operator.iconcat(PlainSeq(), 1))
