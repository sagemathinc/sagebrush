"""Decimal fixed-point and floating-point arithmetic."""

from _pydecimal import *
from _pydecimal import __all__, __version__, __libmpdec_version__

# (CPython's decimal is the C module _decimal: its Decimal and Context are C types, which messages name by their
# tp_name, 'decimal.Decimal', as unsupported operand type(s) for +: 'decimal.Decimal' and 'float')
import _pyjs_types
for _c in (Decimal, Context):
    _pyjs_types.c_name(_c, "decimal." + _c.__name__)
del _pyjs_types, _c
