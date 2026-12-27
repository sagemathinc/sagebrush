"""netCDF files: nccreate, ncwrite, ncread, ncwriteatt, ncreadatt and ncdisp, and what they share with the netcdf
package (files_netcdflow.py): the dimensions, variables, attributes and groups of an open file, the conversions
between MATLAB's classes and netCDF's types, and the classic formats (CDF-1, CDF-2 and CDF-5).

The classic formats are written from Unidata's "NetCDF Classic Format Specification" (docs.unidata.ucar.edu,
file_format_specifications); netCDF-4 files are files_netcdf4.py's.  The functions follow their documentation pages.
What those leave to the netCDF C library (conversions, define mode, default fill values and chunk sizes) follows that
library's documentation and its results for given inputs (4.9.3, called from outside).

Values travel between a file and MATLAB as bytes: an array of uint8 with the variable's dimensions, slowest first (the
file's order, which is also the order lib/_matlab.py stores arrays in), and a last axis of one element's bytes,
least significant first.
"""

import math as _math
import os as _os
import struct as _struct
import sys as _sys

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, Str, StrArr, NOVAL, _arr, _box, _dims, _err, _isnumlike, _istext, _prod, _strarr, _text
from _matlab_fn import bi, bs
from _matlab_fn._files import real

BYTE, CHAR, SHORT, INT, FLOAT, DOUBLE, UBYTE, USHORT, UINT, INT64, UINT64, STRING = range(1, 13)

# type: (netCDF's name, MATLAB's class, numpy's little-endian type, bytes of an element)
TYPES = {
    BYTE: ("NC_BYTE", "int8", "<i1", 1), CHAR: ("NC_CHAR", "char", "<u1", 1), SHORT: ("NC_SHORT", "int16", "<i2", 2),
    INT: ("NC_INT", "int32", "<i4", 4), FLOAT: ("NC_FLOAT", "single", "<f4", 4), DOUBLE: ("NC_DOUBLE", "double", "<f8", 8),
    UBYTE: ("NC_UBYTE", "uint8", "<u1", 1), USHORT: ("NC_USHORT", "uint16", "<u2", 2), UINT: ("NC_UINT", "uint32", "<u4", 4),
    INT64: ("NC_INT64", "int64", "<i8", 8), UINT64: ("NC_UINT64", "uint64", "<u8", 8), STRING: ("NC_STRING", "string", None, 16),
}
TYPE_OF = {v[1]: k for k, v in TYPES.items()}
_FORMAT = {BYTE: "b", CHAR: "B", SHORT: "h", INT: "i", FLOAT: "f", DOUBLE: "d", UBYTE: "B", USHORT: "H", UINT: "I",
           INT64: "q", UINT64: "Q"}
_RANGE = {BYTE: (-128, 127), SHORT: (-32768, 32767), INT: (-2 ** 31, 2 ** 31 - 1), UBYTE: (0, 255), USHORT: (0, 65535),
          UINT: (0, 2 ** 32 - 1), INT64: (-2 ** 63, 2 ** 63 - 1), UINT64: (0, 2 ** 64 - 1)}
# (the library's default fill values, NC_FILL_BYTE to NC_FILL_UINT64)
DEFAULT_FILL = {BYTE: -127, CHAR: 0, SHORT: -32767, INT: -2147483647, FLOAT: 9.969209968386869e+36, DOUBLE: 9.969209968386869e+36,
                UBYTE: 255, USHORT: 65535, UINT: 4294967295, INT64: -9223372036854775806, UINT64: 18446744073709551614}
# (names of attributes that netCDF-4 files have for themselves: the library lets nobody write them)
RESERVED = ("CLASS", "NAME", "DIMENSION_LIST", "REFERENCE_LIST", "_Format", "_Netcdf4Dimid", "_Netcdf4Coordinates", "_nc3_strict",
            "_NCProperties", "_IsNetcdf4", "_SuperblockVersion", "_Codecs", "_ARRAY_DIMENSIONS")
# (what a netCDF-4 file puts before the name of a variable that has a dimension's name and isn't its coordinate variable)
NONCOORD = "_nc4_non_coord_"
CLASSIC_TYPES = (BYTE, CHAR, SHORT, INT, FLOAT, DOUBLE)
CLASSIC_FORMATS = ("classic", "64bit", "64bit_data")

# (the netCDF library's error messages, as nc_strerror gives them)
_MESSAGES = {
    "NC_EBADID": "Not a valid ID", "NC_EEXIST": "File exists && NC_NOCLOBBER", "NC_EINVAL": "Invalid argument",
    "NC_EPERM": "Write to read only", "NC_ENOTINDEFINE": "Operation not allowed in data mode",
    "NC_EINDEFINE": "Operation not allowed in define mode", "NC_EINVALCOORDS": "Index exceeds dimension bound",
    "NC_ENAMEINUSE": "String match to name in use", "NC_ENOTATT": "Attribute not found",
    "NC_EBADTYPE": "Not a valid data type or _FillValue type mismatch", "NC_EBADDIM": "Invalid dimension ID or name",
    "NC_EUNLIMPOS": "NC_UNLIMITED in the wrong index", "NC_ENOTVAR": "Variable not found", "NC_ENOTNC": "Unknown file format",
    "NC_EUNLIMIT": "NC_UNLIMITED size already in use", "NC_ECHAR": "Attempt to convert between text & numbers",
    "NC_EEDGE": "Start+count exceeds dimension bound", "NC_ESTRIDE": "Illegal stride", "NC_EBADNAME": "Name contains illegal characters",
    "NC_ERANGE": "Numeric conversion not representable", "NC_ENOTNC4": "Attempting netcdf-4 operation on netcdf-3 file",
    "NC_ESTRICTNC3": "Attempting netcdf-4 operation on strict nc3 netcdf-4 file", "NC_ENOGRP": "No group found.",
    "NC_ELATEFILL": "Attempt to define fill value when data already exists.",
    "NC_ELATEDEF": "Attempt to define var properties, like deflate, after enddef.", "NC_EBADCHUNK": "Bad chunk sizes.",
    "NC_EVARSIZE": "One or more variable sizes violate format constraints",
}


def fail(code):
    """the error for one of the library's error names"""
    return _err("NetCDF: %s (%s)" % (_MESSAGES[code], code))


def _corrupt(path, what):
    return _err("Unable to read the netCDF file '%s': %s." % (path, what))


# ------------------------------------------------------------------ the contents of a file


class Dim:
    __slots__ = ("name", "size", "unlim", "id", "grp", "coord", "addr")

    def __init__(self, grp, name, size, unlim, ident):
        self.grp, self.name, self.size, self.unlim, self.id = grp, name, size, unlim, ident
        self.coord = None  # (netCDF-4: its coordinate variable)
        self.addr = 0


class Att:
    """an attribute: data is its elements' bytes, or for NC_STRING a list of str"""
    __slots__ = ("name", "type", "data")

    def __init__(self, name, typ, data):
        self.name, self.type, self.data = name, typ, data

    def count(self):
        return len(self.data) if self.type == STRING else len(self.data) // TYPES[self.type][3]


class Var:
    __slots__ = ("grp", "name", "type", "dims", "atts", "id", "nofill", "chunks", "deflate", "shuffle", "fletcher",
                 "begin", "store", "unread", "fixed")

    def __init__(self, grp, name, typ, dims, ident):
        self.grp, self.name, self.type, self.dims, self.id = grp, name, typ, dims, ident
        self.atts = []
        self.nofill = False
        self.chunks = None      # (chunk sizes, slowest dimension first; None: contiguous)
        self.deflate = 0
        self.shuffle = self.fletcher = False
        self.begin = None       # (classic: where its data begin)
        self.store = None       # (netCDF-4: files_netcdf4.py's Store)
        self.unread = None      # (why its data can't be read: a type or storage not supported)
        self.fixed = False      # (netCDF-4: past define mode, its storage can't change any more)

    def att(self, name):
        return next((a for a in self.atts if a.name == name), None)

    def fill_bytes(self):
        """one element of what stands where nothing was written"""
        if self.nofill:
            return bytes(TYPES[self.type][3])
        a = self.att("_FillValue")
        if a is not None and a.type == self.type and a.type != STRING and a.count() == 1:
            return bytes(a.data)
        return _struct.pack("<" + _FORMAT[self.type], DEFAULT_FILL[self.type])

    def path(self):
        return ("" if self.grp.parent is None else self.grp.path()) + "/" + self.name


