"""createArray (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The rules are those of the public documentation of createArray and of MathWorks' pages on creating object arrays and on
class support for array-creation functions.  What they leave open is refused."""

import _matlab as _m
from _matlab import np, _err, _isnumlike, _istext, _numel, _text, class_, cp, Cell, Char, Obj, ObjArr, Sparse, Str, StrArr, Struct, ValueObj
from _matlab_fn import bs

_NUMERIC = ("double", "single", "logical") + tuple(_m._INTS)
_NONE = object()


def _no(what):
    return _err("createArray: %s not supported in Sagebrush." % what)


def _parsed(args):
    """the size arguments, the class name (None), the prototype and the fill value (_NONE)"""
    k = next((i for i, a in enumerate(args) if _istext(a)), len(args))
    sizes, rest, cls = args[:k], args[k:], None
    if rest and _text(rest[0]).lower() not in ("like", "fillvalue"):
        cls, rest = _text(rest[0]), rest[1:]
    opts = {}
    for i in range(0, len(rest), 2):
        name = _text(rest[i]).lower() if _istext(rest[i]) else None
        if name not in ("like", "fillvalue"):
            raise _err("createArray: after the sizes and the class name come only Like and FillValue, each with a value.")
        if i + 1 == len(rest):
            raise _err("createArray: %s needs a value." % ("Like" if name == "like" else "FillValue"))
        if name in opts:
            raise _err("createArray: %s is given twice." % ("Like" if name == "like" else "FillValue"))
        opts[name] = rest[i + 1]
    if cls is not None and "like" in opts:
        raise _err("createArray: a class name and Like can't be used together.")
    return sizes, cls, opts.get("like", _NONE), opts.get("fillvalue", _NONE)


def _size(sizes):
    """the dimensions the size arguments give"""
    out = []
    for v in sizes:
        if not _isnumlike(v) or class_(v) in ("logical", "char"):
            raise _err("createArray: the sizes must be numbers, not %s." % class_(v))
        out.append(_m._sp.full(v) if type(v) is Sparse else v)
    if len(out) == 1 and _numel(out[0]) != 1:
        d = _m._dims(out[0])
        if len(d) != 2 or d[0] != 1 or d[1] == 0:
            raise _err("createArray: a size vector must be a row vector of integers.")
    return _m._dimsarg(out, "createArray")[0]


def _complex(v):
    return _isnumlike(v) and (v.pr if type(v) is Sparse else _m._arr(v)).dtype.kind == "c"


def _numbers(d, v, cplx):
    """d filled with the scalar v of a numeric class, logical or char: in its class, made once"""
    a = _m._arr(v)
    dt = a.dtype
    if cplx and dt.kind != "c":
        dt = np.dtype(np.complex64 if dt == np.float32 else np.complex128)
    with _m._made(d, 2 if type(v) is Char else dt.itemsize, native=dt.itemsize):
        r = np.full(_m._stored(d), a.reshape(-1)[0], dtype=dt)
    if type(v) is Char:
        return Char(_m._canon(r))
    if dt.kind == "c":
        # (complex though its imaginary part is 0, as zeros(..., 'like', p) has it: not _box, which makes it real)
        return complex(r.reshape(-1)[0]) if r.size == 1 and dt == np.complex128 else _m._canon(r)
    return _m._box(r) if class_(v) in ("double", "logical") else _m._canon(r)


def _sparse(d, cls, v, cplx):
    """a sparse matrix of d and class cls: its elements 0 (v is _NONE) or v"""
    if len(d) > 2:
        raise _err("N-dimensional sparse arrays are not supported.")
    sp = _m._sp
    dt = np.dtype(bool if cls == "logical" else np.float32 if cls == "single" else np.float64)
    if v is not _NONE:
        a = _m._arr(v)
        if a.reshape(-1)[0] != 0:
            r = sp.from_full(_numbers(d, v, False))
            return _as_complex(r) if cplx else r
    r = sp.make(d[0], d[1], [], [], np.zeros(0, dtype=dt))
    return _as_complex(r) if cplx else r


def _as_complex(s):
    if s.pr.dtype.kind == "c":
        return s
    return _m._sp._new(s.m, s.n, s.jc, s.ir, s.pr.astype(np.complex64 if s.pr.dtype == np.float32 else np.complex128))


def _repeated(d, v):
    """d filled with copies of the scalar v, of v's class"""
    t, n = type(v), _m._prod(d)
    if t is Sparse:
        raise _no("a sparse FillValue without a sparse Like is")
    if _isnumlike(v):
        return _numbers(d, v, False)
    if t is Str or t is StrArr:
        with _m._made(d, 8):
            return _m._strarr([v.s if t is Str else v.a[0]] * n, d)
    if t is Cell or t is Struct:
        with _m._made(d, 8, native=_m._CELL_ELEMENT_BYTES + _m._bytes(v)):
            return v._like([cp(v.a[0]) for _ in range(n)], d)
    if t is Obj or t is ObjArr:
        cd = _m._cd()
        one = v if t is Obj else v.a[0]
        _m._refuse_huge(d, 8)
        cd._admit_objects(n * cd._object_bytes(one), n, v.cls)
        return cd.objs(v.cls, [cp(one) for _ in range(n)], d)
    if isinstance(v, ValueObj) and hasattr(v, "a") and hasattr(v, "_like") and hasattr(v, "shape"):
        with _m._made(d, 8):
            items = np.repeat(v.a[:1], n, axis=0) if type(v.a) is np.ndarray else [v.a[0]] * n
            return v._like(items, d)
    raise _no("an array of %s values is" % class_(v))


