# scipy.special's spherical harmonics (engine/algo-scattered-spherical-harmonics) against SciPy 1.18.1, whose output is the first part
# of scattered_spherical_harmonics.expected; then values that SciPy loses, against 40 digits computed with mpmath.
import numpy as np
from scipy.special import sph_harm_y, sph_harm_y_all, sph_legendre_p, sph_legendre_p_all

_print = print


def print(*what):  # (no blanks at the ends of lines)
    _print("\n".join(line.rstrip() for line in " ".join(map(str, what)).split("\n")))



def text(x):
    x = np.asarray(x)
    parts = [x.real, x.imag] if x.dtype.kind == "c" else [x]
    digits = 5 if x.dtype in (np.float32, np.complex64) else 8
    return f"{x.dtype}{x.shape} " + " ".join(f"{float(v) + 0.0:.{digits}f}".replace(f"-0.{'0' * digits}", f"0.{'0' * digits}") for p in parts for v in p.ravel())


def show(tag, f):
    try:
        r = f()
    except Exception as e:
        print(tag, type(e).__name__, e)
        return
    print(tag, " | ".join(map(text, r if isinstance(r, tuple) else (r,))))


angles = np.linspace(0.1, 3.0, 5)
frozen = angles.copy()
frozen.flags.writeable = False
show("few", lambda: sph_harm_y([0, 1, 2, 3, 9], [0, -1, 2, -3, 4], angles, 0.4))
show("many", lambda: sph_harm_y(np.arange(2500) % 60, 3, 1.1, 0.4).sum())
for d in (1, 2):
    show(f"derivatives {d}", lambda: sph_harm_y([[3], [60]], [2, -1, 0], 0.7, -1.2, diff_n=d))
    show(f"legendre {d}", lambda: sph_legendre_p([4, 4, 70], [1, -3, 2], 2.2, diff_n=d))
show("poles", lambda: sph_harm_y(5, [0, 1, 2, 3], [[0.0], [np.pi]], 0.3, diff_n=2))
zeros = [np.asarray(sph_legendre_p(1, 1, 0.0))[0], *sph_legendre_p_all(3, 1, 0.0)[0, 1:, 1], *sph_harm_y(2, 1, 0.0, [0.2, 2.0, 4.0], diff_n=1)[1].real.ravel()]
print("signs of zeros", "".join("+-"[int(np.signbit(v))] for v in zeros))
show("angles beyond the poles", lambda: sph_harm_y(6, [2, 3], [[-0.4], [4.0], [7.0]], 0.3, diff_n=1))
show("all", lambda: sph_harm_y_all(2, 3, 0.7, [0.2, 9.0], diff_n=1))
show("all of an order below 0", lambda: sph_legendre_p_all(3, -1, [[0.3], [1.0]], diff_n=2))
show("order above the degree, degree below 0", lambda: sph_harm_y([2, 60, -1, -1], [3, 61, 0, 1], 0.5, [0.1, 0.1, np.nan, np.inf], diff_n=1))
show("not a number", lambda: sph_harm_y([0, 60, 60], 0, [[np.nan], [np.inf], [1.0]], [0.1, 0.1, np.nan], diff_n=1))
show("single precision", lambda: sph_harm_y(3, 1, np.float32(0.5), np.float32(0.25)))
show("single precision, all", lambda: sph_legendre_p_all(2, 1, np.float32(0.5)))
show("read-only, reversed, every second", lambda: sph_legendre_p(60, 7, frozen[::-2]))
show("lists and integers", lambda: sph_harm_y([1, 60], np.int8(1), [1, 2], 3, diff_n=1))
show("empty", lambda: sph_harm_y(np.zeros((0, 3), int), 1, 0.5, [0.1, 0.2, 0.3], diff_n=2))
show("empty, all", lambda: sph_harm_y_all(2, 1, [], 0.5))
show("one row", lambda: sph_harm_y([[60]], [[1]], [[0.5]], [[0.2]]))
for tag, f in {
    "a degree that is no integer": lambda: sph_harm_y(2.0, 1, 0.5, 0.5),
    "a complex angle": lambda: sph_legendre_p(2, 1, 0.5j),
    "text": lambda: sph_harm_y(2, 1, "a", 0.5),
    "shapes": lambda: sph_harm_y([60, 2], 1, [0.1, 0.2, 0.3], 0.5),
    "shapes, derivatives": lambda: sph_legendre_p([1, 2], 1, [0.1, 0.2, 0.3], diff_n=1),
    "derivative 3": lambda: sph_harm_y(2, 1, 0.5, 0.5, diff_n=3),
    "derivative 3, all": lambda: sph_harm_y_all(2, 1, 0.5, 0.5, diff_n=3),
    "derivative -1": lambda: sph_legendre_p(2, 1, 0.5, diff_n=-1),
    "derivative '1'": lambda: sph_legendre_p(2, 1, 0.5, diff_n="1"),
    "all of a degree below 0": lambda: sph_legendre_p_all(-1, 1, 0.5),
    "all of a degree 2.0": lambda: sph_harm_y_all(2.0, 1, 0.5, 0.5),
}.items():
    show(tag, f)

print("--- values that SciPy loses")
for n, m, t, *want in (
    (700, 0, 1.0, -0.22621889982867351, -184.24623479055529, 111123.91729280281),
    (1500, 1490, 1.5, -0.72254373397115146, 108.23437800841727, 14613.217764319076),
    (2000, 900, 0.5, -0.54211823544879625, -385.49794520381389, 259808.29916981759),
    (3000, -2, 3.1, 0.10067648211228536, 4674.9750317280217, -793823.21488336282),
    (3000, 1800, 0.65, 0.66612527209364847, -384.10525108314442, -103808.462695256),
):
    got = [float(v) for v in np.ravel(sph_legendre_p(n, m, t, diff_n=2))]
    print(n, m, [abs(g - w) <= 2e-11 * n ** d + 1e-10 * abs(w) for d, (g, w) in enumerate(zip(got, want))], abs(complex(sph_harm_y(n, m, t, 0.0)) - want[0]) < 2e-11)
print("a long longitude", abs(complex(sph_harm_y(60, 59, 1.4, 12345678.9)) - complex(0.63235215346965788, 0.17452378419660559)) < 1e-13)
