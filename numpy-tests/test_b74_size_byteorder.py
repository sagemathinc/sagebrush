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
