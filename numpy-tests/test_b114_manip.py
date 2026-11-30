import warnings
import numpy as np

# Array manipulation as NumPy 2.5.1 gives it: take and put (a copy, never a view; bool indices as 1 and 0; out=,
# mode=), take_along_axis and put_along_axis, concatenate's and stack's checks (shapes, out=, dtype=, casting=, weak
# Python scalars with axis=None), the split family, searchsorted's order and checks, unique's equal_nan, stable sorts
# with signed zeros, sort's descending= and kind checks, partition and argpartition, and reshape/transpose arguments.
# A partition's order inside each part may vary, so only what NumPy promises of it is printed.

n = float("nan")


def rep(r):
    if isinstance(r, (tuple, list)):
        return type(r).__name__ + "(" + ", ".join(rep(x) for x in r) + ")"
    if isinstance(r, np.ndarray):
        return "arr[%s %s %r]" % (r.dtype, r.shape, r.tolist())
    if isinstance(r, np.generic):
        return "%s(%r)" % (r.dtype, r.item())
    return repr(r)


def show(label, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            s = rep(f())
        except Exception as e:
            s = "%s: %s" % (type(e).__name__, e)
    print(label, "->", s, [(x.category.__name__, str(x.message)) for x in w] or "")


def after(f, a):
    # (the result or error, then the array f may have changed)
    def g():
        try:
            r = f(a)
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, e)
        return r, a
    return g


# take
a = np.array([[1, 2]])
b = np.take(a, 0, axis=0)
b[0] = 9
print("take copies:", a.tolist(), b.tolist())
c = np.arange(8).reshape(4, 2).T
d = np.take(c, 1, axis=0)
d[...] = -1
print("take copies (strided):", c.tolist())
show("take bool", lambda: np.take([8, 9], [True, False]))
show("take bool scalar", lambda: np.take([8, 9], True))
show("take empty list", lambda: np.take([8], []))
show("take float list", lambda: np.take([8, 9], [1.5]))
show("take float array", lambda: np.take([8, 9], np.array([1.5])))
show("take float 0-d", lambda: np.take([8, 9], np.array(1.5)))
show("take np.float64", lambda: np.take([8, 9], np.float64(1.7)))
show("take np.float32", lambda: np.take([8, 9], np.float32(1.7)))
show("take str index", lambda: np.take([1, 2], ["1"]))
show("take uint64", lambda: np.take([1, 2], np.array([1], np.uint64)))
show("take nested", lambda: np.take([[1, 2], [3, 4]], [[0, 1], [1, 1]], axis=0))
show("take 0-d axis", lambda: np.take(np.array(4), [0, 0], axis=-1))
show("take 0-d axis 1", lambda: np.take(np.array(4), 0, axis=1))
show("take 0-d", lambda: np.take(np.array(4), 0))
show("take str", lambda: np.take(np.array(["ab", "c"]), [1, 0]))
show("take object", lambda: np.take(np.array([1, "a"], dtype=object), [1]))
show("take complex", lambda: np.take(np.array([1j, 2]), [1]))
show("take float32", lambda: np.take(np.array([1, 2], np.float32), 1))
o = np.zeros(1, int)
show("method take out", lambda: (np.array([4]).take([0], out=o) is o, o))
show("take out", lambda: np.take([2, 3], [0], out=np.zeros(1, dtype=int)))
show("take out float", lambda: np.array([[1, 2]]).take([0], out=np.zeros(1)))
show("take out int from float", lambda: np.array([1.5]).take([0], out=np.zeros(1, int)))
show("take out int32", lambda: np.array([1, 2]).take([0], out=np.zeros(1, np.int32)))
show("take out shape", lambda: np.array([1, 2]).take([0], out=np.zeros(2, int)))
show("take out 0-d", lambda: np.array([1, 2]).take(0, out=np.zeros((), int)))
show("take out list", lambda: np.array([1, 2]).take([0], out=[0]))
for mode in ["clip", "wrap", "raise", None, 0, 1, 2, b"clip", "invalid", "c", "RAISE", "", 1.5]:
    show("take mode %r" % (mode,), lambda: np.array([1, 2, 3]).take([5, -7, 1], mode=mode))
show("take mode function", lambda: np.take([2, 3], [-1, 2], mode="clip"))
show("take mode wrap", lambda: np.array([2, 3]).take([2, -3], mode="wrap"))
show("take oob", lambda: np.take([1, 2, 3], [3]))
show("take oob negative", lambda: np.take([1, 2, 3], [-4]))
show("take oob axis 1", lambda: np.take([[1, 2]], [5], axis=1))
show("take empty axis", lambda: np.take([], [0]))
show("take empty axis clip", lambda: np.take(np.zeros(0), [0], mode="clip"))
show("take empty from empty", lambda: np.take(np.zeros(0), []))
show("take axis float", lambda: np.take([1], [0], axis=0.0))
show("take axis bool", lambda: np.take([1], [0], axis=True))
show("take axis out of range", lambda: np.take([1], [0], axis=1))
show("take big index", lambda: np.take([1, 2], [2 ** 63]))

# put
show("put", after(lambda x: np.put(x, [0, 2], [7, 8, 9]), np.arange(4)))
show("put repeats values", after(lambda x: np.put(x, [0, 1, 2, 3], [7, 8]), np.arange(4)))
show("put 2-d", after(lambda x: np.put(x, [0, 3], [7, 8]), np.arange(4).reshape(2, 2)))
show("put wrap", after(lambda x: np.put(x, [5, -6], [7, 8], mode="wrap"), np.arange(4)))
show("put clip", after(lambda x: np.put(x, [5, -6], [7, 8], mode="clip"), np.arange(4)))
show("put raise", after(lambda x: np.put(x, [0, 5], [7, 8]), np.arange(4)))
show("put raise strided", after(lambda x: np.put(x, [0, 5], [7, 8]), np.arange(4).reshape(2, 2).T))
show("put strided", after(lambda x: np.put(x.T, [1], [9]), np.arange(4).reshape(2, 2)))
show("put negative", after(lambda x: np.put(x, [-1], [7]), np.arange(4)))
show("put float into int", after(lambda x: np.put(x, [0], [7.9]), np.arange(4)))
show("put no values", after(lambda x: np.put(x, [0], []), np.arange(4)))
show("put no indices", after(lambda x: np.put(x, [], [1]), np.arange(4)))
show("put duplicates", after(lambda x: np.put(x, [0, 0], [7, 8]), np.arange(4)))
show("put bool index", after(lambda x: np.put(x, [True], [7]), np.arange(4)))
show("put float index", after(lambda x: np.put(x, [1.5], [7]), np.arange(4)))
show("put float array index", after(lambda x: np.put(x, np.array([1.5]), [7]), np.arange(4)))
show("put np.float64 index", after(lambda x: np.put(x, np.float64(1.7), [7]), np.arange(4)))
show("put into empty", after(lambda x: np.put(x, [0], [1]), np.zeros(0)))
show("put nothing into empty", after(lambda x: np.put(x, [], [1]), np.zeros(0)))
show("put bad mode", after(lambda x: np.put(x, [0], [1], mode="x"), np.arange(4)))
show("put str", after(lambda x: np.put(x, [1], ["zz"]), np.array(["a", "b"])))
show("put scalar value", after(lambda x: np.put(x, [1, 2], 5), np.arange(4)))
show("put overflow", after(lambda x: np.put(x, [1], [300]), np.arange(4, dtype=np.int8)))
show("put list", lambda: np.put([1, 2], [0], [3]))
show("put read-only", lambda: np.put(np.broadcast_to(np.arange(2), (2,)), [0], [3]))
show("method put", after(lambda x: x.put([1], [9]), np.arange(4)))
show("method put keywords", after(lambda x: x.put(indices=[1], values=[9], mode="clip"), np.arange(4)))

