# scipy.signal's peak finding: find_peaks, peak_prominences, peak_widths.
# Every value printed (to the last bit: tolist()), the properties' keys in
# their order and dtypes, the warnings and the errors must be SciPy's.
import sys
import warnings
from array import array
from decimal import Decimal
from fractions import Fraction
import numpy as np
import scipy.signal
from scipy.signal import find_peaks, peak_prominences, peak_widths


def fmt(v):
    if isinstance(v, np.ndarray):
        return "%s:%s" % (v.dtype, v.tolist())
    if isinstance(v, dict):
        return "{" + ", ".join("%s=%s" % (k, fmt(a)) for k, a in v.items()) + "}"
    if isinstance(v, tuple):
        return "(" + ", ".join(fmt(a) for a in v) + ")"
    return repr(v)


def show(name, f):
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter("always")
        try:
            out = fmt(f())
        except Exception as e:
            out = "!! %s: %s" % (type(e).__name__, e)
    print(name, out)
    for w in ws:
        print("  warning", w.category.__module__, w.category.__name__, w.category.__mro__[1].__name__, w.message)


# The issue's repro (#4795)
x = np.sin(np.linspace(0, 20, 400))
peaks, props = find_peaks(x, height=0.5)
print(peaks, props['peak_heights'][:3])
show("issue", lambda: find_peaks(x, height=0.5))
print("module", scipy.signal.find_peaks is find_peaks, scipy.signal.__name__, [n in scipy.signal.__all__ for n in ("find_peaks", "peak_prominences", "peak_widths")])

# A signal with exactly representable samples: a slow wave, a fast one and
# pseudo-random noise from integer arithmetic
t = np.arange(300)
noise = ((t * 7919) % 1009) / 1009.0 - 0.5
s = np.round(4 * ((t % 50) / 50.0) * (1 - (t % 50) / 50.0) * 8, 3) + ((t % 7) - 3) / 4.0 + noise
show("plain", lambda: find_peaks(s))

# Each keyword: a minimum, a (min, max) pair, either side None, arrays as long as x
show("height", lambda: find_peaks(s, height=5))
show("height-pair", lambda: find_peaks(s, height=(3, 6)))
show("height-max", lambda: find_peaks(s, height=(None, 1)))
show("height-none-none", lambda: find_peaks(s, height=(None, None)))
show("height-array", lambda: find_peaks(s, height=np.linspace(0, 8, s.size)))
show("height-arrays", lambda: find_peaks(s, height=(np.full(s.size, 2.0), np.linspace(9, 3, s.size))))
show("height-list", lambda: find_peaks(s, height=[2, 4]))
show("threshold", lambda: find_peaks(s, threshold=0.5))
show("threshold-pair", lambda: find_peaks(s, threshold=(0.2, 1.0)))
show("threshold-max", lambda: find_peaks(s, threshold=(None, 0.3)))
show("threshold-array", lambda: find_peaks(s, threshold=np.linspace(0, 1, s.size)))
# (a threshold equal to a peak's smallest or largest step keeps it)
show("threshold-equal-min", lambda: find_peaks([0, 3, 1, 4, 0], threshold=2))
show("threshold-equal-max", lambda: find_peaks([0, 3, 1, 4, 0], threshold=(None, 3)))
show("threshold-equal-both", lambda: find_peaks([0, 3, 1, 4, 0], threshold=(2, 4)))
show("distance", lambda: find_peaks(s, distance=10))
show("distance-1", lambda: find_peaks(s, distance=1))
show("distance-float", lambda: find_peaks(s, distance=7.2))
show("distance-np", lambda: find_peaks(s, distance=np.float64(20)))
show("distance-big", lambda: find_peaks(s, distance=1000))
show("distance-inf", lambda: find_peaks(s, distance=np.inf))
show("distance-nan", lambda: find_peaks(s, distance=np.nan))
show("prominence", lambda: find_peaks(s, prominence=2))
show("prominence-pair", lambda: find_peaks(s, prominence=(1, 3)))
show("prominence-max", lambda: find_peaks(s, prominence=(None, 0.5)))
show("prominence-array", lambda: find_peaks(s, prominence=np.linspace(0, 4, s.size)))
show("prominence-wlen", lambda: find_peaks(s, prominence=1, wlen=11))
show("prominence-wlen-even", lambda: find_peaks(s, prominence=1, wlen=10))
show("prominence-wlen-float", lambda: find_peaks(s, prominence=1, wlen=6.5))
show("prominence-wlen-2", lambda: find_peaks(s, prominence=0, wlen=2))
show("prominence-wlen-1.5", lambda: find_peaks(s, prominence=0, wlen=1.5))
show("prom-wlen-1.5", lambda: peak_prominences([0, 1, 3, 1, 0], [2], wlen=1.5))
show("width", lambda: find_peaks(s, width=3))
show("width-pair", lambda: find_peaks(s, width=(1, 2.5)))
show("width-max", lambda: find_peaks(s, width=(None, 1)))
show("width-rel1", lambda: find_peaks(s, width=2, rel_height=1.0))
show("width-rel0", lambda: find_peaks(s, width=0, rel_height=0))
show("width-rel2", lambda: find_peaks(s, width=4, rel_height=2.0))
show("width-wlen", lambda: find_peaks(s, width=2, wlen=15))
show("width-prominence", lambda: find_peaks(s, prominence=1.5, width=(2, 20)))
show("rel_height-no-width", lambda: find_peaks(s, rel_height=0.9))
show("wlen-no-prominence", lambda: find_peaks(s, wlen=5))
show("plateau_size", lambda: find_peaks(s, plateau_size=1))
show("everything", lambda: find_peaks(s, height=(1, None), threshold=0.01, distance=5, prominence=0.5, width=1,
                                      wlen=40, rel_height=0.7, plateau_size=(1, 3)))