def _user_class(name):
    """the classdef class of that name, or None"""
    if not name:
        return None
    try:
        f = _m.fnf(name)
    except _m.MatlabError as e:
        if e.identifier != "MATLAB:UndefinedFunction":
            raise
        return None
    return _m._CD_CTORS.get(f) if type(f) is _m.Builtin else None


def _own_method(cd):
    for n in ("createArray", "createArrayLike"):
        if n in cd.methods:
            raise _no("a class's own %s method (class '%s') is" % (n, cd.name))


def _default(cls, proto):
    """the element a class fills an array's gaps with; proto: a value of the class, whose Format it takes, or _NONE"""
    if cls in _NUMERIC:
        return _m._convert(0.0, cls)
    if cls == "char":
        return Char(np.zeros((1, 1)))
    if cls == "string":
        return Str(None)
    if cls == "cell":
        return Cell([_m._empty_double()], (1, 1))
    if cls == "struct" and proto is _NONE:
        return Struct([{}], (1, 1), [])
    if cls == "datetime":
        return _m._B["NaT"].call(1, []) if proto is _NONE else proto._like([float("nan")], (1, 1))
    if cls == "duration":
        return _m._B["duration"].call(1, [0.0, 0.0, 0.0]) if proto is _NONE else proto._like([0.0], (1, 1))
    if cls == "calendarDuration":
        raise _no("the default value of calendarDuration (give a FillValue) is")
    raise _no("Like with a %s prototype is" % cls if proto is not _NONE else "the class '%s' is" % cls)


def _converted(v, cls, proto):
    """the scalar fill value v as the class cls; proto as in _default"""
    c = class_(v)
    if c == cls:
        if cls == "datetime" and proto is not _NONE and not _m._B["isnat"].call(1, [v]):
            v = proto.convert(v)
        return v if proto is _NONE or not isinstance(v, ValueObj) else proto._like(v.a[:1], (1, 1))
    if type(v) is _m.Missing and cls in ("double", "single", "string", "datetime", "duration"):
        # (NaN, <missing> or NaT: missing's page)
        return _m._missing_as(v, _default(cls, proto))
    text = type(v) is Str or type(v) is Char
    if cls in _NUMERIC and (_isnumlike(v) or type(v) is Str and cls in ("double", "single")):
        return _m._convert(_m._sp.full(v) if type(v) is Sparse else v, cls)
    if cls == "char" and (type(v) is Str or _isnumlike(v)) and not _complex(v):
        r = _m._B["char"].call(1, [_m._sp.full(v) if type(v) is Sparse else v])
        if _numel(r) != 1:
            raise _err("createArray: FillValue must be a scalar: as char, it has %d elements." % _numel(r))
        return r
    if cls == "string" and (_isnumlike(v) and type(v) is not Sparse or isinstance(v, ValueObj)):
        r = _m._B["string"].call(1, [v])
        if type(r) is Str:
            return r
    if cls in ("datetime", "duration") and text:
        r = _m._B[cls].call(1, [v]) if proto is _NONE or cls != "datetime" else proto.convert(v)
        return r if proto is _NONE else proto._like(r.a[:1], (1, 1))
    raise _no("a FillValue of class %s for an array of class %s is" % (c, cls))


def _scalar_fill(v):
    if _m._iscallable(v) or isinstance(v, _m.HandleObj) or type(v) is _m.HandleArr or type(v) is _m.MException:
        raise _no("a FillValue of class %s is" % class_(v))
    if _numel(v) != 1:
        raise _err("createArray: FillValue must be a scalar.")
    return v


@bs("createArray", sparse=True)
def createArray_(*args):
    """an array of the given size, of a class or like a prototype, filled with the class's default or a given value"""
    sizes, cls, like, fill = _parsed(args)
    d = _size(sizes)
    if fill is not _NONE:
        _scalar_fill(fill)
    if cls is None and like is _NONE:
        if fill is _NONE:
            return _numbers(d, 0.0, False)
        if type(fill) in (Obj, ObjArr):
            _own_method(fill.cls)
        return _repeated(d, fill)
    cd = None
    if like is _NONE:
        if cls not in _m._VALUE_CLASSES:
            cd = _user_class(cls)
            if cd is None:
                raise _err("createArray: the class '%s' isn't known to Sagebrush." % cls)
        elif cls in ("function_handle", "MException", "containers.Map"):
            raise _no("an array of class '%s' is" % cls)
        if type(fill) is Sparse:
            raise _no("a sparse FillValue without a sparse Like is")
    else:
        cls = class_(like)
        cd = like.cls if type(like) in (Obj, ObjArr) else None
    if cd is not None:
        _own_method(cd)
        c = _m._cd()
        if fill is _NONE:
            # (an empty array has no element to make)
            return _repeated(d, c.default_object(cd)) if _m._prod(d) else ObjArr(cd, [], d)
        return _repeated(d, fill if type(fill) in (Obj, ObjArr) and fill.cls is cd else c._converted(cd, fill))
    if cls == "struct" and like is not _NONE:
        # (whether the elements keep the prototype's fields isn't said)
        raise _no("Like with a struct prototype is")
    if type(like) is Sparse:
        v = _NONE if fill is _NONE else _converted(_m._sp.full(fill) if type(fill) is Sparse else fill, cls, like)
        return _sparse(d, cls, v, _complex(like) or v is not _NONE and _complex(v))
    if type(fill) is Sparse:
        fill = _m._sp.full(fill)
    v = _default(cls, like) if fill is _NONE else _converted(fill, cls, like)
    if _isnumlike(v):
        return _numbers(d, v, like is not _NONE and _complex(like))
    return _repeated(d, v)
