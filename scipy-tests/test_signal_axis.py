# scipy.signal's extension of short signals (upfirdn, resample_poly,
# savgol_filter) and the axis of each of its functions: out of range,
# negative, and of the wrong type. Every value (to the last bit: tolist()),
# dtype, shape, error type and message must be SciPy's.
#
# Left out, because SciPy reads outside the signal or divides by 0 there
# (design/scipy-deviations.md): the modes smooth, reflect and antireflect
# with one sample, every mode but constant with none, and axis=True with
# another axis shorter than the output.
import warnings
import numpy as np
import scipy.signal as S

warnings.simplefilter("ignore")


def show(name, f, values=True):
    try:
        out = f()
        parts = out if isinstance(out, tuple) else (out,)
        text = " ".join("%s%s %s" % (a.dtype, a.shape, a.tolist() if values else "") for a in parts)
    except Exception as e:
        text = "!! %s: %s" % (type(e).__name__, e)
    print(name, text)


MODES = ["constant", "wrap", "edge", "smooth", "symmetric", "reflect", "antisymmetric", "antireflect", "line"]
ONE = ["constant", "wrap", "edge", "symmetric", "antisymmetric", "line"]

show("issue", lambda: S.upfirdn([1, 2, 3], [2], mode="antisymmetric"))
signals = [[2.5], [2.5, -1.0], [0.1, 0.7, -0.4]]
taps = [0.3, -1.1, 2.0, 0.7, 5.0, -0.9, 1.3, 0.25, -3.0, 0.6, 1.7]
for x in signals:
    for mode in ONE if len(x) == 1 else MODES:
        for nh in (1, 2, 3, 5, 11):
            show("upfirdn %d %s %d" % (len(x), mode, nh), lambda: S.upfirdn(taps[:nh], x, mode=mode))
        for up, down in ((2, 1), (1, 2), (3, 2), (2, 5), (7, 3)):
            show("upfirdn %d %s %d/%d" % (len(x), mode, up, down), lambda: S.upfirdn(taps, x, up, down, mode=mode))
        for dtype in ("float32", "int64", "uint8", "bool", "complex64", "complex128"):
            v = np.array(x) * (3 - 2j) if dtype.startswith("complex") else np.abs(x) * 3 if dtype == "uint8" else np.array(x) * 3
            h = np.array(taps[:7], np.float32 if dtype in ("float32", "complex64") else float)
            show("upfirdn %d %s %s" % (len(x), mode, dtype), lambda: S.upfirdn(h, v.astype(dtype), 2, 3, mode=mode))
        both = np.array([x, x[::-1], [3 * v + 1 for v in x]])
        show("upfirdn %d %s rows" % (len(x), mode), lambda: S.upfirdn(taps[:5], both, 2, axis=1, mode=mode))
        show("upfirdn %d %s columns" % (len(x), mode), lambda: S.upfirdn(taps[:5], both.T, 2, axis=-2, mode=mode))
        show("resample_poly %d %s" % (len(x), mode), lambda: S.resample_poly(x, 3, 2, window=[1., 2., 4., 2., 1.], padtype=mode))
    for mode in ("mirror", "nearest", "constant", "wrap"):
        show("savgol_filter %d %s" % (len(x), mode), lambda: S.savgol_filter(np.array(x) * 0, 5, 2, mode=mode))
show("upfirdn cval", lambda: S.upfirdn(taps[:4], [1.5], 2, cval=-2.5))
show("upfirdn cval None", lambda: S.upfirdn([1, 2], [1.5], cval=None))
show("upfirdn cval complex", lambda: S.upfirdn([1, 2], [1.5], cval=1j))
show("upfirdn cval complex signal", lambda: S.upfirdn([1, 2], [1.5j], cval=1j))


class Subclass(complex):
    pass


class Convertible:
    def __complex__(self):
        return 2 + 1j


for value in ("np.array(1j)", "np.array(1j, np.complex64)", "np.array(2.)", "np.array(3)", "np.array([2.])", "np.array([1j])",
              "np.array([])", "np.array(None)", "np.array('1')", "np.complex64(1j)", "np.float32(.1)", "Subclass(1j)",
              "Convertible()", "True", "'1'", "[1]", "2**2000"):
    for x in ([1., 2.], [1j, 2.]):
        show("upfirdn cval=%s %r" % (value, x), lambda: S.upfirdn([1, 2], x, cval=eval(value)))
        show("resample_poly cval=%s %r" % (value, x),
             lambda: S.resample_poly(x, 2, 1, window=[1., 2., 1.], padtype="constant", cval=eval(value)))
