# scipy.signal's peak finding: find_peaks, peak_prominences, peak_widths.
# Every value printed (to the last bit: tolist()), the properties' keys in
# their order and dtypes, the warnings and the errors must be SciPy's.
import warnings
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
        print("  warning", w.category.__name__, w.category.__mro__[1].__name__, w.message)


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

# Distance: the highest kept first; ties between equal heights
show("ties-3", lambda: find_peaks([0, 1, 0, 1, 0, 1, 0], distance=3))
show("ties-2", lambda: find_peaks([0, 1, 0, 1, 0, 1, 0], distance=2))
show("ties-5", lambda: find_peaks([0, 1, 0, 1, 0, 1, 0, 1, 0], distance=5))
show("ties-mixed", lambda: find_peaks([0, 2, 0, 1, 0, 2, 0, 1, 0, 2, 0], distance=4))
show("ties-many", lambda: find_peaks(np.tile([0.0, 1.0], 40), distance=3))
show("ties-many-4", lambda: find_peaks(np.tile([0.0, 1.0, 0.0], 30), distance=4.5))
show("ties-two-levels", lambda: find_peaks(np.tile([0.0, 1.0, 0.0, 2.0], 25), distance=3))
show("ties-plateaus", lambda: find_peaks(np.tile([0.0, 1.0, 1.0, 0.0], 12), distance=5))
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
