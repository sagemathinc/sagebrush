# scipy.signal's peak finding: find_peaks with each condition and its
# properties, peak_prominences and peak_widths, compared with SciPy to the
# last bit (tolist()), errors and PeakPropertyWarning included.
import warnings
import numpy as np
import scipy
import scipy.signal
from scipy.signal import find_peaks, peak_prominences, peak_widths


def show(name, f):
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            v = f()
        if isinstance(v, tuple) and len(v) == 2 and isinstance(v[1], dict):
            print(name, v[0].dtype, v[0].tolist(), {k: (a.dtype.kind, a.tolist()) for k, a in sorted(v[1].items())})
        else:
            print(name, [(a.dtype.kind, a.tolist()) for a in v])
        for m in w:
            print("  warning", m.category.__name__, m.category.__mro__[1].__name__, m.message)
    except Exception as e:
        print(name, "!!", type(e).__name__, e)


# the issue's example (#4795)
x = np.sin(np.linspace(0, 20, 400))
peaks, props = find_peaks(x, height=0.5)
print(peaks, props["peak_heights"][:3])
print(scipy.signal.__name__, hasattr(scipy.signal, "PeakPropertyWarning"))

t = np.linspace(0, 6, 301)
s = np.sin(2 * np.pi * t) + 0.6 * np.sin(5.3 * np.pi * t) + 0.3 * np.cos(17 * t)
show("plain", lambda: find_peaks(s))
show("height", lambda: find_peaks(s, height=0.4))
show("height-band", lambda: find_peaks(s, height=(0.1, 1.2)))
show("height-max", lambda: find_peaks(s, height=(None, 0.5)))
show("height-array", lambda: find_peaks(s, height=np.linspace(-1, 1, s.size)))
show("height-bad-array", lambda: find_peaks(s, height=np.ones(3)))
show("threshold", lambda: find_peaks(s, threshold=0.01))
show("threshold-band", lambda: find_peaks(s, threshold=(0.001, 0.05)))
show("distance", lambda: find_peaks(s, distance=30))
show("distance-float", lambda: find_peaks(s, distance=12.5))
show("distance-bad", lambda: find_peaks(s, distance=0.5))
show("prominence", lambda: find_peaks(s, prominence=0.5))
show("prominence-band", lambda: find_peaks(s, prominence=(0.2, 1.5)))
show("prominence-wlen", lambda: find_peaks(s, prominence=0.1, wlen=20))
show("prominence-wlen-float", lambda: find_peaks(s, prominence=0.1, wlen=20.5))
show("prominence-wlen-bad", lambda: find_peaks(s, prominence=0.1, wlen=1))
show("width", lambda: find_peaks(s, width=10))
show("width-rel", lambda: find_peaks(s, width=(5, 40), rel_height=1.0))
show("width-rel-bad", lambda: find_peaks(s, width=5, rel_height=-0.5))
show("all", lambda: find_peaks(s, height=0, threshold=0, distance=5, prominence=0.05, width=2, wlen=51,
                               rel_height=0.8, plateau_size=1))

# plateaus, edges, NaN and degenerate signals
p = np.array([0, 1, 1, 0, 2, 2, 2, 1, 3, 3, 3, 3, 0, 1, 1, 2, 1, 5, 5])
show("plateau", lambda: find_peaks(p, plateau_size=1))
show("plateau-band", lambda: find_peaks(p, plateau_size=(2, 3)))
show("plateau-width", lambda: find_peaks(p, width=0, prominence=0))
show("edges", lambda: find_peaks([3, 1, 2, 1, 4]))
show("nan", lambda: find_peaks([0, 1, np.nan, 1, 0, 2, 0, np.nan, 3, 0]))
show("empty", lambda: find_peaks([], height=0, prominence=0, width=0, distance=2, threshold=0, plateau_size=1))
show("short", lambda: find_peaks([1.0, 2.0], prominence=0))
show("ints", lambda: find_peaks(np.array([0, 5, 0, 5, 0, 7, 0], dtype=np.int8), distance=3, height=1))
show("ties-distance", lambda: find_peaks([0, 1, 0, 1, 0, 1, 0, 1, 0], distance=2))
show("negative", lambda: find_peaks(-np.abs(np.linspace(-3, 3, 13)) - 1, prominence=0, width=0))
show("2d", lambda: find_peaks(np.ones((3, 3))))
show("distance-inf", lambda: find_peaks(s, distance=np.inf))
show("distance-nan", lambda: find_peaks(s, distance=np.nan))
show("distance-huge", lambda: find_peaks(s, distance=2.0 ** 63))
show("distance-below-huge", lambda: find_peaks(s, distance=2.0 ** 63 - 1024))
show("distance-np-int", lambda: find_peaks(s, distance=np.int64(25)))
show("inf", lambda: find_peaks([0, np.inf, 0, 1, -np.inf, 2, 0], prominence=0, width=0))
show("nan-prominence", lambda: find_peaks([0, 1, np.nan, 2, 0, 3, 1, np.nan, 0], prominence=0, width=0))
show("rel-height-nan", lambda: find_peaks(p, width=0, rel_height=np.nan))
show("wlen-nan", lambda: find_peaks(s, prominence=0, wlen=np.nan))
show("wlen-inf", lambda: find_peaks(s, prominence=0, wlen=np.inf))
show("wlen-np-int", lambda: find_peaks(s, prominence=0.3, wlen=np.int64(7)))
show("threshold-array", lambda: find_peaks(s, threshold=(np.full(s.size, 0.01), np.full(s.size, 0.03))))
show("plateau-array", lambda: find_peaks(p, plateau_size=(np.ones(p.size), np.full(p.size, 3))))
show("height-pair-array", lambda: find_peaks(s, height=np.array([0.2, 1.1])))