# take_along_axis, put_along_axis
x = np.array([[10, 30, 20], [60, 40, 50]])
show("take_along_axis", lambda: np.take_along_axis(x, np.array([[0], [1]]), axis=1))
show("take_along_axis default", lambda: np.take_along_axis(x, np.array([[0], [1]])))
show("take_along_axis None", lambda: np.take_along_axis(x, np.array([5, 0]), axis=None))
show("take_along_axis None 2-d", lambda: np.take_along_axis(x, np.array([[5, 0]]), axis=None))
show("take_along_axis bool", lambda: np.take_along_axis(x, np.array([[True]]), axis=1))
show("take_along_axis rank", lambda: np.take_along_axis(x, np.array([1]), axis=1))
show("take_along_axis broadcast", lambda: np.take_along_axis(x, np.array([[2, 0]]), axis=1))
show("take_along_axis argsort", lambda: np.take_along_axis(x, np.argsort(x, axis=1), axis=1))
show("take_along_axis axis", lambda: np.take_along_axis(x, np.array([[3]]), axis=2))
show("put_along_axis", after(lambda y: np.put_along_axis(y, np.array([[1], [0]]), 99, axis=1), x.copy()))
show("put_along_axis None", after(lambda y: np.put_along_axis(y, np.array([4]), 7, axis=None), x.copy()))
show("put_along_axis None strided", after(lambda y: np.put_along_axis(y, np.array([1]), 7, axis=None), x.copy().T))
show("put_along_axis values", after(lambda y: np.put_along_axis(y, np.array([[1], [0]]), [[5], [6]], axis=0), x.copy()))
show("put_along_axis float", after(lambda y: np.put_along_axis(y, np.array([[1], [0]]), 1.7, axis=1), x.copy()))

# concatenate
show("concat shape", lambda: np.concatenate([[[1], [2]], [[3]]], axis=1))
show("concat shape str", lambda: np.concatenate([[["a"], ["b"]], [["c"]]], axis=1))
show("concat shape axis 0", lambda: np.concatenate([[[1, 2]], [[3]]], axis=0))
show("concat rank", lambda: np.concatenate([[1], [2], [[3]]]))
show("concat third", lambda: np.concatenate([[[1, 2]], [[3, 4]], [[3]]]))
show("concat 0-d", lambda: np.concatenate([np.array(1), np.array(2)]))
show("concat none", lambda: np.concatenate([]))
show("concat iterator", lambda: np.concatenate(iter(([1], [2]))))
show("concat array", lambda: np.concatenate(np.array([[1, 2], [3, 4]])))
show("concat axis bool", lambda: np.concatenate([[[1, 2]], [[3, 4]]], axis=True))
show("concat axis float", lambda: np.concatenate([[1]], axis=1.0))
show("concat axis large", lambda: np.concatenate([[1]], axis=2 ** 40))
show("concat out and dtype", lambda: np.concatenate([[1]], out=np.zeros(1), dtype="float64"))
show("concat casting bad", lambda: np.concatenate([[1]], casting="bad"))
show("concat casting None", lambda: np.concatenate([[1]], casting=None))
for casting in ["no", "equiv", "safe", "same_kind", "unsafe"]:
    show("concat casting " + casting, lambda: np.concatenate([np.array([1], np.int32), np.array([2.0])], casting=casting))
    show("concat dtype casting " + casting, lambda: np.concatenate([np.array([1.5])], dtype=np.int64, casting=casting))
