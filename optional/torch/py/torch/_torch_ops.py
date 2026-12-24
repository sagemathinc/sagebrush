"""Element-wise arithmetic with PyTorch's type promotion (c10's promoteTypes and at::native::result_type: tensors of
one or more dimensions decide the dtype, then 0-d tensors, then Python numbers, each only where it is of a higher
category: bool < integer < floating < complex), its broadcasting error, its integer division, power and bool errors,
and arange and linspace as PyTorch's CPU kernels compute them.  The values are numpy arrays; the dtypes torch's."""
import itertools
import math
import struct
from fractions import Fraction

import numpy as np

NO_ALPHA = object()


def promote(a, b, T):
    """promoteTypes for two torch dtypes."""
    return T._torch_promote(a, b)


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
        else:
            g, d = 2, T._torch_scalar_dtype(x)
            if d is None:
                raise TypeError("unsupported operand type: '%s'" % type(x).__name__)
        groups[g] = d if groups[g] is None else promote(groups[g], d, T)
    return _torch_combine(groups[0], _torch_combine(groups[1], groups[2], T), T)


def broadcast_check(shapes):
    """PyTorch's RuntimeError for shapes that don't broadcast: the first pair that doesn't, from the last dimension."""
    n = max(len(s) for s in shapes)
    for k in range(1, n + 1):
        for i in range(len(shapes)):
            for j in range(i + 1, len(shapes)):
                a = shapes[i][-k] if k <= len(shapes[i]) else 1
                b = shapes[j][-k] if k <= len(shapes[j]) else 1
                if a != b and a != 1 and b != 1:
                    raise RuntimeError("The size of tensor a (%d) must match the size of tensor b (%d) at "
                                       "non-singleton dimension %d" % (a, b, n - k))


def _torch_name(d, T):
    return T._torch_TYPENAME[d.name]


def operand(v, d, T, checked=True):
    """A tensor's array or a Python number in dtype d: checked for overflow, as c10's checked scalar cast (pow's
    exponent, where's operands), or wrapped, as a number in arithmetic is (a 0-d tensor, cast)."""
    if isinstance(v, T.Tensor):
        return v._torch_a.astype(d._torch_np, copy=False)
    if checked and not T._torch_fits(d, v):
        T._torch_overflow(d)
    return T._torch_cast(v, d)


def _torch_dt(v, T):
    return v.dtype if isinstance(v, T.Tensor) else T.bool if isinstance(v, T._torch_bool) else None


_torch_BOOL_REFUSED = {"floordiv": '"div_floor_cpu"', "mod": '"remainder_cpu"', "pow": '"pow"'}
_torch_MASK = ("Subtraction, the `-` operator, with a bool tensor is not supported. If you are trying to invert a "
               "mask, use the `~` or `logical_not()` operator instead.")


