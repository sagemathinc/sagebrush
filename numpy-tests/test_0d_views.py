# An index with an Ellipsis gives an array, a 0-d view where the integers leave no axes, as NumPy's: writes through it
# reach the array (#14753, #5241); a 0-d integer array index alone gives the element
import numpy as np


def row(f):
    try:
        print(*f())
    except Exception as e:
        print(type(e).__name__, e)


# the issue's witness
def witness():
    o = np.array(1.)
    v = o[...]
    v[()] = 5
    return [o]
row(witness)


# a 0-d view's type, base and flags
def flags():
    o = np.array(2.5)
    v = o[...]
    return type(v).__name__, v.shape, v.base is o, v is o, v.flags.owndata, v.flags.writeable
row(flags)


# fill through o[(...,)], a write through a view of the view
def fill():
    o = np.array(3, dtype=np.int32)
    o[(Ellipsis,)].fill(7)
    return o, o.dtype
row(fill)


def view_of_view():
    o = np.array(1 + 2j)
    o[...][...] = 4j
    return [o]
row(view_of_view)


def view_of_view_base():
    o = np.array(True)
    w = o[...][...]
    w[()] = False
    return o, w.base is o
row(view_of_view_base)


# o[None] then [0, ...] back to 0-d
def newaxis_back():
    o = np.array(9, dtype=np.uint64)
    u = o[None][0, ...]
    u[...] = 2**40
    return o, type(u).__name__, u.shape
row(newaxis_back)


# a read-only array's 0-d view is read-only
def read_only():
    o = np.array(1.)
    o.flags.writeable = False
    o[...][()] = 3
    return [o]
row(read_only)


# a 0-d result of an n-d array's index with an Ellipsis: a view (#5241)
def nd_view():
    a = np.arange(24.).reshape(2, 3, 4)
    e = a[1, 2, 3, ...]
    e[()] = -1
    return a[1, 2, 3], e.base is a.base, e.flags.owndata
row(nd_view)


def nd_leading_ellipsis():
    a = np.arange(24.).reshape(2, 3, 4)
    a[..., 0, 1, 2][...] = -2
    return [a[0, 1, 2]]
row(nd_leading_ellipsis)


def float32_bits():
    f = np.frombuffer(bytes.fromhex('0100807f'), dtype='float32')
    return type(f[0, ...]).__name__, f[0, ...].tobytes().hex()
row(float32_bits)


def nd_types():
    b = np.arange(6.).reshape(2, 3)
    return type(b[0, 1, ...]).__name__, type(b[..., 0, 1]).__name__
row(nd_types)

for dt in ('int8', 'uint16', 'int64', 'float32', 'complex64'):
    def write_last(dt=dt):
        x = np.zeros(3, dtype=dt)
        x[-1, ...][...] = 6
        return dt, x.tolist()
    row(write_last)

# a 0-d integer array index alone: the element, a scalar; with an Ellipsis a 0-d array
for x in (np.arange(3.), np.arange(3, dtype=np.int8), np.array(['p', 'q', 'r']), np.array([1, 'x', None], dtype=object)):
    row(lambda: (repr(x[np.array(1)]), type(x[np.array(1), ...]).__name__))
row(lambda: [repr(np.arange(6).reshape(2, 3)[np.array(1), np.array(2)])])


# (review) a 0-d integer array index's element is NumPy's scalar of the dtype, with its arithmetic,
# methods and bits; arithmetic on a 0-d view gives scalars; a 0-d view refuses what NumPy refuses, the array unchanged
def int8_precision():
    x = np.array([127], dtype='int8')[np.array(0)]
    return repr(x.real + 1), repr(x.conjugate() + 1), repr(x.imag)
row(int8_precision)


def float32_precision():
    f = np.array([16777216], dtype='float32')[np.array(0)]
    return repr(f.real + 1), repr(f.conjugate() + 1)
row(float32_precision)


for h, dt in (('0100807f00000080', 'complex64'), ('010000000000f07f0000000000000080', 'complex128')):
    def complex_nan_bits(h=h, dt=dt):
        x = np.frombuffer(bytes.fromhex(h), dtype=dt)
        e = x[np.array(0)]
        return dt, e.tobytes().hex(), e.real.tobytes().hex(), np.array(e).tobytes().hex()
    row(complex_nan_bits)


def element_methods():
    x = np.arange(3)[np.array(2)]
    return (repr(x[()]), x.reshape(1).tolist(), repr(x.sum()), repr(x.copy()), x.item(0), x.nbytes,
            x.flags.writeable, repr(x.astype(float, copy=False)))
row(element_methods)


