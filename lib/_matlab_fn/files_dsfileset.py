"""matlab.io.datastore.DsFileSet, a set of files, and its methods (lib/_matlab_fn/__init__.py: loaded at its first call).

The rules are those of the class's page and its methods' pages in MathWorks' documentation.  What they leave open (hidden
files, the classes of the columns nextfile gives, how partition divides a remainder, ...) is refused in words."""

import os as _os

import _matlab as _m
from _matlab import Cell, Char, Str, StrArr, Struct, _err, _istext, _isnumlike, _numel, _text
from _matlab_fn import bi, bs, overload

_NAME = "matlab.io.datastore.DsFileSet"


def _open(what):
    return _err("DsFileSet: %s is not supported in Sagebrush." % what)


class DsFileSet(_m.ValueObj):
    """files: (absolute path, bytes) of each; split: None for 'file', else the bytes of a part.  A variable's copy is
    the same object, as a handle's is"""
    __slots__ = ("files", "split")
    mclass = _NAME
    shape = (1, 1)
    methods = ("hasfile", "maxpartitions", "nextfile", "partition", "reset", "resolve", "subset")

    def __init__(self, files, split):
        self.files, self.split = files, split

    def copy(self):
        return self

    def getprop(self, name):
        if name == "NumFiles":
            return float(len(self.files))
        if name == "FileSplitSize":
            return Char("file") if self.split is None else float(self.split)
        raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, _NAME), "MATLAB:noSuchMethodOrField")

    def setprop(self, name, v):
        self.getprop(name)
        raise _err("DsFileSet: the property %s is read-only." % name, "MATLAB:class:SetProhibited")

    def blocks(self):
        return ["  DsFileSet with properties:"], ["         NumFiles: %d\n    FileSplitSize: %s" % (
            len(self.files), "'file'" if self.split is None else "%d" % self.split)], True

    def brief(self, in_cell):
        return "1×1 DsFileSet" if in_cell else "[1×1 DsFileSet]"

    def paren(self, args):
        if all(_number(a) == 1 for a in args):
            return self
        raise _open("an index other than 1")

    def braces(self, args):
        raise _err("Brace indexing is not supported for variables of this type.")

    def set_paren(self, args, v):
        raise _open("an array of DsFileSet objects")

    def set_braces(self, args, v):
        return self.braces(args)

    def delete(self, args):
        return self.set_paren(args, None)

    def empty(self):
        return self.set_paren((), None)

    def join(self, vals, dim):
        return self.set_paren((), None)

    def operator(self, name, a, b):
        raise _open("the operation %s" % name)

    def equal(self, other, nan_equal):
        if self is other:
            return True
        if type(other) is DsFileSet:
            raise _open("comparing two objects with isequal")
        return False


# ------------------------------------------------------------------ finding the files


def _texts(v, what):
    """v's texts: a character vector, a string array or a cell array of character vectors"""
    if type(v) is StrArr or type(v) is Str:
        out = [v.s] if type(v) is Str else list(v.a)
        if None in out:
            raise _err("DsFileSet: %s must not be missing." % what)
        return out
    if type(v) is Char and (_numel(v) == 0 or _m._dims(v)[0] == 1):
        return [_text(v) if _numel(v) else ""]
    if type(v) is Cell and all(type(e) is Char and (_numel(e) == 0 or _m._dims(e)[0] == 1) for e in v.a):
        return [_text(e) if _numel(e) else "" for e in v.a]
    raise _err("DsFileSet: %s must be a character vector, a cell array of character vectors, or a string." % what)


def _listed(d):
    """the names in folder d"""
    try:
        return sorted(_os.listdir(d))
    except OSError:
        raise _err("DsFileSet: the folder '%s' can't be read." % d)


def _there(p):
    """whether p is a file or a folder.  (Not os.path.exists: a notebook cell that makes a folder and asks that of it is
    run again)"""
    return _os.path.isfile(p) or _os.path.isdir(p)


def _fits(name, pattern):
    """whether name is pattern, whose * stands for any characters (every other character, ? and [ too, for itself)"""
    parts = pattern.split("*")
    if len(parts) == 1:
        return name == pattern
    first, last = parts[0], parts[-1]
    if len(name) < len(first) + len(last) or not name.startswith(first) or not name.endswith(last):
        return False
    at, end = len(first), len(name) - len(last)
    for p in parts[1:-1]:
        k = name.find(p, at, end)
        if k < 0:
            return False
        at = k + len(p)
    return True


