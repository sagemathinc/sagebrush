"""memmapfile, multibandread and multibandwrite (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first
call): binary files as arrays, from the public documentation of the three functions."""

import os as _os
import re as _re

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, Str, Struct, _arr, _box, _dims, _err, _istext, _numel, _prod, _stored, _text, class_
from _matlab_fn import bs

# (numpy's code of each class in a file)
_CODES = {"int8": "i1", "uint8": "u1", "int16": "i2", "uint16": "u2", "int32": "i4", "uint32": "u4", "int64": "i8",
          "uint64": "u8", "single": "f4", "double": "f8"}
_WIDE = "%s: 64-bit integers of more than 53 bits are not supported in Sagebrush yet."


def _value(a, cls):
    """an array of cls's own dtype (stored as every array here is, dimensions reversed) as a value"""
    return _box(a) if cls == "double" else _m._canon(a)


def _decode(data, cls, big, name):
    """a file's bytes as an array of cls, in this machine's byte order"""
    code = _CODES[cls]
    try:
        return np.frombuffer(data, dtype=(">" if big else "<") + code).astype(code)
    except NotImplementedError:
        raise _err(_WIDE % name)


def _is_real(v):
    """a full real numeric array, not text or logical"""
    return type(v) in (float, int) or type(v) is np.ndarray and v.dtype.kind in "iuf"


def _wholes(v, least, what):
    """v's elements, whole numbers of at least `least`, as a list of Python integers"""
    xs = _arr(v).reshape(-1).tolist() if _is_real(v) else [0.5]
    if not xs or any(not least <= x < float("inf") or x != int(x) for x in xs):
        raise _err("%s must be %s integers." % (what, "positive" if least else "nonnegative"))
    return [int(x) for x in xs]


def _whole(v, least, what):
    xs = _wholes(v, least, what) if _numel(v) == 1 else []
    if not xs:
        raise _err("%s must be a scalar." % what)
    return xs[0]


def _word(v, words, what):
    """text that is one of words, in any case"""
    t = _text(v).lower() if _istext(v) else None
    if t not in words:
        raise _err("%s must be one of %s." % (what, ", ".join("'%s'" % w for w in words)))
    return t


def _file_name(v, name):
    t = _text(v) if _istext(v) else None
    if not t:
        raise _err("%s: the file name must be a character vector or a string scalar." % name)
    return t


def _opened(path, mode, name):
    try:
        return open(path, mode)
    except OSError as e:
        raise _err("%s: unable to open the file '%s': %s." % (name, path, e.strerror or "the system refused"))


def _may_write(name):
    if _m._latex[0]:
        raise _err("%s: code in a LaTeX document can't write files." % name)


# ------------------------------------------------------------------ memmapfile

_PROPS = ("Filename", "Writable", "Offset", "Format", "Repeat", "Data")


def _changed(a, b):
    """the first byte in which a and b, of one length and different, differ, and the end of the last: by halves"""
    lo, hi = 0, len(a)
    while hi - lo > 1:
        mid = (lo + hi) // 2
        lo, hi = (lo, mid) if a[lo:mid] != b[lo:mid] else (mid, hi)
    first, lo, hi = lo, lo, len(a)
    while hi - lo > 1:
        mid = (lo + hi) // 2
        lo, hi = (mid, hi) if a[mid:hi] != b[mid:hi] else (lo, mid)
    return first, hi


def _double(v, name):
    if class_(v) != "double":
        raise _err("memmapfile: %s must be of class double." % name)
    return v


def _format(v):
    """a Format as [(class, dimensions, field)], the field None for a class name alone"""
    if _istext(v):
        return [(_word(v, _CODES, "memmapfile: Format"), None, None)]
    if type(v) is not Cell or len(v.shape) != 2 or v.shape[1] != 3 or not v.shape[0]:
        raise _err("memmapfile: Format must be the name of a class or an n-by-3 cell array {class, dimensions, field name; ...}.")
    n = v.shape[0]
    out = []
    for i in range(n):
        c, d, f = v.a[i], v.a[n + i], v.a[2 * n + i]
        d = _wholes(d, 1, "memmapfile: the dimensions in Format")
        if len(d) == 1 and d != [1]:
            raise _err("memmapfile: give the dimensions in Format as [rows columns ...].")
        f = _text(f) if _istext(f) else ""
        if not _re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*", f):
            raise _err("memmapfile: a field name in Format must be a valid variable name.")
        out.append((_word(c, _CODES, "memmapfile: a class in Format"), _m._canon_dims(d), f))
    if len(set(f for _c, _d, f in out)) < n:
        raise _err("memmapfile: the field names in Format must differ.")
    return out


