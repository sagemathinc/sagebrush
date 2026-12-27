"""dir, ls, what, userpath, resolveFilePath, isSymbolicLink and openedFiles: what is where.

The rules are those of the functions' documentation pages; the order of characters for dir's natural order is the
default one of the Unicode collation (CLDR root: spaces, punctuation, symbols, digits, letters)."""

import os as _os
import time as _time

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, Str, Struct, _err, _istext, _text
from _matlab_fn import bi, bs
from _matlab_fn._files import check_pattern, columns, expand, full, matcher, name_of, names_of, option, real

_MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()


# ---- dir


def _below(d):
    """the folder d and all below it, a folder before those in it; links are not followed"""
    out, stack = [], [d]
    while stack:
        d = stack.pop()
        out.append(d)
        try:
            names = sorted(_os.listdir(d or "."), reverse=True)
        except OSError:
            continue
        for n in names:
            p = _os.path.join(d, n)
            if _os.path.isdir(p) and not _os.path.islink(p):
                stack.append(p)
    return out


def _contents(d, strict=False):
    try:
        return [".", ".."] + _os.listdir(d or ".")
    except OSError as e:
        if strict:
            raise _err("dir: unable to read the folder '%s': %s." % (d, e.strerror))
        return []


def _groups(t):
    """[(folder, its names that fit)] for dir's name"""
    check_pattern(t, "dir", True)
    if "*" not in t:
        if _os.path.isdir(t):
            return [(t, _contents(t, True))]
        d, base = _os.path.split(t)
        return [(d, [base])] if base and _os.path.lexists(t) else []
    if t.endswith("/"):
        raise _err("dir: a pattern can't end in a file separator (%s)." % t)
    comps = [c for c in t.split("/") if c]
    at = ["/" if t.startswith("/") else ""]
    for c in comps[:-1]:
        out = {}
        for d in at:
            if c == "**":
                new = _below(d)
            elif "*" in c:
                f = matcher(c)
                new = [_os.path.join(d, n) for n in sorted(_contents(d)) if n not in (".", "..") and f(n)]
            else:
                new = [_os.path.join(d, c)]
            for p in new:
                if _os.path.isdir(p or "."):
                    out[p] = True
        at = list(out)
    last = comps[-1]
    if last == "**":
        at = list(dict.fromkeys(p for d in at for p in _below(d)))
        return [(d, _contents(d)) for d in at]
    if "*" not in last:
        return [(d, [last]) for d in at if _os.path.lexists(_os.path.join(d, last))]
    f = matcher(last)
    out = [(d, [n for n in _contents(d) if f(n)]) for d in at]
    return [(d, ns) for d, ns in out if ns]


# (CLDR root's order of the ASCII characters before the digits)
_BEFORE = {c: k for k, c in enumerate("\t\n\v\f\r _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$")}


def _natural(name):
    """the key of the natural order: digits by the number they make, letters whatever their case and accents; the name
    itself decides between two that are otherwise the same"""
    s = name
    if not s.isascii():
        import unicodedata
        s = "".join(c for c in unicodedata.normalize("NFD", s) if not "\u0300" <= c <= "\u036f")
    key, k = [], 0
    while k < len(s):
        c = s[k]
        if "0" <= c <= "9":
            j = k
            while j < len(s) and "0" <= s[j] <= "9":
                j += 1
            digits = s[k:j].lstrip("0")
            # (by length, then digit by digit: a number of any length)
            key.append((1, len(digits), digits))
            k = j
            continue
        if c in _BEFORE:
            key.append((0, _BEFORE[c], ""))
        elif c.isascii() and c.isalpha():
            key.append((2, 0, c.lower()))
        else:
            raise _err("dir: the natural order of names with the character '%s' is not supported in Sagebrush: use the "
                       "default order." % c)
        k += 1
    return key, name


