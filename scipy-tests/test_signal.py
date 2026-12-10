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

# random signals: every condition, both sides of each bound
rng = np.random.default_rng(7)
for trial in range(10):
    n = int(rng.integers(5, 120))
    r = np.round(rng.normal(size=n), 1)
    show("rand-%d" % trial, lambda: find_peaks(r, height=float(rng.normal()) * 0.3, threshold=(None, 1.5),
                                               distance=float(rng.uniform(1, 6)), prominence=0.2,
                                               width=(1, None), rel_height=float(rng.uniform(0.2, 1.0)),
                                               wlen=None if trial % 2 else int(rng.integers(3, 30))))