class MemMap(_m.ValueObj):
    """A mapped file.  Data isn't held here: it is read from the file at each use and written to it at each assignment,
    so that every map of the file and fread see the same.  `count`, how many times the format repeats, is found when Data
    is first used and stays until a property changes: what is appended to the file later isn't part of the map."""
    __slots__ = ("props", "spec", "count")
    mclass = "memmapfile"
    shape = (1, 1)

    def __init__(self, filename):
        self.props = {"Writable": False, "Offset": 0.0, "Format": Char("uint8"), "Repeat": float("inf")}
        self.spec = _format(self.props["Format"])
        self.count = None
        self.setprop("Filename", filename)

    def copy(self):
        r = MemMap.__new__(MemMap)
        r.props = dict(self.props)
        r.spec, r.count = self.spec, self.count
        return r

    # the parts of the file

    def _parts(self):
        """each field's (class, dimensions, name, first byte, bytes) in one repetition, and a repetition's bytes"""
        out, at = [], 0
        for c, d, f in self.spec:
            n = int(_CODES[c][1]) * (_prod(d) if d else 1)
            out.append((c, d, f, at, n))
            at += n
        return out, at

    def _repeats(self):
        """how many whole repetitions the map has"""
        if self.count is not None:
            return self.count
        try:
            room = _os.path.getsize(self.props["Filename"]) - int(self.props["Offset"])
        except OSError:
            raise _err("memmapfile: the file '%s' can't be read." % self.props["Filename"])
        size = self._parts()[1]
        rep = self.props["Repeat"]
        fit = max(room, 0) // size
        if not fit or rep != float("inf") and fit < rep:
            raise _err("memmapfile: the file '%s' is too small for the map: %d bytes after the offset, where %s of %d bytes."
                       % (self.props["Filename"], max(room, 0), "Format needs at least one element or repetition" if rep == float("inf")
                          else "Format and Repeat need %d repetitions" % rep, size))
        return fit if rep == float("inf") else int(rep)

    def _bytes(self):
        n = self.count = self._repeats()
        want = n * self._parts()[1]
        with _opened(self.props["Filename"], "rb", "memmapfile") as fh:
            fh.seek(int(self.props["Offset"]))
            data = fh.read(want)
        if len(data) < want:
            raise _err("memmapfile: the file '%s' is now shorter than its map." % self.props["Filename"])
        return data

    def _data(self):
        data = self._bytes()
        parts, size = self._parts()
        if parts[0][2] is None:
            c = parts[0][0]
            return _value(_decode(data, c, False, "memmapfile").reshape((1, -1)), c)
        items = []
        for k in range(0, len(data), size):
            items.append({f: _value(_decode(data[k + at:k + at + n], c, False, "memmapfile").reshape(_stored(d)), c)
                          for c, d, f, at, n in parts})
        return Struct(items, (len(items), 1), [p[2] for p in parts])

    def _write(self, v):
        if not self.props["Writable"]:
            raise _err("memmapfile: Data can't be changed: the map's Writable property is false.")
        _may_write("memmapfile")
        old = self._bytes()
        parts, size = self._parts()
        if parts[0][2] is None:
            new = [(0, self._encoded(v, parts[0][0], self.count, "Data"))]
        else:
            names = [p[2] for p in parts]
            if type(v) is not Struct or v.fields != names or tuple(v.shape) != (self.count, 1):
                raise _err("memmapfile: an assignment can't change the size or the fields of Data: assign to one of its fields.")
            new = [(k * size + at, self._encoded(e[f], c, _prod(d), "the field '%s'" % f))
                   for k, e in enumerate(v.a) for c, d, f, at, _n in parts]
        # (only what is different, so that an assignment to a part leaves the rest of the file alone)
        new = [(at, b) for at, b in new if old[at:at + len(b)] != b]
        if not new:
            return
        with _opened(self.props["Filename"], "r+b", "memmapfile") as fh:
            for at, b in new:
                lo, hi = _changed(old[at:at + len(b)], b)
                fh.seek(int(self.props["Offset"]) + at + lo)
                fh.write(b[lo:hi])

    @staticmethod
    def _encoded(v, cls, n, what):
        if not _is_real(v) or class_(v) != cls or _numel(v) != n:
            raise _err("memmapfile: what is assigned to %s must be real, of class %s and with %d elements." % (what, cls, n))
        return _arr(v).astype("<" + _CODES[cls]).tobytes()

    # the hooks of a class of values

    def getprop(self, name):
        if name == "Data":
            return self._data()
        if name not in _PROPS:
            raise _err("Unrecognized property '%s' for class 'memmapfile'." % name)
        v = self.props[name]
        return Char(v) if name == "Filename" else _m.cp(v)

    def setprop(self, name, v):
        if name == "Data":
            self._write(v)
            return self
        spec = self.spec
        if name == "Filename":
            t = _file_name(v, "memmapfile")
            if "*" in t or "?" in t:
                raise _err("memmapfile: the file name can't have wildcards.")
            p = _m._data_file(t)
            if p is None:
                raise _err("memmapfile: there is no file '%s'. Create it first, with fopen and fwrite." % t)
            v = _os.path.abspath(p)
        elif name == "Writable":
            if type(v) is not bool:
                raise _err("memmapfile: Writable must be true or false.")
        elif name == "Offset":
            v = float(_whole(_double(v, name), 0, "memmapfile: Offset"))
        elif name == "Repeat":
            if type(v) is not float or v != float("inf"):
                v = float(_whole(_double(v, name), 1, "memmapfile: a Repeat other than Inf"))
        elif name == "Format":
            spec = _format(v)
            v = Char(_text(v)) if _istext(v) else _m.cp(v)
        else:
            raise _err("Unrecognized property '%s' for class 'memmapfile'." % name)
        self.props[name] = v
        self.spec, self.count = spec, None
        return self

    def blocks(self):
        p = self.props
        rows = []
        for c, d, f in self.spec:
            rows.append("'%s'" % c if f is None else "'%s' [%s] '%s'" % (c, " ".join("%d" % x for x in d), f))
        fmt = ("\n" + " " * 15).join(rows)
        n = self._repeats()
        if self.spec[0][2] is None:
            data = "%dx1 %s array" % (n, self.spec[0][0])
        else:
            fmt = "{%s}" % fmt
            data = "%dx1 struct array with fields:" % n + "".join("\n%17s" % f for _c, _d, f in self.spec)
        shown = (("Filename", "'%s'" % p["Filename"]), ("Writable", "true" if p["Writable"] else "false"), ("Offset", "%d" % p["Offset"]),
                 ("Format", fmt), ("Repeat", "Inf" if p["Repeat"] == float("inf") else "%d" % p["Repeat"]), ("Data", data))
        return [], ["\n".join("%12s: %s" % kv for kv in shown)], True

    def brief(self, in_cell):
        return "1×1 memmapfile" if in_cell else "[1×1 memmapfile]"

    def _no(self, *_args):
        raise _err("memmapfile: a map is one object: use its properties, such as m.Data. Arrays of maps, operators and "
                   "comparisons of maps are not supported in Sagebrush.")

    paren = braces = set_paren = set_braces = delete = join = operator = equal = _no

    def empty(self):
        return self


