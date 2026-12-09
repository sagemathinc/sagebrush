"""A small subset of PyTorch for teaching notebooks: CPU tensors held as numpy arrays, with PyTorch's dtypes, its
default float32, its printing and its errors where they differ from numpy's.  No autograd, torch.nn, torch.optim or
devices other than the CPU: those are refused by name.  Every tensor operation goes through the numpy array in
`_torch_a`, so another backend could hold the data instead."""
import math as _torch_math

import numpy as np

from torch import _torch_ops
from torch._torch_str import get_printoptions, set_printoptions, tensor_repr as _torch_repr

__version__ = "2.15.0+sagebrush"
# (Python's, before torch.bool, torch.int, torch.float, torch.any and torch.max shadow them)
_torch_bool, _torch_int, _torch_float, _torch_any, _torch_max, _torch_min, _torch_abs = bool, int, float, any, max, min, abs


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
    within its range; a real dtype no complex value with an imaginary part."""
    if isinstance(v, complex):
        if not d.is_complex and v.imag != 0:
            return False
        v = v.real if not d.is_complex else v
    if d is bool or d.is_complex or d is float64:
        return True
    if d is float32:
        return not (isinstance(v, _torch_float) and _torch_math.isfinite(v) and _torch_abs(v) > 3.4028234663852886e38)
    if isinstance(v, _torch_float) and not _torch_math.isfinite(v):
        return False
    i = np.iinfo(d._torch_np)
    lo = -i.max if d._torch_kind == "u" else i.min
    return lo <= v <= i.max if not isinstance(v, _torch_float) else (i.min <= v <= i.max)


def _torch_overflow(d, short=False):
    raise RuntimeError("value cannot be converted to type %s without overflow" % (d._torch_name if short else d._torch_c))


def _torch_cast(v, d):
    # (a Python number in dtype d: an integer through int64 so that a negative one wraps in an unsigned dtype)
    if d._torch_kind == "u" and isinstance(v, _torch_int) and v < 0:
        return np.array(v, dtype=np.int64).astype(d._torch_np)
    return np.array(v).astype(d._torch_np) if not isinstance(v, complex) or d.is_complex else np.array(v.real).astype(d._torch_np)


class Tensor:
    __array_priority__ = 1000

    def __new__(cls, *args):
        # (the legacy constructor: Tensor() empty, Tensor(tensor) the same tensor's data, Tensor(size) or
        # Tensor(*sizes) zeros (uninitialized in PyTorch), Tensor(data) of the default dtype)
        if not args:
            return zeros(0)
        if len(args) == 1 and isinstance(args[0], Tensor):
            return _torch_wrap(args[0]._torch_a)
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
        return _torch_wrap(self._torch_a)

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
        return _torch_wrap(_torch_index(self._torch_a, key))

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

    def __repr__(self):
        return _torch_repr(self._torch_a, self.dtype, get_default_dtype())

    __str__ = __repr__

    def _torch_bin(self, op, other, reverse=False):
        if not isinstance(other, (Tensor, _torch_bool, _torch_int, _torch_float, complex)):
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

    __rand__, __ror__, __rxor__ = __and__, __or__, __xor__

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
        a, d = _torch_ops.binary(op, self, o, _torch_mod, alpha)
        t = self.dtype
        if (d.is_complex and not t.is_complex) or (d.is_floating_point and not (t.is_floating_point or t.is_complex)) \
                or (t is bool and d is not bool):
            raise RuntimeError("result type %s can't be cast to the desired output type %s"
                               % (_torch_TYPENAME[d.name], _torch_TYPENAME[self.dtype.name]))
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

    __iadd__, __isub__, __imul__, __itruediv__ = add_, sub_, mul_, div_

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


def _torch_dim(d, n):
    m = _torch_max(n, 1)
    if not -m <= d < m:
        raise IndexError("Dimension out of range (expected to be in range of [%d, %d], but got %d)" % (-m, m - 1, d))
    return d % m


def _torch_index(a, key, value=None, assign=False):
    """a[key] as PyTorch indexes: integers (and 0-d integer tensors) select a view, as slices do (numpy would copy
    a scalar out); a negative step is refused; index tensors must be long, int, byte or bool, a byte tensor being a
    mask; and PyTorch's wording for its errors."""
    key = key if isinstance(key, tuple) else (key,)
    items, ints = [], []
    for k in key:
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
        consumed += k.ndim if isinstance(k, np.ndarray) and k.dtype == np.bool_ else 1
    if consumed > nd:
        raise IndexError("too many indices for tensor of dimension %d" % nd)
    if not ints and _torch_all_ellipsis(items):
        if assign:
            a[...] = value
            return None
        return a.view()
    # (a bool scalar adds an axis, as None does, with numpy's meaning: the general path, whose writes go through)
    if not ints or _torch_any(isinstance(k, (np.ndarray, list)) or type(k) is _torch_bool for k in items):
        try:
            if len(items) == 1 and isinstance(items[0], np.ndarray) and items[0].dtype == np.bool_:
                m = items[0]
                for i, (ms, s) in enumerate(zip(m.shape, a.shape)):
                    if ms != s:
                        raise IndexError("The shape of the mask [%s] at index %d does not match the shape of the "
                                         "indexed tensor [%s] at index %d" % (", ".join(str(x) for x in m.shape), i,
                                                                             ", ".join(str(x) for x in a.shape), i))
            if assign:
                a[tuple(items)] = value
                return None
            return a[tuple(items)]
        except IndexError as e:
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