def str_element_reshape():
    s = np.array(['ab', 'c'])[np.array(1)]
    return type(s).__name__, s.reshape(1).tolist(), s.nbytes
row(str_element_reshape)


def view_arithmetic():
    v = np.array(2)[...]
    return repr(v + 1), repr(v > 0), hash(v + 1), repr(-v), repr(~v), repr(abs(v)), repr(np.add(v, 1)), repr(2 * v)
row(view_arithmetic)


def view_float32_arithmetic():
    v = np.array(2.5, dtype=np.float32)[...]
    return repr(v * v), repr(v == 2.5), repr(divmod(v, 2))
row(view_float32_arithmetic)

for value in ([8], (8,), np.array([8]), np.array([[8]])):
    def element_refused(value=value):
        o = np.array(2)
        v = o[...]
        try:
            v[()] = value
        except (TypeError, ValueError) as e:
            return type(e).__name__, e, o
        return 'stored', o
    row(element_refused)


def float_element_refused():
    o = np.array(2.)
    try:
        o[...][()] = [8]
    except ValueError as e:
        return type(e).__name__, e, o
row(float_element_refused)


def inplace_broadcast():
    o = np.array(2)
    v = o[...]
    try:
        v += np.array([8])
    except ValueError as e:
        return type(e).__name__, e, o
row(inplace_broadcast)


def out_broadcast():
    o = np.array(2)
    v = o[...]
    try:
        np.add(v, np.array([8]), out=v)
    except ValueError as e:
        return type(e).__name__, e, o
row(out_broadcast)


def flat_ellipsis():
    o = np.array(2)
    try:
        o.flat[0, ...][()] = 8
    except IndexError as e:
        return type(e).__name__, e, o
row(flat_ellipsis)


def float_invert():
    try:
        return [~np.array(1.)[...]]
    except TypeError as e:
        return type(e).__name__, e
row(float_invert)


def nested_component_base():
    z = np.array([1 + 1j, 3 + 4j])
    return z[1:].imag[0, ...].base is z, z[1:].real.base is z
row(nested_component_base)


# A ufunc's 0-d result is a NumPy scalar, and a NumPy scalar's comparisons and arithmetic take a list or tuple as NumPy's
# do: converted and broadcast, so the mask indexes elementwise (review round 2, finding 1)
def scalar_mask_list():
    a = np.array([10, 20])
    x = np.array(1) + 1
    a[x == [2, 3]] = 0
    b = np.array([10, 20])
    b[(2, 3) != x] = 0
    return a.tolist(), b.tolist()
row(scalar_mask_list)


def scalar_compare_sequences():
    x = np.array(5) * 2
    return [x < [5, 20], [1, 5] > np.array(1) + 1, x == (10, 3), np.int64(2) >= [[1], [3]], np.float64(2.5) > [1, 3],
            np.True_ == [True, False], np.complex128(1 + 2j) != [1 + 2j, 0], np.uint8(3) <= (), np.float32(0.5) == [0.5],
            np.int64(2) == [1, "a"], np.int64(2) != ["2"]]
row(scalar_compare_sequences)


def scalar_arith_sequences():
    x = np.array(1) + 1
    return [x + [3, 4], [3, 4] - x, x ** (1, 2), divmod(np.int8(7), [2, 3]), np.uint8(3) << [1, 2], [6, 5] & np.int64(3),
            np.float32(1.5) / [3], np.True_ | [False, True], np.int64(2) * [1, 2], (1, 2) * np.uint8(2)]
row(scalar_arith_sequences)


# where= and out= of the scalar methods, as the 0-d array's (review round 2, findings 2-4)
def scalar_any_all_where():
    return (np.int64(3).any(where=False), np.int64(0).all(where=False), np.float64(0).any(where=True),
            np.array([[1, 0], [0, 0]]).any(axis=1, where=[False, True]), np.array(0).all(where=False))
row(scalar_any_all_where)


def scalar_clip_where():
    out = np.array([7, 8])
    np.int64(3).clip(0, 2, out=out, where=[True, False])
    o2 = np.array([7, 7, 7])
    np.clip(np.array([5, -1, 9]), 0, 2, out=o2, where=[True, False, True])
    o3 = np.array(7.)
    r = np.float64(3).clip(0, 2, out=o3, where=False)
    return out.tolist(), o2.tolist(), r, o3
row(scalar_clip_where)


