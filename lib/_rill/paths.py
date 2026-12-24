"""Paths, without touching the file system (R-80 family #9, files & connections, its first slice): tempfile(),
tempdir(), basename(), dirname() and path.expand(), as R 4.5.3 gives them.

None of these reads or writes a file. R makes its session's temporary directory when it starts; Rill doesn't, since
a change to the files goes through the page's write gate (design/rill.md §9): the first write into it makes it, under
that gate (make_tempdir, for conns.py). HOME comes from the session's synthetic environment (sysenv.py), and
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


def unmade(sess, path):
    """Whether path goes through the session's temporary directory, however it is written ("//", "/./", "/../"), and the
    directory isn't made yet: the system then finds nothing there, where R's directory is there from the start."""
    d = getattr(sess, "r_tempdir", None)
    if d is None or getattr(sess, "r_tempdir_made", False):
        return False
    return ("/" + d.rpartition("/")[2] + "/") in "/" + path


def make_tempdir(sess, path):
    """Makes the session's temporary directory if path goes through it and it isn't made yet: R makes it when it starts,
    Rill at the first write there, through the Python file layer (so the write gate decides). It is private (0700), and a
    directory already there is not ours: FileExistsError. It is removed when the process exits, as R's is."""
    if not unmade(sess, path):
        return
    d = sess.r_tempdir
    import atexit
    import os
    try:
        os.mkdir("/tmp")  # (the page's scratch /tmp may not be there yet)
    except OSError:
        pass
    # gate: the session's temporary directory made by the first write into it
    os.mkdir(d, 0o700)
    sess.r_tempdir_made = True
    # (the files this session created in it, by device and inode: (name, identity), and the directory's own identity)
    sess.r_tempfiles = {}
    sess.r_tempdir_at = [_directory(d)]
    atexit.register(_remove_tempdir, d, sess.r_tempdir_at, sess.r_tempfiles)


def _directory(d):
    """What tells the directory from another one that took its place, which may have its inode: the time of its last
    change too, which wrote() and removed() keep up with."""
    import os
    info = os.lstat(d)
    return info.st_dev, info.st_ino, info.st_ctime_ns


def inside(sess, path):
    """Whether the directory path is in, whatever the path says, IS the temporary directory this session made (its
    device and inode), and whether nobody else changed that directory since."""
    import os
    at = getattr(sess, "r_tempdir_at", None)
    if at is None:
        return False, False
    try:
        info = os.stat(path[:path.rfind("/") + 1] or ".")
        return (info.st_dev, info.st_ino) == at[0][:2], _directory(sess.r_tempdir) == at[0]
    except OSError:
        return False, False


def _changed(sess, same):
    """After a change of this session's own in the directory: its new identity, if it was still as we left it."""
    if same:
        try:
            sess.r_tempdir_at[0] = _directory(sess.r_tempdir)
        except OSError:
            pass


def wrote(sess, path, before, after, created):
    """Notes a write of this session's: the file's identity before it (None if it wasn't there) and after it
    (conns._identity); created: inside()'s answer if this write made the file, else None. Only a file this session
    made in its temporary directory is noted, and one that somebody else changed since is noted no more."""
    files = getattr(sess, "r_tempfiles", None)
    if files is None:
        return
    name, last = files.pop(after[:2], (None, None))
    if created:
        if created[0]:
            files[after[:2]] = path[path.rfind("/") + 1:], after
            _changed(sess, created[1])
    elif name is not None and last == before:
        files[after[:2]] = name, after


def removed(sess, identity, was):
    """Notes that this session removed a file; was: inside()'s answer before."""
    files = getattr(sess, "r_tempfiles", None)
    if files is not None:
        files.pop(identity[:2], None)
        if was[0]:
            _changed(sess, was[1])


def _remove_tempdir(d, at, files):
    """Removes the files this session made in its temporary directory, each by its name there and only if it is still as
    the session left it, and then the directory, if nobody else changed it. What another program put there or changed is
    left, and so is everything outside the directory."""
    import os
    from .conns import _identity
    try:
        ours = _directory(d) == at[0]
    except OSError:
        return
    for name, identity in files.values():
        path = d + "/" + name
        try:
            if _identity(os.lstat(path)) == identity:
                # gate: the session's own temporary files removed at exit
                os.unlink(path)
        except OSError:
            pass
    if ours:
        try:
            os.rmdir(d)
        except OSError:
            pass


def _width(*groups):
    """The bytes per character CPython stores the widest of these strings with (1, 2 or 4): a result built from them
    takes at most that per character."""
    from .base import _char_bytes
    w = 1
    for g in groups:
        for s in g:
            if s and not s.isascii():
                w = max(w, _char_bytes(s))
    return w


def _reserve(n, chars, width):
    """The reservation for n new strings of `chars` characters in all, at `width` bytes each, taken before any is
    built (design/rill.md §8.5)."""
    return mem.reserve(n, "character", extra_bytes=chars * width)


def _check_type(v, invalid, call):
    """A character argument of tempfile(): R's error when it isn't strings (a logical NA among them); an NA string
    is the text "NA", as R makes it (R 4.5.3: tempfile(NA_character_) is "…/NA…")."""
    if not isinstance(v, RVector) or v.type != "character":
        raise RError(invalid, call)
    return ["NA" if e is None else e for e in v.data]


