import numpy as np
a = np.arange(24).reshape(2, 3, 4)
f = np.asfortranarray(a)
cases = [a, f, a.transpose(2, 0, 1), a[:, ::-1, :], a[::-1, :, ::2], f[:, 1:, :], np.asfortranarray([[1., 5.], [3., 9.]]),
         a[:, :1, :], np.arange(6).reshape(1, 6), np.arange(6).reshape(6, 1).T, a.swapaxes(0, 2)[::-1]]
for x in cases:
    print([x.ravel(o).tolist() for o in ("C", "F", "A", "K")], np.ravel(x, "K").tolist() == x.ravel("K").tolist(),
          x.flatten("K").tolist() == x.ravel("K").tolist())
for bad in ("X", 1, "cc", np.array(["F"]), 1.5):
    try:
        a.ravel(bad)
    except Exception as e:
        print(type(e).__name__, e)
print(a.ravel(None).tolist()[:3], a.ravel("k").tolist()[:3], a.ravel(b"F").tolist()[:3], np.ravel(a, b"F").tolist()[:3], a.flatten(b"F").tolist()[:3])
B = np.broadcast_to
cases2 = [B(np.arange(3), (2, 3)), B(np.arange(3)[:, None], (3, 2)), B(np.arange(4), (2, 3, 4)), B(np.arange(6).reshape(2, 1, 3), (2, 4, 3)),
         B(f[:, :, :1], (2, 3, 5)), B(f[:, :1, :], (2, 4, 4)).transpose(2, 0, 1), B(np.arange(3)[::-1], (2, 3)),
         B(f[:1], (3, 3, 4)),
         f[:, ::-1], a.transpose(1, 2, 0)[:, :, ::-1],
         np.ones((1, 3, 1, 2))[:, ::-1], np.zeros((4, 0, 3)).T]
for x in cases2:
    print(x.strides, [x.ravel(o).tolist() for o in ("C", "F", "A", "K")], np.ravel(x, "K").tolist() == x.flatten("K").tolist())
import numpy as np
a = np.arange(6).reshape(2, 3)
class S(str):
    def upper(self): return "F"
    def __str__(self): return "F"
class B(bytes):
    def decode(self, *x, **k): return "F"
class Custom: pass
x = np.broadcast_to(np.arange(4).reshape(1, 2, 2), (2, 2, 2)).transpose(2, 0, 1)
print(np.ravel(x, "K").tolist(), x.ravel("K").tolist(), x.flatten("K").tolist())
print(a.ravel(S("C")).tolist(), a.ravel(B(b"C")).tolist(), np.ravel(a, S("f")).tolist(), a.flatten(B(b"F")).tolist())
for o in [b"X", "\ud800", "\xe9", "CC", "", b"", Custom(), np.str_("F"), bytearray(b"F"), memoryview(b"F"), 1.5, np.array(["F"]), [1]]:
    try:
        print(a.ravel(o).tolist())
    except Exception as e:
        print(type(e).__name__, e)
a = np.empty((2048, 512), dtype=object)
a[0, 0] = "first"
b = a.flatten("F")
print(b.shape, b[0], b[1])  # (owndata/base of object copies: the Codex backlog item, not checked here)
rng = np.random.default_rng(5)
bad = 0
for t in range(600):
    nd = int(rng.integers(2, 5))
    shape = [int(rng.integers(1, 4)) for _ in range(nd)]
    base = np.arange(int(np.prod(shape))).reshape(shape)
    if rng.random() < 0.5:
        base = base.transpose(list(rng.permutation(nd)))
    bshape = list(base.shape)
    for i in range(nd):
        if bshape[i] == 1 and rng.random() < 0.7:
            bshape[i] = int(rng.integers(2, 4))
    y = np.broadcast_to(base, bshape)
    if rng.random() < 0.6:
        y = y.transpose(list(rng.permutation(nd)))
    sl = tuple(slice(None, None, -1) if rng.random() < 0.25 else slice(None, None, 2) if rng.random() < 0.2 else slice(None) for _ in range(nd))
    y = y[sl]
    print(t, np.ravel(y, "K").tolist(), y.flatten("K").tolist() == y.ravel("K").tolist())

# Copies have their own K order. Check the actual storage and the values
# read in both logical and memory order, including tied broadcast strides.
def layout(x):
    return x.strides, x.ravel().tolist(), x.ravel(order="K").tolist()


for dt in (np.float32, float, np.complex64, complex):
    a = np.arange(12.).astype(dt).reshape(3, 4)
    if np.iscomplexobj(a):
        a.imag[:] = a.real + 1
    for x in (a.T, a.T[::-1], a[::-1, ::-2], a[0, ::-1], a[:1].T,
              np.broadcast_to(a[0], (3, 4)), np.broadcast_to(a[0], (2, 3, 4))):
        print("default", x.dtype, x.shape, layout(x.astype(dt)), layout(np.copy(x)))
        for order in ("C", "F", "A", "K"):
            print(order, layout(x.astype(dt, order=order)), layout(np.copy(x, order=order)),
                  layout(x.copy(order=order)))

