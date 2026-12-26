# scipy.special's derivatives and zeros of Bessel functions, spherical and Riccati-Bessel functions (engine/algo-bessel-bessel-deriv-zeros).
# The first part prints what SciPy 1.18.1 prints; the second, from "ours" on, what is right where SciPy isn't (the numbers beside it are
# mpmath's), what is refused, and the memory a call says it needs.
import warnings
import numpy as np
import scipy.special as sc

_print = print


def print(*what):  # (no blanks at the ends of lines)
    _print("\n".join(line.rstrip() for line in " ".join(map(str, what)).split("\n")))


warnings.simplefilter("ignore")
inf, nan = float("inf"), float("nan")


def text(v):
    if isinstance(v, tuple):
        return " | ".join(map(text, v))
    v = np.asarray(v)
    digits = "%.5g" if v.dtype in (np.float32, np.complex64) else "%.10g"
    one = lambda x: digits % x if v.dtype.kind != "c" else digits % x.real + "," + digits % x.imag
    return "%s%s %s" % (v.dtype, v.shape, " ".join(one(x) for x in v.reshape(-1).tolist()))


def show(name, *args):
    try:
        r = getattr(sc, name)(*args)
        kind = "" if isinstance(r, (tuple, np.ndarray)) else type(r).__name__ + " "
        print(name, kind + text(r))
    except Exception as e:
        # (UFuncTypeError is a TypeError)
        print(name, "TypeError" if isinstance(e, TypeError) else type(e).__name__, e)


derivatives = ("jvp", "yvp", "ivp", "kvp", "h1vp", "h2vp")
spherical = ("spherical_jn", "spherical_yn", "spherical_in", "spherical_kn")
x = np.array([[0.3, 2.0, 7.5], [11.0, 40.0, 0.01]])
for f in derivatives:
    show(f, 1, 2)
    # (at x = 0.01 and 0.3 SciPy's real part of a Hankel function is far off)
    show(f, [0, 1.5, 7], x if f[0] != "h" else x + 3, 2)
    show(f, np.array([[-1], [2.25]]), x[:, ::2] if f[0] != "h" else x[:, ::2] + 3, 5)
    show(f, np.float32(1.5), np.array([1, 2], dtype="f"), 0)
    show(f, np.int8(1), np.array([1, 2], dtype="f"))
    show(f, 1, np.float32(2))
    show(f, 1, np.array([True]), 0)
    show(f, 1, [])
    show(f, 1, 2.0, -1)
    show(f, 1, 2.0, 1.5)
    show(f, "a", 2.0)
    show(f, 1, "a")
    show(f, 1j, 2)
    show(f, [1, 2], [1, 2, 3])
    show(f, 1, [inf, -inf, nan])
for f in ("jvp", "ivp", "h1vp", "h2vp"):
    show(f, 3, [-2.0, -9.0])
for f in spherical:
    for d in (False, True):
        show(f, 2, 2, d)
        show(f, [0, 3, 12], x, d)
        show(f, [[0], [1], [4]], [-1.5, 0.0, inf][:3 if f[10] in "jy" and not (d and f[10] == "y") else 1], d)
        show(f, [-1, nan, 1.7], 2.0, d)
    show(f, 1, [])
    show(f, 1, None)
    show(f, "a", 2.0)
    show(f, [0, 1], [1.0, 2.0, 3.0])
show("spherical_kn", 1, np.float32(2))
show("spherical_yn", [1, 2], [0.0, -0.0], True)
print([str(v) for v in sc.spherical_jn([0, 1, 1], [0.0, -inf, inf], True)], [str(v) for v in sc.spherical_jn([-1, nan], 0.0, True)])
for f in ("jn_zeros", "jnp_zeros", "yn_zeros", "ynp_zeros"):
    for n in (0, 1, -4, 30.0):
        show(f, n, 4)
    for bad in ((1.5, 2), ([1], 2), (1, 0), (inf, 1), (nan, 1), ("a", 1), (1, 2.5)):
        show(f, *bad)
show("jnyn_zeros", 2, 3)
show("jnyn_zeros", 2, 0)
for f in ("riccati_jn", "riccati_yn"):
    show(f, 4, 1.5)
    show(f, 0, 3)
    for bad in ((-1, 1.0), (1.5, 1.0), ([1], 1.0), (1, [1.0]), ("a", 1.0), (1, "a"), (inf, 1.0), (1, 1j)):
        show(f, *bad)
show("riccati_jn", 3, -2.5)

print("ours")

