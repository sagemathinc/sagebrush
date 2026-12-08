"""A small subset of PyTorch for teaching notebooks: CPU tensors held as numpy arrays, with PyTorch's dtypes, its
default float32, its printing and its errors where they differ from numpy's.  No autograd, torch.nn, torch.optim or
devices other than the CPU: those are refused by name.  Every tensor operation goes through the numpy array in
`_torch_a`, so another backend could hold the data instead."""
import numpy as np

from torch import _torch_ops
from torch._torch_str import get_printoptions, set_printoptions, tensor_repr as _torch_repr

__version__ = "2.15.0+sagebrush"
# (Python's, before torch.bool, torch.int, torch.float, torch.any and torch.max shadow them)
_torch_bool, _torch_int, _torch_float, _torch_any, _torch_max = bool, int, float, any, max


def _torch_refuse(what):
    raise NotImplementedError(what + " is not in Sagebrush's torch (CPU tensors without autograd only)")


class dtype:
    def __init__(self, name, np_type, kind):
        self._torch_name = name
        self._torch_np = np.dtype(np_type)
        self.is_floating_point = kind == "f"
        self.is_complex = kind == "c"
        self.is_signed = kind in "ifc"
        self.itemsize = self._torch_np.itemsize

    @property
    def name(self):
        return self._torch_name

    def __repr__(self):
        return "torch." + self._torch_name

    def to_complex(self):
        return {"float32": complex64, "float64": complex128}[self._torch_name] if self.is_floating_point else self

    def to_real(self):
        return {"complex64": float32, "complex128": float64}.get(self._torch_name, self)


float32 = dtype("float32", np.float32, "f")
float64 = dtype("float64", np.float64, "f")
complex64 = dtype("complex64", np.complex64, "c")
complex128 = dtype("complex128", np.complex128, "c")
int64 = dtype("int64", np.int64, "i")
int32 = dtype("int32", np.int32, "i")
int16 = dtype("int16", np.int16, "i")
int8 = dtype("int8", np.int8, "i")
uint8 = dtype("uint8", np.uint8, "u")
bool = dtype("bool", np.bool_, "b")
float, double, cfloat, cdouble, long, int, short = float32, float64, complex64, complex128, int64, int32, int16
_torch_DTYPES = [float32, float64, complex64, complex128, int64, int32, int16, int8, uint8, bool]
_torch_BY_NP = {d._torch_np: d for d in _torch_DTYPES}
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
                        "complex64, complex128, int64, int32, int16, int8, uint8, and bool." % np.dtype(npd).name)
    return d


class Size(tuple):
    def __repr__(self):
        return "torch.Size([" + ", ".join(str(n) for n in self) + "])"

    __str__ = __repr__

    def numel(self):
        n = 1
        for d in self:
            n *= d
        return n


class device:
    def __init__(self, type="cpu", index=None):
        if isinstance(type, device):
            type = type.type
        if type != "cpu":
            _torch_refuse("the device %r" % (type,))
        self.type, self.index = "cpu", None

    def __repr__(self):
        return "device(type='cpu')"

    def __str__(self):
        return "cpu"

    def __eq__(self, other):
        return isinstance(other, device) or other == "cpu"

    def __hash__(self):
        return hash("cpu")


_torch_CPU = device("cpu")


def _torch_check(dev, requires_grad):
    if dev is not None:
        device(dev)
    if requires_grad:
        _torch_refuse("requires_grad=True (autograd)")