def _torch_all_ellipsis(items):
    for k in items:
        if k is not Ellipsis:
            return False
    return True


def _torch_wrap(a):
    t = object.__new__(Tensor)
    t._torch_a = np.asarray(a)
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
        a = np.array(raw).astype(d._torch_np) if d._torch_kind == "u" else np.array(raw, dtype=d._torch_np)
    else:
        a = np.zeros(shape, dtype=d._torch_np)
    return _torch_wrap(a)


def _torch_check_values(raw, d):
    # (each Python number given an explicit dtype: PyTorch's errors for one it can't hold)
    if isinstance(raw, list):
        for x in raw:
            _torch_check_values(x, d)
        return
    if isinstance(raw, complex) and not d.is_complex:
        raise TypeError("must be real number, not complex")
    if d is not float32 and not _torch_fits(d, raw):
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
    # (a view: the array's later shape changes are its own)
    return _torch_wrap(a.view())


def is_tensor(obj):
    return isinstance(obj, Tensor)


def numel(t):
    return t.numel()


def _torch_fill(size, fill, dtype, device, requires_grad, fn):
    _torch_dtype_arg(dtype, fn)
    _torch_check(device, requires_grad)
    d = dtype or get_default_dtype()
    return _torch_wrap(np.full(_torch_size(size, fn), _torch_cast(fill, d), dtype=d._torch_np))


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


def zeros(*size, dtype=None, device=None, requires_grad=False, **kw):
    return _torch_fill(_torch_sizes(size, kw, "zeros"), 0, dtype, device, requires_grad, "zeros")


def ones(*size, dtype=None, device=None, requires_grad=False, **kw):
    return _torch_fill(_torch_sizes(size, kw, "ones"), 1, dtype, device, requires_grad, "ones")


def empty(*size, dtype=None, device=None, requires_grad=False, **kw):
    return _torch_fill(_torch_sizes(size, kw, "empty"), 0, dtype, device, requires_grad, "empty")


def _torch_fill_value(fill_value, d, fn):
    if isinstance(fill_value, Tensor) and fill_value.dim() == 0:
        fill_value = fill_value.item()
    if _torch_scalar_dtype(fill_value) is None:
        raise TypeError("%s(): argument 'fill_value' (position 2) must be Number, not %s" % (fn, type(fill_value).__name__))
    if not _torch_fits(d, fill_value):
        _torch_overflow(d)
    return fill_value


def full(size, fill_value, dtype=None, device=None, requires_grad=False):
    if not isinstance(size, (list, tuple)):
        raise TypeError("full(): argument 'size' (position 1) must be tuple of ints, not %s" % type(size).__name__)
    _torch_dtype_arg(dtype, "full")
    v = fill_value.item() if isinstance(fill_value, Tensor) and fill_value.dim() == 0 else fill_value
    # (a fill's dtype by its kind only, as PyTorch infers a Scalar: a NumPy float64 or int16 is a float or an int)
    if isinstance(v, np.generic) and not isinstance(fill_value, Tensor):
        # (a NumPy bool as PyTorch reads it here: a number, the default float)
        v = _torch_float(v) if isinstance(v, np.bool_) else v.item()
    d = dtype or _torch_scalar_dtype(v) or get_default_dtype()
    return _torch_fill((size,), _torch_fill_value(fill_value, d, "full"), d, device, requires_grad, "full")


def zeros_like(t, dtype=None, device=None, requires_grad=False):
    return _torch_fill((t.shape,), 0, dtype or t.dtype, device, requires_grad, "zeros_like")


