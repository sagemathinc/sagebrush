"""What a program can ask about its functions, classes and namespaces: functions, localfunctions, mislocked,
innerNamespaces, enumeration, events, superclasses; and matlab.lang.OnOffSwitchState, the one enumeration class here.

The rules are those of each function's MathWorks page (read December 2026, R2026b). What a page leaves open is refused, or
said to be not confirmed where it is done (and in catalog/matlab/introspect.json)."""

import os as _os
import sys as _sys

import _matlab as _m
from _matlab import _err, Anon, Cell, Char, Function, Handle, NOVAL, Obj, ObjArr, StrArr, np
from _matlab_fn import bs, overload

_ONOFF = "matlab.lang.OnOffSwitchState"


# ------------------------------------------------------------------ the code that calls


def _program_frame():
    """the innermost frame of code compiled from MATLAB (a library's own file ends in .py), or None"""
    f = _sys._getframe(1)
    while f is not None and f.f_code.co_filename.endswith(".py"):
        f = f.f_back
    return f


def _script_running():
    """(file, its functions' names) of the innermost script file being run, or None"""
    host = _sys.modules.get("_matlab_files")
    return host.running[-1] if host is not None and host.running else None


def _file_functions(ns):
    """the functions of a file on the path, in the file's order: its main function first"""
    out = []
    for v in list(ns.values()):
        if type(v) is Function and not any(v is x for x in out):
            out.append(v)
    return out


def _handles(fns):
    # (n-by-1: the page's examples show a column. With none, that the empty cell array is 0-by-1 is not confirmed)
    return Cell([Handle(f, f.name) for f in fns], (len(fns), 1))


@bs("localfunctions")
def localfunctions_():
    """localfunctions: handles to the local functions of the file whose code calls it, in a cell array"""
    f = _program_frame()
    if f is None:
        raise _err("localfunctions: the file whose code calls it can't be found in Sagebrush.")
    if f.f_code.co_name == "<lambda>":
        # (an anonymous function has none: its page)
        return _handles([])
    if "_mpath" in f.f_globals:
        if str(f.f_globals.get("__name__")).startswith("_matlab_class_"):
            raise _err("localfunctions in a class file is not supported in Sagebrush yet.")
        return _handles(_file_functions(f.f_globals)[1:])
    # (the program's own code, or a script's, whose functions are the workspace's)
    ws = f.f_globals
    script = _script_running()
    names = [k for k in (script[1] if script else list(ws)) if type(ws.get(k)) is Function]
    # (a function's code has the name the function has in the workspace; a nested one's has a prefix)
    if f.f_code.co_name not in ["<module>"] + names:
        raise _err("localfunctions called here is not supported in Sagebrush yet: call it in the file's own code, or in one of "
                   "its local functions while the file runs.")
    return _handles([ws[k] for k in names])


@bs("mislocked")
def mislocked_(fun=None):
    """mislocked(fun): whether a function or script is locked in memory; mislocked: the one running. Nothing is, as
    Sagebrush has no mlock"""
    if fun is None:
        f = _program_frame()
        if f is None or "_mpath" not in f.f_globals and f.f_code.co_name == "<module>" and not _m._program_file() and not _script_running():
            raise _err("mislocked without an input is for the code of a file: name the function, as in mislocked('f').")
        return False
    n = _m._text(fun, "for the function's name")
    host = _m._path_files()
    if n not in _m._B and type(_m._workspace().get(n)) is not Function and (host is None or host.find(n) is None):
        raise _err("mislocked: there is no function or script named '%s'." % n)
    return False


# ------------------------------------------------------------------ functions


def _info(*pairs):
    return _m._struct1(dict(pairs))


