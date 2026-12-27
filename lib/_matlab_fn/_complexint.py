"""Complex values of the integer classes: int8(1 + 2i), complex(uint8(1), uint8(2)) (design/matlab.md, "Adding a class of
values").  lib/_matlab.py imports this file where the first one is made; a program without them never loads it.

What they do is what the functions' pages give them: conversions (int8's, cast's), complex, real, imag, conj, isreal, .',
==, ~= and isequal (both parts), <, <=, > and >= (the real parts), zeros, ones, eye, intmax and intmin like one, indexing,
assignment, joining and the functions that only move elements.  Arithmetic is an error, as in MATLAB: the pages of plus,
minus, times, mtimes, power, rdivide, idivide, uminus and abs say that an integer operand can't be complex, and
ctranspose's that a complex one is single or double.  Every other function refuses them.

Not confirmed, since no page says it for integers: an index, a join or a move whose imaginary parts are all zero gives a
real result, as it does for doubles; conj saturates (127 for the imaginary part -128 of an int8); the display's widths
beyond one number, and how a cell or a structure shows one."""

import numpy as np

import _matlab as _m
from _matlab import Cell, _INTS, _arr, _dims, _err, _int_round, _isnumlike, _istext, _text, class_
from _matlab_fn import overload

_COMPARE = ("eq", "ne", "lt", "le", "gt", "ge")


class ComplexInt(_m.ValueObj):
    """re and im: two stored integer arrays of one class and shape"""
    __slots__ = ("re", "im")

    def __init__(self, re, im):
        self.re, self.im = re, im

    @property
    def mclass(self):
        return _m._dtclass(self.re.dtype)

    @property
    def what(self):
        return "complex " + self.mclass

    @property
    def shape(self):
        return _dims(self.re)

    @property
    def a(self):
        return self.full().reshape(-1)

    def refusal(self):
        return _err("Complex %s values are not supported here in Sagebrush: arithmetic takes real integers only, and so do most "
                    "functions. Convert them with double first." % self.mclass)

    def full(self):
        """the values as a complex double array (exact: 64-bit integers here are below 2^53)"""
        z = np.empty(self.re.shape, dtype=np.complex128)
        z.real, z.imag = self.re, self.im
        return z

    def copy(self):
        return ComplexInt(self.re.copy(), self.im.copy())

    def _like(self, items, shape):
        return narrowed(made(np.array(items, dtype=np.complex128).reshape(_m._stored(shape)), self.mclass))

    def both(self, f):
        return narrowed(ComplexInt(_arr(f(self.re)), _arr(f(self.im))))

    def paren(self, args):
        return self.both(lambda p: _m.index(p, args))

    def delete(self, args):
        return self.both(lambda p: _m._delete(p, args))

    def set_paren(self, args, v):
        if not _isnumlike(v) and type(v) is not ComplexInt:
            raise _err("Conversion to %s from %s is not possible." % (self.mclass, class_(v)), "MATLAB:invalidConversion")
        re, im = _parts(v, self.mclass)
        r = ComplexInt(_arr(_m._assign_paren_any(self.re, args, re)), _arr(_m._assign_paren_any(self.im, args, im)))
        return narrowed(r) if r.re.size == 1 else r

    def empty(self):
        return np.zeros((0, 0), dtype=self.re.dtype)

    def join(self, vals, dim):
        return join(vals, dim)

    def transposed(self, conj):
        if conj:
            raise _err("' (the conjugate transpose) is not defined for %s values: use .' to transpose them." % self.what)
        return ComplexInt(_m._transposed(self.re), _m._transposed(self.im))

    def operator(self, name, a, b):
        if name in _COMPARE:
            return getattr(_m, name)(*(x.full() if type(x) is ComplexInt else x for x in (a, b)))
        raise _err("Operator '%s' is not defined for %s values: an integer operand must be real. Convert them with double first."
                   % (_m._OPSYM.get(name, name), self.what))

    def equal(self, other, nan_equal):
        if type(other) is ComplexInt:
            other = other.full()
        return _isnumlike(other) and _m._isequal2(self.full(), other, nan_equal)

    def blocks(self):
        head, body = _m._numeric_blocks(self.re)
        if not self.re.size:
            return head, body, False
        if _m._format["num"] == "hex":
            raise _err("format hex of %s values is not supported in Sagebrush." % self.what)
        return head, _page(self.re, self.im), False

    def pages(self):
        """the 2-D pages of an N-D array, for the display"""
        return [(s, ComplexInt(p, q)) for (s, p), (_, q) in zip(_m._pages(self.re), _m._pages(self.im))]

    def brief(self, in_cell):
        if self.re.size != 1:
            s = "%s %s" % (_m._dimstr(self.shape), self.mclass)
            return s if in_cell else "[%s]" % s
        x, y = int(self.re.reshape(-1)[0]), int(self.im.reshape(-1)[0])
        s = "%d %s %di" % (x, "-" if y < 0 else "+", abs(y))
        return "[%s]" % s if in_cell else s

    def getprop(self, name):
        raise _err("Dot indexing is not supported for variables of this type.", "MATLAB:structRefFromNonStruct")

    def setprop(self, name, v):
        raise _err("Unable to perform assignment because dot indexing is not supported for variables of this type.")


