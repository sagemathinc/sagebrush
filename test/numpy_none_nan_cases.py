# None into a numeric array, as NumPy converts it: NaN into a float dtype,
# NaN in both parts into a complex one, False into bool, int()'s TypeError
# into an integer one; through np.array, asarray, setitem, a slice set,
# fill, full and astype from an object array.  Compared with CPython's
# NumPy by numpy-none-nan.test.ts
import numpy as np
import warnings
warnings.simplefilter("ignore")
def show(t, f):
    try:
        r = f()
        print(t, "|", r.dtype.name, r.tolist())
    except Exception as e:
        print(t, "| !!", type(e).__name__)
for dt in ("float64", "float32", "complex128", "complex64", "int64", "int8", "uint32", "bool", "object"):
    show(f"array [None, 1] {dt}", lambda: np.array([None, 1.0], dtype=dt))
    show(f"array None {dt}", lambda: np.array(None, dtype=dt))
    show(f"array [[None, 2]] {dt}", lambda: np.array([[None, 2]], dtype=dt))
    show(f"array ([None], (2, None)) {dt}", lambda: np.array([(None, 1), [2, None]], dtype=dt))
    show(f"asarray [None] {dt}", lambda: np.asarray([None], dtype=dt))
    def setit(dt=dt):
        a = np.zeros(2, dtype=dt); a[0] = None; return a
    show(f"setitem None {dt}", setit)
    def setsl(dt=dt):
        a = np.zeros(3, dtype=dt); a[1:] = [None, 2]; return a
    show(f"setslice [None, 2] {dt}", setsl)
    def setall(dt=dt):
        a = np.ones((2, 2), dtype=dt); a[:, 0] = None; return a
    show(f"setcolumn None {dt}", setall)
    def fl(dt=dt):
        a = np.zeros(2, dtype=dt); a.fill(None); return a
    show(f"fill None {dt}", fl)
    show(f"full None {dt}", lambda: np.full(2, None, dtype=dt))
    show(f"full [None, 3] {dt}", lambda: np.full((2, 2), [None, 3], dtype=dt))
    show(f"object astype {dt}", lambda: np.array([None, 1.0, 2j if "complex" in dt else 3], dtype=object).astype(dt))
show("array [None, 1] no dtype", lambda: np.array([None, 1.0]))
show("full None no dtype", lambda: np.full(2, None))
show("array [None, 1j] complex", lambda: np.array([None, 1j], dtype=complex))
show("nan sum", lambda: np.array([np.nansum(np.array([None, 1.0, 2.0], dtype=float))]))
show("isnan", lambda: np.isnan(np.array([None, 1.0], dtype=float)))
# fill's value is one scalar: a list or tuple, with None in it or not, is its truth into bool, else an error
for dt in ("float64", "float32", "complex128", "int64", "uint8", "bool"):
    for v in ([None], [1], (2,), [1, 2], [[None]], [], range(2), None, True):
        def fl(dt=dt, v=v):
            a = np.zeros(2, dtype=dt); a.fill(v); return a
        show(f"fill {v!r} {dt}", fl)
# an ndarray is one scalar to fill too (only a 0-d one, or a size-1 one's truth into bool); a complex into a real dtype
for dt in ("float64", "float32", "complex128", "int64", "uint8", "bool"):
    for v in (np.array([2.5]), np.array([1.0, 2.0]), np.array([[0.0]]), np.array(7), np.array([], float), 1j, 1.5, True):
        def fl(dt=dt, v=v):
            a = np.zeros(2, dtype=dt); a.fill(v); return a
        show(f"fill {type(v).__name__} {np.ndim(v)}-d {np.size(v)} {dt}", fl)
# a NumPy complex scalar is cast into a real dtype (its real part), a Python complex refused
for dt in ("float64", "float32", "int64", "int8", "uint8", "uint64", "bool", "complex64"):
    for v in (np.complex128(1 + 2j), np.complex64(2 - 3j), np.complex128(3 + 0j), 2j, complex(4, 0)):
        def fl(dt=dt, v=v):
            a = np.zeros((2, 2), dtype=dt); a.fill(v); return a
        show(f"fill {type(v).__name__} {v} {dt}", fl)
# by the value's type ancestry, not its name: a NumPy complex scalar's subclass is cast, a Python complex subclass
# named like a NumPy type refused
class complex64(complex): pass
class Derived128(np.complex128): pass
class Derived64(np.complex64): pass
for dt in ("float64", "int8", "uint64", "bool"):
    for v in (complex64(1 + 2j), Derived128(3 - 1j), Derived64(2 + 5j)):
        def fl(dt=dt, v=v):
            a = np.zeros(2, dtype=dt); a.fill(v); return a
        show(f"fill {type(v).__name__} {dt}", fl)
# the refusal names the value's own type, a subclass's too
class MyC(complex): pass
for dt in ("float64", "int8"):
    for v in (MyC(1 + 2j), complex64(3j), 2j):
        a = np.zeros(2, dtype=dt)
        try:
            a.fill(v)
            print("fill message", type(v).__name__, dt, "|", a.tolist())
        except TypeError as e:
            print("fill message", type(v).__name__, dt, "|", e)
# the class is the library's: rebinding np.complexfloating changes nothing
saved = np.complexfloating
for bound in (complex, float):
    np.complexfloating = bound
    try:
        for v in (1 + 2j, np.complex128(1 + 2j)):
            def fl(v=v):
                a = np.zeros(2); a.fill(v); return a
            show(f"fill rebound {bound.__name__} {type(v).__name__}", fl)
    finally:
        np.complexfloating = saved
