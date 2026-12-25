"""Scalars, 0-d arrays, lists and arrays as input to each changed function.

Rows for CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1."""
import sys
sys.tracebacklimit = 0
import warnings
import numpy as np
from scipy import linalg, signal as s

warnings.simplefilter("ignore")
kinds = [
    ("float", .5), ("int", 2), ("complex", 1 + 2j), ("np.float64", np.float64(.5)), ("np.float32", np.float32(.5)), ("0-d", np.array(.5)),
    ("0-d complex", np.array(1 + 2j)), ("[1]", [.5]), ("list", [.5, 1., 2., 1., 0.]), ("array", np.array([.5, 1., 2., 1., 0.])),
    ("float32", np.array([.5, 1., 2., 1., 0.], "f4")), ("nested", [[.5, 1.], [2., 3.]]), ("2-D", np.array([[.5, 1.], [2., 3.]])), ("empty", []),
]
long = [("list", (np.arange(40) % 7.).tolist()), ("array", np.arange(40) % 7.), ("2-D", (np.arange(80) % 7.).reshape(2, 40))]
functions = [
    ("gausspulse", lambda v: s.gausspulse(v, fc=.2)),
    ("gausspulse all", lambda v: s.gausspulse(v, fc=.2, retquad=True, retenv=True)),
    ("gausspulse envelope", lambda v: s.gausspulse(v, fc=.2, retenv=True)),
    ("gausspulse quadrature", lambda v: s.gausspulse(v, fc=.2, retquad=True)),
    ("chirp", lambda v: s.chirp(v, .1, 2., 5.)),
    ("chirp complex", lambda v: s.chirp(v, .1, 2., 5., method="hyperbolic", complex=True)),
    ("lombscargle", lambda v: s.lombscargle([1., 2., 4.], [1., 3., 2.], v, normalize="amplitude")),
    ("convolve", lambda v: s.convolve(v, v, method="direct")),
    ("correlate", lambda v: s.correlate(v, v, method="direct")),
    ("fftconvolve", lambda v: s.fftconvolve(v, v)),
    ("oaconvolve", lambda v: s.oaconvolve(v, v)),
    ("convolve2d", lambda v: s.convolve2d(v, v)),
    ("convolve2d fill", lambda v: s.convolve2d([[1.]], [[1., 2.]], fillvalue=v)),
    ("upfirdn", lambda v: s.upfirdn([1., 2.], v, 2)),
    ("upfirdn filter", lambda v: s.upfirdn(v, [1., 2.], 2)),
    ("upfirdn cval", lambda v: s.upfirdn([1., 2.], [1., 2.], cval=v)),
    ("lfilter", lambda v: s.lfilter([1.], [1., .5], v)),
    ("lfilter FIR", lambda v: s.lfilter([1., .5], [1.], v)),
    ("lfilter b", lambda v: s.lfilter(v, [1., .5], [1., 2.])),
    ("sosfilt", lambda v: s.sosfilt([[1., 0., 0., 1., .5, 0.]], v)),
    ("medfilt", lambda v: s.medfilt(v, 1)),
    ("tf2zpk", lambda v: s.tf2zpk(v, [1., 2.])),
    ("tf2zpk poles", lambda v: s.tf2zpk([1.], v)),
    ("expm", lambda v: linalg.expm(np.asarray(v, complex))),
]
order2 = [
    ("symiirorder1", lambda v: s.symiirorder1(v, 1., .3)),
    ("symiirorder2", lambda v: s.symiirorder2(v, .1, 0.).round(6)),
    ("cspline2d", lambda v: s.cspline2d(v).round(6)),
]


def show(v, digits):
    if isinstance(v, (tuple, list)):
        return "(" + ", ".join((show(x, digits) for x in v)) + ")"
    kind = type(v).__name__
    if isinstance(v, np.ndarray):
        kind += " %s %s" % (v.dtype, v.shape)
    parts = [digits % p if abs(p) > 1e-6 else "0" for z in np.asarray(v).ravel().tolist() for p in ((z.real, z.imag) if isinstance(z, complex) else (z,))]
    return " ".join([kind] + parts)


for table, inputs in ((functions, kinds), (order2, long)):
    for name, f in table:
        for label, v in inputs:
            print(">>>", name, "|", label)
            try:
                print(show(f(v), "%.4g" if "float32" in label else "%.10g"))
            except Exception as exc:
                print("raises", type(exc).__name__)