def _page(re, im):
    """a page's lines: each part in the width a real integer array of all these numbers has, one for a minus sign
    anywhere included (the displays on the pages of complex, int32, intmax and intmin)"""
    cols, rows = re.shape
    P, Q = re.tolist(), im.tolist()
    every = [int(x) for part in (P, Q) for c in part for x in c]
    w = max(len("%d" % abs(x)) for x in every) + any(x < 0 for x in every) + 3
    texts = [["%s %s%si" % (("%d" % P[j][i]).rjust(w), "-" if Q[j][i] < 0 else "+", ("%d" % abs(Q[j][i])).rjust(w))
              for i in range(rows)] for j in range(cols)]
    return _m._matrix_rows(texts, 2 * w + 3, rows, cols)


def narrowed(z):
    """z, real when it has no nonzero imaginary part"""
    return z if np.any(z.im) else z.re


def _parts(v, cls):
    """a numeric value's real and imaginary parts, each converted to the integer class cls"""
    if type(v) is ComplexInt:
        if v.mclass == cls:
            return v.re, v.im
        return _int_round(v.re, cls), _int_round(v.im, cls)
    a = _arr(v)
    if a.dtype.kind == "c":
        return _int_round(a.real, cls), _int_round(a.imag, cls)
    re = _int_round(a.astype(np.float64) if a.dtype.kind == "b" else a, cls)
    return re, np.zeros(re.shape, dtype=re.dtype)


def made(v, cls):
    """v as a complex value of the integer class cls, its imaginary parts zero or not"""
    return ComplexInt(*_parts(v, cls))


def put(cur, pos, v):
    """the integer array cur with the elements at pos (counted in column order) set from the complex array v"""
    r = ComplexInt(_m._contig(cur), np.zeros(cur.shape, dtype=cur.dtype))
    for part, x in zip((r.re, r.im), _parts(v, r.mclass)):
        x = x.reshape(-1)
        part.reshape(-1)[pos] = x[0] if x.size == 1 else x
    return narrowed(r)


def join(vals, dim):
    """the concatenation of vals, a complex integer or an integer and a complex number among them"""
    cls = _m._cat_class(vals)
    if cls == "cell":
        return _m._cat([Cell([v], (1, 1)) if type(v) is ComplexInt else v for v in vals], dim)
    if cls not in _INTS or not all(_isnumlike(v) or type(v) is ComplexInt for v in vals):
        other = next((class_(v) for v in vals if class_(v) not in _INTS), cls)
        raise _err("Joining complex integers with %s values is not supported in Sagebrush." % other)
    parts = [_parts(v, cls) for v in vals]
    return narrowed(ComplexInt(_arr(_m._cat([p[0] for p in parts], dim)), _arr(_m._cat([p[1] for p in parts], dim))))


