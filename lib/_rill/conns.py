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
    """A file read from. Its text is loaded when it opens. inode: the file's, None once it was removed (R's open file
    keeps the old one); what was loaded is head (bytes R took from the file before it changed) and then the file's
    bytes from start to size; begun: some of it was read (1), or the last read met its end (2); peeked: that read
    looked at the next byte too; returns: whether what was loaded has a "\\r" (1) or ends in one (2); stale: a write
    of this session changed the file since."""
    __slots__ = ("path", "lines", "pos", "incomplete", "opened", "inode", "head", "start", "size", "begun", "peeked",
                 "returns", "stale")

    def __init__(self, path):
        self.path = path
        self.opened = False
        self.lines = None
        self.pos = self.start = self.size = self.begun = self.returns = 0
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
            state.lines, state.pos = lines, 0
            state.head, state.start, state.size = head, start, end
            state.stale = state.peeked = False
            state.begun = 0


def _refresh(state):
    """An open file that this session wrote to since it was loaded, as R 4.5.3 reads it: what R's buffer holds stays,
    and reading goes on in the file as it is now, from the byte where the buffer ended."""
    if state.inode is None:
        raise NotSupported("reading on in a file that was changed and then removed")
    lines, pos = state.lines, state.pos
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
    # to be read again)
    with mem.reserve(end - state.pos, "character", extra_bytes=sum(len(state.lines[i]) for i in range(state.pos, end))
                     + (4 * len(state.lines[state.pos]) if state.pos < end else 0)):
        rest = state.lines[state.pos:end]
        if rest and rest[0].startswith(_BOM):
            # (each read drops a byte-order mark it starts with, R 4.5.3)
            rest[0] = rest[0][1:]
        if isinstance(state, _FileIn) and state.incomplete and state.pos < end == len(state.lines) and flags["warn"]:
            sess.warn("incomplete final line found on '%s'" % state.path, call)
        if isinstance(state, _FileIn) and (rest or count):
            state.begun, state.peeked = 2 if len(rest) != count else 1, False
        state.pos = end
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

# (what scan() reads each field as, by what's type: R's word for it in "expected ..., got ...")
_EXPECTED = {"double": "a real", "integer": "an integer", "logical": "a logical"}
_KINDS = ("double", "integer", "logical", "character")
_LOGICAL = {"T": True, "TRUE": True, "true": True, "True": True, "F": False, "FALSE": False, "false": False,
            "False": False}


class _More(Exception):
    """A record goes on past the lines scan() has sized: it sizes more of them and reads again."""


def _quoted(lines, row, i, sep, eof, end):
    """Read a quoted field, including line breaks. Keep at most one fragment per physical line. With white space, a
    backslash before the quote character escapes it, and any other one is kept with the character after it, which it
    makes an ordinary one ('"a\\b"' is 'a\\b', and '"a\\\\"' ends at its second quote). A quote
    never closed takes the rest of the input, each line ended by "\\n", and eof is set so scan() warns "EOF within
    quoted string", R 4.5.3."""
    q = lines[row][i]
    if sep:
        plain = lambda s: s.replace(q + q, q)
    else:
        # (the pairs of backslashes out of the way first: no text here has a NUL)
        plain = lambda s: s.replace("\\\\", "\0").replace("\\" + q, q).replace("\0", "\\\\") if "\\" in s else s
    start = i + 1
    parts = []
    while row < end:
        line = lines[row]
        j = start
        while j < len(line):
            if line.startswith(q + q, j) if sep else line[j] == "\\":
                j += 2
            elif line[j] == q:
                parts.append(plain(line[start:j]))
                return "\n".join(parts), row, j + 1
            else:
                j += 1
        parts.append(plain(line[start:]))
        row += 1
        start = 0
    if end < len(lines):
        raise _More()
    eof.append(True)
    return "\n".join(parts) + "\n", len(lines) - 1, len(lines[-1])