show("concat casting no same", lambda: np.concatenate([np.array([1]), np.array([2])], casting="no"))
show("concat dtype", lambda: np.concatenate([[1.5]], dtype="int64"))
show("concat dtype float32", lambda: np.concatenate([np.array([1.5]), [2]], dtype=np.float32))
show("concat dtype complex", lambda: np.concatenate([np.array([1j])], dtype=float))
show("concat dtype complex unsafe", lambda: np.concatenate([np.array([1j])], dtype=float, casting="unsafe"))
show("concat dtype U16", lambda: np.concatenate([np.array([True]), np.array([2])], dtype="U16"))
show("concat dtype U", lambda: np.concatenate([np.array([1.5]), np.array([2])], dtype="U"))
show("concat dtype U2", lambda: np.concatenate([np.array(["abc"])], dtype="U2"))
show("concat dtype str to int", lambda: np.concatenate([np.array(["1"])], dtype=int))
show("concat dtype str to int unsafe", lambda: np.concatenate([np.array(["1"])], dtype=int, casting="unsafe"))
show("concat dtype object", lambda: np.concatenate([[1], [2.5]], dtype=object))
show("concat flat dtype", lambda: np.concatenate([[1.5]], axis=None, dtype=int))
o = np.full((1, 2), 9)
show("concat out rank", after(lambda y: np.concatenate([[1, 2]], out=y), o))
show("concat out shape", lambda: np.concatenate([[1, 2]], out=np.zeros(3, int)))
show("concat out dtype", after(lambda y: np.concatenate([[1.5]], out=y), np.full(1, 9)))
show("concat out partial", after(lambda y: np.concatenate([[1], [2.5]], out=y), np.full(2, 9)))
show("concat out unsafe", lambda: np.concatenate([[1.5]], out=np.zeros(1, int), casting="unsafe"))
show("concat out", after(lambda y: np.concatenate([[1], [2]], out=y) is y, np.zeros(2)))
show("concat out list", lambda: np.concatenate([[1], [2]], out=[0, 0]))
show("concat out U16", lambda: np.concatenate([np.array([True]), np.array([2])], out=np.zeros(2, "U16")))
show("concat out U16 signs", lambda: np.concatenate([np.array([-1]), np.array([1], np.uint64)], out=np.zeros(2, "U16")))
show("concat flat out", lambda: np.concatenate([[[1, 2]], [3]], axis=None, out=np.zeros(3)))
show("concat flat out 2-d", lambda: np.concatenate([[[1, 2]], [3]], axis=None, out=np.zeros((1, 3))))
show("concat flat out size", lambda: np.concatenate([[1.5]], axis=None, out=np.zeros(2)))
show("concat weak int8", lambda: np.concatenate([np.array(1, dtype="int8"), 2], axis=None))
show("concat weak int8 128", lambda: np.concatenate([np.array(1, dtype="int8"), 128], axis=None))
show("concat weak int8 huge", lambda: np.concatenate([np.array(1, dtype="int8"), 2 ** 70], axis=None))
show("concat weak float32", lambda: np.concatenate([np.float32(1), 2 ** 24 + 1], axis=None))
show("concat weak float32 0.1", lambda: np.concatenate([np.float32(1), 0.1], axis=None))
show("concat weak complex", lambda: np.concatenate([np.float32(1), 1j], axis=None))
show("concat weak uint8", lambda: np.concatenate([np.array([1], np.uint8), -1], axis=None))
show("concat weak bool", lambda: np.concatenate([np.array([True]), 2], axis=None))
show("concat weak only", lambda: np.concatenate([1, 2.5], axis=None))
show("concat list not weak", lambda: np.concatenate([np.array([1], dtype="int8"), [200]], axis=None))
show("concat list axis 0", lambda: np.concatenate([np.array([1], dtype="int8"), [2]], axis=0))
show("concat 0-d axis 0", lambda: np.concatenate([np.array([1], dtype="int8"), 2], axis=0))
show("concat str bool", lambda: np.concatenate([np.array(["a"]), np.array([True])]))
show("concat alias", lambda: np.concat([[1]], casting="safe"))

# stack and friends
o = np.full((1, 1), 9)
show("stack out", after(lambda y: np.stack([[2]], out=y) is y, o))
show("stack out rank", lambda: np.stack([[2]], out=np.zeros((1,), int)))
show("stack out dtype", lambda: np.stack([[2.5]], out=np.zeros((1, 1), int)))
show("stack dtype", lambda: np.stack([[2]], dtype="float32"))
show("stack dtype and out", lambda: np.stack([[2]], dtype="float32", out=np.zeros((1, 1))))
show("stack dtype cast", lambda: np.stack([[2.5]], dtype=int))
show("stack dtype unsafe", lambda: np.stack([[2.5]], dtype=int, casting="unsafe"))
show("stack casting", lambda: np.stack([[2]], casting="safe"))
show("stack iterator", lambda: np.stack(iter(([1], [2]))))
show("stack none", lambda: np.stack([]))
show("stack shapes", lambda: np.stack([[1], [1, 2]]))
show("stack axis", lambda: np.stack([[1], [2]], axis=2))
show("stack axis float", lambda: np.stack([[1], [2]], axis=1.0))
show("stack axis -1", lambda: np.stack([[1, 2], [3, 4]], axis=-1))
show("stack weak", lambda: np.stack([np.float32(1), 2 ** 24 + 1]))
show("vstack casting", lambda: np.vstack([[1]], casting="safe"))
show("vstack dtype", lambda: np.vstack([[1.5]], dtype=int))
show("vstack iterator", lambda: np.vstack(iter([[1]])))
show("vstack", lambda: np.vstack([[1, 2], [3, 4]]))
show("hstack casting", lambda: np.hstack([[1]], casting="safe"))
show("hstack dtype", lambda: np.hstack([[1.5]], dtype=int))
show("hstack 2-d", lambda: np.hstack([[[1], [2]], [[3], [4]]]))
show("hstack iterator", lambda: np.hstack(iter([[1]])))
show("dstack", lambda: np.dstack([[1], [2]]))
show("column_stack", lambda: np.column_stack([[1, 2], [3, 4]]))

# splitting
r = np.arange(6)
show("split -1", lambda: np.split(np.array([1]), -1))
show("array_split 0", lambda: np.array_split(np.array([1]), 0))
show("split 2.0", lambda: np.split(np.array([1, 2]), 2.0))
show("split 2.5", lambda: np.split(np.array([1, 2]), 2.5))
show("array_split 2.5", lambda: np.array_split(np.array([1, 2, 3]), 2.5))
show("split 0-d sections", lambda: np.split(np.array([1, 2]), np.array(2)))
show("split np.int64", lambda: np.split(np.array([1, 2]), np.int64(2)))
show("split uneven", lambda: np.split(r, 4))
show("split indices", lambda: np.split(r, [2, 4]))
show("split indices out of range", lambda: np.split(r, [-2, 10]))
show("split indices reversed", lambda: np.split(r, [4, 2]))
show("split index array", lambda: np.split(r, np.array([2, 4])))
show("split no indices", lambda: np.split(r, []))
show("split axis 1", lambda: np.split(np.arange(6).reshape(2, 3), 3, axis=1))
show("split list", lambda: np.split([1, 2], 2))
show("array_split list", lambda: np.array_split([1, 2, 3], 2))
show("array_split 5 of 3", lambda: np.array_split(np.arange(3), 5))
show("vsplit 1-d", lambda: np.vsplit([1], 1))
show("vsplit", lambda: np.vsplit(np.arange(4).reshape(2, 2), 2))
show("hsplit 0-d", lambda: np.hsplit(1, 1))
show("hsplit 1-d", lambda: np.hsplit(np.arange(4), 2))
show("hsplit 2-d", lambda: np.hsplit(np.arange(4).reshape(2, 2), [1]))
show("dsplit", lambda: np.dsplit(np.array([[[1, 2]]]), 2))
show("dsplit 2-d", lambda: np.dsplit(np.array([[1, 2]]), 2))
show("dsplit uneven", lambda: np.dsplit(np.array([[[1, 2, 3]]]), 2))
s = np.split(r, 2)
s[0][0] = 99
print("split views:", r.tolist())