def ones_like(t, dtype=None, device=None, requires_grad=False):
    return _torch_fill((t.shape,), 1, dtype or t.dtype, device, requires_grad, "ones_like")


def empty_like(t, dtype=None, device=None, requires_grad=False):
    return _torch_fill((t.shape,), 0, dtype or t.dtype, device, requires_grad, "empty_like")


def full_like(t, fill_value, dtype=None, device=None, requires_grad=False):
    d = dtype or t.dtype
    return _torch_fill((t.shape,), _torch_fill_value(fill_value, d, "full_like"), d, device, requires_grad, "full_like")


def eye(n, m=None, dtype=None, device=None, requires_grad=False):
    _torch_dtype_arg(dtype, "eye")
    _torch_check(device, requires_grad)
    return _torch_wrap(np.eye(n, n if m is None else m, dtype=(dtype or get_default_dtype())._torch_np))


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
    return _torch_ops.result_type((a, b), _torch_mod)


def promote_types(a, b):
    return _torch_ops.promote(a, b, _torch_mod)


def _torch_t(x):
    return x if isinstance(x, Tensor) else tensor(x)


def add(a, b, alpha=_torch_ops.NO_ALPHA):
    return _torch_t(a).add(b, alpha=alpha)


def sub(a, b, alpha=_torch_ops.NO_ALPHA):
    return _torch_t(a).sub(b, alpha=alpha)


def mul(a, b):
    return _torch_t(a) * b


def div(a, b):
    return _torch_t(a) / b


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
round = _torch_rounding(np.round, "round_vml_cpu", '"round_vml_cpu" not implemented for \'ComplexFloat\'')


def relu(x):
    # (x < 0 ? 0 : x, as PyTorch's: NaN and -0.0 kept)
    if x.dtype is bool:
        raise NotImplementedError("Boolean inputs not supported for relu")
    if x.dtype.is_complex:
        raise NotImplementedError("clamp is not supported for complex types")
    a = x._torch_a
    return _torch_wrap(np.where(a < 0, np.zeros_like(a), a))


Tensor.floor, Tensor.ceil, Tensor.round, Tensor.relu = floor, ceil, round, relu


def maximum(a, b):
    if not isinstance(b, Tensor):
        raise TypeError("maximum(): argument 'other' (position 2) must be Tensor, not %s" % type(b).__name__)
    return _torch_wrap(_torch_ops.binary("max", a, b, _torch_mod)[0])


def minimum(a, b):
    if not isinstance(b, Tensor):
        raise TypeError("minimum(): argument 'other' (position 2) must be Tensor, not %s" % type(b).__name__)
    return _torch_wrap(_torch_ops.binary("min", a, b, _torch_mod)[0])


def clamp(x, min=None, max=None):
    # (in the dtype of x with its bounds, PyTorch's result_type; a bound compared before it is cast, so -1 bounds a
    # uint8 tensor below without wrapping)
    if min is None and max is None:
        raise RuntimeError("torch.clamp: At least one of 'min' or 'max' must not be None")
    if x.dtype is bool:
        kernel = "clamp" if min is not None and max is not None else "clamp_min" if max is None else "clamp_max"
        raise NotImplementedError('"%s_scalar_cpu" not implemented for \'Bool\'' % kernel)
    if x.dtype.is_complex:
        raise NotImplementedError("clamp is not supported for complex types")
    bounds = [b for b in (min, max) if b is not None]
    d = _torch_ops.result_type([x] + bounds, _torch_mod)
    w = np.float64 if d._torch_kind in "fb" or _torch_any(isinstance(b, _torch_float) for b in bounds) else np.int64
    a = x._torch_a.astype(w)
    for b, op in ((min, "max"), (max, "min")):
        if b is None:
            continue
        v = b._torch_a.astype(w) if isinstance(b, Tensor) else np.asarray(b, dtype=w)
        keep = (a > v if op == "max" else a < v) | (a == v) | (np.isnan(a) if w is np.float64 else False)
        a = np.where(keep, a, np.broadcast_to(v, np.broadcast_shapes(a.shape, v.shape)))
    return _torch_wrap(a.astype(d._torch_np))


Tensor.clamp = clamp


def where(condition, x, y):
    if condition.dtype is not bool:
        raise RuntimeError("where expected condition to be a boolean tensor, but got a tensor with dtype "
                           + _torch_TYPENAME[condition.dtype.name])
    d = _torch_ops.result_type((x, y), _torch_mod)
    _torch_ops.broadcast_check([condition._torch_a.shape] + [np.shape(v._torch_a if isinstance(v, Tensor) else v)
                                                             for v in (x, y)])
    xa, ya = _torch_ops.operand(x, d, _torch_mod), _torch_ops.operand(y, d, _torch_mod)
    return _torch_wrap(np.where(condition._torch_a, xa, ya))


