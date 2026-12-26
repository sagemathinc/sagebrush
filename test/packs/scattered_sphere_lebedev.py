# scipy.integrate.lebedev_rule, over the kernel of engine/algo-scattered-sphere-lebedev.  In
# scattered_sphere_lebedev.expected the first part is SciPy 1.18.1's own output, the digests of the second are those of the
# crate's tests/pins.txt (an independent calculation with 384 bits or more), and the rest is what is promised.
import struct
import sys
import numpy as np
from scipy.integrate import lebedev_rule

DEGREES = [*range(3, 32, 2), *range(35, 132, 6)]
MASK = 2 ** 64 - 1


def said(f, *args):
    try:
        return f(*args)
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)


# the points in SciPy's order: a sum in which each place has its own weight; and the weights'
for n in DEGREES:
    x, w = lebedev_rule(n)
    place = np.arange(1.0, w.size + 1)
    print(n, x.shape, w.shape, x.dtype, w.dtype, x.flags.c_contiguous, x.flags.writeable, w.flags.writeable, int((w < 0).sum()),
          *("%.6f" % (abs(v) + 1e-9) for v in (*(x @ place), w @ place)), "%.10f" % (w @ np.exp(x[0])))
for n in (5.0, np.int8(5), np.float32(5), 5 + 0j):
    print(type(n).__name__, lebedev_rule(n)[0].shape)
for n in (0, -3, 4, 33, 133, 3.5, "3", None, True, float("nan"), 10 ** 400, [3], np.array(3)):
    print(str(said(lebedev_rule, n))[:200])
if "Sagebrush" not in sys.version:
    raise SystemExit

import _algos, _skltree


def digest(*columns):
    h = 0
    data = np.stack(columns, 1).tobytes()
    for v in struct.unpack("<%dQ" % (len(data) // 8), data):
        h = ((h << 5 | h >> 59) & MASK ^ v) * 0x9E3779B97F4A7C15 & MASK
    return "%016x" % h


# every bit
for n in (3, 27, 35):
    x, w = lebedev_rule(n)
    print("lebedev", n, digest(*x, w))

# a call that is let start has the memory it needs: these all start, and none is refused later
_skltree._test_bound(64 << 20)
refused = 0
for n in (3, 131):
    _algos.room("scattered", "sphere-lebedev", (), (n,))
    try:
        _algos.call("scattered", "sphere-lebedev", (), (n,))
    except MemoryError:
        refused += 1
_skltree._test_bound(None)
print("refused after the start:", refused)

# without the kernels' files
del sys.modules["_packs.scattered_sphere_lebedev"]
sys.modules["_packs"] = None
print(said(lebedev_rule, 3).split(":")[0])