class Grp:
    __slots__ = ("file", "parent", "name", "dims", "vars", "grps", "atts", "id")

    def __init__(self, file, parent, name):
        self.file, self.parent, self.name = file, parent, name
        self.dims, self.vars, self.grps, self.atts = [], [], [], []
        self.id = len(file.groups)
        file.groups.append(self)

    def path(self):
        if self.parent is None:
            return "/"
        up = self.parent.path()
        return (up if up != "/" else "") + "/" + self.name

    def att(self, name):
        return next((a for a in self.atts if a.name == name), None)

    def var(self, name):
        return next((v for v in self.vars if v.name == name), None)

    def grp(self, name):
        return next((g for g in self.grps if g.name == name), None)

    def find_dim(self, name):
        """the dimension name here or in the nearest group above"""
        g = self
        while g is not None:
            for d in g.dims:
                if d.name == name:
                    return d
            g = g.parent
        return None


class NcFile:
    """an open file.  dirty: its structure (anything but the variables' data) isn't yet what the file on disk has"""

    def __init__(self, path, fmt, writable):
        self.path, self.fmt, self.writable = path, fmt, writable
        self.groups = []
        self.ndims = 0
        self.root = Grp(self, None, "/")
        self.dirty = False
        self.define = False      # (the netcdf package's define mode, and whether it is that of the file's creation)
        self.created = False
        self.changed = False
        self.nofill = False
        self.unwritable = None   # (why the structure can't be written again)
        self.fh = None
        self.newer = None        # (classic, reading: the file that took this one's place, for the next sync)

    def dims(self):
        out = [d for g in self.groups for d in g.dims]
        out.sort(key=lambda d: d.id)
        return out

    def shape(self, v):
        return tuple(self.dimlen(d) for d in v.dims)

    # (what adds to the structure; the checks are the library's)

    def _name(self, name):
        if not name or "/" in name or name[-1] == " " or name[0] in " " or any(ord(c) < 32 or ord(c) == 127 for c in name) or \
                not (name[0] == "_" or name[0].isalnum() or ord(name[0]) > 127) or len(name.encode("utf-8")) > 256:
            raise fail("NC_EBADNAME")
        return name

    def att_name(self, name):
        """an attribute's name, before it is written"""
        self._name(name)
        if self.fmt not in CLASSIC_FORMATS and name in RESERVED:
            raise fail("NC_ENAMEINUSE")

    def var_name(self, name):
        self._name(name)
        if self.fmt not in CLASSIC_FORMATS and name.startswith(NONCOORD):
            raise _err("Sagebrush does not write variables whose names begin with '%s' to netCDF-4 files, which use it for themselves." % NONCOORD)

    def dim_name(self, grp, name):
        self._name(name)
        # (a dimension of a netCDF-4 file is stored under its name in the group, as the groups in it are)
        if any(d.name == name for d in grp.dims) or grp.grp(name):
            raise fail("NC_ENAMEINUSE")

    def resync(self):
        """nothing to do for a file that this program writes"""

    def touch(self):
        """before a change of the structure"""
        if not self.writable:
            raise fail("NC_EPERM")
        if self.unwritable:
            raise _err("Sagebrush cannot change the structure of '%s' yet: %s." % (self.path, self.unwritable))
        self.dirty = True

    def add_dim(self, grp, name, size, unlim):
        self.dim_name(grp, name)
        if unlim and self.fmt != "netcdf4" and any(d.unlim for d in self.root.dims):
            raise fail("NC_EUNLIMIT")
        self.touch()
        d = Dim(grp, name, 0 if unlim else size, unlim, self.ndims)
        self.ndims += 1
        grp.dims.append(d)
        return d

    def add_grp(self, parent, name):
        if self.fmt != "netcdf4":
            raise fail("NC_ESTRICTNC3" if self.fmt == "netcdf4_classic" else "NC_ENOTNC4")
        self._name(name)
        if parent.grp(name) or parent.var(name) or any(d.name == name for d in parent.dims):
            raise fail("NC_ENAMEINUSE")
        self.touch()
        g = Grp(self, parent, name)
        parent.grps.append(g)
        return g

    def add_var(self, grp, name, typ, dims):
        self.var_name(name)
        self.check_type(typ)
        if grp.var(name) or grp.grp(name):
            raise fail("NC_ENAMEINUSE")
        if self.fmt in CLASSIC_FORMATS and any(d.unlim for d in dims[1:]):
            raise fail("NC_EUNLIMPOS")
        self.touch()
        v = Var(grp, name, typ, list(dims), len(grp.vars))
        v.nofill = self.nofill and typ != STRING
        if any(d.unlim for d in dims) and self.fmt not in CLASSIC_FORMATS:
            v.chunks = default_chunks(self, v)
        grp.vars.append(v)
        return v

    def check_type(self, typ):
        if typ not in TYPES:
            raise fail("NC_EBADTYPE")
        if typ not in CLASSIC_TYPES and self.fmt != "netcdf4" and not (self.fmt == "64bit_data" and typ != STRING):
            raise fail("NC_ESTRICTNC3" if self.fmt == "netcdf4_classic" else "NC_EBADTYPE")

    def put_att(self, obj, att):
        self.att_name(att.name)
        self.check_type(att.type)
        if att.name == "_FillValue" and type(obj) is Var:
            if att.type != obj.type:
                raise fail("NC_EBADTYPE")
            if att.count() != 1:
                raise fail("NC_EINVAL")
            if obj.fixed:
                raise fail("NC_ELATEFILL")
        self.touch()
        for k, a in enumerate(obj.atts):
            if a.name == att.name:
                obj.atts[k] = att
                return
        obj.atts.append(att)

    # (the data)

    def check_region(self, v, start, count, stride, write):
        shape = self.shape(v)
        for d, n, s, c, t in zip(v.dims, shape, start, count, stride):
            if t < 1:
                raise fail("NC_ESTRIDE")
            if s < 0 or c < 0:
                raise fail("NC_EINVALCOORDS")
            if write and d.unlim:
                continue
            if s > n:
                raise fail("NC_EINVALCOORDS")
            if c and s + (c - 1) * t >= n:
                raise fail("NC_EEDGE")

    def read(self, v, start=None, count=None, stride=None):
        if v.unread:
            raise _err("The variable '%s' can't be read: %s." % (v.name, v.unread))
        self.settle()
        n = len(v.dims)
        start = [0] * n if start is None else start
        stride = [1] * n if stride is None else stride
        count = list(self.shape(v)) if count is None else count
        self.check_region(v, start, count, stride, False)
        if 0 in count:
            return [] if v.type == STRING else np.zeros(tuple(count) + (TYPES[v.type][3],), dtype=np.uint8)
        return self._read(v, start, count, stride)

    def write(self, v, raw, start, count, stride=None):
        """raw: the bytes, of count's sizes and an element (for NC_STRING a list of str)"""
        if v.unread:
            raise _err("The variable '%s' can't be written: %s." % (v.name, v.unread))
        if not self.writable:
            raise fail("NC_EPERM")
        self.settle()
        stride = [1] * len(v.dims) if stride is None else stride
        self.check_region(v, start, count, stride, True)
        if 0 not in count:
            self._write(v, raw, start, count, stride)

    def settle(self):
        """the structure on disk, before data are read or written"""
        if self.dirty:
            self.flush()


