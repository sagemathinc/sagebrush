# np.fromiter's count, as NumPy's (#14614, from the NumPy differential fuzzer, #14608): -1 takes every item, n >= 0
# exactly the first n, pulling no more from the iterator, and a ValueError if it has fewer; any other negative count an
# empty array; count through operator.index. Each item is one element: the object type stores it as it is.
import operator
import numpy as np


def show(label, f):
    try:
        r = f()
        print(label, repr(r), r.dtype, r.shape)
    except Exception as e:
        print(label, type(e).__name__, e)


# (the fuzzer's repro: [0], not [0 1 2])
show("repro", lambda: np.fromiter(range(3), dtype=np.int64, count=1))
for c in [-1, 0, 1, 2, 3, 4, 10, -2, -5, -2 ** 63, True, False, np.int64(2), np.int8(-1), np.uint8(1),
          1.0, 1.5, -1.0, "1", None, np.bool_(True), 2 ** 63]:
    show("range(3) count=%r" % (c,), lambda: np.fromiter(range(3), dtype=np.int64, count=c))


class Two:
    def __index__(self):
        return 2


show("count __index__", lambda: np.fromiter(range(5), int, Two()))
show("count operator.index", lambda: np.fromiter(range(5), int, operator.index(3)))
for c in [-1, 0, 1, -3]:
    show("empty count=%d" % c, lambda: np.fromiter([], float, c))


# (how many items each count pulls from a generator: its state afterwards)
def gen(n, log):
    for i in range(n):
        log.append(i)
        yield i


for c in [-1, 0, 1, 2, 3, 4, 5, 6, 9, -2, -7]:
    log = []
    g = gen(5, log)
    try:
        out = np.fromiter(g, dtype=int, count=c).tolist()
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    pulled = list(log)
    print("generator count=%d" % c, out, "pulled", pulled, "rest", list(g))
for c in [0, 1, 3, 7]:
    it = iter(range(10))
    print("iterator count=%d" % c, np.fromiter(it, float, c), "next", next(it))
it = iter(range(10))
print("islice-like twice", np.fromiter(it, int, 2), np.fromiter(it, int, 3), list(it))
it = iter([1, 2])
try:
    np.fromiter(it, float, 5)
except ValueError as e:
    print("short", e, list(it))


def raises_after_one():
    yield 1
    raise KeyError("k")


for c in [1, 2, -1, 0]:
    show("raises after one count=%d" % c, lambda: np.fromiter(raises_after_one(), int, c))

# (dtype is required; None is float64; the parameters' names and like)
show("no dtype", lambda: np.fromiter(range(3)))
show("no dtype, count", lambda: np.fromiter(range(3), count=1))
show("no iter", lambda: np.fromiter(dtype=float))
show("dtype None", lambda: np.fromiter(range(3), None))
show("dtype None count", lambda: np.fromiter(range(3), None, 2))
show("positional", lambda: np.fromiter(range(4), "int32", 2))
show("keywords", lambda: np.fromiter(iter=range(4), dtype="f4", count=3))
show("keyword count", lambda: np.fromiter(range(4), count=2, dtype=float))
show("like", lambda: np.fromiter(range(3), int, 1, like=None))
show("bad dtype", lambda: np.fromiter(range(2), "zz"))
# (the checks' order: dtype, count, the iterable, an unsized string type)
show("order dtype/count", lambda: np.fromiter(5, "zz", 1.5))
show("order count/iter", lambda: np.fromiter(5, float, 1.5))
show("order iter count -2", lambda: np.fromiter(5, float, -2))
show("order iter/str", lambda: np.fromiter(5, "U"))
show("order count/str", lambda: np.fromiter(range(3), "U", 1.5))

# (other numeric types, with count)
show("complex", lambda: np.fromiter([1, 2j, 3], complex, 2))
show("float32", lambda: np.fromiter([1.5, 2.5, 3.5], np.float32, 2))
show("bool", lambda: np.fromiter([0, 3, 0], bool, 2))
show("uint8", lambda: np.fromiter(iter([1, 2, 3]), np.uint8, 3))
show("float to int", lambda: np.fromiter([1.7, -2.5, 9.9], int, 2))
show("None to float", lambda: np.fromiter([None, 1], float))
show("generator", lambda: np.fromiter((x * x for x in range(6)), float, 4))
show("set", lambda: np.fromiter({7}, int, 1))
show("ndarray", lambda: np.fromiter(np.arange(6), float, 3))
show("0-d array items", lambda: np.fromiter([np.array(4), np.float64(2)], int))
show("not iterable", lambda: np.fromiter(5, float))
show("not iterable count", lambda: np.fromiter(5, float, 2))

# (a sequence item is no dimension: NumPy's error for each type, the truth of it for bool)
for d in [int, np.int8, float, np.float32, complex, "U2", bool]:
    for v in [(1,), [1, 2], (), np.array([3])]:
        show("sequence item %s %r" % (np.dtype(d), v), lambda: np.fromiter([v], d))
show("sequence after count", lambda: np.fromiter([1, 2, (3,)], int, 2))

