"""MATLAB's low-level HDF5 functions, H5F.open, H5D.read, H5S.select_hyperslab and the others, with HDF5's own order of
dimensions (lib/_matlab_hdf5.py reads and writes the files).

Rules: MathWorks' pages of the packages H5, H5A, H5D, H5DS, H5F, H5G, H5I, H5L, H5ML, H5O, H5P, H5R, H5S, H5T and H5Z, and
The HDF Group's reference manual for the library's functions they name.  An identifier is an object of its own class,
not a number: the library's numbers are beyond what Sagebrush's int64 holds exactly.
"""

import os
import sys
import weakref

import numpy as np

import _matlab as _m
import _matlab_hdf5 as h5
from _matlab import Cell, Char, HandleObj, Str, StrArr, Struct, _err
from _matlab_fn import _hdf5 as c
from _matlab_fn._hdf5 import bi, outs, row

NOVAL = _m.NOVAL
UNLIMITED = -1.0

# the constants the functions take by name, with the numbers the library gives them
CONSTANTS = {
    "H5F_ACC_RDONLY": 0, "H5F_ACC_RDWR": 1, "H5F_ACC_TRUNC": 2, "H5F_ACC_EXCL": 4, "H5F_ACC_SWMR_WRITE": 32, "H5F_ACC_SWMR_READ": 64,
    "H5F_SCOPE_LOCAL": 0, "H5F_SCOPE_GLOBAL": 1, "H5F_LIBVER_EARLIEST": 0, "H5F_LIBVER_V18": 1, "H5F_LIBVER_V110": 2,
    "H5F_LIBVER_V112": 3, "H5F_LIBVER_V114": 4, "H5F_LIBVER_LATEST": 4,
    "H5S_UNLIMITED": -1, "H5S_ALL": 0, "H5S_SCALAR": 0, "H5S_SIMPLE": 1, "H5S_NULL": 2, "H5S_NO_CLASS": -1,
    "H5S_SELECT_SET": 0, "H5S_SELECT_OR": 1, "H5S_SELECT_AND": 2, "H5S_SELECT_XOR": 3, "H5S_SELECT_NOTB": 4, "H5S_SELECT_NOTA": 5,
    "H5S_SELECT_APPEND": 6, "H5S_SELECT_PREPEND": 7, "H5S_SEL_NONE": 0, "H5S_SEL_POINTS": 1, "H5S_SEL_HYPERSLABS": 2, "H5S_SEL_ALL": 3,
    "H5D_COMPACT": 0, "H5D_CONTIGUOUS": 1, "H5D_CHUNKED": 2, "H5D_VIRTUAL": 3, "H5D_ALLOC_TIME_DEFAULT": 0, "H5D_ALLOC_TIME_EARLY": 1,
    "H5D_ALLOC_TIME_LATE": 2, "H5D_ALLOC_TIME_INCR": 3, "H5D_FILL_TIME_ALLOC": 0, "H5D_FILL_TIME_NEVER": 1, "H5D_FILL_TIME_IFSET": 2,
    "H5D_FILL_VALUE_UNDEFINED": 0, "H5D_FILL_VALUE_DEFAULT": 1, "H5D_FILL_VALUE_USER_DEFINED": 2, "H5D_SPACE_STATUS_NOT_ALLOCATED": 0,
    "H5D_SPACE_STATUS_PART_ALLOCATED": 1, "H5D_SPACE_STATUS_ALLOCATED": 2,
    "H5T_INTEGER": 0, "H5T_FLOAT": 1, "H5T_TIME": 2, "H5T_STRING": 3, "H5T_BITFIELD": 4, "H5T_OPAQUE": 5, "H5T_COMPOUND": 6,
    "H5T_REFERENCE": 7, "H5T_ENUM": 8, "H5T_VLEN": 9, "H5T_ARRAY": 10, "H5T_ORDER_LE": 0, "H5T_ORDER_BE": 1, "H5T_ORDER_VAX": 2,
    "H5T_ORDER_MIXED": 3, "H5T_ORDER_NONE": 4, "H5T_SGN_NONE": 0, "H5T_SGN_2": 1, "H5T_PAD_ZERO": 0, "H5T_PAD_ONE": 1,
    "H5T_PAD_BACKGROUND": 2, "H5T_NORM_IMPLIED": 0, "H5T_NORM_MSBSET": 1, "H5T_NORM_NONE": 2, "H5T_STR_NULLTERM": 0,
    "H5T_STR_NULLPAD": 1, "H5T_STR_SPACEPAD": 2, "H5T_CSET_ASCII": 0, "H5T_CSET_UTF8": 1, "H5T_DIR_ASCEND": 1, "H5T_DIR_DESCEND": 2,
    "H5T_VARIABLE": -1, "H5Z_FILTER_DEFLATE": 1, "H5Z_FILTER_SHUFFLE": 2, "H5Z_FILTER_FLETCHER32": 3, "H5Z_FILTER_SZIP": 4,
    "H5Z_FILTER_NBIT": 5, "H5Z_FILTER_SCALEOFFSET": 6, "H5Z_FLAG_MANDATORY": 0, "H5Z_FLAG_OPTIONAL": 1,
    "H5Z_FILTER_CONFIG_ENCODE_ENABLED": 1, "H5Z_FILTER_CONFIG_DECODE_ENABLED": 2, "H5_INDEX_NAME": 0, "H5_INDEX_CRT_ORDER": 1,
    "H5_ITER_INC": 0, "H5_ITER_DEC": 1, "H5_ITER_NATIVE": 2, "H5L_TYPE_HARD": 0, "H5L_TYPE_SOFT": 1, "H5L_TYPE_EXTERNAL": 64,
    "H5O_TYPE_GROUP": 0, "H5O_TYPE_DATASET": 1, "H5O_TYPE_NAMED_DATATYPE": 2, "H5R_OBJECT": 0, "H5R_DATASET_REGION": 1,
    "H5P_CRT_ORDER_TRACKED": 1, "H5P_CRT_ORDER_INDEXED": 2, "H5F_CLOSE_DEFAULT": 0, "H5F_CLOSE_WEAK": 1, "H5F_CLOSE_SEMI": 2,
    "H5F_CLOSE_STRONG": 3, "H5F_RFIC_UNUSUAL_NUM_UNUSED_NUMERIC_BITS": 1, "H5F_RFIC_ALL": 1, "H5I_FILE": 1, "H5I_GROUP": 2,
    "H5I_DATATYPE": 3, "H5I_DATASPACE": 4, "H5I_DATASET": 5, "H5P_DEFAULT": 0,
}

_NATIVE = {"CHAR": (1, True), "SCHAR": (1, True), "UCHAR": (1, False), "SHORT": (2, True), "USHORT": (2, False), "INT": (4, True),
           "UINT": (4, False), "LONG": (8, True), "ULONG": (8, False), "LLONG": (8, True), "ULLONG": (8, False), "INT8": (1, True),
           "UINT8": (1, False), "INT16": (2, True), "UINT16": (2, False), "INT32": (4, True), "UINT32": (4, False), "INT64": (8, True),
           "UINT64": (8, False)}


