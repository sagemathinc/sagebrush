"""Paths, without touching the file system (R-80 family #9, files & connections, its first slice): tempfile(),
tempdir(), basename(), dirname() and path.expand(), as R 4.5.3 gives them.

None of these reads or writes a file. R makes its session's temporary directory when it starts; Rill doesn't, since
a change to the files goes through the page's write gate (design/rill.md §9): the directory is the business of the
first write that needs it, under that gate. HOME comes from the session's synthetic environment (sysenv.py), and
nothing is read from the host: so `~user` is kept as it is, where R would look the account up.

A first-use module: it adds nothing to Rill's start."""
import random

from . import mem
from .eval import RError
from .values import MISSING, RVector

# (the names are random, apart from R's RNG: set.seed() doesn't repeat them and drawing one leaves .Random.seed as it
# was, R 4.5.3)
_rng = random.Random()
_HEX = "0123456789abcdef"
_ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"


def _arg(args, formal, default=MISSING):
    for name, v in args:
        if name == formal:
            return v
    return default


def _home(sess):
    from .sysenv import _env
    return _env(sess).get("HOME", "")


def _expand(sess, p):
    """path.expand()'s rule: a leading `~`, alone or before a `/`, is HOME; `~user` and any other `~` are kept."""
    if p is None or not p.startswith("~"):
        return p
    if p == "~" or p.startswith("~/"):
        return _home(sess) + p[1:]
    return p


def _session_tempdir(sess):
    """The session's temporary directory, /tmp/Rtmp and six letters or digits as R 4.5.3 names it; fixed for the
    session, and not created here."""
    d = getattr(sess, "r_tempdir", None)
    if d is None:
        d = "/tmp/Rtmp" + "".join(_rng.choice(_ALNUM) for _ in range(6))
        sess.r_tempdir = d
    return d


def _strings(v, empty, invalid, call):
    """A character argument of tempfile(): R's message when it is empty, and when it isn't strings (NA included)."""
    if not isinstance(v, RVector) or v.type != "character" or any(e is None for e in v.data):
        raise RError(invalid, call)
    if not v.data:
        raise RError(empty, call)
    return v.data


def _result(strings):
    with mem.reserve(len(strings), "character", extra_bytes=sum(len(s) for s in strings if s is not None)):
        return RVector("character", strings)


def tempdir(sess, call, args):
    """tempdir(check = FALSE): the session's temporary directory (check is accepted, R 4.5.3: tempdir(1) is it)."""
    return RVector("character", [_session_tempdir(sess)])


def tempfile(sess, call, args):
    """tempfile(pattern = "file", tmpdir = tempdir(), fileext = ""): a new name in tmpdir for each element of the
    longest argument, the others recycled; nothing is created."""
    pattern, tmpdir, fileext = _arg(args, "pattern"), _arg(args, "tmpdir"), _arg(args, "fileext")
    pats = ["file"] if pattern is MISSING else _strings(pattern, "no 'pattern'", "invalid filename pattern", call)
    dirs = [_session_tempdir(sess)] if tmpdir is MISSING else \
        _strings(tmpdir, "no 'tempdir'", "invalid 'tempdir' value", call)
    exts = [""] if fileext is MISSING else _strings(fileext, "no 'fileext'", "invalid file extension", call)
    n = max(len(pats), len(dirs), len(exts))
    with mem.reserve(n, "character", extra_bytes=n * (max(map(len, dirs)) + max(map(len, pats)) +
                                                     max(map(len, exts)) + 14)):
        out = [dirs[i % len(dirs)] + "/" + pats[i % len(pats)] + "".join(_rng.choice(_HEX) for _ in range(12)) +
               exts[i % len(exts)] for i in range(n)]
        return RVector("character", out)


def _character_paths(v, call):
    """basename()'s and dirname()'s argument: strings (NA kept), or R's error; names and other attributes go."""
    if not isinstance(v, RVector) or v.type != "character":
        raise RError("a character vector argument expected", call)
    return v.data


def basename(sess, call, args):
    """basename(path): the part after the last `/`, trailing slashes removed first, and `~` expanded (R 4.5.3:
    basename("a/b//c//") is "c", basename("/") is "")."""
    out = []
    for p in _character_paths(_arg(args, "path"), call):
        if p is None:
            out.append(None)
            continue
        p = _expand(sess, p).rstrip("/")
        out.append(p[p.rfind("/") + 1:])
    return _result(out)


def dirname(sess, call, args):
    """dirname(path): the part before the last `/`, trailing slashes removed from the path and from that part, `~`
    expanded; "." with no `/`, "/" for the root (R 4.5.3: dirname("//a//b") is "//a", dirname("///a") is "/",
    dirname("") is "")."""
    out = []
    for p in _character_paths(_arg(args, "path"), call):
        if p is None or p == "":
            out.append(p)
            continue
        p = _expand(sess, p)
        stripped = p.rstrip("/")
        if not stripped:
            out.append("/")
            continue
        k = stripped.rfind("/")
        if k < 0:
            out.append(".")
            continue
        out.append(stripped[:k].rstrip("/") or "/")
    return _result(out)


def path_expand(sess, call, args):
    """path.expand(path): a leading `~` as HOME (the session's), NA kept, names gone."""
    v = _arg(args, "path")
    if not isinstance(v, RVector) or v.type != "character":
        raise RError("invalid 'path' argument", call)
    return _result([_expand(sess, p) for p in v.data])


ENTRIES = {"tempfile": tempfile, "tempdir": tempdir, "basename": basename, "dirname": dirname,
           "path.expand": path_expand}
