"""The netcdf package: MATLAB's functions named after the netCDF C library's.

From their documentation pages, and where those point to the library, from its documentation and its results for given
inputs (4.9.3, called from outside): which operations need define mode, the identifiers, the errors.  The files
themselves are files_netcdf.py's and files_netcdf4.py's.

netcdf.defDim is refused: a page of the documentation shows a line of its source in an error message, so nobody who has
read that page writes it here.  The dimensions of a file come from nccreate until then.
"""

import atexit as _atexit
import os as _os

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, NOVAL, _arr, _box, _err, _isnumlike, _istext, _prod, _text
from _matlab_fn import bi, bs
from _matlab_fn.files_netcdf import (
    CHAR, CLASSIC_FORMATS, DEFAULT_FILL, STRING, TYPES, TYPE_OF, Att, Classic, Var, _flag, _level, att_value, convert, fail,
    make_att, new_file, no_url, numbers, numeric, open_file, set_chunks, set_filters, text, to_raw, to_value, whole)

# the constants of netCDF's C interface (its documentation, "netcdf.h")
_CONST = {
    "NAT": 0, "BYTE": 1, "CHAR": 2, "SHORT": 3, "INT": 4, "LONG": 4, "FLOAT": 5, "DOUBLE": 6, "UBYTE": 7, "USHORT": 8,
    "UINT": 9, "INT64": 10, "UINT64": 11, "STRING": 12, "VLEN": 13, "OPAQUE": 14, "ENUM": 15, "COMPOUND": 16,
    "NOWRITE": 0, "WRITE": 1, "CLOBBER": 0, "NOCLOBBER": 4, "CLASSIC_MODEL": 0x100, "64BIT_OFFSET": 0x200,
    "64BIT_DATA": 0x20, "CDF5": 0x20, "SHARE": 0x800, "NETCDF4": 0x1000, "FILL": 0, "NOFILL": 0x100, "GLOBAL": -1, "UNLIMITED": 0,
    "FORMAT_CLASSIC": 1, "FORMAT_64BIT": 2, "FORMAT_64BIT_OFFSET": 2, "FORMAT_NETCDF4": 3, "FORMAT_NETCDF4_CLASSIC": 4,
    "FORMAT_64BIT_DATA": 5, "FORMAT_CDF5": 5, "MAX_DIMS": 1024, "MAX_ATTRS": 8192, "MAX_VARS": 8192, "MAX_NAME": 256,
    "MAX_VAR_DIMS": 1024, "CHUNKED": 0, "CONTIGUOUS": 1, "NOCHECKSUM": 0, "FLETCHER32": 1, "NOSHUFFLE": 0, "SHUFFLE": 1,
    "FILL_BYTE": -127, "FILL_CHAR": 0, "FILL_SHORT": -32767, "FILL_INT": -2147483647, "FILL_FLOAT": DEFAULT_FILL[5],
    "FILL_DOUBLE": DEFAULT_FILL[6], "FILL_UBYTE": 255, "FILL_USHORT": 65535, "FILL_UINT": 4294967295,
    "NOERR": 0, "EBADID": -33, "ENFILE": -34, "EEXIST": -35, "EINVAL": -36, "EPERM": -37, "ENOTINDEFINE": -38, "EINDEFINE": -39,
    "EINVALCOORDS": -40, "EMAXDIMS": -41, "ENAMEINUSE": -42, "ENOTATT": -43, "EMAXATTS": -44, "EBADTYPE": -45, "EBADDIM": -46,
    "EUNLIMPOS": -47, "EMAXVARS": -48, "ENOTVAR": -49, "EGLOBAL": -50, "ENOTNC": -51, "ESTS": -52, "EMAXNAME": -53, "EUNLIMIT": -54,
    "ENORECVARS": -55, "ECHAR": -56, "EEDGE": -57, "ESTRIDE": -58, "EBADNAME": -59, "ERANGE": -60, "ENOMEM": -61,
}
_FORMATS = {1: "classic", 2: "64bit", 3: "netcdf4", 4: "netcdf4_classic", 5: "64bit_data"}

