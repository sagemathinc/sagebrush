"""A small part of SciPy for Sagebrush in the browser: scipy.fft, scipy.io's MATLAB
files, Matrix Market arrays and WAV audio, scipy.cluster.hierarchy, scipy.constants (CODATA, units), scipy.integrate (odeint, solve_ivp, quad,
simpson, ...), scipy.interpolate (interp1d, CubicSpline, PchipInterpolator,
PPoly), scipy.linalg (eig, solve, lu, qr, expm, ...), scipy.ndimage (image filters,
morphology, measurements, interpolation and Fourier filters), scipy.optimize
(minimize, minimize_scalar, brentq and the other bracketing root finders),
scipy.signal (filters, windows, spectra, systems and peaks), scipy.datasets,
scipy.sparse arrays, graphs and linear algebra (sparse.linalg), scipy.spatial distances and k-d trees,
scipy.special and scipy.stats' distributions.  (Under CPython, use SciPy itself.)"""
__version__ = "0.0.sagebrush"
try:
    from _not_yet import missing as _missing
except ImportError:  # (this file under CPython, loaded by path: the plain AttributeError)
    def _missing(msg, name, mod):
        return AttributeError(msg)

_SUBMODULES = ("cluster", "constants", "datasets", "differentiate", "fft", "integrate", "interpolate", "io", "linalg", "ndimage", "optimize", "signal", "sparse", "spatial", "special", "stats")


def __getattr__(name):
    # as SciPy: `import scipy` then scipy.integrate loads the submodule
    if name in _SUBMODULES:
        __import__("scipy." + name)
        return globals()[name]
    msg = "module 'scipy' has no attribute %r" % name
    raise _missing(msg, name, __name__)


def __dir__():
    return sorted(list(globals()) + list(_SUBMODULES))


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
