# An array's size and nbytes exactly, past 2**53 (a broadcast view's shape can multiply beyond a double's integers),
# NumPy's limit on a view's size times itemsize, and byte-order prefixes that NumPy and Sagebrush read alike: one-byte
# types (no byte order), '<', '=' and '|'
import numpy as np

for shape in ((1000000001, 1000000001), (3000000000, 3000000000), (2**31, 2**31, 2), (5, 0, 2**40), (7,), (2**62,)):
    for dt in ("int8", "float64", "complex128"):
        try:
            b = np.broadcast_to(np.array(1, dtype=dt), shape)
            print(shape, dt, b.size, b.nbytes, np.size(b))
        except ValueError as e:
            print(shape, dt, "ValueError", e)

for spec in ("|u1", ">u1", "<u1", ">i1", ">b1", "|b1", "<i4", "=i4", "<f8", "=c16", "<u2"):
    a = np.array([1, 2, 3], dtype=spec)
    print(spec, a.dtype, a.tobytes().hex(), a.tolist())

# NumPy doesn't understand the '!' prefix; and its view limits multiply the nonzero dimensions, so an empty shape can
# still be too large
for spec in ("!i4", "!u2", "!i1", "!b1", "!f8"):
    for f in (lambda: np.array([1, 2], dtype=spec), lambda: np.frombuffer(b"\x00\x01\x00\x01\x00\x01\x00\x01", dtype=spec)):
        try:
            print(spec, f().tolist())
        except TypeError as e:
            print(spec, "TypeError", e)
for shape in ((2**62, 2, 0), (0, 2**62, 4), (0, 2**61, 3), (2**62, 0, 4), (2**62, 4, 0), (2**40, 2**40, 0), (0, 2**40, 2**40), (2**61, 2, 0, 4)):
    for dt in ("int8", "float64"):
        try:
            b = np.broadcast_to(np.zeros((), dtype=dt), shape)
            print(shape, dt, b.size, b.nbytes)
        except ValueError as e:
            print(shape, dt, "ValueError", e)


def show(label, f):
    try:
        r = f()
        if isinstance(r, (tuple, list)):
            print(label, "->", r)
        else:
            print(label, "->", r.shape if r.ndim < 5 else r.ndim, r.size, r.nbytes, type(r.size).__name__)
    except (ValueError, TypeError, OverflowError, MemoryError, AttributeError, IndexError) as e:
        print(label, type(e).__name__, e)


# np.frombuffer reads one byte-order character, only before a type code: '><i4', '>>i4', '|>i4', '<int32' and the
# like are not understood (TypeError), as NumPy's
data = bytes.fromhex("0000000100000002")
prefixes = ("", ">", "<", "=", "|", "!", "><", ">>", "<>", "|>", ">|", "=>", ">=", "<<", "||", "==", "<=", "|<", " >", "> ",
            "^", "@", "@>", ">!", "!>", ">>>")
for pre in prefixes:
    for base in ("i4", "u1", "i1", "b1", "f8", "u2", "int32", "float64", "xx", "?", "B", "c8", "i8", "u8", "f4", "bool", "d",
                 "D", "F", "f", "l", "q", "u4", "i2", "c16"):
        show(("frombuffer", pre + base), lambda: np.frombuffer(data, pre + base))
        try:
            print(np.frombuffer(data, pre + base).tolist())
        except (TypeError, ValueError):
            pass
    for base in ("u1", "b1", "?", "B", "int32", "i4", "f8", "int8"):
        if pre != ">" or base in ("u1", "b1", "?", "B", "int8"):
            show(("array", pre + base), lambda: np.array([1, 2], dtype=pre + base))

# np.frombuffer's count and offset as NumPy's: C ssize_t, the offset within the buffer, then count * itemsize (C's,
# wrapping past intp) against the buffer, then the array's own limit
for c in (-1, -2, 0, 8, 9, 2**53 + 1, 2**61 + 1, 2**61 + 2, 2**62, 2**63 - 1, 2**63, -2**63, -2**63 - 1):
    for dt in ("int8", "int16", "float64"):
        show(("frombuffer count", c, dt), lambda: np.frombuffer(b"\0" * 8, dt, count=c))