_open = {}          # (the open files: {number: file}; an identifier is the number times 65536, plus the group's)
_default = [1]      # (netcdf.setDefaultFormat's)


def _constant(name, who):
    t = text(name, "the constant's name", who).upper()
    t = t[3:] if t.startswith("NC_") else t
    if t not in _CONST:
        raise _err("%s: '%s' is not a netCDF constant that Sagebrush knows." % (who, _text(name)))
    return _CONST[t]


def _number(v, what, who):
    x = whole(v, what, who)
    if len(x) != 1:
        raise _err("%s: %s must be one number." % (who, what))
    return x[0]


def _choice(v, what, who):
    """a constant given by its name or as a number"""
    return _constant(v, who) if _istext(v) else _number(v, what, who)


def _group(ncid, who):
    """the file and group of an identifier"""
    n = _number(ncid, "ncid", who)
    f = _open.get(n >> 16) if n >= 65536 else None
    if f is not None and (type(f) is not Classic or f.moved):
        # (a classic file otherwise shows what others wrote only after netcdf.sync, as in the library)
        f.resync()
    if f is None or n & 65535 >= len(f.groups):
        raise fail("NC_EBADID")
    return f, f.groups[n & 65535]


def _ident(g):
    return float(next(k for k, f in _open.items() if f is g.file) * 65536 + g.id)


def _var(g, varid, who):
    n = _number(varid, "varid", who)
    if not 0 <= n < len(g.vars):
        raise fail("NC_ENOTVAR")
    return g.vars[n]


def _owner(g, varid, who):
    """a variable, or for NC_GLOBAL the group"""
    return g if _number(varid, "varid", who) == -1 else _var(g, varid, who)


def _attribute(g, varid, attname, who):
    a = _owner(g, varid, who).att(text(attname, "the attribute name", who))
    if a is None:
        raise fail("NC_ENOTATT")
    return a


def _defining(f):
    """before a definition: define mode, which a netcdf4 file enters by itself"""
    if not f.writable:
        raise fail("NC_EPERM")
    if not f.define:
        if f.fmt != "netcdf4":
            raise fail("NC_ENOTINDEFINE")
        f.flush()
        f.define = True


def _data_mode(f):
    """before data are read or written: data mode, which a netcdf4 file enters by itself"""
    if f.define:
        if f.fmt != "netcdf4":
            raise fail("NC_EINDEFINE")
        _leave(f)


def _leave(f):
    f.flush()
    f.define = f.created = False


def _row(x):
    """identifiers or sizes as a row"""
    return _box(np.array([float(k) for k in x]).reshape((-1, 1))) if x else np.zeros((0, 0))


# ------------------------------------------------------------------ files


def _add(f):
    k = 1
    while k in _open:
        k += 1
    _open[k] = f
    return float(k * 65536)


@_atexit.register
def _close_all():
    """what is still open at the end is written, as closing it would"""
    for k in list(_open):
        f = _open.pop(k)
        try:
            f.close()
        except Exception as e:
            _m._write_err("Warning: the netCDF file '%s' could not be written: %s\n" % (f.path, e))


@bs("netcdf.create")
def create_(filename, cmode, *more):
    """creates a file, open and in define mode: its identifier"""
    who = "netcdf.create"
    if more:
        raise _err("netcdf.create: an initial size and a chunk size are not supported in Sagebrush yet.")
    mode = _choice(cmode, "the creation mode", who)
    if mode & ~(1 | 4 | 0x100 | 0x200 | 0x20 | 0x800 | 0x1000) or mode < 0:
        raise _err("netcdf.create: this creation mode is not supported in Sagebrush.")
    kinds = [k for k in (0x200, 0x20, 0x1000) if mode & k]
    if len(kinds) > 1:
        raise fail("NC_EINVAL")
    if mode & 0x1000:
        fmt = "netcdf4_classic" if mode & 0x100 else "netcdf4"
    elif kinds:
        fmt = "64bit" if mode & 0x200 else "64bit_data"
    else:
        fmt = _FORMATS[_default[0]]
        if fmt == "netcdf4" and mode & 0x100:
            fmt = "netcdf4_classic"
    name = text(filename, "the file name", who)
    path = _os.path.abspath(name)
    no_url(name)
    if mode & 4 and _os.path.lexists(path):
        raise fail("NC_EEXIST")
    f = new_file(name, fmt)
    f.define = f.created = True
    return _add(f)