# Flat plateaus: the middle index (rounded down), edges and sizes
p = np.array([0, 1, 1, 0, 2, 2, 2, 0, 3, 3, 3, 3, 0, 1, 1, 1, 1, 1, 2, 0, 4, 4, 0.])
show("plateaus", lambda: find_peaks(p))
show("plateau_size-1", lambda: find_peaks(p, plateau_size=1))
show("plateau_size-2", lambda: find_peaks(p, plateau_size=2))
show("plateau_size-pair", lambda: find_peaks(p, plateau_size=(2, 3)))
show("plateau_size-max", lambda: find_peaks(p, plateau_size=(None, 2)))
show("plateau_size-array", lambda: find_peaks(p, plateau_size=np.arange(p.size)))
show("plateaus-all", lambda: find_peaks(p, plateau_size=0, height=0, threshold=0, prominence=0, width=0))
show("plateau-edges", lambda: find_peaks([3, 3, 1, 2, 2]))
show("plateau-left-edge", lambda: find_peaks([2, 2, 2, 1, 0]))
show("plateau-step", lambda: find_peaks([0, 1, 1, 2, 2, 1]))
show("plateau-wide", lambda: find_peaks(np.r_[0, np.ones(10), 0], plateau_size=1, width=0))
show("plateau-wlen", lambda: find_peaks([0, 1, 1, 1, 1, 1, 0], prominence=0, wlen=3))

# Distance: the highest kept first.  Equal peaks closer than distance are
# not here: which SciPy keeps follows NumPy's unstable sort and changes with
# the CPU (#11663; Sagebrush's order is pinned in test/scipy-signal-ties.test.ts).
# These ties are never closer than distance to each other, so every order
# gives one answer.
show("ties-2", lambda: find_peaks([0, 1, 0, 1, 0, 1, 0], distance=2))
show("ties-mixed", lambda: find_peaks([0, 2, 0, 1, 0, 2, 0, 1, 0, 2, 0], distance=4))
show("ties-two-levels", lambda: find_peaks(np.tile([0.0, 1.0, 0.0, 2.0], 25), distance=3))
show("ties-apart", lambda: find_peaks(np.tile([0.0, 1.0, 0.0, 0.0], 20), distance=4))
show("distance-height", lambda: find_peaks(s, height=2, distance=15))

# Edge cases
show("empty", lambda: find_peaks([]))
show("empty-all", lambda: find_peaks(np.array([]), height=0, threshold=0, distance=1, prominence=0, width=0,
                                     plateau_size=0))
