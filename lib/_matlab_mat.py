"""load and save in MATLAB programs (lib/_matlab.py): MATLAB's .mat files
(Level 4, and Level 5 as save writes it up to -v7) and text files (-ascii),
MATLAB values in and out, without the translation to Python containers that
scipy.io makes.

The format is MathWorks' "MAT-File Format" (Level 5): a 128-byte header, then
one data element per variable, each a tag (type, size) and data padded to 8
bytes; -v7 compresses each variable with zlib (miCOMPRESSED).  Arrays are
stored column-major, which is the C order of lib/_matlab.py's arrays (their
axes are reversed), so data needs no transposing at this boundary.

Not supported: MATLAB 7.3 files (HDF5) and objects (strings, tables, ...).
Sparse matrices are read and written as sparse.
"""

import struct
import time
import zlib

import numpy as np

import _matlab as _m

miINT8, miUINT8, miINT16, miUINT16, miINT32, miUINT32, miSINGLE, miDOUBLE = 1, 2, 3, 4, 5, 6, 7, 9
miINT64, miUINT64, miMATRIX, miCOMPRESSED, miUTF8, miUTF16, miUTF32 = 12, 13, 14, 15, 16, 17, 18

_MI_FMT = {miINT8: ("b", 1), miUINT8: ("B", 1), miINT16: ("h", 2), miUINT16: ("H", 2), miINT32: ("i", 4),
           miUINT32: ("I", 4), miSINGLE: ("f", 4), miDOUBLE: ("d", 8), miINT64: ("q", 8), miUINT64: ("Q", 8)}
# array classes: (dtype, the MAT-file type of their data)
_CLASS = {6: (np.float64, miDOUBLE), 7: (np.float32, miSINGLE), 8: (np.int8, miINT8), 9: (np.uint8, miUINT8),
          10: (np.int16, miINT16), 11: (np.uint16, miUINT16), 12: (np.int32, miINT32), 13: (np.uint32, miUINT32),
          14: (np.int64, miINT64), 15: (np.uint64, miUINT64)}
_CLASS_OF = {"double": 6, "single": 7, "int8": 8, "uint8": 9, "int16": 10, "uint16": 11, "int32": 12,
             "uint32": 13, "int64": 14, "uint64": 15, "logical": 9}


class MatError(Exception):
    pass


# A .mat file is untrusted input: the most decompressed data one file may
# expand to (a small compressed element can expand without bound), and the
# most nonzeros a sparse matrix in it may reserve.
MAX_INFLATED = 1 << 28
MAX_NZMAX = 1 << 27
# the most unused row indices a saved sparse matrix holds room for
MAX_SAVED_PAD = 1 << 20
try:
    import os as _os
    MAX_INFLATED = int(_os.environ.get("SAGEBRUSH_MAT_MAX_INFLATED", MAX_INFLATED))  # (lower for tests)
except Exception:
    pass


def _inflate(payload, budget):
    """a miCOMPRESSED element's data: one complete zlib stream, nothing after it,
    at most budget bytes"""
    data = bytes(payload)
    try:
        if hasattr(zlib, "_decompress_limited"):
            out, end = zlib._decompress_limited(data, budget)
        else:  # (CPython)
            d = zlib.decompressobj()
            out = d.decompress(data, budget + 1)
            if len(out) > budget:
                raise MatError("the file's compressed data expands to more than %d bytes" % MAX_INFLATED)
            if not d.eof:
                raise MatError("a compressed variable is truncated")
            end = len(data) - len(d.unused_data)
    except zlib.error as e:
        if "more than" in str(e):
            raise MatError("the file's compressed data expands to more than %d bytes" % MAX_INFLATED)
        raise MatError("a compressed variable is corrupt (%s)" % e)
    if end != len(data):
        raise MatError("unexpected data after a compressed variable")
    return out


# ------------------------------------------------------------------ reading


class _Reader:
    def __init__(self, data, pos, end):
        self.d = data
        self.p = pos
        self.end_ = end

    def done(self):
        return self.end_ - self.p < 8

    def element(self):
        """(type, payload bytes) of the next data element"""
        if self.end_ - self.p < 8:
            raise MatError("the file ends inside a data element")
        t, n = struct.unpack_from(self.e + "II", self.d, self.p)
        if t >> 16:
            # small data element: the type in the low half, the size in the high half
            n = t >> 16
            t &= 0xFFFF
            if n > 4:
                raise MatError("a malformed small data element")
            data = self.d[self.p + 4:self.p + 4 + n]
            self.p += 8
            return t, data
        start = self.p + 8
        if n > self.end_ - start:
            raise MatError("a data element runs past the end of the file")
        data = self.d[start:start + n]
        self.p = start + n + ((-n) % 8 if t != miCOMPRESSED else 0)
        return t, data


