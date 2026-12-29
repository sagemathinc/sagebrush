"""Series arithmetic (+ - * / // % ** and their reflections, unary -, +,
abs), as pandas 3.1 computes it over numpy:

- the result dtype is NumPy 2's: a Python number is a weak scalar (an
  integer column keeps its dtype, numpy's OverflowError if the int doesn't
  fit; a float32 column stays float32, the number rounded to float32 first),
  and so is a numpy number, which pandas takes as its Python value; an array
  or another Series promotes as numpy does; int / int is float64;
- division by zero is pandas': / is numpy's (a signed infinity, NaN for
  0/0); // (and divmod) take pandas' mask_zero_div_zero, inf or -inf by the
  signs of the dividend and of the zero, NaN for 0, the result float64; %
  is NaN there, an integer result becoming float64 (only for an integer
  divisor: % False is numpy's 0);
- bools: + is or, * is and, - is numpy's TypeError, and /, //, ** are
  pandas' NotImplementedError; a bool with a number is that number's type;
- str: + concatenates and * an int repeats, a missing value staying
  missing; anything else is Python's TypeError;
- object (a column, or an operand such as [np.int8(2), np.uint8(3)] or an
  object Index): Python's operator value by value, as numpy's object loop,
  and the result object, never inferred; on a TypeError, again where
  neither side is missing, NaN there (pandas' _masked_arith_op; the
  reflected ** with a scalar 1 NaN throughout); a zero
  divisor of /, // or % is Python's ZeroDivisionError, but refused when a
  numpy number is in the pair (numpy's own result, then pandas' masks);
- an operand of numpy numbers pandas makes uint64 ([np.uint8(2), 3], a
  uint64 array) promotes as numpy's uint64 does (with int64, float64); a
  uint64 result is refused (but / of unsigned integers is float64);
- two Series with other labels align on the outer join of their labels
  (missing values where one side has none); the name is kept when both
  names are the same.
"""

import math
import operator

import numpy as np

from ._pd_column import Column, column_from
from ._pd_dtypes import STR, INTS, FLOATS, is_missing, is_other_array
from ._pd_datetime import DT

__all__ = ["binary", "unary", "OPS", "Strong"]

OPS = {
    "add": operator.add, "sub": operator.sub, "mul": operator.mul, "truediv": operator.truediv,
    "floordiv": operator.floordiv, "mod": operator.mod, "pow": operator.pow,
}
_SYMBOL = {"add": "+", "sub": "-", "mul": "*", "truediv": "/", "floordiv": "//", "mod": "%", "pow": "**"}


def _unsupported(what):
    return NotImplementedError("pandas.%s is not in Sagebrush's pandas 0.x subset" % what)


def _scalar(x):
    return x[()] if isinstance(x, np.ndarray) else x


def _numeric(d):
    return d in INTS or d in FLOATS or d == "bool"


def _kind(d):
    return "b" if d == "bool" else "f" if d in FLOATS else "u" if d.startswith("u") else "i"


def _weak_dtype(d, v):
    """NumPy 2's result dtype of a column of dtype d with a Python number v."""
    if isinstance(v, bool):
        return d
    if isinstance(v, int):
        if d == "bool":
            return "int64"
        if d in INTS:
            info = np.iinfo(d)
            if not info.min <= v <= info.max:
                raise OverflowError("Python integer %d out of bounds for %s" % (v, d))
        return d
    return d if d in FLOATS else "float64"


class Strong(object):
    """A numpy scalar taken as a strong one (its own dtype, as NumPy 2
    promotes it): a 0-d array in a frame's named method, which pandas
    leaves to its array op as a numpy scalar."""

    __slots__ = ("value",)

    def __init__(self, value):
        self.value = value


def zerodim(other):
    """A 0-d array as its numpy scalar (strong, as a comparison takes it);
    anything else as it is."""
    if isinstance(other, np.ndarray) and other.ndim == 0:
        return other[()]
    return other


def operand(other, owner, method):
    """The other operand as the arithmetic takes it: a 0-d array as its
    value (pandas' item_from_zerodim); a range or a tuple with pandas 3.1's
    Pandas4Warning (_right_values takes them as lists)."""
    if isinstance(other, (range, tuple)):
        import warnings
        from .errors import Pandas4Warning
        if method and isinstance(other, tuple):
            # (a named method's own wording, e.g. Series.sub for subtract)
            msg = ("%s with a tuple is deprecated and will be treated as scalar-like in a future version. Explicitly "
                   "wrap in a numpy array instead." % owner)
        else:
            msg = ("Operation with %s is deprecated. In a future version these will be treated as scalar-like. To "
                   "retain the old behavior, explicitly wrap in a Series instead." % type(other).__name__)
        warnings.warn(msg, Pandas4Warning, stacklevel=4)
        return other
    if isinstance(other, np.ndarray) and other.ndim == 0:
        return other.item()
    if is_other_array(other):
        # (another library's array, as Pint's of lengths: its items one by one, so that each keeps its unit)
        return list(other)
    return other