# searchsorted
show("search nan", lambda: np.searchsorted([1.0, n], n))
show("search right nan", lambda: np.searchsorted([1.0, n], 2.0, side="right"))
show("search nans", lambda: np.searchsorted([1.0, 2.0, n, n], [n, 2, 5]))
show("search nans right", lambda: np.searchsorted([1.0, 2.0, n], [n, 2, 5], side="right"))
show("search complex", lambda: np.searchsorted([1j], 0j))
show("search complex order", lambda: np.searchsorted([1j, 1 + 0j, 1 + 1j], [0j, 1, 1 + 2j, complex(n, 0)]))
show("search str number", lambda: np.searchsorted([1, 2], "3"))
show("search str", lambda: np.searchsorted(np.array(["a", "c"]), "b"))
show("search int8 wide", lambda: np.searchsorted(np.array([1, 2], np.int8), 1000))
show("search bool", lambda: np.searchsorted([False, True], True))
show("search object", lambda: np.searchsorted(np.array([1, 2, 3], dtype=object), 2))
show("search 2-d keys", lambda: np.searchsorted([1, 2, 3], [[0, 2], [3, 4]]))
show("search 0-d key", lambda: np.searchsorted([1, 2, 3], np.array(2)))
show("search no keys", lambda: np.searchsorted([1, 2, 3], []))
show("search 0-d", lambda: np.searchsorted(1, 1))
show("search 2-d", lambda: np.searchsorted([[1]], 1))
show("search method", lambda: np.array([1, 2, 3]).searchsorted(2, "right"))
show("search sorted keys", lambda: np.searchsorted(np.arange(0.0, 50.0, 0.5), np.arange(-3.0, 60.0, 0.75)))
for side in ["left", "right", "L", "lef", None, 1, b"right", "", "invalid"]:
    show("search side %r" % (side,), lambda: np.searchsorted([1, 2], 1, side=side))
show("sorter", lambda: np.searchsorted([3, 1, 2], [0, 1, 2, 3, 4], sorter=[1, 2, 0]))
show("sorter right", lambda: np.searchsorted([3, 1, 2], [0, 1, 2, 3, 4], side="right", sorter=np.array([1, 2, 0])))
show("sorter size", lambda: np.searchsorted([1, 2], 1, sorter=[0]))
show("sorter range", lambda: np.searchsorted([1, 2], 1, sorter=[-1, 0]))
show("sorter unread", lambda: np.searchsorted([1, 2, 3], [2], sorter=[0, 1, 7]))
show("sorter float", lambda: np.searchsorted([1], 1, sorter=[0.0]))
show("sorter bool", lambda: np.searchsorted([1, 2], 1, sorter=[True, False]))
show("sorter 0-d", lambda: np.searchsorted([1, 2], 1, sorter=0))
show("sorter 2-d", lambda: np.searchsorted([1, 2], 1, sorter=[[0, 1]]))
show("sorter uint8", lambda: np.searchsorted([1, 2], 1, sorter=np.array([0, 1], np.uint8)))

# unique
show("unique nan", lambda: np.unique([n, n], equal_nan=False))
show("unique nan default", lambda: np.unique([n, 1.0, n]))
show("unique nan axis", lambda: np.unique([n, n], axis=0, equal_nan=False))
show("unique nan counts", lambda: np.unique([n, n], return_counts=True, equal_nan=False))

# stable sorts and signed zeros
show("stable zeros", lambda: np.sort([0.0, -0.0], stable=True))
show("stable zeros float32", lambda: np.sort(np.array([0.0, -0.0], dtype="float32"), stable=True))
show("mergesort zeros", lambda: np.sort(np.array([0.0, -0.0, n, -0.0]), kind="mergesort"))
show("stable zeros 2-d", lambda: np.sort(np.array([[0.0, -0.0], [-0.0, 0.0]]), axis=0, stable=True))
for size in [63, 64, 65, 200]:
    z = np.resize(np.array([0.0, -0.0, n, 1.0, -np.inf, np.inf]), size)
    print(size, np.argsort(z, stable=True)[:18].tolist(), np.sort(z, stable=True)[:22].tolist())
    print(size, np.sort(z.astype(np.float32), kind="stable")[:22].tolist())

# sort keywords
show("sort descending", lambda: np.sort([1, 3, 2], descending=True))
show("argsort descending", lambda: np.argsort([1, 3, 2, 3], descending=True))
show("sort descending nan", lambda: np.sort([1.0, n, 2], descending=True))
show("argsort descending nan", lambda: np.argsort([1.0, n, 2, n], descending=True))
show("argsort descending complex", lambda: np.argsort(np.array([complex(1, n), complex(2, n), complex(n, 1), complex(n, 3), 0, 3, 1j]), descending=True))
show("sort descending 2-d", lambda: np.sort([[1, 3], [4, 2]], axis=0, descending=True))
show("sort descending None", lambda: np.sort([[3, 1], [2, 4]], axis=None, descending=True))
show("argsort descending None", lambda: np.argsort([[3, 1], [2, 4]], axis=None, descending=True))
show("sort descending str", lambda: np.sort(np.array(["a", "c", "b"]), descending=True))
show("sort descending stable zeros", lambda: np.sort(np.array([0.0, -0.0, 1.0]), descending=True, stable=True))
show("sort descending object", lambda: np.sort(np.array([1, 2], dtype=object), descending=True))
show("argsort descending object", lambda: np.argsort(np.array([1, 2], dtype=object), descending=True))
show("sort descending False", lambda: np.sort([3, 1, 2], descending=False))
show("method sort descending", after(lambda y: y.sort(descending=True), np.array([1, 3, 2])))
show("method argsort descending", lambda: np.array([1, 3, 2]).argsort(descending=True))
for kind in ["quicksort", "Q", "m", "heapsort", "stable", "invalid", "", 1]:
    show("sort kind %r" % (kind,), lambda: np.sort([2, 1], kind=kind))
show("sort kind and stable", lambda: np.sort([2, 1], kind="quicksort", stable=False))
show("sort kind and descending", lambda: np.sort([2, 1], kind="quicksort", descending=False))
show("argsort kind and stable", lambda: np.argsort([2, 1], kind="stable", stable=True))
show("sort order", lambda: np.sort([2, 1], order="field"))
show("argsort order", lambda: np.argsort([2, 1], order="f"))
show("argsort kind", lambda: np.argsort([2, 1], kind="invalid"))
show("method sort kind", after(lambda y: y.sort(kind="invalid"), np.array([2, 1])))
show("method sort order", after(lambda y: y.sort(order="f"), np.array([2, 1])))
show("method sort read-only", lambda: np.broadcast_to(np.array([2, 1]), (2,)).sort())