show("one", lambda: find_peaks([1.0], height=0))
show("two", lambda: find_peaks([1.0, 2.0], height=0))
show("three", lambda: find_peaks([1.0, 2.0, 1.0], height=0, prominence=0, width=0))
show("constant", lambda: find_peaks(np.full(10, 3.0), height=0, prominence=0, width=0, plateau_size=0))
show("monotone", lambda: find_peaks(np.arange(10.0), prominence=0))
show("nan", lambda: find_peaks([0, np.nan, 1, 0, 2, np.nan, 3, 1, 4, 1], height=0, prominence=0, width=0))
show("nan-all", lambda: find_peaks(np.full(5, np.nan), height=0))
show("nan-in-plateau", lambda: find_peaks([0, 2, 2, np.nan, 2, 0]))
show("nan-height", lambda: find_peaks(s, height=np.nan))
show("inf", lambda: find_peaks([0, np.inf, 0, -np.inf, 2, -np.inf, 1, 0], prominence=0, width=0))
show("ints", lambda: find_peaks(np.array([1, 5, 2, 7, 3], dtype=np.int8), height=0, prominence=0))
show("bools", lambda: find_peaks([False, True, False]))
show("list", lambda: find_peaks([1, 3, 2, 4, 1], prominence=1))
show("negative", lambda: find_peaks(-s, prominence=2))

# Errors
show("2-D", lambda: find_peaks(np.zeros((2, 3))))
show("0-D", lambda: find_peaks(3.0))
show("distance-0", lambda: find_peaks(s, distance=0))
show("distance-half", lambda: find_peaks(s, distance=0.5))
show("distance-negative", lambda: find_peaks([], distance=-1))
show("distance-str", lambda: find_peaks(s, distance="a"))
show("wlen-1", lambda: find_peaks(s, prominence=1, wlen=1))
show("wlen-0", lambda: find_peaks(s, width=1, wlen=0))
show("wlen-1.0", lambda: find_peaks(s, prominence=1, wlen=1.0))
show("wlen-negative", lambda: find_peaks(s, prominence=1, wlen=-3))
show("wlen-nan", lambda: find_peaks(s, prominence=1, wlen=np.nan))
show("wlen-inf", lambda: find_peaks(s, prominence=1, wlen=np.inf))
show("wlen-str", lambda: find_peaks(s, prominence=1, wlen="3"))
show("rel_height-negative", lambda: find_peaks(s, width=1, rel_height=-0.5))
show("rel_height-str", lambda: find_peaks(s, width=1, rel_height="a"))
show("height-short-array", lambda: find_peaks(s, height=np.ones(5)))
show("height-short-max", lambda: find_peaks(s, height=(None, np.ones(5))))
show("prominence-short-array", lambda: find_peaks(s, prominence=np.ones(5)))

# peak_prominences and peak_widths
q = np.array([0, 2, 1, 3, 3, 3, 0, 5, 5, 1, 4, 0.])
show("prom", lambda: peak_prominences(q, [1, 4, 7, 10]))
show("prom-wlen", lambda: peak_prominences(q, [1, 4, 7, 10], wlen=3))
show("prom-wlen-float", lambda: peak_prominences(q, np.array([4, 7]), wlen=4.2))
show("prom-not-peaks", lambda: peak_prominences(q, [0, 2, 11]))
show("prom-int32", lambda: peak_prominences(q, np.array([1, 4], dtype=np.int32)))
show("prom-empty", lambda: peak_prominences(q, []))
show("prom-empty-float", lambda: peak_prominences(q, np.array([], dtype=float)))
show("prom-out", lambda: peak_prominences(q, [12]))
show("prom-negative", lambda: peak_prominences(q, [-1]))
show("prom-float", lambda: peak_prominences(q, [1.0]))
show("prom-uint64", lambda: peak_prominences(q, np.array([1], dtype=np.uint64)))
show("prom-2d", lambda: peak_prominences(q, [[1]]))
show("prom-wlen-1", lambda: peak_prominences(q, [1], wlen=1))
show("prom-x-2d", lambda: peak_prominences(np.zeros((2, 2)), [1]))
show("widths", lambda: peak_widths(q, [1, 4, 7, 10]))
show("widths-rel", lambda: peak_widths(q, [1, 4, 7, 10], rel_height=1))
show("widths-rel-nan", lambda: peak_widths(q, [1, 4], rel_height=np.nan))
show("widths-wlen", lambda: peak_widths(q, [1, 4, 7, 10], wlen=3))
show("widths-not-peak", lambda: peak_widths(q, [0]))
show("widths-data", lambda: peak_widths(q, [1, 4], prominence_data=(np.array([1.0, 1.0]), np.array([0, 0]),
                                                                     np.array([2, 6]))))