def _fields(lines, row, sep, kinds, c, eof, end):
    """The fields of one record, which starts at a line and column c of kinds (each what's type, None for a column
    that is skipped), one at a time: (field, its last line, the index there of what is left to read, None at the
    line's end). A blank line is one empty field. With sep = "\\n" quoting is off, even for character fields.

    Quotes are for character and skipped columns only (a number's quotes are part of its field), R 4.5.3:
    - with sep, a quote opens anywhere in a field and its text joins the field without the quotes, a doubled quote
      inside being one quote: '"a ""b"" c"' is 'a "b" c', 'ab"cd"' is 'abcd', ' "a b" ' is ' a b ';
    - with white space, a quote opens only at a field's start and its closing quote ends the field: '"ab"cd' is
      "ab" then "cd"; a quote inside a field is a character of it ('a"b' is 'a"b').
    A quoted field may span lines (joined with "\\n")."""
    i = 0
    line = lines[row]
    if not sep:
        i = _BLANKS.match(line).end()
        if i == len(line):
            yield "", row, None
            return
    while True:
        quotes = "\"'" if kinds[c] in (None, "character") and sep != "\n" else ""
        if not sep:
            if line[i] in quotes:
                field, row, i = _quoted(lines, row, i, sep, eof, end)
                line = lines[row]
            else:
                start = i
                while i < len(line) and line[i] not in " \t":
                    i += 1
                field = line[start:i]
            i = _BLANKS.match(line, i).end()
        else:
            cur = []
            while True:
                if i < len(line) and line[i] in quotes:
                    field, row, i = _quoted(lines, row, i, sep, eof, end)
                    cur.append(field)
                    line = lines[row]
                    continue
                j = i
                while j < len(line) and line[j] != sep and line[j] not in quotes:
                    j += 1
                cur.append(line[i:j])
                i = j
                if i == len(line) or line[i] not in quotes:
                    break
            field = "".join(cur)
            if kinds[c] != "character":
                # (a number's blanks are dropped, inside it too: '1 000' with sep = "," is 1000, R 4.5.3)
                field = field.replace(" ", "").replace("\t", "")
            i = i + 1 if i < len(line) else None
        if i is None or (not sep and i == len(line)):
            yield field, row, None
            return
        yield field, row, i
        c = (c + 1) % len(kinds)


def _leave(state, row, rest, sep):
    """A connection's next read starts at index rest of a line, or at the next line (None). R has looked at the
    character there after blanks, not after a separator (R 4.5.3)."""
    if isinstance(state, _FileIn):
        if state.incomplete and row == len(state.lines) - 1 and rest == len(state.lines[row]):
            # (a last line without a line end that was read to its end leaves no empty line, R 4.5.3)
            rest = None
        state.begun, state.peeked = 1, rest is not None and not sep
    if rest is not None:
        state.lines[row] = state.lines[row][rest:]
    state.pos = row if rest is not None else row + 1


_BLANKS = re.compile(r"[ \t]*")
_INTEGER = re.compile(r"[+-]?0*([0-9]{1,10})\Z")


def _convert(f, kind, na, call):
    """One field as what's type (NA when it is one of na), or R's "scan() expected ..., got ..." error."""
    if f in na:
        return None
    if kind == "character":
        return f
    if f == "":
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


def _limit(sess, v, call):
    """nmax, skip or nlines as a whole number: 0, no limit, when it is missing, NA, infinite or not positive."""
    x = None if v is MISSING else _first(sess, v, call)
    # (nlines past R's integers is NA, R 4.5.3; _option refuses such an nmax or skip)
    return int(x) if x is not None and 0 < x < 2 ** 31 else 0


