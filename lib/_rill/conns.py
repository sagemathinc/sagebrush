"""R-80 family #9: text connections, regular files and console output.

A connection is an integer with class c(kind, "connection"). The session table holds the lines and a position.
Only an explicitly opened file keeps a cursor. No host descriptor survives a call (design §9).
"""
import os
import re
import stat

from . import mem
from .eval import PLAIN, LazyArg, NotSupported, RError
from .values import MISSING, NULL, Lang, RBuiltin, RList, RVector, chr_

# (the console's connections, as R numbers them; a text connection is numbered from 3, in the session)
STDIN, STDOUT, STDERR = 0, 1, 2


class _TextIn:
    """A read-mode text connection: its lines, how many have been read, and how many characters of the next one."""
    __slots__ = ("lines", "pos", "at")

    def __init__(self, lines):
        self.lines = lines
        self.pos = self.at = 0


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
_BOM = "\ufeff"


def _split(s):
    """Text split at its line ends: \\n, \\r\\n or \\r. A \\r right after another \\r is a line end by itself, never the
    start of a \\r\\n, R 4.5.3: "a\\r\\r\\n" has three line ends."""
    return _BREAK.split(s.replace("\r\r", "\n\n"))


def _lines(strings):
    """A character vector as the lines it reads as: each element split at its line ends, a line end after each (so
    c("a\\r", "b") is "a" "b", R 4.5.3), and NA the line "NA". A byte-order mark is dropped by the read it starts."""
    out = []
    for s in strings:
        if s is None:
            out.append("NA")
            continue
        lines = _split(s)
        if len(lines) > 1 and s.endswith("\r") and (len(s) - len(s.rstrip("\r"))) % 2:
            lines.pop()
        out.extend(lines)
    return out


def _text_lines(v, call):
    """text='s or a connection's object's lines, reserved before they are split: a line per line end, at most."""
    if not isinstance(v, RVector) or v.type != "character":
        raise RError("invalid 'text' argument", call)
    count = sum(1 if s is None else s.count("\n") + s.count("\r") + 1 for s in v.data)
    # Split strings may use four bytes per character. Pairing carriage returns
    # also copies the element, one at a time, while its lines are split.
    text_bytes = sum(len(s) * (1 if s.isascii() else 4) for s in v.data if s is not None)
    text_bytes += max((8 * len(s) for s in v.data if s is not None and "\r" in s), default=0)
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
            "readLines": ("con", "n", "ok", "warn", "encoding"),
            "writeLines": ("text", "con", "sep"),
            **dict.fromkeys(("write.table", "write.csv", "write.csv2"), (
                None, "x", "file", "append", "quote", "sep", "eol", "na", "dec", "row.names", "col.names", "qmethod", "fileEncoding")),
            "scan": ("file", "what", "nmax", "n", "sep", "skip", "nlines", "na.strings", "quiet", "text",
                     "fileEncoding", "encoding")}


# (the text modes; "wt" is what R itself opens a connection with for one write, and the same as "w" here)
_TABLES = ("write.table", "write.csv", "write.csv2")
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
    writing = name in ("writeLines", "cat", "file.remove", "unlink") or name in _TABLES or (
        name == "file" and any(f == "open" and _mode(v) in ("w", "a") for f, (_, v) in zip(plan, call.args)))
    for formal, (_, value) in zip(plan, call.args):
        if formal not in _ALLOWED[name]:
            raise NotSupported("%s(%s =)" % (name, formal))
        if (name in ("cat", "writeLines") or name in _TABLES) and formal in ("file", "con") and isinstance(value, Lang):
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
            if name not in _TABLES:  # (writetab.py looks at these where R does)
                _option(name, formal, value)
            if (formal in ("con", "file", "description") or formal == "x" and name not in _TABLES or name == "file.remove") and value.type == "character":
                for path in value.data:
                    _check_path(path)
                    if writing and not ((name == "cat" or name in _TABLES) and path == "") and (
                            path or name not in ("file.remove", "unlink")):
                        if name in ("cat", "writeLines", "file") or name in _TABLES:
                            _description(path)
                        _plain(path, literal=True)
                    if name in ("scan", "readLines") and path:
                        literal_input = True
    if literal_input:
        # A console write cannot supply a read option. Refuse before forcing any argument.
        for _, value in call.args:
            if isinstance(value, Lang) and getattr(value.fn, "name", None) in ("cat", "writeLines") and \
                    _is_builtin(sess, value.fn.name):
                raise NotSupported("output calls as file read options")


