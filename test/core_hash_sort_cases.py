# Hashing, comparisons and sorting as CPython 3.14's (an audit's findings): a complex's hash from its parts' exact
# hashes; the reflected comparison of a subtype first, its method inherited or not; bytes comparisons reached through
# a subclass's own override; bytearray ordered against any buffer; a __hash__ returning an int subclass; list.sort
# and sorted as CPython's timsort (the same comparisons in the same order, so the same result for a partial or an
# inconsistent order, and the same items moved when a comparison raises), the list empty while it sorts, reverse
# read once, sorted's length hint.  Values and exception types compared with CPython line for line by
# core-hash-sort.test.ts
import random


def show(label, f):
    try:
        r = f()
        r = f"{type(r).__name__} {r!r}"
    except BaseException as e:
        r = "!! " + type(e).__name__
    print(f"{label} | {r}")


# a complex's hash
for z in (1.5 + 0j, 0.1 + 0j, 1e300 + 0j, -2.5 + 0j, 1.5j, 0.1 + 0.2j, complex(2**53 + 1, 0), complex(1e-300, 1e300), 3 + 4j,
          complex(float("inf"), 0), complex(0, float("-inf")), -1 + 0j, -0.0j):
    show(f"hash({z!r})", lambda: (hash(z), hash(z) == hash(z.real) if z.imag == 0 else None))
show("hash(1.5+0j) == hash(1.5)", lambda: hash(1.5 + 0j) == hash(1.5))
show("{1.5: 1}[1.5+0j]", lambda: {1.5: 1}[1.5 + 0j])


# the reflected comparison of a subtype first
class A:
    def __eq__(self, o):
        return type(self).__name__

    def __lt__(self, o):
        return "lt " + type(self).__name__

    def __gt__(self, o):
        return "gt " + type(self).__name__


class B(A):
    pass


class C(A):
    def __eq__(self, o):
        return "C own"


class D:
    def __eq__(self, o):
        return NotImplemented


class E(D):
    pass


for label, f in (("A() == B()", lambda: A() == B()), ("B() == A()", lambda: B() == A()), ("A() == A()", lambda: A() == A()),
                 ("A() < B()", lambda: A() < B()), ("B() < A()", lambda: B() < A()), ("A() > B()", lambda: A() > B()),
                 ("A() == C()", lambda: A() == C()), ("C() == A()", lambda: C() == A()), ("A() != B()", lambda: A() != B()),
                 ("D() == E()", lambda: D() == E()), ("E() == D()", lambda: E() == D()), ("D() != E()", lambda: D() != E()),
                 ("D() < E()", lambda: D() < E())):
    show(label, f)


class I(int):
    def __eq__(self, o):
        return "I eq"


class J(I):
    pass


show("1 == I(1)", lambda: 1 == I(1))
show("I(1) == J(1)", lambda: I(1) == J(1))
show("J(1) == I(1)", lambda: J(1) == I(1))


# bytes and a subclass's override
class Bt(bytes):
    def __eq__(self, o):
        return True

    __hash__ = bytes.__hash__


class Lt(bytes):
    def __lt__(self, o):
        return "Lt lt"

    def __gt__(self, o):
        return "Lt gt"


class Plain(bytes):
    pass


class BA(bytearray):
    def __eq__(self, o):
        return "BA eq"


