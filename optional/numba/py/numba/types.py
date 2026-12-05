"""numba.types: numba's scalar type names (float64, int64, f8, boolean, ...),
the array types made by indexing them (float64[:], int64[:, ::1]) and the
signatures made by calling them with types (float64(float64, int64)), as
numba 0.68.1 has them, so that the signatures and type declarations written in
a program are accepted; called with one value, a scalar type converts it
(float64(3) is np.float64(3.0)), as numba's does.  Sagebrush's numba compiles
nothing, so jit and njit ignore the types; vectorize uses its signatures' types
(numba.vectorize).  numba's other type names here (optional, deferred_type,
ffi, ffi_forced_object) raise NotImplementedError when used; the rest of
numba.types isn't here (AttributeError)."""

import numpy as _nb_np

from .core import errors as _nb_errors

_nb_builtin_bool = bool

__all__ = [
    "int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64",
    "intp", "uintp", "intc", "uintc", "ssize_t", "size_t",
    "boolean", "float32", "float64", "complex64", "complex128",
    "bool_", "byte", "char", "uchar", "short", "ushort", "int_", "uint",
    "long_", "ulong", "longlong", "ulonglong", "double", "void", "none",
    "b1", "i1", "i2", "i4", "i8", "u1", "u2", "u4", "u8", "f4", "f8", "c8", "c16",
    "optional", "ffi_forced_object", "ffi", "deferred_type",
    "bool",
]

# (numba's types are interned: one object per type, as numba's float64[:] is float64[:])
_nb_interned = {}


def _nb_intern(t):
    k = (type(t).__name__, t.key)
    if k not in _nb_interned:
        _nb_interned[k] = t
    return _nb_interned[k]


class Type:
    """The base of numba's types: t[:] is a 1-d array of t, t(a, b) a signature, t(value) a conversion."""

    mutable = False

    def __init__(self, name):
        self.name = name

    @property
    def key(self):
        return self.name

    def __repr__(self):
        return self.name

    def __str__(self):
        return self.name

    def __hash__(self):
        return hash(self.key)

    def __eq__(self, other):
        return self.__class__ is other.__class__ and self.key == other.key

    def __ne__(self, other):
        return not (self == other)

    def __call__(self, *args):
        if len(args) == 1 and not isinstance(args[0], Type):
            return self.cast_python_value(args[0])
        return Signature(self, args)

    def __getitem__(self, args, /):
        def validate_slice(s):
            return isinstance(s, slice) and s.start is None and s.stop is None

        if isinstance(args, (tuple, list)) and all(map(validate_slice, args)):
            ndim = len(args)
            if args[0].step == 1:
                layout = "F"
            elif args[-1].step == 1:
                layout = "C"
            else:
                layout = "A"
        elif validate_slice(args):
            ndim = 1
            layout = "C" if args.step == 1 else "A"
        else:
            raise KeyError(f"Can only index numba types with slices with no start or stop, got {args}.")
        return Array(dtype=self, ndim=ndim, layout=layout)

    def cast_python_value(self, args, /):
        raise NotImplementedError


class _nb_Number(Type):
    def __init__(self, name, bitwidth):
        Type.__init__(self, name)
        self.bitwidth = bitwidth

    def cast_python_value(self, value):
        return _nb_np.dtype(self.name).type(value)


class Integer(_nb_Number):
    """numba's integer types (int8 ... uint64)."""

    def __init__(self, name, bitwidth, signed):
        _nb_Number.__init__(self, name, bitwidth)
        self.signed = signed


class Float(_nb_Number):
    """numba's float32 and float64."""


class Complex(_nb_Number):
    """numba's complex64 and complex128."""


class Boolean(Type):
    """numba's boolean."""

    def cast_python_value(self, value):
        return _nb_builtin_bool(value)


class NoneType(Type):
    """numba's none (void)."""


class UnicodeType(Type):
    """numba's unicode_type, a str."""


class Array(Type):
    """numba's array type: Array(float64, 1, 'A', False, aligned=True), printed array(float64, 1d, A)."""

    LAYOUTS = frozenset(["C", "F", "CS", "FS", "A"])

    def __new__(cls, dtype, ndim, layout, readonly=False, name=None, aligned=True):
        if isinstance(dtype, Array):
            raise _nb_errors.NumbaTypeError(
                "The dtype of a Buffer type cannot itself be a Buffer type, this is unsupported behaviour."
                "\nThe dtype requested for the unsupported Buffer was: {}.".format(dtype))
        if layout not in cls.LAYOUTS:
            raise _nb_errors.NumbaValueError("Invalid layout '%s'" % layout)
        self = object.__new__(cls)
        self.dtype = dtype
        self.ndim = ndim
        self.layout = layout
        self.mutable = not readonly
        self.aligned = _nb_builtin_bool(aligned)
        if name is None:
            type_name = "array"
            if not self.mutable:
                type_name = "readonly " + type_name
            if not self.aligned:
                type_name = "unaligned " + type_name
            name = "%s(%s, %sd, %s)" % (type_name, dtype, ndim, layout)
        self.name = name
        return _nb_intern(self)

    def __init__(self, *args, **kwargs):
        pass

    @property
    def key(self):
        return self.dtype, self.ndim, self.layout, self.mutable, self.aligned

    def __repr__(self):
        return f"Array({repr(self.dtype)}, {self.ndim}, '{self.layout}', {not self.mutable}, aligned={self.aligned})"


