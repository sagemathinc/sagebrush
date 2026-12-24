# Data whose sequences don't agree in shape, empty ones among them: what NumPy finds the shape to be, which error it
# raises (inhomogeneous, or an array that doesn't broadcast into the shape found), and what object data keeps whole;
# np.pad's constants into bool and object arrays; one slot of an object array assigned to.
import numpy as np


class Seq:
    def __init__(self, *x):
        self.x = x

    def __len__(self):
        return len(self.x)

    def __getitem__(self, i):
        return self.x[i]


class Own:
    def __init__(self, a):
        self.a = a

    def __array__(self, dtype=None, copy=None):
        return self.a if dtype is None else self.a.astype(dtype)


def show(v):
    if isinstance(v, np.ndarray):
        return "%s%s%s" % (v.dtype, v.shape, [show(x) for x in v.ravel().tolist()])
    if isinstance(v, (list, tuple)):
        return type(v).__name__ + str([show(x) for x in v])
    if type(v).__name__ in ("flatiter", "Seq", "Own"):
        return type(v).__name__
    return type(v).__name__ + " " + repr(v)


def run(name, f):
    try:
        print(name, show(f()))
    except Exception as e:
        print(name, type(e).__name__, e)


E = np.zeros
data = {
    "array, empty": lambda: [E((0, 2)), []],
    "empty, array": lambda: [[], E((0, 2))],
    "two widths": lambda: [E((0, 2)), E((0, 3))],
    "fewer dimensions": lambda: [E((0, 2, 2)), E((0, 2))],
    "more dimensions": lambda: [E((0,)), E((0, 2))],
    "empty, then another length": lambda: [E((0, 2)), [], E((2,))],
    "empty, then a flat": lambda: Seq(E((0, 2)), [], np.arange(2).flat),
    "a level down": lambda: [[E((0, 2)), []], [[], E((0, 2))]],
    "empties below": lambda: [[E((0, 2)), []], [[], []]],
    "a number beside": lambda: [[E((0, 2)), []], [[], 3]],
    "short and long": lambda: [[], [E((0, 2))]],
    "one of one": lambda: [E((1, 0, 2)), [[]]],
    "one of one, after": lambda: [[[]], E((1, 0, 2))],
    "one shape": lambda: [E((0, 2)), E((0, 2))],
    "ones cut": lambda: [np.ones((1, 1, 1)), [[2]]],
    "arrays in a class": lambda: Seq(np.ones((2, 2)), np.ones((2, 3))),
    "wide integers": lambda: [(2, np.int64(2**62 + 1)), [[1, 2]]],
    "own array last": lambda: [Seq([0], [3, [1]], [2]), [1], Own(np.ones((2, 2)))],
}
for name, d in data.items():
    for dt in (None, float, object):
        run("%s %s" % (name, dt), lambda: np.array(d(), dtype=dt))
    run(name + " objects", lambda: np.array([x.astype(object) if isinstance(x, np.ndarray) else x for x in d()]))
    run(name + " filled", lambda: np.full((2, 0, 2), d(), dtype=object))
for d in ([0, ([-4, [3]],)], [[1, 2], [Seq(1, 2), 3], [4]]):
    run("bytes", lambda: np.array(d, dtype="S2"))
    run("bytes, no copy", lambda: np.asarray(d, dtype="S2", copy=False))

for c in (np.uint64(2**64 - 1), (np.int64(2**62 + 1), 2**70), 2**70, 0.5, "", [None], ((0, 3),)):
    run("pad bool %r" % (c,), lambda: np.pad(np.ones(2, bool), 1, constant_values=c))
    run("pad object %r" % (c,), lambda: np.pad(np.ones(2, object), 1, constant_values=c))

zero = E((), object)
zero[()] = [1, 2]
values = {"0-d object": zero, "0-d": np.array(3), "one": np.array([3]), "one by one": np.array([[3]]), "two": np.arange(2),
          "flat": np.array([3]).flat, "list": [1, 2], "nested": [[5]], "class": Seq(1, 2), "own": Own(np.array([7])),
          "own 0-d": Own(np.array(7)), "range": range(2)}
for name, v in values.items():
    for key in (0, (0, ...), (..., 0), np.array(0), slice(None), ...):
        def assign():
            a = np.empty(2, object)
            a[key] = v
            return [a[0], a[1]]
        run("%s to %r" % (name, key), assign)
for v in ([[[5, 5]], Seq("a"), 3], [["a"], [["b"]], "c"], ["a", ["b"]]):
    def text():
        a = np.zeros((1, 2), "U3")
        a[...] = v
        return a
    run("text", text)