def next_arguments(sess, name, plan, order, done):
    """order, a file function's (eval.FILE_ORDER), once the arguments in done are evaluated: cut short where R 4.5.3
    raises its error before it evaluates the others, which the function then does; and cat's append comes before what
    it writes to a file it opens itself, and last otherwise."""
    i = len(done)
    formal, v = plan[order[i - 1]], done[-1][1]
    text = isinstance(v, RVector) and v.type == "character"
    stop = False
    if name == "cat":
        if formal == "file" and text and v.data != [""]:
            rest = sorted(order[i:], key=lambda j: plan[j] != "append")
            return type(order)(order[:i] + rest)
    elif name == "writeLines":
        stop = formal == "text" and not text
    elif name == "readLines":
        stop = formal == "con" and text and not _opens(sess, v)
    elif name == "scan":
        if formal == "file":
            stop = not _opens(sess, v) if text and v.data != [""] else not text and _number(v) is None
        elif formal == "text":
            stop = not text
        elif formal == "what" and "n" in plan:
            n = done[[plan[j] for j in order].index("n")][1]
            stop = isinstance(n, RVector) and n.type == "character"
    return order[:i] if stop else order


def _opens(sess, v):
    """Whether the file named v can be opened for reading; one that can't is an error before the other arguments."""
    path = _file_path(sess, v)
    _through_tempdir(sess, path)
    try:
        # gate: regular file reads gated by the Python file layer
        if stat.S_ISDIR(os.stat(path).st_mode):
            return False
        os.close(os.open(path, os.O_RDONLY | os.O_NONBLOCK))
    except OSError:
        return False
    return True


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
    if formal in ("ok", "warn", "quiet", "nmax", "skip", "nlines", "na.strings") or (formal == "n" and name == "scan"):
        if v is not NULL and not (isinstance(v, RVector) and v.type in _KINDS and
                                  not (v.attrs and "class" in v.attrs)):
            raise NotSupported("%s(%s =) of this kind" % (name, formal))
    if formal in ("n", "nmax", "skip") and isinstance(v, RVector) and v.type in _KINDS and v.data:
        from .access import _parse_number
        if v.type == "character":
            # (a URL among the counts, readLines(x, "https://..."), is refused like one given as con)
            _check_path(v.data[0])
        x = _parse_number(v.data[0]) if v.type == "character" else v.data[0]
        if x is not None and 2 ** 31 <= x < float("inf"):
            raise NotSupported("%s(%s =) of this size" % (name, formal))
    if formal == "what" and isinstance(v, RVector) and v.type not in _KINDS:
        raise NotSupported("scan(what =) of this kind")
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
        if not isinstance(v, LazyArg):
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


def _through_tempdir(sess, path):
    """Refuses to look for path if it leaves the session's temporary directory by ".." before Rill made it."""
    from .paths import unmade
    if ".." in path and unmade(sess, path) and ".." in path.split("/"):
        # gate: a path out of the temporary directory before it is made refused
        raise NotSupported("a path that goes through tempdir() and out again before anything is written there")


def _exists(sess, home, path, tdir=None):
    if not path:
        return False
    full = None
    try:
        full = _expand(home, path)
        _through_tempdir(sess, full)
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
        return RVector("logical", [_exists(sess, home, p, tdir) for _, v in args if v is not NULL for p in v.data])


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


# (the bytes R 4.5.3 takes from a file at a time, measured: with 4096 or fewer in it, the first read holds them all, and
# a later change of the file shows only past them; at 4097 the change shows from byte 4097 on)
BUFFER = 4096


class _FileIn:
    """A file read from. Its text is loaded when it opens; at: the characters read of line pos. inode: the file's,
    None once it was removed (R's open file keeps the old one); what was loaded is head (bytes R took from the file
    before it changed) and then the file's bytes from start to size; begun: some of it was read (1), or the last read
    met its end (2); peeked: that read looked at the next byte too; returns: whether what was loaded has a "\\r" (1)
    or ends in one (2); stale: a write of this session changed the file since."""
    __slots__ = ("path", "lines", "pos", "at", "incomplete", "opened", "inode", "head", "start", "size", "begun",
                 "peeked", "returns", "stale")

    def __init__(self, path):
        self.path = path
        self.opened = False
        self.lines = None
        self.pos = self.at = self.start = self.size = self.begun = self.returns = 0
        self.head = b""
        self.incomplete = self.peeked = self.stale = False
        self.inode = None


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
    _through_tempdir(sess, state.path)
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


def _read_bytes(state, start, size):
    # gate: regular file reads gated by the Python file layer
    # Nonblocking even if the path was replaced by a FIFO after stat. Check the open file too.
    fd = os.open(state.path, os.O_RDONLY | os.O_NONBLOCK)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode):
            raise NotSupported("non-regular input files")
        inode = info.st_dev, info.st_ino
        if state.inode not in (None, inode):
            raise NotSupported("reading a file replaced by another program")
        state.inode = inode
        if start:
            os.lseek(fd, start, 0)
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