for off in (-1, 0, 8, 9, 2**53 + 1, 2**63, -2**63 - 1):
    show(("frombuffer offset", off), lambda: np.frombuffer(b"\0" * 8, "int8", offset=off))

# a view's size limit with the dtype's real itemsize: a str array's 4 bytes a character, so (2**31, 2**31) of 'U1' is
# too big; the nonzero dimensions count, a zero one too
for dt in ("U1", "U3", "int8", "float64"):
    z = np.array("a", dtype=dt) if dt[0] == "U" else np.zeros((), dt)
    for shape in ((2**31, 2**31), (0, 2**31, 2**31), (2**31, 2**31, 0), (2**62,), (2**61,), (2**60,), (0, 2**62), (2**62, 0),
                  (2**61, 0, 2), (2**30, 2**30, 0, 4)):
        show((dt, shape), lambda: np.broadcast_to(z, shape))

# sizes exact past 2**53 where a double holds each dimension (2**53 + 2, 2**62 + 2**10), and NumPy's checks in its
# order: more than 64 dimensions, then a negative one (broadcast_to's own check comes first), then one past intp, then
# the iterator's limit, then the array's
i8 = np.zeros((), "int8")
for shape in ((2**53 + 2,), (3, 2**53 + 2), (2**62 + 2**10,), (2**62 + 2**10, 1), (2**63,), (2**64,), (2**32, 2**32),
              (2**32, 2**32) + (1,) * 63, (2**32, 2**32) + (1,) * 62, (1,) * 65, (-1,) + (1,) * 65, (-1, 2**63), (2**63, -1),
              (2**40, 2**40, -1), (0,) + (1,) * 64, (2**33, 2**33, 0), (2**62, 2, 0), (2**62, 1), (3, 2**62), (-2**63 - 1,)):
    show(("broadcast_to", shape), lambda: np.broadcast_to(i8, shape))
z3 = np.zeros(3)
for shape in ((2,) + (1,) * 64, (2**63,), (2**63, 4), (2**63, 3)):
    show(("broadcast_to (3,)", shape), lambda: np.broadcast_to(z3, shape))
for shape in ((2**32, 2**32) + (1,) * 63, (1,) * 65, (-1,) + (1,) * 65, (-1, 2**63), (2**63, -1), (2**40, 2**40, -1),
              (2**62, 2, 0), (0, 2**62, 4), (2**63 - 1,), (2**63,), (2**62, 2), (2**61, 2, 0), (2**60, 2**4, 0), (2**61, 0, 4),
              (-1,), (3, -2), (2**62, -1), (-1, 2**62, 4), (2**53 + 1,), (2**53 + 1, 2**20), (2**63,) + (1,) * 64, (-2**63 - 1,),
              (-2**63,)):
    for f in ("empty", "zeros", "ones"):
        show((f, shape), lambda: getattr(np, f)(shape, "int8"))
    show(("full", shape), lambda: np.full(shape, 1, "int16"))
    show(("reshape", shape), lambda: np.zeros(0, "int8").reshape(shape))
    # (a view NumPy makes whose dimension a double doesn't hold, (2**63 - 1,) or (2**53 + 1,), Sagebrush refuses:
    # test/numpy-byteorder.test.ts)
    if shape not in ((2**63 - 1,), (2**53 + 1,)):
        show(("broadcast_arrays", shape), lambda: np.broadcast_arrays(i8, np.broadcast_to(i8, shape))[0])
for a in (np.zeros(0, "int8"), np.zeros(1, "int8"), np.zeros(6, "int8"), np.zeros(0, "float64")):
    for shape in ((2**62, 4), (2**62, 4, 1), (2**63 - 1, 2**63 - 1), (2**32 + 1, 2**32 - 1), (-1, 2**62, 4), (2**62, 4, -1),
                  (2**62, 2), (2**61, 0, 8), (0, 2**62, 4), (0, 2**61, 4), (-1, 0, 2**62, 4), (3, 2**64 + 2), (2**64 + 6,), (-1, -1),
                  (-1, 2**62), (2**62, 4, -1, -1), (0, 2**62, 2), (0, -1, 2**62), (1,) * 65, (0, 2**63)):
        show(("reshape", a.size, a.dtype.name, shape), lambda: a.reshape(shape))