def arange(start=0, end=None, step=1, dtype=None, device=None, requires_grad=False):
    _torch_dtype_arg(dtype, "arange")
    _torch_check(device, requires_grad)
    return _torch_wrap(_torch_ops.arange(start, end, step, dtype, _torch_mod)[0])


def linspace(start, end, steps, dtype=None, device=None, requires_grad=False):
    _torch_dtype_arg(dtype, "linspace")
    _torch_check(device, requires_grad)
    return _torch_wrap(_torch_ops.linspace(start, end, steps, dtype, _torch_mod)[0])


import torch as _torch_mod  # noqa: E402 (the module itself, for _torch_ops' dtype names)


# ------------------------------------------------------------------ reductions and products (part 3)

class _torch_ReturnTypes:
    """torch.return_types.max and min: (values, indices), by name or position."""

    def __init__(self, name, values, indices):
        self._torch_name, self.values, self.indices = name, values, indices

    def __iter__(self):
        return iter((self.values, self.indices))

    def __getitem__(self, k):
        return (self.values, self.indices)[k]

    def __len__(self):
        return 2

    def __repr__(self):
        return "torch.return_types.%s(\nvalues=%r,\nindices=%r)" % (self._torch_name, self.values, self.indices)


class _torch_RT_max(_torch_ReturnTypes):
    pass


class _torch_RT_min(_torch_ReturnTypes):
    pass


_torch_RT_max.__name__, _torch_RT_min.__name__ = "max", "min"


def _torch_axis(x, dim):
    if dim is None:
        return None
    n = x._torch_a.ndim
    return tuple(_torch_dim(d, n) for d in dim) if isinstance(dim, (list, tuple)) else _torch_dim(dim, n)


def _torch_float_input(x, what):
    if not (x.dtype.is_floating_point or x.dtype.is_complex):
        raise NotImplementedError("%s: could not infer output dtype. Input dtype must be either a floating point or "
                                  "complex dtype. Got: %s" % (what, _torch_TYPENAME[x.dtype.name]))


def sum(x, dim=None, keepdim=False, dtype=None):
    # (integers and bools sum to int64, as PyTorch's)
    d = dtype or (int64 if x.dtype._torch_np.kind in "biu" else x.dtype)
    return _torch_wrap(np.sum(x._torch_a.astype(d._torch_np), axis=_torch_axis(x, dim), keepdims=keepdim))


def prod(x, dim=None, keepdim=False, dtype=None):
    d = dtype or (int64 if x.dtype._torch_np.kind in "biu" else x.dtype)
    return _torch_wrap(np.prod(x._torch_a.astype(d._torch_np), axis=_torch_axis(x, dim), keepdims=keepdim))


def mean(x, dim=None, keepdim=False, dtype=None):
    if dtype is None:
        _torch_float_input(x, "mean()")
    d = dtype or x.dtype
    return _torch_wrap(np.mean(x._torch_a.astype(d._torch_np), axis=_torch_axis(x, dim), keepdims=keepdim))


def _torch_var(x, dim, unbiased, keepdim, correction, root):
    _torch_float_input(x, "std()" if root else "var()")
    c = (1 if unbiased is None or unbiased else 0) if correction is None else correction
    with np.errstate(all="ignore"):
        v = np.var(x._torch_a, axis=_torch_axis(x, dim), ddof=c, keepdims=keepdim)
    return _torch_wrap((np.sqrt(v) if root else v).astype(x.dtype._torch_np))


def std(x, dim=None, unbiased=None, keepdim=False, *, correction=None):
    return _torch_var(x, dim, unbiased, keepdim, correction, True)


def var(x, dim=None, unbiased=None, keepdim=False, *, correction=None):
    return _torch_var(x, dim, unbiased, keepdim, correction, False)


def _torch_extreme(name, f, argf, x, dim, keepdim):
    if isinstance(dim, Tensor):
        return maximum(x, dim) if name == "max" else minimum(x, dim)
    a = x._torch_a
    if dim is None:
        if a.size == 0:
            raise RuntimeError("%s(): Expected reduction dim to be specified for input.numel() == 0. Specify the "
                               "reduction dim with the 'dim' argument." % name)
        # (a NaN anywhere is the result, as PyTorch's)
        return _torch_wrap(np.asarray(f(a)))
    k = _torch_dim(dim, a.ndim)
    return (_torch_RT_max if name == "max" else _torch_RT_min)(name, _torch_wrap(f(a, axis=k, keepdims=keepdim)),
                              _torch_wrap(np.expand_dims(argf(a, axis=k), k) if keepdim else argf(a, axis=k)))


