"""A small subset of PyTorch for teaching notebooks: CPU tensors held as numpy arrays, with PyTorch's dtypes, its
default float32, its printing and its errors where they differ from numpy's.  No autograd, torch.nn, torch.optim or
devices other than the CPU: those are refused by name.  Every tensor operation goes through the numpy array in
`_torch_a`, so another backend could hold the data instead.

A NumPy scalar used as a number counts by its kind, not its dtype, as in PyTorch: torch.where(c, ints, np.float64(0.1))
has the default float dtype.  One difference: PyTorch keeps only the real part of an np.complex64 there, with a
warning; here it is the whole complex number."""
import math as _torch_math

import numpy as np

from torch import _torch_ops
from torch._torch_str import get_printoptions, set_printoptions, tensor_repr as _torch_repr

__version__ = "2.15.0+sagebrush"
# (Python's, before torch.bool, torch.int, torch.float, torch.any and torch.max shadow them)
_torch_bool, _torch_int, _torch_float, _torch_any, _torch_max, _torch_min, _torch_abs, _torch_sum = (
    bool, int, float, any, max, min, abs, sum)


def _torch_refuse(what):
    raise NotImplementedError(what + " is not in Sagebrush's torch (CPU tensors without autograd only)")


class dtype:
    __slots__ = ("_torch_name", "_torch_np", "_torch_kind", "_torch_c")

    def __init__(self, name, np_type, kind, ctype):
        self._torch_name, self._torch_np, self._torch_kind, self._torch_c = name, np.dtype(np_type), kind, ctype

    @property
    def name(self):
        return self._torch_name

    @property
    def is_floating_point(self):
        return self._torch_kind == "f"

    @property
    def is_complex(self):
        return self._torch_kind == "c"

    @property
    def is_signed(self):
        return self._torch_kind in "ifc"

    @property
    def itemsize(self):
        return self._torch_np.itemsize

    def __repr__(self):
        return "torch." + self._torch_name

    def to_complex(self):
        if self._torch_kind == "c":
            return self
        if self._torch_kind != "f":
            raise RuntimeError("Unknown Complex ScalarType for " + _torch_TYPENAME[self._torch_name])
        return complex64 if self is float32 else complex128

    def to_real(self):
        return {"complex64": float32, "complex128": float64}.get(self._torch_name, self)


_torch_DTYPE = dtype
float32 = dtype("float32", np.float32, "f", "float")
float64 = dtype("float64", np.float64, "f", "double")
complex64 = dtype("complex64", np.complex64, "c", "c10::complex<float>")
complex128 = dtype("complex128", np.complex128, "c", "c10::complex<double>")
int64 = dtype("int64", np.int64, "i", "int64_t")
int32 = dtype("int32", np.int32, "i", "int")
int16 = dtype("int16", np.int16, "i", "int16_t")
int8 = dtype("int8", np.int8, "i", "int8_t")
uint8 = dtype("uint8", np.uint8, "u", "uint8_t")
uint16 = dtype("uint16", np.uint16, "u", "uint16_t")
uint32 = dtype("uint32", np.uint32, "u", "uint32_t")
uint64 = dtype("uint64", np.uint64, "u", "uint64_t")
bool = dtype("bool", np.bool_, "b", "bool")
float, double, cfloat, cdouble, long, int, short = float32, float64, complex64, complex128, int64, int32, int16
_torch_DTYPES = [float32, float64, complex64, complex128, int64, int32, int16, int8, uint8, uint16, uint32, uint64, bool]
_torch_BY_NP = {d._torch_np: d for d in _torch_DTYPES}
_torch_TYPENAME = {"float32": "Float", "float64": "Double", "int64": "Long", "int32": "Int", "int16": "Short",
                   "int8": "Char", "uint8": "Byte", "uint16": "UInt16", "uint32": "UInt32", "uint64": "UInt64",
                   "bool": "Bool", "complex64": "ComplexFloat", "complex128": "ComplexDouble"}
_torch_default = [float32]
def get_default_dtype():
    return _torch_default[0]


def set_default_dtype(d):
    if d is not float32 and d is not float64:
        raise TypeError("only floating-point types are supported as the default type")
    _torch_default[0] = d


def _torch_of_np(npd):
    d = _torch_BY_NP.get(np.dtype(npd))
    if d is None:
        raise TypeError("can't convert np.ndarray of type numpy.%s. The only supported types are: float64, float32, "
                        "complex64, complex128, int64, int32, int16, int8, uint64, uint32, uint16, uint8, and bool."
                        % np.dtype(npd).name)
    return d


def _torch_dtype_arg(d, fn):
    if d is not None and not isinstance(d, dtype):
        raise TypeError("%s(): argument 'dtype' must be torch.dtype, not %s" % (fn, type(d).__name__))
    return d


class Size(tuple):
    def __new__(cls, sizes=()):
        out = []
        for k, n in enumerate(sizes):
            if isinstance(n, Tensor) and n.dim() == 0:
                n = n.item()
            try:
                if isinstance(n, (_torch_float, complex)):
                    raise TypeError
                out.append(n.__index__())
            except TypeError:
                raise TypeError("torch.Size() takes an iterable of 'int' (item %d is '%s')" % (k, type(n).__name__)) from None
        return tuple.__new__(cls, out)

    def __repr__(self):
        return "torch.Size([" + ", ".join(str(n) for n in self) + "])"

    __str__ = __repr__

    def __getitem__(self, k):
        r = tuple.__getitem__(self, k)
        return Size(r) if isinstance(k, slice) else r

    def __add__(self, other):
        return Size(tuple(self) + tuple(other))

    def __radd__(self, other):
        return Size(tuple(other) + tuple(self))

    def __mul__(self, n):
        return Size(tuple(self) * n)

    __rmul__ = __mul__

    def numel(self):
        n = 1
        for d in self:
            n *= d
        return n


class device:
    __slots__ = ("_torch_index",)

    def __init__(self, type="cpu", index=None):
        if isinstance(type, device):
            type, index = "cpu", type.index
        elif isinstance(type, str) and type.startswith("cpu:") and type[4:].isdigit():
            type, index = "cpu", _torch_int(type[4:])
        if type != "cpu":
            _torch_refuse("the device %r" % (type,))
        self._torch_index = index

    @property
    def type(self):
        return "cpu"

    @property
    def index(self):
        return self._torch_index

    def __repr__(self):
        return "device(type='cpu')" if self.index is None else "device(type='cpu', index=%d)" % self.index

    def __str__(self):
        return "cpu" if self.index is None else "cpu:%d" % self.index

    def __eq__(self, other):
        return isinstance(other, device) and other.index == self.index

    def __hash__(self):
        return hash(("cpu", self.index))


_torch_CPU = device("cpu")


def _torch_check(dev, requires_grad, pin_memory=False):
    if dev is not None:
        device(dev)
    if requires_grad:
        _torch_refuse("requires_grad=True (autograd)")
    if pin_memory:
        raise RuntimeError("pin_memory=True requires a CUDA or other accelerator backend; no pinned memory allocator "
                           "is available on this system.")


def _torch_scalar_dtype(x):
    """PyTorch's dtype of one scalar of a nested sequence (Python's by the default dtypes), or None."""
    if type(x) is _torch_bool:
        return bool
    if isinstance(x, (np.integer, np.floating, np.complexfloating, np.bool_)):
        return _torch_of_np(np.asarray(x).dtype)
    if isinstance(x, _torch_int):
        return int64
    if isinstance(x, _torch_float):
        return get_default_dtype()
    if isinstance(x, complex):
        return get_default_dtype().to_complex()
    return None


def _torch_scan(data, depth, shape, found, first=True):
    # (the nested sequence's shape, PyTorch's ValueError for a ragged one, and its scalars' dtypes: a numpy array or
    # 0-d tensor by its own, a Python number by the defaults)
    if isinstance(data, Tensor):
        if data.dim() != 0:
            raise TypeError("only integer tensors of a single element can be converted to an index")
        if len(shape) > depth:
            raise ValueError("expected sequence of length %d at dim %d (got %d)" % (shape[depth], depth, 0))
        found.append(data.dtype)
        return
    if isinstance(data, np.ndarray):
        if data.ndim == 0:
            found.append(_torch_of_np(data.dtype))
            if len(shape) > depth:
                raise ValueError("expected sequence of length %d at dim %d (got %d)" % (shape[depth], depth, 0))
            return
        found.append(_torch_of_np(data.dtype))
        _torch_scan_seq(data.tolist(), depth, shape, [])
        return
    if isinstance(data, str) and first:
        # (a string where PyTorch reads the sizes, from each first element: a sequence without end)
        raise ValueError("too many dimensions 'str'")
    if isinstance(data, (list, tuple, range)):
        _torch_scan_seq(data, depth, shape, found)
        return
    if len(shape) > depth:
        raise ValueError("expected sequence of length %d at dim %d (got %d)" % (shape[depth], depth, 0))
    d = _torch_scalar_dtype(data)
    if d is None:
        raise TypeError("new(): invalid data type '%s'" % type(data).__name__)
    found.append(d)


def _torch_scan_seq(data, depth, shape, found, first=True):
    if len(shape) == depth:
        shape.append(len(data))
    elif shape[depth] != len(data):
        raise ValueError("expected sequence of length %d at dim %d (got %d)" % (shape[depth], depth, len(data)))
    for i, x in enumerate(data):
        _torch_scan(x, depth + 1, shape, found, i == 0)


_torch_CAT = {"b": 0, "u": 1, "i": 1, "f": 2, "c": 3}


def _torch_number(v):
    """A NumPy scalar given as a number, as PyTorch reads one: by its kind and not its dtype. An integer is an int, a
    float (and a bool) a float, a complex a complex. (PyTorch reads a complex64's real part only, with NumPy's
    ComplexWarning: here none of it is lost.) Anything else is given back as it is. A tensor made from a NumPy
    scalar, torch.tensor's, has its dtype."""
    if not isinstance(v, np.generic):
        return v
    kind = v.dtype.kind
    if kind in "iu":
        v = _torch_int(v)
        if v > 9223372036854775807:
            raise TypeError("an integer is required")
        return v
    return complex(v) if kind == "c" else _torch_float(v) if kind in "bf" else v


