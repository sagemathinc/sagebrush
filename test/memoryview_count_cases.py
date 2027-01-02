# memoryview.count and memoryview.index; the expected output is CPython 3.14's.
import array
import struct


def attempt(f, *a, **k):
    try:
        return f(*a, **k)
    except Exception as e:
        return f"{type(e).__name__}: {e}"


class Asks:
    """Equal to everything; it counts how often it is asked, and may do something then."""

    def __init__(self, do=None, answer=True):
        self.asked, self.do, self.answer = 0, do, answer

    def __eq__(self, other):
        self.asked += 1
        if self.do is not None:
            self.do()
        return self.answer


class Index:
    def __init__(self, n):
        self.n = n

    def __index__(self):
        return self.n


data = bytes([3, 200, 7, 3, 0, 3, 255, 7])
views = {
    "B": memoryview(data),
    "b": memoryview(data).cast("b"),
    "c": memoryview(data).cast("c"),
    "?": memoryview(b"\x00\x01\x01\x00").cast("?"),
    "h": memoryview(array.array("h", [5, -5, 300, 5])),
    "i": memoryview(array.array("i", [70000, -1, 70000, 2])),
    "Q": memoryview(array.array("Q", [2**64 - 1, 0, 2**63, 2**64 - 1])),
    "f": memoryview(array.array("f", [0.5, 0.1, -0.0, 0.5])),
    "d": memoryview(array.array("d", [1.5, 0.0, float("nan"), 1.5, -0.0])),
    "e": memoryview(struct.pack("4e", 0.5, 2.0, -0.0, 0.5)).cast("e"),
    "every other": memoryview(data)[::2],
    "backwards": memoryview(data)[::-1],
    "backwards i": memoryview(array.array("i", [1, 2, 3, 1, 2]))[4:0:-2],
    "part": memoryview(bytearray(b"abcabc"))[2:5],
    "empty": memoryview(b""),
    "empty part": memoryview(data)[5:2],
}
nan = float("nan")
values = [3, 3.0, True, 0, -56, 200, 255, 5, -5, 70000, 2**64 - 1, 2**64, 0.5, 0.1, 1.5, nan, b"\x03", b"\xc8", b"\x03\x03", bytearray(b"\x03"), "3", None, (3,), 3 + 0j, ord("c")]
for name, m in views.items():
    print("==", name, m.format, m.tolist())
    for v in values:
        print(repr(v), m.count(v), attempt(m.index, v))

m = views["B"]
print("== start and stop")
for args in [(3, 1), (3, 4), (3, 6), (3, 0, 0), (3, 1, 3), (3, 1, 4), (3, -3), (3, -2), (3, -100, 1), (3, 0, -3), (3, 1, -5), (3, 100), (3, 5, 2), (3, 0, 10**30), (3, -(10**30)),
             (7, 3, 8), (7, True), (3, Index(1)), (3, Index(4), Index(6)), (3, 1.0), (3, None), (3, 0, None), (3, "1"), (3, 0, 1, 2), ()]:
    print([a.n if isinstance(a, Index) else a for a in args], attempt(m.index, *args))
print(views["every other"].index(7, 2) if views["every other"].count(7) > 1 else "one", views["backwards"].index(3, 3), views["backwards"].index(3, 3, 5))
print(attempt(m.count), attempt(m.count, 1, 2), attempt(m.count, value=3), attempt(m.index, value=3), attempt(m.index, 3, start=1))

print("== how often the value is asked, and what it does")
a = Asks()
print(m.count(a), a.asked)
a = Asks()
print(m.index(a), a.asked, m.index(a, 5), a.asked)
a = Asks(answer=False)
print(m.count(a), a.asked, attempt(m.index, a), a.asked, attempt(m.index, a, 2, 4), a.asked)
a = Asks(answer=[])
print(m.count(a), attempt(m.index, a))
a = Asks(answer=[1])
print(m.count(a), attempt(m.index, a))
print(attempt(m.count, Asks(lambda: 1 // 0)), attempt(m.index, Asks(lambda: 1 // 0)))
b = bytearray(b"aaaa")
w = memoryview(b)


def write():
    b[3] = 0


print(w.count(Asks(write)), w.count(97), b)

print("== released, no dimension, more than one")
r = memoryview(b"abc")
r.release()
print(attempt(r.count, 97), attempt(r.index, 97), attempt(r.index), attempt(r.index, 97, "x"))
z = memoryview(b"\x05\x00\x00\x00").cast("i", [])
print(attempt(z.count, 5), attempt(z.index, 5))
for f in "count", "index":
    r = memoryview(bytearray(b"abc"))
    print(attempt(getattr(r, f), Asks(r.release, False)), attempt(len, r))
for s in memoryview(b"a"), memoryview(b"abab"):
    with s as t:
        print(t.count(97), t.index(97))
    print(attempt(s.count, 97))
print(m.count.__name__, m.index.__name__, hasattr(memoryview, "count"), hasattr(memoryview, "index"))
import collections.abc

print(isinstance(m, collections.abc.Sequence), collections.abc.Sequence.count(m, 3), collections.abc.Sequence.index(m, 3, 1))