# np.broadcast_shapes as NumPy's: each shape read in turn (64 dimensions, intp, then negative), the mismatch, then
# np.broadcast's limit on the result ("broadcast dimensions too large."), its dimensions exact
for shapes in ([(2**62, 2)], [(2**62, 2, 0)], [(0, 2**62, 4)], [(2**63 - 1,)], [(2**63 - 1, 1), (1, 2)], [(2**62, 1), (1, 2)],
               [(2**62, 1), (1, 2), (0, 1, 1)], [(-1,)], [(-1,) + (1,) * 65], [(1,) * 65, (-1,)], [(3,), (4,)], [(3,), (-1,)],
               [(2**62, 2), (3,)], [(2**63,)], [(0, 2**62, 2, 2)], [(2**62, 2, 2, 0)], [(2**53 + 1,), (1,)],
               [(2**53 + 1,), (2**53 + 1, 1)], [(2**53 + 1, 3)], [5, (2, 1)], [()]):
    show(("broadcast_shapes", shapes), lambda: np.broadcast_shapes(*shapes))
for z, shape, other in ((i8, (2**62, 1), np.zeros((1, 2))), (i8, (2**61, 1), np.zeros((1, 2))), (i8, (2**61, 1), np.zeros((1, 2), "int16")),
                       (np.array("a"), (2**60, 1), np.zeros((1, 2), "int8")), (np.array("a"), (2**59, 1), np.zeros((1, 2), "int8"))):
    show(("broadcast_arrays", str(z.dtype), str(other.dtype), shape), lambda: tuple(x.shape for x in np.broadcast_arrays(np.broadcast_to(z, shape), other)))
b = np.broadcast_to(i8, (2**62, 1))
print(len(b), b.shape, type(b.shape[0]).__name__, np.shape(b), b.size, b.nbytes)

# reshape on exact sizes: a view of size d * d (past 2**53) reshaped by its exact size, and strides past 2**53 exact
d = 1000000001
v = np.broadcast_to(np.array(7, dtype="int8"), (d, d))
for shape in ((-1, d), (d, -1), (d, 1, d), (1, d, d, 1), (d, d), (d, d + 1), (-1, d + 1), (2, -1)):
    show(("reshape view", shape), lambda: v.reshape(shape))
for shape, order in (((0, d, d), "C"), ((0, d, d), "F"), ((d, d, 0), "C"), ((d, 0, d), "F"), ((0, 2**31, 2**31), "C"),
                     ((0, 2**31, 2**31), "F"), ((0, 2**62), "C")):
    print("reshape strides", shape, order, np.zeros(0, "int8").reshape(shape, order=order).strides)


# setting the shape: NumPy's reshape checks (its size limit too), its strides, and no copy
def set_shape(a, shape):
    a.shape = shape
    return a.shape, a.strides


import warnings
warnings.simplefilter("ignore", DeprecationWarning)
for shape in ((0, 2**62, 2), (0, 2**61, 2), (5,), (-1, 5), (-1,), (2, -1), (0, -1), (1,) * 65, (2**63,), (True,), (1.5,),
              (0, d, d), (-1, -1), True, 1.5, None, (np.int64(0), 1), (np.array(0), 1)):
    show(("set shape", shape), lambda: set_shape(np.empty(0, "int8"), shape))
for shape in ((2, 3), (3, -1), (6,), (7,), (-1, 4), (3, 2, 1), (1, 6)):
    show(("set shape (6,)", shape), lambda: set_shape(np.zeros(6), shape))
    show(("set shape T", shape), lambda: set_shape(np.zeros((2, 3)).T, shape))
show("set shape str", lambda: set_shape(np.array(["a", "b"]), (2, 1)))

# str and object arrays: NumPy's size limit with their itemsize (4 bytes a character, 8 an object), before anything else
for f in ("empty", "zeros", "ones"):
    for dt in ("U1", "U3", "object", "str"):
        for shape in ((0, 2**61 + 1), (0, 2**61), (0, 2**60), (-1,), (2**40, 2**40, -1), (1,) * 65, (2**63,), (2, 0, 3)):
            show((f, dt, shape), lambda: getattr(np, f)(shape, dt).shape)
        for shape in ((0, 2**60 + 1),):
            if dt in ("U3", "object"):
                show((f, dt, shape), lambda: getattr(np, f)(shape, dt).shape)