def from_parts(a, b):
    """complex(a, b), or complex(a) (b None), with an integer among them: the other has its class or is a full
    double scalar"""
    if b is None:
        return a.copy() if type(a) is ComplexInt else made(a, class_(a))
    cls = next(c for c in (class_(a), class_(b)) if c in _INTS)
    for x in (a, b):
        if not _m.isreal_(x):
            raise _err("complex: the real and imaginary parts must both be real when two are given.")
        if class_(x) != cls and (class_(x) != "double" or type(x) is _m.Sparse or _m._numel(x) != 1):
            raise _err("complex: with a part of class %s, the other must be %s too, or a full double scalar." % (cls, cls))
    re, im = (_parts(x, cls)[0] for x in (a, b))
    return ComplexInt(*(_m._contig(x) for x in _m._broadcast(np.broadcast_arrays, re, im)))


@overload(ComplexInt, "real")
def _real(nargout, z):
    return z.re.copy()


@overload(ComplexInt, "imag")
def _imag(nargout, z):
    return z.im.copy()


@overload(ComplexInt, "conj")
def _conj(nargout, z):
    # (from doubles, so that the least value's negative saturates)
    return narrowed(ComplexInt(z.re.copy(), _int_round(-z.im.astype(np.float64), z.mclass)))


@overload(ComplexInt, "isobject")
def _isobject(nargout, z):
    return False


def _flags(value):
    return lambda nargout, z: _m._box(np.full(z.re.shape, value, dtype=bool))


overload(ComplexInt, "isnan", "isinf")(_flags(False))
overload(ComplexInt, "isfinite")(_flags(True))


@overload(ComplexInt, "sprintf", "fprintf", "num2str", "mat2str")
def _no_text(nargout, *args):
    raise next(x for x in args if type(x) is ComplexInt).refusal()


def _converter(cls):
    def f(nargout, z):
        if cls in _INTS:
            return made(z, cls).copy()
        if cls == "logical":
            raise _err("Conversion to logical from complex is not possible.")
        r = z.full().astype(np.complex64 if cls == "single" else np.complex128)
        # (complex though the imaginary parts be zero: an array, as complex(1, 0) is stored)
        return complex(r.reshape(-1)[0]) if cls == "double" and r.size == 1 and np.any(z.im) else r
    return f


for _c in ("double", "single", "logical") + tuple(_INTS):
    overload(ComplexInt, _c)(_converter(_c))


def _mover(name):
    def f(nargout, z, *args):
        if type(z) is not ComplexInt or any(type(x) is ComplexInt for x in args):
            raise _err("%s: complex integers are supported only as the first argument in Sagebrush." % name)
        return z.both(lambda p: _m._B[name].call(1, [p, *args]))
    return f


for _n in ("reshape", "permute", "ipermute", "squeeze", "repmat", "circshift", "flip", "fliplr", "flipud", "rot90"):
    overload(ComplexInt, _n)(_mover(_n))


def _is_like(args):
    return len(args) >= 2 and _istext(args[-2]) and _text(args[-2]).lower() == "like" and \
        type(args[-1]) is ComplexInt and not any(type(x) is ComplexInt for x in args[:-1])


def _maker(name):
    def f(nargout, *args):
        if not _is_like(args):
            raise _err("%s: a complex integer is supported only as the prototype after \"like\"." % name)
        r = _arr(_m._B[name].call(1, [*args[:-1], args[-1].re]))
        return ComplexInt(r, np.zeros(r.shape, dtype=r.dtype))
    return f


for _n in ("zeros", "ones", "eye", "intmax", "intmin"):
    overload(ComplexInt, _n)(_maker(_n))


@overload(ComplexInt, "cast")
def _cast(nargout, x, *args):
    # (like a prototype: complex when either is; a real x like a complex p is that with zero imaginary parts)
    if len(args) == 2 and _is_like(args):
        if not (_isnumlike(x) or type(x) is ComplexInt):
            raise _err("Conversion to %s from %s is not possible." % (args[1].mclass, class_(x)), "MATLAB:invalidConversion")
        return made(x, args[1].mclass).copy()
    if len(args) == 2 and _istext(args[0]) and _text(args[0]).lower() == "like" and type(args[1]) is not _m.Sparse:
        cls = class_(args[1])
    elif len(args) == 1 and _istext(args[0]):
        cls = _text(args[0])
    else:
        raise _err("cast: these arguments are not supported with complex integers in Sagebrush.")
    if cls not in _INTS and cls not in ("double", "single", "logical"):
        raise _err("cast: conversion of complex integers to '%s' is not supported in Sagebrush." % cls)
    return _converter(cls)(1, x)