show("widths-data-from", lambda: peak_widths(q, [1, 4, 7], prominence_data=peak_prominences(q, [1, 4, 7], wlen=5)))
show("widths-rel-negative", lambda: peak_widths(q, [1], rel_height=-1))
show("widths-data-shape", lambda: peak_widths(q, [1, 4], prominence_data=(np.array([1.0]), np.array([0, 0]),
                                                                           np.array([2, 6]))))
show("widths-data-invalid", lambda: peak_widths(q, [1, 4], prominence_data=(np.array([1.0, 1.0]), np.array([2, 0]),
                                                                             np.array([2, 6]))))
show("widths-data-list", lambda: peak_widths(q, [1, 4], prominence_data=([1.0, 1.0], [0, 0], [2, 6])))
show("widths-data-ints", lambda: peak_widths(q, [1, 4], prominence_data=(np.array([1, 1]), np.array([0, 0]),
                                                                          np.array([2, 6]))))
show("widths-data-float-bases", lambda: peak_widths(q, [1, 4], prominence_data=(np.array([1.0, 1.0]),
                                                                                 np.array([0.0, 0.0]), np.array([2, 6]))))
show("widths-data-int32-bases", lambda: peak_widths(q, [1, 4], prominence_data=(np.array([1.0, 1.0]),
                                                                                 np.array([0, 0], np.int32),
                                                                                 np.array([2, 6]))))
show("widths-data-two", lambda: peak_widths(q, [1, 4], prominence_data=(np.array([1.0, 1.0]), np.array([0, 0]))))

# wlen as SciPy converts it: a Python float or float64 rounded up, any other
# number (a float32, a 0-d array, a Fraction, a Decimal) truncated as np.intp
# does; a NumPy float out of range warns and means no window, a NumPy unsigned
# integer wraps
y = [0, 1, 3, 1, 0]
show("wlen-f32-3.5", lambda: find_peaks(y, prominence=2.5, wlen=np.float32(3.5)))
show("prom-wlen-f32-3.5", lambda: peak_prominences(y, [2], wlen=np.float32(3.5)))
show("prom-wlen-f64-3.5", lambda: peak_prominences(y, [2], wlen=np.float64(3.5)))
show("prom-wlen-f32-2.5", lambda: peak_prominences(y, [2], wlen=np.float32(2.5)))
show("prom-wlen-f32-1.5", lambda: peak_prominences(y, [2], wlen=np.float32(1.5)))
show("prom-wlen-arr0", lambda: peak_prominences(y, [2], wlen=np.array(3.5)))
show("prom-wlen-arr0-int", lambda: peak_prominences(y, [2], wlen=np.array(5)))
show("prom-wlen-fraction", lambda: peak_prominences(y, [2], wlen=Fraction(7, 2)))
show("prom-wlen-decimal", lambda: peak_prominences(y, [2], wlen=Decimal("3.5")))
show("prom-wlen-int32", lambda: peak_prominences(y, [2], wlen=np.int32(3)))
show("widths-wlen-f32", lambda: peak_widths(q, [1, 4, 7], wlen=np.float32(3.5)))
show("prom-wlen-f32-inf", lambda: peak_prominences(y, [2], wlen=np.float32(np.inf)))
show("prom-wlen-f32-1e30", lambda: peak_prominences(y, [2], wlen=np.float32(1e30)))
show("prom-wlen-f32-2^63", lambda: peak_prominences(y, [2], wlen=np.float32(2.0 ** 63)))
show("prom-wlen-arr0-inf", lambda: peak_prominences(y, [2], wlen=np.array(np.inf)))
show("prom-wlen-f32-nan", lambda: peak_prominences(y, [2], wlen=np.float32(np.nan)))
show("prom-wlen-u64-2^63", lambda: peak_prominences(y, [2], wlen=np.uint64(2 ** 63)))
show("prom-wlen-u64-max", lambda: peak_prominences(y, [2], wlen=np.uint64(2 ** 64 - 1)))
show("prom-wlen-u64-5", lambda: peak_prominences(y, [2], wlen=np.uint64(5)))
show("prom-wlen-f64-inf", lambda: peak_prominences(y, [2], wlen=np.float64(np.inf)))
show("prom-wlen-f64-1e30", lambda: peak_prominences(y, [2], wlen=1e30))
show("prom-wlen-2^63", lambda: peak_prominences(y, [2], wlen=2 ** 63))
show("fp-wlen-f32-inf", lambda: find_peaks(q, prominence=0, wlen=np.float32(np.inf)))
show("fp-wlen-u64-2^63", lambda: find_peaks(q, width=0, wlen=np.uint64(2 ** 63)))