for label, f in (("b'a' == Bt(b'b')", lambda: b"a" == Bt(b"b")), ("Bt(b'b') == b'a'", lambda: Bt(b"b") == b"a"),
                 ("b'a' != Bt(b'b')", lambda: b"a" != Bt(b"b")), ("0 != Bt()", lambda: 0 != Bt()), ("0 == Bt()", lambda: 0 == Bt()),
                 ("Bt() != 0", lambda: Bt() != 0), ("'x' != Bt()", lambda: "x" != Bt()), ("b'a' < Lt(b'b')", lambda: b"a" < Lt(b"b")),
                 ("b'a' > Lt(b'b')", lambda: b"a" > Lt(b"b")), ("Lt(b'a') < b'b'", lambda: Lt(b"a") < b"b"),
                 ("Plain(b'a') == b'a'", lambda: Plain(b"a") == b"a"), ("Plain(b'a') < b'b'", lambda: Plain(b"a") < b"b"),
                 ("Plain(b'ab') >= Plain(b'a')", lambda: Plain(b"ab") >= Plain(b"a")), ("b'a' == bytearray(b'a')", lambda: b"a" == bytearray(b"a")),
                 ("bytearray(b'a') == b'a'", lambda: bytearray(b"a") == b"a"), ("b'a' < bytearray(b'b')", lambda: b"a" < bytearray(b"b")),
                 ("bytearray(b'a') < memoryview(b'b')", lambda: bytearray(b"a") < memoryview(b"b")),
                 ("bytearray(b'b') >= memoryview(b'b')", lambda: bytearray(b"b") >= memoryview(b"b")),
                 ("memoryview(b'b') > bytearray(b'a')", lambda: memoryview(b"b") > bytearray(b"a")),
                 ("bytearray(b'a') == memoryview(b'a')", lambda: bytearray(b"a") == memoryview(b"a")),
                 ("b'a' < memoryview(b'b')", lambda: b"a" < memoryview(b"b")), ("b'a' == memoryview(b'a')", lambda: b"a" == memoryview(b"a")),
                 ("bytearray(b'a') == 'a'", lambda: bytearray(b"a") == "a"), ("bytearray(b'a') < 'b'", lambda: bytearray(b"a") < "b"),
                 ("b'a' < 'b'", lambda: b"a" < "b"), ("b'' == b''", lambda: b"" == b""), ("b'ab' < b'b'", lambda: b"ab" < b"b"),
                 ("b'\\xff' > b'\\x00\\x00'", lambda: b"\xff" > b"\x00\x00"), ("b'a' == BA(b'b')", lambda: b"a" == BA(b"b")),
                 ("bytearray(b'a') == BA(b'b')", lambda: bytearray(b"a") == BA(b"b")), ("BA(b'a') != b'a'", lambda: BA(b"a") != b"a"),
                 ("sorted bytes and subclasses", lambda: sorted([Plain(b"c"), b"a", Plain(b"b")])),
                 ("bytes in list", lambda: b"x" in [Bt(b"y")]), ("Bt in set", lambda: len({b"a", Bt(b"a")}))):
    show(label, f)


# a __hash__ returning an int subclass
class N(int):
    pass


class K:
    def __init__(self, h):
        self.h = h

    def __hash__(self):
        return self.h


for h in (N(7), N(-1), N(2**70), True, 7, 2**64, -2**63):
    show(f"hash(K({h!r}))", lambda: hash(K(h)))
    show(f"{{K({h!r})}}", lambda: len({K(h), K(h)}))
show("hash(K(7.0))", lambda: hash(K(7.0)))
show("hash(K('7'))", lambda: hash(K("7")))

# sorting partial and inconsistent orders
nan = float("nan")
for vals in ([1, 0, nan], [nan, 1, 0], [3, nan, 1, 2, nan, 0], [1.0, nan, 0.5, nan, 2.0, -1.0, nan], [nan] * 3 + [2, 1]):
    show(f"sorted({vals!r})", lambda: sorted(vals))
    show(f"sorted({vals!r}, reverse=True)", lambda: sorted(vals, reverse=True))
sets = [{1, 2}, {1}, {3}, {2}, {1, 2, 3}, set(), {2, 3}]
show("sorted sets", lambda: sorted(sets, key=frozenset))
show("sorted sets reverse", lambda: sorted(sets, key=frozenset, reverse=True))
show("max of sets", lambda: max(sets, key=len))


class Log:
    log = []

    def __init__(self, v, mode):
        self.v, self.mode = v, mode

    def __lt__(self, o):
        Log.log.append((self.v, o.v))
        if self.mode == "inconsistent":
            return (self.v * 7 + o.v * 3) % 5 < 2
        if self.mode == "partial":
            return self.v < o.v and (self.v + o.v) % 4 != 0
        return self.v < o.v

    def __repr__(self):
        return str(self.v)