def _load(state, head=b"", start=0):
    """Loads head and what the file has from byte start on. The state changes only once all of it is read."""
    info = os.stat(state.path)
    if stat.S_ISDIR(info.st_mode):
        raise IsADirectoryError(21, "Is a directory")
    if not stat.S_ISREG(info.st_mode):
        raise NotSupported("non-regular input files")
    size = max(info.st_size - start, 0)
    # Read buffer and copies, UTF-8 decoding and up to four bytes per character. Count line ends before
    # allocating any strings for the lines, keeping the first reservation live throughout the split.
    with mem.reserve(0, "character", extra_bytes=12 * (len(head) + size + 1)):
        data = _read_bytes(state, start, size)
        # (bzip2 only with its block header: a text file may start "BZh", R 4.5.3 reads "BZhello" as text)
        if not start and data.startswith((b"\x1f\x8b", b"\xfd7zXZ\x00", b"\x28\xb5\x2f\xfd", b"PK\x03\x04")) or \
                not start and re.match(rb"BZh[1-9]1AY&SY", bytes(data[:10])):
            # gate: compressed file data refused
            raise NotSupported("compressed files")
        end = start + len(data)
        if head:
            data = head + data
        if b"\0" in data:
            raise NotSupported("files containing NUL bytes")
        try:
            text = data.decode("utf-8")
        except UnicodeError:
            raise NotSupported("files other than UTF-8 text")
        with mem.reserve(text.count("\n") + text.count("\r") + 1, "character", extra_bytes=4 * len(data)):
            lines = _split(text)
            if lines[-1] == "":
                lines.pop()
            state.incomplete = bool(text) and not text.endswith(("\n", "\r"))
            state.returns = 2 if text.endswith("\r") else 1 if "\r" in text else 0
            state.lines, state.pos, state.at = lines, 0, 0
            state.head, state.start, state.size = head, start, end
            state.stale = state.peeked = False
            state.begun = 0


def _refresh(state):
    """An open file that this session wrote to since it was loaded, as R 4.5.3 reads it: what R's buffer holds stays,
    and reading goes on in the file as it is now, from the byte where the buffer ended."""
    if state.inode is None:
        raise NotSupported("reading on in a file that was changed and then removed")
    lines, pos = state.lines, state.pos
    if state.at:
        with mem.reserve(0, "character", extra_bytes=_size(lines[pos], state.at, len(lines[pos]))):
            lines[pos], state.at = lines[pos][state.at:], 0
    if state.returns and state.begun and (pos < len(lines) or state.returns == 2 and state.begun == 1):
        # gate: a file with a carriage return changed while it is partly read refused
        raise NotSupported("reading on in a file with a carriage return that was changed while it was read")
    # (the bytes not read yet: each line's and its line end's)
    unread = sum(len(lines[i]) if lines[i].isascii() else len(lines[i].encode("utf-8")) for i in range(pos, len(lines)))
    if pos < len(lines):
        unread += len(lines) - pos - state.incomplete
    read = len(state.head) + state.size - state.start - unread
    if not state.begun:
        head, start = state.head, state.start
    elif read < len(state.head) or read == len(state.head) and not state.peeked:
        # (R hasn't gone back to the file since the last change)
        head, start = state.head[read:], state.start
    else:
        if unread and state.size - state.start > BUFFER:
            # gate: a long file changed while it is partly read refused
            raise NotSupported("reading on in a file of more than %d bytes that was changed while it was read" % BUFFER)
        head, start = b"", state.size
        if unread:
            head = ("\n".join(lines[pos:]) + ("" if state.incomplete else "\n")).encode("utf-8")
    _load(state, head, start)


def _input(sess, con, call):
    if isinstance(con, RVector) and con.type == "character":
        state = _FileIn(_file_path(sess, con))
        where = PLAIN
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
        if state.stale:
            _refresh(state)
        return state
    # file(path) is opened only for this call. Keep its close status, but no input buffer or cursor.
    current = _FileIn(state.path)
    _open(sess, current, call)
    state.opened = "read"
    return current


def _first(sess, v, call):
    """The first element of a count argument as a number, a string read as one with R's warning; None for NA, NULL or
    an empty vector."""
    x = v.data[0] if v is not NULL and v.data else None
    if x is not None and v.type == "character":
        from .access import _parse_number
        x = _parse_number(x)
        if x is False:
            sess.warn("NAs introduced by coercion", call)
            return None
    return None if x is None or x != x else x


def _flag(v):
    """The first element of v as TRUE or FALSE, or None (NA, NULL, an empty vector, a string that is neither)."""
    x = v.data[0] if v is not NULL and v.data else None
    if x is None or x != x:
        return None
    return _LOGICAL.get(x) if v.type == "character" else bool(x)