# peak_prominences and peak_widths on their own
q = np.array([0.0, 2.0, 1.0, 3.0, 0.5, 2.5, 2.5, 1.0, 4.0, -1.0, 1.0, 0.0])
qp = np.array([1, 3, 5, 8, 10])
show("prom", lambda: peak_prominences(q, qp))
show("prom-wlen", lambda: peak_prominences(q, qp, wlen=3))
show("prom-zero", lambda: peak_prominences(q, [0, 4]))
show("prom-empty", lambda: peak_prominences(q, []))
show("prom-bad-index", lambda: peak_prominences(q, [12]))
show("prom-float-peaks", lambda: peak_prominences(q, [1.0, 3.0]))
show("prom-bool-peaks", lambda: peak_prominences(q, np.array([True, False])))
show("prom-uint-peaks", lambda: peak_prominences(q, np.array([1, 3], dtype=np.uint64)))
show("prom-negative-index", lambda: peak_prominences(q, [-1]))
show("prom-2d-peaks", lambda: peak_prominences(q, [[1, 3]]))
show("widths", lambda: peak_widths(q, qp))
show("widths-full", lambda: peak_widths(q, qp, rel_height=1))
show("widths-zero", lambda: peak_widths(q, qp, rel_height=0))
show("widths-wlen", lambda: peak_widths(q, qp, wlen=5))
show("widths-data", lambda: peak_widths(q, qp, prominence_data=peak_prominences(q, qp, wlen=4)))
show("widths-bad-data", lambda: peak_widths(q, qp, prominence_data=(np.ones(5), np.zeros(5, int), np.zeros(5, int))))
show("widths-bad-shape", lambda: peak_widths(q, qp, prominence_data=(np.ones(4), np.zeros(5, int), np.zeros(5, int))))

# arguments as SciPy's Cython converts them (review of #9665): C doubles, intp windows, contiguous 1-D buffers
show("rel-height-float32", lambda: peak_widths([0, 3, 0], [1], rel_height=np.float32(.34)))
show("width-rel-height-float32", lambda: find_peaks([0, 3, 0], width=.68, rel_height=np.float32(.34)))
show("rel-height-array", lambda: peak_widths([0, 3, 0], [1], rel_height=np.array([.5])))
show("rel-height-array-negative", lambda: peak_widths([0, 3, 0], [1], rel_height=np.array([-.5])))
show("rel-height-0d", lambda: peak_widths([0, 3, 0], [1], rel_height=np.array(.5)))
show("rel-height-str", lambda: peak_widths([0, 3, 0], [1], rel_height="a"))
show("rel-height-none", lambda: peak_widths([0, 3, 0], [1], rel_height=None))
show("rel-height-complex", lambda: peak_widths([0, 3, 0], [1], rel_height=1j))
show("distance-int-max", lambda: find_peaks([0, 1, 0, 2, 0], distance=2 ** 63 - 1))
show("distance-np-int-max", lambda: find_peaks([0, 1, 0, 2, 0], distance=np.int64(2 ** 63 - 1)))
show("distance-array", lambda: find_peaks([0, 1, 0, 2, 0], distance=np.array([2.0])))
show("distance-float32", lambda: find_peaks([0, 1, 0, 2, 0, 1, 0], distance=np.float32(2.5)))
show("wlen-float32", lambda: peak_prominences([0, 1, 3, 1, 0], [2], wlen=np.float32(3.1)))
show("wlen-float32-b", lambda: peak_prominences([0, 1, 3, 1, 0], [2], wlen=np.float32(4.5)))
show("wlen-2**63", lambda: peak_prominences([0, 2, 0], [1], wlen=2 ** 63))
show("wlen-2**63-1", lambda: peak_prominences([0, 2, 0], [1], wlen=2 ** 63 - 1))
show("wlen-1e300", lambda: peak_prominences([0, 2, 0], [1], wlen=1e300))
show("wlen-uint64", lambda: peak_prominences([0, 2, 0], [1], wlen=np.uint64(2 ** 63)))
show("wlen-2**63-find", lambda: find_peaks([0, 2, 0], prominence=0, wlen=2 ** 63))
show("wlen-2**63-widths", lambda: peak_widths([0, 2, 0], [1], wlen=2 ** 63))
show("wlen-array", lambda: peak_prominences([0, 2, 0], [1], wlen=np.array([3])))
xx = [0, 1, 0, 2, 0, 3, 0]
pd = peak_prominences(xx, [1, 3, 5])
for name, data in [("strided", tuple(a[::2] for a in pd)), ("strided-bases", (pd[0][::2].copy(), pd[1][::2], pd[2][::2].copy())),
                   ("reversed", (pd[0][1::-1], pd[1][:2], pd[2][:2])), ("column", (np.ones((2, 2))[:, 0], pd[1][::2], pd[2][::2])),
                   ("strided-int", (np.array([1, 0, 3])[::2], pd[1][::2].copy(), pd[2][::2].copy()))]:
    show("prominence-data-" + name, lambda: peak_widths(xx, [1, 5], prominence_data=data))