def max(x, dim=None, keepdim=False):
    return _torch_extreme("max", np.max, np.argmax, x, dim, keepdim)


def min(x, dim=None, keepdim=False):
    return _torch_extreme("min", np.min, np.argmin, x, dim, keepdim)


def argmax(x, dim=None, keepdim=False):
    a = x._torch_a
    return _torch_wrap(np.argmax(a) if dim is None else np.argmax(a, axis=_torch_dim(dim, a.ndim), keepdims=keepdim))


def argmin(x, dim=None, keepdim=False):
    a = x._torch_a
    return _torch_wrap(np.argmin(a) if dim is None else np.argmin(a, axis=_torch_dim(dim, a.ndim), keepdims=keepdim))


def all(x, dim=None):
    return _torch_wrap(np.all(x._torch_a, axis=_torch_axis(x, dim)))


def any(x, dim=None):
    return _torch_wrap(np.any(x._torch_a, axis=_torch_axis(x, dim)))


def count_nonzero(x, dim=None):
    return _torch_wrap(np.asarray(np.count_nonzero(x._torch_a, axis=_torch_axis(x, dim)), dtype=np.int64))


def cumsum(x, dim, dtype=None):
    d = dtype or (int64 if x.dtype._torch_np.kind in "biu" else x.dtype)
    return _torch_wrap(np.cumsum(x._torch_a.astype(d._torch_np), axis=_torch_dim(dim, x._torch_a.ndim)))


def _torch_vector_norm(x, ord=2, dim=None, keepdim=False):
    if not (x.dtype.is_floating_point or x.dtype.is_complex):
        raise NotImplementedError("linalg.vector_norm: Expected a floating point or complex tensor as input. Got "
                                  + _torch_TYPENAME[x.dtype.name])
    a, ax = np.abs(x._torch_a), _torch_axis(x, dim)
    if ord == 2:
        r = np.sqrt(np.sum(a * a, axis=ax, keepdims=keepdim))
    elif ord == np.inf:
        r = np.max(a, axis=ax, keepdims=keepdim)
    elif ord == 0:
        r = np.sum(a != 0, axis=ax, keepdims=keepdim).astype(a.dtype)
    else:
        r = np.sum(a ** ord, axis=ax, keepdims=keepdim) ** (1.0 / ord)
    return _torch_wrap(np.asarray(r).astype(x.dtype.to_real()._torch_np))


def norm(x, p="fro", dim=None, keepdim=False):
    return _torch_vector_norm(x, 2 if p in ("fro", None) else p, dim, keepdim)


class _torch_Linalg:
    @staticmethod
    def vector_norm(x, ord=2, dim=None, keepdim=False):
        return _torch_vector_norm(x, ord, dim, keepdim)

    @staticmethod
    def matrix_norm(x, ord="fro", dim=(-2, -1), keepdim=False):
        if ord != "fro":
            _torch_refuse("torch.linalg.matrix_norm with ord=%r" % (ord,))
        return _torch_vector_norm(x, 2, dim, keepdim)

    @staticmethod
    def norm(x, ord=None, dim=None, keepdim=False):
        if ord is None:
            return _torch_vector_norm(x, 2, dim, keepdim)
        if x.dim() == 1 or dim is not None:
            return _torch_vector_norm(x, ord, dim, keepdim)
        if ord == "fro":
            return _torch_vector_norm(x, 2, None, keepdim)
        if ord in (1, -1, np.inf, -np.inf):
            # (the largest or smallest column (1) or row (inf) sum of magnitudes)
            s = np.sum(np.abs(x._torch_a), axis=0 if ord in (1, -1) else 1)
            return _torch_wrap((np.max(s) if ord > 0 else np.min(s)).astype(x.dtype.to_real()._torch_np))
        _torch_refuse("torch.linalg.norm of a matrix with ord=%r" % (ord,))


linalg = _torch_Linalg()


def _torch_same_dtype(a, b, msg):
    if a.dtype is not b.dtype:
        raise RuntimeError(msg % (a.dtype, b.dtype))