@bs("netcdf.open")
def open_(source, mode=0.0, *more):
    """opens a file: its identifier"""
    who = "netcdf.open"
    if more:
        raise _err("netcdf.open: a chunk size is not supported in Sagebrush yet.")
    m = _choice(mode, "the mode", who)
    if m & ~(1 | 0x800) or m < 0:
        raise _err("netcdf.open: the mode must be NOWRITE, WRITE or SHARE.")
    f = open_file(text(source, "the file name", who), bool(m & 1))
    f.created = False
    return _add(f)


@bi("netcdf.close")
def close_(nargout, ncid):
    """writes what is left to write and closes the file"""
    f, g = _group(ncid, "netcdf.close")
    if g.parent is not None:
        raise _err("netcdf.close: this is the identifier of a group, not of a file.")
    try:
        f.close()
    finally:
        _open.pop(int(_ident(g)) >> 16, None)
    return NOVAL


@bi("netcdf.abort")
def abort_(nargout, ncid):
    """closes the file without the definitions made since it entered define mode; a file just created is removed"""
    f, _ = _group(ncid, "netcdf.abort")
    k = next(k for k, x in _open.items() if x is f)
    if f.define:
        f.dirty = f.changed = False
    st = _os.fstat(f.fh.fd)
    try:
        f.close()
    finally:
        del _open[k]
    if f.define and f.created and _os.path.exists(f.path) and _os.path.samestat(_os.stat(f.path), st):
        _os.remove(f.path)
    return NOVAL


@bi("netcdf.endDef")
def enddef_(nargout, ncid, *tuning):
    """ends define mode; the four tuning parameters change nothing that can be read from the file"""
    who = "netcdf.endDef"
    f, _ = _group(ncid, who)
    if len(tuning) not in (0, 4):
        raise _err("netcdf.endDef: there must be one argument, or five.")
    if any(_number(x, "a tuning parameter", who) < 0 for x in tuning):
        raise fail("NC_EINVAL")
    if not f.define:
        raise fail("NC_ENOTINDEFINE")
    _leave(f)
    return NOVAL


@bi("netcdf.reDef")
def redef_(nargout, ncid):
    """begins define mode again"""
    f, _ = _group(ncid, "netcdf.reDef")
    if not f.writable:
        raise fail("NC_EPERM")
    if f.define:
        if f.fmt == "netcdf4":
            return NOVAL
        raise fail("NC_EINDEFINE")
    f.flush()
    f.define = True
    return NOVAL


@bi("netcdf.sync")
def sync_(nargout, ncid):
    """writes everything to the disk"""
    f, _ = _group(ncid, "netcdf.sync")
    _data_mode(f)
    if f.writable:
        f.flush()
    else:
        f.resync()
    return NOVAL


@bs("netcdf.setFill")
def setfill_(ncid, new_mode):
    """turns filling on or off for the file: the mode before"""
    f, _ = _group(ncid, "netcdf.setFill")
    m = _choice(new_mode, "the fill mode", "netcdf.setFill")
    if not f.writable:
        raise fail("NC_EPERM")
    if m not in (0, 0x100):
        raise fail("NC_EINVAL")
    old, f.nofill = f.nofill, m != 0
    return 256.0 if old else 0.0


@bs("netcdf.setDefaultFormat")
def setdefaultformat_(newFormat):
    """the format of files that netcdf.create makes without one in its mode: the format before"""
    n = _choice(newFormat, "the format", "netcdf.setDefaultFormat")
    if n not in _FORMATS:
        raise fail("NC_EINVAL")
    old, _default[0] = _default[0], n
    return float(old)


@bs("netcdf.inqFormat")
def inqformat_(ncid):
    """a file's format"""
    f, _ = _group(ncid, "netcdf.inqFormat")
    return Char("FORMAT_" + {"classic": "CLASSIC", "64bit": "64BIT", "netcdf4": "NETCDF4", "netcdf4_classic": "NETCDF4_CLASSIC",
                             "64bit_data": "64BIT_DATA"}[f.fmt])