for d in ([np.arange(4).flat, {}, -4], [Own(np.arange(2)), {}, 1], [{}, -4], [[1, np.int64(2**62 + 1)], [[1, 2]]],
          [[Seq(Seq(3)), np.zeros((2, 3), object)], np.int64(2**62 + 1)]):
    for dt in (None, float, np.int32):
        run("full %s" % dt, lambda: np.full((1, 1), d, dtype=dt))
        run("array %s" % dt, lambda: np.array(d, dtype=dt))
for v in (3, "4", 2.5, None):
    run("full of an own object %r" % (v,), lambda: np.full(2, Own(np.array(v, dtype=object)), dtype=np.int64))
part = {"array, empty": lambda: [np.zeros((0, 2, 3)), []], "deep": lambda: [[5], [5, 6]], "deeper": lambda: [[[1, 2], [3]]],
        "ragged": lambda: [1, [2, 3], 4], "wide": lambda: [1, 2, 3], "class": lambda: [Seq(1, 2), Seq(1)],
        "own array": lambda: (Seq([0], Own(np.zeros((0, 0))), 3), (np.zeros(1), np.zeros(1)))}
for name, d in part.items():
    for shape in ((2,), (1, 2), (1, 1, 1)):
        for dt in (np.int64, float, "U3"):
            def write():
                a = np.zeros(shape, dt)
                a[...] = d()
                return a
            run("%s into %s %s" % (name, shape, dt), write)

# np.pad's constants for every axis into bool; integers past 2**53 into an object array
wide = np.uint64(2**64 - 1)
for c in (((wide,) * 2,) * 2, ((wide, 0), (0.5, 2**70)), ((0,), (wide,))):
    run("pad bool, two axes %r" % (c,), lambda: np.pad(np.zeros((2, 1), bool), 1, constant_values=c))
for v in (range(2**53, 2**53 + 2), Seq(2**60 + 1, 3), range(2)):
    run("full of wide integers", lambda: np.full((1, 2), v, dtype=object))
    run("full_like of wide integers", lambda: np.full_like(np.zeros((1, 2)), v, dtype=object))


# An exception of the data's own code comes out where NumPy's walk for the shape meets it, else the shape's error does
class Bad:
    def __init__(self, error):
        self.error = error

    def __array__(self, dtype=None, copy=None):
        raise self.error("mine")


class BadItems:
    def __init__(self, error):
        self.error = error

    def __len__(self):
        return 2

    def __getitem__(self, i):
        raise self.error("item")


class BadNumber:
    def __float__(self):
        raise ValueError("float")

    __int__ = __float__


places = {"after a deeper list": lambda b: [[1, 2], b], "before": lambda b: [b, [1, 2]], "inside, after": lambda b: [[1, 2], [b]],
          "inside, first": lambda b: [[b, 1], [1, 2]], "below": lambda b: [[[b]], 1], "after ragged": lambda b: [[1, 2], [1], b],
          "in a longer list": lambda b: [[1, 2], [b, 1, 1]], "after an array": lambda b: [np.zeros((2, 2)), b],
          "after an empty list": lambda b: [[], b], "alone": lambda b: b}
for name, d in places.items():
    for b in (Bad(TypeError), Bad(ValueError), Bad(KeyError), Bad(NotImplementedError), BadItems(TypeError), BadNumber()):
        for dt in (float, np.int8, "U3"):
            if dt == "U3" and isinstance(b, BadNumber):
                continue
            def row():
                a = np.zeros((2, 2), dt)
                a[0] = d(b)
                return a
            def whole():
                a = np.zeros((1, 2, 2), dt)
                a[...] = d(b)
                return a
            what = "%s %s %s" % (type(b).__name__, name, dt)
            run("row " + what, row)
            run("whole " + what, whole)
            run("array " + what, lambda: np.array(d(b), dtype=dt))
            run("no copy " + what, lambda: np.asarray(d(b), dtype=dt, copy=False))


# Lists shared many times over: refused at once for a part of few dimensions
for end in ([1, [2]], ["a", ["b"]], [1, 2]):
    y = end
    for _ in range(30):
        y = [y, y]
    for dt in (float, np.int64, np.int8, "U3"):
        def shared():
            a = np.zeros((2, 2), dt)
            a[...] = y
            return a
        run("shared lists %s" % dt, shared)
for v in ([[1, 2]], [[[1, 2]]], [[]], ([1], [2])):
    for dt in (float, np.int64, bool, "U3"):
        def nested():
            a = np.zeros((2, 2), dt)
            a[0] = v
            return a
        run("one level too many %r %s" % (v, dt), nested)