def _torch_real(v):
    # (a complex number with no imaginary part, where a real one is wanted)
    return v.real if isinstance(v, complex) and v.imag == 0 else v


def _torch_real64(v):
    # (a complex64 with no imaginary part as a real number, as PyTorch reads it, where a real one is wanted)
    return _torch_float(v.real) if isinstance(v, np.complex64) and v.imag == 0 else _torch_number(v)


def _torch_dense(a):
    n = a.itemsize
    for st, k in sorted((st, k) for st, k in zip(a.strides, a.shape) if k != 1):
        if st != n:
            return False
        n *= k
    return True


def _torch_written(a):
    if a.size and _torch_any(n > 1 and st == 0 for n, st in zip(a.shape, a.strides)):
        raise RuntimeError("unsupported operation: more than one element of the written-to tensor refers to a single "
                           "memory location. Please clone() the tensor before performing the operation.")


def _torch_strides(a):
    # (with PyTorch's stride for an axis added by None, where NumPy has 0)
    st = list(a.strides)
    for k in reversed(range(a.ndim)):
        if a.shape[k] == 1 and st[k] == 0:
            st[k] = a.itemsize if k == a.ndim - 1 else a.shape[k + 1] * st[k + 1]
    return st


def _torch_first(o):
    # (the index of o's first element in the data of the array it views, in the order of memory whatever that array's
    # layout; None when that can't be told)
    r = _torch_root(o)
    r = r.transpose(sorted(range(r.ndim), key=lambda k: -r.strides[k]))
    return _torch_at(o, r.reshape(-1)) if r.flags.c_contiguous and r.dtype == o.dtype and o.flags.writeable else None


def _torch_overlap(x, y):
    # (whether y's memory is partly x's, as PyTorch tells it: one storage, both without gaps, and not the same elements
    # in the same order; with gaps, as interleaved slices, it doesn't tell)
    a, b = x._torch_a, y._torch_a
    if x is y or x._torch_np is not y._torch_np or _torch_root(a) is not _torch_root(b) or not (
            a.size and b.size and _torch_dense(a) and _torch_dense(b)):
        return False
    s, t = _torch_first(a), _torch_first(b)
    if s is None or t is None or (
            s == t and a.shape == b.shape and _torch_strides(a) == _torch_strides(b)):
        return False
    return s < t + b.size and t < s + a.size


def _torch_operand(v):
    # (what an operator takes; the rest is left to the other operand, as a NumPy integer beyond int64 or a time is)
    if isinstance(v, np.generic):
        return v.dtype.kind in "bifc" or (v.dtype.kind == "u" and v <= 9223372036854775807)
    return isinstance(v, (Tensor, _torch_bool, _torch_int, _torch_float, complex))


def _torch_iop(op):
    def f(self, o):
        return self._torch_inplace(op, o) if _torch_operand(o) else NotImplemented
    return f


def _torch_promote(a, b):
    """c10's promoteTypes: an integer with a floating or complex dtype gives that dtype, whatever the integer's
    width; uint8 with int8 gives int16; the rest as numpy promotes."""
    if a is b:
        return a
    if a is bool:
        return b
    if b is bool:
        return a
    if {a.name, b.name} == {"uint8", "int8"}:
        return int16
    ca, cb = _torch_CAT[a._torch_kind], _torch_CAT[b._torch_kind]
    if ca != cb and _torch_min(ca, cb) == 1:
        return a if ca > cb else b
    return _torch_of_np(np.promote_types(a._torch_np, b._torch_np))


def _torch_infer(found):
    # (promoteTypes over every scalar's dtype, as PyTorch's _infer_scalar_type; the default dtype for none)
    d = None
    for k in found:
        d = k if d is None else _torch_promote(d, k)
    return d or get_default_dtype()


def _torch_plain(data):
    if isinstance(data, Tensor):
        return data.item()
    if isinstance(data, np.ndarray):
        return data.tolist()
    if isinstance(data, (list, tuple, range)):
        return [_torch_plain(x) for x in data]
    return data


_torch_LIMITS = {}


def _torch_fits(d, v):
    """Whether the Python number v converts to dtype d without overflow, as c10's checked conversion: an integer
    dtype takes integers within its range (an unsigned one also their negatives, which wrap); float32 a finite value
    within its range; a real dtype no complex value with an imaginary part (bool takes any); complex64 a value whose
    parts float32 takes. An integer dtype takes a float that truncates into its range (127.9 in int8)."""
    if isinstance(v, (complex, np.complexfloating)):
        if d is bool:
            return True
        if not d.is_complex and v.imag != 0:
            return False
        if d is complex64:
            return _torch_fits(float32, _torch_float(v.real)) and _torch_fits(float32, _torch_float(v.imag))
        v = v.real if not d.is_complex else v
    if d is bool or d is complex128 or d is float64:
        return True
    if d is float32 or d is complex64:
        return not (isinstance(v, _torch_float) and _torch_math.isfinite(v) and _torch_abs(v) > 3.4028234663852886e38)
    if isinstance(v, (_torch_float, np.floating)):
        return _torch_math.isfinite(v) and np.iinfo(d._torch_np).min <= v < np.iinfo(d._torch_np).max + 1
    i = np.iinfo(d._torch_np)
    lo = -i.max if d._torch_kind == "u" else i.min
    return lo <= v <= i.max


def _torch_overflow(d, short=False):
    raise RuntimeError("value cannot be converted to type %s without overflow" % (d._torch_name if short else d._torch_c))


def _torch_cast(v, d):
    # (a Python number in dtype d: an integer through int64 so that a negative one wraps in an unsigned dtype)
    if d._torch_kind == "u" and isinstance(v, _torch_int) and v < 0:
        return np.array(v, dtype=np.int64).astype(d._torch_np)
    if d is bool and isinstance(v, complex):
        return np.array(v != 0)
    if d._torch_kind in "fc" and isinstance(v, _torch_int) and _torch_abs(v) > 9007199254740992:
        # (rounded once: for a float32 first to 52 bits with a sticky last one)
        v = _torch_float(v if d is float64 or d is complex128 else (v >> 11 | (v & 2047 != 0)) << 11)
    return np.array(v).astype(d._torch_np) if not isinstance(v, complex) or d.is_complex else np.array(v.real).astype(d._torch_np)