@bi("netcdf.inq")
def inq_(nargout, ncid):
    """[ndims, nvars, ngatts, unlimdimid]"""
    f, g = _group(ncid, "netcdf.inq")
    u = [d.id for d in g.dims if d.unlim]
    return _outputs(nargout, [float(len(g.dims)), float(len(g.vars)), float(len(g.atts)), float(u[0]) if u else -1.0])


def _outputs(nargout, x):
    return x[:nargout] if nargout > 1 else x[0]


@bs("netcdf.getConstant")
def getconstant_(param_name):
    """the value of a netCDF constant, whose name can be without NC_ and in lowercase"""
    return float(_constant(param_name, "netcdf.getConstant"))


# ------------------------------------------------------------------ groups


@bs("netcdf.defGrp")
def defgrp_(parent, name):
    """creates a group: its identifier"""
    f, g = _group(parent, "netcdf.defGrp")
    if not f.writable:
        raise fail("NC_EPERM")
    if f.fmt == "netcdf4":
        _defining(f)
    return _ident(f.add_grp(g, text(name, "the group name", "netcdf.defGrp")))


@bs("netcdf.inqGrps")
def inqgrps_(ncid):
    """the identifiers of a group's groups"""
    return _row([_ident(s) for s in _group(ncid, "netcdf.inqGrps")[1].grps])


@bs("netcdf.inqNcid")
def inqncid_(ncid, gname):
    """the identifier of a group in this one"""
    s = _group(ncid, "netcdf.inqNcid")[1].grp(text(gname, "the group name", "netcdf.inqNcid"))
    if s is None:
        raise fail("NC_ENOGRP")
    return _ident(s)


@bs("netcdf.inqGrpName")
def inqgrpname_(ncid):
    """a group's name"""
    return Char(_group(ncid, "netcdf.inqGrpName")[1].name)


@bs("netcdf.inqGrpNameFull")
def inqgrpnamefull_(ncid):
    """a group's name with those of the groups it is in"""
    return Char(_group(ncid, "netcdf.inqGrpNameFull")[1].path())


@bs("netcdf.inqGrpParent")
def inqgrpparent_(ncid):
    """the identifier of the group that this one is in"""
    g = _group(ncid, "netcdf.inqGrpParent")[1]
    if g.parent is None:
        raise fail("NC_ENOGRP")
    return _ident(g.parent)


# ------------------------------------------------------------------ dimensions


@bs("netcdf.defDim")
def defdim_(*args):
    """refused (the top of this file says why)"""
    raise _err("netcdf.defDim is not supported in Sagebrush yet. nccreate creates dimensions, with its Dimensions option.")


def _visible(g):
    out = []
    while g is not None:
        out += g.dims
        g = g.parent
    return out


def _dim(g, dimid, who):
    n = _number(dimid, "a dimension ID", who) if not isinstance(dimid, int) else dimid
    d = next((d for d in _visible(g) if d.id == n), None)
    if d is None:
        raise fail("NC_EBADDIM")
    return d


@bi("netcdf.inqDim")
def inqdim_(nargout, ncid, dimid):
    """[dimname, dimlen]"""
    f, g = _group(ncid, "netcdf.inqDim")
    d = _dim(g, dimid, "netcdf.inqDim")
    return _outputs(nargout, [Char(d.name), float(f.dimlen(d))])


@bs("netcdf.inqDimID")
def inqdimid_(ncid, dimname):
    """a dimension's identifier"""
    d = _group(ncid, "netcdf.inqDimID")[1].find_dim(text(dimname, "the dimension name", "netcdf.inqDimID"))
    if d is None:
        raise fail("NC_EBADDIM")
    return float(d.id)


@bs("netcdf.inqDimIDs")
def inqdimids_(ncid, includeParents=False):
    """the identifiers of a group's dimensions, or of those above it too"""
    g = _group(ncid, "netcdf.inqDimIDs")[1]
    up = _flag(includeParents, "includeParents", "netcdf.inqDimIDs")
    return _row(sorted([d.id for d in (_visible(g) if up else g.dims)]))