# (object: each item as it is, count honoured, a short iterator refused)
show("object", lambda: np.fromiter([1, "a", None, [1]], object))
show("object count", lambda: np.fromiter([1, "a", None, [1]], object, 2))
show("object short", lambda: np.fromiter([1, "a"], object, 3))
show("object equal tuples", lambda: np.fromiter([(1, 2), (3, 4)], object))
show("object equal lists count", lambda: np.fromiter([[1, 2], [3, 4], [5, 6]], object, 2))
show("object ragged", lambda: np.fromiter(iter([(1, 2), (3,)]), object))
show("object arrays", lambda: np.fromiter([np.arange(2), np.arange(2)], object, 2))
show("object empty", lambda: np.fromiter([], object))
show("object count 0", lambda: np.fromiter("abc", object, 0))
show("object negative", lambda: np.fromiter(iter([1, 2]), object, -3))

# (strings: a sized type, count honoured; an unsized one refused)
show("U3", lambda: np.fromiter(["ab", "cde"], "U3"))
show("U3 count", lambda: np.fromiter(["ab", "cde", "f"], "U3", 2))
show("U3 truncates", lambda: np.fromiter(["abcd", 5], "U3"))
show("U1 of a string", lambda: np.fromiter("abc", "U1", 2))
show("U1 of a dict", lambda: np.fromiter({"a": 1, "b": 2}, "U1"))
show("U short", lambda: np.fromiter(["a"], "U2", 2))
for d in ["U", "U0", str, np.str_]:
    show("unsized %r" % (d,), lambda: np.fromiter(["a"], d))
    show("unsized %r count" % (d,), lambda: np.fromiter(["a"], d, 1))
show("unsized empty", lambda: np.fromiter([], "U"))
show("strings to int", lambda: np.fromiter(["12", "3"], int, 1))
show("strings to float", lambda: np.fromiter(["1.5", "2"], float))


# (Codex review of fb649c5e) the iterator made once, and only its __next__ used after
class LogIter:
    def __init__(self):
        self.log = []

    def __iter__(self):
        self.log.append("start")
        return self

    def __next__(self):
        raise StopIteration


x = LogIter()
show("iter once", lambda: np.fromiter(x, int))
print("iter once log", x.log)


class Cursor:
    def __init__(self):
        self.i = iter([1, 2])

    def __next__(self):
        return next(self.i)


class Source:
    def __iter__(self):
        return Cursor()


show("cursor without __iter__", lambda: np.fromiter(Source(), int))
show("cursor without __iter__ count", lambda: np.fromiter(Source(), int, 1))


# (a negative count: the iterable's own length hint, and its errors, as NumPy's)
class Rows:
    def __init__(self, n):
        self.n, self.log = n, []

    def __iter__(self):
        self.log.append("iter")
        return iter([1])

    def __len__(self):
        self.log.append("len")
        if isinstance(self.n, Exception):
            raise self.n
        return self.n


for c in [-1, -2, 0, 1, 2]:
    r = Rows(ValueError("no length"))
    show("length error count=%d" % c, lambda: np.fromiter(r, int, c))
    print("length error count=%d log" % c, r.log)
for n in [-5, 1, 2 ** 60, 2 ** 62]:
    r = Rows(n)
    show("length %d" % n, lambda: np.fromiter(r, int))
    show("length %d count=-2" % n, lambda: np.fromiter(r, int, -2))
    print("length %d log" % n, r.log)
show("length 2**60 object", lambda: np.fromiter(Rows(2 ** 60), object))
show("length 2**60 U", lambda: np.fromiter(Rows(2 ** 60), "U"))


class Hint:
    def __iter__(self):
        return iter([1, 2])

    def __length_hint__(self):
        return 2 ** 70


show("length hint 2**70", lambda: np.fromiter(Hint(), int))


# (each item converted as it is pulled: a later change to it doesn't reach the result)
def mutating():
    x = []
    yield x
    x.append(1)
    yield x


show("mutated list bool", lambda: np.fromiter(mutating(), bool, 2))
print("mutated list object", np.fromiter(mutating(), object, 2).tolist())


def mutating_array():
    a = np.array([1.5])
    yield a.reshape(())
    a[0] = 9
    yield a.reshape(())


show("mutated 0-d array", lambda: np.fromiter(mutating_array(), float))

# (a bad item: its error, the items after it not pulled)
for d, items in [(int, [[1], 9]), (int, ["x", 1, 2]), (float, ["5", "x", 3]), (np.uint8, [1, -1, 3]),
                 (np.int8, [999, [1]]), (np.int64, [1, 2 ** 70, 3]), (int, [1, (2,), 3])]:
    for c in [-1, len(items)]:
        it = iter(items)
        show("bad item %s %r count=%d" % (np.dtype(d), items, c), lambda: np.fromiter(it, d, c))
        print("  rest", list(it))
show("sequence before short", lambda: np.fromiter([[1]], int, 2))
show("overflow before sequence", lambda: np.fromiter([999, [1]], np.int8, 2))