def _flag(v, call):
    """tempdir()'s check, coerced to one logical as R does (R 4.5.3: NA or logical(0) is "NA in coercion to
    boolean", two values "'length = 2' in coercion to 'logical(1)'")."""
    if not isinstance(v, RVector) or len(v.data) != 1:
        if isinstance(v, RVector) and len(v.data) > 1:
            raise RError("'length = %d' in coercion to 'logical(1)'" % len(v.data), call)
        raise RError("NA in coercion to boolean", call)
    e = v.data[0]
    if e is None or (v.type == "double" and e != e) or \
            (v.type == "character" and e not in ("TRUE", "FALSE", "T", "F", "true", "false", "True", "False")):
        raise RError("NA in coercion to boolean", call)
    if v.type not in ("logical", "integer", "double", "character"):
        raise RError("NA in coercion to boolean", call)


def tempdir(sess, call, args):
    """tempdir(check = FALSE): the session's temporary directory; check is coerced to one logical, as R does."""
    check = _arg(args, "check")
    if check is not MISSING:
        _flag(check, call)
    return RVector("character", [_session_tempdir(sess)])


# (a path has at most 4095 bytes: POSIX.1-2017, limits.h, PATH_MAX, on Linux 4096 with the byte that ends it.  The name
# made here has a "/" and 12 characters besides the directory, the pattern and the extension.  R 4.5.3's error comes at
# 4095 bytes too, its own part's length varying: rill-tests/files/test_8.R)
_NAME_LIMIT = 4095 - 13


def tempfile(sess, call, args):
    """tempfile(pattern = "file", tmpdir = tempdir(), fileext = ""): a new name in tmpdir for each element of the
    longest argument, the others recycled; nothing is created. R checks the three arguments' types first, then that
    none is empty."""
    pattern, tmpdir, fileext = _arg(args, "pattern"), _arg(args, "tmpdir"), _arg(args, "fileext")
    pats = ["file"] if pattern is MISSING else _check_type(pattern, "invalid filename pattern", call)
    dirs = [_session_tempdir(sess)] if tmpdir is MISSING else _check_type(tmpdir, "invalid 'tempdir' value", call)
    exts = [""] if fileext is MISSING else _check_type(fileext, "invalid file extension", call)
    for got, empty in ((pats, "no 'pattern'"), (dirs, "no 'tempdir'"), (exts, "no 'fileext'")):
        if not got:
            raise RError(empty, call)
    n = max(len(pats), len(dirs), len(exts))
    # (each name's length, summed without building it: its own pattern, directory and extension)
    chars = 0
    for i in range(n):
        parts = dirs[i % len(dirs)], pats[i % len(pats)], exts[i % len(exts)]
        k = sum(map(len, parts))
        # (a character is at least a byte: a long name is refused before it is joined)
        if k > _NAME_LIMIT or (k if all(map(str.isascii, parts)) else len("".join(parts).encode("utf-8", "surrogatepass"))) > _NAME_LIMIT:
            raise RError("temporary name too long", call)
        chars += k + 13
    with _reserve(n, chars, _width(pats, dirs, exts)):
        out = [dirs[i % len(dirs)] + "/" + pats[i % len(pats)] + "".join(_rng.choice(_HEX) for _ in range(12)) +
               exts[i % len(exts)] for i in range(n)]
        return RVector("character", out)


def _character_paths(v, call, message="a character vector argument expected"):
    """A path argument: strings (NA kept), or R's error; names and other attributes go."""
    if not isinstance(v, RVector) or v.type != "character":
        raise RError(message, call)
    return v.data


def _expanded(sess, paths):
    """The reservation for paths with `~` expanded (their characters, and HOME's for each that starts with `~`),
    taken before any string is built."""
    home = _home(sess)
    chars = sum(len(p) + (len(home) if p.startswith("~") else 0) for p in paths if p is not None)
    return _reserve(len(paths), chars, _width([p for p in paths if p is not None], [home]))


def basename(sess, call, args):
    """basename(path): the part after the last `/`, trailing slashes removed first, and `~` expanded (R 4.5.3:
    basename("a/b//c//") is "c", basename("/") is "")."""
    paths = _character_paths(_arg(args, "path"), call)
    with _expanded(sess, paths):
        out = []
        for p in paths:
            if p is None:
                out.append(None)
                continue
            p = _expand(sess, p).rstrip("/")
            out.append(p[p.rfind("/") + 1:])
        return RVector("character", out)


def dirname(sess, call, args):
    """dirname(path): `~` expanded, then the part before the last `/`, trailing slashes removed from the path and
    from that part; "." with no `/`, "/" for the root (R 4.5.3: dirname("//a//b") is "//a", dirname("///a") is "/",
    dirname("") is "", and so is dirname("~") with HOME "")."""
    paths = _character_paths(_arg(args, "path"), call)
    with _expanded(sess, paths):
        out = []
        for p in paths:
            if p is None:
                out.append(None)
                continue
            p = _expand(sess, p)
            if p == "":
                out.append("")
                continue
            stripped = p.rstrip("/")
            if not stripped:
                out.append("/")
                continue
            k = stripped.rfind("/")
            out.append("." if k < 0 else (stripped[:k].rstrip("/") or "/"))
        return RVector("character", out)


def path_expand(sess, call, args):
    """path.expand(path): a leading `~` as HOME (the session's), NA kept, names gone."""
    paths = _character_paths(_arg(args, "path"), call, "invalid 'path' argument")
    with _expanded(sess, paths):
        return RVector("character", [_expand(sess, p) for p in paths])


ENTRIES = {"tempfile": tempfile, "tempdir": tempdir, "basename": basename, "dirname": dirname,
           "path.expand": path_expand}
