"""A small part of SciPy for Sagebrush in the browser: scipy.io's MATLAB
files (loadmat, savemat), scipy.integrate (odeint, solve_ivp, quad,
simpson, ...), scipy.interpolate (interp1d, CubicSpline, PchipInterpolator,
PPoly), scipy.optimize (minimize, minimize_scalar), scipy.special and
scipy.stats' distributions.  (Under CPython, use SciPy itself.)"""
__version__ = "0.0.sagebrush"
from _not_yet import AttributeError as _NotInSagebrushYet

_SUBMODULES = ("integrate", "interpolate", "io", "optimize", "special", "stats")


def __getattr__(name):
    # as SciPy: `import scipy` then scipy.integrate loads the submodule
    if name in _SUBMODULES:
        __import__("scipy." + name)
        return globals()[name]
    msg = "module 'scipy' has no attribute %r" % name
    raise AttributeError(msg) if name.startswith("_") else _NotInSagebrushYet(msg, name, __name__)


def __dir__():
    return sorted(list(globals()) + list(_SUBMODULES))


__import__("_not_yet").install(__name__)