# partition
def parts(p, kth, axis=-1):
    # (what NumPy promises: each kth element where a sort puts it, the elements before it those a sort puts before it,
    # and the same after; compared as text, so NaN equals NaN)
    p = np.moveaxis(np.asarray(p), axis, -1)
    s = np.sort(p, axis=-1)
    same = lambda x, y: repr(x.tolist()) == repr(y.tolist())
    ok, lo = True, 0
    for k in sorted(set(int(k) for k in np.atleast_1d(kth))):
        ok = ok and same(np.sort(p[..., lo:k], axis=-1), s[..., lo:k]) and same(p[..., k], s[..., k])
        lo = k + 1
    ok = ok and same(np.sort(p[..., lo:], axis=-1), s[..., lo:])
    return ok, s.tolist()


def parted(f, kth, axis=-1):
    return lambda: parts(f(), kth, axis)


v = np.array([5, 4, 3, 2, 1, 9, 0, 7])
show("partition", parted(lambda: np.partition([2, 1], 0), 0))
show("partition kths", parted(lambda: np.partition(v, [1, 3]), [1, 3]))
show("partition negative", parted(lambda: np.partition(v, -1), 7))
show("partition kth array", parted(lambda: np.partition(v, np.array([1, 2])), [1, 2]))
show("partition axis 0", parted(lambda: np.partition([[2, 1], [0, 3]], 1, axis=0), 1, 0))
show("partition None", parted(lambda: np.partition([[2, 1], [0, 3]], 1, axis=None), 1))
show("partition nan", parted(lambda: np.partition([n, 1.0, 3.0, 2.0], 2), 2))
# (the check itself: a wrong kth element, or a wrong part, is caught)
print("parts catches a wrong pivot:", not parts([1.0, 2.0, n, 3.0], 2)[0], not parts([1.0, 3.0, 2.0, n], 1)[0],
      not parts([2.0, 1.0, 3.0, 4.0], [0, 2])[0], parts([1.0, 2.0, 3.0, n], 2)[0])
show("argpartition", lambda: parts(np.array([2, 1])[np.argpartition([2, 1], 0)], 0))
show("argpartition kths", lambda: parts(v[np.argpartition(v, [0, 2])], [0, 2]))
show("argpartition None", lambda: parts(np.array([2, 1, 0, 3])[np.argpartition([[2, 1], [0, 3]], 1, axis=None)], 1))
show("partition kth out of range", lambda: np.partition(v, 8))
show("partition kth negative out of range", lambda: np.partition(v, -9))
show("partition kth float", lambda: np.partition(v, 0.5))
show("partition kth bool", lambda: np.partition(v, True))
show("partition kth 2-d", lambda: np.partition(v, [[1]]))
show("partition kth empty", lambda: np.partition(v, []))
show("partition kth str", lambda: np.partition(v, "1"))
show("partition kind", lambda: np.partition([2, 1], 0, kind="invalid"))
show("partition kind None", lambda: np.partition([2, 1], 0, kind=None))
show("partition order", lambda: np.partition([2, 1], 0, order="f"))
show("partition axis", lambda: np.partition([[2, 1], [0, 3]], 1, axis=2))
show("partition 0-d", lambda: np.partition(np.array(3), 0))
show("partition 0-d None", lambda: np.partition(np.array(3), 0, axis=None))
show("partition empty", lambda: np.partition(np.array([]), 0))
show("partition str", lambda: np.partition(np.array(["b", "a", "c"]), 1)[1])
show("partition object", lambda: np.partition(np.array([3, 1, 2], dtype=object), 1)[1])
show("argpartition kth out of range", lambda: np.array([2, 1]).argpartition(2))
show("argpartition kth float", lambda: np.array([2, 1]).argpartition(0.5))
show("argpartition 0-d", lambda: np.argpartition(np.array(1), 0))
show("method argpartition 0-d", lambda: np.array(1).argpartition(0))
for args, kw in [((4,), {}), ((0.5,), {}), ((0,), {"kind": "invalid"}), ((0,), {"order": "f"}), ((0,), {"axis": None}), ((0,), {})]:
    show("method partition %r %r" % (args, kw), after(lambda y: y.partition(*args, **kw), np.array([2, 1])))
show("method partition read-only", lambda: np.broadcast_to(np.array([2, 1]), (2,)).partition(0))
show("method partition 0-d", lambda: np.array(1).partition(0))

# reshape and transpose
m = np.arange(6).reshape(2, 3)
show("reshape newshape", lambda: np.reshape([1, 2], newshape=(1, 2)))
show("reshape a keyword", lambda: np.reshape(a=np.array([1, 2]), shape=(1, 2)))
show("reshape no shape", lambda: np.reshape(np.array([1, 2])))
show("reshape shape keyword", lambda: np.reshape(np.array([1, 2]), shape=(2, 1)))
show("reshape None", lambda: np.reshape(np.array([1, 2]), None))
show("method reshape nothing", lambda: np.array([1]).reshape())
show("method reshape None", lambda: m.reshape(None))
show("method reshape bool", lambda: np.array([1]).reshape(True))
show("method reshape bools", lambda: np.array([1]).reshape((True,)))
show("reshape bools", lambda: np.reshape(np.array([1]), (True,)))
show("reshape array shape", lambda: np.reshape(m, np.array([3, 2])))
show("transpose bools", lambda: np.transpose([[1, 2]], (True, False)))
show("transpose np.bool_", lambda: np.transpose([[1, 2]], (np.True_, np.False_)))
show("transpose bool", lambda: np.transpose([1, 2], False))
show("method transpose bools", lambda: m.transpose(True, False))
show("method transpose bool tuple", lambda: m.transpose((True, False)))
show("transpose float", lambda: np.transpose(m, (1.0, 0)))
show("transpose repeated", lambda: np.transpose(m, (1, 1)))
show("transpose short", lambda: np.transpose(m, (1,)))
show("transpose out of range", lambda: np.transpose(m, (1, 2)))
show("transpose negative", lambda: np.transpose(m, (-1, 0)))
show("transpose array", lambda: np.transpose(m, np.array([1, 0])))
show("empty reversed strides", lambda: np.arange(1)[:0][::-1].T.strides)
show("empty slice strides", lambda: (np.arange(4)[1:1:-1].strides, np.arange(4)[:0:-1].strides, np.arange(4)[3:1:-1].strides))

