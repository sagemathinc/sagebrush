"""Physical constants, SI and binary prefixes, unit factors and conversions.

The CODATA 2022 search excludes superseded names, which remain available
in physical_constants. Values and conversions follow SciPy 1.18.1
(scipy.constants._codata and _constants, BSD 3-Clause, see NOTICE.md).
"""
import warnings as _warnings

from ._data import *
from ._codata import ConstantWarning, find, precision, unit, value
from ._constants import convert_temperature, lambda2nu, nu2lambda


def _deprecated(module, names, name):
    suffix = f"`{module}` is deprecated and will be removed in SciPy 2.0.0."
    if name not in names:
        raise AttributeError(f"`{module}` has no attribute `{name}`; furthermore, " + suffix)
    _warnings.warn(f"Please import `{name}` from the `scipy.constants` namespace; the "
                   f"`{module}` namespace is deprecated and will be removed in SciPy 2.0.0.",
                   DeprecationWarning, stacklevel=3)
    return globals()[name]


from . import codata, constants

__all__ = sorted(name for name in globals() if not name.startswith("_"))


def test(label="fast", verbose=1, extra_argv=None, doctests=False, coverage=False,
         tests=None, parallel=None):
    """SciPy's own pytest suite is not bundled."""
    raise NotImplementedError("scipy.constants.test: running SciPy's tests is not supported in Sagebrush")


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