# (a sequence item is no dimension, and NumPy's error is the sequence's, not its contents')
for d in [int, np.int8, float, complex, "U3", "U20", bool, object]:
    for v in [range(2), range(0), [[999]], [[1]], np.array([[1]]), np.arange(2), np.array([])]:
        show("sequence %s %r" % (np.dtype(d), v), lambda: np.fromiter([v], d, 1))

# (bool: the truth of each item, alone)
show("bool str and list", lambda: np.fromiter(["a", []], bool, 2))
show("bool str and 0", lambda: np.fromiter(["a", 0], bool))
show("bool strings", lambda: np.fromiter(["", "False", "0", "a"], bool))
show("bool misc", lambda: np.fromiter([None, (), (0,), {}, {1: 2}, 0.0, np.float64(0.5), np.array(0)], bool))

# (count: an array of more than none dimension refused, before anything is pulled)
for c in [np.array([1]), np.array([[1]]), np.array([1, 2]), np.array(1), np.array(2, np.uint8)]:
    it = iter([10, 20])
    show("count %r" % (c,), lambda: np.fromiter(it, int, c))
    print("  rest", list(it))

# (an impossible size: NumPy's error before any item is pulled)
for d, c in [(np.int64, 2 ** 60), (np.int64, 2 ** 63 - 1), (object, 2 ** 61), ("U4", 2 ** 62), (np.int64, 2 ** 62)]:
    it = iter([8, 9])
    show("too big %s %d" % (np.dtype(d), c), lambda: np.fromiter(it, d, c))
    print("  rest", list(it))
show("too big not iterable", lambda: np.fromiter(5, int, 2 ** 62))
show("too big unsized", lambda: np.fromiter([1], "U", 2 ** 62))


# (like: None or an array goes on as without it; an object with __array_function__ is asked; anything else refused)
class Handles:
    def __array_function__(self, func, types, args, kwargs):
        return ("handled", func is np.fromiter, [t.__name__ for t in types], args, kwargs)


class Declines:
    def __array_function__(self, func, types, args, kwargs):
        return NotImplemented


class OnInstance:
    pass


inst = OnInstance()
inst.__array_function__ = lambda *a: "instance"
for name, like in [("None", None), ("array", np.zeros(2)), ("0-d array", np.array(1)), ("int", 1), ("list", [1]),
                   ("float64", np.float64(1)), ("instance attribute", inst), ("declines", Declines())]:
    show("like %s" % name, lambda: np.fromiter([1, 2], int, like=like))
for label, f in [("like handles", lambda: np.fromiter([1, 2], int, like=Handles())),
                 ("like handles count", lambda: np.fromiter([1, 2], int, 1, like=Handles())),
                 ("like handles not iterable", lambda: np.fromiter(5, int, -1, like=Handles())),
                 ("like handles unsized", lambda: np.fromiter([1], "U", 2 ** 62, like=Handles())),
                 ("like handles dtype None", lambda: np.fromiter([1], None, like=Handles()))]:
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, e)
show("like int bad dtype", lambda: np.fromiter(5, "zz", 1.5, like=1))
show("like handles bad count", lambda: np.fromiter(5, int, 1.5, like=Handles()))
show("like handles count array", lambda: np.fromiter([1], int, np.array([1]), like=Handles()))
show("like handles no dtype", lambda: np.fromiter([1], like=Handles()))


# (each item converted alone, as NumPy's: a string into a number by Python's int, float or complex, with its error;
# a 0-d array by its value; anything into a string type by its str)
for d in [int, np.int8, float, np.float32, complex]:
    for v in [" 12 ", "1_0", "0x10", "+5", "1e3", "inf", " 1.5 ", "-0", "300", "1+2j", "", "bad", b" 7 ", b"1e3", b"x",
              np.str_("4"), np.array("3"), np.array("x"), np.array(2.5), "99999999999999999999"]:
        show("string item %s %r" % (np.dtype(d), v), lambda: np.fromiter([v], d))
for v in [None, {}, {1: 2}, set(), b"12", bytearray(b"ab"), 1.5, 1e16, 1j, -0.0, True, 2 ** 70, np.float32(0.1),
          np.int8(5), np.True_, np.str_("ab"), np.array(2.5, np.float32)]:
    show("string type item %r" % (v,), lambda: np.fromiter([v], "U12"))
show("bool complex and mapping", lambda: np.fromiter([1j, 0j, {}, {1: 2}], bool))
show("scalars of the type", lambda: np.fromiter([np.float64(1.5), 2, np.float64(-0.0)], float))
show("scalars of another type", lambda: np.fromiter([np.float32(0.1), np.int8(3)], float))


class FloatHint:
    def __iter__(self):
        return iter([1, 2])

    def __length_hint__(self):
        return 2.5


show("length hint float", lambda: np.fromiter(FloatHint(), int))
# eval by map: the caller is the code that calls fromiter, C code in NumPy
xx = 42
print(np.fromiter(map(eval, ["xx", "xx + 1"]), float).tolist())
