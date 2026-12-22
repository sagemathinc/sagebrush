"""R-80 family #9: text connections, regular files and console output.

A connection is an integer with class c(kind, "connection"). The session table holds the lines and a position.
Only an explicitly opened file keeps a cursor. No host descriptor survives a call (design §9).
"""
import os
import re
import stat

from . import mem
from .eval import NotSupported, RError
from .values import Lang, MISSING, NULL, RBuiltin, RVector, chr_, sym

# (the console's connections, as R numbers them; a text connection is numbered from 3, in the session)
STDIN, STDOUT, STDERR = 0, 1, 2


class _TextIn:
    """A read-mode text connection: its lines, and how many have been read."""
    __slots__ = ("lines", "pos")

    def __init__(self, lines):
        self.lines = lines
        self.pos = 0


def _arg(args, formal, default=MISSING):
    for name, v in args:
        if name == formal:
            return v
    return default


def _table(sess):
    t = getattr(sess, "r_connections", None)
    if t is None:
        t = sess.r_connections = {STDOUT: "terminal", STDERR: "terminal"}
        sess.r_connection_next = 3
    return t


def _value(number, kind):
    return RVector("integer", [number], {"class": RVector("character", [kind, "connection"])})


def _number(v):
    """The connection a value is (its number), or None if it isn't a connection."""
    if not isinstance(v, RVector) or v.type != "integer" or len(v.data) != 1 or not v.attrs:
        return None
    cls = v.attrs.get("class")
    if not isinstance(cls, RVector) or "connection" not in cls.data:
        return None
    return v.data[0]


def _connection(sess, v, call):
    """A connection argument's number and its state, or R's error (not a connection; closed)."""
    k = _number(v)
    if k is None:
        raise RError("'con' is not a connection", call)
    t = _table(sess)
    if k not in t:
        raise RError("invalid connection", call)
    return k, t[k]


_BREAK = re.compile(r"\r\n|\r|\n")


def _lines(strings):
    """A character vector as the lines it reads as: each element split at its line ends (\\n, \\r\\n or \\r, as
    R reads them), NA the line "NA", and a byte-order mark at the very start dropped (R 4.5.3:
    readLines(textConnection("\\ufeffa\\r\\nb\\rc")) is "a" "b" "c")."""
    out = []
    for s in strings:
        out.extend(["NA"] if s is None else _BREAK.split(s))
    if out and out[0].startswith("\ufeff"):
        out[0] = out[0][1:]
    return out


def _text_lines(v, call):
    """text='s or a connection's object's lines, reserved before they are split: a line per line end, at most."""
    if not isinstance(v, RVector) or v.type != "character":
        raise RError("invalid 'text' argument", call)
    count = sum(1 if s is None else s.count("\n") + s.count("\r") + 1 for s in v.data)
    # Split strings may use four bytes per character. Removing a leading BOM
    # also copies the first line while the split still holds its original.
    text_bytes = sum(len(s) * (1 if s.isascii() else 4) for s in v.data if s is not None)
    if v.data and v.data[0] and v.data[0].startswith("\ufeff"):
        text_bytes += 4 * len(v.data[0])
    with mem.reserve(count, "character", extra_bytes=text_bytes):
        return _lines(v.data)


def stdout(sess, call, args):
    _table(sess)
    return _value(STDOUT, "terminal")


def stderr(sess, call, args):
    _table(sess)
    return _value(STDERR, "terminal")


def textConnection(sess, call, args):
    """textConnection(object, open = "r"): reads object's lines (an element's newlines split it; NA is "NA")."""
    opn = _arg(args, "open")
    if opn is not MISSING and not (isinstance(opn, RVector) and opn.type == "character" and opn.data in (["r"], [""])):
        # gate: write-mode text connections refused (they bind a variable: a later slice)
        raise NotSupported('textConnection(open =) other than "r"')
    for formal in ("local", "name", "encoding"):
        if _arg(args, formal) is not MISSING:
            raise NotSupported("textConnection(%s =)" % formal)
    lines = _text_lines(_arg(args, "object"), call)
    return _register(sess, "textConnection", _TextIn(lines))


def _register(sess, kind, state):
    t = _table(sess)
    k = sess.r_connection_next
    sess.r_connection_next = k + 1
    t[k] = state
    return _value(k, kind)


# ---------------------------------------------------------------- file connections

