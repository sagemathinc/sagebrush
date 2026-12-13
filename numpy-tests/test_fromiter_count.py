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