def operand_column(values):
    """A list, tuple or 1-D array operand as a Column: column_from's, except
    that one pandas makes uint64 (a uint64 array, or numpy numbers such as
    [np.uint8(2), 3]) is a uint64 Column, which only arithmetic takes."""
    from ._pd_column import _numpy_scalars_dtype
    if isinstance(values, np.ndarray):
        if values.ndim == 1 and str(values.dtype) == "uint64":
            return Column("uint64", values.copy())
        return column_from(values.copy())
    values = list(values)
    if _numpy_scalars_dtype(values) == "uint64":
        return Column("uint64", np.array(values, dtype="uint64"))
    return column_from(values)


def _right_values(right, n, reflected=False, d=None):
    """The other operand as (kind, values): 'col' with a Column, 'weak' with
    a Python number, 'scalar' with a numpy scalar, 'obj' with any other
    scalar. A list-like of one number against a numeric column of d
    broadcasts, as numpy's arrays do."""
    if isinstance(right, Column):
        return "col", right
    if isinstance(right, Strong):
        return "scalar", right.value
    if isinstance(right, range):
        right = list(right)
    if isinstance(right, (list, tuple, np.ndarray)):
        col = operand_column(right)
        if len(col) != n and d is not None and _numeric(d) and _numeric(col.dtype):
            # (numpy's broadcasting of one value; one row against more values is pandas' length error)
            if len(col) == 1:
                return "col", col.take([0] * n)
            if n == 1:
                raise ValueError("Length of values (%d) does not match length of index (1)" % len(col))
        if len(col) != n:
            shapes = (len(col), n) if reflected else (n, len(col))
            raise ValueError("operands could not be broadcast together with shapes (%d,) (%d,) " % shapes)
        return "col", col
    if isinstance(right, (np.bool_, np.integer, np.floating)):
        # (pandas takes a numpy number as its Python value: a weak scalar, as a Python number is)
        right = right.item()
    if isinstance(right, (bool, int, float)):
        return "weak", right
    return "obj", right


def _signed_zero(b):
    # (a zero divisor's sign, as np.signbit reads it)
    return isinstance(b, float) and math.copysign(1.0, b) < 0


def _mask_zero_div_zero(x, y, out):
    # (pandas' mask_zero_div_zero, for // and divmod: where the divisor is 0, NaN for 0, and inf or -inf by the
    # signs of the dividend and of the zero; the result becomes float64 when any such position exists)
    nan, pinf, ninf = [], [], []
    for p, (a, b) in enumerate(zip(x.tolist(), y.tolist())):
        if b == 0:
            neg = _signed_zero(b)
            if a == 0:
                nan.append(p)
            elif a > 0:
                (ninf if neg else pinf).append(p)
            elif a < 0:
                (pinf if neg else ninf).append(p)
    if not (nan or pinf or ninf):
        return out
    out = out.astype(np.float64)
    for p in nan:
        out[p] = np.nan
    for p in pinf:
        out[p] = np.inf
    for p in ninf:
        out[p] = -np.inf
    return out


def _fill_zeros(y, out, bool_divisor=False):
    # (pandas' _fill_zeros, for %: an integer result is NaN, as float64, where the integer divisor is 0; a float
    # result is numpy's own, NaN there; a bool divisor isn't an integer one, so numpy's 0 stays)
    if bool_divisor and out.dtype.kind != "f":
        return out
    zero = [p for p, b in enumerate(y.tolist()) if b == 0]
    if not zero:
        return out
    if out.dtype.kind != "f":
        out = out.astype(np.float64)
    for p in zero:
        out[p] = np.nan
    return out


def _unmasked(op, x, y, out, d):
    # (numpy's own // and % where the divisor is 0, as pandas' flex methods with a list-like argument give them: an
    # integer result 0, a float // the true division's signed infinity or NaN, a float % NaN; the dtype kept)
    zero = [p for p, b in enumerate(y.tolist()) if b == 0]
    if not zero:
        return out
    if d in FLOATS:
        xs, ys = x.tolist(), y.tolist()
        with np.errstate(all="ignore"):
            for p in zero:
                out[p] = (np.array([xs[p]], dtype=d) / np.array([ys[p]], dtype=d))[0] if op == "floordiv" else np.nan
        return out
    for p in zero:
        out[p] = 0
    return out


