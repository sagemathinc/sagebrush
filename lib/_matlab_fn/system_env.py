"""Environment variables and what a program asks about its MATLAB: getenv, setenv, isenv, unsetenv, loadenv, license,
matlabRelease and small constants.  Rules: each function's public documentation page.  Where a page leaves a case open,
the function refuses it (catalog/matlab/environment.json, "differs").

The variables are os.environ, this program's own copy: nothing outside the program changes.
"""

import os
import re

import _matlab as _m
from _matlab import Cell, Char, NOVAL, Str, StrArr, Struct, ValueObj, _box, _err, _isnumlike, _istext, _strarr, np
from _matlab_fn import bi, bs

_MAX_NAME = 32766     # (setenv's page: 2^15 - 2)


def _char_row(v):
    return len(v.a.shape) == 2 and v.a.shape[1] <= 1


def _texts(f, v, what):
    """(the strings of a text argument in column-major order, its size), None for a missing string"""
    t = type(v)
    if t is Char and (_char_row(v) or v.a.size == 0):
        return [v.text()], (1, 1)
    if t is Str:
        return [v.s], (1, 1)
    if t is StrArr:
        return list(v.a), v.shape
    if t is Cell and all(type(x) is Char and (_char_row(x) or x.a.size == 0) for x in v.a):
        return [x.text() for x in v.a], v.shape
    raise _err("%s: %s must be a string array, a character vector or a cell array of character vectors." % (f, what))


def _names(f, v):
    names, shape = _texts(f, v, "the variable names")
    if None in names:
        raise _err("%s: a variable name is a missing string." % f)
    return names, shape


def _dictionary(f, pairs):
    """a dictionary of strings: made by dictionary itself, once Sagebrush has one"""
    d = _m._B.get("dictionary")
    if d is None:
        raise _err("%s: returning a dictionary is not supported in Sagebrush, which has no dictionary type yet." % f)
    n = (len(pairs), 1)
    return d.call(1, [_strarr(list(pairs), n), _strarr(list(pairs.values()), n)])


def _check_pair(f, name, value):
    if not name or "=" in name or "\0" in name:
        raise _err("%s: a variable name can't be empty or contain '=' or a null character." % f)
    if len(name) > _MAX_NAME:
        raise _err("%s: a variable name can have at most %d characters." % (f, _MAX_NAME))
    if value is not None and "\0" in value:
        raise _err("%s: a value can't contain a null character." % f)


@bs("getenv")
def getenv_(*names):
    """the values of environment variables; a character vector for one name"""
    if not names:
        return _dictionary("getenv", dict(os.environ))
    if len(names) > 1:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    v = names[0]
    ns, shape = _names("getenv", v)
    vals = [os.environ.get(n) for n in ns]
    if type(v) is Cell:
        return Cell([Char(x or "") for x in vals], shape)
    if type(v) is not StrArr:
        return Char(vals[0] or "")
    if None in vals:
        raise _err("getenv: the variable '%s' does not exist, and its value in a string array is not supported in "
                   "Sagebrush. Test the names with isenv first, or use a cell array of character vectors."
                   % ns[vals.index(None)])
    return _strarr(vals, shape)


@bs("setenv")
def setenv_(varname, *value):
    """sets environment variables of this program; a missing value removes one"""
    if len(value) > 1:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    names, shape = _names("setenv", varname)
    if not value:
        vals = [""] * len(names)
    else:
        v = value[0]
        if type(v) is _m.Missing:
            vals, vshape = [None] * len(v.a), v.shape
        elif _isnumlike(v) and not _istext(v):
            raise _err("setenv: a numeric value is not supported in Sagebrush. Convert it to text first, for example "
                       "with string.")
        else:
            vals, vshape = _texts("setenv", v, "the values")
        if tuple(vshape) != tuple(shape):
            raise _err("setenv: the names and the values must have the same size.")
    # (all are checked before the first is set)
    for n, x in zip(names, vals):
        _check_pair("setenv", n, x)
    for n, x in zip(names, vals):
        if x is None:
            os.environ.pop(n, None)
        else:
            os.environ[n] = x


@bs("isenv")
def isenv_(varname):
    """whether each name is an environment variable, one with an empty value included"""
    names, shape = _names("isenv", varname)
    return _box(np.array([n in os.environ for n in names], dtype=bool).reshape(_m._stored(shape)))


@bs("unsetenv")
def unsetenv_(varname):
    """removes environment variables of this program; a name that doesn't exist changes nothing"""
    for n in _names("unsetenv", varname)[0]:
        os.environ.pop(n, None)


