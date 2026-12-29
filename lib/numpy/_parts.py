"""numpy's functions that few programs call: a number's parts (modf, frexp, ldexp), the products of vectors along one
axis (vecdot, matvec, vecmat) and a few others.
numpy.__getattr__ imports this module at the first use of one of them (numpy._on_demand's way); they are numpy's own
(their __module__ is "numpy") and read its names at each call. unwrap, trim_zeros, rollaxis, iscomplex, isreal, extract,
compress and matrix_transpose are ported from NumPy 2.5.1 (numpy/lib and numpy/_core, BSD 3-Clause; NOTICE.md)."""
import numpy as np
from numpy._on_demand import _TwoOutputs

_any = np._builtins.any


def _plain(name, kw):
    # (the keywords whose usual value changes nothing; another one is refused by name)
    usual = {"casting": "same_kind", "order": "K", "dtype": None, "where": True, "signature": None}
    # (an array of where= is never the usual one, and has no one truth)
    more = [k for k, v in kw.items() if k not in usual or v is not usual[k] and (isinstance(v, np.ndarray) or v != usual[k])]
    if more:
        raise NotImplementedError(f"np.{name}: {', '.join(f'{k}=' for k in sorted(more))} is not supported yet")


def _loop(name, x):
    """the loop's type for x: the float NumPy's functions of one number give, sqrt's"""
    try:
        return np.sqrt(np.zeros(1, x.dtype)).dtype
    except NotImplementedError as e:
        raise NotImplementedError(np._builtins.str(e).replace("np.sqrt", f"np.{name}")) from None


def _unsupported(name):
    raise TypeError(f"ufunc '{name}' not supported for the input types, and the inputs could not be safely coerced to any "
                    "supported types according to the casting rule ''safe''")


def _outputs(name, outs, results, first):
    """the results, each stored in its output where one is given (index of the first output: first)"""
    for k, (o, r) in enumerate(zip(outs, results)):
        if o is not None:
            if not np._can_cast_rule(r.dtype, o.dtype, "same_kind"):
                raise np._UFuncTypeError(f"Cannot cast ufunc '{name}' output {f'{k + first} ' if len(outs) > 1 else ''}from {r.dtype!r} to "
                                         f"{o.dtype!r} with casting rule 'same_kind'")
            if o.shape != np.broadcast_shapes(o.shape, r.shape):
                raise ValueError(f"non-broadcastable output operand with shape {np._shape_text(o.shape)} doesn't match "
                                 f"the broadcast shape {np._shape_text(np.broadcast_shapes(o.shape, r.shape))}")
    got = []
    for o, r in zip(outs, results):
        if o is not None:
            np._store(o, r, name)
        got.append(o)
    return got


def _checked(outs):
    for o in outs:
        if o is Ellipsis:
            raise TypeError("must use `...` as `out=...` and not per-operand/in a tuple")
        if o is not None and not isinstance(o, np.ndarray):
            raise TypeError("return arrays must be of ArrayType")
        np._out_writeable(o)


class _Parts(_TwoOutputs):
    """A ufunc of one float operand and two outputs: np.modf and np.frexp."""

    def __init__(self, name, parts):
        np.ufunc.__init__(self, name, 1)
        self.nout = 2
        self._of = parts

    def __call__(self, *args, out=np._omitted, **kw):
        name = self.__name__
        if not 1 <= len(args) <= 3:
            raise TypeError(f"{name}() takes from 1 to 3 positional arguments but {len(args)} were given")
        args, more = args[:1], args[1:]
        if more:
            if out is not np._omitted:
                raise TypeError("cannot specify 'out' as both a positional and keyword argument")
            out = more + (None,) * (2 - len(more))
        scalar = out is not Ellipsis
        outs = self._pair(out)
        self._keywords(name, kw)
        r = self._ask("__call__", args, outs, kw)
        if r is not np._NOOVR:
            return r
        _checked(outs)
        subok = np._check_subok(kw.pop("subok", True))
        _plain(name, kw)
        x = np.asarray(args[0])
        if x.dtype.kind == "O" and name == "modf":
            raise NotImplementedError("np.modf of objects is not supported yet")
        if x.dtype.kind not in "biuf":
            _unsupported(name)
        dt = _loop(name, x)
        res = self._of(x.astype(dt))
        # (an output given takes part in the broadcast: the other one has its shape too)
        shapes = [x.shape] + [o.shape for o in outs if o is not None]
        try:
            shape = np.broadcast_shapes(*shapes)
        except ValueError:
            raise ValueError("operands could not be broadcast together with shapes "
                             + "".join([np._shape_text(s) + " " for s in shapes])) from None
        if shape != x.shape:
            res = [np.broadcast_to(r, shape).copy() for r in res]
        got = _outputs(name, outs, res, 1)
        return tuple([np._ufunc_result(self, args, r, subok, scalar, k) if o is None else o
                      for k, (o, r) in enumerate(zip(got, res))])

    def outer(self, *args, **kw):
        raise ValueError("outer product only supported for binary functions")