class Tensor:
    __array_priority__ = 1000
    # (for a tensor from_numpy made, and its views: (root array, start, end) of its storage in the root's flat data)
    _torch_np = None

    def __new__(cls, *args):
        # (the legacy constructor: Tensor() empty, Tensor(tensor) the same tensor's data, Tensor(size) or
        # Tensor(*sizes) zeros (uninitialized in PyTorch), Tensor(data) of the default dtype)
        if not args:
            return zeros(0)
        if len(args) == 1 and isinstance(args[0], Tensor):
            return _torch_view_of(args[0], args[0]._torch_a)
        if len(args) == 1 and isinstance(args[0], Size):
            return zeros(args[0])
        if len(args) == 1 and not isinstance(args[0], _torch_int):
            return tensor(args[0], dtype=get_default_dtype())
        return zeros(*args)

    @property
    def dtype(self):
        return _torch_of_np(self._torch_a.dtype)

    @property
    def shape(self):
        return Size(self._torch_a.shape)

    def size(self, dim=None):
        if dim is None:
            return self.shape
        return self._torch_a.shape[_torch_dim(dim.__index__(), self._torch_a.ndim)]

    def dim(self):
        return self._torch_a.ndim

    @property
    def ndim(self):
        return self._torch_a.ndim

    def numel(self):
        return self._torch_a.size

    nelement = numel

    @property
    def device(self):
        return _torch_CPU

    @property
    def requires_grad(self):
        return False

    @property
    def grad(self):
        return None

    def backward(self, *args, **kwargs):
        _torch_refuse("Tensor.backward (autograd)")

    def requires_grad_(self, requires_grad=True):
        if requires_grad:
            _torch_refuse("requires_grad_ (autograd)")
        return self

    def detach(self):
        return _torch_view_of(self, self._torch_a)

    def element_size(self):
        return self._torch_a.itemsize

    def is_floating_point(self):
        return self.dtype.is_floating_point

    def is_complex(self):
        return self.dtype.is_complex

    def item(self):
        if self._torch_a.size != 1:
            raise RuntimeError("a Tensor with %d elements cannot be converted to Scalar" % self._torch_a.size)
        return self._torch_a.reshape(()).item()

    def tolist(self):
        return self._torch_a.tolist()

    def numpy(self, force=False):
        # (a view of the data: changing its shape changes the array's, never the tensor's)
        return self._torch_a.view()

    def __array__(self, dtype=None, copy=None):
        a = self._torch_a
        if dtype is not None and np.dtype(dtype) != a.dtype:
            if copy is False:
                raise ValueError("Unable to avoid copy while creating an array as requested.\nIf using `np.array(obj, "
                                 "copy=False)` replace it with `np.asarray(obj)` to allow a copy when needed (no "
                                 "behavior change in NumPy 1.x).\nFor more details, see https://numpy.org/devdocs/"
                                 "numpy_2_0_migration_guide.html#adapting-to-changes-in-the-copy-keyword.")
            return a.astype(dtype)
        return a.copy() if copy else a.view()

    def __len__(self):
        if self._torch_a.ndim == 0:
            raise TypeError("len() of a 0-d tensor")
        return self._torch_a.shape[0]

    def __iter__(self):
        if self._torch_a.ndim == 0:
            raise TypeError("iteration over a 0-d tensor")
        return iter([self[i] for i in range(self._torch_a.shape[0])])

    def __getitem__(self, key):
        return _torch_view_of(self, _torch_index(self._torch_a, key))

    def __setitem__(self, key, value):
        d = self.dtype
        if isinstance(value, Tensor):
            v = value._torch_a
        elif isinstance(value, (_torch_bool, _torch_int, _torch_float, complex, np.number, np.bool_)):
            if not _torch_fits(d, value):
                _torch_overflow(d)
            v = _torch_cast(value, d)
        else:
            raise TypeError("can't assign a %s to a torch.%sTensor" % (
                "numpy.ndarray" if isinstance(value, np.ndarray) else type(value).__name__, _torch_TYPENAME[d.name]))
        _torch_index(self._torch_a, key, v, True)

    def __bool__(self):
        n = self._torch_a.size
        if n != 1:
            raise RuntimeError("Boolean value of Tensor with %s is ambiguous" % ("no values" if n == 0 else "more than one value"))
        return _torch_bool(self.item())

    def __float__(self):
        return _torch_float(self.item())

    def __int__(self):
        v = self.item()
        return _torch_int(v.real if isinstance(v, complex) else v)

    def __complex__(self):
        return complex(self.item())

    def __index__(self):
        if self.dtype.is_floating_point or self.dtype.is_complex or self._torch_a.size != 1:
            raise TypeError("only integer tensors of a single element can be converted to an index")
        return self.item().__index__()

    def round(self, *args, **kwargs):
        return _torch_wrap(_torch_round_new(self._torch_a, _torch_round_method_args("round", args, kwargs)))

    def round_(self, *args, **kwargs):
        decimals = _torch_round_method_args("round_", args, kwargs)
        a = self._torch_a
        _torch_written(a)
        a[...] = _torch_round(a, decimals)
        return self

    def __repr__(self):
        return _torch_repr(self._torch_a, self.dtype, get_default_dtype())

    __str__ = __repr__

    def _torch_bin(self, op, other, reverse=False):
        if not _torch_operand(other):
            if isinstance(other, np.unsignedinteger) and not reverse and op not in ("eq", "ne", "lt", "le", "gt", "ge"):
                # (an integer beyond int64 on the right: NumPy's operation on the tensor's array, as in PyTorch)
                return _torch_ops._torch_NP[op](self._torch_a, other)[()]
            if isinstance(other, np.unsignedinteger) and op == "truediv":
                # (on the left of a division: PyTorch multiplies the reciprocal by it)
                return ((1 / self)._torch_a * other)[()]
            return NotImplemented
        a, d = _torch_ops.binary(op, other, self, _torch_mod) if reverse else _torch_ops.binary(op, self, other, _torch_mod)
        return _torch_wrap(a)

    def __add__(self, o):
        return self._torch_bin("add", o)

    def __radd__(self, o):
        return self._torch_bin("add", o, True)

    def __sub__(self, o):
        return self._torch_bin("sub", o)

    def __rsub__(self, o):
        return self._torch_bin("sub", o, True)

    def __mul__(self, o):
        return self._torch_bin("mul", o)

    def __rmul__(self, o):
        return self._torch_bin("mul", o, True)

    def __truediv__(self, o):
        return self._torch_bin("truediv", o)

    def __rtruediv__(self, o):
        return self._torch_bin("truediv", o, True)

    def __floordiv__(self, o):
        return self._torch_bin("floordiv", o)

    def __rfloordiv__(self, o):
        return self._torch_bin("floordiv", o, True)

    def __mod__(self, o):
        return self._torch_bin("mod", o)

    def __rmod__(self, o):
        return self._torch_bin("mod", o, True)

    def __pow__(self, o):
        return self._torch_bin("pow", o)

    def __rpow__(self, o):
        return self._torch_bin("pow", o, True)

    def __and__(self, o):
        return self._torch_bin("and", o)

    def __or__(self, o):
        return self._torch_bin("or", o)

    def __xor__(self, o):
        return self._torch_bin("xor", o)

    def __rand__(self, o):
        return self._torch_bin("and", o, True)

    def __ror__(self, o):
        return self._torch_bin("or", o, True)

    def __rxor__(self, o):
        return self._torch_bin("xor", o, True)

    def __eq__(self, o):
        return self._torch_bin("eq", o)

    def __ne__(self, o):
        return self._torch_bin("ne", o)

    def __lt__(self, o):
        return self._torch_bin("lt", o)

    def __le__(self, o):
        return self._torch_bin("le", o)

    def __gt__(self, o):
        return self._torch_bin("gt", o)

    def __ge__(self, o):
        return self._torch_bin("ge", o)

    __hash__ = object.__hash__

    def __neg__(self):
        if self.dtype is bool:
            raise NotImplementedError("Negation, the `-` operator, on a bool tensor is not supported. If you are "
                                      "trying to invert a mask, use the `~` or `logical_not()` operator instead.")
        return _torch_wrap(-self._torch_a)

    def __pos__(self):
        return self

    def __abs__(self):
        if self.dtype is bool:
            raise NotImplementedError('"abs_cpu" not implemented for \'Bool\'')
        return _torch_wrap(np.abs(self._torch_a))

    def __invert__(self):
        if self.dtype.is_floating_point or self.dtype.is_complex:
            raise TypeError("~ (operator.invert) is only implemented on integer and Boolean-type tensors")
        return _torch_wrap(~self._torch_a)

    def _torch_inplace(self, op, o, alpha=_torch_ops.NO_ALPHA):
        t, d = self.dtype, _torch_ops.result_type((self, _torch_number(o)), _torch_mod)
        if op == "truediv" and not (d.is_floating_point or d.is_complex):
            d = get_default_dtype()
        if op != "sub" or bool not in (_torch_ops._torch_dt(self, _torch_mod), _torch_ops._torch_dt(o, _torch_mod)):
            # (binary's refusal of a bool in a subtraction comes first)
            _torch_written(self._torch_a)
            if isinstance(o, Tensor) and _torch_overlap(self, o):
                raise RuntimeError("unsupported operation: some elements of the input tensor and the written-to tensor refer "
                                   "to a single memory location. Please clone() the tensor before performing the operation.")
            if (d.is_complex and not t.is_complex) or (d.is_floating_point and not (t.is_floating_point or t.is_complex)) \
                    or (t is bool and d is not bool):
                raise RuntimeError("result type %s can't be cast to the desired output type %s"
                                   % (_torch_TYPENAME[d.name], _torch_TYPENAME[t.name]))
        a = _torch_ops.binary(op, self, o, _torch_mod, alpha)[0]
        if a.shape != self._torch_a.shape:
            raise RuntimeError("output with shape [%s] doesn't match the broadcast shape [%s]"
                               % (", ".join(str(n) for n in self._torch_a.shape), ", ".join(str(n) for n in a.shape)))
        self._torch_a[...] = a
        return self

    def add_(self, o, alpha=_torch_ops.NO_ALPHA):
        return self._torch_inplace("add", o, alpha)

    def sub_(self, o, alpha=_torch_ops.NO_ALPHA):
        return self._torch_inplace("sub", o, alpha)

    def mul_(self, o):
        return self._torch_inplace("mul", o)

    def div_(self, o):
        return self._torch_inplace("truediv", o)

    __iadd__, __isub__, __imul__, __itruediv__ = [_torch_iop(op) for op in ("add", "sub", "mul", "truediv")]
    __ifloordiv__, __imod__, __ipow__ = [_torch_iop(op) for op in ("floordiv", "mod", "pow")]
    __iand__, __ior__, __ixor__ = [_torch_iop(op) for op in ("and", "or", "xor")]

    def add(self, o, alpha=_torch_ops.NO_ALPHA):
        return _torch_wrap(_torch_ops.binary("add", self, o, _torch_mod, alpha)[0])

    def sub(self, o, alpha=_torch_ops.NO_ALPHA):
        return _torch_wrap(_torch_ops.binary("sub", self, o, _torch_mod, alpha)[0])

    def mul(self, o):
        return self * o

    def div(self, o):
        return self / o

    def pow(self, o):
        return self ** o

    def abs(self):
        return self.__abs__()

    def neg(self):
        return -self

    def to(self, *args, dtype=None, device=None, copy=False, non_blocking=False):
        # (to(dtype), to(device), to(device, dtype), to(tensor): the other's dtype; device given by keyword too)
        for a in args:
            if isinstance(a, Tensor):
                dtype = a.dtype
            elif isinstance(a, _torch_DTYPE):
                dtype = a
            else:
                _torch_check(a, False)
        if device is not None:
            _torch_check(device, False)
        if dtype is None or dtype is self.dtype:
            return _torch_wrap(self._torch_a.copy()) if copy else self
        return _torch_wrap(self._torch_a.astype(dtype._torch_np))

    def type(self, dtype=None):
        return "torch." + _torch_TYPENAME[self.dtype.name] + "Tensor" if dtype is None else self.to(dtype)

    def float(self):
        return self.to(float32)

    def double(self):
        return self.to(float64)

    def long(self):
        return self.to(int64)

    def int(self):
        return self.to(int32)

    def bool(self):
        return self.to(bool)

    def clone(self):
        return _torch_wrap(self._torch_a.copy())

    def __format__(self, spec):
        if self._torch_a.ndim == 0:
            return format(self.item(), spec)
        if spec:
            raise TypeError("unsupported format string passed to Tensor.__format__")
        return repr(self)

    def nonzero(self, *args, as_tuple=False):
        if args:
            raise TypeError("nonzero() takes from 1 to 0 positional arguments but %d were given" % len(args))
        return nonzero(self, as_tuple=as_tuple)


def _torch_dim(d, n):
    m = _torch_max(n, 1)
    if not -m <= d < m:
        raise IndexError("Dimension out of range (expected to be in range of [%d, %d], but got %d)" % (-m, m - 1, d))
    return d % m


