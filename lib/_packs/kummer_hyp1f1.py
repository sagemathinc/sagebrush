"""scipy.special.hyp0f1, hyp1f1 and hyperu over the kernel of engine/algo-kummer-hyp1f1.

Real hyp1f1 and hyperu have a faster kernel of their own (src/runtime/hyp1f1.ts); here they come for the elements that
one refuses.
"""

import numpy as np
import _algos

_WHICH = {"hyp0f1": 0.0, "hyp1f1": 1.0, "hyperu": 2.0}
# The work the pack does before it says that more is needed: steps of a sum and bits of a number.  They grow until the value is
# there, or until the most that its arithmetic can hold: then it is no lack of work.
_FIRST, _LAST = (200_000, 12_000), (2 ** 53, 2 ** 22)


def _kernel(name, columns, n):
    """the values at float64 columns (None: no such argument; one number serves for all), their imaginary parts or None, and
    where there is no value"""
    limits, todo, out, why = _FIRST, None, None, None
    while True:
        got = _algos.call("kummer", "hyp1f1", columns, (_WHICH[name], *limits))
        *parts, said = got
        if todo is None:
            out, why = parts, said
        else:
            for whole, part in zip(out, parts):
                whole[todo] = part
            why[todo] = said
        todo = np.flatnonzero(why == 1)
        if not todo.size or limits == _LAST:
            return out[0], out[1] if len(out) > 1 else None, np.flatnonzero(why)
        if todo.size < said.size:
            again = why == 1 if said.size == n else said == 1
            columns = [v if v is None or v.size == 1 else v[again] for v in columns]
        limits = tuple(min(k * v, most) for k, v, most in zip((4, 2), limits, _LAST))


def _pack(name, columns):
    """the values at columns of one loop's type: float64 or complex128"""
    n = columns[0].size
    x = columns[-1]
    if x.dtype.kind == "c":
        x = x.astype(np.complex128)
        ends = [x.real.copy(), x.imag.copy()]
    else:
        ends = [x.astype(np.float64), None]
    real = [v.astype(np.float64) for v in columns[:-1]]
    if n > 1:
        real = [v[:1] if (v == v[0]).all() else v for v in real]
    a = real[0] if len(real) == 2 else None
    b = real[-1]
    # (n elements also where every column is one number for all)
    re, im, refused = _kernel(name, [a, b, *ends], n)
    if refused.size:
        i = refused[0]
        raise NotImplementedError("scipy.special.%s(%s): the value is beyond the range or the precision of Sagebrush's arithmetic"
                                  % (name, ", ".join(repr(v[i].item()) for v in columns)))
    if im is None:
        out = re
    else:
        out = np.empty(n, np.complex128)
        out.real, out.imag = re, im
    if name != "hyperu":
        _limits(out, name, a, b, x)
    return out


def _limits(out, name, a, b, x):
    """The values where b is infinite, which the pack leaves out, as limits (M's as the real hyp1f1 has them), and SciPy's
    of hyp0f1 at a pole and at z = 0."""
    def put(where, value):
        if where.any():
            out[np.broadcast_to(where, out.shape)] = value

    known = ~np.isnan(x)
    if name == "hyp0f1":
        put((b == np.inf) & np.isfinite(x) | np.isnan(b) & (x == 0), 1)
        if x.dtype.kind == "c":
            put((b <= 0) & (b == np.floor(b)), complex(np.nan, 0))
        return
    ends = (a <= 0) & (a == np.floor(a)) & np.isfinite(a)
    put(((b == np.inf) & np.isfinite(a) | (b == -np.inf) & ends) & np.isfinite(x) | (a == 0) & ~np.isnan(b) & known, 1)
    # (for an infinite a a limit is known at a pole; and on the real axis, where the real function has it)
    put(np.isinf(a) & (b <= 0) & (b == np.floor(b)) & np.isfinite(b) & known, np.inf)
    axis = np.flatnonzero(np.broadcast_to((np.isinf(a) | np.isinf(b)) & (x.imag == 0), out.shape))
    if axis.size:
        from _numpy import _confluent
        real = _confluent(name, *(np.broadcast_to(v, out.shape)[axis] for v in (a, b, x.real)))
        out[axis] = np.where(np.isnan(real), complex(np.nan, np.nan), real)


def values(name, columns):
    """The function at dense columns of one type (float32, float64, complex64 or complex128): a column of the last one's type."""
    char = columns[-1].dtype.char
    if not columns[0].size:
        return np.empty(0, char)
    with np.errstate(over="ignore", under="ignore", invalid="ignore"):
        if name == "hyp0f1" or char in "FD":
            return _pack(name, columns).astype(char)
        from _numpy import _confluent
        out, i, hard = np.empty(columns[0].size, char), 0, []
        while i < out.size:
            rest = [v[i:] for v in columns]
            got = _confluent(name, *rest)
            if type(got) is not int:
                out[i:] = got
                break
            # (it tells only which element it refuses, the first: those before it once more)
            if got:
                out[i:i + got] = _confluent(name, *(v[:got] for v in rest))
            hard.append(i + got)
            i += got + 1
        if hard:
            out[hard] = _pack(name, [v[hard] for v in columns])
        return out
