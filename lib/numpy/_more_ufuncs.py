"""Seldom-used ufuncs, loaded at the first use of one of them: modf, frexp, ldexp, bitwise_count and the products of
vectors vecdot, matvec and vecmat. Their loops, the choice among them and the words of the errors are NumPy 2.5.1's."""

import operator

import numpy as np
from numpy import _ufunc_loops as _L

_builtins, _np, _omitted = np._builtins, np._np, np._omitted
_NO_LOOP = "ufunc '%s' not supported for the input types, and the inputs could not be safely coerced to any supported types " \
           "according to the casting rule ''safe''"


def _unsupported(name, codes):
    if _builtins.any(c in "egG" for c in codes):
        raise NotImplementedError(f"{name}: NumPy computes this in float16 (for bool, int8 and uint8 inputs) or in long double, "
                                  "which are not supported yet")


class _Loops(np.ufunc):
    """A ufunc whose loops have inputs and outputs of different types, or two outputs: types lists them as (inputs,
    outputs), kernel(name, *arrays) computes one from arrays of its input types, in C order, and gives a list of its
    outputs' arrays"""

    def __init__(self, name, types, kernel):
        ins, outs = types[0]
        np.ufunc.__init__(self, name, len(ins))
        self.nout, self._types, self._kernel, self._plain = len(outs), types, kernel, False

    def _read(self, args, out, kw):
        # (a call's arguments as NumPy checks them, in its order: (True, the inputs, a tuple of outs, where, casting, order,
        # subok, whether a scalar may be given), or (False, an operand's __array_ufunc__'s answer))
        name, nin, nout = self.__name__, self.nin, self.nout
        if not nin <= len(args) <= nin + nout:
            raise TypeError(f"{name}() takes from {nin} to {nin + nout} positional arguments but {len(args)} "
                            f"{'was' if len(args) == 1 else 'were'} given")
        args, more = args[:nin], args[nin:]
        if more:
            if out is not _omitted:
                raise TypeError("cannot specify 'out' as both a positional and keyword argument")
            out = more + (None,) * (nout - len(more))
        scalar = out is not Ellipsis
        if out is _omitted or out is Ellipsis or out is None:
            if out is None and nout > 1:
                raise TypeError("'out' must be a tuple of arrays")
            outs = (None,) * nout
        elif isinstance(out, tuple):
            outs = out
            if len(outs) != nout:
                raise ValueError("The 'out' tuple must have exactly one entry per ufunc output")
        elif nout > 1:
            raise TypeError("'out' must be a tuple of arrays")
        else:
            outs = (out,)
        for k in kw:
            if k not in ("where", "casting", "order", "dtype", "subok", "signature", "sig"):
                raise TypeError(f"{name}() got an unexpected keyword argument {k!r}")
        if "sig" in kw:
            if "signature" in kw:
                raise TypeError("cannot specify both 'sig' and 'signature'")
            kw["signature"] = kw.pop("sig")
        if "signature" in kw and "dtype" in kw:
            raise TypeError("cannot specify both 'signature' and 'dtype'")
        if not _np._no_override(*args, *[o for o in outs if o is not None], kw.get("where")):
            found = np._overriders(args + tuple(o for o in outs if o is not None) + ((kw["where"],) if "where" in kw else ()))
            if found:
                given = {} if _builtins.all(o is None for o in outs) else {"out": outs}
                return False, np._dispatch(self, "__call__", args, dict(given, **kw), found)
        for o in outs:
            if o is Ellipsis:
                raise TypeError("must use `...` as `out=...` and not per-operand/in a tuple")
            if o is not None and not isinstance(o, np.ndarray):
                raise TypeError("return arrays must be of ArrayType")
            np._out_writeable(o)
        where, casting = kw.pop("where", True), kw.pop("casting", "same_kind")
        subok, order = np._check_subok(kw.pop("subok", True)), kw.pop("order", "K")
        if casting not in np._CASTINGS:
            raise ValueError(f"casting must be one of 'no', 'equiv', 'safe', 'same_kind', 'unsafe' (got {casting!r})")
        order = "K" if order is None else order
        if not isinstance(order, str) or order.upper() not in ("C", "F", "A", "K"):
            raise ValueError(f"order must be one of 'C', 'F', 'A', or 'K' (got {order!r})")
        return True, (args, outs, where, casting, order.upper(), subok, scalar)

    def __call__(self, *args, out=_omitted, **kw):
        name, nin, nout = self.__name__, self.nin, self.nout
        own, got = self._read(args, out, kw)
        if not own:
            return got
        args, outs, where, casting, order, subok, scalar = got
        inputs = args
        # (integers past what an array here holds: one by one)
        args = [x if isinstance(x, (np.ndarray, np.generic)) or type(x) in (_builtins.bool, _builtins.int, _builtins.float, _builtins.complex)
                else np.asarray(x) for x in args]
        codes = [_L._operand_code(x, 2) if type(x) in (_builtins.bool, _builtins.int, _builtins.float, _builtins.complex)
                 and nin == 2 else self._code(x) for x in args]
        ins, outc = self._select(codes, args, kw.get("dtype"), kw.get("signature", _omitted), casting)
        if ins == "O":
            r = self._objects(args[0], outs[0], where)
            return r if outs[0] is not None else np._ufunc_result(self, inputs, r, subok, scalar)
        _unsupported(name, ins)
        for k, o in enumerate(outs):
            dt = np._dtype_of(_L._LOOP_NAMES[outc[k]])
            if o is not None and not np._can_cast_rule(dt, o.dtype, casting):
                raise np._UFuncTypeError(f"Cannot cast ufunc '{name}' output {'' if nout == 1 else str(nin + k) + ' '}from {dt!r} to "
                                         f"{o.dtype!r} with casting rule '{casting}'")
        mask = None if where is True else np.array(np._where_mask(None, False if where is None else where, None), dtype=np.bool_)
        if name == "bitwise_count" and isinstance(args[0], (_builtins.int, np.integer)) and not isinstance(args[0], _builtins.bool):
            # (the integer as the loop's type holds it, exactly)
            bits = 8 * _L._LOOP_SIZE[ins]
            v = int(args[0])
            if not -2 ** 63 <= v < 2 ** 64:
                raise OverflowError("Python int too large to convert to C long")
            v &= (1 << bits) - 1
            if _L._LOOP_KIND[ins] == "i" and v >> bits - 1:
                v = (1 << bits) - v
            return self._finish(inputs, [np.array(v.bit_count(), np.uint8)], outs, mask, (), order, subok, scalar)
        arrays = []
        for x, c in zip(args, ins):
            dt = np._dtype_of(_L._LOOP_NAMES[c])
            if nin == 1:
                arrays.append(np.asarray(x))  # (cast below, as an array's elements are)
                continue
            x = np.asarray(x) if isinstance(x, (np.ndarray, np.generic)) else np.array(x, dtype=dt)
            arrays.append(x)
        shapes = [x.shape for x in arrays] + [o.shape for o in outs if o is not None]
        shape = np._float_out_shape(shapes, None, mask)
        for o in outs:
            if o is not None and o.shape != shape:
                raise ValueError(f"non-broadcastable output operand with shape {np._shape_text(o.shape)} doesn't match "
                                 f"the broadcast shape {np._shape_text(shape)}")
        wide = [np.broadcast_to(x, shape) for x in arrays]
        # (the result's axes lie in memory as those of the operands, the outputs given and the mask do, order="K")
        axes = list(range(len(shape)))
        if len(shape) > 1:
            if order == "K":
                axes = np._iter_axes(*[x.strides for x in wide], *[o.strides for o in outs if o is not None],
                                     *([] if mask is None else [np.broadcast_to(mask, shape).strides]))
            elif order == "F" or order == "A" and _builtins.all(x.flags.f_contiguous for x in arrays) and not (
                    _builtins.all(x.flags.c_contiguous for x in arrays)):
                axes = axes[::-1]
        back = [axes.index(k) for k in range(len(shape))]
        # (bitwise_count of negative integers as unsigned ones of 64 bits: the bits not set in -1 - x)
        flip = None
        if ins in "LQ" and nin == 1 and arrays[0].dtype.kind == "i":
            flip = wide[0] < 0
            wide, ins = [np.where(flip, ~wide[0].astype(np.int64), wide[0])], "l"
        wide = [np.ascontiguousarray(x.transpose(axes), dtype=np._dtype_of(_L._LOOP_NAMES[c])) if shape
                else x.astype(np._dtype_of(_L._LOOP_NAMES[c])) for x, c in zip(wide, ins)]
        if mask is not None:
            # (an element left out raises no error)
            m = np.ascontiguousarray(np.broadcast_to(mask, shape).transpose(axes)) if shape else mask.reshape(())
            wide = [np.where(m, x, np.zeros((), x.dtype)) for x in wide]
        res, errors = self._kernel(*wide)
        if flip is not None:
            res = [np.where(np.ascontiguousarray(flip.transpose(axes)) if shape else flip, 64 - res[0], res[0]).astype(np.uint8)]
        if axes != list(range(len(shape))):
            res = [r.transpose(back).copy(order="K") for r in res]
        return self._finish(inputs, res, outs, mask, errors, order, subok, scalar)

    def _finish(self, inputs, res, outs, mask, errors, order, subok, scalar):
        got = [None] * self.nout
        # (one array given for both outputs ends with the first, but with the second where a type is converted on the way)
        same = self.nout > 1 and _builtins.all(o is None or o.dtype == r.dtype for r, o in zip(res, outs))
        if same and outs[0] is not None and outs[1] is not None and _np._fp_overlaps(*outs):
            # (two that overlap in part: each element of the second, then of the first)
            m = np.broadcast_to(True if mask is None else mask, outs[0].shape)
            for k in np.ndindex(outs[0].shape):
                if m[k]:
                    outs[1][k], outs[0][k] = np.broadcast_to(res[1], m.shape)[k], np.broadcast_to(res[0], m.shape)[k]
            return tuple(outs)
        # (every output is stored before an error of a cast is told)
        held = []

        def store(o, r):
            held.extend(_np._fp_catch(lambda: np._store(o, r, self.__name__))[1])
        for k in ((1, 0) if same else range(self.nout)):
            r, o = res[k], outs[k]
            if o is None:
                shape = np._float_out_shape([r.shape] + [q.shape for q in outs if q is not None], None, mask)
                if r.shape != shape:
                    r = np.array(np.broadcast_to(r, shape))
                got[k] = np._ufunc_result(self, inputs, r, subok, scalar, k)
                continue
            if r.shape != o.shape:
                np._float_out_shape([r.shape], o, mask)
                r = np.broadcast_to(r, o.shape)
            if mask is None:
                store(o, r)
            else:
                m = np.broadcast_to(mask, o.shape)
                store(o, np.where(m, np.where(m, r, np.zeros((), r.dtype)).astype(o.dtype), o))
            got[k] = o
        if held:
            _np._fp_say(held)
        if errors:
            np._fp_report(self.__name__, *errors)
        return tuple(got) if self.nout > 1 else got[0]

    def _code(self, x):
        d = x.dtype if isinstance(x, (np.ndarray, np.generic)) else None
        if d is not None and d.kind in "OUSVMm":
            return "O" if d.kind == "O" else "U"
        return _L._operand_code(x, 1)

    def _select(self, codes, args, dtype, signature, casting):
        """The loop for operands of these type codes, as (inputs, outputs): the first to which each casts safely, among
        those dtype= or signature= names. A Python number beside an operand of its kind or a higher one casts by its kind"""
        name, nin, weak, given = self.__name__, self.nin, _L._WEAK_TO, codes
        strong = [_L._LOOP_KIND.get(c) for c in codes if c not in weak]
        codes = ["?" if c == "pyb" else c if c not in weak or _builtins.any(k in weak[c] for k in strong if k) else _L._WEAK_DEFAULT[c] for c in codes]
        fixed = (None,) * (nin + self.nout)
        if signature is not _omitted:
            if isinstance(signature, str):
                left, arrow, right = signature.partition("->")
                if not arrow and len(signature) == 1:
                    raise TypeError("Use `dtype` or  fill the tuple with more than one 'None'.")
                if not arrow or len(left) != nin or len(right) != self.nout:
                    raise ValueError(f"a type-string for {name}, {nin} typecode(s) before and {self.nout} after the -> sign")
                signature = tuple(left + right)
            elif not isinstance(signature, tuple):
                raise TypeError("the signature object to ufunc must be a string or a tuple.")
            elif len(signature) == 1:
                raise TypeError("Use `dtype` or  fill the tuple with more than one 'None'.")
            elif len(signature) != len(fixed):
                raise ValueError(f"a type-tuple must be specified of length {len(fixed)} for ufunc '{name}'")
            fixed = tuple(None if c is None else _L._loop_code(c) for c in signature)
        elif dtype is not None:
            fixed = (None,) * nin + (_L._loop_code(dtype),) * self.nout

        def fits(k, c):
            have = codes[k]
            if fixed[k] is not None:
                return _L._LOOP_SAME.get(fixed[k], fixed[k]) == _L._LOOP_SAME.get(c, c)
            if have == "U" or c == "O" and have != "O":
                return False
            return _L._loop_safe(have, c)
        for ins, outs in self._types:
            if _builtins.all(fits(k, c) for k, c in enumerate(ins)) and _builtins.all(
                    f is None or f == c for f, c in zip(fixed[nin:], outs)):
                break
        else:
            if nin == 1 and fixed[0] is None and fixed[1] is not None and codes[0] not in "OU" and fixed[1:] == fixed[1:2] * self.nout and (
                    fixed[1], fixed[1] * self.nout) in self._types:
                # (modf's output type, named, is its input's too, reached by a cast that is not safe)
                fixed = fixed[1:] + fixed[1:2]
                ins, outs = fixed[0], fixed[0] * self.nout
            elif fixed != (None,) * len(fixed):
                raise TypeError(f"No loop matching the specified signature and casting was found for ufunc {name}")
            else:
                raise TypeError(_NO_LOOP % name)
        # (the Python numbers are converted first: one goes to any type of its kind or a higher one)
        number = [given[k] in ("pyi", "pyf", "pyc") and _L._LOOP_KIND[c] in weak[given[k]] for k, c in enumerate(ins)]
        for k, c in enumerate(ins):
            if not number[k]:
                continue
            to = _L._LOOP_NAMES[c]
            if casting == "equiv" and _L._LOOP_SAME.get(c, c) != _L._WEAK_DEFAULT[given[k]]:
                raise TypeError(f"cannot cast Python {type(args[k]).__name__} to {to} under the casting rule 'equiv'")
            if given[k] == "pyi" and _L._LOOP_KIND[c] == "i":
                if not -2 ** 63 <= args[k] < 2 ** 63:
                    raise OverflowError("Python int too large to convert to C long")
                if not -2 ** (8 * _L._LOOP_SIZE[c] - 1) <= args[k] < 2 ** (8 * _L._LOOP_SIZE[c] - 1):
                    raise OverflowError(f"Python integer {args[k]} out of bounds for {to}")
        for k, c in enumerate(ins):
            if number[k]:
                continue
            have, dt = _L._WEAK_DEFAULT.get(codes[k], codes[k]), np._dtype_of(_L._LOOP_NAMES[c]) if c not in "egG" else None
            if have == "U" or not _L._loop_cast_ok(have, c, casting) or (
                    casting == "no" and dt is not None and isinstance(args[k], np.ndarray) and not np._can_cast_rule(args[k].dtype, dt, "no")):
                source = np._dtype_of(_L._LOOP_NAMES[have]) if type(args[k]) is _builtins.int else np.asarray(args[k]).dtype
                raise np._UFuncTypeError(f"Cannot cast ufunc '{name}' input {'' if nin == 1 else str(k) + ' '}from "
                                         f"{source!r} to {np._dtype_of(_L._LOOP_NAMES[c])!r} with casting rule '{casting}'")
        return ins, outs

    def _objects(self, x, out, where):
        # (bitwise_count's loop of objects: the method bit_count of each)
        x = np.asarray(x) if isinstance(x, np.ndarray) else np.array(x, dtype=object)
        if out is not None or where is not True:
            raise NotImplementedError(f"{self.__name__} of an object array with out= or where= is not supported yet")
        r = np.empty(x.shape, object)
        for n, (k, v) in enumerate(zip(np.ndindex(x.shape), x.ravel().tolist())):
            f = getattr(v, "bit_count", None)
            if not callable(f):
                raise TypeError(f"loop of ufunc does not support argument {n} of type {type(v).__name__} which has no callable bit_count method")
            r[k] = f()
        return r

    def _single(self, method):
        if self.nout > 1 or self.nin != 2 and method != "at":
            raise ValueError("Only single output ufuncs supported at this time" if method == "at" else
                             f"{method} only supported for functions returning a single value" if self.nin == 2 else
                             f"{method} only supported for binary functions")

    def _asked(self, method, names, args, kw):
        # (an operand or an out= that overrides ufuncs takes the call first, NEP 13)
        n = 2 if method == "reduceat" else 1
        given = dict(zip(names, args[n:]), **kw)
        return np._method_override(self, method, args[:n], tuple((k, given.get(k, _omitted)) for k in names))

    def reduce(self, *args, **kw):
        r = self._asked("reduce", ("axis", "dtype", "out", "keepdims", "initial", "where"), args, kw)
        if r is not np._NOOVR:
            return r
        self._single("reduce")
        raise TypeError(_NO_LOOP % self.__name__)

    def accumulate(self, *args, **kw):
        r = self._asked("accumulate", ("axis", "dtype", "out"), args, kw)
        if r is not np._NOOVR:
            return r
        self._single("accumulate")
        raise TypeError(_NO_LOOP % self.__name__)

    def reduceat(self, *args, **kw):
        if self.nin == 1:
            self._single("reduceat")
        r = self._asked("reduceat", ("axis", "dtype", "out"), args, kw)
        if r is not np._NOOVR:
            return r
        self._single("reduceat")
        raise TypeError(_NO_LOOP % self.__name__)

    def at(self, *args, **kw):
        self._single("at")
        return np.ufunc.at(self, *args, **kw)