# A scalar argument given as an array: a 0-d one is its value, any other an error
z = np.array([2])
show("distance-array", lambda: find_peaks([0, 2, 0], distance=z))
show("distance-array-2d", lambda: find_peaks([0, 2, 0, 3, 0, 1, 0], distance=np.array([[2]])))
show("distance-array-0d", lambda: find_peaks([0, 2, 0, 3, 0, 1, 0], distance=np.array(2)))
show("distance-array-0d-f32", lambda: find_peaks([0, 2, 0, 3, 0, 1, 0], distance=np.array(np.float32(2.5))))
show("distance-f32", lambda: find_peaks([0, 2, 0, 3, 0, 1, 0], distance=np.float32(2.5)))
show("distance-fraction", lambda: find_peaks([0, 2, 0, 3, 0, 1, 0], distance=Fraction(5, 2)))
show("distance-u64-2^63", lambda: find_peaks([0, 2, 0, 3, 0, 1, 0], distance=np.uint64(2 ** 63)))
show("prom-wlen-array", lambda: peak_prominences([0, 2, 0], [1], wlen=z))
show("prom-wlen-array-2d", lambda: peak_prominences(y, [2], wlen=np.array([[5]])))
show("fp-wlen-array", lambda: find_peaks(q, prominence=0, wlen=z))
show("widths-rel-array", lambda: peak_widths([0, 2, 0], [1], rel_height=z))
show("widths-rel-array-negative", lambda: peak_widths([0, 2, 0], [1], rel_height=np.array([-1.0])))
show("widths-rel-array-empty", lambda: peak_widths([0, 2, 0], [1], rel_height=np.array([])))
show("widths-rel-array-0d", lambda: peak_widths([0, 2, 0], [1], rel_height=np.array(0.25)))
show("fp-rel-array", lambda: find_peaks([0, 2, 0], width=0, rel_height=z))
show("widths-rel-list", lambda: peak_widths([0, 2, 0], [1], rel_height=[0.5]))
show("widths-rel-fraction", lambda: peak_widths([0, 2, 0], [1], rel_height=Fraction(1, 4)))

# prominence_data: any 1-D C-contiguous buffer of float64 (prominences) or
# intp (bases), an ndarray, an array.array, a memoryview, bytes; SciPy's
# errors for the rest
L, R = np.array([0]), np.array([2])
show("data-array-d", lambda: peak_widths([0, 2, 0], [1], prominence_data=(array("d", [2.0]), L, R)))
show("data-memoryview", lambda: peak_widths([0, 2, 0], [1], prominence_data=(memoryview(array("d", [2.0])), L, R)))
show("data-memoryview-cast", lambda: peak_widths([0, 2, 0], [1], prominence_data=(memoryview(bytes(8)).cast("d"), L, R)))
show("data-arrays", lambda: peak_widths(q, [1, 4], prominence_data=(array("d", [1.0, 1.0]), array("l", [0, 0]),
                                                                    array("q", [2, 6]))))
show("data-arrays-empty", lambda: peak_widths(q, [], prominence_data=(array("d"), array("l"), array("l"))))
show("data-arrays-short", lambda: peak_widths(q, [1, 4], prominence_data=(array("d", [1.0]), array("l", [0, 0]),
                                                                          array("l", [2, 6]))))
show("data-arrays-invalid", lambda: peak_widths(q, [1], prominence_data=(array("d", [1.0]), array("l", [2]),
                                                                         array("l", [2]))))
show("data-list-of-buffers", lambda: peak_widths([0, 2, 0], [1], prominence_data=[array("d", [2.0]), L, R]))
show("data-bytes", lambda: peak_widths([0, 2, 0], [1], prominence_data=(b"x", L, R)))
show("data-bytearray", lambda: peak_widths([0, 2, 0], [1], prominence_data=(bytearray(8), L, R)))
show("data-array-f", lambda: peak_widths([0, 2, 0], [1], prominence_data=(array("f", [2.0]), L, R)))
show("data-array-l", lambda: peak_widths([0, 2, 0], [1], prominence_data=(array("l", [2]), L, R)))
show("data-array-q", lambda: peak_widths([0, 2, 0], [1], prominence_data=(array("q", [2]), L, R)))
show("data-memoryview-strided", lambda: peak_widths([0, 2, 0], [1, 1], prominence_data=(
    memoryview(array("d", [2.0, 9.0, 2.0]))[::2], np.array([0, 0]), np.array([2, 2]))))
