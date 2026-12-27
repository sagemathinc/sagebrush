"""edit and open (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

Both show a file in a window of MATLAB's desktop, and Sagebrush has no such window. That window is all that edit
does, and no value depends on it: the program goes on, and a note on stderr says that nothing was opened. What a
program could notice is done (open's structure from a MAT-file) or refused with an error."""

import os as _os

import _matlab as _m
from _matlab import _err, np
from _matlab_fn import bi

# (functions of the caller's workspace, which the table of built-ins doesn't have)
_WORKSPACE = ("clear", "clearvars", "exist", "who", "whos", "load", "save", "which", "run")
# (binary files, which edit's page excludes)
_BINARY = (".mat", ".p", ".mexa64", ".mexw64", ".mexmaci64", ".mexmaca64")


def _name(v, what):
    """a file name: a character row or a string scalar with some text in it"""
    if type(v) is _m.StrArr and len(v.a) == 1 or type(v) is _m.Str or type(v) is _m.Char and _m._dims(v)[0] <= 1:
        s = _m._text(v)
        if s:
            return s
    raise _err("%s: a file name must be a nonempty character vector or string scalar." % what)


def _code_file(name):
    """the file of a function or script, named with or without .m, or None"""
    import _matlab_files as files
    return files.find(name[:-2] if name.endswith(".m") else name)


def _builtin(name):
    n = name[:-2] if name.endswith(".m") else name
    return n in _m._B or n in _WORKSPACE


def _note(what, why):
    _m.warning_("%s: %s Nothing was opened." % (what, why), note=True)


@bi("edit")
def edit_(nargout, *args):
    """edit file1 ... fileN: Sagebrush has no Editor window, and says so; no file is opened, made or changed"""
    if nargout > 0:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    names = [_name(v, "edit") for v in args]
    for n in names:
        if n.lower().endswith(_BINARY):
            raise _err("edit: '%s' is a binary file, which cannot be edited as text." % n)
        d = _os.path.dirname(n)
        if d and not _os.path.isdir(d) and _m._data_file(n) is None:
            raise _err("edit: the folder of '%s' does not exist." % n)
    _note("edit", "Sagebrush has no Editor window for a program to open.")
    return _m.NOVAL


@bi("open")
def open_(nargout, name):
    """A = open(name): a MAT-file's variables as a structure; for a file that MATLAB shows in a window, a note that
    nothing was opened, and [] as the output"""
    if nargout > 1:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    name = _name(name, "open")
    ext = _os.path.splitext(name)[1].lower()
    path = _m._data_file(name) or _code_file(name)
    if path is None and not _builtin(name):
        if ext:
            raise _err("File '%s' not found." % name)
        raise _err("open: no file or function '%s' was found. If it is a variable: Sagebrush has no Variables editor "
                   "to open it in." % name)
    own = "open" + ext[1:]
    if ext and _code_file(own) is not None:
        raise _err("open: calling your function %s for a %s file is not supported in Sagebrush yet: call %s itself." % (own, ext, own))
    if ext == ".mat":
        if nargout == 0:
            raise _err("open of a MAT-file without an output is not supported in Sagebrush: use S = open(...), or load.")
        import _matlab_mat
        return _m._struct1({n: v for n, v, _ in _matlab_mat.file_vars(name)})
    if ext == ".fig":
        raise _err("open: FIG-files are not supported in Sagebrush.")
    if ext == ".exe":
        raise _err("open: running another program is not supported in Sagebrush.")
    if path is None:
        _note("open", "%s is built into Sagebrush and has no file to show." % name)
    else:
        _note("open", "Sagebrush has no window for a program to show '%s' in." % name)
    return np.zeros((0, 0)) if nargout else _m.NOVAL