def _matches(path):
    """the existing paths an absolute path with * in it names"""
    found = ["/"]
    for part in path.split("/"):
        if not part:
            continue
        if "*" not in part:
            found = [p for p in (_os.path.join(d, part) for d in found) if _there(p)]
            continue
        new = []
        for d in found:
            for n in _listed(d) if _os.path.isdir(d) else ():
                if _fits(n, part):
                    if n.startswith(".") and not part.startswith("."):
                        raise _open("a wildcard that a hidden file or folder ('%s') also fits" % n)
                    new.append(_os.path.join(d, n))
        found = new
    return found


def _in_folder(d, deep, wanted):
    """the files of folder d, and with deep those of the folders in it, that wanted(path) takes"""
    out, todo = [], [d]
    while todo:
        d = todo.pop()
        for n in _listed(d):
            p = _os.path.join(d, n)
            if _os.path.isdir(p):
                if deep:
                    if n.startswith(".") or _os.path.islink(p):
                        raise _open("'IncludeSubfolders' with a hidden or linked folder ('%s')" % p)
                    todo.append(p)
            elif wanted(p):
                if n.startswith("."):
                    raise _open("a folder with a hidden file ('%s')" % p)
                out.append(p)
    return out


def _ext(path):
    name = _os.path.basename(path)
    k = name.rfind(".")
    return "" if k < 0 else name[k:]


def _find(locations, exts, deep):
    def wanted(p):
        if exts is None:
            return True
        e = _ext(p)
        if e not in exts and e.lower() in [x.lower() for x in exts]:
            raise _open("a file ('%s') whose extension differs from 'FileExtensions' only in case" % p)
        return e in exts

    out = []
    for t in locations:
        if not t:
            raise _err("DsFileSet: the location must not be empty text.")
        if "://" in t:
            raise _open("a location that isn't on this computer ('%s')" % t)
        path = _os.path.abspath(_os.path.expanduser(t))
        found = _matches(path) if "*" in path else [path] if _there(path) else []
        if not found:
            raise _err("DsFileSet: Unable to find file or directory '%s'." % t)
        folders = [p for p in found if _os.path.isdir(p)]
        if folders and len(folders) < len(found):
            raise _open("a wildcard that both files and folders fit ('%s')" % t)
        for p in found:
            if folders:
                out += _in_folder(p, deep, wanted)
            elif wanted(p):
                out.append(p)
            else:
                raise _open("a file in the location ('%s') without one of the 'FileExtensions'" % p)
    if not out:
        raise _open("a set without files (none was found in the location)")
    if len({_os.path.realpath(p) for p in out}) < len(out):
        raise _open("a location that names a file more than once")
    try:
        return [(p, _os.stat(p).st_size) for p in out]
    except OSError as e:
        raise _err("DsFileSet: the file '%s' can't be read." % e.filename)


# ------------------------------------------------------------------ the constructor and the methods


def _number(v):
    """a real numeric or logical scalar as a float or an int, or None"""
    if _istext(v) or not _isnumlike(v) or _numel(v) != 1:
        return None
    x = _m._arr(v).reshape(-1).tolist()[0]
    return None if isinstance(x, complex) else x


def _whole(v):
    """a real numeric scalar that is a positive whole number, as an int, or None"""
    x = _number(v)
    if x is None or isinstance(x, bool) or not 1 <= x < float("inf") or x != int(x):
        return None
    return int(x)


@bi("matlab.io.datastore.DsFileSet")
def dsfileset_(nargout, location, *options):
    """matlab.io.datastore.DsFileSet(location, Name, Value, ...): the files, or the files in the folders, of location"""
    if type(location) is Struct:
        raise _open("a structure as the location")
    locations = _texts(location, "the location")
    if not locations:
        raise _err("DsFileSet: the location must not be empty.")
    if len(options) % 2:
        raise _err("DsFileSet: each option needs a name and a value.")
    exts, deep, split = None, False, None
    for name, v in zip(options[::2], options[1::2]):
        if not _istext(name):
            raise _err("DsFileSet: an option's name must be text.")
        low = _text(name).lower()
        if low == "fileextensions":
            exts = _texts(v, "'FileExtensions'")
            for e in exts:
                if e and (e[0] != "." or len(e) < 2 or "." in e[1:] or "*" in e or "/" in e):
                    raise _open("the file extension '%s' (one is a period and what follows a name's last period)" % e)
        elif low == "includesubfolders":
            if _number(v) not in (0, 1):
                raise _err("DsFileSet: 'IncludeSubfolders' must be true or false.")
            deep = bool(_number(v))
        elif low == "filesplitsize":
            split = _whole(v)
            if split is None and not (_istext(v) and _text(v) == "file"):
                raise _err("DsFileSet: 'FileSplitSize' must be 'file' or a positive whole number of bytes.")
        elif low == "alternatefilesystemroots":
            raise _open("'AlternateFileSystemRoots'")
        else:
            raise _err("DsFileSet: there is no option '%s'." % _text(name))
    return DsFileSet(_find(locations, exts, deep), split)


