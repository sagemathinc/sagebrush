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


# (Codex review of 741a7361) a 0-d integer array index's element is NumPy's scalar of the dtype, with its arithmetic,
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
