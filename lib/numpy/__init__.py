"""numpy for sagebrush: NumPy's API over the ndarray core in the runtime
(src/runtime/numpy.ts, module _numpy).

Arrays are typed-array views (shape, strides, offset); broadcasting,
indexing, NumPy 2's type promotion, pairwise summation and printing follow
NumPy, and the behaviour is checked against NumPy itself (see NUMPY.md).
The one deliberate difference: int64 and uint64 arrays are exact only up to
2**53.
"""

import math as _math
import operator as _operator
import builtins as _builtins
import itertools as _itertools
import _numpy as _np
from _numpy import ndarray, dtype, flatiter
from _pyjs_types import as_builtin as _as_builtin, stands_for_c as _stands_for_c, c_name as _c_name
# (ndarray, a C type in NumPy: messages name it by its tp_name, 'numpy.ndarray' object has no attribute ...)
_c_name(ndarray, "numpy.ndarray")
_c_name(flatiter, "numpy.flatiter")
try:
    from _not_yet import missing as _missing
except ImportError:  # (this file under CPython, loaded by path: the plain AttributeError)
    def _missing(msg, name, mod):
        return AttributeError(msg)
from numpy import exceptions  # noqa: E402
from numpy.exceptions import AxisError as _AxisError
_dtype_of = dtype  # (the class, where a parameter is named dtype)
# (an axis out of range raises numpy.exceptions.AxisError, from the runtime too)
_np.set_axis_error(_AxisError)

__version__ = "2.5.1+sagebrush"


def _removed_alias(f, name, replacement):
    # (a deprecated name current NumPy no longer has: kept, as old scripts
    # use it, with a DeprecationWarning naming what replaces it)
    def alias(*args, **kwargs):
        import warnings

        warnings.warn(f"`np.{name}` is deprecated (current NumPy no longer has it); use `{replacement}` instead", DeprecationWarning, stacklevel=2)
        return f(*args, **kwargs)

    alias.__name__ = alias.__qualname__ = name
    alias.__doc__ = f"Deprecated, not in current NumPy (warns): use {replacement}."
    return alias

pi = _math.pi
e = _math.e
euler_gamma = 0.5772156649015329
inf = Inf = PINF = float("inf")
NINF = -inf
nan = NaN = NAN = float("nan")
newaxis = None
little_endian = True


# ------------------------------------------------------------------ scalar types

_NO_HOOK = frozenset()  # (filled in once the scalar types are defined)


def _scalar_type(t):
    # (the NumPy scalar type t is, or derives from)
    return t if t in _PLAIN else next((c for c in t.__mro__ if c in _PLAIN), t)


class generic:
    """Base of NumPy's scalar types."""
    __slots__ = ()
    # (read by the runtime's binary operators: a builtin bool, float or
    # complex on the left gives way to these scalars' reflected methods, as
    # NumPy's own decline them; src/runtime/ops.ts binaryNumeric)
    _pyjs_numpy_scalar = True

    @property
    def dtype(self):
        name = _scalar_type(type(self)).__name__
        return dtype(name if name != "bool_" else "bool")

    def item(self, *args):
        if args:
            return array(self).item(*args)
        return _PLAIN[_scalar_type(type(self))](self)

    @property
    def nbytes(self):
        return self.dtype.itemsize

    @property
    def itemsize(self):
        return self.dtype.itemsize

    @property
    def strides(self):
        return ()

    @property
    def base(self):
        return None

    @property
    def T(self):
        return self

    @property
    def flags(self):
        # (a scalar's flags, as NumPy's: its own data, read-only)
        a = zeros((), self.dtype) if isinstance(self, integer) else array(self)
        a.flags.writeable = False
        return a.flags

    @property
    def shape(self):
        return ()

    @property
    def ndim(self):
        return 0

    @property
    def size(self):
        return 1

    def tolist(self):
        return self.item()

    def __getitem__(self, key):
        # (NumPy's: the scalar as a 0-d array indexed, x[()] the scalar, x[...] a 0-d array; anything else its IndexError)
        items = key if isinstance(key, tuple) else (key,)
        if not _builtins.all(k is None or k is Ellipsis or isinstance(k, (_builtins.bool, bool_))
                             or (isinstance(k, ndarray) and k.ndim == 0 and k.dtype.kind == "b") for k in items):
            raise IndexError("invalid index to scalar variable.")
        return asarray(self)[key]

    # (a mapping's subscript, as NumPy's C type has it: no sequence, so iter() refuses the scalar)
    _pyjs_numpy_subscript = __getitem__

    # (dt: the first argument's name before it was NumPy's, still taken)
    def astype(self, dtype=..., order="K", casting="unsafe", subok=True, copy=True, **kw):
        if kw and (set(kw) != {"dt"} or dtype is not ...):
            raise TypeError("astype() got an unexpected keyword argument %r" % sorted(kw)[0])
        dtype = kw.get("dt", dtype)
        if dtype is ...:
            raise TypeError("astype() missing required argument 'dtype' (pos 1)")
        # (the casting rule checked as NumPy's scalar astype checks it, in its words)
        if casting != "unsafe" and casting not in ("same_value", b"same_value") and not can_cast(self.dtype, _dtype_of(dtype), casting):
            raise TypeError("Cannot cast scalar from %r to %r according to the rule %r" % (self.dtype, _dtype_of(dtype), casting))
        r = array(self).astype(dtype, order=order, casting=casting, subok=subok, copy=copy)
        r = r[()] if isinstance(r, ndarray) and r.ndim == 0 else r
        return (True_ if r else False_) if type(r) is bool_ else r  # (NumPy has one of each)

    def tobytes(self, order="C"):
        """The scalar's bytes in memory, as a 0-d array of its dtype holds them."""
        return array(self).tobytes(order)


class number(generic):
    __slots__ = ()


class flexible(generic):
    __slots__ = ()


class character(flexible):
    __slots__ = ()


class str_(str, character):
    """NumPy's string scalar, a string array's element: a str."""
    __slots__ = ()

    # (NumPy holds the scalar as its UCS4 buffer, of the str's length, and reads
    # its text back from that buffer, trailing NULs dropped as a U array's
    # element drops them: so str(), repr(), format(), item(), np.str_() of it
    # and a pickle give np.str_('\0') as '' while the str itself (its length,
    # hash, == and the str methods) keeps the NUL, as NumPy 2.5.1's)
    def __repr__(self):
        return "np.str_(%s)" % str.__repr__(_str_text(self))

    def __str__(self):
        return _str_text(self)

    # (str.__format__ of a str subclass, as CPython's: an empty spec (by its
    # length, not its ==) is str() of it, so the buffer's text; any other
    # formats the str itself, NULs too, and gives back the scalar when
    # nothing changed and it isn't empty)
    def __format__(self, spec):
        if not isinstance(spec, str):
            raise TypeError("__format__() argument must be str, not %s" % type(spec).__name__)
        if str.__len__(spec) == 0:
            return str(self)
        s = str.__str__(self)
        r = format(s, spec)
        return self if s and r == s else r

    # (truth: the exact type has no truth slot of its own, so bool() of it is
    # the str's, its length, while its __bool__ attribute, found on lookup
    # (__getattr__ below), and a subclass's truth are NumPy's generic one, the
    # buffer's: false when it is all NULs; __init_subclass__ gives a
    # subclass that one)
    def __getattr__(self, name):
        if name == "__bool__":
            return _str_buffer_bool.__get__(self, type(self))
        return str.__getattribute__(self, name)

    def __init_subclass__(cls, **kw):
        super().__init_subclass__(**kw)
        mro = cls.__mro__
        if not _builtins.any("__bool__" in vars(b) for b in mro[:mro.index(str_)]):
            cls.__bool__ = _str_buffer_bool

    # (the buffer itself, as PEP 688's exporter: the text's UCS4 code units,
    # little-endian, 4 bytes a character, read-only; so a bytearray of those
    # bytes compares equal to it. The flags as NumPy's scalar takes them: an
    # index-sized int that a C int holds, a writable request refused)
    def __buffer__(self, flags, /):
        flags = _operator.index(flags)
        if not -(1 << 63) <= flags < (1 << 63):
            raise OverflowError("cannot fit 'int' into an index-sized integer")
        if not -(1 << 31) <= flags < (1 << 31):
            raise OverflowError("buffer flags out of range")
        if flags & 1:
            raise BufferError("scalar buffer is readonly")
        return memoryview(str.__str__(self).encode("utf-32-le", "surrogatepass"))

    # (a pickle remakes the scalar from its buffer, as NumPy's
    # multiarray.scalar(dtype, bytes): the text, trailing NULs dropped, an
    # exact np.str_ even of a subclass's instance; a copy is the scalar)
    def __reduce__(self):
        return (str_, (_str_text(self),))

    def __copy__(self):
        return self

    def __deepcopy__(self, memo):
        return self

    # (int, float and complex of the text, as of a str, with NumPy's messages,
    # which name the np.str_)
    def __int__(self):
        try:
            return int(str.__str__(self))
        except ValueError:
            raise ValueError("invalid literal for int() with base 10: %r" % (self,)) from None

    def __float__(self):
        try:
            return float(str.__str__(self))
        except ValueError:
            raise ValueError("could not convert string to float: %r" % (self,)) from None

    def __complex__(self):
        return complex(str.__str__(self))

    @property
    def dtype(self):
        return dtype("U%d" % len(self))

    # (its buffer's size: 4 bytes a character of the str, NULs too)
    @property
    def itemsize(self):
        return 4 * str.__len__(self)

    @property
    def nbytes(self):
        return 4 * str.__len__(self)

    def item(self):
        return _str_text(self)


def _str_text(s):
    """A str_ scalar's text as NumPy reads it from its buffer: trailing NULs dropped."""
    return str.__str__(s).rstrip("\0")


def _str_buffer_bool(self):
    """NumPy's generic truth of a str_ scalar, its buffer's: false when it is all NULs."""
    return _str_text(self) != ""


class integer(number):
    __slots__ = ()


class signedinteger(integer):
    __slots__ = ()


class unsignedinteger(integer):
    __slots__ = ()


class inexact(number):
    __slots__ = ()


class floating(inexact):
    __slots__ = ()


class complexfloating(inexact):
    __slots__ = ()


# (a scalar's operation with an object NumPy knows nothing of, as NumPy's object loop: the Python operator on the
# scalar's plain value (np.True_ as True, an int64 as an int, a float32 as a float) and the object, whose own
# methods answer, np.True_ + mpmath.mpf(1) is mpf('2.0'), or Python's TypeError naming the plain type. Not for an
# object NumPy may make an array of or defer to: a sequence, a str or bytes, one with the array protocols, an
# __array_ufunc__ or an __array_priority__, which keep the reflected operation's way)
_PYOPS = {"add": _operator.add, "subtract": _operator.sub, "multiply": _operator.mul, "true_divide": _operator.truediv,
          "floor_divide": _operator.floordiv, "remainder": _operator.mod, "power": _operator.pow,
          "less": _operator.lt, "less_equal": _operator.le, "greater": _operator.gt, "greater_equal": _operator.ge,
          "equal": _operator.eq, "not_equal": _operator.ne, "left_shift": _operator.lshift,
          "right_shift": _operator.rshift, "bitwise_and": _operator.and_, "bitwise_or": _operator.or_,
          "bitwise_xor": _operator.xor}
_NO_COMPLEX_LOOP = ("floor_divide", "remainder")
_ARRAYISH = ("__array_ufunc__", "__array_priority__", "__array__", "__array_interface__", "__array_struct__")


def _object_operand(other):
    # (a sequence as NumPy's array coercion finds one, PySequence_Check: __len__ and __getitem__ both, a dict not;
    # an object with __iter__ alone, or only one of the two, a dict, is an object scalar there, whose own reflected
    # method gets the plain value, 'int')
    t = type(other)
    return (not isinstance(other, (str, bytes, bytearray)) and not _builtins.any(hasattr(t, a) for a in _ARRAYISH)
            and (isinstance(other, dict) or not (hasattr(t, "__len__") and hasattr(t, "__getitem__"))))


def _plain(x):
    for c in type(x).__mro__:
        conv = _PLAIN.get(c)
        if conv is not None:
            return conv(x)
    return x


_LOOP_CMP = {"equal": _operator.eq, "not_equal": _operator.ne, "less": _operator.lt, "less_equal": _operator.le,
             "greater": _operator.gt, "greater_equal": _operator.ge}


def _complex_order(op, x, y, where=True):
    """<, <=, > or >= with a complex number: by the real part, then the imaginary part, a NaN reported as invalid (where
    where= computes)."""
    from numpy._ufunc_loops import _complex_bool_loop
    # (a Python number takes the other operand's precision: complex64(0.1) > 0.1 is False)
    dt = result_type(x, y)
    x, y = (asarray(v).astype(dt).astype(complex128) for v in (x, y))
    r, bad = _complex_bool_loop(op, x, y)
    _fp_report(op, invalid=_builtins.bool(asarray(bad if where is True else logical_and(bad, where)).any()))
    return r[()] if isinstance(r, ndarray) and r.ndim == 0 else r


def _complex_scalar_order(op, x, y):
    """<, <=, > or >= of two scalars, one of them a NumPy complex number: NumPy's scalar operators order by the real
    part, and by the imaginary part only where the real parts are equal, so a NaN in a part not compared changes nothing
    (np.complex128(0) < complex(1, nan) is True), where np.less and the arrays' operators give False; no warning. Only
    where one of the two has the result's type: a complex64 with a float64 or an int64 is the ufunc's."""
    dt = result_type(x, y)
    if dt not in [v.dtype for v in (x, y) if isinstance(v, (generic, ndarray))]:
        return _complex_order(op, x, y)
    if dt == complex64:
        # (a Python number in single precision, as each side is read)
        for v in (x, y):
            if type(v) in (_builtins.float, _builtins.complex):
                _fp_report("cast", over=_narrow_flags(asarray([v.real, v.imag]))[0])
    # (the numbers' own values, whatever a subclass's __complex__ says; a Python number too small for single precision is
    # not reported, as NumPy's scalar math doesn't, where an array's cast would be under np.errstate "raise")
    with errstate(all="ignore"):
        a, b = (asarray(v).astype(dt).astype(complex128)[()] for v in (x, y))
    f = _LOOP_CMP[op]
    return bool_(f(a.imag, b.imag) if a.real == b.real else f(a.real, b.real))


def _other_sequence(other):
    """Whether other is a sequence of a class NumPy knows nothing of (a deque, a UserList), which it reads as an array."""
    t = type(other)
    return hasattr(t, "__getitem__") and hasattr(t, "__len__") and not isinstance(other, (str, bytes, bytearray, dict)) \
        and not (hasattr(t, "leading_coefficient") and _builtins.any(
            "leading_coefficient" in c.__dict__ and c.__module__.startswith(("_sage_", "sage_")) for c in t.__mro__)) \
        and not _builtins.any(hasattr(t, a) for a in _ARRAYISH)


def _repeats(other):
    """Whether * with a number is the sequence's own repetition: a list's, a tuple's, a deque's and an array.array's (a
    slot of the type in CPython), not a class's __mul__."""
    return isinstance(other, (_builtins.list, _builtins.tuple)) or _builtins.any((c.__module__, c.__name__) in (("collections", "deque"), ("array", "array")) for c in type(other).__mro__)


def _scalar_compare(name, self, other):
    """A NumPy number compared with a string or bytes (equal to none, no order), or with a sequence or an object with
    __array__, as its 0-d array is: an array, of one answer for each value."""
    if not isinstance(other, (list, tuple, range, str, bytes, bytearray, memoryview, type)):
        t = type(other)
        if _other_sequence(other):
            other = _np.seq_items(other, False)
            if other is None:  # (its items can't be read: one object, left to its own operator)
                return NotImplemented
        elif getattr(t, "__array_ufunc__", None) is not None:
            # (the comparison's ufunc asks it, NEP 13, as an array's operator does: of the number's 0-d array)
            return _g[name](asarray(self), other)
        elif _builtins.any(hasattr(t, a) for a in ("__array_ufunc__", "__array_priority__")) or not hasattr(t, "__array__"):
            return NotImplemented
    return _np.compare(name, self, other)


def _binop(name, rev=False, py=None):
    pyop = _PYOPS.get(name)
    compares = name in _LOOP_CMP

    def f(self, other):
        if compares and isinstance(other, ndarray) and (other.ndim == 0 or other.dtype.kind == "U"):
            return _np.compare(name, self, other)
        if type(other) in _NO_HOOK:
            return _np.binary(name, other, self, True) if rev else _np.binary(name, self, other, True)
        if type(other) not in (_builtins.list, _builtins.tuple, _builtins.range) \
                and isinstance(other, (_builtins.list, _builtins.tuple)):
            # (a list or tuple subclass with a priority, or __array_ufunc__ = None: its own method's, as NumPy's scalar
            # defers; one with an __array_ufunc__ takes the operation)
            t = type(other)
            hook = getattr(t, "__array_ufunc__", _NoValue)
            if hook is None or (hook is _NoValue and hasattr(t, "__array_priority__")):
                return NotImplemented
            if hook is not _NoValue and py is not None:
                return getattr(array(self), py)(other)
        if compares:
            if isinstance(other, (str, _builtins.list, _builtins.tuple, _builtins.range)):
                return _scalar_compare(name, self, other)
            if isinstance(other, _np.flatiter):
                return _np.compare(name, self, other)
        if py is not None and isinstance(other, (_builtins.list, _builtins.tuple, _builtins.range)):
            # (a list, tuple or range as NumPy's scalar takes it: converted and broadcast, the scalar's 0-d array's operator)
            o = asarray(other)
            if o.dtype.kind in "US":
                return NotImplemented  # (a sequence of strings: no loop with a number, the TypeError)
            return getattr(array(self), py)(o)
        if py is None and isinstance(other, _builtins.range):
            # (*: a list or tuple is Python's repetition, a range an array)
            return getattr(array(self), "__rmul__" if rev else "__mul__")(asarray(other))
        # Neither operand supplies // or % here. Name both NumPy types
        # as Python does when the reflected operator also declines.
        if name in _NO_COMPLEX_LOOP and isinstance(other, flatiter) and type(self) in (complex64, complex128):
            a, b = "numpy." + type(self).__name__, "numpy.flatiter"
            if rev:
                a, b = b, a
            op = "//" if name == "floor_divide" else "%"
            raise TypeError(f"unsupported operand type(s) for {op}: '{a}' and '{b}'")
        if not isinstance(other, (int, float, complex, ndarray, generic, _np.flatiter)):
            if getattr(type(other), "_meets_numpy", False):
                # (a matrix or vector of Sage's: the operation with its array)
                return other._with_numpy_number(pyop, self, not rev)
            if not rev and _np.is_rational(other):
                # (a Sage Rational: as the NumPy scalar its array of no dimensions holds)
                r = _np.scalar_rational(name, self, other)
                if r is not None:
                    return r
                if isinstance(self, (float, complex)):
                    return getattr(array(self), py or "__mul__")(_np.rational_operand(other))
                # (an integer past int64: an object, its own operator beside Python's int)
                r = pyop(_plain(self), other)
                return bool_(r) if compares else r
            # (a complex scalar's // and %: NumPy declines them, so Python's TypeError names the scalar's own type,
            # np.complex64(0) // None)
            no_loop = name in _NO_COMPLEX_LOOP and isinstance(self, complex)
            hook = None if no_loop or compares else getattr(type(other), "__array_ufunc__", None)
            if hook is not None and hook is not _NDARRAY_AU and not isinstance(other, _matrix_type):
                # (the operation's ufunc asks it, NEP 13, as NumPy's scalars do: np.float64(3) // length in metres)
                return _g[name](other, self) if rev else _g[name](self, other)
            if pyop is not None and not no_loop and _object_operand(other):
                v = _plain(self)
                return pyop(other, v) if rev else pyop(v, other)
            if not compares and (py is not None or not _repeats(other)) and _other_sequence(other) \
                    and not (py == "__rtruediv__" and type(other).__module__.startswith("_sage_")):
                return getattr(array(self), py or ("__rmul__" if rev else "__mul__"))(other)
            return _scalar_compare(name, self, other) if compares else NotImplemented
        return _np.binary(name, other, self, True) if rev else _np.binary(name, self, other, True)
    f.__name__ = name
    return f


def _unop(name):
    def f(self):
        return getattr(_np, "u_" + name)(self, True)
    return f


def _arith(cls):
    # (a sequence times an integer scalar is its repetition, as NumPy's: * leaves lists and tuples alone)
    for py, op in (("add", "add"), ("sub", "subtract"), ("mul", "multiply"), ("truediv", "true_divide"),
                   ("floordiv", "floor_divide"), ("mod", "remainder"), ("pow", "power")):
        seq = None if py == "mul" else py
        setattr(cls, "__%s__" % py, _binop(op, py=seq and "__%s__" % py))
        setattr(cls, "__r%s__" % py, _binop(op, True, seq and "__r%s__" % py))
    for py, op in (("lt", "less"), ("le", "less_equal"), ("gt", "greater"), ("ge", "greater_equal"),
                   ("eq", "equal"), ("ne", "not_equal")):
        setattr(cls, "__%s__" % py, _binop(op, py="__%s__" % py))
    # (divmod as NumPy's: floor_divide and remainder, nan and inf, no error)
    fd, rm = _binop("floor_divide", py="__floordiv__"), _binop("remainder", py="__mod__")
    rfd, rrm = _binop("floor_divide", True, "__rfloordiv__"), _binop("remainder", True, "__rmod__")
    def divmod_(f, g, rev=False):
        def h(self, o):
            if not rev and type(o) not in _NO_HOOK and _np.is_rational(o):
                return _np.scalar_rational("divmod", self, o)
            if _fp_watch:
                # (its two results' errors together, as NumPy's divmod reports them)
                if not isinstance(o, (generic, ndarray)) and hasattr(type(o), "__array__") and _np._no_override(o):
                    o = asarray(o)  # (converted once)
                with errstate(all="ignore"):
                    r = h(self, o)
                if type(r) is tuple:
                    name = "scalar divmod" if isinstance(o, (generic, _builtins.int, _builtins.float)) else "divmod"
                    try:
                        _np._fp_check("divmod", name, [o, self] if rev else [self, o], r)
                    except NotImplementedError:
                        # (64-bit integers no array here holds: only a zero divisor is an error)
                        if (self if rev else o) == 0:
                            _fp_report(name, divide=True)
                return r
            r = _np.binary("divmod", o, self, True) if rev else _np.binary("divmod", self, o, True)
            if r is not NotImplemented:
                return r
            try:
                q = f(self, o)
            except TypeError:
                if isinstance(o, (str, bytes)) or not hasattr(type(o), "__len__"):
                    raise
                q = None  # (objects without such a loop)
            if q is None or isinstance(q, ndarray) and q.dtype.kind == "O":
                raise TypeError("ufunc 'divmod' not supported for the input types, and the inputs could not be safely "
                                "coerced to any supported types according to the casting rule ''safe''")
            return NotImplemented if q is NotImplemented else (q, g(self, o))
        return h
    cls.__divmod__ = divmod_(fd, rm)
    cls.__rdivmod__ = divmod_(rfd, rrm, True)
    cls.__neg__ = _unop("negative")
    cls.__pos__ = _unop("positive")
    cls.__abs__ = _unop("absolute")
    return cls


def _bits(cls):
    # (the bitwise operators of an integer or bool scalar as NumPy's typed,
    # wrapped ufuncs: those inherited from int give a Python int, unwrapped,
    # so np.int8(100) << 3 was 800 where NumPy gives np.int8(32); a class's
    # own (np.bool_'s logical & | ~) are kept)
    for py, op in (("lshift", "left_shift"), ("rshift", "right_shift"), ("and", "bitwise_and"),
                   ("or", "bitwise_or"), ("xor", "bitwise_xor")):
        if "__%s__" % py not in cls.__dict__:
            setattr(cls, "__%s__" % py, _binop(op, py="__%s__" % py))
        setattr(cls, "__r%s__" % py, _binop(op, True, "__r%s__" % py))
    if "__invert__" not in cls.__dict__:
        cls.__invert__ = _unop("invert")
    return cls


@_arith
class float64(float, floating):
    __slots__ = ()
    # (a real float subclass in NumPy too: the builtin operators' usual order
    # already gives NumPy's result, so not the scalars' reflected-first rule)
    _pyjs_numpy_scalar = False
    __hash__ = float.__hash__

    def __new__(cls, v=0.0):
        if not isinstance(v, float) and not isinstance(v, int) and type(v) is not str and isinstance(v, (list, tuple, range, ndarray, _np.flatiter)):
            # (as NumPy: a sequence gives an array, a 0-d array a scalar, of the subclass asked for)
            r = asarray(v, float64)
            if r.ndim:
                return r
            return r[()] if cls is float64 else float.__new__(cls, r[()])
        return float.__new__(cls, v)

    def __repr__(self):
        return "np.float64(%s)" % float.__repr__(self)

    def __str__(self):
        return float.__repr__(self)

    def is_integer(self):
        return float.is_integer(self)


# (float64's arithmetic and comparisons with a float64, a Python float or a Python int of at most 2**53 in magnitude,
# the operands of a course right-hand side: the builtin float operation is NumPy's there (IEEE double, the same
# result bit for bit; an int that size converts exactly), without the ufunc machinery, #4191. Division only by a
# nonzero, and a non-finite result takes the ufunc too (NumPy's inf or nan and its warning come from it); //, %, **
# and the rest keep the ufunc.)
_F = float
_FMAX = 1.7976931348623157e308
_f64new = float.__new__
_fabs, _fle = _F.__abs__, _F.__le__


def _fin(v, _fle=_fle, _fabs=_fabs, _FMAX=_FMAX):
    # (finite, tested without making a NaN or an infinity: none is computed on this path, as a NaN made here can
    # change the bits a later NaN result gets)
    return _fle(_fabs(v), _FMAX)


def _quiet(f):
    """f, which stands for a C or Fortran function of NumPy's or SciPy's that reports no floating-point errors"""
    def g(*args, **kw):
        if not _fp_watch:
            return f(*args, **kw)
        with errstate(all="ignore"):
            return f(*args, **kw)
    g.__name__, g.__doc__ = f.__name__, f.__doc__
    return g


# (whether an error state other than NumPy's default warnings is asked for: an operation's errors are then found after
# it, and float64's own fast methods stand aside)
_fp_watch = False


def _f64_fast(op, rop, _cls=float64, _F=_F, _f64new=_f64new, _fin=_fin, _FMAX=_FMAX):
    fwd = getattr(_F, op)
    slow, rslow = float64.__dict__[op], float64.__dict__[rop]

    def f(self, other):
        if _fp_watch:
            return slow(self, other)
        t = type(other)
        if (t is _cls or t is _F or (t is int and -9007199254740992 <= other <= 9007199254740992)) and \
                type(self) is _cls and _fin(self) and (t is int or _fin(other)):
            v = fwd(self, other)
            if -_FMAX <= v <= _FMAX:
                return _f64new(_cls, v)
        return slow(self, other)

    def r(self, other):
        if _fp_watch:
            return rslow(self, other)
        t = type(other)
        if type(self) is _cls and (t is _F or (t is int and -9007199254740992 <= other <= 9007199254740992)) and \
                _fin(self) and (t is int or _fin(other)):
            v = fwd(_F(other), self)
            if -_FMAX <= v <= _FMAX:
                return _f64new(_cls, v)
        return rslow(self, other)
    f.__name__, r.__name__ = op, rop
    return f, r


for _op in ("add", "sub", "mul"):
    _fw, _rv = _f64_fast("__%s__" % _op, "__r%s__" % _op)
    setattr(float64, "__%s__" % _op, _fw)
    setattr(float64, "__r%s__" % _op, _rv)


def _f64_truediv_fast(_cls=float64, _F=_F, _f64new=_f64new, _fin=_fin, _FMAX=_FMAX):
    slow, rslow = float64.__dict__["__truediv__"], float64.__dict__["__rtruediv__"]
    div = _F.__truediv__

    def f(self, other):
        if _fp_watch:
            return slow(self, other)
        t = type(other)
        if (t is _cls or t is _F or (t is int and -9007199254740992 <= other <= 9007199254740992)) and \
                (other != 0 if t is int else _F.__ne__(other, 0.0) and _fin(other)) and type(self) is _cls and \
                _fin(self):
            v = div(self, other)
            if -_FMAX <= v <= _FMAX:
                return _f64new(_cls, v)
        return slow(self, other)

    def r(self, other):
        if _fp_watch:
            return rslow(self, other)
        t = type(other)
        if type(self) is _cls and (t is _F or (t is int and -9007199254740992 <= other <= 9007199254740992)) and \
                _F.__ne__(self, 0.0) and _fin(self) and (t is int or _fin(other)):
            v = div(_F(other), self)
            if -_FMAX <= v <= _FMAX:
                return _f64new(_cls, v)
        return rslow(self, other)
    f.__name__, r.__name__ = "__truediv__", "__rtruediv__"
    return f, r


float64.__truediv__, float64.__rtruediv__ = _f64_truediv_fast()


def _f64_cmp_fast(op, _t, _f, _cls=float64, _F=_F):
    fwd = getattr(_F, op)
    slow = float64.__dict__[op]

    def f(self, other):
        t = type(other)
        if type(self) is _cls and (t is _cls or t is _F or
                                      (t is int and -9007199254740992 <= other <= 9007199254740992)):
            return _t if fwd(self, other) else _f
        return slow(self, other)
    f.__name__ = op
    return f


def _f64_unop(fast, slow, _cls=float64, _F=_F, _f64new=_f64new):
    def f(self):
        # (a NaN keeps the ufunc's path: its sign bit as NumPy sets it)
        return _f64new(_cls, fast(self)) if type(self) is _cls and _F.__eq__(self, self) else slow(self)
    f.__name__ = slow.__name__
    return f


float64.__neg__ = _f64_unop(_F.__neg__, float64.__dict__["__neg__"])
float64.__abs__ = _f64_unop(_F.__abs__, float64.__dict__["__abs__"])


def _f32(v):
    return _np.array([float(v)], "float32").item()


@_arith
class float32(float, floating):
    __slots__ = ()
    __hash__ = float.__hash__

    def __new__(cls, v=0.0):
        if isinstance(v, (list, tuple, range, ndarray, _np.flatiter)):
            r = asarray(v, float32)
            if r.ndim:
                return r
            return r[()] if cls is float32 else float.__new__(cls, r[()])
        if cls is float32 and isinstance(v, float32) and float.__ne__(v, v):
            # (a NaN keeps its bits, as NumPy's: through an array, which holds them; float's own comparison, not one
            # a subclass defines, and a subclass of float32 made as before)
            return asarray(v, float32)[()]
        if _fp_watch and isinstance(v, generic):
            return float.__new__(cls, _np.asarray(v, "float32").item())  # (its cast reports)
        return float.__new__(cls, _f32(v))

    def __repr__(self):
        return "np.float32(%s)" % _np.format_f32(float(self))

    def __str__(self):
        return _np.format_f32(float(self))

    def __format__(self, spec):
        # (as NumPy's gentype_format: a floating scalar formats as the Python
        # float of its value, so f"{np.float32(1e7)}" is '10000000.0')
        return format(float(self), spec)


class float16(floating):
    """Half precision: not supported yet (NumPy stores it in binary16)."""

    def __new__(cls, *args, **kwargs):
        raise NotImplementedError("np.float16: float16 (half precision) is not supported yet")


half = float16


class datetime64(generic):
    """A date or time, a scalar of NumPy's datetime64 dtype: not supported yet (the class is there to be named, as an
    isinstance() or a type annotation names it)."""

    def __new__(cls, *args, **kwargs):
        raise NotImplementedError("np.datetime64: datetime64 and timedelta64 are not supported yet; Python's datetime module has dates and times")


class timedelta64(signedinteger):
    """A length of time, a scalar of NumPy's timedelta64 dtype: not supported yet (the class is there to be named, as an
    isinstance() or a type annotation names it)."""

    def __new__(cls, *args, **kwargs):
        raise NotImplementedError("np.timedelta64: datetime64 and timedelta64 are not supported yet; Python's datetime.timedelta is a length of time")


def _intrepr(name):
    name = {"longlong": "int64", "ulonglong": "uint64"}.get(name, name)
    def r(self):
        return "np.%s(%s)" % (name, int.__repr__(self))
    return r


_INT_NAMES = ("int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64", "longlong", "ulonglong")
_g = globals()


def _int_new(cls, value=0):
    # (a Python int: the scalar holds it exactly, as NumPy's, past 2**53
    # too (it is an int; only arrays of int64 are doubles), after NumPy's
    # range checks; anything else as array creation makes it: the dtype's
    # range, its one conversion protocol, a sequence an array)
    if cls not in _INT_TYPES:
        # Keep the subclass (and its sequence slots) after the base scalar's conversion.
        base = next(t for t in cls.__mro__ if t in _INT_TYPES)
        v = base(value)
        return v if isinstance(v, ndarray) else int.__new__(cls, int(v))
    value = _whole(value)
    if type(value) is int:
        if value < -2**63 or value > (2**64 - 1 if cls.__name__ in ("uint64", "ulonglong") else 2**63 - 1):
            if cls in (longlong, ulonglong):
                raise OverflowError("int too big to convert")
            # (the scalar's own conversion, before the dtype's bounds)
            raise OverflowError("Python int too large to convert to C long")
        if cls.__name__ in ("int64", "uint64", "longlong", "ulonglong"):
            if value < 0 and cls.__name__ in ("uint64", "ulonglong"):
                raise OverflowError(f"Python integer {value} out of bounds for uint64")
            return int.__new__(cls, value)
    if isinstance(value, floating):
        # (a NumPy float scalar is cast, as an array element of its type is: NaN, infinity and out-of-range values
        # as NumPy's per-element conversion gives them, with its warning, #2149; a Python float goes by int())
        return array(value, dtype=type(value)).astype(cls)[()]
    r = array(value, dtype=cls)
    return r if r.ndim else r[()]


for _name in _INT_NAMES:
    _base = unsignedinteger if _name.startswith("u") else signedinteger
    _cls = type(_name, (int, _base), {"__slots__": (), "__repr__": _intrepr(_name), "__new__": _int_new,
                                     "__str__": int.__repr__, "__hash__": int.__hash__})
    _bits(_arith(_cls))
    _g[_name] = _cls


@_bits
@_arith
class bool(int, generic):
    """np.bool_ (an int subclass here; NumPy's is not, but it compares the same)."""
    __slots__ = ()
    __hash__ = int.__hash__
    # NumPy's bool is no index: operator.index refuses it, by this name
    # (its C type's; lib/_operator.py)
    _pyjs_not_an_index = "numpy.bool"

    def __new__(cls, v=False):
        if not isinstance(v, int) and not isinstance(v, float) and isinstance(v, (list, tuple, range, ndarray, _np.flatiter)):
            # (a sequence or an array: the array of its elements' truths, as NumPy's)
            r = array(v, dtype=bool_)
            if r.ndim:
                return r
        return int.__new__(cls, 1 if _builtins.bool(v) else 0)

    def __repr__(self):
        return "np.True_" if self else "np.False_"

    def __str__(self):
        return "True" if self else "False"

    def __bool__(self):
        return int(self) != 0

    def __and__(self, o):
        return _np.binary("logical_and", self, o) if isinstance(o, (_builtins.bool, bool_)) else _bool_bits("and", self, o)

    def __or__(self, o):
        return _np.binary("logical_or", self, o) if isinstance(o, (_builtins.bool, bool_)) else _bool_bits("or", self, o)

    def __xor__(self, o):
        return _bool_bits("xor", self, o)

    def __invert__(self):
        return bool_(not self)

    def __format__(self, spec):
        return format(_builtins.bool(self), spec)


def _bool_bits(op, x, o):
    # (an object with __array__: its array, but for a class that takes the operation itself, by an __array_ufunc__ or a
    # priority, as pandas' do)
    if isinstance(o, _matrix_type):
        return NotImplemented  # (its own reflected operator gives a matrix)
    t = type(o)
    if hasattr(t, "__array__") and not isinstance(o, (ndarray, generic)) \
            and not hasattr(t, "__array_ufunc__") and not hasattr(t, "__array_priority__"):
        o = asarray(o)
    return _BOOL_BITS[op](x, o)


_BOOL_BITS = {op: _binop("bitwise_" + op, py="__%s__" % op) for op in ("and", "or", "xor")}
bool_ = bool  # NumPy 2 calls it np.bool, with np.bool_ an alias


def _complex_real(z, conv):
    # (float() and int() of a NumPy complex scalar, as NumPy's nb_float and nb_int of one: its real part, with the
    # ComplexWarning a cast to a real type gives, attributed to the caller of float() or int(); a Python complex
    # refuses both)
    import warnings
    warnings.warn("Casting complex values to real discards the imaginary part", exceptions.ComplexWarning, stacklevel=3)
    return conv(z.real)


@_arith
class complex128(complex, complexfloating):
    __slots__ = ()
    # (a real complex subclass in NumPy too: the builtin operators' usual order
    # already gives NumPy's result, so not the scalars' reflected-first rule)
    _pyjs_numpy_scalar = False
    __hash__ = complex.__hash__

    def __float__(self):
        return _complex_real(self, float)

    def __repr__(self):
        r = complex.__repr__(self)
        return "np.complex128(%s)" % (r[1:-1] if r.startswith("(") else r)

    def __str__(self):
        return complex.__repr__(self)

    def __int__(self):
        # (NumPy's: the real part's int(), with its ComplexWarning)
        import warnings

        warnings.warn("Casting complex values to real discards the imaginary part", exceptions.ComplexWarning, stacklevel=2)
        return int(self.real)


_NO_IMAG = object()  # (complex64's imag not given)


@_arith
class complex64(complex, complexfloating):
    __slots__ = ()
    __hash__ = complex.__hash__

    def __new__(cls, *args, **kw):
        # (each part rounded to float32, as NumPy's complex64 holds it: np.complex64(1.7) is 1.7000000476837158.
        # Positional only, as NumPy 2.5.1's: np.complex64(real=1) raises TypeError. One argument: a list or tuple
        # (its strings and bytes parsed as complex numbers) or an array of dimension 1 or more is an array; None is nan+nanj; bytes are
        # parsed as a str is. Two: _c64_parts)
        if kw:
            raise TypeError("this function got an unexpected keyword argument '%s'" % next(iter(kw)))
        if len(args) > 2:
            raise TypeError("function takes at most 2 arguments (%d given)" % len(args))
        real = args[0] if args else 0
        imag = args[1] if len(args) == 2 else _NO_IMAG
        if imag is _NO_IMAG:
            if isinstance(real, (range, _np.flatiter)):
                return asarray(real, complex64)
            if isinstance(real, (list, tuple)):
                return asarray(_c64_texts(real), complex64)
            if isinstance(real, ndarray) and real.ndim:
                return asarray(real, complex64)
            if real is None:
                return complex.__new__(cls, _math.nan, _math.nan)
            z = complex(real.decode("ascii") if isinstance(real, bytes) else real)
        else:
            z = _c64_parts(real, imag)
        if _fp_watch:
            _np.asarray(real if imag is _NO_IMAG and isinstance(real, generic) else z, complex64)  # (reports a part past float32's range)
        return complex.__new__(cls, _np.fround(z.real), _np.fround(z.imag))

    def __float__(self):
        return _complex_real(self, float)

    # (repr and str as NumPy's: each part's float32 shortest digits, a trailing .0 dropped, as Python's complex)
    def __repr__(self):
        r = _c64_text(self)
        return "np.complex64(%s)" % (r[1:-1] if r.startswith("(") else r)

    def __str__(self):
        return _c64_text(self)

    def __int__(self):
        # (NumPy's: the real part's int(), with its ComplexWarning; the real part single precision, as a complex64
        # holds it: int(np.complex64(1.99999999)) is 2, int(np.complex64(16777217)) is 16777216)
        import struct
        import warnings

        warnings.warn("Casting complex values to real discards the imaginary part", exceptions.ComplexWarning, stacklevel=2)
        return int(struct.unpack("f", struct.pack("f", self.real))[0])


def _c64_texts(v):
    # (a nested list or tuple with its str and bytes items as Python complex numbers, as NumPy parses them for a
    # complex64 array: np.complex64([b"1", b"2j"]) is [1+0j, 2j])
    if isinstance(v, (list, tuple)):
        return [_c64_texts(x) for x in v]
    if isinstance(v, bytes):
        return complex(v.decode("ascii"))
    return complex(v) if isinstance(v, str) else v


def _c64_parts(real, imag):
    # np.complex64(real, imag) as NumPy 2.5.1 behaves: real's complex value + imag*1j, where real may be a NumPy
    # complex (a complex64 scalar, a 0-d array) or an object with __complex__ and __float__ or __index__, whose
    # complex conversion is kept (x with __complex__ 3+4j and __float__ 3.0: np.complex64(x, 2) is 3+6j), and a NumPy
    # complex imag gives its real part with a ComplexWarning (np.complex64(1, np.complex64(2j)) is 1+0j); None, a
    # str, bytes, a Python complex (a complex128 too) or an object with no __float__ or __index__ raise TypeError.
    # Signed zeros: the imaginary part is imag itself for a real that is a Python or NumPy real scalar or an object
    # converted by __float__ or __index__, and the sum real.imag + imag otherwise, a 0-d real array's imaginary part
    # being +0 (np.complex64(np.array(-1.), -0.) is -1+0j, NumPy's; np.complex64(-1., -0.) is -1-0j)
    def bad():
        raise TypeError("Could not convert arguments into a complex scalar. '%r' given." % ((real, imag),))

    def part(v, keep_imag):
        if isinstance(v, ndarray) and v.ndim == 0:
            if v.dtype.kind == "O":
                # (a 0-d object array: its element converted as NumPy converts the array, complex() for the real
                # part (a complex element's imaginary part kept, a real one's +0), float() for the imaginary part:
                # np.complex64(np.array(np.complex64(3+4j), dtype=object), 2) is 3+6j)
                e = v[()]
                if e is None:
                    bad()
                return complex(e) if keep_imag else float(e)
            if v.dtype.kind == "c":
                if not keep_imag:
                    raise TypeError("float() argument must be a string or a real number, not 'complex'")
                return complex(v[()])
            v = v[()]
            if keep_imag:
                return complex(float(v), 0.0)
        if isinstance(v, complex64):
            if keep_imag:
                return complex(v)
            import warnings
            warnings.warn("Casting complex values to real discards the imaginary part", exceptions.ComplexWarning, stacklevel=4)
            return complex(v).real
        if v is None or isinstance(v, (str, bytes, complex)):
            bad()
        t = type(v)
        # (a __complex__ of the object's own classes: not one the float or int type may carry)
        if keep_imag and not isinstance(v, generic) and _builtins.any("__complex__" in c.__dict__ for c in t.__mro__
                                                                    if c not in (_builtins.float, _builtins.int, _builtins.object)):
            if not (hasattr(t, "__float__") or hasattr(t, "__index__")):
                bad()
            return complex(v)
        try:
            return float(v)
        except TypeError:
            bad()

    re = part(real, True)
    im = part(imag, False)
    return complex(re.real, re.imag + im) if isinstance(re, complex) else complex(re, im)


def _c64_part(v, sign):
    t = _np.format_f32(v)
    if t.endswith(".0"):
        t = t[:-2]
    elif ".0e" in t:
        t = t.replace(".0e", "e")
    return "+" + t if sign and not t.startswith("-") else t


def _c64_text(z):
    re, im = z.real, z.imag
    if re == 0 and _math.copysign(1.0, re) > 0:
        return _c64_part(im, False) + "j"
    return "(%s%sj)" % (_c64_part(re, False), _c64_part(im, True))


True_ = bool_(True)
False_ = bool_(False)

_PLAIN = {float64: float, float32: float, complex128: complex, complex64: complex, bool_: _builtins.bool}
for _name in _INT_NAMES:
    _PLAIN[_g[_name]] = int
for _name, _cls in (("float64", float64), ("float32", float32), ("complex128", complex128), ("bool", bool_),
                    ("int8", int8), ("int16", int16), ("int32", int32), ("int64", int64),
                    ("uint8", uint8), ("uint16", uint16), ("uint32", uint32), ("uint64", uint64),
                    ("longlong", longlong), ("ulonglong", ulonglong)):
    _np.register_scalar(_name, _cls)
_np.register_scalar("complex64", complex64)
# (the dtypes most arrays are made with, by the argument that names each: _creation_dtype)
_QUICK_DTYPES = {}
for _name in (None, _builtins.float, _builtins.int, _builtins.bool, _builtins.complex, float64, float32, int64, int32, uint8, bool_,
              complex128, "float", "int", "float64", "float32", "int64", "int32", "uint8", "bool", "complex", "complex128", "f8", "f4",
              "i8", "i4", "u1", _builtins.object):
    _QUICK_DTYPES[_name] = _dtype_of("float64" if _name is None else _name)
_np.register_str(str_)


# (real, imag and conjugate of a NumPy scalar as NumPy's, of the scalar's own type: those int, float and complex give
# are Python numbers, so np.int8(127).real + 1 was 128 where NumPy wraps it to np.int8(-128))
def _self_part(self):
    return self


def _zero_part(self):
    return _scalar_type(type(self))(0)


_part_re, _part_im = complex.real.__get__, complex.imag.__get__


def _c_real(self):
    r = _part_re(self)
    if r == r:
        return float32(r) if isinstance(self, complex64) else float64(r)
    # (through the scalar as an array, whose part keeps a NaN's bits, as NumPy's)
    return array(self).real[()]


def _c_imag(self):
    r = _part_im(self)
    if r == r:
        return float32(r) if isinstance(self, complex64) else float64(r)
    return array(self).imag[()]


def _c_conjugate(self):
    return _scalar_type(type(self))(complex.conjugate(self))


def _f_conjugate(self):
    return self if type(self) in _PLAIN else _scalar_type(type(self))(self)


for _cls in (float64, float32, bool_) + _builtins.tuple(_g[_n] for _n in _INT_NAMES):
    _cls.real = property(_self_part)
    _cls.imag = property(_zero_part)
    _cls.conjugate = _f_conjugate
for _cls in (complex128, complex64):
    _cls.real = property(_c_real)
    _cls.imag = property(_c_imag)
    _cls.conjugate = _c_conjugate


class object_(generic):
    """NumPy's scalar type of the object dtype (np.dtype(object).type): np.object_(x) is x itself; a sequence or a
    nonzero-dimensional array gives an object array, and a 0-d array gives its element."""

    def __new__(cls, value=None):
        a = asarray(value, dtype=object)
        return a.item() if a.ndim == 0 else a


_np.register_object(object_)
# (np.generic, np.float16 (refused) and NumPy 2.5.1's TypeError for each abstract scalar type as a dtype, a
# subclass of one too)
_np.register_datetime(datetime64, timedelta64)
_np.register_generic(generic, float16, (
    (generic, "Converting `np.generic` to a dtype is not allowed."),
    (flexible, "Converting `np.generic` to a dtype is not allowed."),
    (number, "Converting `np.inexact` or `np.floating` to a dtype not allowed"),
    (inexact, "Converting `np.inexact` or `np.floating` to a dtype not allowed"),
    (floating, "Converting `np.inexact` or `np.floating` to a dtype not allowed"),
    (integer, "Converting 'np.integer' or 'np.signedinteger' to a dtype is not allowed"),
    (signedinteger, "Converting 'np.integer' or 'np.signedinteger' to a dtype is not allowed"),
    (unsignedinteger, "Converting `np.unsignedinteger` to a dtype is not allowed"),
    (complexfloating, "Converting `np.complex` to a dtype is not allowed."),
    (character, "Converting `np.character` to a dtype is not allowed"),
))


def _scalar_round(self, ndigits=None):
    """round() of a NumPy scalar: a Python int without ndigits, else the
    scalar rounded as np.round rounds it, of its own type"""
    if ndigits is None:
        return _builtins.round(_plain(self))
    d = _round_digits(ndigits)
    name = _INT_TYPES.get(_scalar_type(type(self)))
    if name is not None:
        # (exactly: Sagebrush's int64 arrays hold doubles, its scalars hold ints)
        if d >= 0:
            return _scalar_type(type(self))(int(self))
        # NumPy's integer rounding: through doubles, x / 10**-d rounded to
        # even, times 10**-d, then converted back to the type
        f = _round_scale(-d)
        q = float(int(self)) / f
        r = (float(_builtins.round(q)) if _math.isfinite(q) else q) * f
        return _scalar_type(type(self))(_c_double_to_int(r, name))
    return _around0(self, d)


def _c_double_to_int(r, name):
    """The double r as NumPy's conversion to the integer type `name` gives it on
    x86-64, also out of range (where NumPy warns of an invalid cast): the
    types narrower than int32 through int32, uint32 through int64, and an
    out-of-range or NaN conversion to (u)int32/64 gives the least int."""
    def cvt(v, bits):
        lo = -(1 << (bits - 1))
        if not _math.isfinite(v):
            return lo
        t = int(v)
        return t if lo <= t < -lo else lo

    def wrap(v, bits, signed):
        v &= (1 << bits) - 1
        return v - (1 << bits) if signed and v >= 1 << (bits - 1) else v
    signed = not name.startswith("u")
    bits = int(name[3:] if signed else name[4:])
    if bits < 32:
        return wrap(cvt(r, 32), bits, signed)
    if name == "int32":
        return cvt(r, 32)
    if name == "uint32":
        return wrap(cvt(r, 64), 32, False)
    if name == "int64":
        return cvt(r, 64)
    if r >= 2.0 ** 63:  # uint64
        return wrap(cvt(r - 2.0 ** 63, 64) ^ (1 << 63), 64, False)
    return wrap(cvt(r, 64), 64, False)


_INT_TYPES = {_g[_n]: _dtype_of(_g[_n]).name for _n in _INT_NAMES}
for _cls in (float64, float32) + tuple(_INT_TYPES):
    _cls.__round__ = _scalar_round

double = float_ = float64
single = float32
int_ = intp = long = int64
uint = uintp = uint64
byte, ubyte, short, ushort, intc, uintc = int8, uint8, int16, uint16, int32, uint32
cdouble = complex_ = complex128
csingle = complex64


class finfo:
    def __init__(self, dt=float64):
        dt = dtype(dt)
        self.dtype = dt
        if dt.name in ("float32", "complex64"):
            f, vals = float32, (1.1920929e-07, 3.4028235e+38, 1.1754944e-38, 32, 6, 1e-06)
        else:
            f, vals = float64, (2.220446049250313e-16, 1.7976931348623157e+308, 2.2250738585072014e-308, 64, 15, 1e-15)
        # (the limits as scalars of the type, as NumPy's)
        eps, mx, tiny, self.bits, self.precision, res = vals
        self.eps, self.max, self.tiny, self.resolution = f(eps), f(mx), f(tiny), f(res)
        self.min = -self.max
        self.smallest_normal = self.tiny

    def __repr__(self):
        return "finfo(resolution=%s, min=%s, max=%s, dtype=%s)" % (self.resolution, self.min, self.max, self.dtype)


class iinfo:
    def __init__(self, dt=int64):
        dt = dtype(dt)
        self.dtype = dt
        self.bits = dt.itemsize * 8
        if dt.kind == "u":
            self.min, self.max = 0, 2 ** self.bits - 1
        else:
            self.min, self.max = -2 ** (self.bits - 1), 2 ** (self.bits - 1) - 1

    def __repr__(self):
        return "iinfo(min=%d, max=%d, dtype=%s)" % (self.min, self.max, self.dtype)


def issubdtype(arg1, arg2):
    # (as NumPy's: each argument a scalar type, or converted to a dtype once, in order, and its type taken; then
    # the subclass test, so np.issubdtype('U3', 'U5') is True)
    if not (isinstance(arg1, type) and issubclass(arg1, generic)):
        arg1 = dtype(arg1).type
    if not (isinstance(arg2, type) and issubclass(arg2, generic)):
        arg2 = dtype(arg2).type
    return issubclass(arg1, arg2)


def result_type(*arrays_and_dtypes):
    if not arrays_and_dtypes:
        raise ValueError("at least one array or dtype is required")
    # (an np.str_ is a string of its own length, an empty one's 1, never the name of a dtype)
    return _np.result_type(*[asarray(x) if isinstance(x, str_) else x for x in arrays_and_dtypes])


def promote_types(type1, type2):
    a, b = dtype(type1), dtype(type2)
    if type1 is None or type2 is None:
        raise TypeError("did not understand one of the types")
    return _np.result_type(a, b)


_CASTINGS = ("no", "equiv", "safe", "same_kind", "unsafe")
# (same_kind's order of the number kinds: a cast to a later kind, or within one, is allowed; uint to int too, never
# int to uint)
_KIND_RANK = {"b": 0, "u": 1, "i": 2, "f": 3, "c": 4}


def can_cast(from_, to, casting="safe"):
    # (to converted first, then casting checked, as NumPy's argument parsing does; from_ last)
    b = dtype(to)
    # (casting a str or bytes, as NumPy's argument parser takes; any other type a TypeError; a subclass's own
    # value, read through the base type's methods, never its overrides)
    if isinstance(casting, bytes):
        mode = bytes.decode(casting, "latin-1")
    elif isinstance(casting, str):
        mode = str.__str__(casting)
    else:
        raise TypeError("casting must be str, not %s" % ("numpy.ndarray" if type(casting) is ndarray else type(casting).__name__))
    if mode not in _CASTINGS:
        raise ValueError("casting must be one of 'no', 'equiv', 'safe', 'same_kind', 'unsafe' (got %r)" % (casting,))
    casting = mode
    a = from_.dtype if isinstance(from_, (ndarray, str_, _matrix_type)) else dtype(from_)
    if a == b or casting == "unsafe":
        return True
    # (an unsized string target, str or 'U0', takes any string of its kind, in every mode)
    if a.kind == b.kind and b.kind in "SU" and b.itemsize == 0:
        return True
    # Byte swapping is an equivalent cast. Only "no" requires the
    # same byte order. Promotion below always produces a native dtype.
    if casting == "no":
        return False
    if a.kind in "buifc" and b.kind in "buifc":
        a, b = dtype(a.name), dtype(b.name)
    if casting == "equiv":
        return a == b
    # (anything to object; a string to a string by its length, safely, or to any string for same_kind)
    if b.kind == "O":
        return True
    if b.kind == "U":
        if a.kind == "U":
            return casting == "same_kind" or a.itemsize <= b.itemsize
        if a.kind in _KIND_RANK and (casting == "same_kind" or not b.itemsize):
            return True
    # (a string to a number only by "unsafe")
    if a.kind == "U":
        return False
    if _np.result_type(a, b) == b:
        return True
    if casting == "same_kind":
        ka, kb = a.kind, b.kind
        return ka in _KIND_RANK and kb in _KIND_RANK and _KIND_RANK[ka] <= _KIND_RANK[kb]
    return False


# ------------------------------------------------------------------ creation

def _array_dtype(dt):
    # A DType class requests its descriptor, not np.dtype(cls) (object).
    # For conversions the string width comes from the data.
    if dt is None or type(dt) is str:
        return dt
    if type(dt) is type:
        d = _QUICK_DTYPES.get(dt)
        if d is not None:
            return d
    if isinstance(dt, type) and issubclass(dt, _dtype_of):
        return _dtype_of("U") if dt is type(_dtype_of("U")) else _creation_dtype(dt)
    if isinstance(dt, _dtype_of):
        return dt
    if isinstance(dt, (ndarray, bytes, tuple)):
        return _creation_dtype(dt)
    return dt


def _array_order(order, default="K"):
    """An order argument: C, F, A or K in either case, as str or bytes; None is the default."""
    if order is None:
        return default
    if type(order) is str and order in ("C", "K", "F", "A"):
        return order
    # Read str and bytes values without invoking a subclass's own methods.
    if isinstance(order, bytes):
        shown = bytes.__getitem__(order, slice(None))
        o = bytes.decode(shown, "latin-1")
    elif isinstance(order, str):
        shown = o = str.__getitem__(order, slice(None))
        str.encode(o, "utf-8")
    else:
        t = type(order)
        mod = getattr(t, "__module__", "builtins")
        raise TypeError("order must be str, not %s" % ("numpy." + t.__name__ if isinstance(mod, str) and mod.split(".")[0] == "numpy" else t.__name__))
    o = str.upper(o)
    if o not in ("C", "F", "A", "K"):
        raise ValueError("order must be one of 'C', 'F', 'A', or 'K' (got %r)" % (shown,))
    return o


_ORDER_K, _UNSAFE = "K", "unsafe"
_ORDERS = frozenset("CFAK")


def array(object, dtype=None, *, copy=True, order="K", subok=False, ndmin=0, ndmax=64, like=None):
    # (copy=None: object itself where it is an array of the dtype asked for, laid out as the order asks; copy=False:
    # that, or NumPy 2's ValueError; ndmin: a view of it with axes in front; subok keeps a
    # numpy.matrix, the only subclass here)
    if dtype is not None:
        t = type(dtype)
        d = _QUICK_DTYPES.get(dtype) if t is type or t is str else None
        dtype = d if d is not None else _array_dtype(dtype)
    if order is not _ORDER_K and not (type(order) is str and order in _ORDERS):
        order = _array_order(order)
    if subok and _matrix_type and isinstance(object, _matrix_type):
        return _load_matrix().kept(object, array(object._a, dtype, copy=copy, order=order, ndmin=ndmin, ndmax=ndmax, like=like))
    if type(ndmax) is not int or ndmax != 64 or like is not None:
        from numpy._creation import array_ndmax
        return array_ndmax(object, dtype, copy, order, ndmin, ndmax, like)
    if _matrix_type:
        return _np.array(_matrices_in(object, dtype), dtype, copy, ndmin, order)
    return _np.array(object, dtype, copy, ndmin, order)


def asarray(a, dtype=None, order=None, *, device=None, copy=None, like=None):
    if dtype is not None:
        t = type(dtype)
        d = _QUICK_DTYPES.get(dtype) if t is type or t is str else None
        if d is not None:
            dtype = d
        else:
            dtype = _array_dtype(dtype)
            if type(dtype) is str and dtype[:1] == ">" and type(a) is ndarray and not copy and _np_dtype(dtype) is a.dtype:
                # (a byte-swapped dtype named by its string is a new one, equal to the array's, not the same: NumPy
                # gives a view of the array, whose shape is its own, not the array itself)
                a = a.view()
        if _matrix_type:
            a = _matrices_in(a, dtype)
    if device is not None or like is not None:
        if dtype is not None:
            _np_dtype(dtype)
        order = _array_order(order)
        _check_device(device)
        _check_like(like)
    if order is None:
        return _np.asarray(a, dtype, copy)
    return _np.asarray(a, dtype, copy, _array_order(order))


def asanyarray(a, dtype=None, order=None, *, device=None, copy=None, like=None):
    if isinstance(a, _matrix_type):
        return _load_matrix().kept(a, asarray(a._a, dtype, order, device=device, copy=copy, like=like))
    return asarray(a, dtype, order, device=device, copy=copy, like=like)


def _unmatrix(x):
    # (a matrix as its ndarray, inside a list or tuple of operands too)
    if isinstance(x, _matrix_type):
        return x._a
    return type(x)([_unmatrix(v) for v in x]) if type(x) in (list, tuple) and _np._holds_matrix(x, True) else x


def _matrices_in(x, dt, ndmax=64):
    # (a list for an object array: the elements of its matrices, as of any arrays, where their shapes agree; where they
    # don't, or ndmax ends the shape before them, the matrices themselves. For an array of strings: of their elements)
    if _matrix_type and dt is not None and type(x) in (list, tuple) and _np._holds_matrix(x, True) and (kind := _dtype_of(dt).kind) in "OU":
        if kind == "U":
            return _unmatrix(x)
        if ndmax < 64:
            return x
        u = _unmatrix(x)
        if _np.array(u, dt, True, 0, "K").ndim > _np.array(x, dt, True, 0, "K").ndim:
            return u
    return x


# (numpy.matrix is numpy._matrix's, loaded by its first use. Until then nothing is a matrix: isinstance(x, ()) is False)
_matrix_type = ()


def _load_matrix():
    import numpy._matrix
    return numpy._matrix


def _as_matrix(r):
    return _load_matrix()._as_matrix(r)


def _keeps_matrix(f, wrap=lambda r, args, kw: _as_matrix(r), first=False, nested=False):
    # f, returning matrices where an operand is one (first: where its first is), as NumPy's functions that keep the
    # subclass.  nested: f takes a list of arrays ("rows": or a matrix, the list of its rows); to any other function a
    # list of matrices is the data of one array.
    name = f.__code__.co_varnames[0]

    def g(*args, **kw):
        return _load_matrix().call(f, name, wrap, first, nested, args, kw)
    g.__name__, g.__qualname__, g.__doc__, g.__module__, g.__wrapped__ = f.__name__, f.__qualname__, f.__doc__, f.__module__, f
    # (without a matrix the runtime calls f itself; NumPy has no frame for g: a warning's stacklevel doesn't count it)
    return _np._matrix_or(_stands_for_c(g, None), f, nested is not False)


def _no_matrix(what):
    raise NotImplementedError("numpy.%s of a numpy.matrix is not supported yet: use np.asarray(m)" % what)


def _argument(args, kw, position, name, default=None):
    return kw.get(name, args[position] if len(args) > position else default)


def _along(position, default):
    return lambda r, args, kw: _load_matrix().along(r, args, kw, position, default)


def _each(r, args, kw):
    return _load_matrix().each(r, args, kw)


def asmatrix(data, dtype=None):
    if isinstance(data, _matrix_type) and (dtype is None or data.dtype == dtype):
        return data
    return _load_matrix().matrix(data, dtype, copy=False)


def shares_memory(a, b, /, max_work=None):
    """Whether two numeric arrays share bytes of storage."""
    if max_work is not None:
        raise NotImplementedError("shares_memory(max_work=) is not supported")
    return _np.shares_memory(asarray(a), asarray(b))


def _asfarray(a, dtype="float64"):
    # (NumPy 1.26's: float64 unless dtype is an inexact type; an explicit
    # dtype=None keeps the input's type, CORR-B12-1)
    if dtype is None:
        return asarray(a)
    d = _np_dtype(dtype)
    if d.kind not in "fc":
        d = _np_dtype("float64")
    return asarray(a, dtype=d)


_np_dtype = dtype


# asarray(x, float64) of data a function computes with in floats, a string
# array refused there, as NumPy has no loop for its strings (it converts them
# only when asked: astype, or array with a dtype); the runtime's, one call
_floats = _np.floats
asfarray = _removed_alias(_asfarray, "asfarray", "np.asarray(a, dtype=float)")


def _contiguous(a, forward):
    # (each axis's stride is the item size times the sizes of the axes after
    # it, C order, or before it, Fortran order; axes of size 1 don't matter)
    # (an array with no elements is both C and F contiguous, whatever its
    # strides, as NumPy's flags)
    if a.size == 0:
        return True
    step = a.itemsize
    axes = list(zip(a.shape, a.strides))
    for n, st in (axes if forward else reversed(axes)):
        if n != 1 and st != step:
            return False
        step *= n
    return True


def ascontiguousarray(a, dtype=None, *, like=None):
    """The array in C order: itself if it is already, else a copy (never a
    strided view, which reshape would then copy, losing writes)."""
    a = asarray(a, dtype, like=like)
    if a.ndim == 0:
        a = a.reshape(1)
    return a if _contiguous(a, False) else a.copy()


def asfortranarray(a, dtype=None, *, like=None):
    """The array in Fortran order: itself if it is already, else a copy."""
    # (data that is no array yet is made in the order, which gives an axis of length 1 its stride there)
    a = asarray(a, dtype, None if isinstance(a, (ndarray, _matrix_type)) else "F", like=like)
    if a.ndim == 0:
        a = a.reshape(1)
    if _contiguous(a, True):
        return a
    # (a Fortran-ordered array of its own, as NumPy's: the copy's transpose
    # becomes the owner of the copy's data)
    return _np._own(a.T.copy().T, True)


def copy(a, order="K", subok=False):
    return _np.copy(a, _array_order(order))


def _shape(shape):
    return shape if isinstance(shape, (tuple, list)) else (shape,)


def _fortran(order, device=None, like=None):
    o = _array_order(order, "C")
    # Parse the order first, but restrict it to C/F only after dispatch.
    _check_device(device)
    _check_like(like)
    if o in ("A", "K"):
        raise ValueError("only 'C' or 'F' order is permitted")
    return o == "F"


def _creation_dtype(dt):
    if dt is None or type(dt) is type or type(dt) is str:
        d = _QUICK_DTYPES.get(dt)
        if d is not None:
            return d
    elif isinstance(dt, _dtype_of) and dt.kind in "biufc":
        return dt
    # Array creation accepts a DType class as its default descriptor, even
    # though np.dtype(the_class) gives object. StrDType needs a width.
    if isinstance(dt, type) and issubclass(dt, _dtype_of):
        if dt is _dtype_of:
            raise TypeError("Cannot convert np.dtype into a dtype.")
        return dt(1) if dt is type(_dtype_of("U")) else dt()
    if isinstance(dt, ndarray):
        raise TypeError("Cannot construct a dtype from an array")
    if isinstance(dt, str):
        dt = str.__str__(dt)
    elif isinstance(dt, bytes):
        try:
            dt = bytes.decode(dt, "ascii")
        except UnicodeDecodeError:
            raise TypeError("data type not understood") from None
    elif isinstance(dt, tuple) and len(dt) != 2:
        raise TypeError("Tuple must have size 2, but has size %d" % len(dt))
    return _np.empty((0,), dt).dtype


def _check_like(like):
    if like is None:
        return
    from _pyjs_types import lookup
    own, f = lookup(type(like), "__array_function__")
    if own:
        if f is None:
            f()  # (NumPy calls it: its TypeError)
        raise NotImplementedError("__array_function__ (NEP 18) is not supported yet")
    if not isinstance(like, (ndarray, _matrix_type)):
        raise TypeError("The `like` argument must be an array-like that implements the `__array_function__` protocol.")


def _check_device(device):
    if device is not None and not (isinstance(device, str) and str.__str__(device) == "cpu"):
        raise ValueError(f'Device not understood. Only "cpu" is allowed, but received: {device}')


def _as_fortran(a, dims):
    """The C array a, every element alike, as the F array of its shape: the
    same buffer seen through reversed dims and transposed, so no copy, and
    owning its data, as NumPy's new F array does. An array with no elements
    is the fresh one itself: its strides are all 0 in either order, as
    NumPy's np.empty((2, 0, 3), order='F')."""
    if 0 in dims:
        return a
    return _np._own(a.reshape(dims[::-1]).T, True)


def _ordered(make, shape, dtype, order, device, like=None):
    """make(dims, dtype) in the given order, with NumPy's checks in its
    order: the shape read (each dimension once), then the dtype, then the
    order, and only then the array made (a negative or too large shape)."""
    dims = _np.shape_dims(shape)
    dtype = _creation_dtype(dtype)
    f = _fortran(order, device, like)
    a = make(dims, dtype)
    return _as_fortran(a, dims) if f else a


def zeros(shape, dtype=float, order="C", *, device=None, like=None):
    return _ordered(_np.zeros, shape, dtype, order, device, like)


def ones(shape, dtype=None, order="C", *, device=None, like=None):
    _check_like(like)
    return _ordered(_np.ones, shape, dtype, order, device)


def empty(shape, dtype=float, order="C", *, device=None, like=None):
    return _ordered(_np.empty, shape, dtype, order, device, like)


def _fill_shape(v, dims):
    # Assignment drops only surplus leading unit axes, before broadcasting.
    src = v.shape
    while len(src) > len(dims) and src[0] == 1:
        src = src[1:]
    lead = len(dims) - len(src)
    # (plain loops: a generator expression costs more than the fill of a small array)
    for n in dims:
        if n < 0:
            raise ValueError("negative dimensions are not allowed")
    fits, i = lead >= 0, lead
    if fits:
        for m in src:
            if m != 1 and m != dims[i]:
                fits = False
                break
            i += 1
    if not fits:
        raise ValueError(f"could not broadcast input array from shape {_shape_text(src)} into shape {_shape_text(dims)}")
    return (1,) * lead + src


_SEQ = "setting an array element with a sequence."


def _seq_items(items, dtype):
    # (an object fill's items, those that are sequences each cast as one item as NumPy's astype from object casts
    # them: a 0-d array its scalar; into bool a list or tuple its truth, an array of one item that item's (more:
    # NumPy's sequence ValueError); into an integer dtype a list or tuple int()'s TypeError, an array the sequence
    # ValueError; into a float dtype the sequence ValueError; into a complex one float()'s TypeError, an array's
    # 0-d TypeError.  An item before the first failing one is cast first, so its own error comes first)
    out = []
    for i, x in enumerate(items):
        if isinstance(x, ndarray) and x.ndim == 0:
            out.append(x[()])
            continue
        if not isinstance(x, (list, tuple, ndarray)):
            out.append(x)
            continue
        k = dtype.kind
        if k == "b" and not isinstance(x, ndarray):
            out.append(_builtins.bool(x))
            continue
        if k == "b" and x.size == 1:
            out.append(_builtins.bool(x.ravel()[0]))
            continue
        if out:
            array(out, dtype=object).astype(dtype)
        if k in "iu" and not isinstance(x, ndarray):
            raise TypeError("int() argument must be a string, a bytes-like object or a real number, not '%s'"
                            % type(x).__name__)
        if k == "c":
            if isinstance(x, ndarray):
                raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
            raise TypeError("must be real number, not %s" % type(x).__name__)
        raise ValueError(_SEQ)
    return out


def full(shape, fill_value, dtype=None, order="C", *, device=None, like=None):
    if like is not None:
        _check_like(like)
    given = dtype is not None
    if not given:
        # (NumPy reads the fill value first, and once, when it gives the
        # dtype, the array's own: its width, its object items as they are,
        # a list among them one item; a 0-d fill other than object's as its
        # scalar)
        fill_value = asarray(fill_value)
        dtype = fill_value.dtype
        if fill_value.ndim == 0 and dtype.kind != "O":
            fill_value = fill_value[()]
    dims = _np.shape_dims(shape)
    dtype = _creation_dtype(dtype)
    f = _fortran(order, device)
    plain = type(fill_value) is _builtins.float or type(fill_value) is int and -2 ** 53 < fill_value < 2 ** 53
    if plain:
        given = False  # (nothing below reads such a value otherwise)
    elif given:
        # (a NumPy scalar into object as its Python value; a sequence other than a list or tuple, and an object with
        # __array__, as its array; an int past int64 has no truth in a C long)
        t = type(fill_value)
        if t is int:
            if not -2 ** 63 <= fill_value < 2 ** 63:
                if dtype.kind == "b":
                    raise OverflowError("Python int too large to convert to C long")
                if dtype.kind in "fc":
                    float(fill_value)  # (past a double's range int's OverflowError)
        elif isinstance(fill_value, generic):
            if dtype.kind == "O":
                fill_value = fill_value.item()
        elif t is not float and t is not _builtins.bool and t is not complex and isinstance(fill_value, (int, float, complex)):
            # (an instance of a subclass: its own array, cast; an int an int64 holds and no double does: its number)
            try:
                v = asarray(fill_value)
            except NotImplementedError:
                v, fill_value = None, int.__index__(fill_value)
                if dtype.kind in "iu":
                    # (cast from int64: its low bits)
                    fill_value &= (1 << 8 * dtype.itemsize) - 1
                    if dtype.kind == "i" and fill_value >> 8 * dtype.itemsize - 1:
                        fill_value -= 1 << 8 * dtype.itemsize
                elif dtype.kind in "fcb":
                    v = _np.array(fill_value, dtype)
            if v is None:
                pass
            elif v.dtype.kind != "O":
                fill_value = v.item() if dtype.kind == "O" else v
            elif dtype.kind in "biufc":
                # (an int past int64: checked against the dtype; an empty array reads no value)
                fill_value = 0 if 0 in dims else v.astype(dtype)
        elif t is not float and fill_value is not None \
                and not isinstance(fill_value, (str, bytes, int, float, complex, list, tuple, ndarray)):
            # (NumPy makes the array first)
            from numpy._creation import check_shape
            check_shape(dims, dtype)
            if t is not type and not isinstance(fill_value, dict) \
                    and (hasattr(t, "__getitem__") and hasattr(t, "__len__") or hasattr(fill_value, "__array__")):
                try:
                    v = asarray(fill_value)
                except NotImplementedError:
                    # (a pandas column or table whose array Sagebrush's pandas refuses: from its values where that array
                    # is certain; else into a number or a bool as the runtime reads it, and refused into others)
                    from numpy._creation import pandas_values
                    v = None
                    if dtype.kind == "O" and not hasattr(fill_value, "__array__"):
                        # (integers past 2**53, such as a range's: an object array's are Python's)
                        v = asarray(fill_value, dtype=object)
                        if not _builtins.all([type(x) is int for x in v.ravel().tolist()]):
                            v = None
                    if v is None:
                        v = pandas_values(fill_value, 0 in dims)
                    if v is None:
                        if dtype.kind not in "biufc":
                            raise
                        v = fill_value
                if v is not fill_value and v.ndim == 0 and v.dtype.kind == "O" and dtype.kind in "biufc":
                    v = v.astype(dtype) if hasattr(fill_value, "__array__") else _np.array(fill_value, dtype)
                fill_value = v
            elif dtype.kind in "biufc":
                # (an empty array reads no value)
                fill_value = 0 if 0 in dims else _np.array(fill_value, dtype)
    if given and dtype.kind == "U" and _np.is_rational(fill_value):
        # (a Sage Rational: the text NumPy's array of it holds, '0.5'; an array with no elements reads no value)
        fill_value = "" if 0 in dims else _np.array(fill_value, dtype).item()
    if given and not isinstance(fill_value, (str, bytes, int, float, complex, list, tuple, ndarray, generic)) \
            and (isinstance(fill_value, dict) or not hasattr(type(fill_value), "__getitem__")) \
            and not hasattr(fill_value, "__array__") and dtype.kind in ("U", "S"):
        # (an object fill, such as None, a Fraction or a dict, into a string
        # dtype: its str, as NumPy's object-to-string cast; a sequence such as
        # a range is its items, as NumPy discovers it)
        fill_value = str(fill_value)
    if given and dtype.kind in "biufc" and _builtins.any([n <= 0 for n in dims]) and (fill_value is None or isinstance(fill_value, (str, bytes))):
        fill_value = 0  # (an empty array reads no value, nor does one refused for its shape)
    # (an object array given as the fill: cast as NumPy's copyto casts it,
    # its astype from object, each item checked: np.full(1, np.array([2**63],
    # dtype=object), dtype=np.int64) is NumPy's OverflowError, nan its
    # ValueError, 1+2j its TypeError, never the wrap a plain list's integer
    # array is cast with; 300 into uint8 out of bounds, None into float nan)
    if given and not isinstance(fill_value, (str, bytes, int, float, complex, list, tuple, ndarray, generic)):
        # (another sequence, or a buffer, is read as its own array first, as a list is)
        items = _np.seq_items(fill_value)
        if items is not None:
            fill_value = items
    explicit = given and isinstance(fill_value, ndarray)
    if given and isinstance(fill_value, (list, tuple)):
        # (a list fill with the dtype given: read as its own array first, as
        # NumPy's copyto does, then cast; one holding an item NumPy discovers
        # as an object, such as a Fraction or None, is an object array, its
        # items then converted one by one: [2**63, Fraction(3, 2)] into int64
        # is NumPy's OverflowError, not a float64 array cast; into object a
        # Decimal stays itself, into a string dtype a Fraction is its str.
        # Ragged data is NumPy's inhomogeneous-shape error. A list of plain
        # numbers is read by the runtime once, at no Python cost per item)
        if _builtins.any([n < 0 or n > 2 ** 24 for n in dims]):
            from numpy._creation import check_shape
            check_shape(dims, dtype)
        fill_value = _np.read_data(fill_value)
        held = _np.holds_object_item(fill_value)
        fill_value = _np.objects_discovered(fill_value) if held else asarray(fill_value)
    else:
        held = False
    v = fill_value
    many = isinstance(v, ndarray) and v.ndim > 0
    if many:
        p = _fill_shape(v, dims)

    def filled(dims, v):
        # (an object array the fill was, as astype casts it; one discovered
        # from a list cast to another dtype as its list, item by item;
        # an object one into object as itself, its items never read again;
        # a list fill's object items into a string dtype each as its str, as
        # NumPy's cast from object)
        if many and 0 in tuple(dims):
            # (an empty destination reads no item: the fill's shape alone)
            v = _np.zeros(v.shape, dtype)
        elif many and v.dtype.kind == "O" and dtype.kind != "O":
            # (each element the array stores converts its item)
            v = broadcast_to(v.reshape(v.shape[v.ndim - len(dims):]) if v.ndim > len(dims) else v, dims)
            # (an object array cast item by item as astype from object casts it, into a numeric or bool dtype with
            # something to fill (an empty destination casts nothing, as NumPy's); into a string dtype as before:
            # bytes decoded, not str() of them)
            if explicit and dtype.kind == "U" and _builtins.any(
                    isinstance(x, (list, tuple, ndarray)) for x in v.ravel().tolist()):
                raise ValueError("setting an array element with a sequence")
            if explicit and dtype.kind == "U" and _builtins.any(isinstance(x, bytes) for x in v.ravel().tolist()):
                # (bytes items into a str dtype decoded as ASCII, as NumPy's cast from object: b'AA' is 'AA', never
                # str()'s "b'AA'")
                v = array([x.decode("ascii") if isinstance(x, bytes) else x for x in v.ravel().tolist()],
                          dtype=object).reshape(v.shape)
            # (an item that is itself a sequence is one item, cast as NumPy's astype from object casts it: into bool
            # its truth (bool([0, 1]) is True), never unpacked; _seq_items)
            if explicit and dtype.kind in "biufc" and 0 not in tuple(dims):
                items = v.ravel().tolist()
                if _builtins.any(isinstance(x, (list, tuple, ndarray)) for x in items):
                    v = array(_seq_items(items, dtype), dtype=object).reshape(v.shape)
            cast = (explicit and dtype.kind not in ("U", "S") and 0 not in tuple(dims)
                    and not _builtins.any(isinstance(x, (list, tuple, ndarray)) for x in v.ravel().tolist()))
            if cast or (held and dtype.kind in ("U", "S")):
                v = v.astype(dtype)
            else:
                v = v.tolist() if dtype.kind in ("U", "S") else _np.array(v.tolist(), dtype)
        return _np.full(dims, v, dtype)

    if not f or 0 in dims:
        # (an array with no elements is the fresh one, all-zero strides, in
        # either order, as NumPy's)
        return filled(dims, v)
    if not many and (isscalar(v) or v is None or isinstance(v, ndarray)):
        # (one value everywhere: the C buffer seen in F order, as zeros')
        return _as_fortran(filled(dims, v), dims)
    if many:
        # Fill the reversed buffer with the padded fill axes reversed too.
        return _np._own(filled(dims[::-1], v.reshape(p).T).T, True)
    # (anything else, an error or NumPy's other broadcasting: as the C array
    # does, and its copy)
    return _np._own(filled(dims, v).T.copy().T, True)


def _new_like(make, a, dtype, order, subok, shape, device, *args):
    if shape is None and device is None and type(order) is str and order == "K" and subok is True and type(a) is ndarray and a.ndim == 1 \
            and a.dtype.kind in "biufc" and (not args or type(args[0]) is float or type(args[0]) is int):
        return make(a.shape, *args, dtype=a.dtype if dtype is None else dtype)
    a = asarray(a)
    if args and isinstance(args[0], _np.flatiter):
        args = (asarray(args[0]),)
    dt = a.dtype if dtype is None else _creation_dtype(dtype)
    order = _array_order(order)
    _c_int(subok)
    dims = a.shape if shape is None else _np.shape_dims(shape)
    _check_device(device)
    if order == "K" and len(dims) != a.ndim:
        order = "C"
    if order == "A" or (order == "K" and (a.flags.c_contiguous or a.flags.f_contiguous)):
        order = "F" if a.flags.f_contiguous and not a.flags.c_contiguous else "C"
    if order != "K" or 0 in dims:
        return make(dims, *args, dtype=dt, order="C" if order == "K" else order)

    # Noncontiguous prototype, same rank: allocate once in decreasing absolute
    # stride order, then put the axes back. A full_like fill follows the same
    # permutation, with missing leading axes padded for broadcasting.
    axes = sorted(range(a.ndim), key=lambda i: _builtins.abs(a.strides[i]), reverse=True)
    if args and not isscalar(args[0]) and args[0] is not None:
        v = asarray(args[0])
        args = (v.reshape(_fill_shape(v, dims)).transpose(axes),)
    out = make(tuple(dims[i] for i in axes), *args, dtype=dt)
    return _np._own(out.transpose(tuple(axes.index(i) for i in range(a.ndim))), True)


def zeros_like(a, dtype=None, order="K", subok=True, shape=None, *, device=None):
    return _new_like(zeros, a, dtype, order, subok, shape, device)


def ones_like(a, dtype=None, order="K", subok=True, shape=None, *, device=None):
    return _new_like(ones, a, dtype, order, subok, shape, device)


def empty_like(prototype, dtype=None, order="K", subok=True, shape=None, *, device=None):
    return _new_like(empty, prototype, dtype, order, subok, shape, device)


def full_like(a, fill_value, dtype=None, order="K", subok=True, shape=None, *, device=None):
    return _new_like(full, a, dtype, order, subok, shape, device, fill_value)


def _arange_object(x):
    # (an operand NumPy discovers as an object, such as a Fraction or a Decimal: not a Python number, string or
    # sequence, an array or a NumPy scalar; Sage's own numbers keep the numeric arange, as Sagebrush converts them)
    if x is None or isinstance(x, (int, float, complex, str, bytes, list, tuple, ndarray, generic)):
        return False
    m = type(x).__module__ or ""
    return not (m.startswith("sage") or m.startswith("_sage"))


def _scalar_arg(x):
    """An argument read as one number: a 0-d array as its element, anything else as it is"""
    return x[()] if isinstance(x, ndarray) and x.ndim == 0 else x


class _NoValueType:
    # (NumPy's np._NoValue: the default that tells an omitted argument from an explicit None)
    def __repr__(self):
        return "<no value>"


_NoValue = _NoValueType()


_OBJECT = _QUICK_DTYPES[object]
_OBJECTS = frozenset([object, "O", "object", object_, _dtype_of(object)])


def arange(start=_NoValue, stop=_NoValue, step=None, dtype=None, *, device=None, like=None):
    # (the usual operands first: floats, and ints a double holds, into a real dtype)
    if device is None and like is None:
        a, b, c, d = start, stop, step, dtype
        t = type(a)
        if t is int64:
            a = _builtins.int(a)
            t = _builtins.int
        if t is _builtins.int and -2 ** 52 < a < 2 ** 52 or t is _builtins.float or t is float64:
            if d is not None:
                t = type(d)
                quick = _QUICK_DTYPES.get(d) if t is type or t is str else None
                if quick is not None:
                    d = quick
                elif t is not str and t is not type and not isinstance(d, _dtype_of):
                    d = None
                if d is _OBJECT or quick is None and (d is None or d in _OBJECTS or type(d) is type and issubclass(d, _dtype_of)):
                    b = None  # (not here)
            if b is _NoValue:
                if c is None:
                    return _np.arange(a, None, None, d)
            else:
                t = type(b)
                if t is int64:
                    b = _builtins.int(b)
                    t = _builtins.int
                if t is _builtins.int and -2 ** 52 < b < 2 ** 52 or t is _builtins.float or t is float64:
                    if c is None:
                        return _np.arange(a, b, None, d)
                    t = type(c)
                    if c and (t is _builtins.float or t is float64 or t is _builtins.int and -2 ** 52 < c < 2 ** 52):
                        return _np.arange(a, b, c, d)
    if stop is _NoValue:
        if start is _NoValue:
            raise TypeError("arange() requires stop to be specified.")
        stop = None
    elif start is _NoValue:
        start, stop = stop, None
    from numpy._creation import arange
    return arange(start, stop, step, dtype, device, like)


def _linspace_wide(start, stop, dt):
    # With only Python numbers a wide int is an object array that subtract
    # refuses. A NumPy scalar or array supplies a dtype for its weak partner.
    if isinstance(start, (ndarray, generic)) or isinstance(stop, (ndarray, generic)):
        return
    for i, x in enumerate((stop, start)):
        if isinstance(x, int) and not -2 ** 63 <= x < 2 ** 64:
            raise _UFuncTypeError("Cannot cast ufunc 'subtract' input %d from dtype('O') to dtype('%s') with casting rule 'same_kind'" % (i, dt))


def _linspace_step(start, stop, div, step):
    # (NumPy's step, delta / div in the endpoints' result type: a float32 one's np.float32; the runtime's float64 one
    # otherwise)
    weak = lambda x: x if isinstance(x, (int, float, complex)) and not isinstance(x, generic) else asarray(x)
    dt = result_type(weak(start), weak(stop), 1.0)
    if dt == float64 and step is not None:
        return step
    d = subtract(asarray(stop), asarray(start), dtype=dt) / div
    return d[()] if isinstance(d, ndarray) and d.ndim == 0 else d


def _linspace_kind(x):
    # (an endpoint as result_type sees it: a NumPy scalar or array itself; a Python number as a plain one of its type,
    # weak; an instance of a subclass of one as an array of its type, so its attributes, a dtype property, are not read;
    # anything else None, object)
    if isinstance(x, (generic, ndarray)):
        return x
    for t, v in ((_builtins.bool, False), (_builtins.int, 0), (_builtins.float, 0.0), (_builtins.complex, 0j)):
        if isinstance(x, t):
            return v if type(x) is t else asarray(v)
    return None


def _inexact_linspace(start, stop, num, endpoint, dt):
    """Spacing and np.r_ in the endpoints' own inexact dtype.
    NumPy 2.5.1, numpy/_core/function_base.py (BSD-3-Clause)."""
    s, e = asarray(start, dtype=dt), asarray(stop, dtype=dt)
    delta = e - s
    y = arange(num, dtype=dt).reshape((num,) + (1,) * delta.ndim)
    div = num - 1 if endpoint else num
    if div > 0:
        step = delta / div
        if step.ndim == 0:
            step = step[()]
        # Divide before multiplying if a step underflows.
        y = (y / div) * delta if any(step == 0) else y * step
    else:
        step = nan
        y = y * delta
    y = y + s
    if endpoint and num > 1:
        y[-1] = e
    return y, step, div


def linspace(start, stop, num=50, endpoint=True, retstep=False, dtype=None, axis=0, *, device=None):
    if device is not None:
        _check_device(device)
    # Validate num before converting either endpoint.
    try:
        n = _operator.index(num)
    except TypeError:
        # The runtime spells a refused NumPy scalar's type with its module.
        if isinstance(num, generic):
            return _np.linspace(start, stop, num, endpoint, dtype)
        raise
    if n < 0:
        raise ValueError("Number of samples, %d, must be non-negative." % n)
    # Convert array-like endpoints once, before reading their rank or
    # inferring the computation dtype. Python numbers stay weak scalars.
    if isinstance(start, (list, tuple, range)) or (_linspace_kind(start) is None and (hasattr(start, "__array__") or _arange_object(start))):
        start = asarray(start)
    if isinstance(stop, (list, tuple, range)) or (_linspace_kind(stop) is None and (hasattr(stop, "__array__") or _arange_object(stop))):
        stop = asarray(stop)
    if _np.object_int(start, True) or _np.object_int(stop, True):
        # (in a session of Sage's, objects: exact, also the one that int64 holds)
        start, stop = [array(x, dtype=object) if type(x) is int else asarray(x) for x in (start, stop)]
    s, t = _linspace_kind(start), _linspace_kind(stop)
    if type(start) is str or type(stop) is str:
        result_type(asarray(start), asarray(stop), 0.0)  # (no common type: its DTypePromotionError)
    computed = result_type(s, t, 0.0) if s is not None and t is not None else _dtype_of(object)
    # Invalid dtype specifications fail now. For a valid dtype that we
    # cannot cast to, defer the refusal until after subtract and moveaxis.
    unsupported = None
    if dtype is not None:
        try:
            dtype = _dtype_of(_array_dtype(dtype))
        except NotImplementedError as exc:
            unsupported = exc
    if computed.kind == "O" and (start is None or stop is None or _builtins.any(
            isinstance(x, ndarray) and x.dtype.kind == "O" for x in (start, stop))):
        if unsupported is not None:
            raise unsupported
        from numpy._creation import linspace
        a, step = linspace(start, stop, n, endpoint, dtype, axis)
        return (a, step) if retstep else a
    _linspace_wide(start, stop, computed)
    # Array subtraction (including its broadcasting errors) precedes the
    # axis move. The scalar runtime casts directly, so check its axis first.
    arrays = _builtins.any(isinstance(x, ndarray) and x.ndim for x in (start, stop))
    array_math = computed.kind in "fc" and (computed != float64 or arrays)
    if array_math:
        a, step, div = _inexact_linspace(start, stop, n, endpoint, computed)
    else:
        if axis != 0:
            _normalize_axis_tuple(axis, 1, "destination")
        if unsupported is not None:
            raise unsupported
        a, step, div = _np.linspace(start, stop, n, endpoint, dtype, True)
    # Both paths return the divisor so deciding ownership never reads endpoint again.
    view = (div > 0 or axis != 0) and (dtype is None or dtype == computed)
    # (an axis other than 0 moves the samples' axis there, through moveaxis and its AxisError; a move that leaves the
    # layout as it was, the samples' own axis by another name, keeps an array that is not a view its own)
    if axis != 0:
        moved = moveaxis(a, 0, axis)
        if view or moved.shape != a.shape or moved.strides != a.strides:
            a = moved
    elif view and a.ndim == 1:
        # Array endpoints multiply out of place and already own the result.
        a = a.view()
    if unsupported is not None:
        raise unsupported
    if array_math and dtype is not None and computed != dtype:
        if dtype.kind in "iu":
            if computed.kind == "c":
                raise TypeError("ufunc 'floor' not supported for the input types, and the inputs could not be safely "
                                "coerced to any supported types according to the casting rule ''safe''")
            a = floor(a)
        a = a.astype(dtype)
    if retstep:
        if not array_math:
            step = nan if div <= 0 else _linspace_step(start, stop, div, step)
        return a, step
    return a


def logspace(start, stop, num=50, endpoint=True, base=10.0, dtype=None, axis=0):
    # NumPy 2.5.1, numpy/_core/function_base.py (BSD-3-Clause).
    # An array base participates in broadcasting and has a singleton
    # dimension at the sample axis, even if its length equals num.
    if not isinstance(base, (_builtins.float, _builtins.int)) and ndim(base):
        base = asarray(base)
        start, stop = asarray(start), asarray(stop)
        rank = len(broadcast_shapes(start.shape, stop.shape, base.shape))
        base = expand_dims(array(base, copy=False, ndmin=rank), axis)
        y = linspace(start, stop, num, endpoint)
        y = y.reshape((y.shape[0],) + (1,) * (rank + 1 - y.ndim) + y.shape[1:])
        if axis != 0:
            y = moveaxis(y, 0, axis)
    else:
        y = linspace(start, stop, num, endpoint, axis=axis)
    b = asarray(base)
    if b.dtype.kind == "O" and type(base) is int and y.dtype.kind != "O":
        base = b = asarray(_builtins.float(base))  # (a Python int past int64 is weak beside the samples)
    if y.dtype.kind == "O" or b.dtype.kind == "O":
        from numpy._creation import power as object_power
        out = object_power(base, y)
    else:
        out = _np._logspace_power(base, y) if y.dtype.kind == "c" else power(base, y)
    return out if dtype is None else out.astype(_array_dtype(dtype), copy=False)


def _over_status(label):
    # (an overflow in an array operation, signalled as np.seterr's over mode says: the floating-point status NumPy's
    # loops raise)
    # (np.seterrcall is not supported, so "call" has no function and "log" no object, NumPy's NameErrors)
    mode = _err["over"]
    msg = "overflow encountered in " + label
    if mode == "raise":
        raise FloatingPointError(msg)
    if mode == "call":
        raise NameError("python callback specified for overflow (in  %s) but no function found." % label)
    if mode == "log":
        raise NameError("log specified for overflow (in %s) but no object with write method found." % label)
    if mode == "print":
        import sys
        print("Warning: " + msg, file=sys.stderr)
    elif mode != "ignore":
        import warnings
        warnings.warn(msg, RuntimeWarning, stacklevel=3)


def _spacing_overflow(x, result):
    # isinf works on the real components, including either part of a complex value.
    inf = (isinf(result.real) | isinf(result.imag)) if result.dtype.kind == "c" else isinf(result)
    return (inf & isfinite(x)).any()


def _cast_inexact(x, dt):
    # (x cast to the inexact dtype dt, a finite value that overflows to inf signalled as NumPy's cast signals it)
    r = _cast_quietly(x, dt)
    if x.dtype.kind in "iufc" and _spacing_overflow(x, r):
        _over_status("cast")
    return r


def geomspace(start, stop, num=50, endpoint=True, dtype=None, axis=0):
    # (as NumPy's: in the result type of start, stop, float(num) and dtype, start rotated to the positive reals by
    # its sign, the logs spaced in that type and raised to 10 in it, so a float32 sample can overflow to inf with
    # power's warning; the end points set to start and stop)
    start = asarray(start)
    stop = asarray(stop)
    if (start == 0).any() or (stop == 0).any():
        raise ValueError("Geometric sequence cannot include zero")
    if not isinstance(dtype, type):
        dtype = _array_dtype(dtype)
    dt = result_type(start, stop, float(num), zeros((), dtype))
    dtype = dt if dtype is None else _dtype_of(dtype)
    # (a complex type for real endpoints of one sign: the samples are real, computed in the real type of the same
    # precision and cast, so np.geomspace(1, 100, 3, dtype=complex) is [1+0j, 10+0j, 100+0j])
    if dt.kind == "c" and start.dtype.kind != "c" and stop.dtype.kind != "c" and (sign(start) == sign(stop)).all():
        real = geomspace(start, stop, num, endpoint, float32 if dt == complex64 else float64)
        result = real.astype(dt)
        if axis != 0:
            result = moveaxis(result, 0, axis)
        return result if dtype == dt else _cast_inexact(result, dtype)
    start = _cast_inexact(start, dt)
    stop = _cast_inexact(stop, dt)
    if dt.kind == "c":
        # The two real divisions of complex sign preserve signed zero.
        phase, magnitude = empty_like(start), absolute(start)
        phase.real[...] = start.real / magnitude
        phase.imag[...] = start.imag / magnitude
    else:
        phase = sign(start)
    start, stop = start / phase, stop / phase
    if dt.kind == "c":
        def log_endpoint(z):
            # Near 1, compute log of a real magnitude with the single
            # precision product (x - 1) * (x + 1) in log1p.
            if dt == _dtype_of(complex64) and z.ndim == 0 and z.imag == 0 and 1 < z.real < 2:
                x = z.real
                return complex64(log1p((x - 1) * (x + 1)) * 0.5) * _math.log10(_math.e)
            return log(z) * _math.log10(_math.e)
        lo, hi = log_endpoint(start), log_endpoint(stop)
    else:
        lo, hi = log10(start), log10(stop)
    num = _operator.index(num)
    if num < 0:
        raise ValueError(f"Number of samples, {num}, must be non-negative.")
    y = _inexact_linspace(lo, hi, num, endpoint, dt)[0]
    with errstate(all="ignore"):
        result = (_np._logspace_power(10.0, y) if dt.kind == "c" else power(10.0, y)).astype(dt)
    if _spacing_overflow(y, result):
        _over_status("power")
    if num > 0:
        result[0] = start
        if num > 1 and endpoint:
            result[-1] = stop
    result = _np._geomspace_rotate(result, phase) if dt.kind == "c" else result * phase
    if axis != 0:
        result = moveaxis(result, 0, axis)
    # (the final cast to a narrower inexact dtype signals its overflow, as np.geomspace(1, 1e40, 3, dtype=np.float32)
    # does: dt is float64 there)
    if dtype == dt:
        return result
    return _cast_inexact(result, dtype) if dtype.kind in "fc" else result.astype(dtype)


def eye(N, M=None, k=0, dtype=float, order="C", *, device=None, like=None):
    if order == "C" and device is None and like is None:
        if dtype is float:
            return _np.eye(N, M, k, dtype)
        t = type(dtype)
        d = _QUICK_DTYPES.get(dtype) if t is type or t is str else None
        if d is not None or not isinstance(dtype, (ndarray, bytes, tuple)):
            return _np.eye(N, M, k, d if d is not None else _array_dtype(dtype))
    from numpy._creation import eye
    return eye(N, M, k, dtype, order, device, like)


def identity(n, dtype=None, *, like=None):
    if like is None and dtype is None:
        return _np.eye(n, None, 0, _builtins.float)
    return eye(n, dtype=float if dtype is None else dtype, like=like)


def diag(v, k=0):
    k = _operator.index(k)
    v = asarray(v)
    if v.ndim != 1 and v.ndim != 2:
        raise ValueError("Input must be 1- or 2-d.")
    if v.ndim == 1:
        n = v.shape[0] + _builtins.abs(k)
        out = zeros((n, n), v.dtype)
        for i in range(v.shape[0]):
            out[i + _builtins.max(-k, 0), i + _builtins.max(k, 0)] = v[i]
        return out
    return diagonal(v, k)


def _c_int_arg(x):
    # (an integer argument read into a C int, as NumPy's argument parsing reads diagonal's offset and axes)
    x = _operator.index(x)
    if not -2 ** 63 <= x < 2 ** 63:
        raise OverflowError("Python int too large to convert to C long")
    if x >= 2 ** 31:
        raise OverflowError("signed integer is greater than maximum")
    if x < -2 ** 31:
        raise OverflowError("signed integer is less than minimum")
    return x


def diagonal(a, offset=0, axis1=0, axis2=1):
    # (as NumPy's: axis1 and axis2 normalized, each in its own AxisError's words, and refused when the same; those two
    # axes removed and the diagonal appended as the last axis)
    offset, axis1, axis2 = _c_int_arg(offset), _c_int_arg(axis1), _c_int_arg(axis2)
    a = asarray(a)
    if a.ndim < 2:
        raise ValueError("diag requires an array of at least two dimensions")
    axis1 = _normalize_axis_index(axis1, a.ndim, "axis1")
    axis2 = _normalize_axis_index(axis2, a.ndim, "axis2")
    if axis1 == axis2:
        raise ValueError("axis1 and axis2 cannot be the same")
    if (axis1, axis2) != (a.ndim - 2, a.ndim - 1):
        a = a.transpose([i for i in range(a.ndim) if i != axis1 and i != axis2] + [axis1, axis2])
    r0, c0 = _builtins.max(-offset, 0), _builtins.max(offset, 0)
    n = _builtins.max(_builtins.min(a.shape[-2] - r0, a.shape[-1] - c0), 0)
    # (a read-only view, as NumPy's: the diagonal's stride the sum of the two axes', the other axes' kept (B1429))
    d = _np.diagonal_view(a[..., r0:r0 + n, c0:c0 + n], a.ndim - 2, a.ndim - 1)
    d.flags.writeable = False
    return d


def _min_int(low, high):
    # (the smallest of int8, int16, int32 and int64 holding low and high, as NumPy's)
    for t, b in ((int8, 2 ** 7), (int16, 2 ** 15), (int32, 2 ** 31)):
        if high <= b - 1 and low >= -b:
            return t
    return int64


def tri(N, M=None, k=0, dtype=float, *, like=None):
    # (as NumPy 2.5's: N, M and k read by operator.index, a value that has none deprecated but kept, so a NumPy
    # integer is a Python int and M - k never wraps in its type (np.tri(1, np.int8(1), -127) has its one column);
    # each range in the smallest integer type holding it)
    if like is not None:
        _check_like(like)
    bad = None
    try:
        N = _operator.index(N)
    except TypeError:
        bad = bad or type(N)
    if M is None:
        M = N
    else:
        try:
            M = _operator.index(M)
        except TypeError:
            bad = bad or type(M)
    try:
        k = _operator.index(k)
    except TypeError:
        bad = bad or type(k)
    # (a k whose column range NumPy holds in int64 but past every row (k >= M) or column (k <= -N) gives the same
    # matrix as M or -N, held in Sagebrush's exact int64 range: np.tri(2, 3, 2**55) is all ones)
    if not bad and N >= 0 and M >= 0 and -2 ** 63 <= -k < 2 ** 63:
        k = _builtins.max(_builtins.min(k, M), -N)
    m = greater_equal.outer(arange(N, dtype=_min_int(0, N)), arange(-k, M - k, dtype=_min_int(-k, M - k))).astype(_array_dtype(dtype))
    if bad:
        import warnings
        warnings.warn("Cannot convert %s safely to an integer.This will raise an error in future versions "
                      "(Deprecated NumPy 2.5)" % bad.__name__, DeprecationWarning, stacklevel=2)
    return m


def tril(m, k=0):
    # (of 1-d data the triangle its length gives, as NumPy's)
    m = asarray(m)
    return where(tri(*m.shape[-2:], k=k, dtype=bool_), m, zeros(1, m.dtype))


def triu(m, k=0):
    m = asarray(m)
    return where(tri(*m.shape[-2:], k=k - 1, dtype=bool_), zeros(1, m.dtype), m)


def tril_indices(n, k=0, m=None):
    # (as NumPy's: the row and column indices of tri(n, m, k), in row-major order)
    return nonzero(tri(n, m, k, dtype=bool_))


def triu_indices(n, k=0, m=None):
    return nonzero(~tri(n, m, k - 1, dtype=bool_))


def tril_indices_from(arr, k=0):
    # (arr as given, as NumPy's: a list has no ndim)
    if arr.ndim != 2:
        raise ValueError("input array must be 2-d")
    return tril_indices(arr.shape[-2], k, arr.shape[-1])


def triu_indices_from(arr, k=0):
    if arr.ndim != 2:
        raise ValueError("input array must be 2-d")
    return triu_indices(arr.shape[-2], k, arr.shape[-1])


def fill_diagonal(a, val, wrap=False):
    if a.ndim < 2:
        raise ValueError("array must be at least 2-d")
    end = None
    if a.ndim == 2:
        step = a.shape[1] + 1
        if not wrap:
            end = a.shape[1] * a.shape[1]
    else:
        if _builtins.any([n != a.shape[0] for n in a.shape]):
            raise ValueError("All dimensions of input must be of equal length")
        step = 1 + _builtins.sum([a.shape[0] ** i for i in range(1, a.ndim)])
    a.flat[:end:step] = val


def diag_indices(n, ndim=2):
    # (as NumPy's: the same index array once per axis)
    idx = arange(n)
    return (idx,) * ndim


def diag_indices_from(arr):
    # (arr as given, as NumPy's: a list has no ndim)
    if not arr.ndim >= 2:
        raise ValueError("input array must be at least 2-d")
    if not _builtins.all(d == arr.shape[0] for d in arr.shape):
        raise ValueError("All dimensions of input must be of equal length")
    return diag_indices(arr.shape[0], arr.ndim)


def meshgrid(*xi, copy=True, sparse=False, indexing="xy"):
    # (as NumPy's, a tuple: each vector along its own axis, broadcast unless sparse, then copied unless copy is false)
    n = len(xi)
    if indexing not in ["xy", "ij"]:
        raise ValueError("Valid values for `indexing` are 'xy' and 'ij'.")
    axes = [1, 0, *range(2, n)] if indexing == "xy" and n > 1 else range(n)
    out = [asarray(x).reshape((1,) * i + (-1,) + (1,) * (n - 1 - i)) for x, i in zip(xi, axes)]
    if not sparse:
        out = broadcast_arrays(*out)
    return tuple([x.copy() for x in out] if copy else out)


def indices(dimensions, dtype=int, sparse=False):
    dimensions = tuple(dimensions)
    n = len(dimensions)
    out = () if sparse else empty((n,) + dimensions, dtype=dtype)
    for i, d in enumerate(dimensions):
        x = arange(d, dtype=dtype).reshape((1,) * i + (d,) + (1,) * (n - i - 1))
        if sparse:
            out += (x,)
        else:
            out[i] = x
    return out


def fromfunction(function, shape, *, dtype=float, **kwargs):
    # (like=, which NumPy's own signature names, never reaches the function)
    _check_like(kwargs.pop("like", None))
    return function(*indices(shape, dtype=dtype), **kwargs)


def _fromiter_item_error(d, v):
    """NumPy's error for an item of fromiter that is a sequence, where dtype d
    takes scalars only"""
    if d.kind in "iu":
        if isinstance(v, ndarray):
            return ValueError("setting an array element with a sequence.")
        return TypeError(f"int() argument must be a string, a bytes-like object or a real number, not '{type(v).__name__}'")
    if d.kind == "c":
        if isinstance(v, ndarray):
            return TypeError("only 0-dimensional arrays can be converted to Python scalars")
        return TypeError(f"must be real number, not {type(v).__name__}")
    if d.kind == "U":
        return ValueError("setting an array element with a sequence")
    return ValueError("setting an array element with a sequence.")


def _fromiter_item(d, v):
    """Item v of fromiter as an element of dtype d (neither object nor bool), converted as it is pulled, before the
    next is (a later change to v doesn't reach the result, and a bad item stops the pulling there, with its error):
    a value array(values, d) takes as it is, or NumPy's error for v. (The items _fromiter_fast lets through need
    nothing; anything else is converted alone)"""
    k = d.kind
    if isinstance(v, _matrix_type):
        v = v._a  # (an array as any)
    # (a sequence is no dimension: NumPy's error for it, not one for its contents)
    if isinstance(v, (list, tuple, range)) or (isinstance(v, ndarray) and v.ndim > 0):
        raise _fromiter_item_error(d, v)
    if isinstance(v, ndarray):
        v = v[()]
    if isinstance(v, (str, bytes)) and k in "iufc":
        # (a string into a number: Python's int, float or complex of it, and its error, as NumPy's; bytes decoded
        # for complex, and for float, its error still the bytes')
        if k == "c":
            v = _builtins.complex(v.decode() if isinstance(v, bytes) else v)
        elif k in "iu":
            v = _builtins.int(v)
        elif isinstance(v, bytes):
            try:
                v = _builtins.float(v.decode("latin-1"))
            except ValueError:
                raise ValueError(f"could not convert string to float: {v!r}") from None
        else:
            v = _builtins.float(v)
    elif k == "U" and not isinstance(v, generic):
        # (into a string type: Python's str of it, bytes decoded as ASCII, but a sequence's NumPy error (a mapping
        # is no sequence))
        t = type(v)
        if (not isinstance(v, (str, bytes, dict)) and _builtins.hasattr(t, "__len__")
                and _builtins.hasattr(t, "__getitem__")):
            raise _fromiter_item_error(d, v)
        return v.decode("ascii") if isinstance(v, bytes) else _builtins.str(v)
    a = array([v], dtype=d)
    if a.shape != (1,):
        raise _fromiter_item_error(d, v)
    return a[0]


_FROMITER_NO_ARG = object()
_FROMITER_ARGS = {"iter": 1, "dtype": 2, "count": 3, "like": 4}


def _fromiter_like(like, args, kw):
    """NumPy's like= of fromiter: NotImplemented to go on as without it (an ndarray or a matrix), else the
    result of like's __array_function__, given the arguments as the call had them, or NumPy's TypeError for a like
    without one (one that is None is called, its TypeError)"""
    f = getattr(type(like), "__array_function__", _FROMITER_NO_ARG)
    if f is _FROMITER_NO_ARG:
        if isinstance(like, (ndarray, _matrix_type)):
            return NotImplemented
        raise TypeError("The `like` argument must be an array-like that implements the `__array_function__` protocol.")
    r = f(like, fromiter, (type(like),), args, kw)
    if r is NotImplemented:
        raise TypeError("no implementation found for 'numpy.fromiter' on types that implement __array_function__: "
                        f"[{type(like)!r}]")
    return r


def fromiter(iter=_FROMITER_NO_ARG, dtype=_FROMITER_NO_ARG, count=_FROMITER_NO_ARG, *, like=None):
    """A new 1-D array of dtype from the items of an iterable, as NumPy's:
    count -1 (the default) takes every item; count n >= 0 takes exactly the
    first n (pulling no more from the iterator), a ValueError if it has fewer;
    any other negative count an empty array, nothing pulled. Each item is one
    element, converted as it is pulled (a sequence item is an error but for
    the object and bool types)."""
    # (iter and dtype are required: the defaults only give NumPy's words for a missing one; count's tells a count
    # given, passed on to like's __array_function__, from none)
    for pos, (name, v) in enumerate((("iter", iter), ("dtype", dtype))):
        if v is _FROMITER_NO_ARG:
            raise TypeError(f"fromiter() missing required argument '{name}' (pos {pos + 1})")
    # (NumPy's order: the dtype, count, like, the iterator, an unsized string type, the array's size, the items)
    d = _np_dtype(dtype if isinstance(dtype, type) else _array_dtype(dtype))
    n = -1 if count is _FROMITER_NO_ARG else count
    if isinstance(n, ndarray) and n.ndim != 0:
        raise TypeError("only integer scalar arrays can be converted to a scalar index")
    n = _operator.index(n)
    if not -(1 << 63) <= n < (1 << 63):
        raise OverflowError("Python int too large to convert to C ssize_t")
    if like is not None:
        r = _fromiter_like(*like)  # (_fromiter_call's)
        if r is not NotImplemented:
            return r
    # (the iterator made once, and only its __next__ used after)
    it = _builtins.iter(iter)
    if d.kind == "U" and d.itemsize == 0:
        raise ValueError("Must specify length when using variable-size data-type.")
    # (the array NumPy makes first: count elements, or for a negative count as many as the iterable's length hint,
    # its errors NumPy's)
    size = n if n >= 0 else _operator.length_hint(iter)
    if size >= (1 << 63):
        raise OverflowError("Python int too large to convert to C ssize_t")
    if size * d.itemsize > (1 << 63) - 1:
        raise ValueError("array is too big; `arr.size * arr.dtype.itemsize` is larger than the maximum possible size.")
    k = d.kind
    f1, f2, f3, lo, hi = _fromiter_fast(d)
    f4 = d.type
    values = []
    append = values.append
    pulled = 0
    while n == -1 or pulled < n:
        try:
            v = _builtins.next(it)
        except StopIteration:
            if n >= 0:
                raise ValueError(f"iterator too short: Expected {n} but iterator had only {pulled} items.") from None
            break
        pulled += 1
        t = type(v)
        if (t is int and lo <= v <= hi) or t is f1 or t is f2 or t is f3 or t is f4 or k == "O":
            # (as it is: a scalar of d's own type too; for the object type, lists or tuples of equal lengths too,
            # never a dimension)
            append(v)
        elif k == "b":
            # (its truth, as NumPy's bool, but for an array of other than one element)
            if isinstance(v, (ndarray, _matrix_type)) and v.size != 1:
                raise ValueError("setting an array element with a sequence.")
            append(_builtins.bool(v))
        else:
            append(_fromiter_item(d, v))
    if k == "O" and not _builtins.all(type(v) in _FROMITER_PLAIN for v in values):
        out = empty(len(values), dtype=d)
        for i, v in enumerate(values):
            out[i] = v
        return out
    if not values:
        # (NumPy's array of no items has the stride of its type)
        return _np._own(empty(1, dtype=d)[:0], True)
    return array(values, dtype=d)


def _fromiter_call(f):
    """np.fromiter: f, its arguments checked as NumPy's C function does, and like given to it as (like, args, kw): like's
    __array_function__ gets the arguments as the call has them, by position or by name"""
    def fromiter(*args, **kw):
        if not kw and len(args) < 4:
            return f(*args)
        if len(args) > 3:
            raise TypeError("fromiter() takes at most %d %sarguments (%d given)"
                            % ((3, "positional ", len(args)) if len(args) + len(kw) < 5 else (4, "", len(args) + len(kw))))
        for k in kw:
            if k not in _FROMITER_ARGS:
                raise TypeError("fromiter() got an unexpected keyword argument '%s'" % k)
            if _FROMITER_ARGS[k] <= len(args):
                raise TypeError("argument for fromiter() given by name ('%s') and position (%d)" % (k, _FROMITER_ARGS[k]))
        like = kw.pop("like", None)
        return f(*args, **kw) if like is None else f(*args, like=(like, args, dict(kw)), **kw)
    fromiter.__qualname__, fromiter.__doc__, fromiter.__wrapped__ = f.__qualname__, f.__doc__, f
    return _stands_for_c(fromiter, None)


fromiter = _fromiter_call(fromiter)


# (the types of items an object array takes from array(values, object) as they are, none of them a sequence)
_FROMITER_PLAIN = frozenset((int, float, complex, str, bytes, _builtins.bool, type(None)))


class _FROMITER_NO_TYPE:
    """(no item's type: a place of _fromiter_fast's three left empty)"""


def _fromiter_fast(d):
    """The items fromiter stores for dtype d as they are, array(values, d) converting them as NumPy would have
    each: three types of them, and the bounds of a Python int among them (within d's and +-2**53, the bounds of a
    Python int Sagebrush's int64 and float64 hold exactly)"""
    k = d.kind
    b, none = _builtins.bool, _FROMITER_NO_TYPE
    fast = {"i": (b, none, none), "u": (b, none, none), "f": (b, float, none), "c": (b, float, complex),
            "b": (b, none, none), "U": (str, none, none)}.get(k, (none, none, none))
    if k in "iu":
        info = iinfo(d)
        return fast + (_builtins.max(info.min, -2 ** 53), _builtins.min(info.max, 2 ** 53))
    if k in "fc":
        return fast + (-2 ** 53, 2 ** 53)
    return fast + (1, 0)


# ------------------------------------------------------------------ ufuncs

_CASTINGS = ("no", "equiv", "safe", "same_kind", "unsafe")
# (ufuncs whose only output type is bool, a float, or an int or bool)
_BOOL_OUT = frozenset(["equal", "not_equal", "less", "less_equal", "greater", "greater_equal", "logical_and",
                       "logical_or", "logical_xor", "isnan", "isinf", "isfinite", "signbit", "logical_not"])
_FLOAT_OUT = frozenset(["true_divide", "arctan2", "hypot", "copysign", "logaddexp", "logaddexp2", "sqrt", "cbrt", "exp", "exp2",
                        "expm1", "log", "log2", "log10", "log1p", "sin", "cos", "tan", "arcsin", "arccos", "arctan",
                        "sinh", "cosh", "tanh", "arcsinh", "arccosh", "arctanh", "deg2rad", "rad2deg", "rint", "fabs"])
_BITWISE = frozenset(["bitwise_and", "bitwise_or", "bitwise_xor", "invert", "left_shift", "right_shift", "gcd", "lcm"])


def _can_cast_rule(a, b, casting):
    """np.can_cast(a, b, casting) for dtypes a and b"""
    if casting == "unsafe" or a == b:
        return True
    if casting == "same_kind":
        # (a safe cast, or one to the same kind or a later one; an object one to object only, #14731)
        if "O" in (a.kind, b.kind):
            return b.kind == "O"
        return "buifcU".index(a.kind) <= "buifcU".index(b.kind)
    return casting in ("safe", "equiv") and can_cast(a, b, casting)


_CAST_BLOCK = 1 << 16  # (elements cast at a time by a ufunc's dtype=)


def _blocks(shape, size, prefix=()):
    """Index tuples splitting an array of shape into blocks of at most size
    elements (but one element), in C order"""
    if not shape:
        yield prefix
        return
    inner = 1
    for d in shape[1:]:
        inner *= d
    if inner <= size:
        step = _builtins.max(1, size // _builtins.max(inner, 1))
        for k in range(0, shape[0], step):
            yield prefix + (slice(k, k + step),)
    else:
        for k in range(shape[0]):
            yield from _blocks(shape[1:], size, prefix + (k,))


def _wraps_in(op, dt):
    # (a product in an int dtype narrower than int64 is computed step by
    # step, wrapping in it: prod's double accumulator loses its low bits)
    return op == "multiply" and dt.kind in "iu" and dt.itemsize < 8


class _UFuncTypeError(TypeError):
    """NumPy's UFuncTypeError (numpy._core._exceptions), a TypeError: a ufunc's output its casting rule refuses"""


_UFuncTypeError.__name__ = _UFuncTypeError.__qualname__ = "UFuncTypeError"
# (the runtime's in-place operators raise it too: a += 1.5 into an int array)
_np.set_ufunc_type_error(_UFuncTypeError)


def _out_cast(name, dt, out, casting):
    """A ufunc's out= refused, before computing, where its loop's dtype dt can't be cast to out's under the casting
    rule, in NumPy's words (UFuncTypeError: a float result into an int out is refused under the default same_kind)"""
    if out is None:
        return
    o = out[0] if isinstance(out, tuple) else out
    if name == "add" and dt.kind == "U" and isinstance(o, ndarray) and o.dtype.kind == "O":
        raise TypeError("cannot cast dtype object to <class 'numpy.dtypes.StrDType'>.")
    if isinstance(o, ndarray) and not _can_cast_rule(dt, o.dtype, casting):
        raise _UFuncTypeError("Cannot cast ufunc '%s' output from %r to %r with casting rule '%s'" % (name, dt, o.dtype, casting))


def _writeable(a):
    # Test the WRITEABLE bit internally without warning on a broadcast view's flags.
    return a.flags.num & 0x400


def _out_writeable(out):
    """A ufunc's out=, refused before any computing where it is read-only,
    in NumPy's words"""
    for o in (out if isinstance(out, tuple) else (out,)):
        if isinstance(o, _np.flatiter):
            raise TypeError("return arrays must be of ArrayType")  # (an array's .flat, NumPy's flatiter, B1429)
        if isinstance(o, ndarray) and not _writeable(o):
            raise ValueError("output array is read-only")


def _reduce_out_check(name, a, axis, keepdims, out, where=True):
    # (NumPy's refusals of a reduction's out, in its order: the number of dimensions; then out's dimensions against the
    # operand's they stand for, as its iterator broadcasts them, printing out's shape with "newaxis" at each reduced
    # axis (a leading one left out); an operand's dimension of 1 against a longer one of out's; with keepdims, a reduced
    # axis of out longer than 1; then a dimension of 1 in out where the operand has more, the last one named)
    nd = a.ndim
    if where is not True:
        _where_mask(None, where, None)  # (the mask's dtype first, B74)
    given = tuple(range(nd)) if axis is None else (axis if isinstance(axis, tuple) else (axis,))
    if nd == 0 and not isinstance(axis, tuple) and (axis is None or (isinstance(axis, (int, integer)) and axis in (0, -1))):
        # (a 0-d operand's axis of 0 or -1 is none: its result is 0-d, B74)
        if out.ndim != 0:
            raise ValueError("output parameter for reduction operation %s has the wrong number of dimensions: Found %d "
                             "but expected 0%s" % (name, out.ndim, " (must match the operand's when keepdims=True)" if keepdims else ""))
        if where is not True:
            _where_mask(a, where, None)  # (then the mask, before initial is converted)
        return
    if not _builtins.all(isinstance(x, (int, integer)) and -nd <= x < nd for x in given) \
            or len({x % nd for x in given}) != len(given):
        return  # (an axis NumPy refuses, a 0-d operand's 0 or -1 among them: the reduction itself takes or refuses it)
    axes = tuple(sorted(x % nd for x in given))
    want = nd if keepdims else nd - len(axes)
    if out.ndim != want:
        raise ValueError("output parameter for reduction operation %s has the wrong number of dimensions: Found %d but expected %d%s"
                         % (name, out.ndim, want, " (must match the operand's when keepdims=True)" if keepdims else ""))
    kept = list(range(nd)) if keepdims else [i for i in range(nd) if i not in axes]
    pairs = [(o, a.shape[k]) for o, k in zip(out.shape, kept)]
    deep = where is not True and asarray(where).ndim > nd  # (refused after out's shape)
    try:  # (a where= mask not broadcast to the operand too)
        bad = where is not True and not deep and broadcast_shapes(asarray(where).shape, a.shape) != a.shape
    except ValueError:
        bad = True
    if bad or _builtins.any(o != d and o != 1 and d != 1 for o, d in pairs):
        it = iter(out.shape)
        rem = [str(next(it)) if keepdims or i not in axes else "newaxis" for i in range(nd)]
        full = len(rem)
        while rem and rem[0] == "newaxis":
            rem.pop(0)
        # (a where= mask, an operand too, printed after the input (B74))
        raise ValueError("operands could not be broadcast together with remapped shapes [original->remapped]: %s->(%s%s) %s %s"
                         % (_shape_text(out.shape), ",".join(rem), "," if len(rem) == 1 == full else "", _shape_text(a.shape),
                            "" if where is True else _shape_text(asarray(where).shape) + " "))
    if deep:
        raise ValueError("input operand has more dimensions than allowed by the axis remapping")
    # (an operand's dimension of 1 is not stretched to a longer one of out's: its iterator refuses to broadcast it)
    if _builtins.any(d == 1 and o != 1 and not (keepdims and k in axes) for (o, d), k in zip(pairs, kept)):
        grown = list(a.shape)
        for o, k in zip(out.shape, kept):
            if k not in axes:
                grown[k] = _builtins.max(grown[k], o)
        raise ValueError("non-broadcastable operand with shape %s doesn't match the broadcast shape %s"
                         % (_shape_text(a.shape), _shape_text(grown)))
    long = [k for k in axes if keepdims and out.shape[k] != 1]
    if long:
        raise ValueError("operand was set up as a reduction along axis %d, but the length of the axis is %d (it has to be 1)"
                         % (long[-1], out.shape[long[-1]]))
    need = [i for i, (o, d) in enumerate(pairs) if o == 1 and d != 1 and not (keepdims and kept[i] in axes)]
    if need:
        raise ValueError("output operand requires a reduction along dimension %d, but the reduction is not enabled. The "
                         "dimension size of 1 does not match the expected output shape." % need[-1])


def _reduction_out(name, a, axis, keepdims, out, where=True):
    """A reduction's out= checked before computing, as NumPy's ufunc reduce checks it (B74); None if not given"""
    if out is None:
        return None
    out = _one_out(out)
    _reduce_out_check(name, asarray(a), axis, keepdims, out, where)
    return out


def _high_out(out):
    # (a tuple out= refused, out untouched, as NumPy's sum, max, mean and the like refuse it, B74)
    if out is Ellipsis:
        raise TypeError("out=... is only allowed as a keyword argument.")
    if isinstance(out, tuple):
        raise TypeError("return arrays must be of ArrayType")


def _positional_out(name, args, kw):
    if args:
        if "out" in kw:
            raise TypeError("argument for %s() given by name ('out') and position (position 3)" % name)
        _high_out(args[0])


def _one_out(out):
    """A reduction's out=: an array, or a tuple of one; read-only refused"""
    if isinstance(out, tuple):
        if len(out) != 1:
            raise ValueError("The 'out' tuple must have exactly one entry per ufunc output")
        out = out[0]
    if not isinstance(out, ndarray):
        raise TypeError("return arrays must be of ArrayType")
    _out_writeable(out)
    return out


def _pack(v, dt):
    """initial= packed into dt as NumPy's setitem packs it, with its errors (B74)"""
    dt = _dtype_of(dt)
    k = dt.kind
    if k == "b":
        return bool_(_builtins.bool(v))
    if k not in "iufc":
        return v
    if isinstance(v, ndarray):
        if v.ndim:
            if k == "c":
                raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
            raise ValueError("setting an array element with a sequence.")
        return v.astype(dt)[()]
    if isinstance(v, generic) and k == "u" and v.dtype.kind in "iu":
        # (an integer scalar into an unsigned dtype: converted as a cast converts it, modulo 2**bits, and exact past
        # 2**53, which an array isn't)
        return dt.type(_builtins.int(v) % 2 ** (8 * dt.itemsize))
    if isinstance(v, generic) and v.dtype.kind in "iu" and k in "fc":
        # (into a float or complex dtype: the correctly rounded conversion, as a cast's, of the exact integer, which
        # an array past 2**53 isn't)
        return _scalar_cast(v, dt)
    if isinstance(v, generic) and (k in "fc" or k == "u" or v.dtype.kind == "c"):
        return asarray(v).astype(dt)[()]
    if k in "iu":
        x = v if type(v) is _builtins.int else _builtins.int(v)
        if not -2 ** 63 <= x < (2 ** 64 if dt.itemsize == 8 and k == "u" else 2 ** 63):
            raise OverflowError("Python int too large to convert to C long")
        info = iinfo(dt)
        if not info.min <= x <= info.max:
            raise OverflowError("Python integer %d out of bounds for %s" % (x, dt.name))
        # (the scalar itself, not through an array: an int64 or uint64 scalar holds its Python int exactly, past 2**53)
        return dt.type(x)
    if v is None:
        return array(complex(nan, nan) if k == "c" else nan, dtype=dt)[()]
    if isinstance(v, (list, tuple)):
        if k == "c":
            raise TypeError("must be real number, not %s" % type(v).__name__)
        raise ValueError("setting an array element with a sequence.")
    v = asarray(_builtins.complex(v) if k == "c" else _builtins.float(v))
    if _fp_watch:
        with errstate(all="ignore"):  # (packed, not cast: no error)
            return v.astype(dt)[()]
    return v.astype(dt)[()]


# (ufunc.reduce's integer steps in Python ints, for an int64 or uint64 result past 2**53, B74)
_WIDE_STEP = {"add": lambda x, y: x + y, "multiply": lambda x, y: x * y, "maximum": _builtins.max, "minimum": _builtins.min,
              "bitwise_and": lambda x, y: x & y, "bitwise_or": lambda x, y: x | y, "bitwise_xor": lambda x, y: x ^ y,
              "gcd": _math.gcd, "lcm": _math.lcm}


def _scalar_cast(v, dt):
    """v cast into dt as a C cast casts it (an integer wrapped to dt's width, into a double correctly rounded), as a
    scalar: exact past 2**53, which the runtime's arrays aren't; other values through an array as before (B74)"""
    dt = _dtype_of(dt)
    if isinstance(v, (_builtins.int, integer)) and not isinstance(v, (_builtins.bool, bool_)):
        if dt.kind in "iu":
            bits = 8 * dt.itemsize
            x = _builtins.int(v) % 2 ** bits
            return dt.type(x - 2 ** bits if dt.kind == "i" and x >= 2 ** (bits - 1) else x)
        if dt.kind == "b":
            return bool_(_builtins.int(v) != 0)
        if dt.kind in "fc":
            # (correctly rounded from the exact integer at the target's precision, ties to even: one rounding, as
            # the C cast; the rounded value is exact in a double, so converted without a second rounding)
            p = {2: 11, 4: 24}.get(dt.itemsize // (2 if dt.kind == "c" else 1), 53)
            return dt.type(_builtins.float(_round_int(_builtins.int(v), p)))
    if (isinstance(v, (_builtins.float, floating)) and dt.kind in "iu" and dt.itemsize == 8
            and -2.0 ** 63 < _builtins.float(v) < (2.0 ** 64 if dt.kind == "u" else 2.0 ** 63)):
        # (a float in range: truncated, then wrapped, as the C cast (a negative one into uint64 through int64))
        return _scalar_cast(_builtins.int(_builtins.float(v)), dt)
    return asarray(v).astype(dt)[()]


def _round_int(x, p):
    """the integer x rounded to p significant bits, ties to even"""
    n = _builtins.abs(x).bit_length() - p
    if n <= 0:
        return x
    q, r = _builtins.divmod(_builtins.abs(x), 2 ** n)
    if r > 2 ** (n - 1) or (r == 2 ** (n - 1) and q & 1):
        q += 1
    return (q << n) * (1 if x >= 0 else -1)


def _axis_ints(axis):
    """an axis given as any object with __index__ (a 0-d integer array, a NumPy integer, a user class; alone or in a
    tuple) as the int it indexes, as NumPy reads it; a bool, or anything __index__ refuses, as given, for the checks
    that refuse it (Codex review of 4665afa9; NUMERIC review of 494f5ef3)"""
    def one(x):
        # (an int, or an int subclass, is its own value: CPython's operator.index returns it without calling a
        # subclass's __index__; a bool, or no __index__, as given; a NumPy array or scalar only when it is a 0-d
        # integer; any other __index__ object through operator.index, whose TypeError (an __index__ returning None)
        # is NumPy's too (Codex review of 9d9ecd88), its result an int (an __index__ returning True is 1, as master))
        if isinstance(x, (_builtins.int, _builtins.bool, bool_)) or not hasattr(type(x), "__index__"):
            return x
        if isinstance(x, (ndarray, generic)):
            return _builtins.int(x) if asarray(x).ndim == 0 and asarray(x).dtype.kind in "iu" else x
        return _builtins.int(_operator.index(x))
    return tuple(one(x) for x in axis) if isinstance(axis, tuple) else one(axis)


def _wide_int(v):
    # (an integer past 2**53, which no array of the runtime's holds)
    return isinstance(v, (_builtins.int, integer)) and not isinstance(v, (_builtins.bool, bool_)) \
        and not -2 ** 53 <= _builtins.int(v) <= 2 ** 53


def _int_reduce_initial(initial, dt):
    """An integer initial= on an integer reduction: reduced by ufunc.reduce's loop from initial, step by step in scalar
    arithmetic, which is exact for int64 and uint64 past 2**53 (master's way), not by the quick array paths, which
    can't hold such values; a float or other initial on an integer reduction keeps the quick path, which converts it
    into the loop's dtype as NumPy does (B74)"""
    return _dtype_of(dt).kind in "iu" and isinstance(initial, (_builtins.int, integer, bool_))


def _dtype_class(dt):
    """NumPy's name of dt's DType class, as its loop errors print it: <class 'numpy.dtypes.Int64DType'>"""
    dt = _dtype_of(dt)
    k = {"b": "Bool", "i": "Int", "u": "UInt", "f": "Float", "c": "Complex"}.get(dt.kind)
    name = k + ("" if dt.kind == "b" else str(dt.itemsize * 8)) if k else "Str" if dt.kind == "U" else dt.name.capitalize()
    return "<class 'numpy.dtypes.%sDType'>" % name


# (the binary ufuncs that have no loop for a string array, in NumPy's words: its UFuncTypeError)
_NO_STRING_LOOP = frozenset(["subtract", "maximum", "minimum", "fmax", "fmin"])


# (their object loops, NumPy's: Python's subtraction; npy_ObjectMax and npy_ObjectMin, the first operand where it
# compares >= (<=) with the second, else the second)
_OBJECT_LOOPS = {"subtract": _operator.sub,
                 "maximum": lambda x, y: x if x >= y else y, "fmax": lambda x, y: x if x >= y else y,
                 "minimum": lambda x, y: x if x <= y else y, "fmin": lambda x, y: x if x <= y else y}


def _no_string_loop(uf, args):
    """A binary ufunc the runtime refused, of a string array: with an object operand NumPy's object loop (the strings
    cast to str objects), each pair by _OBJECT_LOOPS in the order NumPy's iterator visits them (_iter_axes of the
    operands' broadcast strides: a transposed operand's memory order), an object array (of 0-d operands the element);
    without one, NumPy's UFuncTypeError. Else None"""
    if uf._op in _NO_STRING_LOOP:
        xs = [asarray(x) for x in args]
        dts = [x.dtype for x in xs]
        if _builtins.any(d.kind in "US" for d in dts):
            if _builtins.any(d.kind == "O" for d in dts):
                f = _OBJECT_LOOPS[uf._op]
                shape = broadcast_shapes(*[x.shape for x in xs])
                axes = _iter_axes(*[broadcast_to(v, shape).strides for v in xs]) if shape else []
                x, y = (broadcast_to(v.astype(object), shape) for v in xs)
                r = empty(shape, dtype=object)
                for jx in _itertools.product(*[range(shape[k]) for k in axes]):
                    ix = [0] * len(axes)
                    for k, j in zip(axes, jx):
                        ix[k] = j
                    ix = tuple(ix)
                    r[ix] = f(x[ix], y[ix])
                return r[()] if r.ndim == 0 else r
            raise _UFuncTypeError("ufunc '%s' did not contain a loop with signature matching types (%s) -> None"
                                  % (uf.__name__, ", ".join(repr(d) for d in dts)))
    return None


# np._NoValue itself can be passed as a keyword value.
_omitted = object()


# ------------------------------------------------------------------ ufunc loop selection
# A ufunc call with dtype= or signature= computes in the inner loop NumPy selects for it (#14613): each ufunc's loops,
# the resolver and the computation in the loop are numpy._ufunc_loops, imported by ufunc.__call__ only for a call that
# needs them. The casts' helpers it shares with ufunc's other paths are here.


_CAST_REPORTS = None  # (a ufunc call's cast reports held until its output's cast is checked: a list, or None)


def _cast_report(name, over=False, under=False):
    """a cast's overflow and underflow (_fp_report), held while _CAST_REPORTS is a list: NumPy checks out='s cast
    before it casts the inputs, so a refused out is its error, not the cast's (#14674)"""
    if _CAST_REPORTS is not None:
        _CAST_REPORTS.append((name, over, under))
    elif over or under:
        _fp_report(name, over=over, under=under)


def _cast_quietly(x, t):
    # (an operand cast for its loop: its errors are _cast_report's, when the call was admitted)
    if not _fp_watch:
        return x.astype(t)
    with errstate(all="ignore"):
        return x.astype(t)


def _cast_operand(x, t):
    # (an operand cast for its loop: a narrowing's overflow and underflow were _cast_report's, when the call was admitted;
    # a NaN or a float too large for an integer type is reported here)
    if not _fp_watch:
        return x.astype(t)
    with errstate(over="ignore", under="ignore"):
        return x.astype(t)


def _int_out_of_bounds(v, dt):
    """NumPy's OverflowError for a Python int v out of integer dtype dt's range: past a C long's (but a uint64's
    values), its conversion's"""
    if not (-2**63 <= v < 2**63 or dt.kind == "u" and dt.itemsize == 8 and 0 <= v < 2**64):
        return OverflowError("Python int too large to convert to C long")
    return OverflowError("Python integer %d out of bounds for %s" % (v, dt.name))


def _narrows(src, dt):
    """whether a cast of dtype src to dt narrows a float64 to a float32: float64 or complex128 to float32 or complex64
    (complex to float, which drops the imaginary part, aside)"""
    return (src.kind, dt.kind) in (("f", "f"), ("c", "c"), ("f", "c")) and \
        src.itemsize // (2 if src.kind == "c" else 1) == 8 and dt.itemsize // (2 if dt.kind == "c" else 1) == 4


def _f32_cast_flags(x, dt):
    """Whether float64 (or complex128) values x cast to float32 (complex64) dt overflow (a finite value to inf) and
    whether they underflow (nonzero below float32's smallest normal, 2**-126, and not held exactly), as NumPy's cast
    reports them; computed without a cast copy"""
    x = asarray(x)
    if x.dtype.kind == "c":
        o1, u1 = _f32_cast_flags(x.real, dt)
        o2, u2 = _f32_cast_flags(x.imag, dt)
        return o1 or o2, u1 or u2
    with errstate(all="ignore"):
        m = absolute(x)
        over = logical_and(isfinite(m), m >= 3.4028235677973366e38)  # (from (2 - 2**-24) * 2**127 up, inf)
        s = m * 2.0 ** 149
        under = logical_and(logical_and(m < 2.0 ** -126, m > 0), s != rint(s))
    return _builtins.bool(asarray(over).any()), _builtins.bool(asarray(under).any())


_DTYPE_DETAILS = ("The `dtype` and `signature` arguments to ufuncs only select the general DType and not details such as "
                  "the byte order or time unit. You can avoid this error by using the scalar types `np.float64` or the "
                  "dtype string notation.")


def _general_dtype(dtype):
    # (a ufunc's dtype= names a type of number only, not its byte order: NumPy's refusal; np.cumsum, trace and the
    # functions that make arrays take a byte-swapped one)
    if isinstance(dtype, str) and dtype[:1] == ">":
        dtype = _dtype_of(dtype)
    if isinstance(dtype, _dtype_of) and not dtype.isnative:
        raise TypeError(_DTYPE_DETAILS)


def _array_wrap(x):
    if type(x) in _NO_HOOK or type(x) in (list, tuple):
        return None
    wrap = getattr(x, "__array_wrap__", None)
    return wrap if callable(wrap) else None


def _wrapped(wrap, result, context=None, scalar=False):
    # A hook always receives an array, even for a reduction to a scalar.
    # Array methods (transpose, take, ...) always pass return_scalar=False.
    if wrap is None:
        return result
    arr = result if isinstance(result, ndarray) else asarray(result)
    try:
        return wrap(arr, context, scalar and arr.ndim == 0)
    except TypeError:
        # NumPy 2 still tries the old signatures on TypeError. Only a ufunc
        # call with a context tries the two-argument form.
        if context is None:
            value = wrap(arr)
        else:
            try:
                value = wrap(arr, context)
            except TypeError:
                value = wrap(arr)
        import warnings
        warnings.warn("__array_wrap__ must accept context and return_scalar arguments (positionally) in the future. "
                      "(Deprecated NumPy 2.0)", DeprecationWarning, stacklevel=2)
        return value


def _check_subok(value):
    if type(value) is not _builtins.bool and value is not _omitted:
        raise TypeError("'subok' must be a boolean")
    return value


def _ufunc_wrap(args):
    # Keep the original inputs in the context. The highest priority
    # wins, with the first hook winning ties and ndarray at priority 0.
    wrap, best = None, 0.0
    for x in args:
        hook = _array_wrap(x)
        if hook is not None:
            priority = _builtins.float(getattr(x, "__array_priority__", 0.0))
            if wrap is None or priority > best:
                wrap, best = hook, priority
    if wrap is not None and best < 0 and _builtins.any(isinstance(x, ndarray) for x in args):
        return None
    return wrap


def _ufunc_result(func, args, result, subok=True, scalar=True, index=0):
    if scalar and type(args[0]) in _NO_HOOK and type(args[-1]) in _NO_HOOK and len(args) < 3:
        return result[()] if type(result) is ndarray and result.ndim == 0 else result
    wrap = _ufunc_wrap(args) if subok else None
    if wrap is not None:
        return _wrapped(wrap, result, (func, args, index), scalar)
    if not scalar:
        return asarray(result)
    return result[()] if isinstance(result, ndarray) and result.ndim == 0 else result


def _method_result(a, result):
    if type(a) is ndarray:
        return result
    return _wrapped(_array_wrap(a), result)


def _reduction_result(a, result, out):
    if out is None and type(a) is ndarray:
        return result
    if out is Ellipsis:
        result = asarray(result)
    if out is None or out is Ellipsis:
        return _wrapped(_array_wrap(a), result, scalar=out is None)
    return result


# (ufuncs of two real arrays of one dtype whose loop is that dtype's: true_divide only of floats)
_SAME_LOOP = frozenset(["add", "subtract", "multiply", "true_divide", "maximum", "minimum"])


class ufunc:
    def __init__(self, name, nin, op=None, identity=None):
        self.__name__ = name
        self.nin = nin
        self.nout = 1
        self._op = op or name
        self.identity = identity
        # Bare calls can skip loop selection except for the operations
        # whose boolean inputs need conversion.
        self._plain = self._op not in ("square", "conjugate", "positive", "sign", "left_shift", "right_shift",
                                       "floor_divide", "remainder", "fmod", "gcd", "lcm")
        # (a plain function of one operand: its kernel, looked up once)
        self._one = getattr(_np, "u_" + self._op, None) if nin == 1 and self._plain else None

    def __repr__(self):
        return "<ufunc '%s'>" % self.__name__

    def __call__(self, *args, out=_omitted, dtype=_omitted, where=_omitted, casting=_omitted, signature=_omitted, **kw):
        # A bare scalar square can take the cached scalar loop. Even an
        # explicit where=True takes the ordinary array loop.
        bare = out is dtype is where is casting is signature is _omitted and not kw
        if bare and self._plain and len(args) == self.nin:
            # (the plain call: straight to the loop, whose kernel answers NotImplemented where an operand overrides,
            # NEP 13, so that its __array_ufunc__ answers)
            if _fp_watch and self._op not in _FP_QUIET:
                return _fp_bare(self, args, (_omitted,) * 5, kw)
            r = self._apply(args, True) if self._one is None else self._one(args[0], False, True, "K")
            if r is NotImplemented:
                r = _call_override(self, args, _omitted, _omitted, _omitted, _omitted, _omitted, kw)
                if r is not _NOOVR:
                    return r
                r = self._apply(args, where=True)
            p = _np.plain_result(args, r)
            return p if p is not NotImplemented else _ufunc_result(self, args, r)
        given = (out, dtype, where, casting, signature)
        if out is _omitted:
            out = None
        elif len(args) == self.nin + 1:
            raise TypeError("cannot specify 'out' as both a positional and keyword argument")
        if where is _omitted:
            where = True
        if casting is _omitted:
            casting = "same_kind"
        if (out is None and (dtype is None or dtype is _omitted) and signature is _omitted and where is True
                and type(casting) is str and str.__eq__(casting, "same_kind") and not kw and self._plain
                and len(args) == self.nin):
            # (defaults given explicitly, out=None and the like: the plain path, its kernel answering an override)
            if _fp_watch and self._op not in _FP_QUIET:
                return _fp_bare(self, args, given, kw)
            r = self._apply(args, True)
            if r is NotImplemented:
                r = _call_override(self, args, *given, kw)
                if r is not _NOOVR:
                    return r
                r = self._apply(args, where=True)
            p = _np.plain_result(args, r)
            return p if p is not NotImplemented else _ufunc_result(self, args, r)
        # (a real array into an out= of the operands' own dtype, the loop's too: computed, then stored; no cast, hook,
        # mask or override to ask about; a long one goes on below, where an interrupt is seen)
        if (type(out) is ndarray and dtype is _omitted and signature is _omitted and where is True and given[3] is _omitted
                and not kw and len(args) == self.nin == 2 and self._op in _SAME_LOOP and type(args[0]) is ndarray
                and type(args[1]) is ndarray and args[0].dtype is args[1].dtype is out.dtype
                and (out.dtype.kind == "f" or out.dtype.kind == "i" and self._op != "true_divide")
                and args[0].shape == args[1].shape == out.shape and out.ndim and out.size < 1048576 and _writeable(out) and not _fp_watch):
            _store(out, self._apply(args), self.__name__)
            return out
        # (any other call: NumPy's __array_ufunc__ override (NEP 13), one native check of the operands and outputs, the
        # arguments as given)
        o, w = given[0], given[2]
        if not _np._no_override(*args) or (o is not _omitted and o is not None and type(o) is not ndarray) or \
                (w is not _omitted and type(w) is not _builtins.bool and not _np._no_override(w)):
            r = _call_override(self, args, *given, kw)
            if r is not _NOOVR:
                return r
        if kw:
            if "sig" in kw and signature is _omitted:
                signature = kw.pop("sig")
            for k in kw:
                if k not in ("subok", "order"):
                    raise TypeError("%s() got an unexpected keyword argument %r" % (self.__name__, k))
        # (signature= given, even None, with dtype= given, even None, is NumPy's TypeError; signature=None alone too)
        dtype_arg, signature_arg = dtype, signature
        if signature is not _omitted:
            if dtype is not _omitted:
                raise TypeError("cannot specify both 'signature' and 'dtype'")
            if signature is None:
                raise TypeError("the signature object to ufunc must be a string or a tuple.")
        dtype = None if dtype is _omitted else dtype
        signature = None if signature is _omitted else signature
        if len(args) != self.nin:
            if len(args) == self.nin + 1:
                bare = False  # even a positional None bypasses the scalar cache
                out = args[-1]
                _high_out(out)
                args = args[:-1]
            else:
                raise TypeError("%s() takes from %d to %d positional arguments but %d %s given" % (self.__name__, self.nin, self.nin + 1, len(args), "was" if len(args) == 1 else "were"))
        subok = _check_subok(kw.pop("subok", True))
        scalar = out is not Ellipsis
        out = _ufunc_out(out) if scalar else None
        # (order=: the result's memory layout, as NumPy's ufunc allocates it, B1429)
        order = kw.pop("order", "K")
        if order is None:
            order = "K"
        if not isinstance(order, str) or order.upper() not in ("C", "F", "A", "K"):
            raise ValueError("order must be one of 'C', 'F', 'A', or 'K' (got %r)" % (order,))
        order = order.upper()
        _out_writeable(out)
        # The loop selectors and masked calls need the array's shape and dtype.
        if _builtins.any(isinstance(x, flatiter) for x in args):
            args = tuple(asarray(x) if isinstance(x, flatiter) else x for x in args)
        if casting not in _CASTINGS:
            raise ValueError("casting must be one of 'no', 'equiv', 'safe', 'same_kind', 'unsafe' (got %r)" % (casting,))
        # Dtype selection, out checks and computation must share each
        # conversion. Keep weak Python scalars weak and the context intact.
        inputs = args
        args = _default_operands(args)
        if self._op in _LOOP_CMP:
            # (a bytes operand, or a list of them, compared as itself: as an object array it would no longer be known for bytes)
            args = _builtins.tuple(x if isinstance(x, (_builtins.bytes, _builtins.list, _builtins.tuple)) and isinstance(y, ndarray)
                                   and y.dtype.kind == "O" else y for x, y in zip(inputs, args))
        scalars = not _builtins.any(isinstance(x, ndarray) for x in args)
        if where is None:
            where = False  # (NumPy's: None computes no lane, out left as it is)
        # Share a boolean mask between loop selection, the iterator and the final store.
        objects = self._object_loop(args, dtype, signature)
        if where is not True:
            where = _where_mask(None, where, None)
            if objects:
                pass  # (the loop's own checks come first)
            elif out is None or where.shape != out.shape:
                # A mask participates in broadcasting but cannot stretch out.
                _float_out_shape([x.shape if isinstance(x, ndarray) else () for x in args], out, where)
        if dtype is not None and self.nin == 2 and self._op[:8] == "logical_" and _dtype_of(dtype).kind == "b" and _builtins.any(
                isinstance(x, ndarray) and x.dtype.kind == "O" for x in args):
            args = tuple(x.astype(bool_) if isinstance(x, ndarray) and x.dtype.kind == "O" else x for x in args)  # (the loop OO->? : truth values)
            if casting in ("no", "equiv"):
                casting = "safe"
        if objects:
            from numpy._object_loops import call
            return call(self, inputs, args, out, where, casting, order, subok, scalar, dtype is not None or signature is not None)
        # (the loop NumPy selects from dtype= or signature=, and casting='no' or 'equiv''s check of the inputs against the
        # loop their dtypes select: numpy._ufunc_loops, imported the first time a call gives dtype= or signature= other
        # than None, or casting='no' or 'equiv'; for any other call it selects nothing, sig and loop None)
        sig = loop = None
        if dtype is not None or signature is not None or casting in ("no", "equiv"):
            from numpy._ufunc_loops import admit_loop, compute_loop, select_loop
            args, sig, loop, loop_how = select_loop(self, args, out, dtype, signature, casting)
        if sig is None:
            args = self._bool_loop(args)
        if where is not True and self._op == "power":
            # (a lane where= leaves out is never computed, as NumPy's: an integer power's negative exponent there no
            # refusal; an array operand's (a list's or tuple's too) left-out lanes given the exponent and base 1, which
            # raise nothing; the operands admitted first, a weak scalar out of its dtype's range NumPy's OverflowError)
            m = asarray(where)
            if m.dtype.kind == "b":
                args = tuple(asarray(x) if isinstance(x, (list, tuple)) else x for x in args)
                if sig is None:
                    self._result_dtype(args)
                else:
                    # (against the loop's input dtypes under the casting rule, as the computation would admit them)
                    ins = loop[:-1] if loop is not None else [self._loop(dtype)] * self.nin
                    admit_loop(self, args, loop, loop_how, where) if loop is not None else self._admit(args, ins, casting)
                    # (each array operand converted to the loop's dtype, every lane, as NumPy's: an object element that
                    # doesn't convert NumPy's ValueError, out untouched, even in a lane where= leaves out)
                    # (None into a float dtype is NaN, into a complex one NaN in both parts, as NumPy's cast makes it)
                    args = tuple((x if dt.kind not in "fc" else asarray([(complex(nan, nan) if dt.kind == "c" else nan) if v is None else v
                                                                         for v in x.ravel().tolist()], object).reshape(x.shape)).astype(dt)
                                 if isinstance(x, ndarray) and x.dtype.kind == "O" else x for x, dt in zip(args, ins))
                # (a scalar operand is in every lane: given as 1 only when no lane is computed)
                none = not m.any()
                args = tuple(_np.where3(m, x, array(1, dtype=x.dtype)) if isinstance(x, ndarray)
                             else type(x)(1) if none and isinstance(x, (_builtins.int, _builtins.float)) and not isinstance(x, _builtins.bool)
                             else x for x in args)
        if (where is not True and _builtins.all(isinstance(x, (_builtins.int, _builtins.float, _builtins.complex, generic)) for x in args)
                and _builtins.any(v != "ignore" for v in _err.values()) and not asarray(where).any()):
            # (scalar operands (not lists, whose elements take the array path) where= computes in no lane: nothing is
            # computed that could warn or raise, as NumPy's, so a wide integer's division by zero under
            # errstate(divide='raise') leaves out as it was; but the inputs are still cast to dtype's loop first,
            # once, under the error modes in force, as NumPy casts them: a NaN into an int32 loop is its 'invalid value
            # encountered in cast', a complex one its one ComplexWarning)
            if loop is not None:
                args = tuple(x for x, _ in admit_loop(self, args, loop, loop_how, where))
            elif dtype is not None and self._op not in _BOOL_OUT:
                args = tuple(x for x, _ in self._admit(args, self._loop(dtype), casting))
            with errstate(all="ignore"):
                return self(*args, out=out if scalar else Ellipsis, dtype=dtype_arg, where=where,
                            casting=casting, signature=signature_arg, subok=subok, order=order, **kw)
        late = None  # (the errors of the operands' casts, where NumPy casts as it computes)
        if loop is not None:
            # (computed in the loop NumPy selects: the inputs cast to its input dtypes under the casting rule, then
            # the operation in it, its output dtype cast into out under the rule, #14613)
            dt = loop[-1]
            global _CAST_REPORTS
            _CAST_REPORTS = []
            try:
                pairs = admit_loop(self, args, loop, loop_how, where)
                _out_cast(self.__name__, dt, out, casting)
            finally:
                reports, _CAST_REPORTS = _CAST_REPORTS, None
            if _fp_watch and where is True and not loop_how[2]:
                late = _fp_operands(self.__name__, args, pairs)
            else:
                for name, over, under in reports:
                    _cast_report(name, over, under)
        elif dtype is not None:
            # (an object or string operand: the loop is dtype throughout, but a comparison's dtype names only its
            # output, bool)
            dt = self._loop(dtype)
            if self._op not in _BOOL_OUT:
                if _fp_watch:
                    pairs, _ = _np._fp_catch(lambda: self._admit(args, dt, casting))
                    late = _fp_operands(self.__name__, args, pairs)
                else:
                    pairs = self._admit(args, dt, casting)
                _out_cast(self.__name__, dt, out, casting)
            else:
                _out_cast(self.__name__, _dtype_of("bool"), out, casting)
                pairs = None
        else:
            if out is not None:
                _out_cast(self.__name__, self._result_dtype(args), out, casting)
            pairs = None
        # A single hint for the whole ufunc, including every block of a
        # cast. The iterator sees the original strides before conversion.
        # (the loop NumPy selects, #14613, included: dtype=complex64 or a
        # complex64 signature computes in compute_loop, under the hint)
        hint = (order != "K" or (pairs is not None and dt == complex64) or (self._op == "square" and not bare)
                or (self._op in _LOOP_CMP and where is not True)
                or (self._op == "multiply" and (out is not None or where is not True)))
        if hint:
            sources = None if pairs is None else [x for x, _ in pairs]
            _np.out_hint(out[0] if isinstance(out, tuple) else out,
                         None if where is True else asarray(where), order, sources)
        mask = None
        if pairs is None and self._op in _LOOP_CMP:
            # (a comparison of objects: the numbers beside them are cast to object, which casting='no' and 'equiv'
            # refuse, and an element where= leaves out is never compared)
            if casting in ("no", "equiv"):
                # (a Python number is weak: it is made an object without a cast)
                dts = [x.dtype if isinstance(x, (ndarray, generic))
                       else None if isinstance(x, (_builtins.int, _builtins.float, _builtins.complex)) else self._try_dtype(x) for x in args]
                if _builtins.any(d is not None and d.kind == "O" for d in dts):
                    for i, (x, d) in enumerate(zip(args, dts)):
                        if d is not None and (d.kind != "O" or isinstance(x, _builtins.bytes)):
                            raise _UFuncTypeError("Cannot cast ufunc '%s' input %d from %s to dtype('O') with casting rule '%s'" % (
                                self.__name__, i, repr(d) if d.kind != "O" else "dtype('S%d')" % _builtins.max(1, _builtins.len(x)), casting))
            if where is not True:
                mask = asarray(where)
                mask = mask if mask.dtype.kind == "b" else None
            if mask is None:
                mask = True  # (the ufunc's own call, not a loop chosen by dtype=: complex numbers have an order here)
        held = None  # (the floating-point errors found, reported once the result is stored)
        try:
            if _fp_watch and self._op not in _FP_QUIET:
                r, held = _fp_run(self, args, pairs, loop is not None, order, mask, where, out, late)
            elif (self._op == "add" and out is not None and pairs is None and where is True
                    and casting in ("same_kind", "unsafe")):
                # A direct Unicode add may write only part of each output field.
                r = _np.binary(self._op, args[0], args[1], False, False, order, out)
            else:
                r = (compute_loop(self, pairs, where) if loop is not None
                     else self._apply_cast(pairs) if pairs is not None else self._apply(args, order=order, where=mask))
        finally:
            if hint:
                _np.out_hint(None)
        if sig is not None and isinstance(r, generic) and r.dtype is dt and out is None and where is True:
            pass  # (a NumPy scalar of the loop's type, which may hold a value past 2**53, as it is, #14731)
        elif sig is not None:
            if not isinstance(r, ndarray):
                r = asarray(r)
            if r.dtype is not dt:
                if r.dtype.kind in "fc" and dt.kind in "biu":
                    raise TypeError("ufunc '%s' did not contain a loop with signature matching types" % self.__name__)
                r = r.astype(dt)
            if scalars and r.ndim == 0:
                r = r[()]
        if out is not None:
            # (out is never stretched: a result broadcast past its shape is NumPy's ValueError, out unchanged)
            rs = _builtins.tuple(getattr(r, "shape", ()))
            if rs != out.shape and broadcast_shapes(rs, out.shape) != out.shape:
                raise ValueError("non-broadcastable output operand with shape %s doesn't match the broadcast shape %s"
                                 % (_shape_text(out.shape), _shape_text(broadcast_shapes(rs, out.shape))))
        if where is not True:
            # (into a bool out first: the lanes left out keep out's own bytes, any nonzero one True)
            if out is not None and isinstance(r, ndarray) and r.dtype.kind != "b" and _one_out(out).dtype.kind == "b":
                r = r.astype(bool_)
            r = _np.where3(where, r, out if out is not None else r, True)
        if (order in ("C", "F") and isinstance(r, ndarray) and r.ndim > 1
                and not (r.flags.c_contiguous if order == "C" else r.flags.f_contiguous)):
            # (a result computed by blocks (a cast) or masked by where=, C-ordered: in the order asked)
            r = _np.copy(r, order)
        if out is not None:
            if subok:
                _ufunc_wrap(inputs)  # NumPy looks up the hook even when out takes its place.
            if held is None:
                _store(out, r, self.__name__)
            else:
                _fp_store(out, r, self.__name__, held, args)
            return out
        if not scalar and self._op == "add" and isinstance(r, str):
            r = asarray(r, self._result_dtype(args))  # (the sum of the operands' widths, not the text's own)
        return _ufunc_result(self, inputs, r, subok, scalar)

    def _object_loop(self, args, dtype, signature):
        """whether a call computes in the loop of objects (numpy._object_loops): dtype= or signature= names it, or an
        operand is one of objects; a comparison's without either gives bools, _np.binary's"""
        if signature is not None:
            if type(signature) is str:
                return signature == ("O->O" if self.nin == 1 else "OO->O")
            named = [x for x in signature if x is not None] if type(signature) is tuple else [signature]
            return _builtins.bool(named) and _builtins.all(x is _builtins.object for x in named)
        if dtype is not None:
            if dtype is not _builtins.object:
                try:
                    if _dtype_of(dtype).kind != "O":
                        return False
                except NotImplementedError:  # (float16: refused by the loop selection, after NumPy's own checks)
                    return False
            return not _builtins.any(_np.is_text(x) for x in args)
        if self._op in _LOOP_CMP:
            return False
        large = False
        for x in args:
            if isinstance(x, ndarray):
                if x.dtype.kind == "O":
                    return True
            elif type(x) is int and not -4611686018427387904 < x < 4611686018427387904 and _np.object_int(x, self.nin == 2):
                large = True
        # (an int past int64 by itself; beside others, a session of Sage's only, where it is an object: with integers)
        return large and (self.nin == 1 or _builtins.all(type(x) is _builtins.int or getattr(x, "dtype", float64).kind in "iub" for x in args))

    def _result_dtype(self, args):
        """The dtype the ufunc's loop gives for args, found before computing (no value is computed, so nothing warns):
        each operand as an empty array of its dtype, a Python scalar kept as it is (weak) beside an array"""
        weak = _builtins.any(isinstance(x, ndarray) for x in args)
        def dummy(x):
            if weak and isinstance(x, (_builtins.bool, _builtins.int, _builtins.float, _builtins.complex)) and not isinstance(x, generic):
                return x
            return empty((0,), asarray(x).dtype)
        return asarray(self._apply([dummy(x) for x in args], where=True)).dtype

    def _bool_loop(self, args):
        if self._op in ("gcd", "lcm"):
            from numpy._ufunc_loops import _default_loop
            if _default_loop(self._op, self.__name__, args, uniform=True) is None:  # (its refusal of numbers but integers)
                dts = [asarray(x).dtype for x in args]
                if _builtins.any(d.kind == "U" for d in dts):
                    raise _UFuncTypeError("ufunc '%s' did not contain a loop with signature matching types (%r, %r) -> None" % (self.__name__, *dts))
            return args
        """bool operands (a list or tuple of bools too) as NumPy's loops take them: square, conjugate (the ufunc), the
        shifts, floor_divide and remainder have no bool loop and compute in int8; positive and sign have none at all,
        NumPy's UFuncTypeError"""
        op = self._op
        if op not in ("square", "conjugate", "positive", "sign", "left_shift", "right_shift", "floor_divide", "remainder"):
            return args
        args = tuple(asarray(x) if isinstance(x, (list, tuple)) else x for x in args)
        isbool = [isinstance(x, (_builtins.bool, bool_)) or (isinstance(x, ndarray) and x.dtype.kind == "b") for x in args]
        if not _builtins.all(isbool):
            return args
        if op in ("positive", "sign"):
            raise _UFuncTypeError("ufunc '%s' did not contain a loop with signature matching types <class 'numpy.dtypes.BoolDType'> -> None" % self.__name__)
        return tuple(asarray(x).astype(int8) if isinstance(x, ndarray) else int8(x) for x in args)

    def _loop(self, dtype):
        """dtype's loop, or NumPy's TypeError where the ufunc has none (a
        comparison's output is bool, a float function's a float, a bitwise
        operation's an int or bool)"""
        dt = _dtype_of(dtype)
        op = self._op
        if (dt.kind != "b" if op in _BOOL_OUT else dt.kind in "biu" if op in _FLOAT_OUT
                else dt.kind not in ("iu" if op in ("left_shift", "right_shift", "gcd", "lcm") else "biu") if op in _BITWISE
                else dt.kind == "c" and op in ("floor_divide", "remainder", "fmod")
                or dt.kind == "b" and op in ("square", "reciprocal", "power", "floor_divide", "remainder", "fmod")):
            raise TypeError("No loop matching the specified signature and casting was found for ufunc %s" % self.__name__)
        if dt.kind == "b" and op in ("positive", "sign"):
            raise _UFuncTypeError("ufunc '%s' did not contain a loop with signature matching types <class 'numpy.dtypes.BoolDType'> -> None" % self.__name__)
        return dt

    def _admit(self, args, dt, casting, fixed=None):
        """The inputs cast to the loop's dtype, as _cast_in casts each, in NumPy's order: a weak Python scalar's range
        (its OverflowError) before an array's cast under the casting rule (its UFuncTypeError)"""
        dts = dt if isinstance(dt, (list, tuple)) else [dt] * len(args)  # (one dtype for every input, or each its own)
        # (a Python bool is no weak scalar: a bool operand, in its place among the arrays, #14674)
        weak = [isinstance(x, (_builtins.int, _builtins.float, _builtins.complex)) and not isinstance(x, (_builtins.bool, generic))
                for x in args]
        fixed = fixed or [False] * len(args)
        done = {i: self._cast_in(x, i, dts[i], casting, fixed[i]) for i, x in enumerate(args) if weak[i]}
        return [done[i] if weak[i] else self._cast_in(x, i, dts[i], casting, fixed[i]) for i, x in enumerate(args)]

    def _cast_in(self, x, i, dt, casting, fixed=False):
        """Input i cast to the loop's dtype, if the casting rule allows it"""
        wide = None
        if (self.nin == 2 and isinstance(x, (_builtins.int, _builtins.float, _builtins.complex))
                and not isinstance(x, (_builtins.bool, generic))):
            # (a binary call's Python int, float or complex: under casting='equiv' only into its default dtype, int64,
            # float64 or complex128, NumPy's TypeError; casting='no' takes it into any, as NumPy's, #14674)
            k = "int" if isinstance(x, _builtins.int) else "float" if isinstance(x, _builtins.float) else "complex"
            if k == "int" and dt.kind == "b" and not fixed and not -2**63 <= x < 2**63:
                raise OverflowError("Python int too large to convert to C long")  # (into a bool loop an int64 first)
            if (casting == "equiv" and dt != _dtype_of({"int": "int64", "float": "float64", "complex": "complex128"}[k])
                    and not (not fixed and (k == "int" and self._op in _LOOP_CMP and dt.kind in "iu"
                                            or self._op in ("logical_and", "logical_or", "logical_xor") and dt.kind == "b"))):
                # (but a comparison's Python int beside an integer type, compared by value, and a logical ufunc's
                # Python scalar into its bool loop: under any rule, as NumPy's)
                raise TypeError("cannot cast Python %s to %s under the casting rule 'equiv'" % (k, dt.name))
        if (fixed and self.nin == 2 and isinstance(x, (_builtins.int, _builtins.float, _builtins.complex))
                and not isinstance(x, (_builtins.bool, generic))):
            # (a binary call's Python scalar whose type signature= gives: converted as that type's constructor
            # converts it, with its errors, under any casting rule, as NumPy's (2.5 into an int8 loop is 2); a unary
            # call's is its default dtype, checked as any input; a Python bool is a bool operand, checked as any)
            v = {"b": _builtins.bool, "i": _builtins.int, "u": _builtins.int, "f": _builtins.float, "c": _builtins.complex}[dt.kind](x)
            if dt.kind in "iu":
                info = iinfo(dt)
                if not info.min <= v <= info.max:
                    raise _int_out_of_bounds(v, dt)
                if not -2**53 <= v <= 2**53:
                    return array(v, dtype=object), dt  # (past 2**53: held as an object, as below, #14731)
            return self._cast_scalar(asarray(v), dt, True), dt
        if self.nin == 2 and isinstance(x, (_builtins.bool, _builtins.int, _builtins.float, _builtins.complex)) and not isinstance(x, generic):
            # (a Python scalar is weak in a binary call: an int takes an int
            # loop's type if it fits, a float a float loop's, a complex a
            # complex loop's; a unary ufunc's is its default dtype, int64,
            # float64 or complex128, checked as any input, CORR-7A1-1)
            k = "b" if isinstance(x, _builtins.bool) else "i" if isinstance(x, _builtins.int) else "f" if isinstance(x, _builtins.float) else "c"
            if k == "i" and dt.kind in "iu":
                info = iinfo(dt)
                if not info.min <= x <= info.max:
                    raise _int_out_of_bounds(x, dt)
                if not -2**53 <= x <= 2**53:
                    # (past 2**53, which the runtime's arrays don't hold: held as an object, the other operand's cast
                    # checked next, its loop computing it if it can (a logical ufunc's, a comparison's, numpy._ufunc_loops))
                    return array(x, dtype=object), dt
            if k == "i" and dt.kind == "b":
                # (into a bool loop it is an int64 first, as NumPy's: NumPy's OverflowError out of int64's range, then
                # the int64's cast to bool under the casting rule (a logical ufunc's under any), the value its truth,
                # #14689)
                if not -2**63 <= x < 2**63:
                    raise OverflowError("Python int too large to convert to C long")
                if self._op not in ("logical_and", "logical_or", "logical_xor") and not _can_cast_rule(_dtype_of("int64"), dt, casting):
                    raise _UFuncTypeError("Cannot cast ufunc '%s' input %d from dtype('int64') to dtype('bool') with "
                                          "casting rule '%s'" % (self.__name__, i, casting))
                return asarray(_builtins.bool(x)).astype(dt), dt
            # (one whose kind fits is the loop's dtype, under any casting
            # rule: np.add(1, 1, dtype=np.float32, casting='no') is 2.0)
            if dt.kind in {"b": "b", "i": "uifc", "f": "fc", "c": "c"}[k]:
                src = dt
            elif k == "c":
                src = _dtype_of("complex64" if dt == _dtype_of("float32") else "complex128")
            else:
                src = _dtype_of({"b": "bool", "i": "int64", "f": "float64"}[k])
            if k == "i" and dt.kind in "fc":
                x = _builtins.float(x)  # (into a float loop by its value, past 2**53 too, as NumPy converts it)
        else:
            if (isinstance(x, _builtins.int) and not isinstance(x, (_builtins.bool, generic)) and dt.kind in "fc"
                    and not -2**53 <= x <= 2**53 and -2**63 <= x < 2**64):
                x = asarray(_builtins.float(x))  # (a unary call's int64 or uint64 past 2**53 into a float loop: its value)
            if isinstance(x, _builtins.int) and not isinstance(x, (_builtins.bool, generic)) and \
                    not -2**53 <= x <= 2**53 and -2**63 <= x < 2**64:
                x = _dtype_of("int64" if x < 2**63 else "uint64").type(x)  # (a unary call's Python int: the int64 or uint64 NumPy makes)
            if isinstance(x, integer) and not -2**53 <= _builtins.int(x) <= 2**53:
                wide = x  # (a NumPy integer scalar past 2**53, which the runtime's arrays don't hold: below)
                src = x.dtype
            else:
                x = asarray(x)
                src = x.dtype
        # (a binary logical ufunc's bool loop takes any input, under any casting rule, as NumPy's)
        if not (dt.kind == "b" and self._op in ("logical_and", "logical_or", "logical_xor")) and not _can_cast_rule(src, dt, casting):
            raise _UFuncTypeError("Cannot cast ufunc '%s' input %sfrom %r to %r with casting rule '%s'"
                            % (self.__name__, "" if self.nin == 1 else "%d " % i, src, dt, casting))
        if wide is not None:
            # (cast as a C cast casts it, exactly; still past 2**53 in an integer loop, held as an object, its loop
            # computing it if it can (a comparison's, compute_loop; an integer power's negative exponent), #14731)
            v = _scalar_cast(wide, dt)
            if dt.kind in "iu" and not -2**53 <= _builtins.int(v) <= 2**53:
                return array(_builtins.int(v), dtype=object), dt
            return asarray(v), dt
        py = isinstance(x, (_builtins.int, _builtins.float, _builtins.complex)) and not isinstance(x, generic)
        x = asarray(x)
        # (a Python scalar cast now; an array, if it is not already of dt,
        # by _apply_cast)
        return (x, dt) if isinstance(x, ndarray) and x.ndim else (self._cast_scalar(x, dt, py), dt)

    def _cast_scalar(self, x, dt, py):
        """A zero-dimensional operand x cast to dt now, a float64 narrowed to float32 reporting its overflow and
        underflow as NumPy's cast does (a binary call's Python scalar its overflow only, #14674); x as it is where its
        values are past 2**53 in dt, which the runtime doesn't hold: its loop computes that, if it can (an int64 -1
        into a uint64 comparison loop, numpy._ufunc_loops' _exact_bool_loop)"""
        if _narrows(x.dtype, dt):
            over, under = _f32_cast_flags(x, dt)
            _cast_report("cast", over=over, under=under and not (py and self.nin == 2))
        try:
            return _cast_quietly(x, dt) if _narrows(x.dtype, dt) else x.astype(dt)
        except NotImplementedError as e:
            if "beyond 2**53" not in str(e):
                raise
            return x

    @staticmethod
    def _try_dtype(x):
        # (a list of ints no array here holds is int64 or uint64)
        try:
            return asarray(x).dtype
        except NotImplementedError:
            return _dtype_of("int64")

    def _apply(self, args, ufunc=False, order="K", where=None):
        # (ufunc: the call's own, NotImplemented where an operand overrides, NEP 13)
        if self.nin == 1:
            return getattr(_np, "u_" + self._op)(args[0], False, ufunc, order)
        try:
            return _np.binary(self._op, args[0], args[1], False, ufunc, order, None, where)
        except NotImplementedError:
            r = _no_string_loop(self, args)
            if self._op in ("gcd", "lcm"):
                from numpy._object_loops import wide_gcd
                r = wide_gcd(self, *args)
            if r is None:
                raise
            return r

    def _apply_cast(self, pairs):
        """The ufunc of (array, dtype) pairs, each array cast to its dtype:
        one already of its dtype is used as it is, and a cast is made a
        block at a time, written into one result, so no full-size cast
        copy is kept (HARD-7A1-1)"""
        if _builtins.all(x.dtype == t for x, t in pairs):
            return self._apply([x for x, _ in pairs])
        shape = broadcast_shapes(*[x.shape for x, _ in pairs])
        n = 1
        for d in shape:
            n *= d
        if n <= _CAST_BLOCK:
            return self._apply([x if x.dtype == t else _cast_operand(x, t) for x, t in pairs])
        views = [broadcast_to(x, shape) for x, _ in pairs]
        res = None
        for idx in _blocks(shape, _CAST_BLOCK):
            r = asarray(self._apply([v[idx] if v.dtype == t else _cast_operand(v[idx], t) for v, (_, t) in zip(views, pairs)]))
            if res is None:
                res = _np.empty(shape, r.dtype, True)
            res[idx] = r
        return res

    def reduce(self, a, axis=_omitted, dtype=_omitted, *args, **kw):
        if not args and not kw:
            return self._reduce_args(a, axis, dtype)
        _positional_out("reduce", args, kw)
        return self._reduce_args(a, axis, dtype, *args, **kw)

    def _reduce_args(self, a, axis=_omitted, dtype=_omitted, out=_omitted, keepdims=_omitted, initial=_NoValue, where=_omitted):
        if self.nin != 2:
            raise ValueError("reduce only supported for binary functions")
        # (an overriding operand or out= takes it, given only the arguments given: NEP 13)
        if (type(a) is not ndarray and not _np._no_override(a)) or \
                (out is not _omitted and out is not None and type(out) is not ndarray) or \
                (where is not _omitted and type(where) is not _builtins.bool and not _np._no_override(where)):
            r = _method_override(self, "reduce", (a,), (("axis", axis), ("dtype", dtype), ("out", out),
                                                         ("keepdims", keepdims), ("initial", initial), ("where", where)))
            if r is not _NOOVR:
                return r
        if axis is _omitted:
            axis = 0
        if dtype is _omitted:
            dtype = None
        if out is _omitted:
            out = None
        if keepdims is _omitted:
            keepdims = False
        if where is _omitted:
            where = True
        if dtype is not None:
            _general_dtype(dtype)
        if type(axis) is not _builtins.int:
            axis = _axis_ints(axis)
        # (an explicit initial=None leaves the reduction without an identity, refused as NumPy refuses it; omitted, the
        # ufunc's own identity serves)
        if where is not True:
            where = _where_once(where)
        if _fp_watch:
            x = asarray(a)
            o = out[0] if isinstance(out, tuple) and len(out) == 1 else out
            if initial is not _NoValue:
                _fp_initial(x, dtype, initial, o if isinstance(o, ndarray) and o.dtype.kind in "fc" else None, lambda L: (
                    _reduce_out_check(self.__name__, x, axis, keepdims, o, where), self._acc_loop(o.dtype, x.dtype) if L is None else L)[1])
            # (every step's errors are the reduction's, once each)
            # (an out that shares the operand's memory is a copy to NumPy, which an error leaves unread)
            kept = o.copy() if _np._fp_overlaps(x, o, True) else None
            r, held = _np._fp_catch(lambda: self._reduce(x, axis, dtype, None if out is Ellipsis else out, keepdims, initial, where), True)
            try:
                _np._fp_say([(k, "reduce") for k, _ in held])
            except (FloatingPointError, NameError):
                if kept is not None:
                    o[...] = kept
                raise
        else:
            r = self._reduce(asarray(a), axis, dtype, None if out is Ellipsis else out, keepdims, initial, where)
        return _reduction_result(a, r, out)

    def _no_str_fold(self, a, out, method):
        # (add of strings, a, gives a longer string, so it has no reduction: NumPy's TypeError)
        first = _one_out(out).dtype if out is not None else a.dtype
        if first.kind == "U":
            raise TypeError("the resolved dtypes are not compatible with add.%s. Resolved (%r, %r, dtype('<U%d'))"
                            % (method, first, a.dtype, (first.itemsize + a.dtype.itemsize) // 4))

    def _reduce(self, a, axis, dtype, out, keepdims, initial, where):
        if self._op == "add" and _np.is_text(a):
            self._no_str_fold(a, out, "reduce")
        if a.dtype.kind == "O" or (dtype is not None and _dtype_of(dtype).kind == "O") or (out is not None and _one_out(out).dtype.kind == "O"):
            from numpy._object_loops import reduce
            r = reduce(self, a, axis, dtype, out, keepdims, initial, where)
            if r is not NotImplemented:
                return r
        dtype_given = dtype is not None
        first = initial is None
        if first and out is None:
            _no_identity(a, axis, where, self.__name__)
        if out is not None:
            out = _one_out(out)
            # (into out, in the loop for out's and the input's dtypes: int8 into an int64 out adds in int64)
            if dtype is not None:
                self._loop(dtype)  # (a loop the ufunc doesn't have refused first, as NumPy's)
            elif isinstance(out, ndarray) and self._op in _BOOL_OUT and self._op not in ("logical_and", "logical_or", "logical_xor") \
                    and a.dtype.kind != "b":
                # (a comparison's bool output: NumPy's refusal, B74; but a where= mask is converted first, as NumPy's
                # order: an int mask's 'Cannot cast ... according to the rule 'safe'' or a truth value's own error)
                if where is not True:
                    _where_mask(a, where, axis)
                if out.dtype.kind != "b":
                    # (into an out of another dtype: no loop for it either, NumPy's TypeError in a fresh process; once
                    # a bool out has filled NumPy's dispatch cache, the bool loop's error below instead)
                    raise TypeError("No loop matching the specified signature and casting was found for ufunc %s" % self.__name__)
                raise _UFuncTypeError("ufunc '%s' did not contain a loop with signature matching types (%s, %s) -> None"
                                      % (self.__name__, _dtype_class(bool_), _dtype_class(a.dtype)))
            elif isinstance(out, ndarray) and self._op in ("logical_and", "logical_or", "logical_xor"):
                # (a logical ufunc's loop is bool, B74)
                dtype = bool_
            elif isinstance(out, ndarray):
                # (the loop for out's and the input's dtypes first, B74)
                try:
                    dtype = self._acc_loop(out.dtype, a.dtype)
                except NotImplementedError:
                    pass  # (a loop the runtime lacks (float16) is refused after out's checks, below)
            if self._op not in _REORDERABLE and len(_reduce_axes(a, axis)) > 1:
                raise ValueError("reduction operation '%s' is not reorderable, so at most one axis may be specified" % self.__name__)
            _reduce_out_check(self.__name__, a, axis, keepdims, out, where)
            if first:
                # (out's shape is checked before the missing identity, as NumPy's)
                _no_identity(a, axis, where, self.__name__)
            # (a float sum of a real operand into a float32 or float64 out, or of a float operand into an integer
            # (not uint64) or bool out: NumPy's reduction iterator with out taking part (its layout, its dtype cast
            # and rounded after each 8192-element buffer, an overlapping out replaced by a temporary), B1429)
            if (self._op == "add" and isinstance(out, ndarray) and a.dtype.kind in "biuf"
                    and (out.dtype in (float32, float64)
                         or out.dtype.kind in "biu" and out.dtype != uint64 and a.dtype.kind == "f")):
                L = None if dtype is None else _dtype_of(dtype)
                if L in (float32, float64):
                    m = None if where is True else _where_mask(a, where, axis)
                    start = None if initial is None or initial is _NoValue else _pack(initial, L)
                    return _np.sum_out(a, axis, keepdims, L, out, m, first, start)
            if _np.same_data(a, out):
                a = a.copy()  # (an operand out overlaps read before out is written, as NumPy's, B74)
            if dtype is None:
                dtype = self._acc_loop(out.dtype, a.dtype)
            if initial is not None and initial is not _NoValue:
                _reduce_axes(a, axis)  # (then initial into the loop's dtype and out's, B74)
                # (packed into the loop's dtype with its errors, then as NumPy's iterator moves it: cast into out, read
                # back into the loop's dtype, each a C cast that wraps, as scalars: exact past 2**53, which an array
                # isn't)
                L = _dtype_of(dtype)
                packed = _pack(initial, L)
                initial = _scalar_cast(_scalar_cast(packed, out.dtype), L)
                if (self._op in ("add", "multiply") and isinstance(initial, integer) and L.kind in "iu"
                        and out.dtype.kind in "iu" and out.dtype.itemsize <= L.itemsize):
                    # (into an integer out no wider than the loop, a sum's or product's result is only needed modulo
                    # out's width, to which the round trip is congruent: initial as packed (master's partial results),
                    # else its representative nearest 0 or its non-negative one in out's width, the first whose
                    # partial results the runtime holds)
                    bits = 8 * out.dtype.itemsize
                    v = _builtins.int(initial) % 2 ** bits
                    lo, hi = (-2 ** (8 * L.itemsize - 1), 2 ** (8 * L.itemsize - 1)) if L.kind == "i" else (0, 2 ** (8 * L.itemsize))
                    reps = [packed] + [L.type(x) for x in (v - 2 ** bits if v >= 2 ** (bits - 1) else v, v) if lo <= x < hi]
                    for i, rep in enumerate(reps):
                        try:
                            r = self.reduce(a, axis, dtype, None, keepdims, rep, where)
                            break
                        except NotImplementedError:
                            if i == len(reps) - 1:
                                if not self._lanes_ok(a, L, initial):
                                    raise
                                return self._lanes_exact(a, axis, L, keepdims, initial, where, out)
                    if isinstance(r, integer) and _wide_int(r):
                        r = _scalar_cast(r, out.dtype)
                    _store(out, r, "reduce")
                    return out
            none = initial is None or initial is _NoValue
            if self._op in ("maximum", "minimum", "fmax", "fmin") and none and where is True:
                r = _into_two_steps(a, axis, out, keepdims, self._op in ("maximum", "fmax"), self._op in ("fmax", "fmin"),
                                    _dtype_of(dtype), dtype_given)
                if r is not None:
                    return r
            elif self.identity is None and none and where is True:
                # (any other reduction without an identity: NumPy's two steps too, B74)
                r = self._two_steps(a, axis, out, keepdims, _dtype_of(dtype), dtype_given)
                if r is not None:
                    return r
            # (an extremum into an out laid out otherwise than NumPy's: not the model's walk)
            _FOLD.append(None if _out_like(a, axis, keepdims, out) else _FOLD[-1] if _FOLD else "binary")
            try:
                try:
                    r = self.reduce(a, axis, dtype, None, keepdims, initial, where)
                except NotImplementedError:
                    if none or not self._lanes_ok(a, _dtype_of(dtype), initial):
                        raise
                    return self._lanes_exact(a, axis, _dtype_of(dtype), keepdims, initial, where, out)
                if isinstance(r, integer) and _wide_int(r):
                    r = _scalar_cast(r, out.dtype)  # (an int64 or uint64 result past 2**53 cast into out as a scalar)
                _store(out, r, "reduce")
            finally:
                _FOLD.pop()
            return out
        if initial is _NoValue:
            initial = None
        quick = {"add": sum, "multiply": prod, "maximum": amax, "minimum": amin, "logical_and": all,
                 "logical_or": any}
        masked = where is not True and self._op in ("add", "multiply", "maximum", "minimum")
        # (logical_or's or logical_and's mask without initial: any's or all's, B74)
        lmasked = where is not True and initial is None and self._op in ("logical_and", "logical_or") and a.dtype.kind != "O"
        # (a float sum or product in uint64 goes to sum or prod with its dtype, which keep a negative element congruent
        # modulo 2**64 and wrap once at the end, as NumPy's arithmetic does: no whole-array cast first)
        congruent = False
        if dtype is not None:
            dt = self._loop(dtype)
            congruent = (self._op in ("add", "multiply") and a.dtype.kind == "f" and dt.kind == "u" and
                         dt.itemsize == 8 and (initial is None or masked))
            # (a real sum in a complex dtype: sum converts each element as it reads it, NumPy's buffered loop, not a
            # whole-array cast first)
            # (or a float one from initial: through NumPy's buffer, 8192 elements at a time, B74)
            congruent = congruent or self._op == "add" and (a.dtype.kind in "biuf" and dt.kind == "c" and (initial is None or masked)
                                                             or initial is not None and a.dtype.kind in "fc" and dt.kind in "fc"
                                                             # (a real sum in float32 or float64: converted as read, in
                                                             # the operand's own order, NumPy's buffer, B1429)
                                                             or a.dtype.kind in "biuf" and dt in (float32, float64))
            if a.dtype is not dt and not congruent:
                # (accumulated in dtype, as NumPy's: the conversion is the reduction's, and its warning says so)
                old = _np._cast_label("reduce")
                try:
                    # (an extremum's operand converted in its own memory order, as NumPy's buffer holds it, B74)
                    if _fp_watch and self.identity is None and where is True and _narrows(a.dtype, dt) and (
                            initial is None or self._op in ("maximum", "minimum", "fmax", "fmin")):
                        if initial is None:
                            _fp_first(self, a, axis, dt)
                        a = _cast_quietly(a, dt)
                    else:
                        a = _cast_k(a, dt) if self._op in ("maximum", "minimum", "fmax", "fmin") else a.astype(dt)
                except NotImplementedError:
                    if not (self._op in ("add", "multiply") and where is True and a.dtype.kind in "iu" and dt.kind in "iu"
                            and a.dtype.itemsize == dt.itemsize == 8):
                        raise
                    # (int64 into uint64 or back, past 2**53, which the cast's array can't hold: a sum or product
                    # wraps alike in either, so computed in the operand's dtype from initial cast into it, the
                    # result cast into dtype, as a scalar where it is one (B74))
                    ini = _NoValue if initial is None else _scalar_cast(_pack(initial, dt), a.dtype)
                    r = self.reduce(a, axis, a.dtype, None, keepdims, None if first else ini, where)
                    return _scalar_cast(r, dt) if isinstance(r, generic) else asarray(r).astype(dt)
                finally:
                    _np._cast_label(old)
        if self._op in ("logical_and", "logical_or", "logical_xor") and a.dtype.kind in "cU":
            a = a != a.dtype.type()  # (a complex or string operand by its truth, as NumPy's loops read it)
        if self._op in _BOOL_OUT and self._op not in ("logical_and", "logical_or", "logical_xor") and a.dtype.kind != "b":
            # (a comparison's reduction needs its output in its operand's dtype: only bools have that loop, B74)
            raise TypeError("No loop matching the specified signature and casting was found for ufunc %s" % self.__name__)
        if self._op not in _REORDERABLE and len(_reduce_axes(a, axis)) > 1:
            raise ValueError("reduction operation '%s' is not reorderable, so at most one axis may be specified" % self.__name__)
        if where is not True and self._op in ("fmax", "fmin"):
            # (a masked fmax or fmin: nanmax's or nanmin's, a NaN skipped as fmax skips it, from initial, which a mask
            # needs, fmax having no identity (nanmax's ValueError, as NumPy's); an unmasked lane of NaN only gives
            # initial)
            from numpy import _nanfunctions as m
            return (m.nanmax if self._op == "fmax" else m.nanmin)(a, axis=axis, keepdims=keepdims, where=where, initial=initial)
        if self._op in ("fmax", "fmin") and a.dtype.kind in "biuf" and (a.dtype.kind != "f" or _FOLD[-1:] != ["binary"] and not _backwards(a)
                                                                and _builtins.all(a.strides[i] or a.shape[i] < 2 for i in _reduce_axes(a, axis))):
            # (fmax and fmin: the runtime's fold, nanmax's and nanmin's, a NaN skipped, the signed zeros of a tie as
            # NumPy's loops leave them (B74); from initial, in the input's dtype, or the first element. An operand
            # walked backwards or broadcast, whose ties NumPy's loops settle otherwise, is folded below as before)
            if initial is None and _builtins.any(a.shape[x] == 0 for x in _reduce_axes(a, axis)):
                raise ValueError("zero-size array to reduction operation %s which has no identity" % self.__name__)
            ini = None if initial is None else _pack(initial, a.dtype)
            return (_np.amax if self._op == "fmax" else _np.amin)(a, axis, keepdims, ini, True, not _FOLD or not _FOLD[-1])
        if (self._op in quick and not (dtype is not None and _wraps_in(self._op, dt))
                and (masked or lmasked or (initial is None and where is True)
                     or (initial is not None and where is True and self._op in ("add", "multiply", "maximum", "minimum")
                         and not (_int_reduce_initial(initial, dt if dtype is not None else int64 if a.dtype.kind == "b"
                                                      and self._op in ("add", "multiply") else a.dtype)
                                  and (self._op in ("maximum", "minimum") or _wide_int(_builtins.int(initial))
                                       or len(set(_reduce_axes(a, axis))) == a.ndim))))):
            # (a sum without an identity starts from its first element: a product's 1 changes nothing; a where= mask
            # goes to the functions that take it, #2088; initial too, converted to the result's dtype (B74))
            kw = {"initial": None} if first and self._op == "add" else {}
            if congruent:
                kw["dtype"] = dt
            if masked or lmasked:
                kw["where"] = where
            if initial is not None:
                if where is not True:
                    _where_mask(a, where, axis)  # (the mask before initial, B74)
                kw["initial"] = _pack(initial, dt if congruent and dt.kind in "fc" else a.dtype) if self._op in ("maximum", "minimum") or dtype is not None else initial
            try:
                r = quick[self._op](a, axis=axis, keepdims=keepdims, **kw)
            except NotImplementedError:
                # (a partial result past 2**53 the runtime's sum or product refuses: NumPy's loop from initial, below,
                # whose partial results differ (B74))
                if not (self._op in ("add", "multiply") and where is True and _int_reduce_initial(
                        initial, dt if dtype is not None else int64 if a.dtype.kind == "b" else a.dtype)):
                    raise
                r = None
            if r is not None and dtype is not None:
                # (sum promotes small ints to int64 and bools to int: the
                # accumulator is dtype, where an int sum wraps as it does
                # here, and a bool sum is True if any is)
                # (a scalar already of dt kept as it is: a wide int64 result past 2**53 never goes through array storage)
                if not (isinstance(r, generic) and r.dtype is dt):
                    r = asarray(r).astype(dt)
                    if r.ndim == 0:
                        r = r[()]
            if r is not None:
                return r
        if dtype is None and self._op in ("add", "multiply") and a.dtype.kind in "biu" and a.dtype.itemsize < 8:
            # (bools and small ints reduced in the default integer, as sum's (B74): int8 [127, 127] from 1 is 255)
            a = a.astype(uint64 if a.dtype.kind == "u" else int64)
        # (the loop's dtype from the operand's (B74); the start initial in it, or the identity, or the first element)
        if a.dtype.kind == "O" and initial is None and where is not True:
            _no_identity(a, axis, where, self.__name__)  # (an object reduction has no identity, B74)
        L = self._acc_loop(a.dtype, a.dtype)
        if L == uint64 and self._op == "bitwise_and" and initial is None and not first:
            # (its identity 2**64 - 1, beyond the runtime's uint64s: in int64, whose -1 it is)
            return asarray(self.reduce(a.astype(int64), axis, None, None, keepdims, _NoValue, where)).astype(uint64)[()]
        # (a where= mask, before initial (B74): a lane it leaves out takes no part)
        m = None if where is True else _where_mask(a, where, axis)
        if initial is not None:
            start = _pack(initial, L)
        elif not first and self.identity is not None and a.dtype.kind != "O":
            start = asarray(self.identity).astype(L)[()]
        else:
            start = None
        if m is not None and start is None:
            raise ValueError("reduction operation '%s' does not have an identity, so to use a where mask one has "
                             "to specify 'initial'" % self.__name__)
        axes = _reduce_axes(a, axis)
        if not axes:
            # (no axis to reduce (a 0-d operand, axis=()): each element alone, in the loop's dtype, from any start)
            acc = a.astype(L) if start is None else self(full(a.shape, start, L), a if m is None else _np.where3(m, a, array(1, a.dtype)))
            if m is not None:
                acc = _np.where3(m, acc, full(a.shape, start, L))
            acc = asarray(acc)
            return acc[()] if acc.ndim == 0 else acc
        nd, shp = a.ndim, a.shape
        # (the reduced axes brought to the front as one, in their order: a reorderable ufunc's several axes)
        k = len(axes)
        rest = tuple(a.shape[i] for i in range(nd) if i not in axes)
        n = 1
        for i in axes:
            n *= a.shape[i]
        a = moveaxis(a, axes, tuple(range(k))).reshape((n,) + rest)
        if m is not None:
            m = moveaxis(m, axes, tuple(range(k))).reshape((n,) + rest)
        if n == 0 and start is None:
            raise ValueError("zero-size array to reduction operation %s which has no identity" % self.__name__)
        if start is None:
            acc, i0 = asarray(a[0]).astype(L), 1  # (a new array, the first element's, CORR-904-1)
        elif (rest and m is None and n and isinstance(start, integer) and a.dtype == L
                and not -2 ** 53 <= _builtins.int(start) <= 2 ** 53):
            # (a start past 2**53, which no array holds, folded with the first lane as a Python int (master's way))
            acc, i0 = self(_builtins.int(start), a[0]), 1
        else:
            # (to a scalar, unmasked: from the start scalar itself, each step a scalar's arithmetic, exact for int64 and
            # uint64 past 2**53, which an array can't hold (master's loop))
            acc, i0 = (start if not rest and m is None and isinstance(start, generic) else full(rest, start, L)), 0
        one = None if m is None else array(1, dtype=a.dtype)
        if (isinstance(acc, generic) and L.kind in "iu" and L.itemsize == 8 and self._op in _WIDE_STEP
                and a.dtype.kind in "biu"):
            # (an int64 or uint64 scalar result from initial: each step in Python ints, wrapped as NumPy's loop wraps
            # them, silently; exact past 2**53, where the runtime's scalars refuse)
            v, step = _builtins.int(acc), self._wide_step(L)
            for i in range(i0, n):
                v = step(v, _builtins.int(a[i]))
            v = L.type(v % 2 ** 64 if L.kind == "u" else (v + 2 ** 63) % 2 ** 64 - 2 ** 63)
            return asarray(v).reshape((1,) * nd) if keepdims else v
        for i in range(i0, n):
            if m is None:
                acc = self(acc, a[i])
            else:
                # (a lane the mask leaves out: given 1, which raises and warns nothing, then dropped)
                acc = _np.where3(m[i], self(acc, _np.where3(m[i], a[i], one)), acc)
        if isinstance(acc, generic) and not keepdims:
            return acc  # (a scalar result as it is: an int64 or uint64 past 2**53 is no array's)
        acc = asarray(acc)
        if keepdims:
            return acc.reshape(tuple(1 if i in axes else shp[i] for i in range(nd)))
        return acc[()] if acc.ndim == 0 else acc

    def _wide_step(self, L):
        step = _WIDE_STEP[self._op]
        # (lcm(2**64 wrapped, 3) isn't 3 * 2**64 wrapped: each of its steps wraps)
        return step if self._op != "lcm" else lambda x, y: _builtins.int(_scalar_cast(step(x, y), L))

    def _lanes_ok(self, a, L, start):
        """whether _lanes_exact can take this reduction: an integer loop of add, multiply, maximum or minimum (or a
        bitwise one) over an integer or bool operand, from an integer initial"""
        return (self._op in _WIDE_STEP and L.kind in "iu" and asarray(a).dtype.kind in "biu"
                and isinstance(start, (_builtins.int, integer, bool_)))

    def _lanes_exact(self, a, axis, L, keepdims, start, where, out):
        """reduce into out lane by lane in Python ints, each element cast into the loop's dtype, the steps wrapped as
        the loop wraps them, each result cast into out as a C cast: NumPy's exact result where a partial one is past
        2**53, which the runtime's arrays can't hold, though out holds the result (B74). A lane where= leaves out
        takes no part"""
        A = asarray(a)
        red = tuple(_builtins.sorted(set(_reduce_axes(A, axis))))
        kept = [i for i in range(A.ndim) if i not in red]
        m = None if where is True else broadcast_to(asarray(_where_mask(A, where, axis)), A.shape)
        step = self._wide_step(L)
        vals = []
        for k in _itertools.product(*[range(A.shape[i]) for i in kept]):
            v = _builtins.int(start)
            for rr in _itertools.product(*[range(A.shape[i]) for i in red]):
                idx = [0] * A.ndim
                for i, x in zip(kept, k):
                    idx[i] = x
                for i, x in zip(red, rr):
                    idx[i] = x
                idx = tuple(idx)
                if m is not None and not m[idx]:
                    continue
                v = step(v, _builtins.int(_scalar_cast(_builtins.int(A[idx]), L)))
            val = _scalar_cast(_scalar_cast(v, L), out.dtype)
            if keepdims:
                oi = [0] * A.ndim
                for i, x in zip(kept, k):
                    oi[i] = x
                vals.append((tuple(oi), val))
            else:
                vals.append((tuple(k), val))
        # (every lane computed before out is written: a value out can't store (an int64 or uint64 past 2**53 that no
        # double holds exactly, as the runtime's arrays refuse) refused with out untouched, as before, never partly
        # written (Codex review of 4665afa9))
        exact = lambda x: _builtins.int(_builtins.float(_builtins.int(x))) == _builtins.int(x)
        if out.dtype.kind in "iu" and out.dtype.itemsize == 8 and not _builtins.all(exact(x) for _, x in vals):
            raise NotImplementedError("%s values beyond 2**53 are not supported yet" % out.dtype.name)
        for idx, val in vals:
            out[idx] = val
        return out

    def _two_steps(self, a, axis, out, keepdims, loop, via_loop=True):
        """NumPy's two steps into an out of another dtype (B74): the first element cast into out, the rest folded
        from it in the loop's dtype; None where that doesn't apply"""
        a = asarray(a)
        red = _reduce_axes(a, axis)
        if len(red) != 1 or a.shape[red[0]] == 0 or out.dtype == loop:
            return None
        ax = red[0]
        shape_k = tuple(1 if i == ax else d for i, d in enumerate(a.shape))
        if out.shape != (shape_k if keepdims else tuple(d for i, d in enumerate(a.shape) if i != ax)):
            return None
        sl = [slice(None)] * a.ndim
        sl[ax] = slice(0, 1)
        # (the first element cast into out: through the loop's dtype where dtype= gave it, as NumPy casts the operand
        # to it first; else straight from the operand's (a uint64 2**63 into an int32 out wraps to 0, silently, as
        # NumPy's and master's: TESTS review of 494f5ef3))
        # (into a private array of out's dtype, so out is written once, at the end: a reduction that raises leaves it
        # untouched, every byte (Codex review of 9d9ecd88))
        first_cast = empty(out.shape, dtype=out.dtype)
        _store_first(out, first_cast, (a[tuple(sl)].astype(loop) if via_loop else a[tuple(sl)]).reshape(out.shape))
        acc = first_cast.astype(loop).reshape(shape_k)
        for i in range(1, a.shape[ax]):
            sl[ax] = slice(i, i + 1)
            acc = self(acc, a[tuple(sl)].astype(loop))  # (each element converted to the loop's dtype first)
        _store(out, acc.reshape(out.shape), "reduce")
        return out

    def accumulate(self, a, axis=_omitted, dtype=_omitted, *args, **kw):
        if not args and not kw:
            return self._accumulate_args(a, axis, dtype)
        _positional_out("accumulate", args, kw)
        return self._accumulate_args(a, axis, dtype, *args, **kw)

    def _accumulate_args(self, a, axis=_omitted, dtype=_omitted, out=_omitted):
        if self.nin != 2:
            raise ValueError("accumulate only supported for binary functions")
        if (type(a) is not ndarray and not _np._no_override(a)) or \
                (out is not _omitted and out is not None and type(out) is not ndarray):
            r = _method_override(self, "accumulate", (a,), (("axis", axis), ("dtype", dtype), ("out", out)))
            if r is not _NOOVR:
                return r
        axis = 0 if axis is _omitted else axis
        dtype = None if dtype is _omitted else dtype
        if dtype is not None:
            _general_dtype(dtype)
        out = None if out is _omitted else out
        if _fp_watch:
            r, held = _np._fp_catch(lambda: self._accumulate(asarray(a), axis, dtype, None if out is Ellipsis else out))
            _np._fp_say(held)
        else:
            r = self._accumulate(asarray(a), axis, dtype, None if out is Ellipsis else out)
        return _reduction_result(a, r, out)

    def _accumulate(self, a, axis, dtype, out):
        if a.ndim == 0:
            raise TypeError("cannot accumulate on a scalar")
        # (one axis: its number, None or a tuple where that names one)
        if axis is None and a.ndim == 1:
            axis = 0
        elif axis is None or isinstance(axis, tuple) and len(axis) != 1:
            raise ValueError("accumulate does not allow multiple axes")
        elif isinstance(axis, tuple):
            axis = axis[0]
        if self._op == "add" and _np.is_text(a):
            self._no_str_fold(a, out, "accumulate")
        if a.dtype.kind == "O" or (dtype is not None and _dtype_of(dtype).kind == "O") or (out is not None and _one_out(out).dtype.kind == "O"):
            from numpy._object_loops import accumulate
            r = accumulate(self, a, axis, dtype, out)
            if r is not NotImplemented:
                return r
        if out is not None:
            # (computed in dtype if given, else in the loop both the input's and out's dtypes convert to, as NumPy's: a
            # float array into an int out accumulates in float, each result cast into out; an invalid conversion
            # warns "... in cast", then "... in accumulate")
            out = _one_out(out)
            if self._op in _BOOL_OUT and self._op not in ("logical_or", "logical_and", "logical_xor") and a.dtype.kind != "b":
                # (a comparison's bool output is not its operands' dtype: NumPy's refusal, out untouched)
                # (NumPy's: into a bool out, no loop of (bool, the input's dtype); into another, none of its dtype)
                if out.dtype.kind != "b":
                    raise TypeError("No loop matching the specified signature and casting was found for ufunc %s" % self.__name__)
                raise _UFuncTypeError("ufunc '%s' did not contain a loop with signature matching types (%s, %s) -> None"
                                      % (self.__name__, _dtype_class(out.dtype), _dtype_class(a.dtype)))
            # (the loop NumPy resolves from out's dtype and the input's, no value computed: logical_or's bool one into a
            # bool out from ints, true_divide's float one into an int out; none, bitwise_or's into a float out, its
            # TypeError, out untouched)
            # (a logical ufunc's loop is bool whatever out's dtype: its own, the results converted into out)
            dt_in = (dtype if dtype is not None else None if self._op in ("logical_or", "logical_and", "logical_xor")
                     else self._acc_loop(out.dtype, a.dtype))
            narrow = _fp_watch and _narrows(_dtype_of(dt_in), out.dtype) if dt_in is not None else False
            if narrow:
                # (cast into out element by element: NumPy reports the casts' errors, and loses the operation's own)
                r, found = _np._fp_catch(lambda: asarray(self.accumulate(a, axis, dt_in)))
            else:
                r = asarray(self.accumulate(a, axis, dt_in))
            if r.shape != out.shape:
                raise ValueError("provided out is the wrong size for the accumulation.")
            if narrow:
                _np._fp_say([e for e in found if e[1] == "cast"])
            _store(out, r, "cast")
            _store(out, r, "accumulate")
            return out
        if dtype is not None:
            dt = self._loop(dtype)
            if a.dtype is not dt:
                a = a.astype(dt)  # (accumulated in dtype, as NumPy's)
        if self._op == "add":
            return _cumsum0(a, axis=axis, dtype=dtype)
        if self._op == "multiply" and not (dtype is not None and _wraps_in(self._op, dt)):
            return _cumprod0(a, axis=axis, dtype=dtype)
        # (the loop resolved first, as NumPy's, from the dtypes, no value computed: the ufunc's result dtype for the
        # operand's (logical_or's bool for an int array), a loop it doesn't have refused even for one element or none;
        # a comparison's, whose bool output is not its operands' dtype, refused but for bools; the first element cast
        # to it)
        if self._op in _BOOL_OUT and self._op not in ("logical_or", "logical_and", "logical_xor") and a.dtype.kind != "b":
            # (a fresh NumPy's refusal; only after an out= call does its loop cache make it a UFuncTypeError)
            raise TypeError("No loop matching the specified signature and casting was found for ufunc %s" % self.__name__)
        rdt = self._acc_loop(a.dtype, a.dtype)
        if a.shape[axis] == 0:
            return zeros(a.shape, rdt)  # (empty, of the loop's dtype and the operand's shape)
        if _fp_watch:
            with errstate(all="ignore"):
                r = self._accumulate(a, axis, dtype, out)
            x, y = moveaxis(a, axis, 0), moveaxis(r, axis, 0)
            _np._fp_check(self._op, "accumulate", [y[:-1], x[1:].astype(rdt)], y[1:])
            return r
        a = moveaxis(a, axis, 0)
        res = []
        acc = None
        for i in range(a.shape[0]):
            acc = a[i].astype(rdt) if acc is None else self(acc, a[i])
            res.append(acc)
        return moveaxis(array(res, dtype=rdt), 0, axis)

    def reduceat(self, array, indices, axis=_omitted, dtype=_omitted, out=_omitted):
        from numpy._manip import _reduceat
        return _reduceat(self, array, indices, axis, dtype, out)

    def _acc_loop(self, dt1, dt2):
        """accumulate's loop dtype for operands of dt1 and dt2, as NumPy resolves it, no value computed: the ufunc's on
        empty operands (bools as _bool_loop takes them), its TypeError where it has none; a complex maximum, minimum,
        fmax or fmin's the promoted dtype, an empty or one-element accumulation needing no operation"""
        if self._op in ("maximum", "minimum", "fmax", "fmin"):
            dt = result_type(dt1, dt2)
            if dt.kind == "c":
                return dt
        return self._result_dtype(self._bool_loop((empty((0,), dt1), empty((0,), dt2))))

    def outer(self, A, B, **kw):
        if self.nin != 2:
            raise ValueError("outer product only supported for binary functions")
        A, B = asarray(A), asarray(B)
        return self(A.reshape(A.shape + (1,) * B.ndim), B, **kw)

    def at(self, a, indices, b=None, /):
        """Unbuffered in place operation on a at indices: a repeated index
        is operated on as many times, in order (np.add.at(a, [0, 0], 1) adds
        2). The result is cast to a's dtype, as NumPy's."""
        if not isinstance(a, ndarray):
            raise TypeError("first operand must be array")
        if self.nin == 1 and b is not None:
            raise ValueError("second operand provided when ufunc is unary")
        if self.nin == 2 and b is None:
            raise ValueError("second operand needed for ufunc")
        # (the flat positions that a[indices] selects, in its order and shape;
        # an empty list selects none)
        if isinstance(indices, list) and not indices:
            indices = asarray([], dtype=intp)
        pos = asarray(arange(a.size).reshape(a.shape)[indices])
        if b is not None:
            try:
                b = broadcast_to(asarray(b), pos.shape)
            except ValueError:
                raise ValueError("array is not broadcastable to correct shape") from None
            # (a copy: b may be a view of a, and NumPy takes its values
            # before a changes)
            bs = b.ravel().copy()
        if b is not None and not pos.size and "O" not in (a.dtype.char, b.dtype.char):
            self(empty((0,), a.dtype), empty((0,), b.dtype))  # (its loop is asked for, for no element too)
        if a.dtype.kind == "O" or (b is not None and b.dtype.kind == "O"):
            from numpy._object_loops import at
            _out_writeable(a)
            return at(self, a, pos.ravel(), None if b is None else bs)
        if _fp_watch and self._op not in _FP_QUIET:
            # (its errors once, after every element. Only a loop of one dtype over a 1-D array, indexed by integers or
            # booleans, is named by the ufunc)
            one = indices[0] if isinstance(indices, tuple) and len(indices) == 1 else indices
            fast = a.ndim == 1 and not (one is None or one is Ellipsis or isinstance(one, (slice, tuple)))
            own = (fast and self.nin == 2 and b.dtype is a.dtype and
                   (self._op in ("add", "subtract", "multiply") or a.dtype.kind in "fiu" and self._op == "floor_divide"
                    or a.dtype.kind == "f" and self._op == "true_divide"))
            # (NumPy's indexed maximum and minimum compare a NaN: an invalid value, though none elsewhere)
            nans = (a.ndim == 1 and self._op in ("maximum", "minimum") and a.dtype.kind == "f" and b.dtype is a.dtype and fast
                    and _builtins.bool(isnan(bs).any() or isnan(a.reshape(-1)[pos]).any()))
            _, held = _np._fp_catch(lambda: self._at_each(a, pos, None if b is None else bs))
            if nans:
                _fp_report(self.__name__, invalid=True)
            _np._fp_say([(k, self.__name__ if own else "at") for k, _ in held])
        else:
            self._at_each(a, pos, None if b is None else bs)

    def _at_each(self, a, pos, bs):
        shape = a.shape
        for k, p in enumerate(pos.ravel().tolist()):
            # (the flat position's index in a, C order)
            i = []
            for n in reversed(shape):
                p, c = _builtins.divmod(p, n)
                i.append(c)
            i = tuple(reversed(i))
            r = self(a[i]) if self.nin == 1 else self(a[i], bs[k])
            a[i] = asarray(r).astype(a.dtype)[()]


_BINARY = ["add", "subtract", "multiply", "true_divide", "floor_divide", "remainder", "fmod", "power",
           "maximum", "minimum", "fmax", "fmin", "arctan2", "hypot", "copysign", "logaddexp", "logaddexp2",
           "equal", "not_equal", "less", "less_equal", "greater", "greater_equal",
           "logical_and", "logical_or", "logical_xor", "bitwise_and", "bitwise_or", "bitwise_xor",
           "left_shift", "right_shift", "gcd", "lcm"]
_UNARY = ["negative", "positive", "absolute", "sign", "square", "sqrt", "cbrt", "exp", "exp2", "expm1",
          "log", "log2", "log10", "log1p", "sin", "cos", "tan", "arcsin", "arccos", "arctan", "sinh",
          "cosh", "tanh", "arcsinh", "arccosh", "arctanh", "deg2rad", "rad2deg", "floor", "ceil",
          "trunc", "rint", "reciprocal", "isnan", "isinf", "isfinite", "signbit", "logical_not", "invert"]
# (the reductions whose order NumPy may change: several axes at once; any other's, one axis at most)
_REORDERABLE = frozenset(["add", "multiply", "maximum", "minimum", "fmax", "fmin", "logical_and", "logical_or",
                          "logical_xor", "bitwise_and", "bitwise_or", "bitwise_xor", "hypot", "logaddexp", "logaddexp2", "gcd"])
# (NumPy's identities: a reduction starts from its identity, in the loop's dtype, where no initial is given (hypot's
# of [-3.] is 3.0), and an empty one gives it)
_IDENTITY = {"add": 0, "multiply": 1, "logical_or": False, "logical_and": True, "logical_xor": False, "bitwise_or": 0,
             "bitwise_and": -1, "bitwise_xor": 0, "hypot": 0, "logaddexp": -inf, "logaddexp2": -inf, "gcd": 0}
# NumPy's __array_ufunc__ override protocol (NEP 13), for ufunc calls and their methods: an operand or output whose type
# defines __array_ufunc__ takes the operation, (ufunc, method, *inputs, **kwargs), the inputs positional and every other
# argument given as a keyword (out= always a tuple). Overriding types are asked in order of appearance, inputs then
# outputs, a subclass before its superclass; the first result not NotImplemented is the answer, and all NotImplemented
# is NumPy's TypeError. __array_ufunc__ = None refuses ufuncs. Whether any operand overrides is one native call,
# _np._no_override (an ndarray, a Python or NumPy scalar or a list is answered without a type lookup).
_NDARRAY_AU = getattr(ndarray, "__array_ufunc__", None)


_NOOVR = object()  # (no operand overrides: the call goes on, an override's own return value never mistaken for it)
_UFUNC_KW = frozenset(["out", "where", "axes", "axis", "keepdims", "casting", "order", "dtype", "subok", "signature"])


def _overriders(args):
    # (the operands whose type defines __array_ufunc__, one per type, in order of appearance; None refuses ufuncs)
    found = None
    for x in args:
        t = type(x)
        if t is ndarray:
            continue
        au = getattr(t, "__array_ufunc__", _NoValue)
        if au is _NoValue or (au is _NDARRAY_AU and au is not None):
            continue
        if au is None:
            raise TypeError("operand '%s' does not support ufuncs (__array_ufunc__=None)" % t.__name__)
        if found is None:
            found = []
        elif _builtins.any(type(y) is t for y in found):
            continue
        found.append(x)
    return found


def _dispatch(uf, method, inputs, kw, found):
    # (NumPy's order: left to right, an operand skipped where one to its right is an instance of a subclass of its
    # type; each asked by its type's hook, the operand first)
    # (one that was asked and refused no longer holds back the class it derives from: after it the search begins again)
    left = list(found)
    while left:
        i = 0
        while _builtins.any(type(y) is not type(left[i]) and isinstance(y, type(left[i])) for y in left[i + 1:]):
            i += 1
        x = left.pop(i)
        t = type(x)
        r = getattr(t, "__array_ufunc__")(x, uf, method, *inputs, **kw)
        if r is not NotImplemented:
            return r
    args = [repr(a) for a in inputs] + ["%s=%r" % (k, v) for k, v in kw.items()]
    named = tuple(inputs) + tuple(kw.get("out") or ())
    raise TypeError("operand type(s) all returned NotImplemented from __array_ufunc__(%r, %r, %s): %s"
                    % (uf, method, ", ".join(args), ", ".join("'%s'" % type(a).__name__ for a in named)))


def _outs(out):
    # (out= as NumPy hands it to an override: a tuple, or nothing where it is None, all None or ...; _NOOVR where it
    # is invalid, so that the call's own checks refuse it)
    if out is _omitted or out is None or out is Ellipsis:
        return ()
    if type(out) is tuple:
        if not out:
            return _NOOVR
        return () if _builtins.all(o is None for o in out) else out
    return (out,)


def _call_override(uf, args, out, dtype, where, casting, signature, kw):
    # (__call__'s override: _NOOVR where no operand, output or where= overrides, or the call is invalid, so that the
    # call goes on and its own checks refuse it)
    if "sig" in kw:
        if signature is not _omitted:
            return _NOOVR
        kw = dict(kw)
        signature = kw.pop("sig")
    if not (uf.nin <= len(args) <= uf.nin + 1) or (len(args) > uf.nin and out is not _omitted) or \
            (dtype is not _omitted and signature is not _omitted) or not _UFUNC_KW.issuperset(kw):
        return _NOOVR
    inputs = args[:uf.nin]
    outs = args[uf.nin:] if len(args) > uf.nin else _outs(out)
    if outs is _NOOVR:
        return _NOOVR
    if len(args) > uf.nin and outs[0] is None:
        outs = ()
    found = _overriders(inputs + tuple(outs) + ((where,) if where is not _omitted else ()))
    if not found:
        return _NOOVR
    kwargs = {}
    if outs:
        kwargs["out"] = tuple(outs)
    for k, v in (("dtype", dtype), ("where", where), ("casting", casting), ("signature", signature)):
        if v is not _omitted:
            kwargs[k] = v
    kwargs.update(kw)
    return _dispatch(uf, "__call__", inputs, kwargs, found)


def _method_override(uf, method, inputs, given):
    # (a method's override: given, (name, value) pairs of its other arguments, those not omitted passed as keywords;
    # _NOOVR where nothing overrides or the method doesn't apply (a unary ufunc's reduce, an at without its values),
    # so that its own checks answer)
    if (method in ("reduce", "accumulate", "outer") and uf.nin != 2) or (method == "outer" and len(inputs) != 2) or \
            (method == "at" and len(inputs) != uf.nin + 1):
        return _NOOVR
    kwargs = {}
    for k, v in given:
        if v is not _omitted and v is not _NoValue:
            kwargs[k] = v
    if method == "at" and kwargs:
        return _NOOVR
    if "out" in kwargs:
        outs = _outs(kwargs.pop("out"))
        if outs is _NOOVR or len(outs) > 1:
            return _NOOVR
        if outs:
            kwargs["out"] = outs
    w = kwargs.get("where")
    found = _overriders(tuple(inputs) + tuple(kwargs.get("out") or ()) + ((w,) if "where" in kwargs else ()))
    if not found:
        return _NOOVR
    return _dispatch(uf, method, inputs, kwargs, found)


def _function_override(uf, inputs, subok):
    # (a ufunc written here as a function, gcd say: its operands' override, NEP 13; _NOOVR where there is none)
    if _np._no_override(*inputs):
        return _NOOVR
    found = _overriders(inputs)
    return _dispatch(uf, "__call__", inputs, {} if subok is _omitted else {"subok": subok}, found) if found else _NOOVR


def _with_override(impl, overridden):
    # (outer and at keep their own signatures (the Core API's); overridden(self, ...) answers the override first)
    f = overridden
    f.__name__ = f.__qualname__ = impl.__name__
    f.__doc__ = impl.__doc__
    setattr(ufunc, impl.__name__, f)


_ufunc_outer, _ufunc_at = ufunc.outer, ufunc.at


def _outer(self, A, B, **kw):
    if not (_np._no_override(A, B) and _np._no_override(*kw.values())):
        r = _method_override(self, "outer", (A, B), tuple(kw.items()))
        if r is not _NOOVR:
            return r
    return _ufunc_outer(self, A, B, **kw)


def _at(self, a, indices, b=None, /):
    if not _np._no_override(a, indices, b):
        r = _method_override(self, "at", (a, indices) if b is None else (a, indices, b), ())
        if r is not _NOOVR:
            return r
    return _ufunc_at(self, a, indices, b)


_with_override(_ufunc_outer, _outer)
_with_override(_ufunc_at, _at)

for _name in _BINARY:
    _g[_name] = ufunc(_name, 2, identity=_IDENTITY.get(_name))
for _name in _UNARY:
    _g[_name] = ufunc(_name, 1)
divide = true_divide
true_divide.__name__ = "divide"  # (NumPy's true_divide is divide, by that name; its loop stays true_divide)
mod = remainder
abs = absolute
fabs = ufunc("fabs", 1)
degrees, radians = ufunc("degrees", 1, "rad2deg"), ufunc("radians", 1, "deg2rad")
bitwise_not = bitwise_invert = invert
pow = power
acos, asin, atan, atan2 = arccos, arcsin, arctan, arctan2
acosh, asinh, atanh = arccosh, arcsinh, arctanh


def _default_operands(args):
    """The operands of a call whose loop _default_loop selects, each converted once, before the selection reads it
    and the loop computes it (an object whose __array__ gives a new value at each call gives one): an exact Python
    bool, int, float or complex kept, weak (NEP 50); an ndarray or NumPy scalar as it is; anything else an array,
    strong, a subclass of int, float or complex among them (an IntEnum is an int64, not weak), as NumPy takes it
    (#14703, #14704)"""
    return tuple(x if type(x) in (_builtins.bool, _builtins.int, _builtins.float, _builtins.complex)
                 or isinstance(x, (ndarray, generic)) else asarray(x) for x in args)


def _default_admit(name, args, dt):
    """_default_operands' operands admitted to the loop of dtype dt (_admit, same_kind casting) as (array, dtype)
    pairs; a Python int going to a float or complex loop converted as float() or complex() converts it, never
    through int64, so one past 2**53 is the float nearest it and one past float64's range float()'s OverflowError,
    as NumPy's; a finite one past float32's range going to a float32 loop NumPy's overflow in cast, under np.errstate,
    which _admit's cast reports, once (#14674) (#14703, #14704)"""
    if dt.kind in "fc":
        conv = _builtins.float if dt.kind == "f" else _builtins.complex
        args = tuple(conv(x) if type(x) is _builtins.int else x for x in args)
    return ufunc(name, 2)._admit(args, [dt, dt], "same_kind")


def float_power(x, y, *, subok=_omitted):
    _check_subok(subok)
    r = _function_override(float_power, (x, y), subok)
    if r is not _NOOVR:
        return r
    return _ufunc_result(float_power, (x, y), _float_power(x, y), subok)


def _float_power(x, y):
    """x ** y elementwise in the loop NumPy selects, float64 or complex128 (#14617): an operand of a complex dtype
    or a Python complex computes in complex128 (float_power(1j, 1j) is exp(-pi/2), float_power([2+0j], 0.5) a
    complex128 array), anything else in float64; operands that are all 0-d give a NumPy scalar. Its loops (dd->d,
    gg->g, DD->D, GG->G) and their selection are numpy._ufunc_loops', imported at its first call"""
    from numpy._ufunc_loops import _LOOP_NAMES, _default_loop
    x, y = _default_operands((x, y))
    if _np.object_int(x, True) or _np.object_int(y, True):
        x, y = asarray(x), asarray(y)
    loop = _default_loop("float_power", "float_power", (x, y))
    if loop is None:
        if _builtins.any(asarray(v).dtype.kind == "O" for v in (x, y)):
            from numpy._object_loops import unsupported
            unsupported("float_power")
        return power(_floats(x), y)  # (a string operand: as before)
    dt = _dtype_of(_LOOP_NAMES[loop[2]])
    pairs = _default_admit("float_power", (x, y), dt)
    xs = [asarray(a).astype(t) for a, t in pairs]
    if _fp_watch:
        with errstate(all="ignore"):
            r = asarray(power(*xs))
        _np._fp_check("float_power", "float_power", xs, r)
    else:
        r = asarray(power(*xs))
    return r[()] if r.ndim == 0 else r


def conjugate(x, *, subok=_omitted):
    _check_subok(subok)
    r = _function_override(conjugate, (x,), subok)
    if r is not _NOOVR:
        return r
    return _ufunc_result(conjugate, (x,), _conjugate(x), subok)


def _conjugate(x):
    # (the ufunc has no bool loop: a bool operand (a list of bools too) computes in int8, as NumPy's; the method
    # keeps bool)
    x = asarray(x)
    if x.dtype.kind == "b":
        x = x.astype(int8)
    result = x.astype(x.dtype.name) if x.dtype.kind in "iuf" else x.conj()
    return result if x.ndim or x.dtype.kind == "O" else result[()]


conj = conjugate


def real(val):
    try:
        return val.real
    except AttributeError:
        return asanyarray(val).real


def imag(val):
    try:
        return val.imag
    except AttributeError:
        return asanyarray(val).imag


def angle(z, deg=False):
    z = asarray(z)
    a = arctan2(z.imag, z.real)
    return rad2deg(a) if deg else a


def real_if_close(a, tol=100):
    """a's real part when every imaginary part is below tol (in machine epsilons of a's dtype when tol > 1), as
    NumPy's; a itself otherwise, and for a real a."""
    a = asanyarray(a)
    if a.dtype.kind != "c":
        return a
    if tol > 1:
        tol = finfo(a.dtype).eps * tol
    if _all0(absolute(a.imag) < tol):
        a = a.real
    return a


def iscomplexobj(x):
    return asarray(x).dtype.kind == "c"


def isrealobj(x):
    return not iscomplexobj(x)


def _round_digits(decimals):
    # NumPy takes a C int, through the index protocol and then a C long.
    d = _index(decimals)
    if not -(2**63) <= d < 2**63:
        raise OverflowError("Python int too large to convert to C long")
    if d < -(2**31):
        raise OverflowError("signed integer is less than minimum")
    if d >= 2**31:
        raise OverflowError("signed integer is greater than maximum")
    return d


def _round_scale(places):
    # NumPy forms the power by successive double multiplications, and uses
    # infinity once the scale overflows. Exponentiation rounds differently.
    scale = 1.0
    while places and _math.isfinite(scale):
        scale *= 10.0
        places -= 1
    return scale


def _around0(a, decimals=0, out=None):
    # (a plain int within a C int is its own value: _round_digits' checks all pass)
    if _type(decimals) is not _builtins.int or not -2147483648 <= decimals < 2147483648:
        decimals = _round_digits(decimals)
    if _type(a) is not ndarray:
        a = asarray(a)
    if out is not None:
        return _around_out(a, decimals, out)
    dt = a.dtype
    if dt.kind in "iub" and decimals >= 0:
        return a.copy() if a.ndim else a[()]
    r = _round_float(a, decimals)
    if dt.kind in "iu" or (decimals and not dt.isnative):
        r = r.astype(dt)  # (an integer array stays one, and a byte-swapped one except at 0 decimals, as in NumPy)
    return r if a.ndim else r[()]


def around(a, decimals=0, out=None):
    if _type(a) is not ndarray and _own(a):
        r = _wrapfunc(a, "round", decimals=decimals, out=out)
        if r is not _NOMETHOD:
            return r
    return _method_result(a, _around0(a, decimals, out))


def _round_float(a, decimals):
    if a.dtype.kind == "c":
        result = empty_like(a)
        result.real[...] = _round_float(a.real, decimals)
        result.imag[...] = _round_float(a.imag, decimals)
        return result
    if decimals == 0:
        return rint(a)
    f = _round_scale(abs(decimals))
    if decimals < 0:
        return rint(a / f) * f
    return rint(a * f) / f


def _around_out(a, decimals, out):
    # (the result written into out, which is returned, as NumPy's PyArray_Round: the same shape; an integer array with
    # decimals >= 0 copied into out under same_kind; anything else rounded through out by the ufuncs themselves, rint
    # alone for decimals 0, else multiply (or divide, for decimals < 0) by the power of ten into out, rint in place, and
    # the inverse in place, so each stage's out= check and cast is the ufunc's own: a refused stage is a UFuncTypeError
    # naming that ufunc, and a narrower out rounds by its own precision between stages. A complex array's real parts are
    # rounded into out first, then its imaginary parts)
    if not isinstance(out, ndarray):
        raise TypeError("output must be an array")
    if tuple(out.shape) != tuple(a.shape):
        raise ValueError("invalid output shape")
    sk, ok = a.dtype.kind, out.dtype.kind
    if sk == "c":
        if ok != "c":
            _around_out(a.real, decimals, out)
            raise TypeError("Cannot set imaginary part of non-complex array.")
        wide = result_type(a.dtype, out.dtype)
        if wide != out.dtype:
            # (into a narrower complex out NumPy rounds each part by out's precision between stages; not implemented)
            raise NotImplementedError(f"np.round of a {a.dtype} array into a narrower {out.dtype} out is not supported")
        out[...] = _round_float(a.astype(wide), decimals)
        return out
    if sk in "iu":
        if decimals >= 0:
            if not _can_cast_rule(a.dtype, out.dtype, "same_kind"):
                raise TypeError(f"Cannot cast array data from {a.dtype!r} to {out.dtype!r} according to the rule 'same_kind'")
            out[...] = a
            return out
        if ok == "c":
            # (an integer's quotient by a power of ten, rounded and multiplied back, is exact in float64 here, as NumPy's
            # stages give it through a complex out)
            out[...] = _round_float(a.astype("float64"), decimals)
            return out
    if ok == "c":
        # (NumPy rounds such a value as a complex number, with complex
        # division's rounding; not implemented: refused, not answered)
        raise NotImplementedError("np.round of a real array into a complex out is not supported")
    if decimals == 0:
        if sk == "b":
            # (NumPy's rint of a bool array runs in float16, which Sagebrush doesn't have: its refusal is that loop's,
            # and an allowed out takes the same values, 0 and 1, exactly)
            if ok != "f":
                raise _UFuncTypeError("Cannot cast ufunc 'rint' output from dtype('float16') to %r with casting rule 'same_kind'" % (out.dtype,))
            out[...] = a.astype("float64")
            return out
        rint(a, out=out)
        return out
    f = _round_scale(abs(decimals))
    first, last = (multiply, true_divide) if decimals > 0 else (true_divide, multiply)
    first(a, f, out=out)
    rint(out, out=out)
    last(out, f, out=out)
    return out


round = around
round_ = _removed_alias(around, "round_", "np.round")


def _object_bound(x):
    """whether a bound of clip's makes its loop one of objects"""
    if type(x) is _builtins.int:
        return not -9223372036854775808 <= x < 9223372036854775808 and _np.object_int(x, True)
    if isinstance(x, ndarray):
        return x.dtype.kind == "O"
    return not isinstance(x, (generic, _builtins.int, _builtins.float, _builtins.complex, _builtins.str)) and asarray(x).dtype.kind == "O"


def _clip_complex(x, lo, hi):
    # (NumPy's complex clip: by the real part, then the imaginary part, plain comparisons, so that of the operands only
    # x's NaN is passed on whatever the bounds are: np.maximum and np.minimum pass on a bound's too)
    dt = result_type(x, lo, hi)
    x, lo, hi = [asarray(v).astype(dt) for v in (x, lo, hi)]

    def pick(v, w, before):
        keep = isnan(v) | before(v.real, w.real) | ((v.real == w.real) & before(v.imag, w.imag))
        return _np.where3(asarray(keep), v, w)
    return asarray(pick(asarray(pick(x, lo, greater)), hi, less))[()]


def _array_bound(x):
    t = type(x)
    return t not in _NO_HOOK and not isinstance(x, (ndarray, generic, str, bytes)) and (
        isinstance(x, (list, tuple, range, _builtins.memoryview)) or hasattr(t, "__buffer__")
        or _builtins.any(c.__module__ == "array" and c.__name__ == "array" for c in t.__mro__)
        or hasattr(t, "__array__") and not hasattr(t, "__array_ufunc__") and not hasattr(t, "__array_priority__"))


def clip(a, a_min=_NoValue, a_max=_NoValue, out=None, *, min=_NoValue, max=_NoValue, **kw):
    if a_min is _NoValue and a_max is _NoValue:
        a_min, a_max = None if min is _NoValue else min, None if max is _NoValue else max
    elif a_min is _NoValue:
        raise TypeError("clip() missing 1 required positional argument: 'a_min'")
    elif a_max is _NoValue:
        raise TypeError("clip() missing 1 required positional argument: 'a_max'")
    elif min is not _NoValue or max is not _NoValue:
        raise ValueError("Passing `min` or `max` keyword argument when `a_min` and `a_max` are provided is forbidden.")
    # (NumPy's _wrapfunc: an object with its own clip method, such as a pandas Series or DataFrame, clips itself,
    # its labels lined up, the other keywords passed on; a TypeError from it falls back to the array's clip)
    if not isinstance(a, (ndarray, generic)):
        bound = getattr(a, "clip", None)
        if bound is not None:
            try:
                return bound(a_min, a_max, out=out, **kw)
            except TypeError:
                pass
    for k in kw:
        if k not in _UFUNC_KW and k != "sig":
            # (NumPy's words: its method hands the bounds to these ufuncs)
            raise TypeError("%s() got an unexpected keyword argument %r" % (
                "maximum" if a_max is None else "minimum" if a_min is None else "clip", k))
    if type(out) in (tuple, list):
        if type(out) is tuple and len(out) == 1 and out[0] is Ellipsis:
            raise TypeError("must use `...` as `out=...` and not per-operand/in a tuple")
        out = None if type(out) is tuple and len(out) == 1 and out[0] is None else _one_out(out)
    where = kw.get("where", True)
    if where is not True and not (type(where) is ndarray and where.dtype == bool_):
        # (first, as NumPy's: the mask an array converts to by the safe rule, or each item's own truth)
        where = _where_mask(None, where, None)
    casting = kw.get("casting", "same_kind")
    if casting not in _CASTINGS:
        raise ValueError("casting must be one of 'no', 'equiv', 'safe', 'same_kind', 'unsafe' (got %r)" % (casting,))
    if kw:
        _general_dtype(kw.get("dtype"))
    # (strings refused: NumPy has no clip loop for them, even with no bounds)
    r = a if type(a) is ndarray else asarray(a)
    kind = r.dtype.kind
    if kind in "iu" and (_type(a_min) is _builtins.int or _type(a_max) is _builtins.int):
        # (a Python int at or past the end of the array's own range is no bound, never an error, as NumPy's)
        bits = 8 * r.dtype.itemsize - (kind == "i")
        if _type(a_min) is _builtins.int and a_min <= (-(1 << bits) if kind == "i" else 0):
            a_min = None
        if _type(a_max) is _builtins.int and a_max >= (1 << bits) - 1:
            a_max = None
    if kind == "O" or kw and kw.get("dtype") is object or \
            not (a_min is None or type(a_min) is float or type(a_min) is int and -4611686018427387904 < a_min < 4611686018427387904) and _object_bound(a_min) or \
            not (a_max is None or type(a_max) is float or type(a_max) is int and -4611686018427387904 < a_max < 4611686018427387904) and _object_bound(a_max):
        if kw.get("dtype") is None or _dtype_of(kw["dtype"]).kind == "O":
            from numpy._object_loops import clip
            return clip(a, r, a_min, a_max, None if out is None else _ufunc_out(out), where, casting, kw.get("order") or "K")
        if casting != "unsafe":
            raise _UFuncTypeError("Cannot cast ufunc 'clip' input 0 from dtype('O') to %r with casting rule '%s'" % (_dtype_of(kw["dtype"]), casting))
        r = r.astype(kw["dtype"])
        kind = r.dtype.kind
    if kind not in "biufc":
        r = _np.numeric(r)
    rk = r.dtype.kind
    # (a sequence, a buffer or an array-protocol object is its array, with that array's dtype)
    a_min, a_max = [asarray(x) if _array_bound(x) else x for x in (a_min, a_max)]
    dt = None
    # (the usual rule lets every operand into the type found for them: only another one has to be asked)
    strict = casting != "same_kind"
    if kw.get("dtype") is not None or a_min is None and a_max is None or strict and (a_min is None or a_max is None):
        rest = dict((k, v) for k, v in kw.items() if k not in ("min", "max"))
        if a_min is None or a_max is None:
            # (NumPy's clip with one bound is maximum or minimum itself, with none positive, their dtype= and all)
            if where is not True:
                rest["where"] = where
            f, args = (positive, (r,)) if a_min is a_max else (minimum, (r, a_max)) if a_min is None else (maximum, (r, a_min))
            return _method_result(a, f(*args, out=out, **rest))
        dt = _dtype_of(kw["dtype"])
        if dt.kind not in "biufc":
            raise NotImplementedError("clip with dtype=%s is not supported yet" % dt)
    elif a_min is not None and a_max is not None and (strict or rk == "c" or not (
            _type(a_min) is _type(a_max) and (_type(a_min) is _builtins.float and rk in "iuf"
                                              or _type(a_min) is _builtins.int and rk in "iuf"
                                              or _type(a_min) is ndarray and r.dtype is a_min.dtype is a_max.dtype))):
        # (but for bounds that leave the array's type as it is, or make integers float64 each by itself)
        dt = result_type(r, a_min, a_max)
    if dt is not None and (strict or dt != r.dtype or kw.get("dtype") is not None) and dt.kind in "biufc":
        # (one loop for the three operands, dtype='s or their common type's, each cast to it first: a bound isn't
        # checked against, or rounded to, the type the array and the other bound have between them)
        try:
            r, a_min, a_max = [asarray(x).astype(d) for x, d in ufunc("clip", 2)._admit((r, a_min, a_max), dt, casting)]
        except NotImplementedError:  # (an integer past 2**53, which an array here doesn't hold)
            if kw.get("dtype") is not None:
                raise
    # Two-sided float clip keeps the input on equality (including its zero sign) where each bound is one value; with an
    # array of bounds the bound's zero is taken, as by the real maximum/minimum's ties below, also for one-sided clip.
    if a_min is not None and a_max is not None and r.dtype.kind == "f" and getattr(a_min, "size", 1) == 1 == getattr(a_max, "size", 1):
        r = minimum(a_max, maximum(a_min, r))
    elif dt is not None and dt.kind == "c":
        r = _clip_complex(r, a_min, a_max)
    else:
        if a_min is not None:
            r = maximum(r, a_min)
        if a_max is not None:
            r = minimum(r, a_max)
    # (NumPy's clip with one bound is maximum or minimum, and its warning and refusal name that ufunc)
    name = "clip" if a_min is not None and a_max is not None else "maximum" if a_min is not None else "minimum"
    # (out= takes the result's dtype only under the casting rule, as NumPy's clip ufunc's output; min and max don't warn)
    if out is not None:
        _out_cast(name, asarray(r).dtype, out, casting)
    if where is not True and not (out is None and where.shape == asarray(r).shape):
        # (where=: a masked-out element of out keeps its value, as the ufunc's; the mask broadcast to out, never past it)
        rs = _builtins.tuple(asarray(r).shape)
        os_ = () if out is None else asarray(out).shape
        try:
            shape = broadcast_shapes(rs, where.shape, os_)
        except ValueError:
            shape = None
        if shape is None or out is not None and shape != os_:
            raise ValueError("operands could not be broadcast together with shapes %s %s%s"
                             % (_shape_text(rs), _shape_text(where.shape), "" if out is None else " " + _shape_text(os_)))
        if out is not None:
            r = _np.where3(where, r, out)
        elif shape != rs:
            # (without out= NumPy leaves the masked-out elements uninitialized: here clipped too)
            r = broadcast_to(asarray(r), shape).copy()
    return _method_result(a, _out(r, out, name))


def isposinf(x):
    return logical_and(isinf(x), greater(x, 0))


def isneginf(x):
    return logical_and(isinf(x), less(x, 0))


def heaviside(x1, x2, *, subok=_omitted):
    _check_subok(subok)
    r = _function_override(heaviside, (x1, x2), subok)
    if r is not _NOOVR:
        return r
    return _ufunc_result(heaviside, (x1, x2), _heaviside(x1, x2), subok)


def _heaviside(x1, x2):
    """0 where x1 < 0, 1 where x1 > 0, x2 where x1 is 0 (NaN where x1 is), in the loop NumPy selects (#14616): the
    first float loop both operands cast to safely, a Python scalar weak (NEP 50), so a uint16 array with a Python
    int computes in float32; NumPy's float16 loop (of bools and 8-bit ints) is refused explicitly"""
    from numpy._ufunc_loops import _LOOP_NAMES, _default_loop
    x1, x2 = _default_operands((x1, x2))
    loop = _default_loop("heaviside", "heaviside", (x1, x2))
    if loop is None:
        if asarray(x1).dtype.kind == "O" or asarray(x2).dtype.kind == "O":
            raise TypeError("ufunc 'heaviside' not supported for the input types, and the inputs could not be safely "
                            "coerced to any supported types according to the casting rule ''safe''")
        x1 = _floats(x1)  # (a string operand: as before)
        return where(x1 < 0, 0.0, where(x1 > 0, 1.0, x2))
    if loop[2] == "e":
        raise NotImplementedError("np.heaviside of %s (NumPy computes it in float16): float16 (half precision) is not "
                                  "supported yet" % " and ".join("a Python scalar" if isinstance(
                                      x, (_builtins.bool, _builtins.int, _builtins.float, _builtins.complex)) and not
                                      isinstance(x, generic) else str(asarray(x).dtype) for x in (x1, x2)))
    dt = _dtype_of(_LOOP_NAMES[loop[2]])
    a, b = [asarray(x).astype(t) for x, t in _default_admit("heaviside", (x1, x2), dt)]
    _float_out_shape([a.shape, b.shape], None)  # (NumPy's broadcast error)
    # (NaN where x1 is NaN, NumPy's NaN, of no sign: a -NaN x1 doesn't give its sign; x2's is kept)
    r = asarray(where(isnan(a), dt.type(nan), where(a < 0, dt.type(0), where(a > 0, dt.type(1), b)))).astype(dt)
    return r[()] if r.ndim == 0 else r


def sinc(x):
    x = pi * asarray(x)
    y = where(x, x, finfo(x.dtype).eps if x.dtype.kind == "f" else 1e-20)
    return sin(y) / y


# ------------------------------------------------------------------ reductions

def _normalize_axis_index(axis, ndim, msg_prefix=None):
    # (as NumPy's normalize_axis_index: an integer in [-ndim, ndim), else AxisError; a float (a float64 too, a float
    # subclass) refused in its C conversion's words, any other non-index (a float32) by operator.index's)
    if isinstance(axis, float) and (not isinstance(axis, generic) or isinstance(axis, float64)):
        raise TypeError("integer argument expected, got float")
    try:
        axis = _operator.index(axis)
    except TypeError:
        # (a NumPy scalar named as its type's tp_name names it, 'numpy.float32')
        if isinstance(axis, generic):
            raise TypeError("'numpy.%s' object cannot be interpreted as an integer" % type(axis).__name__) from None
        raise
    # (read into a C int, through a C long, as NumPy's conversion reads it)
    if not -2 ** 63 <= axis < 2 ** 63:
        raise OverflowError("Python int too large to convert to C long")
    if not -2 ** 31 <= axis < 2 ** 31:
        raise OverflowError("Python int too large to convert to C int")
    if not -ndim <= axis < ndim:
        raise _AxisError(axis, ndim, msg_prefix)
    return axis % ndim


def _axis_arg(axis):
    # (as NumPy's C axis argument, PyArray_AxisConverter: None as given; a bool is no axis; an array only as an
    # integer scalar; anything else through __index__, in a C long and then a C int)
    if axis is None:
        return None
    if isinstance(axis, (_builtins.bool, bool_)):
        raise TypeError("an integer is required for the axis")
    if isinstance(axis, ndarray):
        if axis.ndim != 0 or axis.dtype.kind not in "iu":
            raise TypeError("only integer scalar arrays can be converted to a scalar index")
        axis = axis.item()
    try:
        axis = _operator.index(axis)
    except TypeError:
        t = type(axis)
        raise TypeError("'%s' object cannot be interpreted as an integer" % (t.__name__ if t.__module__ == "builtins" else t.__module__ + "." + t.__name__)) from None
    if not -2 ** 63 <= axis < 2 ** 63:
        raise OverflowError("Python int too large to convert to C long")
    if not -2 ** 31 <= axis < 2 ** 31:
        raise ValueError("integer won't fit into a C int")
    return axis


def _normalize_axis_tuple(axis, ndim, argname=None, allow_duplicate=False):
    # (as NumPy's normalize_axis_tuple: each axis normalized; an axis named twice refused unless allowed)
    if type(axis) not in (tuple, list):
        try:
            axis = [_operator.index(axis)]
        except TypeError:
            pass
    # (anything else is iterated: an array or a range gives its elements, a float or np.bool_ is not iterable)
    try:
        it = iter(axis)
    except TypeError:
        if isinstance(axis, ndarray):
            raise  # (a 0-d array's own words, as NumPy's: "iteration over a 0-d array")
        t = type(axis)
        raise TypeError("'%s' object is not iterable" % (t.__name__ if t.__module__ == "builtins" else t.__module__ + "." + t.__name__)) from None
    axis = tuple(_normalize_axis_index(ax, ndim, argname) for ax in it)
    if not allow_duplicate and len(set(axis)) != len(axis):
        if argname:
            raise ValueError(f"repeated axis in `{argname}` argument")
        raise ValueError("repeated axis")
    return axis


def _axes(a, axis):
    # (an axis named twice is left for the reduction itself to refuse, with NumPy's message)
    if axis is None:
        return tuple(range(a.ndim))
    if type(axis) is int and -a.ndim <= axis < a.ndim:
        return (axis % a.ndim,)  # (the common case: one int axis in bounds)
    if isinstance(axis, list):
        _refuse_list_axis(axis)
    from _operator import index
    # (each axis an index, as NumPy's normalize_axis_index takes it: a float refused with its text, np.bool_ as no
    # index; and an axis out of bounds refused with NumPy's AxisError, as the reductions refuse it: a 0-d array has none)
    axes = axis if isinstance(axis, (tuple, list)) else (axis,)
    if _builtins.any(isinstance(x, float) for x in axes):
        raise TypeError("integer argument expected, got float")
    axes = tuple(index(x) for x in axes)
    for x in axes:
        if not -a.ndim <= x < a.ndim:
            raise _AxisError(x, a.ndim)
    axes = tuple(x % a.ndim for x in axes)
    if len(set(axes)) != len(axes):
        raise ValueError("duplicate value in 'axis'")  # (an axis named twice: NumPy's, #1944)
    return axes


def _refuse_list_axis(axis):
    # (NumPy's C reductions, sort, squeeze, diff and concatenate read an axis as an int or a tuple of ints: a list is
    # its TypeError, #1944; the functions that take axes by normalize_axis_tuple, average and median, take a list)
    if isinstance(axis, list):
        raise TypeError("'%s' object cannot be interpreted as an integer" % type(axis).__name__)


def _c_int_axis(x):
    # (a reduction's axis as NumPy's C reads it: a C long, then a C int, each in its words (B1429))
    if not -2 ** 63 <= x < 2 ** 63:
        raise OverflowError("Python int too large to convert to C long")
    if not -2 ** 31 <= x < 2 ** 31:
        raise ValueError("integer won't fit into a C int")
    return x


def _reduce_axes(a, axis):
    # (a C reduction's axes, read as NumPy's reductions read them: a list refused, and each axis in turn, alone or in a
    # tuple, a bool refused, then an index (a float in Python's words) in bounds; then none repeated; a 0-d operand
    # takes the single axis 0 or -1 as none)
    from _operator import index
    if axis is None:
        return tuple(range(a.ndim))
    _refuse_list_axis(axis)
    one = not isinstance(axis, tuple)
    axes = []
    for x in (axis,) if one else axis:
        if isinstance(x, (_builtins.bool, bool_)):
            raise TypeError("an integer is required")
        x = _c_int_axis(index(x))
        if one and a.ndim == 0 and x in (0, -1):
            return ()
        if not -a.ndim <= x < a.ndim:
            raise _AxisError(x, a.ndim)
        axes.append(x % a.ndim)
    if len(set(axes)) != len(axes):
        raise ValueError("duplicate value in 'axis'")
    return tuple(axes)


_NO_ARRAY_METHOD = object()


def _where_array_method(where):
    # (a where= mask's __array__, as NumPy takes it (#3941), or _NO_ARRAY_METHOD: never for an array, a NumPy scalar,
    # a type, a Python scalar or a subclass of one, or a buffer (a bytearray, a memoryview, or any type with __buffer__);
    # nor for an object with __array_struct__ or __array_interface__: NumPy reads those and buffers ahead of __array__
    # (the array interfaces are not read here: such an object keeps its truth value).
    # Looked up on the object itself, so an __array__ of None is called, and refused, as NumPy's)
    if isinstance(where, (ndarray, generic, type, _builtins.int, _builtins.float, _builtins.complex, _builtins.str,
                          _builtins.bytes, _builtins.bytearray, _builtins.memoryview)) \
            or hasattr(where, "__array_struct__") or hasattr(where, "__array_interface__") \
            or hasattr(type(where), "__buffer__"):
        return _NO_ARRAY_METHOD
    return getattr(where, "__array__", _NO_ARRAY_METHOD)


def _unsafe_mask(ndim, name):
    raise TypeError("Cannot cast %s from dtype('%s') to dtype('bool') according to the rule 'safe'"
                    % ("scalar" if ndim == 0 else "array data", name))


def _bool_array(v, method):
    # (v's __array__ asked for bool: what it gives must be an array)
    try:
        r = method(_np_dtype("bool"))
    except NotImplementedError:  # (a pandas Index here takes no dtype)
        if type(v).__module__.partition(".")[0] != "pandas":
            raise
        return asarray(v).astype(bool_)
    if not isinstance(r, ndarray):
        raise ValueError("object __array__ method not producing an array")
    return r


def _where_mask(a, where, axis):
    # (a reduction's where=: a bool mask. An array is converted by the safe rule (an int or float one refused, a 0-d one
    # as a scalar in NumPy's words), anything else by its truth values, below. Then the reduction's axes are checked,
    # and then the mask must broadcast to the operand without stretching it, refused in NumPy's words: NumPy's order)
    m = _where_array_method(where)
    if m is not _NO_ARRAY_METHOD:
        # (an array-protocol object is its array, as NumPy's: its __array__ asked for bool positionally, the result
        # then converted by the safe rule below, not the object's own truth value, #3941)
        where = _bool_array(where, m)
    if isinstance(where, (_builtins.bytearray, _builtins.memoryview)) or (
            not isinstance(where, (ndarray, generic, bytes, str, type)) and hasattr(type(where), "__buffer__")):
        # Reject unsafe buffers from their format, before reading their contents.
        with memoryview(where) as view:
            fmt = view.format.lstrip("@")
            if fmt != "?":
                if fmt == "c":
                    _unsafe_mask(view.ndim, "S1")
                if fmt not in "bBhHiIlLqQnNefd":
                    raise ValueError("%r is not a valid PEP 3118 buffer format string" % view.format)
                kind = "float" if fmt in "efd" else "uint" if fmt.isupper() else "int"
                _unsafe_mask(view.ndim, kind + str(8 * view.itemsize))
            where = array(view.tolist(), dtype=bool_)
    if not isinstance(where, (list, ndarray)) and _builtins.any(
            c.__module__ == "array" and c.__name__ == "array" for c in type(where).__mro__) and where.typecode in "bBhHiIlLqQfd":
        # (the standard library's array: numbers, by the same rule)
        _unsafe_mask(1, ("float" if where.typecode in "fd" else "uint" if where.typecode.isupper() else "int")
                     + str(8 * where.itemsize))
    if isinstance(where, ndarray):
        w = where
        if w.dtype != bool_:
            if not can_cast(w.dtype, bool_):
                _unsafe_mask(w.ndim, w.dtype.name)
            w = w.astype(bool_)
    else:
        # (a Python value, NumPy scalar, list, tuple or range: each element's own truth value, as NumPy converts it, not
        # through a common dtype first ([False, "False"] is [False, True]); None is False)
        active = set()

        def truth(v, top=False):
            # Preserve the shape of nested arrays for discovery and broadcasting.
            if v is None or isinstance(v, (_builtins.int, _builtins.float, str, bytes, generic, _builtins.complex)):
                return _builtins.bool(v)
            if isinstance(v, ndarray):
                if v.dtype.kind not in "OU" or v.size == 0:
                    return v if v.dtype.kind not in "OU" else zeros(v.shape, bool_)
                # (an item of an object array is one value, a sequence too)
                return array([_builtins.bool(x) for x in v.ravel().tolist()], dtype=bool_).reshape(v.shape)
            kind = type(v)
            if not isinstance(v, (list, tuple, range)):
                if isinstance(v, (_builtins.bytearray, _builtins.memoryview)) or hasattr(kind, "__buffer__"):
                    return memoryview(v).tolist()
                if _where_array_method(v) is not _NO_ARRAY_METHOD:
                    # (an array-protocol object, a flat iterator; one that is a single value by its own truth)
                    # (asked for bool, as NumPy asks every array-protocol object in the nested data)
                    a = _where_array_method(v)
                    a = asarray(v) if a is _NO_ARRAY_METHOD or top else _bool_array(v, a)
                    return truth(a) if a.ndim or top else _builtins.bool(v)
                # (a polynomial has a length here, but is one value)
                if isinstance(v, dict) or kind.__name__ == "mappingproxy" or (
                        kind.__name__ == "Polynomial" and kind.__module__ == "_sage_poly") or not _builtins.all(
                        _builtins.any(n in c.__dict__ for c in kind.__mro__) for n in ("__len__", "__getitem__")):
                    return _builtins.bool(v)
            if id(v) in active:
                # Let array discovery report the usual dimension error for a cycle.
                cycle = []
                cycle.append(cycle)
                return array(cycle, dtype=bool_)
            try:
                len(v)
            except (RecursionError, MemoryError):
                raise
            except Exception:  # (without a length it is a single value)
                return _builtins.bool(v)
            active.add(id(v))
            try:
                # (any other sequence, a deque or a class's own, is one here too, as in NumPy's array discovery; one
                # that raises KeyError looks like a mapping and is a single value)
                items = v if isinstance(v, (list, tuple, range)) else list(v)
            except KeyError:
                active.remove(id(v))
                return _builtins.bool(v)
            values = [e if e is True or e is False else truth(e) for e in items]
            active.remove(id(v))
            return values
        w = array(truth(where, True), dtype=bool_)
    if a is None:
        return w
    _reduce_axes(a, axis)
    if w.ndim > a.ndim:
        raise ValueError("input operand has more dimensions than allowed by the axis remapping")
    try:
        fits = broadcast_shapes(a.shape, w.shape) == a.shape
    except ValueError:
        fits = False
    if not fits:
        raise ValueError("operands could not be broadcast together with remapped shapes [original->remapped]: %s %s "
                         % (_shape_text(a.shape), _shape_text(w.shape)))
    return broadcast_to(w, a.shape)


class _BadWhere:  # (a mask that failed to convert: its error raised where it's refused, B74)
    def __init__(self, e):
        self.e = e

    def __bool__(self):
        raise self.e


def _where_once(where):
    try:  # (truth values taken once, as NumPy's; a bad mask refused later, B74)
        return where if where is True or isinstance(where, ndarray) else _where_mask(None, where, None)
    except Exception as e:
        return _BadWhere(e)


def _count(a, axis):
    if axis is None:
        return a.size
    n = 1
    for ax in _axes(a, axis):
        n *= a.shape[ax]
    return n


def _store_may_refuse(src, dst):
    # (whether the runtime can refuse storing values of dtype src into the 8-byte integer dtype dst part way: a value no
    # double holds lands there only from a 64-bit integer, an object, or a negative into uint64)
    if src.kind == "b" or (src.kind == "u" and src.itemsize < 8):
        return False
    if src.kind in "fc" or (src.kind == "i" and src.itemsize < 8):
        return dst.kind == "u"
    return True


def _store_refused(r, dst):
    # (whether the runtime refuses storing r into the 8-byte integer dtype dst: a value whose wrap into dst no double
    # holds, which a value of r's dtypes (_store_may_refuse) gives only as a negative into uint64. With no negative, no
    # refusal; else read element by element, its index unravelled from a counter, so nothing output-sized is built
    # (Codex review of bc26fb2d: itertools.product built every index of a 1.2-million store first))
    k = r.dtype.kind
    if r.size == 0 or (dst.kind != "u" and k != "O"):
        return False
    if k != "O":
        # (no negative, no refusal: one reduction; where even its workspace can't be allocated, the scan below, which
        # allocates nothing (Codex review of a74ea91b). An object's Python ints can be refused non-negative too)
        try:
            if _builtins.float((r.real if k == "c" else r).min()) >= 0:
                return False
        except MemoryError:
            pass
    shape, n = r.shape, r.size
    for flat in range(n):
        idx, q = [], flat
        for d in reversed(shape):
            q, rem = _builtins.divmod(q, d)
            idx.append(rem)
        v = r[tuple(reversed(idx))]
        if k in "fc":
            x = complex(v).real if k == "c" else _builtins.float(v)
            if x != x or x in (float("inf"), float("-inf")):
                continue
            t = _builtins.int(x)
        else:
            t = _builtins.int(v)
        w = t % 2**64 if dst.kind == "u" else ((t + 2**63) % 2**64) - 2**63
        if _builtins.int(_builtins.float(w)) != w:
            return True
    return False


def _store(out, r, op):
    # (a result written into out: cast as an array, as NumPy's loop writes it, not packed as one value; an invalid
    # conversion's warning names op as NumPy's does: a ufunc's name, "reduce", "accumulate" or "cast", #2149)
    # (into an 8-byte integer out from a source whose values can land past 2**53 there (a 64-bit integer's or an
    # object's; a negative into uint64), where the runtime can refuse part way: stored into a private copy of out first,
    # so a refusal leaves out untouched, as master's did (Codex and TESTS reviews of 50efa756); anything else, a
    # FloatingPointError under errstate(raise) included, is copied in whole. Any other source can't be refused: stored
    # directly, as is a copy over the allocation limit, as master stores it (Codex review of d15b54a1))
    r = asarray(r)
    whole = out.dtype.kind in "iu" and out.dtype.itemsize == 8 and _store_may_refuse(r.dtype, out.dtype)
    dst = out
    if whole:
        try:
            dst = out.copy()
        except MemoryError:
            # (no room for the copy: the store is checked value by value, with no array allocated, and refused before
            # out is written, as master's refusal leaves it; else stored directly (Codex review of ca024845))
            if _store_refused(r, out.dtype):
                raise NotImplementedError("%s values beyond 2**53 are not supported yet" % out.dtype.name)
            whole = False
    old = _np._cast_label(op)
    try:
        dst[...] = r
    except NotImplementedError:
        raise
    except BaseException:
        if whole:
            out[...] = dst
        raise
    finally:
        _np._cast_label(old)
    if whole:
        out[...] = dst


def _out(r, out, op="cast"):
    if out is not None:
        _store(out, r, op)
        return out
    return r


def _no_identity(a, axis, where, name):
    # (an explicit initial=None: the reduction has no identity, as NumPy's ufunc reduce takes it. After the mask and the
    # axes are checked, any mask but True is refused, and so is a reduction over an empty axis, in NumPy's words)
    if where is not True:
        _where_mask(a, where, axis)
        raise ValueError("reduction operation '%s' does not have an identity, so to use a where mask one has to "
                         "specify 'initial'" % name)
    if _builtins.any(a.shape[ax] == 0 for ax in _reduce_axes(a, axis)):
        raise ValueError("zero-size array to reduction operation %s which has no identity" % name)


_NOMETHOD = object()


_type = _builtins.type
# (types none of whose instances has a method NumPy would hand them to: not looked up)
_pybool = _builtins.bool
_METHODLESS = frozenset((_builtins.list, _builtins.tuple, _builtins.int, _builtins.float, _builtins.complex,
                         _builtins.bool, _builtins.str, _builtins.bytes, _builtins.dict, _builtins.range,
                         _builtins.type(None)))


def _own(a):
    # (whether NumPy hands a, not exactly an ndarray (the caller's check), to its own method: a pandas Series or
    # DataFrame, say, with a method of the name. A NumPy scalar's methods are these functions themselves, with the same
    # answers: not asked. __array_function__ (NEP 18) has been asked before, by the public function)
    t = _type(a)
    if t in _METHODLESS or isinstance(a, generic):
        return False
    return True


def _wrapreduction(a, name, axis, dtype, out, **kw):
    # (NumPy's _wrapreduction: a's own method of the name, if it has one, given axis= and out=, dtype= unless None, and
    # each other keyword given (not _NoValue); whatever it raises, a TypeError for keywords it doesn't take included,
    # is the call's)
    method = getattr(a, name, _NOMETHOD)
    if method is _NOMETHOD:
        # A missing method falls through to the reducing ufunc. Its override
        # sees the original operand before array conversion or wrapping.
        if not _np._no_override(a, out, kw.get("where")):
            uf = {"sum": add, "prod": multiply, "max": maximum, "min": minimum,
                  "all": logical_and, "any": logical_or}[name]
            if name in ("all", "any"):
                dtype = _builtins.bool
            return uf.reduce(a, axis=axis, dtype=dtype, out=out, **_given(**kw))
        return _NOMETHOD
    kw = _given(**kw)
    if dtype is not None:
        return method(axis=axis, dtype=dtype, out=out, **kw)
    return method(axis=axis, out=out, **kw)


def _given(**kw):
    # (the keywords given: NumPy passes on none left as _NoValue)
    return dict((k, v) for k, v in kw.items() if v is not _NoValue)


def _wrapfunc(a, name, *args, **kw):
    # (NumPy's _wrapfunc: a's own method of the name, if it has one; a TypeError from it (keywords it doesn't take, say)
    # falls back to the array's)
    method = getattr(a, name, None)
    if method is None:
        return _NOMETHOD
    try:
        return method(*args, **kw)
    except TypeError:
        return _NOMETHOD


def _sum0(a, axis=None, dtype=None, out=None, keepdims=_NoValue, initial=_NoValue, where=_NoValue):
    if dtype is not None:
        _general_dtype(dtype)
    plain = _type(a) is ndarray
    if keepdims is _NoValue:
        keepdims = False
    if out is not None:
        _high_out(out)
    if where is _NoValue:
        where = True
    elif where is not True:
        where = _where_once(where)  # (the mask converted before the operand, as NumPy's, #3941)
    # (converted once, for out's check and the reduction alike: an array-like's __array__ called once, as by NumPy)
    if not plain:
        a = asarray(a)
    if out is not None:
        # (NumPy's sum into out is add.reduce's (B74): a float32 sum into a float64 out adds in float64)
        return add.reduce(a, axis, dtype, out, keepdims, initial, where)
    if (initial is not _NoValue or where is not True) and (a.dtype.kind == "O" or dtype is not None and _dtype_of(dtype).kind == "O"):
        return add.reduce(a, axis, dtype, None, keepdims, initial, where)
    if initial is None:
        _no_identity(a, axis, where, "add")
    # (where=: the runtime's masked sum, #2088: each run of kept elements summed as NumPy's masked loop sums it)
    m = None if where is True else _where_mask(a, where, axis)
    if initial is not None and initial is not _NoValue:
        # (initial in the sum's dtype, NumPy's start (B74): an int sum's 0.5 is 0; a float sum adds each run of kept
        # elements to it, as the runtime's masked sum does)
        if _fp_watch:
            _fp_initial(a, dtype, initial)
        rt = _dtype_of(dtype) if dtype is not None else a.dtype
        if rt.kind in "fc":
            r = asarray(_np.sum(a, axis, keepdims, dtype, False, m, _pack(initial, rt)))
        else:
            r = asarray(_np.sum(a, axis, keepdims, dtype, False, m))
            # (a 0-d sum added to initial as a NumPy scalar: a wide int64 or uint64 one adds exactly, past 2**53;
            # wrapping silently, as NumPy's integer sum loop does, where a scalar add would warn)
            # (initial converted first, under the caller's errstate: only the add is the loop's silent wrap)
            init = _pack(initial, r.dtype)
            with errstate(over="ignore"):
                r = (r[()] if r.ndim == 0 else r) + init
        return r[()] if isinstance(r, ndarray) and r.ndim == 0 else r
    # (without an identity, each sum starts from its first element, as NumPy's)
    return _np.sum(a, axis, keepdims, dtype, initial is None, m)


def sum(a, axis=None, dtype=None, out=None, keepdims=_NoValue, initial=_NoValue, where=_NoValue):
    if _type(a) is ndarray and out is None:
        return _sum0(a, axis, dtype, None, keepdims, initial, where)
    if _type(a) is not ndarray and _own(a):
        r = _wrapreduction(a, "sum", axis, dtype, out, keepdims=keepdims, initial=initial, where=where)
        if r is not _NOMETHOD:
            return r
    return _reduction_result(a, _sum0(a, axis, dtype, out, keepdims, initial, where), out)


def _prod0(a, axis=None, dtype=None, out=None, keepdims=_NoValue, initial=_NoValue, where=_NoValue):
    if dtype is not None:
        _general_dtype(dtype)
    plain = _type(a) is ndarray
    if keepdims is _NoValue:
        keepdims = False
    # (initial starts the product, as NumPy's reduction: not a last factor)
    if out is not None:
        _high_out(out)
    if where is _NoValue:
        where = True
    elif where is not True:
        where = _where_once(where)  # (the mask converted before the operand, as sum's)
    if not plain:
        a = asarray(a)  # (converted once, as sum's)
    if out is not None:
        # (NumPy's prod into out is multiply.reduce's (B74): out's shape checked, the loop resolved from out's dtype)
        return multiply.reduce(a, axis, dtype, out, keepdims, initial, where)
    if (initial is not _NoValue or where is not True) and (a.dtype.kind == "O" or dtype is not None and _dtype_of(dtype).kind == "O"):
        return multiply.reduce(a, axis, dtype, None, keepdims, initial, where)
    if initial is None:
        _no_identity(a, axis, where, "multiply")
    if initial is _NoValue:
        initial = None
    # (where=, #1944: the mask checked here, then the runtime's product folds the kept elements only, from the identity
    # or initial, in the order NumPy's iterator takes for the input, the result and the mask)
    m = None if where is True else _where_mask(a, where, axis)
    if initial is not None:
        # (converted to the product's dtype as NumPy converts it, its errors (B74))
        if _fp_watch:
            _fp_initial(a, dtype, initial)
        rt = _dtype_of(dtype) if dtype is not None else int64 if a.dtype.kind in "bi" and a.dtype.itemsize < 8 \
            else uint64 if a.dtype.kind == "u" and a.dtype.itemsize < 8 else a.dtype
        initial = _pack(initial, rt)
    try:
        return _np.prod(a, axis, keepdims, dtype, initial, m)
    except NotImplementedError:
        # (a result past 2**53 that the runtime's exact product can't store: from a wide initial, multiply.reduce's
        # scalar loop, which holds it (B74))
        if m is None and initial is not None and _wide_int(initial):
            return multiply.reduce(a, axis, dtype, None, keepdims, initial)
        raise


def prod(a, axis=None, dtype=None, out=None, keepdims=_NoValue, initial=_NoValue, where=_NoValue):
    if _type(a) is not ndarray and _own(a):
        r = _wrapreduction(a, "prod", axis, dtype, out, keepdims=keepdims, initial=initial, where=where)
        if r is not _NOMETHOD:
            return r
    return _reduction_result(a, _prod0(a, axis, dtype, out, keepdims, initial, where), out)


product = _removed_alias(prod, "product", "np.prod")


def _count_where(a, axis, keepdims, where):
    # (NumPy's _count_reduce_items with a mask: the mask broadcast to the operand's shape, by broadcast_to with its
    # refusals, and summed as intp: before the reduction's own checks of the mask; None, an object, can't be)
    if where is None:
        raise TypeError("int() argument must be a string, a bytes-like object or a real number, not 'NoneType'")
    return _sum0(broadcast_to(where, a.shape), axis, intp, None, keepdims)


def _root(r):
    # (std's root of the variance, as NumPy's: in place for an array (sqrt(r, out=r), refused for an integer one by
    # same_kind casting), a scalar's in its own type)
    if isinstance(r, ndarray):
        if r.dtype.kind in "biu":
            # (refused before sqrt runs, naming sqrt's loop: float16 for 1-byte inputs, float32 for 2-byte, float64)
            loop = {1: "float16", 2: "float32"}.get(r.dtype.itemsize, "float64")
            raise _UFuncTypeError("Cannot cast ufunc 'sqrt' output from dtype('%s') to dtype('%s') with casting rule "
                                  "'same_kind'" % (loop, r.dtype.name))
        if r.dtype.kind == "O":
            return sqrt(r, out=r)  # (each element's root as it is)
        r[...] = sqrt(r)
        return r
    if not isinstance(r, generic):
        return sqrt(r)
    return r.dtype.type(sqrt(float64(r)) if r.dtype.kind in "biu" and r.dtype.itemsize == 1 else sqrt(r))


def _iter_order(nd, strides):
    # (NumPy's nditer axis order, as the runtime's iterAxisOrder: innermost first, from C order an axis moved inward
    # past another while an operand's stride there is larger, a zero stride saying nothing, C order winning when
    # operands disagree)
    perm = list(range(nd - 1, -1, -1))
    for i0 in range(1, nd):
        ipos, a0 = i0, perm[i0]
        for i1 in range(i0 - 1, -1, -1):
            ambig, swap, a1 = True, False, perm[i1]
            for st in strides:
                if st[a0] != 0 and st[a1] != 0:
                    if _builtins.abs(st[a1]) <= _builtins.abs(st[a0]):
                        swap = False
                    elif ambig:
                        swap = True
                    ambig = False
            if not ambig:
                if not swap:
                    break
                ipos = i1
        if ipos != i0:
            perm.insert(ipos, perm.pop(i0))
    return perm


def _sq_dev(a, arrmean, given):
    # (var's squared deviations, as NumPy's _var: a new array laid out in the order its iterator takes for the operand
    # and the mean (order K; a mean it computed is laid out as the operand, a given one has its own layout), so that
    # the sum over it walks it as NumPy's does. A float or integer operand's deviations squared (complex ones too,
    # against a complex mean); a complex operand's parts squared in their own dtype, then added; any other's times
    # its conjugate)
    # (a given Python number stays a weak scalar in the subtraction; a given mean that broadcasts the operand to a
    # larger shape is subtracted as it is, as NumPy's _var subtracts it)
    weak = given and type(arrmean) in (int, float, complex)
    if given and not weak and broadcast_shapes(a.shape, shape(arrmean)) != a.shape:
        x = asarray(a - arrmean)
        order = back = list(range(x.ndim))
    else:
        order = _iter_order(a.ndim, [a.strides] + ([broadcast_to(arrmean, a.shape).strides] if given and not weak else []))[::-1]
        back = [order.index(i) for i in range(a.ndim)]
        x = asarray(a.transpose(order) - (arrmean if weak else broadcast_to(arrmean, a.shape).transpose(order)))
    if _fp_watch and (a.dtype.kind in "fiu" or x.dtype.kind == "c"):
        # (one square and its errors, as NumPy's; of a complex array, of its parts as one array)
        x = square(x if x.dtype.kind != "c" else array([x.real, x.imag]))
        x = x if a.dtype.kind in "fiu" else x[0] + x[1]
    elif a.dtype.kind in "fiu":
        x = x * x
    elif x.dtype.kind == "c":
        x = x.real * x.real + x.imag * x.imag
    else:
        x = (x * x.conj()).real if x.dtype.kind == "c" else x * x
    return x.transpose(back)


def _object0(x):
    # (x, whatever it is, as the one element of an object array without dimensions)
    a = empty((), dtype=object)
    a[()] = x
    return a


def _divided_quietly(r, n):
    # (nanmean's and nanvar's: a count of 0 is no error in any mode)
    with errstate(divide="ignore", invalid="ignore"):
        return _divided(r, n)


def _divided(r, n):
    # (NumPy's true_divide(r, n, out=r, casting='unsafe'), or r.dtype.type(r / n) for a scalar: the quotient in the
    # loop both resolve to (a float32 sum by an intp count in float64), converted back to r's dtype)
    # (complex64 by an int count: divided in complex128, as by NumPy's intp. Its own loop multiplies by a rounded
    # reciprocal, and 5/3 would be 1.6666667)
    if isinstance(r, ndarray):
        if _fp_watch and r.dtype.kind in "fc":
            return true_divide(r, asarray(n), out=r, casting="unsafe")
        r[...] = r / (intp(n) if type(n) is int and r.dtype.char == "F" else n)
        return r
    if _fp_watch and type(r) in (float32, complex64):
        # (NumPy divides in double precision, then casts: the errors are the cast's)
        wide = (float64 if type(r) is float32 else complex128)(r) / n
        with errstate(all="ignore"):
            q = asarray(r / n).astype(r.dtype)[()]
        _np.asarray(wide, r.dtype)
        return q
    if type(r) is float64 and type(n) is int and n and not _fp_watch:
        # (a float64 sum by a nonzero int count: the double quotient itself, as NumPy's loop gives it; any other
        # divisor (an array of counts, a ddof-derived number) takes the general path)
        return float64(float.__truediv__(r, n))
    # (converted as an array cast converts: a NaN quotient (an empty slice's) into an integer dtype is NumPy's value)
    q = r / (intp(n) if type(r) is complex64 and type(n) is int else n)
    # Keep the division above for its warnings and errstate. A zero sum over
    # zero elements produces a negative quiet NaN in NumPy's float64 loop.
    # JS can lose the sign when the quotient passes through an array.
    if type(r) is float64 and type(n) is int and not n and r == 0:
        return float64("-nan")
    return asarray(q).astype(r.dtype)[()]


def _mean0(a, axis=None, dtype=None, out=None, keepdims=_NoValue, *, where=_NoValue):
    if dtype is not None:
        _general_dtype(dtype)
    plain = _type(a) is ndarray
    if keepdims is _NoValue:
        keepdims = False
    if where is _NoValue:
        where = True
    if out is not None:
        _high_out(out)
    if not plain:
        a = asarray(a)
    kind = a.dtype.kind
    if kind == "O" and dtype is None or dtype is not None and _dtype_of(dtype).kind == "O":
        from numpy._object_loops import mean
        return mean(a, axis, dtype, out, keepdims, where)
    if where is not True:
        # (where=, #2088, as NumPy's _mean: the kept elements counted (intp), summed (into out if given), divided)
        n = _count_where(a, axis, keepdims, where)
        if dtype is None and a.dtype.kind in "biu":
            dtype = float64
        if out is not None:
            if not isinstance(out, ndarray):
                raise TypeError("return arrays must be of ArrayType")
            return _divided(add.reduce(a, axis, dtype, out, keepdims, where=where), n)
        return _divided(_sum0(a, axis, dtype, None, keepdims, where=where), n)
    n = _count(a, axis)
    if dtype is None and kind in "biu":
        dtype = float64
    if out is not None:
        # (as NumPy's _mean: the sum reduced into out, then divided there, converted back to out's dtype: a float32 out
        # rounds the sum, then the mean)
        if not isinstance(out, ndarray):
            raise TypeError("return arrays must be of ArrayType")
        add.reduce(a, axis, dtype, out, keepdims)
        _store(out, true_divide(out, float64(n) if n else 0.0), "divide")
        return out
    s = _np.sum(a, axis, keepdims, dtype)
    # (as NumPy's _mean: the quotient converted back to the sum's dtype, an integer dtype's included)
    return _divided(s, n)


def mean(a, axis=None, dtype=None, out=None, keepdims=_NoValue, *, where=_NoValue):
    if _type(a) is not ndarray and _own(a):
        # (NumPy's: a's own mean, given axis=, dtype= and out=, and keepdims= and where= if given)
        method = getattr(a, "mean", _NOMETHOD)
        if method is not _NOMETHOD:
            return method(axis=axis, dtype=dtype, out=out, **_given(keepdims=keepdims, where=where))
    return _mean0(a, axis, dtype, out, keepdims, where=where)


def _own_moment(a, name, axis, dtype, out, ddof, keepdims, where, mean):
    # (NumPy's std and var: a's own method, given axis=, dtype=, out= and ddof= (correction's, if that was given), and
    # keepdims=, where= and mean= if given)
    method = getattr(a, name, _NOMETHOD)
    if method is _NOMETHOD:
        return _NOMETHOD
    return method(axis=axis, dtype=dtype, out=out, ddof=ddof, **_given(keepdims=keepdims, where=where, mean=mean))


def _var(a, axis, dtype, out, ddof, keepdims, where, arrmean):
    # (as NumPy's _var, #2088: the kept elements counted (intp), their mean (unless given) in dtype, kept dimensions,
    # divided there; every element's squared deviation from it, the kept ones summed (into out if given) and divided by
    # the count less ddof, at least 0)
    n = intp(_count(a, axis)) if where is True else _count_where(a, axis, keepdims, where)
    if dtype is None and a.dtype.kind in "biu":
        dtype = float64
    given = arrmean is not None
    if not given:
        arrmean = _sum0(a, axis, dtype, None, True, where=where)
        arrmean = _divided(arrmean, n if ndim(n) == 0 else asarray(n).reshape(shape(arrmean)))
    x = _sq_dev(a, arrmean, given)
    r = add.reduce(x, axis, dtype, out, keepdims, where=where) if out is not None else \
        _sum0(x, axis, dtype, None, keepdims, where=where)
    return _divided(r, maximum(n - ddof, 0))


def _var0(a, axis=None, dtype=None, out=None, ddof=0, keepdims=_NoValue, *, where=_NoValue, mean=_NoValue,
        correction=_NoValue):
    if dtype is not None:
        _general_dtype(dtype)
    if correction is not None and correction is not _NoValue:
        if ddof != 0:
            raise ValueError("ddof and correction can't be provided simultaneously.")
        ddof = correction
    if keepdims is _NoValue:
        keepdims = False
    if where is _NoValue:
        where = True
    if mean is _NoValue:
        mean = None
    if _type(a) is not ndarray:
        a = asarray(a)
    if out is not None:
        _high_out(out)
    if a.dtype.kind == "O" or dtype is not None and _dtype_of(dtype).kind == "O":
        from numpy._object_loops import var
        return var(a, axis, dtype, out, ddof, keepdims, where, mean)
    n = None
    if mean is None:
        if where is True:
            n = _count(a, axis)  # (the axis first, as NumPy's _var: a 0-d operand's 0 its AxisError)
            if out is not None:
                out = _reduction_out("add", a, axis, keepdims, out)  # (a given mean's broadcast decides out's shape)
        # (with a mask, as NumPy's _var, out is checked by the last sum only: after the count and the mean have taken
        # the mask, so an __array__ mask is called as often and its errors come in NumPy's order, #3941)
    if where is not True or mean is not None or dtype is not None or out is not None or _fp_watch:
        # (a dtype computes in it, as NumPy's _var (B74): int16 var of [0, 2, 3] is int16(2); out holds the sum, then
        # the quotient: [0., 20.] into int8 is -56 / 2)
        return _var(a, axis, dtype, out, ddof, keepdims, where, mean)
    if dtype is None and a.dtype.kind in "biu":
        dtype = float64
    arrmean = asarray(_np.sum(a, axis, True, dtype)) / n
    if axis is None and dtype is None and not keepdims:
        r = _np.sqdev_sum(a, arrmean.ravel()[0])  # no temporaries, the same bits
        if r is not None:
            return float64(r) / _builtins.max(n - ddof, 0)  # (out is None here)
    x = _sq_dev(a, arrmean, False)  # (laid out as NumPy lays them out, #2088)
    r = _np.sum(x, axis, keepdims, dtype)
    return r / _builtins.max(n - ddof, 0)


def var(a, axis=None, dtype=None, out=None, ddof=0, keepdims=_NoValue, *, where=_NoValue, mean=_NoValue,
        correction=_NoValue):
    # (NumPy's: correction= given (None too: its test is != _NoValue) is ddof, folded in before an operand's own
    # method is asked, which never sees it)
    if correction is not _NoValue:
        if ddof != 0:
            raise ValueError("ddof and correction can't be provided simultaneously.")
        ddof = correction
    if _type(a) is not ndarray and _own(a):
        r = _own_moment(a, "var", axis, dtype, out, ddof, keepdims, where, mean)
        if r is not _NOMETHOD:
            return r
    return _var0(a, axis, dtype, out, ddof, keepdims, where=where, mean=mean)


def _std0(a, axis=None, dtype=None, out=None, ddof=0, keepdims=_NoValue, *, where=_NoValue, mean=_NoValue,
        correction=_NoValue):
    if dtype is not None:
        _general_dtype(dtype)
    if correction is not None and correction is not _NoValue:
        if ddof != 0:
            raise ValueError("ddof and correction can't be provided simultaneously.")
        ddof = correction
    if keepdims is _NoValue:
        keepdims = False
    if where is _NoValue:
        where = True
    if mean is _NoValue:
        mean = None
    if where is not True or mean is not None:
        # (as NumPy's _std, #2088: the variance (into out if given), then its root there)
        return _root(_var0(a, axis, dtype, out, ddof, keepdims, where=where, mean=mean))
    if out is not None or dtype is not None:
        # (as NumPy's _std: the variance into out, then its root there, refused for an integer out, #2250; a scalar's
        # root in its own type, an int16 variance's int16 (B74))
        return _root(_var0(a, axis, dtype, out, ddof, keepdims))
    return sqrt(_var0(a, axis, dtype, None, ddof, keepdims))


def std(a, axis=None, dtype=None, out=None, ddof=0, keepdims=_NoValue, *, where=_NoValue, mean=_NoValue,
        correction=_NoValue):
    # (NumPy's: correction= given (None too: its test is != _NoValue) is ddof, folded in before an operand's own
    # method is asked, which never sees it)
    if correction is not _NoValue:
        if ddof != 0:
            raise ValueError("ddof and correction can't be provided simultaneously.")
        ddof = correction
    if _type(a) is not ndarray and _own(a):
        r = _own_moment(a, "std", axis, dtype, out, ddof, keepdims, where, mean)
        if r is not _NOMETHOD:
            return r
    return _std0(a, axis, dtype, out, ddof, keepdims, where=where, mean=mean)


def _minmax(a, axis, keepdims, initial, mask, is_max, first=False, model=True):
    # NumPy's maximum/minimum reduction (first: fmax/fmin's, for nanmax/nanmin: a tie keeps the accumulator):
    # initial (in a's dtype, converted as NumPy converts it) takes part, and is the result of a reduction over no
    # elements, which without it has no identity; a where mask needs it, and its masked elements take no part
    a = asarray(a)
    # (a mask checked first, as NumPy's reductions check it, #2088: its conversion, the axes, its shape)
    if mask is not True:
        mask = _where_mask(a, mask, axis)
    if initial is None:
        if mask is not True:
            raise ValueError("reduction operation '%s' does not have an identity, so to use a where mask one has to "
                             "specify 'initial'" % ("maximum" if is_max else "minimum"))
        return (_np.amax if is_max else _np.amin)(a, axis, keepdims, None, first, model)
    # (a scalar, converted as NumPy converts it: by float() into a float dtype, so its messages are float()'s; a
    # plain float into float64 needs no array; the runtime's fold starts from it)
    if type(initial) is float and a.dtype.name == "float64":
        ini = initial
    else:
        # (packed into a's dtype as NumPy packs it, its errors: int() into an integer dtype, B74)
        ini = _pack(initial, a.dtype)
        ini = ini.item() if isinstance(ini, generic) else ini
    a0 = a
    if mask is not True:
        # (a masked element takes no part: a float one is filled with -inf for max, +inf for min, which loses to
        # any element or initial and ties only itself, so it cannot settle a tie such as +0 against -0; an integer
        # or bool one with initial, which then changes nothing, as its ties carry no sign. For fmax/fmin (first),
        # a float one is NaN, which their fold skips as it skips any NaN, even past a NaN initial)
        fill = (nan if first else -inf if is_max else inf) if a.dtype.kind == "f" else ini
        a = _np.where3(mask, a, array(fill, dtype=a.dtype))
    # (a masked one as NumPy's loops reduce each run of kept elements, the filled array the fold's otherwise, B74)
    return (_np.amax if is_max else _np.amin)(a, axis, keepdims, ini, first, model, *(() if mask is True else (a0, mask)))


# (extrema into an out= laid out otherwise than NumPy's: the runtime's fold ("fold") or fmax/fmin's ("binary"), B74)
_FOLD = []


def _backwards(a):
    # (a float operand walked backwards along some axis: NumPy's loops settle its ties otherwise than the runtime's
    # model of them, so it keeps the runtime's fold as before, B74)
    a = asarray(a)
    return a.dtype.kind == "f" and _builtins.any(x < 0 and n > 1 for x, n in zip(a.strides, a.shape))


def _out_like(a, axis, keepdims, out):
    # (out, if given, laid out as NumPy allocates the result, as the runtime's model assumes, B74)
    if not isinstance(out, ndarray):
        return True
    a = asarray(a)
    try:
        return _np.out_like(a, _reduce_axes(a, axis), keepdims, out)
    except Exception:
        return False


def _in_loop(a, out):
    # (into an out of another loop dtype: NumPy's buffer holds the operand converted to it, contiguous, B74)
    a = asarray(a)
    if isinstance(out, ndarray) and a.dtype.kind in "biuf" and out.dtype.kind in "biuf" and not _backwards(a):
        loop = result_type(a.dtype, out.dtype)
        if loop != a.dtype:
            return _cast_k(a, loop)
    return a


def _cast_k(a, dt):
    # (a converted to dt in its own memory order, as NumPy's buffer holds it, B74)
    order = _iter_order(a.ndim, [a.strides])[::-1]
    back = [order.index(i) for i in range(a.ndim)]
    return a.transpose(order).astype(dt).transpose(back)


def _store_first(out, first_cast, first):
    # (each output position's first element, cast. NumPy casts it into out itself: an error raised leaves it there)
    if not _fp_watch:
        return _store(first_cast, first, "cast")
    try:
        _store(first_cast, first, "cast")
    except (FloatingPointError, NameError):
        out[...] = first_cast
        raise


def _into_two_steps(a, axis, out, keepdims, is_max, first, loop=None, via_loop=True):
    """NumPy's reduction without an identity (maximum, minimum, and fmax/fmin when first) into an out= of another
    dtype than its loop's, in NumPy's two steps, or None where that doesn't apply (out not an array of the result's
    shape, or no element to reduce: the one-step path takes and refuses those):
    1. each output position's first element (index 0 along every reduced axis) cast into out, an invalid conversion
       warning "... in cast";
    2. the rest reduced in the loop's dtype, starting from out's value read back, and the result cast into out,
       warning "... in reduce". With one element to reduce, an invalid first conversion is reported by both.
    (NumPy's buffered iterator also writes out back every 8192 elements of some layouts; that isn't done here)"""
    a = asarray(a)
    if not isinstance(out, ndarray):
        return None
    red = _reduce_axes(a, axis)
    if _builtins.any(a.shape[ax] == 0 for ax in red):
        return None
    shape_k = tuple(1 if i in red else d for i, d in enumerate(a.shape))
    if out.shape != (shape_k if keepdims else tuple(d for i, d in enumerate(a.shape) if i not in red)):
        return None
    if loop is None:
        loop = result_type(a.dtype, out.dtype)
    if out.dtype == loop:
        return None  # (out holds the loop's values: one step is the same)
    # (the first elements cast into out through the loop's dtype only where dtype= gave it, as NumPy casts the operand
    # to it first; else straight from the operand's dtype, as NumPy's and master's (TESTS review of 494f5ef3))
    head = a[tuple(slice(0, 1) if i in red else slice(None) for i in range(a.ndim))]
    # (into a private array of out's dtype, so out is written once, at the end: a reduction that raises leaves it
    # untouched, every byte (Codex review of 9d9ecd88))
    first_cast = empty(out.shape, dtype=out.dtype)
    _store_first(out, first_cast, (head.astype(loop) if via_loop else head).reshape(out.shape))
    n = 1
    for ax in red:
        n *= a.shape[ax]
    if n == 1:
        # (nothing more to reduce: NumPy reports an invalid first conversion again, as the reduction's)
        _store(out, (a.astype(loop) if via_loop else a).reshape(out.shape), "reduce")
        return out
    op = (fmax if is_max else fmin) if first else (maximum if is_max else minimum)
    acc = first_cast.astype(loop).reshape(shape_k)
    if a.dtype != loop and loop.kind in "biu":
        a = a.astype(loop)  # (each element narrowed before it is compared, as NumPy's)
    if len(red) == 1 and loop.kind == "f" and a.dtype != loop and not _backwards(a) and _out_like(a, axis, keepdims, out):
        # (out's value read back, then the rest converted, one run, as NumPy's buffer holds them, B74)
        sl = [slice(None)] * a.ndim
        sl[red[0]] = slice(1, None)
        run = concatenate([acc, a[tuple(sl)].astype(loop)], axis=red[0])
        _store(out, asarray((_np.amax if is_max else _np.amin)(run, red[0], True, None, first)).reshape(out.shape), "reduce")
        return out
    reds = sorted(red)
    for k, ax in enumerate(reds):
        # (the elements past the first: those with a later index along this axis and index 0 along the earlier ones)
        sl = [slice(None)] * a.ndim
        for p in reds[:k]:
            sl[p] = slice(0, 1)
        sl[ax] = slice(1, None)
        part = a[tuple(sl)]
        if part.shape[ax]:
            acc = op(acc, asarray((_np.amax if is_max else _np.amin)(part, tuple(reds), True, None, first, False)).astype(loop))
    _store(out, acc.reshape(out.shape), "reduce")
    return out


def _amaxmin(a, axis, out, keepdims, initial, where, is_max):
    # (amax's and amin's)
    if where is not True:
        where = _where_once(where)
    if out is not None:
        _high_out(out)
    if _type(a) is not ndarray:
        a = asarray(a)  # (converted once, as sum's)
    if (out is not None or initial is not None or where is not True) and (a.dtype.kind == "O" or isinstance(out, ndarray) and out.dtype.kind == "O"):
        return (maximum if is_max else minimum).reduce(a, axis, None, out, keepdims, _NoValue if initial is None else initial, where)
    if out is not None and initial is not None and not _backwards(a):
        # (into out from initial: the loop resolved from out's dtype, initial converted to it, B74)
        return (maximum if is_max else minimum).reduce(a, axis, None, out, keepdims, initial, where)
    if out is None and where is True and a.dtype.kind in "iu" and initial is not None:
        # (initial converted once, as NumPy converts it: its __int__ called once (Codex review of 4665afa9); past 2**53,
        # maximum's or minimum's exact loop, B74)
        initial = _pack(initial, a.dtype)
        if _wide_int(initial):
            return (maximum if is_max else minimum).reduce(a, axis, None, None, keepdims, initial)
    if _fp_watch and initial is not None:
        _fp_initial(a, None, initial)
    out = _reduction_out("maximum" if is_max else "minimum", a, axis, keepdims, out, where)
    if out is not None and initial is None and where is True:
        r = _into_two_steps(a, axis, out, keepdims, is_max, False)
        if r is not None:
            return r
    return _out(_minmax(_in_loop(a, out), axis, keepdims, initial, where, is_max, model=not (_FOLD and _FOLD[-1]) and _out_like(a, axis, keepdims, out)),
                out, "reduce")


def _amax0(a, axis=None, out=None, keepdims=_NoValue, initial=_NoValue, where=_NoValue):
    return _amaxmin(a, axis, out, False if keepdims is _NoValue else keepdims, None if initial is _NoValue else initial,
                    True if where is _NoValue else where, True)


def amax(a, axis=None, out=None, keepdims=_NoValue, initial=_NoValue, where=_NoValue):
    if _type(a) is not ndarray and _own(a):
        r = _wrapreduction(a, "max", axis, None, out, keepdims=keepdims, initial=initial, where=where)
        if r is not _NOMETHOD:
            return r
    return _reduction_result(a, _amax0(a, axis, out, keepdims, initial, where), out)


def _amin0(a, axis=None, out=None, keepdims=_NoValue, initial=_NoValue, where=_NoValue):
    return _amaxmin(a, axis, out, False if keepdims is _NoValue else keepdims, None if initial is _NoValue else initial,
                    True if where is _NoValue else where, False)


def amin(a, axis=None, out=None, keepdims=_NoValue, initial=_NoValue, where=_NoValue):
    if _type(a) is not ndarray and _own(a):
        r = _wrapreduction(a, "min", axis, None, out, keepdims=keepdims, initial=initial, where=where)
        if r is not _NOMETHOD:
            return r
    return _reduction_result(a, _amin0(a, axis, out, keepdims, initial, where), out)


max = amax
min = amin


def _argmax0(a, axis=None, out=None, *, keepdims=_NoValue):
    if _type(a) is not ndarray:
        a = asarray(a)
    if keepdims is _NoValue:
        keepdims = False
    r = _np.argmax(a, axis)
    # (a 0-d array keeps no axis: NumPy's result is the scalar; the whole array's with keepdims, one of each axis)
    if keepdims and a.ndim:
        r = expand_dims(r, axis) if axis is not None else asarray(r).reshape((1,) * a.ndim)
    return _arg_out(r, out, "argmax")


def argmax(a, axis=None, out=None, *, keepdims=_NoValue):
    if _type(a) is not ndarray and _own(a):
        r = _wrapfunc(a, "argmax", axis=axis, out=out, **_given(keepdims=keepdims))
        if r is not _NOMETHOD:
            return r
    r = _argmax0(a, axis, out, keepdims=keepdims)
    return _as_matrix(r) if isinstance(a, _matrix_type) and out is None else _method_result(a, r)


def _argmin0(a, axis=None, out=None, *, keepdims=_NoValue):
    if _type(a) is not ndarray:
        a = asarray(a)
    if keepdims is _NoValue:
        keepdims = False
    r = _np.argmin(a, axis)
    # (a 0-d array keeps no axis: NumPy's result is the scalar; the whole array's with keepdims, one of each axis)
    if keepdims and a.ndim:
        r = expand_dims(r, axis) if axis is not None else asarray(r).reshape((1,) * a.ndim)
    return _arg_out(r, out, "argmin")


def argmin(a, axis=None, out=None, *, keepdims=_NoValue):
    if _type(a) is not ndarray and _own(a):
        r = _wrapfunc(a, "argmin", axis=axis, out=out, **_given(keepdims=keepdims))
        if r is not _NOMETHOD:
            return r
    r = _argmin0(a, axis, out, keepdims=keepdims)
    return _as_matrix(r) if isinstance(a, _matrix_type) and out is None else _method_result(a, r)


def _arg_out(r, out, name):
    # (argmax/argmin's out=: the result written into it, which must have its shape and a dtype that casts to the index
    # (intp) safely, as NumPy checks it (int8 and bool outs taken, float and uint64 ones refused), and out returned)
    if out is None:
        return r
    if not isinstance(out, ndarray):
        raise TypeError("output must be an array")
    r = asarray(r)
    if out.shape != r.shape:
        raise ValueError("output array does not match result of np.%s." % name)
    if not can_cast(out.dtype, int64, "safe"):
        raise TypeError("Cannot cast %s from dtype('%s') to dtype('int64') according to the rule 'safe'"
                        % ("scalar" if out.ndim == 0 else "array data", out.dtype.name))
    out[...] = r
    return out


def ptp(a, axis=None, out=None, keepdims=False):
    if out is None:
        hi, lo = _amax0(a, axis, keepdims=keepdims), _amin0(a, axis, keepdims=keepdims)
        if not isinstance(hi, (ndarray, generic)) and (asarray(hi).dtype.kind == "O" or asarray(lo).dtype.kind == "O"):
            hi, lo = _object0(hi), _object0(lo)  # (elements of an object array that are no numbers of NumPy's)
        return subtract(hi, lo)
    # (NumPy's: the maximum reduced into out, then out minus the minimum written into out by subtract, under its
    # same_kind rule, so a float array's range into an int out is refused after out holds the maximum)
    return subtract(_amax0(a, axis, out=out, keepdims=keepdims), _amin0(a, axis, keepdims=keepdims), out=out)


def _logical_where(a, axis, out, keepdims, where, fill):
    # (all's (fill True) or any's, B74: a lane where= leaves out given the identity)
    if out is None and where is True and type(a) is ndarray and a.dtype.kind != "U":
        return (_np.all if fill else _np.any)(a, axis, keepdims)
    if out is not None:
        _high_out(out)
    if where is not True:
        where = _where_once(where)
    if _type(a) is not ndarray:
        a = asarray(a)  # (converted once, as sum's)
    if a.dtype.kind == "U":
        a = a.astype(bool_)
    out = _reduction_out("logical_and" if fill else "logical_or", a, axis, keepdims, out, where)
    if where is not True:
        a = _np.where3(_where_mask(a, where, axis), a.astype(bool_), array(fill))
    return _out((_np.all if fill else _np.any)(a, axis, keepdims), out, "reduce")


def _all0(a, axis=None, out=None, keepdims=_NoValue, *, where=_NoValue):
    return _logical_where(a, axis, out, False if keepdims is _NoValue else keepdims, True if where is _NoValue else where,
                          True)


def all(a, axis=None, out=None, keepdims=_NoValue, *, where=_NoValue):
    if _type(a) is not ndarray and _own(a):
        r = _wrapreduction(a, "all", axis, None, out, keepdims=keepdims, where=where)
        if r is not _NOMETHOD:
            return r
    return _reduction_result(a, _all0(a, axis, out, keepdims, where=where), out)


def _any0(a, axis=None, out=None, keepdims=_NoValue, *, where=_NoValue):
    return _logical_where(a, axis, out, False if keepdims is _NoValue else keepdims, True if where is _NoValue else where,
                          False)


def any(a, axis=None, out=None, keepdims=_NoValue, *, where=_NoValue):
    if _type(a) is not ndarray and _own(a):
        r = _wrapreduction(a, "any", axis, None, out, keepdims=keepdims, where=where)
        if r is not _NOMETHOD:
            return r
    return _reduction_result(a, _any0(a, axis, out, keepdims, where=where), out)


def _cumsum0(a, axis=None, dtype=None, out=None):
    if _type(a) is not ndarray:
        if out is None:
            return _np.cumsum(asarray(a), axis, dtype)
    if out is not None:
        # (NumPy's: add.accumulate into out, flattened for axis=None; out not an array its TypeError, out untouched)
        if not isinstance(out, ndarray):
            raise TypeError("output must be an array")
        a = asarray(a)
        return add.accumulate(a if a.ndim and axis is not None else a.ravel(), 0 if axis is None else axis, dtype, out)
    return _np.cumsum(a, axis, dtype)


def cumsum(a, axis=None, dtype=None, out=None):
    if _type(a) is not ndarray and _own(a):
        r = _wrapfunc(a, "cumsum", axis=axis, dtype=dtype, out=out)
        if r is not _NOMETHOD:
            return r
    return _method_result(a, _cumsum0(a, axis, dtype, out))


def _cumprod0(a, axis=None, dtype=None, out=None):
    if _type(a) is not ndarray:
        if out is None:
            return _np.cumprod(asarray(a), axis, dtype)
    if out is not None:
        if not isinstance(out, ndarray):
            raise TypeError("output must be an array")  # (NumPy's, out untouched)
        a = asarray(a)
        return multiply.accumulate(a if a.ndim and axis is not None else a.ravel(), 0 if axis is None else axis, dtype, out)
    return _np.cumprod(a, axis, dtype)


def cumprod(a, axis=None, dtype=None, out=None):
    if _type(a) is not ndarray and _own(a):
        r = _wrapfunc(a, "cumprod", axis=axis, dtype=dtype, out=out)
        if r is not _NOMETHOD:
            return r
    return _method_result(a, _cumprod0(a, axis, dtype, out))


def _cumulative(f, x, axis, dtype, out, include_initial, initial):
    # (NumPy 2.5.1's _cumulative_func, numpy/_core/fromnumeric.py, BSD 3-Clause: the ufunc's identity first along axis
    # where asked, out then one longer)
    x = asanyarray(x)
    if out is not None and include_initial:
        item = [slice(None)] * x.ndim
        item[axis] = slice(1, None)
        f(x, axis, dtype, out[tuple(item)])
        item[axis] = 0
        out[tuple(item)] = initial
        return out
    r = f(x, axis, dtype, out)
    if include_initial:
        shape = list(x.shape)
        shape[axis] = 1
        r = concatenate([full(shape, initial, dtype=r.dtype), r], axis=axis)
    return r


def cumulative_sum(x, /, *, axis=None, dtype=None, out=None, include_initial=False):
    # (NumPy's: the array's running sum along axis, which an array of more than one dimension needs (its ValueError);
    # no operand's own method is asked)
    if axis is None:
        x = atleast_1d(x)
        if x.ndim >= 2:
            raise ValueError("For arrays which have more than one dimension ``axis`` argument is required.")
        axis = 0
    return _cumulative(_cumsum0, x, axis, dtype, out, include_initial, 0)


def cumulative_prod(x, /, *, axis=None, dtype=None, out=None, include_initial=False):
    # (NumPy's: the array's running product along axis, which an array of more than one dimension needs (its ValueError);
    # no operand's own method is asked)
    if axis is None:
        x = atleast_1d(x)
        if x.ndim >= 2:
            raise ValueError("For arrays which have more than one dimension ``axis`` argument is required.")
        axis = 0
    return _cumulative(_cumprod0, x, axis, dtype, out, include_initial, 1)


def count_nonzero(a, axis=None, *, keepdims=False):
    a = asarray(a)
    # Object and Unicode elements count by truth. Every string compares unequal to numeric zero.
    if a.dtype.kind in "OU":
        a = a.astype(bool)
    # (the whole of a real numeric array: counted directly, the same np.int64 as the sum of a != 0)
    if axis is None and not keepdims:
        n = _np.count_nonzero_all(a)
        if n is not None:
            return n
    return _sum0(a != 0, axis=axis, keepdims=keepdims)


# (from this many floats on, in rows of a thousand or more, median and quantile ask a compiled selection for the few
# places they read, engine/algo-records-quantiles, instead of sorting: sooner once it is loaded, which takes as long as
# sorting a million)
_SELECT_FROM, _SELECT_FIRST = 200_000, 1_000_000


def _large_rows(a, places, *args):
    # (the sorted rows of a, its last axis, as far as they are read; None: sort)
    if a.size < _SELECT_FROM or a.shape[-1] < 1000 or a.dtype.kind != "f":
        return None
    import sys
    if a.size < _SELECT_FIRST and "_packs.records_quantiles" not in sys.modules:
        return None
    try:
        from _packs import records_quantiles as _rq
        return _rq.rows(a, getattr(_rq, places)(a.shape[-1], *args))
    except (ImportError, MemoryError, RuntimeError):
        return None  # (no kernel here: a page without a connection, or no room for it)


def median(a, axis=None, out=None, overwrite_input=False, keepdims=False):
    # (as NumPy's _median: the mean of the middle element, or of the two middle ones, so an integer array gives
    # float64 and a float array keeps its type; a NaN in a slice makes its median NaN)
    # (a whole float64 or integer ndarray: one runtime call, the same value; None where the general path answers)
    large = None
    if axis is None and out is None and not keepdims and type(a) is ndarray:
        large = _large_rows(a.ravel(), "middle")
        r = _np.median_flat(a) if large is None and not _fp_watch else None
        if r is not None:
            return r
    a = asarray(a)
    if axis is not None:
        # (read once, as NumPy's _ureduce reads it: an iterator is used up by the reading)
        axis = _normalize_axis_tuple(axis, a.ndim)
    if out is not None:
        return _median_out(a, axis, out, keepdims)
    if axis is None:
        ax, s = 0, sort(a.ravel()) if large is None else large
    else:
        # (the axes as NumPy's _ureduce reads them, normalize_axis_tuple's: one or several, a list, an array or a
        # range, moved last and taken as one; keepdims keeps each of them)
        ax = _normalize_axis_tuple(axis, a.ndim)
        s = _axes_last(a, ax)
        s = _large_rows(s, "middle") or sort(s, axis=-1)
    n = s.shape[-1]
    k = n // 2
    r = _mean0(s[..., k:k + 1] if n % 2 else s[..., _builtins.max(k - 1, 0):k + 1], axis=-1)
    if not n and not keepdims and type(r) is float64:
        return r
    r = asarray(r)
    if n and s.dtype.kind in "fc":
        r = where(isnan(s[..., -1]), s[..., -1], r)
    if keepdims:
        r = r.reshape((1,) * a.ndim) if axis is None else expand_dims(r, ax)
    return r if r.ndim else r[()]


def _axes_last(a, axes):
    # (the given axes moved last, in their order, and taken as one; the others kept in theirs)
    keep = [i for i in range(a.ndim) if i not in axes]
    m = 1
    for i in axes:
        m *= a.shape[i]
    return _np.transpose(a, keep + list(axes)).reshape(tuple(a.shape[i] for i in keep) + (m,))


def _keepdims_out_index(out, nd, axis, keepdims):
    # (NumPy's _ureduce indexes out with 0 at each axis keepdims keeps, every axis for axis=None: an out without those
    # dimensions, or a tuple or list, refuses that itself; written through the index, as out[..., 0] with no slice
    # left is a 0-d array in NumPy)
    if not keepdims:
        return Ellipsis
    if axis is None:
        return (Ellipsis,) + (0,) * nd
    axes = set(_normalize_axis_tuple(axis, nd))
    return (Ellipsis,) + tuple(0 if i in axes else slice(None) for i in range(nd))


def _median_out(a, axis, out, keepdims):
    # (median with out=, #2046's sibling: as NumPy's _median, the mean of the middle element or two, sorted along the
    # axis where it is, reduced into out by mean's own out=; then a slice's NaN copied in by np.copyto's same-kind rule)
    if axis is None:
        p, pax = sort(a.ravel()), 0
    else:
        # (the axes as median's own, normalize_axis_tuple's: one sorted where it is, as NumPy's _ureduce passes it on;
        # several moved last and taken as one)
        axes = _normalize_axis_tuple(axis, a.ndim)
        if len(axes) == 1:
            p, pax = sort(a, axis=axes[0]), axes[0]
        else:
            b = _axes_last(a, axes)
            p, pax = sort(b, axis=-1), b.ndim - 1
    ix = _keepdims_out_index(out, a.ndim, axis, keepdims)
    n = p.shape[pax]
    k = n // 2
    mid = [slice(None)] * p.ndim
    mid[pax] = slice(k, k + 1) if n % 2 else slice(k - 1, k + 1)
    last = p[(slice(None),) * pax + (-1,)] if n else None
    nans = isnan(last) if n and p.dtype.kind in "fc" else None
    nanny = nans is not None and bool(asarray(nans).any())
    tgt = out if ix is Ellipsis else empty(asarray(out[ix]).shape, dtype=out.dtype)
    part = p[tuple(mid)]
    # (np.copyto's same-kind rule for the NaN: a float into a float or complex out, a complex into a complex one)
    refused = nanny and isinstance(out, ndarray) and out.dtype.kind not in ("c" if p.dtype.kind == "c" else "fc")
    if refused:
        # (NumPy writes the mean, then refuses the NaN's copy: a middle NaN, which no integer out can hold, is written
        # as 0 here where NumPy writes its conversion's garbage)
        part = where(isnan(part), 0, part)
    _mean0(part, axis=pax, out=tgt)
    if refused:
        if ix is not Ellipsis:
            out[ix] = tgt
        raise TypeError("Cannot cast array data from dtype('%s') to dtype('%s') according to the rule 'same_kind'"
                        % (p.dtype.name, out.dtype.name))
    if nanny:
        tgt[...] = where(nans, last, tgt)
    if ix is not Ellipsis:
        out[ix] = tgt
    return out


def quantile(a, q, axis=None, out=None, overwrite_input=False, method="linear", keepdims=False):
    return _quantile(a, asarray(q), type(q) in (int, float), axis, method, keepdims, "Quantiles must be in the range [0, 1]",
                     out)


# (NumPy's method names, in its order (its error message lists them), and each continuous method's virtual index:
# Hyndman and Fan's alpha, beta, as NumPy's _compute_virtual_index computes it, #1910)
_QUANTILE_METHODS = ("inverted_cdf", "averaged_inverted_cdf", "closest_observation", "interpolated_inverted_cdf", "hazen",
                     "weibull", "linear", "median_unbiased", "normal_unbiased", "lower", "higher", "midpoint", "nearest")
_QUANTILE_ALPHA_BETA = {"interpolated_inverted_cdf": (0, 1), "hazen": (0.5, 0.5), "weibull": (0, 0),
                        "median_unbiased": (1 / 3.0, 1 / 3.0), "normal_unbiased": (3 / 8.0, 3 / 8.0)}


def _quantile_virtual_index(method, n, q):
    if method == "linear":
        return (n - 1) * q
    if method == "midpoint":
        return 0.5 * (floor((n - 1) * q) + ceil((n - 1) * q))
    if method == "averaged_inverted_cdf":
        return n * q - 1
    alpha, beta = _QUANTILE_ALPHA_BETA[method]
    return n * q + (alpha + q * (1 - alpha - beta)) - 1


def _quantile(a, qa, weak_q, axis, method, keepdims, out_of_range, out=None):
    if qa.dtype.kind == "c":
        raise TypeError("ufunc 'floor' not supported for the input types, and the inputs could not be safely coerced to any "
                        "supported types according to the casting rule ''safe''")
    # (NumPy's _quantile, step for step, so the result's dtype and bits are NumPy's: the virtual index (n-1)*q in q's
    # own dtype (a float32 q gives a float32 index, #1866), gamma its fractional part in that dtype (a Python float when
    # q was a Python int or float: weak, so float32 data stays float32), method="midpoint"'s gamma 0 where the index is
    # an integer and 0.5 elsewhere (#1866), then NumPy's _lerp with its dtype promotion: a weak q keeps float32 data
    # float32, a strong float64 q promotes the result)
    a = asarray(a)
    if a.dtype.kind == "c":
        raise TypeError("a must be an array of real numbers")  # (NumPy's quantile and percentile; median takes them)
    # (keepdims puts q's dimensions first, then the data's with the reduced one kept as 1, every one for axis=None,
    # each of several axes)
    nd, all_axes, axes = a.ndim, axis is None, None
    if axis is None:
        a, axis = a.ravel(), 0
    else:
        # (the axes as NumPy's _ureduce reads them, normalize_axis_tuple's: one or several, a list, an array or a
        # range, moved last and taken as one; keepdims keeps each of them)
        axes = _normalize_axis_tuple(axis, a.ndim)
        a = _axes_last(a, axes)
        axis = a.ndim - 1
    s = _large_rows(a, "quantile", qa, method) if method in _QUANTILE_METHODS else None  # (axis is a's last)
    if s is None:
        s = moveaxis(sort(a, axis=axis), axis, -1)
    n = s.shape[-1]
    if method not in _QUANTILE_METHODS:
        raise ValueError("%r is not a valid method. Use one of: dict_keys(%r)" % (method, list(_QUANTILE_METHODS)))
    # (NumPy's _quantile_is_valid checks a q of more than one dimension, or of 10 values or more, by its min and max:
    # an empty one so refused, with min's error; a short 1-d q one value at a time, below)
    if qa.ndim != 1 or qa.size >= 10:
        qa.min()
    # (out=, #2046: NumPy's _ureduce indexes it to drop the dimensions keepdims keeps, writes the result there and returns
    # out itself; the methods that take elements write as np.take does, the others as _lerp's ufuncs do)
    # (written through an index rather than a view: out[..., 0] with no slice left is a 0-d array in NumPy; ox is the
    # array written, ix its index, ov what is there now)
    takes = method in ("inverted_cdf", "closest_observation", "lower", "higher", "nearest") or (
        method == "linear" and qa.dtype.kind in "iub")
    ox, ix, ov, odt = out, Ellipsis, out, None
    if out is not None:
        if keepdims:
            ix = (Ellipsis,) + ((0,) * nd if all_axes else tuple(0 if (i in axes if axes is not None else i == axis % nd)
                                                                else slice(None) for i in range(nd)))
            out[ix]  # (indexed first, as _ureduce indexes it: a tuple or list refuses that itself)
        elif not takes and isinstance(out, tuple):
            # (the ufuncs' out= as a tuple: one entry, an array, or None for a new result, which is computed and the
            # tuple returned, as NumPy returns out)
            if len(out) != 1:
                raise ValueError("The 'out' tuple must have exactly one entry per ufunc output")
            if out[0] is None:
                _quantile(a, qa, weak_q, -1 if all_axes else axis, method, False, out_of_range)
                return out
            ox = out[0]
        if isinstance(ox, ndarray):
            ov, odt = asarray(ox[ix]), ox.dtype
    if qa.size == 0:
        # (an empty q: an empty result, of the dtype a q of its dtype gives, its shape q's then the data's but the
        # reduced axis)
        # (the dtype from one element of the data's dtype, so empty data gives it too; float data with nothing along the
        # axis raises as NumPy's NaN check does, reading the last element)
        if n == 0 and s.dtype.kind == "f":
            raise IndexError("index -1 is out of bounds for axis 0 with size 0")
        dt = _quantile(zeros(1, dtype=s.dtype), zeros(1, dtype=qa.dtype), weak_q, -1, method, False, out_of_range).dtype
        res = empty(qa.shape + s.shape[:-1], dtype=dt)
        if out is not None:
            _quantile_out_check(res.shape, res.dtype, ox, ov, takes)
            return out
        return _quantile_keepdims(res, qa, nd, all_axes, axis, keepdims, axes)
    vals, ovals = [], []
    for qq in qa.ravel():
        if not (0 <= qq <= 1):
            raise ValueError(out_of_range)
        # (an integer q, 0 or 1, under "linear": the element itself, in the data's dtype, as NumPy takes it)
        if method == "linear" and qa.dtype.kind in "iub":
            vals.append(s[..., int((n - 1) * qq)])
            continue
        # (the discrete methods: an index, the element itself; NumPy's _inverted_cdf, _closest_observation, and the
        # floor, ceil and around of (n-1)*q)
        if method in ("inverted_cdf", "closest_observation"):
            index = n * qq - 1 if method == "inverted_cdf" else n * qq - 1 - 0.5
            prev = floor(index)
            g = index - prev
            take_prev = g == 0 if method == "inverted_cdf" else (g == 0 and prev % 2 == 1)
            k = _builtins.max(int(prev if take_prev else prev + 1), 0)
            if k >= n > 0:  # (n q - 1 in an unsigned q's own type, at 0: NumPy's partition refuses it)
                raise ValueError(f"kth(={k}) out of bounds ({n})")
            vals.append(s[..., k])
            continue
        if method in ("lower", "higher", "nearest"):
            virtual = (n - 1) * qq
            k = {"lower": _math.floor, "higher": _math.ceil, "nearest": _builtins.round}[method](float(virtual))
            vals.append(s[..., int(k)])
            continue
        virtual = _quantile_virtual_index(method, n, qq)
        # (NumPy's _get_indexes: past the last index both neighbours are the last element, below 0 both the first; and
        # gamma is taken from those neighbours' index, as NumPy's _get_gamma takes it)
        lo = int(_math.floor(float(virtual)))
        if virtual >= n - 1:
            lo = hi = -1
        elif virtual < 0:
            lo = hi = 0
        else:
            hi = lo + 1
        gamma = virtual - lo
        if method == "midpoint":
            gamma = asarray(0.0 if virtual % 1 == 0 else 0.5, dtype=asarray(virtual).dtype)[()]
        elif method == "averaged_inverted_cdf":
            gamma = asarray(0.5 if gamma == 0 else 1.0, dtype=asarray(virtual).dtype)[()]
        prev, nxt = s[..., lo], s[..., hi]
        diff_b_a = nxt - prev
        if weak_q:
            # (a Python float weight, as NumPy makes gamma: weak, so for float32 data it and 1 - gamma are rounded to
            # float32 before the loop, as NEP 50 casts a weak scalar; the arithmetic then stays float32)
            g = float(gamma)
            w, w1 = (float32(g), float32(1 - g)) if asarray(diff_b_a).dtype == float32 else (g, 1 - g)
        else:
            w, w1 = gamma, 1 - gamma
        vals.append(nxt - diff_b_a * w1 if gamma >= 0.5 else prev + diff_b_a * w)  # NumPy's _lerp
        if odt is not None and odt.kind in "fc":
            # (into out, NumPy's _lerp adds into out, then subtracts where gamma >= 1/2 with dtype=out's dtype: that
            # subtraction is in out's dtype, its operands converted to it first)
            ovals.append(asarray(nxt).astype(odt) - asarray(diff_b_a * w1).astype(odt) if gamma >= 0.5 else vals[-1])
        # (an out of another kind is refused below, as _lerp's add refuses it)
    res = array(vals) if qa.ndim else asarray(vals[0])
    if qa.ndim:
        res = res.reshape(qa.shape + res.shape[1:])
    # (a slice with a NaN: NumPy's result there is that slice's last sorted element, the NaN, #1909; a 0-d result is
    # that element itself, in the data's dtype; an empty q has no result to fill)
    if out is not None:
        _quantile_out_check(res.shape, res.dtype, ox, ov, takes)
        # (a slice with a NaN: NumPy copies its last sorted element, the NaN, into out, by np.copyto's same-kind rule; an
        # out that can't hold it is refused, here before anything is written)
        nans = asarray(isnan(s[..., -1])) if s.dtype.kind == "f" and res.size else None
        if nans is not None and nans.any() and odt.kind not in "fc":
            raise TypeError("Cannot cast array data from dtype('%s') to dtype('%s') according to the rule 'same_kind'"
                            % (s.dtype.name, odt.name))
        if takes:
            ox[ix] = res  # (as np.take writes: any conversion)
        else:
            ores = array(ovals) if qa.ndim else asarray(ovals[0])
            ox[ix] = ores.reshape(res.shape) if qa.ndim else ores
        if nans is not None and nans.any():
            ox[ix] = where(nans, s[..., -1], asarray(ox[ix]))
        return out
    if s.dtype.kind == "f" and res.size:
        nans = asarray(isnan(s[..., -1]))
        if nans.any():
            res = asarray(s[..., -1]) if res.ndim == 0 else where(nans, s[..., -1], res).astype(res.dtype)
    return _quantile_keepdims(res, qa, nd, all_axes, axis, keepdims, axes)


def _quantile_out_check(shape, dt, ox, ov, takes):
    # (NumPy's own refusals of an out, in its order: np.take wants an array of exactly the result's shape and converts
    # anything into it; _lerp's add wants an array its float result can be cast to by the same-kind rule, and a shape
    # the result broadcasts to)
    if takes:
        if not isinstance(ox, ndarray):
            raise TypeError("output must be an array")
        if ov.shape != tuple(shape):
            raise ValueError("output array does not match result of ndarray.take")
        return
    if not isinstance(ox, ndarray):
        raise TypeError("return arrays must be of ArrayType")
    if ov.dtype.kind not in "fc":
        raise TypeError("Cannot cast ufunc 'add' output from dtype('%s') to dtype('%s') with casting rule 'same_kind'"
                        % (dt.name, ov.dtype.name))
    try:
        b = broadcast_shapes(tuple(shape), ov.shape)
    except ValueError:
        raise ValueError("operands could not be broadcast together with shapes %s %s %s "
                         % (_shape_text(shape), _shape_text(shape), _shape_text(ov.shape))) from None
    if b != ov.shape:
        raise ValueError("non-broadcastable output operand with shape %s doesn't match the broadcast shape %s"
                         % (_shape_text(ov.shape), _shape_text(b)))


def _quantile_keepdims(res, qa, nd, all_axes, axis, keepdims, axes=None):
    if keepdims:
        if all_axes:
            res = asarray(res).reshape(qa.shape + (1,) * nd)
        elif axes is not None:
            res = expand_dims(res, tuple(qa.ndim + x for x in axes))
        else:
            res = expand_dims(res, qa.ndim + axis % nd)
    return res if res.ndim else res[()]


def percentile(a, q, axis=None, out=None, overwrite_input=False, method="linear", keepdims=False):
    # (q/100 as NumPy divides it, in q's dtype; a Python int or float q stays weak, so float32 data stays float32)
    return _quantile(a, true_divide(asarray(q), 100), type(q) in (int, float), axis, method, keepdims,
                     "Percentiles must be in the range [0, 100]", out)


def average(a, axis=None, weights=None, returned=False, *, keepdims=False):
    a = asarray(a)
    if axis is not None:
        # (NumPy's normalize_axis_tuple: a list, an array or a range taken; mean then gets the tuple)
        axis = _normalize_axis_tuple(axis, a.ndim, argname="axis")
    if weights is None and a.dtype.kind == "O":
        from numpy._object_loops import average
        return average(a, axis, None, returned, keepdims)
    if weights is None:
        avg = _mean0(a, axis, keepdims=keepdims)
        # (as NumPy: the weight count in the average's own type, sum_of_weights being of retval's type; a.size over
        # avg.size, so an average with no elements raises ZeroDivisionError as NumPy's does)
        scl = avg.dtype.type(a.size / avg.size)
    else:
        w = asarray(weights)
        if w.shape != a.shape:
            # (as NumPy's _weights_are_valid: weights of another shape than a's need an axis, and must have exactly
            # the shape of a along those axes; then they are set to broadcast along them)
            if axis is None:
                raise TypeError("Axis must be specified when shapes of a and weights differ.")
            if w.shape != tuple(a.shape[ax] for ax in axis):
                raise ValueError("Shape of weights must be consistent with shape of a along specified axis.")
            w = _np.transpose(w, sorted(range(len(axis)), key=lambda i: axis[i]))
            w = w.reshape(tuple(n if ax in axis else 1 for ax, n in enumerate(a.shape)))
        if a.dtype.kind == "O" or w.dtype.kind == "O":
            from numpy._object_loops import average
            return average(a, axis, w, returned, keepdims)
        # (as NumPy: products and sums in the result dtype, float64 at least for integer or bool values, so integer
        # weights never wrap; and weights summing to zero are refused, not divided by)
        rd = result_type(a.dtype, w.dtype, "f8") if a.dtype.kind in "iub" else result_type(a.dtype, w.dtype)
        w = broadcast_to(w, a.shape).astype(rd)
        scl = _sum0(w, axis, keepdims=keepdims)
        if _any0(scl == 0.0):
            raise ZeroDivisionError("Weights sum to zero, can't be normalized")
        avg = _sum0(a.astype(rd) * w, axis, keepdims=keepdims) / scl
    if returned:
        # (as NumPy: returned's truth taken once; the sum of weights broadcast to the average's shape, a writable copy)
        if scl.shape != avg.shape:
            scl = broadcast_to(scl, avg.shape).copy()
        return avg, scl
    return avg


def _object_numbers(x):
    # (x as an array for gradient, which subtracts objects exactly, as NumPy; text and None are refused)
    try:
        a = asarray(x)
    except NotImplementedError:
        return asarray(x, dtype=float64)
    if a.dtype.kind == "O":
        _number_array(a)
    return a


def _number_array(x):
    # (x as an array for cov or gradient, which compute with floats where NumPy keeps objects, a Fraction or a large
    # integer; a list of integers beyond 2**53, which the runtime has no int64 array for, as floats too. Text and None
    # are refused, as their arithmetic would be)
    try:
        a = asarray(x)
    except NotImplementedError:
        return asarray(x, dtype=float64)
    if a.dtype.kind != "O":
        return a
    for v in a.flat:
        if v is None or isinstance(v, (str, bytes)):
            raise TypeError("unsupported operand type(s) for -: '%s' and '%s'" % (type(v).__name__, type(v).__name__))
    return a.astype(float64)


def cov(m, y=None, rowvar=True, bias=False, ddof=None, fweights=None, aweights=None, *, dtype=None):
    # (cov and corrcoef ported from NumPy 2.5.1's, numpy/lib/_function_base_impl.py, BSD 3-Clause; NOTICE.md)
    if ddof is not None and ddof != int(ddof):
        raise ValueError("ddof must be integer")
    m = _number_array(m)
    if m.ndim > 2:
        raise ValueError("m has more than 2 dimensions")
    if y is not None:
        y = _number_array(y)
        if y.ndim > 2:
            raise ValueError("y has more than 2 dimensions")
    if dtype is None:
        dtype = result_type(m, float64) if y is None else result_type(m, y, float64)

    X = array(m, ndmin=2, dtype=dtype)
    if not rowvar and m.ndim != 1:
        X = X.T
    if X.shape[0] == 0:
        return array([]).reshape(0, 0)
    if y is not None:
        y = array(y, copy=None, ndmin=2, dtype=dtype)
        if not rowvar and y.shape[0] != 1:
            y = y.T
        X = concatenate((X, y), axis=0)

    if ddof is None:
        ddof = 1 if bias == 0 else 0

    # (the product of the frequencies and the weights)
    w = None
    if fweights is not None:
        fweights = asarray(fweights, dtype=float)
        if not _all0(fweights == around(fweights)):
            raise TypeError("fweights must be integer")
        if fweights.ndim > 1:
            raise RuntimeError("cannot handle multidimensional fweights")
        if fweights.shape[0] != X.shape[1]:
            raise RuntimeError("incompatible numbers of samples and fweights")
        if _any0(fweights < 0):
            raise ValueError("fweights cannot be negative")
        w = fweights
    if aweights is not None:
        aweights = asarray(aweights, dtype=float)
        if aweights.ndim > 1:
            raise RuntimeError("cannot handle multidimensional aweights")
        if aweights.shape[0] != X.shape[1]:
            raise RuntimeError("incompatible numbers of samples and aweights")
        if _any0(aweights < 0):
            raise ValueError("aweights cannot be negative")
        # (a new array, where NumPy multiplies the caller's own float64 fweights in place)
        w = aweights if w is None else w * aweights

    if w is None:
        n = X.shape[1]
        if n and X.dtype == complex64:
            # (the quotient taken in double, then rounded, as NumPy's mean: equal samples leave no residue)
            avg = (_sum0(X, axis=1) / float64(n)).astype(complex64)
        else:
            avg = _mean0(X, axis=1)
        fact = n - ddof
    else:
        avg, w_sum = average(X, axis=1, weights=w, returned=True)
        w_sum = w_sum[0]
        if ddof == 0:
            fact = w_sum
        elif aweights is None:
            fact = w_sum - ddof
        else:
            fact = w_sum - ddof * _sum0(w * aweights) / w_sum
    if fact <= 0:
        import warnings
        warnings.warn("Degrees of freedom <= 0 for slice", RuntimeWarning, stacklevel=2)
        fact = 0.0

    X -= avg[:, None]
    c = dot(X, (X if w is None else X * w).T.conj())
    c *= true_divide(1, fact)
    return c.squeeze()


def corrcoef(x, y=None, rowvar=True, *, dtype=None):
    c = cov(x, y, rowvar, dtype=dtype)
    if c.ndim == 0:
        # (one variable: nan for a covariance of nan, inf or 0, else 1)
        return c / c
    stddev = sqrt(diag(c).real)
    c /= stddev[:, None]
    c /= stddev[None, :]
    # (the real and the imaginary parts clipped to [-1, 1] each, as NumPy's)
    clip(c.real, -1, 1, out=c.real)
    if iscomplexobj(c):
        clip(c.imag, -1, 1, out=c.imag)
    return c


# ------------------------------------------------------------------ shapes

def shape(a):
    # (NumPy asks an array-like, a scipy.sparse array say, for its own shape, ndim and transpose. Scalars and
    # sequences, which have none, are told by type: a caught AttributeError costs more than the answer)
    t = _type(a)
    if t is int or t is float or t is list or t is tuple or t is _pybool or t is complex or t in _METHODLESS:
        return asarray(a).shape
    try:
        return a.shape
    except AttributeError:
        return asarray(a).shape


def ndim(a):
    t = _type(a)
    if t is int or t is float or t is list or t is tuple or t is _pybool or t is complex or t in _METHODLESS:
        return asarray(a).ndim
    try:
        return a.ndim
    except AttributeError:
        return asarray(a).ndim


def size(a, axis=None):
    a = asarray(a)
    return a.size if axis is None else a.shape[axis]


def _reshape_order(order):
    # (NumPy's order argument for reshaping: 'C', 'F' or 'A', in either case, as str or bytes; None is 'C')
    if order is None:
        return "C"
    if isinstance(order, bytes):
        order = order.decode("latin-1")
    if not isinstance(order, str):
        raise TypeError("order must be str, not %s" % type(order).__name__)
    o = order.upper()
    if o == "K":
        raise ValueError("order 'K' is not permitted for reshaping")
    if o not in ("C", "F", "A"):
        raise ValueError("order must be one of 'C', 'F', 'A', or 'K' (got %r)" % order)
    return o


def _reshape(a, shape, order="C", copy=None):
    o = _reshape_order(order)
    if o == "A":
        o = "F" if a.flags.f_contiguous and not a.flags.c_contiguous else "C"
    # (copy: None a copy only where the strides need one, True always, False never; a string refused, as NumPy's
    # PyArray_CopyConverter does, never taken by its truth)
    if isinstance(copy, str):
        raise ValueError("strings are not allowed for 'copy' keyword. Use True/False/None instead.")
    # (an array as the shape is a sequence of sizes, as a list is)
    return _np.reshape(a, a.shape if shape is None else shape, o, 0 if copy is None else 1 if copy else 2)


def reshape(a, shape=_NoValue, order="C", *, newshape=None, copy=None):
    if shape is _NoValue and newshape is None:
        raise TypeError("reshape() missing 1 required positional argument: 'shape'")
    return _method_result(a, _reshape(asarray(a), newshape if shape is _NoValue else shape, order, copy))


def _m_reshape(self, *shape, order="C", copy=None):
    return _reshape(self, shape[0] if len(shape) == 1 else shape, order, copy)


def _ravel_order(a, order):
    # C as is, F reversed, A as F for exclusively Fortran-contiguous
    # arrays, K in NumPy's nditer memory order.
    o = _array_order(order, "C")
    if a.ndim <= 1 or o == "C":
        return a
    if o == "A":
        if not (a.flags.f_contiguous and not a.flags.c_contiguous):
            return a
        o = "F"
    if o == "F":
        return a.transpose()
    # (NumPy's nditer axis order, npyiter_find_best_axis_ordering: an insertion sort, innermost axis first, by
    # |stride|, where a zero stride (a broadcast or length-1 axis) is ambiguous and never decides a move)
    st = [0 if a.shape[i] == 1 else a.strides[i] for i in range(a.ndim)]
    perm = list(range(a.ndim - 1, -1, -1))
    for i0 in range(1, len(perm)):
        ipos, s0 = i0, st[perm[i0]]
        for i1 in range(i0 - 1, -1, -1):
            s1 = st[perm[i1]]
            if s0 != 0 and s1 != 0:
                if abs(s1) <= abs(s0):
                    break
                ipos = i1
        perm.insert(ipos, perm.pop(i0))
    return a.transpose(perm[::-1])


def ravel(a, order="C"):
    a = asarray(a)
    return _np.ravel(_ravel_order(a, order))


def transpose(a, axes=None):
    t = _type(a)
    if t is ndarray or t is int or t is float or t is list or t is tuple or t is _pybool or t is complex or isinstance(a, generic):
        return _np.transpose(asarray(a), axes)
    if _own(a):
        method = getattr(a, "transpose", None)
        if method is not None:
            # (a TypeError sends NumPy back to the array, too)
            try:
                return method(axes)
            except TypeError:
                pass
    return _method_result(a, _np.transpose(asarray(a), axes))


def swapaxes(a, axis1, axis2):
    return _method_result(a, asarray(a).swapaxes(axis1, axis2))


def moveaxis(a, source, destination):
    a = asarray(a)
    src = _normalize_axis_tuple(source, a.ndim, "source")
    dst = _normalize_axis_tuple(destination, a.ndim, "destination")
    if len(src) != len(dst):
        raise ValueError("`source` and `destination` arguments must have the same number of elements")
    order = [i for i in range(a.ndim) if i not in src]
    for d, s in sorted(zip(dst, src)):
        order.insert(d, s)
    return _np.transpose(a, order)


def squeeze(a, axis=None):
    r = _squeeze(a, axis)
    return r[()] if isinstance(a, generic) else _method_result(a, r)


def _squeeze(a, axis):
    if not isinstance(a, ndarray):
        a = asarray(a)
    if axis is None:
        return a.reshape(tuple(n for n in a.shape if n != 1))
    from _operator import index
    # (the axes as NumPy's multi-axis conversion reads them: a bool refused, each an index that fits a C long and a C
    # int, in bounds and not repeated, checked one by one in order; a 0-d array takes the single axis 0 or -1 as none)
    if isinstance(axis, tuple):
        axes = []
        for x in axis:
            if isinstance(x, (_builtins.bool, bool_)):
                raise TypeError("integers are required for the axis tuple elements")
            x = index(x)
            if not -2 ** 63 <= x < 2 ** 63:
                raise OverflowError("Python int too large to convert to C long")
            if not -2 ** 31 <= x < 2 ** 31:
                raise ValueError("integer won't fit into a C int")
            if not -a.ndim <= x < a.ndim:
                raise _AxisError(x, a.ndim)
            if x % a.ndim in axes:
                raise ValueError("duplicate value in 'axis'")
            axes.append(x % a.ndim)
    else:
        if isinstance(axis, (_builtins.bool, bool_)):
            raise TypeError("an integer is required for the axis")
        x = index(axis)
        if not -2 ** 63 <= x < 2 ** 63:
            raise OverflowError("Python int too large to convert to C long")
        if not -2 ** 31 <= x < 2 ** 31:
            raise ValueError("integer won't fit into a C int")
        if a.ndim == 0 and x in (0, -1):
            return a.reshape(())
        if not -a.ndim <= x < a.ndim:
            raise _AxisError(x, a.ndim)
        axes = [x % a.ndim]
    for x in axes:
        if a.shape[x] != 1:
            raise ValueError("cannot select an axis to squeeze out which has size not equal to one")
    return a.reshape(tuple(n for i, n in enumerate(a.shape) if i not in axes))


def expand_dims(a, axis):
    a = asarray(a)
    axes = axis if isinstance(axis, (tuple, list)) else [axis]
    nd = a.ndim + len(axes)
    axes = _normalize_axis_tuple(axes, nd)
    it = iter(a.shape)
    return a.reshape([1 if i in axes else next(it) for i in range(nd)])


def atleast_1d(*arys):
    res = [a if a.ndim >= 1 else a.reshape(1) for a in map(asarray, arys)]
    return res[0] if len(res) == 1 else tuple(res)


def atleast_2d(*arys):
    res = []
    for a in arys:
        a = asarray(a)
        res.append(a.reshape(1, 1) if a.ndim == 0 else a.reshape(1, -1) if a.ndim == 1 else a)
    return res[0] if len(res) == 1 else tuple(res)


def atleast_3d(*arys):
    res = []
    for a in arys:
        a = asarray(a)
        if a.ndim == 0:
            a = a.reshape(1, 1, 1)
        elif a.ndim == 1:
            a = a.reshape(1, -1, 1)
        elif a.ndim == 2:
            a = a.reshape(a.shape + (1,))
        res.append(a)
    return res[0] if len(res) == 1 else tuple(res)


def concatenate(arrays, axis=0, out=None, dtype=None, *, casting="same_kind"):
    arrays = list(arrays)
    if out is None and dtype is None and type(casting) is str and casting == "same_kind":
        if axis is None:
            weak = [type(x) in (int, float, complex) for x in arrays]
            if True in weak and False in weak:
                arrays = [x if w else asarray(x) for x, w in zip(arrays, weak)]
                # (a Python number takes the arrays' type where it can; NumPy wraps one that doesn't fit, here an error)
                to = result_type(*arrays)
                arrays = [array(x, to) if w else x for x, w in zip(arrays, weak)]
        return _np.concatenate(arrays, _axis_arg(axis))
    return _concatenate_to(arrays, _axis_arg(axis), out, dtype, casting)


def _joined_shape(arrays, axis):
    if axis is None and arrays:
        return (_builtins.sum([a.size for a in arrays]),)
    first = arrays[0].shape if arrays else ()
    nd = len(first)
    if nd and -nd <= axis < nd:
        axis %= nd
        before, after, n = first[:axis], first[axis + 1:], 0
        for a in arrays:
            s = a.shape
            if len(s) != nd or s[:axis] != before or s[axis + 1:] != after:
                break
            n += s[axis]
        else:
            return before + (n,) + after
    # (they do not fit: joining them raises the error)
    return _np.concatenate([broadcast_to(False, a.shape) for a in arrays], axis).shape


def _concatenate_to(arrays, axis, out, dtype, casting):
    same_kind = type(casting) is str and casting == "same_kind"
    if not same_kind:
        can_cast(bool_, bool_, casting)  # (its errors for the mode)
        casting = bytes.decode(casting, "latin-1") if isinstance(casting, bytes) else str.__str__(casting)
    if out is not None:
        if dtype is not None:
            raise TypeError("concatenate() only takes `out` or `dtype` as an argument, but both were provided.")
        if not isinstance(out, ndarray):
            raise TypeError("'out' must be an array")
    arrays = [asarray(a) for a in arrays]
    if out is None and dtype is None:
        r = _np.concatenate(arrays, axis)
        to = r.dtype
    else:
        # (the shapes are checked first, then out, then the casts)
        shape = _joined_shape(arrays, axis)
        if out is not None:
            if axis is None and out.ndim != 1:
                raise ValueError("Output array must be 1D")
            if out.ndim != len(shape):
                raise ValueError("Output array has wrong dimensionality")
            if out.shape != shape:
                raise ValueError("Output array is the wrong " + ("size" if axis is None else "shape"))
        r, to = None, _np_dtype(dtype) if out is None else out.dtype
    for a in arrays:
        if a.dtype == to or (same_kind and _KIND_RANK.get(a.dtype.kind, 9) <= _KIND_RANK.get(to.kind, -1)):
            continue
        if a.dtype.kind == "O" and to.kind == "U" and not to.itemsize:
            raise TypeError("cannot cast dtype object to <class 'numpy.dtypes.StrDType'>.")
        if not can_cast(a.dtype, to, casting):
            raise TypeError("Cannot cast array data from %r to %r according to the rule %r" % (a.dtype, to, casting))
    if r is None:
        # (each operand by itself: a common type would have made the ints beside floats 1.0 before they are strings)
        native = to if to.isnative else to.newbyteorder("=")
        r = _np.concatenate([a if a.dtype == native else a.astype(native, copy=False) for a in arrays], axis, arrays)
        if native is not to:
            r = r.astype(to)
    return _out(r, out)


concat = concatenate


def _r_linspace(start, stop, num):
    if stop is None:
        # Subtraction with None operates on Python objects. An empty
        # endpoint has no element to subtract and keeps the sample axis.
        a = asarray(start)
        if not a.size:
            return empty((num,) + a.shape, dtype=object)
        raise TypeError(f"unsupported operand type(s) for -: 'NoneType' and '{type(a.item(0)).__name__}'")
    if isinstance(start, (list, tuple, range)):
        start = asarray(start)
    if isinstance(stop, (list, tuple, range)):
        stop = asarray(stop)
    dt = result_type(start, stop, float(num))
    with errstate(over="ignore", invalid="ignore"):
        return _inexact_linspace(start, stop, num, True, dt)[0]


class _AxisConcatenator:
    """Translates slice objects to concatenation along an axis: the class of
    np.r_ and np.c_.  Ported from NumPy 2.5.1's lib/_index_tricks_impl.py
    (AxisConcatenator), BSD-3-Clause; NOTICE.md.  The 'r' and 'c' directives
    and a string expression make an np.matrix, which Sagebrush does not have:
    they raise NotImplementedError."""
    __slots__ = ("axis", "matrix", "ndmin", "trans1d")

    def __init__(self, axis=0, matrix=False, ndmin=1, trans1d=-1):
        self.axis, self.matrix, self.trans1d, self.ndmin = axis, matrix, trans1d, ndmin

    def __getitem__(self, key):
        if isinstance(key, str):
            raise NotImplementedError("np.r_ of a string expression makes an np.matrix, which is not in Sagebrush")
        if not isinstance(key, tuple):
            key = (key,)
        trans1d, ndmin, axis = self.trans1d, self.ndmin, self.axis
        objs, result_type_objs = [], []
        for k, item in enumerate(key):
            scalar = False
            if isinstance(item, slice):
                start = 0 if item.start is None else item.start
                step = 1 if item.step is None else item.step
                if isinstance(step, (complexfloating, complex)):
                    # (a complex step: that many points from start to stop, inclusive, in NumPy's linspace dtype,
                    # result_type(start, stop, float): float32 endpoints give float32 points)
                    newobj = _r_linspace(start, item.stop, int(_builtins.abs(step)))
                else:
                    newobj = _grid_arange(start, item.stop, step)
                if ndmin > 1:
                    newobj = array(newobj, copy=False, ndmin=ndmin)
                    if trans1d != -1:
                        newobj = swapaxes(newobj, -1, trans1d)
            elif isinstance(item, str):
                if k != 0:
                    raise ValueError("special directives must be the first entry.")
                if item in ("r", "c"):
                    raise NotImplementedError("np.r_[%r, ...] makes an np.matrix, which is not in Sagebrush" % item)
                if "," in item:
                    vec = item.split(",")
                    try:
                        axis, ndmin = [int(x) for x in vec[:2]]
                        if len(vec) == 3:
                            trans1d = int(vec[2])
                        continue
                    except Exception as e:
                        raise ValueError("unknown special directive %r" % (item,)) from e
                try:
                    axis = int(item)
                    continue
                except (ValueError, TypeError) as e:
                    raise ValueError("unknown special directive") from e
            elif type(item) in (int, float, complex, bool, bytes, memoryview) or isinstance(item, generic):
                scalar = True
                newobj = item
            else:
                item_ndim = ndim(item)
                newobj = array(asarray(item), copy=False, subok=True, ndmin=ndmin)
                if trans1d != -1 and item_ndim < ndmin:
                    # (a lower-dimensional item's own axes moved to trans1d, the new ones around them)
                    k2 = ndmin - item_ndim
                    k1 = trans1d
                    if k1 < 0:
                        k1 += k2 + 1
                    defaxes = list(range(ndmin))
                    newobj = transpose(newobj, defaxes[:k1] + defaxes[k2:] + defaxes[k1:k2])
            objs.append(newobj)
            result_type_objs.append(item if scalar else newobj.dtype)
        if result_type_objs:
            final_dtype = result_type(*result_type_objs)
            for i, obj in enumerate(objs):
                if not isinstance(obj, ndarray):
                    objs[i] = array(obj, copy=None, subok=True, ndmin=ndmin, dtype=final_dtype)
                elif obj.dtype != final_dtype:
                    objs[i] = _cast_k(obj, final_dtype)
        return concatenate(objs, axis=axis)

    def __len__(self):
        return 0


class _RClass(_AxisConcatenator):
    """np.r_: concatenation along the first axis (slices are ranges)."""
    __slots__ = ()

    def __init__(self):
        _AxisConcatenator.__init__(self, 0)


class _CClass(_AxisConcatenator):
    """np.c_: 1-D items stacked as columns, concatenated along the last axis."""
    __slots__ = ()

    def __init__(self):
        _AxisConcatenator.__init__(self, -1, ndmin=2, trans1d=0)


r_ = _RClass()
c_ = _CClass()


# Index expressions and open meshes follow NumPy 2.5.1's
# lib/_index_tricks_impl.py (BSD-3-Clause, see NOTICE.md).
class _IndexExpression:
    """Capture subscription syntax as an index, optionally always a tuple."""

    def __init__(self, maketuple):
        self.maketuple = maketuple

    def __getitem__(self, item):
        if self.maketuple and not isinstance(item, tuple):
            return (item,)
        return item


index_exp = _IndexExpression(True)
s_ = _IndexExpression(False)


def ix_(*args):
    """Open mesh for indexing every combination of the supplied 1-D indices."""
    result = []
    for axis, arg in enumerate(args):
        # asarray keeps a memoryview's native format, strides and storage.
        a = asarray(arg)
        if a.ndim != 1:
            raise ValueError("Cross index must be 1 dimensional")
        if not a.size and not isinstance(arg, ndarray):
            a = a.astype(intp)
        if a.dtype.kind == "b":
            a = nonzero(a)[0]
        shape = [1] * len(args)
        shape[axis] = a.size
        result.append(a.reshape(shape))
    return tuple(result)


class ndindex:
    """Iterate over index tuples in C order, last dimension fastest."""

    def __init__(self, *shape):
        if len(shape) == 1 and isinstance(shape[0], tuple):
            shape = shape[0]
        if _builtins.min(shape, default=0) < 0:
            raise ValueError("negative dimensions are not allowed")
        # A counter avoids materializing the ranges of a Cartesian product.
        self._shape = tuple(_index(d) for d in shape)
        self._next = None if 0 in self._shape else [0] * len(shape)

    def __iter__(self):
        return self

    def __next__(self):
        pos = self._next
        if pos is None:
            raise StopIteration
        index = tuple(pos)
        for axis in reversed(range(len(pos))):
            pos[axis] += 1
            if pos[axis] < self._shape[axis]:
                return index
            pos[axis] = 0
        self._next = None
        return index


class ndenumerate:
    """Iterate over (index tuple, value) pairs of an array in C order."""

    def __init__(self, arr):
        self._array = asarray(arr)
        self._indices = ndindex(self._array.shape)

    def __iter__(self):
        return self

    def __next__(self):
        index = next(self._indices)
        return index, self._array[index]


def _index_size(dims, message):
    # Each partial product must fit intp, even if a later dimension is zero.
    size = 1
    for d in dims:
        size *= d
        if not -2**63 <= size < 2**63:
            raise ValueError(message)
    return size


def _index_array(indices, name):
    a = asarray(indices)
    if a.dtype.kind not in "biu":
        if not a.size and not isinstance(indices, ndarray):
            if a.ndim > 1:
                raise SystemError(f"<built-in function {name}> returned NULL without setting an exception")
            raise TypeError("indices must be integral: the provided empty sequence was inferred as float. "
                            "Wrap it with 'np.array(indices, dtype=np.intp)'")
        raise TypeError("only int indices permitted")
    return a if a.dtype == intp else _cast_k(a, intp)


def unravel_index(indices, shape, order="C"):
    """Convert flat indices into one coordinate per dimension of shape."""
    shape = _np.shape_dims(shape)
    fortran = _fortran(order)
    size = _index_size(shape, "dimensions are too large; arrays and shapes with a total size greater than 'intp' are not supported.")
    a = _index_array(indices, "unravel_index")
    if a.size and (a.min() < 0 or a.max() >= size):
        for value in ravel(a, order="K"):
            if value < 0 or value >= size:
                raise ValueError(f"index {value} is out of bounds for array with size {size}")
    if not shape:
        if a.ndim:
            raise ValueError("multiple indices are not supported for 0d arrays")
        return ()
    # Store the coordinates of each index together, returning views of the
    # individual columns (integer scalars for a scalar index).
    coords = _np._unravel_coords(a, len(shape))
    axes = range(len(shape))
    if a.size:
        # With two negative dimensions the size may still be positive.
        # C division truncates toward zero, so carry the quotient sign separately.
        negative = False
        for axis in axes if fortran else reversed(axes):
            d = _builtins.abs(shape[axis])
            # The dimension itself need not be representable in array storage
            # when every remaining index is already a remainder.
            if d > int(a.max()):
                coords[..., axis] = -a if negative else a
                break  # the quotient and all further coordinates are zero
            rem = a % d
            coords[..., axis] = -rem if negative else rem
            a = a // d
            if shape[axis] < 0:
                negative = not negative
    # An ellipsis keeps a 0-d view even when it spans no axes.
    if coords.ndim == 1:
        return tuple(coords[axis] for axis in axes)
    return tuple(coords[..., axis] for axis in axes)


def _index_mode(mode):
    if mode is None:
        return "raise"
    if isinstance(mode, bytes):
        mode = mode.decode("latin-1")
    if isinstance(mode, str):
        if mode in ("clip", "wrap", "raise"):
            return mode
        if mode.lower().startswith(("c", "r", "w")):
            raise ValueError("Use one of 'clip', 'raise', or 'wrap' for clip mode")
        raise ValueError(f"clipmode must be one of 'clip', 'raise', or 'wrap' (got {mode!r})")
    try:
        if isinstance(mode, (_builtins.bool, bool_)):
            raise TypeError
        mode = _c_int(mode)
    except (TypeError, OverflowError):
        raise TypeError("clipmode not understood") from None
    # An invalid integer leaves a pending error until index conversion.
    return ("clip", "wrap", "raise")[mode] if 0 <= mode <= 2 else None


def ravel_multi_index(multi_index, dims, mode="raise", order="C"):
    """Broadcast coordinates and combine them into flat indices in C or Fortran order."""
    dims = _np.shape_dims(dims)
    n = len(dims)
    # NumPy's iterator needs an operand for the result as well as each axis.
    try:
        _np.shape_dims(dims + (1,))
    except ValueError:
        raise ValueError("too many dimensions passed to ravel_multi_index") from None
    if isinstance(mode, (tuple, list)):
        if len(mode) != n:
            raise ValueError(f"list of clipmodes has wrong length ({len(mode)} instead of {n})")
        modes = [_index_mode(m) for m in mode]
    else:
        modes = [_index_mode(mode)] * n
    fortran = _fortran(order)
    _index_size(dims if fortran else reversed(dims),
                "invalid dims: array size defined by dims is larger than the maximum possible size.")
    try:
        length = len(multi_index)
    except TypeError:
        try:
            iter(multi_index)
        except TypeError:
            raise TypeError("dispatcher for __array_function__ did not return an iterable") from None
        length = None
    if length != n:
        raise ValueError(f"parameter multi_index must be a sequence of length {n}")
    arrays = [_index_array(index, "ravel_multi_index") for index in multi_index]
    if None in modes:
        # With an exception pending, conversion of Python integers treats
        # the C error sentinel -1 as a failure. Typed arrays bypass it.
        for index, a in zip(multi_index, arrays):
            if isinstance(index, (list, tuple)) or type(index) is int:
                if any(a == -1):
                    raise TypeError("only int indices permitted")
        raise ValueError("integer clipmode must be RAISE, WRAP, or CLIP from 'numpy._core.multiarray'")
    shape = _float_out_shape([a.shape for a in arrays], None)
    strides = [broadcast_to(a, shape).strides for a in arrays]
    perm = _iter_order(len(shape), strides)[::-1]
    out = zeros(tuple(shape[i] for i in perm), dtype=intp)
    if perm != list(range(len(shape))):
        out = _np._own(out.transpose([perm.index(i) for i in range(len(shape))]), True)
    if out.size:
        if 0 in dims:
            raise ValueError("cannot unravel if shape has zero entries (is empty).")
        # Accumulate from the slowest axis. Each coordinate broadcasts into
        # the output, so a sparse input stays sparse through bounds checking.
        axes = range(n)
        for axis in reversed(axes) if fortran else axes:
            a, d, m = arrays[axis], dims[axis], modes[axis]
            if a.min() < 0 or a.max() >= d:
                if m == "wrap":
                    if d < 0:
                        # C remainder has the dividend's sign. Negative
                        # remainders get one further addition of d.
                        rem = a % -d
                        a = where((a < 0) & (rem != 0), rem + 2 * d, rem)
                    else:
                        a = a % d
                elif m == "clip":
                    a = where(a < 0, 0, d - 1) if d < 0 else clip(a, 0, d - 1)
                else:
                    raise ValueError("invalid entry in coordinates array")
            if axis != (n - 1 if fortran else 0):
                out *= d
            out += a
    return out[()] if not shape else out


def _grid_nonzero(value):
    if isinstance(value, ndarray) and not value.size:
        raise ValueError("The truth value of an empty array is ambiguous. "
                         "Use `array.size > 0` to check that an array is not empty.")
    return _builtins.bool(value)


def _grid_ceil(value):
    if _math.isnan(value):
        raise ValueError("arange: cannot compute length")
    if not -2**63 <= value < 2**63:
        raise ValueError("Maximum allowed size exceeded")
    return _math.ceil(value)


def _grid_arange(start, stop, step):
    if stop is None:
        start, stop = 0, start
    if step is None:
        step = 1
    if _builtins.all(type(x) in (int, float, _builtins.bool) for x in (start, stop, step)):
        return arange(start, stop, step)

    # arange computes the length and second point in the operands' arithmetic
    # before filling in a dtype at least as wide as intp. Keep array operands
    # through subtraction and division, including their truth-value checks.
    try:
        delta = stop - start
        nonzero = _grid_nonzero(delta)
        span = delta / step
        underflow = not _grid_nonzero(span) and nonzero
    except OverflowError:
        raise ValueError("Maximum allowed size exceeded") from None
    if isinstance(span, ndarray) and not span.ndim:
        span = span[()]
    dt = result_type(intp, start, stop, step)
    # Only Python complex (including complex128) uses both components.
    # complex64 goes through the real scalar length conversion.
    if isinstance(span, complex) and not isinstance(span, complex64):
        n = _builtins.min(_grid_ceil(span.real), _grid_ceil(span.imag))
    else:
        q = float(span.real if isinstance(span, complex64) else span)
        if underflow:
            n = int(_math.copysign(1, q) > 0)
        else:
            n = _grid_ceil(q)
    if n <= 0:
        return empty(0, dtype=dt)
    first = dt.type(start)
    if n == 1:
        return array([first], dtype=dt)
    second = dt.type(start + step)
    points = arange(n, dtype=dt) * (second - first) + first
    points[0], points[1] = first, second
    return points


def _grid_points(start, stop, step, n, dt):
    # Unlike linspace, nd_grid leaves even the last point as start + i * step.
    if isinstance(step, (complexfloating, complex)):
        step = 1 if n == 1 else (stop - start) / float(n - 1)
    return arange(n, dtype=dt) * step + start


class _Grid:
    """Slice indexing for mgrid and ogrid, adapted from NumPy 2.5.1's
    nd_grid in lib/_index_tricks_impl.py (BSD-3-Clause, see NOTICE.md)."""
    __slots__ = ("sparse",)

    def __init__(self, sparse):
        self.sparse = sparse

    def __getitem__(self, key):
        if not isinstance(key, slice):
            try:
                return self._multiple(key)
            except (IndexError, TypeError):
                # NumPy retries these keys as a single slice, even a bare scalar.
                pass
        step = key.step
        start = 0 if key.start is None else key.start
        stop = key.stop
        if isinstance(step, (complexfloating, complex)):
            count = _builtins.abs(step)
            return _grid_points(start, stop, step, int(count), result_type(start, stop, count))
        return _grid_arange(start, stop, step)

    def _multiple(self, key):
        sizes, numbers, axes = [], [0], []
        for i in range(len(key)):
            item = key[i]
            step = 1 if item.step is None else item.step
            start = 0 if item.start is None else item.start
            stop = item.stop
            axes.append((start, stop, step))
            if isinstance(step, (complexfloating, complex)):
                step = _builtins.abs(step)
                sizes.append(int(step))
            else:
                sizes.append(_math.ceil((stop - start) / step))
            numbers.extend((start, stop, step))

        dt = result_type(*numbers)
        # Form just one vector per axis. Assignment broadcasts it into a
        # dense plane, while ogrid keeps the singleton dimensions as views.
        ndim = len(axes)
        out = [] if self.sparse else empty([ndim] + sizes, dtype=dt)
        for i, (start, stop, step) in enumerate(axes):
            points = _grid_points(start, stop, step, sizes[i], dt)
            view = points[(None,) * i + (slice(None),) + (None,) * (ndim - i - 1)]
            if self.sparse:
                out.append(view)
            else:
                out[i] = view
        return tuple(out) if self.sparse else out


mgrid = _Grid(False)
ogrid = _Grid(True)


def stack(arrays, axis=0, out=None, *, dtype=None, casting="same_kind"):
    arrs = [asarray(a) for a in arrays]
    if not arrs:
        raise ValueError("need at least one array to stack")
    for a in arrs:
        if a.shape != arrs[0].shape:
            raise ValueError("all input arrays must have the same shape")
    ax = _normalize_axis_index(axis, arrs[0].ndim + 1)
    return concatenate([expand_dims(a, ax) for a in arrs], axis=ax, out=out, dtype=dtype, casting=casting)


def vstack(tup, *, dtype=None, casting="same_kind"):
    if dtype is None and casting == "same_kind":
        # (float64 arrays and lists of floats: the same concatenation in one runtime call, #12139)
        r = _np._stack_f64(tup, True)
        if r is not None:
            return r
    return concatenate([atleast_2d(a) for a in tup], axis=0, dtype=dtype, casting=casting)


row_stack = _removed_alias(vstack, "row_stack", "np.vstack")


def hstack(tup, *, dtype=None, casting="same_kind"):
    if dtype is None and casting == "same_kind":
        # (1-d float64 arrays and lists of floats: the same concatenation in one runtime call, #12139)
        r = _np._stack_f64(tup, False)
        if r is not None:
            return r
    arrs = [atleast_1d(a) for a in tup]
    # (no arrays: concatenate's own ValueError, as NumPy's)
    return concatenate(arrs, axis=0 if arrs and arrs[0].ndim == 1 else 1, dtype=dtype, casting=casting)


def dstack(tup):
    return concatenate([atleast_3d(a) for a in tup], axis=2)


def column_stack(tup):
    arrs = []
    for a in tup:
        a = asarray(a)
        arrs.append(a.reshape(-1, 1) if a.ndim < 2 else a)
    return concatenate(arrs, axis=1)


def take(a, indices, axis=None, out=None, mode="raise"):
    if isinstance(a, generic):
        return a.take(indices, axis, out, mode)
    r = asarray(a).take(indices, axis, out, mode)
    return r if out is not None else _method_result(a, r)


def _make_along_axis_idx(arr_shape, indices, axis):
    # (as NumPy's: the indices at the axis, and along every other axis an arange shaped to broadcast against them)
    if not issubdtype(indices.dtype, integer):
        raise IndexError("`indices` must be an integer array")
    if len(arr_shape) != indices.ndim:
        raise ValueError("`indices` and `arr` must have the same number of dimensions")
    ones = (1,) * indices.ndim
    idx = []
    for dim, n in enumerate(arr_shape):
        idx.append(indices if dim == axis else arange(n).reshape(ones[:dim] + (-1,) + ones[dim + 1:]))
    return tuple(idx)


def take_along_axis(arr, indices, axis=-1):
    """Values of arr at indices along an axis: indices has arr's number of dimensions, and broadcasts against it
    on every other axis (as argsort's or argmax(keepdims=True)'s result does); axis None takes from arr flattened."""
    if axis is None:
        if indices.ndim != 1:
            raise ValueError("when axis=None, `indices` must have a single dimension.")
        arr = array(arr.flat)
        axis = 0
    else:
        axis = _normalize_axis_index(axis, arr.ndim)
    return arr[_make_along_axis_idx(arr.shape, indices, axis)]


_REPEAT_DEPTH = ("setting an array element with a sequence. The requested array would exceed the maximum number of "
                 "dimension of 1.")


def _repeat_seq(v):
    # (a sequence where NumPy's array discovery finds one: not a string or bytes, nor a 0-d array)
    if isinstance(v, ndarray):
        return v.ndim > 0
    if isinstance(v, (str, bytes)):
        return False
    return hasattr(v, "__len__") and hasattr(v, "__getitem__")


def _repeat_count(v, alone=False):
    # (one count, as NumPy reads repeats: a NumPy complex scalar's real part, with ComplexWarning (a Python complex
    # refused); repeats that is itself one NumPy scalar cast as C casts it (an unsigned one wraps; a float out of
    # range, NaN or infinite is the cast's invalid value, with its warning); any other count read as int() reads it,
    # one past intp refused)
    import warnings

    if isinstance(v, ndarray):
        v = v[()]
    if isinstance(v, complexfloating):
        warnings.warn("Casting complex values to real discards the imaginary part", exceptions.ComplexWarning, stacklevel=4)
        v = float64(v.real)
    if alone and isinstance(v, floating):
        f = float(v)
        if not -9223372036854775808.0 <= f < 9223372036854775808.0:
            warnings.warn("invalid value encountered in cast", RuntimeWarning, stacklevel=4)
            return -(1 << 63)
        return int(f)
    r = int(v)
    if alone and isinstance(v, unsignedinteger) and r >= (1 << 63):
        return r - (1 << 64)
    if not -(1 << 63) <= r < (1 << 63):
        raise OverflowError("Python int too large to convert to C long")
    return r


def _repeat_counts(repeats):
    # (as NumPy's PyArray_Repeat: repeats read as an array of counts of at most one dimension, an array cast to intp
    # under the safe rule, any other sequence's elements each as one count)
    items = None if isinstance(repeats, (ndarray, _builtins.list, _builtins.tuple, _builtins.int)) else _np.seq_items(repeats)
    if items is not None:
        repeats = items
    if isinstance(repeats, ndarray):
        if repeats.ndim > 1:
            raise ValueError("object too deep for desired array")
        dt = repeats.dtype
        # (int64 under the safe rule: bool, a signed integer, or an unsigned one narrower than 64 bits)
        if not (dt.kind in "bi" or (dt.kind == "u" and dt.itemsize < 8)):
            raise TypeError("Cannot cast %s from %r to dtype('int64') according to the rule 'safe'"
                            % ("scalar" if repeats.ndim == 0 else "array data", dt))
        return [int(v) for v in repeats.ravel().tolist()]
    if not _repeat_seq(repeats):
        return [_repeat_count(repeats, True)]
    items = list(repeats)
    if _builtins.any(_repeat_seq(v) for v in items):
        raise ValueError(_REPEAT_DEPTH)
    return [_repeat_count(v) for v in items]


def _repeat_fit(counts, n):
    # (one count broadcasts along the axis, any other length must be the axis's; a negative count is refused for
    # each element it would repeat, so none on an empty axis)
    if len(counts) == 1:
        if n > 0 and counts[0] < 0:
            raise ValueError("negative dimensions are not allowed")
        return counts * n
    if len(counts) != n:
        raise ValueError("operands could not be broadcast together with shape (%d,) (%d,)" % (n, len(counts)))
    if _builtins.any(r < 0 for r in counts):
        raise ValueError("repeats may not contain negative values.")
    return counts


def repeat(a, repeats, axis=None):
    return _method_result(a, _repeat(a, repeats, axis))


def _repeat(a, repeats, axis):
    a = asarray(a)
    counts = _repeat_counts(repeats)
    if axis is None:
        a, axis = a.ravel(), 0
    else:
        # (as NumPy's PyArray_CheckAxis: a 0-d array is taken as one element)
        if a.ndim == 0:
            a = a.reshape(1)
        axis = _normalize_axis_index(_axis_arg(axis), a.ndim)
    idx = []
    for i, r in enumerate(_repeat_fit(counts, a.shape[axis])):
        idx.extend([i] * r)
    return take(a, array(idx, dtype=int64), axis=axis)


def _of_dtype(r, dtype):
    # (concatenate's result is in native byte order; NumPy's tile, insert and pad keep a byte-swapped array's dtype)
    return r if r.dtype == dtype else r.astype(dtype)


def tile(A, reps):
    # (as NumPy's: reps is a sequence or one count. Every count 1 gives a COPY of an array, never A itself or a
    # view of it, so writing to the result leaves A alone. A negative count is refused while A has elements, as
    # NumPy's repeat refuses it; a count that is no integer (past the all-1 check, which 1.0 passes) as NumPy's
    # final reshape refuses it)
    try:
        reps = tuple(reps)
    except TypeError:
        reps = (reps,)
    if isinstance(A, ndarray) and reps.count(1) == len(reps):
        return array(A, copy=True, ndmin=len(reps))
    A = asarray(A)
    if A.size and reps and _builtins.min(reps) < 0:
        raise ValueError("negative dimensions are not allowed")
    reps = tuple(_index(int(r) if isinstance(_scalar_arg(r), bool_) else r) for r in reps)
    nd = _builtins.max(len(reps), A.ndim)
    A = A.reshape((1,) * (nd - A.ndim) + A.shape)
    reps = (1,) * (nd - len(reps)) + reps
    if reps and _builtins.min(reps) < 0:
        # (A has no elements: NumPy only reshapes it to the product shape, where a negative length is its one
        # "unknown" dimension: two are refused, and one, as no 0-size array fills it, with the shape printed
        # as NumPy does, leading unknowns dropped and the others "newaxis")
        shape = ()
        text = ""
        unknown = 0
        for s, r in zip(A.shape, reps):
            shape += (s * r,)
            if s * r >= 0:
                text += ",%d" % (s * r)
            else:
                unknown += 1
                if text:
                    text += ",newaxis"
        if unknown > 1:
            raise ValueError("can only specify one unknown dimension")
        if unknown:
            raise ValueError("cannot reshape array of size 0 into shape (%s)" % text[1:])
        return A.reshape(shape)
    # (what can't be made is refused before any copy is, from the exact lengths and in NumPy's order: a count that is no
    # C long while A has elements, then the result's shape and size)
    if A.size and _builtins.any(r > (1 << 63) - 1 for r in reps):
        raise OverflowError("Python int too large to convert to C long")
    shape = tuple(s * r for s, r in zip(A.shape, reps))
    if 0 in shape:
        # (a reshape as NumPy's last step is, so the result has a base: A, or without any element of A new and writable)
        return (empty(0, A.dtype) if A.size else A).reshape(shape)
    size = _math.prod(shape) * A.dtype.itemsize
    if size >= 1 << 63:
        raise ValueError("array is too big; `arr.size * arr.dtype.itemsize` is larger than the maximum possible size.")
    if size >= 1 << 28:
        empty(shape, A.dtype)  # (whether there is room for it)
    A = ascontiguousarray(A)
    for ax, r in enumerate(reps):
        if r != 1:
            A = _of_dtype(_copies(A, r, ax), A.dtype)
    return A.reshape(shape)  # (C order, a view of a new array, as NumPy's last step gives)


def _copies(a, n, axis):
    """n copies of a after one another; many of them from copies of 64, not from a list as long as the result"""
    if n <= 64:
        return concatenate([a] * n, axis=axis)
    q, m = _builtins.divmod(n, 64)
    return concatenate([_copies(a, q, axis)] * 64 + [a] * m, axis=axis)


def flip(m, axis=None):
    m = asarray(m)
    axes = range(m.ndim) if axis is None else _normalize_axis_tuple(axis, m.ndim)
    idx = [slice(None)] * m.ndim
    for ax in axes:
        idx[ax] = slice(None, None, -1)
    return m[tuple(idx)]


def fliplr(m):
    return flip(m, 1)


def flipud(m):
    return flip(m, 0)


def _broadcast_two(s0, s1):
    # (the broadcast shape of two shapes, refused with np.broadcast's message)
    n = _builtins.max(len(s0), len(s1))
    p0, p1 = (1,) * (n - len(s0)) + tuple(s0), (1,) * (n - len(s1)) + tuple(s1)
    out = []
    for x, y in zip(p0, p1):
        if x != y and x != 1 and y != 1:
            raise ValueError(f"shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between arg 0 with shape {tuple(s0)} and arg 1 with shape {tuple(s1)}.")
        out.append(y if x == 1 else x)
    return tuple(out)


def roll(a, shift, axis=None):
    a = asarray(a)
    if axis is None:
        return roll(a.ravel(), shift, 0).reshape(a.shape)
    axes = _normalize_axis_tuple(axis, a.ndim, allow_duplicate=True)
    # (as NumPy's: shift and axis broadcast together, to at most one dimension; the shifts along one axis add up)
    sh = asarray(shift)
    ax_shape = (len(axes),) if isinstance(axis, (tuple, list)) else ()
    both = _broadcast_two(sh.shape, ax_shape)
    if len(both) > 1:
        raise ValueError("'shift' and 'axis' should be scalars or 1D sequences")
    shifts = broadcast_to(sh, both).ravel().tolist()
    axes = broadcast_to(array(axes, dtype=int64).reshape(ax_shape), both).ravel().tolist()
    total = {}
    for s, ax in zip(shifts, axes):
        total[ax] = total.get(ax, 0) + int(s)  # (as NumPy's: a float shift truncated)
    if _builtins.any(a.shape[ax] == 0 for ax in total):
        return a.copy()
    # (into an array laid out like a, block by block)
    r = _np.empty_moved(lambda: empty_like(a), [a])
    blocks = [((), ())]
    for ax in range(a.ndim):
        n, k = a.shape[ax], total.get(ax, 0)
        k = k % n if k else 0
        pairs = [(slice(None), slice(None))] if not k else [(slice(None, n - k), slice(k, None)), (slice(n - k, None), slice(None, k))]
        blocks = [(x + (p,), y + (q,)) for x, y in blocks for p, q in pairs]
    for x, y in blocks:
        r[y] = a[x]
    return r


def rot90(m, k=1, axes=(0, 1)):
    m = asarray(m)
    k = _scalar_arg(k) % 4
    a0, a1 = axes
    if k == 0:
        return m.copy()
    if k == 2:
        return flip(flip(m, a0), a1)
    if k == 1:
        return swapaxes(flip(m, a1), a0, a1)
    return flip(swapaxes(m, a0, a1), a1)


def _shape_text(s):
    # (a shape as NumPy's C messages print it: "(2,3)", "(3,)")
    return "(" + ",".join(str(n) for n in s) + ("," if len(s) == 1 else "") + ")"


def broadcast_to(array, shape, subok=False):
    a, target = asarray(array), (shape,) if isinstance(shape, int) else tuple(shape) if iterable(shape) else (shape,)
    # (NumPy's own refusals, in its order, #1908: its _broadcast_to's, then its iterator's, not the ufuncs')
    if not target and a.shape:
        raise ValueError("cannot broadcast a non-scalar to a scalar array")
    if _builtins.any(n < 0 for n in target):
        raise ValueError("all elements of broadcast shape must be non-negative")
    # (the iterator's shape argument read as NumPy reads it: more than 64 dimensions, then one past intp, refused
    # before the operand is matched against it)
    target = _np.shape_dims(target)
    if a.ndim > len(target):
        raise ValueError("input operand has more dimensions than allowed by the axis remapping")
    for n, t in zip(a.shape[::-1], target[::-1]):
        if n != 1 and n != t:
            raise ValueError("operands could not be broadcast together with remapped shapes [original->remapped]: %s  and "
                             "requested shape %s" % (_shape_text(a.shape), _shape_text(target)))
    return _np.broadcast_to(a, target)


def broadcast_arrays(*args, subok=False):
    arrays = [asarray(a) for a in args]
    shape = broadcast_shapes(*[a.shape for a in arrays])
    return tuple(a if a.shape == shape else _np.broadcast_to(a, shape, True) for a in arrays)


def broadcast_shapes(*args):
    # (NumPy makes an empty array of each shape first, in turn: its dimensions read, then any negative refused)
    shapes = []
    for s in args:
        s = _np.shape_dims(s)
        if _builtins.any(n < 0 for n in s):
            raise ValueError("negative dimensions are not allowed")
        shapes.append(s)
    # (NumPy's message where shapes don't broadcast, #1908: its broadcast iterator walks the result's dimensions from
    # the first, and in each the arguments in order, and names the first that disagrees and the one that set that
    # dimension's size)
    nd = _builtins.max([len(s) for s in shapes], default=0)
    out = []
    for i in range(nd):
        size, src = 1, None
        for j, s in enumerate(shapes):
            k = i + len(s) - nd
            if k < 0 or s[k] == 1:
                continue
            if size == 1:
                size, src = s[k], j
            elif s[k] != size:
                raise ValueError("shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between arg "
                                 "%d with shape %s and arg %d with shape %s." % (src, tuple(shapes[src]), j, tuple(s)))
        out.append(size)
    # (then np.broadcast's limit: the result's running product, first to last, past intp before a zero dimension makes
    # it 0. The dimensions are Python ints, exact past 2**53)
    run = 1
    for n in out:
        run *= n
        if run > 9223372036854775807:
            raise ValueError("broadcast dimensions too large.")
    return tuple(out)


def append(arr, values, axis=None):
    arr = asarray(arr)
    if axis is None:
        return concatenate([arr.ravel(), asarray(values).ravel()])
    return concatenate([arr, values], axis=axis)


def _inserted_into(arr, axis):
    # (insert's and delete's operand and axis: raveled without one, which is the last axis of a matrix's ravel)
    given, arr = arr, asarray(arr)
    order = "F" if arr.flags.fnc else "C"
    if axis is None:
        if arr.ndim != 1:
            arr = arr.ravel()
        axis = arr.ndim - 1
    else:
        axis = _normalize_axis_index(axis, arr.ndim)
    return given, arr, axis, order


def insert(arr, obj, values, axis=None):
    # (after NumPy's lib/_function_base_impl.py, BSD-3-Clause)
    given, arr, axis, order = _inserted_into(arr, axis)
    n, shape, at = arr.shape[axis], list(arr.shape), (slice(None),) * axis
    if isinstance(obj, slice):
        indices = arange(*obj.indices(n), dtype=intp)
    elif type(obj) is _builtins.int:
        indices = None
    else:
        indices = array(obj)
        if indices.dtype.kind == "b":
            if obj.ndim != 1:
                raise ValueError("boolean array argument obj to insert must be one dimensional")
            indices = flatnonzero(indices)
        elif indices.ndim > 1:
            raise ValueError("index array argument obj to insert must be one dimensional or scalar")
    if indices is None or indices.size == 1:
        i = obj if indices is None else indices.item()
        if i < -n or i > n:
            raise IndexError(f"index {obj} is out of bounds for axis {axis} with size {n}")
        values = array(values, copy=None, ndmin=arr.ndim, dtype=arr.dtype)
        if not hasattr(type(i), "__index__"):
            raise TypeError("slice indices must be integers or None or have an __index__ method")
        i = i + n if i < 0 else i
        if indices is None or indices.ndim == 0:
            values = moveaxis(values, 0, axis)
        more = values.shape[axis]
        shape[axis] += more
        new = _np.empty_moved(lambda: empty(shape, arr.dtype, order), [arr, values])
        new[at + (slice(None, i),)] = arr[at + (slice(None, i),)]
        new[at + (slice(i, i + more),)] = values
        new[at + (slice(i + more, None),)] = arr[at + (slice(i, None),)]
        return _method_result(given, new)
    if indices.size == 0 and not isinstance(obj, ndarray):
        indices = indices.astype(intp)
    indices[indices < 0] += n
    more = len(indices)
    indices[indices.argsort(kind="stable")] += arange(more)
    shape[axis] += more
    old = ones(shape[axis], dtype=bool_)
    old[indices] = False
    if arr.dtype.kind != "O":  # (a list written into an array of objects is one object an element where it can be)
        values = array(values, copy=None, dtype=arr.dtype)
    new = _np.empty_moved(lambda: empty(shape, arr.dtype, order), [arr, values])
    new[at + (indices,)] = values
    new[at + (old,)] = arr
    return _method_result(given, new)


def delete(arr, obj, axis=None):
    # (as insert)
    given, arr, axis, order = _inserted_into(arr, axis)
    n, shape, at = arr.shape[axis], list(arr.shape), (slice(None),) * axis
    if isinstance(obj, slice):
        gone = range(*obj.indices(n))
        if not gone:
            return _method_result(given, arr.copy(order))
        if gone.step < 0:
            gone = gone[::-1]
        keep = ones(n, dtype=bool_)
        keep[gone.start:gone[-1] + 1:gone.step] = False
    else:
        idx = array([0]) if type(obj) is _builtins.int else asarray(obj)
        if isinstance(obj, (_builtins.int, integer)) and not isinstance(obj, (_builtins.bool, bool_)) or idx.size == 1 and idx.dtype.kind in "iu":
            i = obj if type(obj) is _builtins.int else idx.item()
            if i < -n or i >= n:
                raise IndexError(f"index {i} is out of bounds for axis {axis} with size {n}")
            keep = ones(n, dtype=bool_)
            keep[i] = False
        elif idx.dtype.kind == "b":
            if idx.shape != (n,):
                raise ValueError(f"boolean array argument obj to delete must be one dimensional and match the axis length of {n}")
            return _method_result(given, arr[at + (~idx,)])
        else:
            if not idx.size and not isinstance(obj, ndarray):
                idx = idx.astype(intp)
            keep = ones(n, dtype=bool_)
            keep[idx,] = False
            return _method_result(given, arr[at + (keep,)])
    shape[axis] = _builtins.int(count_nonzero(keep))
    new = _np.empty_moved(lambda: empty(shape, arr.dtype, order), [arr])
    new[...] = arr[at + (keep,)]
    return _method_result(given, new)


def resize(a, new_shape):
    a = asarray(a).ravel()
    shape = _shape(new_shape)
    n = 1
    for s in shape:
        n *= s
    if a.size == 0:
        return zeros(shape, a.dtype)
    reps = -(-n // a.size)
    return concatenate([a] * reps)[:n].reshape(shape)


def _pad_constants(values, ndim, dt):
    """np.pad's (before, after) constants for each axis, for an array of dtype dt. NumPy assigns one or two of them as its
    own scalars, more as Python's; an int64 or uint64 array can't hold integers past 2**53 here, so those are worked
    out as Python's, in the dtype NumPy gives them together; refused (None) for an array of integers"""
    try:
        x = asarray(values)
        kind = None
        if dt.kind == "b" and not (x.dtype.kind == "O" and _builtins.any(
                isinstance(v, (list, tuple, ndarray)) for v in x.ravel().tolist())):
            # (its truth, whatever its size; an item that is a sequence is written as one, which its length may not fit)
            x = x.astype(_builtins.bool)
    except NotImplementedError:
        if dt.kind in "iu":
            return None
        if isinstance(values, generic):
            items, shape = [values], ()
        else:
            x = asarray(values, dtype=object)
            items, shape = x.ravel().tolist(), x.shape

        def found(v):
            if isinstance(v, _builtins.bool):
                return bool_
            if isinstance(v, _builtins.int) and not isinstance(v, generic):
                return int64 if -2**63 <= v < 2**63 else uint64 if 0 <= v < 2**64 else object
            return asarray(v).dtype if not isinstance(v, generic) else v.dtype
        kind = result_type(*[found(v) for v in items])
        to = {"i": _builtins.int, "u": _builtins.int, "f": _builtins.float, "c": _builtins.complex, "U": str}.get(kind.kind)
        x = empty(shape, dtype=object)
        for i, v in enumerate(items):
            x.flat[i] = v if to is None else to(v)
    few = x.ndim < 3 and (x.size == 1 or x.size == 2 and x.shape != (2, 1))
    if ndim and few and kind is None and x.dtype.kind in "iuf":
        # (NumPy scalars of the constants' own dtype: into an unsigned dtype an integer wraps, -1 to 255 in a uint8
        # array; into a signed one a value goes by its Python int, so one that doesn't fit, a NaN too, is an error)
        pair = [x.flat[0], x.flat[x.size - 1]]
        if dt.kind == "u" and x.dtype.kind != "f":
            x = asarray([_scalar_cast(v, dt) for v in pair], dt)
            return [[x[0], x[1]]] * ndim
        if dt.kind == "i" and x.dtype.kind == "f":
            return [[_builtins.int(v) for v in pair]] * ndim
    if few and (dt.kind == "O" or kind is not None):
        pair = [x.flat[0], x.flat[x.size - 1]]
        if kind is not None and dt.kind == "O" and kind.kind != "O":
            pair = [kind.type(v) for v in pair]
        elif kind is not None and dt.kind == "b":
            pair = [v if isinstance(v, (list, tuple, ndarray)) else _builtins.bool(v) for v in pair]
        elif kind is not None and kind.kind in "iu" and dt in (float32, complex64):
            pair = [_to_24_bits(v) for v in pair]
        return [pair] * ndim
    pairs = broadcast_to(x, (ndim, 2)).tolist()
    if kind is not None and dt.kind == "b":
        pairs = [[v if isinstance(v, (list, tuple, ndarray)) else _builtins.bool(v) for v in pair] for pair in pairs]
    return pairs


def _pad_fill(shape, value, dt):
    """a new part of a padded array, each element value: written by assignment, as NumPy writes it, so that an object
    array gets a NumPy scalar as it is (np.full gives its Python value)"""
    if dt.kind != "O":
        return full(shape, value, dt)
    part = empty(shape, dtype=object)
    part[...] = value
    return part


def _to_24_bits(v):
    """the integer v rounded once to single precision's 24 bits, half to even: by way of a double it could round twice"""
    extra = _builtins.abs(v).bit_length() - 24
    if extra <= 0:
        return v
    q, rest = _builtins.divmod(v, 1 << extra)
    half = 1 << extra - 1
    return q + (rest > half or rest == half and q & 1) << extra


def pad(array, pad_width, mode="constant", **kwargs):
    if isinstance(pad_width, dict) or not isinstance(mode, str) or mode not in ("constant", "edge") or kwargs and (
            mode == "edge" or list(kwargs) != ["constant_values"]):
        from numpy._pad import pad
        return pad(array, pad_width, mode, **kwargs)
    constant_values = kwargs.get("constant_values", 0)
    a = asarray(array)
    widths = asarray(pad_width)
    if widths.dtype.kind != "i":
        raise TypeError("`pad_width` must be of integral type.")
    pw = broadcast_to(widths, (a.ndim, 2)).tolist()
    if _builtins.any(lo < 0 or hi < 0 for lo, hi in pw):
        raise ValueError("index can't contain negative values")
    if mode == "constant":
        # Each axis has a before and an after value, assigned separately.
        constants = _pad_constants(constant_values, a.ndim, a.dtype)
        if constants is None:
            asarray(constant_values)  # (its own words)
    res = a
    for ax, (lo, hi) in enumerate(pw):
        if mode == "constant":
            parts = []
            s = list(res.shape)
            if lo:
                s[ax] = lo
                parts.append(_pad_fill(s, constants[ax][0], a.dtype))
            parts.append(res)
            if hi:
                s[ax] = hi
                parts.append(_pad_fill(s, constants[ax][1], a.dtype))
        else:
            n = res.shape[ax]
            if not n and (lo or hi):
                raise ValueError("can't extend empty axis %d using modes other than 'constant' or 'empty'" % ax)
            parts = [take(res, [0] * lo, ax), res, take(res, [n - 1] * hi, ax)]
        res = _of_dtype(concatenate(parts, axis=ax), a.dtype)
    # (a new array always, a 0-d operand's too, which has no axis to pad)
    return asfortranarray(res) if a.flags.fnc else ascontiguousarray(res) if res is not a else a.copy()


# ------------------------------------------------------------------ searching and sorting

def where(condition, x=_NoValue, y=_NoValue):
    if x is _NoValue and y is _NoValue:
        return nonzero(condition)
    if x is _NoValue or y is _NoValue:
        raise ValueError("either both or neither of x and y should be given")
    if (isinstance(x, _builtins.int) or isinstance(y, _builtins.int)) and not (_np.object_int(x, True) or _np.object_int(y, True)):
        x, y = _where_values(x, y)
    return _np.where3(asarray(condition, bool_), x, y)


def _where_values(x, y):
    # (a Python int, not a subclass's, takes the integer dtype of the other value: one out of its range is an error, never
    # wrapped; beside a float or a complex it is one)
    vals = [v if type(v) in (_builtins.int, _builtins.float, _builtins.complex) else asarray(v) for v in (x, y)]
    for i, (v, w) in enumerate((vals, vals[::-1])):
        if type(v) is _builtins.int:
            kind = w.dtype.kind if isinstance(w, ndarray) else "i" if type(w) is _builtins.int else ""
            if kind in ("i", "u", "b"):
                dt = w.dtype if kind != "b" and isinstance(w, ndarray) else dtype(int64)
                info = iinfo(dt)
                if not info.min <= v <= info.max:
                    raise _int_out_of_bounds(v, dt)
                vals[i] = dt.type(v)
    return vals


def nonzero(a):
    given, a = a, asarray(a)
    if a.ndim == 0:
        raise ValueError("Calling nonzero on 0d arrays is not allowed. Use np.atleast_1d(scalar).nonzero() instead.")
    return _method_result(given, _np.nonzero(a.astype(bool_) if a.dtype.kind == "U" else a))


def flatnonzero(a):
    return nonzero(ravel(a))[0]


def argwhere(a):
    a = asarray(a)
    if a.ndim == 0:
        return zeros((int(_builtins.bool(a.item())), 0), intp)
    nz = nonzero(a)
    return stack(nz, axis=1) if nz else zeros((0, 0), int64)


def _stable(kind, stable):
    # NumPy selects the sort by the first letter, case-insensitively, for both str and bytes; the object and string
    # argsort use its introsort by default.
    return _builtins.bool(stable) or (isinstance(kind, (str, bytes)) and kind[:1].lower() in ("s", "m", b"s", b"m"))


def sort(a, axis=-1, kind=None, order=None, *, stable=None, descending=None):
    if kind is order is descending is None:
        return _np.sort(asarray(a), axis, _stable(None, stable))
    from numpy._manip import _sorted
    return _sorted(asarray(a), axis, kind, order, stable, descending, False)


def argsort(a, axis=-1, kind=None, order=None, *, stable=None, descending=None):
    given, a = a, asarray(a)
    if a.ndim == 0:
        # (a 0-d array's: array([0]), as NumPy sorts it as one element)
        a = a.reshape(1)
    if type(axis) is not int and axis is not None:
        axis = _axis_arg(axis)
    if kind is order is descending is None:
        return _method_result(given, _np.argsort(a, axis, _stable(None, stable)))
    from numpy._manip import _sorted
    return _method_result(given, _sorted(a, axis, kind, order, stable, descending, True))


def lexsort(keys, axis=-1):
    # (as NumPy's: the last key primary; a stable argsort by each key in turn, the first key first, so each key's
    # order is argsort's (NaN last, -0 equal to 0, complex and strings as argsort orders them) and ties keep the
    # earlier keys' order; along axis, each 1-d slice on its own. keys: a sequence of arrays, or an array whose
    # first axis holds them (an object array's items made arrays); a mapping, an iterator or a scalar refused)
    import collections.abc as _abc
    if isinstance(keys, ndarray):
        if keys.ndim == 0:
            raise TypeError("need sequence of keys with len > 0 in lexsort")
        ks = [asarray(keys[i]) for i in range(keys.shape[0])]
    elif isinstance(keys, (list, tuple)):
        ks = [asarray(k) for k in keys]
    elif not isinstance(keys, _abc.Mapping) and hasattr(type(keys), "__getitem__") and hasattr(type(keys), "__len__"):
        # (any sequence, as NumPy's PySequence_Check: range, str, a class with __len__ and __getitem__)
        ks = [asarray(keys[i]) for i in range(len(keys))]
    else:
        raise TypeError("need sequence of keys with len > 0 in lexsort")
    if not ks:
        raise TypeError("need sequence of keys with len > 0 in lexsort")
    shape = ks[0].shape
    for k in ks[1:]:
        if k.shape != shape:
            raise ValueError("all keys need to be the same shape")
    axis = _operator.index(axis)
    if len(shape) == 0:
        # (0-d keys: NumPy's own case, axis 0 or -1 only)
        if axis not in (0, -1):
            raise _AxisError(axis, 0)
        return int64(0)
    axis = _normalize_axis_index(axis, len(shape))
    if ks[0].size == 0:
        # (no elements: an empty index array of the keys' shape, nothing allocated along the sorted axis)
        return empty(shape, dtype=int64)
    ks = [moveaxis(k, axis, -1) for k in ks]
    order = broadcast_to(arange(shape[axis], dtype=int64), ks[0].shape)
    for k in ks:
        order = take_along_axis(order, argsort(take_along_axis(k, order, -1), axis=-1, kind="stable"), -1)
    # (a new array owning its data, as NumPy's)
    return array(moveaxis(order, -1, axis), dtype=int64, order="C")


def _search_key(x):
    # sort's complex order: non-NaN components first, then missing imaginary, real, both.
    # Components that are NaN tie, so compare the remaining component within each group.
    r, i = x.real, x.imag
    r_nan, i_nan = r != r, i != i
    return (r_nan, i_nan, 0 if r_nan else r, 0 if i_nan else i)


def _search_numeric(n, at, values, left):
    # NumPy 2.5.1's numeric binsearch (binsearch.cpp): each value's range of n candidates halved, then one last
    # comparison. On an unsorted array or interior NaNs its index can differ from bisect's.
    if n:
        at(n // 2)  # (the first pivot, read even with no values: a sorter's index there is checked)
    result = []
    for x in values:
        pos, length = 0, n
        while length > 1:
            half = length // 2
            length -= half
            if at(pos + half) < x if left else not x < at(pos + half):
                pos += half
        if n and (at(pos) < x if left else not x < at(pos)):
            pos += 1
        result.append(pos)
    return result


def _search_generic(n, at, values, left):
    # NumPy's generic search reuses the previous bound. This matters for
    # unordered object pairs (numpy#15499) and for numeric bins whose order
    # changes when promoted to Unicode.
    def before(x, y):
        return x < y or (not (x > y) and not left)

    result = []
    lo = 0
    # Even with no haystack, the first key is compared with itself.
    prev = values[0] if values else None
    for x in values:
        hi = n
        if not before(prev, x) and result:
            hi = _builtins.min(lo + 1, hi)
            lo = 0
        prev = x
        while lo < hi:
            mid = (lo + hi) // 2
            if before(at(mid), x):
                lo = mid + 1
            else:
                hi = mid
        result.append(lo)
    return result


def _check_search_depth(a):
    if a.ndim != 1:
        raise ValueError("object of too small depth for desired array" if a.ndim == 0 else "object too deep for desired array")


def _search_left(side):
    # ("left" or "right", as bytes too; anything else is an error, never taken for "right")
    if isinstance(side, (str, bytes)):
        if side in ("left", b"left"):
            return True
        if side in ("right", b"right"):
            return False
        raise ValueError("search side must be 'left' or 'right' (got %r)" % (side,))
    raise TypeError("search side must be str, not %s" % type(side).__name__)


def searchsorted(a, v, side="left", sorter=None):
    return _method_result(a, _searchsorted(a, v, side, sorter))


def _searchsorted(a, v, side, sorter):
    a = asarray(a)
    _check_search_depth(a)
    if a.dtype.kind == "U" and isinstance(v, (list, tuple)):
        # (each item's own text, never that of a common number type: 1 beside 2.0 is "1", not "1.0")
        vv = asarray(v)
        vv = vv if vv.dtype.kind in "UO" else array(v, str)
    else:
        vv = asarray(v)
    left = _search_left(side)
    if sorter is None:
        r = _np.searchsorted_real(a, vv, left)
        if r is not None:
            return r
    # Numeric values paired with Unicode are searched as strings, including
    # NaN. Cast before tolist() to keep each dtype's own formatting.
    if a.dtype.kind == "U" and vv.dtype.kind not in "UO":
        vv = vv.astype(str)
    elif vv.dtype.kind == "U" and a.dtype.kind not in "UO":
        a = a.astype(str)
    kinds = a.dtype.kind + vv.dtype.kind
    a = a.tolist()
    n = len(a)
    at = a.__getitem__
    if sorter is not None:
        order = asarray(sorter)
        if order.dtype.kind not in "iu":
            raise TypeError("sorter must only contain integers")
        if order.ndim != 1:
            raise TypeError("could not parse sorter argument")
        order = order.tolist()
        if len(order) != n:
            raise ValueError("sorter.size must equal a.size")

        def at(i):
            # (checked as it is read, as NumPy's: an index the search never reaches is not refused)
            j = order[i]
            if j < 0 or j >= n:
                raise ValueError("Sorter index out of range.")
            return a[j]
    values = vv.ravel().tolist()
    if "O" in kinds or "U" in kinds:
        res = _search_generic(n, at, values, left)
    elif "c" in kinds or "f" in kinds:
        res = _search_numeric(n, lambda i: _search_key(at(i)), [_search_key(x) for x in values], left)
    else:
        res = _search_numeric(n, at, values, left)
    if not vv.ndim:
        return int64(res[0])
    # (an empty v: a new empty array, NumPy's all-zero strides, not reshape's)
    return array(res, dtype=int64).reshape(vv.shape) if res else empty(vv.shape, int64)


def _unique_axis(ar, axis, return_index, return_inverse, return_counts):
    # (as NumPy's: the sub-arrays along the axis, each flattened to a row; the rows sorted lexicographically and
    # stably (a stable argsort of each column, the last first; NumPy's order, NaN last), and adjacent equal rows
    # merged. A row holding a NaN equals no other, NaN != NaN, whatever equal_nan says)
    if ar.dtype.kind == "O":
        raise TypeError(f"The axis argument to unique is not supported for dtype {ar.dtype}")
    a = ascontiguousarray(moveaxis(ar, axis, 0))
    shape = a.shape
    n = shape[0]
    m = 1
    for k in shape[1:]:
        m *= k
    rows = a.reshape(n, m)
    order = arange(n)
    for j in range(rows.shape[1] - 1, -1, -1):
        order = order[argsort(rows[order, j], kind="stable")]
    s = rows[order]
    flags = concatenate([ones(_builtins.min(n, 1), bool_), (s[1:] != s[:-1]).any(axis=1)]) if n else zeros(0, bool_)
    # (through the flat rows, as NumPy's: an empty result has reshape's strides, np.unique(np.empty((0, 3)), axis=0)'s
    # (24, 8), not a new empty array's (0, 0))
    u = moveaxis(a[order[flags]].ravel().reshape((int(flags.sum()),) + shape[1:]), 0, axis)
    if not (return_index or return_inverse or return_counts):
        return u
    res = [u]
    starts = flatnonzero(flags)
    if return_index:
        res.append(order[starts])
    if return_inverse:
        inv = zeros(n, int64)
        inv[order] = _cumsum0(flags) - 1
        res.append(inv)
    if return_counts:
        res.append(diff(concatenate([starts, array([n])])))
    return tuple(res)


def unique(ar, return_index=False, return_inverse=False, return_counts=False, axis=None, *, equal_nan=True, sorted=True):
    if axis is not None:
        # (the axis checked first, a 1-D array's too, as NumPy's; a 1-D array then takes the plain path)
        ar = asarray(ar)
        ax = _normalize_axis_index(axis, ar.ndim)
        if ar.ndim != 1:
            return _unique_axis(ar, ax, return_index, return_inverse, return_counts)
    # (the runtime's plain path merges NaNs, so equal_nan=False on a float array, each NaN kept, takes the path below;
    # other dtypes have no NaN and stay on the plain path, which needs no sort indices)
    ar = asarray(ar)
    if not (return_index or return_inverse or return_counts) and ar.dtype.kind != "c" \
            and (equal_nan or ar.dtype.kind != "f"):
        return _np.unique1d(ar)
    a = asarray(ar).ravel()
    # Counts alone and equal_nan=False need only sorted values. On floats the
    # value sort and argsort can leave different signs on the first zero.
    s = _np.unique_float_sort(a) if a.dtype.kind == "f" and not (return_index or return_inverse) else None
    if s is None:
        order = argsort(a, kind="stable" if return_index else None)
        s = a[order]
    if s.size == 0:
        flags = zeros(0, bool_)
    else:
        flags = concatenate([array([True]), s[1:] != s[:-1]])
        if s.dtype.kind in "fc" and equal_nan:
            nans = isnan(s)
            flags = flags & ~(nans & concatenate([array([False]), nans[:-1]]))
    u = s[flags]
    if not (return_index or return_inverse or return_counts):
        # NumPy 2.5.1's plain unique keeps the first NaN in input order. With
        # indices or counts it keeps the first in sort order, which can differ.
        if equal_nan and s.dtype.kind == "c" and s.size and nans[-1]:
            u[-1] = a[argmax(isnan(a))]
        return u
    res = [u]
    starts = flatnonzero(flags)
    if return_index:
        res.append(order[starts])
    if return_inverse:
        inv = zeros(a.shape, int64)
        inv[order] = _cumsum0(flags) - 1
        res.append(inv.reshape(asarray(ar).shape))
    if return_counts:
        res.append(diff(concatenate([starts, array([s.size])])))
    return tuple(res)


def _isin(ar1, ar2, assume_unique=False, invert=False, *, kind=None):
    # (NumPy 2.5's _isin, step for step: integer and bool operands by a lookup table over the test values' range
    # (kind None or 'table'), else a loop of == / != over the test values when they are few or either side holds
    # objects (so an object's own __eq__ / __ne__ decide, as NumPy's), else a stable sort)
    ar1 = asarray(ar1).ravel()
    ar2 = asarray(ar2).ravel()
    if kind not in {None, 'sort', 'table'}:
        raise ValueError(f"Invalid kind: '{kind}'. Please use None, 'sort' or 'table'.")
    is_int_arrays = _builtins.all(ar.dtype.kind in ("u", "i", "b") for ar in (ar1, ar2))
    use_table_method = is_int_arrays and kind in {None, 'table'}
    if use_table_method:
        if ar2.size == 0:
            return ones_like(ar1, dtype=bool_) if invert else zeros_like(ar1, dtype=bool_)
        if ar1.dtype == bool_:
            ar1 = ar1.astype(uint8)
        if ar2.dtype == bool_:
            ar2 = ar2.astype(uint8)
        ar2_min = int(min(ar2))
        ar2_max = int(max(ar2))
        ar2_range = ar2_max - ar2_min
        below_memory_constraint = ar2_range <= 6 * (ar1.size + ar2.size)
        range_safe_from_overflow = ar2_range <= iinfo(ar2.dtype).max
        if range_safe_from_overflow and (below_memory_constraint or kind == 'table'):
            outgoing_array = ones_like(ar1, dtype=bool_) if invert else zeros_like(ar1, dtype=bool_)
            if invert:
                isin_helper_ar = ones(ar2_range + 1, dtype=bool_)
                isin_helper_ar[[int(v) - ar2_min for v in ar2.tolist()]] = 0
            else:
                isin_helper_ar = zeros(ar2_range + 1, dtype=bool_)
                isin_helper_ar[[int(v) - ar2_min for v in ar2.tolist()]] = 1
            basic_mask = (ar1 <= ar2_max) & (ar1 >= ar2_min)
            in_range_ar1 = ar1[basic_mask]
            if in_range_ar1.size == 0:
                return outgoing_array
            outgoing_array[basic_mask] = isin_helper_ar[[int(v) - ar2_min for v in in_range_ar1.tolist()]]
            return outgoing_array
        elif kind == 'table':
            raise RuntimeError("You have specified kind='table', but the range of values in `ar2` or `ar1` exceed the "
                               "maximum integer of the datatype. Please set `kind` to None or 'sort'.")
    elif kind == 'table':
        raise ValueError("The 'table' method is only supported for boolean or integer arrays. Please select 'sort' "
                         "or None for kind.")
    if "O" in (ar1.dtype.kind, ar2.dtype.kind):
        # Objects need pairwise equality. They may be unhashable, or equal
        # to a different value even when unequal to themselves.
        values, tests = ar1.tolist(), ar2.tolist()
        matches = [_builtins.bool(invert)] * len(values)
        for x in tests:
            for i, v in enumerate(values):
                if invert:
                    matches[i] &= _builtins.bool(v != x)
                else:
                    matches[i] |= _builtins.bool(v == x)
        return array(matches, dtype=bool_)
    if len(ar2) < 10 * len(ar1) ** 0.145:
        if invert:
            mask = ones(len(ar1), dtype=bool_)
            for a in ar2:
                mask &= (ar1 != a)
        else:
            mask = zeros(len(ar1), dtype=bool_)
            for a in ar2:
                mask |= (ar1 == a)
        return mask
    if not assume_unique:
        ar1, rev_idx = unique(ar1, return_inverse=True)
        ar2 = unique(ar2)
    # Only the sort path promotes numbers and Unicode to a common
    # dtype. The small-set loop above compares the original operands.
    ar = concatenate((ar1, ar2))
    order = ar.argsort(kind='mergesort')
    sar = ar[order]
    bool_ar = (sar[1:] != sar[:-1]) if invert else (sar[1:] == sar[:-1])
    flag = concatenate((bool_ar, [invert]))
    ret = empty(ar.shape, dtype=bool_)
    ret[order] = flag
    return ret[:len(ar1)] if assume_unique else ret[rev_idx]


def isin(element, test_elements, assume_unique=False, invert=False, *, kind=None):
    element = asarray(element)
    return _isin(element, test_elements, assume_unique=assume_unique, invert=invert, kind=kind).reshape(element.shape)


def _in1d(ar1, ar2, assume_unique=False, invert=False, *, kind=None):
    # (NumPy 1.x's: the first argument flattened, a 1-D result)
    return isin(ravel(ar1), ar2, assume_unique=assume_unique, invert=invert, kind=kind)


in1d = _removed_alias(_in1d, "in1d", "np.isin")


def intersect1d(ar1, ar2, assume_unique=False):
    a, b = asarray(ar1).ravel(), asarray(ar2).ravel()
    if not assume_unique:
        if "O" in (a.dtype.kind, b.dtype.kind):
            x, y = a.tolist(), b.tolist()
            if set(map(type, x)) | set(map(type, y)) in ({str}, {_builtins.int}):
                # (all text or all integers: one order and one equality, so Python's sets give the same, faster)
                return array(sorted(set(x) & set(y)), dtype=object)
        # (each by its own dtype's equality, before a common one makes numbers text: 0.0 and -0.0 are one value)
        a, b = unique(a), unique(b)
    # (NumPy's: the values next to an equal one in the sorted pair, compared after promotion, as in concatenate)
    both = sort(concatenate((a, b)))
    return both[:-1][both[1:] == both[:-1]]


def _as_objects(x):
    # (converted as an array first, so a NumPy scalar in it is a Python number, as NumPy's; but one of integers past
    # 2**53, which stay exact)
    try:
        return asarray(x).astype(object)
    except NotImplementedError:
        return asarray(x, dtype=object)


def union1d(ar1, ar2):
    a, b = ar1, ar2
    if _builtins.any(isinstance(x, ndarray) and x.dtype.kind == "O" for x in (a, b)):
        # (with an object array, the other's integers past 2**53 stay exact too)
        a, b = _as_objects(a), _as_objects(b)
    return unique(concatenate((a, b), axis=None))


def setdiff1d(ar1, ar2, assume_unique=False):
    a, b = ar1, ar2
    if assume_unique:
        a = asarray(a).ravel()
        return a[isin(a, b, assume_unique=True, invert=True)]
    a = asarray(a)
    if a.size < 1000 and a.dtype.kind in "biuf":
        b = asarray(b)
        if a.size + b.size < 1000 and a.dtype is b.dtype:
            # (small arrays of one real dtype: a set of the values; a NaN equals nothing, so it is kept)
            held = set(b.ravel().tolist())
            return unique(array([v for v in a.ravel().tolist() if v != v or v not in held], dtype=a.dtype))
    a, b = unique(a), unique(b)
    return a[isin(a, b, assume_unique=True, invert=True)]


def _iter_axes(*operands):
    """The axes in the order NumPy's iterator visits them for operands of these strides, each a tuple of one length
    (an allocated output has none yet), outermost first: npyiter_find_best_axis_ordering's insertion sort (NumPy 2.5.1,
    numpy/_core/src/multiarray/nditer_constr.c, BSD 3-Clause) from C order, an axis moved inward past one of a larger
    stride, a zero stride saying nothing, C order winning where the operands disagree"""
    nd = len(operands[0])
    perm = list(range(nd - 1, -1, -1))
    for i0 in range(1, nd):
        ipos, a0 = i0, perm[i0]
        for i1 in range(i0 - 1, -1, -1):
            ambig, swap = True, False
            for strides in operands:
                s0, s1 = strides[a0], strides[perm[i1]]
                if s0 != 0 and s1 != 0:
                    if _builtins.abs(s1) <= _builtins.abs(s0):
                        swap = False
                    elif ambig:
                        swap = True
                    ambig = False
            if ambig:
                continue
            if not swap:
                break
            ipos = i1
        if ipos != i0:
            del perm[i0]
            perm.insert(ipos, a0)
    return perm[::-1]


def _concat_axes(arrays):
    """The axes of np.concatenate's result, outermost first, in the memory order NumPy gives it from its inputs:
    PyArray_CreateMultiSortedStridePerm (NumPy 2.5.1, numpy/_core/src/multiarray/shape.c, BSD 3-Clause), an insertion
    sort by decreasing stride over the arrays whose axes both have more than one element, C order winning a conflict"""
    nd = arrays[0].ndim
    perm = list(range(nd))
    for i0 in range(1, nd):
        ipos, a0 = i0, perm[i0]
        for i1 in range(i0 - 1, -1, -1):
            a1 = perm[i1]
            ambig, swap = True, False
            for x in arrays:
                if x.shape[a0] != 1 and x.shape[a1] != 1:
                    if _builtins.abs(x.strides[a0]) <= _builtins.abs(x.strides[a1]):
                        swap = False
                    elif ambig:
                        swap = True
                    ambig = False
            if not ambig:
                if not swap:
                    break
                ipos = i1
        if ipos != i0:
            del perm[i0]
            perm.insert(ipos, a0)
    return perm


def _laid_out(shape, axes):
    """The strides of a new array of this shape whose axes lie in memory in this order, outermost first"""
    st = [0] * len(shape)
    step = 1
    for ax in reversed(axes):
        st[ax] = step
        step *= shape[ax]
    return st


def _object_subtract(x, y, strides):
    """x - y for object slices of one array (strides its strides, as NumPy's would have them), each element's
    difference by Python's operator, in the order NumPy's object subtract loop visits them: its iterator's (order 'K'),
    the operands' memory order; a list stored as one element. With the strides NumPy's result would have"""
    r = empty(x.shape, dtype=object)
    axes = _iter_axes(strides)
    for jx in _itertools.product(*[range(x.shape[k]) for k in axes]):
        ix = [0] * len(axes)
        for k, j in zip(axes, jx):
            ix[k] = j
        ix = tuple(ix)
        r[ix] = x[ix] - y[ix]
    return r, _laid_out(x.shape, axes)


def diff(a, n=1, axis=-1, prepend=_NoValue, append=_NoValue):
    # (ported from NumPy 2.5.1's diff, numpy/lib/_function_base_impl.py, BSD 3-Clause; NOTICE.md: __array_function__
    # dispatched on a, prepend and append (_dispatches); n = 0 gives back the input itself; prepend
    # and append made arrays, a 0-d one broadcast to the input's shape with one along the axis, and all concatenated
    # in one call (one result_type over them); then not_equal for a bool array, else subtract, n times, over the
    # slices. Left: the subtract's floating-point warnings and errstate, and its layout (order 'K'), the runtime's)
    if n == 0:
        return a
    if n < 0:
        raise ValueError("order must be non-negative but got " + repr(n))

    a = asanyarray(a)
    nd = a.ndim
    if nd == 0:
        raise ValueError("diff requires input that is at least one dimensional")
    axis = _normalize_axis_index(axis, nd)

    combined = []
    if prepend is not _NoValue:
        prepend = asanyarray(prepend)
        if prepend.ndim == 0:
            shape = list(a.shape)
            shape[axis] = 1
            prepend = broadcast_to(prepend, tuple(shape))
        combined.append(prepend)

    combined.append(a)

    if append is not _NoValue:
        append = asanyarray(append)
        if append.ndim == 0:
            shape = list(a.shape)
            shape[axis] = 1
            append = broadcast_to(append, tuple(shape))
        combined.append(append)

    if len(combined) > 1:
        a = concatenate(combined, axis)

    slice1 = [slice(None)] * nd
    slice2 = [slice(None)] * nd
    slice1[axis] = slice(1, None)
    slice2[axis] = slice(None, -1)
    slice1 = tuple(slice1)
    slice2 = tuple(slice2)

    # (an object array's subtract by its elements' own operator, _object_subtract, in NumPy's memory order: the
    # strides NumPy's array would have, a concatenated one's as np.concatenate lays it out)
    if a.dtype.kind == "O":
        strides = _laid_out(a.shape, _concat_axes(combined)) if len(combined) > 1 else a.strides
        for _ in range(n):
            a, strides = _object_subtract(a[slice1], a[slice2], strides)
        return a
    op = not_equal if a.dtype == bool_ else subtract
    for _ in range(n):
        a = op(a[slice1], a[slice2])

    return a




def ediff1d(ary, to_end=None, to_begin=None):
    # (ported from NumPy 2.5.1's, numpy/lib/_arraysetops_impl.py, BSD 3-Clause; NOTICE.md: the result in ary's own
    # dtype, to_begin and to_end cast to it by the same_kind rule)
    ary = asanyarray(ary).ravel()
    ends = []
    for name, v in (("to_begin", to_begin), ("to_end", to_end)):
        if v is not None:
            v = asanyarray(v)
            if not can_cast(v, ary.dtype, casting="same_kind"):
                raise TypeError("dtype of `%s` must be compatible with input `ary` under the `same_kind` rule." % name)
            v = v.ravel()
        ends.append(v)
    begin, end = ends
    # (diff has the elements' own subtraction for objects, but not_equal for booleans, which subtract refuses)
    d = diff(ary) if ary.dtype.kind == "O" else subtract(ary[1:], ary[:-1])
    if to_begin is None and to_end is None:
        return d
    nb = 0 if begin is None else len(begin)
    nd = len(d)
    r = empty_like(ary, shape=nd + nb + (0 if end is None else len(end)))
    if nb:
        r[:nb] = begin
    if end is not None and len(end):
        r[nb + nd:] = end
    r[nb:nb + nd] = d
    return r


def _gradient_edge(out, i, v):
    # (a Python complex, from a step that is one, is refused by a real array in NumPy; a NumPy complex loses its
    # imaginary part with a ComplexWarning. The runtime's assignment warns for both)
    if type(v) is complex and out.dtype.kind != "c":
        raise TypeError("float() argument must be a string or a real number, not 'complex'")
    out[i] = v


def gradient(f, *varargs, axis=None, edge_order=1):
    # (ported from NumPy 2.5.1's, numpy/lib/_function_base_impl.py, BSD 3-Clause; NOTICE.md: in f's own dtype when it
    # is floating or complex, float64 for any other; dates are not supported here)
    f = _object_numbers(f)
    axes = tuple(range(f.ndim)) if axis is None else _normalize_axis_tuple(axis, f.ndim)
    n = len(varargs)
    if n == 0:
        steps = [1.0] * len(axes)
    elif n == 1 and ndim(varargs[0]) == 0:
        steps = varargs * len(axes)
    elif n == len(axes):
        # (each spacing a scalar, or 1-D coordinates as long as its axis)
        steps = list(varargs)
        for i, x in enumerate(steps):
            x = _object_numbers(x)
            if x.ndim == 0:
                continue
            if x.ndim != 1:
                raise ValueError("distances must be either scalars or 1d")
            if len(x) != f.shape[axes[i]]:
                raise ValueError("when 1d, distances must match the length of the corresponding dimension")
            if x.dtype.kind in "iu":
                # (float64, so that small integers do not wrap in diff)
                x = x.astype(float64)
            dx = diff(x)
            steps[i] = dx[0] if _all0(dx == dx[0]) else dx
    else:
        raise TypeError("invalid number of arguments")
    if edge_order > 2:
        raise ValueError("'edge_order' greater than 2 not supported")

    otype = f.dtype
    if otype.kind not in "fc":
        if otype.kind in "iu":
            f = f.astype(float64)
        otype = float64

    res = []
    for ax, h in zip(axes, steps):
        if f.shape[ax] < edge_order + 1:
            raise ValueError("Shape of array too small to calculate a numerical gradient, at least (edge_order + 1) elements are required.")
        out = empty_like(f, dtype=otype)
        at = lambda i: (slice(None),) * ax + (i,)
        lo, mid, hi = f[at(slice(None, -2))], f[at(slice(1, -1))], f[at(slice(2, None))]
        even = ndim(h) == 0
        if even:
            out[at(slice(1, -1))] = (hi - lo) / (2. * h)
        else:
            d1, d2 = h[:-1], h[1:]
            shape = (-1,) + (1,) * (f.ndim - ax - 1)
            a = (-d2 / (d1 * (d1 + d2))).reshape(shape)
            b = ((d2 - d1) / (d1 * d2)).reshape(shape)
            c = (d1 / (d2 * (d1 + d2))).reshape(shape)
            out[at(slice(1, -1))] = a * lo + b * mid + c * hi
        if edge_order == 1:
            out[at(0)] = (f[at(1)] - f[at(0)]) / (h if even else h[0])
            out[at(-1)] = (f[at(-1)] - f[at(-2)]) / (h if even else h[-1])
        else:
            if even:
                a, b, c = -1.5 / h, 2. / h, -0.5 / h
            else:
                d1, d2 = h[0], h[1]
                a, b, c = -(2. * d1 + d2) / (d1 * (d1 + d2)), (d1 + d2) / (d1 * d2), -d1 / (d2 * (d1 + d2))
            _gradient_edge(out, at(0), a * f[at(0)] + b * f[at(1)] + c * f[at(2)])
            if even:
                a, b, c = 0.5 / h, -2. / h, 1.5 / h
            else:
                d1, d2 = h[-2], h[-1]
                a, b, c = d2 / (d1 * (d1 + d2)), -(d2 + d1) / (d1 * d2), (2. * d2 + d1) / (d2 * (d1 + d2))
            _gradient_edge(out, at(-1), a * f[at(-3)] + b * f[at(-2)] + c * f[at(-1)])
        res.append(out)
    return res[0] if len(axes) == 1 else tuple(res)


def trapezoid(y, x=None, dx=1.0, axis=-1):
    y = asarray(y)
    lo = [slice(None)] * y.ndim
    hi = [slice(None)] * y.ndim
    lo[axis] = slice(None, -1)  # (first, as NumPy's: a list axis is list indexing's own TypeError)
    hi[axis] = slice(1, None)
    n = y.shape[axis]
    if x is None:
        d = dx
    else:
        x = asarray(x)
        d = diff(x) if x.ndim == 1 else diff(x, axis=axis)
        if x.ndim == 1 and y.ndim > 1:
            s = [1] * y.ndim
            s[axis] = n - 1
            d = d.reshape(s)
    return _sum0(d * (y[tuple(hi)] + y[tuple(lo)]) / 2.0, axis=axis)


trapz = _removed_alias(trapezoid, "trapz", "np.trapezoid")


def cross(a, b, axisa=-1, axisb=-1, axisc=-1, axis=None):
    if axis is not None:
        axisa = axisb = axisc = axis
    a, b = asarray(a), asarray(b)
    if a.ndim == 0 or b.ndim == 0:
        raise ValueError("At least one array has zero dimension")
    axisa = _normalize_axis_index(axisa, a.ndim, "axisa")
    axisb = _normalize_axis_index(axisb, b.ndim, "axisb")
    a, b = moveaxis(a, axisa, -1), moveaxis(b, axisb, -1)
    if a.shape[-1] != 3 or b.shape[-1] != 3:
        raise ValueError("Both input arrays must be (arrays of) 3-dimensional vectors, but they are "
                         "%d and %d dimensional instead." % (a.shape[-1], b.shape[-1]))

    # np.broadcast uses a legacy iterator on each component slice, in argument
    # order. Its 32 dimensions exclude the vector axis.
    for ndim in (a.ndim - 1, b.ndim - 1):
        if ndim > 32:
            raise RuntimeError(f"this function only supports up to 32 dimensions but the array has {ndim}.")
    shape = broadcast_shapes(a.shape[:-1], b.shape[:-1])
    axisc = _normalize_axis_index(axisc, len(shape) + 1, "axisc")
    dt = promote_types(a.dtype, b.dtype)
    if dt.kind == "O":
        # The temporary follows the inputs' iterator order. Read their strides
        # before a cast to object can make a transposed input C-contiguous.
        axes = _iter_axes(*[broadcast_to(x, shape + (3,)).strides[:-1] for x in (a, b)])
    a, b = asarray(a, dt), asarray(b, dt)
    c = empty(shape + (3,), dtype=dt)
    if dt.kind == "O":
        # NumPy writes the first product and the difference into c (C order).
        a, b = broadcast_to(a, c.shape), broadcast_to(b, c.shape)
        order = axes + [len(shape)]
        ta, tb = a.transpose(order), b.transpose(order)
        tmp = empty(shape, dtype=dt)
        out = tmp.transpose(axes)
    for i, j, k in ((0, 1, 2), (1, 2, 0), (2, 0, 1)):
        if dt.kind == "O":
            # Each operation visits the whole batch. Subtract with Python's
            # binary operator even though the result overwrites the first product.
            for ix in ndindex(shape):
                c[ix + (i,)] = a[ix + (j,)] * b[ix + (k,)]
            for ix in ndindex(out.shape):
                out[ix] = ta[ix + (k,)] * tb[ix + (j,)]
            for ix in ndindex(shape):
                c[ix + (i,)] = c[ix + (i,)] - tmp[ix]
        else:
            c[..., i] = a[..., j] * b[..., k] - a[..., k] * b[..., j]
    return moveaxis(c, -1, axisc)


def _interp_asarray(v, dt):
    """asarray(v, dtype=dt), a Python complex into float64 refused in float()'s words, as NumPy's"""
    try:
        return asarray(v, dtype=dt)
    except TypeError as e:
        if str(e) != "can't convert complex to float":
            raise
        raise TypeError("float() argument must be a string or a real number, not 'complex'") from None


def _interp_array(v, dt, one_d):
    """NumPy's PyArray_ContiguousFromAny(v, dt, n, n) as its arr_interp takes its arguments (x any shape, xp and fp
    1-d): an ndarray cast to dt under the safe rule (from a bool, integer or float dtype, or a complex one into
    complex128), a NumPy scalar cast as it is (a complex one into float64 with the ComplexWarning), anything else
    made an array in dt; NumPy's errors"""
    if isinstance(v, generic):
        # (one value: no 1-d array, refused before any cast, as NumPy's)
        if one_d:
            raise ValueError("object of too small depth for desired array")
        v = asarray(v)
        return v if v.dtype == dt else v.astype(dt)
    if isinstance(v, ndarray):
        if one_d and v.ndim != 1:
            raise ValueError("object too deep for desired array" if v.ndim > 1 else
                             "object of too small depth for desired array")
        if v.dtype != dt:
            if v.dtype.kind not in ("biufc" if dt is complex128 else "biuf"):
                raise TypeError("Cannot cast array data from %r to %r according to the rule 'safe'" % (v.dtype, dtype(dt)))
            # (a bool's every nonzero byte 1, as NumPy's cast reads it)
            v = asarray(v != 0).astype(dt) if v.dtype.kind == "b" else v.astype(dt)
        return v
    a = _interp_asarray(v, dt)
    if one_d and a.ndim != 1:
        if a.ndim > 1:
            raise ValueError("setting an array element with a sequence. The requested array would exceed the maximum "
                             "number of dimension of 1.")
        raise ValueError("object of too small depth for desired array")
    return a


def _interp_real(v):
    """PyFloat_AsDouble(v), as arr_interp converts left and right: a float's value, else its __float__, else its
    __index__, else NumPy's TypeError (a str or a complex is no real number)"""
    if isinstance(v, float):
        return float.__float__(v)
    # (an array of one value but some dimensions: NumPy 2.5's ndarray.__float__ refuses it)
    if isinstance(v, ndarray):
        if v.ndim:
            raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
        # (a complex value: ndarray.__float__'s float() of the Python complex)
        if v.dtype.kind == "c":
            raise TypeError("float() argument must be a string or a real number, not 'complex'")
    # (a NumPy complex scalar: its __float__, the real part with NumPy's ComplexWarning)
    if isinstance(v, complexfloating):
        import warnings

        warnings.warn("Casting complex values to real discards the imaginary part", exceptions.ComplexWarning,
                       stacklevel=3)
        return float(complex.real.__get__(complex(v)))
    # (the type's slots, read from its MRO's own dicts: no metaclass __getattr__ or __getattribute__ consulted)
    t = type(v)
    if _interp_type_lookup(t, "__float__") is not _interp_missing:
        return float(v)
    if _interp_type_lookup(t, "__index__") is not _interp_missing:
        return float(_operator.index(v))
    raise TypeError("must be real number, not %s" % t.__name__)


def _interp_type_lookup(t, name):
    """name in t's MRO, as CPython's _PyType_Lookup: the raw attribute, read by the runtime from the types' own
    dicts (no metaclass __getattribute__, __getattr__, __mro__ or __dict__ consulted), or _interp_missing"""
    from _pyjs_types import lookup

    found, a = lookup(t, name)
    return a if found else _interp_missing


def _interp_lookup_special(v, name):
    """CPython's _PyObject_LookupSpecial(v, name): the attribute found on type(v)'s MRO (never v's own), bound through
    the raw __get__ of its type, __get__(a, v, type(v)), where it has one (a function, staticmethod, classmethod,
    property or any other descriptor), else as it is (a callable instance, None or any other value, called as it
    is); _interp_missing where no class has it"""
    t = type(v)
    a = _interp_type_lookup(t, name)
    if a is _interp_missing:
        return a
    get = _interp_type_lookup(type(a), "__get__")
    return a if get is _interp_missing else get(a, v, t)


_interp_missing = object()


def _interp_complex_part(v, imag):
    """One part of PyComplex_RealAsDouble(v) or PyComplex_ImagAsDouble(v) through CPython's try_complex_special_method:
    __complex__ looked up and bound for this part, then called; its result a complex (a strict subclass with the
    DeprecationWarning, its own value read, never its properties'); _interp_missing where the type has no __complex__"""
    f = _interp_lookup_special(v, "__complex__")
    if f is _interp_missing:
        return _interp_missing
    c = f()
    if type(c) is not complex:
        if not isinstance(c, complex):
            raise TypeError("__complex__ returned non-complex (type %s)" % type(c).__name__)
        import warnings

        warnings.warn("__complex__ returned non-complex (type %s).  The ability to return an instance of a strict "
                      "subclass of complex is deprecated, and may be removed in a future version of Python."
                      % type(c).__name__, DeprecationWarning, stacklevel=4)
    return complex.imag.__get__(c) if imag else complex.real.__get__(c)


def _interp_complex(v):
    """PyComplex_RealAsDouble(v) and PyComplex_ImagAsDouble(v), as arr_interp_complex converts left and right: a
    complex's parts, else its __complex__'s, looked up, bound and called once for each part, as CPython 3.14's two
    calls, else PyFloat_AsDouble's real value and 0.0"""
    if isinstance(v, complex):
        return complex.real.__get__(v), complex.imag.__get__(v)
    if isinstance(v, ndarray) and v.ndim:
        raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
    re = _interp_complex_part(v, False)
    if re is _interp_missing:
        return _interp_real(v), 0.0
    im = _interp_complex_part(v, True)
    return re, 0.0 if im is _interp_missing else im


def _interp_float64(v, dt):
    """np.asarray(v, dtype=dt) as interp's periodic branch converts x, xp and fp: a bool array's every nonzero byte
    1, as NumPy's cast reads it"""
    if isinstance(v, ndarray) and v.dtype.kind == "b":
        return asarray(v != 0).astype(dt)
    return _interp_asarray(v, dt)


def _interp_remainder(v, period):
    """v % period (a float64 array, period positive or NaN) with NumPy's floating-point error: the remainder of an
    infinity by any period not NaN is invalid, under np.errstate's mode (the one flag NumPy's float64 remainder
    raises here, measured over signed zeros, subnormals, huge values, infinities and NaN)"""
    with errstate(invalid="ignore"):
        r = v % period
    # (a 0-d v's isinf is a NumPy bool, whose any() is refused under np.errstate's 'raise': the array's)
    if period == period and v.size and bool(asarray(isinf(v)).any()):
        msg = "invalid value encountered in remainder"
        mode = geterr()["invalid"]
        if mode == "raise":
            raise FloatingPointError(msg)
        if mode == "warn":
            import warnings

            warnings.warn(msg, RuntimeWarning, stacklevel=3)
    return r


def interp(x, xp, fp, left=None, right=None, period=None):
    # (one float on float64 arrays, the common call: one runtime call, None where the steps below would not take
    # the kernel exactly so)
    if type(x) is float and left is None and right is None and period is None:
        r = _np.interp_float(x, xp, fp)
        if r is not None:
            return r
    # (NumPy 2.5.1's interp (numpy/lib/_function_base_impl.py), then its compiled arr_interp or arr_interp_complex
    # (numpy/_core/src/multiarray/compiled_base.c): the conversions and checks here, in NumPy's order, the loop the
    # runtime's, step for step)
    fp = asarray(fp)
    cplx = iscomplexobj(fp)
    dt = complex128 if cplx else float64
    if period is not None:
        if period == 0:
            raise ValueError("period must be a non-zero value")
        # (a 0-d object array's abs its value's, as NumPy's ufunc returns that object)
        if isinstance(period, ndarray) and period.ndim == 0 and period.dtype.kind == "O":
            period = period[()]
        period = _builtins.abs(period)
        left = right = None
        x = _interp_float64(x, float64)
        xp = _interp_float64(xp, float64)
        fp = _interp_float64(fp, dt)
        if xp.ndim != 1 or fp.ndim != 1:
            raise ValueError("Data points must be 1-D sequences")
        if xp.shape[0] != fp.shape[0]:
            raise ValueError("fp and xp are not of the same length")
        # (NumPy's normalizing of the periodic boundaries: x and xp modulo the period, xp sorted with fp, and one
        # knot of the next period's continuation each side)
        x = _interp_remainder(x, period)
        xp = _interp_remainder(xp, period)
        asort_xp = argsort(xp)
        xp = xp[asort_xp]
        fp = fp[asort_xp]
        xp = concatenate((xp[-1:] - period, xp, xp[0:1] + period))
        fp = concatenate((fp[-1:], fp, fp[0:1]))
    # (a float32 fp read in place: its values are exactly those of its float64 copy)
    if cplx or fp.ndim != 1 or fp.dtype.kind != "f" or fp.dtype.itemsize < 4:
        fp = _interp_array(fp, dt, True)
    xp = _interp_array(xp, float64, True)
    x = _interp_array(x, float64, False)
    n = xp.shape[0]
    if n == 0 and x.size != 0:
        raise ValueError("array of sample points is empty")
    if fp.shape[0] != n:
        raise ValueError("fp and xp are not of the same length.")
    # (left and right converted only where there are values, after the checks, as NumPy's; None the runtime's fp's
    # ends)
    some = x.size != 0
    if cplx:
        lr, li = _interp_complex(left) if some and left is not None else (None, None)
        hr, hi = _interp_complex(right) if some and right is not None else (None, None)
        r = _np.interp_c128(x, xp, fp, lr, li, hr, hi)
    else:
        lo = _interp_real(left) if some and left is not None else None
        hi = _interp_real(right) if some and right is not None else None
        r = _np.interp_f64(x, xp, fp, lo, hi)
    return r if r.ndim else r[()]


def _one_axis(x):
    # (an operand of convolve or correlate: one of more axes is refused, never flattened; a 0-d one is one element to
    # convolve, and refused by correlate)
    x = asarray(x)
    if x.ndim > 1:
        raise ValueError("object too deep for desired array")
    return x


def convolve(a, v, mode="full"):
    return _convolve(a, v, mode, False)


def correlate(a, v, mode="valid"):
    a, v = _one_axis(a), _one_axis(v)
    if not a.ndim or not v.ndim:
        raise ValueError("object of too small depth for desired array")
    return _convolve(a, v[::-1].conj(), mode, True)


def _convolve(a, v, mode, correlation):
    a, v = _one_axis(a).ravel(), _one_axis(v).ravel()
    if a.size == 0:
        raise ValueError("first array argument cannot be empty" if correlation else "a cannot be empty")
    if v.size == 0:
        raise ValueError("second array argument cannot be empty" if correlation else "v cannot be empty")
    swapped = a.size < v.size
    if swapped:
        a, v = v, a
    n, m = a.size, v.size
    dt = result_type(a, v)
    # (the operands' dense copies, made while a and v are held, then the result with them)
    _np._admit_work(2 * (n + m) * dt.itemsize, "numpy.convolve")
    a, v = a.astype(dt), v.astype(dt)
    r = _np._convolve_full(a, v)
    if r is None:
        # (bool, float16, object, or integers whose exact sums pass 2**53)
        av, vv = a.tolist(), v.tolist()
        full_ = [0] * (n + m - 1)
        for i in range(n):
            ai = av[i]
            for j in range(m):
                full_[i + j] += ai * vv[j]
        if dt.kind in "iu":
            # (integer products and sums wrap in the result's dtype, as C's)
            low, span = (-1 << 8 * dt.itemsize - 1) if dt.kind == "i" else 0, 1 << 8 * dt.itemsize
            full_ = [(x - low) % span + low for x in full_]
        r = array(full_, dtype=dt)
    if mode == "full":
        return r
    if mode == "same":
        # NumPy reverses a swapped correlation after cropping, so for even m the extra term is trimmed on the left.
        start = m // 2 if correlation and swapped else (m - 1) // 2
        return r[start:start + n]
    if mode == "valid":
        return r[m - 1:n]
    raise ValueError("mode must be 'full', 'same' or 'valid'")


def _histogram_args(a, weights):
    a = asarray(a)
    if a.dtype.kind == "O":
        a = _np.floats(a)
    if a.dtype.kind == "b":
        import warnings
        warnings.warn("Converting input from bool to <class 'numpy.uint8'> for compatibility.", RuntimeWarning, stacklevel=3)
        a = a.astype(uint8)
    if weights is not None:
        weights = asarray(weights)
        if weights.shape != a.shape:
            raise ValueError("weights should have the same shape as a.")
        weights = weights.ravel()
    return a.ravel(), weights


def _histogram_range(a, range):
    # (the outer edges: the given range or the data's; a number of another library is read as a float, an array of no
    # dimensions keeps its type)
    def finite(v):
        if isinstance(v, (str, bytes)):
            raise TypeError("ufunc 'isfinite' not supported for the input types, and the inputs could not be safely "
                            "coerced to any supported types according to the casting rule ''safe''")
        return isfinite(v) if isinstance(v, (generic, ndarray, complex)) else _math.isfinite(v)
    if range is not None:
        lo, hi = [v if isinstance(v, (int, float, complex, str, bytes, generic, ndarray)) else float(v) for v in range]
        if lo > hi:
            raise ValueError("max must be larger than min in range parameter.")
        if not (finite(lo) and finite(hi)):
            raise ValueError(f"supplied range of [{lo}, {hi}] is not finite")
    elif a.size == 0:
        lo, hi = 0, 1
    else:
        lo, hi = a.min(), a.max()
        if not (finite(lo) and finite(hi)):
            raise ValueError(f"autodetected range of [{lo}, {hi}] is not finite")
    if lo == hi:
        lo, hi = lo - 0.5, hi + 0.5
    return lo, hi


def _histogram_edges(a, bins, range, weights):
    # (the edges, and whether they are a number of equal bins)
    import operator
    if isinstance(bins, str):
        from numpy._on_demand import _histogram_estimate
        lo, hi, n = _histogram_estimate(a, str(bins), range, weights)
    elif ndim(bins) == 0:
        try:
            n = operator.index(bins)
        except TypeError as e:
            raise TypeError("`bins` must be an integer, a string, or an array") from e
        if n < 1:
            raise ValueError("`bins` must be positive, when an integer")
        lo, hi = _histogram_range(a, range)
    else:
        edges = asarray(bins)
        if edges.dtype.kind not in "biufc":
            edges = _floats(bins)
        if edges.ndim != 1:
            raise ValueError("`bins` must be 1d, when an array")
        if (edges[:-1] > edges[1:]).any():
            raise ValueError("`bins` must increase monotonically, when an array")
        return edges, False
    dt = result_type(lo, hi, a)
    edges = linspace(lo, hi, n + 1, dtype=float64 if dt.kind in "iu" else dt)
    if (edges[:-1] >= edges[1:]).any():
        raise ValueError(f"Too many bins for data range. Cannot create {n} finite-sized bins.")
    return edges, True


def histogram(a, bins=10, range=None, density=None, weights=None):
    a, weights = _histogram_args(a, weights)
    edges, uniform = _histogram_edges(a, bins, range, weights)
    if uniform and edges.dtype.kind == "c" and (weights is None or weights.dtype.kind != "O"):
        from numpy._on_demand import _histogram_complex
        hist = _histogram_complex(a, weights, edges)
    elif weights is not None:
        hist = _weighted_histogram(a, weights, edges, uniform)
    elif uniform:
        hist = _np.hist_uniform(a, edges[0], edges[-1], edges.size - 1, edges)
    else:
        cum = _histogram_places(sort(a), edges)
        hist = cum[1:] - cum[:-1]
    if density:
        hist = hist / array(diff(edges), dtype=float64) / _sum0(hist)
    return hist, edges


def _histogram_places(a, edges):
    # (how many of the sorted values are below each edge, the last edge's own included)
    n = searchsorted(a, edges, "left")
    if n.size:
        n[-1] = searchsorted(a, edges[-1], "right")
    return n


def _weighted_histogram(a, wa, edges, uniform):
    """NumPy's weighted histogram, in the weights' dtype: for a number of bins, each bin's weights summed in
    float64 in order (its bincount) and cast back; for edges, blocks of 65536 values sorted by value, their weights'
    running sums in the weights' dtype read at each edge and added up, then differenced, so a sum rounds as NumPy's
    (a weight of 1.0 after 1e16 is lost) and an infinite weight makes NaN in later bins. Bool weights with edges
    raise NumPy's UFuncTypeError, its running sum being int64."""
    nb, kind = edges.size - 1, wa.dtype.kind
    if nb < 0:
        return empty(0, dtype=wa.dtype)
    if uniform and kind != "O":
        e, av, wv = edges.tolist(), a.tolist(), wa.tolist()
        lo, hi = e[0], e[-1]
        # (NumPy's bincount, a block of 65536 values at a time, each block's sums cast to the weights' dtype and
        # added up in it)
        total = zeros(nb, dtype=wa.dtype)
        for s in _builtins.range(0, len(av), 65536):
            sums = [0.0] * nb
            for v, x in zip(av[s:s + 65536], wv[s:s + 65536]):
                if not lo <= v <= hi:
                    continue
                k = _builtins.min(int((v - lo) / (hi - lo) * nb), nb - 1)
                if v < e[k]:
                    k -= 1
                elif k < nb - 1 and v >= e[k + 1]:
                    k += 1
                sums[k] += complex(x) if kind == "c" else float(x)
            total = total + array(sums).astype(wa.dtype)
        return total
    if kind == "b":
        raise _UFuncTypeError("Cannot cast ufunc 'add' output from dtype('int64') to dtype('bool') with casting rule "
                              "'same_kind'")
    # (object weights, for a number of bins too, take this path in NumPy, summed as Python sums them)
    exact = kind in "iuO"
    cum = [0] * (nb + 1) if exact else zeros(nb + 1, dtype=wa.dtype)
    for s in _builtins.range(0, a.size, 65536):
        order = argsort(a[s:s + 65536], kind="stable")
        idx, sw = _histogram_places(a[s:s + 65536][order], edges), wa[s:s + 65536][order]
        if exact:
            cw = [0]
            for x in sw.tolist():
                cw.append(cw[-1] + x)
            cum = [c + cw[i] for c, i in zip(cum, idx.tolist())]
        else:
            cum = cum + concatenate((zeros(1, dtype=wa.dtype), _cumsum0(sw)))[idx]
    if kind == "O":
        return array([cum[i + 1] - cum[i] for i in _builtins.range(nb)], dtype=object)
    if exact:
        return array([cum[i + 1] - cum[i] for i in _builtins.range(nb)], dtype=int64).astype(wa.dtype)
    return diff(cum)


def histogram_bin_edges(a, bins=10, range=None, weights=None):
    a, weights = _histogram_args(a, weights)
    return _histogram_edges(a, bins, range, weights)[0]


def _bincount_arg(a, dt):
    # (one-dimensional, and cast safely; an empty list has no type yet, and a list of weights is read as floats)
    x = asarray(a) if dt is int64 or isinstance(a, ndarray) else asarray(a, dt)
    if x.ndim != 1:
        raise ValueError("object too deep for desired array" if x.ndim else "object of too small depth for desired array")
    if not can_cast(x.dtype, dt) and (x.size or isinstance(a, ndarray)) and not (dt is int64 and x.dtype == uint64):
        raise TypeError("Cannot cast array data from %r to %r according to the rule 'safe'" % (x.dtype, dtype(dt)))
    return x


def bincount(x, weights=None, minlength=0):
    if minlength is None:
        raise TypeError("use 0 instead of None for minlength")
    x = _bincount_arg(x, int64)
    minlength = _scalar_arg(minlength)
    if isinstance(minlength, (_builtins.bool, bool_)):
        raise TypeError("an integer is required")
    minlength = _index(minlength)
    if not -2**63 <= minlength < 2**63:
        raise OverflowError("Python int too large to convert to C long")
    if minlength < 0:
        raise ValueError("'minlength' must not be negative")
    if x.size == 0:
        # (NumPy 2.5.1 gives int64 with weights too: numpy#33203)
        return zeros(minlength, int64 if weights is None else float64)
    if x.min() < 0:
        raise ValueError("'list' argument must have no negative elements")
    xs = x.tolist()
    n = _builtins.max(_builtins.max(xs) + 1, minlength)
    w, dt = [1] * len(xs), int64
    if weights is not None:
        w, dt = _bincount_arg(weights, float64).tolist(), float64
        if len(w) != len(xs):
            raise ValueError("The weights and list don't have the same length.")
    zero = 0 if weights is None else 0.0
    if n > 4 * len(xs) + 1000:
        # (mostly zeros: an array made at once, refused where it is too large, and the bins that have a value)
        totals = {}
        for v, wt in zip(xs, w):
            totals[v] = totals.get(v, zero) + wt
        res = zeros(n, dt)
        res[array(list(totals), dtype=int64)] = array(list(totals.values()), dtype=dt)
        return res
    res = [zero] * n
    for v, wt in zip(xs, w):
        res[v] += wt
    return array(res, dtype=dt)


def digitize(x, bins, right=False):
    x, bins = asarray(x), asarray(bins)
    if x.dtype.kind == "c":
        raise TypeError("x may not be complex")
    _check_search_depth(bins)
    if bins.dtype.kind == "U" or not can_cast(bins.dtype, float64):
        raise TypeError("Cannot cast array data from %r to dtype('float64') according to the rule 'safe'" % bins.dtype)
    # NumPy checks monotonicity with ordinary comparisons, then searches in sort
    # order. Skip initial ties. A NaN at the first change selects decreasing.
    b = bins.tolist()
    i = 1
    while i < len(b) and b[i] == b[0]:
        i += 1
    increasing = i >= len(b) or b[i] > b[0]
    for j in range(i + 1, len(b)):
        if (b[j] < b[j - 1] if increasing else b[j] > b[j - 1]):
            raise ValueError("bins must be monotonically increasing or decreasing")
    side = "left" if right else "right"
    if increasing:
        return searchsorted(bins, x, side=side)
    return len(b) - searchsorted(bins[::-1], x, side=side)


# ------------------------------------------------------------------ products

def _blas_scalar(x):
    # (NumPy's _select_matrix_shape: a 1-D array of at most one element, or a 2-D one of one row of at most one)
    return x.ndim == 1 and x.shape[0] <= 1 or x.ndim == 2 and x.shape[0] <= 1 and x.shape[1] == 1


def _dot2(a, b):
    # (a 1-D or 2-D product as NumPy's dot computes it, cblas_matrixproduct: matmul's, but where one operand is a
    # lone element (a (1,), or a (1, 1)) it scales the other. One output element is that product, each operation
    # rounded in the dtype, a -0.0 kept; more are an axpy into zeros, and OpenBLAS's axpy does nothing for a zero
    # scale: zeros, though the other holds inf or nan. matmul does not do this.  For float and complex only, the
    # types BLAS is called for. A matrix times a vector is OpenBLAS's gemv as dot calls it, not as matmul does)
    if _fp_watch and "O" not in (a.dtype.kind, b.dtype.kind):
        with errstate(all="ignore"):
            r = _dot2_values(a, b)
        _np._fp_products("dot", a, b, r, True)
        return r
    return _dot2_values(a, b)


def _dot2_values(a, b):
    r = _np.matmul(a, b, False, "dot")
    if type(r) is not ndarray and not isinstance(r, generic):  # (an element of object arrays)
        return r
    if r.dtype.kind not in "fc" or not r.size or not (_blas_scalar(a) or _blas_scalar(b)):
        return r
    s, x = (b, a) if _blas_scalar(b) else (a, b)
    if s.size != 1:
        return r
    s = s.reshape(()).astype(r.dtype)
    if r.size == 1:
        return _product1(x.astype(r.dtype).reshape(r.shape), s, r.dtype)
    if s == 0:
        return zeros(r.shape, r.dtype)
    return r


def _dot0(a, b):
    # (a 0-d operand times a 1-D or 2-D one of floats or complex numbers is the scaling of _dot2, a matrix's along its
    # longer axis; None: multiply's)
    dt = result_type(a.dtype, b.dtype) if a.dtype.kind in "biufc" and b.dtype.kind in "biufc" else None
    x, s = (a, b) if b.ndim == 0 else (b, a)
    if dt is None or dt.char not in "fdFD" or x.ndim > 2 or not x.size:
        return None
    x, s = asarray(x, dtype=dt), s.astype(dt)
    if _fp_watch:
        with errstate(all="ignore"):
            r = _scaled(x, s, dt)
        if x.size == 1:
            _np._fp_products("dot", x.reshape(1), s.reshape(1), r.reshape(()), True)
        elif s != 0:  # (a zero scale: nothing is computed)
            y, by_rows = _lines(x)
            _np._fp_products("dot", (y if by_rows else y.copy().T)[..., None], s.reshape(1), r.reshape(y.shape) if by_rows else r.T, True)
        return r
    return _scaled(x, s, dt)


def _lines(x):
    # (the lines of x that NumPy scales one by one, along its longer axis, and whether they are its rows; an operand
    # strided backwards is copied first)
    if _builtins.min(x.strides) < 0:
        x = x.copy()
    if x.ndim == 1 or 1 in x.shape or x.shape[0] < x.shape[1]:
        # (each row contiguous where x's is)
        return x if x.ndim == 1 else x.T if x.shape[1] == 1 else x, True
    return x, False


def _product1(x, s, dt):
    # (the product of two lone elements, each operation rounded)
    if dt.kind == "f":
        return multiply(x, s)
    xr, xi, sr, si = x.real, x.imag, s.real, s.imag
    r = empty(x.shape, dt)
    r.real = xr * sr - xi * si
    r.imag = xr * si + xi * sr
    return r


def _scaled(x, s, dt):
    if x.size == 1:
        return _product1(x, s, dt)
    if s == 0:
        return zeros(x.shape, dt)
    if dt.kind == "f":
        r = multiply(x, s)
        r += 0
        return r if r.flags.c_contiguous else r.copy()
    y, by_rows = _lines(x)
    if by_rows:
        return _np.matmul(y[..., None], s.reshape(1), False, "dot").reshape(x.shape).copy()
    xr, xi, sr, si = y.real, y.imag, s.real, s.imag
    r = empty(x.shape, dt)
    r.real = xr * sr - xi * si + sr.dtype.type(0)
    r.imag = xr * si + xi * sr + sr.dtype.type(0)
    return r


def _dot_args(a, b):
    # (NumPy's dot, inner and vdot convert each operand twice: once for the type of the product, a copy, then to that
    # type; seen only by an object whose own __array__ does the converting)
    if type(a) is ndarray and (type(b) is ndarray or type(b) is float or type(b) is int):
        return a, b if type(b) is ndarray else asarray(b)
    if (type(a) is ndarray or not hasattr(type(a), "__array__")) and (type(b) is ndarray or not hasattr(type(b), "__array__")):
        return asarray(a), asarray(b)
    own = lambda x: not isinstance(x, (ndarray, generic)) and hasattr(type(x), "__array__")
    x = array(a, copy=True) if own(a) else asarray(a)
    y = array(b, copy=True) if own(b) else asarray(b)
    dt = result_type(x.dtype, y.dtype) if x.dtype.kind in "biufc" and y.dtype.kind in "biufc" else None
    return asarray(a, dtype=dt) if own(a) else x, asarray(b, dtype=dt) if own(b) else y


def _dot_into(a, b, out):
    # (dot's out=, NumPy's manual: exactly the array dot would return, of its dtype, dimensions and C-contiguous; a
    # product by a 0-d operand is multiply's, whose out takes any shape and dtype that casting allows, but for the float
    # and complex products of at most two dimensions, which NumPy leaves to BLAS)
    if not isinstance(out, ndarray):
        raise TypeError("'out' must be an array")
    objects = a.dtype.kind == "O" or b.dtype.kind == "O"
    if (a.ndim == 0 or b.ndim == 0) and (objects or out.dtype.kind == "O" or a.ndim + b.ndim > 2 or result_type(a.dtype, b.dtype).char not in "fdFD"):
        r = multiply(a, b, out=out)
        return r if r.ndim else r[()]
    _out_writeable(out)
    r = dot(a, b)
    given, shape = r if isinstance(r, (ndarray, generic)) and not objects else None, r.shape if isinstance(r, ndarray) else ()
    if out.dtype != (_dtype_of(object) if given is None else given.dtype) or out.ndim != len(shape) or not out.flags.c_contiguous:
        raise ValueError("output array is not acceptable (must have the right datatype, number of dimensions, and be a C-Array)")
    if out.shape != shape:
        raise ValueError("output array has wrong dimensions")
    out[...] = r if given is not None or shape else _object0(r)
    return out if out.ndim else out[()]


def dot(a, b, out=None):
    if _fp_watch and out is not None:
        r, held = _np._fp_catch(lambda: _dot_into(*_dot_args(a, b), out))
        _np._fp_say(held)
        return r
    a, b = _dot_args(a, b)
    if out is not None:
        return _dot_into(a, b, out)
    if a.ndim == 0 or b.ndim == 0:
        r = _dot0(a, b)
        if r is not None:
            return r if type(r) is not ndarray or r.ndim else r[()]
        if _fp_watch and "O" not in (a.dtype.kind, b.dtype.kind):
            with errstate(all="ignore"):
                r = multiply(a, b)
            _np._fp_check("multiply", "dot", [a, b], r)
        else:
            r = multiply(a, b)
        return r if type(r) is not ndarray or r.ndim else r[()]
    if b.ndim > 2:
        return _tensordot(a, b, [a.ndim - 1], [b.ndim - 2], False)
    if a.ndim > 2:
        # (matmul's sums, but C-contiguous, as NumPy's dot allocates its result: not matmul's batched layout)
        r = _np.matmul(a, b, True)
        if _fp_watch and "O" not in (a.dtype.kind, b.dtype.kind):
            _np._fp_products("dot", a, b, r, True)
        return r
    r = _dot2(a, b)
    return r if type(r) is not ndarray or r.ndim else r[()]


def _matmul_loop(a, b, out, casting="same_kind", dtype=None):
    # (matmul's casting= and dtype=: the operands cast to the loop's dtype, dtype or their common one, under the rule)
    if casting not in _CASTINGS:
        raise ValueError("casting must be one of 'no', 'equiv', 'safe', 'same_kind', 'unsafe' (got %r)" % (casting,))
    _general_dtype(dtype)
    dt = result_type(a, b) if dtype is None else _dtype_of(dtype)
    if dt.kind not in "biufc" or casting != "same_kind" and out is not None and out is not Ellipsis:
        raise NotImplementedError("matmul with this casting=, dtype= or out= is not supported yet")
    for i, x in enumerate((a, b)):
        if not _can_cast_rule(x.dtype, dt, casting):
            raise _UFuncTypeError("Cannot cast ufunc 'matmul' input %d from %r to %r with casting rule '%s'" % (i, x.dtype, dt, casting))
    return asarray(a, dtype=dt), asarray(b, dtype=dt)  # (an operand of that dtype as it is, strides and all)


def matmul(*args, out=_NoValue, **kw):
    # (a ufunc's call, as NumPy's: the operands positional only, counted first, out= the third positional too)
    if len(args) not in (2, 3):
        raise TypeError("matmul() takes from 2 to 3 positional arguments but %d %s given"
                        % (len(args), "was" if len(args) == 1 else "were"))
    if out is _NoValue and not kw and len(args) == 2 and type(args[0]) is ndarray and type(args[1]) is ndarray:
        r = _np.matmul(args[0], args[1])
        if _fp_watch:
            _np._fp_products("matmul", args[0], args[1], r)
        return r if type(r) is not ndarray or r.ndim else _ufunc_result(matmul, args, r)
    subok, axes = kw.pop("subok", _omitted), kw.pop("axes", _omitted)
    given = dict((k, kw.pop(k)) for k in ("casting", "dtype") if k in kw)
    if kw:
        raise TypeError("matmul() got an unexpected keyword argument '%s'" % next(iter(kw)))
    if len(args) == 3:
        if out is not _NoValue:
            raise TypeError("cannot specify 'out' as both a positional and keyword argument")
        out = args[2]
        _high_out(out)
    elif out is _NoValue:
        out = None
    # (matmul is a ufunc in NumPy, so its operands and out= are asked first, NEP 13, as ufunc.__call__ asks them;
    # two plain arrays and no out= ask nothing)
    # (an out= tuple of other than one entry, which NumPy refuses before asking, asks nothing: the call's own checks
    # refuse it)
    x, y = args[0], args[1]
    if (out is not None or type(x) is not ndarray or type(y) is not ndarray) and \
            (not _np._no_override(x, y) or (out is not None and not _np._no_override(*(out if type(out) is tuple else (out,))))):
        if out is None:
            outs = ()
        elif len(args) == 3:
            outs = (out,)
        else:
            outs = _NOOVR if type(out) is tuple and len(out) != 1 else _outs(out)
        if outs is not _NOOVR:
            found = _overriders((args[0], args[1]) + tuple(outs))
            if found:
                options = {"out": tuple(outs)} if outs else {}
                if subok is not _omitted:
                    options["subok"] = subok
                if axes is not _omitted:
                    options["axes"] = axes
                options.update(given)
                return _dispatch(matmul, "__call__", (x, y), options, found)
    subok = True if subok is _omitted else _check_subok(subok)
    a, b = (x, y) if type(x) is ndarray and type(y) is ndarray else (asarray(x), asarray(y))
    if given:
        a, b = _matmul_loop(a, b, out, **given)
    if axes is not _omitted:
        return _matmul_axes(a, b, axes, out, args[:2], subok)
    if out is not Ellipsis and _ufunc_out(out) is not None:
        return _matmul_into(a, b, out)
    r = _np.matmul(a, b)
    if _fp_watch and "O" not in (a.dtype.kind, b.dtype.kind):
        _np._fp_products("matmul", a, b, r)
    return _ufunc_result(matmul, args[:2], r, subok, out is not Ellipsis)


def _matmul_axes(a, b, axes, out, args, subok):
    """matmul(axes=): each operand's core axes, and the result's, where axes says they are"""
    if type(axes) is not list:
        raise TypeError("axes should be a list.")
    core = [_builtins.min(a.ndim, 2), _builtins.min(b.ndim, 2)]
    core.append(_builtins.max(core[0] + core[1] - 2, 0))
    if len(axes) != 3:
        raise ValueError("axes should be a list with an entry for all 3 inputs and outputs; entries for outputs can only "
                         "be omitted if none of them has core axes.")
    axes = [x if type(x) is tuple else (_operator.index(x),) for x in axes]
    for i in range(3):
        if len(axes[i]) != core[i]:
            raise exceptions.AxisError("matmul: operand %d has %d core dimensions, but %d dimensions are specified by axes "
                                       "tuple." % (i, core[i], len(axes[i])))
    target = None if out is Ellipsis or _ufunc_out(out) is None else out[0] if isinstance(out, tuple) else out
    # (the result's axes count in out's dimensions where there is one)
    n = target.ndim if isinstance(target, ndarray) else _builtins.max(a.ndim - core[0], b.ndim - core[1]) + core[2]
    axes = [tuple(_normalize_axis_index(x, nd) for x in ax) for ax, nd in zip(axes, (a.ndim, b.ndim, n))]
    last = [tuple(range(-c, 0)) for c in core]
    a, b = moveaxis(a, axes[0], last[0]), moveaxis(b, axes[1], last[1])
    if target is not None:
        _matmul_into(a, b, moveaxis(target, axes[2], last[2]))
        return target
    r = asarray(_np.matmul(a, b))
    if _fp_watch:
        _np._fp_products("matmul", a, b, r)
    return _ufunc_result(matmul, args, moveaxis(r, last[2], axes[2]) if r.ndim else r, subok, out is not Ellipsis)


_MATMUL_SIG = "signature (n?,k),(k,m?)->(n?,m?)"


def _matmul_dims(shape, ndim=0):
    # (a shape as NumPy's iterator prints it in its messages: no spaces, no comma after a lone entry but in an iterator
    # of one dimension)
    return "(" + ",".join(str(d) for d in shape) + ("," if ndim == 1 and len(shape) == 1 else "") + ")"


def _matmul_shape(shape):
    # (a shape as a tuple prints, without spaces: (2,) for one entry)
    return str(tuple(shape)).replace(" ", "")


def _matmul_into(a, b, out):
    """matmul of the arrays a and b into out, as NumPy's gufunc writes an out= (a @= b is the runtime's imatmul):
    refused before anything is written, in NumPy's order and words (out read-only; the operands' dtypes with no loop;
    the loop's dtype not same_kind into out's; an operand of no dimensions; the core dimensions, the operands' then
    out's; the loop dimensions, all three broadcast together, then out's against them, which out can't be
    broadcast up to); else the product computed whole, then stored into out: an operand sharing out's memory (a @= a,
    a @= a.T) is read before out is written, as NumPy buffers it, and every view of out sees the result (#14708)"""
    if isinstance(out, tuple):
        if len(out) != 1:
            raise ValueError("The 'out' tuple must have exactly one entry per ufunc output")
        out = out[0]
    if not isinstance(out, ndarray):
        raise TypeError("return arrays must be of ArrayType")
    _out_writeable(out)
    ka, kb = a.dtype.kind, b.dtype.kind
    if ka in "USVMm" or kb in "USVMm":
        raise _UFuncTypeError("ufunc 'matmul' did not contain a loop with signature matching types (%r, %r) -> None"
                              % (a.dtype, b.dtype))
    # (matmul is a ufunc in NumPy: its out= takes the loop's dtype only under same_kind casting, checked before computing)
    # (an object operand: object's loop, whose result only an object out takes)
    if "O" in (ka, kb):
        if out.dtype.kind != "O":
            raise _UFuncTypeError("Cannot cast ufunc 'matmul' output from dtype('O') to %r with casting rule "
                                  "'same_kind'" % out.dtype)
    else:
        _out_cast("matmul", result_type(a.dtype, b.dtype), out, "same_kind")
    for i, x in enumerate((a, b)):
        if x.ndim == 0:
            raise ValueError("matmul: Input operand %d does not have enough dimensions (has 0, gufunc core with %s "
                             "requires 1)" % (i, _MATMUL_SIG))
    # (the optional core dimensions: n of a and out, m of b and out, absent for a 1-D operand; and where out has fewer
    # dimensions than its core takes, n then m as well)
    has_n, has_m = a.ndim >= 2, b.ndim >= 2
    if out.ndim < has_n + has_m:
        has_n = False
        has_m = has_m and out.ndim >= 1
    ca, cb, co = 1 + has_n, 1 + has_m, has_n + has_m
    k, k1 = a.shape[-1], b.shape[-2] if has_m else b.shape[-1]
    if k1 != k:
        raise ValueError("matmul: Input operand 1 has a mismatch in its core dimension 0, with gufunc %s (size %d is "
                         "different from %d)" % (_MATMUL_SIG, k1, k))
    core = ((a.shape[-2],) if has_n else ()) + ((b.shape[-1],) if has_m else ())
    got = out.shape[out.ndim - co:]
    for i in range(co):
        if got[i] != core[i]:
            raise ValueError("matmul: Output operand 0 has a mismatch in its core dimension %d, with gufunc %s (size "
                             "%d is different from %d)" % (i, _MATMUL_SIG, got[i], core[i]))
    # (the loop dimensions: the operands' and out's broadcast together, then out's, which must be all of them)
    ba, bb, bo = a.shape[:a.ndim - ca], b.shape[:b.ndim - cb], out.shape[:out.ndim - co]
    n = _builtins.max(len(ba), len(bb), len(bo))
    loop = []
    for j in range(n):
        big = {s[len(s) - n + j] for s in (ba, bb, bo) if len(s) - n + j >= 0} - {1}
        if len(big) > 1:
            remap = [_matmul_dims(list(s) + ["newaxis"] * co, n + co) if s else "()" for s in (ba, bb)]
            raise ValueError("operands could not be broadcast together with remapped shapes [original->remapped]: "
                             "%s->%s %s->%s %s->%s  and requested shape %s"
                             % (_matmul_shape(a.shape), remap[0], _matmul_shape(b.shape), remap[1],
                                _matmul_shape(out.shape), _matmul_dims(out.shape), _matmul_dims(core)))
        loop.append(big.pop() if big else 1)
    pad = n - len(bo)
    if _builtins.any(bo[j] == 1 and loop[pad + j] != 1 for j in range(len(bo))):
        raise ValueError("non-broadcastable output operand with shape %s [remapped to %s] doesn't match the broadcast "
                         "shape %s" % (_matmul_shape(out.shape),
                                       _matmul_dims(list(reversed(out.shape)) + ["newaxis"] * pad),
                                       _matmul_dims(loop + list(core))))
    if _builtins.any(d != 1 for d in loop[:pad]):
        raise ValueError("output operand requires a reduction along dimension -1, but the reduction is not enabled. "
                         "The dimension size of 1 does not match the expected output shape.")
    r = asarray(_np.matmul(a, b))
    if _fp_watch and r.dtype.kind in "fc":
        _, held = _np._fp_catch(lambda: _np._fp_products("matmul", a, b, r))
        _fp_store(out, r, "cast", held, (a, b), True)
        return out
    # (its floating-point errors reported before out is written)
    _imatmul_fp(a, b, r)
    return _out(r, out, "matmul")


def _imatmul_fp(a, b, r):
    # (matmul's floating-point errors under np.errstate (a @= b's and an out='s), reported before a or out is written,
    # so a FloatingPointError leaves it and its views as they were, as NumPy's buffered a @= a does: an overflow where
    # every operand is finite and the product is not, an invalid value where it is a NaN (inf - inf of two overflows).
    # With an operand not finite nothing is reported; underflow is not detected)
    if _fp_watch and r.dtype.kind in "fc":
        return _np._fp_products("matmul", a, b, r)
    if r.dtype.kind in "fc" and r.size and (_err["over"] != "ignore" or _err["invalid"] != "ignore"):
        fin = isfinite(r)
        if not fin.all() and isfinite(a).all() and isfinite(b).all():
            _fp_report("matmul", over=True, invalid=bool(isnan(r).any()))


def _imatmul(self, *args, **kw):
    # (a @= b, #14708: the runtime's one in-place matmul (its deferral, its one conversion of b, its refusals in
    # NumPy's order, a written in place); here the slot's argument errors, ufunc overrides and the errstate check of the
    # product, which it calls before a is written)
    if kw:
        raise TypeError("wrapper __imatmul__() takes no keyword arguments")
    if len(args) != 1:
        raise TypeError("expected 1 argument, got %d" % len(args))
    other = args[0]
    if not _np._no_override(self, other):
        found = _overriders((self, other))
        if found:
            # NumPy fixes the core axes of both inputs and the output for in-place matmul.
            axes = (-1,) if self.ndim == 1 else (-2, -1)
            return _dispatch(matmul, "__call__", (self, other),
                             {"axes": [axes, (-2, -1), axes], "out": (self,)}, found)
    return _np.imatmul(self, other, _imatmul_fp)


def vdot(a, b):
    # (NumPy's vdot is a dot of the flattened operands, a BLAS dot: not dot's scaling of a lone element)
    a, b = _dot_args(a, b)
    if "O" in (a.dtype.kind, b.dtype.kind):
        return asarray(_np.matmul(a.ravel().conj(), b.ravel()))[()]
    return asarray(_np.matmul(a if a.ndim == 1 else a.reshape(-1), b if b.ndim == 1 else b.reshape(-1), False, "vdot"))[()]


def inner(a, b, /):
    a, b = _dot_args(a, b)
    if a.ndim == 0 or b.ndim == 0:
        return dot(a, b)
    # (NumPy's inner is its dot of a with b's last axis made its second last: of 1-D and 2-D operands, dot's
    # product; its error names that transposed shape)
    if a.shape[-1] != b.shape[-1]:
        bt = b.shape[:-2] + (b.shape[-1],) + b.shape[-2:-1] if b.ndim > 1 else b.shape
        shape = lambda t: "(" + ",".join(str(n) for n in t) + ("," if len(t) == 1 else "") + ")"
        raise ValueError("shapes %s and %s not aligned: %d (dim %d) != %d (dim %d)"
                         % (shape(a.shape), shape(bt), a.shape[-1], a.ndim - 1, b.shape[-1], _builtins.max(b.ndim - 2, 0)))
    if a.ndim <= 2 and b.ndim <= 2:
        r = _dot2(a, b.T)
        if type(r) is not ndarray:
            if not isinstance(r, generic):
                return r
            r = asarray(r)
        return r if r.ndim else r[()]
    return _tensordot(a, b, [a.ndim - 1], [b.ndim - 1], False)


def outer(a, b, out=None):
    a, b = asarray(a).ravel(), asarray(b).ravel()
    # (NumPy's outer is multiply's, out= and its casting check included)
    return multiply(a[:, None], b[None, :], out=out)


def tensordot(a, b, axes=2):
    a, b = asarray(a), asarray(b)
    axes = _scalar_arg(axes)
    if isinstance(axes, int):
        axa = list(range(a.ndim - axes, a.ndim))
        axb = list(range(axes))
    else:
        axa, axb = axes
        axa = [axa] if isinstance(axa, int) else list(axa)
        axb = [axb] if isinstance(axb, int) else list(axb)
    # (each pair of summed axes of one length, as NumPy's, its error before any is normalized)
    if len(axa) != len(axb) or _builtins.any(a.shape[x] != b.shape[y] for x, y in zip(axa, axb)):
        raise ValueError("shape-mismatch for sum")
    return asarray(_tensordot(a, b, axa, axb, True))  # (an array always, as NumPy's reshape of the product)


def _tensordot(a, b, axa, axb, blas):
    # (blas: the 2-D product as NumPy's tensordot has it, its dot of the reshaped operands; else matmul's, the sums
    # of NumPy's dot of more than two dimensions)
    axa = [x % a.ndim for x in axa]
    axb = [x % b.ndim for x in axb]
    fa = [i for i in range(a.ndim) if i not in axa]
    fb = [i for i in range(b.ndim) if i not in axb]
    k = m = n = 1
    for x in axa:
        k *= a.shape[x]
    for x in fa:
        m *= a.shape[x]
    for x in fb:
        n *= b.shape[x]
    A = transpose(a, fa + axa).reshape(m, k)
    B = transpose(b, axb + fb).reshape(k, n)
    r = asarray(_dot2(A, B) if blas else A @ B).reshape(tuple(a.shape[i] for i in fa) + tuple(b.shape[i] for i in fb))
    return r if r.ndim else r[()]


def kron(a, b):
    a, b = asarray(a), asarray(b)
    if a.ndim == 1 and b.ndim == 1:
        return outer(a, b).ravel()
    if a.ndim == 0 or b.ndim == 0:
        return a * b
    # (the smaller shape with 1s in front; then axis k of a, axis k of b, axis k + 1 of a, ...)
    nd = _builtins.max(a.ndim, b.ndim)
    sa, sb = (1,) * (nd - a.ndim) + a.shape, (1,) * (nd - b.ndim) + b.shape
    r = a.reshape([n for m in sa for n in (m, 1)]) * b.reshape([n for m in sb for n in (1, m)])
    return r.reshape([m * n for m, n in zip(sa, sb)])


def trace(a, offset=0, axis1=0, axis2=1, dtype=None, out=None):
    # (a byte-swapped dtype= is its native type's, as NumPy's)
    if dtype is not None:
        dtype = _dtype_of(dtype)
        if not dtype.isnative:
            dtype = dtype.newbyteorder("=")
    return _sum0(diagonal(a, offset, axis1, axis2), -1, dtype, out)


# ------------------------------------------------------------------ comparisons and helpers

def isclose(a, b, rtol=1e-05, atol=1e-08, equal_nan=False):
    # (ported from NumPy 2.5.1's, numpy/_core/numeric.py, BSD 3-Clause; NOTICE.md: Python's numbers stay Python's, y made
    # inexact, so that unsigned integers and bools don't wrap or refuse, and an infinite y close to nothing but itself)
    x, y, atol, rtol = [v if isinstance(v, (_builtins.int, _builtins.float, _builtins.complex)) else asarray(v)
                        for v in (a, b, atol, rtol)]
    if getattr(y, "dtype", None) is not None:
        y = asarray(y, dtype=result_type(y, 1.))
    elif isinstance(y, _builtins.int):
        y = _builtins.float(y)
    if not (_builtins.bool(_all0(isfinite(atol))) and _builtins.bool(_all0(isfinite(rtol)))):
        mode, msg = _err["invalid"], "One of rtol or atol is not valid, atol: %s, rtol: %s" % (atol, rtol)
        if mode == "warn":
            import warnings
            warnings.warn(msg, RuntimeWarning, stacklevel=2)
        elif mode == "raise":
            raise FloatingPointError(msg)
        elif mode == "print":
            print(msg)
    if _fp_watch:
        with errstate(invalid="ignore"):
            r = _isclose(x, y, rtol, atol, equal_nan)
    else:
        r = _isclose(x, y, rtol, atol, equal_nan)
    return r[()] if isinstance(r, ndarray) and not r.ndim else bool_(r) if type(r) is _builtins.bool else r


def _isclose(x, y, rtol, atol, equal_nan):
    r = less_equal(_builtins.abs(x - y), atol + rtol * _builtins.abs(y)) & isfinite(y) | (x == y)
    return r | isnan(x) & isnan(y) if equal_nan else r


def allclose(a, b, rtol=1e-05, atol=1e-08, equal_nan=False):
    return _builtins.bool(_all0(isclose(a, b, rtol, atol, equal_nan)))


def array_equal(a1, a2, equal_nan=False):
    a1, a2 = asarray(a1), asarray(a2)
    if a1.shape != a2.shape:
        return False
    if not equal_nan:
        return _builtins.bool(_all0(a1 == a2))
    # (as NumPy's: an array is equal to itself, whatever it holds (an object
    # array too, isnan of which is an error); bools and ints hold no nan)
    if a1 is a2:
        return True
    if a1.dtype.kind in "biu" and a2.dtype.kind in "biu":
        return _builtins.bool(_all0(a1 == a2))
    return _builtins.bool(_all0((a1 == a2) | (isnan(a1) & isnan(a2))))


def array_equiv(a1, a2):
    try:
        return _builtins.bool(_all0(asarray(a1) == asarray(a2)))
    except ValueError:
        return False


def apply_along_axis(func1d, axis, arr, *args, **kwargs):
    arr = asarray(arr)
    axis = _normalize_axis_index(axis, arr.ndim)
    a = moveaxis(arr, axis, -1)
    outer_shape = a.shape[:-1]
    flat = a.reshape(-1, a.shape[-1])
    if not flat.shape[0]:
        raise ValueError("Cannot apply_along_axis when any iteration dimensions are 0")
    first = asarray(func1d(flat[0], *args, **kwargs))
    res = empty((flat.shape[0],) + first.shape, dtype=first.dtype)
    res[0] = first if first.ndim else first[()]
    for i in range(1, flat.shape[0]):
        res[i] = func1d(flat[i], *args, **kwargs)
    res = res.reshape(outer_shape + res.shape[1:])
    if first.ndim:
        res = moveaxis(res, tuple(range(len(outer_shape), res.ndim)), tuple(range(axis, axis + first.ndim)))
    return res




def _vectorize_otypes(otypes):
    # (NumPy's: a string of type codes, or a list of dtypes, each checked when
    # the vectorize is made; a string or bytes dtype keeps only its kind)
    if otypes is None:
        return None
    if isinstance(otypes, str):
        for char in otypes:
            if char not in typecodes["All"]:
                raise ValueError(f"Invalid otype specified: {char}")
        return [dtype(char) if char not in "SU" else char for char in otypes]
    if iterable(otypes):
        out = []
        for x in otypes:
            d = dtype(x)
            out.append(d.char if d.char in "SU" else d)
        return out
    raise ValueError("Invalid otype specification")


class vectorize:
    """A function of scalars as one of arrays, with NumPy's rules for the arguments and the output types."""

    def __init__(self, pyfunc=_NoValue, otypes=None, doc=None, excluded=None, cache=False, signature=None):
        if pyfunc is not _NoValue and not callable(pyfunc):
            raise TypeError("When used as a decorator, only accepts keyword arguments.")
        self.pyfunc, self.cache, self.signature, self._doc = pyfunc, cache, signature, doc
        self.__doc__ = getattr(pyfunc, "__doc__", None) if doc is None else doc
        if hasattr(pyfunc, "__name__"):
            self.__name__ = pyfunc.__name__
        ots = _vectorize_otypes(otypes)
        self.otypes = otypes if isinstance(otypes, str) else ots
        self.excluded = set(() if excluded is None else excluded)
        if signature is not None:
            from numpy._on_demand import _gufunc_signature
            self._dims = _gufunc_signature(signature)

    def _init_stage_2(self, pyfunc, *args, **kwargs):
        # (a decorator with options: its function)
        self.__name__ = pyfunc.__name__
        self.pyfunc = pyfunc
        self.__doc__ = getattr(pyfunc, "__doc__", None) if self._doc is None else self._doc

    def __call__(self, *args, **kwargs):
        f = self.pyfunc
        if f is _NoValue:
            self._init_stage_2(*args, **kwargs)
            return self
        if kwargs or self.excluded:
            # (the excluded arguments are given to the function as they are, at every call)
            names = [n for n in kwargs if n not in self.excluded]
            inds = [i for i in _builtins.range(len(args)) if i not in self.excluded]
            given, pyfunc = list(args), f

            def f(*vals):
                for i, v in zip(inds, vals):
                    given[i] = v
                kwargs.update(zip(names, vals[len(inds):]))
                return pyfunc(*given, **kwargs)
            args = [args[i] for i in inds] + [kwargs[n] for n in names]
        if self.signature is not None:
            from numpy._on_demand import _vectorize_signature
            return _vectorize_signature(f, self._dims, _vectorize_otypes(self.otypes), args)
        if not args:
            return f()
        from numpy._vectorize import elementwise
        return elementwise(f, args, _vectorize_otypes(self.otypes), self.cache)


def piecewise(x, condlist, funclist, *args, **kw):
    x = asarray(x)
    res = zeros(x.shape, x.dtype)  # (x's dtype, as NumPy's: values are cast to it)
    condlist = [asarray(c, bool_) for c in (condlist if isinstance(condlist, list) else [condlist])]
    if len(funclist) == len(condlist) + 1:
        rest = ones(x.shape, bool_)
        for c in condlist:
            rest = rest & ~c
        condlist.append(rest)
    for c, f in zip(condlist, funclist):
        res[c] = f(x[c], *args, **kw) if callable(f) else f
    return res


def select(condlist, choicelist, default=0):
    if len(condlist) != len(choicelist):
        raise ValueError("list of cases must be same length as list of conditions")
    if len(condlist) == 0:
        raise ValueError("select with an empty condition list is not possible")
    # Resolve one dtype before any selection. Python numbers remain weak
    # during promotion, but each value is cast directly to the final dtype.
    choices = [v if type(v) in (int, float, complex) else asarray(v) for v in [*choicelist, default]]
    try:
        dt = result_type(*choices)
    except TypeError as e:
        raise TypeError(f"Choicelist and default value do not have a common dtype: {e}") from None
    res = asarray(choices.pop()).astype(dt, copy=False)
    values = [asarray(v).astype(dt, casting="same_kind", copy=False) for v in choices]
    for c, v in reversed(list(zip(condlist, values))):
        c = asarray(c)
        if c.dtype.kind != "b":
            raise TypeError("invalid entry in condlist: should be boolean ndarray")
        res = where(c, v, res)
    return res


# The runtime uses these modes for casts and wide integer scalar operations.
# A cast's 'invalid' mode supports ignore, warn and raise (#2149).
_err = {"divide": "warn", "over": "warn", "under": "ignore", "invalid": "warn"}


# (ufuncs that report no floating-point error)
_FP_QUIET = _BOOL_OUT | _BITWISE


def _fp_once(x):
    # (an array-like operand's array, asked for once: the loop and the look at its errors share it)
    if isinstance(x, (ndarray, generic)) or not (isinstance(x, (list, tuple, range, bytearray, memoryview, _np.flatiter))
                                                 or hasattr(type(x), "__array__")):
        return x
    try:
        return asarray(x)
    except NotImplementedError:
        return x  # (integers no array here holds)


def _fp_bare(func, args, given, kw):
    """A ufunc call of operands alone while errors are watched: computed, then its errors reported"""
    if not _np._no_override(*args):
        r = _call_override(func, args, *given, kw)
        if r is not _NOOVR:
            return r
    xs = [_fp_once(x) for x in args]
    since = _np._fp_mark()
    r = func._apply(xs, True)
    if r is NotImplemented:
        r = func._apply(xs, where=True)
    _np._fp_check(func._op, func.__name__, xs, r, None, since)
    p = _np.plain_result(args, r)
    return p if p is not NotImplemented else _ufunc_result(func, args, r)


def _fp_ahead(args):
    # (whether NumPy casts a call's operands whole before it computes: none of more than one dimension or 8192 elements)
    return _builtins.all(getattr(x, "ndim", 0) <= 1 and getattr(x, "size", 0) <= 8192 for x in args)


def _fp_operands(name, args, pairs):
    # (the errors of casting a call's operands: reported here where NumPy casts them ahead, as it does a single number;
    # returned where it casts as it computes)
    late, ahead = [], _fp_ahead(args)
    for v, (x, t) in zip(args, pairs):
        if not getattr(x, "ndim", 0):
            if not isinstance(v, (float, complex, inexact, ndarray)) or getattr(v, "ndim", 0):
                continue  # (an integer, which float32 holds rounded)
            x = asarray(v)  # (as it was given: the pair's is cast already)
        real = x.dtype == complex128 and t == float32  # (its real parts are cast)
        if real or x.dtype.kind in "fc" and _narrows(x.dtype, t):
            over, under = _f32_cast_flags(x.real if real else x, t)
            under = under and not (len(args) == 2 and type(v) in (_builtins.int, float, complex))
            if x.ndim and not ahead:
                late += [(k, name) for k, hit in (("over", over), ("under", under)) if hit]
            else:
                _fp_report("cast", over=over, under=under)
    return late


def _fp_run(func, args, pairs, loop, order, mask, where, out, late):
    """The computing of a ufunc call while errors are watched: its result, and its errors, to report once the result is
    stored. An operand's cast is reported at once, as NumPy casts before it computes; into an empty out nothing is
    computed"""
    since = _np._fp_mark()

    def compute():
        if loop:
            from numpy._ufunc_loops import compute_loop
            r = compute_loop(func, pairs, where)
        else:
            r = func._apply_cast(pairs) if pairs is not None else func._apply(args, order=order, where=mask)
        xs = args
        if pairs is not None:
            try:
                xs = [x if x.dtype == t else _cast_quietly(x, t) for x, t in pairs]
            except NotImplementedError:
                pass  # (a 64-bit integer no array here holds: as it was given)
        _np._fp_check(func._op, func.__name__, xs, r, None if where is True else where, since)
        return r
    r, held = _np._fp_catch(compute)
    if out is not None and not out.size:
        return r, []
    if pairs is not None and not _fp_ahead(args):
        held = [(k, func.__name__) for k, _ in list(late or []) + list(held)]
    _np._fp_say([e for e in held if out is None or e[1] == "cast"])
    return r, [e for e in held if out is not None and e[1] != "cast"]


def _fp_store(out, r, name, held, args, same=False):
    # (NumPy stores the result, then reports; but where out and an operand are different views of the same memory (same:
    # also where they are one view) it computes into a copy, which an error leaves unread)
    if held and _builtins.any(_np._fp_overlaps(out, x, same) for x in args):
        _np._fp_say(held)
        held = []
    _, stored = _np._fp_catch(lambda: _store(out, r, name))
    _np._fp_say(list(held) + list(stored))


def _fp_initial(a, dtype, initial, out=None, loop=None):
    # (a reduction's initial, converted to its loop's dtype first, then stored in out, where an error raised leaves it)
    if not isinstance(initial, (int, float, complex, generic)):
        return
    dt = None if dtype is None else _dtype_of(dtype)
    dt = loop(dt) if out is not None else a.dtype if dt is None else dt
    if dt.kind not in "fc" or dt.kind == "f" and isinstance(initial, complex):
        return
    v, found = _np._fp_catch(lambda: asarray(_np.asarray(initial, dt)))
    if out is not None and _narrows(dt, out.dtype):
        _, more = _np._fp_catch(lambda: _np._fp_cast(v, _cast_quietly(v, out.dtype), "cast"))
        found = list(found) + list(more)
    try:
        _np._fp_say(found)
    except (FloatingPointError, NameError):
        if out is not None:
            with errstate(all="ignore"):
                out[...] = v
        raise


def _fp_first(func, a, axis, dt):
    # (a reduction without an identity copies its first elements, cast, then reads the others, cast for the loop: errors
    # of the first cast and of the reduction. A maximum's or minimum's loop forgets those of its operands' cast)
    first = [slice(None)] * a.ndim
    for i in _reduce_axes(a, axis):
        first[i] = slice(0, 1)
    first = tuple(first)
    _np._fp_cast(a[first], _cast_quietly(a[first], dt), "cast")
    if func._op not in ("maximum", "minimum", "fmax", "fmin"):
        rest = a.copy()
        rest[first] = 0
        _np._fp_cast(rest, _cast_quietly(rest, dt), "reduce")


def _fp_folded(name, r, *args):
    if _fp_watch:
        _np._fp_fold(name, r, args)
    return r


def _check_modes(modes):
    for v in modes:
        if v is not None and v not in ("ignore", "warn", "raise", "call", "print", "log"):
            raise ValueError("invalid error mode %r" % (v,))


def _set_err(new):
    _check_modes(new.values())
    global _fp_watch
    _err.update(new)
    _np._set_invalid_mode(new["invalid"], new["divide"], new["over"], new["under"])
    _fp_watch = _builtins.any(v not in ("ignore", "warn") for v in new.values())


def _err_after(all, divide, over, under, invalid):
    # (every mode given is checked, all= too when each key is also given, as NumPy's)
    _check_modes((all, divide, over, under, invalid))
    new = dict(_err) if all is None else dict.fromkeys(_err, all)
    for k, v in (("divide", divide), ("over", over), ("under", under), ("invalid", invalid)):
        if v is not None:
            new[k] = v
    return new


def seterr(all=None, divide=None, over=None, under=None, invalid=None):
    old = geterr()
    _set_err(_err_after(all, divide, over, under, invalid))
    return old


def geterr():
    return dict(_err)


class errstate:
    """np.errstate: the error modes set while in the with block (or a decorated call), restored after"""

    def __init__(self, *, call=_NoValue, all=None, divide=None, over=None, under=None, invalid=None):
        if call is not _NoValue:
            raise NotImplementedError("np.errstate(call=) is not supported yet")
        self._modes = (all, divide, over, under, invalid)
        self._old = None

    def __enter__(self):
        # (as NumPy's: an errstate is entered once, even after it was left)
        if self._old is not None:
            raise TypeError("Cannot enter `np.errstate` twice.")
        old = geterr()
        _set_err(_err_after(*self._modes))
        self._old = old

    def __exit__(self, *exc):
        _set_err(self._old)

    def __call__(self, func):
        def inner(*args, **kwargs):
            old = geterr()
            _set_err(_err_after(*self._modes))
            try:
                return func(*args, **kwargs)
            finally:
                _set_err(old)
        # (functools.wraps's copy: only the attributes func has, so any callable can be decorated)
        for k in ("__module__", "__name__", "__qualname__", "__doc__"):
            if hasattr(func, k):
                setattr(inner, k, getattr(func, k))
        inner.__wrapped__ = func
        return inner


# ------------------------------------------------------------------ printing

def _index(v):
    """operator.index, with CPython's TypeError"""
    from _operator import index
    return index(v)


def _c_int(v):
    """v as NumPy's C code takes an int argument: an index, which must fit a C int."""
    if isinstance(v, float):
        raise TypeError("integer argument expected, got float")
    v = _index(v)
    if not -2 ** 63 <= v < 2 ** 63:
        raise OverflowError("Python int too large to convert to C long")
    if not -2 ** 31 <= v < 2 ** 31:
        raise OverflowError("Python int too large to convert to C int")
    return v


_PRINT_DEFAULTS = {"edgeitems": 3, "threshold": 1000, "floatmode": "maxprec", "precision": 8, "suppress": False,
                   "linewidth": 75, "nanstr": "nan", "infstr": "inf", "sign": "-", "formatter": None,
                   "legacy": False, "override_repr": None}
_printopts = dict(_PRINT_DEFAULTS)
_FLOATMODES = ("fixed", "unique", "maxprec", "maxprec_equal")


def _formatter_functions(formatter):
    """formatter's functions for the kinds Sagebrush's arrays have: (bool,
    int, float, complex, str), by NumPy's precedence ('all', then the *_kind
    groups, then the type's own key); keys for other kinds do nothing, as in
    NumPy."""
    out = {"bool": None, "int": None, "float": None, "complexfloat": None, "numpystr": None}
    if not formatter:
        return out
    f = {k: v for k, v in formatter.items() if v is not None}
    if "all" in f:
        for k in out:
            out[k] = f["all"]
    for group, keys in (("int_kind", ["int"]), ("float_kind", ["float"]), ("complex_kind", ["complexfloat"]), ("str_kind", ["numpystr"])):
        if group in f:
            for k in keys:
                out[k] = f[group]
    for k in out:
        if k in f:
            out[k] = f[k]
    return out


def _push_printoptions():
    o = _printopts
    fs = _formatter_functions(o["formatter"])
    # Dragon4 takes the precision as a C int: one too large for that is an
    # error once floats are printed (the TS printer raises for 2**31 or 2**63)
    p = o["precision"]
    if p >= 2 ** 31:
        p = 2 ** 63 if p >= 2 ** 63 else 2 ** 31
    _np.set_printoptions(p, o["threshold"], o["edgeitems"], o["linewidth"], o["suppress"], o["sign"],
                         o["floatmode"], o["nanstr"], o["infstr"], fs["bool"], fs["int"], fs["float"],
                         fs["complexfloat"], fs["numpystr"], o["override_repr"])


def _checked_printoptions(precision=None, threshold=None, edgeitems=None, linewidth=None, suppress=None,
                          nanstr=None, infstr=None, formatter=None, sign=None, floatmode=None, legacy=None,
                          override_repr=None):
    """The options after these changes (None: unchanged), validated as NumPy does."""
    new = dict(_printopts)
    if legacy is not None and legacy is not False:
        raise NotImplementedError("legacy=%r (NumPy's older printing) is not implemented in Sagebrush" % (legacy,))
    if precision is not None:
        try:
            precision = _index(precision)
        except TypeError:
            raise TypeError("precision must be an integer") from None
        if precision < 0:
            raise ValueError("precision must be >= 0")
        new["precision"] = precision
    if threshold is not None:
        if not isinstance(threshold, (int, float)) or isinstance(threshold, bool):
            raise TypeError("threshold must be numeric")
        if isinstance(threshold, int) and not -2 ** 63 <= threshold < 2 ** 64:
            # NumPy's np.isnan(threshold) on an int that only fits an object array
            raise TypeError("ufunc 'isnan' not supported for the input types, and the inputs could not be safely coerced "
                            "to any supported types according to the casting rule ''safe''")
        if threshold != threshold:
            raise ValueError("threshold must be non-NAN, try sys.maxsize for untruncated representation")
        new["threshold"] = threshold
    for name, v in (("edgeitems", edgeitems), ("linewidth", linewidth)):
        if v is not None:
            new[name] = _index(v)
    if suppress is not None:
        new["suppress"] = _builtins.bool(suppress)
    for name, v in (("nanstr", nanstr), ("infstr", infstr)):
        if v is not None:
            if not isinstance(v, str):
                raise TypeError("%s must be a string" % name)
            new[name] = v
    if sign is not None:
        if sign not in ("-", "+", " "):
            raise ValueError("sign option must be one of ' ', '+', or '-'")
        new["sign"] = sign
    if floatmode is not None:
        if floatmode not in _FLOATMODES:
            raise ValueError('floatmode option must be one of "fixed", "unique", "maxprec", "maxprec_equal"')
        new["floatmode"] = floatmode
    if formatter is not None:
        if not isinstance(formatter, dict):
            raise TypeError("formatter must be a dict")
        for k, v in formatter.items():
            if v is not None and not callable(v):
                raise TypeError("formatter[%r] must be callable" % (k,))
    # (formatter and override_repr: None resets them, as in NumPy)
    new["formatter"] = formatter
    if override_repr is not None and not callable(override_repr):
        raise TypeError("override_repr must be callable")
    new["override_repr"] = override_repr
    return new


def set_printoptions(precision=None, threshold=None, edgeitems=None, linewidth=None, suppress=None,
                     nanstr=None, infstr=None, formatter=None, sign=None, floatmode=None, *, legacy=None,
                     override_repr=None):
    """How arrays print (NumPy's options; legacy is not implemented)."""
    global _printopts
    _printopts = _checked_printoptions(precision, threshold, edgeitems, linewidth, suppress, nanstr, infstr,
                                       formatter, sign, floatmode, legacy, override_repr)
    _push_printoptions()


def get_printoptions():
    return dict(_printopts)


class printoptions:
    """with np.printoptions(...) as opts: the options inside the block only."""

    def __init__(self, *args, **kw):
        self.args, self.kw = args, kw

    def __enter__(self):
        global _printopts
        self.saved = dict(_printopts)
        set_printoptions(*self.args, **self.kw)
        return get_printoptions()

    def __exit__(self, *exc):
        global _printopts
        _printopts = self.saved
        _push_printoptions()
        return False


def array2string(a, max_line_width=None, precision=None, suppress_small=None, separator=" ", prefix="",
                 formatter=None, threshold=None, edgeitems=None, sign=None, floatmode=None, suffix="", *,
                 legacy=None):
    """The text of an array's elements, NumPy's way, with these options for it only."""
    with printoptions(precision=precision, threshold=threshold, edgeitems=edgeitems, linewidth=max_line_width,
                      suppress=suppress_small, formatter=formatter if formatter is not None else _printopts["formatter"],
                      sign=sign, floatmode=floatmode, legacy=legacy,
                      override_repr=_printopts["override_repr"]):
        return _np.array_text(asarray(a), separator, prefix, suffix)


def array_repr(arr, max_line_width=None, precision=None, suppress_small=None):
    with printoptions(precision=precision, linewidth=max_line_width, suppress=suppress_small,
                      formatter=_printopts["formatter"], override_repr=_printopts["override_repr"]):
        return _np.array_repr(asarray(arr))


def array_str(a, max_line_width=None, precision=None, suppress_small=None):
    with printoptions(precision=precision, linewidth=max_line_width, suppress=suppress_small,
                      formatter=_printopts["formatter"], override_repr=_printopts["override_repr"]):
        return _np.array_str(asarray(a))


_TRIMS = ("k", ".", "0", "-")


def _none_or_positive_arg(x, name):
    if x is None:
        return -1
    if x < 0:
        raise ValueError("%s must be >= 0" % name)
    return x


def _dragon4_value(x):
    """x as NumPy's Dragon4 entry points take it: a float32 scalar keeps its
    own shortest digits; anything else becomes a float (a complex scalar its
    real part, which NumPy does with a ComplexWarning Sagebrush does not have)."""
    if isinstance(x, generic):
        if isinstance(x, complexfloating):
            return float(float32(x.real)) if isinstance(x, complex64) else float(x.real), False
        return float(x), isinstance(x, float32)
    if isinstance(x, ndarray):
        if x.ndim:
            raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
        return float(x[()]), False
    if isinstance(x, (str, bytes, complex)) or not (hasattr(type(x), "__float__") or hasattr(type(x), "__index__")):
        raise TypeError("must be real number, not %s" % type(x).__name__)
    return float(x), False


def _dragon4_args(x, args):
    """The conversions NumPy's C entry points make, in their argument order:
    each flag and size a C int (sizes are -1 for None), trim one of _TRIMS;
    then precision is needed in non-unique mode.  Returns the float, whether
    it is a float32, and the arguments (sizes None for -1, flags as bools)."""
    out = {}
    for name, v in args:
        if name == "trim":
            if v not in _TRIMS:
                raise TypeError("if supplied, trim must be 'k', '.', '0' or '-' found `%100s`" % (v,))
            out[name] = v
        elif name in ("unique", "fractional", "sign"):
            out[name] = _builtins.bool(_c_int(v))
        else:
            v = _c_int(v)
            out[name] = None if v == -1 else v
    if not out["unique"] and out["precision"] is None:
        raise TypeError("in non-unique mode `precision` must be supplied")
    v, f32 = _dragon4_value(x)
    return v, f32, out


def format_float_positional(x, precision=None, unique=True, fractional=True, trim="k", sign=False,
                            pad_left=None, pad_right=None, min_digits=None):
    """A float in positional notation: NumPy's Dragon4 (shortest unique
    digits, or exactly rounded ones, half to even)."""
    precision = _none_or_positive_arg(precision, "precision")
    pad_left = _none_or_positive_arg(pad_left, "pad_left")
    pad_right = _none_or_positive_arg(pad_right, "pad_right")
    min_digits = _none_or_positive_arg(min_digits, "min_digits")
    if not fractional and precision == 0:
        raise ValueError("precision must be greater than 0 if fractional=False")
    if min_digits > 0 and precision > 0 and min_digits > precision:
        raise ValueError("min_digits must be less than or equal to precision")
    v, f32, o = _dragon4_args(x, [("precision", precision), ("unique", unique), ("fractional", fractional), ("trim", trim),
                                  ("sign", sign), ("pad_left", pad_left), ("pad_right", pad_right), ("min_digits", min_digits)])
    return _np.format_float_positional(v, o["precision"], o["unique"], o["fractional"], trim, o["sign"], o["pad_left"],
                                       o["pad_right"], o["min_digits"], f32)


def format_float_scientific(x, precision=None, unique=True, trim="k", sign=False, pad_left=None,
                            exp_digits=None, min_digits=None):
    """A float in scientific notation: NumPy's Dragon4."""
    precision = _none_or_positive_arg(precision, "precision")
    pad_left = _none_or_positive_arg(pad_left, "pad_left")
    exp_digits = _none_or_positive_arg(exp_digits, "exp_digits")
    min_digits = _none_or_positive_arg(min_digits, "min_digits")
    if min_digits > 0 and precision > 0 and min_digits > precision:
        raise ValueError("min_digits must be less than or equal to precision")
    v, f32, o = _dragon4_args(x, [("precision", precision), ("unique", unique), ("trim", trim), ("sign", sign),
                                  ("pad_left", pad_left), ("exp_digits", exp_digits), ("min_digits", min_digits)])
    return _np.format_float_scientific(v, o["precision"], o["unique"], trim, o["sign"], o["pad_left"], o["exp_digits"],
                                       o["min_digits"], f32)


def isscalar(element):
    """Whether element is a scalar: a NumPy scalar, or a Python number, str,
    bytes or memoryview (not a 0-d array)."""
    import numbers
    if element is None or isinstance(element, ndarray):
        return False
    return (isinstance(element, generic) or isinstance(element, (int, float, complex, bool, str, bytes, memoryview))
            or isinstance(element, numbers.Number))


_NEXTAFTER_UNSUPPORTED = ("ufunc 'nextafter' not supported for the input types, and the inputs could not be safely "
                          "coerced to any supported types according to the casting rule ''safe''")


def _fp_report(name, over=False, under=False, invalid=False, divide=False):
    """A ufunc call's floating-point errors as NumPy reports them after its loop: each kind once, in NumPy's order
    (divide by zero, overflow, underflow, invalid), under the error state (np.errstate): a RuntimeWarning, a
    FloatingPointError at the first kind set to raise, a message printed, or nothing. Called from a helper of the
    public function: the warning is attributed to that function's caller (stacklevel 4), so a caller's warnings filter by
    module sees it, as NumPy's C ufunc warns from its caller's frame (Codex review of daedaa16)"""
    for kind, hit, what in (("divide", divide, "divide by zero"), ("over", over, "overflow"),
                            ("under", under, "underflow"), ("invalid", invalid, "invalid value")):
        if not hit:
            continue
        if _fp_watch and _np._fp_note(kind, name):
            continue  # (kept until the operation that found it is done)
        mode, msg = _err[kind], what + " encountered in " + name
        if mode == "warn":
            import warnings
            warnings.warn(msg, RuntimeWarning, stacklevel=4)
        elif mode == "raise":
            raise FloatingPointError(msg)
        elif mode == "print":
            import sys
            print("Warning: " + msg, file=sys.__stderr__)
        elif mode == "call":
            raise NameError("python callback specified for %s (in  %s) but no function found." % (what, name))
        elif mode == "log":
            raise NameError("log specified for %s (in %s) but no object with write method found." % (what, name))


def _float_operand(x, unsupported, alone):
    """A float-only ufunc's operand (nextafter's, spacing's) as NumPy takes it: (value, weak, dtype), dtype None for a
    weak one. An exact Python int, float or complex is weak (NEP 50), but a lone Python int (spacing's) takes the first
    of int64 and uint64 that holds it, else is an object (refused). A subclass of int or float is not weak: an int
    subclass is an int64 or a uint64 by its value (never its __float__; refused past uint64), never materialized as an
    integer array (Sagebrush's int64 holds 2**53 at most); a float subclass is a float64 of its __float__, as NumPy
    converts it (Codex review of daedaa16). Anything else is converted once (an array-like's __array__ called once,
    B1410), a NumPy scalar's subclass in its scalar type's precision (a float32 subclass is a float32); a number of
    another kind (Fraction, Decimal), alone or in a list, is an object to NumPy, which has no loop for it, unless it
    has __array__"""
    t = type(x)
    if t is int:
        if alone and not -2**63 <= x < 2**64:
            raise TypeError(unsupported)
        return x, True, None
    if t is float or t is complex:
        return x, True, None
    if isinstance(x, generic):
        for c in t.__mro__:
            if c.__module__ == __name__ and c.__name__ in _SCALAR_NAMES:
                a = asarray(x, c)
                return a, False, a.dtype
    elif not isinstance(x, ndarray) and not hasattr(t, "__array__"):
        if isinstance(x, int) and t is not _builtins.bool:
            v = _builtins.int.__int__(x)
            if not -2**63 <= v < 2**64:
                raise TypeError(unsupported)
            return float(v), False, dtype(int64 if v < 2**63 else uint64)
        if isinstance(x, float):
            return float(x), False, dtype(float64)
        if isinstance(x, complex):
            raise TypeError(unsupported)
        if _float_object(x):
            raise TypeError(unsupported)
    a = asarray(x)
    return a, False, a.dtype


def _float_object(x):
    # (whether x, or a list or tuple nested in it, holds a number NumPy makes an object of: not a bool, int, float,
    # complex or NumPy scalar, nor anything with __array__ (Fraction, Decimal); Sagebrush's asarray takes those as
    # floats (Codex review of daedaa16)). A list or tuple with __array__ is an array-like, not looked into, and each
    # list or tuple is looked into once, so a cyclic one ends here and asarray refuses it as NumPy does (more than 64
    # dimensions) (Codex review of 3736ae21)
    import numbers
    stack, seen = [x], set()
    while stack:
        v = stack.pop()
        if isinstance(v, (list, tuple)):
            if id(v) not in seen and not hasattr(type(v), "__array__"):
                seen.add(id(v))
                stack.extend(v)
        elif (isinstance(v, numbers.Number) and not isinstance(v, (int, float, complex, generic))
              and not hasattr(type(v), "__array__")):
            return True
    return False


_SCALAR_NAMES = frozenset(_INT_NAMES + ("float32", "float64", "complex64", "complex128", "bool"))


def _float_loop(ops, unsupported, name):
    """NumPy 2's loop for a float-only ufunc (nextafter, spacing): the first of float16, float32 and float64 that
    every operand casts to safely, a weak Python int counting as the other operand's type (int64 for a bool, or alone),
    a weak float as the other's if that is a float, else float64; a complex, string or object operand refused"""
    strong = [k for v, w, k in ops if not w]
    weak = [v for v, w, k in ops if w]
    if _builtins.any(isinstance(v, complex) for v in weak) or _builtins.any(k.kind not in "biuf" for k in strong):
        raise TypeError(unsupported)
    kinds = list(strong)
    for v in weak:
        s = strong[0] if strong else None
        if isinstance(v, int):
            kinds.append(dtype(int64) if s is None or s.kind == "b" else s)
        else:
            kinds.append(s if s is not None and s.kind == "f" else dtype(float64))
    if _builtins.all(k.kind == "b" or (k.kind in "iu" and k.itemsize == 1) for k in kinds):
        raise NotImplementedError("%s: NumPy computes this in float16 (for bool, int8 and uint8 inputs), "
                                  "which Sagebrush does not have" % name)
    if _builtins.all(k == float32 or k.kind == "b" or (k.kind in "iu" and k.itemsize <= 2) for k in kinds):
        return dtype(float32)
    return dtype(float64)


def _float_weak(v, dt):
    """A weak Python operand converted to the loop's type, as NumPy converts it before its loop: (array, overflowed).
    An int goes straight to the loop's type (70000 with an int16), its float() raising OverflowError past float64 as
    NumPy's does; into float32, a finite value that rounds past float32's largest is an infinity and overflows (NumPy's
    'overflow encountered in cast', Codex review of daedaa16; the halfway value _F32_INF itself included, Codex review
    of 3736ae21); a value that rounds to zero does not underflow, as in NumPy. Strings are refused (_np.numeric), never
    parsed by astype"""
    if isinstance(v, int):
        v = float(v)
    over = False
    if dt == float32 and isinstance(v, float) and v - v == 0 and _builtins.abs(v) >= _F32_INF:
        v, over = _math.copysign(_math.inf, v), True
    return _cast_quietly(_np.numeric(v), dt), over


# (the least float64 that rounds to float32's infinity: halfway between float32's largest and 2**128, a tie rounded
# to even, so up; compared exactly, not found by struct.pack's OverflowError, which Sagebrush's struct does not raise
# at the tie itself (Codex review of 3736ae21))
_F32_INF = float.fromhex("0x1.ffffffp+127")


def _float_args(name, nin, args, out):
    """A ufunc's out= given positionally or by keyword, as NumPy's argument parsing takes it: one positional output at
    most, an array or None, never a tuple (Codex review of daedaa16); not both ways"""
    if len(args) > 1:
        raise TypeError("%s() takes from %d to %d positional arguments but %d were given"
                        % (name, nin, nin + 1, nin + len(args)))
    if args:
        if out is not _NoValue:
            raise TypeError("cannot specify 'out' as both a positional and keyword argument")
        if args[0] is not None and not isinstance(args[0], ndarray):
            raise TypeError("return arrays must be of ArrayType")
        return args[0]
    return None if out is _NoValue else out


def _ufunc_out(out):
    """A ufunc's out= as NumPy parses it, before anything is computed: None, an array, or a tuple of one of those"""
    if isinstance(out, tuple):
        if len(out) != 1:
            raise ValueError("The 'out' tuple must have exactly one entry per ufunc output")
        out = out[0]
    if out is not None and not isinstance(out, ndarray):
        raise TypeError("return arrays must be of ArrayType")
    return out


def _float_out_shape(shapes, out, mask=None):
    # (NumPy's iterator: the operands broadcast together, and with out if given, out itself not stretched)
    shapes = shapes + ([] if out is None else [out.shape]) + ([] if mask is None else [mask.shape])
    try:
        b = broadcast_shapes(*shapes)
    except ValueError:
        raise ValueError("operands could not be broadcast together with shapes %s "
                         % " ".join(_shape_text(s) for s in shapes)) from None
    if out is not None and b != out.shape:
        raise ValueError("non-broadcastable output operand with shape %s doesn't match the broadcast shape %s"
                         % (_shape_text(out.shape), _shape_text(b)))
    return b


def _fbits_layout(dt):
    # (array code, sign bit, exponent mask, quiet bit, mantissa bits)
    return ("I", 1 << 31, 0xFF << 23, 1 << 22, 23) if dt.itemsize == 4 else ("Q", 1 << 63, 0x7FF << 52, 1 << 51, 52)


def _fbits(a, code):
    """An array's elements' bit patterns, C order, as Python ints (uint64 arrays can't hold them all). Read through a
    memoryview, not struct: struct caches a compiled format per element count, kept after the call, so every new
    length retained memory (Codex review of daedaa16)"""
    return memoryview(a.tobytes()).cast(code).tolist()


def _from_fbits(bits, dt, shape, code):
    if not bits:
        return empty(shape, dt)  # (NumPy's empty result: strides all 0)
    import array
    return frombuffer(array.array(code, bits).tobytes(), dt).reshape(shape).copy()


def _snan32(a):
    # (whether a float32 array holds a signalling NaN: widened to float64, NumPy's cast quiets it and reports invalid)
    return _builtins.any((b & 0x7FFFFFFF) > 0x7F800000 and not b & 0x400000 for b in _fbits(a, "I"))


def _narrow_flags(res):
    """The floating-point errors of storing a float64 result into a float32 (or complex64) out, as the C cast meets
    them, which NumPy reports with the loop's (Codex review of daedaa16): overflow where a finite value rounds past
    float32's largest (from _F32_INF on, Codex review of 3736ae21); underflow where a value is inexact in float32 and tiny after rounding (rounded to 24 bits with
    an unbounded exponent, below 2**-126), as x86's conversion detects it"""
    import struct
    over = under = False
    tiny = 2.0 ** -126
    for v in res.ravel().tolist():
        if v == 0 or v - v != 0:
            continue
        if _builtins.abs(v) >= _F32_INF:
            over = True
        elif _builtins.abs(v) < tiny and struct.unpack("<f", struct.pack("<f", v))[0] != v:
            mm, e = _math.frexp(_builtins.abs(v))
            under = under or _math.ldexp(_builtins.round(_math.ldexp(mm, 24)), e - 24) < tiny
    return over, under


def _float_ufunc(name, xs, args, out, kw, step):
    """A float-only ufunc (nextafter, spacing) computed on its operands' bits, so a NaN keeps its sign and payload,
    in NumPy's order (Codex review of daedaa16): out= parsed (positional or keyword) and refused where read-only; the
    operands converted once and promoted as NumPy's; the weak operands converted to the loop's type (an overflow
    reported as 'in cast'); out='s same-kind cast and shape checked (out untouched where refused); the operands
    broadcast to the result's shape, out's if given (an empty out computes nothing, so its loop reports nothing); a
    float32 operand's signalling NaN widened to float64 reported as NumPy's cast reports it (below); the result
    stored, then the floating-point errors of the loop and of narrowing into out reported under np.errstate"""
    outs = _NOOVR if args and out is not _NoValue else _outs(args if args else None if out is _NoValue else out)
    if outs is not _NOOVR and not (_np._no_override(*xs) and _np._no_override(*outs)):
        # (its operands' and output's override first, NEP 13, as ufunc.__call__ asks them)
        found = _overriders(xs + tuple(outs))
        if found:
            return _dispatch(globals()[name], "__call__", xs, dict({"out": tuple(outs)} if outs else {}, **kw), found)
    subok = _check_subok(kw.pop("subok", True))
    for k in kw:
        if k != "sig" and (k not in _UFUNC_KW or k[:2] == "ax" or k == "keepdims"):
            raise TypeError("%s() got an unexpected keyword argument %r" % (name, k))
    if kw:
        raise NotImplementedError("%s: %s are not implemented in Sagebrush" % (name, ", ".join(sorted(kw))))
    out = _ufunc_out(_float_args(name, len(xs), args, out))
    _out_writeable(out)
    unsupported = ("ufunc '%s' not supported for the input types, and the inputs could not be safely coerced to any "
                   "supported types according to the casting rule ''safe''" % name)
    ops = [_float_operand(x, unsupported, len(xs) == 1) for x in xs]
    dt = _float_loop(ops, unsupported, name)
    arrs, over = [], False
    for v, w, k in ops:
        if w:
            a, o = _float_weak(v, dt)
            over = over or o
            arrs.append(a)
        else:
            arrs.append(v if isinstance(v, ndarray) else _np.numeric(v))
    _fp_report("cast", over=over)
    if out is not None and out.dtype.kind not in "OUS":
        # (a float result into an object or string out is a same-kind cast to NumPy, written as its str(); into a
        # datetime, timedelta or void out it is refused, as a bool or integer out is)
        if out.dtype.kind not in "buifc":
            raise _UFuncTypeError("Cannot cast ufunc '%s' output from %r to %r with casting rule 'same_kind'"
                                  % (name, dt, out.dtype))
        _out_cast(name, dt, out, "same_kind")
    shape = _float_out_shape([a.shape for a in arrs], out)
    # (a float32 operand's signalling NaN, widened to a float64 loop: NumPy casts an operand of at most one dimension
    # and 8192 elements ahead, whole, reporting its invalid as 'in cast' before the loop, even where nothing is
    # iterated; any other operand is cast as it is iterated, its invalid reported with the loop's, after the store,
    # where anything is iterated (every element is, then) (Codex review of daedaa16; NumPy 2.5.1's behaviour, probed)
    ahead = late = False
    if dt == float64:
        for a, (v, w, k) in zip(arrs, ops):
            if not w and k == float32:
                if a.ndim <= 1 and a.size <= 8192:
                    ahead = ahead or _snan32(a)
                else:
                    late = late or (_math.prod(shape) > 0 and _snan32(a))
    if ahead:
        _fp_report("cast", invalid=True)
    arrs = [broadcast_to(a, shape).astype(dt) for a in arrs]
    code, S, E, Q, m = _fbits_layout(dt)
    bits, flags = step(*[_fbits(a, code) for a in arrs], S=S, E=E, Q=Q, m=m)
    flags = (flags[0], flags[1], flags[2] or late)
    res = _from_fbits(bits, dt, shape, code)
    if out is not None:
        with errstate(all="ignore"):
            _store(out, res, name)
        if dt == float64 and out.dtype in (float32, complex64):
            o, u = _narrow_flags(res)
            flags = (flags[0] or o, flags[1] or u, flags[2])
        res = out
    elif res.ndim == 0:
        res = res[()]
    _fp_report(name, *flags)
    return res if out is not None else _ufunc_result(_g[name], xs, res, subok)


def _nextafter_bits(xs, ys, S, E, Q, m):
    # (NumPy's npy_nextafter on bit patterns: a NaN target, else a NaN x, quieted (a signalling one is invalid); equal
    # values give y (its zero's sign); a zero steps to the smallest subnormal of y's sign; else one step towards y.
    # A finite x stepped to an infinity overflows; a step to a subnormal or zero underflows)
    M = S - 1
    over = under = invalid = False
    r = []
    for x, y in zip(xs, ys):
        ax, ay = x & M, y & M
        if ax > E or ay > E:
            if (ax > E and not x & Q) or (ay > E and not y & Q):
                invalid = True
            r.append((y if ay > E else x) | Q)
            continue
        if x == y or (ax == 0 and ay == 0):
            r.append(y)
            continue
        if ax == 0:
            v = (y & S) | 1
        else:
            neg = x & S
            # (x's magnitude grows where y is beyond it, away from zero)
            grows = ((-ay if y & S else ay) > (-ax if neg else ax)) != (neg != 0)
            v = x + 1 if grows else x - 1
        e = v & E
        if e == E:
            over = True
        elif e == 0:
            under = True
        r.append(v)
    return r, (over, under, invalid)


def _spacing_bits(xs, S, E, Q, m):
    # (NumPy's npy_spacing on bit patterns: the next value away from zero, less x, exactly; an infinity gives NaN, a
    # NaN itself quieted (a signalling one is invalid), a zero of either sign the smallest positive subnormal, the
    # largest finite magnitude an infinity of its sign, with overflow; a nonzero x whose next value is subnormal
    # underflows, as NumPy's step reports it (a zero does not))
    M = S - 1
    over = under = invalid = False
    r = []
    for x in xs:
        ax = x & M
        if ax > E:
            invalid = invalid or not x & Q
            r.append(x | Q)
        elif ax == E:
            r.append(E | Q)
        elif ax == 0:
            r.append(1)
        elif (ax + 1) & E == E:
            over = True
            r.append((x & S) | E)
        else:
            e = ax >> m
            under = under or not (ax + 1) & E
            r.append((x & S) | (1 if e <= 1 else ((e - m) << m if e > m else 1 << (e - 1))))
    return r, (over, under, invalid)


def nextafter(x1, x2, *args, out=_NoValue, **kw):
    """The next floating-point value after x1 towards x2, elementwise, in NumPy 2's dtype (float32 for float32 with a
    Python float, for instance), bit for bit (a NaN's sign and payload kept), with NumPy's floating-point errors"""
    return _float_ufunc("nextafter", (x1, x2), args, out, kw, _nextafter_bits)


def spacing(x, *args, out=_NoValue, **kw):
    """The distance from x to the nearest adjacent number away from zero (its sign x's), elementwise, as NumPy's"""
    return _float_ufunc("spacing", (x,), args, out, kw, _spacing_bits)


# ------------------------------------------------------------------ ndarray methods with keyword arguments

_C_NAMES = {"bool": "bool", "int8": "byte", "uint8": "ubyte", "int16": "short", "uint16": "ushort", "int32": "int",
            "uint32": "uint", "int64": "long", "uint64": "ulong", "float16": "half", "float32": "float",
            "float64": "double", "complex64": "cfloat", "complex128": "cdouble"}


def _same_value(a, dt):
    # (NumPy's casting='same_value': numbers and bools only, and every value kept, or its ValueError for the first
    # that isn't; NaN is kept as NaN, a bool takes any number)
    src = a.dtype
    if src.kind not in "biufc" or dt.kind not in "biufc":
        raise TypeError("Cannot cast %s from %r to %r according to the rule 'same_value'" % ("array data" if a.ndim else "scalar", src, dt))
    if src == dt or "b" in (src.kind, dt.kind):
        return
    if not a.size or _np.holds_values(a, dt):
        if src.kind == "c" and dt.kind != "c":
            import warnings
            warnings.warn("Casting complex values to real discards the imaginary part", exceptions.ComplexWarning, stacklevel=3)
        return
    # (an element is lost: which one, for NumPy's message)
    parts = [a.real, a.imag] if src.kind == "c" else [a]
    lost = []
    for x in parts:
        if dt.kind in "iu":
            info = iinfo(dt)
            bad = ~((x >= info.min) & (x <= info.max))
            if x.dtype.kind == "f":
                # (2.0**63 is not below int64's maximum, though it compares equal to it as a float)
                bad |= (x != floor(x)) | (x >= float(info.max + 1))
        else:
            with errstate(all="ignore"):
                y = x.astype(float32 if dt in (float32, complex64) else float64)
            bad = (y != x) & (x == x)
        lost.append(bad)
    imag = None
    if len(parts) == 2 and dt.kind != "c":
        import warnings
        warnings.warn("Casting complex values to real discards the imaginary part", exceptions.ComplexWarning, stacklevel=3)
        imag = parts[1] != 0
        lost[1] = imag
    bad = lost[0] if len(lost) == 1 else lost[0] | lost[1]
    if _any0(bad):
        first = int(argmax(bad.ravel()))
        only_imag = imag is not None and not lost[0].ravel()[first]
        raise ValueError("could not cast 'same_value' %s to %s%s" % (_C_NAMES.get(src.name, src.name), _C_NAMES.get(dt.name, dt.name),
                                                                    ": imag is not 0" if only_imag else ""))


def _astype_check(self, dtype, casting):
    dtype = _np_dtype(dtype)
    if not can_cast(self.dtype, dtype, casting=casting):
        raise TypeError(f"Cannot cast {'array data' if self.ndim else 'scalar'} from {self.dtype!r} to {dtype!r} according to the rule {casting!r}")
    return dtype


def _m_astype(self, dtype, order="K", casting="unsafe", subok=True, copy=True):
    # (dtype is converted once, and before order and casting are looked at: it may be an object with a dtype attribute)
    t = type(dtype)
    if t is type or t is str:
        d = _QUICK_DTYPES.get(dtype)
        dtype = d if d is not None else _np_dtype(dtype if t is str else _array_dtype(dtype))
    elif not isinstance(dtype, _dtype_of):
        dtype = _np_dtype(_array_dtype(dtype) if isinstance(dtype, type) else dtype)
    if order is not _ORDER_K:
        order = _array_order(order)
    if casting is _UNSAFE or casting == "unsafe":
        pass
    elif type(casting) is str and (casting == "safe" or casting == "same_kind"):
        # (NotImplemented unless dtype is the array's own, which every rule allows)
        r = _np.astype(self, dtype, order, copy, True)
        if r is not NotImplemented:
            return r
        dtype = _astype_check(self, dtype, casting)
    elif casting in ("same_value", b"same_value"):
        dtype = _np_dtype(dtype)
        _same_value(self, dtype)
        if self.dtype.kind == "c" and dtype.kind in "iuf":
            # (the warning given, the imaginary parts all 0: a cast, never a view of the real parts; order A is F for an
            # F-ordered array)
            if order == "A":
                order = "F" if self.flags.fnc else "C"
            self, copy = self.real, True
    else:
        dtype = _astype_check(self, dtype, casting)
    # (copy=False: self where its dtype is the one asked for and its layout satisfies the order, as NumPy's, never
    # an error; copy taken by its truth, as NumPy's astype takes it; order None is K)
    return _np.astype(self, dtype, order, copy)


def _m_sort(self, axis=-1, kind=None, order=None, *, stable=None, descending=None):
    if type(axis) is not int:
        if isinstance(axis, float):
            raise TypeError("integer argument expected, got float")
        from _operator import index
        axis = index(axis)
    if not _writeable(self):
        raise ValueError("sort array is read-only")
    self[...] = sort(self, axis, kind, order, stable=stable, descending=descending)


def _m_tofile(self, file, sep="", format="%s"):
    from numpy._npyio import _tofile
    return _tofile(self, file, sep, format)


def _m_put(self, indices, values, mode="raise"):
    from numpy._manip import _put
    return _put(self, indices, values, mode)


def _m_choose(self, *choices, out=None, mode="raise"):
    from numpy._manip import choose
    choices = choices[0] if len(choices) == 1 else choices
    len(choices)  # (the method's error for one without a length)
    return choose(self, choices, out, mode)


def _m_partition(self, kth, axis=-1, kind="introselect", order=None):
    from numpy._manip import _partition
    return _partition(self, kth, axis, kind, order)


def _m_argpartition(self, kth, axis=-1, kind="introselect", order=None):
    from numpy._manip import _argpartition
    return _argpartition(self, kth, axis, kind, order)


def _m_round(self, decimals=0, out=None):
    return _around0(self, decimals, out)


def _m_clip(self, min=None, max=None, out=None, **kw):
    return clip(self, min, max, out, **kw)


def _m_compress(self, condition, axis=None, out=None):
    from numpy._parts import _compress
    return _compress(self, condition, axis, out)


def _m_squeeze(self, axis=None):
    return squeeze(self, axis)


def _m_nonzero(self):
    return nonzero(self)


def _m_dot(self, b, out=None):
    return dot(self, b, out)


def _m_searchsorted(self, v, side="left", sorter=None):
    return searchsorted(self, v, side, sorter)


def _m_diagonal(self, offset=0, axis1=0, axis2=1):
    return diagonal(self, offset, axis1, axis2)


def _m_trace(self, offset=0, axis1=0, axis2=1, dtype=None, out=None):
    return trace(self, offset, axis1, axis2, dtype, out)


def _m_repeat(self, repeats, axis=None):
    return repeat(self, repeats, axis)


def _m_take(self, indices, axis=None, out=None, mode="raise"):
    if axis is None and out is None and type(mode) is str and mode == "raise" and self.ndim and self.size:
        t = type(indices)
        if t is list:
            ind = asarray(indices, dtype=int64)
            if ind.ndim:
                return (self if self.ndim == 1 else self.ravel())[ind]
        elif t is ndarray and indices.ndim and indices.dtype.kind == "i" or t is int and -2 ** 63 <= indices < 2 ** 63:
            return (self if self.ndim == 1 else self.ravel())[indices]
    # A rank-zero operand is treated as a length-one vector, even with an explicit axis.
    a = self.ravel() if axis is None or not self.ndim else self
    ax = 0 if axis is None else _normalize_axis_index(_axis_arg(axis), a.ndim)
    if out is not None and not isinstance(out, ndarray):
        raise TypeError("output must be an array")
    given_mode = mode
    if isinstance(mode, bytes):
        mode = mode.decode("latin-1")
    if isinstance(mode, str):
        mode = mode if type(mode) is str else str.__str__(mode)  # (a subclass's text, not its own ==)
        if mode not in ("clip", "raise", "wrap"):
            if mode[:1].lower() in ("c", "r", "w"):
                raise ValueError("Use one of 'clip', 'raise', or 'wrap' for clip mode")
            raise ValueError("clipmode must be one of 'clip', 'raise', or 'wrap' (got %r)" % given_mode)
    elif mode is None or (isinstance(mode, int) and not isinstance(mode, (_builtins.bool, bool_))):
        mode = "clip" if mode == 0 else "wrap" if mode == 1 else "raise"
    else:
        raise TypeError("clipmode not understood")
    if not isinstance(indices, (ndarray, _builtins.list, _builtins.tuple, _builtins.int)):
        items = _np.seq_items(indices)  # (an array.array of floats is refused, as an array of them is)
        if items is not None:
            indices = items
    if isinstance(indices, ndarray) and not can_cast(indices.dtype, int64, "same_kind"):
        raise TypeError("Cannot cast %s from dtype('%s') to dtype('int64') according to the rule 'same_kind'"
                        % ("scalar" if indices.ndim == 0 else "array data", indices.dtype.name))
    ind = asarray(indices, dtype=int64)
    if out is not None:
        if out.shape != a.shape[:ax] + ind.shape + a.shape[ax + 1:]:
            raise ValueError("output array does not match result of ndarray.take")
        if not _writeable(out):
            raise ValueError("WRITEBACKIFCOPY base is read-only")
        # NumPy converts the destination to the input dtype before gathering.
        # Even its old contents can reject the conversion.
        if out.dtype != a.dtype and out.dtype.kind in "OU":
            out.astype(a.dtype)
    n = a.shape[ax]
    if 0 in a.shape and ind.size:
        # (an empty axis refused only where the result has elements, a bad index only where it is read)
        shape = a.shape[:ax] + ind.shape + a.shape[ax + 1:]
        if 0 not in shape:
            raise IndexError("cannot do a non-empty take from an empty axes.")
        if n == 0 or 0 in a.shape[:ax]:
            if mode == "raise" and 0 not in a.shape[:ax]:
                raise IndexError("index %d is out of bounds for axis %d with size 0" % (ind.ravel()[0], ax))
            return empty(shape, a.dtype) if out is None else out
    if mode != "raise" and n:
        ind = _np.bound_index(ind, n, mode == "wrap")
    idx = [slice(None)] * a.ndim
    idx[ax] = ind.item() if ind.ndim == 0 else ind
    r = a[tuple(idx)]
    # Array indices already gather a copy. A single index leaving other axes
    # selects a view, which must be detached even if out overlaps the input.
    if ind.ndim == 0 and a.ndim > 1:
        r = r.copy()
    if out is not None:
        if out.ndim == 0 and out.dtype.kind == "O":
            # Store the selected object itself, even if it is a sequence.
            out[()] = r if a.dtype.kind == "O" else r.item()
            return out
        if a.dtype != out.dtype and a.dtype.kind in "OU":
            r = asarray(r).astype(out.dtype)
    return _out(r, out)


def _m_ptp(self, axis=None, out=None, keepdims=False):
    return ptp(self, axis, keepdims=keepdims)


def _m_cumsum(self, axis=None, dtype=None, out=None):
    return _cumsum0(self, axis, dtype, out)


def _m_cumprod(self, axis=None, dtype=None, out=None):
    return _cumprod0(self, axis, dtype, out)


def _m_argmax(self, axis=None, out=None, *, keepdims=False):
    return _argmax0(self, axis, out, keepdims=keepdims)


def _m_argmin(self, axis=None, out=None, *, keepdims=False):
    return _argmin0(self, axis, out, keepdims=keepdims)


def _m_max(self, axis=None, out=None, keepdims=False, initial=None, where=True):
    return _amax0(self, axis, out, keepdims, initial, where)


def _m_min(self, axis=None, out=None, keepdims=False, initial=None, where=True):
    return _amin0(self, axis, out, keepdims, initial, where)


def _m_sum(self, axis=None, dtype=None, out=None, keepdims=False, initial=_NoValue, where=True):
    return _sum0(self, axis, dtype, out, keepdims, initial, where)


def _m_prod(self, axis=None, dtype=None, out=None, keepdims=False, initial=_NoValue, where=True):
    return _prod0(self, axis, dtype, out, keepdims, initial, where)


def _m_mean(self, axis=None, dtype=None, out=None, keepdims=False, *, where=True):
    return _mean0(self, axis, dtype, out, keepdims, where=where)


def _m_var(self, axis=None, dtype=None, out=None, ddof=0, keepdims=False, *, where=True, mean=None, **kw):
    # (NumPy's methods pass their keywords to its _methods._var, which has no correction)
    for k in kw:
        raise TypeError("_var() got an unexpected keyword argument '%s'" % k)
    return _var0(self, axis, dtype, out, ddof, keepdims, where=where, mean=mean)


def _m_std(self, axis=None, dtype=None, out=None, ddof=0, keepdims=False, *, where=True, mean=None, **kw):
    for k in kw:
        raise TypeError("_std() got an unexpected keyword argument '%s'" % k)
    return _std0(self, axis, dtype, out, ddof, keepdims, where=where, mean=mean)


def _m_all(self, axis=None, out=None, keepdims=False, *, where=True):
    return _all0(self, axis, out, keepdims, where=where)


def _m_any(self, axis=None, out=None, keepdims=False, *, where=True):
    return _any0(self, axis, out, keepdims, where=where)


def _m_argsort(self, axis=-1, kind=None, order=None, *, stable=None, descending=None):
    return argsort(self, axis, kind, order, stable=stable, descending=descending)


def _m_flatten(self, order="C"):
    # (one copy: ravel already copies an array whose order isn't contiguous)
    # (one copy: ravel returns a view only of a C-contiguous array, and copies any other, object arrays included)
    t = _ravel_order(self, order)
    r = _np.ravel(t)
    return _np.copy(r) if t.flags.c_contiguous else r


def _m_ravel(self, order="C"):
    return _np.ravel(_ravel_order(self, order))


def frombuffer(buffer, dtype=float, count=-1, offset=0, *, like=None):
    """A one-dimensional view of the buffer, in the dtype's byte order."""
    if like is not None:
        _check_like(like)
    if isinstance(buffer, _matrix_type):
        return _np._over(_np.frombuffer(buffer._a, dtype, count, offset), buffer)
    return _np.frombuffer(buffer, dtype, count, offset)


def _c_contiguous(a):
    """Whether a's elements lie in C order, each stride the product of the
    later dimensions times the itemsize (dimensions of one aside)."""
    expect = a.itemsize
    for n, s in zip(reversed(a.shape), reversed(a.strides)):
        if n != 1 and s != expect:
            return False
        expect *= n
    return True


def _bytes_order(a, order):
    """tobytes's order as NumPy reads it: None or C, F, A or K in either case
    (str or bytes); C and K are C order, A is F order for an array that is
    Fortran-contiguous and not C-contiguous; anything else refused."""
    if order is None:
        return "C"
    if not isinstance(order, (str, bytes)):
        raise TypeError(f"order must be str, not {type(order).__name__}")
    o = order.decode("latin1") if isinstance(order, bytes) and len(order) == 1 else order
    if len(o) != 1 or o.upper() not in "CFAK":
        # (NumPy's message has the order's repr; a long one is described by
        # its length rather than copied into the message)
        got = repr(order) if len(order) <= 100 else f"<{len(order)}-{'byte' if isinstance(order, bytes) else 'character'} order>"
        raise ValueError(f"order must be one of 'C', 'F', 'A', or 'K' (got {got})")
    o = o.upper()
    if o == "A":
        return "F" if _c_contiguous(a.T) and not _c_contiguous(a) else "C"
    return "F" if o == "F" else "C"


def _m_tobytes(self, order="C"):
    if self.dtype.kind == "U":
        # Unicode serializes through the ordered iterator, including K.
        self = _ravel_order(self, order)
        _np._admit_work(self.nbytes * 2, "tobytes")
        n = self.itemsize // 4
        return b"".join([v.ljust(n, "\0").encode("utf-32-le", "surrogatepass") for v in self.ravel().tolist()])
    return _np._tobytes(self.T if _bytes_order(self, order) == "F" else self)


# (ndarray's methods are C in NumPy, so they stand for C here, with the functions of this module they call
# (_stands_for_c's helpers): a warning in one goes to its caller.  Not the reductions and clip, whose C methods call
# NumPy's Python numpy._core._methods, where CPython attributes their warnings; here, to this module. ptp is not
# one of NumPy 2's methods)
for _name, _f in list(globals().items()):
    if _name.startswith("_m_"):
        # (their public names: a wrapper of an array looks its own handling up by a method's __name__)
        if _f.__name__ == _name:
            _f.__name__, _f.__qualname__ = _name[3:], "ndarray." + _name[3:]
        _py = _name[3:] in ("all", "any", "clip", "max", "mean", "min", "prod", "std", "sum", "var")
        _np.install(_name[3:], _f if _py else _stands_for_c(_f, True))
del _py


def _via_array(name):
    # (a scalar method as NumPy's: the method of the scalar as a 0-d array, a 0-d result the scalar again)
    def f(self, *args, **kwargs):
        r = getattr(array(self), name)(*args, **kwargs)
        return r[()] if isinstance(r, ndarray) and r.ndim == 0 else r
    f.__name__ = name
    return f


# (after ndarray's methods are installed: those it has)
for _name in ("reshape", "ravel", "flatten", "squeeze", "transpose", "swapaxes", "copy", "view", "sum", "prod", "mean",
              "std", "var", "min", "max", "any", "all", "argmax", "argmin", "argsort", "cumsum", "cumprod", "clip", "round",
              "repeat", "take", "nonzero", "conj", "searchsorted", "diagonal", "trace", "compress", "byteswap",
              "fill", "choose", "put", "resize", "setflags", "sort"):
    if hasattr(ndarray, _name):
        setattr(generic, _name, _via_array(_name))
def _running(name):
    f = generic.__dict__[name]

    def g(self, axis=None, dtype=None, out=None):
        if _errstate_raises():
            # (a cast or a sum NumPy may raise for: refused by name, as the scalar's reductions)
            modes = geterr()
            for k in _may_signal(self, "sum", None, None, None if dtype is None else _dtype_of(dtype)):
                if modes[k] in ("raise", "call"):
                    raise NotImplementedError("numpy: %s.%s() under np.errstate(%s=%r) is not supported yet for %r"
                                              % (type(self).__name__, name, k, modes[k], self.item()))
        return f(self, axis, dtype, out)
    g.__name__ = name
    return g


for _name in ("cumsum", "cumprod"):
    setattr(generic, _name, _running(_name))
for _name in ("flat", "data"):
    if hasattr(ndarray, _name):
        setattr(generic, _name, property(lambda self, _n=_name: getattr(array(self), _n)))


def _contains(self, value):
    return _builtins.bool(_any0(self == value))


def _format(self, spec):
    if self.ndim == 0:
        return format(self.item(), spec)
    if spec:
        raise TypeError("unsupported format string passed to numpy.ndarray.__format__")
    return str(self)


def _round_dunder(self, ndigits=None):
    return _around0(self, ndigits or 0)


# (pickling: numpy._core.multiarray's, imported at the first array, number or dtype pickled)
def _pickled(name):
    def f(self, *args):
        import numpy._core.multiarray
        return getattr(numpy._core.multiarray, name)(self, *args)
    return f


for _name, _f in (("__reduce__", "_reduce"), ("__reduce_ex__", "_reduce_ex"), ("__setstate__", "_setstate")):
    _f = _pickled(_f)
    _f.__name__, _f.__qualname__ = _name, "ndarray." + _name
    _np.install(_name, _stands_for_c(_f, True))
for _name, _f in (("__reduce__", "_dtype_reduce"), ("__setstate__", "_dtype_setstate")):
    _np.install_dtype(_name, _stands_for_c(_pickled(_f), True))


def _generic_reduce(self):
    # (a number of numpy's own type; a str_ has its own; an instance of a subclass is a Python object)
    import numpy._core.multiarray
    a = array(self)
    return numpy._core.multiarray.scalar, (a.dtype, a.tobytes())


generic.__reduce__ = _stands_for_c(_generic_reduce, None)
for _name, _f in (("__contains__", _contains), ("__format__", _format), ("__round__", _round_dunder), ("__imatmul__", _imatmul)):
    _f.__name__, _f.__qualname__ = _name, "ndarray." + _name
_np.install("__contains__", _contains)
_np.install("__format__", _format)
_np.install("__round__", _round_dunder)
_np.install("__imatmul__", _stands_for_c(_imatmul, True))


# ------------------------------------------------------------------ text files


class _ConversionWarning(UserWarning):
    """Rows genfromtxt skipped (invalid_raise=False), as NumPy's numpy.lib._iotools.ConversionWarning
    (not a name of numpy's namespace)."""


_ConversionWarning.__name__ = _ConversionWarning.__qualname__ = "ConversionWarning"


class ConverterError(Exception):
    """A value genfromtxt's converter rejected, as NumPy's
    numpy.lib._iotools.ConverterError (not a name of numpy's namespace)."""


ConverterError.__module__ = "numpy.lib._iotools"
_ConverterError = ConverterError
del ConverterError


# (NumPy's scalars have the ndarray reductions and round, as a 0-d array of their value: np.int64(10).sum(),
# x.mean(), x.round(1), and T, nbytes, itemsize; an integer's real, imag and conjugate exact; set on each concrete
# class; a 0-d result is the scalar, as NumPy's. Here, once ndarray has all its methods, over generic's forwarders
# (take, clip, ravel, repeat, ...; above) for these names.
# Each method takes the positional arguments and keywords checked against NumPy's (_SCALAR_METHODS): out= (an ndarray),
# where= and initial= as the 0-d array's, which answers them as NumPy's; the rest refused by name rather than answered
# differently)
def _errstate_raises():
    """Whether np.errstate has any mode 'raise' or 'call', or one that isn't a plain str (whose comparisons could run
    user code): the scalar methods that can signal refuse then"""
    return _builtins.any(type(v) is not str or str.__eq__(v, "raise") or str.__eq__(v, "call") for v in geterr().values())


def _whole(v):
    """v, but the int of a Sage Integer: a class of the library's own, whose methods run no code of a user's"""
    t = type(v)
    return _builtins.int(v) if t.__name__ == "Integer" and t.__module__ == "sage.rings.integer" else v


def _plain_arg(v):
    """Whether a scalar method's axis, keepdims, ddof or decimals argument is of a builtin or NumPy scalar type by
    exact type (or a tuple of such ints): no user hook (__index__, __ge__, ...) can run while the method computes, so
    the error state checked before it holds throughout"""
    t = type(v)
    if v is None or _builtins.any(t is k for k in _DTYPE_TYPES):
        return True
    return t is tuple and _builtins.all(_builtins.any(type(e) is k for k in (_builtins.int,) + _INT_SCALARS) for e in v)


def _may_signal(v, name, decimals, ddof, dt, initial=None):
    """The floating-point errors NumPy may report for a scalar's sum, mean, round, ...: (), or their np.errstate names.
    One finite value summed, averaged or multiplied by the identity signals nothing."""
    every = ("divide", "over", "under", "invalid")
    parts = (v.real, v.imag) if isinstance(v, complex) else (v,)
    parts = [_builtins.abs(p.item() if isinstance(p, generic) else p) for p in parts]
    finite = _builtins.all(_math.isfinite(p) for p in parts)
    if dt is not None and dt.kind != "b":
        # (the value cast first: quiet well inside the dtype's range)
        # (a mean, deviation or variance to an integer dtype still computes in floating point)
        small = _builtins.all(p == 0 or 1e-30 < p < 1e30 for p in parts) if dt.kind in "fc" else (
            _builtins.all(p == 0 or 1e-30 < p <= 100 for p in parts) and (dt.kind == "i" or not v < 0))
        if not finite or not small:
            return every
    if name in ("std", "var"):
        if ddof is not None and not (type(ddof) in (_builtins.int, _builtins.float) and ddof < 1):
            return ("divide", "invalid")
        return () if finite or _builtins.any(p != p for p in parts) and not isinstance(v, complex) else ("invalid",)
    # (a decade inside the range of the precision computed in: quiet there)
    single = dt == float32 if dt is not None else isinstance(v, (float32, complex64))
    lo, hi = (1e-36, 1e37) if single else (1e-306, 1e307)
    if name == "round":
        # (scaled by a power of ten and back)
        if decimals is None or type(decimals) is _builtins.int and (decimals == 0 or _builtins.abs(decimals) <= (
                36 if single else 306) and _builtins.all(p == 0 or lo < p < hi and lo < (
                p * 10.0 ** decimals if decimals > 0 else p / 10.0 ** -decimals) < hi for p in parts)):
            return ()
        return every
    if initial is not None and name in ("sum", "prod"):
        # (one addition or product with the value)
        more = (initial.real, initial.imag) if isinstance(initial, complex) else (initial,)
        more = [_builtins.abs(p.item() if isinstance(p, generic) else p) for p in more]
        if not finite or not _builtins.all(p == 0 or single and lo < p < hi or not single and _math.isfinite(p) for p in more):
            return every
        if name == "sum":
            return () if _builtins.max(parts) + _builtins.max(more) <= (3.4e38 if single else 1.79e308) else every
        if not _builtins.all(p == 0 or q == 0 or lo < p * q < hi for p in parts for q in more):
            return every
    return () if finite or not isinstance(v, complex) or name in ("sum", "prod") else every


# (the scalar methods that compute nothing in floating point: NumPy signals no error for them, NaN and infinity included)
_NEVER_SIGNAL = ("any", "all", "min", "max", "argmin", "argmax")


def _scalar_via_0d(name, npos, kws):
    def f(self, *args, **kwargs):
        if len(args) > npos or _builtins.any(k not in kws for k in kwargs):
            raise NotImplementedError("numpy: %s.%s() with %s is not supported yet" % (
                type(self).__name__, name, "these arguments" if len(args) > npos else ", ".join(k + "=" for k in kwargs if k not in kws)))
        # (a 0-d integer array as the axis is its integer, as NumPy's __index__ reads it)
        if name != "round":
            if args and type(args[0]) is ndarray and args[0].ndim == 0 and args[0].dtype.kind in "iu":
                args = (args[0].item(),) + args[1:]
            if type(kwargs.get("axis")) is ndarray and kwargs["axis"].ndim == 0 and kwargs["axis"].dtype.kind in "iu":
                kwargs["axis"] = kwargs["axis"].item()
        args = tuple([_whole(v) for v in args])
        kwargs = {k: _whole(v) for k, v in kwargs.items()}
        pos = len(args) > 1 and name in ("mean", "prod", "std", "sum", "var")
        # (the messages name no argument's type: its __name__ could run user code)
        for i, v in enumerate(args):
            if not (pos and i == 1) and not _plain_arg(v):
                raise NotImplementedError("numpy: %s.%s() with this argument is not supported yet (None, a bool, int or "
                                          "float, or a tuple of ints is)" % (type(self).__name__, name))
        for k, v in kwargs.items():
            # (out= an ndarray by exact type: no user hook runs on it)
            if k != "dtype" and not (k == "out" and type(v) is ndarray) and not _plain_arg(v):
                raise NotImplementedError("numpy: %s.%s(%s=) of this value is not supported yet (None, a bool, int or "
                                          "float, or a tuple of ints is)" % (type(self).__name__, name, k))
        if "keepdims" in kwargs and type(kwargs["keepdims"]) is not _builtins.bool:
            # (NumPy's TypeError for None or np.bool_ as keepdims; refused here, not answered)
            raise NotImplementedError("numpy: %s.%s(keepdims=) other than True or False is not supported yet"
                                      % (type(self).__name__, name))
        if "ddof" in kwargs and type(kwargs["ddof"]) is not _builtins.int and _builtins.any(
                type(kwargs["ddof"]) is k for k in _INT_SCALARS):
            # (a NumPy integer ddof as its int: the 0-d array's var would promote a float32's result to float64)
            kwargs["ddof"] = _builtins.int(kwargs["ddof"])
        dt = kwargs.get("dtype", args[1] if pos else None)
        if dt is not None:
            t = type(dt)
            if not (t is str or _builtins.any(t is k for k in _DTYPE_CLASSES) or
                    _builtins.any(dt is k for k in _DTYPE_TYPES)):
                # (a str or dtype by exact type, or one of the scalar types by identity: anything else may carry a
                # .dtype, which NumPy reads once or twice by the method (a str subclass's, a class's through its
                # metaclass, a user's scalar subclass's): refused by name)
                raise NotImplementedError("numpy: %s.%s(dtype=) of a %s is not supported yet (a dtype, type or str "
                                          "is)" % (type(self).__name__, name, type(dt).__name__))
            # (resolved once and passed on resolved)
            dt = dtype(dt)
            if dt.kind == "c":
                # (a complex dtype: NumPy's complex product and sums of an infinity differ from a 0-d array's here)
                raise NotImplementedError("numpy: %s.%s() with a complex dtype is not supported yet" % (type(self).__name__, name))
            if "dtype" in kwargs:
                kwargs["dtype"] = dt
            else:
                args = args[:1] + (dt,) + args[2:]
        if name not in _NEVER_SIGNAL and _errstate_raises():
            modes = geterr()
            for k in _may_signal(self, name, args[0] if args else kwargs.get("decimals"), kwargs.get("ddof"), dt,
                                 kwargs.get("initial")):
                if modes[k] in ("raise", "call"):
                    # (where NumPy may raise FloatingPointError or call the handler: the 0-d array's reductions don't
                    # follow np.errstate for every error yet, so refused by name rather than a silent inf or nan)
                    raise NotImplementedError("numpy: %s.%s() under np.errstate(%s=%r) is not supported yet for %r"
                                              % (type(self).__name__, name, k, modes[k], self.item()))
        # The complex scalar product includes the identity, even for infinities.
        complex_prod = name == "prod" and isinstance(self, complexfloating) and dt is None
        if complex_prod:
            kwargs.setdefault("initial", 1)
        r = getattr(array(self), name)(*args, **kwargs)
        if complex_prod:
            # The identity's imaginary zero multiplies each component.
            _fp_report("reduce", invalid=_math.isinf(self.real) or _math.isinf(self.imag))
        return r[()] if isinstance(r, ndarray) and r.ndim == 0 else r
    f.__name__ = name
    return f


def _scalar_attr_0d(name):
    def g(self):
        if name == "T":
            return self
        # (the type's, whatever the value: an integer past 2**53 as well)
        return getattr(zeros((), self.dtype), name)
    return property(g)


# (name: positional arguments taken, keywords taken)
_RED = ("axis", "dtype", "out", "keepdims", "where")
_AK = ("axis", "out", "keepdims", "where")
_SCALAR_METHODS = {
    "all": (1, _AK), "any": (1, _AK), "argmax": (1, ("axis", "out", "keepdims")),
    "argmin": (1, ("axis", "out", "keepdims")), "max": (1, _AK + ("initial",)), "mean": (2, _RED),
    "min": (1, _AK + ("initial",)), "prod": (2, _RED + ("initial",)), "round": (1, ("decimals", "out")),
    "std": (2, _RED + ("ddof",)), "sum": (2, _RED + ("initial",)), "var": (2, _RED + ("ddof",))}


def _scalar_absent(name):
    # (generic's forwarder shadowed where NumPy's answer differs from the 0-d array's here: absent, as a miss's
    # AttributeError reads, with the class's own not-yet hint when it has one)
    def g(self):
        h = type(self).__dict__.get("__sagebrush_missing__")
        msg = "%r object has no attribute %r" % (type(self).__name__, name)
        raise AttributeError(msg + (h(name) if h is not None else ""), name=name, obj=self)
    return property(g)

_INT_SCALARS = tuple(_g[_n] for _n in _INT_NAMES)
_DTYPE_TYPES = (_builtins.float, _builtins.int, _builtins.complex, _builtins.bool, float64, float32, complex128,
                complex64, bool_) + _INT_SCALARS
# (the exact types of operands with no hook of their own: Python's numbers, NumPy's scalars and an ndarray)
_NO_HOOK = frozenset(_DTYPE_TYPES + (ndarray,))
# (the classes of NumPy's own dtype objects, by identity: np.dtype itself, or one class per dtype as NumPy 2's)
_DTYPE_CLASSES = tuple({type(dtype(_k)) for _k in _DTYPE_TYPES[4:]} | {dtype})
for _cls in (float64, float32, complex128, complex64, bool_) + _INT_SCALARS:
    for _m, (_npos, _kws) in _SCALAR_METHODS.items():
        if not hasattr(ndarray, _m):
            continue
        # (np.bool_'s round gives float16; an integer's conj and conjugate are exact, below)
        if _cls is bool_ and _m == "round":
            setattr(_cls, _m, _scalar_absent(_m))
            continue
        setattr(_cls, _m, _scalar_via_0d(_m, _npos, _kws))
    if _cls is bool_ or _cls in _INT_SCALARS:
        # (exact, past 2**53 too, where a 0-d int64 array (doubles here) can't hold the value: the value itself, and
        # a zero of its type)
        _cls.real = property(lambda self: self)
        _cls.imag = property(_zero_part)
        _cls.conj = _cls.conjugate = _f_conjugate
        _attrs = ("T", "nbytes", "itemsize")
    else:
        # (a float or complex scalar's real, imag and conjugate: NumPy's, of its own type, above)
        _attrs = ("T", "nbytes", "itemsize")
    for _a in _attrs:
        if hasattr(ndarray, _a):
            setattr(_cls, _a, _scalar_attr_0d(_a))


# NumPy's __array_function__ protocol (NEP 18): the public functions that ask it, each with the parameters its dispatcher
# in NumPy 2.5.1 gives (runtime/numpy.ts's arrayFunctionDispatch, where the marks are explained), "parameters: names".
# Those numpy doesn't have here yet are listed too: each dispatches as soon as it is there.
def _dispatches(table):
    return {n: tuple(of.split()) for line in table.split("\n") if line for of, _, names in [line.strip().partition(": ")]
            for n in names.split()}


_DISPATCHED = _dispatches("""
    a where out: all any mean
    a b rtol atol: allclose isclose
    a out: amax amin argmax argmin around cumprod cumsum max median min nancumprod nancumsum nanmax nanmean nanmedian
    a out: nanmin nanprod nanstd nansum nanvar prod ptp round sum take trace
    z: angle
    arr values: append
    arr: apply_along_axis array_repr datetime_as_string diag_indices_from save tril_indices_from triu_indices_from
    a: apply_over_axes argpartition argsort argwhere array2string array_str copy count_nonzero diagonal expand_dims
    a: fill_diagonal flatnonzero full_like min_scalar_type moveaxis nanargmax nanargmin ndim nonzero ones_like
    a: packbits partition ravel real_if_close repeat reshape resize roll rollaxis shape size sort sort_complex
    a: squeeze swapaxes transpose unpackbits zeros_like
    a1 a2: array_equal array_equiv polyadd polymul polysub
    ary indices_or_sections: array_split dsplit hsplit split vsplit
    x dtype: astype
    *arys: atleast_1d atleast_2d atleast_3d
    a weights: average
    x weights: bincount
    arrays[*]: block
    *args: broadcast_arrays ix_
    array: broadcast_to pad
    begindates enddates weekmask holidays out: busday_count
    dates offsets weekmask holidays out: busday_offset
    from_: can_cast
    a choices[] out: choose
    a a_min a_max out min max: clip
    tup[]: column_stack dstack hstack vstack
    *arrays: common_type
    condition a out: compress
    arrays[] out: concatenate stack
    a v: convolve correlate
    dst src where: copyto
    x y: corrcoef
    m y fweights aweights: cov
    a b: cross inner kron may_share_memory shares_memory tensordot vdot
    x out: cumulative_prod cumulative_sum fix isneginf isposinf
    arr obj: delete
    v: diag diagflat
    x bins: digitize
    a b out: dot outer
    ary to_end to_begin: ediff1d
    *operands out: einsum
    *operands: einsum_path
    prototype: empty_like
    condition arr: extract
    m: flip fliplr flipud rot90 tril triu
    start stop: geomspace linspace
    f: gradient
    a bins weights: histogram histogram_bin_edges
    x y bins?2 weights: histogram2d
    sample? bins[] weights: histogramdd
    x: i0 iscomplex iscomplexobj isreal isrealobj matrix_transpose nan_to_num sinc unique_all unique_counts
    x: unique_inverse unique_values unstack vander
    val: imag real
    arr obj values: insert
    x xp fp: interp
    ar1 ar2: intersect1d setdiff1d setxor1d union1d
    dates weekmask holidays out: is_busday
    element test_elements: isin
    keys(]: lexsort
    start stop base: logspace
    *xi: meshgrid
    a q out weights: nanpercentile nanquantile percentile quantile
    x condlist[]: piecewise
    arr mask vals: place
    seq_of_zeros: poly
    p: polyder polyint roots unwrap
    u v: polydiv
    x y w: polyfit
    p x: polyval
    a ind v: put
    arr indices values: put_along_axis
    a mask values: putmask
    multi_index[]: ravel_multi_index
    *arrays_and_dtypes: result_type
    X: savetxt
    *args **kwds: savez savez_compressed
    a v sorter: searchsorted
    condlist[] choicelist[]: select
    a where out mean: std var
    arr indices: take_along_axis
    A reps: tile
    y x: trapezoid
    filt: trim_zeros
    ar: unique
    indices: unravel_index
    condition x y: where
    a prepend append: diff
""")


def _public(name, f, table=_DISPATCHED, module="numpy"):
    # (the public function: f, dispatched if NumPy's is; a type or a ufunc isn't)
    of = table.get(name)
    return f if of is None else _np.array_function_dispatch(f, of, module + "." + name)


from numpy import linalg, random, fft, testing  # noqa: E402


typecodes = {"Character": "c", "Integer": "bhilqnp", "UnsignedInteger": "BHILQNP", "Float": "efdg", "Complex": "FDG",
             "AllInteger": "bBhHiIlLqQnNpP", "AllFloat": "efdgFDG", "Datetime": "Mm", "All": "?bhilqnpBHILQNPefdgFDGSUVOMm"}


def iterable(y):
    try:
        iter(y)
    except TypeError:
        return False
    return True


def common_type(*arrays):
    # (NumPy's, numpy/lib/_type_check_impl.py: integers count as float64; no long double here)
    is_complex = False
    precision = 0
    for a in arrays:
        t = a.dtype.type
        if iscomplexobj(a):
            is_complex = True
        if issubclass(t, integer):
            p = 2
        else:
            p = {float16: 0, float32: 1, float64: 2, complex64: 1, complex128: 2}.get(t)
            if p is None:
                raise TypeError("can't get common type for non-numeric array")
        precision = _builtins.max(precision, p)
    return (None, complex64, complex128)[precision] if is_complex else (float16, float32, float64)[precision]


# ------------------------------------------------------------------ polynomials (numpy/lib/_polynomial_impl.py)

def sort_complex(a):
    # (NumPy's: sorted along the last axis in its own dtype, then complex)
    b = array(a, copy=True)
    b.sort()
    if b.dtype.kind == "c":
        return b
    return b.astype(complex64 if b.dtype.char in "bhBH" else complex128)


def vander(x, N=None, increasing=False):
    # as NumPy: repeated multiplication (multiply.accumulate), not power
    x = asarray(x)
    if x.ndim != 1:
        raise ValueError("x must be a one-dimensional array or sequence.")
    if N is None:
        N = len(x)
    v = empty((len(x), N), dtype=promote_types(x.dtype, int64))
    tmp = v[:, ::-1] if not increasing else v
    if N > 0:
        tmp[:, 0] = 1
    if N > 1:
        tmp[:, 1] = x
        if _fp_watch and N > 2:
            tmp[:, 1:] = x[:, None]
            multiply.accumulate(tmp[:, 1:], axis=1, out=tmp[:, 1:])
            return v
        for j in range(2, N):
            multiply(tmp[:, j - 1], x, out=tmp[:, j])
    return v


def mintypecode(typechars, typeset="GDFgdf", default="d"):
    typecodes = ((isinstance(t, str) and t) or asarray(t).dtype.char for t in typechars)
    intersection = set(t for t in typecodes if t in typeset)
    if not intersection:
        return default
    if "F" in intersection and "d" in intersection:
        return "D"
    return _builtins.min(intersection, key="GDFgdfQqLlIiHhBb?".index)


def _to_real_if_imag_zero(w, t):
    # (NumPy's numpy/linalg/_linalg.py helper: real eigenvalues of a real matrix come back real)
    if t.dtype.kind != "c" and _all0(w.imag == 0.0):
        return w.real.astype(t.dtype)
    return w.astype(complex64 if t.dtype in (float32, complex64) else complex128)


# The legacy polynomial routines follow NumPy's numpy/lib/_polynomial_impl.py (BSD; see NOTICE.md)

def poly(seq_of_zeros):
    seq_of_zeros = atleast_1d(seq_of_zeros)
    sh = seq_of_zeros.shape
    if len(sh) == 2 and sh[0] == sh[1] and sh[0] != 0:
        seq_of_zeros = linalg.eigvals(seq_of_zeros)
    elif len(sh) == 1:
        dt = seq_of_zeros.dtype
        if dt != object_:
            seq_of_zeros = seq_of_zeros.astype(mintypecode(dt.char))
    else:
        raise ValueError("input must be 1d or non-empty square 2d array.")
    if len(seq_of_zeros) == 0:
        return 1.0
    dt = seq_of_zeros.dtype
    a = ones((1,), dtype=dt)
    for zero in seq_of_zeros:
        a = convolve(a, array([1, -zero], dtype=dt), mode="full")
    if a.dtype.kind == "c":
        # (the roots all complex conjugates: the polynomial is real)
        roots = asarray(seq_of_zeros, complex)
        if _all0(sort(roots) == sort(roots.conjugate())):
            a = a.real.copy()
    return a


def _poly_roots(p, eigenvalues):
    """The roots of p (highest power first, its ends not 0) from a function that gives the eigenvalues of its companion matrix.

    They are the eigenvalues themselves where these are good roots; else (multiple, clustered or badly scaled roots), and
    above degree 75 or 16 for complex coefficients, those of the packs' kernel, in the eigenvalues' order."""
    if len(p) == 2:
        return eigenvalues()
    r, c = None, [_math.hypot(c.real, c.imag) for c in p.tolist()]
    # (a coefficient, or a ratio of two, that isn't finite has no companion matrix)
    if len(p) <= (17 if p.dtype.kind == "c" else 76) and _builtins.sum(c) / c[0] < (1e38 if p.dtype in (float32, complex64) else 1e308):
        r = eigenvalues()
        if _good_roots(p, r):
            return r
    try:
        from _packs.roots_poly_roots import roots
        z = roots(p, r)
    except (ImportError, RuntimeError):  # (without the packs: as NumPy)
        z = None
    if z is None:
        return eigenvalues()
    # (rounded here, as eigenvalues come: a caller that sorts them sorts the rounded ones)
    return z.astype(complex64) if p.dtype in (float32, complex64) else z


def _good_roots(p, r):
    """Whether each r is within about 1e-13 of a root of p (single precision: 2e-6), and each of another one.

    Newton's step from r, with what rounding may hide of p(r), bounds the distance to the nearest root: at most n such steps.
    Roots further apart than that are different ones, so then all are found.  (In Python's numbers: arrays this short cost more.)"""
    eps, tol = (2.0**-23, 2e-6) if r.dtype in (float32, complex64) else (2.0**-52, 1e-13)
    size, real = _builtins.abs, p.dtype.kind != "c"
    p = p.tolist()
    while _builtins.max(map(size, p)) < 2.0**-500:  # (their products below would be lost beneath the smallest double)
        p = [c * 2.0**500 for c in p]
    p, r = [(c.real, c.imag, size(c)) for c in p], sorted([(z.real, z.imag) for z in r.tolist()])
    for i, (x, y) in enumerate(r):
        a = _math.hypot(x, y)
        for u, w in r[i + 1:]:
            if u - x > 1e4 * tol * a:
                break
            if size(w - y) <= 1e4 * tol * a:
                return False
        if real and y < 0:  # (its conjugate is there too)
            continue
        v = w = d = e = s = 0.0  # p(r) = v + iw, p'(r) = d + ie
        for b, c, m in p:
            t = d * x - e * y + v
            e = d * y + e * x + w
            d = t
            t = v * x - w * y + b
            w = v * y + w * x + c
            v = t
            s = s * a + m
        # (a comparison with NaN is False: overflow, a root 0)
        if not size(v) + size(w) + eps * s <= tol * a * _math.hypot(d, e):
            return False
    return True


def roots(p):
    return _roots(p, _poly_roots)


def _companion_roots(p):
    """What NumPy's roots gives: the companion matrix's eigenvalues, whatever error they have (for Sage mode)."""
    return _roots(p, lambda p, eigenvalues: eigenvalues())


def _roots(p, solve):
    p = atleast_1d(p)
    if p.ndim != 1:
        raise ValueError("Input must be a rank-1 array.")
    non_zero = nonzero(ravel(p))[0]
    if len(non_zero) == 0:
        return array([])
    trailing_zeros = len(p) - non_zero[-1] - 1
    p = p[int(non_zero[0]):int(non_zero[-1]) + 1]
    if p.dtype.kind not in "fc":
        p = p.astype(float)
    N = len(p)
    if N > 1:
        def eigenvalues():
            # (the companion matrix's, complex for complex coefficients)
            A = diag(ones((N - 2,), p.dtype), -1)
            A[0, :] = -p[1:] / p[0]
            return linalg.eigvals(A)
        r = _to_real_if_imag_zero(solve(p, eigenvalues), p)
    else:
        r = array([])
    return hstack((r, zeros(trailing_zeros, r.dtype)))


def polyint(p, m=1, k=None):
    m = int(m)
    if m < 0:
        raise ValueError("Order of integral must be positive (see polyder)")
    if k is None:
        k = zeros(m, float)
    k = atleast_1d(k)
    if len(k) == 1 and m > 1:
        k = k[0] * ones(m, float)
    if len(k) < m:
        raise ValueError("k must be a scalar or a rank-1 array of length 1 or >m.")
    truepoly = isinstance(p, poly1d)
    p = asarray(p)
    if m == 0:
        return poly1d(p) if truepoly else p
    y = concatenate((p.__truediv__(arange(len(p), 0, -1)), [k[0]]))
    val = polyint(y, m - 1, k=k[1:])
    return poly1d(val) if truepoly else val


def polyder(p, m=1):
    m = int(m)
    if m < 0:
        raise ValueError("Order of derivative must be positive (see polyint)")
    truepoly = isinstance(p, poly1d)
    p = asarray(p)
    n = len(p) - 1
    y = p[:-1] * arange(n, 0, -1)
    val = p if m == 0 else polyder(y, m - 1)
    return poly1d(val) if truepoly else val


def _refit(vander, degrees, x, y, w, rcond, s, cov=False):
    """A polynomial fit again, without the digits that a solution in doubles loses (lib/_packs/polyfit_lsq_polyfit.py), or None:
    the singular values s say that it lost few (of a covariance: twice as many), or the kernel isn't there."""
    # (a float32 basis has 7 digits to begin with, and singular values below 1e-7 are noise)
    few = 1e-3 if s.dtype == float32 else 1e-4 if cov else 1e-7
    if not (len(s) and s[-1] < few * s[0] or cov and x.dtype.kind == "c"):
        return None
    try:
        from _packs.polyfit_lsq_polyfit import refit
        return refit(vander, degrees, x, y, w, rcond, cov)
    except (ImportError, MemoryError, RuntimeError):
        return None


def polyfit(x, y, deg, rcond=None, full=False, w=None, cov=False):
    order = int(deg) + 1
    # (+ 0.0: float32 stays float32, and its eps sets rcond)
    x = asarray(x) + 0.0
    y = asarray(y) + 0.0
    if deg < 0:
        raise ValueError("expected deg >= 0")
    if x.ndim != 1:
        raise TypeError("expected 1D vector for x")
    if x.size == 0:
        raise TypeError("expected non-empty vector for x")
    if y.ndim < 1 or y.ndim > 2:
        raise TypeError("expected 1D or 2D array for y")
    if x.shape[0] != y.shape[0]:
        raise TypeError("expected x and y to have same length")
    if rcond is None:
        rcond = len(x) * finfo(x.dtype).eps
    lhs = vander(x, order)
    rhs = y
    if w is not None:
        w = asarray(w) + 0.0
        if w.ndim != 1:
            raise TypeError("expected a 1-d array for weights")
        if w.shape[0] != y.shape[0]:
            raise TypeError("expected w and y to have the same length")
        lhs *= w[:, newaxis]
        rhs = y.copy()
        if rhs.ndim == 2:
            rhs *= w[:, newaxis]
        else:
            rhs *= w
    # (the columns scaled to improve the condition number)
    scale = sqrt((lhs * lhs).sum(axis=0))
    lhs /= scale
    c, resids, rank, s = linalg.lstsq(lhs, rhs, rcond)
    c = (c.T / scale).T
    better = _refit(vander, arange(order), x, y, w, rcond, s, not full and cov) if rank == order else None
    if better:
        c, resids, s = better[0][::-1], *better[1:3]
    if rank != order and not full:
        import warnings
        warnings.warn("Polyfit may be poorly conditioned", exceptions.RankWarning, stacklevel=2)
    if full:
        return c, resids, rank, s, rcond
    elif cov:
        if better:
            Vbase = better[3][::-1, ::-1]
        else:
            Vbase = linalg.inv(dot(lhs.T, lhs))
            Vbase /= outer(scale, scale)
        if cov == "unscaled":
            fac = 1
        elif better:
            fac = better[4]
        else:
            if len(x) <= order:
                raise ValueError("the number of data points must exceed order to scale the covariance matrix")
            fac = resids / (len(x) - order)
        if y.ndim == 1:
            return c, Vbase * fac
        return c, Vbase[:, :, newaxis] * fac
    return c


def polyval(p, x):
    p = asarray(p)
    if isinstance(x, poly1d):
        y = 0
    else:
        x = asanyarray(x)
        y = zeros_like(x)
    for pv in p:
        y = y * x + pv
    # (a 0-d result of arithmetic a scalar, as NumPy's arithmetic gives it)
    return y[()] if len(p) and isinstance(y, ndarray) and y.ndim == 0 else y


def polyadd(a1, a2):
    truepoly = isinstance(a1, poly1d) or isinstance(a2, poly1d)
    a1 = atleast_1d(a1)
    a2 = atleast_1d(a2)
    diff = len(a2) - len(a1)
    if diff == 0:
        val = a1 + a2
    elif diff > 0:
        val = concatenate((zeros(diff, a1.dtype), a1)) + a2
    else:
        val = a1 + concatenate((zeros(-diff, a2.dtype), a2))
    return poly1d(val) if truepoly else val


def polysub(a1, a2):
    truepoly = isinstance(a1, poly1d) or isinstance(a2, poly1d)
    a1 = atleast_1d(a1)
    a2 = atleast_1d(a2)
    diff = len(a2) - len(a1)
    if diff == 0:
        val = a1 - a2
    elif diff > 0:
        val = concatenate((zeros(diff, a1.dtype), a1)) - a2
    else:
        val = a1 - concatenate((zeros(-diff, a2.dtype), a2))
    return poly1d(val) if truepoly else val


def polymul(a1, a2):
    truepoly = isinstance(a1, poly1d) or isinstance(a2, poly1d)
    a1, a2 = poly1d(a1), poly1d(a2)
    val = convolve(a1, a2)
    return poly1d(val) if truepoly else val


def polydiv(u, v):
    truepoly = isinstance(u, poly1d) or isinstance(v, poly1d)
    u = atleast_1d(u) + 0.0
    v = atleast_1d(v) + 0.0
    # (w has the common type)
    w = u[0] + v[0]
    m = len(u) - 1
    n = len(v) - 1
    scale = 1. / v[0]
    q = zeros((_builtins.max(m - n + 1, 1),), w.dtype)
    r = u.astype(w.dtype)
    for k in range(m - n + 1):
        d = scale * r[k]
        q[k] = d
        r[k:k + n + 1] -= d * v
    while allclose(r[0], 0, rtol=1e-14) and (r.shape[-1] > 1):
        r = r[1:]
    if truepoly:
        return poly1d(q), poly1d(r)
    return q, r


def _raise_power(astr, wrap=70):
    """poly1d's text with each **n written as an exponent on the line above
    (NumPy's, as poly1d.__str__)"""
    import re
    n = 0
    line1 = ""
    line2 = ""
    output = " "
    while True:
        mat = re.compile(r"\*\*([0-9]*)").search(astr, n)
        if mat is None:
            break
        span = mat.span()
        power = mat.groups()[0]
        partstr = astr[n:span[0]]
        n = span[1]
        toadd2 = partstr + " " * (len(power) - 1)
        toadd1 = " " * (len(partstr) - 1) + power
        if len(line2) + len(toadd2) > wrap or len(line1) + len(toadd1) > wrap:
            output += line1 + "\n" + line2 + "\n "
            line1 = toadd1
            line2 = toadd2
        else:
            line2 += partstr + " " * (len(power) - 1)
            line1 += " " * (len(partstr) - 1) + power
    output += line1 + "\n" + line2
    return output + astr[n:]


class poly1d:
    """A one-dimensional polynomial, highest power first."""

    def __init__(self, c_or_r, r=False, variable=None):
        if isinstance(c_or_r, poly1d):
            # (a polynomial is itself, whatever r says: its coefficients are never taken for roots)
            self.coeffs = c_or_r.coeffs
            self.variable = variable or c_or_r.variable
            return
        c = atleast_1d(poly(c_or_r) if r else c_or_r)
        if c.ndim > 1:
            raise ValueError("Polynomial must be 1d only.")
        nz = flatnonzero(c)
        self.coeffs = c[int(nz[0]):] if len(nz) else array([0], dtype=c.dtype)
        self.variable = variable or "x"

    @property
    def order(self):
        return len(self.coeffs) - 1

    o = order

    @property
    def roots(self):
        return roots(self.coeffs)

    r = roots

    @property
    def c(self):
        return self.coeffs

    coef = coefficients = c

    def __call__(self, val):
        return polyval(self.coeffs, val)

    def __len__(self):
        return self.order

    def __getitem__(self, power):
        if power > self.order or power < 0:
            return self.coeffs.dtype.type(0)
        return self.coeffs[self.order - power]

    def __iter__(self):
        return iter(self.coeffs)

    def __array__(self, dtype=None, copy=None):
        return asarray(self.coeffs, dtype, copy=copy)

    def __repr__(self):
        vals = repr(self.coeffs)
        vals = vals[6:-1]
        return "poly1d(%s)" % vals

    def __str__(self):
        # NumPy's poly1d.__str__ (numpy/lib/_polynomial_impl.py, BSD; see
        # NOTICE.md): the terms on one line, their exponents on the line above
        thestr = "0"
        var = self.variable
        vals = self.coeffs.tolist()
        while vals and vals[0] == 0:
            vals = vals[1:]
        N = len(vals) - 1

        def fmt_float(q):
            s = "%.4g" % q
            return s[:-5] if s.endswith(".0000") else s

        for k, coeff in enumerate(vals):
            c = complex(coeff)
            if c.imag == 0:
                coefstr = fmt_float(c.real)
            elif c.real == 0:
                coefstr = "%sj" % fmt_float(c.imag)
            else:
                coefstr = "(%s + %sj)" % (fmt_float(c.real), fmt_float(c.imag))
            power = N - k
            if power == 0:
                newstr = coefstr if coefstr != "0" else ("0" if k == 0 else "")
            elif power == 1:
                newstr = "" if coefstr == "0" else "%s %s" % (coefstr, var)
            else:
                newstr = "" if coefstr == "0" else "%s %s**%d" % (coefstr, var, power)
            if k > 0:
                if newstr != "":
                    if newstr.startswith("-"):
                        thestr = "%s - %s" % (thestr, newstr[1:])
                    else:
                        thestr = "%s + %s" % (thestr, newstr)
            else:
                thestr = newstr
        return _raise_power(thestr)

    def _other(self, o):
        return o.coeffs if isinstance(o, poly1d) else asarray(o)

    def __add__(self, o):
        return poly1d(polyadd(self.coeffs, self._other(o)))

    __radd__ = __add__

    def __sub__(self, o):
        return poly1d(polysub(self.coeffs, self._other(o)))

    def __rsub__(self, o):
        return poly1d(polysub(self._other(o), self.coeffs))

    def __mul__(self, o):
        if not isinstance(o, poly1d) and asarray(o).ndim == 0:
            return poly1d(self.coeffs * o)
        return poly1d(polymul(self.coeffs, self._other(o)))

    __rmul__ = __mul__

    def __neg__(self):
        return poly1d(-self.coeffs)

    def __pow__(self, n):
        if n != int(n) or n < 0:
            raise ValueError("Power to non-negative integers only.")
        r = poly1d([1])
        for _ in range(n):
            r = r * self
        return r

    def __eq__(self, o):
        return isinstance(o, poly1d) and array_equal(self.coeffs, o.coeffs)

    def __truediv__(self, o):
        # (a number, not a 0-d array: that is a polynomial, with a quotient and a remainder, as NumPy's isscalar has it)
        if isscalar(o):
            return poly1d(self.coeffs / o)
        q, r = polydiv(self.coeffs, self._other(o))
        return poly1d(q), poly1d(r)

    def __rtruediv__(self, o):
        if isscalar(o):
            r = o / self.coeffs
            # (a NumPy number divides the coefficients as its array does, and gives an array)
            return r if isinstance(o, generic) else poly1d(r)
        q, r = polydiv(self._other(o), self.coeffs)
        return poly1d(q), poly1d(r)

    def deriv(self, m=1):
        return poly1d(polyder(self.coeffs, m))

    def integ(self, m=1, k=0):
        return poly1d(polyint(self.coeffs, m, k))


# (functions few programs call, by the module of numpy they are in: it is imported at the first use of one)
_ON_DEMAND = {
    "_on_demand": ("block", "copyto", "divmod", "fix", "genfromtxt"),
    "_parts": ("compress", "extract", "frexp", "iscomplex", "isreal", "ldexp", "matrix_transpose", "matvec", "modf",
               "rollaxis", "trim_zeros", "unwrap", "vecdot", "vecmat"),
    "_einsum": ("einsum", "einsum_path"),
    "_manip": ("argpartition", "array_split", "choose", "dsplit", "hsplit", "partition", "put", "put_along_axis", "split",
               "unique_all", "unique_counts", "unique_inverse", "unique_values", "vsplit"),
    "_npyio": ("fromfile", "fromstring", "load", "loadtxt", "save", "savetxt", "savez", "savez_compressed"),
    "_nanfunctions": ("nan_to_num", "nanargmax", "nanargmin", "nancumprod", "nancumsum", "nanmax", "nanmean", "nanmedian",
                      "nanmin", "nanpercentile", "nanprod", "nanquantile", "nanstd", "nansum", "nanvar"),
}
_unbound = {_n: _m for _m, _ns in _ON_DEMAND.items() for _n in _ns}  # (until the first use of one of its module)


def __getattr__(name):
    # (numpy.polynomial, numpy.dtypes, numpy.lib, numpy.ma and numpy.matrix imported when first used: np.dtypes.Float64DType after only
    # `import numpy`, as NumPy 2.5.1's)
    if name == "polynomial":
        import numpy.polynomial
        return numpy.polynomial
    if name == "dtypes":
        import numpy.dtypes
        return numpy.dtypes
    if name == "matrix":
        return _load_matrix().matrix
    if name == "lib":
        import numpy.lib
        return numpy.lib
    if name == "ma":
        import numpy.ma
        return numpy.ma
    where = _unbound.get(name)
    if where:
        from importlib import import_module
        m, g = import_module("numpy." + where), globals()
        # (all of the module's bound, once: one deleted afterwards stays deleted, as in NumPy)
        for n in _ON_DEMAND[where]:
            if _unbound.pop(n, None):
                if n not in g:
                    g[n] = _public(n, getattr(m, n))
        return g[name]
    msg = f"module 'numpy' has no attribute {name!r}"
    raise _missing(msg, name, __name__)


def __dir__():
    return list(set(globals()) | {"polynomial", "dtypes", "lib", "ma", "matrix", *_unbound})


# (the functions that keep NumPy's matrix subclass; the ufuncs and the reductions ask the matrix itself)
for _n in ("apply_along_axis", "clip", "conjugate", "dot", "float_power", "heaviside", "inner", "isclose", "kron",
           "matmul", "nextafter", "polyadd", "polysub"):
    globals()[_n] = _keeps_matrix(globals()[_n])
for _n in ("angle", "argsort", "cumprod", "cumsum", "cumulative_prod", "cumulative_sum", "delete",
           "ediff1d", "empty_like", "flip", "fliplr", "flipud", "full_like", "gradient", "imag", "insert",
           "isneginf", "isposinf", "moveaxis", "ones_like", "piecewise", "real", "real_if_close",
           "repeat", "reshape", "roll", "rot90", "sort", "spacing", "squeeze", "swapaxes", "take_along_axis",
           "tile", "transpose", "zeros_like"):
    globals()[_n] = _keeps_matrix(globals()[_n], first=True)

def _stack_matrices(r, args, kw):
    # (a matrix has two dimensions always, so stacking has no axis to make: only matrices of one row (arrays of that
    # shape among them), one under another, give a matrix. NumPy raises, or, for another axis, may leave part of the result unset)
    if r.ndim != 3 or r.shape[1] != 1 or _normalize_axis_index(_argument(args, kw, 1, "axis", 0), 3):
        raise ValueError("shape too large to be a matrix.")
    return _as_matrix(r)


stack = _keeps_matrix(stack, _stack_matrices, nested="rows")
for _n in ("column_stack", "concatenate", "dstack", "hstack", "vstack"):
    globals()[_n] = _keeps_matrix(globals()[_n], nested="rows")
concat, conj = concatenate, conjugate
for _n in ("average", "median"):
    globals()[_n] = _keeps_matrix(globals()[_n], _along(1, None))
for _n in ("atleast_1d", "atleast_2d", "meshgrid"):
    globals()[_n] = _keeps_matrix(globals()[_n], _each)
for _n in ("percentile", "quantile"):
    globals()[_n] = _keeps_matrix(globals()[_n], lambda r, args, kw: _as_matrix(
        asarray(r) if isinstance(_argument(args, kw, 2, "axis"), tuple) else r), first=True)
for _n in ("ptp", "take"):
    globals()[_n] = _keeps_matrix(globals()[_n], lambda r, args, kw: _as_matrix(asarray(r)), first=True)
append = _keeps_matrix(append, lambda r, args, kw: r if _argument(args, kw, 2, "axis") is None and not isinstance(
    _argument(args, kw, 0, "arr"), _matrix_type) else _as_matrix(r))
broadcast_arrays = _keeps_matrix(broadcast_arrays, lambda r, args, kw: _each(r, args, kw) if kw.get("subok") else r)
copy = _keeps_matrix(copy, lambda r, args, kw: _as_matrix(r) if _argument(args, kw, 2, "subok") else r)
# (refused: NumPy's atleast_3d gives a matrix of three dimensions, its intersect1d of matrices said to be unique isn't
# the intersection, and its trapezoid multiplies the matrices of x's steps and y's sums where their shapes allow)
atleast_3d = _keeps_matrix(atleast_3d, lambda r, args, kw: _no_matrix("atleast_3d"))
intersect1d = _keeps_matrix(intersect1d, lambda r, args, kw: _no_matrix(
    "intersect1d (with assume_unique)") if _argument(args, kw, 2, "assume_unique") else r)
trapezoid = _keeps_matrix(trapezoid, lambda r, args, kw: _no_matrix("trapezoid (with x)") if _argument(
    args, kw, 1, "x") is not None else _along(3, -1)(r, args, kw))
_AxisConcatenator.__getitem__ = _keeps_matrix(_AxisConcatenator.__getitem__, nested=True)
def _vectorize_keeps(call):
    # (an excluded argument reaches the function as it is, a matrix too, and doesn't make the result one)
    def __call__(self, *args, **kwargs):
        over = [v for i, v in enumerate(args) if i not in self.excluded] + [v for n, v in kwargs.items() if n not in self.excluded]
        r = call(self, *args, **kwargs)
        if not _builtins.any(isinstance(v, _matrix_type) for v in over):
            return r
        return tuple([_as_matrix(x) if x.ndim >= 2 else x for x in r]) if isinstance(r, tuple) else _as_matrix(r) if r.ndim >= 2 else r
    return __call__


vectorize.__call__ = _vectorize_keeps(vectorize.__call__)
del _n

# (so that `from numpy import *` gives polynomial, dtypes and matrix too, as NumPy's does: the public names, and the
# lazy ones)
__all__ = [_n for _n in list(globals()) if not _n.startswith("_")] + ["polynomial", "dtypes", "matrix", *_unbound]


# (C functions in NumPy, written here in Python: the scalar types' methods, ndarray's (_m_*, marked as installed above),
# the ufuncs' and the functions of NumPy's C extension, those numpy's namespace has as builtins in NumPy 2.5.1. A
# C function has no frame, so a warning issued in one (a deprecated __index__ result's, a cast's) is attributed to
# its caller, as CPython's PyErr_WarnEx with stacklevel 1; each is marked as standing for C, with the functions of
# this module it calls (sys._sagebrush_warning_frame). Not empty_like, NumPy's C function: here it is zeros_like,
# a Python function in NumPy)
for _v in list(globals().values()):
    if isinstance(_v, type) and (issubclass(_v, generic) or _v is ufunc):
        for _f in _v.__dict__.values():
            _stands_for_c(_f)
for _n in ("arange", "array", "asanyarray", "asarray", "ascontiguousarray", "asfortranarray", "bincount", "can_cast",
           "concat", "concatenate", "dot", "empty", "frombuffer", "fromiter", "inner", "lexsort", "promote_types",
           "result_type", "vdot", "where", "zeros"):
    _stands_for_c(getattr(globals()[_n], "__wrapped__", globals()[_n]))
# (last, so that the function that dispatches is what programs and this module's own functions call; the aliases again
# one function with the name NumPy's has)
for _n in _DISPATCHED:
    if _n in globals():
        globals()[_n] = _public(_n, globals()[_n])
concat = concatenate
del _v, _f, _n


# (as NumPy's numpy/lib/_polynomial_impl.py does when it is imported: every RankWarning shown)
import warnings as _warnings  # noqa: E402
_warnings.simplefilter("always", exceptions.RankWarning)
del _warnings


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass

# (last: the runtime's operator fast path for np.float64 (ops.ts), now that float64's methods are final; a later
# change to the class turns it off, #4191)
# (the comparisons' fast methods, bound to np.True_ and np.False_ as made here, not to the module's names)
for _op in ("__lt__", "__le__", "__gt__", "__ge__", "__eq__", "__ne__"):
    setattr(float64, _op, _f64_cmp_fast(_op, True_, False_))
float64.__hash__ = float.__hash__
_np.register_float64_fast(float64, True_, False_)