@bs("functions")
def functions_(fh):
    """functions(fh): what is known of a function handle, a structure: its function, type and file, and a local
    function's parentage or an anonymous function's workspace"""
    if type(fh) is Anon:
        return _anonymous(fh)
    if type(fh) is not Handle:
        raise _err("functions: the input must be a function handle.")
    t = fh.target
    if t is None:
        try:
            t = _m._handle_target(fh.name, fh.file)
        except _m.MatlabError:
            raise _err("functions: '%s' is no function here; what MATLAB says of a handle to a name it can't find is not "
                       "documented, so it is not supported in Sagebrush." % fh.name)
    if type(t) is Function:
        return _program_function(fh.name, t)
    if t in _m._CD_CTORS or fh.name in _m._CDM:
        raise _err("functions of a handle to a class's constructor or method is not supported in Sagebrush yet.")
    host = _sys.modules.get("_matlab_files")
    if host is not None and t in host.scripts:
        return _simple(fh.name, host.find(fh.name) or "")
    # (the page's example shows this text for a built-in function, though its table of the fields says '')
    return _simple(fh.name, "MATLAB built-in function")


def _simple(name, file):
    return _info(("function", Char(name)), ("type", Char("simple")), ("file", Char(file)))


def _program_function(name, t):
    g = getattr(getattr(t.f, "__wrapped__", t.f), "__globals__", None) or {}
    path = g.get("_mpath")
    if path is not None:
        fns = _file_functions(g)
        folder = _os.path.basename(_os.path.dirname(path))
        if str(g.get("__name__")).startswith("_matlab_class_") or folder.startswith("@"):
            raise _err("functions of a handle to a class's method is not supported in Sagebrush yet.")
        if folder == "private":
            raise _err("functions of a handle to a function in a private folder is not supported in Sagebrush yet.")
        if fns and fns[0] is t:
            return _simple(name, path)
    else:
        ws = g
        script = _script_running()
        fns = _file_functions(ws)
        if script is not None:
            if not any(ws.get(k) is t for k in script[1]):
                fns = []
            path = script[0]
        else:
            path = _m._program_file()
    if not any(f is t for f in fns):
        raise _err("functions of a handle to a nested function, or to a local function of a script that has ended, is not "
                   "supported in Sagebrush yet.")
    if not path:
        raise _err("functions of a handle to a function that is in no file (a notebook's, the prompt's) is not supported in "
                   "Sagebrush.")
    # (the page shows parentage for a function file: the local function, then the main one, which has the file's name.
    # That a script's local function has the script's name there is not confirmed)
    main = _os.path.basename(path)[:-2]
    return _info(("function", Char(name)), ("type", Char("scopedfunction")), ("file", Char(path)),
                 ("parentage", Cell([Char(name), Char(main)], (1, 2))))


def _anonymous(fh):
    """an anonymous function made by the program's own statements, as by those typed at the command line. One made in a
    function, or in a script file, has another file and within_file_path, whose values no page gives"""
    f = fh.f
    host = _sys.modules.get("_matlab_files")
    if (getattr(f, "__globals__", {}).get("__name__") != "__main__" or f.__qualname__ != "<lambda>"
            or host is not None and host.scripts):
        raise _err("functions of an anonymous function made in a function, or in a program that has run a script file, is not "
                   "supported in Sagebrush yet.")
    # (the variables it keeps are its keyword-only defaults, src/matlab.ts anon; NOVAR: a name that was a function)
    kept = {(k[3:] if k.startswith("_k_") else k): _m.cp(v) for k, v in (f.__kwdefaults__ or {}).items() if v is not _m.NOVAR}
    return _info(("function", Char(fh.text)), ("type", Char("anonymous")), ("file", Char("")),
                 ("workspace", Cell([_m._struct1(kept)], (1, 1))), ("within_file_path", Char("__base_function")))


# ------------------------------------------------------------------ namespaces


@bs("innerNamespaces")
def innernamespaces_(namesp):
    """innerNamespaces(name): the namespaces (+folders on the search path) directly in the namespace, a string array"""
    n = _m._text(namesp, "for the namespace's name")
    host = _m._path_files()
    if n.split(".")[0] == "matlab":
        raise _err("innerNamespaces: listing MATLAB's own namespaces ('%s') is not supported in Sagebrush, which has only some of "
                   "them: name a +folder on the search path." % n)
    if host is None or not host.is_namespace(n):
        raise _err("innerNamespaces: there is no namespace '%s' on the search path." % n)
    rel = _os.path.join(*["+" + p for p in n.split(".")])
    found = set()
    for d in host._dirs():
        at = _os.path.join(d, rel)
        try:
            entries = _os.listdir(at)
        except OSError:
            continue
        found.update(e[1:] for e in entries if e[:1] == "+" and host._isvarname(e[1:]) and _os.path.isdir(_os.path.join(at, e)))
    # (in name order: the page gives none; a namespace without inner ones: 0-by-1 is not confirmed)
    return _m._strarr(["%s.%s" % (n, x) for x in sorted(found)], (len(found), 1))