def _entry(folder, where, name):
    p = _os.path.join(folder, name)
    e = {"name": Char(name), "folder": Char(where)}
    try:
        st = _os.stat(p)
        t = _time.localtime(int(st.st_mtime // 1))
    except OSError:
        # (a link to nothing: the page's values)
        e.update(date=Char(""), bytes=_m._empty_double(), isdir=False, datenum=_m._empty_double())
        return e
    import datetime
    isdir = _os.path.isdir(p)
    day = datetime.date(t[0], t[1], t[2]).toordinal() + 366
    e.update(date=Char("%02d-%s-%04d %02d:%02d:%02d" % (t[2], _MONTHS[t[1] - 1], t[0], t[3], t[4], t[5])),
             bytes=0.0 if isdir else float(st.st_size), isdir=isdir, datenum=day + (t[3] * 3600 + t[4] * 60 + t[5]) / 86400.0)
    return e


@bi("dir")
def dir_(nargout, *args):
    """dir name: a folder's contents, or the files and folders a name with wildcards (* and **) fits; listing = dir(name)
    is a struct array of them; SortOrder="natural" sorts file2 before file10"""
    args = list(args)
    order = "lexicographic"
    if len(args) >= 2 and _istext(args[-2]) and _text(args[-2]).lower() == "sortorder":
        order = option(args[-1], "dir", "SortOrder", ("lexicographic", "natural"))
        args = args[:-2]
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    t = name_of(args[0], "dir") if args else "."
    if not t:
        raise _err("dir: a file name can't be empty.")
    key = _natural if order == "natural" else None
    groups = [(d, sorted(ns, key=key)) for d, ns in _groups(t)]
    if nargout == 0:
        if not groups:
            _m._write("\n'%s' not found.\n\n" % t)
            return _m.NOVAL
        here = _os.getcwd()
        for d, ns in groups:
            if len(groups) > 1:
                a = full(d or ".")
                rel = a[len(here) + 1:] if a.startswith(here.rstrip("/") + "/") else a
                _m._write("\nFiles Found in Current Folder:\n" if a == here else "\nFiles Found in: %s\n" % rel)
            _m._write("\n" + columns(ns))
        _m._write("\n")
        return _m.NOVAL
    items = []
    for d, ns in groups:
        where = full(d or ".")
        items.extend(_entry(d, where, n) for n in ns)
    return Struct(items, (len(items), 1), ["name", "folder", "date", "bytes", "isdir", "datenum"])


# ---- ls


@bi("ls")
def ls_(nargout, *args):
    """ls name: the names in a folder, or those a name with * fits; list = ls(name) gives them as one character vector"""
    names = [name_of(a, "ls") for a in args]
    for n in names:
        if n.startswith("-"):
            raise _err("ls: the system command's flags (%s) are not supported in Sagebrush: dir gives sizes and dates." % n)
    found = []
    for n in names or ["."]:
        got = expand(n, "ls") if n else []
        if not got:
            raise _err("ls: no file or folder fits '%s'." % n)
        found += got
    folders = [p for p in found if _os.path.isdir(p)]
    parts = [columns([p for p in found if not _os.path.isdir(p)])] if len(folders) < len(found) else []
    for d in folders:
        try:
            inside = sorted(n for n in _os.listdir(d) if not n.startswith("."))
        except OSError as e:
            raise _err("ls: unable to read the folder '%s': %s." % (d, e.strerror))
        parts.append(("%s:\n" % d if len(found) > 1 else "") + columns(inside))
    text = "\n".join(parts)
    if nargout >= 1:
        return Char(text)
    _m._write("\n" + text + "\n")
    return _m.NOVAL


# ---- what

# (each field, the extension of its files, and the heading of the display; a MEX file's extension is Linux's)
_KINDS = [("m", ".m", "MATLAB Code files"), ("mlapp", ".mlapp", "MATLAB App files"), ("mlx", ".mlx", "Live Scripts"),
          ("mat", ".mat", "MAT-files"), ("mex", ".mexa64", "MEX files"), ("mdl", ".mdl", "MDL files"), ("slx", ".slx", "SLX files"),
          ("sfx", ".sfx", "SFX files"), ("p", ".p", "P-files"), ("classes", "@", "Classes"), ("packages", "+", "Namespaces")]


def _what_folders(t):
    """the folders a name or partial path means: from the current folder, then on the search path; the @ or + of a class
    or namespace folder may be left out"""
    out = {}
    head, base = _os.path.split(t.rstrip("/") or "/")
    forms = [t] + ([_os.path.join(head, c + base) for c in "@+"] if base[:1] not in ("", "@", "+", ".") else [])
    for f in forms:
        if _os.path.isdir(f):
            out[full(f)] = True
    if not _os.path.isabs(t) and base not in (".", "..") and not t.startswith(("./", "../")):
        for d in _m._search_path:
            for f in forms:
                if d.endswith("/" + f.rstrip("/")) and _os.path.isdir(d):
                    out[d] = True
                p = _os.path.join(d, f)
                if _os.path.isdir(p):
                    out[full(p)] = True
    return list(out)


@bi("what")
def what_(nargout, *args):
    """what folder: the folder's program files, MAT-files, class and namespace folders; s = what(folder) gives their names
    in a struct array, an element for each folder of that name"""
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    t = name_of(args[0], "what", "folder name") if args else "."
    if not t or "*" in t:
        raise _err("what: the folder name can't be empty or contain a wildcard.")
    items = []
    for d in _what_folders(t):
        try:
            names = sorted(_os.listdir(d))
        except OSError as e:
            raise _err("what: unable to read the folder '%s': %s." % (d, e.strerror))
        folders = {n for n in names if _os.path.isdir(_os.path.join(d, n))}
        e = {"path": d}
        for f, ext, _ in _KINDS:
            e[f] = [n[1:] for n in names if n in folders and n[0] == ext and len(n) > 1] if ext in "@+" else \
                [n for n in names if n not in folders and n.endswith(ext) and n != ext]
        items.append(e)
    if nargout >= 1:
        return Struct([{f: Char(v) if f == "path" else Cell([Char(n) for n in v], (len(v), 1)) for f, v in e.items()} for e in items],
                      (len(items), 1), ["path"] + [k[0] for k in _KINDS])
    if not items:
        _m._write("\n'%s' not found.\n\n" % t)
    for e in items:
        some = False
        for f, ext, title in _KINDS:
            if e[f]:
                some = True
                cut = 0 if ext in "@+" else len(ext)
                _m._write("\n%s in folder %s\n\n%s" % (title, e["path"], columns([n[:len(n) - cut] for n in e[f]])))
        _m._write("\n" if some else "\nNo MATLAB files in folder %s\n\n" % e["path"])
    return _m.NOVAL


# ---- userpath

_userpath = [None]


@bi("userpath")
def userpath_(nargout, *args):
    """userpath: the person's own folder on the search path; userpath(folder) sets it for this session, userpath("reset")
    to the system's default, userpath("clear") to none"""
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    # (a new session's search path is empty, and has none)
    old = _userpath[0] if _userpath[0] in _m._search_path else None
    if not args:
        return Char(old or "")
    if nargout >= 1:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    t = name_of(args[0], "userpath", "folder")
    if t == "clear":
        new = None
    elif t == "reset":
        new = _os.path.join(_os.path.expanduser("~"), "Documents", "MATLAB")
        # (the folder is not made on Linux; one that isn't there can't be on the search path)
        if not _os.path.isdir(new):
            new = None
    else:
        if not t or not _os.path.isdir(t):
            raise _err("userpath: there is no folder '%s'." % t)
        new = full(t)
    if old is not None:
        _m._search_path.remove(old)
    if new is not None:
        _m._search_path[:] = [new] + [d for d in _m._search_path if d != new]
    _userpath[0] = new
    _m._path_cache.clear()
    return _m.NOVAL


# ---- resolveFilePath, isSymbolicLink, openedFiles


def _flag(v, name):
    if type(v) in (bool, float) and v in (0, 1):
        return bool(v)
    a = _m._arr(v) if _m._isnumlike(v) and not _istext(v) else np.zeros(0)
    if a.size != 1 or a.reshape(-1)[0] not in (0, 1):
        raise _err("%s must be true or false." % name)
    return bool(a.reshape(-1)[0])


@bs("resolveFilePath")
def resolveFilePath_(name, *opts):
    """resolveFilePath(name): the absolute path of a file or folder found from the current folder, then on the search
    path; <missing> for one that isn't there. EntryType is "auto", "file" or "folder"; ResolveSymbolicLinks=true follows
    links"""
    kind, follow = "auto", False
    if len(opts) % 2:
        raise _err("resolveFilePath: the options come as names with values.")
    for k in range(0, len(opts), 2):
        o = _text(opts[k]).lower() if _istext(opts[k]) else ""
        if o == "entrytype":
            kind = option(opts[k + 1], "resolveFilePath", "EntryType", ("auto", "file", "folder"))
        elif o == "resolvesymboliclinks":
            follow = _flag(opts[k + 1], "ResolveSymbolicLinks")
        else:
            raise _err("resolveFilePath: the options are EntryType and ResolveSymbolicLinks.")
    names, shape = names_of(name, "resolveFilePath")

    def isfile(p):
        # (a link to nothing is found as itself, when links aren't followed)
        return _os.path.exists(p) and not _os.path.isdir(p) or kind == "auto" and not follow and _os.path.islink(p) and not _os.path.exists(p)

    def find(t):
        if not t:
            return None
        at = [t]
        if not _os.path.isabs(t) and t.split("/")[0] not in (".", ".."):
            at += [_os.path.join(d, t) for d in _m._search_path]
        for test in {"auto": (isfile, _os.path.isdir), "file": (isfile,), "folder": (_os.path.isdir,)}[kind]:
            for p in at:
                if test(p):
                    return real(p) if follow else full(p)
        return None
    return _m._strarr([find(t) for t in names], shape)


@bi("isSymbolicLink")
def isSymbolicLink_(nargout, link):
    """[tf, target] = isSymbolicLink(link): whether a name is a symbolic link, and the path it leads to, missing if there
    is none"""
    names, shape = names_of(link, "isSymbolicLink")
    # (a / at the end would name the link's target)
    names = [n and (n.rstrip("/") or "/") for n in names]
    tf = [n is not None and _os.path.islink(n) for n in names]
    if len(tf) == 1:
        r = tf[0]
    else:
        r = _m._box(np.array(tf, dtype=bool).reshape(_m._stored(shape)))
    if nargout <= 1:
        return r
    if len(tf) != 1:
        raise _err("isSymbolicLink: the targets of several names at once are not supported in Sagebrush: ask for one at a time.")
    return [r, Char(real(names[0])) if tf[0] and _os.path.exists(names[0]) else _m.Missing((1, 1))]


@bs("openedFiles")
def openedFiles_():
    """openedFiles: the identifiers of the files fopen has open, a row vector"""
    ids = sorted(_m._files)
    return _m._box(np.array([float(k) for k in ids]).reshape((len(ids), 1)))