def _torch_mask_ndim(k):
    # (the number of axes a boolean mask, an array or a (nested) list of bools, indexes, 0 for a 0-d one (which adds an
    # axis, as True does) and all of an empty one's; None for any other index)
    if isinstance(k, list):
        try:
            k = np.asarray(k)
        except Exception:
            return None
    return k.ndim if isinstance(k, np.ndarray) and k.dtype == np.bool_ else None


def _torch_index(a, key, value=None, assign=False, inner=False):
    """a[key] as PyTorch indexes: integers (and 0-d integer tensors) select a view, as slices do (numpy would copy
    a scalar out); a negative step is refused; index tensors must be long, int, byte or bool, a byte tensor being a
    mask; and PyTorch's wording for its errors."""
    # (a list shorter than 32 holding a sequence, tensor, array, None, Ellipsis or slice is a tuple, as in PyTorch)
    if isinstance(key, list) and len(key) < 32 and _torch_any(
            k is None or k is Ellipsis or isinstance(k, (list, tuple, slice, Tensor, np.ndarray)) for k in key):
        key = tuple(key)
    key = key if isinstance(key, tuple) else (key,)
    items, ints, tens = [], [], set()
    for k in key:
        # (a tuple inside the key is a sequence of indices, as a list is: x[[0, (1, 2)]] and x[:, (0, 8)])
        if isinstance(k, tuple):
            k = list(k)
        if isinstance(k, Tensor):
            d = k.dtype
            if d not in (int64, int32, uint8, bool):
                raise IndexError("tensors used as indices must be long, int, byte or bool tensors")
            if d is uint8:
                k = _torch_wrap(k._torch_a.astype(np.bool_))
                d = bool
            if d is not bool and k.dim() == 0:
                k = k.item()
            else:
                tens.add(len(items))
                items.append(k._torch_a)
                continue
        if isinstance(k, slice) and k.step is not None and k.step.__index__() <= 0:
            if k.step.__index__() == 0:
                raise ValueError("slice step cannot be zero")
            raise ValueError("step must be greater than zero")
        if type(k) is not _torch_bool and isinstance(k, (_torch_int, np.integer)):
            ints.append(len(items))
        items.append(k)
    # (the axis each item indexes, and the result's axis for each kept one)
    nd = a.ndim
    consumed = 0
    for k in items:
        if k is None or k is Ellipsis:
            continue
        consumed += k.ndim if isinstance(k, np.ndarray) and k.dtype == np.bool_ else type(k) is not _torch_bool
    # (a 0-d NumPy bool counts in PyTorch's check as an index, though it indexes no axis: x[-2, :, np.array(True)] on a
    # 2-d tensor is refused; a 0-d bool tensor and True don't count; inner: the rest of a key, checked whole already)
    npb = len([k for i, k in enumerate(items) if i not in tens and isinstance(k, np.ndarray)
               and k.dtype == np.bool_ and k.ndim == 0])
    if consumed + (0 if inner else npb) > nd:
        raise IndexError("too many indices for tensor of dimension %d" % nd)
    if npb and not inner and len([k for k in items if k is Ellipsis]) == 1:
        # (and its ... covers one axis fewer: x[0, ..., np.array(True)] of a 2-d tensor is x[0, np.array(True)])
        e = next(i for i, k in enumerate(items) if k is Ellipsis)
        n = nd - consumed - npb
        items = items[:e] + [slice(None)] * n + items[e + 1:]
        ints = [i if i < e else i + n - 1 for i in ints]
        tens = {i if i < e else i + n - 1 for i in tens}
        consumed += n
    # (PyTorch selects each integer first, a view, then indexes with the rest: x[0, :, (0, 2)] on a 3-d tensor keeps
    # the slice's axis first, where numpy, the integer counting as an advanced index, would put the broadcast axis
    # first; a 0-d bool, True or a tensor's or NumPy's, is one of the rest, an index of no axis: x[keep, 1] with keep a
    # 0-d True is [[3, 4]] of [[1, 2], [3, 4]], and x[-1, :, True] keeps the slice's axis first)
    if ints and _torch_any(isinstance(k, (np.ndarray, list)) or type(k) is _torch_bool for k in items):
        first, rest = [], []
        for i, k in enumerate(items):
            if i in ints:
                first.append(k)
                continue
            if k is None or k is Ellipsis:
                first.append(k)
            elif isinstance(k, (np.ndarray, list)) and _torch_mask_ndim(k) is not None:
                # (a mask, an array or a list of bools, indexes as many axes as it has: [[True, False], [False, True]])
                first.extend([slice(None)] * _torch_mask_ndim(k))
            elif type(k) is not _torch_bool:
                first.append(slice(None))
            rest.append(slice(None) if k is None else k)
        return _torch_index(_torch_index(a, tuple(first)), tuple(rest), value, assign, inner=True)
    if not ints and _torch_all_ellipsis(items):
        if assign:
            a[...] = value
            return None
        return a.view()
    # (a bool scalar adds an axis, as None does, with numpy's meaning: the general path, whose writes go through)
    if not ints or _torch_any(isinstance(k, (np.ndarray, list)) or type(k) is _torch_bool for k in items):
        try:
            # (every mask's shape is the shape of the axes it indexes, as PyTorch checks: an empty [2, 0] mask too)
            axis = 0
            for k in items:
                if k is Ellipsis:
                    axis += nd - consumed
                    continue
                if k is None or type(k) is _torch_bool:
                    continue
                mn = _torch_mask_ndim(k) if isinstance(k, (np.ndarray, list)) else None
                if mn is None:
                    axis += 1
                    continue
                m = np.asarray(k)
                for i, ms in enumerate(m.shape):
                    if axis + i >= nd or ms != a.shape[axis + i]:
                        raise IndexError("The shape of the mask [%s] at index %d does not match the shape of the "
                                         "indexed tensor [%s] at index %d" % (", ".join(str(x) for x in m.shape), i,
                                                                             ", ".join(str(x) for x in a.shape), axis + i))
                axis += mn
            if assign:
                a[tuple(items)] = value
                return None
            return a[tuple(items)]
        except IndexError as e:
            if assign and " is out of bounds " in str(e):
                _torch_put_prefix(a, items, value)
            raise IndexError(str(e).replace(" for axis ", " for dimension ")) from None
    # (integers as one-element slices, the result reshaped without their axes: a view)
    out, drop, axis, pos = [], [], 0, 0
    for i, k in enumerate(items):
        if k is Ellipsis:
            n = nd - consumed
            axis, pos = axis + n, pos + n
            out.append(k)
        elif k is None:
            out.append(k)
            pos += 1
        elif i in ints:
            size = a.shape[axis]
            j = k.__index__()
            if not -size <= j < size:
                raise IndexError("index %d is out of bounds for dimension %d with size %d" % (j, axis, size))
            j %= size
            out.append(slice(j, j + 1))
            drop.append(pos)
            axis, pos = axis + 1, pos + 1
        else:
            out.append(k)
            axis, pos = axis + 1, pos + 1
    r = a[tuple(out)]
    r = r.reshape(tuple(n for p, n in enumerate(r.shape) if p not in drop))
    if assign:
        r[...] = value
        return None
    return r


def _torch_root(x):
    while isinstance(x.base, np.ndarray):
        x = x.base
    return x