# ---- loadenv

_KEY = re.compile(r"[A-Za-z0-9_.\-]+")
_VAR = re.compile(r"\$\{([A-Za-z0-9_.\-]+)(?::-([^{}]*))?\}")


def _bad_line(n, why):
    # (the number only: the line may hold a password)
    return _err("loadenv: line %d %s." % (n, why))


def _env_line(n, line, expand):
    """a line's (key, value, whether ${VAR} is to be expanded), or None for an empty line or a comment"""
    s = line.strip(" \t\v\f")
    if not s or s[0] == "#":
        return None
    key, eq, rest = s.partition("=")
    key, rest = key.rstrip(" \t\v\f"), rest.lstrip(" \t\v\f")
    if not eq or not _KEY.fullmatch(key):
        raise _bad_line(n, "is not key=value with a key of letters, digits, '_', '.' and '-'")
    if rest[:1] in ("'", '"'):
        q = rest[0]
        end = rest.find(q, 1)
        if end < 0:
            raise _bad_line(n, "has a quote that isn't closed on the line")
        value, after = rest[1:end], rest[end + 1:].strip(" \t\v\f")
        if q == '"' and value.endswith("\\"):
            raise _bad_line(n, "has a backslash before a double quote, which is not supported in Sagebrush")
        if after and after[0] != "#":
            raise _bad_line(n, "has text after the closing quote, which is not supported in Sagebrush")
        if q == '"':
            if "\\\\n" in value:
                raise _bad_line(n, "has two backslashes before an n, which is not supported in Sagebrush")
        elif expand and "${" in value:
            raise _bad_line(n, "has ${...} in single quotes, which is not supported in Sagebrush with ExpandVariables on")
        return key, value, q
    value = rest.partition("#")[0].rstrip(" \t\v\f")
    if "'" in value or '"' in value:
        raise _bad_line(n, "has a quote inside a value without quotes, which is not supported in Sagebrush")
    return key, value, ""


def _expand(n, value, done, last):
    """value with its ${VAR} and ${VAR:-default} replaced, from the file's lines before this one, then the environment"""
    if "${" in _VAR.sub("", value):
        raise _bad_line(n, "has a ${...} that isn't ${VAR} or ${VAR:-default}")

    def one(m):
        k = m.group(1)
        if last.get(k, 0) >= n:
            raise _bad_line(n, "uses a variable that the file sets on that line or a later one, which is not supported in Sagebrush")
        if k in done:
            return done[k]
        return os.environ.get(k, m.group(2) or "")
    return _VAR.sub(one, value)


def _parse_env(text, expand):
    entries = []
    for n, line in enumerate(re.split(r"\r\n|\n|\r", text), 1):
        e = _env_line(n, line, expand)
        if e is not None:
            entries.append((n, *e))
    last = {key: n for n, key, _, _ in entries}
    done = {}
    for n, key, value, q in entries:
        newline = (lambda s: s.replace("\\n", "\n")) if q == '"' else (lambda s: s)
        if expand and q != "'" and "${" in value:
            # (the file's own \n is a line break, one in a variable's value stays as it is)
            parts, at = [], 0
            _expand(n, value, done, last)
            for m in _VAR.finditer(value):
                parts += [newline(value[at:m.start()]), _expand(n, m.group(), done, last)]
                at = m.end()
            value = "".join(parts) + newline(value[at:])
        else:
            value = newline(value)
        done[key] = value
    return done


def _flag(pairs, name):
    if not _m.nv_has(pairs, name):
        return True
    v = _m.nv_get(pairs, name)
    if type(v) not in (bool, float) and not (_isnumlike(v) and not _istext(v) and _m._numel(v) == 1) or _m._scalar(v) not in (0, 1):
        raise _err("loadenv: %s must be true or false." % name)
    return bool(_m._scalar(v))


def _word(pairs, name, default):
    if not _m.nv_has(pairs, name):
        return default
    v = _m.nv_get(pairs, name)
    if not _istext(v) or type(v) is Str and v.s is None:
        raise _err("loadenv: %s must be text." % name)
    return _m._text(v)