show("upfirdn infinite taps", lambda: S.upfirdn([1, np.inf, 2], [1., 2.]))
show("upfirdn infinite taps, padded phase", lambda: S.upfirdn([np.inf, 1, 2], [1., 2.], 2))
show("upfirdn infinite sample", lambda: S.upfirdn([1, 2, 3], [np.inf, 2., 1.], 2, mode="antireflect"))
show("upfirdn empty", lambda: S.upfirdn([1, 2, 3], []))
show("upfirdn empty cval", lambda: S.upfirdn([1, 2, 3], [], cval=2))
show("upfirdn empty up", lambda: S.upfirdn([1, 2, 3], [], 4))
show("upfirdn empty up 5", lambda: S.upfirdn([1, 2, 3], [], 5))
show("upfirdn no rows", lambda: S.upfirdn([1, 2, 3], np.zeros((0, 3)), mode="line"))
show("upfirdn mode", lambda: S.upfirdn([1, 2, 3], [1], mode="Nearest"))

AXES = [2, -3, 5, 1.0, -1.0, 0.5, None, (0,), (0, 1), (), [0], "0", 1j, np.float64(0), np.bool_(True), np.array([0]),
        np.int64(3), 2**40, -2**40, 2**70, -2**70]
sos = np.array([[1, 2, 1, 1, -.5, .25], [1, -1, 0, 1, .25, 0]])
z = (np.arange(16.) + 1j).reshape(4, 4)
sft = S.ShortTimeFFT(np.ones(4), 2, 1.0)
CALLS = {
    "lfilter fir": lambda x, a: S.lfilter([1., 2.], [1.], x, axis=a),
    "lfilter fir zi": lambda x, a: S.lfilter([1., 2.], [1.], x, axis=a, zi=np.ones([1] * x.ndim)),
    "lfilter iir": lambda x, a: S.lfilter([1., 2.], [1., .5], x, axis=a),
    "lfilter iir zi": lambda x, a: S.lfilter([1., 2.], [1., .5], x, axis=a, zi=np.ones([1] * x.ndim)),
    "sosfilt": lambda x, a: S.sosfilt(sos, x, axis=a),
    "sosfilt zi": lambda x, a: S.sosfilt(sos, x, axis=a, zi=np.ones([2] * (x.ndim + 1))),
    "filtfilt": lambda x, a: S.filtfilt([1., 2.], [1., .5], x, axis=a, padlen=2),
    "sosfiltfilt": lambda x, a: S.sosfiltfilt(sos, x, axis=a, padlen=2),
    "upfirdn": lambda x, a: S.upfirdn([1., 2., 3.], x, 2, axis=a, mode="wrap"),
    "resample": lambda x, a: S.resample(x, 5, axis=a),
    "resample_poly": lambda x, a: S.resample_poly(x, 3, 2, axis=a),
    "resample_poly mean": lambda x, a: S.resample_poly(x, 3, 2, axis=a, padtype="mean"),
    "decimate iir": lambda x, a: S.decimate(x, 2, n=2, axis=a, zero_phase=False),
    "decimate fir": lambda x, a: S.decimate(x, 2, n=2, ftype="fir", axis=a),
    "decimate fir causal": lambda x, a: S.decimate(x, 2, n=2, ftype="fir", axis=a, zero_phase=False),
    "savgol_filter": lambda x, a: S.savgol_filter(x, 3, 1, axis=a),
    "savgol_filter mirror": lambda x, a: S.savgol_filter(x, 3, 1, axis=a, mode="mirror"),
    "detrend": lambda x, a: S.detrend(x, axis=a),
    "detrend constant": lambda x, a: S.detrend(x, axis=a, type="constant"),
    "hilbert": lambda x, a: S.hilbert(x, axis=a),
    "hilbert N": lambda x, a: S.hilbert(x, 8, axis=a),
    "periodogram": lambda x, a: S.periodogram(x, axis=a),
    "welch": lambda x, a: S.welch(x, nperseg=4, axis=a),
    "csd": lambda x, a: S.csd(x, x + 1, nperseg=4, axis=a),
    "coherence": lambda x, a: S.coherence(x, x * x, nperseg=4, axis=a),
    "spectrogram": lambda x, a: S.spectrogram(x, nperseg=4, axis=a),
    "stft": lambda x, a: S.stft(x, nperseg=4, axis=a),
    "istft time": lambda x, a: S.istft(z, time_axis=a, freq_axis=0),
    "istft freq": lambda x, a: S.istft(z, time_axis=0, freq_axis=a),
    "ShortTimeFFT.stft": lambda x, a: sft.stft(x, axis=a),
    "ShortTimeFFT.spectrogram": lambda x, a: sft.spectrogram(x, axis=a),
    "fftconvolve": lambda x, a: S.fftconvolve(x, x, axes=a),
    "oaconvolve": lambda x, a: S.oaconvolve(x, x[:3], axes=a),
}
line = np.arange(12.) ** 2 % 7
grid = (np.arange(72.) ** 2 % 11).reshape(6, 12)
for name, f in CALLS.items():
    for a in AXES:
        show("%s 1-D axis=%r" % (name, a), lambda: f(line, a), False)
    for a in [2, -3, 0.0, None, (1,), 2**70]:
        show("%s 2-D axis=%r" % (name, a), lambda: f(grid, a), False)
    for a in [0, 1, -1, -2, np.int8(-1), np.array(0)]:
        show("%s 2-D axis=%r" % (name, a), lambda: f(grid, a), False)
    show("%s 0-D" % name, lambda: f(np.array(1.5), 0), False)