def _torch_put_prefix(a, items, value):
    """numpy checks every index before it writes, but PyTorch's CPU index_put_ writes the elements in its iteration
    order up to the first out-of-bounds index, then raises: x = torch.tensor([1, 2, 3]); x[[0, 8]] = 5 leaves
    [5, 2, 3].  Write that prefix.  The order is TensorIterator's, as observed from PyTorch 2.15 (one thread; with
    more, PyTorch splits a large write into chunks that each stop at their own bad index): the result's C order,
    its dimensions insertion-sorted by the strides of the destination, the value and the index tensors (a broadcast
    0 stride decides nothing), the smallest innermost.  Nothing is written where PyTorch refuses before it writes: a
    value of another dtype or shape, an operand sharing the destination's memory (here: any view of the same array),
    an index with a negative stride, an out-of-bounds integer, a mask of the wrong shape, indices that don't
    broadcast."""
    v = np.asarray(value)
    root = _torch_root(a)
    if v.dtype != a.dtype or _torch_root(v) is root:
        return
    # (PyTorch applies integers and bool scalars first, as select and unsqueeze: so does the view b; a True then
    # indexes its new axis with [0], a False selects nothing)
    nd = a.ndim
    width = nd
    for k in items:
        if isinstance(k, np.ndarray) and (_torch_root(k) is root or _torch_any(s < 0 for s in k.strides)):
            return
        if isinstance(k, np.ndarray) and k.dtype == np.bool_:
            width -= k.ndim
        elif k is not None and k is not Ellipsis and type(k) is not _torch_bool and not isinstance(k, np.bool_):
            width -= 1
    view, rest, axis, ells = [], [], 0, 0
    for k in items:
        if k is None:
            rest.append(k)
        elif k is Ellipsis:
            view.append(k)
            rest.append(k)
            axis += width
            ells += 1
        elif type(k) is _torch_bool or isinstance(k, np.bool_) or (isinstance(k, np.ndarray) and k.dtype == np.bool_
                                                                    and k.ndim == 0):
            if not k:
                return
            view.append(None)
            rest.append(np.zeros(1, np.intp))
        elif isinstance(k, (_torch_int, np.integer)):
            n = a.shape[axis] if axis < nd else 0
            if not -n <= k < n:
                return
            view.append(k)
            axis += 1
        else:
            if isinstance(k, list):
                k = np.asarray(k)
                if k.dtype.kind not in "iub":
                    return
            w = k.ndim if isinstance(k, np.ndarray) and k.dtype == np.bool_ else 1
            view += [slice(None)] * w
            rest.append(k)
            axis += w
    if ells > 1 or axis > nd:
        return
    b = a[tuple(view)]
    nd = b.ndim
    norm, adv, axis = [], [], 0
    for k in rest:
        if k is None or isinstance(k, slice):
            norm.append(k)
            axis += k is not None
            continue
        if k is Ellipsis:
            norm.append(k)
            axis += width
            continue
        if k.dtype == np.bool_:
            if k.shape != b.shape[axis:axis + k.ndim]:
                return
            ks = k.nonzero()
        else:
            ks = (k,)
        for j in ks:
            adv.append((len(norm), j, axis))
            norm.append(j)
            axis += 1
    if not adv or axis > nd:
        return
    norm += [slice(None)] * (nd - axis)
    try:
        bshape = np.broadcast_shapes(*(j.shape for _, j, _ in adv))
    except ValueError:
        return
    nb = _torch_math.prod(bshape)
    bad = np.zeros(bshape, np.bool_)
    clipped, zeros = list(norm), list(norm)
    for p, j, ax in adv:
        n = b.shape[ax]
        if n == 0:
            return
        out = (j < -n) | (j >= n)
        bad |= out
        clipped[p] = np.where(out, 0, j)
        zeros[p] = np.zeros(bshape, np.intp)
    # (each result element's flat position in the broadcast index shape, its destination, and the value it gets)
    p0, ax0 = adv[0][0], adv[0][2]
    aux_shape = list(b.shape)
    for _, _, ax in adv:
        aux_shape[ax] = 1
    aux_shape[ax0] = nb
    ids = list(zeros)
    ids[p0] = np.arange(nb).reshape(bshape)
    at = np.broadcast_to(np.arange(nb).reshape([nb if i == ax0 else 1 for i in range(nd)]), aux_shape)[tuple(ids)]
    rshape = at.shape
    if at.size == 0 or not bad.any():
        return
    dest = np.arange(b.size).reshape(b.shape)[tuple(clipped)]
    # (PyTorch drops a value's leading length-1 dimensions)
    while v.ndim > len(rshape) and v.shape[0] == 1:
        v = v[0]
    try:
        vals = np.broadcast_to(v, rshape)
    except ValueError:
        return

    def strides(off):
        # (an operand's strides over the result, from its byte offsets; 0 along a length-1 dimension)
        z = (0,) * off.ndim
        return [off[z[:d] + (1,) + z[d + 1:]] - off[z] if off.shape[d] > 1 else 0 for d in range(off.ndim)]

    def offsets(shape, st):
        o = np.zeros(shape, np.int64)
        for d, (n, s) in enumerate(zip(shape, st)):
            o = o + (np.arange(n) * s).reshape([n if i == d else 1 for i in range(len(shape))])
        return o

    # (the destination's strides as PyTorch's view has them: a slice's, a None's unsqueeze's (the next dimension's
    # extent), 0 along the indexed dimensions, which go first or where the first index is, as numpy puts them)
    first = [np.zeros((2,) + (1,) * (len(bshape) - 1), np.intp) if p == p0 else np.zeros((1,) * len(bshape), np.intp)
             for p, _, _ in adv]
    probe = [slice(None) if isinstance(k, slice) else k for k in norm]
    for (p, _, _), j in zip(adv, first):
        probe[p] = j
    start = list(np.zeros((1,) * nd)[tuple(probe)].shape).index(2)
    dst, ax = [], 0
    for i, k in enumerate(norm):
        if k is None:
            dst.append(b.shape[ax] * b.strides[ax] if ax < nd else b.itemsize)
        elif k is Ellipsis:
            dst += b.strides[ax:ax + width]
            ax += width
        elif isinstance(k, slice):
            dst.append(b.strides[ax] * k.indices(b.shape[ax])[2])
            ax += 1
        else:
            ax += 1
    dst[start:start] = [0] * len(bshape)
    # (the value's as TensorIterator broadcasts it: 0 along a new or a broadcast dimension, its own elsewhere)
    vs = [0] * (len(rshape) - v.ndim) + [0 if n == 1 and m != 1 else s for n, m, s in
                                         zip(v.shape, rshape[len(rshape) - v.ndim:], v.strides)]
    ops = [dst, vs]
    for _, j, _ in adv:
        j = np.broadcast_to(j, bshape)
        ops.append(strides(offsets(j.shape, j.strides).ravel()[at]))

    def order(d0, d1):
        for st in ops:
            s0, s1 = st[d0], st[d1]
            if s0 == 0 or s1 == 0:
                continue
            if s0 != s1:
                return 1 if s0 > s1 else -1
            if rshape[d0] > rshape[d1]:
                return 1
        return 0

    perm = list(range(len(rshape)))[::-1]
    for i in range(1, len(perm)):
        d1 = i
        for d0 in range(i - 1, -1, -1):
            c = order(perm[d0], perm[d1])
            if c > 0:
                perm[d0], perm[d1] = perm[d1], perm[d0]
                d1 = d0
            elif c < 0:
                break
    outer = perm[::-1]
    seq_bad = np.transpose(bad.ravel()[at], outer).ravel()
    first = _torch_int(np.argmax(seq_bad))
    if first == 0:
        return
    dest = np.transpose(dest, outer).ravel()[:first]
    vals = np.transpose(vals, outer).ravel()[:first]
    # (a destination written twice keeps its last value, as in PyTorch's serial loop)
    _, last = np.unique(dest[::-1], return_index=True)
    keep = first - 1 - last
    flat, coords = dest[keep], []
    for n in b.shape[::-1]:
        flat, i = flat // n, flat % n
        coords.append(i)
    b[tuple(coords[::-1])] = vals[keep]


def _torch_all_ellipsis(items):
    for k in items:
        if k is not Ellipsis:
            return False
    return True


def _torch_wrap(a):
    t = object.__new__(Tensor)
    t._torch_a = np.asarray(a)
    return t


def _torch_view_of(src, a):
    # (a tensor of a, sharing src's storage when a views it: a from_numpy storage's bound goes with it)
    t = _torch_wrap(a)
    t._torch_np = src._torch_np
    return t


def _torch_size(size, fn):
    if len(size) == 1 and isinstance(size[0], (list, tuple)):
        size = size[0]
    out = tuple(n.__index__() for n in size)
    if _torch_any(n < 0 for n in out):
        raise RuntimeError("%s: Dimension size must be non-negative." % fn)
    return out


def _torch_check_np(a):
    if _torch_any(s < 0 for s in a.strides):
        raise ValueError("At least one stride in the given numpy array is negative, and tensors with negative strides "
                         "are not currently supported. (You can probably work around this by making a copy of your "
                         "array  with array.copy().) ")
    return _torch_of_np(a.dtype)


def tensor(data, dtype=None, device=None, requires_grad=False, pin_memory=False):
    _torch_dtype_arg(dtype, "tensor")
    _torch_check(device, requires_grad, pin_memory)
    if isinstance(data, np.ndarray):
        d = dtype or _torch_check_np(data)
        return _torch_wrap(np.array(data, dtype=d._torch_np))
    if isinstance(data, Tensor):
        return _torch_wrap(np.array(data._torch_a, dtype=(dtype or data.dtype)._torch_np))
    shape, found = [], []
    _torch_scan(data, 0, shape, found)
    d = dtype or _torch_infer(found)
    raw = _torch_plain(data)
    if dtype is not None:
        _torch_check_values(raw, d)
    if not shape or 0 not in shape:
        a = np.array(raw).astype(d._torch_np) if d._torch_kind in "ub" else np.array(raw, dtype=d._torch_np)
    else:
        a = np.zeros(shape, dtype=d._torch_np)
    return _torch_wrap(a)


def _torch_check_values(raw, d):
    # (each Python number given an explicit dtype: PyTorch's errors for one it can't hold)
    if isinstance(raw, list):
        for x in raw:
            _torch_check_values(x, d)
        return
    if isinstance(raw, complex) and not d.is_complex and d is not bool:
        raise TypeError("must be real number, not complex")
    # (here PyTorch doesn't range-check float32 and complex64: 1e40 is inf)
    if d is not float32 and d is not complex64 and not _torch_fits(d, raw):
        _torch_overflow(d, short=True)


def as_tensor(data, dtype=None, device=None):
    _torch_dtype_arg(dtype, "as_tensor")
    _torch_check(device, False)
    if isinstance(data, Tensor) and (dtype is None or dtype is data.dtype):
        return data
    if isinstance(data, np.ndarray) and (dtype is None or dtype._torch_np == data.dtype):
        return from_numpy(data)
    return tensor(data, dtype=dtype, device=device)