def binary(op, x, y, T, alpha=NO_ALPHA):
    """x op y (x + alpha * y for add and sub) for a tensor and a tensor or Python number (either side): the numpy
    array of the result and its dtype."""
    x, y = T._torch_number(x), T._torch_number(y)
    if alpha is not NO_ALPHA:
        if isinstance(alpha, T.Tensor) and not alpha.dim():
            alpha = alpha.item()
        alpha = T._torch_real64(alpha)
        if T._torch_scalar_dtype(alpha) is None:
            raise TypeError("%s(): argument 'alpha' must be Number, not %s" % (op, type(alpha).__name__))
    d = result_type((x, y), T)
    if op == "sub" and (d is T.bool or T.bool in (_torch_dt(x, T), _torch_dt(y, T))):
        if _torch_dt(x, T) is T.bool and _torch_dt(y, T) is T.bool:
            raise NotImplementedError("Subtraction, the `-` operator, with two bool tensors is not supported. Use "
                                      "the `^` or `logical_xor()` operator instead.")
        raise NotImplementedError(_torch_MASK)
    broadcast_check([x._torch_a.shape if isinstance(x, T.Tensor) else (),
                     y._torch_a.shape if isinstance(y, T.Tensor) else ()])
    if d is T.bool and op in _torch_BOOL_REFUSED:
        raise NotImplementedError("%s not implemented for 'Bool'" % _torch_BOOL_REFUSED[op])
    if alpha is not NO_ALPHA:
        if d._torch_kind in "biu" and isinstance(alpha, (T._torch_float, complex)):
            raise RuntimeError("For integral input tensors, argument alpha must not be a floating point number.")
        if type(alpha) is T._torch_bool and d is not T.bool:
            raise RuntimeError("Boolean alpha only supported for Boolean results.")
        if isinstance(alpha, complex) and not d.is_complex:
            raise RuntimeError("For non-complex input tensors, argument alpha must not be a complex number.")
        if op == "sub":
            # (subtraction adds -alpha, which is what must fit; -2^63 has no negative in int64, where it is its own
            # modulo 2^64; PyTorch keeps it for a float result too, with the wrong sign)
            alpha = -alpha if d is not T.int64 or alpha != -9223372036854775808 else alpha
            op = "add"
        if not T._torch_fits(d, alpha):
            T._torch_overflow(d)
    if op == "truediv" and d._torch_kind in "biu":
        d = T.get_default_dtype()
    if op in ("and", "or", "xor") and d._torch_kind in "fc":
        raise NotImplementedError('"bitwise_%s_cpu" not implemented for \'%s\'' % (op, _torch_name(d, T)))
    if op in ("lt", "le", "gt", "ge") and d.is_complex:
        raise NotImplementedError('"%s_cpu" not implemented for \'%s\'' % (op, _torch_name(d, T)))
    if op in ("max", "min") and d.is_complex:
        raise TypeError("%s not implemented for complex tensors." % ("maximum" if op == "max" else "minimum"))
    if op == "pow" and d._torch_kind in "iu" and isinstance(y, T._torch_int) and type(y) is not T._torch_bool \
            and y < 0:
        raise RuntimeError("Integers to negative integer powers are not allowed.")
    cmp = op in ("eq", "ne", "lt", "le", "gt", "ge")
    e = result_type((x, y), T) if cmp or op == "truediv" else d
    if op == "truediv":
        e = d
    # (pow's exponent is checked for an integer dtype only, and its base never)
    with np.errstate(all="ignore"):
        xa, ya = operand(x, e, T, False), operand(y, e, T, op == "pow" and e._torch_kind in "biu")
    if op in ("floordiv", "mod") and e._torch_kind in "iu" and np.asarray(xa).size and np.any(ya == 0):
        raise RuntimeError("ZeroDivisionError")
    with np.errstate(all="ignore"):
        if alpha is not NO_ALPHA:
            if e._torch_kind == "f":
                # (alpha cast to the dtype first, then a + alpha * b one fused multiply-add in the dtype, as
                # PyTorch's kernel: float16/bfloat16 computed in float32)
                w = np.float64 if e._torch_np == np.float64 else np.float32
                al = float(np.asarray(alpha).astype(e._torch_np if w == np.float64 else np.float32))
                r = _torch_fma_add(xa, al, ya, w)
            elif e._torch_kind == "c":
                w = np.dtype(e._torch_np)
                r = xa.astype(w) + (np.asarray(alpha).astype(w) * ya.astype(w))
            else:
                r = np.add(xa, (np.asarray(alpha).astype(np.int64) * ya.astype(np.int64)).astype(e._torch_np))
        elif op == "pow" and e._torch_kind in "iu" and np.any(ya < 0):
            # (an integer to a negative integer power: 1 for 1, +-1 for -1, else 0, as PyTorch's integral pow)
            neg = ya < 0
            r = np.power(xa, np.where(neg, 0, ya))
            r = np.where(neg, np.where(xa == 1, 1, np.where(xa == -1, np.where(ya % 2 == 0, 1, -1), 0)), r)
        elif op in ("max", "min"):
            # (NaN from either side; at equal values the first operand's, so -0.0 and 0.0 keep their places)
            r = np.where((xa > ya if op == "max" else xa < ya) | (xa == ya), xa, ya)
            if e._torch_kind == "f":
                r = np.where(np.isnan(xa), xa, np.where(np.isnan(ya), ya, r))
        else:
            r = _torch_NP[op](xa, ya)
    if cmp:
        return np.asarray(r), T.bool
    return np.asarray(r).astype(d._torch_np, copy=False), d


_torch_NP = {"add": np.add, "sub": np.subtract, "mul": np.multiply, "truediv": np.true_divide,
             "floordiv": np.floor_divide, "mod": np.remainder, "pow": np.power, "eq": np.equal, "ne": np.not_equal,
             "lt": np.less, "le": np.less_equal, "gt": np.greater, "ge": np.greater_equal, "and": np.bitwise_and,
             "or": np.bitwise_or, "xor": np.bitwise_xor}


def unary_float(f, x, T):
    """A floating function of one tensor (exp, sqrt, sin, ...): integers and bools become the default dtype."""
    d = x.dtype if (x.dtype.is_floating_point or x.dtype.is_complex) else T.get_default_dtype()
    with np.errstate(all="ignore"):
        return np.asarray(f(x._torch_a.astype(d._torch_np, copy=False))).astype(d._torch_np, copy=False), d