def _torch_scan(data, depth, shape, kinds):
    # (the nested Python sequence's shape, PyTorch's ValueError for a ragged one, and the kinds of its scalars)
    if isinstance(data, Tensor):
        if data.dim() == 0:
            kinds.add(data.dtype)
            return
        data = data.tolist()
    if isinstance(data, (list, tuple)):
        if len(shape) == depth:
            shape.append(len(data))
        elif shape[depth] != len(data):
            raise ValueError("expected sequence of length %d at dim %d (got %d)" % (shape[depth], depth, len(data)))
        for x in data:
            _torch_scan(x, depth + 1, shape, kinds)
        return
    if len(shape) > depth:
        raise ValueError("expected sequence of length %d at dim %d (got %d)" % (shape[depth], depth, 0))
    t = type(data)
    if t is _torch_bool:
        kinds.add("b")
    elif isinstance(data, (np.integer, np.floating, np.complexfloating, np.bool_)):
        kinds.add(_torch_of_np(np.asarray(data).dtype))
    elif isinstance(data, _torch_int):
        kinds.add("i")
    elif isinstance(data, _torch_float):
        kinds.add("f")
    elif isinstance(data, complex):
        kinds.add("c")
    else:
        raise TypeError("new(): invalid data type '%s'" % t.__name__)


def _torch_infer(kinds):
    if "c" in kinds or _torch_any(isinstance(k, dtype) and k.is_complex for k in kinds):
        return get_default_dtype().to_complex()
    if "f" in kinds or _torch_any(isinstance(k, dtype) and k.is_floating_point for k in kinds):
        return get_default_dtype()
    if "i" in kinds or _torch_any(isinstance(k, dtype) and k is not bool for k in kinds):
        return int64
    return bool if kinds else get_default_dtype()


class Tensor:
    __array_priority__ = 1000

    def __new__(cls, *args):
        # (the legacy constructor: Tensor(data) of the default dtype, or Tensor(*size), zeros here)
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
        return self._torch_a.shape[_torch_dim(dim, self._torch_a.ndim)]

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
        return self._torch_a

    def __array__(self, dtype=None, copy=None):
        return self._torch_a if dtype is None else self._torch_a.astype(dtype)

    def __len__(self):
        if self._torch_a.ndim == 0:
            raise TypeError("len() of a 0-d tensor")
        return self._torch_a.shape[0]

    def __iter__(self):
        if self._torch_a.ndim == 0:
            raise TypeError("iteration over a 0-d tensor")
        return iter([_torch_wrap(self._torch_a[i]) for i in range(self._torch_a.shape[0])])

    def __getitem__(self, key):
        try:
            return _torch_wrap(self._torch_a[_torch_key(key)])
        except IndexError as e:
            raise IndexError(str(e).replace(" for axis ", " for dimension ")) from None

    def __setitem__(self, key, value):
        try:
            self._torch_a[_torch_key(key)] = value._torch_a if isinstance(value, Tensor) else value
        except IndexError as e:
            raise IndexError(str(e).replace(" for axis ", " for dimension ")) from None

    def __bool__(self):
        if self._torch_a.size != 1:
            raise RuntimeError("Boolean value of Tensor with more than one value is ambiguous")
        return _torch_bool(self.item())

    def __float__(self):
        return _torch_float(self.item())

    def __int__(self):
        return _torch_int(self.item())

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
        return _torch_wrap(np.abs(self._torch_a))

    def __invert__(self):
        if self.dtype.is_floating_point or self.dtype.is_complex:
            raise TypeError("~ (operator.invert) is only implemented on integer and Boolean-type tensors")
        return _torch_wrap(~self._torch_a)

    def _torch_inplace(self, op, o):
        a, d = _torch_ops.binary(op, self, o, _torch_mod)
        t = self.dtype
        if (d.is_complex and not t.is_complex) or (d.is_floating_point and not (t.is_floating_point or t.is_complex)) \
                or (t is bool and d is not bool):
            raise RuntimeError("result type %s can't be cast to the desired output type %s"
                               % (_torch_TYPENAME[d.name], _torch_TYPENAME[self.dtype.name]))
        self._torch_a[...] = a
        return self

    def add_(self, o, alpha=1):
        return self._torch_inplace("add", o if alpha == 1 else o * alpha)

    def sub_(self, o, alpha=1):
        return self._torch_inplace("sub", o if alpha == 1 else o * alpha)

    def mul_(self, o):
        return self._torch_inplace("mul", o)

    def div_(self, o):
        return self._torch_inplace("truediv", o)

    __iadd__, __isub__, __imul__, __itruediv__ = add_, sub_, mul_, div_

    def add(self, o, alpha=1):
        return self + (o if alpha == 1 else o * alpha)

    def sub(self, o, alpha=1):
        return self - (o if alpha == 1 else o * alpha)

    def mul(self, o):
        return self * o

    def div(self, o):
        return self / o

    def pow(self, o):
        return self ** o

    def abs(self):
        return _torch_wrap(np.abs(self._torch_a))

    def neg(self):
        return -self

    def to(self, dtype=None, *args, **kwargs):
        if isinstance(dtype, (str, device)):
            device(dtype)
            dtype = kwargs.get("dtype")
        return self if dtype is None or dtype is self.dtype else _torch_wrap(self._torch_a.astype(dtype._torch_np))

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
        return format(repr(self), spec)