@bs("memmapfile")
def memmapfile_(filename, *args):
    """memmapfile(filename, Name, Value, ...): a map of a binary file, whose Data property is the file's contents; the
    names are Writable, Offset, Format and Repeat"""
    m = MemMap(filename)
    if len(args) % 2:
        raise _err("memmapfile: each name needs a value.")
    names = {p.lower(): p for p in _PROPS[1:5]}
    for k in range(0, len(args), 2):
        m.setprop(names[_word(args[k], names, "memmapfile: an argument's name")], args[k + 1])
    return m


# ------------------------------------------------------------------ multibandread, multibandwrite

# (the dimensions, 0 the rows, 1 the columns and 2 the bands, from the slowest in the file to the fastest)
_ORDER = {"bsq": (2, 0, 1), "bil": (0, 2, 1), "bip": (0, 1, 2)}
_DIMS = ("row", "column", "band")


def _precision(v, l64, name):
    """fread's and fwrite's precisions: (class in the file, class of the result)"""
    import _matlab_extra
    if not _istext(v):
        raise _err("%s: the precision must be a character vector or a string scalar." % name)
    _code, _size, cls, out = _matlab_extra._precision(v, l64=l64)
    if cls not in _CODES or out not in _CODES:
        raise _err("%s: the precision '%s' is not supported in Sagebrush." % (name, _text(v)))
    return cls, out


def _machine(v, name):
    """a machine format of fopen's: (big-endian, long has 64 bits)"""
    import _matlab_extra
    if not _istext(v):
        raise _err("%s: the machine format must be a character vector or a string scalar." % name)
    return _matlab_extra._machine(None, v, "MATLAB:fopen:InvalidMachineFormat")