@bs("netcdf.inqUnlimDims")
def inqunlimdims_(ncid):
    """the identifiers of the unlimited dimensions that a group sees"""
    return _row(sorted([d.id for d in _visible(_group(ncid, "netcdf.inqUnlimDims")[1]) if d.unlim]))


def _renaming(f, old, new):
    """before a name changes: outside define mode only a name that isn't longer fits"""
    if not f.writable:
        raise fail("NC_EPERM")
    if not f.define and f.fmt != "netcdf4" and len(new.encode("utf-8")) > len(old.encode("utf-8")):
        raise fail("NC_ENOTINDEFINE")


@bi("netcdf.renameDim")
def renamedim_(nargout, ncid, dimid, newName):
    """changes a dimension's name"""
    f, g = _group(ncid, "netcdf.renameDim")
    d = _dim(g, dimid, "netcdf.renameDim")
    new = text(newName, "the new name", "netcdf.renameDim")
    f.dim_name(d.grp, new)
    _renaming(f, d.name, new)
    f.touch()
    d.name = new
    return NOVAL


# ------------------------------------------------------------------ variables


@bs("netcdf.defVar")
def defvar_(ncid, varname, xtype, dimids):
    """creates a variable: its identifier"""
    who = "netcdf.defVar"
    f, g = _group(ncid, who)
    name = text(varname, "the variable name", who)
    t = _choice(xtype, "the type", who)
    dims = [_dim(g, k, who) for k in whole(dimids, "dimids", who)][::-1]
    _defining(f)
    return float(f.add_var(g, name, t, dims).id)


@bi("netcdf.inqVar")
def inqvar_(nargout, ncid, varid):
    """[varname, xtype, dimids, natts]"""
    v = _var(_group(ncid, "netcdf.inqVar")[1], varid, "netcdf.inqVar")
    if v.type not in TYPES and nargout > 1:
        raise _err("netcdf.inqVar: the type of '%s' is not supported in Sagebrush yet." % v.name)
    return _outputs(nargout, [Char(v.name), float(v.type), _row([d.id for d in v.dims[::-1]]), float(len(v.atts))])


@bs("netcdf.inqVarID")
def inqvarid_(ncid, varname):
    """a variable's identifier"""
    v = _group(ncid, "netcdf.inqVarID")[1].var(text(varname, "the variable name", "netcdf.inqVarID"))
    if v is None:
        raise fail("NC_ENOTVAR")
    return float(v.id)


@bs("netcdf.inqVarIDs")
def inqvarids_(ncid):
    """the identifiers of a group's variables"""
    return _row([v.id for v in _group(ncid, "netcdf.inqVarIDs")[1].vars])


@bi("netcdf.renameVar")
def renamevar_(nargout, ncid, varid, newName):
    """changes a variable's name"""
    f, g = _group(ncid, "netcdf.renameVar")
    v = _var(g, varid, "netcdf.renameVar")
    new = text(newName, "the new name", "netcdf.renameVar")
    if g.var(new) or g.grp(new):
        raise fail("NC_ENAMEINUSE")
    f.var_name(new)
    _renaming(f, v.name, new)
    f.touch()
    v.name = new
    return NOVAL


def _region(f, v, args, who):
    """0-based start, count and stride of a variable's region, slowest dimension first, from those arguments in MATLAB's
    order"""
    n = len(v.dims)
    out = []
    for x, what in zip(args, ("start", "count", "stride")):
        x = whole(x, what, who)
        if n == 0 and len(x) == 1:
            x = []
        if len(x) != n:
            raise _err("%s: %s must have one element for each of the variable's %d dimensions." % (who, what, n))
        out.append(x[::-1])
    if not out:
        return [0] * n, list(f.shape(v)), [1] * n
    return out[0], out[1] if len(out) > 1 else [1] * n, out[2] if len(out) > 2 else [1] * n


_CLASSES = ("double", "single", "int64", "uint64", "int32", "uint32", "int16", "uint16", "int8", "uint8", "char")