def _count(name, args, n):
    if len(args) != n:
        raise _err("%s input arguments." % ("Not enough" if len(args) < n else "Too many"), "MATLAB:minrhs" if len(args) < n else "MATLAB:TooManyInputs")


def _set(fs, name):
    if type(fs) is not DsFileSet:
        raise _err("Undefined function '%s' for input arguments of type '%s'." % (name, _m.class_(fs)), "MATLAB:UndefinedFunction")
    return fs


@bs("hasfile")
def hasfile_(fs):
    """hasfile(fs): whether the file set fs has files that nextfile hasn't given"""
    # (nextfile gives none yet, so a set stands at its first file always)
    return len(_set(fs, "hasfile").files) > 0


@bs("maxpartitions")
def maxpartitions_(fs):
    """maxpartitions(fs): the number of files, or with a number as FileSplitSize the sum of ceil(FileSize/FileSplitSize)"""
    _set(fs, "maxpartitions")
    if fs.split is None:
        return float(len(fs.files))
    n = sum(-(-size // fs.split) for _, size in fs.files)
    if n == 0:
        raise _open("maxpartitions of empty files only")
    return float(n)


@bs("nextfile")
def nextfile_(fs):
    """nextfile(fs): refused, as its result is a table"""
    _set(fs, "nextfile")
    raise _open("nextfile, whose result is a table,")


@bs("resolve")
def resolve_(fs):
    """resolve(fs): refused, as its result is a table"""
    _set(fs, "resolve")
    raise _open("resolve, whose result is a table,")


@overload(DsFileSet, "reset")
def reset_(nargout, fs):
    """reset(fs): the file set fs stands before its first file again"""
    _set(fs, "reset")
    if nargout:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    return _m.NOVAL


@overload(DsFileSet, "partition")
def partition_(nargout, *args):
    """partition(fs, n, index): the part with that index of the n equal parts of fs, files that follow each other"""
    _count("partition", args, 3)
    fs, n, index = args
    _set(fs, "partition")
    n, k = _whole(n), _whole(index)
    if n is None or k is None:
        raise _err("partition: the number of parts and the index must be positive whole numbers.")
    if k > n:
        raise _err("partition: the index must be at most the number of parts.")
    if fs.split is not None:
        raise _open("partition with a number as 'FileSplitSize'")
    size, rest = divmod(len(fs.files), n)
    if rest:
        raise _open("partition into parts that aren't equal (%d files, %d parts)" % (len(fs.files), n))
    return DsFileSet(fs.files[(k - 1) * size:k * size], None)


@overload(DsFileSet, "subset")
def subset_(nargout, *args):
    """subset(fs, indices): the files of fs with these indices, or where a logical vector is true"""
    _count("subset", args, 2)
    fs, indices = args
    _set(fs, "subset")
    if fs.split is not None:
        # (its maxpartitions would show which files they are, and the order of a folder's files isn't documented)
        raise _open("subset with a number as 'FileSplitSize'")
    d = _m._dims(indices)
    if _istext(indices) or not _isnumlike(indices) or len(d) != 2 or 1 not in d and 0 not in d:
        raise _err("subset: the indices must be a numeric or logical vector.")
    a = _m._arr(indices).reshape(-1).tolist()
    count = len(fs.files)
    if _m.class_(indices) == "logical":
        if len(a) != count:
            raise _err("subset: a logical vector needs one element for each of the %d files." % count)
        a = [i + 1 for i, x in enumerate(a) if x]
    elif any(isinstance(x, complex) or not 1 <= x <= count or x != int(x) for x in a):
        raise _err("subset: the indices must be whole numbers from 1 to the number of files, %d." % count)
    if len(set(a)) < len(a):
        raise _err("subset: the indices must be unique.")
    if not a:
        raise _open("a subset without files")
    return DsFileSet([fs.files[int(i) - 1] for i in a], None)