rng = random.Random(5)
for mode in ("total", "partial", "inconsistent"):
    for n in (0, 1, 2, 3, 7, 33, 64, 65, 130, 300, 1000):
        for kind in ("random", "sorted", "reversed", "few", "runs"):
            if kind == "random":
                vals = [rng.randrange(1000) for _ in range(n)]
            elif kind == "sorted":
                vals = sorted(rng.randrange(1000) for _ in range(n))
            elif kind == "reversed":
                vals = sorted((rng.randrange(1000) for _ in range(n)), reverse=True)
            elif kind == "few":
                vals = [rng.randrange(4) for _ in range(n)]
            else:
                vals = [i % 37 + rng.randrange(3) for i in range(n)]
            for rev in (False, True):
                Log.log = []
                out = sorted([Log(v, mode) for v in vals], reverse=rev)
                h = hash(tuple(Log.log)) if Log.log and all(isinstance(a, int) for a, _ in Log.log) else 0
                print(f"sort {mode} {n} {kind} {rev} | {len(Log.log)} {sum(a * 3 + b for a, b in Log.log) % 1000003} {[x.v for x in out][:12]} {sum(i * x.v for i, x in enumerate(out)) % 1000003}")


# a comparison that raises: where the items are left
class Boom:
    count = 0

    def __init__(self, v):
        self.v = v

    def __lt__(self, o):
        Boom.count += 1
        if Boom.count == Boom.at:
            raise ValueError("boom")
        return self.v < o.v

    def __repr__(self):
        return str(self.v)


for at in (1, 2, 5, 40, 200, 700):
    for rev in (False, True):
        Boom.count, Boom.at = 0, at
        a = [Boom(v) for v in random.Random(at).sample(range(300), 300)]
        try:
            a.sort(reverse=rev)
            r = "sorted"
        except ValueError:
            r = "ValueError"
        print(f"boom at {at} {rev} | {r} {[x.v for x in a][:10]} {sum(i * x.v for i, x in enumerate(a)) % 1000003} {len(a)}")


# an extra comparison: CPython's makes exactly its own
class Strict:
    def __init__(self, v):
        self.v = v

    def __lt__(self, o):
        if self.v < o.v:
            raise ValueError("extra comparison")
        return False


show("sorted([0, 1], key=Strict)", lambda: sorted([0, 1], key=Strict))
show("sorted([1, 0], key=Strict)", lambda: sorted([1, 0], key=Strict))
show("sorted([0, 0, 1], key=Strict)", lambda: sorted([0, 0, 1], key=Strict))

# the list empty while it sorts
a = [2, 1]
a.sort(key=lambda x: -x if a else x)
show("a key that reads the list", lambda: a)
a = [2, 1]
show("a key that appends", lambda: a.sort(key=lambda x: (a.append(0), x)[1]))
show("the list after", lambda: a)
a = [3, 1, 2]
seen = []
show("a comparison sees the list", lambda: a.sort(key=lambda x: (seen.append(len(a)), x)[1]))
show("lengths seen", lambda: seen)


class Clear:
    def __init__(self, v, lst):
        self.v, self.lst = v, lst

    def __lt__(self, o):
        self.lst.append(1)
        return self.v < o.v

    def __repr__(self):
        return str(self.v)


a = []
a.extend([Clear(2, a), Clear(1, a)])
show("a comparison that appends", lambda: a.sort())
show("the list after", lambda: a)
a = [3, 1, 2]
show("a key that raises", lambda: a.sort(key=lambda x: 1 / (x - 2)))
show("the list after", lambda: a)
a = [3, 1, 2]
show("a key that raises, reversed", lambda: a.sort(key=lambda x: 1 / (x - 2), reverse=True))
show("the list after", lambda: a)


# reverse read once
class Flag:
    n = 0

    def __bool__(self):
        Flag.n += 1
        return Flag.n == 1


show("sorted reverse=Flag()", lambda: sorted([1, 2], reverse=Flag()))
show("Flag tests", lambda: Flag.n)
Flag.n = 0
b = [1, 2, 3]
b.sort(reverse=Flag())
show("list.sort reverse=Flag()", lambda: (b, Flag.n))
for r in (None, 2, "x", 0.0, []):
    show(f"sorted reverse={r!r}", lambda: sorted([2, 1, 3], reverse=r))
show("sorted stable reverse", lambda: sorted([(1, "a"), (0, "b"), (1, "c"), (0, "d")], key=lambda t: t[0], reverse=True))