def _kinds(what, call):
    """The type of each column scan() reads (None: skipped), and whether what is a list, read as records."""
    if what is MISSING:
        return ["double"], False
    if what is NULL:
        raise RError("invalid 'what' argument", call)
    table = isinstance(what, RList)
    if table and not what.data:
        raise RError("empty 'what' specified", call)
    columns = what.data if table else [what]
    if not all((table and v is NULL) or (isinstance(v, RVector) and v.type in _KINDS) for v in columns):
        raise NotSupported("scan(what =) of this kind")
    return [None if v is NULL else v.type for v in columns], table


def scan(sess, call, args):
    """scan(file, what = double(), nmax, n, sep = "", skip, nlines, na.strings = "NA", quiet = FALSE, text): the fields
    of a file or text connection (file, which wins over text as in R) or of text =, read as what's type or, for a list,
    as records of its elements' types, with R 4.5.3's "Read n items" (unless quiet) and its errors. Blank lines are
    skipped between records. A connection is left at the first field not read. A failed read leaves what follows the
    failed field, with white space without the first character after the blanks, which R has already read
    ('1 x 123 456' leaves '23 456')."""
    file, text, what = _arg(args, "file"), _arg(args, "text"), _arg(args, "what")
    _options("scan", args)
    n, nmax = _arg(args, "n"), _arg(args, "nmax")
    if n is not MISSING:
        if nmax is not MISSING:
            raise RError("either specify 'nmax' or 'n', but not both.", call)
        # (n counts fields: it is n / length(what) records, R 4.5.3)
        if n is not NULL and n.type == "character":
            raise RError("non-numeric argument to binary operator", PLAIN)
        x = _first(sess, n, call)
        nmax = NULL if x is None else RVector("double", [x / max(len(getattr(what, "data", ())), 1)])
    state = None
    connection = False
    if file is not MISSING and not (isinstance(file, RVector) and file.type == "character" and file.data == [""]):
        # (a file is opened before the other arguments are checked, a connection after sep, R 4.5.3)
        connection = not (isinstance(file, RVector) and file.type == "character")
        if not connection:
            state = _input(sess, file, call)
        elif _number(file) is None:
            raise RError("'file' must be a character string or connection", call)
    elif text is not MISSING and file is MISSING:
        lines, start = _text_lines(text, call), 0
    else:
        raise NotSupported("scan() from the console")
    nmax, skip, nlines = [_limit(sess, v, call) for v in (nmax, _arg(args, "skip"), _arg(args, "nlines"))]
    sep = _arg(args, "sep")
    if sep is MISSING or sep is NULL:
        sep = ""
    elif isinstance(sep, RVector) and sep.type == "character":
        sep = sep.data[0] if sep.data else ""
        if sep is None or len(sep.encode("utf-8")) > 1:
            raise RError("invalid 'sep' value: must be one byte", call)
    else:
        raise RError("invalid 'sep' argument", call)
    if connection:
        state = _input(sess, file, call)
    kinds, table = _kinds(what, call)
    quiet = _arg(args, "quiet")
    quiet = quiet is not MISSING and _flag(quiet) is True
    na = _arg(args, "na.strings")
    if na is MISSING:
        na = chr_(["NA"])
    if state is not None:
        lines, start = state.lines, state.pos
    start = min(start + skip, len(lines))
    incomplete = isinstance(state, _FileIn) and state.incomplete
    sized = [0]

    def read(least):
        # _quoted holds one fragment per physical line. With a separator, _fields also
        # retains each quoted run and the unquoted text before it until the field joins.
        # Each such pair needs two quotes. The field allowance covers its trailing text.
        character = "character" in kinds or None in kinds
        mixed = character and sep not in ("", "\n")
        bound = chars = fragments = sure = 0
        # (a line that isn't blank has at least one field, so enough of them, or of lines, end the read. A quoted field
        # may need more: then twice as many are sized and read again, so reading a file in steps stays linear)
        end = start
        while end < len(lines):
            if end - start >= least and ((nmax and sure >= nmax * len(kinds)) or (nlines and end - start >= nlines)):
                break
            line = lines[end]
            end += 1
            bound += line.count(sep) + 1 if sep else len(line) // 2 + 1
            chars += len(line)
            if character:
                fragments += 1
                k = line.count('"') + line.count("'")
                if mixed:
                    fragments += k
            sure += line.strip(" \t" + _BOM) != ""
        sized[0] = end - start
        kept = "character" if table else kinds[0]
        with mem.reserve(bound + len(kinds), kept, (bound, "character"), (fragments, "character"),
                         (len(kinds), "character"), (3 * len(na.data) if na is not NULL else 0, "character"),
                         extra_bytes=12 * chars + (mem.text_extra(na) if na is not NULL else 0)):
            from .strings import _as_chars
            missing = {"NA" if s is None else s for s in _as_chars(na, "scan()")}
            out = [[] for _ in kinds]
            eof = []
            c = records = seen = 0
            full = False
            i = start
            while i < end and not full:
                opening = True
                for field, row, rest in _fields(lines, i, sep, kinds, c, eof, end):
                    if opening and i == start and not skip and field.startswith(_BOM):
                        # (a byte-order mark counts as part of the first field while it is read, so a quote after it
                        # doesn't open one, R 4.5.3)
                        field = field[1:]
                    if eof and incomplete:
                        # (an unclosed quote takes the last line as it is, without a line end the file doesn't have)
                        field = field[:-1]
                        if not sep and (len(field) - len(field.rstrip("\\"))) % 2:
                            field = field[:-1]  # (nor a last backslash with nothing after it, R 4.5.3)
                    # (an empty field that ends the line is no field at a record's start, or, with one type, when it is
                    # the whole line)
                    if field == "" and rest is None and (c == 0 if table else opening):
                        break
                    opening = False
                    if kinds[c] is not None:
                        try:
                            out[c].append(_convert(field, kinds[c], missing, call))
                        except RError:
                            if state is not None:
                                if not sep and rest is not None and not lines[row][rest:rest + 1].isascii():
                                    # gate: part of a character left by a failed scan refused
                                    raise NotSupported("scan() that fails before a field starting with a character "
                                                       "that isn't ASCII") from None
                                _leave(state, row, rest if rest is None or sep else rest + 1, sep)
                            raise
                    c += 1
                    if c == len(kinds):
                        c = 0
                        records += 1
                    if nmax and not table and records == nmax:
                        full = True
                        break
                if state is not None:
                    _leave(state, row, rest, sep)
                i = row + 1
                seen += 1
                # (a list's nmax is looked at only at the end of a line, R 4.5.3)
                full = full or (nmax and records >= nmax) or (nlines and seen == nlines)
            if not full and end < len(lines):
                raise _More()
            if eof:
                sess.warn("EOF within quoted string", call)
            if c:
                # (the input's end is itself read as one empty field; a record still incomplete after it, or cut off by
                # nmax or nlines, is filled with a warning; a file that doesn't end its last line has no such field)
                if full or eof or incomplete or c + 1 < len(kinds):
                    sess.warn("number of items read is not a multiple of the number of columns", call)
                for k in range(c, len(kinds)):
                    if kinds[k] is not None:
                        out[k].append(_convert("", kinds[k], missing, call))
                records += 1
            if state is not None and not full:
                state.pos = len(state.lines)
                if isinstance(state, _FileIn):
                    state.begun, state.peeked = 2, False
            if not quiet:
                sess.write_err("Read %d %s%s\n" % (records, "record" if table else "item", "" if records == 1 else "s"))
            if not table:
                return RVector(kinds[0], out[0])
            names = (what.attrs or {}).get("names")
            return RList([NULL if k is None else RVector(k, v) for k, v in zip(kinds, out)],
                         {"names": names} if names is not None else None)

    least = 0
    at = state.pos if state is not None else 0
    while True:
        try:
            return read(least)
        except _More:
            if state is not None:
                state.pos = at
            least = 2 * sized[0] + 16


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
