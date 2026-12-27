"""filePermissions and setPermissions: the permissions of files and folders as objects, after their documentation pages.

An object holds the paths only: its properties are read from the file system when asked for, and setting one changes the
file, so what is shown is what is so."""

import os as _os

import numpy as np

import _matlab as _m
from _matlab import Str, StrArr, Cell, ValueObj, _err, _istext, _text
from _matlab_fn import bi, bs
from _matlab_fn._files import full, names_of, option

# (the properties that can be set, with their permission bits)
_BITS = {"Readable": 0o400, "Writable": 0o200, "UserExecute": 0o100, "GroupRead": 0o040, "GroupWrite": 0o020,
         "GroupExecute": 0o010, "OtherRead": 0o004, "OtherWrite": 0o002, "OtherExecute": 0o001}
_PROPS = ["AbsolutePath", "Type"] + list(_BITS)


def _get(p, name):
    if name == "AbsolutePath":
        return p
    link = _os.path.islink(p)
    if name == "Type":
        return "Symbolic Link" if link else "Folder" if _os.path.isdir(p) else "File" if _os.path.exists(p) else "None"
    try:
        if not link and name in ("Readable", "Writable"):
            _os.stat(p)
            return bool(_os.access(p, _os.R_OK if name == "Readable" else _os.W_OK))
        return bool(_os.lstat(p).st_mode & _BITS[name])
    except OSError as e:
        raise _err("Unable to read the permissions of '%s': %s." % (p, e.strerror))


def _put(p, changes, target=False):
    if _os.path.islink(p) and not target:
        raise _err("'%s' is a symbolic link, whose own permissions the system does not keep: "
                   "setPermissions(..., PermissionsTarget=\"target\") changes those of its target." % p)
    try:
        mode = _os.stat(p).st_mode & 0o7777
        for name, on in changes:
            mode = mode | _BITS[name] if on else mode & ~_BITS[name]
        _os.chmod(p, mode)
    except OSError as e:
        raise _err("Unable to change the permissions of '%s': %s." % (p, e.strerror))


def _writer():
    if _m._latex[0]:
        raise _err("Setting permissions changes files, and code in a LaTeX document can't change files or folders. It "
                   "works in a .m file or a notebook.")


def _logicals(v):
    """a logical value or array, or numbers 0 and 1, as a list"""
    a = _m._arr(v).reshape(-1).tolist() if _m._isnumlike(v) and not _istext(v) else [None]
    if any(x not in (0, 1) for x in a):
        raise _err("A permission is set to true or false.")
    return [bool(x) for x in a]


def _property(name):
    if name not in _PROPS:
        raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, UnixPermissions.mclass), "MATLAB:noSuchMethodOrField")
    if name not in _BITS:
        raise _err("The property '%s' is read-only." % name)
    return name