def _modf(x):
    whole = np.asarray(np.trunc(x))
    with np.errstate(all="ignore"):
        part = np.where(np.isinf(x), 0.0, x - whole).astype(x.dtype)
    return np.asarray(np.copysign(part, x)), whole


def _frexp(x):
    m, e = np._np.frexp_parts(x)
    return m.astype(x.dtype), e


modf, frexp = _Parts("modf", _modf), _Parts("frexp", _frexp)


class _Ldexp(np.ufunc):
    """np.ldexp: a float operand times 2 to the power of an integer one, rounded once."""

    def __init__(self):
        np.ufunc.__init__(self, "ldexp", 2)

    def __call__(self, *args, out=np._omitted, **kw):
        if not 2 <= len(args) <= 3:
            raise TypeError(f"ldexp() takes from 2 to 3 positional arguments but {len(args)} {'was' if len(args) == 1 else 'were'} given")
        if len(args) == 3:
            if out is not np._omitted:
                raise TypeError("cannot specify 'out' as both a positional and keyword argument")
            args, out = args[:2], args[2]
        scalar = out is not Ellipsis
        _TwoOutputs._keywords(self, "ldexp", kw)
        outs = np._outs(out)
        if outs is not np._NOOVR:
            found = np._overriders(args + tuple(outs))
            if found:
                return np._dispatch(self, "__call__", args, dict({"out": tuple(outs)} if outs else {}, **kw), found)
        o = None if out is np._omitted or out is Ellipsis else np._ufunc_out(out)
        _checked((o,))
        subok = np._check_subok(kw.pop("subok", True))
        _plain("ldexp", kw)
        x, k = [np.asarray(a) for a in np._default_operands(args)]
        if x.dtype.kind not in "biuf" or k.dtype.kind not in "biu" or k.dtype == np.uint64:
            _unsupported("ldexp")
        if type(args[0]) is np._builtins.int:
            raise NotImplementedError("np.ldexp of a Python int (NumPy computes it in float16): float16 (half precision) is "
                                      "not supported yet; give a float")
        dt = _loop("ldexp", x)
        shape = np.broadcast_shapes(x.shape, k.shape)
        x, k = np.broadcast_to(x, shape), np.broadcast_to(k, shape).astype(np.int64)
        with np.errstate(all="ignore"):
            r = np._np.ldexp_scaled(x, k).astype(dt)
        if np._fp_watch:
            small = (np.absolute(r) < np.finfo(dt).tiny) & (x != 0)
            np._fp_report("ldexp", over=np._builtins.bool((np.isinf(r) & np.isfinite(x)).any()),
                          under=np._builtins.bool((small & (np._np.ldexp_scaled(np.asarray(r), np.asarray(-k)) != x)).any()))
        if _outputs("ldexp", (o,), (r,), 2)[0] is not None:
            return o
        return np._ufunc_result(self, args, r, subok, scalar)

    def _no(self, *args, **kw):
        raise NotImplementedError("np.ldexp's methods are not supported yet: call it")
    reduce = accumulate = reduceat = at = outer = _no


ldexp = _Ldexp()