def fma(a, b, c):
    """a * b + c rounded once to a double, as the vectorized kernels' fused multiply-add (exactly, through fractions;
    a zero sum signed as IEEE's: -0 only when the product and c are both zeros of that sign)."""
    if not (math.isfinite(a) and math.isfinite(b) and math.isfinite(c)):
        return a * b + c
    r = Fraction(a) * Fraction(b) + Fraction(c)
    if r == 0:
        p = math.copysign(0.0, a) * math.copysign(0.0, b) if a == 0 or b == 0 else None
        if p is not None and c == 0:
            return p + c
        return 0.0
    try:
        return float(r)
    except OverflowError:
        return math.inf if r > 0 else -math.inf


def _torch_fma32(a, b, c):
    """a * b + c rounded once to float32 (exactly, through fractions: the float32 nearest the exact value, ties to
    even), returned as a double."""
    if not (math.isfinite(a) and math.isfinite(b) and math.isfinite(c)):
        return float(np.float32(a * b + c))
    x = Fraction(a) * Fraction(b) + Fraction(c)
    if x == 0:
        return fma(a, b, c)
    g = np.float32(fma(a, b, c))
    if not np.isfinite(g):
        return float(g)
    best = None
    for cand in (np.nextafter(g, np.float32(-np.inf)), g, np.nextafter(g, np.float32(np.inf))):
        if not np.isfinite(cand):
            continue
        d = abs(Fraction(float(cand)) - x)
        if best is None or d < best[0] or (d == best[0] and struct.unpack('<I', struct.pack('<f', float(cand)))[0] % 2 == 0):
            best = (d, cand)
    return float(best[1])


def _torch_fma_add(xa, alpha, ya, w):
    """xa + alpha * ya, each element one fused multiply-add rounded once to w (float64 or float32), as PyTorch's
    add/sub kernel (vec::fmadd): exactly where the product is exact in double, through fractions where it is not."""
    xa = np.asarray(xa, dtype=np.float64)
    ya = np.asarray(ya, dtype=np.float64)
    xa, ya = np.broadcast_arrays(xa, ya)
    p = alpha * ya
    # (the product exact in double: float32 operands always (24 + 24 bits); float64 ones when Dekker's error is 0)
    if w == np.float32:
        exact = np.isfinite(p)
    else:
        def split(v):
            c = 134217729.0 * v
            h = c - (c - v)
            return h, v - h
        with np.errstate(all="ignore"):
            ah, al = split(np.float64(alpha))
            yh, yl = split(ya)
            err = ((ah * yh - p) + ah * yl + al * yh) + al * yl
            # (Dekker's error is itself exact only while the product is far from underflow: below 2^-969 a
            # rounded or flushed product can show a zero error, so those, zeros of a nonzero product included,
            # go through fractions)
            exact = np.isfinite(p) & (err == 0) & (np.abs(ya) < 1e300) & (abs(alpha) < 1e300) & \
                ((np.abs(p) >= 2.0 ** -969) | (ya == 0) | (alpha == 0))
    s = xa + p
    if w == np.float32:
        # (s rounded once to double, then to float32: a second rounding only matters when s is a float32 midpoint
        # and the exact sum lies past it; TwoSum's error tells which side)
        bb = s - xa
        e = (xa - (s - bb)) + (p - bb)
        r = s.astype(np.float32)
        toward = np.nextafter(s, np.where(e > 0, np.inf, -np.inf))
        r2 = toward.astype(np.float32)
        mid = (r.astype(np.float64) + r2.astype(np.float64)) / 2 == s
        fix = exact & (e != 0) & (r != r2) & mid
        r = np.where(fix, r2, r)
    else:
        r = s.copy()
    out = np.array(r, dtype=w)
    if not exact.all():
        for i in itertools.product(*(range(k) for k in out.shape)):
            if not exact[i]:
                out[i] = fma(float(alpha), float(ya[i]), float(xa[i]))
    return out


def _torch_num(v):
    return repr(v) if isinstance(v, float) and not math.isfinite(v) else str(v)


