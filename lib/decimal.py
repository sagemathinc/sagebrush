"""Decimal fixed-point and floating-point arithmetic."""

from _pydecimal import *
from _pydecimal import __all__, __version__, __libmpdec_version__

# (Decimal and Context named in messages as the C _decimal types are, by their tp_name: 'decimal.Decimal', as in
# CPython's "unsupported operand type(s) for -: 'float' and 'decimal.Decimal'")
import _pyjs_types

for _c in (Decimal, Context):
    _pyjs_types.c_name(_c, "decimal." + _c.__name__)
del _c, _pyjs_types