for name, data in [("rank-2", (np.array([[2.]]), np.array([0]), np.array([2]))), ("rank-2-bases", (np.array([2.]), np.array([[0]]), np.array([2]))),
                   ("rank-0", (np.array(2.), np.array([0]), np.array([2]))), ("lists", ([2.], [0], [2])),
                   ("list-bases", (np.array([2.]), [0], [2])), ("tuple", ((2.,), np.array([0]), np.array([2]))),
                   ("scalar", (2., np.array([0]), np.array([2]))), ("none", (None, np.array([0]), np.array([2]))),
                   ("int-prominences", (np.array([2]), np.array([0]), np.array([2]))),
                   ("float32-prominences", (np.array([2.], np.float32), np.array([0]), np.array([2]))),
                   ("strided-length-1", (np.array([2., 5.])[::2], np.array([0]), np.array([2])))]:
    show("prominence-data-" + name, lambda: peak_widths([0, 2, 0], [1], prominence_data=data))
show("prominence-data-empty-float-bases", lambda: peak_widths([0, 2, 0], [], prominence_data=(np.array([]), np.array([]), np.array([]))))
for dt in ["int8", "int16", "int32", "uint8", "uint16", "uint32", "uint64", "float32", "float64", "bool", "complex128", "complex64", "object"]:
    show("prominence-data-bases-" + dt, lambda: peak_widths([0, 2, 0], [1], prominence_data=(np.array([2.]), np.array([0], dt), np.array([2]))))
show("negative-prominence-plateau", lambda: peak_widths([0, 2, 2, 0], [1], prominence_data=(np.array([-1.]), np.array([0]), np.array([3]))))
show("negative-prominence-plateau-2", lambda: peak_widths([0, 2, 2, 0], [2], prominence_data=(np.array([-1.]), np.array([0]), np.array([3]))))
show("negative-prominence-plateau-3", lambda: peak_widths([0, 2, 2, 2, 0], [2], prominence_data=(np.array([-2.]), np.array([0]), np.array([4]))))
# a bound of more dimensions than the peaks: NumPy's in-place `&=` refuses it
for name, kw in [("height", dict(height=np.zeros((3, 1)))), ("height-max", dict(height=(None, np.ones((3, 1)) * 5))),
                 ("height-1x3", dict(height=np.zeros((1, 3)))), ("threshold", dict(threshold=np.zeros((3, 1)))),
                 ("threshold-max", dict(threshold=(None, np.ones((3, 1)) * 5))), ("prominence", dict(prominence=np.zeros((3, 1)))),
                 ("width", dict(width=np.zeros((3, 1)))), ("plateau", dict(plateau_size=np.zeros((3, 1))))]:
    show("bound-2d-" + name, lambda: find_peaks([0, 2, 0], **kw))
show("bound-2d-two-peaks", lambda: find_peaks([0, 2, 0, 1, 0], height=np.zeros((5, 1))))
show("bound-2d-no-peaks", lambda: find_peaks([0, 0, 0], height=np.zeros((3, 1))))

# random signals: every condition, both sides of each bound
rng = np.random.default_rng(7)
for trial in range(10):
    n = int(rng.integers(5, 120))
    r = np.round(rng.normal(size=n), 1)
    show("rand-%d" % trial, lambda: find_peaks(r, height=float(rng.normal()) * 0.3, threshold=(None, 1.5),
                                               distance=float(rng.uniform(1, 6)), prominence=0.2,
                                               width=(1, None), rel_height=float(rng.uniform(0.2, 1.0)),
                                               wlen=None if trial % 2 else int(rng.integers(3, 30))))