def _torch_dim(d, n):
    m = _torch_max(n, 1)
    if not -m <= d < m:
        raise IndexError("Dimension out of range (expected to be in range of [%d, %d], but got %d)" % (-m, m - 1, d))
    return d % m


def _torch_key(key):
    if isinstance(key, tuple):
        return tuple(k._torch_a if isinstance(k, Tensor) else k for k in key)
    return key._torch_a if isinstance(key, Tensor) else key


def _torch_wrap(a):
    t = object.__new__(Tensor)
    t._torch_a = np.asarray(a)
    return t


def _torch_size(size):
    if len(size) == 1 and isinstance(size[0], (list, tuple)):
        size = size[0]
    return tuple(n.__index__() for n in size)


def tensor(data, dtype=None, device=None, requires_grad=False, pin_memory=False):
    _torch_check(device, requires_grad)
    if isinstance(data, np.ndarray):
        d = dtype or _torch_of_np(data.dtype)
        return _torch_wrap(np.array(data, dtype=d._torch_np))
    if isinstance(data, Tensor):
        return _torch_wrap(np.array(data._torch_a, dtype=(dtype or data.dtype)._torch_np))
    shape, kinds = [], set()
    _torch_scan(data, 0, shape, kinds)
    d = dtype or _torch_infer(kinds)
    raw = data.tolist() if isinstance(data, Tensor) else _torch_plain(data)
    if not shape or 0 not in shape:
        a = np.array(raw, dtype=d._torch_np)
    else:
        a = np.zeros(shape, dtype=d._torch_np)
    return _torch_wrap(a)


def _torch_plain(data):
    if isinstance(data, Tensor):
        return data.tolist()
    if isinstance(data, (list, tuple)):
        return [_torch_plain(x) for x in data]
    return data


def as_tensor(data, dtype=None, device=None):
    if isinstance(data, Tensor) and (dtype is None or dtype is data.dtype):
        return data
    if isinstance(data, np.ndarray) and (dtype is None or dtype._torch_np == data.dtype):
        return from_numpy(data)
    return tensor(data, dtype=dtype, device=device)


def from_numpy(a):
    if not isinstance(a, np.ndarray):
        raise TypeError("expected np.ndarray (got %s)" % type(a).__name__)
    _torch_of_np(a.dtype)
    return _torch_wrap(a)


def is_tensor(obj):
    return isinstance(obj, Tensor)


def numel(t):
    return t.numel()


def _torch_fill(size, fill, dtype, device, requires_grad):
    _torch_check(device, requires_grad)
    return _torch_wrap(np.full(_torch_size(size), fill, dtype=(dtype or get_default_dtype())._torch_np))


def zeros(*size, dtype=None, device=None, requires_grad=False):
    return _torch_fill(size, 0, dtype, device, requires_grad)


def ones(*size, dtype=None, device=None, requires_grad=False):
    return _torch_fill(size, 1, dtype, device, requires_grad)