# axis=False: SciPy cuts or pads the output to the input's length.
for up, down in ((1, 1), (2, 3), (3, 1), (1, 4), (5, 2)):
    for mode in MODES:
        show("upfirdn axis=False %d/%d %s" % (up, down, mode), lambda: S.upfirdn([1, 2, 3], line, up, down, axis=False, mode=mode))
    show("upfirdn axis=False 2-D %d/%d" % (up, down), lambda: S.upfirdn([1, 2, 3], grid, up, down, axis=False))
    show("upfirdn axis=False 2-D complex %d/%d" % (up, down), lambda: S.upfirdn([1, 2j], grid, up, down, axis=False, mode="line"))
    show("resample_poly axis=False %d/%d" % (up, down), lambda: S.resample_poly(line, up, down, axis=False, window=[1., 2., 1.]))
show("upfirdn axis=False infinite taps", lambda: S.upfirdn([1, np.inf, 3], line, 2, 3, axis=False))
show("decimate axis=False", lambda: S.decimate(line, 2, n=2, ftype="fir", axis=False, zero_phase=False))
show("upfirdn axis=True 1-D", lambda: S.upfirdn([1, 2, 3], line, axis=True))
show("upfirdn axis=True, long rows", lambda: S.upfirdn([1, 2, 3], grid.T, 1, 2, axis=True))
show("upfirdn axis=True 3-D", lambda: S.upfirdn([1, 2, 3], np.arange(125.).reshape(5, 5, 5), 1, 2, axis=True, mode="wrap"))

for name in ("lfilter fir", "lfilter iir", "filtfilt", "upfirdn", "resample", "resample_poly", "detrend", "hilbert"):
    show("%s axis=slice" % name, lambda: CALLS[name](line, slice(0, 1)))
for index in (slice(None), slice(0, 0), slice(1, 2)):
    show("detrend %r" % index, lambda: S.detrend(np.arange(6.).reshape(2, 3), axis=index))
show("detrend slice and breakpoint", lambda: S.detrend(line, axis=slice(0, 1), bp=[99]))
show("ShortTimeFFT.stft of a list", lambda: sft.stft([1., 2., 3.], axis=2**70))
show("detrend constant, two axes", lambda: S.detrend(np.arange(6.).reshape(2, 3), axis=(0, 1), type="constant"))

# Short and long signals, whichever way the sums are formed
for n in (1, 2, 7, 40, 300):
    for nt in (1, 4, 30):
        for dtype in ("float32", "float64", "complex64", "complex128"):
            x = ((np.arange(1., n + 1) ** 2 % 13) / 7 - .8).astype(dtype)
            h = ((np.arange(1., nt + 1) ** 2 % 11) / 3 - 1.3).astype(dtype)
            if dtype.startswith("complex"):
                x, h = x * np.dtype(dtype).type(1 - 2j), h * np.dtype(dtype).type(3 + 1j)
            for mode in ("constant", "antireflect" if n > 1 else "wrap", "line"):
                show("upfirdn %d by %d %s %s" % (nt, n, dtype, mode), lambda: S.upfirdn(h, x, 2, 3, mode=mode))

# Slopes that overflow, and integers near 2**53 beside complex taps
HUGE = 1.5e308
for mode in ("smooth", "line", "antireflect"):
    for x in ([HUGE + 1j, -HUGE + 1j], [HUGE, -HUGE], [1 + HUGE * 1j, 1 - HUGE * 1j], [1e307 + 1j, -1e307, 2j], [np.inf + 1j, 0, 1], [1, 2, np.nan * 1j]):
        for nt in (1, 2, 5, 40):
            show("upfirdn overflow %s %r %d" % (mode, x, nt), lambda: S.upfirdn(np.ones(nt), x, mode=mode))
            show("upfirdn overflow, complex taps %s %r %d" % (mode, x, nt), lambda: S.upfirdn(np.ones(nt) * (1 - 2j), x, 2, mode=mode))
    for x in (np.array([3e38, -3e38, 1], np.float32), np.array([1e-45, 3e-45], np.float32), np.array([.1, .7, -.4, .3, .9], np.float32)):
        for nt in (1, 3, 12):
            show("upfirdn single %s %s %d" % (mode, x.tolist(), nt), lambda: S.upfirdn(np.full(nt, .3, np.float32), x, 2, 3, mode=mode))