def _class_type(v, who):
    t = _text(v).lower()
    if t not in _CLASSES:
        raise _err("%s: '%s' is not an output type." % (who, t))
    return TYPE_OF[t]


@bs("netcdf.getVar")
def getvar_(ncid, varid, *args):
    """a variable's data, all of them or those that start, count and stride select, in a class of their own or a given one"""
    who = "netcdf.getVar"
    f, g = _group(ncid, who)
    v = _var(g, varid, who)
    to = None
    if args and _istext(args[-1]):
        to = _class_type(args[-1], who)
        args = args[:-1]
    if len(args) > 3:
        raise _err("netcdf.getVar: there are too many arguments.")
    _data_mode(f)
    s, c, t = _region(f, v, args, who)
    if to is not None and to != v.type:
        numeric(to)
        numeric(v.type)
    raw = f.read(v, s, c, t)
    if to is None or to == v.type:
        return to_value(raw, v.type, c)
    a = convert(numbers(raw.tobytes(), v.type), to)
    return to_value(np.frombuffer(a.tobytes(), dtype=np.uint8).reshape(tuple(c) + (TYPES[to][3],)), to, c)


@bi("netcdf.putVar")
def putvar_(nargout, ncid, varid, *args):
    """writes a variable's data, all of them or those that start, count and stride select"""
    who = "netcdf.putVar"
    f, g = _group(ncid, who)
    v = _var(g, varid, who)
    if not 1 <= len(args) <= 4:
        raise _err("netcdf.putVar: there must be from 3 to 6 arguments.")
    data = args[-1]
    if type(data) is Cell:
        raise _err("netcdf.putVar: variable-length data (NC_VLEN) are not supported in Sagebrush yet.")
    if not f.writable:
        raise fail("NC_EPERM")
    _data_mode(f)
    s, c, t = _region(f, v, args[:-1], who)
    raw = to_raw(data, v.type, who)
    size = TYPES[v.type][3]
    n = len(raw) if v.type == STRING else len(raw) // size
    if n != _prod(c):
        raise _err("netcdf.putVar: the data have %d elements, and the part of '%s' to write has %d." % (n, v.name, _prod(c)))
    f.write(v, raw if v.type == STRING else np.frombuffer(raw, dtype=np.uint8).reshape(tuple(c) + (size,)), s, c, t)
    return NOVAL


def _storage(ncid, varid, who):
    """a variable whose storage is to be defined"""
    f, g = _group(ncid, who)
    v = _var(g, varid, who)
    if f.fmt in CLASSIC_FORMATS:
        raise fail("NC_ENOTNC4")
    if not f.writable:
        raise fail("NC_EPERM")
    if v.fixed:
        raise fail("NC_ELATEDEF")
    _defining(f)
    f.touch()
    return f, v


@bi("netcdf.defVarChunking")
def defvarchunking_(nargout, ncid, varid, storage, chunkSizes=None):
    """sets a variable's storage, in chunks or in one block"""
    who = "netcdf.defVarChunking"
    f, v = _storage(ncid, varid, who)
    m = _choice(storage, "the storage", who)
    if m == 1:
        if v.shuffle or v.deflate or v.fletcher or any(d.unlim for d in v.dims):
            raise fail("NC_EINVAL")
        v.chunks = None
    elif m == 0:
        if chunkSizes is None:
            raise _err("netcdf.defVarChunking: chunk sizes are needed for the storage CHUNKED.")
        set_chunks(f, v, whole(chunkSizes, "chunkSizes", who)[::-1])
    else:
        raise fail("NC_EINVAL")
    return NOVAL


@bi("netcdf.inqVarChunking")
def inqvarchunking_(nargout, ncid, varid):
    """[storage, chunkSizes]"""
    v = _var(_group(ncid, "netcdf.inqVarChunking")[1], varid, "netcdf.inqVarChunking")
    return _outputs(nargout, [Char("contiguous" if v.chunks is None else "chunked"), _row([] if v.chunks is None else v.chunks[::-1])])