show("data-tuple", lambda: peak_widths([0, 2, 0], [1], prominence_data=((2.0,), L, R)))
show("data-str", lambda: peak_widths([0, 2, 0], [1], prominence_data=("a", L, R)))
show("data-none", lambda: peak_widths([0, 2, 0], [1], prominence_data=(None, L, R)))
show("data-strided-ints", lambda: peak_widths([0, 2, 0], [1, 1], prominence_data=(np.array([1, 2, 3, 4])[::2],
                                                                                   np.array([0, 0]), np.array([2, 2]))))
show("data-strided-2d", lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.ones((2, 2))[:, :1], L, R)))
show("data-fortran", lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.asfortranarray([2.0]), L, R)))
show("data-left-array-i", lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.array([2.0]), array("i", [0]), R)))
show("data-left-array-L", lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.array([2.0]), array("L", [0]), R)))
show("data-left-array-d", lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.array([2.0]), array("d", [0.0]), R)))
show("data-left-bytes", lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.array([2.0]), bytes(8), R)))
show("data-left-memoryview-q", lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.array([2.0]),
                                                                                    memoryview(bytes(8)).cast("q"), R)))
show("data-left-none", lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.array([2.0]), None, R)))
show("data-right-list", lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.array([2.0]), L, [2])))

# A prominence below 0: the height is above the peak, and a neighbour as high
# as the peak is no crossing.  (A peak at either end of x is not here: SciPy
# reads outside x.  test/scipy-signal-ties.test.ts has those.)
for name, x, peak, prominence in (("steep", [0, 2, 0], 1, -1.0), ("flat", [1, 1, 1], 1, -1.0),
                                  ("flat-left", [1, 1, 0], 1, -1.0), ("flat-right", [0, 1, 1], 1, -1.0),
                                  ("valley", [5, 1, 3], 1, -1.0), ("plateau", [0, 2, 2, 2, 0], 2, -3.0),
                                  ("tiny", [0, 10, 0], 1, -4.0), ("minus-inf", [1, 1, 1], 1, -np.inf),
                                  ("nan", [1, 1, 1], 1, np.nan), ("inf-sides", [np.inf, 1, np.inf], 1, -1.0),
                                  ("inf-all", [-np.inf] * 3, 1, -1.0)):
    show("data-below-0-" + name, lambda: peak_widths(x, [peak], prominence_data=(
        np.array([prominence]), np.array([0]), np.array([len(x) - 1]))))

# A NumPy complex wlen or distance: compared as NumPy orders complex numbers
# (the real part, then the imaginary), then cast to its real part with a
# ComplexWarning.  A Python complex has no order, and a 0-d complex array is
# no C double (distance).  A 0-d object array is the number it holds.
def held(v):
    a = np.empty((), dtype=object)
    a[()] = v
    return a


for name, v in (("128", np.complex128(3)), ("64", np.complex64(3 + 2j)), ("2.5", np.complex128(2.5)),
                ("half", np.complex128(0.5)), ("half-im", np.complex128(0.5 + 9j)), ("1", np.complex128(1)),
                ("1-below", np.complex128(1 - 1j)), ("1-above", np.complex128(1 + 1j)),
                ("nan", np.complex128(complex(np.nan, 0))), ("nan-im", np.complex128(complex(3, np.nan))),
                ("nan-im-half", np.complex128(complex(0.5, np.nan))), ("inf", np.complex128(complex(np.inf, 0))),
                ("0d-nan-im", np.array(complex(3, np.nan))), ("0d-nan-im-half", np.array(complex(0.5, np.nan))),
                ("0d-1-below", np.array(1 - 1j)), ("0d-1-above", np.array(1 + 1j)), ("0d-1", np.array(1 + 0j)),
                ("0d", np.array(3 + 0j)), ("0d-64", np.array(3 + 1j, np.complex64)), ("1d", np.array([3 + 0j])),
                ("1d-half", np.array([0.5 + 0j])), ("1d-two", np.array([3 + 0j, 3])), ("python", 3 + 0j),
                ("object", held(np.complex128(3 + 1j))), ("object-half", held(np.complex64(0.5))),
                ("object-python", held(3 + 0j)), ("object-uint64", held(np.uint64(2 ** 63))),
                ("object-inf", held(np.float32(np.inf))), ("object-float", held(np.float32(3.5)))):
    show("complex-distance-" + name, lambda: find_peaks([0, 1, 0, 3, 1, 2, 0], distance=v))
    show("complex-wlen-" + name, lambda: peak_prominences(y, [2], wlen=v))
    show("complex-wlen-fp-" + name, lambda: find_peaks(y, prominence=0, wlen=v))
    show("complex-wlen-widths-" + name, lambda: peak_widths(y, [2], wlen=v))