def _ldexp(x, e):
    r, over, under = _np.ldexp(x, e)
    return [r], (over, under)


modf = _Loops("modf", [(c, c + c) for c in "efdg"], lambda x: (_np.modf(x), ()))
frexp = _Loops("frexp", [(c, c + "i") for c in "efdg"], lambda x: (_np.frexp(x), ()))
ldexp = _Loops("ldexp", [(c + e, c) for c in "efdg" for e in "il"], _ldexp)
bitwise_count = _Loops("bitwise_count", [(c, "B") for c in "bBhHiIlLqQ"] + [("O", "O")], lambda x: ([_np.bit_count(x)], ()))


class _Products(np.ufunc):
    """A product of vectors with a core signature: each operand's last one or two axes, or those axes= or axis= name"""

    def __init__(self, name, signature, core, product):
        np.ufunc.__init__(self, name, 2)
        self.signature, self._core, self._product, self._plain = signature, core, product, False

    def __call__(self, *args, out=_omitted, **kw):
        name = self.__name__
        if not 2 <= len(args) <= 3:
            raise TypeError(f"{name}() takes from 2 to 3 positional arguments but {len(args)} {'was' if len(args) == 1 else 'were'} given")
        args, more = args[:2], args[2:]
        if more:
            if out is not _omitted:
                raise TypeError("cannot specify 'out' as both a positional and keyword argument")
            out = more[0]
        for k in kw:
            if k not in ("casting", "order", "dtype", "subok", "signature", "sig", "axes", "axis", "keepdims"):
                raise TypeError(f"{name}() got an unexpected keyword argument {k!r}")
        outs = np._outs(out)
        if outs is not np._NOOVR and not _np._no_override(*args, *outs):
            found = np._overriders(args + tuple(outs))
            if found:
                return np._dispatch(self, "__call__", args, dict({"out": tuple(outs)} if outs else {}, **kw), found)
        for k in ("order", "signature", "sig"):
            if kw.get(k) is not None and not (k == "order" and kw[k] in ("K", "k")):
                raise NotImplementedError(f"{name}({k}=) is not supported yet")
        subok, casting = np._check_subok(kw.get("subok", True)), kw.get("casting", "same_kind")
        if casting not in np._CASTINGS:
            raise ValueError(f"casting must be one of 'no', 'equiv', 'safe', 'same_kind', 'unsafe' (got {casting!r})")
        if "axes" in kw and "axis" in kw:
            raise TypeError("cannot specify both 'axis' and 'axes'")
        keepdims = kw.get("keepdims", False)
        if not isinstance(keepdims, (_builtins.bool, np.bool_)):
            raise TypeError("'keepdims' must be a boolean")
        if name != "vecdot" and "keepdims" in kw:
            raise TypeError(f"{name} does not support keepdims: its signature {self.signature} requires input "
                            f"1 to have {self._core[1]} core dimensions, but keepdims can only be used when all inputs "
                            "have the same number of core dimensions and all outputs have no core dimensions.")
        if name != "vecdot" and "axis" in kw:
            raise TypeError(f"{name}: axis can only be used with a single shared core dimension, not with the 2 distinct ones "
                            f"implied by signature {self.signature}.")
        target = None if out is _omitted or out is None or out is Ellipsis else np._ufunc_out(out)
        np._out_writeable(target)
        a, b = [np.asarray(x) for x in args]
        if kw.get("dtype") is None and _builtins.any(x.dtype.kind not in "biufcO" for x in (a, b)):
            raise np._UFuncTypeError(f"ufunc '{name}' did not contain a loop with signature matching types ({a.dtype!r}, {b.dtype!r}) -> None")
        for k, (x, core) in enumerate(zip((a, b), self._core)):
            if x.ndim < core:
                raise ValueError(f"{name}: Input operand {k} does not have enough dimensions (has {x.ndim}, gufunc core with "
                                 f"signature {self.signature} requires {core})")
        to = None
        if "axes" in kw or "axis" in kw:
            a, b, to = self._axes(a, b, kw, keepdims, target)
        m, n = a.shape[-1], b.shape[-self._core[1]]
        if m != n:
            raise ValueError(f"{name}: Input operand 1 has a mismatch in its core dimension 0, with gufunc signature {self.signature} "
                             f"(size {n} is different from {m})")
        dtype = kw.get("dtype")
        if "O" not in (a.dtype.kind, b.dtype.kind) or dtype is not None:
            dt = np.result_type(a.dtype, b.dtype) if dtype is None else np._dtype_of(dtype)
            for k, x in enumerate((a, b)):
                if not np._can_cast_rule(x.dtype, dt, casting):
                    raise np._UFuncTypeError(f"Cannot cast ufunc '{name}' input {k} from {x.dtype!r} to {dt!r} with casting rule '{casting}'")
            if dtype is not None:
                a, b = np.asarray(a, dtype=dt), np.asarray(b, dtype=dt)
        # (the core dimensions of the result; the others are broadcast)
        rest = () if name == "vecdot" else (a.shape[-2] if name == "matvec" else b.shape[-1],)
        loops = [a.shape[:a.ndim - self._core[0]], b.shape[:b.ndim - self._core[1]]]
        try:
            np.broadcast_shapes(*loops)
        except ValueError:
            new = ",".join(["newaxis"] * len(rest))
            raise ValueError("operands could not be broadcast together with remapped shapes [original->remapped]: " + " ".join(
                np._shape_text(x.shape) + "->(" + ",".join([str(k) for k in s] + [new] * (1 if new else 0)) + ")" for x, s in zip((a, b), loops))
                + f"  and requested shape ({','.join(str(k) for k in rest)})") from None
        # (its errors are told under this name, once the result is stored)
        r, held = _np._fp_catch(lambda: self._product(a, b)) if np._fp_watch else (self._product(a, b), ())
        held = [(k, name) for k, _ in held]
        core = rest + ((1,) if keepdims else ())
        if keepdims:
            r = r[..., None]
        if target is None:
            if held:
                _np._fp_say(held)
            r = np.moveaxis(r, -1, to) if to is not None else r
            return np._ufunc_result(self, args, r.copy(order="K") if isinstance(r, np.ndarray) and r.base is not None else r, subok, out is not Ellipsis)
        np._out_cast(name, r.dtype, target, casting)
        if target.ndim < len(core):
            raise ValueError(f"{name}: Output operand 0 does not have enough dimensions (has {target.ndim}, gufunc core with "
                             f"signature {self.signature} requires {len(core)})")
        # (out='s core axis last)
        into = target if to is None else np.moveaxis(target, to, -1)
        if rest and into.shape[-1] != rest[0]:
            raise ValueError(f"{name}: Output operand 0 has a mismatch in its core dimension 0, with gufunc signature {self.signature} "
                             f"(size {into.shape[-1]} is different from {rest[0]})")
        if keepdims and into.shape[-1] != 1:
            whole = np.broadcast_shapes(*loops)
            text = lambda s: "(" + ",".join(str(k) for k in s) + ("," if len(s) == 1 else "") + ")"
            raise ValueError("operands could not be broadcast together with remapped shapes [original->remapped]: " + " ".join(
                f"{text(x.shape)}->{text(s)}" for x, s in zip((a, b, target), loops + [into.shape])) + f"  and requested shape {text(whole + (1,))}")
        np._float_out_shape([r.shape], into)
        np._fp_store(into, r, name, held, (a, b))
        return target

    def _axes(self, a, b, kw, keepdims, target):
        # (the operands with their core axes last, and the place of the result's)
        name, core = self.__name__, self._core
        last = 1 if keepdims or name != "vecdot" else 0
        if "axis" in kw:
            axis = operator.index(kw["axis"])
            axes = [(axis,), (axis,), (axis,) * last]
        else:
            axes = kw["axes"]
            if type(axes) is not list:
                raise TypeError("axes should be a list.")
            if len(axes) != 3 and not (len(axes) == 2 and not last):
                raise ValueError(f"axes should be a list with an entry for all 3 inputs and outputs; entries for outputs can only be "
                                 "omitted if none of them has core axes.")
            for k, (x, n) in enumerate(zip(axes, core + (last,))):
                if not isinstance(x, tuple) and n != 1:
                    raise np.exceptions.AxisError(f"{name}: operand {k} has {n} core dimensions, but the axes item is a single integer.")
                if isinstance(x, tuple) and len(x) != n:
                    raise np.exceptions.AxisError(f"{name}: operand {k} has {n} core dimensions, but {len(x)} dimensions are specified by axes tuple.")
            axes = [x if isinstance(x, tuple) else (x,) for x in axes] + [()] * (3 - len(axes))
        ends = []
        for k, (x, n) in enumerate(zip((a, b), core)):
            ends.append(np.moveaxis(x, [np._normalize_axis_index(operator.index(i), x.ndim) for i in axes[k]], range(-n, 0)))
        if not last:
            return ends[0], ends[1], None
        # (counted in out='s dimensions where there is one)
        nd = _builtins.max(a.ndim - core[0], b.ndim - core[1]) + 1 if target is None else target.ndim
        return ends[0], ends[1], np._normalize_axis_index(operator.index(axes[2][0]), nd)

    def _refuse(self, *args, **kw):
        raise RuntimeError("Reduction not defined on ufunc with signature")

    reduce = accumulate = reduceat = _refuse

    def outer(self, *args, **kw):
        raise TypeError("method outer is not allowed in ufunc with non-trivial signature")

    def at(self, *args, **kw):
        raise TypeError(f"{self.__name__}.at does not support ufunc with non-trivial signature: {self.__name__} has signature {self.signature}.")


def _conj(a):
    return np.conjugate(a) if a.dtype.kind in "cO" else a


vecdot = _Products("vecdot", "(n),(n)->()", (1, 1),
                   lambda a, b: np.matmul(_conj(a)[..., None, :], b[..., :, None], out=...)[..., 0, 0])
matvec = _Products("matvec", "(m,n),(n)->(m)", (2, 1), lambda a, b: np.matmul(a, b[..., :, None], out=...)[..., 0])
vecmat = _Products("vecmat", "(n),(n,m)->(m)", (1, 2), lambda a, b: np.matmul(_conj(a)[..., None, :], b, out=...)[..., 0, :])