def readLines(sess, call, args):
    """The next n lines, all remaining lines for negative n. With ok = FALSE fewer than n lines are an error, after
    they were read, and so is a negative n (R 4.5.3)."""
    _options("readLines", args)
    con = _arg(args, "con")
    if con is MISSING:
        raise NotSupported("readLines() from the console")
    # (as R 4.5.3: a closed connection is an invalid one and a missing file can't be opened, whatever n is; a
    # connection is opened, or found not to be for reading, only once the other arguments are right)
    state = None
    if isinstance(con, RVector) and con.type == "character":
        state = _input(sess, con, call)
    else:
        _connection(sess, con, call)
    n = _arg(args, "n")
    if n is MISSING:
        count = -1
    else:
        # (a logical n is not a count, R 4.5.3: n = TRUE and n = NA are both an invalid 'n')
        if not isinstance(n, RVector) or n.type not in ("integer", "double", "character") or not n.data:
            raise RError("invalid 'n' argument", call)
        x = _first(sess, n, call)
        if x is None:
            raise RError("vector size cannot be " + ("NA" if n.type == "integer" else "NA/NaN"), call)
        if x in (float("inf"), float("-inf")):
            raise RError("vector size cannot be infinite", call)
        count = int(x)
    flags = {}
    for formal in ("ok", "warn"):
        v = _arg(args, formal)
        flags[formal] = True if v is MISSING else _flag(v)
        if flags[formal] is None:
            raise RError("invalid '%s' argument" % formal, call)
    if state is None:
        state = _input(sess, con, call)
    end = len(state.lines) if count < 0 else min(len(state.lines), state.pos + count)
    # (the lines are reserved before any is taken, and consumed only once that is admitted: a refusal leaves them
    # to be read again; of the first only what is left is new text: each read drops a byte-order mark it starts with,
    # R 4.5.3)
    text = sum(len(state.lines[i]) for i in range(state.pos + 1, end))
    if state.pos < end:
        first = state.lines[state.pos]
        start = state.at + first.startswith(_BOM, state.at)
        text += _size(first, start, len(first))
    with mem.reserve(end - state.pos, "character", extra_bytes=text):
        rest = state.lines[state.pos:end]
        if rest:
            rest[0] = first[start:]
            state.at = 0
        unfinished = isinstance(state, _FileIn) and state.incomplete and state.pos < end == len(state.lines)
        if isinstance(state, _FileIn) and (rest or count):
            state.begun, state.peeked = 2 if len(rest) != count else 1, False
        state.pos = end
        # (the lines are read by then, also where a handler takes the warning, R 4.5.3)
        if unfinished and flags["warn"]:
            sess.warn("incomplete final line found on '%s'" % state.path, call)
        if not flags["ok"] and (count < 0 or len(rest) < count):
            raise RError("too few lines read in readLines", call)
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
    from .paths import inside, make_tempdir, wrote
    try:
        if first:
            # (before the look at the file: tempdir() may be on the way to one that is there)
            make_tempdir(sess, state.path)
        before = _plain(state.path)
        created = inside(sess, state.path) if first and before is None else None
        if created and created[0]:
            # (this session's own only if the open makes it, not another program meanwhile: that is an error)
            flags |= os.O_EXCL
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
            wrote(sess, state.path, before, after, created)
            # (this session's other open connections to the same file see our own write as such, not as a file
            # replaced by another program: R 4.5.3, two append connections to one file write in turn)
            if before is not None and before[:2] == after[:2]:
                for other in _table(sess).values():
                    if isinstance(other, _FileOut) and other.identity == before:
                        other.identity = after
                    elif isinstance(other, _FileIn) and other.inode == after[:2]:
                        other.stale = True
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


def output(sess, call, con, out, append=False, room=True):
    """Writes the text out to con; room: reserve the memory for that here (else the caller has)."""
    once = None
    if isinstance(con, _FileOut):
        state = con
    elif isinstance(con, RVector) and con.type == "character":
        if call.fn.name == "cat" and con.data == [""]:
            sess.write_out(out)
            return
        state = _FileOut(_file_path(sess, con), append, PLAIN, [call.fn.name, "file"])
    else:
        if call.fn.name == "cat" and _number(con) is None:
            raise NotSupported("cat(file =) of this kind")
        k, state = _connection(sess, con, call)
        if state == "terminal":
            (sess.write_err if k == STDERR else sess.write_out)(out)
            return
        if isinstance(state, _FileIn) and state.lines is None and not (call.fn.name == "cat" and state.opened == "read"):
            # (file(path) isn't open: R opens it for this one write, replacing the file each time, whatever append is.
            # Where it was last read, cat() is an error and the file stays, R 4.5.3)
            once = state
            state = _FileOut(state.path, False, call)
        elif not isinstance(state, _FileOut):
            err = RError("cannot write to this connection", call)
            err.frames = [call.fn.name]
            raise err
    # UTF-8 buffer and encoding scratch, while the caller still holds the joined text.
    if room:
        with mem.reserve(1, "character", extra_bytes=8 * len(out)):
            _flush(sess, call, state, out.encode("utf-8"))
    else:
        _write(sess, call, state, out.encode("utf-8"))
    if once is not None:
        once.opened = "write"


def destination(sess, name, path, append):
    """The file path as a destination name writes to in turns, opened (and emptied, unless append) by the first."""
    return _FileOut(_file_path(sess, path), append, PLAIN, [name, "file"])


def written(sess, call, con):
    """What a function that opens and closes its connection writes to: (the target of output(), None for the console;
    the console's stream; the number of the connection to forget() afterwards)."""
    k, state = _connection(sess, con, call)
    if state == "terminal":
        return None, sess.write_err if k == STDERR else sess.write_out, None
    if isinstance(state, _FileOut):
        return state, None, None
    if isinstance(state, _FileIn) and state.lines is None:
        out = _FileOut(state.path, False, call)
        try:
            output(sess, call, out, "")
        except RError:
            forget(sess, k)
            raise
        return out, None, k
    # (open for reading: R warns, fails at the first write and closes it, R 4.5.3)
    if k != STDIN:
        sess.warn("connection is already open", None)
    return con, None, k if k != STDIN else None