def dot(a, b):
    if a.dim() != 1 or b.dim() != 1:
        raise RuntimeError("1D tensors expected, but got %dD and %dD tensors" % (a.dim(), b.dim()))
    if a.dtype is not b.dtype:
        raise RuntimeError("dot : expected both vectors to have same dtype, but found %s and %s"
                           % (_torch_TYPENAME[a.dtype.name], _torch_TYPENAME[b.dtype.name]))
    if a.shape[0] != b.shape[0]:
        raise RuntimeError("inconsistent tensor size, expected tensor [%d] and src [%d] to have the same number of "
                           "elements, but got %d and %d elements respectively" % (a.shape[0], b.shape[0], a.shape[0], b.shape[0]))
    return _torch_wrap(np.asarray(np.dot(a._torch_a, b._torch_a), dtype=a.dtype._torch_np))


def matmul(a, b):
    if a.dim() == 1 and b.dim() == 1:
        return dot(a, b)
    if a.dim() == 2 and b.dim() == 2:
        return mm(a, b)
    if a.dim() == 2 and b.dim() == 1:
        return mv(a, b)
    if a.dtype is not b.dtype:
        raise RuntimeError("expected m1 and m2 to have the same dtype, but got: %s != %s"
                           % (_torch_CTYPE[a.dtype.name], _torch_CTYPE[b.dtype.name]))
    try:
        return _torch_wrap(np.matmul(a._torch_a, b._torch_a))
    except ValueError:
        raise RuntimeError("Expected size for first two dimensions of batch2 tensor to be: %s but got: %s."
                           % (list(b.shape[:-2]) + [a.shape[-1]], list(b.shape[-2:]))) from None


def mm(a, b):
    if a.dim() != 2 or b.dim() != 2:
        raise RuntimeError("self must be a matrix" if a.dim() != 2 else "mat2 must be a matrix")
    if a.shape[1] != b.shape[0]:
        raise RuntimeError("mat1 and mat2 shapes cannot be multiplied (%dx%d and %dx%d)"
                           % (a.shape[0], a.shape[1], b.shape[0], b.shape[1]))
    if a.dtype is not b.dtype:
        raise RuntimeError("expected m1 and m2 to have the same dtype, but got: %s != %s"
                           % (_torch_CTYPE[a.dtype.name], _torch_CTYPE[b.dtype.name]))
    return _torch_wrap(np.matmul(a._torch_a, b._torch_a))


def mv(a, v):
    if a.dim() != 2 or v.dim() != 1 or a.shape[1] != v.shape[0]:
        raise RuntimeError("size mismatch, got input (%d), mat (%dx%d), vec (%d)"
                           % (a.shape[0], a.shape[0], a.shape[1] if a.dim() > 1 else 0, v.shape[0]))
    if a.dtype is not v.dtype:
        raise RuntimeError("addmv input tensors must have the same dtype, but got %s, %s, and %s"
                           % tuple(_torch_TYPENAME[d.name] for d in (_torch_ops.promote(a.dtype, v.dtype, _torch_mod),
                                                                     a.dtype, v.dtype)))
    return _torch_wrap(np.matmul(a._torch_a, v._torch_a))


def outer(a, b):
    d = _torch_ops.promote(a.dtype, b.dtype, _torch_mod)
    return _torch_wrap(np.outer(a._torch_a, b._torch_a).astype(d._torch_np))


def einsum(subscripts, *operands):
    if len(operands) == 1 and isinstance(operands[0], (list, tuple)):
        operands = operands[0]
    return _torch_wrap(np.einsum(subscripts, *[o._torch_a for o in operands]))


_torch_CTYPE = {"float32": "float", "float64": "double", "int64": "long int", "int32": "int", "int16": "short int",
                "int8": "signed char", "uint8": "unsigned char", "bool": "bool", "complex64": "c10::complex<float>",
                "complex128": "c10::complex<double>"}

Tensor.sum, Tensor.prod, Tensor.mean, Tensor.std, Tensor.var = sum, prod, mean, std, var
Tensor.max, Tensor.min, Tensor.argmax, Tensor.argmin, Tensor.all, Tensor.any = max, min, argmax, argmin, all, any
Tensor.cumsum, Tensor.norm, Tensor.dot, Tensor.matmul, Tensor.mm, Tensor.mv = cumsum, norm, dot, matmul, mm, mv
Tensor.outer, Tensor.count_nonzero = outer, count_nonzero
Tensor.__matmul__ = matmul
Tensor.__rmatmul__ = lambda self, other: matmul(other, self)


# ------------------------------------------------------------------ shapes (views where PyTorch's are views)

def _torch_shape_arg(shape):
    if len(shape) == 1 and isinstance(shape[0], (list, tuple)):
        shape = shape[0]
    return [n.__index__() for n in shape]