@bi("netcdf.defVarDeflate")
def defvardeflate_(nargout, ncid, varid, shuffle, deflate, deflateLevel):
    """sets a variable's compression"""
    who = "netcdf.defVarDeflate"
    f, v = _storage(ncid, varid, who)
    s, d = _flag(shuffle, "shuffle", who), _flag(deflate, "deflate", who)
    set_filters(f, v, s, _level(deflateLevel, who) if d else 0)
    return NOVAL


@bi("netcdf.inqVarDeflate")
def inqvardeflate_(nargout, ncid, varid):
    """[shuffle, deflate, deflateLevel]"""
    v = _var(_group(ncid, "netcdf.inqVarDeflate")[1], varid, "netcdf.inqVarDeflate")
    return _outputs(nargout, [v.shuffle, v.deflate > 0, float(v.deflate)])


@bi("netcdf.defVarFletcher32")
def defvarfletcher32_(nargout, ncid, varid, checksumSetting):
    """turns a variable's checksums on or off"""
    who = "netcdf.defVarFletcher32"
    f, v = _storage(ncid, varid, who)
    m = _choice(checksumSetting, "the setting", who)
    if m not in (0, 1):
        raise fail("NC_EINVAL")
    if v.type == STRING:
        raise _err("netcdf.defVarFletcher32: checksums can't be used for variables of the type NC_STRING.")
    set_filters(f, v, v.shuffle, v.deflate, m == 1)
    return NOVAL


@bs("netcdf.inqVarFletcher32")
def inqvarfletcher32_(ncid, varid):
    """whether a variable has checksums"""
    return Char("FLETCHER32" if _var(_group(ncid, "netcdf.inqVarFletcher32")[1], varid, "netcdf.inqVarFletcher32").fletcher else "NOCHECKSUM")


@bi("netcdf.defVarFill")
def defvarfill_(nargout, ncid, varid, noFillMode, fillValue=None):
    """sets a variable's fill value, or turns filling off"""
    who = "netcdf.defVarFill"
    f, g = _group(ncid, who)
    v = _var(g, varid, who)
    if v.fixed:
        raise fail("NC_ELATEDEF")
    _defining(f)
    if _flag(noFillMode, "noFillMode", who):
        if v.type == STRING:
            raise _err("netcdf.defVarFill: filling can't be turned off for the type NC_STRING.")
        f.touch()
        v.nofill = True
        return NOVAL
    if fillValue is None:
        raise _err("netcdf.defVarFill: a fill value is needed.")
    # (the page: the fill value has the variable's class; a double that the class holds exactly is let through)
    if _isnumlike(fillValue) and not _istext(fillValue) and _m._dtclass(_arr(fillValue).dtype) not in (TYPES[v.type][1], "double"):
        raise fail("NC_EBADTYPE")
    a = make_att("_FillValue", fillValue, v.type, who)
    if a.type not in (CHAR, STRING) and a.count() == 1 and TYPES[a.type][1] not in ("double", "single"):
        x = _arr(fillValue).reshape(-1)
        if not np.all(x.astype(np.float64) == numbers(a.data, a.type).astype(np.float64)):
            raise fail("NC_ERANGE")
    f.put_att(v, a)
    v.nofill = False
    return NOVAL


@bi("netcdf.inqVarFill")
def inqvarfill_(nargout, ncid, varid):
    """[noFillMode, fillValue]"""
    f, g = _group(ncid, "netcdf.inqVarFill")
    v = _var(g, varid, "netcdf.inqVarFill")
    if v.unread:
        raise _err("The variable '%s' can't be read: %s." % (v.name, v.unread))
    if nargout < 2:
        return v.nofill
    a = v.att("_FillValue")
    if a is not None and a.type == v.type and a.count() == 1:
        value = att_value(a)
    elif v.type == STRING:
        value = _m.Str("")
    else:
        s = getattr(v, "store", None)
        b = s.fill if s is not None and s.fill is not None else None
        if b is None:
            off, v.nofill = v.nofill, False
            b = v.fill_bytes()
            v.nofill = off
        value = to_value(np.frombuffer(b, dtype=np.uint8), v.type, [])
    return [v.nofill, value]