for dt, value in (("U1", "a"), ("object", None), (None, "abc"), (None, None)):
    for shape in ((0, 2**61 + 1), (0, 2**61), (0, 2**60 + 1), (-1,), (2, 3)):
        if not (shape == (0, 2**60 + 1) and dt == "U1"):
            show(("full", dt, value, shape), lambda: np.full(shape, value, dt).shape)


# shape elements converted as NumPy's, each in turn: a bool refused, operator.index, then intp's range
class Index:
    def __index__(self):
        return 3


for name, shape in (("2**63, 1.5", (2**63, 1.5)), ("1.5, 2**63", (1.5, 2**63)), ("True", (True,)), ("np.True_", (np.True_,)),
                    ("2, True", (2, True)), ("Index", (Index(),)), ("int64", (np.int64(3),)), ("0-d", (np.array(3),)),
                    ("1-d", (np.array([3]),)), ("3.0", (3.0,)), ("-1, 1.5", (-1, 1.5)), ("2**63, True", (2**63, True))):
    show(("broadcast_shapes", name), lambda: np.broadcast_shapes(shape))
    if name != "Index":
        show(("broadcast_to", name), lambda: np.broadcast_to(i8, shape).shape)
    show(("empty", name), lambda: np.empty(shape).shape)
    show(("reshape", name), lambda: np.zeros(3).reshape(shape).shape)
for name, shape in (("True", True), ("np.True_", np.True_), ("1.5", 1.5), ("None", None), ("str", "3"), ("int64", np.int64(3)),
                    ("0-d", np.array(3)), ("Index", Index())):
    for f in ("zeros", "empty", "ones"):
        show((f, name), lambda: getattr(np, f)(shape).shape)
    show(("full", name), lambda: np.full(shape, 1).shape)
    show(("reshape", name), lambda: np.zeros(3).reshape(shape).shape)
    show(("broadcast_shapes", name), lambda: np.broadcast_shapes(shape))
print(np.zeros((2, 3)).reshape(None).shape)

# np.frombuffer's count and offset by operator.index: a 0-d integer array, an __index__ object, a NumPy integer
for name, c in (("0-d", np.array(2)), ("Index", Index()), ("int64", np.int64(2)), ("True", True), ("1-d", np.array([2])),
                ("2.0", 2.0), ("0-d float", np.array(2.0))):
    show(("frombuffer count", name), lambda: np.frombuffer(b"abcd", "u1", count=c).tolist())
    show(("frombuffer offset", name), lambda: np.frombuffer(b"abcd", "u1", offset=c).tolist())

# a no-copy reshape of a large view (its dimension groups matched exactly, never looping on rounded products), and
# setting such a view's shape
v = np.broadcast_to(np.int8(7), (150000001, 70000001, 603))
for shape in ((603, 70000001, 150000001), (603, 150000001, 70000001), (150000001, 603, 70000001)):
    show(("no-copy reshape", shape), lambda: v.reshape(shape, copy=False))
    show(("no-copy reshape strides", shape), lambda: v.reshape(shape, copy=False).strides)
    show(("set view shape", shape), lambda: set_shape(v.view(), shape))
w = np.broadcast_to(np.arange(3, dtype="int8"), (150000001, 70000001, 3))
for shape in ((70000001, 150000001, 3), (3, 70000001, 150000001)):
    show(("no-copy reshape (..., 3)", shape), lambda: w.reshape(shape, copy=False).strides)


# a scalar shape's __index__ called once
class Counter:
    n = 0

    def __index__(self):
        Counter.n += 1
        return Counter.n


for f in (lambda c: np.empty(c, "int8").shape, lambda c: np.zeros(c).shape, lambda c: np.broadcast_shapes(c),
          lambda c: np.broadcast_to(i8, (c,)).shape, lambda c: np.zeros(4).reshape(c).shape):
    Counter.n = 0
    show("index once", lambda: f(Counter()))

