"""Element-wise arithmetic with PyTorch's type promotion (c10's promoteTypes and at::native::result_type: tensors of
one or more dimensions decide the dtype, then 0-d tensors, then Python numbers, each only where it is of a higher
category: bool < integer < floating < complex), its broadcasting error, its integer division and power errors, and
arange and linspace as PyTorch's CPU kernels compute them.  The values are numpy arrays; the dtypes torch's."""
import math

import numpy as np

_torch_CAT = {"b": 0, "u": 1, "i": 1, "f": 2, "c": 3}


def _torch_cat(d):
    return _torch_CAT[d._torch_np.kind]


def promote(a, b, T):
    """promoteTypes for two torch dtypes."""
    if a is b:
        return a
    if a is T.bool:
        return b
    if b is T.bool:
        return a
    if {a.name, b.name} == {"uint8", "int8"}:
        return T.int16
    ca, cb = _torch_cat(a), _torch_cat(b)
    if ca != cb and min(ca, cb) == 1:
        # (an integer with a floating or complex dtype: that dtype, whatever the integer's width)
        return a if ca > cb else b
    return T._torch_of_np(np.promote_types(a._torch_np, b._torch_np))


def _torch_combine(higher, lower, T):
    # (combine_categories: the higher-priority group's dtype, unless the lower group's category is higher)
    if higher is None:
        return lower
    if lower is None:
        return higher
    if higher.is_complex:
        return higher
    if lower.is_complex:
        return higher.to_complex() if higher.is_floating_point else lower
    if higher.is_floating_point:
        return higher
    if higher is T.bool or lower.is_floating_point:
        return promote(higher, lower, T)
    return higher


def result_type(operands, T):
    """The dtype of an operation on tensors and Python numbers, as torch.result_type."""
    groups = [None, None, None]
    for x in operands:
        if isinstance(x, T.Tensor):
            g, d = (0 if x.dim() else 1), x.dtype
        elif isinstance(x, T._torch_bool):
            g, d = 2, T.bool
        elif isinstance(x, T._torch_int):
            g, d = 2, T.int64
        elif isinstance(x, T._torch_float):
            g, d = 2, T.get_default_dtype()
        elif isinstance(x, complex):
            g, d = 2, T.get_default_dtype().to_complex()
        else:
            raise TypeError("unsupported operand type: '%s'" % type(x).__name__)
        groups[g] = d if groups[g] is None else promote(groups[g], d, T)
    return _torch_combine(groups[0], _torch_combine(groups[1], groups[2], T), T)


def broadcast_check(shapes):
    """PyTorch's RuntimeError for shapes that don't broadcast."""
    n = max(len(s) for s in shapes)
    for k in range(1, n + 1):
        sizes = [s[-k] if k <= len(s) else 1 for s in shapes]
        big = [z for z in sizes if z != 1]
        if big and any(z != big[0] for z in big):
            a, b = shapes[0][-k] if k <= len(shapes[0]) else 1, shapes[1][-k] if k <= len(shapes[1]) else 1
            raise RuntimeError("The size of tensor a (%d) must match the size of tensor b (%d) at non-singleton "
                               "dimension %d" % (a, b, n - k))


def binary(op, x, y, T):
    """x op y for a tensor and a tensor or Python number (either side): the numpy array of the result and its dtype."""
    d = result_type((x, y), T)
    xa = x._torch_a if isinstance(x, T.Tensor) else x
    ya = y._torch_a if isinstance(y, T.Tensor) else y
    broadcast_check([np.shape(xa), np.shape(ya)])
    if op == "truediv" and d._torch_np.kind in "biu":
        d = T.get_default_dtype()
    if op in ("and", "or", "xor") and d._torch_np.kind in "fc":
        raise NotImplementedError('"bitwise_%s_cpu" not implemented for \'%s\'' % (op, "Float" if d is T.float32
                                  else d.name.capitalize()))
    if op in ("floordiv", "mod") and d._torch_np.kind in "iu" and np.any(np.asarray(ya) == 0):
        raise RuntimeError("ZeroDivisionError")
    if op == "pow" and d._torch_np.kind in "iu" and isinstance(y, T._torch_int) and y < 0:
        raise RuntimeError("Integers to negative integer powers are not allowed.")
    nt = d._torch_np if op not in ("eq", "ne", "lt", "le", "gt", "ge") else None
    # (a Python int wraps into a narrower integer dtype, as PyTorch's cast does)
    e = d._torch_np if nt is not None else result_type((x, y), T)._torch_np
    xa, ya = np.asarray(xa).astype(e, copy=False), np.asarray(ya).astype(e, copy=False)
    with np.errstate(all="ignore"):
        if op == "pow" and d._torch_np.kind in "iu" and np.any(ya < 0):
            # (an integer to a negative integer power: 1 for 1, +-1 for -1, else 0, as PyTorch's integral pow)
            neg = ya < 0
            r = np.power(xa, np.where(neg, 0, ya))
            r = np.where(neg, np.where(xa == 1, 1, np.where(xa == -1, np.where(ya % 2 == 0, 1, -1), 0)), r)
        else:
            r = _torch_NP[op](xa, ya)
    if nt is None:
        return np.asarray(r), T.bool
    return np.asarray(r).astype(nt, copy=False), d


_torch_NP = {"add": np.add, "sub": np.subtract, "mul": np.multiply, "truediv": np.true_divide,
             "floordiv": np.floor_divide, "mod": np.remainder, "pow": np.power, "eq": np.equal, "ne": np.not_equal,
             "lt": np.less, "le": np.less_equal, "gt": np.greater, "ge": np.greater_equal, "and": np.bitwise_and,
             "or": np.bitwise_or, "xor": np.bitwise_xor, "max": np.maximum, "min": np.minimum}


def unary_float(f, x, T):
    """A floating function of one tensor (exp, sqrt, sin, ...): integers and bools become the default dtype."""
    d = x.dtype if (x.dtype.is_floating_point or x.dtype.is_complex) else T.get_default_dtype()
    with np.errstate(all="ignore"):
        return np.asarray(f(x._torch_a.astype(d._torch_np, copy=False))).astype(d._torch_np, copy=False), d


def arange(start, end, step, dtype, T):
    if end is None:
        start, end = 0, start
    if step == 0:
        raise RuntimeError("step must be nonzero")
    if dtype is None:
        dtype = result_type([start, end, step], T)
    n = math.ceil((end - start) / step) if (end - start) * step > 0 else 0
    if dtype._torch_np.kind in "fc":
        # (in double, start + i * step, then the dtype)
        return (start + np.arange(n, dtype=np.float64) * step).astype(dtype._torch_np), dtype
    return np.array([start + k * step for k in range(n)], dtype=dtype._torch_np), dtype


def linspace(start, end, steps, dtype, T):
    dtype = dtype or T.get_default_dtype()
    if steps < 0:
        raise RuntimeError("number of steps must be non-negative")
    t = dtype._torch_np if dtype._torch_np.kind in "fc" else np.dtype(np.float64)
    out = np.zeros(steps, dtype=t)
    if steps == 1:
        out[0] = start
    elif steps > 1:
        # (the CPU kernel's: from the start up to the middle, from the end back down after it, in the dtype)
        s, e = t.type(start), t.type(end)
        step = (e - s) / t.type(steps - 1)
        half = steps // 2
        for k in range(steps):
            out[k] = s + step * t.type(k) if k < half else e - step * t.type(steps - k - 1)
    return out.astype(dtype._torch_np), dtype
