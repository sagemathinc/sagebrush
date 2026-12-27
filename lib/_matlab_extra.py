"""MATLAB's built-ins that MATLAB mode's start does not need, for lib/_matlab.py: fread and fwrite, containers.Map
and its functions (keys, values, isKey, remove), sinpi, cospi, reallog, realsqrt, num2hex, bsxfun, compose,
readmatrix, substruct, subsref and subsasgn.  Loaded lazily: lib/_matlab.py registers each name as a stub that imports this module the first time
one of them is called, so it is in the lazy matlab-more chunk (web/lib-chunks.mts); importing it registers the
real built-ins over the stubs.  The containers.Map object itself (MapObj) stays in lib/_matlab.py, where
indexing, display and size reach it.
"""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import (Builtin, Cell, Char, MapObj, MatlabError, NOVAL, Str, StrArr, _B, _MAP_KEYTYPES,
    _MAP_VALUETYPES, _arr, _bi, _box, _box1, _bs, _dims, _err, _farr, _files, _finish, _int_arg, _isnumlike, _istext,
    _numel, _scalar, _text, class_, cp)
from _matlab_data import _cls, _md, _out

# ------------------------------------------------------------------ fread, fwrite

# (fread's and fwrite's precisions: the struct code, the element's bytes, and the class a '*' keeps)
_PRECISIONS = {
    "uint8": ("B", 1, "uint8"), "uchar": ("B", 1, "uint8"), "unsigned char": ("B", 1, "uint8"),
    "int8": ("b", 1, "int8"), "schar": ("b", 1, "int8"), "signed char": ("b", 1, "int8"), "integer*1": ("b", 1, "int8"),
    "uint16": ("H", 2, "uint16"), "ushort": ("H", 2, "uint16"), "int16": ("h", 2, "int16"), "short": ("h", 2, "int16"),
    "integer*2": ("h", 2, "int16"),
    "uint32": ("I", 4, "uint32"), "uint": ("I", 4, "uint32"), "ulong": ("I", 4, "uint32"),
    "int32": ("i", 4, "int32"), "int": ("i", 4, "int32"), "long": ("i", 4, "int32"), "integer*4": ("i", 4, "int32"),
    "uint64": ("Q", 8, "uint64"), "int64": ("q", 8, "int64"), "integer*8": ("q", 8, "int64"),
    "single": ("f", 4, "single"), "float32": ("f", 4, "single"), "float": ("f", 4, "single"), "real*4": ("f", 4, "single"),
    "double": ("d", 8, "double"), "float64": ("d", 8, "double"), "real*8": ("d", 8, "double"),
    "char": ("B", 1, "char"), "char*1": ("B", 1, "char*1"),
}


def _machine(h, machinefmt, err):
    """a read's or write's byte order and whether long is 64 bits: the file's own (fopen's machine format) unless the
    call gives one; 'a' and 's' are the 64-bit-long little- and big-endian formats (MATLAB's fopen page)"""
    if machinefmt is None:
        return h.big, h.l64
    fmt = _text(machinefmt).lower()
    if fmt not in ("n", "native", "l", "ieee-le", "a", "ieee-le.l64", "b", "ieee-be", "s", "ieee-be.l64"):
        raise _err("Invalid machine format.", err)
    return fmt in ("b", "ieee-be", "s", "ieee-be.l64"), fmt in ("a", "s", "ieee-le.l64", "ieee-be.l64")


def _precision(p, default="uint8", l64=False):
    """a precision's (struct code, bytes, input class, output class): 'int16' reads int16 into double, '*int16' keeps
    int16, 'int16=>single' converts to single (MATLAB's fread page)"""
    t = (_text(p) if p is not None and not (_isnumlike(p) and _numel(p) == 0) else default).strip().lower()
    keep = t.startswith("*")
    t = t.lstrip("*").strip()
    out = None
    if "=>" in t:
        t, out = [u.strip() for u in t.split("=>", 1)]
    if t not in _PRECISIONS or (out is not None and out not in _PRECISIONS):
        raise _err("Invalid precision.", "MATLAB:fread:InvalidPrecision")
    code, size, cls = _PRECISIONS[t]
    # (char*1 is one byte per value, a char out of it; char is one character in the file's encoding)
    if l64 and t in ("long", "ulong"):
        code, size, cls = ("q", 8, "int64") if t == "long" else ("Q", 8, "uint64")
    if out is not None:
        ocls = _PRECISIONS[out][2]
    elif keep:
        ocls = cls
    else:
        ocls = "double"
    return code, size, cls, ("char" if ocls == "char*1" else ocls)