# rel_height is a C double: a NumPy complex number is cast with a
# ComplexWarning, a 0-d array is its item's float() (a string's number, no
# complex one)
for name, v in (("128", np.complex128(0.5)), ("64", np.complex64(0.5 + 3j)), ("0d-128", np.array(0.5 + 0j)),
                ("0d-64", np.array(0.5 + 1j, np.complex64)), ("1d-128", np.array([0.5 + 0j])), ("python", 0.5 + 0j),
                ("0d-str", np.array("0.5")), ("0d-str-spaces", np.array(" 5e-1 ")), ("0d-not-number", np.array("x")),
                ("0d-bytes", np.array(b"0.5")), ("0d-object-str", np.array("0.5", object)),
                ("0d-object", np.array(Fraction(1, 2), object)), ("0d-none", np.array(None)),
                ("1d-str", np.array(["0.5"])), ("str", "0.5"), ("np-str", np.str_("0.5")), ("bytes", b"0.5"),
                ("none", None), ("true", np.True_), ("0d-object-128", held(np.complex128(0.5 + 1j))),
                ("0d-object-64", held(np.complex64(0.5))), ("0d-object-complex", held(0.5 + 1j))):
    show("rel-" + name, lambda: peak_widths(y, [2], rel_height=v))
    show("rel-fp-" + name, lambda: find_peaks(y, width=0, rel_height=v))
    show("rel-data-two-" + name, lambda: peak_widths(y, [2], rel_height=v, prominence_data=(1, 2)))

# A wlen out of intp's range follows np.errstate; distance's cast is C's and
# doesn't
def with_errstate(how, f):
    with np.errstate(**how):
        return f()


for name, how in (("raise", {"invalid": "raise"}), ("ignore", {"invalid": "ignore"}), ("warn", {"invalid": "warn"}),
                  ("all-raise", {"all": "raise"}), ("over-raise", {"over": "raise"})):
    for kind, v in (("f32", np.float32(np.inf)), ("0d", np.array(1e30)), ("complex", np.complex128(np.inf))):
        show("errstate-%s-%s" % (name, kind), lambda: with_errstate(how, lambda: peak_prominences(y, [2], wlen=v)))
        show("errstate-fp-%s-%s" % (name, kind), lambda: with_errstate(how, lambda: find_peaks(y, width=0, wlen=v)))
    show("errstate-distance-" + name, lambda: with_errstate(how, lambda: find_peaks(y, distance=np.inf)))

# A NaN compared with the bound of distance or wlen is an invalid operation in
# a complex array, and for a NumPy number in an object array; an array of one
# item is cast to intp before its dimensions are refused
def held1(v):
    return held(v).reshape(1)


