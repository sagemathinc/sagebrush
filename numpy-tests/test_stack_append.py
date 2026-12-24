# np.hstack and np.vstack of float64 arrays and lists of floats (the runtime's one-call path, #12139) and of
# everything next to them that takes the general path: values to the bit, dtype, shape, layout, independence from
# the inputs, and the errors.
import struct
import numpy as np


def show(label, f, layout=True):
    try:
        r = f()
    except Exception as e:
        print(label, "->", type(e).__name__, e)
        return
    # (layout False: NumPy keeps a Fortran-ordered input's order, which Sagebrush's concatenate doesn't yet)
    print(label, "->", r.dtype, r.shape, r.flags.c_contiguous if layout else "", r.flags.writeable, r.base is None,
          r.tobytes().hex())


bits = lambda v: struct.unpack("<d", struct.pack("<Q", v))[0]
special = [0.0, -0.0, np.inf, -np.inf, np.nan, 5e-324, 1.7976931348623157e308, bits(0x7ff8000000000001)]

# a history grown by one value and one row per step, as a delay-equation solver's
xs = np.array([-1.0, 0.0])
ys = np.array([[0.0], [0.0]])
for i in range(60):
    xs = np.hstack([xs, [i * 0.01 + 0.01]])
    ys = np.vstack([ys, [[0.1 * i]]])
show("history xs", lambda: xs)
show("history ys", lambda: ys)
zs = np.array([[1.0, 2.0]])
for i in range(5):
    zs = np.vstack([zs, np.array([i, -i], dtype=float)])
show("rows from 1-d arrays", lambda: zs)

a = np.array(special)
show("hstack specials", lambda: np.hstack([a, special, (1.5, -2.5)]))
show("vstack specials", lambda: np.vstack([a, special]))
show("vstack list of rows", lambda: np.vstack([[special, special], a.reshape(1, -1)]))
show("vstack tuple of tuples", lambda: np.vstack(((1.5, 2.5), (3.5, 4.5))))
show("hstack one array (a copy)", lambda: np.hstack([a]))
show("hstack tuple", lambda: np.hstack((a, a)))
show("hstack strided view", lambda: np.hstack([np.arange(10.0)[::3], np.arange(10.0)[::-2]]))
show("vstack F-order", lambda: np.vstack([np.asfortranarray(np.arange(6.0).reshape(2, 3)), np.ones((1, 3))]), False)
show("vstack transposed", lambda: np.vstack([np.arange(6.0).reshape(3, 2).T, np.arange(3.0)]), False)
show("vstack column view", lambda: np.vstack([np.arange(12.0).reshape(3, 4)[:, 1:3], [[9.5, 8.5]]]))
show("hstack empty pieces", lambda: np.hstack([np.zeros(0), [], np.ones(2)]))
show("vstack empty rows", lambda: np.vstack([np.zeros((0, 2)), [[1.0, 2.0]]]))

# the input arrays are not shared with the result
b = np.arange(4.0)
c = np.hstack([b, [9.0]])
b[0] = 100.0
show("hstack after the input changed", lambda: c)
d = np.arange(4.0).reshape(2, 2)
e = np.vstack([d, [[7.0, 8.0]]])
d[0, 0] = 100.0
show("vstack after the input changed", lambda: e)

# next to it: the general path
show("hstack ints", lambda: np.hstack([np.arange(3), [4, 5]]))
show("hstack float with int list", lambda: np.hstack([np.zeros(2), [1, 2]]))
show("hstack mixed list", lambda: np.hstack([np.zeros(2), [1, 2.5]]))
show("hstack float32", lambda: np.hstack([np.zeros(2, dtype=np.float32), [1.5]]))
show("hstack bools", lambda: np.hstack([[True], [1.5]]))
show("hstack complex", lambda: np.hstack([np.zeros(2), [1j]]))
show("hstack 0-d", lambda: np.hstack([np.float64(1.5), np.array(2.5), 3.5]))
show("hstack 2-d", lambda: np.hstack([np.ones((2, 2)), np.zeros((2, 1))]))
show("hstack dtype", lambda: np.hstack([np.ones(2), [2.5]], dtype=np.float32))
show("vstack dtype", lambda: np.vstack([np.ones(2), [2, 3]], dtype=complex))
show("vstack 3-d", lambda: np.vstack([np.ones((1, 2, 2)), np.zeros((1, 2, 2))]))
show("vstack scalars", lambda: np.vstack([1.5, 2.5]))
show("hstack list subclass", lambda: np.hstack([type("L", (list,), {})([1.5, 2.5]), [3.5]]))
show("hstack np.float64 list", lambda: np.hstack([[np.float64(1.5), np.float64(2.5)], [3.5]]))
show("vstack ragged rows", lambda: np.vstack([[[1.5, 2.5], [3.5]]]))
show("vstack rows of different widths", lambda: np.vstack([np.ones((2, 2)), [[1.5, 2.5, 3.5]]]))
show("vstack 1-d of different lengths", lambda: np.vstack([np.ones(2), np.ones(3)]))
show("hstack 1-d with 2-d", lambda: np.hstack([np.ones(2), np.ones((1, 2))]))
show("vstack 2-d with 3-d", lambda: np.vstack([np.ones((1, 2)), np.ones((1, 1, 2))]))
show("hstack empty", lambda: np.hstack([]))
show("vstack empty", lambda: np.vstack(()))
