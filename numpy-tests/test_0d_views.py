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