def predefined(name):
    """a new copy of a predefined datatype, or None"""
    if name.startswith("H5T_NATIVE_"):
        k = name[11:]
        if k in _NATIVE:
            return h5.int_type(*_NATIVE[k])
        if k in ("FLOAT", "DOUBLE"):
            return h5.float_type(4 if k == "FLOAT" else 8)
        if k in ("B8", "B16", "B32", "B64"):
            return h5.Type(h5.BITFIELD, int(k[1:]) // 8)
    if name in ("H5T_C_S1", "H5T_FORTRAN_S1"):
        return h5.string_type(1, strpad=2 if "FORTRAN" in name else 0)
    if name in ("H5T_STD_REF_OBJ", "H5T_STD_REF_DSETREG"):
        return h5.Type(h5.REFERENCE, 8 if name.endswith("OBJ") else 12, ref=0 if name.endswith("OBJ") else 1)
    e = {"LE": "<", "BE": ">"}.get(name[-2:])
    k = name[:-2]
    if e:
        for bits in (8, 16, 32, 64):
            if k == "H5T_STD_I%d" % bits or k == "H5T_STD_U%d" % bits:
                return h5.int_type(bits // 8, k[8] == "I", e)
            if k == "H5T_STD_B%d" % bits:
                return h5.Type(h5.BITFIELD, bits // 8, order=e)
            if k == "H5T_IEEE_F%d" % bits and bits > 8:
                return h5.float_type(bits // 8, e)
    return None


TYPE_NAMES = (["H5T_NATIVE_" + k for k in _NATIVE] + ["H5T_NATIVE_FLOAT", "H5T_NATIVE_DOUBLE"] +
              ["H5T_NATIVE_B%d" % b for b in (8, 16, 32, 64)] + ["H5T_C_S1", "H5T_FORTRAN_S1", "H5T_STD_REF_OBJ", "H5T_STD_REF_DSETREG"] +
              ["H5T_STD_%s%d%s" % (k, b, e) for k in "IUB" for b in (8, 16, 32, 64) for e in ("LE", "BE")] +
              ["H5T_IEEE_F%d%s" % (b, e) for b in (16, 32, 64) for e in ("LE", "BE")])

PLIST_CLASSES = {
    "H5P_ATTRIBUTE_CREATE": "attribute create", "H5P_DATASET_ACCESS": "dataset access", "H5P_DATASET_CREATE": "dataset create",
    "H5P_DATASET_XFER": "data transfer", "H5P_DATATYPE_CREATE": "datatype create", "H5P_DATATYPE_ACCESS": "datatype access",
    "H5P_FILE_MOUNT": "file mount", "H5P_FILE_CREATE": "file create", "H5P_FILE_ACCESS": "file access", "H5P_GROUP_CREATE": "group create",
    "H5P_GROUP_ACCESS": "group access", "H5P_LINK_CREATE": "link create", "H5P_LINK_ACCESS": "link access", "H5P_OBJECT_COPY": "object copy",
    "H5P_OBJECT_CREATE": "object create", "H5P_STRING_CREATE": "string create"}


# ------------------------------------------------------------------ identifiers


class Open:
    """one opening of a file.  What is opened through it belongs to it, and H5I.get_file_id gives its identifier"""

    def __init__(self, f, name):
        self.f = f
        self.name = name
        self.entry = None


class Entry:
    """the library's identifier, with its count of references: several of MATLAB's identifier objects can stand for it"""
    count = 0

    def __init__(self):
        Entry.count += 1
        self.number = float(Entry.count)
        self.refs = 1
        self.f = self.o = None

    def hold(self, f, o):
        self.f, self.o = f, o
        h5.hold(f, o)

    def drop(self, n=1):
        if self.refs > 0:
            self.refs = max(0, self.refs - n)
            if self.refs == 0 and self.f is not None:
                h5.release(self.f, self.o)
        return self.refs


class Id(HandleObj):
    """an HDF5 identifier: a file, a group, a dataset, a datatype, a dataspace, an attribute, a property list or its class"""
    _mclass = "H5ML.id"

    def __init__(self, kind, top=None, entry=None, **k):
        if entry is None:
            entry = Entry()
        else:
            entry.refs += 1
        self.entry = entry
        HandleObj.__init__(self)
        self.props["identifier"] = entry.number
        self.kind = kind
        self.top = top
        self.f = top.f if top is not None else None
        self.o = self.t = self.sp = self.sel = self.pl = self.attr = None
        self.path = ""
        self.offset = None
        self.unset = False
        for a, v in k.items():
            setattr(self, a, v)
        if self.f is not None and entry.f is None:
            entry.hold(self.f, self.o)
        self.part = Part(self, entry)

    @property
    def valid(self):
        return self.entry.refs > 0

    @valid.setter
    def valid(self, x):
        pass

    def drop(self):
        self.part.own = max(0, self.part.own - 1)
        return self.entry.drop()


class Part:
    """the references to an identifier that end with one of MATLAB's identifier objects"""

    def __init__(self, v, entry):
        self.entry = entry
        self.own = 1
        self.ref = weakref.ref(v)
        if len(_parts) >= _full[0]:
            _parts[:] = [p for p in _parts if p.own and p.entry.refs]
            for p in _parts:
                if p.ref() is None:
                    p.end()
            _full[0] = 2 * len(_parts) + 1000
        _parts.append(self)

    def end(self):
        n, self.own = self.own, 0
        self.entry.drop(n)


_parts = []
_full = [1000]


def sweep(*keep):
    """close the identifiers that no variable holds any more, as MATLAB does when the last one goes (nothing tells of
    that here).  The variables of a running function can't be seen: while there is one, only what the garbage
    collector has taken already is known to be gone"""
    parts = [p for p in _parts if p.own and p.entry.refs]
    held = None if _in_function() else _held(keep)
    for p in parts:
        v = p.ref()
        if v is None or held is not None and id(v) not in held:
            p.end()


h5.leftover[0] = sweep


def _in_function():
    f = sys._getframe(1)
    ws = _m._workspace()
    while f is not None:
        if f.f_code.co_name != "<module>" and (f.f_globals is ws or "_mpath" in f.f_globals):
            return True
        f = f.f_back
    return False


_PLAIN = (bool, int, float, complex, str, bytes, type(None), np.ndarray, np.dtype, type, type(os), _m.Builtin, h5.File, h5.Object)


def _held(keep):
    """the id()s of the identifier objects that the variables of the workspace, global and persistent ones lead to;
    None when something among them can't be looked into"""
    held, seen = set(), set()
    todo = [_m._workspace(), _m._globals, _m._persistents, keep]
    while todo:
        x = todo.pop()
        if isinstance(x, _PLAIN) or id(x) in seen:
            continue
        seen.add(id(x))
        t = type(x)
        if t is Id:
            held.add(id(x))
        elif isinstance(x, dict):
            todo.extend(x.values())
            todo.extend(x.keys())
        elif isinstance(x, (list, tuple, set, frozenset)):
            todo.extend(x)
        elif t is _m.Anon:
            # (what it captured are its defaults)
            todo += [x.f.__kwdefaults__, x.f.__defaults__]
        elif t is _m.Function or t is type(_held):
            g = x.f if t is _m.Function else x
            if "<locals>" in g.__qualname__:
                return None
            todo += [g.__kwdefaults__, g.__defaults__]
        else:
            d = getattr(x, "__dict__", None)
            slots = [n for k in t.__mro__ for n in ((k.__dict__.get("__slots__") or ()) if type(k.__dict__.get("__slots__")) is not str
                                                     else (k.__dict__["__slots__"],))]
            if d is None and not slots and t.__mro__[:-1] != (t,):
                return None
            todo.append(d)
            todo += [getattr(x, n, None) for n in slots]
    return held


def ident(v, *kinds):
    """an open identifier of one of the kinds"""
    if type(v) is not Id:
        raise _err("The argument must be an HDF5 identifier (%s), not %s." % (" or ".join(kinds) or "of any kind", _m.class_(v)))
    if not v.valid:
        raise _err("The HDF5 identifier is closed.")
    if kinds and v.kind not in kinds:
        raise _err("The HDF5 identifier is a %s, where a %s is needed." % (v.kind, " or ".join(kinds)))
    return v


def close(v, *kinds):
    ident(v, *kinds).drop()
    return NOVAL


LOC = ("file", "group")
OBJ = ("group", "dataset", "datatype")


def loc_object(v):
    """the object a location identifier stands for: a file's is its root group"""
    v = ident(v, "file", *OBJ)
    if v.kind == "file":
        return v.f, v.f.root, "/"
    if v.o is None:
        raise _err("The datatype is not a named datatype of a file.")
    return v.f, v.o, v.path


def join(base, name):
    return "/" + "/".join(h5.components(name if name.startswith("/") else base + "/" + name))


def open_object(v, name, *kinds):
    f, o, base = loc_object(v)
    name = _m._text(name, "for the object's name")
    x = f.resolve(o, name)
    if x is None:
        raise _err("The object '%s' is not in the file." % name)
    if kinds and x.kind not in kinds:
        raise _err("'%s' is a %s, not a %s." % (name, x.kind, " or ".join(kinds)))
    return object_id(v.top, x, join(base, name))


def object_id(top, x, path):
    r = Id(x.kind, top, o=x, path=path)
    if x.kind == "datatype":
        r.t = x.type
        r.t.addr, r.t.locked = x.addr, True
    return r


def writable(v):
    """the file of an identifier, for a change"""
    v.f.want_write()
    if _m._latex[0]:
        raise _err("Code in a LaTeX document can't write files. It works in a .m file or a notebook.")
    return v.f


# ------------------------------------------------------------------ arguments


def constant(v, what="constant", *names):
    """a constant's value, given by its name ("A|B" for both) or as a number"""
    if _m._istext(v):
        x = 0
        for p in _m._text(v).split("|"):
            p = p.strip()
            if p not in CONSTANTS or names and p not in names:
                raise _err("'%s' is not a %s." % (p, what) if not names else "'%s' is not one of %s." % (p, ", ".join(names)))
            x = CONSTANTS[p] if CONSTANTS[p] < 0 else x | CONSTANTS[p]
        return x
    x = c.whole(v, "The " + what)
    if len(x) != 1 or names and x[0] not in [CONSTANTS[n] for n in names]:
        raise _err("The %s must be one of %s." % (what, ", ".join(names)) if names else "The %s must be a scalar." % what)
    return x[0]


def dims_arg(v, what, unlimited=False):
    """a vector of sizes: ints, None for H5S_UNLIMITED where that may be"""
    if type(v) is Cell or type(v) is StrArr or _m._istext(v):
        items = list(v.a) if type(v) is Cell else [Str(s) for s in v.a] if type(v) is StrArr else [v]
        out = [constant(x, what) if _m._istext(x) else c.whole(x, what)[0] for x in items]
    else:
        out = [-1 if x == float("inf") and unlimited else x for x in c.reals(v, what)]
    r = []
    for x in out:
        if unlimited and x == -1:
            r.append(None)
        elif x != x or x < 0 or x == float("inf") or x != int(x):
            raise _err("%s must be nonnegative whole numbers." % what)
        else:
            r.append(int(x))
    return r


def is_empty(v):
    return type(v) is np.ndarray and v.size == 0


def type_arg(v):
    """a datatype, given by an identifier or a predefined name"""
    if _m._istext(v):
        t = predefined(_m._text(v))
        if t is None:
            raise _err("'%s' is not a predefined HDF5 datatype that Sagebrush has." % _m._text(v))
        return t
    v = ident(v, "datatype", "dataset")
    return v.o.type if v.kind == "dataset" else v.t


def plist_arg(v, cls):
    """a property list's values: the defaults for "H5P_DEFAULT"."""
    if _m._istext(v) and _m._text(v) == "H5P_DEFAULT" or type(v) is float and v == 0:
        return defaults(cls)
    v = ident(v, "property list")
    if v.pl["class"] != cls:
        raise _err("The property list is of the class '%s', where '%s' is needed." % (PLIST_CLASSES[v.pl["class"]], PLIST_CLASSES[cls]))
    return v.pl


def no_plist(*vs):
    """property lists with nothing for Sagebrush to follow"""
    for v in vs:
        if not (_m._istext(v) and _m._text(v) == "H5P_DEFAULT" or type(v) is float and v == 0):
            ident(v, "property list")


def text_arg(v, what="name"):
    return _m._text(v, "for the " + what)


def encoding_args(args):
    if len(args) not in (0, 2) or args and (text_arg(args[0]).lower() != "textencoding" or text_arg(args[1]).lower() not in ("utf-8", "system")):
        raise _err("The last arguments must be 'TextEncoding' and 'UTF-8' or 'system'.")


def modifiable(v):
    v = ident(v, "datatype")
    if v.t.locked or v.t.addr is not None:
        raise _err("The datatype can't be changed: it is locked, a predefined one, or that of a dataset, an attribute or the file. "
                   "Change a copy made with H5T.copy.")
    return v.t


# ------------------------------------------------------------------ H5F


def file_id(f, name):
    """an identifier of a file just acquired, which is held once then"""
    v = top_id(Open(f, name))
    h5.release(f)
    return v


def top_id(top):
    """the identifier of a file's opening: the one there is, with one more reference to it, or a new one"""
    e = top.entry
    v = Id("file", top, e if e is not None and e.refs > 0 else None, path="/")
    top.entry = v.entry
    return v


@bi("H5F.create")
def f_create(nargout, name, flags="H5F_ACC_EXCL", fcpl="H5P_DEFAULT", fapl="H5P_DEFAULT"):
    """H5F.create(filename, flags, fcplID, faplID): a new file, open for reading and writing"""
    name = text_arg(name, "file name")
    if c.is_url(name):
        raise _err("Reading or writing HDF5 files over the network is not supported in Sagebrush.")
    fl = constant(Char(flags) if type(flags) is str else flags, "flag", "H5F_ACC_TRUNC", "H5F_ACC_EXCL")
    lists = [plist_arg(Char(v) if type(v) is str else v, k) for v, k in ((fcpl, "H5P_FILE_CREATE"), (fapl, "H5P_FILE_ACCESS"))]
    if fl == 4 and os.path.lexists(name):
        raise _err("H5F.create: the file '%s' already exists." % name)
    f = c.acquire(name, True, True)
    f.lists = [dict(p) for p in lists]
    return file_id(f, name)


@bi("H5F.open")
def f_open(nargout, name, flags=None, fapl=None):
    """H5F.open(filename, flags, faplID): an existing file, for reading unless flags say otherwise"""
    fl = constant(flags, "flag", "H5F_ACC_RDONLY", "H5F_ACC_RDWR") if flags is not None else 0
    a = plist_arg(fapl, "H5P_FILE_ACCESS") if fapl is not None else defaults("H5P_FILE_ACCESS")
    p = c.find_file(name)
    if h5.open_mode(p) is not None:
        sweep()
    f = c.acquire(p, fl == 1)
    if not hasattr(f, "lists"):
        f.lists = [defaults("H5P_FILE_CREATE"), dict(a)]
    return file_id(f, p)


@bi("H5F.close")
def f_close(nargout, fid):
    """H5F.close(fileID)"""
    return close(fid, "file")


@bi("H5F.flush")
def f_flush(nargout, oid, scope):
    """H5F.flush(objID, scope): everything is in the file after it"""
    constant(scope, "scope", "H5F_SCOPE_LOCAL", "H5F_SCOPE_GLOBAL")
    v = ident(oid)
    if v.f is not None and v.f.write_ok:
        v.f.flush()
    return NOVAL


@bi("H5F.get_filesize")
def f_size(nargout, fid):
    """H5F.get_filesize(fileID): the file's bytes"""
    f = ident(fid, "file").f
    f.sync()
    return float(f.size())


@bi("H5F.get_name")
def f_name(nargout, oid):
    """H5F.get_name(objID): the name of the file an object is in"""
    v = ident(oid)
    if v.f is None:
        raise _err("H5F.get_name: the identifier belongs to no file.")
    return Char(v.top.name)


@bi("H5F.get_intent")
def f_intent(nargout, fid):
    """H5F.get_intent(fileID): the file's access mode, 0 (reading) or 1, which all of its identifiers share"""
    return float(ident(fid, "file").f.write_ok)


@bi("H5F.get_access_plist")
def f_access(nargout, fid):
    """H5F.get_access_plist(fileID)"""
    return Id("property list", pl=dict(ident(fid, "file").f.lists[1]))


@bi("H5F.get_create_plist")
def f_creation(nargout, fid):
    """H5F.get_create_plist(fileID)"""
    f = ident(fid, "file").f
    return Id("property list", pl=dict(f.lists[0], sizes=(f.so, f.sl), userblock=getattr(f, "sb", 0)))


@bi("H5F.is_hdf5")
def f_is(nargout, name):
    """H5F.is_hdf5(filename): 1 for an HDF5 file, 0 for another, -1 for none"""
    name = text_arg(name, "file name")
    if c.is_url(name):
        raise _err("Reading HDF5 files over the network is not supported in Sagebrush: download the file first.")
    p = _m._data_file(name)
    return -1.0 if p is None else float(h5.is_hdf5(p))


@bi("H5F.reopen")
def f_reopen(nargout, fid):
    """H5F.reopen(fileID): another identifier of an open file"""
    v = ident(fid, "file")
    return top_id(Open(v.f, v.top.name))


# ------------------------------------------------------------------ H5G


def new_link(v, name, lcpl, make):
    """link what make() gives under name, with the groups on the way when the list asks for them"""
    f, o, base = loc_object(ident(v, *LOC))
    writable(v)
    name = text_arg(name)
    parts = h5.new_name(name)
    g = f.root if name.startswith("/") else o
    for p in parts[:-1]:
        k = g.links().get(p)
        if k is not None:
            g = f.follow(g, k)
            if g is None or g.kind != "group":
                raise _err("'%s' is not a group." % p)
        elif lcpl["intermediate"]:
            from _matlab_fn.files_hdf5 import new_group
            g = new_group(f, g, p)
        else:
            raise _err("The group '%s' does not exist." % p)
    if parts[-1] in g.links():
        raise _err("The name '%s' already exists." % name)
    k = make(f)
    k.name = parts[-1]
    k.cset = 1 if lcpl["encoding"] or any(ord(x) > 127 for x in k.name) else 0
    g.add_link(k)
    return f, k, join(base, name)


def new_object(v, name, lcpl, make):
    f, k, path = new_link(v, name, lcpl, lambda f: h5.Link("", "hard", make(f).addr))
    return object_id(v.top, f.object(k.target), path)


@bi("H5G.create")
def g_create(nargout, loc, name, *args):
    """H5G.create(locID, name, lcplID, gcplID, gaplID): a new group; or H5G.create(locID, name, size)"""
    if len(args) not in (1, 3):
        raise _err("H5G.create takes 3 or 5 arguments.")
    lcpl, gcpl = defaults("H5P_LINK_CREATE"), defaults("H5P_GROUP_CREATE")
    if len(args) == 3:
        lcpl, gcpl = plist_arg(args[0], "H5P_LINK_CREATE"), plist_arg(args[1], "H5P_GROUP_CREATE")
        no_plist(args[2])
    return new_object(loc, name, lcpl, lambda f: f.new_object(h5.group_messages(bool(gcpl["link_order"]))))


@bi("H5G.open")
def g_open(nargout, loc, name, gapl=None):
    """H5G.open(locID, name, gaplID): an existing group"""
    if gapl is not None:
        no_plist(gapl)
    return open_object(loc, name, "group")


@bi("H5G.close")
def g_close(nargout, gid):
    """H5G.close(groupID)"""
    return close(gid, "group")


@bi("H5G.get_info")
def g_info(nargout, gid):
    """H5G.get_info(groupID): how a group stores its links, their number and the largest creation order"""
    _, o, _ = loc_object(ident(gid, *LOC))
    info = o.find(h5.M_LINKINFO)
    tracked = info is not None and info[1] & 1
    n = len(o.links())
    kind = 0 if info is None else 2 if n and not any(m[0] == h5.M_LINK for m in o.msgs) else 1
    d = {"storage_type": float(kind), "nlinks": float(n), "max_corder": float(h5._uint(info, 2, 8) if tracked else 0)}
    return Struct([d], (1, 1), list(d))


@bi("H5G.get_create_plist")
def g_creation(nargout, gid):
    """H5G.get_create_plist(groupID): the properties the group was created with"""
    info = ident(gid, "group").o.find(h5.M_LINKINFO)
    return Id("property list", pl={"class": GCPL, "link_order": info[1] & 3 if info is not None else 0})


# ------------------------------------------------------------------ H5D


@bi("H5D.create")
def d_create(nargout, loc, name, typ, space, *args):
    """H5D.create(locID, name, typeID, spaceID, dcplID), or with lcplID, dcplID and daplID: a new dataset"""
    if len(args) not in (1, 3):
        raise _err("H5D.create takes 5 or 7 arguments.")
    lcpl = plist_arg(args[0], "H5P_LINK_CREATE") if len(args) == 3 else defaults("H5P_LINK_CREATE")
    p = plist_arg(args[-1] if len(args) == 1 else args[1], "H5P_DATASET_CREATE")
    if len(args) == 3:
        no_plist(args[2])
    t = type_arg(typ)
    sp = extent_arg(space)
    layout = p["layout"]
    chunk = p["chunk"] or ()
    if t.addr is not None and (type(typ) is not Id or typ.f is not ident(loc, *LOC).f):
        t = t.copy()
    dims = sp.shape()
    if layout == h5.CHUNKED:
        if sp.dims is None or not sp.dims:
            raise _err("H5D.create: a chunked dataset needs at least one dimension.")
        if len(chunk) != len(dims):
            raise _err("H5D.create: the chunks must have as many dimensions as the dataspace.")
        if any(m is not None and k > m for k, m in zip(chunk, sp.maxdims)):
            raise _err("H5D.create: a chunk must not be larger than a dimension of fixed size.")
    elif layout == h5.VIRTUAL:
        raise _err("H5D.create: virtual datasets are not supported in Sagebrush.")
    elif sp.dims is not None and sp.maxdims != sp.dims:
        raise _err("H5D.create: a dataset that can grow must have the chunked layout.")
    filters = []
    for fid, fl, cd in p["filters"]:
        if fid not in (h5.DEFLATE, h5.SHUFFLE, h5.FLETCHER32):
            raise _err("H5D.create: the filter %s is not supported in Sagebrush." % h5.FILTER_NAMES.get(fid, fid))
        filters.append((fid, fl, "", [t.size] if fid == h5.SHUFFLE else cd))
    if filters and layout != h5.CHUNKED:
        raise _err("H5D.create: filters need the chunked layout.")
    fill = p["fill"]
    if type(fill) is tuple:
        ft, v = fill
        if ft.cls in (h5.INT, h5.FLOAT) and t.cls in (h5.INT, h5.FLOAT):
            fill = c.pack_numbers(t, c.numbers(ft, v))
        elif ft.key() == t.key() and not t.detect(h5.VLEN):
            fill = v
        else:
            raise _err("H5D.create: a fill value of another type than the dataset's is not supported in Sagebrush.")
    if layout == h5.COMPACT and t.detect(h5.VLEN):
        raise _err("H5D.create: compact datasets of variable-length data are not supported in Sagebrush.")
    if layout == h5.COMPACT and p["alloc_time"] > 1:
        raise _err("H5D.create: a compact dataset must have the allocation time \"H5D_ALLOC_TIME_EARLY\".")

    def make(f):
        o = f.new_object(h5.dataset_messages(f, t, sp, layout, chunk, filters, fill, p["alloc_time"] or None, p["fill_time"]))
        f.count_type(t, 1)
        if p["alloc_time"] == 1:
            o.allocate()
        return o
    return new_object(loc, name, lcpl, make)


@bi("H5D.open")
def d_open(nargout, loc, name, dapl=None):
    """H5D.open(locID, name, daplID): an existing dataset"""
    if dapl is not None:
        no_plist(dapl)
    return open_object(loc, name, "dataset")


@bi("H5D.close")
def d_close(nargout, did):
    """H5D.close(dsID)"""
    return close(did, "dataset")


def whole_space(v):
    return v is None or _m._istext(v) and _m._text(v) == "H5S_ALL" or type(v) is float and v == 0


def selections(o, mem, file):
    """(the dataset's selection, the shape of the MATLAB array, its selection)"""
    sp = o.space
    if whole_space(file):
        fs = Id("dataspace", sp=sp, sel=("all",))
    else:
        fs = space_arg(file)
        if fs.sp.dims != sp.dims:
            raise _err("The file dataspace must have the dataset's size.")
    if whole_space(mem):
        if not whole_space(file) and fs.sel[0] != "all":
            raise _err("A selection in the file with \"H5S_ALL\" for the memory dataspace is not supported in Sagebrush: give a memory "
                       "dataspace of the selection's size, made with H5S.create_simple.")
        return fs, sp, None
    ms = space_arg(mem)
    if count_of(ms) != count_of(fs):
        raise _err("The selections in memory (%d elements) and in the file (%d) must be of the same size." % (count_of(ms), count_of(fs)))
    return fs, ms.sp, None if ms.sel[0] == "all" else ms


def convert_read(f, t, raw, dims, mem):
    v = c.to_matlab(f, t, raw, dims, True)
    if mem is None or _m._istext(mem) and _m._text(mem) == "H5ML_DEFAULT":
        return v
    mt = type_arg(mem)
    if mt.cls in (h5.INT, h5.FLOAT) and t.cls in (h5.INT, h5.FLOAT):
        a = _m._arr(v)
        nt = mt.copy()
        nt.order = "<"
        return _m._box(c.numbers(nt, c.pack_numbers(nt, a)).reshape(a.shape))
    if mt.cls == t.cls and mt.size == t.size:
        return v
    raise _err("Reading %s as %s is not supported in Sagebrush: use \"H5ML_DEFAULT\"." % (h5.CLASS_NAMES[t.cls], h5.CLASS_NAMES[mt.cls]))


@bi("H5D.read")
def d_read(nargout, did, memtype=None, mem=None, file=None, dxpl=None):
    """H5D.read(dsID, memtypeID, memspaceID, filespaceID, dxplID): a dataset's data, or a selection of it"""
    v = ident(did, "dataset")
    if dxpl is not None:
        no_plist(dxpl)
    f, o = v.f, v.o
    fs, msp, ms = selections(o, mem, file)
    if msp.dims is None or o.space.dims is None:
        return np.zeros((0, 0))
    if ms is not None:
        raise _err("H5D.read: a selection in the memory dataspace is not supported in Sagebrush: give one of the selection's size.")
    a = gather(o, fs)
    return convert_read(f, o.type, a.tobytes(), msp.dims, memtype)


def check_buffer(memtype, buf):
    if _m._istext(memtype) and _m._text(memtype) == "H5ML_DEFAULT":
        return
    mt = type_arg(memtype)
    cls = c.matlab_class(mt)
    if cls is not None and _m._isnumlike(buf) and _m.class_(buf) != cls:
        raise _err("The data is %s and the memory datatype is of the class %s: use \"H5ML_DEFAULT\"." % (_m.class_(buf), cls))


@bi("H5D.write")
def d_write(nargout, did, memtype, mem, file, dxpl, buf):
    """H5D.write(dsID, memtypeID, memspaceID, filespaceID, dxplID, buf): data into a dataset, or a selection of it"""
    v = ident(did, "dataset")
    no_plist(dxpl)
    f, o = writable(v), v.o
    fs, msp, ms = selections(o, mem, file)
    if msp.dims is None:
        return NOVAL
    check_buffer(memtype, buf)
    a = c.elements(o, c.from_matlab(f, o.type, buf, msp.count()), (msp.count(),))
    if ms is not None:
        a = a[flat(ms)]
    scatter(o, fs, a)
    return NOVAL


@bi("H5D.get_space")
def d_space(nargout, did):
    """H5D.get_space(dsID): a copy of the dataset's dataspace"""
    return Id("dataspace", sp=ident(did, "dataset").o.space, sel=("all",))


@bi("H5D.get_type")
def d_type(nargout, did):
    """H5D.get_type(dsID): the dataset's datatype, which can't be changed"""
    v = ident(did, "dataset")
    return type_id(v, v.o.type)


def type_id(v, t):
    """an identifier of the datatype of a dataset or attribute"""
    if t.addr is not None:
        return object_id(v.top, v.f.object(t.addr), "")
    t = t.copy()
    t.locked = True
    return Id("datatype", t=t)


@bi("H5D.get_create_plist")
def d_creation(nargout, did):
    """H5D.get_create_plist(dsID): the properties the dataset was created with"""
    o = ident(did, "dataset").o
    p = defaults("H5P_DATASET_CREATE")
    cls, lay = o.layout()
    fill = o.fill()
    d = o.find(h5.M_FILL)
    p.update(layout=cls, chunk=lay.get("chunk"), filters=tuple((x[0], x[1], x[3]) for x in o.filters),
             fill=fill if type(fill) is not bytes else (o.type, fill))
    if d is not None:
        p["alloc_time"], p["fill_time"] = (d[1] & 3, d[1] >> 2 & 3) if d[0] == 3 else (d[1], d[2])
    return Id("property list", pl=p)


@bi("H5D.get_access_plist")
def d_access(nargout, did):
    """H5D.get_access_plist(dsID)"""
    ident(did, "dataset")
    return Id("property list", pl=defaults("H5P_DATASET_ACCESS"))


@bi("H5D.set_extent")
def d_extent(nargout, did, dims):
    """H5D.set_extent(dsID, extents): another size for a chunked dataset"""
    v = ident(did, "dataset")
    writable(v)
    v.o.set_extent(dims_arg(dims, "The size"))
    return NOVAL


@bi("H5D.get_storage_size")
def d_storage(nargout, did):
    """H5D.get_storage_size(dsID): the bytes the stored data takes in the file"""
    return float(ident(did, "dataset").o.storage_size())


@bi("H5D.get_offset")
def d_offset(nargout, did):
    """H5D.get_offset(dsID): where a contiguous dataset's data begins in the file"""
    v = ident(did, "dataset")
    cls, lay = v.o.layout()
    if cls != h5.CONTIGUOUS or lay["addr"] == v.f.undef:
        raise _err("H5D.get_offset: the dataset's data has no place of its own in the file.")
    return float(lay["addr"] + v.f.base)


@bi("H5D.get_space_status")
def d_status(nargout, did):
    """H5D.get_space_status(dsID): 0 for no space, 1 for some and 2 for all of it"""
    o = ident(did, "dataset").o
    cls, lay = o.layout()
    if cls == h5.CHUNKED:
        all_ = h5._prod([-(-d // k) for d, k in zip(o.space.dims, lay["chunk"])])
        n = len(o.chunks())
        return 0.0 if not n else 2.0 if n >= all_ else 1.0
    return 2.0 if cls == h5.COMPACT or lay["addr"] != o.f.undef else 0.0


@bi("H5D.refresh", "H5G.refresh", "H5O.refresh", "H5T.refresh")
def x_refresh(nargout, oid):
    """H5D.refresh(dsID) and the like: nothing to do, as an object's identifiers share what is known of it"""
    ident(oid, *OBJ)
    return NOVAL


@bi("H5D.flush", "H5G.flush", "H5O.flush", "H5T.flush")
def x_flush(nargout, oid):
    """H5D.flush(dsID) and the like: the object's changes are in the file after it"""
    v = ident(oid, *OBJ)
    if v.f is not None and v.f.write_ok:
        v.f.flush()
    return NOVAL


# ------------------------------------------------------------------ H5S


def space_arg(v):
    return ident(v, "dataspace")


def extent_arg(v):
    v = space_arg(v)
    if v.unset:
        raise _err("The dataspace has no extent yet: H5S.set_extent_simple sets it.")
    return v.sp


def blocks_index(start, stride, count, block):
    """a dimension's selected indices"""
    a = np.arange(count, dtype=np.int64).reshape((-1, 1)) * stride + start + np.arange(block, dtype=np.int64).reshape((1, -1))
    return a.reshape(-1)


def count_of(v):
    k = v.sel[0]
    if k == "all":
        return v.sp.count()
    if k == "none":
        return 0
    if k == "hyper":
        return h5._prod([n * b for _, _, n, b in v.sel[1]])
    return len(v.sel[1])


def moved(v):
    return v.offset or [0] * len(v.sp.shape())


def flat(v, offset=True):
    """a selection's elements as positions in the extent, row by row; points in their order"""
    sh = v.sp.shape()
    k = v.sel[0]
    if k == "all":
        return np.arange(v.sp.count(), dtype=np.int64)
    if k == "none" or count_of(v) == 0:
        return np.zeros((0,), dtype=np.int64)
    off = moved(v) if offset else [0] * len(sh)
    if k == "hyper":
        out = np.zeros((1,), dtype=np.int64)
        for d, o, h in zip(sh, off, v.sel[1]):
            x = blocks_index(*h) + o
            if x[0] < 0 or x[-1] >= d:
                raise _err("The selection goes beyond the dataspace.")
            out = (out.reshape((-1, 1)) * d + x.reshape((1, -1))).reshape(-1)
        return out
    out = np.array(v.sel[1], dtype=np.int64)
    if any(off):
        rest = np.array(out)
        p, out = 1, np.zeros((len(rest),), dtype=np.int64)
        for d, o in zip(reversed(sh), reversed(off)):
            x = rest % d + o
            if x.min() < 0 or x.max() >= d:
                raise _err("The selection goes beyond the dataspace.")
            out = out + x * p
            rest = rest // d
            p *= d
    return out


def box_of(v):
    """a selection's bounding box: (first, last) in each dimension"""
    sh = v.sp.shape()
    k = v.sel[0]
    if count_of(v) == 0:
        raise _err("The selection has no elements.")
    if k == "all":
        return [0] * len(sh), [d - 1 for d in sh]
    off = moved(v)
    if k == "hyper":
        return [h[0] + o for h, o in zip(v.sel[1], off)], [h[0] + (h[2] - 1) * h[1] + h[3] - 1 + o for h, o in zip(v.sel[1], off)]
    rest = np.array(v.sel[1])
    lo, hi = [], []
    for d, o in zip(reversed(sh), reversed(off)):
        x = rest % d
        lo.append(int(x.min()) + o)
        hi.append(int(x.max()) + o)
        rest = rest // d
    return lo[::-1], hi[::-1]


def gather(o, v):
    """the selected elements of a dataset, one after the other"""
    sh = o.space.shape()
    k = h5.carrier(o.type)[1]
    more = (k,) if k > 1 else ()
    n = count_of(v)
    if n == 0:
        return o.read_box((0,) * len(sh), (0,) * len(sh)).reshape((0,) + more)
    lo, hi = box_of(v)
    if any(a < 0 or b >= d for a, b, d in zip(lo, hi, sh)):
        raise _err("The selection goes beyond the dataset.")
    a = np.array(o.read_box(tuple(lo), tuple(h + 1 for h in hi)), order="C")
    m = h5._prod([h - s + 1 for s, h in zip(lo, hi)])
    a = a.reshape((m,) + more)
    return a if m == n and v.sel[0] in ("all", "hyper") else a[in_box(v, lo, hi)]


def in_box(v, lo, hi):
    """flat(v) as positions in the box"""
    rest = flat(v)
    p, out = 1, np.zeros((len(rest),), dtype=np.int64)
    for d, s, h in zip(reversed(v.sp.shape()), reversed(lo), reversed(hi)):
        out = out + (rest % d - s) * p
        rest = rest // d
        p *= h - s + 1
    return out


def scatter(o, v, a):
    if count_of(v) == 0:
        return
    lo, hi = box_of(v)
    if any(s < 0 or b >= d for s, b, d in zip(lo, hi, o.space.shape())):
        raise _err("The selection goes beyond the dataset.")
    shape = tuple(h - s + 1 for s, h in zip(lo, hi))
    more = a.shape[1:]
    if h5._prod(shape) == count_of(v) and v.sel[0] in ("all", "hyper"):
        o.write_box(tuple(lo), a.reshape(shape + more))
        return
    b = np.array(o.read_box(tuple(lo), tuple(h + 1 for h in hi)), order="C").reshape((h5._prod(shape),) + more)
    at = in_box(v, lo, hi)
    pick = np.zeros((h5._prod(shape),), dtype=bool)
    b[at] = a
    pick[at] = True
    o.write_box(tuple(lo), b.reshape(shape + more), pick.reshape(shape))


@bi("H5S.create")
def s_create(nargout, kind):
    """H5S.create(type): a scalar, null or simple dataspace, the last without an extent yet"""
    k = constant(kind, "dataspace type", "H5S_SCALAR", "H5S_SIMPLE", "H5S_NULL")
    return Id("dataspace", sp=h5.Space(() if k == 0 else None), sel=("all",), unset=k == 1)


def simple(rank, dims, maxdims):
    n = c.whole(rank, "The rank", 0)
    d = dims_arg(dims, "The dimensions")
    m = None if is_empty(maxdims) else dims_arg(maxdims, "The largest dimensions", True)
    if m is not None and len(m) == 1 and _m._istext(maxdims):
        m = m * len(d)
    if len(n) != 1 or len(d) != n[0] or m is not None and len(m) != n[0]:
        raise _err("The dimensions must have as many elements as the rank.")
    if n[0] > 32:
        raise _err("An HDF5 dataspace has at most 32 dimensions.")
    if m is not None and any(x is not None and x < y for x, y in zip(m, d)):
        raise _err("The largest dimensions must not be smaller than the dimensions.")
    return h5.Space(d, m)


@bi("H5S.create_simple")
def s_simple(nargout, rank, dims, maxdims):
    """H5S.create_simple(rank, dims, maxdims): a dataspace of these dimensions, slowest first"""
    return Id("dataspace", sp=simple(rank, dims, maxdims), sel=("all",))


@bi("H5S.set_extent_simple")
def s_extent(nargout, sid, rank, dims, maxdims):
    """H5S.set_extent_simple(spaceID, rank, dims, maxdims): new dimensions for a dataspace"""
    v = space_arg(sid)
    v.sp, v.sel, v.offset, v.unset = simple(rank, dims, maxdims), ("all",), None, False
    return NOVAL


@bi("H5S.set_extent_none")
def s_extent_none(nargout, sid):
    """H5S.set_extent_none(spaceID): no extent, as in a null dataspace"""
    v = space_arg(sid)
    v.sp, v.sel, v.offset, v.unset = h5.Space(None), ("all",), None, False
    return NOVAL


@bi("H5S.copy")
def s_copy(nargout, sid):
    """H5S.copy(spaceID)"""
    v = space_arg(sid)
    return Id("dataspace", sp=v.sp, sel=v.sel, offset=v.offset, unset=v.unset)


@bi("H5S.extent_copy")
def s_extent_copy(nargout, dst, src):
    """H5S.extent_copy(destID, srcID): the extent of one dataspace for another"""
    d, s = space_arg(dst), space_arg(src)
    d.sp, d.sel, d.offset, d.unset = s.sp, ("all",), None, s.unset
    return NOVAL


@bi("H5S.close")
def s_close(nargout, sid):
    """H5S.close(spaceID)"""
    return close(sid, "dataspace")


@bi("H5S.get_simple_extent_dims")
def s_dims(nargout, sid):
    """[rank, dims, maxdims] = H5S.get_simple_extent_dims(spaceID); an unlimited dimension is -1"""
    sp = space_arg(sid).sp
    d = sp.dims or ()
    return outs(nargout, float(len(d)), row(d), row([UNLIMITED if m is None else m for m in sp.maxdims or ()]))


@bi("H5S.get_simple_extent_ndims")
def s_ndims(nargout, sid):
    """H5S.get_simple_extent_ndims(spaceID): the number of dimensions"""
    return float(len(space_arg(sid).sp.dims or ()))


@bi("H5S.get_simple_extent_npoints")
def s_npoints(nargout, sid):
    """H5S.get_simple_extent_npoints(spaceID): the number of elements"""
    return float(space_arg(sid).sp.count())


@bi("H5S.get_simple_extent_type")
def s_type(nargout, sid):
    """H5S.get_simple_extent_type(spaceID): 0 scalar, 1 simple, 2 null"""
    v = space_arg(sid)
    d = v.sp.dims
    return 1.0 if d or v.unset else 2.0 if d is None else 0.0


@bi("H5S.is_simple")
def s_is_simple(nargout, sid):
    """H5S.is_simple(spaceID): 1 for every dataspace but a null one"""
    v = space_arg(sid)
    return float(v.sp.dims is not None or v.unset)


@bi("H5S.select_all")
def s_all(nargout, sid):
    """H5S.select_all(spaceID)"""
    space_arg(sid).sel = ("all",)
    return NOVAL


@bi("H5S.select_none")
def s_none(nargout, sid):
    """H5S.select_none(spaceID)"""
    space_arg(sid).sel = ("none",)
    return NOVAL


@bi("H5S.offset_simple")
def s_offset(nargout, sid, offset):
    """H5S.offset_simple(spaceID, offset): move the selection"""
    v = space_arg(sid)
    x = c.whole(offset, "The offset")
    if len(x) != len(v.sp.dims or ()):
        raise _err("The offset must have an element for each dimension.")
    v.offset = x
    return NOVAL


@bi("H5S.select_hyperslab")
def s_hyperslab(nargout, sid, op, start, stride, count, block):
    """H5S.select_hyperslab(spaceID, op, start, stride, count, block): blocks at regular distances"""
    v = space_arg(sid)
    k = constant(op, "selection operation", "H5S_SELECT_SET", "H5S_SELECT_OR", "H5S_SELECT_AND", "H5S_SELECT_XOR", "H5S_SELECT_NOTB",
                 "H5S_SELECT_NOTA")
    n = len(v.sp.dims or ())
    if not n:
        raise _err("H5S.select_hyperslab needs a dataspace with dimensions.")
    xs = [dims_arg(start, "start")]
    for a, what in ((stride, "stride"), (count, "count"), (block, "block")):
        xs.append([1] * n if is_empty(a) else dims_arg(a, what))
    if any(len(x) != n for x in xs):
        raise _err("start, stride, count and block must have an element for each dimension.")
    if any(s == 0 for s in xs[1]) or any(m > 1 and s < b for s, m, b in zip(xs[1], xs[2], xs[3])):
        raise _err("H5S.select_hyperslab: the stride must be at least the block's size.")
    new = Id("dataspace", sp=v.sp, sel=("hyper", tuple(zip(*xs))) if h5._prod(xs[2]) * h5._prod(xs[3]) else ("none",))
    if k == 0:
        v.sel = new.sel
        return NOVAL
    if v.sel[0] == "points":
        raise _err("H5S.select_hyperslab can't combine a hyperslab with selected points.")
    size = v.sp.count()
    a, b = np.zeros((size,), dtype=bool), np.zeros((size,), dtype=bool)
    a[flat(v, False)] = True
    b[flat(new)] = True
    m = a | b if k == 1 else a & b if k == 2 else a ^ b if k == 3 else a & ~b if k == 4 else b & ~a
    at = np.flatnonzero(m).astype(np.int64)
    v.sel = ("index", at) if len(at) else ("none",)
    return NOVAL


@bi("H5S.select_elements")
def s_elements(nargout, sid, op, coord):
    """H5S.select_elements(spaceID, op, coord): single elements, a column of coordinates for each"""
    v = space_arg(sid)
    k = constant(op, "selection operation", "H5S_SELECT_SET", "H5S_SELECT_APPEND", "H5S_SELECT_PREPEND")
    sh = v.sp.dims or ()
    x = dims_arg(coord, "The coordinates")
    d = _m._dims(coord)
    if not sh or len(d) != 2 or d[0] != len(sh):
        raise _err("H5S.select_elements: the coordinates must have a row for each dimension.")
    at = []
    for i in range(0, len(x), len(sh)):
        p = 0
        for a, s in zip(x[i:i + len(sh)], sh):
            if a >= s:
                raise _err("H5S.select_elements: a point lies beyond the dataspace.")
            p = p * s + a
        at.append(p)
    old = [int(p) for p in v.sel[1]] if v.sel[0] == "points" else []
    if k and v.sel[0] not in ("points", "none"):
        raise _err("H5S.select_elements can only append to selected points.")
    v.sel = ("points", at if k == 0 else old + at if k == 6 else at + old)
    return NOVAL


@bi("H5S.get_select_bounds")
def s_bounds(nargout, sid):
    """[first, last] = H5S.get_select_bounds(spaceID): the box around the selection, moved by its offset"""
    v = space_arg(sid)
    lo, hi = box_of(v)
    if any(x < 0 for x in lo):
        raise _err("H5S.get_select_bounds: the offset moves the selection out of the dataspace.")
    return outs(nargout, row(lo), row(hi))


@bi("H5S.get_select_npoints")
def s_selected(nargout, sid):
    """H5S.get_select_npoints(spaceID): the number of selected elements"""
    return float(count_of(space_arg(sid)))


@bi("H5S.get_select_elem_npoints")
def s_points(nargout, sid):
    """H5S.get_select_elem_npoints(spaceID): the number of selected points"""
    v = space_arg(sid)
    if v.sel[0] != "points":
        raise _err("H5S.get_select_elem_npoints: the selection is not one of points.")
    return float(len(v.sel[1]))


@bi("H5S.get_select_elem_pointlist")
def s_pointlist(nargout, sid, start, n):
    """H5S.get_select_elem_pointlist(spaceID, start, numpoints): selected points, a column of coordinates for each"""
    v = space_arg(sid)
    if v.sel[0] != "points":
        raise _err("H5S.get_select_elem_pointlist: the selection is not one of points.")
    a, k = constant(start, "start"), constant(n, "number of points")
    if a < 0 or k < 1 or a + k > len(v.sel[1]):
        raise _err("H5S.get_select_elem_pointlist: there are only %d selected points." % len(v.sel[1]))
    out = []
    for p in v.sel[1][a:a + k]:
        x = []
        for d in reversed(v.sp.dims):
            x.append(p % d)
            p //= d
        out.append(x[::-1])
    return _m._box(np.array(out, dtype=np.float64))


@bi("H5S.get_select_hyper_nblocks")
def s_nblocks(nargout, sid):
    """H5S.get_select_hyper_nblocks(spaceID): the number of a hyperslab's blocks"""
    v = space_arg(sid)
    if v.sel[0] != "hyper":
        raise _err("H5S.get_select_hyper_nblocks: the selection is not a single hyperslab.")
    return float(h5._prod([x[2] for x in v.sel[1]]))


@bi("H5S.get_select_type")
def s_select_type(nargout, sid):
    """H5S.get_select_type(spaceID): 0 nothing, 1 points, 2 hyperslabs, 3 everything"""
    return float({"none": 0, "points": 1, "hyper": 2, "index": 2, "all": 3}[space_arg(sid).sel[0]])


@bi("H5S.is_regular_hyperslab")
def s_regular(nargout, sid):
    """H5S.is_regular_hyperslab(spaceID): 1 for one set of blocks at regular distances"""
    v = space_arg(sid)
    if v.sel[0] == "index":
        raise _err("H5S.is_regular_hyperslab of a combination of hyperslabs is not supported in Sagebrush.")
    if v.sel[0] != "hyper":
        raise _err("H5S.is_regular_hyperslab: the selection is not a hyperslab.")
    return 1.0


@bi("H5S.get_regular_hyperslab")
def s_get_regular(nargout, sid):
    """[start, stride, count, block] = H5S.get_regular_hyperslab(spaceID)"""
    v = space_arg(sid)
    if v.sel[0] != "hyper":
        raise _err("H5S.get_regular_hyperslab: the selection is not a single hyperslab.")
    return outs(nargout, *[row(x) for x in zip(*v.sel[1])])


@bi("H5S.select_valid")
def s_valid(nargout, sid):
    """H5S.select_valid(spaceID): 1 if the selection lies in the extent"""
    v = space_arg(sid)
    if count_of(v) == 0:
        return 1.0
    lo, hi = box_of(v)
    return float(all(a >= 0 and b < d for a, b, d in zip(lo, hi, v.sp.shape())))


# ------------------------------------------------------------------ H5T


@bi("H5T.copy")
def t_copy(nargout, tid):
    """H5T.copy(typeID): a copy of a datatype, of a dataset's or of a predefined one"""
    return Id("datatype", t=type_arg(tid).copy())


@bi("H5T.create")
def t_create(nargout, cls, size):
    """H5T.create(classID, size): a compound, opaque, string or enumeration datatype"""
    k = constant(cls, "datatype class", "H5T_COMPOUND", "H5T_OPAQUE", "H5T_STRING", "H5T_ENUM")
    n = constant(size, "size")
    if k == h5.STRING:
        return Id("datatype", t=h5.string_type(None if n == -1 else n))
    if n < 1:
        raise _err("H5T.create: the size must be positive.")
    if k == h5.ENUM:
        if n not in (1, 2, 4, 8):
            raise _err("H5T.create: an enumeration has 1, 2, 4 or 8 bytes.")
        return Id("datatype", t=h5.Type(k, n, base=h5.int_type(n, True)))
    return Id("datatype", t=h5.Type(k, n))


@bi("H5T.close")
def t_close(nargout, tid):
    """H5T.close(typeID)"""
    return close(tid, "datatype")


@bi("H5T.lock")
def t_lock(nargout, tid):
    """H5T.lock(typeID): no changes from now on"""
    ident(tid, "datatype").t.locked = True
    return NOVAL


@bi("H5T.equal")
def t_equal(nargout, a, b):
    """H5T.equal(type1ID, type2ID): 1 for the same datatype"""
    return float(type_arg(a).key() == type_arg(b).key())


@bi("H5T.commit")
def t_commit(nargout, loc, name, tid, *args):
    """H5T.commit(locID, name, typeID, lcplID, tcplID, taplID): a datatype as an object of the file"""
    if len(args) not in (0, 3):
        raise _err("H5T.commit takes 3 or 6 arguments.")
    lcpl = plist_arg(args[0], "H5P_LINK_CREATE") if args else defaults("H5P_LINK_CREATE")
    no_plist(*args[1:])
    v = ident(tid, "datatype")
    if v.t.addr is not None:
        raise _err("H5T.commit: the datatype is a named one already.")
    if v.t.locked:
        raise _err("H5T.commit: the datatype is locked, a predefined one, or that of a dataset or attribute: commit a copy made with H5T.copy.")
    f, k, path = new_link(loc, name, lcpl, lambda f: h5.Link("", "hard", f.new_object([(h5.M_TYPE, 1, h5.encode_type(v.t))]).addr))
    o = f.object(k.target)
    v.top, v.f, v.o, v.path = loc.top, f, o, path
    v.t.addr, v.t.locked = o.addr, True
    v.entry.hold(f, o)
    return NOVAL


@bi("H5T.committed")
def t_committed(nargout, tid):
    """H5T.committed(typeID): 1 for a named datatype"""
    return float(ident(tid, "datatype").t.addr is not None)


@bi("H5T.open")
def t_open(nargout, loc, name):
    """H5T.open(locID, name): a named datatype"""
    return open_object(loc, name, "datatype")


@bi("H5T.get_class")
def t_class(nargout, tid):
    """H5T.get_class(typeID): the number of the datatype's class"""
    t = type_arg(tid)
    return float(h5.STRING if c.is_text(t) else t.cls)


@bi("H5T.detect_class")
def t_detect(nargout, tid, cls):
    """H5T.detect_class(typeID, classID): 1 if the datatype has one of the class in it"""
    return float(type_arg(tid).detect(constant(cls, "datatype class")))


@bi("H5T.get_size")
def t_size(nargout, tid):
    """H5T.get_size(typeID): its bytes"""
    return float(type_arg(tid).size)


@bi("H5T.set_size")
def t_set_size(nargout, tid, size):
    """H5T.set_size(typeID, size): its bytes, or "H5T_VARIABLE" for a string of any length"""
    t = modifiable(tid)
    n = constant(size, "size")
    if n == -1:
        if not c.is_text(t):
            raise _err("H5T.set_size: only a string can have a variable length.")
        new = h5.string_type(None, t.cset, t.strpad)
        ident(tid).t = new
        return NOVAL
    if n < 1:
        raise _err("H5T.set_size: the size must be positive.")
    if c.is_text(t):
        ident(tid).t = h5.string_type(n, t.cset, t.strpad)
    elif t.cls in (h5.INT, h5.FLOAT, h5.BITFIELD):
        if t.cls == h5.FLOAT and 8 * n < t.prec:
            raise _err("H5T.set_size: the floating-point type's bits don't fit into %d bytes." % n)
        if 8 * n < t.offset + t.prec:
            t.offset = max(0, 8 * n - t.prec)
            t.prec = min(t.prec, 8 * n)
        t.size = n
    elif t.cls == h5.COMPOUND:
        if any(o + m.size > n for _, o, m in t.members):
            raise _err("H5T.set_size: the members don't fit into %d bytes." % n)
        t.size = n
    elif t.cls == h5.OPAQUE:
        t.size = n
    else:
        raise _err("H5T.set_size can't change a type of the class %s." % h5.CLASS_NAMES[t.cls])
    return NOVAL


def _atomic(t, *cls):
    if t.cls not in (cls or (h5.INT, h5.FLOAT, h5.BITFIELD)):
        raise _err("The datatype has no such property: its class is %s." % h5.CLASS_NAMES[t.cls])
    return t


@bi("H5T.get_order")
def t_order(nargout, tid):
    """H5T.get_order(typeID): 0 little-endian, 1 big-endian, 4 none"""
    t = type_arg(tid)
    t = t.base if t.cls in (h5.ENUM, h5.ARRAY) else t
    if t.cls in (h5.COMPOUND, h5.VLEN) and not t.vstr:
        raise _err("H5T.get_order of a type of the class %s is not supported in Sagebrush." % h5.CLASS_NAMES[t.cls])
    return {"<": 0.0, ">": 1.0, "vax": 2.0}[t.order] if t.cls in (h5.INT, h5.FLOAT, h5.BITFIELD) else 4.0


@bi("H5T.set_order")
def t_set_order(nargout, tid, order):
    """H5T.set_order(typeID, order)"""
    t = _atomic(modifiable(tid))
    t.order = "<>"[constant(order, "byte order", "H5T_ORDER_LE", "H5T_ORDER_BE")]
    return NOVAL


@bi("H5T.get_sign")
def t_sign(nargout, tid):
    """H5T.get_sign(typeID): 0 unsigned, 1 two's complement"""
    t = type_arg(tid)
    return float(_atomic(t.base if t.cls == h5.ENUM else t, h5.INT).signed)


@bi("H5T.set_sign")
def t_set_sign(nargout, tid, sign):
    """H5T.set_sign(typeID, sign)"""
    _atomic(modifiable(tid), h5.INT).signed = bool(constant(sign, "sign", "H5T_SGN_NONE", "H5T_SGN_2"))
    return NOVAL


@bi("H5T.get_precision")
def t_precision(nargout, tid):
    """H5T.get_precision(typeID): the bits that count"""
    return float(_atomic(type_arg(tid)).prec)


@bi("H5T.set_precision")
def t_set_precision(nargout, tid, prec):
    """H5T.set_precision(typeID, precision), of an integer"""
    t = _atomic(modifiable(tid), h5.INT, h5.BITFIELD)
    n = constant(prec, "precision")
    if n < 1:
        raise _err("H5T.set_precision: the precision must be positive.")
    if n > 8 * t.size:
        t.size, t.offset = -(-n // 8), 0
    t.offset = min(t.offset, 8 * t.size - n)
    t.prec = n
    return NOVAL


@bi("H5T.get_offset")
def t_offset(nargout, tid):
    """H5T.get_offset(typeID): the first bit that counts"""
    return float(_atomic(type_arg(tid)).offset)


@bi("H5T.set_offset")
def t_set_offset(nargout, tid, offset):
    """H5T.set_offset(typeID, offset)"""
    t = _atomic(modifiable(tid))
    n = constant(offset, "offset")
    if n < 0:
        raise _err("H5T.set_offset: the offset must not be negative.")
    t.offset = n
    if n + t.prec > 8 * t.size:
        t.size = -(-(n + t.prec) // 8)
    return NOVAL


@bi("H5T.get_pad")
def t_pad(nargout, tid):
    """[lsb, msb] = H5T.get_pad(typeID): what fills the unused bits"""
    t = _atomic(type_arg(tid))
    return outs(nargout, float(t.lsb), float(t.msb))


_PADS = ("H5T_PAD_ZERO", "H5T_PAD_ONE")


@bi("H5T.set_pad")
def t_set_pad(nargout, tid, lsb, msb):
    """H5T.set_pad(typeID, lsb, msb)"""
    a, b = constant(lsb, "padding", *_PADS), constant(msb, "padding", *_PADS)
    t = _atomic(modifiable(tid))
    t.lsb, t.msb = a, b
    return NOVAL


@bi("H5T.get_fields")
def t_fields(nargout, tid):
    """[spos, epos, esize, mpos, msize] = H5T.get_fields(typeID), of a floating-point type"""
    return outs(nargout, *[float(x) for x in _atomic(type_arg(tid), h5.FLOAT).fl[:5]])


@bi("H5T.get_ebias")
def t_ebias(nargout, tid):
    """H5T.get_ebias(typeID): a floating-point type's exponent bias"""
    return float(_atomic(type_arg(tid), h5.FLOAT).fl[5])


@bi("H5T.get_norm")
def t_norm(nargout, tid):
    """H5T.get_norm(typeID): a floating-point type's normalization, 0 for an implied first bit"""
    return float(2 - _atomic(type_arg(tid), h5.FLOAT).norm)


@bi("H5T.get_inpad")
def t_inpad(nargout, tid):
    """H5T.get_inpad(typeID): what fills a floating-point type's unused bits inside"""
    return float(_atomic(type_arg(tid), h5.FLOAT).inpad)


@bi("H5T.set_fields")
def t_set_fields(nargout, tid, spos, epos, esize, mpos, msize):
    """H5T.set_fields(typeID, spos, epos, esize, mpos, msize), of a floating-point type"""
    t = _atomic(modifiable(tid), h5.FLOAT)
    s, e, k, m, n = [constant(x, "field") for x in (spos, epos, esize, mpos, msize)]
    if min(s, e, m) < 0 or min(k, n) < 1 or max(s + 1, e + k, m + n) > t.prec or s in range(e, e + k) or s in range(m, m + n) or \
            e < m + n and m < e + k:
        raise _err("H5T.set_fields: the fields must lie in the type's %d bits and not overlap." % t.prec)
    t.fl = (s, e, k, m, n, t.fl[5])
    return NOVAL


@bi("H5T.set_ebias")
def t_set_ebias(nargout, tid, bias):
    """H5T.set_ebias(typeID, ebias), of a floating-point type"""
    t, b = _atomic(modifiable(tid), h5.FLOAT), constant(bias, "exponent bias")
    if not 0 <= b < 1 << 32:
        raise _err("H5T.set_ebias: the bias must not be negative.")
    t.fl = t.fl[:5] + (b,)
    return NOVAL


@bi("H5T.set_norm")
def t_set_norm(nargout, tid, norm):
    """H5T.set_norm(typeID, norm), of a floating-point type"""
    _atomic(modifiable(tid), h5.FLOAT).norm = 2 - constant(norm, "normalization", "H5T_NORM_IMPLIED", "H5T_NORM_MSBSET", "H5T_NORM_NONE")
    return NOVAL


@bi("H5T.set_inpad")
def t_set_inpad(nargout, tid, pad):
    """H5T.set_inpad(typeID, padType), of a floating-point type"""
    _atomic(modifiable(tid), h5.FLOAT).inpad = constant(pad, "padding", *_PADS)
    return NOVAL


def _string(t):
    if not c.is_text(t):
        raise _err("The datatype is not a string type.")
    return t


@bi("H5T.get_cset")
def t_cset(nargout, tid):
    """H5T.get_cset(typeID): a string type's character set, 0 ASCII or 1 UTF-8"""
    return float(_string(type_arg(tid)).cset)


@bi("H5T.set_cset")
def t_set_cset(nargout, tid, cset):
    """H5T.set_cset(typeID, cset)"""
    _string(modifiable(tid)).cset = constant(cset, "character set", "H5T_CSET_ASCII", "H5T_CSET_UTF8")
    return NOVAL


@bi("H5T.get_strpad")
def t_strpad(nargout, tid):
    """H5T.get_strpad(typeID): 0 null terminated, 1 null padded, 2 space padded"""
    return float(_string(type_arg(tid)).strpad)


@bi("H5T.set_strpad")
def t_set_strpad(nargout, tid, pad):
    """H5T.set_strpad(typeID, storage)"""
    _string(modifiable(tid)).strpad = constant(pad, "string padding", "H5T_STR_NULLTERM", "H5T_STR_NULLPAD", "H5T_STR_SPACEPAD")
    return NOVAL


@bi("H5T.is_variable_str")
def t_variable(nargout, tid):
    """H5T.is_variable_str(typeID): 1 for a string of any length"""
    return float(type_arg(tid).vstr)


@bi("H5T.get_super")
def t_super(nargout, tid):
    """H5T.get_super(typeID): the datatype an enumeration, array or sequence is made of"""
    t = type_arg(tid)
    if t.base is None:
        raise _err("H5T.get_super: the datatype is not made of another.")
    return Id("datatype", t=t.base.copy())


@bi("H5T.get_native_type")
def t_native(nargout, tid, direction="H5T_DIR_ASCEND"):
    """H5T.get_native_type(typeID, direction): the type of this machine for a number"""
    constant(Char(direction) if type(direction) is str else direction, "direction", "H5T_DIR_ASCEND", "H5T_DIR_DESCEND")
    return Id("datatype", t=native(type_arg(tid)))


def native(t):
    """the memory type for a file type: little-endian numbers"""
    t = t.copy()
    if t.cls in (h5.INT, h5.FLOAT):
        c.dtype_of(t)
        t.order = "<"
    elif t.cls == h5.ENUM or t.cls == h5.ARRAY or t.cls == h5.VLEN and not t.vstr:
        old = t.base
        t.base = native(old)
        if t.cls == h5.ENUM and old.order == ">":
            t.values = [v[::-1] for v in t.values]
    elif t.cls == h5.COMPOUND:
        raise _err("The memory type of a compound datatype is not supported in Sagebrush.")
    return t


@bi("H5T.array_create")
def t_array(nargout, base, *args):
    """H5T.array_create(baseID, dims), or with the rank before dims: an array datatype"""
    if len(args) not in (1, 2, 3):
        raise _err("H5T.array_create takes 2 to 4 arguments.")
    dims = dims_arg(args[0] if len(args) == 1 else args[1], "The dimensions")
    if not dims or 0 in dims or len(dims) > 32 or len(args) > 1 and c.whole(args[0], "The rank") != [len(dims)]:
        raise _err("H5T.array_create: the dimensions must be positive, and as many as the rank.")
    b = type_arg(base).copy()
    return Id("datatype", t=h5.Type(h5.ARRAY, b.size * h5._prod(dims), base=b, dims=tuple(dims)))


@bi("H5T.get_array_ndims")
def t_array_rank(nargout, tid):
    """H5T.get_array_ndims(typeID): an array type's number of dimensions"""
    return float(len(_atomic(type_arg(tid), h5.ARRAY).dims))


@bi("H5T.get_array_dims")
def t_array_dims(nargout, tid):
    """H5T.get_array_dims(typeID): an array type's dimensions"""
    if nargout > 1:
        raise _err("H5T.get_array_dims with several outputs, the form of HDF5 1.6, is not supported in Sagebrush.")
    return row(_atomic(type_arg(tid), h5.ARRAY).dims)


@bi("H5T.vlen_create")
def t_vlen(nargout, base):
    """H5T.vlen_create(baseID): a datatype of sequences of any length"""
    b = type_arg(base).copy()
    if b.cls not in (h5.INT, h5.FLOAT):
        raise _err("H5T.vlen_create: only integers and floating-point numbers are supported in Sagebrush for the elements.")
    return Id("datatype", t=h5.Type(h5.VLEN, 16, base=b))


@bi("H5T.insert")
def t_insert(nargout, tid, name, offset, member):
    """H5T.insert(typeID, name, offset, membID): another member of a compound type"""
    t = _atomic(modifiable(tid), h5.COMPOUND)
    name, o, m = text_arg(name), constant(offset, "offset"), type_arg(member).copy()
    if not name or any(name == x[0] for x in t.members):
        raise _err("H5T.insert: the member needs a name of its own.")
    if o < 0 or o + m.size > t.size:
        raise _err("H5T.insert: the member goes beyond the compound type's %d bytes." % t.size)
    if any(o < p + x.size and p < o + m.size for _, p, x in t.members):
        raise _err("H5T.insert: the member overlaps another.")
    t.members.append((name, o, m))
    return NOVAL


@bi("H5T.pack")
def t_pack(nargout, tid):
    """H5T.pack(typeID): a compound type without gaps between its members"""
    def pack(t):
        if t.cls == h5.COMPOUND:
            p, out = 0, []
            for n, _, m in sorted(t.members, key=lambda x: x[1]):
                pack(m)
                out.append((n, p, m))
                p += m.size
            t.members, t.size = out, max(1, p)
        elif t.cls == h5.ARRAY:
            pack(t.base)
            t.size = t.base.size * h5._prod(t.dims)
    pack(_atomic(modifiable(tid), h5.COMPOUND))
    return NOVAL


def _names(t):
    return [m[0] for m in t.members] if _atomic(t, h5.COMPOUND, h5.ENUM).cls == h5.COMPOUND else t.names


def _member(t, i, *cls):
    names = _names(_atomic(t, *cls) if cls else t)
    k = names.index(_m._text(i)) if _m._istext(i) and _m._text(i) in names else constant(i, "member's number")
    if not 0 <= k < len(names):
        raise _err("The datatype has no member %d." % k)
    return k


@bi("H5T.get_nmembers")
def t_nmembers(nargout, tid):
    """H5T.get_nmembers(typeID): the number of members of a compound or enumeration type"""
    return float(len(_names(type_arg(tid))))


@bi("H5T.get_member_name")
def t_member_name(nargout, tid, i):
    """H5T.get_member_name(typeID, membno): a member's name, counted from 0"""
    t = type_arg(tid)
    return Char(_names(t)[_member(t, i)])


@bi("H5T.get_member_index")
def t_member_index(nargout, tid, name):
    """H5T.get_member_index(typeID, name): a member's number, from 0"""
    names, name = _names(type_arg(tid)), text_arg(name)
    if name not in names:
        raise _err("The datatype has no member '%s'." % name)
    return float(names.index(name))


@bi("H5T.get_member_class")
def t_member_class(nargout, tid, i):
    """H5T.get_member_class(typeID, membno): the class of a compound type's member"""
    t = type_arg(tid)
    m = t.members[_member(t, i, h5.COMPOUND)][2]
    return float(h5.STRING if c.is_text(m) else m.cls)


@bi("H5T.get_member_type")
def t_member_type(nargout, tid, i):
    """H5T.get_member_type(typeID, membno): the datatype of a compound type's member"""
    t = type_arg(tid)
    return Id("datatype", t=t.members[_member(t, i, h5.COMPOUND)][2].copy())


@bi("H5T.get_member_offset")
def t_member_offset(nargout, tid, i):
    """H5T.get_member_offset(typeID, membno): where a member begins"""
    t = type_arg(tid)
    return float(t.members[_member(t, i, h5.COMPOUND)][1])


@bi("H5T.enum_create")
def t_enum(nargout, base):
    """H5T.enum_create(parentID): an enumeration of values of an integer type"""
    b = _atomic(type_arg(base), h5.INT).copy()
    c.dtype_of(b)
    return Id("datatype", t=h5.Type(h5.ENUM, b.size, base=b))


@bi("H5T.enum_insert")
def t_enum_insert(nargout, tid, name, value):
    """H5T.enum_insert(typeID, name, value): another name of an enumeration"""
    t = _atomic(modifiable(tid), h5.ENUM)
    name, x = text_arg(name), c.numeric(value, "The value")
    if x.size != 1:
        raise _err("H5T.enum_insert: the value must be a scalar.")
    v = c.pack_numbers(t.base, x)
    if name in t.names or v in t.values:
        raise _err("H5T.enum_insert: the enumeration has the name or the value already.")
    t.names.append(name)
    t.values.append(v)
    return NOVAL


def _enum_value(t, v):
    return _m._box(np.array(c.numbers(t.base, v).reshape((1, 1))))


@bi("H5T.enum_valueof", "H5T.get_member_value")
def t_enum_value(nargout, tid, member):
    """H5T.enum_valueof(typeID, name) and H5T.get_member_value(typeID, membno): a name's value"""
    t = _atomic(type_arg(tid), h5.ENUM)
    return _enum_value(t, t.values[_member(t, member)])


@bi("H5T.enum_nameof")
def t_enum_name(nargout, tid, value):
    """H5T.enum_nameof(typeID, value): the name of a value"""
    t = _atomic(type_arg(tid), h5.ENUM)
    v = c.pack_numbers(t.base, c.numeric(value, "The value"))
    if v not in t.values:
        raise _err("H5T.enum_nameof: the enumeration has no such value.")
    return Char(t.names[t.values.index(v)])


@bi("H5T.get_tag")
def t_tag(nargout, tid):
    """H5T.get_tag(typeID): an opaque type's description"""
    return Char(_atomic(type_arg(tid), h5.OPAQUE).tag.decode("utf-8", "replace"))


@bi("H5T.set_tag")
def t_set_tag(nargout, tid, tag):
    """H5T.set_tag(typeID, tag)"""
    t, b = _atomic(modifiable(tid), h5.OPAQUE), text_arg(tag, "tag").encode()
    if len(b) > 247:
        raise _err("H5T.set_tag: the tag is too long.")
    t.tag = b
    return NOVAL


# ------------------------------------------------------------------ H5A


ATTR_KINDS = ("file",) + OBJ


def attr_id(v, o, a):
    return Id("attribute", v.top, o=o, attr=a, path=v.path)


@bi("H5A.create")
def a_create(nargout, loc, name, typ, space, acpl="H5P_DEFAULT", aapl="H5P_DEFAULT"):
    """H5A.create(locID, name, typeID, spaceID, acplID, aaplID): a new attribute, zero until it is written"""
    v = ident(loc, *ATTR_KINDS)
    f, o, _ = loc_object(v)
    writable(v)
    name, t, sp = text_arg(name), type_arg(typ), extent_arg(space)
    enc = plist_arg(Char(acpl) if type(acpl) is str else acpl, "H5P_ATTRIBUTE_CREATE")["encoding"]
    if not name:
        raise _err("H5A.create: the attribute needs a name.")
    if o.attr(name) is not None:
        raise _err("H5A.create: the attribute '%s' already exists." % name)
    if t.addr is not None and typ.f is not f:
        t = t.copy()
    a = h5.Attr(name, t, sp, b"\0" * (sp.count() * t.size), 1 if enc or any(ord(x) > 127 for x in name) else 0)
    o.set_attr(a)
    return attr_id(v, o, a)


def _find_attr(v, o, name):
    a = o.attr(text_arg(name, "attribute's name"))
    if a is None:
        raise _err("There is no attribute '%s'." % _m._text(name))
    return attr_id(v, o, a)


@bi("H5A.open")
def a_open(nargout, loc, name, aapl=None):
    """H5A.open(objID, name, aaplID): an object's attribute"""
    v = ident(loc, *ATTR_KINDS)
    return _find_attr(v, loc_object(v)[1], name)


def _named(loc, name):
    v = ident(loc, *ATTR_KINDS)
    f, o, _ = loc_object(v)
    x = f.resolve(o, text_arg(name, "object's name"))
    if x is None:
        raise _err("The object '%s' is not in the file." % _m._text(name))
    return v, x


@bi("H5A.open_by_name")
def a_open_name(nargout, loc, obj, name, aapl=None, lapl=None):
    """H5A.open_by_name(locID, objname, name, aaplID, laplID)"""
    v, x = _named(loc, obj)
    return _find_attr(v, x, name)


def ordered(items, index, order):
    """links or attributes, sorted by name already, in the order an index type and direction ask for; without a
    recorded creation order, by name"""
    k = constant(index, "index type", "H5_INDEX_NAME", "H5_INDEX_CRT_ORDER")
    d = constant(order, "order", "H5_ITER_INC", "H5_ITER_DEC", "H5_ITER_NATIVE")
    if k and all(x.order is not None for x in items):
        items = sorted(items, key=lambda x: x.order)
    return list(reversed(items)) if d == 1 else list(items)


def nth(items, n):
    i = constant(n, "index")
    if not 0 <= i < len(items):
        raise _err("The index %d is beyond the %d there are." % (i, len(items)))
    return items[i]


@bi("H5A.open_by_idx")
def a_open_idx(nargout, loc, obj, index, order, n, aapl=None, lapl=None):
    """H5A.open_by_idx(locID, objname, idxType, order, n, aaplID, laplID): the attribute at a place, from 0"""
    v, x = _named(loc, obj)
    return attr_id(v, x, nth(ordered(x.attrs(), index, order), n))


@bi("H5A.close")
def a_close(nargout, aid):
    """H5A.close(attrID)"""
    return close(aid, "attribute")


@bi("H5A.read")
def a_read(nargout, aid, memtype=None):
    """H5A.read(attrID, memtypeID): an attribute's value"""
    v = ident(aid, "attribute")
    a = v.attr
    if a.space.dims is None:
        return np.zeros((0, 0))
    return convert_read(v.f, a.type, a.raw, a.space.dims, memtype)


@bi("H5A.write")
def a_write(nargout, aid, memtype, buf):
    """H5A.write(attrID, typeID, buf): an attribute's new value"""
    v = ident(aid, "attribute")
    f, a = writable(v), v.attr
    if not any(x is a for x in v.o.attrs()):
        raise _err("H5A.write: the attribute was deleted.")
    check_buffer(memtype, buf)
    v.o.change_attr(a, c.from_matlab(f, a.type, buf, a.space.count()))
    return NOVAL


@bi("H5A.delete")
def a_delete(nargout, loc, name):
    """H5A.delete(locID, name)"""
    v = ident(loc, *ATTR_KINDS)
    o = loc_object(v)[1]
    writable(v)
    name = text_arg(name, "attribute's name")
    if o.attr(name) is None:
        raise _err("There is no attribute '%s'." % name)
    o.delete_attr(name)
    return NOVAL


@bi("H5A.get_name")
def a_name(nargout, aid, *args):
    """H5A.get_name(attrID)"""
    encoding_args(args)
    return Char(ident(aid, "attribute").attr.name)


@bi("H5A.get_space")
def a_space(nargout, aid):
    """H5A.get_space(attrID): a copy of the attribute's dataspace"""
    return Id("dataspace", sp=ident(aid, "attribute").attr.space, sel=("all",))


@bi("H5A.get_type")
def a_type(nargout, aid):
    """H5A.get_type(attrID): the attribute's datatype, which can't be changed"""
    v = ident(aid, "attribute")
    return type_id(v, v.attr.type)


def attr_info(a):
    d = {"corder_valid": float(a.order is not None), "corder": float(a.order or 0), "cset": float(a.cset), "data_size": float(len(a.raw))}
    return Struct([d], (1, 1), list(d))


@bi("H5A.get_info")
def a_info(nargout, aid):
    """H5A.get_info(attrID): creation order, character set and size"""
    return attr_info(ident(aid, "attribute").attr)


def walk(items, start, call, data):
    """call(item, data) for each from start on, until a status isn't 0: (status, the next place, data)"""
    i, status = start, 0.0
    while i < len(items):
        status, data = call(items[i], data)
        i += 1
        if status:
            break
    return status, float(i), data


def callback(f, args, two):
    if two:
        r = f.call(2, args)
        if type(r) is not list or len(r) < 2 or r[0] is NOVAL or r[1] is NOVAL:
            raise _err("The callback must have two outputs: a status and the data for the next call.")
        s, data = r[0], r[1]
    else:
        s, data = _m._call(f, args, 1), None
    return _m._scalar(s), data


def function_arg(v):
    if type(v) not in (_m.Handle, _m.Anon, _m.Function, _m.Builtin):
        raise _err("The callback must be a function handle.")
    return v


@bi("H5A.iterate")
def a_iterate(nargout, loc, *args):
    """H5A.iterate(locID, idxType, order, idxStart, fcn, data), or (locID, idx, fcn): fcn for each attribute"""
    o = loc_object(ident(loc, *ATTR_KINDS))[1]
    if len(args) == 2:
        fcn = function_arg(args[1])
        s, _, _ = walk(o.attrs(), constant(args[0], "index"), lambda a, d: callback(fcn, [loc, Char(a.name)], False), None)
        return s
    if len(args) != 5:
        raise _err("H5A.iterate takes 3 or 6 arguments.")
    fcn = function_arg(args[3])
    start = 0 if is_empty(args[2]) else constant(args[2], "index")
    return outs(nargout, *walk(ordered(o.attrs(), args[0], args[1]), start,
                               lambda a, d: callback(fcn, [loc, Char(a.name), attr_info(a), d], True), args[4]))


# ------------------------------------------------------------------ H5L


def find_link(loc, name):
    """(the file, the group, the link) of a name, not followed at its end"""
    f, o, _ = loc_object(ident(loc, *LOC))
    name = text_arg(name, "link's name")
    r = f.lookup(o, name, False)
    if r is None or r[1] is None or h5.names_itself(name):
        raise _err("There is no link '%s'." % name)
    return f, r[0], r[1]


@bi("H5L.exists")
def l_exists(nargout, loc, name, lapl="H5P_DEFAULT"):
    """H5L.exists(locID, name, laplID): 1 if there is a link of the name"""
    f, o, _ = loc_object(ident(loc, *LOC))
    name = text_arg(name, "link's name")
    r = f.lookup(o, name, False)
    return float(r is not None and not h5.names_itself(name) and name != "")


@bi("H5L.create_hard")
def l_hard(nargout, obj, objname, loc, name, lcpl, lapl):
    """H5L.create_hard(objID, objname, linkID, linkname, lcplID, laplID): another name for an object"""
    f, o, _ = loc_object(ident(obj, *LOC))
    x = f.resolve(o, text_arg(objname, "object's name"))
    if x is None:
        raise _err("The object '%s' is not in the file." % _m._text(objname))
    _hard(f, x, loc, name, lcpl)
    return NOVAL


def _hard(f, x, loc, name, lcpl):
    if ident(loc, *LOC).f is not f:
        raise _err("A hard link can't lead to another file.")
    new_link(loc, name, plist_arg(lcpl, "H5P_LINK_CREATE"), lambda f: h5.Link("", "hard", x.addr))
    x.count_link(1)


@bi("H5L.create_soft")
def l_soft(nargout, target, loc, name, lcpl, lapl):
    """H5L.create_soft(targetPath, linkID, linkname, lcplID, laplID): a link to a path"""
    p = text_arg(target, "path")
    if not p:
        raise _err("H5L.create_soft: the link needs a path.")
    new_link(loc, name, plist_arg(lcpl, "H5P_LINK_CREATE"), lambda f: h5.Link("", "soft", p))
    return NOVAL


@bi("H5L.create_external")
def l_external(nargout, file, obj, loc, name, lcpl, lapl):
    """H5L.create_external(filename, objname, linkID, linkname, lcplID, laplID): a link to an object of another file"""
    p = text_arg(file, "file name"), text_arg(obj, "object's name")
    if not p[0] or not p[1]:
        raise _err("H5L.create_external: the link needs a file and an object.")
    new_link(loc, name, plist_arg(lcpl, "H5P_LINK_CREATE"), lambda f: h5.Link("", "external", p))
    return NOVAL


@bi("H5L.delete")
def l_delete(nargout, loc, name, lapl):
    """H5L.delete(locID, name, laplID)"""
    f, g, k = find_link(loc, name)
    writable(loc)
    g.remove_link(k.name)
    if k.kind == "hard":
        f.object(k.target).count_link(-1)
    return NOVAL


@bi("H5L.move", "H5L.copy")
def l_move(nargout, src, srcname, dst, dstname, lcpl, lapl):
    """H5L.move(srcID, srcname, destID, destname, lcplID, laplID): a link's new name; H5L.copy, another one"""
    raise _err("H5L.move and H5L.copy are not supported in Sagebrush: make a new link with H5L.create_hard or H5L.create_soft.")


def link_info(k):
    d = {"type": float({"hard": 0, "soft": 1, "external": 64}.get(k.kind, 65)), "corder_valid": float(k.order is not None),
         "corder": float(k.order or 0), "cset": float(k.cset)}
    if k.kind == "hard":
        d["address"] = float(k.target)
    elif k.kind == "soft":
        d["val_size"] = float(len(k.target.encode()) + 1)
    elif k.kind == "external":
        d["val_size"] = float(sum(len(x.encode()) + 1 for x in k.target) + 1)
    return Struct([d], (1, 1), list(d))


@bi("H5L.get_info")
def l_info(nargout, loc, name, lapl):
    """H5L.get_info(locID, name, laplID): a link's type, creation order and character set"""
    return link_info(find_link(loc, name)[2])


@bi("H5L.get_val")
def l_val(nargout, loc, name, lapl, *args):
    """H5L.get_val(locID, name, laplID): what a soft or external link leads to, in a cell array"""
    encoding_args(args)
    k = find_link(loc, name)[2]
    if k.kind not in ("soft", "external"):
        raise _err("H5L.get_val: the link is not a symbolic one.")
    v = (k.target,) if k.kind == "soft" else k.target
    return Cell([Char(x) for x in v], (len(v), 1))


def _group(loc, name):
    f, o, base = loc_object(ident(loc, *LOC))
    g = f.resolve(o, text_arg(name, "group's name"))
    if g is None or g.kind != "group":
        raise _err("'%s' is not a group of the file." % _m._text(name))
    return f, g, join(base, _m._text(name))


@bi("H5L.get_name_by_idx")
def l_name_idx(nargout, loc, name, index, order, n, lapl, *args):
    """H5L.get_name_by_idx(locID, groupname, idxType, order, n, laplID): the name at a place, from 0"""
    encoding_args(args)
    return Char(nth(ordered(_group(loc, name)[1].sorted_links(), index, order), n).name)


@bi("H5L.iterate")
def l_iterate(nargout, loc, index, order, start, fcn, data):
    """[status, idx, data] = H5L.iterate(groupID, idxType, order, idx, fcn, data): fcn for each link"""
    return _each_link(nargout, loc, loc_object(ident(loc, *LOC))[1], index, order, start, fcn, data)


@bi("H5L.iterate_by_name")
def l_iterate_name(nargout, loc, name, index, order, start, fcn, data, lapl):
    """H5L.iterate_by_name(locID, groupname, idxType, order, idx, fcn, data, laplID)"""
    f, g, path = _group(loc, name)
    return _each_link(nargout, object_id(loc.top, g, path), g, index, order, start, fcn, data)


def _each_link(nargout, v, g, index, order, start, fcn, data):
    function_arg(fcn)
    items = ordered(g.sorted_links(), index, order)
    return outs(nargout, *walk(items, 0 if is_empty(start) else constant(start, "index"),
                               lambda k, d: callback(fcn, [v, Char(k.name), d], True), data))


def _visit(f, g, index, order, objects):
    """the names below a group, each group's own after it: links, or objects once each"""
    out, seen = [], {g.addr}

    def go(g, pre):
        for k in ordered(g.sorted_links(), index, order):
            new = k.kind == "hard" and k.target not in seen
            if new or not objects:
                out.append(pre + k.name)
            if new:
                seen.add(k.target)
                o = f.object(k.target)
                if o.kind == "group":
                    go(o, pre + k.name + "/")
    go(g, "")
    return out


@bi("H5L.visit")
def l_visit(nargout, loc, index, order, fcn, data):
    """[status, data] = H5L.visit(groupID, idxType, order, fcn, data): fcn for each link in and below a group"""
    f, g, _ = loc_object(ident(loc, *LOC))
    return _visit_links(nargout, loc, f, g, index, order, fcn, data)


@bi("H5L.visit_by_name")
def l_visit_name(nargout, loc, name, index, order, fcn, data, lapl):
    """H5L.visit_by_name(locID, groupname, idxType, order, fcn, data, laplID)"""
    f, g, path = _group(loc, name)
    return _visit_links(nargout, object_id(loc.top, g, path), f, g, index, order, fcn, data)


def _visit_links(nargout, loc, f, g, index, order, fcn, data):
    function_arg(fcn)
    s, _, d = walk(_visit(f, g, index, order, False), 0, lambda n, d: callback(fcn, [loc, Char(n), d], True), data)
    return outs(nargout, s, d)


# ------------------------------------------------------------------ H5O


@bi("H5O.open")
def o_open(nargout, loc, name, lapl):
    """H5O.open(locID, name, laplID): a group, dataset or named datatype"""
    return open_object(loc, name)


@bi("H5O.open_by_idx")
def o_open_idx(nargout, loc, name, index, order, n, lapl):
    """H5O.open_by_idx(locID, groupname, idxType, order, n, laplID): the object at a place, from 0"""
    f, g, path = _group(loc, name)
    k = nth(ordered(g.sorted_links(), index, order), n)
    o = f.follow(g, k)
    if o is None:
        raise _err("The link '%s' leads nowhere." % k.name)
    return object_id(loc.top, o, join(path, k.name))


@bi("H5O.close")
def o_close(nargout, oid):
    """H5O.close(objID)"""
    return close(oid, *OBJ)


@bi("H5O.get_info")
def o_info(nargout, oid):
    """H5O.get_info(objID): an object's address, type, number of links and number of attributes"""
    f, o, _ = loc_object(oid)
    if any(f.object(a).gone for a in f.using):
        # (what an object without a name leads to counts until its last identifier is closed)
        sweep(oid)
    d = {"addr": float(o.addr), "type": {"group": 0.0, "dataset": 1.0, "datatype": 2.0}[o.kind], "rc": float(o.refcount()),
         "num_attrs": float(len(o.attrs()))}
    return Struct([d], (1, 1), list(d))


@bi("H5O.link")
def o_link(nargout, oid, loc, name, lcpl, lapl):
    """H5O.link(objID, locID, linkname, lcplID, laplID): another name for an object"""
    f, x, _ = loc_object(ident(oid, *OBJ))
    _hard(f, x, loc, name, lcpl)
    return NOVAL


@bi("H5O.get_comment")
def o_comment(nargout, oid):
    """H5O.get_comment(objID)"""
    return _comment(loc_object(oid)[1])


@bi("H5O.get_comment_by_name")
def o_comment_name(nargout, loc, name, lapl):
    """H5O.get_comment_by_name(locID, name, laplID)"""
    return _comment(_named(loc, name)[1])


def _comment(o):
    d = o.find(h5.M_COMMENT)
    return Char(d.split(b"\0")[0].decode("utf-8", "replace") if d else "")


def _set_comment(v, o, text):
    writable(v)
    s = text_arg(text, "comment").encode()
    if s:
        o.put(h5.M_COMMENT, s + b"\0")
    else:
        o.drop(h5.M_COMMENT)
    o.save()
    return NOVAL


@bi("H5O.set_comment")
def o_set_comment(nargout, oid, text):
    """H5O.set_comment(objID, comment)"""
    return _set_comment(ident(oid, *ATTR_KINDS), loc_object(oid)[1], text)


@bi("H5O.set_comment_by_name")
def o_set_comment_name(nargout, loc, name, text, lapl):
    """H5O.set_comment_by_name(locID, name, comment, laplID)"""
    v, o = _named(loc, name)
    return _set_comment(v, o, text)


@bi("H5O.visit")
def o_visit(nargout, loc, index, order, fcn, data):
    """[status, data] = H5O.visit(objID, idxType, order, fcn, data): fcn for the object itself, ".", and each below it"""
    f, o, _ = loc_object(loc)
    return _visit_objects(nargout, loc, f, o, index, order, fcn, data)


@bi("H5O.visit_by_name")
def o_visit_name(nargout, loc, name, index, order, fcn, data, lapl):
    """H5O.visit_by_name(locID, objname, idxType, order, fcn, data, laplID)"""
    v = open_object(loc, name)
    return _visit_objects(nargout, v, v.f, v.o, index, order, fcn, data)


def _visit_objects(nargout, loc, f, o, index, order, fcn, data):
    function_arg(fcn)
    names = ["."] + (_visit(f, o, index, order, True) if o.kind == "group" else [])
    s, _, d = walk(names, 0, lambda n, d: callback(fcn, [loc, Char(n), d], True), data)
    return outs(nargout, s, d)


# ------------------------------------------------------------------ H5I


KIND_NUMBERS = {"file": 1.0, "group": 2.0, "datatype": 3.0, "dataspace": 4.0, "dataset": 5.0}


@bi("H5I.get_type")
def i_type(nargout, v):
    """H5I.get_type(objID): 1 file, 2 group, 3 datatype, 4 dataspace, 5 dataset"""
    k = ident(v).kind
    if k not in KIND_NUMBERS:
        raise _err("H5I.get_type of a %s is not supported in Sagebrush: its number differs between versions of HDF5." % k)
    return KIND_NUMBERS[k]


@bi("H5I.is_valid")
def i_valid(nargout, v):
    """H5I.is_valid(objID): 1 for an open identifier"""
    return float(type(v) is Id and v.valid)


@bi("H5I.get_ref")
def i_ref(nargout, v):
    """H5I.get_ref(objID): how often the identifier must be closed"""
    e = ident(v).entry
    sweep(v)
    return float(e.refs)


@bi("H5I.inc_ref")
def i_inc(nargout, v):
    """H5I.inc_ref(objID)"""
    e = ident(v).entry
    e.refs += 1
    v.part.own += 1
    return float(e.refs)


@bi("H5I.dec_ref")
def i_dec(nargout, v):
    """H5I.dec_ref(objID)"""
    return float(ident(v).drop())


@bi("H5I.get_file_id")
def i_file(nargout, v):
    """H5I.get_file_id(objID): the identifier of the file an object was opened through, with one more reference to it, or a
    new one when that is closed"""
    v = ident(v)
    if v.f is None:
        raise _err("H5I.get_file_id: the identifier belongs to no file.")
    return top_id(v.top)


@bi("H5I.get_name")
def i_name(nargout, v, *args):
    """H5I.get_name(objID): the path a group, dataset or named datatype was opened by, or another one when that is gone, ''
    when there is none"""
    encoding_args(args)
    v = ident(v)
    if v.kind == "datatype" and v.o is None:
        raise _err("H5I.get_name: the datatype is not a named one.")
    if v.kind not in ATTR_KINDS + ("attribute",):
        return Char("")
    if v.o is None:
        return Char("/")
    try:
        there = v.path != "" and v.f.resolve(v.f.root, v.path) is v.o
    except h5.H5Error:
        there = False
    return Char(v.path if there else path_to(v.f, v.o))


# ------------------------------------------------------------------ H5P


def defaults(cls):
    p = {"class": cls}
    if cls == "H5P_DATASET_CREATE":
        p.update(layout=h5.CONTIGUOUS, chunk=None, filters=(), fill="default", alloc_time=0, fill_time=2)
    elif cls == "H5P_FILE_ACCESS":
        p.update(low=0, high=4, relax=0, close=0)
    elif cls == "H5P_FILE_CREATE":
        p.update(sizes=(8, 8), userblock=0)
    elif cls == "H5P_LINK_CREATE":
        p.update(intermediate=0, encoding=0)
    elif cls in ("H5P_ATTRIBUTE_CREATE", "H5P_STRING_CREATE"):
        p.update(encoding=0)
    elif cls == "H5P_GROUP_CREATE":
        p.update(link_order=0)
    return p


def plist(v, *cls):
    p = ident(v, "property list").pl
    if cls and p["class"] not in cls:
        raise _err("The property list is of the class '%s', where '%s' is needed." % (PLIST_CLASSES[p["class"]], PLIST_CLASSES[cls[0]]))
    return p


DCPL, FAPL, LCPL, GCPL = "H5P_DATASET_CREATE", "H5P_FILE_ACCESS", "H5P_LINK_CREATE", "H5P_GROUP_CREATE"
TEXT_LISTS = ("H5P_ATTRIBUTE_CREATE", LCPL, "H5P_STRING_CREATE")


@bi("H5P.create")
def p_create(nargout, cls):
    """H5P.create(classID): a property list with the defaults of its class"""
    name = cls.pl["class"] if type(cls) is Id and cls.kind == "property list class" else text_arg(cls, "class")
    if name not in PLIST_CLASSES:
        raise _err("H5P.create: '%s' is not a class of property lists." % name)
    return Id("property list", pl=defaults(name))


@bi("H5P.copy")
def p_copy(nargout, pid):
    """H5P.copy(plistID)"""
    return Id("property list", pl=dict(plist(pid)))


@bi("H5P.close")
def p_close(nargout, pid):
    """H5P.close(plistID)"""
    return NOVAL if _m._istext(pid) and _m._text(pid) == "H5P_DEFAULT" else close(pid, "property list")


@bi("H5P.get_class")
def p_class(nargout, pid):
    """H5P.get_class(plistID): the property list's class"""
    return Id("property list class", pl={"class": plist(pid)["class"]})


@bi("H5P.close_class")
def p_close_class(nargout, cid):
    """H5P.close_class(classID)"""
    return close(cid, "property list class")


@bi("H5P.get_class_name")
def p_class_name(nargout, cid):
    """H5P.get_class_name(classID)"""
    return Char(PLIST_CLASSES[ident(cid, "property list class").pl["class"]])


def _pl_key(p):
    return {k: (v[0].key(), v[1]) if k == "fill" and type(v) is tuple else v for k, v in p.items()}


@bi("H5P.equal")
def p_equal(nargout, a, b):
    """H5P.equal(plistID1, plistID2): 1 for lists of the same class with the same values"""
    kinds = ("property list", "property list class")
    return float(ident(a, *kinds).kind == ident(b, *kinds).kind and _pl_key(a.pl) == _pl_key(b.pl))


@bi("H5P.set_chunk")
def p_set_chunk(nargout, pid, dims):
    """H5P.set_chunk(dcplID, dims): the chunked layout with chunks of this size, slowest dimension first"""
    d = dims_arg(dims, "The chunk's dimensions")
    if not d or 0 in d or h5._prod(d) >= 1 << 32:
        raise _err("H5P.set_chunk: the dimensions must be positive, with fewer than 2^32 elements in a chunk.")
    plist(pid, DCPL).update(layout=h5.CHUNKED, chunk=tuple(d))
    return NOVAL


@bi("H5P.get_chunk")
def p_get_chunk(nargout, pid):
    """[rank, dims] = H5P.get_chunk(dcplID)"""
    p = plist(pid, DCPL)
    if p["layout"] != h5.CHUNKED or not p["chunk"]:
        raise _err("H5P.get_chunk: the layout is not chunked.")
    return outs(nargout, float(len(p["chunk"])), row(p["chunk"]))


@bi("H5P.set_layout")
def p_set_layout(nargout, pid, layout):
    """H5P.set_layout(dcplID, layout)"""
    k = constant(layout, "layout", "H5D_COMPACT", "H5D_CONTIGUOUS", "H5D_CHUNKED", "H5D_VIRTUAL")
    p = plist(pid, DCPL)
    p.update(layout=k, chunk=p["chunk"] if k == h5.CHUNKED else None)
    return NOVAL


@bi("H5P.get_layout")
def p_get_layout(nargout, pid):
    """H5P.get_layout(dcplID): 0 compact, 1 contiguous, 2 chunked, 3 virtual"""
    return float(plist(pid, DCPL)["layout"])


def add_filter(pid, fid, flags, cd):
    p = plist(pid, DCPL)
    if any(x[0] == fid for x in p["filters"]):
        p["filters"] = tuple((fid, flags, cd) if x[0] == fid else x for x in p["filters"])
    else:
        p["filters"] += ((fid, flags, cd),)
    return NOVAL


@bi("H5P.set_deflate")
def p_deflate(nargout, pid, level):
    """H5P.set_deflate(dcplID, level): compression, from 0 to 9"""
    n = constant(level, "compression level")
    if not 0 <= n <= 9:
        raise _err("H5P.set_deflate: the level must be from 0 to 9.")
    return add_filter(pid, h5.DEFLATE, 1, [n])


@bi("H5P.set_shuffle")
def p_shuffle(nargout, pid):
    """H5P.set_shuffle(dcplID): the bytes of equal rank together, before a compression"""
    return add_filter(pid, h5.SHUFFLE, 1, [])


@bi("H5P.set_fletcher32")
def p_fletcher(nargout, pid):
    """H5P.set_fletcher32(dcplID): a checksum for each chunk"""
    return add_filter(pid, h5.FLETCHER32, 0, [])


@bi("H5P.set_nbit")
def p_nbit(nargout, pid):
    """H5P.set_nbit(dcplID): the n-bit filter; a dataset with it can't be created in Sagebrush"""
    return add_filter(pid, h5.NBIT, 1, [])


@bi("H5P.get_nfilters")
def p_nfilters(nargout, pid):
    """H5P.get_nfilters(dcplID): the number of filters"""
    return float(len(plist(pid, DCPL)["filters"]))


def filter_values(x):
    return [float(x[1]), row(x[2]), Char(h5.FILTER_NAMES.get(x[0], "")), float(filter_config(x[0]))]


def filter_config(fid):
    return 3 if fid in (h5.DEFLATE, h5.SHUFFLE, h5.FLETCHER32) else 0


@bi("H5P.get_filter")
def p_filter(nargout, pid, n):
    """[filter, flags, values, name, config] = H5P.get_filter(dcplID, idx)"""
    x = nth(plist(pid, DCPL)["filters"], n)
    return outs(nargout, float(x[0]), *filter_values(x))


@bi("H5P.get_filter_by_id")
def p_filter_id(nargout, pid, fid):
    """[flags, values, name, config] = H5P.get_filter_by_id(dcplID, filter)"""
    k = constant(fid, "filter")
    for x in plist(pid, DCPL)["filters"]:
        if x[0] == k:
            return outs(nargout, *filter_values(x))
    raise _err("H5P.get_filter_by_id: the property list doesn't have the filter.")


@bi("H5P.remove_filter")
def p_remove(nargout, pid, fid):
    """H5P.remove_filter(dcplID, filter)"""
    p, k = plist(pid, DCPL), constant(fid, "filter")
    if all(x[0] != k for x in p["filters"]):
        raise _err("H5P.remove_filter: the property list doesn't have the filter.")
    p["filters"] = tuple(x for x in p["filters"] if x[0] != k)
    return NOVAL


@bi("H5P.all_filters_avail")
def p_all(nargout, pid):
    """H5P.all_filters_avail(dcplID): 1 if Sagebrush has every filter of the list"""
    return float(all(filter_config(x[0]) for x in plist(pid, DCPL)["filters"]))


@bi("H5P.set_fill_value")
def p_set_fill(nargout, pid, typ, value):
    """H5P.set_fill_value(dcplID, typeID, value): what unwritten elements read as; [] for none"""
    p = plist(pid, DCPL)
    if is_empty(value):
        p["fill"] = None
        return NOVAL
    t = type_arg(typ).copy()
    if t.detect(h5.VLEN) or t.detect(h5.REFERENCE):
        raise _err("H5P.set_fill_value: a fill value of variable length, or a reference, is not supported in Sagebrush.")
    p["fill"] = (t, c.from_matlab(None, t, value, 1))
    return NOVAL


@bi("H5P.get_fill_value")
def p_get_fill(nargout, pid, typ):
    """H5P.get_fill_value(dcplID, typeID): the fill value, as this type"""
    v, t = plist(pid, DCPL)["fill"], type_arg(typ)
    if v is None:
        raise _err("H5P.get_fill_value: the fill value is undefined.")
    if v == "default":
        if t.cls not in (h5.INT, h5.FLOAT):
            raise _err("H5P.get_fill_value: the default for a type that is not a number is not supported in Sagebrush.")
        v = (t, b"\0" * t.size)
    return convert_read(None, v[0], v[1], (), typ)


@bi("H5P.fill_value_defined")
def p_fill_defined(nargout, pid):
    """H5P.fill_value_defined(dcplID): 0 undefined, 1 the default, 2 set"""
    v = plist(pid, DCPL)["fill"]
    return 0.0 if v is None else 1.0 if v == "default" else 2.0


ALLOC_TIMES = ("H5D_ALLOC_TIME_DEFAULT", "H5D_ALLOC_TIME_EARLY", "H5D_ALLOC_TIME_LATE", "H5D_ALLOC_TIME_INCR")
FILL_TIMES = ("H5D_FILL_TIME_ALLOC", "H5D_FILL_TIME_NEVER", "H5D_FILL_TIME_IFSET")


@bi("H5P.set_fill_time")
def p_set_fill_time(nargout, pid, when):
    """H5P.set_fill_time(dcplID, time)"""
    plist(pid, DCPL)["fill_time"] = constant(when, "fill time", *FILL_TIMES)
    return NOVAL


@bi("H5P.get_fill_time")
def p_get_fill_time(nargout, pid):
    """H5P.get_fill_time(dcplID)"""
    return float(plist(pid, DCPL)["fill_time"])


@bi("H5P.set_alloc_time")
def p_set_alloc(nargout, pid, when):
    """H5P.set_alloc_time(dcplID, time)"""
    plist(pid, DCPL)["alloc_time"] = constant(when, "allocation time", *ALLOC_TIMES)
    return NOVAL


@bi("H5P.get_alloc_time")
def p_get_alloc(nargout, pid):
    """H5P.get_alloc_time(dcplID)"""
    p = plist(pid, DCPL)
    return float(p["alloc_time"] or {h5.COMPACT: 1, h5.CONTIGUOUS: 2, h5.CHUNKED: 3}.get(p["layout"], 3))


@bi("H5P.set_libver_bounds")
def p_set_libver(nargout, pid, low, high):
    """H5P.set_libver_bounds(faplID, low, high); Sagebrush writes the format of HDF5 1.8 whatever they are"""
    names = [k for k in CONSTANTS if k.startswith("H5F_LIBVER_")]
    a, b = constant(low, "library version", *names), constant(high, "library version", *names)
    if b == 0 or a > b:
        raise _err("H5P.set_libver_bounds: the high bound must be above the earliest, and not below the low one.")
    plist(pid, FAPL).update(low=a, high=b)
    return NOVAL


@bi("H5P.get_libver_bounds")
def p_get_libver(nargout, pid):
    """[low, high] = H5P.get_libver_bounds(faplID)"""
    p = plist(pid, FAPL)
    return outs(nargout, float(p["low"]), float(p["high"]))


@bi("H5P.get_relax_file_integrity_checks")
def p_relax(nargout, pid):
    """H5P.get_relax_file_integrity_checks(faplID): 0, every check is made"""
    return float(plist(pid, FAPL)["relax"])


@bi("H5P.set_fclose_degree")
def p_set_degree(nargout, pid, degree):
    """H5P.set_fclose_degree(faplID, degree): what closing a file does while objects of it are open"""
    k = constant(degree, "close degree", "H5F_CLOSE_DEFAULT", "H5F_CLOSE_WEAK", "H5F_CLOSE_SEMI", "H5F_CLOSE_STRONG")
    if k > 1:
        raise _err("H5P.set_fclose_degree: only \"H5F_CLOSE_WEAK\" is supported in Sagebrush: a file stays open until its objects are closed.")
    plist(pid, FAPL)["close"] = k
    return NOVAL


@bi("H5P.get_fclose_degree")
def p_get_degree(nargout, pid):
    """H5P.get_fclose_degree(faplID)"""
    return float(plist(pid, FAPL)["close"])


@bi("H5P.get_sizes")
def p_get_sizes(nargout, pid):
    """[offsets, lengths] = H5P.get_sizes(fcplID): the bytes of an address and of a size in the file"""
    return outs(nargout, *[float(x) for x in plist(pid, "H5P_FILE_CREATE")["sizes"]])


@bi("H5P.get_userblock")
def p_get_block(nargout, pid):
    """H5P.get_userblock(fcplID): the bytes before the HDF5 data"""
    return float(plist(pid, "H5P_FILE_CREATE")["userblock"])


@bi("H5P.isa_class")
def p_isa(nargout, pid, cls):
    """H5P.isa_class(plistID, classID): 1 if the property list is of the class"""
    p = plist(pid)["class"]
    k = cls.pl["class"] if type(cls) is Id and cls.kind == "property list class" else text_arg(cls, "class")
    if k not in PLIST_CLASSES:
        raise _err("H5P.isa_class: '%s' is not a class of property lists." % k)
    if p != k and "H5P_OBJECT_CREATE" == k:
        raise _err("H5P.isa_class: how the classes derive from each other is not supported in Sagebrush.")
    return float(p == k)


@bi("H5P.set_char_encoding")
def p_set_encoding(nargout, pid, enc):
    """H5P.set_char_encoding(plistID, encoding): the character set of the names created with the list"""
    plist(pid, *TEXT_LISTS)["encoding"] = constant(enc, "character set", "H5T_CSET_ASCII", "H5T_CSET_UTF8")
    return NOVAL


@bi("H5P.get_char_encoding")
def p_get_encoding(nargout, pid):
    """H5P.get_char_encoding(plistID)"""
    return float(plist(pid, *TEXT_LISTS)["encoding"])


@bi("H5P.set_create_intermediate_group")
def p_set_between(nargout, pid, flag):
    """H5P.set_create_intermediate_group(lcplID, flag): make the missing groups of a path"""
    plist(pid, LCPL)["intermediate"] = int(_m._scalar(flag) != 0)
    return NOVAL


@bi("H5P.get_create_intermediate_group")
def p_get_between(nargout, pid):
    """H5P.get_create_intermediate_group(lcplID)"""
    return float(plist(pid, LCPL)["intermediate"])


@bi("H5P.set_link_creation_order")
def p_set_order(nargout, pid, flags):
    """H5P.set_link_creation_order(gcplID, order): "H5P_CRT_ORDER_TRACKED" records the order of the links"""
    k = constant(flags, "creation order", "H5P_CRT_ORDER_TRACKED", "H5P_CRT_ORDER_INDEXED") if _m._istext(flags) else constant(flags)
    if k not in (0, 1):
        raise _err("H5P.set_link_creation_order: an index of the creation order is not supported in Sagebrush; \"H5P_CRT_ORDER_TRACKED\" is.")
    plist(pid, GCPL)["link_order"] = k
    return NOVAL


@bi("H5P.get_link_creation_order")
def p_get_order(nargout, pid):
    """H5P.get_link_creation_order(gcplID)"""
    return float(plist(pid, GCPL)["link_order"])


# ------------------------------------------------------------------ H5R


def ref_object(loc, kind, ref):
    v = ident(loc, *ATTR_KINDS)
    if constant(kind, "reference type", "H5R_OBJECT", "H5R_DATASET_REGION"):
        raise _err("References to regions of datasets are not supported in Sagebrush.")
    a = c.numeric(ref, "The reference")
    if a.dtype != np.uint8 or a.size != 8:
        raise _err("An object reference is 8 uint8 values.")
    addr = int.from_bytes(np.array(a, order="C").tobytes()[:v.f.so], "little")
    if addr in (0, v.f.undef):
        raise _err("The reference points to nothing.")
    return v, v.f.object(addr)


def path_to(f, o):
    """a path to an object, the first by name; '' when none leads to it"""
    if o.gone:
        return ""
    if o.addr == f.root_addr:
        return "/"
    for n in _visit(f, f.root, 0.0, 0.0, True):
        if f.lookup(f.root, n, False)[1].target == o.addr:
            return "/" + n
    return ""


@bi("H5R.create")
def r_create(nargout, loc, name, kind, space):
    """H5R.create(locID, objname, "H5R_OBJECT", -1): a reference to an object, 8 uint8 values"""
    if constant(kind, "reference type", "H5R_OBJECT", "H5R_DATASET_REGION"):
        raise _err("H5R.create: references to regions of datasets are not supported in Sagebrush.")
    o = _named(loc, name)[1]
    return _m._box(np.array(np.frombuffer(o.addr.to_bytes(8, "little"), dtype=np.uint8).reshape((1, 8))))


@bi("H5R.dereference")
def r_open(nargout, loc, *args):
    """H5R.dereference(dsID, reftype, ref): the object a reference points to"""
    if len(args) not in (2, 3):
        raise _err("H5R.dereference takes 3 or 4 arguments.")
    v, o = ref_object(loc, *args[-2:])
    return object_id(v.top, o, path_to(v.f, o))


@bi("H5R.get_name")
def r_name(nargout, loc, kind, ref, *args):
    """H5R.get_name(locID, reftype, ref): a path to the object a reference points to"""
    encoding_args(args)
    v, o = ref_object(loc, kind, ref)
    return Char(path_to(v.f, o))


@bi("H5R.get_obj_type")
def r_type(nargout, loc, kind, ref):
    """H5R.get_obj_type(locID, reftype, ref): 0 a group, 1 a dataset, 2 a named datatype"""
    return {"group": 0.0, "dataset": 1.0, "datatype": 2.0}[ref_object(loc, kind, ref)[1].kind]


# ------------------------------------------------------------------ H5DS (the HDF5 Dimension Scale Specification)


def _attr_texts(f, o, name):
    a = o.attr(name)
    return c.strings(f, a.type, a.raw) if a is not None and c.is_text(a.type) and a.space.dims is not None else None


def _dimension(o, dim):
    i = constant(dim, "dimension")
    n = len(o.space.dims or ())
    if not 0 <= i < n:
        raise _err("The dataset has no dimension %d (they count from 0)." % i)
    return i, n


@bi("H5DS.is_scale")
def ds_is(nargout, did):
    """H5DS.is_scale(dsID): 1 for a dimension scale"""
    v = ident(did, "dataset")
    return float(_attr_texts(v.f, v.o, "CLASS") == ["DIMENSION_SCALE"])


@bi("H5DS.set_scale")
def ds_set(nargout, did, name):
    """H5DS.set_scale(dsID, name): make the dataset a dimension scale"""
    v = ident(did, "dataset")
    writable(v)
    for k, s in (("CLASS", "DIMENSION_SCALE"), ("NAME", text_arg(name))):
        b = s.encode() + b"\0"
        v.o.set_attr(h5.Attr(k, h5.string_type(len(b)), h5.Space(()), b, 0))
    return NOVAL


@bi("H5DS.get_scale_name")
def ds_name(nargout, did):
    """H5DS.get_scale_name(dimscaleID)"""
    v = ident(did, "dataset")
    if _attr_texts(v.f, v.o, "CLASS") != ["DIMENSION_SCALE"]:
        raise _err("H5DS.get_scale_name: the dataset is not a dimension scale.")
    return Char((_attr_texts(v.f, v.o, "NAME") or [""])[0])


@bi("H5DS.get_label")
def ds_label(nargout, did, dim):
    """H5DS.get_label(dsID, dim): a dimension's label, '' for none"""
    v = ident(did, "dataset")
    i, n = _dimension(v.o, dim)
    x = _attr_texts(v.f, v.o, "DIMENSION_LABELS")
    return Char(x[i] if x is not None and len(x) == n else "")


@bi("H5DS.set_label")
def ds_set_label(nargout, did, dim, label):
    """H5DS.set_label(dsID, dim, label)"""
    v = ident(did, "dataset")
    f = writable(v)
    i, n = _dimension(v.o, dim)
    x = _attr_texts(f, v.o, "DIMENSION_LABELS")
    x = x if x is not None and len(x) == n else [""] * n
    x[i] = text_arg(label, "label")
    v.o.set_attr(h5.Attr("DIMENSION_LABELS", h5.string_type(None), h5.Space((n,)), f.vlen_put([s.encode() + b"\0" if s else b"" for s in x]), 0))
    return NOVAL


@bi("H5DS.get_num_scales")
def ds_count(nargout, did, dim):
    """H5DS.get_num_scales(dsID, dim): how many scales a dimension has"""
    v = ident(did, "dataset")
    i, n = _dimension(v.o, dim)
    a = v.o.attr("DIMENSION_LIST")
    return 0.0 if a is None or a.type.cls != h5.VLEN or a.space.count() != n else float(h5._uint(a.raw, i * a.type.size, 4))


# ------------------------------------------------------------------ H5Z, H5ML, H5


@bi("H5Z.filter_avail")
def z_avail(nargout, fid):
    """H5Z.filter_avail(filterID): 1 for a filter Sagebrush has (deflate, shuffle, fletcher32)"""
    return float(filter_config(constant(fid, "filter")) > 0)


@bi("H5Z.get_filter_info")
def z_info(nargout, fid):
    """H5Z.get_filter_info(filterID): 1 for encoding plus 2 for decoding"""
    return float(filter_config(constant(fid, "filter")))


@bi("H5ML.get_constant_value")
def ml_value(nargout, name):
    """H5ML.get_constant_value(name): a constant's number; for a predefined datatype, an identifier of it"""
    name = text_arg(name, "constant")
    if name in CONSTANTS:
        return float(CONSTANTS[name])
    t = predefined(name)
    if t is None:
        raise _err("H5ML.get_constant_value: '%s' is not a constant that Sagebrush has." % name)
    t.locked = True
    return Id("datatype", t=t, constant=name)


@bi("H5ML.compare_values")
def ml_compare(nargout, a, b):
    """H5ML.compare_values(value1, value2): whether two values, or names of constants, are the same"""
    def value(v):
        if _m._istext(v):
            v = ml_value(1, v)
        if type(v) is Id:
            return getattr(v, "constant", v)
        return _m._scalar(v)
    return bool(value(a) == value(b))


@bi("H5ML.get_constant_names")
def ml_names(nargout):
    """H5ML.get_constant_names(): the constants Sagebrush has, in a cell array"""
    x = sorted(list(CONSTANTS) + TYPE_NAMES)
    return Cell([Char(s) for s in x], (len(x), 1))


@bi("H5ML.get_mem_datatype")
def ml_mem(nargout, oid):
    """H5ML.get_mem_datatype(ID): the datatype in memory for a dataset or attribute"""
    v = ident(oid, "dataset", "attribute")
    return Id("datatype", t=native(v.o.type if v.kind == "dataset" else v.attr.type))


@bi("H5.open", "H5.close", "H5.garbage_collect")
def h_open(nargout):
    """H5.open(), H5.close() and H5.garbage_collect(): nothing to do, as there is no library to start"""
    return NOVAL


# ------------------------------------------------------------------ documented, and refused


@bi("H5.get_libversion", "H5.set_free_list_limits", "H5D.vlen_get_buf_size", "H5DS.attach_scale", "H5DS.detach_scale")
@bi("H5DS.iterate_scales", "H5F.get_freespace", "H5F.get_info", "H5F.get_mdc_config", "H5F.get_mdc_hit_rate")
@bi("H5F.get_mdc_size", "H5F.get_metadata_read_retry_info", "H5F.get_obj_count", "H5F.get_obj_ids", "H5F.mount")
@bi("H5F.set_mdc_config", "H5F.start_swmr_write", "H5F.unmount", "H5ML.get_function_names", "H5O.are_mdc_flushes_disabled")
@bi("H5O.copy", "H5O.disable_mdc_flushes", "H5O.enable_mdc_flushes", "H5O.get_info2", "H5O.visit2", "H5O.visit_by_name2")
@bi("H5P.exist", "H5P.get", "H5P.get_alignment", "H5P.get_attr_creation_order", "H5P.get_attr_phase_change")
@bi("H5P.get_btree_ratios", "H5P.get_chunk_cache", "H5P.get_chunk_opts", "H5P.get_class_parent", "H5P.get_copy_object")
@bi("H5P.get_driver", "H5P.get_edc_check", "H5P.get_external", "H5P.get_external_count", "H5P.get_family_offset")
@bi("H5P.get_fapl_core", "H5P.get_fapl_family", "H5P.get_fapl_multi", "H5P.get_file_space_page_size")
@bi("H5P.get_file_space_strategy", "H5P.get_gc_references", "H5P.get_hyper_vector_size", "H5P.get_istore_k")
@bi("H5P.get_link_phase_change", "H5P.get_mdc_config", "H5P.get_meta_block_size", "H5P.get_metadata_read_attempts")
@bi("H5P.get_multi_type", "H5P.get_nprops", "H5P.get_page_buffer_size", "H5P.get_sieve_buf_size", "H5P.get_size")
@bi("H5P.get_small_data_block_size", "H5P.get_sym_k", "H5P.get_version", "H5P.get_virtual_count", "H5P.get_virtual_dsetname")
@bi("H5P.get_virtual_filename", "H5P.get_virtual_printf_gap", "H5P.get_virtual_srcspace", "H5P.get_virtual_view")
@bi("H5P.get_virtual_vspace", "H5P.iterate", "H5P.modify_filter", "H5P.set", "H5P.set_alignment")
@bi("H5P.set_attr_creation_order", "H5P.set_attr_phase_change", "H5P.set_btree_ratios", "H5P.set_chunk_cache")
@bi("H5P.set_chunk_opts", "H5P.set_copy_object", "H5P.set_edc_check", "H5P.set_external", "H5P.set_family_offset")
@bi("H5P.set_fapl_core", "H5P.set_fapl_family", "H5P.set_fapl_log", "H5P.set_fapl_multi", "H5P.set_fapl_sec2")
@bi("H5P.set_fapl_split", "H5P.set_fapl_stdio", "H5P.set_file_space_page_size", "H5P.set_file_space_strategy")
@bi("H5P.set_filter", "H5P.set_gc_references", "H5P.set_hyper_vector_size", "H5P.set_istore_k", "H5P.set_link_phase_change")
@bi("H5P.set_mdc_config", "H5P.set_meta_block_size", "H5P.set_metadata_read_attempts", "H5P.set_multi_type")
@bi("H5P.set_page_buffer_size", "H5P.set_relax_file_integrity_checks", "H5P.set_scaleoffset", "H5P.set_sieve_buf_size")
@bi("H5P.set_sizes", "H5P.set_small_data_block_size", "H5P.set_sym_k", "H5P.set_szip", "H5P.set_userblock")
@bi("H5P.set_virtual", "H5P.set_virtual_printf_gap", "H5P.set_virtual_view", "H5R.get_region")
@bi("H5S.get_select_hyper_blocklist", "H5T.get_create_plist")
def x_refuse(nargout, *args):
    """functions of the library that Sagebrush refuses: virtual and external data, mounted files, caches, drivers, ..."""
    raise _err("This HDF5 function is not available in Sagebrush: it is about a part of the library or of the format that Sagebrush "
               "doesn't have.")