# sorted's length hint
class Hint:
    def __iter__(self):
        return iter([0])

    def __len__(self):
        raise ValueError("length hint")


class HintType:
    def __iter__(self):
        return iter([2, 1])

    def __len__(self):
        raise TypeError("no len")

    def __length_hint__(self):
        return 5


show("sorted with a raising __len__", lambda: sorted(Hint()))
show("list with a raising __len__", lambda: list(Hint()))
show("sorted with a TypeError __len__", lambda: sorted(HintType()))
show("sorted(key=, reverse=) of a generator", lambda: sorted((x for x in [3, 1, 2]), key=lambda x: -x, reverse=True))
show("sorted([], None)", lambda: sorted([], None))
show("sorted mixed", lambda: sorted([1, "a"]))
show("sorted strings", lambda: sorted(["b", "a", "B", "", "ab", "\U0001f600", "￿"]))
show("sorted ints and floats", lambda: sorted([3, 1.5, 2**60, 2.0**60, -1, True, 0.0, False]))
# natural runs of very different lengths: the merge order of CPython's powersort and its final collapse
for lens in ((2000, 100, 700, 64, 3000), (64, 64, 5000, 64, 64, 64), (3000, 2000, 1000, 500, 250, 125, 70), (70, 125, 250, 500, 1000, 2000),
             (1500, 65, 1500, 65, 1500, 65, 1500), (1000, 3000, 200, 1000, 1000)):
    for mode in ("total", "partial", "inconsistent"):
        rng = random.Random(sum(lens))
        vals = []
        for L in lens:
            vals.extend(sorted(rng.randrange(10000) for _ in range(L)))
        Log.log = []
        out = sorted([Log(v, mode) for v in vals])
        print(f"runs {lens} {mode} | {len(Log.log)} {sum(a * 3 + b for a, b in Log.log) % 1000003} {sum(i * x.v for i, x in enumerate(out)) % 1000003}")
# a shared NaN is itself inside containers (CPython's identity shortcut)
import math
x = float("nan")
for label, f in (("[x] == [x]", lambda: [x] == [x]), ("math.nan in [math.nan]", lambda: math.nan in [math.nan]), ("x in {x}", lambda: x in {x}),
                 ("(x, 1) < (x, 2)", lambda: (x, 1) < (x, 2)), ("[x].count(x)", lambda: [x].count(x)), ("[1, x].index(x)", lambda: [1, x].index(x)),
                 ("{'a': x} == {'a': x}", lambda: {"a": x} == {"a": x}), ("sorted tuples with a shared NaN", lambda: sorted([(x, 1), (x, 0), (0, 2)])),
                 ("x == x", lambda: x == x), ("x != x", lambda: x != x), ("[x] != [x]", lambda: [x] != [x]), ("(x,) == (x,)", lambda: (x,) == (x,))):
    show(label, f)


# a NotImplemented from __lt__: CPython's listsort calls __lt__ directly, then the full comparison
class NI:
    calls = []

    def __init__(self, v):
        self.v = v
        self.n = 0

    def __lt__(self, o):
        NI.calls.append("lt")
        self.n += 1
        if self.n == 1:
            return NotImplemented
        return self.v < o.v

    def __gt__(self, o):
        NI.calls.append("gt")
        return False

    def __repr__(self):
        return str(self.v)


NI.calls = []
show("sort with a NotImplemented first", lambda: (sorted([NI(2), NI(1)]), NI.calls))
NI.calls = []
show("sort tuples with a NotImplemented first", lambda: ([t[0] for t in sorted([(NI(2),), (NI(1),)])], NI.calls))
NI.calls = []
show("sort mixed types with a NotImplemented first", lambda: (sorted([NI(2), NI(1), NI(0)], key=lambda v: v if v.v else (v,)), NI.calls))


# a hash returning an int subclass of value -1: -2, found in sets and dicts
class NegH(int):
    pass


class KH:
    def __hash__(self):
        return NegH(-1)

    def __eq__(self, o):
        return o == -2 or isinstance(o, KH)


show("hash(KH())", lambda: hash(KH()))
show("KH() in {-2}", lambda: KH() in {-2})
show("len({-2, KH()})", lambda: len({-2, KH()}))
show("{-2: 'v'}[KH()]", lambda: {-2: "v"}[KH()])