def _subset(s, size, sel):
    """a subset argument {dimension, method, index}, into sel"""
    if type(s) is not Cell or len(s.a) not in (2, 3):
        raise _err("multibandread: a subset must be a cell array {dimension, method, index}.")
    d = _DIMS.index(_word(s.a[0], _DIMS, "multibandread: a subset's dimension"))
    if sel[d] is not None:
        raise _err("multibandread: more than one subset for the dimension '%s'." % _DIMS[d])
    method = _word(s.a[1], ("direct", "range"), "multibandread: a subset's method") if len(s.a) == 3 else "direct"
    ix = _wholes(s.a[-1], 1, "multibandread: a subset's indices")
    if method == "range":
        if len(ix) not in (2, 3):
            raise _err("multibandread: a range must be [start, increment, stop] or [start, stop].")
        ix = list(range(ix[0], ix[-1] + 1, ix[1] if len(ix) == 3 else 1))
        if not ix:
            raise _err("multibandread: the range of the dimension '%s' is empty." % _DIMS[d])
    if max(ix) > size[d]:
        raise _err("multibandread: index %d of the dimension '%s' exceeds its size, %d." % (max(ix), _DIMS[d], size[d]))
    sel[d] = [i - 1 for i in ix]


@bs("multibandread")
def multibandread_(filename, size, precision, offset, interleave, byteorder, subset1=None, subset2=None, subset3=None):
    """multibandread(filename, size, precision, offset, interleave, byteorder, subsets...): rows by columns by bands from
    a binary file; only the blocks of the file's slowest dimension that a subset asks for are read"""
    t = _file_name(filename, "multibandread")
    size = _wholes(size, 1, "multibandread: the size's elements")
    if len(size) != 3:
        raise _err("multibandread: the size must be [rows, columns, bands].")
    big, l64 = _machine(byteorder, "multibandread")
    cls, out = _precision(precision, l64, "multibandread")
    offset = _whole(offset, 0, "multibandread: the offset")
    order = _ORDER[_word(interleave, _ORDER, "multibandread: the interleave")]
    sel = [None, None, None]
    for s in (subset1, subset2, subset3):
        if s is not None:
            _subset(s, size, sel)
    path = _m._data_file(t)
    if path is None:
        raise _err("multibandread: there is no file '%s'." % t)
    slow, mid, fast = order
    block = size[mid] * size[fast] * int(_CODES[cls][1])
    kept = []
    with _opened(path, "rb", "multibandread") as fh:
        for i in range(size[slow]) if sel[slow] is None else sel[slow]:
            fh.seek(offset + i * block)
            data = fh.read(block)
            if len(data) < block:
                raise _err("multibandread: the file '%s' is too small for the size, precision and offset given." % t)
            a = _decode(data, cls, big, "multibandread").reshape((size[mid], size[fast]))
            if sel[mid] is not None:
                a = a[np.array(sel[mid])]
            if sel[fast] is not None:
                a = a[:, np.array(sel[fast])]
            kept.append(a)
    # (bands, columns, rows: MATLAB's dimensions reversed, as every array is stored)
    a = np.ascontiguousarray(np.stack(kept).transpose([order.index(d) for d in (2, 1, 0)]))
    a = a.reshape(_stored(tuple(reversed(a.shape))))
    return _value(a, cls) if out == cls else _m._finish(a.astype(np.float64), out)


def _encode(a, cls, big):
    """a's elements as the file has them: an integer class rounds and saturates, as fwrite's precisions do"""
    code = _CODES[cls]
    if a.dtype != np.dtype(code):
        a = a.astype(code) if code[0] == "f" or a.dtype.kind == "b" else _m._int_round(a.astype(np.float64), cls)
    return a.astype((">" if big else "<") + code)