_ALLOWED = {"file": ("description", "open", "encoding"),
            "file.remove": (None,),
            "unlink": ("x", "recursive"),
            "cat": (None, "file", "sep", "append"),
            "readLines": ("con", "n", "encoding", "warn"),
            "writeLines": ("text", "con", "sep"),
            "scan": ("file", "what", "sep", "quiet", "text", "fileEncoding", "encoding")}


# (the text modes; "wt" is what R itself opens a connection with for one write, and the same as "w" here)
_MODES = {"": "", "r": "r", "rt": "r", "w": "w", "wt": "w", "a": "a", "at": "a"}


def _mode(v):
    return _MODES.get(v.data[0]) if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 else None


def _is_builtin(sess, name):
    """Is name R's own function here, not a variable or function of the program's?"""
    try:
        return isinstance(sess._lookup(name), RBuiltin)
    except RError:
        return True


def preflight(call, plan, sess):
    name = call.fn.name
    literal_input = False
    writing = name in ("writeLines", "cat", "file.remove", "unlink") or (
        name == "file" and any(f == "open" and _mode(v) in ("w", "a") for f, (_, v) in zip(plan, call.args)))
    for formal, (_, value) in zip(plan, call.args):
        if formal not in _ALLOWED[name]:
            raise NotSupported("%s(%s =)" % (name, formal))
        if name in ("cat", "writeLines") and formal in ("file", "con") and isinstance(value, Lang):
            # Also check literal options of an inline connection before forcing the text.
            from .args import match
            from .base import FORMALS, _refuse_connection
            constructor = getattr(value.fn, "name", None)
            if constructor is None or not _is_builtin(sess, constructor):
                pass
            elif constructor == "file":
                preflight(value, match(value, FORMALS["file"], "file"), sess)
            elif constructor in ("url", "pipe", "fifo", "gzfile", "bzfile", "xzfile", "zstdfile", "unz", "gzcon"):
                _refuse_connection(value, None)
        if isinstance(value, RVector):
            _option(name, formal, value)
            if (formal in ("con", "file", "description", "x") or name == "file.remove") and value.type == "character":
                for path in value.data:
                    _check_path(path)
                    if writing and not (name == "cat" and path == ""):
                        if name in ("cat", "writeLines", "file"):
                            _description(path)
                        _plain(path, literal=True)
                    if name in ("scan", "readLines") and path:
                        literal_input = True
    if literal_input:
        # A console write cannot supply a read option. Refuse before forcing any argument.
        for _, value in call.args:
            if isinstance(value, Lang) and getattr(value.fn, "name", None) in ("cat", "writeLines"):
                raise NotSupported("output calls as file read options")


def _option(name, formal, v):
    if formal == "sep" and name in ("writeLines", "cat") and not (
            v.type == "character" and len(v.data) == 1 and v.data[0] is not None):
        raise NotSupported("%s(sep =) of this kind" % name)
    if formal in ("append", "recursive"):
        if not isinstance(v, RVector) or v.type != "logical" or len(v.data) != 1 or v.data[0] is None:
            raise NotSupported("%s(%s =) of this kind" % (name, formal))
        if formal == "recursive" and v.data[0]:
            # gate: recursive unlink refused
            raise NotSupported("unlink(recursive = TRUE)")
    if formal == "n" and not (isinstance(v, RVector) and v.type in ("integer", "double", "logical") and
                              len(v.data) == 1):
        raise NotSupported("readLines(n =) of this kind")
    if formal == "open":
        if _mode(v) is None:
            # gate: non-text and update modes refused
            raise NotSupported('file(open =) other than "", "r", "w" or "a"')
    if formal in ("encoding", "fileEncoding"):
        default = "" if formal == "fileEncoding" else "native.enc" if name == "file" else "unknown"
        if not isinstance(v, RVector) or v.type != "character" or v.data != [default]:
            # gate: non-default file encodings refused
            raise NotSupported("%s(%s =)" % (name, formal))


def _options(name, args):
    for formal, v in args:
        _option(name, formal, v)


def _home(sess):
    from .sysenv import _env
    return _env(sess).get("HOME", "")


def _expand(home, path):
    # Only the session HOME. Never consult the host's environment or account database for ~user.
    if path == "~" or path.startswith("~/"):
        if not home:
            raise NotSupported("tilde expansion without a session HOME")
        path = home + path[1:]
    _check_path(path)
    return path