def scalar_take_out():
    out = np.array([7, 6])
    r = np.int64(3).take([0, 0], out=out)
    o2 = np.zeros(1, int)
    r2 = np.take(np.array([1.5, 2.5]), [1], out=o2)
    try:
        np.take(np.array([1, 2]), [0, 1], out=np.zeros(3, int))
    except ValueError as e:
        err = (type(e).__name__, str(e))
    return out.tolist(), r is out, o2.tolist(), r2 is o2, err
row(scalar_take_out)


def take_mode():
    a = np.arange(6).reshape(2, 3)
    try:
        np.take(np.array([1, 2]), [0], mode="bad")
    except ValueError as e:
        err = type(e).__name__
    return (np.int64(3).take([1, 2], mode="clip"), np.array([3, 0, 5]).take([5, -7], mode="wrap"),
            np.take(a, [-1, 7], axis=1, mode="clip"), np.take(a, [[-1], [7]], axis=0, mode="wrap"), err)
row(take_mode)


# take returns a copy: writes to a scalar-index take with each mode, along an axis, never reach the source
def take_scalar_copy():
    res = []
    for mode in ("raise", "clip", "wrap"):
        a = np.array([[1, 2], [3, 4]])
        r = np.take(a, 2 if mode != "raise" else 1, axis=0, mode=mode)
        r[:] = 0
        b = np.arange(8).reshape(2, 2, 2)
        r2 = b.take(-3, axis=1, mode=mode) if mode != "raise" else b.take(-1, axis=1)
        r2[...] = -1
        res.append((a.tolist(), r.tolist(), b.tolist(), r2.tolist(), r.flags.writeable, r.flags.owndata))
    return res
row(take_scalar_copy)


# a boolean index on a scalar, as on its 0-d array; astype's dtype keyword; argsort of one element; no dot method
def scalar_misc():
    x = np.array(1) + 1
    return (x[True], x[np.False_], np.int64(3).astype(dtype=float), np.int32(4).argsort(), np.argsort(np.array(3)),
            hasattr(np.int32(4), "dot"))
row(scalar_misc)


# np.complex64 made by its constructor is rounded to float32's parts, as one read from an array: equal hashes, one set
# element, item() the Python complex of the float32 values
def complex64_rounded():
    x = np.complex64(1.1 + 2.2j)
    y = np.array(1.1 + 2.2j, dtype=np.complex64)[()]
    z = np.complex64(0.1, -1e-8)
    return hash(x) == hash(y), len({x, y}), x.item(), z.item(), np.complex64(np.complex128(1.1 + 2.2j)).item()
row(complex64_rounded)

# A basic integer with ellipsis aliases its element, a 0-d integer array with ellipsis copies it.
def ellipsis_writes(x, value):
    view = x[0, ...]
    detached = x[np.array(0), ...]
    view[()] = value
    first = x.tolist()
    detached[()] = x[1]
    return first, x.tolist(), detached.shape


for x, value in [(np.arange(2), 7), (np.array(["a", "b"]), "z"), (np.array([1, "b"], object), "z")]:
    row(lambda: ellipsis_writes(x, value))


# The view stays an array for out= and overrides. Native 0-d operations return scalars.
def view_dispatch():
    class Override:
        def __array_ufunc__(self, ufunc, method, *inputs, **kwargs):
            return v

    a = np.array([0.0])
    v = a[..., 0]
    r = np.array(2.75).round(out=v)
    return (r is v, a.tolist(), (Override() - v) is v, (v == Override()) is v,
            type(4 - v).__name__, type(v == 3).__name__, type(-v).__name__)
row(view_dispatch)


# A scalar index yields integer coordinates, even if it came from an ellipsis view.
def unravel_views():
    v = np.array([4])[..., 0]
    return [tuple((type(x).__name__, x.tolist()) for x in np.unravel_index(i, (2, 3), order=order))
            for i, order in [(4, "C"), (v, "F"), ([4], "F")]]
row(unravel_views)


# A view of one transposed element shares flat writes. The same string array is a
# sequence for an element store and broadcasts into the ellipsis view.
def view_stores():
    a = np.arange(6).reshape(2, 3).T
    v = a[1, 0, ...]
    a.flat[2] = 7
    src = np.array(["9"])
    try:
        v[()] = src
    except ValueError as e:
        before = v.item()
        v[...] = src
        return type(e).__name__, before, a.tolist()
    return "stored", a.tolist()
row(view_stores)


# The result's rank decides whether ordered dispatch returns a scalar or an array.
def view_order():
    a = np.arange(6).reshape(2, 3).T
    v = a[2, 1, ...]
    return (type(np.add(v, v, order="F")).__name__, np.add(a, v, order="C").strides,
            (v - a).strides, (a >= v).strides, divmod(a, v)[0].strides)
row(view_order)