def _decode(data, enc):
    low = enc.lower()
    if low == "auto":
        # (ASCII is the same in every encoding that could be detected)
        if any(b > 127 or b == 0 for b in data):
            raise _err("loadenv: detecting the encoding is not supported in Sagebrush for a file that isn't plain ASCII. Name it with Encoding.")
        low = "utf-8"
    if low in ("system", "utf-8", "utf8"):
        low = "utf-8"
        if data[:3] == b"\xef\xbb\xbf":     # (a byte order mark)
            data = data[3:]
    try:
        return data.decode(low)
    except LookupError:
        raise _err("loadenv: the encoding '%s' is not supported in Sagebrush." % enc)
    except UnicodeDecodeError:
        raise _err("loadenv: the file is not valid %s text. Name its encoding with Encoding." % enc)


@bi("loadenv")
def loadenv_(nargout, filename, *args):
    """sets the environment variables a .env file lists"""
    if not _istext(filename) or type(filename) is Str and filename.s is None:
        raise _err("loadenv: the file name must be a string scalar or a character vector.")
    _, pairs = _m.split_nv(args, 0, ["OverwriteEnvironmentVariable", "ExpandVariables", "Encoding", "FileType"])
    overwrite, expand = _flag(pairs, "OverwriteEnvironmentVariable"), _flag(pairs, "ExpandVariables")
    kind = _word(pairs, "FileType", "auto").lower()
    if kind not in ("auto", "env"):
        raise _err("loadenv: FileType must be \"auto\" or \"env\".")
    name = _m._text(filename)
    if re.match(r"[A-Za-z][A-Za-z0-9+.\-]+://", name):
        raise _err("loadenv: reading a remote file is not supported in Sagebrush.")
    p = _m._data_file(name)
    if p is None:
        raise _err("Unable to find file or directory '%s'." % name)
    if kind == "auto" and not name.lower().endswith(".env"):
        raise _err("loadenv: the type of a file whose name doesn't end in .env is not detected in Sagebrush, which is "
                   "not supported yet. Use FileType=\"env\".")
    with open(p, "rb") as fh:
        data = fh.read()
    env = _parse_env(_decode(data, _word(pairs, "Encoding", "UTF-8")), expand)
    if nargout:
        return _dictionary("loadenv", env)
    for k, v in env.items():
        _check_pair("loadenv", k, v)
    for k, v in env.items():
        if overwrite or k not in os.environ:
            os.environ[k] = v
    return NOVAL


# ---- the release and the licence

def _release():
    return "R" + _m._B["version"].call(1, [Char("-release")]).text()


class Release(ValueObj):
    """what matlabRelease returns: the release that version reports, as released and without an update"""
    __slots__ = ("a", "shape")
    mclass = "matlabRelease"

    def __init__(self):
        self.shape = (1, 1)
        self.a = np.zeros(1)     # (what isequal compares: all are the same release)

    def copy(self):
        return Release()

    def _like(self, items, shape):
        if tuple(shape) != (1, 1):
            raise _err("Arrays of matlabRelease objects are not supported in Sagebrush.")
        return Release()

    def convert(self, v):
        if type(v) is Release:
            return v
        raise _err("Arrays of matlabRelease objects are not supported in Sagebrush.")

    def elem_text(self):
        return "1×1 matlabRelease"

    def blocks(self):
        return ["  matlabRelease with properties:"], [
            "    Release: \"%s\"\n      Stage: \"release\"\n     Update: 0" % _release()], True

    def getprop(self, name):
        if name == "Release":
            return Str(_release())
        if name == "Stage":
            return Str("release")
        if name == "Update":
            return 0.0
        if name == "Date":
            raise _err("matlabRelease: the Date property is not supported in Sagebrush.")
        raise _err("Unrecognized method, property, or field '%s' for class 'matlabRelease'." % name, "MATLAB:noSuchMethodOrField")

    def setprop(self, name, v):
        self.getprop(name)
        raise _err("Unable to set the '%s' property of class 'matlabRelease' because it is read-only." % name,
                   "MATLAB:class:SetProhibited")


@bs("matlabRelease")
def matlabrelease_():
    """the MATLAB release Sagebrush reports: Release, Stage and Update"""
    return Release()


@bs("isMATLABReleaseOlderThan")
def is_older_(release, stage=None, update=None):
    """whether the release Sagebrush reports is older than the given release, stage and update"""
    want = _m._text(release) if _istext(release) else None
    if want is None or not re.fullmatch(r"R[0-9]{4}[ab]", want):
        raise _err("isMATLABReleaseOlderThan: the release must be a full release name such as \"R2020b\".")
    have = _release()
    if stage is None:
        return have < want
    s = _m._text(stage) if _istext(stage) else None
    if s not in ("release", "prerelease"):
        raise _err("isMATLABReleaseOlderThan: the stage must be \"release\" or \"prerelease\".")
    u = 0.0
    if update is not None:
        if _istext(update) or not _isnumlike(update) or _m._numel(update) != 1 or type(update) is complex:
            raise _err("isMATLABReleaseOlderThan: the update must be a numeric scalar.")
        u = float(_m._scalar(update))
        if not 0 <= u < float("inf") or u != int(u):
            raise _err("isMATLABReleaseOlderThan: the update must be a whole number, 0 or more.")
    return (have, 1, 0.0) < (want, int(s == "release"), u)