def _torch_infer_size(shape, size):
    # (PyTorch's infer_size: at most one -1, the product checked, with its words)
    neg = [i for i, n in enumerate(shape) if n == -1]
    if len(neg) > 1:
        raise RuntimeError("only one dimension can be inferred")
    for n in shape:
        if n < -1:
            raise RuntimeError("invalid shape dimension %d" % n)
    known = 1
    for i, n in enumerate(shape):
        if i not in neg:
            known *= n
    out = list(shape)
    if neg:
        if known == 0:
            if size == 0:
                raise RuntimeError("cannot reshape tensor of 0 elements into shape [%s] because the unspecified "
                                   "dimension size -1 can be any value and is ambiguous"
                                   % ", ".join(str(n) for n in shape))
            raise RuntimeError("shape '[%s]' is invalid for input of size %d" % (", ".join(str(n) for n in shape), size))
        if size % known:
            raise RuntimeError("shape '[%s]' is invalid for input of size %d" % (", ".join(str(n) for n in shape), size))
        out[neg[0]] = size // known
    elif known != size:
        raise RuntimeError("shape '[%s]' is invalid for input of size %d" % (", ".join(str(n) for n in shape), size))
    return tuple(out)


def _torch_view_shape(a, shape):
    # (a view of numpy array a with the new shape, or None where its strides can't give one: numpy's reshape is a
    # view exactly when one exists, so a copy is told by its owning its data)
    r = a.reshape(shape)
    return r if (r.size == 0 or r.base is not None or a.size <= 1) else None


def reshape(x, *shape):
    a = x._torch_a
    return _torch_wrap(a.reshape(_torch_infer_size(_torch_shape_arg(shape), a.size)))


def view(x, *shape):
    if len(shape) == 1 and isinstance(shape[0], dtype):
        _torch_refuse("Tensor.view(dtype) (a reinterpretation of the bytes)")
    a = x._torch_a
    r = _torch_view_shape(a, _torch_infer_size(_torch_shape_arg(shape), a.size))
    if r is None:
        raise RuntimeError("view size is not compatible with input tensor's size and stride (at least one dimension "
                           "spans across two contiguous subspaces). Use .reshape(...) instead.")
    return _torch_wrap(r)


def transpose(x, dim0, dim1):
    a = x._torch_a
    n = a.ndim
    d0, d1 = _torch_dim(dim0.__index__(), n), _torch_dim(dim1.__index__(), n)
    if n == 0:
        return _torch_wrap(a)
    return _torch_wrap(np.swapaxes(a, d0, d1))


def t(x):
    if x.dim() > 2:
        raise RuntimeError("t() expects a tensor with <= 2 dimensions, but self is %dD" % x.dim())
    return _torch_wrap(x._torch_a.T)


def permute(x, *dims):
    if not dims:
        raise TypeError('permute() missing 1 required positional arguments: "dims"')
    dims = _torch_shape_arg(dims)
    a = x._torch_a
    if len(dims) != a.ndim:
        raise RuntimeError("permute(sparse_coo): number of dimensions in the tensor input does not match the length of "
                           "the desired ordering of dimensions i.e. input.dim() = %d is not equal to len(dims) = %d"
                           % (a.ndim, len(dims)))
    norm = [_torch_dim(d, a.ndim) for d in dims]
    if len(set(norm)) != len(norm):
        raise RuntimeError("permute(): duplicate dims are not allowed.")
    return _torch_wrap(np.transpose(a, norm) if a.ndim else a)


def unsqueeze(x, dim):
    a = x._torch_a
    d = _torch_dim(dim.__index__(), a.ndim + 1)
    return _torch_wrap(np.expand_dims(a, d))


def squeeze(x, dim=None):
    a = x._torch_a
    if dim is None:
        return _torch_wrap(a.reshape(tuple(n for n in a.shape if n != 1)))
    dims = dim if isinstance(dim, (tuple, list)) else (dim,)
    ds = {_torch_dim(d.__index__(), a.ndim) for d in dims}
    return _torch_wrap(a.reshape(tuple(n for i, n in enumerate(a.shape) if not (i in ds and n == 1))))


def flatten(x, start_dim=0, end_dim=-1):
    a = x._torch_a
    if a.ndim == 0:
        return _torch_wrap(a.reshape(1))
    s, e = _torch_dim(start_dim.__index__(), a.ndim), _torch_dim(end_dim.__index__(), a.ndim)
    if s > e:
        raise RuntimeError("flatten() has invalid args: start_dim cannot come after end_dim")
    n = 1
    for k in a.shape[s:e + 1]:
        n *= k
    return _torch_wrap(a.reshape(a.shape[:s] + (n,) + a.shape[e + 1:]))