# ------------------------------------------------------------------ attributes


def _set_att(f, obj, a):
    """an attribute's value: outside define mode only in the place of one at least as long"""
    if not f.writable:
        raise fail("NC_EPERM")
    old = obj.att(a.name)
    if old is None or len(a.data) > len(old.data):
        _defining(f)
    f.put_att(obj, a)


@bi("netcdf.putAtt")
def putatt_(nargout, ncid, varid, attname, attvalue, xtype=None):
    """writes an attribute"""
    who = "netcdf.putAtt"
    f, g = _group(ncid, who)
    obj = _owner(g, varid, who)
    if type(attvalue) is Cell:
        raise _err("netcdf.putAtt: variable-length data (NC_VLEN) are not supported in Sagebrush yet.")
    t = None if xtype is None else _choice(xtype, "the type", who)
    if t is not None and t not in TYPES:
        raise fail("NC_EBADTYPE")
    _set_att(f, obj, make_att(text(attname, "the attribute name", who), attvalue, t, who))
    return NOVAL


@bs("netcdf.getAtt")
def getatt_(ncid, varid, attname, output_type=None):
    """an attribute's value"""
    a = _attribute(_group(ncid, "netcdf.getAtt")[1], varid, attname, "netcdf.getAtt")
    return att_value(a, None if output_type is None else _class_type(output_type, "netcdf.getAtt"))


@bi("netcdf.inqAtt")
def inqatt_(nargout, ncid, varid, attname):
    """[xtype, attlen]"""
    a = _attribute(_group(ncid, "netcdf.inqAtt")[1], varid, attname, "netcdf.inqAtt")
    return _outputs(nargout, [float(a.type), float(a.count())])


@bs("netcdf.inqAttID")
def inqattid_(ncid, varid, attname):
    """an attribute's number"""
    g = _group(ncid, "netcdf.inqAttID")[1]
    a = _attribute(g, varid, attname, "netcdf.inqAttID")
    return float([x is a for x in _owner(g, varid, "netcdf.inqAttID").atts].index(True))


@bs("netcdf.inqAttName")
def inqattname_(ncid, varid, attnum):
    """an attribute's name, from its number"""
    atts = _owner(_group(ncid, "netcdf.inqAttName")[1], varid, "netcdf.inqAttName").atts
    n = _number(attnum, "attnum", "netcdf.inqAttName")
    if not 0 <= n < len(atts):
        raise fail("NC_ENOTATT")
    return Char(atts[n].name)


@bi("netcdf.renameAtt")
def renameatt_(nargout, ncid, varid, oldName, newName):
    """changes an attribute's name"""
    who = "netcdf.renameAtt"
    f, g = _group(ncid, who)
    a = _attribute(g, varid, oldName, who)
    obj = _owner(g, varid, who)
    new = text(newName, "the new name", who)
    if obj.att(new) is not None:
        raise fail("NC_ENAMEINUSE")
    if "_FillValue" in (a.name, new) and type(obj) is Var:
        raise _err("netcdf.renameAtt: Sagebrush does not rename an attribute from or to _FillValue.")
    f.att_name(new)
    _renaming(f, a.name, new)
    f.touch()
    a.name = new
    return NOVAL


@bi("netcdf.delAtt")
def delatt_(nargout, ncid, varid, attName):
    """removes an attribute"""
    f, g = _group(ncid, "netcdf.delAtt")
    _defining(f)
    a = _attribute(g, varid, attName, "netcdf.delAtt")
    f.touch()
    atts = _owner(g, varid, "netcdf.delAtt").atts
    del atts[[x is a for x in atts].index(True)]
    return NOVAL


@bi("netcdf.copyAtt")
def copyatt_(nargout, ncid_in, varid_in, attname, ncid_out, varid_out):
    """copies an attribute to another variable or file"""
    who = "netcdf.copyAtt"
    a = _attribute(_group(ncid_in, who)[1], varid_in, attname, who)
    f, g = _group(ncid_out, who)
    _set_att(f, _owner(g, varid_out, who), Att(a.name, a.type, a.data))
    return NOVAL