class UnixPermissions(ValueObj):
    """what filePermissions returns on Linux and macOS"""
    __slots__ = ("a", "shape")
    mclass = "matlab.io.UnixPermissions"

    def __init__(self, a, shape):
        # (the paths)
        self.a = np.empty(len(a), dtype=object)
        for k, p in enumerate(a):
            self.a[k] = str(p)
        self.shape = _m._canon_dims(shape)

    def _like(self, items, shape):
        return UnixPermissions(items, shape)

    def copy(self):
        return UnixPermissions(self.a, self.shape)

    @property
    def fill(self):
        raise _err("Growing an array of permissions with gaps is not supported in Sagebrush.")

    def convert(self, v):
        if type(v) is UnixPermissions:
            return v
        raise _err("Conversion to %s from %s is not possible." % (self.mclass, _m.class_(v)), "MATLAB:invalidConversion")

    def paths(self):
        return self.a.tolist()

    def equal(self, other, nan_equal):
        return type(other) is UnixPermissions and self.shape == other.shape and self.paths() == other.paths()

    def elem_text(self):
        return "1×1 %s" % self.mclass

    def blocks(self):
        ps = self.paths()
        if not ps:
            return [], ["  %s empty %s array" % (_m._dimstr(self.shape), self.mclass)], True
        cols = []
        for name in _PROPS:
            cells = [_get(p, name) for p in ps]
            cells = ['"%s"' % c for c in cells] if name == "AbsolutePath" else \
                [c if name == "Type" else "true" if c else "false" for c in cells]
            inner = max(len(c) for c in cells)
            w = max(inner, len(name))

            def mid(s, n, w=w):
                return (" " * ((w - n) // 2) + s).ljust(w)
            cols.append([mid(name, len(name)), "_" * w] + [mid(c, inner) for c in cells])
        lines = ["    " + "    ".join(c[k] for c in cols) for k in range(len(ps) + 2)]
        return [], ["\n".join(lines[:2]) + "\n\n" + "\n".join(lines[2:])], True

    def getprop(self, name):
        if name not in _PROPS:
            _property(name)
        if len(self.a) != 1:
            raise _err("A property of several permissions at once is not supported in Sagebrush: index one first, as p(1).%s." % name)
        v = _get(self.paths()[0], name)
        return Str(v) if type(v) is str else v

    def setprop(self, name, v):
        _writer()
        _property(name)
        on = _logicals(v)
        if len(self.a) != 1 or len(on) != 1:
            raise _err("A property is set for one file at a time: setPermissions sets it for several.")
        _put(self.paths()[0], [(name, on[0])])
        return self

    def binop(self, name, other, swapped):
        raise _err("Operator '%s' is not supported for operands of type '%s'." % (name, self.mclass))


@bs("filePermissions")
def filePermissions_(name):
    """filePermissions(name): an object with the permissions of a file or folder, or an array of them for several names;
    setting one of its properties changes the file"""
    names, shape = names_of(name, "filePermissions")
    if len(shape) > 2 or min(shape) > 1:
        raise _err("filePermissions: the names must be a vector.")
    paths = []
    for t in names:
        if t is not None and "*" in t and not _os.path.lexists(t):
            raise _err("filePermissions: wildcards are not supported in Sagebrush: list the names, for example with dir.")
        if not t or not _os.path.lexists(t):
            raise _err("filePermissions: there is no file or folder '%s'." % ("<missing>" if t is None else t))
        paths.append(full(t))
    return UnixPermissions(paths, shape)


@bi("setPermissions")
def setPermissions_(nargout, perms, *args):
    """setPermissions(perms, names, values): the named permissions of every file in perms set to true or false"""
    if type(perms) is not UnixPermissions:
        raise _err("setPermissions: the first input must be what filePermissions returns.")
    if len(args) < 2:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if nargout >= 1:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    _writer()
    v = args[0]
    if type(v) not in (Cell, StrArr) and not _istext(v):
        raise _err("setPermissions: the property names must be text.")
    props = [_property(_text(x)) for x in v.a] if type(v) is Cell else [_property(x) for x in v.a] if type(v) is StrArr else [_property(_text(v))]
    vals = _logicals(args[1])
    if len(vals) == 1:
        vals *= len(props)
    if len(vals) != len(props) or len(set(props)) != len(props):
        raise _err("setPermissions: give one value, or one for each of the property names, each named once.")
    target = "all"
    opts = args[2:]
    if len(opts) % 2:
        raise _err("setPermissions: the options come as names with values.")
    for k in range(0, len(opts), 2):
        o = _text(opts[k]).lower() if _istext(opts[k]) else ""
        if o == "permissionstarget":
            target = option(opts[k + 1], "setPermissions", "PermissionsTarget", ("all", "files", "folders", "symboliclinks", "target"))
        elif o == "useparallel":
            if option(opts[k + 1], "setPermissions", "UseParallel", ("off", "auto", "on")) == "on":
                raise _err("setPermissions: UseParallel=\"on\" is not supported in Sagebrush.")
        else:
            raise _err("setPermissions: the options are PermissionsTarget and UseParallel.")
    ps = perms.paths()
    # (all checked before the first is changed)
    for p in ps:
        if _os.path.islink(p):
            if target != "target":
                raise _err("setPermissions: '%s' is a symbolic link: only PermissionsTarget=\"target\" is supported." % p)
        elif target != "all":
            raise _err("setPermissions: PermissionsTarget=\"%s\" is not supported in Sagebrush for '%s'." % (target, p))
        elif _os.path.isdir(p):
            raise _err("setPermissions: how far a change to the folder '%s' reaches into it is not documented: set the "
                       "property (p.Writable = true) for the folder alone, or use fileattrib." % p)
    for p in ps:
        _put(p, list(zip(props, vals)), True)
    return _m.NOVAL
