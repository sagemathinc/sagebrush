"""numba.types: numba's scalar type names (float64, int64, f8, boolean, ...),
the array types made by indexing them (float64[:], int64[:, ::1]) and the
signatures made by calling them (float64(float64, int64)), as numba 0.68.1
names them, so that signatures written in a program are accepted.  They are
names only: Sagebrush's numba compiles nothing, so a signature neither checks
nor converts the arguments (but vectorize's gives its result's dtype)."""

import re

__all__ = [
    "int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64",
    "intp", "uintp", "intc", "uintc", "ssize_t", "size_t",
    "boolean", "float32", "float64", "complex64", "complex128",
    "bool_", "byte", "char", "uchar", "short", "ushort", "int_", "uint",
    "long_", "ulong", "longlong", "ulonglong", "double", "void", "none",
    "b1", "i1", "i2", "i4", "i8", "u1", "u2", "u4", "u8", "f4", "f8", "c8", "c16",
    "bool",
]


class Type:
    """A numba type: its name; t[:] is a 1-d array of it, t(a, b) a signature."""

    def __init__(self, name, dtype=None):
        self.name = name
        self._nb_dtype = dtype  # (the NumPy dtype's name, or None)

    def __repr__(self):
        return self.name

    __str__ = __repr__

    def __eq__(self, other):
        return isinstance(other, Type) and type(other) is type(self) and other.name == self.name

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash((type(self).__name__, self.name))

    def __call__(self, *args):
        return Signature(self, args)

    def __getitem__(self, key):
        dims = key if isinstance(key, tuple) else (key,)
        for d in dims:
            if not isinstance(d, slice) or d.start is not None or d.stop is not None or d.step not in (None, 1):
                raise TypeError("Can only index numba types with slices with no explicit bounds or step "
                                "other than 1, got %r" % (key,))
        layout = "A"
        if dims[-1].step == 1:
            layout = "C"
        elif dims[0].step == 1:
            layout = "F"
        return Array(self, len(dims), layout)


class Array(Type):
    """numba's array type: array(float64, 1d, C)."""

    def __init__(self, dtype, ndim, layout):
        Type.__init__(self, "array(%s, %dd, %s)" % (dtype, ndim, layout))
        self.dtype = dtype
        self.ndim = ndim
        self.layout = layout


class Signature:
    """A function's type: its return type and its arguments' types."""

    def __init__(self, return_type, args):
        self.return_type = return_type
        self.args = tuple(args)

    def __repr__(self):
        return "%s(%s)" % (self.return_type, ", ".join(str(a) for a in self.args))

    __str__ = __repr__

    def __eq__(self, other):
        return isinstance(other, Signature) and other.return_type == self.return_type and other.args == self.args

    def __hash__(self):
        return hash((self.return_type, self.args))


int8 = char = i1 = Type("int8", "int8")
int16 = short = i2 = Type("int16", "int16")
int32 = intc = i4 = Type("int32", "int32")
int64 = intp = ssize_t = int_ = long_ = longlong = i8 = Type("int64", "int64")
uint8 = byte = uchar = u1 = Type("uint8", "uint8")
uint16 = ushort = u2 = Type("uint16", "uint16")
uint32 = uintc = u4 = Type("uint32", "uint32")
uint64 = uintp = size_t = uint = ulong = ulonglong = u8 = Type("uint64", "uint64")
float32 = f4 = Type("float32", "float32")
float64 = double = f8 = Type("float64", "float64")
complex64 = c8 = Type("complex64", "complex64")
complex128 = c16 = Type("complex128", "complex128")
boolean = bool_ = b1 = Type("bool", "bool")
void = none = Type("none")
unicode_type = Type("unicode_type")

# (by every name above, for signatures given as text; numba's type names
# also as written in a signature string)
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
_nb_text_return = re.compile(r"\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(")


def _nb_return_dtype(sig):
    """The NumPy dtype name of a scalar signature's return type (a Signature or
    its text, "float64(float64, int64)"), or None: an array, no return type, or
    a name this module doesn't know."""
    if isinstance(sig, Signature):
        return sig.return_type._nb_dtype if not isinstance(sig.return_type, Array) else None
    if isinstance(sig, str):
        m = _nb_text_return.match(sig)
        if m is not None and m.group(1) in _nb_named:
            return _nb_named[m.group(1)]._nb_dtype
    return None


bool = boolean  # (numba's name for it with NumPy 2; last, as it hides the builtin in this module)