def forget(sess, k):
    """Connection k is closed, if it is there."""
    _table(sess).pop(k, None)


def remove(sess, call, args):
    from .paths import inside
    unlink = call.fn.name == "unlink"
    if unlink:
        _options("unlink", args)
    n = chars = 0
    home = _home(sess)
    # (file.remove() puts its arguments together as c() does: NULL adds nothing, and one string makes all of them names)
    names = [v for name, v in args if (not unlink or name == "x") and v is not NULL]
    if not unlink and not any(isinstance(v, RVector) and v.type == "character" for v in names):
        if any(isinstance(v, RList) for v in names):
            raise NotSupported("file.remove() of a list")
        raise RError("invalid first filename", call)
    for v in names:
        if not isinstance(v, RVector) or not (v.type == "character" or v.type == "logical" and set(v.data) <= {None}):
            raise NotSupported("%s() of names of this kind" % call.fn.name)
        n += len(v.data)
        chars += sum(len(path) + len(home) for path in v.data if path)
    # Validate the whole vector before removing its first file. Keep space for expanded names,
    # results and warnings even if every deletion fails.
    with mem.reserve(n, "character", (n, "logical"), (n, "character"), extra_bytes=16 * chars):
        paths = []
        for v in names:
            if v is not NULL:
                for path in v.data:
                    if not path:
                        paths.append(path)
                        continue
                    path = _expand(home, path)
                    _through_tempdir(sess, path)
                    try:
                        _plain(path)
                    except OSError:
                        # Report an inaccessible path per file, without skipping the other checks.
                        pass
                    paths.append(path)
        results = []
        for path in paths:
            if not path:
                # (NA isn't removed; no file is named "", which unlink() takes as done and file.remove() warns of)
                if path == "" and not unlink:
                    sess.warn("cannot remove file '', reason 'No such file or directory'", call)
                results.append(unlink and path == "")
                continue
            try:
                # gate: plain file removal gated by the Python file layer
                identity = _plain(path)
                if identity is not None:
                    _catch_up(sess, identity)
                was = inside(sess, path)
                os.unlink(path)
                results.append(True)
                if identity is not None:
                    _removed(sess, identity, was)
            except OSError as exc:
                if not unlink:
                    sess.warn("cannot remove file '%s', reason '%s'" % (path, exc.strerror), call)
                results.append(unlink and isinstance(exc, FileNotFoundError))
        if unlink:
            sess.visible = False
            return RVector("integer", [0 if all(results) else 1])
        return RVector("logical", results)


def _catch_up(sess, identity):
    """Before this session removes a file: a connection reading it takes in what was written since it was loaded."""
    for other in _table(sess).values():
        if isinstance(other, _FileIn) and other.stale and other.inode == identity[:2]:
            try:
                _refresh(other)
            except (NotSupported, OSError):
                pass  # (still stale: refused at the next read)


def _removed(sess, identity, was):
    """After this session removed a file: a connection reading it keeps what it had, as R's open file does."""
    from .paths import removed
    removed(sess, identity, was)
    for other in _table(sess).values():
        if isinstance(other, _FileIn) and other.inode == identity[:2]:
            other.inode = None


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

_KINDS = ("double", "integer", "logical", "character")
_LOGICAL = {"T": True, "TRUE": True, "true": True, "True": True, "F": False, "FALSE": False, "false": False,
            "False": False}
_BLANKS = re.compile(r"[ \t]*")
_WORD = re.compile(r"[^ \t]*")
_WIDE = re.compile(r"[^\x00-\x7f]")
_INTEGER = re.compile(r"[\f\v]*([+-]?)([0-9]+)\Z")
# (the longest start of a field that is a decimal number)
_DECIMAL = re.compile(r"[ \t\n\v\f\r]*[+-]?(?!0[xX])(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")
_EXPECTED = {"double": "a real", "integer": "an integer", "logical": "a logical"}
# (a string object and its slot in a list, without the characters)
_PIECE_BYTES = 88
# (an element's slots in the result's list, the old and the new one while it grows)
_SLOT_BYTES = 16
# (a component of what: its type's slot, its column's list, the result's vector and their slots)
_COLUMN_BYTES = 400
# (an element of na.strings in a set, at most, while the set grows)
_SET_BYTES = 160