# shape arrays: a sequence of their first axis's elements
for s in (np.array([[2, 3]]), np.array([True]), np.array([2.0]), np.array([2], "uint8"), np.array(2), np.array([1 + 0j]),
          np.array([], "int8"), np.array([[]], "int8"), np.array([2, 3])):
    show(("empty", s.dtype.name, s.shape), lambda: np.empty(s, "int8").shape)
    show(("reshape", s.dtype.name, s.shape), lambda: np.zeros(6).reshape(s).shape)
    show(("broadcast_shapes", s.dtype.name, s.shape), lambda: np.broadcast_shapes(s))

# exact strides past 2**53 through views: a transpose, swapaxes, moveaxis, a slice, a new axis
a = np.empty(0, "int8").reshape((0, 2**54))
for name, f in (("T", lambda: a.T), ("swapaxes", lambda: a.swapaxes(0, 1)), ("moveaxis", lambda: np.moveaxis(a, 0, 1)),
                ("slice", lambda: a[:, ::2]), ("newaxis", lambda: a[None]), ("view", lambda: a.view()), ("rows", lambda: a[0:0])):
    show(("strides", name), lambda: f().strides)
print(np.zeros(0, "int8").reshape((0, d, d)).T.strides)

# an unsized str dtype in full is U1, as NumPy's
for dt in ("U", "str", str, "U0", np.str_, "<U", "U3", None):
    show(("full", str(dt)), lambda: (lambda r: (r.dtype, r.tolist()))(np.full((1,), "abc", dtype=dt)))
    show(("full big", str(dt)), lambda: (str(np.full((0, 2**60), "abc", dtype=dt).dtype),))
show("full 5 U", lambda: (lambda r: (r.dtype, r.tolist()))(np.full((1,), 5, dtype="U")))

# frombuffer: a NumPy bool is no index, a Python bool is
for name, c in (("np.True_", np.True_), ("np.False_", np.False_), ("True", True), ("False", False)):
    show(("frombuffer count", name), lambda: np.frombuffer(b"abcd", "u1", count=c).tolist())
    show(("frombuffer offset", name), lambda: np.frombuffer(b"abcd", "u1", offset=c).tolist())

# np.reshape's shape is required; None given is the same shape
show("reshape no shape", lambda: np.reshape(np.arange(3)))
show("reshape None", lambda: np.reshape(np.arange(3), None).shape)
show("reshape shape=", lambda: np.reshape(np.arange(6), shape=(2, 3)).shape)

# slicing and indexing an axis longer than 2**53, exactly
v = np.broadcast_to(np.int8(7), (2**53 + 2,))
for name, key in (("::-1", slice(None, None, -1)), ("2**53:2**53+1", slice(2**53, 2**53 + 1)), ("2**53:", slice(2**53, None)),
                  (":2**53", slice(None, 2**53)), ("::2", slice(None, None, 2)), ("::3", slice(None, None, 3)), ("1::2", slice(1, None, 2)),
                  ("-1:", slice(-1, None)), ("-2**53-2:", slice(-2**53 - 2, None)), ("::-2", slice(None, None, -2)),
                  ("::2**60", slice(None, None, 2**60)), ("4:2**53+1", slice(4, 2**53 + 1)), ("2**53+5:", slice(2**53 + 5, None))):
    show(("long slice", name), lambda: v[key])
for i in (2**53 + 1, 2**53, -1, 2**53 + 2, -2**53 - 3, -2**53 - 2):
    show(("long index", i), lambda: int(v[i]))

# exact strides through views: view(), slices, steps, new axes
a = np.empty(0, "i1").reshape((0, d, d))
for name, f in (("view", lambda: a.view()), ("slice", lambda: a[:, :, :]), ("slice ::2", lambda: a[:, ::2, :]),
                ("newaxis", lambda: a[None]), ("T ::2", lambda: a.T[::2]),
                ("step 3", lambda: np.empty(0, "i1").reshape((0, 4, 2**53 + 2))[:, ::3, :]),
                ("step 2**20", lambda: np.empty(0, "i1").reshape((0, 2**40))[:, ::2**20])):
    show(("view strides", name), lambda: f().strides)