def _check_path(path):
    if path and (re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", path) or path.startswith(("file:", "|"))):
        # gate: URL and pipe paths refused
        raise NotSupported("URL or pipe connections")


def _exists(home, path, tdir=None):
    if not path:
        return False
    try:
        full = _expand(home, path)
        # gate: file.exists metadata gated by the Python file layer
        os.stat(full)
        return True
    except (OSError, ValueError):
        # (the session's temporary directory exists for R from the start; Rill makes it only when a write needs it,
        # under the write gate (paths.py), so until then it is an empty directory that file.exists sees, as R 4.5.3:
        # file.exists(tempdir()) is TRUE)
        return tdir is not None and full is not None and full.rstrip("/") == tdir


def file_exists(sess, call, args):
    """One result per path, in argument order. Only one expanded name is live at a time."""
    n = longest = 0
    if all(v is NULL for _, v in args):
        # (no names at all, as R 4.5.3: file.exists() and file.exists(NULL) are errors, character(0) is not)
        raise RError("invalid 'file' argument", call)
    for _, v in args:
        if v is NULL:
            continue
        if not isinstance(v, RVector) or v.type != "character":
            raise RError("invalid 'file' argument", call)
        n += len(v.data)
        for path in v.data:
            if path:
                longest = max(longest, len(path))
    home = _home(sess)
    # The list slots plus growth, and the expanded name, slice and encoded name.
    with mem.reserve(n, "logical", (n, "list"), extra_bytes=12 * (longest + len(home))):
        tdir = getattr(sess, "r_tempdir", None)
        return RVector("logical", [_exists(home, p, tdir) for _, v in args if v is not NULL for p in v.data])


def _description(path):
    if path in ("stdin", "clipboard", "X11_primary", "X11_secondary", "X11_clipboard"):
        # gate: standard input and clipboard connections refused
        raise NotSupported("standard input and clipboard connections")
    if not path or "\0" in path:
        raise NotSupported("an empty or invalid file description")


def _file_path(sess, description):
    if not isinstance(description, RVector) or description.type != "character" or len(description.data) != 1:
        raise NotSupported("a file description other than one string")
    path = description.data[0]
    _description(path)
    home = _home(sess)
    with mem.reserve(1, "character", extra_bytes=12 * (len(home) + len(path))):
        return _expand(home, path)


class _FileIn:
    __slots__ = ("path", "lines", "pos", "incomplete", "opened")

    def __init__(self, path):
        self.path = path
        self.opened = False
        self.lines = None
        self.pos = 0
        self.incomplete = False


def _inline_output(sess):
    """The writer (cat or writeLines) whose destination argument the result goes straight to, or None."""
    for k in reversed(sess.stacks[-1] if sess.stacks else ()):
        if k[0] in ("paren", "branch") or (k[0] == "brace" and k[2] == len(k[1].args)):
            continue
        if k[0] != "args":
            return None
        _, outer, _, _, i, plan, order = k
        name = getattr(outer.fn, "name", None)
        return name if name in ("cat", "writeLines") and plan[order[i - 1]] in ("file", "con") else None
    return None


def file_(sess, call, args):
    _options("file", args)
    path = _file_path(sess, _arg(args, "description"))
    mode = _arg(args, "open")
    mode = "" if mode is MISSING else _mode(mode)
    if mode in ("w", "a"):
        state = _FileOut(path, mode == "a", call)
        # For writeLines(text, file(...)) and cat(..., file = file(...)), let the
        # writer reserve and encode before creating or truncating. No R binding
        # can retain this temporary connection. A separate file() opens now.
        outer = _inline_output(sess)
        if outer:
            state.frames = [outer, "file"]
            return state
        _flush(sess, call, state, b"")
        return _register(sess, "file", state)
    state = _FileIn(path)
    if mode == "r":
        # (open = "r" opens now: a missing file is an error here, not at the first read)
        _open(sess, state, call)
    return _register(sess, "file", state)


def _open(sess, state, where, frames=None):
    """Loads a file connection's lines; on failure R's warning(s) and "cannot open the connection" at where."""
    try:
        _load(state)
        state.opened = True
    except OSError as exc:
        if isinstance(exc, IsADirectoryError):
            sess.warn("'raw = FALSE' but '%s' is not a regular file" % state.path, where)
            sess.warn("cannot open file '%s': it is a directory" % state.path, where)
        else:
            sess.warn("cannot open file '%s': %s" % (state.path, exc.strerror), where)
        err = RError("cannot open the connection", where)
        if frames:
            err.frames = frames
        raise err


def _read_bytes(path, size):
    # gate: regular file reads gated by the Python file layer
    # Nonblocking even if the path was replaced by a FIFO after stat. Check the open file too.
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise NotSupported("non-regular input files")
        data = bytearray()
        while len(data) <= size:
            # A short read need not be EOF. The one extra byte detects growth after stat.
            chunk = os.read(fd, size + 1 - len(data))
            if not chunk:
                return data
            data.extend(chunk)
        raise NotSupported("reading a file that grew during the read")
    finally:
        os.close(fd)


def _load(state):
    info = os.stat(state.path)
    if stat.S_ISDIR(info.st_mode):
        raise IsADirectoryError(21, "Is a directory")
    if not stat.S_ISREG(info.st_mode):
        raise NotSupported("non-regular input files")
    size = info.st_size
    # Read buffer and copies, UTF-8 decoding and up to four bytes per character. Count line ends before
    # allocating any strings for the lines, keeping the first reservation live throughout the split.
    with mem.reserve(0, "character", extra_bytes=12 * (size + 1)):
        data = _read_bytes(state.path, size)
        # (bzip2 only with its block header: a text file may start "BZh", R 4.5.3 reads "BZhello" as text)
        if data.startswith((b"\x1f\x8b", b"\xfd7zXZ\x00", b"\x28\xb5\x2f\xfd", b"PK\x03\x04")) or \
                re.match(rb"BZh[1-9]1AY&SY", bytes(data[:10])):
            # gate: compressed file data refused
            raise NotSupported("compressed files")
        if b"\0" in data:
            raise NotSupported("files containing NUL bytes")
        try:
            text = data.decode("utf-8")
        except UnicodeError:
            raise NotSupported("files other than UTF-8 text")
        with mem.reserve(text.count("\n") + text.count("\r") + 1, "character", extra_bytes=4 * size):
            lines = _BREAK.split(text)
            if lines[-1] == "":
                lines.pop()
            if lines and lines[0].startswith("\ufeff"):
                lines[0] = lines[0][1:]
            state.incomplete = bool(text) and not text.endswith(("\n", "\r"))
            state.lines = lines


def _input(sess, con, call):
    if isinstance(con, RVector) and con.type == "character":
        state = _FileIn(_file_path(sess, con))
        where = Lang(sym("file"), [(None, sym("file" if call.fn.name == "scan" else "con")), (None, chr_(["r"]))])
        _open(sess, state, where, [call.fn.name, "file"])
        return state
    state = _connection(sess, con, call)[1]
    if isinstance(state, _TextIn):
        return state
    if isinstance(state, _FileOut):
        raise RError("cannot read from this connection", call)
    if not isinstance(state, _FileIn):
        raise NotSupported("%s() from the console" % call.fn.name)
    if state.lines is not None:
        return state
    # file(path) is opened only for this call. Keep its close status, but no input buffer or cursor.
    current = _FileIn(state.path)
    _open(sess, current, call)
    state.opened = True
    return current


def readLines(sess, call, args):
    """The next n lines, all remaining lines for negative n."""
    _options("readLines", args)
    con = _arg(args, "con")
    if con is MISSING:
        raise NotSupported("readLines() from the console")
    # (the connection first, as R 4.5.3: a closed one is an invalid connection and a missing file can't be opened,
    # whatever n is)
    state = _input(sess, con, call)
    n = _arg(args, "n")
    if n is MISSING:
        count = -1
    else:
        x = n.data[0]
        # (a logical n is not a count, R 4.5.3: n = TRUE and n = NA are both an invalid 'n')
        if n.type == "logical" or x is None or x != x:
            raise RError("invalid 'n' argument", call)
        if x in (float("inf"), float("-inf")):
            raise RError("vector size cannot be infinite", call)
        count = int(x)
    warn = _arg(args, "warn")
    if warn is not MISSING and not (isinstance(warn, RVector) and warn.type == "logical" and
                                    len(warn.data) == 1 and warn.data[0] is not None):
        raise NotSupported("readLines(warn =) of this kind")
    end = len(state.lines) if count < 0 else min(len(state.lines), state.pos + count)
    # (the lines are reserved before any is taken, and consumed only once that is admitted: a refusal leaves them
    # to be read again)
    with mem.reserve(end - state.pos, "character", extra_bytes=sum(len(state.lines[i]) for i in range(state.pos, end))):
        rest = state.lines[state.pos:end]
        if isinstance(state, _FileIn) and state.incomplete and state.pos < end == len(state.lines) and \
                (warn is MISSING or warn.data[0]):
            sess.warn("incomplete final line found on '%s'" % state.path, call)
        state.pos = end
        return RVector("character", rest)


class _FileOut:
    """Flush each call's buffer immediately. Only the destination and cursor survive the call. where and frames are
    the file() call R names when the destination can't be opened (its own, or the one inside writeLines() or cat())."""
    __slots__ = ("path", "identity", "append", "pos", "where", "frames")

    def __init__(self, path, append, where, frames=None):
        self.path = path
        self.where = where
        self.frames = frames
        self.append = append
        self.identity = None
        self.pos = 0


def _plain(path, literal=False):
    # gate: globs, links and non-regular destinations refused
    if not path or "\0" in path or any(c in path for c in "*?["):
        raise NotSupported("empty, invalid or wildcard file names")
    if literal and (path == "~" or path.startswith("~/")):
        return  # expand only with the session HOME, then check again
    # (the destination's identity now, or None if it isn't there)
    with mem.reserve(1, "character", extra_bytes=12 * len(path)):
        try:
            # The destination itself is never a link. A directory on the way may be one, as for Python's open
            # (macOS's /tmp is): the path names the same file, and later writes check its identity.
            info = os.lstat(path)
            if not stat.S_ISREG(info.st_mode):
                raise NotSupported("non-regular output files")
            return _identity(info)
        except FileNotFoundError:
            pass  # the gated open or unlink decides
        except OSError:
            if not literal:
                raise
    return None


def _identity(info):
    # Some hosts recycle an inode immediately after unlink. Fail closed on a changed generation
    # (also on an intervening external change), refreshing the stamp after our own write.
    return info.st_dev, info.st_ino, info.st_ctime_ns, info.st_size


def _flush(sess, call, state, data):
    with mem.reserve(1, "character", extra_bytes=12 * len(state.path)):
        _write(sess, call, state, data)


def _write(sess, call, state, data):
    # gate: regular file writes gated by the Python file layer, including empty writes
    first = state.identity is None
    flags = os.O_WRONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    if first:
        flags |= os.O_CREAT
        if not state.append:
            flags |= os.O_TRUNC
    if state.append:
        flags |= os.O_APPEND
    try:
        before = _plain(state.path)
        if first:
            from .paths import make_tempdir
            make_tempdir(sess, state.path)
        fd = os.open(state.path, flags, 0o666)
        try:
            info = os.fstat(fd)
            identity = _identity(info)
            if not stat.S_ISREG(info.st_mode) or (not first and state.identity != identity):
                raise RError("error writing to connection", call)
            state.identity = identity
            if not state.append and state.pos:
                os.lseek(fd, state.pos, 0)
            # Even an empty buffer must go through the current write gate.
            sent = 0
            while True:
                count = os.write(fd, data if sent == 0 else memoryview(data)[sent:])
                sent += count
                state.pos += count
                if sent == len(data):
                    break
                if not count:
                    raise RError("error writing to connection", call)
            after = _identity(os.fstat(fd))
            # (this session's other open connections to the same file see our own write as such, not as a file
            # replaced by another program: R 4.5.3, two append connections to one file write in turn)
            if before is not None and before[:2] == after[:2]:
                for other in _table(sess).values():
                    if isinstance(other, _FileOut) and other.identity == before:
                        other.identity = after
            state.identity = after
        finally:
            os.close(fd)
    except NotSupported:
        if first:
            raise
        raise RError("error writing to connection", call)
    except OSError as exc:
        if state.identity is None:
            sess.warn("cannot open file '%s': %s" % (state.path, exc.strerror), state.where)
            err = RError("cannot open the connection", state.where)
            if state.frames:
                err.frames = state.frames
            raise err
        raise RError("error writing to connection", call)


def output(sess, call, con, out, append=False):
    if isinstance(con, _FileOut):
        state = con
    elif isinstance(con, RVector) and con.type == "character":
        if call.fn.name == "cat" and con.data == [""]:
            sess.write_out(out)
            return
        if call.fn.name == "cat":
            mode = Lang(sym("ifelse"), [(None, sym("append")), (None, chr_(["a"])), (None, chr_(["w"]))])
            where = Lang(sym("file"), [(None, sym("file")), (None, mode)])
        else:
            where = Lang(sym("file"), [(None, sym("con")), (None, chr_(["w"]))])
        state = _FileOut(_file_path(sess, con), append, where, [call.fn.name, "file"])
    else:
        k, state = _connection(sess, con, call)
        if state == "terminal":
            (sess.write_err if k == STDERR else sess.write_out)(out)
            return
        if isinstance(state, _FileIn) and state.lines is None:
            # (file(path) isn't open: R opens it for this one write, replacing the file each time, whatever append is)
            state.opened = True
            state = _FileOut(state.path, False, call)
        elif not isinstance(state, _FileOut):
            raise RError("cannot write to this connection", call)
    # UTF-8 buffer and encoding scratch, while the caller still holds the joined text.
    with mem.reserve(1, "character", extra_bytes=8 * len(out)):
        _flush(sess, call, state, out.encode("utf-8"))


def remove(sess, call, args):
    unlink = call.fn.name == "unlink"
    if unlink:
        _options("unlink", args)
    n = chars = 0
    home = _home(sess)
    for name, v in args:
        if unlink and name != "x":
            continue
        if unlink and v is NULL:
            continue
        if not isinstance(v, RVector) or v.type != "character":
            raise RError("invalid 'x' argument" if unlink else "invalid first filename", call)
        n += len(v.data)
        chars += sum(len(path) + len(home) for path in v.data if path)
    if not args:
        raise RError("invalid first filename", call)
    # Validate the whole vector before removing its first file. Keep space for expanded names,
    # results and warnings even if every deletion fails.
    with mem.reserve(n, "character", (n, "logical"), (n, "character"), extra_bytes=16 * chars):
        paths = []
        for name, v in args:
            if (not unlink or name == "x") and v is not NULL:
                for path in v.data:
                    if not path:
                        raise NotSupported("empty or missing file names")
                    path = _expand(home, path)
                    try:
                        _plain(path)
                    except OSError:
                        # Report an inaccessible path per file, without skipping the other checks.
                        pass
                    paths.append(path)
        results = []
        for path in paths:
            try:
                # gate: plain file removal gated by the Python file layer
                _plain(path)
                os.unlink(path)
                results.append(True)
            except OSError as exc:
                if not unlink:
                    sess.warn("cannot remove file '%s', reason '%s'" % (path, exc.strerror), call)
                results.append(unlink and isinstance(exc, FileNotFoundError))
        if unlink:
            sess.visible = False
            return RVector("integer", [0 if all(results) else 1])
        return RVector("logical", results)


def writeLines(sess, call, args):
    """writeLines(text, con = stdout(), sep = "\\n"): each string then sep, NA as "NA"."""
    text = _arg(args, "text")
    if not isinstance(text, RVector) or text.type != "character":
        raise RError("can only write character objects", call)
    con, sep = _arg(args, "con"), _arg(args, "sep")
    if sep is MISSING:
        sep = "\n"
    elif isinstance(sep, RVector) and sep.type == "character" and len(sep.data) == 1 and sep.data[0] is not None:
        sep = sep.data[0]
    else:
        raise NotSupported("writeLines(sep =) of this kind")
    if _arg(args, "useBytes") is not MISSING:
        raise NotSupported("writeLines(useBytes =)")
    # Join references, avoiding a second string per line. One wide character widens the entire join.
    n = len(text.data)
    chars = sum(2 if s is None else len(s) for s in text.data) + n * len(sep)
    with mem.reserve(2 * n, "list", extra_bytes=4 * chars + 4 * n):
        pieces = [sep] * (2 * n)
        for i, s in enumerate(text.data):
            pieces[2 * i] = "NA" if s is None else s
        out = "".join(pieces)
        if con is MISSING:
            sess.write_out(out)
        else:
            output(sess, call, con, out)
    sess.visible = False
    return NULL


def close(sess, call, args):
    """close(con): a connection is closed (reading it again is an invalid connection); the console's aren't."""
    k, state = _connection(sess, _arg(args, "con"), call)
    if k in (STDIN, STDOUT, STDERR):
        raise RError("cannot close standard connections", call)
    # (nothing is ever left to write: each call flushes its own output, so closing touches no file)
    del _table(sess)[k]
    sess.visible = False
    # (a file connection that was ever opened closes with status 0L, R 4.5.3; others with NULL)
    opened = isinstance(state, _FileOut) or (isinstance(state, _FileIn) and state.opened)
    return RVector("integer", [0]) if opened else NULL


# ---------------------------------------------------------------- scan

# (what scan() reads each field as, by what's type: R's word for it in "expected ..., got ...")
_EXPECTED = {"double": "a real", "integer": "an integer", "logical": "a logical"}
_LOGICAL = {"T": True, "TRUE": True, "true": True, "True": True, "F": False, "FALSE": False, "false": False,
            "False": False}


def _quoted(lines, row, i, sep, eof):
    """Read a quoted field, including line breaks. Keep at most one fragment per physical line. With white space, a
    backslash before the quote character escapes it and any other backslash is kept ('"a\\b"' is 'a\\b'). A quote
    never closed takes the rest of the input, each line ended by "\\n", and eof is set so scan() warns "EOF within
    quoted string", R 4.5.3."""
    q = lines[row][i]
    escape = q + q if sep else "\\" + q
    start = i + 1
    parts = []
    while row < len(lines):
        line = lines[row]
        j = start
        while j < len(line):
            if line.startswith(escape, j):
                j += 2
            elif line[j] == q:
                parts.append(line[start:j].replace(escape, q))
                return "\n".join(parts), row, j + 1
            else:
                j += 1
        parts.append(line[start:].replace(escape, q))
        row += 1
        start = 0
    eof.append(True)
    return "\n".join(parts) + "\n", len(lines) - 1, len(lines[-1])


def _fields(lines, row, sep, character, eof):
    """One record and its final line. With sep = "\\n" quoting is off, even for character fields.

    Quotes are for character input only (a number's quotes are part of its field), R 4.5.3:
    - with sep, a quote opens anywhere in a field and its text joins the field without the quotes, a doubled quote
      inside being one quote: '"a ""b"" c"' is 'a "b" c', 'ab"cd"' is 'abcd', ' "a b" ' is ' a b ';
    - with white space, a quote opens only at a field's start and its closing quote ends the field: '"ab"cd' is
      "ab" then "cd"; a quote inside a field is a character of it ('a"b' is 'a"b').
    A quoted field may span lines (joined with "\\n")."""
    quotes = "\"'" if character and sep != "\n" else ""
    out = []
    i = 0
    line = lines[row]
    if not sep:
        while True:
            while i < len(line) and line[i] in " \t":
                i += 1
            if i == len(line):
                return out, row
            if line[i] in quotes:
                field, row, i = _quoted(lines, row, i, sep, eof)
                line = lines[row]
            else:
                start = i
                while i < len(line) and line[i] not in " \t":
                    i += 1
                field = line[start:i]
            out.append(field)
    cur = []
    while True:
        if i < len(line) and line[i] in quotes:
            field, row, i = _quoted(lines, row, i, sep, eof)
            cur.append(field)
            line = lines[row]
            continue
        j = i
        while j < len(line) and line[j] != sep and line[j] not in quotes:
            j += 1
        cur.append(line[i:j])
        i = j
        if i < len(line) and line[i] in quotes:
            continue
        field = "".join(cur)
        # (a number's blanks are dropped, inside it too: '1 000' with sep = "," is 1000, R 4.5.3)
        out.append(field.replace(" ", "").replace("\t", "") if not character else field)
        if i == len(line):
            return out, row
        cur = []
        i += 1


def _unread(state, i, k, sep):
    """After field k of line i failed to convert, leave the rest of that line to be read next, as R 4.5.3 does: with
    sep, what follows the failed field's separator ('1,x,20,30' leaves '20,30'; '1,x,' leaves ''); with white space,
    what follows the blanks after the failed field and one more character, which R has already read ('1 x 123 456'
    leaves '23 456'). Nothing is left when only blanks follow the failed field. (A field that fails is never quoted:
    only numbers and logicals fail.)"""
    line = state.lines[i]
    if sep:
        parts = line.split(sep)
        rest = sep.join(parts[k + 1:]) if k + 1 < len(parts) else None
    else:
        starts = [m.start() for m in _TOKEN.finditer(line)]
        rest = line[starts[k + 1] + 1:] if k + 1 < len(starts) else None
    if rest is None:
        state.pos = i + 1
    else:
        state.lines[i] = rest
        state.pos = i


_TOKEN = re.compile(r"[^ \t]+")
_INTEGER = re.compile(r"[+-]?0*([0-9]{1,10})\Z")


def _convert(f, kind, call):
    """One field as what's type, or R's "scan() expected ..., got ..." error."""
    if kind == "character":
        return None if f == "NA" else f
    if f == "NA" or f == "":
        return None
    if kind == "double":
        from .access import _parse_number
        x = _parse_number(f)
        if x is not False and x is not None:
            return x
    elif kind == "integer":
        m = _INTEGER.match(f) if f.isascii() else None
        if m is not None and int(m.group(1)) <= 2147483647:
            return -int(m.group(1)) if f.startswith("-") else int(m.group(1))
    elif f in _LOGICAL:
        return _LOGICAL[f]
    raise RError("scan() expected '%s', got '%s'" % (_EXPECTED[kind], f), call)


def scan(sess, call, args):
    """scan(file, what = double(), sep = "", quiet = FALSE, text): the fields of a file or text connection (file, which wins
    over text as in R) or of text =, read as what's type, with R 4.5.3's "Read n items" (unless quiet) and its
    errors. Blank lines are skipped; a failed read consumes a connection's lines up to the line it failed on."""
    file, text, what = _arg(args, "file"), _arg(args, "text"), _arg(args, "what")
    _options("scan", args)
    if file is not MISSING and not (isinstance(file, RVector) and file.type == "character"):
        # (a connection is checked before what: a closed one is an invalid connection, R 4.5.3)
        _connection(sess, file, call)
    if what is MISSING:
        kind = "double"
    elif isinstance(what, RVector) and what.type in ("double", "integer", "character", "logical"):
        kind = what.type
    elif getattr(what, "type", None) == "list" and not what.data:
        raise RError("empty 'what' specified", call)
    else:
        raise NotSupported("scan(what =) of this kind")
    sep = _arg(args, "sep")
    if sep is MISSING:
        sep = ""
    elif isinstance(sep, RVector) and sep.type == "character" and len(sep.data) == 1 and sep.data[0] is not None:
        sep = sep.data[0]
        if len(sep.encode("utf-8")) > 1:
            raise RError("invalid 'sep' value: must be one byte", call)
    else:
        raise NotSupported("scan(sep =) of this kind")
    quiet = _arg(args, "quiet")
    if quiet is MISSING:
        quiet = False
    elif isinstance(quiet, RVector) and quiet.type in ("logical", "integer", "double") and len(quiet.data) == 1 and \
            quiet.data[0] is not None and quiet.data[0] == quiet.data[0]:
        quiet = bool(quiet.data[0])
    else:
        raise NotSupported("scan(quiet =) of this kind")
    state = None
    if file is not MISSING and not (isinstance(file, RVector) and file.type == "character" and file.data == [""]):
        state = _input(sess, file, call)
        lines, start = state.lines, state.pos
    elif text is not MISSING:
        lines, start = _text_lines(text, call), 0
    else:
        raise NotSupported("scan() from the console")
    character = kind == "character"
    # _quoted holds one fragment per physical line. With a separator, _fields also
    # retains each quoted run and the unquoted text before it until the field joins.
    # Each such pair needs two quotes. The field allowance covers its trailing text.
    bound = chars = 0
    fragments = len(lines) - start if character else 0
    mixed = character and sep not in ("", "\n")
    for i in range(start, len(lines)):
        line = lines[i]
        bound += line.count(sep) + 1 if sep else (len(line) + 1) // 2
        chars += len(line)
        if mixed:
            fragments += line.count('"') + line.count("'")
    with mem.reserve(bound, kind, (bound, "character"), (fragments, "character"), extra_bytes=12 * chars):
        out = []
        eof = []
        i = start
        while i < len(lines):
            line = lines[i]
            # (a blank line is skipped: an empty one, or for numbers one of blanks only, R 4.5.3; a blank that is the
            # separator is not blank: "\t" with sep = "\t" is two missing fields)
            if line == "" or (not character and not line.strip(" \t".replace(sep, "") if sep else " \t")):
                i += 1
                continue
            fields, end = _fields(lines, i, sep, character, eof)
            if eof:
                sess.warn("EOF within quoted string", call)
                del eof[:]
            # (a line that is only an empty quoted field, '""', is a blank line, R 4.5.3)
            if character and fields == [""] and end == i and lines[i].strip(" \t") in ('""', "''"):
                i = end + 1
                continue
            for k, f in enumerate(fields):
                try:
                    out.append(_convert(f, kind, call))
                except RError:
                    if state is not None:
                        _unread(state, i, k, sep)
                    raise
            i = end + 1
        if state is not None:
            state.pos = len(state.lines)
    if not quiet:
        sess.write_err("Read %d item%s\n" % (len(out), "" if len(out) == 1 else "s"))
    return RVector(kind, out)


ENTRIES = {"file": file_, "file.remove": remove, "unlink": remove, "file.exists": file_exists,
           "textConnection": textConnection, "readLines": readLines, "writeLines": writeLines, "close": close,
           "stdout": stdout, "stderr": stderr, "scan": scan}
