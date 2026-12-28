# scipy.special's Kelvin and Struve functions, their integrals and zeros (engine/algo-cylinder-kelvin-struve).  The rows are
# SciPy 1.18.1's own output, but for those marked "right": there SciPy has no value or a wrong one, and the numbers are
# mpmath's (its series in 60 digits and more) or limits of the functions.
import warnings

import numpy as np
from scipy import special as sc

_print = print


def print(*what):  # (no blanks at the ends of lines)
    _print("\n".join(line.rstrip() for line in " ".join(map(str, what)).split("\n")))


warnings.simplefilter("ignore")
inf, nan = float("inf"), float("nan")
EIGHT = ("ber", "bei", "ker", "kei", "berp", "beip", "kerp", "keip")


def show(tag, f):
    try:
        r = f()
    except Exception as e:
        print(tag, type(e).__name__, e)
        return
    for a in r if type(r) is tuple else (r,):
        # (nine digits, or three: what SciPy's have at these points, its float32 loops losing more)
        b = np.asarray(a)
        form = "%.2e%+.2ej" if b.dtype.char in "fF" else "%.8e%+.8ej"
        values = [complex(form % (z.real, z.imag)) for z in b.astype(complex).ravel().tolist()]
        print(tag, type(a).__name__, b.dtype, b.shape, [z if b.dtype.kind == "c" else z.real for z in values][:6])


# right: (function, arguments, the double next to the value)
TABLE = [
    ('ber', (0.5,), 0.9990234639908383),
    ('ber', (7.75,), 12.325803150119853),
    ('ber', (16.25,), 937.6939501318149),
    ('ber', (60.0,), -5.087796085784348e+16),
    ('bei', (0.5,), 0.062493218382199456),
    ('bei', (7.75,), -32.504317085602025),
    ('bei', (16.25,), -9684.300625680418),
    ('bei', (60.0,), -1.2764727074061378e+17),
    ('ker', (0.5,), 0.8559058721186342),
    ('ker', (7.75,), 0.0016938144948522647),
    ('ker', (16.25,), 2.4422292749472892e-06),
    ('ker', (60.0,), 2.395904083541495e-20),
    ('kei', (0.5,), -0.6715816950943676),
    ('kei', (7.75,), 0.0007581761856359569),
    ('kei', (16.25,), 2.00909752362705e-06),
    ('kei', (60.0,), 5.571085783517705e-20),
    ('berp', (0.5,), -0.007812076147507734),
    ('berp', (7.75,), 30.945738678932184),
    ('berp', (16.25,), 7485.26299492792),
    ('berp', (60.0,), 5.4712540479131336e+16),
    ('beip', (0.5,), 0.24991862111621022),
    ('beip', (7.75,), -12.103836916610552),
    ('beip', (16.25,), -5883.24486018599),
    ('beip', (60.0,), -1.2517082116896482e+17),
    ('kerp', (0.5,), -1.8197997533173527),
    ('kerp', (7.75,), -0.0007674877878482065),
    ('kerp', (16.25,), -3.799846101779097e-07),
    ('kerp', (60.0,), 2.2254190632242148e-20),
    ('keip', (0.5,), 0.33320379160332986),
    ('keip', (7.75,), -0.0017837376150806508),
    ('keip', (16.25,), -3.20946368492014e-06),
    ('keip', (60.0,), -5.67985901295443e-20),
    ('itstruve0', (0.5,), 0.07847956904452134),
    ('itstruve0', (20.0,), 2.5484516922939573),
    ('itstruve0', (35.0,), 3.198505925672124),
    ('itstruve0', (50.0,), 3.2445223259916065),
    ('it2struve0', (0.5,), 1.2554161347806936),
    ('it2struve0', (20.0,), 0.04030795889403845),
    ('it2struve0', (35.0,), 0.014627025806756282),
    ('it2struve0', (50.0,), 0.013786605498805372),
    ('itmodstruve0', (0.5,), 0.08069011075541349),
    ('itmodstruve0', (20.0,), 44758596.19878038),
    ('itmodstruve0', (35.0,), 108955565324341.81),
    ('itmodstruve0', (50.0,), 2.9629659299472146e+20),
    ('it2struve0', (-3.0,), 2.964973409289252),
    ('itmodstruve0', (713.5,), 1.1058775375165158e+308),
    ('struve', (0, 1.0), 0.5686566270482879),
    ('struve', (1, -9.5), 0.8466485464256736),
    ('struve', (2, -9.5), -1.9566637720129758),
    ('struve', (0.5, 20.0), 0.10560550683021526),
    ('struve', (-2.5, 3.25), 0.44042836775198657),
    ('struve', (0, 35.0), 0.06397238222066919),
    ('struve', (0, 120.0), -0.006799568824645994),
    ('struve', (30.25, 40.0), 590809.709810012),
    ('struve', (-150.25, 200.0), -0.06883720809564065),
    ('struve', (200, 10.0), 2.8945321841429328e-236),
    ('struve', (-1, 26.0), 0.1548588990186463),
    ('modstruve', (0, 1.0), 0.7102431859378909),
    ('modstruve', (1, -9.5), 1657.8238069736408),
    ('modstruve', (2, -9.5), -1402.3816280567573),
    ('modstruve', (0.5, 20.0), 43279746.094016515),
    ('modstruve', (-2.5, 3.25), 2.041068487297385),
    ('modstruve', (0, 35.0), 107338818494514.05),
    ('modstruve', (0, 120.0), 4.754573471017091e+50),
    ('modstruve', (30.25, 40.0), 228816667966.1455),
    ('modstruve', (-150.25, 200.0), 5.568079133687253e+61),
    ('modstruve', (200, 10.0), 3.4152058563108225e-236),
    ('modstruve', (-1, 26.0), 15090072642.34259),
]
off = [(f, a, float(getattr(sc, f)(*a)), y) for f, a, y in TABLE if abs(float(getattr(sc, f)(*a)) - y) > abs(np.spacing(y))]
print("right:", len(TABLE), "values, more than an ulp off:", off)