for mode in MODES:
    for x in ([2**52 - 3, -2**52 + 1], [2**53 - 1, 2**53 - 3, -7]):
        for h in ([1 + 0j, 0, 0, 0, 0, 1.], [1., 3., .1], [3, 2**53 - 1]):
            show("upfirdn large %s %s %r" % (mode, list(map(int, x)), h), lambda: S.upfirdn(h, x, mode=mode))

show("lfilter no samples", lambda: S.lfilter([1., 2.], [1.], np.zeros(0)))
show("lfilter no rows", lambda: S.lfilter([1., 2.], [1.], np.zeros((0, 3))))
show("lfilter zi 2-D", lambda: S.lfilter([1.], [1., .5], grid, zi=np.ones((6, 2))))
show("lfilter zi 1-D", lambda: S.lfilter([1.], [1., .5], line, zi=np.ones(2)))
show("lfilter zi too deep", lambda: S.lfilter([1.], [1., .5], line, zi=np.ones((1, 1))))
show("lfilter ints, axis", lambda: S.lfilter([1], [1, 2], [1, 2], axis=3))
for k in [2, 3.0, (3, 3), (3, 3.0), True, False, (True,), -3, None]:
    show("medfilt kernel_size=%r" % (k,), lambda: S.medfilt(line, k))


# An axis that is no int, an AxisError's attributes, and cval in the signal's precision
class Index:
    def __init__(self, v):
        self.v = v

    def __index__(self):
        return self.v


def error(name, f):
    try:
        print(name, f().tolist())
    except Exception as e:
        print(name, type(e).__name__, e, getattr(e, "axis", "-"), getattr(e, "ndim", "-"), e.args if hasattr(e, "ndim") else "")


samples = [1., 2., 4., 4.]
calls = {
    "detrend": lambda k: S.detrend(samples, type="constant", axis=k),
    "lfilter": lambda k: S.lfilter([1., .5], [1.], samples, axis=k),
    "lfilter iir": lambda k: S.lfilter([1.], [1., .5], samples, axis=k),
    "upfirdn": lambda k: S.upfirdn([1.], samples, axis=k),
    "resample_poly": lambda k: S.resample_poly(samples, 2, 1, axis=k, window=[1., 2., 1.]),
    "savgol_filter": lambda k: S.savgol_filter(np.zeros(4), 3, 1, axis=k),
}
for mode in ("nearest", "constant", "mirror", "wrap"):
    calls["savgol_filter " + mode] = lambda k, mode=mode: S.savgol_filter(np.zeros(4), 3, 1, axis=k, mode=mode)


class Below(Index):
    def __lt__(self, other):
        return self.v < other


for name, f in calls.items():
    for k in (0, 2, -3, np.int8(0), np.uint64(0), np.array(0), np.float32(0), np.float64(0), 0., Index(0), Index(5), Below(0), np.uint64(2**63), np.array(2**63, np.uint64), None, "0", [0], 2**70):
        error("%s axis=%s %s" % (name, type(k).__name__, k if not isinstance(k, Index) else k.v), lambda: f(k))
pads = [1e-60, 1e60, -0., np.nan, .1, 1 / 3, "3", "3+5j", np.array("3+5j", object), np.array("3", object), np.array("x", object), np.array("3"),
        np.array(2.), np.array(None), np.float32(.1), np.complex64(1 + 2j), np.array(1j, object), 10**400]
for pad in pads:
    for x in (np.array([1, np.inf], np.float32), np.array([.1, .7], np.float32), np.array([1., 2.]), np.array([1, 2j], np.complex64), np.array([1, 2j])):
        for h in (np.ones(1, np.float32), np.array([1, .3, 2], np.float32), [1, 1j]):
            for mode in ("constant", "symmetric"):
                error("upfirdn cval=%r %s %s %d %s" % (pad, x.dtype, np.asarray(h).dtype, len(h), mode), lambda: S.upfirdn(h, x, mode=mode, cval=pad))
error("upfirdn cval, complex taps", lambda: S.upfirdn([1, 1], [1j], cval=np.array("3+5j", object)))
