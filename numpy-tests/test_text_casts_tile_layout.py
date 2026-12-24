# NumPy string scalars and bytes cast to numbers, and the memory layout of np.tile's copy.
import numpy as np


def show(label, f):
    try:
        r = f()
        print(label, repr(r), getattr(r, "dtype", None))
    except Exception as e:
        print(label, type(e).__name__, str(e))


# a trailing NUL of a string scalar: gone for the whole input and for every unsigned, inexact and bool cast
s = np.str_("1\0")
for name in ("int8", "int64", "uint8", "uint64", "float64", "complex128", "bool"):
    if "int" in name:
        show("scalar " + name, lambda: getattr(np, name)(s))
    show("array " + name, lambda: np.array(s, name))
    show("list " + name, lambda: np.array([s, "2"], name))
    show("plain str " + name, lambda: np.array("1\0", name))

# bytes among the items of a complex array are UTF-8 text
for name in ("complex64", "complex128"):
    show("bytes " + name, lambda: np.array(["1", b"8"], dtype=name))
    show("bytes only " + name, lambda: np.array(b"1+2j", dtype=name))
    show("bytes nested " + name, lambda: np.array([[b"1j"], ["2"]], dtype=name))
    show("bytes bad " + name, lambda: np.array([b"x"], dtype=name))
    show("bytes Arabic digit " + name, lambda: np.array([b"\xd9\xa1j"], dtype=name))
    show("bytes not UTF-8 " + name, lambda: np.array([b"\xff"], dtype=name))

# np.tile with every count 1 copies A in A's own layout
base = np.arange(24).reshape(2, 3, 4)
for name in ("int64", "float32", "complex128", "bool", "U3", "O"):
    b = base.astype(name)
    for label, a in (("C", b), ("F", np.asfortranarray(b)), ("T", b.T), ("swapped", b.transpose(1, 0, 2)), ("reversed", b[::-1])):
        for reps in (1, (1, 1), (1, 1, 1, 1), 2):
            r = np.tile(a, reps)
            print("tile", name, label, reps, r.shape, r.strides, r.flags.c_contiguous, r.flags.f_contiguous, r.ravel("K").tolist()[:9],
                  r.tobytes("A")[:24] if name != "O" else "")
        r = np.tile(a, 1)
        r.flat[1] = r.flat[2]
        print("tile flat write", name, label, r.ravel()[:4].tolist(), a.ravel()[:4].tolist())