class _Charge:
    """Memory reserved in steps, each before the bytes are allocated, and given back together when the block ends."""

    def __init__(self):
        self.steps = []
        self.room = self.kept = self.passing = 0

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        while self.steps:
            self.steps.pop().__exit__(*exc)

    def add(self, kept, passing=0):
        """Before kept more bytes that stay to the end are allocated, and passing ones that are gone before the next."""
        self.kept += kept
        if passing > self.passing:
            self.passing = passing
        short = self.kept + self.passing - self.room
        if short > 0:
            # (a little ahead, so that a long input takes few steps)
            step = mem.reserve(0, "character", extra_bytes=max(short, self.room // 8, 4096))
            step.__enter__()
            self.steps.append(step)
            self.room += step.nbytes


def _size(line, start, stop):
    """The bytes of line[start:stop], at most. Only that part is looked at: Sagebrush's own Python reads the whole line
    for line.isascii(), each time."""
    return (stop - start) * (4 if _WIDE.search(line, start, stop) else 1)


class _Fields:
    """The fields of a connection's lines, from its position on. sep: "" for blanks; quotes: the quote characters.
    i and at: the place, at is above 0 only within a line. ended: the input's end was met; unclosed: inside a quoted
    field. held: the bytes of the pieces of the field being read. No line is looked at past the field that is read."""

    def __init__(self, state, skip, sep, quotes, charge):
        self.lines, self.i = state.lines, min(state.pos + skip, len(state.lines))
        self.first = self.i == state.pos
        self.at = state.at if self.first else 0
        self.open_end = isinstance(state, _FileIn) and state.incomplete
        self.sep, self.quotes, self.charge = sep, quotes, charge
        self.held = 0
        self.ended = self.unclosed = False
        self.special = re.compile("[%s]" % re.escape(sep + quotes)) if sep else None
        self.closing = {q: re.compile(q if sep else r"[\\%s]" % q) for q in quotes}

    def _next_line(self):
        self.i, self.at = self.i + 1, 0
        self.ended = self.open_end and self.i == len(self.lines)

    def _after(self, at):
        """Moves past what follows a field that ends at at: blanks or one separator, or the line's end. Whether more
        follows in the line."""
        line = self.lines[self.i]
        if not self.sep:
            at = _BLANKS.match(line, at).end()
        if at == len(line):
            self._next_line()
            return False
        self.at = at + 1 if self.sep else at
        return True

    def next(self, kind):
        """The next field, for a value of type kind, and whether more follows in its line."""
        self.held = 0
        field, more = self._read(kind)
        if self.first:
            # (the first field loses a byte-order mark, also one after a quote, R 4.5.3)
            self.first = False
            if field.startswith(_BOM):
                self.charge.add(0, 8 * len(field))
                field = field[1:]
        return field, more

    def _reserve_text(self, kind, size):
        """Before a field of size bytes is made: a string stays, any other is gone after up to four copies."""
        if kind == "character":
            self.charge.add(size, self.held)
        else:
            self.charge.add(0, self.held + 4 * size)

    def _read(self, kind):
        text = kind in ("character", "NULL")
        if self.i == len(self.lines):
            self.ended = True
            return "", False
        line = self.lines[self.i]
        if self.sep:
            if text and self.quotes:
                return self._quoted_runs(kind)
            stop = line.find(self.sep, self.at)
            stop = len(line) if stop < 0 else stop
        else:
            self.at = _BLANKS.match(line, self.at).end()
            if text and self.at < len(line) and line[self.at] in self.quotes:
                parts = []
                closed = self._quoted(parts)
                return self._joined(parts, kind), closed and self._after(self.at)
            stop = _WORD.match(line, self.at).end()
        self._reserve_text(kind, _size(line, self.at, stop))
        field = line[self.at:stop]
        if self.sep and kind != "character":
            field = field.replace(" ", "").replace("\t", "")
        return field, self._after(stop)

    def _quoted_runs(self, kind):
        """A text field up to a separator, with quoted runs anywhere in it. For a NULL component, blanks around a run
        outside quotes don't count, also beside a byte-order mark (R 4.5.3)."""
        parts = []
        while True:
            line = self.lines[self.i]
            m = self.special.search(line, self.at)
            stop = m.start() if m else len(line)
            start, end = self.at, stop
            if kind == "NULL":
                start = _BLANKS.match(line, start, stop).end()
                while end > start and line[end - 1] in " \t":
                    end -= 1
            self._piece(parts, start, end)
            if not m or m.group() == self.sep:
                return self._joined(parts, kind), self._after(stop)
            self.at = stop
            if not self._quoted(parts):
                return self._joined(parts, kind), False

    def _quoted(self, parts):
        """Adds to parts the text from the quote at the current place to the one that closes it, over line ends. False
        if the input ends first."""
        line = self.lines[self.i]
        quote = line[self.at]
        start = look = self.at + 1
        while True:
            m = self.closing[quote].search(line, look)
            stop = m.start() if m else len(line)
            if not m or m.group() == "\\" and stop + 1 == len(line):
                last = self.open_end and self.i + 1 == len(self.lines)
                # (a backslash as the very last character goes, R 4.5.3)
                self._piece(parts, start, stop if last else len(line))
                if not last:
                    self._hold(_PIECE_BYTES)
                    parts.append("\n")
                self._next_line()
                if self.i == len(self.lines):
                    self.ended = self.unclosed = True
                    return False
                line, start, look = self.lines[self.i], 0, 0
            elif m.group() == "\\":
                look = stop + 2
                if line[stop + 1] == quote:
                    self._piece(parts, start, stop)
                    start = stop + 1
            elif self.sep and line.startswith(quote, stop + 1):
                # (a doubled quote is one)
                self._piece(parts, start, stop + 1)
                start = look = stop + 2
            else:
                self._piece(parts, start, stop)
                self.at = stop + 1
                return True

    def _hold(self, size):
        self.held += size
        self.charge.add(0, self.held)

    def _piece(self, parts, start, stop):
        """Adds the current line's characters from start to stop, if any."""
        if stop > start:
            line = self.lines[self.i]
            self._hold(_PIECE_BYTES + _size(line, start, stop))
            parts.append(line[start:stop])

    def _joined(self, parts, kind):
        wide = 1 if all(p.isascii() for p in parts) else 4
        self._reserve_text(kind, wide * sum(map(len, parts)))
        return "".join(parts)


def _unexpected(kind, field, call):
    message = "scan() expected '%s', got '%s'" % (_EXPECTED[kind], field[:1000])
    if len(message.encode("utf-8")) > 999:
        # (R 4.5.3 cuts it to 999 bytes; inside a character isn't measured)
        if not message.isascii():
            raise NotSupported("scan()'s error for a long field with non-ASCII characters")
        message = message[:999]
    return RError(message, call)


def _convert(kind, field, na, call):
    """A field as a value of type kind: NA where it's one of na, or empty and no string."""
    if field in na or not field and kind != "character":
        return None
    if kind == "character":
        return field
    if kind == "double":
        from .access import _TRAIL_SPACE, _parse_number
        # (a long field with something behind its number is told here, in one pass: _parse_number tries every split of
        # the digits then)
        m = _DECIMAL.match(field) if len(field) > 100 else None
        x = False if m and field[m.end():].strip(_TRAIL_SPACE) else _parse_number(field)
        if x is not False:
            return x
    elif kind == "logical":
        if field in _LOGICAL:
            return _LOGICAL[field]
    else:
        # (out of range is an error too, R 4.5.3)
        m = _INTEGER.match(field)
        digits = m.group(2).lstrip("0") if m else ""
        if m and len(digits) <= 10:
            x = int(m.group(1) + (digits or "0"))
            if abs(x) < 2 ** 31:
                return x
    raise _unexpected(kind, field, call)


def _scan_vector(fields, kind, na, nmax, nlines, call):
    """The fields as one vector. An empty field that is all of its line is none."""
    out = []
    lines = 0
    starts = True
    element = mem.ELEMENT_BYTES[kind] + _SLOT_BYTES
    while True:
        field, more = fields.next(kind)
        if field or more or not starts:
            fields.charge.add(element)
            out.append(_convert(kind, field, na, call))
            if len(out) == nmax:
                return out
        starts = not more
        lines += starts
        if fields.ended or starts and lines == nlines:
            return out


def _scan_records(fields, kinds, na, nmax, nlines, call):
    """(the columns, the number of records, whether the last one was complete). An empty field that would start a record
    and ends its line is none. nmax is looked at where a line ends only (R 4.5.3)."""
    columns = [[] for _ in kinds]
    records = lines = column = 0

    def store(field):
        kind = kinds[column]
        if kind != "NULL":
            fields.charge.add(mem.ELEMENT_BYTES[kind] + _SLOT_BYTES)
            columns[column].append(_convert(kind, field, na, call))

    while True:
        field, more = fields.next(kinds[column])
        if field or more or column:
            store(field)
            column += 1
            if column == len(kinds):
                column = 0
                records += 1
        lines += not more
        if fields.ended or not more and (lines == nlines or 0 < nmax <= records):
            break
    whole = not column
    while 0 < column < len(kinds):
        store("")
        column += 1
    return columns, records + (not whole), whole


def _limit(sess, v, call):
    """nmax, nlines or skip as a count, 0 where it sets no limit."""
    x = 0 if v is MISSING else _first(sess, v, call)
    return int(x) if x is not None and 0 < x < 2 ** 31 else 0


def _separator(v, call):
    """(sep, the quote characters): the default of quote depends on sep."""
    if v is MISSING or v is NULL:
        return "", "\"'"
    if not isinstance(v, RVector) or v.type != "character":
        raise RError("invalid 'sep' argument", call)
    if not v.data:
        return "", "\"'"
    sep = v.data[0]
    if sep is None or len(sep) > 1 or not sep.isascii():
        raise RError("invalid 'sep' value: must be one byte", call)
    if sep == "\n" and (len(v.data) > 1 or v.attrs):
        raise NotSupported("scan(sep =) with a newline that isn't exactly \"\\n\"")
    return sep, "" if sep == "\n" else "\"'"


def _kinds(what, call):
    """The types of what's components (of what itself, for a vector)."""
    if not isinstance(what, (RVector, RList)):
        raise RError("invalid 'what' argument", call)
    if isinstance(what, RVector):
        return [what.type]
    if not what.data:
        raise RError("empty 'what' specified", call)
    for v in what.data:
        if v is not NULL and not (isinstance(v, RVector) and v.type in _KINDS):
            raise NotSupported("scan(what =) with a component of this kind")
    return ["NULL" if v is NULL else v.type for v in what.data]


def _na_set(v, charge):
    """na.strings as a set of texts; a missing one is the text "NA"."""
    if v is MISSING:
        return {"NA"}
    if v is NULL:
        return set()
    from .base import coerce
    charge.add(len(v.data) * (mem.ELEMENT_BYTES["character"] + _SET_BYTES) + mem.text_extra(v))
    return {"NA" if s is None else s for s in coerce(v, "character")}


def _leave(state, fields):
    """Moves the connection to where the fields end."""
    state.pos, state.at = fields.i, fields.at
    if fields.open_end and fields.i + 1 == len(state.lines) and fields.at == len(state.lines[fields.i]):
        # (nothing is left of a last line without an end)
        state.pos, state.at = fields.i + 1, 0
    if isinstance(state, _FileIn):
        state.begun = 2 if fields.ended else 1
        state.peeked = fields.at > 0 and not fields.sep


def scan(sess, call, args):
    """scan(file, what, nmax, n, sep, skip, nlines, na.strings, quiet, text). The fields are read from the lines a
    connection holds; its position moves only once everything is admitted."""
    _options("scan", args)
    values = dict(args)
    what = values.get("what", RVector("double", []))
    n = values.get("n", MISSING)
    if n is not MISSING and "nmax" in values:
        raise RError("either specify 'nmax' or 'n', but not both.", call)
    if isinstance(n, RVector) and n.type == "character":
        raise RError("non-numeric argument to binary operator", PLAIN)
    state, con = None, values.get("file")
    if con is None:
        if "text" not in values:
            raise NotSupported("scan() from the console")
        state = _TextIn(_text_lines(values["text"], call))
    elif isinstance(con, RVector) and con.type == "character":
        if con.data == [""]:
            raise NotSupported("scan() from the console")
        state = _input(sess, con, call)
    elif _number(con) is None:
        raise RError("'file' must be a character string or connection", call)
    # (the order of R 4.5.3's errors and warnings: the counts, sep, the connection, what)
    nmax = _limit(sess, values.get("nmax", MISSING) if n is MISSING else n, call)
    if n is not MISSING and isinstance(what, (RVector, RList)):
        nmax //= max(len(what.data), 1)
    skip = _limit(sess, values.get("skip", MISSING), call)
    nlines = _limit(sess, values.get("nlines", MISSING), call)
    sep, quotes = _separator(values.get("sep", MISSING), call)
    if state is None:
        state = _input(sess, con, call)
    records = isinstance(what, RList)
    with _Charge() as charge:
        charge.add((len(what.data) if records else 1) * _COLUMN_BYTES)
        kinds = _kinds(what, call)
        if "character" not in kinds and "NULL" not in kinds:
            quotes = ""
        na = _na_set(values.get("na.strings", MISSING), charge)
        fields = _Fields(state, skip, sep, quotes, charge)
        whole = True
        try:
            if records:
                columns, count, whole = _scan_records(fields, kinds, na, nmax, nlines, call)
            else:
                out = _scan_vector(fields, kinds[0], na, nmax, nlines, call)
                count = len(out)
        except RError:
            if fields.at and not sep:
                # (R 4.5.3 has taken one byte more)
                if not state.lines[fields.i][fields.at].isascii() and _number(con) is not None:
                    # gate: part of a character left by a failed scan refused
                    raise NotSupported("scan()'s error before a non-ASCII character of a connection")
                fields.at += 1
            _leave(state, fields)
            raise
        _leave(state, fields)
        if fields.unclosed:
            sess.warn("EOF within quoted string", call)
        if not whole:
            sess.warn("number of items read is not a multiple of the number of columns", call)
        quiet = values.get("quiet", MISSING)
        if quiet is MISSING or not _flag(quiet):
            sess.write_err("Read %d %s%s\n" % (count, "record" if records else "item", "" if count == 1 else "s"))
        if not records:
            return RVector(kinds[0], out)
        names = what.attrs and what.attrs.get("names")
        return RList([NULL if kind == "NULL" else RVector(kind, column) for kind, column in zip(kinds, columns)],
                     {"names": names} if names else None)


def _framed(run):
    """An error in run also names its own function on the "Calls:" line (R 4.5.3: "Calls: f -> readLines")."""
    def framed(sess, call, args):
        try:
            return run(sess, call, args)
        except RError as err:
            if err.frames is None:
                err.frames = [call.fn.name]
            raise
    return framed


ENTRIES = {"file": file_, "file.remove": remove, "unlink": remove, "file.exists": file_exists,
           "textConnection": textConnection, "readLines": _framed(readLines), "writeLines": _framed(writeLines), "close": close,
           "stdout": stdout, "stderr": stderr, "scan": _framed(scan)}