# the memory a call says it needs is enough: each shape under the least bound that lets it start (first here, and from the smallest up:
# what a larger one leaves free would hide a need that is too small)
import sys
import _algos, _skltree
KB, after = 1024, 0
for kernel, lengths, numbers in [
        ("spherical", (1,) * 2, (0, 1)), ("derivative", (4,) * 2, (3, 1000)), ("zeros", (), (0, 0, 20000)), ("derivative", (40000,) * 2, (2, 1)),
        ("zeros", (), (1, 2, 60000)), ("derivative", (90000,) * 2, (0, 0)), ("hankel", (80000,) * 2, (1, 0)), ("spherical", (120000,) * 2, (3, 0)),
        ("riccati", (), (1, 90000, 1.5)), ("riccati", (), (1, 200000, 2.5))]:
    kernel, least, most = "bessel-deriv-zeros-" + kernel, 0, 128 * KB
    while most - least > 32:
        middle = (least + most) // 2
        _skltree._test_bound(middle * KB)
        try:
            _algos.room("bessel", kernel, lengths, numbers)
            most = middle
        except MemoryError:
            least = middle
    assert most < 128 * KB
    _skltree._test_bound(most * KB)
    try:
        _algos.call("bessel", kernel, tuple(np.full(n, 0.5 * i) for i, n in enumerate(lengths)), numbers)
    except MemoryError:
        after += 1
_skltree._test_bound(None)
print("refused after the start:", after)


def near(what, got, true, tol=1e-14):
    got, true = np.asarray(got, dtype=float), np.asarray(true, dtype=float)
    print(what, bool(np.all((got == true) | (abs(got - true) <= tol * abs(true)))))


# (orders next to an integer; J far below Y; a value below SciPy's last one; y at the edge of the doubles)
near("order 1e-17", sc.jvp(1e-17, 1e-10), 9.995e-8, 1e-3)
near("real part", sc.h1vp(17, 0.7, 0).real, 4.9560090870406930794e-23)
near("small k", sc.kvp(0, 705.0, 0), 3.13529702371287923e-308)
near("i_1'(1e-200)", sc.spherical_in(1, 1e-200, True), 1 / 3)
near("j_1'(1e-205)", sc.spherical_jn(1, 1e-205, True), 1 / 3)
near("j_500'(100)", sc.spherical_jn(500, 100.0, True), 3.24041374411099542e-288)
near("y_2(3.96)", sc.spherical_yn(2, 3.96), 0.000107579623143903341)
near("single argument", sc.spherical_jn(1, np.float32(2)), 0.435397774979991617)
near("y_n for x < 0", sc.riccati_yn(1, -1.0), [[-0.540302305868139717, 1.38177329067603622], [-0.841470984807896507, 0.841470984807896507]])
near("limits", np.concatenate([sc.jvp(0.5, 0.0, 3).reshape(1), sc.yvp(1, [0.0]), sc.spherical_kn(1, [-0.0], True)]), [inf, inf, -inf])
near("order 1e7", sc.jn_zeros(10 ** 7, 1), 10000399.8155387244, 1e-15)
near("a list beyond 2**20", sc.riccati_yn(2 ** 21, 1.0)[0][[0, -1]], [-0.540302305868139717, -inf])


def refused(what, f):
    try:
        print(what, f())
    except NotImplementedError as e:
        print(what, e)
    except MemoryError as e:
        print(what, "MemoryError", str(e).split("\n")[1].split(" needs")[0])


refused("no digit:", lambda: sc.jvp(200, 190.0, 300))
refused("no digit:", lambda: sc.h1vp(200, 190.0, 300))
print("next to a zero:", abs(sc.jvp(0, 2.404825557695773, 0)) < 1e-15, abs(sc.jvp(1, 1.841183781340659)) < 1e-15)
refused("order:", lambda: sc.jvp([0, 2.0 ** 41], 1.0))
refused("k:", lambda: sc.kvp(1, 1.0, 1001))
refused("degree:", lambda: sc.spherical_in(2 ** 40, 1.0))
refused("complex:", lambda: sc.jvp(1, 2j))
refused("complex:", lambda: sc.spherical_kn(1, 2j))
refused("count:", lambda: sc.jn_zeros(1, 10 ** 9))

# any layout, and the arguments stay as they were
z = np.arange(1.0, 25.0).reshape(4, 6)
part = z[::2, ::-3]
frozen = part.copy()
frozen.flags.writeable = False
want = [[float(sc.jvp(1.5, float(v), 3)) for v in row] for row in part]
print("layouts", all(sc.jvp(1.5, a, 3).tolist() == want for a in (part, frozen, part.tolist(), np.asfortranarray(part))), z.sum())

# where the kernels' files can't be had, what was there before them still answers
kept = sys.modules["_packs"]
sys.modules["_packs"] = None
print("without the kernel", np.allclose(sc.jn_zeros(1, 2), [3.8317059702075125, 7.015586669815619], rtol=1e-14, atol=0),
      np.allclose(sc.spherical_jn(1, 2.0), 0.43539777497999166, rtol=1e-14, atol=0))
try:
    sc.jvp(1, 2.0)
except ImportError:
    print("ImportError")
sys.modules["_packs"] = kept
