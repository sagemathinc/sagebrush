# scipy.special's elementary functions that keep their digits next to a cancellation, over the kernel of
# engine/algo-zeta-misc-elementary.  zeta_misc_elementary.expected is the output of SciPy 1.18.1 for the first part (values
# to 12 digits, types, shapes, errors) and of mpmath, rounded to a double, for the second, where SciPy loses digits.
import _algos
import _skltree
import numpy as np
import scipy.special as sp

inf, nan = np.inf, np.nan


def show(tag, f):
    try:
        r = f()
    except (TypeError, ValueError) as e:
        print(tag, type(e).__name__, str(e).strip())
        return
    a = np.asarray(r)
    print(tag, type(r).__name__, a.dtype, a.shape, *("%.*g" % (6 if a.dtype == np.float32 else 12, x) for x in a.ravel().tolist()))


# ---- as SciPy
one = {"exprel": [-800, -1.5, -0.0, 1e-9, 2, 700, inf, nan], "cosm1": [-1.5, 0, 1e-9, 2, 4, inf], "round": [-2.5, -0.5, 0.5, 1.5, 1e300, -inf],
       "gammasgn": [-2.5, -1.5, -1, -0.0, 0.0, 3, -inf], "sindg": [-90, 0, 45, 180, 1.5, 725, inf], "cosdg": [-90, 0, 45, 180, 270, 1.5],
       "tandg": [-45, 0, 45, 90, 270, 180, 1.5], "cotdg": [-45, 0, 45, 90, 180, 200]}
for name, x in one.items():
    f = getattr(sp, name)
    show(name, lambda: f(x))
    show(name + " float", lambda: f(1.25))
    show(name + " float32", lambda: f(np.array([[1.25, 3]], "f")))
two = {"powm1": ([1.5, 2, 1, nan, 0, -2, 1 + 1e-9], [2, .5, nan, 0, 2, 3, 3]), "boxcox": ([1.5, 2, 0, 4, 1e-3], [0, .5, 1, -1, 2]),
       "boxcox1p": ([1e-6, 2, -1, 4], [0, .5, 1, -1]), "inv_boxcox": ([1.5, 2, -1, .25], [0, .5, 1, -1]),
       "inv_boxcox1p": ([1e-6, 2, -1, .25], [0, .5, 1, -1]), "huber": ([1, 1, -1, 0], [.5, -3, 1, 2]), "pseudo_huber": ([1, 1, -1, 0], [.5, -3, 1, 2]),
       "owens_t": ([0, 1, -2, .5, 1], [1, .5, 3, -2, inf]), "xlogy": ([0, 2, 0, -1], [0, 3, nan, 0]), "xlog1py": ([0, 2, 0, 1], [-1, 1e-9, nan, -1])}
for name, (x, y) in two.items():
    f = getattr(sp, name)
    show(name, lambda: f(x, y))
    show(name + " float", lambda: f(1.25, 2))
    show(name + " float32", lambda: f(np.float32(1.25), 2))
    show(name + " column", lambda: f(np.array([[1.], [2]]), np.array([.5, 1, 2])))
show("radian", lambda: sp.radian([90, 0, -1], [0, 30, 0], 6.5))
show("radian int8", lambda: sp.radian(np.int8(1), 2, 3))
show("diric", lambda: sp.diric([0, 1, 2 * np.pi, 5.5], [[3], [4], [0], [2.5]]))
show("diric scalar", lambda: sp.diric(1, 7))
show("diric float32", lambda: sp.diric(np.float32(1), np.int8(3)))
show("softplus", lambda: sp.softplus([-800, -1.5, 0, 2, 800.]))
show("sinc", lambda: sp.sinc([0, .5, 1.5]))
x = np.arange(12.) * 40
x.flags.writeable = False
for tag, a in (("read-only", x), ("every third", x[::3]), ("backwards", x[::-1]), ("transposed", x.reshape(3, 4).T), ("empty", x[:0]),
               ("no rows", np.zeros((0, 3))), ("0-d", np.array(30.5)), ("one", np.ones((1, 1))), ("int", np.arange(3)), ("bool", [True, False])):
    show("cosdg " + tag, lambda: sp.cosdg(a))
for f in (lambda: sp.exprel(), lambda: sp.exprel("a"), lambda: sp.exprel(1j), lambda: sp.exprel(None), lambda: sp.powm1(1),
          lambda: sp.boxcox(np.ones((3, 2)), np.ones((2, 1))), lambda: sp.diric([1, 2], [1, 2, 3]), lambda: sp.radian(1, 2), lambda: sp.diric(1j, 3)):
    show("error", f)

# ---- where SciPy loses digits or has another value: every value within 4 units in the last place
ROWS = [
    ("exprel", (716.0,)), ("cosm1", (6.283185307179586,)), ("cosm1", (1e22,)), ("sindg", (30.0,)), ("sindg", (1e15,)), ("cosdg", (1e15,)),
    ("tandg", (90.00000000000001,)), ("tandg", (270.02,)), ("cotdg", (1.0002046611767357e-14,)), ("powm1", (1e-20, -45.0)),
    ("boxcox", (1e200, 1.5403)), ("boxcox", (0.0, 1e-300)), ("boxcox1p", (1e200, 1.5403)), ("inv_boxcox", (-0.0009999999999999, 1000.0)),
    ("inv_boxcox1p", (1.0, 1e-300)), ("pseudo_huber", (inf, 2.0)), ("pseudo_huber", (1.0, 1e300)), ("owens_t", (6.0, 1e-15)),
    ("owens_t", (30.0, 1e-10)), ("diric", (6.283185307179587, 4.0)), ("diric", (1e22, 5.0)), ("radian", (1.0, -60.0, 1e-20)),
]
for name, args in ROWS:
    print(name, args, "%.14g" % getattr(sp, name)(*args))

# ---- what a call is said to need is enough: none that is let in is refused afterwards
rng = np.random.default_rng(0)
asked = let_in = late = 0
_skltree._test_bound(6 * 2 ** 20)
try:
    for number, count in ((0, 1), (8, 2), (15, 2), (19, 3)):
        for n in [1, 4096, *rng.integers(2, 300000, 12).tolist()]:
            arrays = [np.full(n if k == 0 or rng.random() < .5 else 1, 1.5) for k in range(count)]
            asked += 1
            try:
                _algos.room("zeta", "misc_elementary", [a.size for a in arrays], (number, n))
            except MemoryError:
                continue
            let_in += 1
            try:
                _algos.call("zeta", "misc_elementary", arrays, (number, n))
            except MemoryError:
                late += 1
finally:
    _skltree._test_bound(None)
print("need: asked", asked, "some let in", let_in > 10, "some not", let_in < asked, "refused after the start", late)

# ---- large arrays of xlogy and xlog1py go to the kernel: the values of the loop that small ones take
x = np.tile([0., 0, 2, -1.5, 1e300, 3, 0], 60000).reshape(4, -1)
y = np.tile([0, nan, 1e-9, .7, 1e300, 0, inf], 60000).reshape(4, -1)
for f in (sp.xlogy, sp.xlog1py):
    large, small = f(x, y), f(x[0, :7], y[0, :7])
    print(f.__name__, large.shape, large.dtype, np.allclose(large.ravel(), np.tile(small, 60000), rtol=1e-15, atol=0, equal_nan=True))