def _torch_count(start, end, step, dtype, T):
    # (PyTorch's arange size: exactly in integers for int64 with integer bounds and step; otherwise
    # ceil((end - start) / step) in double, the bounds first converted to doubles)
    if dtype is T.int64 and not any(isinstance(v, float) for v in (start, end, step)):
        return -((start - end) // step)
    return math.ceil((float(end) - float(start)) / float(step))


def arange(start, end, step, dtype, T):
    if end is None:
        start, end = 0, start
    if dtype is None:
        dtype = result_type([start, end, step], T)
    if dtype is T.bool or dtype.is_complex:
        raise NotImplementedError('"arange_cpu" not implemented for \'%s\'' % _torch_name(dtype, T))
    if not (math.isfinite(start) and math.isfinite(end)):
        raise RuntimeError("unsupported range: %s -> %s" % (_torch_num(start), _torch_num(end)))
    if not math.isfinite(step):
        raise RuntimeError("step must be finite but got %s" % _torch_num(step))
    if step == 0:
        raise RuntimeError("step must be nonzero")
    if (step > 0 and end < start) or (step < 0 and end > start):
        raise RuntimeError("upper bound and lower bound inconsistent with step sign")
    n = _torch_count(start, end, step, dtype, T)
    if dtype._torch_kind in "iu":
        # (the length from the bounds; the elements from the start and step cast to integers, exactly, wrapping)
        s, k = int(start), int(step)
        return np.array([s + i * k for i in range(n)], dtype=np.int64).astype(dtype._torch_np), dtype
    # (PyTorch's CPU kernel, in double: blocks of two vectors (4 doubles or 8 floats each, AVX2's widths), each
    # vector's base fma(step, idx, start), rounded to the dtype, and its lanes fma(j, step, base); the elements
    # after the last whole pair of vectors fma(step, i, start); every value then rounded to the dtype)
    s, k = float(start), float(step)
    f32 = dtype._torch_np != np.float64
    V = 8 if f32 else 4
    out = [0.0] * n
    i = 0
    while i + 2 * V <= n:
        for _ in range(2):
            b = fma(k, float(i), s)
            if f32:
                b = float(np.float32(b))
            for j in range(V):
                out[i + j] = fma(float(j), k, b)
            i += V
    for q in range(i, n):
        out[q] = fma(k, float(q), s)
    return np.array(out, dtype=np.float64).astype(dtype._torch_np), dtype


def linspace(start, end, steps, dtype, T):
    if dtype is None:
        dtype = T.get_default_dtype().to_complex() if isinstance(start, complex) or isinstance(end, complex) \
            else T.get_default_dtype()
    if dtype is T.bool:
        raise NotImplementedError('"linspace_cpu" not implemented for \'Bool\'')
    if not dtype.is_complex and (isinstance(start, complex) or isinstance(end, complex)):
        raise RuntimeError("torch.linspace(): inferred dtype %s can't be safely cast to passed dtype %s"
                           % (T.get_default_dtype().to_complex()._torch_c, T._torch_TYPENAME[dtype.name]))
    if steps < 0:
        raise RuntimeError("number of steps must be non-negative")
    if dtype._torch_kind in "iu":
        # (the bounds cast to the dtype first, checked as c10's cast, then the double kernel, truncated)
        for v in (start, end)[:steps]:
            if not T._torch_fits(dtype, v):
                T._torch_overflow(dtype)
        # (each bound to the dtype as c10's cast does: truncated, then wrapped into it, so -3 in uint8 is 253)
        start, end = [int(np.array(math.trunc(v), dtype=np.int64).astype(dtype._torch_np))
                      for v in (start, end)[:steps]] + [0] * (2 - min(steps, 2))
        work = np.dtype(np.float64)
    else:
        for v in (start, end)[:steps]:
            if not T._torch_fits(dtype, v):
                T._torch_overflow(dtype)
        start, end = [T._torch_cast(v, dtype).item() for v in (start, end)[:steps]] + [0.0] * (2 - min(steps, 2))
        work = dtype._torch_np
    out = [0.0] * steps
    if steps == 1:
        out[0] = start
    elif steps > 1:
        # (the CPU kernel's: from the start up to the middle, from the end back down after it, each a fused
        # multiply-add in the working dtype; for float32 and complex the double result rounded once)
        s, e = work.type(start), work.type(end)
        step = (e - s) / work.type(steps - 1)
        half = steps // 2
        for k in range(steps):
            if work.kind == "c":
                # (componentwise in the complex dtype's real type: the step (end - start) / (steps - 1), then start + step * k
                # or end - step * (steps - 1 - k), each a fused multiply-add rounded once to that type, as the kernel's)
                r = np.float32 if work == np.complex64 else np.float64
                f = _torch_fma32 if r is np.float32 else fma
                st = [float((r(e.real) - r(s.real)) / r(steps - 1)), float((r(e.imag) - r(s.imag)) / r(steps - 1))]
                if k < half:
                    out[k] = complex(f(st[0], float(k), float(r(s.real))), f(st[1], float(k), float(r(s.imag))))
                else:
                    j = float(steps - k - 1)
                    out[k] = complex(f(-st[0], j, float(r(e.real))), f(-st[1], j, float(r(e.imag))))
            elif k < half:
                out[k] = fma(float(step), float(k), float(s))
            else:
                out[k] = fma(-float(step), float(steps - k - 1), float(e))
    return np.array(out).astype(work).astype(dtype._torch_np), dtype