# ------------------------------------------------------------------ classes


def _class_named(x, fname):
    """(the class x names or is an object of, its superclasses, its events, its enumeration's members), for the classes
    whose definition is known here: a program's own, containers.Map, handle and OnOffSwitchState"""
    if type(x) is Obj or type(x) is ObjArr:
        name, cd = x.cls.name, x.cls
    else:
        name, cd = _m._text(x) if _m._istext(x) else _m.class_(x), None
    if name == "handle":
        return name, [], ["ObjectBeingDestroyed"], None
    if name == "containers.Map":
        return name, ["handle"], ["ObjectBeingDestroyed"], None
    if name == _ONOFF:
        return name, ["logical"], [], OnOff([False, True], (2, 1))
    if cd is None and _m._istext(x):
        host = _m._path_files()
        if host is not None and host.is_class(name):
            import _matlab_classdef
            # (loading it refuses superclasses, events and enumerations in words)
            cd = _matlab_classdef._class_of(x, fname)
    if cd is None:
        raise _err("%s: '%s' is not a class whose definition Sagebrush has; a class file's, handle, containers.Map and %s are "
                   "supported." % (fname, name, _ONOFF))
    return cd.name, [], [], None


def _names(fname, title, nargout, name, names):
    if nargout >= 1:
        # (a column, as properties and methods give; that MATLAB's is one, 0-by-1 with none, is not confirmed)
        return Cell([Char(n) for n in names], (len(names), 1))
    if not names:
        raise _err("%s: the class '%s' has none; the text MATLAB shows then is not supported in Sagebrush: x = %s(...) gives an "
                   "empty cell array." % (fname, name, fname))
    _m._write("\n%s %s:\n\n%s\n\n" % (title, name, "\n".join("    " + n for n in names)))
    return NOVAL


def superclasses_(nargout, x):
    """superclasses(x): the names of the superclasses of a class, named or an object's, shown or in a cell array"""
    name, supers, _, _ = _class_named(x, "superclasses")
    return _names("superclasses", "Superclasses for class", nargout, name, supers)


def events_(nargout, x):
    """events(x): the names of the public events of a class, named or an object's, shown or in a cell array"""
    name, _, evs, _ = _class_named(x, "events")
    return _names("events", "Events for class", nargout, name, evs)


def enumeration_(nargout, x):
    """enumeration(x): the members of an enumeration class, named or an object's: shown, or [m, s] = their column and
    their names"""
    name, _, _, members = _class_named(x, "enumeration")
    if members is None:
        raise _err("enumeration: '%s' is not an enumeration class." % name)
    if nargout > 2:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    names = members.texts()
    if nargout == 0:
        _m._write("\nEnumeration members for class '%s':\n\n%s\n\n" % (name, "\n".join("    " + n for n in names)))
        return NOVAL
    return members if nargout == 1 else [members, Cell([Char(n) for n in names], (len(names), 1))]