class _Product(np.ufunc):
    """A product of vectors along one axis, by matmul: np.vecdot, np.matvec and np.vecmat (the first operand of vecdot
    and vecmat conjugated)."""

    def __init__(self, name, signature):
        np.ufunc.__init__(self, name, 2)
        self.signature = signature

    def __call__(self, *args, out=np._omitted, axis=np._omitted, axes=np._omitted, keepdims=np._omitted, **kw):
        name = self.__name__
        if not 2 <= len(args) <= 3:
            raise TypeError(f"{name}() takes from 2 to 3 positional arguments but {len(args)} {'was' if len(args) == 1 else 'were'} given")
        if len(args) == 3:
            if out is not np._omitted:
                raise TypeError("cannot specify 'out' as both a positional and keyword argument")
            args, out = args[:2], args[2]
        for k, v in (("axis", axis), ("axes", axes), ("keepdims", keepdims)):
            if v is not np._omitted:
                kw[k] = v
        scalar = out is not Ellipsis
        outs = np._outs(out)
        if outs is not np._NOOVR:
            found = np._overriders(args + tuple(outs))
            if found:
                return np._dispatch(self, "__call__", args, dict({"out": tuple(outs)} if outs else {}, **kw), found)
        kw.pop("axis", None)
        subok = np._check_subok(kw.pop("subok", True))
        o = None if out is np._omitted or out is Ellipsis else np._ufunc_out(out)
        _checked((o,))
        _plain(name, kw)
        a, b = [np.asarray(x) for x in args]
        if _any(x.dtype.kind not in "biufcO" for x in (a, b)):
            _unsupported(name)
        if axis is not np._omitted:
            if name != "vecdot":
                raise TypeError(f"{name}: axis can only be used with a single shared core dimension, not with the 2 distinct "
                                f"ones implied by signature {self.signature}.")
            a, b = [x if x.ndim == 0 else np.moveaxis(x, np._normalize_axis_index(axis, x.ndim), -1) for x in (a, b)]
        core = [2 if s == "matrix" else 1 for s in self._shapes()]
        for i, (x, n) in enumerate(zip((a, b), core)):
            if x.ndim < n:
                raise ValueError(f"{name}: Input operand {i} does not have enough dimensions (has {x.ndim}, gufunc core with "
                                 f"signature {self.signature} requires {n})")
        n, m = a.shape[-1], b.shape[-2 if core[1] == 2 else -1]
        if n != m:
            raise ValueError(f"{name}: Input operand 1 has a mismatch in its core dimension 0, with gufunc signature "
                             f"{self.signature} (size {m} is different from {n})")
        if name != "matvec":
            a = np.conjugate(a) if a.dtype.kind in "cO" else a
            a = a[..., None, :]
        r = np.asarray(np.matmul(a, b if core[1] == 2 else b[..., None]))
        if core[1] == 1:
            r = r[..., 0]
        if name != "matvec":
            r = r[..., 0, :] if core[1] == 2 else r[..., 0]
        r = np.asarray(r)
        if o is not None:
            _outputs(name, (o,), (r,), 2)
            return o
        return np._ufunc_result(self, args, r, subok, scalar)

    def _shapes(self):
        return {"vecdot": ("vector", "vector"), "matvec": ("matrix", "vector"), "vecmat": ("vector", "matrix")}[self.__name__]

    def _no(self, *args, **kw):
        raise RuntimeError("Reduction not defined on ufunc with signature")
    reduce = accumulate = reduceat = _no

    def at(self, *args, **kw):
        raise TypeError(f"{self.__name__}.at does not support ufunc with non-trivial signature: {self.__name__} has signature {self.signature}.")

    def outer(self, *args, **kw):
        raise TypeError("method outer is not allowed in ufunc with non-trivial signature")


vecdot = _Product("vecdot", "(n),(n)->()")
matvec = _Product("matvec", "(m,n),(n)->(m)")
vecmat = _Product("vecmat", "(n),(n,m)->(m)")


def isreal(x):
    return np.imag(x) == 0


def iscomplex(x):
    ax = np.asanyarray(x)
    if issubclass(ax.dtype.type, np.complexfloating):
        return ax.imag != 0
    res = np.zeros(ax.shape, np.bool_)
    return res[()]  # convert to scalar if needed


def matrix_transpose(x, /):
    x = np.asanyarray(x)
    if x.ndim < 2:
        raise ValueError(f"Input array must be at least 2-dimensional, but it is {x.ndim}")
    return np.swapaxes(x, -1, -2)


def compress(condition, a, axis=None, out=None):
    method = getattr(a, "compress", None)
    return np.asarray(a).compress(condition, axis, out) if method is None else method(condition, axis=axis, out=out)


