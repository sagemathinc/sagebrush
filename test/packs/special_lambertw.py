# Lambert W: scipy.special.lambertw, and in Sage mode lambert_w at any precision (engine/algo-special-lambertw).
# special_lambertw.expected is what this program prints under CPython with SciPy 1.18.1 and mpmath 1.3.0 or later:
# there mpmath gives the rows where SciPy's own value has a part without a right digit, or none.
import warnings
import numpy as np
from scipy.special import lambertw

try:
    import _algos
    mp = None
except ImportError:
    from mpmath import mp

warnings.simplefilter("ignore")
nan, inf = np.nan, np.inf


def text(w, digits=12):
    return " ".join("%.*g" % (digits, x + 0.0) for x in (w.real, w.imag))


# as SciPy: values, types, shapes, messages
for z in (0, 1, -1, 2.5, -0.25, True, np.float32(0.5), np.complex64(1 + 1j), 1j, -2 - 0.5j, complex(-2, -0.0), 5, 1.7e308, 1e-300j,
          nan, complex(1, nan), inf, -inf, complex(inf, 1), complex(1, inf), complex(1.5e308, 1.5e308)):
    print(repr(z), "|", " | ".join(text(lambertw(z, k)) for k in (0, 1, -1, 2, -7)))
read_only = np.arange(3.0)
read_only.flags.writeable = False
for z, k in (([], 0), (np.zeros((0, 3)), 0), ([1, 2], [[0], [1]]), (np.arange(6).reshape(2, 3).T, 0), (np.arange(10.0)[::3], 1), (read_only, 0),
             (np.arange(4, dtype="F"), 0), (-0.1, [0, 1, -1, 0.5, -1.9]), (1 + 1j, -2 ** 63), (np.array(2.0), 0)):
    w = lambertw(z, k)
    print(type(w).__name__, w.dtype, w.shape, [text(x) for x in np.ravel(w).tolist()])
print(lambertw(np.complex64(1), 0, np.float32(1e-8)).dtype)
for args in ((), (1, 0, 1e-8, 4), ("1",), (None,), (1, None), (1, nan), (1, 1j), (1, 2 ** 63), (1, 0, 1j), ([1, 2], [0, 1, 2])):
    try:
        print(lambertw(*args))
    except Exception as e:
        print(type(e).__name__, str(e).strip())


# W_k(z) to 12 digits in each part
def rows(points):
    if mp is None:
        ws = lambertw([z for z, _ in points], [k for _, k in points]).tolist()
    else:
        mp.dps = 700
        # (the side below a cut, -0.0, by the symmetry: mpmath's zeros have no sign)
        ws = [complex(mp.lambertw(mp.mpc(z), -k)).conjugate() if z.imag == 0 and np.signbit(z.imag) else
              complex(mp.lambertw(mp.mpc(z), k)) for z, k in points]
    for (z, k), w in zip(points, ws):
        print(z, k, text(w))


print("W_0 near -1.31 + 0.28i (another branch, once)")
rows([(-1.3155152884853942 + 0.2971344802762115j, 0), (-1.31 + 0.28j, 0), (-1.3 - 0.3j, 0), (-1.323 + 0.278j, 0)])
print("next to -1/e")
rows([(-0.36787944117144233 + 0j, 0), (-0.36787944117144233 + 1e-17j, -1), (-0.3678794411714423 + 1e-300j, 0), (-0.3678794 - 1e-9j, 1)])
print("a real part that cancels")
rows([(-10.385791798915626 + 10.738572014869991j, -3), (12.238468529899373 + 13.345322388721124j, 3), (-1.7651414480167096 + 0.4890665690587248j, -1),
      (-1e-8 + 1e-4j, 0)])
print("a small imaginary part")
rows([(-1.1386483304663164e-167 + 1e-300j, -1), (-5.370059137471096e-15 - 8.225636360097387e-97j, 1), (1.812516679244039e283 - 7.89145822458523e-17j, 0),
      (3.0 + 1e-200j, 0), (-0.2 + 1e-20j, 0)])
print("the smallest numbers, far branches")
rows([(5e-324 + 0j, 1), (-5e-324 + 0j, -1), (1.764489372136783 - 2.69844657860023j, -204567753773872544), (1 + 1j, 2 ** 62), (2 - 1j, 10 ** 15), (complex(-2, -0.0), 2 ** 50),
      (-2 + 0j, -2 ** 50)])


# more than 53 bits: the first digits of each part
def parts(z, digits):
    out = []
    for x in (z.real, z.imag) if mp else (z.real(), z.imag()) if hasattr(z, "imag") else (z,):
        if x == 0:
            continue
        if mp:
            x = mp.nstr(x, digits + 20, min_fixed=-mp.inf, max_fixed=mp.inf)
        out.append(str(x)[:digits])
    return " ".join(out)


if mp:
    mp.dps = 400
    W, e, pi, i = (lambda k, z: mp.lambertw(z, k)), mp.e, mp.pi, mp.mpc(0, 1)
    number, q = (lambda x, digits: parts(x, digits)), mp.mpf
else:
    from sage_all import SR, exp, lambert_w, pi
    from _sage_real import N
    i, W, q, e = SR(-1) ** (SR(1) / 2), lambert_w, SR, exp(SR(1))
    number = lambda x, digits: parts(N(x, prec=int(3.33 * digits) + 40), digits)
print("Sage mode")
for digits in (25, 60, 300):
    print(number(W(0, q(1)), digits))
print(number(W(-1, q(-1) / 10), 60))
print(number(W(3, q(2) + i / 3), 60))
print(number(W(0, q(-2)), 60))
print(number(W(1, q(-2)), 60))
print(number(W(0, -1 / e + q(10) ** -60), 60))
print(number(W(-1, -1 / e + q(10) ** -60), 60))
print(number(2 * W(0, e ** pi) + pi, 60))

# what a call was said to need is enough: under a bound just above it none is refused once it has started
late = 0
if mp is None:
    import _skltree
    from _packs.special_lambertw import ball, doubles
    one, small, wide = (1, 0, None), (-94176, -18, None), (3 ** 200, -310, -290)
    long = ((1 << 4_000_000) - 12345, -4_000_000, None)
    shapes = [lambda: doubles([(1 + 1j, 0)]), lambda: doubles([(-0.36787944117144233 + 0j, 0), (1e300 + 1e-300j, 2)] * 100)]
    shapes += [lambda k=k, x=x, y=y, p=p: ball(k, x, y, p) for k, x, y, p in (
        (0, one, (0, 0, None), 53), (5, one, one, 1000), (-1, small, (0, 0, None), 4000), (2, wide, one, 300), (0, wide, one, 9000),
        (1, small, one, 12000), (-3, one, small, 18000), (0, (1, -2 ** 30, None), one, 2000), (2, long, one, 53))]
    for call in shapes:
        bound = 1 << 21
        while True:
            _skltree._test_bound(bound)
            before = _algos._state()
            try:
                call()
                break
            except MemoryError:
                if _algos._state() != before:
                    late += 1
                    break
                bound += bound // 8
            finally:
                _skltree._test_bound(None)
print("refused after the start:", late)