def from_numpy(a):
    if not isinstance(a, np.ndarray):
        raise TypeError("expected np.ndarray (got %s)" % type(a).__name__)
    _torch_check_np(a)
    # (its storage is the array given, never more of the array that array views: a slice n[:2] of n is a storage of
    # 2 elements, which out= may not grow into n's next elements, as PyTorch's storage of a NumPy array is that
    # array and is not resizable; recorded by the root array and the slice's range in its flat data)
    s = _torch_storage(a) if a.size else None
    # (a view: the array's later shape changes are its own)
    t = _torch_wrap(a.view())
    if s is not None:
        # (the storage runs from the first element to the last, strides included: n[::2] of 4 elements spans 3)
        r = a if a.base is None else a.base
        t._torch_np = (r, s[1], s[1] + 1 + _torch_sum((d - 1) * (st // a.itemsize) for d, st in zip(a.shape, a.strides)))
    return t


def is_tensor(obj):
    return isinstance(obj, Tensor)


def numel(t):
    return t.numel()


def _torch_out_dtype(out, dtype, fn):
    # (a factory's out=: a tensor whose dtype is the result's, which an explicit dtype must match)
    if not isinstance(out, Tensor):
        raise TypeError("%s(): argument 'out' must be Tensor, not %s" % (fn, _torch_argtype(out)))
    if dtype is not None and dtype is not out.dtype:
        raise RuntimeError("dtype %s does not match dtype of out parameter (%s)"
                           % (_torch_TYPENAME[dtype._torch_name], _torch_TYPENAME[out.dtype._torch_name]))
    return out.dtype


def _torch_storage(o):
    # (o's storage, as PyTorch's tensors share one: the flat data of the array o views, and the index in it of o's
    # first element; None when that can't be told)
    r = o if o.base is None else o.base
    if not isinstance(r, np.ndarray) or not r.flags.c_contiguous or r.dtype != o.dtype:
        return None
    flat = r.reshape(-1)
    if o is r:
        return flat, 0
    return None if o.size == 0 else (flat, _torch_at(o, flat))


def _torch_at(o, flat):
    # (Sagebrush's numpy has no data pointers: o's first element is changed for a moment and found in the flat data)
    k = (0,) * o.ndim
    old = np.array(o[k])
    new = 0 if old != 0 else 1
    before = flat == new
    o[k] = new
    at = np.flatnonzero((flat == new) & ~before)
    o[k] = old
    return at[0].item()


def _torch_into(out, shape, a=None):
    # (out resized in place to the result's shape, as PyTorch does, then a written into it; out returned)
    o = out._torch_a
    if o.shape != shape:
        n = _torch_math.prod(shape)
        s = _torch_storage(o)
        # (out's from_numpy storage, made by from_numpy for out or the tensor out views, if o still lies in it)
        b = out._torch_np
        limit = b[2] if b is not None and s is not None and (o if o.base is None else o.base) is b[0] \
            and b[1] <= s[1] < b[2] else None
        if limit is not None and s[1] + n > limit:
            # (past the NumPy array's own storage, which is not resizable: PyTorch's error, nothing changed)
            raise RuntimeError("Trying to resize storage that is not resizable")
        if s is not None and s[1] + n <= (s[0].size if limit is None else limit):
            # (a result that fits out's storage: contiguous from out's first element, where out's views, its base
            # and its NumPy array see it, as PyTorch keeps the storage)
            o = s[0][s[1]:s[1] + n].reshape(shape)
        elif o.base is None:
            # (a larger one in new data that starts with out's, as PyTorch grows out's storage; views of out taken
            # before keep the old data, where PyTorch's share the grown storage)
            g = np.zeros(n, dtype=o.dtype)
            m = _torch_min(n, o.size)
            g[:m] = o.reshape(-1)[:m]
            o = g.reshape(shape)
        else:
            _torch_refuse("out= a view or a NumPy array's tensor that the result doesn't fit (resizing its storage)")
        out._torch_a = o
    if a is not None:
        o[...] = a
    return out


def _torch_typename(x):
    # (as PyTorch's argument errors name a type: a builtin by its name, another by module and name)
    t = type(x)
    return t.__name__ if t.__module__ == "builtins" else t.__module__ + "." + t.__qualname__


def nonzero(input, *, as_tuple=False):
    """The indices of input's nonzero elements (NaN is nonzero), as int64: one row per element, or with as_tuple one
    tensor per dimension (a 0-d input as a 1-d one, as PyTorch)."""
    if not isinstance(input, Tensor):
        raise TypeError("nonzero(): argument 'input' (position 1) must be Tensor, not %s" % _torch_typename(input))
    if not isinstance(as_tuple, _torch_bool):
        raise TypeError("nonzero(): argument 'as_tuple' must be bool, not %s" % _torch_typename(as_tuple))
    if input.dtype in (uint16, uint32, uint64):
        raise NotImplementedError("\"nonzero_count_cpu\" not implemented for '%s'" % _torch_TYPENAME[input.dtype.name])
    a = input._torch_a
    idx = np.nonzero(np.atleast_1d(a))
    if as_tuple:
        return tuple(_torch_wrap(i.astype(np.int64)) for i in idx)
    # (one row per nonzero element, of a.ndim columns: a 0-d input's are (1, 0) or (0, 0); column-major, as
    # PyTorch lays out the result: the transpose of the (ndim, n) coordinates)
    return _torch_wrap(np.array(idx[:a.ndim], dtype=np.int64).reshape(a.ndim, len(idx[0])).T)


_torch_WHERE_SIGS = ((("condition", "self", "other"), "(Tensor condition, Number self, Tensor other)"),
                     (("condition", "input", "other"), "(Tensor condition, Tensor input, Number other)"),
                     (("condition", "self", "other"), "(Tensor condition, Number self, Number other)"))


def _torch_where_error(args, kwargs):
    # (PyTorch's message for no matching overload: the arguments' types, its keywords last first (after a ", " each
    # when there's no positional one); and under each three-argument overload that the count fits, the keywords it
    # doesn't have or has already taken by position)
    def name(x):
        return "Tensor" if isinstance(x, Tensor) else _torch_typename(x)
    pos = [name(x) for x in args]
    kw = ["%s=%s" % (k, name(x)) for k, x in reversed(list(kwargs.items()))]
    got = ", ".join(pos + kw) if pos else "".join(k + ", " for k in kw)
    lines = ["where() received an invalid combination of arguments - got (%s), but expected one of:" % got,
             " * (Tensor condition)",
             " * (Tensor condition, Tensor input, Tensor other, *, Tensor out = None)"]
    for sig, text in _torch_WHERE_SIGS:
        lines.append(" * " + text)
        bad = [k for k in reversed(list(kwargs)) if k not in sig or sig.index(k) < len(args)]
        if len(args) + len(kwargs) == 3 and bad:
            lines.append("      didn't match because some of the keywords were incorrect: " + ", ".join(bad))
    return TypeError("\n".join(lines) + "\n")


def where(*args, **kwargs):
    """torch.where(condition): nonzero(condition, as_tuple=True); torch.where(condition, input, other): input where
    condition is True, else other."""
    if not args and "condition" not in kwargs and kwargs:
        raise TypeError('where() missing 1 required positional arguments: "condition"')
    if len(args) + len(kwargs) == 1 and (args or "condition" in kwargs):
        condition = args[0] if args else kwargs["condition"]
        if not isinstance(condition, Tensor):
            raise TypeError("where(): argument 'condition' (position 1) must be Tensor, not %s"
                            % _torch_typename(condition))
        return nonzero(condition, as_tuple=True)
    if len(args) > 3:
        raise TypeError("where() takes 3 positional arguments but %d were given" % len(args))
    # (the three-argument form, its second argument also by the name self, with or without out)
    names = ("condition", "input", "other")[:len(args)]
    given = {"input" if k == "self" else k for k in kwargs}
    if (len(args) + len(given - {"out"}) == 3 and len(given) == len(kwargs) and not set(names) & given
            and set(names) | given <= {"condition", "input", "other", "out"}):
        if "out" in kwargs:
            _torch_refuse("torch.where's out=")
        kw = {"input" if k == "self" else k: v for k, v in kwargs.items()}
        full = dict(zip(("condition", "input", "other"), args), **kw)
        return _torch_where3(full["condition"], full["input"], full["other"])
    raise _torch_where_error(args, kwargs)


def _torch_fill(size, fill, dtype, device, requires_grad, fn, out=None):
    _torch_dtype_arg(dtype, fn)
    _torch_check(device, requires_grad)
    d = (dtype or get_default_dtype()) if out is None else _torch_out_dtype(out, dtype, fn)
    shape = _torch_size(size, fn)
    if out is not None and fn == "empty":
        # (empty leaves out's data as it is)
        return _torch_into(out, shape)
    a = np.full(shape, _torch_cast(fill, d), dtype=d._torch_np)
    return _torch_wrap(a) if out is None else _torch_into(out, shape, a)


def _torch_sizes(size, kw, fn):
    for k in kw:
        if k != "size":
            raise TypeError("%s() got an unexpected keyword argument '%s'" % (fn, k))
    kw = kw.get("size")
    if kw is not None:
        if size:
            raise TypeError("%s() got multiple values for argument 'size'" % fn)
        size = (kw,)
    if not size:
        raise TypeError('%s() missing 1 required positional arguments: "size"' % fn)
    return size


def zeros(*size, out=None, dtype=None, device=None, requires_grad=False, **kw):
    return _torch_fill(_torch_sizes(size, kw, "zeros"), 0, dtype, device, requires_grad, "zeros", out)


def ones(*size, out=None, dtype=None, device=None, requires_grad=False, **kw):
    return _torch_fill(_torch_sizes(size, kw, "ones"), 1, dtype, device, requires_grad, "ones", out)


def empty(*size, out=None, dtype=None, device=None, requires_grad=False, **kw):
    return _torch_fill(_torch_sizes(size, kw, "empty"), 0, dtype, device, requires_grad, "empty", out)


def _torch_fill_number(fill_value, fn):
    fill_value = fill_value.item() if isinstance(fill_value, Tensor) and fill_value.dim() == 0 else _torch_number(fill_value)
    if _torch_scalar_dtype(fill_value) is None:
        raise TypeError("%s(): argument 'fill_value' (position 2) must be Number, not %s" % (fn, type(fill_value).__name__))
    return fill_value


def _torch_fill_value(fill_value, d, fn):
    fill_value = _torch_fill_number(fill_value, fn)
    if not _torch_fits(d, fill_value):
        _torch_overflow(d)
    return fill_value


def full(size, fill_value, dtype=None, device=None, requires_grad=False, *, out=None):
    if not isinstance(size, (list, tuple)):
        raise TypeError("full(): argument 'size' (position 1) must be tuple of ints, not %s" % type(size).__name__)
    # (PyTorch's order: the fill's type, then dtype's and out's, out's dtype, out resized, then the fill's range)
    v = fill_value = _torch_fill_number(fill_value, "full")
    _torch_dtype_arg(dtype, "full")
    # (into out=, the fill in out's dtype)
    d = (dtype or _torch_scalar_dtype(v) or get_default_dtype()) if out is None else _torch_out_dtype(out, dtype, "full")
    if out is not None:
        _torch_check(device, requires_grad)
        _torch_into(out, _torch_size((size,), "full"))
    return _torch_fill((size,), _torch_fill_value(fill_value, d, "full"), d, device, requires_grad, "full", out)


def zeros_like(t, dtype=None, device=None, requires_grad=False):
    return _torch_fill((t.shape,), 0, dtype or t.dtype, device, requires_grad, "zeros_like")


def ones_like(t, dtype=None, device=None, requires_grad=False):
    return _torch_fill((t.shape,), 1, dtype or t.dtype, device, requires_grad, "ones_like")


def empty_like(t, dtype=None, device=None, requires_grad=False):
    return _torch_fill((t.shape,), 0, dtype or t.dtype, device, requires_grad, "empty_like")


def full_like(t, fill_value, dtype=None, device=None, requires_grad=False):
    d = dtype or t.dtype
    return _torch_fill((t.shape,), _torch_fill_value(fill_value, d, "full_like"), d, device, requires_grad, "full_like")


def _torch_argtype(x):
    t = type(x)
    return t.__name__ if t.__module__ == "builtins" or t is Tensor else t.__module__ + "." + t.__qualname__


def eye(n, m=None, dtype=None, device=None, requires_grad=False, *, out=None):
    if out is not None and not isinstance(out, Tensor):
        # (PyTorch's error for eye's two overloads: the arguments' types, the keywords last given first)
        got = [_torch_argtype(n)] + ([] if m is None else [_torch_argtype(m)])
        got += ["%s=%s" % (k, _torch_argtype(x)) for k, x in (("requires_grad", requires_grad or None), ("device", device),
                                                              ("dtype", dtype), ("out", out)) if x is not None]
        tail = ("*, Tensor out = None, torch.dtype dtype = None, torch.layout layout = None, torch.device device = None, "
                "bool pin_memory = False, bool requires_grad = False)")
        raise TypeError("eye() received an invalid combination of arguments - got (%s), but expected one of:\n"
                        " * (int n, %s\n * (int n, int m, %s\n" % (", ".join(got), tail, tail))
    _torch_dtype_arg(dtype, "eye")
    _torch_check(device, requires_grad)
    d = (dtype or get_default_dtype()) if out is None else _torch_out_dtype(out, dtype, "eye")
    a = np.eye(n, n if m is None else m, dtype=d._torch_np)
    return _torch_wrap(a) if out is None else _torch_into(out, a.shape, a)


def _torch_type_name(x):
    t = type(x)
    return t.__name__ if t.__module__ in ("builtins", "torch") else t.__module__ + "." + t.__name__


_torch_ROUND_FN = " * (Tensor input, *, Tensor out = None)\n * (Tensor input, *, int decimals, Tensor out = None)\n"


def _torch_mismatch(name, args, kwargs, overloads, detail=""):
    # (PyTorch's parser lists the positional arguments' types, then the keywords' in reverse order)
    got = [_torch_type_name(x) for x in args] + ["%s=%s" % (k, _torch_type_name(v)) for k, v in reversed(kwargs.items())]
    got = ", ".join(got) + (", " if kwargs and not args else "")
    return TypeError("%s() received an invalid combination of arguments - got (%s), but expected one of:\n%s%s"
                     % (name, got, overloads, detail))


def _torch_decimals(decimals, bad):
    """round's decimals as a Python int (None when not given): an int by its value (a subclass's __int__ or __index__
    aside), a NumPy integer, or a 0-d integer tensor, which must fit int64; a bool of any kind is refused."""
    if isinstance(decimals, Tensor) and decimals.dim() == 0 and decimals.dtype._torch_kind in "iu":
        k = decimals.item()
        if not -2 ** 63 <= k < 2 ** 63:
            raise RuntimeError("value cannot be converted to type int64_t without overflow")
        return k
    if type(decimals) is _torch_bool or isinstance(decimals, np.bool_) or not isinstance(decimals, (_torch_int, np.integer)):
        raise bad
    k = _torch_int.__index__(decimals) if isinstance(decimals, _torch_int) else decimals.__index__()
    if not -2 ** 63 <= k < 2 ** 63:
        raise ValueError("Overflow when unpacking long long")
    return k


def _torch_round_method_args(name, args, kwargs):
    """Tensor.round(*, decimals) and round_'s decimals, with PyTorch's errors for any other arguments."""
    unknown = [k for k in kwargs if k != "decimals"]
    if len(args) == 1 and not kwargs:
        raise TypeError("%s() takes from 1 to 0 positional arguments but 1 were given" % name)
    if unknown and not args and "decimals" not in kwargs:
        raise TypeError('%s() missing 1 required positional arguments: "decimals"' % name)
    if args or unknown:
        detail = ""
        if len(unknown) == 1 and not args:
            detail = "      didn't match because some of the keywords were incorrect: %s\n" % unknown[0]
        elif len(args) + len(kwargs) == 2 and args:
            marked = ["!%s!" % _torch_type_name(args[0])] + [_torch_type_name(x) for x in args[1:]]
            marked += ["%s=%s" % (k, _torch_type_name(v)) for k, v in reversed(kwargs.items())]
            detail = "      didn't match because some of the arguments have invalid types: (%s)\n" % ", ".join(marked)
        raise _torch_mismatch(name, args, kwargs, " * ()\n * (*, int decimals)\n", detail)
    if "decimals" not in kwargs:
        return None
    d = kwargs["decimals"]
    return _torch_decimals(d, TypeError("%s(): argument 'decimals' must be int, not %s" % (name, _torch_type_name(d))))


def _torch_round(a, decimals):
    """PyTorch's round(input, *, decimals): half to even in the input's dtype, as nearbyint(x * 10**d) / 10**d (or
    nearbyint(x / 10**-d) * 10**-d for a negative d), the power itself in that dtype, so that one it can't hold gives
    nan; an integer tensor is copied only when no decimals are given (None), and bool and complex tensors are
    refused."""
    d = _torch_of_np(a.dtype)
    if not d.is_floating_point:
        if decimals is None and d._torch_kind in "iu":
            return a
        raise NotImplementedError('"%s" not implemented for \'%s\'' % (
            "round_cpu" if decimals else "round_vml_cpu", _torch_TYPENAME[d.name]))
    if not decimals:
        return np.rint(a)
    try:
        p = 10.0 ** _torch_abs(decimals)
    except OverflowError:
        p = _torch_math.inf
    with np.errstate(all="ignore"):
        p = a.dtype.type(p)
        return np.rint(a * p) / p if decimals > 0 else np.rint(a / p) * p


def _torch_empty_like(a):
    """A new array of a's shape and dtype laid out as PyTorch lays out an elementwise result (torch.preserve_format;
    the order below was found by black-box runs of PyTorch 2.15): C order for a contiguous input, size-1 dimensions
    aside, and otherwise a's dimensions ordered by stride, the largest outermost.  The order is an insertion sort from
    the innermost dimension out, which keeps the order where it can't decide: a zero stride decides nothing, and of
    two equal strides the larger dimension goes outside."""
    n, sh, st = a.ndim, a.shape, a.strides
    exp, contiguous = a.itemsize, True
    for k in range(n - 1, -1, -1):
        if sh[k] != 1 and st[k] != exp:
            contiguous = False
        exp *= sh[k]
    if contiguous or a.size == 0:
        return np.empty(sh, dtype=a.dtype)

    def outside(d0, d1):
        # (1 when d0 goes outside d1, -1 when inside, 0 when undecided)
        if st[d0] == 0 or st[d1] == 0:
            return 0
        if st[d0] != st[d1]:
            return 1 if st[d0] > st[d1] else -1
        return 1 if sh[d0] > sh[d1] else 0

    perm = list(range(n - 1, -1, -1))
    for i in range(1, n):
        j = i
        for k in range(i - 1, -1, -1):
            c = outside(perm[k], perm[j])
            if c > 0:
                perm[k], perm[j] = perm[j], perm[k]
                j = k
            elif c < 0:
                break
    perm.reverse()
    return np.empty(tuple(sh[k] for k in perm), dtype=a.dtype).transpose(tuple(perm.index(k) for k in range(n)))


def _torch_round_new(a, decimals):
    out = _torch_empty_like(a)
    out[...] = _torch_round(a, decimals)
    return out


def round(*args, **kwargs):
    unknown = [k for k in kwargs if k not in ("input", "decimals", "out")]
    if unknown:
        if "decimals" in kwargs:
            raise TypeError("round() got an unexpected keyword argument '%s'" % unknown[0])
        if "out" in kwargs:
            raise TypeError('round() missing 1 required positional arguments: "decimals"')
        raise _torch_mismatch("round", args, kwargs, _torch_ROUND_FN)
    if len(args) > 2 or (len(args) == 2 and "decimals" in kwargs):
        raise TypeError("round() takes from 2 to 1 positional arguments but %d were given" % len(args))
    if not args and "input" not in kwargs:
        if kwargs:
            raise TypeError('round() missing 1 required positional arguments: "input"')
        raise _torch_mismatch("round", args, kwargs, _torch_ROUND_FN)
    if len(args) == 2 or (args and "input" in kwargs):
        raise _torch_mismatch("round", args, kwargs, _torch_ROUND_FN)
    input = args[0] if args else kwargs["input"]
    if not isinstance(input, Tensor):
        if len(args) + len(kwargs) > 1:
            raise _torch_mismatch("round", args, kwargs, _torch_ROUND_FN)
        raise TypeError("round(): argument 'input' (position 1) must be Tensor, not %s" % _torch_type_name(input))
    decimals = None
    if "decimals" in kwargs:
        d = kwargs["decimals"]
        # (with out= given, PyTorch reports the decimals overload's own error)
        bad = (TypeError("round(): argument 'decimals' must be int, not %s" % _torch_type_name(d)) if "out" in kwargs
               else _torch_mismatch("round", args, kwargs, _torch_ROUND_FN))
        decimals = _torch_decimals(d, bad)
    if kwargs.get("out") is not None:
        _torch_refuse("torch.round's out=")
    return _torch_wrap(_torch_round_new(input._torch_a, decimals))


class _torch_NoGrad:
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def __call__(self, f):
        return f


def no_grad(f=None):
    # (a context manager, or a decorator with or without the call)
    return f if callable(f) else _torch_NoGrad()


inference_mode = no_grad


def manual_seed(seed):
    _torch_refuse("torch.manual_seed (PyTorch's random streams)")


class _torch_Cuda:
    @staticmethod
    def is_available():
        return False

    @staticmethod
    def device_count():
        return 0


cuda = _torch_Cuda()

_torch_REFUSED = ("nn", "optim", "utils", "autograd", "distributions", "jit", "rand", "randn", "randint", "randperm", "normal", "bernoulli",
                  "multinomial", "rand_like", "randn_like", "randint_like", "seed", "initial_seed")


def _torch_refuse_method(name):
    def f(self, *args, **kwargs):
        _torch_refuse("Tensor." + name + " (PyTorch's random streams)")
    return f


Tensor.uniform_, Tensor.normal_, Tensor.random_, Tensor.bernoulli_, Tensor.exponential_ = (
    _torch_refuse_method(n) for n in ("uniform_", "normal_", "random_", "bernoulli_", "exponential_"))


def __getattr__(name):
    if name in _torch_REFUSED:
        _torch_refuse("torch." + name)
    raise AttributeError("module 'torch' has no attribute '%s'" % name)


def result_type(a, b):
    return _torch_ops.result_type((_torch_number(a), _torch_number(b)), _torch_mod)


def promote_types(a, b):
    return _torch_ops.promote(a, b, _torch_mod)


def _torch_t(x):
    return x if isinstance(x, Tensor) else tensor(x)


# (a number first is a number here too, not the tensor of its dtype)
def add(a, b, alpha=_torch_ops.NO_ALPHA):
    return _torch_wrap(_torch_ops.binary("add", a, b, _torch_mod, alpha)[0])


def sub(a, b, alpha=_torch_ops.NO_ALPHA):
    return _torch_wrap(_torch_ops.binary("sub", a, b, _torch_mod, alpha)[0])


def mul(a, b):
    return _torch_wrap(_torch_ops.binary("mul", a, b, _torch_mod)[0])


def div(a, b):
    return _torch_wrap(_torch_ops.binary("truediv", a, b, _torch_mod)[0])


def pow(a, b):
    return _torch_t(a) ** b if isinstance(a, Tensor) else a ** b


def neg(a):
    return -a


def abs(a):
    return a.abs()


def _torch_float_fn(f):
    def g(x):
        a, d = _torch_ops.unary_float(f, _torch_t(x), _torch_mod)
        return _torch_wrap(a)
    return g


exp, log, sqrt = _torch_float_fn(np.exp), _torch_float_fn(np.log), _torch_float_fn(np.sqrt)
sin, cos, tan, tanh = _torch_float_fn(np.sin), _torch_float_fn(np.cos), _torch_float_fn(np.tan), _torch_float_fn(np.tanh)
sigmoid = _torch_float_fn(lambda a: 1 / (1 + np.exp(-a)))
Tensor.exp, Tensor.log, Tensor.sqrt, Tensor.sin, Tensor.cos, Tensor.tan, Tensor.tanh, Tensor.sigmoid = \
    exp, log, sqrt, sin, cos, tan, tanh, sigmoid


def _torch_rounding(f, kernel, complex_msg):
    def g(x):
        d = x.dtype
        if d is bool:
            raise NotImplementedError('"%s" not implemented for \'Bool\'' % kernel)
        if d.is_complex:
            raise NotImplementedError(complex_msg)
        return _torch_wrap(f(x._torch_a) if d.is_floating_point else x._torch_a.copy())
    return g


floor = _torch_rounding(np.floor, "floor_vml_cpu", "floor is not supported for complex inputs")
ceil = _torch_rounding(np.ceil, "ceil_vml_cpu", "ceil is not supported for complex inputs")


def relu(x):
    # (x < 0 ? 0 : x, as PyTorch's: NaN and -0.0 kept)
    if x.dtype is bool:
        raise NotImplementedError("Boolean inputs not supported for relu")
    if x.dtype.is_complex:
        raise NotImplementedError("clamp is not supported for complex types")
    a = x._torch_a
    return _torch_wrap(np.where(a < 0, np.zeros_like(a), a))


# (round, with its decimals, is defined above, as are Tensor.round and round_)
Tensor.floor, Tensor.ceil, Tensor.relu = floor, ceil, relu


def maximum(a, b):
    if not isinstance(a, Tensor):
        raise TypeError("maximum(): argument 'input' (position 1) must be Tensor, not %s" % type(a).__name__)
    if not isinstance(b, Tensor):
        raise TypeError("maximum(): argument 'other' (position 2) must be Tensor, not %s" % type(b).__name__)
    return _torch_wrap(_torch_ops.binary("max", a, b, _torch_mod)[0])


def minimum(a, b):
    if not isinstance(a, Tensor):
        raise TypeError("minimum(): argument 'input' (position 1) must be Tensor, not %s" % type(a).__name__)
    if not isinstance(b, Tensor):
        raise TypeError("minimum(): argument 'other' (position 2) must be Tensor, not %s" % type(b).__name__)
    return _torch_wrap(_torch_ops.binary("min", a, b, _torch_mod)[0])


def clamp(x, min=None, max=None):
    # (in the dtype of x with its bounds, PyTorch's result_type; a bound compared before it is cast, so -1 bounds a
    # uint8 tensor below without wrapping)
    if min is None and max is None:
        raise RuntimeError("torch.clamp: At least one of 'min' or 'max' must not be None")
    if x.dtype.is_complex:
        raise NotImplementedError("clamp is not supported for complex types")
    min, max = [_torch_real(b) if x.dtype.is_floating_point else b for b in (_torch_number(min), _torch_number(max))]
    bounds = [b for b in (min, max) if b is not None]
    d = _torch_ops.result_type([x] + bounds, _torch_mod)
    if d.is_complex:
        raise NotImplementedError("clamp is not supported for complex types")
    tensors = _torch_any(isinstance(b, Tensor) for b in bounds)
    if d is bool and not (tensors and len(bounds) == 1):
        kernel = "clamp" if len(bounds) == 2 else "clamp_min" if max is None else "clamp_max"
        raise NotImplementedError('"%s_cpu" not implemented for \'Bool\'' % (kernel if tensors else kernel + "_scalar"))
    for b, name in ((min, "min"), (max, "max")):
        if isinstance(b, Tensor) and not b.dim() and d._torch_kind in "iu":
            # (the number it holds; PyTorch wraps it into the dtype instead, so that -1 bounds a uint8 as 255)
            b = b.item()
        if b is None or isinstance(b, Tensor):
            continue
        if d._torch_kind in "iu":
            # (a number beyond the dtype's range on the side where it bounds nothing is no bound)
            r = np.iinfo(d._torch_np)
            if b > r.max if name == "min" else b < r.min:
                raise RuntimeError("Clamp %s value %g is outside the representable range of %s"
                                   % (name, b, _torch_TYPENAME[d.name]))
        elif not _torch_fits(d, b) and not _torch_any(isinstance(v, _torch_float) and v != v for v in bounds):
            # (with a NaN bound the result is NaN whatever the other is)
            _torch_overflow(d)
    w = d._torch_np if d.is_floating_point else np.int64
    a = x._torch_a.astype(w)
    for b, op in ((min, "max"), (max, "min")):
        if b is None:
            continue
        with np.errstate(over="ignore"):
            v = b._torch_a.astype(w) if isinstance(b, Tensor) else _torch_cast(b, d) if d.is_floating_point else np.asarray(b, dtype=w)
        keep = (a > v if op == "max" else a < v) | (a == v) | (np.isnan(a) if d.is_floating_point else False)
        a = np.where(keep, a, np.broadcast_to(v, np.broadcast_shapes(a.shape, v.shape)))
    return _torch_wrap(a.astype(d._torch_np))


Tensor.clamp = clamp


def _torch_where3(condition, x, y):
    if condition.dtype is not bool:
        raise RuntimeError("where expected condition to be a boolean tensor, but got a tensor with dtype "
                           + _torch_TYPENAME[condition.dtype.name])
    x, y = _torch_number(x), _torch_number(y)
    d = _torch_ops.result_type((x, y), _torch_mod)
    _torch_ops.broadcast_check([condition._torch_a.shape] + [v._torch_a.shape if isinstance(v, Tensor) else ()
                                                             for v in (x, y)])
    xa, ya = _torch_ops.operand(x, d, _torch_mod), _torch_ops.operand(y, d, _torch_mod)
    return _torch_wrap(np.where(condition._torch_a, xa, ya))


def arange(start=0, end=None, step=1, dtype=None, device=None, requires_grad=False):
    _torch_dtype_arg(dtype, "arange")
    _torch_check(device, requires_grad)
    start, end, step = [v if dtype is None else _torch_real(v) for v in map(_torch_number, (start, end, step))]
    return _torch_wrap(_torch_ops.arange(start, end, step, dtype, _torch_mod)[0])


def linspace(start, end, steps, dtype=None, device=None, requires_grad=False):
    _torch_dtype_arg(dtype, "linspace")
    _torch_check(device, requires_grad)
    many = ["%s with %d dimension(s)" % (n, v.dim()) for n, v in (("start", start), ("end", end))
            if isinstance(v, Tensor) and v.dim()]
    if many:
        raise RuntimeError("linspace only supports 0-dimensional start and end tensors, but got %s." % " and ".join(many))
    start, end = [(_torch_number if dtype is None else _torch_real64)(v.item() if isinstance(v, Tensor) else v)
                  for v in (start, end)]
    return _torch_wrap(_torch_ops.linspace(start, end, steps, dtype, _torch_mod)[0])


import torch as _torch_mod  # noqa: E402 (the module itself, for _torch_ops' dtype names)