class OnOff(_m.ValueObj):
    """matlab.lang.OnOffSwitchState: the members off and on of an enumeration class derived from logical, as its page
    describes them; a: true for on"""
    __slots__ = ("a", "shape")
    mclass = _ONOFF
    fill = False

    def __init__(self, items, shape):
        self.a = np.array(items, dtype=bool).reshape(-1)
        self.shape = _m._canon_dims(shape)

    def _like(self, items, shape):
        return OnOff(items, shape)

    def copy(self):
        return OnOff(self.a.copy(), self.shape)

    def set_paren(self, args, x):
        raise _err("Assigning to elements of an array of %s is not supported in Sagebrush yet." % _ONOFF)

    def texts(self, fmt=None):
        return ["on" if x else "off" for x in self.a.tolist()]

    def missing(self):
        return np.zeros(len(self.a), dtype=bool)

    def elem_text(self):
        return self.texts()[0]

    def truth(self):
        """the members as a logical array"""
        return _m._box(self.a.reshape(_m._stored(self.shape)).copy())

    def blocks(self):
        d, t = self.shape, self.texts()
        if len(t) == 1:
            return ["  OnOffSwitchState enumeration"], ["    " + t[0]], True
        if not t or len(d) > 2 or 7 * d[1] > 80:
            raise _err("Display of a %s array of %s is not supported in Sagebrush yet." % (_m._dimstr(d), _ONOFF))
        cols = [t[d[0] * j:d[0] * (j + 1)] for j in range(d[1])]
        wide = [max(len(x) for x in c) for c in cols]
        rows = ["".join("    " + c[i].ljust(w) for c, w in zip(cols, wide)) for i in range(d[0])]
        return ["  %s OnOffSwitchState enumeration array" % _m._dimstr(d)], ["\n".join(rows)], True

    def getprop(self, name):
        raise _err("Dot indexing into an object of %s is not supported in Sagebrush." % _ONOFF)

    def setprop(self, name, v):
        raise _err("%s has no property '%s' to set." % (_ONOFF, name))

    def _same_as(self, v):
        """v as a logical array to compare with: members, 'on', 'off', and numbers equal to 0 or 1; None: another class"""
        if type(v) is OnOff:
            return v.truth()
        if _m._istext(v) or type(v) is StrArr:
            s, shape = ([_m._text(v)], (1, 1)) if type(v) is not StrArr else (v.a, v.shape)
            if all(x in ("on", "off") for x in s):
                return OnOff([x == "on" for x in s], shape).truth()
        elif _m._isnumlike(v):
            a = _m._farr(v)
            if bool(np.all((a == 0) | (a == 1))):
                return _m._box(a == 1)
        else:
            return None
        raise _err("Comparison of %s with values other than its members, 'on', 'off', 0 and 1 is not supported in Sagebrush: its "
                   "page doesn't say what it gives." % _ONOFF)

    def operator(self, name, a, b):
        if name in ("eq", "ne"):
            x, y = self._same_as(a), self._same_as(b)
            if x is not None and y is not None:
                return _m._B[name].call(1, [x, y])
        raise _err("The operation '%s' on %s is not supported in Sagebrush yet: use logical(x) or double(x)." % (name, _ONOFF))

    def equal(self, other, nan_equal):
        y = self._same_as(other)
        return y is not None and _m._isequal2(self.truth(), y, nan_equal)

    def join(self, vals, dim):
        """its page's own rules: members alone, or members and text, whose class the result has"""
        if all(type(v) is OnOff for v in vals):
            c = _m._cat_containers([Cell(v.a.tolist(), v.shape) for v in vals], dim, Cell)
            return OnOff(c.a, c.shape)
        strings = any(type(v) in (_m.Str, StrArr) for v in vals)
        if not all(type(v) in (OnOff, Char, _m.Str, StrArr) for v in vals) or not strings and any(type(v) is OnOff and len(v.a) != 1 for v in vals):
            raise _err("Concatenation of %s is supported in Sagebrush with its own members, strings, and (a single member) "
                       "character vectors." % _ONOFF)
        return _m._cat([_m._B["string" if strings else "char"].call(1, [v]) if type(v) is OnOff else v for v in vals], dim)


@bs("matlab.lang.OnOffSwitchState.off")
def off_():
    """matlab.lang.OnOffSwitchState.off: the member that is logical false"""
    return OnOff([False], (1, 1))


@bs("matlab.lang.OnOffSwitchState.on")
def on_():
    """matlab.lang.OnOffSwitchState.on: the member that is logical true"""
    return OnOff([True], (1, 1))


@overload(OnOff, "logical")
def _logical(nargout, x, *more):
    if more:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    return x.truth()


@overload(OnOff, "double")
def _double(nargout, x, *more):
    return _m._B["double"].call(1, [_logical(1, x, *more)])


@overload(OnOff, "isa")
def _isa(nargout, x, name):
    return _m._istext(name) and _m._text(name) in (_ONOFF, "logical")
