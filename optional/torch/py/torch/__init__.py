"""A small subset of PyTorch for teaching notebooks: CPU tensors held as numpy arrays, with PyTorch's dtypes, its
default float32, its printing and its errors where they differ from numpy's.  No autograd, torch.nn, torch.optim or
devices other than the CPU: those are refused by name.  Every tensor operation goes through the numpy array in
`_torch_a`, so another backend could hold the data instead."""
import numpy as np

from torch._torch_str import get_printoptions, set_printoptions, tensor_repr as _torch_repr

__version__ = "2.15.0+sagebrush"
_torch_bool, _torch_int, _torch_float = bool, int, float  # (before torch.bool, torch.int and torch.float shadow them)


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
    if "c" in kinds or any(isinstance(k, dtype) and k.is_complex for k in kinds):
        return get_default_dtype().to_complex()
    if "f" in kinds or any(isinstance(k, dtype) and k.is_floating_point for k in kinds):
        return get_default_dtype()
    if "i" in kinds or any(isinstance(k, dtype) and k is not bool for k in kinds):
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

    def __format__(self, spec):
        if self._torch_a.ndim == 0:
            return format(self.item(), spec)
        return format(repr(self), spec)


def _torch_dim(d, n):
    if not -max(n, 1) <= d < max(n, 1):
        raise IndexError("Dimension out of range (expected to be in range of [%d, %d], but got %d)"
                         % (-max(n, 1), max(n, 1) - 1, d))
    return d % max(n, 1)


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
