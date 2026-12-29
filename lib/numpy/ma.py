"""numpy.ma: masked arrays aren't in Sagebrush yet, so that no array is one. What asks whether an array is masked, as
libraries do before they store into one, is here and says no; making one is refused by name."""
import numpy as _np

__all__ = ["MaskedArray", "nomask", "getmask", "is_masked", "isMaskedArray", "isMA", "isarray"]

nomask = _np.bool_(False)


class MaskedArray:
    """The type of NumPy's masked arrays; it has no instance in Sagebrush."""

    def __new__(cls, *args, **kwargs):
        raise NotImplementedError("numpy.ma.MaskedArray: masked arrays are not supported yet; use NaN for missing values "
                                  "(np.nanmean, np.nansum ...), or a boolean array of what counts, x[keep]")


def getmask(a):
    return getattr(a, "_mask", nomask)


def is_masked(x):
    m = getmask(x)
    return False if m is nomask else bool(_np.any(m))


def isMaskedArray(x):
    return isinstance(x, MaskedArray)


isMA = isarray = isMaskedArray

try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