def contiguous(x, memory_format=None):
    return x if x._torch_a.flags.c_contiguous else _torch_wrap(np.ascontiguousarray(x._torch_a))


def is_contiguous(x, memory_format=None):
    return _torch_bool(x._torch_a.flags.c_contiguous)


def _torch_list(tensors, fn):
    ts = list(tensors)
    for k, v in enumerate(ts):
        if not isinstance(v, Tensor):
            raise TypeError("expected Tensor as element %d in argument 0, but got %s" % (k, type(v).__name__))
    return ts


def cat(tensors, dim=0):
    ts = _torch_list(tensors, "cat")
    if not ts:
        raise ValueError("torch.cat(): expected a non-empty list of Tensors")
    d = ts[0].dtype
    for v in ts[1:]:
        d = _torch_ops.promote(d, v.dtype, _torch_mod)
    # (PyTorch's legacy rule: a 1-D tensor with no elements is skipped)
    # (positions kept by index: a tensor's == is elementwise, so list.index can't find one)
    keep = [(k, v) for k, v in enumerate(ts) if not (v.dim() == 1 and v.numel() == 0)]
    if not keep:
        return _torch_wrap(np.zeros(0, d._torch_np))
    ref = keep[0][1]
    for k, v in keep:
        if v.dim() == 0:
            raise RuntimeError("zero-dimensional tensor (at position %d) cannot be concatenated" % k)
    n = ref.dim()
    ax = _torch_dim(dim.__index__(), n)
    for k, v in keep:
        if v.dim() != n:
            raise RuntimeError("Tensors must have same number of dimensions: got %d and %d" % (n, v.dim()))
        for i in range(n):
            if i != ax and v.shape[i] != ref.shape[i]:
                raise RuntimeError("Sizes of tensors must match except in dimension %d. Expected size %d but got size %d "
                                   "for tensor number %d in the list." % (ax, ref.shape[i], v.shape[i], k))
    return _torch_wrap(np.concatenate([v._torch_a.astype(d._torch_np, copy=False) for _, v in keep], axis=ax))


def stack(tensors, dim=0):
    ts = _torch_list(tensors, "stack")
    if not ts:
        raise RuntimeError("stack expects a non-empty TensorList")
    for k, v in enumerate(ts):
        if v.shape != ts[0].shape:
            raise RuntimeError("stack expects each tensor to be equal size, but got [%s] at entry 0 and [%s] at entry %d"
                               % (", ".join(str(n) for n in ts[0].shape), ", ".join(str(n) for n in v.shape), k))
    ax = _torch_dim(dim.__index__(), ts[0].dim() + 1)
    return cat([unsqueeze(v, ax) for v in ts], ax)


concat = concatenate = cat


def _torch_T(self):
    import warnings
    if self.dim() == 0:
        warnings.warn("Tensor.T is deprecated on 0-D tensors. This function is the identity in these cases.",
                      UserWarning, stacklevel=2)
    elif self.dim() != 2 and self.dim() != 1:
        warnings.warn("The use of `x.T` on tensors of dimension other than 2 to reverse their shape is deprecated and it "
                      "will throw an error in a future release. Consider `x.mT` to transpose batches of matrices or "
                      "`x.permute(*torch.arange(x.ndim - 1, -1, -1))` to reverse the dimensions of a tensor.",
                      UserWarning, stacklevel=2)
    return _torch_wrap(self._torch_a.T)


def _torch_mT(self):
    if self.dim() < 2:
        raise RuntimeError("tensor.mT is only supported on matrices or batches of matrices. Got %d-D tensor." % self.dim())
    return _torch_wrap(np.swapaxes(self._torch_a, -1, -2))


Tensor.T = property(_torch_T)
Tensor.mT = property(_torch_mT)
Tensor.reshape, Tensor.view, Tensor.transpose, Tensor.t, Tensor.permute = reshape, view, transpose, t, permute
Tensor.unsqueeze, Tensor.squeeze, Tensor.flatten = unsqueeze, squeeze, flatten
Tensor.contiguous, Tensor.is_contiguous = contiguous, is_contiguous
Tensor.swapaxes = Tensor.swapdims = transpose
swapaxes = swapdims = transpose
Tensor.view_as = lambda self, other: view(self, other.shape)
Tensor.reshape_as = lambda self, other: reshape(self, other.shape)
