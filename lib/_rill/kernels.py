"""Long numeric vectors on the runtime's native kernels (_numpy): exp and log of a packed vector on NumPy's unary
route, and orderings on its stable argsort.  The same values as the Python paths, element for element (each checked bit for bit against them):
only faster.  Imported when a vector of KERNEL_MIN elements or more is used, so it isn't in the start modules.
The callers reserve the scratch (scratch(n)) with their own reservation."""
import array

try:
    # (cli's packed vectors: read without unpacking when a vector is one)
    from .packed import INT_NA, Packed
except ImportError:
    INT_NA, Packed = None, ()

try:
    import _numpy
except ImportError:
    # (Rill on a host CPython, as its memory measurements run it: no runtime kernels, the Python paths)
    _numpy = None
ON = _numpy is not None

# (from 256 elements: below it the Python paths are as fast, measured in the runtime's CLI)
KERNEL_MIN = 256


def scratch(n):
    """The temporaries a kernel call holds for n elements: a float64 buffer and its output (an int64 index or float64
    value each)."""
    return [(n, "double"), (n, "double")]


def _floats(vals):
    """A float64 array of vals; TypeError if one is None (NA): the array's own check, much the fastest in the runtime
    (`None in vals` compares every float with None)."""
    return _numpy.frombuffer(array.array("d", vals).tobytes(), "float64")


def _packed_numbers(data):
    """A packed integer, logical or double vector's values as an array and whether any is NA or NaN; None for any other
    data."""
    if not isinstance(data, Packed) or data.kind not in ("d", "i", "l"):
        return None
    values, na = data.buffers()
    if data.kind == "d":
        a = _numpy.frombuffer(values, "float64")
        return a, na is not None or bool(_numpy.any(_numpy.u_isnan(a)))
    a = _numpy.frombuffer(values, "int32")
    return a, bool(_numpy.any(_numpy.u_equal(a, INT_NA)))


def stable_order(keys, decreasing=False):
    """The positions of keys (numbers, no NA or NaN) in increasing order, or decreasing, equal keys in their own order
    (so 0 and -0 too): as Python's sorted(range(n), key=keys.__getitem__, reverse=decreasing)."""
    p = _packed_numbers(keys)
    if p is not None and not p[1]:
        a = _numpy.u_negative(p[0]) if decreasing else p[0]
    else:
        a = _floats([-e for e in keys] if decreasing else keys)
    return _numpy.argsort(a, -1, True).tolist()


def stable_sorted(vals):
    """vals (numbers, no NA or NaN) in increasing order, the elements themselves: as Python's sorted(vals)."""
    return [vals[k] for k in stable_order(vals)]


def packed_double(data):
    """Whether data is a packed double vector: exp and log run on the kernels only then, since a list's conversion to
    an array and back costs what the kernel saves."""
    return ON and isinstance(data, Packed) and data.kind == "d"


def unary(op, xs):
    """exp or log ("exp", "log") of a packed double vector (packed_double), read and made without unpacking: a packed
    result, its NA mask the operand's; and whether it made a NaN of a number (log's "NaNs produced").  The values are
    mathfn's own (_map, _lg), bit for bit: log of a zero is -Inf and of a negative number NaN.  (A NaN's own bits
    aren't kept: R shows every NaN alike, and NA is in the mask, never a NaN.)"""
    f = getattr(_numpy, "u_" + op)
    values, na = xs.buffers()
    a = _numpy.frombuffer(values, "float64")
    r = f(a)
    made = _numpy.u_logical_and(_numpy.u_isnan(r), _numpy.u_logical_not(_numpy.u_isnan(a)))
    if na is not None:
        made = _numpy.u_logical_and(made, _numpy.u_equal(_numpy.frombuffer(na, "uint8"), 0))
    out = array.array("d")
    out.frombytes(_numpy._tobytes(r))
    return Packed("d", out, None if na is None else bytearray(na)), bool(_numpy.any(made))