# Old Sagebrush keywords, removed to match NumPy 2.5.1 (core-api-changes.json): each is a TypeError.
for name, f in [("reshape(newshape=)", lambda: np.reshape(np.arange(4), newshape=(2, 2))),
                ("hsplit(n=)", lambda: np.hsplit(np.arange(4), n=2)),
                ("vsplit(n=)", lambda: np.vsplit(np.arange(4).reshape(2, 2), n=2))]:
    try:
        print(name, f())
    except TypeError as e:
        print(name, "TypeError", e)

# review follow-ups
for casting in ["no", "safe", "same_kind", "unsafe"]:
    for v, t in [(1.5, np.int64), (128, np.int8), (2, np.float32), (1j, np.float64), (2, np.bool_), (-1, np.uint8), (True, np.int8)]:
        show("concat flat %s %r %s" % (casting, v, np.dtype(t)), lambda: np.concatenate([v], axis=None, dtype=t, casting=casting))
show("concat flat out", lambda: np.concatenate([1.5], axis=None, out=np.zeros(1, int)))
show("concat flat mixed no", lambda: np.concatenate([np.array([1], np.int8), 1.5], axis=None, casting="no"))
show("concat flat weak safe", lambda: np.concatenate([np.array([1], np.int8), 300], axis=None, casting="safe"))
x = np.arange(4).reshape(2, 2)
show("stack out overlap", after(lambda y: np.stack([y[1], y[0]], out=y), x))
show("concat out overlap", after(lambda y: np.concatenate([y[2:], y[:2]], out=y), np.arange(4)))
show("take empty batch", lambda: np.take(np.zeros((0, 2)), [9], axis=1))
for mode in ["raise", "wrap", "clip"]:
    show("take (0, 0) " + mode, lambda: np.take(np.zeros((0, 0)), [9], axis=1, mode=mode))
    show("take (3, 0) " + mode, lambda: np.take(np.zeros((3, 0)), [9], axis=0, mode=mode))
show("take (0, 0) axis 0", lambda: np.take(np.zeros((0, 0)), [9], axis=0))
show("partition empty kth", after(lambda y: y.partition(np.array([], dtype=int)), np.array([2, 1, 0])))
show("argpartition empty kth", lambda: np.argpartition(np.array([2, 1, 0]), np.array([], dtype=int)))
show("argpartition empty kth 2-d", lambda: np.argpartition(np.array([[2, 1], [0, 3]]), np.array([], dtype=int), axis=0))
show("argpartition 0-d kth 100", lambda: np.argpartition(np.array(5), 100))
show("argpartition 0-d kth 0.5", lambda: np.argpartition(np.array(5), 0.5))
show("argpartition 0-d kth -1", lambda: np.argpartition(np.array(5), -1))
show("argpartition 0-d axis 1", lambda: np.argpartition(np.array(5), 0, axis=1))
show("argsort 0-d descending", lambda: np.argsort(np.array(3), descending=True))
show("argsort 0-d descending axis 1", lambda: np.argsort(np.array(3), axis=1, descending=True))
show("sort 0-d descending", lambda: np.sort(np.array(3), descending=True))
for t in [np.uint64, np.uint32, np.int8]:
    show("sorter %s" % np.dtype(t), lambda: np.searchsorted([10, 20], [9, 12], sorter=np.array([0, 1], t)))
show("sorter complex", lambda: np.searchsorted([10, 20], [9, 12], sorter=np.array([0, 1j])))
for u in [[0.0, -0.0, n, n], [-0.0, 0.0], [0.0, -0.0], [1.0, -0.0, 2.0, 0.0], [-0.0, 0.0, n, n]]:
    show("unique %r" % (u,), lambda: np.unique(u, equal_nan=False))
    show("unique counts %r" % (u,), lambda: np.unique(u, return_counts=True))
show("unique float32 zeros", lambda: np.unique(np.array([0.0, -0.0], np.float32)))
# (long arrays' zeros: test_b114_known.py, their order NumPy's CPU dispatch's)
show("unique complex zeros", lambda: np.unique([complex(0, 0), complex(-0.0, 0)]))
show("reshape bool array", lambda: np.reshape(np.array([1]), np.array([True])))
show("transpose bool array", lambda: np.transpose([[1, 2]], np.array([True, False])))
show("reshape float array", lambda: np.reshape(np.array([1]), np.array([1.0])))
show("transpose float array", lambda: np.transpose([[1, 2]], np.array([1.0, 0.0])))
show("concat casting bytes", lambda: np.concatenate([[1]], casting=b"safe"))
show("concat casting bad bytes", lambda: np.concatenate([[1]], casting=b"x"))
show("concat casting upper", lambda: np.concatenate([[1]], casting="SAFE"))

# review r0400
show("concat weak int U", lambda: np.concatenate([12], axis=None, dtype="U"))
show("concat weak int U safe", lambda: np.concatenate([12], axis=None, dtype="U", casting="safe"))
show("concat weak int U2 safe", lambda: np.concatenate([12], axis=None, dtype="U2", casting="safe"))
show("concat weak int U2 same_kind", lambda: np.concatenate([12], axis=None, dtype="U2"))
show("concat weak int U no", lambda: np.concatenate([12], axis=None, dtype="U", casting="no"))
show("concat weak float U and array", lambda: np.concatenate([1.5, np.array([12])], axis=None, dtype="U"))
show("concat weak complex U", lambda: np.concatenate([1j], axis=None, dtype="U"))
show("concat weak int object no", lambda: np.concatenate([12], axis=None, dtype=object, casting="no"))
show("concat weak float object safe", lambda: np.concatenate([1.5, 2], axis=None, dtype=object, casting="safe"))
show("concat weak int bool safe", lambda: np.concatenate([1], axis=None, dtype=bool, casting="safe"))
for c in ["safe", "same_kind", "unsafe"]:
    show("concat object to U3 " + c, lambda: np.concatenate([np.array([1], dtype=object)], dtype="U3", casting=c))
    show("concat object to int " + c, lambda: np.concatenate([np.array([1], dtype=object)], dtype=int, casting=c))
show("concat U to object safe", lambda: np.concatenate([np.array(["1"])], dtype=object, casting="safe"))
show("concat int to object equiv", lambda: np.concatenate([np.array([1])], dtype=object, casting="equiv"))
for src, ind, o in [([1, 2], [1, 0], ["x", "x"]), ([1, 2], [5], ["x"]), (["10", "20"], [1, 0], [0, 0]),
                    (["1", "2"], [5], [0]), (["1a", "20"], [1, 0], [0, 0]), (["ab", "c"], [1, 0], ["x", "y"])]:
    show("take out %r %r %r" % (src, ind, o), after(lambda y: np.take(np.array(src), ind, out=y), np.array(o)))