@_bi("fread")
def fread_(nargout, fid, size=None, precision=None, skip=None, machinefmt=None):
    """[A, count] = fread(fid, sizeA, precision, skip, machinefmt): binary data, read in column order. sizeA is Inf (a
    column of everything left, the default), n, [m n], or [m Inf]; a partial last column is padded with zeros"""
    h = _files.get(int(_scalar(fid)))
    if h is None:
        raise _err("Invalid file identifier.  Use fopen to generate a valid file identifier.", "MATLAB:FileIO:InvalidFid")
    import struct
    # (sizeA and skip can each be omitted: a leading precision and a trailing machine format are text)
    if _istext(size):
        if machinefmt is not None:
            raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
        size, precision, skip, machinefmt = None, size, precision, skip
    if _istext(skip) and machinefmt is None:
        skip, machinefmt = None, skip
    big, l64 = _machine(h, machinefmt, "MATLAB:fread:InvalidMachineFormat")
    code, nbytes, cls, ocls = _precision(precision, l64=l64)
    gap = 0 if skip is None or _numel(skip) == 0 else _int_arg(skip)
    if gap < 0:
        raise _err("fread: the number of bytes to skip must be nonnegative.")
    shape = None
    if size is None:
        want = None
    else:
        sz = [float(v) for v in _farr(size).reshape(-1)]
        if len(sz) == 1:
            want = None if sz[0] == _math.inf else int(sz[0])
        elif len(sz) == 2 and sz[0] != _math.inf:
            shape = (int(sz[0]), None if sz[1] == _math.inf else int(sz[1]))
            want = None if shape[1] is None else shape[0] * shape[1]
        else:
            raise _err("Invalid size argument.", "MATLAB:fread:InvalidSize")
    raw = h.fh.raw
    vals = []
    # (a single read as a single: its bits as they are, kept apart from the doubles below, which would set a signaling
    # NaN's quiet bit, Codex train review on #12160)
    keep32 = code == "f" and ocls == "single"
    bits32 = []
    if cls == "char":
        # (characters in the file's encoding: as many as asked for, a skip after each whole character)
        while want is None or len(vals) < want:
            c = h.fh.readchar()
            if not c:
                break
            vals.extend(ord(ch) for ch in c)
            if gap:
                raw.seek(gap, 1)
        want = len(vals) if want is None else want
    while want is None or len(vals) < want:
        b = raw.read(nbytes)
        if len(b) < nbytes:
            h.fh.eof = True
            break
        vals.append(struct.unpack((">" if big else "<") + code, b)[0])
        if keep32:
            bits32.append(struct.unpack((">" if big else "<") + "I", b)[0])
        if gap:
            raw.seek(gap, 1)
    count = float(len(vals))
    # (stored as every array here is, MATLAB's transpose: a column of n is (1, n), an m-by-c matrix (c, m))
    if shape is not None:
        m = shape[0]
        cols = -(-len(vals) // m) if m else 0
        if shape[1] is not None:
            cols = min(cols, shape[1])
        vals = vals + [0] * (m * cols - len(vals))
        A = np.array(vals, dtype=np.float64).reshape((cols, m))
    elif vals:
        A = np.array(vals, dtype=np.float64).reshape((1, -1))
    else:
        A = np.zeros((0, 0))
    A = np.ascontiguousarray(A)
    if keep32 and A.size:
        A = np.ascontiguousarray(np.frombuffer(struct.pack("<%dI" % A.size, *(bits32 + [0] * (A.size - len(bits32)))), "<f4").reshape(A.shape))
    if ocls == "char":
        out = Char(A)
    elif ocls == "double":
        out = _box(A)
    else:
        out = _finish(A, ocls)
    return out if nargout <= 1 else [out, count]


@_bi("fwrite")
def fwrite_(nargout, fid, A, precision=None, skip=None, machinefmt=None):
    """count = fwrite(fid, A, precision, skip, machinefmt): A's elements in column order, uint8 by default; an
    integer precision rounds and saturates, as MATLAB's does"""
    h = _files.get(int(_scalar(fid)))
    if h is None:
        raise _err("Invalid file identifier.  Use fopen to generate a valid file identifier.", "MATLAB:FileIO:InvalidFid")
    import struct
    if _istext(skip) and machinefmt is None:
        # (fwrite(fid, A, precision, machinefmt): the skip may be left out)
        skip, machinefmt = None, skip
    big, l64 = _machine(h, machinefmt, "MATLAB:fwrite:InvalidMachineFormat")
    code, nbytes, cls, _o = _precision(precision, l64=l64)
    gap = 0 if skip is None or _numel(skip) == 0 else _int_arg(skip)
    if type(A) is Char or type(A) is Str:
        # (a char array's characters in column order: its storage's own order, as every array here is stored
        # transposed; a string's as the character vector's.  Each is a whole number, and a character past 65535 is two
        # code units, as in MATLAB)
        vals = []
        for v in _farr(Char(A.s) if type(A) is Str else A).reshape(-1).tolist():
            c = min(max(int(v), 0), 0x10FFFF) if v == v else 0
            vals += [float(c)] if c < 0x10000 else [float(0xD800 + (c - 0x10000 >> 10)), float(0xDC00 + (c - 0x10000 & 0x3FF))]
    else:
        # (column order: the storage's own order (the transpose of MATLAB's), as fread reads it back)
        vals = [float(v) for v in _farr(A, "fwrite").reshape(-1)]
    raw = h.fh.raw
    if cls == "char":
        # (characters, in the encoding fopen was given: their number of bytes depends on it, as fread's char does)
        if any(not 0 <= v <= 65535 or v != int(v) for v in vals):
            # (before anything is written)
            raise _err("fwrite: the precision 'char' takes text or whole numbers from 0 to 65535 in Sagebrush.")
        i = 0
        while i < len(vals):
            c = chr(int(vals[i]))
            i += 1
            if "\ud800" <= c <= "\udbff" and i < len(vals) and 0xDC00 <= vals[i] <= 0xDFFF:
                # (a character of two code units)
                c = chr(0x10000 + ((ord(c) - 0xD800) << 10) + int(vals[i]) - 0xDC00)
                i += 1
            if gap:
                raw.seek(gap, 1)
            h.fh.write(c)
        return float(len(vals)) if nargout >= 1 else NOVAL
    for v in vals:
        if code in "fd":
            b = struct.pack((">" if big else "<") + code, v)
        else:
            lo, hi = {"B": (0, 255), "b": (-128, 127), "H": (0, 65535), "h": (-32768, 32767), "I": (0, 4294967295),
                      "i": (-2147483648, 2147483647), "Q": (0, 2 ** 64 - 1), "q": (-2 ** 63, 2 ** 63 - 1)}[code]
            n = 0 if v != v else min(max(_math.trunc(v) + _math.trunc(2 * (v - _math.trunc(v))), lo), hi) if abs(v) != _math.inf else (hi if v > 0 else lo)
            b = struct.pack((">" if big else "<") + code, n)
        if gap:
            raw.seek(gap, 1)
        raw.write(b)
    return float(len(vals)) if nargout >= 1 else NOVAL


# ------------------------------------------------------------------ containers.Map

def _map_items(arg):
    """containers.Map's keys or values argument as a list: a cell array's elements, a char vector or a string as one,
    a numeric array's elements"""
    if type(arg) is Cell:
        return list(arg.a)
    if type(arg) is Char or type(arg) is Str:
        return [arg]
    if type(arg) is StrArr:
        return [Str(x) for x in arg.a]
    if _isnumlike(arg):
        A = _arr(arg)
        if A.size == 1 and A.dtype.kind == "c":
            # (one value, as given: complex(1, 0) stays complex, though an element of a larger array would be real)
            return [arg]
        return [_box1(x, A) if A.dtype.kind != "f" else float(x) for x in A.reshape(-1)] if A.ndim else [arg]
    raise _err("containers.Map: the keys and values must be cell arrays, text or numeric arrays.")


def _map_new(nargout, *args):
    """containers.Map(), containers.Map('KeyType', kt, 'ValueType', vt), containers.Map(keys, values) and
    containers.Map(keys, values, 'UniformValues', tf)"""
    args = list(args)
    opts = {}
    while len(args) >= 2 and _istext(args[-2]) and _text(args[-2]).lower() in ("keytype", "valuetype", "uniformvalues"):
        opts[_text(args[-2]).lower()] = args[-1]
        args = args[:-2]
    if len(args) not in (0, 2):
        raise _err("containers.Map: the arguments are (keys, values) and the options 'KeyType', 'ValueType' and 'UniformValues'.")
    kt = _text(opts["keytype"]) if "keytype" in opts else None
    vt = _text(opts["valuetype"]) if "valuetype" in opts else None
    if kt is not None and kt not in _MAP_KEYTYPES:
        raise _err("Specified KeyType is not valid.", "MATLAB:Containers:Map:UnsupportedKeyType")
    if vt is not None and vt not in _MAP_VALUETYPES:
        raise _err("Specified ValueType is not valid.", "MATLAB:Containers:Map:UnsupportedValueType")
    if not args:
        return MapObj(kt or "char", vt or "any")
    ks, vs = _map_items(args[0]), _map_items(args[1])
    if len(ks) != len(vs):
        raise _err("The number of keys and values must be the same.", "MATLAB:Containers:Map:KeyValueMismatch")
    if kt is None:
        # (a numeric array's keys have its class)
        kt = "char" if all(_istext(k) for k in ks) else (class_(args[0] if type(args[0]) is not Cell else ks[0]) if ks and class_(ks[0]) in _MAP_KEYTYPES else "double")
    if vt is None:
        uniform = "uniformvalues" not in opts or bool(_scalar(opts["uniformvalues"]))
        if type(args[1]) is not Cell and _isnumlike(args[1]) and not _istext(args[1]):
            vt = class_(args[1]) if class_(args[1]) in _MAP_VALUETYPES else "any"
        elif uniform and vs and all(type(v) is Char and len(_dims(v)) == 2 and _dims(v)[0] <= 1 for v in vs):
            vt = "char"
        elif uniform and vs and all(_isnumlike(v) and not _istext(v) and _numel(v) == 1 and class_(v) == class_(vs[0]) for v in vs) \
                and class_(vs[0]) in _MAP_VALUETYPES:
            vt = class_(vs[0])
        else:
            vt = "any"
    m = MapObj(kt, vt)
    for k, v in zip(ks, vs):
        m.put(k, v)
    return m


_B["containers.Map"] = Builtin(_map_new, "containers.Map")


def _map_keylist(m, ks):
    return _map_items(ks) if type(ks) is Cell else [ks]


@_bs("keys")
def keys_(m):
    if not isinstance(m, MapObj):
        raise _err("Undefined function 'keys' for input arguments of type '%s'." % class_(m), "MATLAB:UndefinedFunction")
    ks = m.ordered()
    return Cell([m.keyval(k) for k in ks], (1, len(ks)))


@_bs("values")
def values_(m, ks=None):
    if not isinstance(m, MapObj):
        raise _err("Undefined function 'values' for input arguments of type '%s'." % class_(m), "MATLAB:UndefinedFunction")
    if ks is None:
        order = m.ordered()
        return Cell([cp(m.d[k]) for k in order], (1, len(order)))
    if type(ks) is not Cell:
        raise _err("Specified key type does not match the type expected for this container.", "MATLAB:Containers:TypeMismatch")
    return Cell([m.get(k) for k in ks.a], ks.shape)


@_bs("isKey")
def iskey_(m, ks):
    if not isinstance(m, MapObj):
        raise _err("Undefined function 'isKey' for input arguments of type '%s'." % class_(m), "MATLAB:UndefinedFunction")
    def has(k):
        try:
            return m.key(k) in m.d
        except MatlabError:
            return False
    if type(ks) is Cell:
        return _finish(np.array([has(k) for k in ks.a], dtype=bool).reshape(tuple(reversed(ks.shape))), "logical")
    return has(ks)


@_bs("remove")
def remove_(m, ks):
    if not isinstance(m, MapObj):
        raise _err("Undefined function 'remove' for input arguments of type '%s'." % class_(m), "MATLAB:UndefinedFunction")
    # (a key that is not there is passed over: remove(m, 'zz') is no error, observed MATLAB R2026b, 2026-11-21)
    for k in _map_keylist(m, ks):
        m.d.pop(m.key(k), None)
    return m


# ------------------------------------------------------------------ substruct, subsref, subsasgn

def _subs_text(v):
    """a character vector's or a string scalar's text, or None for anything else"""
    if type(v) is Str:
        return v.s
    return _text(v) if type(v) is Char and _numel(v) and len(_dims(v)) == 2 and _dims(v)[0] == 1 else None


def _subs_level(kind, subs, fname):
    """one level of indexing: ("p" or "b", its arguments) or ("f", a field's name)"""
    kind = _subs_text(kind)
    if kind == ".":
        name = _subs_text(subs)
        if name is None:
            raise _err(fname + ": the subscript of '.' must be a name: a character vector or a string scalar.")
        return "f", name
    if kind not in ("()", "{}"):
        raise _err(fname + ": the type of indexing must be '()', '{}' or '.'.")
    if type(subs) is not Cell:
        raise _err(fname + ": the subscripts of '%s' must be in a cell array." % kind)
    return "p" if kind == "()" else "b", list(subs.a)


@_bs("substruct")
def substruct_(*args):
    """S = substruct(type1, subs1, ...): the structure array that describes levels of indexing"""
    if not args or len(args) % 2:
        raise _err("substruct: the arguments must be pairs, a type of indexing and its subscripts.")
    for kind, subs in zip(args[::2], args[1::2]):
        _subs_level(kind, subs, "substruct")
    return _m.Struct([{"type": cp(t), "subs": cp(v)} for t, v in zip(args[::2], args[1::2])], (1, len(args) // 2), ["type", "subs"])


def _subs_path(S, fname):
    if type(S) is not _m.Struct or set(S.fields) != {"type", "subs"} or not S.a:
        raise _err(fname + ": the second argument must be a structure with the fields type and subs, as substruct makes it.")
    return [_subs_level(e["type"], e["subs"], fname) for e in S.a]


@_bi("subsref")
def subsref_(nargout, A, S):
    """B = subsref(A, S): A indexed as S says, A{1}.f(2) for a structure array of three levels"""
    path = _subs_path(S, "subsref")
    n = len(path)
    for k, (kind, arg) in enumerate(path):
        last = k == n - 1
        if kind == "p":
            A = _m.paren(A, arg, nargout if last else 1)
            if last:
                return [cp(x) for x in A] if type(A) is list else cp(A)
        elif not last:
            # (x.name(args): a method uncalled, which the arguments call)
            A = _m.brace_b(A, arg) if kind == "b" else _m.mfield(A, arg) if path[k + 1][0] == "p" else _m.field_b(A, arg)
        elif kind == "f" and _m._is_method(A, arg):
            # (a method, called once, with the whole array)
            r = _m.field_n(A, arg, nargout)
            return [cp(x) for x in r] if type(r) is list else cp(r)
        elif nargout > 1:
            vals = _m.brace_cs(A, arg) if kind == "b" else _m.field_cs(A, arg)
            return [cp(x) for x in vals[:nargout]] + [NOVAL] * (nargout - len(vals))
        else:
            return cp(_m.brace(A, arg) if kind == "b" else _m.field(A, arg))


@_bs("subsasgn")
def subsasgn_(A, S, B):
    """C = subsasgn(A, S, B): A after B is assigned to the part that S says"""
    path = _subs_path(S, "subsasgn")
    if path[-1][0] == "p" and _m._isempty_double(B):
        raise _err("subsasgn: [] assigned to elements in parentheses is not supported in Sagebrush; delete them with A(index) = [].")
    return _m.assign(cp(A), path, cp(B))


# ------------------------------------------------------------------ sinpi, cospi, reallog, realsqrt

def _real_float(x, fname):
    """x as a real float array in MATLAB's axis order, for the real-only elementary functions"""
    if _istext(x) or not _m._isnumlike(x):
        raise _err("%s: the input must be numeric." % fname)
    M = _md(x)
    if np.iscomplexobj(M):
        raise _err("%s: complex values are not supported in Sagebrush." % fname)
    # (in double, rounded once at the end for a single: sinpi(single(1/3)) is single(sinpi(1/3)), as MATLAB gives it)
    return np.asarray(M, dtype=np.float64)


def _pi_reduce(M):
    """x reduced exactly to r in [-1, 1] with x = r + 2k (fmod is exact): sin(pi x) = sin(pi r), cos(pi x) = cos(pi r)"""
    r = _m._fmod(M, 2.0)
    r = np.where(r > 1, r - 2, np.where(r < -1, r + 2, r))
    return r


# sin(pi t) and cos(pi t) for |t| <= 1/4, correctly rounded: pi t formed in double-double (Dekker, "A floating-point
# technique for extending the available precision", 1971: the exact product by Veltkamp's split), then the Taylor
# series of sin and cos in double-double to about 1e-30, so that the one rounding is the last (Muller et al.,
# Handbook of Floating-Point Arithmetic, ch. 14)
_PI_DD = (3.141592653589793, 1.2246467991473532e-16)
# ((-1)^k / (2k+1)!, (-1)^k / (2k)!) as double-double pairs, k = 0..14 (|pi t| <= pi / 4: the last terms are below 1e-32)
_SIN_DD = ((1.0, 0.0), (-0.16666666666666666, -9.25185853854297e-18), (0.008333333333333333, 1.1564823173178714e-19),
           (-0.0001984126984126984, -1.7209558293420705e-22), (2.7557319223985893e-06, -1.858393274046472e-22),
           (-2.505210838544172e-08, 1.448814070935912e-24), (1.6059043836821613e-10, 1.2585294588752098e-26),
           (-7.647163731819816e-13, -7.03872877733453e-30), (2.8114572543455206e-15, 1.6508842730861433e-31),
           (-8.22063524662433e-18, -2.2141894119604265e-34), (1.9572941063391263e-20, -1.3643503830087908e-36),
           (-3.868170170630684e-23, 8.843177655482344e-40), (6.446950284384474e-26, -1.9330404233703465e-42),
           (-9.183689863795546e-29, -1.4303150396787322e-45), (1.1309962886447716e-31, 1.0498015412959506e-47))
_COS_DD = ((1.0, 0.0), (-0.5, 0.0), (0.041666666666666664, 2.3129646346357427e-18),
           (-0.001388888888888889, 5.300543954373577e-20), (2.48015873015873e-05, 2.1511947866775882e-23),
           (-2.755731922398589e-07, -2.3767714622250297e-23), (2.08767569878681e-09, -1.20734505911326e-25),
           (-1.1470745597729725e-11, -2.0655512752830745e-28), (4.779477332387385e-14, 4.399205485834081e-31),
           (-1.5619206968586225e-16, -1.1910679660273754e-32), (4.110317623312165e-19, 1.4412973378659527e-36),
           (-8.896791392450574e-22, 7.911402614872376e-38), (1.6117375710961184e-24, -3.6846573564509766e-41),
           (-2.4795962632247976e-27, 1.2953730964765229e-43), (3.279889237069838e-30, 1.5117542744029879e-46))


def _two_sum(a, b):
    s = a + b
    v = s - a
    return s, (a - (s - v)) + (b - v)


def _two_prod(a, b):
    """a b = p + e exactly (Veltkamp's split; |a|, |b| <= 4 here, so nothing overflows or underflows)"""
    p = a * b
    c = 134217729.0 * a
    ah = c - (c - a)
    al = a - ah
    c = 134217729.0 * b
    bh = c - (c - b)
    bl = b - bh
    return p, ((ah * bh - p) + ah * bl + al * bh) + al * bl


def _dd_mul(ah, al, bh, bl):
    p, e = _two_prod(ah, bh)
    e = e + (ah * bl + al * bh)
    s = p + e
    return s, e - (s - p)


def _dd_add(ah, al, bh, bl):
    s, e = _two_sum(ah, bh)
    e = e + (al + bl)
    t = s + e
    return t, e - (t - s)


def _dd_series(zh, zl, coef):
    """sum coef[k] z^k by Horner's rule in double-double"""
    h, l = coef[-1]
    for ch, cl in coef[-2::-1]:
        h, l = _dd_mul(h, l, zh, zl)
        h, l = _dd_add(h, l, ch, cl)
    return h, l


def _sincospi_small(t):
    """(sin(pi t), cos(pi t)) for an array t with |t| <= 1/4, each correctly rounded but for the rare halfway case
    closer than about 1e-30; a tiny t (below 2^-500) is scaled by 2^600 first, so the split stays exact"""
    tiny = np.abs(t) < 2.0 ** -500
    u = np.where(tiny, t * 2.0 ** 600, t)
    yh, yl = _two_prod(u, np.full(np.shape(u), _PI_DD[0]))
    yh, yl = _two_sum(yh, yl + u * _PI_DD[1])
    zh, zl = _dd_mul(yh, yl, yh, yl)
    sh, sl = _dd_series(zh, zl, _SIN_DD)
    sh, sl = _dd_mul(sh, sl, yh, yl)
    ch, cl = _dd_series(zh, zl, _COS_DD)
    # (scaled back by 2^-600: exact for a normal result; for a subnormal one, yh's rounding is the only rounding
    # unless the residual (the part of yh it dropped, which is exact, plus yl) passes half the subnormal ulp, 2^-1075:
    # then one ulp, 2^-1074, toward it)
    r1 = yh * 2.0 ** -600
    t = (yh - r1 * 2.0 ** 600) + yl
    sub = np.abs(r1) <= 2.0 ** -1022
    r1 = np.where(sub & (t > 2.0 ** -475), r1 + 5e-324, np.where(sub & (t < -(2.0 ** -475)), r1 - 5e-324, r1))
    s = np.where(tiny, r1, sh + sl)
    c = np.where(tiny, 1.0, ch + cl)
    return s, c


@_bs("sinpi")
def sinpi_(x):
    """sin(pi*x), exact at the integers (a zero of x's sign: sinpi(-0) is -0, MATLAB's) and the half-integers (+-1),
    and correctly rounded in double in between (sinpi(0.25) == sqrt(2)/2); MATLAB's results can differ from these by
    one ulp"""
    M = _real_float(x, "sinpi")
    with np.errstate(invalid="ignore", over="ignore"):
        r = _pi_reduce(M)
        a = np.abs(r)
        # (the reductions a - 1/2 and 1 - a are exact, by Sterbenz's lemma)
        lo, mid = a <= 0.25, a <= 0.75
        t = np.where(lo, a, np.where(mid, a - 0.5, 1 - a))
        sn, cs = _sincospi_small(np.where(np.isfinite(t), t, 0.0))
        s = np.where(lo, sn, np.where(mid, cs, sn))
        s = np.where(np.isfinite(r), np.copysign(s, r), np.nan)
    return _out(s, _cls(x))


@_bs("cospi")
def cospi_(x):
    """cos(pi*x), exact at the integers (+-1) and the half-integers (+0), and correctly rounded in double in between;
    MATLAB's results can differ from these by one ulp"""
    M = _real_float(x, "cospi")
    with np.errstate(invalid="ignore", over="ignore"):
        r = _pi_reduce(M)
        a = np.abs(r)
        lo, mid = a <= 0.25, a <= 0.75
        t = np.where(lo, a, np.where(mid, 0.5 - a, 1 - a))
        sn, cs = _sincospi_small(np.where(np.isfinite(t), t, 0.0))
        c = np.where(lo, cs, np.where(mid, sn, -cs))
        c = np.where(c == 0, 0.0, c)
        c = np.where(np.isfinite(r), c, np.nan)
    return _out(c, _cls(x))


@_bs("reallog")
def reallog_(x):
    """the natural logarithm of a nonnegative real array; a negative element is MATLAB's error (its result would be
    complex)"""
    M = _real_float(x, "reallog")
    if np.any(M < 0):
        raise _err("Reallog produced complex result.", "MATLAB:reallog:complexResult")
    with np.errstate(divide="ignore", invalid="ignore"):
        return _out(np.log(M), _cls(x))


@_bs("realsqrt")
def realsqrt_(x):
    """the square root of a nonnegative real array; a negative element is MATLAB's error (its result would be complex);
    realsqrt(-0) is +0 and a complex input MATLAB's validator error, as an observed MATLAB R2026b run gives them"""
    if not _istext(x) and _m._isnumlike(x) and np.iscomplexobj(_md(x)):
        raise _err("Value must be real.", "MATLAB:validators:mustBeReal")
    M = _real_float(x, "realsqrt")
    if np.any(M < 0):
        raise _err("Realsqrt produced complex result.", "MATLAB:realsqrt:complexResult")
    with np.errstate(invalid="ignore"):
        return _out(np.where(M == 0, 0.0, np.sqrt(M)), _cls(x))


# ------------------------------------------------------------------ num2hex, bsxfun

@_bs("num2hex")
def num2hex_(x):
    """each element's IEEE 754 bits in hexadecimal, one row per element in column order: 16 digits for a double, 8
    for a single"""
    import struct
    cls = _m.class_(x)
    if cls not in ("double", "single"):
        raise _err("num2hex: the input must be of class double or single, not %s." % cls)
    M = _md(x)
    if np.iscomplexobj(M):
        raise _err("num2hex: complex values are not supported in Sagebrush.")
    if cls == "single" and _m._arr(x).dtype == np.float32:
        # (a single's elements as stored: through a double, a signaling NaN's quiet bit would be set, Codex train
        # review on #12160)
        M = np.transpose(_m._arr(x))
    flat = np.transpose(M).reshape(-1)
    vals = [float(v) for v in flat]
    # (each element's bits as stored: a NaN's payload and signaling bit are kept only there, a Python float may quiet
    # it, Codex round 1 on #9253)
    nb = 4 if cls == "single" else 8
    blob = np.ascontiguousarray(flat, dtype=np.float32 if cls == "single" else np.float64).tobytes()
    raw = struct.unpack("<%d%s" % (len(blob) // nb, "I" if nb == 4 else "Q"), blob)
    neg = [bool(b) for b in np.signbit(flat)]
    # (MATLAB's NaN has its sign bit set: num2hex(NaN) is fff8000000000000 and num2hex(-NaN) 7ff8000000000000, observed
    # MATLAB R2026b, 2026-11-21, the reverse of this runtime's, so a NaN's sign bit is the reverse of its sign here;
    # the sign is read from the array, which keeps it, not from the Python float)
    def bits(v, sign, fmt):
        if v != v and _m._nan_payload(v, fmt == ">f"):
            # (a NaN with a payload, read from a file or made by typecast: its bits as they are, sign included)
            return None
        b = bytearray(struct.pack(fmt, abs(v) if v != v else v))
        if v != v and not sign:
            b[0] |= 0x80
        return bytes(b).hex()
    # (whether a NaN carries a payload is read from its stored word, never from a converted float, which may come back
    # as the default NaN on a later call: TESTS on #9253, repeated num2hex of a fread single)
    quiet = 0x7FC00000 if nb == 4 else 0x7FF8000000000000
    mag = 0x7FFFFFFF if nb == 4 else 0x7FFFFFFFFFFFFFFF
    rows = [("%08x" if nb == 4 else "%016x") % int(w) if v != v and (int(w) & mag) != quiet
            else bits(v, n, ">f" if cls == "single" else ">d") for v, n, w in zip(vals, neg, raw)]
    rows = [r if r is not None else ("%08x" if cls == "single" else "%016x") % int(w) for r, w in zip(rows, raw)]
    if not rows:
        # (an empty input is a 0-by-16 char, 0-by-8 for a single)
        return _m.Char(np.zeros((8 if cls == "single" else 16, 0)))
    w = len(rows[0])
    # (a char matrix, stored transposed as every array here is: its columns are the rows' characters)
    return _m.Char(np.array([[float(ord(c)) for c in r] for r in rows]).T.copy())


@_bi("bsxfun")
def bsxfun_(nargout, f, A, B):
    """bsxfun(fun, A, B): fun applied to A and B expanded along their singleton dimensions to a common size, as
    implicit expansion does; fun must work element by element, as MATLAB's page asks"""
    fh = _m._fn_arg(f)
    da, db = list(_m._dims(A)), list(_m._dims(B))
    n = max(len(da), len(db))
    da += [1] * (n - len(da))
    db += [1] * (n - len(db))
    for p, q in zip(da, db):
        if p != q and p != 1 and q != 1:
            raise _err("Non-singleton dimensions of the two input arrays must match each other.", "MATLAB:bsxfun:arrayDimensionsMustMatch")
    ra = [q if p == 1 else 1 for p, q in zip(da, db)]
    rb = [p if q == 1 else 1 for p, q in zip(da, db)]
    if type(fh) in (_m.Builtin, _m.Handle) and fh.name in _m._B and (_m._numel(A) == 1 or _m._numel(B) == 1):
        # (a scalar stays one: int8([10 20]) with 3)
        return _m._call(fh, [A, B], max(nargout, 1))
    rep = _m._B["repmat"].f
    A2 = rep(1, A, _m._box(np.array([[float(v)] for v in ra]))) if any(v != 1 for v in ra) else A
    B2 = rep(1, B, _m._box(np.array([[float(v)] for v in rb]))) if any(v != 1 for v in rb) else B
    return _m._call(fh, [A2, B2], max(nargout, 1))


# ------------------------------------------------------------------ compose

@_bs("compose")
def compose_(fmt, *arrays):
    """compose(formatSpec, A1, ..., AN): formatSpec applied to each row of the arrays' values (side by side, in column
    order), once per output column: a row with more values than conversions adds output columns, and conversions
    left without a value stay as written; compose(txt) translates the escapes. A string array for a string
    formatSpec, a cell array of character vectors otherwise (MATLAB's compose page)"""
    if not arrays and type(fmt) in (_m.StrArr, _m.Cell):
        # (text of any size: each element's escapes)
        if type(fmt) is _m.StrArr:
            return _m._strarr([None if t is None else compose_(_m.Str(t)).s for t in fmt.a], fmt.shape)
        if not all(type(e) is _m.Char for e in fmt.a):
            raise _err("compose: a cell array must hold character vectors.")
        return _m.Cell([compose_(e).a[0] for e in fmt.a], fmt.shape)
    if not _istext(fmt):
        raise _err("compose: the format must be text.")
    as_string = type(fmt) in (_m.Str, _m.StrArr)
    f = _m._escapes(_text(fmt))
    segs = _m._parse_format(f)
    specs = [s for s in segs if type(s) is not str]

    def render(vals):
        out, k = [], 0
        for s in segs:
            if type(s) is str:
                out.append(s)
            elif k < len(vals):
                out.append(_m._sprintf(s.group(0), [vals[k]]))
                k += 1
            else:
                out.append(s.group(0))
        return "".join(out)

    if not arrays:
        # (text with conversions: they, %% and \\\\ stay as written)
        texts, shape = [_m._escapes(_text(fmt), "\\") if specs else render([])], (1, 1)
    elif all(_m._dims(a)[1] == 0 for a in arrays) if all(len(_m._dims(a)) == 2 for a in arrays) else False:
        # (data with no columns: the result is as large as it, empty, as compose('%d', []) is 0-by-0)
        texts, shape = [], tuple(_m._dims(arrays[0]))
    else:
        mats = []
        for a in arrays:
            if _m.class_(a) in ("cell", "struct"):
                raise _err("compose: the data must be numeric, logical or text arrays in Sagebrush.")
            d = _m._dims(a)
            if len(d) > 2:
                raise _err("compose: the data must be matrices.")
            mats.append(a)
        rows = _m._dims(mats[0])[0]
        if any(_m._dims(a)[0] != rows for a in mats):
            raise _err("compose: the data arrays must have the same number of rows.")

        def row_vals(a, i):
            if type(a) is _m.StrArr:
                d = _m._dims(a)
                return [_m.Str(a.a[i + j * d[0]]) for j in range(d[1])]
            if type(a) is _m.Str:
                return [a]
            M = np.transpose(_m._farr(a)) if _m.class_(a) != "char" else None
            if M is None:
                return [_m.Char(r) for r in [a.rows()[i]]]
            return [float(v) if not np.iscomplexobj(M) else complex(v) for v in M[i]]

        k = max(len(specs), 1)
        lines = [sum((row_vals(a, i) for a in mats), []) for i in range(rows)]
        cols = max([1] + [-(-len(v) // k) for v in lines]) if specs else max([1] + [len(v) for v in lines])
        texts = [None] * (rows * cols)
        for i, v in enumerate(lines):
            for c in range(cols):
                texts[i + c * rows] = render(v[c * k:(c + 1) * k]) if specs else render([])
        shape = (rows, cols)
    if as_string:
        return _m._strarr(texts, shape)
    return _m.Cell([_m.Char(t) for t in texts], shape)


# ------------------------------------------------------------------ readmatrix

@_bs("readmatrix")
def readmatrix_(filename, *args):
    """readmatrix(filename, 'Delimiter', d, 'NumHeaderLines', n, 'OutputType', t): a delimited text file's numbers
    as a matrix. The delimiter (comma, tab, semicolon, bar or spaces) and the header lines (leading lines that are
    not mostly numbers) are found when not given; an empty or non-numeric field is NaN, and short rows are padded
    with NaN"""
    import os
    name = _text(filename)
    if len(args) % 2:
        raise _err("readmatrix: the options come in name, value pairs.")
    if (os.path.splitext(name)[1].lower() in (".xls", ".xlsx", ".xlsm", ".xltx", ".xltm", ".xlsb", ".ods")
            or any(_istext(a) and _text(a).lower() == "spreadsheet" for a in args[1::2])):
        from _matlab_fn import files_spreadsheet as _sheets
        return _sheets.readmatrix(name, args)
    delim, header, otype = None, None, "double"
    for k in range(0, len(args), 2):
        nm = _text(args[k]).lower() if _istext(args[k]) else ""
        val = args[k + 1]
        if nm == "delimiter":
            delim = {"comma": ",", "tab": "\t", "semi": ";", "bar": "|", "space": " "}.get(_text(val).lower(), _m._escapes(_text(val)))
        elif nm == "numheaderlines":
            header = _m._int_arg(val)
        elif nm == "outputtype":
            otype = _text(val).lower()
            if otype not in ("double", "single", "int8", "uint8", "int16", "uint16", "int32", "uint32", "int64", "uint64"):
                raise _err("readmatrix: the output type '%s' is not supported in Sagebrush." % _text(val))
        else:
            raise _err("readmatrix: the option '%s' is not supported in Sagebrush." % (_text(args[k]) if _istext(args[k]) else "?"))
    try:
        with open(name, "rb") as fh:
            text = fh.read().decode("utf-8-sig", "replace")
    except OSError:
        raise _err("Unable to find or open '%s'. Check the path and filename or file permissions." % name, "MATLAB:textio:textio:FileNotFound")
    # (NumHeaderLines counts physical lines, even blank ones, before delimiter detection)
    lines = [l for l in text.splitlines()[header:] if l.strip() or delim == "\t" and "\t" in l]

    def split(l, d):
        """the line's fields: double-quoted fields may hold the delimiter (a doubled quote is a quote in one)"""
        if d == " ":
            return l.split()
        out, cur, q, i = [], [], False, 0
        while i < len(l):
            c = l[i]
            if q:
                if c == '"' and i + 1 < len(l) and l[i + 1] == '"':
                    cur.append('"')
                    i += 1
                elif c == '"':
                    q = False
                else:
                    cur.append(c)
            elif c == '"':
                q = True
            elif c == d:
                out.append("".join(cur).strip())
                cur = []
            else:
                cur.append(c)
            i += 1
        out.append("".join(cur).strip())
        return out

    import re as _re
    NUM = _re.compile(r"^[+-]?(\d+\.?\d*|\.\d+)([eEdD][+-]?\d+)?$")

    def number(f):
        """a field as a number: a decimal (1.5, -0, 1e3) or Inf/NaN; anything else (1,5 too: no thousands separators)
        is not one, as MATLAB's readmatrix reads them"""
        t = f.strip()
        if NUM.match(t):
            return float(t.replace("d", "e").replace("D", "e"))
        low = t.lower().lstrip("+")
        if low in ("inf", "-inf", "nan", "-nan"):
            return float(low)
        return None

    if delim is None:
        best = (" ", 0)
        for d in (",", "\t", ";", "|"):
            n = sum(1 for l in lines if d in l)
            if n > best[1]:
                best = (d, n)
        delim = best[0]
    nums = lambda l: [number(f) if f else None for f in split(l, delim)]
    if header is None:
        header = 0
        for l in lines:
            v = nums(l)
            if sum(1 for x in v if x is not None) * 2 >= len(v):
                break
            header += 1
        lines = lines[header:]
    rows = [nums(l) for l in lines]
    width = max([0] + [len(r) for r in rows])
    M = np.full((len(rows), width), np.nan)
    for i, r in enumerate(rows):
        for j, x in enumerate(r):
            if x is not None:
                M[i, j] = x
    # (an integer type has no NaN: those fields are 0, as converting NaN to an integer gives)
    return _out(M if otype in ("double", "single") else np.where(np.isnan(M), 0, M), otype)


_m._lazy_loaded(__name__)