# A method copy defaults to C (also for None), the other three to K.
a = np.arange(6).reshape(2, 3)
b = a.copy(order="F")
print(b.flags.f_contiguous, b.strides, b.ravel(order="K").tolist())
print(np.arange(6.).reshape(2, 3).T.copy(order=None).strides)


def copies(x, order):
    return (x.copy(order=order), x.astype(x.dtype, order=order),
            np.copy(x, order=order), np.array(x, copy=True, order=order))


def storage(x):
    f = x.flags
    return (x.dtype.str, f.c_contiguous, f.f_contiguous, f.owndata, f.writeable, layout(x))


def views(a):
    x = a.reshape(3, 4)
    return (x, np.asfortranarray(x), x.T, np.broadcast_to(x[0], (3, 4)),
            x.T[::-1], a.reshape(2, 2, 3).transpose(2, 0, 1), x[:1].T, x[:0])


orders = ("C", "F", "A", "K", None)
for dt in ("int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64",
           "bool", "<U3", "object", "float32", "float64", "complex64", "complex128"):
    a = np.arange(12)
    if dt == "bool":
        a = a % 3 == 1
    for x in views(a.astype(dt)):
        print(dt, x.shape, x.strides, [layout(y) for y in (x.copy(), x.astype(dt), np.copy(x), np.array(x))])
        for order in orders:
            print(dt, order, [storage(y) for y in copies(x, order)])
            z = x.astype(dt, order=order, copy=False)
            print(z is x, z.strides)

# Changing representation must keep the source axis ordering and use the
# destination item size, including casts between the different array types.
for src, dst in (("int16", "uint32"), ("int8", "<U2"), ("<U2", "int32"),
                 ("<U2", object), (object, "float32"), (object, "<U1"), ("int64", object)):
    for x in views(np.arange(12).astype(src)):
        for order in orders:
            print(storage(x.astype(dst, order=order)), storage(np.array(x, dtype=dst, copy=True, order=order)))

a = np.arange(6).reshape(2, 3)
for o in ("Q", "cf", 1, b"f", "k"):
    for call in (lambda: a.copy(order=o), lambda: a.astype(float, order=o),
                 lambda: np.copy(a, order=o), lambda: np.array(a, order=o)):
        try:
            print(layout(call()))
        except Exception as e:
            print(type(e).__name__, e)

# ndmin prepends axes without losing a non-C layout. A list can also
# request F order on creation, before there are any source strides.
for order in orders:
    for x in (a.T, a[:0], np.arange(12).reshape(2, 2, 3).transpose(2, 0, 1), a.tolist()):
        print(order, storage(np.array(x, copy=True, order=order, ndmin=4)), storage(np.copy(x, order=order)))

# A copy owns its slots but keeps the same Python objects.
a = np.empty((2, 3), dtype=object)
item = []
a[0, 0] = item
for b in copies(a, "F"):
    print(b[0, 0] is item)
    b[0, 0] = None
    print(a[0, 0] is item)

# These storage types are refused by the runtime at construction. Where
# available, check the same layouts in element units and the actual values.
for dt in ("|S3", "datetime64[D]", "timedelta64[h]", "float16"):
    try:
        a = np.arange(12).astype(dt)
    except NotImplementedError as e:
        assert dt in str(e)
        continue
    for x, ints in zip(views(a), views(np.arange(12))):
        for order in orders:
            for y, ref in zip(copies(x, order), copies(ints, order)):
                assert y.dtype == np.dtype(dt)
                assert tuple(s // y.itemsize for s in y.strides) == tuple(s // ref.itemsize for s in ref.strides)
                assert y.ravel("K").astype("int64").tolist() == ref.ravel("K").tolist()

# Copies with Fortran strides still support independent logical flat writes.
for dt in ("int16", "complex64", "<U2", object):
    a = np.arange(6).astype(dt).reshape(2, 3)
    for b in copies(a, "F"):
        f = b.flat
        f[1], f[-1] = 9, 8
        print(f[1], f[::2].tolist(), b.tolist(), a.tolist(), np.array(f).tolist())

# Resolve an unsized Unicode dtype before deciding if this is a conversion.
x = np.arange(12).astype("<U2").reshape(3, 4).T[::-1]
for dt in (str, "<U", "<U0", "<U1", "<U2", "<U3"):
    print(storage(np.array(x, dtype=dt, copy=True, order="A")), x.astype(dt, copy=False) is x)

# A cast via array/asarray keeps the stride permutation under A, while
# astype chooses a contiguous layout. Parse bytes before choosing either.
x = np.arange(12).reshape(2, 2, 3).transpose(2, 0, 1)[::-1]
for order in (b"a", b"c", b"f", None):
    print("cast order", order, np.array(x, float, order=order).strides,
          np.asarray(x, float, order=order).strides, np.asarray(x, float, order=order, copy=True).strides,
          x.astype(float, order=order).strides)