@bs("multibandwrite")
def multibandwrite_(data, filename, interleave, *args):
    """multibandwrite(data, filename, interleave, start, totalsize, param, value, ...): rows by columns by bands into a
    binary file, whole or, with start and totalsize, a part of it at each call"""
    name = "multibandwrite"
    a = _arr(data) if _is_real(data) or type(data) is bool or type(data) is np.ndarray and data.dtype.kind == "b" else None
    if a is None or a.ndim > 3 or not a.size:
        raise _err("multibandwrite: the data must be a real numeric or logical array of two or three dimensions, not empty.")
    dims = (tuple(_dims(data)) + (1,))[:3]
    t = _file_name(filename, name)
    order = _ORDER[_word(interleave, _ORDER, "multibandwrite: the interleave")]
    start, total = [1, 1, 1], list(dims)
    chunked = bool(args) and not _istext(args[0])
    if chunked:
        if len(args) < 2:
            raise _err("multibandwrite: start and totalsize must be given together.")
        start = _wholes(args[0], 1, "multibandwrite: start's elements")
        total = _wholes(args[1], 1, "multibandwrite: totalsize's elements")
        if len(start) != 3 or len(total) != 3:
            raise _err("multibandwrite: start must be [row, column, band], and totalsize [rows, columns, bands].")
        if any(s - 1 + n > k for s, n, k in zip(start, dims, total)):
            raise _err("multibandwrite: the data at start doesn't fit into totalsize.")
        args = args[2:]
    if len(args) % 2:
        raise _err("multibandwrite: each parameter needs a value.")
    opts = {}
    for k in range(0, len(args), 2):
        opts[_word(args[k], ("precision", "offset", "machfmt", "fillvalue"), "multibandwrite: a parameter's name")] = args[k + 1]
    big, l64 = _machine(opts.get("machfmt", Char("native")), name)
    if "precision" in opts:
        cls, _out = _precision(opts["precision"], l64, name)
        if "*" in _text(opts["precision"]).strip()[:1] or "=>" in _text(opts["precision"]):
            raise _err("multibandwrite: the precision names the class in the file only, without '*' or '=>'.")
    else:
        # (a logical element is a byte, 0 or 1)
        cls = "uint8" if a.dtype.kind == "b" else class_(data)
    offset = _whole(opts["offset"], 0, "multibandwrite: the offset") if "offset" in opts else 0
    fill = opts.get("fillvalue", 0.0)
    if not _is_real(fill) or _numel(fill) not in (1, total[2]):
        raise _err("multibandwrite: the fill value must be a real number, or one for each band.")
    fill = _arr(fill).reshape(-1)
    zero = not np.any(fill != 0)
    if fill.size == 1:
        fill = np.repeat(fill, total[2])
    _may_write(name)

    slow, mid, fast = order
    a = np.ascontiguousarray(a.reshape((dims[2], dims[1], dims[0])).transpose([2 - d for d in order]))
    a = _encode(a, cls, big)
    fill = _encode(fill, cls, big)
    block = total[mid] * total[fast] * int(_CODES[cls][1])
    whole = offset + total[slow] * block

    def empty_block(i):
        """block i of the file's slowest dimension with the fill value alone"""
        if slow == 2:
            return np.full((total[mid], total[fast]), fill[i], dtype=fill.dtype)
        b = np.repeat(fill, total[1]) if mid == 2 else np.tile(fill, total[1])
        return b.reshape((total[mid], total[fast]))

    there = _os.path.getsize(t) if _os.path.isfile(t) else None
    if there is not None and not chunked and "offset" not in opts:
        there = None
    if there is None and offset and not zero:
        raise _err("multibandwrite: how a fill value other than 0 fills the bytes before the offset is not documented: write "
                   "those bytes first, with fopen and fwrite.")
    if there is not None and (there < offset or chunked and there != whole and not (there == offset and "offset" in opts)):
        raise _err("multibandwrite: the file '%s' exists with %d bytes, which doesn't fit the arguments (%d bytes): delete it "
                   "first, or give the arguments of the calls before." % (t, there, whole))
    update = chunked and there == whole
    first, at_mid, at_fast = (start[d] - 1 for d in order)
    part = (slice(at_mid, at_mid + dims[mid]), slice(at_fast, at_fast + dims[fast]))
    with _opened(t, "wb" if there is None else "r+b", name) as fh:
        if there is None:
            fh.write(b"\0" * offset)
        for i in range(first, first + dims[slow]) if update else range(total[slow]):
            fh.seek(offset + i * block)
            if update:
                b = np.frombuffer(fh.read(block), dtype="u1").copy().reshape((total[mid], -1))
                fh.seek(offset + i * block)
                w = int(_CODES[cls][1])
                new = np.frombuffer(a[i - first].tobytes(), dtype="u1").reshape((dims[mid], -1))
                b[part[0], at_fast * w:(at_fast + dims[fast]) * w] = new
            else:
                here = first <= i < first + dims[slow]
                b = a[i - first] if here and dims[mid] == total[mid] and dims[fast] == total[fast] else empty_block(i)
                if here:
                    b[part] = a[i - first]
            fh.write(b.tobytes())
    return None
