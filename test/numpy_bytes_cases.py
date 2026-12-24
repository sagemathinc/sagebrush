# bytes(), bytearray() and bytearray.extend() of NumPy arrays: the array's raw bytes in C order, never its items
import numpy as np


def show(label, f):
    try:
        r = f()
        r = r.hex() if isinstance(r, (bytes, bytearray)) else r
    except Exception as e:
        r = type(e).__name__
    print(label, r)


def ext(a):
    b = bytearray(b"*")
    b.extend(a)
    return b


arrays = [(d, np.array([1, 2, 200], dtype=d)) for d in ("int16", "uint8", "int32", "int64", "uint64", "float32", "float64", "complex128")]
arrays += [
    ("int8", np.array([1, -2], dtype="int8")),
    ("bool", np.array([True, False])),
    ("default ints", np.arange(3)),
    ("2-d", np.arange(6, dtype="int16").reshape(2, 3)),
    ("empty", np.array([], dtype="int32")),
    ("one item", np.array([3])),
    ("one float", np.array([3.5])),
]
for name, a in arrays:
    show(f"bytes {name}", lambda: bytes(a))
    show(f"bytearray {name}", lambda: bytearray(a))
    show(f"extend {name}", lambda: ext(a))
# (extend takes a C-contiguous array only)
for name, a in (("strided", np.arange(6, dtype="int16")[::2]), ("reversed", np.arange(3, dtype="int16")[::-1]),
                ("transposed", np.arange(6, dtype="int16").reshape(2, 3).T), ("0-d int", np.array(3)), ("0-d float", np.array(3.5))):
    show(f"bytes {name}", lambda: bytes(a))
    show(f"bytearray {name}", lambda: bytearray(a))
    show(f"extend {name}", lambda: ext(a))
print(np.frombuffer(bytes(np.arange(8)), dtype=np.int64))


class S(bytes):
    pass


show("subclass", lambda: S(np.arange(2, dtype="int16")))
show("bytes(np.int64(2))", lambda: bytes(np.int64(2)))

# an array in the other methods that take a buffer
def put(a, k):
    b = bytearray(b"abcd")
    b[k] = a
    return b


for d, a in [*arrays, ("2-D", np.arange(6, dtype="int16").reshape(2, 3)), ("Fortran", np.arange(6, dtype="int16").reshape(2, 3).T), ("empty", np.array([], "int32"))]:
    show(f"join {d}", lambda: b"-".join([a, b"x", a]))
    show(f"in {d}", lambda: a in b"*\x01\x00\x02\x00\xc8\x00")
    show(f"slices {d}", lambda: put(a, slice(1, 3)))
    show(f"step {d}", lambda: put(a, slice(0, 4, 2)))

# and where a method of bytes, str() or re takes one
import re
u = np.array([98, 99], dtype="uint8")
for d, a in [("uint8", u), ("one", u[:1]), ("int16", np.array([25185], "int16")), ("Fortran", np.arange(6, dtype="int8").reshape(2, 3).T)]:
    for op in ["b'abcd'.find(a)", "b'abcd'.count(a)", "b'abcd'.index(a)", "b'abcd'.split(a)", "b'abcd'.partition(a)[::2]", "b'abcd'.strip(a)", "b'abcd'.replace(a, b'-')", "b'abcd'.startswith(a)", "b'%b' % (a,)", "str(a, 'latin1')", "re.findall(b'b', a)", "bytes.fromhex(a)", "b'abcd'.translate(None, a)"]:
        show(f"{op} {d}", lambda: eval(op))
    show(f"__add__ {d}", lambda: b"ab".__add__(a))