class KH1:
    def __hash__(self):
        return -1

    def __eq__(self, o):
        return o == -2


show("KH1() in {-2}", lambda: KH1() in {-2})


# bytearray against buffers: an exporter's __buffer__, a strided view, a released view
class Exporter:
    log = []

    def __buffer__(self, flags):
        Exporter.log.append("buffer")
        return memoryview(b"b")

    def __release_buffer__(self, view):
        Exporter.log.append("release")


show("bytearray(b'a') < Exporter()", lambda: (bytearray(b"a") < Exporter(), Exporter.log))
show("bytearray(b'a') < strided view", lambda: bytearray(b"a") < memoryview(b"bxc")[::2])
show("bytearray(b'b') == strided view", lambda: bytearray(b"b") == memoryview(b"bxc")[::2])
mv = memoryview(b"a")
mv.release()
show("bytearray(b'a') == released view", lambda: bytearray(b"a") == mv)
show("bytearray(b'a') == array('b', [97])", lambda: __import__("array").array("b", [97]) == bytearray(b"a"))

# an array's items are fresh objects: a NaN never equal
from array import array
x = float("nan")
a = array("d", [x])
show("array NaN", lambda: (a == a, x in a, a.count(x), a == array("d", [x]), array("d", [1.0]) == array("d", [1.0])))
show("array index NaN", lambda: a.index(x))

# a list iterator exhausted during a sort stays exhausted
a = [2, 1]
it = iter(a)
seen = []
a.sort(key=lambda v: (seen.append(next(it, None)), v)[1])
show("list iterator exhausted during sort", lambda: (seen, a, list(it)))


# sorted()'s length hint: a metaclass's __len__, a hint that changes __next__
class MetaLen(type):
    def __iter__(cls):
        print("meta iter")
        return iter([2, 1])

    def __len__(cls):
        print("meta len")
        raise ValueError("length")


class WithMetaLen(metaclass=MetaLen):
    pass


show("sorted(class with a metaclass __len__)", lambda: sorted(WithMetaLen))


class SelfIter:
    def __iter__(self):
        print("iter")
        return self

    def __next__(self):
        type(self).__next__ = SelfIter.done
        return 2

    def done(self):
        raise StopIteration

    def __length_hint__(self):
        print("hint")
        type(self).__next__ = SelfIter.one
        return 1

    def one(self):
        type(self).__next__ = SelfIter.done
        return 1


show("sorted(an iterator whose hint changes __next__)", lambda: sorted(SelfIter()))


# __lt__ looked up at each comparison: one replaced mid-sort is the one called next
class Swap:
    calls = []

    def __init__(self, v):
        self.v = v

    def asc(self, o):
        Swap.calls.append("asc")
        Swap.__lt__ = Swap.desc
        return self.v < o.v

    def desc(self, o):
        Swap.calls.append("desc")
        return self.v > o.v

    def __repr__(self):
        return str(self.v)


Swap.__lt__, Swap.calls = Swap.asc, []
show("sort with a replaced __lt__", lambda: (sorted([Swap(3), Swap(1), Swap(2)]), Swap.calls))
Swap.__lt__, Swap.calls = Swap.asc, []
show("sort tuples with a replaced __lt__", lambda: ([t[0] for t in sorted([(Swap(3),), (Swap(1),), (Swap(2),)])], Swap.calls))


# a NotImplemented from an __lt__ a descriptor supplies: called directly, then the full comparison
class LtDescr:
    def __get__(self, obj, cls):
        def lt(o):
            NID.calls.append("lt")
            obj.n += 1
            return NotImplemented if obj.n == 1 else obj.v < o.v
        return lt


class NID:
    calls = []
    __lt__ = LtDescr()

    def __init__(self, v):
        self.v = v
        self.n = 0

    def __gt__(self, o):
        NID.calls.append("gt")
        return False

    def __repr__(self):
        return str(self.v)


NID.calls = []
show("sort with a descriptor's NotImplemented first", lambda: (sorted([NID(2), NID(1)]), NID.calls))
NID.calls = []
show("sort tuples with a descriptor's NotImplemented first", lambda: ([t[0] for t in sorted([(NID(2),), (NID(1),)])], NID.calls))