show("take out object", after(lambda y: np.take([1, 2], [1, 0], out=y), np.array(["x", "4"], dtype=object)))
show("take out from object", after(lambda y: np.take(np.array([1, 2], dtype=object), [1, 0], out=y), np.array(["3", "4"])))
show("take out from object int", after(lambda y: np.take(np.array([1, 2], dtype=object), [1, 0], out=y), np.array([0, 0])))
show("take out nan", after(lambda y: np.take([1, 2], [1, 0], out=y), np.array([n, 1.0])))
show("take out 2-d", after(lambda y: np.take([[1, 2]], [1, 0], axis=1, out=y), np.array([["a", "b"]])))
show("take out 0-d", after(lambda y: np.take(np.array(["1", "2"]), 1, out=y), np.array(0)))
show("take out method", after(lambda y: np.array(["7", "8"]).take([1], out=y), np.array([0])))
show("method sort axis None", after(lambda y: y.sort(axis=None), np.array([1, 3, 2])))
show("method sort axis None descending", after(lambda y: y.sort(axis=None, descending=True), np.array([1, 3, 2])))
show("method sort axis str kind", after(lambda y: y.sort(axis="a", kind="bad"), np.array([1, 3, 2])))
show("method sort axis 5 kind", after(lambda y: y.sort(axis=5, kind="bad"), np.array([1, 3, 2])))
show("method sort axis float descending", after(lambda y: y.sort(axis=1.0, descending=True), np.array([1, 3, 2])))
show("method sort axis True", after(lambda y: y.sort(axis=True), np.array([[2, 1]])))
show("argsort axis True descending", lambda: np.argsort([[2, 1]], axis=True, descending=True))
show("argsort axis True", lambda: np.argsort([[2, 1]], axis=True))
show("argsort axis True kind", lambda: np.argsort([[2, 1]], axis=True, kind="bad"))
show("argsort axis float descending", lambda: np.argsort([[2, 1]], axis=1.0, descending=True))
show("argsort axis 2**40", lambda: np.argsort([[2, 1]], axis=2 ** 40))
show("argsort axis np.int8 descending", lambda: np.argsort([[2, 1]], axis=np.int8(1), descending=True))
show("method argsort axis True", lambda: np.array([[2, 1]]).argsort(axis=True, descending=True))
show("sort axis True descending", lambda: np.sort([[2, 1]], axis=True, descending=True))
show("reshape 2-d array", lambda: np.reshape(np.arange(6), np.array([[2, 3]])))
show("reshape 2-d bool array", lambda: np.reshape(np.arange(1), np.array([[True]])))
show("reshape (0, 1) array", lambda: np.reshape(np.arange(6), np.zeros((0, 1), int)))
show("method reshape 2-d array", lambda: np.arange(6).reshape(np.array([[2, 3]])))
show("transpose 2-d array", lambda: np.transpose([[1, 2]], np.array([[1, 0]])))
show("method transpose 2-d array", lambda: np.array([[1, 2]]).transpose(np.array([[1, 0]])))
t = np.arange(6).reshape(2, 3).T
f3 = np.asfortranarray(np.arange(24).reshape(2, 3, 4))
show("stack dtype strides", lambda: np.stack([t, t], axis=1, dtype=np.float32).strides)
show("concat dtype strides axis 1", lambda: np.concatenate([t, t], axis=1, dtype=float).strides)
show("concat dtype strides axis 0", lambda: np.concatenate([t, t], axis=0, dtype=float).strides)
show("concat dtype strides mixed", lambda: np.concatenate([t, t.copy()], axis=0, dtype=float).strides)
show("concat dtype strides F 3-d", lambda: (np.concatenate([f3, f3], axis=1, dtype=float).strides, np.concatenate([f3, f3], axis=1, dtype=float).tolist() == np.concatenate([f3, f3], axis=1).tolist()))
show("concat casting strides", lambda: np.concatenate([t, t], axis=1, casting="unsafe", dtype=np.int32).strides)
show("partition strides", lambda: (np.partition(t, 0).strides, parts(np.partition(t, 0), 0)))
show("partition strides axis 0", lambda: (np.partition(t, 1, axis=0).strides, parts(np.partition(t, 1, axis=0), 1, 0)))
show("partition strides F 3-d", lambda: (np.partition(f3, 2).strides, parts(np.partition(f3, 2), 2)))
show("partition strides sliced", lambda: np.partition(np.arange(12).reshape(3, 4)[:, ::2], 0).strides)
show("partition strides transposed 3-d", lambda: np.partition(np.arange(24).reshape(2, 3, 4).transpose(1, 0, 2), 0).strides)
for sr in [[2, 3], [0, 2], [2, 0], [-5, 0], [0, -5], [1, 1]]:
    show("searchsorted empty keys sorter %r" % (sr,), lambda: np.searchsorted([1, 2], np.array([], int), sorter=sr))
show("searchsorted empty keys sorter n=1", lambda: np.searchsorted([1], np.array([], int), sorter=[3]))
show("searchsorted empty keys sorter n=3", lambda: np.searchsorted([1, 2, 3], np.array([], int), sorter=[0, 5, 1]))
show("searchsorted empty a sorter", lambda: np.searchsorted([], np.array([], int), sorter=np.array([], int)))
show("searchsorted empty keys str sorter", lambda: np.searchsorted(["a", "b"], np.array([], "U1"), sorter=[0, 2]))
grid = []
for seed in range(60):
    x = [(seed * 7919 + i * 104729) % 13 for i in range(1 + seed % 9)]
    w = [(seed * 31 + i * 17) % 15 - 1 for i in range(seed % 5)]
    sr = [((seed * 13 + i * 5) % (len(x) + 2)) - 1 for i in range(len(x))]
    for side in ("left", "right"):
        for so in (None, sr):
            try:
                grid.append(np.searchsorted(x, w, side=side, sorter=so).tolist())
            except ValueError as e:
                grid.append(str(e))
