# scipy.special's airy, airye, itairy, ai_zeros, bi_zeros and MATLAB mode's airy over their kernels (engine/algo-airy-airy).
# airy_airy.expected: the digits are mpmath 1.3.0's at 60 digits, rounded once; the types, shapes, nan at infinity and
# errors are those of SciPy 1.18.1.
import sys
import numpy as np
import scipy.special as sc
import _algos, _matlab, _skltree

_print = print


def print(*what):  # (no blanks at the ends of lines)
    _print("\n".join(line.rstrip() for line in " ".join(map(str, what)).split("\n")))



def hexes(a):
    a = np.asarray(a)
    parts = [a.real, a.imag] if a.dtype.kind == "c" else [a]
    return " ".join(",".join("nan" if x != x else float(x).hex() for x in t) for t in zip(*(p.ravel().tolist() for p in parts)))


def show(name, x, tag=""):
    print(name, tag or x)
    for y in getattr(sc, name)(x):
        print("  ", type(y).__name__, y.dtype, y.shape, hexes(y))


# every method and the places between them, next to zeros, far out, beyond SciPy's 103 and 2^20
real = [0.0, -0.0, 1e-300, 1.0, 5.49, 5.51, 9.0, 12.5, 102.15, 103.5, 107.9, 200.0, -1.0, -2.338107410459767, -7.0, -11.9, -13.0, -97139.42, -2e6]
show("airy", real, "real")
show("airye", real, "real")
plane = [1 + 2j, 1 - 2j, -4.0 + 0.5j, 6 + 3j, 2 + 8j, -9 + 1j, -9 - 0.01j, 20 - 30j, -40 + 3j, 1e3 + 2e3j, 82 - 231j, -200 + 200j,
         -6 + 1e-20j, 7 + 1e-200j, -2.338107410459767 + 1e-30j, complex(-3, 0.0), complex(-3, -0.0), complex(2, -0.0)]
show("airy", plane, "complex")
show("airye", plane, "complex")
show("itairy", [0.0, 1.0, -1.0, 9.105, -9.105, 15.0, -30.0, 30.0], "real")
for nt in (4, 3.0, True):
    show("ai_zeros", nt)
    show("bi_zeros", nt)
print([hexes(v[-1]) for f in (sc.ai_zeros, sc.bi_zeros) for v in f(1000)])

# types and shapes; float32 is rounded once from the double
grid = np.arange(24.0).reshape(4, 6) / 3 - 4
fixed = grid.copy()
fixed.flags.writeable = False
for name in ("airy", "airye", "itairy"):
    for tag, x in (("int", 2), ("0d", np.array(2.5)), ("float32", np.float32(-1.5)), ("bools", np.array([True, False])), ("ints", [[1, -2], [3, 4]]),
                   ("empty", np.empty((0, 3))), ("strided", grid[::2, ::-3]), ("transposed", grid[:2, :2].T), ("read-only", fixed[0]),
                   ("infinite", [float("inf"), float("nan"), -float("inf")])):
        show(name, x, tag)
show("airy", np.array([[1 + 1j, -2j]], np.complex64), "complex64")
show("airye", np.empty(0, complex), "empty complex")
show("airy", [complex(float("inf"), 0), complex(0, float("nan"))], "infinite complex")

for name, args in (("airy", ()), ("airy", ("x",)), ("itairy", (1j,)), ("itairy", (None,)), ("ai_zeros", (0,)), ("bi_zeros", (2.5,)), ("ai_zeros", ([3],)),
                   ("bi_zeros", (float("nan"),)), ("ai_zeros", (float("inf"),)), ("bi_zeros", ("3",)), ("ai_zeros", (2 + 0j,))):
    try:
        print(name, args, getattr(sc, name)(*args))
    except (TypeError, ValueError, OverflowError) as e:
        print(name, args, type(e).__name__, e)

# MATLAB: k, the scale, a complex result only where there is one, the limits at infinity
A = lambda *args: np.asarray(_matlab._B["airy"].f(1, *args))
for args in ((np.array([[0.5, -2.0]]),), (1.0, np.array([[0.5, -2.0]])), (2.0, np.array([[0.5], [-2.0]]), 0.0), (3.0, np.array([[2 + 1j, -1j]])),
             (0.0, np.array([[0.5, 2.0]]), 1.0), (1.0, np.array([[0.5, -2.0]]), 1.0), (2.0, np.array([[0.5, -2.0]]), 1.0),
             (0.0, np.array([[np.inf, -np.inf]])), (2.0, np.array([[np.inf, -np.inf]])), (0.0, np.array([[0.5]], np.float32))):
    y = A(*args)
    print("matlab", args[0] if len(args) > 1 else "", y.dtype, y.shape, hexes(y))

# a call that starts is never refused halfway: what the kernels say they need (`need`), under a bound just above it, at points that take
# up to 3000 bits too; the many others are NaN, which take room but no time
late = started = 0
zero = -2.338107410459767
for kernel, n, two in [(k, n, two) for k in range(4) for n, two in ((1, 1), (3, 0), (70000, 1), (200000, 0))]:
    x = np.full(n, np.nan)
    x[:1] = zero if two else -1e200
    m = min(n, 5000)
    z = x.astype(complex)
    z[:1] = complex(x[0], 1e-308)
    call, room = [(lambda: sc.airy(z if two else x), ("airy", (n, n * two), (0,))),
                  (lambda: A(2.0, z if two else x, 1.0), ("airy-one", (n, n * two), (2, 1))),
                  (lambda: sc.itairy(x), ("airy-integrals", (n,), ())),
                  (lambda: sc.ai_zeros(m), ("airy-zeros", (), (m, 0)))][kernel]
    for bound in range(2 ** 21, 2 ** 26, 2 ** 17):
        _skltree._test_bound(bound)
        try:
            _algos.room("airy", *room)
            started += 1
            break
        except MemoryError:
            pass
    try:
        call()
    except MemoryError:
        late += 1
    _skltree._test_bound(None)
print("started", started, "refused after the start", late)

# without the kernels' files (no connection) real numbers still have the port's values, to some 13 digits; the rest says why not
for name in [m for m in sys.modules if m.startswith("_packs")] + ["_packs", "_algos"]:
    sys.modules[name] = None
print(["%.10g" % v for v in sc.airy(1.5)], ["%.10g" % v for v in sc.airye(np.array([-3.0]))[2]])
for f, x in ((sc.airy, 1j), (sc.itairy, 1.0), (sc.ai_zeros, 2)):
    try:
        print(f(x))
    except ImportError:
        print("ImportError")
