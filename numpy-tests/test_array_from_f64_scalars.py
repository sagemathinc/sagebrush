# np.array / np.asarray of a list or tuple of NumPy float64 scalars, alone or among Python floats (the runtime's
# one-pass path, #16529), and of everything next to them that takes the general path: values to the bit, dtype,
# shape, independence from the inputs, and the errors.
import struct
import numpy as np


def show(label, f):
    try:
        r = f()
    except Exception as e:
        print(label, "->", type(e).__name__, e)
        return
    print(label, "->", r.dtype, r.shape, r.flags.c_contiguous, r.flags.writeable, r.base is None, r.tobytes().hex())


bits = lambda v: struct.unpack("<d", struct.pack("<Q", v))[0]
f = np.float64
special = [0.0, -0.0, np.inf, -np.inf, np.nan, 5e-324, 1.7976931348623157e308, bits(0x7ff8000000000001), 2.0, -3.0]
scal = [f(v) for v in special]

# a history list grown by one value per step from an array's elements, as a delay-equation solver's
ts = np.linspace(0.0, 3.0, 40)
hx, hy = [ts[0]], [np.exp(-ts[0])]
for t in ts[1:]:
    hx.append(t)
    hy.append(np.exp(-t))
show("history hx", lambda: np.array(hx))
show("history hy", lambda: np.array(hy))
show("history asarray", lambda: np.asarray(hy))

show("specials as float64 scalars", lambda: np.array(scal))
show("specials tuple", lambda: np.array(tuple(scal)))
show("scalars and floats mixed", lambda: np.array([f(1.5), 2.5, f(-0.0), -0.0]))
show("floats then a scalar", lambda: np.array([2.5, f(3.0)]))
show("one scalar", lambda: np.array([f(7.0)]))
show("dtype float", lambda: np.array(scal, dtype=float))
show("dtype 'float64'", lambda: np.array([f(1.25), f(2.0)], dtype="float64"))
show("dtype np.float64", lambda: np.array([f(1.25), 0.5], dtype=np.float64))

# next to it: the general path, unchanged
show("dtype int64", lambda: np.array([f(1.0), f(2.0)], dtype=np.int64))
show("dtype float32", lambda: np.array([f(1.1), f(2.2)], dtype=np.float32))
show("with a Python int", lambda: np.array([f(2.0), 3]))
show("int first", lambda: np.array([3, f(2.0)]))
show("with a bool", lambda: np.array([f(2.0), True]))
show("with a float32", lambda: np.array([np.float32(1.5), f(2.0)]))
show("with an int64 scalar", lambda: np.array([f(2.0), np.int64(3)]))
show("with a complex", lambda: np.array([f(2.0), 1j]))
show("nested", lambda: np.array([[f(1.0), f(2.0)], [f(3.0), f(4.0)]]))
show("ragged", lambda: np.array([[f(1.0)], f(2.0)]))


class Sub(np.float64):
    pass


show("a float64 subclass", lambda: np.array([Sub(1.5), f(2.0)]))

# a fresh array, not tied to the list
src = [f(1.0), f(2.0)]
a = np.array(src)
src[0] = f(9.0)
a[1] = 5.0
print("independent", a.tolist(), [float(v) for v in src])