def default_chunks(f, v):
    """the chunk sizes of a variable given none, as the library's results show them (nc_inq_var_chunking, 4.9.3): 4096
    bytes for one unlimited dimension; else 1 along an unlimited dimension and the whole of a fixed one, all of these
    divided by the same whole number where a chunk would be over 16 MiB"""
    size = TYPES[v.type][3] if v.type != STRING else 8
    big = 16777216
    if len(v.dims) == 1 and v.dims[0].unlim:
        return (max(1, 4096 // size),)
    if all(d.unlim for d in v.dims):
        return (int(_math.floor((big / size) ** (1.0 / len(v.dims)) + 1e-9)),) * len(v.dims)
    fixed = [d.size for d in v.dims if not d.unlim]
    total = _prod(fixed) * size
    k = 1 if total <= big else int(_math.ceil((total / big) ** (1.0 / len(fixed)) - 1e-12))
    return tuple(1 if d.unlim else max(1, -(-d.size // k)) for d in v.dims)


class Disk:
    """a file read and written in place, by its descriptor: only the parts asked for are in memory, and a file can have
    any size (Sagebrush's open(name, "rb") reads the whole file)"""

    def __init__(self, path, writable, new=False, beside=False):
        """new: emptied, or made if there is none; beside: made, and an error if there is one, a link included"""
        self.fd = _os.open(path, (_os.O_RDWR if writable or new or beside else _os.O_RDONLY) | (_os.O_CREAT | _os.O_TRUNC if new else 0) |
                           (_os.O_CREAT | _os.O_EXCL if beside else 0), 0o600 if beside else 0o666)
        self.pos = 0
        self.near, self.nearby = 0, b""   # (what was read last around a small read, and where it begins)

    def ident(self):
        """what tells this file from every other one, whatever its name"""
        st = _os.fstat(self.fd)
        return st.st_dev, st.st_ino

    def seek(self, pos, whence=0):
        self.pos = pos if whence == 0 else _os.fstat(self.fd).st_size + pos
        return self.pos

    def _get(self, n):
        _os.lseek(self.fd, self.pos, 0)
        out = []
        while n > 0:
            b = _os.read(self.fd, min(n, 1 << 26))
            if not b:
                break
            out.append(b)
            n -= len(b)
        return out[0] if len(out) == 1 else b"".join(out)

    def read(self, n):
        k = self.pos - self.near
        if not 0 <= k <= len(self.nearby) - n:
            if n > 4096:
                b = self._get(n)
                self.pos += len(b)
                return b
            self.near, self.nearby = self.pos, self._get(65536)
            k = 0
        b = self.nearby[k:k + n]
        self.pos += len(b)
        return b

    def write(self, b):
        self.nearby = b""
        _os.lseek(self.fd, self.pos, 0)
        self.pos += len(b)
        while b:
            k = _os.write(self.fd, b)
            b = b[k:] if k < len(b) else b""

    def truncate(self, n):
        self.nearby = b""
        _os.ftruncate(self.fd, n)

    def flush(self):
        pass

    def close(self):
        if self.fd is not None:
            _os.close(self.fd)
            self.fd = None


# ------------------------------------------------------------------ regions of an array stored in a file as one block

_BATCH = 1 << 24


def _pieces(shape, esize, base, start, count, stride):
    """what to read for a region: (position, sizes of the block there, its slices, the result's slices), blocks along the
    first dimension that has several indices, of about _BATCH bytes"""
    n = len(shape)
    row = [0] * n
    b = esize
    for i in range(n - 1, -1, -1):
        row[i] = b
        b *= shape[i]
    todo = [(base, 0, ())]
    while todo:
        off, k, lead = todo.pop()
        while k < n and count[k] == 1:
            off += start[k] * row[k]
            lead += (0,)
            k += 1
        if k == n:
            yield off, (), (), lead
            continue
        whole = all(count[j] == shape[j] for j in range(k + 1, n))
        if row[k] > _BATCH and not whole:
            # (large rows of which only a part is wanted: each one by itself)
            todo += [(off + (start[k] + i * stride[k]) * row[k], k + 1, lead + (i,)) for i in range(count[k] - 1, -1, -1)]
            continue
        step = max(1, _BATCH // (row[k] * stride[k]))
        for i in range(0, count[k], step):
            c = min(step, count[k] - i)
            inner = tuple(slice(start[j], start[j] + (count[j] - 1) * stride[j] + 1, stride[j]) for j in range(k + 1, n))
            yield (off + (start[k] + i * stride[k]) * row[k], ((c - 1) * stride[k] + 1,) + tuple(shape[k + 1:]),
                   (slice(None, None, stride[k]),) + inner, lead + (slice(i, i + c),))


def read_block(fh, base, shape, esize, start, count, stride, path=""):
    """a region of the array of these sizes that begins at base"""
    out = np.zeros(tuple(count) + (esize,), dtype=np.uint8)
    for off, sizes, take, put in _pieces(shape, esize, base, start, count, stride):
        n = esize * _prod(sizes)
        fh.seek(off)
        b = fh.read(n)
        if len(b) != n:
            raise _corrupt(path, "it ends before its data do")
        a = np.frombuffer(b, dtype=np.uint8).reshape(sizes + (esize,))
        out[put] = a[take] if take else a
    return out


def write_block(fh, base, shape, esize, start, count, stride, raw):
    for off, sizes, take, put in _pieces(shape, esize, base, start, count, stride):
        part = raw[put]
        if _prod(sizes) * esize != part.size:
            n = esize * _prod(sizes)
            fh.seek(off)
            a = np.frombuffer(fh.read(n), dtype=np.uint8).copy().reshape(sizes + (esize,))
            a[take] = part
            part = a
        fh.seek(off)
        fh.write(part.tobytes())


def write_fill(fh, pos, nbytes, element):
    """nbytes of a repeated element at pos"""
    fh.seek(pos)
    whole = element * (min(nbytes, _BATCH) // len(element) + 1)
    k = len(whole)
    while nbytes > 0:
        fh.write(whole if nbytes >= k else whole[:nbytes])
        nbytes -= k


def copy_bytes(src, a, dst, b, n):
    src.seek(a)
    dst.seek(b)
    while n > 0:
        x = src.read(min(n, _BATCH))
        if not x:
            write_fill(dst, b, n, b"\0")
            return
        dst.write(x)
        n -= len(x)
        b += len(x)


def swapped(raw):
    """the elements' bytes in the other order"""
    return raw if raw.shape[-1] == 1 else raw[..., ::-1].copy()


# ------------------------------------------------------------------ the classic formats


class Classic(NcFile):
    """a CDF-1, CDF-2 or CDF-5 file.  Header, then the fixed variables, then the records, each with a piece of every
    record variable; everything is big-endian and padded to 4 bytes"""

    def __init__(self, path, fmt, writable):
        NcFile.__init__(self, path, fmt, writable)
        self.numrecs = 0
        self.recsize = 0
        self.moved = False      # (reading: the data have moved within the file)

    def dimlen(self, d):
        return self.numrecs if d.unlim else d.size

    # (reading the header)

    @staticmethod
    def load(path, writable):
        fh = Disk(path, writable)
        try:
            f = Classic(path, {1: "classic", 2: "64bit", 5: "64bit_data"}[fh.read(4)[3]], writable)
            f._header(fh)
        except BaseException:
            fh.close()
            raise
        f.fh = fh
        return f

    def resync(self):
        """reading: the file as it is now, with the records and definitions written since, as nc_sync gives them"""
        if self.writable:
            return
        fh = self.fh
        if self.newer is not None:
            fh, self.newer = self.newer, None
            self.fh.close()
        self.reload(fh)

    def reload(self, fh):
        """the header read again from fh, the file's descriptor from now on"""
        path, fmt = self.path, self.fmt
        fh.nearby = b""
        fh.seek(4)
        self.fh = fh
        g = Classic(path, fmt, False)
        g._header(fh)
        self.groups, self.root, self.ndims, self.numrecs, self.recsize = g.groups, g.root, g.ndims, g.numrecs, g.recsize
        self.root.file = self
        self.moved = False

    def _header(self, fh):
        end = fh.seek(0, 2)
        fh.seek(4)
        v5 = self.fmt == "64bit_data"

        def take(n):
            if not 0 <= n <= end:
                raise _corrupt(self.path, "its header is damaged")
            b = fh.read(n)
            if len(b) != n:
                raise _corrupt(self.path, "its header is cut off")
            return b

        def int4():
            return _struct.unpack(">I", take(4))[0]

        def size():
            return _struct.unpack(">Q", take(8))[0] if v5 else int4()

        def padded(n):
            b = take(n)
            take(-n % 4)
            return b

        def name():
            return padded(size()).decode("utf-8", "replace")

        def items(tag):
            t, n = int4(), size()
            if t not in (0, tag) or (t == 0 and n):
                raise _corrupt(self.path, "its header is damaged")
            return range(n)

        def atts():
            out = []
            for _ in items(12):
                nm, t = name(), int4()
                if t not in TYPES or t == STRING:
                    raise _corrupt(self.path, "an attribute has an unknown type")
                k = TYPES[t][3]
                out.append(Att(nm, t, _turn(padded(size() * k), k)))
            return out

        recs = size()
        for k in items(10):
            nm, n = name(), size()
            self.root.dims.append(Dim(self.root, nm, n, n == 0, k))
        self.ndims = len(self.root.dims)
        self.root.atts = atts()
        for k in items(11):
            nm = name()
            ids = [size() for _ in range(size())]
            if any(i >= self.ndims for i in ids):
                raise _corrupt(self.path, "a variable has an unknown dimension")
            at, t = atts(), int4()
            if t not in TYPES or t == STRING:
                raise _corrupt(self.path, "a variable has an unknown type")
            size()
            v = Var(self.root, nm, t, [self.root.dims[i] for i in ids], k)
            v.atts = at
            v.begin = int4() if self.fmt == "classic" else _struct.unpack(">Q", take(8))[0]
            self.root.vars.append(v)
        self._recsize()
        if recs == (2 ** 64 - 1 if v5 else 2 ** 32 - 1):
            # (a file written as a stream: as many records as it holds)
            first = [v.begin for v in self.root.vars if self._isrec(v)]
            recs = (end - min(first)) // self.recsize if first and self.recsize else 0
        self.numrecs = recs

    # (the layout)

    def _isrec(self, v):
        return bool(v.dims) and v.dims[0].unlim

    def _piece(self, v):
        """the bytes of v, or of one record of it, without padding"""
        return TYPES[v.type][3] * _prod([d.size for d in (v.dims[1:] if self._isrec(v) else v.dims)])

    def _recsize(self):
        rec = [v for v in self.root.vars if self._isrec(v)]
        # (a single record variable has no padding between its records)
        self.recsize = self._piece(rec[0]) if len(rec) == 1 else sum((self._piece(v) + 3) // 4 * 4 for v in rec)

    def _head(self, begins):
        v5 = self.fmt == "64bit_data"
        out = [b"CDF" + bytes([{"classic": 1, "64bit": 2, "64bit_data": 5}[self.fmt]])]

        def size(n):
            out.append(_struct.pack(">Q" if v5 else ">I", n))

        def name(s):
            b = s.encode("utf-8")
            size(len(b))
            out.append(b + bytes(-len(b) % 4))

        def items(tag, x):
            out.append(_struct.pack(">I", tag if x else 0))
            size(len(x))
            return x

        def atts(x):
            for a in items(12, x):
                name(a.name)
                out.append(_struct.pack(">I", a.type))
                size(a.count())
                out.append(_turn(a.data, TYPES[a.type][3]) + bytes(-len(a.data) % 4))

        size(self.numrecs)
        for d in items(10, self.root.dims):
            name(d.name)
            size(d.size)
        atts(self.root.atts)
        for v, b in zip(items(11, self.root.vars), begins):
            name(v.name)
            size(len(v.dims))
            for d in v.dims:
                size(d.id)
            atts(v.atts)
            out.append(_struct.pack(">I", v.type))
            n = (self._piece(v) + 3) // 4 * 4
            size(n if v5 else min(n, 2 ** 32 - 1))
            if self.fmt == "classic" and b >= 2 ** 31:
                raise fail("NC_EVARSIZE")
            out.append(_struct.pack(">I" if self.fmt == "classic" else ">Q", b))
        return b"".join(out)

    def _filler(self, v):
        return _turn(bytes(TYPES[v.type][3]) if self.nofill else v.fill_bytes(), TYPES[v.type][3])

    def flush(self):
        if not self.dirty:
            if self.fh is not None and self.writable:
                self.fh.flush()
            return
        vs = self.root.vars
        old = [v.begin for v in vs]
        head = len(self._head([0] * len(vs)))
        if vs and None not in old and head <= min(old):
            # (only names and attributes changed, and the header still fits)
            self.fh.seek(0)
            self.fh.write(self._head(old))
            self.fh.flush()
            self.dirty = False
            return
        oldrec = self.recsize
        self._recsize()
        begins, pos = {}, head
        for part in (False, True):
            for v in vs:
                if self._isrec(v) == part:
                    begins[v.id] = pos
                    pos += (self._piece(v) + 3) // 4 * 4
        # (a file with something in it is written anew beside itself, and takes its place only when it is whole)
        fresh = self.fh.seek(0, 2) == 0
        new, to = (self.fh, None) if fresh else self._beside()
        try:
            new.seek(0)
            new.write(self._head([begins[v.id] for v in vs]))
            for v in vs:
                n = self._piece(v)
                if self._isrec(v):
                    for r in range(self.numrecs):
                        at = begins[v.id] + r * self.recsize
                        if v.begin is None:
                            write_fill(new, at, n, self._filler(v))
                        else:
                            copy_bytes(self.fh, v.begin + r * oldrec, new, at, n)
                elif v.begin is None:
                    write_fill(new, begins[v.id], n, self._filler(v))
                    new.write(bytes(-n % 4))
                else:
                    copy_bytes(self.fh, v.begin, new, begins[v.id], n)
                    new.write(bytes(-n % 4))
            self._pad_end(new, begins)
            new.flush()
        except BaseException:
            if to is not None:
                new.close()
                _os.remove(to)
            raise
        if to is not None:
            self._replace(new, to)
        for v in vs:
            v.begin = begins[v.id]
        self.dirty = False

    def _beside(self):
        """a new file in the folder of this one, under a name that nothing had: (its descriptor, its path)"""
        try:
            if Disk.ident(self.fh) != _ident(_os.stat(self.real)):
                raise FileNotFoundError(2, "it was moved, deleted or replaced after it was opened")
            while True:
                to = _os.path.join(_os.path.dirname(self.real), ".sagebrush-%s.tmp" % _os.urandom(8).hex())
                try:
                    return Disk(to, True, beside=True), to
                except FileExistsError:
                    pass
        except OSError as e:
            raise _err("Unable to write the netCDF file '%s': %s." % (self.path, e.strerror))

    def _replace(self, new, to):
        """the finished file at the path to takes this one's place: what links to it stays, and so do its permissions"""
        st, mine = _os.fstat(self.fh.fd), _os.fstat(new.fd)
        readers = [f for f in opened(self.fh.ident()) if f is not self]
        try:
            alone = st.st_nlink == 1 and (st.st_uid, st.st_gid) == (mine.st_uid, mine.st_gid)
            if alone:
                _os.chmod(to, st.st_mode & 0o7777)
                _os.replace(to, self.real)
        except OSError:
            alone = False
        if alone:
            self.fh.close()
            self.fh = new
            for f in readers:
                if f.newer is not None:
                    f.newer.close()
                f.newer = Disk(self.real, False)
            return
        # (another name of the file leads to it too, or another person owns it: the bytes go into the file itself)
        n = new.seek(0, 2)
        for f in readers:
            f.moved = True
        try:
            copy_bytes(new, 0, self.fh, 0, n)
            self.fh.truncate(n)
        except BaseException as e:
            new.close()
            raise _err("The netCDF file '%s' could not be written to its end (%s). The whole of it is in the file '%s'." % (self.path, e, to))
        new.close()
        _os.remove(to)

    def _pad_end(self, fh, begins):
        """the file as long as its last record, padding included"""
        rec = [v for v in self.root.vars if self._isrec(v)]
        if rec and self.numrecs:
            end = begins[rec[0].id] + self.numrecs * self.recsize
            n = end - fh.seek(0, 2)
            if n > 0:
                fh.write(bytes(n))

    def _grow(self, n):
        """n records: the new ones filled"""
        rec = [v for v in self.root.vars if self._isrec(v)]
        for r in range(self.numrecs, n):
            for v in rec:
                k = self._piece(v)
                write_fill(self.fh, v.begin + r * self.recsize, k, self._filler(v))
                if len(rec) > 1:
                    self.fh.write(bytes(-k % 4))
        self.numrecs = n
        self.fh.seek(4)
        self.fh.write(_struct.pack(">Q" if self.fmt == "64bit_data" else ">I", n))

    def _parts(self, v, start, count, stride):
        """a region as regions of blocks: (position, sizes, start, count, stride, which record of the region)"""
        shape = self.shape(v)
        size = TYPES[v.type][3]
        if not self._isrec(v) or self.recsize == _prod(shape[1:]) * size:
            yield v.begin, shape, start, count, stride, None
            return
        for i in range(count[0]):
            yield v.begin + (start[0] + i * stride[0]) * self.recsize, shape[1:], start[1:], count[1:], stride[1:], i

    def _read(self, v, start, count, stride):
        size = TYPES[v.type][3]
        out = None
        for at, sh, s, c, t, i in self._parts(v, start, count, stride):
            a = read_block(self.fh, at, sh, size, s, c, t, self.path)
            if i is None:
                return swapped(a)
            if out is None:
                out = np.zeros(tuple(count) + (size,), dtype=np.uint8)
            out[i] = a
        return swapped(out)

    def _write(self, v, raw, start, count, stride):
        if self._isrec(v):
            last = start[0] + (count[0] - 1) * stride[0] + 1
            if last > self.numrecs:
                self._grow(last)
        raw = swapped(raw)
        for at, sh, s, c, t, i in self._parts(v, start, count, stride):
            write_block(self.fh, at, sh, TYPES[v.type][3], s, c, t, raw if i is None else raw[i])

    def close(self):
        try:
            if self.dirty and self.writable:
                self.flush()
        finally:
            for fh in (self.fh, self.newer):
                if fh is not None:
                    fh.close()
            self.fh = self.newer = None


def _turn(b, size):
    """elements' bytes in the other order, for bytes"""
    if size == 1 or not b:
        return bytes(b)
    return np.frombuffer(bytes(b), dtype=np.uint8).reshape((-1, size))[:, ::-1].tobytes()


# ------------------------------------------------------------------ opening and creating


def no_url(name):
    if "://" in name or name.endswith("#mode=bytes"):
        raise _err("Sagebrush does not read netCDF data over the network: '%s' must be a file." % name)


# (the files open now, by the netcdf package or a running function)
_files = []


def _ident(st):
    return st.st_dev, st.st_ino


def _keep(f):
    f.real = real(f.path)
    _files[:] = [x for x in _files if x.fh is not None] + [f]
    return f


def opened(ident):
    """the open files that are this real one, whatever name each was opened by"""
    return [f for f in _files if f.fh is not None and (f.fh.ident() == ident or f.newer is not None and f.newer.ident() == ident)]


def _opened_at(path):
    try:
        return opened(_ident(_os.stat(path)))
    except OSError:
        return []


def open_mode(path):
    """"read" or "write" for a file open here, None for another (lib/_matlab_hdf5.py asks)"""
    fs = _opened_at(path)
    return None if not fs else "write" if any(f.writable for f in fs) else "read"


def _hdf5_mode(path):
    """the same for a file open by the H5 functions"""
    h5 = _sys.modules.get("_matlab_hdf5")
    if h5 is None or h5.open_mode(path) is None:
        return None
    if h5.leftover[0] is not None:
        h5.leftover[0]()
    return h5.open_mode(path)


def _may_open(name, path, writable, hdf5):
    """whether what has the file open already allows it: one open file at a time writes, or two would undo each other's
    changes; and as in the library, a netCDF-4 file that is being read can't be opened for writing.  The file that
    writes it, if there is one"""
    fs = _opened_at(path)
    w = next((f for f in fs if f.writable), None)
    if writable and (w is not None or fs and hdf5):
        raise _err("Could not open file '%s' for writing: it is open for %s already. Close it with netcdf.close first."
                   % (name, "writing" if w is not None else "reading"))
    mode = _hdf5_mode(path)
    if mode == "write" or mode and writable:
        raise _err("Could not open file '%s'%s: it is open as an HDF5 file. Close its identifiers first."
                   % (name, " for writing" if writable else ""))
    return w


def open_file(name, writable=False):
    """the file a program names, in the current folder or on the search path"""
    no_url(name)
    path = _m._data_file(name)
    if path is None:
        raise _err("Could not open file '%s': no such file." % name)
    path = _os.path.abspath(path)
    if writable:
        no_latex()
    try:
        if writable and not _os.access(path, _os.W_OK):
            raise _err("Could not open file '%s' for writing: permission denied." % name)
        fh = Disk(path, False)
        head = fh.read(8)
        fh.close()
    except OSError as e:
        raise _err("Could not open file '%s': %s." % (name, e.strerror))
    if head[:3] == b"CDF" and head[3:4] in (b"\1", b"\2", b"\5"):
        _may_open(name, path, writable, False)
        return _keep(Classic.load(path, writable))
    if head == b"\x89HDF\r\n\x1a\n":
        from _matlab_fn import files_netcdf4
        w = _may_open(name, path, writable, True)
        if w is not None and not w.define:
            w.flush()
        f = _keep(files_netcdf4.Nc4.load(path, writable))
        f.writer = w
        f.seen = w.version if w is not None else 0
        return f
    raise fail("NC_ENOTNC")


def new_file(name, fmt):
    no_url(name)
    no_latex()
    path = _os.path.abspath(name)
    if _opened_at(path) or _hdf5_mode(path):
        raise _err("Could not create the file '%s': it is open. Close it first." % name)
    if fmt in CLASSIC_FORMATS:
        f = Classic(path, fmt, True)
    else:
        from _matlab_fn import files_netcdf4
        f = files_netcdf4.Nc4(path, fmt, True)
    try:
        # (truncated here: from now on the file is the new one)
        f.fh = Disk(path, True, True)
    except OSError as e:
        raise _err("Could not create the file '%s': %s." % (name, e.strerror))
    f.dirty = True
    return _keep(f)


def no_latex():
    if _m._latex[0]:
        raise _err("Code in a LaTeX document can't write files. It works in a .m file or a notebook.")


# ------------------------------------------------------------------ values

_WIDE = "values beyond 2^53 of the types NC_INT64 and NC_UINT64 are not supported in Sagebrush yet"


def numbers(b, typ):
    """bytes as numbers of the type's class"""
    try:
        return np.frombuffer(b, dtype=TYPES[typ][2]).copy() if len(b) else np.zeros((0,), dtype=TYPES[typ][2])
    except NotImplementedError:
        raise _err("netCDF: %s." % _WIDE)


def stored(count):
    """the shape lib/_matlab.py stores an array of these sizes (slowest first) in: one dimension is a column"""
    return (1, 1) if not count else (1, count[0]) if len(count) == 1 else tuple(count)


def to_value(raw, typ, count):
    """a variable's bytes (or strings) as a MATLAB value"""
    sh = stored(count)
    if typ == STRING:
        return _strarr(list(raw), tuple(reversed(sh)))
    a = numbers(raw.tobytes(), typ).reshape(sh)
    if typ == CHAR:
        return Char(a.astype(np.float64))
    return _box(a)


def _codes(b):
    """an attribute's text: UTF-8, as files have it in practice, or one character for each byte"""
    try:
        return b.decode("utf-8")
    except UnicodeDecodeError:
        return b.decode("latin-1")


def att_value(a, to=None):
    """an attribute as a MATLAB value: vectors are rows"""
    if to is not None and to != a.type:
        return _box(convert(numbers(a.data, numeric(a.type)), numeric(to)).reshape((-1, 1)))
    if a.type == STRING:
        return _strarr(list(a.data), (1, len(a.data)))
    if a.type == CHAR:
        return Char(_codes(bytes(a.data)))
    n = numbers(a.data, a.type)
    return _box(n.reshape((-1, 1))) if n.size else _box(np.zeros((0, 0), dtype=n.dtype))


def numeric(typ):
    if typ in (CHAR, STRING):
        raise fail("NC_ECHAR")
    return typ


def convert(a, typ, cast=False):
    """numbers as another type's: the C library's conversion, which drops a fraction, or (cast) MATLAB's rounding.  A
    number out of the type's range is an error, and so is NaN for an integer type (the library's result is C's
    undefined conversion)"""
    dt = np.dtype(TYPES[typ][2])
    if a.dtype == dt:
        return a
    a = a.astype(np.float64)
    if typ == DOUBLE:
        return a
    if typ == FLOAT:
        if np.any(np.isfinite(a) & (np.abs(a) > 3.4028234663852886e+38)):
            raise fail("NC_ERANGE")
        return a.astype(dt)
    if a.size:
        a = np.sign(a) * np.floor(np.abs(a) + 0.5) if cast else np.trunc(a)
        lo, hi = _RANGE[typ]
        # (2^63 and 2^64 are the doubles nearest to the last int64 and uint64, and too large for them)
        if not (np.all(a >= lo) and np.all(a < hi + 1)):
            raise fail("NC_ERANGE")
        a = a + 0.0
    return a.astype(dt)


def plain(v, who):
    """v as numbers of its class: no text, complex or logical values, nor any other class"""
    if _istext(v) or not _isnumlike(v):
        raise _err("%s: the data must be numeric or text, not %s." % (who, _m.class_(v)))
    a = _arr(v)
    if a.dtype.kind == "c":
        raise _err("%s: netCDF files have no complex numbers." % who)
    if a.dtype.kind == "b":
        raise _err("%s: netCDF files have no logical values; convert them to a numeric class first." % who)
    return a


def ascii_bytes(codes, who):
    c = np.asarray(codes, dtype=np.float64).reshape(-1)
    if c.size and np.max(c) > 127:
        raise _err("%s: NC_CHAR data must be ASCII characters; NC_STRING data in a netcdf4 file can be any." % who)
    return c.astype(np.uint8).tobytes()


def strings(v, who):
    """text as a list of str: a char row is one string"""
    if type(v) is Char:
        if _dims(v)[0] > 1:
            raise _err("%s: a char matrix can't be written as NC_STRING; use a string array." % who)
        out = [_text(v)]
    elif type(v) is Str:
        out = [v.s]
    elif type(v) is StrArr:
        out = list(v.a)
    else:
        raise fail("NC_ECHAR")
    if None in out:
        raise _err("%s: a missing string can't be written to a netCDF file." % who)
    if any("\0" in s for s in out):
        raise _err("%s: a string with a null character can't be written as NC_STRING." % who)
    return out


def to_raw(v, typ, who, cast=False):
    """a MATLAB value's elements, column-major, as bytes of the type (for NC_STRING: a list)"""
    if typ == STRING:
        return strings(v, who)
    if typ == CHAR:
        if type(v) is Str and v.s is not None:
            v = Char(v.s)
        if type(v) is not Char:
            raise fail("NC_ECHAR")
        return ascii_bytes(v.a, who)
    if _istext(v) or type(v) is StrArr:
        raise fail("NC_ECHAR")
    return convert(plain(v, who).reshape(-1), typ, cast).tobytes()


def make_att(name, v, typ, who):
    """an attribute of a MATLAB value, of the type that matches its class best if none is given"""
    if typ is None:
        if type(v) is Char or type(v) is Str:
            typ = CHAR
        elif type(v) is StrArr:
            typ = STRING
        else:
            typ = TYPE_OF[_m._dtclass(plain(v, who).dtype)]
    return Att(name, typ, to_raw(v, typ, who))


def whole(v, what, who, inf=False):
    """a vector of whole numbers"""
    if _istext(v) or not _isnumlike(v):
        raise _err("%s: %s must be a numeric vector." % (who, what))
    out = []
    for x in _arr(v).reshape(-1).tolist():
        if type(x) is complex or x != x or (not inf if x == _math.inf else x == -_math.inf or x != _math.floor(x)):
            raise _err("%s: %s must be whole numbers%s." % (who, what, " or Inf" if inf else ""))
        out.append(x if x == _math.inf else int(x))
    return out


def text(v, what, who):
    if not _istext(v) or type(v) is Str and v.s is None:
        raise _err("%s: %s must be a string scalar or a character vector." % (who, what))
    return _text(v)


# ------------------------------------------------------------------ the high-level functions


def locate(f, name):
    """the variable or group a location names (/grp/sub/x, or x), or None"""
    parts = [p for p in name.split("/") if p]
    g = f.root
    for p in parts[:-1]:
        g = g.grp(p)
        if g is None:
            return None
    return f.root if not parts else g.var(parts[-1]) or g.grp(parts[-1])


def _find_var(f, name):
    v = locate(f, name)
    if type(v) is not Var:
        raise _err("Could not find the variable '%s' in the file '%s'." % (name, f.path))
    return v


def _scaling(v):
    """(_FillValue, scale_factor, add_offset) of a numeric variable, each a float or None"""
    out = []
    for n in ("_FillValue", "scale_factor", "add_offset"):
        a = v.att(n)
        if a is None or v.type in (CHAR, STRING):
            out.append(None)
            continue
        if a.type in (CHAR, STRING) or a.count() != 1:
            raise _err("The attribute %s of the variable '%s' must be one number." % (n, v.name))
        out.append(float(_struct.unpack("<" + _FORMAT[a.type], bytes(a.data))[0]))
    return out


def _where(v, start, count, stride, who):
    """0-based start, count and stride of 1-based arguments in MATLAB's order, as the file has them"""
    n = len(v.dims)
    out = []
    for x, what, low in ((start, "start", 1), (count, "count", 1), (stride, "stride", 1)):
        if x is None:
            out.append(None)
            continue
        x = whole(x, what, who, what == "count")
        if n == 0 and x == [1]:
            x = []
        if len(x) != n:
            raise _err("%s: %s must have one element for each of the %d dimensions of '%s'." % (who, what, n, v.name))
        if any(k < low for k in x):
            raise _err("%s: %s must be positive." % (who, what))
        out.append(x[::-1])
    s, c, t = out
    return [k - 1 for k in s] if s is not None else [0] * n, c, t if t is not None else [1] * n


@bs("ncread")
def ncread_(source, varname, start=None, count=None, stride=None):
    """a variable's data; _FillValue, scale_factor and add_offset are applied, and then the result is double"""
    if start is not None and count is None:
        raise _err("ncread: count must be given with start.")
    f = open_file(text(source, "the file name", "ncread"))
    try:
        v = _find_var(f, text(varname, "the variable name", "ncread"))
        s, c, t = _where(v, start, count, stride, "ncread")
        c = [_math.inf] * len(v.dims) if c is None else c
        c = [max(0, -(-(n - a) // b)) if k == _math.inf else k for n, a, k, b in zip(f.shape(v), s, c, t)]
        raw = f.read(v, s, c, t)
        fill, scale, offset = _scaling(v)
        if fill is None and scale is None and offset is None:
            return to_value(raw, v.type, c)
        a = numbers(raw.tobytes(), v.type).astype(np.float64)
        if fill is not None:
            if v.att("_FillValue").type != v.type:
                raise _err("ncread: the attribute _FillValue of '%s' has another type than the variable." % v.name)
            a[a == fill] = np.nan
        if scale is not None:
            a = a * scale
        if offset is not None:
            a = a + offset
        return _box(a.reshape(stored(c)))
    finally:
        f.close()


@bs("ncwrite")
def ncwrite_(filename, varname, vardata, start=None, stride=None):
    """writes data into a variable from start on; add_offset, scale_factor and _FillValue are applied"""
    f = open_file(text(filename, "the file name", "ncwrite"), True)
    try:
        v = _find_var(f, text(varname, "the variable name", "ncwrite"))
        s, _, t = _where(v, start, None, stride, "ncwrite")
        n = len(v.dims)
        if type(vardata) is Str and v.type == CHAR:
            vardata = Char(vardata.s or "")
        dims = (1, 1) if v.type == STRING and type(vardata) is Char else _dims(vardata)
        total = _prod(dims)
        if n == 0:
            count, fits = [], total == 1
        elif n == 1:
            count, fits = [total], len(dims) == 2 and (1 in dims or total == 0)
        else:
            count = (list(dims) + [1] * n)[:n][::-1]
            fits = _prod(count) == total
        if not fits:
            raise _err("ncwrite: the data's size, %s, doesn't fit the %d dimensions of '%s'."
                       % ("x".join("%d" % d for d in dims), n, v.name))
        fill, scale, offset = _scaling(v)
        if fill is None and scale is None and offset is None:
            if v.type not in (CHAR, STRING, FLOAT, DOUBLE) and not _istext(vardata) and _isnumlike(vardata):
                a = plain(vardata, "ncwrite")
                if a.dtype.kind == "f" and not np.all(a == np.floor(a)):
                    raise _err("ncwrite: '%s' has the type %s, and the data aren't all whole numbers; round them first."
                               % (v.name, TYPES[v.type][1]))
            raw = to_raw(vardata, v.type, "ncwrite")
        else:
            if _istext(vardata) or type(vardata) is StrArr:
                raise fail("NC_ECHAR")
            a = plain(vardata, "ncwrite").reshape(-1).astype(np.float64)
            if offset is not None:
                a = a - offset
            if scale is not None:
                a = a / scale
            if fill is not None and v.type not in (FLOAT, DOUBLE):
                # (the fill value itself is put in after the rounding)
                gap = np.isnan(a)
                a[gap] = 0.0
                raw = convert(a, v.type, True)
                raw = np.frombuffer(raw.tobytes(), dtype=np.uint8).copy().reshape((-1, TYPES[v.type][3]))
                if np.any(gap):
                    raw[np.nonzero(gap)[0]] = np.frombuffer(v.fill_bytes(), dtype=np.uint8)
                raw = raw.tobytes()
            else:
                if fill is not None:
                    a[np.isnan(a)] = fill
                raw = convert(a, v.type, True).tobytes()
        f.write(v, raw if v.type == STRING else np.frombuffer(raw, dtype=np.uint8).reshape(tuple(count) + (TYPES[v.type][3],)), s, count, t)
    finally:
        f.close()


def _place(f, name, who):
    """the attributes' owner that a location names"""
    x = locate(f, name)
    if x is None:
        raise _err("%s: could not find the variable or group '%s' in the file '%s'." % (who, name, f.path))
    return x


@bs("ncreadatt")
def ncreadatt_(source, location, attname):
    """an attribute's value"""
    f = open_file(text(source, "the file name", "ncreadatt"))
    try:
        name = text(attname, "the attribute name", "ncreadatt")
        where = text(location, "the location", "ncreadatt")
        a = _place(f, where, "ncreadatt").att(name)
        if a is None:
            raise _err("ncreadatt: could not find the attribute '%s' of '%s'." % (name, where))
        return att_value(a)
    finally:
        f.close()


@bs("ncwriteatt")
def ncwriteatt_(filename, location, attname, attvalue, *opts):
    """creates or changes an attribute"""
    typ = None
    if opts:
        if len(opts) != 2 or text(opts[0], "the option", "ncwriteatt").lower() != "datatype":
            raise _err('ncwriteatt: after the value only "Datatype" and a type can follow.')
        typ = _datatype(opts[1], "ncwriteatt")
    f = open_file(text(filename, "the file name", "ncwriteatt"), True)
    try:
        name = text(attname, "the attribute name", "ncwriteatt")
        obj = _place(f, text(location, "the location", "ncwriteatt"), "ncwriteatt")
        f.put_att(obj, make_att(name, attvalue, typ, "ncwriteatt"))
        f.flush()
    finally:
        f.dirty = False
        f.close()


def _datatype(v, who):
    t = text(v, "the data type", who).lower()
    if t not in TYPE_OF:
        raise _err("%s: '%s' is not a data type of netCDF variables." % (who, t))
    return TYPE_OF[t]


_OPTIONS = ("Dimensions", "Datatype", "Format", "FillValue", "ChunkSize", "DeflateLevel", "Shuffle")


@bs("nccreate")
def nccreate_(filename, varname, *opts):
    """creates a variable, and the file, groups and dimensions it needs"""
    who = "nccreate"
    if len(opts) % 2:
        raise _err("nccreate: the options must be pairs of a name and a value.")
    given = {}
    for k in range(0, len(opts), 2):
        n = text(opts[k], "an option's name", who)
        full = next((o for o in _OPTIONS if o.lower() == n.lower()), None)
        if full is None:
            raise _err("nccreate: there is no option '%s'." % n)
        given[full] = opts[k + 1]
    name = text(filename, "the file name", who)
    parts = [p for p in text(varname, "the variable name", who).split("/") if p]
    if not parts:
        raise fail("NC_EBADNAME")
    typ = _datatype(given["Datatype"], who) if "Datatype" in given else DOUBLE
    fmt = None
    if "Format" in given:
        fmt = text(given["Format"], "the format", who).lower()
        if fmt not in ("classic", "64bit", "netcdf4_classic", "netcdf4"):
            raise _err("nccreate: '%s' is not a format it can create." % fmt)
    dims = _dim_list(given.get("Dimensions"))
    no_url(name)
    new = _m._data_file(name) is None
    if new:
        f = new_file(name, "netcdf4" if len(parts) > 1 else fmt or "netcdf4_classic")
    else:
        f = open_file(name, True)
    done = False
    try:
        if fmt is not None and fmt != f.fmt and not (new and len(parts) > 1):
            raise _err("nccreate: the file '%s' has the format %s, not %s." % (name, f.fmt, fmt))
        g = f.root
        for p in parts[:-1]:
            g = g.grp(p) or f.add_grp(g, p)
        v = f.add_var(g, parts[-1], typ, [_dimension(f, g, n, k) for n, k in dims][::-1])
        if f.fmt in CLASSIC_FORMATS:
            for o in ("FillValue", "ChunkSize", "DeflateLevel", "Shuffle"):
                if o in given:
                    raise _err("nccreate: %s is available only for files with the format netcdf4 or netcdf4_classic, not %s."
                               % (o, f.fmt))
        else:
            _storage(f, v, given)
        f.flush()
        done = True
    finally:
        if not done:
            f.dirty = False
        f.close()
        if new and not done:
            _os.remove(f.real)


def _dim_list(v):
    """[(name, length or None)] of a Dimensions cell array"""
    if v is None:
        return []
    if type(v) is not Cell:
        raise _err("nccreate: Dimensions must be a cell array.")
    out = []
    for x in v.a:
        if _istext(x):
            out.append((_text(x), None))
        elif out and out[-1][1] is None and _isnumlike(x) and _m._numel(x) == 1:
            n = whole(x, "a dimension's length", "nccreate", True)[0]
            if n < 0:
                raise _err("nccreate: a dimension's length can't be negative.")
            out[-1] = (out[-1][0], n)
        else:
            raise _err("nccreate: Dimensions must list names, each followed by a length.")
    return out


def _dimension(f, g, name, size):
    """the dimension of that name, new if there is none"""
    parts = [p for p in name.split("/") if p]
    if not parts:
        raise fail("NC_EBADNAME")
    unlim = size == 0 or size == _math.inf
    if name.startswith("/") or len(parts) > 1:
        g = f.root
        for p in parts[:-1]:
            g = g.grp(p) or f.add_grp(g, p)
        d = next((d for d in g.dims if d.name == parts[-1]), None)
    else:
        d = g.find_dim(name)
    if d is None:
        if size is None:
            raise _err("nccreate: the dimension '%s' doesn't exist yet, so it needs a length." % name)
        return f.add_dim(g, parts[-1], 0 if unlim else size, unlim)
    if size is not None and not (d.unlim and unlim) and size != f.dimlen(d):
        raise _err("nccreate: the dimension '%s' exists already, with the length %d." % (name, f.dimlen(d)))
    return d


def _flag(v, what, who):
    if _isnumlike(v) and not _istext(v) and _m._numel(v) == 1:
        x = _arr(v).reshape(-1)[0]
        if x == 0 or x == 1:
            return bool(x)
    raise _err("%s: %s must be true or false." % (who, what))


def _level(v, who):
    x = whole(v, "the compression level", who)
    if len(x) != 1 or not 0 <= x[0] <= 9:
        raise _err("%s: the compression level must be a whole number from 0 to 9." % who)
    return x[0]


def set_chunks(f, v, sizes):
    """chunk sizes, slowest dimension first"""
    if len(sizes) != len(v.dims) or not sizes:
        raise fail("NC_EINVAL")
    if any(c < 1 or not d.unlim and c > d.size for c, d in zip(sizes, v.dims)) or _prod(sizes) * TYPES[v.type][3] >= 2 ** 32:
        raise fail("NC_EBADCHUNK")
    v.chunks = tuple(sizes)


def set_filters(f, v, shuffle, level, fletcher=None):
    if (shuffle or level) and v.type == STRING:
        raise _err("Compression and the shuffle filter can't be used for variables of the type NC_STRING.")
    if not v.dims:
        raise fail("NC_EINVAL")
    v.shuffle, v.deflate = shuffle, level
    if fletcher is not None:
        v.fletcher = fletcher
    if v.chunks is None and (shuffle or level or fletcher):
        v.chunks = default_chunks(f, v)


def _storage(f, v, given):
    who = "nccreate"
    if "ChunkSize" in given:
        set_chunks(f, v, whole(given["ChunkSize"], "ChunkSize", who)[::-1])
    shuffle = _flag(given["Shuffle"], "Shuffle", who) if "Shuffle" in given else False
    level = _level(given["DeflateLevel"], who) if "DeflateLevel" in given else 0
    if shuffle or level:
        set_filters(f, v, shuffle, level)
    if "FillValue" in given:
        x = given["FillValue"]
        if v.type != CHAR and _istext(x) and _text(x) == "disable" or v.type == CHAR and _istext(x) and len(_text(x)) != 1:
            if _text(x) != "disable":
                raise fail("NC_EINVAL")
            if v.type == STRING:
                raise _err("nccreate: the fill value of string data can't be disabled.")
            v.nofill = True
        else:
            f.put_att(v, make_att("_FillValue", x, v.type, who))


# ------------------------------------------------------------------ ncdisp


def _number_text(x, typ):
    if x != x:
        return "NaN"
    if x in (_math.inf, -_math.inf):
        return "Inf" if x > 0 else "-Inf"
    return "%d" % x if typ not in (FLOAT, DOUBLE) else "%.16g" % x


def _att_text(a, indent):
    if a.type == STRING:
        t = ['"%s"' % s for s in a.data]
        return t[0] if len(t) == 1 else "[" + "  ".join(t) + "]"
    if a.type == CHAR:
        return "'" + _codes(bytes(a.data)).replace("\n", "\n" + " " * indent) + "'"
    n = a.count()
    t = [_number_text(x, a.type) for x in _struct.unpack("<%d%s" % (n, _FORMAT[a.type]), bytes(a.data))]
    return t[0] if n == 1 else "[" + "  ".join(t) + "]"


def _show_atts(out, head, atts, at, to):
    if atts:
        out.append(" " * at + head)
        w = max(len(a.name) for a in atts)
        for a in atts:
            out.append(" " * to + a.name.ljust(w) + " = " + _att_text(a, to + w + 4))


def _show_dims(out, f, dims, at):
    if dims:
        out.append(" " * at + "Dimensions:")
        w = max(len(d.name) for d in dims)
        for d in dims:
            n = "%d" % f.dimlen(d)
            out.append(" " * (at + 11) + d.name.ljust(w) + " = " + (n.ljust(6) + "(UNLIMITED)" if d.unlim else n))


def _show_vars(out, f, vs, at, full):
    if vs:
        out.append(" " * at + "Variables:")
    for v in vs:
        sh = f.shape(v)[::-1]
        size = "[]" if 0 in sh else "x".join("%d" % n for n in (tuple(sh) + (1, 1))[:max(2, len(sh))])
        pad = " " * (at + 11)
        out.append(" " * (at + 4) + v.name)
        out.append(pad + "Size:       " + size)
        out.append(pad + "Dimensions: " + ",".join(d.name for d in v.dims[::-1]))
        out.append(pad + "Datatype:   " + (TYPES[v.type][1] if v.type in TYPES else "UNSUPPORTED"))
        if full:
            _show_atts(out, "Attributes:", v.atts, at + 11, at + 23)


def _show_group(out, f, g, at, full, named):
    if full:
        _show_atts(out, "Attributes:" if named else "Global Attributes:", g.atts, at, at + 11)
        _show_dims(out, f, g.dims, at)
    _show_vars(out, f, g.vars, at, full)
    if g.grps:
        out.append(" " * at + "Groups:")
        for s in g.grps:
            out.append(" " * (at + 4) + s.path() + "/")
            _show_group(out, f, s, at + 8, full, True)


@bi("ncdisp")
def ncdisp_(nargout, source, location=None, dispFormat=None):
    """shows a file's dimensions, variables, attributes and groups, or one variable or group"""
    full = True
    if dispFormat is not None:
        t = text(dispFormat, "the display format", "ncdisp").lower()
        if t not in ("full", "min"):
            raise _err('ncdisp: the display format must be "full" or "min".')
        full = t == "full"
    f = open_file(text(source, "the file name", "ncdisp"))
    try:
        x = f.root if location is None else _place(f, text(location, "the location", "ncdisp"), "ncdisp")
        out = ["Source:", " " * 11 + f.path, "Format:", " " * 11 + f.fmt]
        if type(x) is Var:
            if full:
                dims = []
                for d in x.dims[::-1]:
                    if d not in dims:
                        dims.append(d)
                _show_dims(out, f, dims, 0)
            _show_vars(out, f, [x], 0, full)
        elif x is f.root:
            _show_group(out, f, x, 0, full, False)
        else:
            out.append("Groups:")
            out.append("    " + x.path() + "/")
            _show_group(out, f, x, 8, full, True)
        _m._write("\n".join(out) + "\n")
    finally:
        f.close()
    return NOVAL
