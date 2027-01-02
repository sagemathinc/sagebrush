# Sums of products in dtypes of 16 and 32 bits whose total passes 2**53, which a double no longer holds. The expected
# output, numpy_narrow_products_cases.out, is NumPy 2.5.1's for this file.
import numpy as np


def show(label, f):
    x = np.asarray(f())
    print(label, x.dtype, x.tolist())


def filled(n, dtype, low, high):
    # (values near one end of the dtype, a few smaller ones among them)
    a = np.full(n, high, dtype)
    a[::5] = low
    a[1::7] = high - 2
    return a


for dtype, n, low, high in [("uint16", 2**21 + 2**19 + 11, 65531, 65535), ("int16", 2**23 + 2**21 + 13, 32749, 32767),
                            ("uint32", 2047, 4294967279, 4294967295), ("int32", 4099, 2147483629, 2147483647)]:
    a = filled(n, dtype, low, high)
    b = a[::-1]
    show(dtype + " dot", lambda: np.dot(a, a))
    show(dtype + " method", lambda: a.dot(b))
    show(dtype + " @", lambda: a @ b)
    show(dtype + " vdot", lambda: np.vdot(a, b))
    show(dtype + " inner", lambda: np.inner(b, a))
    show(dtype + " tensordot", lambda: np.tensordot(a, b, 1))
    show(dtype + " vecdot", lambda: np.vecdot(a, b))
    show(dtype + " einsum", lambda: np.einsum("i,i->", a, b))
    show(dtype + " steps", lambda: a[1::1] @ b[:-1])
    show(dtype + " column", lambda: a[None, :] @ b[:, None])
    show(dtype + " rows", lambda: np.dot(np.broadcast_to(a, (2, n)), b))
    show(dtype + " row", lambda: b @ np.stack([a, b], axis=1))
    if dtype[0] == "i":
        show(dtype + " signs", lambda: np.dot(-a, a))
        show(dtype + " lowest", lambda: np.dot(np.full(n, np.iinfo(dtype).min, dtype), np.full(n, np.iinfo(dtype).min, dtype)))
        show(dtype + " mixed", lambda: np.dot(a, np.ones(n, np.int8) * np.int8(-128)))
wide = np.full((3, 2**21 + 9), 65535, np.uint16)
wide[1, ::2] = 65533
show("matrix product", lambda: wide @ wide.T)
show("small", lambda: np.array([65535, 65534], np.uint16) @ np.array([65533, 7], np.uint16))