def _compress(a, condition, axis, out):
    condition = np.asarray(condition)
    if condition.ndim != 1:
        raise ValueError("condition must be a 1-d array")
    return np.take(a, np.nonzero(condition)[0], axis, out)


def extract(condition, arr):
    return np.take(np.ravel(arr), np.nonzero(np.ravel(condition))[0])


def rollaxis(a, axis, start=0):
    n = a.ndim
    axis = np._normalize_axis_index(axis, n)
    if start < 0:
        start += n
    msg = "'%s' arg requires %d <= %s < %d, but %d was passed in"
    if not (0 <= start < n + 1):
        raise np.exceptions.AxisError(msg % ('start', -n, 'start', n + 1, start))
    if axis < start:
        # it's been removed
        start -= 1
    if axis == start:
        return a[...]
    axes = list(range(n))
    axes.remove(axis)
    axes.insert(start, axis)
    return a.transpose(axes)


def _arg_trim_zeros(filt):
    nonzero = (
        np.argwhere(filt)
        if filt.dtype.kind != "O"
        # Historically, `trim_zeros` treats `None` in an object array
        # as non-zero while argwhere doesn't, account for that
        else np.argwhere(filt != 0)
    )
    if nonzero.size == 0:
        start = stop = np.array([], dtype=np.intp)
    else:
        start = nonzero.min(axis=0)
        stop = nonzero.max(axis=0)
    return start, stop


def trim_zeros(filt, trim='fb', axis=None):
    filt_ = np.asarray(filt)

    trim = trim.lower()
    if trim not in {"fb", "bf", "f", "b"}:
        raise ValueError(f"unexpected character(s) in `trim`: {trim!r}")
    if axis is None:
        axis_tuple = tuple(range(filt_.ndim))
    else:
        axis_tuple = np._normalize_axis_tuple(axis, filt_.ndim, argname="axis")

    if not axis_tuple:
        # No trimming requested -> return input unmodified.
        return filt

    start, stop = _arg_trim_zeros(filt_)
    stop = stop + 1  # Adjust for slicing

    if start.size == 0:
        # filt is all-zero -> assign same values to start and stop so that
        # resulting slice will be empty
        start = stop = np.zeros(filt_.ndim, dtype=np.intp)
    else:
        if 'f' not in trim:
            start = (None,) * filt_.ndim
        if 'b' not in trim:
            stop = (None,) * filt_.ndim

    sl = tuple(slice(start[ax], stop[ax]) if ax in axis_tuple else slice(None)
               for ax in range(filt_.ndim))
    if len(sl) == 1:
        # filt is 1D -> avoid multi-dimensional slicing to preserve
        # non-array input types
        return filt[sl[0]]
    return filt[sl]


def unwrap(p, discont=None, axis=-1, *, period=2 * np.pi):
    p = np.asarray(p)
    nd = p.ndim
    dd = np.diff(p, axis=axis)
    if discont is None:
        discont = period / 2
    slice1 = [slice(None, None)] * nd     # full slices
    slice1[axis] = slice(1, None)
    slice1 = tuple(slice1)
    dtype = np.result_type(dd, period)
    if np.issubdtype(dtype, np.integer):
        interval_high, rem = np._builtins.divmod(period, 2)
        boundary_ambiguous = rem == 0
    else:
        interval_high = period / 2
        boundary_ambiguous = True
    interval_low = -interval_high
    ddmod = np.mod(dd - interval_low, period) + interval_low
    if boundary_ambiguous:
        # for `mask = (abs(dd) == period/2)`, the above line made
        # `ddmod[mask] == -period/2`. correct these such that
        # `ddmod[mask] == sign(dd[mask])*period/2`.
        np.copyto(ddmod, interval_high,
                  where=(ddmod == interval_low) & (dd > 0))
    ph_correct = ddmod - dd
    np.copyto(ph_correct, 0, where=np.absolute(dd) < discont)
    up = np.array(p, copy=True, dtype=dtype)
    up[slice1] = p[slice1] + ph_correct.cumsum(axis)
    return up


for _f in (isreal, iscomplex, matrix_transpose, compress, extract, rollaxis, trim_zeros, unwrap):
    _f.__module__ = "numpy"
del _f
