"""numpy.dtypes: each dtype's own class, a subclass of numpy.dtype, as NumPy 2's: type(np.dtype('f8')) is
numpy.dtypes.Float64DType, so that pickle finds a dtype's class by its __module__.

Only the classes of Sagebrush's dtypes; NumPy's aliases (LongDType and the like) and the dtypes Sagebrush lacks are
not here.
"""

import numpy as _np

__all__ = ["BoolDType", "Int8DType", "UInt8DType", "Int16DType", "UInt16DType", "Int32DType", "UInt32DType",
           "Int64DType", "UInt64DType", "Float32DType", "Float64DType", "Complex64DType", "Complex128DType",
           "LongLongDType", "ULongLongDType", "ObjectDType", "StrDType"]

BoolDType = type(_np.dtype("bool"))
Int8DType = type(_np.dtype("int8"))
UInt8DType = type(_np.dtype("uint8"))
Int16DType = type(_np.dtype("int16"))
UInt16DType = type(_np.dtype("uint16"))
Int32DType = type(_np.dtype("int32"))
UInt32DType = type(_np.dtype("uint32"))
Int64DType = type(_np.dtype("int64"))
UInt64DType = type(_np.dtype("uint64"))
LongLongDType = type(_np.dtype("q"))
ULongLongDType = type(_np.dtype("Q"))
Float32DType = type(_np.dtype("float32"))
Float64DType = type(_np.dtype("float64"))
Complex64DType = type(_np.dtype("complex64"))
Complex128DType = type(_np.dtype("complex128"))
ObjectDType = type(_np.dtype("O"))
StrDType = type(_np.dtype("U1"))

try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