class Signature:
    """A function's type: its return type and its arguments' types, printed (float64, int64) -> float64."""

    def __init__(self, return_type, args, recvr=None, pysig=None):
        self.return_type = return_type
        self.args = tuple(args)
        self.recvr = recvr
        self.pysig = pysig

    def __repr__(self):
        return "%s -> %s" % (self.args, self.return_type)

    def __hash__(self):
        return hash((self.args, self.return_type))

    def __eq__(self, other):
        if isinstance(other, Signature):
            return (self.args == other.args and self.return_type == other.return_type
                    and self.recvr == other.recvr and self.pysig == other.pysig)
        return False

    def __ne__(self, other):
        return not (self == other)


class _nb_RefusedType:
    """One of numba's type names that Sagebrush's numba doesn't have: any use raises NotImplementedError."""

    def __init__(self, name):
        self._nb_name = name

    def _nb_refuse(self):
        return NotImplementedError("numba.types.%s is not supported by Sagebrush's numba, which has numba's "
                                   "scalar and array types only" % self._nb_name)

    def __repr__(self):
        return "<numba.types.%s: not supported by Sagebrush's numba>" % self._nb_name

    def __call__(self, *args, **kwargs):
        raise self._nb_refuse()

    def __getitem__(self, key):
        raise self._nb_refuse()

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        raise self._nb_refuse()


int8 = char = i1 = _nb_intern(Integer("int8", 8, True))
int16 = short = i2 = _nb_intern(Integer("int16", 16, True))
int32 = intc = i4 = _nb_intern(Integer("int32", 32, True))
int64 = intp = ssize_t = int_ = long_ = longlong = i8 = _nb_intern(Integer("int64", 64, True))
uint8 = byte = uchar = u1 = _nb_intern(Integer("uint8", 8, False))
uint16 = ushort = u2 = _nb_intern(Integer("uint16", 16, False))
uint32 = uintc = u4 = _nb_intern(Integer("uint32", 32, False))
uint64 = uintp = size_t = uint = ulong = ulonglong = u8 = _nb_intern(Integer("uint64", 64, False))
float32 = f4 = _nb_intern(Float("float32", 32))
float64 = double = f8 = _nb_intern(Float("float64", 64))
complex64 = c8 = _nb_intern(Complex("complex64", 64))
complex128 = c16 = _nb_intern(Complex("complex128", 128))
boolean = bool_ = b1 = _nb_intern(Boolean("bool"))
void = none = _nb_intern(NoneType("none"))
unicode_type = _nb_intern(UnicodeType("unicode_type"))
optional = _nb_RefusedType("optional")
deferred_type = _nb_RefusedType("deferred_type")
ffi = _nb_RefusedType("ffi")
ffi_forced_object = _nb_RefusedType("ffi_forced_object")

# (the names a signature's text may use, for vectorize: numba evaluates the text in this module)
_nb_named = {
    "int8": int8, "char": int8, "i1": int8, "int16": int16, "short": int16, "i2": int16,
    "int32": int32, "intc": int32, "i4": int32,
    "int64": int64, "intp": int64, "ssize_t": int64, "int_": int64, "long_": int64, "longlong": int64, "i8": int64,
    "uint8": uint8, "byte": uint8, "uchar": uint8, "u1": uint8, "uint16": uint16, "ushort": uint16, "u2": uint16,
    "uint32": uint32, "uintc": uint32, "u4": uint32,
    "uint64": uint64, "uintp": uint64, "size_t": uint64, "uint": uint64, "ulong": uint64, "ulonglong": uint64,
    "u8": uint64,
    "float32": float32, "f4": float32, "float64": float64, "double": float64, "f8": float64,
    "complex64": complex64, "c8": complex64, "complex128": complex128, "c16": complex128,
    "boolean": boolean, "bool_": boolean, "b1": boolean, "bool": boolean,
    "void": void, "none": void, "unicode_type": unicode_type,
}

bool = boolean  # (numba's name for it with NumPy 2; last, as it hides the builtin in this module)