# right: the limits at infinity and at 0, and orders beyond 2**30 there
print("right:", [float(sc.struve(v, inf)) for v in (0, 1, 2, -3, 1e10)], float(sc.struve(1, -inf)), [float(sc.modstruve(v, -inf)) for v in (0, 1)])
print("right:", [float(sc.struve(v, 0)) for v in (-1.2, -1.5, -2, -2.5, -3, 1e300)], [float(getattr(sc, f)(inf)) for f in EIGHT])
print("right:", [float(getattr(sc, f)(x)) for f in ("itstruve0", "it2struve0", "itmodstruve0") for x in (inf, -inf)])
# right: what the kernel has no value for is said, never given as nan
for f in (lambda: sc.ber(1e13), lambda: sc.kelvin([1.0, 1e13]), lambda: sc.struve([[1.0], [2e9]], [1.0, 2.0])):
    show("right:", f)
print("right:", sc.ber_zeros(3000)[[0, 1500, -1]].round(6).tolist())

# types and shapes
for a in (1, 1.5, True, np.float32(1.5), np.int8(3), [], np.zeros((0, 3), "f"), np.array([[1.5]]), np.arange(6, dtype="i2").reshape(2, 3), np.linspace(-2, 2, 12)[::-3]):
    for f in ("bei", "itstruve0", "kelvin"):
        show(f"{f} {a!r:.40}".replace("\n", ""), lambda: getattr(sc, f)(a))
fixed = np.linspace(0.5, 9, 4)
fixed.flags.writeable = False
for v, x in ((1, fixed), (fixed[:, None], fixed[::-2]), (np.float32(1), np.float32(2)), (np.float32(1), 2), (np.arange(3), np.float32(2)), (np.array([1]), 2.0), ([], 1.0),
             (0.5, -1.0), (nan, [0.0, 1.0]), (inf, [0.0, 1.0, 3.0]), (0, [-0.0, nan]), ([1, 2], [1, 2, 3]), (1, 2j), ("a", 1)):
    for f in ("struve", "modstruve"):
        show(f, lambda: getattr(sc, f)(v, x))
for a in ((1,), (1, 2, 3, 4), (None, 1.0)):
    show("struve", lambda: sc.struve(*a))
show("kerp", lambda: sc.kerp([-1.0, 0.0, 2.0]))

# zeros
for f in EIGHT:
    show(f + "_zeros", lambda: getattr(sc, f + "_zeros")(6))
show("kelvin_zeros", lambda: sc.kelvin_zeros(2.0))
for nt in (0, -1, 2.5, nan, inf, "3", 1j, [3], np.array(3), None):
    show(f"zeros {nt!r}", lambda: sc.kei_zeros(nt))

# right: `need` in engine/algos-cylinder/src/kelvin_struve.rs is enough: a call that is let in at the smallest bound ends
try:
    import _algos
    import _skltree
except ImportError:
    pass
else:
    ball = np.full(300, 30.5)  # (sums in balls)
    refused = 0
    for kernel, arrays, numbers in (
        [("kelvin-struve", (np.zeros(n),), (0,)) for n in (1, 9000, 150001)]
        + [("kelvin-struve", (np.ones(1), np.zeros(70000)), (11,)), ("kelvin-struve", (ball,), (8,)), ("kelvin-struve", (ball, ball), (11,)), ("kelvin-struve", (ball - 330.25, ball), (12,))]
        + [("kelvin", (np.zeros(n),), ()) for n in (1, 5000, 60001)]
        + [("kelvin-zeros", (), (8, 200)), ("kelvin-zeros", (), (0, 700))]
    ):
        lengths = [a.size for a in arrays]

        def fits(pages):
            _skltree._test_bound(pages * 65536)
            try:
                _algos.room("cylinder", kernel, lengths, numbers)
                return True
            except MemoryError:
                return False
        low, high = 0, 4096
        while high - low > 1:
            middle = (low + high) // 2
            low, high = (low, middle) if fits(middle) else (middle, high)
        for pages in (high, high + 1, high + 5):
            if fits(pages):
                try:
                    _algos.call("cylinder", kernel, arrays, numbers)
                except MemoryError:
                    refused += 1
    _skltree._test_bound(None)
    print("right: refused after the start:", refused)