# bytearray's buffers compared before either is released; a release hook's exception leaves the result
class ReleaseWrites:
    def __init__(self, left):
        self.left = left

    def __buffer__(self, flags):
        return memoryview(b"b")

    def __release_buffer__(self, view):
        self.left[0] = 122


left = bytearray(b"a")
show("bytearray(b'a') < exporter whose release writes", lambda: (left < ReleaseWrites(left), left))


class ReleaseRaises:
    def __buffer__(self, flags):
        return memoryview(b"b")

    def __release_buffer__(self, view):
        raise LookupError("release")


show("bytearray(b'a') < exporter whose release raises", lambda: bytearray(b"a") < ReleaseRaises())


# a strided export refused before any release
class StridedExport:
    log = []

    def __buffer__(self, flags):
        StridedExport.log.append("buffer")
        return memoryview(b"bxc")[::2]

    def __release_buffer__(self, view):
        StridedExport.log.append("release")


show("bytearray(b'a') < strided export", lambda: (bytearray(b"a") < StridedExport(), StridedExport.log))
print("strided export log |", StridedExport.log)


# a bytes, bytearray or str subclass's own __buffer__, on either side
for base, init in ((bytearray, b"a"), (bytes, b"a"), (str, "a")):
    class Sub(base):
        def __buffer__(self, flags):
            return memoryview(b"z")
    show(f"bytearray(b'b') < {base.__name__} subclass with __buffer__", lambda: bytearray(b"b") < Sub(init))
    show(f"bytearray(b'z') == {base.__name__} subclass with __buffer__", lambda: bytearray(b"z") == Sub(init))


class BA(bytearray):
    def __buffer__(self, flags):
        return memoryview(b"z")


show("bytearray subclass with __buffer__ < bytearray(b'b')", lambda: BA(b"a") < bytearray(b"b"))
show("bytearray subclass with __buffer__ == bytearray(b'z')", lambda: BA(b"a") == bytearray(b"z"))


# sorted()'s length hint switching the iterator's class, or deleting its __next__: the current one, or AttributeError
class YieldsOne:
    def __next__(self):
        self.__class__ = Done
        return 1


class Done:
    def __next__(self):
        raise StopIteration


class SwitchesClass:
    def __iter__(self):
        return self

    def __next__(self):
        raise LookupError("old __next__")

    def __length_hint__(self):
        self.__class__ = YieldsOne
        return 1


show("sorted(an iterator whose hint switches its class)", lambda: sorted(SwitchesClass()))


class DeletesNext:
    def __iter__(self):
        return self

    def __next__(self):
        raise StopIteration

    def __length_hint__(self):
        del DeletesNext.__next__
        return 1


show("sorted(an iterator whose hint deletes __next__)", lambda: sorted(DeletesNext()))


# a memoryview's NaN items, unpacked fresh each time: never equal, even two views of one array
nan_array = array("d", [float("nan")])
show("memoryview(a) == memoryview(a), a NaN array", lambda: memoryview(nan_array) == memoryview(nan_array))
show("memoryview(a) != memoryview(a), a NaN array", lambda: memoryview(nan_array) != memoryview(nan_array))


# a comparator that changes the items' class: the new class's __lt__ still called directly first
for keyed in (False, True):
    calls = []

    class FirstClass:
        def __init__(self, v):
            self.v = v

        def __lt__(self, other):
            calls.append("C.lt")
            for item in items:
                item.__class__ = SecondClass
            return True

    class SecondClass:
        __init__ = FirstClass.__init__
        first = True

        def __lt__(self, other):
            calls.append("D.lt")
            if SecondClass.first:
                SecondClass.first = False
                return NotImplemented
            return True

        def __gt__(self, other):
            calls.append("D.gt")
            raise LookupError("gt")

    items = [FirstClass(v) for v in (1, 2, 3)]
    work = list(items)
    show(f"sort, the comparator changes the class (tuple keys {keyed})",
         lambda: work.sort(key=(lambda x: (x,)) if keyed else None))
    print("class change order |", [x.v for x in work], calls)