print("searchsorted unsorted grid:", grid)
show("concat int U no", lambda: np.concatenate([np.array([1])], dtype="U", casting="no"))
show("concat float U equiv", lambda: np.concatenate([np.array([1.5])], dtype="U", casting="equiv"))
# (take's writeback into out= of another dtype goes in out's memory order, so a failing element leaves those before it
# in memory written: F order, reversed and stepped views)
src2 = np.array([["1", "2", "3"], ["4", "5", "6"]])
outs = {"F": lambda: np.asfortranarray(np.zeros((2, 3), int)), "rows reversed": lambda: np.zeros((2, 3), int)[::-1],
        "both reversed": lambda: np.zeros((2, 3), int)[::-1, ::-1], "F cols reversed": lambda: np.asfortranarray(np.zeros((2, 3), int))[:, ::-1],
        "transposed": lambda: np.zeros((3, 2), int).T, "stepped": lambda: np.zeros((4, 9), int)[::2, ::-3]}
for name, mk in outs.items():
    for bad in range(6):
        s2 = src2.copy()
        s2.reshape(-1)[bad] = "x"
        show("take out writeback %s %d" % (name, bad), after(lambda y: np.take(s2, [0, 1, 2], axis=1, out=y), mk()))
show("take out writeback 1-d reversed", after(lambda y: np.take(["x", "2", "3"], [0, 1, 2], out=y), np.zeros(3, int)[::-1]))
show("take out writeback 3-d", after(lambda y: np.take(np.array(["1", "2", "3", "4", "x", "6"]).reshape(3, 1, 2), [0, 1], axis=2, out=y),
                                      np.zeros((2, 1, 3), int)[:, :, ::-1].transpose(2, 1, 0)))
show("take out writeback 0-d", after(lambda y: np.take(np.array(["x"]), 0, out=y), np.zeros((), int)))
# (a weak Python number into an object result under any rule: dtype=, out=, or found from an object input)
objs = np.array([None], dtype=object)
for c in ("no", "equiv", "safe"):
    for sc in (12, 2.5, 1j):
        show("concat flat weak %r object dtype %s" % (sc, c), lambda: np.concatenate([sc, objs], axis=None, dtype=object, casting=c))
        show("concat flat weak %r object input %s" % (sc, c), lambda: np.concatenate([sc, objs], axis=None, casting=c))
        show("concat flat weak %r object out %s" % (sc, c), after(lambda y: np.concatenate([sc, objs], axis=None, out=y, casting=c), np.empty(2, object)))
show("concat flat strong int64 object no", lambda: np.concatenate([np.int64(3), objs], axis=None, dtype=object, casting="no"))
show("concat flat weak strings object no", lambda: np.concatenate([12, np.array(["a"]), objs], axis=None, casting="no"))
for c in ("no", "safe", "unsafe"):
    show("concat object into unsized U %s" % c, lambda: np.concatenate([12, objs], axis=None, dtype="U", casting=c))
    show("concat object into unsized U axis 0 %s" % c, lambda: np.concatenate([np.array([1], dtype=object), objs], dtype="U", casting=c))
show("concat object into U4", lambda: np.concatenate([np.array([1], dtype=object), objs], dtype="U4", casting="unsafe"))
# (casting= alone lays the result out as NumPy's stride order, as dtype= does)
for c in ("no", "equiv", "safe", "unsafe"):
    show("concat casting %s strides axis 1" % c, lambda: np.concatenate([t, t], axis=1, casting=c).strides)
    show("concat casting %s strides axis 0" % c, lambda: np.concatenate([t, t], axis=0, casting=c).strides)
    show("concat casting %s strides mixed" % c, lambda: np.concatenate([t, t.copy()], axis=1, casting=c).strides)
    show("concat casting %s strides F 3-d" % c, lambda: np.concatenate([f3, f3], axis=2, casting=c).strides)
    show("stack casting %s strides" % c, lambda: (np.stack([t, t], casting=c).strides, np.stack([t, t], axis=1, casting=c).strides, np.stack([t, t], axis=2, casting=c).strides))
    show("vstack hstack casting %s strides" % c, lambda: (np.vstack([t, t], casting=c).strides, np.hstack([t, t], casting=c).strides))
    show("concat casting %s flat" % c, lambda: np.concatenate([t, t], axis=None, casting=c))
# (a result laid out in NumPy's stride order owns its data, as NumPy's does)
own = lambda r: (r.flags.owndata, r.base is None, r.strides)
show("concat np axis owns", lambda: own(np.concatenate([t, t], axis=np.int64(1))))
for c in ("no", "safe", "unsafe"):
    show("concat stack vstack hstack casting %s owns" % c, lambda: (own(np.concatenate([t, t], axis=1, casting=c)), own(np.stack([t, t], axis=1, casting=c)),
                                                                    own(np.vstack([t, t], casting=c)), own(np.hstack([t, t], casting=c))))
show("concat dtype owns", lambda: (own(np.concatenate([t, t], axis=1, dtype=float)), own(np.concatenate([f3, f3], axis=2, dtype=float))))
for dt in (object, "U1"):
    show("concat hstack partition %s transposed owns" % dt, lambda: (lambda a: [(r.tolist(), own(r)) for r in (np.concatenate([a, a], axis=np.int64(1)), np.hstack([a, a], dtype=a.dtype), np.partition(a, 0))])(np.array([[3, 1], [4, 2]], dtype=dt).T))
# (take's writeback with two failing values: the first in out's memory order named; a string source of 3 or 5
# characters goes through NumPy's buffer of 128, so none before a failure in its first 128 is written)
show("take out writeback two bad reversed", after(lambda y: np.take(["bad_c", "bad_r", "3"], [0, 1, 2], out=y), np.zeros(3, int)[::-1]))
show("take out writeback two bad", after(lambda y: np.take(["1", "bad", "3", "bad2"], [0, 1, 2, 3], out=y), np.zeros(4, int)))
long = np.array([str(i % 9 + 1) for i in range(300)], dtype="U3")
long[200] = "x"
for name, mk in {"1-d": lambda: np.zeros(300, int), "reversed": lambda: np.zeros(300, int)[::-1]}.items():
    show("take out writeback U3 long %s" % name, after(lambda y: np.take(long, np.arange(300), out=y).sum(), mk()))
for name, mk in {"C": lambda: np.zeros((2, 150), int), "rows stepped": lambda: np.zeros((4, 150), int)[::2],
                 "cols stepped": lambda: np.zeros((2, 300), int)[:, ::2], "F": lambda: np.asfortranarray(np.zeros((2, 150), int))}.items():
    show("take out writeback U3 2-d %s" % name, lambda: (lambda y: (after(lambda z: np.take(long.reshape(2, 150), np.arange(150), axis=1, out=z), y)()[0], int((y != 0).sum())))(mk()))