# full: the size limit with the value's own str width
for value in (["abc"], np.str_("abc"), np.array(["ab"]), "abcd"):
    for shape in ((0, 2**60 + 1), (0, 2**58)):
        show(("full str value", str(value), shape), lambda: np.full(shape, value).shape)

# a shape array's length checked before its elements
for s in (np.ones(65, dtype=bool), np.ones(65), np.ones((65, 2), int), np.ones(64, dtype=bool)):
    show(("empty", s.dtype.name, s.shape), lambda: np.empty(s, "i1").shape)

# exact strides through broadcast_to; a step past 2**53 on any axis, exactly; strides wrapping past intp, as NumPy's
show("broadcast_to exact strides", lambda: np.broadcast_to(a, (2, 0, d, d)).strides)
show("broadcast_to exact strides T", lambda: np.broadcast_to(a.T, (3, d, d, 0)).strides)
for step in (2**53 + 1, -2**53 - 1, 2**63, 2**70, -2**70):
    show(("long step short axis", step), lambda: np.arange(4, dtype="i1")[::step].strides)
    show(("long step short axis f8", step), lambda: (np.arange(4.0)[::step].tolist(), np.arange(4.0)[::step].strides))
    show(("long step long axis", step), lambda: (v[::step].tolist(), v[::step].strides))
show("stride wraps", lambda: np.empty(0, "i1").reshape(0, 4, 2**59)[:, ::17, :].strides)
show("stride wraps f8", lambda: np.empty(0, "f8").reshape(0, 4, 2**56)[:, ::17, :].strides)
# a long axis under mixed (advanced) indexing; a long axis's invalid index
show("long mixed slice", lambda: v[:, None][2**53:2**53 + 1, [0]].tolist())
show("long mixed index", lambda: v[:, None][2**53 + 1, [0]].tolist())
show("long mixed index out", lambda: v[:, None][2**53 + 2, [0]].tolist())
for key in (1.5, "a", np.float64(2.0)):
    show(("long index invalid", repr(key)), lambda: v[key])
# an empty view of a long axis indexed past 2**53 (no offset is read from it); an array index on a long axis, negative
# too, exactly; an empty slice's strides (NumPy's step 1), a long step's too
z = np.empty(0, "i1").reshape(0, 2**54)
show("empty long index", lambda: z[:, 2**53 + 1].shape)
show("empty long slice", lambda: (z[:, 2**53 + 1:2**53 + 5].shape, z[:, 2**53 + 1:2**53 + 9:2].strides))
show("empty long array index", lambda: z[:, [5, -1]].shape)
u = np.broadcast_to(np.int8(7), (2**53 + 4,))
show("long array index", lambda: (u[[-1]].tolist(), u[None, :][:, [-1]].tolist(), u[np.array([-1, 5, 2**53 + 2])].tolist()))
show("long array index 2-d", lambda: np.broadcast_to(np.int8(3), (2, 2**53 + 4))[:, [-1, 0, -2**53 - 4]].tolist())
for key in (slice(4, 4, 2**53 + 1), slice(4, 4, 3), slice(3, 1, 2), slice(1, 3, -2**60), slice(0, 0, -1)):
    show(("empty slice strides", repr(key)), lambda: np.arange(4, dtype="i1")[key].strides)
show("empty slice strides 3-d", lambda: np.arange(24, dtype="i2").reshape(2, 3, 4)[None, 5:1, ..., 3:None:-2].strides)
# an advanced index whose output has no elements: its axes, long ones too, never walked; its indices still bounded
e3 = np.empty(0, "i1").reshape(2**53 + 4, 1000, 0)
show("empty advanced long", lambda: e3[np.broadcast_to(np.int64(-1), (2**21,))].shape)
show("empty advanced long out", lambda: e3[np.array([0, 2**53 + 4])].shape)
show("empty advanced long slice", lambda: np.empty(0, "i1").reshape(2**54, 0, 1)[2**53 + 1::2, :, [0]].shape)
show("empty advanced slice out", lambda: np.empty(0, "i1").reshape(2**54, 0, 1)[2**53 + 1::2, :, [1]].shape)
show("empty advanced short", lambda: (np.empty((3, 0))[[2, -3]].shape, np.empty((0, 3))[:, [1, -1]].shape))
