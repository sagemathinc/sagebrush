# ndarray.resize, in place (#3976): the memory in its stored order, cut or padded with zeros, and None. refcheck=False
# throughout: CPython 3.14's NumPy refuses refcheck=True even for an array only one name holds.
import numpy as np
a = np.linspace(0, 1, 3, dtype=np.float32)
print(a.resize((4,), refcheck=False), a.tolist(), a.dtype, a.shape, a.strides, a.flags.owndata)
b = np.arange(6)
b.resize(2, 2, refcheck=False)
print(repr(b), b.strides)
b.resize((3,), refcheck=False)
print(repr(b))
b.resize((2, 0, 3), refcheck=False)
print(repr(b), b.shape)
c = np.asfortranarray(np.arange(6).reshape(2, 3))
c.resize((3, 3), refcheck=False)
print(c.tolist(), c.flags.c_contiguous, c.flags.f_contiguous, c.strides)
d = np.array([1, "x"], dtype=object)
d.resize(4, refcheck=False)
print(d.tolist())
s = np.array(["ab", "c"])
s.resize(3, refcheck=False)
print(s.tolist(), s.dtype)
z = np.array([1 + 2j, 3 - 1j])
z.resize((3,), refcheck=False)
print(z.tolist())
z.resize(1, refcheck=False)
print(z.tolist())
m = np.array([True, False])
m.resize(2, 2, refcheck=False)
print(m.tolist())
e = np.arange(3)
print(e.resize(), e.tolist())
print(e.resize(None, refcheck=False), e.tolist())
g = np.arange(4)
for t in [g[::2], g[:2], np.arange(6).reshape(2, 3)]:
    try:
        t.resize(5, refcheck=False)
    except ValueError as x:
        print("ValueError", x)
for args in [((2,), 3), (2.5,)]:
    try:
        np.arange(3).resize(*args, refcheck=False)
    except TypeError as x:
        print("TypeError", x)