nan, inf = np.nan, np.inf
for name, v in (("scalar", np.complex128(nan)), ("scalar-im", np.complex128(complex(1, nan))), ("0d", np.array(complex(nan, 0))),
                ("0d-64", np.array(np.complex64(nan))), ("0d-im", np.array(complex(3, nan))),
                ("0d-1-im", np.array(complex(1, nan))), ("1d", np.array([complex(nan, 0)])),
                ("float", np.float64(nan)), ("0d-float", np.array(nan)), ("1d-float", np.array([nan])),
                ("object", held(np.complex128(nan))), ("object-64", held(np.complex64(nan))),
                ("object-im", held(np.complex128(complex(3, nan)))), ("object-1-im", held(np.complex128(complex(1, nan)))),
                ("object-half-im", held(np.complex128(complex(.5, nan)))), ("object-float", held(np.float64(nan))),
                ("object-float32", held(np.float32(nan))), ("object-python", held(nan)),
                ("object1", held1(np.complex128(nan))), ("object1-im", held1(np.complex128(complex(3, nan)))),
                ("object1-float", held1(np.float64(nan))),
                ("1d-inf", np.array([complex(inf, 0)])), ("2d-inf", np.array([[complex(inf, 0)]])),
                ("1d-float-inf", np.array([inf])), ("1d-float32-inf", np.array([inf], np.float32)),
                ("1d-float-1e30", np.array([1e30])), ("1d-float-3", np.array([3.5])), ("1d-complex-3", np.array([3 + 1j])),
                ("1d-int", np.array([3])), ("1d-uint64", np.array([2 ** 63], np.uint64)), ("1d-bool", np.array([True])),
                ("object1-inf", held1(np.complex128(complex(inf, 0)))), ("object1-float-inf", held1(np.float64(inf))),
                ("object1-3", held1(np.complex128(3 + 1j))), ("object1-half", held1(np.complex128(.5 + 1j))),
                ("object1-complex", held1(3 + 1j)), ("object1-str", held1("7")), ("object1-big", held1(2 ** 70))):
    # (a Python float's NaN in an object array: whether its comparison is reported depends on the compiler CPython was built
    # with, GCC's yes, Clang's no.  So only without reports here; test/scipy-signal-ties.test.ts has the others)
    for how in ("ignore",) if name == "object-python" else ("warn", "raise", "ignore"):
        for kind, f in (("distance", lambda: find_peaks([0, 1, 0, 3, 1, 2, 0], distance=v)),
                        ("wlen", lambda: peak_prominences(y, [2], wlen=v)), ("wlen-fp", lambda: find_peaks(y, width=0, wlen=v)),
                        ("wlen-widths", lambda: peak_widths(y, [2], wlen=v)), ("rel", lambda: peak_widths(y, [2], rel_height=v))):
            show("invalid-%s-%s-%s" % (kind, name, how), lambda: with_errstate({"invalid": how}, f))

# (an array of strings has no C type at all)
show("data-unicode", lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.array(["2"]), L, R)))
show("data-unicode-long", lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.array(["2.25"], dtype="U9"), L, R)))
show("data-unicode-2d", lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.array([["2"]]), L, R)))
show("data-left-unicode", lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.array([2.0]), np.array(["0"]), R)))
show("data-right-unicode", lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.array([2.0]), L, np.array(["2"]))))

# A wrong width argument: its error comes after the widths' own warning or error
for name, w in (("short", np.ones(5)), ("short-max", (None, np.ones(5)))):
    show("width-%s-warns" % name, lambda: find_peaks([0, 2, 0], width=w, rel_height=0))
    show("width-%s-rel_height" % name, lambda: find_peaks([0, 2, 0], width=w, rel_height=-1))
    show("width-%s-prominence" % name, lambda: find_peaks([0, 2, 0], width=w, prominence=5))

# Strings as x or peaks
show("x-strings", lambda: find_peaks(np.array(["0", "2", "0"]), height=0))
show("x-not-numbers", lambda: find_peaks(np.array(["a", "b", "c"])))
show("peaks-strings", lambda: peak_prominences(y, ["2"]))
show("peaks-strings-array", lambda: peak_widths(y, np.array(["2"])))
show("peaks-string", lambda: peak_prominences(y, "2"))
show("peaks-bytes", lambda: peak_prominences(y, [b"2"]))

# The line a warning names: the caller's
def line(name, f):
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter("always")
        f()
    print(name, [(w.filename == __file__, w.lineno - sys._getframe(1).f_lineno) for w in ws])


line("line-prominences", lambda: peak_prominences([1, 0, 1], [1]))
line("line-widths", lambda: peak_widths([0, 2, 0], [1], rel_height=0))
line("line-widths-prominences", lambda: peak_widths([1, 0, 1], [1]))
line("line-find_peaks-prominence", lambda: find_peaks([0, 2, 2, 2, 0], prominence=0, wlen=2.0))
line("line-find_peaks-width", lambda: find_peaks([0, 2, 0], width=0, rel_height=0))

# The warning's class, as SciPy names it
with warnings.catch_warnings(record=True) as ws:
    warnings.simplefilter("always")
    peak_prominences([1, 0, 1], [1])
c = ws[0].category
print("warning-class", c.__module__, c.__qualname__, c.__name__, c.__doc__, c.__mro__[1].__name__)

# (a complex64 signal's mean, to its last bit)
for v in ([1, 2, 2], [1, 2, 4j], [1, 2, 2, 5, 1j, 1, 1]):
    print("resample_poly mean", scipy.signal.resample_poly(np.array(v, np.complex64), 2, 1, window=[1], padtype="mean").tolist())