# a bytearray against an exporter that resizes it: the bytearray's export is held, so BufferError, then TypeError
class Resizer:
    def __buffer__(self, flags):
        resized.append(122)
        return memoryview(b"b")


resized = bytearray(b"a")
show("bytearray(b'a') < exporter that appends to it", lambda: resized < Resizer())
print("resized left |", resized)
show("bytearray left resizable after", lambda: (resized.append(1), resized))


# no buffer hook runs when the other operand is no buffer at all
class LoggedBA(bytearray):
    log = []

    def __buffer__(self, flags):
        LoggedBA.log.append(f"buffer {flags}")
        return memoryview(b"a")

    def __release_buffer__(self, view):
        LoggedBA.log.append("release")


show("bytearray subclass with hooks < object()", lambda: LoggedBA(b"a") < object())
show("bytearray subclass with hooks == 1", lambda: LoggedBA(b"a") == 1)
print("non-buffer log |", LoggedBA.log)


# a descriptor installed as __next__ by the length hint: bound at each call
class NextGetter:
    gets = 0

    def __get__(self, obj, cls):
        NextGetter.gets += 1

        def nxt():
            if obj.done:
                raise StopIteration
            obj.done = True
            return 1
        return nxt


class InstallsNext:
    done = False

    def __iter__(self):
        return self

    def __next__(self):
        raise LookupError("old __next__")

    def __length_hint__(self):
        InstallsNext.__next__ = NextGetter()
        return 1


show("sorted(an iterator whose hint installs a descriptor __next__)", lambda: (sorted(InstallsNext()), NextGetter.gets))


class DescriptorNext:
    done = False
    __next__ = NextGetter()

    def __iter__(self):
        return self


show("sorted(an iterator whose __next__ is a descriptor)", lambda: sorted(DescriptorNext()))


# a slice's hash is its start, stop and step's (an unhashable one a TypeError); a read-only memoryview's hashes its
# exporter first (a bytearray's view unhashable), a released one refused before a writable one
def msg(f):
    try:
        return repr(f())
    except BaseException as e:
        return "!! %s: %s" % (type(e).__name__, e)


rmv = memoryview(bytearray(b"r"))
rmv.release()
for label, v in (("slice(1, 2, 3)", slice(1, 2, 3)), ("slice(0, -1, 2.5)", slice(0, -1, 2.5)),
                 ("slice([], 2)", slice([], 2)), ("slice(1, {})", slice(1, {})), ("slice(1, 2, [])", slice(1, 2, [])),
                 ("read-only view of a bytearray", memoryview(bytearray(b"r")).toreadonly()),
                 ("released writable view", rmv)):
    print("hash(%s) | %s | in {} %s" % (label, msg(lambda: hash(v)), msg(lambda: v in {})))
print("hash(slice(1, 'a')) == hash(slice(1, 'a')) |", hash(slice(1, "a")) == hash(slice(1, "a")))
print("hash(read-only view of bytes) == hash(bytes) |", hash(memoryview(b"rr").toreadonly()) == hash(b"rr"))


# a slice nested in slices thousands deep hashes (no RecursionError) and works as a dict key; small views of a large
# bytes hash without rehashing the exporter each time (was about 4 s for these 2048, CPython about 1 ms)
deep = slice(1, 2, 3)
for _ in range(2000):
    deep = slice(1, deep, 3)
print("deep nested slice as a dict key |", msg(lambda: {deep: "ok"}[deep]))
print("hash(slice(1, slice(2, 3, 4), 5)) |", hash(slice(1, slice(2, 3, 4), 5)))
print("hash(slice(slice(1, 2, 0), (3, slice(4, 9, 8)), slice(0, slice(5, 6, 7), 1))) |",
      hash(slice(slice(1, 2, 0), (3, slice(4, 9, 8)), slice(0, slice(5, 6, 7), 1))))
print("hash(slice(1, slice(2, [], 3))) |", msg(lambda: hash(slice(1, slice(2, [], 3)))))
big = memoryview(b"x" * 1048576)
import time
t0 = time.perf_counter()
n = sum(hash(big[i:i + 1]) == hash(b"x") for i in range(2048))
print("2048 one-byte views of 1 MiB bytes hash as b'x' under 1 s |", n, time.perf_counter() - t0 < 1.0)
