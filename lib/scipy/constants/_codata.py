"""CODATA lookups following SciPy 1.18.1 (BSD 3-Clause, see NOTICE.md)."""
import warnings as _warnings

from ._data import physical_constants, _aliases, _obsolete

_current = sorted(key for key in physical_constants if key not in _obsolete)


class ConstantWarning(DeprecationWarning):
    """A lookup used a superseded CODATA name."""


def _lookup(key):
    record = physical_constants[key]
    if key in _obsolete and key not in _aliases:
        _warnings.warn(f"Constant '{key}' is not in current CODATA 2022 data set",
                       ConstantWarning, stacklevel=3)
    return record


def value(key):
    """Return the numerical value of a physical constant in SI units."""
    return _lookup(key)[0]


def unit(key):
    """Return the unit string of a physical constant."""
    return _lookup(key)[1]


def precision(key):
    """Return the uncertainty divided by the signed value of a constant."""
    number, _, uncertainty = _lookup(key)
    return uncertainty / number


def find(sub=None, disp=False):
    """List current CODATA keys matching a case-insensitive substring, or print them."""
    if sub is None:
        result = _current.copy()
    else:
        sub = sub.lower()
        result = [key for key in _current if sub in key.lower()]
    if not disp:
        return result
    for key in result:
        print(key)