def empty(*size, dtype=None, device=None, requires_grad=False):
    return _torch_fill(size, 0, dtype, device, requires_grad)


def full(size, fill_value, dtype=None, device=None, requires_grad=False):
    if dtype is None:
        kinds = set()
        _torch_scan(fill_value, 0, [], kinds)
        dtype = _torch_infer(kinds)
    return _torch_fill((size,), fill_value, dtype, device, requires_grad)


def zeros_like(t, dtype=None, device=None, requires_grad=False):
    return _torch_fill((t.shape,), 0, dtype or t.dtype, device, requires_grad)


def ones_like(t, dtype=None, device=None, requires_grad=False):
    return _torch_fill((t.shape,), 1, dtype or t.dtype, device, requires_grad)


def empty_like(t, dtype=None, device=None, requires_grad=False):
    return _torch_fill((t.shape,), 0, dtype or t.dtype, device, requires_grad)


def full_like(t, fill_value, dtype=None, device=None, requires_grad=False):
    return _torch_fill((t.shape,), fill_value, dtype or t.dtype, device, requires_grad)


def eye(n, m=None, dtype=None, device=None, requires_grad=False):
    _torch_check(device, requires_grad)
    return _torch_wrap(np.eye(n, n if m is None else m, dtype=(dtype or get_default_dtype())._torch_np))


class _torch_NoGrad:
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def __call__(self, f):
        return f


def no_grad():
    return _torch_NoGrad()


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


def __getattr__(name):
    if name in ("nn", "optim", "autograd", "utils", "distributions", "jit", "rand", "randn", "randint", "randperm",
                "normal", "bernoulli", "multinomial"):
        _torch_refuse("torch." + name)
    raise AttributeError("module 'torch' has no attribute '%s'" % name)


_torch_TYPENAME = {"float32": "Float", "float64": "Double", "int64": "Long", "int32": "Int", "int16": "Short",
                   "int8": "Char", "uint8": "Byte", "bool": "Bool", "complex64": "ComplexFloat",
                   "complex128": "ComplexDouble"}


def result_type(a, b):
    return _torch_ops.result_type((a, b), _torch_mod)


def promote_types(a, b):
    return _torch_ops.promote(a, b, _torch_mod)


def _torch_t(x):
    return x if isinstance(x, Tensor) else tensor(x)


def add(a, b, alpha=1):
    return _torch_t(a).add(b, alpha=alpha)


def sub(a, b, alpha=1):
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


def _torch_same(f):
    def g(x):
        return _torch_wrap(f(x._torch_a))
    return g


floor, ceil = _torch_same(np.floor), _torch_same(np.ceil)
round = _torch_same(np.round)
relu = _torch_same(lambda a: np.where(a > 0, a, np.zeros_like(a)))
Tensor.floor, Tensor.ceil, Tensor.round, Tensor.relu = floor, ceil, round, relu


def maximum(a, b):
    return _torch_wrap(_torch_ops.binary("max", a, b, _torch_mod)[0])


def minimum(a, b):
    return _torch_wrap(_torch_ops.binary("min", a, b, _torch_mod)[0])


def clamp(x, min=None, max=None):
    if min is not None:
        x = maximum(x, min)
    if max is not None:
        x = minimum(x, max)
    return x


Tensor.clamp = clamp


def where(condition, x, y):
    d = _torch_ops.result_type((x, y), _torch_mod)
    xa = x._torch_a if isinstance(x, Tensor) else x
    ya = y._torch_a if isinstance(y, Tensor) else y
    return _torch_wrap(np.where(condition._torch_a, np.asarray(xa).astype(d._torch_np), np.asarray(ya).astype(d._torch_np)))


def arange(start, end=None, step=1, dtype=None, device=None, requires_grad=False):
    _torch_check(device, requires_grad)
    return _torch_wrap(_torch_ops.arange(start, end, step, dtype, _torch_mod)[0])


def linspace(start, end, steps, dtype=None, device=None, requires_grad=False):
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