def _numbers(t, raw, e):
    if t in (miUTF8,):
        return [ord(c) for c in bytes(raw).decode("utf-8")]
    if t == miUTF16:
        # (code units: _char_array joins surrogate pairs)
        return list(struct.unpack_from("%s%dH" % (e, len(raw) // 2), raw, 0))
    if t == miUTF32:
        return list(struct.unpack_from("%s%dI" % (e, len(raw) // 4), raw, 0))
    if t not in _MI_FMT:
        raise MatError("unknown MAT-file data type %d" % t)
    f, size = _MI_FMT[t]
    n = len(raw) // size
    return list(struct.unpack_from("%s%d%s" % (e, n, f), raw, 0))


def _units(codes):
    """characters' codes as UTF-16 code units"""
    out = []
    for c in codes:
        out += [c] if c < 0x10000 else [0xD800 + ((c - 0x10000) >> 10), 0xDC00 + ((c - 0x10000) & 0x3FF)]
    return out


def _joined(units):
    """UTF-16 code units as characters' codes"""
    out = []
    for u in units:
        if 0xDC00 <= u < 0xE000 and out and 0xD800 <= out[-1] < 0xDC00:
            out[-1] = 0x10000 + ((out[-1] - 0xD800) << 10) + (u - 0xDC00)
        else:
            out.append(u)
    return out


def _by_rows(M, f):
    """a character matrix's codes (stored transposed) with f applied to each row, padded with blanks to one length"""
    rows = [f([int(c) for c in r]) for r in M.T.tolist()]
    w = max(len(r) for r in rows)
    return np.array([[float(c) for c in r + [32] * (w - len(r))] for r in rows]).reshape((len(rows), w)).T


def _char_array(codes, dims, units_only):
    """a char array's codes as the file has them, of UTF-16 code units or characters, in its size; with units_only, code
    units, to be written again as they were"""
    size = _stored(dims)
    if len(codes) == int(np.prod(size)) and max(codes) > 0xFFFF:
        # (as SciPy writes text, in UTF-8: the size counts characters)
        return np.array([float(c) for c in codes]).reshape(size)
    units = _units(codes)
    a = np.array([float(c) for c in units]).reshape(size)
    if not units_only and a.ndim == 2 and any(0xD800 <= c < 0xE000 for c in units):
        # (a pair is one character here, along its row; a row's blanks that made up for another row's pairs, off)
        short = min(len(_joined([int(c) for c in r])) for r in a.T.tolist())
        a = _by_rows(a, _joined)
        while a.shape[0] > short and np.all(a[-1] == 32):
            a = a[:-1]
        return np.ascontiguousarray(a)
    return a


def _stored(dims):
    d = list(dims)
    while len(d) > 2 and d[-1] == 1:
        d.pop()
    return tuple(reversed(d))


def _count(r):
    """the number of data elements left in a reader (without reading them)"""
    q = _Reader(r.d, r.p, r.end_)
    q.e = r.e
    k = 0
    while not q.done():
        q.element()
        k += 1
    return k


def _matrix(payload, e, units=False):
    """a miMATRIX element's (name, value, global); with units, its char arrays as UTF-16 code units (_char_array)"""
    if len(payload) == 0:
        return "", np.zeros((0, 0)), False
    r = _Reader(payload, 0, len(payload))
    r.e = e
    t, raw = r.element()
    w, w2 = struct.unpack_from(e + "II", raw, 0)
    cls = w & 0xFF
    flags = (w >> 8) & 0xFF
    is_complex, is_global, is_logical = bool(flags & 0x08), bool(flags & 0x04), bool(flags & 0x02)
    t, raw = r.element()
    dims = [int(v) for v in _numbers(t, raw, e)]
    t, raw = r.element()
    name = bytes(raw).decode("latin1")
    n = 1
    for d in dims:
        n *= d
    if cls == 9 and is_logical and _count(r) >= 3:
        # (a logical sparse matrix as Octave writes one: class uint8, then ir, jc and pr,
        # where a full array has its data alone)
        cls = 5
    if cls in _CLASS:
        dt = _CLASS[cls][0]
        t, raw = r.element()
        re_ = np.array(_numbers(t, raw, e), dtype=np.float64 if dt in (np.float64, np.float32) else dt)
        if dt not in (np.float64, np.float32, np.int64, np.uint64):
            re_ = re_.astype(dt)
        if is_complex:
            t, raw = r.element()
            im = np.array(_numbers(t, raw, e), dtype=np.float64)
            z = np.zeros(n, dtype=np.complex128)
            z.real = re_.astype(np.float64)
            z.imag = im
            re_ = z.astype(np.complex64) if dt == np.float32 else z
        elif dt == np.float32:
            re_ = re_.astype(np.float32)
        a = re_.reshape(_stored(dims)) if n else np.zeros(_stored(dims), dtype=re_.dtype)
        if is_logical:
            a = a != 0
        if is_complex and a.dtype.kind == "c" and not np.any(a.imag):
            # (stored complex with every imaginary part zero stays complex, double or single, as complex() makes it:
            # _box would make 1 + 0i real; other complex values load as before)
            return name, a, is_global
        return name, (_m._box(a) if a.dtype.kind in "fbc" and a.dtype.itemsize in (1, 8, 16) else _m._canon(a)), is_global
    if cls == 4:  # char
        codes = []
        if not r.done():
            t, raw = r.element()
            codes = _numbers(t, raw, e)
        a = _char_array(codes, dims, units) if n else np.zeros(_stored(dims))
        return name, _m.Char(a), is_global
    if cls == 1:  # cell
        items = []
        for _ in range(n):
            t, raw = r.element()
            items.append(_matrix(raw, e, units)[1])
        return name, _m.Cell(items, dims), is_global
    if cls == 2:  # struct
        t, raw = r.element()
        flen = int(_numbers(t, raw, e)[0])
        t, raw = r.element()
        raw = bytes(raw)
        names = [raw[i:i + flen].split(b"\0")[0].decode("latin1") for i in range(0, len(raw), flen)] if flen else []
        elems = []
        for _ in range(n):
            d = {}
            for f in names:
                t, raw = r.element()
                d[f] = _matrix(raw, e, units)[1]
            elems.append(d)
        return name, _m.Struct(elems, dims, names), is_global
    if cls == 5:  # sparse: ir (nzmax row indices), jc (column starts), pr and pi (the nonzeros)
        return (name,) + (_sparse(r, e, dims, w2, is_complex, is_logical),) + (is_global,)
    raise MatError("variable '%s' is an object (class %d), which Sagebrush cannot load" % (name, cls))


def _sparse(r, e, dims, nzmax, is_complex, is_logical):
    """a sparse matrix's subelements, every invariant checked before anything
    is allocated from them (they are untrusted)"""
    import _matlab_sparse as sp
    bad = lambda what: MatError("a malformed sparse matrix: %s" % what)
    if len(dims) != 2 or dims[0] < 0 or dims[1] < 0 or dims[0] >= 2 ** 31 or dims[1] >= 2 ** 31:
        raise bad("its size")
    m, n = dims
    parts = []
    for _ in range(4 if is_complex else 3):
        if r.done():
            break
        parts.append(r.element())
    if len(parts) < 3 or (is_complex and len(parts) < 4):
        raise bad("missing data")
    (ti, ri), (tj, rj), (tr, rr) = parts[:3]
    if ti not in (miINT32, miUINT32, miINT16, miUINT16, miINT8, miUINT8) or tj not in (miINT32, miUINT32, miINT16, miUINT16, miINT8, miUINT8):
        raise bad("its index types")
    jc = np.array(_numbers(tj, rj, e), dtype=np.int64)  # (as long as the data that holds it)
    if jc.size != n + 1:
        raise bad("its column starts")
    if jc.size and (jc[0] != 0 or np.any(np.diff(jc) < 0)):
        raise bad("its column starts")
    nz = int(jc[-1])
    ir = np.array(_numbers(ti, ri, e), dtype=np.int64)
    if nz > ir.size:
        raise bad("more nonzeros than row indices")
    ir = ir[:nz]
    if nz and (np.any(ir < 0) or np.any(ir >= m)):
        raise bad("a row index out of range")
    cols = np.repeat(np.arange(n, dtype=np.int64), np.diff(jc))
    if nz > 1 and np.any((cols[1:] == cols[:-1]) & (ir[1:] <= ir[:-1])):
        raise bad("row indices out of order")
    if tr not in _MI_FMT:
        raise bad("its value type")
    re_ = _numbers(tr, rr, e)
    if len(re_) < nz:
        raise bad("fewer values than nonzeros")
    single = tr == miSINGLE
    vals = np.array(re_[:nz], dtype=np.float64)
    if is_complex:
        tm, rm = parts[3]
        if tm not in _MI_FMT:
            raise bad("its value type")
        im = _numbers(tm, rm, e)
        if len(im) < nz:
            raise bad("fewer imaginary parts than nonzeros")
        vals = _m._cplx(vals, np.array(im[:nz], dtype=np.float64))
    if is_logical:
        vals = vals != 0
    elif single:
        vals = vals.astype(np.complex64 if is_complex else np.float32)
    S = sp.make(m, n, ir, cols, vals)
    # (the declared reservation kept, whether or not the file holds room for
    # it, as Octave's files do not: it is only a number, nothing is allocated
    # for it; one beyond MAX_NZMAX is not believed)
    S.cap = int(nzmax) if nz <= nzmax <= MAX_NZMAX else nz
    return S


def _is4(data):
    """whether a MAT-file is a Level 4 one: one of its first four bytes is zero, where Level 5's text has none"""
    return len(data) >= 20 and 0 in data[:4]


class _Entry:
    """a variable of a MAT-file: its name, whether it is global, its bytes in the file, and its value on demand (so
    that one load was not asked for, an object say, stops nothing)"""
    __slots__ = ("name", "glob", "raw", "value")

    def __init__(self, name, glob, raw, value):
        self.name, self.glob, self.raw, self.value = name, glob, raw, value


def _entries4(data):
    out = []
    p = 0
    while p < len(data):
        if len(data) - p < 20:
            raise MatError("the file ends inside a variable's header")
        e = "<" if 0 <= struct.unpack_from("<i", data, p)[0] < 1000 else ">"
        mopt, m, n, imagf, namlen = struct.unpack_from(e + "5i", data, p)
        M, O, P, T = mopt // 1000, mopt // 100 % 10, mopt // 10 % 10, mopt % 10
        # (the first digit says the byte order: 0 little-endian, 1 big-endian, others are machines long gone)
        if M != (e == ">") or O or P > 5 or T > 2 or m < 0 or n < 0 or imagf not in (0, 1) or namlen < 1:
            raise MatError("not a MAT-file Sagebrush reads (a malformed Level 4 header)")
        f = "dfihHB"[P]
        size = m * n * (1 + imagf) * struct.calcsize("<" + f)
        at = p + 20 + namlen
        if size > len(data) - at:
            raise MatError("a variable runs past the end of the file")
        name = bytes(data[p + 20:at]).split(b"\0")[0].decode("latin1")
        out.append(_Entry(name, False, data[p:at + size],
                          lambda k=(at, m, n, imagf, T, e, f): _value4(data, *k)))
        p = at + size
    return out


def _value4(data, at, m, n, imagf, T, e, f):
    count = m * n
    v = np.array(struct.unpack_from("%s%d%s" % (e, count * (1 + imagf), f), data, at), dtype=np.float64)
    if T == 1:
        return _m.Char(v[:count].reshape((n, m)))
    if T == 0:
        a = v[:count].reshape((n, m))
        if imagf:
            a = _m._cplx(a, v[count:].reshape((n, m)))
            if not np.any(a.imag):
                return a
        return _m._box(a)
    # (sparse: a row, a column and a value, or a value's two parts, for each nonzero; the last row gives the size)
    import _matlab_sparse as sp
    if imagf or n not in (3, 4) or m < 1:
        raise MatError("a malformed sparse matrix: its table")
    t = v.reshape((n, m))
    rows, cols = t[0], t[1]
    if not (np.all(np.isfinite(t[:2])) and np.all(t[:2] == np.floor(t[:2]))) or not (0 <= rows[-1] < 2 ** 31 and 0 <= cols[-1] < 2 ** 31):
        raise MatError("a malformed sparse matrix: its indices")
    M, N = int(rows[-1]), int(cols[-1])
    ir, jc = rows[:-1].astype(np.int64) - 1, cols[:-1].astype(np.int64) - 1
    if ir.size and (ir.min() < 0 or ir.max() >= M or jc.min() < 0 or jc.max() >= N):
        raise MatError("a malformed sparse matrix: an index out of range")
    order = np.lexsort((ir, jc))
    ir, jc = ir[order], jc[order]
    if ir.size > 1 and np.any((jc[1:] == jc[:-1]) & (ir[1:] == ir[:-1])):
        raise MatError("a malformed sparse matrix: an element given twice")
    vals = t[2][:-1][order]
    if n == 4:
        vals = _m._cplx(vals, t[3][:-1][order])
    return sp.make(M, N, ir, jc, vals)


def _head(payload, e):
    """a miMATRIX element's (name, global) without its value"""
    if len(payload) == 0:
        return "", False
    r = _Reader(payload, 0, len(payload))
    r.e = e
    flags = struct.unpack_from(e + "I", r.element()[1], 0)[0]
    if flags & 0xFF != 17:  # (an object MATLAB keeps opaque has no size)
        r.element()
    return bytes(r.element()[1]).decode("latin1"), bool(flags >> 8 & 0x04)


def entries(data):
    """the variables of a .mat file, as _Entry's"""
    if data[:8] == b"\x89HDF\r\n\x1a\n" or data[512:520] == b"\x89HDF\r\n\x1a\n":
        raise MatError("MATLAB 7.3 files (HDF5) are not supported: save with -v7")
    if _is4(data):
        return _entries4(data)
    if len(data) < 128:
        raise MatError("not a MAT-file")
    if data[126:128] == b"IM":
        e = "<"
    elif data[126:128] == b"MI":
        e = ">"
    else:
        raise MatError("not a Level 5 MAT-file")
    r = _Reader(data, 128, len(data))
    r.e = e
    out = []
    budget = MAX_INFLATED
    while not r.done():
        start = r.p
        t, payload = r.element()
        if t == miCOMPRESSED:
            inner = _inflate(payload, budget)
            budget -= len(inner)
            ir = _Reader(inner, 0, len(inner))
            ir.e = e
            t, payload = ir.element()
            if ir.p < len(inner):
                raise MatError("a compressed variable holds more than one data element")
        if t == miMATRIX:
            name, glob = _head(payload, e)
            if name:  # (the unnamed one holds the objects' data)
                out.append(_Entry(name, glob, data[start:r.p], lambda units=False, x=payload: _matrix(x, e, units)[1]))
    return out


# ------------------------------------------------------------------ writing


def _elem(t, payload):
    payload = bytes(payload)
    n = len(payload)
    if 0 < n <= 4:
        # small data element
        return struct.pack("<HH", t, n) + payload + b"\0" * (4 - n)
    return struct.pack("<II", t, n) + payload + b"\0" * ((-n) % 8)


def _pack(fmt, values):
    return struct.pack("<%d%s" % (len(values), fmt), *values)


def _array(name, v, glob=False):
    """a miMATRIX element for a MATLAB value"""
    t = type(v)
    dims = list(_m._dims(v))
    flags = 0
    gl = 0x04 if glob else 0
    if t is _m.Str or t is _m.StrArr:
        _m.warning_("'%s' is a string: saved as a char array (strings are MATLAB objects in a MAT-file)" % name, note=True)
        v = _m.char_(v)
        t = _m.Char
        dims = list(_m._dims(v))
    head = lambda cls, fl: _elem(miUINT32, struct.pack("<II", cls | ((fl | gl) << 8), 0)) + _elem(miINT32, _pack("i", dims)) + _elem(miINT8, name.encode("latin1"))
    if t is _m.Char:
        a = v.a
        if a.size and np.max(a) > 65535:
            # (a character past U+FFFF is two UTF-16 code units, MATLAB's characters)
            if a.ndim != 2:
                raise MatError("an N-D character array with characters past U+FFFF cannot be saved")
            a = _by_rows(a, _units)
            dims = [a.shape[1], a.shape[0]]
        codes = [int(c) for c in a.reshape(-1)]
        return _elem(miMATRIX, head(4, 0) + (_elem(miUINT16, _pack("H", codes)) if codes else _elem(miUINT16, b"")))
    if t is _m.Cell:
        body = head(1, 0)
        for x in v.a:
            body += _array("", x)
        return _elem(miMATRIX, body)
    if t is _m.Struct:
        fields = list(v.fields)
        flen = max([len(f) for f in fields] + [0]) + 1
        flen = max(flen, 8)
        names = b"".join(f.encode("latin1").ljust(flen, b"\0") for f in fields)
        body = head(2, 0) + _elem(miINT32, struct.pack("<i", flen)) + _elem(miINT8, names)
        for d in v.a:
            for f in fields:
                body += _array("", d[f])
        return _elem(miMATRIX, body)
    if t is _m.Sparse:
        import _matlab_sparse as sp
        nzmax = min(sp.nzmax(v), max(MAX_NZMAX, sp.nnz(v)))
        # (room for the reservation, as MATLAB writes it, when it is modest;
        # beyond, just the row indices in use, as Octave writes them)
        pad = nzmax - v.ir.size if nzmax - v.ir.size <= MAX_SAVED_PAD else 0
        fl = (0x02 if sp.islogical(v) else 0) | (0x08 if v.pr.dtype.kind == "c" else 0)
        body = (_elem(miUINT32, struct.pack("<II", 5 | ((fl | gl) << 8), nzmax)) + _elem(miINT32, _pack("i", dims))
                + _elem(miINT8, name.encode("latin1")))
        ir = _pack("i", [int(x) for x in v.ir]) + bytes(4 * pad)
        body += _elem(miINT32, ir) + _elem(miINT32, _pack("i", [int(x) for x in v.jc]))
        vals = v.pr.astype(np.float64) if v.pr.dtype.kind == "b" else v.pr
        # (a single one's values as singles: that is how reading knows its class)
        mi, f = (miSINGLE, "f") if vals.dtype in (np.float32, np.complex64) else (miDOUBLE, "d")
        for part in ((vals.real, vals.imag) if vals.dtype.kind == "c" else (vals,)):
            body += _elem(mi, _pack(f, [float(x) for x in part]))
        return _elem(miMATRIX, body)
    if _m._iscallable(v):
        raise MatError("function handles cannot be saved")
    if not _m._isnumlike(v):
        raise MatError("a value of class %s cannot be saved" % _m.class_(v))
    a = _m._arr(v)
    cls_name = _m.class_(v)
    cls = _CLASS_OF[cls_name]
    if cls_name == "logical":
        flags |= 0x02
        a = a.astype(np.uint8)
    complex_ = a.dtype.kind == "c"
    if complex_:
        flags |= 0x08
    dt, mi = _CLASS[cls]
    f = _MI_FMT[mi][0]
    flat = a.reshape(-1)
    if complex_:
        re_ = [float(x) for x in flat.real]
        im = [float(x) for x in flat.imag]
        data = _elem(mi, _pack(f, re_)) + _elem(mi, _pack(f, im))
    else:
        vals = [float(x) for x in flat] if f in "fd" else [int(x) for x in flat]
        data = _elem(mi, _pack(f, vals))
    return _elem(miMATRIX, head(cls, flags) + data)


def header():
    # (no date: the same values give the same file)
    text = "MATLAB 5.0 MAT-file, Platform: GLNXA64, Created by: Sagebrush"
    return text.encode("latin1")[:116].ljust(116, b" ") + b"\0" * 8 + struct.pack("<H", 0x0100) + b"IM"


def _array4(name, v):
    """a Level 4 variable's bytes: a two-dimensional double, char or sparse double array, all that level holds"""
    t = type(v)
    if t is _m.Sparse:
        ok = v.pr.dtype in (np.float64, np.complex128)
    else:
        ok = t is _m.Char or _m._isnumlike(v) and _m.class_(v) == "double"
    if not ok:
        raise MatError("a Level 4 MAT-file (-v4) holds double, char and sparse double arrays only")
    dims = _m._dims(v)
    if len(dims) != 2:
        raise MatError("a Level 4 MAT-file (-v4) holds two-dimensional arrays only")
    m, n = dims
    T, parts = 0, None
    if t is _m.Sparse:
        T = 2
        jc = np.repeat(np.arange(n), np.diff(np.asarray(v.jc))) + 1.0
        pr = v.pr.astype(np.float64) if v.pr.dtype.kind != "c" else v.pr
        table = [list(v.ir + 1.0) + [float(m)], list(jc) + [float(n)], list(pr.real) + [0.0]]
        if pr.dtype.kind == "c":
            table.append(list(pr.imag) + [0.0])
        m, n = len(table[0]), len(table)
        flat, imagf = [x for col in table for x in col], 0
    else:
        a = _m._arr(v).reshape(-1)
        T, imagf = int(t is _m.Char), int(a.dtype.kind == "c")
        flat = list(a.real) + list(a.imag) if imagf else list(a)
    raw = name.encode("latin1") + b"\0"
    return struct.pack("<5i", T, m, n, imagf, len(raw)) + raw + _pack("d", [float(x) for x in flat])


def _element(name, v, glob, version, compress):
    """a variable's bytes in a file of the version, or None (with a warning) for a value it cannot hold"""
    try:
        if version == 4:
            return _array4(name, v)
        el = _array(name, v, glob)
    except MatError as e:
        _m.warning_("Variable '%s' not saved: %s." % (name, e), note=True)
        return None
    if compress:
        z = zlib.compress(el)
        el = struct.pack("<II", miCOMPRESSED, len(z)) + z
    return el


# ------------------------------------------------------------------ load and save

_LOAD_OPTIONS = ("-ascii", "-mat", "-regexp")
_SAVE_OPTIONS = ("-append", "-ascii", "-double", "-fromstruct", "-mat", "-nocompression", "-regexp", "-struct", "-tabs",
                 "-v4", "-v6", "-v7", "-v7.3")
# (Octave's names for the same formats)
_ALIASES = {"-4": "-v4", "-mat4-binary": "-v4", "-6": "-v6", "-mat-binary": "-v6", "-7": "-v7", "-mat7-binary": "-v7"}


def _words(what, args, options):
    """load's and save's arguments: (their options, the other words in order, the regular expressions after -regexp,
    -fromstruct's structure)"""
    flags, words, exprs, source = [], [], [], None
    args = list(args)
    while args:
        a = args.pop(0)
        w = _m._text(a)
        if not w.startswith("-"):
            (exprs if "-regexp" in flags and words else words).append(w)
            continue
        f = w.lower()
        f = _ALIASES.get(f, f)
        if f not in options:
            raise _m._err("%s: '%s' is not an option of %s in Sagebrush." % (what, w, what))
        flags.append(f)
        if f == "-fromstruct":
            source = args.pop(0) if args else None
            if type(source) is not _m.Struct or len(source.a) != 1:
                raise _m._err("save: -fromstruct must be followed by a scalar structure.")
    return flags, words, exprs, source


def _chosen(have, names, exprs, missing):
    """the names of `have` that the names (with wildcards) and the regular expressions choose, each once, in the order
    asked for; missing(name) for a name that is not there"""
    if not names and not exprs:
        return list(have)
    out = []
    for n in names:
        hit = [v for v in have if _m._glob_match(n, v)]
        if not hit:
            missing(n)
        out += [v for v in hit if v not in out]
    for x in exprs:
        rx = _m._re.compile(_m._regex(x))
        out += [v for v in have if v not in out and rx.search(v)]
    return out


def _has_extension(f):
    base = f[f.rfind("/") + 1:]
    return base.rfind(".") >= 0 and not base.endswith(".")


def _read_file(fname, tries):
    """(the path, the bytes) of the first of the names that is a file, here or on the search path"""
    for t in tries:
        p = _m._data_file(t)
        if p is not None:
            try:
                with open(p, "rb") as fh:
                    return p, fh.read()
            except OSError:
                break
    raise _m._err("Unable to find file or directory '%s'." % fname, "MATLAB:load:couldNotReadFile")


def _unreadable(fname, e):
    return _m._err("Unable to read MAT-file %s: %s." % (fname, e), "MATLAB:load:unableToReadMatFile")


def file_vars(fname):
    """a MAT-file's variables as (name, value, global) triples, as load reads them (who/whos -file)"""
    data = _read_file(fname, [fname] if _has_extension(fname) else [fname + ".mat", fname])[1]
    try:
        return [(x.name, x.value(), x.glob) for x in entries(data)]
    except MatError as e:
        raise _unreadable(fname, e)


def _set(ns, name, v):
    if "__name__" not in ns:
        # (a function's locals() is a copy: assignments to it do not reach its variables)
        raise _m._err("load can only create variables in a script or the Command Window here: use S = load(...) in a function.")
    ns["_k_" + name if name in _m._PYKW else name] = v


def load(ns, args, nargout, decl=None):
    base = "__name__" in ns

    def put(n, v, g=False):
        # (a variable that is global here is assigned as such; one the file has as global is one in the base workspace)
        if g and base:
            _m.global_decl(n)
        if g or decl and n in decl[0] or base and n in _m._base_globals:
            _m.global_set(n, v)
        _set(ns, n, v)
    flags, words, exprs, _ = _words("load", args, _LOAD_OPTIONS)
    fname = words[0] if words else "matlab.mat"
    # (a name without an extension is that name's .mat file; the file of the very name only if there is none)
    path, data = _read_file(fname, [fname] if _has_extension(fname) or "-ascii" in flags else [fname + ".mat", fname])
    if "-ascii" in flags or not (data[126:128] in (b"IM", b"MI") or "-mat" in flags or path.lower().endswith(".mat")):
        value = _read_ascii(fname, data)
        if nargout >= 1:
            return value
        last = fname[fname.rfind("/") + 1:]
        var = _m._re.sub(r"[^A-Za-z0-9_]", "_", last[:last.rfind(".")] if last.rfind(".") > 0 else last)
        put(var if var[:1].isalpha() else "X" + var, value)
        return _m.NOVAL
    try:
        found = {}
        for x in entries(data):
            found[x.name] = x
        want = _chosen(found, words[1:], exprs, lambda n: "*" in n or _m.warning_("Variable '%s' not found." % n))
        # (in the file's order)
        got = [(n, x.value(), x.glob) for n, x in found.items() if n in want]
    except MatError as e:
        raise _unreadable(fname, e)
    if nargout >= 1:
        return _m._struct1({n: v for n, v, _ in got})
    for n, v, g in got:
        put(n, v, g)
    return _m.NOVAL


def _read_ascii(fname, data):
    """a text file's table of numbers, separated by blanks, commas, semicolons or tabs, with % comments"""
    rows = []
    for k, line in enumerate(data.decode("latin1").replace("\r\n", "\n").replace("\r", "\n").split("\n"), 1):
        line = line.split("%")[0].strip()
        if not line:
            continue
        try:
            if "_" in line:
                raise ValueError
            rows.append([float(x) for x in _m._re.split(r"[\s,;]+", line) if x])
        except ValueError:
            raise _m._err("Unknown text on line number %d of ASCII file %s\n\"%s\"." % (k, fname, line[:80]))
        if len(rows[-1]) != len(rows[0]):
            raise _m._err("Number of columns on line %d of ASCII file %s must be the same as previous lines." % (k, fname))
    return _m._unmat(np.array(rows, dtype=np.float64)) if rows else np.zeros((0, 0))


def save(ns, args, decl=None):
    _m._latex_refuse("save")
    flags, words, exprs, source = _words("save", args, _SAVE_OPTIONS)
    fname = words[0] if words else "matlab.mat"
    names = words[1:]
    glob = set()

    def missing(n):
        raise _m._err("Variable '%s' not found." % n, "MATLAB:save:couldNotWriteFile")
    if "-struct" in flags or source is not None:
        # save(f, '-struct', 's' [, fields]): the fields of s as variables; -fromstruct has the structure itself
        s = source
        if s is None:
            sname = names.pop(0) if names else ""
            s = _m._ws_value(ns, decl, sname) if ("_k_" + sname if sname in _m._PYKW else sname) in ns else None
            if type(s) is not _m.Struct or len(s.a) != 1:
                raise _m._err("The argument to -STRUCT must be the name of a scalar structure variable.")
        variables = [(f, s.a[0][f]) for f in _chosen(list(s.fields), names, exprs, missing)]
    else:
        have = _m._ws_vars(ns)
        variables = [(v, _m._ws_value(ns, decl, v)) for v in _chosen(have, names, exprs, missing)]
        variables = [(n, v) for n, v in variables if not _m._iscallable(v) or type(v) in (_m.Anon, _m.Handle)]
        glob = _m._ws_globals(ns, decl, have)
    if exprs and not variables:
        raise _m._err("save: no variable matches the regular expression%s, so no file was written." % ("s" if len(exprs) > 1 else ""))
    if "-ascii" in flags:
        text = _ascii(variables, "-double" in flags, "-tabs" in flags)
        _write_file(fname, "a" if "-append" in flags else "w", text)
        return _m.NOVAL
    versions = [f for f in flags if f.startswith("-v")]
    if "-v7.3" in versions:
        raise _m._err("Saving -v7.3 (HDF5) files is not supported: use -v7.")
    if len(set(versions)) > 1:
        raise _m._err("save: %s and %s cannot be used together." % tuple(sorted(set(versions))[:2]))
    if "-nocompression" in flags and "-append" not in flags and versions != ["-v7"]:
        raise _m._err("save: -nocompression needs the version -v7 with it.")
    path = fname if _has_extension(fname) else fname + ".mat"
    version = 4 if versions == ["-v4"] else 5
    old = b""
    if "-append" in flags and _m._os.path.isfile(path):
        with open(path, "rb") as fh:
            old = fh.read()
    compress = version == 5 and versions != ["-v6"] and "-nocompression" not in flags
    level = version
    if old:
        level = 4 if _is4(old) else 5
        if versions and version != level:
            raise _unreadable(path, "it is a Level %d file, and -append adds in a file's own level" % level)
    new = [(n, _element(n, v, n in glob, level, compress and level == 5)) for n, v in variables]
    new = [(n, el) for n, el in new if el is not None]
    parts = [header()] if level == 5 else []
    if old:
        try:
            # (a variable whose new value could not be saved keeps the old one)
            parts = _kept(old, {n for n, _ in new}, level, compress)
        except MatError as e:
            raise _unreadable(path, e)
    _write_file(path, "wb", b"".join(parts + [el for _, el in new]))
    return _m.NOVAL


def _write_file(path, mode, data):
    try:
        with open(path, mode) as fh:
            fh.write(data)
    except OSError as e:
        raise _m._err("Unable to write file %s: %s." % (path, e.strerror or "it cannot be opened"), "MATLAB:save:couldNotWriteFile")


def _kept(old, replaced, level, compress):
    """what a file keeps when save adds to it: the other variables' bytes as they are, so their classes, global flags
    and values Sagebrush does not hold stay as written"""
    held = entries(old)
    if level == 5 and old[126:128] == b"MI":
        # (a big-endian file: written again, little-endian)
        els = [_element(x.name, x.value(True), x.glob, 5, compress) for x in held if x.name not in replaced]
        return [header()] + [el for el in els if el is not None]
    if not any(x.name in replaced for x in held):
        return [old]
    if level == 5 and old[116:124] not in (b"\0" * 8, b" " * 8):
        # (the header says where the objects' data is: moving anything would break it)
        raise MatError("replacing a variable in a file that holds objects is not supported: save to another file")
    return [old[:128] if level == 5 else b""] + [x.raw for x in held if x.name not in replaced]


def _ascii(variables, double, tabs):
    """save -ascii's text: 8 digits, or 17 with -double, in columns of 16 or 25 characters, or separated by tabs"""
    lines = []
    for n, v in variables:
        if not _m._isnumlike(v) or len(_m._dims(v)) > 2:
            _m.warning_("Attempt to write an unsupported data type to an ASCII file. Variable '%s' not written to file." % n)
            continue
        # (of a complex number, the real part)
        for row in np.real(_m._mat(_m._sp.full(v) if type(v) is _m.Sparse else v)):
            cells = [("% .16e" if double else "% .7e") % x if np.isfinite(x) else "NaN" if x != x else "Inf" if x > 0 else "-Inf"
                     for x in (float(x) for x in row)]
            lines.append("\t".join(cells) if tabs else "".join(c.rjust(25 if double else 16) if len(c) < (25 if double else 16) else " " + c for c in cells))
    return "".join(x + "\n" for x in lines)