@bi("license")
def license_(nargout, *args):
    """licenses in use: matlab alone, as Sagebrush has no toolbox licenses"""
    if not args:
        raise _err("license: there is no license number, as Sagebrush needs no MATLAB license; this form is not supported.")
    words = [_m._text(a) if _istext(a) else None for a in args]
    if None in words:
        raise _err("license: the inputs must be character vectors.")
    what, feature = words[0].lower(), words[1].lower() if len(words) > 1 else None
    if what not in ("inuse", "test", "checkout"):
        raise _err("license: the first input must be 'inuse', 'test' or 'checkout'.")
    if len(words) > 2:
        raise _err("license: '%s' with %d inputs is not supported in Sagebrush." % (what, len(words)))
    if what == "inuse":
        if nargout > 1:
            raise _err("Too many output arguments.", "MATLAB:maxlhs")
        if feature is None and nargout == 0:
            _m._write("matlab\n")
            return NOVAL
        name = "matlab" if feature in (None, "matlab") else ""
        return Struct([{"feature": Char(name), "user": Char("")}], (1, 1), ["feature", "user"])
    if feature is None:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    ok = feature == "matlab"
    if what == "test":
        if nargout > 1:
            raise _err("Too many output arguments.", "MATLAB:maxlhs")
        return float(ok)
    msg = "" if ok else "Sagebrush has no license for %s: it has no toolbox licenses." % words[1]
    return [float(ok), Char(msg)][:max(nargout, 1)] if nargout > 1 else float(ok)


# ---- constants of the platform and the process

_MEX = (("win64", "mexw64"), ("glnxa64", "mexa64"), ("maca64", "mexmaca64"))


@bs("mexext")
def mexext_(option=None):
    """the extension of a compiled MEX file, on Linux as computer says, or for every platform"""
    if option is None:
        return Char(dict(_MEX)[_m._B["computer"].call(1, [Char("arch")]).text()])
    if not _istext(option) or _m._text(option) != "all":
        raise _err("mexext: the only input is 'all'.")
    return Struct([{"arch": Char(a), "ext": Char(e)} for a, e in _MEX], (1, len(_MEX)), ["arch", "ext"])


@bs("namelengthmax")
def namelengthmax_():
    """the longest name of a variable, field or function: 2048 characters"""
    return 2048.0


@bs("filemarker")
def filemarker_():
    """the character between a file's name and that of a function in it"""
    return Char(">")


@bs("matlabProcessID")
def processid_():
    """the number of the process the program runs in"""
    return _box(np.array([[os.getpid()]], dtype=np.uint64))


@bs("prefdir")
def prefdir_(create=None):
    """the name of MATLAB's settings folder on Linux; it is never created"""
    home = os.path.expanduser("~")
    p = home.rstrip("/") + "/.matlab/" + _release()
    if create is not None:
        if _istext(create) or not _isnumlike(create) or _m._numel(create) != 1 or _m._scalar(create) != 1:
            raise _err("prefdir: the only input is 1.")
        if not os.path.isdir(p):
            raise _err("prefdir: creating the settings folder is not supported in Sagebrush, which keeps no settings there.")
    return Char(p)


_threads = [1.0]


@bs("maxNumCompThreads")
def threads_(n=None):
    """the maximum number of computational threads, or the one before a new setting"""
    old = _threads[0]
    if n is not None:
        if _istext(n):
            if _m._text(n) != "automatic":
                raise _err("maxNumCompThreads: the input must be a positive integer or 'automatic'.")
            _threads[0] = 1.0
        else:
            x = _m._scalar(n) if _isnumlike(n) and _m._numel(n) == 1 else 0
            if type(x) is complex or not 1 <= x < float("inf") or x != int(x):
                raise _err("maxNumCompThreads: the input must be a positive integer or 'automatic'.")
            _threads[0] = float(x)
    return old


@bi("memory")
def memory_(nargout):
    """an error, as in MATLAB on Linux: memory is for Windows only"""
    raise _err("memory is available on Windows only; Sagebrush behaves as MATLAB on Linux.")