def _numeric_op(op, x, y, d, mask_zero=True, bool_divisor=False):
    """op of two numpy arrays already of dtype d (the result's dtype class);
    mask_zero=False leaves // and % by 0 to numpy (pandas' flex methods
    with a list-like argument); bool_divisor: the divisor was bool (% then
    keeps numpy's 0)."""
    if op == "truediv":
        # (numpy's true division: an integer one in float64; a zero divisor gives its signed infinity or NaN)
        xf, yf = (x, y) if d in FLOATS else (x.astype(np.float64), y.astype(np.float64))
        with np.errstate(all="ignore"):
            return xf / yf
    if op in ("floordiv", "mod"):
        one = np.ones(len(y), dtype=d)
        safe = np.where(y == 0, one, y)
        out = (x // safe) if op == "floordiv" else (x % safe)
        if not mask_zero:
            return _unmasked(op, x, y, out, d)
        return _mask_zero_div_zero(x, y, out) if op == "floordiv" else _fill_zeros(y, out, bool_divisor)
    if op == "pow" and d in INTS and bool(_scalar((y < 0).any())):
        raise ValueError("Integers to negative integer powers are not allowed.")
    return OPS[op](x, y)


def _bool_bool(op, x, y):
    if op == "add":
        return x | y
    if op == "mul":
        return x & y
    if op == "sub":
        raise TypeError("numpy boolean subtract, the `-` operator, is not supported, use the bitwise_xor, the `^` "
                        "operator, or the logical_xor function instead.")
    if op == "mod":
        return Column("int8", np.zeros(len(x), dtype=np.int8))
    raise NotImplementedError("operator '%s' not implemented for bool dtypes" % op)


def _raw_bool(op, x, y):
    # (numpy's own op of two bool arrays, as pandas' flex paths without its bool checks give it: + and * logical,
    # - numpy's TypeError, / float64, //, % and ** int8, by 0 numpy's 0)
    if op in ("add", "mul", "sub"):
        return _bool_bool(op, x, y)
    if op == "truediv":
        return Column("float64", _numeric_op(op, x.astype(np.float64), y.astype(np.float64), "float64", False))
    return Column("int8", _numeric_op(op, x.astype(np.int8), y.astype(np.int8), "int8", False))


def binary(col, right, op, reflected, owner, mask_zero=True):
    """col <op> right (right <op> col when reflected): a Column. right is a
    Column (already aligned), a list or array, or a scalar. mask_zero=False:
    // and % by 0 as numpy gives them, and object values without the
    TypeError masks (pandas' flex methods with a list-like: numpy's op on
    the arrays)."""
    d = col.dtype
    n = len(col)
    kind, rv = _right_values(right, n, reflected, d)
    if d is DT or (kind == "col" and rv.dtype is DT):
        raise _unsupported("%s of a datetime64[us] column (Timedelta arithmetic)" % owner)
    if d == "object" or (kind == "col" and rv.dtype == "object"):
        if d is STR or (kind == "col" and rv.dtype is STR):
            raise _unsupported("%s of an object column with a str one" % owner)
        return _object_op(col, kind, rv, op, reflected, owner, mask_zero)
    if _numeric(d) and (kind in ("weak", "scalar") or (kind == "col" and (_numeric(rv.dtype) or rv.dtype == "uint64"))):
        if kind == "weak" and op == "truediv" and d in INTS and isinstance(rv, int) and not isinstance(rv, bool):
            # (numpy's true division of integers runs in float64, the Python int converted there: no bounds check)
            rcol, rd, res_d = Column("float64", np.full(n, float(rv))), "float64", "float64"
        elif kind == "weak":
            rd = _weak_dtype(d, rv)
            if d == "bool" and rd == "bool":
                rcol = Column("bool", np.full(n, bool(rv), dtype=bool))
            else:
                rcol = Column(rd, np.full(n, rv, dtype=rd) if not (rd in FLOATS) else np.full(n, float(rv), dtype=rd))
            res_d = rd
        else:
            other_d = str(rv.dtype) if kind == "scalar" else rv.dtype
            if kind == "scalar" and other_d not in ("bool", "uint64") + INTS + FLOATS:
                raise _unsupported("%s with a numpy %s" % (owner, other_d))
            res_d = "bool" if d == "bool" and other_d == "bool" else str(np.result_type(d, other_d))
            if res_d == "uint64" and op == "truediv":
                # (numpy's true division of unsigned integers runs in float64)
                res_d = "float64"
            if res_d not in ("bool",) + INTS + FLOATS:
                raise _unsupported("%s giving %s" % (owner, res_d))
            # (a uint64 scalar, which no column holds, is cast to the result's dtype as numpy casts it; a uint64
            # operand column is cast below, with the other side)
            rcol = (rv if kind == "col" else Column(res_d, np.full(n, rv, dtype=other_d).astype(res_d))
                    if other_d == "uint64" else Column(other_d, np.full(n, rv, dtype=other_d)))
        x = col._pd_values.astype(res_d)
        y = rcol._pd_values.astype(res_d)
        # (the divisor's own dtype: pandas' % masks an integer zero divisor, not a bool one)
        bool_divisor = d == "bool" if reflected else isinstance(rv, bool) if kind == "weak" else rcol.dtype == "bool"
        if reflected:
            x, y = y, x
        if res_d == "bool":
            out = _bool_bool(op, x, y) if mask_zero else _raw_bool(op, x, y)
            return out if isinstance(out, Column) else Column("bool", out)
        out = _numeric_op(op, x, y, res_d, mask_zero, bool_divisor)
        out_d = str(out.dtype)
        return Column(out_d, out)
    # (str, object, and mixes: Python's operators value by value, a missing value staying missing)
    left = col.tolist()
    rights = rv.tolist() if kind == "col" else [rv] * n
    f = OPS[op]
    out = []
    for a, b in zip(left, rights):
        if reflected:
            a, b = b, a
        if (d is STR or (kind == "col" and rv.dtype is STR)) and (is_missing(a) or is_missing(b)):
            out.append(float("nan"))
            continue
        out.append(f(a, b))
    if d is STR and all(isinstance(v, str) or is_missing(v) for v in out):
        return Column(STR, out)
    return column_from(out) if out else col.copy()


def _plain_numbers(col, none=True):
    # (an object column whose values are all Python numbers (bool, int, float; NaN among them), or None too)
    return col.dtype == "object" and all(
        (isinstance(v, (bool, int, float)) and not isinstance(v, np.generic)) or (v is None and none) for v in col.tolist())


def _object_op(col, kind, rv, op, reflected, owner, masked=True):
    """col op rv (rv op col when reflected) where one is of object dtype, as
    pandas computes it: Python's operator value by value (numpy's object
    loop takes a numeric column's values as Python numbers); on a TypeError,
    again only where neither value is missing, NaN elsewhere (with a scalar,
    only this column's values count), unless masked is False (a flex
    method's numpy op, which raises it); the result object."""
    _pd_object_ops[0] += 1
    n = len(col)
    left = col.tolist()
    scalar = kind != "col"
    rights = [rv] * n if scalar else rv.tolist()
    f = OPS[op]
    pairs = [(b, a) if reflected else (a, b) for a, b in zip(left, rights)]
    if op in ("truediv", "floordiv", "mod"):
        for x, y in pairs:
            if not is_missing(y) and not isinstance(y, str) and y == 0 and (
                    isinstance(x, np.generic) or isinstance(y, np.generic)):
                # (numpy's x // 0 and pandas' masks after it: np.int8(1) // 0 is inf, np.int8(0) as a divisor
                # numpy's signbit TypeError)
                raise _unsupported("%s of object values with a numpy number and a zero divisor" % owner)
    try:
        out = [f(x, y) for x, y in pairs]
    except TypeError:
        if not masked:
            raise
        _pd_retries[0] += 1
        out = []
        # (with a scalar 1, the reflected ** leaves out every value, NaN throughout: pandas' "1 ** np.nan is 1"
        # mask for roperator.rpow; its one for pow tests the builtin pow, never the operator.pow it's given)
        one = scalar and op == "pow" and reflected and _pd_is_one(rv)
        for (x, y), a, b in zip(pairs, left, rights):
            skip = one or is_missing(a) or (not scalar and is_missing(b))
            out.append(float("nan") if skip else f(x, y))
    return Column("object", out)


# (how many object ops have run, and how many took the masked retry: a frame's op reads them, column by column)
_pd_object_ops = [0]
_pd_retries = [0]


def _pd_is_one(v):
    # (the scalar == 1, as pandas' np.where(y == 1, ...) asks it)
    try:
        return bool(v == 1)
    except (TypeError, ValueError):
        return False


def unary(col, op):
    from . import _pd_category as CT
    if isinstance(col, CT.CatColumn):
        raise CT.unary_error(op)
    d = col.dtype
    if d is DT:
        raise _unsupported("Series.__%s__ of a datetime64[us] column" % op)
    if d == "bool":
        v = col._pd_values
        return Column("bool", ~v if op == "neg" else v.copy())
    if _numeric(d):
        v = col._pd_values
        out = -v if op == "neg" else v.copy() if op == "pos" else np.abs(v)
        return Column(d, out)
    if d == "object" and _plain_numbers(col, False):
        # (Python numbers, NaN among them: Python's -, + and abs of each, as pandas' object arrays)
        return Column("object", [{"neg": operator.neg, "pos": operator.pos, "abs": abs}[op](v) for v in col.tolist()])
    if d == "object":
        raise _unsupported("Series.__%s__ of an object column" % op)
    f = {"neg": operator.neg, "pos": operator.pos, "abs": abs}[op]
    return column_from([v if is_missing(v) else f(v) for v in col.tolist()])
