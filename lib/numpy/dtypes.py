"""numpy.dtypes: NumPy's DType classes. Sagebrush names only StringDType here, refused: NumPy's
variable-length strings are not supported yet (fixed-width string arrays, dtype 'U', are)."""
import _numpy as _np


def __getattr__(name):
    if name == "StringDType":
        _np._string_dtype()
    raise AttributeError("module 'numpy.dtypes' has no attribute %r" % name)
